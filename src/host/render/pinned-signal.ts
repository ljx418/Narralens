/**
 * Sending a signal to a process this Host pinned, through a process descriptor.
 *
 * A number is not an identity. Between the read of `/proc/<pid>/stat` and the `kill`,
 * the process that number named may have ended and the number may already belong to
 * somebody else. Reading again immediately before the signal narrows that window; it
 * does not close it, and a send that follows a read is still a send to a NUMBER.
 *
 * What closes it is a process descriptor: `pidfd_open` returns a handle to one specific
 * process, and `pidfd_send_signal` delivers to that handle and to nothing else. The
 * handle is opened FIRST and the identity is read SECOND, so a match proves the handle
 * names the pinned process - see `pidfd-signal.py` for the full argument.
 *
 * Node has no process-descriptor API, so the descriptor work happens in a short helper
 * process. Python is not a new dependency of this Host: the cache custodian
 * (`src/adapters/openfilm/cache-process-custodian.py`) already runs it.
 *
 * Every refusal here answers the same thing: nothing was sent.
 */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** One process this Host has pinned, by number AND by the epoch it was pinned at. */
export interface PinnedSignalTarget {
  readonly pid: number;
  readonly start_ticks: number;
}

/**
 * What happened to one send.
 *
 * - `sent` - the signal was delivered through a handle proven to be the pinned process.
 * - `gone` - the process no longer exists; nothing was sent and nothing was wrong.
 * - `not_pinned` - the number now names a different process; nothing was sent.
 * - `unsupported` - this platform offers no process descriptors; nothing was sent.
 * - `failed` - the send was attempted and did not happen; nothing was sent.
 */
export type PinnedSignalOutcome = "sent" | "gone" | "not_pinned" | "unsupported" | "failed";

const SCRIPT = fileURLToPath(new URL("./pidfd-signal.py", import.meta.url));

/** The absolute path of the helper that does the descriptor work. */
export function pidfdSignalPath(): string {
  return SCRIPT;
}

/**
 * Send one signal to one pinned process.
 *
 * The result is never an exception and never a guess: a caller that cannot prove a send
 * must be able to treat it as "nothing was sent" and keep its own result unsettled.
 */
export function signalPinnedProcess(target: PinnedSignalTarget, signal: NodeJS.Signals | string): PinnedSignalOutcome {
  if (process.platform !== "linux") return "unsupported";
  if (!Number.isSafeInteger(target.pid) || target.pid < 1) return "gone";
  if (!Number.isSafeInteger(target.start_ticks) || target.start_ticks < 0) return "not_pinned";
  try {
    const result = spawnSync("python3", ["-I", SCRIPT, String(target.pid), String(target.start_ticks), String(signal)], {
      timeout: 15_000,
      windowsHide: true,
      stdio: ["ignore", "ignore", "pipe"],
    });
    if (result.error !== undefined) return "unsupported";
    switch (result.status) {
      case 0: return "sent";
      case 3: return "gone";
      case 4: return "not_pinned";
      case 6: return "unsupported";
      default: return "failed";
    }
  } catch {
    return "unsupported";
  }
}
