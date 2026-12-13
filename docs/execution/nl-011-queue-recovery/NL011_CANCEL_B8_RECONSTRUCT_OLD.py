"""Rebuild the reviewed pre-change bytes of the cancel control from the current ones.

The B7 independent review recorded the SHA-256 of the production bytes it reviewed
(4780f5300c0887a583991c210509686a50cc10816490ec6b374551c6b4d57ea9). Those bytes were
an untracked file in the worktree, so this script reverses the B8 change on the current
file and prints the SHA of the result: a match proves the reconstruction is byte-exact
and lets anybody re-run the frozen red test against the reviewed bytes.

Usage: python3 -I NL011_CANCEL_B8_RECONSTRUCT_OLD.py <current-control.tsx> [<out.tsx>]
"""

import hashlib
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REVIEWED = "4780f5300c0887a583991c210509686a50cc10816490ec6b374551c6b4d57ea9"


def splice(source, start_marker, end_marker, replacement, what):
    start = source.index(start_marker)
    end = source.index(end_marker, start)
    print(what, "region", start, end)
    return source[:start] + replacement + source[end:]


def build(current):
    with open(os.path.join(HERE, "NL011_CANCEL_B8_OLD_INTERFACES.txt"), "r", encoding="utf-8") as handle:
        old_interfaces = handle.read()
    with open(os.path.join(HERE, "NL011_CANCEL_B8_OLD_RUNNER.txt"), "r", encoding="utf-8") as handle:
        old_runner = handle.read()

    text = current

    # 1 · the read channel / operation / runner interfaces.
    text = splice(
        text,
        "/**\n * The one read channel that may be in flight.",
        "\n\n/**\n * A wait that never outlives its observation.",
        old_interfaces.rstrip("\n"),
        "interfaces",
    )

    # 2 · the refs.
    text = text.replace(
        """  /** The one read channel that may be in flight: it knows which Job owns it. */
  const channelRef = useRef<ReadChannel | null>(null);
  /** The manual reconciliation that is in flight: the operator's own read. */
  const manualRef = useRef<ReadOperation | null>(null);
  /** The automatic read-back that is in flight: an operation owns all of its rounds. */
  const automaticRef = useRef<ReadOperation | null>(null);""",
        """  /** The one read channel that may be in flight. */
  const channelRef = useRef<ReadChannel | null>(null);
  /** The read operation that is in flight: an operation owns all of its rounds. */
  const operationRef = useRef<ReadOperation | null>(null);""",
    )

    # 3 · the runner and its operation factory.
    text = splice(
        text,
        "  /**\n   * A new reconciliation operation, bound to the lifecycle of the observation.",
        "\n  /** The operation this control is about: the one it last learned about. */",
        old_runner,
        "runner",
    )

    # 4 · the automatic read-back call site.
    text = text.replace(
        """      // The read-back is one operation: a manual reconciliation that takes the channel
      // gives this whole operation up, the delay before the next round included. An
      // automatic read-back never takes the channel away from the operator's own read:
      // it waits for that read to be over.
      const operation = runner.begin({ job_id: target.job_id, manual: false });""",
        """      // The read-back is one operation: a manual reconciliation that takes the channel
      // gives this whole operation up, the delay before the next round included.
      const operation = runner.begin();""",
    )

    # 5 · the manual reconciliation call site.
    text = text.replace(
        """      // A manual reconciliation is a new operation: the automatic read-back of the same
      // Job is given up entirely, and it never takes the channel back. It is the
      // operator's own read, so it keeps the channel until it is over.
      const operation = runner.begin({ job_id: record.job_id, manual: true });""",
        """      // A manual reconciliation is a new operation: the automatic read-back of the same
      // Job is given up entirely, and it never takes the channel back.
      const operation = runner.begin();""",
    )

    # 6 · the header bullet that documents the owned channel.
    text = text.replace(
        """ * - **The read channel is owned.** The one channel knows the Job it reads and the hand
 *   that asked for it. A manual reconciliation takes the channel from anything, because
 *   it is the operator's own read and the newest reconciliation is the one that speaks.
 *   A read-back that the control started by itself never takes it: it waits for the
 *   operator's read to be over and reads afterwards. One read at a time, and the late
 *   answer of one Job never interrupts the reconciliation of another Job of the same
 *   Run.
""",
        "",
    )

    return text


def main():
    current_path = sys.argv[1] if len(sys.argv) > 1 else "src/app/observation/JobCancelControl.tsx"
    out_path = sys.argv[2] if len(sys.argv) > 2 else "/tmp/JobCancelControl.b7-old.tsx"
    with open(current_path, "r", encoding="utf-8") as handle:
        current = handle.read()
    old = build(current)
    with open(out_path, "w", encoding="utf-8") as handle:
        handle.write(old)
    digest = hashlib.sha256(old.encode("utf-8")).hexdigest()
    print("reconstructed sha256", digest)
    print("reviewed     sha256", REVIEWED)
    print("byte-exact" if digest == REVIEWED else "MISMATCH")


if __name__ == "__main__":
    main()
