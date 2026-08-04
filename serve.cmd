@echo off
chcp 936 >nul 2>&1
cd /d "%~dp0"

rem ===== 定位 Node.js（不依赖环境变量，兼容各种安装位置） =====
set "NODE="
where node >nul 2>&1
if not errorlevel 1 (
  for /f "delims=" %%P in ('where node') do (
    if not defined NODE set "NODE=%%P"
  )
)
if not defined NODE (
  for %%D in (
    "%ProgramFiles%\nodejs\node.exe"
    "%ProgramFiles(x86)%\nodejs\node.exe"
    "%LocalAppData%\Programs\nodejs\node.exe"
    "D:\PROGRAM FILES\nodejs\node.exe"
    "C:\Program Files\nodejs\node.exe"
    "C:\nodejs\node.exe"
  ) do (
    if exist "%%~D" if not defined NODE set "NODE=%%~D"
  )
)
if not defined NODE (
  echo.
  echo  [错误] 没有找到 Node.js 运行环境！
  echo  请先安装 Node.js（安装时一路下一步即可）：
  echo      https://nodejs.org
  echo  安装完成后，再重新双击 serve.cmd 启动。
  echo.
  pause
  exit /b 1
)

echo  CastEyes 服务器进程 (Node.js)：
echo    %NODE%
echo  按 Ctrl+C 或直接关闭本窗口即可停止服务器。
echo.
"%NODE%" "%~dp0serve_direct.js"

echo.
echo  服务器已停止，按任意键关闭窗口。
pause