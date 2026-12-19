@echo off
"%SystemRoot%\System32\chcp.com" 65001 >nul
setlocal
title Instalador de Atalaya
rem Instalador de Atalaya para Windows: doble clic y hace todo, sin administrador.
rem Parametros opcionales (ver docs\MANUAL.md): -Destino <carpeta> -Plugins "jira,atalaya-notes" -Puerto 4810
rem   -SoloComprobar -NoInstalarHerramientas -SinAccesoDirecto -NoAbrir -SinRegistrarClaude
set "PM_CODIGO=0"
if not exist "%~dp0installer\windows\Instalar-Atalaya.ps1" (
  echo No se encuentra installer\windows\Instalar-Atalaya.ps1 junto a este fichero. Descarga Atalaya completo y vuelve a abrirlo.
  set "PM_CODIGO=1"
  goto fin
)
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0installer\windows\Instalar-Atalaya.ps1" %*
set "PM_CODIGO=%ERRORLEVEL%"
if "%PM_CODIGO%"=="1" echo PowerShell no ha podido ejecutar el instalador. Si tu equipo no permite ejecutar guiones de PowerShell, pide a IT que lo permita y vuelve a abrir "Instalar Atalaya.cmd".
:fin
if not "%ATALAYA_SIN_PAUSA%"=="1" pause
exit /b %PM_CODIGO%
