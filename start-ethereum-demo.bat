@echo off
setlocal EnableDelayedExpansion
pushd "%~dp0"
title Smart THOTA - Ethereum L2 Startup

echo ==============================================================
echo        SMART THOTA - ETHEREUM / MINICHAIN LAUNCHER
echo ==============================================================
echo.
echo Cleaning up any old running instances on ports 5000 / 5173...
for /f "tokens=5" %%a in ('netstat -aon ^| find ":5000" ^| find "LISTENING"') do taskkill /f /pid %%a >nul 2>&1
for /f "tokens=5" %%a in ('netstat -aon ^| find ":5173" ^| find "LISTENING"') do taskkill /f /pid %%a >nul 2>&1
powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='mongod.exe'\" | Where-Object { $_.CommandLine -like '*Organ-Transport-System*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }" >nul 2>&1
ping 127.0.0.1 -n 3 >nul
echo.

echo Starting Node.js Backend Server (Port 5000)...
start "Smart THOTA Backend" /D "%~dp0backend" cmd /k "node src/server.js"

echo Waiting for Backend and database to come online...
powershell -NoProfile -Command "for ($i=0; $i -lt 30; $i++) { try { $r = Invoke-WebRequest -Uri 'http://localhost:5000/api/v1/health' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { Write-Host '[OK] Backend online at http://localhost:5000'; exit 0 } } catch {}; Start-Sleep -Seconds 1 }; Write-Host '[WARN] Backend startup took longer than 30s - check Smart THOTA Backend window'; exit 0"

echo Starting React Frontend (Port 5173)...
start "Smart THOTA Frontend" /D "%~dp0frontend" cmd /k "npm run dev"

powershell -NoProfile -Command "for ($i=0; $i -lt 15; $i++) { try { $r = Invoke-WebRequest -Uri 'http://localhost:5173/' -UseBasicParsing -TimeoutSec 2; if ($r.StatusCode -eq 200) { Write-Host '[OK] Frontend online at http://localhost:5173'; exit 0 } } catch {}; Start-Sleep -Seconds 1 }"

echo.
echo ==============================================================
echo Launch Complete! Opening http://localhost:5173 in browser...
echo ==============================================================
start "" "http://localhost:5173"
popd
