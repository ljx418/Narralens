@echo off
setlocal
if /I "%~1"=="--m5" (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\windows\Start-Narralens.ps1"
  exit /b
)
if /I "%~1"=="--host" (
  call "%~dp0Narralens-Personal-V1.cmd"
  exit /b
)
if not defined NARRALENS_DISTRO set "NARRALENS_DISTRO=Ubuntu-24.04"
set "mode=--browser"
if /I "%~1"=="--check" set "mode=--check"
wsl.exe -d %NARRALENS_DISTRO% --cd "%~dp0." --exec python3 -B skills/narralens/auto-edit/studio.py %mode%
if errorlevel 1 (
  if /I "%~1"=="--desktop" exit /b 1
  if /I "%~1"=="--check" exit /b 1
  pause
)
