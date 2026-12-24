import asyncio
import io
import sys
import unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import Mock, patch

from fastapi import HTTPException
from PIL import Image
from starlette.requests import Request

from python.ocr_service import ocr_server as service


def frame_request(*chunks):
    remaining = enumerate(chunks, 1)

    async def receive():
        index, chunk = next(remaining)
        return {"type": "http.request", "body": chunk, "more_body": index < len(chunks)}

    return Request({"type": "http", "method": "POST"}, receive)


def child(code):
    return (sys.executable, "-u", "-c", code)


ECHO = child("""
import json, sys
print('ready')
for line in sys.stdin:
    print(json.dumps({'lines': [line.strip()]}))
""")


class WindowsReaderTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.reader = service.WindowsReader()
        self.addAsyncCleanup(self.reader.close)
        override = patch.multiple(service, WINDOWS_OCR_COMMAND=ECHO, START_TIMEOUT=3, FRAME_TIMEOUT=2)
        override.start()
        self.addCleanup(override.stop)

    async def start_child(self, code):
        with patch.object(service, "WINDOWS_OCR_COMMAND", child("print('ready'); " + code)):
            await self.reader.start()
        return self.reader.process

    async def test_stalled_start_releases_child(self):
        silent = child("import time; time.sleep(20)")
        with patch.object(service, "WINDOWS_OCR_COMMAND", silent), patch.object(service, "START_TIMEOUT", 0.2):
            with self.assertRaises(asyncio.TimeoutError):
                await asyncio.wait_for(self.reader.start(), 3)
        self.assertIsNone(self.reader.process)
        self.assertFalse(self.reader.is_ready())

    async def test_dead_child_is_unhealthy_until_next_frame(self):
        await self.reader.start()
        self.reader.process.kill()
        await asyncio.wait_for(self.reader.process.wait(), 3)
        with patch.object(service.app, "state", Mock(reader=self.reader)):
            self.assertEqual((await service.health()).status_code, 503)
            self.assertEqual(await self.reader.read(b"fresh\n"), ["fresh"])
            self.assertEqual(await service.health(), {"status": "ok"})

    async def test_cancelled_frame_cannot_leave_a_reply_for_the_next_request(self):
        process = await self.start_child("input(); import time; time.sleep(20)")
        task = asyncio.create_task(self.reader.read(b"old\n"))
        await asyncio.sleep(0)
        task.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await task
        self.assertIsNotNone(process.returncode)
        self.assertEqual(await self.reader.read(b"new\n"), ["new"])

    async def test_failure_during_frame_retries_same_input_once(self):
        for code in ("input()", "input(); print('bad json')", "input(); print('{\"lines\":42}')"):
            with self.subTest(code=code):
                failed = await self.start_child(code)
                self.assertEqual(await self.reader.read(b"first\n"), ["first"])
                self.assertIsNotNone(failed.returncode)
                replacement = self.reader.process
                self.assertEqual(await self.reader.read(b"next\n"), ["next"])
                self.assertIs(self.reader.process, replacement)
                await self.reader.close()

    async def test_timeout_covers_both_blocked_write_and_stalled_reply(self):
        for size in (10, 1024 * 1024):
            with self.subTest(size=size):
                failed = await self.start_child("import time; time.sleep(20)")
                frame = b"x" * size
                with patch.object(service, "FRAME_TIMEOUT", 1):
                    lines = await asyncio.wait_for(self.reader.read(frame + b"\n"), 6)
                self.assertEqual(lines, [frame.decode()])
                self.assertIsNotNone(failed.returncode)
                await self.reader.close()

    async def test_repeat_failure_returns_503_and_does_not_wedge_next_request(self):
        bad = child("print('ready'); input(); print('invalid')")
        with patch.object(service, "WINDOWS_OCR_COMMAND", bad), patch.object(
            self.reader, "start", wraps=self.reader.start
        ) as start:
            with self.assertRaises(HTTPException) as error:
                await asyncio.wait_for(self.reader.read(b"first\n"), 8)
            self.assertEqual(error.exception.status_code, 503)
            self.assertEqual(start.await_count, 2)
        self.assertFalse(self.reader.is_ready())
        self.assertEqual(await self.reader.read(b"next\n"), ["next"])


class OCRTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.worker = ThreadPoolExecutor(max_workers=1)
        self.addCleanup(self.worker.shutdown)
        self.state = Mock(worker=self.worker, reader=object(), reader_error=None)
        override = patch.object(service.app, "state", self.state)
        override.start()
        self.addCleanup(override.stop)

    async def test_loading_service_refuses_frames(self):
        self.state.reader = None
        self.assertEqual((await service.health()).status_code, 503)
        with self.assertRaises(HTTPException) as error:
            await service.receive(frame_request(b"frame"))
        self.assertEqual(error.exception.status_code, 503)

    async def test_invalid_frame_rejected_before_recognition(self):
        with patch.object(service, "recognize") as recognize:
            for data in [b"", b"not png", b"\x89PNG\r\n\x1a\nbroken"]:
                with self.subTest(data=data):
                    with self.assertRaises(HTTPException) as error:
                        await service.receive(frame_request(data))
                    self.assertEqual(error.exception.status_code, 400)
            recognize.assert_not_called()

    async def test_body_limit_applies_across_chunks(self):
        with patch.object(service, "MAX_IMAGE_BYTES", 8), self.assertRaises(HTTPException) as error:
            await service.receive(frame_request(b"12345", b"6789"))
        self.assertEqual(error.exception.status_code, 413)

    async def test_png_preserves_lines_and_word_spacing(self):
        buffer = io.BytesIO()
        Image.new("RGB", (20, 10)).save(buffer, "PNG")
        frame = buffer.getvalue()
        lines = ["Level 3", "Next turn"]
        with patch.object(service, "recognize", return_value=lines) as recognize:
            result = await service.receive(frame_request(frame))
        recognize.assert_called_once_with(self.state.reader, frame)
        self.assertEqual(result, {"ok": True, "bytes": len(frame), "lines": lines, "text": "Level 3 Next turn"})

    def test_reading_order_keeps_small_digits_on_their_line(self):
        def box(x, y, height, text):
            return ([(x, y), (x + 8, y), (x + 8, y + height), (x, y + height)], text, 0.9)

        detections = [box(40, 4, 8, "3"), box(0, 30, 12, "Next"), box(0, 0, 16, "Level")]
        self.assertEqual(service.reading_order(detections), ["Level 3", "Next"])
