import hashlib
import os
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import AsyncMock, MagicMock, patch

from python.ocr_service import ocr_server as service
from python.ocr_service import paddle_labels as labels
from python.ocr_service import paddle_models as models


class EngineSelection(unittest.IsolatedAsyncioTestCase):
    async def test_default_uses_paddle_without_initializing_other_engines(self):
        with patch.dict(os.environ, QWQ_OCR_ENGINE=""), ThreadPoolExecutor(1) as worker:
            with patch.object(service, "PaddleReader") as paddle, patch.object(
                service, "create_easyocr_reader"
            ) as easy, patch.object(service, "WindowsReader") as windows:
                self.assertIs(await service.create_reader(worker), paddle.return_value)
                paddle.assert_called_once_with()
                windows.assert_not_called()
                easy.assert_not_called()

    async def test_auto_falls_back_but_explicit_paddle_reports_failure(self):
        with patch.dict(os.environ, QWQ_OCR_ENGINE="auto"), ThreadPoolExecutor(1) as worker:
            with patch.object(service, "PaddleReader", side_effect=OSError("missing")), patch.object(
                service, "create_easyocr_reader"
            ) as easy, patch.object(service, "WindowsReader") as windows:
                windows.return_value.start = AsyncMock()
                with self.assertLogs(service.logger, level="WARNING"):
                    reader = await service.create_reader(worker)
                self.assertIs(reader, (windows if os.name == "nt" else easy).return_value)
                os.environ["QWQ_OCR_ENGINE"] = "paddle"
                with self.assertRaisesRegex(OSError, "missing"):
                    await service.create_reader(worker)

    async def test_explicit_easyocr_does_not_load_paddle(self):
        with patch.dict(os.environ, QWQ_OCR_ENGINE="easyocr"), ThreadPoolExecutor(1) as worker:
            with patch.object(service, "PaddleReader") as paddle, patch.object(
                service, "create_easyocr_reader"
            ) as easy:
                self.assertIs(await service.create_reader(worker), easy.return_value)
                paddle.assert_not_called()


class LabelDecisions(unittest.TestCase):
    @staticmethod
    def glyph(char, other="", confidence=0.99):
        return labels.Glyph(char, confidence, 5, other, 1 - confidence, "")

    def test_separate_words_can_use_different_scripts_without_a_retry(self):
        crop = MagicMock(shape=(25, 100, 3))
        recognize = MagicMock()
        line = "Откройте Steam"
        result = labels.refine_label(crop, list(map(self.glyph, line)), recognize)
        self.assertEqual(result[0], line)
        recognize.assert_not_called()

    def test_do_not_turn_letters_inside_codes_into_digits(self):
        letter = self.glyph("O", "0", 0.65)
        self.assertIsNone(labels.digit_candidate([self.glyph("A"), letter, self.glyph("7")]))
        for line in ("Key AO7", "Open O2", "Port COM1:3"):
            glyphs = [letter if ch == "O" else self.glyph(ch) for ch in line]
            self.assertIsNone(labels.uncertain_span(line, glyphs))

    def test_numeric_retry_must_agree_on_digits_and_separators(self):
        crop = MagicMock(shape=(20, 140, 3))
        line = "At 1O:48"
        glyphs = list(map(self.glyph, line))
        glyphs[line.index("O")] = self.glyph("O", "0", 0.65)
        for alternative in ("10:48", "10:43", "10.48", "1048"):
            retry = list(map(self.glyph, alternative))
            retry[0] = self.glyph("1", confidence=0.4)
            recognize = MagicMock(return_value=retry)
            result, score = labels.refine_label(crop, glyphs, recognize)
            self.assertEqual(result, "At 10:48" if alternative == "10:48" else line)
            if alternative == "10:48":
                self.assertAlmostEqual(score, 0.99)
            recognize.assert_called_once()

    def test_keep_sentence_context_for_lookalikes_in_one_script(self):
        line = "Copy the file"
        glyphs = list(map(self.glyph, line))
        glyphs[0] = self.glyph("C", "С", 0.55)
        self.assertIsNone(labels.uncertain_span(line, glyphs))

    def test_isolate_mixed_word_on_either_side_of_a_language_boundary(self):
        for line in ("Окнo Editor", "Editor Окнo"):
            glyphs = list(map(self.glyph, line))
            start = line.index("О")
            glyphs[start + 3] = self.glyph("o", "о", 0.72)
            self.assertEqual(labels.uncertain_span(line, glyphs), (start, start + 4, None))

    def test_uncertain_retry_cannot_overwrite_a_confident_word_or_punctuation(self):
        self.assertFalse(labels.stronger_letters([self.glyph("L")], [self.glyph("Л")]))
        self.assertFalse(labels.stronger_letters([self.glyph(" ", "C", 0.3)], [self.glyph("C")]))
        self.assertFalse(labels.stronger_letters([self.glyph("Z", "3", 0.3)], [self.glyph("Я", "", 0.6)]))

    def test_isolated_reading_must_confirm_the_alternative(self):
        glyphs = [self.glyph("B", "8", 0.65), self.glyph(" "), self.glyph("A")]
        for symbol, confidence in [("6", 0.99), ("8", 0.5)]:
            recognize = MagicMock(return_value=[self.glyph(symbol, confidence=confidence)])
            with patch.object(labels, "isolated_symbol", return_value=object()):
                self.assertEqual(labels.refine_label(None, glyphs, recognize)[0], "B A")
            recognize.assert_called_once()

    def test_reject_shortened_or_unrelated_high_confidence_readings(self):
        glyphs = [self.glyph("A"), self.glyph("в", "B", 0.6)]
        for alternate in ("A", "AX", "AXY"):
            recognize = MagicMock(return_value=list(map(self.glyph, alternate)))
            with patch.object(labels, "retry_image", return_value=object()):
                self.assertEqual(labels.refine_label(None, glyphs, recognize)[0], "Aв")
            recognize.assert_called_once()


class ModelCache(unittest.TestCase):
    def setUp(self):
        self.directory = Path(self.enterContext(TemporaryDirectory()))
        self.enterContext(patch.object(models, "MODEL_DIR", self.directory))
        self.get = self.enterContext(patch("requests.get"))
        self.response = MagicMock()
        self.get.return_value.__enter__.return_value = self.response
        self.model = ("rec/example.onnx", hashlib.sha256(b"model").hexdigest())

    def test_verified_model_is_available_offline(self):
        self.response.iter_content.return_value = [b"mo", b"del"]
        path = models.ensure_model(*self.model)
        self.assertEqual(path.read_bytes(), b"model")
        self.assertEqual(models.ensure_model(*self.model), path)
        self.get.assert_called_once()

    def test_bad_download_preserves_existing_file_and_cleans_up(self):
        path = self.directory / "example.onnx"
        path.write_bytes(b"old")
        self.response.iter_content.return_value = [b"wrong"]
        with self.assertRaisesRegex(ValueError, "checksum"):
            models.ensure_model(*self.model)
        self.assertEqual(path.read_bytes(), b"old")
        self.assertEqual(list(self.directory.iterdir()), [path])

    def test_interrupted_download_leaves_no_partial_file(self):
        def partial():
            yield b"mo"
            raise OSError("disconnected")

        self.response.iter_content.return_value = partial()
        with self.assertRaisesRegex(OSError, "disconnected"):
            models.ensure_model(*self.model)
        self.assertEqual(list(self.directory.iterdir()), [])
