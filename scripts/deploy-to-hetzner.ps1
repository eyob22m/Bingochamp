# Deploy Bingo Champ to Hetzner VPS
# Usage: .\deploy-to-hetzner.ps1 -ServerIp 123.45.67.89

param(
    [Parameter(Mandatory = $true)]
    [string]$ServerIp
)

$ErrorActionPreference = "Stop"
$Repo = "C:\Users\WANOS\Bingochamp"
if (-not (Test-Path "$Repo\deploy\docker-compose.yml")) {
    throw "Repo not found at $Repo"
}

$sshKey = "$env:USERPROFILE\.ssh\id_ed25519"
if (-not (Test-Path $sshKey)) {
    $sshKey = "$env:USERPROFILE\.ssh\id_rsa_hetzner"
}

function Read-EnvFile([string]$path) {
    $map = @{}
    if (-not (Test-Path $path)) { return $map }
    Get-Content $path | ForEach-Object {
        if ($_ -match '^\s*#' -or $_ -notmatch '=') { return }
        $k, $v = $_ -split '=', 2
        $map[$k.Trim()] = $v.Trim()
    }
    return $map
}

Write-Host "==> Reading local backend/.env" -ForegroundColor Cyan
$local = Read-EnvFile "$Repo\backend\.env"

$adminSecret = if ($local.ADMIN_SECRET) { $local.ADMIN_SECRET } else {
    -join ((1..32) | ForEach-Object { '{0:x2}' -f (Get-Random -Maximum 256) })
}
$adminPassword = if ($local.ADMIN_PASSWORD) { $local.ADMIN_PASSWORD } else {
    "BingoChamp!" + (Get-Random -Maximum 9999)
}
$tbAccount = if ($local.TELEBIRR_ACCOUNT) { $local.TELEBIRR_ACCOUNT } else { "0900208300" }
$tbName = if ($local.TELEBIRR_NAME) { $local.TELEBIRR_NAME } else { "Bingo Champ" }
$smsSecret = if ($local.SMS_GATEWAY_SECRET) { $local.SMS_GATEWAY_SECRET } else { "317956" }
$botToken = $local.TELEGRAM_BOT_TOKEN
$adminIds = $local.TELEGRAM_ADMIN_IDS
$publicUrl = if ($local.PUBLIC_URL) { $local.PUBLIC_URL } else { "https://bingochampgame.lat" }
$miniAppShortName = if ($local.TELEGRAM_MINI_APP_SHORT_NAME) { $local.TELEGRAM_MINI_APP_SHORT_NAME } else { "play" }

$deployEnv = @"
TELEGRAM_BOT_TOKEN=$botToken
TELEGRAM_ADMIN_IDS=$adminIds
ADMIN_PASSWORD=$adminPassword
ADMIN_SECRET=$adminSecret
DEV_MODE=false
PORT=3001
PUBLIC_URL=$publicUrl
TELEGRAM_MINI_APP_SHORT_NAME=$miniAppShortName

TELEBIRR_ACCOUNT=$tbAccount
TELEBIRR_NAME=$tbName
CBE_ACCOUNT=
CBE_NAME=Bingo Champ PLC

SMS_GATEWAY_SECRET=$smsSecret
REDIS_URL=redis://redis:6379
"@

$envFile = Join-Path $env:TEMP "bingo-deploy.env"
Set-Content -Path $envFile -Value $deployEnv.Trim() -Encoding UTF8

Write-Host "==> Uploading project to root@${ServerIp}:/opt/bingo-champ" -ForegroundColor Cyan
Write-Host "    (first time may take several minutes)" -ForegroundColor DarkGray

$scpArgs = @("-r", "-o", "StrictHostKeyChecking=accept-new")
if (Test-Path $sshKey) { $scpArgs = @("-i", $sshKey) + $scpArgs }
$scpArgs += @($Repo, "root@${ServerIp}:/opt/")

& scp @scpArgs
if ($LASTEXITCODE -ne 0) { throw "scp failed - can you SSH in? ssh root@$ServerIp" }

Write-Host "==> Uploading deploy/.env" -ForegroundColor Cyan
$scpEnvArgs = @("-o", "StrictHostKeyChecking=accept-new")
if (Test-Path $sshKey) { $scpEnvArgs = @("-i", $sshKey) + $scpEnvArgs }
$scpEnvArgs += @($envFile, "root@${ServerIp}:/opt/bingo-champ/deploy/.env")
& scp @scpEnvArgs

Write-Host "==> Running Docker setup on server (5-15 min)" -ForegroundColor Cyan
# After upload, restore HTTPS configs if Let's Encrypt certs already exist
# (repo ships placeholder ssl.conf / HTTP-only default.conf).
$remote = @"
set -e
cd /opt/bingo-champ/deploy
chmod +x setup-server.sh
APP_DIR=/opt/bingo-champ ./setup-server.sh
DOMAIN=bingochampgame.lat
if docker compose exec -T web test -f /etc/letsencrypt/live/`$DOMAIN/fullchain.pem 2>/dev/null; then
  sed "s/__DOMAIN__/`$DOMAIN/g" nginx/ssl.conf.template > nginx/ssl.conf
  sed "s/__DOMAIN__/`$DOMAIN/g" nginx/default-secure.conf > nginx/default.conf
  docker compose restart web
fi
echo ''
echo '=== DEPLOYED ==='
echo 'Player: https://bingochampgame.lat/'
echo 'Admin:  https://bingochampgame.lat/admin/'
echo 'Health: https://bingochampgame.lat/health'
"@

$sshArgs = @("-o", "StrictHostKeyChecking=accept-new", "root@${ServerIp}", $remote)
if (Test-Path $sshKey) { $sshArgs = @("-i", $sshKey) + $sshArgs }
& ssh @sshArgs
if ($LASTEXITCODE -ne 0) { throw "Remote setup failed" }

Write-Host ""
Write-Host "=== DONE ===" -ForegroundColor Green
Write-Host "Player: http://${ServerIp}/"
Write-Host "Admin:  http://${ServerIp}/admin/"
Write-Host "Health: http://${ServerIp}/health"
Write-Host "Admin email: admin@bingochamp.com"
Write-Host "Admin password: $adminPassword" -ForegroundColor Yellow
Write-Host "Gateway pair base: http://${ServerIp}" -ForegroundColor Cyan
