# ==============================================================================
# VORQEN-CLI (AGY2) -- 1-Click Updater Script
# Menarik update terbaru dari GitHub lalu menjalankan install.ps1 (Auto-Heal)
# ==============================================================================
param(
    [switch]$SkipTools
)

$ErrorActionPreference = "Continue"
Set-Location $PSScriptRoot

Write-Host "[+] Mengambil update terbaru VORQEN-CLI dari GitHub ..." -ForegroundColor Cyan
& git fetch origin main
& git reset --hard origin/main

if ($SkipTools) {
    & powershell -ExecutionPolicy Bypass -File "$PSScriptRoot\install.ps1" -UpdateProfile
} else {
    & powershell -ExecutionPolicy Bypass -File "$PSScriptRoot\install.ps1" -WithTools -UpdateProfile
}
