# ==============================================================================
# VORQEN-CLI (AGY2) -- PowerShell Profile Integration
# ==============================================================================

$agyPath = "$env:LOCALAPPDATA\agy\bin\agy.exe"
if (Test-Path $agyPath) {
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
}

function agy2 {
    & "$env:USERPROFILE\.local\bin\agy2.cmd" @args
}

function agy2-yolo {
    & "$env:USERPROFILE\.local\bin\agy2.cmd" --dangerously-skip-permissions @args
}

function rt {
    & "$env:USERPROFILE\.local\bin\rt.cmd" @args
}

# Prioritas PATH untuk Go toolchain & VORQEN-CLI / AGY2 shims
$userGoBin = "$env:USERPROFILE\go\bin"
$userLocalBin = "$env:USERPROFILE\.local\bin"
$userRtBin = "$env:USERPROFILE\.gemini\antigravity-ag2\redteam\bin"
foreach ($bp in @($userRtBin, $userLocalBin, $userGoBin)) {
    if ((Test-Path $bp) -and ($env:PATH -notlike "*$bp*")) {
        $env:PATH = "$bp;$env:PATH"
    }
}
