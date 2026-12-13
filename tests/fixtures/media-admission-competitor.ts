import { RevisionStore } from "../../src/host/projects/revision-store.js";
import { PersistentJobStore } from "../../src/host/persistent-job-store.js";
import type { MediaProducer } from "../../src/host/media-admission.js";

/**
 * A second Host process competing for the same media slot.
 *
 * It runs the production claim — the same store, the same transaction — and holds the
 * write lock while it does, so the caller on the other side of the database file has to
 * wait for it. That is the order in which the capacity check inside the transaction
 * matters: a check that was read before the lock was taken would let the caller take a
 * second job while this one holds the slot.
 *
 * The process prints `locked` when the transaction is open and the outcome as JSON on
 * the last line.
 *
 * Usage: `media-admission-competitor.ts <database path> <producer> [hold milliseconds]`
 */

const [dbPath, producer, holdMs] = process.argv.slice(2);
if (dbPath === undefined || producer === undefined) {
  throw new Error("the competitor needs a database path and a producer");
}
const hold = holdMs === undefined ? 400 : Number(holdMs);

const revisions = new RevisionStore(dbPath);
const jobs = new PersistentJobStore(revisions);

/** A synchronous sleep: the transaction stays open, and the write lock stays held. */
function hold_lock(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

const outcome = jobs.claimMedia({
  owner: "competitor",
  producer: producer as MediaProducer,
  fault: (point) => { if (point === "before_lease") { process.stdout.write("locked\n"); hold_lock(hold); } },
});
process.stdout.write(`${JSON.stringify(outcome)}\n`);
revisions.close();
