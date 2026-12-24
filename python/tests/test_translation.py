import json
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch

from fastapi import HTTPException

from python.llm_service import llm_server as service


class TranslationTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        root = Path(directory.name)
        self.model_file = root / service.MODEL_FILES["qwen2.5"]
        self.runtime = Mock()
        self.model = self.runtime.Llama.return_value
        for override in (
            patch.object(service, "MODELS_DIR", root),
            patch.dict(sys.modules, {"llama_cpp": self.runtime}),
            patch.dict(service.os.environ, {"QWQ_LLM_GPU_LAYERS": "0"}),
        ):
            override.start()
            self.addCleanup(override.stop)

    async def test_empty_input_and_missing_file_never_load_weights(self):
        for text, status in [("  ", 400), ("Hello", 503)]:
            with self.subTest(text=text):
                with self.assertRaises(HTTPException) as error:
                    await service.translate(service.TranslationRequest(text=text))
                self.assertEqual(error.exception.status_code, status)
        self.runtime.Llama.assert_not_called()

    async def test_translation_releases_model_after_success(self):
        self.model_file.touch()
        content = json.dumps({"translation": " Привет! "})
        self.model.create_chat_completion.return_value = {
            "choices": [{"finish_reason": "stop", "message": {"content": content}}]
        }
        result = await service.translate(service.TranslationRequest(text="Hello!"))
        self.assertEqual(result, {"translation": "Привет!"})
        self.model.close.assert_called_once_with()
        self.assertIsNone(service.loaded_model)

    async def test_invalid_translation_also_releases_model(self):
        self.model_file.touch()
        self.model.create_chat_completion.return_value = {
            "choices": [{"finish_reason": "stop", "message": {"content": "not JSON"}}]
        }
        with self.assertRaises(HTTPException) as error:
            await service.translate(service.TranslationRequest(text="Hello!"))
        self.assertEqual(error.exception.status_code, 502)
        self.model.close.assert_called_once_with()
        self.assertIsNone(service.loaded_model)
