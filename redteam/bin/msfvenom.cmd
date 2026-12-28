@echo off
call "%USERPROFILE%\.local\bin\msfvenom.CMD" %*
exit /b %ERRORLEVEL%
