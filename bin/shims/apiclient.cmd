@echo off
REM Windows shim for APIClient (NDevTK/APIClient) - concolic browser
setlocal
set "TOOLDIR=%USERPROFILE%\.agents\tools\APIClient"
if not exist "%TOOLDIR%\engine\build.mjs" (
  echo [apiclient] repo tidak ditemukan di %TOOLDIR% 1>&2
  exit /b 1
)
if /I "%~1"=="-h" goto :usage
if /I "%~1"=="--help" goto :usage
if "%~1"=="" goto :usage
if /I "%~1"=="build" (
  pushd "%TOOLDIR%"
  node engine\build.mjs
  set "RC=%ERRORLEVEL%"
  popd
  exit /b %RC%
)
if /I "%~1"=="host" (
  pushd "%TOOLDIR%"
  node engine\build.mjs native-host
  set "RC=%ERRORLEVEL%"
  popd
  exit /b %RC%
)
if exist "%TOOLDIR%\engine\host\out\apiclient-host.exe" (
  "%TOOLDIR%\engine\host\out\apiclient-host.exe" %*
  exit /b %ERRORLEVEL%
)
echo [apiclient] Binary engine\host\out\apiclient-host.exe belum di-build. 1>&2
echo [apiclient] Prereq build: Node 22 + clang 18 + Rust 1.97 + emsdk di engine\.work\emsdk (atau WSL Ubuntu). 1>&2
echo [apiclient] Jalankan 'apiclient build' lalu 'apiclient host' setelah prereq siap. 1>&2
exit /b 1

:usage
echo APIClient Windows shim (%TOOLDIR%)
echo Usage:
echo   apiclient build           Build WASM engine (butuh clang 18 + emsdk)
echo   apiclient host            Build native Rust host
echo   apiclient ^<host-args^>     Jalankan engine\host\out\apiclient-host.exe (setelah build)
exit /b 0
