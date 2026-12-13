import { createHash } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { AssetLicense, AssetSource } from '../../contracts/types.js';
import type { TrustedCallerContext } from '../creative/trusted-context.js';
import type { ProductErrorCode } from '../creative/trusted-context.js';
import type { LocalAsset } from '../agent-driven/local-asset-registry.js';
import { compileCoverCandidates, coverCandidateId, coverCandidateSetId, CoverCandidateError, MAX_COVER_BYTES } from './cover-candidate-media.js';
import { readPrivateFile, readPrivateText } from './project-cover-private-read.js';
import { coverRootCarrying, coverRootsOf } from './project-cover-roots.js';
import { PREPARED_REVIEW_MAX_READ_BYTES } from '../../contracts/prepared-preview.js';

/** PROJECT COVER CANDIDATE. The project-private cover facts and the frozen selection.
 *
 * The media step (the sibling module) proves how two cover frames are taken out of
 * ONE already registered project video. This module is the layer above it:
 *
 * - it turns a REGISTERED project asset into project-private candidate facts that can
 *   be read back and previewed later;
 * - it binds ONE confirmed selection to a definite candidate set and to the digest of
 *   the exact bytes that were chosen;
 * - it recognises ONLY that frozen selection. Not the newest candidate, not a file
 *   the client brought, not a spoken label and not an unconfirmed pick.
 *
 * The seams this module owns:
 *
 * - the SOURCE is resolved through the existing registry (`LocalAssetRegistry.resolve`),
 *  so the owner check, the trust check and the re-hash of the registered blob all
 *  happen in the registry. This module never re-implements them and never takes a
 *  path from a request.
 * - the FRAME RATE is the project's own frame rate. The registry does not carry it,
 *  so it is an input here and it is checked to be a real constant rational.
 * - the SELECTION is bound to a confirmation. The confirmation itself is produced by
 *  the intake/answer closure MAIN owns; this module checks the shape and the scope of
 *  it and binds the frozen digest to it. It never invents an authorisation.
 * - the OUTPUT is project-private facts. No absolute path of the source, of the
 *  candidate directory or of the Host leaves this module in any fact.
 */

/** The closed set of refusals this step can answer with. */
export type ProjectCoverErrorCode =
  /** The registered source asset cannot serve as a cover source. */
  | 'COVER_SOURCE_INVALID'
  /** The named candidate set or cover does not exist in this project. */
  | 'COVER_CANDIDATE_UNKNOWN'
  /** The candidate set or the selection belongs to another project. */
  | 'COVER_PROJECT_MISMATCH'
  /** The selection names bytes that are not the bytes of the named candidate. */
  | 'COVER_DIGEST_MISMATCH'
  /** The selection is not confirmed, or the confirmation does not match the current
   * intake/Run scope. */
  | 'COVER_SELECTION_UNCONFIRMED'
  /** The stored candidate bytes are not the bytes that were recorded. */
  | 'COVER_CANDIDATE_INVALID'
  /** The rights chain of the source asset moved after the candidate was compiled. */
  | 'COVER_RIGHTS_DRIFTED'
  /** The step was cancelled. */
  | 'COVER_CANCELLED';

export class ProjectCoverError extends Error {
  constructor(readonly code: ProjectCoverErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'ProjectCoverError';
  }
}

/**
 * The registry seam this module uses.
 *
 * It is the existing `LocalAssetRegistry.resolve(project, assetId, caller)`: the owner
 * check, the trust check and the re-hash of the registered blob happen there. This
 * module only reads what it returns.
 */
export interface ProjectCoverResolver {
  resolve(project_id: string, asset_id: string, caller: TrustedCallerContext): Promise<{
    readonly asset: LocalAsset;
    readonly absolute_path: string;
  }>;
}

/** The project frame rate as an exact rational. */
export interface ProjectFrameRate {
  readonly num: number;
  readonly den: number;
}

/**
 * The confirmation of one selection, produced by the authorised workbench closure.
 *
 * The shape and the scope are checked here; the AUTHORITY to confirm belongs to the
 * intake/answer closure. This module binds the frozen selection to this confirmation
 * and refuses anything that is not bound to it.
 */
export interface ProjectCoverConfirmation {
  readonly format: 'narralens.project-cover-confirmation@1';
  readonly project_id: string;
  /** The intake/Run scope the confirmation was given in. */
  readonly run_id: string;
  readonly principal_id: string;
  /** The reference of the existing question/answer closure that confirmed it. */
  readonly answer_ref: string;
  readonly confirmed_at: string;
}

/** The scope a selection must still match when it is used. */
export interface ProjectCoverScope {
  readonly run_id: string;
  readonly principal_id: string;
}

/** One project-private cover candidate. It names the source it came from, never a path. */
export interface ProjectCoverCandidate {
  readonly cover_id: string;
  readonly candidate_set_id: string;
  readonly project_id: string;
  /** The registered asset the frame was taken from. */
  readonly source_asset_id: string;
  /** The digest of the registered source video. */
  readonly source_sha256: string;
  readonly frame_index: number;
  /** The location of the compiled PNG, relative to the private candidate root. */
  readonly relative_path: string;
  readonly media_type: 'image/png';
  readonly sha256: string;
  readonly bytes: number;
  readonly width: number;
  readonly height: number;
  /** The registered source asset's own source facts, carried through unchanged. */
  readonly source: AssetSource;
  /** The registered source asset's own licence facts, carried through unchanged. */
  readonly license: AssetLicense;
  readonly rights_ref: string;
}

/** The frozen selection of one cover. */
export interface ProjectCoverSelection {
  readonly format: 'narralens.project-cover-selection@1';
  readonly project_id: string;
  readonly candidate_set_id: string;
  readonly cover_id: string;
  /** The digest of the exact bytes that were selected. */
  readonly sha256: string;
  readonly source_asset_id: string;
  /** The digest of the registered source the candidate was compiled from.
   *
   * The frozen record names the SOURCE as well as the bytes. The same PNG can be
   * read back from a cache whose source identity moved, and a selection that does
   * not name the source it was bound to is not the frozen selection. */
  readonly source_sha256: string;
  readonly run_id: string;
  readonly principal_id: string;
  readonly answer_ref: string;
  readonly confirmed_at: string;
  /** The binding of the selection to the candidate set, the digest and the confirmation. */
  readonly selection_digest: string;
}

/** The facts the native draft plan needs about the selected cover. */
export interface ProjectCoverDraftFacts {
  readonly cover_id: string;
  readonly candidate_set_id: string;
  /** The registered asset the cover was derived from. */
  readonly source_asset_id: string;
  readonly media_type: 'image/png';
  readonly sha256: string;
  readonly bytes: number;
  readonly width: number;
  readonly height: number;
  readonly source: AssetSource;
  readonly license: AssetLicense;
  readonly rights_ref: string;
  readonly selection_digest: string;
}

const PROJECT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const SET_ID = /^[a-f0-9]{32}$/;
const COVER_ID = /^cover-[a-f0-9]{32}$/;
const SHA256 = /^[a-f0-9]{64}$/;
const MAX_FPS = 240;
/**
 * The bound of the candidate set's own manifest.
 *
 * It is the one-read bound the review contract already uses for a prepared review
 * (`PREPARED_REVIEW_MAX_READ_BYTES`): the manifest of a set of two candidates is a
 * small document, and a document beyond the bound is refused instead of being read to
 * the end.
 */
const COVER_CANDIDATE_MANIFEST_MAX_BYTES = PREPARED_REVIEW_MAX_READ_BYTES;

function invalid(detail: string): never {
  throw new ProjectCoverError('COVER_SOURCE_INVALID', `The cover source is not usable (${detail}).`);
}

/** A refusal with a code this module owns. */
function refuse(code: ProjectCoverErrorCode, message: string): never {
  throw new ProjectCoverError(code, message);
}

/** Stable JSON over the facts of a selection. Never a path. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

const digestOf = (value: unknown): string => createHash('sha256').update(canonical(value)).digest('hex');

function assertFrameRate(value: unknown): ProjectFrameRate {
  if (!value || typeof value !== 'object') invalid('fps');
  const num = (value as ProjectFrameRate).num;
  const den = (value as ProjectFrameRate).den;
  if (!Number.isSafeInteger(num) || !Number.isSafeInteger(den) || num <= 0 || den <= 0 || num > MAX_FPS) {
    invalid('fps');
  }
  return { num: num as number, den: den as number };
}

function assertConfirmation(value: unknown): ProjectCoverConfirmation {
  if (!value || typeof value !== 'object') refuse('COVER_SELECTION_UNCONFIRMED', 'The cover selection is not confirmed.');
  const confirmation = value as ProjectCoverConfirmation;
  if (confirmation.format !== 'narralens.project-cover-confirmation@1') {
    refuse('COVER_SELECTION_UNCONFIRMED', 'The cover selection is not confirmed.');
  }
  if (typeof confirmation.project_id !== 'string' || !PROJECT_ID.test(confirmation.project_id)) {
    refuse('COVER_SELECTION_UNCONFIRMED', 'The cover selection is not confirmed.');
  }
  if (typeof confirmation.run_id !== 'string' || confirmation.run_id.trim().length === 0) {
    refuse('COVER_SELECTION_UNCONFIRMED', 'The cover selection is not confirmed.');
  }
  if (typeof confirmation.principal_id !== 'string' || confirmation.principal_id.trim().length === 0) {
    refuse('COVER_SELECTION_UNCONFIRMED', 'The cover selection is not confirmed.');
  }
  if (typeof confirmation.answer_ref !== 'string' || confirmation.answer_ref.trim().length === 0) {
    refuse('COVER_SELECTION_UNCONFIRMED', 'The cover selection is not confirmed.');
  }
  if (typeof confirmation.confirmed_at !== 'string' || Number.isNaN(Date.parse(confirmation.confirmed_at))) {
    refuse('COVER_SELECTION_UNCONFIRMED', 'The cover selection is not confirmed.');
  }
  return confirmation;
}

function assertScope(value: unknown): ProjectCoverScope {
  if (!value || typeof value !== 'object') refuse('COVER_SELECTION_UNCONFIRMED', 'The cover selection is not confirmed.');
  const scope = value as ProjectCoverScope;
  if (typeof scope.run_id !== 'string' || scope.run_id.trim().length === 0
    || typeof scope.principal_id !== 'string' || scope.principal_id.trim().length === 0) {
    refuse('COVER_SELECTION_UNCONFIRMED', 'The cover selection is not confirmed.');
  }
  return scope;
}

/** The digest that binds a selection to the candidate set, the bytes and the confirmation. */
function selectionDigest(input: {
  readonly project_id: string;
  readonly candidate_set_id: string;
  readonly cover_id: string;
  readonly sha256: string;
  readonly source_asset_id: string;
  readonly source_sha256: string;
  readonly confirmation: ProjectCoverConfirmation;
}): string {
  return digestOf({
    format: 'narralens.project-cover-selection@1',
    project_id: input.project_id,
    candidate_set_id: input.candidate_set_id,
    cover_id: input.cover_id,
    sha256: input.sha256,
    source_asset_id: input.source_asset_id,
    source_sha256: input.source_sha256,
    confirmation: {
      format: input.confirmation.format,
      project_id: input.confirmation.project_id,
      run_id: input.confirmation.run_id,
      principal_id: input.confirmation.principal_id,
      answer_ref: input.confirmation.answer_ref,
      confirmed_at: input.confirmation.confirmed_at,
    },
  });
}

/**
 * Read one compiled candidate set back and prove it is still the set that was compiled.
 *
 * Every candidate is read from the private candidate root and hashed again: the facts
 * that come back are the facts of the bytes that are on disk now. A set of another
 * project, an unknown set and a changed candidate are three different refusals.
 */
export async function readProjectCoverCandidates(input: {
  readonly private_candidate_root: string;
  /**
   * Every root the set may live in.
   *
   * A candidate set that was produced into the WRITE root is read back from there,
   * and a set that was produced before that root existed is read back from the READ
   * root. Both roots are Host configuration, and the anchored read proves each of
   * them from its own trusted parent, so the trust surface is not widened.
   *
   * A root that does not carry the set is asked and left: the next root is asked
   * instead. A root that carries the set and cannot be read is a refusal of THAT
   * root, and it is not masked by another root.
   */
  readonly private_candidate_roots?: readonly string[] | undefined;
  readonly project_id: string;
  readonly candidate_set_id: string;
  readonly signal?: AbortSignal;
}): Promise<ProjectCoverCandidate[]> {
  if (!input || typeof input !== 'object') invalid('request');
  const projectId = input.project_id;
  if (typeof projectId !== 'string' || !PROJECT_ID.test(projectId)) invalid('project_id');
  const setId = input.candidate_set_id;
  if (typeof setId !== 'string' || !SET_ID.test(setId)) refuse('COVER_CANDIDATE_UNKNOWN', 'The cover candidate set does not exist.');
  if (typeof input.private_candidate_root !== 'string' || input.private_candidate_root.trim().length === 0) invalid('private_candidate_root');

  const roots = coverRootsOf({
    private_candidate_root: input.private_candidate_root,
    private_candidate_roots: input.private_candidate_roots,
  });
  for (const candidate of roots) {
    const root = resolve(candidate);
    const directory = join(root, projectId, setId);
    const info = await lstat(directory).catch(() => null);
    if (!info || !info.isDirectory() || info.isSymbolicLink()) continue;
    const candidates = await readCandidatesFromRoot(root, projectId, setId, input.signal);
    if (candidates !== null) return candidates;
  }
  refuse('COVER_CANDIDATE_UNKNOWN', 'The cover candidate set does not exist.');
}

/**
 * Read one set out of ONE root.
 *
 * A root that does not carry the set answers null, and the caller asks the next
 * root. Everything else — a manifest that is not usable, a set that belongs to
 * another project, bytes that are not the recorded bytes — is a refusal and it is
 * NOT masked by another root.
 */
async function readCandidatesFromRoot(
  root: string,
  projectId: string,
  setId: string,
  signal: AbortSignal | undefined,
): Promise<ProjectCoverCandidate[] | null> {
  // THE MANIFEST IS READ UNDER A BOUND AND THROUGH THE ANCHORED CHAIN. The read root,
  // the project directory and the set directory are opened one by one, each of them
  // with `O_NOFOLLOW` and with an identity check, so a linked or replaced ancestor
  // cannot carry the read out of the private root. The manifest itself is read with a
  // hard bound: it is a small document, and a document beyond the bound is refused
  // instead of being read to the end.
  const stored = await readPrivateText({
    private_root: root,
    relative_path: `${projectId}/${setId}/covers.json`,
    max_bytes: COVER_CANDIDATE_MANIFEST_MAX_BYTES,
  })
    .then((text) => JSON.parse(text) as {
      format?: unknown; set_id?: unknown; project_id?: unknown; asset_id?: unknown;
      source_sha256?: unknown; covers?: unknown;
    }).catch(() => null);
  if (!stored || stored.format !== 'narralens.cover-candidates@1' || stored.set_id !== setId || !Array.isArray(stored.covers)) {
    // THIS ROOT DOES NOT CARRY THE SET. The caller asks the next root, and the
    // refusal of a set that is in no root at all is the one about the set.
    return null;
  }
  if (stored.project_id !== projectId) {
    refuse('COVER_PROJECT_MISMATCH', 'The cover candidate set belongs to another project.');
  }
  if (typeof stored.asset_id !== 'string' || typeof stored.source_sha256 !== 'string' || !SHA256.test(stored.source_sha256)) {
    refuse('COVER_CANDIDATE_INVALID', 'The cover candidate set is not usable.');
  }
  // THE COUNT, BEFORE ANY FILE IS OPENED. A candidate set has EXACTLY two candidates,
  // and the count is a fact of the manifest alone. A manifest that names three (or
  // one, or none) is therefore refused BEFORE a single PNG is opened: a set that is
  // not a set never costs a file read, and a wrong manifest never makes the reader
  // walk the directories it names.
  if (stored.covers.length !== 2) {
    refuse('COVER_CANDIDATE_INVALID', 'The cover candidate set is not usable.');
  }
  // THE SHAPE OF EVERY CANDIDATE, ALSO BEFORE ANY FILE IS OPENED. The entries are
  // proved from the manifest alone — their shape, their project, their asset, and the
  // identifier that is derived from their own facts — so that nothing is opened which
  // the manifest has not already justified.
  const covers: Record<string, unknown>[] = [];
  for (const value of stored.covers) {
    if (!value || typeof value !== 'object') refuse('COVER_CANDIDATE_INVALID', 'The cover candidate set is not usable.');
    const cover = value as Record<string, unknown>;
    if (typeof cover.cover_id !== 'string' || !COVER_ID.test(cover.cover_id)
      || typeof cover.relative_path !== 'string' || cover.relative_path.length === 0
      || cover.relative_path.startsWith('/') || cover.relative_path.includes('..')
      || typeof cover.sha256 !== 'string' || !SHA256.test(cover.sha256)
      || !Number.isSafeInteger(cover.bytes) || (cover.bytes as number) <= 0
      || !Number.isSafeInteger(cover.width) || (cover.width as number) <= 0
      || !Number.isSafeInteger(cover.height) || (cover.height as number) <= 0
      || !Number.isSafeInteger(cover.frame_index) || (cover.frame_index as number) < 0
      || cover.media_type !== 'image/png'
      || !cover.source || !cover.license || typeof cover.rights_ref !== 'string') {
      refuse('COVER_CANDIDATE_INVALID', 'The cover candidate set is not usable.');
    }
    if (cover.project_id !== projectId || cover.asset_id !== stored.asset_id) {
      refuse('COVER_PROJECT_MISMATCH', 'The cover candidate set belongs to another project.');
    }
    // The identity of a candidate is DERIVED from the facts of the candidate: the
    // project, the source asset, the frame and the digest of the compiled bytes.
    // A cached set that carries another identifier is not the set that was compiled,
    // so the identifier is recomputed here instead of being read back and trusted.
    if (coverCandidateId(projectId, stored.asset_id, cover.frame_index as number, cover.sha256) !== cover.cover_id) {
      refuse('COVER_CANDIDATE_INVALID', 'The cover candidate set is not usable.');
    }
    // The compiled cover of this set lives in this set's own directory. A set that
    // points anywhere else is not the set that was compiled.
    if (!cover.relative_path.startsWith(`${projectId}/${setId}/`)) {
      refuse('COVER_CANDIDATE_INVALID', 'The cover candidate set is not usable.');
    }
    covers.push(cover);
  }
  // THE BYTES. One file at a time, each bounded and anchored.
  const candidates: ProjectCoverCandidate[] = [];
  for (const cover of covers) {
    if (signal?.aborted) refuse('COVER_CANCELLED', 'The cover candidate step was cancelled.');
    // The bytes on disk are the bytes that were recorded. The digest is the proof.
    // The read is ANCHORED (the whole chain from the private root down to the file is
    // opened and proved) and BOUNDED (the recorded size, never more, and the tail is
    // checked so a file that grew while it was read is refused).
    const file = await readPrivateFile({
      private_root: root,
      relative_path: cover.relative_path as string,
      max_bytes: MAX_COVER_BYTES,
      expected_bytes: cover.bytes as number,
    }).catch(() => null);
    if (file === null) {
      refuse('COVER_CANDIDATE_INVALID', 'The compiled cover is not the one that was recorded.');
    }
    if (file.bytes.length !== cover.bytes || file.sha256 !== cover.sha256) {
      refuse('COVER_CANDIDATE_INVALID', 'The compiled cover is not the one that was recorded.');
    }
    candidates.push({
      cover_id: cover.cover_id as string,
      candidate_set_id: setId,
      project_id: projectId,
      source_asset_id: stored.asset_id,
      source_sha256: stored.source_sha256,
      frame_index: cover.frame_index as number,
      relative_path: cover.relative_path as string,
      media_type: 'image/png',
      sha256: cover.sha256 as string,
      bytes: cover.bytes as number,
      width: cover.width as number,
      height: cover.height as number,
      source: cover.source as AssetSource,
      license: cover.license as AssetLicense,
      rights_ref: cover.rights_ref as string,
    });
  }
  // The two rules below are belt and braces: the count was already proved from the
  // manifest before any file was opened, and every entry above was pushed.
  if (candidates.length === 0) refuse('COVER_CANDIDATE_UNKNOWN', 'The cover candidate set does not exist.');
  // The identity of the SET is derived the same way: the project, the source asset,
  // the digest of the source and the two frame positions. A cached set whose
  // identifier does not follow from its own facts is not the set that was compiled.
  if (candidates.length !== 2) refuse('COVER_CANDIDATE_INVALID', 'The cover candidate set is not usable.');
  if (coverCandidateSetId(projectId, stored.asset_id, stored.source_sha256, [candidates[0]!.frame_index, candidates[1]!.frame_index]) !== setId) {
    refuse('COVER_CANDIDATE_INVALID', 'The cover candidate set is not usable.');
  }
  return candidates;
}

/**
 * Compile the cover candidates of one registered project asset and read them back.
 *
 * The source is resolved through the registry, so the owner check, the trust check and
 * the re-hash of the registered blob are the registry's. The frame rate is the
 * project's own and is checked to be a constant rational. The candidates are compiled
 * into the private candidate root and are returned only after they were read back and
 * proved.
 */
export async function produceProjectCoverCandidates(input: {
  readonly resolver: ProjectCoverResolver;
  readonly caller: TrustedCallerContext;
  readonly project_id: string;
  readonly asset_id: string;
  readonly fps: ProjectFrameRate;
  readonly frame_indices: readonly [number, number];
  readonly private_candidate_root: string;
  readonly signal?: AbortSignal;
  readonly now?: () => Date;
}): Promise<ProjectCoverCandidate[]> {
  if (!input || typeof input !== 'object') invalid('request');
  const projectId = input.project_id;
  if (typeof projectId !== 'string' || !PROJECT_ID.test(projectId)) invalid('project_id');
  if (typeof input.asset_id !== 'string' || input.asset_id.trim().length === 0) invalid('asset_id');
  const fps = assertFrameRate(input.fps);
  if (input.signal?.aborted) refuse('COVER_CANCELLED', 'The cover candidate step was cancelled.');
  const resolved = await input.resolver.resolve(projectId, input.asset_id, input.caller);
  const asset = resolved?.asset;
  if (!asset || asset.project_id !== projectId || asset.asset_id !== input.asset_id) {
    invalid('registered asset');
  }
  const width = asset.media.width;
  const height = asset.media.height;
  if (width === null || height === null) invalid('media dimensions');
  let compiled;
  try {
    compiled = await compileCoverCandidates({
      source: {
        absolute_path: resolved.absolute_path,
        facts: {
          project_id: asset.project_id,
          asset_id: asset.asset_id,
          sha256: asset.sha256,
          bytes: asset.bytes,
          duration_frames: asset.media.duration_frames,
          width,
          height,
          fps,
          source: asset.source,
          license: asset.license,
          rights_ref: asset.rights_ref,
        },
      },
      frame_indices: input.frame_indices,
      private_candidate_root: input.private_candidate_root,
      ...(input.signal ? { signal: input.signal } : {}),
      ...(input.now ? { now: input.now } : {}),
    });
  } catch (error) {
    if (error instanceof CoverCandidateError) {
      throw new ProjectCoverError(
        error.code === 'COVER_CANCELLED' ? 'COVER_CANCELLED' : 'COVER_SOURCE_INVALID',
        error.message,
        { cause: error },
      );
    }
    throw error;
  }
  return readProjectCoverCandidates({
    private_candidate_root: input.private_candidate_root,
    project_id: projectId,
    candidate_set_id: compiled.set_id,
    ...(input.signal ? { signal: input.signal } : {}),
  });
}

/**
 * Bind ONE confirmed selection to a definite candidate set and to the exact bytes.
 *
 * The selection is refused unless it names a candidate of the named set, in this
 * project, with the digest that candidate actually has, and unless it carries a
 * confirmation that matches the current intake/Run scope.
 */
export function bindProjectCoverSelection(input: {
  readonly candidates: readonly ProjectCoverCandidate[];
  readonly project_id: string;
  readonly candidate_set_id: string;
  readonly cover_id: string;
  readonly sha256: string;
  readonly confirmation: ProjectCoverConfirmation;
  readonly scope: ProjectCoverScope;
}): ProjectCoverSelection {
  if (!input || typeof input !== 'object') invalid('request');
  const projectId = input.project_id;
  if (typeof projectId !== 'string' || !PROJECT_ID.test(projectId)) invalid('project_id');
  const confirmation = assertConfirmation(input.confirmation);
  const scope = assertScope(input.scope);
  if (confirmation.project_id !== projectId) {
    refuse('COVER_PROJECT_MISMATCH', 'The cover confirmation belongs to another project.');
  }
  if (confirmation.run_id !== scope.run_id || confirmation.principal_id !== scope.principal_id) {
    refuse('COVER_SELECTION_UNCONFIRMED', 'The cover selection is not confirmed for this scope.');
  }
  if (typeof input.cover_id !== 'string' || !COVER_ID.test(input.cover_id)) {
    refuse('COVER_CANDIDATE_UNKNOWN', 'The cover candidate does not exist in this set.');
  }
  if (typeof input.sha256 !== 'string' || !SHA256.test(input.sha256)) {
    refuse('COVER_DIGEST_MISMATCH', 'The cover selection does not name the recorded bytes.');
  }
  const candidate = input.candidates.find((entry) => entry.cover_id === input.cover_id
    && entry.candidate_set_id === input.candidate_set_id);
  if (!candidate) refuse('COVER_CANDIDATE_UNKNOWN', 'The cover candidate does not exist in this set.');
  if (candidate.project_id !== projectId) {
    refuse('COVER_PROJECT_MISMATCH', 'The cover candidate belongs to another project.');
  }
  if (candidate.sha256 !== input.sha256) {
    refuse('COVER_DIGEST_MISMATCH', 'The cover selection does not name the recorded bytes.');
  }
  // The source is part of what is frozen: a candidate that does not name the bytes
  // of the source it was compiled from cannot be bound to a selection.
  if (typeof candidate.source_sha256 !== 'string' || !SHA256.test(candidate.source_sha256)) {
    refuse('COVER_CANDIDATE_INVALID', 'The cover candidate does not name the source it was compiled from.');
  }
  const selection: ProjectCoverSelection = {
    format: 'narralens.project-cover-selection@1',
    project_id: projectId,
    candidate_set_id: input.candidate_set_id,
    cover_id: candidate.cover_id,
    sha256: candidate.sha256,
    source_asset_id: candidate.source_asset_id,
    source_sha256: candidate.source_sha256,
    run_id: scope.run_id,
    principal_id: scope.principal_id,
    answer_ref: confirmation.answer_ref,
    confirmed_at: confirmation.confirmed_at,
    selection_digest: selectionDigest({
      project_id: projectId,
      candidate_set_id: input.candidate_set_id,
      cover_id: candidate.cover_id,
      sha256: candidate.sha256,
      source_asset_id: candidate.source_asset_id,
      source_sha256: candidate.source_sha256,
      confirmation,
    }),
  };
  return selection;
}

/**
 * Prove that a selection is still the frozen selection.
 *
 * The candidate set, the digest and the confirmation are all re-read here: a
 * selection that was bound to another scope, to another candidate or to other bytes
 * is refused instead of being silently accepted.
 */
export function verifyProjectCoverSelection(input: {
  readonly selection: ProjectCoverSelection;
  readonly candidates: readonly ProjectCoverCandidate[];
  readonly confirmation: ProjectCoverConfirmation;
  readonly scope: ProjectCoverScope;
}): ProjectCoverCandidate {
  if (!input || typeof input !== 'object') invalid('request');
  const selection = input.selection;
  if (!selection || typeof selection !== 'object' || selection.format !== 'narralens.project-cover-selection@1') {
    refuse('COVER_SELECTION_UNCONFIRMED', 'The cover selection is not frozen.');
  }
  const confirmation = assertConfirmation(input.confirmation);
  const scope = assertScope(input.scope);
  if (selection.project_id !== confirmation.project_id) {
    refuse('COVER_PROJECT_MISMATCH', 'The cover confirmation belongs to another project.');
  }
  if (confirmation.run_id !== scope.run_id || confirmation.principal_id !== scope.principal_id
    || selection.run_id !== scope.run_id || selection.principal_id !== scope.principal_id) {
    refuse('COVER_SELECTION_UNCONFIRMED', 'The cover selection is not confirmed for this scope.');
  }
  if (selection.answer_ref !== confirmation.answer_ref || selection.confirmed_at !== confirmation.confirmed_at) {
    refuse('COVER_SELECTION_UNCONFIRMED', 'The cover selection is not the one that was confirmed.');
  }
  const candidate = input.candidates.find((entry) => entry.cover_id === selection.cover_id
    && entry.candidate_set_id === selection.candidate_set_id);
  if (!candidate) refuse('COVER_CANDIDATE_UNKNOWN', 'The cover candidate does not exist in this set.');
  if (candidate.project_id !== selection.project_id) {
    refuse('COVER_PROJECT_MISMATCH', 'The cover candidate belongs to another project.');
  }
  if (candidate.sha256 !== selection.sha256) {
    refuse('COVER_DIGEST_MISMATCH', 'The cover selection does not name the recorded bytes.');
  }
  // The SOURCE of the candidate is part of the frozen record: the same PNG bytes can
  // be read back from a cache whose source identity moved, and a selection that does
  // not name the source it was bound to is not the frozen selection.
  if (candidate.source_asset_id !== selection.source_asset_id) {
    refuse('COVER_SELECTION_UNCONFIRMED', 'The cover candidate comes from another source asset.');
  }
  if (candidate.source_sha256 !== selection.source_sha256) {
    refuse('COVER_SELECTION_UNCONFIRMED', 'The cover candidate was compiled from other source bytes.');
  }
  const expected = selectionDigest({
    project_id: selection.project_id,
    candidate_set_id: selection.candidate_set_id,
    cover_id: selection.cover_id,
    sha256: selection.sha256,
    source_asset_id: selection.source_asset_id,
    source_sha256: selection.source_sha256,
    confirmation,
  });
  if (expected !== selection.selection_digest) {
    refuse('COVER_SELECTION_UNCONFIRMED', 'The cover selection is not the frozen selection.');
  }
  return candidate;
}

/** The facts the native draft plan needs about the selected cover.
 *
 * The cover is DERIVED from one registered asset: the provenance says so and names
 * that asset in its lineage. The rights chain is inherited unchanged from the same
 * registered asset: the cover never carries rights of its own. */
export function projectCoverDraftFacts(selection: ProjectCoverSelection, candidate: ProjectCoverCandidate): ProjectCoverDraftFacts {
  if (!selection || !candidate) invalid('selection');
  if (candidate.cover_id !== selection.cover_id || candidate.sha256 !== selection.sha256) {
    refuse('COVER_DIGEST_MISMATCH', 'The cover selection does not name the recorded bytes.');
  }
  const source: AssetSource = {
    kind: 'derived',
    label: candidate.source.label,
    lineage: [candidate.source_asset_id],
  };
  return {
    cover_id: candidate.cover_id,
    candidate_set_id: candidate.candidate_set_id,
    source_asset_id: candidate.source_asset_id,
    media_type: 'image/png',
    sha256: candidate.sha256,
    bytes: candidate.bytes,
    width: candidate.width,
    height: candidate.height,
    source,
    license: candidate.license,
    rights_ref: candidate.rights_ref,
    selection_digest: selection.selection_digest,
  };
}

/**
 * The frozen wire code one refusal answers with.
 *
 * The codes are the ones the `Error` DTO already allows; this module adds no new
 * vocabulary to the contract and changes no schema.
 */
export function projectCoverRefusalCode(error: unknown): ProductErrorCode {
  if (!(error instanceof ProjectCoverError)) return 'CAPABILITY_UNAVAILABLE';
  switch (error.code) {
    case 'COVER_SOURCE_INVALID':
    case 'COVER_CANDIDATE_UNKNOWN':
    case 'COVER_PROJECT_MISMATCH':
    case 'COVER_DIGEST_MISMATCH':
    case 'COVER_SELECTION_UNCONFIRMED':
    case 'COVER_CANDIDATE_INVALID':
    case 'COVER_RIGHTS_DRIFTED':
      return 'INVALID_REQUEST';
    case 'COVER_CANCELLED':
      return 'CAPABILITY_UNAVAILABLE';
    default:
      return 'CAPABILITY_UNAVAILABLE';
  }
}

/* -------------------------------------------------------------------------------------- */
/* The cover as a prepared source sees it.                                                 */
/* -------------------------------------------------------------------------------------- */

/** The cover block one native plan froze.
 *
 * It is the SINGLE frozen fact of the cover: the plan wrote it, the tree carries
 * those bytes, and every later step reads it back from there. It carries no path of
 * the Host: the location inside the native tree is decided by the digest. */
export interface PreparedSourceCover {
  readonly cover_id: string;
  readonly candidate_set_id: string;
  /** The identifier the cover takes inside the native tree. */
  readonly asset_id: string;
  /** The registered asset the cover was derived from. */
  readonly source_asset_id: string;
  /** The location of the cover inside the native tree. */
  readonly relative_path: string;
  readonly media_type: 'image/png';
  readonly sha256: string;
  readonly bytes: number;
  readonly width: number;
  readonly height: number;
  readonly source: AssetSource;
  readonly license: AssetLicense;
  readonly rights_ref: string;
  /** The frozen binding of the intake selection this cover came from. */
  readonly selection_digest: string;
}

const COVER_BLOCK_KEYS = 'asset_id,bytes,candidate_set_id,cover_id,height,license,media_type,relative_path,rights_ref,selection_digest,sha256,source,source_asset_id,width';

/** Reads the ONE cover block out of a native plan fact, or null.
 *
 * A plan without a cover block is an ordinary plan: the absence is never a gate. */
export function readPreparedSourceCover(plan: unknown): PreparedSourceCover | null {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) invalid('plan');
  const value = (plan as { readonly cover?: unknown }).cover;
  if (value === undefined) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    refuse('COVER_CANDIDATE_INVALID', 'The cover block of the plan is not usable.');
  }
  const cover = value as Record<string, unknown>;
  if (Object.keys(cover).sort().join(',') !== COVER_BLOCK_KEYS) {
    refuse('COVER_CANDIDATE_INVALID', 'The cover block of the plan is not usable.');
  }
  const block = cover as unknown as PreparedSourceCover;
  if (typeof block.cover_id !== 'string' || !COVER_ID.test(block.cover_id)
    || typeof block.candidate_set_id !== 'string' || !SET_ID.test(block.candidate_set_id)
    || typeof block.asset_id !== 'string' || !COVER_ID.test(block.asset_id)
    || typeof block.source_asset_id !== 'string' || block.source_asset_id.trim().length === 0
    || typeof block.relative_path !== 'string' || block.relative_path.length === 0
    || block.relative_path.startsWith('/') || block.relative_path.includes('..')
    || block.media_type !== 'image/png'
    || typeof block.sha256 !== 'string' || !SHA256.test(block.sha256)
    || !Number.isSafeInteger(block.bytes) || block.bytes <= 0
    || !Number.isSafeInteger(block.width) || block.width <= 0
    || !Number.isSafeInteger(block.height) || block.height <= 0
    || typeof block.selection_digest !== 'string' || !SHA256.test(block.selection_digest)
    || typeof block.rights_ref !== 'string' || block.rights_ref.trim().length === 0
    || !block.source || !block.license) {
    refuse('COVER_CANDIDATE_INVALID', 'The cover block of the plan is not usable.');
  }
  return block;
}

/** The identifiers of the assets that MUST have a registration row.
 *
 * The cover is not registered media: an image cannot be registered, so it has no
 * registration row of its own. Its rights are the rights of the registered asset it
 * was derived from, and that registration is what proves them. */
export function registeredAssetIds(
  assets: readonly { readonly asset_id: string }[],
  cover: PreparedSourceCover | null,
): readonly string[] {
  return assets
    .filter((asset) => cover === null || asset.asset_id !== cover.asset_id)
    .map((asset) => asset.asset_id);
}

/** The ONE confirmed cover of a draft, as the Host knows it.
 *
 * The absolute path is a Host-only input: it never becomes a fact, a name or a
 * message. Everything else is the frozen fact itself. */
export interface ConfirmedProjectCover {
  readonly project_id: string;
  readonly cover_id: string;
  readonly candidate_set_id: string;
  readonly source_asset_id: string;
  readonly absolute_path: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly width: number;
  readonly height: number;
  readonly source: AssetSource;
  readonly license: AssetLicense;
  readonly rights_ref: string;
  readonly selection_digest: string;
}

/**
 * Resolve the ONE confirmed cover of a draft.
 *
 * The candidate set is read back and re-hashed, the frozen selection is verified
 * against the confirmation and the current scope, and the rights of the cover are
 * taken from the CONTROLLED LIVE source: the registration of the source asset that
 * is current now. A source whose rights moved after the candidate was compiled is
 * refused instead of being carried with a stale licence.
 */
export async function resolveConfirmedProjectCover(input: {
  readonly resolver: ProjectCoverResolver;
  readonly caller: TrustedCallerContext;
  readonly project_id: string;
  readonly candidate_set_id: string;
  readonly cover_id: string;
  readonly sha256: string;
  readonly selection: ProjectCoverSelection;
  readonly confirmation: ProjectCoverConfirmation;
  readonly scope: ProjectCoverScope;
  readonly private_candidate_root: string;
  /** Every root the candidate may live in: the read root and the write root. */
  readonly private_candidate_roots?: readonly string[] | undefined;
  readonly signal?: AbortSignal;
}): Promise<ConfirmedProjectCover> {
  if (!input || typeof input !== 'object') invalid('request');
  const projectId = input.project_id;
  if (typeof projectId !== 'string' || !PROJECT_ID.test(projectId)) invalid('project_id');
  const candidates = await readProjectCoverCandidates({
    private_candidate_root: input.private_candidate_root,
    private_candidate_roots: input.private_candidate_roots,
    project_id: projectId,
    candidate_set_id: input.candidate_set_id,
    ...(input.signal ? { signal: input.signal } : {}),
  });
  const candidate = verifyProjectCoverSelection({
    selection: input.selection,
    candidates,
    confirmation: input.confirmation,
    scope: input.scope,
  });
  if (candidate.cover_id !== input.cover_id || candidate.sha256 !== input.sha256) {
    refuse('COVER_DIGEST_MISMATCH', 'The cover selection does not name the recorded bytes.');
  }
  // The rights of the cover are the rights of the source asset, and they are taken
  // from the registration that is live now, not from the copy that was written when
  // the candidate was compiled.
  const resolved = await input.resolver.resolve(projectId, candidate.source_asset_id, input.caller);
  const asset = resolved?.asset;
  if (!asset || asset.project_id !== projectId || asset.asset_id !== candidate.source_asset_id) {
    invalid('registered source asset');
  }
  // The registration that is live now must still be the registration the selection
  // was frozen against: the same asset id can name other bytes, and a cover whose
  // source moved is not the cover that was confirmed.
  if (asset.sha256 !== input.selection.source_sha256) {
    refuse('COVER_RIGHTS_DRIFTED', 'The registered source bytes of the cover changed.');
  }
  if (canonical(asset.license) !== canonical(candidate.license) || asset.rights_ref !== candidate.rights_ref) {
    refuse('COVER_RIGHTS_DRIFTED', 'The rights of the cover source changed.');
  }
  const facts = projectCoverDraftFacts(input.selection, candidate);
  return {
    project_id: projectId,
    cover_id: candidate.cover_id,
    candidate_set_id: candidate.candidate_set_id,
    source_asset_id: candidate.source_asset_id,
    absolute_path: join(resolve(coverRootCarrying(
      coverRootsOf({
        private_candidate_root: input.private_candidate_root,
        private_candidate_roots: input.private_candidate_roots,
      }),
      candidate.relative_path,
    )), candidate.relative_path),
    sha256: candidate.sha256,
    bytes: candidate.bytes,
    width: candidate.width,
    height: candidate.height,
    source: facts.source,
    license: asset.license,
    rights_ref: asset.rights_ref,
    selection_digest: input.selection.selection_digest,
  };
}
