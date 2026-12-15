#!/usr/bin/env python3
"""NL-012 V2 local import candidate declaration builder.

Reads the prepared local derivatives in ~/.cache/narralens-nl012-v2-shots (126
video receipts plus the narration track) and cross-checks every digest, duration,
source and per-shot credit against V2_PORT_REPLACEMENTS.json and
V2_IMPORT_PREFLIGHT.json. It prints 127 offline candidate declarations on stdout.
Host identities are unavailable until registration.

This script registers nothing and signs nothing. Every identifier is a
candidate identifier, no commercial right is claimed, no request is sent, no
media is copied, and no Host is started. It reads files only.

Usage:
    python3 docs/execution/nl-012-long-film-performance/prepare-local-import.py
    python3 docs/execution/nl-012-long-film-performance/prepare-local-import.py \
        --self-test      # run the positive and negative cases offline
"""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
DEFAULT_CACHE = Path.home() / ".cache" / "narralens-nl012-v2-shots"
DEFAULT_PREFLIGHT = HERE / "V2_IMPORT_PREFLIGHT.json"
DEFAULT_REPLACEMENTS = HERE / "V2_PORT_REPLACEMENTS.json"
DEFAULT_PROVENANCE = HERE / "V2_WINDOW_PROVENANCE.json"

EXPECTED_VIDEOS = 126
EXPECTED_RECORDS = 127
FILM_FRAMES = 39095
FILM_FPS = 30
USDA_PAGE_INDICES = (7, 14)
# The Leichtern file carries two licence readings; neither is signed here.
RHINE_VERSIONS = [
    {"license": "3.0", "where": "片尾、署名栏"},
    {"license": "4.0", "where": "许可区作者声明"},
]


def load(path: Path):
    with path.open("r", encoding="utf-8") as stream:
        return json.load(stream)


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def canonical(value) -> str:
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":"))


# ---------------------------------------------------------------- source pages
def build_pages(provenance: dict) -> dict:
    """Page index -> the preserved page facts of every source in the film."""
    pages = {}
    for index, page in enumerate(provenance.get("pages", [])):
        pages[str(index)] = {
            "page_index": index,
            "page": page.get("page"),
            "permalink": page.get("permalink"),
            "revision": page.get("revision"),
            "credit": page.get("credit"),
            "mark": page.get("mark"),
            "license_links": page.get("license_links") or [],
            "pending_review_notice": bool(page.get("pending_review_notice")),
            "bot_only_notice": bool(page.get("bot_only_notice")),
        }
    return pages


def build_replacement_sources(replacements: dict) -> dict:
    out = {}
    for key, source in replacements.get("sources", {}).items():
        out[key] = {
            "source_key": key,
            "page": source.get("page"),
            "permalink": source.get("permalink"),
            "revision": source.get("revision"),
            "html_sha256": source.get("html_sha256"),
            "url": source.get("url"),
            "credit": source.get("credit"),
            "mark": source.get("license") or source.get("mark"),
            "license_links": source.get("license_links") or [],
            "modification": source.get("modification") or source.get("usage") or source.get("note"),
            "pending_review_notice": bool(source.get("pending_review_notice")),
            "bot_only_notice": bool(source.get("bot_only_notice")),
        }
    return out


def usda_mapping(pages, preflight):
    """Join by both Commons revision and the recorded original URL."""
    source_pages = load(HERE / "V2_SOURCE_PAGES.json")["pages"]
    mapping = {}
    for index in USDA_PAGE_INDICES:
        row = source_pages[index]
        page = pages[str(index)]
        original = row["original"]
        if (row["permalink"] == page["permalink"] and row["page"] == page["page"]
                and original in preflight["usda"] and original["url"] in row["upstream_links"]):
            mapping[str(index)] = {"page_index": index, "commons_page": page["page"],
                                   "commons_permalink": page["permalink"], "flickr_original": original}
    return mapping


def source_facts(key, pages, replacement_sources, credits):
    facts = dict((pages if key.isdigit() else replacement_sources).get(key, {}))
    facts["source_key"] = "page-" + key if key.isdigit() else key
    facts["credit_line"] = credits.get(key, "")
    return facts


# ---------------------------------------------------------------- candidate build
def build_candidates(cache: Path, preflight: dict, replacements: dict, provenance: dict) -> tuple:
    pages = build_pages(provenance)
    replacement_sources = build_replacement_sources(replacements)
    credits = preflight.get("credits", {})
    usda = usda_mapping(pages, preflight)
    proof = replacements.get("proof", {})
    keys_by_shot = proof.get("source_keys_by_shot", {})
    verified = {row[0]: row for row in proof.get("videos", [])}
    pending_usda = set(proof.get("pending_usda", []))
    rhine = set(preflight.get("rhine", []))

    backgrounds = cache / "backgrounds"
    receipts = sorted(backgrounds.glob("*.json"))
    problems = []

    candidates = []
    for receipt_path in receipts:
        receipt = load(receipt_path)
        shot = receipt.get("paragraph_id")
        media_path = Path(receipt.get("path", ""))
        if not media_path.is_file():
            problems.append({"code": "MEDIA_MISSING", "shot": shot, "path": str(media_path)})
            continue
        on_disk = sha256_file(media_path)
        if on_disk != receipt.get("sha256"):
            problems.append({"code": "DIGEST_MISMATCH", "shot": shot,
                             "receipt": receipt.get("sha256"), "on_disk": on_disk})
        if receipt_path.with_suffix(".mp4") != media_path:
            problems.append({"code": "RECEIPT_PATH_MISMATCH", "shot": shot})
        row = verified.get(shot)
        if row is None:
            problems.append({"code": "NOT_IN_PREFLIGHT", "shot": shot})
        elif (row[1], row[2], row[3]) != (receipt.get("sha256"), receipt.get("bytes"),
                                          receipt.get("frame_count")):
            problems.append({"code": "PREFLIGHT_ROW_MISMATCH", "shot": shot,
                             "preflight": list(row[1:]), "receipt": [receipt.get("sha256"),
                                                                    receipt.get("bytes"),
                                                                    receipt.get("frame_count")]})
        probe = receipt.get("probe", {})
        if probe.get("r_frame_rate") != "30/1":
            problems.append({"code": "FRAME_RATE", "shot": shot, "rate": probe.get("r_frame_rate")})
        if receipt.get("frame_count") != receipt.get("shot_frames", 0) + 1:
            problems.append({"code": "TAIL_FRAME", "shot": shot})

        keys = keys_by_shot.get(shot) or []
        if not keys:
            problems.append({"code": "NO_SOURCE_ATTRIBUTION", "shot": shot})
        sources = []
        for key in keys:
            facts = source_facts(key, pages, replacement_sources, credits)
            if not facts.get("credit_line"):
                problems.append({"code": "NO_CREDIT", "shot": shot, "source_key": key})
            if not facts.get("page"):
                problems.append({"code": "SOURCE_PAGE_MISSING", "shot": shot, "source_key": key})
            if str(facts.get("page_index")) in usda:
                facts["usda_original"] = usda[str(facts["page_index"])]
            if key == "Leichtern":
                facts["license_versions"] = RHINE_VERSIONS
                facts["license_note"] = preflight.get("rhine_note")
            sources.append(facts)

        credit_text = " | ".join(dict.fromkeys(s.get("credit_line") or "" for s in sources if s.get("credit_line")))
        if not credit_text:
            problems.append({"code": "NO_CREDIT", "shot": shot})
        if shot in pending_usda:
            if not any(s.get("usda_original") for s in sources):
                problems.append({"code": "USDA_ORIGINAL_NOT_MAPPED", "shot": shot})

        declaration = {
            "asset_id": "cand-" + receipt.get("sha256", "")[:16],
            "sha256": receipt.get("sha256"),
            "bytes": receipt.get("bytes"),
            "registration_digest": hashlib.sha256(canonical({
                "shot": shot, "sha256": receipt.get("sha256"), "bytes": receipt.get("bytes"),
                "frames": receipt.get("frame_count"),
            }).encode()).hexdigest(),
            "media": {
                "kind": "video",
                "media_type": "video/mp4",
                "extension": "mp4",
                "duration_frames": receipt.get("frame_count"),
                "duration_ms": (receipt["frame_count"] * 1000 + FILM_FPS - 1) // FILM_FPS,
                "width": probe.get("width"),
                "height": probe.get("height"),
                "sample_rate": None,
                "channels": None,
                "codec": "h264",
            },
            "rights_ref": {
                "id": "cand-rights-" + receipt.get("sha256", "")[:16],
                "version": 1,
                "sha256": hashlib.sha256(canonical({
                    "shot": shot, "credits": credit_text,
                    "sources": [s.get("page") for s in sources],
                }).encode()).hexdigest(),
            },
            "source_label": credit_text or "no credit recorded",
            "license": {
                "status": "restricted" if (shot in pending_usda or shot in rhine
                                           or any(s.get("pending_review_notice") for s in sources)) else "unknown",
                "label": credit_text or "no credit recorded",
                "commercial_use": False,
            },
            "recording_origin": None,
            "candidate": True,
            "registered": False,
            "adopted": False,
            "shot_id": shot,
            "absolute_path": str(media_path),
            "input_digest": receipt.get("input_digest"),
            "frame_count": receipt.get("frame_count"),
            "shot_frames": receipt.get("shot_frames"),
            "source_keys": list(receipt.get("source_keys") or []),
            "upstream_source_keys": list(keys),
            "lineage": list(receipt.get("lineage") or []),
            "sources": sources,
            "credit": credit_text,
            "modification": "截取、静音、缩放至 1920×1080、30 fps、段尾加一帧；示意用途，不代表特定国家或事件",
            "pending_review": bool(shot in pending_usda or shot in rhine
                                   or any(s.get("pending_review_notice") for s in sources)),
            "usda_original_pending": shot in pending_usda,
            "license_versions_kept": RHINE_VERSIONS if shot in rhine else [],
        }
        candidates.append(declaration)

    # ---- the narration track: local self-review only ---------------------
    narration_record_path = cache / "full-narration.json"
    audio_problems = []
    narration = None
    if narration_record_path.is_file():
        record = load(narration_record_path)
        audio_path = Path(record.get("path", ""))
        if audio_path != cache / "full-narration.wav" or record.get("speed_transform") is not False:
            audio_problems.append({"code": "AUDIO_SOURCE_MISMATCH"})
        on_disk = sha256_file(audio_path) if audio_path.is_file() else None
        if on_disk != record.get("sha256"):
            audio_problems.append({"code": "AUDIO_DIGEST_MISMATCH",
                                    "receipt": record.get("sha256"), "on_disk": on_disk})
        if record.get("sha256") != proof.get("audio_sha256"):
            audio_problems.append({"code": "AUDIO_DIGEST_NOT_IN_PROOF",
                                    "receipt": record.get("sha256"), "proof": proof.get("audio_sha256")})
        if record.get("frames") != FILM_FRAMES:
            audio_problems.append({"code": "AUDIO_FRAMES", "frames": record.get("frames")})
        preflight_audio = preflight.get("audio", {})
        if record.get("sha256") != preflight_audio.get("sha256"):
            audio_problems.append({"code": "AUDIO_DIGEST_NOT_IN_PREFLIGHT",
                                    "receipt": record.get("sha256"), "preflight": preflight_audio.get("sha256")})
        narration = {
            "asset_id": "cand-audio-" + str(record.get("sha256", ""))[:16],
            "sha256": record.get("sha256"),
            "bytes": audio_path.stat().st_size if audio_path.is_file() else None,
            "registration_digest": hashlib.sha256(canonical({
                "audio": record.get("sha256"), "frames": record.get("frames"),
            }).encode()).hexdigest(),
            "media": {
                "kind": "audio",
                "media_type": "audio/wav",
                "extension": "wav",
                "duration_frames": record.get("frames"),
                "duration_ms": (record["frames"] * 1000 + FILM_FPS - 1) // FILM_FPS,
                "width": None,
                "height": None,
                "sample_rate": 24000,
                "channels": 1,
                "codec": "pcm_s16le",
            },
            "rights_ref": {
                "id": "cand-rights-audio-" + str(record.get("sha256", ""))[:16],
                "version": 1,
                "sha256": hashlib.sha256(canonical({"audio": record.get("sha256")}).encode()).hexdigest(),
            },
            "source_label": preflight_audio.get("scope") or "local own voice review only",
            "license": {
                "status": "restricted",
                "label": preflight_audio.get("scope") or "User authorized local own-voice review",
                "commercial_use": False,
            },
            "recording_origin": preflight_audio.get("origin") or "synthetic",
            "candidate": True,
            "registered": False,
            "adopted": False,
            "role": "narration",
            "absolute_path": str(audio_path),
            "scope": "仅本地本人审片；未授予发布或商业使用",
            "speed_transform": record.get("speed_transform"),
        }
    else:
        audio_problems.append({"code": "AUDIO_RECEIPT_MISSING", "path": str(narration_record_path)})

    problems.extend(audio_problems)
    if len(candidates) != EXPECTED_VIDEOS:
        problems.append({"code": "VIDEO_COUNT", "count": len(candidates), "expected": EXPECTED_VIDEOS})
    if narration is not None:
        candidates.append(narration)
    if len(candidates) != EXPECTED_RECORDS:
        problems.append({"code": "RECORD_COUNT", "count": len(candidates), "expected": EXPECTED_RECORDS})
    return candidates, problems


# ---------------------------------------------------------------- self test
def check_candidates(items, proof):
    codes = set()
    expected = {k: (digest, size, frames) for k, digest, size, frames in proof["videos"]}
    seen = set()
    if len(items) != EXPECTED_RECORDS:
        codes.add("RECORD_COUNT")
    for c in items:
        if c["license"]["commercial_use"] is not False or c["license"]["status"] == "cleared":
            codes.add("UNSUPPORTED_RIGHTS")
        if c["registered"] or c["adopted"] or not c["asset_id"].startswith("cand-"):
            codes.add("NOT_CANDIDATE")
        if c["media"]["kind"] == "audio":
            if c["sha256"] != proof["audio_sha256"]:
                codes.add("AUDIO_DIGEST_MISMATCH")
            continue
        shot = c["shot_id"]
        seen.add(shot)
        if (c["sha256"], c["bytes"], c["media"]["duration_frames"]) != expected.get(shot):
            codes.add("MEDIA_MISMATCH")
        if not c["sources"] or any(not x.get("credit_line") for x in c["sources"]):
            codes.add("NO_CREDIT")
        if any(x.get("page_index") in USDA_PAGE_INDICES and not x.get("usda_original")
               for x in c["sources"]):
            codes.add("USDA_ORIGINAL_NOT_MAPPED")
    if seen != set(expected):
        codes.add("SHOT_SET_MISMATCH")
    return codes


def self_test(candidates, problems, proof):
    cases = [{"case": "positive", "passes": not problems}]
    if not problems:
        for name, expected in [
            ("digest", "MEDIA_MISMATCH"), ("count", "RECORD_COUNT"),
            ("credit", "NO_CREDIT"), ("usda", "USDA_ORIGINAL_NOT_MAPPED"),
            ("audio", "AUDIO_DIGEST_MISMATCH"), ("commercial", "UNSUPPORTED_RIGHTS"),
            ("registration", "NOT_CANDIDATE"), ("tail", "MEDIA_MISMATCH"),
        ]:
            items = copy.deepcopy(candidates)
            if name == "digest": items[0]["sha256"] = "0" * 64
            if name == "count": items.pop()
            if name == "credit": items[0]["sources"][0]["credit_line"] = ""
            if name == "usda":
                next(x for c in items for x in c.get("sources", []) if "usda_original" in x).pop("usda_original")
            if name == "audio": items[-1]["sha256"] = "0" * 64
            if name == "commercial": items[0]["license"]["commercial_use"] = True
            if name == "registration": items[0]["registered"] = True
            if name == "tail": items[0]["media"]["duration_frames"] -= 1
            codes = check_candidates(items, proof)
            cases.append({"case": name, "codes": sorted(codes), "passes": codes == {expected}})
    return {"cases": cases, "all_passed": all(c["passes"] for c in cases),
            "negative_cases": len(cases) - 1}


# ---------------------------------------------------------------- main
def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--cache", type=Path, default=DEFAULT_CACHE)
    parser.add_argument("--preflight", type=Path, default=DEFAULT_PREFLIGHT)
    parser.add_argument("--replacements", type=Path, default=DEFAULT_REPLACEMENTS)
    parser.add_argument("--provenance", type=Path, default=DEFAULT_PROVENANCE)
    parser.add_argument("--self-test", action="store_true",
                        help="run the positive and negative cases and print the report")
    args = parser.parse_args()

    preflight = load(args.preflight)
    replacements = load(args.replacements)
    provenance = load(args.provenance)
    candidates, problems = build_candidates(args.cache, preflight, replacements, provenance)
    problems.extend({"code": c} for c in sorted(check_candidates(candidates, replacements["proof"])))
    report = self_test(candidates, problems, replacements["proof"]) if args.self_test else None

    if args.self_test:
        print(json.dumps({"mode": "self-test", "report": report}, ensure_ascii=False, indent=1))
        return 0 if report["all_passed"] else 1

    document = {
        "format": "narralens.nl012-v2-local-import-candidates@1",
        "status": "CANDIDATE_DECLARATIONS_NOT_REGISTERED_NOT_ADOPTED",
        "authorization": "不签权利、不填真实 ID、不发请求、不声明商业权利。全部为候选声明，需 MAIN 与 ProjectCoordinator 决定。",
        "scope": {
            "in_scope": "读取本地 126 份视频回执与音轨，逐条核对摘要、时长、来源与署名，生成 127 条候选声明。",
            "out_of_scope": "登记、采用、复制媒体、启动 Host、联网、提交、派生。",
            "inputs": {
                "cache": str(args.cache),
                "preflight": str(args.preflight),
                "preflight_sha256": sha256_file(args.preflight),
                "replacements": str(args.replacements),
                "replacements_sha256": sha256_file(args.replacements),
                "provenance": str(args.provenance),
                "provenance_sha256": sha256_file(args.provenance),
            },
            "method": "只读：逐个背景回执与音轨回执重算 SHA-256，与 preflight 与 replacements 的证明逐行核对，再按 agent-local-assets 合同字段组装候选声明。",
        },
        "counts": {
            "records": len(candidates),
            "records_expected": EXPECTED_RECORDS,
            "videos": sum(1 for c in candidates if c.get("media", {}).get("kind") == "video"),
            "audio": sum(1 for c in candidates if c.get("media", {}).get("kind") == "audio"),
            "pending_review": sum(1 for c in candidates if c.get("pending_review")),
            "usda_original_pending": sum(1 for c in candidates if c.get("usda_original_pending")),
            "license_versions_kept": sum(1 for c in candidates if c.get("license_versions_kept")),
        },
        "checks": {
            "problems": problems,
            "passes": not problems,
            "self_test": report,
        },
        "candidates": candidates,
    }
    print(json.dumps(document, ensure_ascii=False, indent=1))
    return 0 if not problems else 1


if __name__ == "__main__":
    sys.exit(main())
