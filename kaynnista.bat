@echo off
chcp 65001 >nul
title Laumakartta
cd /d "%~dp0"
python -m laumakartta %*
if errorlevel 1 pause
