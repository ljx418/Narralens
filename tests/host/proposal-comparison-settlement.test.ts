import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Worker } from "node:worker_threads";
import { afterEach, describe, expect, it } from "vitest";
import { ControlledAgentRunner, type ComparisonRunnerInput, type RunnerOutput } from "../../src/adapters/openmontage/controlled-agent-runner.js";
import { ProposalAdapter } from "../../src/adapters/openmontage/proposal-adapter.js";
import { ProposalComparisonAdapter } from "../../src/adapters/openmontage/proposal-comparison-adapter.js";
import { PersistentJobStore } from "../../src/host/persistent-job-store.js";
import { RevisionStore } from "../../src/host/projects/revision-store.js";
import { NarralensHost } from "../../src/host/server.js";
import {
  PROPOSAL_COMPARISON_RECEIPT_KIND, PROPOSAL_COMPARISON_RECEIPT_MAX_BYTES,
} from "../../src/host/proposal-comparison-receipt.js";
import type { ProposalComparison } from "../../src/contracts/types.js";

/**
 * NL-011-A2 · the proposal result and the job settlement are one write.
 *
 * The comparison a job produces used to be a file written before the job was settled.
 * That made the file — not the job — the thing that decided whether a result existed: a
 * result could be readable while its job was still running, and a job could say
 * `succeeded` while its result was missing.
 *
 * These cases pin the durable settlement instead. The result and the terminal state are
 * written in one transaction, the lease is re-checked inside that transaction, and the
 * result becomes readable exactly when the job is settled.
 *
 * Everything here runs against the real SQLite store and the real Host route. No external
 * provider is contacted: the runner is the repository's own `tests/fixtures/fake-runner.mjs`,
 * and the write-lock competition is a second connection to the same database file.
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
  override async runComparison(input: ComparisonRunnerInput, signal?: AbortSignal): Promise<RunnerOutput> {
    this.calls += 1;
    if (this.delayMs > 0) await new Promise<void>((done) => { setTimeout(done, this.delayMs); });
    const output = await super.runComparison(input, signal);
    this.completed += 1;
    return output;
  }
}

function runner(): DelayedRunner {
  return new DelayedRunner({ executable: process.execPath, prefixArgs: [resolve("tests/fixtures/fake-runner.mjs")] });
}

async function root(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "nl011a2-"));
  roots.push(directory);
  return directory;
}

async function started(source: ControlledAgentRunner, options: { leaseMs?: number; reapMs?: number; directory?: string } = {}) {
  const directory = options.directory ?? await root();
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
  return { host, origin, token, directory, comparisonsRoot: join(directory, "comparisons") };
}

function headers(origin: string, token: string): HeadersInit {
  return { origin, authorization: `Bearer ${token}`, "content-type": "application/json" };
}

async function until(predicate: () => boolean, what: string, timeoutMs = 15_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((done) => setTimeout(done, 20));
  }
  throw new Error(`timed out waiting for ${what}`);
}

async function files(directory: string): Promise<string[]> {
  try { return (await readdir(directory)).sort(); } catch { return []; }
}

async function requestComparison(origin: string, token: string, comparisonId: string) {
  return fetch(`${origin}/api/proposal-comparisons/${comparisonId}`, { headers: headers(origin, token) });
}

/** Post a proposal and return its job. */
async function propose(origin: string, token: string, body: unknown = REQUEST): Promise<string> {
  const created = await fetch(`${origin}/api/projects/d1-30s/proposals`, { method: "POST",
    headers: headers(origin, token), body: JSON.stringify(body) });
  expect(created.status).toBe(202);
  return (await created.json() as { job_id: string }).job_id;
}

/**
 * A second connection to the same database file.
 *
 * It takes the write lock, holds it long enough for the caller to be waiting on it, and
 * only then takes the lease away. The lease is lost *while* the settlement competes for
 * the lock, which is the only order in which the settlement's own re-check matters.
 */
const COMPETITOR_SOURCE = `
const { parentPort, workerData } = require("node:worker_threads");
const { DatabaseSync } = require("node:sqlite");
const db = new DatabaseSync(workerData.dbPath);
db.exec("PRAGMA busy_timeout=5000;");
db.exec("BEGIN IMMEDIATE;");
parentPort.postMessage("locked");
setTimeout(() => {
  if (workerData.mode === "expire") {
    db.prepare("UPDATE job SET lease_expires_at=? WHERE job_id=?")
      .run(Date.now() - 1000, workerData.jobId);
  } else {
    db.prepare("UPDATE job SET state='attention', lease_owner=NULL, lease_expires_at=NULL, updated_at=? WHERE job_id=?")
      .run(new Date().toISOString(), workerData.jobId);
  }
  db.exec("COMMIT;");
  parentPort.postMessage("done");
}, 600);
`;

async function compete(dbPath: string, jobId: string, mode: "expire" | "reclaim") {
  const worker = new Worker(COMPETITOR_SOURCE, { eval: true, workerData: { dbPath, jobId, mode } });
  const message = (wanted: string) => new Promise<void>((resolve) => {
    worker.once("message", (value) => { if (value === wanted) resolve(); });
  });
  await message("locked");
  return { worker, released: message("done") };
}

/** A receipt shaped like the one a settled job carries, with a comparison of no weight. */
function receiptFor(comparisonId: string): string {
  return JSON.stringify({ kind: PROPOSAL_COMPARISON_RECEIPT_KIND,
    comparison_id: comparisonId, comparison: { comparison_id: comparisonId } });
}

describe("NL-011-A2 · the durable settlement of a proposal comparison", () => {
  it("refuses a settlement whose lease was reclaimed while it waited for the write lock", async () => {
    const directory = await root();
    const dbPath = join(directory, "host.sqlite");
    const revisions = new RevisionStore(dbPath);
    stores.push(revisions);
    const jobs = new PersistentJobStore(revisions);
    const job = jobs.create({ projectId: "d1-30s", kind: "proposal_comparison", payload: {} });
    expect(jobs.acquireLease(job.job_id, { owner: "host_a", leaseMs: 60_000 })).toBe(true);
    const lease = { owner: "host_a", attempt: jobs.record(job.job_id)!.attempt };

    const competitor = await compete(dbPath, job.job_id, "reclaim");
    let settled: { applied: boolean; reason: string };
    try {
      // The settlement now waits for the write lock the other connection holds.
      settled = jobs.settleProposalComparison(job.job_id, lease, {
        comparisonId: "comparison_late_0001", receiptJson: receiptFor("comparison_late_0001"),
        message: "a settlement that arrives too late",
      });
      await competitor.released;
    } finally {
      await competitor.worker.terminate();
    }
    expect(settled.applied).toBe(false);
    expect(settled.reason).toBe("STATE_NOT_RUNNING");
    // Nothing was published, nothing was settled, and no success event exists.
    expect(jobs.eventsAfter(job.job_id, 0).map((event) => event.type)).not.toContain("succeeded");
    expect(jobs.readRecordedComparison("comparison_late_0001")).toBeUndefined();
    expect(jobs.record(job.job_id)!.state).toBe("attention");
  }, 30_000);

  it("refuses a settlement whose lease expired while it waited for the write lock", async () => {
    const directory = await root();
    const dbPath = join(directory, "host.sqlite");
    const revisions = new RevisionStore(dbPath);
    stores.push(revisions);
    const jobs = new PersistentJobStore(revisions);
    const job = jobs.create({ projectId: "d1-30s", kind: "proposal_comparison", payload: {} });
    expect(jobs.acquireLease(job.job_id, { owner: "host_a", leaseMs: 60_000 })).toBe(true);
    const lease = { owner: "host_a", attempt: jobs.record(job.job_id)!.attempt };

    const competitor = await compete(dbPath, job.job_id, "expire");
    let settled: { applied: boolean; reason: string };
    try {
      settled = jobs.settleProposalComparison(job.job_id, lease, {
        comparisonId: "comparison_late_0002", receiptJson: receiptFor("comparison_late_0002"),
        message: "a settlement that arrives too late",
      });
      await competitor.released;
    } finally {
      await competitor.worker.terminate();
    }
    expect(settled.applied).toBe(false);
    expect(settled.reason).toBe("LEASE_EXPIRED");
    // Nothing was published, nothing was settled, and the row is untouched: the existing
    // reaper stays the only authority for a job whose lease ran out.
    expect(jobs.eventsAfter(job.job_id, 0).map((event) => event.type)).not.toContain("succeeded");
    expect(jobs.readRecordedComparison("comparison_late_0002")).toBeUndefined();
    expect(jobs.record(job.job_id)!.state).toBe("running");
  }, 30_000);

  it("writes the result and the terminal state in one write, and no file at all", async () => {
    const source = runner();
    const { host, origin, token, comparisonsRoot } = await started(source);
    const jobId = await propose(origin, token);
    await until(() => host.jobs.get(jobId)!.state === "succeeded", "the settled job");

    const row = host.revisions.readJob(jobId)!;
    expect(row.state).toBe("succeeded");
    expect(row.comparison_id).not.toBeNull();
    const receipt = JSON.parse(String(host.revisions.compose((db) => db.prepare(
      "SELECT provider_receipt_json FROM job WHERE job_id=?").get(jobId)?.provider_receipt_json))) as {
      kind: string; comparison_id: string; comparison: ProposalComparison };
    expect(receipt.kind).toBe(PROPOSAL_COMPARISON_RECEIPT_KIND);
    expect(receipt.comparison_id).toBe(row.comparison_id);
    expect(receipt.comparison.comparison_id).toBe(row.comparison_id);

    // The comparison is readable, and it is readable because the job was settled.
    const read = await requestComparison(origin, token, row.comparison_id!);
    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject({ comparison_id: row.comparison_id });

    // Nothing was written to the staging area: the file is no longer the result.
    expect(await files(comparisonsRoot)).toEqual([]);
  }, 30_000);

  it("keeps a settled comparison readable after the Host is reopened", async () => {
    const first = await started(runner());
    const jobId = await propose(first.origin, first.token);
    await until(() => first.host.jobs.get(jobId)!.state === "succeeded", "the settled job");
    const comparisonId = first.host.jobs.get(jobId)!.comparison_id!;
    const before = await (await requestComparison(first.origin, first.token, comparisonId)).json();
    await first.host.close();

    // The same database file, a new Host: the result is still there.
    const second = await started(runner(), { directory: first.directory });
    const read = await requestComparison(second.origin, second.token, comparisonId);
    expect(read.status).toBe(200);
    expect(await read.json()).toEqual(before);
  }, 30_000);

  it("prefers the recorded result over a file that carries the same identifier", async () => {
    const { host, origin, token, comparisonsRoot } = await started(runner());
    const jobId = await propose(origin, token);
    await until(() => host.jobs.get(jobId)!.state === "succeeded", "the settled job");
    const comparisonId = host.jobs.get(jobId)!.comparison_id!;
    const recorded = await (await requestComparison(origin, token, comparisonId)).json() as ProposalComparison;

    // A stale file with the same identifier must not answer for the recorded result.
    await writeFile(join(comparisonsRoot, `${comparisonId}.json`),
      `${JSON.stringify({ ...recorded, created_at: "1999-01-01T00:00:00.000Z" }, null, 2)}\n`, "utf8");
    const read = await requestComparison(origin, token, comparisonId);
    expect(read.status).toBe(200);
    expect((await read.json() as ProposalComparison).created_at).toBe(recorded.created_at);
  }, 30_000);

  it("still reads a comparison that only exists as a legacy file", async () => {
    const { host, origin, token, comparisonsRoot } = await started(runner());
    const jobId = await propose(origin, token);
    await until(() => host.jobs.get(jobId)!.state === "succeeded", "the settled job");
    const recorded = await (await requestComparison(origin, token, host.jobs.get(jobId)!.comparison_id!)).json() as ProposalComparison;

    // A comparison written by an older Host: no job owns it, the file still answers.
    const legacy = { ...recorded, comparison_id: "comparison_legacy_0001" };
    await writeFile(join(comparisonsRoot, `${legacy.comparison_id}.json`),
      `${JSON.stringify(legacy, null, 2)}\n`, "utf8");
    const read = await requestComparison(origin, token, legacy.comparison_id);
    expect(read.status).toBe(200);
    expect((await read.json() as ProposalComparison).comparison_id).toBe("comparison_legacy_0001");
  }, 30_000);

  it("falls back to the legacy file when the row carries an old-format receipt", async () => {
    const { host, origin, token, comparisonsRoot } = await started(runner());
    const jobId = await propose(origin, token);
    await until(() => host.jobs.get(jobId)!.state === "succeeded", "the settled job");
    const comparisonId = host.jobs.get(jobId)!.comparison_id!;
    const recorded = await (await requestComparison(origin, token, comparisonId)).json() as ProposalComparison;

    // A row written before the receipt had a kind: it holds no comparison and answers
    // nothing, so the file that holds the same comparison still answers.
    host.revisions.compose((db) => db.prepare("UPDATE job SET provider_receipt_json=? WHERE job_id=?")
      .run(JSON.stringify({ comparison_id: comparisonId }), jobId));
    await writeFile(join(comparisonsRoot, `${comparisonId}.json`),
      `${JSON.stringify({ ...recorded, created_at: "1999-01-01T00:00:00.000Z" }, null, 2)}\n`, "utf8");
    const read = await requestComparison(origin, token, comparisonId);
    expect(read.status).toBe(200);
    expect((await read.json() as ProposalComparison).created_at).toBe("1999-01-01T00:00:00.000Z");
  }, 30_000);

  it("keeps a cancelled job's late result quarantined and unreadable", async () => {
    const source = runner();
    source.delayMs = 1_000;
    const { host, origin, token, comparisonsRoot } = await started(source, { leaseMs: 5_000, reapMs: 50 });
    const jobId = await propose(origin, token);
    await until(() => source.calls === 1, "the runner to start");
    const cancelled = await fetch(`${origin}/api/jobs/${jobId}/cancel`, { method: "POST", headers: headers(origin, token) });
    expect(cancelled.status).toBe(200);
    await until(() => source.completed === 1, "the late runner result");
    await until(() => host.jobs.get(jobId)!.state === "cancelled", "the cancelled job");

    // The late result is quarantined, so it is not a result and it is not readable.
    const row = host.revisions.readJob(jobId)!;
    expect(row.comparison_id).toBeNull();
    expect(JSON.parse(row.quarantined_artifact_json!) as { comparison_id?: string })
      .toMatchObject({ comparison_id: expect.any(String) });
    const late = (JSON.parse(row.quarantined_artifact_json!) as { comparison_id: string }).comparison_id;
    expect((await requestComparison(origin, token, late)).status).toBe(404);
    expect(host.jobs.eventsAfter(jobId, 0).map((event) => event.type)).not.toContain("succeeded");
    expect(await files(comparisonsRoot)).toEqual([]);
  }, 30_000);

  it("writes no success event on the failure path", async () => {
    const { host, origin, token } = await started(runner());
    const jobId = await propose(origin, token, { ...REQUEST, intent: "provider-529" });
    await until(() => host.jobs.get(jobId)!.state === "failed", "the failed job");
    expect(host.jobs.eventsAfter(jobId, 0).map((event) => event.type)).not.toContain("succeeded");
    expect(host.jobs.get(jobId)!.comparison_id).toBeUndefined();
  }, 30_000);

  it("refuses a receipt that is too large to persist instead of truncating it", async () => {
    const directory = await root();
    const revisions = new RevisionStore(join(directory, "host.sqlite"));
    stores.push(revisions);
    const jobs = new PersistentJobStore(revisions);
    const job = jobs.create({ projectId: "d1-30s", kind: "proposal_comparison", payload: {} });
    expect(jobs.acquireLease(job.job_id, { owner: "host_a", leaseMs: 60_000 })).toBe(true);
    const lease = { owner: "host_a", attempt: jobs.record(job.job_id)!.attempt };

    const oversized = JSON.stringify({ kind: PROPOSAL_COMPARISON_RECEIPT_KIND,
      comparison_id: "comparison_huge_0001",
      comparison: { padding: "x".repeat(PROPOSAL_COMPARISON_RECEIPT_MAX_BYTES + 1) } });
    const settled = jobs.settleProposalComparison(job.job_id, lease, {
      comparisonId: "comparison_huge_0001", receiptJson: oversized, message: "too large",
    });
    expect(settled.applied).toBe(false);
    expect(settled.reason).toBe("RECEIPT_TOO_LARGE");
    expect(jobs.eventsAfter(job.job_id, 0).map((event) => event.type)).not.toContain("succeeded");
    expect(jobs.record(job.job_id)!.state).toBe("running");
    expect(jobs.readRecordedComparison("comparison_huge_0001")).toBeUndefined();
  }, 30_000);

  it("keeps the durable read entry the only way a comparison file is opened", async () => {
    // No module other than the adapter may open a comparison file. A second reader is
    // how a result becomes readable while its job is still running.
    const adapter = join("adapters", "openmontage", "proposal-comparison-adapter.ts");
    const readers: string[] = [];
    for (const file of await collectTypeScript(join(process.cwd(), "src"))) {
      if (file.endsWith(adapter)) continue;
      const source = await readFile(file, "utf8");
      if (/(readFile|readFileSync|createReadStream)\s*\([^)]*comparison/iu.test(source)) readers.push(file);
    }
    expect(readers).toEqual([]);
  }, 30_000);
});

async function collectTypeScript(directory: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...await collectTypeScript(path));
    else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) found.push(path);
  }
  return found;
}
