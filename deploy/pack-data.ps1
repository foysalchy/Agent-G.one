# Packs the data on this PC (database, project files, settings with keys) so the VPS can take over.
# Run in the project folder:  powershell -ExecutionPolicy Bypass -File deploy\pack-data.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$running = Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -like "*$root*next*" }
if ($running) {
  Write-Host "The app is still running on this PC. Stop it first, then run this again." -ForegroundColor Red
  exit 1
}

$out = Join-Path $root "aigentg-data.tar.gz"
$items = @("prisma/dev.db", ".env")
if (Test-Path "workspace") { $items += "workspace" }
tar.exe -czf $out --exclude=workspace/_backups @items
if ($LASTEXITCODE -ne 0) { Write-Host "Packing failed." -ForegroundColor Red; exit 1 }

Write-Host ""
Write-Host "Created: $out" -ForegroundColor Green
Write-Host "It contains your keys and passwords. Send it only to your own server, then delete it:"
Write-Host "  scp aigentg-data.tar.gz root@YOUR_SERVER_IP:/root/"
Write-Host "After the server works, do NOT start the app on this PC again, or emails would be sent twice."
