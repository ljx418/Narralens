import { EventEmitter } from "node:events";
import type { ChildProcess } from "node:child_process";
import { describe, expect, it } from "vitest";
import { awaitChildExit, NativeRenderError, requireSuccessfulRendererExit } from "../../../src/host/render/native-renderer.js";
import type { PinnedProcessIdentity } from "../../../src/host/render/native-renderer.js";
import type { PinnedSignalOutcome, PinnedSignalTarget } from "../../../src/host/render/pinned-signal.js";

/**
 * The lifecycle of a renderer's process.
 *
 * The child is fake and the process group is a function the test supplies, so the
 * lifecycle is checked without an encoder, a browser or a real signal. What matters is
 * the decision the renderer makes: a group that cannot be seen to end has to be
 * reported, because a process that may still be running may still write.
 *
 * A signal is never sent to a group number. Every send goes to one pinned process
 * through a handle that is proven to be that process, and this suite supplies that send
 * as a seam so it can see exactly which processes were addressed. The real refusals - a
 * reused number, a process that disappeared, a real descriptor - are exercised with REAL
 * processes in `tests/agent-driven/integration/render-process-attribution.test.ts`.
 */

class FakeChild extends EventEmitter {
  pid = 4242;
}

function asChild(child: FakeChild): ChildProcess {
  return child as unknown as ChildProcess;
}

const PINNED: PinnedProcessIdentity = { pid: 4242, pgid: 4242, sid: 4242, start_ticks: 987_654 };

/** The kernel still names exactly the process that was pinned. */
const stillThePinnedLeader = () => ({
  presence: "known" as const,
  identity: { pid: 4242, ppid: 1, pgid: 4242, sid: 4242, start_ticks: 987_654, state: "S" },
  reason: null,
});

/** A recorder of every process a send was addressed to. */
function recorder(): { readonly signals: string[]; readonly targets: PinnedSignalTarget[]; readonly send: (target: PinnedSignalTarget, signal: NodeJS.Signals) => PinnedSignalOutcome } {
  const signals: string[] = [];
  const targets: PinnedSignalTarget[] = [];
  return {
    signals,
    targets,
    send: (target, signal) => { targets.push(target); signals.push(signal); return "sent"; },
  };
}

describe("waiting for a renderer's process", () => {
  it("reports a child that ended by itself", async () => {
    const child = new FakeChild();
    setTimeout(() => { child.emit("close", 0, null); }, 5);

    const exited = await awaitChildExit(asChild(child), {
      signal: undefined,
      timeout_ms: 1000,
      group_exists: () => false,
      pinned: PINNED,
    });

    expect(exited.code).toBe(0);
    expect(exited.timedOut).toBe(false);
    expect(exited.group_settled).toBe(true);
  });

  it("reports a child that was stopped and whose group is gone", async () => {
    const child = new FakeChild();
    const controller = new AbortController();
    const sent = recorder();
    setTimeout(() => {
      controller.abort();
      setTimeout(() => { child.emit("close", null, "SIGTERM"); }, 5);
    }, 5);

    const exited = await awaitChildExit(asChild(child), {
      signal: controller.signal,
      timeout_ms: 1000,
      group_settle_timeout_ms: 200,
      group_exists: () => false,
      pinned: PINNED,
      observe_identity: stillThePinnedLeader,
      send_signal: sent.send,
    });

    expect(exited.group_settled).toBe(true);
    // The pinned process was signalled, and the escalation was cleared once it was gone.
    expect(sent.signals).toContain("SIGTERM");
    expect(sent.targets[0]).toEqual({ pid: 4242, start_ticks: 987_654 });
  });

  it("signals every member of the pinned group, each through its own handle", async () => {
    const child = new FakeChild();
    const controller = new AbortController();
    const sent = recorder();
    setTimeout(() => {
      controller.abort();
      setTimeout(() => { child.emit("close", null, "SIGTERM"); }, 5);
    }, 5);

    await awaitChildExit(asChild(child), {
      signal: controller.signal,
      timeout_ms: 1000,
      group_settle_timeout_ms: 200,
      group_exists: () => true,
      pinned: PINNED,
      observe_identity: stillThePinnedLeader,
      observe_group: () => ({
        presence: "known" as const,
        members: [
          { pid: 4242, ppid: 1, pgid: 4242, sid: 4242, start_ticks: 987_654, state: "S" },
          { pid: 4243, ppid: 4242, pgid: 4242, sid: 4242, start_ticks: 987_700, state: "S" },
          // A member of a foreign session is never ours to signal.
          { pid: 4244, ppid: 1, pgid: 4242, sid: 9999, start_ticks: 987_800, state: "S" },
        ],
        reason: null,
      }),
      send_signal: sent.send,
    });

    // Every process that was addressed is one of the pinned attempt's own, and the
    // foreign-session member never is. The count of rounds is not asserted: a group
    // that stays occupied may legitimately be addressed more than once.
    expect([...new Set(sent.targets.map((target) => target.pid))].sort()).toEqual([4242, 4243]);
    expect(sent.targets.every((target) => target.pid === 4242 || target.pid === 4243)).toBe(true);
    // The group never goes away, so this case waits out the production cancel grace
    // before the escalation confirms the unknown result. That is real wall-clock time,
    // and the suite must not depend on it fitting inside a default five second budget.
  }, 30_000);

  it("reports a group that is still there", async () => {
    const child = new FakeChild();
    const controller = new AbortController();
    setTimeout(() => {
      controller.abort();
      setTimeout(() => { child.emit("close", null, "SIGTERM"); }, 5);
    }, 5);

    const exited = await awaitChildExit(asChild(child), {
      signal: controller.signal,
      timeout_ms: 1000,
      group_settle_timeout_ms: 150,
      cancel_grace_ms: 5,
      // The group never goes away: something is still running.
      group_exists: () => true,
      pinned: PINNED,
      observe_identity: stillThePinnedLeader,
      send_signal: () => "sent",
    });

    expect(exited.group_settled).toBe(false);
  });

  it("reports a child that never ended", async () => {
    const child = new FakeChild();

    const exited = await awaitChildExit(asChild(child), {
      signal: undefined,
      timeout_ms: 50,
      group_settle_timeout_ms: 50,
      cancel_grace_ms: 5,
      group_exists: () => false,
      pinned: PINNED,
      observe_identity: stillThePinnedLeader,
      send_signal: () => "sent",
    });

    expect(exited.timedOut).toBe(true);
    expect(exited.group_settled).toBe(false);
    expect(child.listenerCount("close")).toBe(0);
  });

  it("escalates an unresponsive cancelled child then returns reconciliation", async () => {
    const child = new FakeChild();
    const controller = new AbortController();
    const sent = recorder();
    const pending = awaitChildExit(asChild(child), {
      signal: controller.signal, timeout_ms: 1000, cancel_grace_ms: 5,
      group_settle_timeout_ms: 20, group_exists: () => true,
      pinned: PINNED,
      observe_identity: stillThePinnedLeader,
      send_signal: sent.send,
    });
    controller.abort();
    const exited = await pending;
    expect(sent.signals).toEqual(["SIGTERM", "SIGKILL"]);
    expect(exited.group_settled).toBe(false);
    child.emit("close", 0, null); // A late close cannot turn unknown into success.
    expect(exited.group_settled).toBe(false);
  });

  it("never signals a process this Host could not pin", async () => {
    const child = new FakeChild();
    const controller = new AbortController();
    const sent = recorder();
    const pending = awaitChildExit(asChild(child), {
      signal: controller.signal, timeout_ms: 1000, cancel_grace_ms: 5,
      group_settle_timeout_ms: 20, group_exists: () => true,
      // No pin: nothing can be attributed to the process this Host spawned.
      send_signal: sent.send,
    });
    controller.abort();
    const exited = await pending;
    expect(sent.signals).toEqual([]);
    expect(exited.group_settled).toBe(false);
  });

  it("never signals once the leader's close was observed, even while the group is occupied", async () => {
    const child = new FakeChild();
    const controller = new AbortController();
    const sent = recorder();
    const pending = awaitChildExit(asChild(child), {
      signal: controller.signal, timeout_ms: 1000, cancel_grace_ms: 5,
      group_settle_timeout_ms: 40, group_exists: () => true,
      pinned: PINNED,
      observe_identity: stillThePinnedLeader,
      send_signal: sent.send,
    });
    controller.abort();
    // The leader closes while its group is still occupied: this Host no longer owns a
    // process it can prove it started, so it only watches.
    setTimeout(() => { child.emit("close", null, "SIGTERM"); }, 1);
    const exited = await pending;
    expect(sent.signals).toEqual(["SIGTERM"]);
    expect(exited.group_settled).toBe(false);
  });

  it("never signals a group whose leader the kernel no longer names as pinned", async () => {
    const child = new FakeChild();
    const controller = new AbortController();
    const sent = recorder();
    const pending = awaitChildExit(asChild(child), {
      signal: controller.signal, timeout_ms: 1000, cancel_grace_ms: 5,
      group_settle_timeout_ms: 20, group_exists: () => true,
      pinned: PINNED,
      // The number now belongs to a different process: the group number is not ours.
      observe_identity: () => ({
        presence: "known" as const,
        identity: { pid: 4242, ppid: 1, pgid: 4242, sid: 4242, start_ticks: 111_111, state: "S" },
        reason: null,
      }),
      send_signal: sent.send,
    });
    controller.abort();
    const exited = await pending;
    expect(sent.signals).toEqual([]);
    expect(exited.group_settled).toBe(false);
  });

  it("never signals a member batch when the leader changed during the group enumeration", async () => {
    const child = new FakeChild();
    const controller = new AbortController();
    const sent = recorder();
    let reads = 0;
    setTimeout(() => {
      controller.abort();
      setTimeout(() => { child.emit("close", null, "SIGTERM"); }, 5);
    }, 5);

    await awaitChildExit(asChild(child), {
      signal: controller.signal,
      timeout_ms: 1000,
      cancel_grace_ms: 5,
      group_settle_timeout_ms: 20,
      group_exists: () => true,
      pinned: PINNED,
      // The first read still names the pinned leader; the second - the one that happens
      // AFTER the group was enumerated - names a different process. The group number is
      // no longer ours, so the members that enumeration returned belong to somebody else.
      observe_identity: () => {
        reads += 1;
        return {
          presence: "known" as const,
          identity: {
            pid: 4242, ppid: 1, pgid: 4242, sid: 4242,
            start_ticks: reads === 1 ? 987_654 : 111_111,
            state: "S",
          },
          reason: null,
        };
      },
      observe_group: () => ({
        presence: "known" as const,
        members: [
          { pid: 4242, ppid: 1, pgid: 4242, sid: 4242, start_ticks: 987_654, state: "S" },
          { pid: 4243, ppid: 4242, pgid: 4242, sid: 4242, start_ticks: 987_700, state: "S" },
        ],
        reason: null,
      }),
      send_signal: sent.send,
    });

    // Neither the members nor the leader: a batch that cannot be attributed is not sent.
    expect(sent.targets).toEqual([]);
    expect(sent.signals).toEqual([]);
  });

  it("never signals a member batch when the leader ended during the group enumeration", async () => {
    const child = new FakeChild();
    const controller = new AbortController();
    const sent = recorder();
    let reads = 0;
    setTimeout(() => {
      controller.abort();
      setTimeout(() => { child.emit("close", null, "SIGTERM"); }, 5);
    }, 5);

    await awaitChildExit(asChild(child), {
      signal: controller.signal,
      timeout_ms: 1000,
      cancel_grace_ms: 5,
      group_settle_timeout_ms: 20,
      group_exists: () => true,
      pinned: PINNED,
      observe_identity: () => {
        reads += 1;
        return reads === 1
          ? {
            presence: "known" as const,
            identity: { pid: 4242, ppid: 1, pgid: 4242, sid: 4242, start_ticks: 987_654, state: "S" },
            reason: null,
          }
          : { presence: "gone" as const, identity: null, reason: null };
      },
      observe_group: () => ({
        presence: "known" as const,
        members: [
          { pid: 4243, ppid: 4242, pgid: 4242, sid: 4242, start_ticks: 987_700, state: "S" },
        ],
        reason: null,
      }),
      send_signal: sent.send,
    });

    expect(sent.targets).toEqual([]);
    expect(sent.signals).toEqual([]);
  });

  it("rejects a successful response when descendants remain or the exit failed", () => {
    let failure: unknown;
    try {
      requireSuccessfulRendererExit({ code: 0, signal: null, timedOut: false, group_settled: false });
    } catch (error) { failure = error; }
    expect(failure).toBeInstanceOf(NativeRenderError);
    expect((failure as NativeRenderError).group_settled).toBe(false);
    expect(() => requireSuccessfulRendererExit({ code: 1, signal: null, timedOut: false, group_settled: true }))
      .toThrow(/exit successfully/);
  });
});
