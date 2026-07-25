$ErrorActionPreference = "Stop"
$AdminRoot = Split-Path -Parent $PSScriptRoot
$RepoRoot = Split-Path -Parent $AdminRoot
$ToolsDir = Join-Path $RepoRoot ".android-build"
$JdkDir = Join-Path $ToolsDir "jdk-17"
$SdkRoot = Join-Path $ToolsDir "android-sdk"
$JdkZip = Join-Path $ToolsDir "jdk-17.zip"
$CmdlineZip = Join-Path $ToolsDir "cmdline-tools.zip"

New-Item -ItemType Directory -Force -Path $ToolsDir | Out-Null

function Download-IfMissing($Url, $Dest, [long]$MinBytes = 1) {
  if ((Test-Path $Dest) -and ((Get-Item $Dest).Length -ge $MinBytes)) { return }
  $tmp = Join-Path $env:TEMP ("bingo-champ-" + [IO.Path]::GetFileName($Dest))
  if (Test-Path $tmp) { Remove-Item $tmp -Force -ErrorAction SilentlyContinue }
  Write-Host "Downloading $Url ..."
  Invoke-WebRequest -Uri $Url -OutFile $tmp -UseBasicParsing
  if ((Get-Item $tmp).Length -lt $MinBytes) {
    Remove-Item $tmp -Force -ErrorAction SilentlyContinue
    throw "Download incomplete: $Dest"
  }
  if (Test-Path $Dest) { Remove-Item $Dest -Force -ErrorAction SilentlyContinue }
  Move-Item $tmp $Dest -Force
}

# --- JDK 17 ---
if (-not (Test-Path (Join-Path $JdkDir "bin\java.exe"))) {
  Download-IfMissing `
    "https://github.com/adoptium/temurin17-binaries/releases/download/jdk-17.0.19+10/OpenJDK17U-jdk_x64_windows_hotspot_17.0.19_10.zip" `
    $JdkZip `
    150000000
  Write-Host "Extracting JDK..."
  Expand-Archive -Path $JdkZip -DestinationPath $ToolsDir -Force
  $extracted = Get-ChildItem $ToolsDir -Directory | Where-Object { $_.Name -like "jdk-17*" -and $_.Name -ne "jdk-17" } | Select-Object -First 1
  if ($extracted) {
    if (Test-Path $JdkDir) { Remove-Item $JdkDir -Recurse -Force }
    Rename-Item $extracted.FullName "jdk-17"
  }
}

$env:JAVA_HOME = $JdkDir
$env:ANDROID_HOME = $SdkRoot
$env:ANDROID_SDK_ROOT = $SdkRoot
$env:PATH = "$JdkDir\bin;$env:PATH"

# --- Android SDK command-line tools ---
$SdkManager = Join-Path $SdkRoot "cmdline-tools\latest\bin\sdkmanager.bat"
if (-not (Test-Path $SdkManager)) {
  Download-IfMissing `
    "https://dl.google.com/android/repository/commandlinetools-win-11076708_latest.zip" `
    $CmdlineZip `
    1000000
  $tmp = Join-Path $ToolsDir "cmdline-tools-tmp"
  if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
  Expand-Archive -Path $CmdlineZip -DestinationPath $tmp -Force
  New-Item -ItemType Directory -Force -Path (Join-Path $SdkRoot "cmdline-tools\latest") | Out-Null
  Copy-Item -Path (Join-Path $tmp "cmdline-tools\*") -Destination (Join-Path $SdkRoot "cmdline-tools\latest") -Recurse -Force
  Remove-Item $tmp -Recurse -Force
}

Write-Host "Accepting SDK licenses..."
1..100 | ForEach-Object { "y" } | & $SdkManager --sdk_root=$SdkRoot --licenses | Out-Null

Write-Host "Installing SDK packages..."
& $SdkManager --sdk_root=$SdkRoot "platform-tools" "platforms;android-36" "build-tools;36.0.0" "build-tools;35.0.0"

$androidJar = Join-Path $SdkRoot "platforms\android-36\android.jar"
if (-not (Test-Path $androidJar)) {
  Remove-Item (Join-Path $SdkRoot "platforms\android-36") -Recurse -Force -ErrorAction SilentlyContinue
  & $SdkManager --sdk_root=$SdkRoot "platforms;android-36"
  if (-not (Test-Path $androidJar)) { throw "android.jar missing after platform install" }
}

if (Test-Path (Join-Path $SdkRoot "platform-tools-2")) {
  Remove-Item (Join-Path $SdkRoot "platform-tools-2") -Recurse -Force
}

Set-Content -Path (Join-Path $AdminRoot "android\local.properties") -Value "sdk.dir=$($SdkRoot -replace '\\','\\')`n" -Encoding ASCII

Push-Location $AdminRoot
npm run cap:sync
if ($LASTEXITCODE -ne 0) { Pop-Location; exit $LASTEXITCODE }
node scripts/patch-java17.mjs

Push-Location (Join-Path $AdminRoot "android")
.\gradlew.bat assembleDebug --no-daemon
$gradleCode = $LASTEXITCODE
Pop-Location
Pop-Location

if ($gradleCode -ne 0) { exit $gradleCode }

$apkSrc = Join-Path $AdminRoot "android\app\build\outputs\apk\debug\app-debug.apk"
$apkDest = Join-Path $AdminRoot "public\bingo-champ-admin.apk"
New-Item -ItemType Directory -Force -Path (Join-Path $AdminRoot "public") | Out-Null
Copy-Item $apkSrc $apkDest -Force
$sizeMb = [math]::Round((Get-Item $apkDest).Length / 1MB, 2)
Write-Host ""
Write-Host "SUCCESS: APK ready" -ForegroundColor Green
Write-Host $apkDest
Write-Host ("Size: {0} MB" -f $sizeMb)
