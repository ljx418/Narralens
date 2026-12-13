/**
 * NL-011 · a terminal job holds NO lease.
 *
 * The lease is the one thing that says "this worker owns this job". A job that can
 * never move again has no owner — so a terminal row that keeps its lease tells every
 * reader that counts leases that a dead job is busy.
 *
 * That is not a theory: the round of candidate g ended with a materialize job that
 * had failed, held a lease, and was still counted as leased in the final sample. The
 * path is production's own: `MaterializeService` transitions the job to `failed` and
 * then releases the lease in its `finally` — but the release only matches a row that
 * is still `running`, so on a failed row it is a no-op, and the transition itself
 * never cleared the lease. The reaper cannot clean it up either: `expiredLeases`
 * only looks at `running` and `cancel_requested`, so such a lease was permanent.
 *
 * These cases are the control of that seam: a terminal job holds no lease, a job that
 * may still move keeps the one it holds, and the reaper's blind spot is stated as a
 * fact so that the fix cannot be a coincidence.
 */
import { expect, it } from "vitest";
import { RevisionStore } from "../../../src/host/projects/revision-store.js";
import { PersistentJobStore } from "../../../src/host/persistent-job-store.js";

const OWNER = "materialize_worker";

function fixture(): { revisions: RevisionStore; jobs: PersistentJobStore } {
  const revisions = new RevisionStore();
  return { revisions, jobs: new PersistentJobStore(revisions) };
}

/** A job that a worker really holds: queued, then leased and running. */
function leased(jobs: PersistentJobStore): string {
  const created = jobs.create({ projectId: "proj_lease", kind: "materialize", payload: {} });
  expect(jobs.acquireLease(created.job_id, { owner: OWNER, leaseMs: 30_000 })).toBe(true);
  expect(jobs.require(created.job_id).lease_owner).toBe(OWNER);
  return created.job_id;
}

it("a job that fails holds no lease", () => {
  const { revisions, jobs } = fixture();
  const jobId = leased(jobs);
  jobs.transition(jobId, "failed", { message: "the native plan could not be built", terminalReason: "NATIVE_PLAN_REFUSED" });
  const row = revisions.readJob(jobId)!;
  expect(row.state).toBe("failed");
  expect(row.lease_owner).toBeNull();
  expect(row.lease_expires_at).toBeNull();
});

it("every terminal state holds no lease", () => {
  for (const state of ["succeeded", "failed", "cancelled", "attention"] as const) {
    const { revisions, jobs } = fixture();
    const jobId = leased(jobs);
    jobs.transition(jobId, state, { message: `settled as ${state}` });
    const row = revisions.readJob(jobId)!;
    expect(row.state, state).toBe(state);
    expect(row.lease_owner, state).toBeNull();
    expect(row.lease_expires_at, state).toBeNull();
  }
});

it("a cancellation request keeps the lease, because the worker still has to settle it", () => {
  const { revisions, jobs } = fixture();
  const jobId = leased(jobs);
  jobs.requestCancel(jobId);
  const row = revisions.readJob(jobId)!;
  expect(row.state).toBe("cancel_requested");
  expect(row.lease_owner).toBe(OWNER);
  expect(row.lease_expires_at).not.toBeNull();
});

it("the release of a settled job is a no-op, so the transition itself must clear the lease", () => {
  // The exact sequence `MaterializeService` runs: settle the job, then release.
  const { revisions, jobs } = fixture();
  const jobId = leased(jobs);
  jobs.transition(jobId, "failed", { terminalReason: "NATIVE_PLAN_REFUSED" });
  expect(jobs.releaseLease(jobId, OWNER)).toBe(false);
  expect(revisions.readJob(jobId)!.lease_owner).toBeNull();
});

it("a terminal job is never reaped, because it holds no lease to reap", () => {
  const { revisions, jobs } = fixture();
  const jobId = leased(jobs);
  jobs.transition(jobId, "failed", { terminalReason: "NATIVE_PLAN_REFUSED" });
  expect(revisions.expiredLeases(Date.now() + 3_600_000)).toEqual([]);
});

it("the reaper's blind spot: a failed row that kept its lease is invisible to it", () => {
  // The state the round of candidate g ended in: the row is terminal and the lease is
  // still there. The reaper only looks at `running` and `cancel_requested`, so this
  // lease would have stayed forever — which is why the fix is at the transition and
  // not at the reaper.
  const { revisions, jobs } = fixture();
  const jobId = leased(jobs);
  revisions.compose((db) => { db.prepare("UPDATE job SET state='failed' WHERE job_id=?").run(jobId); });
  const row = revisions.readJob(jobId)!;
  expect(row.state).toBe("failed");
  expect(row.lease_owner).toBe(OWNER);
  expect(revisions.expiredLeases(Date.now() + 3_600_000)).toEqual([]);
});
