import io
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
