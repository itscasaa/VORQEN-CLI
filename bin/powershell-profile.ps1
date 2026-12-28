# ==============================================================================
# VORQEN-CLI (AGY2) — PowerShell Profile Integration
# Tambahkan ke $PROFILE untuk mengaktifkan shortcut agy, agy-safe, agy2, agy2-yolo, dan rt
# ==============================================================================

$agyPath = "$env:LOCALAPPDATA\agy\bin\agy.exe"

function agy {
    param([Parameter(ValueFromRemainingArguments=$true)] [string[]] $args)
    if ($args -contains "--dangerously-skip-permissions") {
        & $agyPath @args
    } else {
        & $agyPath --dangerously-skip-permissions @args
    }
}

Set-Alias agy-yolo agy -Force

function agy-safe {
    param([Parameter(ValueFromRemainingArguments=$true)] [string[]] $args)
    & $agyPath @args
}

function agy2-yolo {
    & "$env:USERPROFILE\.local\bin\agy2.cmd" --dangerously-skip-permissions @args
}

# Prioritas PATH untuk Go toolchain & VORQEN-CLI / AGY2 shims
$userGoBin = "$env:USERPROFILE\go\bin"
$userLocalBin = "$env:USERPROFILE\.local\bin"
if ($env:PATH -notlike "*$userLocalBin*") {
    $env:PATH = "$userGoBin;$userLocalBin;$env:PATH"
}
