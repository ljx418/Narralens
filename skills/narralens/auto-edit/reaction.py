"""Decode a local reaction export into private, non-executable review notes."""
import argparse
import base64
import hashlib
import json
import math
import os
from pathlib import Path
import subprocess
import tempfile


MODEL_FILES = {
    "llama-funasr-sensevoice": "c41a53b0156f5c6c01a4390aee601831890d2fffe272d34499e1589e64c30edd",
    "sensevoice-small-q8.gguf": "4ae45c94422de949b387e2e0fb10d7e14e4c42c69db30c3444ecc7d4b844b7c5",
    "fsmn-vad.gguf": "1270f2559c495f4e7b6e739541151027d360761a3fda43fc147034f5719f5479",
}


def recording(uri):
    head, raw = uri.split(",", 1)
    formats = {"audio/webm": "matroska", "audio/ogg": "ogg", "audio/mp4": "mov"}
    if not head.startswith("data:") or not head.endswith(";base64"):
        raise ValueError("unexpected encoding")
    formats.update({"audio/wav":"wav", "audio/x-wav":"wav", "audio/mpeg":"mp3",
                    "audio/x-m4a":"mov", "video/mp4":"mov", "video/quicktime":"mov",
                    "video/webm":"matroska", "video/ogg":"ogg"})
    fmt = formats[head[5:-7].split(";")[0]]
    return fmt, base64.b64decode(raw, validate=True)


def transcribe(uri):
    fmt, data = recording(uri)
    home = Path(os.environ.get("NARRALENS_SENSEVOICE_DIR",
                               Path.home()/".local/share/videoWorkLine/models/sensevoice-q8-v1"))
    binary = home / "llama-funasr-sensevoice"
    for name, expected in MODEL_FILES.items():
        path = home / name
        if not path.is_file() or path.is_symlink():
            raise ValueError("local ASR unavailable")
        with path.open("rb") as handle:
            digest = hashlib.sha256()
            for part in iter(lambda: handle.read(1048576), b""):
                digest.update(part)
        if digest.hexdigest() != expected:
            raise ValueError("unexpected local ASR version")
    with tempfile.TemporaryDirectory() as td:
        wav = Path(td) / "comment.wav"
        source = Path(td) / "input"
        source.write_bytes(data)
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-protocol_whitelist", "file",
                        "-f", fmt, "-i", source, "-vn", "-ac", "1",
                        "-ar", "16000", wav],
                       check=True, timeout=300, stderr=subprocess.DEVNULL)
        output = subprocess.check_output([binary, "-m", home / "sensevoice-small-q8.gguf",
                                          "-a", wav, "--vad", home / "fsmn-vad.gguf",
                                          "--backend", "cpu", "--srt"],
                                         timeout=1200, stderr=subprocess.DEVNULL)
    return output.decode("utf-8").strip()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package", type=Path)
    parser.add_argument("--asr", action="store_true", help="Use offline SenseVoice CPU only")
    args = parser.parse_args()
    raw = args.package.read_bytes()
    doc = json.loads(raw)
    if doc["format"] != "narralens.reaction@1" or type(doc["round"]) is not int or doc["round"] < 1:
        parser.error("invalid package")
    notes = []
    for i, row in enumerate(doc["notes"], 1):
        entry = {k: row[k] for k in ("round", "media", "scope", "from", "to", "reply", "kind", "text")}
        start, end, reply = row["from"], row["to"], row["reply"]
        if (type(row["round"]) is not int or not 1 <= row["round"] <= doc["round"]
                or (reply is not None and (type(reply) is not int or not 1 <= reply < i))
                or row["scope"] not in ("全片方向", "整条素材", "时间定位")
                or (row["scope"] == "全片方向") != (row["media"] is None)
                or (row["scope"] == "时间定位") != (start is not None)
                or any(type(x) not in (float, int) or not math.isfinite(x) or x < 0
                       for x in (start, end) if x is not None)
                or (end is not None and (start is None or end <= start))):
            parser.error(f"invalid anchor #{i}")
        entry.update(id=i, audio_status="none")
        if row.get("revoked") or row.get("removed"):
            notes.append(dict(id=i, audio_status="withdrawn"))
            continue
        for key in ("trace", "anchors", "uses", "decision"):
            if key in row:
                entry[key] = row[key]
        if row.get("screen"):
            entry["audio_status"] = "pending"
        if row["voice"]:
            entry["audio_status"] = "pending"
            if args.asr:
                try:
                    text = transcribe(row["voice"])
                    if text:
                        entry.update(audio_status="unverified", local_srt=text)
                except (OSError, ValueError, KeyError, subprocess.SubprocessError):
                    entry["audio_status"] = "error"
        notes.append(entry)
    digest = hashlib.sha256(raw).hexdigest()
    output = Path("var/main-transfer/NL-020/reactions") / digest
    output.mkdir(parents=True, exist_ok=True)
    report = dict(session=doc["session"], round=doc["round"], package_sha256=digest, notes=notes)
    target = output / ("asr.json" if args.asr else "notes.json")
    with tempfile.NamedTemporaryFile(mode="w", dir=output, delete=False, encoding="utf-8") as handle:
        json.dump(report, handle, ensure_ascii=False, indent=2)
    Path(handle.name).replace(target)
    print(target, len(notes), "notes,", sum(n["audio_status"] in ("error", "pending") for n in notes),
          "unresolved audio")


if __name__ == "__main__":
    main()
