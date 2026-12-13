#!/usr/bin/env python3
"""Capture NL-011 H5 scope membership and per-file byte fingerprints.

This helper writes only beneath round11-evidence, outside the declared H5 scope.
"""
from __future__ import annotations

import hashlib
import importlib.util
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
EVIDENCE = Path(__file__).resolve().parent
FREEZE = ROOT / "docs/execution/nl-011-queue-recovery/nl011-v2-freeze.ts"
PREP = ROOT / "docs/execution/nl-011-queue-recovery/nl011-v2-prep-coherence.py"
COPY_ROOTS = (
    "src",
    "contracts",
    "tools",
    "fixtures",
    "tests/fixtures",
    "docs/agent-driven-v1/cp-a0",
    "package.json",
    "tsconfig.json",
    "pnpm-lock.yaml",
)


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def required_paths() -> list[str]:
    spec = importlib.util.spec_from_file_location("h5_prep", PREP)
    if spec is None or spec.loader is None:
        raise RuntimeError("could not load H5 coherence helper")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.load_required_paths(FREEZE)


def scope_paths(required: list[str]) -> list[str]:
    paths: set[str] = set(required)
    for root_text in COPY_ROOTS:
        root = ROOT / root_text
        if root.is_file() or root.is_symlink():
            paths.add(root_text)
        elif root.is_dir():
            for path in root.rglob("*"):
                if path.is_file() or path.is_symlink():
                    paths.add(path.relative_to(ROOT).as_posix())
    return sorted(paths)


def main() -> int:
    if len(sys.argv) != 2 or sys.argv[1] not in ("define", "open", "close", "post-mutation"):
        print("usage: make-scope-snapshot.py define|open|close|post-mutation", file=sys.stderr)
        return 2
    phase = sys.argv[1]
    required = required_paths()
    paths = scope_paths(required)
    definition = [
        "NL-011 H5 scope definition R1",
        "COPY_ROOTS (recursive files):",
        *[f"  {path}" for path in COPY_ROOTS],
        "REQUIRED_CLOSURE_FILES (exact list from nl011-v2-freeze.ts):",
        *[f"  {path}" for path in required],
        "dependency-tree rule: package.json and pnpm-lock.yaml hashes are in this manifest; prepared dependency-tree audit is deferred to candidate preparation",
        "",
    ]
    definition_path = EVIDENCE / "scope-definition.txt"
    definition_path.write_text("\n".join(definition), encoding="utf-8")

    if phase == "define":
        print(f"scope_paths={len(paths)}")
        print(f"closure_paths={len(required)}")
        print(f"scope_definition_sha256={sha(definition_path.read_bytes())}")
        return 0

    status_args = ["git", "-C", str(ROOT), "status", "--porcelain", "--untracked-files=all", "--", *COPY_ROOTS, *required]
    status = subprocess.run(status_args, check=False, capture_output=True)
    if status.returncode != 0:
        sys.stderr.write(status.stderr.decode("utf-8", errors="replace"))
        return 2
    (EVIDENCE / f"window-{phase}-status.txt").write_bytes(status.stdout)

    rows = ["group\tpath\tbytes\tsha256"]
    required_set = set(required)
    for rel in paths:
        path = ROOT / rel
        if not path.exists() and not path.is_symlink():
            rows.append(f"missing\t{rel}\tMISSING\tMISSING")
            continue
        if path.is_symlink():
            content = os.readlink(path).encode("utf-8", errors="surrogateescape")
        else:
            content = path.read_bytes()
        group = "closure" if rel in required_set else ("src" if rel.startswith("src/") else "copy-roots")
        rows.append(f"{group}\t{rel}\t{len(content)}\t{sha(content)}")
    manifest = "\n".join(rows) + "\n"
    (EVIDENCE / f"scope-manifest-{phase}.tsv").write_text(manifest, encoding="utf-8")
    print(f"phase={phase}")
    print(f"scope_paths={len(paths)}")
    print(f"closure_paths={len(required)}")
    print(f"scope_definition_sha256={sha(definition_path.read_bytes())}")
    print(f"status_exit={status.returncode}")
    print(f"status_bytes={len(status.stdout)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
