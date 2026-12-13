import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, open, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import type { AssetLicense, AssetSource } from '../../contracts/types.js';
import { canonicalDigest, canonicalJson } from '../creative/digest.js';
import { OPENFILM_UPSTREAM_SHA } from '../engine/engine-binding-store.js';
import { computeSourceDigest, type SourceDigestManifest } from '../engine/source-digest-v1.js';
import { readFrozenProjectCover, type FrozenProjectCover } from '../media/project-cover-freeze.js';
import { coverRootCarrying, coverRootsOf } from '../media/project-cover-roots.js';
import { readTaskFrozenCover, type FrozenCoverBinding } from '../media/project-cover-runtime.js';
import type { NativeDraftCover } from '../render/assembly-ports.js';
import { validateCreatedSourceFact, type CreatedSourceFact } from '../projects/project-creation-store.js';
import { coverAssetId, coverRelativePath } from '../render/native-draft-plan.js';
import { readNativeCoverFact } from './committed-snapshot-authority.js';

/**
 * THE COVER SUPPLEMENT CLOSURE (NL-010, gate-neutral packaging).
 *
 * The contract this module implements is narrow and it is a CONSTRUCTION contract, not
 * a transaction: given one immutable committed closure and one Host-frozen cover
 * binding, it builds the STAGING closure of the next immutable version, and it builds
 * nothing else. It opens no database, it writes no snapshot, it does not touch the
 * active pointer and it never changes the Run, the RunGate, a chapter, a step attempt
 * or a delivery. The transaction that will publish this closure is MAIN's and is not
 * here.
 *
 * Four properties are load bearing and each of them is proved here, not asserted:
 *
 * - THE FILM AND THE TIMELINE ARE PRESERVED BYTE FOR BYTE. `film.html` is copied, not
 *   rewritten; the frame count, the fps, the clip identifiers and the subtitle list of
 *   the base closure are carried over unchanged and compared again after the copy. The
 *   cover is a SUPPLEMENT: it is a root of its own, it is never referenced by the film
 *   and it never becomes a scene.
 *
 * - EXACTLY ONE COVER IS ADDED, AND IT IS THE FROZEN ONE. The bytes are the bytes the
 *   Host froze in the binding; their digest, their size and their PNG type are proved
 *   against the file on disk, through a descriptor that does not follow a link.
 *
 * - THE RIGHTS OF THE COVER ARE THE RIGHTS OF ITS SOURCE ASSET. The cover inherits the
 *   licence and the rights reference of the registered asset it was derived from, and
 *   that equality is checked against the base closure's own sidecars.
 *
 * - THE RESULT IS READ BY THE READER THAT WILL JUDGE IT. The staging closure is proved
 *   with `readNativeCoverFact`, the very function the committed-snapshot authority
 *   uses, so a closure this module returns is a closure that reader accepts.
 *
 * Every failure is a refusal with a named code and no residue: a staging root that was
 * created for a refused closure is removed before the refusal leaves.
 */

/** The named reasons this construction refuses. */
export type CoverSupplementClosureCode =
  /** The frozen binding is missing, malformed, or does not prove its own digest. */
  | 'BINDING_INVALID'
  /** The frozen cover belongs to another project. */
  | 'PROJECT_MISMATCH'
  /** The frozen cover belongs to another run. */
  | 'RUN_MISMATCH'
  /** The frozen cover bytes are not there. */
  | 'COVER_BYTES_MISSING'
  /** The frozen cover bytes are there, but they are not the bytes that were frozen. */
  | 'COVER_BYTES_CHANGED'
  /** The frozen cover does not name the registered asset it was derived from. */
  | 'COVER_PROVENANCE_INVALID'
  /** The cover's rights chain is not the rights chain of its source asset. */
  | 'RIGHTS_MISMATCH'
  /** The source asset of the cover is not a registered asset of the base closure. */
  | 'SOURCE_ASSET_UNKNOWN'
  /** The closure already carries a cover, or the cover collides with an asset. */
  | 'DUPLICATE_ASSET'
  /** A sidecar is not the canonical document this Host writes. */
  | 'SIDECAR_MALFORMED'
  /** A path of the closure, of the cover or of the staging root escapes its root. */
  | 'PATH_ESCAPE'
  /** The base closure is not a usable committed closure. */
  | 'BASE_CLOSURE_INVALID'
  /** The film of the base closure is not the film that was declared. */
  | 'FILM_CHANGED'
  /** The geometry of the base closure is not the geometry that was declared. */
  | 'GEOMETRY_CHANGED'
  /** The staging root is not a fresh private directory. */
  | 'TARGET_INVALID';

/** The refusal of the cover supplement construction. */
export class CoverSupplementClosureError extends Error {
  readonly code: CoverSupplementClosureCode;
  constructor(code: CoverSupplementClosureCode, message: string, cause?: unknown) {
    super(message);
    this.code = code;
    this.name = 'CoverSupplementClosureError';
    if (cause !== undefined) {
      try {
        Object.defineProperty(this, 'cause', { value: cause, enumerable: false, configurable: true });
      } catch {
        /* the error carries what it can */
      }
    }
  }
}

function refuse(code: CoverSupplementClosureCode, message: string, cause?: unknown): never {
  throw new CoverSupplementClosureError(code, message, cause);
}

/** The input of one construction. Everything here is Host-owned; nothing is a request. */
export interface CoverSupplementClosureInput {
  /** The project the closure belongs to. */
  readonly project_id: string;
  /** The run the frozen cover belongs to. */
  readonly run_id: string;
  /** The immutable committed closure of the base version (the snapshot's `source` tree). */
  readonly base_root: string;
  /** The committed geometry, roots and assets of that closure. */
  readonly base_fact: CreatedSourceFact;
  /** The Host-frozen cover binding of this run. */
  readonly binding: FrozenCoverBinding;
  /** The private candidate root the frozen cover may live in. */
  readonly private_candidate_root: string;
  /** Every root the frozen cover may live in. */
  readonly private_candidate_roots?: readonly string[] | undefined;
  /** The private staging root of the new closure. It must not exist yet. */
  readonly target_root: string;
  /** Roots the staging root may not overlap. */
  readonly protected_roots?: readonly string[] | undefined;
  /** The digest of the base `film.html`, when the caller pins it. */
  readonly expected_film_sha256?: string | undefined;
}

/** One file of the constructed closure. */
export interface CoverSupplementClosureFile {
  readonly relative_path: string;
  readonly bytes: number;
  readonly sha256: string;
}

/** The cover that was added, as the closure states it. */
export interface CoverSupplementClosureCover {
  readonly cover_id: string;
  readonly candidate_set_id: string;
  readonly asset_id: string;
  readonly source_asset_id: string;
  readonly relative_path: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly rights_ref: string;
  readonly selection_digest: string;
}

/** The constructed closure. */
export interface CoverSupplementClosureResult {
  /** The staging root of the new closure. */
  readonly root: string;
  /** The validated geometry, roots and assets of the new closure. */
  readonly fact: CreatedSourceFact;
  /** Every file of the new closure, with its byte count and its digest. */
  readonly files: readonly CoverSupplementClosureFile[];
  /** The digest of the new draft plan: the plan the closure carries. */
  readonly plan_digest: string;
  /** The one cover that was added. */
  readonly cover: CoverSupplementClosureCover;
  /** The source-digest manifest of the new closure. */
  readonly manifest: SourceDigestManifest;
  /** The source digest of the new closure. */
  readonly source_digest: string;
}

const SHA256 = /^[a-f0-9]{64}$/;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_TEXT_BYTES = 64 * 1024 * 1024;
const MAX_COVER_BYTES = 32 * 1024 * 1024;
const HASH_CHUNK = 64 * 1024;

const META = 'prepared-native.json';
const DRAFT = 'draft-plan.json';
const RIGHTS = 'rights.json';
const FILM = 'film.html';
const SIDECARS: readonly string[] = [META, DRAFT, RIGHTS];

const overlaps = (left: string, right: string): boolean =>
  left === right || left.startsWith(right + sep) || right.startsWith(left + sep);

const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

interface StagedAsset {
  readonly asset_id: string;
  readonly path: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly duration_frames: number;
  readonly media_type: string;
  readonly source: AssetSource;
  readonly license: AssetLicense;
  readonly rights_ref: string;
  readonly recording_origin: string | null;
}

interface BaseSidecars {
  readonly metadata: Record<string, unknown>;
  readonly draft: Record<string, unknown>;
  readonly rights: Record<string, unknown>;
  readonly assets: readonly StagedAsset[];
  readonly subtitles: readonly { readonly subtitle_id: string; readonly path: string }[];
  readonly frame_count: number;
  readonly fps: { readonly num: number; readonly den: number };
  readonly clip_ids: readonly string[];
}

/**
 * Open a file for reading without following a link.
 *
 * The descriptor is the identity of the bytes: a file that is a link, a FIFO or a
 * directory is refused here rather than read.
 */
async function openRegular(path: string, code: CoverSupplementClosureCode, label: string): Promise<FileHandle> {
  let handle: FileHandle;
  try {
    handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (error) {
    if ((error as { code?: string }).code === 'ELOOP') refuse('PATH_ESCAPE', `A link is not a file: ${label}`, error);
    refuse(code, `A file of the closure could not be opened: ${label}`, error);
  }
  try {
    const info = await handle.stat();
    if (!info.isFile()) refuse(code, `A path of the closure is not a regular file: ${label}`);
  } catch (error) {
    await handle.close();
    if (error instanceof CoverSupplementClosureError) throw error;
    refuse(code, `A file of the closure could not be proved: ${label}`, error);
  }
  return handle;
}

/** Hash a descriptor with a bounded stream: the bytes never all sit in memory. */
async function hashDescriptor(handle: FileHandle): Promise<{ readonly bytes: number; readonly sha256: string }> {
  const hash = createHash('sha256');
  const buffer = Buffer.allocUnsafe(HASH_CHUNK);
  let bytes = 0;
  for (;;) {
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
    if (bytesRead === 0) break;
    hash.update(buffer.subarray(0, bytesRead));
    bytes += bytesRead;
  }
  return { bytes, sha256: hash.digest('hex') };
}

/** Read a whole descriptor under a bound: the small documents of the closure. */
async function readDescriptor(
  handle: FileHandle,
  max: number,
  code: CoverSupplementClosureCode,
  label: string,
): Promise<Buffer> {
  const bytes = await handle.readFile();
  if (bytes.length > max) refuse(code, `A document of the closure is too large: ${label}`);
  return bytes;
}

/** The canonical text this Host writes a sidecar in: canonical JSON plus one newline. */
function canonicalDocument(value: unknown): string {
  return canonicalJson(value) + '\n';
}

/**
 * Read one sidecar and prove that it is the canonical document this Host writes.
 *
 * A sidecar that was hand-edited, reordered or truncated is a malformed sidecar: the
 * closure would then carry a fact nobody can reproduce, and the closure is refused.
 */
async function readSidecar(root: string, relativePath: string): Promise<Record<string, unknown>> {
  const path = join(root, relativePath);
  const handle = await openRegular(path, 'BASE_CLOSURE_INVALID', relativePath);
  let text: string;
  try {
    text = (await readDescriptor(handle, MAX_TEXT_BYTES, 'BASE_CLOSURE_INVALID', relativePath)).toString('utf8');
  } finally {
    await handle.close();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    refuse('SIDECAR_MALFORMED', `A sidecar of the closure is not JSON: ${relativePath}`, error);
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    refuse('SIDECAR_MALFORMED', `A sidecar of the closure is not a document: ${relativePath}`);
  }
  let canonical: string;
  try {
    canonical = canonicalDocument(parsed);
  } catch (error) {
    refuse('SIDECAR_MALFORMED', `A sidecar of the closure is not canonical: ${relativePath}`, error);
  }
  if (canonical !== text) refuse('SIDECAR_MALFORMED', `A sidecar of the closure is not canonical: ${relativePath}`);
  return parsed as Record<string, unknown>;
}

const ASSET_KEYS = 'asset_id,bytes,duration_frames,license,media_type,path,recording_origin,rights_ref,sha256,source';

/** The provenance of a staged asset, in the shape the registry writes. */
function readAssetSource(value: unknown, label: string): AssetSource {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    refuse('SIDECAR_MALFORMED', `An asset of the closure has no provenance: ${label}`);
  }
  const record = value as Record<string, unknown>;
  if (!isText(record['label'])) {
    refuse('SIDECAR_MALFORMED', `An asset of the closure has an unusable provenance: ${label}`);
  }
  const kind = record['kind'];
  if (kind === 'derived') {
    const lineage = record['lineage'];
    if (!Array.isArray(lineage) || lineage.length === 0 || lineage.some((entry) => !isText(entry))) {
      refuse('SIDECAR_MALFORMED', `An asset of the closure has an unusable lineage: ${label}`);
    }
    if (Object.keys(record).sort().join(',') !== 'kind,label,lineage') {
      refuse('SIDECAR_MALFORMED', `An asset of the closure has unexpected provenance fields: ${label}`);
    }
    return { kind: 'derived', label: record['label'] as string, lineage: [...lineage] as string[] };
  }
  if (kind !== 'owned' && kind !== 'generated' && kind !== 'licensed') {
    refuse('SIDECAR_MALFORMED', `An asset of the closure has an unusable provenance kind: ${label}`);
  }
  if (record['uri'] === undefined) {
    if (Object.keys(record).sort().join(',') !== 'kind,label') {
      refuse('SIDECAR_MALFORMED', `An asset of the closure has unexpected provenance fields: ${label}`);
    }
    return { kind, label: record['label'] as string };
  }
  if (!isText(record['uri'])) {
    refuse('SIDECAR_MALFORMED', `An asset of the closure has an unusable provenance location: ${label}`);
  }
  if (Object.keys(record).sort().join(',') !== 'kind,label,uri') {
    refuse('SIDECAR_MALFORMED', `An asset of the closure has unexpected provenance fields: ${label}`);
  }
  return { kind, label: record['label'] as string, uri: record['uri'] as string };
}

/** The rights of a staged asset, in the shape the registry writes. */
function readAssetLicense(value: unknown, label: string): AssetLicense {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    refuse('SIDECAR_MALFORMED', `An asset of the closure has no licence: ${label}`);
  }
  const record = value as Record<string, unknown>;
  const status = record['status'];
  if (status !== 'cleared' && status !== 'restricted' && status !== 'unknown') {
    refuse('SIDECAR_MALFORMED', `An asset of the closure has an unusable licence status: ${label}`);
  }
  if (!isText(record['label']) || typeof record['commercial_use'] !== 'boolean') {
    refuse('SIDECAR_MALFORMED', `An asset of the closure has an unusable licence: ${label}`);
  }
  if (Object.keys(record).sort().join(',') !== 'commercial_use,label,status') {
    refuse('SIDECAR_MALFORMED', `An asset of the closure has unexpected licence fields: ${label}`);
  }
  return { status, label: record['label'] as string, commercial_use: record['commercial_use'] as boolean };
}

function readStagedAsset(value: unknown, label: string): StagedAsset {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    refuse('SIDECAR_MALFORMED', `An asset of the closure is not a document: ${label}`);
  }
  const record = value as Record<string, unknown>;
  if (Object.keys(record).sort().join(',') !== ASSET_KEYS) {
    refuse('SIDECAR_MALFORMED', `An asset of the closure has unexpected fields: ${label}`);
  }
  if (!isText(record['asset_id']) || !isText(record['path']) || !SHA256.test(String(record['sha256']))) {
    refuse('SIDECAR_MALFORMED', `An asset of the closure has an unusable identity: ${label}`);
  }
  if (!Number.isSafeInteger(record['bytes']) || (record['bytes'] as number) < 0) {
    refuse('SIDECAR_MALFORMED', `An asset of the closure has an unusable byte count: ${label}`);
  }
  if (!Number.isSafeInteger(record['duration_frames']) || (record['duration_frames'] as number) < 0) {
    refuse('SIDECAR_MALFORMED', `An asset of the closure has an unusable duration: ${label}`);
  }
  if (!isText(record['media_type']) || !isText(record['rights_ref'])) {
    refuse('SIDECAR_MALFORMED', `An asset of the closure has unusable rights facts: ${label}`);
  }
  if (record['source'] === null || typeof record['source'] !== 'object') {
    refuse('SIDECAR_MALFORMED', `An asset of the closure has no provenance: ${label}`);
  }
  if (record['license'] === null || typeof record['license'] !== 'object') {
    refuse('SIDECAR_MALFORMED', `An asset of the closure has no licence: ${label}`);
  }
  return {
    asset_id: record['asset_id'] as string,
    path: record['path'] as string,
    sha256: record['sha256'] as string,
    bytes: record['bytes'] as number,
    duration_frames: record['duration_frames'] as number,
    media_type: record['media_type'] as string,
    source: readAssetSource(record['source'], label),
    license: readAssetLicense(record['license'], label),
    rights_ref: record['rights_ref'] as string,
    recording_origin: (record['recording_origin'] as string | null) ?? null,
  };
}

/** The three sidecars of a base closure, read and proved against each other. */
async function readBaseSidecars(root: string, projectId: string): Promise<BaseSidecars> {
  const metadata = await readSidecar(root, META);
  const draft = await readSidecar(root, DRAFT);
  const rights = await readSidecar(root, RIGHTS);

  if (metadata['format'] !== 'narralens.prepared-native-output@1') {
    refuse('SIDECAR_MALFORMED', 'The native metadata of the closure is not the prepared-native document.');
  }
  if (metadata['project_id'] !== projectId) {
    refuse('PROJECT_MISMATCH', 'The native metadata of the closure belongs to another project.');
  }
  if (draft['format'] !== 'narralens.native-draft-plan@1') {
    refuse('SIDECAR_MALFORMED', 'The draft plan of the closure is not the native draft plan.');
  }
  if (draft['project_id'] !== projectId) {
    refuse('PROJECT_MISMATCH', 'The draft plan of the closure belongs to another project.');
  }
  if (rights['format'] !== 'narralens.staged-rights@1') {
    refuse('SIDECAR_MALFORMED', 'The rights document of the closure is not the staged-rights document.');
  }
  if (rights['project_id'] !== projectId) {
    refuse('PROJECT_MISMATCH', 'The rights document of the closure belongs to another project.');
  }

  const fps = metadata['fps'];
  if (fps === null || typeof fps !== 'object' || Array.isArray(fps)) {
    refuse('SIDECAR_MALFORMED', 'The native metadata of the closure has no frame rate.');
  }
  const fpsRecord = fps as Record<string, unknown>;
  if (!Number.isSafeInteger(fpsRecord['num']) || (fpsRecord['num'] as number) <= 0
    || !Number.isSafeInteger(fpsRecord['den']) || (fpsRecord['den'] as number) <= 0) {
    refuse('SIDECAR_MALFORMED', 'The native metadata of the closure has an unusable frame rate.');
  }
  const frameCount = metadata['frame_count'];
  if (!Number.isSafeInteger(frameCount) || (frameCount as number) < 0) {
    refuse('SIDECAR_MALFORMED', 'The native metadata of the closure has an unusable frame count.');
  }
  const clipIds = metadata['clip_ids'];
  if (!Array.isArray(clipIds) || clipIds.some((id) => !isText(id))) {
    refuse('SIDECAR_MALFORMED', 'The native metadata of the closure has no clip identifiers.');
  }
  const subtitles = metadata['subtitles'];
  if (!Array.isArray(subtitles)) refuse('SIDECAR_MALFORMED', 'The native metadata of the closure has no subtitle list.');
  const readSubtitles: { subtitle_id: string; path: string }[] = [];
  for (const entry of subtitles) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      refuse('SIDECAR_MALFORMED', 'A subtitle of the closure is not a document.');
    }
    const record = entry as Record<string, unknown>;
    if (Object.keys(record).sort().join(',') !== 'path,subtitle_id' || !isText(record['subtitle_id']) || !isText(record['path'])) {
      refuse('SIDECAR_MALFORMED', 'A subtitle of the closure has unexpected fields.');
    }
    readSubtitles.push({ subtitle_id: record['subtitle_id'] as string, path: record['path'] as string });
  }
  const rawAssets = metadata['assets'];
  if (!Array.isArray(rawAssets)) refuse('SIDECAR_MALFORMED', 'The native metadata of the closure has no assets.');
  const assets = rawAssets.map((entry, index) => readStagedAsset(entry, `assets[${index}]`));
  if (canonicalDigest(rights['assets']) !== canonicalDigest(rawAssets)) {
    refuse('RIGHTS_MISMATCH', 'The rights document of the closure does not state the assets of its metadata.');
  }
  return {
    metadata,
    draft,
    rights,
    assets,
    subtitles: readSubtitles,
    frame_count: frameCount as number,
    fps: { num: fpsRecord['num'] as number, den: fpsRecord['den'] as number },
    clip_ids: clipIds as string[],
  };
}

/**
 * The projection of a staged asset onto the committed asset fact.
 *
 * The projection drops the two fields the committed fact does not carry: the rights
 * reference lives in the rights document, and the recording origin is a fact of the
 * registry, not of the committed geometry.
 */
function committedAsset(asset: StagedAsset) {
  return {
    asset_id: asset.asset_id,
    path: asset.path,
    sha256: asset.sha256,
    bytes: asset.bytes,
    duration_frames: asset.duration_frames,
    media_type: asset.media_type,
    source: asset.source,
    license: asset.license,
  };
}

/** The committed asset facts of a closure, read out of its own native metadata. */
function committedAssetsOf(assets: readonly StagedAsset[]) {
  return assets.map(committedAsset);
}

/** Every file of a closure tree, with its byte count and its digest. */
async function walkClosure(root: string, canonicalRoot: string): Promise<CoverSupplementClosureFile[]> {
  const files: CoverSupplementClosureFile[] = [];
  const visit = async (directory: string, prefix: string): Promise<void> => {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of [...entries].sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))) {
      const absolute = join(directory, entry.name);
      const relativePath = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isSymbolicLink()) refuse('PATH_ESCAPE', `A link is not a file of the closure: ${relativePath}`);
      if (entry.isDirectory()) {
        await visit(absolute, relativePath);
        continue;
      }
      if (!entry.isFile()) refuse('BASE_CLOSURE_INVALID', `A path of the closure is not a regular file: ${relativePath}`);
      const handle = await openRegular(absolute, 'BASE_CLOSURE_INVALID', relativePath);
      try {
        const digest = await hashDescriptor(handle);
        files.push({ relative_path: relativePath, bytes: digest.bytes, sha256: digest.sha256 });
      } finally {
        await handle.close();
      }
      // The file is the one the closure names: nothing in the tree is a link.
      const canonical = await realpath(absolute);
      if (canonical !== join(canonicalRoot, ...relativePath.split('/'))) {
        refuse('PATH_ESCAPE', `A path of the closure leaves its root: ${relativePath}`);
      }
    }
  };
  await visit(root, '');
  return files;
}

/** Read the frozen cover of this run and refuse every binding that is not the frozen one. */
function readFrozenCover(input: CoverSupplementClosureInput): {
  readonly frozen: FrozenProjectCover;
  readonly cover: NativeDraftCover;
} {
  let frozen: FrozenProjectCover;
  try {
    frozen = readFrozenProjectCover({ document: input.binding.document, digest: input.binding.digest });
  } catch (error) {
    refuse('BINDING_INVALID', 'The frozen cover binding is not the fact that was frozen.', error);
  }
  if (frozen.project_id !== input.project_id) {
    refuse('PROJECT_MISMATCH', 'The frozen cover binding belongs to another project.');
  }
  if (frozen.run_id !== input.run_id) {
    refuse('RUN_MISMATCH', 'The frozen cover binding belongs to another run.');
  }
  let cover: NativeDraftCover | null;
  try {
    cover = readTaskFrozenCover({
      binding: input.binding,
      private_candidate_root: input.private_candidate_root,
      private_candidate_roots: input.private_candidate_roots,
      project_id: input.project_id,
      run_id: input.run_id,
    });
  } catch (error) {
    refuse('BINDING_INVALID', 'The frozen cover binding is not usable.', error);
  }
  if (cover === null) refuse('BINDING_INVALID', 'The task carries no frozen cover.');
  return { frozen, cover };
}

/**
 * The bytes of the frozen cover, proved against the fact that froze them.
 *
 * The descriptor does not follow a link, the path has to stay inside the private
 * candidate root that carries it, and the bytes have to hash to the digest the
 * selection froze.
 */
async function readFrozenCoverBytes(
  input: CoverSupplementClosureInput,
  frozen: FrozenProjectCover,
  cover: NativeDraftCover,
): Promise<Buffer> {
  const roots = coverRootsOf({
    private_candidate_root: input.private_candidate_root,
    private_candidate_roots: input.private_candidate_roots,
  });
  const carrying = coverRootCarrying(roots, frozen.cover.relative_path);
  const root = resolve(carrying);
  const path = resolve(root, frozen.cover.relative_path);
  if (path !== cover.absolute_path) {
    refuse('PATH_ESCAPE', 'The frozen cover does not live in the private candidate root that carries it.');
  }
  if (!path.startsWith(root + sep)) {
    refuse('PATH_ESCAPE', 'The frozen cover leaves the private candidate root.');
  }
  const handle = await openRegular(path, 'COVER_BYTES_MISSING', 'the frozen cover');
  let bytes: Buffer;
  try {
    bytes = await readDescriptor(handle, MAX_COVER_BYTES, 'COVER_BYTES_MISSING', 'the frozen cover');
  } finally {
    await handle.close();
  }
  const digest = createHash('sha256').update(bytes).digest('hex');
  if (bytes.length !== cover.bytes || digest !== cover.sha256) {
    refuse('COVER_BYTES_CHANGED', 'The frozen cover bytes are not the bytes that were frozen.');
  }
  if (!bytes.subarray(0, PNG_MAGIC.length).equals(PNG_MAGIC)) {
    refuse('COVER_BYTES_CHANGED', 'The frozen cover bytes are not a PNG.');
  }
  const canonicalRoot = await realpath(root);
  if ((await realpath(path)) !== join(canonicalRoot, ...frozen.cover.relative_path.split('/'))) {
    refuse('PATH_ESCAPE', 'The frozen cover is a link.');
  }
  return bytes;
}

/**
 * Construct the staging closure of a cover supplement.
 *
 * The caller owns the transaction; this function owns the closure. It returns the
 * validated facts and the file digests of a closure that carries the frozen cover as a
 * supplement and that keeps the film and the timeline of the base version exactly.
 */
export async function buildCoverSupplementClosure(
  input: CoverSupplementClosureInput,
): Promise<CoverSupplementClosureResult> {
  if (!isText(input.project_id) || !isText(input.run_id)) {
    refuse('BASE_CLOSURE_INVALID', 'The construction needs a project and a run.');
  }
  const targetRoot = resolve(input.target_root);
  const baseRoot = resolve(input.base_root);
  if (!isText(input.private_candidate_root)) {
    refuse('BINDING_INVALID', 'The construction needs a private candidate root.');
  }
  for (const protectedRoot of input.protected_roots ?? []) {
    if (!isText(protectedRoot)) continue;
    if (overlaps(targetRoot, resolve(protectedRoot))) {
      refuse('TARGET_INVALID', 'The staging root overlaps a protected root.');
    }
  }
  if (overlaps(targetRoot, baseRoot)) {
    refuse('TARGET_INVALID', 'The staging root overlaps the base closure.');
  }
  const existing = await lstat(targetRoot).catch(() => null);
  if (existing !== null) refuse('TARGET_INVALID', 'The staging root already exists.');

  let base: CreatedSourceFact;
  try {
    base = validateCreatedSourceFact(input.base_fact);
  } catch (error) {
    refuse('BASE_CLOSURE_INVALID', 'The base closure carries no valid committed facts.', error);
  }

  const { frozen, cover } = readFrozenCover(input);
  const coverBytes = await readFrozenCoverBytes(input, frozen, cover);

  // The base closure is read through its own descriptors; nothing is trusted by name.
  const baseInfo = await lstat(baseRoot).catch(() => null);
  if (baseInfo === null || !baseInfo.isDirectory() || baseInfo.isSymbolicLink()) {
    refuse('BASE_CLOSURE_INVALID', 'The base closure is not a directory of this Host.');
  }
  const canonicalBase = await realpath(baseRoot);
  const baseFiles = await walkClosure(baseRoot, canonicalBase);
  const baseByPath = new Map(baseFiles.map((file) => [file.relative_path, file]));
  for (const root of base.roots) {
    if (!baseByPath.has(root)) {
      refuse('BASE_CLOSURE_INVALID', `The base closure does not carry a declared root: ${root}`);
    }
  }
  for (const file of baseFiles) {
    if (!base.roots.includes(file.relative_path)) {
      refuse('BASE_CLOSURE_INVALID', `The base closure carries a file that no root declares: ${file.relative_path}`);
    }
  }
  const filmFile = baseByPath.get(FILM);
  if (filmFile === undefined) refuse('BASE_CLOSURE_INVALID', 'The base closure carries no film.');
  if (input.expected_film_sha256 !== undefined && filmFile.sha256 !== input.expected_film_sha256) {
    refuse('FILM_CHANGED', 'The film of the base closure is not the film that was declared.');
  }

  const sidecars = await readBaseSidecars(baseRoot, input.project_id);
  if (sidecars.frame_count !== base.frame_count
    || canonicalDigest(sidecars.fps) !== canonicalDigest(base.fps)
    || canonicalDigest(sidecars.subtitles) !== canonicalDigest(base.subtitles)
    || canonicalDigest(committedAssetsOf(sidecars.assets)) !== canonicalDigest(base.assets)) {
    refuse('GEOMETRY_CHANGED', 'The geometry of the base closure is not the geometry that was committed.');
  }

  // The cover is the one the Host froze, and it is a supplement of this closure.
  if (sidecars.draft['cover'] !== undefined) {
    refuse('DUPLICATE_ASSET', 'The base closure already carries a cover.');
  }
  const coverAssetIdValue = coverAssetId(cover.sha256);
  const coverRelativePathValue = coverRelativePath(cover.sha256);
  if (sidecars.assets.some((asset) => asset.asset_id === coverAssetIdValue || asset.path === coverRelativePathValue)) {
    refuse('DUPLICATE_ASSET', 'The cover collides with an asset of the base closure.');
  }
  const sourceAsset = sidecars.assets.find((asset) => asset.asset_id === cover.source_asset_id);
  if (sourceAsset === undefined) {
    refuse('SOURCE_ASSET_UNKNOWN', 'The cover was not derived from a registered asset of this closure.');
  }
  if (canonicalDigest(sourceAsset.license) !== canonicalDigest(cover.license)
    || sourceAsset.rights_ref !== cover.rights_ref) {
    refuse('RIGHTS_MISMATCH', 'The cover does not inherit the rights chain of its source asset.');
  }
  if (cover.source.kind !== 'derived' || !cover.source.lineage.includes(cover.source_asset_id)) {
    refuse('COVER_PROVENANCE_INVALID', 'The cover does not name the asset it was derived from.');
  }

  const coverAsset: StagedAsset = {
    asset_id: coverAssetIdValue,
    path: coverRelativePathValue,
    sha256: cover.sha256,
    bytes: cover.bytes,
    duration_frames: 0,
    media_type: 'image/png',
    source: cover.source,
    license: cover.license,
    rights_ref: cover.rights_ref,
    recording_origin: null,
  };
  const coverBlock = {
    cover_id: cover.cover_id,
    candidate_set_id: cover.candidate_set_id,
    asset_id: coverAssetIdValue,
    source_asset_id: cover.source_asset_id,
    relative_path: coverRelativePathValue,
    media_type: 'image/png',
    sha256: cover.sha256,
    bytes: cover.bytes,
    width: cover.width,
    height: cover.height,
    source: cover.source,
    license: cover.license,
    rights_ref: cover.rights_ref,
    selection_digest: cover.selection_digest,
  };

  // The three sidecars are the ONLY documents that change. The plan gains the cover
  // block, the metadata gains the cover asset and the new plan digest, and the rights
  // document gains the same asset list as the metadata.
  const newDraftText = canonicalJson({ ...sidecars.draft, cover: coverBlock });
  const newPlanDigest = createHash('sha256').update(newDraftText, 'utf8').digest('hex');
  const newAssets = [...sidecars.assets, coverAsset];
  const newMetadata = { ...sidecars.metadata, plan_digest: newPlanDigest, assets: newAssets };
  const newRights = { ...sidecars.rights, assets: newAssets };
  const newRoots = [...base.roots, coverRelativePathValue];

  const fact = validateCreatedSourceFact({
    schema_version: 1,
    roots: newRoots,
    subtitles: sidecars.subtitles,
    frame_count: sidecars.frame_count,
    fps: sidecars.fps,
    assets: committedAssetsOf(newAssets),
  });

  // The staging closure is built in a private root of its own. A refusal leaves
  // nothing behind: the root is removed before the refusal leaves this function.
  await mkdir(targetRoot, { recursive: true, mode: 0o700 });
  let built = false;
  try {
    for (const file of baseFiles) {
      if (SIDECARS.includes(file.relative_path)) continue;
      const target = resolve(targetRoot, file.relative_path);
      if (!target.startsWith(targetRoot + sep)) {
        refuse('PATH_ESCAPE', `A file of the closure leaves the staging root: ${file.relative_path}`);
      }
      await mkdir(dirname(target), { recursive: true, mode: 0o700 });
      await copyFile(join(canonicalBase, ...file.relative_path.split('/')), target);
    }
    await mkdir(dirname(resolve(targetRoot, coverRelativePathValue)), { recursive: true, mode: 0o700 });
    await writeFile(resolve(targetRoot, coverRelativePathValue), coverBytes, { flag: 'wx', mode: 0o600 });
    await writeFile(resolve(targetRoot, DRAFT), newDraftText + '\n', { flag: 'wx', mode: 0o600 });
    await writeFile(resolve(targetRoot, META), canonicalDocument(newMetadata), { flag: 'wx', mode: 0o600 });
    await writeFile(resolve(targetRoot, RIGHTS), canonicalDocument(newRights), { flag: 'wx', mode: 0o600 });

    // The copy is proved against the base it came from: the bytes that were copied are
    // the bytes the base closure declared. The three sidecars are the documents this
    // construction changes ON PURPOSE, so they are proved apart: the base sidecars are
    // read again and they have to be the very documents this construction read.
    const stagedFiles = await walkClosure(targetRoot, await realpath(targetRoot));
    for (const file of stagedFiles) {
      if (SIDECARS.includes(file.relative_path)) continue;
      const origin = baseByPath.get(file.relative_path);
      if (origin === undefined) continue;
      if (origin.sha256 !== file.sha256 || origin.bytes !== file.bytes) {
        refuse('FILM_CHANGED', `A file of the base closure changed while it was copied: ${file.relative_path}`);
      }
    }
    const baseSidecarsAfter = await readBaseSidecars(baseRoot, input.project_id);
    if (canonicalDigest(baseSidecarsAfter.metadata) !== canonicalDigest(sidecars.metadata)
      || canonicalDigest(baseSidecarsAfter.draft) !== canonicalDigest(sidecars.draft)
      || canonicalDigest(baseSidecarsAfter.rights) !== canonicalDigest(sidecars.rights)) {
      refuse('SIDECAR_MALFORMED', 'The sidecars of the base closure changed while it was copied.');
    }
    const stagedFilm = stagedFiles.find((file) => file.relative_path === FILM);
    if (stagedFilm === undefined || stagedFilm.sha256 !== filmFile.sha256 || stagedFilm.bytes !== filmFile.bytes) {
      refuse('FILM_CHANGED', 'The film of the staging closure is not the film of the base closure.');
    }
    const stagedMetadata = await readSidecar(targetRoot, META);
    const stagedDraft = await readSidecar(targetRoot, DRAFT);
    if (stagedMetadata['frame_count'] !== sidecars.frame_count
      || canonicalDigest(stagedMetadata['fps']) !== canonicalDigest(sidecars.fps)
      || canonicalDigest(stagedMetadata['clip_ids']) !== canonicalDigest(sidecars.clip_ids)
      || canonicalDigest(stagedMetadata['subtitles']) !== canonicalDigest(sidecars.subtitles)) {
      refuse('GEOMETRY_CHANGED', 'The staging closure does not carry the geometry of the base closure.');
    }
    const stagedFilmText = await readFile(resolve(targetRoot, FILM), 'utf8');
    if (stagedFilmText.includes(coverRelativePathValue)) {
      refuse('GEOMETRY_CHANGED', 'The film of the staging closure references the cover: a cover is never a scene.');
    }

    // The reader that will judge this closure judges it now.
    const digest = await computeSourceDigest({
      root: targetRoot,
      roots: newRoots,
      engine: 'openfilm',
      engineUpstreamSha: OPENFILM_UPSTREAM_SHA,
    });
    if (digest.external_reference_count !== 0) {
      refuse('BASE_CLOSURE_INVALID', 'The staging closure reaches outside itself.');
    }
    let coverFact: ReturnType<typeof readNativeCoverFact>;
    try {
      coverFact = readNativeCoverFact(
        stagedDraft,
        stagedMetadata as unknown as Parameters<typeof readNativeCoverFact>[1],
        digest.manifest,
      );
    } catch (error) {
      refuse('SIDECAR_MALFORMED', 'The staging closure does not satisfy the cover reader.', error);
    }
    if (coverFact === null || coverFact.sha256 !== cover.sha256 || coverFact.relative_path !== coverRelativePathValue) {
      refuse('SIDECAR_MALFORMED', 'The staging closure does not carry the frozen cover.');
    }

    built = true;
    return {
      root: targetRoot,
      fact,
      files: stagedFiles,
      plan_digest: newPlanDigest,
      cover: {
        cover_id: cover.cover_id,
        candidate_set_id: cover.candidate_set_id,
        asset_id: coverAssetIdValue,
        source_asset_id: cover.source_asset_id,
        relative_path: coverRelativePathValue,
        sha256: cover.sha256,
        bytes: cover.bytes,
        rights_ref: cover.rights_ref,
        selection_digest: cover.selection_digest,
      },
      manifest: digest.manifest,
      source_digest: digest.source_digest,
    };
  } finally {
    if (!built) await rm(targetRoot, { recursive: true, force: true }).catch(() => undefined);
  }
}
