# ==============================================================================
# VORQEN-CLI (AGY2) — Bootstrap & Full Restore Script (Windows PowerShell)
# ==============================================================================
param(
    [switch]$WithTools,
    [switch]$WithGoAndPythonTools,
    [switch]$UpdateProfile
)

$ErrorActionPreference = "Stop"
$RepoRoot = $PSScriptRoot

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "   VORQEN-CLI (AGY2) — Full Environment Installer/Restore " -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

function Sync-Directory {
    param([string]$Src, [string]$Dst)
    if (-not (Test-Path $Src)) { return }
    New-Item -ItemType Directory -Force -Path $Dst | Out-Null
    & robocopy $Src $Dst /E /NFL /NDL /NJH /NJS /NC /NS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "Gagal menyalin $Src ke $Dst" }
}

# 1. Core AGY2 CLI & agy2-recall
$Agy2Root = Join-Path $env:LOCALAPPDATA "agy2"
Write-Host "`n[1/7] Memasang Core Engine (free-antigravity-cli & agy2-recall) ke $Agy2Root ..." -ForegroundColor Yellow
Sync-Directory "$RepoRoot\core\free-antigravity-cli" "$Agy2Root\free-antigravity-cli"
Sync-Directory "$RepoRoot\core\agy2-recall" "$Agy2Root\agy2-recall"

if (Get-Command npm -ErrorAction SilentlyContinue) {
    Write-Host "  -> Menginstal dependensi Node.js pada free-antigravity-cli ..."
    Push-Location "$Agy2Root\free-antigravity-cli"
    npm install --no-audit --no-fund | Out-Null
    npm run build | Out-Null
    Pop-Location
}

# 2. Launcher & Tool Shims (~/.local/bin)
$LocalBin = Join-Path $env:USERPROFILE ".local\bin"
Write-Host "[2/7] Memasang CLI Launchers & Shims ke $LocalBin ..." -ForegroundColor Yellow
New-Item -ItemType Directory -Force -Path $LocalBin | Out-Null
foreach ($f in @("agy2", "agy2.cmd", "agy2-yolo.cmd", "rt.cmd")) {
    if (Test-Path "$RepoRoot\bin\$f") { Copy-Item -Force "$RepoRoot\bin\$f" "$LocalBin\$f" }
}
if (Test-Path "$RepoRoot\core\agy2-recall\bin\agy2-recall.exe") {
    Copy-Item -Force "$RepoRoot\core\agy2-recall\bin\agy2-recall.exe" "$LocalBin\agy2-recall.exe"
}
Sync-Directory "$RepoRoot\bin\shims" $LocalBin

# 3. Custom Skills, Plugins, Rules & Hooks
Write-Host "[3/7] Memulihkan Skills, Plugins (threatswarm + superpowers), Rules, & Hooks ..." -ForegroundColor Yellow
Sync-Directory "$RepoRoot\skills\global" "$env:USERPROFILE\.gemini\config\skills"
Sync-Directory "$RepoRoot\skills\workspace" "$env:USERPROFILE\.agents\skills"
Sync-Directory "$RepoRoot\plugins" "$env:USERPROFILE\.gemini\config\plugins"
Sync-Directory "$RepoRoot\rules" "$env:USERPROFILE\.agents\rules"
Sync-Directory "$RepoRoot\config\hooks" "$env:USERPROFILE\.gemini\config\hooks"
if (Test-Path "$RepoRoot\config\hooks\hooks.json") {
    Copy-Item -Force "$RepoRoot\config\hooks\hooks.json" "$env:USERPROFILE\.gemini\config\hooks.json"
}

# 4. Unified RedTeam Hub (`rt`)
Write-Host "[4/7] Memulihkan AGY2 Unified Security Toolkit Hub (redteam / rt) ..." -ForegroundColor Yellow
Sync-Directory "$RepoRoot\redteam" "$env:USERPROFILE\.gemini\antigravity-ag2\redteam"

# 5. MCP Schemas & Bundled MCP Servers
Write-Host "[5/7] Memulihkan MCP Server Schemas & Custom MCP Servers ..." -ForegroundColor Yellow
Sync-Directory "$RepoRoot\mcp\schemas" "$env:USERPROFILE\.gemini\antigravity-ag2\mcp"
foreach ($srv in @("absentmotion-mcp", "BugBountyMCP", "camofox-mcp", "cve-mcp-server")) {
    $srcSrv = "$RepoRoot\mcp\servers\$srv"
    $dstSrv = Join-Path $env:USERPROFILE $srv
    if ((Test-Path $srcSrv) -and (-not (Test-Path $dstSrv))) {
        Write-Host "  -> Menyalin MCP server $srv ke $dstSrv ..."
        Sync-Directory $srcSrv $dstSrv
    }
}

# 6. Konfigurasi Template (Tanpa menimpa file konfigurasi aktif yang sudah berisi API Key)
Write-Host "[6/7] Menyiapkan file konfigurasi (aman tanpa menimpa kredensial aktif) ..." -ForegroundColor Yellow
New-Item -ItemType Directory -Force -Path "$env:USERPROFILE\.gemini\config" | Out-Null
New-Item -ItemType Directory -Force -Path "$env:USERPROFILE\.gemini\antigravity-ag2" | Out-Null
New-Item -ItemType Directory -Force -Path "$env:USERPROFILE\.free-antigravity" | Out-Null

foreach ($pair in @(
    @{ Src="$RepoRoot\config\GEMINI.md"; Dst="$env:USERPROFILE\GEMINI.md" },
    @{ Src="$RepoRoot\config\AGENTS.md"; Dst="$env:USERPROFILE\AGENTS.md" },
    @{ Src="$RepoRoot\config\keybindings.json"; Dst="$env:USERPROFILE\.gemini\antigravity-ag2\keybindings.json" },
    @{ Src="$RepoRoot\config\settings.template.json"; Dst="$env:USERPROFILE\.gemini\antigravity-ag2\settings.json" },
    @{ Src="$RepoRoot\config\config.template.json"; Dst="$env:USERPROFILE\.gemini\config\config.json" },
    @{ Src="$RepoRoot\config\mcp_config.template.json"; Dst="$env:USERPROFILE\.gemini\config\mcp_config.json" },
    @{ Src="$RepoRoot\config\models.template.json"; Dst="$env:USERPROFILE\.free-antigravity\models.json" }
)) {
    if ((Test-Path $pair.Src) -and (-not (Test-Path $pair.Dst))) {
        $raw = [System.IO.File]::ReadAllText($pair.Src).Replace("%USERPROFILE%", ($env:USERPROFILE -replace "\\", "\\"))
        [System.IO.File]::WriteAllText($pair.Dst, $raw)
        Write-Host "  -> Dibuat: $($pair.Dst)" -ForegroundColor Green
    }
}

# 7. Opsional: Restore Git Tool Repositories & PowerShell Profile
if ($WithTools -or $WithGoAndPythonTools) {
    Write-Host "[7/7] Menjalankan tools\restore-tools.ps1 ..." -ForegroundColor Yellow
    & "$RepoRoot\tools\restore-tools.ps1" -InstallGoTools:$WithGoAndPythonTools -InstallPythonTools:$WithGoAndPythonTools
} else {
    Write-Host "[7/7] Lewati clone repo pentest eksternal (gunakan -WithTools atau -WithGoAndPythonTools bila ingin sekalian clone)." -ForegroundColor DarkGray
}

if ($UpdateProfile) {
    $profSnippet = Get-Content "$RepoRoot\bin\powershell-profile.ps1" -Raw
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $PROFILE) | Out-Null
    if (-not (Test-Path $PROFILE) -or ((Get-Content $PROFILE -Raw) -notmatch "VORQEN-CLI")) {
        Add-Content -Path $PROFILE -Value "`n$profSnippet"
        Write-Host "  -> Shortcut berhasil ditambahkan ke PowerShell Profile ($PROFILE)" -ForegroundColor Green
    }
}

$LASTEXITCODE = 0
Write-Host "`n==========================================================" -ForegroundColor Green
Write-Host " [SELESAI] VORQEN-CLI (AGY2) siap digunakan!" -ForegroundColor Green
Write-Host " - Jalankan CLI : agy2 atau agy2-yolo" -ForegroundColor White
Write-Host " - Cari Memori  : agy2-recall list | agy2-recall search <kata>" -ForegroundColor White
Write-Host " - Security Hub : rt doctor | rt mode status" -ForegroundColor White
Write-Host "==========================================================" -ForegroundColor Green
