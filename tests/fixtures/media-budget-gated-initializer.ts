import { existsSync } from "node:fs";
import { RevisionStore } from "../../src/host/projects/revision-store.js";

/**
 * A second process that opens one database at a MOMENT both processes agreed on.
 *
 * The budget belongs to the database, so the moment a second process opens the same file
 * it has to agree with the record the first one wrote. This fixture is that second
 * process, and it is gated so that the two of them really collide:
 *
 *   1. it prints `{"ready":true}` once the store is LOADED — the module is in memory, but
 *      the database is not open yet, so the "preload" is done and the file is untouched;
 *   2. it waits for the gate file to appear, which the parent creates only after BOTH
 *      processes have said they are ready;
 *   3. it waits for the shared moment the parent named, so the two openings are not
 *      merely "close together" but land in the same millisecond;
 *   4. it opens the store and prints what the database answered.
 *
 * The output is one JSON line per step; the last line is the answer:
 *
 *   {"ready":true}
 *   {"ok":true,"capacity":3}                 the record holds this budget
 *   {"ok":false,"error":"HOST_MEDIA_..."}     the declaration contradicted the record
 *   {"ok":false,"error":"database is locked"} the start-up lost a lock it did not wait for
 *
 * Usage: `media-budget-gated-initializer.ts <database path> <declared capacity> <gate path> <open at epoch ms>`
 */

const [dbPath, declared, gatePath, openAtRaw] = process.argv.slice(2);
if (dbPath === undefined || declared === undefined || gatePath === undefined || openAtRaw === undefined) {
  throw new Error("the gated initializer needs a database path, a declared capacity, a gate path and a moment");
}

/** Sleeps without spinning the CPU and without touching the event loop. */
function waitMs(ms: number): void {
  const signal = new Int32Array(new SharedArrayBuffer(4));
  Atomics.wait(signal, 0, 0, ms);
}

// 1. THE PRELOAD IS DONE: the store is loaded, the database is not open yet.
process.stdout.write(`${JSON.stringify({ ready: true })}\n`);

// 2. THE GATE: the parent opens it once both processes are ready.
const gateDeadline = Date.now() + 60_000;
while (!existsSync(gatePath)) {
  if (Date.now() > gateDeadline) throw new Error("the gate never opened");
  waitMs(2);
}

// 3. THE SHARED MOMENT: both openings land here.
const openAt = Number(openAtRaw);
while (Date.now() < openAt) waitMs(1);

// 4. THE OPENING.
try {
  const revisions = new RevisionStore(dbPath, { mediaCapacity: Number(declared) });
  process.stdout.write(`${JSON.stringify({ ok: true, capacity: revisions.mediaCapacity })}\n`);
  revisions.close();
} catch (error) {
  process.stdout.write(`${JSON.stringify({ ok: false, error: String(error) })}\n`);
}
