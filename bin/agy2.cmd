@echo off
setlocal
set "AGY2_BIN=%LOCALAPPDATA%\agy2\bin\agy.exe"
if not exist "%AGY2_BIN%" (
    if exist "%LOCALAPPDATA%\agy\bin\agy.exe" (
        if not exist "%LOCALAPPDATA%\agy2\bin" mkdir "%LOCALAPPDATA%\agy2\bin"
        copy /Y "%LOCALAPPDATA%\agy\bin\agy.exe" "%AGY2_BIN%" >nul
    ) else if exist "%USERPROFILE%\.gemini\antigravity-cli\agy.exe" (
        if not exist "%LOCALAPPDATA%\agy2\bin" mkdir "%LOCALAPPDATA%\agy2\bin"
        copy /Y "%USERPROFILE%\.gemini\antigravity-cli\agy.exe" "%AGY2_BIN%" >nul
    )
)
if exist "%AGY2_BIN%" (
    set "AGY_BIN=%AGY2_BIN%"
)
set "AGY_DATA_DIR_NAME=antigravity-ag2"
node "%LOCALAPPDATA%\agy2\free-antigravity-cli\dist\cli.js" %*
endlocal & exit /b %ERRORLEVEL%
