/**
 * NL-011-A7/A8 · the local-media budget belongs to the database, not to a process.
 *
 * The rules these cases pin:
 *
 *   · one persistent budget per SQLite database — one row, always;
 *   · a DECLARATION (the constructor option, or the environment) is not an override: a
 *     database that already holds a budget keeps it, and a declaration that contradicts
 *     it is a configuration mistake that is refused at start-up;
 *   · a connection that declares NOTHING uses the budget of the database, quietly;
 *   · the claim transaction reads the budget and the occupancy together, so an adjustment
 *     another process made applies to the next claim;
 *   · an old database is initialized conservatively and keeps its jobs and its history;
 *     the budget it has already run at takes part in that initialization and nowhere else;
 *   · the trusted adjustment is a method of the store and nothing else — no route, no
 *     command, no environment variable reaches it. A downgrade does not preempt running
 *     work, and an upgrade takes effect for the next claim.
 *
 * Every case runs against the real SQLite file, the real job store and the real
 * materialization store. Nothing renders and nothing calls a provider: the producers only
 * contribute the durable rows the admission reads.
 */
import { expect, it } from "vitest";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { MaterializationStore } from "../../../src/host/materialize/materialization-store.js";
import { PersistentJobStore } from "../../../src/host/persistent-job-store.js";
import { ProjectCatalog } from "../../../src/host/projects/project-catalog.js";
import { RevisionStore } from "../../../src/host/projects/revision-store.js";
import { NarralensHost } from "../../../src/host/server.js";

const NOW = Date.parse("2026-12-08T00:00:00.000Z");

async function databasePath(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "nl011-a7-budget-"));
  return join(directory, "host.sqlite");
}

interface Fixture {
  readonly revisions: RevisionStore;
  readonly jobs: PersistentJobStore;
  close(): void;
}

/**
 * One connection over one database file.
 *
 * `capacity` is what this connection DECLARES. A connection that declares nothing is
 * opened without the option at all, which is how a Host that was started without a
 * budget in its environment opens the database.
 */
function fixture(path: string, options: { readonly capacity?: number } = {}): Fixture {
  const revisions = new RevisionStore(path,
    options.capacity === undefined ? {} : { mediaCapacity: options.capacity });
  const jobs = new PersistentJobStore(revisions);
  return { revisions, jobs, close: () => revisions.close() };
}

/**
 * A materialize job with the real materialization row behind it.
 *
 * The materialize producer is the cheapest of the four: its committed input is one
 * materialization row, so a case about the budget needs no workflow and no provider.
 */
async function materializeJob(f: Fixture, id: string): Promise<string> {
  const materializations = new MaterializationStore(f.revisions);
  const job = f.jobs.create({ projectId: `p_${id}`, kind: "materialize", payload: {} });
  await materializations.create({
    materializationId: `mat_${id}`, projectId: `p_${id}`, comparisonId: `cmp_${id}`, proposalId: `prop_${id}`,
    jobId: job.job_id, baseRevision: 1, sourceDigest: "a".repeat(64), controlRevision: 0,
    proposalSha256: "", assetInventorySha256: "", rightsDigest: "",
    requestDigest: "b".repeat(64), idempotencyKey: `k-${id}`, requestedBindings: [],
  });
  return job.job_id;
}

/** How many local-media jobs this database is running at once. */
function occupancy(revisions: RevisionStore): number {
  return revisions.compose((db) => Number((db.prepare(
    `SELECT COUNT(*) AS n FROM job WHERE kind IN ('render','materialize','snapshot_publish')
      AND (state='running' OR (state='cancel_requested' AND lease_expires_at IS NOT NULL))`).get() as { n: number }).n));
}

/** The one record the budget of this database lives in. */
function budgetRecord(revisions: RevisionStore): { capacity: number; source: string; actor: string } {
  const row = revisions.compose((db) => db.prepare(
    "SELECT capacity, source, actor FROM host_media_budget WHERE id=1").get()) as
    { capacity?: number; source?: string; actor?: string } | undefined;
  if (row?.capacity === undefined) throw new Error("this database holds no budget record");
  return { capacity: Number(row.capacity), source: String(row.source ?? ""), actor: String(row.actor ?? "") };
}

/** How many budget records this database holds. There is only ever one. */
function budgetRows(revisions: RevisionStore): number {
  return revisions.compose((db) => Number((db.prepare(
    "SELECT COUNT(*) AS n FROM host_media_budget").get() as { n: number }).n));
}

/** How many job rows this database holds. */
function jobRows(revisions: RevisionStore): number {
  return revisions.compose((db) => Number((db.prepare(
    "SELECT COUNT(*) AS n FROM job").get() as { n: number }).n));
}

/** How many job events this database holds. */
function eventRows(revisions: RevisionStore): number {
  return revisions.compose((db) => Number((db.prepare(
    "SELECT COUNT(*) AS n FROM job_event").get() as { n: number }).n));
}

/** How many `running` events this job carries. */
function runningEvents(revisions: RevisionStore, jobId: string): number {
  return revisions.compose((db) => Number((db.prepare(
    "SELECT COUNT(*) AS n FROM job_event WHERE job_id=? AND type='running'").get(jobId) as { n: number }).n));
}

/**
 * Runs a second process over the same database file and returns what it printed.
 *
 * The second process is a real one: two processes opening one file at the same time is
 * what the first initialization has to survive.
 */
function runInitializer(path: string, declared: number | undefined):
  Promise<{ ok: boolean; capacity?: number; error?: string }> {
  const args = ["--import", "tsx", "tests/fixtures/media-budget-initializer.ts", path];
  if (declared !== undefined) args.push(String(declared));
  const child = spawn(process.execPath, args, { cwd: process.cwd(), stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => { output += chunk; });
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", () => {
      const lines = output.trim().split("\n").filter((text) => text.trim() !== "");
      const last = lines[lines.length - 1];
      if (last === undefined) { reject(new Error("the initializer printed nothing")); return; }
      resolve(JSON.parse(last) as { ok: boolean; capacity?: number; error?: string });
    });
  });
}

it("refuses a second connection that declares a different budget, in both start-up orders", async () => {
  // Order A: the permissive connection starts first, so the database is initialized at
  // two. The restrictive one declares one and is refused: it may not change the amount
  // of a database implicitly, and it may not run against a value it did not declare.
  const pathA = await databasePath();
  const permissive = fixture(pathA, { capacity: 2 });
  let refusalA: unknown;
  try { fixture(pathA, { capacity: 1 }); } catch (error) { refusalA = error; }
  expect(String(refusalA)).toMatch(/HOST_MEDIA_CAPACITY_MISMATCH/);
  expect(budgetRecord(permissive.revisions).capacity).toBe(2);
  expect(budgetRows(permissive.revisions)).toBe(1);

  // Order B: the restrictive connection starts first, and the permissive one is refused
  // the same way. The order of the two start-ups does not decide who wins: the first
  // initialization does.
  const pathB = await databasePath();
  const restrictive = fixture(pathB, { capacity: 1 });
  let refusalB: unknown;
  try { fixture(pathB, { capacity: 2 }); } catch (error) { refusalB = error; }
  expect(String(refusalB)).toMatch(/HOST_MEDIA_CAPACITY_MISMATCH/);
  expect(budgetRecord(restrictive.revisions).capacity).toBe(1);
  expect(budgetRows(restrictive.revisions)).toBe(1);

  permissive.close();
  restrictive.close();
  await rm(join(pathA, ".."), { recursive: true, force: true });
  await rm(join(pathB, ".."), { recursive: true, force: true });
}, 60_000);

it("holds a connection that declares nothing to the budget of the database", async () => {
  const path = await databasePath();
  const declared = fixture(path, { capacity: 2 });
  await materializeJob(declared, "n1");
  await materializeJob(declared, "n2");
  await materializeJob(declared, "n3");

  // A second connection that says nothing: it uses the budget of the database, and it is
  // not a configuration mistake.
  const quiet = fixture(path);
  expect(quiet.revisions.mediaCapacity).toBe(2);

  const first = quiet.jobs.claimMedia({ owner: "quiet_1", producer: "materialize", clock: () => NOW });
  expect(first).toMatchObject({ claimed: true, capacity: 2 });
  const second = quiet.jobs.claimMedia({ owner: "quiet_2", producer: "materialize", clock: () => NOW });
  expect(second).toMatchObject({ claimed: true, capacity: 2 });
  const third = quiet.jobs.claimMedia({ owner: "quiet_3", producer: "materialize", clock: () => NOW });
  expect(third).toMatchObject({ claimed: false, reason: "CAPACITY_EXHAUSTED", occupied: 2, capacity: 2 });
  expect(occupancy(quiet.revisions)).toBe(2);

  declared.close();
  quiet.close();
  await rm(join(path, ".."), { recursive: true, force: true });
}, 60_000);

it("does not let the environment change the budget of a database that already has one", async () => {
  const path = await databasePath();
  const first = fixture(path, { capacity: 1 });
  first.close();

  // A second process, started with a different environment on the same database. The
  // environment is a declaration like any other, and it contradicts the record.
  const previous = process.env.NARRALENS_MEDIA_CAPACITY;
  let conflict: unknown;
  try {
    process.env.NARRALENS_MEDIA_CAPACITY = "3";
    fixture(path);
  } catch (error) {
    conflict = error;
  } finally {
    if (previous === undefined) delete process.env.NARRALENS_MEDIA_CAPACITY;
    else process.env.NARRALENS_MEDIA_CAPACITY = previous;
  }
  expect(String(conflict)).toMatch(/HOST_MEDIA_CAPACITY_MISMATCH/);

  // The same environment on a database that has no budget yet is the first-time
  // candidate: it initializes the record, and the record says where the number came
  // from.
  const freshPath = await databasePath();
  let fresh: Fixture | undefined;
  try {
    process.env.NARRALENS_MEDIA_CAPACITY = "3";
    fresh = fixture(freshPath);
  } finally {
    if (previous === undefined) delete process.env.NARRALENS_MEDIA_CAPACITY;
    else process.env.NARRALENS_MEDIA_CAPACITY = previous;
  }
  expect(fresh!.revisions.mediaCapacity).toBe(3);
  expect(budgetRecord(fresh!.revisions)).toMatchObject({ capacity: 3, source: "environment" });

  fresh!.close();
  await rm(join(path, ".."), { recursive: true, force: true });
  await rm(join(freshPath, ".."), { recursive: true, force: true });
}, 60_000);

it("initializes one budget when two processes open the same fresh database at the same time", async () => {
  // The same declaration from two processes: one record, and both connections use it.
  const path = await databasePath();
  const child = runInitializer(path, 3);
  const parent = fixture(path, { capacity: 3 });
  const report = await child;
  expect(report.ok).toBe(true);
  expect(report.capacity).toBe(3);
  expect(parent.revisions.mediaCapacity).toBe(3);
  expect(budgetRows(parent.revisions)).toBe(1);
  expect(budgetRecord(parent.revisions)).toMatchObject({ capacity: 3 });

  // Different declarations from two processes: exactly one of them is refused, and the
  // record holds the budget of the one that was let in.
  const contested = await databasePath();
  const other = runInitializer(contested, 2);
  let refused: unknown;
  let winner: Fixture | undefined;
  try {
    winner = fixture(contested, { capacity: 1 });
  } catch (error) {
    refused = error;
  }
  const otherReport = await other;
  const refusals = [
    otherReport.ok ? undefined : otherReport.error,
    refused === undefined ? undefined : String(refused),
  ].filter((text): text is string => text !== undefined);
  expect(refusals).toHaveLength(1);
  expect(refusals[0]).toMatch(/HOST_MEDIA_CAPACITY_MISMATCH/);

  // Whichever of the two won, the database holds exactly one budget, and a connection
  // that declares nothing agrees with it.
  const reader = fixture(contested);
  expect(budgetRows(reader.revisions)).toBe(1);
  expect([1, 2]).toContain(budgetRecord(reader.revisions).capacity);
  expect(reader.revisions.mediaCapacity).toBe(budgetRecord(reader.revisions).capacity);

  parent.close();
  winner?.close();
  reader.close();
  await rm(join(path, ".."), { recursive: true, force: true });
  await rm(join(contested, ".."), { recursive: true, force: true });
}, 120_000);

it("keeps the jobs and the history of an old database, and starts it at the budget it ran at", async () => {
  const path = await databasePath();
  const f = fixture(path, { capacity: 2 });
  const job = await materializeJob(f, "old1");
  expect(f.jobs.claimMedia({ owner: "host_a", producer: "materialize", clock: () => NOW }))
    .toMatchObject({ claimed: true, job_id: job, capacity: 2 });
  f.jobs.recordCallback(job, { owner: "host_a", attempt: 1 }, { state: "succeeded" }, new Date(NOW));
  const jobsBefore = jobRows(f.revisions);
  const eventsBefore = eventRows(f.revisions);

  // The database as it was before the record existed: the table is gone, the jobs and
  // the history are still there.
  f.revisions.compose((db) => db.exec("DROP TABLE host_media_budget"));
  f.close();

  // It is opened again and initialized conservatively: the budget it has already run at
  // is the smallest budget it may be given, and the default of one is smaller still.
  const reopened = fixture(path);
  expect(reopened.revisions.mediaCapacity).toBe(1);
  expect(budgetRecord(reopened.revisions).capacity).toBe(1);
  // Nothing of the old database was lost on the way.
  expect(jobRows(reopened.revisions)).toBe(jobsBefore);
  expect(eventRows(reopened.revisions)).toBe(eventsBefore);
  expect(reopened.revisions.readJob(job)?.state).toBe("succeeded");

  // The history takes part in the initialization and nowhere else: the record is the
  // budget from now on, and the trusted adjustment is what changes it. A claim that
  // follows an adjustment to three runs under three, even though the history of this
  // database says it has run at two.
  expect(reopened.revisions.setMediaBudget(3)).toMatchObject({ previous: 1, current: 3 });
  await materializeJob(reopened, "old1b");
  const claimed = reopened.jobs.claimMedia({ owner: "host_a", producer: "materialize", clock: () => NOW });
  expect(claimed).toMatchObject({ claimed: true, capacity: 3 });

  reopened.close();
  await rm(join(path, ".."), { recursive: true, force: true });
}, 60_000);

it("initializes an old database at the budget it ran at, and refuses a declaration that contradicts it", async () => {
  const path = await databasePath();
  const f = fixture(path, { capacity: 2 });
  const job = await materializeJob(f, "old2");
  f.jobs.claimMedia({ owner: "host_a", producer: "materialize", clock: () => NOW });
  f.revisions.compose((db) => db.exec("DROP TABLE host_media_budget"));
  f.close();

  // A declaration of three on a database that has already run at two is accepted as the
  // first initialization, and the conservative rule lowers it to two.
  const reopened = fixture(path, { capacity: 3 });
  expect(reopened.revisions.mediaCapacity).toBe(2);
  expect(budgetRecord(reopened.revisions).capacity).toBe(2);

  // A declaration of three against the record that now exists is a configuration
  // mistake: the database keeps the budget it has.
  let refusal: unknown;
  try { fixture(path, { capacity: 3 }); } catch (error) { refusal = error; }
  expect(String(refusal)).toMatch(/HOST_MEDIA_CAPACITY_MISMATCH/);
  expect(job).toBeTruthy();

  reopened.close();
  await rm(join(path, ".."), { recursive: true, force: true });
}, 60_000);

it("does not preempt running work when the budget is lowered, and takes an upgrade up only after the authority was updated", async () => {
  const path = await databasePath();
  const f = fixture(path, { capacity: 2 });
  // A second connection that was opened BEFORE the adjustment, so it cannot have seen
  // the new budget in a field of its own.
  const other = fixture(path);
  const running = await materializeJob(f, "down1");
  const waiting = await materializeJob(f, "down2");

  expect(other.jobs.claimMedia({ owner: "host_a", producer: "materialize", clock: () => NOW }))
    .toMatchObject({ claimed: true, job_id: running, capacity: 2 });

  // The trusted adjustment: the only way to change the budget of a database that has
  // one. It is a method of the store — the job store the HTTP layer talks to does not
  // carry it, so no request and no command can reach it.
  expect((f.jobs as unknown as Record<string, unknown>)["setMediaBudget"]).toBeUndefined();
  expect(f.revisions.setMediaBudget(1, { actor: "operator" })).toMatchObject({ previous: 2, current: 1 });
  expect(budgetRecord(f.revisions)).toMatchObject({ capacity: 1, source: "trusted_adjustment", actor: "operator" });

  // The work that is running is untouched: no cancellation, no preemption, no new
  // attempt, no second event.
  expect(f.revisions.readJob(running)).toMatchObject({ state: "running", lease_owner: "host_a", attempt: 1 });
  expect(runningEvents(f.revisions, running)).toBe(1);

  // The claim that follows the downgrade is refused — and the connection that read the
  // budget when it was opened sees the new one, because the claim reads the record
  // inside its own transaction.
  const refused = other.jobs.claimMedia({ owner: "host_b", producer: "materialize", clock: () => NOW });
  expect(refused).toMatchObject({ claimed: false, reason: "CAPACITY_EXHAUSTED", occupied: 1, capacity: 1 });
  expect(f.revisions.readJob(waiting)?.state).toBe("queued");

  // The upgrade takes effect for the next claim.
  expect(f.revisions.setMediaBudget(2)).toMatchObject({ previous: 1, current: 2 });
  const claimed = other.jobs.claimMedia({ owner: "host_b", producer: "materialize", clock: () => NOW });
  expect(claimed).toMatchObject({ claimed: true, job_id: waiting, capacity: 2 });
  expect(occupancy(f.revisions)).toBe(2);

  f.close();
  other.close();
  await rm(join(path, ".."), { recursive: true, force: true });
}, 60_000);

it("refuses a budget it cannot use", async () => {
  const path = await databasePath();
  const f = fixture(path);
  expect(() => f.revisions.setMediaBudget(0)).toThrow(/MEDIA_CAPACITY_INVALID/);
  expect(() => f.revisions.setMediaBudget(1.5)).toThrow(/MEDIA_CAPACITY_INVALID/);
  expect(() => f.revisions.setMediaBudget(Number.NaN)).toThrow(/MEDIA_CAPACITY_INVALID/);
  expect(() => f.revisions.setMediaBudget(-1)).toThrow(/MEDIA_CAPACITY_INVALID/);
  // The refused adjustments changed nothing.
  expect(f.revisions.mediaCapacity).toBe(1);
  expect(budgetRecord(f.revisions).capacity).toBe(1);

  f.close();
  await rm(join(path, ".."), { recursive: true, force: true });
}, 60_000);

/**
 * Runs `work` with the store's `atomic` wrapped exactly once.
 *
 * The wrapper fires BEFORE the transaction is opened, so the work it runs happens outside
 * the write lock — which is the window in which the first initialization of a database is
 * decided: a connection that has read "no record yet" on one side, and a connection that
 * commits the record on the other side. The order is decided here instead of raced, so
 * both orders of the same race can be checked in one run.
 */
function withAtomicHook(work: (setHook: (run: () => void) => void) => void): void {
  const original = RevisionStore.prototype.atomic;
  let pending: (() => void) | undefined;
  RevisionStore.prototype.atomic = function <T>(this: RevisionStore, operation: () => T): T {
    const run = pending;
    pending = undefined;
    run?.();
    return original.call(this, operation) as T;
  };
  try {
    work((run) => { pending = run; });
  } finally {
    RevisionStore.prototype.atomic = original;
  }
}

/**
 * An OLD database that has run media work at two and holds no budget record yet.
 *
 * The record is dropped rather than never written: that is the state of a database that
 * was used before the record existed, and it is the state in which the history floor
 * applies.
 */
async function oldDatabase(path: string, id: string): Promise<void> {
  const seed = fixture(path, { capacity: 2 });
  await materializeJob(seed, id);
  expect(seed.jobs.claimMedia({ owner: "host_a", producer: "materialize", clock: () => NOW }))
    .toMatchObject({ claimed: true, capacity: 2 });
  seed.revisions.compose((db) => db.exec("DROP TABLE host_media_budget"));
  seed.close();
}

it("refuses the loser of a first-initialization race whose conflict the history floor hides", async () => {
  // Order A: the connection that declares three reads "no record yet" and is overtaken —
  // the connection that declares two commits the record first. The three contradicts the
  // two the database now holds, and the history floor (two) is exactly the number of the
  // record, so the contradiction is indistinguishable from this connection's own
  // conservative value. The loser must be refused anyway: it declared three.
  const pathA = await databasePath();
  await oldDatabase(pathA, "race_a");
  let winner: RevisionStore | undefined;
  let refusalA: unknown;
  withAtomicHook((setHook) => {
    setHook(() => { winner = new RevisionStore(pathA, { mediaCapacity: 2 }); });
    try { new RevisionStore(pathA, { mediaCapacity: 3 }); } catch (error) { refusalA = error; }
  });
  expect(String(refusalA)).toMatch(/HOST_MEDIA_CAPACITY_MISMATCH/);
  expect(String(refusalA)).toMatch(/declared=3:persisted=2/);
  expect(winner?.mediaCapacity).toBe(2);
  expect(budgetRecord(winner!).capacity).toBe(2);
  expect(budgetRows(winner!)).toBe(1);

  // Order B: the connection that declares three wins the first write. It is the genuine
  // first writer of an old database, so the history floor lowers its three to two — and
  // the connection that declares two, which comes second, agrees with the record and is
  // let in. The floor applies to the first write only, and both orders end on one record.
  const pathB = await databasePath();
  await oldDatabase(pathB, "race_b");
  let firstWriter: RevisionStore | undefined;
  let second: RevisionStore | undefined;
  let refusalB: unknown;
  withAtomicHook((setHook) => {
    setHook(() => { firstWriter = new RevisionStore(pathB, { mediaCapacity: 3 }); });
    try { second = new RevisionStore(pathB, { mediaCapacity: 2 }); } catch (error) { refusalB = error; }
  });
  expect(refusalB).toBeUndefined();
  expect(firstWriter?.mediaCapacity).toBe(2);
  expect(second?.mediaCapacity).toBe(2);
  expect(budgetRecord(second!).capacity).toBe(2);
  expect(budgetRows(second!)).toBe(1);

  firstWriter?.close();
  winner?.close();
  second?.close();
  await rm(dirname(pathA), { recursive: true, force: true });
  await rm(dirname(pathB), { recursive: true, force: true });
}, 60_000);

it("judges the declaration of an injected store by the row the database holds now", async () => {
  const path = await databasePath();
  const authority = fixture(path, { capacity: 2 });
  // A second connection over the same file, opened before the adjustment below: it still
  // reports the value it was opened with.
  const injected = fixture(path, { capacity: 2 });
  const job = await materializeJob(authority, "injected");
  expect(authority.jobs.claimMedia({ owner: "host_a", producer: "materialize", clock: () => NOW }))
    .toMatchObject({ claimed: true, job_id: job, capacity: 2 });

  // The trusted adjustment lowers the budget of the database. The connection that was
  // opened before it does not know: its own value is the one it was opened with.
  expect(authority.revisions.setMediaBudget(1, { actor: "operator" })).toMatchObject({ previous: 2, current: 1 });
  expect(budgetRecord(authority.revisions).capacity).toBe(1);
  expect(injected.revisions.mediaCapacity).toBe(2);

  const root = dirname(path);
  const host = (mediaCapacity?: number): NarralensHost => new NarralensHost({
    catalog: new ProjectCatalog(new Map()),
    revisionStore: injected.revisions,
    snapshotsRoot: join(root, "snapshots"),
    migrationsRoot: join(root, "migrations"),
    adoptionStagingRoot: join(root, "adoption"),
    derivedRoot: join(root, "derived"),
    ...(mediaCapacity === undefined ? {} : { mediaCapacity }),
  });

  // The declaration that agrees with the row the database holds now: the Host starts.
  expect(() => host(1)).not.toThrow();
  // The declaration that contradicts it is a configuration mistake and is refused — the
  // value the connection was opened with is not the value the database holds.
  let refusal: unknown;
  try { host(2); } catch (error) { refusal = error; }
  expect(String(refusal)).toMatch(/HOST_MEDIA_CAPACITY_MISMATCH/);
  expect(String(refusal)).toMatch(/declared=2:persisted=1/);
  // A Host that declares nothing uses the budget of the database, quietly.
  expect(() => host()).not.toThrow();

  // None of this touched the work that is running: the downgrade does not preempt it and
  // the start-up does not disturb it.
  expect(authority.revisions.readJob(job)).toMatchObject({ state: "running", lease_owner: "host_a", attempt: 1 });
  expect(runningEvents(authority.revisions, job)).toBe(1);
  expect(budgetRecord(authority.revisions).capacity).toBe(1);

  // The Hosts were never listened to, so they hold no server and no timer. Closing one of
  // them closes the store that was handed to it, so the stores are closed here instead.
  authority.close();
  injected.close();
  await rm(root, { recursive: true, force: true });
}, 60_000);
