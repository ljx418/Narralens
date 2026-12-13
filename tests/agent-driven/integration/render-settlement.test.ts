/**
 * NL-009 R2: a new render of a step whose previous renderer was never proven settled is
 * refused, and the refusal is lifted only by a proof that is bound to the exact attempt.
 *
 * Everything here is real: the real Host database of the fixture, the real settlement
 * authority, the real reservation gate and REAL Linux processes whose kernel identity is
 * read and recorded. No renderer, browser or encoder is started - the bound processes are
 * trivial helpers.
 *
 * The interrupted job itself is produced the way production produces it: a job that is
 * running under a lease, whose process identity is bound while that lease is live, and
 * which is then parked by the lease reaper's own outcome (state `attention` with a
 * reconciliation terminal reason).
 */
import { expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import type { DatabaseSync } from 'node:sqlite';
import { createdProjectFixture } from './helpers/created-project-fixture.js';
import { CreatedRenderSettlement } from '../../../src/host/agent-driven/created-render-settlement.js';
import { CREATED_TASK_DDL, CreatedTaskStore, type TaskLease, type TaskTransactionDb } from '../../../src/host/agent-driven/created-task-store.js';
import { CreatedTaskGate } from '../../../src/host/agent-driven/created-task-gate.js';
import { ProductSqliteRepository } from '../../../src/host/agent-driven/product-sqlite-repository.js';
import { CreativeProjectAuthority } from '../../../src/host/agent-driven/creative-project-authority.js';
import { observeCacheProcessIdentity } from '../../../src/adapters/openfilm/cache-process-supervisor.js';
import { ProductError } from '../../../src/host/creative/trusted-context.js';
import { computeRenderConfigDigest } from '../../../src/host/render/render-profile.js';
import { RENDER_PIN } from '../../../src/host/render/upstream-pin.js';
import type { RenderSpec, TaskPrepare } from '../../../src/contracts/agent-driven-types.js';

const LEASE: TaskLease = { owner: 'worker-1', attempt: 1 };
const RUN_ID = 'run-settlement';
const STEP_ID = 'delivery';

interface Fixture {
  readonly db: DatabaseSync;
  readonly rows: TaskTransactionDb;
  readonly settlement: CreatedRenderSettlement;
  readonly store: CreatedTaskStore;
  readonly gate: CreatedTaskGate;
  readonly request: TaskPrepare;
  readonly scope: { project_id: string; run_id: string; step_id: string };
  readonly jobCount: () => number;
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
      meta: { idempotency_key: 'settlement-render', correlation_id: 'settlement-render' },
      project_id: f.projectId, kind: 'render_snapshot', input_refs: [], snapshot_id: f.commit.snapshot_id,
      base_revision: f.commit.revision, source_digest: f.commit.source_digest, render_spec: spec,
      execution: {
        run_id: RUN_ID, plan_version: 1, step_id: STEP_ID, attempt: 1,
        input_digest: 'd'.repeat(64), run_scope_digest: 'e'.repeat(64), authorization_id: 'grant-settlement',
      },
    };
    const rows = {
      within: <T>(work: () => T): T => work(),
      prepare: (sql: string) => db.prepare(sql),
    } as unknown as TaskTransactionDb;
    return {
      db, rows, settlement, store, gate, request,
      scope: { project_id: f.projectId, run_id: RUN_ID, step_id: STEP_ID },
      jobCount: () => Number(db.prepare('SELECT count(*) AS n FROM job').get()?.n),
      close: () => f.close(),
    };
  } catch (error) {
    await f.close();
    throw error;
  }
}

/** A render job that is running under the fixture lease, exactly as a live attempt is. */
function runningRenderJob(f: Fixture, jobId: string): void {
  const now = new Date().toISOString();
  f.db.prepare(`INSERT INTO job(job_id,project_id,kind,payload_digest,state,lease_owner,lease_expires_at,attempt,max_attempts,cost_status,created_at,updated_at,terminal_reason)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(jobId, f.scope.project_id, 'render', 'a'.repeat(64), 'running', LEASE.owner, Date.now() + 60_000, LEASE.attempt, 3, 'unknown', now, now, '');
  f.db.prepare(`INSERT INTO created_task_input(job_id,project_id,principal_id,run_id,plan_version,step_id,execution_attempt,request_digest,request_json,stage_token,accepted_json,job_kind,max_attempts,created_at)
    VALUES(?,?,?,?,1,?,?,?,?,?,?,?,?,?)`)
    .run(jobId, f.scope.project_id, 'owner', f.scope.run_id, f.scope.step_id, LEASE.attempt, 'b'.repeat(64), '{}', `token-${jobId}`, '{}', 'render', 3, now);
}

/** What the lease reaper leaves behind: the job is parked and never requeued. */
function parkInterrupted(f: Fixture, jobId: string, reason = 'RENDER_INTERRUPTED_RECONCILIATION_REQUIRED'): void {
  f.db.prepare("UPDATE job SET state='attention',lease_owner=NULL,lease_expires_at=NULL,terminal_reason=? WHERE job_id=?").run(reason, jobId);
}

function bindProcess(f: Fixture, jobId: string, child: ChildProcess, generation = 1): void {
  const observed = observeCacheProcessIdentity(child.pid ?? -1);
  expect(observed.presence).toBe('known');
  f.settlement.recordIntent(f.rows, { job_id: jobId, lease: LEASE, host_generation: generation });
  f.settlement.recordProcess(jobId, LEASE, generation, observed.identity!);
}

function codeOf(error: unknown): string | undefined {
  return error instanceof ProductError ? error.code : (error as { code?: string } | null)?.code;
}

it('refuses a new render of a step whose previous renderer is still running, on the real reservation path', async () => {
  const f = await fixture();
  const child = helper(60_000);
  try {
    runningRenderJob(f, 'job-live');
    bindProcess(f, 'job-live', child);
    parkInterrupted(f, 'job-live');
    expect(f.settlement.pending()).toEqual([{ job_id: 'job-live', attempt: 1 }]);
    expect(f.settlement.unsettledStep(f.scope.project_id, f.scope.run_id)).toBe(STEP_ID);

    const before = f.jobCount();
    let code: string | undefined;
    try { f.store.reserve(f.request, 'owner', { job_kind: 'render', max_attempts: 3 }); } catch (error) { code = codeOf(error); }
    expect(code).toBe('RUN_GATE_BLOCKED');
    expect(f.jobCount()).toBe(before);

    // An exact idempotency replay is a historical receipt and is never gated by this.
    expect(() => f.gate.assertAllowed(f.rows, {
      request: f.request, principal_id: 'owner', now: new Date(), phase: 'replay', job_id: 'job-live',
    })).not.toThrow();
  } finally {
    child.kill('SIGKILL');
    await f.close();
  }
}, 120_000);

it('refuses while the bound process is alive, and proves the settlement once it really ended', async () => {
  const f = await fixture();
  const child = helper(60_000);
  try {
    runningRenderJob(f, 'job-live');
    bindProcess(f, 'job-live', child);
    parkInterrupted(f, 'job-live');

    // The default pass only reads: a process that is still running is refused, never signalled.
    const refused = await f.settlement.reconcile({ issued_generation: 2 });
    expect(refused).toEqual([{ job_id: 'job-live', attempt: 1, settled: false, reason: 'RENDER_SETTLEMENT_PROCESS_STILL_RUNNING' }]);
    expect(observeCacheProcessIdentity(child.pid ?? -1).presence).toBe('known');
    expect(() => f.settlement.assertClear(f.rows, f.scope)).toThrow();

    // The explicit managed termination signals a group whose identity it re-read.
    const settled = await f.settlement.reconcile({ issued_generation: 2, terminate: true });
    expect(settled).toHaveLength(1);
    expect(settled[0]).toMatchObject({ job_id: 'job-live', attempt: 1, settled: true, terminated: true });
    expect(typeof (settled[0] as { proof_digest: string }).proof_digest).toBe('string');

    expect(f.settlement.pending()).toEqual([]);
    expect(f.settlement.unsettledStep(f.scope.project_id, f.scope.run_id)).toBeNull();
    expect(() => f.settlement.assertClear(f.rows, f.scope)).not.toThrow();

    // The reservation is no longer refused by the settlement gate.
    let code: string | undefined;
    try { f.store.reserve(f.request, 'owner', { job_kind: 'render', max_attempts: 3 }); } catch (error) { code = codeOf(error); }
    expect(code).not.toBe('RUN_GATE_BLOCKED');
  } finally {
    child.kill('SIGKILL');
    await f.close();
  }
}, 120_000);

it('proves a renderer that ended on its own, without any signal', async () => {
  const f = await fixture();
  const child = helper(150);
  try {
    runningRenderJob(f, 'job-exited');
    bindProcess(f, 'job-exited', child);
    parkInterrupted(f, 'job-exited');
    await new Promise<void>((done) => child.on('exit', () => done()));
    // `gone` is an identity of null; that is a natural exit, not an unobservable kernel.
    const outcomes = await f.settlement.reconcile({ issued_generation: 2 });
    expect(outcomes).toHaveLength(1);
    expect(outcomes[0]).toMatchObject({ job_id: 'job-exited', settled: true, terminated: false });
    expect(() => f.settlement.assertClear(f.rows, f.scope)).not.toThrow();
  } finally {
    child.kill('SIGKILL');
    await f.close();
  }
}, 120_000);

it('still refuses an attempt whose proof is not bound to its own generation', async () => {
  const f = await fixture();
  const child = helper(150);
  try {
    runningRenderJob(f, 'job-foreign');
    bindProcess(f, 'job-foreign', child);
    parkInterrupted(f, 'job-foreign');
    await new Promise<void>((done) => child.on('exit', () => done()));
    const binding = f.db.prepare('SELECT * FROM created_render_settlement_process WHERE job_id=?').get('job-foreign') as Record<string, unknown>;
    // A proof that claims another binding generation than the one the identity was
    // recorded in. It is never repaired and never accepted.
    f.db.prepare(`INSERT INTO created_render_settlement_proof(job_id,lease_attempt,pid,lease_owner,pgid,sid,start_ticks,binding_generation,issued_generation,settled_at,proof_digest)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`)
      .run('job-foreign', 1, Number(binding.pid), String(binding.lease_owner), Number(binding.pgid), Number(binding.sid), Number(binding.start_ticks),
        Number(binding.host_generation) + 1, 2, new Date().toISOString(), 'f'.repeat(64));

    let code: string | undefined;
    try { f.settlement.assertClear(f.rows, f.scope); } catch (error) { code = codeOf(error); }
    expect(code).toBe('RUN_GATE_BLOCKED');
    const outcomes = await f.settlement.reconcile({ issued_generation: 2 });
    expect(outcomes[0]).toMatchObject({ settled: false, reason: 'RENDER_SETTLEMENT_PROOF_CONFLICT' });
  } finally {
    child.kill('SIGKILL');
    await f.close();
  }
}, 120_000);

it('never blocks an ordinary failed render that is not a reconciliation', async () => {
  const f = await fixture();
  try {
    runningRenderJob(f, 'job-failed');
    f.db.prepare("UPDATE job SET state='failed',lease_owner=NULL,lease_expires_at=NULL,terminal_reason='RENDER_FAILED' WHERE job_id=?").run('job-failed');
    expect(f.settlement.pending()).toEqual([]);
    expect(f.settlement.unsettledStep(f.scope.project_id, f.scope.run_id)).toBeNull();
    expect(() => f.settlement.assertClear(f.rows, f.scope)).not.toThrow();
  } finally {
    await f.close();
  }
}, 120_000);

it('refuses an interrupted attempt this Host never bound', async () => {
  const f = await fixture();
  try {
    runningRenderJob(f, 'job-legacy');
    parkInterrupted(f, 'job-legacy', 'RENDER_PROCESS_RECONCILIATION_REQUIRED');
    const outcomes = await f.settlement.reconcile({ issued_generation: 2 });
    expect(outcomes).toEqual([{ job_id: 'job-legacy', attempt: 1, settled: false, reason: 'RENDER_SETTLEMENT_UNBOUND' }]);
    let code: string | undefined;
    try { f.settlement.assertClear(f.rows, f.scope); } catch (error) { code = codeOf(error); }
    expect(code).toBe('RUN_GATE_BLOCKED');
  } finally {
    await f.close();
  }
}, 120_000);
