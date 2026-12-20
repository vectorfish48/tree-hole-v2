@echo off
setlocal
cd /d "%~dp0"

set "STUDENT_ID=249210319"
set "PORT=3000"
set "PUBLIC_URL=https://treehole249210319x7k2.loca.lt/249210319/"

echo.
echo Tree Hole V2
echo Local:  http://localhost:3000/249210319/
echo Public: %PUBLIC_URL%
echo.

powershell -NoProfile -Command "if (-not (Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue)) { Start-Process node -ArgumentList 'server.js' -WorkingDirectory '%CD%' -WindowStyle Hidden }"
timeout /t 2 /nobreak >nul

:tunnel
echo Opening public tunnel...
call npx.cmd -y localtunnel --port 3000 --subdomain treehole249210319x7k2
echo.
echo Tunnel disconnected. Reconnecting in 5 seconds...
timeout /t 5 /nobreak >nul
goto tunnel
