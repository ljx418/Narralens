import type { CoverBinding, Ref, TaskPrepare } from '../../contracts/agent-driven-types.js';
import { ProductError } from '../creative/trusted-context.js';
import { canonicalJson } from '../creative/digest.js';
import type { ProductRepository, ProductTransaction } from '../creative/product-repository.js';
import type { CreativeProjectAuthority } from '../agent-driven/creative-project-authority.js';
import {
  readProjectCoverCandidates,
  type ProjectCoverCandidate,
} from './project-cover-candidate.js';
import {
  acceptedCoverGate,
  deriveProjectCoverBinding,
  projectCoverBinding,
  projectCoverCandidateSetDigest,
  readCoverAdoptionFacts,
  type CoverAdoptionFacts,
} from './project-cover-adoption.js';
import {
  verifyCoverAdoptionAuthority,
  type CoverAdoptionBaseline,
} from './project-cover-adoption-authority.js';

/**
 * THE COVER RESERVATION (NL-010 正式封面采用合同 ¶2, 报告 §5 的第 2 与第 3 项).
 *
 * 这一层是 **Host 私有**的：它不开公网路由，也不开工作台路由；公开的 `task.prepare`
 * 入口仍然拒绝任何调用方带来的 `cover_binding`。它只做两件事：
 *
 * - **写锁外**准备证据：读出这个 Run 的封面闸门当前指向哪个被接受的包，并把这个包
 *   命名的候选集从私有候选根读回来、重新哈希。媒体预读只是**证据准备**，不是权威：
 *   它在写锁外发生，绝不决定写什么。
 * - **写锁内**核验并派生：同一个 `BEGIN IMMEDIATE` 事务里，重新读当前 Run 的闸门、
 *   被接受的包、可信决定与已采纳草稿，用权威的不可变版本按**精确 id + version** 读出
 *   候选集自己的 `artifact_version` 行，核对 `kind` 与行摘要，再用不可变正文所绑的
 *   候选摘要核对磁盘上的字节，最后才把内部绑定与 Job/attempt/event/回执一起写下去。
 *
 * 幂等回执有自己的 `operation_kind`：它由**原始请求摘要**（没有内部绑定的那份请求）
 * 与 owner/scope 匹配，所以停发之后、候选集读不回来之后，同一个键仍然是**同一个**
 * 预留的回放——回放不需要当前候选，也不需要写开关。
 *
 * **专用封面新建要么带封面绑定、要么什么都不写**：停发（`may_issue=false`）或这个 Run
 * 没有被接受的封面闸门时，本层**拒绝**，零 Job、零幂等键、零 attempt。普通无封面交付走
 * 另一个操作（`reserve`），不受这条规则影响；已经冻结的封面任务仍然从它原来的回执与
 * 稳定读根读回。
 */

const stale = (message: string) => new ProductError('REVIEW_STALE', message);
const notFound = (message: string) => new ProductError('NOT_FOUND', message);

/**
 * The evidence of a cover, prepared OUTSIDE the write lock.
 *
 * Every field is a fact that was READ, never a claim: the package the run's own cover
 * gate named, the candidate set that package named, and the candidates themselves with
 * their bytes re-hashed on the way in.
 */
export interface CoverReservationEvidence {
  readonly project_id: string;
  readonly run_id: string;
  /**
   * The review package the run's cover gate named when the evidence was prepared, or
   * null when the run had no accepted cover at that moment.
   */
  readonly package_id: string | null;
  /**
   * The candidate set that package named, or null when there was no accepted cover.
   */
  readonly candidate_set_id: string | null;
  /**
   * The candidates, read back from the private candidate root with their bytes
   * re-hashed. Null when the Host may not derive new bindings, and null when the set
   * could not be read: the refusal that follows belongs to the transaction, where the
   * records are read again.
   */
  readonly candidates: readonly ProjectCoverCandidate[] | null;
  /**
   * Whether the Host may DERIVE a new binding. It stops the derivation only: the
   * reservation itself, and the replay of an earlier one, do not depend on it.
   */
  readonly may_issue: boolean;
}

/**
 * Prepare the evidence of a cover, OUTSIDE the write lock.
 *
 * The media pre-read happens here, so the write lock is never held across a disk read.
 * A candidate set that cannot be read is not a refusal here: the evidence is
 * preparation, and the transaction decides what an unusable evidence means.
 */
export async function prepareCoverReservationEvidence(input: {
  readonly repository: ProductRepository;
  readonly project_id: string;
  readonly run_id: string;
  readonly private_candidate_root: string;
  readonly may_issue: boolean;
}): Promise<CoverReservationEvidence> {
  const projectId = input.project_id;
  const runId = input.run_id;
  let packageId: string | null = null;
  let candidateSetId: string | null = null;
  let candidates: ProjectCoverCandidate[] | null = null;
  if (input.may_issue) {
    packageId = await input.repository.transaction((tx) =>
      acceptedCoverGate(tx, { project_id: projectId, run_id: runId })?.package_id ?? null);
    const acceptedPackage = packageId;
    if (acceptedPackage !== null) {
      try {
        const facts = await input.repository.transaction((tx) =>
          readCoverAdoptionFacts(tx, { project_id: projectId, run_id: runId, package_id: acceptedPackage }));
        const setId = facts.candidate_set_id;
        candidateSetId = setId;
        candidates = await readProjectCoverCandidates({
          private_candidate_root: input.private_candidate_root,
          project_id: projectId,
          candidate_set_id: setId,
        });
      } catch {
        // The set cannot be read (or the facts cannot be): the evidence stays
        // incomplete and the transaction refuses with the facts it reads there.
        candidates = null;
      }
    }
  }
  return {
    project_id: projectId,
    run_id: runId,
    package_id: packageId,
    candidate_set_id: candidateSetId,
    candidates,
    may_issue: input.may_issue,
  };
}

/**
 * The candidate set's own reference, as the package's IMMUTABLE body names it.
 *
 * The preview part of a cover package names the candidate set BY REFERENCE: the id is
 * the set's identity and the version is the set's own artifact version. The reference
 * is read from the immutable body, never from a caller.
 */
export function candidateSetRef(facts: { readonly package_artifact: { readonly content_json: unknown } }): Ref {
  const body = facts.package_artifact.content_json as { readonly parts?: unknown };
  const parts = Array.isArray(body.parts) ? body.parts : [];
  const preview = parts.find(
    (part): part is { readonly artifact_ref: { readonly id: string; readonly version: number; readonly sha256: string } } =>
      !!part && typeof part === 'object' && (part as { readonly kind?: unknown }).kind === 'preview',
  );
  const reference = preview?.artifact_ref;
  if (!reference || typeof reference !== 'object'
    || typeof reference.id !== 'string' || reference.id.length === 0
    || !Number.isSafeInteger(reference.version)
    || typeof reference.sha256 !== 'string') {
    throw notFound('The cover review package names no usable candidate set.');
  }
  return { id: reference.id, version: reference.version, sha256: reference.sha256 };
}

/**
 * Verify the cover INSIDE the write transaction and derive the internal binding.
 *
 * The order is the order of the facts:
 *
 * 1. the write switch — a dedicated cover reservation that cannot be given a cover
 *    writes nothing at all, so the switch is read before anything else;
 * 2. the CURRENT package pointer — the run's own cover gate, read now;
 * 3. the pointer did not move since the evidence was prepared;
 * 4. the accepted package, the trusted decision and the confirmation — read now, and
 *    their scope compared with the run's own scope, with the gate's own decision and
 *    with each other;
 * 5. the immutable body of the package — the exact id, version and digest the review
 *    recorded, proved by the project's own authority;
 * 6. the candidate set's OWN immutable artifact version — the exact id and version the
 *    preview part names, its `kind`, and the digest of its row;
 * 7. the candidate digest the immutable body binds, against the bytes on disk;
 * 8. the ADOPTED DRAFT — the commit, the snapshot and the source this task is prepared
 *    on, and the asset the cover was compiled from;
 * 9. the selected candidate — the one candidate of the set the confirmation approved.
 *
 * Every refusal happens before a single row is written, and the whole verification
 * runs inside the caller's write transaction, so a refusal leaves nothing behind: no
 * Job, no idempotency receipt and no execution attempt.
 */
export function verifyCoverReservation(input: {
  readonly authority: CreativeProjectAuthority;
  readonly tx: ProductTransaction;
  readonly request: TaskPrepare;
  readonly principal_id: string;
  readonly evidence: CoverReservationEvidence;
}): CoverBinding {
  const projectId = input.request.project_id;
  const runId = input.request.execution.run_id;
  const evidence = input.evidence;
  // 1. THE WRITE SWITCH: it stops the DERIVATION, and a dedicated cover reservation
  //    that cannot be given a cover is refused instead of delivered without one.
  if (!evidence.may_issue) {
    throw new ProductError('CAPABILITY_UNAVAILABLE', 'The Host may not issue a cover binding.');
  }
  // 2. THE CURRENT PACKAGE POINTER: the run's own cover gate, read NOW.
  const gate = acceptedCoverGate(input.tx, { project_id: projectId, run_id: runId });
  if (gate === null) {
    throw new ProductError('RUN_GATE_BLOCKED', 'The run accepted no cover.');
  }
  // 3. THE POINTER DID NOT MOVE between the evidence and this transaction.
  if (evidence.package_id !== gate.package_id) {
    throw stale('The run points at another cover package than the one the evidence was prepared from.');
  }
  if (evidence.candidates === null) {
    throw stale('The accepted cover package cannot be verified.');
  }
  // 4. THE FACTS, READ NOW: the package, the trusted decision, the confirmation.
  const facts = readCoverAdoptionFacts(input.tx, {
    project_id: projectId,
    run_id: runId,
    package_id: gate.package_id,
  });
  if (facts.candidate_set_id !== evidence.candidate_set_id) {
    throw stale('The cover candidate set moved.');
  }
  assertCoverScope(input.tx, input.request, gate, facts);
  // 5. THE IMMUTABLE BODY of the package: the exact id, version and digest the review
  //    recorded, proved by the project's own authority.
  const packageBody = input.authority.ref(input.tx, projectId, {
    id: facts.review.artifact_id,
    version: facts.review.artifact_version,
    sha256: facts.review.package_digest,
  });
  if (packageBody.namespace !== 'artifact' || packageBody.record.kind !== 'cover') {
    throw notFound('The cover review package body is missing.');
  }
  // 6. THE CANDIDATE SET's OWN immutable artifact version: the exact id and version
  //    the preview part names, its kind, and the digest of its row.
  const setRef = candidateSetRef(facts);
  const set = input.authority.ref(input.tx, projectId, setRef);
  if (set.namespace !== 'artifact' || set.record.kind !== 'cover') {
    throw notFound('The cover candidate set is not a cover artifact of this project.');
  }
  if (setRef.sha256 !== facts.candidate_set_digest) {
    throw stale('The cover candidate set differs from the one the review package named.');
  }
  // 7. THE BYTES ON DISK are the ones the immutable body names.
  if (projectCoverCandidateSetDigest(evidence.candidates) !== setRef.sha256) {
    throw stale('The cover candidate set differs from the one the review package named.');
  }
  // 8. THE ADOPTED DRAFT: the commit, the snapshot and the source of this project, and
  //    the asset the cover was compiled from.
  assertAdoptedDraft(input, evidence);
  // 9. THE ADOPTED DRAFT FACTS: the frozen binding of the one approved candidate.
  return projectCoverBinding(deriveProjectCoverBinding(facts, {
    candidates: evidence.candidates,
    principal_id: input.principal_id,
  }));
}

/**
 * The DEDICATED cover verification: the §2 verification AND the adopted authority.
 *
 * This is the function the later dedicated entry calls. It cannot be called without a
 * baseline, so a dedicated cover creation is always made against a **real** adoption:
 *
 * 1. the §2 verification runs first and unchanged — the write switch, the run's own
 *    cover gate, the accepted package, the trusted decision, the confirmation, the
 *    candidate set's own immutable version, the bytes on disk and the adopted draft's
 *    geometry;
 * 2. the ADOPTED AUTHORITY is then verified inside the same transaction: the adoption
 *    is read again from the real authorities, the producer's own Run, scope and input
 *    must be the Run this cover belongs to, and the package's own `output_digest` must
 *    be the promise of THAT adoption;
 * 3. the request must name the snapshot the adoption names.
 *
 * The ordinary geometry of the adopted draft is a supplement, never a proof of the
 * adoption: a project with a created-source fact and no adoption has no dedicated
 * cover creation at all.
 */
export function verifyAdoptedCoverReservation(input: {
  readonly authority: CreativeProjectAuthority;
  readonly tx: ProductTransaction;
  readonly request: TaskPrepare;
  readonly principal_id: string;
  readonly evidence: CoverReservationEvidence;
  /** The baseline that was proved OUTSIDE the write lock. */
  readonly adopted_baseline: CoverAdoptionBaseline;
}): CoverBinding {
  const request = input.request;
  const projectId = request.project_id;
  const runId = request.execution.run_id;
  // 1. THE §2 VERIFICATION.
  const binding = verifyCoverReservation(input);
  // 2. THE ADOPTED AUTHORITY, READ AGAIN IN THIS TRANSACTION.
  const gate = acceptedCoverGate(input.tx, { project_id: projectId, run_id: runId });
  if (gate === null) throw new ProductError('RUN_GATE_BLOCKED', 'The run accepted no cover.');
  const facts = readCoverAdoptionFacts(input.tx, {
    project_id: projectId,
    run_id: runId,
    package_id: gate.package_id,
  });
  const packageBody = input.authority.ref(input.tx, projectId, {
    id: facts.review.artifact_id,
    version: facts.review.artifact_version,
    sha256: facts.review.package_digest,
  });
  if (packageBody.namespace !== 'artifact') {
    throw new ProductError('NOT_FOUND', 'The cover review package body is missing.');
  }
  const outputDigest = (packageBody.record.content_json as { readonly output_digest?: unknown }).output_digest;
  if (typeof outputDigest !== 'string' || outputDigest.length === 0) {
    throw new ProductError('NOT_FOUND', 'The cover review package promises no adopted source.');
  }
  const setRef = candidateSetRef(facts);
  verifyCoverAdoptionAuthority({
    revisions: input.authority.creation.revisions,
    baseline: input.adopted_baseline,
    project_id: projectId,
    run_id: runId,
    plan_version: request.execution.plan_version,
    run_scope_digest: request.execution.run_scope_digest,
    input_digest: request.execution.input_digest,
    package_id: facts.review.artifact_id,
    package_version: facts.review.artifact_version,
    package_output_digest: outputDigest,
    candidate_ref: { id: setRef.id, version: setRef.version, sha256: setRef.sha256 },
    requested_snapshot_id: request.snapshot_id,
  });
  return binding;
}

/**
 * The scope of the accepted package, of the trusted decision and of the confirmation.
 *
 * Four identities have to be the SAME identity, and they are all read now:
 *
 * - the run's own scope: the package's `run_scope_digest` and `input_digest` are the
 *   run's scope digest and the plan's input digest;
 * - the gate's own decision: the run's cover gate names the decision that accepted
 *   the package it points at;
 * - the decision and the confirmation: both name the package, both were taken on the
 *   trusted surface, and the confirmation was registered by the actor of the decision;
 * - the principal: the decision was taken by the principal that asks for the cover.
 *
 * A gate that points at a package another decision accepted, a package of another
 * scope, or a confirmation of another actor are three different refusals: none of
 * them is the cover that was confirmed.
 */
function assertCoverScope(
  tx: ProductTransaction,
  request: TaskPrepare,
  gate: { readonly package_id: string; readonly decision_id: string | null },
  facts: CoverAdoptionFacts,
): void {
  const projectId = request.project_id;
  const runId = request.execution.run_id;
  const run = tx.get('run', { project_id: projectId, run_id: runId });
  if (run === null) throw new ProductError('RUN_PLAN_STALE', 'The durable run is unavailable');
  const plan = tx.get('plan_version', { project_id: projectId, run_id: runId, plan_version: 1 });
  if (plan === null) throw new ProductError('RUN_PLAN_STALE', 'The durable fixed plan is unavailable');
  if (plan.run_scope_digest !== run.run_scope_digest
    || request.execution.run_scope_digest !== run.run_scope_digest) {
    throw stale('The cover belongs to another run scope.');
  }
  if (plan.input_digest !== request.execution.input_digest
    || facts.review.input_digest !== plan.input_digest
    || facts.decision.input_digest !== facts.review.input_digest
    || facts.confirmation.input_digest !== facts.review.input_digest) {
    throw stale('The cover was reviewed against another run input.');
  }
  if (facts.review.project_id !== projectId || facts.review.run_id !== runId
    || facts.review.review_id !== gate.package_id
    || facts.decision.project_id !== projectId || facts.decision.run_id !== runId
    || facts.decision.review_id !== gate.package_id
    || facts.confirmation.project_id !== projectId || facts.confirmation.run_id !== runId
    || facts.confirmation.review_id !== gate.package_id
    || facts.confirmation.purpose !== 'review') {
    throw stale('The cover facts belong to another scope.');
  }
  // THE GATE'S OWN DECISION: the run's cover gate names the decision that accepted
  // the package it points at. A gate that names another decision is not the gate of
  // this adoption.
  if (gate.decision_id === null || gate.decision_id !== facts.decision.decision_id) {
    throw stale('The cover gate names another decision.');
  }
  if (facts.confirmation.authenticated_actor !== facts.decision.actor_id) {
    throw stale('The cover confirmation and the cover decision name different actors.');
  }
}

/**
 * The ADOPTED DRAFT of the project this task is prepared on.
 *
 * The commit, the snapshot and the source digest are the ones the request names: a
 * baseline that moved is not the baseline the cover was reviewed against. The source
 * fact of that commit is the adopted draft, and the asset the cover was compiled from
 * has to be an asset of THAT draft, with the same bytes and the same rights: a cover
 * of another domain, or of another snapshot, is not this project's cover.
 */
function assertAdoptedDraft(
  input: {
    readonly authority: CreativeProjectAuthority;
    readonly request: TaskPrepare;
  },
  evidence: CoverReservationEvidence,
): void {
  const projectId = input.request.project_id;
  const request = input.request;
  const commit = input.authority.creation.revisions.activeCommit(projectId);
  if (commit === undefined
    || commit.revision !== request.base_revision
    || commit.source_digest !== request.source_digest
    || (request.snapshot_id !== null && request.snapshot_id !== commit.snapshot_id)) {
    throw new ProductError('REVISION_CONFLICT', 'The committed project base is unavailable or changed');
  }
  const source = input.authority.creation.sourceFact(projectId, commit.snapshot_id);
  if (source === null) {
    throw new ProductError('CAPABILITY_UNAVAILABLE', 'The adopted draft source is unavailable');
  }
  const candidates = evidence.candidates!;
  const first = candidates[0]!;
  const asset = source.assets.find((entry) => entry.asset_id === first.source_asset_id);
  if (asset === undefined) {
    throw stale('The cover source is not an asset of the adopted draft.');
  }
  if (asset.sha256 !== first.source_sha256) {
    throw stale('The cover source is not the bytes of the adopted draft.');
  }
  if (canonicalJson(asset.license) !== canonicalJson(first.license)) {
    throw stale('The rights of the cover source differ from the adopted draft.');
  }
  for (const candidate of candidates) {
    if (candidate.source_asset_id !== asset.asset_id || candidate.source_sha256 !== asset.sha256) {
      throw stale('The cover candidate set is not the one of the adopted draft.');
    }
  }
}
