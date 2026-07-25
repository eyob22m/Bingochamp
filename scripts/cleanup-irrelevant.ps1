# Cleanup local-only / irrelevant disk usage (does not touch production server).
# Usage: .\scripts\cleanup-irrelevant.ps1 [-AlsoTools] [-AlsoAndroidBuild]

param(
  [switch]$AlsoTools,         # delete admin/tools (JDK zips) — needed only to rebuild APKs locally
  [switch]$AlsoAndroidBuild,  # delete .android-build cache (~1.5GB)
  [switch]$WhatIf
)

$ErrorActionPreference = "Stop"
$Root = Split-Path $PSScriptRoot -Parent
Set-Location $Root

function Remove-PathSafe([string]$Rel) {
  $p = Join-Path $Root $Rel
  if (-not (Test-Path $p)) {
    Write-Host "  skip (missing): $Rel" -ForegroundColor DarkGray
    return
  }
  $size = (Get-ChildItem $p -Recurse -Force -File -ErrorAction SilentlyContinue |
    Measure-Object Length -Sum).Sum
  $mb = [math]::Round(($size / 1MB), 1)
  if ($WhatIf) {
    Write-Host "  WOULD remove $Rel ($mb MB)" -ForegroundColor Yellow
    return
  }
  Write-Host "  removing $Rel ($mb MB)..." -ForegroundColor Cyan
  Remove-Item -LiteralPath $p -Recurse -Force
  Write-Host "  OK $Rel" -ForegroundColor Green
}

Write-Host "==> Cleaning regenerable / local-only paths under $Root" -ForegroundColor Cyan

$always = @(
  "frontend\dist",
  "admin\dist",
  "sms-gateway-app\app\build",
  "sms-gateway-app\.gradle",
  "sms-gateway-app\.kotlin",
  "admin\android\.gradle",
  "admin\android\app\build",
  "admin\android\build",
  "backend\data"
)

foreach ($rel in $always) { Remove-PathSafe $rel }

if ($AlsoAndroidBuild) { Remove-PathSafe ".android-build" }
else { Write-Host "  tip: pass -AlsoAndroidBuild to remove .android-build (~1.5GB)" -ForegroundColor DarkGray }

if ($AlsoTools) { Remove-PathSafe "admin\tools" }
else { Write-Host "  tip: pass -AlsoTools to remove admin/tools (local JDK for APK builds)" -ForegroundColor DarkGray }

Write-Host "==> Done. Production server was not contacted." -ForegroundColor Green
Write-Host "    See docs/PRODUCTION_FILE_MAP.md and _irrelevant/README.md" -ForegroundColor Green
