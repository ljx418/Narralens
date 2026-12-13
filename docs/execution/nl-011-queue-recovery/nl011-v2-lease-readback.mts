/**
 * NL-011 · the lease of a settled job — readback of the failed round, and of the fix.
 *
 * The round of candidate g ended with a materialize job that had FAILED and still held
 * a lease. This probe answers two questions without rerunning that round:
 *
 *  1 · what is actually in the frozen ledger of that round (read-only, never written);
 *  2 · what the same failure looks like on the fixed production path.
 *
 * The second question is asked on the production objects themselves — `RevisionStore`,
 * `PersistentJobStore`, `transition` and `releaseLease` — not on a re-implementation of
 * them, so what it shows is the behaviour of the code that ships.
 *
 * Usage: node --import tsx/esm nl011-v2-lease-readback.mts <frozen-ledger.sqlite> <job-id>
 */
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { RevisionStore } from "../../../src/host/projects/revision-store.js";
import { PersistentJobStore } from "../../../src/host/persistent-job-store.js";

const ledger = process.argv[2];
const jobId = process.argv[3];

function readFrozenRow(): void {
  if (!ledger || !jobId) {
    console.log("FROZEN LEDGER: not read (no path given)");
    return;
  }
  // Opened READ-ONLY: the round's ledger is execution evidence and must not change.
  const db = new DatabaseSync(ledger, { readOnly: true });
  try {
    const row = db.prepare("SELECT job_id, project_id, kind, state, lease_owner, lease_expires_at,"
      + " attempt, terminal_reason, error_json FROM job WHERE job_id = ?").get(jobId);
    console.log("FROZEN LEDGER:", JSON.stringify(row, null, 2));
    const events = db.prepare("SELECT * FROM job_event WHERE job_id = ? ORDER BY rowid").all(jobId);
    console.log("FROZEN EVENTS:", JSON.stringify(events, null, 2));
  } finally {
    db.close();
  }
}

function readFixedPath(): void {
  const root = mkdtempSync(join(tmpdir(), "nl011-lease-readback-"));
  const revisions = new RevisionStore(join(root, "host.sqlite"));
  const jobs = new PersistentJobStore(revisions);
  const created = jobs.create({ projectId: "proj_readback", kind: "materialize", payload: {} });
  const owner = "worker-readback";
  const leased = jobs.acquireLease(created.job_id, { owner, leaseMs: 30_000 });
  console.log("ACQUIRED:", leased, "lease_owner =", jobs.require(created.job_id).lease_owner);
  // The exact sequence `MaterializeService` runs when the native plan is refused:
  // settle the job, then release the lease in the `finally`.
  jobs.transition(created.job_id, "failed", {
    message: "A native plan needs one clip per segment and at least two segments",
    terminalReason: "NATIVE_PLAN_REFUSED",
  });
  const released = jobs.releaseLease(created.job_id, owner);
  const row = revisions.readJob(created.job_id)!;
  console.log("RELEASED:", released, "(the release only matches a running row)");
  console.log("FIXED PATH:", JSON.stringify({
    job_id: row.job_id, state: row.state, lease_owner: row.lease_owner,
    lease_expires_at: row.lease_expires_at, terminal_reason: row.terminal_reason,
  }, null, 2));
  console.log("REAPER VIEW:", JSON.stringify(revisions.expiredLeases(Date.now() + 3_600_000)));
  const occupancy = revisions.compose((db) => db.prepare(
    "SELECT COUNT(*) AS n FROM job WHERE kind IN ('render','materialize','snapshot_publish') AND state='running'",
  ).get()) as { n: number };
  console.log("MEDIA OCCUPANCY (running rows):", JSON.stringify(occupancy));
}

readFrozenRow();
readFixedPath();
