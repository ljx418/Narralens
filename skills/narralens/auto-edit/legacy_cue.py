"""Read only the historical city comparison package. Never generate or fetch audio."""
import hashlib
import json
from pathlib import Path

DIGESTS = {
    "receipt.json": "7dec5302427a12936117ed2144d0e329fe3331e25c72e952437da48be9f6d2f8",
    "brief.json": "dc3bba2e68f8526bc8401e7bf7cd64f708a92c97914e8eb165b375fa8383a36a",
    "city.wav": "e1f84373d84fb7b216298add1c406883bee82cf8961d367991e44a7ed6f31625",
}


def deliver():
    root = Path(__file__).resolve().parents[3] / "var/main-transfer/NL-029/legacy-city-cue"
    files = {}
    for name, expected in DIGESTS.items():
        data = (root / name).read_bytes()
        if hashlib.sha256(data).hexdigest() != expected:
            raise ValueError("invalid historical cue, retain original audio")
        files[name] = data
    return json.loads(files["receipt.json"]), files["city.wav"]
