@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================================
echo   EqleemYar - Climate Architect (Climate Consultant 6.0)
echo ============================================================
where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js is not installed on this computer.
  echo Please install Node.js LTS from https://nodejs.org and run again.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [1/3] Installing dependencies for the first time...
  call npm.cmd install
  if %errorlevel% neq 0 (
    echo [ERROR] npm install failed. Check your internet connection.
    pause
    exit /b 1
  )
)

if not exist "dist\index.html" (
  echo [2/3] Building web interface...
  call npm.cmd run build
)

echo [3/3] Starting server at http://localhost:3456 ...
start "" http://localhost:3456
call npx.cmd tsx server/index.ts
pause
