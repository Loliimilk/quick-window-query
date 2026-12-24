"""Real OCR suite. Run separately with python -m unittest python.tests.ocr_images."""

import asyncio
import os
import unittest
from pathlib import Path

import httpx

from python.ocr_service import ocr_server as service


FIXTURES = Path(__file__).with_name("ocr")
EXPECTED = {
    "colored-number": ["Mission 3"],
    "score": ["Score 38"],
    "multiline": ["Open the door", "Find the key"],
    "names": ["Bella and Daniel"],
    "russian": ["Новая игра"],
    "russian-number": ["Глава 12"],
}


class OCRImages(unittest.IsolatedAsyncioTestCase):
    async def test_png_to_ordered_lines(self):
        app = service.app
        await self.enterAsyncContext(service.lifespan(app))
        client = await self.enterAsyncContext(httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://ocr"
        ))
        async with asyncio.timeout(180):
            while app.state.reader is None and not app.state.reader_error:
                await asyncio.sleep(0.1)
        self.assertIsNone(app.state.reader_error)
        self.assertEqual((await client.get("/health")).status_code, 200)
        windows = os.name == "nt" and os.getenv("QWQ_OCR_ENGINE") != "easyocr"
        self.assertEqual(isinstance(app.state.reader, service.WindowsReader), windows)
        self.assertEqual({path.stem for path in FIXTURES.glob("*.png")}, set(EXPECTED))
        for name, lines in EXPECTED.items():
            with self.subTest(image=name):
                frame = (FIXTURES / f"{name}.png").read_bytes()
                response = await client.post("/binary", content=frame, headers={"Content-Type": "image/png"})
                self.assertEqual(response.status_code, 200, response.text)
                result = response.json()
                self.assertEqual(result["lines"], lines)
                self.assertEqual(result["text"], " ".join(lines))
