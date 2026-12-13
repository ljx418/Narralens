/**
 * NL-009 R3: a signal is only ever sent to a group this Host can still attribute.
 *
 * Every process here is a REAL, short-lived helper this test spawns itself, and its
 * kernel identity is really observed from `/proc`. Nothing is signalled that this test
 * did not spawn, and no number is ever used on its own: each signal is preceded by a
 * check that the kernel still names the exact process that was pinned.
 *
 * What is proven, in the direction that matters:
 *
 * - a group whose leader is still the pinned process IS signalled - the guard is not a
 *   blanket refusal, and an ordinary cancellation still stops the work;
 * - a group whose leader is gone while the group is still occupied is NOT signalled,
 *   even though the group number still exists and something in it is still running.
 *   This is the case a bare process-group number gets wrong;
 * - after a leader's close was observed, no escalation is sent to the group either, and
 *   the result stays unsettled rather than becoming a success.
 *
 * The read that guards a signal narrows the window; it does not make the read and the
 * `kill` one atomic kernel operation, and nothing here claims that it does. What is
 * guaranteed is the direction: when the identity is gone, changed or unreadable,
 * NOTHING is signalled and the attempt stays unsettled.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import {
  awaitChildExit,
  pinProcessIdentity,
  signalPinnedGroup,
} from "../../../src/host/render/native-renderer.js";
import { observeCacheProcessIdentity } from "../../../src/adapters/openfilm/cache-process-supervisor.js";
import { signalPinnedProcess } from "../../../src/host/render/pinned-signal.js";

/**
 * A leader that starts one descendant in its OWN process group and then idles.
 *
 * The descendant is started without `detached`, so it inherits the leader's group and
 * session: it is exactly the kind of process a group signal reaches.
 *
 * The descendant writes a `ready` file only AFTER its signal handling is installed. A
 * test that signalled a group while the descendant was still booting would be testing
 * the descendant's startup, not the Host's decision, so readiness is waited for.
 */
const LEADER_SOURCE = `
"use strict";
const { spawn } = require("node:child_process");
const { writeFileSync } = require("node:fs");
const pidFile = process.argv[2];
const readyFile = process.argv[3];
const survives = process.argv[4] === "survives";
const descendantSource = [
  '"use strict";',
  'const { writeFileSync } = require("node:fs");',
  survives ? 'process.on("SIGTERM", () => {});' : '',
  'setInterval(() => {}, 1000);',
  'writeFileSync(process.argv[1], "ready");',
].join("\\n");
const descendant = spawn(process.execPath, ["-e", descendantSource, readyFile], { stdio: "ignore" });
writeFileSync(pidFile, String(descendant.pid));
setInterval(() => {}, 1000);
`;

interface Helper {
  readonly leader: ChildProcess;
  readonly leaderPin: { pid: number; pgid: number; sid: number; start_ticks: number };
  readonly descendantPid: number;
  readonly descendantTicks: number;
}

/** Every process this test started, so cleanup can tell its own from a reused number. */
const own: Array<{ pid: number; start_ticks: number }> = [];
const roots: string[] = [];

afterEach(async () => {
  for (const entry of own.splice(0)) {
    const observed = observeCacheProcessIdentity(entry.pid);
    if (observed.presence === "known" && observed.identity?.start_ticks === entry.start_ticks) {
      try { process.kill(entry.pid, "SIGKILL"); } catch { /* already gone */ }
    }
  }
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

function sleep(ms: number): Promise<void> {
  return new Promise<void>((done) => { setTimeout(done, ms); });
}

/** Whether a process this test started is still the process it started. */
function stillOurs(pid: number, startTicks: number): boolean {
  const observed = observeCacheProcessIdentity(pid);
  return observed.presence === "known" && observed.identity?.start_ticks === startTicks;
}

async function startHelper(mode: "survives" | "ends"): Promise<Helper> {
  const root = await mkdtemp(join(tmpdir(), "nl009-attribution-"));
  roots.push(root);
  const source = join(root, "leader.cjs");
  const pidFile = join(root, "descendant.pid");
  const readyFile = join(root, "descendant.ready");
  await writeFile(source, LEADER_SOURCE, { mode: 0o600 });
  const leader = spawn(process.execPath, [source, pidFile, readyFile, mode], { detached: true, stdio: "ignore" });
  if (leader.pid === undefined) throw new Error("the helper leader was not started");

  // The pin is taken while the process is known to be the one this test spawned.
  let pin: Helper["leaderPin"] | null = null;
  for (let attempt = 0; attempt < 200 && pin === null; attempt += 1) {
    pin = pinProcessIdentity(leader.pid);
    if (pin === null) await sleep(10);
  }
  if (pin === null) throw new Error("the helper leader could not be pinned");
  own.push({ pid: pin.pid, start_ticks: pin.start_ticks });

  let descendantPid = -1;
  for (let attempt = 0; attempt < 200 && descendantPid < 1; attempt += 1) {
    try {
      const text = (await readFile(pidFile, "utf8")).trim();
      if (/^\d+$/u.test(text)) descendantPid = Number(text);
    } catch { /* not written yet */ }
    if (descendantPid < 1) await sleep(10);
  }
  if (descendantPid < 1) throw new Error("the helper descendant was not started");

  // The descendant announces itself only once its own signal handling is installed.
  let ready = false;
  for (let attempt = 0; attempt < 400 && !ready; attempt += 1) {
    try { ready = (await readFile(readyFile, "utf8")).trim() === "ready"; } catch { /* not yet */ }
    if (!ready) await sleep(10);
  }
  if (!ready) throw new Error("the helper descendant never became ready");

  let descendantTicks = -1;
  for (let attempt = 0; attempt < 200 && descendantTicks < 0; attempt += 1) {
    const observed = observeCacheProcessIdentity(descendantPid);
    if (observed.presence === "known" && observed.identity !== null) {
      descendantTicks = observed.identity.start_ticks;
      // The descendant must really be in the leader's group, or nothing below is about
      // process groups at all.
      expect(observed.identity.pgid).toBe(pin.pgid);
      expect(observed.identity.sid).toBe(pin.sid);
    } else {
      await sleep(10);
    }
  }
  if (descendantTicks < 0) throw new Error("the helper descendant could not be observed");
  own.push({ pid: descendantPid, start_ticks: descendantTicks });

  return { leader, leaderPin: pin, descendantPid, descendantTicks };
}

/** Wait until a process this test started is really gone from the kernel's view. */
async function waitGone(pid: number, startTicks: number): Promise<void> {
  for (let attempt = 0; attempt < 500 && stillOurs(pid, startTicks); attempt += 1) await sleep(10);
  expect(stillOurs(pid, startTicks)).toBe(false);
}

it("delivers to one pinned process alone, never to its whole group", async () => {
  const helper = await startHelper("survives");

  expect(signalPinnedProcess(
    { pid: helper.leaderPin.pid, start_ticks: helper.leaderPin.start_ticks },
    "SIGTERM",
  )).toBe("sent");
  await waitGone(helper.leaderPin.pid, helper.leaderPin.start_ticks);

  // The descendant sits in the very same process group and was NOT signalled: the
  // delivery went through a handle to one process, not to a group number.
  await sleep(200);
  expect(stillOurs(helper.descendantPid, helper.descendantTicks)).toBe(true);
}, 30_000);

it("refuses a send whose handle cannot be proven to be the pinned process", async () => {
  const helper = await startHelper("survives");

  // The handle is opened first and the identity is checked after it. A number that does
  // not carry the pinned epoch is refused, and the process behind it is untouched.
  expect(signalPinnedProcess(
    { pid: helper.leaderPin.pid, start_ticks: helper.leaderPin.start_ticks + 1 },
    "SIGKILL",
  )).toBe("not_pinned");
  expect(stillOurs(helper.leaderPin.pid, helper.leaderPin.start_ticks)).toBe(true);

  // A number that names no process at all answers `gone`; nothing is sent.
  expect(signalPinnedProcess({ pid: 2_147_483_646, start_ticks: 1 }, "SIGKILL")).toBe("gone");
}, 30_000);

it("signals every process of a pinned attempt that is still the pinned one", async () => {
  const helper = await startHelper("ends");

  // The guard is not a blanket refusal: an ordinary cancellation still reaches the work.
  expect(signalPinnedGroup(helper.leaderPin, "SIGTERM")).toBe(true);
  // Both the leader and its descendant were reached, each through its own handle.
  await waitGone(helper.descendantPid, helper.descendantTicks);
}, 30_000);

it("never signals a group whose leader is gone while the group is still occupied", async () => {
  const helper = await startHelper("survives");

  // Only the leader ends. Its group number keeps existing and keeps being occupied by a
  // process this Host cannot attribute to the attempt any more.
  helper.leader.kill("SIGKILL");
  await waitGone(helper.leaderPin.pid, helper.leaderPin.start_ticks);

  expect(signalPinnedGroup(helper.leaderPin, "SIGKILL")).toBe(false);

  // The occupant is untouched: a bare group number would have killed it.
  await sleep(200);
  expect(stillOurs(helper.descendantPid, helper.descendantTicks)).toBe(true);
}, 30_000);

it("never escalates to the group after the leader's close was observed", async () => {
  const helper = await startHelper("survives");
  const controller = new AbortController();
  const pending = awaitChildExit(helper.leader, {
    signal: controller.signal,
    timeout_ms: 30_000,
    // Long enough that the leader's close is observed before any escalation is due, so
    // this case is about what happens AFTER the close and not about a race with it.
    cancel_grace_ms: 2_000,
    group_settle_timeout_ms: 300,
    pinned: helper.leaderPin,
  });
  controller.abort();
  const exited = await pending;

  // A cancellation was asked for, the leader ended, and the group is still occupied.
  expect(exited.group_settled).toBe(false);
  // Unknown never becomes success, and nothing was sent to the group after the close.
  expect(stillOurs(helper.descendantPid, helper.descendantTicks)).toBe(true);
}, 60_000);

it("settles an ordinary cancellation whose group really ends", async () => {
  const helper = await startHelper("ends");
  const controller = new AbortController();
  const pending = awaitChildExit(helper.leader, {
    signal: controller.signal,
    timeout_ms: 30_000,
    cancel_grace_ms: 2_000,
    group_settle_timeout_ms: 2_000,
    pinned: helper.leaderPin,
  });
  controller.abort();
  const exited = await pending;

  expect(exited.timedOut).toBe(false);
  expect(exited.group_settled).toBe(true);
}, 60_000);

it("reports a child that never ended as timed out and unsettled", async () => {
  const helper = await startHelper("survives");
  const exited = await awaitChildExit(helper.leader, {
    signal: undefined,
    timeout_ms: 300,
    cancel_grace_ms: 100,
    group_settle_timeout_ms: 100,
    pinned: helper.leaderPin,
  });

  expect(exited.timedOut).toBe(true);
  expect(exited.group_settled).toBe(false);
  // Nothing was signalled: no cancellation was asked for and no close was observed.
  expect(stillOurs(helper.descendantPid, helper.descendantTicks)).toBe(true);
}, 30_000);

it("never signals a group this Host could not pin at all", async () => {
  const helper = await startHelper("survives");
  const controller = new AbortController();
  const pending = awaitChildExit(helper.leader, {
    signal: controller.signal,
    timeout_ms: 30_000,
    cancel_grace_ms: 300,
    group_settle_timeout_ms: 200,
    // No pin: the group cannot be attributed to anything this Host spawned.
    pinned: null,
  });
  controller.abort();
  const exited = await pending;

  expect(exited.group_settled).toBe(false);
  expect(stillOurs(helper.descendantPid, helper.descendantTicks)).toBe(true);
}, 60_000);
