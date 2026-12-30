from io import BytesIO
from math import ceil

from PIL import Image, ImageChops

if __package__:
    from .paddle_labels import decode, refine_label, text_and_score
    from .paddle_models import DETECTOR, RECOGNIZER, ensure_model
else:
    from paddle_labels import decode, refine_label, text_and_score
    from paddle_models import DETECTOR, RECOGNIZER, ensure_model


MAX_REGIONS = 32
MAX_LINE_WIDTH = 4096


def label_boxes(image):
    """Find lines on horizontally uniform panels, including vertical gradients."""
    import numpy as np

    # Estimate each scanline separately. The opposite edge must still match.
    background = image.crop((0, 0, 1, image.height)).resize(image.size, Image.Resampling.NEAREST)
    diff = ImageChops.difference(image, background)
    ink = np.asarray(diff.convert("L")) >= 16
    if not ink.any():
        # A saturated blue label can have almost the same luma as its panel.
        return [] if not diff.getbbox() else None
    if ink[0].any() or ink[-1].any() or ink[:, 0].any() or ink[:, -1].any():
        return None

    rows = np.flatnonzero(ink.any(axis=1))
    boxes = []
    for band in np.split(rows, np.flatnonzero(np.diff(rows) > 1) + 1):
        top, bottom = int(band[0]), int(band[-1]) + 1
        columns = np.flatnonzero(ink[top:bottom].any(axis=0))
        left, right = int(columns[0]), int(columns[-1]) + 1
        height = bottom - top
        # Detached marks, solid panels and distant columns need spatial context.
        if (
            height < 5
            or ink[top:bottom, left:right].mean() > 0.8
            or ink[top, left:right].mean() > 0.8
            or np.any(np.diff(columns) > 2 * height)
            or len(boxes) >= MAX_REGIONS
        ):
            return None
        boxes.append((max(0, left - 2), max(0, top - 2),
                      min(image.width, right + 2), min(image.height, bottom + 2)))
    return boxes


class PaddleReader:
    """PP-OCRv5 mobile detector and bilingual recognizer, using CPU ONNX exports."""

    def __init__(self):
        import cv2
        import onnxruntime as ort

        cv2.setNumThreads(1)
        options = ort.SessionOptions()
        options.intra_op_num_threads = 4
        options.inter_op_num_threads = 1
        options.add_session_config_entry("session.intra_op.allow_spinning", "0")

        def session(model):
            path = ensure_model(*model)
            return ort.InferenceSession(str(path), options, providers=["CPUExecutionProvider"])

        self.detector = session(DETECTOR)
        self.recognizer = session(RECOGNIZER)
        letters = self.recognizer.get_modelmeta().custom_metadata_map["character"]
        self.alphabet = ["", *letters.rstrip("\n").split("\n"), " "]
        if len(self.alphabet) != self.recognizer.get_outputs()[0].shape[-1]:
            raise ValueError("Invalid PP-OCRv5 recognition alphabet")

    def detect(self, pixels):
        import cv2
        import numpy as np

        h, w = pixels.shape[:2]
        scale = min(2, 1280 / max(w, h), (700_000 / (w * h)) ** 0.5)
        size = tuple(max(32, round(n * scale / 32) * 32) for n in (w, h))
        resized = cv2.resize(pixels, size).astype(np.float32) / 127.5 - 1
        tensor = resized.transpose(2, 0, 1)[None]
        heat = self.detector.run(None, {self.detector.get_inputs()[0].name: tensor})[0][0, 0]
        mask = (heat > 0.3).astype(np.uint8)
        contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        boxes = []
        sx, sy = w / heat.shape[1], h / heat.shape[0]
        for contour in contours:
            x, y, width, height = cv2.boundingRect(contour)
            if min(width, height) < 3 or heat[y:y + height, x:x + width].mean() < 0.5:
                continue
            # The detector marks the inner text area. Restore the edges of horizontal glyphs.
            pad = 0.8 * width * height / (width + height)
            boxes.append((max(0, int((x - pad) * sx)), max(0, int((y - pad) * sy)),
                          min(w, ceil((x + width + pad) * sx)), min(h, ceil((y + height + pad) * sy))))
        return sorted(boxes, key=lambda box: (box[1], box[0]))[:MAX_REGIONS]

    def recognize(self, crop):
        import cv2
        import numpy as np

        height, width = crop.shape[:2]
        # Match the PP-OCRv5 dynamic canvas. Only a padded crop rounds up.
        scaled = 48 * width / height
        canvas = min(MAX_LINE_WIDTH, max(320, int(scaled)))
        width = min(canvas, ceil(scaled))
        pixels = cv2.resize(crop, (width, 48)).astype(np.float32)
        tensor = np.zeros((1, 3, 48, canvas), dtype=np.float32)
        tensor[0, :, :, :width] = pixels.transpose(2, 0, 1) / 127.5 - 1
        probs = self.recognizer.run(None, {self.recognizer.get_inputs()[0].name: tensor})[0][0]
        return decode(probs, self.alphabet, crop.shape[1] * canvas / (width * len(probs)))

    def read_boxes(self, pixels, boxes, *, flat=False):
        results = []
        for left, top, right, bottom in boxes:
            crop = pixels[top:bottom, left:right]
            glyphs = self.recognize(crop)
            text, score = refine_label(crop, glyphs, self.recognize) if flat else text_and_score(glyphs)
            if text and score >= 0.5:
                results.append(([(left, top), (right, bottom)], text, score))
        return results

    def read(self, packet):
        import numpy as np

        with Image.open(BytesIO(packet)) as source:
            source.thumbnail((2048, 2048), Image.Resampling.LANCZOS)
            image = source.convert("RGB")
        boxes = label_boxes(image)
        if boxes == []:
            return []
        pixels = np.asarray(image)[:, :, ::-1]
        if boxes is not None:
            lines = self.read_boxes(pixels, boxes, flat=True)
            if lines:
                return lines
        return self.read_boxes(pixels, self.detect(pixels))
