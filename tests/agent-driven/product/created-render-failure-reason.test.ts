/**
 * NL-009: a render that the real SnapshotRenderService already classified must settle
 * under that structured reason, not under the generic public code.
 *
 * The gap this closes: `execute` reported the structured `failure.code` only as the
 * CAPABILITY_UNAVAILABLE *message*, and `failed()` persisted the public code, so the
 * system panel could never show what actually failed.
 *
 * The fixture is deliberately small and temporary. It drives the real processor and the
 * real SnapshotRenderService up to the point where the service itself returns a
 * structured failure: the job is genuinely running under a valid lease, and the durable
 * facts the execution guard requires are absent, so the guard fails closed and the
 * service answers `ATTEMPT_NOT_CLAIMED`. Nothing here touches a running runtime, a
 * browser or an account configuration, and no renderer is started.
 */
import { expect, it } from 'vitest';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CreatedRenderProcessor } from '../../../src/host/agent-driven/created-render-processor.js';
import type { TaskLease, TaskReservation } from '../../../src/host/agent-driven/created-task-store.js';
import { ProductError } from '../../../src/host/creative/trusted-context.js';

/** The format the task store itself accepts before it persists a failure code. */
const SAFE_CODE = /^[A-Z][A-Z0-9_]{0,63}$/;

const lease: TaskLease = { owner: 'worker-1', attempt: 1 };
const task = {
  job_id: 'job-1', principal_id: 'agent-1', request_digest: 'a'.repeat(64),
  request: {
    project_id: 'project-1', kind: 'render_snapshot', snapshot_id: 'snapshot-1', source_digest: 'b'.repeat(64),
    render_spec: { engine_id: 'openfilm', engine_version: 'pinned', config_digest: 'c'.repeat(64), width: 1280, height: 720,
      fps_numerator: 30, fps_denominator: 1, container: 'mp4', video_codec: 'h264', audio_codec: 'aac' },
    execution: { run_id: 'run-1', plan_version: 1, step_id: 'delivery', attempt: 1, input_digest: 'd'.repeat(64),
      run_scope_digest: 'e'.repeat(64), authorization_id: 'grant-1' },
  },
} as unknown as TaskReservation;

/** A processor over temporary stubs. Every durable fact the guard needs is absent. */
function fixture() {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'nl009-render-failure-'));
  const settled: string[] = [];
  let attention = 0;
  const options = {
    host: { revisions: {
      databasePath: ':memory:',
      activeCommit: () => ({ transaction_id: 'commit-1' }),
      // The job really is running under this lease, so the failure below is a render
      // failure and not a superseded or cancelled attempt.
      readJob: () => ({ state: 'running', lease_owner: lease.owner, attempt: lease.attempt, lease_expires_at: Date.now() + 60_000 }),
      compose: () => undefined,
    } },
    tasks: {
      withRunningTask: (_job: string, _lease: TaskLease, work: (rows: unknown, current: TaskReservation, now: Date) => unknown) => {
        work({}, task, new Date());
        return { transaction_id: 'commit-1' };
      },
      markRenderAttention: () => { attention += 1; return true; },
      finishFailed: (_job: string, _lease: TaskLease, code: string, _settle: unknown) => { settled.push(code); return true; },
    },
    gate: { assertWorker: () => undefined },
    repository: {
      // `get` answers null, so the guard's own run lookup refuses: fail closed.
      transaction: async (work: (tx: unknown) => unknown) => work({ get: () => null, list: () => [] }),
      joinTaskTransaction: (_rows: unknown, work: (tx: unknown) => unknown) => work({}),
    },
    workflow: { recordStepAttemptInTransaction: () => undefined, recordTechnicalDeliveryInScope: () => undefined },
    authority: { assertOwner: () => undefined },
    snapshots: { readerForTransaction: () => ({ readSnapshot: async () => { throw new Error('not reached'); } }) },
    upstreamRoot: join(root, 'upstream'),
    packageRoot: join(root, 'packages'),
    width: 1280, height: 720,
    // The settlement authority of the original job database. This fixture never spawns a
    // renderer, so the handshake only has to be recorded; no process is bound and no
    // settlement pass runs.
    settlement: {
      recordIntent: () => undefined,
      recordProcess: () => undefined,
      reconcile: async () => [],
      unsettledStep: () => null,
      pending: () => [],
    },
    reconcilePollMs: 0,
  };
  const processor = new CreatedRenderProcessor(options as unknown as ConstructorParameters<typeof CreatedRenderProcessor>[0]);
  return { processor, settled, attention: () => attention, close: () => rmSync(root, { recursive: true, force: true }) };
}

it('settles a classified render failure under its structured reason, and keeps the public error', async () => {
  const f = fixture();
  try {
    const error = await f.processor.execute(task, lease, new AbortController().signal).then(() => null, (thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(ProductError);
    // The public error semantics are unchanged: callers still see CAPABILITY_UNAVAILABLE.
    expect((error as ProductError).code).toBe('CAPABILITY_UNAVAILABLE');

    await f.processor.failed(task, lease, error);
    // The structured reason the service produced is what gets persisted.
    expect(f.settled).toEqual(['ATTEMPT_NOT_CLAIMED']);
    expect(f.settled[0]).toMatch(SAFE_CODE);
    // An unsettled render still goes to attention, never to a failure code.
    expect(f.attention()).toBe(0);
  } finally {
    f.close();
  }
});

it('persists the public code for every other failure and never reads a message', async () => {
  const f = fixture();
  try {
    // A code-looking token inside a message must not become the persisted reason.
    await f.processor.failed(task, lease, new Error('MEDIA_EMPTY RENDER_CANCELLED'));
    await f.processor.failed(task, lease, new ProductError('RUN_PLAN_STALE', 'Render attempt changed'));
    expect(f.settled).toEqual(['INTERNAL_ERROR', 'RUN_PLAN_STALE']);
  } finally {
    f.close();
  }
});
