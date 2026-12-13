import type { CoverBinding } from '../../contracts/agent-driven-types.js';
import { canonicalDigest } from '../creative/digest.js';
import { ProductError } from '../creative/trusted-context.js';
import type {
  ArtifactVersionRecord,
  ContentDecisionRecord,
  CoverCandidateSetDocument,
  ProductRepository,
  ProductTransaction,
  ReviewRequestRecord,
  TrustedConfirmationRecord,
} from '../creative/product-repository.js';
import {
  bindProjectCoverSelection,
  projectCoverRefusalCode,
  readProjectCoverCandidates,
  type ProjectCoverCandidate,
  type ProjectCoverConfirmation,
} from './project-cover-candidate.js';
import {
  freezeProjectCover,
  frozenProjectCoverDigest,
  frozenProjectCoverDocument,
  type FrozenProjectCover,
} from './project-cover-freeze.js';

/**
 * THE COVER ADOPTION (NL-010 正式封面采用合同 ¶2).
 *
 * The contract asks the Host to turn ONE accepted, trusted cover decision into ONE
 * frozen fact, and to freeze it inside the authoritative task reservation:
 *
 * - the decision and the trusted confirmation are READ, never synthesized: a run
 *   without an accepted cover decision has no adoption, and a run whose decision was
 *   taken by somebody else has none for this principal either;
 * - the candidate set is resolved HOST-ONLY, from the private candidate root, by the
 *   identity the review package named — the client never names a path;
 * - the approved bytes are the bytes the confirmation approved: a decision that
 *   approved other bytes is refused instead of frozen;
 * - the frozen fact carries the decision, the confirmation, the selection and the
 *   candidate's own facts, and its digest binds all of them.
 *
 * The candidate set is named by the review package's preview part. Its reference is
 * the candidate set's own identity, and its digest is the digest of the set's facts:
 * a set that moved after the review is refused, not adopted.
 */

/** The durable records one adoption reads. */
export interface CoverAdoptionFacts {
  /** The review request of the cover package. */
  readonly review: ReviewRequestRecord;
  /** The immutable body of that review package. */
  readonly package_artifact: ArtifactVersionRecord;
  /** The trusted decision that accepted it. */
  readonly decision: ContentDecisionRecord;
  /** The trusted confirmation the decision registered. */
  readonly confirmation: TrustedConfirmationRecord;
  /** The candidate set the package's preview part named. */
  readonly candidate_set_id: string;
  /** The digest of that candidate set's facts. */
  readonly candidate_set_digest: string;
}

const notFound = (message: string) => new ProductError('NOT_FOUND', message);
const stale = (message: string) => new ProductError('REVIEW_STALE', message);
const invalid = (message: string) => new ProductError('INVALID_REQUEST', message);
const blocked = (message: string) => new ProductError('RUN_GATE_BLOCKED', message);

/**
 * The document of one candidate set: the facts the set digest is computed over.
 *
 * It is the shape an immutable `artifact_version` row of kind `cover` carries, so the
 * digest of that row and the digest of the set are the same digest.
 */
export function projectCoverCandidateSetDocument(candidates: readonly ProjectCoverCandidate[]): CoverCandidateSetDocument {
  if (!Array.isArray(candidates) || candidates.length === 0) {
    throw invalid('The cover candidate set is not usable.');
  }
  const first = candidates[0]!;
  return {
    format: 'narralens.cover-candidates@1',
    project_id: first.project_id,
    asset_id: first.source_asset_id,
    source_sha256: first.source_sha256,
    set_id: first.candidate_set_id,
    covers: [...candidates]
      .sort((left, right) => left.frame_index - right.frame_index)
      .map((candidate) => ({
        cover_id: candidate.cover_id,
        frame_index: candidate.frame_index,
        media_type: candidate.media_type,
        relative_path: candidate.relative_path,
        sha256: candidate.sha256,
        bytes: candidate.bytes,
        width: candidate.width,
        height: candidate.height,
        source: candidate.source,
        license: candidate.license,
        rights_ref: candidate.rights_ref,
      })),
  };
}

/**
 * The digest of one candidate set's facts.
 *
 * It binds the set identity, every candidate identity, the frame positions and the
 * bytes. It does not bind the moment the set was compiled: the same set compiled
 * twice is the same set.
 */
export function projectCoverCandidateSetDigest(candidates: readonly ProjectCoverCandidate[]): string {
  return canonicalDigest(projectCoverCandidateSetDocument(candidates));
}

/**
 * Read the durable records of one cover adoption.
 *
 * Nothing here is taken from the caller: the package, the decision, the confirmation
 * and the candidate set are the Host's own records.
 */
export function readCoverAdoptionFacts(
  tx: ProductTransaction,
  input: { readonly project_id: string; readonly run_id: string; readonly package_id: string },
): CoverAdoptionFacts {
  const projectId = input.project_id;
  const runId = input.run_id;
  const packageId = input.package_id;
  if (typeof projectId !== 'string' || typeof runId !== 'string' || typeof packageId !== 'string') {
    throw invalid('The cover adoption request is not usable.');
  }
  const review = tx.get('review_request', {
    project_id: projectId,
    run_id: runId,
    review_id: packageId,
  });
  if (review === null) throw notFound('No such cover review package.');
  if (review.gate !== 'cover') throw notFound('The review package is not a cover package.');
  if (review.state !== 'accepted') {
    throw blocked('The cover review package was not accepted.');
  }
  const packageArtifact = tx.get('artifact_version', {
    project_id: projectId,
    artifact_id: review.artifact_id,
    version: review.artifact_version,
  });
  if (packageArtifact === null || packageArtifact.kind !== 'cover') {
    throw notFound('The cover review package body is missing.');
  }
  const body = packageArtifact.content_json as { readonly parts?: unknown };
  const parts = Array.isArray(body.parts) ? body.parts : [];
  const preview = parts.find(
    (part): part is { readonly kind: string; readonly artifact_ref: { readonly id: string; readonly version: number; readonly sha256: string } } =>
      !!part && typeof part === 'object' && (part as { readonly kind?: unknown }).kind === 'preview',
  );
  if (preview === undefined) throw notFound('The cover review package has no preview part.');
  const reference = preview.artifact_ref;
  if (!reference || typeof reference.id !== 'string' || !Number.isSafeInteger(reference.version)
    || typeof reference.sha256 !== 'string') {
    throw invalid('The cover review package names no usable candidate set.');
  }
  const decisions = tx.list('content_decision', { project_id: projectId, run_id: runId })
    .filter((entry) => entry.review_id === packageId);
  if (decisions.length !== 1) throw notFound('The cover review package has no trusted decision.');
  const decision = decisions[0]!;
  if (decision.choice !== 'accepted') throw blocked('The cover review package was not accepted.');
  if (decision.channel !== 'trusted_ui') {
    throw stale('The cover decision was not taken on the trusted surface.');
  }
  const confirmations = tx
    .list('trusted_confirmation', { project_id: projectId, run_id: runId })
    .filter((entry) => entry.review_id === packageId && entry.purpose === 'review');
  if (confirmations.length !== 1) throw notFound('The cover decision registered no trusted confirmation.');
  const confirmation = confirmations[0]!;
  if (confirmation.channel !== 'trusted_ui') {
    throw stale('The cover confirmation was not taken on the trusted surface.');
  }
  if (confirmation.authenticated_actor !== decision.actor_id) {
    throw stale('The cover confirmation and the cover decision name different actors.');
  }
  return {
    review,
    package_artifact: packageArtifact,
    decision,
    confirmation,
    candidate_set_id: reference.id,
    candidate_set_digest: reference.sha256,
  };
}

/**
 * The cover gate of a run, when the run accepted one.
 *
 * The gate is the run's own record of the cover review it accepted. A run without an
 * accepted cover gate has no cover: the answer is null and the old chain delivers.
 *
 * The gate also names the DECISION that accepted the package it points at. That is
 * the second identity of an adoption: the package a gate points at and the decision
 * the gate recorded have to be the same adoption, and the decision is proved by
 * reading it back, not by trusting the pointer.
 */
export function acceptedCoverGate(tx: ProductTransaction, input: { readonly project_id: string; readonly run_id: string }): { readonly package_id: string; readonly decision_id: string | null } | null {
  const run = tx.get('run', { project_id: input.project_id, run_id: input.run_id });
  if (run === null) return null;
  const gate = run.checkpoint_json.gates.find((entry) => entry.kind === 'cover');
  if (gate === undefined || gate.state !== 'accepted') return null;
  if (typeof gate.review_package_id !== 'string' || gate.review_package_id.length === 0) return null;
  return {
    package_id: gate.review_package_id,
    decision_id: typeof gate.decision_id === 'string' && gate.decision_id.length > 0 ? gate.decision_id : null,
  };
}

/**
 * Derive the frozen cover of a run, if the run accepted one.
 *
 * This is the producer side of the frozen fact, and it is HOST-ONLY:
 *
 * - the run's own cover gate names the review package that was accepted;
 * - the candidate set is read back from the private candidate root and re-hashed, so
 *   the candidates are the bytes that are on disk now;
 * - the facts are read AGAIN inside the transaction that freezes them, so the frozen
 *   fact is derived from the records as they are at the moment of the freeze;
 * - a run without an accepted cover has no frozen cover: null, and the old chain.
 *
 * Nothing here is taken from a caller but the principal that asks for the packaging.
 */
export async function freezeAdoptedProjectCover(input: {
  readonly repository: ProductRepository;
  readonly project_id: string;
  readonly run_id: string;
  readonly principal_id: string;
  readonly private_candidate_root: string;
  /**
   * Every root the candidates may live in: the read root and the write root.
   *
   * A candidate that was produced into the WRITE root is read back from there, so a
   * Host that produces and freezes stays on the same set of candidates.
   */
  readonly private_candidate_roots?: readonly string[] | undefined;
}): Promise<FrozenProjectCover | null> {
  if (!input || typeof input !== 'object') throw invalid('The cover packaging request is not usable.');
  const projectId = input.project_id;
  const runId = input.run_id;
  if (typeof projectId !== 'string' || typeof runId !== 'string' || typeof input.principal_id !== 'string') {
    throw invalid('The cover packaging request is not usable.');
  }
  const packageId = await input.repository.transaction((tx) =>
    acceptedCoverGate(tx, { project_id: projectId, run_id: runId })?.package_id ?? null);
  if (packageId === null) return null;
  const facts = await input.repository.transaction((tx) =>
    readCoverAdoptionFacts(tx, { project_id: projectId, run_id: runId, package_id: packageId }));
  let candidates: ProjectCoverCandidate[];
  try {
    candidates = await readProjectCoverCandidates({
      private_candidate_root: input.private_candidate_root,
      private_candidate_roots: input.private_candidate_roots,
      project_id: projectId,
      candidate_set_id: facts.candidate_set_id,
    });
  } catch (error) {
    // The cover vocabulary is not part of the public contract, so the refusal is
    // answered with the codes the contract already allows.
    throw stale(`The cover candidates the review named are not the ones that were reviewed (${projectCoverRefusalCode(error)}).`);
  }
  // The facts are read again, so the frozen fact is derived from the records as they
  // are at the moment of the freeze and not from the ones that were read before.
  return input.repository.transaction((tx) =>
    deriveProjectCoverBinding(
      readCoverAdoptionFacts(tx, { project_id: projectId, run_id: runId, package_id: packageId }),
      { candidates, principal_id: input.principal_id },
    ));
}

/**
 * The public shape of a frozen cover: a reference and a digest, never a second
 * vocabulary for the cover.
 */
export function projectCoverBinding(frozen: FrozenProjectCover): CoverBinding {
  return {
    format: 'narralens.project-cover-binding@1',
    document: frozenProjectCoverDocument(frozen),
    digest: frozenProjectCoverDigest(frozen),
  };
}

/**
 * Derive the frozen binding of one accepted cover choice.
 *
 * The candidates are the ones the Host read back from the private candidate root:
 * their bytes were re-hashed and their identities re-derived before they got here.
 */
export function deriveProjectCoverBinding(
  facts: CoverAdoptionFacts,
  input: {
    readonly candidates: readonly ProjectCoverCandidate[];
    readonly principal_id: string;
  },
): FrozenProjectCover {
  const candidates = input.candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) {
    throw invalid('The cover candidate set is not usable.');
  }
  const setId = facts.candidate_set_id;
  if (candidates.some((candidate) => candidate.candidate_set_id !== setId)) {
    throw invalid('The cover candidate set moved.');
  }
  if (projectCoverCandidateSetDigest(candidates) !== facts.candidate_set_digest) {
    throw stale('The cover candidate set differs from the one the review package named.');
  }
  if (facts.decision.actor_id !== input.principal_id) {
    throw stale('The cover decision was taken by another principal.');
  }
  // The approved bytes are the bytes of ONE candidate of the reviewed set. A
  // confirmation that approved other bytes names no candidate and freezes nothing.
  const approved = candidates.filter((candidate) => candidate.sha256 === facts.confirmation.action_digest);
  if (approved.length !== 1) {
    throw stale('The approved bytes are not the bytes of one candidate of this set.');
  }
  const candidate = approved[0]!;
  const confirmation: ProjectCoverConfirmation = {
    format: 'narralens.project-cover-confirmation@1',
    project_id: facts.review.project_id,
    run_id: facts.review.run_id,
    principal_id: facts.decision.actor_id,
    answer_ref: facts.decision.decision_id,
    confirmed_at: facts.decision.created_at,
  };
  const selection = bindProjectCoverSelection({
    candidates,
    project_id: facts.review.project_id,
    candidate_set_id: setId,
    cover_id: candidate.cover_id,
    sha256: candidate.sha256,
    confirmation,
    scope: { run_id: facts.review.run_id, principal_id: facts.decision.actor_id },
  });
  return freezeProjectCover({
    selection,
    candidate,
    review_package_id: facts.review.review_id,
    package_version: facts.review.artifact_version,
    decision_id: facts.decision.decision_id,
    confirmation_id: facts.confirmation.confirmation_id,
    action_digest: facts.confirmation.action_digest,
  });
}
