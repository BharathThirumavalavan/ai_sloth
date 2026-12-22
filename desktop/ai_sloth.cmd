@echo off
setlocal
set "app=%~dp0"
set "py=%AI_SLOTH_PY%"
if not defined py if exist "%app%..\python\python.exe" set "py=%app%..\python\python.exe"
if not defined py if exist "%app%..\.venv\Scripts\python.exe" set "py=%app%..\.venv\Scripts\python.exe"
if not defined py set "py=%app%..\python\python.exe"
if not exist "%py%" (echo ai_sloth: this copy has no Python of its own at "%py%". In a source checkout, run desktop/tools/build_python.py once. 1>&2 & exit /b 1)
"%py%" -X utf8 "%app%cli.py" %*
exit /b %errorlevel%
