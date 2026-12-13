#!/usr/bin/env python3
"""The attempt-specific BEFORE/AFTER manifest of the DECLARED NL-011 scope.

The independent R2 review of the claim observer said that the attempt-2 receipt's
boundary claim was UNVERIFIED: there was no attempt-specific inventory of the production
source, the contracts and the two original runtime trees, so "nothing was touched" was a
claim and not a measurement.

This script is the measurement. It writes a manifest of the DECLARED scope — and only of
that scope — with the SIZE and the sha256 of every path in it, so that a later run can
compare two snapshots of the SAME list and say exactly which paths moved.

THE DECLARED SCOPE, in four groups:

  h4-src         the `src/` files of the H4 frozen closure (the production source the
                 acceptance driver actually runs against);
  h4-contracts  the `contracts/` files of the H4 frozen closure;
  lane-closure  the claim-observer closure of this lane: the observer, the verdicts, the
                 driver, the freeze, the collector, the attribution instrument and its
                 self-test, and the two focused test files;
  runtime-a     the ORIGINAL NL-010 live runtime tree, every file under it;
  runtime-b     the ORIGINAL personal runtime tree — its ledger and its two SQLite
                 sidecars ONLY. The rest of that tree is about 14 GiB and is NOT hashed
                 here; the receipt says so instead of claiming it.

Nothing else is read. A path that is not there is written as MISSING, so that a path that
appears between the two snapshots is a visible difference and not a silent one.

USAGE

  python3 -I nl011-v2-scope-manifest.py --out <manifest.tsv>
  python3 -I nl011-v2-scope-manifest.py --compare <before.tsv> <after.tsv>

The manifest is TAB separated: group, path, size, sha256 (or MISSING).
"""
from __future__ import annotations

import argparse
import hashlib
import os
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[3]
CLOSURE = REPO / "docs/execution/nl-011-queue-recovery/round9-evidence/h4-frozen-inputs/execution-closure.txt"

# The claim-observer closure of this lane: the files this work is allowed to touch, and
# the ones whose bytes are pinned by the receipts.
LANE_CLOSURE = (
    "docs/execution/nl-011-queue-recovery/nl011-v2-claim-observer.ts",
    "docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts",
    "docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts",
    "docs/execution/nl-011-queue-recovery/nl011-v2-freeze.ts",
    "docs/execution/nl-011-queue-recovery/tsconfig.driver.json",
    "docs/execution/nl-011-queue-recovery/nl011-v2-claim-observer-mutations.py",
    "docs/execution/nl-011-queue-recovery/nl011-v2-mutation-attribution.py",
    "docs/execution/nl-011-queue-recovery/nl011-v2-mutation-attribution-selftest.py",
    "docs/execution/nl-011-queue-recovery/nl011-v2-scope-manifest.py",
    "tests/agent-driven/integration/nl-011-v2-claim-observer.test.ts",
    "tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts",
)

# The original live runtime tree of the NL-010 79-second run: every file under it.
RUNTIME_A = Path("/home/administrator/.local/state/nl010-live-d43749afa54e/runtime")

# The original personal runtime tree: the ledger and its two SQLite sidecars. The rest
# of the tree (about 14 GiB) is deliberately NOT read; it is not claimed either.
RUNTIME_B_FILES = (
    Path("/home/administrator/.local/state/narralens-v1-personal-film-001/host.sqlite"),
    Path("/home/administrator/.local/state/narralens-v1-personal-film-001/host.sqlite-wal"),
    Path("/home/administrator/.local/state/narralens-v1-personal-film-001/host.sqlite-shm"),
)


def sha256_of(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def closure_paths(prefix: str) -> list[str]:
    """The `file` rows of the H4 closure whose path starts with the prefix."""
    paths: list[str] = []
    for line in CLOSURE.read_text(encoding="utf-8").splitlines():
        parts = line.split("\t")
        if len(parts) < 2 or parts[0] != "file":
            continue
        if parts[1].startswith(prefix):
            paths.append(parts[1])
    return sorted(set(paths))


def row(group: str, path: str, target: Path) -> tuple[str, str, str, str]:
    if not target.exists():
        return (group, path, "MISSING", "-")
    if target.is_dir():
        return (group, path, "DIR", "-")
    return (group, path, str(target.stat().st_size), sha256_of(target))


def build() -> list[tuple[str, str, str, str]]:
    rows: list[tuple[str, str, str, str]] = []
    for path in closure_paths("src/"):
        rows.append(row("h4-src", path, REPO / path))
    for path in closure_paths("contracts/"):
        rows.append(row("h4-contracts", path, REPO / path))
    for path in LANE_CLOSURE:
        rows.append(row("lane-closure", path, REPO / path))
    if RUNTIME_A.is_dir():
        for dirpath, dirnames, filenames in os.walk(RUNTIME_A):
            dirnames.sort()
            for name in sorted(filenames):
                target = Path(dirpath) / name
                rows.append(row("runtime-a", str(target), target))
    else:
        rows.append(("runtime-a", str(RUNTIME_A), "MISSING", "-"))
    for target in RUNTIME_B_FILES:
        rows.append(row("runtime-b", str(target), target))
    return rows


def read_manifest(path: Path) -> dict[tuple[str, str], tuple[str, str]]:
    entries: dict[tuple[str, str], tuple[str, str]] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if not line:
            continue
        parts = line.split("\t")
        if len(parts) != 4:
            continue
        entries[(parts[0], parts[1])] = (parts[2], parts[3])
    return entries


def main() -> int:
    parser = argparse.ArgumentParser(description="the before/after manifest of the declared NL-011 scope")
    parser.add_argument("--out", default="", help="write the manifest here")
    parser.add_argument("--compare", nargs=2, metavar=("BEFORE", "AFTER"), default=None,
                        help="compare two manifests and report every difference")
    args = parser.parse_args()

    if args.compare:
        before_path, after_path = (Path(item) for item in args.compare)
        before = read_manifest(before_path)
        after = read_manifest(after_path)
        differences: list[str] = []
        for key in sorted(set(before) | set(after)):
            old = before.get(key)
            new = after.get(key)
            if old == new:
                continue
            differences.append(
                f"{key[0]}\t{key[1]}\t{old if old is not None else 'ABSENT'}"
                f"\t{new if new is not None else 'ABSENT'}")
        print(f"before: {before_path} ({len(before)} entries)")
        print(f"after:  {after_path} ({len(after)} entries)")
        print(f"identical: {len(before) == len(after) and not differences}")
        print(f"differences: {len(differences)}")
        for line in differences:
            print(f"DIFF\t{line}")
        return 0

    rows = build()
    if args.out:
        out = Path(args.out)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text("".join("\t".join(entry) + "\n" for entry in rows), encoding="utf-8")
        groups: dict[str, int] = {}
        for group, _path, _size, _sha in rows:
            groups[group] = groups.get(group, 0) + 1
        for group in sorted(groups):
            print(f"{group}: {groups[group]} paths")
        print(f"total: {len(rows)} paths")
        print(f"evidence: {out}")
        return 0
    for entry in rows:
        print("\t".join(entry))
    return 0


if __name__ == "__main__":
    sys.exit(main())
