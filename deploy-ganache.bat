@echo off
setlocal EnableDelayedExpansion
title Deploy to Ganache
pushd "%~dp0blockchain"

echo ==============================================================
echo        DEPLOYING SMART CONTRACT TO GANACHE
echo ==============================================================
echo.
echo Make sure start-ganache.bat is running in another terminal!
echo.
node scripts/deploy-ethereum.js
set DEPLOY_ERR=%ERRORLEVEL%
echo.

popd
exit /b %DEPLOY_ERR%
