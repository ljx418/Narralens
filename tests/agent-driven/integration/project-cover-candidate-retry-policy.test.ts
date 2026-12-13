import {afterAll, beforeAll, describe, expect, it, vi} from 'vitest';
import {mkdir, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {nativeSourceFixture, type NativeSourceFixture} from './helpers/native-source-fixture.js';
import {CreatedTaskGate} from '../../../src/host/agent-driven/created-task-gate.js';
import {CreativeProjectAuthority} from '../../../src/host/agent-driven/creative-project-authority.js';
import {CreatedRenderSettlement} from '../../../src/host/agent-driven/created-render-settlement.js';
import {PersistentJobStore} from '../../../src/host/persistent-job-store.js';
import {CreatedCoverCandidateProcessor} from '../../../src/host/media/project-cover-candidate-producer.js';
import {CoverCandidateError} from '../../../src/host/media/cover-candidate-media.js';
import {canonicalDigest} from '../../../src/host/creative/digest.js';
import type {TaskReservation} from '../../../src/host/agent-driven/created-task-store.js';
import type {ExecutionBinding, ReviewPart, TaskPrepare} from '../../../src/contracts/agent-driven-types.js';

/**
 * NL-010 封面 lane：**失败结算的重试策略，由 errno 决定**。
 *
 * 这一份用例核的是**生产封面生产者自己的失败结算**：东西都是真的——真的生产者、真的
 * `CreatedTaskStore`、真的 SQLite、真的 Job 行与租约、真的 step attempt、真的 job event。
 *
 * **一条规则，两种结局**：
 *
 * - **这个 Host 没有空间了**（`ENOSPC` / `ENOMEM`）⇒ 普通的重试策略：Job 被**重新排队**
 *   （`retryRecoverable`），下一次领取会换一个新的 attempt。
 * - **这条路径用不了**（`ENOTDIR` / `EACCES` / 根本没有 errno）⇒ 下一次还会以同样的方式失败，
 *   所以 Job 被**结算成失败**（`finishFailed`），而且**不被重排队**：重试策略不该反复重排队
 *   一件不会变好的事。
 *
 * **两条边界**：
 *
 * - **attempt 边界**：最后一次机会（`attempt >= max_attempts`）时重排队被存储层拒绝，于是
 *   资源耗尽被**结算**成失败，而不是无限重排队。
 * - **lease 边界**：租约已经不在了（过期）时，两条结算路都拒绝，**什么都不结算**——那个 Job
 *   归回收器管。
 *
 * **两条注入说明（如实）**：
 *
 * - `ENOTDIR` 的**真实**版本在同 lane 的 `project-cover-candidate-binding.test.ts` 里：候选根
 *   真的被换成一个文件，文件系统真的这样回答。
 * - 本文件里构造的拒绝（`refusal(...)`）是**真的 `CoverCandidateError`**，errno 在它的
 *   `cause` 链上，形状与 Node 的真实错误一样；最后一例则走**整条真链**：媒体层真的去建自己的
 *   暂存目录，**文件系统边界**在那里回答 `ENOSPC`——本机没有挂一个满的 tmpfs 的权限，所以这个
 *   errno 是**在真的文件系统边界上注入的**（本 lane 既有做法，见
 *   `source-digest-resource-boundary.test.ts`）。边界之上的一切都是真的：媒体层自己的包装、
 *   生产者、TaskStore 与 SQLite。
 *
 * **顺序是承重墙**：共享门规定，同一步的下一次预留必须是**连号**的 attempt，而且前一个 attempt
 * 必须已经**失败或取消**（`pending`/`running`/`waiting_user` 都还占着这一步）。所以每个把步骤
 * 留在 `pending` 的例子（重排队、租约过期）之后都必须把这一步结算掉，下一例才预留得出来。
 */

/** The principal of the fixture's project: the owner of every row. */
const OWNER = 'owner';
/** The owner of the lease this file borrows by hand. */
const LEASE_OWNER = 'cover-retry-worker';
/** The lease of that hand-borrowed lease. */
const LEASE_MS = 60000;
/** The chapter-level parts of the recipe's own review packages. */
const CHAPTER_PARTS: readonly ReviewPart['kind'][] = [
  'preview', 'narration', 'subtitles', 'shot_summary', 'rights_quality',
];
/** The choices every review package of this fixture offers. */
const ALLOWED = ['accept', 'changes_requested', 'reject'] as const;

/**
 * THE FAULT AT THE REAL FILESYSTEM BOUNDARY.
 *
 * It is armed by exactly one case and disarmed again in the same case: `mkdir` on the
 * media layer's own staging directory answers with the errno the case asks for.
 */
const fault = vi.hoisted(() => ({ path: '', code: '', hits: 0 }));
vi.mock('node:fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    mkdir: async (path: Parameters<typeof actual.mkdir>[0], options?: Parameters<typeof actual.mkdir>[1]) => {
      if (fault.code && String(path).includes(fault.path)) {
        fault.hits += 1;
        throw Object.assign(Error('injected mkdir resource failure'), { code: fault.code });
      }
      return (actual.mkdir as (...args: unknown[]) => unknown)(path, options);
    },
  };
});

interface Harness {
  readonly native: NativeSourceFixture;
  readonly producer: CreatedCoverCandidateProcessor;
  readonly jobs: PersistentJobStore;
  readonly candidateRoot: string;
  readonly deliveryRoot: string;
  /** The cover execution of this run: the same run, the cover stage. */
  readonly binding: ExecutionBinding;
  /** The public request of that cover production. */
  readonly request: TaskPrepare;
}

describe('the cover candidate production: the errno decides the retry policy', () => {
  let harness: Harness;

  beforeAll(async () => {
    // NO `secondRun`: the fixture closes its own worker when it is not asked for a
    // second commit, so this file has NO worker at all — a requeued Job stays requeued
    // and nothing can take it behind the assertions' back.
    const native = await nativeSourceFixture({ distinctVideoFrames: true });
    const registry = native.draft.registry;
    if (!registry) throw new Error('The native fixture has no asset registry');
    const repository = native.draft.repository;
    const workflow = native.draft.workflow;
    const authority = new CreativeProjectAuthority(native.app.creation);
    const jobs = native.host.jobs;
    if (!(jobs instanceof PersistentJobStore)) throw new Error('Real persistent Host jobs required');
    const settlement = new CreatedRenderSettlement(native.host.revisions);
    const gate = new CreatedTaskGate(native.host.revisions, repository, authority, false, settlement);

    const candidateRoot = join(native.root, 'projects') + '-cover-candidates';
    await mkdir(candidateRoot, { recursive: true });
    const deliveryRoot = await mkdtemp(join(tmpdir(), 'cover-retry-deliveries-'));

    const producer = new CreatedCoverCandidateProcessor({
      tasks: native.draft.tasks,
      gate,
      repository,
      workflow,
      revisions: native.host.revisions,
      jobs,
      creation: native.app.creation,
      native: native.app.committedSnapshots,
      resolver: registry,
      private_candidate_root: candidateRoot,
      may_produce: true,
    });

    const binding: ExecutionBinding = {
      run_id: native.draft.run.run_id,
      plan_version: 1,
      step_id: 'cover',
      attempt: 1,
      input_digest: native.draft.closure,
      run_scope_digest: native.draft.run.scope_digest,
      authorization_id: native.draft.grant.authorization_id,
    };
    const request: TaskPrepare = {
      meta: { idempotency_key: 'cover-retry-policy', correlation_id: 'cover-retry-policy' },
      project_id: native.projectId,
      kind: 'assemble_draft',
      input_refs: [native.draft.script.ref, native.draft.storyboard.ref],
      snapshot_id: native.snapshotId,
      base_revision: native.revision,
      source_digest: native.sourceDigest,
      execution: binding,
      render_spec: null,
    };
    harness = { native, producer, jobs, candidateRoot, deliveryRoot, binding, request };
    // THE CHAPTERS BEFORE THE COVER. The cover stage's own prerequisite is the ACCEPTED
    // chapter pack, and that rule belongs to the shared guard: the chapter gates are
    // advanced with the REAL workflow service, the REAL attempts and the REAL decisions.
    await acceptChapters();
  }, 900000);

  afterAll(async () => {
    fault.code = '';
    await rm(harness?.deliveryRoot ?? '', { recursive: true, force: true });
    await rm(harness?.candidateRoot ?? '', { recursive: true, force: true });
    await harness?.native.close();
  });

  /**
   * THE CHAPTERS BEFORE THE COVER.
   *
   * The cover stage's own prerequisite is the ACCEPTED chapter pack, and that rule
   * belongs to the shared guard: the chapter gates are advanced with the REAL workflow
   * service, the REAL attempts and the REAL decisions.
   */
  async function acceptChapters(): Promise<void> {
    for (const [step, kind] of [['first_chapter', 'first_chapter'], ['chapters', 'chapter_pack']] as const) {
      await harness.native.draft.workflow.recordStepAttempt({
        project_id: harness.native.projectId,
        run_id: harness.native.draft.run.run_id,
        plan_version: 1,
        step_id: step,
        attempt: 1,
        grant_id: harness.native.draft.grant.authorization_id,
        input_digest: harness.native.draft.closure,
        state: 'succeeded',
        observed_at: new Date().toISOString(),
      }, harness.native.draft.owner);
      const pack = await harness.native.draft.workflow.publishReviewPackage({
        project_id: harness.native.projectId,
        run_id: harness.native.draft.run.run_id,
        package_id: `package-${step}`,
        kind,
        chapter_id: 'chapter-1',
        input_digest: harness.native.draft.closure,
        output_digest: '4'.repeat(64),
        quality_digest: '5'.repeat(64),
        parts: CHAPTER_PARTS.map((part, index) => ({
          kind: part,
          artifact_ref: { id: `fixture-${step}-${part}`, version: 1, sha256: canonicalDigest({ step, part, index }) },
          download_ref: null,
        })),
        source_shot_ids: ['s1'],
        selection_reason: 'the fixture chapters of this run',
        allowed_choices: [...ALLOWED],
        impact: null,
        reuse_of_package_id: null,
        step_id: step,
        attempt: 1,
      }, harness.native.draft.owner);
      await harness.native.draft.workflow.decideReview({
        meta: { idempotency_key: `accept-${step}`, correlation_id: `accept-${step}` },
        project_id: harness.native.projectId,
        run_id: harness.native.draft.run.run_id,
        package_id: pack.package_id,
        package_version: pack.version,
        plan_version: 1,
        input_digest: pack.input_digest,
        output_digest: pack.output_digest,
        quality_digest: pack.quality_digest,
        choice: 'accept',
        impact_id: null,
        plan_sha256: null,
      }, harness.native.draft.uiCaller);
    }
  }

  /**
   * THE REAL RESERVATION AND THE REAL LEASE.
   *
   * The reservation is the production one (a real Job row, a real task input row and a
   * real durable step attempt) and the lease is the real Job authority's. They happen
   * without an await in between, so nothing can take the Job in between.
   */
  function reserveAndLease(planAttempt: number, options: {
    readonly max_attempts?: number;
    readonly leaseMs?: number;
    readonly nowOffsetMs?: number;
  } = {}): TaskReservation {
    const request: TaskPrepare = {
      ...harness.request,
      meta: { idempotency_key: `cover-retry-${planAttempt}`, correlation_id: `cover-retry-${planAttempt}` },
      execution: { ...harness.binding, attempt: planAttempt },
    };
    const reserved = harness.native.draft.tasks.reserve(request, OWNER, {
      job_kind: 'snapshot_publish',
      max_attempts: options.max_attempts ?? 3,
    });
    const now = new Date(Date.now() + (options.nowOffsetMs ?? 0));
    expect(harness.jobs.acquireLease(reserved.task.job_id, {
      owner: LEASE_OWNER,
      leaseMs: options.leaseMs ?? LEASE_MS,
      now,
    })).toBe(true);
    return reserved.task;
  }

  /** The durable Job row, read back from the Host's own table. */
  function jobRow(job_id: string): {
    state: string; attempt: number; max_attempts: number; lease_owner: string | null;
    lease_expires_at: number | null; terminal_reason: string; provider_receipt_json: string | null;
  } {
    return harness.native.host.revisions.compose((db) => db.prepare(
      'SELECT state, attempt, max_attempts, lease_owner, lease_expires_at, terminal_reason, provider_receipt_json FROM job WHERE job_id=?',
    ).get(job_id) as {
      state: string; attempt: number; max_attempts: number; lease_owner: string | null;
      lease_expires_at: number | null; terminal_reason: string; provider_receipt_json: string | null;
    });
  }

  /** The durable attempt of the cover step, read back from the Host's own rows. */
  function stepAttempt(attempt: number): { state: string; attempt: number } | undefined {
    return harness.native.host.revisions.compose((db) => db.prepare(
      'SELECT state, attempt FROM cp_a0_step_attempt WHERE project_id=? AND run_id=? AND step_id=? AND attempt=?',
    ).get(harness.native.projectId, harness.binding.run_id, 'cover', attempt) as
      { state: string; attempt: number } | undefined);
  }

  /** The durable events of one Job, in order. */
  function jobEvents(job_id: string): { type: string; payload_json: string }[] {
    return harness.native.host.revisions.compose((db) => db.prepare(
      'SELECT type, payload_json FROM job_event WHERE job_id=? ORDER BY seq',
    ).all(job_id) as { type: string; payload_json: string }[]);
  }

  /**
   * THE REQUEUE EVENTS OF ONE JOB.
   *
   * The reservation itself writes a `queued` event ('Created task reserved'), so the
   * requeue is told apart by the message the retry policy writes, not by the type.
   */
  function requeueEvents(job_id: string): { type: string; payload_json: string }[] {
    return jobEvents(job_id).filter((event) => event.type === 'queued'
      && String(event.payload_json).includes('requeued'));
  }

  /**
   * A REAL REFUSAL, WITH THE ERRNO UNDER IT.
   *
   * The refusal is the media layer's own class and the errno is under it in the cause
   * chain, exactly where the real filesystem error sits when the media layer really
   * fails.
   */
  function refusal(code?: string): CoverCandidateError {
    const cause = code === undefined
      ? new Error('the refusal carries no errno at all')
      : Object.assign(new Error(`the real ${code} of the private candidate directory`), { code });
    return new CoverCandidateError('COVER_OUTPUT_UNAVAILABLE', 'The private cover directory could not be used.', { cause });
  }

  /** The refusal inside a failure's cause chain, if the chain carries one. */
  function refusalIn(error: unknown): CoverCandidateError | undefined {
    let current: unknown = error;
    for (let depth = 0; depth < 8 && current !== undefined && current !== null; depth += 1) {
      if (current instanceof CoverCandidateError) return current;
      current = (current as { cause?: unknown }).cause;
    }
    return undefined;
  }

  /**
   * THE REQUEUED ATTEMPT IS CLAIMED AGAIN AND THEN SETTLED.
   *
   * A requeue leaves the step attempt `pending` on purpose: the same attempt is going
   * to run again. The shared guard refuses a NEW attempt while one is pending, so this
   * helper does what the worker would do — claim the requeued Job again (the Job's own
   * attempt counter moves on) — and then settles it with a failure that will not get
   * better, so the step is free for the next reservation.
   */
  async function claimAndSettleTheRequeuedAttempt(task: TaskReservation): Promise<void> {
    expect(harness.jobs.acquireLease(task.job_id, {
      owner: LEASE_OWNER, leaseMs: LEASE_MS, now: new Date(),
    })).toBe(true);
    await harness.producer.failed(task, { owner: LEASE_OWNER, attempt: 2 }, refusal('ENOTDIR'));
  }

  it('a host that ran out of room requeues the production instead of failing it', async () => {
    const task = reserveAndLease(1);
    const error = refusal('ENOSPC');
    // THE TYPING SURVIVES: the refusal that reaches the producer is the refusal itself,
    // so the errno under it can be asked of it.
    expect(error).toBeInstanceOf(CoverCandidateError);

    await harness.producer.failed(task, { owner: LEASE_OWNER, attempt: 1 }, error);

    // THE ORDINARY RETRY POLICY TOOK IT BACK: the Job is queued again, with no lease.
    const job = jobRow(task.job_id);
    expect(job.state).toBe('queued');
    expect(job.lease_owner).toBeNull();
    expect(job.lease_expires_at).toBeNull();
    // THE ATTEMPT DID NOT MOVE: the lease was released, not consumed, so the next claim
    // is the next attempt of the same Job.
    expect(job.attempt).toBe(1);
    // NOTHING FAILED: no terminal reason and no failure receipt.
    expect(job.terminal_reason).toBe('');
    expect(job.provider_receipt_json).toBeNull();
    // THE ATTEMPT IS PENDING, NOT FAILED.
    expect(stepAttempt(1)?.state).toBe('pending');
    // AND THE EVENT SAYS SO.
    const queued = requeueEvents(task.job_id);
    expect(queued).toHaveLength(1);
    expect(String(queued[0]!.payload_json)).toContain('requeued');

    // THE REQUEUED ATTEMPT IS CLAIMED AGAIN, AND THE CLAIM MOVES THE ATTEMPT ON.
    await claimAndSettleTheRequeuedAttempt(task);
    const claimed = jobRow(task.job_id);
    expect(claimed.attempt).toBe(2);
    expect(claimed.state).toBe('failed');
    expect(claimed.terminal_reason).toBe('CAPABILITY_UNAVAILABLE');
  });

  it('a path that cannot be used settles the production as failed and is not requeued', async () => {
    const task = reserveAndLease(2);
    await harness.producer.failed(task, { owner: LEASE_OWNER, attempt: 1 }, refusal('ENOTDIR'));

    // THE PERSISTENT FAILURE IS SETTLED, NOT REQUEUED.
    const job = jobRow(task.job_id);
    expect(job.state).toBe('failed');
    expect(job.lease_owner).toBeNull();
    // THE CODE IS A PUBLIC CODE: the cover vocabulary's own name is not a wire code,
    // and a path this Host cannot use is a capability this Host does not have.
    expect(job.terminal_reason).toBe('CAPABILITY_UNAVAILABLE');
    expect(JSON.parse(String(job.provider_receipt_json)).code).toBe('CAPABILITY_UNAVAILABLE');
    // THE ATTEMPT IS FAILED.
    expect(stepAttempt(2)?.state).toBe('failed');
    // AND IT WAS NEVER QUEUED AGAIN.
    expect(requeueEvents(task.job_id)).toHaveLength(0);
  });

  it('a refusal that carries no errno at all is settled as a capability, not as a retry', async () => {
    const task = reserveAndLease(3);
    await harness.producer.failed(task, { owner: LEASE_OWNER, attempt: 1 }, refusal());

    const job = jobRow(task.job_id);
    expect(job.state).toBe('failed');
    expect(job.terminal_reason).toBe('CAPABILITY_UNAVAILABLE');
    expect(JSON.parse(String(job.provider_receipt_json)).code).toBe('CAPABILITY_UNAVAILABLE');
    expect(stepAttempt(3)?.state).toBe('failed');
    expect(requeueEvents(task.job_id)).toHaveLength(0);
  });

  it('the last attempt of an exhausted host is settled, not queued again', async () => {
    // THE ATTEMPT BOUNDARY: the Job has one attempt and it is being used right now, so
    // the store refuses the requeue. The exhaustion is then SETTLED, and it is settled
    // with the resource exhaustion code — not with the code of a path failure.
    const task = reserveAndLease(4, { max_attempts: 1 });
    await harness.producer.failed(task, { owner: LEASE_OWNER, attempt: 1 }, refusal('ENOMEM'));

    const job = jobRow(task.job_id);
    expect(job.attempt).toBe(1);
    expect(job.max_attempts).toBe(1);
    expect(job.state).toBe('failed');
    expect(job.terminal_reason).toBe('HOST_RESOURCE_EXHAUSTED');
    expect(JSON.parse(String(job.provider_receipt_json)).code).toBe('HOST_RESOURCE_EXHAUSTED');
    expect(stepAttempt(4)?.state).toBe('failed');
    // IT WAS NEVER QUEUED AGAIN: the retry policy does not loop on an exhausted host.
    expect(requeueEvents(task.job_id)).toHaveLength(0);
  });

  it('the private directory that cannot be created because the host ran out of room requeues the production', async () => {
    // THE REAL CHAIN: the media layer really tries to create its private staging
    // directory, and the filesystem boundary answers with ENOSPC. Everything above that
    // boundary is real: the media layer's own refusal, the producer, the store and the
    // database.
    const task = reserveAndLease(5);
    fault.path = '.staging';
    fault.code = 'ENOSPC';
    fault.hits = 0;
    let failure: unknown;
    try {
      await harness.producer.execute(task, { owner: LEASE_OWNER, attempt: 1 }, new AbortController().signal);
    } catch (error) {
      failure = error;
    } finally {
      fault.code = '';
    }
    // THE MEDIA LAYER'S OWN REFUSAL, WITH THE ERRNO UNDER IT.
    expect(fault.hits).toBeGreaterThan(0);
    expect(failure).toBeTruthy();
    const refusal = refusalIn(failure);
    expect(refusal?.code).toBe('COVER_OUTPUT_UNAVAILABLE');
    expect((refusal?.cause as { code?: string } | undefined)?.code).toBe('ENOSPC');

    await harness.producer.failed(task, { owner: LEASE_OWNER, attempt: 1 }, failure);

    // AND THE EXHAUSTED HOST IS REQUEUED, NOT FAILED.
    const job = jobRow(task.job_id);
    expect(job.state).toBe('queued');
    expect(job.lease_owner).toBeNull();
    expect(job.terminal_reason).toBe('');
    expect(job.provider_receipt_json).toBeNull();
    expect(stepAttempt(5)?.state).toBe('pending');
    expect(requeueEvents(task.job_id)).toHaveLength(1);

    // AND THE REQUEUED ATTEMPT IS CLAIMED AGAIN AND SETTLED, so the step is free again.
    await claimAndSettleTheRequeuedAttempt(task);
    expect(jobRow(task.job_id).state).toBe('failed');
  });

  it('a failure that arrives after the lease is gone settles nothing', async () => {
    // THE LEASE BOUNDARY: the lease expired before the failure arrived, so neither the
    // requeue nor the failed settlement may touch this Job — the reaper owns it.
    const task = reserveAndLease(6, { leaseMs: 1000, nowOffsetMs: -5000 });
    const expired = jobRow(task.job_id);
    expect(expired.state).toBe('running');
    expect(expired.lease_expires_at).not.toBeNull();
    expect(Number(expired.lease_expires_at)).toBeLessThan(Date.now());

    await harness.producer.failed(task, { owner: LEASE_OWNER, attempt: 1 }, refusal('ENOSPC'));

    // NOTHING WAS SETTLED: the Job still runs on the lease it had, with no terminal
    // reason and no receipt, and the attempt was not moved by this failure.
    const job = jobRow(task.job_id);
    expect(job.state).toBe('running');
    expect(job.terminal_reason).toBe('');
    expect(job.provider_receipt_json).toBeNull();
    expect(stepAttempt(6)?.state).toBe('pending');
    expect(requeueEvents(task.job_id)).toHaveLength(0);
    expect(jobEvents(task.job_id).filter((event) => event.type === 'failed')).toHaveLength(0);
  });
});
