# Run as Administrator: Right-click PowerShell → Run as administrator, then:
#   cd C:\Users\WANOS\Bingochamp\scripts
#   .\open-backend-port.ps1

$ruleName = "Bingo Champ Backend 3001"
$existing = netsh advfirewall firewall show rule name="$ruleName" 2>$null
if ($LASTEXITCODE -eq 0 -and $existing -notmatch "No rules match") {
    Write-Host "Firewall rule already exists: $ruleName" -ForegroundColor Green
} else {
    netsh advfirewall firewall add rule name="$ruleName" dir=in action=allow protocol=TCP localport=3001
    if ($LASTEXITCODE -eq 0) {
        Write-Host "Added firewall rule — port 3001 is now open on this PC." -ForegroundColor Green
    } else {
        Write-Host "Failed. Re-run this script in an Administrator PowerShell." -ForegroundColor Red
        exit 1
    }
}

# Prefer Private network profile (less restrictive than Public)
Get-NetAdapter | Where-Object Status -eq 'Up' | ForEach-Object {
    $profile = Get-NetConnectionProfile -InterfaceAlias $_.InterfaceAlias -ErrorAction SilentlyContinue
    if ($profile -and $profile.NetworkCategory -eq 'Public') {
        try {
            Set-NetConnectionProfile -InterfaceAlias $_.InterfaceAlias -NetworkCategory Private
            Write-Host "Set $($_.InterfaceAlias) network to Private." -ForegroundColor Yellow
        } catch {
            Write-Host "Could not set $($_.InterfaceAlias) to Private (needs admin)." -ForegroundColor DarkYellow
        }
    }
}

Write-Host ""
Write-Host "Test on merchant phone browser:" -ForegroundColor Cyan
Write-Host "  http://192.168.1.4:3001/health" -ForegroundColor White
Write-Host "Should show JSON with status ok." -ForegroundColor Cyan
