@echo off
title Diamond Tracker
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is needed. Install it from https://nodejs.org and start this again.
  pause
  exit /b 1
)
node server.js %*
if errorlevel 1 pause
