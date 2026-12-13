#!/usr/bin/env python3
"""The declaration table of the mutations, and the mechanical part of it.

The table says, for every mutation and every case it expects to fail, what that failure
has to BE: the full title of the case, the class of the failure, the file it comes from,
the assertion it has to be at, and — when the lane refuses on purpose — the stable code
and the boundary of that refusal.

Two parts of that table are MECHANICAL and are derived here, so that they are never
written by hand and never drift:

  - the ASSERTION SITE of every failure, and the SOURCE LINE at that site (the anchor);
  - the FILE the failure comes from.

The SEMANTIC part is written by hand and is kept as it is: the `kind` of the failure
(`assertion` or `refusal`), the `error_code` and the `boundary` of a refusal. This
script never touches them.

The anchors of the ARCHIVE (R11) and the anchors of the LIVE runs are kept apart:
`r11_anchor` is the line the R11 run failed at, and `anchor` is the line the current
run has to fail at. They are the same for every mutation whose test file was not
touched by the R12 repair, and they differ for the ones that were.
"""
from __future__ import annotations

import argparse
import importlib.util
import json
import sys
from pathlib import Path
from typing import Any

REPO = Path(__file__).resolve().parents[3]
LANE = REPO / "docs/execution/nl-011-queue-recovery"

_SPEC = importlib.util.spec_from_file_location(
    "nl011_v2_mutation_attribution",
    LANE / "nl011-v2-mutation-attribution.py",
)
assert _SPEC is not None and _SPEC.loader is not None
_attribution = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = _attribution
_SPEC.loader.exec_module(_attribution)

collapse = _attribution.collapse
failure_class = _attribution.failure_class
source_line = _attribution.source_line

DEFAULT_ARCHIVE = LANE / "round11-evidence"
DEFAULT_OUT = LANE / "nl011-v2-mutation-expectations.json"
MAX_ANCHOR = 120

SEMANTIC_FIELDS = ("kind", "error_code", "boundary")


def load_module(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def relative_to_repo(path: str) -> str:
    """The repository-relative path of an absolute path.

    The ARCHIVE was written with the checkout at `/mnt/c/workspace/videoworkline/…` and
    the checkout is now at `/mnt/c/workSpace/videoWorkLine/…`: the same directory, reached
    with another spelling of its case. The comparison is therefore on the case, so that
    an archived path can be read from ANY source root — the checkout of today, or the
    snapshot of the bytes as they were in R11.
    """
    resolved = Path(path).as_posix()
    repo = REPO.as_posix()
    if resolved.lower().startswith(repo.lower() + "/"):
        return resolved[len(repo) + 1:]
    try:
        return str(Path(path).relative_to(REPO))
    except ValueError:
        return str(path)


def anchor_of(source_root: Path, site: str) -> str:
    """The source line at an assertion site, collapsed, as the anchor of that site."""
    if not site:
        return ""
    parts = site.rsplit(":", 2)
    if len(parts) != 3:
        return ""
    relative = relative_to_repo(parts[0])
    line = source_line(source_root / relative, int(parts[1]))
    if not line:
        return ""
    return collapse(line)[:MAX_ANCHOR]


def site_of(payload: dict[str, Any]) -> dict[str, str]:
    """The assertion site of every failure of a reporter payload, by full case name."""
    sites: dict[str, str] = {}
    for suite in payload.get("testResults") or []:
        if not isinstance(suite, dict):
            continue
        for assertion in suite.get("assertionResults") or []:
            if not isinstance(assertion, dict) or assertion.get("status") != "failed":
                continue
            name = assertion.get("fullName")
            if not isinstance(name, str) or not name:
                continue
            raw = assertion.get("failureMessages") or []
            message = raw[0] if raw and isinstance(raw[0], str) else ""
            sites[name] = _attribution._first_site(message)
    return sites


def full_names(payload: dict[str, Any]) -> list[tuple[str, str]]:
    """The (full name, title) of every failure of a reporter payload.

    The FULL name is what binds a failure to a case — it says which block the case sits
    in — and the TITLE is the name without the blocks, which is what the mutation list
    names. Both are kept, because the two are not the same string.
    """
    names: list[tuple[str, str]] = []
    for suite in payload.get("testResults") or []:
        if not isinstance(suite, dict):
            continue
        for assertion in suite.get("assertionResults") or []:
            if not isinstance(assertion, dict) or assertion.get("status") != "failed":
                continue
            name = assertion.get("fullName")
            if isinstance(name, str) and name:
                title = assertion.get("title")
                names.append((name, title if isinstance(title, str) else name))
    return names


def main() -> int:
    parser = argparse.ArgumentParser(description="the mechanical part of the declaration table")
    parser.add_argument("--archive", default=str(DEFAULT_ARCHIVE),
                        help="the evidence directory with the reporter JSON of every mutation")
    parser.add_argument("--source-root", default=str(REPO),
                        help="where the source of the test files is read from")
    parser.add_argument("--out", default=str(DEFAULT_OUT))
    parser.add_argument("--from-live", default="",
                        help="a directory with the reporter JSON of a LIVE run; the anchors are taken from it")
    parser.add_argument("--live-source-root", default=str(REPO),
                        help="where the bytes of the LIVE run's test files are read from")
    args = parser.parse_args()

    archive = Path(args.archive)
    source_root = Path(args.source_root)
    live_source_root = Path(args.live_source_root)
    out_path = Path(args.out)

    existing: dict[str, Any] = {}
    if out_path.exists():
        existing = load_module(out_path)
    authored = existing.get("cases") if isinstance(existing.get("cases"), dict) else {}
    notes = existing.get("semantic_notes") if isinstance(existing.get("semantic_notes"), dict) else {}

    cases: dict[str, dict[str, Any]] = {}
    report = load_module(archive / "mutation-report.json")
    for record in report.get("results") or []:
        name = record.get("mutation")
        if not isinstance(name, str):
            continue
        payload = load_module(archive / "mutation-reports" / f"{name}.json")
        sites = site_of(payload)
        declared: dict[str, Any] = {}
        for case, title in full_names(payload):
            site = sites.get(case, "")
            entry: dict[str, Any] = {}
            # The semantic part is kept exactly as it was written.
            previous = (authored.get(name) or {}).get(case) or {}
            for field in SEMANTIC_FIELDS:
                if field in previous:
                    entry[field] = previous[field]
            entry.setdefault("kind", "assertion")
            entry["title"] = title
            entry["file"] = record.get("test_file", "")
            entry["r11_site"] = site
            entry["r11_anchor"] = anchor_of(source_root, site)
            entry["anchor"] = entry["r11_anchor"]
            declared[case] = entry
        cases[name] = declared

    if args.from_live:
        live_root = Path(args.from_live)
        for name, declared in cases.items():
            payload_path = live_root / f"{name}.json"
            if not payload_path.exists():
                continue
            live = load_module(payload_path)
            live_sites = site_of(live)
            for case, entry in declared.items():
                site = live_sites.get(case, "")
                if not site:
                    continue
                entry["anchor"] = anchor_of(live_source_root, site)
                entry["live_site"] = site

    document = {
        "schema": "nl011-v2-mutation-expectations@1",
        "note": (
            "What every mutation declares about the failures it expects. `kind` is `assertion` "
            "(the default: the rule refused and an expectation did not hold) or `refusal` (the "
            "lane refuses on purpose, and the failure has to be caused by that refusal — the "
            "`error_code` and the `boundary` say which one). `anchor` is the source of the "
            "assertion the failure has to be at, `r11_anchor` the one of the R11 run."
        ),
        "cases": cases,
    }
    if notes:
        document["semantic_notes"] = notes
    out_path.write_text(json.dumps(document, indent=1, sort_keys=True) + "\n", encoding="utf-8")
    total = sum(len(declared) for declared in cases.values())
    print(f"{len(cases)} mutations, {total} declared failures -> {out_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
