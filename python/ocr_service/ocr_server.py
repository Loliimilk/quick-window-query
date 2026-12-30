import asyncio
import base64
import json
import logging
import os
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager, suppress
from io import BytesIO
from pathlib import Path
from time import perf_counter

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from PIL import Image, ImageOps, UnidentifiedImageError
from fastapi.responses import JSONResponse

if __package__:
    from .paddle_reader import PaddleReader
    from .windows_glyphs import missed_edge
    from .windows_labels import label_fonts, verify_label
    from .windows_text import merge_readings
else:
    from paddle_reader import PaddleReader
    from windows_glyphs import missed_edge
    from windows_labels import label_fonts, verify_label
    from windows_text import merge_readings

logger = logging.getLogger(__name__)
request_lock = asyncio.Lock()
MAX_IMAGE_BYTES = 64 * 1024 * 1024
MAX_IMAGE_PIXELS = 34_000_000
WINDOWS_OCR_COMMAND = (
    "powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
    "-File", str(Path(__file__).with_name("windows_ocr.ps1")),
)
START_TIMEOUT = 10
FRAME_TIMEOUT = 8


class WindowsReader:
    def __init__(self):
        self.process = None
        self.ready = False

    def is_ready(self):
        return self.ready and self.process.returncode is None

    async def start(self):
        try:
            await asyncio.wait_for(self._start_process(), START_TIMEOUT)
            self.ready = True
        finally:
            if not self.ready:
                await self.close()

    async def _start_process(self):
        self.process = await asyncio.create_subprocess_exec(
            *WINDOWS_OCR_COMMAND, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0), limit=4 * 1024 * 1024,
        )
        greeting = await self.process.stdout.readline()
        if greeting.strip() != b"ready" or self.process.returncode is not None:
            raise RuntimeError("Windows OCR could not start")

    async def close(self):
        self.ready = False
        process, self.process = self.process, None
        if process is None:
            return
        if process.returncode is None:
            with suppress(ProcessLookupError):
                process.kill()
        process.stdin.close()
        try:
            await asyncio.wait_for(process.wait(), 2)
        except asyncio.TimeoutError:
            logger.warning("Windows OCR process did not exit in time")

    async def _recognize(self, frame):
        self.process.stdin.write(frame)
        await self.process.stdin.drain()
        reply = await self.process.stdout.readline()
        if not reply:
            raise EOFError("Windows OCR closed its output")
        result = json.loads(reply)
        if not isinstance(result, dict):
            raise ValueError("Invalid Windows OCR response")
        if "en" in result and "ru" in result:
            try:
                return await asyncio.to_thread(resolve_frame, frame, result["en"], result["ru"])
            except (TypeError, KeyError) as error:
                raise ValueError("Invalid Windows OCR candidates") from error
        lines = result.get("lines")
        if not isinstance(lines, list) or not all(isinstance(line, str) for line in lines):
            raise ValueError("Invalid Windows OCR response")
        return lines, None

    async def _exchange(self, frame):
        lines, reason = await self._recognize(frame)
        # A cropped label can disappear entirely in one or both recognizers.
        # Retry once within the same frame deadline, never on a full screenshot.
        if not reason or not (expanded := expand_label(frame)):
            return lines
        retry, still_uncertain = await self._recognize(expanded)
        if not retry or (lines and still_uncertain):
            return lines
        if reason == "clipped" and (len(retry) != 1 or lines[0] not in retry[0]):
            return lines
        return retry

    async def read(self, frame):
        for attempt in range(2):
            try:
                if not self.is_ready():
                    await self.close()
                    await self.start()
                return await asyncio.wait_for(self._exchange(frame), FRAME_TIMEOUT)
            except asyncio.CancelledError:
                await self.close()
                raise
            except (OSError, EOFError, ValueError, RuntimeError, asyncio.TimeoutError) as error:
                # Discard both pipes so a late reply cannot be used for the next frame.
                await self.close()
                if attempt:
                    raise HTTPException(503, "Windows OCR is unavailable") from error
                logger.warning("Restarting Windows OCR after %s", type(error).__name__)


def resolve_frame(frame, en, ru):
    with Image.open(BytesIO(base64.b64decode(frame))) as image:
        lines = merge_readings(en, ru, image)
        if label := verify_label(image, lines, en, ru):
            return [label], None
        if len(lines) > 1:
            return lines, None
        if not lines:
            return lines, "empty"
        words = [word for row in en + ru for word in row]
        if max(image.size) <= 256 and missed_edge(image, words):
            return lines, "clipped"
        agree = len(words) == 2 and words[0]["text"] == words[1]["text"]
        if len(lines[0].split()) == 1 and not agree and not any(w.get("known") for w in words):
            return lines, "ambiguous"
        return lines, None


def expand_label(frame):
    if len(frame) > 128 * 1024:
        return None
    with Image.open(BytesIO(base64.b64decode(frame))) as image:
        if max(image.size) > 256:
            return None
        image = image.convert("RGB")
        if all(low == high for low, high in image.getextrema()):
            return None
        bordered = ImageOps.expand(image, 16, fill=image.getpixel((0, 0)))
        enlarged = bordered.resize(
            (round(bordered.width * 1.5), round(bordered.height * 1.5)),
            Image.Resampling.LANCZOS,
        )
        buffer = BytesIO()
        enlarged.save(buffer, "PNG")
        return base64.b64encode(buffer.getvalue()) + b"\n"


def prepare_windows_frame(packet):
    with Image.open(BytesIO(packet)) as image:
        if max(image.size) > 2048:
            image.thumbnail((2048, 2048), Image.Resampling.LANCZOS)
            buffer = BytesIO()
            image.save(buffer, format="PNG")
            packet = buffer.getvalue()
    return base64.b64encode(packet) + b"\n"


async def create_reader(worker):
    engine = os.getenv("QWQ_OCR_ENGINE", "auto").strip().lower() or "auto"
    if engine not in {"auto", "paddle", "windows", "easyocr"}:
        raise ValueError(f"Unknown QWQ_OCR_ENGINE: {engine}")
    loop = asyncio.get_running_loop()
    if engine in {"auto", "paddle"}:
        try:
            return await loop.run_in_executor(worker, PaddleReader)
        except Exception:
            if engine == "paddle":
                raise
            logger.warning("PaddleOCR unavailable, trying system fallback", exc_info=True)
    if engine == "windows" or (engine == "auto" and os.name == "nt"):
        reader = WindowsReader()
        # Prepare templates alongside WinRT startup, outside the first frame's deadline.
        fonts = asyncio.get_running_loop().run_in_executor(worker, label_fonts)
        try:
            await reader.start()
            await fonts
            return reader
        except asyncio.CancelledError:
            await reader.close()
            raise
        except (OSError, RuntimeError, ValueError, asyncio.TimeoutError):
            await reader.close()
            if engine == "windows":
                raise
            logger.warning("Windows OCR unavailable, using EasyOCR", exc_info=True)
    return await loop.run_in_executor(worker, create_easyocr_reader)


def create_easyocr_reader():
    os.environ.setdefault("OMP_NUM_THREADS", "4")
    os.environ.setdefault("MKL_NUM_THREADS", "4")
    import cv2
    import easyocr
    import torch

    cv2.setNumThreads(1)
    gpu = torch.cuda.is_available()
    if not gpu:
        torch.set_num_threads(min(4, torch.get_num_threads()))
    reader = easyocr.Reader(["ru", "en"], gpu=gpu)
    reader.english_reader = easyocr.Reader(["en"], gpu=gpu, detector=False)
    reader.english_reader.detector = reader.detector
    reader.english_reader.get_textbox = reader.get_textbox
    return reader


async def load_reader(app: FastAPI):
    print("[OCR] Loading OCR engine...", flush=True)
    try:
        app.state.reader = await create_reader(app.state.worker)
        app.state.reader_error = None
        print(f"[OCR] {type(app.state.reader).__name__} ready; waiting for PNG frames.", flush=True)
    except Exception as error:
        app.state.reader_error = str(error)
        print(f"[OCR] Model failed to load: {error}", flush=True)
        logger.exception("Could not load OCR engine")


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.reader = None
    app.state.reader_error = None
    app.state.worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="ocr")
    reader_task = asyncio.create_task(load_reader(app))
    try:
        yield
    finally:
        if not reader_task.done():
            reader_task.cancel()
            with suppress(asyncio.CancelledError):
                await reader_task
        reader = app.state.reader
        if isinstance(reader, WindowsReader):
            await reader.close()
        app.state.worker.shutdown(wait=False, cancel_futures=True)


app = FastAPI(lifespan=lifespan)


@app.get("/health/live")
async def live():
    return {"status": "alive"}


@app.get("/health")
async def health():
    if app.state.reader is None:
        return JSONResponse(
            status_code=503,
            content={"status": "loading", "error": app.state.reader_error},
        )
    reader = app.state.reader
    if isinstance(reader, WindowsReader) and not reader.is_ready():
        return JSONResponse(status_code=503, content={"status": "unavailable"})
    return {"status": "ok"}


def recognize(reader, packet: bytes) -> list[str]:
    if isinstance(reader, PaddleReader):
        return reading_order(reader.read(packet))

    import numpy as np

    with Image.open(BytesIO(packet)) as image:
        image = image.convert("RGB")
        original_pixels = np.asarray(image)
        # Enlarge small screen text before detection without exceeding the pixel budget.
        scale = min(2.0, 1280 / max(image.size), (700_000 / (image.width * image.height)) ** 0.5)
        if scale != 1:
            image = image.resize(
                (max(1, round(image.width * scale)), max(1, round(image.height * scale))),
                Image.Resampling.LANCZOS,
            )
        pixels = np.asarray(image)
        gray = np.asarray(image.convert('L'))
        # Luminance alone discards saturated lettering (for example green digits).
        # Use the brightest channel so colored and white strokes survive together.
        brightest = pixels.max(axis=2)
        bright_strokes = brightest >= 200
        bright_fraction = np.mean(bright_strokes)
        # A bright glyph with a dark outline on a darker panel can be read as a
        # different digit. Isolate the bright strokes as an additional candidate.
        bright_cutoffs = (128, 200, 224) if np.median(gray) < 180 and 0.005 < bright_fraction < 0.3 else ()
    if scale < 1:
        horizontal, free = reader.detect(pixels, canvas_size=1280, mag_ratio=1.0)
        results = reader.recognize(
            gray, horizontal[0][:24], free[0][:8],
            decoder="greedy", contrast_ths=0,
        )
    else:
        results = recognize_small_frame(reader, pixels, original_pixels, brightest, scale, bright_cutoffs)
    return reading_order(results)


def recognize_small_frame(reader, pixels, original_pixels, brightest, scale, bright_cutoffs):
    def confidence(items):
        length = sum(len(text.strip()) for _, text, _ in items)
        return sum(len(text.strip()) * score for _, text, score in items) / max(1, length)

    import numpy as np

    results = reader.readtext(
        pixels, detail=1, paragraph=False,
        decoder="greedy",
        canvas_size=1280, mag_ratio=1.0,
        width_ths=0.7, add_margin=0.1,
    )
    detected_text = ' '.join(text for _, text, _ in results)
    latin = len(re.findall('[A-Za-z]', detected_text))
    cyrillic = len(re.findall('[А-Яа-яЁё]', detected_text))
    recognition_reader = reader
    if latin > 0 and latin >= cyrillic * 3:
        recognition_reader = reader.english_reader
        results = recognition_reader.readtext(pixels, detail=1, decoder="greedy", width_ths=0.7)
    if scale > 1 and confidence(results) < 0.85:
        original_results = recognition_reader.readtext(original_pixels, detail=1, decoder="greedy")

        if confidence(original_results) > confidence(results):
            results = original_results
    best_bright = None
    for cutoff in bright_cutoffs:
        bright_pixels = np.where(brightest >= cutoff, 0, 255).astype(np.uint8)
        bright_results = recognition_reader.readtext(bright_pixels, detail=1, decoder="greedy")
        coverage = sum(len(text.strip()) for _, text, _ in bright_results)
        original_coverage = sum(len(text.strip()) for _, text, _ in results)
        digits = sum(character.isdigit() for _, text, _ in bright_results for character in text)
        original_digits = sum(character.isdigit() for _, text, _ in results for character in text)
        if (coverage >= 0.9 * original_coverage and digits == original_digits
                and confidence(bright_results) >= 0.6):
            if best_bright is None or confidence(bright_results) > confidence(best_bright):
                best_bright = bright_results
    if best_bright is not None:
        results = best_bright
    return results


def reading_order(results):
    # Detection order is not reading order: a small number may be returned before
    # the larger text box to its left. Group by vertical overlap, then sort by x.
    rows = []
    for box, text, score in sorted(results, key=lambda item: min(point[1] for point in item[0])):
        top, bottom = min(point[1] for point in box), max(point[1] for point in box)
        row = next((row for row in rows
                    if min(bottom, row['bottom']) - max(top, row['top'])
                    >= 0.5 * min(bottom - top, row['bottom'] - row['top'])), None)
        if row is None:
            row = {'top': top, 'bottom': bottom, 'items': []}
            rows.append(row)
        row['items'].append((box, text, score))
    # Keep independently detected words separated; never concatenate adjacent boxes.
    return [' '.join(text.strip() for _, text, _ in
                    sorted(row['items'], key=lambda item: min(point[0] for point in item[0]))
                    if text.strip()) for row in rows]


async def read_limited_body(request: Request) -> bytes:
    chunks = []
    total_bytes = 0
    async for chunk in request.stream():
        total_bytes += len(chunk)
        if total_bytes > MAX_IMAGE_BYTES:
            raise HTTPException(status_code=413, detail="image is too large")
        chunks.append(chunk)
    return b"".join(chunks)


@app.post("/binary")
async def receive(request: Request):
    reader = getattr(app.state, "reader", None)
    if reader is None:
        raise HTTPException(status_code=503, detail="OCR model is not ready")

    packet = await read_limited_body(request)
    if not packet:
        raise HTTPException(status_code=400, detail="empty body")
    if packet[:8] != b"\x89PNG\r\n\x1a\n":
        raise HTTPException(status_code=400, detail="expected a PNG image")

    try:
        with Image.open(BytesIO(packet)) as image:
            if image.format != "PNG":
                raise HTTPException(status_code=400, detail="expected a PNG image")
            width, height = image.size
            if width <= 0 or height <= 0 or width * height > MAX_IMAGE_PIXELS:
                raise HTTPException(status_code=413, detail="image dimensions are too large")
            image.verify()
    except HTTPException:
        raise
    except (
        UnidentifiedImageError,
        Image.DecompressionBombError,
        OSError,
        SyntaxError,
        ValueError,
    ) as error:
        raise HTTPException(status_code=400, detail="invalid PNG image") from error

    if request_lock.locked():
        raise HTTPException(status_code=503, detail="OCR is still processing the previous frame")
    async with request_lock:
        started = perf_counter()
        loop = asyncio.get_running_loop()
        if isinstance(reader, WindowsReader):
            frame = await loop.run_in_executor(app.state.worker, prepare_windows_frame, packet)
            results = await reader.read(frame)
        else:
            try:
                results = await loop.run_in_executor(app.state.worker, recognize, reader, packet)
            except Exception as error:
                logger.exception("OCR failed to process frame")
                raise HTTPException(503, "OCR could not process frame") from error
    text = " ".join(results)
    summary = text if len(text) <= 1000 else text[:1000] + "…"
    print(
        f"[OCR] Processed PNG ({len(packet)} bytes); "
        f"{len(results)} line(s) in {perf_counter() - started:.2f}s: {summary or '(no text detected)'}",
        flush=True,
    )

    return {
        "ok": True,
        "bytes": len(packet),
        "text": text,
        "lines": results,
    }


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=int(os.environ.get("QWQ_OCR_PORT", "18744")))
