import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {SQLInputValue} from 'node:sqlite';
import {nativeSourceFixture, type NativeSourceFixture} from './helpers/native-source-fixture.js';
import {vendorRoot} from './helpers/created-project-fixture.js';
import {CreatedTaskApplication, type CreatedTaskApplicationProcessor} from '../../../src/host/agent-driven/created-task-application.js';
import {CreatedTaskGate} from '../../../src/host/agent-driven/created-task-gate.js';
import {CreatedDraftTaskProcessor} from '../../../src/host/agent-driven/created-draft-processor.js';
import {CreatedRenderProcessor} from '../../../src/host/agent-driven/created-render-processor.js';
import {CreatedRenderSettlement} from '../../../src/host/agent-driven/created-render-settlement.js';
import {CreativeProjectAuthority} from '../../../src/host/agent-driven/creative-project-authority.js';
import {PreparedDraftVerifier} from '../../../src/host/agent-driven/prepared-draft-verifier.js';
import {createdMediaProcessor} from '../../../src/host/agent-driven/created-media-processor.js';
import {PersistentJobStore} from '../../../src/host/persistent-job-store.js';
import {CreatedCoverCandidateProcessor} from '../../../src/host/media/project-cover-candidate-producer.js';
import {ProductError, type TrustedCallerContext} from '../../../src/host/creative/trusted-context.js';
import {canonicalDigest} from '../../../src/host/creative/digest.js';
import type {TaskReservation} from '../../../src/host/agent-driven/created-task-store.js';
import type {ExecutionBinding, ReviewPart, TaskPrepare} from '../../../src/contracts/agent-driven-types.js';

/**
 * NL-010 封面 lane：**冻结的任务与被采用的源之间的两处漂移，以及结算前的新墙钟复核**。
 *
 * 这一份用例核的是**生产接线自己的三道门**，东西都是真的：真的 Host、真的原生装配、
 * 真的采用事实、真的候选帧、真的预留（真的 Job 行、真的 `created_task_input` 行、真的
 * step attempt）、真的租约、真的 Run 与真的 live grant、真的生产 `CreatedTaskGate`、
 * 真的生产 `CreatedTaskApplication` 与生产封面生产者。
 *
 * **三道门，三种漂移**：
 *
 * - **第一处漂移（预留之后、抽帧之前）**：任务冻结的 revision / source digest /
 *   snapshot 必须就是被采用的那个源。任务里没有 snapshot 时，共享门是放行的（它允许
 *   `snapshot_id` 为空），所以这一处只有生产自己能把话说死：**在抽出第一帧之前**拒。
 * - **第二处漂移（抽帧之后、落库之前）**：被采用的源在媒体阶段真的动了一次（真的第二
 *   次提交），于是最后一笔写事务里读到的采用已经不是任务冻结的那一个 → 拒，而且这一笔
 *   事务里**一个字节都不许留下**。
 * - **结算前的新墙钟**：这一笔写事务开始时租约还有效，事务本身花掉了时间，结算时租约
 *   已经过期 → 用**此刻**的钟再问一次租约 → 拒 → **发布、attempt 与 Job 一起回滚**。
 *
 * 覆盖分层：Host（生产 `CreatedTaskApplication` 与生产 worker）——Gateway 的公开入口
 * 由同 lane 的 `project-cover-gateway-e2e.test.ts` 覆盖；工作台（浏览器）本票不覆盖。
 */

/** The principal of the fixture's project: the owner of every row. */
const OWNER = 'owner';
/** The owner of the lease this file borrows by hand. */
const LEASE_OWNER = 'cover-binding-worker';
/** The lease of that hand-borrowed lease. */
const LEASE_MS = 60000;
/** How far the PRODUCER'S OWN clock is moved past that lease's expiry. */
const LEASE_PAST_MS = 61000;
/** The chapter-level parts of the recipe's own review packages. */
const CHAPTER_PARTS: readonly ReviewPart['kind'][] = [
  'preview', 'narration', 'subtitles', 'shot_summary', 'rights_quality',
];
/** The choices every review package of this fixture offers. */
const ALLOWED = ['accept', 'changes_requested', 'reject'] as const;

interface Harness {
  readonly native: NativeSourceFixture;
  readonly application: CreatedTaskApplication;
  readonly processor: CreatedTaskApplicationProcessor;
  readonly candidateRoot: string;
  readonly deliveryRoot: string;
  /** The cover execution of this run: the same run, the cover stage. */
  readonly binding: ExecutionBinding;
  /** The public request of that cover production. */
  readonly request: TaskPrepare;
}

describe('the cover candidate production: the frozen task, the adopted source and the lease', () => {
  let harness: Harness;
  /** The producer's clock: the offset applies to every call, the jump applies from the
   * SECOND call on — the first call is the start of the write transaction, the second
   * is the settlement. */
  let clockOffsetMs = 0;
  let clockJumpAfterFirstMs = 0;
  let clockCalls = 0;
  /** The seam that lets a case move the committed adoption while the media runs. */
  let mediaHook: (() => Promise<void>) | undefined;

  beforeAll(async () => {
    const native = await nativeSourceFixture({distinctVideoFrames: true, secondRun: true});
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
    await mkdir(candidateRoot, {recursive: true});
    const deliveryRoot = await mkdtemp(join(tmpdir(), 'cover-binding-deliveries-'));

    /**
     * THE REGISTRY SEAM.
     *
     * It wraps the REAL registry and it changes nothing: the real resolution still
     * happens, with the real owner check, the real trust check and the real re-hash of
     * the registered bytes. It only lets a case let the COMMITTED ADOPTION move while
     * the media phase is running — with a real second commit, produced by the real
     * publisher, not by a hand-written row.
     */
    const hookedResolver = {
      resolve: async (project_id: string, asset_id: string, caller: TrustedCallerContext) => {
        const resolved = await registry.resolve(project_id, asset_id, caller);
        const hook = mediaHook;
        mediaHook = undefined;
        if (hook) await hook();
        return resolved;
      },
    };

    let processor: CreatedTaskApplicationProcessor | undefined;
    const application = new CreatedTaskApplication({
      revisions: native.host.revisions,
      repository,
      workflow,
      authority,
      jobs,
      worker: {capacity: 1, pollMs: 10, leaseMs: 30000},
      createProcessor: (store) => {
        const verifier = new PreparedDraftVerifier(vendorRoot, {
          stageDomainRoot: native.draft.taskRoot,
          blobPath: (asset) => registry.blobPathForFact(asset),
        });
        const draft = new CreatedDraftTaskProcessor(
          native.host, store, gate, repository, workflow, authority, registry, verifier,
          {
            root: native.draft.taskRoot,
            vendorRoot,
            protectedRoots: [join(native.root, 'projects'), join(native.root, 'snapshots')],
            width: 320,
            height: 180,
          },
        );
        const render = new CreatedRenderProcessor({
          host: native.host,
          tasks: store,
          gate,
          repository,
          workflow,
          authority,
          snapshots: native.app.committedSnapshots,
          settlement,
          upstreamRoot: vendorRoot,
          packageRoot: deliveryRoot,
          width: 320,
          height: 180,
          hostGeneration: () => 1,
        });
        const cover = new CreatedCoverCandidateProcessor({
          tasks: store,
          gate,
          repository,
          workflow,
          revisions: native.host.revisions,
          jobs,
          creation: native.app.creation,
          native: native.app.committedSnapshots,
          resolver: hookedResolver,
          private_candidate_root: candidateRoot,
          may_produce: true,
          now: () => {
            clockCalls += 1;
            return new Date(Date.now() + clockOffsetMs + (clockCalls > 1 ? clockJumpAfterFirstMs : 0));
          },
        });
        processor = createdMediaProcessor(draft, render, cover);
        return processor;
      },
    });
    if (!processor) throw new Error('The production processor was not composed');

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
      meta: {idempotency_key: 'cover-binding-production', correlation_id: 'cover-binding-production'},
      project_id: native.projectId,
      kind: 'assemble_draft',
      input_refs: [native.draft.script.ref, native.draft.storyboard.ref],
      snapshot_id: native.snapshotId,
      base_revision: native.revision,
      source_digest: native.sourceDigest,
      execution: binding,
      render_spec: null,
    };
    harness = {native, application, processor, candidateRoot, deliveryRoot, binding, request};
    // THE CHAPTERS BEFORE THE COVER. The cover stage's own prerequisite is the ACCEPTED
    // chapter pack, and that rule belongs to the shared guard: the chapter gates are
    // advanced with the REAL workflow service, the REAL attempts and the REAL decisions.
    // It is done ONCE for this file: a chapter attempt is a frozen binding and it may
    // not be recorded twice.
    await acceptChapters();
  }, 900000);

  afterAll(async () => {
    await harness?.application.close();
    await rm(harness?.deliveryRoot ?? '', {recursive: true, force: true});
    await rm(harness?.candidateRoot ?? '', {recursive: true, force: true});
    await harness?.native.close();
  });

  /**
   * The row counts this file watches.
   *
   * The REVIEW rows are scoped to the run under test, and the scope is the point:
   * the case that moves the adoption does it with a REAL second commit of the SAME
   * project, and that commit legitimately publishes its OWN run's review row. A
   * project-scoped count would therefore charge the producer for a write it did not
   * make. The run-scoped count is about the thing that is actually being claimed —
   * that the PRODUCER's own transaction left nothing behind in the run it worked on —
   * and the second run's row is asserted separately, so the external write is
   * accounted for rather than ignored.
   */
  function counts(): Record<string, number> {
    const projectId = harness.native.projectId;
    const runId = harness.binding.run_id;
    const tables: readonly (readonly [string, string, readonly SQLInputValue[]])[] = [
      ['job', 'SELECT COUNT(*) AS n FROM job WHERE project_id=?', [projectId]],
      ['created_task_input', 'SELECT COUNT(*) AS n FROM created_task_input WHERE project_id=?', [projectId]],
      ['step_attempt', 'SELECT COUNT(*) AS n FROM cp_a0_step_attempt WHERE project_id=?', [projectId]],
      ['cover_artifacts', "SELECT COUNT(*) AS n FROM cp_a0_artifact_version WHERE project_id=? AND kind='cover'", [projectId]],
      ['review_requests', 'SELECT COUNT(*) AS n FROM cp_a0_review_request WHERE project_id=? AND run_id=?', [projectId, runId]],
      ['cover_packages', "SELECT COUNT(*) AS n FROM cp_a0_review_request WHERE project_id=? AND run_id=? AND review_id LIKE 'cover_pkg_%'", [projectId, runId]],
    ];
    return harness.native.host.revisions.compose((db) => Object.fromEntries(
      tables.map(([name, sql, args]) => [name, Number(db.prepare(sql).get(...args)?.n ?? 0)]),
    ));
  }

  /** The review ids of ONE run of this project. */
  function reviewIdsOf(runId: string): string[] {
    return harness.native.host.revisions.compose((db) => db.prepare(
      'SELECT review_id FROM cp_a0_review_request WHERE project_id=? AND run_id=? ORDER BY review_id',
    ).all(harness.native.projectId, runId).map((row) => String((row as {review_id: string}).review_id)));
  }

  /** The durable attempt of the cover step, read back from the Host's own rows. */
  function coverAttempt(): {state: string; job_id: string | null; attempt: number} | undefined {
    return harness.native.host.revisions.compose((db) => db.prepare(
      'SELECT state, job_id, attempt FROM cp_a0_step_attempt WHERE project_id=? AND run_id=? AND step_id=? ORDER BY attempt DESC LIMIT 1',
    ).get(harness.native.projectId, harness.binding.run_id, 'cover') as {state: string; job_id: string | null; attempt: number} | undefined);
  }

  /** The cover gate of the run, read back from the run's own checkpoint. */
  function coverGate(): {kind: string; state: string; review_package_id: string | null} | undefined {
    return harness.native.host.revisions.compose((db) => {
      const run = db.prepare('SELECT checkpoint_json FROM cp_a0_run WHERE project_id=? AND run_id=?')
        .get(harness.native.projectId, harness.binding.run_id) as {checkpoint_json?: string} | undefined;
      if (!run?.checkpoint_json) return undefined;
      const checkpoint = JSON.parse(String(run.checkpoint_json)) as {gates?: {kind: string; state: string; review_package_id: string | null}[]};
      return checkpoint.gates?.find((gate) => gate.kind === 'cover');
    });
  }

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
          artifact_ref: {id: `fixture-${step}-${part}`, version: 1, sha256: canonicalDigest({step, part, index})},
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
        meta: {idempotency_key: `accept-${step}`, correlation_id: `accept-${step}`},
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
   * without an await in between, so the fixture's own worker cannot take the Job in
   * between: the case is about the producer, not about a race.
   */
  function reserveAndLease(request: TaskPrepare): {job_id: string; task: TaskReservation} {
    const reserved = harness.application.tasks.reserve(request, OWNER, {job_kind: 'snapshot_publish', max_attempts: 3});
    const jobs = harness.native.host.jobs as PersistentJobStore;
    expect(jobs.acquireLease(reserved.task.job_id, {owner: LEASE_OWNER, leaseMs: LEASE_MS, now: new Date()})).toBe(true);
    return {job_id: reserved.task.job_id, task: reserved.task};
  }

  /**
   * THE WORKER'S OWN FAILURE SETTLEMENT.
   *
   * A refused production is not a finished attempt: the worker settles the attempt as
   * `failed` and the Job with it, in one transaction of the store. This file does the
   * same thing with the store's own API, so that the NEXT case can reserve the NEXT
   * attempt of the same step (the gate refuses a step that a live attempt still owns).
   */
  function settleFailure(task: TaskReservation, code: string): void {
    const applied = harness.application.tasks.finishFailed(
      task.job_id, {owner: LEASE_OWNER, attempt: 1}, code,
      (rows, current, state, now) => harness.application.progress(rows, current, state, now),
    );
    if (!applied) throw new Error('The refused attempt was not settled as failed');
  }

  /** Run the production producer over a reserved task and report how it ended. */
  async function produce(task: TaskReservation): Promise<{settled: boolean; error: ProductError | undefined}> {
    const running = harness.processor
      .execute(task, {owner: LEASE_OWNER, attempt: 1}, new AbortController().signal)
      .then(() => ({settled: true as const, error: undefined as ProductError | undefined}),
        (error: unknown) => ({settled: false as const, error: error as ProductError}));
    return running;
  }

  it('the task that names no snapshot of the adopted source is refused before a single frame is taken', async () => {
    // THE TASK NAMES NO SNAPSHOT. The shared gate allows a null snapshot for an
    // assembly, so the reservation itself is legal — the producer is the only place
    // that can say that a task without a snapshot is not this task's source.
    const request: TaskPrepare = {
      ...harness.request,
      meta: {idempotency_key: 'cover-binding-no-snapshot', correlation_id: 'cover-binding-no-snapshot'},
      snapshot_id: null,
    };
    const reserved = reserveAndLease(request);
    const before = counts();

    const outcome = await produce(reserved.task);

    // THE FIRST DRIFT IS REFUSED, AND IT IS REFUSED BEFORE THE MEDIA.
    expect(outcome.settled).toBe(false);
    expect(outcome.error?.code).toBe('REVISION_CONFLICT');
    expect(outcome.error?.message).toBe('The cover task names no snapshot of the adopted source.');
    // NOTHING WAS WRITTEN: no candidate set, no review package, no gate pointer.
    expect(counts()).toEqual(before);
    expect(coverGate()?.review_package_id).toBeNull();
    expect(coverAttempt()?.state).not.toBe('waiting_user');
    // The Job was never settled by this production.
    expect((harness.native.host.jobs as PersistentJobStore).record(reserved.job_id)?.state).not.toBe('succeeded');
    settleFailure(reserved.task, 'COVER_TASK_NOT_BOUND');
  }, 300000);

  it('the lease that expired between the start of the transaction and the settlement rolls the package, the attempt and the Job back', async () => {
    const reserved = reserveAndLease({
      ...harness.request,
      meta: {idempotency_key: 'cover-binding-settlement-lease', correlation_id: 'cover-binding-settlement-lease'},
      execution: {...harness.binding, attempt: 2},
    });
    const jobs = harness.native.host.jobs as PersistentJobStore;
    const before = counts();

    // THE LEASE IS STILL LIVE WHEN THE TRANSACTION STARTS, AND IT IS GONE WHEN THE
    // SETTLEMENT HAPPENS. The producer's own clock is the seam: the first call is the
    // start of the write transaction and it reads the real clock, the second call is
    // the settlement and it reads a clock past the lease's expiry.
    clockCalls = 0;
    clockOffsetMs = 0;
    clockJumpAfterFirstMs = LEASE_PAST_MS;
    expect(jobs.holdsLease(reserved.job_id, {owner: LEASE_OWNER, attempt: 1}, new Date())).toBe(true);

    const outcome = await produce(reserved.task);
    clockJumpAfterFirstMs = 0;

    // THE SETTLEMENT REFUSES: the producer does not hold the running lease any more.
    expect(outcome.settled).toBe(false);
    expect(outcome.error?.code).toBe('REVISION_CONFLICT');
    expect(outcome.error?.message).toBe('The cover producer does not hold the running lease.');
    // THE WHOLE TRANSACTION IS UNDONE: the published package, the durable attempt and
    // the settlement of the Job are rolled back together.
    expect(counts()).toEqual(before);
    expect(coverGate()?.review_package_id).toBeNull();
    expect(coverAttempt()?.state).not.toBe('waiting_user');
    expect(jobs.record(reserved.job_id)?.state).not.toBe('succeeded');
    settleFailure(reserved.task, 'COVER_LEASE_EXPIRED');
  }, 300000);
  it('the private candidate directory that cannot be used is settled with its own cause: the temporary failure is not folded away', async () => {
    const reserved = reserveAndLease({
      ...harness.request,
      meta: {idempotency_key: 'cover-binding-output-unavailable', correlation_id: 'cover-binding-output-unavailable'},
      execution: {...harness.binding, attempt: 3},
    });
    // THE WRITE ROOT IS REALLY UNUSABLE: the candidate root is replaced by a FILE, so
    // the private candidate directory cannot be created at all and the real media
    // layer refuses with its own cause. Nothing here is a stub of the failure.
    await rm(harness.candidateRoot, {recursive: true, force: true});
    await writeFile(harness.candidateRoot, 'this is a file, not a candidate root');
    let failure: unknown;
    try {
      await harness.processor.execute(reserved.task, {owner: LEASE_OWNER, attempt: 1}, new AbortController().signal);
    } catch (error) {
      failure = error;
    } finally {
      await rm(harness.candidateRoot, {force: true});
      await mkdir(harness.candidateRoot, {recursive: true});
    }
    expect(failure).toBeTruthy();
    // THE CAUSE CHAIN IS THE EVIDENCE: the cover vocabulary names the refusal
    // (COVER_OUTPUT_UNAVAILABLE) and no raw filesystem errno is the top of it.
    const chain: string[] = [];
    let current: unknown = failure;
    for (let depth = 0; depth < 6 && current; depth += 1) {
      const e = current as {code?: string};
      chain.push(String(e.code ?? 'NO_CODE'));
      current = (current as {cause?: unknown}).cause;
    }
    expect(chain).toContain('COVER_OUTPUT_UNAVAILABLE');
    expect(chain[0]).not.toMatch(/^E[A-Z]+$/);
    // THE PRODUCER'S OWN FAILURE SETTLEMENT — the worker's own policy, on the real Job.
    await harness.processor.failed(reserved.task, {owner: LEASE_OWNER, attempt: 1}, failure);
    const job = harness.native.host.revisions.compose((db) => db.prepare(
      'SELECT state, terminal_reason, provider_receipt_json FROM job WHERE job_id=?',
    ).get(reserved.job_id)) as {state: string; terminal_reason: string; provider_receipt_json: string} | undefined;
    // THE CAUSE IS THE EVIDENCE: the durable settlement names a PUBLIC code that
    // really happened. The refusal itself stays inside the cover vocabulary (and in
    // the cause chain under it); the errno under the refusal (`ENOTDIR` here, a path
    // that cannot be used) is what the settlement answers with.
    expect(job?.terminal_reason).toBe('CAPABILITY_UNAVAILABLE');
    expect(JSON.parse(String(job?.provider_receipt_json)).code).toBe('CAPABILITY_UNAVAILABLE');
    // THE FAILURE IS NOT FOLDED INTO A RESOURCE EXHAUSTION: the producer requeues only
    // `HOST_RESOURCE_EXHAUSTED` (an `ENOSPC`/`ENOMEM` Host), and a persistent path
    // failure is not that, so the Job is settled as failed instead of being retried as
    // an exhausted resource.
    expect(job?.state).toBe('failed');
    // NOTHING WAS PUBLISHED: no candidate set, no review package, no gate pointer.
    expect(counts().cover_artifacts).toBe(0);
    expect(counts().cover_packages).toBe(0);
    expect(coverGate()?.review_package_id).toBeNull();
  }, 300000);

  it('the adoption that moved between the extraction and the write is refused: the whole transaction is undone', async () => {
    const reserved = reserveAndLease({
      ...harness.request,
      meta: {idempotency_key: 'cover-binding-moved-adoption', correlation_id: 'cover-binding-moved-adoption'},
      execution: {...harness.binding, attempt: 4},
    });
    const before = counts();

    // THE ADOPTION REALLY MOVES WHILE THE MEDIA RUNS. The second commit is the real
    // one: a real second run, a real second assembly of the same material under a
    // changed plan, a real publish and a real commit.
    if (!harness.native.second) throw new Error('The fixture has no second real commit');
    const second = harness.native.second;
    mediaHook = async () => {
      await second.commit();
    };

    const outcome = await produce(reserved.task);
    mediaHook = undefined;

    // THE SECOND DRIFT IS REFUSED, IN THE WRITE TRANSACTION, BEFORE ITS FIRST WRITE.
    expect(outcome.settled).toBe(false);
    expect(outcome.error?.code).toBe('REVISION_CONFLICT');
    expect(outcome.error?.message).toMatch(/The cover task names another (snapshot|source|revision) than the adopted source\./);
    // NOTHING WAS WRITTEN: the candidate set, the review package and the attempt are
    // all as they were before this production.
    expect(counts()).toEqual(before);
    expect(coverGate()?.review_package_id).toBeNull();
    expect(coverAttempt()?.state).not.toBe('waiting_user');
    expect((harness.native.host.jobs as PersistentJobStore).record(reserved.job_id)?.state).not.toBe('succeeded');
    // THE EXTERNAL WRITE IS ACCOUNTED FOR, NOT IGNORED. The second commit really did
    // publish — in ITS OWN run — and this run's review rows are exactly the ones the
    // fixture had written before the production: no cover package of this run exists.
    expect(reviewIdsOf(second.run_id).length).toBeGreaterThan(0);
    expect(reviewIdsOf(harness.binding.run_id).filter((id) => id.startsWith('cover_pkg_'))).toEqual([]);
    settleFailure(reserved.task, 'COVER_ADOPTION_MOVED');
  }, 300000);

});
