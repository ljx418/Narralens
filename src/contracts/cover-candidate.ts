/**
 * THE COVER CANDIDATE DESCRIPTOR (NL-010 封面候选读侧, F6).
 *
 * This is the **one** public shape the cover candidate read side adds. It is the answer
 * of the `workbench.v1` / `cover.candidate.read` operation, and it is the only thing a
 * workbench learns about the cover candidates of a run.
 *
 * Three rules shape it, and they are the rules of the read contract
 * (`PROJECT_COVER_CANDIDATE_READ_CONTRACT.md` §6.2, frozen in §16.1):
 *
 * - **The set is named by the package, not by the caller.** The descriptor carries the
 *   candidate set's own id and digest because the PACKAGE named them in its preview
 *   part; the caller never names a set, so a caller cannot choose a set.
 * - **Every candidate carries the digest of its own bytes and the reference the bytes
 *   are fetched under.** The client compares the `ETag` of the fetched bytes with the
 *   `sha256` here before it shows anything: the two are the same fact read twice.
 * - **No path, no licence, no source, no rights.** The rights of a candidate are
 *   frozen on the chosen one (`project-cover-freeze.ts`); the listing repeats them
 *   nowhere and never hands the decision about them to the UI.
 *
 * The shape is **exact**: an unknown field is refused, not stripped. A descriptor that
 * carries an extra fact is a descriptor this contract does not describe.
 */

/** The format tag of the cover candidate descriptor. */
export const COVER_CANDIDATE_DESCRIPTOR_FORMAT = 'narralens.cover-candidate-descriptor@1';

/**
 * The namespace of the cover candidate reference.
 *
 * It is the FOURTH reference namespace of the existing review-media alias, beside
 * `dl_` (a delivery), `att_` (a published attachment) and `review_obj_` (a prepared
 * preview object). The namespaces do not overlap, and a reference is an identifier in
 * its own namespace, never a credential and never a path.
 */
export const COVER_CANDIDATE_REF_PREFIX = 'cover_ref_';

/** The cover candidate set id: the digest of the set's own facts. */
const SET_ID = /^[a-f0-9]{32}$/;
/** The identity of one candidate: derived from the project, the source, the frame and the bytes. */
const COVER_ID = /^cover-[a-f0-9]{32}$/;
/** A digest of bytes. */
const SHA256 = /^[a-f0-9]{64}$/;
/** A reference of the cover candidate namespace. */
export const COVER_CANDIDATE_REF = /^cover_ref_[a-f0-9]{32}$/;

/** One candidate of the set, as the listing answers it. */
export interface CoverCandidateDescriptorV1Entry {
  /** The identity of the candidate, derived from its own facts. */
  readonly cover_id: string;
  /** The frame of the source this candidate was taken from. */
  readonly frame_index: number;
  /** The type of the bytes. A cover candidate is always a PNG. */
  readonly media_type: 'image/png';
  /** The length of the bytes. */
  readonly bytes: number;
  /** The width of the image, in pixels. */
  readonly width: number;
  /** The height of the image, in pixels. */
  readonly height: number;
  /** The digest of the bytes. The fetched bytes have to match it. */
  readonly sha256: string;
  /** The reference the bytes are fetched under on the existing review-media alias. */
  readonly ref: string;
}

/**
 * The answer of the cover candidate listing.
 *
 * It names the run, the cover package that is being reviewed, the candidate set that
 * package named, and the candidates of that set.
 */
export interface CoverCandidateDescriptorV1 {
  readonly format: typeof COVER_CANDIDATE_DESCRIPTOR_FORMAT;
  /** The project the candidates belong to. It comes from the delegate, never from the input. */
  readonly project_id: string;
  /** The run whose cover package is being reviewed. */
  readonly run_id: string;
  /** The cover package the candidates belong to. */
  readonly package_id: string;
  /** The immutable version of that package. */
  readonly package_version: number;
  /** The digest of that package's immutable body. */
  readonly package_digest: string;
  /** The candidate set the package named. */
  readonly candidate_set_id: string;
  /** The digest of the candidate set's immutable facts. */
  readonly candidate_set_digest: string;
  /** The candidates of the set. */
  readonly covers: readonly CoverCandidateDescriptorV1Entry[];
}

/** The public receipt of the explicit, gate-neutral snapshot supplement action. */
export interface CoverSupplementReceiptV1 {
  readonly format: 'narralens.cover-supplement-receipt@1';
  readonly status: 'committed';
  readonly project_id: string;
  readonly run_id: string;
  readonly transaction_id: string;
  readonly previous_revision: number;
  readonly project_revision: number;
  readonly snapshot_id: string;
  readonly source_digest: string;
  readonly outbox_event_id: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isIndex = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

const isPositiveIndex = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) > 0;

/** The refusal of a descriptor that is not the one this contract describes. */
export class CoverCandidateDescriptorError extends Error {
  constructor(readonly detail: string) {
    super(`The cover candidate descriptor is not usable (${detail}).`);
    this.name = 'CoverCandidateDescriptorError';
  }
}

/**
 * Validate one cover candidate descriptor.
 *
 * The key sets are **exact**: the descriptor's own keys and each entry's own keys. An
 * unknown field is refused, so a future field cannot ride along with an old reader.
 */
export function validateCoverCandidateDescriptor(value: unknown): CoverCandidateDescriptorV1 {
  if (!isRecord(value)) throw new CoverCandidateDescriptorError('shape');
  const keys = Object.keys(value).sort().join(',');
  if (keys !== 'candidate_set_digest,candidate_set_id,covers,format,package_digest,package_id,package_version,project_id,run_id') {
    throw new CoverCandidateDescriptorError('keys');
  }
  if (value['format'] !== COVER_CANDIDATE_DESCRIPTOR_FORMAT) throw new CoverCandidateDescriptorError('format');
  for (const key of ['project_id', 'run_id', 'package_id'] as const) {
    if (typeof value[key] !== 'string' || value[key].length === 0) throw new CoverCandidateDescriptorError(key);
  }
  if (!isPositiveIndex(value['package_version'])) throw new CoverCandidateDescriptorError('package_version');
  for (const key of ['package_digest', 'candidate_set_digest'] as const) {
    if (typeof value[key] !== 'string' || !SHA256.test(value[key])) throw new CoverCandidateDescriptorError(key);
  }
  if (typeof value['candidate_set_id'] !== 'string' || !SET_ID.test(value['candidate_set_id'])) {
    throw new CoverCandidateDescriptorError('candidate_set_id');
  }
  const covers = value['covers'];
  if (!Array.isArray(covers)) throw new CoverCandidateDescriptorError('covers');
  for (const entry of covers) {
    if (!isRecord(entry)) throw new CoverCandidateDescriptorError('cover');
    const entryKeys = Object.keys(entry).sort().join(',');
    if (entryKeys !== 'bytes,cover_id,frame_index,height,media_type,ref,sha256,width') {
      throw new CoverCandidateDescriptorError('cover keys');
    }
    if (typeof entry['cover_id'] !== 'string' || !COVER_ID.test(entry['cover_id'])) {
      throw new CoverCandidateDescriptorError('cover_id');
    }
    if (!isIndex(entry['frame_index'])) throw new CoverCandidateDescriptorError('frame_index');
    if (entry['media_type'] !== 'image/png') throw new CoverCandidateDescriptorError('media_type');
    if (!isPositiveIndex(entry['bytes'])) throw new CoverCandidateDescriptorError('bytes');
    if (!isPositiveIndex(entry['width'])) throw new CoverCandidateDescriptorError('width');
    if (!isPositiveIndex(entry['height'])) throw new CoverCandidateDescriptorError('height');
    if (typeof entry['sha256'] !== 'string' || !SHA256.test(entry['sha256'])) {
      throw new CoverCandidateDescriptorError('sha256');
    }
    if (typeof entry['ref'] !== 'string' || !COVER_CANDIDATE_REF.test(entry['ref'])) {
      throw new CoverCandidateDescriptorError('ref');
    }
  }
  return value as unknown as CoverCandidateDescriptorV1;
}

/** Refuse a receipt whose exact immutable publication identity is not provable. */
export function validateCoverSupplementReceipt(value: unknown): CoverSupplementReceiptV1 {
  if (!isRecord(value)) throw new CoverCandidateDescriptorError('supplement receipt shape');
  if (Object.keys(value).sort().join(',') !== 'format,outbox_event_id,previous_revision,project_id,project_revision,run_id,snapshot_id,source_digest,status,transaction_id') {
    throw new CoverCandidateDescriptorError('supplement receipt keys');
  }
  if (value['format'] !== 'narralens.cover-supplement-receipt@1' || value['status'] !== 'committed') {
    throw new CoverCandidateDescriptorError('supplement receipt format');
  }
  for (const key of ['project_id', 'run_id', 'transaction_id'] as const) {
    if (typeof value[key] !== 'string' || value[key].length === 0) throw new CoverCandidateDescriptorError(`supplement ${key}`);
  }
  if (!isPositiveIndex(value['previous_revision']) || value['project_revision'] !== (value['previous_revision'] as number) + 1
    || !isPositiveIndex(value['outbox_event_id'])) throw new CoverCandidateDescriptorError('supplement revision');
  for (const key of ['snapshot_id', 'source_digest'] as const) {
    if (typeof value[key] !== 'string' || !SHA256.test(value[key])) throw new CoverCandidateDescriptorError(`supplement ${key}`);
  }
  return value as unknown as CoverSupplementReceiptV1;
}
