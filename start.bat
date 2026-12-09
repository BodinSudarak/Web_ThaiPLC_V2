@echo off
title ThaiPLC IoT V2
cd /d "%~dp0"

REM --- check Node.js ---
where node >nul 2>nul
if errorlevel 1 goto nonode

REM --- first run: install libraries ---
if exist node_modules goto run
echo Installing libraries - first run ...
call npm install --omit=dev

:run
echo Starting ThaiPLC IoT V2 ...
node --no-warnings server.js
echo.
echo Program stopped. Restarting in 5 seconds - close this window to stop.
timeout /t 5 /nobreak >nul
goto run

:nonode
echo.
echo [ERROR] Node.js not found. Please install Node.js 22.13 or newer from https://nodejs.org
pause
