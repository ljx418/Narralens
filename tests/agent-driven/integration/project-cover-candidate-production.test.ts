import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {mkdir, mkdtemp, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {nativeSourceFixture, type NativeSourceFixture} from './helpers/native-source-fixture.js';
import {vendorRoot} from './helpers/created-project-fixture.js';
import {CreatedTaskApplication, type CreatedTaskApplicationProcessor} from '../../../src/host/agent-driven/created-task-application.js';
import {CreatedTaskGate, taskDispatchAction} from '../../../src/host/agent-driven/created-task-gate.js';
import {CreatedDraftTaskProcessor} from '../../../src/host/agent-driven/created-draft-processor.js';
import {CreatedRenderProcessor} from '../../../src/host/agent-driven/created-render-processor.js';
import {CreatedRenderSettlement} from '../../../src/host/agent-driven/created-render-settlement.js';
import {CreativeProjectAuthority} from '../../../src/host/agent-driven/creative-project-authority.js';
import {PreparedDraftVerifier} from '../../../src/host/agent-driven/prepared-draft-verifier.js';
import {createdMediaProcessor} from '../../../src/host/agent-driven/created-media-processor.js';
import {PersistentJobStore} from '../../../src/host/persistent-job-store.js';
import {CreatedCoverCandidateProcessor} from '../../../src/host/media/project-cover-candidate-producer.js';
import {isCoverCandidateProduction} from '../../../src/host/media/project-cover-production.js';
import {ProductError, type TrustedCallerContext} from '../../../src/host/creative/trusted-context.js';
import {canonicalDigest, canonicalJson} from '../../../src/host/creative/digest.js';
import type {CoverBinding, ExecutionBinding, ReviewPart, TaskPrepare} from '../../../src/contracts/agent-driven-types.js';

/**
 * NL-010 封面 lane：**真实 Host 封面候选纵向链**（生产接线的那一条）。
 *
 * 这一份用例核的是**生产接线本身**：普通 `task.prepare` 入口授权并预留 → 真 Job 的
 * claim/lease 正常提交 → **抽帧、文件检查、渲染与外部等待全部在写事务之外** → 最后
 * **以同一笔写事务**复核确切 Job/lease、阶段授权与当前采用，再调用既有 publish 与
 * settle。
 *
 * **这里的东西都是真的**：真的 Host、真的原生装配、真的采用事实、真的候选帧（真的
 * 解码、真的 PNG）、真的预留（真的 Job 行、真的 `created_task_input` 行、真的 step
 * attempt）、真的租约、真的 Run 与真的 live grant、真的**生产** `CreatedTaskGate`、
 * 真的**生产** `CreatedTaskApplication` 与**生产** worker、真的**生产**封面生产者。
 *
 * **夹具只做两件事**（都不是替身）：
 *
 * 1. **章节门是真的推进的**：封面阶段自己的前置门是**被接受的章节包**，那是共享守卫
 *    自己的规则，所以章节门用**真的**工作流服务、**真的** attempt、**真的**评审决定
 *    推进。
 * 2. **登记处外面包了一层观察器**：它把**真的**登记处包起来，在**真的**媒体阶段记录
 *    「此刻有没有写事务」「此刻有没有候选行」。它不放行任何东西，也不改任何事实。
 *
 * **五个用例，五个边界**：
 *
 * - **判别**：普通阶段与**包装**（带 `cover_binding`）的请求都**不是**候选生产，普通
 *   推导一字未动；包装在封面阶段仍然被今天的规则拒。
 * - **普通阶段拒绝**：章节包还没被接受时，封面阶段的任务在**预留**处就被共享守卫拒，
 *   零 Job、零持久行。
 * - **迟到租约**：媒体的**半路上**租约过期（生产者自己的钟越过租约的到期）→ 最后那笔
 *   复核拒 → **零候选、零评审写入**，旧 attempt 不被结算；Job 走**既有的优雅释放**
 *   （租约与 durable checkpoint 在**同一笔事务**里回到可续跑的状态）。
 * - **正例**：真 worker 重新领到那个 Job，跑完媒体，复核通过 → 候选集、评审包、gate
 *   指针、attempt 与 Job 在**同一笔事务**里落地。
 * - **发布后同 key 回放**：同一个 key 再预约一次 → 回放，**零新增写入**。
 *
 * 覆盖分层：Host（生产 `CreatedTaskApplication` 与生产 worker）——**Gateway 的公开
 * `task.prepare` 入口**由同 lane 的 `project-cover-task-prepare.test.ts` 覆盖；工作台
 * （浏览器）本票不覆盖。
 */

/** The principal of the fixture's project: the owner of every row. */
const OWNER = 'owner';
/** The owner of the lease this file borrows by hand (the late-lease case). */
const LEASE_OWNER = 'cover-candidate-worker';
/** The lease of that hand-borrowed lease. It is LONG on purpose: the fixture's real
 * Host runs the ordinary dedicated recovery over the SAME database, so a short lease
 * would let that ordinary recovery requeue the Job before the producer's own final
 * verification ever ran — the case would then prove the recovery, not the producer. */
const LEASE_MS = 60000;
/** How far the PRODUCER'S OWN clock is moved past that lease's expiry. The producer's
 * clock is a production port (`now`), and in the Host it is the same wall clock as the
 * lease's: moving it is what "the media took longer than the lease" means for the
 * producer. The grant of this Run lives for 900s, so the moved clock stays inside it. */
const LEASE_PAST_MS = 61000;
/** The chapter-level parts of the recipe's own review packages. */
const CHAPTER_PARTS: readonly ReviewPart['kind'][] = [
  'preview', 'narration', 'subtitles', 'shot_summary', 'rights_quality',
];
/** The choices every review package of this fixture offers. */
const ALLOWED = ['accept', 'changes_requested', 'reject'] as const;

/** What the observation seam saw at the moment the media phase reached the registry. */
interface Observation {
  /** Whether a SQLite write transaction was open on the Host's own connection. */
  readonly in_transaction: boolean;
  /** The candidate rows (kind 'cover') that existed at that moment. */
  readonly cover_artifacts: number;
  /** The cover review packages that existed at that moment. */
  readonly cover_packages: number;
  /** The durable state of the cover attempt at that moment. */
  readonly attempt_state: string | null;
}

interface Harness {
  readonly native: NativeSourceFixture;
  readonly application: CreatedTaskApplication;
  readonly processor: CreatedTaskApplicationProcessor;
  readonly observations: Observation[];
  readonly candidateRoot: string;
  readonly deliveryRoot: string;
  /** The cover execution of this run: the same run, the cover stage. */
  readonly binding: ExecutionBinding;
  /** The public request of that cover production. */
  readonly request: TaskPrepare;
}

describe('the real Host cover candidate production: one vertical chain', () => {
  let harness: Harness;
  /** The seam that lets a case hold the media phase for a moment. */
  let mediaPause: {readonly promise: Promise<void>; readonly open: () => void} | undefined;
  /** The offset of the PRODUCER'S clock, in milliseconds. Zero is the real clock. */
  let clockOffsetMs = 0;

  beforeAll(async () => {
    const native = await nativeSourceFixture({distinctVideoFrames: true});
    const registry = native.draft.registry;
    if (!registry) throw new Error('The native fixture has no asset registry');
    const repository = native.draft.repository;
    const workflow = native.draft.workflow;
    const authority = new CreativeProjectAuthority(native.app.creation);
    const jobs = native.host.jobs;
    if (!(jobs instanceof PersistentJobStore)) throw new Error('Real persistent Host jobs required');
    const settlement = new CreatedRenderSettlement(native.host.revisions);
    const gate = new CreatedTaskGate(native.host.revisions, repository, authority, false, settlement);

    // THE PRIVATE CANDIDATE ROOT: the very root the production Host resolves for
    // itself, `${created_root}-cover-candidates`. Nothing else is configured.
    const candidateRoot = join(native.root, 'projects') + '-cover-candidates';
    await mkdir(candidateRoot, {recursive: true});
    const deliveryRoot = await mkdtemp(join(tmpdir(), 'cover-candidate-deliveries-'));

    const observations: Observation[] = [];
    /**
     * THE OBSERVATION SEAM.
     *
     * It wraps the REAL registry and it changes nothing: the real resolution still
     * happens, with the real owner check, the real trust check and the real re-hash of
     * the registered bytes. It only LOOKS, at the moment the media phase begins, and it
     * may hold that phase for a moment when a case has to let the lease expire first.
     */
    const observedResolver = {
      resolve: async (project_id: string, asset_id: string, caller: TrustedCallerContext) => {
        observations.push({
          in_transaction: native.host.revisions.compose((db) => db.isTransaction),
          cover_artifacts: native.host.revisions.compose((db) => Number(db.prepare(
            "SELECT COUNT(*) AS n FROM cp_a0_artifact_version WHERE project_id=? AND kind='cover'",
          ).get(project_id)?.n ?? 0)),
          cover_packages: native.host.revisions.compose((db) => Number(db.prepare(
            "SELECT COUNT(*) AS n FROM cp_a0_review_request WHERE project_id=? AND review_id LIKE 'cover_pkg_%'",
          ).get(project_id)?.n ?? 0)),
          attempt_state: (native.host.revisions.compose((db) => db.prepare(
            'SELECT state FROM cp_a0_step_attempt WHERE project_id=? AND run_id=? AND step_id=? ORDER BY attempt DESC LIMIT 1',
          ).get(project_id, native.draft.run.run_id, 'cover') as {state?: string} | undefined)?.state) ?? null,
        });
        if (mediaPause) await mediaPause.promise;
        return registry.resolve(project_id, asset_id, caller);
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
        // The two ordinary siblings are the REAL ones: the cover production is a
        // BRANCH of the ordinary chain, and the chain is what runs it.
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
          resolver: observedResolver,
          private_candidate_root: candidateRoot,
          // THE PRODUCTION SWITCH: the producer is allowed to write into its own
          // write root. The switch is what the Host reads to decide whether a cover
          // production may happen at all; here it is ON, and the negative side of it
          // is covered by the Gateway file.
          may_produce: true,
          // The producer's own clock. It is a production port, and the case that needs
          // a lease that expired during the media moves it — nothing else.
          now: () => new Date(Date.now() + clockOffsetMs),
        });
        processor = createdMediaProcessor(draft, render, cover);
        return processor;
      },
    });
    if (!processor) throw new Error('The production processor was not composed');

    /**
     * THE COVER EXECUTION OF THIS RUN.
     *
     * The SAME Run as the adoption: the adoption's producer execution is the sample
     * step of this very Run, and the cover step is a step of the same Run. The lineage
     * rule (the same Run, the same scope, the same input, the same plan version) is
     * therefore satisfied by the Run itself, not by a fixture's invention.
     */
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
      meta: {idempotency_key: 'cover-candidate-production', correlation_id: 'cover-candidate-production'},
      project_id: native.projectId,
      kind: 'assemble_draft',
      input_refs: [native.draft.script.ref, native.draft.storyboard.ref],
      snapshot_id: native.snapshotId,
      base_revision: native.revision,
      source_digest: native.sourceDigest,
      execution: binding,
      render_spec: null,
    };
    harness = {native, application, processor, observations, candidateRoot, deliveryRoot, binding, request};
  }, 900000);

  afterAll(async () => {
    await harness?.application.close();
    await rm(harness?.deliveryRoot ?? '', {recursive: true, force: true});
    await rm(harness?.candidateRoot ?? '', {recursive: true, force: true});
    await harness?.native.close();
  });

  /** The row counts this file watches. */
  function counts(): Record<string, number> {
    const projectId = harness.native.projectId;
    const tables: readonly (readonly [string, string])[] = [
      ['job', 'SELECT COUNT(*) AS n FROM job WHERE project_id=?'],
      ['created_task_input', 'SELECT COUNT(*) AS n FROM created_task_input WHERE project_id=?'],
      ['step_attempt', 'SELECT COUNT(*) AS n FROM cp_a0_step_attempt WHERE project_id=?'],
      ['cover_artifacts', "SELECT COUNT(*) AS n FROM cp_a0_artifact_version WHERE project_id=? AND kind='cover'"],
      ['review_requests', 'SELECT COUNT(*) AS n FROM cp_a0_review_request WHERE project_id=?'],
      ['cover_packages', "SELECT COUNT(*) AS n FROM cp_a0_review_request WHERE project_id=? AND review_id LIKE 'cover_pkg_%'"],
    ];
    return harness.native.host.revisions.compose((db) => Object.fromEntries(
      tables.map(([name, sql]) => [name, Number(db.prepare(sql).get(projectId)?.n ?? 0)]),
    ));
  }

  /** The durable attempt of the cover step, read back from the Host's own rows. */
  function coverAttempt(): {state: string; job_id: string | null; attempt: number} | undefined {
    return harness.native.host.revisions.compose((db) => db.prepare(
      'SELECT state, job_id, attempt FROM cp_a0_step_attempt WHERE project_id=? AND run_id=? AND step_id=? ORDER BY attempt DESC LIMIT 1',
    ).get(harness.native.projectId, harness.binding.run_id, 'cover') as {state: string; job_id: string | null; attempt: number} | undefined);
  }

  /** The cover gate of the run, read back from the run's own checkpoint. The
   * `checkpoint_json` column holds the CANONICAL JSON TEXT of the checkpoint. */
  function coverGate(): {kind: string; state: string; review_package_id: string | null} | undefined {
    return harness.native.host.revisions.compose((db) => {
      const run = db.prepare('SELECT checkpoint_json FROM cp_a0_run WHERE project_id=? AND run_id=?')
        .get(harness.native.projectId, harness.binding.run_id) as {checkpoint_json?: string} | undefined;
      if (!run?.checkpoint_json) return undefined;
      const checkpoint = JSON.parse(String(run.checkpoint_json)) as {gates?: {kind: string; state: string; review_package_id: string | null}[]};
      return checkpoint.gates?.find((gate) => gate.kind === 'cover');
    });
  }

  /** The Job of the cover task of this project, read back from the Host's own rows. */
  function coverJobId(): string {
    const row = harness.native.host.revisions.compose((db) => db.prepare(
      "SELECT job_id FROM created_task_input WHERE project_id=? AND step_id='cover' ORDER BY rowid DESC LIMIT 1",
    ).get(harness.native.projectId) as {job_id: string} | undefined);
    if (!row) throw new Error('The cover task was never reserved');
    return row.job_id;
  }

  /** Wait for a fact, without synthesizing it. */
  async function waitUntil(predicate: () => boolean, timeoutMs = 60000): Promise<void> {
    const end = Date.now() + timeoutMs;
    while (!predicate() && Date.now() < end) await new Promise<void>((done) => setTimeout(done, 20));
    expect(predicate(), 'the expected fact never arrived').toBe(true);
  }

  /**
   * THE CHAPTERS BEFORE THE COVER.
   *
   * The cover stage's own prerequisite is the ACCEPTED chapter pack, and that rule
   * belongs to the shared guard, not to this file: the chapter gates are advanced with
   * the REAL workflow service, the REAL attempts and the REAL decisions.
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

  /** A cover binding of the right shape: the packaging of an already accepted cover. */
  function packagingBinding(): CoverBinding {
    const document = canonicalJson({format: 'narralens.project-cover-binding@1', cover_id: 'cover_fixture'});
    return {format: 'narralens.project-cover-binding@1', document, digest: canonicalDigest(document)};
  }

  it('the discriminator is the frozen cover fact: ordinary stages and the packaging keep the ordinary derivation', async () => {
    const request = harness.request;
    // THE CANDIDATE PRODUCTION: the cover stage, no frozen cover.
    expect(isCoverCandidateProduction(request)).toBe(true);
    expect(taskDispatchAction(request)).toBe('change.prepare');
    // AN ORDINARY STAGE: not a cover production, and the ordinary derivation is
    // untouched — an `assemble_draft` is still a clip preparation.
    const ordinary = {...request, execution: {...request.execution, step_id: 'chapters'}};
    expect(isCoverCandidateProduction(ordinary)).toBe(false);
    expect(taskDispatchAction(ordinary)).toBe('clip.prepare');
    // THE PACKAGING: a frozen cover means the cover was already chosen, so this is
    // not the candidate production and the ordinary derivation applies to it as well.
    const packaging = {...request, cover_binding: packagingBinding()};
    expect(isCoverCandidateProduction(packaging)).toBe(false);
    expect(taskDispatchAction(packaging)).toBe('clip.prepare');
    // A render is never a cover production.
    expect(isCoverCandidateProduction({...request, kind: 'render_snapshot'})).toBe(false);
  });

  it('the cover stage is refused before the chapter pack is accepted: zero Job, zero durable row', async () => {
    const before = counts();
    let error: ProductError | undefined;
    try {
      harness.application.tasks.reserve(harness.request, OWNER, {job_kind: 'snapshot_publish', max_attempts: 3});
    } catch (caught) {
      error = caught as ProductError;
    }
    // THE SHARED GUARD'S OWN REFUSAL: the cover stage's own prerequisite — the
    // accepted chapter pack — is missing, so the stage is still waiting for a review
    // decision. The ordinary stages are not opened by the cover production.
    expect(error).toBeInstanceOf(ProductError);
    expect(error?.code).toBe('RUN_GATE_BLOCKED');
    expect(error?.message).toBe('The step is still waiting for a review decision');
    // A refusal writes nothing: no Job, no task input, no attempt, no receipt.
    expect(counts()).toEqual(before);
  });

  it('the packaging of an already accepted cover keeps today\'s refusal: zero Job, zero durable row', async () => {
    const before = counts();
    const packaging: TaskPrepare = {...harness.request, cover_binding: packagingBinding()};
    let error: ProductError | undefined;
    try {
      harness.application.tasks.reserve(packaging, OWNER, {job_kind: 'snapshot_publish', max_attempts: 3});
    } catch (caught) {
      error = caught as ProductError;
    }
    // The packaging keeps the ordinary derivation, and the shared table still refuses
    // `clip.prepare` at the cover stage.
    expect(error).toBeInstanceOf(ProductError);
    expect(error?.code).toBe('CAPABILITY_UNAVAILABLE');
    expect(error?.message).toBe('This action does not belong to this step');
    expect(counts()).toEqual(before);
  });

  it('a lease that expires during the media writes nothing: no candidate, no review package', async () => {
    await acceptChapters();

    // THE REAL RESERVATION: a real Job row, a real task input row and a real durable
    // step attempt, written by the production store through the production gate.
    const reserved = harness.application.tasks.reserve(harness.request, OWNER, {job_kind: 'snapshot_publish', max_attempts: 3});
    expect(reserved.replayed).toBe(false);
    const jobId = reserved.task.job_id;

    // THE REAL LEASE, taken by the real Job authority.
    const jobs = harness.native.host.jobs as PersistentJobStore;
    const acquiredAt = new Date();
    expect(jobs.acquireLease(jobId, {owner: LEASE_OWNER, leaseMs: LEASE_MS, now: acquiredAt})).toBe(true);
    expect(jobs.record(jobId)?.attempt).toBe(1);

    const before = counts();
    // THE PRODUCER'S CLOCK PASSES THE LEASE'S EXPIRY. The producer's clock is a
    // production port and, in the Host, it is the very clock the lease is written
    // against: moving it is what "the media took longer than the lease" means. The
    // lease itself stays LIVE in the database, so the fixture's own ordinary recovery
    // cannot take the Job away before the producer's final verification has run — the
    // case proves the PRODUCER's refusal, not the recovery's.
    clockOffsetMs = LEASE_PAST_MS;
    // The media phase is held for a moment: the lease is gone by the time the media is
    // over, so the final verification is answered by a lease that is not there any more.
    let open: () => void = () => {};
    mediaPause = {promise: new Promise<void>((resolve) => {open = resolve;}), open: () => open()};
    const running = harness.processor
      .execute(reserved.task, {owner: LEASE_OWNER, attempt: 1}, new AbortController().signal)
      .then(() => ({settled: true as const, error: undefined as unknown}), (error: unknown) => ({settled: false as const, error}));
    // The media has really begun: the observation seam has been reached.
    await waitUntil(() => harness.observations.length > 0);
    // THE LEASE IS GONE FOR THE PRODUCER: its own clock is past the expiry.
    expect(jobs.holdsLease(jobId, {owner: LEASE_OWNER, attempt: 1}, new Date(Date.now() + clockOffsetMs))).toBe(false);
    mediaPause.open();
    mediaPause = undefined;
    const outcome = await running;
    clockOffsetMs = 0;

    // THE FINAL VERIFICATION REFUSES: the producer does not hold the running lease.
    expect(outcome.settled).toBe(false);
    expect((outcome.error as ProductError).code).toBe('REVISION_CONFLICT');
    expect((outcome.error as ProductError).message).toBe('The cover producer does not hold the running lease.');
    // NOTHING WAS WRITTEN: no candidate set, no review package, no gate pointer and no
    // settlement of the old attempt.
    expect(counts()).toEqual(before);
    expect(coverGate()?.review_package_id).toBeNull();
    expect(coverAttempt()?.state).toBe('running');
    expect(jobs.record(jobId)?.state).toBe('running');
    expect(jobs.record(jobId)?.state).not.toBe('succeeded');

    // THE ORDINARY CLEANUP: the chain's own graceful release hands the Job back to
    // the queue AND returns the durable attempt to `pending`, in ONE transaction. The
    // Job keeps the ordinary semantics — it is neither settled nor lost.
    expect(harness.application.releaseForShutdown(reserved.task, {owner: LEASE_OWNER, attempt: 1})).toBe(true);
    expect(jobs.record(jobId)?.state).toBe('queued');
    expect(coverAttempt()?.state).toBe('pending');

    // THE REAL WORKER TAKES IT BACK, in the SAME tick as the release: the fixture's own
    // Host runs a task worker over the SAME database, and a queued Job is what that
    // worker asks for. Claiming it here, synchronously, is what makes the positive case
    // below deterministic instead of a race between two real workers.
    harness.application.start();
    expect(jobs.record(jobId)?.state).toBe('running');
    expect(jobs.record(jobId)?.lease_owner).not.toBe(LEASE_OWNER);
  });

  it('the real worker finishes the production: the candidate set, the review package and the settlement', async () => {
    const jobId = coverJobId();
    await waitUntil(() => {
      const job = (harness.native.host.jobs as PersistentJobStore).record(jobId);
      return job !== undefined && ['succeeded', 'failed', 'attention', 'cancelled'].includes(job.state);
    });
    const job = (harness.native.host.jobs as PersistentJobStore).record(jobId)!;
    expect(job.state).toBe('succeeded');
    // The Job really ran under a lease of its own: the requeued attempt was taken.
    expect(job.attempt).toBe(2);

    // THE RECEIPT: the settlement carries the candidate set it published.
    const receipt = JSON.parse(String(harness.native.host.revisions.compose((db) => db.prepare(
      'SELECT provider_receipt_json FROM job WHERE job_id=?',
    ).get(jobId) as {provider_receipt_json: string}).provider_receipt_json)) as {
      kind: string; project_id: string; run_id: string; candidate_set_id: string;
      package_id: string; candidate_set_digest: string; stage: string;
    };
    expect(receipt.kind).toBe('local.cover-candidates@1');
    expect(receipt.project_id).toBe(harness.native.projectId);
    expect(receipt.run_id).toBe(harness.binding.run_id);
    expect(receipt.stage).toBe('COVER_CANDIDATES');
    expect(receipt.candidate_set_digest).toMatch(/^[a-f0-9]{64}$/);

    // THE CANDIDATE SET: its own immutable row, of kind 'cover', under the identity
    // of the candidate set.
    const set = harness.native.host.revisions.compose((db) => db.prepare(
      "SELECT content_digest, content_json FROM cp_a0_artifact_version WHERE project_id=? AND artifact_id=? AND version=1 AND kind='cover'",
    ).get(harness.native.projectId, receipt.candidate_set_id) as {content_digest: string; content_json: unknown} | undefined);
    expect(set).toBeTruthy();
    expect(set?.content_digest).toBe(receipt.candidate_set_digest);
    // The two candidates really are in the body, and they really differ. The
    // `content_json` column holds the CANONICAL JSON TEXT of the body (the product
    // repository encodes every `_json` column), so the body is parsed, not used raw.
    const document = JSON.parse(String(set?.content_json)) as {covers?: {sha256: string}[]};
    expect(document.covers?.length).toBe(2);
    expect(document.covers?.[0]?.sha256).not.toBe(document.covers?.[1]?.sha256);

    // THE REVIEW PACKAGE: the package names the candidate set BY REFERENCE, and the
    // run's cover gate points at it.
    const pkg = harness.native.host.revisions.compose((db) => db.prepare(
      'SELECT package_digest, artifact_id, artifact_version FROM cp_a0_review_request WHERE project_id=? AND run_id=? AND review_id=?',
    ).get(harness.native.projectId, harness.binding.run_id, receipt.package_id) as {
      package_digest: string; artifact_id: string; artifact_version: number;
    } | undefined);
    expect(pkg).toBeTruthy();
    expect(pkg?.artifact_id).toBe(receipt.package_id);
    expect(pkg?.artifact_version).toBe(1);
    const packageDocument = harness.native.host.revisions.compose((db) => {
      const row = db.prepare(
        'SELECT content_json FROM cp_a0_artifact_version WHERE project_id=? AND artifact_id=? AND version=1',
      ).get(harness.native.projectId, receipt.package_id) as {content_json: string} | undefined;
      return row === undefined ? undefined : JSON.parse(String(row.content_json)) as {
        parts?: {kind: string; artifact_ref: {id: string; version: number; sha256: string}}[]; allowed_choices?: string[]; kind?: string;
      };
    });
    expect(packageDocument?.kind).toBe('cover');
    expect(packageDocument?.parts?.[0]?.kind).toBe('preview');
    expect(packageDocument?.parts?.[0]?.artifact_ref.id).toBe(receipt.candidate_set_id);
    expect(packageDocument?.parts?.[0]?.artifact_ref.sha256).toBe(receipt.candidate_set_digest);
    expect(packageDocument?.allowed_choices).toEqual(['accept', 'changes_requested', 'reject']);
    // THE GATE POINTER: the cover gate of the run now names the package.
    const gate = coverGate();
    expect(gate?.review_package_id).toBe(receipt.package_id);
    expect(gate?.state).toBe('pending');
    // THE DURABLE ATTEMPT: it waits for the review decision.
    expect(coverAttempt()?.state).toBe('waiting_user');

    // THE MEDIA: the two candidate PNGs really are on disk, in the private root.
    const directory = join(harness.candidateRoot, harness.native.projectId, receipt.candidate_set_id);
    const files = await readdir(directory);
    expect(files.filter((file) => file.endsWith('.png')).length).toBe(2);

    // THE PRODUCTION PREPARED NOTHING: a cover production has no prepared source.
    const prepared = harness.native.host.revisions.compose((db) => Number(db.prepare(
      'SELECT COUNT(*) AS n FROM created_task_prepared WHERE job_id=?',
    ).get(jobId)?.n ?? 0));
    expect(prepared).toBe(0);

    // THE TRANSACTION BOUNDARY: the media ran with NO write transaction open, and the
    // candidate set did not exist yet when the media began.
    expect(harness.observations.length).toBeGreaterThan(0);
    for (const observation of harness.observations) {
      expect(observation.in_transaction).toBe(false);
      expect(observation.cover_artifacts).toBe(0);
      expect(observation.cover_packages).toBe(0);
    }
  }, 120000);

  it('the same key after the publication is a replay: zero new writes', async () => {
    const before = counts();
    const replay = harness.application.tasks.reserve(harness.request, OWNER, {job_kind: 'snapshot_publish', max_attempts: 3});
    expect(replay.replayed).toBe(true);
    expect(replay.task.job_id).toBe(coverJobId());
    // A replay writes nothing: no new Job, no new row, no new package.
    expect(counts()).toEqual(before);
  });
});
