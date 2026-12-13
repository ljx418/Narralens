import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ControlledAgentRunner, type ComparisonRunnerInput, type RunnerOutput } from "../../src/adapters/openmontage/controlled-agent-runner.js";
import { ProposalAdapter } from "../../src/adapters/openmontage/proposal-adapter.js";
import { ProposalComparisonAdapter } from "../../src/adapters/openmontage/proposal-comparison-adapter.js";
import { PersistentJobStore } from "../../src/host/persistent-job-store.js";
import { HttpError } from "../../src/host/api-error.js";
import { ProposalJobLease } from "../../src/host/proposal-job-lease.js";
import { RevisionStore } from "../../src/host/projects/revision-store.js";
import { NarralensHost } from "../../src/host/server.js";

/**
 * NL-011-A · the proposal job's lease, its renewal and its settlement.
 *
 * Every case runs against the real store and the real Host route. No external provider is
 * contacted: the runner is the repository's own `tests/fixtures/fake-runner.mjs` behind a
 * controlled delay, and the lease is shortened so "the run outlives its lease" is provable
 * in about a second instead of half a minute.
 */

const REQUEST = { base_revision: 2, selection: { shot_id: "shot-001", start_frame: 0, end_frame_exclusive: 300 },
  intent: "强化因果关系", preserve: [], proposal_count: 3 };

const hosts: NarralensHost[] = [];
const roots: string[] = [];
const stores: RevisionStore[] = [];
afterEach(async () => {
  await Promise.all(hosts.splice(0).map((host) => host.close().catch(() => undefined)));
  for (const store of stores.splice(0)) { try { store.close(); } catch { /* already closed */ } }
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

class DelayedRunner extends ControlledAgentRunner {
  calls = 0;
  completed = 0;
  delayMs = 0;
  /** The production runner stops its child on abort; a fixture that ignores it proves the late case. */
  honorAbort = false;
  override async runComparison(input: ComparisonRunnerInput, signal?: AbortSignal): Promise<RunnerOutput> {
    this.calls += 1;
    if (this.delayMs > 0) {
      await new Promise<void>((done, fail) => {
        const timer = setTimeout(done, this.delayMs);
        if (!this.honorAbort) return;
        signal?.addEventListener("abort", () => {
          clearTimeout(timer);
          fail(new HttpError(504, "RUNNER_TIMEOUT", "Runner was cancelled"));
        }, { once: true });
      });
    }
    const output = await super.runComparison(input, signal);
    this.completed += 1;
    return output;
  }
}

function runner(): DelayedRunner {
  return new DelayedRunner({ executable: process.execPath, prefixArgs: [resolve("tests/fixtures/fake-runner.mjs")] });
}

async function root(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "nl011a-"));
  roots.push(directory);
  return directory;
}

async function started(source: ControlledAgentRunner, options: { leaseMs?: number; reapMs?: number } = {}) {
  const directory = await root();
  const host = new NarralensHost({
    runner: source,
    dbPath: join(directory, "host.sqlite"),
    snapshotsRoot: join(directory, "snapshots"),
    adoptionStagingRoot: join(directory, "stage"),
    derivedRoot: join(directory, "derived"),
    proposals: new ProposalAdapter(join(directory, "proposals")),
    comparisons: new ProposalComparisonAdapter(join(directory, "comparisons")),
    ...(options.leaseMs === undefined ? {} : { proposalLeaseMs: options.leaseMs }),
    ...(options.reapMs === undefined ? {} : { leaseReapIntervalMs: options.reapMs }),
  });
  hosts.push(host);
  const port = await host.listen(0);
  const origin = `http://127.0.0.1:${port}`;
  const session = await fetch(`${origin}/api/session`, { headers: { origin } });
  const token = (await session.json() as { token: string }).token;
  return { host, origin, token, comparisonsRoot: join(directory, "comparisons") };
}

function headers(origin: string, token: string): HeadersInit {
  return { origin, authorization: `Bearer ${token}`, "content-type": "application/json" };
}

async function until(predicate: () => boolean, what: string, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((done) => setTimeout(done, 20));
  }
  throw new Error(`timed out waiting for ${what}`);
}

async function published(comparisonsRoot: string): Promise<string[]> {
  try { return (await readdir(comparisonsRoot)).filter((name) => name.endsWith(".json")); }
  catch { return []; }
}

describe("NL-011-A · proposal job lease helper", () => {
  async function unit() {
    const directory = await root();
    const revisions = new RevisionStore(join(directory, "unit.sqlite"));
    stores.push(revisions);
    const jobs = new PersistentJobStore(revisions);
    const job = jobs.create({ projectId: "p", kind: "proposal_comparison", payload: {} });
    return { revisions, jobs, job };
  }

  it("renews only while this exact owner and attempt hold the running job", async () => {
    const { jobs, job } = await unit();
    expect(jobs.acquireLease(job.job_id, { owner: "owner_a", leaseMs: 90 })).toBe(true);
    const lease = { owner: "owner_a", attempt: jobs.record(job.job_id)!.attempt };
    const controller = new AbortController();
    const heartbeat = new ProposalJobLease({ jobs, jobId: job.job_id, lease, leaseMs: 90, controller });
    heartbeat.start();
    await until(() => heartbeat.renewals >= 2, "two renewals");
    expect(heartbeat.holds()).toBe(true);
    expect(controller.signal.aborted).toBe(false);
    heartbeat.stop();
    const settled = heartbeat.renewals;
    await new Promise((done) => setTimeout(done, 150));
    expect(heartbeat.renewals).toBe(settled);
    expect(heartbeat.active).toBe(false);
  });

  it("stops and aborts this Host's work when the lease can no longer be renewed", async () => {
    const { revisions, jobs, job } = await unit();
    expect(jobs.acquireLease(job.job_id, { owner: "owner_a", leaseMs: 90 })).toBe(true);
    const lease = { owner: "owner_a", attempt: jobs.record(job.job_id)!.attempt };
    const controller = new AbortController();
    const reasons: string[] = [];
    const heartbeat = new ProposalJobLease({ jobs, jobId: job.job_id, lease, leaseMs: 90, controller,
      onLost: (reason) => { reasons.push(reason); } });
    heartbeat.start();
    // The reaper's own action: this attempt no longer owns the job.
    expect(revisions.reclaimLease(job.job_id, false, new Date())).toBe(true);
    await until(() => heartbeat.lost, "the lost lease");
    expect(controller.signal.aborted).toBe(true);
    expect(reasons).toHaveLength(1);
    expect(heartbeat.active).toBe(false);
    expect(heartbeat.holds()).toBe(false);
    // A superseded attempt or a foreign owner can never renew this job back to life.
    expect(jobs.renewLease(job.job_id, lease, 90, new Date())).toBe(false);
    expect(jobs.renewLease(job.job_id, { owner: "owner_b", attempt: lease.attempt }, 90, new Date())).toBe(false);
  });

  it("reports no lease at all once the store is closed, and never throws from stop", async () => {
    const { revisions, jobs, job } = await unit();
    expect(jobs.acquireLease(job.job_id, { owner: "owner_a", leaseMs: 90 })).toBe(true);
    const lease = { owner: "owner_a", attempt: jobs.record(job.job_id)!.attempt };
    const controller = new AbortController();
    const heartbeat = new ProposalJobLease({ jobs, jobId: job.job_id, lease, leaseMs: 90, controller });
    heartbeat.start();
    revisions.close();
    expect(heartbeat.holds()).toBe(false);
    // A tick against a closed database is a lost lease, never a crash.
    await until(() => heartbeat.lost, "the heartbeat to notice the closed store");
    expect(controller.signal.aborted).toBe(true);
    expect(heartbeat.active).toBe(false);
    expect(() => { heartbeat.stop(); heartbeat.stop(); }).not.toThrow();
  });

  it("refuses a lease shorter than the store's own minimum and a heartbeat that cannot renew in time", async () => {
    const { jobs, job } = await unit();
    const lease = { owner: "owner_a", attempt: 1 };
    expect(() => new ProposalJobLease({ jobs, jobId: job.job_id, lease, leaseMs: 29, controller: new AbortController() })).toThrow();
    expect(() => new ProposalJobLease({ jobs, jobId: job.job_id, lease, leaseMs: 90, heartbeatMs: 90, controller: new AbortController() })).toThrow();
  });
});

describe("NL-011-A · proposal job on the real Host route", () => {
  it("keeps a run that outlives several leases alive and settles it once", async () => {
    const source = runner();
    source.delayMs = 1_000;
    const { host, origin, token, comparisonsRoot } = await started(source, { leaseMs: 400, reapMs: 50 });
    const created = await fetch(`${origin}/api/projects/d1-30s/proposals`, { method: "POST", headers: headers(origin, token), body: JSON.stringify(REQUEST) });
    expect(created.status).toBe(202);
    const jobId = (await created.json() as { job_id: string }).job_id;
    await until(() => source.calls === 1, "the runner to start");
    const first = host.revisions.readJob(jobId)!.lease_expires_at as number;
    await until(() => (host.revisions.readJob(jobId)!.lease_expires_at as number) > first, "a renewed lease");
    expect(host.jobs.get(jobId)!.state).toBe("running");
    await until(() => host.jobs.get(jobId)!.state === "succeeded", "the settled job");
    expect((host.jobs as PersistentJobStore).record(jobId)).toMatchObject({ state: "succeeded", attempt: 1 });
    // NL-011-A2: the settled job carries the result, so no file is written.
    expect(await published(comparisonsRoot)).toEqual([]);
    expect(source.completed).toBe(1);
  }, 30_000);

  it("proves the fixture reaps an unrenewed lease, so the case above is not vacuous", async () => {
    const { host } = await started(runner(), { leaseMs: 400, reapMs: 50 });
    const job = (host.jobs as PersistentJobStore).create({ projectId: "d1-30s", kind: "proposal_comparison", payload: {} });
    expect((host.jobs as PersistentJobStore).acquireLease(job.job_id, { owner: "control", leaseMs: 150 })).toBe(true);
    await until(() => host.jobs.get(job.job_id)!.state === "attention", "the reaped control job");
    expect((host.jobs as PersistentJobStore).record(job.job_id)!.state).toBe("attention");
  }, 30_000);

  it("never promotes a comparison whose lease was reclaimed while the runner worked", async () => {
    const source = runner();
    source.delayMs = 1_000;
    const { host, origin, token, comparisonsRoot } = await started(source, { leaseMs: 400, reapMs: 50 });
    const created = await fetch(`${origin}/api/projects/d1-30s/proposals`, { method: "POST", headers: headers(origin, token), body: JSON.stringify(REQUEST) });
    const jobId = (await created.json() as { job_id: string }).job_id;
    await until(() => source.calls === 1, "the runner to start");
    await new Promise((done) => setTimeout(done, 200));
    expect(host.revisions.reclaimLease(jobId, false, new Date())).toBe(true);
    await until(() => source.completed === 1, "the late runner result");
    await new Promise((done) => setTimeout(done, 200));
    expect(host.jobs.get(jobId)!.state).toBe("attention");
    // The late artifact is preserved by the original quarantine path and never adopted.
    const row = host.revisions.readJob(jobId)!;
    expect(row.comparison_id).toBeNull();
    expect(JSON.parse(row.quarantined_artifact_json!) as { comparison_id?: string })
      .toMatchObject({ comparison_id: expect.any(String) });
    expect(await published(comparisonsRoot)).toEqual([]);
    const events = host.jobs.eventsAfter(jobId, 0).map((event) => event.type);
    expect(events).not.toContain("succeeded");
  }, 30_000);

  it("settles nothing when its lease expired and no reaper has acted yet", async () => {
    const source = runner();
    source.delayMs = 1_000;
    // No reaper in sight: whatever settles this job must be this attempt's own decision.
    const { host, origin, token, comparisonsRoot } = await started(source, { leaseMs: 400, reapMs: 600_000 });
    const created = await fetch(`${origin}/api/projects/d1-30s/proposals`, { method: "POST", headers: headers(origin, token), body: JSON.stringify(REQUEST) });
    const jobId = (await created.json() as { job_id: string }).job_id;
    await until(() => source.calls === 1, "the runner to start");
    await new Promise((done) => setTimeout(done, 200));
    // The lease runs out while the runner is still working; the row itself stays this attempt's.
    host.revisions.compose((db) => db.prepare("UPDATE job SET lease_expires_at=? WHERE job_id=?").run(Date.now() - 1_000, jobId));
    await until(() => source.completed === 1, "the late runner result");
    await new Promise((done) => setTimeout(done, 200));
    const row = host.revisions.readJob(jobId)!;
    // `recordCallback` matches on state, owner and attempt alone, so this row was settleable:
    // only the worker's own guard kept a stale attempt from claiming success.
    expect(row).toMatchObject({ state: "running", attempt: 1 });
    expect(row.lease_owner).not.toBeNull();
    expect(row.lease_expires_at as number).toBeLessThan(Date.now());
    expect(row.comparison_id).toBeNull();
    expect(await published(comparisonsRoot)).toEqual([]);
    expect(host.jobs.eventsAfter(jobId, 0).map((event) => event.type)).not.toContain("succeeded");
  }, 30_000);

  it("publishes nothing for a job cancelled while its runner was still working", async () => {
    const source = runner();
    source.delayMs = 1_000;
    source.honorAbort = true;
    const { host, origin, token, comparisonsRoot } = await started(source, { leaseMs: 400, reapMs: 50 });
    const created = await fetch(`${origin}/api/projects/d1-30s/proposals`, { method: "POST", headers: headers(origin, token), body: JSON.stringify(REQUEST) });
    const jobId = (await created.json() as { job_id: string }).job_id;
    await until(() => source.calls === 1, "the runner to start");
    const cancelled = await fetch(`${origin}/api/jobs/${jobId}/cancel`, { method: "POST", headers: headers(origin, token) });
    expect(cancelled.status).toBe(200);
    expect(await cancelled.json()).toMatchObject({ job_id: jobId, state: "cancel_requested" });
    await until(() => host.jobs.get(jobId)!.state === "cancelled", "the cancelled job");
    await new Promise((done) => setTimeout(done, 200));
    expect(host.jobs.get(jobId)!.state).toBe("cancelled");
    expect(source.completed).toBe(0);
    expect(await published(comparisonsRoot)).toEqual([]);
    expect(host.jobs.eventsAfter(jobId, 0).map((event) => event.type)).not.toContain("succeeded");
  }, 30_000);

  it("quarantines a result that arrives after cancellation instead of adopting it", async () => {
    const source = runner();
    source.delayMs = 1_000;
    // A lease long enough that the generic reaper cannot settle this cancellation first.
    const { host, origin, token, comparisonsRoot } = await started(source, { leaseMs: 5_000, reapMs: 50 });
    const created = await fetch(`${origin}/api/projects/d1-30s/proposals`, { method: "POST", headers: headers(origin, token), body: JSON.stringify(REQUEST) });
    const jobId = (await created.json() as { job_id: string }).job_id;
    await until(() => source.calls === 1, "the runner to start");
    const cancelled = await fetch(`${origin}/api/jobs/${jobId}/cancel`, { method: "POST", headers: headers(origin, token) });
    expect(cancelled.status).toBe(200);
    await until(() => source.completed === 1, "the late runner result");
    await until(() => host.jobs.get(jobId)!.state === "cancelled", "the cancelled job");
    await new Promise((done) => setTimeout(done, 200));
    expect(host.jobs.get(jobId)!.state).toBe("cancelled");
    expect(host.jobs.get(jobId)!.comparison_id).toBeUndefined();
    const row = host.revisions.readJob(jobId)!;
    expect(row.comparison_id).toBeNull();
    expect(JSON.parse(row.quarantined_artifact_json!) as { comparison_id?: string })
      .toMatchObject({ comparison_id: expect.any(String) });
    expect(await published(comparisonsRoot)).toEqual([]);
    expect(host.jobs.eventsAfter(jobId, 0).map((event) => event.type)).not.toContain("succeeded");
  }, 30_000);

  it("closes the Host during a run without a heartbeat surviving it or a late success", async () => {
    const source = runner();
    source.delayMs = 3_000;
    const rejections: unknown[] = [];
    const listener = (reason: unknown): void => { rejections.push(reason); };
    process.on("unhandledRejection", listener);
    try {
      const { host, origin, token } = await started(source, { leaseMs: 400, reapMs: 50 });
      const created = await fetch(`${origin}/api/projects/d1-30s/proposals`, { method: "POST", headers: headers(origin, token), body: JSON.stringify(REQUEST) });
      const jobId = (await created.json() as { job_id: string }).job_id;
      await until(() => source.calls === 1, "the runner to start");
      await host.close();
      const reopened = new RevisionStore(host.revisions.databasePath);
      stores.push(reopened);
      expect(reopened.readJob(jobId)!.state).not.toBe("succeeded");
      await new Promise((done) => setTimeout(done, 300));
      expect(rejections).toEqual([]);
    } finally {
      process.off("unhandledRejection", listener);
    }
  }, 30_000);

  it("leaves the public route unchanged: 202, monotonic events and one provider invocation", async () => {
    const source = runner();
    const { host, origin, token, comparisonsRoot } = await started(source);
    const created = await fetch(`${origin}/api/projects/d1-30s/proposals`, { method: "POST", headers: headers(origin, token), body: JSON.stringify(REQUEST) });
    expect(created.status).toBe(202);
    const job = await created.json() as { job_id: string; project_id: string; state: string };
    expect(job).toMatchObject({ project_id: "d1-30s", state: "queued" });
    await until(() => host.jobs.get(job.job_id)!.state === "succeeded", "the settled job");
    const events = await (await fetch(`${origin}/api/jobs/${job.job_id}/events?after=1`, { headers: headers(origin, token) })).text();
    expect(events).toContain("id: 2");
    expect(events).toContain("event: succeeded");
    const comparisonId = host.jobs.get(job.job_id)!.comparison_id!;
    const comparison = await fetch(`${origin}/api/proposal-comparisons/${comparisonId}`, { headers: headers(origin, token) });
    expect(comparison.status).toBe(200);
    expect(await comparison.json()).toMatchObject({ comparison_id: comparisonId });
    // NL-011-A2: the result is the settled job row, so nothing is written to the staging area.
    expect(await published(comparisonsRoot)).toEqual([]);
    expect(source.calls).toBe(1);

    const overloaded = runner();
    const second = await started(overloaded);
    const rejected = await fetch(`${second.origin}/api/projects/d1-30s/proposals`, { method: "POST",
      headers: headers(second.origin, second.token),
      body: JSON.stringify({ ...REQUEST, intent: "provider-529" }) });
    const rejectedJob = (await rejected.json() as { job_id: string }).job_id;
    await until(() => second.host.jobs.get(rejectedJob)!.state === "failed", "the failed job");
    expect(second.host.jobs.get(rejectedJob)).toMatchObject({ state: "failed", error: { code: "PROVIDER_OVERLOADED" } });
    expect(overloaded.calls).toBe(1);
    expect(await published(second.comparisonsRoot)).toEqual([]);
  }, 30_000);
});
