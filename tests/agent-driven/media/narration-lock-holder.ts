import { DatabaseSync } from 'node:sqlite';

/** A SECOND PROCESS that holds the SQLite write lock for a bounded time.
 *
 * The wait it creates has to be real: a second connection in the same thread cannot be
 * released while the caller's own `BEGIN IMMEDIATE` is spinning inside SQLite's busy
 * handler, so the lock holder must live in a process of its own. It writes one line,
 * `held`, as soon as it owns the lock, and never touches a row. */

const [databasePath, holdMs] = process.argv.slice(2);
const db = new DatabaseSync(databasePath as string);
db.exec('PRAGMA busy_timeout=5000');
db.exec('BEGIN IMMEDIATE');
process.stdout.write('held\n');
setTimeout(() => {
  try { db.exec('ROLLBACK'); } catch { /* the lock is already gone */ }
  try { db.close(); } catch { /* already closed */ }
  process.exit(0);
}, Number(holdMs));
