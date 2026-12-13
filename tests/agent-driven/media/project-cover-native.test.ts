import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { NativeDraftAsset, NativeDraftCover, NativeDraftRequest } from '../../../src/host/render/assembly-ports.js';
import { PinnedNativeDraftAssembler } from '../../../src/host/render/native-draft-assembler.js';
import { digestBytes, planNativeDraft } from '../../../src/host/render/native-draft-plan.js';
import { computeSourceDigest } from '../../../src/host/engine/source-digest-v1.js';

/**
 * The confirmed cover inside the native draft.
 *
 * These bytes are deliberate non-media unit fixtures: a real 8x8 PNG, real registry
 * facts and the real pinned assembler. No test here establishes a decode, a render,
 * a visible caption or a native loaded ack.
 */
const unitVideo = Buffer.from('unit registry-owned video bytes');
const unitAudio = Buffer.from('unit registry-owned synthetic diagnostic audio bytes');
// A real 8x8 PNG. Its digest and its size are facts the plan and the tree agree on.
const unitCover = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAACXBIWXMAAAABAAAAAQBPJcTWAAAAEklEQVR4nGP4y8CAFWEXHbQSAPZwP0G2GkFNAAAAAElFTkSuQmCC', 'base64');
const upstream = '/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b/vendor/openfilm';
const ENGINE_UPSTREAM_SHA = 'e70d9d93c7bebe3d634ff2caa6f7a738cdde59d3';

let root: string, source: string, stage: string, protectedRoot: string, candidates: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'narralens-cover-native-'));
  source = join(root, 'source'); stage = join(root, 'private'); protectedRoot = join(root, 'snapshot'); candidates = join(root, 'candidates');
  for (const path of [root, source, stage, protectedRoot, candidates]) { await mkdir(path, { recursive: true }); await chmod(path, 0o700); }
  await writeFile(join(source, 'video.mp4'), unitVideo);
  await writeFile(join(source, 'voice.wav'), unitAudio);
  await writeFile(join(candidates, 'cover.png'), unitCover);
  await writeFile(join(protectedRoot, 'author-fact'), 'must remain exact');
});
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

function asset(id: string, kind: 'video' | 'audio'): NativeDraftAsset {
  const bytes = kind === 'video' ? unitVideo : unitAudio;
  return { project_id: 'project1', asset_id: id, absolute_path: join(source, kind === 'video' ? 'video.mp4' : 'voice.wav'), sha256: digestBytes(bytes), bytes: bytes.length, duration_frames: kind === 'video' ? 90 : 60, kind, mime_type: kind === 'video' ? 'video/mp4' : 'audio/wav', source: { kind: 'owned', label: 'unit fixture owned by test' }, license: { status: 'cleared', label: 'explicit unit-only fact', commercial_use: true }, rights_ref: `rights_${id}`, recording_origin: kind === 'audio' ? 'synthetic' : null };
}
function request(coverFacts?: NativeDraftCover, target = 'draft'): NativeDraftRequest {
  return { project_id: 'project1', target_root: join(stage, target), protected_roots: [source, protectedRoot], width: 640, height: 360,
    script: { kind: 'script', paragraphs: [{ paragraph_id: 'p1', text: 'The actual script.' }, { paragraph_id: 'p2', text: 'Second explanation.' }] },
    storyboard: { kind: 'storyboard', fps: 30, shots: [
      { shot_id: 's1', paragraph_id: 'p1', asset_id: 'v1', duration_frames: 30, caption: 'First caption.', concept_text: '' },
      { shot_id: 's2', paragraph_id: 'p2', asset_id: null, duration_frames: 30, caption: 'Second caption.', concept_text: 'Concept text.' },
    ] }, assets: [asset('v1', 'video'), asset('a1', 'audio')], narration_asset_id: 'a1',
    ...(coverFacts ? { cover: coverFacts } : {}) };
}
/** The cover facts a confirmed intake selection would hand to the plan. */
function cover(): NativeDraftCover {
  return { project_id: 'project1', cover_id: `cover-${'a'.repeat(32)}`, candidate_set_id: 'b'.repeat(32), source_asset_id: 'v1',
    absolute_path: join(candidates, 'cover.png'), sha256: digestBytes(unitCover), bytes: unitCover.length, width: 8, height: 8,
    source: { kind: 'derived', label: 'unit fixture owned by test', lineage: ['v1'] },
    license: { status: 'cleared', label: 'explicit unit-only fact', commercial_use: true }, rights_ref: 'rights_v1',
    selection_digest: 'c'.repeat(64) };
}
const coverPath = (sha256: string): string => `cover/cover-${sha256}.png`;

describe('the confirmed cover inside the native draft plan', () => {
  it('leaves a draft without a cover an ordinary draft', () => {
    const plan = planNativeDraft(request());
    expect(plan.cover).toBeNull();
    const fact = JSON.parse(plan.factJson) as Record<string, unknown>;
    expect(Object.keys(fact)).not.toContain('cover');
    expect(Object.keys(fact).sort().join(',')).toBe('assets,format,fps,height,narration_asset_id,project_id,script,status,storyboard,timing_basis,width');
  });

  it('freezes the confirmed cover in the plan fact and covers it with the plan digest', () => {
    const plan = planNativeDraft(request(cover()));
    expect(plan.cover).not.toBeNull();
    expect(plan.cover!.cover_id).toBe(`cover-${'a'.repeat(32)}`);
    expect(plan.cover!.candidate_set_id).toBe('b'.repeat(32));
    expect(plan.cover!.asset_id).toBe(`cover-${digestBytes(unitCover).slice(0, 32)}`);
    expect(plan.cover!.relative_path).toBe(coverPath(digestBytes(unitCover)));
    expect(plan.cover!.selection_digest).toBe('c'.repeat(64));
    const fact = JSON.parse(plan.factJson) as { cover: Record<string, unknown> };
    expect(fact.cover.sha256).toBe(digestBytes(unitCover));
    expect(fact.cover.selection_digest).toBe('c'.repeat(64));
    expect(fact.cover.source).toEqual({ kind: 'derived', label: 'unit fixture owned by test', lineage: ['v1'] });
    // The host path of the cover is never a fact.
    expect(plan.factJson).not.toContain(candidates);
    // The digest covers the cover: another selection is another plan.
    expect(plan.digest).toBe(digestBytes(plan.factJson));
    expect(planNativeDraft(request({ ...cover(), selection_digest: 'd'.repeat(64) })).digest).not.toBe(plan.digest);
  });

  it('refuses a cover whose source asset is not a registered asset of this draft', () => {
    expect(() => planNativeDraft(request({ ...cover(), source_asset_id: 'v9' }))).toThrow(/derived from a registered asset of this draft/);
  });

  it('refuses a cover whose rights chain is not the one of its source asset', () => {
    expect(() => planNativeDraft(request({ ...cover(), rights_ref: 'rights_other' }))).toThrow(/inherit the rights chain/);
    expect(() => planNativeDraft(request({ ...cover(), license: { status: 'cleared', label: 'another label', commercial_use: true } }))).toThrow(/inherit the rights chain/);
  });

  it('refuses a cover whose provenance does not name the asset it came from', () => {
    expect(() => planNativeDraft(request({ ...cover(), source: { kind: 'derived', label: 'unit fixture owned by test', lineage: [] } }))).toThrow(/derived from a registered asset of this draft/);
    expect(() => planNativeDraft(request({ ...cover(), source: { kind: 'owned', label: 'unit fixture owned by test' } }))).toThrow(/derived from a registered asset of this draft/);
  });

  it('refuses a cover of another project and a cover without a frozen selection', () => {
    expect(() => planNativeDraft(request({ ...cover(), project_id: 'project2' }))).toThrow(/Invalid cover identity/);
    expect(() => planNativeDraft(request({ ...cover(), selection_digest: 'not-a-digest' }))).toThrow(/Invalid cover identity/);
  });

  it('never lets the cover collide with a registered asset identifier', () => {
    // A registered asset that already carries the identifier the cover would take.
    const taken = `cover-${digestBytes(unitCover).slice(0, 32)}`;
    const input = request({ ...cover(), source_asset_id: taken });
    (input.assets[0] as { asset_id: string }).asset_id = taken;
    input.storyboard.shots[0]!.asset_id = taken;
    expect(() => planNativeDraft(input)).toThrow(/collides with a registered asset/);
  });
});

describe('the confirmed cover inside the assembled native tree', () => {
  it('copies the cover into the tree, stages it as an asset and declares it as a root', async () => {
    const result = await new PinnedNativeDraftAssembler(upstream).prepare(request(cover()));
    const path = coverPath(digestBytes(unitCover));
    expect(result.files.map(file => file.relative_path)).toContain(path);
    expect(result.roots).toContain(path);
    expect(result.roots[0]).toBe('film.html');
    const staged = result.assets.find(entry => entry.path === path);
    expect(staged).toBeDefined();
    expect(staged!.asset_id).toBe(`cover-${digestBytes(unitCover).slice(0, 32)}`);
    expect(staged!.sha256).toBe(digestBytes(unitCover));
    expect(staged!.bytes).toBe(unitCover.length);
    expect(staged!.media_type).toBe('image/png');
    expect(staged!.rights_ref).toBe('rights_v1');
    expect(await readFile(join(result.root, path))).toEqual(unitCover);
    // The staged rights of the tree carry the cover with its own rights basis.
    const rights = JSON.parse(await readFile(join(result.root, 'rights.json'), 'utf8')) as { assets: Array<{ asset_id: string; path: string }> };
    expect(rights.assets.map(entry => entry.path)).toContain(path);
    // The source of the cover is never written to.
    expect(await readFile(join(candidates, 'cover.png'))).toEqual(unitCover);
  }, 30000);

  it('puts the cover bytes inside the commit closure and never inside a scene', async () => {
    const result = await new PinnedNativeDraftAssembler(upstream).prepare(request(cover()));
    const path = coverPath(digestBytes(unitCover));
    const digest = await computeSourceDigest({ root: result.root, roots: result.roots, engine: 'openfilm', engineUpstreamSha: ENGINE_UPSTREAM_SHA });
    const committed = digest.manifest.assets.find(entry => entry.path === path);
    expect(committed).toBeDefined();
    expect(committed!.sha256).toBe(digestBytes(unitCover));
    expect(committed!.size).toBe(unitCover.length);
    // The cover is a supplement: it is in the closure and it is not a scene.
    const film = await readFile(join(result.root, 'film.html'), 'utf8');
    expect(film).not.toContain(path);
    const plain = await new PinnedNativeDraftAssembler(upstream).prepare(request(undefined, 'plain'));
    expect(result.clip_ids).toEqual(plain.clip_ids);
    expect(result.frame_count).toBe(plain.frame_count);
  }, 30000);

  it('leaves the closure of a draft without a cover exactly as it was', async () => {
    const result = await new PinnedNativeDraftAssembler(upstream).prepare(request());
    expect(result.assets.map(entry => entry.path).some(path => path.endsWith('.png'))).toBe(false);
    expect(result.roots.some(path => path.startsWith('cover/'))).toBe(false);
    const digest = await computeSourceDigest({ root: result.root, roots: result.roots, engine: 'openfilm', engineUpstreamSha: ENGINE_UPSTREAM_SHA });
    expect(digest.manifest.assets.some(entry => entry.path.startsWith('cover/'))).toBe(false);
  }, 30000);

  it('refuses a cover whose bytes drifted and writes nothing to the source', async () => {
    const input = request(cover());
    const drifted = Buffer.from(unitCover); drifted[drifted.length - 1] = (drifted[drifted.length - 1]! + 1) % 256;
    await writeFile(join(candidates, 'cover.png'), drifted);
    await expect(new PinnedNativeDraftAssembler(upstream).prepare(input)).rejects.toMatchObject({ code: 'DRAFT_SOURCE_CHANGED' });
    // The refused source is left exactly as it was, and the stage root is gone.
    expect(await readFile(join(candidates, 'cover.png'))).toEqual(drifted);
    expect(await readdir(stage)).toEqual([]);
    expect(await readFile(join(protectedRoot, 'author-fact'), 'utf8')).toBe('must remain exact');
  }, 30000);

  it('refuses a cover whose file is not there at all and writes nothing to the source', async () => {
    const input = request(cover());
    await rm(join(candidates, 'cover.png'));
    await expect(new PinnedNativeDraftAssembler(upstream).prepare(input)).rejects.toBeDefined();
    expect(await readdir(stage)).toEqual([]);
    expect(await readFile(join(protectedRoot, 'author-fact'), 'utf8')).toBe('must remain exact');
  }, 30000);
});
