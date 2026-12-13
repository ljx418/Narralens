/**
 * A real, short-lived process group for the tests that are about process attribution.
 *
 * A leader starts one descendant in its OWN process group and then idles. The descendant
 * is started without `detached`, so it inherits the leader's group and session: it is
 * exactly the kind of process a group signal reaches.
 *
 * Two shapes:
 *
 * - `ends` - the descendant ends on SIGTERM, so a group that was signalled really goes
 *   quiet and an ordinary cancellation settles;
 * - `survives` - the descendant ignores SIGTERM, so a group that was NOT signalled is
 *   still occupied afterwards. That is what makes "nothing was sent" observable.
 *
 * The descendant writes a `ready` file only AFTER its own signal handling is installed:
 * a test that signalled a group while the descendant was still booting would be testing
 * the descendant's startup rather than the Host's decision.
 *
 * Nothing here signals anything. Cleanup only ever kills a process whose kernel identity
 * is still the one that was recorded.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect } from "vitest";
import { observeCacheProcessIdentity } from "../../../../src/adapters/openfilm/cache-process-supervisor.js";
import { pinProcessIdentity, type PinnedProcessIdentity } from "../../../../src/host/render/native-renderer.js";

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

export interface GroupHelper {
  readonly leader: ChildProcess;
  /** The identity pinned while the leader was known to be the process this test spawned. */
  readonly leaderPin: PinnedProcessIdentity;
  readonly descendantPid: number;
  readonly descendantTicks: number;
}

const own: Array<{ pid: number; start_ticks: number }> = [];
const roots: string[] = [];

export function sleep(ms: number): Promise<void> {
  return new Promise<void>((done) => { setTimeout(done, ms); });
}

/** Whether a process a test started is still the process it started. */
export function stillOurs(pid: number, startTicks: number): boolean {
  const observed = observeCacheProcessIdentity(pid);
  return observed.presence === "known" && observed.identity?.start_ticks === startTicks;
}

/** Wait until a process a test started is really gone from the kernel's view. */
export async function waitGone(pid: number, startTicks: number): Promise<void> {
  for (let attempt = 0; attempt < 500 && stillOurs(pid, startTicks); attempt += 1) await sleep(10);
  expect(stillOurs(pid, startTicks)).toBe(false);
}

export async function startGroupHelper(mode: "survives" | "ends"): Promise<GroupHelper> {
  const root = await mkdtemp(join(tmpdir(), "nl009-group-"));
  roots.push(root);
  const source = join(root, "leader.cjs");
  const pidFile = join(root, "descendant.pid");
  const readyFile = join(root, "descendant.ready");
  await writeFile(source, LEADER_SOURCE, { mode: 0o600 });
  const leader = spawn(process.execPath, [source, pidFile, readyFile, mode], { detached: true, stdio: "ignore" });
  if (leader.pid === undefined) throw new Error("the helper leader was not started");

  let pin: PinnedProcessIdentity | null = null;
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

/** End every helper this module started, and remove the temporary directories. */
export async function disposeGroupHelpers(): Promise<void> {
  for (const entry of own.splice(0)) {
    if (!stillOurs(entry.pid, entry.start_ticks)) continue;
    try { process.kill(entry.pid, "SIGKILL"); } catch { /* already gone */ }
  }
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
}
