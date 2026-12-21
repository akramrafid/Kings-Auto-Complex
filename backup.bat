@echo off
title Kings Auto Complex - Backup
cd /d "%~dp0"
node --no-warnings web\scripts\backup.mjs
pause
