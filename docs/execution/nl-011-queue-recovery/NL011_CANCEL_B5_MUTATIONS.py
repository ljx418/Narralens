"""NL-011 B5 轮的变异证据：裁定落地的四条规则各自的负控。

每个变异只动生产文件（src/app/observation/JobCancelControl.tsx）的一处概念，把那条规则
放回去，然后跑：

* 聚焦用例文件（tests/app/JobCancelControl.test.tsx）——看对应的新定点用例变红；
* 本轮的冻结探针（NL011_CANCEL_B5_LEASE_ATTEMPT_PROBE.mjs）——看对应的判据被破坏。

跑完立刻从磁盘上原有的字节恢复，并核对恢复后的 SHA 与基线相符。

同一套概念可能被几道门同时守住（执行绑定就有四道），所以单点变异有时看不出差别：
这正是本脚本要如实记下来的东西 —— 哪个变异让哪条定点用例变红，哪个变异看不出来。
"""
import hashlib
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
TARGET = ROOT / "src/app/observation/JobCancelControl.tsx"
LOG = Path(__file__).with_name("NL011_CANCEL_B5_MUTATIONS.txt")
PROBE = ROOT / "docs/execution/nl-011-queue-recovery/NL011_CANCEL_B5_LEASE_ATTEMPT_PROBE.mjs"

ACCEPT_BINDING_CHECK = """    if (record !== undefined && !sameBinding(record.execution, receipt.execution)) return false;
"""

OPERATION_KEY = """const operationKey = (
  project_id: string,
  job_id: string,
  execution: ExecutionBinding | null,
): string => JSON.stringify([project_id, job_id, bindingKey(execution)]);
"""

OPERATION_KEY_WITHOUT_BINDING = """const operationKey = (
  project_id: string,
  job_id: string,
  execution: ExecutionBinding | null,
): string => JSON.stringify([project_id, job_id]);
"""

READBACK_BINDING_CHECK = """    if (!sameBinding(read.execution, receipt.execution)) break;
"""

RECONCILE_BINDING_CHECK = """      if (!sameBinding(read.execution, record.execution)) return;
"""

ADOPT_BINDING_CHECK = """    if (!sameBinding(receipt.execution, subject.execution)) continue;
"""

LEASE_CHECK = """    if (record !== undefined && receipt.attempt < record.attempt) return false;
"""

EFFECT_LEASE_RULES = """      if (receipt.attempt === record.attempt) {
        // A settled state that is already known for this lease stays as it is.
        if (record.receipt !== null && SETTLED_JOB_STATES.has(record.receipt.state)) continue;
        // At the same lease, only a settled state is taken over the record's own fact.
        if (!SETTLED_JOB_STATES.has(receipt.state)) continue;
      }
"""

EFFECT_OLD_RULE = """      if (record.receipt !== null && SETTLED_JOB_STATES.has(record.receipt.state)) continue;
"""

EFFECT_LEASE_ANCHOR = """      // An older lease of the same Job does not speak for the lease this record is about.
      if (receipt.attempt < record.attempt) continue;
"""

EFFECT_SAME_LEASE_ONLY = """      if (receipt.attempt !== record.attempt) continue;
"""

# Each anchor is a named concept; a mutation lists the concepts it takes away.
ANCHORS = {
    "accept_binding_check": (ACCEPT_BINDING_CHECK, ""),
    "key_binding": (OPERATION_KEY, OPERATION_KEY_WITHOUT_BINDING),
    "readback_binding_check": (READBACK_BINDING_CHECK, ""),
    "reconcile_binding_check": (RECONCILE_BINDING_CHECK, ""),
    "adopt_binding_check": (ADOPT_BINDING_CHECK, ""),
    "lease_check": (LEASE_CHECK, ""),
    "effect_lease_rules": (EFFECT_LEASE_RULES, EFFECT_OLD_RULE),
    "effect_same_lease_only": (EFFECT_LEASE_ANCHOR, EFFECT_LEASE_ANCHOR + EFFECT_SAME_LEASE_ONLY),
}

MUTATIONS = [
    (
        "M1 the accept no longer requires the receipt to confirm the execution binding",
        ["accept_binding_check"],
    ),
    (
        "M1b the identity of the operation no longer carries the execution binding",
        ["key_binding"],
    ),
    (
        "M1c the control no longer separates execution bindings at all",
        [
            "key_binding",
            "accept_binding_check",
            "readback_binding_check",
            "reconcile_binding_check",
            "adopt_binding_check",
        ],
    ),
    (
        "M2 a receipt of an older lease of the same Job speaks for the operation",
        ["lease_check"],
    ),
    (
        "M3 a new lease of the same Job inherits the terminal state of the old one",
        ["effect_lease_rules"],
    ),
    (
        "M4 the outer observation may only speak for the same lease attempt",
        ["effect_same_lease_only"],
    ),
    (
        "M0 all four rules are gone — the behaviour of the control before this round",
        [
            "key_binding",
            "accept_binding_check",
            "readback_binding_check",
            "reconcile_binding_check",
            "adopt_binding_check",
            "lease_check",
            "effect_lease_rules",
            "effect_same_lease_only",
        ],
    ),
]


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def main() -> int:
    original = TARGET.read_text(encoding="utf-8")
    baseline = digest(TARGET)
    lines = [f"baseline {baseline}  {TARGET.name}"]
    for title, concepts in MUTATIONS:
        mutated = original
        broken = False
        for concept in concepts:
            old, new = ANCHORS[concept]
            if mutated.count(old) != 1:
                lines.append(f"SKIP {title}: the anchor of {concept} is not unique ({mutated.count(old)})")
                broken = True
                break
            mutated = mutated.replace(old, new)
        if broken:
            continue
        TARGET.write_text(mutated, encoding="utf-8")
        mutated_sha = digest(TARGET)
        try:
            suite = subprocess.run(
                ["npx", "vitest", "run", "tests/app/JobCancelControl.test.tsx", "--maxWorkers=1"],
                cwd=ROOT, capture_output=True, text=True, timeout=1800,
            )
            probe = subprocess.run(
                ["node", "--import", "tsx", str(PROBE)],
                cwd=ROOT, capture_output=True, text=True, timeout=600,
                env={**os.environ, "NODE_ENV": "development"},
            )
        finally:
            TARGET.write_text(original, encoding="utf-8")
        tail = [row for row in suite.stdout.splitlines() if "Tests " in row]
        failed = [row.strip() for row in suite.stdout.splitlines() if row.strip().startswith("×")]
        broken_facts = [row.strip() for row in probe.stdout.splitlines() if row.strip().startswith('"fact"')]
        lines.append("")
        lines.append(f"MUTATION {title}")
        lines.append(f"  concepts taken away {', '.join(concepts)}")
        lines.append(f"  mutated sha256 {mutated_sha}")
        lines.append(f"  suite exit {suite.returncode}")
        lines.extend(f"  {row}" for row in tail)
        lines.extend(f"  RED {row}" for row in failed)
        lines.append(f"  probe exit {probe.returncode}")
        lines.append(f"  probe broken facts {len(broken_facts)}")
        lines.extend(f"  probe broken {row}" for row in broken_facts)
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
