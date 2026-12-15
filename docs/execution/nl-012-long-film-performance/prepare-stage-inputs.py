#!/usr/bin/env python3
"""Prepare the real Host research stage inputs for NL-012, offline.

Takes the staged research stages and the reconciled registration batch, binds every
pending shot reference to the actual registered asset id, and prepares the research
inputs the Host expects: one script ref, one storyboard ref and one narration asset
id per stage role, plus the first chapter paragraph ids.

The roles, the budget and the ids are checked against the Host's own rules in
src/host/creative/research-inputs.ts and the NL-005 example
docs/execution/nl-005-full-film-continuation/publish-research-inputs.mts. The gate is
closed: a missing or ambiguous id stops the run instead of producing a guess.

This script never touches the runtime, the credentials or the Host. It reads two
files and writes one JSON document to stdout.

Usage:
    python3 docs/execution/nl-012-long-film-performance/prepare-stage-inputs.py \
        --stages <stages.json> --reconciled <reconciled batch json>
"""
from __future__ import annotations

import argparse
import hashlib
import json
import sys
from pathlib import Path

STAGE_ROLES = ("sample", "first_chapter", "chapters")
FIRST_CHAPTER_PREFIX = "c01-"


def canonical(value) -> str:
    """The frozen canonical JSON: sorted keys, no whitespace, UTF-8."""
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":"))


def digest(value) -> str:
    return hashlib.sha256(canonical(value).encode("utf-8")).hexdigest()


def load_json(path: Path):
    with path.open("r", encoding="utf-8") as stream:
        return json.load(stream)


def refuse(message: str):
    raise SystemExit("REFUSED: " + message)


def collect_ids(reconciled: dict) -> tuple:
    """The real registered ids, by declaration key and by sha256.

    Only a matched registration carries an id. A pending or ambiguous entry never
    becomes an id.
    """
    if not reconciled.get("project_id") or reconciled.get("execution", {}).get("blocked") is not False:
        refuse("incomplete project inventory or rights")
    staged = reconciled["staged"]
    entries = {r["declaration_key"]: r for r in staged}
    by_key, by_sha = {}, {}
    for record in reconciled["reconciliation"]:
        key = record["declaration_key"]
        entry = entries.get(key)
        asset_id = record.get("detail", {}).get("asset_id")
        if (record["verdict"] != "MATCHED" or not entry or not asset_id
                or key in by_key or asset_id in by_key.values()
                or not entry["sha256"] or entry["sha256"] != entry["declared_sha256"]
                or entry["license"]["status"] != "cleared"):
            refuse(f"missing or ambiguous inventory match: {key}")
        by_key[key] = asset_id
        by_sha[key] = entry["sha256"]
    if len(staged) != len(entries) or entries.keys() != by_key.keys():
        refuse("incomplete or duplicate bindings")
    return by_key, by_sha


def bind_shots(board: dict, by_key: dict, pending_prefix: str) -> dict:
    bound = json.loads(json.dumps(board))
    for shot in bound["shots"]:
        key = shot["shot_id"]
        if key not in by_key or shot["asset_id"] != pending_prefix + key:
            refuse(f"unmatched shot: {key}")
        shot["asset_id"] = by_key[key]
    return bound


def bind_scenes(board: dict, narration_sha: str) -> dict:
    """Every scene binding is rebuilt against this stage's own narration and cues."""
    cue_digest = digest(board.get("subtitle_cues") or [])
    frame = 0
    for shot in board.get("shots", []):
        for scene in board.get("explainer_scenes", []):
            if scene.get("shot_id") == shot.get("shot_id"):
                scene["timing_binding"] = {"narration_sha256": narration_sha,
                                           "shot_start_frame": frame,
                                           "subtitle_cues_sha256": cue_digest}
        frame += int(shot.get("duration_frames", 0))
    return board


def check_roles(stages: dict) -> dict:
    """The role rules the Host enforces, checked here so a bad plan never travels."""
    if len(stages.get("stages", [])) != len(STAGE_ROLES):
        refuse("expected three distinct stages")
    by_role = {stage["stage"]: stage for stage in stages.get("stages", [])}
    for role in STAGE_ROLES:
        if role not in by_role:
            refuse(f"the stage file has no {role} role")
    chapters = by_role["chapters"]["script"]["paragraphs"]
    first = by_role["first_chapter"]["script"]["paragraphs"]
    sample = by_role["sample"]["script"]["paragraphs"]
    chapter_ids = [p["paragraph_id"] for p in chapters]
    first_ids = [p["paragraph_id"] for p in first]
    sample_ids = [p["paragraph_id"] for p in sample]
    if not first_ids:
        refuse("the first chapter role has no paragraphs")
    if first_ids != [i for i in chapter_ids if i.startswith(FIRST_CHAPTER_PREFIX)]:
        refuse("the first chapter paragraphs are not the chapter prefix of the full script")
    if len(first_ids) >= len(chapter_ids):
        refuse("the first chapter role is not shorter than the full role")
    if not sample_ids or len(sample_ids) > len(first_ids):
        refuse("the sample role is not a non-empty prefix of the first chapter role")
    if sample_ids != first_ids[:len(sample_ids)]:
        refuse("the sample paragraphs are not the prefix of the first chapter paragraphs")
    for role in STAGE_ROLES:
        stage = by_role[role]
        declared = {p["paragraph_id"] for p in stage["script"]["paragraphs"]}
        used = {shot["paragraph_id"] for shot in stage["storyboard"]["shots"]}
        if used != declared:
            refuse(f"the {role} shots do not cover exactly its own paragraphs")
        frames = sum(int(s["duration_frames"]) for s in stage["storyboard"]["shots"])
        if frames != int(stage["frames"]):
            refuse(f"the {role} shots total {frames} frames but the stage budget is {stage['frames']}")
        cues = stage["storyboard"].get("subtitle_cues") or []
        if any(c["start_frame"] < 0 or c["end_frame"] > frames for c in cues):
            refuse(f"a {role} cue leaves the stage frame range")
    return by_role


def prepare(stages: dict, reconciled: dict, pending_prefix: str) -> dict:
    by_key, hashes = collect_ids(reconciled)
    payloads = {}
    by_role = check_roles(stages)

    roles = {}
    detail = {}
    for role in STAGE_ROLES:
        stage = by_role[role]
        key = "voice-" + role
        if not stage["audio"] or hashes.get(key) != stage["audio"]:
            refuse(f"wrong narration for {role}")
        narration_asset_id, narration_sha = by_key[key], hashes[key]
        board = bind_shots(stage["storyboard"], by_key, pending_prefix)
        board = bind_scenes(board, narration_sha)
        frames = sum(int(s["duration_frames"]) for s in board["shots"])
        if frames != int(stage["frames"]):
            refuse(f"the {role} shots total {frames} frames but the stage budget is {stage['frames']}")
        script = stage["script"]
        payloads[role] = dict(script=script, storyboard=board)
        roles[role] = {
            "script_ref": {"id": role + "-script", "version": 1, "sha256": digest(script)},
            "storyboard_ref": {"id": role + "-storyboard", "version": 1, "sha256": digest(board)},
            "narration_asset_id": narration_asset_id,
        }
        detail[role] = {
            "frames": frames,
            "shots": len(board["shots"]),
            "cues": len(board.get("subtitle_cues") or []),
            "scenes": len(board.get("explainer_scenes") or []),
            "paragraphs": len(script["paragraphs"]),
            "narration_sha256": narration_sha,
            "script_sha256": digest(script),
            "storyboard_sha256": digest(board),
        }

    first_ids = [p["paragraph_id"] for p in by_role["first_chapter"]["script"]["paragraphs"]]
    research_inputs = {
        "sample": roles["sample"],
        "first_chapter": roles["first_chapter"],
        "chapters": roles["chapters"],
        "first_chapter_paragraph_ids": first_ids,
    }
    return {"payloads": payloads, "research_inputs": research_inputs, "detail": detail,
            "registered_ids": len(by_key)}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--stages", type=Path, required=True)
    parser.add_argument("--reconciled", type=Path, required=True)
    parser.add_argument("--pending-prefix", default="pending-")
    parser.add_argument("--static-check", action="store_true",
                        help="validate the roles and ids only; write nothing")
    args = parser.parse_args()

    stages = load_json(args.stages)
    reconciled = load_json(args.reconciled)
    result = prepare(stages, reconciled, args.pending_prefix)

    if args.static_check:
        return 0
    document = {
        "format": "narralens.nl012-v2-research-stage-inputs@1",
        "status": "OFFLINE_PREPARED_NOT_PUBLISHED",
        "authorization": "未发布、未准备运行、未授权。HOST 与权利由 MAIN 持有。",
        "scope": {
            "in_scope": "把待登记引用绑定到实际登记 ID，按角色、预算与 ID 校验，产出各阶段的研究输入。",
            "out_of_scope": "运行 Host、读取凭据、写入工程、登记、发布、提交。",
            "inputs": {"stages": str(args.stages), "reconciled": str(args.reconciled)},
            "method": "只读：按冻结的 canonical JSON 规则算摘要，按 Host 的角色与预算规则校验。",
        },
        "counts": {"registered_ids": result["registered_ids"],
                   "roles": list(STAGE_ROLES),
                   "first_chapter_paragraphs": len(result["research_inputs"]["first_chapter_paragraph_ids"])},
        "project_id": reconciled["project_id"],
        "payloads": result["payloads"],
        "detail": result["detail"],
        "offline_reference_preview": result["research_inputs"],
    }
    print(json.dumps(document, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
