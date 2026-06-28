@echo off
title AnimeStream-Magnet
color 0B

echo.
echo   ==================================================
echo          A N I M E S T R E A M  -  M A G N E T
echo          Magnet Parse  .  Stream  .  Save
echo   ==================================================
echo.

cd /d "%~dp0"

echo  [1/3] Checking Node.js ...
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo   [X] Node.js not found. Install from https://nodejs.org/
    pause
    exit /b 1
)
for /f "tokens=*" %%i in ('node -v') do echo   [OK] Node.js %%i

echo  [2/3] Checking dependencies ...
if not exist "node_modules" (
    echo   [*] First run, installing dependencies ^(may take a few minutes^) ...
    call npm install
    if %errorlevel% neq 0 (
        echo   [X] npm install failed
        pause
        exit /b 1
    )
)
echo   [OK] Dependencies ready

echo  [3/3] Starting dev server ...
start /B cmd /c "npm run dev:vite"

:wait_vite
timeout /t 1 /nobreak >nul
curl -s http://localhost:5173 >nul 2>nul
if %errorlevel% neq 0 goto wait_vite
echo   [OK] Server ready, launching app ...
echo.

:: Launch electron directly via its exe -- faster than "npx electron"
:: (npx re-resolves the package every time, which adds a few seconds)
".\node_modules\electron\dist\electron.exe" .

:: Cleanup on exit: ONLY this project's processes.
:: The old script ran "taskkill /f /im node.exe" which killed ALL node
:: processes (including your other projects). Now we only kill electron
:: and the vite node bound to port 5173.
echo.
echo  App exited, cleaning up ...
taskkill /f /im electron.exe >nul 2>nul
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":5173" ^| findstr "LISTENING"') do taskkill /f /pid %%a >nul 2>nul
echo  Done.
pause
