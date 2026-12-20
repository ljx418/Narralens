"""Rebind one normalized local take in a NEW private candidate, never a Host job."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess


def verify(row, root):
    path = Path(row["path"]).resolve(strict=True)
    if not path.is_relative_to(root) or path.suffix.lower() != ".mp4":
        raise ValueError("outside local candidate")
    with path.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != row["sha256"]:
            raise ValueError("content changed")
    doc = json.loads(subprocess.check_output([
        "ffprobe", "-v", "error", "-show_streams", "-of", "json", str(path)
    ], timeout=30))
    v, a = doc["streams"]
    if (v["codec_type"], v["width"], v["height"], v["avg_frame_rate"],
            int(v["nb_frames"]), a["codec_type"], a["sample_rate"]) != (
            "video", 1920, 1080, "30/1", row["frames"], "audio", "48000"):
        raise ValueError("normalized media required")


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("base")
    p.add_argument("replacement")
    p.add_argument("slot", type=int, help="one-based")
    p.add_argument("output")
    args = p.parse_args()
    root = Path("var/main-transfer/NL-019").resolve(strict=True)
    base, spare, out = (Path(name).resolve() for name in
                        (args.base, args.replacement, args.output))
    if not all(x.is_relative_to(root) for x in (base, spare, out)):
        p.error("outside NL-019")
    original = json.loads(base.read_text())
    clips = original["clips"]
    if not 1 <= args.slot <= len(clips):
        p.error("invalid slot")
    replacement = json.loads(spare.read_text())
    old = clips[args.slot - 1]
    if (replacement["frames"] != old["frames"] or
            replacement["output_frame"] != old["output_frame"] or
            replacement["sha256"] in {c["sha256"] for c in clips}):
        p.error("expected a new take with identical timeline boundaries")
    verify(replacement, root)
    for clip in clips:
        verify(clip, root)
    clips[args.slot - 1] = replacement
    out.mkdir()
    (out / "manifest.json").write_text(json.dumps(original, ensure_ascii=False, indent=2))
    print(f"replaced {args.slot}, verified {len(clips)-1} unchanged clips")


if __name__ == "__main__":
    main()
