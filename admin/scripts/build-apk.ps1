# Build Bingo Champ Admin debug APK (Windows)
$ErrorActionPreference = "Stop"

if (-not (Get-Command java -ErrorAction SilentlyContinue)) {
  Write-Host "Java JDK 17+ is required. Install from https://adoptium.net/ and set JAVA_HOME." -ForegroundColor Red
  exit 1
}

$sdk = $env:ANDROID_HOME
if (-not $sdk) {
  $sdk = Join-Path $env:LOCALAPPDATA "Android\Sdk"
}
if (-not (Test-Path $sdk)) {
  Write-Host "Android SDK not found. Install Android Studio: https://developer.android.com/studio" -ForegroundColor Red
  Write-Host "Then set ANDROID_HOME to your Sdk folder (e.g. $sdk)" -ForegroundColor Yellow
  exit 1
}

$env:ANDROID_HOME = $sdk
Push-Location $PSScriptRoot\..
npm run apk:debug
$code = $LASTEXITCODE
Pop-Location

if ($code -eq 0) {
  $apk = Resolve-Path "android\app\build\outputs\apk\debug\app-debug.apk" -ErrorAction SilentlyContinue
  if ($apk) {
    Write-Host ""
    Write-Host "APK ready:" -ForegroundColor Green
    Write-Host $apk.Path
  }
}

exit $code
