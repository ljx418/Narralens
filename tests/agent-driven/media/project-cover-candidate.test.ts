import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { createdProjectFixture } from '../integration/helpers/created-project-fixture.js';
import { LocalAssetRegistry } from '../../../src/host/agent-driven/local-asset-registry.js';
import { createTrustedCallerContext } from '../../../src/host/creative/trusted-context.js';
import {
  ProjectCoverError,
  bindProjectCoverSelection,
  produceProjectCoverCandidates,
  projectCoverDraftFacts,
  projectCoverRefusalCode,
  readProjectCoverCandidates,
  verifyProjectCoverSelection,
} from '../../../src/host/media/project-cover-candidate.js';
import type { ProjectCoverConfirmation, ProjectCoverResolver, ProjectCoverScope } from '../../../src/host/media/project-cover-candidate.js';

/**
 * The project cover candidate step, proved against the real local asset registry.
 *
 * The fixture is a single local temp project with one synthetic video that is really
 * registered: the registry really owns it, really re-hashes it on resolve and really
 * refuses it when it is not there. The frames are really decoded and the PNGs are
 * really written. Nothing here is mocked.
 */
const exec = promisify(execFile);
const WIDTH = 160;
const HEIGHT = 90;
const FRAMES = 60;

interface Fixture {
  readonly f: Awaited<ReturnType<typeof createdProjectFixture>>;
  readonly registry: LocalAssetRegistry;
  readonly resolver: ProjectCoverResolver;
  readonly caller: ReturnType<typeof createTrustedCallerContext>;
  readonly candidates: string;
  readonly assetId: string;
  readonly assetSha256: string;
  readonly fps: { readonly num: number; readonly den: number };
}

const scope: ProjectCoverScope = { run_id: 'run-cover-1', principal_id: 'owner' };
const confirmation: ProjectCoverConfirmation = {
  format: 'narralens.project-cover-confirmation@1', project_id: '', run_id: scope.run_id,
  principal_id: scope.principal_id, answer_ref: 'answer-7', confirmed_at: '2026-02-03T04:05:06.000Z',
};

/** A video with real, different frames: two positions really give two pictures. */
async function makeVideo(path: string, fps: number): Promise<{ sha256: string; bytes: number }> {
  const raw = `${path}.raw`;
  const frame = Buffer.alloc(WIDTH * HEIGHT * 3);
  const pixels = Buffer.alloc(frame.length * FRAMES);
  for (let index = 0; index < FRAMES; index += 1) {
    for (let y = 0; y < HEIGHT; y += 1) {
      for (let x = 0; x < WIDTH; x += 1) {
        const offset = index * frame.length + (y * WIDTH + x) * 3;
        pixels[offset] = Math.trunc((x * 255) / WIDTH);
        pixels[offset + 1] = Math.trunc((y * 255) / HEIGHT);
        pixels[offset + 2] = Math.trunc((index * 255) / FRAMES);
      }
    }
  }
  await writeFile(raw, pixels);
  await exec('ffmpeg', ['-hide_banner', '-nostdin', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24',
    '-s', `${WIDTH}x${HEIGHT}`, '-r', String(fps), '-i', raw, '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    '-r', String(fps), path]);
  await rm(raw, { force: true });
  const bytes = await readFile(path);
  return { sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length };
}

async function refusal(action: Promise<unknown>): Promise<ProjectCoverError> {
  try {
    await action;
  } catch (error) {
    expect(error).toBeInstanceOf(ProjectCoverError);
    return error as ProjectCoverError;
  }
  throw new Error('the step was expected to refuse');
}

describe('the project cover candidate step', () => {
  let fixture: Fixture;

  beforeAll(async () => {
    const f = await createdProjectFixture({ localInputs: true });
    const registry = new LocalAssetRegistry(f.host.revisions, f.app.creation, {
      sourceRoot: join(f.root, 'inputs'), storageRoot: join(f.root, 'local-assets'),
      projectsRoot: join(f.root, 'projects'), snapshotsRoot: join(f.root, 'snapshots'),
    });
    const caller = createTrustedCallerContext({ principal_id: 'owner', channel: 'trusted_ui', source: 'trusted_ui', session_ref: 'cover-fixture' });
    const fact = f.app.creation.sourceFact(f.projectId, f.commit.snapshot_id);
    if (!fact) throw new Error('The fixture project has no source fact');
    const fps = fact.fps;
    const source = join(f.root, 'inputs', 'video.mp4');
    const made = await makeVideo(source, fps.num / fps.den);
    const asset = await registry.import({ project_id: f.projectId, idempotency_key: 'cover-source', relative_path: 'video.mp4',
      expected_sha256: made.sha256, kind: 'video', source: { kind: 'generated', label: 'Synthetic local diagnostic video' },
      license: { status: 'cleared', label: 'Diagnostic fixture only', commercial_use: true }, recording_origin: null,
      attestation_ref: 'cover-fixture-source' }, caller);
    const candidates = join(f.root, 'cover-candidates');
    await mkdir(candidates, { mode: 0o700 });
    fixture = { f, registry, resolver: { resolve: (project, assetId, who) => registry.resolve(project, assetId, who) },
      caller, candidates, assetId: asset.asset_id, assetSha256: asset.sha256, fps };
  }, 120000);

  afterAll(async () => {
    await fixture?.registry.close();
    await fixture?.f.close();
  });

  it('produces project-private candidate facts out of a registered asset and reads them back', async () => {
    const candidates = await produceProjectCoverCandidates({
      resolver: fixture.resolver, caller: fixture.caller, project_id: fixture.f.projectId, asset_id: fixture.assetId,
      fps: fixture.fps, frame_indices: [3, 11], private_candidate_root: fixture.candidates,
    });
    expect(candidates).toHaveLength(2);
    const [first, second] = candidates;
    expect(first!.frame_index).toBe(3);
    expect(second!.frame_index).toBe(11);
    expect(first!.media_type).toBe('image/png');
    expect(first!.width).toBe(WIDTH);
    expect(first!.height).toBe(HEIGHT);
    expect(first!.sha256).not.toBe(second!.sha256);
    expect(first!.cover_id).not.toBe(second!.cover_id);
    expect(first!.candidate_set_id).toBe(second!.candidate_set_id);
    expect(first!.project_id).toBe(fixture.f.projectId);
    expect(first!.source_asset_id).toBe(fixture.assetId);
    expect(first!.source_sha256).toBe(fixture.assetSha256);
    // The rights of the registered asset are carried through unchanged.
    expect(first!.license).toEqual({ status: 'cleared', label: 'Diagnostic fixture only', commercial_use: true });
    expect(first!.rights_ref).toMatch(/^rights_[A-Za-z0-9]{56}$/u);

    // The facts are readable back, and they are the facts of the bytes on disk.
    const read = await readProjectCoverCandidates({ private_candidate_root: fixture.candidates, project_id: fixture.f.projectId, candidate_set_id: first!.candidate_set_id });
    expect(read.map(candidate => candidate.sha256)).toEqual(candidates.map(candidate => candidate.sha256));
    expect(read.map(candidate => candidate.cover_id)).toEqual(candidates.map(candidate => candidate.cover_id));

    // The candidate is a real, readable picture.
    const file = join(fixture.candidates, first!.relative_path);
    const bytes = await readFile(file);
    expect(bytes.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(first!.sha256);
    const probe = await exec('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_name,width,height,nb_read_frames', '-of', 'json', file]);
    const stream = (JSON.parse(probe.stdout) as { streams?: Array<{ codec_name?: string; width?: number; height?: number; nb_read_frames?: string }> }).streams?.[0];
    expect(stream?.codec_name).toBe('png');
    expect(stream?.width).toBe(WIDTH);
    expect(Number(stream?.nb_read_frames)).toBe(1);

    // The registered source is read, never written.
    const source = await readFile(join(fixture.f.root, 'inputs', 'video.mp4'));
    expect(createHash('sha256').update(source).digest('hex')).toBe(fixture.assetSha256);
    // The protected path never becomes a public fact.
    const text = JSON.stringify(candidates);
    expect(text).not.toContain(fixture.f.root);
    expect(text).not.toContain('inputs');
  }, 120000);

  it('binds ONE confirmed selection to the candidate set and to the exact bytes', async () => {
    const candidates = await produceProjectCoverCandidates({ resolver: fixture.resolver, caller: fixture.caller,
      project_id: fixture.f.projectId, asset_id: fixture.assetId, fps: fixture.fps, frame_indices: [3, 11],
      private_candidate_root: fixture.candidates });
    const chosen = candidates[0]!;
    const confirmed = { ...confirmation, project_id: fixture.f.projectId };
    const selection = bindProjectCoverSelection({ candidates, project_id: fixture.f.projectId,
      candidate_set_id: chosen.candidate_set_id, cover_id: chosen.cover_id, sha256: chosen.sha256,
      confirmation: confirmed, scope });
    expect(selection.format).toBe('narralens.project-cover-selection@1');
    expect(selection.cover_id).toBe(chosen.cover_id);
    expect(selection.sha256).toBe(chosen.sha256);
    expect(selection.source_asset_id).toBe(fixture.assetId);
    expect(selection.run_id).toBe(scope.run_id);
    expect(selection.principal_id).toBe(scope.principal_id);
    expect(selection.answer_ref).toBe('answer-7');
    expect(selection.selection_digest).toMatch(/^[a-f0-9]{64}$/u);

    // The frozen selection is recognised as itself.
    const recognised = verifyProjectCoverSelection({ selection, candidates, confirmation: confirmed, scope });
    expect(recognised.cover_id).toBe(chosen.cover_id);

    // A spoken label is not part of the binding: the same facts bind the same way.
    const labelled = bindProjectCoverSelection({ candidates, project_id: fixture.f.projectId,
      candidate_set_id: chosen.candidate_set_id, cover_id: chosen.cover_id, sha256: chosen.sha256,
      confirmation: { ...confirmed, label: 'the red one' } as ProjectCoverConfirmation, scope });
    expect(labelled.selection_digest).toBe(selection.selection_digest);
  }, 120000);

  it('refuses a selection that was never confirmed', async () => {
    const candidates = await produceProjectCoverCandidates({ resolver: fixture.resolver, caller: fixture.caller,
      project_id: fixture.f.projectId, asset_id: fixture.assetId, fps: fixture.fps, frame_indices: [3, 11],
      private_candidate_root: fixture.candidates });
    const chosen = candidates[0]!;
    const confirmed = { ...confirmation, project_id: fixture.f.projectId };
    const select = (confirmationFacts: ProjectCoverConfirmation, runScope: ProjectCoverScope = scope) =>
      bindProjectCoverSelection({ candidates, project_id: fixture.f.projectId, candidate_set_id: chosen.candidate_set_id,
        cover_id: chosen.cover_id, sha256: chosen.sha256, confirmation: confirmationFacts, scope: runScope });

    // A confirmation of another Run scope.
    expect((await refusal(Promise.resolve().then(() => select(confirmed, { run_id: 'run-other', principal_id: scope.principal_id })))).code).toBe('COVER_SELECTION_UNCONFIRMED');
    expect((await refusal(Promise.resolve().then(() => select(confirmed, { run_id: scope.run_id, principal_id: 'someone-else' })))).code).toBe('COVER_SELECTION_UNCONFIRMED');
    // A confirmation that is not a confirmation at all.
    expect((await refusal(Promise.resolve().then(() => select({ ...confirmed, format: 'narralens.something-else@1' } as unknown as ProjectCoverConfirmation)))).code).toBe('COVER_SELECTION_UNCONFIRMED');
    expect((await refusal(Promise.resolve().then(() => select({ ...confirmed, answer_ref: '' })))).code).toBe('COVER_SELECTION_UNCONFIRMED');
    expect((await refusal(Promise.resolve().then(() => select({ ...confirmed, confirmed_at: 'not a date' })))).code).toBe('COVER_SELECTION_UNCONFIRMED');
  }, 120000);

  it('refuses a selection that names other bytes or another candidate', async () => {
    const candidates = await produceProjectCoverCandidates({ resolver: fixture.resolver, caller: fixture.caller,
      project_id: fixture.f.projectId, asset_id: fixture.assetId, fps: fixture.fps, frame_indices: [3, 11],
      private_candidate_root: fixture.candidates });
    const confirmed = { ...confirmation, project_id: fixture.f.projectId };
    const chosen = candidates[0]!;
    const other = candidates[1]!;
    // The digest of another candidate under the identifier of this one.
    expect((await refusal(Promise.resolve().then(() => bindProjectCoverSelection({ candidates, project_id: fixture.f.projectId,
      candidate_set_id: chosen.candidate_set_id, cover_id: chosen.cover_id, sha256: other.sha256, confirmation: confirmed, scope })))).code).toBe('COVER_DIGEST_MISMATCH');
    // A candidate that is not in the set.
    expect((await refusal(Promise.resolve().then(() => bindProjectCoverSelection({ candidates, project_id: fixture.f.projectId,
      candidate_set_id: chosen.candidate_set_id, cover_id: `cover-${'9'.repeat(32)}`, sha256: chosen.sha256, confirmation: confirmed, scope })))).code).toBe('COVER_CANDIDATE_UNKNOWN');
  }, 120000);

  it('refuses a selection of another project', async () => {
    const candidates = await produceProjectCoverCandidates({ resolver: fixture.resolver, caller: fixture.caller,
      project_id: fixture.f.projectId, asset_id: fixture.assetId, fps: fixture.fps, frame_indices: [3, 11],
      private_candidate_root: fixture.candidates });
    const chosen = candidates[0]!;
    const foreign = { ...confirmation, project_id: 'other-project-01' };
    const error = await refusal(Promise.resolve().then(() => bindProjectCoverSelection({ candidates, project_id: 'other-project-01',
      candidate_set_id: chosen.candidate_set_id, cover_id: chosen.cover_id, sha256: chosen.sha256, confirmation: foreign, scope })));
    expect(error.code).toBe('COVER_PROJECT_MISMATCH');
  }, 120000);

  it('refuses a candidate set that belongs to another project', async () => {
    const candidates = await produceProjectCoverCandidates({ resolver: fixture.resolver, caller: fixture.caller,
      project_id: fixture.f.projectId, asset_id: fixture.assetId, fps: fixture.fps, frame_indices: [3, 11],
      private_candidate_root: fixture.candidates });
    const chosen = candidates[0]!;
    // The same set, planted under another project.
    await cp(join(fixture.candidates, fixture.f.projectId), join(fixture.candidates, 'other-project-01'), { recursive: true });
    const error = await refusal(readProjectCoverCandidates({ private_candidate_root: fixture.candidates,
      project_id: 'other-project-01', candidate_set_id: chosen.candidate_set_id }));
    expect(error.code).toBe('COVER_PROJECT_MISMATCH');
    // A set that this project does not have.
    const unknown = await refusal(readProjectCoverCandidates({ private_candidate_root: fixture.candidates,
      project_id: fixture.f.projectId, candidate_set_id: '0'.repeat(32) }));
    expect(unknown.code).toBe('COVER_CANDIDATE_UNKNOWN');
  }, 120000);

  it('recognises only the frozen selection and not the latest candidate set', async () => {
    const first = await produceProjectCoverCandidates({ resolver: fixture.resolver, caller: fixture.caller,
      project_id: fixture.f.projectId, asset_id: fixture.assetId, fps: fixture.fps, frame_indices: [3, 11],
      private_candidate_root: fixture.candidates });
    const chosen = first[0]!;
    const confirmed = { ...confirmation, project_id: fixture.f.projectId };
    const selection = bindProjectCoverSelection({ candidates: first, project_id: fixture.f.projectId,
      candidate_set_id: chosen.candidate_set_id, cover_id: chosen.cover_id, sha256: chosen.sha256, confirmation: confirmed, scope });
    // A later set of the same asset is a different set with different bytes.
    const later = await produceProjectCoverCandidates({ resolver: fixture.resolver, caller: fixture.caller,
      project_id: fixture.f.projectId, asset_id: fixture.assetId, fps: fixture.fps, frame_indices: [7, 23],
      private_candidate_root: fixture.candidates });
    expect(later[0]!.candidate_set_id).not.toBe(chosen.candidate_set_id);
    const error = await refusal(Promise.resolve().then(() => verifyProjectCoverSelection({ selection, candidates: later, confirmation: confirmed, scope })));
    expect(error.code).toBe('COVER_CANDIDATE_UNKNOWN');
    // The old binding is still the old binding.
    expect(verifyProjectCoverSelection({ selection, candidates: first, confirmation: confirmed, scope }).cover_id).toBe(chosen.cover_id);
  }, 120000);

  it('refuses a selection a client made up', async () => {
    const candidates = await produceProjectCoverCandidates({ resolver: fixture.resolver, caller: fixture.caller,
      project_id: fixture.f.projectId, asset_id: fixture.assetId, fps: fixture.fps, frame_indices: [3, 11],
      private_candidate_root: fixture.candidates });
    const chosen = candidates[0]!;
    const confirmed = { ...confirmation, project_id: fixture.f.projectId };
    const made = { format: 'narralens.project-cover-selection@1' as const, project_id: fixture.f.projectId,
      candidate_set_id: chosen.candidate_set_id, cover_id: chosen.cover_id, sha256: chosen.sha256,
      source_asset_id: fixture.assetId, source_sha256: fixture.assetSha256, run_id: scope.run_id, principal_id: scope.principal_id,
      answer_ref: 'answer-7', confirmed_at: confirmed.confirmed_at, selection_digest: '0'.repeat(64) };
    const error = await refusal(Promise.resolve().then(() => verifyProjectCoverSelection({ selection: made, candidates, confirmation: confirmed, scope })));
    expect(error.code).toBe('COVER_SELECTION_UNCONFIRMED');
  }, 120000);

  it('refuses a candidate whose bytes drifted on disk', async () => {
    const candidates = await produceProjectCoverCandidates({ resolver: fixture.resolver, caller: fixture.caller,
      project_id: fixture.f.projectId, asset_id: fixture.assetId, fps: fixture.fps, frame_indices: [13, 19],
      private_candidate_root: fixture.candidates });
    const chosen = candidates[0]!;
    const file = join(fixture.candidates, chosen.relative_path);
    const bytes = await readFile(file);
    bytes[Math.floor(bytes.length / 2)] = (bytes[Math.floor(bytes.length / 2)]! + 1) % 256;
    await writeFile(file, bytes);
    const error = await refusal(readProjectCoverCandidates({ private_candidate_root: fixture.candidates,
      project_id: fixture.f.projectId, candidate_set_id: chosen.candidate_set_id }));
    expect(error.code).toBe('COVER_CANDIDATE_INVALID');
    // The registered source was never touched by any of it.
    const source = await readFile(join(fixture.f.root, 'inputs', 'video.mp4'));
    expect(createHash('sha256').update(source).digest('hex')).toBe(fixture.assetSha256);
  }, 120000);

  it('refuses an asset that is not registered', async () => {
    // The registry owns that refusal; this step never invents an authority of its own.
    let failed: unknown;
    try {
      await produceProjectCoverCandidates({ resolver: fixture.resolver, caller: fixture.caller,
        project_id: fixture.f.projectId, asset_id: 'asset_not_registered', fps: fixture.fps, frame_indices: [3, 11],
        private_candidate_root: fixture.candidates });
    } catch (error) { failed = error; }
    expect(failed).toBeDefined();
    expect(failed).not.toBeInstanceOf(ProjectCoverError);
    // The candidate root holds nothing of a refused step.
    const entries = await readdir(fixture.candidates);
    expect(entries.every(entry => entry === fixture.f.projectId || entry === 'other-project-01')).toBe(true);
  }, 120000);

  it('hands the plan the facts of the selected cover and of its rights chain', async () => {
    const candidates = await produceProjectCoverCandidates({ resolver: fixture.resolver, caller: fixture.caller,
      project_id: fixture.f.projectId, asset_id: fixture.assetId, fps: fixture.fps, frame_indices: [3, 11],
      private_candidate_root: fixture.candidates });
    const chosen = candidates[0]!;
    const confirmed = { ...confirmation, project_id: fixture.f.projectId };
    const selection = bindProjectCoverSelection({ candidates, project_id: fixture.f.projectId,
      candidate_set_id: chosen.candidate_set_id, cover_id: chosen.cover_id, sha256: chosen.sha256, confirmation: confirmed, scope });
    const facts = projectCoverDraftFacts(selection, chosen);
    expect(facts.cover_id).toBe(chosen.cover_id);
    expect(facts.source_asset_id).toBe(fixture.assetId);
    expect(facts.sha256).toBe(chosen.sha256);
    expect(facts.bytes).toBe(chosen.bytes);
    expect(facts.rights_ref).toBe(chosen.rights_ref);
    expect(facts.license).toEqual(chosen.license);
    expect(facts.selection_digest).toBe(selection.selection_digest);
    // The staged cover is derived from the registered asset and inherits its rights.
    expect(facts.source).toEqual({ kind: 'derived', label: chosen.source.label, lineage: [fixture.assetId] });
    // A selection and a candidate that do not belong together are refused.
    expect((await refusal(Promise.resolve().then(() => projectCoverDraftFacts(selection, candidates[1]!)))).code).toBe('COVER_DIGEST_MISMATCH');
  }, 120000);

  it('answers every refusal with a code the wire already allows', () => {
    for (const code of ['COVER_SOURCE_INVALID', 'COVER_CANDIDATE_UNKNOWN', 'COVER_PROJECT_MISMATCH', 'COVER_DIGEST_MISMATCH',
      'COVER_SELECTION_UNCONFIRMED', 'COVER_CANDIDATE_INVALID'] as const) {
      expect(projectCoverRefusalCode(new ProjectCoverError(code, 'x'))).toBe('INVALID_REQUEST');
    }
    expect(projectCoverRefusalCode(new ProjectCoverError('COVER_CANCELLED', 'x'))).toBe('CAPABILITY_UNAVAILABLE');
    expect(projectCoverRefusalCode(new Error('not ours'))).toBe('CAPABILITY_UNAVAILABLE');
  });
});
