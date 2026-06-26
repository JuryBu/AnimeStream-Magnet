@echo off
chcp 65001 >nul
title AnimeStream-Magnet ✨
color 0B

echo.
echo  ╔══════════════════════════════════════════════════════════════╗
echo  ║                                                              ║
echo  ║     ✨  AnimeStream-Magnet  ✨                               ║
echo  ║     二次元风格磁力链接流媒体播放器                           ║
echo  ║                                                              ║
echo  ╚══════════════════════════════════════════════════════════════╝
echo.

:: 切换到脚本所在目录
cd /d "%~dp0"

:: 检查 Node.js 是否安装
echo [1/3] 检查 Node.js 环境...
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo.
    echo  ❌ 错误: 未检测到 Node.js！
    echo.
    echo  请先安装 Node.js:
    echo  下载地址: https://nodejs.org/
    echo.
    pause
    exit /b 1
)

for /f "tokens=*" %%i in ('node -v') do set NODE_VERSION=%%i
echo  ✓ Node.js 版本: %NODE_VERSION%

:: 检查 npm
echo.
echo [2/3] 检查 npm...
where npm >nul 2>nul
if %errorlevel% neq 0 (
    echo  ❌ 错误: 未检测到 npm！
    pause
    exit /b 1
)

for /f "tokens=*" %%i in ('npm -v') do set NPM_VERSION=%%i
echo  ✓ npm 版本: %NPM_VERSION%

:: 检查是否需要安装依赖
echo.
echo [3/3] 检查项目依赖...

if not exist "node_modules" (
    echo  📦 首次运行，正在安装依赖...
    echo  (这可能需要几分钟，请耐心等待)
    echo.
    call npm install
    if %errorlevel% neq 0 (
        echo.
        echo  ❌ 依赖安装失败！
        pause
        exit /b 1
    )
    echo.
    echo  ✓ 依赖安装完成！
) else (
    echo  ✓ 依赖已安装
)

echo.
echo  ═══════════════════════════════════════════════════════════════
echo.
echo  🚀 正在启动 AnimeStream-Magnet...
echo.
echo  提示:
echo  - Electron 应用将自动打开
echo  - 这个窗口会显示运行日志
echo  - 关闭此窗口将停止应用
echo.
echo  ═══════════════════════════════════════════════════════════════
echo.

:: 直接启动 Vite 和 Electron（不使用 concurrently）
:: 先启动 Vite 服务器
start /B cmd /c "npm run dev:vite"

:: 等待 Vite 启动
echo  ⏳ 等待开发服务器启动...
:wait_vite
timeout /t 1 /nobreak >nul
curl -s http://localhost:5173 >nul 2>nul
if %errorlevel% neq 0 goto wait_vite

echo  ✓ Vite 服务器已就绪
echo.
echo  🎬 启动 Electron 应用...
echo.

:: 启动 Electron
call npx electron .

:: 应用退出后清理
echo.
echo  应用已退出。正在清理...
taskkill /f /im node.exe >nul 2>nul

echo  已清理完毕。
pause
