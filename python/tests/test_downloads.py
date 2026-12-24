import asyncio
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch

import httpx
from fastapi import HTTPException

from python.llm_service import llm_server as service
from python.llm_service import model_downloads as transfers


class Body(httpx.AsyncByteStream):
    def __init__(self, data, pause=None):
        self.data = data
        self.pause = pause

    async def __aiter__(self):
        yield self.data
        if self.pause:
            self.pause.set()
            await asyncio.Event().wait()


class DownloadTests(unittest.IsolatedAsyncioTestCase):
    model = "qwen2.5"
    payload = b"GGUF" + bytes(60)

    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.destination = self.root / service.MODEL_FILES[self.model]
        self.free = Mock(free=2**32)
        self.sizes = {name: len(self.payload) for name in service.MODEL_FILES}
        self.manager = transfers.DownloadManager(
            self.root, service.MODEL_FILES, service.MODEL_SOURCES, self.sizes, service.model_file_locks,
        )
        self.network = Mock(side_effect=AssertionError("Unexpected network access"))
        client = httpx.AsyncClient

        async def handler(request):
            return await self.network(request)

        def create_client(**kwargs):
            return client(transport=httpx.MockTransport(handler), **kwargs)

        for override in (
            patch.object(service, "downloads", self.manager),
            patch.object(service, "list_offload_devices", return_value=[]),
            patch.object(transfers, "shutil", Mock(disk_usage=Mock(return_value=self.free))),
            patch.object(transfers.httpx, "AsyncClient", side_effect=create_client),
            patch.object(transfers.ssl, "create_default_context", return_value=True),
        ):
            override.start()
            self.addCleanup(override.stop)
        self.addAsyncCleanup(self.manager.shutdown)

    async def manage(self, action, model=None):
        return await service.manage_model(service.ModelAction(model=model or self.model, action=action))

    def reply(self, data, size=64, pause=None):
        async def respond(request):
            headers = {"Content-Length": str(size)} if size is not None else {}
            return httpx.Response(200, headers=headers, stream=Body(data, pause))
        self.network.side_effect = respond

    async def finish(self):
        task = self.manager.jobs[self.model].task
        await asyncio.wait_for(asyncio.gather(task, return_exceptions=True), 3)
        self.assertIsNone(self.manager.jobs[self.model].task)
        self.assertEqual(list(self.root.glob("*.part")), [])
        self.assertEqual(service.list_models()["free_bytes"], self.free.free)

    def assert_cancelled(self):
        self.assertEqual(self.manager.jobs[self.model].status, "cancelled")
        self.assertIsNone(self.manager.jobs[self.model].task)
        self.assertFalse(self.destination.exists())
        self.assertEqual(list(self.root.glob("*.part")), [])
        self.assertEqual(service.list_models()["free_bytes"], self.free.free)

    async def test_busy_delete_does_not_block_inventory_or_delete_later(self):
        self.destination.write_bytes(self.payload)
        with service.model_file_locks[self.model]:
            with self.assertRaises(HTTPException) as error:
                await self.manage("delete")
            self.assertEqual(error.exception.status_code, 409)
            self.assertEqual(service.list_models()["default_model"], self.model)
        self.assertEqual(self.destination.read_bytes(), self.payload)
        await self.manage("delete")
        self.assertFalse(self.destination.exists())

    async def test_insufficient_space_rejected_before_network_access(self):
        required = service.list_models()["required_bytes"][self.model]
        self.assertEqual(required, len(self.payload) + transfers.SPACE_RESERVE)
        self.free.free = required - 1
        with self.assertRaises(HTTPException) as error:
            await self.manage("download")
        self.assertEqual(error.exception.status_code, 507)
        self.network.assert_not_called()
        self.assertFalse(self.manager.jobs)

    async def test_install_then_delete(self):
        self.reply(self.payload)
        await self.manage("download")
        await self.finish()
        self.assertEqual(self.destination.read_bytes(), self.payload)
        self.assertEqual(service.list_models()["default_model"], self.model)
        await self.manage("download")
        self.network.assert_called_once()
        await self.manage("delete")
        self.assertFalse(self.destination.exists())
        self.assertIsNone(service.list_models()["default_model"])

    async def test_invalid_or_incomplete_download_never_becomes_available(self):
        for data, size in [(b"HTML" + bytes(60), 64), (self.payload[:-1], 64),
                           (self.payload + bytes(20), 84), (self.payload + b"x", 64),
                           (self.payload[:-1], None), (self.payload, "bad")]:
            with self.subTest(length=len(data), size=size):
                self.reply(data, size)
                await self.manage("download")
                await self.finish()
                job = self.manager.jobs[self.model]
                self.assertEqual(job.status, "failed")
                self.assertEqual(job.error_status, None if job.written else 502)
                self.assertFalse(self.destination.exists())

    async def test_disk_space_lost_during_transfer_removes_partial(self):
        self.reply(self.payload)
        with patch.object(transfers, "CHUNK_SIZE", 32), patch.object(
            self.manager, "_free_bytes", side_effect=[2**32, 2**32, -1, self.free.free],
        ):
            await self.manage("download")
            await self.finish()
        job = self.manager.jobs[self.model]
        self.assertEqual(job.written, 32)
        self.assertEqual((job.status, job.error_status), ("failed", 507))
        self.assertFalse(self.destination.exists())

    async def test_cancel_before_first_instruction(self):
        await self.manage("download")
        await self.manage("cancel")
        self.network.assert_not_called()
        self.assert_cancelled()

    async def test_cancel_while_connecting_then_retry(self):
        entered = asyncio.Event()

        async def stalled(request):
            entered.set()
            await asyncio.Event().wait()

        self.network.side_effect = stalled
        await self.manage("download")
        await asyncio.wait_for(entered.wait(), 2)
        for action in ("delete", "download"):
            with self.assertRaises(HTTPException) as error:
                await self.manage(action)
            self.assertEqual(error.exception.status_code, 409)
        await asyncio.wait_for(self.manage("cancel"), 1)
        self.assert_cancelled()
        self.reply(self.payload)
        await self.manage("download")
        await self.finish()
        self.assertEqual(self.destination.read_bytes(), self.payload)

    async def test_concurrent_downloads_use_only_remaining_bytes_and_reserve(self):
        pause = asyncio.Event()
        self.sizes[self.model] = 100
        self.reply(b"GGUF" + bytes(86), 100, pause)
        with patch.object(transfers, "CHUNK_SIZE", 90):
            await self.manage("download")
            await asyncio.wait_for(pause.wait(), 2)
            self.assertEqual(next(self.root.glob("*.part")).stat().st_size, 90)
            self.manager.cleanup()
            self.assertTrue(list(self.root.glob("*.part")))
            required = transfers.SPACE_RESERVE + 10
            self.free.free = required + transfers.SPACE_RESERVE + 63
            inventory = service.list_models()
            self.assertEqual(inventory["models"][0]["progress"], 90)
            self.assertEqual(inventory["free_bytes"], self.free.free - required)
            with self.assertRaises(HTTPException) as error:
                await self.manage("download", "gemma2")
            self.assertEqual(error.exception.status_code, 507)
            self.free.free += 1
            await self.manage("download", "gemma2")
            self.assertEqual(service.list_models()["free_bytes"], 0)
            await self.manage("cancel", "gemma2")
            await asyncio.wait_for(self.manage("cancel"), 1)
        self.assert_cancelled()

    async def test_actual_length_cannot_consume_reserved_space(self):
        self.free.free = 2 * (len(self.payload) + transfers.SPACE_RESERVE)
        entered = asyncio.Event()

        async def respond(request):
            if "gemma" in str(request.url):
                entered.set()
                await asyncio.Event().wait()
            return httpx.Response(200, headers={"Content-Length": "70"}, stream=Body(self.payload + bytes(6)))

        self.network.side_effect = respond
        await self.manage("download", "gemma2")
        await asyncio.wait_for(entered.wait(), 2)
        await self.manage("download")
        await asyncio.gather(self.manager.jobs[self.model].task, return_exceptions=True)
        self.assertEqual(self.manager.jobs[self.model].error_status, 507)
        self.assertFalse(self.destination.exists())
        await self.manage("cancel", "gemma2")

    async def test_lifespan_cleans_only_owned_files_and_stops_pending_transfers(self):
        orphan = self.root / "qwq-model-old.part"
        other = self.root / "other.part"
        installed = self.root / service.MODEL_FILES["gemma2"]
        for path in (orphan, other, installed):
            path.touch()
        pause = asyncio.Event()
        self.reply(self.payload[:32], pause=pause)
        with patch.object(transfers, "CHUNK_SIZE", 32):
            async with service.app.router.lifespan_context(service.app):
                self.assertFalse(orphan.exists())
                await self.manage("download")
                await asyncio.wait_for(pause.wait(), 2)
                self.assertTrue(list(self.root.glob("qwq-model-*.part")))
        self.assertFalse(list(self.root.glob("qwq-model-*.part")))
        self.assertEqual(self.manager.jobs[self.model].status, "cancelled")
        self.assertTrue(other.exists())
        self.assertTrue(installed.exists())
