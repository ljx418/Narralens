#!/usr/bin/env python3
"""NL-012 V2 offline registration batch: safe staging and resumable UI preparation.

Reads the frozen import preflight declarations (129 local items: the shot
derivatives plus the three staged narration assets), binds each one to its
hash, bytes, duration and attribution, lays them out as three deterministic
64-item pages for the UI import, and reconciles the plan against a supplied
real inventory by project, sha256 and exact metadata, never by key alone.

This script stages nothing and registers nothing. It copies no media, opens no
Host, runs no SQL, sends no request and starts no agent. Unresolved rights
block execution and are never written as cleared.

Usage:
    python3 docs/execution/nl-012-long-film-performance/prepare-registration-batch.py \
        --declarations <declarations.json> --inventory <real inventory json> --project-id <project>
    ... --self-test
"""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
FILM_FPS = 30
PAGE_SIZE = 64
EXPECTED_DECLARATIONS = 129
RESOLVED_RIGHTS = ("cleared",)


def canonical(value) -> str:
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":"))


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def flat_name(key: str, sha256: str, suffix: str) -> str:
    """A deterministic, flat, filesystem-safe name. The same declaration always
    produces the same name, and no two declarations may collide on it."""
    safe = "".join(c if (c.isalnum() or c in "-_") else "-" for c in key).strip("-").lower()
    return f"nl012-{safe}-{sha256[:12]}{suffix}"


def read_duration(path: Path) -> tuple[int | None, str]:
    """Duration of the registered asset. No media is decoded.

    A video derivative carries one extra tail frame, so the registered length is
    the receipt's frame_count; shot_frames is never used. An audio track has no
    receipt, so its PCM frame count is read from the WAV header and converted to
    the 30 fps film axis.
    """
    if path.suffix.lower() == ".wav":
        try:
            import wave
            with wave.open(str(path), "rb") as source:
                frames = source.getnframes()
                rate = source.getframerate()
            return int(round(frames * FILM_FPS / rate)), "pcm_wave_header"
        except (OSError, wave.Error, ZeroDivisionError):
            return None, "WAV_UNREADABLE"
    receipt = path.with_suffix(".json")
    if not receipt.is_file():
        return None, "NO_RECEIPT"
    try:
        data = json.loads(receipt.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None, "RECEIPT_UNREADABLE"
    frames = data.get("frame_count")
    if not isinstance(frames, int):
        return None, "RECEIPT_WITHOUT_FRAME_COUNT"
    return frames, "receipt_frame_count_includes_tail"


def rights_state(declaration: dict) -> tuple[str, list[str]]:
    """Unresolved rights stay unresolved. Nothing here ever writes 'cleared'."""
    license_facts = declaration.get("license") or {}
    status = license_facts.get("status")
    reasons = []
    if status not in RESOLVED_RIGHTS:
        reasons.append(f"license_status_{status}")
    if license_facts.get("commercial_use") is True:
        reasons.append("commercial_use_not_permitted")
    if not (license_facts.get("label") or "").strip():
        reasons.append("no_attribution_label")
    source = declaration.get("source") or {}
    if not (source.get("label") or "").strip():
        reasons.append("no_source_label")
    if source.get("kind") == "licensed" and not (source.get("uri") or "").strip():
        reasons.append("licensed_without_source_uri")
    return ("resolved" if not reasons else "unresolved"), reasons


def build_staging(declarations: list, project_id: str) -> list:
    staged = []
    for declaration in declarations:
        key = declaration.get("key")
        path = Path(declaration.get("path", ""))
        suffix = path.suffix or ".bin"
        gaps = []
        bytes_fact = None
        sha_fact = None
        if not path.is_file():
            gaps.append("LOCAL_FILE_MISSING")
        else:
            bytes_fact = path.stat().st_size
            sha_fact = sha256_file(path)
            if sha_fact != declaration.get("sha256"):
                gaps.append("SHA256_CHANGED")
        frames, duration_source = read_duration(path)
        if frames is None:
            gaps.append(f"DURATION_UNKNOWN_{duration_source}")
        name = flat_name(str(key), str(declaration.get("sha256")), suffix)
        state, reasons = rights_state(declaration)
        identity = {"key": key, "sha256": declaration.get("sha256"), "bytes": bytes_fact,
                     "duration_frames": frames, "project_id": project_id}
        idempotency = hashlib.sha256(canonical(identity).encode()).hexdigest()
        staged.append({
            "declaration_key": key,
            "flat_name": name,
            "relative_path": name,
            "sha256": sha_fact,
            "declared_sha256": declaration.get("sha256"),
            "bytes": bytes_fact,
            "duration_frames": frames,
            "duration_source": duration_source,
            "source": declaration.get("source"),
            "license": declaration.get("license"),
            "recording_origin": declaration.get("recording_origin"),
            "attribution_binding": (declaration.get("source") or {}).get("label"),
            "rights_state": state,
            "rights_reasons": reasons,
            "idempotency_key": idempotency,
            "correlation_id": "nl012-" + idempotency[:24],
            "registration_request": {
                "meta": {"idempotency_key": idempotency,
                         "correlation_id": "nl012-" + idempotency[:24]},
                "project_id": project_id,
                "candidate_id": None,
                "source": declaration.get("source"),
                "license": declaration.get("license"),
                "recording_origin": declaration.get("recording_origin"),
            },
            "gaps": gaps,
            "staged": not gaps,
        })
    return staged


def detect_collisions(staged: list) -> list:
    problems = []
    for field, code in (("flat_name", "FLAT_NAME_COLLISION"),
                        ("declared_sha256", "SHA256_COLLISION"),
                        ("declaration_key", "KEY_COLLISION")):
        seen = {}
        for item in staged:
            value = item.get(field)
            if value is None:
                continue
            if value in seen:
                problems.append({"code": code, "value": value,
                                 "keys": [seen[value], item["declaration_key"]]})
            else:
                seen[value] = item["declaration_key"]
    return problems


def load_inventory_from_value(data) -> tuple:
    """Envelope gates for a supplied inventory value."""
    problems = []
    if not isinstance(data, dict):
        return [], None, [{"code": "INVENTORY_WITHOUT_ENVELOPE"}]
    envelope_project = data.get("project_id")
    if not envelope_project:
        problems.append({"code": "INVENTORY_WITHOUT_PROJECT_BINDING"})
    if "cursor_next" not in data:
        problems.append({"code": "INVENTORY_CURSOR_MISSING"})
    elif data.get("cursor_next") is not None:
        problems.append({"code": "INVENTORY_CURSOR_NOT_NULL",
                          "cursor_next": data.get("cursor_next")})
    items = data.get("items")
    if not isinstance(items, list):
        return [], envelope_project, problems + [{"code": "INVENTORY_ITEMS_MISSING"}]
    bound = []
    for entry in items:
        if not isinstance(entry, dict):
            problems.append({"code": "INVENTORY_ITEM_MALFORMED"})
            continue
        bound.append({**entry, "project_id": envelope_project})
    return bound, envelope_project, problems


def load_inventory(path: Path | None) -> tuple:
    """The supplied real inventory. Items carry no project_id of their own: the
    project is bound from the envelope. A non-null cursor_next means the page set
    is incomplete and must not be treated as an empty or a complete inventory."""
    if path is None:
        return [], None, []
    if not path.is_file():
        raise SystemExit(f"supplied inventory not found: {path}")
    data = json.loads(path.read_text(encoding="utf-8"))
    return load_inventory_from_value(data)


def reconcile(staged: list, inventory: list, project_id: str) -> list:
    """Reconcile by project, sha256 and exact metadata. A key alone never matches.

    The real inventory carries the duration inside media.duration_frames, never at
    the top level, and the whole licence object is compared, not only its label.
    The registry derives asset_id and rights_ref.id from the registration digest:
    'asset_' + digest[0:56] and 'rights_' + digest[0:56], with rights_ref.sha256
    being the registration digest itself.
    """
    results = []
    for item in staged:
        matches = [entry for entry in inventory
                   if entry.get("sha256") == item.get("declared_sha256")
                   and (entry.get("project_id") == project_id or not project_id)]
        verdict = "MISSING_FROM_INVENTORY"
        detail = {}
        if len(matches) > 1:
            verdict = "DUPLICATE_SHA_MATCH"
            detail = {"count": len(matches)}
        elif matches:
            entry = matches[0]
            detail = {"asset_id": entry.get("asset_id"),
                      "registration_digest": entry.get("registration_digest")}
            media = entry.get("media") or {}
            license_facts = entry.get("license") or {}
            rights = entry.get("rights_ref") or {}
            digest = entry.get("registration_digest")
            missing = [f for f in ("bytes", "media", "source_label", "license", "rights_ref",
                                   "registration_digest") if entry.get(f) in (None, "", {})]
            # the duration lives inside media, never at the top level
            if not isinstance(media, dict) or not media.get("duration_frames"):
                missing.append("media.duration_frames")
            if not isinstance(rights, dict):
                missing.append("rights_ref.id")
            if "recording_origin" not in entry:
                missing.append("recording_origin")
            if missing:
                verdict = "INCOMPLETE_RECEIPT"
                detail["missing"] = missing
            else:
                differs = []
                if entry.get("bytes") != item.get("bytes"):
                    differs.append("bytes")
                if media.get("duration_frames") != item.get("duration_frames"):
                    differs.append("media.duration_frames")
                expected_kind = "audio" if str(item.get("declaration_key", "")).startswith("voice") \
                    or str(item.get("flat_name", "")).endswith(".wav") else "video"
                if media.get("kind") != expected_kind:
                    differs.append("media.kind")
                if entry.get("source_label") != item.get("attribution_binding"):
                    differs.append("source_label")
                if canonical(license_facts) != canonical(item.get("license")):
                    differs.append("license")
                if entry.get("recording_origin") != item.get("recording_origin"):
                    differs.append("recording_origin")
                if not isinstance(digest, str) or len(digest) != 64 or any(c not in "0123456789abcdef" for c in digest):
                    differs.append("registration_digest")
                else:
                    if entry.get("asset_id") != "asset_" + digest[:56]:
                        differs.append("asset_id")
                    if rights.get("id") != "rights_" + digest[:56]:
                        differs.append("rights_ref.id")
                    if rights.get("version") != 1:
                        differs.append("rights_ref.version")
                    if rights.get("sha256") != digest:
                        differs.append("rights_ref.sha256")
                if differs:
                    verdict = "CHANGED_RECEIPT"
                    detail["differs"] = differs
                else:
                    verdict = "MATCHED"
        results.append({"declaration_key": item["declaration_key"], "verdict": verdict,
                        "detail": detail})
    return results


def pages(staged: list, size: int = PAGE_SIZE) -> list:
    ordered = sorted(staged, key=lambda s: str(s["declaration_key"]))
    out = []
    for index in range(0, len(ordered), size):
        chunk = ordered[index:index + size]
        out.append({
            "page_index": len(out) + 1,
            "item_count": len(chunk),
            "first_key": chunk[0]["declaration_key"] if chunk else None,
            "last_key": chunk[-1]["declaration_key"] if chunk else None,
            "items": [{"flat_name": i["flat_name"], "declaration_key": i["declaration_key"],
                       "sha256": i["sha256"], "bytes": i["bytes"],
                       "duration_frames": i["duration_frames"],
                       "idempotency_key": i["idempotency_key"],
                       "rights_state": i["rights_state"]} for i in chunk],
        })
    return out


def build(declarations: list, inventory: list, project_id: str, inventory_problems: list) -> dict:
    staged = build_staging(declarations, project_id)
    collisions = detect_collisions(staged)
    reconciliation = reconcile(staged, inventory, project_id)
    unresolved = [s["declaration_key"] for s in staged if s["rights_state"] != "resolved"]
    incomplete = [s["declaration_key"] for s in staged if s["gaps"]]
    unmatched = [r["declaration_key"] for r in reconciliation
                 if r["verdict"] != "MATCHED"]
    blocking = []
    if len(declarations) != EXPECTED_DECLARATIONS:
        blocking.append({"code": "DECLARATION_COUNT_MISMATCH"})
    if unresolved:
        blocking.append({"code": "RIGHTS_UNRESOLVED", "count": len(unresolved)})
    if collisions:
        blocking.append({"code": "COLLISIONS", "count": len(collisions)})
    if incomplete:
        blocking.append({"code": "INCOMPLETE_LOCAL_RECEIPT", "count": len(incomplete)})
    if unmatched:
        blocking.append({"code": "NOT_RECONCILED_WITH_INVENTORY", "count": len(unmatched)})
    if not inventory and not inventory_problems:
        blocking.append({"code": "EMPTY_INVENTORY", "count": 0})
    elif len(inventory) != len(declarations):
        blocking.append({"code": "INVENTORY_COUNT_MISMATCH", "count": len(inventory),
                          "expected": len(declarations)})
    if project_id and inventory and any(entry.get("project_id") != project_id
                                        for entry in inventory):
        blocking.append({"code": "FOREIGN_ENVELOPE_PROJECT", "count": 0})
    blocking.extend(inventory_problems)
    # A fresh project has no receipts yet. Missing records block assembly, not
    # the first registration. Never propose a retry for an ambiguous receipt.
    pending = [r["declaration_key"] for r in reconciliation if r["verdict"] == "MISSING_FROM_INVENTORY"]
    ready = (bool(project_id) and not inventory_problems and not unresolved and
             not collisions and not incomplete and len(declarations) == EXPECTED_DECLARATIONS and
             len(inventory) + len(pending) == len(declarations) and len(pending) == len(unmatched))
    return {
        "format": "narralens.nl012-v2-registration-batch@1",
        "status": "OFFLINE_STAGING_ONLY_NOT_REGISTERED",
        "authorization": "不签权利、不写入 cleared、不发请求、不起 Host。许可状态按原样保留，未解决权利阻断执行。",
        "scope": {
            "in_scope": "离线暂存：确定性扁平名、哈希、字节、时长、署名绑定，三页 64 项 UI 导入准备，与真实清单按项目和 sha 及精确元数据核对。",
            "out_of_scope": "登记、复制媒体、Host、SQL、网络、代理、提交。",
        },
        "project_id": project_id,
        "counts": {
            "declarations": len(declarations),
            "declarations_expected": EXPECTED_DECLARATIONS,
            "staged": sum(1 for s in staged if s["staged"]),
            "rights_unresolved": len(unresolved),
            "pages": len(pages(staged)),
            "page_size": PAGE_SIZE,
            "inventory_items": len(inventory),
        },
        "review_queue": {"missing_after_reconciliation": pending if ready else [],
                         "note": "仅提示待登记项，不代替授权。已匹配项不重发。"},
        "execution": {
            "blocked": bool(blocking),
            "blocking": blocking,
            "rule": "存在未解决权利、碰撞、缺项或未核对项时不得装配；许可状态绝不写成 cleared。",
        },
        "collisions": collisions,
        "gaps": {
            "incomplete_local_receipt": incomplete,
            "not_reconciled_with_inventory": unmatched,
            "rights_unresolved": unresolved,
        },
        "reconciliation": reconciliation,
        "pages": pages(staged),
        "staged": staged,
    }


def self_test() -> dict:
    """Replay the real historical registration receipt, then break it in every way
    the gate must catch. No fictional inventory is used."""
    cases = []
    receipt_path = HERE.parent / "nl-005-full-film-continuation" / "formal" / "registration-voice-sample.json"
    if not receipt_path.is_file():
        return {"cases": [{"case": "historical_receipt_present", "expect": "present",
                            "codes": [], "passes": False}],
                "all_passed": False, "negative_cases": 0}
    receipt = json.loads(receipt_path.read_text(encoding="utf-8"))
    request_input = receipt["request"]["input"]
    response = receipt["response"]
    project = request_input["project_id"]
    sample_wav = Path.home() / ".cache" / "narralens-nl012-v2-shots" / "sample.wav"

    declaration = {
        "key": "voice-sample",
        "sha256": response["sha256"],
        "path": str(sample_wav),
        "source": request_input["source"],
        "license": request_input["license"],
        "recording_origin": request_input["recording_origin"],
    }
    staged = build_staging([declaration], project)
    item = staged[0]
    envelope = {"project_id": project, "cursor_next": None, "items": [response]}
    entries, bound_project, problems = load_inventory_from_value(envelope)
    if item["gaps"] or problems or bound_project != project:
        raise ValueError((item["gaps"], problems))
    bound_response = entries[0]

    def verdict(entry_list, expected_project=project):
        return reconcile(staged, entry_list, expected_project)[0]["verdict"]

    cases.append({"case": "historical_replay_positive", "expect": "MATCHED",
                  "codes": [verdict([bound_response])],
                  "passes": verdict([bound_response]) == "MATCHED",
                  "note": "the real response replayed against the real request input"})

    swapped = json.loads(json.dumps(bound_response))
    swapped["license"]["status"] = "restricted"          # same label, different status
    cases.append({"case": "same_label_status_swap", "expect": "CHANGED_RECEIPT",
                  "codes": [verdict([swapped])], "passes": verdict([swapped]) == "CHANGED_RECEIPT"})

    moved = json.loads(json.dumps(bound_response))
    moved["duration_frames"] = moved["media"].pop("duration_frames")
    cases.append({"case": "duration_not_in_media", "expect": "INCOMPLETE_RECEIPT",
                  "codes": [verdict([moved])], "passes": verdict([moved]) == "INCOMPLETE_RECEIPT"})

    duplicated = [bound_response, json.loads(json.dumps(bound_response))]
    cases.append({"case": "duplicate_sha_match", "expect": "DUPLICATE_SHA_MATCH",
                  "codes": [verdict(duplicated)],
                  "passes": verdict(duplicated) == "DUPLICATE_SHA_MATCH"})

    tampered = json.loads(json.dumps(bound_response))
    tampered["rights_ref"]["id"] = "rights_" + "0" * 56
    cases.append({"case": "rights_ref_id_tampered", "expect": "CHANGED_RECEIPT",
                  "codes": [verdict([tampered])], "passes": verdict([tampered]) == "CHANGED_RECEIPT"})

    malformed = json.loads(json.dumps(bound_response))
    del malformed["rights_ref"]
    cases.append({"case": "malformed_item", "expect": "INCOMPLETE_RECEIPT",
                  "codes": [verdict([malformed])],
                  "passes": verdict([malformed]) == "INCOMPLETE_RECEIPT"})

    foreign = [dict(response, project_id="project_other")]
    cases.append({"case": "foreign_project_item", "expect": "MISSING_FROM_INVENTORY",
                  "codes": [verdict(foreign)], "passes": verdict(foreign) == "MISSING_FROM_INVENTORY"})

    # envelope level gates
    _, _, missing_cursor = load_inventory_from_value({"project_id": project, "items": [response]})
    cases.append({"case": "missing_cursor_next", "expect": "INVENTORY_CURSOR_MISSING",
                  "codes": [p["code"] for p in missing_cursor],
                  "passes": any(p["code"] == "INVENTORY_CURSOR_MISSING" for p in missing_cursor)})
    _, _, non_null_cursor = load_inventory_from_value(
        {"project_id": project, "cursor_next": "more", "items": [response]})
    cases.append({"case": "cursor_not_null", "expect": "INVENTORY_CURSOR_NOT_NULL",
                  "codes": [p["code"] for p in non_null_cursor],
                  "passes": any(p["code"] == "INVENTORY_CURSOR_NOT_NULL" for p in non_null_cursor)})

    # the whole licence is compared, not only the label
    licence_only = json.loads(json.dumps(bound_response))
    licence_only["license"]["commercial_use"] = True
    cases.append({"case": "licence_object_compared", "expect": "CHANGED_RECEIPT",
                  "codes": [verdict([licence_only])],
                  "passes": verdict([licence_only]) == "CHANGED_RECEIPT"})

    # the default offline state stays unresolved and never cleared
    state, reasons = rights_state({"license": {"status": "unknown", "label": "x",
                                                "commercial_use": False},
                                   "source": {"kind": "licensed", "label": "y", "uri": "https://example.invalid"}})
    cases.append({"case": "offline_default_unresolved", "expect": "unresolved",
                  "codes": reasons, "passes": state == "unresolved"})

    return {"cases": cases, "all_passed": all(c["passes"] for c in cases),
            "negative_cases": len(cases) - 1,
            "historical_receipt": str(receipt_path)}


def main() -> int:
    if "--self-test" in sys.argv:
        report = self_test()
        print(json.dumps({"mode": "self-test", "report": report}, ensure_ascii=False, indent=1))
        return 0 if report["all_passed"] else 1
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--declarations", type=Path, required=True)
    parser.add_argument("--inventory", type=Path, default=None,
                        help="the supplied real inventory json")
    parser.add_argument("--project-id", default="")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()

    if args.self_test:
        print(json.dumps({"mode": "self-test", "report": self_test()}, ensure_ascii=False, indent=1))
        return 0 if self_test()["all_passed"] else 1

    if not args.declarations.is_file():
        raise SystemExit(f"declarations not found: {args.declarations}")
    payload = json.loads(args.declarations.read_text(encoding="utf-8"))
    declarations = payload.get("declarations", [])
    inventory, envelope_project, inventory_problems = load_inventory(args.inventory)
    if not args.inventory:
        inventory_problems.append({"code": "NO_INVENTORY_SUPPLIED"})
    elif not args.project_id or args.project_id != envelope_project:
        inventory_problems.append({"code": "EXPECTED_PROJECT_MISSING_OR_MISMATCH"})
    document = build(declarations, inventory, args.project_id or envelope_project or "",
                     inventory_problems)
    document["inputs"] = {
        "declarations": str(args.declarations),
        "declarations_sha256": sha256_file(args.declarations),
        "inventory": str(args.inventory) if args.inventory else None,
        "inventory_sha256": sha256_file(args.inventory) if args.inventory and args.inventory.is_file() else None,
    }
    print(json.dumps(document, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
