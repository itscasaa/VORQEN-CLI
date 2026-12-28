# ==============================================================================
# VORQEN-CLI -- Restore Security Toolchain & Apply Custom Patches
# (Aman untuk Windows PowerShell 5.1 & PowerShell 7 tanpa NativeCommandError)
# ==============================================================================
param(
    [switch]$InstallGoTools,
    [switch]$InstallPythonTools
)

$ErrorActionPreference = "Continue"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$ManifestRaw = [System.IO.File]::ReadAllText("$PSScriptRoot\tools-manifest.json", $Utf8NoBom).TrimStart([char]0xFEFF)
$Manifest = $ManifestRaw | ConvertFrom-Json

$TargetDir = Join-Path $env:USERPROFILE ".agents\tools"
New-Item -ItemType Directory -Force -Path $TargetDir | Out-Null

Write-Host "`n[+] Memulihkan 7 Repositori Tool Pentest di $TargetDir ..." -ForegroundColor Cyan
foreach ($tool in $Manifest.repositories) {
    $dest = Join-Path $TargetDir $tool.name
    if (-not (Test-Path $dest)) {
        Write-Host "  -> Cloning $($tool.name) dari $($tool.url) ..." -ForegroundColor Yellow
        & git clone --depth 1 $tool.url $dest
    } else {
        Write-Host "  -> [OK] $($tool.name) sudah tersedia." -ForegroundColor DarkGray
    }

    if ($tool.patch -and (Test-Path (Join-Path $dest ".git"))) {
        $patchPath = Join-Path $RepoRoot $tool.patch
        if (Test-Path $patchPath) {
            & git -C $dest apply --check --whitespace=nowarn $patchPath >$null 2>&1
            if ($LASTEXITCODE -eq 0) {
                Write-Host "  -> Menerapkan custom patch $($tool.patch) ke $($tool.name) ..." -ForegroundColor Green
                & git -C $dest apply --whitespace=nowarn $patchPath
            } else {
                Write-Host "  -> [SKIP] Patch $($tool.name) sudah diterapkan sebelumnya." -ForegroundColor DarkGray
            }
        }
    }
}

# Pastikan Cybermes tersedia & custom skills tersalin
$cybermesDir = Join-Path $env:USERPROFILE "Cybermes"
if (-not (Test-Path $cybermesDir)) {
    Write-Host "`n[+] Cloning Cybermes MCP Server ..." -ForegroundColor Cyan
    & git clone --depth 1 "https://github.com/Zyrexnn/Cybermes.git" $cybermesDir
}
$customCybermesSkills = Join-Path $RepoRoot "mcp\servers\cybermes-custom-skills"
if ((Test-Path $customCybermesSkills) -and (Test-Path $cybermesDir)) {
    New-Item -ItemType Directory -Force -Path (Join-Path $cybermesDir "skills") | Out-Null
    Write-Host "  -> Menyalin 5 custom skill tambahan ke Cybermes\skills ..." -ForegroundColor Green
    Copy-Item -Recurse -Force "$customCybermesSkills\*" (Join-Path $cybermesDir "skills")
}
if ((Test-Path "$cybermesDir\npm\package.json") -and (-not (Test-Path "$cybermesDir\npm\node_modules")) -and (Get-Command npm -ErrorAction SilentlyContinue)) {
    Write-Host "  -> Menginstal dependensi Node untuk Cybermes MCP ..." -ForegroundColor Yellow
    Push-Location "$cybermesDir\npm"
    & npm install --no-audit --no-fund
    Pop-Location
}

if ($InstallGoTools -and (Get-Command go -ErrorAction SilentlyContinue)) {
    Write-Host "`n[+] Menginstal Go Recon & Fuzzing Toolchain ..." -ForegroundColor Cyan
    foreach ($pkg in $Manifest.go_tools) {
        Write-Host "  -> go install $pkg"
        & go install $pkg
    }
}

if ($InstallPythonTools) {
    $installer = if (Get-Command uv -ErrorAction SilentlyContinue) { "uv" } elseif (Get-Command pipx -ErrorAction SilentlyContinue) { "pipx" } else { "pip" }
    Write-Host "`n[+] Menginstal Python Security Tools via $installer ..." -ForegroundColor Cyan
    foreach ($pyPkg in $Manifest.python_tools) {
        if ($installer -eq "uv") { & uv tool install $pyPkg }
        elseif ($installer -eq "pipx") { & pipx install $pyPkg }
        else { & python -m pip install --user $pyPkg }
    }
}

$LASTEXITCODE = 0
Write-Host "`n[OK] Toolchain selesai dipulihkan! Jalankan 'rt doctor' untuk verifikasi." -ForegroundColor Green
