import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nativeSourceFixture, type NativeSourceFixture } from '../integration/helpers/native-source-fixture.js';
import { CreatedTaskStore, type CreatedTaskPorts } from '../../../src/host/agent-driven/created-task-store.js';
import { ProductSqliteRepository } from '../../../src/host/agent-driven/product-sqlite-repository.js';
import { CreativeProjectAuthority } from '../../../src/host/agent-driven/creative-project-authority.js';
import { PersistentJobStore } from '../../../src/host/persistent-job-store.js';
import { A_DISPATCHABLE_RUN_STATES, guardExecution, readGuardFacts } from '../../../src/host/creative/execution-guard.js';
import { ProductError } from '../../../src/host/creative/trusted-context.js';
import { canonicalDigest, canonicalJson } from '../../../src/host/creative/digest.js';
import {
  COVER_PRODUCER_STAGE_ID,
  verifyCoverProducerAuthority,
  type CoverProducerAuthority,
} from '../../../src/host/media/project-cover-producer-authority.js';
import { produceAdoptedCoverFrames } from '../../../src/host/media/project-cover-frame-production.js';
import type {
  ExecutionBinding,
  ReviewPackage,
  ReviewPart,
  TaskPrepare,
} from '../../../src/contracts/agent-driven-types.js';

/**
 * NL-010 封面 lane：封面生产者**自己**的权威（MAIN 裁定 R7）。
 *
 * 这一份用例核的是**同一个写锁里**的那十件事实：预留输入、真实 Job、当前 running
 * 借用的 lease、owner、attempt、Run、live grant、**当前计划版本**、**持久
 * `step_attempt.job_id`**、**活的 `change.prepare` 权威**。每一件都由**既有权威**读出来：
 * `CreatedTaskStore.read`（预留输入）、`PersistentJobStore.record` 与 `holdsLease`
 * （Job 与租约）、`readGuardFacts`（Run、attempt 与授权）、**共享守卫 `guardExecution`**
 * （活的 `change.prepare`：范围、阶段、前置门、授权、attempt）。
 *
 * **前置门是真的**：封面阶段的前置门是**被接受的章节包**，那是**共享守卫自己的**规则。
 * 所以章节门是用**真的工作流服务、真的 attempt、真的评审决定**推进的——封面生产者只在
 * 章节真的被接受的 Run 上被派发。
 *
 * **这一份用例有一处刻意的夹具本地件，生产里还没有**：
 *
 * - **封面的任务门（`CreatedTaskGate`）今天不能派发封面任务**。通用守卫对一个任务的
 *   action 只有 `clip.prepare`（`assemble_draft`）与 `snapshot.render`
 *   （`render_snapshot`），而 `cover` 阶段既不收 `clip.prepare`，`render_snapshot` 又被
 *   「个人版专属」的渲染前置挡住；**没有任何一种 `TaskPrepare.kind` 能落在 cover 阶段**。
 *   所以这份用例用**一个夹具本地的门**：它做**真实**的属主检查、真实的 Run/授权/attempt
 *   检查、真实的「下一个 attempt 必须连续」规则，**只**把「cover 阶段本身」当作已知
 *   的生产缺口放行，而且**只**放行这一个 step。
 * - **任务类型本身不由本票决定**（裁定 R1：本票不接 CreatedTaskGate/worker/runtime）。
 *   夹具因此用契约里**唯一**能携带冻结封面事实的形状：`TaskPrepare.cover_binding`。
 *
 * **除此之外的一切都是真的**：真的 Host、真的原生装配、真的采用事实、真的候选帧（真的
 * 解码、真的 PNG）、真的预留（真的 Job 行、真的 `created_task_input` 行、真的 step
 * attempt）、真的租约（真的 `acquireLease`）、真的 Run 与真的 live grant。
 */
const OWNER = 'cover-producer';
const LEASE_MS = 60_000;
/**
 * THE ORDINARY STAGE OF THE NEGATIVE CONTROL.
 *
 * `change.prepare` is a LEGAL ordinary action at this stage: the shared table admits
 * it at `sample`, `first_chapter` and `chapters`, and the authorized scope carries
 * it. The negative control therefore reserves a REAL ordinary task there — a real
 * Job, a real task input, a real durable step attempt — so that the refusal under
 * test is the VERIFIER's own and not this fixture's gate.
 */
const NEGATIVE_CONTROL_STEP = 'chapters';
/** The one ordinary request this fixture admits, by its own key. */
const NEGATIVE_CONTROL_KEY = 'ordinary-chapters-producer';
/** The part kinds a chapter-level package carries. */
const CHAPTER_PARTS: readonly ReviewPart['kind'][] = [
  'preview', 'narration', 'subtitles', 'shot_summary', 'rights_quality',
];
const ALLOWED: ReviewPackage['allowed_choices'] = ['accept', 'changes_requested', 'reject'];

interface Harness {
  readonly native: NativeSourceFixture;
  readonly repository: ProductSqliteRepository;
  readonly store: CreatedTaskStore;
  readonly jobs: PersistentJobStore;
  readonly binding: ExecutionBinding;
  readonly jobId: string;
  readonly acquiredAt: Date;
  readonly candidateRoot: string;
}

describe('the cover producer authority: the producer\'s own identity, in one write lock', () => {
  let harness: Harness;

  beforeAll(async () => {
    const native = await nativeSourceFixture({ distinctVideoFrames: true });
    const registry = native.draft.registry;
    if (!registry) throw new Error('The native fixture has no asset registry');
    const repository = native.draft.repository;
    const authority = new CreativeProjectAuthority(native.app.creation);
    const jobs = native.host.jobs;
    if (!(jobs instanceof PersistentJobStore)) throw new Error('Real persistent Host jobs required');

    // THE REAL COVER CANDIDATES: really decoded, really written. Their immutable
    // document is the frozen cover fact the task carries.
    const candidateRoot = await mkdtemp(join(tmpdir(), 'cover-producer-authority-'));
    const production = await produceAdoptedCoverFrames({
      resolver: { resolve: (project, asset, who) => registry.resolve(project, asset, who) },
      caller: native.draft.owner,
      project_id: native.projectId,
      stores: {
        revisions: native.host.revisions,
        creation: native.app.creation,
        // THE REAL COMMITTED SNAPSHOT AUTHORITY: the visible clip of the adopted film.
        native: native.authority,
      },
      private_candidate_root: candidateRoot,
    });

    const closure = native.draft.closure;
    const grantId = native.draft.grant.authorization_id;
    const scopeDigest = native.draft.run.scope_digest;
    const binding: ExecutionBinding = {
      run_id: native.draft.run.run_id,
      plan_version: 1,
      step_id: 'cover',
      attempt: 1,
      input_digest: closure,
      run_scope_digest: scopeDigest,
      authorization_id: grantId,
    };

    /**
     * THE CHAPTERS BEFORE THE COVER.
     *
     * The cover stage's own prerequisite is the ACCEPTED chapter pack, and that rule
     * belongs to the shared guard, not to this fixture: `A_STAGE_GATE_REQUIREMENTS.cover`
     * is `["chapter_pack"]`. So the chapter gates are advanced here with the REAL
     * workflow service, the REAL attempts and the REAL decisions. The 'sample' attempt
     * is the one the draft fixture really made, so it is not recorded again.
     */
    for (const [step, kind] of [['first_chapter', 'first_chapter'], ['chapters', 'chapter_pack']] as const) {
      await native.draft.workflow.recordStepAttempt({
        project_id: native.projectId, run_id: native.draft.run.run_id, plan_version: 1, step_id: step, attempt: 1,
        grant_id: grantId, input_digest: closure, state: 'succeeded', observed_at: new Date().toISOString(),
      }, native.draft.owner);
      const pack = await native.draft.workflow.publishReviewPackage({
        project_id: native.projectId, run_id: native.draft.run.run_id, package_id: `package-${step}`, kind, chapter_id: 'chapter-1',
        input_digest: closure, output_digest: '4'.repeat(64), quality_digest: '5'.repeat(64),
        parts: CHAPTER_PARTS.map((part, index) => ({
          kind: part,
          artifact_ref: { id: `fixture-${step}-${part}`, version: 1, sha256: canonicalDigest({ step, part, index }) },
          download_ref: null,
        })),
        source_shot_ids: ['s1'], selection_reason: 'the fixture chapters of this run',
        allowed_choices: ALLOWED, impact: null, reuse_of_package_id: null, step_id: step, attempt: 1,
      }, native.draft.owner);
      await native.draft.workflow.decideReview({
        meta: { idempotency_key: `accept-${step}`, correlation_id: `accept-${step}` },
        project_id: native.projectId, run_id: native.draft.run.run_id, package_id: pack.package_id, package_version: pack.version,
        plan_version: 1, input_digest: pack.input_digest, output_digest: pack.output_digest,
        quality_digest: pack.quality_digest, choice: 'accept', impact_id: null, plan_sha256: null,
      }, native.draft.uiCaller);
    }

    /**
     * THE FIXTURE-LOCAL GATE OF THIS COVER PRODUCER.
     *
     * It admits the COVER step, which the production table cannot dispatch yet. It
     * checks the REAL owner, the REAL Run, the REAL live grant and the REAL attempt
     * rule; it admits this ONE step and nothing else, and it opens no generic
     * `clip.prepare`, forges no authorization and bypasses no existing door.
     */
    const assertAllowed: CreatedTaskPorts['assertAllowed'] = (rows, context) => {
      const request = context.request;
      const execution = request.execution;
      authority.assertOwner(request.project_id, context.principal_id);
      repository.joinTaskTransaction(rows, (tx) => {
        const now = Math.floor(context.now.getTime() / 1000);
        const facts = readGuardFacts(tx, request.project_id, execution, context.principal_id, now);
        if (!A_DISPATCHABLE_RUN_STATES.includes(facts.run.state)) {
          throw new ProductError('RUN_GATE_BLOCKED', 'The run is not dispatchable.');
        }
        if (facts.run.run_scope_digest !== execution.run_scope_digest) {
          throw new ProductError('RUN_SCOPE_REQUIRED', 'The task names another run scope.');
        }
        const grant = facts.grant;
        if (grant === null) throw new ProductError('RUN_SCOPE_REQUIRED', 'The run has no authorization for this effect');
        if (grant.grant_id !== execution.authorization_id) {
          throw new ProductError('RUN_SCOPE_REQUIRED', 'The task names another authorization');
        }
        if (grant.state !== 'active') throw new ProductError('RUN_SCOPE_REQUIRED', 'The authorization is not active');
        if (grant.principal_id !== context.principal_id) {
          throw new ProductError('UNAUTHORIZED', 'The authorization belongs to another principal');
        }
        if (now >= grant.expires_at) throw new ProductError('RUN_SCOPE_REQUIRED', 'The authorization has expired');
        /**
         * THE ATTEMPT RULE, PHASE BY PHASE — the same shape the production gate has.
         *
         * `access` and `replay` are historical reads: no durable attempt is bound to a
         * job yet, and a receipt that already exists is answered as it stands. Only the
         * two phases that actually claim an attempt say anything about it:
         *
         * - `new_reserve` claims the NEXT attempt: the previous one must be settled and
         *   the attempt number must be consecutive.
         * - `final_reserve` claims the attempt that was just written: the durable row
         *   must exist, must carry THIS job, and must still be `pending`.
         */
        if (context.phase === 'new_reserve') {
          const prior = tx.list('step_attempt', {
            project_id: request.project_id, run_id: execution.run_id, step_id: execution.step_id,
          }).sort((left, right) => right.attempt - left.attempt)[0];
          if (prior !== undefined && ['pending', 'running', 'waiting_user', 'unknown'].includes(prior.state)) {
            throw new ProductError('RUN_PLAN_STALE', 'A current execution attempt still owns this step');
          }
          if (execution.attempt !== (prior?.attempt ?? 0) + 1) {
            throw new ProductError('RUN_PLAN_STALE', 'The next execution attempt is not consecutive');
          }
        } else if (context.phase === 'final_reserve') {
          const step = tx.get('step_attempt', {
            project_id: request.project_id, run_id: execution.run_id, plan_version: execution.plan_version,
            step_id: execution.step_id, attempt: execution.attempt,
          });
          if (!step || step.job_id !== context.job_id || step.state !== 'pending') {
            throw new ProductError('RUN_PLAN_STALE', 'The reserved job is not the durable pending step');
          }
        }
        // THE COVER STAGE ITSELF: the one thing the production table cannot say yet.
        // The negative control additionally needs ONE ordinary stage, so that the
        // ordinary refusal under test is the VERIFIER's own and not this fixture's
        // gate: that request is admitted by its own key and nothing else is.
        const admitted = execution.step_id === 'cover'
          || (execution.step_id === NEGATIVE_CONTROL_STEP && request.meta.idempotency_key === NEGATIVE_CONTROL_KEY);
        if (!admitted) {
          throw new ProductError('CAPABILITY_UNAVAILABLE', 'This fixture admits the cover step and the negative control only');
        }
      });
    };

    const store = new CreatedTaskStore(native.host.revisions, {
      assertAllowed,
      bindStep: (rows, { task, now }) => {
        const execution = task.request.execution;
        repository.joinTaskTransaction(rows, (tx) => {
          native.draft.workflow.recordStepAttemptInTransaction(tx, {
            project_id: task.request.project_id, run_id: execution.run_id, plan_version: execution.plan_version,
            step_id: execution.step_id, attempt: execution.attempt, grant_id: execution.authorization_id,
            input_digest: execution.input_digest, state: 'pending', job_id: task.job_id,
            input_refs: task.request.input_refs, observed_at: now.toISOString(),
          }, native.draft.owner);
        });
      },
      assertPrepared: () => { throw new Error('This producer prepares nothing'); },
    });

    // THE REAL RESERVATION: a real Job row, a real task input row and a real durable
    // step attempt, written by the real store.
    const request: TaskPrepare = {
      meta: { idempotency_key: 'cover-producer-authority', correlation_id: 'cover-producer-authority' },
      project_id: native.projectId,
      kind: 'assemble_draft',
      input_refs: [native.draft.script.ref, native.draft.storyboard.ref],
      snapshot_id: native.snapshotId,
      base_revision: native.revision,
      source_digest: native.sourceDigest,
      execution: binding,
      render_spec: null,
      cover_binding: {
        format: 'narralens.project-cover-binding@1',
        document: canonicalJson(production.publication.content_json),
        digest: production.publication.content_digest,
      },
    };
    const reserved = store.reserve(request, 'owner', { job_kind: 'snapshot_publish', max_attempts: 3 });
    if (reserved.replayed) throw new Error('The cover producer task was already reserved');

    // THE REAL LEASE, taken by the real Job authority: the job really runs, and the
    // attempt really advances.
    const acquiredAt = new Date();
    if (!jobs.acquireLease(reserved.task.job_id, { owner: OWNER, leaseMs: LEASE_MS, now: acquiredAt })) {
      throw new Error('The cover producer must be able to take the lease');
    }
    harness = {
      native, repository, store, jobs, binding, jobId: reserved.task.job_id, acquiredAt, candidateRoot,
    };
  }, 900000);

  afterAll(async () => {
    await rm(harness?.candidateRoot ?? '', { recursive: true, force: true });
    await harness?.native.close();
  });

  function counts(): Record<string, number> {
    return harness.native.host.revisions.compose((db) => Object.fromEntries(
      ['job', 'job_event', 'created_task_input', 'cp_a0_step_attempt', 'cp_a0_event', 'outbox']
        .map((table) => [table, Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n ?? 0)]),
    ));
  }

  /** The verification, inside the caller's OWN write lock. */
  function verify(overrides: {
    readonly binding?: ExecutionBinding;
    readonly job_id?: string;
    readonly lease?: { readonly owner: string; readonly attempt: number };
    readonly principal_id?: string;
    readonly now?: () => Date;
    readonly now_epoch_seconds?: number;
  } = {}): Promise<CoverProducerAuthority> {
    return harness.repository.transaction((tx) => verifyCoverProducerAuthority({
      tx,
      jobs: harness.jobs,
      tasks: harness.store,
      binding: overrides.binding ?? harness.binding,
      project_id: harness.native.projectId,
      job_id: overrides.job_id ?? harness.jobId,
      lease: overrides.lease ?? { owner: OWNER, attempt: 1 },
      principal_id: overrides.principal_id ?? 'owner',
      ...(overrides.now ? { now: overrides.now } : {}),
      ...(overrides.now_epoch_seconds === undefined ? {} : { now_epoch_seconds: overrides.now_epoch_seconds }),
    }));
  }

  /** The refusal of a verification. */
  async function refusal(action: Promise<unknown>): Promise<ProductError> {
    try {
      await action;
    } catch (error) {
      expect(error).toBeInstanceOf(ProductError);
      return error as ProductError;
    }
    throw new Error('the verification was expected to refuse');
  }

  it('proves the producer\'s own identity against the real authorities, and writes nothing', async () => {
    const before = counts();

    const authority = await verify();

    expect(authority.project_id).toBe(harness.native.projectId);
    expect(authority.job_id).toBe(harness.jobId);
    expect(authority.run_id).toBe(harness.binding.run_id);
    expect(authority.step_id).toBe(COVER_PRODUCER_STAGE_ID);
    expect(authority.attempt).toBe(1);
    expect(authority.lease_owner).toBe(OWNER);
    expect(authority.lease_attempt).toBe(1);
    expect(authority.input_digest).toBe(harness.binding.input_digest);
    expect(authority.grant_id).toBe(harness.binding.authorization_id);
    expect(authority.principal_id).toBe('owner');

    // The facts it read are the REAL ones: the Job row really runs with this lease,
    // and the durable attempt really is this step's current attempt.
    const job = harness.jobs.record(harness.jobId);
    expect(job?.state).toBe('running');
    expect(job?.lease_owner).toBe(OWNER);
    expect(job?.attempt).toBe(1);
    expect(harness.jobs.holdsLease(harness.jobId, { owner: OWNER, attempt: 1 })).toBe(true);

    // The verification writes NOTHING.
    expect(counts()).toEqual(before);
  }, 120000);

  it('refuses an ordinary production job: the cover stage is the verifier\'s own', async () => {
    /**
     * A REAL ORDINARY PRODUCTION JOB.
     *
     * `change.prepare` is a legal ordinary action at the `chapters` stage: the shared
     * table admits it there, the authorized scope carries it, and the stage's own
     * prerequisite gate is accepted. So an ordinary production really can be
     * dispatched at that stage, and this reservation is a REAL one — a real Job row,
     * a real task input row and a real durable step attempt, written by the real
     * store. The fixture admits exactly this one ordinary request, by its own key, so
     * that the refusal under test is the verifier's own and not a fixture's accident.
     */
    const ordinaryBinding: ExecutionBinding = {
      ...harness.binding,
      step_id: NEGATIVE_CONTROL_STEP,
      attempt: 2,
    };
    const ordinary = harness.store.reserve({
      meta: { idempotency_key: NEGATIVE_CONTROL_KEY, correlation_id: NEGATIVE_CONTROL_KEY },
      project_id: harness.native.projectId,
      kind: 'assemble_draft',
      input_refs: [harness.native.draft.script.ref, harness.native.draft.storyboard.ref],
      snapshot_id: harness.native.snapshotId,
      base_revision: harness.native.revision,
      source_digest: harness.native.sourceDigest,
      execution: ordinaryBinding,
      render_spec: null,
    }, 'owner', { job_kind: 'snapshot_publish', max_attempts: 3 });
    expect(ordinary.replayed).toBe(false);
    const ordinaryJobId = ordinary.task.job_id;
    expect(harness.jobs.acquireLease(ordinaryJobId, { owner: OWNER, leaseMs: LEASE_MS, now: new Date() })).toBe(true);

    // THE ORDINARY EFFECT IS LEGAL. The shared guard answers this very effect at the
    // ordinary stage: the action is in the scope, the stage admits it, the
    // predecessor gate is accepted, the grant is live and the attempt is the current
    // dispatchable one. Nothing about this execution is broken, so a refusal can only
    // come from the verifier's own cover binding.
    await harness.repository.transaction((tx) => {
      const facts = readGuardFacts(
        tx, harness.native.projectId, ordinaryBinding, 'owner', Math.floor(Date.now() / 1000),
      );
      expect(() => guardExecution(
        ordinaryBinding,
        { kind: 'action', action: 'change.prepare', stage_id: NEGATIVE_CONTROL_STEP },
        facts,
      )).not.toThrow();
    });

    // AND THE COVER VERIFIER REFUSES IT: this Job is an ordinary production, not a
    // cover candidate production. The stage the verifier answers for is the
    // adjudicated cover stage, so the guard's own rule — the effect's stage must be
    // the durable attempt's stage — refuses the ordinary attempt.
    const before = counts();
    const error = await refusal(verify({ binding: ordinaryBinding, job_id: ordinaryJobId }));
    expect(error.code).toBe('RUN_PLAN_STALE');
    expect(error.message).toBe('The effect stage does not match the durable step');
    // The refusal writes NOTHING.
    expect(counts()).toEqual(before);
  }, 120000);

  it('refuses another execution', async () => {
    const error = await refusal(verify({
      binding: { ...harness.binding, run_id: 'run_of_another_lineage' },
    }));
    expect(error.code).toBe('RUN_PLAN_STALE');
    expect(error.message).toBe('The cover producer task is another execution.');
  }, 120000);

  it('refuses another principal', async () => {
    const error = await refusal(verify({ principal_id: 'someone_else' }));
    // The reserved input is not that principal's: the task is simply unavailable.
    expect(error.code).toBe('NOT_FOUND');
  }, 120000);

  it('refuses a lease another owner holds', async () => {
    const error = await refusal(verify({ lease: { owner: 'someone_else', attempt: 1 } }));
    expect(error.code).toBe('REVISION_CONFLICT');
    expect(error.message).toBe('The cover producer does not own the running lease.');
  }, 120000);

  it('refuses a stale attempt', async () => {
    const error = await refusal(verify({ lease: { owner: OWNER, attempt: 2 } }));
    expect(error.code).toBe('REVISION_CONFLICT');
    expect(error.message).toBe('The cover producer does not own the running lease.');
  }, 120000);

  it('refuses a lease that is not held any more', async () => {
    // The lease really expires: the clock is past its own expiry, and the Job
    // authority answers that nobody holds it now.
    const error = await refusal(verify({
      now: () => new Date(harness.acquiredAt.getTime() + LEASE_MS + 1000),
    }));
    expect(error.code).toBe('REVISION_CONFLICT');
    expect(error.message).toBe('The cover producer does not hold the running lease.');
  }, 120000);

  it('refuses a durable step attempt that belongs to another job', async () => {
    // THE DURABLE ATTEMPT IS THE WORKER'S OWN FACT. The worker settles the attempt
    // that carries ITS job id; an owner, a lease and an attempt number that all agree
    // are not enough — the durable attempt is what the workflow will settle, and it
    // has to be bound to THIS Job. The other job is a REAL job of this project, so
    // the fixture's own row stays a legal one.
    const other = harness.jobs.create({
      projectId: harness.native.projectId, kind: 'snapshot_publish', payload: { of: 'another producer' },
    });
    harness.native.host.revisions.compose((db) => {
      db.prepare('UPDATE cp_a0_step_attempt SET job_id=? WHERE project_id=? AND run_id=? AND plan_version=? AND step_id=? AND attempt=?')
        .run(other.job_id, harness.native.projectId, harness.binding.run_id, 1, 'cover', 1);
    });
    try {
      const error = await refusal(verify());
      expect(error.code).toBe('RUN_PLAN_STALE');
      expect(error.message).toBe('The cover producer does not own the durable step job');
    } finally {
      harness.native.host.revisions.compose((db) => {
        db.prepare('UPDATE cp_a0_step_attempt SET job_id=? WHERE project_id=? AND run_id=? AND plan_version=? AND step_id=? AND attempt=?')
          .run(harness.jobId, harness.native.projectId, harness.binding.run_id, 1, 'cover', 1);
      });
    }
  }, 120000);

  it('refuses a run that has moved on since the binding was made', async () => {
    // THE CURRENT PLAN VERSION IS THE RUN'S OWN FACT. The durable attempt is chosen
    // by the run's CURRENT plan version, so a binding that still names an older one
    // would be answered by ANOTHER attempt.
    //
    // TODAY'S SCHEMA MAKES THAT UNREACHABLE: the run's binding columns are protected
    // by a trigger (`RUN_BINDING_IMMUTABLE`) and by a CHECK (`current_plan_version=1`).
    // So this case is about the check that guards a FUTURE plan version: the trigger
    // is lifted for the length of this one write and put back **immediately** — the
    // schema's own fingerprint is checked on every use of the store, so the schema
    // has to be byte-identical again before anything else is read. The trigger's OWN
    // DDL is read back from the schema, so what is put back is exactly what was there.
    const trigger = harness.native.host.revisions.compose((db) => db
      .prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='cp_a0_run_binding_immutable'")
      .get() as { sql?: string } | undefined);
    const triggerSql = trigger?.sql;
    if (typeof triggerSql !== 'string' || triggerSql.length === 0) {
      throw new Error('the run binding trigger is missing');
    }
    const movePlanVersion = (version: number): void => {
      harness.native.host.revisions.compose((db) => {
        db.exec('DROP TRIGGER cp_a0_run_binding_immutable');
        db.exec('PRAGMA ignore_check_constraints=ON');
        db.prepare('UPDATE cp_a0_run SET current_plan_version=? WHERE project_id=? AND run_id=?')
          .run(version, harness.native.projectId, harness.binding.run_id);
        db.exec('PRAGMA ignore_check_constraints=OFF');
        db.exec(triggerSql);
      });
    };
    movePlanVersion(2);
    try {
      const error = await refusal(verify());
      expect(error.code).toBe('RUN_PLAN_STALE');
      expect(error.message).toBe('The run moved on since this binding was made');
      // THE LAYER'S OWN REFUSAL, NOT THE GUARD'S: the shared guard refuses the same
      // fact with the same words, but it carries the two versions in its details.
      expect(error.details).toEqual({});
    } finally {
      movePlanVersion(1);
    }
  }, 120000);

  it('refuses when the live change.prepare authority is not there', async () => {
    // THE LIVE `change.prepare` AUTHORITY. The cover is produced by a live
    // `change.prepare` effect, and the shared guard answers that effect: the scope,
    // the stage, the predecessor gates, the grant and the attempt. Here the chapter
    // pack is NOT accepted, so the cover stage's own prerequisite is missing and the
    // guard refuses — the refusal is the guard's own, with the guard's own words.
    let gate: { readonly decision_id: string | null } | undefined;
    await harness.repository.transaction((tx) => {
      const run = tx.get('run', { project_id: harness.native.projectId, run_id: harness.binding.run_id });
      if (!run) throw new Error('the run is missing');
      const found = run.checkpoint_json.gates.find((entry) => entry.kind === 'chapter_pack');
      if (!found) throw new Error('the chapter pack gate is missing');
      gate = { decision_id: found.decision_id };
      tx.put('run', { project_id: harness.native.projectId, run_id: harness.binding.run_id }, {
        ...run,
        checkpoint_json: {
          ...run.checkpoint_json,
          gates: run.checkpoint_json.gates.map((entry) => entry.kind === 'chapter_pack'
            ? { ...entry, state: 'pending' as const, decision_id: null }
            : entry),
        },
      });
    });
    try {
      const error = await refusal(verify());
      expect(error.code).toBe('RUN_GATE_BLOCKED');
      expect(error.message).toBe('The step is still waiting for a review decision');
    } finally {
      await harness.repository.transaction((tx) => {
        const run = tx.get('run', { project_id: harness.native.projectId, run_id: harness.binding.run_id });
        if (!run) throw new Error('the run is missing');
        tx.put('run', { project_id: harness.native.projectId, run_id: harness.binding.run_id }, {
          ...run,
          checkpoint_json: {
            ...run.checkpoint_json,
            gates: run.checkpoint_json.gates.map((entry) => entry.kind === 'chapter_pack'
              ? { ...entry, state: 'accepted' as const, decision_id: gate?.decision_id ?? null }
              : entry),
          },
        });
      });
    }
  }, 120000);

  it('refuses an authorization that is not active', async () => {
    // The revocation is a fixture-local write on the grant row: the workflow service
    // revokes a grant through its own API, and this fixture needs only the row's
    // state to move.
    harness.native.host.revisions.compose((db) => {
      db.prepare("UPDATE cp_a0_execution_grant SET state='revoked' WHERE project_id=? AND grant_id=?")
        .run(harness.native.projectId, harness.binding.authorization_id);
    });
    const error = await refusal(verify());
    expect(error.code).toBe('RUN_SCOPE_REQUIRED');
    expect(error.message).toBe('The authorization is not active');
  }, 120000);

  it('refuses a job that is not running', async () => {
    // The producer gives its lease back: the Job really is queued again, and the
    // producer may not act on it.
    expect(harness.jobs.releaseLease(harness.jobId, OWNER)).toBe(true);
    expect(harness.jobs.record(harness.jobId)?.state).toBe('queued');
    const error = await refusal(verify());
    expect(error.code).toBe('REVISION_CONFLICT');
    expect(error.message).toBe('The cover producer job is not running.');
  }, 120000);
});
