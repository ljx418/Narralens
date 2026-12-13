import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chmod, cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  buildCoverSupplementClosure,
  CoverSupplementClosureError,
  type CoverSupplementClosureInput,
} from '../../../src/host/agent-driven/cover-supplement-closure.js';
import { canonicalJson } from '../../../src/host/creative/digest.js';
import type { AssetSource } from '../../../src/contracts/types.js';
import { OPENFILM_UPSTREAM_SHA } from '../../../src/host/engine/engine-binding-store.js';
import {
  freezeProjectCover,
  frozenProjectCoverDigest,
  frozenProjectCoverDocument,
} from '../../../src/host/media/project-cover-freeze.js';
import type { ProjectCoverCandidate, ProjectCoverSelection } from '../../../src/host/media/project-cover-candidate.js';
import { PinnedNativeDraftAssembler } from '../../../src/host/render/native-draft-assembler.js';
import { digestBytes } from '../../../src/host/render/native-draft-plan.js';
import type { NativeDraftAsset, NativeDraftRequest, StagedNativeDraft } from '../../../src/host/render/assembly-ports.js';
import { validateCreatedSourceFact, type CreatedSourceFact } from '../../../src/host/projects/project-creation-store.js';

/**
 * THE COVER SUPPLEMENT CLOSURE.
 *
 * The fixtures are deliberate non-media unit bytes: a real 8x8 PNG, real registry facts
 * and the REAL pinned native assembler for the base closure, so the sidecars under test
 * are the documents the Host actually writes. Nothing here establishes a decode, a
 * render or a delivery: this is a construction contract and its proofs are bytes,
 * digests and facts.
 */
const unitVideo = Buffer.from('unit registry-owned video bytes');
const unitAudio = Buffer.from('unit registry-owned synthetic diagnostic audio bytes');
const unitCover = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAACXBIWXMAAAABAAAAAQBPJcTWAAAAEklEQVR4nGP4y8CAFWEXHbQSAPZwP0G2GkFNAAAAAElFTkSuQmCC',
  'base64',
);
const upstream = '/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b/vendor/openfilm';

const PROJECT = 'project_cover_supplement';
const RUN = 'run_cover_supplement';
const PRINCIPAL = 'principal_cover';
const COVER_ID = `cover-${'a'.repeat(32)}`;
const CANDIDATE_SET_ID = 'b'.repeat(32);
const SELECTION_DIGEST = 'c'.repeat(64);
const SOURCE_SHA = 'd'.repeat(64);
const CANDIDATE_RELATIVE_PATH = 'set-1/cover-selection.png';
const LICENSE = { status: 'cleared' as const, label: 'explicit unit-only fact', commercial_use: true };
const SOURCE = { kind: 'owned' as const, label: 'unit fixture owned by test' };

let root: string;
let source: string;
let candidates: string;
let baseRoot: string;
let baseFact: CreatedSourceFact;
let baseDraft: StagedNativeDraft;
let candidateRoot: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'narralens-cover-supplement-'));
  source = join(root, 'source');
  candidates = join(root, 'candidates');
  candidateRoot = join(root, 'candidate-root');
  await mkdir(source, { recursive: true });
  await mkdir(join(candidates, 'set-1'), { recursive: true });
  await mkdir(candidateRoot, { recursive: true });
  // The real assembler stages into a private directory it owns: the parent of its
  // target has to exist and has to be private, exactly as in the Host runtime.
  for (const owned of ['base', 'base-with-cover', 'clones']) {
    await mkdir(join(root, owned), { recursive: true, mode: 0o700 });
    await chmod(join(root, owned), 0o700);
  }
  await writeFile(join(source, 'video.mp4'), unitVideo);
  await writeFile(join(source, 'voice.wav'), unitAudio);
  await writeFile(join(candidates, CANDIDATE_RELATIVE_PATH), unitCover);
  const assembled = await assembleBase();
  baseRoot = assembled.root;
  baseFact = assembled.fact;
  baseDraft = assembled.draft;
}, 60000);

afterAll(async () => {
  if (root !== undefined) await rm(root, { recursive: true, force: true });
});

function asset(id: string, kind: 'video' | 'audio'): NativeDraftAsset {
  const bytes = kind === 'video' ? unitVideo : unitAudio;
  return {
    project_id: PROJECT,
    asset_id: id,
    absolute_path: join(source, kind === 'video' ? 'video.mp4' : 'voice.wav'),
    sha256: digestBytes(bytes),
    bytes: bytes.length,
    duration_frames: kind === 'video' ? 90 : 60,
    kind,
    mime_type: kind === 'video' ? 'video/mp4' : 'audio/wav',
    source: SOURCE,
    license: LICENSE,
    rights_ref: `rights_${id}`,
    recording_origin: kind === 'audio' ? 'synthetic' : null,
  };
}

function request(
  target: string,
  coverFacts?: Parameters<typeof PinnedNativeDraftAssembler.prototype.prepare>[0]['cover'],
  withVideo = true,
): NativeDraftRequest {
  return {
    project_id: PROJECT,
    target_root: target,
    protected_roots: [source],
    width: 640,
    height: 360,
    script: { kind: 'script', paragraphs: [{ paragraph_id: 'p1', text: 'The actual script.' }, { paragraph_id: 'p2', text: 'Second explanation.' }] },
    storyboard: {
      kind: 'storyboard',
      fps: 30,
      shots: withVideo
        ? [
          { shot_id: 's1', paragraph_id: 'p1', asset_id: 'v1', duration_frames: 30, caption: 'First caption.', concept_text: '' },
          { shot_id: 's2', paragraph_id: 'p2', asset_id: null, duration_frames: 30, caption: 'Second caption.', concept_text: 'Concept text.' },
        ]
        : [
          { shot_id: 's1', paragraph_id: 'p1', asset_id: null, duration_frames: 30, caption: 'First caption.', concept_text: 'First concept.' },
          { shot_id: 's2', paragraph_id: 'p2', asset_id: null, duration_frames: 30, caption: 'Second caption.', concept_text: 'Concept text.' },
        ],
    },
    assets: withVideo ? [asset('v1', 'video'), asset('a1', 'audio')] : [asset('a1', 'audio')],
    narration_asset_id: 'a1',
    ...(coverFacts ? { cover: coverFacts } : {}),
  };
}

/** The cover facts a confirmed intake selection would hand to the plan. */
function nativeCover(): NonNullable<Parameters<typeof PinnedNativeDraftAssembler.prototype.prepare>[0]['cover']> {
  return {
    project_id: PROJECT,
    cover_id: COVER_ID,
    candidate_set_id: CANDIDATE_SET_ID,
    source_asset_id: 'v1',
    absolute_path: join(candidates, CANDIDATE_RELATIVE_PATH),
    sha256: digestBytes(unitCover),
    bytes: unitCover.length,
    width: 8,
    height: 8,
    source: { kind: 'derived', label: SOURCE.label, lineage: ['v1'] },
    license: LICENSE,
    rights_ref: 'rights_v1',
    selection_digest: SELECTION_DIGEST,
  };
}

/**
 * The base closure: the real pinned assembler writes the tree, and the native metadata
 * is written exactly as the preparation processor writes it.
 */
async function assembleBase(withCover = false, withVideo = true): Promise<{ root: string; fact: CreatedSourceFact; draft: StagedNativeDraft }> {
  const target = join(root, withCover ? 'base-with-cover' : 'base', `${Date.now()}-${Math.random().toString(16).slice(2)}`);
  const draft = await new PinnedNativeDraftAssembler(upstream).prepare(request(target, withCover ? nativeCover() : undefined, withVideo));
  const meta = Buffer.from(canonicalJson({
    format: 'narralens.prepared-native-output@1',
    project_id: PROJECT,
    plan_digest: draft.plan_digest,
    fps: draft.fps,
    frame_count: draft.frame_count,
    clip_ids: draft.clip_ids,
    subtitles: draft.subtitles,
    assets: draft.assets,
    subtitle_timing_basis: draft.subtitle_timing_basis,
  }) + '\n');
  await writeFile(join(draft.root, 'prepared-native.json'), meta);
  const roots = [...new Set([...draft.roots, 'prepared-native.json', ...draft.assets.map((entry) => entry.path)])];
  const fact = validateCreatedSourceFact({
    schema_version: 1,
    roots,
    subtitles: draft.subtitles,
    frame_count: draft.frame_count,
    fps: draft.fps,
    assets: draft.assets.map((entry) => ({
      asset_id: entry.asset_id,
      path: entry.path,
      sha256: entry.sha256,
      bytes: entry.bytes,
      duration_frames: entry.duration_frames,
      media_type: entry.media_type,
      source: entry.source,
      license: entry.license,
    })),
  });
  return { root: draft.root, fact, draft };
}

/** A copy of the base closure, so a case may change it without changing the others. */
async function cloneBase(): Promise<{ root: string; fact: CreatedSourceFact }> {
  const destination = join(root, 'clones', `${Date.now()}-${Math.random().toString(16).slice(2)}`);
  await cp(baseRoot, destination, { recursive: true });
  return { root: destination, fact: baseFact };
}

function coverCandidate(overrides: Partial<ProjectCoverCandidate> = {}): ProjectCoverCandidate {
  return {
    cover_id: COVER_ID,
    candidate_set_id: CANDIDATE_SET_ID,
    project_id: PROJECT,
    source_asset_id: 'v1',
    source_sha256: SOURCE_SHA,
    frame_index: 12,
    relative_path: CANDIDATE_RELATIVE_PATH,
    media_type: 'image/png',
    sha256: digestBytes(unitCover),
    bytes: unitCover.length,
    width: 8,
    height: 8,
    source: SOURCE,
    license: LICENSE,
    rights_ref: 'rights_v1',
    ...overrides,
  };
}

function coverSelection(overrides: Partial<ProjectCoverSelection> = {}): ProjectCoverSelection {
  return {
    format: 'narralens.project-cover-selection@1',
    project_id: PROJECT,
    candidate_set_id: CANDIDATE_SET_ID,
    cover_id: COVER_ID,
    sha256: digestBytes(unitCover),
    source_asset_id: 'v1',
    source_sha256: SOURCE_SHA,
    run_id: RUN,
    principal_id: PRINCIPAL,
    answer_ref: 'answer_cover_1',
    confirmed_at: '2026-12-12T00:00:00.000Z',
    selection_digest: SELECTION_DIGEST,
    ...overrides,
  };
}

/** The frozen binding of the confirmed cover, exactly as the Host derives it. */
function frozenBinding(candidate = coverCandidate(), selection = coverSelection()) {
  const frozen = freezeProjectCover({
    selection,
    candidate,
    review_package_id: 'pkg_cover_1',
    package_version: 1,
    decision_id: 'dec_cover_1',
    confirmation_id: 'conf_cover_1',
    action_digest: candidate.sha256,
  });
  return { format: 'narralens.project-cover-binding@1' as const, document: frozenProjectCoverDocument(frozen), digest: frozenProjectCoverDigest(frozen) };
}

/**
 * A binding whose frozen cover carries a provenance of its own.
 *
 * The frozen document is still a well formed binding - it reads back and its digest
 * proves it - so what it carries is the only thing the construction can refuse.
 */
function frozenBindingWithCoverSource(source: AssetSource) {
  const candidate = coverCandidate();
  const frozen = freezeProjectCover({
    selection: coverSelection(),
    candidate,
    review_package_id: 'pkg_cover_1',
    package_version: 1,
    decision_id: 'dec_cover_1',
    confirmation_id: 'conf_cover_1',
    action_digest: candidate.sha256,
  });
  const tampered = { ...frozen, cover: { ...frozen.cover, source } };
  return { format: 'narralens.project-cover-binding@1' as const, document: frozenProjectCoverDocument(tampered), digest: frozenProjectCoverDigest(tampered) };
}

function input(overrides: Partial<CoverSupplementClosureInput> = {}): CoverSupplementClosureInput {
  return {
    project_id: PROJECT,
    run_id: RUN,
    base_root: baseRoot,
    base_fact: baseFact,
    binding: frozenBinding(),
    private_candidate_root: candidates,
    target_root: join(root, 'staging', `${Date.now()}-${Math.random().toString(16).slice(2)}`),
    ...overrides,
  };
}

const codeOf = async (work: Promise<unknown>): Promise<string> => {
  try {
    await work;
  } catch (error) {
    if (error instanceof CoverSupplementClosureError) return error.code;
    throw error;
  }
  throw new Error('The construction was expected to refuse.');
};

describe('the cover supplement closure', () => {
  it('keeps the film and the timeline of the base closure byte for byte', async () => {
    const result = await buildCoverSupplementClosure(input());
    const baseFilm = await readFile(join(baseRoot, 'film.html'));
    const stagedFilm = await readFile(join(result.root, 'film.html'));
    expect(stagedFilm.equals(baseFilm)).toBe(true);
    // The clip graph, the frame count and the frame rate are the base ones.
    const metadata = JSON.parse(await readFile(join(result.root, 'prepared-native.json'), 'utf8')) as {
      frame_count: number; fps: { num: number; den: number }; clip_ids: string[]; subtitles: unknown[];
    };
    expect(metadata.frame_count).toBe(baseDraft.frame_count);
    expect(metadata.fps).toEqual(baseDraft.fps);
    expect(metadata.clip_ids).toEqual(baseDraft.clip_ids);
    expect(metadata.subtitles).toEqual(baseDraft.subtitles);
    expect(metadata.clip_ids).toEqual(['shot-s1', 'shot-s2', 'narration']);
  }, 60000);

  it('adds exactly the frozen cover as a supplement and never as a scene', async () => {
    const result = await buildCoverSupplementClosure(input());
    const coverPath = `cover/cover-${digestBytes(unitCover)}.png`;
    expect(result.cover.relative_path).toBe(coverPath);
    expect(result.cover.asset_id).toBe(`cover-${digestBytes(unitCover).slice(0, 32)}`);
    expect(result.cover.source_asset_id).toBe('v1');
    // The bytes are the frozen bytes.
    expect(await readFile(join(result.root, coverPath))).toEqual(unitCover);
    // The film does not reference it: a cover is never a scene.
    expect(await readFile(join(result.root, 'film.html'), 'utf8')).not.toContain(coverPath);
    // It is a root of the closure and an asset of the committed facts.
    expect(result.fact.roots[0]).toBe('film.html');
    expect(result.fact.roots).toContain(coverPath);
    const staged = result.fact.assets.find((entry) => entry.path === coverPath);
    expect(staged).toBeDefined();
    expect(staged!.asset_id).toBe(result.cover.asset_id);
    expect(staged!.media_type).toBe('image/png');
    expect(staged!.duration_frames).toBe(0);
    expect(staged!.sha256).toBe(digestBytes(unitCover));
    // The source digest manifest carries it as an asset, with these bytes.
    const committed = result.manifest.assets.find((entry) => entry.path === coverPath);
    expect(committed).toBeDefined();
    expect(committed!.sha256).toBe(digestBytes(unitCover));
    expect(committed!.size).toBe(unitCover.length);
  }, 60000);

  it('states the cover in the draft plan, the native metadata and the rights document', async () => {
    const result = await buildCoverSupplementClosure(input());
    const draft = JSON.parse(await readFile(join(result.root, 'draft-plan.json'), 'utf8')) as {
      cover: Record<string, unknown>;
    };
    expect(draft.cover.cover_id).toBe(COVER_ID);
    expect(draft.cover.candidate_set_id).toBe(CANDIDATE_SET_ID);
    expect(draft.cover.selection_digest).toBe(SELECTION_DIGEST);
    expect(draft.cover.sha256).toBe(digestBytes(unitCover));
    const metadata = JSON.parse(await readFile(join(result.root, 'prepared-native.json'), 'utf8')) as {
      plan_digest: string; assets: { asset_id: string; path: string }[];
    };
    const rights = JSON.parse(await readFile(join(result.root, 'rights.json'), 'utf8')) as { assets: unknown[] };
    expect(metadata.plan_digest).toBe(result.plan_digest);
    expect(metadata.assets.map((entry) => entry.path)).toContain(result.cover.relative_path);
    // The rights document states exactly the assets of the metadata.
    expect(canonicalJson(rights.assets)).toBe(canonicalJson(metadata.assets));
    // The plan digest is the digest of the plan TEXT, exactly as the assembler states
    // it: the file carries that text and one newline, the digest covers the text.
    const planText = await readFile(join(result.root, 'draft-plan.json'), 'utf8');
    expect(planText.endsWith('\n')).toBe(true);
    expect(result.plan_digest).toBe(digestBytes(Buffer.from(planText.slice(0, -1), 'utf8')));
  }, 60000);

  it('returns the file hashes of the whole closure and is deterministic', async () => {
    const first = await buildCoverSupplementClosure(input());
    const second = await buildCoverSupplementClosure(input());
    expect(first.source_digest).toBe(second.source_digest);
    expect(first.plan_digest).toBe(second.plan_digest);
    expect(canonicalJson(first.fact)).toBe(canonicalJson(second.fact));
    expect(canonicalJson(first.files)).toBe(canonicalJson(second.files));
    const film = first.files.find((file) => file.relative_path === 'film.html');
    expect(film).toBeDefined();
    expect(film!.sha256).toBe(digestBytes(await readFile(join(baseRoot, 'film.html'))));
    // Every file of the closure is accounted for, with its own digest.
    expect(first.files.length).toBeGreaterThan(4);
    for (const file of first.files) {
      const bytes = await readFile(join(first.root, file.relative_path));
      expect(bytes.length).toBe(file.bytes);
      expect(digestBytes(bytes)).toBe(file.sha256);
    }
  }, 60000);
});

describe('the cover supplement closure refuses', () => {
  it('a binding that is not the fact that was frozen', async () => {
    const binding = frozenBinding();
    expect(await codeOf(buildCoverSupplementClosure(input({ binding: { ...binding, digest: 'e'.repeat(64) } })))).toBe('BINDING_INVALID');
    expect(await codeOf(buildCoverSupplementClosure(input({ binding: { ...binding, document: binding.document.slice(0, -2) } })))).toBe('BINDING_INVALID');
  }, 60000);

  it('a cover of another project and a cover of another run', async () => {
    const foreign = frozenBinding(coverCandidate({ project_id: 'project_other' }), coverSelection({ project_id: 'project_other' }));
    expect(await codeOf(buildCoverSupplementClosure(input({ binding: foreign })))).toBe('PROJECT_MISMATCH');
    const otherRun = frozenBinding(coverCandidate(), coverSelection({ run_id: 'run_other' }));
    expect(await codeOf(buildCoverSupplementClosure(input({ binding: otherRun })))).toBe('RUN_MISMATCH');
  }, 60000);

  it('cover bytes that are missing and cover bytes that changed', async () => {
    const missing = await cloneBase();
    const candidateDirectory = join(root, 'missing-candidates');
    await mkdir(candidateDirectory, { recursive: true });
    expect(await codeOf(buildCoverSupplementClosure(input({
      base_root: missing.root,
      base_fact: missing.fact,
      private_candidate_root: candidateDirectory,
    })))).toBe('COVER_BYTES_MISSING');

    const changed = await cloneBase();
    const changedCandidates = join(root, 'changed-candidates');
    await mkdir(join(changedCandidates, 'set-1'), { recursive: true });
    const drifted = Buffer.from(unitCover);
    drifted[drifted.length - 1] = (drifted[drifted.length - 1]! + 1) % 256;
    await writeFile(join(changedCandidates, CANDIDATE_RELATIVE_PATH), drifted);
    expect(await codeOf(buildCoverSupplementClosure(input({
      base_root: changed.root,
      base_fact: changed.fact,
      private_candidate_root: changedCandidates,
    })))).toBe('COVER_BYTES_CHANGED');
  }, 60000);

  it('cover bytes that are a link', async () => {
    const linked = join(root, 'linked-candidates');
    await mkdir(join(linked, 'set-1'), { recursive: true });
    await symlink(join(candidates, CANDIDATE_RELATIVE_PATH), join(linked, CANDIDATE_RELATIVE_PATH));
    expect(await codeOf(buildCoverSupplementClosure(input({ private_candidate_root: linked })))).toBe('PATH_ESCAPE');
  }, 60000);

  it('a cover whose rights chain is not the rights chain of its source asset', async () => {
    const otherRights = frozenBinding(
      coverCandidate({ license: { status: 'cleared', label: 'another label', commercial_use: true }, rights_ref: 'rights_other' }),
      coverSelection(),
    );
    expect(await codeOf(buildCoverSupplementClosure(input({ binding: otherRights })))).toBe('RIGHTS_MISMATCH');
  }, 60000);

  it('a cover whose source asset is not a registered asset of the closure', async () => {
    // The base closure was assembled without the video asset the cover was taken from.
    const withoutVideo = await assembleBase(false, false);
    expect(await codeOf(buildCoverSupplementClosure(input({
      base_root: withoutVideo.root,
      base_fact: withoutVideo.fact,
    })))).toBe('SOURCE_ASSET_UNKNOWN');
  }, 60000);

  it('a cover that does not name the asset it was derived from', async () => {
    const binding = frozenBindingWithCoverSource({ kind: 'owned', label: 'a cover that claims no lineage' });
    expect(await codeOf(buildCoverSupplementClosure(input({ binding })))).toBe('COVER_PROVENANCE_INVALID');
  }, 60000);

  it('a malformed sidecar and a rights document that does not state its assets', async () => {
    const malformed = await cloneBase();
    await writeFile(join(malformed.root, 'rights.json'), '{ "format": "narralens.staged-rights@1" }\n');
    expect(await codeOf(buildCoverSupplementClosure(input({ base_root: malformed.root, base_fact: malformed.fact })))).toBe('SIDECAR_MALFORMED');

    const driftedRights = await cloneBase();
    const rights = JSON.parse(await readFile(join(driftedRights.root, 'rights.json'), 'utf8')) as { assets: unknown[] };
    rights.assets = [];
    await writeFile(join(driftedRights.root, 'rights.json'), canonicalJson(rights) + '\n');
    expect(await codeOf(buildCoverSupplementClosure(input({ base_root: driftedRights.root, base_fact: driftedRights.fact })))).toBe('RIGHTS_MISMATCH');
  }, 60000);

  it('a closure whose geometry is not the geometry that was committed', async () => {
    const drifted = await cloneBase();
    const metadata = JSON.parse(await readFile(join(drifted.root, 'prepared-native.json'), 'utf8')) as { frame_count: number };
    metadata.frame_count = metadata.frame_count + 1;
    await writeFile(join(drifted.root, 'prepared-native.json'), canonicalJson(metadata) + '\n');
    expect(await codeOf(buildCoverSupplementClosure(input({ base_root: drifted.root, base_fact: drifted.fact })))).toBe('GEOMETRY_CHANGED');
  }, 60000);

  it('a film that is not the film that was declared', async () => {
    const drifted = await cloneBase();
    const film = await readFile(join(drifted.root, 'film.html'), 'utf8');
    await writeFile(join(drifted.root, 'film.html'), film.replace('Native draft', 'Native draft!'));
    expect(await codeOf(buildCoverSupplementClosure(input({
      base_root: drifted.root,
      base_fact: drifted.fact,
      expected_film_sha256: digestBytes(Buffer.from(film, 'utf8')),
    })))).toBe('FILM_CHANGED');
  }, 60000);

  it('a closure that already carries a cover', async () => {
    const withCover = await assembleBase(true);
    expect(await codeOf(buildCoverSupplementClosure(input({
      base_root: withCover.root,
      base_fact: withCover.fact,
    })))).toBe('DUPLICATE_ASSET');
  }, 60000);

  it('a closure that carries a file no root declares', async () => {
    const leaked = await cloneBase();
    await writeFile(join(leaked.root, 'unrooted.txt'), 'a file that no root declares');
    expect(await codeOf(buildCoverSupplementClosure(input({ base_root: leaked.root, base_fact: leaked.fact })))).toBe('BASE_CLOSURE_INVALID');
  }, 60000);

  it('a staging root that already exists and a staging root that overlaps the base', async () => {
    const existing = join(root, 'existing-staging');
    await mkdir(existing, { recursive: true });
    expect(await codeOf(buildCoverSupplementClosure(input({ target_root: existing })))).toBe('TARGET_INVALID');
    expect(await codeOf(buildCoverSupplementClosure(input({ target_root: join(baseRoot, 'staging') })))).toBe('TARGET_INVALID');
  }, 60000);

  it('leaves no staging root behind when it refuses', async () => {
    const malformed = await cloneBase();
    await writeFile(join(malformed.root, 'rights.json'), 'not a document\n');
    const target = join(root, 'staging', `refused-${Date.now()}`);
    expect(await codeOf(buildCoverSupplementClosure(input({
      target_root: target,
      base_root: malformed.root,
      base_fact: malformed.fact,
    })))).toBe('SIDECAR_MALFORMED');
    expect(existsSync(target)).toBe(false);
  }, 60000);

  it('leaves no staging root behind when it refuses after it built one', async () => {
    // A base whose film names the cover: the closure is staged first, and the refusal
    // happens on the staged bytes, so the staging root exists when the refusal lands.
    const referencing = await cloneBase();
    const coverPath = `cover/cover-${digestBytes(unitCover)}.png`;
    const film = await readFile(join(referencing.root, 'film.html'), 'utf8');
    await writeFile(join(referencing.root, 'film.html'), film.replace('<title>Native draft</title>', `<title>Native draft ${coverPath}</title>`));
    const target = join(root, 'staging', `refused-after-build-${Date.now()}`);
    expect(await codeOf(buildCoverSupplementClosure(input({
      target_root: target,
      base_root: referencing.root,
      base_fact: referencing.fact,
    })))).toBe('GEOMETRY_CHANGED');
    expect(existsSync(target)).toBe(false);
  }, 60000);
});
