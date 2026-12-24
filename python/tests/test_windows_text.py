import io
import os
import subprocess
import unittest
from unittest.mock import AsyncMock

from PIL import Image

from python.ocr_service.ocr_server import WindowsReader, prepare_windows_frame
from python.ocr_service.windows_text import merge_readings
from python.tests.ocr_images import EXPECTED, FIXTURES


def word(text, x=0, y=0, width=40, known=False):
    return dict(text=text, x=x, y=y, w=width, h=16, known=known)


class ReadingTests(unittest.TestCase):
    def test_split_cyrillic_word_and_separate_digit_without_dictionaries(self):
        en = [[word("r", width=10), word("naBa", 11, width=30), word("3", 60)]]
        ru = [[word("Глава"), word("З", 60)]]
        self.assertEqual(merge_readings(en, ru), ["Глава 3"])

    def test_english_words_with_cyrillic_lookalikes_keep_their_spelling(self):
        en = [[word("Open", known=True), word("the", 50), word("door", 100)]]
        ru = [[word("Ореп"), word("the", 50), word("door", 100)]]
        self.assertEqual(merge_readings(en, ru), ["Open the door"])

    def test_missed_line_does_not_shift_the_remaining_pairs(self):
        en = [[word("Play")], [word("MaMa", y=60, known=True)]]
        ru = [[word("Игра", y=30)], [word("Мама", y=60, known=True)]]
        self.assertEqual(merge_readings(en, ru), ["Play", "Игра", "Мама"])

    def test_short_words_follow_their_line_and_keep_english_names(self):
        en = [[word("fi", known=True), word("BVI>Ky", 50), word("Alice", 100)]]
        ru = [[word("Я"), word("вижу", 50, known=True), word("Alice", 100)]]
        self.assertEqual(merge_readings(en, ru), ["Я вижу Alice"])

    def test_acronym_in_an_english_line(self):
        en = [[word("CPU"), word("usage", 50)]]
        ru = [[word("СРИ", known=True), word("usage", 50)]]
        self.assertEqual(merge_readings(en, ru), ["CPU usage"])

    def test_blank_or_missing_reading(self):
        self.assertEqual(merge_readings([], []), [])
        self.assertEqual(merge_readings([], [[word("Привет")]]), ["Привет"])
        self.assertEqual(merge_readings([[word("Hello")]], []), ["Hello"])


class LabelTests(unittest.IsolatedAsyncioTestCase):
    async def test_only_ambiguous_small_labels_retry_once(self):
        reader = WindowsReader()
        reader._recognize = AsyncMock(side_effect=[(["Noise"], True), (["Open"], False)])
        frame = prepare_windows_frame((FIXTURES / "score.png").read_bytes())
        self.assertEqual(await reader._exchange(frame), ["Open"])
        self.assertEqual(reader._recognize.await_count, 2)
        self.assertNotEqual(reader._recognize.await_args.args[0], frame)

        reader._recognize = AsyncMock(return_value=([], True))
        large = prepare_windows_frame((FIXTURES / "multiline.png").read_bytes())
        self.assertEqual(await reader._exchange(large), [])
        reader._recognize.assert_awaited_once()


@unittest.skipUnless(os.name == "nt", "Requires Windows OCR")
class WindowsLanguageTests(unittest.IsolatedAsyncioTestCase):
    @classmethod
    def setUpClass(cls):
        check = subprocess.run([
            "powershell.exe", "-NoProfile", "-NonInteractive", "-Command",
            "$ocr = [Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]; "
            "$ocr::AvailableRecognizerLanguages.LanguageTag; "
            "$ocr::TryCreateFromUserProfileLanguages().RecognizerLanguage.LanguageTag",
        ], capture_output=True, timeout=10, creationflags=subprocess.CREATE_NO_WINDOW)
        tags = [tag.split("-")[0] for tag in check.stdout.decode().splitlines()]
        if not {"en", "ru"}.issubset(tags) or tags[-1] not in {"en", "ru"}:
            raise unittest.SkipTest("Requires English and Russian OCR packs and an EN/RU profile")

    async def test_language_switch_and_mixed_frame_in_one_process(self):
        reader = WindowsReader()
        self.addAsyncCleanup(reader.close)
        await reader.start()
        process = reader.process
        for name in ("multiline", "russian", "names", "russian-number", "colored-number"):
            packet = (FIXTURES / f"{name}.png").read_bytes()
            self.assertEqual(await reader.read(prepare_windows_frame(packet)), EXPECTED[name])

        with Image.open(FIXTURES / "multiline.png") as en, Image.open(FIXTURES / "russian.png") as ru:
            frame = Image.new("RGB", (max(en.width, ru.width), en.height + ru.height), "white")
            frame.paste(en)
            frame.paste(ru, (0, en.height))
        png = io.BytesIO()
        frame.save(png, "PNG")
        lines = await reader.read(prepare_windows_frame(png.getvalue()))
        self.assertEqual(lines, EXPECTED["multiline"] + EXPECTED["russian"])
        self.assertIs(process, reader.process)
