import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ReviewPart } from '../../../src/contracts/agent-driven-types.js';
import { CreativeProjectAuthority } from '../../../src/host/agent-driven/creative-project-authority.js';
import { ProductSqliteRepository } from '../../../src/host/agent-driven/product-sqlite-repository.js';
import { ProjectCreationStore } from '../../../src/host/projects/project-creation-store.js';
import { RevisionStore } from '../../../src/host/projects/revision-store.js';
import { CreativeService } from '../../../src/host/creative/creative-service.js';
import {
  FixedWorkflowService,
  type ReviewDecisionGuard,
} from '../../../src/host/creative/fixed-workflow-service.js';
import { canonicalDigest } from '../../../src/host/creative/digest.js';
import { creativeInputClosure } from '../../../src/host/creative/creative-closure.js';
import { coverCandidateId, coverCandidateSetId } from '../../../src/host/media/cover-candidate-media.js';
import { projectCoverCandidateSetDigest } from '../../../src/host/media/project-cover-adoption.js';
import { createCoverDecisionGuard } from '../../../src/host/media/project-cover-decision-guard.js';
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
 * NL-010 子票 B（封面候选写侧 · 决定校验接缝）。
 *
 * 本文件只写测试，跑的是**真实的 SQLite 边界**（真实的 `RevisionStore`、真实的
 * `ProductSqliteRepository`、真实的工作流服务与真实的可信 UI 确认）、**真实的 PNG
 * 字节**（两个 2×2 的真 PNG）与**真实的私有候选根**。
 *
 * 它要证明的是接缝自己的形状：
 *
 * 1. 封面「接受」必须说出**当前已验证候选**的那张 PNG 的摘要，说不出就零决定；
 * 2. **没有守卫就不落决定**（失败方向是关的）；
 * 3. 三种拒绝是三件事、三个码：**包漂移 409 REVIEW_STALE**、**磁盘清单损坏 400
 *    INVALID_REQUEST**、**真的没有 404 NOT_FOUND**；
 * 4. 选了**另一张图**也能落决定，而且可信确认绑的是那另一张的摘要；
 * 5. **普通审阅行为不变**；
 * 6. 任何拒绝都**零写入**。
 */

const PROJECT = 'project-1';
const ASSET = 'asset-cover-source';
const SOURCE_SHA = '1'.repeat(64);
const LICENSE = { status: 'cleared' as const, label: 'Diagnostic fixture only', commercial_use: true };
const SOURCE = { kind: 'owned' as const, label: 'Diagnostic local source' };
const SET_ID = coverCandidateSetId(PROJECT, ASSET, SOURCE_SHA, [3, 11]);

/** Two real 2×2 PNGs. The bytes are real: the reader re-hashes them. */
const PNG_RED = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==',
  'base64',
);
const PNG_BLUE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAD0lEQVR4nGNgYPgPRmAKABf2A/1+6zfzAAAAAElFTkSuQmCC',
  'base64',
);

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
    width: 2,
    height: 2,
    source: SOURCE,
    license: LICENSE,
    rights_ref: 'rights_cover',
  };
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
  const root = await mkdtemp(join(tmpdir(), 'cover-decision-'));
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

interface Host {
  readonly repository: ProductSqliteRepository;
  readonly service: FixedWorkflowService;
  readonly authority: CreativeProjectAuthority;
  readonly revisions: RevisionStore;
  readonly runId: string;
  readonly inputDigest: string;
  readonly candidates: readonly ProjectCoverCandidate[];
  readonly setDigest: string;
  readonly root: string;
  readonly coverPackageId: string;
  readonly coverPackageVersion: number;
  readonly coverPackageInputDigest: string;
  /** The rows a decision would write. */
  written(): Promise<{
    readonly decisions: number;
    readonly confirmations: number;
    readonly reviewState: string;
  }>;
  close(): void;
}

/**
 * The real workflow on the real SQLite boundary, with one pending cover package.
 *
 * The candidate set's own `artifact_version` row is **not** written: the decision seam
 * proves the set by the immutable package body that names it, not by a second copy of
 * the same facts (the adoption path never read that row either).
 */
async function host(options: {
  /** Whether the decision seam is registered at all. */
  readonly guard?: 'registered' | 'absent';
  /** The digest the package records for the candidate set. */
  readonly setDigest?: string;
  /** What the private root looks like when the decision is taken. */
  readonly disk?: 'intact' | 'damaged' | 'missing';
  /**
   * A guard that replaces the cover one. It is how the SEAM itself is observed: what
   * the service asks, in which order, and with what.
   */
  readonly stubGuard?: ReviewDecisionGuard<unknown>;
  /**
   * Whether a NEWER cover package is published after the first one, so the run's cover
   * gate names the newer package and the first one becomes history.
   */
  readonly newerCover?: boolean;
} = {}): Promise<Host> {
  const directory = await mkdtemp(join(tmpdir(), 'cover-decision-db-'));
  const revisions = new RevisionStore(join(directory, 'host.sqlite'));
  // The lane's own tables carry a foreign key to the project's own state row, so the
  // fixture has to carry the real one.
  revisions.compose((db) => {
    db.prepare('INSERT INTO project_state(project_id,revision,updated_at) VALUES(?,0,?)')
      .run(PROJECT, NOW_ISO);
  });
  const creation = new ProjectCreationStore(revisions, () => new Date(NOW_ISO));
  const repository = new ProductSqliteRepository(revisions);
  const authority = new CreativeProjectAuthority(creation);

  const bytes = [PNG_RED, PNG_BLUE];
  const candidates = candidatesOf(bytes);
  const setDigest = projectCoverCandidateSetDigest(candidates);
  const root = await candidateRoot(candidates, bytes);

  const service = new FixedWorkflowService({
    repository,
    adoption: new TestAdoptionAuthority(),
    facts: new TestFactPort(),
    now: fixedClock,
    ...(options.stubGuard !== undefined
      ? { reviewDecisionGuard: options.stubGuard }
      : options.guard === 'absent'
        ? {}
        : {
            reviewDecisionGuard: createCoverDecisionGuard({
              authority,
              repository,
              private_candidate_root: root,
            }),
          }),
  });

  const creative = new CreativeService({ repository, now: fixedClock });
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
  const inputDigest = await repository.transaction((tx) =>
    canonicalDigest(creativeInputClosure(tx, intake.intake_id, intake.version)),
  );
  const decision = await creative.relayContentDecision(
    {
      meta: meta('k-relay'),
      project_id: null,
      intake_id: intake.intake_id,
      intake_version: intake.version,
      input_digest: inputDigest,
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
      input_digest: inputDigest,
      style_ref: styleArtifact.ref,
      content_type: 'short_film',
    },
    RELAY_CALLER,
  );
  const authorization = await service.authorizeRun(
    {
      meta: meta('k-authorize'),
      project_id: PROJECT,
      run_id: run.run_id,
      scope_digest: run.scope_digest,
      choice: 'authorize',
    },
    TRUSTED_CALLER,
  );
  const grantId = authorization.authorization_id;
  const attempt = async (stepId: string): Promise<void> => {
    await service.recordStepAttempt(
      {
        project_id: PROJECT,
        run_id: run.run_id,
        plan_version: 1,
        step_id: stepId,
        attempt: 1,
        grant_id: grantId,
        input_digest: inputDigest,
        state: 'succeeded',
        observed_at: NOW_ISO,
      },
      TRUSTED_CALLER,
    );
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
      {
        project_id: PROJECT,
        run_id: run.run_id,
        package_id: `accepted-${step}`,
        kind,
        chapter_id: 'chapter-1',
        input_digest: inputDigest,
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
    await service.decideReview(
      {
        meta: meta(`accept-${step}`),
        project_id: PROJECT,
        run_id: run.run_id,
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
  // The cover package the workbench reviews. Its preview part names the candidate set
  // BY REFERENCE: the id is the set's identity and the digest is the set's own digest.
  await attempt('cover');
  const coverPack = await service.publishReviewPackage(
    {
      project_id: PROJECT,
      run_id: run.run_id,
      package_id: 'package-cover',
      kind: 'cover',
      chapter_id: null,
      input_digest: inputDigest,
      output_digest: '7'.repeat(64),
      quality_digest: '8'.repeat(64),
      parts: [
        {
          kind: 'preview',
          artifact_ref: { id: SET_ID, version: 1, sha256: options.setDigest ?? setDigest },
          download_ref: null,
        },
      ],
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

  // A NEWER cover package of the same run: publishing it moves the run's own cover
  // gate to it, and the package above becomes history. A decision about history is
  // refused, and refused with nothing written.
  if (options.newerCover === true) {
    await service.publishReviewPackage(
      {
        project_id: PROJECT,
        run_id: run.run_id,
        package_id: 'package-cover-2',
        kind: 'cover',
        chapter_id: null,
        input_digest: inputDigest,
        output_digest: '9'.repeat(64),
        quality_digest: '8'.repeat(64),
        parts: [
          {
            kind: 'preview',
            artifact_ref: { id: SET_ID, version: 1, sha256: options.setDigest ?? setDigest },
            download_ref: null,
          },
        ],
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

  // The private root as it is when the decision is taken.
  if (options.disk === 'damaged') {
    // The inventory is there, but the PNG's bytes are not the ones that were recorded.
    await writeFile(join(root, candidates[0]!.relative_path), Buffer.from('not the cover bytes'), {
      mode: 0o600,
    });
  }
  if (options.disk === 'missing') {
    await rm(join(root, PROJECT, SET_ID), { recursive: true, force: true });
  }

  return {
    repository,
    service,
    authority,
    revisions,
    runId: run.run_id,
    inputDigest,
    candidates,
    setDigest,
    root,
    coverPackageId: coverPack.package_id,
    coverPackageVersion: coverPack.version,
    coverPackageInputDigest: coverPack.input_digest,
    written: async () => repository.transaction((tx) => ({
      decisions: tx.list('content_decision', { project_id: PROJECT, run_id: run.run_id }).length,
      confirmations: tx
        .list('trusted_confirmation', { project_id: PROJECT, run_id: run.run_id })
        .filter((entry) => entry.review_id === coverPack.package_id).length,
      reviewState: tx.get('review_request', {
        project_id: PROJECT,
        run_id: run.run_id,
        review_id: coverPack.package_id,
      })?.state ?? 'missing',
    })),
    close: () => revisions.close(),
  };
}

/** The decision the workbench makes about the cover package. */
function coverDecision(
  h: Host,
  overrides: { readonly choice?: 'accept' | 'changes_requested' | 'reject'; readonly plan_sha256?: string | null } = {},
): ReturnType<FixedWorkflowService['decideReview']> {
  return h.service.decideReview(
    {
      meta: meta('k-cover-decision'),
      project_id: PROJECT,
      run_id: h.runId,
      package_id: h.coverPackageId,
      package_version: h.coverPackageVersion,
      plan_version: 1,
      input_digest: h.coverPackageInputDigest,
      output_digest: '7'.repeat(64),
      quality_digest: '8'.repeat(64),
      choice: overrides.choice ?? 'accept',
      impact_id: null,
      plan_sha256: overrides.plan_sha256 ?? null,
    },
    TRUSTED_CALLER,
  );
}

/**
 * The refusal of a call, or `null` when the call did not refuse.
 *
 * The **message** is part of the refusal: two refusals can share a code and still be
 * two different facts. Asserting only the code would let a case pass for the wrong
 * reason, so every case below pins the sentence that says WHICH fact was refused.
 */
async function refusalOf(
  call: Promise<unknown>,
): Promise<{ readonly code: string; readonly http: number; readonly message: string } | null> {
  try {
    await call;
    return null;
  } catch (error) {
    const code = (error as { readonly code?: string }).code ?? 'UNKNOWN';
    const http = (error as { readonly http_status?: number }).http_status ?? 0;
    const message = (error as { readonly message?: string }).message ?? '';
    return { code, http, message };
  }
}

describe('the cover decision seam', () => {
  it('records the decision when it names the candidate that is on disk', async () => {
    const h = await host();
    try {
      const before = await h.written();
      const decision = await coverDecision(h, { plan_sha256: h.candidates[0]!.sha256 });
      expect(decision.choice).toBe('accept');
      const after = await h.written();
      expect(after.decisions).toBe(before.decisions + 1);
      expect(after.confirmations).toBe(before.confirmations + 1);
      expect(after.reviewState).toBe('accepted');
    } finally {
      h.close();
    }
  });

  it('binds the trusted confirmation to the PNG the decision named', async () => {
    const h = await host();
    try {
      await coverDecision(h, { plan_sha256: h.candidates[1]!.sha256 });
      const confirmations = await h.repository.transaction((tx) =>
        tx.list('trusted_confirmation', { project_id: PROJECT, run_id: h.runId })
          .filter((entry) => entry.review_id === h.coverPackageId));
      expect(confirmations).toHaveLength(1);
      expect(confirmations[0]!.action_digest).toBe(h.candidates[1]!.sha256);
    } finally {
      h.close();
    }
  });

  it('refuses a decision that names no candidate, and writes nothing', async () => {
    const h = await host();
    try {
      const before = await h.written();
      const refusal = await refusalOf(coverDecision(h, { plan_sha256: 'd'.repeat(64) }));
      expect(refusal).toEqual({
        code: 'REVIEW_STALE',
        http: 409,
        message: 'The cover decision does not name one candidate of this set.',
      });
      expect(await h.written()).toEqual(before);
    } finally {
      h.close();
    }
  });

  it('refuses a decision that names no PNG at all, and writes nothing', async () => {
    const h = await host();
    try {
      const before = await h.written();
      const refusal = await refusalOf(coverDecision(h, { plan_sha256: null }));
      expect(refusal).toEqual({
        code: 'REVIEW_STALE',
        http: 409,
        message: 'A cover decision has to name the cover it accepts.',
      });
      expect(await h.written()).toEqual(before);
    } finally {
      h.close();
    }
  });

  it('writes no cover decision when no guard is registered, and writes nothing', async () => {
    const h = await host({ guard: 'absent' });
    try {
      const before = await h.written();
      const refusal = await refusalOf(coverDecision(h, { plan_sha256: h.candidates[0]!.sha256 }));
      expect(refusal).toEqual({
        code: 'APPROVAL_REQUIRED',
        http: 428,
        message: 'No cover decision authority is registered',
      });
      expect(await h.written()).toEqual(before);
    } finally {
      h.close();
    }
  });

  it('answers a package that drifted from the set on disk with 409, and writes nothing', async () => {
    const h = await host({ setDigest: 'd'.repeat(64) });
    try {
      const before = await h.written();
      const refusal = await refusalOf(coverDecision(h, { plan_sha256: h.candidates[0]!.sha256 }));
      expect(refusal).toEqual({
        code: 'REVIEW_STALE',
        http: 409,
        message: 'The cover candidate set differs from the one the review package named.',
      });
      expect(await h.written()).toEqual(before);
    } finally {
      h.close();
    }
  });

  it('answers a damaged inventory with 400, and writes nothing', async () => {
    const h = await host({ disk: 'damaged' });
    try {
      const before = await h.written();
      const refusal = await refusalOf(coverDecision(h, { plan_sha256: h.candidates[0]!.sha256 }));
      expect(refusal).toEqual({
        code: 'INVALID_REQUEST',
        http: 400,
        message: 'The cover candidate set on disk is damaged.',
      });
      expect(await h.written()).toEqual(before);
    } finally {
      h.close();
    }
  });

  it('answers a candidate set that is really not there with 404, and writes nothing', async () => {
    const h = await host({ disk: 'missing' });
    try {
      const before = await h.written();
      const refusal = await refusalOf(coverDecision(h, { plan_sha256: h.candidates[0]!.sha256 }));
      expect(refusal).toEqual({
        code: 'NOT_FOUND',
        http: 404,
        message: 'The cover candidate set is not there.',
      });
      expect(await h.written()).toEqual(before);
    } finally {
      h.close();
    }
  });

  it('still records a rejection of a broken cover, even when the inventory cannot be read', async () => {
    const h = await host({ disk: 'damaged' });
    try {
      const before = await h.written();
      const refusal = await refusalOf(
        coverDecision(h, { choice: 'reject', plan_sha256: null }),
      );
      expect(refusal).toBeNull();
      const after = await h.written();
      expect(after.decisions).toBe(before.decisions + 1);
      expect(after.reviewState).toBe('rejected');
    } finally {
      h.close();
    }
  });

  it('leaves an ordinary review exactly as it was', async () => {
    const h = await host();
    try {
      // The three chapter packages were decided through the very same path while the
      // guard was registered. An ordinary review is not a cover decision: the guard
      // does not apply to it, and it lands the way it always did.
      const ordinary = await h.repository.transaction((tx) => ({
        states: ['accepted-sample', 'accepted-first_chapter', 'accepted-chapters'].map((id) =>
          tx.get('review_request', { project_id: PROJECT, run_id: h.runId, review_id: id })?.state),
        decisions: tx.list('content_decision', { project_id: PROJECT, run_id: h.runId }).length,
      }));
      expect(ordinary.states).toEqual(['accepted', 'accepted', 'accepted']);
      expect(ordinary.decisions).toBe(3);
    } finally {
      h.close();
    }
  });

  it('refuses a decision about an older cover package, and writes nothing', async () => {
    // The run's cover gate names the NEWER package now, so the package the decision
    // names is history. A decision about history is not a decision about this run.
    const h = await host({ newerCover: true });
    try {
      const before = await h.written();
      const refusal = await refusalOf(coverDecision(h, { plan_sha256: h.candidates[0]!.sha256 }));
      expect(refusal).toEqual({
        code: 'REVIEW_STALE',
        http: 409,
        message: 'This package is not the cover of this run.',
      });
      expect(await h.written()).toEqual(before);
    } finally {
      h.close();
    }
  });

  it('asks the guard before the write lock and verifies it inside the transaction', async () => {
    // A stub guard, so the SEAM is observed instead of the cover rules: what the
    // service asks, in which order, and with what.
    const events: string[] = [];
    const evidence = { token: 'the-evidence-of-one-decision' };
    let prepared: unknown = null;
    const stub: ReviewDecisionGuard<{ readonly token: string }> = {
      prepare: async (input) => {
        // Only the cover decision is observed: the three chapter packages of the
        // fixture were decided before this one.
        if (input.request.package_id !== 'package-cover') return null;
        events.push(`prepare:${input.request.package_id}`);
        prepared = evidence;
        return evidence;
      },
      verify: (input) => {
        if (input.request.package_id !== 'package-cover') return;
        events.push('verify');
        // The transaction is open: the review row is readable here, and NOTHING has
        // been written yet — the three chapter decisions are all there is.
        const review = input.tx.get('review_request', {
          project_id: input.request.project_id,
          run_id: input.request.run_id,
          review_id: input.request.package_id,
        });
        expect(review?.state).toBe('pending');
        expect(input.tx.list('content_decision', {
          project_id: input.request.project_id,
          run_id: input.request.run_id,
        })).toHaveLength(3);
        // The evidence is handed back untouched, and the run is the one of the request.
        expect(input.evidence).toBe(evidence);
        expect(input.evidence).toBe(prepared);
        expect(input.run.run_id).toBe(input.request.run_id);
        // The verification is synchronous: it answers, it does not return a promise.
        expect(input.evidence.token).toBe('the-evidence-of-one-decision');
      },
    };
    const h = await host({ stubGuard: stub as ReviewDecisionGuard<unknown> });
    try {
      const decision = await coverDecision(h, { plan_sha256: h.candidates[0]!.sha256 });
      expect(decision.choice).toBe('accept');
      // The preparation comes first, the verification second, and the decision lands
      // only after both.
      expect(events).toEqual(['prepare:package-cover', 'verify']);
      const after = await h.written();
      expect(after.decisions).toBe(4);
      expect(after.reviewState).toBe('accepted');
    } finally {
      h.close();
    }
  });
});
