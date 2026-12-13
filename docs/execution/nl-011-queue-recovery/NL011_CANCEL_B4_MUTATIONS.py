"""NL-011 B4 · mutation evidence for the four repaired behaviours.

Each mutation touches one place of the production file (M1 touches the two lines that
form one concept: the controller of a mount), runs the focused suite and restores the
file from the bytes that were on disk before the mutation.
"""
import hashlib
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
TARGET = ROOT / "src/app/observation/JobCancelControl.tsx"
LOG = Path(__file__).with_name("NL011_CANCEL_B4_MUTATIONS.txt")

MUTATIONS = [
    (
        "M1 the controller of a mount is created once, so a replayed setup reuses the "
        "aborted controller of the first setup",
        [
            (
                """  const lifecycleRef = useRef<{ token: object; controller: AbortController } | null>(null);""",
                """  const lifecycleRef = useRef<{ token: object; controller: AbortController } | null>(null);
  const controllerRef = useRef<AbortController | null>(null);""",
            ),
            (
                """    const controller = new AbortController();
    lifecycleRef.current = { token: instance.token, controller };""",
                """    const controller = controllerRef.current ?? new AbortController();
    controllerRef.current = controller;
    lifecycleRef.current = { token: instance.token, controller };""",
            ),
        ],
    ),
    (
        "M2 the read deadline no longer aborts the transport",
        [
            (
                """          controller.abort();
          finish(null);""",
                """          finish(null);""",
            ),
        ],
    ),
    (
        "M3 a receipt may overwrite a proven terminal state and a newer fact",
        [
            (
                """    if (provenRef.current.has(key)) return false;
    const record = recordsRef.current.get(key);
    if (record !== undefined && sequence < record.sequence) return false;""",
                """    const record = recordsRef.current.get(key);""",
            ),
        ],
    ),
    (
        "M4 the scope change drops the records of the submitted Jobs",
        [
            (
                """    setReading(false);
    pending.current = null;""",
                """    setReading(false);
    pending.current = null;
    recordsRef.current = new Map();
    provenRef.current = new Map();
    latestRef.current = null;""",
            ),
        ],
    ),
    (
        "M5 a newer read does not take the channel from the older one",
        [
            (
                """      if (previous !== null) {
        previous.controller.abort();
        channelRef.current = null;
      }""",
                """      if (previous !== null) {
        channelRef.current = null;
      }""",
            ),
        ],
    ),
]


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main() -> int:
    original = TARGET.read_text(encoding="utf-8")
    baseline = digest(TARGET)
    lines = [f"baseline {baseline}  {TARGET.name}"]
    for title, edits in MUTATIONS:
        mutated = original
        broken = False
        for old, new in edits:
            if mutated.count(old) != 1:
                lines.append(f"SKIP {title}: the anchor is not unique ({mutated.count(old)})")
                broken = True
                break
            mutated = mutated.replace(old, new)
        if broken:
            continue
        TARGET.write_text(mutated, encoding="utf-8")
        mutated_sha = digest(TARGET)
        completed = subprocess.run(
            ["npx", "vitest", "run", "tests/app/JobCancelControl.test.tsx", "--maxWorkers=1"],
            cwd=ROOT, capture_output=True, text=True, timeout=900,
        )
        TARGET.write_text(original, encoding="utf-8")
        tail = [row for row in completed.stdout.splitlines() if "Tests " in row]
        failed = [row.strip() for row in completed.stdout.splitlines() if row.strip().startswith("×")]
        lines.append("")
        lines.append(f"MUTATION {title}")
        lines.append(f"  mutated sha256 {mutated_sha}")
        lines.append(f"  exit {completed.returncode}")
        lines.extend(f"  {row}" for row in tail)
        lines.extend(f"  RED {row}" for row in failed)
    restored = digest(TARGET)
    lines.append("")
    lines.append(f"restored {restored}  matches baseline: {restored == baseline}")
    LOG.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines))
    return 0


if __name__ == "__main__":
    sys.exit(main())
