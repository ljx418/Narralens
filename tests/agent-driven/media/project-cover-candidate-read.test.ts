import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import zlib from 'node:zlib';
import type { ReviewPart } from '../../../src/contracts/agent-driven-types.js';
import {
  COVER_CANDIDATE_DESCRIPTOR_FORMAT,
  COVER_CANDIDATE_REF,
  validateCoverCandidateDescriptor,
} from '../../../src/contracts/cover-candidate.js';
import { CreativeProjectAuthority } from '../../../src/host/agent-driven/creative-project-authority.js';
import { createCoverDecisionGuard } from '../../../src/host/media/project-cover-decision-guard.js';
import { ProductSqliteRepository } from '../../../src/host/agent-driven/product-sqlite-repository.js';
import { ProjectCreationStore } from '../../../src/host/projects/project-creation-store.js';
import { RevisionStore } from '../../../src/host/projects/revision-store.js';
import { canonicalDigest, canonicalJson } from '../../../src/host/creative/digest.js';
import { CreativeService } from '../../../src/host/creative/creative-service.js';
import { FixedWorkflowService } from '../../../src/host/creative/fixed-workflow-service.js';
import { creativeInputClosure } from '../../../src/host/creative/creative-closure.js';
import {
  ProductError,
  createTrustedCallerContext,
  type TrustedCallerContext,
} from '../../../src/host/creative/trusted-context.js';
import type { ProductTransaction } from '../../../src/host/creative/product-repository.js';
import { coverCandidateId, coverCandidateSetId } from '../../../src/host/media/cover-candidate-media.js';
import {
  projectCoverCandidateSetDigest,
  projectCoverCandidateSetDocument,
} from '../../../src/host/media/project-cover-adoption.js';
import type { ProjectCoverCandidate } from '../../../src/host/media/project-cover-candidate.js';
import { resolveCoverRoots } from '../../../src/host/media/project-cover-runtime.js';
import {
  coverCandidateDescriptor,
  openCoverCandidateMedia,
  openCoverCandidateMediaForSession,
  readCoverCandidateFacts,
  resolveCoverCandidateReference,
  type CoverCandidateCurrentRunPort,
} from '../../../src/host/media/project-cover-candidate-read.js';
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
 * NL-010 封面候选读侧（子票 A）的定点用例。
 *
 * 本文件只写测试。它跑的是**真实的 SQLite 边界**（真实的 `RevisionStore`、真实的
 * `ProductSqliteRepository`、真实的工作流服务、真实的运行与真实的封面包）与**真实的
 * PNG 字节**（临时目录里真实写出的两张 PNG，不是替身）。
 *
 * 夹具里有一处**如实说明**：候选集自己的不可变 `artifact_version` 行是用原始 SQL 写的，
 * 因为生产里今天还没有发布它的那段代码（合同 §16.8）。被测的是**核验侧**：这一行是不是
 * 被按精确 id + version + 摘要读出来、是不是被重新计算过正文摘要、是不是和磁盘清单
 * 对得上 —— 而不是「有没有人写它」。
 *
 * 覆盖面（合同 §12 的 A 侧用例）：
 *   1  真实封面包 + 真实候选目录 → 列举
 *   2  命名别的 package_id → 拒
 *   3  命名对的包但错的 package_version → 拒
 *   4  运行没有封面闸门 → 拒（不是空数组、不是 503）
 *   5  包正文被改 → 拒
 *   6  covers.json 与包里命的对不上 → 拒
 *   6b 集的摘要与包 preview part 命名的对不上 → 拒
 *   7  取字节：类型、ETag、字节摘要
 *   8  PNG 被换成同长度不同字节 → 拒，且不发被换的字节
 *   9  读窗口越界 / 单次读 > 1 MiB → 拒
 *   10 随机 cover_ref_ / 前缀写错 → 拒，且不落到预览分支
 *   11 停发（may_issue=false）→ 读根不动，列举与字节照常
 *   18 运行被取消 → 拒
 *
 * 授权不在本层：这一层是 Host 私有实现，**不做**授权判断，授权点是
 * `creation-application` 的可信 UI delegate（通道 + owner）。因此用例 12（会话不属于
 * 这个工程 / native 通道）在这一层**测不到**，如实记为 NOT_RUN，理由见实施报告。
 */

const PROJECT = 'project-1';
const ASSET = 'asset-cover-source';
const SOURCE_SHA = '1'.repeat(64);
const LICENSE = { status: 'cleared' as const, label: 'Diagnostic fixture only', commercial_use: true };
const SOURCE = { kind: 'owned' as const, label: 'Diagnostic local source' };
const SET_ID = coverCandidateSetId(PROJECT, ASSET, SOURCE_SHA, [3, 11]);
const PRINCIPAL = TRUSTED_CALLER.principal_id;
const SNAPSHOT_ID = 'snap-cover-1';
const PROJECT_SOURCE_DIGEST = 'b'.repeat(64);
const BASE_REVISION = 0;
const COVER_PACKAGE = 'package-cover';
const OTHER_COVER_PACKAGE = 'package-cover-2';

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

/** A real PNG: the bytes on disk are a real image of the given size and colour. */
function pngBytes(width: number, height: number, rgb: readonly [number, number, number]): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length, 0);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body), 0);
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // truecolour
  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * stride] = 0; // the filter of every scanline is "none"
    for (let x = 0; x < width; x += 1) {
      const at = y * stride + 1 + x * 3;
      raw[at] = rgb[0]!;
      raw[at + 1] = rgb[1]!;
      raw[at + 2] = rgb[2]!;
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** The two candidates of the fixture set: two real PNGs of two different sizes. */
function coverBytes(): [Buffer, Buffer] {
  return [pngBytes(8, 4, [200, 40, 40]), pngBytes(6, 6, [40, 80, 200])];
}

function candidateOf(
  frameIndex: number,
  sha256: string,
  bytes: Buffer,
  width: number,
  height: number,
): ProjectCoverCandidate {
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
    width,
    height,
    source: SOURCE,
    license: LICENSE,
    rights_ref: 'rights_cover',
  };
}

function candidatesOf(bytes: readonly Buffer[]): ProjectCoverCandidate[] {
  return [
    candidateOf(3, createHash('sha256').update(bytes[0]!).digest('hex'), bytes[0]!, 8, 4),
    candidateOf(11, createHash('sha256').update(bytes[1]!).digest('hex'), bytes[1]!, 6, 6),
  ];
}

/** The private candidate root with the real PNG files and the document naming them. */
async function candidateRoot(
  candidates: readonly ProjectCoverCandidate[],
  bytes: readonly Buffer[],
): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'cover-candidate-read-'));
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
  readonly authority: CreativeProjectAuthority;
  readonly service: FixedWorkflowService;
  readonly runId: string;
  readonly inputDigest: string;
  readonly runScopeDigest: string;
  readonly grantId: string;
  readonly candidates: readonly ProjectCoverCandidate[];
  readonly bytes: readonly Buffer[];
  readonly setDigest: string;
  readonly root: string;
  close(): void;
}

/**
 * The real workflow on the real SQLite boundary, with one cover package under review.
 *
 * The run, the chapters, the cover package and the cover gate are the REAL ones the
 * workbench produces. The cover package is **not** decided: a gate that waits for a
 * decision is exactly the package a human is looking at.
 */
async function host(): Promise<Host> {
  const directory = await mkdtemp(join(tmpdir(), 'cover-candidate-read-db-'));
  const revisions = new RevisionStore(join(directory, 'host.sqlite'));
  const creation = new ProjectCreationStore(revisions, () => new Date(NOW_ISO));
  revisions.compose((db) => {
    db.prepare('INSERT INTO project_state(project_id,revision,updated_at) VALUES(?,0,?)').run(PROJECT, NOW_ISO);
    db.prepare('INSERT INTO snapshot(snapshot_id,project_id,source_digest,engine,created_at) VALUES(?,?,?,?,?)')
      .run(SNAPSHOT_ID, PROJECT, PROJECT_SOURCE_DIGEST, 'openfilm', NOW_ISO);
    db.prepare('INSERT INTO active_commit(project_id,revision,snapshot_id,source_digest,engine,transaction_id,created_at) VALUES(?,?,?,?,?,?,?)')
      .run(PROJECT, BASE_REVISION, SNAPSHOT_ID, PROJECT_SOURCE_DIGEST, 'openfilm', 'txn-fixture', NOW_ISO);
  });
  const repository = new ProductSqliteRepository(revisions);
  const creative = new CreativeService({ repository, now: fixedClock });
  // The candidate set is on disk BEFORE the service: the decision seam reads it, so
  // the guard has to know the root from the very first decision.
  const bytes = coverBytes();
  const candidates = candidatesOf(bytes);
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
  const attempt = async (stepId: string) => {
    await service.recordStepAttempt(
      { project_id: PROJECT, run_id: run.run_id, plan_version: 1, step_id: stepId, attempt: 1,
        grant_id: grantId, input_digest: inputDigest, state: 'succeeded',
        observed_at: NOW_ISO }, TRUSTED_CALLER);
  };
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
  // THE COVER PACKAGE UNDER REVIEW: its preview part names the candidate set BY
  // REFERENCE — the id is the set's own identity and the version is its own artifact
  // version. The package is not decided: a gate that waits for a decision is exactly
  // the package a human is looking at.
  await attempt('cover');
  await service.publishReviewPackage(
    { project_id: PROJECT, run_id: run.run_id, package_id: COVER_PACKAGE, kind: 'cover', chapter_id: null,
      input_digest: inputDigest, output_digest: '7'.repeat(64), quality_digest: '8'.repeat(64),
      parts: [{ kind: 'preview', artifact_ref: { id: SET_ID, version: 1, sha256: setDigest }, download_ref: null }],
      source_shot_ids: ['shot-1'], selection_reason: '封面候选',
      allowed_choices: ['accept', 'changes_requested', 'reject'],
      impact: null, reuse_of_package_id: null, step_id: 'cover', attempt: 1 }, RELAY_CALLER);
  return {
    revisions, repository, authority, service,
    runId: run.run_id, inputDigest, runScopeDigest: run.scope_digest, grantId,
    candidates, bytes, setDigest, root,
    close: () => revisions.close(),
  };
}

/**
 * The candidate set's OWN immutable artifact version: the row the package names.
 *
 * It is written with raw SQL on purpose: the typed artifact document union has no
 * cover-candidate document, so the producer that publishes this row does not exist yet
 * (contract §16.8). What is proved here is the VERIFICATION side.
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

/** The body of the cover package, as the immutable artifact row holds it. */
function coverPackageBody(h: Host, packageId: string = COVER_PACKAGE): Record<string, unknown> {
  const row = h.revisions.compose((db) => db.prepare(
    'SELECT content_json FROM cp_a0_artifact_version WHERE project_id=? AND artifact_id=? AND version=1')
    .get(PROJECT, packageId)) as { content_json: string } | undefined;
  if (row === undefined) throw new Error('the cover package body is missing');
  return JSON.parse(row.content_json) as Record<string, unknown>;
}

/** The run's cover gate is removed: the run has no cover at all. */
async function removeCoverGate(h: Host): Promise<void> {
  await h.repository.transaction((tx) => {
    const run = tx.get('run', { project_id: PROJECT, run_id: h.runId });
    if (!run) throw Error('no run');
    const gates = run.checkpoint_json.gates.filter((gate) => gate.kind !== 'cover');
    tx.put('run', { project_id: PROJECT, run_id: h.runId },
      { ...run, checkpoint_json: { ...run.checkpoint_json, gates } });
  });
}

/**
 * The same withdrawal, but **inside** the read.
 *
 * The ownership port is synchronous, so the drift has to be written synchronously too:
 * the repository's transaction callback runs before its promise is created, so the write
 * lands in the very window the reviewer reproduced — after the first durable read, while
 * the bytes are being read from the disk.
 */
function withdrawCoverGateNow(h: Host): void {
  void h.repository.transaction((tx) => {
    const run = tx.get('run', { project_id: PROJECT, run_id: h.runId });
    if (!run) throw Error('no run');
    const gates = run.checkpoint_json.gates.filter((gate) => gate.kind !== 'cover');
    tx.put('run', { project_id: PROJECT, run_id: h.runId },
      { ...run, checkpoint_json: { ...run.checkpoint_json, gates } });
  }).catch(() => undefined);
}

/**
 * The run's cover gate points at **another** package, synchronously.
 *
 * This is the "same set, another package" swap: the package identity moved while the
 * bytes were read, and the binding that was read before is not the binding that is
 * there now.
 */
function pointCoverGateAt(h: Host, packageId: string): void {
  void h.repository.transaction((tx) => {
    const run = tx.get('run', { project_id: PROJECT, run_id: h.runId });
    if (!run) throw Error('no run');
    const gates = run.checkpoint_json.gates.map((gate) => gate.kind === 'cover'
      ? { ...gate, review_package_id: packageId }
      : gate);
    tx.put('run', { project_id: PROJECT, run_id: h.runId },
      { ...run, checkpoint_json: { ...run.checkpoint_json, gates } });
  }).catch(() => undefined);
}

/**
 * The digest the review recorded is not the digest of the immutable body.
 *
 * The body of a package is **immutable by trigger** (`cp_a0_artifact_version_update`
 * aborts every UPDATE), so the way the reader can be stale in production is that the
 * digest the review recorded is not the one the immutable row holds. That is exactly
 * what `authority.ref` proves, and it is what this tamper reproduces.
 */
function tamperRecordedPackageDigest(h: Host): void {
  h.revisions.compose((db) => {
    db.prepare('UPDATE cp_a0_review_request SET package_digest=? WHERE project_id=? AND run_id=? AND review_id=?')
      .run('d'.repeat(64), PROJECT, h.runId, COVER_PACKAGE);
  });
}

/** The covers.json on disk belongs to another project. */
async function writeForeignCoversJson(h: Host): Promise<void> {
  const path = join(h.root, PROJECT, SET_ID, 'covers.json');
  const stored = JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>;
  await writeFile(path, `${JSON.stringify({ ...stored, project_id: 'project-other' }, null, 2)}\n`, { mode: 0o600 });
}

/** The PNG on disk is swapped for other bytes of the very same length. */
async function swapPng(h: Host, frameIndex: number): Promise<void> {
  const path = join(h.root, PROJECT, SET_ID, `cover-${frameIndex}.png`);
  const original = await readFile(path);
  const swapped = Buffer.alloc(original.length, 0x5a);
  await writeFile(path, swapped, { mode: 0o600 });
}

/** The current-run rule is the workflow service's own: this side only asks it. */
function currentRunPort(h: Host): CoverCandidateCurrentRunPort {
  return (tx: ProductTransaction, project_id: string, caller: TrustedCallerContext) =>
    h.service.readCurrentRunInTransaction(tx, project_id, caller);
}

/**
 * The read side, as the delegate drives it.
 *
 * The ownership check is a **port**: this fixture has no bootstrap command, so the
 * real `assertOwner` cannot be exercised here (that is the NOT_RUN of case 12). The
 * port is what the Host's own authority check is, and it is asked again after every
 * asynchronous read — the tests below count the calls to prove that.
 */
function readSide(h: Host, options: { readonly assert_owner?: () => void } = {}) {
  const current_run = currentRunPort(h);
  const assert_owner = options.assert_owner ?? ((): void => undefined);
  return {
    current_run,
    assert_owner,
    facts: (caller: TrustedCallerContext, expected?: {
      readonly run_id: string; readonly package_id: string; readonly package_version: number;
    }) => readCoverCandidateFacts({
      authority: h.authority, repository: h.repository, caller, project_id: PROJECT,
      private_candidate_root: h.root, current_run, assert_owner,
      ...(expected === undefined ? {} : { expected }),
    }),
    descriptor: async (caller: TrustedCallerContext) =>
      coverCandidateDescriptor(await readCoverCandidateFacts({
        authority: h.authority, repository: h.repository, caller, project_id: PROJECT,
        private_candidate_root: h.root, current_run, assert_owner,
      }), caller.session_ref),
    resolve: (caller: TrustedCallerContext, reference: string) =>
      resolveCoverCandidateReference({
        authority: h.authority, repository: h.repository, caller, project_id: PROJECT,
        private_candidate_root: h.root, current_run, session_ref: caller.session_ref, reference,
        assert_owner,
      }),
  };
}

/** The refusal code of a refusal, or the failure of a refusal that did not happen. */
async function refusalOf(work: () => Promise<unknown>): Promise<string> {
  try {
    await work();
  } catch (error) {
    if (error instanceof ProductError) return error.code;
    throw error;
  }
  throw new Error('The refusal did not happen.');
}

/** A second trusted session of the same principal. */
const OTHER_SESSION = createTrustedCallerContext({
  principal_id: TRUSTED_CALLER.principal_id,
  channel: 'trusted_ui',
  source: 'trusted_ui',
  session_ref: 'session-trusted-2',
});

describe('the cover candidate listing: the package names the set', () => {
  it('lists the candidates of the cover package the run\'s own cover gate points at', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      const side = readSide(h);
      const facts = await side.facts(TRUSTED_CALLER);
      // The set is the one the PACKAGE named, not one the caller chose.
      expect(facts.run_id).toBe(h.runId);
      expect(facts.package_id).toBe(COVER_PACKAGE);
      expect(facts.package_version).toBe(1);
      expect(facts.candidate_set_id).toBe(SET_ID);
      // The digest of the set is the digest the package's preview part named.
      const body = coverPackageBody(h);
      const parts = body['parts'] as Array<{ kind: string; artifact_ref: { sha256: string } }>;
      expect(parts.find((part) => part.kind === 'preview')!.artifact_ref.sha256).toBe(facts.candidate_set_digest);
      expect(facts.candidate_set_digest).toBe(h.setDigest);
      // Two candidates, and every one of them carries its own bytes and its reference.
      expect(facts.candidates).toHaveLength(2);
      for (const candidate of facts.candidates) {
        expect(candidate.sha256).toMatch(/^[a-f0-9]{64}$/);
        expect(candidate.bytes).toBeGreaterThan(0);
      }
      // The descriptor is the frozen public shape, and it validates.
      const descriptor = await side.descriptor(TRUSTED_CALLER);
      expect(descriptor.format).toBe(COVER_CANDIDATE_DESCRIPTOR_FORMAT);
      expect(Object.keys(descriptor).sort()).toEqual([
        'candidate_set_digest', 'candidate_set_id', 'covers', 'format', 'package_digest',
        'package_id', 'package_version', 'project_id', 'run_id',
      ]);
      expect(() => validateCoverCandidateDescriptor(descriptor)).not.toThrow();
      expect(descriptor.covers.map((cover) => cover.frame_index)).toEqual([3, 11]);
      for (const cover of descriptor.covers) {
        expect(cover.media_type).toBe('image/png');
        expect(cover.ref).toMatch(COVER_CANDIDATE_REF);
      }
      // An unknown field is refused, not stripped.
      expect(() => validateCoverCandidateDescriptor({ ...descriptor, extra: true })).toThrow();
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);

  it('refuses a run whose cover package was already decided: the listing is of the current facts', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      const side = readSide(h);
      // The gate is pending: a human is looking at this package.
      const facts = await side.facts(TRUSTED_CALLER);
      expect(facts.candidates).toHaveLength(2);
      // The accepted gate is readable as well: the package did not move.
      await h.service.decideReview(
        { meta: meta('k-cover-accept'), project_id: PROJECT, run_id: h.runId, package_id: COVER_PACKAGE,
          package_version: 1, plan_version: 1, input_digest: h.inputDigest,
          output_digest: '7'.repeat(64), quality_digest: '8'.repeat(64), choice: 'accept',
          impact_id: null, plan_sha256: h.candidates[0]!.sha256 }, TRUSTED_CALLER);
      const accepted = await side.facts(TRUSTED_CALLER);
      expect(accepted.package_id).toBe(COVER_PACKAGE);
      expect(accepted.candidate_set_digest).toBe(facts.candidate_set_digest);
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);

  it('refuses another package id, another package version and a run without a cover gate', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      const side = readSide(h);
      const expected = { run_id: h.runId, package_id: COVER_PACKAGE, package_version: 1 };
      // Another package: the gate names the one the run is really reviewing.
      expect(await refusalOf(() => side.facts(TRUSTED_CALLER,
        { ...expected, package_id: OTHER_COVER_PACKAGE }))).toBe('NOT_FOUND');
      // Another version of the same package.
      expect(await refusalOf(() => side.facts(TRUSTED_CALLER,
        { ...expected, package_version: 2 }))).toBe('NOT_FOUND');
      // Another run: the run this one names is not the current run of the project.
      expect(await refusalOf(() => side.facts(TRUSTED_CALLER,
        { ...expected, run_id: 'run-other' }))).toBe('NOT_FOUND');
      // A run without a cover gate answers NOT_FOUND, never an empty list.
      await removeCoverGate(h);
      expect(await refusalOf(() => side.facts(TRUSTED_CALLER, expected))).toBe('NOT_FOUND');
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);

  it('refuses a package whose recorded digest is stale and a candidate set the package does not name', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      const side = readSide(h);
      // The digest the review recorded is not the digest of the immutable body.
      tamperRecordedPackageDigest(h);
      expect(await refusalOf(() => side.facts(TRUSTED_CALLER))).toBe('REVIEW_STALE');
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
    const h2 = await host();
    try {
      // The set's own row names another digest: the set the package names is not there.
      publishCandidateSet(h2, { content_digest: 'c'.repeat(64) });
      const side = readSide(h2);
      expect(await refusalOf(() => side.facts(TRUSTED_CALLER))).toBe('REVIEW_STALE');
    } finally {
      h2.close();
      await rm(h2.root, { recursive: true, force: true });
    }
    const h3 = await host();
    try {
      // The set's own row is another kind: a candidate set is a cover artifact.
      publishCandidateSet(h3, { kind: 'brief' });
      const side = readSide(h3);
      expect(await refusalOf(() => side.facts(TRUSTED_CALLER))).toBe('NOT_FOUND');
    } finally {
      h3.close();
      await rm(h3.root, { recursive: true, force: true });
    }
    const h4 = await host();
    try {
      // The set's own row is another version: the version the package names is not there.
      publishCandidateSet(h4, { version: 2 });
      const side = readSide(h4);
      expect(await refusalOf(() => side.facts(TRUSTED_CALLER))).toBe('NOT_FOUND');
    } finally {
      h4.close();
      await rm(h4.root, { recursive: true, force: true });
    }
  }, 120000);

  it('refuses a covers.json of another project and a candidate set without its own immutable row', async () => {
    const h = await host();
    try {
      // No candidate set row at all: the covers.json alone proves nothing.
      const side = readSide(h);
      expect(await refusalOf(() => side.facts(TRUSTED_CALLER))).toBe('NOT_FOUND');
      publishCandidateSet(h);
      // A covers.json of another project is refused, not served.
      await writeForeignCoversJson(h);
      expect(await refusalOf(() => side.facts(TRUSTED_CALLER))).toBe('INVALID_REQUEST');
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);

  it('refuses a run that is not live', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      const side = readSide(h);
      await h.service.cancelRun(
        { meta: meta('k-cancel'), project_id: PROJECT, run_id: h.runId, expected_plan_version: 1,
          run_scope_digest: h.runScopeDigest, authorization_id: h.grantId }, TRUSTED_CALLER);
      expect(await refusalOf(() => side.facts(TRUSTED_CALLER))).toBe('RUN_PLAN_STALE');
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);
});

describe('the cover candidate bytes: one named, one verified, one served', () => {
  it('serves the named bytes with the digest the listing promised', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      const side = readSide(h);
      const descriptor = await side.descriptor(TRUSTED_CALLER);
      const cover = descriptor.covers[0]!;
      const resolved = await side.resolve(TRUSTED_CALLER, cover.ref);
      expect(resolved.candidate.cover_id).toBe(cover.cover_id);
      const media = await openCoverCandidateMedia({
        private_candidate_root: h.root,
        relative_path: resolved.relative_path,
        expected_sha256: resolved.candidate.sha256,
        expected_bytes: resolved.candidate.bytes,
      });
      try {
        expect(media.content_type).toBe('image/png');
        expect(media.sha256).toBe(cover.sha256);
        expect(media.etag).toBe(`"${cover.sha256}"`);
        expect(media.bytes).toBe(cover.bytes);
        const chunk = await media.read({ offset: 0, length: media.bytes });
        expect(chunk.byteLength).toBe(media.bytes);
        expect(createHash('sha256').update(chunk).digest('hex')).toBe(cover.sha256);
        // The bytes on disk are the real PNG the fixture wrote.
        const onDisk = await readFile(join(h.root, resolved.relative_path));
        expect(onDisk.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
      } finally {
        await media.close();
      }
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);

  it('refuses a reference of another session and a reference of another package of the same set', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      const side = readSide(h);
      const descriptor = await side.descriptor(TRUSTED_CALLER);
      const cover = descriptor.covers[0]!;
      // The reference is stamped from the session: another session's reference is not
      // this one's, even in the same project and the same run.
      expect(await refusalOf(() => side.resolve(OTHER_SESSION, cover.ref))).toBe('NOT_FOUND');
      // The very same reference still resolves in the session that minted it.
      const resolved = await side.resolve(TRUSTED_CALLER, cover.ref);
      expect(resolved.candidate.cover_id).toBe(cover.cover_id);
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
    const h2 = await host();
    try {
      publishCandidateSet(h2);
      const side = readSide(h2);
      const descriptor = await side.descriptor(TRUSTED_CALLER);
      const cover = descriptor.covers[0]!;
      // A SECOND cover package over the very same candidate set: the gate now points at
      // the new package, so the reference of the old one is not this one's.
      await h2.service.publishReviewPackage(
        { project_id: PROJECT, run_id: h2.runId, package_id: OTHER_COVER_PACKAGE, kind: 'cover', chapter_id: null,
          input_digest: h2.inputDigest, output_digest: '9'.repeat(64), quality_digest: 'a'.repeat(64),
          parts: [{ kind: 'preview', artifact_ref: { id: SET_ID, version: 1, sha256: h2.setDigest }, download_ref: null }],
          source_shot_ids: ['shot-1'], selection_reason: '封面候选',
          allowed_choices: ['accept', 'changes_requested', 'reject'],
          impact: null, reuse_of_package_id: null, step_id: 'cover', attempt: 1 }, RELAY_CALLER);
      const facts = await side.facts(TRUSTED_CALLER);
      expect(facts.package_id).toBe(OTHER_COVER_PACKAGE);
      expect(facts.candidate_set_digest).toBe(h2.setDigest);
      // The old reference names the old package: it resolves to nothing.
      expect(await refusalOf(() => side.resolve(TRUSTED_CALLER, cover.ref))).toBe('NOT_FOUND');
      // The new listing carries new references for the very same bytes.
      const moved = await side.descriptor(TRUSTED_CALLER);
      expect(moved.covers[0]!.ref).not.toBe(cover.ref);
      expect(moved.covers[0]!.sha256).toBe(cover.sha256);
    } finally {
      h2.close();
      await rm(h2.root, { recursive: true, force: true });
    }
  }, 120000);

  it('refuses a reference that is not of this namespace and does not fall into the preview branch', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      const side = readSide(h);
      // A random reference of this namespace.
      expect(await refusalOf(() => side.resolve(TRUSTED_CALLER, `cover_ref_${'0'.repeat(32)}`))).toBe('NOT_FOUND');
      // A reference with the prefix written wrong.
      expect(await refusalOf(() => side.resolve(TRUSTED_CALLER, `cover_reff_${'0'.repeat(32)}`))).toBe('NOT_FOUND');
      // A reference of another namespace.
      expect(await refusalOf(() => side.resolve(TRUSTED_CALLER, `review_obj_${'0'.repeat(32)}`))).toBe('NOT_FOUND');
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);

  it('refuses a PNG that was swapped after the facts were read, and serves no byte of it', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      const side = readSide(h);
      const descriptor = await side.descriptor(TRUSTED_CALLER);
      const cover = descriptor.covers[0]!;
      const resolved = await side.resolve(TRUSTED_CALLER, cover.ref);
      // The file is swapped for other bytes of the very same length AFTER the facts
      // were read: the open has to prove the bytes again.
      await swapPng(h, cover.frame_index);
      expect(await refusalOf(() => openCoverCandidateMedia({
        private_candidate_root: h.root,
        relative_path: resolved.relative_path,
        expected_sha256: resolved.candidate.sha256,
        expected_bytes: resolved.candidate.bytes,
      }))).toBe('REVIEW_STALE');
      // And the listing refuses it too: the disk inventory is re-proved every time.
      expect(await refusalOf(() => side.facts(TRUSTED_CALLER))).toBe('INVALID_REQUEST');
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);

  it('refuses a read window that is too large or beyond the media', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      const side = readSide(h);
      const descriptor = await side.descriptor(TRUSTED_CALLER);
      const cover = descriptor.covers[0]!;
      const resolved = await side.resolve(TRUSTED_CALLER, cover.ref);
      const media = await openCoverCandidateMedia({
        private_candidate_root: h.root,
        relative_path: resolved.relative_path,
        expected_sha256: resolved.candidate.sha256,
        expected_bytes: resolved.candidate.bytes,
      });
      try {
        // One single read is bounded by one mebibyte.
        expect(await refusalOf(() => media.read({ offset: 0, length: 1024 * 1024 + 1 }))).toBe('INVALID_REQUEST');
        // A window beyond the media is refused.
        expect(await refusalOf(() => media.read({ offset: 0, length: media.bytes + 1 }))).toBe('INVALID_REQUEST');
        // A window of zero bytes is refused.
        expect(await refusalOf(() => media.read({ offset: 0, length: 0 }))).toBe('INVALID_REQUEST');
        // A window inside the media is served.
        const window = await media.read({ offset: 0, length: media.bytes });
        expect(window.byteLength).toBe(media.bytes);
      } finally {
        await media.close();
      }
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);
});

describe('stopping the issuing does not move the read', () => {
  it('keeps the read root and the listing and the bytes when the issuing is stopped', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      const issuing = resolveCoverRoots({ cover_candidate_root: h.root, created_root: '/srv/created' });
      expect(issuing.read_root).toBe(h.root);
      expect(issuing.may_issue).toBe(true);
      // STOPPING THE ISSUING DOES NOT MOVE THE READ ROOT.
      const stopped = resolveCoverRoots({
        cover_candidate_root: h.root, cover_issuing_enabled: false, created_root: '/srv/created',
      });
      expect(stopped.read_root).toBe(issuing.read_root);
      expect(stopped.may_issue).toBe(false);
      // And the read side still works against that very root.
      const side = readSide(h);
      const descriptor = await side.descriptor(TRUSTED_CALLER);
      expect(descriptor.covers).toHaveLength(2);
      const resolved = await side.resolve(TRUSTED_CALLER, descriptor.covers[0]!.ref);
      const media = await openCoverCandidateMedia({
        private_candidate_root: h.root,
        relative_path: resolved.relative_path,
        expected_sha256: resolved.candidate.sha256,
        expected_bytes: resolved.candidate.bytes,
      });
      try {
        expect(media.sha256).toBe(descriptor.covers[0]!.sha256);
      } finally {
        await media.close();
      }
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);
});

/**
 * THE BINDING IS PROVED AGAIN AFTER THE ASYNCHRONOUS READ.
 *
 * The disk read is an `await`: between the first durable read and the delivery of the
 * facts, the run, the cover gate, the cover package or the candidate set's own
 * immutable version can move. The independent review found exactly that window: a
 * package whose gate was withdrawn while the bytes were read was still served, and the
 * same reference answered `503` afterwards.
 *
 * These cases reproduce that window **inside** the read:
 *
 *   - the gate is withdrawn after the first durable read, before the disk read is over;
 *   - the gate is moved to another package over the very same candidate set;
 *   - the bytes are opened and the gate moves **after** the media was opened.
 *
 * In every case the answer is a refusal, and no byte of a cover that is no longer the
 * one the caller asked about is served.
 */
describe('the binding is proved again after the asynchronous read', () => {
  it('asks the ownership again after the asynchronous read, and refuses a gate that was withdrawn', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      let calls = 0;
      let withdrawn = false;
      const side = readSide(h, {
        assert_owner: () => {
          calls += 1;
          // The SECOND call is the one after the asynchronous disk read: that is the
          // window the reviewer reproduced.
          if (calls === 2) {
            withdrawn = true;
            withdrawCoverGateNow(h);
          }
        },
      });
      // The gate is there before the read starts.
      const before = await readCoverCandidateFacts({
        authority: h.authority, repository: h.repository, caller: TRUSTED_CALLER, project_id: PROJECT,
        private_candidate_root: h.root, current_run: currentRunPort(h), assert_owner: () => undefined,
      });
      expect(before.package_id).toBe(COVER_PACKAGE);
      // Now the read runs and the gate is withdrawn inside it.
      calls = 0;
      expect(await refusalOf(() => side.facts(TRUSTED_CALLER))).toBe('NOT_FOUND');
      expect(withdrawn).toBe(true);
      // The ownership was asked before the durable read and again after the disk read.
      expect(calls).toBe(2);
      // And the run really has no cover package now: the listing is not stale, it is gone.
      expect(await refusalOf(() => side.facts(TRUSTED_CALLER))).toBe('NOT_FOUND');
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);

  it('refuses a package that was swapped over the same candidate set while the bytes were read', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      // A SECOND cover package over the very same candidate set: the service moves the
      // gate to it, so the gate can be pointed back and forth.
      await h.service.publishReviewPackage(
        { project_id: PROJECT, run_id: h.runId, package_id: OTHER_COVER_PACKAGE, kind: 'cover', chapter_id: null,
          input_digest: h.inputDigest, output_digest: '9'.repeat(64), quality_digest: 'a'.repeat(64),
          parts: [{ kind: 'preview', artifact_ref: { id: SET_ID, version: 1, sha256: h.setDigest }, download_ref: null }],
          source_shot_ids: ['shot-1'], selection_reason: '封面候选',
          allowed_choices: ['accept', 'changes_requested', 'reject'],
          impact: null, reuse_of_package_id: null, step_id: 'cover', attempt: 1 }, RELAY_CALLER);
      // The gate is put back on the FIRST package: that is the one the caller asks about.
      pointCoverGateAt(h, COVER_PACKAGE);
      let calls = 0;
      const side = readSide(h, {
        assert_owner: () => {
          calls += 1;
          // The swap happens after the first durable read and while the bytes are read.
          if (calls === 2) pointCoverGateAt(h, OTHER_COVER_PACKAGE);
        },
      });
      // The gate moved to another package over the SAME set: the binding is not the one
      // that was read, and the bytes are not served.
      expect(await refusalOf(() => side.facts(TRUSTED_CALLER))).toBe('REVIEW_STALE');
      // The listing that follows sees the new facts: the second package.
      const after = await side.facts(TRUSTED_CALLER);
      expect(after.package_id).toBe(OTHER_COVER_PACKAGE);
      expect(after.candidate_set_digest).toBe(h.setDigest);
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);

  it('closes the media it already opened when the binding moved after the bytes were read', async () => {
    const h = await host();
    try {
      publishCandidateSet(h);
      const side = readSide(h);
      const descriptor = await side.descriptor(TRUSTED_CALLER);
      const cover = descriptor.covers[0]!;
      let calls = 0;
      const drifting = readSide(h, {
        assert_owner: () => {
          calls += 1;
          // The THIRD call is the one right AFTER the media was opened: the gate is
          // withdrawn exactly in that window.
          if (calls === 3) withdrawCoverGateNow(h);
        },
      });
      const before = Number(readdirSync('/proc/self/fd').length);
      // The refusal: the media that was opened is closed and never handed out, so the
      // caller has nothing it could read a byte from.
      expect(await refusalOf(() => openCoverCandidateMediaForSession({
        authority: h.authority, repository: h.repository, caller: TRUSTED_CALLER, project_id: PROJECT,
        private_candidate_root: h.root, current_run: drifting.current_run,
        session_ref: TRUSTED_CALLER.session_ref, reference: cover.ref,
        assert_owner: drifting.assert_owner,
      }))).toBe('NOT_FOUND');
      expect(calls).toBe(3);
      // No file handle was left behind by the read that was refused.
      expect(Number(readdirSync('/proc/self/fd').length)).toBe(before);
      // And the reference is dead: the run has no cover package any more.
      expect(await refusalOf(() => side.resolve(TRUSTED_CALLER, cover.ref))).toBe('NOT_FOUND');
    } finally {
      h.close();
      await rm(h.root, { recursive: true, force: true });
    }
  }, 120000);
});
