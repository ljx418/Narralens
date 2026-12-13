#!/usr/bin/env python3
"""Roll up one Narralens film's normalized model-usage receipts."""
import argparse
import json
from collections import defaultdict
from pathlib import Path

BUCKETS = {"production_initial", "production_revision", "engineering_validation"}
COUNTS = ("input_uncached", "input_cache_read", "input_cache_write", "output")


def summarize(receipts):
    groups = defaultdict(list)
    seen = {}
    for line_number, row in enumerate(receipts, 1):
        try:
            if not isinstance(row, dict):
                raise ValueError("expected a JSON object")
            if row.get("bucket") == "resource_accounting":
                if (row.get("provider") != "none" or row.get("state") != "available"
                        or any(row.get(field) is not None for field in COUNTS)):
                    raise ValueError("resource receipts cannot contribute model tokens")
                continue
            scope, bucket, revision, stage, provider, model, key, state = (
                row[name] for name in (
                    "run_id", "bucket", "revision", "stage", "provider", "model",
                    "usage_key", "state",
                )
            )
            if not all(isinstance(value, str) and value.strip() for value in (
                scope, revision, stage, provider, model, key
            )) or bucket not in BUCKETS:
                raise ValueError("invalid identity or bucket")
            counts = [row.get(field) for field in COUNTS]
            if state == "measured":
                if not all(type(value) is int and value >= 0 for value in counts):
                    raise ValueError("measured receipt requires four non-negative integers")
            elif state != "unavailable" or any(value is not None for value in counts):
                raise ValueError("unavailable receipt requires null or absent counts")
            identity = (provider, key)
            if identity in seen:
                if row != seen[identity]:
                    raise ValueError("conflicting usage_key")
                continue
            seen[identity] = row
            groups[(scope, bucket, revision, stage, provider, model)].append(counts if state == "measured" else None)
        except (KeyError, TypeError, ValueError) as error:
            raise ValueError(f"receipt {line_number}: {error}") from error
    result = []
    for identity, values in sorted(groups.items()):
        known = [counts for counts in values if counts is not None]
        missing = len(values) - len(known)
        subtotals = {field: sum(counts[index] for counts in known) if known else None
                     for index, field in enumerate(COUNTS)}
        result.append(dict(
            zip(("run_id", "bucket", "revision", "stage", "provider", "model"), identity),
            measured_receipts=len(known), unavailable_receipts=missing,
            known_subtotals=subtotals, total_tokens=sum(subtotals.values()) if not missing else None,
        ))
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ledger", type=Path, help="UTF-8 JSON Lines usage ledger")
    args = parser.parse_args()
    try:
        with args.ledger.open(encoding="utf-8") as source:
            receipts = [json.loads(line) for line in source if line.strip()]
        result = summarize(receipts)
    except (OSError, ValueError) as error:
        parser.exit(2, f"{error}\n")
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
