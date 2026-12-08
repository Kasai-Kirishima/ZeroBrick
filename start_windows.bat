@echo off
chcp 65001 >nul
cd /d "%~dp0"
where py >nul 2>nul
if %errorlevel%==0 (
  start "ZeroBrick server" cmd /k "cd /d %~dp0 && py -m http.server 8000"
) else (
  start "ZeroBrick server" cmd /k "cd /d %~dp0 && python -m http.server 8000"
)
timeout /t 2 >nul
start "" http://localhost:8000
