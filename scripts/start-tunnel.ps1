# Creates your public HTTPS URL for Telegram
# Run ONLY after frontend is working at http://localhost:5173

$paths = @(
    "cloudflared",
    "${env:ProgramFiles}\cloudflared\cloudflared.exe",
    "${env:ProgramFiles(x86)}\cloudflared\cloudflared.exe",
    "${env:LOCALAPPDATA}\Microsoft\WinGet\Links\cloudflared.exe"
)

$exe = $null
foreach ($p in $paths) {
    if ($p -eq "cloudflared") {
        $cmd = Get-Command cloudflared -ErrorAction SilentlyContinue
        if ($cmd) { $exe = $cmd.Source; break }
    } elseif (Test-Path $p) {
        $exe = $p
        break
    }
}

if (-not $exe) {
    Write-Host ""
    Write-Host "cloudflared is not installed yet." -ForegroundColor Red
    Write-Host "Run this first, then CLOSE and OPEN a new PowerShell:" -ForegroundColor Yellow
    Write-Host "  winget install Cloudflare.cloudflared" -ForegroundColor White
    Write-Host ""
    exit 1
}

try {
    $playerHtml = (Invoke-WebRequest -Uri "http://localhost:5173" -UseBasicParsing -TimeoutSec 2).Content
    if ($playerHtml -notmatch "Bingo Champ" -or $playerHtml -match "Super Admin") {
        throw "Port 5173 is not the player app"
    }
} catch {
    Write-Host ""
    Write-Host "Player frontend is NOT running on port 5173!" -ForegroundColor Red
    Write-Host "Port 5174 is the ADMIN app — do not use it for Telegram / BotFather." -ForegroundColor Yellow
    Write-Host "Open another window and run:" -ForegroundColor Yellow
    Write-Host "  cd C:\Users\WANOS\Bingochamp\frontend" -ForegroundColor White
    Write-Host "  npm run dev" -ForegroundColor White
    Write-Host ""
    exit 1
}

$port = 5173

Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan
Write-Host " YOUR URL WILL APPEAR BELOW IN ~10 sec" -ForegroundColor Cyan
Write-Host " Look for a line with .trycloudflare.com" -ForegroundColor Cyan
Write-Host " COPY that full https://... URL" -ForegroundColor Cyan
Write-Host " DO NOT CLOSE THIS WINDOW" -ForegroundColor Yellow
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

& $exe tunnel --url "http://localhost:$port"
