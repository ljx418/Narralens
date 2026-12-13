import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { nativeSourceFixture, type NativeSourceFixture } from '../integration/helpers/native-source-fixture.js';
import { CreativeProjectAuthority } from '../../../src/host/agent-driven/creative-project-authority.js';
import { CreatedTaskStore, type CreatedTaskPorts } from '../../../src/host/agent-driven/created-task-store.js';
import { reserveAdoptedProjectCoverTask } from '../../../src/host/agent-driven/created-task-cover-reservation.js';
import { FixedWorkflowService } from '../../../src/host/creative/fixed-workflow-service.js';
import { createCoverDecisionGuard } from '../../../src/host/media/project-cover-decision-guard.js';
import { publishCoverReviewPackageInScope } from '../../../src/host/media/project-cover-package-publication.js';
import {
  produceAdoptedCoverFrames,
  type CoverFrameProduction,
} from '../../../src/host/media/project-cover-frame-production.js';
import {
  coverPackagePromiseDigest,
  readCoverAdoptionBaseline,
  verifyCoverAdoptionAuthority,
  type CoverAdoptionBaseline,
} from '../../../src/host/media/project-cover-adoption-authority.js';
import { canonicalDigest, canonicalJson } from '../../../src/host/creative/digest.js';
import { ProductError } from '../../../src/host/creative/trusted-context.js';
import { snapshotIdFor } from '../../../src/host/projects/snapshot-store.js';
import type { CreatedSourceFact } from '../../../src/host/projects/project-creation-store.js';
import type { ProductSqliteRepository } from '../../../src/host/agent-driven/product-sqlite-repository.js';
import type { CoverCandidateSetDocument } from '../../../src/host/creative/product-repository.js';
import type {
  ExecutionBinding,
  ReviewPackage,
  ReviewPart,
  TaskPrepare,
} from '../../../src/contracts/agent-driven-types.js';

/**
 * NL-010 封面 lane：草案 `NL010_COVER_ADOPTION_AUTHORITY_DECISION_DRAFT.md` 的
 * **五个反例与正控**，跑在**真的**夹具上。
 *
 * **正控不是手写的 `adopted` 行**：正控里的采用是**真的那一笔**——真的原生装配、真的
 * `CreatedSourcePublisher.publish`、真的 `commitPreparedCreatedSource`、真的采用事实
 * （`created_adopted_source_fact`）、真的登记处、真的 ffmpeg 抽帧、真的 PNG 字节、真的
 * 评审包发布、真的可信决定、真的写锁里的专用新建。
 *
 * 五个反例与草案一一对应：
 *
 * 1. **有几何却没有采用**：普通提交有合法资产几何，但**没有**真实采用 ⇒ 没有封面候选，
 *    专用新建也拒绝（零 Job / attempt / event / receipt）。
 * 2. **另一个 Run 的采用**：素材、字节、权利完全相同，但采用是**另一条血缘** ⇒ 发布侧与
 *    新建侧都拒绝，零写入。
 * 3. **采用在评审之后动过**：包里承诺的是 A，当前采用是 B ⇒ 绑定摘要对不上，零写入。
 * 4. **调用方自带 `cover_binding`**：在读回执**之前**拒绝（P5 `INVALID_REQUEST`），
 *    去掉字段则回到原来那个 Job。
 * 5. **精确重放**：候选目录读不回来、停发 ⇒ 同一个原始请求仍然重放出原来的 Job 与绑定，
 *    零预读、零新增。
 *
 * **这个夹具的门是夹具自己的 SQL 门**：真实守卫的 stage/action 证明在
 * `created-task-gate.test.ts` 与 `project-cover-reservation.test.ts` 里；本文件要证明的是
 * **采用权威**这一层。真实 `CreatedTaskGate` 在 legacy 模板上拒绝封面任务（`clip.prepare`
 * 不在 `A_STAGE_ACTIONS.cover` 里）是**留待独立复核的 R1 缺口**，不是这里被绕过的事实。
 */

const PRINCIPAL = 'owner';
const POLICY = { job_kind: 'snapshot_publish', max_attempts: 3 } as const;
const PACKAGE_ID = 'package-cover-adopted';
const SECOND_PACKAGE_ID = 'package-cover-adopted-again';
/** The durable rows one cover creation writes, one each. */
const TASK_ROWS = [
  'job',
  'job_event',
  'created_task_input',
  'operation_idempotency',
  'cp_a0_step_attempt',
] as const;
/** Every durable row a refusal must leave behind: nothing. */
const DURABLE = [...TASK_ROWS, 'outbox'] as const;
const CHAPTER_PARTS: readonly ReviewPart['kind'][] = [
  'preview', 'narration', 'subtitles', 'shot_summary', 'rights_quality',
];
const ALLOWED: ReviewPackage['allowed_choices'] = ['accept', 'changes_requested', 'reject'];

interface Harness {
  readonly native: NativeSourceFixture;
  readonly repository: ProductSqliteRepository;
  readonly authority: CreativeProjectAuthority;
  readonly store: CreatedTaskStore;
  readonly guarded: FixedWorkflowService;
  readonly candidateRoot: string;
  readonly baseline: CoverAdoptionBaseline;
  readonly production: CoverFrameProduction;
  readonly runId: string;
  readonly closure: string;
  readonly scopeDigest: string;
  readonly grantId: string;
  counts(): Record<string, number>;
  /** The operation namespaces of the idempotency receipts of this project. */
  receiptKinds(): string[];
  /** The outbox rows: their topic and their own body. */
  outboxRows(): { topic: string; body: Record<string, unknown> }[];
  /** The job events of one Job. */
  jobEvents(jobId: string): { type: string }[];
  /**
   * Wait until the fixture's REAL worker has settled everything it may take.
   *
   * The worker of this fixture is alive and it does take the cover Job this file
   * creates: it leases it, refuses it (the fixture's processor does not implement a
   * cover binding) and settles it. Those rows are the WORKER's business, and they
   * arrive whenever the worker gets round to them. A count that is taken while the
   * worker is still working is a count of the worker, not of the case — so every
   * baseline of this file waits for the worker to be quiet first, and the case's own
   * rows are then measured exactly.
   */
  settle(): Promise<void>;
}

/** The refusal of a call that is not allowed to answer with a promise. */
function productRefusal(action: () => unknown): ProductError {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(ProductError);
    return error as ProductError;
  }
  throw new Error('the call was expected to refuse');
}

/** The refusal of an asynchronous call. */
async function asyncProductRefusal(action: () => Promise<unknown>): Promise<ProductError> {
  try {
    await action();
  } catch (error) {
    expect(error).toBeInstanceOf(ProductError);
    return error as ProductError;
  }
  throw new Error('the call was expected to refuse');
}

/** Counts the media pre-reads of the repository: the evidence is prepared with them. */
function countPreReads(repository: ProductSqliteRepository): () => number {
  const original = repository.transaction.bind(repository);
  let reads = 0;
  (repository as unknown as { transaction: unknown }).transaction = (...args: unknown[]) => {
    reads += 1;
    return (original as (...values: unknown[]) => unknown)(...args);
  };
  return () => reads;
}

describe('the adopted cover authority: the draft\'s five counterexamples and its positive control', () => {
  let harness: Harness;
  let packageOne: ReviewPackage;
  let packageTwo: ReviewPackage;
  let jobId: string;
  let binding: TaskPrepare['cover_binding'];

  beforeAll(async () => {
    const native = await nativeSourceFixture({ distinctVideoFrames: true, secondRun: true });
    const registry = native.draft.registry;
    if (!registry) throw new Error('The native fixture has no asset registry');
    const candidateRoot = await mkdtemp(join(tmpdir(), 'cover-adoption-'));
    const repository = native.draft.repository;
    const authority = new CreativeProjectAuthority(native.app.creation);
    const runId = native.draft.run.run_id;
    const closure = native.draft.closure;
    const scopeDigest = native.draft.run.scope_digest;
    const grantId = native.draft.grant.authorization_id;
    const caller = native.draft.uiCaller;
    // THE ADOPTED BASELINE, read from the real authorities: the commit the fixture
    // really committed, the adoption it really recorded and the producer's own lineage.
    const baseline = readCoverAdoptionBaseline({
      revisions: native.host.revisions, project_id: native.projectId,
    });
    // THE CANDIDATES: really decoded out of the registered picture segment of the
    // adopted source, really written as PNGs into the private candidate root.
    const production = await produceAdoptedCoverFrames({
      resolver: { resolve: (project, asset, who) => registry.resolve(project, asset, who) },
      caller,
      project_id: native.projectId,
      stores: {
        revisions: native.host.revisions, creation: native.app.creation,
        // THE REAL COMMITTED SNAPSHOT AUTHORITY: the visible clip of the adopted film.
        native: native.authority,
      },
      private_candidate_root: candidateRoot,
    });
    // THE CHAPTERS BEFORE THE COVER. The cover gate depends on the accepted chapter
    // pack, so the chapter gates are advanced with the real workflow service, the
    // real attempts and the real decisions. The 'sample' attempt is the one the draft
    // fixture really made, so it is not recorded again here.
    for (const [step, kind] of [['first_chapter', 'first_chapter'], ['chapters', 'chapter_pack']] as const) {
      await native.draft.workflow.recordStepAttempt({
        project_id: native.projectId, run_id: runId, plan_version: 1, step_id: step, attempt: 1,
        grant_id: grantId, input_digest: closure, state: 'succeeded', observed_at: new Date().toISOString(),
      }, native.draft.owner);
      const pack = await native.draft.workflow.publishReviewPackage({
        project_id: native.projectId, run_id: runId, package_id: `package-${step}`, kind, chapter_id: 'chapter-1',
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
        project_id: native.projectId, run_id: runId, package_id: pack.package_id, package_version: pack.version,
        plan_version: 1, input_digest: pack.input_digest, output_digest: pack.output_digest,
        quality_digest: pack.quality_digest, choice: 'accept', impact_id: null, plan_sha256: null,
      }, caller);
    }
    // THE COVER STEP ATTEMPT that produces the cover package.
    await native.draft.workflow.recordStepAttempt({
      project_id: native.projectId, run_id: runId, plan_version: 1, step_id: 'cover', attempt: 1,
      grant_id: grantId, input_digest: closure, state: 'succeeded', observed_at: new Date().toISOString(),
    }, native.draft.owner);
    // THE GUARDED SERVICE: the same workflow service, over the same repository, with
    // the cover decision guard — and with the ADOPTION AUTHORITY, so that the accept
    // side recomputes the promise from the adoption that is current now. The adoption
    // authority is the fixture's own instance, so the two services share one counter.
    const guarded = new FixedWorkflowService({
      repository,
      adoption: native.draft.adoption,
      facts: {
        readProjectFacts: async (projectId: string) => {
          const commit = native.host.revisions.activeCommit(projectId);
          return {
            project_id: projectId, exists: commit !== undefined, project_revision: commit?.revision ?? 0,
            control_revision: 0, source_digest: commit?.source_digest ?? '0'.repeat(64),
            snapshot_id: commit?.snapshot_id ?? `snap_${'0'.repeat(32)}`,
            rights_authorized: true, rights_reason: 'fixture facts only; the assets are verified separately',
            capability_available: true, capability_fingerprint: 'a'.repeat(64),
            capability_reason: 'fixture producer registration only',
          };
        },
      },
      reviewDecisionGuard: createCoverDecisionGuard({
        authority, repository, private_candidate_root: candidateRoot,
        adopted_authority: { revisions: native.host.revisions },
      }),
    });
    // THE FIXTURE'S OWN SQL GATE. It checks the facts the real gate checks on its
    // 'access' phase — the ownership of the project and the existence of the run —
    // and nothing else. The real gate's stage/action admission of a cover task is
    // another ticket's business (and the legacy template refuses it today).
    const ports: CreatedTaskPorts = {
      assertAllowed: (db, context) => {
        const request = context.request;
        authority.assertOwner(request.project_id, context.principal_id);
        const run = db.prepare('SELECT run_id FROM cp_a0_run WHERE project_id=? AND run_id=?')
          .get(request.project_id, request.execution.run_id);
        if (!run) throw new ProductError('RUN_PLAN_STALE', 'The run is not this project\'s run');
      },
      bindStep: (db, { task, now }) => {
        const execution = task.request.execution;
        repository.joinTaskTransaction(db, (tx) => native.draft.workflow.recordStepAttemptInTransaction(tx, {
          project_id: task.request.project_id, run_id: execution.run_id, plan_version: 1,
          step_id: execution.step_id, attempt: execution.attempt, grant_id: execution.authorization_id,
          input_digest: execution.input_digest, state: 'pending', job_id: task.job_id,
          input_refs: task.request.input_refs, observed_at: now.toISOString(),
        }, native.draft.owner));
      },
      assertPrepared: () => undefined,
    };
    const store = new CreatedTaskStore(native.host.revisions, ports);
    const counts = (): Record<string, number> => Object.fromEntries(DURABLE.map((table) => [table, Number(native.host.revisions.compose(
      (db: DatabaseSync) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n ?? 0))]));
    // THE WORKER'S QUIET. The worker takes the cover Job this file creates, so a
    // baseline taken while it is still working is a count of the worker. Waiting for
    // it here makes every baseline of this file a count of the durable rows alone.
    const settle = async (): Promise<void> => {
      for (let attempt = 0; attempt < 600; attempt += 1) {
        const busy = Number(native.host.revisions.compose((db: DatabaseSync) => db
          .prepare("SELECT COUNT(*) AS n FROM job WHERE state IN ('queued','running','cancel_requested')")
          .get()?.n ?? 0));
        if (busy === 0) {
          const first = JSON.stringify(counts());
          await new Promise((resolve) => setTimeout(resolve, 60));
          if (JSON.stringify(counts()) === first) return;
          continue;
        }
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
      throw new Error('the fixture worker did not settle');
    };
    harness = {
      native, repository, authority, store, guarded, candidateRoot, baseline, production,
      runId, closure, scopeDigest, grantId,
      counts,
      settle,
      receiptKinds: () => (native.host.revisions.compose((db: DatabaseSync) => db
        .prepare('SELECT operation_kind FROM operation_idempotency WHERE project_id=?')
        .all(native.projectId)) as { operation_kind: string }[]).map((entry) => entry.operation_kind),
      outboxRows: () => ((native.host.revisions.compose((db: DatabaseSync) => db
        .prepare('SELECT topic,payload_json FROM outbox ORDER BY event_id').all())) as { topic: string; payload_json: string }[])
        .map((row) => ({ topic: row.topic, body: JSON.parse(row.payload_json) as Record<string, unknown> })),
      jobEvents: (jobId: string) => (native.host.revisions.compose((db: DatabaseSync) => db
        .prepare('SELECT type FROM job_event WHERE job_id=? ORDER BY rowid').all(jobId))) as { type: string }[],
    };
  }, 900000);

  afterAll(async () => {
    await harness?.native.close();
    await rm(harness?.candidateRoot ?? '', { recursive: true, force: true });
  }, 120000);

  /** The execution of the cover step of this run. */
  function coverExecution(h: Harness, attempt: number): ExecutionBinding {
    return {
      run_id: h.runId, plan_version: 1, step_id: 'cover', attempt,
      input_digest: h.closure, run_scope_digest: h.scopeDigest, authorization_id: h.grantId,
    };
  }

  /** Publish one cover package: the candidate set's own row and the package, together. */
  async function publishCoverPackage(h: Harness, options: {
    readonly package_id: string;
    readonly attempt: number;
    readonly baseline: CoverAdoptionBaseline;
    readonly execution: ExecutionBinding;
    /** The package version the caller names. The written package carries one. */
    readonly package_version?: number;
    /** The candidate set the package names. It is the published one unless a case says otherwise. */
    readonly candidate_set?: {
      readonly artifact_id: string;
      readonly version: number;
      readonly digest: string;
      readonly content_json: CoverCandidateSetDocument;
    };
  }): Promise<ReviewPackage> {
    const set = options.candidate_set ?? {
      artifact_id: h.production.publication.artifact_id,
      version: h.production.publication.artifact_version,
      digest: h.production.publication.content_digest,
      content_json: h.production.publication.content_json,
    };
    const published = await h.repository.transaction((tx) => publishCoverReviewPackageInScope({
      workflow: h.native.draft.workflow,
      tx,
      // The authority of the adopted baseline: the baseline is READ AGAIN inside this
      // transaction, so a baseline that moved is refused with ZERO writes.
      revisions: h.native.host.revisions,
      caller: h.native.draft.owner,
      baseline: options.baseline,
      execution: options.execution,
      package_id: options.package_id,
      package_version: options.package_version ?? 1,
      quality_digest: canonicalDigest({ fixture: 'the cover candidates of the adopted source' }),
      chapter_id: null,
      source_shot_ids: ['s1'],
      selection_reason: 'the cover candidates of the adopted source',
      allowed_choices: ALLOWED,
      candidate_set: {
        artifact_id: set.artifact_id,
        version: set.version,
        digest: set.digest,
        content_json: set.content_json,
      },
      created_at: new Date().toISOString(),
    }));
    return published.package;
  }

  /**
   * The rows a publication writes: the candidate set's own immutable version, the
   * review package and the published event.
   */
  function publicationRows(h: Harness): Record<string, number> {
    return Object.fromEntries(['cp_a0_artifact_version', 'cp_a0_review_request', 'outbox'].map((table) => [
      table,
      Number(h.native.host.revisions.compose((db: DatabaseSync) => db
        .prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n ?? 0)),
    ]));
  }

  /** The dedicated request: the cover's own creation, against one baseline. */
  function coverRequest(h: Harness, options: {
    readonly key: string;
    readonly attempt: number;
    readonly baseline: CoverAdoptionBaseline;
    readonly execution?: ExecutionBinding;
    readonly binding?: unknown;
    /** The snapshot the request names; `null` names none at all. */
    readonly snapshot_id?: string | null;
  }): TaskPrepare {
    const execution = options.execution ?? coverExecution(h, options.attempt);
    return {
      meta: { idempotency_key: options.key, correlation_id: options.key },
      project_id: h.native.projectId,
      kind: 'assemble_draft',
      input_refs: [h.native.draft.script.ref, h.native.draft.storyboard.ref],
      snapshot_id: options.snapshot_id === undefined
        ? options.baseline.snapshot_id
        : options.snapshot_id,
      base_revision: options.baseline.revision,
      source_digest: options.baseline.source_digest,
      execution,
      render_spec: null,
      ...(options.binding === undefined ? {} : { cover_binding: options.binding }),
    } as TaskPrepare;
  }

  /** Accept one cover package on the trusted surface, naming the approved PNG. */
  async function acceptCover(h: Harness, pack: ReviewPackage, planSha256: string) {
    return h.guarded.decideReview({
      meta: { idempotency_key: `accept-${pack.package_id}`, correlation_id: `accept-${pack.package_id}` },
      project_id: h.native.projectId, run_id: pack.run_id, package_id: pack.package_id,
      package_version: pack.version, plan_version: 1, input_digest: pack.input_digest,
      output_digest: pack.output_digest, quality_digest: pack.quality_digest,
      choice: 'accept', impact_id: null, plan_sha256: planSha256,
    }, h.native.draft.uiCaller);
  }

  /**
   * Point the run's own cover gate at another package.
   *
   * This is a FIXTURE's own run update, of the same shape as the one the cover
   * reservation cases use. The production code never writes a gate pointer by hand:
   * the publication moves it while the gate is 'pending', and the decision settles it.
   */
  async function pointCoverGateAt(h: Harness, packageId: string, state: 'pending' | 'accepted', decisionId: string | null) {
    await h.repository.transaction((tx) => {
      const run = tx.get('run', { project_id: h.native.projectId, run_id: h.runId });
      if (!run) throw new Error('the run is missing');
      const gates = run.checkpoint_json.gates.map((gate) => gate.kind === 'cover'
        ? { ...gate, state, review_package_id: packageId, decision_id: decisionId }
        : gate);
      tx.put('run', { project_id: h.native.projectId, run_id: h.runId },
        { ...run, checkpoint_json: { ...run.checkpoint_json, gates } });
    });
  }

  it('publishes a cover package whose output_digest IS the promise of the real adopted commit', async () => {
    const h = harness;
    await h.settle();
    const before = h.counts();
    packageOne = await publishCoverPackage(h, {
      package_id: PACKAGE_ID, attempt: 1, baseline: h.baseline, execution: coverExecution(h, 1),
    });
    // The package's output_digest is the PROMISE of the adopted commit.
    const promise = {
      project_id: h.native.projectId,
      run_id: h.runId,
      plan_version: 1,
      run_scope_digest: h.scopeDigest,
      input_digest: h.closure,
      package_id: PACKAGE_ID,
      package_version: 1,
      candidate_ref: {
        id: h.production.publication.artifact_id,
        version: h.production.publication.artifact_version,
        sha256: h.production.publication.content_digest,
      },
      adopted_commit: {
        transaction_id: h.baseline.transaction_id,
        revision: h.baseline.revision,
        snapshot_id: h.baseline.snapshot_id,
        source_digest: h.baseline.source_digest,
        producer_execution: h.baseline.producer_execution,
        plan_sha256: h.baseline.plan_sha256,
        facts_digest: h.baseline.facts_digest,
      },
    };
    expect(packageOne.output_digest).toBe(coverPackagePromiseDigest(promise));
    // The promise names the commit the fixture REALLY made.
    expect(h.baseline.transaction_id).toBe(h.native.transactionId);
    expect(h.baseline.snapshot_id).toBe(h.native.snapshotId);
    expect(h.baseline.source_digest).toBe(h.native.sourceDigest);
    expect(h.baseline.producer_execution.run_id).toBe(h.runId);
    // The candidate set's own immutable version is in the SAME transaction as the
    // package: the package never points at a row that does not exist.
    const set = await h.repository.transaction((tx) => tx.get('artifact_version', {
      project_id: h.native.projectId, artifact_id: h.production.publication.artifact_id,
      version: h.production.publication.artifact_version,
    }));
    expect(set?.kind).toBe('cover');
    expect(set?.content_digest).toBe(h.production.publication.content_digest);
    expect(canonicalDigest(set?.content_json)).toBe(h.production.publication.content_digest);
    // The run's own cover gate now points at the package.
    const run = await h.repository.transaction((tx) => tx.get('run', {
      project_id: h.native.projectId, run_id: h.runId,
    }));
    const gate = run?.checkpoint_json.gates.find((entry) => entry.kind === 'cover');
    expect(gate?.state).toBe('pending');
    expect(gate?.review_package_id).toBe(PACKAGE_ID);
    // The publication itself wrote no task row. The ONLY new durable row is the
    // package's own published event.
    const after = h.counts();
    for (const table of TASK_ROWS) expect(after[table]! - before[table]!, table).toBe(0);
    expect(after.outbox! - before.outbox!).toBe(1);
  }, 300000);

  it('replays the publication of the same package and writes nothing the second time', async () => {
    const h = harness;
    await h.settle();
    const before = publicationRows(h);

    // THE NORMAL REPLAY: the same package, the same candidate set, the same version.
    // The candidate set's row is immutable, and the package is already published, so
    // the replay answers with what is stored and writes NOTHING.
    const replayed = await publishCoverPackage(h, {
      package_id: PACKAGE_ID, attempt: 1, baseline: h.baseline, execution: coverExecution(h, 1),
    });

    expect(replayed.package_id).toBe(packageOne.package_id);
    expect(replayed.version).toBe(packageOne.version);
    expect(replayed.output_digest).toBe(packageOne.output_digest);
    expect(replayed.state).toBe(packageOne.state);
    expect(publicationRows(h)).toEqual(before);
  }, 300000);

  it('refuses a publication that names another package version, and writes nothing', async () => {
    const h = harness;
    await h.settle();
    const before = publicationRows(h);
    const otherArtifact = `${h.production.publication.artifact_id}-other-version`;

    /**
     * THE PROMISE NAMES A PACKAGE VERSION THAT WAS NEVER WRITTEN. The package is
     * published through the fixed workflow's own seam, and that seam writes ONE
     * version; a promise about another version is refused BEFORE the candidate set's
     * own immutable version and BEFORE the review package.
     */
    const error = await asyncProductRefusal(() => publishCoverPackage(h, {
      package_id: 'package-cover-other-version',
      attempt: 1,
      baseline: h.baseline,
      execution: coverExecution(h, 1),
      package_version: 2,
      candidate_set: {
        artifact_id: otherArtifact,
        version: h.production.publication.artifact_version,
        digest: h.production.publication.content_digest,
        content_json: h.production.publication.content_json,
      },
    }));

    expect(error.code).toBe('INVALID_REQUEST');
    expect(error.message).toBe('The cover publication names another package version.');

    // ZERO WRITES: no candidate version, no review package, no event.
    expect(publicationRows(h)).toEqual(before);
    const candidate = await h.repository.transaction((tx) => tx.get('artifact_version', {
      project_id: h.native.projectId, artifact_id: otherArtifact,
      version: h.production.publication.artifact_version,
    }));
    expect(candidate).toBeNull();
    const reviews = await h.repository.transaction((tx) => tx.list('review_request', {
      project_id: h.native.projectId, run_id: h.runId,
    }).filter((entry) => entry.review_id === 'package-cover-other-version'));
    expect(reviews).toEqual([]);
  }, 300000);

  it('accepts that cover and writes the dedicated creation: the Job, the attempt, the event, the outbox row and the receipt', async () => {
    const h = harness;
    const chosen = h.production.candidates[0]!;
    const decision = await acceptCover(h, packageOne, chosen.sha256);
    expect(decision.choice).toBe('accept');
    // The gate accepted the package, and it names the decision that accepted it.
    const run = await h.repository.transaction((tx) => tx.get('run', {
      project_id: h.native.projectId, run_id: h.runId,
    }));
    const gate = run?.checkpoint_json.gates.find((entry) => entry.kind === 'cover');
    expect(gate?.state).toBe('accepted');
    expect(gate?.decision_id).toBe(decision.decision_id);
    // The trusted confirmation binds the approved bytes.
    const confirmations = await h.repository.transaction((tx) => tx.list('trusted_confirmation', {
      project_id: h.native.projectId, run_id: h.runId,
    }).filter((entry) => entry.review_id === PACKAGE_ID));
    expect(confirmations).toHaveLength(1);
    expect(confirmations[0]!.purpose).toBe('review');
    expect(confirmations[0]!.action_digest).toBe(chosen.sha256);
    // THE DEDICATED CREATION. It is made against the real adoption, and it writes the
    // frozen cover binding with the task input.
    await h.settle();
    const before = h.counts();
    const beforeRows = h.outboxRows();
    const kindsBefore = h.receiptKinds();
    const request = coverRequest(h, { key: 'cover-adopted-task', attempt: 2, baseline: h.baseline });
    const outcome = await reserveAdoptedProjectCoverTask({
      tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
      policy: POLICY, private_candidate_root: h.candidateRoot, may_issue: true,
      adopted_baseline: h.baseline,
    });
    expect(outcome.replayed).toBe(false);
    jobId = outcome.task.job_id;
    binding = outcome.task.request.cover_binding;
    expect(binding?.format).toBe('narralens.project-cover-binding@1');
    expect(binding?.digest).toMatch(/^[a-f0-9]{64}$/);
    // ONE write: the Job, the task input, the receipt of the cover's own operation
    // namespace and the step attempt. The worker of this fixture takes the cover Job
    // as soon as it exists — it leases it, refuses it (its processor does not
    // implement a cover binding) and settles it — so the Job's lease and terminal
    // events and the run event of its failed attempt are the WORKER's rows. They are
    // counted apart, by their own kind: the creation's own job event is the 'queued'
    // one, and the creation's own outbox rows are the accepted event and the run
    // event of its pending attempt.
    await h.settle();
    const after = h.counts();
    for (const table of ['job', 'created_task_input', 'operation_idempotency', 'cp_a0_step_attempt'] as const) {
      expect(after[table]! - before[table]!, table).toBe(1);
    }
    expect(h.jobEvents(jobId).filter((event) => event.type === 'queued')).toHaveLength(1);
    const rows = h.outboxRows();
    const pending = (list: { topic: string; body: Record<string, unknown> }[]) => list.filter((row) =>
      row.topic === 'workflow.run.state_changed'
      && (row.body.payload as { state?: unknown } | undefined)?.state === 'pending').length;
    expect(rows.filter((row) => row.topic === 'created.task.accepted')).toHaveLength(
      beforeRows.filter((row) => row.topic === 'created.task.accepted').length + 1,
    );
    expect(pending(rows)).toBe(pending(beforeRows) + 1);
    const kinds = h.receiptKinds();
    // THE COVER'S OWN OPERATION NAMESPACE. The receipt of the cover is the only one
    // the cover wrote, and the ordinary namespace did not grow: a cover reservation is
    // a branch of the ordinary one, not a second task under the ordinary key.
    expect(kinds.filter((kind) => kind === 'agent.v1:task.prepare.cover')).toHaveLength(
      kindsBefore.filter((kind) => kind === 'agent.v1:task.prepare.cover').length + 1,
    );
    expect(kinds.filter((kind) => kind === 'agent.v1:task.prepare')).toHaveLength(
      kindsBefore.filter((kind) => kind === 'agent.v1:task.prepare').length,
    );
    // The step attempt is bound to the Job of the creation.
    const attempts = h.native.host.revisions.compose((db: DatabaseSync) => db
      .prepare('SELECT job_id,state FROM cp_a0_step_attempt WHERE project_id=? AND run_id=? AND step_id=? AND attempt=?')
      .all(h.native.projectId, h.runId, 'cover', 2)) as { job_id: string; state: string }[];
    expect(attempts).toHaveLength(1);
    expect(attempts[0]!.job_id).toBe(jobId);
  }, 300000);

  it('refuses a caller that brings its own cover binding BEFORE the receipt is read, and the plain request replays', async () => {
    const h = harness;
    await h.settle();
    const before = h.counts();
    const own = { format: 'narralens.project-cover-binding@1', document: '{}', digest: 'a'.repeat(64) };
    const request = coverRequest(h, { key: 'cover-adopted-task', attempt: 2, baseline: h.baseline, binding: own });
    await expect(reserveAdoptedProjectCoverTask({
      tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
      policy: POLICY, private_candidate_root: h.candidateRoot, may_issue: true,
      adopted_baseline: h.baseline,
    })).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
      message: 'The cover binding is derived by the Host, never requested',
    });
    // Another request under the same key AND a binding of its own: the receipt would
    // answer IDEMPOTENCY_CONFLICT, and it does not. The receipt was never read.
    const other = coverRequest(h, {
      key: 'cover-adopted-task', attempt: 2, baseline: h.baseline, binding: own,
      execution: { ...coverExecution(h, 2), authorization_id: 'other-authorization' },
    });
    await expect(reserveAdoptedProjectCoverTask({
      tasks: h.store, repository: h.repository, authority: h.authority, request: other, principal_id: PRINCIPAL,
      policy: POLICY, private_candidate_root: h.candidateRoot, may_issue: true,
      adopted_baseline: h.baseline,
    })).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
      message: 'The cover binding is derived by the Host, never requested',
    });
    // Zero new: no Job, no attempt, no event, no receipt.
    expect(h.counts()).toEqual(before);
    // Removing the field returns the ORIGINAL Job and the ORIGINAL binding.
    const plain = coverRequest(h, { key: 'cover-adopted-task', attempt: 2, baseline: h.baseline });
    const replay = await reserveAdoptedProjectCoverTask({
      tasks: h.store, repository: h.repository, authority: h.authority, request: plain, principal_id: PRINCIPAL,
      policy: POLICY, private_candidate_root: h.candidateRoot, may_issue: true,
      adopted_baseline: h.baseline,
    });
    expect(replay.replayed).toBe(true);
    expect(replay.task.job_id).toBe(jobId);
    expect(replay.task.request.cover_binding).toEqual(binding);
  }, 300000);

  it('refuses a dedicated creation that names NO snapshot, and one that names ANOTHER, and writes nothing', async () => {
    const h = harness;
    await h.settle();
    const before = h.counts();
    // A REQUEST THAT NAMES NO SNAPSHOT AT ALL. The dedicated creation is made against
    // ONE adoption and it has to NAME it: the current commit cannot make up for the
    // request's own missing identity. The refusal happens before the media pre-read,
    // so nothing is read from the disk either.
    const nameless = coverRequest(h, {
      key: 'cover-nameless-snapshot', attempt: 7, baseline: h.baseline, snapshot_id: null,
    });
    const reads = countPreReads(h.repository);
    await expect(reserveAdoptedProjectCoverTask({
      tasks: h.store, repository: h.repository, authority: h.authority, request: nameless,
      principal_id: PRINCIPAL, policy: POLICY, private_candidate_root: h.candidateRoot,
      may_issue: true, adopted_baseline: h.baseline,
    })).rejects.toMatchObject({
      code: 'INVALID_REQUEST',
      message: 'The dedicated cover creation names no snapshot.',
    });
    expect(reads()).toBe(0);
    // A REQUEST THAT NAMES ANOTHER SNAPSHOT. It names a snapshot that is not the
    // adopted one, and the refusal happens inside the write lock, before a single row
    // is written.
    const drifted = coverRequest(h, {
      key: 'cover-drifted-snapshot', attempt: 8, baseline: h.baseline,
      snapshot_id: snapshotIdFor(h.native.projectId, '9'.repeat(64)),
    });
    await expect(reserveAdoptedProjectCoverTask({
      tasks: h.store, repository: h.repository, authority: h.authority, request: drifted,
      principal_id: PRINCIPAL, policy: POLICY, private_candidate_root: h.candidateRoot,
      may_issue: true, adopted_baseline: h.baseline,
    })).rejects.toMatchObject({
      code: 'REVISION_CONFLICT',
      message: 'The committed project base is unavailable or changed',
    });
    // THE AUTHORITY ITSELF, on both refusals: a request that names none, and a request
    // that names another snapshot than the adoption that is current now.
    const current = readCoverAdoptionBaseline({
      revisions: h.native.host.revisions, project_id: h.native.projectId,
    });
    const authorityInput = {
      revisions: h.native.host.revisions,
      baseline: current,
      project_id: h.native.projectId,
      run_id: current.producer_execution.run_id,
      plan_version: current.producer_execution.plan_version,
      run_scope_digest: current.producer_execution.run_scope_digest,
      input_digest: current.producer_execution.input_digest,
      package_id: PACKAGE_ID,
      package_version: 1,
      package_output_digest: packageOne.output_digest,
      candidate_ref: {
        id: h.production.publication.artifact_id,
        version: h.production.publication.artifact_version,
        sha256: h.production.publication.content_digest,
      },
    };
    const missing = productRefusal(() => verifyCoverAdoptionAuthority({
      ...authorityInput, requested_snapshot_id: null,
    }));
    expect(missing.code).toBe('REVIEW_STALE');
    expect(missing.message).toBe('The cover request names no snapshot.');
    const another = productRefusal(() => verifyCoverAdoptionAuthority({
      ...authorityInput, requested_snapshot_id: snapshotIdFor(h.native.projectId, '9'.repeat(64)),
    }));
    expect(another.code).toBe('REVIEW_STALE');
    expect(another.message).toBe('The cover request names another snapshot than the adopted one.');
    // Zero new: no Job, no attempt, no event, no receipt.
    expect(h.counts()).toEqual(before);
  }, 300000);

  it('publishes a second cover package against the adoption that is current NOW', async () => {
    const h = harness;
    await h.settle();
    const before = h.counts();
    // THE SECOND PACKAGE, published while the FIRST adoption is still the adopted
    // one. It is the package that will promise an adoption that later moves, and the
    // accept side has to refuse it once the adoption has moved.
    packageTwo = await publishCoverPackage(h, {
      package_id: SECOND_PACKAGE_ID, attempt: 2, baseline: h.baseline, execution: coverExecution(h, 2),
    });
    expect(packageTwo.output_digest).not.toBe(packageOne.output_digest);
    // The publication wrote no task row: the only new durable row is its own published
    // event.
    const published = h.counts();
    for (const table of TASK_ROWS) expect(published[table]! - before[table]!, table).toBe(0);
    expect(published.outbox! - before.outbox!).toBe(1);
    // THE GATE IS PUT BACK where the real acceptance had left it: the publication
    // moved it to the second package, and the §2 verification of a creation needs an
    // ACCEPTED cover.
    const settled = await h.repository.transaction((tx) => tx.list('content_decision', {
      project_id: h.native.projectId, run_id: h.runId,
    }).filter((entry) => entry.review_id === PACKAGE_ID));
    expect(settled).toHaveLength(1);
    await pointCoverGateAt(h, PACKAGE_ID, 'accepted', settled[0]!.decision_id);
  }, 300000);

  it('refuses an adoption of ANOTHER run, on the publish side and on the creation side, and writes nothing', async () => {
    const h = harness;
    // THE SECOND REAL COMMIT of the same project: a second Run, a second assembly of
    // the SAME registered material, a real publish and a real commit. The committed
    // adoption of the project really moves, and the project really carries a second
    // lineage.
    const second = await h.native.second!.commit();
    const current = readCoverAdoptionBaseline({
      revisions: h.native.host.revisions, project_id: h.native.projectId,
    });
    expect(current.producer_execution.run_id).toBe(second.run_id);
    expect(current.producer_execution.run_id).not.toBe(h.runId);
    expect(current.source_digest).toBe(second.source_digest);
    await h.settle();
    const before = h.counts();
    // THE PUBLISH SIDE: a package that promises an adoption of another Run is never
    // published. The lineage is refused before the package exists.
    await expect(publishCoverPackage(h, {
      package_id: 'package-cross-run', attempt: 1, baseline: current, execution: coverExecution(h, 1),
    })).rejects.toMatchObject({
      code: 'REVIEW_STALE',
      message: 'The cover source was adopted by another run.',
    });
    // THE CREATION SIDE: the current baseline is proved outside the lock and refused
    // inside it. The request names the current commit, so the §2 verification passes
    // and the ADOPTION is what refuses.
    const request = coverRequest(h, { key: 'cover-cross-run', attempt: 3, baseline: current });
    await expect(reserveAdoptedProjectCoverTask({
      tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
      policy: POLICY, private_candidate_root: h.candidateRoot, may_issue: true,
      adopted_baseline: current,
    })).rejects.toMatchObject({
      code: 'REVIEW_STALE',
      message: 'The cover source was adopted by another run.',
    });
    expect(h.counts()).toEqual(before);
  }, 300000);

  it('refuses a package that promises an adoption that moved, and writes nothing', async () => {
    const h = harness;
    const current = readCoverAdoptionBaseline({
      revisions: h.native.host.revisions, project_id: h.native.projectId,
    });
    await h.settle();
    const before = h.counts();
    // THE CALLER THAT STILL HOLDS THE OLD BASELINE. The request names the current
    // commit, so the §2 verification passes; the adoption that is current now is not
    // the one the caller proved outside the lock.
    const request = coverRequest(h, { key: 'cover-moved', attempt: 4, baseline: current });
    await expect(reserveAdoptedProjectCoverTask({
      tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
      policy: POLICY, private_candidate_root: h.candidateRoot, may_issue: true,
      adopted_baseline: h.baseline,
    })).rejects.toMatchObject({
      code: 'REVIEW_STALE',
      message: 'The adopted source moved while the cover was prepared.',
    });
    // The refused creation wrote nothing.
    expect(h.counts()).toEqual(before);
    // THE PROMISE ITSELF, ALONE. The request names the Run of the LATER commit (the
    // producer of the adoption that is current now) and the CURRENT NEW snapshot, so
    // neither the lineage rule nor the exact-snapshot rule can refuse: the only thing
    // left is the promise. The package promises the FIRST adoption; the adoption that
    // is current now is the SECOND one — the same material, the same rights, a new
    // snapshot — and recomputing the promise with the current baseline gives a
    // different digest.
    const mismatch = productRefusal(() => verifyCoverAdoptionAuthority({
      revisions: h.native.host.revisions,
      baseline: current,
      project_id: h.native.projectId,
      run_id: current.producer_execution.run_id,
      plan_version: current.producer_execution.plan_version,
      run_scope_digest: current.producer_execution.run_scope_digest,
      input_digest: current.producer_execution.input_digest,
      package_id: PACKAGE_ID,
      package_version: 1,
      package_output_digest: packageOne.output_digest,
      candidate_ref: {
        id: h.production.publication.artifact_id,
        version: h.production.publication.artifact_version,
        sha256: h.production.publication.content_digest,
      },
      requested_snapshot_id: current.snapshot_id,
    }));
    expect(mismatch.code).toBe('REVIEW_STALE');
    expect(mismatch.message).toBe('The cover review package does not promise the adopted source it was reviewed against.');
    // THE PUBLISH SIDE. The caller still holds the OLD baseline, and the publication
    // READS THE ADOPTION AGAIN inside its own transaction: the adoption that is
    // current now is not the one the caller proved outside the lock, so the package
    // is refused with ZERO writes — no candidate version, no package, no event.
    await expect(publishCoverPackage(h, {
      package_id: 'package-stale-baseline', attempt: 4, baseline: h.baseline, execution: coverExecution(h, 4),
    })).rejects.toMatchObject({
      code: 'REVIEW_STALE',
      message: 'The adopted source moved while the cover was prepared.',
    });
    expect(h.counts()).toEqual(before);
    // THE ACCEPT SIDE. The second package promises the FIRST adoption, and the
    // acceptance recomputes the promise with the adoption that is current now.
    await pointCoverGateAt(h, SECOND_PACKAGE_ID, 'pending', null);
    await expect(acceptCover(h, packageTwo, h.production.candidates[0]!.sha256)).rejects.toMatchObject({
      code: 'REVIEW_STALE',
      message: 'The cover review package does not promise the adopted source it was reviewed against.',
    });
    // The refused acceptance wrote nothing.
    const decisions = await h.repository.transaction((tx) => tx.list('content_decision', {
      project_id: h.native.projectId, run_id: h.runId,
    }).filter((entry) => entry.review_id === SECOND_PACKAGE_ID));
    expect(decisions).toEqual([]);
    const confirmations = await h.repository.transaction((tx) => tx.list('trusted_confirmation', {
      project_id: h.native.projectId, run_id: h.runId,
    }).filter((entry) => entry.review_id === SECOND_PACKAGE_ID));
    expect(confirmations).toEqual([]);
    // THE GATE IS PUT BACK where the real acceptance had left it: the refused
    // acceptance wrote nothing, so the gate is still the one the acceptance settled.
    const settled = await h.repository.transaction((tx) => tx.list('content_decision', {
      project_id: h.native.projectId, run_id: h.runId,
    }).filter((entry) => entry.review_id === PACKAGE_ID));
    expect(settled).toHaveLength(1);
    await pointCoverGateAt(h, PACKAGE_ID, 'accepted', settled[0]!.decision_id);
    // NOTHING else was written: the three refusals and the gate moves left the durable
    // rows exactly as they were before this case.
    expect(h.counts()).toEqual(before);
  }, 300000);

  it('refuses a PUBLICATION that proves an adoption that moved, and writes nothing', async () => {
    const h = harness;
    await h.settle();
    const before = h.counts();
    // THE PUBLICATION ALONE, WITH THE OLD BASELINE. This is the canonical blocking
    // construction of the independent review, on its own: the caller still holds the
    // FIRST adoption, while the adoption that is current NOW is the SECOND one. The
    // publication READS THE ADOPTION AGAIN inside the caller's own transaction, so it
    // refuses — and it refuses BEFORE the candidate version, before the package and
    // before the outbox event.
    await expect(publishCoverPackage(h, {
      package_id: 'package-stale-baseline-alone', attempt: 4, baseline: h.baseline, execution: coverExecution(h, 4),
    })).rejects.toMatchObject({
      code: 'REVIEW_STALE',
      message: 'The adopted source moved while the cover was prepared.',
    });
    // ZERO writes: no candidate version, no package, no event.
    expect(h.counts()).toEqual(before);
  }, 300000);

  it('refuses a committed source that has a valid geometry but no adoption, and writes nothing', async () => {
    const h = harness;
    await h.settle();
    const before = h.counts();
    // THE ORDINARY COMMIT of the draft's first counterexample: a snapshot with a valid
    // asset geometry — the real picture segment of the adopted source — and NO
    // adoption at all. Only the GEOMETRY is written here; the adoption is absent, and
    // that absence is what the authority refuses.
    const digest = '7'.repeat(64);
    const snapshotId = snapshotIdFor(h.native.projectId, digest);
    const candidate = h.production.candidates[0]!;
    const geometry: CreatedSourceFact = {
      schema_version: 1,
      roots: ['film.html'],
      subtitles: [],
      frame_count: 900,
      fps: { num: 30, den: 1 },
      assets: [{
        asset_id: candidate.source_asset_id, path: 'film.html', sha256: candidate.source_sha256,
        bytes: 4096, media_type: 'video/mp4', duration_frames: 900,
        source: candidate.source, license: candidate.license,
      }],
    };
    h.native.host.revisions.compose((db: DatabaseSync) => {
      db.prepare("INSERT INTO snapshot(snapshot_id,project_id,source_digest,engine,created_at) VALUES(?,?,?,'openfilm',?)")
        .run(snapshotId, h.native.projectId, digest, new Date().toISOString());
      db.prepare('INSERT INTO created_source_fact(project_id,snapshot_id,fact_json,fact_sha256) VALUES(?,?,?,?)')
        .run(h.native.projectId, snapshotId, canonicalJson(geometry), canonicalDigest(geometry));
      db.prepare('UPDATE active_commit SET revision=revision+1,snapshot_id=?,source_digest=?,transaction_id=? WHERE project_id=?')
        .run(snapshotId, digest, 'txn-ordinary-commit', h.native.projectId);
    });
    // THE GEOMETRY IS REALLY THERE: the ordinary commit has a valid asset geometry.
    expect(h.native.app.creation.sourceFact(h.native.projectId, snapshotId)).not.toBeNull();
    // BUT IT IS NOT AN ADOPTION, and the authority says so.
    const refusal = productRefusal(() => readCoverAdoptionBaseline({
      revisions: h.native.host.revisions, project_id: h.native.projectId,
    }));
    expect(refusal.code).toBe('CAPABILITY_UNAVAILABLE');
    expect(refusal.message).toBe('The committed source has no adoption; a created-source fact is not an adoption.');
    // AND THERE ARE NO CANDIDATES: the producer reads the adoption itself.
    await expect(produceAdoptedCoverFrames({
      resolver: { resolve: (project, asset, who) => h.native.draft.registry!.resolve(project, asset, who) },
      caller: h.native.draft.uiCaller,
      project_id: h.native.projectId,
      stores: {
        revisions: h.native.host.revisions, creation: h.native.app.creation,
        native: h.native.authority,
      },
      private_candidate_root: h.candidateRoot,
    })).rejects.toThrow();
    // AND THE DEDICATED CREATION REFUSES IT: no Job, no attempt, no event, no receipt.
    const commit = h.native.host.revisions.activeCommit(h.native.projectId)!;
    const ordinary: CoverAdoptionBaseline = {
      project_id: h.native.projectId, transaction_id: 'txn-ordinary-commit', revision: commit.revision,
      snapshot_id: commit.snapshot_id, source_digest: commit.source_digest, prepared_source_id: 'ps_none',
      impact_id: 'imp_none', approval_id: 'approval_none', plan_sha256: '0'.repeat(64),
      facts_digest: '0'.repeat(64),
      producer_execution: coverExecution(h, 5),
    };
    const request = coverRequest(h, { key: 'cover-no-adoption', attempt: 5, baseline: ordinary });
    await expect(reserveAdoptedProjectCoverTask({
      tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
      policy: POLICY, private_candidate_root: h.candidateRoot, may_issue: true,
      adopted_baseline: ordinary,
    })).rejects.toMatchObject({
      code: 'CAPABILITY_UNAVAILABLE',
      message: 'The committed source has no adoption; a created-source fact is not an adoption.',
    });
    expect(h.counts()).toEqual(before);
  }, 300000);

  it('replays the stored cover Job with zero pre-read, even when the candidate set cannot be read', async () => {
    const h = harness;
    // THE CANDIDATES ARE GONE and the issuing is stopped: neither is needed to replay
    // the reservation that was already made.
    await rm(join(h.candidateRoot, h.native.projectId, h.production.candidate_set_id), {
      recursive: true, force: true,
    });
    await h.settle();
    const before = h.counts();
    const reads = countPreReads(h.repository);
    const request = coverRequest(h, { key: 'cover-adopted-task', attempt: 2, baseline: h.baseline });
    const replay = await reserveAdoptedProjectCoverTask({
      tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
      policy: POLICY, private_candidate_root: h.candidateRoot, may_issue: false,
      adopted_baseline: h.baseline,
    });
    expect(replay.replayed).toBe(true);
    expect(replay.task.job_id).toBe(jobId);
    expect(replay.task.accepted).toBeTruthy();
    // The frozen cover of the first reservation is the one the task carries.
    expect(replay.task.request.cover_binding).toEqual(binding);
    // ATTRIBUTION: the replay performed NO media pre-read at all.
    expect(reads()).toBe(0);
    // And it wrote nothing.
    expect(h.counts()).toEqual(before);
  }, 300000);

  it('refuses a request whose run is not this project\'s run, at the fixture\'s own gate', async () => {
    const h = harness;
    await h.settle();
    const before = h.counts();
    // THE INSTRUMENT IS NOT VACUOUS: the gate the fixture uses really refuses a run
    // that is not the project's own run.
    const foreign = coverRequest(h, { key: 'cover-foreign-run', attempt: 6, baseline: h.baseline });
    const request = {
      ...foreign,
      execution: { ...foreign.execution, run_id: 'run_of_another_project' },
    } as TaskPrepare;
    await expect(reserveAdoptedProjectCoverTask({
      tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
      policy: POLICY, private_candidate_root: h.candidateRoot, may_issue: true,
      adopted_baseline: h.baseline,
    })).rejects.toMatchObject({
      code: 'RUN_PLAN_STALE',
      message: 'The run is not this project\'s run',
    });
    expect(h.counts()).toEqual(before);
  }, 300000);
});
