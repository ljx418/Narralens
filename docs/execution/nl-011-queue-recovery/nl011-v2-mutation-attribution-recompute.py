#!/usr/bin/env python3
"""The attribution of the mutations, recomputed OFFLINE from an archive.

The harness runs a mutation and judges it while it runs. This script does the same
judgement on the JSON that a PREVIOUS run already wrote down: it reads the archived
reporter payload of every mutation, judges every failure against what the mutation
declared, and says which mutations are exact and which are not.

Nothing is re-run and nothing is written back: the archive is read, the declaration
table is read, and the result is written to a NEW file. The archive is an input, not a
work area.

WHAT IS READ
============
  - the archived reporter JSON of every mutation (`mutation-reports/<name>.json`);
  - the archived console log of every mutation (`mutation-reports/<name>.log`), which is
    the raw pair of the JSON and is hashed with it;
  - the archived `mutation-report.json`, which says what each mutation expected to break;
  - the declaration table (`nl011-v2-mutation-expectations.json`).

Every one of those inputs is listed in the result with its sha256, so that the
recomputation can be repeated against the same bytes.

THE ANCHOR
==========
A failure is bound to the ASSERTION it happened at: the source of the line the reporter
names, compared with the source the mutation declared. The bytes of the test files are
read from `--source-root` when it has them and from the checkout otherwise, so that the
archive can be judged against the bytes of the round it was made in and a live run can
be judged against the bytes of today.

WHAT IS SAID
============
Every failure is given exactly one category:

  - `assertion_refusal`          — the case ran and an expectation did not hold;
  - `declared_fail_closed_error` — the case failed by the lane's OWN refusal, with the
                                   stable code and the boundary the mutation declared;
  - `unexpected_exception`       — the case threw, and the throw is not a refusal the
                                   mutation declared. This does NOT count;
  - `collection_or_setup_error`  — the file could not be collected. This does NOT count.

Only the first two count. A mutation is exact only when every one of its failures
counts and the failures are exactly the ones it declared. The mutations that are not
exact are the REPAIR OBJECTS: they are written down one by one, with the reason.
"""
from __future__ import annotations

import argparse
import hashlib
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

attribute = _attribution.attribute
extract_failure_names = _attribution.extract_failure_names
extract_suite_errors = _attribution.extract_suite_errors
failure_messages_by_name = _attribution.failure_messages_by_name
load_expectations = _attribution.load_expectations
read_payload = _attribution.read_payload
source_line = _attribution.source_line
CATEGORY_ASSERTION = _attribution.CATEGORY_ASSERTION
CATEGORY_COLLECTION = _attribution.CATEGORY_COLLECTION
CATEGORY_FAIL_CLOSED = _attribution.CATEGORY_FAIL_CLOSED
CATEGORY_UNEXPECTED = _attribution.CATEGORY_UNEXPECTED
COUNTING_CATEGORIES = _attribution.COUNTING_CATEGORIES

DEFAULT_ARCHIVE = LANE / "round11-evidence"
DEFAULT_EXPECTATIONS = LANE / "nl011-v2-mutation-expectations.json"
DEFAULT_OUT = LANE / "round12-evidence" / "attribution-recompute.json"


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def relative_to_repo(path: str) -> str:
    """The repository-relative path of an absolute path.

    The archive was written with the checkout at `/mnt/c/workspace/videoworkline/…` and
    the checkout is now at `/mnt/c/workSpace/videoWorkLine/…`: the same directory,
    another spelling of its case. The comparison is on the case.
    """
    resolved = Path(path).as_posix()
    repo = REPO.as_posix()
    if resolved.lower().startswith(repo.lower() + "/"):
        return resolved[len(repo) + 1:]
    try:
        return str(Path(path).relative_to(REPO))
    except ValueError:
        return str(path)


def make_source_of(source_root: Path):
    """The source of a line of a test file, from the source root, or from the checkout.

    The source root is where the bytes of the round that is judged are; the checkout is
    the fallback for the files the source root does not carry.
    """

    def source_of(file_path: str, line: int) -> str:
        relative = relative_to_repo(file_path)
        if source_root:
            candidate = source_root / relative
            if candidate.exists():
                return source_line(candidate, line)
        return source_line(REPO / relative, line)

    return source_of


def main() -> int:
    parser = argparse.ArgumentParser(description="the offline re-attribution of an archive")
    parser.add_argument("--archive", default=str(DEFAULT_ARCHIVE),
                        help="the evidence directory with the reporter JSON of every mutation")
    parser.add_argument("--expectations", default=str(DEFAULT_EXPECTATIONS),
                        help="the declaration table")
    parser.add_argument("--source-root", default="",
                        help="where the bytes of the test files are read from; the checkout is the fallback")
    parser.add_argument("--anchor-field", default="r11_anchor",
                        help="the anchor of the archive (`r11_anchor`) or of a live run (`anchor`)")
    parser.add_argument("--out", default=str(DEFAULT_OUT))
    parser.add_argument("--only", default="",
                        help="a comma separated list of mutations to recompute; the rest are not read")
    args = parser.parse_args()

    archive = Path(args.archive)
    source_root = Path(args.source_root) if args.source_root else Path("")
    document = json.loads(Path(args.expectations).read_text(encoding="utf-8"))
    declared = load_expectations(document, anchor_field=args.anchor_field)
    only = [name.strip() for name in args.only.split(",") if name.strip()]

    report = json.loads((archive / "mutation-report.json").read_text(encoding="utf-8"))
    records = report.get("results") or []

    source_of = make_source_of(source_root)
    inputs: list[dict[str, str]] = []
    mutations: dict[str, Any] = {}
    totals = {"declared": 0, "observed": 0, "counted": 0, "not_counted": 0}
    by_category: dict[str, int] = {}
    exact: list[str] = []
    mismatched: list[str] = []

    for record in records:
        name = record.get("mutation")
        if not isinstance(name, str):
            continue
        if only and name not in only:
            continue
        payload_path = archive / "mutation-reports" / f"{name}.json"
        log_path = archive / "mutation-reports" / f"{name}.log"
        for path in (payload_path, log_path):
            if path.exists():
                inputs.append({"path": str(path), "sha256": sha256(path)})
        payload = read_payload(payload_path)
        expectations = declared.get(name)
        problems: list[str] = []
        failures: list[dict[str, Any]] = []
        observed_names: list[str] = []
        suite_errors: list[str] = []

        if payload is None:
            problems.append("the archived reporter JSON could not be read")
        if expectations is None:
            problems.append("the mutation has no declaration in the table: it cannot be attributed")
        if payload is not None:
            observed_names = extract_failure_names(payload)
            suite_errors = extract_suite_errors(payload)
            if expectations is not None:
                records_, semantic_problems = attribute(payload, expectations, source_of)
                problems.extend(semantic_problems)
                anchors = {entry.case: entry.anchor for entry in expectations}
                failures = [
                    {
                        "case": item.case,
                        "category": item.category,
                        "failure_class": item.failure_class,
                        "error_code": item.error_code,
                        "site": item.site,
                        "source": item.source.strip(),
                        "declared_anchor": anchors.get(item.case, ""),
                        "problems": item.problems,
                        "counted": item.counted,
                    }
                    for item in records_
                ]
            for error in suite_errors:
                failures.append({
                    "case": error,
                    "category": CATEGORY_COLLECTION,
                    "failure_class": "",
                    "error_code": "",
                    "site": "",
                    "source": "",
                    "declared_anchor": "",
                    "problems": ["the file could not be collected"],
                    "counted": False,
                })
                problems.append("the file could not be collected: " + error)

        declared_count = len(expectations) if expectations is not None else 0
        counted = sum(1 for item in failures if item["counted"])
        totals["declared"] += declared_count
        totals["observed"] += len(failures)
        totals["counted"] += counted
        totals["not_counted"] += len(failures) - counted
        for item in failures:
            by_category[item["category"]] = by_category.get(item["category"], 0) + 1

        is_exact = not problems and counted == len(failures) and len(failures) == declared_count
        (exact if is_exact else mismatched).append(name)
        mutations[name] = {
            "mutation": name,
            "test_file": record.get("test_file", ""),
            "declared_failures": declared_count,
            "observed_failures": len(failures),
            "counted": counted,
            "exact": is_exact,
            "categories": sorted({item["category"] for item in failures}),
            "failures": failures,
            "suite_errors": suite_errors,
            "problems": problems,
            "messages": failure_messages_by_name(payload) if payload is not None else {},
        }

    result = {
        "schema": "nl011-v2-mutation-attribution-recompute@1",
        "note": (
            "The attribution of the mutations, recomputed from the archived reporter JSON "
            "without running anything. The failures that are not counted are written down "
            "one by one: they are the repair objects."
        ),
        "archive": str(archive),
        "expectations": str(args.expectations),
        "source_root": str(source_root) if source_root else "",
        "anchor_field": args.anchor_field,
        "commands": [
            f"python3 -I {Path(__file__).name} --archive {archive} "
            f"--expectations {args.expectations} --anchor-field {args.anchor_field}"
            + (f" --source-root {source_root}" if source_root else "")
            + (f" --only {args.only}" if args.only else ""),
        ],
        "inputs": inputs,
        "summary": {
            "mutations": len(mutations),
            "declared_failures": totals["declared"],
            "observed_failures": totals["observed"],
            "counted_failures": totals["counted"],
            "not_counted_failures": totals["not_counted"],
            "by_category": by_category,
            "exact": len(exact),
            "mismatched": len(mismatched),
            "exact_mutations": exact,
            "mismatched_mutations": mismatched,
            "counting_categories": list(COUNTING_CATEGORIES),
        },
        "mutations": mutations,
    }
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(result, indent=1) + "\n", encoding="utf-8")

    summary = result["summary"]
    print(f"{summary['mutations']} mutations, {summary['observed_failures']} observed failures")
    print(f"categories: {json.dumps(summary['by_category'], sort_keys=True)}")
    print(f"exact: {summary['exact']}, mismatched: {summary['mismatched']}")
    for name in summary["mismatched_mutations"]:
        entry = mutations[name]
        print(f"  MISMATCH {name}:")
        for problem in entry["problems"]:
            print(f"    - {problem}")
    print(f"result: {out_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
