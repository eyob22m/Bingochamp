# Public HTTPS URL for the merchant phone when LAN / firewall does not work.
# Keep this window open. Re-pair gateway app with the https://....trycloudflare.com URL shown below.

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
    Write-Host "Install cloudflared: winget install Cloudflare.cloudflared" -ForegroundColor Red
    exit 1
}

try {
    Invoke-RestMethod -Uri 'http://127.0.0.1:3001/health' -TimeoutSec 3 | Out-Null
} catch {
    Write-Host "Backend is NOT running on port 3001. Start it first:" -ForegroundColor Red
    Write-Host '  cd backend; npm run dev' -ForegroundColor White
    exit 1
}

Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan
Write-Host " BACKEND TUNNEL - copy the https URL" -ForegroundColor Cyan
Write-Host " Use in Admin -> SMS Gateway -> Pair phone" -ForegroundColor Cyan
Write-Host " Phone test: https://....trycloudflare.com/health" -ForegroundColor Cyan
Write-Host " DO NOT CLOSE THIS WINDOW" -ForegroundColor Yellow
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

& $exe tunnel --url 'http://localhost:3001'
