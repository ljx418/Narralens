import type { AssetLicense, AssetSource } from '../../contracts/types.js';
import { canonicalDigest, canonicalJson } from '../creative/digest.js';
import { projectCoverDraftFacts, type ProjectCoverCandidate, type ProjectCoverSelection } from './project-cover-candidate.js';

/**
 * THE FROZEN COVER BINDING (NL-010 正式封面采用合同 ¶2).
 *
 * The contract asks for one thing above all: the workbench-initiated follow-up task
 * FREEZES the chosen cover into the existing durable job input, and the runtime
 * consumes ONLY that frozen fact — it never reads the latest candidates.
 *
 * This module owns that frozen fact and nothing else:
 *
 * - it is DERIVED from a trusted, accepted review decision: the decision, the trusted
 *   confirmation it produced and the immutable candidate document the review package
 *   named. It is never assembled out of a client's request.
 * - it is DIGESTED: the canonical digest of the whole document binds the decision, the
 *   confirmation, the approved bytes, the selection and the candidate's own facts
 *   together. A reader recomputes that digest and refuses a document that moved.
 * - it is SHAPED: every field is checked here, so a fact that was written by another
 *   program cannot reach the assembler as a cover.
 *
 * The document travels as canonical JSON inside the public `cover_binding` field, so
 * the public contract carries a reference and a digest and not a second vocabulary
 * for the cover.
 */

/** The frozen facts of the chosen candidate. */
export interface FrozenProjectCoverFacts {
  /** The location of the compiled cover inside the Host's private candidate root. */
  readonly relative_path: string;
  readonly bytes: number;
  readonly width: number;
  readonly height: number;
  readonly media_type: 'image/png';
  /** The provenance of the source the frame was taken from. */
  readonly source: AssetSource;
  /** The rights of the source the frame was taken from. */
  readonly license: AssetLicense;
  readonly rights_ref: string;
}

/** The ONE frozen cover fact of a run. */
export interface FrozenProjectCover {
  readonly format: 'narralens.project-cover-binding@1';
  readonly project_id: string;
  readonly run_id: string;
  readonly principal_id: string;
  /** The review package the decision was taken on. */
  readonly review_package_id: string;
  readonly package_version: number;
  /** The trusted decision that chose this cover. */
  readonly decision_id: string;
  /** The trusted confirmation the decision registered. */
  readonly confirmation_id: string;
  /** The digest of the exact bytes the trusted UI approved. */
  readonly action_digest: string;
  /** The frozen selection: the identity of the choice and its source. */
  readonly selection: ProjectCoverSelection;
  /** The frozen facts of the chosen candidate. */
  readonly cover: FrozenProjectCoverFacts;
}

const SET_ID = /^[a-f0-9]{32}$/;
const COVER_ID = /^cover-[a-f0-9]{32}$/;
const SHA256 = /^[a-f0-9]{64}$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

const BINDING_KEYS = [
  'action_digest',
  'confirmation_id',
  'cover',
  'decision_id',
  'format',
  'package_version',
  'principal_id',
  'project_id',
  'review_package_id',
  'run_id',
  'selection',
].join(',');

const SELECTION_KEYS = [
  'answer_ref',
  'candidate_set_id',
  'confirmed_at',
  'cover_id',
  'format',
  'principal_id',
  'project_id',
  'run_id',
  'selection_digest',
  'sha256',
  'source_asset_id',
  'source_sha256',
].join(',');

const COVER_KEYS = [
  'bytes',
  'height',
  'license',
  'media_type',
  'relative_path',
  'rights_ref',
  'source',
  'width',
].join(',');

const LICENSE_KEYS = 'commercial_use,label,status';

function invalid(detail: string): never {
  throw new Error(`The frozen cover binding is not usable (${detail}).`);
}

function assertKeys(record: Record<string, unknown>, keys: string, detail: string): void {
  if (Object.keys(record).sort().join(',') !== keys) invalid(detail);
}

function assertId(value: unknown, detail: string): string {
  if (typeof value !== 'string' || !ID.test(value)) invalid(detail);
  return value;
}

function assertDigest(value: unknown, detail: string): string {
  if (typeof value !== 'string' || !SHA256.test(value)) invalid(detail);
  return value;
}

function assertSource(value: unknown): AssetSource {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('source');
  const record = value as Record<string, unknown>;
  if (typeof record['label'] !== 'string' || record['label'].length === 0) invalid('source');
  if (record['kind'] === 'derived') {
    const lineage = record['lineage'];
    if (!Array.isArray(lineage) || lineage.length === 0
      || lineage.some((entry) => typeof entry !== 'string' || entry.length === 0)) invalid('source');
    assertKeys(record, 'kind,label,lineage', 'source');
    return { kind: 'derived', label: record['label'], lineage: [...lineage] } as AssetSource;
  }
  if (record['kind'] !== 'owned' && record['kind'] !== 'generated' && record['kind'] !== 'licensed') {
    invalid('source');
  }
  if (record['uri'] === undefined) {
    assertKeys(record, 'kind,label', 'source');
    return { kind: record['kind'], label: record['label'] } as AssetSource;
  }
  if (typeof record['uri'] !== 'string') invalid('source');
  assertKeys(record, 'kind,label,uri', 'source');
  return { kind: record['kind'], label: record['label'], uri: record['uri'] } as AssetSource;
}

function assertLicense(value: unknown): AssetLicense {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('license');
  const record = value as Record<string, unknown>;
  assertKeys(record, LICENSE_KEYS, 'license');
  if (record['status'] !== 'cleared' && record['status'] !== 'restricted' && record['status'] !== 'unknown') {
    invalid('license');
  }
  if (typeof record['label'] !== 'string' || record['label'].length === 0) invalid('license');
  if (typeof record['commercial_use'] !== 'boolean') invalid('license');
  return {
    status: record['status'],
    label: record['label'],
    commercial_use: record['commercial_use'],
  };
}

function assertSelection(value: unknown): ProjectCoverSelection {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('selection');
  const record = value as Record<string, unknown>;
  assertKeys(record, SELECTION_KEYS, 'selection');
  if (record['format'] !== 'narralens.project-cover-selection@1') invalid('selection');
  if (typeof record['candidate_set_id'] !== 'string' || !SET_ID.test(record['candidate_set_id'])) invalid('selection');
  if (typeof record['cover_id'] !== 'string' || !COVER_ID.test(record['cover_id'])) invalid('selection');
  if (typeof record['source_asset_id'] !== 'string' || record['source_asset_id'].length === 0) invalid('selection');
  assertDigest(record['sha256'], 'selection');
  assertDigest(record['source_sha256'], 'selection');
  assertDigest(record['selection_digest'], 'selection');
  if (typeof record['answer_ref'] !== 'string' || record['answer_ref'].length === 0) invalid('selection');
  if (typeof record['confirmed_at'] !== 'string' || Number.isNaN(Date.parse(record['confirmed_at']))) invalid('selection');
  assertId(record['project_id'], 'selection');
  assertId(record['run_id'], 'selection');
  assertId(record['principal_id'], 'selection');
  return {
    format: 'narralens.project-cover-selection@1',
    project_id: record['project_id'] as string,
    candidate_set_id: record['candidate_set_id'] as string,
    cover_id: record['cover_id'] as string,
    sha256: record['sha256'] as string,
    source_asset_id: record['source_asset_id'] as string,
    source_sha256: record['source_sha256'] as string,
    run_id: record['run_id'] as string,
    principal_id: record['principal_id'] as string,
    answer_ref: record['answer_ref'] as string,
    confirmed_at: record['confirmed_at'] as string,
    selection_digest: record['selection_digest'] as string,
  };
}

function assertCover(value: unknown): FrozenProjectCoverFacts {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('cover');
  const record = value as Record<string, unknown>;
  assertKeys(record, COVER_KEYS, 'cover');
  const relative = record['relative_path'];
  if (typeof relative !== 'string' || relative.length === 0
    || relative.startsWith('/') || relative.includes('..')) invalid('cover');
  if (!Number.isSafeInteger(record['bytes']) || (record['bytes'] as number) <= 0) invalid('cover');
  if (!Number.isSafeInteger(record['width']) || (record['width'] as number) <= 0) invalid('cover');
  if (!Number.isSafeInteger(record['height']) || (record['height'] as number) <= 0) invalid('cover');
  if (record['media_type'] !== 'image/png') invalid('cover');
  if (typeof record['rights_ref'] !== 'string' || record['rights_ref'].length === 0) invalid('cover');
  return {
    relative_path: relative,
    bytes: record['bytes'] as number,
    width: record['width'] as number,
    height: record['height'] as number,
    media_type: 'image/png',
    source: assertSource(record['source']),
    license: assertLicense(record['license']),
    rights_ref: record['rights_ref'] as string,
  };
}

/** The canonical JSON of a frozen binding: the exact text that travels. */
export function frozenProjectCoverDocument(binding: FrozenProjectCover): string {
  return canonicalJson(binding);
}

/** The digest of a frozen binding. It binds the decision, the bytes and the facts. */
export function frozenProjectCoverDigest(binding: unknown): string {
  return canonicalDigest(binding);
}

/**
 * Read a frozen binding back and prove that it is the one that was frozen.
 *
 * The document is parsed, every field is checked and the digest is recomputed: a
 * binding that was edited after it was frozen does not read back.
 */
export function readFrozenProjectCover(input: {
  readonly document: string;
  readonly digest: string;
}): FrozenProjectCover {
  if (!input || typeof input !== 'object') invalid('request');
  if (typeof input.document !== 'string' || input.document.length === 0) invalid('document');
  if (typeof input.digest !== 'string' || !SHA256.test(input.digest)) invalid('digest');
  let parsed: unknown;
  try {
    parsed = JSON.parse(input.document);
  } catch {
    return invalid('document');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) invalid('document');
  const record = parsed as Record<string, unknown>;
  assertKeys(record, BINDING_KEYS, 'document');
  if (record['format'] !== 'narralens.project-cover-binding@1') invalid('format');
  const binding: FrozenProjectCover = {
    format: 'narralens.project-cover-binding@1',
    project_id: assertId(record['project_id'], 'project_id'),
    run_id: assertId(record['run_id'], 'run_id'),
    principal_id: assertId(record['principal_id'], 'principal_id'),
    review_package_id: assertId(record['review_package_id'], 'review_package_id'),
    package_version: Number.isSafeInteger(record['package_version']) && (record['package_version'] as number) >= 1
      ? (record['package_version'] as number) : invalid('package_version'),
    decision_id: assertId(record['decision_id'], 'decision_id'),
    confirmation_id: assertId(record['confirmation_id'], 'confirmation_id'),
    action_digest: assertDigest(record['action_digest'], 'action_digest'),
    selection: assertSelection(record['selection']),
    cover: assertCover(record['cover']),
  };
  // The digest is recomputed over the parsed document, so a document that was
  // changed after it was frozen cannot be read back as the frozen one.
  if (frozenProjectCoverDigest(binding) !== input.digest) invalid('digest');
  if (canonicalJson(binding) !== input.document) invalid('document');
  return binding;
}

/**
 * Derive the frozen binding of one accepted choice.
 *
 * The facts come from the frozen selection and from the candidate that selection
 * names; the approval comes from the trusted decision. The approved bytes are the
 * bytes of the candidate: a decision that approved other bytes is refused here
 * rather than frozen.
 *
 * The PROVENANCE of the frozen cover is the derived one (`projectCoverDraftFacts`):
 * the cover is derived from the source asset that the selection and the candidate
 * already agree on, and its lineage names that asset. The candidate's own source is
 * the source asset's source and stays where it is — in the candidate and in the
 * candidate set the review named.
 */
export function freezeProjectCover(input: {
  readonly selection: ProjectCoverSelection;
  readonly candidate: ProjectCoverCandidate;
  readonly review_package_id: string;
  readonly package_version: number;
  readonly decision_id: string;
  readonly confirmation_id: string;
  readonly action_digest: string;
}): FrozenProjectCover {
  if (!input || typeof input !== 'object') invalid('request');
  const selection = input.selection;
  const candidate = input.candidate;
  if (!selection || !candidate) invalid('request');
  if (candidate.cover_id !== selection.cover_id || candidate.sha256 !== selection.sha256) {
    invalid('the approved bytes are not the bytes of the candidate');
  }
  if (candidate.candidate_set_id !== selection.candidate_set_id) invalid('the candidate set moved');
  if (candidate.source_asset_id !== selection.source_asset_id) invalid('the source asset moved');
  if (candidate.source_sha256 !== selection.source_sha256) invalid('the source bytes moved');
  if (candidate.project_id !== selection.project_id) invalid('the project moved');
  assertDigest(input.action_digest, 'action_digest');
  if (input.action_digest !== candidate.sha256) invalid('the approved bytes are not the bytes of the candidate');
  const binding: FrozenProjectCover = {
    format: 'narralens.project-cover-binding@1',
    project_id: selection.project_id,
    run_id: selection.run_id,
    principal_id: selection.principal_id,
    review_package_id: assertId(input.review_package_id, 'review_package_id'),
    package_version: Number.isSafeInteger(input.package_version) && input.package_version >= 1
      ? input.package_version : invalid('package_version'),
    decision_id: assertId(input.decision_id, 'decision_id'),
    confirmation_id: assertId(input.confirmation_id, 'confirmation_id'),
    action_digest: input.action_digest,
    selection,
    cover: {
      relative_path: candidate.relative_path,
      bytes: candidate.bytes,
      width: candidate.width,
      height: candidate.height,
      media_type: 'image/png',
      // The provenance of the COVER is the one the draft facts derive: the cover is
      // DERIVED from the source asset and its lineage names that asset. The source
      // asset's own source describes the asset the frame was taken from, and the
      // assembler proves a cover by its lineage — so the frozen fact carries the
      // derived provenance, exactly like the confirmed cover does.
      source: projectCoverDraftFacts(selection, candidate).source,
      license: candidate.license,
      rights_ref: candidate.rights_ref,
    },
  };
  return binding;
}
