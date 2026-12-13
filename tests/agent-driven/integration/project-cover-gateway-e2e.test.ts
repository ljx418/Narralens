import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {mkdir, readdir, rename} from 'node:fs/promises';
import {join} from 'node:path';
import {nativeSourceFixture, type NativeSourceFixture} from './helpers/native-source-fixture.js';
import {vendorRoot} from './helpers/created-project-fixture.js';
import {NarralensHost} from '../../../src/host/server.js';
import {ProjectCatalog} from '../../../src/host/projects/project-catalog.js';
import {CreationApplication} from '../../../src/host/agent-driven/creation-application.js';
import {CreativeProjectAuthority} from '../../../src/host/agent-driven/creative-project-authority.js';
import {ProductSqliteRepository} from '../../../src/host/agent-driven/product-sqlite-repository.js';
import {FixedWorkflowService} from '../../../src/host/creative/fixed-workflow-service.js';
import {createCoverDecisionGuard} from '../../../src/host/media/project-cover-decision-guard.js';
import {readProjectCoverCandidates} from '../../../src/host/media/project-cover-candidate.js';
import {PersistentJobStore} from '../../../src/host/persistent-job-store.js';
import type {AgentPrincipal} from '../../../src/host/agent-driven/scoped-auth.js';
import type {ExecutionBinding, JobReceipt, ReviewPart, TaskPrepare} from '../../../src/contracts/agent-driven-types.js';
import {canonicalDigest} from '../../../src/host/creative/digest.js';

/**
 * NL-010 封面 lane：**真实 Gateway 的封面候选纵向链**（公开入口 → 真 worker → 读回回执）。
 *
 * 这一份用例走的是**公开的 `agent.v1/task.prepare` 入口**：不是直调 store，不是直调
 * 生产者。链路是
 *
 *   真实 Gateway 路由（`ApplicationDispatcher` → 真实 `CreationApplication` 的路由）
 *     → 真实 `CreatedTaskStore` 的预留（真 Job 行、真 `created_task_input` 行）
 *     → **真实 worker**（真 claim、真租约、真生产处理器）
 *     → 真实封面生产者（真采用事实、真抽帧、真 PNG、真评审包）
 *     → **真回执读回**（`agent.v1/job.read`）。
 *
 * **一个临时 Host 一次装配。** 生产里的 `ProjectResolver` 把一个真实
 * `ProjectCreationStore` 绑定在一个 Host 上：一个 Host 里只装一次，本票不放松这条
 * 绑定，也不用替身绕开它。所以这里有**两个临时 Host**，各自装一次：
 *
 * - **装配 A（开关开）**：同一个数据库、同一个工程根上的第二个真实 Host。它的
 *   `CreationApplication` 带 `localAssets`（真实的任务链与真实的 worker）与两个
 *   封面根。工程本身由夹具的真原生装配与真采用做出，**回执、候选、评审包都在同一个
 *   数据库里**。
 * - **装配 B（开关关）**：第三个真实 Host，同一个数据库，**只**把生产开关关掉。它是
 *   「关掉之后」的那个 Host：它必须拒新请求，但旧回执与旧产物仍旧读得到。
 *
 * 夹具自己的 Host 只提供工程的真事实（真采用、真提交、真章节评审），它没有
 * `localAssets`，所以**没有任务链、没有 worker**：两个装配各自是链路上唯一的真
 * worker。
 *
 * **两个根是真的、而且是分开的**：写根（Host 明确授权的可写用途根）与读根（稳定读根）
 * 是两个不同的目录。候选帧写进**写根**；读侧按「读根 + 写根」两个根去找，所以
 * **新产物不会变成不可读**，而信任面也只多了一个明确授权的根。
 *
 * **五个用例，五个边界**：
 *
 * - **正例**：真路由预留 → 真 worker 跑完 → 回执读回是 `succeeded`，`next_actions` 是
 *   `review_cover_candidates`；候选 PNG 真的落在写根里，读根里没有。
 * - **开关关闭**：另一个装配只把生产开关关掉 → 一个**新** key 的请求**零提交**被拒；
 *   旧回执仍然读得回，旧产物仍然读得到。
 * - **候选被接受之后**：同一个 key 再来一次 → 回放**原来那个 Job** 的回执，**不**被
 *   拆成一个包装请求（零新增写入）。
 * - **真的冲突**：同一个 key 换一个 body → `IDEMPOTENCY_CONFLICT`，不掩盖冲突。
 * - **读源不可用**：候选集读不回来之后，同一个 key → 仍然回放**原来那个 Job** 的回执。
 *
 * 覆盖分层：Host（真实 Gateway 路由 + 真实 worker + 真实回执）——工作台（浏览器）本票
 * 不覆盖。
 */

/** The principal of the fixture's project: the owner of every row. */
const OWNER = 'owner';
/** The chapter-level parts of the recipe's own review packages. */
const CHAPTER_PARTS: readonly ReviewPart['kind'][] = [
  'preview', 'narration', 'subtitles', 'shot_summary', 'rights_quality',
];
/** The choices every review package of this fixture offers. */
const ALLOWED = ['accept', 'changes_requested', 'reject'] as const;

/** What the gateway produced and what it read back. */
interface Harness {
  readonly native: NativeSourceFixture;
  /** THE GATEWAY: a real Host over the same database, the production switch is ON. */
  readonly gatewayHost: NarralensHost;
  readonly gateway: CreationApplication;
  /** THE SAME ASSEMBLY WITH THE PRODUCTION SWITCHED OFF. */
  readonly switchedOffHost: NarralensHost;
  readonly switchedOff: CreationApplication;
  readonly principal: AgentPrincipal;
  readonly switchedOffPrincipal: AgentPrincipal;
  /** The WRITE root: the explicitly authorised writable purpose root. */
  readonly writeRoot: string;
  /** The READ root: a stable, independent root. It holds no product of this run. */
  readonly readRoot: string;
  /** The public request of the cover production. */
  readonly request: TaskPrepare;
  /** The cover execution of this run. */
  readonly binding: ExecutionBinding;
}

/** The real Host options of every assembly of this file: ONE database, ONE root. */
function hostOptions(root: string): {
  catalog: ProjectCatalog; dbPath: string; snapshotsRoot: string; adoptionStagingRoot: string;
  migrationsRoot: string; derivedRoot: string; openFilmVendorRoot: string;
  isolatedStudioRuntimeRoot: string;
} {
  return {
    catalog: new ProjectCatalog(new Map()),
    dbPath: join(root, 'host.sqlite'),
    snapshotsRoot: join(root, 'snapshots'),
    adoptionStagingRoot: join(root, 'stage'),
    migrationsRoot: join(root, 'migrations'),
    derivedRoot: join(root, 'derived'),
    openFilmVendorRoot: vendorRoot,
    isolatedStudioRuntimeRoot: join(root, 'studio-runtime'),
  };
}

describe('the real Gateway cover candidate production: route, worker, receipt', () => {
  let harness: Harness;

  beforeAll(async () => {
    const native = await nativeSourceFixture({distinctVideoFrames: true});
    // THE TWO ROOTS ARE TWO ROOTS. The write root is the one the Host was explicitly
    // authorised to write into; the read root is a stable root that no product of this
    // run is ever written into. The read side knows BOTH, so a product that was just
    // produced stays readable, and the trust surface is exactly these two roots.
    const writeRoot = join(native.root, 'cover-candidates-write');
    const readRoot = join(native.root, 'cover-candidates-read');
    await mkdir(writeRoot, {recursive: true});
    await mkdir(readRoot, {recursive: true});
    // THE REAL CHAIN'S OPTIONS: the same project root, the same local material roots
    // the fixture registered its media in, the same stage, and the two cover roots.
    const appOptions = {
      createdRoot: join(native.root, 'projects'),
      vendorRoot,
      localAssets: {
        sourceRoot: join(native.root, 'inputs'),
        storageRoot: join(native.root, 'local-assets'),
      },
      nativeStage: {width: 320, height: 180},
      worker: {pollMs: 10},
      coverCandidateRoot: writeRoot,
      coverCandidateReadRoot: readRoot,
    };
    // THE GATEWAY: a real Host over the SAME database, with the production switch ON
    // and the real task chain. Its worker is the only task worker of this file.
    let gateway!: CreationApplication;
    const gatewayHost = new NarralensHost({
      ...hostOptions(native.root),
      agentApplication: (instance) => gateway = new CreationApplication(instance, {
        ...appOptions,
        coverCandidateProductionEnabled: true,
      }),
    });
    await gatewayHost.listen(0);
    // THE SAME ASSEMBLY WITH THE SWITCH OFF: another real Host over the same database.
    // It answers the route, and it must still read the old receipt and the old
    // products. Its own worker never has a job of this file to take.
    let switchedOff!: CreationApplication;
    const switchedOffHost = new NarralensHost({
      ...hostOptions(native.root),
      agentApplication: (instance) => switchedOff = new CreationApplication(instance, {
        ...appOptions,
        coverCandidateProductionEnabled: false,
      }),
    });
    await switchedOffHost.listen(0);
    const principal = gateway.auth.issue({
      principal_id: OWNER,
      channel: 'authenticated',
      expires_at: Date.now() + 300000,
    }).principal;
    const switchedOffPrincipal = switchedOff.auth.issue({
      principal_id: OWNER,
      channel: 'authenticated',
      expires_at: Date.now() + 300000,
    }).principal;

    // THE COVER EXECUTION OF THIS RUN: the same Run as the adoption, the cover step.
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
      meta: {idempotency_key: 'cover-gateway-production', correlation_id: 'cover-gateway-production'},
      project_id: native.projectId,
      kind: 'assemble_draft',
      input_refs: [native.draft.script.ref, native.draft.storyboard.ref],
      snapshot_id: native.snapshotId,
      base_revision: native.revision,
      source_digest: native.sourceDigest,
      execution: binding,
      render_spec: null,
    };
    harness = {
      native, gatewayHost, gateway, switchedOffHost, switchedOff, principal,
      switchedOffPrincipal, writeRoot, readRoot, request, binding,
    };
  }, 900000);

  afterAll(async () => {
    await harness?.gatewayHost.close();
    await harness?.switchedOffHost.close();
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
      ['cover_packages', "SELECT COUNT(*) AS n FROM cp_a0_review_request WHERE project_id=? AND review_id LIKE 'cover_pkg_%'"],
    ];
    return harness.native.host.revisions.compose((db) => Object.fromEntries(
      tables.map(([name, sql]) => [name, Number(db.prepare(sql).get(projectId)?.n ?? 0)]),
    ));
  }

  /** Wait for a fact, without synthesizing it. */
  async function waitUntil(predicate: () => boolean, timeoutMs = 120000): Promise<void> {
    const end = Date.now() + timeoutMs;
    while (!predicate() && Date.now() < end) await new Promise<void>((done) => setTimeout(done, 20));
    expect(predicate(), 'the expected fact never arrived').toBe(true);
  }

  /** The Job authority of this Host. */
  function jobs(): PersistentJobStore {
    const store = harness.native.host.jobs;
    if (!(store instanceof PersistentJobStore)) throw new Error('Real persistent Host jobs required');
    return store;
  }

  /** The Job of the cover task of this run: the one the reservation really made. */
  function coverJobId(): string {
    return harness.native.host.revisions.compose((db) => db.prepare(
      "SELECT job_id FROM created_task_input WHERE project_id=? AND step_id='cover' ORDER BY rowid DESC LIMIT 1",
    ).get(harness.native.projectId) as {job_id: string}).job_id;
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

  /** The cover review package of this run, read back from the Host's own rows. */
  function coverPackage(): {package_id: string; body: {
    package_id: string; version: number; input_digest: string; output_digest: string; quality_digest: string;
  }} {
    const row = harness.native.host.revisions.compose((db) => db.prepare(
      "SELECT review_id, artifact_id, artifact_version FROM cp_a0_review_request WHERE project_id=? AND run_id=? AND review_id LIKE 'cover_pkg_%'",
    ).get(harness.native.projectId, harness.binding.run_id) as {review_id: string; artifact_id: string; artifact_version: number} | undefined);
    if (!row) throw new Error('The cover review package was never published');
    const artifact = harness.native.host.revisions.compose((db) => db.prepare(
      'SELECT content_json FROM cp_a0_artifact_version WHERE project_id=? AND artifact_id=? AND version=?',
    ).get(harness.native.projectId, row.artifact_id, row.artifact_version) as {content_json: string} | undefined);
    if (!artifact) throw new Error('The cover review package body is missing');
    const body = JSON.parse(String(artifact.content_json)) as {
      package_id: string; version: number; input_digest: string; output_digest: string; quality_digest: string;
    };
    return {package_id: row.review_id, body};
  }

  /**
   * THE CANDIDATE SET OF THIS RUN.
   *
   * The set has its own identity, and the settlement named it: the cover Job's own
   * receipt carries the `candidate_set_id` of the set the production published. It is
   * NOT the review package's id — the package is a different artifact of the same
   * production — and the private directory of the set is named by the set.
   */
  function coverSetId(): string {
    const row = harness.native.host.revisions.compose((db) => db.prepare(
      'SELECT provider_receipt_json FROM job WHERE job_id=?',
    ).get(coverJobId()) as {provider_receipt_json: string} | undefined);
    if (!row) throw new Error('The cover Job has no settlement receipt');
    const receipt = JSON.parse(String(row.provider_receipt_json)) as {candidate_set_id?: string};
    if (typeof receipt.candidate_set_id !== 'string' || receipt.candidate_set_id.length === 0) {
      throw new Error('The cover settlement named no candidate set');
    }
    return receipt.candidate_set_id;
  }

  /** The candidate set the cover package named, read back from the private roots. */
  async function candidates(): Promise<{candidate_set_id: string; covers: readonly {sha256: string; relative_path: string}[]}> {
    const setId = coverSetId();
    const set = harness.native.host.revisions.compose((db) => db.prepare(
      "SELECT artifact_id FROM cp_a0_artifact_version WHERE project_id=? AND artifact_id=? AND version=1 AND kind='cover'",
    ).get(harness.native.projectId, setId) as {artifact_id: string} | undefined);
    if (!set) throw new Error('The candidate set was never published');
    const read = await readProjectCoverCandidates({
      private_candidate_root: harness.readRoot,
      private_candidate_roots: [harness.readRoot, harness.writeRoot],
      project_id: harness.native.projectId,
      candidate_set_id: setId,
    });
    return {candidate_set_id: setId, covers: read};
  }

  /**
   * THE ACCEPTANCE OF THE COVER CANDIDATE.
   *
   * The decision is taken by a workflow service that carries the PRODUCTION cover
   * decision guard, because a cover decision fails closed without one. The service is
   * assembled here over the fixture's own repository, adoption authority and facts:
   * the decision itself, the confirmation and the run's cover gate are REAL rows.
   */
  async function acceptCover(): Promise<void> {
    const repository = new ProductSqliteRepository(harness.native.host.revisions);
    const authority = new CreativeProjectAuthority(harness.native.app.creation);
    const workflow = new FixedWorkflowService({
      repository,
      adoption: harness.native.draft.adoption,
      facts: {readProjectFacts: async () => ({
        project_id: harness.native.projectId,
        exists: true,
        project_revision: harness.native.revision,
        control_revision: 0,
        source_digest: harness.native.sourceDigest,
        snapshot_id: harness.native.snapshotId,
        rights_authorized: true,
        rights_reason: 'fixture eligibility only; actual assets separately verified',
        capability_available: true,
        capability_fingerprint: 'a'.repeat(64),
        capability_reason: 'fixture producer registration only',
      })},
      reviewDecisionGuard: createCoverDecisionGuard({
        authority,
        repository,
        private_candidate_root: harness.writeRoot,
        adopted_authority: {revisions: harness.native.host.revisions},
      }),
    });
    const pkg = coverPackage();
    const set = await candidates();
    await workflow.decideReview({
      meta: {idempotency_key: 'accept-cover-candidate', correlation_id: 'accept-cover-candidate'},
      project_id: harness.native.projectId,
      run_id: harness.binding.run_id,
      package_id: pkg.package_id,
      package_version: pkg.body.version,
      plan_version: 1,
      input_digest: pkg.body.input_digest,
      output_digest: pkg.body.output_digest,
      quality_digest: pkg.body.quality_digest,
      choice: 'accept',
      impact_id: null,
      // THE CHOSEN IMAGE: the digest of ONE candidate PNG. The trusted confirmation
      // binds exactly this digest, and the adoption only freezes a candidate whose
      // bytes are the ones that were confirmed.
      plan_sha256: set.covers[0]!.sha256,
    }, harness.native.draft.uiCaller);
  }

  it('the guard refuses the cover stage before the reservation when the chapters are not accepted', async () => {
    // THE PRODUCTION IS AUTHORISED HERE (this assembly has a writable purpose root),
    // so the refusal is NOT the production switch: it is the shared guard's OWN
    // prerequisite — the accepted chapter pack this Run has not made yet. The case
    // runs BEFORE the chapters are accepted, and it asserts that the public route
    // writes nothing when it refuses.
    const before = counts();
    let refused: {code?: string} | undefined;
    try {
      await harness.gateway.dispatcher.invoke('task.prepare', {
        ...harness.request,
        meta: {idempotency_key: 'cover-gateway-gate-pending', correlation_id: 'cover-gateway-gate-pending'},
      }, harness.principal);
    } catch (error) {
      refused = error as {code?: string};
    }
    // THE GUARD'S OWN REFUSAL: the step is still waiting for a review decision.
    expect(refused?.code).toBe('RUN_GATE_BLOCKED');
    // ZERO COMMITS: no Job, no task input, no attempt, no candidate, no package.
    expect(counts()).toEqual(before);
  });

  it('the real route reserves, the real worker produces, and the receipt reads back', async () => {
    await acceptChapters();
    const before = counts();

    // THE PUBLIC ROUTE. Not the store: the Gateway's own `task.prepare`.
    const accepted = await harness.gateway.dispatcher.invoke('task.prepare', harness.request, harness.principal);
    expect(accepted.job_id).toBeTruthy();
    expect(accepted.state).toBe('queued');
    expect(accepted.next_actions).toEqual(['poll_job']);
    // THE RESERVATION IS A REAL RESERVATION: a real Job row and a real task input row.
    const afterReserve = counts();
    expect(afterReserve.job).toBe((before.job ?? 0) + 1);
    expect(afterReserve.created_task_input).toBe((before.created_task_input ?? 0) + 1);

    // THE REAL WORKER: it claims the Job under a lease of its own and runs the real
    // cover producer.
    await waitUntil(() => {
      const job = jobs().record(accepted.job_id);
      return job !== undefined && ['succeeded', 'failed', 'attention', 'cancelled'].includes(job.state);
    });
    const job = jobs().record(accepted.job_id)!;
    expect(job.state).toBe('succeeded');

    // THE RECEIPT, READ BACK THROUGH THE PUBLIC ROUTE.
    const receipt = await harness.gateway.dispatcher.invoke(
      'job.read',
      {project_id: harness.native.projectId, job_id: accepted.job_id},
      harness.principal,
    ) as JobReceipt;
    expect(receipt.state).toBe('succeeded');
    // THE NEXT ACTION OF A SETTLED COVER PRODUCTION: the candidates are there to be
    // reviewed. The vocabulary is free-form, so no contract changed.
    expect(receipt.next_actions).toEqual(['review_cover_candidates']);

    // THE PRODUCT: the candidate set and the review package are real rows.
    const set = await candidates();
    expect(set.covers.length).toBe(2);
    const pkg = coverPackage();
    expect(pkg.package_id).toMatch(/^cover_pkg_/);
    // THE MEDIA IS IN THE WRITE ROOT, AND ONLY THERE: the read root was never written
    // into, so the trust surface is exactly the roots the Host was configured with.
    const written = await readdir(join(harness.writeRoot, harness.native.projectId, set.candidate_set_id));
    expect(written.filter((file) => file.endsWith('.png')).length).toBe(2);
    const readRootEntries = await readdir(harness.readRoot);
    expect(readRootEntries).toEqual([]);
  }, 300000);

  it('the production switch off: a new request commits nothing, the old receipt and the old products stay readable', async () => {
    const before = counts();
    // A NEW KEY: the old receipt is a historical answer, and this is a NEW request.
    let refused: {code?: string} | undefined;
    try {
      await harness.switchedOff.dispatcher.invoke('task.prepare', {
        ...harness.request,
        meta: {idempotency_key: 'cover-gateway-switched-off', correlation_id: 'cover-gateway-switched-off'},
      }, harness.switchedOffPrincipal);
    } catch (error) {
      refused = error as {code?: string};
    }
    // THE REFUSAL OF THE SWITCH: the request is refused before the reservation.
    expect(refused?.code).toBe('CAPABILITY_UNAVAILABLE');
    // ZERO COMMITS: no Job, no task input, no attempt, no candidate, no package.
    expect(counts()).toEqual(before);

    // THE OLD RECEIPT IS STILL READABLE through the Host whose switch is off.
    const receipt = await harness.switchedOff.dispatcher.invoke(
      'job.read',
      {project_id: harness.native.projectId, job_id: coverJobId()},
      harness.switchedOffPrincipal,
    ) as JobReceipt;
    expect(receipt.state).toBe('succeeded');
    expect(receipt.next_actions).toEqual(['review_cover_candidates']);

    // THE OLD PRODUCTS ARE STILL READABLE: the candidate set is read back from the
    // private roots with its bytes re-hashed.
    const set = await candidates();
    expect(set.covers.length).toBe(2);
    expect(new Set(set.covers.map((cover) => cover.sha256)).size).toBe(2);
  });

  it('the same key after the cover was accepted replays the original receipt: the key is never split into a packaging', async () => {
    // THE CANDIDATE IS ACCEPTED: the run's cover gate moves, and the Host's own
    // derivation now produces a PACKAGING for this run.
    await acceptCover();
    const before = counts();

    // THE SAME KEY, THE SAME BODY. The run has moved on, and the key must NOT be
    // split into another task: the receipt that already answers it is the answer.
    const replay = await harness.gateway.dispatcher.invoke('task.prepare', harness.request, harness.principal);
    expect(replay.job_id).toBe(coverJobId());
    // THE REPLAY IS THE ORIGINAL JOB'S RECEIPT, not a new one.
    const receipt = await harness.gateway.dispatcher.invoke(
      'job.read',
      {project_id: harness.native.projectId, job_id: coverJobId()},
      harness.principal,
    ) as JobReceipt;
    expect(receipt.state).toBe('succeeded');
    expect(receipt.next_actions).toEqual(['review_cover_candidates']);
    // ZERO NEW WRITES: the key did not become a second task.
    expect(counts()).toEqual(before);
  });

  it('a body that really conflicts with the same key is refused: the replay never hides a conflict', async () => {
    const before = counts();
    let refused: {code?: string} | undefined;
    try {
      await harness.gateway.dispatcher.invoke('task.prepare', {
        ...harness.request,
        // THE SAME KEY, ANOTHER BODY: the key belongs to another task input.
        base_revision: harness.native.revision + 1,
      }, harness.principal);
    } catch (error) {
      refused = error as {code?: string};
    }
    expect(refused?.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(counts()).toEqual(before);
  });

  it('the source read is unavailable: the original receipt still replays as the original Job', async () => {
    const set = await candidates();
    const directory = join(harness.writeRoot, harness.native.projectId, set.candidate_set_id);
    const moved = `${directory}-moved`;
    await rename(directory, moved);
    try {
      // THE READ SIDE REALLY REFUSES: the candidate set is gone from the disk.
      await expect(readProjectCoverCandidates({
        private_candidate_root: harness.readRoot,
        private_candidate_roots: [harness.readRoot, harness.writeRoot],
        project_id: harness.native.projectId,
        candidate_set_id: set.candidate_set_id,
      })).rejects.toBeTruthy();

      // THE RECEIPT THAT ALREADY ANSWERS THIS KEY IS STILL THE ANSWER: the replay is
      // a historical read, and it never depends on the media being readable.
      const replay = await harness.gateway.dispatcher.invoke('task.prepare', harness.request, harness.principal);
      expect(replay.job_id).toBe(coverJobId());
    } finally {
      await rename(moved, directory);
    }
  });
});
