@echo off
title Diamond Tracker
cd /d "%~dp0"
if not exist server.js (
  echo Some files are missing. If you opened this inside a zip file, close this window,
  echo right-click the zip, choose "Extract All", and start it from the new folder.
  pause
  exit /b 1
)
set "NODE=%~dp0node\node.exe"
if exist "%NODE%" goto run
set "NODE=node"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is needed. Install it from https://nodejs.org and start this again.
  pause
  exit /b 1
)
:run
"%NODE%" server.js %*
if errorlevel 1 pause
