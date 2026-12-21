@echo off
setlocal
title Atrium - 1-Click Local Web Preview
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Error: Node.js is not installed or not in PATH.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Installing dependencies...
  call npm.cmd install
  if errorlevel 1 (
    echo Failed to install dependencies.
    pause
    exit /b 1
  )
)

if /I "%~1"=="--dev" (
  echo.
  echo   Atrium local dev server starting with live reload ^(HMR^)...
  echo   Opening browser automatically ^(http://127.0.0.1:4173^)
  echo   Press Ctrl+C to stop the server.
  echo.
  call npx.cmd vite --host 127.0.0.1 --port 4173 --open
  if errorlevel 1 (
    echo.
    echo Dev server exited with an error.
    pause
    exit /b 1
  )
  exit /b 0
)

node -e "const fs=require('fs'),p=require('path');const out='dist/index.html';if(!fs.existsSync(out))process.exit(1);const m=fs.statSync(out).mtimeMs;for(const f of ['index.html','vite.config.ts','package.json']){if(fs.existsSync(f)&&fs.statSync(f).mtimeMs>m)process.exit(1);}function walk(d){for(const f of fs.readdirSync(d,{withFileTypes:true})){const fp=p.join(d,f.name);if(f.isDirectory())walk(fp);else if(fs.statSync(fp).mtimeMs>m)process.exit(1);}}walk('src');"
if errorlevel 1 (
  echo Building latest Atrium web bundle...
  call npm.cmd run build
  if errorlevel 1 (
    echo Build failed.
    pause
    exit /b 1
  )
)

echo.
echo   Atrium local web preview starting...
echo   Opening browser automatically (default http://127.0.0.1:4173)
echo   Tip: run "preview-web.bat --dev" for instant live reload while editing.
echo   Press Ctrl+C to stop the server.
echo.

call npx.cmd vite preview --host 127.0.0.1 --port 4173 --open
if errorlevel 1 (
  echo.
  echo Preview server exited with an error.
  pause
  exit /b 1
)
