@echo off
setlocal EnableDelayedExpansion
title Ganache Local Blockchain
pushd "%~dp0backend"

echo ==============================================================
echo        STARTING GANACHE (LIGHTWEIGHT LOCAL ETHEREUM)
echo ==============================================================
echo.

if exist "node_modules\.bin\ganache.cmd" (
    echo Please keep this terminal open. It runs your local blockchain!
    echo.
    call "node_modules\.bin\ganache.cmd" --deterministic --port 8545
) else (
    echo [INFO] Local ganache binary not installed in backend\node_modules.
    echo [INFO] Backend will run cleanly using MongoDB MiniChain / EVM fallback.
)

popd
