@echo off
setlocal
if not defined NARRALENS_DISTRO set "NARRALENS_DISTRO=Ubuntu-24.04"
wsl.exe -d "%NARRALENS_DISTRO%" --cd "%~dp0." --exec bash -lc "bash skills/narralens/auto-edit/start-codex.sh"
if errorlevel 1 pause
