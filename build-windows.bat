@echo off
setlocal
title Atrium - Build Windows Installer
cd /d "%~dp0"
node scripts\deploy.mjs
if errorlevel 1 pause
