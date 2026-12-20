@echo off
chcp 65001 >nul
setlocal
title SmallGame with LLM
cd /d "%~dp0"

set "PY_CMD="
if exist "%~dp0.venv\Scripts\python.exe" (
  set "PY_CMD=%~dp0.venv\Scripts\python.exe"
) else if exist "%~dp0reference\cedarduet\.venv\Scripts\python.exe" (
  set "PY_CMD=%~dp0reference\cedarduet\.venv\Scripts\python.exe"
  set "DUEL_USE_CURRENT_PYTHON=1"
)

echo ==================================================
echo   SmallGame with LLM - Local AI Game Platform
echo ==================================================
echo.

if defined PY_CMD (
  "%PY_CMD%" "%~dp0scripts\import_reference_data.py"
  "%PY_CMD%" "%~dp0scripts\local.py" web %*
) else (
  where py >nul 2>nul
  if errorlevel 1 (
    python "%~dp0scripts\import_reference_data.py"
    python "%~dp0scripts\local.py" web %*
  ) else (
    py -3 "%~dp0scripts\import_reference_data.py"
    py -3 "%~dp0scripts\local.py" web %*
  )
)

set "EXIT_CODE=%errorlevel%"
if not "%EXIT_CODE%"=="0" (
  echo.
  echo Server exited with code %EXIT_CODE%
  pause
)
exit /b %EXIT_CODE%
