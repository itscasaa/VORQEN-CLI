@echo off
setlocal
set "PYTHONUTF8=1"
python "%USERPROFILE%\.gemini\antigravity-ag2\redteam\rt.py" %*
exit /b %ERRORLEVEL%
