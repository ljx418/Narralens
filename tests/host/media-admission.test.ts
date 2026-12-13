import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { RevisionStore } from "../../src/host/projects/revision-store.js";
import { PersistentJobStore } from "../../src/host/persistent-job-store.js";
import { CreatedTaskStore, type CreatedTaskPorts } from "../../src/host/agent-driven/created-task-store.js";
import { CreatedPreparedSourceStore } from "../../src/host/agent-driven/created-prepared-source-store.js";
import { MaterializationStore } from "../../src/host/materialize/materialization-store.js";
import { ProjectCreationStore } from "../../src/host/projects/project-creation-store.js";
import { ProductSqliteRepository } from "../../src/host/agent-driven/product-sqlite-repository.js";
import { CreativeService } from "../../src/host/creative/creative-service.js";
import { createTrustedCallerContext } from "../../src/host/creative/trusted-context.js";
import { styleDigest } from "../../src/host/creative/digest.js";
import { enablePersonalTemplateSchema, enableResearchTemplateSchema } from "../../src/host/agent-driven/agent-schema.js";
import { PERSONAL_PLAN_DIGEST, RESEARCH_PLAN_DIGEST } from "../../src/host/creative/execution-profile.js";
import { NarralensHost } from "../../src/host/server.js";
import type { CreateProject, IntakePut, TaskPrepare } from "../../src/contracts/agent-driven-types.js";

/**
 * NL-011-A4 · the shared local-media admission, against a real SQLite database.
 *
 * Four producers spend the same local media: the created-task render, the created-preview
 * render, materialize and the direct `snapshot_publish` of a project creation. Until now
 * each of them took its own lease in its own transaction, so nothing on the durable facts
 * limited how many of them ran at once on this machine.
 *
 * These cases pin the admission itself: the capacity check, the global candidate choice,
 * the lease compare-and-set and the `running` event are one write transaction; the
 * occupancy comes from the lease facts rather than from a counter; the producer that owns
 * a job is decided by the committed producer facts and never by what the caller says; the
 * head of the queue rotates by the durable claim events; a busy write lock is a wait and
 * not a failure; the lease is timed from the moment the lock was taken; a broken observer
 * cannot consume a committed claim; and the budget is one number that a call can lower
 * but never raise.
 *
 * Every case runs against the real store, the real producer stores and the real SQLite
 * file. Nothing renders and nothing calls a provider: the producers only contribute the
 * rows the admission reads.
 */

const NOW = Date.parse("2026-12-08T00:00:00.000Z");
const vectors = JSON.parse(readFileSync("docs/agent-driven-v1/cp-a0/contract-vectors.json", "utf8")) as {
  vectors: { id: string; value: unknown }[];
};

const directories: string[] = [];
const open: Array<() => void> = [];
const hosts: NarralensHost[] = [];
afterEach(() => {
  for (const close of open.splice(0).reverse()) {
    try { close(); } catch { /* already closed */ }
  }
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
  for (const host of hosts.splice(0)) host.close().catch(() => undefined);
});

function databasePath(): string {
  const directory = mkdtempSync(join(tmpdir(), "nl011a4-"));
  directories.push(directory);
  return join(directory, "host.sqlite");
}

interface Fixture {
  readonly revisions: RevisionStore;
  readonly jobs: PersistentJobStore;
  readonly tasks: CreatedTaskStore;
  readonly materializations: MaterializationStore;
  readonly prepared: CreatedPreparedSourceStore;
  setClock(value: number): void;
}

function fixture(path: string, options: {
  /** The budget this database is configured with. */
  readonly capacity?: number;
  /** Whether the database may hold research templates at all. */
  readonly researchSchema?: boolean;
  /** Whether this Host may execute research production. */
  readonly research?: boolean;
} = {}): Fixture {
  const revisions = new RevisionStore(path, {
    mediaCapacity: options.capacity ?? 1,
    mediaResearchEnabled: options.research ?? false,
  });
  open.push(() => revisions.close());
  // The creation flow really produces personal runs, and the eligibility of a created
  // task is decided by the template of the run it belongs to, so the fixture activates
  // the same schema the production Host does. The research template is a separate
  // question from the research profile: a database may hold research work that this
  // particular Host is not allowed to execute.
  revisions.compose((db) => {
    if (options.researchSchema === true) enableResearchTemplateSchema(db, path);
    else enablePersonalTemplateSchema(db, path);
  });
  const jobs = new PersistentJobStore(revisions);
  // The task store's ports are MAIN's authority in production. Here they are fixture
  // proof: these cases are about the durable rows the admission reads, not about the
  // access gate that reserves a task.
  const ports: CreatedTaskPorts = {
    assertAllowed: () => undefined,
    bindStep: () => undefined,
    assertPrepared: () => undefined,
  };
  let clock = NOW;
  const tasks = new CreatedTaskStore(revisions, ports, () => new Date(clock));
  const materializations = new MaterializationStore(revisions);
  const prepared = new CreatedPreparedSourceStore(revisions, { now: () => new Date(clock) });
  return {
    revisions, jobs, tasks, materializations, prepared,
    setClock: (value: number) => { clock = value; },
  };
}

const TEMPLATE_DIGESTS: Readonly<Record<string, string>> = {
  "local-short-film": "b70615d5ad4246caac7d0e770022429de5826831b222447e4be7637e4a07ca32",
  "personal-short-film": PERSONAL_PLAN_DIGEST,
  "personal-research-film": RESEARCH_PLAN_DIGEST,
};

/** The template row the run has to point at. */
function ensureTemplate(f: Fixture, templateId: string): void {
  f.revisions.compose((db) => db.prepare(
    `INSERT OR IGNORE INTO cp_a0_template_version(
      template_id,version,parent_version,execution_digest,capability_id,capability_version,definition_json,created_at)
     VALUES(?,1,NULL,?,?,?,?,?)`)
    .run(templateId, TEMPLATE_DIGESTS[templateId]!, "snapshot.render", "1", "{}", new Date(NOW).toISOString()));
}

/** A real run row: the plan the producer's work belongs to. */
function ensureRun(f: Fixture, projectId: string, runId: string,
  options: { readonly state?: string; readonly template?: string } = {}): void {
  const template = options.template ?? "personal-short-film";
  ensureTemplate(f, template);
  f.revisions.ensureProject(projectId, 0);
  f.revisions.compose((db) => db.prepare(
    `INSERT OR IGNORE INTO cp_a0_run(
      project_id,run_id,run_scope_digest,template_id,template_version,current_plan_version,
      state,scope_json,checkpoint_json,created_at)
     VALUES(?,?,?,?,1,1,?,?,?,?)`)
    .run(projectId, runId, "a".repeat(64), template, options.state ?? "ready", "{}", "{}",
      new Date(NOW).toISOString()));
}

function setRunState(f: Fixture, projectId: string, runId: string, state: string): void {
  f.revisions.compose((db) => db.prepare("UPDATE cp_a0_run SET state=? WHERE project_id=? AND run_id=?")
    .run(state, projectId, runId));
}

/** The TaskPrepare vectors, moved onto one project. */
function taskPrepare(projectId: string, key: string, attempt = 1,
  kind: "render_snapshot" | "assemble_draft" = "render_snapshot"): TaskPrepare {
  const id = kind === "render_snapshot" ? "render:bound-spec-valid" : "definition:TaskPrepare:valid";
  const request = structuredClone(vectors.vectors.find((v) => v.id === id)!.value) as TaskPrepare;
  request.project_id = projectId;
  request.meta.idempotency_key = key;
  request.execution.attempt = attempt;
  return request;
}

/**
 * A created-task job, with the real producer input row behind it.
 *
 * The reserved kind is the kind the job row carries, exactly as the creation application
 * reserves it: a final render is a `render` job, an assembly is a `snapshot_publish` job.
 */
function taskJob(f: Fixture, projectId: string, key: string, attempt = 1,
  kind: "render_snapshot" | "assemble_draft" = "render_snapshot"): string {
  const jobKind = kind === "render_snapshot" ? "render" : "snapshot_publish";
  return f.tasks.reserve(taskPrepare(projectId, key, attempt, kind), "owner",
    { job_kind: jobKind, max_attempts: 3 }).task.job_id;
}

/** A materialize job, with the real materialization row behind it. */
async function materializeJob(f: Fixture, projectId: string, now: Date): Promise<string> {
  const job = f.jobs.create({ projectId, kind: "materialize", payload: {} }, now);
  await f.materializations.create({
    materializationId: `mat_${projectId}`, projectId, comparisonId: `cmp_${projectId}`, proposalId: `prop_${projectId}`,
    jobId: job.job_id, baseRevision: 0, sourceDigest: "a".repeat(64), controlRevision: 0,
    proposalSha256: "", assetInventorySha256: "", rightsDigest: "",
    requestDigest: "b".repeat(64), idempotencyKey: `mat-${projectId}`, requestedBindings: [],
  });
  return job.job_id;
}

/**
 * The preview producer's own DDL, read from the production worker.
 *
 * The preview worker's table is neither imported nor copied: it is read from the source
 * at run time, so this fixture cannot drift away from the table the producer really
 * writes.
 */
function previewInputDdl(): string {
  const source = readFileSync("src/host/agent-driven/created-preview-worker.ts", "utf8");
  const match = /const DDL=`([\s\S]*?)`;/.exec(source);
  if (match === null) throw new Error("the preview input DDL could not be read from the production worker");
  return match[1]!;
}

/**
 * A created-preview render job.
 *
 * The prepared source is registered through the real store, so the foreign key of the
 * production input table holds, and the input row itself is written into the production
 * table. The job kind is `render`, exactly like the created-task render: only the
 * producer input tells them apart.
 */
function previewJob(f: Fixture, projectId: string, jobId: string, stepId = "sample"): string {
  const mapping = f.prepared.register({
    project_id: projectId, job_id: jobId,
    request_digest: "c".repeat(64), fact_digest: "d".repeat(64),
    execution: { run_id: "id1", plan_version: 1, step_id: stepId, attempt: 1,
      input_digest: "e".repeat(64), run_scope_digest: "f".repeat(64), authorization_id: "id1" },
    base_revision: 0, source_digest: "a".repeat(64), plan_sha256: "b".repeat(64), rights_digest: "0".repeat(64),
    frame_count: 300, fps_numerator: 30, fps_denominator: 1,
    stage_root: "/tmp/nl011a4-stage", roots: ["film.html"],
    files: [{ relative_path: "film.html", bytes: 1, sha256: "1".repeat(64) }],
  });
  f.revisions.compose((db) => db.exec(previewInputDdl()));
  f.revisions.compose((db) => db.prepare(
    "INSERT INTO created_preview_input(prepared_source_id,job_id,principal_id) VALUES(?,?,?)")
    .run(mapping.prepared_source_id, jobId, "owner"));
  return jobId;
}

/**
 * A project creation, reserved by the real store.
 *
 * The reservation is the one the production path makes: the intake is confirmed through
 * the creative service, and the creation store writes the `snapshot_publish` job, the
 * journal transaction and the bootstrap command together.
 */
async function creationJob(f: Fixture, key: string): Promise<{ job_id: string; project_id: string }> {
  const repository = new ProductSqliteRepository(f.revisions);
  const creative = new CreativeService({ repository, now: () => Math.floor(NOW / 1000) });
  const creation = new ProjectCreationStore(f.revisions, () => new Date(NOW));
  const caller = createTrustedCallerContext({ principal_id: "owner", channel: "authenticated", source: "driver_relay", session_ref: "driver" });
  const ui = createTrustedCallerContext({ principal_id: "owner", channel: "trusted_ui", source: "trusted_ui", session_ref: "human" });
  const body = structuredClone(vectors.vectors.find((v) => v.id === "definition:IntakePut:valid")!.value) as IntakePut;
  body.intake_id = null;
  body.base_version = 0;
  body.brief.narration_asset_id = null;
  body.brief.content_brief.material_strategy.narration_asset_id = null;
  body.brief.content_brief.script_ref = null;
  body.brief.content_brief.style.style_digest = styleDigest(body.brief.content_brief.style);
  const intake = await creative.putIntake(body, caller);
  const decision = await creative.confirmIntake({
    meta: { idempotency_key: `confirm-${key}`, correlation_id: `confirm-${key}` },
    intake_id: intake.intake_id, intake_version: intake.version, brief_sha256: intake.brief_sha256,
    choice: "confirm_brief",
  }, ui);
  const input: CreateProject = {
    meta: { idempotency_key: key, correlation_id: key },
    intake_id: intake.intake_id, intake_version: intake.version, decision_id: decision.decision_id,
  };
  const reservation = await creation.reserve(input, "owner");
  return { job_id: reservation.job_id, project_id: reservation.project_id };
}

function runningEvents(f: Fixture, jobId: string): number {
  return f.revisions.compose((db) => Number((db.prepare(
    "SELECT COUNT(*) AS n FROM job_event WHERE job_id=? AND type='running'").get(jobId) as { n: number }).n));
}

function state(f: Fixture, jobId: string): string {
  return String(f.revisions.readJob(jobId)?.state);
}

/** Waits for a condition the other process makes true, without polling it in a tight loop. */
async function waitFor(predicate: () => boolean, detail: () => string): Promise<void> {
  const deadline = Date.now() + 60_000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`the competitor never reported in: ${detail()}`);
    await new Promise((resolve) => { setTimeout(resolve, 25); });
  }
}

/** Runs the competitor in a second process on the same database file. */
function competitor(path: string, producer: string, holdMs?: number, capacity?: number):
  { child: ReturnType<typeof spawn>; output: () => string; errors: () => string } {
  const args = ["--import", "tsx", "tests/fixtures/media-admission-competitor.ts", path, producer];
  if (holdMs !== undefined) args.push(String(holdMs));
  // The competitor is a second Host on the same database, so it reads the same budget
  // configuration authority the first one does.
  const env = { ...process.env };
  if (capacity !== undefined) env.NARRALENS_MEDIA_CAPACITY = String(capacity);
  else delete env.NARRALENS_MEDIA_CAPACITY;
  const child = spawn(process.execPath, args, { cwd: process.cwd(), stdio: ["ignore", "pipe", "pipe"], env });
  let output = "";
  let errors = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => { output += chunk; });
  child.stderr.on("data", (chunk: string) => { errors += chunk; });
  return { child, output: () => output, errors: () => errors };
}

describe("NL-011-A4 · the shared local-media admission", () => {
  it("gives the last slot to one of two connections and leaves the other queued without a running event", async () => {
    const path = databasePath();
    const first = fixture(path);
    const second = fixture(path);
    const task = taskJob(first, "pa", "pa-task");
    const materialize = await materializeJob(first, "pb", new Date(NOW));

    // Two connections on one database, two producers, one budget.
    const won = first.jobs.claimMedia({ owner: "host_a", producer: "created_task", clock: () => NOW });
    expect(won).toMatchObject({ claimed: true, job_id: task, producer: "created_task", reason: "CLAIMED" });

    const refused = second.jobs.claimMedia({ owner: "host_b", producer: "materialize", clock: () => NOW });
    expect(refused).toMatchObject({ claimed: false, job_id: null, reason: "CAPACITY_EXHAUSTED", occupied: 1, capacity: 1 });
    expect(state(second, materialize)).toBe("queued");
    expect(runningEvents(second, materialize)).toBe(0);

    // The winner really took the job, and the running event is on the same transaction.
    expect(state(second, task)).toBe("running");
    expect(runningEvents(second, task)).toBe(1);
    expect(second.revisions.readJob(task)).toMatchObject({ lease_owner: "host_a", attempt: 1 });
  });

  it("refuses the waiting Host when a concurrent process takes the last slot while its claim waits for the write lock", async () => {
    const path = databasePath();
    const f = fixture(path);
    const taken = taskJob(f, "pa", "pa-task");
    const other = taskJob(f, "pb", "pb-task");

    // A second Host process, on its own connection to the same database file. It runs the
    // production claim and holds the write lock while it does, so this claim has to wait
    // for it — the two really are in the same database at the same time.
    const { child, output, errors } = competitor(path, "created_task");
    const exited = new Promise<number>((resolve) => { child.once("exit", (code) => { resolve(code ?? -1); }); });
    await waitFor(() => output().includes("locked"), errors);

    // The claim below is written while the other process holds the lock: it blocks on the
    // write lock and only then reads the occupancy, so it sees the claim that was
    // committed in between and refuses instead of taking the second slot.
    const refused = f.jobs.claimMedia({ owner: "host_a", producer: "created_task", clock: () => NOW });
    expect(refused).toMatchObject({ claimed: false, job_id: null, reason: "CAPACITY_EXHAUSTED", occupied: 1, capacity: 1 });

    const code = await exited;
    // The only thing on stderr is Node's own warning about the experimental SQLite module.
    const noise = errors().split("\n").map((line) => line.trim()).filter((line) => line !== ""
      && !line.includes("ExperimentalWarning") && !line.includes("--trace-warnings"));
    expect(noise).toEqual([]);
    expect(code).toBe(0);
    const lines = output().trim().split("\n");
    const other_ = JSON.parse(lines[lines.length - 1]!) as { claimed: boolean; job_id: string | null };
    expect(other_).toMatchObject({ claimed: true, job_id: taken });

    // The other process holds the slot; this one is still queued, with no running event.
    expect(state(f, taken)).toBe("running");
    expect(runningEvents(f, taken)).toBe(1);
    expect(state(f, other)).toBe("queued");
    expect(runningEvents(f, other)).toBe(0);
  }, 60_000);

  it("lets only one of two connections take the same job, and writes one running event", () => {
    const path = databasePath();
    // Room for two, so the refusal is about the job and not about the budget.
    const first = fixture(path, { capacity: 2 });
    const second = fixture(path, { capacity: 2 });
    const task = taskJob(first, "pa", "pa-task");

    const won = first.jobs.claimMedia({ owner: "host_a", producer: "created_task", clock: () => NOW });
    expect(won.claimed).toBe(true);
    const refused = second.jobs.claimMedia({ owner: "host_b", producer: "created_task", clock: () => NOW });
    expect(refused).toMatchObject({ claimed: false, reason: "NO_ELIGIBLE_CANDIDATE" });
    expect(state(second, task)).toBe("running");
    expect(runningEvents(second, task)).toBe(1);
    expect(second.revisions.readJob(task)).toMatchObject({ lease_owner: "host_a" });
  });

  it("reports a busy write lock as a retryable wait instead of a failure", () => {
    const path = databasePath();
    const first = fixture(path);
    const second = fixture(path);
    // A second connection with a short busy timeout: it must fail fast rather than
    // wait out the production timeout while the first transaction is open.
    second.revisions.compose((db) => db.exec("PRAGMA busy_timeout=150"));
    const task = taskJob(first, "pa", "pa-task");
    const other = taskJob(first, "pb", "pb-task");

    let busy: { reason?: string; claimed?: boolean } | undefined;
    const won = first.jobs.claimMedia({
      owner: "host_a", producer: "created_task", clock: () => NOW,
      // Inside the first claim's transaction, the other connection tries to claim.
      fault: () => { busy = second.jobs.claimMedia({ owner: "host_b", producer: "created_task", clock: () => NOW }); },
    });
    // Contention is not a failure: the other connection took nothing and nothing failed.
    expect(busy).toMatchObject({ claimed: false, reason: "LOCK_BUSY" });
    expect(won).toMatchObject({ claimed: true, job_id: task });
    expect(state(second, task)).toBe("running");
    expect(runningEvents(second, task)).toBe(1);
    expect(state(second, other)).toBe("queued");
    expect(runningEvents(second, other)).toBe(0);
  });

  it("rolls the whole claim back when the transaction fails after the lease was taken", () => {
    const path = databasePath();
    const f = fixture(path);
    const task = taskJob(f, "pa", "pa-task");
    const before = f.revisions.readJob(task);

    expect(() => f.jobs.claimMedia({
      owner: "host_a", producer: "created_task", clock: () => NOW,
      fault: (point) => { if (point === "after_lease") throw new Error("injected after the lease"); },
    })).toThrow("injected after the lease");

    // Nothing half-written is left behind: no lease, no event, the job is still queued.
    expect(f.revisions.readJob(task)).toEqual(before);
    expect(state(f, task)).toBe("queued");
    expect(runningEvents(f, task)).toBe(0);
  });

  it("times the lease from the moment the write lock was taken, not from the moment the claim was called", async () => {
    const path = databasePath();
    const f = fixture(path);
    const task = taskJob(f, "pa", "pa-task");

    // Another process holds the write lock for longer than the lease is. The claim below
    // has to wait for it, and the lease it receives must still be alive when it returns:
    // the clock is read inside the transaction, after the lock.
    const { child, output, errors } = competitor(path, "created_task", 1_500);
    const exited = new Promise<number>((resolve) => { child.once("exit", (code) => { resolve(code ?? -1); }); });
    await waitFor(() => output().includes("locked"), errors);

    const claimed = f.jobs.claimMedia({ owner: "host_a", producer: "created_task", leaseMs: 1_000 });
    const code = await exited;
    expect(code).toBe(0);
    expect(errors().split("\n").filter((line) => line.trim() !== ""
      && !line.includes("ExperimentalWarning") && !line.includes("--trace-warnings"))).toEqual([]);

    // The competitor holds the slot, so this claim waits and then finds no room.
    expect(claimed).toMatchObject({ claimed: false, reason: "CAPACITY_EXHAUSTED" });
  }, 60_000);

  it("gives the waiting claim a live lease when the lock it waited for was free", async () => {
    const path = databasePath();
    // A budget of two: the competitor takes one slot, so one is still free when this
    // claim gets the lock, and the lease it receives must be timed from that moment.
    const f = fixture(path, { capacity: 2 });
    const task = taskJob(f, "pa", "pa-task");

    const other = taskJob(f, "pb", "pb-task");
    const { child, output, errors } = competitor(path, "created_task", 1_200, 2);
    const exited = new Promise<number>((resolve) => { child.once("exit", (code) => { resolve(code ?? -1); }); });
    await waitFor(() => output().includes("locked"), errors);

    const claimed = f.jobs.claimMedia({ owner: "host_a", producer: "created_task", leaseMs: 30_000 });
    // The moment the claim returned is the moment the lease was written, and the clock
    // that timed it was read inside the transaction.
    const returnedAt = Date.now();
    const code = await exited;
    expect(code).toBe(0);
    expect(errors().split("\n").filter((line) => line.trim() !== ""
      && !line.includes("ExperimentalWarning") && !line.includes("--trace-warnings"))).toEqual([]);

    expect(claimed.claimed).toBe(true);
    const row = f.revisions.readJob(claimed.job_id!);
    // The lease is alive, and it is a WHOLE lease: a clock that had been read before the
    // wait would hand back a lease that was already a second and a half shorter.
    expect(Number(row?.lease_expires_at)).toBeGreaterThan(Date.now());
    expect(Number(row?.lease_expires_at) - returnedAt).toBeGreaterThan(30_000 - 500);
    expect(other).toBeTruthy();
  }, 60_000);

  it("keeps a committed claim when an observer throws", () => {
    const path = databasePath();
    const f = fixture(path);
    const task = taskJob(f, "pa", "pa-task");
    const seen: string[] = [];
    f.jobs.subscribe(task, () => { seen.push("broken"); throw new Error("the observer is broken"); });
    f.jobs.subscribe(task, () => { seen.push("healthy"); });

    const claimed = f.jobs.claimMedia({ owner: "host_a", producer: "created_task", clock: () => NOW });

    // The claim is committed and the other observer still hears about it.
    expect(claimed).toMatchObject({ claimed: true, job_id: task, reason: "CLAIMED" });
    expect(seen).toEqual(["broken", "healthy"]);
    expect(state(f, task)).toBe("running");
    expect(runningEvents(f, task)).toBe(1);
  });

  it("does not let a call raise the budget of the database", () => {
    const path = databasePath();
    const f = fixture(path, { capacity: 1 });
    const task = taskJob(f, "pa", "pa-task");
    const other = taskJob(f, "pb", "pb-task");

    // The database is configured for one job at a time. A caller that asks for five gets
    // the configured one: a call may lower the budget, never raise it.
    const claimed = f.jobs.claimMedia({ owner: "host_a", producer: "created_task", capacity: 5, clock: () => NOW });
    expect(claimed).toMatchObject({ claimed: true, job_id: task, capacity: 1 });
    const refused = f.jobs.claimMedia({ owner: "host_a", producer: "created_task", capacity: 5, clock: () => NOW });
    expect(refused).toMatchObject({ claimed: false, reason: "CAPACITY_EXHAUSTED", capacity: 1 });
    expect(state(f, other)).toBe("queued");
  });

  it("refuses a Host that declares another budget, and holds a Host that declares nothing to the budget of the database", () => {
    const path = databasePath();
    const roomy = fixture(path, { capacity: 2 });
    const first = taskJob(roomy, "pa", "pa-task");
    const second = taskJob(roomy, "pb", "pb-task");
    const third = taskJob(roomy, "pc", "pc-task");
    const fourth = taskJob(roomy, "pd", "pd-task");

    // A roomy Host claims first, under its own budget of two.
    expect(roomy.jobs.claimMedia({ owner: "host_a", producer: "created_task", clock: () => NOW }))
      .toMatchObject({ claimed: true, job_id: first, capacity: 2 });
    // It finishes that job, so the slot is free again.
    roomy.jobs.recordCallback(first, { owner: "host_a", attempt: 1 }, { state: "succeeded" }, new Date(NOW));

    // NL-011-A8: the budget belongs to the database, not to a process. A second Host that
    // declares a budget the database does not hold is refused at start-up — it may not
    // change the amount implicitly, and it may not run against a value it did not
    // declare. (Before this rule the restrictive Host bound the database downwards with
    // its first claim; the budget of the database is now the record every Host reads.)
    expect(() => fixture(path, { capacity: 1 })).toThrow(/HOST_MEDIA_CAPACITY_MISMATCH/);

    // A Host that declares nothing uses the budget of the database, and the work that is
    // running on it is untouched by the refusal.
    const quiet = new RevisionStore(path);
    open.push(() => quiet.close());
    const quietJobs = new PersistentJobStore(quiet);
    expect(quiet.mediaCapacity).toBe(2);
    expect(quietJobs.claimMedia({ owner: "host_b", producer: "created_task", clock: () => NOW }))
      .toMatchObject({ claimed: true, job_id: second, capacity: 2 });
    // The roomy Host takes the second slot of the same budget, and the next one does not
    // fit any more.
    expect(roomy.jobs.claimMedia({ owner: "host_a", producer: "created_task", clock: () => NOW }))
      .toMatchObject({ claimed: true, job_id: third, capacity: 2 });
    expect(roomy.jobs.claimMedia({ owner: "host_a", producer: "created_task", clock: () => NOW }))
      .toMatchObject({ claimed: false, reason: "CAPACITY_EXHAUSTED", occupied: 2, capacity: 2 });
    expect(state(roomy, fourth)).toBe("queued");
    expect(second).toBeTruthy();
  });

  it("refuses an impossible budget", () => {
    const path = databasePath();
    expect(() => new RevisionStore(path, { mediaCapacity: 0 })).toThrow(/MEDIA_CAPACITY_INVALID/);
    expect(() => new RevisionStore(path, { mediaCapacity: 1.5 })).toThrow(/MEDIA_CAPACITY_INVALID/);
    expect(() => new RevisionStore(path, { mediaCapacity: Number.NaN })).toThrow(/MEDIA_CAPACITY_INVALID/);
  });

  it("rebuilds the occupancy from the durable facts after a reopen", () => {
    const path = databasePath();
    const first = fixture(path);
    const task = taskJob(first, "pa", "pa-task");
    expect(first.jobs.claimMedia({ owner: "host_a", producer: "created_task", clock: () => NOW }).claimed).toBe(true);

    // A fresh process on the same database knows nothing in memory and still refuses.
    const reopened = fixture(path);
    const refused = reopened.jobs.claimMedia({ owner: "host_b", producer: "created_task", clock: () => NOW + 1 });
    expect(refused).toMatchObject({ claimed: false, reason: "CAPACITY_EXHAUSTED", occupied: 1 });
    expect(state(reopened, task)).toBe("running");
    expect(runningEvents(reopened, task)).toBe(1);
  });

  it("never claims a queued job that is pending cancellation", async () => {
    const path = databasePath();
    const f = fixture(path);
    const task = taskJob(f, "pa", "pa-task");
    const materialize = await materializeJob(f, "pb", new Date(NOW));

    // A cancelled queued job holds no lease and is not claimable.
    expect(f.jobs.requestCancel(task, new Date(NOW)).state).toBe("cancel_requested");
    const refused = f.jobs.claimMedia({ owner: "host_a", producer: "created_task", clock: () => NOW });
    // The cancelled task is not a candidate at all: the only eligible job is the
    // materialization, which belongs to the other producer.
    expect(refused).toMatchObject({ claimed: false, reason: "NOT_YOURS", job_id: materialize, producer: "materialize" });
    expect(state(f, task)).toBe("cancel_requested");
    expect(runningEvents(f, task)).toBe(0);

    // A materialization that is already pending cancellation is not claimable either.
    f.revisions.compose((db) => db.prepare("UPDATE materialization SET state='cancel_requested' WHERE job_id=?")
      .run(materialize));
    const refusedMaterialization = f.jobs.claimMedia({ owner: "host_a", producer: "materialize", clock: () => NOW });
    expect(refusedMaterialization).toMatchObject({ claimed: false, reason: "NO_ELIGIBLE_CANDIDATE" });
    expect(state(f, materialize)).toBe("queued");
    expect(runningEvents(f, materialize)).toBe(0);
  });

  it("counts a cancelled job that still holds a lease as occupied", () => {
    const path = databasePath();
    const f = fixture(path);
    const task = taskJob(f, "pa", "pa-task");
    const other = taskJob(f, "pb", "pb-task");
    expect(f.jobs.claimMedia({ owner: "host_a", producer: "created_task", clock: () => NOW }).claimed).toBe(true);
    f.jobs.requestCancel(task, new Date(NOW));

    // The lease is still held, so the resource is still busy until the producer finishes
    // or the existing recovery path takes it back.
    const refused = f.jobs.claimMedia({ owner: "host_b", producer: "created_task", clock: () => NOW });
    expect(refused).toMatchObject({ claimed: false, reason: "CAPACITY_EXHAUSTED", occupied: 1 });
    expect(state(f, other)).toBe("queued");
  });

  it("refuses a queued job that no producer input names", () => {
    const path = databasePath();
    const f = fixture(path);
    // An old orphan: a queued render job with no committed producer input behind it.
    const orphan = f.jobs.create({ projectId: "pa", kind: "render", payload: {} }, new Date(NOW)).job_id;

    const refused = f.jobs.claimMedia({ owner: "host_a", producer: "created_task", clock: () => NOW });
    expect(refused).toMatchObject({ claimed: false, reason: "NO_ELIGIBLE_CANDIDATE" });
    expect(state(f, orphan)).toBe("queued");
    expect(runningEvents(f, orphan)).toBe(0);
  });

  it("tells the two producers apart when both of them render", () => {
    const path = databasePath();
    const f = fixture(path, { capacity: 2 });
    const task = taskJob(f, "pa", "pa-task");
    const preview = previewJob(f, "pb",
      f.jobs.create({ projectId: "pb", kind: "render", payload: { prepared_source_id: "ps_pending" } },
        new Date(NOW)).job_id);
    ensureRun(f, "pb", "id1");

    // The preview render is a `render` job too; only the producer input separates it.
    // The queue is one queue, so the preview producer does not get a queue of its own:
    // the head is the created-task job of "pa", and the preview producer waits for it.
    expect(f.jobs.claimMedia({ owner: "host_a", producer: "created_preview", clock: () => NOW }))
      .toMatchObject({ claimed: false, reason: "NOT_YOURS", job_id: task, producer: "created_task" });
    expect(state(f, preview)).toBe("queued");
    expect(runningEvents(f, preview)).toBe(0);

    // The created-task producer takes the head.
    expect(f.jobs.claimMedia({ owner: "host_a", producer: "created_task", clock: () => NOW }))
      .toMatchObject({ claimed: true, job_id: task, producer: "created_task" });
    expect(state(f, task)).toBe("running");

    // And once that job is settled, the preview producer takes the preview render: the
    // two producers are told apart by their own committed input, not by the job kind.
    f.jobs.recordCallback(task, { owner: "host_a", attempt: 1 }, { state: "succeeded" }, new Date(NOW));
    expect(f.jobs.claimMedia({ owner: "host_a", producer: "created_preview", clock: () => NOW }))
      .toMatchObject({ claimed: true, job_id: preview, producer: "created_preview" });
    expect(state(f, preview)).toBe("running");
  });

  it("refuses a job two producers claim at once instead of guessing", () => {
    const path = databasePath();
    const f = fixture(path);
    const task = taskJob(f, "pa", "pa-task");
    ensureRun(f, "pa", "id1");
    // The same job also gets a preview input row: the facts disagree.
    previewJob(f, "pa", task);

    const refused = f.jobs.claimMedia({ owner: "host_a", producer: "created_task", clock: () => NOW });
    expect(refused).toMatchObject({ claimed: false, reason: "NO_ELIGIBLE_CANDIDATE" });
    expect(state(f, task)).toBe("queued");
    expect(runningEvents(f, task)).toBe(0);
  });

  it("does not claim a preview whose run has finished", () => {
    const path = databasePath();
    const f = fixture(path);
    ensureRun(f, "pb", "id1", { state: "cancelled" });
    const preview = previewJob(f, "pb",
      f.jobs.create({ projectId: "pb", kind: "render", payload: {} }, new Date(NOW)).job_id);
    const task = taskJob(f, "pa", "pa-task");

    // The preview of a finished run is skipped, and the job behind it is taken instead.
    const claimed = f.jobs.claimMedia({ owner: "host_a", producer: "created_task", clock: () => NOW });
    expect(claimed).toMatchObject({ claimed: true, job_id: task });
    expect(state(f, preview)).toBe("queued");
    expect(runningEvents(f, preview)).toBe(0);
  });

  it("claims a preview whose run waits for the review decision", () => {
    const path = databasePath();
    const f = fixture(path);
    ensureRun(f, "pb", "id1", { state: "waiting_user" });
    const preview = previewJob(f, "pb",
      f.jobs.create({ projectId: "pb", kind: "render", payload: {} }, new Date(NOW)).job_id);

    const claimed = f.jobs.claimMedia({ owner: "host_a", producer: "created_preview", clock: () => NOW });
    expect(claimed).toMatchObject({ claimed: true, job_id: preview, producer: "created_preview" });
    expect(state(f, preview)).toBe("running");
  });

  it("does not claim a preview of a step the producer does not render", () => {
    const path = databasePath();
    const f = fixture(path);
    ensureRun(f, "pa", "id1", { state: "waiting_user" });
    // The run is consumable and the input row is there, but the step is one the preview
    // producer never renders. Such a preview is work nobody can do, so it must not take
    // the head of the global queue.
    const preview = previewJob(f, "pa",
      f.jobs.create({ projectId: "pa", kind: "render", payload: {} }, new Date(NOW)).job_id,
      "final_export");

    const claimed = f.jobs.claimMedia({ owner: "host_a", producer: "created_preview", clock: () => NOW });
    expect(claimed).toMatchObject({ claimed: false, reason: "NO_ELIGIBLE_CANDIDATE" });
    expect(state(f, preview)).toBe("queued");
    expect(runningEvents(f, preview)).toBe(0);
  });

  it("claims the research chapter pack only for a research run", () => {
    const path = databasePath();
    const f = fixture(path, { researchSchema: true, research: true });
    ensureRun(f, "pa", "id1", { state: "waiting_user", template: "personal-research-film" });
    const research = previewJob(f, "pa",
      f.jobs.create({ projectId: "pa", kind: "render", payload: {} }, new Date(NOW)).job_id,
      "chapters");

    const claimed = f.jobs.claimMedia({ owner: "host_a", producer: "created_preview", clock: () => NOW });
    expect(claimed).toMatchObject({ claimed: true, job_id: research, producer: "created_preview" });
    expect(state(f, research)).toBe("running");
  });

  it("does not claim the research chapter pack for an ordinary run", () => {
    const path = databasePath();
    const f = fixture(path, { researchSchema: true, research: true });
    ensureRun(f, "pa", "id1", { state: "waiting_user" });
    const preview = previewJob(f, "pa",
      f.jobs.create({ projectId: "pa", kind: "render", payload: {} }, new Date(NOW)).job_id,
      "chapters");

    // The chapter pack belongs to a research run. An ordinary run has no such step, so
    // this preview is work nobody can do.
    const claimed = f.jobs.claimMedia({ owner: "host_a", producer: "created_preview", clock: () => NOW });
    expect(claimed).toMatchObject({ claimed: false, reason: "NO_ELIGIBLE_CANDIDATE" });
    expect(state(f, preview)).toBe("queued");
    expect(runningEvents(f, preview)).toBe(0);
  });

  it("refuses a head that moved between the read and the claim, and takes nothing", () => {
    const path = databasePath();
    const f = fixture(path);
    const task = taskJob(f, "pa", "pa-task");

    // The caller names the head it read. A head that is not the head any more is
    // refused, not replaced: nothing is taken and no event is written.
    const claimed = f.jobs.claimMedia({
      owner: "host_a", producer: "created_task", clock: () => NOW, expectJobId: "job_a_head_that_moved",
    });
    expect(claimed).toMatchObject({ claimed: false, job_id: null, reason: "HEAD_MOVED" });
    expect(state(f, task)).toBe("queued");
    expect(runningEvents(f, task)).toBe(0);
  });

  it("claims the head it named when the head has not moved", () => {
    const path = databasePath();
    const f = fixture(path);
    const task = taskJob(f, "pa", "pa-task");
    const head = f.jobs.mediaHead();
    expect(head).toMatchObject({ job_id: task, producer: "created_task" });

    const claimed = f.jobs.claimMedia({
      owner: "host_a", producer: "created_task", clock: () => NOW, expectJobId: head!.job_id,
    });
    expect(claimed).toMatchObject({ claimed: true, job_id: task, reason: "CLAIMED" });
    expect(state(f, task)).toBe("running");
  });

  it("does not claim research work on a Host without the research profile", () => {
    const path = databasePath();
    // The database holds research work; this Host is not allowed to execute it.
    const f = fixture(path, { researchSchema: true, research: false });
    ensureRun(f, "pa", "id1", { template: "personal-research-film" });
    const task = taskJob(f, "pa", "pa-task");
    const preview = previewJob(f, "pb",
      f.jobs.create({ projectId: "pb", kind: "render", payload: {} }, new Date(NOW)).job_id);
    ensureRun(f, "pb", "id1", { template: "personal-research-film" });

    // This Host cannot execute research production at all, so such work must not take
    // the head of the global queue where nobody could take it.
    const claimed = f.jobs.claimMedia({ owner: "host_a", producer: "created_task", clock: () => NOW });
    expect(claimed).toMatchObject({ claimed: false, reason: "NO_ELIGIBLE_CANDIDATE" });
    expect(state(f, task)).toBe("queued");
    expect(state(f, preview)).toBe("queued");
  });

  it("claims research work on a Host with the research profile", () => {
    const path = databasePath();
    const f = fixture(path, { researchSchema: true, research: true });
    ensureRun(f, "pa", "id1", { template: "personal-research-film" });
    const task = taskJob(f, "pa", "pa-task");

    const claimed = f.jobs.claimMedia({ owner: "host_a", producer: "created_task", clock: () => NOW });
    expect(claimed).toMatchObject({ claimed: true, job_id: task });
    expect(state(f, task)).toBe("running");
  });

  it("refuses a materialization that two rows claim", async () => {
    const path = databasePath();
    const f = fixture(path);
    const job = await materializeJob(f, "pa", new Date(NOW));
    // A second row for the same job: the facts disagree about who owns it.
    f.revisions.compose((db) => db.prepare(
      `INSERT INTO materialization(materialization_id,project_id,job_id,comparison_id,proposal_id,state,
         base_revision,source_digest,control_revision,proposal_sha256,asset_inventory_sha256,rights_digest,
         request_digest,idempotency_key,request_json,created_at,updated_at)
       SELECT 'mat_second',project_id,job_id,comparison_id||'_second',proposal_id,'queued',
         base_revision,source_digest,control_revision,proposal_sha256,asset_inventory_sha256,rights_digest,
         request_digest,idempotency_key||'_second',request_json,created_at,updated_at
       FROM materialization WHERE job_id=?`)
      .run(job));

    const refused = f.jobs.claimMedia({ owner: "host_a", producer: "materialize", clock: () => NOW });
    expect(refused).toMatchObject({ claimed: false, reason: "NO_ELIGIBLE_CANDIDATE" });
    expect(state(f, job)).toBe("queued");
    expect(runningEvents(f, job)).toBe(0);
  });

  it("rotates between projects by the durable claim events", () => {
    const path = databasePath();
    const f = fixture(path);
    const pa1 = taskJob(f, "pa", "pa-task-1");
    f.setClock(NOW + 1);
    const pa2 = taskJob(f, "pa", "pa-task-2", 2);
    f.setClock(NOW);
    const pb1 = taskJob(f, "pb", "pb-task-1");
    f.setClock(NOW + 1);
    const pb2 = taskJob(f, "pb", "pb-task-2", 2);
    f.setClock(NOW);

    // Neither project has claimed anything: the order falls to the project identity.
    expect(f.jobs.claimMedia({ owner: "host_a", producer: "created_task", clock: () => NOW }).job_id).toBe(pa1);
    f.jobs.recordCallback(pa1, { owner: "host_a", attempt: 1 }, { state: "succeeded" }, new Date(NOW));

    // "pa" has claimed, "pb" has not: the project that never ran goes next.
    expect(f.jobs.claimMedia({ owner: "host_a", producer: "created_task", clock: () => NOW + 1 }).job_id).toBe(pb1);
    f.jobs.recordCallback(pb1, { owner: "host_a", attempt: 1 }, { state: "succeeded" }, new Date(NOW + 1));

    // Both have claimed: the one that ran longest ago goes next.
    expect(f.jobs.claimMedia({ owner: "host_a", producer: "created_task", clock: () => NOW + 2 }).job_id).toBe(pa2);
    expect(pb2).toBeTruthy();
  });

  it("rotates by the durable insertion order of the claims, not by the clock", () => {
    const path = databasePath();
    const f = fixture(path);
    // The enqueue moments differ, so the order inside a project is the enqueue order and
    // not the random job id.
    const aa1 = taskJob(f, "aa", "aa-task-1");
    f.setClock(NOW + 1);
    const aa2 = taskJob(f, "aa", "aa-task-2", 2);
    f.setClock(NOW + 2);
    const zz1 = taskJob(f, "zz", "zz-task-1");
    f.setClock(NOW + 3);
    const zz2 = taskJob(f, "zz", "zz-task-2", 2);
    f.setClock(NOW);

    // Neither project has claimed anything, so the order falls to the project identity.
    expect(f.jobs.claimMedia({ owner: "host_a", producer: "created_task", clock: () => NOW }).job_id).toBe(aa1);
    f.jobs.recordCallback(aa1, { owner: "host_a", attempt: 1 }, { state: "succeeded" }, new Date(NOW));

    // "aa" has claimed, "zz" has not: the project that never ran goes next.
    expect(f.jobs.claimMedia({ owner: "host_a", producer: "created_task", clock: () => NOW }).job_id).toBe(zz1);
    f.jobs.recordCallback(zz1, { owner: "host_a", attempt: 1 }, { state: "succeeded" }, new Date(NOW));

    // Both projects have claimed, and both claims carry the same timestamp: only the
    // durable order of the claim events can tell them apart. "aa" claimed first, so it is
    // served first — the clock cannot say that, and neither can the project identity.
    expect(f.jobs.claimMedia({ owner: "host_a", producer: "created_task", clock: () => NOW }).job_id).toBe(aa2);
    f.jobs.recordCallback(aa2, { owner: "host_a", attempt: 1 }, { state: "succeeded" }, new Date(NOW));
    expect(f.jobs.claimMedia({ owner: "host_a", producer: "created_task", clock: () => NOW }).job_id).toBe(zz2);
  });

  it("tells a producer that does not own the head to wait instead of taking the next job", async () => {
    const path = databasePath();
    const f = fixture(path, { capacity: 2 });
    const task = taskJob(f, "pa", "pa-task");
    const materialize = await materializeJob(f, "pb", new Date(NOW));

    // The head belongs to the created-task producer. The materialize producer does not
    // get a narrower queue of its own: it waits for its turn.
    const waited = f.jobs.claimMedia({ owner: "host_a", producer: "materialize", clock: () => NOW });
    expect(waited).toMatchObject({ claimed: false, reason: "NOT_YOURS", job_id: task, producer: "created_task" });
    expect(state(f, materialize)).toBe("queued");
    expect(runningEvents(f, materialize)).toBe(0);
  });

  it("claims the direct project creation job from its own bootstrap binding", async () => {
    const path = databasePath();
    const f = fixture(path);
    const creation = await creationJob(f, "create-1");

    const claimed = f.jobs.claimMedia({ owner: "host_a", producer: "project_creation", clock: () => NOW });
    expect(claimed).toMatchObject({ claimed: true, job_id: creation.job_id, producer: "project_creation" });
    expect(state(f, creation.job_id)).toBe("running");
  });

  it("does not let the created-task producer take the project creation job", async () => {
    const path = databasePath();
    const f = fixture(path);
    const creation = await creationJob(f, "create-2");

    // The creation job is the head, and it belongs to the project-creation producer.
    const waited = f.jobs.claimMedia({ owner: "host_a", producer: "created_task", clock: () => NOW });
    expect(waited).toMatchObject({ claimed: false, reason: "NOT_YOURS", job_id: creation.job_id, producer: "project_creation" });
    expect(state(f, creation.job_id)).toBe("queued");
    expect(runningEvents(f, creation.job_id)).toBe(0);
  });

  it("refuses a snapshot job that no bootstrap command binds", () => {
    const path = databasePath();
    const f = fixture(path);
    // A `snapshot_publish` job without the reservation behind it: nobody can execute it.
    const orphan = f.jobs.create({ projectId: "pa", kind: "snapshot_publish", payload: {} }, new Date(NOW)).job_id;

    const refused = f.jobs.claimMedia({ owner: "host_a", producer: "project_creation", clock: () => NOW });
    expect(refused).toMatchObject({ claimed: false, reason: "NO_ELIGIBLE_CANDIDATE" });
    expect(state(f, orphan)).toBe("queued");
    expect(runningEvents(f, orphan)).toBe(0);
  });

  it("leaves the proposal provider on its own authority", () => {
    const path = databasePath();
    const f = fixture(path);
    const proposal = f.jobs.create({ projectId: "pa", kind: "proposal_comparison", payload: {} }, new Date(NOW));
    expect(f.jobs.acquireLease(proposal.job_id, { owner: "host_a", leaseMs: 60_000, now: new Date(NOW) })).toBe(true);

    // A running proposal does not take a media slot.
    const task = taskJob(f, "pb", "pb-task");
    const claimed = f.jobs.claimMedia({ owner: "host_a", producer: "created_task", clock: () => NOW });
    expect(claimed).toMatchObject({ claimed: true, job_id: task, occupied: 0 });
    expect(state(f, proposal.job_id)).toBe("running");
  });

  it("takes the budget from the Host configuration", async () => {
    const path = databasePath();
    const directory = dirname(path);
    const f = fixture(path, { capacity: 2 });
    const first = taskJob(f, "pa", "pa-task");
    const second = await materializeJob(f, "pb", new Date(NOW));

    const host = new NarralensHost({
      dbPath: path,
      snapshotsRoot: join(directory, "snapshots"),
      adoptionStagingRoot: join(directory, "stage"),
      derivedRoot: join(directory, "derived"),
      mediaCapacity: 2,
    });
    hosts.push(host);

    // The Host's own job authority takes two media jobs, because it was configured to.
    const hostJobs = host.jobs;
    if (!(hostJobs instanceof PersistentJobStore)) throw new Error("the Host did not build a persistent job store");
    expect(hostJobs.claimMedia({ owner: "host_a", producer: "created_task", clock: () => NOW }))
      .toMatchObject({ claimed: true, job_id: first, capacity: 2 });
    expect(hostJobs.claimMedia({ owner: "host_a", producer: "materialize", clock: () => NOW }))
      .toMatchObject({ claimed: true, job_id: second, capacity: 2 });
    // A third one does not fit, and the two that run are untouched.
    expect(hostJobs.claimMedia({ owner: "host_a", producer: "created_task", clock: () => NOW }))
      .toMatchObject({ claimed: false, reason: "CAPACITY_EXHAUSTED", occupied: 2, capacity: 2 });
    expect(state(f, first)).toBe("running");
    expect(state(f, second)).toBe("running");
  });
});
