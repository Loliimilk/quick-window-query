import hashlib
from pathlib import Path
from tempfile import NamedTemporaryFile


MODEL_DIR = Path(__file__).resolve().parents[2] / "models" / "ocr"
BASE_URL = "https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv5"
# RapidAI ONNX exports, pinned to the hashes in RapidOCR's model manifest.
DETECTOR = ("det/ch_PP-OCRv5_det_mobile.onnx", "4d97c44a20d30a81aad087d6a396b08f786c4635742afc391f6621f5c6ae78ae")
RECOGNIZER = ("rec/eslav_PP-OCRv5_rec_mobile.onnx", "08705d6721849b1347d26187f15a5e362c431963a2a62bfff4feac578c489aab")


def ensure_model(remote, sha256):
    dest = MODEL_DIR / Path(remote).name
    if dest.is_file():
        with dest.open("rb") as model:
            if hashlib.file_digest(model, "sha256").hexdigest() == sha256:
                return dest

    import requests

    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    with requests.get(f"{BASE_URL}/{remote}", stream=True, timeout=(5, 15)) as response:
        response.raise_for_status()
        digest = hashlib.sha256()
        tmp = NamedTemporaryFile(dir=MODEL_DIR, suffix=".part", delete=False)
        path = Path(tmp.name)
        try:
            with tmp:
                for block in response.iter_content(256 * 1024):
                    if tmp.tell() + len(block) > 16 * 1024 * 1024:
                        raise ValueError(f"OCR model too large: {dest.name}")
                    tmp.write(block)
                    digest.update(block)
            if digest.hexdigest() != sha256:
                raise ValueError(f"OCR model checksum mismatch: {dest.name}")
            path.replace(dest)
        finally:
            path.unlink(missing_ok=True)
    return dest
