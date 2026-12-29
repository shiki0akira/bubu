@echo off
rem Start the bubu service (if it is not running yet) and open it in its own window.
cd /d "%~dp0"
curl -s -o nul http://localhost:4747/ || start "bubu" /min node bin\bubu.js start
timeout /t 2 /nobreak >nul
start "" msedge --app=http://localhost:4747/
