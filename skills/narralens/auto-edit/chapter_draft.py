"""Build a source-only narration draft against an existing candidate, never its timeline."""
import argparse
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
TRANSFER = ROOT / "var/main-transfer"
EXAMPLE = ROOT / "docs/execution/v1-creative-quality/voice-intent-example.json"


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def prepare(manifest, outline):
    clips = manifest["clips"]
    if not clips or not outline["sections"]:
        raise ValueError("missing coverage")
    draft = read(EXAMPLE)
    draft.update(script_version=outline["version"], utterances=[])
    sections = set()
    previous = 0
    for section in outline["sections"]:
        sid = section["id"]
        end = section["last_slot"]
        if (not sid or sid in sections or type(end) is not int or not previous < end <= len(clips)
                or not section["question"].strip() or not section["purpose"].strip()):
            raise ValueError("chapter boundary or purpose")
        sections.add(sid)
        last = previous
        for line in section["lines"]:
            slot = line["shot_slot"]
            if type(slot) is not int or not last < slot <= end:
                raise ValueError("non-monotonic or overlapping cue")
            clip = clips[slot - 1]
            if clip.get("caption") or bool(clip.get("photo")) != line["photo"]:
                raise ValueError("recheck cue after picture edit")
            if not line["spoken_text"].strip() or not line["emphasis"] or line["emphasis"] not in line["spoken_text"]:
                raise ValueError("invalid delivery")
            draft["utterances"].append(dict(
                section_id=sid, utterance_id=f"{sid}-{slot}", shot_slot=slot,
                spoken_text=line["spoken_text"], picture_task=line["picture_task"],
                delivery_intent=dict(tone=line["tone"], pace=line["pace"], emphasis=[line["emphasis"]],
                                     pause_notes=line["pause"], pronunciation_notes=[]),
                estimated_duration_seconds=None, actual_duration_seconds=None, audio_asset_id=None))
            last = slot
        previous = end
    if previous != len(clips):
        raise ValueError("unassigned shots")
    return draft


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("outline", type=Path)
    parser.add_argument("folder")
    args = parser.parse_args()
    outline = read(args.outline)
    film = outline["film"]
    if film not in ("travel-full", "food-table") or not args.folder.isascii() or not args.folder.replace("-", "").isalnum():
        raise ValueError("local candidates only")
    source = TRANSFER / "NL-022/studio" / film / "manifest.json"
    raw = source.read_bytes()
    if hashlib.sha256(raw).hexdigest() != outline["manifest_sha256"]:
        raise ValueError("picture changed")
    draft = prepare(json.loads(raw), outline)
    out = TRANSFER / "NL-023" / args.folder
    out.mkdir(parents=True, exist_ok=False)
    for name, obj in [("outline", outline), ("voice-intent", draft)]:
        (out / (name+".json")).write_text(json.dumps(obj,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")


if __name__ == "__main__":
    main()
