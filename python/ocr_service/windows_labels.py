"""Verify isolated Windows labels using one typeface for the whole line."""

import string
from functools import lru_cache

from PIL import Image, ImageChops, ImageFont

if __package__:
    from .windows_glyphs import _ink, _normalize, _render_mask, _spans
else:
    from windows_glyphs import _ink, _normalize, _render_mask, _spans


_CYRILLIC = "".join(map(chr, range(ord("А"), ord("я") + 1))) + "Ёё"
_COMMON = string.digits + "%/.,:!?+-"
_FACES = ("segoeui", "arial", "arialbd", "calibri", "tahoma", "verdana", "times", "consola")


def _signature(image):
    bits = _normalize(image).convert("1", dither=Image.Dither.NONE)
    return int.from_bytes(bits.tobytes(), "big")


def _templates(font, chars):
    return [(char, _signature(mask), mask.height) for char in chars
            if (mask := _render_mask(char, font)).getbbox()]


@lru_cache(maxsize=1)
def label_fonts():
    """Cache only system glyphs, never a captured label or its bitmap."""
    faces = []
    for face in _FACES:
        try:
            font = ImageFont.truetype(face + ".ttf", 40)
            common = _templates(font, _COMMON)
            alphabets = [_templates(font, chars) + common for chars in (string.ascii_letters, _CYRILLIC)]
            faces.append((font, font.getmask("H").size[1], alphabets))
        except (OSError, ValueError):
            continue
    return faces


def _closest(shape, h, height, cap, alphabet):
    cost, match = float("inf"), ""
    for char, bits, ref in alphabet:
        diff = (shape ^ bits).bit_count()
        if diff < cost:
            diff += abs(ref * height - cap * h) * 10 / height
            if diff < cost:
                cost, match = diff, char
    return cost, match


def _proposals(samples):
    # Rank by differing bits in each 32x32 silhouette and by height relative
    # to the tallest glyph. Keep Latin and Cyrillic hypotheses separate.
    height = max(h for _, h in samples)
    for font, cap, alphabets in label_fonts():
        for alphabet in alphabets:
            best = [_closest(shape, h, height, cap, alphabet) for shape, h in samples]
            yield sum(d for d, _ in best) / len(best), "".join(c for _, c in best), font


@lru_cache(maxsize=64)
def _sized(font, size):
    return font.font_variant(size=size)


def _distance(mask, small, font, text):
    left, top, right, bottom = font.getbbox(text)
    size = round(mask.height * font.size / max(1, bottom - top))
    if not 2 <= size <= 160 or abs((right - left) * size / font.size - mask.width) > mask.height * 0.6:
        return 1.0
    best = 1.0
    # Account for rounding of the font's pixel height.
    for z in (size, size + 1, size - 1):
        template = _render_mask(text, _sized(font, z))
        if not (box := template.getbbox()):
            continue
        template = template.crop(box)
        gap = abs(template.width - mask.width) + abs(template.height - mask.height)
        if gap > max(2, mask.height / 8):
            continue
        thumb = template.resize(small.size, Image.Resampling.BOX)
        diff = ImageChops.difference(small, thumb)
        # Penalize local differences that the average across a word can hide.
        peak = diff.resize((len(text), 3), Image.Resampling.BOX).getextrema()[1]
        error = diff.resize((1, 1), Image.Resampling.BOX).getpixel((0, 0))
        best = min(best, (error + 0.3 * peak) / 255 + gap / (mask.width + mask.height))
        if best == 0:
            break
    return best


def _candidates(samples, original, readings, gaps):
    # Shortlist plausible silhouettes, then check spacing on the full line.
    guesses = sorted((p for p in _proposals(samples) if p[0] <= 180), key=lambda p: p[0])
    faces = list(dict.fromkeys(font for _, _, font in guesses))
    texts = dict.fromkeys([original, original.capitalize(), *readings])
    # A recognizer can invent a split between two glyphs. Only remove the
    # gap if the rendered line, including all other spaces, still matches.
    for index, char in enumerate(original):
        if char == " ":
            texts[original[:index] + original[index + 1:]] = None
    for _, text, _ in guesses:
        texts[text] = None
        if not original and text.islower():
            texts[text.capitalize()] = None
        if gaps:
            spaced = "".join((" " if i in gaps else "") + char for i, char in enumerate(text))
            texts[spaced] = None
    leaders = {s for cost, s, _ in guesses if cost == guesses[0][0]}
    return faces[:6], [s for s in texts if s and len(s) <= 16], leaders


def _choose(mask, samples, original, readings, gaps):
    faces, texts, leaders = _candidates(samples, original, readings, gaps)
    # Downsample before differencing so that subpixel shifts in antialiased
    # screen text don't carry the same weight as a missing stroke.
    small = mask.resize((max(1, round(10 * mask.width / mask.height)), 10), Image.Resampling.BOX)
    scores = {}
    for font in faces:
        for text in texts:
            scores[text] = min(scores.get(text, 1), _distance(mask, small, font, text))
            if text == original and scores[text] == 0 and not any(c.isdigit() for c in text):
                return original
        if min(scores.values(), default=1) == 0:
            break
    if not scores:
        return None

    # Keep a shared reading on a visual tie. For a disputed isolated code
    # prefer ASCII when there is no other evidence of its alphabet.
    agreed = readings[0] == readings[1] == original

    def rank(text):
        code = text.isalnum() and any(c.isdigit() for c in text)
        prefer_code = not agreed and code and text.isascii()
        return scores[text], not prefer_code, text != original, not text.isascii()

    best = min(scores, key=rank)
    if not any(c.isalnum() for c in best) or scores[best] > 0.18:
        return None
    # A weaker match must win both comparisons. Don't invent a new word
    # over an existing reading or suppress a retry when alternatives are close.
    if scores[best] > 0.03:
        if best not in leaders or (agreed and original):
            return None
        if original and best.isalpha() and best not in readings:
            return None
        runner_up = min((score for s, score in scores.items()
                         if s != best and (score != scores[best] or s == original)), default=1)
        if scores[best] >= 0.75 * runner_up:
            return None
    return best


def verify_label(image, lines, en, ru):
    if max(image.size) > 256 or len(lines) > 1 or (lines and len(lines[0]) > 16):
        return None
    mask = _ink(image)
    box = mask.getbbox()
    if not box or min(box[0], box[1], image.width - box[2], image.height - box[3]) <= 0:
        return None
    mask = mask.crop(box)
    spans = list(_spans(mask))
    if not 2 <= len(spans) <= 10 or not 10 <= mask.height <= 96:
        return None
    samples = []
    has_detail = False
    gaps = set()
    for i, (start, end) in enumerate(spans):
        if i and start - spans[i - 1][1] > mask.height / 3:
            gaps.add(i)
        glyph = mask.crop((start, 0, end, mask.height))
        _, top, _, bottom = glyph.getbbox()
        has_detail |= glyph.crop((0, top, glyph.width, bottom)).getextrema()[0] == 0
        samples.append((_signature(glyph), bottom - top))
    # Solid bars (for example a pause icon) provide no letter-shape evidence.
    if not lines and not has_detail:
        return None
    original = lines[0] if lines else ""
    readings = [" ".join(w["text"] for row in rows for w in row) for rows in (en, ru)]
    return _choose(mask, samples, original, readings, gaps)
