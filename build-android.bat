@echo off
setlocal
title Atrium - Build Android APK
cd /d "%~dp0"
node scripts\pack-android.mjs
if errorlevel 1 pause
