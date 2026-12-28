@echo off
setlocal
call "%~dp0agy2.cmd" --dangerously-skip-permissions %*
endlocal & exit /b %ERRORLEVEL%
