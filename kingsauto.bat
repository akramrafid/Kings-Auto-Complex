@echo off
title Kings Auto Complex
cd /d "%~dp0web"
set "URL=http://127.0.0.1:3000"

rem Already running, such as after a second double-click: just open it.
curl -s %URL%/login | findstr Kings >nul && ( start "" %URL% & exit /b )

if not exist node_modules (
  echo First run: downloading what the app needs. This needs the internet once...
  call npm ci
  if errorlevel 1 ( echo The download failed. & pause & exit /b 1 )
)
if not exist ".next\BUILD_ID" (
  echo First run: building the app. This takes about a minute...
  call npm run build
  if errorlevel 1 ( echo The build failed. & pause & exit /b 1 )
)

echo Keep this window open while the shop is working.
rem Opens the browser once this app answers.
start "" /b cmd /c "curl -s --retry 60 --retry-delay 1 --retry-connrefused %URL%/login | findstr Kings >nul && start %URL%"
call npm run start
echo The server has stopped.
pause
