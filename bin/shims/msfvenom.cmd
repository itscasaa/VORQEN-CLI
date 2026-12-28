@echo off
REM Windows shim for msfvenom
setlocal
set "MSFROOT=%USERPROFILE%\pentest-tools\metasploit-framework"
if not exist "%MSFROOT%\msfvenom" (
  echo [msfvenom] framework tidak ditemukan di %MSFROOT% 1>&2
  exit /b 1
)
where ruby >nul 2>&1
if errorlevel 1 (
  if exist "C:\Ruby33-x64\bin\ruby.exe" (
    set "PATH=C:\Ruby33-x64\bin;%PATH%"
  )
)
set "BUNDLE_GEMFILE=%MSFROOT%\Gemfile"
set "RUBYOPT=-W0"
ruby "%MSFROOT%\msfvenom" %*
exit /b %ERRORLEVEL%
