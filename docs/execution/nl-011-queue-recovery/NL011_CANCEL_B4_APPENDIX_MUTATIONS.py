"""NL-011 B4 追加轮的变异证据：三个修复各自的负控。

每个变异只动生产文件的一处概念，把独审记录的那条缺陷放回去，然后跑：

* 聚焦用例文件（tests/app/JobCancelControl.test.tsx）——看对应的新定点用例变红；
* 修正判据的追加探针（NL011_CANCEL_B4_APPENDED_PROBE_CORRECTED.mjs）——看对应的
  检查变 true。

跑完立刻从磁盘上原有的字节恢复，并核对恢复后的 SHA 与基线相符。
"""
import hashlib
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
TARGET = ROOT / "src/app/observation/JobCancelControl.tsx"
LOG = Path(__file__).with_name("NL011_CANCEL_B4_APPENDIX_MUTATIONS.txt")
PROBE = ROOT / "docs/execution/nl-011-queue-recovery/NL011_CANCEL_B4_APPENDED_PROBE_CORRECTED.mjs"

MUTATIONS = [
    (
        "N1 the automatic round may take the channel back from a manual reconciliation "
        "that is waiting for it",
        [
            (
                """      const previousOperation = operationRef.current;
      if (previousOperation !== null) {
        previousOperation.release();
        previousOperation.controller.abort();
      }""",
                """      const previousOperation = operationRef.current;
      if (previousOperation !== null) {
        previousOperation.release();
      }""",
            ),
            (
                """      if (operationRef.current?.token !== operation.token) {
        const controller = new AbortController();
        controller.abort();
        const channel: ReadChannel = { token: {}, controller, sequence: 0 };
        return { channel, promise: Promise.resolve(null) };
      }
""",
                "",
            ),
        ],
    ),
    (
        "N2 the settled state of the outer observation is not kept with the Job it "
        "belongs to",
        [
            (
                """      recordsRef.current.set(key, { ...record, receipt, sequence: (sequenceRef.current += 1) });""",
                """      recordsRef.current.set(key, { ...record, sequence: (sequenceRef.current += 1) });""",
            ),
        ],
    ),
    (
        "N3 the reconciliations of two Jobs carry the same accessible name",
        [
            (
                """            const suffix = reconciliations.length === 1 ? "" : `（作业 ${record.job_id}）`;""",
                """            const suffix = "";""",
            ),
        ],
    ),
    (
        "N0 all three defects together — the state of the control before this round",
        [
            (
                """      const previousOperation = operationRef.current;
      if (previousOperation !== null) {
        previousOperation.release();
        previousOperation.controller.abort();
      }""",
                """      const previousOperation = operationRef.current;
      if (previousOperation !== null) {
        previousOperation.release();
      }""",
            ),
            (
                """      if (operationRef.current?.token !== operation.token) {
        const controller = new AbortController();
        controller.abort();
        const channel: ReadChannel = { token: {}, controller, sequence: 0 };
        return { channel, promise: Promise.resolve(null) };
      }
""",
                "",
            ),
            (
                """      recordsRef.current.set(key, { ...record, receipt, sequence: (sequenceRef.current += 1) });""",
                """      recordsRef.current.set(key, { ...record, sequence: (sequenceRef.current += 1) });""",
            ),
            (
                """            const suffix = reconciliations.length === 1 ? "" : `（作业 ${record.job_id}）`;""",
                """            const suffix = "";""",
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
        suite = subprocess.run(
            ["npx", "vitest", "run", "tests/app/JobCancelControl.test.tsx", "--maxWorkers=1"],
            cwd=ROOT, capture_output=True, text=True, timeout=900,
        )
        probe = subprocess.run(
            ["node", "--import", "tsx", str(PROBE)],
            cwd=ROOT, capture_output=True, text=True, timeout=300,
            env={**__import__("os").environ, "NODE_ENV": "development"},
        )
        TARGET.write_text(original, encoding="utf-8")
        tail = [row for row in suite.stdout.splitlines() if "Tests " in row]
        failed = [row.strip() for row in suite.stdout.splitlines() if row.strip().startswith("×")]
        lines.append("")
        lines.append(f"MUTATION {title}")
        lines.append(f"  mutated sha256 {mutated_sha}")
        lines.append(f"  suite exit {suite.returncode}")
        lines.extend(f"  {row}" for row in tail)
        lines.extend(f"  RED {row}" for row in failed)
        lines.append(f"  corrected probe exit {probe.returncode}")
        for row in probe.stdout.splitlines():
            lines.append(f"  probe {row}")
        for row in probe.stderr.splitlines()[:6]:
            lines.append(f"  probe stderr {row}")
    restored = digest(TARGET)
    lines.append("")
    lines.append(f"restored {restored}  matches baseline: {restored == baseline}")
    LOG.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines))
    return 0


if __name__ == "__main__":
    sys.exit(main())
