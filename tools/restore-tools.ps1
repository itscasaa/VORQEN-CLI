# ==============================================================================
# VORQEN-CLI — Restore Security Toolchain & Apply Custom Patches
# ==============================================================================
param(
    [switch]$InstallGoTools,
    [switch]$InstallPythonTools
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$Manifest = Get-Content "$PSScriptRoot\tools-manifest.json" -Raw | ConvertFrom-Json
$TargetDir = Join-Path $env:USERPROFILE ".agents\tools"
New-Item -ItemType Directory -Force -Path $TargetDir | Out-Null

Write-Host "`n[+] Memulihkan 7 Repositori Tool Pentest di $TargetDir ..." -ForegroundColor Cyan
foreach ($tool in $Manifest.repositories) {
    $dest = Join-Path $TargetDir $tool.name
    if (-not (Test-Path $dest)) {
        Write-Host "  -> Cloning $($tool.name) dari $($tool.url) ..." -ForegroundColor Yellow
        git clone --depth 1 $tool.url $dest
    } else {
        Write-Host "  -> [SKIP] $($tool.name) sudah tersedia." -ForegroundColor DarkGray
    }

    if ($tool.patch) {
        $patchPath = Join-Path $RepoRoot $tool.patch
        if (Test-Path $patchPath) {
            Write-Host "  -> Menerapkan custom patch $($tool.patch) ke $($tool.name) ..." -ForegroundColor Green
            git -C $dest apply --whitespace=nowarn $patchPath 2>$null
        }
    }
}

# Clone Cybermes jika belum ada dan salin custom skills
$cybermesDir = Join-Path $env:USERPROFILE "Cybermes"
if (-not (Test-Path $cybermesDir)) {
    Write-Host "`n[+] Cloning Cybermes MCP Server ..." -ForegroundColor Cyan
    git clone --depth 1 "https://github.com/Zyrexnn/Cybermes.git" $cybermesDir
}
$customCybermesSkills = Join-Path $RepoRoot "mcp\servers\cybermes-custom-skills"
if (Test-Path $customCybermesSkills) {
    Write-Host "  -> Menyalin 5 custom skill tambahan ke Cybermes\skills ..." -ForegroundColor Green
    Copy-Item -Recurse -Force "$customCybermesSkills\*" (Join-Path $cybermesDir "skills")
}

if ($InstallGoTools -and (Get-Command go -ErrorAction SilentlyContinue)) {
    Write-Host "`n[+] Menginstal Go Recon & Fuzzing Toolchain ..." -ForegroundColor Cyan
    foreach ($pkg in $Manifest.go_tools) {
        Write-Host "  -> go install $pkg"
        go install $pkg
    }
}

if ($InstallPythonTools) {
    $installer = if (Get-Command uv -ErrorAction SilentlyContinue) { "uv" } elseif (Get-Command pipx -ErrorAction SilentlyContinue) { "pipx" } else { "pip" }
    Write-Host "`n[+] Menginstal Python Security Tools via $installer ..." -ForegroundColor Cyan
    foreach ($pyPkg in $Manifest.python_tools) {
        if ($installer -eq "uv") { uv tool install $pyPkg }
        elseif ($installer -eq "pipx") { pipx install $pyPkg }
        else { pip install --user $pyPkg }
    }
}

Write-Host "`n[OK] Toolchain selesai dipulihkan! Jalankan 'rt doctor' untuk verifikasi." -ForegroundColor Green
