# Build admin APK pointing at production server
# Usage: .\deploy\build-production-apk.ps1 -ServerUrl "http://123.45.67.89"

param(
  [Parameter(Mandatory = $true)]
  [string]$ServerUrl,
  [string]$VersionName = "1.1.0",
  [int]$VersionCode = 2
)

$ErrorActionPreference = "Stop"
$AdminRoot = Split-Path -Parent $PSScriptRoot
$env:VITE_API_URL = $ServerUrl.TrimEnd("/")
# Capacitor loads from app root — /admin/ breaks asset paths (white screen)
$env:VITE_BASE_PATH = "/"
$env:VITE_APP_VERSION_NAME = $VersionName
$env:VITE_APP_VERSION_CODE = "$VersionCode"
$env:APP_VERSION_NAME = $VersionName
$env:APP_VERSION_CODE = "$VersionCode"

Push-Location (Join-Path $AdminRoot "admin")
npm run apk:debug
Pop-Location

Write-Host ""
Write-Host "Production APK:" -ForegroundColor Green
Write-Host (Join-Path $AdminRoot "admin/public/bingo-champ-admin.apk")
