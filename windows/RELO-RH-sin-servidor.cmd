@echo off
rem RELOchecador para RH: corre el servidor en este mismo equipo, sin tablet ni internet.
cd /d "%~dp0\.."
node windows\relo-rh.mjs sin-servidor %*
if errorlevel 1 pause
