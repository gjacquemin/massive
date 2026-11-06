@echo off
cd /d "%~dp0"
call npm ci
if errorlevel 1 goto fail
call npm run dist:win
if errorlevel 1 goto fail
start "" "dist"
exit /b 0
:fail
pause
exit /b 1
