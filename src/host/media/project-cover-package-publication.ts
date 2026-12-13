import type {
  ExecutionBinding,
  Ref,
  ReviewPackage,
  ReviewPart,
} from '../../contracts/agent-driven-types.js';
import { ProductError, type TrustedCallerContext } from '../creative/trusted-context.js';
import type {
  ArtifactVersionRecord,
  CoverCandidateSetDocument,
  ProductTransaction,
} from '../creative/product-repository.js';
import type { FixedWorkflowService } from '../creative/fixed-workflow-service.js';
import type { RevisionStore } from '../projects/revision-store.js';
import { canonicalDigest, canonicalJson } from '../creative/digest.js';
import {
  assertCoverProducerLineage,
  coverAdoptionBaselineDigest,
  coverPackagePromise,
  coverPackagePromiseDigest,
  readCoverAdoptionBaseline,
  type CoverAdoptionBaseline,
  type CoverCandidateReference,
  type CoverPackagePromise,
} from './project-cover-adoption-authority.js';

/**
 * THE COVER PACKAGE PUBLICATION (NL-010 封面 lane, MAIN 裁决草案
 * `NL010_COVER_ADOPTION_AUTHORITY_DECISION_DRAFT.md` 的 adopted 方案 · §2 第 2 项).
 *
 * 这一层是 **Host 私有**的接线面：它把「已采用的那笔提交」变成评审包正文里的
 * **`output_digest` 承诺**，并且**只**做两件事：
 *
 * - **候选集自己的不可变版本**与**评审包**写在**同一笔事务**里。草案的原话是
 *   「候选版本按需写入与 `FixedWorkflowService.publishReviewPackageInScope` 的包、
 *   gate 指针、producer 结算共用一笔事务」——候选集先落地，包再指向它，两者之间
 *   永远没有「包已发布、候选集还没写」的窗口。
 * - **承诺就是包正文的 `output_digest`**。它由既有
 *   `FixedWorkflowService.publishReviewPackageInScope` **这个私有接缝**发布出去，
 *   形状与普通评审包完全一致：普通 review DTO 与其它包的 output 语义沿用，本层
 *   **不新增**任何公共词汇、任何新路由、任何新 DTO。
 *
 * **它不生产媒体**：候选 PNG 是既有媒体步骤的产物（`project-cover-frame-production.ts`
 * 里的 `produceAdoptedCoverFrames`），本层只发布**已经存在**的候选集，并把它绑到
 * 已采用的那笔提交上。媒体**不重渲**：本层一个字节的媒体都不碰。
 *
 * **谁来算承诺**：承诺的两端必须算出**同一个**摘要：
 *
 * - **发布端**：本层，在**调用者的那笔事务里**用**当场重读**的基线复算（`readCoverAdoptionBaseline`），
 *   并与**写锁外**证明过的那份基线（`CoverAdoptionBaseline`）比对：两者不等就是**旧基线**，
 *   **零写**拒绝——候选版本、评审包与 outbox 事件**一个都不落**；
 * - **新建端**：`verifyCoverAdoptionAuthority`，在**写锁里**用**当场重读**的基线
 *   复算，与包里的 `output_digest` 比对。
 *
 * 两端算的是同一段规范正文（`coverPackagePromise`），所以相等是事实，不是约定。
 *
 * **一组参数，两个事实**：发布端**只接受一组**执行事实（`execution`），包正文的
 * `run_id`/`input_digest`/`step_id`/`attempt` 全部由它派生。曾经这里是两套独立的参数，
 * 固定工作流只核其中它收到的那一套，于是「承诺里写的 Run」与「包自己的 Run」可以是
 * 两个人。现在只有一套。
 *
 * **一个版本，一个事实**：承诺正文里写着评审包的版本，而评审包是**既有**私有接缝
 * （`FixedWorkflowService.publishReviewPackageInScope`）写出去的，那个接缝只写一个版本。
 * 承诺里写别的版本，就是承诺了一个**从来没有被写出来**的包。所以本层只接受那一个版本
 * （`COVER_PACKAGE_VERSION`），错版本在**写之前**拒绝：候选版本、评审包与事件**一个都不落**。
 */

/**
 * THE VERSION OF A COVER REVIEW PACKAGE.
 *
 * The package itself is published through the existing private seam
 * (`FixedWorkflowService.publishReviewPackageInScope`), and THAT seam writes one
 * version: the package document carries `version: 1` and its artifact row carries
 * `version: 1`. The cover's promise is the digest of a body that NAMES the package
 * version, so a promise that names another version is a promise about a package that
 * was never written.
 *
 * The promise and the row therefore carry ONE version, and a caller that names
 * another one is refused **before** the candidate set's row and before the package
 * are written: a wrong version leaves zero candidate version, zero review package
 * and zero event behind.
 */
export const COVER_PACKAGE_VERSION = 1;

/** The candidate set the package names BY REFERENCE. */
export interface CoverCandidateSetReference {
  /** The candidate set's own identity: the row's artifact id. */
  readonly artifact_id: string;
  /** The version of that row. */
  readonly version: number;
  /** The digest of that row's immutable body: the set's own digest. */
  readonly digest: string;
}

/** What the publication binds, before it is published. */
export interface CoverPackagePublication {
  /** The canonical body the promise is computed over. */
  readonly promise: CoverPackagePromise;
  /** The digest of that body: what the package's `output_digest` carries. */
  readonly output_digest: string;
  /** The parts of the package: the preview part names the candidate set. */
  readonly parts: readonly ReviewPart[];
  /** The reference the preview part carries. */
  readonly candidate_ref: CoverCandidateReference;
}

/**
 * Build the publication of one cover review package.
 *
 * The promise is the versioned commitment of the adoption: it names the review's own
 * scope, the candidate set BY REFERENCE and the ADOPTED COMMIT the candidates were
 * compiled from. Everything in it is a fact that was read or proved outside the lock.
 */
export function coverPackagePublication(input: {
  readonly baseline: CoverAdoptionBaseline;
  /** The execution the cover is produced under: the Run, the scope and the input. */
  readonly execution: ExecutionBinding;
  readonly package_id: string;
  readonly package_version: number;
  readonly candidate_set: CoverCandidateSetReference;
}): CoverPackagePublication {
  const baseline = input.baseline;
  const execution = input.execution;
  if (!baseline || typeof baseline !== 'object') {
    throw new Error('The cover package publication has no adopted baseline.');
  }
  if (!execution || typeof execution !== 'object'
    || typeof execution.run_id !== 'string' || execution.run_id.length === 0) {
    throw new Error('The cover package publication has no execution.');
  }
  if (typeof input.package_id !== 'string' || input.package_id.length === 0
    || !Number.isSafeInteger(input.package_version) || input.package_version < 1) {
    throw new Error('The cover package publication names no package.');
  }
  /**
   * THE PROMISE NAMES THE VERSION THAT IS WRITTEN. The package is published through
   * the fixed workflow's own seam, which writes one version; a promise about another
   * version is a promise about a package that does not exist, and it is refused here,
   * before the candidate set's row and before the package.
   */
  if (input.package_version !== COVER_PACKAGE_VERSION) {
    throw new ProductError('INVALID_REQUEST', 'The cover publication names another package version.');
  }
  const set = input.candidate_set;
  if (!set || typeof set.artifact_id !== 'string' || set.artifact_id.length === 0
    || !Number.isSafeInteger(set.version) || set.version < 1
    || typeof set.digest !== 'string' || set.digest.length === 0) {
    throw new Error('The cover package publication names no candidate set.');
  }
  const candidate_ref: CoverCandidateReference = {
    id: set.artifact_id,
    version: set.version,
    sha256: set.digest,
  };
  // THE PRODUCER'S LINEAGE IS THE COVER'S RUN. The publisher refuses a cross-Run
  // adoption HERE, before the package exists: an adoption of another Run is a
  // different lineage, however identical the assets, the bytes and the rights are.
  assertCoverProducerLineage(baseline, execution);
  const promise = coverPackagePromise({
    baseline,
    run_id: execution.run_id,
    plan_version: execution.plan_version,
    run_scope_digest: execution.run_scope_digest,
    input_digest: execution.input_digest,
    package_id: input.package_id,
    package_version: COVER_PACKAGE_VERSION,
    candidate_ref,
  });
  return {
    promise,
    output_digest: coverPackagePromiseDigest(promise),
    parts: [{ kind: 'preview', artifact_ref: { ...candidate_ref }, download_ref: null }],
    candidate_ref,
  };
}

/**
 * Write the candidate set's OWN immutable artifact version.
 *
 * The row is the candidate set's own identity: the package names it BY REFERENCE
 * (`id` + `version` + `sha256`), and the verification side reads exactly that row.
 *
 * The row is IMMUTABLE, so writing it is idempotent: a second package that names the
 * same set republishes the same body and gets the row that is already there. A
 * DIFFERENT body under the same version is a real conflict and is refused here.
 *
 * The body is the **existing construction** of the candidate set
 * (`projectCoverCandidateSetDocument`, `narralens.cover-candidates@1`). The internal
 * storage carries exactly ONE new member for it — `CoverCandidateSetDocument`, told
 * apart from the review package by its `format` — so the row's body is typed by the
 * storage instead of being forced through an unchecked cast. The candidate set's
 * format and the public contract are unchanged.
 */
export function publishCoverCandidateSetVersion(
  tx: ProductTransaction,
  input: {
    readonly project_id: string;
    readonly artifact_id: string;
    readonly version: number;
    /** The immutable body of the candidate set. */
    readonly content_json: CoverCandidateSetDocument;
    /** The digest of that body. */
    readonly content_digest: string;
    /** The digest of the run input the set was compiled under. */
    readonly input_digest: string;
    readonly created_at: string;
  },
): ArtifactVersionRecord {
  if (!tx || typeof tx.put !== 'function') {
    throw new Error('The cover candidate set needs the caller\'s transaction.');
  }
  // THE BODY'S OWN DIGEST IS RECOMPUTED, NEVER TAKEN. The row carries the digest of
  // the body it carries: a caller that names another digest is refused here, before
  // the row exists, so the set can never claim a digest it does not have.
  const bodyDigest = canonicalDigest(input.content_json);
  if (bodyDigest !== input.content_digest) {
    throw new ProductError('REVISION_CONFLICT', 'The cover candidate set carries another body than the one it names.');
  }
  const record: ArtifactVersionRecord = {
    project_id: input.project_id,
    artifact_id: input.artifact_id,
    version: input.version,
    kind: 'cover',
    schema_version: 1,
    input_digest: input.input_digest,
    content_digest: input.content_digest,
    // THE NARROW COVER CANDIDATE DOCUMENT: the internal storage carries this one
    // member for it, so the row's body is typed by the storage and not forced
    // through an unchecked cast. Its `format` is what tells it apart from the
    // review package, which has a `kind` and no `format`.
    content_json: input.content_json,
    input_refs_json: [],
    created_at: input.created_at,
  };
  const key = {
    project_id: input.project_id,
    artifact_id: input.artifact_id,
    version: input.version,
  };
  // THE ROW IS IMMUTABLE, so publishing it twice is a REPLAY, never a second write.
  // The candidate set's identity is its artifact id and its version; a later package
  // that names the same set republishes the same body, and the body is what makes the
  // two publishes the same fact. A DIFFERENT body under the same version is a real
  // conflict and is refused here, before the package is published.
  const existing = tx.get('artifact_version', key);
  if (existing !== null && existing !== undefined) {
    // The KIND is part of the identity of the row: a row of another kind under the
    // same key is not this candidate set, and it is not a replay of it either.
    if (existing.kind !== 'cover') {
      throw new ProductError('REVISION_CONFLICT', 'The cover candidate set version is already a row of another kind.');
    }
    // THE BODY is what makes the two publishes the same fact. Another body under the
    // same version is a real conflict, refused here, before the package is published.
    if (existing.content_digest !== input.content_digest
      || canonicalJson(existing.content_json) !== canonicalJson(record.content_json)) {
      throw new ProductError('REVISION_CONFLICT', 'The cover candidate set version already carries another body.');
    }
    // THE LINEAGE is the producer's own, and it is IMMUTABLE: the row carries the
    // producer's input digest of the run that compiled the set. The set's identity is
    // its CONTENT — its id is derived from its bytes — so the SAME set published
    // under ANOTHER producer lineage is a real provenance conflict and NOT a replay:
    // the same bytes would claim another run's input for the same fact. (A cover of
    // ANOTHER RUN is refused earlier still, by the producer's own lineage rule.)
    if (existing.input_digest !== input.input_digest) {
      throw new ProductError('REVISION_CONFLICT', 'The cover candidate set version was published under another producer lineage.');
    }
    return existing;
  }
  tx.put('artifact_version', key, record);
  return record;
}

/**
 * Publish one cover review package, in the caller's transaction.
 *
 * The candidate set's own immutable version and the package are written together:
 *
 * 1. the ADOPTED BASELINE is read AGAIN, here, in the caller's own transaction, and
 *    compared with the baseline the caller proved outside the lock: a baseline that
 *    moved is refused with ZERO writes — no candidate version, no package, no event;
 * 2. the SCOPE is read in the same transaction: the run, and its own scope digest;
 * 3. the CANDIDATE SET'S BODY is re-hashed here, and the promise names the recomputed
 *    digest;
 * 4. the candidate set's row is written (or verified) first, so the package never
 *    points at a row that does not exist;
 * 5. the promise is computed over the baseline that was read NOW and the **named**
 *    candidate set, and its digest becomes the package's `output_digest`;
 * 6. the package is published through the existing private seam
 *    (`FixedWorkflowService.publishReviewPackageInScope`), so the package, the gate
 *    pointer and the producer's settlement share the caller's transaction. Every
 *    execution fact of the package is DERIVED from the one `execution` the caller
 *    named — there is no second, independent set of Run/input/step/attempt facts.
 *
 * The caller owns the scope: this function neither opens nor closes a transaction, and
 * it never catches an error the scope has to roll back.
 */
export function publishCoverReviewPackageInScope(input: {
  readonly workflow: FixedWorkflowService;
  readonly tx: ProductTransaction;
  /**
   * The authority of the adopted baseline. The baseline is READ AGAIN here, in the
   * caller's own transaction, so a baseline that moved between the lock-free
   * preparation and this write is refused with ZERO writes.
   */
  readonly revisions: RevisionStore;
  readonly caller: TrustedCallerContext;
  /** The baseline that was proved OUTSIDE the write lock. */
  readonly baseline: CoverAdoptionBaseline;
  /**
   * THE ONE EXECUTION the cover is produced under: the Run, the scope, the input and
   * the step attempt. The package's own Run, input, step and attempt are DERIVED from
   * it — they are never a second, independent set of facts.
   */
  readonly execution: ExecutionBinding;
  readonly package_id: string;
  readonly package_version: number;
  readonly quality_digest: string;
  readonly chapter_id: string | null;
  readonly source_shot_ids: readonly string[];
  readonly selection_reason: string;
  readonly allowed_choices: ReviewPackage['allowed_choices'];
  /** The candidate set the package names. */
  readonly candidate_set: CoverCandidateSetReference & {
    /** The immutable body of the candidate set. */
    readonly content_json: CoverCandidateSetDocument;
  };
  readonly created_at: string;
}): { readonly package: ReviewPackage; readonly publication: CoverPackagePublication } {
  const execution = input.execution;
  if (!execution || typeof execution !== 'object'
    || typeof execution.run_id !== 'string' || execution.run_id.length === 0
    || typeof execution.step_id !== 'string' || execution.step_id.length === 0
    || !Number.isSafeInteger(execution.attempt) || execution.attempt < 1
    || typeof execution.input_digest !== 'string' || execution.input_digest.length === 0
    || typeof execution.run_scope_digest !== 'string' || execution.run_scope_digest.length === 0) {
    throw new ProductError('INVALID_REQUEST', 'The cover publication names no execution.');
  }
  /**
   * THE PACKAGE VERSION, BEFORE ANY WRITE. The package is published through the
   * fixed workflow's own seam, which writes one version; a caller that names
   * another one is refused here — before the candidate set's own immutable version
   * and before the review package — so the refusal leaves ZERO candidate version,
   * ZERO review package and ZERO event behind.
   */
  if (input.package_version !== COVER_PACKAGE_VERSION) {
    throw new ProductError('INVALID_REQUEST', 'The cover publication names another package version.');
  }
  // 1. THE ADOPTED BASELINE, READ AGAIN IN THIS TRANSACTION. The baseline the caller
  //    proved outside the lock must still be the current one: a package that promises
  //    an adoption that has moved is not published, and the refusal happens BEFORE
  //    the candidate version, before the package and before the outbox event.
  const current = readCoverAdoptionBaseline({
    revisions: input.revisions,
    project_id: input.baseline.project_id,
  });
  if (coverAdoptionBaselineDigest(current) !== coverAdoptionBaselineDigest(input.baseline)) {
    throw new ProductError('REVIEW_STALE', 'The adopted source moved while the cover was prepared.');
  }
  // 2. THE SCOPE, READ IN THIS TRANSACTION. The run is the Run the promise names, and
  //    its own scope digest is the scope the promise names.
  const run = input.tx.get('run', { project_id: current.project_id, run_id: execution.run_id });
  if (run === null) {
    throw new ProductError('NOT_FOUND', 'No such run');
  }
  if (run.run_scope_digest !== execution.run_scope_digest) {
    throw new ProductError('REVIEW_STALE', 'The cover belongs to another run scope.');
  }
  // 3. THE CANDIDATE SET'S OWN BODY: its digest is recomputed here, not taken from
  //    the caller. The promise names the recomputed digest.
  const bodyDigest = canonicalDigest(input.candidate_set.content_json);
  if (bodyDigest !== input.candidate_set.digest) {
    throw new ProductError('REVISION_CONFLICT', 'The cover candidate set carries another body than the one it names.');
  }
  // 4. THE PUBLICATION, over the baseline that was read NOW.
  const publication = coverPackagePublication({
    baseline: current,
    execution,
    package_id: input.package_id,
    package_version: COVER_PACKAGE_VERSION,
    candidate_set: {
      artifact_id: input.candidate_set.artifact_id,
      version: input.candidate_set.version,
      digest: bodyDigest,
    },
  });
  publishCoverCandidateSetVersion(input.tx, {
    project_id: current.project_id,
    artifact_id: input.candidate_set.artifact_id,
    version: input.candidate_set.version,
    content_json: input.candidate_set.content_json,
    content_digest: bodyDigest,
    input_digest: execution.input_digest,
    created_at: input.created_at,
  });
  // 5. THE PACKAGE, with EVERY execution fact derived from THE ONE execution.
  const pkg = input.workflow.publishReviewPackageInScope(input.tx, {
    project_id: current.project_id,
    run_id: execution.run_id,
    package_id: input.package_id,
    kind: 'cover',
    chapter_id: input.chapter_id,
    input_digest: execution.input_digest,
    output_digest: publication.output_digest,
    quality_digest: input.quality_digest,
    parts: [...publication.parts],
    source_shot_ids: [...input.source_shot_ids],
    selection_reason: input.selection_reason,
    allowed_choices: input.allowed_choices,
    impact: null,
    reuse_of_package_id: null,
    step_id: execution.step_id,
    attempt: execution.attempt,
  }, input.caller);
  return { package: pkg, publication };
}

/** The reference of the candidate set, as the package's preview part names it. */
export function coverCandidateSetReference(packageArtifact: {
  readonly content_json: unknown;
}): Ref {
  const body = packageArtifact.content_json as { readonly parts?: unknown };
  const parts = Array.isArray(body.parts) ? body.parts : [];
  const preview = parts.find(
    (part): part is { readonly artifact_ref: Ref } =>
      !!part && typeof part === 'object' && (part as { readonly kind?: unknown }).kind === 'preview',
  );
  const reference = preview?.artifact_ref;
  if (!reference || typeof reference.id !== 'string'
    || !Number.isSafeInteger(reference.version)
    || typeof reference.sha256 !== 'string') {
    throw new Error('The cover review package names no usable candidate set.');
  }
  return reference;
}
