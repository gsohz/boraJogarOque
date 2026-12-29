@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Instale o Node.js em https://nodejs.org e tente de novo. & pause & exit /b)
start "" /b cmd /c "%SystemRoot%\System32\timeout.exe /t 2 /nobreak >nul & start http://localhost:4321"
node server.mjs
pause
