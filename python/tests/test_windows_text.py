import io
import os
import subprocess
import unittest
from unittest.mock import AsyncMock, patch

from PIL import Image, ImageDraw, ImageFont

from python.ocr_service.ocr_server import WindowsReader, prepare_windows_frame, resolve_frame
from python.ocr_service.windows_glyphs import missed_edge
from python.ocr_service.windows_labels import (
    _alternative_boxes, _letter_boxes, _prefer_word, _resolve_code, _segmentations, _select_outline, _select_text,
    verify_label,
)
from python.ocr_service.windows_text import merge_readings
from python.tests.ocr_images import EXPECTED, FIXTURES


def word(text, x=0, y=0, width=40, known=False):
    return dict(text=text, x=x, y=y, w=width, h=16, known=known)


def label(text):
    font = ImageFont.truetype("arial.ttf", 36)
    image = Image.new("RGB", (int(font.getlength(text)) + 60, 76), "#151519")
    ImageDraw.Draw(image).text((20, 13), text, font=font, fill="white")
    buffer = io.BytesIO()
    image.save(buffer, "PNG")
    return prepare_windows_frame(buffer.getvalue())


class LabelRankingTests(unittest.TestCase):
    def test_hybrid_digit_needs_more_support_than_a_known_word(self):
        readings = ["K0T", "кот"]
        scores = {"К0т": 0.07, "Кот": 0.09, "кот": 0.24}
        self.assertEqual(_prefer_word("К0т", scores, readings, {"кот"}), "Кот")
        # A word must be supported by both the dictionary and the image.
        self.assertEqual(_prefer_word("К0т", scores, readings, set()), "К0т")
        self.assertEqual(_prefer_word("К0т", {**scores, "Кот": 0.3}, readings, {"кот"}), "К0т")

    def test_preserve_codes_that_are_not_ocr_hybrids(self):
        scores = {"B0": 0.07, "Bo": 0.10}
        for readings in (["B0", "Бо"], ["Bo", "Бо"], ["Bo", "В1"]):
            self.assertEqual(_prefer_word("B0", scores, readings, {"bo"}), "B0")

    def test_native_word_does_not_gain_an_unsupported_digit(self):
        scores = {"Зима": 0.13, "3има": 0.08}
        costs = {"Зима": 74, "3има": 95}
        self.assertEqual(_select_outline(scores, costs, "Зима", ["3nma", "Зима"], "Зима"), "Зима")

    def test_faint_diagonal_connects_pieces_of_a_single_glyph(self):
        ink = Image.new("L", (24, 16))
        draw = ImageDraw.Draw(ink)
        draw.rectangle((0, 0, 3, 10), fill=255)
        draw.rectangle((9, 0, 12, 10), fill=255)
        draw.rectangle((3, 10, 9, 12), fill=90)
        draw.rectangle((14, 0, 23, 12), fill=255)
        primary = list(_letter_boxes(ink.point(lambda v: 255 if v >= 128 else 0), ink))
        self.assertEqual(len(primary), 3)
        self.assertIn([(0, 0, 13, 13), (14, 0, 24, 13)], list(_alternative_boxes(ink, primary)))

    def test_missing_native_reading_does_not_protect_an_earlier_guess(self):
        scores = {"8.2": 0.14, "B.2": 0.16}
        costs = {"8.2": 70, "B.2": 73}
        self.assertEqual(_select_outline(scores, costs, "", ["", ""], "B.2"), "8.2")

    def test_nearly_identical_outlines_use_glyph_evidence_when_ocr_is_empty(self):
        scores = {"Rill": 0.131, "Rlll": 0.130}
        costs = {"Rill": 56, "Rlll": 87}
        for guess in (None, "Rill", "Rlll"):
            self.assertEqual(_select_outline(scores, costs, "", ["", ""], guess), "Rill")

    def test_weak_outline_cannot_replace_both_engines_agreeing(self):
        scores = {"Pilot": 0.17, "PiIot": 0.13}
        costs = {"Pilot": 65, "PiIot": 50}
        self.assertIsNone(_select_outline(scores, costs, "Pilot", ["Pilot", "Pilot"], None))

    def test_visual_tie_preserves_code_alphabet_when_ocr_is_empty(self):
        scores = {"K2": 0.101, "К2": 0.099}
        costs = {"K2": 61, "К2": 61}
        self.assertEqual(_select_outline(scores, costs, "", ["", ""], "K2"), "K2")

    def test_overhanging_letters_can_share_columns_without_sharing_ink(self):
        mask = Image.new("L", (22, 16))
        draw = ImageDraw.Draw(mask)
        draw.rectangle((0, 0, 12, 1), fill=255)
        draw.rectangle((5, 0, 7, 15), fill=255)
        draw.ellipse((11, 5, 21, 15), outline=255, width=2)
        self.assertEqual(list(_letter_boxes(mask, mask)), [(0, 0, 13, 16), (11, 5, 22, 16)])
        self.assertTrue(any(len(samples) == 2 for samples, _ in _segmentations(mask)))

    def test_slightly_closer_outline_cannot_override_a_supported_reading(self):
        scores = {"Note": 0.11, "Nole": 0.10}
        costs = {"Note": 60, "Nole": 91}
        self.assertEqual(_select_outline(scores, costs, "Note", ["Note", ""], "Note"), "Note")

    def test_unconfirmed_lookalike_does_not_veto_a_numeric_reading(self):
        scores = {"1234": 0.41, "12/34": 0.07, "12/З4": 0.069}
        self.assertEqual(_select_text(scores, "1234", ["1234", "12"], {"12/34"}), "12/34")

    def test_close_replacement_requires_both_shape_and_ocr_support(self):
        scores = {"3 дня": 0.08, "З дня": 0.065}
        self.assertIsNone(_select_text(scores, "3 дня", ["3 dna", "З дня"], {"3дня"}))
        # When both the engine and glyphs favor the replacement, accept it.
        scores = {"3 дня": 0.065, "З дня": 0.08}
        self.assertEqual(_select_text(scores, "З дня", ["3 дня", "З дня"], {"3дня"}), "3 дня")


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

    def test_proper_names_help_only_when_neither_reading_is_a_known_word(self):
        en = [[word("Opel")]]
        ru = [[dict(word("Орёл"), name=True)]]
        self.assertEqual(merge_readings(en, ru), ["Орёл"])
        en[0][0]["known"] = True
        self.assertEqual(merge_readings(en, ru), ["Opel"])

    def test_blank_or_missing_reading(self):
        self.assertEqual(merge_readings([], []), [])
        self.assertEqual(merge_readings([], [[word("Привет")]]), ["Привет"])
        self.assertEqual(merge_readings([[word("Hello")]], []), ["Hello"])


class LabelTests(unittest.IsolatedAsyncioTestCase):
    def test_only_substantial_unread_ink_triggers_an_edge_retry(self):
        image = Image.new("L", (120, 40))
        draw = ImageDraw.Draw(image)
        detected = [word("end", x=44)]
        draw.rectangle((46, 10, 80, 25), fill=255)
        draw.point((10, 10), fill=255)
        self.assertFalse(missed_edge(image, detected))
        draw.rectangle((20, 10, 30, 25), fill=255)
        self.assertTrue(missed_edge(image, detected))

    async def test_edge_retry_must_retain_the_original_text(self):
        reader = WindowsReader()
        frame = prepare_windows_frame((FIXTURES / "score.png").read_bytes())
        for retry, expected in [("Start", "Start"), ("Stop", "tart")]:
            reader._recognize = AsyncMock(side_effect=[(["tart"], "clipped"), ([retry], None)])
            self.assertEqual(await reader._exchange(frame), [expected])

    async def test_only_ambiguous_small_labels_retry_once(self):
        reader = WindowsReader()
        reader._recognize = AsyncMock(side_effect=[(["Noise"], "ambiguous"), (["Open"], None)])
        frame = prepare_windows_frame((FIXTURES / "score.png").read_bytes())
        self.assertEqual(await reader._exchange(frame), ["Open"])
        self.assertEqual(reader._recognize.await_count, 2)
        self.assertNotEqual(reader._recognize.await_args.args[0], frame)

        reader._recognize = AsyncMock(return_value=([], "empty"))
        large = prepare_windows_frame((FIXTURES / "multiline.png").read_bytes())
        self.assertEqual(await reader._exchange(large), [])
        reader._recognize.assert_awaited_once()


@unittest.skipUnless(os.name == "nt", "Requires Windows system fonts")
class GlyphTests(unittest.TestCase):
    def test_light_italic_labels_with_bright_antialiased_edges(self):
        for face, text in [("ariali", "32%"), ("calibrii", "6.5")]:
            with self.subTest(face=face, text=text):
                image = Image.new("L", (432, 192))
                font = ImageFont.truetype(face + ".ttf", 72)
                ImageDraw.Draw(image).text((40, 16), text, font=font, fill=255)
                image = image.resize((144, 64), Image.Resampling.LANCZOS)
                image = image.point(lambda value: round(255 * (value / 255) ** 0.5))
                self.assertEqual(verify_label(image, [], [], []), text)

    def test_isolated_code_requires_visually_equivalent_readings(self):
        self.assertEqual(_resolve_code("К91", ["K91", "К91"]), "K91")
        self.assertEqual(_resolve_code("К91", ["К91", "К91"]), "К91")
        self.assertEqual(_resolve_code("К91", ["K97", "К91"]), "К91")
        self.assertEqual(_resolve_code("Ж91", ["X91", "Ж91"]), "Ж91")
        self.assertEqual(_resolve_code("К91", ["K91", ""]), "К91")

    def test_antialiased_labels_on_both_backgrounds(self):
        # Render independently of the verifier's native-size font masks.
        cases = [
            ("G5", "arial", ""), ("V6", "segoeui", ""), ("Юля", "arialbd", ""),
            ("39%", "georgia", "390/0"), ("Лиза", "segoeui", "лиза"),
            ("Маша", "arial", "Mama"), ("07", "arial", "07"), ("88", "arial", "88"),
            ("Вы", "segoeui", ""), ("Рыба", "arial", ""), ("Henry", "segoeui", ""),
            ("12:34", "segoeui", "12.34"), ("09:06", "georgia", "09.06"),
            ("P20", "georgiab", ""), ("89%", "trebucbd", ""), ("Quiz", "calibrib", ""),
            ("Пуск", "calibrib", ""),
            ("R27", "ariali", ""), ("45%", "georgiai", ""), ("Go Go", "ariali", ""),
            ("Лиса", "calibrii", ""), ("D6", "cambriai", ""),
        ]
        for expected, face, reading in cases:
            font = ImageFont.truetype(face + ".ttf", 78)
            for bg, fg in [("#141724", "#def7c3"), ("#eee7dd", "#142031")]:
                with self.subTest(text=expected, face=face, bg=bg):
                    image = Image.new("RGB", (432, 192), bg)
                    ImageDraw.Draw(image).text((40, 16), expected, font=font, fill=fg)
                    image = image.resize((144, 64), Image.Resampling.LANCZOS)
                    rows = [[word(reading)]] if reading else []
                    lines = [reading] if reading else []
                    self.assertEqual(verify_label(image, lines, rows, rows), expected)

    def test_antialiased_bridges_do_not_turn_a_word_into_one_glyph(self):
        font = ImageFont.truetype("arial.ttf", 30)
        for text in ("Run", "Бег"):
            with self.subTest(text=text):
                image = Image.new("L", (170, 62))
                ImageDraw.Draw(image).text((15, 5), text, font=font, fill=255)
                left, _, right, _ = image.getbbox()
                columns = image.point(lambda value: 255 if value >= 128 else 0).getprojection()[0]
                for x in range(left, right):
                    if not columns[x]:
                        image.putpixel((x, 25), 208)
                self.assertEqual(verify_label(image, [], [], []), text)

    def test_isolated_label_can_recover_when_both_engines_miss(self):
        for text in ("D7", "Q8", "Имя", "Нет", "9/12"):
            with self.subTest(text=text):
                self.assertEqual(resolve_frame(label(text), [], []), ([text], None))

    def test_confirm_or_correct_shared_readings_from_the_pixels(self):
        for rendered, reading in [
            ("58/90", "58190"), ("58190", "58190"),
            ("37%", "370/0"), ("370/0", "370/0"),
            ("03:15", "0 3:15"), ("27 000", "27000"),
            ("Режим", "Ре жим"), ("А1", "А1"), ("A1", "A1"),
        ]:
            with self.subTest(rendered=rendered):
                same = [[word(reading, x=20, y=20)]]
                lines, _ = resolve_frame(label(rendered), same, same)
                self.assertEqual(lines, [rendered])

    def test_conflicting_dictionaries_do_not_override_visible_letters(self):
        en = [[word("HET", known=True)]]
        ru = [[word("нет", known=True)]]
        for text in ("Нет", "HET"):
            with self.subTest(text=text):
                self.assertEqual(resolve_frame(label(text), en, ru)[0], [text])

    def test_blank_icon_and_multiline_frames_are_not_labels(self):
        icon = Image.new("L", (90, 64))
        self.assertIsNone(verify_label(icon, [], [], []))
        draw = ImageDraw.Draw(icon)
        for x in (10, 18):
            draw.rectangle((x, 10, x + 3, 36), fill=255)
        self.assertIsNone(verify_label(icon, [], [], []))
        with patch("python.ocr_service.windows_labels.label_fonts", side_effect=AssertionError):
            self.assertIsNone(verify_label(icon, ["one", "two"], [], []))
            self.assertIsNone(verify_label(icon.resize((400, 200)), [], [], []))

    def test_same_candidates_with_different_pixels(self):
        for rendered, latin, russian, expected in [
            ("Ok", "0k", "ок", "Ok"),
            ("ок", "0K", "ок", "ок"),
            ("0k", "0k", "ок", "0k"),
            ("75%", "750/0", "750/0", "75%"),
            ("750/0", "750/0", "750/0", "750/0"),
            ("12/20", "12/20", "12/20", "12/20"),
        ]:
            with self.subTest(rendered=rendered):
                frame = label(rendered)
                width = round(ImageFont.truetype("arial.ttf", 36).getlength(rendered))
                box = dict(x=18, y=17, w=width + 4, h=36)
                en = [[dict(box, text=latin)]]
                ru = [[dict(box, text=russian, known=russian.isalpha())]]
                lines, _ = resolve_frame(frame, en, ru)
                self.assertEqual(lines, [expected])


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
        for text in ("Ok", "Test", "CPU usage 13%", "Free 89%", "130/0"):
            with self.subTest(text=text):
                self.assertEqual(await reader.read(label(text)), [text])
        self.assertIs(process, reader.process)
