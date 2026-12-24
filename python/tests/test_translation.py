import asyncio
import json
import os
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event
from unittest.mock import AsyncMock, Mock, patch

import httpx
from fastapi import HTTPException

from python.llm_service import llm_server as service
from python.llm_service import translation_queue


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
            patch.object(service, "translations", service.TranslationQueue()),
            patch.dict(sys.modules, {"llama_cpp": self.runtime}),
            patch.dict(os.environ, {"QWQ_LLM_GPU_LAYERS": "0"}),
        ):
            override.start()
            self.addCleanup(override.stop)

    async def test_disconnect_interrupts_decode_and_releases_model(self):
        self.model_file.touch()
        self.runtime.ggml_abort_callback.side_effect = lambda fn: fn
        started, closed = Event(), Event()
        self.model.close.side_effect = closed.set

        def decode(**kwargs):
            abort = self.runtime.llama_set_abort_callback.call_args.args[1]
            started.set()
            for _ in range(200):
                if abort(None):
                    raise RuntimeError("decode aborted")
                closed.wait(0.01)
            raise AssertionError("decode continued after disconnect")

        self.model.create_chat_completion.side_effect = decode
        disconnected = asyncio.Event()

        async def receive():
            await disconnected.wait()
            return {"type": "http.disconnect"}

        request = Mock(receive=AsyncMock(side_effect=receive))
        task = asyncio.create_task(service.translate(service.TranslationRequest(text="Hello"), request))
        self.assertTrue(await asyncio.to_thread(started.wait, 1))
        disconnected.set()
        with self.assertRaises(HTTPException) as error:
            await asyncio.wait_for(task, 1)
        self.assertEqual(error.exception.status_code, 409)
        self.assertTrue(await asyncio.to_thread(closed.wait, 1))
        self.model.close.assert_called_once_with()

    async def test_only_latest_replacement_runs_after_busy_worker_exits(self):
        started, release = Event(), Event()
        calls = []

        def translate(text, *, job):
            calls.append(text)
            if text == "first":
                started.set()
                release.wait(3)
                job.check()
            return text

        queue = service.translations
        first = asyncio.create_task(queue.submit(None, translate, "first"))
        self.assertTrue(await asyncio.to_thread(started.wait, 1))
        try:
            middle = asyncio.create_task(queue.submit(None, translate, "middle"))
            last = asyncio.create_task(queue.submit(None, translate, "last"))
            for task in (first, middle):
                with self.assertRaises(HTTPException) as error:
                    await asyncio.wait_for(task, 1)
                self.assertEqual(error.exception.status_code, 409)
            self.assertEqual(calls, ["first"])
        finally:
            release.set()
        self.assertEqual(await asyncio.wait_for(last, 1), "last")
        self.assertEqual(calls, ["first", "last"])

    async def test_cancellation_during_load_skips_generation(self):
        self.model_file.touch()
        started, release, closed = Event(), Event(), Event()

        def load(**kwargs):
            started.set()
            release.wait(3)
            return self.model

        self.runtime.Llama.side_effect = load
        self.model.close.side_effect = closed.set
        task = asyncio.create_task(service.translate(service.TranslationRequest(text="Hello")))
        try:
            self.assertTrue(await asyncio.to_thread(started.wait, 1))
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task
        finally:
            release.set()
        self.assertTrue(await asyncio.to_thread(closed.wait, 1))
        self.model.create_chat_completion.assert_not_called()

    async def test_disconnected_replacement_never_starts(self):
        started, release = Event(), Event()

        def busy(*, job):
            started.set()
            release.wait(3)

        queue = service.translations
        first = asyncio.create_task(queue.submit(None, busy))
        self.assertTrue(await asyncio.to_thread(started.wait, 1))
        skipped = Mock()
        request = Mock(receive=AsyncMock(return_value={"type": "http.disconnect"}))
        try:
            with self.assertRaises(HTTPException):
                await asyncio.wait_for(queue.submit(request, skipped), 1)
            with self.assertRaises(HTTPException):
                await first
        finally:
            release.set()
        await asyncio.wait_for(queue._worker, 1)
        skipped.assert_not_called()

    async def test_api_limits_and_validation_errors(self):
        transport = httpx.ASGITransport(app=service.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
            with patch.object(service, "translate_text", return_value={"translation": "OK"}) as translate:
                body = json.dumps({"text": " " + "😀" * 8000 + " "})
                headers = {"content-type": "application/json"}
                response = await client.post("/translate", content=body, headers=headers)
                self.assertEqual(response.status_code, 200)
                self.assertEqual(translate.call_args.args[0], "😀" * 8000)
                for data, status in [
                    ({"text": "日" * 8001}, 413),
                    ({"text": "sensitive", "translation_style": "bad"}, 400),
                    ({"text": "sensitive", "extra": True}, 400),
                    ({"text": "  "}, 400),
                ]:
                    response = await client.post("/translate", json=data)
                    self.assertEqual(response.status_code, status)
                    self.assertIsInstance(response.json()["detail"], str)
                    self.assertNotIn("sensitive", response.text)
                response = await client.post("/translate", content="{}")
                self.assertEqual(response.status_code, 415)

                async def chunks(size):
                    yield b" " * size
                    yield b"{}"

                for path, limit in [("/models", 4096), ("/translate", 128 * 1024)]:
                    response = await client.post(path, content=chunks(limit), headers=headers)
                    self.assertEqual(response.status_code, 413)
                translate.assert_called_once()

    async def test_timeout_stops_worker_and_permits_retry(self):
        stopped = Event()

        def wait_for_stop(*, job):
            if job.stopped.wait(2):
                stopped.set()
            job.check()

        queue = service.translations
        with patch.object(translation_queue, "TRANSLATION_TIMEOUT_SECONDS", 0.1):
            with self.assertRaises(HTTPException) as error:
                await queue.submit(None, wait_for_stop)
        self.assertEqual(error.exception.status_code, 504)
        self.assertTrue(await asyncio.to_thread(stopped.wait, 1))
        self.assertEqual(await queue.submit(None, lambda job: "OK"), "OK")

    async def test_empty_input_and_missing_file_never_load_weights(self):
        for text, status in [("  ", 400), ("Hello", 503)]:
            with self.subTest(text=text):
                with self.assertRaises(HTTPException) as error:
                    await service.translate(service.TranslationRequest(text=text))
                self.assertEqual(error.exception.status_code, status)
        self.runtime.Llama.assert_not_called()

    def test_language_codes_are_normalized_and_checked(self):
        request = service.TranslationRequest(text="Hello", source_language="EN-us", target_language="JA")
        self.assertEqual((request.source_language, request.target_language), ("en-us", "ja"))
        for field in ("source_language", "target_language"):
            for value in ("", "en--US", "english", "ru!"):
                with self.assertRaises(ValueError):
                    service.TranslationRequest(text="Hello", **{field: value})

    async def test_only_completed_translations_succeed(self):
        self.model_file.touch()
        message = {"content": json.dumps({"translation": "OK"})}
        for choices, status in [
            ([{"finish_reason": "length", "message": message}], 422),
            ([{"finish_reason": "other", "message": message}], 502),
            ([{"message": message}], 502), ([], 502), ([None], 502), (None, 502),
            ([{"finish_reason": "stop", "message": None}], 502),
            *[([{"finish_reason": "stop", "message": {"content": value}}], 502)
              for value in (None, {}, "", "[]", "null", '{"translation":"  "}', '{"translation":42}')],
        ]:
            with self.subTest(choices=choices):
                self.model.create_chat_completion.return_value = {"choices": choices}
                self.model.close.reset_mock()
                with self.assertRaises(HTTPException) as error:
                    await service.translate(service.TranslationRequest(text="Hello"))
                self.assertEqual(error.exception.status_code, status)
                self.model.close.assert_called_once_with()
                self.assertIsNone(service.loaded_model)

    async def test_context_overflow_is_distinct_from_invalid_output(self):
        self.model_file.touch()
        self.model.create_chat_completion.side_effect = ValueError("Requested tokens (4100) exceed context window of 4096")
        with self.assertRaises(HTTPException) as error:
            await service.translate(service.TranslationRequest(text="Hello"))
        self.assertEqual(error.exception.status_code, 422)
        self.model.close.assert_called_once_with()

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
