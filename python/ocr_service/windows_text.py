"""Reconcile English and Russian Windows OCR readings of the same pixels."""

import re

if __package__:
    from .windows_glyphs import verify_word
else:
    from windows_glyphs import verify_word

CYRILLIC = re.compile("[А-Яа-яЁё]")


def _groups(items):
    """Match overlapping spans, including words split by only one recognizer."""
    group = []
    for start, end, side, item in sorted(items, key=lambda span: span[0]):
        if group and right - start < min(right - left, end - start) / 2:
            yield group
            group = []
        if not group:
            left, right = start, end
        right = max(right, end)
        group.append((side, item))
    if group:
        yield group


def _text(words):
    return " ".join(word["text"] for word in words)


def _broken_latin(text):
    return bool(re.search(r"[a-z][A-Z]|[a-zA-Z]\d|\d[a-zA-Z]", text))


def _russian_context(pairs):
    # A short word can look valid to both dictionaries. Use the rest of the line
    # to break ties, without carrying a language preference into the next frame.
    english = russian = 0
    garbled = False
    for en, ru in pairs:
        if not CYRILLIC.search(_text(ru)):
            continue
        english += sum(len(word["text"]) for word in en if word.get("known"))
        russian += sum(len(word["text"]) for word in ru if word.get("known"))
        garbled |= _broken_latin(_text(en))
    return russian > english or (russian == english and garbled)


def _pick(en, ru, russian_line, shared_latin):
    if not en or not ru:
        return _text(en or ru)
    latin, cyrillic = _text(en), _text(ru)
    if latin == cyrillic or not CYRILLIC.search(cyrillic):
        return latin
    if latin.strip(".,:!?%()").isdecimal():
        return latin
    if shared_latin and latin.isupper() and cyrillic.isupper():
        return latin
    if russian_line and len(cyrillic) == 1:
        return cyrillic
    known_en = any(word.get("known") for word in en)
    known_ru = any(word.get("known") for word in ru)
    if known_en != known_ru:
        return cyrillic if known_ru else latin
    # A possible name breaks a tie between unknown words. It must not
    # suppress a retry when only one engine detected the label.
    if not known_en:
        name_en = any(word.get("name") for word in en)
        name_ru = any(word.get("name") for word in ru)
        if name_en != name_ru:
            return cyrillic if name_ru else latin
    return cyrillic if russian_line or _broken_latin(latin) else latin


def merge_readings(en, ru, image=None):
    # Match rows by geometry, not index: either engine can miss a whole line.
    rows = []
    for side, reading in enumerate((en, ru)):
        if not isinstance(reading, list):
            raise ValueError("Invalid OCR rows")
        for row in reading:
            if not isinstance(row, list) or not row:
                raise ValueError("Empty OCR row")
            top = min(word["y"] for word in row)
            bottom = max(word["y"] + word["h"] for word in row)
            rows.append((top, bottom, side, row))

    lines = []
    for row in _groups(rows):
        spans = [(word["x"], word["x"] + word["w"], side, word)
                 for side, words in row for word in words]
        pairs = []
        for group in _groups(spans):
            pair = ([], [])
            for side, word in group:
                pair[side].append(word)
            pairs.append(pair)
        russian_line = _russian_context(pairs)
        shared_latin = any(_text(a) == _text(b) and re.search("[A-Za-z]", _text(a)) for a, b in pairs)
        parts = []
        for a, b in pairs:
            text = _pick(a, b, russian_line, shared_latin)
            parts.append(verify_word(image, a, b, text) if image is not None else text)
        lines.append(" ".join(parts))
    return lines
