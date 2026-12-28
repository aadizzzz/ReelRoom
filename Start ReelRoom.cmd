@echo off
setlocal
title ReelRoom - Private media library
cd /d "%~dp0"
where.exe node.exe >nul 2>&1
if errorlevel 1 (
  echo This laptop needs Node.js 22.14 or newer.
  pause
  exit /b 1
)
node.exe server\run.mjs --open
if errorlevel 1 pause
