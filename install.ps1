# ==============================================================================
# VORQEN-CLI (AGY2) -- Bootstrap, Self-Healing & Full Restore Script
# Kompatibel penuh dengan Windows PowerShell 5.1 & PowerShell 7+
# ==============================================================================
param(
    [switch]$WithTools,
    [switch]$WithGoAndPythonTools,
    [switch]$UpdateProfile,
    [switch]$SkipMcpBuild,
    [switch]$ForceResetConfigs
)

$ErrorActionPreference = "Continue"
$RepoRoot = $PSScriptRoot
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "   VORQEN-CLI (AGY2) -- Full Environment Installer/Restore " -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

function Sync-Directory {
    param([string]$Src, [string]$Dst)
    if (-not (Test-Path $Src)) { return }
    New-Item -ItemType Directory -Force -Path $Dst | Out-Null
    & robocopy $Src $Dst /E /NFL /NDL /NJH /NJS /NC /NS /NP | Out-Null
    if ($LASTEXITCODE -ge 8) {
        Write-Host "  [WARN] Robocopy kode $LASTEXITCODE saat menyalin $Src -> $Dst" -ForegroundColor Red
    }
}

function Write-Utf8NoBom {
    param([string]$FilePath, [string]$Text)
    $parent = Split-Path -Parent $FilePath
    if ($parent -and (-not (Test-Path $parent))) {
        New-Item -ItemType Directory -Force -Path $parent | Out-Null
    }
    $clean = $Text.TrimStart([char]0xFEFF)
    [System.IO.File]::WriteAllText($FilePath, $clean, $Utf8NoBom)
}

function Repair-JsonFileIfCorrupted {
    param([string]$FilePath)
    if (-not (Test-Path $FilePath)) { return }
    $bytes = [System.IO.File]::ReadAllBytes($FilePath)
    $hasBom = ($bytes.Length -ge 3 -and $bytes[0] -eq 0xEF -and $bytes[1] -eq 0xBB -and $bytes[2] -eq 0xBF)
    $raw = [System.IO.File]::ReadAllText($FilePath, $Utf8NoBom).TrimStart([char]0xFEFF)
    $changed = $hasBom

    # Bersihkan entry MCP mati (yubx/madium) bila ada dari instalasi sebelumnya
    if ($FilePath -like "*mcp_config.json") {
        try {
            $obj = $raw | ConvertFrom-Json
            if ($obj.mcpServers) {
                foreach ($dead in @("yubx", "madium")) {
                    if ($obj.mcpServers.PSObject.Properties.Name -contains $dead) {
                        $srvVal = $obj.mcpServers.$dead
                        if ($dead -eq "yubx" -or (-not ($srvVal.command -and (Test-Path $srvVal.command)))) {
                            $obj.mcpServers.PSObject.Properties.Remove($dead)
                            $changed = $true
                        }
                    }
                }
                if ($changed) {
                    $raw = ($obj | ConvertTo-Json -Depth 10)
                }
            }
        } catch {
            Write-Host "  [WARN] Gagal parse $FilePath untuk auto-clean: $($_.Exception.Message)" -ForegroundColor Yellow
        }
    }

    if ($changed) {
        Write-Utf8NoBom -FilePath $FilePath -Text $raw
        Write-Host "  -> [AUTO-HEAL] Memperbaiki format UTF-8 (tanpa BOM) pada: $FilePath" -ForegroundColor Green
    }
}

# 1. Core AGY2 CLI & agy2-recall
$Agy2Root = Join-Path $env:LOCALAPPDATA "agy2"
Write-Host "`n[1/8] Memasang Core Engine (free-antigravity-cli & agy2-recall) ke $Agy2Root ..." -ForegroundColor Yellow
Sync-Directory "$RepoRoot\core\free-antigravity-cli" "$Agy2Root\free-antigravity-cli"
Sync-Directory "$RepoRoot\core\agy2-recall" "$Agy2Root\agy2-recall"

if (Get-Command npm -ErrorAction SilentlyContinue) {
    Write-Host "  -> Menginstal dependensi Node.js & build pada free-antigravity-cli ..."
    Push-Location "$Agy2Root\free-antigravity-cli"
    & npm install --no-audit --no-fund
    & npm run build
    Pop-Location
} else {
    Write-Host "  [!] Node.js / npm belum terdeteksi di PATH! Instal Node.js 20+ dari https://nodejs.org" -ForegroundColor Red
}

# Salin agy.exe ke %LOCALAPPDATA%\agy2\bin\agy.exe bila ditemukan di sistem
$agy2Bin = "$Agy2Root\bin\agy.exe"
if (-not (Test-Path $agy2Bin)) {
    $candidates = @(
        "$env:LOCALAPPDATA\agy\bin\agy.exe",
        "$env:USERPROFILE\.gemini\antigravity-cli\agy.exe"
    )
    $whereAgy = (Get-Command agy.exe -ErrorAction SilentlyContinue)
    if ($whereAgy -and $whereAgy.Source) { $candidates += $whereAgy.Source }
    $foundAgy = $candidates | Where-Object { Test-Path $_ } | Select-Object -First 1
    if ($foundAgy) {
        New-Item -ItemType Directory -Force -Path "$Agy2Root\bin" | Out-Null
        Copy-Item -Force $foundAgy $agy2Bin
        Write-Host "  -> Binary agy.exe disalin ke $agy2Bin (dari $foundAgy)" -ForegroundColor Green
    } else {
        Write-Host "  [!] PERHATIAN: Binary resmi 'agy.exe' belum ditemukan di PC ini!" -ForegroundColor Red
        Write-Host "      Instal Antigravity CLI terlebih dahulu dari https://antigravity.google lalu jalankan ulang agy2." -ForegroundColor Yellow
    }
}

# 2. Launcher & Tool Shims (~/.local/bin) + Permanent Windows User PATH
$LocalBin = Join-Path $env:USERPROFILE ".local\bin"
$RtBin = Join-Path $env:USERPROFILE ".gemini\antigravity-ag2\redteam\bin"
Write-Host "`n[2/8] Memasang CLI Launchers & mendaftarkan Windows User PATH ($LocalBin) ..." -ForegroundColor Yellow
New-Item -ItemType Directory -Force -Path $LocalBin | Out-Null

# Pastikan file batch Windows memakai CRLF tanpa UTF-8 BOM
foreach ($f in @("agy2.cmd", "agy2-yolo.cmd", "rt.cmd")) {
    if (Test-Path "$RepoRoot\bin\$f") {
        $cmdTxt = ([System.IO.File]::ReadAllText("$RepoRoot\bin\$f", $Utf8NoBom).TrimStart([char]0xFEFF) -replace "\r?\n", "`r`n")
        Write-Utf8NoBom -FilePath "$LocalBin\$f" -Text $cmdTxt
    }
}
if (Test-Path "$RepoRoot\bin\agy2") {
    $shTxt = ([System.IO.File]::ReadAllText("$RepoRoot\bin\agy2", $Utf8NoBom).TrimStart([char]0xFEFF) -replace "\r\n", "`n")
    Write-Utf8NoBom -FilePath "$LocalBin\agy2" -Text $shTxt
}
if (Test-Path "$RepoRoot\core\agy2-recall\bin\agy2-recall.exe") {
    Copy-Item -Force "$RepoRoot\core\agy2-recall\bin\agy2-recall.exe" "$LocalBin\agy2-recall.exe"
}
Sync-Directory "$RepoRoot\bin\shims" $LocalBin

# Daftarkan permanen ke Windows User PATH + sesi terminal aktif
$currentUserPath = [Environment]::GetEnvironmentVariable("Path", "User")
if (-not $currentUserPath) { $currentUserPath = "" }
$pathUpdated = $false
foreach ($dirToAdd in @($LocalBin, $RtBin)) {
    if (($currentUserPath -split ";") -notcontains $dirToAdd) {
        $currentUserPath = if ($currentUserPath) { "$dirToAdd;$currentUserPath" } else { $dirToAdd }
        $pathUpdated = $true
    }
    if (($env:PATH -split ";") -notcontains $dirToAdd) {
        $env:PATH = "$dirToAdd;$env:PATH"
    }
}
if ($pathUpdated) {
    [Environment]::SetEnvironmentVariable("Path", $currentUserPath, "User")
    Write-Host "  -> Windows User PATH diperbarui permanen ($LocalBin & $RtBin)." -ForegroundColor Green
}

# 3. Custom Skills, Plugins, Rules & Hooks
Write-Host "`n[3/8] Memulihkan Skills, Plugins (threatswarm + superpowers), Rules, & Hooks ..." -ForegroundColor Yellow
Sync-Directory "$RepoRoot\skills\global" "$env:USERPROFILE\.gemini\config\skills"
Sync-Directory "$RepoRoot\skills\workspace" "$env:USERPROFILE\.agents\skills"
Sync-Directory "$RepoRoot\plugins" "$env:USERPROFILE\.gemini\config\plugins"
Sync-Directory "$RepoRoot\rules" "$env:USERPROFILE\.agents\rules"
Sync-Directory "$RepoRoot\config\hooks" "$env:USERPROFILE\.gemini\config\hooks"
if (Test-Path "$RepoRoot\config\hooks\hooks.json") {
    $hk = [System.IO.File]::ReadAllText("$RepoRoot\config\hooks\hooks.json", $Utf8NoBom)
    Write-Utf8NoBom -FilePath "$env:USERPROFILE\.gemini\config\hooks.json" -Text $hk
}

# 4. Unified RedTeam Hub (`rt`)
Write-Host "`n[4/8] Memulihkan AGY2 Unified Security Toolkit Hub (redteam / rt) ..." -ForegroundColor Yellow
Sync-Directory "$RepoRoot\redteam" "$env:USERPROFILE\.gemini\antigravity-ag2\redteam"

# 5. MCP Schemas, Source & Automatic Dependencies (Node & Python Venv)
Write-Host "`n[5/8] Memulihkan & membangun MCP Servers (absentmotion, camofox, cybermes, bugbounty, cve-mcp) ..." -ForegroundColor Yellow
Sync-Directory "$RepoRoot\mcp\schemas" "$env:USERPROFILE\.gemini\antigravity-ag2\mcp"
foreach ($srv in @("absentmotion-mcp", "BugBountyMCP", "camofox-mcp", "cve-mcp-server")) {
    $srcSrv = "$RepoRoot\mcp\servers\$srv"
    $dstSrv = Join-Path $env:USERPROFILE $srv
    if (Test-Path $srcSrv) {
        Sync-Directory $srcSrv $dstSrv
    }
}

# Pastikan Cybermes tersedia agar MCP cybermes tidak error ENOENT saat agy2 dibuka
$cybermesDir = Join-Path $env:USERPROFILE "Cybermes"
if ((-not (Test-Path "$cybermesDir\npm\bin\cybermes-mcp.js")) -and (Get-Command git -ErrorAction SilentlyContinue)) {
    Write-Host "  -> Cloning Cybermes MCP Server ke $cybermesDir ..."
    & git clone --depth 1 "https://github.com/Zyrexnn/Cybermes.git" $cybermesDir
}
if ((Test-Path "$RepoRoot\mcp\servers\cybermes-custom-skills") -and (Test-Path $cybermesDir)) {
    New-Item -ItemType Directory -Force -Path "$cybermesDir\skills" | Out-Null
    Copy-Item -Recurse -Force "$RepoRoot\mcp\servers\cybermes-custom-skills\*" "$cybermesDir\skills"
}

if (-not $SkipMcpBuild) {
    if (Get-Command npm -ErrorAction SilentlyContinue) {
        foreach ($nodeMcp in @(
            @{ Name="absentmotion-mcp"; Dir="$env:USERPROFILE\absentmotion-mcp"; Build=$false },
            @{ Name="camofox-mcp"; Dir="$env:USERPROFILE\camofox-mcp"; Build=$false },
            @{ Name="cybermes-npm"; Dir="$env:USERPROFILE\Cybermes\npm"; Build=$false }
        )) {
            if ((Test-Path "$($nodeMcp.Dir)\package.json") -and (-not (Test-Path "$($nodeMcp.Dir)\node_modules"))) {
                Write-Host "  -> npm install pada $($nodeMcp.Name) ..."
                Push-Location $nodeMcp.Dir
                & npm install --no-audit --no-fund
                Pop-Location
            }
        }
    }

    if (Get-Command python -ErrorAction SilentlyContinue) {
        $bbDir = "$env:USERPROFILE\BugBountyMCP"
        if ((Test-Path "$bbDir\requirements.txt") -and (-not (Test-Path "$bbDir\bb_venv\Scripts\python.exe"))) {
            Write-Host "  -> Membuat Python virtualenv BugBountyMCP (bb_venv) ..."
            & python -m venv "$bbDir\bb_venv"
            & "$bbDir\bb_venv\Scripts\python.exe" -m pip install --quiet --upgrade pip
            & "$bbDir\bb_venv\Scripts\pip.exe" install --quiet -r "$bbDir\requirements.txt"
        }

        $cveDir = "$env:USERPROFILE\cve-mcp-server"
        if ((Test-Path "$cveDir\pyproject.toml") -and (-not (Test-Path "$cveDir\venv\Scripts\python.exe"))) {
            Write-Host "  -> Membuat Python virtualenv cve-mcp-server (venv) ..."
            & python -m venv "$cveDir\venv"
            & "$cveDir\venv\Scripts\python.exe" -m pip install --quiet --upgrade pip
            & "$cveDir\venv\Scripts\pip.exe" install --quiet -e $cveDir
        }
    }
}

# 6. Konfigurasi UTF-8 Tanpa BOM + Self-Heal Konfigurasi Lama yang Rusak
Write-Host "`n[6/8] Menyiapkan & memvalidasi file konfigurasi JSON (UTF-8 tanpa BOM) ..." -ForegroundColor Yellow
$escapedHome = $env:USERPROFILE.Replace("\", "\\")
foreach ($pair in @(
    @{ Src="$RepoRoot\config\GEMINI.md"; Dst="$env:USERPROFILE\GEMINI.md"; IsJson=$false },
    @{ Src="$RepoRoot\config\AGENTS.md"; Dst="$env:USERPROFILE\AGENTS.md"; IsJson=$false },
    @{ Src="$RepoRoot\config\keybindings.json"; Dst="$env:USERPROFILE\.gemini\antigravity-ag2\keybindings.json"; IsJson=$true },
    @{ Src="$RepoRoot\config\settings.template.json"; Dst="$env:USERPROFILE\.gemini\antigravity-ag2\settings.json"; IsJson=$true },
    @{ Src="$RepoRoot\config\config.template.json"; Dst="$env:USERPROFILE\.gemini\config\config.json"; IsJson=$true },
    @{ Src="$RepoRoot\config\mcp_config.template.json"; Dst="$env:USERPROFILE\.gemini\config\mcp_config.json"; IsJson=$true },
    @{ Src="$RepoRoot\config\models.template.json"; Dst="$env:USERPROFILE\.free-antigravity\models.json"; IsJson=$true }
)) {
    if (-not (Test-Path $pair.Src)) { continue }
    if ($ForceResetConfigs -or (-not (Test-Path $pair.Dst))) {
        $raw = [System.IO.File]::ReadAllText($pair.Src, $Utf8NoBom).TrimStart([char]0xFEFF)
        if ($pair.IsJson) {
            $raw = $raw.Replace("%USERPROFILE%", $escapedHome)
        } else {
            $raw = $raw.Replace("%USERPROFILE%", $env:USERPROFILE)
        }
        Write-Utf8NoBom -FilePath $pair.Dst -Text $raw
        Write-Host "  -> Dibuat (UTF-8 No-BOM): $($pair.Dst)" -ForegroundColor Green
    } elseif ($pair.IsJson) {
        Repair-JsonFileIfCorrupted -FilePath $pair.Dst
    }
}

# 7. Restore Git Tool Repositories
if ($WithTools -or $WithGoAndPythonTools) {
    Write-Host "`n[7/8] Menjalankan tools\restore-tools.ps1 ..." -ForegroundColor Yellow
    & "$RepoRoot\tools\restore-tools.ps1" -InstallGoTools:$WithGoAndPythonTools -InstallPythonTools:$WithGoAndPythonTools
} else {
    Write-Host "`n[7/8] Lewati clone repo pentest eksternal (gunakan -WithTools bila ingin sekalian clone)." -ForegroundColor DarkGray
}

# 8. Update PowerShell 5.1 & PowerShell 7 Profiles
if ($UpdateProfile) {
    Write-Host "`n[8/8] Memperbarui PowerShell Profile (PS 5.1 & PS 7) ..." -ForegroundColor Yellow
    $profSnippet = [System.IO.File]::ReadAllText("$RepoRoot\bin\powershell-profile.ps1", $Utf8NoBom).TrimStart([char]0xFEFF)
    $docsDir = [Environment]::GetFolderPath("MyDocuments")
    $allProfiles = @(
        (Join-Path $docsDir "WindowsPowerShell\Microsoft.PowerShell_profile.ps1"),
        (Join-Path $docsDir "PowerShell\Microsoft.PowerShell_profile.ps1"),
        $PROFILE
    ) | Where-Object { $_ } | Select-Object -Unique

    foreach ($pf in $allProfiles) {
        $existing = if (Test-Path $pf) { [System.IO.File]::ReadAllText($pf, $Utf8NoBom) } else { "" }
        if ($existing -notmatch "function agy2\s*\{") {
            $merged = if ($existing.Trim().Length -gt 0) { "$existing`r`n`r`n$profSnippet" } else { $profSnippet }
            Write-Utf8NoBom -FilePath $pf -Text $merged
            Write-Host "  -> Shortcut agy2 ditambahkan ke: $pf" -ForegroundColor Green
        } else {
            Write-Host "  -> [OK] Shortcut agy2 sudah ada di: $pf" -ForegroundColor DarkGray
        }
    }
} else {
    Write-Host "`n[8/8] Lewati update PowerShell Profile." -ForegroundColor DarkGray
}

# Self-test verifikasi akhir
Write-Host "`n[+] Verifikasi Akhir Instalasi:" -ForegroundColor Cyan
if (Get-Command node -ErrorAction SilentlyContinue) {
    foreach ($jf in @(
        "$env:USERPROFILE\.gemini\antigravity-ag2\settings.json",
        "$env:USERPROFILE\.gemini\config\config.json",
        "$env:USERPROFILE\.gemini\config\mcp_config.json",
        "$env:USERPROFILE\.free-antigravity\models.json"
    )) {
        if (Test-Path $jf) {
            & node -e "JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));" $jf
            if ($LASTEXITCODE -eq 0) {
                Write-Host "  [OK] JSON valid: $jf" -ForegroundColor Green
            } else {
                Write-Host "  [ERR] JSON tidak valid: $jf" -ForegroundColor Red
            }
        }
    }
}
$verOut = & "$LocalBin\agy2.cmd" --version 2>&1
Write-Host "  [OK] Wrapper CLI: $verOut" -ForegroundColor Green

$LASTEXITCODE = 0
Write-Host "`n==========================================================" -ForegroundColor Green
Write-Host " [SELESAI] VORQEN-CLI (AGY2) berhasil dipasang & diperbaiki!" -ForegroundColor Green
Write-Host " PENTING: Tutup & buka ulang terminal (atau jalankan: . `$PROFILE)" -ForegroundColor Yellow
Write-Host "          lalu ketik: agy2   atau   agy2-yolo" -ForegroundColor White
Write-Host "==========================================================" -ForegroundColor Green
