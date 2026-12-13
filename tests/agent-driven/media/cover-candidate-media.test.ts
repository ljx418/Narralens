import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CoverCandidateError,
  compileCoverCandidates,
  coverCandidateRefusalCode,
} from '../../../src/host/media/cover-candidate-media.js';

/**
 * The cover candidate media step, proved against the real media tool.
 *
 * The fixture is a small synthetic video that is built here, in this process, with
 * plain FFmpeg calls — the module under test never gets to make the fixture, it
 * only ever reads a registered blob. Nothing is mocked: the frames are really
 * decoded, the PNGs are really written, and every proof below is a fact about the
 * bytes on disk.
 */

const exec = promisify(execFile);

const WIDTH = 160;
const HEIGHT = 90;
const FPS = 25;
const FRAMES = 50;
const MAX_COVER_BYTES = 16 * 1024 * 1024;

interface SourceFixture {
  readonly path: string;
  readonly sha256: string;
  readonly bytes: number;
}

async function run(bin: string, args: string[]): Promise<{ stdout: string; stderr: string }> {
  return exec(bin, args, { maxBuffer: 32 * 1024 * 1024 }) as unknown as { stdout: string; stderr: string };
}

async function sha256Of(path: string): Promise<string> {
  return createHash('sha256').update(await readFile(path)).digest('hex');
}

/**
 * A small video with real, different frames. The frames are written as raw pixels
 * and encoded once, so the file on disk is an ordinary MP4 the media tool can read.
 */
async function makeSource(dir: string, name: string, identicalFrames: boolean): Promise<SourceFixture> {
  const raw = join(dir, `${name}.raw`);
  const frame = Buffer.alloc(WIDTH * HEIGHT * 3);
  const pixels = Buffer.alloc(frame.length * FRAMES);
  for (let index = 0; index < FRAMES; index += 1) {
    for (let y = 0; y < HEIGHT; y += 1) {
      for (let x = 0; x < WIDTH; x += 1) {
        const offset = index * frame.length + (y * WIDTH + x) * 3;
        if (identicalFrames) {
          pixels[offset] = 200; pixels[offset + 1] = 40; pixels[offset + 2] = 40;
        } else {
          pixels[offset] = Math.trunc((x * 255) / WIDTH);
          pixels[offset + 1] = Math.trunc((y * 255) / HEIGHT);
          pixels[offset + 2] = Math.trunc((index * 255) / FRAMES);
        }
      }
    }
  }
  await writeFile(raw, pixels);
  const path = join(dir, `${name}.mp4`);
  await run('ffmpeg', [
    '-hide_banner', '-nostdin', '-v', 'error',
    '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${WIDTH}x${HEIGHT}`, '-r', String(FPS), '-i', raw,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', String(FPS), path,
  ]);
  const bytes = await readFile(path);
  return { path, sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length };
}

function factsOf(source: SourceFixture) {
  return {
    project_id: 'proj-cover',
    asset_id: 'asset-cover',
    sha256: source.sha256,
    bytes: source.bytes,
    duration_frames: FRAMES,
    width: WIDTH,
    height: HEIGHT,
    fps: { num: FPS, den: 1 },
    source: { kind: 'owned' as const, label: 'Recorded on set' },
    license: { status: 'cleared' as const, label: 'Owner cleared', commercial_use: true },
    rights_ref: 'rights-cover-1',
  };
}

/** The frames that are left in the private candidate root. */
async function residue(root: string): Promise<string[]> {
  try {
    return (await readdir(root)).sort();
  } catch {
    return [];
  }
}

async function refusal(action: Promise<unknown>): Promise<CoverCandidateError> {
  try {
    await action;
  } catch (error) {
    expect(error).toBeInstanceOf(CoverCandidateError);
    return error as CoverCandidateError;
  }
  throw new Error('the compile was expected to refuse');
}

/**
 * A filesystem error of its own: the errno the operating system raises, with the
 * code it names. A disk that cannot be filled is not something a test can arrange,
 * so the two resource exhaustions are named here; every other errno is proved by a
 * REAL failure below.
 */
function errno(code: string): Error {
  return Object.assign(new Error(`${code}: the filesystem refused`), { code });
}

describe('the cover candidate media step', () => {
  let dir = '';
  let root = '';
  let source: SourceFixture;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'cover-candidate-'));
    root = join(dir, 'candidates');
    source = await makeSource(dir, 'source', false);
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('compiles two different covers out of one registered video', async () => {
    const set = await compileCoverCandidates({
      source: { absolute_path: source.path, facts: factsOf(source) },
      frame_indices: [3, 11],
      private_candidate_root: root,
    });

    expect(set.format).toBe('narralens.cover-candidates@1');
    expect(set.project_id).toBe('proj-cover');
    expect(set.asset_id).toBe('asset-cover');
    expect(set.source_sha256).toBe(source.sha256);
    expect(set.covers).toHaveLength(2);

    const [first, second] = set.covers;
    expect(first!.frame_index).toBe(3);
    expect(second!.frame_index).toBe(11);
    expect(first!.media_type).toBe('image/png');
    expect(first!.width).toBe(WIDTH);
    expect(first!.height).toBe(HEIGHT);
    expect(first!.bytes).toBeGreaterThan(0);
    expect(first!.bytes).toBeLessThanOrEqual(MAX_COVER_BYTES);
    expect(second!.bytes).toBeGreaterThan(0);
    expect(second!.bytes).toBeLessThanOrEqual(MAX_COVER_BYTES);

    // Two positions, two different frames.
    expect(first!.sha256).not.toBe(second!.sha256);
    expect(first!.cover_id).not.toBe(second!.cover_id);
    expect(first!.cover_id).toMatch(/^cover-[0-9a-f]{32}$/u);
    expect(first!.cover_id).not.toContain('/');

    // The registered asset's own rights facts are carried, unchanged.
    expect(first!.source).toEqual({ kind: 'owned', label: 'Recorded on set' });
    expect(first!.license).toEqual({ status: 'cleared', label: 'Owner cleared', commercial_use: true });
    expect(first!.rights_ref).toBe('rights-cover-1');

    // The source is read, never written.
    expect(await sha256Of(source.path)).toBe(source.sha256);
  });

  it('writes the covers into the private candidate directory and nowhere else', async () => {
    const set = await compileCoverCandidates({
      source: { absolute_path: source.path, facts: factsOf(source) },
      frame_indices: [5, 20],
      private_candidate_root: root,
    });

    for (const cover of set.covers) {
      const file = join(root, cover.relative_path);
      expect((await stat(file)).isFile()).toBe(true);
      expect(cover.relative_path.startsWith(`proj-cover/${set.set_id}/`)).toBe(true);
      expect(await sha256Of(file)).toBe(cover.sha256);
    }

    // The protected path never becomes a public fact.
    const text = JSON.stringify(set);
    expect(text).not.toContain(source.path);
    expect(text).not.toContain(root);
    expect(text).not.toContain(dir);
  });

  it('lands on the exact frames that were asked for', async () => {
    const set = await compileCoverCandidates({
      source: { absolute_path: source.path, facts: factsOf(source) },
      frame_indices: [7, 29],
      private_candidate_root: root,
    });

    for (const cover of set.covers) {
      // The same frame, extracted here, outside the module, must be the same bytes.
      const independent = join(dir, `independent-${cover.frame_index}.png`);
      await run('ffmpeg', [
        '-hide_banner', '-nostdin', '-v', 'error',
        '-i', source.path, '-map', '0:v:0', '-an', '-sn', '-dn',
        '-vf', `select=eq(n\\,${cover.frame_index})`, '-fps_mode', 'vfr', '-frames:v', '1',
        '-c:v', 'png', '-f', 'image2', '-update', '1', independent,
      ]);
      expect(await sha256Of(independent)).toBe(cover.sha256);
    }
  });

  it('produces PNGs a reader can open, one frame each', async () => {
    const set = await compileCoverCandidates({
      source: { absolute_path: source.path, facts: factsOf(source) },
      frame_indices: [2, 41],
      private_candidate_root: root,
    });

    for (const cover of set.covers) {
      const file = join(root, cover.relative_path);
      const bytes = await readFile(file);
      expect(bytes.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
      const probe = await run('ffprobe', [
        '-v', 'error', '-count_frames',
        '-show_entries', 'stream=codec_name,width,height,nb_read_frames',
        '-of', 'json', file,
      ]);
      const parsed = JSON.parse(probe.stdout) as { streams?: Array<{ codec_name?: string; width?: number; height?: number; nb_read_frames?: string }> };
      const stream = parsed.streams?.[0];
      expect(stream?.codec_name).toBe('png');
      expect(stream?.width).toBe(WIDTH);
      expect(stream?.height).toBe(HEIGHT);
      expect(Number(stream?.nb_read_frames)).toBe(1);
    }
  });

  it('refuses a position that is outside the source and leaves nothing behind', async () => {
    const error = await refusal(compileCoverCandidates({
      source: { absolute_path: source.path, facts: factsOf(source) },
      frame_indices: [3, FRAMES + 10],
      private_candidate_root: root,
    }));

    expect(error.code).toBe('COVER_FRAME_OUT_OF_RANGE');
    expect(coverCandidateRefusalCode(error)).toBe('INVALID_REQUEST');
    expect(await residue(root)).toEqual([]);
  });

  it('refuses one position twice and leaves nothing behind', async () => {
    const error = await refusal(compileCoverCandidates({
      source: { absolute_path: source.path, facts: factsOf(source) },
      frame_indices: [12, 12],
      private_candidate_root: root,
    }));

    expect(error.code).toBe('COVER_FRAME_NOT_DISTINCT');
    expect(await residue(root)).toEqual([]);
  });

  it('refuses one frame presented as two positions and leaves nothing behind', async () => {
    // A video whose frames are all the same picture: two positions really do give
    // one frame, and that is a refusal, not two covers.
    const still = await makeSource(dir, 'still', true);
    const error = await refusal(compileCoverCandidates({
      source: { absolute_path: still.path, facts: factsOf(still) },
      frame_indices: [3, 17],
      private_candidate_root: root,
    }));

    expect(error.code).toBe('COVER_FRAME_NOT_DISTINCT');
    expect(await residue(root)).toEqual([]);
  });

  it('refuses a source whose bytes drifted and leaves nothing behind', async () => {
    const bytes = await readFile(source.path);
    bytes[Math.floor(bytes.length / 2)] = (bytes[Math.floor(bytes.length / 2)]! + 1) % 256;
    await writeFile(source.path, bytes);

    const error = await refusal(compileCoverCandidates({
      source: { absolute_path: source.path, facts: factsOf(source) },
      frame_indices: [3, 11],
      private_candidate_root: root,
    }));

    expect(error.code).toBe('COVER_SOURCE_CHANGED');
    expect(await residue(root)).toEqual([]);
  });

  it('refuses a source whose size changed and leaves nothing behind', async () => {
    await writeFile(source.path, Buffer.concat([await readFile(source.path), Buffer.from([0])]));

    const error = await refusal(compileCoverCandidates({
      source: { absolute_path: source.path, facts: factsOf(source) },
      frame_indices: [3, 11],
      private_candidate_root: root,
    }));

    expect(error.code).toBe('COVER_SOURCE_CHANGED');
    expect(await residue(root)).toEqual([]);
  });

  it('refuses a source the media tool cannot read and leaves nothing behind', async () => {
    const notMedia = join(dir, 'notes.txt');
    await writeFile(notMedia, 'this is not a video\n');
    const bytes = await readFile(notMedia);

    const error = await refusal(compileCoverCandidates({
      source: {
        absolute_path: notMedia,
        facts: { ...factsOf(source), sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length },
      },
      frame_indices: [1, 2],
      private_candidate_root: root,
    }));

    expect(error.code).toBe('COVER_EXTRACTION_FAILED');
    expect(coverCandidateRefusalCode(error)).toBe('CAPABILITY_UNAVAILABLE');
    expect(await residue(root)).toEqual([]);
  });

  it('refuses a compile that was cancelled before it started and leaves nothing behind', async () => {
    const controller = new AbortController();
    controller.abort();

    const error = await refusal(compileCoverCandidates({
      source: { absolute_path: source.path, facts: factsOf(source) },
      frame_indices: [3, 11],
      private_candidate_root: root,
      signal: controller.signal,
    }));

    expect(error.code).toBe('COVER_CANCELLED');
    expect(await residue(root)).toEqual([]);
  });

  it('refuses a compile that was cancelled while it ran and leaves nothing behind', async () => {
    const controller = new AbortController();
    setTimeout(() => { controller.abort(); }, 0);

    const error = await refusal(compileCoverCandidates({
      source: { absolute_path: source.path, facts: factsOf(source) },
      frame_indices: [3, 11],
      private_candidate_root: root,
      signal: controller.signal,
    }));

    expect(error.code).toBe('COVER_CANCELLED');
    expect(await residue(root)).toEqual([]);
  });

  it('compiles the same request to the same set and never rewrites it', async () => {
    const first = await compileCoverCandidates({
      source: { absolute_path: source.path, facts: factsOf(source) },
      frame_indices: [3, 11],
      private_candidate_root: root,
      now: () => new Date('2026-01-01T00:00:00.000Z'),
    });
    const manifest = join(root, 'proj-cover', first.set_id, 'covers.json');
    const before = await readFile(manifest, 'utf8');

    const second = await compileCoverCandidates({
      source: { absolute_path: source.path, facts: factsOf(source) },
      frame_indices: [3, 11],
      private_candidate_root: root,
      now: () => new Date('2026-06-06T06:06:06.000Z'),
    });

    expect(second.set_id).toBe(first.set_id);
    expect(second.compiled_at).toBe(first.compiled_at);
    expect(second.covers.map((cover) => cover.sha256)).toEqual(first.covers.map((cover) => cover.sha256));
    expect(await readFile(manifest, 'utf8')).toBe(before);
    expect(await residue(root)).toEqual(['proj-cover']);
  });

  it('answers a hot reuse with the same set while the source keeps its verified frame rate', async () => {
    const first = await compileCoverCandidates({
      source: { absolute_path: source.path, facts: factsOf(source) },
      frame_indices: [3, 11],
      private_candidate_root: root,
    });

    // THE HOT PATH: the set is already there. It is read back and proved again,
    // and it answers with the very same set.
    const second = await compileCoverCandidates({
      source: { absolute_path: source.path, facts: factsOf(source) },
      frame_indices: [3, 11],
      private_candidate_root: root,
    });

    expect(second.set_id).toBe(first.set_id);
    expect(second.compiled_at).toBe(first.compiled_at);
    expect(second.covers.map((cover) => cover.sha256)).toEqual(first.covers.map((cover) => cover.sha256));
    expect(await residue(root)).toEqual(['proj-cover']);
  });

  it('refuses a hot reuse whose adopted frame rate is not the frame rate of the source', async () => {
    // THE COMPILED SET, under the frame rate the source really has.
    const first = await compileCoverCandidates({
      source: { absolute_path: source.path, facts: factsOf(source) },
      frame_indices: [3, 11],
      private_candidate_root: root,
    });
    const manifest = join(root, 'proj-cover', first.set_id, 'covers.json');
    const before = await readFile(manifest, 'utf8');

    /**
     * THE SAME BLOB, THE SAME TWO INDICES, THE SAME SET ID — but the adopted frame
     * rate is not the frame rate the source has. The set's identity carries the
     * project, the asset, the source digest and the two positions, so this lands on
     * the HOT PATH: a set that is already there.
     *
     * A hot reuse that skipped the source's own timing would hand that set back,
     * and the two frame indices would then be read at a rate the source does not
     * have. The hot path therefore reads the timing exactly as the cold path does.
     */
    const mismatched = { ...factsOf(source), fps: { num: FPS + 5, den: 1 } };
    const error = await refusal(compileCoverCandidates({
      source: { absolute_path: source.path, facts: mismatched },
      frame_indices: [3, 11],
      private_candidate_root: root,
    }));

    expect(error.code).toBe('COVER_SOURCE_CHANGED');
    expect(error.message).toBe('The cover source no longer has the verified project frame rate.');
    expect(coverCandidateRefusalCode(error)).toBe('INVALID_REQUEST');

    // The compiled set is left exactly as it was: nothing rewritten, nothing removed.
    expect(await readFile(manifest, 'utf8')).toBe(before);
    expect(await residue(root)).toEqual(['proj-cover']);
  });

  it('answers a refusal with a code the wire already allows', () => {
    expect(coverCandidateRefusalCode(new CoverCandidateError('COVER_SOURCE_INVALID', 'x'))).toBe('INVALID_REQUEST');
    expect(coverCandidateRefusalCode(new CoverCandidateError('COVER_FRAME_OUT_OF_RANGE', 'x'))).toBe('INVALID_REQUEST');
    expect(coverCandidateRefusalCode(new CoverCandidateError('COVER_FRAME_NOT_DISTINCT', 'x'))).toBe('INVALID_REQUEST');
    expect(coverCandidateRefusalCode(new CoverCandidateError('COVER_SOURCE_CHANGED', 'x'))).toBe('INVALID_REQUEST');
    expect(coverCandidateRefusalCode(new CoverCandidateError('COVER_CANDIDATE_INVALID', 'x'))).toBe('INVALID_REQUEST');
    expect(coverCandidateRefusalCode(new CoverCandidateError('COVER_EXTRACTION_FAILED', 'x'))).toBe('CAPABILITY_UNAVAILABLE');
    expect(coverCandidateRefusalCode(new CoverCandidateError('COVER_CANCELLED', 'x'))).toBe('CAPABILITY_UNAVAILABLE');
    // THE PRIVATE DIRECTORY is answered by WHAT REALLY HAPPENED. The two resource
    // exhaustions stay resource exhaustions; every other path failure — and a refusal
    // that carries no errno at all — is a capability this Host does not have, so no
    // retry policy may re-queue it as a resource that will come back.
    expect(coverCandidateRefusalCode(new CoverCandidateError('COVER_OUTPUT_UNAVAILABLE', 'x', { cause: errno('ENOSPC') }))).toBe('HOST_RESOURCE_EXHAUSTED');
    expect(coverCandidateRefusalCode(new CoverCandidateError('COVER_OUTPUT_UNAVAILABLE', 'x', { cause: errno('ENOMEM') }))).toBe('HOST_RESOURCE_EXHAUSTED');
    expect(coverCandidateRefusalCode(new CoverCandidateError('COVER_OUTPUT_UNAVAILABLE', 'x', { cause: errno('ENOTDIR') }))).toBe('CAPABILITY_UNAVAILABLE');
    expect(coverCandidateRefusalCode(new CoverCandidateError('COVER_OUTPUT_UNAVAILABLE', 'x', { cause: errno('EACCES') }))).toBe('CAPABILITY_UNAVAILABLE');
    expect(coverCandidateRefusalCode(new CoverCandidateError('COVER_OUTPUT_UNAVAILABLE', 'x'))).toBe('CAPABILITY_UNAVAILABLE');
    expect(coverCandidateRefusalCode(new Error('not ours'))).toBe('CAPABILITY_UNAVAILABLE');
  });

  it('a private candidate root that cannot be used is a persistent path failure, not a resource exhaustion', async () => {
    // THE ROOT IS REALLY UNUSABLE: the private candidate root is a FILE, so the
    // staging area cannot be created and the real filesystem error is ENOTDIR. Nothing
    // here is a stub of the failure.
    await rm(root, { recursive: true, force: true });
    await writeFile(root, 'this is a file, not a candidate root');
    let error: CoverCandidateError | undefined;
    try {
      await compileCoverCandidates({
        source: { absolute_path: source.path, facts: factsOf(source) },
        frame_indices: [3, 11],
        private_candidate_root: root,
      });
    } catch (thrown) {
      error = thrown as CoverCandidateError;
    } finally {
      await rm(root, { force: true });
      await mkdir(root, { recursive: true });
    }

    // THE REFUSAL IS THE COVER VOCABULARY'S OWN, and it carries the real errno.
    expect(error).toBeInstanceOf(CoverCandidateError);
    expect(error!.code).toBe('COVER_OUTPUT_UNAVAILABLE');
    expect((error!.cause as { code?: string }).code).toBe('ENOTDIR');
    // AND THE ANSWER FOLLOWS THE ERRNO: a directory that is a file will fail the
    // same way next time, so it is NOT answered as a resource exhaustion.
    expect(coverCandidateRefusalCode(error!)).toBe('CAPABILITY_UNAVAILABLE');
  });
});
