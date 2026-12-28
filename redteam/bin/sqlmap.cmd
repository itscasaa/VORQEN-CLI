@echo off
"%USERPROFILE%\go\bin\sqlmap.EXE" %*
exit /b %ERRORLEVEL%
