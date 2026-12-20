@echo off
setlocal
for %%I in ("%~dp0..") do set "ROOT=%%~fI"
pushd "%ROOT%" || exit /b 1
if not exist ".venv\Scripts\python.exe" (
    echo Run scripts\setup.bat first.
    popd
    exit /b 1
)
.venv\Scripts\python.exe -m pip install --only-binary=:all: --extra-index-url https://abetlen.github.io/llama-cpp-python/whl/cpu -r python\llm_service\requirements.txt
if errorlevel 1 (
    echo Local LLM install failed. Check your Python version and network connection.
    popd
    exit /b 1
)
echo Install a GGUF model as models\qwen2.5.gguf, models\llama3.1.gguf or models\gemma2.gguf.
popd
