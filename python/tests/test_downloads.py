import io
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Event
from unittest.mock import Mock, patch

from fastapi import HTTPException

from python.llm_service import llm_server as service


class DownloadTests(unittest.TestCase):
    model = "qwen2.5"
    payload = b"GGUF" + bytes(60)

    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.destination = self.root / service.MODEL_FILES[self.model]
        self.free = Mock(free=2**32)
        self.network = Mock(side_effect=AssertionError("Unexpected network access"))
        overrides = patch.multiple(
            service, MODELS_DIR=self.root, MODEL_EXPECTED_BYTES={self.model: len(self.payload)},
            model_jobs={}, model_download_progress={}, model_download_cancellations={},
            model_download_reservations={}, model_download_responses={},
            urlopen=self.network, shutil=Mock(disk_usage=Mock(return_value=self.free)),
            list_offload_devices=Mock(return_value=[]),
        )
        overrides.start()
        self.addCleanup(overrides.stop)

    def manage(self, action):
        return service.manage_model(service.ModelAction(model=self.model, action=action))

    def test_busy_delete_does_not_block_inventory_or_delete_later(self):
        self.destination.write_bytes(self.payload)
        with ThreadPoolExecutor(max_workers=2) as pool, service.model_file_locks[self.model]:
            deletion = pool.submit(self.manage, "delete")
            with self.assertRaises(HTTPException) as error:
                deletion.result(timeout=1)
            self.assertEqual(error.exception.status_code, 409)
            inventory = pool.submit(service.list_models).result(timeout=1)
            self.assertEqual(inventory["default_model"], self.model)
        self.assertEqual(self.destination.read_bytes(), self.payload)
        self.manage("delete")
        self.assertFalse(self.destination.exists())

    def download(self, response, cancel=None):
        response.headers = {"Content-Length": str(len(self.payload))}
        self.network.side_effect = None
        self.network.return_value = response
        service.download_model(self.model, self.destination, cancel or Event())
        self.assertEqual(list(self.root.glob("*.part")), [])
        self.assertNotIn(self.model, service.model_download_responses)
        self.assertNotIn(self.model, service.model_download_reservations)
        self.assertNotIn(self.model, service.model_download_cancellations)
        self.assertNotIn(self.model, service.model_download_progress)

    def test_insufficient_space_rejected_before_network_access(self):
        required = service.list_models()["required_bytes"][self.model]
        self.assertEqual(required, len(self.payload) + service.DOWNLOAD_FREE_SPACE_RESERVE)
        self.free.free = required - 1
        with self.assertRaises(HTTPException) as error:
            self.manage("download")
        self.assertEqual(error.exception.status_code, 507)
        self.network.assert_not_called()
        self.assertFalse(service.model_jobs)

    def test_install_then_delete(self):
        self.download(io.BytesIO(self.payload))
        self.assertEqual(self.destination.read_bytes(), self.payload)
        self.assertEqual(service.list_models()["default_model"], self.model)
        self.manage("delete")
        self.assertFalse(self.destination.exists())
        self.assertIsNone(service.list_models()["default_model"])

    def test_invalid_or_incomplete_download_never_becomes_available(self):
        for data in [b"HTML" + bytes(60), self.payload[:-1], self.payload + bytes(20)]:
            with self.subTest(length=len(data)):
                self.download(io.BytesIO(data))
                self.assertEqual(service.model_jobs[self.model], "failed")
                self.assertFalse(self.destination.exists())

    def test_cancel_during_read_releases_reservation_and_removes_partial_file(self):
        cancel = Event()
        service.model_jobs[self.model] = "downloading"
        service.model_download_cancellations[self.model] = cancel
        service.model_download_reservations[self.model] = len(self.payload)
        service.model_download_progress[self.model] = 0

        response = io.BytesIO(self.payload)
        read = response.read

        def cancel_on_body(size):
            if response.tell() > 0:
                self.assertTrue(list(self.root.glob("*.part")))
                self.manage("cancel")
            return read(size)

        response.read = cancel_on_body
        self.download(response, cancel)
        self.assertTrue(cancel.is_set())
        self.assertEqual(service.model_jobs[self.model], "cancelled")
        self.assertFalse(self.destination.exists())

    def test_cleanup_only_removes_owned_partial_files(self):
        orphan = self.root / "qwq-model-old.part"
        other = self.root / "other.part"
        for path in (orphan, other, self.destination):
            path.touch()
        service.cleanup_stale_model_downloads()
        self.assertFalse(orphan.exists())
        self.assertTrue(other.exists())
        self.assertTrue(self.destination.exists())
