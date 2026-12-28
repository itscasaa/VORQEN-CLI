param(
    [int]$Port = 47821
)

$ErrorActionPreference = 'Stop'

$McpRoot = Split-Path -Parent $PSScriptRoot
$HelperJar = Join-Path $McpRoot 'jvm\build\absentmotion-helper.jar'
$InstallDir = if ($env:ABSENTMOTION_INSTALL_DIR) { $env:ABSENTMOTION_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA 'Programs\AbsentMotion' }
$AppDir = Join-Path $InstallDir 'app'
$CfgPath = Join-Path $AppDir 'AbsentMotion.cfg'

# Resolve Java 21+ executable (jpackage runtime strips java.exe, so check installed JDK 21)
$JavaExe = Join-Path $InstallDir 'runtime\bin\java.exe'
if (-not (Test-Path $JavaExe)) {
    $jdkCandidates = Get-ChildItem 'C:\Program Files\Microsoft', 'C:\Program Files\Eclipse Adoptium', 'C:\Program Files\Java' -Directory -ErrorAction SilentlyContinue |
        Where-Object { $_.Name -match 'jdk-?2[1-9]' } |
        Sort-Object Name -Descending
    foreach ($d in $jdkCandidates) {
        $cand = Join-Path $d.FullName 'bin\java.exe'
        if (Test-Path $cand) { $JavaExe = $cand; break }
    }
}
if (-not (Test-Path $JavaExe)) {
    $JavaExe = (Get-Command java -ErrorAction Stop).Source
}

if (-not (Test-Path $HelperJar)) {
    Write-Host "[launch-live] Building JVM helper JAR first..."
    & (Join-Path $PSScriptRoot 'build-jvm.ps1')
}

$cp = New-Object System.Collections.Generic.List[string]
$cp.Add($HelperJar)
$jvmOpts = New-Object System.Collections.Generic.List[string]

foreach ($rawLine in Get-Content -LiteralPath $CfgPath) {
    $line = $rawLine.Trim()
    if ($line.StartsWith('app.classpath=')) {
        $cp.Add($line.Substring('app.classpath='.Length).Replace('$APPDIR', $AppDir))
    } elseif ($line.StartsWith('java-options=')) {
        $opt = $line.Substring('java-options='.Length).Replace('$APPDIR', $AppDir)
        if ($opt -notmatch 'SharedArchive|VerifySharedSpaces|am\.cdsArchive') {
            $jvmOpts.Add($opt)
        }
    }
}

$argsList = New-Object System.Collections.Generic.List[string]
foreach ($o in $jvmOpts) { $argsList.Add($o) }
$argsList.Add("-Dabsentmotion.bridge.port=$Port")
$argsList.Add('-cp')
$argsList.Add(($cp -join ';'))
$argsList.Add('AbsentMotionHelper')
$argsList.Add('--live-bridge')

Write-Host "[launch-live] Launching AbsentMotion PC with Live MCP Bridge on http://127.0.0.1:$Port ..."
Start-Process -FilePath $JavaExe -ArgumentList $argsList -WorkingDirectory $InstallDir
