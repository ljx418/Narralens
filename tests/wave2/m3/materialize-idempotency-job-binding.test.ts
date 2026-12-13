import { afterEach, describe, expect, it } from "vitest";
import {
  harness,
  releaseHarness,
  request,
  BINDINGS,
} from "./helpers/materialize-idempotency-harness.js";

/**
 * NL-011 G5 · the job a materialization is bound to.
 *
 * `MaterializeService.request()` used to read the idempotency key, create a job, and only
 * then write the materialization row. Three writes, and the gap between them is a hole:
 * two requests with the same key and the same digest could both read an empty key, both
 * create a job, and the store's transaction would hand the second one the *first* one's
 * row. The second response then named a job that was bound to nothing, while the job it
 * had created sat in the queue forever — a job no worker will ever claim, holding a place
 * in the shared media budget.
 *
 * These tests hold that hole open with a deterministic barrier placed at the write both
 * requests contend for: each request is parked at the materialization store until the
 * other has arrived, so the interleaving is the one under test rather than the one a
 * scheduler happens to produce. Nothing here renders anything; the behaviour under test is
 * entirely in the request path.
 */

afterEach(async () => {
  await releaseHarness();
});

describe("NL-011 G5 · a concurrent replay binds one job and one materialization row", () => {
  it("gives both responses the job the durable row is bound to", async () => {
    const h = await harness();
    h.barrierAt(2);
    const [first, second] = await Promise.all([request(h), request(h)]);

    const rows = h.materializationRows();
    expect(rows).toHaveLength(1);
    // The response names the job the row is bound to — not a job of its own.
    expect(first.job_id).toBe(rows[0]!.job_id);
    expect(second.job_id).toBe(rows[0]!.job_id);
    expect(first.materialization_id).toBe(rows[0]!.materialization_id);
    expect(second.materialization_id).toBe(rows[0]!.materialization_id);
  }, 30_000);

  it("creates exactly one job row for the one materialization row", async () => {
    const h = await harness();
    h.barrierAt(2);
    await Promise.all([request(h), request(h)]);

    const jobs = h.jobRows();
    const rows = h.materializationRows();
    expect(rows).toHaveLength(1);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.job_id).toBe(rows[0]!.job_id);
  }, 30_000);

  it("leaves no job row that no materialization names", async () => {
    const h = await harness();
    h.barrierAt(2);
    await Promise.all([request(h), request(h)]);

    const named = new Set(h.materializationRows().map((row) => row.job_id));
    for (const job of h.jobRows()) {
      expect(named.has(job.job_id)).toBe(true);
    }
  }, 30_000);

  it("reports the loser of the race as a replay of the winner's row", async () => {
    const h = await harness();
    h.barrierAt(2);
    const [first, second] = await Promise.all([request(h), request(h)]);

    expect([first.replayed, second.replayed].sort()).toEqual([false, true]);
  }, 30_000);

  it("does not fail the job the winner's row is bound to", async () => {
    const h = await harness();
    h.barrierAt(2);
    await Promise.all([request(h), request(h)]);

    const bound = h.materializationRows()[0]!.job_id;
    expect(h.jobs.require(bound).state).toBe("queued");
  }, 30_000);
});

describe("NL-011 G5 · a conflicting digest under the same key writes nothing extra", () => {
  it("refuses the second request with 409 and leaves one job and one row", async () => {
    const h = await harness();
    h.barrierAt(2);
    const other = [{ ...BINDINGS[0]!, source_end_frame_exclusive: 150 }];
    const settled = await Promise.allSettled([request(h), request(h, { bindings: other })]);

    const fulfilled = settled.filter((outcome) => outcome.status === "fulfilled");
    const rejected = settled.filter((outcome) => outcome.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    const failure = (rejected[0] as PromiseRejectedResult).reason;
    expect(failure).toMatchObject({ status: 409, code: "IDEMPOTENCY_KEY_CONFLICT" });

    const rows = h.materializationRows();
    expect(rows).toHaveLength(1);
    // The refused request wrote no job of its own: the conflict is decided before
    // anything is created.
    expect(h.jobRows()).toHaveLength(1);
    expect(h.jobRows()[0]!.job_id).toBe(rows[0]!.job_id);
    const winner = (fulfilled[0] as PromiseFulfilledResult<{ job_id: string }>).value;
    expect(winner.job_id).toBe(rows[0]!.job_id);
  }, 30_000);
});

describe("NL-011 G5 · an interruption between the job and the row leaves no orphan", () => {
  it("leaves no job row that no materialization names when the request crashes", async () => {
    const h = await harness();
    h.crashAt("after_job_create");
    await expect(request(h)).rejects.toThrow(/CRASH:after_job_create/u);

    const named = new Set(h.materializationRows().map((row) => row.job_id));
    for (const job of h.jobRows()) {
      expect(named.has(job.job_id)).toBe(true);
    }
  }, 30_000);
});

describe("NL-011 G5 · the ordinary replay is unchanged", () => {
  it("returns the same job and row for a sequential replay", async () => {
    const h = await harness();
    const first = await request(h);
    const second = await request(h);

    expect(second.job_id).toBe(first.job_id);
    expect(second.materialization_id).toBe(first.materialization_id);
    expect(second.replayed).toBe(true);
    expect(first.replayed).toBe(false);
    expect(h.jobRows()).toHaveLength(1);
    expect(h.materializationRows()).toHaveLength(1);
  }, 30_000);

  it("refuses the same key with a different digest before writing anything", async () => {
    const h = await harness();
    await request(h);
    const other = [{ ...BINDINGS[0]!, source_end_frame_exclusive: 150 }];
    await expect(request(h, { bindings: other })).rejects.toMatchObject({
      status: 409, code: "IDEMPOTENCY_KEY_CONFLICT",
    });
    expect(h.jobRows()).toHaveLength(1);
    expect(h.materializationRows()).toHaveLength(1);
  }, 30_000);
});
