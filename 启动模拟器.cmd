@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is required.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Run npm install in this directory first.
  pause
  exit /b 1
)
echo Starting local emulator. Press Ctrl+C here to stop.
if exist dist\index.html (
  node --import tsx server/main.ts --production --open %*
) else (
  node --import tsx server/main.ts --open %*
)
pause
