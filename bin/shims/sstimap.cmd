@echo off
REM Windows shim for SSTImap (vladko312/SSTImap)
REM Tidak memakai pushd agar relative path user (--load-urls, --load-forms) tetap valid.
setlocal
set "PYTHONUTF8=1"
set "PYTHONWARNINGS=ignore:urllib3"
set "TOOLDIR=%USERPROFILE%\.agents\tools\SSTImap"
if not exist "%TOOLDIR%\sstimap.py" (
  echo [sstimap] repo tidak ditemukan di %TOOLDIR% 1>&2
  exit /b 1
)
python "%TOOLDIR%\sstimap.py" %*
exit /b %ERRORLEVEL%
