import type { DatabaseSync } from "node:sqlite";
import { isSqliteBusyError } from "../media-admission.js";

/**
 * The start-up seam of the one database (NL-011 · the DDL that preceded the busy
 * timeout).
 *
 * Opening a database is a sequence of statements, and some of them take a lock: the
 * `CREATE TABLE` of the migration store, the switch to WAL, the tables of the store
 * itself. A second process that opens the SAME file at the same moment runs into the
 * first one's locks, and SQLite answers `SQLITE_BUSY` — "database is locked" — unless
 * the connection carries a busy timeout, or the statement is retried.
 *
 * Two facts about SQLite decide how this seam is built:
 *
 *   · **the busy timeout is per connection, and it only protects the statements that
 *     come after it.** A connection that configures it last has no protection at all
 *     while its first `CREATE TABLE` runs — which is exactly the window in which two
 *     Hosts cold-starting the same file collide. So the timeout is configured FIRST,
 *     before any statement that may take a lock.
 *   · **a change of the journal mode never runs SQLite's busy handler.** The switch to
 *     WAL needs an exclusive lock, and it fails at once — without waiting — when another
 *     connection holds one. So that one statement is retried, inside a bound, and only
 *     while the answer is "busy".
 *
 * The retry is narrow on purpose: it recognises SQLite's busy answers — through the one
 * helper this project already has — and nothing else. A corrupt file, a read-only
 * database, a missing table, a constraint violation or a syntax error is not a
 * contention. It is never waited for, never retried and never swallowed: it is raised at
 * once, exactly as it was raised before.
 */

/**
 * The bounded busy timeout this project already used.
 *
 * It is the same number the connection has always been given; what changed is WHEN it
 * is given. Five seconds is long enough for the short write transactions of a start-up
 * and short enough that a genuine deadlock is still reported as a failure.
 */
export const STARTUP_BUSY_TIMEOUT_MS = 5_000;

/**
 * Waits without spinning and without touching the event loop.
 *
 * The seam is synchronous — `node:sqlite` is — so the wait has to be synchronous too.
 */
function waitMs(ms: number): void {
  const signal = new Int32Array(new SharedArrayBuffer(4));
  Atomics.wait(signal, 0, 0, ms);
}

/**
 * Runs `work`, and retries it ONLY while SQLite says the database is busy.
 *
 * The bound is the point: the seam may wait for the other process, but it may not wait
 * forever. When the bound is reached the last error is raised unchanged — a busy answer
 * that never clears is a failure, and it is reported as the failure it is.
 *
 * Every other error is raised at once, on the first attempt. Nothing is swallowed: work
 * that throws for any other reason throws for exactly the same reason as before.
 */
export function withBusyOnlyRetry<T>(
  work: () => T,
  options: { readonly attempts?: number; readonly delayMs?: number } = {},
): T {
  const attempts = Math.max(1, options.attempts ?? 20);
  const delayMs = Math.max(0, options.delayMs ?? 50);
  for (let attempt = 1; ; attempt += 1) {
    try {
      return work();
    } catch (error) {
      if (attempt >= attempts || !isSqliteBusyError(error)) throw error;
      waitMs(delayMs);
    }
  }
}

/**
 * Prepares a freshly opened connection for the statements that follow.
 *
 * The order is the whole point:
 *
 *   1. **the busy timeout** — first, so that every statement below may wait for the
 *      other connection instead of failing;
 *   2. **the journal mode** — the one statement whose lock SQLite does not make the
 *      busy handler wait for, so it is retried inside a bound while the answer is busy;
 *   3. **the foreign keys** — a setting of this connection, and it takes no lock.
 *
 * The WAL switch is retried and not merely waited for, because SQLite answers a busy
 * journal-mode change immediately: waiting is the busy handler's job, and SQLite does
 * not call it here.
 */
export function prepareStartupConnection(db: DatabaseSync): void {
  db.exec(`PRAGMA busy_timeout=${STARTUP_BUSY_TIMEOUT_MS};`);
  withBusyOnlyRetry(() => { db.exec("PRAGMA journal_mode=WAL;"); });
  db.exec("PRAGMA foreign_keys=ON;");
}

/**
 * Runs `work` inside the ONE write transaction of the start-up.
 *
 * The schema of a database is decided once, and two processes that open the same file at
 * the same moment must not decide it twice: the check for a missing column and the
 * statement that adds it have to be ONE decision, and the write lock is what makes it
 * one. A process that finds the column already there does not add it again.
 *
 * It is deliberately NOT the store's own `atomic()`:
 *
 *   · `atomic()` is the **runtime** transaction of the store, and the first
 *     initialization of the media budget — the decision the A7/A9 cases race — has to
 *     stay the first call to it, so that the hook those cases install still fires
 *     there and nowhere earlier;
 *   · the two statements that follow the schema each open a transaction of their own
 *     (the job-kind migration and the budget initialization), so they run AFTER this one
 *     has been closed. A transaction inside a transaction is refused by SQLite, and it
 *     would deadlock the two processes this seam exists to serialize.
 *
 * The transaction is rolled back when `work` throws, so a start-up that fails leaves the
 * database exactly as it found it, and the original error is raised unchanged.
 */
export function withStartupTransaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    try { db.exec("ROLLBACK"); } catch { /* the transaction is already gone */ }
    throw error;
  }
}
