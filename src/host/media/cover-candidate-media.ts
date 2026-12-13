import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, mkdir, readFile, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { AssetLicense, AssetSource } from '../../contracts/types.js';
import { runLocalMediaTool } from '../agent-driven/local-media-probe.js';
import type { ProductErrorCode } from '../creative/trusted-context.js';

/** PRIVATE CANDIDATE. The cover candidate media step.
 *
 * One real flow, decided by MAIN: two real cover frames are taken from ONE video
 * that is already authorised and registered for the project, at two deterministic
 * frame positions, and become two PNG files the same project may choose between.
 *
 * Reusing the registered video is the point: the covers inherit the material's own
 * rights chain instead of asking for a second one. Nothing here invents a licence,
 * and nothing here grants one either — the licence facts are carried through
 * unchanged from the registered asset, so the rights decision stays where it was
 * already made.
 *
 * The seams this module owns:
 *
 * - the SOURCE description is protected. The absolute path of the registered blob
 *   never leaves the Host: it is an input, never an identifier, and it appears in
 *   no fact, no name and no message this module produces.
 * - the OUTPUT is a new private candidate directory. A failed compile leaves
 *   nothing behind at all — no half-written frame, no staging directory, no
 *   published candidate.
 * - the frame positions are bounded integers inside the source, and the two of
 *   them must be two different frames. One frame presented as two positions is a
 *   refusal, never a duplicate cover.
 *
 * This module is NOT a second video renderer. It asks the existing restricted FFmpeg
 * tool for one frame at a time and proves what came back; it never encodes a video,
 * never resizes and never composites.
 */

/** The closed set of refusals this step can answer with. */
export type CoverCandidateErrorCode =
  /** The source description is not usable: a missing fact, a wrong shape, a file
   * that is not the registered blob. */
  | 'COVER_SOURCE_INVALID'
  /** A frame position is not inside the verified source. */
  | 'COVER_FRAME_OUT_OF_RANGE'
  /** The two positions do not give two different covers. */
  | 'COVER_FRAME_NOT_DISTINCT'
  /** The source bytes are no longer the bytes that were verified. */
  | 'COVER_SOURCE_CHANGED'
  /** The media tool could not produce the frame. */
  | 'COVER_EXTRACTION_FAILED'
  /** The frame that came back is not a usable single-frame PNG of the source. */
  | 'COVER_CANDIDATE_INVALID'
  /** The compile was cancelled. */
  | 'COVER_CANCELLED'
  /** The private candidate directory could not be used. */
  | 'COVER_OUTPUT_UNAVAILABLE';

export class CoverCandidateError extends Error {
  constructor(readonly code: CoverCandidateErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'CoverCandidateError';
  }
}

/**
 * The facts the Host has already verified for a registered video.
 *
 * They are the registered asset's own facts: its identity, its bytes, its measured
 * duration and size, its project frame rate, and the licence facts that were
 * attested when it was registered. Nothing here is derived from the request.
 */
export interface CoverSourceFacts {
  readonly project_id: string;
  readonly asset_id: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly duration_frames: number;
  readonly width: number;
  readonly height: number;
  /** The project frame rate as an exact rational. */
  readonly fps: { readonly num: number; readonly den: number };
  readonly source: AssetSource;
  readonly license: AssetLicense;
  readonly rights_ref: string;
}

/**
 * The protected description of the source file.
 *
 * `absolute_path` is the registered blob's path on this machine. It is an input to
 * the tool and nothing else: it is never copied into a fact, never used to name a
 * file and never returned.
 */
export interface ProtectedCoverSource {
  readonly absolute_path: string;
  readonly facts: CoverSourceFacts;
}

export interface CoverCandidateInput {
  readonly source: ProtectedCoverSource;
  /** Exactly two frame positions, as integers inside the source. */
  readonly frame_indices: readonly [number, number];
  /** The Host's private directory the candidates are compiled into. It is never a
   * committed project directory: a candidate is compiled here first and adopted
   * later, by the intake selection MAIN owns. */
  readonly private_candidate_root: string;
  readonly signal?: AbortSignal;
  readonly now?: () => Date;
}

/** One compiled cover. It names the source it came from, never the path it came from. */
export interface CoverCandidateFrame {
  /** The public identifier of this cover. It is content addressed and carries no path. */
  readonly cover_id: string;
  readonly project_id: string;
  readonly asset_id: string;
  readonly frame_index: number;
  readonly media_type: 'image/png';
  readonly sha256: string;
  readonly bytes: number;
  readonly width: number;
  readonly height: number;
  /** The location of the compiled PNG, relative to the private candidate root. */
  readonly relative_path: string;
  /** The registered asset's own source facts, carried through unchanged. */
  readonly source: AssetSource;
  /** The registered asset's own licence facts, carried through unchanged. */
  readonly license: AssetLicense;
  readonly rights_ref: string;
}

/** The two covers of one request, and the source they were taken from. */
export interface CoverCandidateSet {
  readonly format: 'narralens.cover-candidates@1';
  readonly project_id: string;
  readonly asset_id: string;
  /** The digest of the source video the frames were taken from. */
  readonly source_sha256: string;
  /** The identifier of this compiled set. It is derived from the request, not from a path. */
  readonly set_id: string;
  readonly compiled_at: string;
  readonly covers: readonly [CoverCandidateFrame, CoverCandidateFrame];
}

const PROJECT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const SHA256 = /^[a-f0-9]{64}$/;
/** The registry's own ceiling for one local asset. */
const MAX_SOURCE_BYTES = 2 * 1024 * 1024 * 1024;
/** One cover PNG is a single frame; it is not a media file and must stay small.
 * It is exported so that the read side enforces the very same bound instead of a
 * second definition of the same number. */
export const MAX_COVER_BYTES = 16 * 1024 * 1024;
/** A frame rate a real project uses. */
const MAX_FPS = 240;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function invalid(detail: string): never {
  throw new CoverCandidateError('COVER_SOURCE_INVALID', `The cover source is not usable (${detail}).`);
}

function assertSourceFacts(value: unknown): CoverSourceFacts {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('facts');
  const facts = value as Record<string, unknown>;
  const projectId = facts.project_id;
  if (typeof projectId !== 'string' || !PROJECT_ID.test(projectId)) invalid('project_id');
  const assetId = facts.asset_id;
  if (typeof assetId !== 'string' || !PROJECT_ID.test(assetId)) invalid('asset_id');
  const sha256 = facts.sha256;
  if (typeof sha256 !== 'string' || !SHA256.test(sha256)) invalid('sha256');
  const bytes = facts.bytes;
  if (typeof bytes !== 'number' || !Number.isSafeInteger(bytes) || bytes < 1 || bytes > MAX_SOURCE_BYTES) invalid('bytes');
  const durationFrames = facts.duration_frames;
  if (typeof durationFrames !== 'number' || !Number.isSafeInteger(durationFrames) || durationFrames < 1) invalid('duration_frames');
  const width = facts.width;
  if (typeof width !== 'number' || !Number.isSafeInteger(width) || width < 1 || width > 16_384) invalid('width');
  const height = facts.height;
  if (typeof height !== 'number' || !Number.isSafeInteger(height) || height < 1 || height > 16_384) invalid('height');
  const rawFps = facts.fps;
  if (!rawFps || typeof rawFps !== 'object' || Array.isArray(rawFps)) invalid('fps');
  const fpsRecord = rawFps as Record<string, unknown>;
  const fpsNum = fpsRecord.num;
  const fpsDen = fpsRecord.den;
  if (typeof fpsNum !== 'number' || !Number.isSafeInteger(fpsNum) || fpsNum < 1 || fpsNum > MAX_FPS) invalid('fps');
  if (typeof fpsDen !== 'number' || !Number.isSafeInteger(fpsDen) || fpsDen < 1) invalid('fps');
  const rightsRef = facts.rights_ref;
  if (typeof rightsRef !== 'string' || !rightsRef.trim()) invalid('rights_ref');
  return {
    project_id: projectId,
    asset_id: assetId,
    sha256,
    bytes,
    duration_frames: durationFrames,
    width,
    height,
    fps: { num: fpsNum, den: fpsDen },
    source: assertAssetSource(facts.source),
    license: assertAssetLicense(facts.license),
    rights_ref: rightsRef,
  };
}

/** The registered asset's own source wording. It is carried, never rewritten. */
function assertAssetSource(value: unknown): AssetSource {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('source');
  const source = value as { kind?: unknown; label?: unknown; uri?: unknown; lineage?: unknown };
  if (!['owned', 'generated', 'licensed', 'derived'].includes(String(source.kind))) invalid('source.kind');
  if (typeof source.label !== 'string' || !source.label.trim()) invalid('source.label');
  if (source.uri !== undefined && (typeof source.uri !== 'string' || !source.uri.trim())) invalid('source.uri');
  if (source.kind === 'derived') {
    const lineage = source.lineage;
    if (!Array.isArray(lineage) || lineage.length === 0) invalid('source.lineage');
    if (lineage.some((entry: unknown) => typeof entry !== 'string' || !(entry as string).trim())) invalid('source.lineage');
  }
  return value as AssetSource;
}

/** The registered asset's own licence wording. A cover inherits it; it never gets one. */
function assertAssetLicense(value: unknown): AssetLicense {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('license');
  const license = value as { status?: unknown; label?: unknown; commercial_use?: unknown };
  if (!['cleared', 'restricted', 'unknown'].includes(String(license.status))) invalid('license.status');
  if (typeof license.label !== 'string' || !license.label.trim()) invalid('license.label');
  if (typeof license.commercial_use !== 'boolean') invalid('license.commercial_use');
  return value as AssetLicense;
}

async function hashFile(path: string, signal?: AbortSignal): Promise<{ sha256: string; bytes: number }> {
  const digest = createHash('sha256');
  let bytes = 0;
  try {
    for await (const chunk of createReadStream(path, { signal })) {
      bytes += (chunk as Buffer).length;
      if (bytes > MAX_SOURCE_BYTES) invalid('bytes');
      digest.update(chunk as Buffer);
    }
  } catch (error) {
    // A cancel is named once, by the entry point of this step. Here the error is
    // passed on as it is.
    throw error;
  }
  return { sha256: digest.digest('hex'), bytes };
}

/** CRC-32 as PNG defines it, so a chunk that does not add up is never accepted. */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[index] = value >>> 0;
  }
  return table;
})();

function crc32(bytes: Buffer): number {
  let value = 0xffffffff;
  for (const byte of bytes) value = CRC_TABLE[(value ^ byte) & 0xff]! ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

interface PngFacts {
  readonly width: number;
  readonly height: number;
}

/**
 * Read a PNG's own structure: the signature, one header, at least one image chunk,
 * no animation control chunk, and a terminator.
 *
 * This is the single-frame proof. A PNG that carries an animation control chunk
 * holds more than one frame, and a cover that holds more than one frame is not a
 * cover. Every chunk's checksum is verified, so a truncated or edited file is
 * refused rather than measured.
 *
 * The media tool's own format policy only opens the project's media formats, so a
 * PNG is read here, from its own structure, and not through a second tool call.
 */
function readPngFacts(bytes: Buffer): PngFacts {
  function bad(detail: string): never {
    throw new CoverCandidateError('COVER_CANDIDATE_INVALID', `The compiled cover is not a usable single-frame PNG (${detail}).`);
  }
  if (bytes.length < PNG_SIGNATURE.length + 12) bad('truncated');
  if (!bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) bad('signature');
  let offset = PNG_SIGNATURE.length;
  let header: PngFacts | null = null;
  let images = 0;
  let ended = false;
  while (offset + 12 <= bytes.length) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd + 4 > bytes.length) bad('truncated chunk');
    const expected = bytes.readUInt32BE(dataEnd);
    if (crc32(bytes.subarray(offset + 4, dataEnd)) !== expected) bad('checksum');
    if (type === 'IHDR') {
      if (header !== null || length !== 13) bad('header');
      header = { width: bytes.readUInt32BE(dataStart), height: bytes.readUInt32BE(dataStart + 4) };
    } else if (type === 'acTL') {
      // An animated PNG holds several frames; a cover holds one.
      bad('animated');
    } else if (type === 'IDAT') {
      images += 1;
    } else if (type === 'IEND') {
      ended = true;
      if (dataEnd + 4 !== bytes.length) bad('trailing data');
      break;
    }
    offset = dataEnd + 4;
  }
  if (!ended) bad('unterminated');
  if (header === null) bad('header');
  if (images < 1) bad('no image data');
  const facts = header as PngFacts;
  if (facts.width < 1 || facts.height < 1) bad('dimensions');
  return facts;
}

/** The facts the media tool reports about the source, used to place the frame. */
interface SourceTiming {
  readonly start_seconds: number;
  /** The container's own frame count, when it has one. */
  readonly frames: number | null;
}

async function readSourceTiming(path: string, facts: CoverSourceFacts, signal?: AbortSignal): Promise<SourceTiming> {
  const expected = `${facts.fps.num}/${facts.fps.den}`;
  let probe: { stdout: string; stderr: string };
  try {
    probe = await runLocalMediaTool('ffprobe', [
      '-v', 'error', '-select_streams', 'v:0',
      '-show_entries', 'stream=start_time,avg_frame_rate,r_frame_rate,width,height,nb_frames',
      '-of', 'json', path,
    ], signal ? { signal } : {});
  } catch (error) {
    // A cancel is named once, by the entry point of this step.
    if (signal?.aborted) throw error;
    throw new CoverCandidateError('COVER_EXTRACTION_FAILED', 'The media tool could not describe the cover source.', { cause: error });
  }
  let parsed: { streams?: Array<{ start_time?: unknown; avg_frame_rate?: unknown; r_frame_rate?: unknown; width?: unknown; height?: unknown; nb_frames?: unknown }> } | undefined;
  try { parsed = JSON.parse(probe.stdout) as typeof parsed; } catch { parsed = undefined; }
  const stream = parsed?.streams?.[0];
  if (!stream) {
    throw new CoverCandidateError('COVER_EXTRACTION_FAILED', 'The media tool could not describe the cover source.');
  }
  // The source must be the video the Host verified: the same size and the same
  // constant project frame rate. A different rate would place the frame wrongly.
  if (stream.width !== facts.width || stream.height !== facts.height) {
    throw new CoverCandidateError('COVER_SOURCE_CHANGED', 'The cover source no longer has the verified dimensions.');
  }
  if (stream.avg_frame_rate !== expected || stream.r_frame_rate !== expected) {
    throw new CoverCandidateError('COVER_SOURCE_CHANGED', 'The cover source no longer has the verified project frame rate.');
  }
  const start = typeof stream.start_time === 'string' ? Number(stream.start_time) : 0;
  const frames = typeof stream.nb_frames === 'string' ? Number(stream.nb_frames) : NaN;
  return {
    start_seconds: Number.isFinite(start) && start >= 0 ? start : 0,
    frames: Number.isSafeInteger(frames) && frames > 0 ? frames : null,
  };
}

/** One frame, addressed by its index in the source. */
async function extractByIndex(path: string, frameIndex: number, output: string, signal?: AbortSignal): Promise<void> {
  await runLocalMediaTool('ffmpeg', [
    '-nostdin', '-hide_banner', '-nostats', '-v', 'error', '-xerror',
    '-i', path, '-map', '0:v:0', '-an', '-sn', '-dn',
    '-vf', `select=eq(n\\,${frameIndex})`, '-fps_mode', 'vfr', '-frames:v', '1',
    '-c:v', 'png', '-f', 'image2', '-update', '1', output,
  ], signal ? { signal } : {});
}

/**
 * The same frame, addressed by its presentation time.
 *
 * A frame at index N of a constant rate source lies between (N-1)/fps and N/fps,
 * so the midpoint of that interval selects exactly that frame — by a completely
 * different route than the index filter. When both routes agree byte for byte, the
 * compiled PNG is the frame that was asked for and not a neighbour of it.
 */
async function extractByTime(path: string, seconds: number, output: string, signal?: AbortSignal): Promise<void> {
  await runLocalMediaTool('ffmpeg', [
    '-nostdin', '-hide_banner', '-nostats', '-v', 'error', '-xerror',
    '-ss', seconds.toFixed(6), '-i', path, '-map', '0:v:0', '-an', '-sn', '-dn',
    '-frames:v', '1', '-c:v', 'png', '-f', 'image2', '-update', '1', output,
  ], signal ? { signal } : {});
}

interface CompiledCover {
  readonly frameIndex: number;
  readonly file: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly width: number;
  readonly height: number;
}

async function readCompiledCover(path: string, facts: CoverSourceFacts): Promise<{ sha256: string; bytes: number; width: number; height: number }> {
  const info = await lstat(path).catch(() => null);
  if (!info || !info.isFile() || info.isSymbolicLink()) {
    throw new CoverCandidateError('COVER_EXTRACTION_FAILED', 'The media tool did not produce the cover frame.');
  }
  if (info.size < 1 || info.size > MAX_COVER_BYTES) {
    throw new CoverCandidateError('COVER_CANDIDATE_INVALID', 'The compiled cover is not within the byte limit.');
  }
  const bytes = await readFile(path);
  const png = readPngFacts(bytes);
  if (png.width !== facts.width || png.height !== facts.height) {
    throw new CoverCandidateError('COVER_CANDIDATE_INVALID', 'The compiled cover does not have the source dimensions.');
  }
  return { sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length, width: png.width, height: png.height };
}

/** The identifier of one compiled cover. It is content addressed and carries no path.
 *
 * This is the SELECTION identity of a cover: it is derived from the project, the
 * source asset, the frame and the digest of the compiled PNG, and from nothing
 * else. It is exported so that a reader can RE-DERIVE it from the recorded facts
 * instead of trusting the identifier a cached set happens to carry. */
export function coverCandidateId(projectId: string, assetId: string, frameIndex: number, sha256: string): string {
  return `cover-${createHash('sha256').update(`narralens.cover-candidate@1|${projectId}|${assetId}|${frameIndex}|${sha256}`).digest('hex').slice(0, 32)}`;
}

/** The identifier of one compiled set. The same request always compiles to the same set.
 *
 * Exported for the same reason as the candidate identity: a reader re-derives the
 * set identity from the recorded project, source asset, source digest and the two
 * frame positions, and refuses a set whose recorded identifier moved. */
export function coverCandidateSetId(projectId: string, assetId: string, sourceSha256: string, frameIndices: readonly [number, number]): string {
  return createHash('sha256').update(
    `narralens.cover-candidates@1|${projectId}|${assetId}|${sourceSha256}|${frameIndices[0]}|${frameIndices[1]}`,
  ).digest('hex').slice(0, 32);
}

/** The identifier of one compiled cover. It is content addressed and carries no path. */
function coverId(projectId: string, assetId: string, frameIndex: number, sha256: string): string {
  return coverCandidateId(projectId, assetId, frameIndex, sha256);
}

/** The identifier of one compiled set. The same request always compiles to the same set. */
function setId(facts: CoverSourceFacts, frameIndices: readonly [number, number]): string {
  return coverCandidateSetId(facts.project_id, facts.asset_id, facts.sha256, frameIndices);
}

/**
 * Compile the two cover candidates of one request.
 *
 * The order of the work is the order of the guarantees:
 *
 * 1. the request is checked — a usable source, two bounded positions, two different
 *    positions;
 * 2. the source bytes are checked — the file is the registered blob, and its digest
 *    is the one that was verified;
 * 3. both frames are extracted and each is proved — a single-frame PNG, the source's
 *    dimensions, inside the byte limit, and the frame that was asked for;
 * 4. the two frames are proved to be two different frames;
 * 5. only then are they published into a new private directory, and only then are
 *    the facts returned.
 *
 * Any refusal before step 5 removes everything this call created. The source is
 * never modified, and a candidate never reaches a committed project from here.
 */
export async function compileCoverCandidates(input: CoverCandidateInput): Promise<CoverCandidateSet> {
  try {
    return await compile(input);
  } catch (error) {
    // A cancel is named in one place. The file read, the media tool and the
    // directory all report a cancel in their own words; here it becomes one
    // refusal. A refusal this module already named keeps the name it was given.
    if (input?.signal?.aborted && !(error instanceof CoverCandidateError)) {
      throw new CoverCandidateError('COVER_CANCELLED', 'The cover compile was cancelled.', { cause: error });
    }
    throw error;
  }
}

async function compile(input: CoverCandidateInput): Promise<CoverCandidateSet> {
  if (!input || typeof input !== 'object') invalid('request');
  const rawSource = (input as { source?: unknown }).source;
  if (!rawSource || typeof rawSource !== 'object') invalid('source');
  const facts = assertSourceFacts((rawSource as { facts?: unknown }).facts);
  const sourcePath = typeof (rawSource as { absolute_path?: unknown }).absolute_path === 'string'
    ? (rawSource as { absolute_path: string }).absolute_path : '';
  if (!sourcePath.trim()) invalid('path');
  const root = typeof input.private_candidate_root === 'string' && input.private_candidate_root.trim()
    ? resolve(input.private_candidate_root) : invalid('private_candidate_root');
  const positions = input.frame_indices;
  if (!Array.isArray(positions) || positions.length !== 2) invalid('frame_indices');
  const first = positions[0];
  const second = positions[1];
  for (const position of [first, second]) {
    if (typeof position !== 'number' || !Number.isSafeInteger(position)) {
      throw new CoverCandidateError('COVER_FRAME_OUT_OF_RANGE', 'A cover frame position is not an integer.');
    }
    if (position < 0 || position >= facts.duration_frames) {
      throw new CoverCandidateError('COVER_FRAME_OUT_OF_RANGE', 'A cover frame position is outside the source.');
    }
  }
  if (first === second) {
    throw new CoverCandidateError('COVER_FRAME_NOT_DISTINCT', 'The two cover frame positions must be two different frames.');
  }

  const signal = input.signal;
  if (signal?.aborted) throw new CoverCandidateError('COVER_CANCELLED', 'The cover compile was cancelled.');

  // The registered blob, and only that file.
  const info = await lstat(sourcePath).catch(() => null);
  if (!info || !info.isFile() || info.isSymbolicLink()) invalid('source file');
  if (info.size !== facts.bytes) {
    throw new CoverCandidateError('COVER_SOURCE_CHANGED', 'The cover source no longer has the registered size.');
  }
  const before = await hashFile(sourcePath, signal);
  if (before.sha256 !== facts.sha256) {
    throw new CoverCandidateError('COVER_SOURCE_CHANGED', 'The cover source no longer has the verified digest.');
  }

  const identifier = setId(facts, [first, second]);
  const published = join(root, facts.project_id, identifier);
  const relativeDirectory = `${facts.project_id}/${identifier}`;

  /**
   * THE SOURCE'S OWN TIMING, READ FOR BOTH PATHS.
   *
   * The cold path always reads it: the source must still have the verified
   * dimensions and the verified project frame rate, and a position must be inside
   * the container's own frame count. The hot path — a set that is already there —
   * used to skip that read entirely, so a set compiled under one frame rate could
   * be handed back under another one, and the frame indices would then be read at
   * a rate the source does not have.
   *
   * The hot path therefore reuses the cold path's own timing check, read from the
   * same bytes that were just re-hashed above. A set that is already there is
   * still a fact about the source, and the source's timing is part of that fact.
   */
  const timing = await readSourceTiming(sourcePath, facts, signal);
  if (timing.frames !== null) {
    for (const position of [first, second]) {
      if (position >= timing.frames) {
        throw new CoverCandidateError('COVER_FRAME_OUT_OF_RANGE', 'A cover frame position is outside the source.');
      }
    }
  }

  // The same request always compiles to the same set. A set that is already there
  // is not rebuilt and not rewritten: it is read back and proved again.
  const existing = await lstat(published).catch(() => null);
  if (existing) {
    if (!existing.isDirectory()) {
      throw new CoverCandidateError('COVER_OUTPUT_UNAVAILABLE', 'The private cover directory could not be used.');
    }
    const stored = await readFile(join(published, 'covers.json'), 'utf8')
      .then((text) => JSON.parse(text) as CoverCandidateSet).catch(() => null);
    if (!stored || stored.format !== 'narralens.cover-candidates@1' || stored.set_id !== identifier
      || !Array.isArray(stored.covers) || stored.covers.length !== 2) {
      throw new CoverCandidateError('COVER_OUTPUT_UNAVAILABLE', 'The private cover directory could not be used.');
    }
    for (const cover of stored.covers) {
      const kept = await readCompiledCover(join(root, cover.relative_path), facts);
      if (kept.sha256 !== cover.sha256) {
        throw new CoverCandidateError('COVER_CANDIDATE_INVALID', 'The compiled cover is not the one that was recorded.');
      }
    }
    return stored;
  }

  const staging = join(root, '.staging', randomUUID());
  let stagingReady = false;
  try {
    try {
      await mkdir(staging, { recursive: true, mode: 0o700 });
    } catch (error) {
      // A private directory that cannot even hold the staging area is the same
      // refusal as one that cannot hold the published set: the cover vocabulary
      // names it, and the raw filesystem errno never reaches a durable record.
      if (signal?.aborted) throw error;
      throw new CoverCandidateError('COVER_OUTPUT_UNAVAILABLE', 'The private cover directory could not be used.', { cause: error });
    }
    stagingReady = true;

    const compiled: CompiledCover[] = [];
    for (const frameIndex of [first, second]) {
      const byIndex = join(staging, `frame-${frameIndex}-by-index.png`);
      const byTime = join(staging, `frame-${frameIndex}-by-time.png`);
      try {
        await extractByIndex(sourcePath, frameIndex, byIndex, signal);
        // The midpoint of the frame's own presentation interval selects the same
        // frame by a different route. When the two disagree, the source's timing is
        // not the timing that was verified, and no cover is compiled from it.
        const seconds = frameIndex === 0
          ? timing.start_seconds
          : timing.start_seconds + (frameIndex - 0.5) * facts.fps.den / facts.fps.num;
        await extractByTime(sourcePath, seconds, byTime, signal);
      } catch (error) {
        if (error instanceof CoverCandidateError) throw error;
        // A cancel is named once, by the entry point of this step.
        if (signal?.aborted) throw error;
        throw new CoverCandidateError('COVER_EXTRACTION_FAILED', 'The media tool could not produce the cover frame.', { cause: error });
      }
      const indexed = await readCompiledCover(byIndex, facts);
      const timed = await readCompiledCover(byTime, facts);
      if (indexed.sha256 !== timed.sha256) {
        throw new CoverCandidateError('COVER_CANDIDATE_INVALID', 'The compiled cover is not the frame that was asked for.');
      }
      compiled.push({ frameIndex, file: byIndex, ...indexed });
    }
    if (compiled[0]!.sha256 === compiled[1]!.sha256) {
      throw new CoverCandidateError('COVER_FRAME_NOT_DISTINCT', 'The two cover positions do not give two different frames.');
    }

    // The source is read, never written. It must still be the verified bytes.
    const after = await hashFile(sourcePath, signal);
    if (after.sha256 !== facts.sha256) {
      throw new CoverCandidateError('COVER_SOURCE_CHANGED', 'The cover source changed while the covers were compiled.');
    }

    const frames: CoverCandidateFrame[] = [];
    const written: string[] = [];
    let publishedCreated = false;
    try {
      await mkdir(join(root, facts.project_id), { recursive: true, mode: 0o700 });
      publishedCreated = (await lstat(published).catch(() => null)) === null;
      await mkdir(published, { recursive: true, mode: 0o700 });
      for (const entry of compiled) {
        const name = `cover-${entry.frameIndex}.png`;
        const target = join(published, name);
        const relative = `${relativeDirectory}/${name}`;
        const occupied = await lstat(target).catch(() => null);
        if (occupied) {
          // A different candidate under the same name is never overwritten.
          const kept = await readCompiledCover(target, facts);
          if (kept.sha256 !== entry.sha256) {
            throw new CoverCandidateError('COVER_OUTPUT_UNAVAILABLE', 'A different candidate already occupies the cover name.');
          }
        } else {
          await rename(entry.file, target);
          written.push(target);
        }
        frames.push({
          cover_id: coverId(facts.project_id, facts.asset_id, entry.frameIndex, entry.sha256),
          project_id: facts.project_id,
          asset_id: facts.asset_id,
          frame_index: entry.frameIndex,
          media_type: 'image/png',
          sha256: entry.sha256,
          bytes: entry.bytes,
          width: entry.width,
          height: entry.height,
          relative_path: relative,
          source: facts.source,
          license: facts.license,
          rights_ref: facts.rights_ref,
        });
      }
      const covers = frames as [CoverCandidateFrame, CoverCandidateFrame];
      const set: CoverCandidateSet = {
        format: 'narralens.cover-candidates@1',
        project_id: facts.project_id,
        asset_id: facts.asset_id,
        source_sha256: facts.sha256,
        set_id: identifier,
        compiled_at: (input.now?.() ?? new Date()).toISOString(),
        covers,
      };
      // The compiled set describes itself in its own private directory.
      await writeFile(join(published, 'covers.json'), `${JSON.stringify(set, null, 2)}\n`, { flag: 'w', mode: 0o600 });
      return set;
    } catch (error) {
      // Nothing half published survives a failure.
      for (const file of written) await rm(file, { force: true });
      if (publishedCreated) await rm(published, { recursive: true, force: true });
      if (error instanceof CoverCandidateError) throw error;
      // A cancel is named once, by the entry point of this step.
      if (signal?.aborted) throw error;
      throw new CoverCandidateError('COVER_OUTPUT_UNAVAILABLE', 'The private cover directory could not be used.', { cause: error });
    }
  } catch (error) {
    throw error;
  } finally {
    // The staging area never survives a call — not on success, not on a refusal.
    if (stagingReady) await rm(staging, { recursive: true, force: true });
    await rmdir(join(root, '.staging')).catch(() => undefined);
  }
}

/**
 * The errno of the failure that REALLY happened, if the refusal carries one.
 *
 * The refusal of the private cover directory wraps the filesystem's own error, and
 * that error is the only thing that says whether the Host ran out of room or the
 * directory simply cannot be used. The cover vocabulary's own code is NOT an errno,
 * so the walk starts at the cause and stops at the first errno-shaped code.
 */
function refusalErrno(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 8 && current !== undefined && current !== null; depth += 1) {
    const code = current !== null && typeof current === 'object' && 'code' in current
      ? String((current as { code: unknown }).code)
      : undefined;
    if (code !== undefined && /^[A-Z]{2,8}$/.test(code)) return code;
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

/**
 * THE RESOURCE EXHAUSTION, OR THE PERSISTENT PATH FAILURE.
 *
 * `ENOSPC` and `ENOMEM` are the Host running out of room: the ordinary retry policy
 * may have another try. Every other errno — and a refusal that carries no errno at
 * all — is a path failure that will fail the same way next time: the directory is
 * not there, it is a file, it is read-only. That is a CAPABILITY this Host does not
 * have, not a resource that will come back, so it must not be answered with a
 * resource exhaustion that a retry policy would keep re-queueing.
 */
function coverOutputRefusalCode(error: CoverCandidateError): ProductErrorCode {
  const errno = refusalErrno(error.cause);
  if (errno === 'ENOSPC' || errno === 'ENOMEM') return 'HOST_RESOURCE_EXHAUSTED';
  return 'CAPABILITY_UNAVAILABLE';
}

/**
 * The frozen wire code one refusal answers with.
 *
 * The codes are the ones the `Error` DTO already allows; this module adds no new
 * vocabulary to the contract and changes no schema.
 */
export function coverCandidateRefusalCode(error: unknown): ProductErrorCode {
  if (!(error instanceof CoverCandidateError)) return 'CAPABILITY_UNAVAILABLE';
  switch (error.code) {
    case 'COVER_SOURCE_INVALID':
    case 'COVER_FRAME_OUT_OF_RANGE':
    case 'COVER_FRAME_NOT_DISTINCT':
    case 'COVER_SOURCE_CHANGED':
    case 'COVER_CANDIDATE_INVALID':
      return 'INVALID_REQUEST';
    case 'COVER_EXTRACTION_FAILED':
    case 'COVER_CANCELLED':
      return 'CAPABILITY_UNAVAILABLE';
    case 'COVER_OUTPUT_UNAVAILABLE':
      return coverOutputRefusalCode(error);
    default:
      return 'CAPABILITY_UNAVAILABLE';
  }
}
