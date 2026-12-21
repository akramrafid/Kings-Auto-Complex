@echo off
title Kings Auto Complex — Operations Server
cd /d "%~dp0"
echo Starting Kings Auto Complex on http://127.0.0.1:3000 ...
start "" http://127.0.0.1:3000
if exist "web\.next\standalone\server.js" (
  set PORT=3000
  set HOSTNAME=127.0.0.1
  node "web\.next\standalone\server.js"
) else (
  call npm run dev
)
