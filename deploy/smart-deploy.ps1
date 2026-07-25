# Smart deploy — upload only changed files, incremental Docker builds, prune caches.
# Usage:
#   .\deploy\smart-deploy.ps1 -Services backend,web -Files backend/src/foo.ts,admin/src/bar.tsx
#   .\deploy\smart-deploy.ps1 -Files admin/src/bar.tsx   # auto-infers -Services web
#   .\deploy\smart-deploy.ps1 -Services web -AdminApk
#   .\deploy\smart-deploy.ps1 -Services backend -RemoteOnly "docker compose restart backend"
#   .\deploy\smart-deploy.ps1 -Files deploy/nginx/default.conf  # reload nginx, no rebuild
#
# Guarantees:
#   - Never removes Docker volumes or /opt/bingo-champ data
#   - Build completes before container swap (minimizes downtime)
#   - Prunes old BuildKit cache / dangling images after deploy (disk stays stable)

param(
  [string]$ServerIp = "167.233.236.244",
  [string]$Repo = "C:\Users\WANOS\Bingochamp",
  [string[]]$Services = @(),
  [string[]]$Files = @(),
  [switch]$AdminApk,
  [string]$RemoteOnly = "",
  [switch]$SkipPrune,
  [switch]$ForceRebuild
)

$ErrorActionPreference = "Stop"

$sshKey = "$env:USERPROFILE\.ssh\id_ed25519"
if (-not (Test-Path $sshKey)) { $sshKey = "$env:USERPROFILE\.ssh\id_rsa_hetzner" }

$scpOpts = @("-o", "StrictHostKeyChecking=accept-new")
$sshOpts = @("-o", "StrictHostKeyChecking=accept-new", "-o", "ConnectTimeout=15", "-o", "ServerAliveInterval=30")
if (Test-Path $sshKey) {
  $scpOpts = @("-i", $sshKey) + $scpOpts
  $sshOpts = @("-i", $sshKey) + $sshOpts
}

# Patterns that must never be uploaded
$excludeNameRegex = '(^|[/\\])(node_modules|\.git|\.cursor|dist|coverage|\.vite|\.turbo|\.cache|__pycache__|\.android-build)([/\\]|$)|(\.log|\.tmp|\.swp|\.map)$'

function Normalize-RepoPath([string]$p) {
  return (($p -replace '\\', '/') -replace '^/+', '').Trim()
}

function Test-ExcludedPath([string]$rel) {
  return ($rel -match $excludeNameRegex)
}

function Get-FileSha256([string]$path) {
  return (Get-FileHash -Algorithm SHA256 -Path $path).Hash.ToLowerInvariant()
}

function Infer-Services([string[]]$rels) {
  $needBackend = $false
  $needWeb = $false
  $nginxReloadOnly = $true
  $hasAny = $false

  foreach ($rel in $rels) {
    if ([string]::IsNullOrWhiteSpace($rel)) { continue }
    $hasAny = $true
    $r = Normalize-RepoPath $rel

    if ($r -match '^(backend/src|backend/package|backend/tsconfig|deploy/Dockerfile\.backend)') {
      $needBackend = $true
      $nginxReloadOnly = $false
    }
    elseif ($r -match '^(frontend/|admin/src|admin/index\.html|admin/package|admin/vite|admin/tsconfig|admin/public/bingo-champ|deploy/Dockerfile\.web|deploy/nginx/performance)') {
      $needWeb = $true
      $nginxReloadOnly = $false
    }
    elseif ($r -match '^deploy/nginx/(default|ssl)\.conf') {
      # volume-mounted — reload only unless something else needs a rebuild
    }
    elseif ($r -match '^deploy/(docker-compose|smart-deploy)') {
      $needBackend = $true
      $needWeb = $true
      $nginxReloadOnly = $false
    }
    else {
      # Unknown path: rebuild both to be safe
      $needBackend = $true
      $needWeb = $true
      $nginxReloadOnly = $false
    }
  }

  if (-not $hasAny) {
    return @{ Services = @(); NginxReloadOnly = $false }
  }

  $svc = @()
  if ($needBackend) { $svc += "backend" }
  if ($needWeb) { $svc += "web" }
  if ($svc.Count -eq 0 -and $nginxReloadOnly) {
    return @{ Services = @(); NginxReloadOnly = $true }
  }
  if ($svc.Count -eq 0) {
    $svc = @("backend", "web")
  }
  return @{ Services = $svc; NginxReloadOnly = $false }
}

if ($AdminApk) {
  $Files = $Files + @(
    "admin/public/bingo-champ-admin.apk",
    "admin/public/bingo-champ-admin.version.json"
  )
}

# Normalize + filter upload list (accept comma-separated or array)
$uploadRels = @()
foreach ($f in $Files) {
  foreach ($piece in ($f -split ',')) {
    $rel = Normalize-RepoPath $piece
    if ([string]::IsNullOrWhiteSpace($rel)) { continue }
    if (Test-ExcludedPath $rel) {
      Write-Host "  SKIP (excluded): $rel" -ForegroundColor Yellow
      continue
    }
    $uploadRels += $rel
  }
}
$uploadRels = @($uploadRels | Select-Object -Unique)

# Same for -Services backend,web as a single string
if ($Services.Count -eq 1 -and $Services[0] -match ',') {
  $Services = @($Services[0] -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ })
}

# Infer services when caller did not pass -Services
$inferred = Infer-Services $uploadRels
if ($Services.Count -eq 0) {
  if ($RemoteOnly) {
    $Services = @()
  } else {
    $Services = $inferred.Services
  }
}
$nginxReloadOnly = ($inferred.NginxReloadOnly -eq $true -and -not $ForceRebuild -and -not $RemoteOnly)

if (-not $RemoteOnly -and $Services.Count -eq 0 -and -not $nginxReloadOnly -and $uploadRels.Count -eq 0) {
  Write-Host "Specify -Files and/or -Services (or -RemoteOnly / -AdminApk)." -ForegroundColor Yellow
  exit 1
}

# --- Upload only files whose content differs from the server ---
$uploaded = @()
$skippedUnchanged = 0
if ($uploadRels.Count -gt 0) {
  Write-Host "==> Checking $($uploadRels.Count) file(s) against $ServerIp" -ForegroundColor Cyan

  $remotePaths = ($uploadRels | ForEach-Object { "/opt/bingo-champ/$_" }) -join " "
  # Literal bash (single-quoted here-string) — avoid PowerShell parsing || / $()
  $hashScript = @'
set -e
for p in __REMOTE_PATHS__; do
  if [ -f "$p" ]; then
    h=$(sha256sum "$p" | awk '{print $1}')
    echo "$h $p"
  else
    echo "MISSING $p"
  fi
done
'@
  $hashScript = $hashScript.Replace('__REMOTE_PATHS__', $remotePaths).Replace("`r", "")
  $remoteHashOut = & ssh @sshOpts "root@$ServerIp" $hashScript 2>$null
  $remoteMap = @{}
  foreach ($line in ($remoteHashOut -split "`n")) {
    $line = $line.Trim()
    if (-not $line) { continue }
    if ($line -match '^MISSING\s+(.+)$') {
      $remoteMap[$Matches[1]] = $null
    } elseif ($line -match '^([a-f0-9]{64})\s+(.+)$') {
      $remoteMap[$Matches[2]] = $Matches[1]
    }
  }

  foreach ($rel in $uploadRels) {
    $local = Join-Path $Repo ($rel -replace "/", "\")
    if (-not (Test-Path $local)) {
      Write-Host "  SKIP (missing locally): $rel" -ForegroundColor Yellow
      continue
    }
    $remotePath = "/opt/bingo-champ/$rel"
    $localHash = Get-FileSha256 $local
    $remoteHash = $remoteMap[$remotePath]
    if (-not $ForceRebuild -and $remoteHash -and ($remoteHash -eq $localHash)) {
      Write-Host "  unchanged $rel" -ForegroundColor DarkGray
      $skippedUnchanged++
      continue
    }
    $remoteDir = ($remotePath -replace '/[^/]+$', '')
    & ssh @sshOpts "root@$ServerIp" "mkdir -p '$remoteDir'" | Out-Null
    $remoteScp = "root@${ServerIp}:$remotePath"
    scp @scpOpts $local $remoteScp
    Write-Host "  OK $rel" -ForegroundColor Green
    $uploaded += $rel
  }
  Write-Host "==> Uploaded $($uploaded.Count); skipped unchanged $skippedUnchanged" -ForegroundColor Cyan
}

# If nothing uploaded and not forcing, skip rebuild
if ($uploaded.Count -eq 0 -and $uploadRels.Count -gt 0 -and -not $ForceRebuild -and -not $RemoteOnly -and -not $nginxReloadOnly) {
  Write-Host "==> No file content changed; skipping Docker rebuild (use -ForceRebuild to rebuild anyway)" -ForegroundColor Yellow
  Write-Host "==> Health check" -ForegroundColor Cyan
  & ssh @sshOpts "root@$ServerIp" "curl -sf http://127.0.0.1:3001/health | head -c 120; echo"
  Write-Host "==> Done: https://bingochampgame.lat" -ForegroundColor Green
  exit 0
}

$serviceList = ($Services -join " ").Trim()

if ($RemoteOnly) {
  $remote = "set -e; cd /opt/bingo-champ/deploy; $RemoteOnly"
}
elseif ($nginxReloadOnly) {
  Write-Host "==> Nginx config only - reload without rebuild" -ForegroundColor Cyan
  $remote = @'
set -e
cd /opt/bingo-champ/deploy
docker compose exec -T web nginx -t
docker compose exec -T web nginx -s reload
echo "==> Health:"
curl -sf http://127.0.0.1/health | head -c 120 || true
echo ""
docker compose ps --format "table {{.Name}}\t{{.Status}}"
'@
}
elseif ([string]::IsNullOrWhiteSpace($serviceList)) {
  Write-Host "Nothing to deploy." -ForegroundColor Yellow
  exit 0
}
else {
  $pruneBlock = ""
  if (-not $SkipPrune) {
    # Keep recent BuildKit cache for incremental builds; drop older cache + dangling images.
    # Never prune volumes.
    $pruneBlock = @'

echo "==> Pruning old build cache (keep last 48h) + dangling images"
docker builder prune -f --filter until=48h || true
docker image prune -f || true
echo "==> Disk:"
df -h / | awk 'NR==2 {print}'
'@
  }

  # Build first (no container stop), then recreate only named services.
  # --wait waits for healthchecks. Volumes are never removed.
  $remote = @'
set -e
cd /opt/bingo-champ/deploy
export DOCKER_BUILDKIT=1
export COMPOSE_DOCKER_CLI_BUILD=1
export BUILDKIT_PROGRESS=plain
echo "==> Building (incremental / layer reuse): __SERVICES__"
docker compose build __SERVICES__
echo "==> Rolling update (no volume changes): __SERVICES__"
docker compose up -d --no-deps --no-build --wait --wait-timeout 180 __SERVICES__
echo "==> Health:"
docker compose exec -T backend curl -sf http://127.0.0.1:3001/health | head -c 200 || true
echo ""
docker compose ps --format "table {{.Name}}\t{{.Status}}"
__PRUNE__
'@
  $remote = $remote.Replace('__SERVICES__', $serviceList).Replace('__PRUNE__', $pruneBlock)
}

Write-Host "==> Remote deploy ($serviceList)" -ForegroundColor Cyan
# Normalize to LF so bash never sees CR-only lines
$remote = ($remote -replace "`r`n", "`n") -replace "`r", "`n"
$remote = $remote.Trim() + "`n"
$remote | & ssh @sshOpts "root@$ServerIp" "bash -s"
if ($LASTEXITCODE -ne 0) {
  throw "Remote deploy failed with exit code $LASTEXITCODE"
}
Write-Host "==> Done: https://bingochampgame.lat" -ForegroundColor Green
