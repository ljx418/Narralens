import { afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ReviewPart } from '../../../src/contracts/agent-driven-types.js';
import { CreativeProjectAuthority } from '../../../src/host/agent-driven/creative-project-authority.js';
import { creativeInputClosure } from '../../../src/host/creative/creative-closure.js';
import { CreativeService } from '../../../src/host/creative/creative-service.js';
import { FixedWorkflowService } from '../../../src/host/creative/fixed-workflow-service.js';
import { canonicalDigest } from '../../../src/host/creative/digest.js';
import { coverCandidateId, coverCandidateSetId } from '../../../src/host/media/cover-candidate-media.js';
import {
  freezeAdoptedProjectCover,
  projectCoverBinding,
  projectCoverCandidateSetDigest,
} from '../../../src/host/media/project-cover-adoption.js';
import { createCoverDecisionGuard } from '../../../src/host/media/project-cover-decision-guard.js';
import { ProjectCreationStore } from '../../../src/host/projects/project-creation-store.js';
import { RevisionStore } from '../../../src/host/projects/revision-store.js';
import { frozenProjectCoverDigest } from '../../../src/host/media/project-cover-freeze.js';
import { readTaskFrozenCover } from '../../../src/host/media/project-cover-runtime.js';
import type { ProjectCoverCandidate } from '../../../src/host/media/project-cover-candidate.js';
import { MemoryProductRepository } from '../product/support/memory-repository.js';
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
 * NL-010 封面采用：两条**聚焦防御证据**，只写测试，不改任何生产文件。
 *
 * 1. 不可变候选 `artifact_version`：review 包的 preview 部件按引用（ref id / version）
 *    命名候选集，但采用路径（`readCoverAdoptionFacts` → `deriveProjectCoverBinding`）
 *    从不按该引用读取候选集自己的 `artifact_version` 行，也不校验它的 kind 与内容摘要。
 *    本文件用**真实 Host 工作流 + 真实可信 UI 确认**把这条路径跑通，然后用两个反证说明
 *    该事实「没有被读」：
 *      - 候选集没有任何 `artifact_version` 行，采用照样成功；
 *      - 给候选集补一行 kind 错误、内容摘要错误的 `artifact_version`，冻结事实逐字节不变。
 *    再用一个负控说明本文件不是空转：包里记录的集合摘要与磁盘不符时，采用确实被拒。
 *
 * 2. 「停发 / 读回解耦」：冻结事实里**没有**候选根，只有相对路径；读根是 Host 在读时给的。
 *    生产接线（`creation-application.ts:281`）用 `options.coverCandidateRoot ?? createdRoot
 *    + '-cover-candidates'` 读，而同一个选项（`creation-application.ts:720`）又决定是否
 *    派生新绑定 ⇒ 同一个开关既管停发也管旧事实的读回位置。本文件证明：同一个冻结事实在
 *    自定义根下读得到字节，在默认根下读不到字节。
 */

const PROJECT = 'project-1';
const ASSET = 'asset-cover-source';
const SOURCE_SHA = '1'.repeat(64);
const LICENSE = { status: 'cleared' as const, label: 'Diagnostic fixture only', commercial_use: true };
const SOURCE = { kind: 'owned' as const, label: 'Diagnostic local source' };

const SET_ID = coverCandidateSetId(PROJECT, ASSET, SOURCE_SHA, [3, 11]);

/** The private roots the fixtures create, so no case leaves one behind. */
const TEMP_ROOTS: string[] = [];

afterEach(async () => {
  while (TEMP_ROOTS.length > 0) {
    await rm(TEMP_ROOTS.pop()!, { recursive: true, force: true });
  }
});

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

interface Prepared {
  readonly repository: MemoryProductRepository;
  readonly service: FixedWorkflowService;
  readonly runId: string;
  readonly scopeDigest: string;
  readonly inputDigest: string;
  /**
   * The private candidate root the cover decision seam reads.
   *
   * The seam is the REAL production guard: a cover decision is only allowed to land
   * when the candidate set the review package named is really on disk, with the bytes
   * that were compiled. The root therefore exists from the start, and the candidate
   * set is written into it before the decision is taken.
   */
  readonly root: string;
  close(): void;
}

/** The real Host workflow on the legacy plan that has a cover stage. */
async function prepared(): Promise<Prepared> {
  const repository = new MemoryProductRepository();
  const adoption = new TestAdoptionAuthority();
  const facts = new TestFactPort();
  // The project's own authority, over a real store: the seam proves the immutable
  // body of the review package with it, so it may not be a stand-in.
  const revisions = new RevisionStore();
  revisions.compose((db) => {
    db.prepare('INSERT INTO project_state(project_id,revision,updated_at) VALUES(?,0,?)')
      .run(PROJECT, NOW_ISO);
  });
  const creation = new ProjectCreationStore(revisions, () => new Date(NOW_ISO));
  const authority = new CreativeProjectAuthority(creation);
  const root = await mkdtemp(join(tmpdir(), 'cover-evidence-'));
  TEMP_ROOTS.push(root);
  const creative = new CreativeService({ repository, now: fixedClock });
  const service = new FixedWorkflowService({
    repository,
    adoption,
    facts,
    now: fixedClock,
    reviewDecisionGuard: createCoverDecisionGuard({ authority, repository, private_candidate_root: root }),
  });
  const intake = await creative.putIntake(
    { meta: meta('k-intake'), intake_id: null, base_version: 0, brief: BRIEF },
    RELAY_CALLER,
  );
  const carrier = BRIEF;
  const styleArtifact = { ref: { id: 'brief-carrier', version: 1, sha256: canonicalDigest(carrier) } };
  await repository.transaction((tx) => {
    tx.put(
      'artifact_version',
      { project_id: PROJECT, artifact_id: 'brief-carrier', version: 1 },
      {
        project_id: PROJECT,
        artifact_id: 'brief-carrier',
        version: 1,
        kind: 'brief',
        schema_version: 1,
        input_digest: canonicalDigest(BRIEF),
        content_digest: canonicalDigest(carrier),
        content_json: carrier,
        input_refs_json: [],
        created_at: NOW_ISO,
      },
    );
    tx.compareAndSet(
      'artifact_head',
      { project_id: PROJECT, artifact_id: 'brief-carrier' },
      0,
      { project_id: PROJECT, artifact_id: 'brief-carrier', draft_version: 1 },
    );
  });
  const inputArtifact = await creative.putArtifact(
    {
      meta: meta('k-input'),
      project_id: PROJECT,
      artifact_id: null,
      base_version: 0,
      input_digest: 'e'.repeat(64),
      content: STORYBOARD,
      input_refs: [],
    },
    RELAY_CALLER,
  );
  const closureDigest = await repository.transaction((tx) =>
    canonicalDigest(creativeInputClosure(tx, intake.intake_id, intake.version)),
  );
  const decision = await creative.relayContentDecision(
    {
      meta: meta('k-relay'),
      project_id: null,
      intake_id: intake.intake_id,
      intake_version: intake.version,
      input_digest: closureDigest,
      request_id: 'request-1',
      choice: 'accept_content',
      source: 'driver_relay',
      source_message_ref: 'message-1',
    },
    RELAY_CALLER,
  );
  const run = await service.prepareRun(
    {
      meta: meta('k-run'),
      project_id: PROJECT,
      intake_decision_id: decision.decision_id,
      template_id: 'local-short-film',
      template_version: 1,
      input_refs: [inputArtifact.ref],
      input_digest: closureDigest,
      style_ref: styleArtifact.ref,
      content_type: 'short_film',
    },
    RELAY_CALLER,
  );
  return {
    repository,
    service,
    runId: run.run_id,
    scopeDigest: run.scope_digest,
    inputDigest: closureDigest,
    root,
    close: () => revisions.close(),
  };
}

async function authorized(context: Prepared): Promise<string> {
  const authorization = await context.service.authorizeRun(
    {
      meta: meta('k-authorize'),
      project_id: PROJECT,
      run_id: context.runId,
      scope_digest: context.scopeDigest,
      choice: 'authorize',
    },
    TRUSTED_CALLER,
  );
  return authorization.authorization_id;
}

async function recordAttempt(context: Prepared, grantId: string, stepId: string, attempt = 1): Promise<void> {
  await context.service.recordStepAttempt(
    {
      project_id: PROJECT,
      run_id: context.runId,
      plan_version: 1,
      step_id: stepId,
      attempt,
      grant_id: grantId,
      input_digest: context.inputDigest,
      state: 'succeeded',
      job_id: `job-${stepId}`,
      observed_at: NOW_ISO,
    },
    TRUSTED_CALLER,
  );
}

/** The chapters before the cover: the cover gate depends on the accepted chapter pack. */
async function acceptChapters(context: Prepared, grantId: string): Promise<void> {
  for (const [step, kind] of [
    ['sample', 'sample'],
    ['first_chapter', 'first_chapter'],
    ['chapters', 'chapter_pack'],
  ] as const) {
    await recordAttempt(context, grantId, step);
    const parts: ReviewPart[] = [
      { kind: 'preview', artifact_ref: { id: `video-${step}`, version: 1, sha256: '6'.repeat(64) }, download_ref: null },
      { kind: 'narration', artifact_ref: { id: `audio-${step}`, version: 1, sha256: '7'.repeat(64) }, download_ref: null },
      { kind: 'subtitles', artifact_ref: { id: `subs-${step}`, version: 1, sha256: '8'.repeat(64) }, download_ref: null },
      { kind: 'shot_summary', artifact_ref: { id: `shots-${step}`, version: 1, sha256: '9'.repeat(64) }, download_ref: null },
      { kind: 'rights_quality', artifact_ref: { id: `rights-${step}`, version: 1, sha256: 'a'.repeat(64) }, download_ref: null },
    ];
    const pack = await context.service.publishReviewPackage(
      {
        project_id: PROJECT,
        run_id: context.runId,
        package_id: `accepted-${step}`,
        kind,
        chapter_id: 'chapter-1',
        input_digest: context.inputDigest,
        output_digest: '4'.repeat(64),
        quality_digest: '5'.repeat(64),
        parts,
        source_shot_ids: ['shot-1'],
        selection_reason: '候选',
        allowed_choices: ['accept', 'changes_requested', 'reject'],
        impact: null,
        reuse_of_package_id: null,
        step_id: step,
        attempt: 1,
      },
      RELAY_CALLER,
    );
    await context.service.decideReview(
      {
        meta: meta(`accept-${step}`),
        project_id: PROJECT,
        run_id: context.runId,
        package_id: pack.package_id,
        package_version: pack.version,
        plan_version: 1,
        input_digest: pack.input_digest,
        output_digest: pack.output_digest,
        quality_digest: pack.quality_digest,
        choice: 'accept',
        impact_id: null,
        plan_sha256: null,
      },
      TRUSTED_CALLER,
    );
  }
}

/**
 * The cover package the workbench reviews.
 *
 * The preview part names the candidate set BY REFERENCE: `artifact_ref.id` is the set id
 * and `artifact_ref.version` is the candidate set's own artifact version. The version is
 * deliberately a version that has no `artifact_version` row anywhere.
 */
async function publishCover(
  context: Prepared,
  grantId: string,
  setDigest: string,
  setId = SET_ID,
  setVersion = 7,
): Promise<{ package_id: string; version: number; input_digest: string; output_digest: string; quality_digest: string }> {
  await recordAttempt(context, grantId, 'cover');
  const parts: ReviewPart[] = [
    { kind: 'preview', artifact_ref: { id: setId, version: setVersion, sha256: setDigest }, download_ref: null },
  ];
  return context.service.publishReviewPackage(
    {
      project_id: PROJECT,
      run_id: context.runId,
      package_id: 'package-cover',
      kind: 'cover',
      chapter_id: null,
      input_digest: context.inputDigest,
      output_digest: '7'.repeat(64),
      quality_digest: '8'.repeat(64),
      parts,
      source_shot_ids: ['shot-1'],
      selection_reason: '封面候选',
      allowed_choices: ['accept', 'changes_requested', 'reject'],
      impact: null,
      reuse_of_package_id: null,
      step_id: 'cover',
      attempt: 1,
    },
    RELAY_CALLER,
  );
}

/** The two real cover files. */
function coverBytes(): [Buffer, Buffer] {
  return [Buffer.from('the first cover bytes'), Buffer.from('the second cover bytes')];
}

function candidatesOf(bytes: readonly Buffer[]): ProjectCoverCandidate[] {
  return [
    candidateOf(3, createHash('sha256').update(bytes[0]!).digest('hex'), bytes[0]!),
    candidateOf(11, createHash('sha256').update(bytes[1]!).digest('hex'), bytes[1]!),
  ];
}

/**
 * The candidate set ON DISK, in the private root the seam reads.
 *
 * The root belongs to the fixture: the seam is registered with it when the service is
 * built, and the set has to be there — with the bytes that were compiled — before a
 * cover decision is taken.
 */
async function writeCandidateSet(
  root: string,
  candidates: readonly ProjectCoverCandidate[],
  bytes: readonly Buffer[],
): Promise<string> {
  const directory = join(root, PROJECT, SET_ID);
  await mkdir(directory, { recursive: true, mode: 0o700 });
  for (const [index, candidate] of candidates.entries()) {
    await writeFile(join(root, candidate.relative_path), bytes[index]!, { mode: 0o600 });
  }
  await writeFile(
    join(directory, 'covers.json'),
    `${JSON.stringify(
      {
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
      },
      null,
      2,
    )}\n`,
    { mode: 0o600 },
  );
  return root;
}

/**
 * The trusted decision the workbench makes about a published cover package.
 *
 * The decision names the PNG it accepts: the digest is what the trusted confirmation
 * binds, and the seam checks it against the candidate set that is on disk.
 */
async function decideCover(
  context: Prepared,
  pack: { package_id: string; version: number; input_digest: string; output_digest: string; quality_digest: string },
  chosen: ProjectCoverCandidate,
): Promise<void> {
  await context.service.decideReview(
    {
      meta: meta('k-cover'),
      project_id: PROJECT,
      run_id: context.runId,
      package_id: pack.package_id,
      package_version: pack.version,
      plan_version: 1,
      input_digest: pack.input_digest,
      output_digest: pack.output_digest,
      quality_digest: pack.quality_digest,
      choice: 'accept',
      impact_id: null,
      plan_sha256: chosen.sha256,
    },
    TRUSTED_CALLER,
  );
}

/** One accepted, trusted cover choice, made the way the workbench makes it. */
async function chooseCover(
  context: Prepared,
  grantId: string,
  setDigest: string,
  chosen: ProjectCoverCandidate,
  setId = SET_ID,
  setVersion = 7,
): Promise<{ package_id: string; version: number }> {
  const pack = await publishCover(context, grantId, setDigest, setId, setVersion);
  await decideCover(context, pack, chosen);
  return pack;
}

/**
 * The refusal of a call, or `null` when the call did not refuse.
 *
 * The **message** is part of the refusal: two refusals can share a code and still be
 * two different facts.
 */
async function refusalOf(
  call: Promise<unknown>,
): Promise<{ readonly code: string; readonly http: number; readonly message: string } | null> {
  try {
    await call;
    return null;
  } catch (error) {
    const value = error as { readonly code?: string; readonly http_status?: number; readonly message?: string };
    return {
      code: value.code ?? 'UNKNOWN',
      http: value.http_status ?? 0,
      message: value.message ?? '',
    };
  }
}

/** What a decision would have written: the rows, and the two gates that carry it. */
async function written(context: Prepared): Promise<{
  readonly decisions: number;
  readonly confirmations: number;
  readonly reviewState: string;
  readonly gateState: string;
}> {
  return context.repository.transaction((tx) => {
    const review = tx.get('review_request', {
      project_id: PROJECT,
      run_id: context.runId,
      review_id: 'package-cover',
    });
    const run = tx.get('run', { project_id: PROJECT, run_id: context.runId });
    const gate = run?.checkpoint_json.gates.find((entry) => entry.kind === 'cover');
    return {
      decisions: tx.list('content_decision', { project_id: PROJECT, run_id: context.runId }).length,
      confirmations: tx.list('trusted_confirmation', { project_id: PROJECT, run_id: context.runId }).length,
      reviewState: review?.state ?? 'missing',
      gateState: gate?.state ?? 'missing',
    };
  });
}

describe('the cover adoption: the immutable candidate artifact version', () => {
  it('adopts a candidate set that has no artifact version row of its own', async () => {
    const context = await prepared();
    const bytes = coverBytes();
    const candidates = candidatesOf(bytes);
    const root = context.root;
    await writeCandidateSet(root, candidates, bytes);
    const grantId = await authorized(context);
    await acceptChapters(context, grantId);
    const digest = projectCoverCandidateSetDigest(candidates);
    await chooseCover(context, grantId, digest, candidates[0]!);

    // The reference in the review package names a candidate set VERSION that no
    // `artifact_version` row carries anywhere in the project.
    const rows = await context.repository.transaction((tx) =>
      tx.list('artifact_version', { project_id: PROJECT }),
    );
    expect(rows.some((row) => row.artifact_id === SET_ID)).toBe(false);

    const frozen = await freezeAdoptedProjectCover({
      repository: context.repository,
      project_id: PROJECT,
      run_id: context.runId,
      principal_id: TRUSTED_CALLER.principal_id,
      private_candidate_root: root,
    });
    expect(frozen).not.toBeNull();
    expect(frozen!.selection.candidate_set_id).toBe(SET_ID);
    expect(frozen!.selection.sha256).toBe(candidates[0]!.sha256);
  });

  it('is not moved by an artifact version row of the candidate set with a foreign kind and a foreign digest', async () => {
    const context = await prepared();
    const bytes = coverBytes();
    const candidates = candidatesOf(bytes);
    const root = context.root;
    await writeCandidateSet(root, candidates, bytes);
    const grantId = await authorized(context);
    await acceptChapters(context, grantId);
    const digest = projectCoverCandidateSetDigest(candidates);
    await chooseCover(context, grantId, digest, candidates[0]!);

    const before = await freezeAdoptedProjectCover({
      repository: context.repository,
      project_id: PROJECT,
      run_id: context.runId,
      principal_id: TRUSTED_CALLER.principal_id,
      private_candidate_root: root,
    });
    expect(before).not.toBeNull();

    // A candidate set that claims an artifact version of its own, with the WRONG kind
    // and a WRONG content digest, changes nothing: the row is never read.
    await context.repository.transaction((tx) => {
      tx.put(
        'artifact_version',
        { project_id: PROJECT, artifact_id: SET_ID, version: 7 },
        {
          project_id: PROJECT,
          artifact_id: SET_ID,
          version: 7,
          kind: 'storyboard',
          schema_version: 1,
          input_digest: 'b'.repeat(64),
          content_digest: 'c'.repeat(64),
          content_json: STORYBOARD,
          input_refs_json: [],
          created_at: NOW_ISO,
        },
      );
    });
    const after = await freezeAdoptedProjectCover({
      repository: context.repository,
      project_id: PROJECT,
      run_id: context.runId,
      principal_id: TRUSTED_CALLER.principal_id,
      private_candidate_root: root,
    });
    expect(after).not.toBeNull();
    expect(frozenProjectCoverDigest(after!)).toBe(frozenProjectCoverDigest(before!));
  });

  it('refuses a package whose recorded set digest no longer matches the set on disk (the control)', async () => {
    const context = await prepared();
    const bytes = coverBytes();
    const candidates = candidatesOf(bytes);
    const root = context.root;
    await writeCandidateSet(root, candidates, bytes);
    const grantId = await authorized(context);
    await acceptChapters(context, grantId);
    // The package records a digest that is not the digest of the set on disk.
    const pack = await publishCover(context, grantId, 'd'.repeat(64));
    const before = await written(context);
    // The refusal now happens where the decision is taken: the decision names a set
    // the package does not agree with, so it never lands.
    const refusal = await refusalOf(decideCover(context, pack, candidates[0]!));
    expect(refusal).toEqual({
      code: 'REVIEW_STALE',
      http: 409,
      message: 'The cover candidate set differs from the one the review package named.',
    });
    // No decision, no confirmation, and the cover gate still waits for one.
    expect(await written(context)).toEqual(before);
  });

  it('still refuses a set that drifted after the cover was accepted', async () => {
    // The freeze reads the candidate set AGAIN, on its own, and re-hashes the bytes.
    // A cover that was accepted while the set was intact is refused when the bytes on
    // disk are not the bytes that were reviewed: the freeze is not a replay of the
    // decision, and it does not trust it.
    const context = await prepared();
    const bytes = coverBytes();
    const candidates = candidatesOf(bytes);
    const root = context.root;
    await writeCandidateSet(root, candidates, bytes);
    const grantId = await authorized(context);
    await acceptChapters(context, grantId);
    await chooseCover(context, grantId, projectCoverCandidateSetDigest(candidates), candidates[0]!);

    // The bytes on disk are not the bytes that were reviewed any more.
    await writeFile(join(root, candidates[0]!.relative_path), Buffer.from('other cover bytes'), { mode: 0o600 });

    await expect(
      freezeAdoptedProjectCover({
        repository: context.repository,
        project_id: PROJECT,
        run_id: context.runId,
        principal_id: TRUSTED_CALLER.principal_id,
        private_candidate_root: root,
      }),
    ).rejects.toThrow(/not the ones that were reviewed/i);
  });
});

describe('the cover adoption: stopping the issuing and reading back are not decoupled', () => {
  it('reads the frozen cover back from the root the Host is given, and loses it when the root moves', async () => {
    const context = await prepared();
    const bytes = coverBytes();
    const candidates = candidatesOf(bytes);
    const root = context.root;
    await writeCandidateSet(root, candidates, bytes);
    const grantId = await authorized(context);
    await acceptChapters(context, grantId);
    const digest = projectCoverCandidateSetDigest(candidates);
    await chooseCover(context, grantId, digest, candidates[0]!);

    const frozen = await freezeAdoptedProjectCover({
      repository: context.repository,
      project_id: PROJECT,
      run_id: context.runId,
      principal_id: TRUSTED_CALLER.principal_id,
      private_candidate_root: root,
    });
    expect(frozen).not.toBeNull();
    const binding = projectCoverBinding(frozen!);

    // The frozen fact carries no root: only a path relative to the private root.
    const document = JSON.parse(binding.document) as { cover: { relative_path: string } };
    expect(document.cover.relative_path.startsWith('/')).toBe(false);
    expect(binding.document.includes(root)).toBe(false);

    // Read back under the root that compiled the candidates: the bytes are there.
    const read = readTaskFrozenCover({
      binding,
      private_candidate_root: root,
      project_id: PROJECT,
      run_id: context.runId,
    });
    expect(read).not.toBeNull();
    expect(await readFile(read!.absolute_path)).toEqual(bytes[0]!);

    // The same frozen fact, read under the DEFAULT root — the one the production
    // wiring falls back to when `coverCandidateRoot` is not configured — resolves to
    // a different location, and the bytes are not there.
    const defaultRoot = join(root, '..', 'created-root-cover-candidates');
    const drifted = readTaskFrozenCover({
      binding,
      private_candidate_root: defaultRoot,
      project_id: PROJECT,
      run_id: context.runId,
    });
    expect(drifted).not.toBeNull();
    expect(drifted!.absolute_path).not.toBe(read!.absolute_path);
    await expect(readFile(drifted!.absolute_path)).rejects.toThrow();
  });
});
