#!/usr/bin/env python3
"""An independent replay of the attribution over the COLLECT pass's raw reports.

The independent R2 review of attempt 2 said of attempt 2's collect pass: "Independent
raw replay of attribution for collect is unavailable", because the collect run and the
strict run wrote their raw reporter reports into the SAME directory, so the strict run
overwrote the collect run's. The raw collect reports of attempt 3 are kept in their own
directory, so the replay is possible — and this script is that replay.

The replay reads ONLY the retained raw reporter JSON of the collect pass. It does not
run a test and it does not write to the repository. For every mutation it takes the
reporter's own failing set, the failure CLASS of every failure, and the FILE the
failure came from, and compares them with what the collector DECLARED for that
mutation. A disagreement is reported.

  python3 -I nl011-v2-collect-replay.py <collect-reports-dir> <collect-summary.json>

Exit 0 when every retained raw report agrees with the collector's declaration, exit 1
otherwise.
"""
from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path

LANE = Path(__file__).resolve().parent

# The attribution instrument, loaded by its path: the lane names its files with dashes.
_SPEC = importlib.util.spec_from_file_location(
    "nl011_v2_mutation_attribution", LANE / "nl011-v2-mutation-attribution.py")
assert _SPEC is not None and _SPEC.loader is not None
_attribution = importlib.util.module_from_spec(_SPEC)
sys.modules[_SPEC.name] = _attribution
_SPEC.loader.exec_module(_attribution)
compare_failure_classes = _attribution.compare_failure_classes
compare_red_sets = _attribution.compare_red_sets
extract_failure_classes = _attribution.extract_failure_classes
extract_failures = _attribution.extract_failures
extract_suite_errors = _attribution.extract_suite_errors
extract_suite_files = _attribution.extract_suite_files
file_matches = _attribution.file_matches
read_payload = _attribution.read_payload

# The collector, loaded by its path too: the declared expectations live with it.
_COLLECTOR_SPEC = importlib.util.spec_from_file_location(
    "nl011_v2_claim_observer_mutations", LANE / "nl011-v2-claim-observer-mutations.py")
assert _COLLECTOR_SPEC is not None and _COLLECTOR_SPEC.loader is not None
_collector = importlib.util.module_from_spec(_COLLECTOR_SPEC)
sys.modules[_COLLECTOR_SPEC.name] = _collector
_COLLECTOR_SPEC.loader.exec_module(_collector)


def main() -> int:
    if len(sys.argv) != 3:
        print(__doc__)
        return 2
    reports_dir = Path(sys.argv[1])
    summary_path = Path(sys.argv[2])
    summary = json.loads(summary_path.read_text(encoding="utf-8"))
    declared = {row["mutation"]: row for row in summary.get("results", [])}

    problems: list[str] = []
    checked = 0
    for name, _path, _old, _new, test, expected_red in _collector.MUTATIONS:
        raw = reports_dir / f"{name}.json"
        if not raw.exists():
            problems.append(f"{name}: no retained raw report")
            continue
        payload = read_payload(raw)
        if payload is None:
            problems.append(f"{name}: the retained raw report could not be read")
            continue
        observed = extract_failures(payload)
        classes = extract_failure_classes(payload)
        suite_errors = extract_suite_errors(payload)
        files = extract_suite_files(payload)
        expected_classes = {
            title: _collector.EXPECTED_CLASSES.get(name, {}).get(title, _collector.ASSERTION)
            for title in expected_red
        }
        for problem in compare_red_sets(expected_red, observed):
            problems.append(f"{name}: {problem}")
        for problem in compare_failure_classes(expected_classes, classes):
            problems.append(f"{name}: {problem}")
        if suite_errors:
            problems.append(f"{name}: the file could not be collected: {' | '.join(suite_errors)}")
        if not any(file_matches(test, actual) for actual in files):
            problems.append(f"{name}: the failures did not come from the expected file: {test}")
        row = declared.get(name)
        if row is None:
            problems.append(f"{name}: the collect summary has no row for this mutation")
        else:
            if sorted(row.get("observed_red", [])) != sorted(observed):
                problems.append(f"{name}: the retained raw report and the collect summary disagree")
            if row.get("expected_red") != list(expected_red):
                problems.append(f"{name}: the collect summary declares a different expected set")
        checked += 1

    print(f"replayed: {checked} retained raw reports of the given pass")
    print(f"problems: {len(problems)}")
    for problem in problems:
        print(f"PROBLEM\t{problem}")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
