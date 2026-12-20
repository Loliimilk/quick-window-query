@echo off
setlocal
if not defined QWQ_API_ADDR set "QWQ_API_ADDR=127.0.0.1:18743"
if not defined QWQ_OCR_PORT set "QWQ_OCR_PORT=18744"
if not defined QWQ_LLM_PORT set "QWQ_LLM_PORT=18745"
if not defined QWQ_LLM_APP set "QWQ_LLM_APP=llm_server:app"
if not defined QWQ_WEB_PORT set "QWQ_WEB_PORT=15173"
if not defined QWQ_VITE_CONFIG set "QWQ_VITE_CONFIG=vite.config.ts"
if exist "%USERPROFILE%\AppData\Local\Programs\Go\1.26.11\bin\go.exe" set "PATH=%USERPROFILE%\AppData\Local\Programs\Go\1.26.11\bin;%PATH%"
if exist "%USERPROFILE%\AppData\Local\Programs\NodeJS\node.exe" set "PATH=%USERPROFILE%\AppData\Local\Programs\NodeJS;%PATH%"
if exist "%ProgramFiles%\nodejs\node.exe" set "PATH=%ProgramFiles%\nodejs;%PATH%"
if exist "%ProgramFiles%\Go\bin\go.exe" set "PATH=%ProgramFiles%\Go\bin;%PATH%"
for %%I in ("%~dp0..") do set "ROOT=%%~fI"
pushd "%ROOT%" || exit /b 1
echo Starting QwQ on these local ports:
echo   API:      %QWQ_API_ADDR%
echo   OCR:      127.0.0.1:%QWQ_OCR_PORT%
echo   Local LLM: 127.0.0.1:%QWQ_LLM_PORT%
echo   Frontend: http://127.0.0.1:%QWQ_WEB_PORT%
if not exist ".venv\Scripts\python.exe" (
    echo Run scripts\setup.bat first.
    popd
    pause
    exit /b 1
)
if not exist "frontend\node_modules" (
    echo Run scripts\setup.bat first.
    popd
    pause
    exit /b 1
)
where go >nul 2>&1
if errorlevel 1 (
    echo Go was not found in PATH.
    popd
    pause
    exit /b 1
)
where node >nul 2>&1
if errorlevel 1 (
    echo Node.js was not found in PATH.
    popd
    pause
    exit /b 1
)
if not exist "frontend\node_modules\vite\bin\vite.js" (
    echo Frontend dependencies are missing. Run scripts\setup.bat first.
    popd
    pause
    exit /b 1
)
echo Starting the OCR HTTP server in a new window...
start "QwQ OCR" /D "%ROOT%" cmd /k ".venv\Scripts\python.exe -m uvicorn ocr_server:app --app-dir python\ocr_service --host 127.0.0.1 --port %QWQ_OCR_PORT%"
powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT%\scripts\wait-for-http.ps1" -ServiceName "OCR HTTP server" -Uri "http://127.0.0.1:%QWQ_OCR_PORT%/health/live" -TimeoutSeconds 60
if errorlevel 1 (
    echo OCR HTTP server did not respond. Check the QwQ OCR window above for its startup error.
    popd
    pause
    exit /b 1
)
echo OCR HTTP server is responding. The model may still be loading; watch the QwQ OCR window.
".venv\Scripts\python.exe" -c "import llama_cpp" >nul 2>&1
if errorlevel 1 (
    echo Local LLM is not installed. Run scripts\setup-llm.bat to enable translation.
) else (
    echo Starting the local LLM HTTP server in a new window...
    start "QwQ LLM" /D "%ROOT%" cmd /k ".venv\Scripts\python.exe -m uvicorn %QWQ_LLM_APP% --app-dir python\llm_service --host 127.0.0.1 --port %QWQ_LLM_PORT%"
    powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT%\scripts\wait-for-http.ps1" -ServiceName "Local LLM" -Uri "http://127.0.0.1:%QWQ_LLM_PORT%/health" -TimeoutSeconds 30
    if errorlevel 1 echo Local LLM did not start. Check the QwQ LLM window.
)
echo Starting the backend in a new window...
start "QwQ Backend" /D "%ROOT%" cmd /k "go -C backend run -buildvcs=false ./cmd/app"
powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT%\scripts\wait-for-http.ps1" -ServiceName "Backend" -Uri "http://%QWQ_API_ADDR%/health" -TimeoutSeconds 60
if errorlevel 1 (
    echo Backend did not start. Check its window.
    popd
    pause
    exit /b 1
)
echo Backend is responding.
echo Starting the overlay and frontend in new windows...
start "QwQ Overlay" /D "%ROOT%" cmd /k .venv\Scripts\python.exe python\overlay\main.py
start "QwQ Frontend" /D "%ROOT%\frontend" cmd /k "node node_modules\vite\bin\vite.js --config %QWQ_VITE_CONFIG%"
powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT%\scripts\wait-for-http.ps1" -ServiceName "Frontend" -Uri "http://127.0.0.1:%QWQ_WEB_PORT%/" -TimeoutSeconds 60
if errorlevel 1 (
    echo Frontend did not start. Check its window.
    popd
    pause
    exit /b 1
)
if /I "%QWQ_WINDOW_MODE%"=="desktop" (
    if not exist "%LOCALAPPDATA%\QwQ\BrowserProfile" mkdir "%LOCALAPPDATA%\QwQ\BrowserProfile"
    if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" (
        start "" "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" --user-data-dir="%LOCALAPPDATA%\QwQ\BrowserProfile" --app="http://127.0.0.1:%QWQ_WEB_PORT%/"
    ) else if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" (
        start "" "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" --user-data-dir="%LOCALAPPDATA%\QwQ\BrowserProfile" --app="http://127.0.0.1:%QWQ_WEB_PORT%/"
    ) else (
        echo Microsoft Edge was not found. The desktop window cannot start.
        popd
        exit /b 1
    )
    echo QwQ is running with its own profile in %%LOCALAPPDATA%%\QwQ.
) else (
    start "" "http://127.0.0.1:%QWQ_WEB_PORT%"
    echo QwQ is running in your browser.
)
echo Close each component window to stop it.
pause
popd
