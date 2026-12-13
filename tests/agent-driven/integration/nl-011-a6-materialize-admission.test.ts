/**
 * NL-011-A6 · the materialize producer and the shared local-media admission.
 *
 * A materialization spends the same local media a render spends, so it takes a slot of the
 * same budget instead of a lease of its own. These cases use the real SQLite file, the
 * real job store, the real materialization store and the real service, and every run
 * stops at the service's own `after_lease` fault point — before a binding is resolved
 * and before a renderer is reached. Nothing here encodes a frame.
 *
 * 1. A real materialization whose budget is spent by another producer does not claim:
 *    no lease, no attempt, no `running` event, and the durable occupancy stays at one.
 *    Once the budget is free the SAME job claims, exactly once.
 * 2. Two queued materializations of the same producer do not run at the same time: the
 *    first holds the only slot of the shared budget and the second waits for it, costing
 *    no attempt and no event. When the first gives the slot back, the same drain
 *    converges the second one, exactly once.
 */
import { expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DerivedArtifactStore } from "../../../src/host/materialize/derived-artifact-store.js";
import { MaterializationStore } from "../../../src/host/materialize/materialization-store.js";
import { MaterializeService } from "../../../src/host/materialize/materialize-service.js";
import { PersistentJobStore } from "../../../src/host/persistent-job-store.js";
import { RevisionStore } from "../../../src/host/projects/revision-store.js";

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function until(check: () => boolean, timeoutMs = 15_000): Promise<void> {
  const end = Date.now() + timeoutMs;
  while (!check() && Date.now() < end) await sleep(10);
  expect(check()).toBe(true);
}

/** How many times this job was actually taken by a producer. */
function runningEvents(revisions: RevisionStore, jobId: string): number {
  return revisions.compose(db => Number((db.prepare(
    "SELECT COUNT(*) AS n FROM job_event WHERE job_id=? AND type='running'").get(jobId) as { n: number }).n));
}

/** How many local-media jobs this database is running right now. */
function mediaOccupancy(revisions: RevisionStore): number {
  return revisions.compose(db => Number((db.prepare(
    "SELECT COUNT(*) AS n FROM job WHERE kind IN ('render','materialize','snapshot_publish') AND state='running'"
  ).get() as { n: number }).n));
}

/** A run parks at the fault point until the test opens its gate. */
function gate(): { open: () => void; wait: Promise<void> } {
  let opened = false;
  const waiters: Array<() => void> = [];
  return {
    open: () => { opened = true; for (const resolve of waiters.splice(0)) resolve(); },
    wait: new Promise<void>(resolve => {
      if (opened) resolve(); else waiters.push(resolve);
    }),
  };
}

interface Fixture {
  readonly base: string;
  readonly revisions: RevisionStore;
  readonly jobs: PersistentJobStore;
  readonly materializations: MaterializationStore;
  readonly service: MaterializeService;
  /** The fault points the service reached. Empty means no producer run started. */
  readonly faults: string[];
  /** One gate per run that parked at the fault point. */
  readonly gates: Array<{ open: () => void }>;
  /** A real materialization row and the job it belongs to. */
  readonly materialize: (id: string, project: string) => Promise<{ job_id: string; materialization_id: string }>;
  close(): Promise<void>;
}

async function fixture(): Promise<Fixture> {
  const base = await mkdtemp(join(tmpdir(), "narralens-a6-materialize-"));
  const revisions = new RevisionStore(join(base, "narralens.sqlite"));
  const jobs = new PersistentJobStore(revisions);
  const materializations = new MaterializationStore(revisions);
  const artifacts = new DerivedArtifactStore(join(base, "derived"));
  const faults: string[] = [];
  const gates: Array<{ open: () => void }> = [];
  const service = new MaterializeService({
    jobs, materializations, artifacts,
    // Every port below the lease fails loudly: a case that reaches one of them is a case
    // that tried to render, and this file never renders.
    resolver: { resolve: async () => { throw new Error("UNEXPECTED_RESOLVE"); } } as never,
    inventory: { inventory: async () => { throw new Error("UNEXPECTED_INVENTORY"); } } as never,
    bindings: { bind: async () => { throw new Error("UNEXPECTED_BIND"); } } as never,
    plans: { build: () => { throw new Error("UNEXPECTED_PLAN"); } } as never,
    proxies: { render: async () => { throw new Error("UNEXPECTED_RENDER"); } } as never,
    readComparison: async () => { throw new Error("UNEXPECTED_COMPARISON"); },
    resolveMedia: async () => { throw new Error("UNEXPECTED_MEDIA"); },
    // The run stops right after the lease: that is enough to prove the producer really
    // took the job, and it is before any binding or any renderer. The run parks there
    // until the test opens the gate, so the case can observe a row that holds the budget.
    fault: async (point) => {
      faults.push(point);
      if (point === "after_lease") {
        const parked = gate();
        gates.push(parked);
        await parked.wait;
      }
      throw new Error("stopped before the renderer");
    },
    onDiagnostic: () => { /* the diagnostics are not what these cases are about */ },
  });
  const materialize = (id: string, project: string) => {
    const job = jobs.create({ projectId: project, kind: "materialize", payload: {} });
    return { job_id: job.job_id, materialization_id: id };
  };
  const write = async (id: string, project: string, jobId: string) => {
    await materializations.create({
      materializationId: id, projectId: project, comparisonId: "c", proposalId: "r",
      jobId, baseRevision: 1, sourceDigest: "a".repeat(64), controlRevision: 0,
      proposalSha256: "", assetInventorySha256: "", rightsDigest: "",
      requestDigest: "b".repeat(64), idempotencyKey: `k-${id}`, requestedBindings: [],
    });
  };
  return {
    base, revisions, jobs, materializations, service, faults, gates,
    materialize: async (id: string, project: string) => {
      const created = materialize(id, project);
      await write(id, project, created.job_id);
      return created;
    },
    close: async () => {
      await service.shutdown(1000).catch(() => undefined);
      revisions.close();
      await rm(base, { recursive: true, force: true });
    },
  };
}

it("does not claim a real materialization while the shared media budget is spent, and claims the same job once it is free", async () => {
  const f = await fixture();
  try {
    // Another producer holds the one slot of this database's media budget, with a real
    // lease on a real media job row: the durable facts the admission reads.
    const occupier = f.jobs.create({ projectId: "project_occupier", kind: "render", payload: { fixture: "budget-occupier" } });
    expect(f.jobs.acquireLease(occupier.job_id, { owner: "budget-occupier", leaseMs: 60_000 })).toBe(true);

    // A real materialization of the real producer.
    const target = await f.materialize("mat_a", "p1");
    const waiting = f.service.drain();

    // The budget is spent, so the materialization did not start. It took nothing: no
    // lease, no attempt, no `running` event, and the durable occupancy is still one.
    // The drain is given a moment to start one, if it were going to.
    await sleep(300);
    expect(f.faults).toEqual([]);
    expect(f.revisions.readJob(target.job_id)).toMatchObject({ state: "queued", lease_owner: null, attempt: 0 });
    expect(runningEvents(f.revisions, target.job_id)).toBe(0);
    expect(mediaOccupancy(f.revisions)).toBe(1);
    await waiting;

    // Give the budget back. The ordinary drain converges the SAME job, and it takes it
    // exactly once.
    expect(f.jobs.releaseLease(occupier.job_id, "budget-occupier")).toBe(true);
    const drain = f.service.drain();
    await until(() => f.faults.length === 1);
    f.gates[0]!.open();
    await drain;
    expect(f.faults).toEqual(["after_lease"]);
    expect(f.revisions.readJob(target.job_id)).toMatchObject({ attempt: 1 });
    expect(runningEvents(f.revisions, target.job_id)).toBe(1);
  } finally {
    await f.close();
  }
}, 60_000);

it("runs one materialization at a time under the shared budget, and runs the next one when the first gives the slot back", async () => {
  const f = await fixture();
  try {
    const first = await f.materialize("mat_a", "p1");
    const second = await f.materialize("mat_b", "p2");
    const drain = f.service.drain();

    // The first row took the only slot of the shared budget and is holding it.
    await until(() => f.gates.length >= 1);

    // The second row may not start while the first holds that slot. It waits, and the
    // wait costs no attempt and no event.
    await sleep(250);
    expect(f.faults).toEqual(["after_lease"]);
    expect(f.revisions.readJob(second.job_id)).toMatchObject({ state: "queued", lease_owner: null, attempt: 0 });
    expect(runningEvents(f.revisions, second.job_id)).toBe(0);
    expect(mediaOccupancy(f.revisions)).toBe(1);

    // The first gives the slot back: the same drain converges the second one, by name,
    // exactly once.
    f.gates[0]!.open();
    await until(() => f.gates.length >= 2);
    expect(f.faults).toEqual(["after_lease", "after_lease"]);
    expect(f.revisions.readJob(second.job_id)).toMatchObject({ attempt: 1 });
    expect(runningEvents(f.revisions, second.job_id)).toBe(1);

    f.gates[1]!.open();
    await drain;
    // Each of the two jobs was taken exactly once.
    expect(f.revisions.readJob(first.job_id)).toMatchObject({ attempt: 1 });
    expect(runningEvents(f.revisions, first.job_id)).toBe(1);
  } finally {
    await f.close();
  }
}, 60_000);
