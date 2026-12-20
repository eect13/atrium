@echo off
setlocal
title Atrium - Build All Releases
cd /d "%~dp0"
node scripts\deploy.mjs
if errorlevel 1 (
  pause
  exit /b 1
)
node scripts\pack-android.mjs
if errorlevel 1 (
  pause
  exit /b 1
)
echo.
echo   All installers written to releases\
pause
