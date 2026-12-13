/**
 * NL-009 R2: the render executors come back once the settlement of every attempt THIS
 * Host instance could not settle is proven on the ORIGINAL job database - and an old
 * record this instance never wrote never takes the whole Host down.
 *
 * Two separate questions are asserted here, and they are deliberately not the same:
 *
 *  - the GLOBAL answer (`CreatedRenderProcessor.ready()`, which feeds
 *    `PersonalCapabilities.executorsReady`) covers only the attempts this instance saw
 *    end with an unknown settlement. It is not a whole-database switch: an interrupted
 *    render of another project, or of an earlier generation, is not this Host's
 *    capability state and must not make every project degraded forever;
 *  - the SCOPED answer stays where it always was: the admission transaction of the same
 *    project/run/step refuses a new render while that step's previous renderer is
 *    unproven, an exact replay is still a historical receipt, and another project is
 *    not touched at all.
 *
 * Everything here is real: the real Host database of the fixture, the real settlement
 * authority, the real reservation gate, the real processor and REAL Linux helper
 * processes whose kernel identity is read and recorded. No renderer is started.
 */
import { expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { createdProjectFixture } from './helpers/created-project-fixture.js';
import { CreatedRenderSettlement } from '../../../src/host/agent-driven/created-render-settlement.js';
import { CREATED_TASK_DDL, CreatedTaskStore, type TaskLease, type TaskReservation, type TaskTransactionDb } from '../../../src/host/agent-driven/created-task-store.js';
import { CreatedTaskGate } from '../../../src/host/agent-driven/created-task-gate.js';
import { CreatedRenderProcessor } from '../../../src/host/agent-driven/created-render-processor.js';
import { ProductSqliteRepository } from '../../../src/host/agent-driven/product-sqlite-repository.js';
import { CreativeProjectAuthority } from '../../../src/host/agent-driven/creative-project-authority.js';
import { observeCacheProcessIdentity } from '../../../src/adapters/openfilm/cache-process-supervisor.js';
import { ProductError } from '../../../src/host/creative/trusted-context.js';
import { computeRenderConfigDigest } from '../../../src/host/render/render-profile.js';
import { RENDER_PIN } from '../../../src/host/render/upstream-pin.js';
import type { RenderSpec, TaskPrepare } from '../../../src/contracts/agent-driven-types.js';

const LEASE: TaskLease = { owner: 'worker-1', attempt: 1 };
const RUN_ID = 'run-capability';
const STEP_ID = 'delivery';
const OTHER_PROJECT_ID = 'project-not-involved';
const GENERATION = 1;

interface Fixture {
  readonly db: DatabaseSync;
  readonly rows: TaskTransactionDb;
  readonly settlement: CreatedRenderSettlement;
  readonly store: CreatedTaskStore;
  readonly gate: CreatedTaskGate;
  readonly request: TaskPrepare;
  readonly scope: { readonly project_id: string; readonly run_id: string; readonly step_id: string };
  readonly otherScope: { readonly project_id: string; readonly run_id: string; readonly step_id: string };
  readonly projectId: string;
  readonly root: string;
  readonly processor: (overrides?: Record<string, unknown>) => CreatedRenderProcessor;
  readonly close: () => Promise<void>;
}

/** A real detached helper: it is a session and group leader, exactly like a renderer. */
function helper(lifetimeMs: number): ChildProcess {
  return spawn(process.execPath, ['-e', `setTimeout(()=>{},${lifetimeMs})`], { detached: true, stdio: 'ignore' });
}

async function fixture(): Promise<Fixture> {
  const f = await createdProjectFixture();
  try {
    const db = f.host.revisions.compose((connection) => connection);
    if (!db.prepare("SELECT name FROM sqlite_master WHERE name='created_task_input'").get()) {
      f.host.revisions.atomic(() => db.exec(CREATED_TASK_DDL));
    }
    const settlement = new CreatedRenderSettlement(f.host.revisions);
    const repo = new ProductSqliteRepository(f.host.revisions);
    const authority = new CreativeProjectAuthority(f.app.creation);
    const gate = new CreatedTaskGate(f.host.revisions, repo, authority, false, settlement);
    const store = new CreatedTaskStore(f.host.revisions, {
      assertAllowed: (rows, context) => gate.assertAllowed(rows, context),
      bindStep: () => undefined,
      assertPrepared: () => { throw new Error('no prepared proof in this fixture'); },
    });
    const spec: RenderSpec = {
      engine_id: 'openfilm', engine_version: RENDER_PIN.upstream_sha, config_digest: '0'.repeat(64),
      width: 320, height: 180, fps_numerator: 30, fps_denominator: 1, container: 'mp4', video_codec: 'h264', audio_codec: 'aac',
    };
    spec.config_digest = computeRenderConfigDigest({ render_spec: spec, upstream_sha: RENDER_PIN.upstream_sha, worker_sha256: RENDER_PIN.worker_sha256 });
    const request: TaskPrepare = {
      meta: { idempotency_key: 'capability-render', correlation_id: 'capability-render' },
      project_id: f.projectId, kind: 'render_snapshot', input_refs: [], snapshot_id: f.commit.snapshot_id,
      base_revision: f.commit.revision, source_digest: f.commit.source_digest, render_spec: spec,
      execution: {
        run_id: RUN_ID, plan_version: 1, step_id: STEP_ID, attempt: 1,
        input_digest: 'd'.repeat(64), run_scope_digest: 'e'.repeat(64), authorization_id: 'grant-capability',
      },
    };
    const rows = {
      within: <T>(work: () => T): T => work(),
      prepare: (sql: string) => db.prepare(sql),
    } as unknown as TaskTransactionDb;
    const processor = (overrides: Record<string, unknown> = {}) => new CreatedRenderProcessor({
      host: f.host,
      tasks: {}, gate: {}, repository: {}, workflow: {}, authority: {}, snapshots: {},
      upstreamRoot: join(f.root, 'upstream'), packageRoot: join(f.root, 'packages'),
      width: 320, height: 180,
      settlement,
      hostGeneration: () => GENERATION,
      reconcilePollMs: 0,
      ...overrides,
    } as unknown as ConstructorParameters<typeof CreatedRenderProcessor>[0]);
    return {
      db, rows, settlement, store, gate, request, projectId: f.projectId, root: f.root, processor,
      scope: { project_id: f.projectId, run_id: RUN_ID, step_id: STEP_ID },
      otherScope: { project_id: OTHER_PROJECT_ID, run_id: RUN_ID, step_id: STEP_ID },
      close: () => f.close(),
    };
  } catch (error) {
    await f.close();
    throw error;
  }
}

/** A render job that is running under the fixture lease, exactly as a live attempt is. */
function runningRenderJob(f: Fixture, jobId: string, stepId = STEP_ID, executionAttempt = LEASE.attempt): void {
  const now = new Date().toISOString();
  f.db.prepare(`INSERT INTO job(job_id,project_id,kind,payload_digest,state,lease_owner,lease_expires_at,attempt,max_attempts,cost_status,created_at,updated_at,terminal_reason)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(jobId, f.projectId, 'render', 'a'.repeat(64), 'running', LEASE.owner, Date.now() + 60_000, LEASE.attempt, 3, 'unknown', now, now, '');
  f.db.prepare(`INSERT INTO created_task_input(job_id,project_id,principal_id,run_id,plan_version,step_id,execution_attempt,request_digest,request_json,stage_token,accepted_json,job_kind,max_attempts,created_at)
    VALUES(?,?,?,?,1,?,?,?,?,?,?,?,?,?)`)
    .run(jobId, f.projectId, 'owner', RUN_ID, stepId, executionAttempt, 'b'.repeat(64), '{}', `token-${jobId}`, '{}', 'render', 3, now);
}

/** What the lease reaper leaves behind: the job is parked and never requeued. */
function parkInterrupted(f: Fixture, jobId: string, reason = 'RENDER_INTERRUPTED_RECONCILIATION_REQUIRED'): void {
  f.db.prepare("UPDATE job SET state='attention',lease_owner=NULL,lease_expires_at=NULL,terminal_reason=? WHERE job_id=?").run(reason, jobId);
}

function bindProcess(f: Fixture, jobId: string, child: ChildProcess, generation = GENERATION): void {
  const observed = observeCacheProcessIdentity(child.pid ?? -1);
  expect(observed.presence).toBe('known');
  f.settlement.recordIntent(f.rows, { job_id: jobId, lease: LEASE, host_generation: generation });
  f.settlement.recordProcess(jobId, LEASE, generation, observed.identity!);
}

const reservation = (jobId: string): TaskReservation => ({ job_id: jobId } as unknown as TaskReservation);
/** The store's own answer when the job is already parked: it declines without a write. */
const decliningTasks = { markRenderAttention: () => undefined };
const codeOf = (error: unknown): string | undefined => (error instanceof ProductError ? error.code : (error as { code?: string } | null)?.code);

it('lifts the block in the same generation once the exact attempt is proven', async () => {
  const f = await fixture();
  const child = helper(600_000);
  try {
    const processor = f.processor({ tasks: decliningTasks });
    // Nothing is unknown yet: the executors are offered.
    expect(processor.ready()).toBe(true);

    runningRenderJob(f, 'job-a');
    bindProcess(f, 'job-a', child);
    parkInterrupted(f, 'job-a');
    // This instance witnessed the unknown settlement of that attempt.
    expect(() => processor.parkUnsettled(reservation('job-a'), LEASE)).toThrow(ProductError);

    // The first read after the interruption is the reproduction of the reported gap:
    // the executors are refused while the settlement of that attempt is unknown.
    expect(processor.ready()).toBe(false);

    // The managed termination of the same generation writes the proof of that attempt.
    const outcomes = await processor.reconcileRenderProcesses({ terminate: true });
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]).toMatchObject({ job_id: 'job-a', attempt: 1, settled: true, terminated: true });

    // The next read is available again, in the same Host generation.
    expect(processor.ready()).toBe(true);
  } finally {
    child.kill('SIGKILL');
    await f.close();
  }
}, 120_000);

it('keeps blocking while a second attempt of this instance is still unproven', async () => {
  const f = await fixture();
  const first = helper(600_000);
  const second = helper(600_000);
  try {
    const processor = f.processor({ tasks: decliningTasks });
    runningRenderJob(f, 'job-a');
    bindProcess(f, 'job-a', first);
    parkInterrupted(f, 'job-a');
    runningRenderJob(f, 'job-b', 'delivery-alt');
    bindProcess(f, 'job-b', second);
    parkInterrupted(f, 'job-b');
    expect(() => processor.parkUnsettled(reservation('job-a'), LEASE)).toThrow(ProductError);
    expect(() => processor.parkUnsettled(reservation('job-b'), LEASE)).toThrow(ProductError);
    expect(processor.ready()).toBe(false);

    // The read-only pass refuses both live renderers; nothing is signalled.
    const refused = await processor.reconcileRenderProcesses();
    expect(refused.map((o) => o.settled)).toEqual([false, false]);
    expect(observeCacheProcessIdentity(first.pid ?? -1).presence).toBe('known');
    expect(processor.ready()).toBe(false);

    // One proof of one attempt never clears the other attempt of this instance.
    const settled = await f.settlement.reconcile({ issued_generation: GENERATION, terminate: true, job_id: 'job-a' });
    expect(settled).toEqual([expect.objectContaining({ job_id: 'job-a', settled: true })]);
    expect(processor.ready()).toBe(false);
    // ...and the scoped admission of that other step is refused for the same reason.
    expect(() => f.settlement.assertClear(f.rows, { project_id: f.projectId, run_id: RUN_ID, step_id: 'delivery-alt' })).toThrow();

    await f.settlement.reconcile({ issued_generation: GENERATION, terminate: true, job_id: 'job-b' });
    expect(processor.ready()).toBe(true);
  } finally {
    first.kill('SIGKILL');
    second.kill('SIGKILL');
    await f.close();
  }
}, 120_000);

it('keeps the block when the durable park throws or silently declines', async () => {
  const f = await fixture();
  const child = helper(600_000);
  try {
    // The park throws: the attempt never reaches the settlement authority.
    const throwing = f.processor({ tasks: { markRenderAttention: () => { throw new ProductError('REVISION_CONFLICT', 'park refused'); } } });
    expect(() => throwing.parkUnsettled(reservation('job-park-throws'), LEASE)).toThrow('park refused');
    expect(f.settlement.pending()).toEqual([]);
    expect(throwing.ready()).toBe(false);

    // The park declines without throwing, exactly as the store does when the lease is
    // already gone: the authority cannot see the attempt, so this Host must stay blocked.
    const declining = f.processor({ tasks: decliningTasks });
    expect(() => declining.parkUnsettled(reservation('job-park-declines'), LEASE)).toThrow(ProductError);
    expect(f.settlement.pending()).toEqual([]);
    expect(declining.ready()).toBe(false);

    // A proof of a DIFFERENT attempt never lifts either local block.
    runningRenderJob(f, 'job-other');
    bindProcess(f, 'job-other', child);
    parkInterrupted(f, 'job-other');
    await f.settlement.reconcile({ issued_generation: GENERATION, terminate: true, job_id: 'job-other' });
    expect(f.settlement.pending()).toEqual([]);
    expect(throwing.ready()).toBe(false);
    expect(declining.ready()).toBe(false);

    // Closing while an attempt this instance recorded is unproven is still refused.
    expect(() => throwing.close()).toThrow(ProductError);
  } finally {
    child.kill('SIGKILL');
    await f.close();
  }
}, 120_000);

it('serves the whole Host on an old database while the related run/step stays refused', async () => {
  const f = await fixture();
  const child = helper(600_000);
  try {
    // A record this instance never wrote: an unbound legacy attempt of an earlier
    // generation, and a bound one whose renderer is still alive.
    runningRenderJob(f, 'job-legacy', STEP_ID, 1);
    parkInterrupted(f, 'job-legacy', 'RENDER_PROCESS_RECONCILIATION_REQUIRED');
    runningRenderJob(f, 'job-old', STEP_ID, 2);
    bindProcess(f, 'job-old', child);
    parkInterrupted(f, 'job-old');
    expect(f.settlement.pending()).toEqual([{ job_id: 'job-legacy', attempt: 1 }, { job_id: 'job-old', attempt: 1 }]);

    // A restarted Host - or any Host that never witnessed these - stays fully available.
    const restarted = f.processor();
    expect(restarted.ready()).toBe(true);
    expect(() => restarted.close()).not.toThrow();

    // The scoped answer is unchanged: the same project/run/step is stably refused on
    // the real reservation path, and no job is created.
    const before = Number(f.db.prepare('SELECT count(*) AS n FROM job').get()?.n);
    let code: string | undefined;
    try { f.store.reserve(f.request, 'owner', { job_kind: 'render', max_attempts: 3 }); } catch (error) { code = codeOf(error); }
    expect(code).toBe('RUN_GATE_BLOCKED');
    expect(Number(f.db.prepare('SELECT count(*) AS n FROM job').get()?.n)).toBe(before);
    // Repeatedly: the refusal does not depend on who asks or on how often.
    expect(() => f.settlement.assertClear(f.rows, f.scope)).toThrow();
    expect(f.settlement.unsettledStep(f.projectId, RUN_ID)).toBe(STEP_ID);

    // An exact replay is still a historical receipt and is never gated by this.
    expect(() => f.gate.assertAllowed(f.rows, {
      request: f.request, principal_id: 'owner', now: new Date(), phase: 'replay', job_id: 'job-old',
    })).not.toThrow();

    // Another project is not touched at all.
    expect(f.settlement.unsettledStep(OTHER_PROJECT_ID, RUN_ID)).toBeNull();
    expect(() => f.settlement.assertClear(f.rows, f.otherScope)).not.toThrow();
  } finally {
    child.kill('SIGKILL');
    await f.close();
  }
}, 120_000);

it('refuses the executors when the settlement authority cannot be read', async () => {
  const f = await fixture();
  try {
    const broken = f.processor({
      tasks: decliningTasks,
      settlement: { healthy: () => { throw new Error('the settlement database is gone'); }, isSettled: () => false },
    });
    expect(broken.ready()).toBe(false);
    // The same refusal once this instance recorded an attempt of its own.
    expect(() => broken.parkUnsettled(reservation('job-broken'), LEASE)).toThrow(ProductError);
    expect(broken.ready()).toBe(false);
    expect(() => broken.close()).toThrow(ProductError);
  } finally {
    await f.close();
  }
}, 120_000);
