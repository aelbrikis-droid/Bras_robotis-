@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist .venv (
  echo Premiere utilisation : installation, patientez...
  python -m venv .venv || goto erreur
  .venv\Scripts\python -m pip install -r serveur\requirements.txt || goto erreur
)
start "" /b cmd /c "timeout /t 3 >nul & start http://127.0.0.1:8000"
.venv\Scripts\python -m serveur.main
goto :eof
:erreur
echo.
echo L'installation a echoue. Verifiez que Python 3.10 ou plus est installe et qu'Internet est accessible.
rmdir /s /q .venv 2>nul
pause
