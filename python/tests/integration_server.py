"""Run the translation API with isolated model files and deterministic inference."""

import json
import os
import sys
from itertools import cycle
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch

import uvicorn

from python.llm_service import llm_server as service


def complete(*, messages, **options):
    text = messages[-1]["content"]
    reason = next(retry_results) if text == "Retry once" else "stop"
    content = json.dumps({"translation": f"Received: {text}"})
    if text == "Malformed response":
        content = "[]"
    return {"choices": [{"finish_reason": reason, "message": {"content": content}}]}


if __name__ == "__main__":
    runtime = Mock()
    retry_results = cycle(["length", "stop"])
    runtime.Llama.return_value.create_chat_completion.side_effect = complete
    with TemporaryDirectory() as directory, patch.dict(sys.modules, {"llama_cpp": runtime}):
        service.MODELS_DIR = service.downloads.directory = Path(directory)
        (service.MODELS_DIR / service.MODEL_FILES["qwen2.5"]).touch()
        uvicorn.run(service.app, host="127.0.0.1", port=int(os.environ["QWQ_LLM_PORT"]))
