@echo off
if not exist "%~dp0scripts\uninstall.ps1" (
  echo Download the Windows plugin package and extract the entire ZIP before running this launcher.
  pause
  exit /b 1
)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\uninstall.ps1"
exit /b %ERRORLEVEL%
