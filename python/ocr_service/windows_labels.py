"""Verify isolated Windows labels using one typeface for the whole line."""

import string
from functools import lru_cache

from PIL import Image, ImageChops, ImageDraw, ImageFont

if __package__:
    from .windows_glyphs import _contrast, _render_ink, _spans
else:
    from windows_glyphs import _contrast, _render_ink, _spans


_CYRILLIC = "".join(map(chr, range(ord("А"), ord("я") + 1))) + "Ёё"
_PUNCTUATION = "%/.,:!?+-"
_FACES = (
    "segoeui", "segoeuib", "arial", "arialbd", "calibri", "calibrib",
    "tahoma", "tahomabd", "verdana", "verdanab", "times", "timesbd",
    "consola", "consolab", "georgia", "georgiab", "trebuc", "trebucbd",
)
_ITALIC_FACES = ("segoeuii", "ariali", "calibrii", "verdanai", "timesi",
                 "consolai", "georgiai", "trebucit", "cambriai")
_MAX_GLYPHS = 10
_THRESHOLDS = tuple([0] * n + [255] * (256 - n) for n in (64, 128, 192))
_SIGNATURE_BITS = 16 * 16 * len(_THRESHOLDS)
_NEAR_MATCH = 0.03
_CORE = [0] * 224 + [255] * 32
_MAX_OUTLINE_WORDS = 12
_LINEAR = [round(v * v / 255) for v in range(256)]


def _signature(glyph):
    # Three coverage levels retain the softened edges of screen text while
    # allowing the template search to use fast bit counts.
    thumb = glyph.resize((16, 16), Image.Resampling.BILINEAR)
    planes = (thumb.point(table, "1").tobytes() for table in _THRESHOLDS)
    return int.from_bytes(b"".join(planes), "big"), glyph.width / glyph.height, glyph.height


def _templates(font, chars):
    templates = []
    for char in chars:
        glyph = _render_ink(char, font)
        if box := glyph.point(_THRESHOLDS[1]).getbbox():
            templates.append((char, *_signature(glyph.crop(box))))
    return templates


@lru_cache(maxsize=1)
def label_fonts():
    """Warm both styles once. Never cache captured labels or bitmaps."""
    return {"regular": _load_fonts(_FACES), "italic": _load_fonts(_ITALIC_FACES)}


def _load_fonts(names):
    faces = []
    for face in names:
        try:
            font = ImageFont.truetype(face + ".ttf", 40)
            punctuation = _templates(font, _PUNCTUATION)
            alphabets = [_templates(font, chars) + punctuation
                         for chars in (string.ascii_letters, _CYRILLIC, string.digits)]
            faces.append((font, font.getmask("H").size[1], alphabets))
        except (OSError, ValueError):
            continue
    return faces


def _closest(sample, height, cap, alphabet):
    shape, aspect, h = sample
    cost, match = float("inf"), ""
    for char, bits, ref_aspect, ref in alphabet:
        diff = (shape ^ bits).bit_count()
        if diff < cost:
            diff += abs(ref_aspect - aspect) * 140 + abs(ref / cap - h / height) * 100
            if diff < cost:
                cost, match = diff, char
    return cost, match


def _readings(samples, height, cap, alphabets):
    latin, cyrillic, digits = alphabets
    numbers = [_closest(sample, height, cap, digits) for sample in samples]
    for alphabet in (latin, cyrillic):
        letters = [_closest(sample, height, cap, alphabet) for sample in samples]
        mixed = [a if a[0] <= b[0] else b for a, b in zip(letters, numbers)]
        yield mixed
        # A letter and a digit can look alike in isolation. Keep the
        # alphabetic alternative so the whole line can settle the choice.
        if letters != mixed and mixed != numbers:
            yield letters
    yield numbers


def _proposals(samples, style="regular"):
    height = max(h for _, _, h in samples)
    for font, cap, alphabets in label_fonts()[style]:
        for best in _readings(samples, height, cap, alphabets):
            yield sum(d for d, _ in best) / len(best), "".join(c for _, c in best), font


@lru_cache(maxsize=64)
def _sized(font, size):
    return font.font_variant(size=size)


def _align_glyphs(template, boxes, width, tolerance):
    # Browser and system rasterizers can apply different kerning. Only
    # allow small horizontal shifts. Never scale individual letters.
    refs = list(_letter_boxes(template.point(_THRESHOLDS[1]), template))
    if len(refs) != len(boxes):
        return None
    aligned = Image.new("L", (width, template.height))
    for (x, _, _, _), ref in zip(boxes, refs):
        if abs(x - ref[0]) > tolerance:
            return None
        aligned.paste(template.crop(ref), (x, ref[1]))
    return aligned


def _distance(ink, small, font, text, boxes, linear):
    left, top, right, bottom = font.getbbox(text)
    size = round(ink.height * font.size / max(1, bottom - top))
    if not 2 <= size <= 160 or abs((right - left) * size / font.size - ink.width) > ink.height * 0.6:
        return 1.0
    best = 1.0
    # Account for rounding of the font's pixel height.
    for z in (size, size + 1, size - 1):
        template = _render_ink(text, _sized(font, z))
        if not (box := template.point(_THRESHOLDS[1]).getbbox()):
            continue
        template = template.crop(box)
        gap = abs(template.width - ink.width) + abs(template.height - ink.height)
        tolerance = max(3, ink.height / 5)
        if gap > tolerance:
            continue
        error = _pixel_error(small, template, len(text))
        best = min(best, error + 0.6 * gap / (ink.width + ink.height))
        if boxes and len(text) == len(boxes) and best > _NEAR_MATCH:
            aligned = _align_glyphs(template, boxes, ink.width, tolerance)
            if aligned is not None:
                error = _pixel_error(linear, aligned, len(text))
                best = min(best, error + 0.6 * abs(template.height - ink.height) / (ink.width + ink.height))
        if best == 0:
            break
    return best


def _pixel_error(small, template, length):
    thumb = template.resize(small.size, Image.Resampling.BILINEAR)
    diff = ImageChops.difference(small, thumb)
    # Penalize local differences that the average across a word can hide.
    peak = diff.resize((length, 3), Image.Resampling.BOX).getextrema()[1]
    error = diff.resize((1, 1), Image.Resampling.BOX).getpixel((0, 0))
    return (error + 0.3 * peak) / 255


def _with_spaces(text, gaps):
    return "".join((" " if i in gaps else "") + char for i, char in enumerate(text))


def _candidates(guesses, original, readings, gaps):
    # Shortlist plausible silhouettes, then check spacing on the full line.
    guesses = sorted(guesses, key=lambda p: p[0])
    if not guesses:
        return [], [], set()
    faces = list(dict.fromkeys(font for _, _, font in guesses))
    texts = dict.fromkeys([original, *readings])
    for text in (original, *readings):
        texts[text.capitalize()] = None
    # A recognizer can invent a split between two glyphs. Only remove the
    # gap if the rendered line, including all other spaces, still matches.
    for index, char in enumerate(original):
        if char == " ":
            texts[original[:index] + original[index + 1:]] = None
    # Bound the more expensive whole-word pass to plausible shapes.
    cutoff = min(0.18 * _SIGNATURE_BITS, guesses[0][0] + 0.06 * _SIGNATURE_BITS)
    for score, text, _ in guesses:
        if score > cutoff:
            break
        texts[text] = None
        if not original and text.islower():
            texts[text.capitalize()] = None
        if gaps:
            texts[_with_spaces(text, gaps)] = None
    # The normalized glyphs lose case information. Compare case on the full line.
    close = min(0.15 * _SIGNATURE_BITS, guesses[0][0] * 1.2)
    leaders = {s.replace(" ", "").casefold() for cost, s, _ in guesses if cost <= close}
    return faces[:6], [s for s in texts if s and len(s) <= 16], leaders


def _is_code(text):
    return text.isascii() and text.isalnum() and not text.isalpha() and not text.isdigit()


def _score_words(ink, faces, texts, original, boxes=None, light_text=False):
    # Downsample before differencing so that subpixel shifts in antialiased
    # screen text don't carry the same weight as a missing stroke.
    small = ink.resize((max(1, round(10 * ink.width / ink.height)), 10), Image.Resampling.BILINEAR)
    linear = ink.point(_LINEAR).resize(small.size, Image.Resampling.BILINEAR) if boxes and light_text else small
    scores = {}
    for font in faces:
        for text in texts:
            scores[text] = min(scores.get(text, 1), _distance(ink, small, font, text, boxes, linear))
            if text == original and scores[text] == 0 and not any(c.isdigit() for c in text):
                return {original: 0}
        if min(scores.values(), default=1) == 0:
            break
    return scores


def _prefer_word(selected, scores, readings, known):
    # A hybrid of two OCR readings can invent digits inside a word.
    # Require the dictionary spelling to fit the pixels in its own case.
    if (not selected or not known or selected in readings or not selected.isalnum()
            or selected.isdigit() or scores.get(selected, 1) <= _NEAR_MATCH):
        return selected
    digits = [(i, c) for i, c in enumerate(selected) if c.isdigit()]
    if not digits or not any(len(r) == len(selected) and all(r[i] == c for i, c in digits) for r in readings):
        return selected
    alternatives = [
        word for word, score in scores.items()
        if score <= 0.12 and word.casefold() in known and len(word) == len(selected)
        and all(a.isdigit() or a.casefold() == b.casefold() for a, b in zip(selected, word))
    ]
    return min(alternatives, key=scores.get, default=selected)


def _choose(ink, samples, original, readings, gaps, light_text, known):
    faces, texts, leaders = _candidates(_proposals(samples), original, readings, gaps)
    scores = _score_words(ink, faces, texts, original)
    selected = _select_text(scores, original, readings, leaders)
    if selected:
        corroborated = selected in readings and leaders == {selected.replace(" ", "").casefold()}
        if scores[selected] <= _NEAR_MATCH or corroborated:
            return selected
    selected = _verify_outlines(ink, light_text, original, readings, selected)
    return _prefer_word(selected, scores, readings, known)


def _select_text(scores, original, readings, leaders):
    if not scores:
        return None

    # Keep a shared reading on a visual tie. For a disputed isolated code
    # prefer ASCII when there is no other evidence of its alphabet.
    agreed = bool(original) and readings[0] == readings[1] == original

    def rank(text):
        return scores[text], agreed or not _is_code(text), text != original, not text.isascii()

    best = min(scores, key=rank)
    if not any(c.isalnum() for c in best) or scores[best] > 0.18:
        return None
    if scores[best] <= _NEAR_MATCH:
        return best

    # A weaker match needs either a matching glyph sequence or a close
    # whole-line match to one of the engines. Apply this to competitors too.
    native = {s.casefold() for s in readings}
    shape_matches = {s for s in scores if s.replace(" ", "").casefold() in leaders}
    limit = min(0.18, scores[best] + _NEAR_MATCH)
    plausible = {
        s: score for s, score in scores.items()
        if score <= limit and any(c.isalnum() for c in s)
        and (s in shape_matches or (s.casefold() in native and score <= 0.12))
    }
    if not plausible:
        return None
    best = min(plausible, key=rank)

    # Small differences in spacing aren't reliable script evidence.
    if not agreed and not best.isascii():
        codes = [s for s in plausible if _is_code(s) and s in shape_matches]
        best = min(codes, key=rank, default=best)

    supported = best.casefold() in native
    if original and not supported and (agreed or best.isalpha()) and scores[best] > 0.12:
        return None

    # Require both sources of evidence to overturn a close native reading.
    if best != original and scores.get(original, 1) <= scores[best] + _NEAR_MATCH:
        if not supported or best not in shape_matches:
            return None
    for other, score in plausible.items():
        if other == best:
            continue
        if _is_code(best) and not agreed and not other.isascii():
            continue
        if (score != scores[best] or other == original) and scores[best] >= 0.9 * score:
            return None
    return best


def _component_boxes(mask):
    # Kerning can put one letter under a neighbor's overhang. Split the
    # ink by connectivity, keeping dots and accents with their stems.
    boxes = []
    while bounds := mask.getbbox():
        if len(boxes) >= 2 * _MAX_GLYPHS:
            return []
        left, top, right, _ = bounds
        row = mask.crop((left, top, right, top + 1))
        remaining = mask.copy()
        ImageDraw.floodfill(remaining, (left + row.getbbox()[0], top), 0)
        boxes.append(ImageChops.difference(mask, remaining).getbbox())
        mask = remaining

    # Allow slight horizontal overlap from kerning. Large overlaps
    # indicate pieces of one character, such as a percent sign.
    merged = []
    for left, top, right, bottom in sorted(boxes):
        if merged:
            x, y, end, base = merged[-1]
            if end - left >= min(end - x, right - left) / 4:
                merged[-1] = x, min(y, top), max(end, right), max(base, bottom)
                continue
        merged.append((left, top, right, bottom))
    return merged


def _letter_boxes(mask, ink):
    cores = ink.point(_THRESHOLDS[2])
    for start, end in _spans(mask):
        # Only explore alternate cuts for unusually wide silhouettes.
        cuts = [start]
        if end - start > mask.height:
            region = (start, 0, end, mask.height)
            boxes = _component_boxes(mask.crop(region))
            if len(boxes) > 1:
                for x, y, right, bottom in boxes:
                    yield start + x, y, start + right, bottom
                continue
            # Antialiased edges can bridge adjacent letters. Cut between
            # their opaque cores but retain the edges for matching.
            parts = list(_spans(cores.crop(region)))
            for (_, right), (next_left, _) in zip(parts, parts[1:]):
                cuts.append(start + (right + next_left) // 2)
        cuts.append(end)
        for left, right in zip(cuts, cuts[1:]):
            _, top, _, bottom = mask.crop((left, 0, right, mask.height)).getbbox()
            yield left, top, right, bottom


def _stem_joins(spans, height):
    # A detached stem can belong to its neighbor. Try at most two
    # individual joins rather than all combinations of gaps.
    if len(spans) < 3:
        return
    joins = 0
    for i, ((left, end), (start, right)) in enumerate(zip(spans, spans[1:])):
        narrow = min(end - left, right - start)
        if right - left <= height and max(start - end, narrow) <= height / 4:
            yield spans[:i] + [(left, right)] + spans[i + 2:]
            joins += 1
            if joins == 2:
                return


def _samples(ink, boxes):
    gaps = {i for i in range(1, len(boxes)) if boxes[i][0] - boxes[i - 1][2] > ink.height / 3}
    return [_signature(ink.crop(box)) for box in boxes], gaps


def _segmentations(ink):
    # Faint antialiased bridges can remain even at 75% coverage. Compare
    # several cuts, keeping original grayscale pixels for each signature.
    seen = set()
    for threshold in (*_THRESHOLDS[1:], _CORE):
        mask = ink.point(threshold)
        spans = list(_spans(mask))
        # A projection alone loses letters under an overhang. Include
        # the primary component split when comparing full outlines.
        if threshold is _THRESHOLDS[1] and any(end - start > ink.height for start, end in spans):
            primary = tuple(_letter_boxes(mask, ink))
            if 2 <= len(primary) <= _MAX_GLYPHS:
                seen.add(primary)
                yield _samples(ink, primary)
        if not 2 <= len(spans) <= _MAX_GLYPHS:
            continue
        for parts in (spans, *_stem_joins(spans, ink.height)):
            boxes = []
            for left, right in parts:
                _, top, _, bottom = mask.crop((left, 0, right, mask.height)).getbbox()
                boxes.append((left, top, right, bottom))
            key = tuple(boxes)
            if key in seen:
                continue
            seen.add(key)
            yield _samples(ink, boxes)


def _outline_candidates(ink, readings):
    guesses = {}
    for samples, gaps in _segmentations(ink):
        for cost, text, font in _proposals(samples):
            if cost > 0.16 * _SIGNATURE_BITS:
                continue
            for word in (text, _with_spaces(text, gaps)) if gaps else (text,):
                key = (word, font)
                guesses[key] = min(cost, guesses.get(key, float("inf")))

    # Keep rerendering bounded even when several splits are plausible.
    ranked = sorted(guesses, key=guesses.get)
    faces = list(dict.fromkeys(font for _, font in ranked))
    costs, fonts = {}, {}
    for text, font in ranked:
        for word in (text, text.capitalize()):
            if word not in costs and len(costs) >= _MAX_OUTLINE_WORDS:
                continue
            costs.setdefault(word, guesses[text, font])
            choices = fonts.setdefault(word, set())
            if len(choices) < 2:
                choices.add(font)
    for word in readings:
        if word and len(word) <= 16:
            fonts.setdefault(word, set()).update(faces[:4])
    # A single glyph can favor a heavier weight than the complete line.
    families = {face.getname()[0] for face in faces[:2]}
    variants = [font for font in faces if font.getname()[0] in families]
    for choices in fonts.values():
        choices.update(variants)
    return costs, fonts


def _outline_distance(sample, font, text):
    # Supersample type outlines to reduce the effect of hinting differences
    # between the desktop renderer and the system font loaded by Pillow.
    template = _render_ink(text, _sized(font, font.size * 2))
    if not (box := template.point(_THRESHOLDS[1]).getbbox()):
        return 1.0
    template = template.crop(box)
    aspect = abs(template.width / template.height - sample.width / sample.height)
    if aspect > 0.6:
        return 1.0
    diff = ImageChops.difference(sample, template.resize(sample.size, Image.Resampling.BILINEAR))
    mean = sum(i * n for i, n in enumerate(diff.histogram())) / (sample.width * sample.height)
    peak = diff.resize((max(1, sample.width // 5), 3), Image.Resampling.BOX).getextrema()[1]
    return (mean + 0.25 * peak) / 255 + 0.15 * aspect


def _linear_ink(ink):
    # Gamma brightens antialiased edges of light text on dark backgrounds.
    # After restoring coverage, recalculate the bounds used to fit the font.
    corrected = ink.point(_LINEAR)
    box = corrected.point(_THRESHOLDS[1]).getbbox()
    return corrected.crop(box) if box else ink


def _verify_outlines(ink, light_text, original, readings, selected):
    costs, fonts = _outline_candidates(ink, (selected, original, *readings))
    if not costs:
        return selected
    if light_text:
        ink = _linear_ink(ink)
    sample = ink.resize((max(2, round(16 * ink.width / ink.height)), 16), Image.Resampling.BILINEAR)
    scores = {word: min(_outline_distance(sample, font, word) for font in choices)
              for word, choices in fonts.items()}
    return _select_outline(scores, costs, original, readings, selected)


def _select_outline(scores, costs, original, readings, selected):
    current = selected or original
    best = min(scores, key=lambda s: (scores[s], s != current, not s.isascii()))
    if best not in costs or scores[best] > 0.18 or not any(c.isalnum() for c in best):
        return selected
    if not original:
        # A template guess has no native support. Break whole-line
        # ties within one gray level using individual glyphs.
        tied = [s for s in costs if len(s) == len(best)
                and scores[s] <= min(0.18, scores[best] + 1 / 255)
                and any(c.isalnum() for c in s)]
        best = min(tied, key=lambda s: (costs[s], scores[s], not s.isascii()))
    if best == current:
        return best
    if _is_code(current) and not best.isascii():
        return selected
    # Keep a supported reading unless the new rendering clearly improves
    # the whole line or also improves individual glyphs.
    advantage = scores.get(current, 1) - scores[best]
    native = {s.casefold() for s in readings}
    if current in costs and current.casefold() in native:
        # A smoothed outline alone is weak evidence for introducing a
        # digit into a word backed by both OCR and the individual glyphs.
        if (current == original and current.isalpha() and any(c.isdigit() for c in best)
                and costs[current] <= costs[best]):
            return selected
        if advantage < 0.01 or (costs[current] <= costs[best] and scores[best] > 0.7 * scores[current]):
            return selected
    if original and best.casefold() not in native and scores[best] > 0.12:
        if readings[0] == readings[1] == original or advantage < _NEAR_MATCH:
            return selected
    return best


def _alternative_boxes(ink, primary):
    # Thin diagonals can break at half coverage, while adjacent serifs
    # can join. Compare weak and strong components before guessing a cut.
    for table in (_THRESHOLDS[0], _THRESHOLDS[2]):
        boxes = _component_boxes(ink.point(table))
        if 2 <= len(boxes) <= _MAX_GLYPHS:
            yield boxes

    # A very wide joined shape can have a narrow bridge between letters.
    boxes = []
    for left, top, right, bottom in primary:
        if right - left > ink.height * 1.5:
            margin = ink.height // 3
            strip = ink.crop((left + margin, top, right - margin, bottom))
            profile = strip.resize((strip.width, 1), Image.Resampling.BOX).tobytes()
            if min(profile) < 255 / 8:
                cut = left + margin + profile.index(min(profile))
                boxes.append((left, top, cut, bottom))
                left = cut
        boxes.append((left, top, right, bottom))
    if len(primary) < len(boxes) <= _MAX_GLYPHS:
        yield boxes


def _fallback_guesses(ink, primary):
    # The regular style at the primary split has already been checked.
    seen = set()
    for boxes in (primary, *_alternative_boxes(ink, primary)):
        key = tuple(boxes)
        if key in seen or len(boxes) < 2:
            continue
        seen.add(key)
        samples, gaps = _samples(ink, boxes)
        styles = ("italic",) if boxes == primary else ("regular", "italic")
        for style in styles:
            for cost, word, font in _proposals(samples, style):
                yield cost, word, font
                if gaps:
                    yield cost, _with_spaces(word, gaps), font


def _fallback(ink, boxes, original, readings, light_text, known):
    guesses = _fallback_guesses(ink, boxes)
    kerned = any(a[2] > b[0] for a, b in zip(boxes, boxes[1:]))
    faces, texts, leaders = _candidates(guesses, original, readings, set())
    texts = texts[:_MAX_OUTLINE_WORDS]
    scores = _score_words(ink, faces, texts, original, boxes if kerned else None, light_text)
    selected = _select_text(scores, original, readings, leaders)
    if not selected and light_text and scores:
        # Keep the better fit of each spelling. Gamma correction must not
        # discard a near tie on the original pixels.
        corrected = _score_words(_linear_ink(ink), faces, texts, original)
        for word, score in corrected.items():
            scores[word] = min(score, scores.get(word, 1))
        selected = _select_text(scores, original, readings, leaders)
    # A fallback fit alone shouldn't change the case of a plausible
    # reading shared by both engines.
    if (selected and readings[0] == readings[1] == original
            and selected.casefold() == original.casefold() and scores.get(original, 1) <= 0.18):
        return original
    return _prefer_word(selected, scores, readings, known)


def _resolve_code(choice, readings):
    # Without sentence context, prefer the ASCII spelling of an isolated
    # code only when both engines give visually identical alternatives.
    latin, other = readings
    if (choice not in (None, other) or not _is_code(latin) or not latin.isupper()
            or other.isascii() or not other.isalnum() or not other.isupper()
            or len(latin) != len(other) or len(latin) > 16):
        return choice
    for font, _, _ in label_fonts()["regular"]:
        if _render_ink(latin, font) == _render_ink(other, font):
            return latin
    return choice


def verify_label(image, lines, en, ru):
    if max(image.size) > 256 or len(lines) > 1 or (lines and len(lines[0]) > 16):
        return None
    contrast = _contrast(image)
    peak = contrast.getextrema()[1]
    if not peak:
        return None
    ink = contrast.point(lambda v: v * 255 / peak)
    mask = ink.point(_THRESHOLDS[1])
    box = mask.getbbox()
    if not box or min(box[0], box[1], image.width - box[2], image.height - box[3]) <= 0:
        return None
    mask = mask.crop(box)
    ink = ink.crop(box)
    if not 10 <= mask.height <= 96:
        return None
    boxes = list(_letter_boxes(mask, ink))
    if len(boxes) > _MAX_GLYPHS:
        return None
    has_detail = any(mask.crop(box).getextrema()[0] == 0 for box in boxes)
    # Solid bars (for example a pause icon) provide no letter-shape evidence.
    if not lines and not has_detail:
        return None
    original = lines[0] if lines else ""
    readings = [" ".join(w["text"] for row in rows for w in row) for rows in (en, ru)]
    known = {text.casefold() for rows, text in zip((en, ru), readings)
             if text.isalpha() and rows[0][0].get("known")}
    gray = image.convert("L")
    light_text = gray.getpixel((0, 0)) < sum(gray.getextrema()) / 2
    if len(boxes) < 2:
        choice = _verify_outlines(ink, light_text, original, readings, None)
    else:
        samples, gaps = _samples(ink, boxes)
        choice = _choose(ink, samples, original, readings, gaps, light_text, known)
    if not choice:
        choice = _fallback(ink, boxes, original, readings, light_text, known)
    return _resolve_code(choice, readings)
