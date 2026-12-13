import type { ExecutionBinding } from '../../contracts/agent-driven-types.js';
import { canonicalDigest } from '../creative/digest.js';
import { ProductError } from '../creative/trusted-context.js';
import { CreatedSourceAdoptionStore } from '../agent-driven/created-source-adoption-store.js';
import {
  assertPreparedAdoptionPlan,
  preparedAdoptionPlanDigest,
  type PreparedAdoptionPlanV1,
} from '../agent-driven/created-source-ports.js';
import { snapshotIdFor } from '../projects/snapshot-store.js';
import type { RevisionStore } from '../projects/revision-store.js';

/**
 * THE ADOPTED BASELINE OF A COVER (NL-010 封面 lane, MAIN 裁决草案
 * `NL010_COVER_ADOPTION_AUTHORITY_DECISION_DRAFT.md` 的 adopted 方案).
 *
 * 这一层是 **Host 私有**的权威面：它把**真正被采用的那笔提交**读成一份**可复算的承诺**，
 * 并且**只**做两件事：
 *
 * - **候选生产的前置**：没有真实采用的项目**没有**封面候选。一个只有普通
 *   `created_source_fact`（几何）而没有 `created_adopted_source_fact`（采用）的项目，
 *   **不是**一个已采纳的项目：几何可以补读，**采用不能冒充**。
 * - **评审包 `output_digest` 的版本化承诺**：封面发布器把「这笔采用」写进包正文的
 *   `output_digest`；专用新建在**写锁里**用**同一笔采用**复算它，两边必须相等。
 *
 * **这里读的都是既有权威**：当前 commit 来自 `RevisionStore.activeCommit`，采用事实来自
 * `CreatedSourceAdoptionStore.sourceFact`/`adoptionFact`，影响计划来自
 * `created_impact_fact`，计划的摘要由既有 `preparedAdoptionPlanDigest` 计算。**没有**
 * 新表、**没有**新公共词汇、**没有**放宽任何守卫。
 *
 * **全部是 SQL**：这个读取不碰文件，因此可以在写锁里跑。文件与媒体的验证是**锁外**的
 * 事情（`CommittedSnapshotAuthority.acquireNativeFacts` 与候选编译），写锁里只做**同锁
 * SQL 核对**。
 */

const stale = (message: string) => new ProductError('REVIEW_STALE', message);
const unavailable = (message: string) => new ProductError('CAPABILITY_UNAVAILABLE', message);
const conflict = (message: string) => new ProductError('REVISION_CONFLICT', message);
const invalid = (message: string) => new ProductError('INVALID_REQUEST', message);

/**
 * The ADOPTED BASELINE of one project: the commit that was really adopted, and the
 * provenance of the producer that adopted it.
 *
 * Every field is a fact that was READ. Nothing here is derived from a caller, and
 * nothing here may be taken from the ordinary created-source geometry: the geometry
 * says what the source contains, this says that the source was ADOPTED.
 */
export interface CoverAdoptionBaseline {
  readonly project_id: string;
  /** The transaction that committed the adopted source. */
  readonly transaction_id: string;
  /** The revision the adopted commit carries. */
  readonly revision: number;
  readonly snapshot_id: string;
  readonly source_digest: string;
  readonly prepared_source_id: string;
  readonly impact_id: string;
  readonly approval_id: string;
  /** The immutable plan digest of the adoption. */
  readonly plan_sha256: string;
  /** The immutable facts digest of the adoption: the same digest, by the store's own rule. */
  readonly facts_digest: string;
  /**
   * The producer's own execution: the Run, the scope and the input it was made under.
   *
   * It is the producer's identity, and it stays distinct from the cover step's own
   * identity: a producer may be a completed sample or chapter step of the same Run.
   */
  readonly producer_execution: ExecutionBinding;
}

/** The canonical body of the baseline: the facts its digest is computed over. */
function baselineBody(baseline: CoverAdoptionBaseline): Record<string, unknown> {
  return {
    project_id: baseline.project_id,
    transaction_id: baseline.transaction_id,
    revision: baseline.revision,
    snapshot_id: baseline.snapshot_id,
    source_digest: baseline.source_digest,
    prepared_source_id: baseline.prepared_source_id,
    impact_id: baseline.impact_id,
    approval_id: baseline.approval_id,
    plan_sha256: baseline.plan_sha256,
    facts_digest: baseline.facts_digest,
    producer_execution: {
      run_id: baseline.producer_execution.run_id,
      plan_version: baseline.producer_execution.plan_version,
      step_id: baseline.producer_execution.step_id,
      attempt: baseline.producer_execution.attempt,
      input_digest: baseline.producer_execution.input_digest,
      run_scope_digest: baseline.producer_execution.run_scope_digest,
      authorization_id: baseline.producer_execution.authorization_id,
    },
  };
}

/**
 * The digest of one adopted baseline.
 *
 * It is the versioned promise of the adoption: it moves when the commit, the
 * transaction, the revision, the snapshot, the source, the plan, the facts or the
 * producer's own execution moves.
 */
export function coverAdoptionBaselineDigest(baseline: CoverAdoptionBaseline): string {
  return canonicalDigest(baselineBody(baseline));
}

/**
 * Read the adopted baseline of a project, from the REAL authorities.
 *
 * The order is the order of the facts, and every refusal happens before a candidate
 * could exist:
 *
 * 1. the project HAS a committed pointer, and its snapshot id follows from its own
 *    digest (that is how a snapshot is named in production);
 * 2. the adopted snapshot HAS a real adoption fact — this is the step that refuses an
 *    ordinary created-source fact: geometry alone is not an adoption;
 * 3. that adoption IS the committed transaction (same transaction, same snapshot,
 *    same source digest);
 * 4. the adoption's own fact agrees with it (project, snapshot, target digest, the
 *    prepared source, the impact, the approval, and the plan/facts digests);
 * 5. the transaction is COMMITTED and commits exactly that snapshot and source;
 * 6. the impact's committed plan is the plan the adoption froze, and its producer
 *    execution is the adoption's execution.
 */
export function readCoverAdoptionBaseline(input: {
  readonly revisions: RevisionStore;
  readonly project_id: string;
}): CoverAdoptionBaseline {
  const projectId = input.project_id;
  if (typeof projectId !== 'string' || projectId.length === 0) {
    throw invalid('The cover adoption request names no project.');
  }
  // 1. THE COMMITTED POINTER.
  const commit = input.revisions.activeCommit(projectId);
  if (commit === undefined) {
    throw unavailable('The project has no committed source to take a cover from.');
  }
  if (commit.snapshot_id !== snapshotIdFor(projectId, commit.source_digest)) {
    throw conflict('The committed snapshot does not follow from its own source digest.');
  }
  // 2. THE REAL ADOPTION. An ordinary created-source fact is NOT an adoption: it says
  //    what the source contains, never that the source was adopted.
  const adoptions = new CreatedSourceAdoptionStore(input.revisions);
  const source = adoptions.sourceFact(projectId, commit.snapshot_id);
  if (source === undefined) {
    throw unavailable('The committed source has no adoption; a created-source fact is not an adoption.');
  }
  // 3. THE ADOPTION IS THE COMMITTED TRANSACTION.
  if (source.transaction_id !== commit.transaction_id) {
    throw conflict('The committed source was not adopted by the committed transaction.');
  }
  if (source.source_digest !== commit.source_digest) {
    throw conflict('The adopted source is not the source of the committed pointer.');
  }
  // 4. THE ADOPTION'S OWN FACT.
  const fact = adoptions.adoptionFact(source.transaction_id);
  if (fact === undefined) {
    throw conflict('The adoption of the committed source has no fact of its own.');
  }
  if (fact.project_id !== projectId
    || fact.expected_snapshot_id !== commit.snapshot_id
    || fact.target_source_digest !== commit.source_digest
    || fact.prepared_source_id !== source.prepared_source_id
    || fact.impact_id !== source.impact_id
    || fact.approval_id !== source.approval_id
    || fact.plan_sha256 !== source.plan_sha256
    || fact.facts_digest !== source.facts_digest
    || source.plan_sha256 !== source.facts_digest) {
    throw conflict('The adoption fact differs from the adopted source fact.');
  }
  // 5. THE COMMITTED TRANSACTION.
  const transaction = input.revisions.projectTransaction(source.transaction_id);
  if (transaction === undefined
    || transaction.state !== 'committed'
    || transaction.project_id !== projectId
    || transaction.snapshot_id !== commit.snapshot_id
    || transaction.source_digest_after !== commit.source_digest) {
    throw conflict('The transaction that adopted the committed source is not committed to it.');
  }
  // 6. THE COMMITTED IMPACT PLAN of that adoption.
  const row = input.revisions.compose((db) => db
    .prepare('SELECT plan_json,plan_sha256 FROM created_impact_fact WHERE impact_id=?')
    .get(source.impact_id)) as { plan_json?: unknown; plan_sha256?: unknown } | undefined;
  if (row === undefined || typeof row.plan_json !== 'string') {
    throw conflict('The adoption names no committed impact plan.');
  }
  let plan: PreparedAdoptionPlanV1;
  try {
    plan = assertPreparedAdoptionPlan(JSON.parse(row.plan_json) as PreparedAdoptionPlanV1);
  } catch {
    throw conflict('The committed impact plan of the adoption is not usable.');
  }
  const planDigest = preparedAdoptionPlanDigest(plan);
  if (String(row.plan_sha256 ?? '') !== planDigest
    || planDigest !== source.plan_sha256
    || plan.project_id !== projectId
    || plan.target_snapshot_id !== commit.snapshot_id
    || plan.target_source_digest !== commit.source_digest
    || plan.materialization_id !== source.prepared_source_id
    || canonicalDigest(plan.producer_execution) !== canonicalDigest(fact.execution)) {
    throw conflict('The committed impact plan is not the plan the adoption froze.');
  }
  return {
    project_id: projectId,
    transaction_id: source.transaction_id,
    revision: commit.revision,
    snapshot_id: commit.snapshot_id,
    source_digest: commit.source_digest,
    prepared_source_id: source.prepared_source_id,
    impact_id: source.impact_id,
    approval_id: source.approval_id,
    plan_sha256: source.plan_sha256,
    facts_digest: source.facts_digest,
    producer_execution: fact.execution,
  };
}

/**
 * The PACKAGE PROMISE of one cover review package.
 *
 * It is the canonical body the cover publisher writes into the package's
 * `output_digest`. It names the review's own scope, the candidate set by reference,
 * and the ADOPTED COMMIT the candidates were compiled from.
 */
export interface CoverPackagePromise {
  readonly project_id: string;
  readonly run_id: string;
  readonly plan_version: number;
  readonly run_scope_digest: string;
  readonly input_digest: string;
  readonly package_id: string;
  readonly package_version: number;
  readonly candidate_ref: { readonly id: string; readonly version: number; readonly sha256: string };
  readonly adopted_commit: {
    readonly transaction_id: string;
    readonly revision: number;
    readonly snapshot_id: string;
    readonly source_digest: string;
    readonly producer_execution: ExecutionBinding;
    readonly plan_sha256: string;
    readonly facts_digest: string;
  };
}

/** The reference of the candidate set, exactly as the package's preview part names it. */
export interface CoverCandidateReference {
  readonly id: string;
  readonly version: number;
  readonly sha256: string;
}

/**
 * Build the package promise of one cover review package.
 *
 * The publisher calls this with the baseline it proved; the dedicated creation calls
 * it with the baseline it re-read inside the write lock. Both get the same digest, or
 * the package is not the package that was reviewed.
 */
export function coverPackagePromise(input: {
  readonly baseline: CoverAdoptionBaseline;
  readonly run_id: string;
  readonly plan_version: number;
  readonly run_scope_digest: string;
  readonly input_digest: string;
  readonly package_id: string;
  readonly package_version: number;
  readonly candidate_ref: CoverCandidateReference;
}): CoverPackagePromise {
  const baseline = input.baseline;
  if (!baseline || typeof baseline !== 'object') {
    throw invalid('The cover package promise has no adopted baseline.');
  }
  if (typeof input.run_id !== 'string' || input.run_id.length === 0
    || typeof input.package_id !== 'string' || input.package_id.length === 0
    || !Number.isSafeInteger(input.plan_version)
    || !Number.isSafeInteger(input.package_version)
    || typeof input.run_scope_digest !== 'string'
    || typeof input.input_digest !== 'string'
    || !input.candidate_ref
    || typeof input.candidate_ref.id !== 'string'
    || !Number.isSafeInteger(input.candidate_ref.version)
    || typeof input.candidate_ref.sha256 !== 'string') {
    throw invalid('The cover package promise is not usable.');
  }
  return {
    project_id: baseline.project_id,
    run_id: input.run_id,
    plan_version: input.plan_version,
    run_scope_digest: input.run_scope_digest,
    input_digest: input.input_digest,
    package_id: input.package_id,
    package_version: input.package_version,
    candidate_ref: {
      id: input.candidate_ref.id,
      version: input.candidate_ref.version,
      sha256: input.candidate_ref.sha256,
    },
    adopted_commit: {
      transaction_id: baseline.transaction_id,
      revision: baseline.revision,
      snapshot_id: baseline.snapshot_id,
      source_digest: baseline.source_digest,
      producer_execution: baseline.producer_execution,
      plan_sha256: baseline.plan_sha256,
      facts_digest: baseline.facts_digest,
    },
  };
}

/** The digest of the package promise: what the package's `output_digest` carries. */
export function coverPackagePromiseDigest(promise: CoverPackagePromise): string {
  return canonicalDigest(promise);
}

/**
 * The lineage of the producer against the cover's own execution.
 *
 * It is the shape of an `ExecutionBinding` with a plain `plan_version`: the cover's
 * own execution and the producer's one are compared field by field, and the
 * comparison does not care whether the version is the literal `1` of the contract
 * or a plain number that happens to be `1`.
 */
export interface CoverProducerLineage {
  readonly run_id: string;
  readonly plan_version: number;
  readonly step_id: string;
  readonly attempt: number;
  readonly input_digest: string;
  readonly run_scope_digest: string;
  readonly authorization_id: string;
}

/**
 * The PRODUCER'S LINEAGE against the cover's own execution.
 *
 * The producer of the adopted source may be **another step of the same Run** — a
 * completed sample or a committed chapter — and that is a cover's own producer. What
 * it may not be is **another Run**: an adoption of another Run is a different lineage,
 * however identical the assets, the bytes and the rights are.
 *
 * This is the **publish side** of that rule (the creation side is step 2 of
 * `verifyCoverAdoptionAuthority`): a package that promises an adoption of another Run
 * is never published, so the cross-Run lineage is refused **before** a package exists.
 *
 * The step and the attempt are deliberately NOT compared: they are the producer's own
 * identity inside its Run, not the Run's identity.
 */
export function assertCoverProducerLineage(
  baseline: CoverAdoptionBaseline,
  execution: CoverProducerLineage,
): void {
  const producer = baseline?.producer_execution;
  if (!producer || typeof producer !== 'object') {
    throw invalid('The cover adoption has no producer provenance.');
  }
  if (producer.run_id !== execution.run_id) {
    throw stale('The cover source was adopted by another run.');
  }
  if (producer.run_scope_digest !== execution.run_scope_digest) {
    throw stale('The cover source was adopted under another run scope.');
  }
  if (producer.input_digest !== execution.input_digest) {
    throw stale('The cover source was adopted against another run input.');
  }
  if (producer.plan_version !== execution.plan_version) {
    throw stale('The cover source was adopted against another plan version.');
  }
}

/**
 * Verify the ADOPTED AUTHORITY of one cover, INSIDE the write lock.
 *
 * It is the creation side of the promise, and it does four things:
 *
 * 1. the baseline is READ AGAIN, now, from the same authorities — a baseline that
 *    moved between the lock-free preparation and the write lock is not the baseline
 *    the package was reviewed against;
 * 2. the producer's own Run, scope and input must be the Run the cover belongs to:
 *    an adoption of ANOTHER Run is a different lineage, however identical the assets,
 *    the bytes and the rights are;
 * 3. the promise is RECOMPUTED with that baseline, and it must equal the
 *    `output_digest` the accepted package carries;
 * 4. the request must name the exact snapshot the baseline names.
 *
 * Every refusal happens before a single row is written.
 */
export function verifyCoverAdoptionAuthority(input: {
  readonly revisions: RevisionStore;
  /** The baseline that was proved OUTSIDE the write lock. */
  readonly baseline: CoverAdoptionBaseline;
  readonly project_id: string;
  readonly run_id: string;
  readonly plan_version: number;
  readonly run_scope_digest: string;
  readonly input_digest: string;
  readonly package_id: string;
  readonly package_version: number;
  /** The `output_digest` the accepted package carries. */
  readonly package_output_digest: string;
  readonly candidate_ref: CoverCandidateReference;
  /**
   * The snapshot the dedicated request named.
   *
   * A dedicated creation ALWAYS names one: `null` is refused here, because the
   * dedicated reservation is made against ONE adoption and the request has to name it.
   */
  readonly requested_snapshot_id: string | null;
}): CoverAdoptionBaseline {
  const expected = input.baseline;
  if (!expected || typeof expected !== 'object') {
    throw invalid('The cover authority has no adopted baseline.');
  }
  if (expected.project_id !== input.project_id) {
    throw stale('The adopted baseline belongs to another project.');
  }
  // 1. THE BASELINE, READ AGAIN.
  const current = readCoverAdoptionBaseline({ revisions: input.revisions, project_id: input.project_id });
  if (coverAdoptionBaselineDigest(current) !== coverAdoptionBaselineDigest(expected)) {
    throw stale('The adopted source moved while the cover was prepared.');
  }
  // 2. THE PRODUCER'S LINEAGE IS THE COVER'S RUN.
  assertCoverProducerLineage(current, {
    run_id: input.run_id,
    plan_version: input.plan_version,
    step_id: current.producer_execution.step_id,
    attempt: current.producer_execution.attempt,
    input_digest: input.input_digest,
    run_scope_digest: input.run_scope_digest,
    authorization_id: current.producer_execution.authorization_id,
  });
  // 3. THE PROMISE, RECOMPUTED WITH THE BASELINE THAT WAS READ NOW.
  const promise = coverPackagePromise({
    baseline: current,
    run_id: input.run_id,
    plan_version: input.plan_version,
    run_scope_digest: input.run_scope_digest,
    input_digest: input.input_digest,
    package_id: input.package_id,
    package_version: input.package_version,
    candidate_ref: input.candidate_ref,
  });
  if (coverPackagePromiseDigest(promise) !== input.package_output_digest) {
    throw stale('The cover review package does not promise the adopted source it was reviewed against.');
  }
  // 4. THE REQUEST NAMES THE EXACT SNAPSHOT THE BASELINE NAMES. A request that names
  //    NONE is not a request for this adoption: the current commit cannot make up for
  //    the request's own missing identity, and a request that names ANOTHER snapshot
  //    is a request for another adoption. Both are refused here, inside the write lock,
  //    before a single row is written.
  if (input.requested_snapshot_id === null) {
    throw stale('The cover request names no snapshot.');
  }
  if (input.requested_snapshot_id !== current.snapshot_id) {
    throw stale('The cover request names another snapshot than the adopted one.');
  }
  return current;
}
