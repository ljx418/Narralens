#!/usr/bin/env python3
"""NL-012 V2 native-shot background bridge.

An isolated cache front end for the NL-005 background pipeline. It reuses
docs/execution/nl-005-full-film-continuation/prepare-background-assets.py as the
single implementation of the ffmpeg work (same filters, same frame count +1,
same digest-keyed receipts, same serial execution) and only redirects where the
plan comes from and where every artefact is written.

Nothing is written outside the dedicated cache directory
~/.cache/narralens-nl012-v2-shots. The NL-005 baseline cache, the baseline
receipts and the repository tree are never touched.

Usage:
    python3 docs/execution/nl-012-long-film-performance/prepare-v2-shots.py \
        --plan <plan.json> --cache ~/.cache/narralens-nl012-v2-shots [--chapter c01]
    ... --dry-run        # validate the plan and every source path, run no media
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REUSE_SCRIPT = HERE.parent / "nl-005-full-film-continuation" / "prepare-background-assets.py"
ALLOWED_CACHE = Path.home() / ".cache" / "narralens-nl012-v2-shots"
EXPECTED_TOTAL_FRAMES = 39095
EXPECTED_RECORDS = 126
PROBLEM_SAMPLE = 20


def load_reuse():
    """Import the NL-005 pipeline as a module, without leaving a .pyc behind."""
    sys.dont_write_bytecode = True
    spec = importlib.util.spec_from_file_location("nl005_prepare_background_assets", REUSE_SCRIPT)
    if spec is None or spec.loader is None:
        raise SystemExit(f"cannot load reuse script: {REUSE_SCRIPT}")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    import inspect
    params = inspect.signature(module.main).parameters
    missing = [p for p in ("plan_path", "cache", "select", "receipt_path") if p not in params]
    if missing:
        raise SystemExit(
            f"{REUSE_SCRIPT} does not accept {missing}; the reuse script carries optional "
            "plan_path/cache/select/receipt_path parameters (defaults unchanged)")
    return module


def resolve_cache(raw: str) -> Path:
    """Only the dedicated NL-012 cache directory is allowed."""
    cache = Path(raw).expanduser()
    try:
        resolved = cache.resolve()
    except OSError:
        resolved = cache
    allowed = ALLOWED_CACHE.resolve()
    if resolved != allowed:
        raise SystemExit(f"refusing cache {resolved}: only {allowed} is allowed")
    return allowed


def hex64(value) -> bool:
    return isinstance(value, str) and len(value) == 64 and all(c in "0123456789abcdef" for c in value)


def validate_plan(plan: dict, plan_path: Path) -> dict:
    """Structural gate. Returns a report; raises SystemExit on a hard failure."""
    problems = []
    paragraphs = plan.get("paragraphs")
    chapters = plan.get("chapters")
    if not isinstance(paragraphs, list) or not paragraphs:
        raise SystemExit("plan has no paragraphs")
    if not isinstance(chapters, list) or not chapters:
        raise SystemExit("plan has no chapters")

    total = plan.get("total_frames")
    if total != EXPECTED_TOTAL_FRAMES:
        problems.append(f"total_frames is {total}, expected {EXPECTED_TOTAL_FRAMES}")

    if len(paragraphs) != EXPECTED_RECORDS:
        problems.append("unexpected shot count")
    if [c.get("chapter_id") for c in chapters] != [f"c0{i}" for i in range(1,7)]:
        problems.append("unexpected chapter sequence")
    seen = set()
    frames = 0
    chapters_seen = {}
    for index, para in enumerate(paragraphs):
        pid = para.get("paragraph_id")
        if not isinstance(pid, str) or not pid.startswith("shot-") or Path(pid).name != pid:
            problems.append(f"record {index} has no paragraph_id")
            continue
        if pid in seen:
            problems.append(f"duplicate paragraph_id {pid}")
        seen.add(pid)
        slices = para.get("background_slices")
        if not isinstance(slices, list) or not slices:
            problems.append(f"{pid} has no background_slices")
            continue
        duration = para.get("duration_frames")
        if not isinstance(duration, int) or duration <= 0:
            problems.append(f"{pid} has no positive duration_frames")
            continue
        covered = sum(int(s.get("duration_frames", 0)) for s in slices)
        if covered != duration:
            problems.append(f"{pid} slices cover {covered} of {duration} frames")
        frames += duration
        chapters_seen.setdefault(para.get("chapter_id"), [0, 0])
        chapters_seen[para["chapter_id"]][0] += 1
        chapters_seen[para["chapter_id"]][1] += duration
        for cut in slices:
            path = cut.get("source_path")
            if not isinstance(path, str) or not path:
                problems.append(f"{pid} slice has no source_path")
                continue
            if not os.path.isabs(path):
                problems.append(f"{pid} slice source_path is not absolute: {path}")
            elif not Path(path).exists():
                problems.append(f"{pid} slice source_path missing: {path}")
            if not hex64(cut.get("source_sha256")):
                problems.append(f"{pid} slice has no sha256")
            crop = cut.get("crop")
            if crop is not None and (not isinstance(crop, list) or len(crop) != 4):
                problems.append(f"{pid} slice crop is not [x,y,w,h]: {crop}")
            if not isinstance(cut.get("source_offset_seconds"), (int, float)):
                problems.append(f"{pid} slice has no source_offset_seconds")
            if not cut.get("source_key"):
                problems.append(f"{pid} slice has no source_key")

    if frames != total:
        problems.append(f"paragraph frames {frames} != total_frames {total}")

    audio = []
    for chapter in chapters:
        apath = chapter.get("audio_path")
        if not isinstance(apath, str) or not apath:
            problems.append(f"chapter {chapter.get('chapter_id')} has no audio_path")
            continue
        if not os.path.isabs(apath):
            problems.append(f"chapter {chapter.get('chapter_id')} audio_path is not absolute: {apath}")
        elif not Path(apath).exists():
            problems.append(f"chapter {chapter.get('chapter_id')} audio_path missing: {apath}")
        if not hex64(chapter.get("audio_sha256")):
            problems.append(f"chapter {chapter.get('chapter_id')} has no audio_sha256")
        audio.append(apath)

    return {
        "plan": str(plan_path),
        "records": len(paragraphs),
        "records_expected": EXPECTED_RECORDS,
        "records_as_expected": len(paragraphs) == EXPECTED_RECORDS,
        "total_frames": total,
        "paragraph_frames": frames,
        "chapters": {k: {"shots": v[0], "frames": v[1]} for k, v in sorted(chapters_seen.items())},
        "audio_paths": audio,
        "problems_total": len(problems),
        "problems": problems[:PROBLEM_SAMPLE],
        "problems_truncated": len(problems) > PROBLEM_SAMPLE,
        "passes": not problems,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--plan", required=True, type=Path, help="plan json, same shape as fullfilm-source-map.json")
    parser.add_argument("--cache", required=True, help="must be ~/.cache/narralens-nl012-v2-shots")
    parser.add_argument("--chapter", default=None, help="only this chapter id, e.g. c01")
    parser.add_argument("--dry-run", action="store_true",
                        help="validate the plan and every source path; run no media and write nothing")
    args = parser.parse_args()

    plan_path = args.plan.expanduser()
    if not plan_path.is_absolute():
        plan_path = (Path.cwd() / plan_path).resolve()
    if not plan_path.is_file():
        raise SystemExit(f"plan not found: {plan_path}")
    cache = resolve_cache(args.cache)

    plan = json.loads(plan_path.read_text(encoding="utf-8"))
    report = validate_plan(plan, plan_path)

    selected = [p for p in plan["paragraphs"]
                if not args.chapter or p.get("chapter_id") == args.chapter]
    if args.chapter and not selected:
        raise SystemExit(f"no records for chapter {args.chapter}")

    receipts = cache / "receipts"
    summary = receipts / f"background-preparation-{args.chapter or 'all'}.json"

    if args.dry_run:
        print(json.dumps({
            "mode": "dry-run",
            "validation": report,
            "selected_records": len(selected),
            "selected_frames": sum(p["duration_frames"] for p in selected),
            "would_write": {
                "backgrounds": str(cache / "backgrounds"),
                "per_shot_work": str(cache / "prepare"),
                "receipt_summary": str(summary),
                "audio_master": str(cache / "full-narration.wav") if not args.chapter else None,
            },
            "media_executed": False,
            "cache_written": False,
        }, ensure_ascii=False, indent=1))
        return 0 if report["passes"] else 1

    if not report["passes"]:
        print(json.dumps({"mode": "refused", "validation": report}, ensure_ascii=False, indent=1))
        return 1

    receipts.mkdir(parents=True, exist_ok=True)
    reuse = load_reuse()
    reuse.main(plan_path=str(plan_path), cache=str(cache), select=args.chapter,
               receipt_path=str(summary))
    print(json.dumps({
        "mode": "prepared",
        "plan": str(plan_path),
        "cache": str(cache),
        "chapter": args.chapter,
        "records": len(selected),
        "receipts": str(summary),
    }, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
