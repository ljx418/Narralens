/**
 * NL-011-A3 · a proposal that outlives the old 30-second lease.
 *
 * What this proves, with the production Host, the production SQLite store and the
 * production lease duration:
 *
 *  1. A proposal whose wall clock is longer than the old 30-second lease is still
 *     completed, because the existing heartbeat keeps renewing the lease.
 *  2. The lease is delivered once: the provider is invoked exactly one time, and the
 *     result is the same result a normal, fast run produces.
 *  3. Without that renewal the same lease would have been taken away — a control job in
 *     the same database, with a lease nobody renews, is reclaimed by the Host's own
 *     reaper while the long run is still working.
 *
 * The provider here is a FIXTURE: the repository's own `tests/fixtures/fake-runner.mjs`,
 * a local child process with no network, no account and no cost. It is not a real
 * provider, and this script does not claim to be one. Whether the real provider is
 * reachable is a separate question, answered separately in the report.
 *
 * Run: `npx tsx tools/nl011-a3-long-lease-proof.ts`
 */
import { rmSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  ControlledAgentRunner, type ComparisonRunnerInput, type RunnerOutput,
} from "../src/adapters/openmontage/controlled-agent-runner.js";
import { ProposalAdapter } from "../src/adapters/openmontage/proposal-adapter.js";
import { ProposalComparisonAdapter } from "../src/adapters/openmontage/proposal-comparison-adapter.js";
import { PersistentJobStore } from "../src/host/persistent-job-store.js";
import { NarralensHost } from "../src/host/server.js";
import type { ProposalComparison } from "../src/contracts/types.js";

/** The production lease duration, unchanged. The point of this proof is the 30 s lease. */
const LEASE_MS = 30_000;
/** The run outlives that lease by five seconds. */
const RUN_MS = 35_000;

const REQUEST = { base_revision: 2, selection: { shot_id: "shot-001", start_frame: 0, end_frame_exclusive: 300 },
  intent: "强化因果关系", preserve: [], proposal_count: 3 };

/** The controllable local provider fixture. A child process, no network, no account. */
class DelayedFixtureRunner extends ControlledAgentRunner {
  calls = 0;
  constructor(private readonly delayMs: number) {
    super({ executable: process.execPath, prefixArgs: [resolve("tests/fixtures/fake-runner.mjs")] });
  }
  override async runComparison(input: ComparisonRunnerInput, signal?: AbortSignal): Promise<RunnerOutput> {
    this.calls += 1;
    if (this.delayMs > 0) await new Promise<void>((done) => { setTimeout(done, this.delayMs); });
    return await super.runComparison(input, signal);
  }
}

const roots: string[] = [];
process.on("exit", () => { for (const root of roots) { try { rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } } });

async function root(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "nl011a3-"));
  roots.push(directory);
  return directory;
}

async function started(runner: ControlledAgentRunner) {
  const directory = await root();
  const host = new NarralensHost({
    runner,
    dbPath: join(directory, "host.sqlite"),
    snapshotsRoot: join(directory, "snapshots"),
    adoptionStagingRoot: join(directory, "stage"),
    derivedRoot: join(directory, "derived"),
    proposals: new ProposalAdapter(join(directory, "proposals")),
    comparisons: new ProposalComparisonAdapter(join(directory, "comparisons")),
    // No `proposalLeaseMs`: the production default of 30 000 ms is what this proof uses.
  });
  const port = await host.listen(0);
  const origin = `http://127.0.0.1:${port}`;
  const session = await fetch(`${origin}/api/session`, { headers: { origin } });
  const token = (await session.json() as { token: string }).token;
  return { host, origin, token, directory };
}

function headers(origin: string, token: string): HeadersInit {
  return { origin, authorization: `Bearer ${token}`, "content-type": "application/json" };
}

async function until(predicate: () => boolean, what: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((done) => setTimeout(done, 50));
  }
  throw new Error(`timed out waiting for ${what}`);
}

/** Everything about a comparison except the identities and the timestamps. */
function semantic(comparison: ProposalComparison): unknown {
  const { comparison_id: _id, created_at: _at, proposals, ...rest } = comparison;
  return {
    ...rest,
    proposals: proposals.map(({ proposal_id: _pid, materialization_cost: _cost, ...proposal }) => proposal),
  };
}

async function main(): Promise<void> {
  const report: Record<string, unknown> = {
    provider: "FIXTURE tests/fixtures/fake-runner.mjs (local child process, no network, no account, no cost)",
    lease_ms: LEASE_MS,
    planned_run_ms: RUN_MS,
  };

  // ── the long run ────────────────────────────────────────────────────────────────
  const slow = new DelayedFixtureRunner(RUN_MS);
  const { host, origin, token } = await started(slow);
  const startedAt = Date.now();
  const created = await fetch(`${origin}/api/projects/d1-30s/proposals`, { method: "POST",
    headers: headers(origin, token), body: JSON.stringify(REQUEST) });
  if (created.status !== 202) throw new Error(`proposal rejected: ${created.status}`);
  const jobId = (await created.json() as { job_id: string }).job_id;

  // The control: the same lease, nobody renews it, in the same database.
  const control = (host.jobs as PersistentJobStore).create({ projectId: "d1-30s", kind: "proposal_comparison", payload: {} });
  const controlLeased = (host.jobs as PersistentJobStore).acquireLease(control.job_id, { owner: "control_no_renewal", leaseMs: LEASE_MS });
  if (!controlLeased) throw new Error("the control job could not take its lease");

  // Watch the lease move while the run works.
  let observedExpiries = new Set<number>();
  let renewals = 0;
  let controlReclaimedAt: number | undefined;
  const controlTimeline: Array<{ at_ms: number; state: string; lease_expires_at: number | null }> = [];
  let lastControlState = "";
  const watch = setInterval(() => {
    const row = host.revisions.readJob(jobId);
    if (row === undefined) return;
    const expiry = row.lease_expires_at as number;
    if (expiry !== null && !observedExpiries.has(expiry)) {
      if (observedExpiries.size > 0) renewals += 1;
      observedExpiries.add(expiry);
    }
    const controlRow = host.revisions.readJob(control.job_id);
    if (controlRow === undefined) return;
    if (controlRow.state !== lastControlState) {
      lastControlState = controlRow.state;
      controlTimeline.push({ at_ms: Date.now() - startedAt, state: controlRow.state,
        lease_expires_at: controlRow.lease_expires_at });
    }
    if (controlReclaimedAt === undefined && controlRow.state === "attention") controlReclaimedAt = Date.now();
  }, 100);
  watch.unref?.();

  try {
    await until(() => host.jobs.get(jobId)!.state === "succeeded", "the long run to settle", 90_000);
    await until(() => (host.jobs as PersistentJobStore).get(control.job_id)!.state === "attention",
      "the control job to be reclaimed", 90_000);
  } finally {
    clearInterval(watch);
  }
  const settledAt = Date.now();
  const elapsedMs = settledAt - startedAt;
  const controlAt = controlReclaimedAt ?? settledAt;

  const row = host.revisions.readJob(jobId)!;
  const comparisonId = host.jobs.get(jobId)!.comparison_id!;
  const read = await fetch(`${origin}/api/proposal-comparisons/${comparisonId}`, { headers: headers(origin, token) });
  const longComparison = await read.json() as ProposalComparison;

  // ── the reference run: the same request, no delay ───────────────────────────────
  const fast = new DelayedFixtureRunner(0);
  const reference = await started(fast);
  const referenceCreated = await fetch(`${reference.origin}/api/projects/d1-30s/proposals`, { method: "POST",
    headers: headers(reference.origin, reference.token), body: JSON.stringify(REQUEST) });
  if (referenceCreated.status !== 202) throw new Error(`reference proposal rejected: ${referenceCreated.status}`);
  const referenceJobId = (await referenceCreated.json() as { job_id: string }).job_id;
  await until(() => reference.host.jobs.get(referenceJobId)!.state === "succeeded", "the reference run", 60_000);
  const referenceComparisonId = reference.host.jobs.get(referenceJobId)!.comparison_id!;
  const referenceRead = await fetch(`${reference.origin}/api/proposal-comparisons/${referenceComparisonId}`,
    { headers: headers(reference.origin, reference.token) });
  const referenceComparison = await referenceRead.json() as ProposalComparison;

  const same = JSON.stringify(semantic(longComparison)) === JSON.stringify(semantic(referenceComparison));

  report.proposal = {
    job_id: jobId,
    state: row.state,
    attempt: row.attempt,
    comparison_id: comparisonId,
    lease_renewals_observed: renewals,
    provider_invocations: slow.calls,
    elapsed_ms: elapsedMs,
    elapsed_s: Number((elapsedMs / 1000).toFixed(2)),
    exceeds_old_30s_lease: elapsedMs > LEASE_MS,
    result_matches_fast_reference: same,
  };
  report.control = {
    job_id: control.job_id,
    lease_taken: controlLeased,
    renewed: false,
    final_state: (host.jobs as PersistentJobStore).get(control.job_id)!.state,
    reclaimed_after_ms: controlAt - startedAt,
    timeline: controlTimeline,
  };
  report.assertions = {
    settled_after_the_old_lease: elapsedMs > LEASE_MS,
    delivered_once: slow.calls === 1,
    result_identical_to_fast_run: same,
    control_reclaimed_without_renewal: (host.jobs as PersistentJobStore).get(control.job_id)!.state === "attention",
    comparison_readable: read.status === 200,
  };

  const failed = Object.entries(report.assertions as Record<string, boolean>).filter(([, ok]) => !ok);
  report.verdict = failed.length === 0 ? "PASS" : `FAIL:${failed.map(([name]) => name).join(",")}`;
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  await host.close();
  await reference.host.close();
  if (failed.length > 0) process.exitCode = 1;
}

await main();
