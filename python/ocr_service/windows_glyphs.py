"""Verify disputed characters against the original pixels of a Windows OCR frame."""

import re
import string
from functools import lru_cache
from itertools import groupby
from statistics import median

from PIL import Image, ImageChops, ImageFont


def _contrast(image):
    gray = image.convert("L")
    background = int(median(gray.getpixel((x, y)) for x in (0, gray.width - 1)
                            for y in (0, gray.height - 1)))
    return ImageChops.difference(gray, Image.new("L", gray.size, background))


def _ink(image):
    contrast = _contrast(image)
    peak = contrast.getextrema()[1]
    return contrast.point(lambda value: 255 if peak and value >= peak / 2 else 0)


def _spans(mask):
    columns = mask.getprojection()[0]
    for filled, indexes in groupby(range(mask.width), key=columns.__getitem__):
        if filled:
            span = list(indexes)
            yield span[0], span[-1] + 1


def _normalize(mask):
    # Preserve proportions: a narrow digit and a round letter can have the same outline.
    glyph = mask.crop(mask.getbbox())
    scale = 32 / max(glyph.size)
    glyph = glyph.resize(tuple(max(1, round(d * scale)) for d in glyph.size), Image.Resampling.BILINEAR)
    tile = Image.new("L", (32, 32))
    tile.paste(glyph, ((32 - glyph.width) // 2, (32 - glyph.height) // 2))
    return tile


@lru_cache(maxsize=1)
def _fonts():
    fonts = []
    for face in ("segoeui.ttf", "arial.ttf"):
        try:
            fonts.append(ImageFont.truetype(face, 40))
        except OSError:
            continue
    return fonts


def _render_ink(text, font):
    bitmap = font.getmask(text, mode="L")
    return Image.frombytes("L", bitmap.size, bytes(bitmap))


def _render(text, font):
    return _normalize(_render_ink(text, font).point([0] * 128 + [255] * 128))


@lru_cache(maxsize=2)
def _templates(alphabet):
    # Cache only the system font masks, never captured text or pixels.
    return [(char, _render(char, font)) for font in _fonts() for char in alphabet]


def _distance(sample, template):
    diff = ImageChops.difference(sample, template)
    return diff.resize((1, 1), Image.Resampling.BOX).getpixel((0, 0))


def _word_distance(sample, text):
    return min(_distance(sample, _render(text, font)) for font in _fonts())


def _match(glyph, alphabet):
    sample = _normalize(glyph)
    scores = {}
    for char, template in _templates(alphabet):
        # Case depends on the height relative to adjacent letters, which is
        # lost when normalizing a single glyph. Resolve it at word level.
        char = char.lower()
        distance = _distance(sample, template)
        scores[char] = min(distance, scores.get(char, 255))
    if not scores:
        return None
    best, second = sorted(scores, key=scores.get)[:2]
    # Require both a close match and separation from the runner-up.
    if scores[best] < 255 * 0.2 and scores[best] < scores[second] * 0.8:
        return best
    return None


def _verify_script(mask, glyphs, latin, original):
    # Keep the letters read by the Latin engine. Only the disputed digit may
    # propose an alternative, which must also win at the scale of the whole word.
    index = next(i for i, char in enumerate(latin) if char.isdigit())
    match = _match(glyphs[index], string.ascii_letters + string.digits)
    if not match or (match.isdigit() and match != latin[index]):
        return original
    sample = _normalize(mask)

    candidates = {latin}
    for char in (match, match.upper()):
        candidates.add(latin[:index] + char + latin[index + 1:])
    score, best = min((_word_distance(sample, s), s) for s in candidates)
    alternatives = {original, original.lower(), original.title(), original.upper()}
    other = min(_word_distance(sample, s) for s in alternatives)
    if score >= 255 * 0.2 or score >= other * 0.8:
        return original
    # Some scripts share entire glyphs. In that case the visual evidence
    # cannot override the language chosen by the dictionaries.
    for font in _fonts():
        proposal = _render(best, font)
        if any(_distance(proposal, _render(s, font)) == 0 for s in alternatives):
            return original
    return best


def _verify_number(glyphs, words, text):
    # A true fraction has separate glyphs for the denominator and separator.
    # Only reconsider a reading with more characters than visible glyphs.
    if not 1 < len(glyphs) < len(text):
        return text
    prefix = text[:len(glyphs) - 1]
    if not re.fullmatch(r"\d+(?:[.,]\d+)?", prefix):
        return text
    alphabet = string.digits + string.punctuation
    symbol = _match(glyphs[-1], alphabet)
    if not symbol or symbol.isdigit():
        return text
    # Select only a prefix actually read by Windows. Don't introduce a new
    # number when the templates and both recognizers disagree.
    digits = [_match(g, alphabet) for g in glyphs[:-1]]
    prefixes = {w["text"][:len(prefix)] for w in words} | {prefix}
    supported = [p for p in prefixes if len(p) == len(prefix)
                 and all(not d or d == c for d, c in zip(digits, p))]
    if len(supported) == 1 and re.fullmatch(r"\d+(?:[.,]\d+)?", supported[0]):
        return supported[0] + symbol
    return text


def verify_word(image, en, ru, text):
    latin = en[0]["text"] if len(en) == 1 else ""
    mixed = (1 < len(latin) == len(text) <= 8 and latin.isascii() and latin.isalnum()
             and sum(c.isdigit() for c in latin) == 1 and text.isalpha() and not text.isascii())
    numeric = re.fullmatch(r"\d[\d.,/]+", text)
    if not (mixed or numeric):
        return text

    words = en + ru
    left = min(w["x"] for w in words)
    top = min(w["y"] for w in words)
    right = max(w["x"] + w["w"] for w in words)
    bottom = max(w["y"] + w["h"] for w in words)
    if not 10 <= bottom - top <= 256 or not 0 < right - left <= 512:
        return text
    if left < 0 or top < 0 or right > image.width or bottom > image.height:
        return text
    crop = image.crop((max(0, left - 2), max(0, top - 2),
                       min(image.width, right + 2), min(image.height, bottom + 2)))
    mask = _ink(crop)
    glyphs = [mask.crop((x, 0, end, mask.height)) for x, end in _spans(mask)]
    if mixed and len(glyphs) == len(latin):
        return _verify_script(mask, glyphs, latin, text)
    if numeric:
        return _verify_number(glyphs, words, text)
    return text


def missed_edge(image, words):
    """Check for a whole foreground component outside all detected boxes."""
    left = min(w["x"] for w in words)
    right = max(w["x"] + w["w"] for w in words)
    mask = _ink(image)
    height = max(w["h"] for w in words)
    for x, end in _spans(mask):
        if end <= left or x >= right:
            box = mask.crop((x, 0, end, mask.height)).getbbox()
            if box[3] - box[1] >= height / 2:
                return True
    return False
