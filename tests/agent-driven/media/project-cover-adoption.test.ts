import { afterEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateAgentDefinition } from '../../../src/contracts/agent-driven-validator.js';
import type { ReviewPart, TaskPrepare } from '../../../src/contracts/agent-driven-types.js';
import { CreatedTaskStore, type CreatedTaskPorts } from '../../../src/host/agent-driven/created-task-store.js';
import { CreativeProjectAuthority } from '../../../src/host/agent-driven/creative-project-authority.js';
import { creativeInputClosure } from '../../../src/host/creative/creative-closure.js';
import { canonicalDigest } from '../../../src/host/creative/digest.js';
import { CreativeService } from '../../../src/host/creative/creative-service.js';
import { FixedWorkflowService } from '../../../src/host/creative/fixed-workflow-service.js';
import { coverCandidateId, coverCandidateSetId } from '../../../src/host/media/cover-candidate-media.js';
import {
  deriveProjectCoverBinding,
  freezeAdoptedProjectCover,
  projectCoverBinding,
  projectCoverCandidateSetDigest,
  readCoverAdoptionFacts,
} from '../../../src/host/media/project-cover-adoption.js';
import { createCoverDecisionGuard } from '../../../src/host/media/project-cover-decision-guard.js';
import { readProjectCoverCandidates, type ProjectCoverCandidate } from '../../../src/host/media/project-cover-candidate.js';
import { readTaskFrozenCover } from '../../../src/host/media/project-cover-runtime.js';
import { ProjectCreationStore } from '../../../src/host/projects/project-creation-store.js';
import { RevisionStore } from '../../../src/host/projects/revision-store.js';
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
 * THE COVER ADOPTION, PROVED ON THE REAL HOST WORKFLOW SERVICE.
 *
 * This is the production vertical path of the cover, from the workbench's own
 * selection to the frozen fact the runtime consumes:
 *
 *   1. the Host publishes the cover review package (the real FixedWorkflowService);
 *   2. the workbench submits the selection on the trusted surface (the real
 *      `decideReview`, the real trusted confirmation, the real content decision);
 *   3. the Host reads the durable records back and derives the frozen fact (the real
 *      records, the real candidate set on disk, the bytes re-hashed);
 *   4. the frozen fact travels as the one optional public field, and the public
 *      contract accepts it (the real public validator).
 *
 * The legacy `local-short-film@1` plan is used because it is the only plan that has a
 * cover stage today. personal and research refuse cover packages and keep their old
 * behaviour; that gap is MAIN's open point and is reported, not decided here.
 */

const PROJECT = 'project-1';
const ASSET = 'asset-cover-source';
const SOURCE_SHA = '1'.repeat(64);
const LICENSE = { status: 'cleared' as const, label: 'Diagnostic fixture only', commercial_use: true };
const SOURCE = { kind: 'owned' as const, label: 'Diagnostic local source' };

const SET_ID = coverCandidateSetId(PROJECT, ASSET, SOURCE_SHA, [3, 11]);
const FOREIGN_SET_ID = coverCandidateSetId('other-project-01', ASSET, SOURCE_SHA, [3, 11]);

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

/** The real Host workflow, on the legacy plan that has a cover stage. */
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
  const root = await mkdtemp(join(tmpdir(), 'cover-candidates-'));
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
  // The run's refs have to resolve to real immutable artifacts, so the test writes them.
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
      input_digest: 'e'.repeat(64), content: STORYBOARD, input_refs: [] },
    RELAY_CALLER,
  );
  const closureDigest = await repository.transaction((tx) =>
    canonicalDigest(creativeInputClosure(tx, intake.intake_id, intake.version)));
  const decision = await creative.relayContentDecision(
    { meta: meta('k-relay'), project_id: null, intake_id: intake.intake_id, intake_version: intake.version,
      input_digest: closureDigest, request_id: 'request-1', choice: 'accept_content',
      source: 'driver_relay', source_message_ref: 'message-1' },
    RELAY_CALLER,
  );
  const run = await service.prepareRun(
    { meta: meta('k-run'), project_id: PROJECT, intake_decision_id: decision.decision_id,
      template_id: 'local-short-film', template_version: 1, input_refs: [inputArtifact.ref],
      input_digest: closureDigest, style_ref: styleArtifact.ref, content_type: 'short_film' },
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
    { meta: meta('k-authorize'), project_id: PROJECT, run_id: context.runId,
      scope_digest: context.scopeDigest, choice: 'authorize' },
    TRUSTED_CALLER,
  );
  return authorization.authorization_id;
}

async function recordAttempt(context: Prepared, grantId: string, stepId: string, attempt = 1): Promise<void> {
  await context.service.recordStepAttempt(
    { project_id: PROJECT, run_id: context.runId, plan_version: 1, step_id: stepId, attempt,
      grant_id: grantId, input_digest: context.inputDigest, state: 'succeeded', job_id: `job-${stepId}`,
      observed_at: NOW_ISO },
    TRUSTED_CALLER,
  );
}

/** The chapters before the cover: the cover gate depends on the accepted chapter pack. */
async function acceptChapters(context: Prepared, grantId: string): Promise<void> {
  for (const [step, kind] of [['sample', 'sample'], ['first_chapter', 'first_chapter'], ['chapters', 'chapter_pack']] as const) {
    await recordAttempt(context, grantId, step);
    // A chapter package carries every chapter part.
    const parts: ReviewPart[] = [
      { kind: 'preview', artifact_ref: { id: `video-${step}`, version: 1, sha256: '6'.repeat(64) }, download_ref: null },
      { kind: 'narration', artifact_ref: { id: `audio-${step}`, version: 1, sha256: '7'.repeat(64) }, download_ref: null },
      { kind: 'subtitles', artifact_ref: { id: `subs-${step}`, version: 1, sha256: '8'.repeat(64) }, download_ref: null },
      { kind: 'shot_summary', artifact_ref: { id: `shots-${step}`, version: 1, sha256: '9'.repeat(64) }, download_ref: null },
      { kind: 'rights_quality', artifact_ref: { id: `rights-${step}`, version: 1, sha256: 'a'.repeat(64) }, download_ref: null },
    ];
    const pack = await context.service.publishReviewPackage(
      { project_id: PROJECT, run_id: context.runId, package_id: `accepted-${step}`, kind, chapter_id: 'chapter-1',
        input_digest: context.inputDigest, output_digest: '4'.repeat(64), quality_digest: '5'.repeat(64),
        parts, source_shot_ids: ['shot-1'], selection_reason: '候选', allowed_choices: ['accept', 'changes_requested', 'reject'],
        impact: null, reuse_of_package_id: null, step_id: step, attempt: 1 },
      RELAY_CALLER,
    );
    await context.service.decideReview(
      { meta: meta(`accept-${step}`), project_id: PROJECT, run_id: context.runId, package_id: pack.package_id,
        package_version: pack.version, plan_version: 1, input_digest: pack.input_digest,
        output_digest: pack.output_digest, quality_digest: pack.quality_digest, choice: 'accept',
        impact_id: null, plan_sha256: null },
      TRUSTED_CALLER,
    );
  }
}

/** The cover package the workbench reviews. Its preview part names the candidate set. */
async function publishCover(
  context: Prepared,
  grantId: string,
  setDigest: string,
  setId = SET_ID,
): Promise<{ package_id: string; version: number; input_digest: string; output_digest: string; quality_digest: string }> {
  await recordAttempt(context, grantId, 'cover');
  const parts: ReviewPart[] = [
    { kind: 'preview', artifact_ref: { id: setId, version: 1, sha256: setDigest }, download_ref: null },
  ];
  return context.service.publishReviewPackage(
    { project_id: PROJECT, run_id: context.runId, package_id: 'package-cover', kind: 'cover', chapter_id: null,
      input_digest: context.inputDigest, output_digest: '7'.repeat(64), quality_digest: '8'.repeat(64),
      parts, source_shot_ids: ['shot-1'], selection_reason: '封面候选', allowed_choices: ['accept', 'changes_requested', 'reject'],
      impact: null, reuse_of_package_id: null, step_id: 'cover', attempt: 1 },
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
  await writeFile(join(directory, 'covers.json'), `${JSON.stringify({
    format: 'narralens.cover-candidates@1', project_id: PROJECT, asset_id: ASSET, source_sha256: SOURCE_SHA,
    set_id: SET_ID, compiled_at: NOW_ISO,
    covers: candidates.map((candidate) => ({
      cover_id: candidate.cover_id, project_id: candidate.project_id, asset_id: ASSET,
      frame_index: candidate.frame_index, media_type: candidate.media_type, sha256: candidate.sha256,
      bytes: candidate.bytes, width: candidate.width, height: candidate.height,
      relative_path: candidate.relative_path, source: candidate.source, license: candidate.license,
      rights_ref: candidate.rights_ref,
    })),
  }, null, 2)}\n`, { mode: 0o600 });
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
    { meta: meta('k-cover'), project_id: PROJECT, run_id: context.runId, package_id: pack.package_id,
      package_version: pack.version, plan_version: 1, input_digest: pack.input_digest,
      output_digest: pack.output_digest, quality_digest: pack.quality_digest, choice: 'accept',
      impact_id: null, plan_sha256: chosen.sha256 },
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
): Promise<{ package_id: string; version: number; input_digest: string; output_digest: string; quality_digest: string }> {
  const pack = await publishCover(context, grantId, setDigest, setId);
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

describe('the cover adoption on the real workflow service', () => {
  it('turns one trusted workbench selection into the frozen fact the runtime consumes', async () => {
    const context = await prepared();
    const grantId = await authorized(context);
    await acceptChapters(context, grantId);
    const bytes = coverBytes();
    const candidates = candidatesOf(bytes);
    const chosen = candidates[0]!;
    const setDigest = projectCoverCandidateSetDigest(candidates);
    // The candidate set is on disk BEFORE the decision: the seam checks the decision
    // against the bytes that are really there.
    await writeCandidateSet(context.root, candidates, bytes);
    const pack = await chooseCover(context, grantId, setDigest, chosen);

    // The durable records are the ones the trusted decision wrote.
    const facts = await context.repository.transaction((tx) =>
      readCoverAdoptionFacts(tx, { project_id: PROJECT, run_id: context.runId, package_id: pack.package_id }));
    expect(facts.review.gate).toBe('cover');
    expect(facts.review.state).toBe('accepted');
    expect(facts.decision.channel).toBe('trusted_ui');
    expect(facts.decision.choice).toBe('accepted');
    expect(facts.confirmation.channel).toBe('trusted_ui');
    expect(facts.confirmation.action_digest).toBe(chosen.sha256);
    expect(facts.candidate_set_id).toBe(SET_ID);
    expect(facts.candidate_set_digest).toBe(setDigest);

    // The frozen fact names the decision, the confirmation, the selection and the bytes.
    const frozen = deriveProjectCoverBinding(facts, { candidates, principal_id: TRUSTED_CALLER.principal_id });
    expect(frozen.format).toBe('narralens.project-cover-binding@1');
    expect(frozen.project_id).toBe(PROJECT);
    expect(frozen.run_id).toBe(context.runId);
    expect(frozen.principal_id).toBe(TRUSTED_CALLER.principal_id);
    expect(frozen.review_package_id).toBe(pack.package_id);
    expect(frozen.decision_id).toBe(facts.decision.decision_id);
    expect(frozen.confirmation_id).toBe(facts.confirmation.confirmation_id);
    expect(frozen.action_digest).toBe(chosen.sha256);
    expect(frozen.selection.cover_id).toBe(chosen.cover_id);
    expect(frozen.selection.candidate_set_id).toBe(SET_ID);
    expect(frozen.selection.source_asset_id).toBe(ASSET);
    expect(frozen.selection.source_sha256).toBe(SOURCE_SHA);
    expect(frozen.selection.sha256).toBe(chosen.sha256);
    expect(frozen.cover.relative_path).toBe(chosen.relative_path);
    expect(frozen.cover.bytes).toBe(bytes[0]!.length);
    expect(frozen.cover.license).toEqual(LICENSE);
    expect(frozen.cover.rights_ref).toBe('rights_cover');

    // The public contract takes the frozen fact as ONE optional field, and the old
    // request without it is exactly the request it always was.
    const binding = projectCoverBinding(frozen);
    expect(binding.format).toBe('narralens.project-cover-binding@1');
    expect(binding.digest).toMatch(/^[a-f0-9]{64}$/u);
    const request = {
      meta: meta('k-task'), project_id: PROJECT, kind: 'assemble_draft', input_refs: [],
      snapshot_id: null, base_revision: 1, source_digest: '9'.repeat(64),
      execution: { run_id: context.runId, plan_version: 1, step_id: 'cover', attempt: 2,
        input_digest: context.inputDigest, run_scope_digest: context.scopeDigest, authorization_id: grantId },
      render_spec: null,
    } as unknown as TaskPrepare;
    expect(() => validateAgentDefinition<TaskPrepare>('TaskPrepare', request)).not.toThrow();
    expect(() => validateAgentDefinition<TaskPrepare>('TaskPrepare', { ...request, cover_binding: binding })).not.toThrow();
  }, 60000);

  it('freezes the adopted cover of a run from the durable records and the live candidate set', async () => {
    const context = await prepared();
    const grantId = await authorized(context);
    await acceptChapters(context, grantId);
    const bytes = coverBytes();
    const candidates = candidatesOf(bytes);
    const chosen = candidates[0]!;
    const setDigest = projectCoverCandidateSetDigest(candidates);
    const root = context.root;
    await writeCandidateSet(root, candidates, bytes);
    await chooseCover(context, grantId, setDigest, chosen);
    try {
      const frozen = await freezeAdoptedProjectCover({
        repository: context.repository, project_id: PROJECT, run_id: context.runId,
        principal_id: TRUSTED_CALLER.principal_id, private_candidate_root: root,
      });
      expect(frozen).not.toBeNull();
      expect(frozen!.action_digest).toBe(chosen.sha256);
      expect(frozen!.selection.cover_id).toBe(chosen.cover_id);
      expect(frozen!.cover.relative_path).toBe(chosen.relative_path);
      expect(frozen!.cover.bytes).toBe(bytes[0]!.length);
      // The runtime consumes ONLY the frozen fact, and the bytes it names are the
      // bytes that are on disk.
      const cover = readTaskFrozenCover({
        binding: projectCoverBinding(frozen!), private_candidate_root: root,
        project_id: PROJECT, run_id: context.runId,
      });
      expect(cover).not.toBeNull();
      expect(cover!.absolute_path).toBe(join(root, chosen.relative_path));
      expect(createHash('sha256').update(await readFile(cover!.absolute_path)).digest('hex')).toBe(chosen.sha256);
      expect(cover!.selection_digest).toBe(frozen!.selection.selection_digest);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 60000);

  it('has no cover at all for a run that accepted none', async () => {
    const context = await prepared();
    const grantId = await authorized(context);
    await acceptChapters(context, grantId);
    const frozen = await freezeAdoptedProjectCover({
      repository: context.repository, project_id: PROJECT, run_id: context.runId,
      principal_id: TRUSTED_CALLER.principal_id, private_candidate_root: '/tmp/no-cover-candidates-here',
    });
    expect(frozen).toBeNull();
  }, 60000);
});

describe('the refusals of the cover adoption', () => {
  it('refuses a candidate set of another project, even after the cover was accepted', async () => {
    // The adoption layer keeps its OWN defence: the cover was accepted for real, and
    // the set of another project is still refused when the frozen fact is derived.
    const context = await prepared();
    const grantId = await authorized(context);
    await acceptChapters(context, grantId);
    const bytes = coverBytes();
    const candidates = candidatesOf(bytes);
    const foreign = candidates.map((entry) => ({ ...entry, project_id: 'other-project-01' }));
    const setDigest = projectCoverCandidateSetDigest(candidates);
    await writeCandidateSet(context.root, candidates, bytes);
    const pack = await chooseCover(context, grantId, setDigest, candidates[0]!);
    const facts = await context.repository.transaction((tx) =>
      readCoverAdoptionFacts(tx, { project_id: PROJECT, run_id: context.runId, package_id: pack.package_id }));
    // The candidate set the review named is not the set of this project.
    expect(() => deriveProjectCoverBinding(facts, { candidates: foreign, principal_id: TRUSTED_CALLER.principal_id }))
      .toThrow(/cover candidate set differs/i);
  }, 60000);

  it('refuses approved bytes that are not the bytes of one candidate, even after the cover was accepted', async () => {
    // The adoption layer keeps its OWN defence here too: the confirmed digest has to
    // be the digest of ONE candidate of the reviewed set.
    const context = await prepared();
    const grantId = await authorized(context);
    await acceptChapters(context, grantId);
    const bytes = coverBytes();
    const candidates = candidatesOf(bytes);
    const setDigest = projectCoverCandidateSetDigest(candidates);
    await writeCandidateSet(context.root, candidates, bytes);
    const pack = await chooseCover(context, grantId, setDigest, candidates[0]!);
    const facts = await context.repository.transaction((tx) =>
      readCoverAdoptionFacts(tx, { project_id: PROJECT, run_id: context.runId, package_id: pack.package_id }));
    // The cover was accepted for real. Only ONE thing changes afterwards: the digest
    // the confirmation carries names no candidate of the reviewed set any more.
    const tampered = { ...facts, confirmation: { ...facts.confirmation, action_digest: 'd'.repeat(64) } };
    expect(() => deriveProjectCoverBinding(tampered, { candidates, principal_id: TRUSTED_CALLER.principal_id }))
      .toThrow(/not the bytes of one candidate/i);
  }, 60000);

  it('refuses a packaging attempt of another principal', async () => {
    const context = await prepared();
    const grantId = await authorized(context);
    await acceptChapters(context, grantId);
    const bytes = coverBytes();
    const candidates = candidatesOf(bytes);
    const setDigest = projectCoverCandidateSetDigest(candidates);
    await writeCandidateSet(context.root, candidates, bytes);
    const pack = await chooseCover(context, grantId, setDigest, candidates[0]!);
    const facts = await context.repository.transaction((tx) =>
      readCoverAdoptionFacts(tx, { project_id: PROJECT, run_id: context.runId, package_id: pack.package_id }));
    // The decision was taken by the workbench, not by this principal.
    expect(() => deriveProjectCoverBinding(facts, { candidates, principal_id: 'human-2' })).toThrow();
  }, 60000);

  it('refuses a selection that a bare agent made', async () => {
    const context = await prepared();
    const grantId = await authorized(context);
    await acceptChapters(context, grantId);
    const bytes = coverBytes();
    const candidates = candidatesOf(bytes);
    await writeCandidateSet(context.root, candidates, bytes);
    const pack = await publishCover(context, grantId, projectCoverCandidateSetDigest(candidates));
    // The relay channel is not the trusted surface: the decision is refused there.
    await expect(context.service.decideReview(
      { meta: meta('k-cover'), project_id: PROJECT, run_id: context.runId, package_id: pack.package_id,
        package_version: pack.version, plan_version: 1, input_digest: pack.input_digest,
        output_digest: pack.output_digest, quality_digest: pack.quality_digest, choice: 'accept',
        impact_id: null, plan_sha256: candidates[0]!.sha256 },
      RELAY_CALLER,
    )).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  }, 60000);

  it('refuses an approval of bytes that are not the bytes of a candidate, and writes nothing', async () => {
    const context = await prepared();
    const grantId = await authorized(context);
    await acceptChapters(context, grantId);
    const bytes = coverBytes();
    const candidates = candidatesOf(bytes);
    const setDigest = projectCoverCandidateSetDigest(candidates);
    await writeCandidateSet(context.root, candidates, bytes);
    const pack = await publishCover(context, grantId, setDigest);
    const before = await written(context);
    // The decision names bytes that are not the bytes of any candidate of the set.
    const refusal = await refusalOf(decideCover(context, pack, { ...candidates[0]!, sha256: 'd'.repeat(64) }));
    expect(refusal).toEqual({
      code: 'REVIEW_STALE',
      http: 409,
      message: 'The cover decision does not name one candidate of this set.',
    });
    // No decision, no confirmation, and the cover gate still waits for one.
    expect(await written(context)).toEqual(before);
  }, 60000);

  it('refuses a cover package that was never accepted', async () => {
    const context = await prepared();
    const grantId = await authorized(context);
    await acceptChapters(context, grantId);
    const bytes = coverBytes();
    const candidates = candidatesOf(bytes);
    const pack = await publishCover(context, grantId, projectCoverCandidateSetDigest(candidates));
    await expect(context.repository.transaction((tx) =>
      readCoverAdoptionFacts(tx, { project_id: PROJECT, run_id: context.runId, package_id: pack.package_id })))
      .rejects.toMatchObject({ code: 'RUN_GATE_BLOCKED' });
  }, 60000);

  it('refuses a packaging attempt that names the candidate set of another project, and writes nothing', async () => {
    const context = await prepared();
    const grantId = await authorized(context);
    await acceptChapters(context, grantId);
    const bytes = coverBytes();
    const candidates = candidatesOf(bytes);
    const setDigest = projectCoverCandidateSetDigest(candidates);
    await writeCandidateSet(context.root, candidates, bytes);
    // The review names a set of another project: there is no such set under this one,
    // so the decision is refused where it is taken.
    const pack = await publishCover(context, grantId, setDigest, FOREIGN_SET_ID);
    const before = await written(context);
    const refusal = await refusalOf(decideCover(context, pack, candidates[0]!));
    expect(refusal).toEqual({
      code: 'NOT_FOUND',
      http: 404,
      message: 'The cover candidate set is not there.',
    });
    // No decision, no confirmation, and the cover gate still waits for one.
    expect(await written(context)).toEqual(before);
  }, 60000);

  it('refuses a freeze whose reviewed set is no longer the set on disk, even after the cover was accepted', async () => {
    // The freeze reads the candidate set AGAIN, on its own. The cover was accepted
    // while the set was there; what is on disk now is a set of another project, and
    // the freeze refuses instead of freezing the fact it once read.
    const context = await prepared();
    const grantId = await authorized(context);
    await acceptChapters(context, grantId);
    const bytes = coverBytes();
    const candidates = candidatesOf(bytes);
    const setDigest = projectCoverCandidateSetDigest(candidates);
    const root = context.root;
    await writeCandidateSet(root, candidates, bytes);
    await chooseCover(context, grantId, setDigest, candidates[0]!);

    await rename(join(root, PROJECT, SET_ID), join(root, PROJECT, FOREIGN_SET_ID));

    await expect(freezeAdoptedProjectCover({
      repository: context.repository, project_id: PROJECT, run_id: context.runId,
      principal_id: TRUSTED_CALLER.principal_id, private_candidate_root: root,
    })).rejects.toMatchObject({ code: 'REVIEW_STALE' });
  }, 60000);
});

describe('the cached candidate set is re-derived on read', () => {
  it('refuses a cached set whose recorded candidate identity does not follow from its facts', async () => {
    const bytes = coverBytes();
    const candidates = candidatesOf(bytes);
    const root = await mkdtemp(join(tmpdir(), 'cover-candidates-'));
    await writeCandidateSet(root, candidates, bytes);
    try {
      // The set reads back exactly as it was written.
      const read = await readProjectCoverCandidates({
        private_candidate_root: root, project_id: PROJECT, candidate_set_id: SET_ID,
      });
      expect(read.map((entry) => entry.cover_id)).toEqual(candidates.map((entry) => entry.cover_id));

      // A cached set that carries another candidate identity is not the set that was
      // compiled: the identity is recomputed from the facts instead of being trusted.
      const document = JSON.parse(await readFile(join(root, PROJECT, SET_ID, 'covers.json'), 'utf8')) as {
        covers: Array<{ cover_id: string }>;
      };
      document.covers[0]!.cover_id = `cover-${'0'.repeat(32)}`;
      await writeFile(join(root, PROJECT, SET_ID, 'covers.json'), `${JSON.stringify(document, null, 2)}\n`, { mode: 0o600 });
      await expect(readProjectCoverCandidates({
        private_candidate_root: root, project_id: PROJECT, candidate_set_id: SET_ID,
      })).rejects.toMatchObject({ code: 'COVER_CANDIDATE_INVALID' });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }, 60000);
});

describe('the frozen cover is frozen into the durable task input', () => {
  it('keeps the optional cover binding in the immutable task input', async () => {
    const vectors = JSON.parse(await readFile('docs/agent-driven-v1/cp-a0/contract-vectors.json', 'utf8')) as {
      vectors: Array<{ id: string; value: unknown }>;
    };
    const request = structuredClone(vectors.vectors.find((entry) => entry.id === 'definition:TaskPrepare:valid')!.value) as TaskPrepare;
    const directory = await mkdtemp(join(tmpdir(), 'cover-task-store-'));
    const revisions = new RevisionStore(join(directory, 'host.sqlite'));
    try {
      const ports: CreatedTaskPorts = {
        assertAllowed: () => undefined,
        bindStep: () => undefined,
        assertPrepared: () => undefined,
      };
      const store = new CreatedTaskStore(revisions, ports, () => new Date('2026-12-09T00:00:00.000Z'));
      const withCover: TaskPrepare = {
        ...request,
        cover_binding: {
          format: 'narralens.project-cover-binding@1',
          document: JSON.stringify({ format: 'narralens.project-cover-binding@1', project_id: request.project_id }),
          digest: 'a'.repeat(64),
        },
      };
      const reserved = store.reserve(withCover, 'owner', { job_kind: 'snapshot_publish', max_attempts: 3 });
      // The frozen fact is in the durable input, byte for byte.
      const row = revisions.compose((db) => db.prepare('SELECT request_json FROM created_task_input WHERE job_id=?')
        .get(reserved.task.job_id)) as { request_json: string } | undefined;
      const stored = JSON.parse(String(row?.request_json)) as TaskPrepare;
      expect(stored.cover_binding).toEqual(withCover.cover_binding);
      // The request without the field is still the request it always was.
      const withoutCover: TaskPrepare = {
        ...request,
        meta: { ...request.meta, idempotency_key: 'cover-free-task' },
        execution: { ...request.execution, attempt: request.execution.attempt + 1 },
      };
      expect(store.reserve(withoutCover, 'owner', { job_kind: 'snapshot_publish', max_attempts: 3 }).task.request.cover_binding)
        .toBeUndefined();
      // The frozen input cannot be changed afterwards.
      expect(() => revisions.compose((db) => db.prepare('UPDATE created_task_input SET request_json=? WHERE job_id=?')
        .run('{}', reserved.task.job_id))).toThrow();
    } finally {
      revisions.close();
      await rm(directory, { recursive: true, force: true });
    }
  }, 60000);
});
