@echo off
title Kings Auto Complex
cd /d "%~dp0web"
if not exist ".next\BUILD_ID" (
  echo First run: building the app. This takes about a minute...
  call npm run build
  if errorlevel 1 ( echo The build failed. & pause & exit /b 1 )
)
start "" http://127.0.0.1:3000
call npm run start
echo The server has stopped.
pause
