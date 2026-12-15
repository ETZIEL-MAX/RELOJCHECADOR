@echo off
rem RELOchecador para RH: se conecta al servidor de la empresa (la tablet) por VPN.
cd /d "%~dp0\.."
node windows\relo-rh.mjs con-servidor %*
if errorlevel 1 pause
