@echo off
setlocal EnableDelayedExpansion
pushd "%~dp0"
title Smart THOTA - Master Startup

echo ==============================================================
echo        SMART THOTA - MASTER SYSTEM STARTUP
echo ==============================================================
echo.
echo Cleaning up any old running Ganache instances...
for /f "tokens=5" %%a in ('netstat -aon ^| find ":8545" ^| find "LISTENING"') do taskkill /f /pid %%a >nul 2>&1
echo.

if exist "%~dp0backend\node_modules\.bin\ganache.cmd" (
    echo [1/3] Starting Lightweight Ganache Blockchain ^(Port 8545^)...
    start "Ganache Local Blockchain" cmd /k "call ""%~dp0start-ganache.bat"""
    echo Waiting for blockchain to boot up...
    ping 127.0.0.1 -n 6 >nul
    echo [2/3] Compiling and Deploying Smart Contract...
    call "%~dp0deploy-ganache.bat"
) else (
    echo [1/3] Local Ganache not installed - running with active MongoDB MiniChain / EVM fallback.
    echo [2/3] Skipping optional Ganache contract deploy...
)

echo [3/3] Starting the Backend and Frontend Services...
call "%~dp0start-ethereum-demo.bat"
popd
