import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { RevisionStore } from "../../src/host/projects/revision-store.js";

/**
 * A second process that opens one database at a MOMENT both processes agreed on, and
 * that can be ORDERED against the other one.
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
 * ## The forced race
 *
 * A race that is merely *likely* proves nothing, so this fixture can also put the two
 * processes at the same point. The hook lives HERE, in the test process: it patches the
 * SQLite binding of this process and never the production code.
 *
 * Two rendezvous points:
 *
 *   · **before the lock** — the first statement of the connection waits for the other
 *     process, so the two of them really contend for the write lock;
 *   · **after the column read** — a process that has really read
 *     `PRAGMA table_info(project_state)` waits for the other one to have read it too,
 *     before either of them acts on the answer. That is the window in which two
 *     processes used to see the same missing column and both add it.
 *
 * The second rendezvous is used **only when the connection holds no write lock**. A
 * barrier inside the lock would deadlock: the holder waits for the other process, and
 * the other process waits for the lock. So the hook is used exactly where it cannot
 * deadlock — which is also the difference between the two versions of the start-up: the
 * old one read the columns outside any transaction, the new one reads them inside it.
 *
 * The output is one JSON line per step; the last line is the answer:
 *
 *   {"ready":true}
 *   {"ok":true,"capacity":2}                    the record holds this budget
 *   {"ok":false,"error":"HOST_MEDIA_..."}       the declaration contradicted the record
 *   {"ok":false,"error":"duplicate column ..."} the two processes raced for one column
 *
 * Usage: `startup-race-initializer.ts <database path> <declared capacity> <gate path> <open at epoch ms> <barrier prefix>`
 */

const [dbPath, declared, gatePath, openAtRaw, barrierPrefix] = process.argv.slice(2);
if (dbPath === undefined || declared === undefined || gatePath === undefined
  || openAtRaw === undefined || barrierPrefix === undefined) {
  throw new Error("the race initializer needs a database path, a declared capacity, a gate path, a moment and a barrier prefix");
}

/** Sleeps without spinning the CPU and without touching the event loop. */
function waitMs(ms: number): void {
  const signal = new Int32Array(new SharedArrayBuffer(4));
  Atomics.wait(signal, 0, 0, ms);
}

/** How many processes take part in a rendezvous. */
const PARTIES = 2;

/**
 * Waits for the other process to reach the same point.
 *
 * The rendezvous is a file: every process appends its arrival and waits until the file
 * carries both arrivals. It is a real wait between two real processes — nothing here
 * replaces what SQLite answers.
 */
function rendezvous(label: string): void {
  const path = `${barrierPrefix}.${label}`;
  appendFileSync(path, `${process.pid}\n`);
  const deadline = Date.now() + 60_000;
  for (;;) {
    const arrivals = readFileSync(path, "utf8").split("\n").filter((line) => line.trim() !== "").length;
    if (arrivals >= PARTIES) return;
    if (Date.now() > deadline) throw new Error(`the ${label} rendezvous never completed`);
    waitMs(2);
  }
}

// ── the hook: this process's SQLite binding, and nothing else ──────────────────────────

interface HookedStatement {
  all: (...args: unknown[]) => unknown[];
  get: (...args: unknown[]) => unknown;
  run: (...args: unknown[]) => unknown;
}

const binding = DatabaseSync.prototype as unknown as {
  exec: (sql: string, ...rest: unknown[]) => unknown;
  prepare: (sql: string, ...rest: unknown[]) => unknown;
};
const originalExec = binding.exec;
const originalPrepare = binding.prepare;

/** Whether this connection has opened a transaction of its own. */
let holdsWriteLock = false;
/** Whether the first statement of this connection has run yet. */
let firstStatement = true;

binding.exec = function (this: DatabaseSync, sql: string, ...rest: unknown[]): unknown {
  if (/^\s*BEGIN\b/iu.test(sql)) holdsWriteLock = true;
  if (firstStatement) {
    firstStatement = false;
    rendezvous("before-lock");
  }
  return (originalExec as (this: DatabaseSync, sql: string, ...rest: unknown[]) => unknown)
    .call(this, sql, ...rest);
};

binding.prepare = function (this: DatabaseSync, sql: string, ...rest: unknown[]): unknown {
  const statement = originalPrepare.call(this, sql, ...rest) as HookedStatement;
  if (holdsWriteLock) return statement;
  if (!/PRAGMA\s+table_info\s*\(\s*project_state\s*\)/iu.test(sql)) return statement;
  // The read really happened; the other process has to have read it too before this one
  // acts on the answer.
  return {
    all: (...args: unknown[]) => {
      const rows = statement.all(...args);
      rendezvous("after-column-read");
      return rows;
    },
    get: (...args: unknown[]) => statement.get(...args),
    run: (...args: unknown[]) => statement.run(...args),
  };
};

// ── the process ────────────────────────────────────────────────────────────────────────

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
