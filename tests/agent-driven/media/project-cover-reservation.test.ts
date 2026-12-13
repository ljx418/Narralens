import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ReviewPart, TaskPrepare } from '../../../src/contracts/agent-driven-types.js';
import type { ExecutionBinding } from '../../../src/contracts/agent-driven-types.js';
import { CreativeProjectAuthority } from '../../../src/host/agent-driven/creative-project-authority.js';
import { createCoverDecisionGuard } from '../../../src/host/media/project-cover-decision-guard.js';
import { reserveProjectCoverTask, reserveAdoptedProjectCoverTask } from '../../../src/host/agent-driven/created-task-cover-reservation.js';
import { CreatedTaskStore, type CreatedTaskPorts } from '../../../src/host/agent-driven/created-task-store.js';
import { ProductSqliteRepository } from '../../../src/host/agent-driven/product-sqlite-repository.js';
import { ProjectCreationStore } from '../../../src/host/projects/project-creation-store.js';
import type { CreatedSourceFact } from '../../../src/host/projects/project-creation-store.js';
import type { ProductTransaction } from '../../../src/host/creative/product-repository.js';
import { RevisionStore } from '../../../src/host/projects/revision-store.js';
import { snapshotIdFor } from '../../../src/host/projects/snapshot-store.js';
import {
  A_STAGE_ACTIONS,
  A_STAGE_GATE_REQUIREMENTS,
  guardExecution,
  readGuardFacts,
} from '../../../src/host/creative/execution-guard.js';
import { creativeInputClosure } from '../../../src/host/creative/creative-closure.js';
import { canonicalDigest, canonicalJson } from '../../../src/host/creative/digest.js';
import { CreativeService } from '../../../src/host/creative/creative-service.js';
import { FixedWorkflowService } from '../../../src/host/creative/fixed-workflow-service.js';
import { coverCandidateId, coverCandidateSetId } from '../../../src/host/media/cover-candidate-media.js';
import {
  projectCoverCandidateSetDigest,
  projectCoverCandidateSetDocument,
} from '../../../src/host/media/project-cover-adoption.js';
import {
  prepareCoverReservationEvidence,
  verifyCoverReservation,
} from '../../../src/host/media/project-cover-reservation.js';
import type { CoverAdoptionBaseline } from '../../../src/host/media/project-cover-adoption-authority.js';
import type { ProjectCoverCandidate } from '../../../src/host/media/project-cover-candidate.js';
import {
  BRIEF,
  fixedClock,
  meta,
  NOW_ISO,
  RELAY_CALLER,
  TestAdoptionAuthority,
  TestFactPort,
  TRUSTED_CALLER,
} from '../product/support/fixtures.js';

/**
 * NL-010 封面预留分支（报告 §5 的第 2 与第 3 项）：同一次写事务 + 候选集权威核验。
 *
 * 本文件只写测试。它跑的是**真实的 SQLite 边界**（真实的 `RevisionStore`、真实的
 * `ProductSqliteRepository`、真实的 `CreatedTaskStore`、真实的工作流服务与真实的可信
 * UI 确认），不是内存替身：受测的是事务、幂等命名空间与权威核验这三件事。
 *
 * 夹具的门（`assertAllowed`）是**夹具 SQL 门**，它不是 owner/Run/rights/FS 证明——真实
 * 守卫的证明在 `created-task-gate.test.ts` 与 Host 层的集成用例里；本文件要证明的是
 * 分支自己的形状：一次写事务、独立的幂等命名空间、原始请求摘要、回放不需要当前候选
 * 也不需要写开关，以及候选集自己的不可变版本被按精确 id+version 权威核验。
 */

const PROJECT = 'project-1';
const ASSET = 'asset-cover-source';
const SOURCE_SHA = '1'.repeat(64);
const LICENSE = { status: 'cleared' as const, label: 'Diagnostic fixture only', commercial_use: true };
const SOURCE = { kind: 'owned' as const, label: 'Diagnostic local source' };
const SET_ID = coverCandidateSetId(PROJECT, ASSET, SOURCE_SHA, [3, 11]);
const PRINCIPAL = TRUSTED_CALLER.principal_id;
const POLICY = { job_kind: 'snapshot_publish', max_attempts: 3 } as const;
/** The committed source digest of the fixture's project. */
const PROJECT_SOURCE_DIGEST = 'b'.repeat(64);
/**
 * The committed snapshot of the fixture's project.
 *
 * Its id is the one PRODUCTION gives a snapshot: the digest of the project and the
 * source digest. A hand-written id would be refused by the adopted baseline before the
 * adoption is even looked for, and the negative controls below would prove nothing
 * about the adoption.
 */
const SNAPSHOT_ID = snapshotIdFor(PROJECT, PROJECT_SOURCE_DIGEST);
const BASE_REVISION = 0;

const STORYBOARD = {
  kind: 'storyboard' as const,
  fps: 30 as const,
  shots: [
    {
      shot_id: 'shot-1',
      paragraph_id: 'p-1',
      asset_id: null,
      duration_frames: 300,
      caption: '城市远景',
      concept_text: '傍晚的城市',
    },
  ],
};

const vectors = JSON.parse(readFileSync('docs/agent-driven-v1/cp-a0/contract-vectors.json', 'utf8')) as {
  vectors: { id: string; value: unknown }[];
};

/** The task request of one run: the public shape, with the run's own identity. */
function taskRequest(h: Host, overrides: Record<string, unknown> = {}): TaskPrepare {
  const base = structuredClone(
    vectors.vectors.find((entry) => entry.id === 'definition:TaskPrepare:valid')!.value,
  ) as TaskPrepare;
  return {
    ...base,
    meta: { idempotency_key: 'cover-task', correlation_id: 'cover-task' },
    project_id: PROJECT,
    snapshot_id: SNAPSHOT_ID,
    base_revision: BASE_REVISION,
    source_digest: PROJECT_SOURCE_DIGEST,
    execution: {
      ...base.execution,
      run_id: h.runId,
      step_id: 'sample',
      attempt: 1,
      input_digest: h.inputDigest,
      run_scope_digest: h.runScopeDigest,
    },
    ...overrides,
  } as TaskPrepare;
}

/**
 * The ADOPTED DRAFT of the fixture's project: the source fact of its committed
 * snapshot.
 *
 * It is the fixture's copy of the fact the project creator writes — the assets of the
 * committed source tree, with their bytes and their rights. The cover candidate was
 * compiled from ONE of those assets, and the reservation proves that inside the write
 * lock: a candidate of another domain, or of other bytes, is refused.
 */
function adoptedFact(mode: 'present' | 'absent' | 'other_bytes' = 'present'): CreatedSourceFact {
  return {
    schema_version: 1,
    roots: ['film.html', 'media/cover.mp4'],
    subtitles: [],
    frame_count: 900,
    fps: { num: 30, den: 1 },
    assets: mode === 'absent' ? [] : [{
      asset_id: ASSET,
      path: 'media/cover.mp4',
      sha256: mode === 'other_bytes' ? 'f'.repeat(64) : SOURCE_SHA,
      bytes: 4096,
      media_type: 'video/mp4',
      duration_frames: 900,
      source: SOURCE,
      license: LICENSE,
    }],
  };
}

function candidateOf(frameIndex: number, sha256: string, bytes: Buffer): ProjectCoverCandidate {
  return {
    cover_id: coverCandidateId(PROJECT, ASSET, frameIndex, sha256),
    candidate_set_id: SET_ID,
    project_id: PROJECT,
    source_asset_id: ASSET,
    source_sha256: SOURCE_SHA,
    frame_index: frameIndex,
    relative_path: `${PROJECT}/${SET_ID}/cover-${frameIndex}.png`,
    media_type: 'image/png',
    sha256,
    bytes: bytes.length,
    width: 160,
    height: 90,
    source: SOURCE,
    license: LICENSE,
    rights_ref: 'rights_cover',
  };
}

function coverBytes(): [Buffer, Buffer] {
  return [Buffer.from('the first cover bytes'), Buffer.from('the second cover bytes')];
}

function candidatesOf(bytes: readonly Buffer[]): ProjectCoverCandidate[] {
  return [
    candidateOf(3, createHash('sha256').update(bytes[0]!).digest('hex'), bytes[0]!),
    candidateOf(11, createHash('sha256').update(bytes[1]!).digest('hex'), bytes[1]!),
  ];
}

/** A private candidate root with the real files and the document that describes them. */
async function candidateRoot(
  candidates: readonly ProjectCoverCandidate[],
  bytes: readonly Buffer[],
): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'cover-reservation-'));
  const directory = join(root, PROJECT, SET_ID);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  for (const [index, candidate] of candidates.entries()) {
    await writeFile(join(root, candidate.relative_path), bytes[index]!, { mode: 0o600 });
  }
  await writeFile(
    join(directory, 'covers.json'),
    `${JSON.stringify({
      format: 'narralens.cover-candidates@1',
      project_id: PROJECT,
      asset_id: ASSET,
      source_sha256: SOURCE_SHA,
      set_id: SET_ID,
      compiled_at: NOW_ISO,
      covers: candidates.map((candidate) => ({
        cover_id: candidate.cover_id,
        project_id: candidate.project_id,
        asset_id: ASSET,
        frame_index: candidate.frame_index,
        media_type: candidate.media_type,
        sha256: candidate.sha256,
        bytes: candidate.bytes,
        width: candidate.width,
        height: candidate.height,
        relative_path: candidate.relative_path,
        source: candidate.source,
        license: candidate.license,
        rights_ref: candidate.rights_ref,
      })),
    }, null, 2)}\n`,
    { mode: 0o600 },
  );
  return root;
}

interface Host {
  readonly revisions: RevisionStore;
  readonly repository: ProductSqliteRepository;
  readonly store: CreatedTaskStore;
  readonly authority: CreativeProjectAuthority;
  readonly runId: string;
  readonly inputDigest: string;
  readonly runScopeDigest: string;
  readonly grantId: string;
  readonly candidates: readonly ProjectCoverCandidate[];
  readonly setDigest: string;
  readonly root: string;
  /**
   * The outcome of the ORDINARY live effect at the cover stage, probed in the fixture
   * while the cover stage was live: `reachable` says whether the ordinary
   * `change.prepare` at the cover stage was guarded and admitted, and `refusal` carries
   * the message of the refusal when it was not.
   */
  readonly liveCoverEffect: { readonly reachable: boolean; readonly refusal: string | null };
  count(table: string): number;
  close(): void;
}

/**
 * The real workflow on the real SQLite boundary, with one accepted, trusted cover.
 *
 * The cover package, the trusted decision, the confirmation and the run's own cover gate
 * are the REAL ones the workbench produces. The candidate set's own immutable artifact
 * version is written by `publishCandidateSet` below, because nothing in production
 * publishes it today (§5 的第 6 项还没有做).
 */
async function host(options: { readonly adopted?: 'present' | 'absent' | 'other_bytes' } = {}): Promise<Host> {
  const directory = await mkdtemp(join(tmpdir(), 'cover-reservation-db-'));
  const revisions = new RevisionStore(join(directory, 'host.sqlite'));
  const creation = new ProjectCreationStore(revisions, () => new Date(NOW_ISO));
  const fact = adoptedFact(options.adopted ?? 'present');
  revisions.compose((db) => {
    db.prepare('INSERT INTO project_state(project_id,revision,updated_at) VALUES(?,0,?)').run(PROJECT, NOW_ISO);
    // THE ADOPTED DRAFT: the committed snapshot, the commit pointer and the source
    // fact of that snapshot. The reservation proves the cover against them inside the
    // write lock, so the fixture has to carry the real ones.
    db.prepare('INSERT INTO snapshot(snapshot_id,project_id,source_digest,engine,created_at) VALUES(?,?,?,?,?)')
      .run(SNAPSHOT_ID, PROJECT, PROJECT_SOURCE_DIGEST, 'openfilm', NOW_ISO);
    db.prepare('INSERT INTO active_commit(project_id,revision,snapshot_id,source_digest,engine,transaction_id,created_at) VALUES(?,?,?,?,?,?,?)')
      .run(PROJECT, BASE_REVISION, SNAPSHOT_ID, PROJECT_SOURCE_DIGEST, 'openfilm', 'txn-fixture', NOW_ISO);
    db.prepare('INSERT INTO created_source_fact(project_id,snapshot_id,fact_json,fact_sha256) VALUES(?,?,?,?)')
      .run(PROJECT, SNAPSHOT_ID, canonicalJson(fact), canonicalDigest(fact));
    db.exec('CREATE TABLE IF NOT EXISTS fixture_cover_gate(project_id TEXT PRIMARY KEY,principal_id TEXT NOT NULL,active INTEGER NOT NULL);'
      + 'CREATE TABLE IF NOT EXISTS fixture_task_link(job_id TEXT PRIMARY KEY REFERENCES job(job_id),tag TEXT NOT NULL);');
    db.prepare('INSERT OR IGNORE INTO fixture_cover_gate(project_id,principal_id,active) VALUES(?,?,1)').run(PROJECT, PRINCIPAL);
  });
  const repository = new ProductSqliteRepository(revisions);
  const creative = new CreativeService({ repository, now: fixedClock });
  // The candidate set is on disk BEFORE the service: the decision seam reads it, so
  // the guard has to know the root from the very first decision.
  const bytes = coverBytes();
  const candidates = candidatesOf(bytes);
  const chosen = candidates[0]!;
  const setDigest = projectCoverCandidateSetDigest(candidates);
  const root = await candidateRoot(candidates, bytes);
  const authority = new CreativeProjectAuthority(creation);
  const service = new FixedWorkflowService({
    repository, adoption: new TestAdoptionAuthority(), facts: new TestFactPort(), now: fixedClock,
    reviewDecisionGuard: createCoverDecisionGuard({
      authority, repository, private_candidate_root: root,
    }),
  });
  const intake = await creative.putIntake(
    { meta: meta('k-intake'), intake_id: null, base_version: 0, brief: BRIEF }, RELAY_CALLER);
  const carrier = BRIEF;
  const styleArtifact = { ref: { id: 'brief-carrier', version: 1, sha256: canonicalDigest(carrier) } };
  await repository.transaction((tx) => {
    tx.put('artifact_version', { project_id: PROJECT, artifact_id: 'brief-carrier', version: 1 }, {
      project_id: PROJECT, artifact_id: 'brief-carrier', version: 1, kind: 'brief', schema_version: 1,
      input_digest: canonicalDigest(BRIEF), content_digest: canonicalDigest(carrier),
      content_json: carrier, input_refs_json: [], created_at: NOW_ISO,
    });
    tx.compareAndSet('artifact_head', { project_id: PROJECT, artifact_id: 'brief-carrier' }, 0,
      { project_id: PROJECT, artifact_id: 'brief-carrier', draft_version: 1 });
  });
  const inputArtifact = await creative.putArtifact(
    { meta: meta('k-input'), project_id: PROJECT, artifact_id: null, base_version: 0,
      input_digest: 'e'.repeat(64), content: STORYBOARD, input_refs: [] }, RELAY_CALLER);
  const inputDigest = await repository.transaction((tx) =>
    canonicalDigest(creativeInputClosure(tx, intake.intake_id, intake.version)));
  const decision = await creative.relayContentDecision(
    { meta: meta('k-relay'), project_id: null, intake_id: intake.intake_id, intake_version: intake.version,
      input_digest: inputDigest, request_id: 'request-1', choice: 'accept_content',
      source: 'driver_relay', source_message_ref: 'message-1' }, RELAY_CALLER);
  const run = await service.prepareRun(
    { meta: meta('k-run'), project_id: PROJECT, intake_decision_id: decision.decision_id,
      template_id: 'local-short-film', template_version: 1, input_refs: [inputArtifact.ref],
      input_digest: inputDigest, style_ref: styleArtifact.ref, content_type: 'short_film' }, RELAY_CALLER);
  const authorization = await service.authorizeRun(
    { meta: meta('k-authorize'), project_id: PROJECT, run_id: run.run_id,
      scope_digest: run.scope_digest, choice: 'authorize' }, TRUSTED_CALLER);
  const grantId = authorization.authorization_id;
  const attempt = async (stepId: string, state: 'succeeded' | 'running' = 'succeeded') => {
    await service.recordStepAttempt(
      { project_id: PROJECT, run_id: run.run_id, plan_version: 1, step_id: stepId, attempt: 1,
        grant_id: grantId, input_digest: inputDigest, state,
        observed_at: NOW_ISO }, TRUSTED_CALLER);
  };
  // The chapters before the cover: the cover gate depends on the accepted chapter pack.
  for (const [step, kind] of [
    ['sample', 'sample'],
    ['first_chapter', 'first_chapter'],
    ['chapters', 'chapter_pack'],
  ] as const) {
    await attempt(step);
    const parts: ReviewPart[] = [
      { kind: 'preview', artifact_ref: { id: `video-${step}`, version: 1, sha256: '6'.repeat(64) }, download_ref: null },
      { kind: 'narration', artifact_ref: { id: `audio-${step}`, version: 1, sha256: '7'.repeat(64) }, download_ref: null },
      { kind: 'subtitles', artifact_ref: { id: `subs-${step}`, version: 1, sha256: '8'.repeat(64) }, download_ref: null },
      { kind: 'shot_summary', artifact_ref: { id: `shots-${step}`, version: 1, sha256: '9'.repeat(64) }, download_ref: null },
      { kind: 'rights_quality', artifact_ref: { id: `rights-${step}`, version: 1, sha256: 'a'.repeat(64) }, download_ref: null },
    ];
    const pack = await service.publishReviewPackage(
      { project_id: PROJECT, run_id: run.run_id, package_id: `accepted-${step}`, kind, chapter_id: 'chapter-1',
        input_digest: inputDigest, output_digest: '4'.repeat(64), quality_digest: '5'.repeat(64),
        parts, source_shot_ids: ['shot-1'], selection_reason: '候选',
        allowed_choices: ['accept', 'changes_requested', 'reject'],
        impact: null, reuse_of_package_id: null, step_id: step, attempt: 1 }, RELAY_CALLER);
    await service.decideReview(
      { meta: meta(`accept-${step}`), project_id: PROJECT, run_id: run.run_id, package_id: pack.package_id,
        package_version: pack.version, plan_version: 1, input_digest: pack.input_digest,
        output_digest: pack.output_digest, quality_digest: pack.quality_digest, choice: 'accept',
        impact_id: null, plan_sha256: null }, TRUSTED_CALLER);
  }
  // The cover package the workbench reviews: its preview part names the candidate set
  // BY REFERENCE — the id is the set's identity and the version is the set's own
  // artifact version.
  await attempt('cover', 'running');
  // THE ORDINARY LIVE EFFECT AT THE COVER STAGE. This is the REAL guard, on the REAL
  // durable facts, at the moment the cover stage is live: the cover worker has started
  // its attempt, the accepted chapter pack has opened the stage, and the run is still
  // running (it does not wait for a decision before there is a decision to wait for).
  // The outcome is a FACT of the fixture, not a claim about a whitelist.
  const liveBinding: ExecutionBinding = {
    run_id: run.run_id, plan_version: 1, step_id: 'cover', attempt: 1,
    input_digest: inputDigest, run_scope_digest: run.scope_digest, authorization_id: grantId,
  };
  const liveFacts = await repository.transaction((tx) => readGuardFacts(
    tx, PROJECT, liveBinding, PRINCIPAL, Math.floor(Date.parse(NOW_ISO) / 1000)));
  let liveCoverEffect = { reachable: true, refusal: null as string | null };
  try {
    guardExecution(liveBinding, { kind: 'action', action: 'change.prepare', stage_id: 'cover' }, liveFacts);
  } catch (error) {
    liveCoverEffect = {
      reachable: false,
      refusal: error instanceof Error ? error.message : String(error),
    };
  }
  const coverPack = await service.publishReviewPackage(
    { project_id: PROJECT, run_id: run.run_id, package_id: 'package-cover', kind: 'cover', chapter_id: null,
      input_digest: inputDigest, output_digest: '7'.repeat(64), quality_digest: '8'.repeat(64),
      parts: [{ kind: 'preview', artifact_ref: { id: SET_ID, version: 1, sha256: setDigest }, download_ref: null }],
      source_shot_ids: ['shot-1'], selection_reason: '封面候选',
      allowed_choices: ['accept', 'changes_requested', 'reject'],
      impact: null, reuse_of_package_id: null, step_id: 'cover', attempt: 1 }, RELAY_CALLER);
  await service.decideReview(
    { meta: meta('k-cover'), project_id: PROJECT, run_id: run.run_id, package_id: coverPack.package_id,
      package_version: coverPack.version, plan_version: 1, input_digest: coverPack.input_digest,
      output_digest: coverPack.output_digest, quality_digest: coverPack.quality_digest, choice: 'accept',
      impact_id: null, plan_sha256: chosen.sha256 }, TRUSTED_CALLER);
  const ports: CreatedTaskPorts = {
    assertAllowed: (db, context) => {
      const gate = db.prepare('SELECT principal_id,active FROM fixture_cover_gate WHERE project_id=?')
        .get(context.request.project_id);
      if (!gate || gate.principal_id !== context.principal_id || gate.active !== 1) {
        throw Error('fixture SQL gate denied');
      }
    },
    bindStep: (db, { task }) => {
      db.prepare('INSERT INTO fixture_task_link(job_id,tag) VALUES(?,?)').run(task.job_id, 'fixture SQL hook only');
    },
    assertPrepared: () => undefined,
  };
  const store = new CreatedTaskStore(revisions, ports, () => new Date(NOW_ISO));
  return {
    revisions, repository, store, authority,
    runId: run.run_id, inputDigest, runScopeDigest: run.scope_digest, grantId,
    candidates, setDigest, root, liveCoverEffect,
    count: (table: string) => revisions.compose((db) => Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n ?? 0)),
    close: () => revisions.close(),
  };
}

/**
 * The candidate set's OWN immutable artifact version: the row the package names.
 *
 * The row is written with raw SQL on purpose: the typed artifact document union
 * (`Brief | Script | Storyboard | ReviewPackage`) has no cover-candidate document, so
 * the producer that will publish this row (§5 的第 6 项) does not exist yet. What is
 * proved here is the VERIFICATION side: the row's kind, its row digest and the digest
 * of its immutable body are read by exact id+version through the project's authority.
 */
function publishCandidateSet(
  h: Host,
  options: { version?: number; kind?: string; content_digest?: string } = {},
): void {
  const version = options.version ?? 1;
  const document = canonicalJson(projectCoverCandidateSetDocument(h.candidates));
  h.revisions.compose((db) => {
    db.prepare('INSERT INTO cp_a0_artifact_version(project_id,artifact_id,version,kind,schema_version,input_digest,content_digest,content_json,input_refs_json,created_at) VALUES(?,?,?,?,1,?,?,?,?,?)')
      .run(PROJECT, SET_ID, version, options.kind ?? 'cover', 'b'.repeat(64),
        options.content_digest ?? h.setDigest, document, '[]', NOW_ISO);
  });
}

/** The run's cover gate moves to another package. */
async function pointCoverGateAt(h: Host, packageId: string): Promise<void> {
  await h.repository.transaction((tx) => {
    const run = tx.get('run', { project_id: PROJECT, run_id: h.runId });
    if (!run) throw Error('no run');
    const gates = run.checkpoint_json.gates.map((gate) =>
      gate.kind === 'cover' ? { ...gate, review_package_id: packageId } : gate);
    tx.put('run', { project_id: PROJECT, run_id: h.runId },
      { ...run, checkpoint_json: { ...run.checkpoint_json, gates } });
  });
}

/** The run's cover gate is removed: the run accepted no cover at all. */
async function removeCoverGate(h: Host): Promise<void> {
  await h.repository.transaction((tx) => {
    const run = tx.get('run', { project_id: PROJECT, run_id: h.runId });
    if (!run) throw Error('no run');
    const gates = run.checkpoint_json.gates.filter((gate) => gate.kind !== 'cover');
    tx.put('run', { project_id: PROJECT, run_id: h.runId },
      { ...run, checkpoint_json: { ...run.checkpoint_json, gates } });
  });
}

/** The run's cover gate names another decision than the one that accepted the package. */
async function nameAnotherDecision(h: Host): Promise<void> {
  await h.repository.transaction((tx) => {
    const run = tx.get('run', { project_id: PROJECT, run_id: h.runId });
    if (!run) throw Error('no run');
    const gates = run.checkpoint_json.gates.map((gate) =>
      gate.kind === 'cover' ? { ...gate, decision_id: 'review-decision-other' } : gate);
    tx.put('run', { project_id: PROJECT, run_id: h.runId },
      { ...run, checkpoint_json: { ...run.checkpoint_json, gates } });
  });
}

/**
 * The project's committed base moves: the cover was reviewed against another one.
 *
 * The revision of the active commit is moved, so the reservation cannot find the base
 * the request names.
 */
function moveCommittedBase(h: Host): void {
  h.revisions.compose((db) => {
    db.prepare('UPDATE active_commit SET revision=revision+1 WHERE project_id=?').run(PROJECT);
  });
}

/**
 * Counts the media pre-reads of the repository.
 *
 * The evidence is prepared with the repository's own transactions, so counting them
 * counts the pre-reads: a replay that answers from the receipt performs NONE of them.
 */
function countPreReads(repository: ProductSqliteRepository): () => number {
  const original = repository.transaction.bind(repository);
  let reads = 0;
  (repository as unknown as { transaction: unknown }).transaction = (...args: unknown[]) => {
    reads += 1;
    return (original as (...values: unknown[]) => unknown)(...args);
  };
  return () => reads;
}

/** The durable rows of one project: what a refusal must leave behind (nothing). */
const DURABLE = ['job', 'job_event', 'outbox', 'created_task_input', 'operation_idempotency', 'fixture_task_link'];

/** The durable rows of this project, as they are now. A refusal must not change them. */
function counts(h: Host): Record<string, number> {
  return Object.fromEntries(DURABLE.map((table) => [table, h.count(table)]));
}

/** The verifier of this branch, joined to the store's live transaction. */
function verifier(h: Host) {
  return (rows: Parameters<ProductSqliteRepository['joinTaskTransaction']>[0], context: {
    readonly request: TaskPrepare; readonly principal_id: string;
    readonly evidence: Awaited<ReturnType<typeof prepareCoverReservationEvidence>>;
  }) => h.repository.joinTaskTransaction(rows, (tx) => verifyCoverReservation({
    authority: h.authority, tx, request: context.request,
    principal_id: context.principal_id, evidence: context.evidence,
  }));
}

describe('the cover reservation: one write transaction and an independent receipt', () => {
  it('writes the frozen cover, the job, the attempt, the event and the receipt in one transaction', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      const request = taskRequest(h);
      const before = counts(h);
      const outcome = await reserveProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: true,
      });
      expect(outcome.replayed).toBe(false);
      // The durable task input carries the frozen cover.
      const row = h.revisions.compose((db) => db.prepare('SELECT request_json FROM created_task_input WHERE job_id=?')
        .get(outcome.task.job_id)) as { request_json: string } | undefined;
      const stored = JSON.parse(String(row?.request_json)) as TaskPrepare;
      expect(stored.cover_binding).toBeTruthy();
      expect(stored.cover_binding!.format).toBe('narralens.project-cover-binding@1');
      expect(stored.cover_binding!.digest).toMatch(/^[a-f0-9]{64}$/);
      // The receipt lives in the COVER's own operation namespace.
      const receipts = h.revisions.compose((db) => db.prepare('SELECT operation_kind,request_digest FROM operation_idempotency WHERE project_id=?')
        .all(PROJECT)) as { operation_kind: string; request_digest: string }[];
      const taskReceipts = receipts.filter((entry) => entry.operation_kind.startsWith('agent.v1:task.prepare'));
      expect(taskReceipts.map((entry) => entry.operation_kind)).toEqual(['agent.v1:task.prepare.cover']);
      // The receipt is matched by the ORIGINAL request digest: the request without the
      // derived binding. The job's own payload digest commits to the derived one.
      const { meta: _meta, cover_binding: _binding, ...facts } = stored;
      expect(taskReceipts[0]!.request_digest).toBe(canonicalDigest({ principal_id: PRINCIPAL, request: facts }));
      const job = h.revisions.readJob(outcome.task.job_id)!;
      expect(job.payload_digest).not.toBe(taskReceipts[0]!.request_digest);
      expect(job.payload_digest).toBe(canonicalDigest({ principal_id: PRINCIPAL, request: { ...facts, cover_binding: stored.cover_binding } }));
      // The step attempt, the event and the outbox row are written by the same write.
      for (const table of DURABLE) expect(h.count(table) - before[table]!, table).toBe(1);
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);

  it('refuses a caller that brings its own cover binding: no Job, no durable row', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      const before = counts(h);
      const request = taskRequest(h, {
        cover_binding: { format: 'narralens.project-cover-binding@1', document: '{}', digest: 'a'.repeat(64) },
      });
      await expect(reserveProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: true,
      })).rejects.toThrow();
      expect(counts(h)).toEqual(before);
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);
});

describe('the cover reservation: the pointer and the candidate set are verified inside the transaction', () => {
  it('refuses a package pointer that moved after the evidence was prepared, and writes nothing', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      const request = taskRequest(h);
      const before = counts(h);
      // The evidence is prepared OUTSIDE the write lock: the run's cover gate names
      // the accepted package and the candidates are read back from the private root.
      const evidence = await prepareCoverReservationEvidence({
        repository: h.repository, project_id: PROJECT, run_id: h.runId,
        private_candidate_root: h.root, may_issue: true,
      });
      expect(evidence.package_id).toBe('package-cover');
      expect(evidence.candidates).toHaveLength(2);
      // The run points at another package now.
      await pointCoverGateAt(h, 'package-other');
      await expect((async () => h.store.reserveCover({
        request, principal_id: PRINCIPAL, policy: POLICY, evidence, verify: verifier(h),
      }))()).rejects.toThrow(/another cover package/);
      expect(counts(h)).toEqual(before);
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);

  it('refuses a candidate set whose own immutable version is missing, and writes nothing', async () => {
    const h = await host();
    try {
      // The candidate set's artifact version is NOT published: the package names a
      // version that has no row in this project.
      const request = taskRequest(h);
      const before = counts(h);
      await expect(reserveProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: true,
      })).rejects.toMatchObject({ code: 'NOT_FOUND' });
      expect(counts(h)).toEqual(before);
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);

  it('refuses a candidate set whose own immutable version is not the recorded one, and writes nothing', async () => {
    const h = await host();
    try {
      // The row exists at another version: the exact id+version the package names has
      // no row.
      publishCandidateSet(h, { version: 7 });
      const request = taskRequest(h);
      const before = counts(h);
      await expect(reserveProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: true,
      })).rejects.toMatchObject({ code: 'NOT_FOUND' });
      expect(counts(h)).toEqual(before);
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);

  it('refuses a candidate set whose row digest differs from the recorded digest, and writes nothing', async () => {
    const h = await host();
    try {
      publishCandidateSet(h, { content_digest: 'c'.repeat(64) });
      const request = taskRequest(h);
      const before = counts(h);
      await expect(reserveProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: true,
      })).rejects.toMatchObject({ code: 'REVIEW_STALE' });
      expect(counts(h)).toEqual(before);
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);

  it('refuses a candidate set whose row is not a cover artifact of this project, and writes nothing', async () => {
    const h = await host();
    try {
      publishCandidateSet(h, { kind: 'storyboard' });
      const request = taskRequest(h);
      const before = counts(h);
      await expect(reserveProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: true,
      })).rejects.toMatchObject({ code: 'NOT_FOUND' });
      expect(counts(h)).toEqual(before);
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);

  it('refuses a candidate set whose bytes on disk are not the bytes the set named, and writes nothing', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      // The compiled bytes are replaced after the review: the set no longer hashes to
      // the digest the immutable package body binds.
      await writeFile(join(h.root, PROJECT, SET_ID, 'cover-3.png'), Buffer.from('other bytes'), { mode: 0o600 });
      const request = taskRequest(h);
      const before = counts(h);
      await expect(reserveProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: true,
      })).rejects.toThrow();
      expect(counts(h)).toEqual(before);
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);
});

describe('the cover reservation: the replay reads the persisted task back', () => {
  it('replays the exact receipt without the current candidate and without the write switch', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      const request = taskRequest(h);
      const before = counts(h);
      const first = await reserveProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: true,
      });
      expect(first.replayed).toBe(false);
      // The candidates are gone and the issuing is stopped: neither is needed to
      // replay the reservation that was already made.
      await rm(h.root, { recursive: true, force: true });
      const replay = await reserveProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: false,
      });
      expect(replay.replayed).toBe(true);
      expect(replay.task.job_id).toBe(first.task.job_id);
      expect(replay.task.accepted).toEqual(first.task.accepted);
      // The frozen cover of the first reservation is still the one the task carries.
      expect(replay.task.request.cover_binding).toEqual(first.task.request.cover_binding);
      for (const table of DURABLE) expect(h.count(table) - before[table]!, table).toBe(1);
    } finally {
      h.close();
    }
  }, 120000);

  it('refuses another owner under the same key, and writes nothing', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      const request = taskRequest(h);
      await reserveProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: true,
      });
      await expect(reserveProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: 'human-2',
        policy: POLICY, private_candidate_root: h.root, may_issue: false,
      })).rejects.toThrow();
      expect(h.count('job')).toBe(1);
      expect(h.count('created_task_input')).toBe(1);
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);
});

describe('the cover reservation: a dedicated creation is refused, and writes nothing', () => {
  it('refuses a dedicated cover creation when the Host may not issue one, and writes nothing', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      const request = taskRequest(h);
      const before = counts(h);
      const attempts = h.count('cp_a0_step_attempt');
      await expect(reserveProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: false,
      })).rejects.toMatchObject({
        code: 'CAPABILITY_UNAVAILABLE',
        message: 'The Host may not issue a cover binding.',
      });
      // ZERO Job, ZERO idempotency key, ZERO execution attempt: the refusal happens
      // inside the transaction, before the first row is written.
      expect(counts(h)).toEqual(before);
      expect(h.count('cp_a0_step_attempt')).toBe(attempts);
      // The key was NOT spent: the very same request creates the cover afterwards.
      const after = await reserveProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: true,
      });
      expect(after.replayed).toBe(false);
      expect(after.task.request.cover_binding).toBeTruthy();
      // And the receipt is the cover's own receipt: one key, one operation.
      const receipts = h.revisions.compose((db) => db.prepare('SELECT operation_kind FROM operation_idempotency WHERE project_id=?')
        .all(PROJECT)) as { operation_kind: string }[];
      const taskReceipts = receipts.filter((entry) => entry.operation_kind.startsWith('agent.v1:task.prepare'));
      expect(taskReceipts.map((entry) => entry.operation_kind)).toEqual(['agent.v1:task.prepare.cover']);
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);

  it('refuses a dedicated cover creation when the run accepted no cover, and writes nothing', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      // The run accepted no cover: the cover gate is not there any more.
      await removeCoverGate(h);
      const request = taskRequest(h);
      const before = counts(h);
      const attempts = h.count('cp_a0_step_attempt');
      await expect(reserveProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: true,
      })).rejects.toMatchObject({
        code: 'RUN_GATE_BLOCKED',
        message: 'The run accepted no cover.',
      });
      // ZERO Job, ZERO idempotency key, ZERO execution attempt.
      expect(counts(h)).toEqual(before);
      expect(h.count('cp_a0_step_attempt')).toBe(attempts);
      // The key was NOT spent either: the receipt of the cover operation is not there.
      const receipts = h.revisions.compose((db) => db.prepare('SELECT operation_kind FROM operation_idempotency WHERE project_id=?')
        .all(PROJECT)) as { operation_kind: string }[];
      expect(receipts.filter((entry) => entry.operation_kind.startsWith('agent.v1:task.prepare'))).toEqual([]);
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);

  it('leaves the ordinary no-cover reservation untouched after a refused cover creation', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      const request = taskRequest(h);
      await expect(reserveProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: false,
      })).rejects.toMatchObject({ code: 'CAPABILITY_UNAVAILABLE' });
      // The ordinary, no-cover reservation is a DIFFERENT operation: it is not refused
      // and it carries no cover binding.
      const ordinary = h.store.reserve(request, PRINCIPAL, POLICY);
      expect(ordinary.replayed).toBe(false);
      expect(ordinary.task.request.cover_binding).toBeUndefined();
      const row = h.revisions.compose((db) => db.prepare('SELECT request_json FROM created_task_input WHERE job_id=?')
        .get(ordinary.task.job_id)) as { request_json: string } | undefined;
      expect((JSON.parse(String(row?.request_json)) as TaskPrepare).cover_binding).toBeUndefined();
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);

  it('keeps the ordinary reservation in its own namespace: the same key is a different operation', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      const request = taskRequest(h);
      const cover = await reserveProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: true,
      });
      // The ordinary reservation under the SAME key is not a replay of the cover task:
      // it is a different operation with its own receipt.
      const ordinary = h.store.reserve(
        { ...request, execution: { ...request.execution, attempt: 2 } } as TaskPrepare, PRINCIPAL, POLICY);
      expect(ordinary.replayed).toBe(false);
      expect(ordinary.task.job_id).not.toBe(cover.task.job_id);
      const receipts = h.revisions.compose((db) => db.prepare('SELECT operation_kind FROM operation_idempotency WHERE project_id=?')
        .all(PROJECT)) as { operation_kind: string }[];
      expect(receipts.map((entry) => entry.operation_kind).filter((kind) => kind.startsWith('agent.v1:task.prepare')).sort())
        .toEqual(['agent.v1:task.prepare', 'agent.v1:task.prepare.cover']);
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);
});

describe('the cover reservation: the replay is answered before any media pre-read', () => {
  it('replays a reservation whose candidate is gone, with the write switch on, and reads no media', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      const request = taskRequest(h);
      const first = await reserveProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: true,
      });
      expect(first.replayed).toBe(false);
      // The candidates are gone: the set cannot be read back any more.
      await rm(h.root, { recursive: true, force: true });
      // The write switch is ON: the derivation could run, and the derivation would have
      // to read the media. The replay does not: it is answered from the receipt.
      const reads = countPreReads(h.repository);
      const replay = await reserveProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: true,
      });
      expect(replay.replayed).toBe(true);
      expect(replay.task.job_id).toBe(first.task.job_id);
      expect(replay.task.accepted).toEqual(first.task.accepted);
      // The frozen cover of the first reservation is still the one the task carries.
      expect(replay.task.request.cover_binding).toEqual(first.task.request.cover_binding);
      // ATTRIBUTION: the replay performed NO media pre-read at all.
      expect(reads()).toBe(0);
    } finally {
      h.close();
    }
  }, 120000);
});

describe('the cover reservation: the adopted draft is verified inside the write lock', () => {
  it('refuses a cover whose source is not an asset of the adopted draft, and writes nothing', async () => {
    const h = await host({ adopted: 'absent' });
    try {
      publishCandidateSet(h);
      const request = taskRequest(h);
      const before = counts(h);
      await expect(reserveProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: true,
      })).rejects.toMatchObject({
        code: 'REVIEW_STALE',
        message: 'The cover source is not an asset of the adopted draft.',
      });
      expect(counts(h)).toEqual(before);
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);

  it('refuses a cover whose source bytes are not the bytes of the adopted draft, and writes nothing', async () => {
    const h = await host({ adopted: 'other_bytes' });
    try {
      publishCandidateSet(h);
      const request = taskRequest(h);
      const before = counts(h);
      await expect(reserveProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: true,
      })).rejects.toMatchObject({
        code: 'REVIEW_STALE',
        message: 'The cover source is not the bytes of the adopted draft.',
      });
      expect(counts(h)).toEqual(before);
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);

  it('refuses a baseline that moved after the cover was reviewed, and writes nothing', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      const request = taskRequest(h);
      const before = counts(h);
      // The project's committed base moved: the cover was reviewed against another one.
      moveCommittedBase(h);
      await expect(reserveProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: true,
      })).rejects.toMatchObject({
        code: 'REVISION_CONFLICT',
        message: 'The committed project base is unavailable or changed',
      });
      expect(counts(h)).toEqual(before);
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);

  it('refuses a gate that names another decision, and writes nothing', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      const request = taskRequest(h);
      const before = counts(h);
      // The gate names a decision that did not accept the package it points at.
      await nameAnotherDecision(h);
      await expect(reserveProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: true,
      })).rejects.toMatchObject({
        code: 'REVIEW_STALE',
        message: 'The cover gate names another decision.',
      });
      expect(counts(h)).toEqual(before);
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);
});

describe('the cover stage: the live change.prepare guard has no proof at the reservation end', () => {
  it('refuses the narrow change.prepare effect for the cover attempt: no prepared source proves it', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      // The cover stage's own whitelist DOES allow change.prepare, and its
      // prerequisite (the accepted chapter_pack gate) is satisfied by this fixture.
      expect(A_STAGE_ACTIONS.cover).toContain('change.prepare');
      expect(A_STAGE_ACTIONS.cover).not.toContain('clip.prepare');
      expect(A_STAGE_GATE_REQUIREMENTS.cover).toEqual(['chapter_pack']);
      // The narrow effect that change.prepare uses additionally demands the
      // COMPLETED prepared source whose execution IS this binding - and the cover
      // attempt has none: the only producer of a run-scoped prepared source
      // registers the assemble_draft task's OWN execution, and an assemble_draft
      // task cannot be reserved at the cover stage, because the stage does not
      // allow clip.prepare.
      const binding = { ...taskRequest(h).execution, step_id: 'cover', attempt: 1, authorization_id: h.grantId };
      const facts = await h.repository.transaction((tx) => readGuardFacts(
        tx, PROJECT, binding, PRINCIPAL, Math.floor(Date.parse(NOW_ISO) / 1000)));
      expect(() => guardExecution(binding, {
        kind: 'review_impact_prepare',
        prepared_source_id: `ps_${'a'.repeat(60)}`,
        prepared_job_id: 'job-cover-probe',
        fact_digest: 'b'.repeat(64),
      }, facts)).toThrow(/The completed prepared source was not proved/);
      // THE ORDINARY LIVE EFFECT IS REACHABLE. The fixture guarded the ordinary
      // `change.prepare` at the cover stage while the stage was live — with the real
      // guard, on the real durable facts — and the outcome is recorded there: the
      // dedicated cover entry later stands on a live predecessor, it does not open a
      // route of its own.
      expect(h.liveCoverEffect).toEqual({ reachable: true, refusal: null });
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);
});

describe('the dedicated cover creation: the adopted authority, the external binding and the replay', () => {
  /**
   * A baseline the caller CLAIMS.
   *
   * The fixture's project has a committed source and a geometry, and NO adoption at
   * all: the baseline below is not proved by anything. It is here so that the refusal
   * is reached; the authority re-reads the adoption itself and refuses.
   */
  function claimedBaseline(h: Host): CoverAdoptionBaseline {
    return {
      project_id: PROJECT, transaction_id: 'txn-fixture', revision: BASE_REVISION, snapshot_id: SNAPSHOT_ID,
      source_digest: PROJECT_SOURCE_DIGEST, prepared_source_id: 'ps_fixture', impact_id: 'imp_fixture',
      approval_id: 'approval_fixture', plan_sha256: '1'.repeat(64), facts_digest: '1'.repeat(64),
      producer_execution: {
        run_id: h.runId, plan_version: 1, step_id: 'cover', attempt: 1,
        input_digest: h.inputDigest, run_scope_digest: h.runScopeDigest, authorization_id: h.grantId,
      },
    };
  }

  it('refuses a project whose committed source has geometry but no adoption, and writes nothing', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      const request = taskRequest(h);
      const before = counts(h);
      // The draft's FIRST counterexample: a committed source with a valid geometry is
      // NOT an adopted source. The dedicated creation refuses it and writes nothing.
      await expect(reserveAdoptedProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: true, adopted_baseline: claimedBaseline(h),
      })).rejects.toMatchObject({
        code: 'CAPABILITY_UNAVAILABLE',
        message: 'The committed source has no adoption; a created-source fact is not an adoption.',
      });
      expect(counts(h)).toEqual(before);
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);

  it('refuses a caller that brings its own cover binding BEFORE the receipt is read', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      const request = taskRequest(h);
      const first = await reserveProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: true,
      });
      expect(first.replayed).toBe(false);
      const before = counts(h);
      const binding = { format: 'narralens.project-cover-binding@1', document: '{}', digest: 'a'.repeat(64) };
      // The same key, the same facts and a binding of its own: the binding's refusal.
      const bound = taskRequest(h, { cover_binding: binding });
      await expect(reserveProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request: bound, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: true,
      })).rejects.toMatchObject({
        code: 'INVALID_REQUEST',
        message: 'The cover binding is derived by the Host, never requested',
      });
      // Another request under the same key AND a binding: the receipt would answer
      // IDEMPOTENCY_CONFLICT, and it does not. The receipt was never read.
      const other = taskRequest(h, { snapshot_id: 'snap-cover-other', cover_binding: binding });
      await expect(reserveProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request: other, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: true,
      })).rejects.toMatchObject({
        code: 'INVALID_REQUEST',
        message: 'The cover binding is derived by the Host, never requested',
      });
      // Zero new: no Job, no attempt, no event, no receipt.
      expect(counts(h)).toEqual(before);
      // Removing the field returns the ORIGINAL Job.
      const replay = await reserveProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: true,
      });
      expect(replay.replayed).toBe(true);
      expect(replay.task.job_id).toBe(first.task.job_id);
      expect(replay.task.request.cover_binding).toEqual(first.task.request.cover_binding);
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);

  it('replays the stored cover Job with zero pre-read, even when the adoption is gone', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      const request = taskRequest(h);
      const first = await reserveProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: true,
      });
      // The candidates are gone, the issuing is stopped, and the project has no
      // adoption: the exact replay needs none of the three.
      await rm(h.root, { recursive: true, force: true });
      const reads = countPreReads(h.repository);
      const replay = await reserveAdoptedProjectCoverTask({
        tasks: h.store, repository: h.repository, authority: h.authority, request, principal_id: PRINCIPAL,
        policy: POLICY, private_candidate_root: h.root, may_issue: false, adopted_baseline: claimedBaseline(h),
      });
      expect(replay.replayed).toBe(true);
      expect(replay.task.job_id).toBe(first.task.job_id);
      expect(replay.task.accepted).toEqual(first.task.accepted);
      // The frozen cover of the first reservation is the one the task carries.
      expect(replay.task.request.cover_binding).toEqual(first.task.request.cover_binding);
      // ATTRIBUTION: the replay performed NO media pre-read at all.
      expect(reads()).toBe(0);
    } finally {
      h.close();
    }
  }, 120000);
});
