@echo off
rem Abre o Bancada instalado. Se ainda nao estiver instalado, gera o instalador e o abre.
cd /d "%~dp0"
if exist "%LOCALAPPDATA%\Programs\Bancada\Bancada.exe" (start "" "%LOCALAPPDATA%\Programs\Bancada\Bancada.exe" & exit /b 0)
where node >nul 2>nul || (echo Instale o Node.js 26 ou mais novo: https://nodejs.org & pause & exit /b 1)
if not exist node_modules (call npm install || (pause & exit /b 1))
call npm run instalador || (pause & exit /b 1)
start "" "release\Bancada-Instalador.exe"
