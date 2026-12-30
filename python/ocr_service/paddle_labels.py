import re
from dataclasses import dataclass


MIXED_WORD = re.compile(r"[A-Za-z][А-Яа-яЁё]|[А-Яа-яЁё][A-Za-z]")


@dataclass(frozen=True)
class Glyph:
    char: str
    confidence: float
    center: int
    runner_up: str
    runner_score: float
    third: str


def decode(probabilities, alphabet, pixels_per_step):
    """Keep the original CTC positions. Padding on the right is not part of the image."""
    import numpy as np

    labels = probabilities.argmax(axis=1)
    indices = np.flatnonzero((labels != 0) & np.r_[True, labels[1:] != labels[:-1]])
    ranked = np.argsort(-probabilities[indices], axis=1, kind="stable")[:, :3]
    glyphs = [
        Glyph(alphabet[a], float(probabilities[t, a]), round((t + 0.5) * pixels_per_step),
              alphabet[b], float(probabilities[t, b]), alphabet[c])
        for t, (a, b, c) in zip(indices, ranked)
    ]
    while glyphs and glyphs[-1].char.isspace():
        glyphs.pop()
    start = next((i for i, g in enumerate(glyphs) if not g.char.isspace()), len(glyphs))
    return glyphs[start:]


def text_and_score(glyphs):
    if not glyphs:
        return "", 0.0
    return "".join(g.char for g in glyphs), sum(g.confidence for g in glyphs) / len(glyphs)


def foreground(crop):
    import cv2
    import numpy as np

    gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
    diff = cv2.absdiff(gray, int(np.median(gray[0])))
    return cv2.normalize(diff, None, 0, 255, cv2.NORM_MINMAX)


def isolated_symbol(crop, center):
    """Find both spaces around the CTC position, keeping the original line height."""
    import numpy as np

    ink = foreground(crop).max(axis=0) > 25
    if not 0 <= center < len(ink) or not ink[center]:
        return None
    spaces = np.flatnonzero(~ink)
    left, right = spaces[spaces < center], spaces[spaces > center]
    if not len(left) or not len(right) or right[0] - left[-1] > crop.shape[0]:
        return None
    return crop[:, left[-1]:right[0] + 1]


def digit_candidate(glyphs):
    for i, g in enumerate(glyphs):
        if not (g.char.isalpha() and g.runner_up.isdecimal() and g.runner_score >= 0.1):
            continue
        left = i == 0 or glyphs[i - 1].char.isspace()
        right = i == len(glyphs) - 1 or glyphs[i + 1].char.isspace()
        if left and right and len(glyphs) > 1:
            return i
    return None


def retry_image(crop, glyphs, text):
    mixed = MIXED_WORD.search(text)
    competing_scripts = text.isalpha() and not mixed and any(
        g.runner_score >= 0.1 and MIXED_WORD.fullmatch(g.char + g.runner_up) for g in glyphs
    )
    # At small sizes antialiasing can bridge two letters, even at high confidence.
    tiny = crop.shape[0] <= 16 and any(
        g.char.isalpha() and g.runner_up.isalpha() and g.runner_score >= 0.01 for g in glyphs
    )
    if not (mixed or competing_scripts or tiny):
        return None

    import cv2
    import numpy as np

    ink = foreground(crop)
    if competing_scripts:
        # A tight binary silhouette can disambiguate look-alike italic letters.
        x, y, w, h = cv2.boundingRect((ink >= 16).astype(np.uint8))
        if not w or not h:
            return None
        _, ink = cv2.threshold(ink[y:y + h, x:x + w], 0, 255, cv2.THRESH_BINARY | cv2.THRESH_TRIANGLE)
    else:
        # Suppress the faint bridges and outlines without binarising the strokes.
        curve = np.uint8((np.arange(256) / 255.0) ** 3 * 255)
        ink = cv2.LUT(ink, curve)
    return cv2.cvtColor(ink, cv2.COLOR_GRAY2BGR)


def refine_label(crop, glyphs, recognize):
    """Spend at most one extra inference on ambiguous flat-panel labels."""
    text, score = text_and_score(glyphs)
    i = digit_candidate(glyphs)
    if i is not None:
        g = glyphs[i]
        symbol = isolated_symbol(crop, g.center)
        if symbol is not None:
            check = recognize(symbol)
            if len(check) == 1 and check[0].char == g.runner_up and check[0].confidence > g.confidence:
                return text_and_score([*glyphs[:i], check[0], *glyphs[i + 1:]])
        return text, score

    image = retry_image(crop, glyphs, text)
    if image is None:
        return text, score
    retry = recognize(image)
    other, confidence = text_and_score(retry)
    if other == text:
        return text, max(score, confidence)
    if not other or MIXED_WORD.search(other):
        return text, score
    if len(retry) == len(glyphs):
        # Every changed letter must have been plausible on the original image.
        changes = [(a, b) for a, b in zip(glyphs, retry) if a.char != b.char]
        supported = all(a.char.isalpha() and b.char.isalpha() and b.char in (a.runner_up, a.third)
                        for a, b in changes)
        if supported and min(b.confidence for _, b in changes) > min(a.confidence for a, _ in changes):
            return other, confidence
    elif len(other) == len(text) + 1 and confidence > score:
        # Only allow a joined glyph to split if the rest of the line is unchanged.
        i = next((i for i, (a, b) in enumerate(zip(text, other)) if a != b), len(text))
        if (i < len(text) and text[i].isalpha() and other[i:i + 2].isalpha()
                and other[i] in (glyphs[i].runner_up, glyphs[i].third)
                and text[i + 1:] == other[i + 2:]):
            return other, confidence
    return text, score
