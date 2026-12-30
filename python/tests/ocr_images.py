"""Real OCR suite. Run separately with python -m unittest python.tests.ocr_images."""

import asyncio
import io
import os
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx
from PIL import Image, ImageDraw

from python.ocr_service import ocr_server as service
from python.ocr_service.paddle_labels import isolated_symbol


FIXTURES = Path(__file__).with_name("ocr")
EXPECTED = {
    "colored-number": ["Mission 3"],
    "score": ["Score 38"],
    "multiline": ["Open the door", "Find the key"],
    "names": ["Bella and Daniel"],
    "russian": ["Новая игра"],
    "russian-number": ["Глава 12"],
}
PADDLE_LABELS = {
    "tight-pair": ["Journal"],
    "small-case": ["Hold Shift to climb"],
    "italic-alphabet": ["Сапфир"],
    "italic-mixed": ["Сигнал"],
    "isolated-digit": ["Я отдал за это 3 монеты."],
    "outline-low-confidence": ["Рывок"],
    "outline-mixed": ["Кислород"],
    "outline-initial": ["Сигнал"],
    "numeric-groups": ["Погода в 07:25"],
    "mixed-label": ["Фото с iPhone"],
    "mixed-italic": ["Чат в Discord"],
    "mixed-word": ["Открыть в Chrome"],
    "gradient-contrast": ["Враг замечен"],
    "gradient-overlap": ["Удар в спину"],
    "gradient-cropped": ["Южный склон"],
}


class OCRImages(unittest.IsolatedAsyncioTestCase):
    def test_isolate_symbol_between_spaces_on_a_vertical_gradient(self):
        import numpy as np

        crop = np.zeros((20, 45, 3), dtype=np.uint8)
        crop[:] = np.arange(20)[:, None, None] * 6
        crop[3:17, 18:25] = 220
        symbol = isolated_symbol(crop, 21)
        self.assertIsNotNone(symbol)
        np.testing.assert_array_equal(symbol, crop[:, 17:26])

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
        engine = os.getenv("QWQ_OCR_ENGINE", "auto").strip().lower()
        if engine == "windows":
            self.assertIsInstance(app.state.reader, service.WindowsReader)
        elif engine == "easyocr":
            self.assertEqual(type(app.state.reader).__module__, "easyocr.easyocr")
        else:
            self.assertIsInstance(app.state.reader, service.PaddleReader)
        await self.check_fixtures(client, FIXTURES, EXPECTED)
        if isinstance(app.state.reader, service.PaddleReader):
            await self.check_fixtures(client, FIXTURES / "paddle", PADDLE_LABELS)
            await self.check_detection(client)

    async def check_fixtures(self, client, folder, expected):
        self.assertEqual({path.stem for path in folder.glob("*.png")}, set(expected))
        for name, lines in expected.items():
            with self.subTest(image=name):
                frame = (folder / f"{name}.png").read_bytes()
                response = await client.post("/binary", content=frame, headers={"Content-Type": "image/png"})
                self.assertEqual(response.status_code, 200, response.text)
                result = response.json()
                self.assertEqual(result["lines"], lines)
                self.assertEqual(result["text"], " ".join(lines))

    async def check_detection(self, client):
        with Image.open(FIXTURES / "multiline.png") as en, Image.open(FIXTURES / "russian.png") as ru:
            image = Image.new("RGB", (max(en.width, ru.width), en.height + ru.height), "white")
            image.paste(en)
            image.paste(ru, (0, en.height))
        with Image.open(FIXTURES / "names.png") as names:
            panel = Image.new("RGB", (names.width + 140, names.height + 70), "#111111")
            ImageDraw.Draw(panel).rounded_rectangle(
                (10, 8, panel.width - 10, panel.height - 8), radius=8, fill="#212121", outline="#555555"
            )
            panel.paste(names, (70, 35))
        for frame, expected in [
            (image, EXPECTED["multiline"] + EXPECTED["russian"]),
            (panel, EXPECTED["names"]),
        ]:
            buf = io.BytesIO()
            frame.save(buf, "PNG")
            response = await client.post("/binary", content=buf.getvalue())
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(response.json()["lines"], expected)

        buf = io.BytesIO()
        Image.new("RGB", (1920, 1080), "#222222").save(buf, "PNG")
        with patch.object(service.app.state.reader, "detect", side_effect=AssertionError):
            response = await client.post("/binary", content=buf.getvalue())
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["lines"], [])
