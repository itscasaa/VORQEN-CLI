$ErrorActionPreference = 'Stop'

$McpRoot = Split-Path -Parent $PSScriptRoot
$JvmSrc = Join-Path $McpRoot 'jvm\src'
$JvmBuild = Join-Path $McpRoot 'jvm\build'
$ClassesDir = Join-Path $JvmBuild 'classes'
$OutJar = Join-Path $JvmBuild 'absentmotion-helper.jar'

$InstallDir = if ($env:ABSENTMOTION_INSTALL_DIR) { $env:ABSENTMOTION_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA 'Programs\AbsentMotion' }
$AppDir = Join-Path $InstallDir 'app'

if (-not (Test-Path $AppDir)) {
    throw "AbsentMotion app directory not found at: $AppDir"
}

# Find javac (JDK 21 preferred)
$javac = (Get-Command javac -ErrorAction SilentlyContinue).Source
if (-not $javac) {
    $candidates = Get-ChildItem 'C:\Program Files' -Recurse -Filter 'javac.exe' -Depth 4 -ErrorAction SilentlyContinue
    if ($candidates) { $javac = $candidates[0].FullName }
}
if (-not $javac) {
    throw "javac.exe not found! Install JDK 21 (e.g. Microsoft OpenJDK 21) to build the JVM helper."
}

$jarTool = Join-Path (Split-Path -Parent $javac) 'jar.exe'
if (-not (Test-Path $jarTool)) {
    throw "jar.exe not found next to javac.exe"
}

$cpJars = (Get-ChildItem -LiteralPath $AppDir -Filter '*.jar' | ForEach-Object { $_.FullName }) -join ';'

if (Test-Path $ClassesDir) {
    Remove-Item -LiteralPath $ClassesDir -Recurse -Force
}
New-Item -ItemType Directory -Path $ClassesDir -Force | Out-Null

$javaFiles = Get-ChildItem -LiteralPath $JvmSrc -Filter '*.java' -Recurse | ForEach-Object { $_.FullName }
if (-not $javaFiles) {
    throw "No .java source files found in $JvmSrc"
}

Write-Host "[build-jvm] Compiling with $javac ..."
& $javac --release 21 -encoding UTF-8 -cp $cpJars -d $ClassesDir $javaFiles
if ($LASTEXITCODE -ne 0) {
    throw "javac compilation failed with exit code $LASTEXITCODE"
}

Write-Host "[build-jvm] Packaging $OutJar ..."
& $jarTool cf $OutJar -C $ClassesDir .
if ($LASTEXITCODE -ne 0) {
    throw "jar packaging failed with exit code $LASTEXITCODE"
}

Write-Host "[build-jvm] SUCCESS: $OutJar"
