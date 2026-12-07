@echo off
setlocal
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0scripts\bootstrap-windows.ps1" %*
set "nazoriExit=%errorlevel%"
if not "%nazoriExit%"=="0" if /i not "%~1"=="--mcp" pause
exit /b %nazoriExit%
