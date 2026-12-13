import { lstat } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import type { ReviewDecisionInput } from '../../contracts/agent-driven-types.js';
import { ProductError, type ProductErrorCode, type TrustedCallerContext } from '../creative/trusted-context.js';
import type {
  ProductRepository,
  ProductTransaction,
  RunRecord,
} from '../creative/product-repository.js';
import type { ReviewDecisionGuard } from '../creative/fixed-workflow-service.js';
import type { CreativeProjectAuthority } from '../agent-driven/creative-project-authority.js';
import type { RevisionStore } from '../projects/revision-store.js';
import {
  readProjectCoverCandidates,
  projectCoverRefusalCode,
  type ProjectCoverCandidate,
} from './project-cover-candidate.js';
import { projectCoverCandidateSetDigest } from './project-cover-adoption.js';
import {
  coverPackagePromise,
  coverPackagePromiseDigest,
  readCoverAdoptionBaseline,
} from './project-cover-adoption-authority.js';

/**
 * THE COVER DECISION GUARD (NL-010 封面候选写侧 · 子票 B).
 *
 * 这一层是 **Host 私有**的：它不开公网路由，也不改任何公共合同。它只做一件事——
 * **在写下封面决定之前，把「这份决定说的是哪一张图」证明清楚**。
 *
 * 封面决定与普通审阅决定不同：普通决定只对「这个包」表态，封面决定还要对**包里的
 * 哪一张候选图**表态。`plan_sha256` 就是那张图的 PNG 摘要，而它会一路绑到后面
 * 采用路径的 `trusted_confirmation.action_digest` 上（见
 * `project-cover-adoption.ts` 的 `deriveProjectCoverBinding`：确认过的字节必须正好是
 * 这个候选集里**某一张**候选图的字节）。若不先把它钉死，一条「接受」可以随便带一个
 * 摘要落库，等到采用时才被发现对不上任何一张图——那时候决定已经写下去了。
 *
 * 因此这一层用**两段式**（与 `project-cover-reservation.ts` 同一个形状）：
 *
 * - **写锁外**准备证据（`prepareCoverDecisionEvidence`）：读出这个封面包、它按引用
 *   命名的候选集，以及**私有候选根里的磁盘清单**（这里才有文件 IO）。磁盘读不出来
 *   **不是**这里的拒绝：证据是不完整的，**拒绝由事务来下**。
 * - **写锁内**核验（`verifyCoverDecision`）：在写决定的那个已有事务里，把当前
 *   Run/gate、scope、包版本/摘要、候选集与那张唯一 PNG 的摘要、以及会话与主体，
 *   **一条一条重新读一遍**。这一段**没有文件 IO、没有 await**，不持锁等盘。
 *
 * **失败方向是关的**：没有注册守卫时，封面决定**落不下去**（`fixed-workflow-service.ts`
 * 的 `decideReview` 里 `kind === 'cover'` 且守卫缺席 ⇒ `APPROVAL_REQUIRED`，零写入）。
 * 一个「可选的守卫」不能变成「没有守卫也照样写」。
 *
 * **三种拒绝是三件事，码不同**：
 *
 * - **包漂移**（`REVIEW_STALE`，409）：review 记录里的包摘要、包正文、候选集摘要与
 *   磁盘上算出来的集摘要对不上；
 * - **磁盘清单损坏**（`INVALID_REQUEST`，400）：清单在，但它是坏的（JSON 坏了、
 *   摘要对不上、PNG 字节被换过）；
 * - **真的没有**（`NOT_FOUND`，404）：review 行、包正文或候选集目录根本不存在——
 *   这是既有的「未找到」语义，不改。
 */

/** The refusal one preparation produced. The transaction raises it, not the preparation. */
export interface CoverDecisionRefusal {
  readonly code: ProductErrorCode;
  readonly message: string;
}

/**
 * The evidence of one cover decision, prepared OUTSIDE the write lock.
 *
 * Every field is a fact that was READ, never a claim: the package, the candidate set
 * that package named, the candidates with their bytes re-hashed, and the session the
 * evidence was prepared for.
 */
export interface CoverDecisionEvidence {
  readonly project_id: string;
  readonly run_id: string;
  readonly package_id: string;
  readonly package_version: number;
  readonly package_digest: string;
  /** The candidate set the package named, or null when the package names none. */
  readonly candidate_set_id: string | null;
  /** The digest that package binds for that set, or null. */
  readonly candidate_set_digest: string | null;
  /**
   * The candidates, read back from the private candidate root with their bytes
   * re-hashed. Null when they could not be read.
   */
  readonly candidates: readonly ProjectCoverCandidate[] | null;
  /** The refusal the preparation produced, if any. */
  readonly refusal: CoverDecisionRefusal | null;
  /** The session the evidence was prepared for. */
  readonly session_ref: string;
  /** The principal the evidence was prepared for. */
  readonly principal_id: string;
}

const stale = (message: string) => new ProductError('REVIEW_STALE', message);
const notFound = (message: string) => new ProductError('NOT_FOUND', message);
const invalid = (message: string) => new ProductError('INVALID_REQUEST', message);

/**
 * The candidate set the package's IMMUTABLE body names.
 *
 * The preview part of a cover package names the candidate set BY REFERENCE: the id is
 * the set's identity and the digest is the digest of the set's facts. The reference is
 * read from the immutable body, never from a caller — so a caller cannot choose a set.
 */
function candidateSetReference(body: { readonly content_json: unknown }): { readonly id: string; readonly version: number; readonly sha256: string } | null {
  const parts = Array.isArray((body.content_json as { readonly parts?: unknown }).parts)
    ? (body.content_json as { readonly parts: unknown[] }).parts
    : [];
  const preview = parts.find(
    (part): part is { readonly artifact_ref: { readonly id: string; readonly version: number; readonly sha256: string } } =>
      !!part && typeof part === 'object' && (part as { readonly kind?: unknown }).kind === 'preview',
  );
  const reference = preview?.artifact_ref;
  if (!reference || typeof reference !== 'object'
    || typeof reference.id !== 'string' || reference.id.length === 0
    || !Number.isSafeInteger(reference.version)
    || typeof reference.sha256 !== 'string' || reference.sha256.length === 0) {
    return null;
  }
  return { id: reference.id, version: reference.version, sha256: reference.sha256 };
}

/**
 * Prepare the evidence of one cover decision, OUTSIDE the write lock.
 *
 * The disk read happens here, so the write lock is never held across a file read. A
 * candidate set that cannot be read is not a refusal here: the evidence stays
 * incomplete and the transaction decides what an unusable evidence means.
 *
 * `null` means **the guard does not apply**: the package is not a cover package of
 * this run. The caller (the decision path) decides that, inside the transaction, by
 * reading the package body again.
 */
export async function prepareCoverDecisionEvidence(input: {
  readonly repository: ProductRepository;
  readonly private_candidate_root: string;
  readonly project_id: string;
  readonly run_id: string;
  readonly package_id: string;
  readonly session_ref: string;
  readonly principal_id: string;
}): Promise<CoverDecisionEvidence | null> {
  const projectId = input.project_id;
  const runId = input.run_id;
  const packageId = input.package_id;
  const facts = await input.repository.transaction((tx) => {
    const review = tx.get('review_request', {
      project_id: projectId,
      run_id: runId,
      review_id: packageId,
    });
    if (review === null) return null;
    if (review.gate !== 'cover') return null;
    const body = tx.get('artifact_version', {
      project_id: projectId,
      artifact_id: review.artifact_id,
      version: review.artifact_version,
    });
    if (body === null || body.kind !== 'cover') return null;
    return { review, body };
  });
  if (facts === null) return null;

  const set = candidateSetReference(facts.body);
  const base: CoverDecisionEvidence = {
    project_id: projectId,
    run_id: runId,
    package_id: packageId,
    package_version: facts.review.artifact_version,
    package_digest: facts.review.package_digest,
    candidate_set_id: set?.id ?? null,
    candidate_set_digest: set?.sha256 ?? null,
    candidates: null,
    refusal: set === null
      ? { code: 'NOT_FOUND', message: 'The cover review package names no usable candidate set.' }
      : null,
    session_ref: input.session_ref,
    principal_id: input.principal_id,
  };
  if (set === null) return base;

  // The candidate set's own directory: a set that is REALLY not there is the existing
  // "not found" semantics, while a set that is there and broken is a damaged
  // inventory. The two are told apart here, before the reader folds them together.
  const directory = join(resolve(input.private_candidate_root), projectId, set.id);
  const present = await lstat(directory).catch(() => null);
  if (present === null || !present.isDirectory() || present.isSymbolicLink()) {
    return { ...base, refusal: { code: 'NOT_FOUND', message: 'The cover candidate set is not there.' } };
  }

  try {
    const candidates = await readProjectCoverCandidates({
      private_candidate_root: input.private_candidate_root,
      project_id: projectId,
      candidate_set_id: set.id,
    });
    return { ...base, candidates };
  } catch (error) {
    // The cover vocabulary is not part of the public contract, so the refusal is
    // answered with the codes the contract already allows. A cancelled read is
    // "unavailable"; a damaged inventory is "invalid".
    const code = projectCoverRefusalCode(error);
    return {
      ...base,
      refusal: {
        code,
        message: code === 'CAPABILITY_UNAVAILABLE'
          ? 'The cover candidate set could not be read right now.'
          : 'The cover candidate set on disk is damaged.',
      },
    };
  }
}

/**
 * Verify one cover decision INSIDE the write transaction.
 *
 * The order is the order of the facts, and every refusal happens **before a single
 * row is written**:
 *
 * 1. the evidence applies to THIS decision — a package that is not the one the
 *    evidence was prepared for, or an evidence that does not exist at all, is refused;
 * 2. the session and the principal — the evidence was prepared for this session and
 *    this subject;
 * 3. the run's own COVER GATE — it has to name this package, and it has to be pending;
 * 4. the scope — the package's run scope is the run's own scope;
 * 5. the IMMUTABLE body of the package — the exact id, version and digest the review
 *    recorded, proved by the project's own authority (a drift is `REVIEW_STALE`);
 * 6. and then, **only for an accept**: the candidate set the body names, the bytes on
 *    disk against the digest the body binds, and the ONE PNG the decision names.
 *
 * A rejection needs none of the last three: refusing a broken cover must always stay
 * possible.
 */
export function verifyCoverDecision(input: {
  readonly authority: CreativeProjectAuthority;
  readonly tx: ProductTransaction;
  readonly request: ReviewDecisionInput;
  readonly caller: TrustedCallerContext;
  readonly run: RunRecord;
  readonly evidence: CoverDecisionEvidence | null;
  /**
   * The adoption authority, when the accept side has to RECOMPUTE the promise.
   *
   * The draft's §2 requires that the package be bound to the adoption **on both
   * sides**: the publisher computes the promise, and the accepting side recomputes it
   * from the adoption that is current now. A cover that is accepted against an
   * adoption that moved is refused here, before the decision is written.
   *
   * It is OPTIONAL: a guard without it is the guard it always was (the existing
   * decision-guard cases keep their shape), and a guard with it refuses an accept
   * whose package does not promise the current adoption.
   */
  readonly adopted_authority?: { readonly revisions: RevisionStore };
}): void {
  const request = input.request;
  const projectId = request.project_id;
  const runId = request.run_id;
  const packageId = request.package_id;
  const evidence = input.evidence;
  // 1. THE EVIDENCE APPLIES TO THIS DECISION.
  if (evidence === null) {
    throw stale('The cover package was not verified before the decision.');
  }
  if (evidence.project_id !== projectId || evidence.run_id !== runId
    || evidence.package_id !== packageId || evidence.package_version !== request.package_version) {
    throw stale('The cover package moved before the decision.');
  }
  // 2. THE SESSION AND THE PRINCIPAL.
  if (evidence.session_ref !== input.caller.session_ref
    || evidence.principal_id !== input.caller.principal_id) {
    throw stale('The cover candidates were read in another session.');
  }
  // 3. THE RUN'S OWN COVER GATE.
  const gate = input.run.checkpoint_json.gates.find(
    (entry) => entry.kind === 'cover' && entry.review_package_id === packageId,
  );
  if (gate === undefined) {
    throw stale('This package is not the cover of this run.');
  }
  if (gate.state !== 'pending') {
    throw new ProductError('REVIEW_STALE', 'The cover gate was already decided.', {
      details: { state: gate.state },
    });
  }
  // 4. THE SCOPE.
  const review = input.tx.get('review_request', {
    project_id: projectId,
    run_id: runId,
    review_id: packageId,
  });
  if (review === null) throw notFound('No such review package');
  if (review.run_scope_digest !== input.run.run_scope_digest) {
    throw stale('The review package belongs to another scope');
  }
  // 5. THE IMMUTABLE BODY of the package, proved by the project's own authority.
  const body = input.authority.ref(input.tx, projectId, {
    id: review.artifact_id,
    version: review.artifact_version,
    sha256: review.package_digest,
  });
  if (body.namespace !== 'artifact' || body.record.kind !== 'cover') {
    throw notFound('The cover review package body is missing.');
  }
  if (review.package_digest !== evidence.package_digest) {
    throw stale('The cover review package moved before the decision.');
  }
  // 6. THE ACCEPT PATH: the set, the bytes on disk and the ONE named PNG.
  const accepting = request.choice === 'accept' || request.choice === 'accept_and_adopt';
  if (!accepting) return;
  if (evidence.refusal !== null) {
    throw new ProductError(evidence.refusal.code, evidence.refusal.message);
  }
  const set = candidateSetReference(body.record);
  if (set === null) {
    throw notFound('The cover review package names no usable candidate set.');
  }
  if (set.id !== evidence.candidate_set_id || set.sha256 !== evidence.candidate_set_digest) {
    throw stale('The cover candidate set differs from the one the review package named.');
  }
  const candidates = evidence.candidates;
  if (candidates === null) {
    throw stale('The cover candidate set cannot be verified.');
  }
  // The bytes on disk are the ones the immutable body binds.
  if (projectCoverCandidateSetDigest(candidates) !== set.sha256) {
    throw stale('The cover candidate set differs from the one the review package named.');
  }
  // The decision names ONE candidate of that set: the PNG whose digest the grant will
  // bind. A digest of no candidate, or of more than one, names no cover.
  const digest = request.plan_sha256;
  if (typeof digest !== 'string' || digest.length === 0) {
    throw stale('A cover decision has to name the cover it accepts.');
  }
  const named = candidates.filter((candidate) => candidate.sha256 === digest);
  if (named.length !== 1) {
    throw stale('The cover decision does not name one candidate of this set.');
  }
  // 7. THE PROMISE, RECOMPUTED FROM THE ADOPTION THAT IS CURRENT NOW. The package
  //    has to promise the adoption it is accepted against, and the acceptance has to
  //    be about that adoption: a cover accepted against an adoption that moved is not
  //    this cover.
  if (input.adopted_authority !== undefined) {
    const baseline = readCoverAdoptionBaseline({
      revisions: input.adopted_authority.revisions,
      project_id: projectId,
    });
    const promise = coverPackagePromise({
      baseline,
      run_id: request.run_id,
      plan_version: request.plan_version,
      run_scope_digest: input.run.run_scope_digest,
      input_digest: request.input_digest,
      package_id: request.package_id,
      package_version: request.package_version,
      candidate_ref: { id: set.id, version: set.version, sha256: set.sha256 },
    });
    if (coverPackagePromiseDigest(promise) !== request.output_digest) {
      throw stale('The cover review package does not promise the adopted source it was reviewed against.');
    }
  }
}

/**
 * The narrow decision seam: the guard the decision path calls.
 *
 * The service knows nothing about what this guard checks. It prepares the evidence
 * outside the write lock and verifies it inside it, before a single row is written.
 */
export function createCoverDecisionGuard(input: {
  readonly authority: CreativeProjectAuthority;
  readonly repository: ProductRepository;
  readonly private_candidate_root: string;
  /**
   * The adoption authority, when the accept side has to recompute the promise.
   *
   * It is optional: a guard without it does not recompute the promise (that is the
   * guard the existing cases were written against), and a guard with it refuses an
   * accept whose package does not promise the adoption that is current now.
   */
  readonly adopted_authority?: { readonly revisions: RevisionStore };
}): ReviewDecisionGuard<CoverDecisionEvidence> {
  return {
    prepare: (request) => prepareCoverDecisionEvidence({
      repository: input.repository,
      private_candidate_root: input.private_candidate_root,
      project_id: request.request.project_id,
      run_id: request.request.run_id,
      package_id: request.request.package_id,
      session_ref: request.caller.session_ref,
      principal_id: request.caller.principal_id,
    }),
    verify: (request) => {
      verifyCoverDecision({
        authority: input.authority,
        tx: request.tx,
        request: request.request,
        caller: request.caller,
        run: request.run,
        evidence: request.evidence,
        ...(input.adopted_authority !== undefined
          ? { adopted_authority: input.adopted_authority }
          : {}),
      });
    },
  };
}
