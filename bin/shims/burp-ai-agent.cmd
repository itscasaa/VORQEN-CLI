@echo off
REM Windows shim for burp-ai-agent (six2dez) - Burp Suite extension build
setlocal
set "TOOLDIR=%USERPROFILE%\.agents\tools\burp-ai-agent"
if not exist "%TOOLDIR%\gradlew.bat" (
  echo [burp-ai-agent] repo tidak ditemukan di %TOOLDIR% 1>&2
  exit /b 1
)
pushd "%TOOLDIR%"
if "%~1"=="" (
  call gradlew.bat fullJar --no-daemon
) else (
  call gradlew.bat %* --no-daemon
)
set "RC=%ERRORLEVEL%"
popd
exit /b %RC%
