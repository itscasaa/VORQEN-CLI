@echo off
rem ZAP launcher wrapper - runs zap.bat from its install dir so relative jar resolves
pushd "%USERPROFILE%\tools\zap\ZAP_2.17.1"
call zap.bat %*
popd
