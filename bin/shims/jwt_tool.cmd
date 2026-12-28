@echo off
REM Windows shim for jwt_tool (ticarpi/jwt_tool)
setlocal
set "PYTHONUTF8=1"
set "PYTHONWARNINGS=ignore:urllib3"
set "TOOLDIR=%USERPROFILE%\.agents\tools\jwt_tool"
if not exist "%TOOLDIR%\jwt_tool.py" (
  echo [jwt_tool] repo tidak ditemukan di %TOOLDIR% 1>&2
  exit /b 1
)
python "%TOOLDIR%\jwt_tool.py" %*
exit /b %ERRORLEVEL%
