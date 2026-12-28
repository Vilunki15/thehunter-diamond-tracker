@echo off
chcp 65001 >nul
title Laumakartta
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Tarvitset Node.js:n. Asenna se osoitteesta https://nodejs.org ja käynnistä tämä uudelleen.
  pause
  exit /b 1
)
node server.js %*
if errorlevel 1 pause
