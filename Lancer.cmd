@echo off
cd /d "%~dp0"
echo Ouvrir http://127.0.0.1:3000 dans le navigateur
node backend/server.js
pause
