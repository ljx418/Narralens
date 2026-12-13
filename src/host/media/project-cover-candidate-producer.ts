import type { CreatedTaskStore, PreparedTaskFact, TaskLease, TaskReservation, TaskTransactionDb } from '../agent-driven/created-task-store.js';
import type { TaskPrepare } from '../../contracts/agent-driven-types.js';
import type { CreatedTaskGate } from '../agent-driven/created-task-gate.js';
import type { ProductSqliteRepository } from '../agent-driven/product-sqlite-repository.js';
import type { FixedWorkflowService } from '../creative/fixed-workflow-service.js';
import type { RevisionStore } from '../projects/revision-store.js';
import type { VerifiedNativeFactsLease } from '../agent-driven/committed-snapshot-authority.js';
import type { CreatedSourceFact } from '../projects/project-creation-store.js';
import type { CreatedTaskApplicationProcessor } from '../agent-driven/created-task-application.js';
import { createTrustedCallerContext, ProductError } from '../creative/trusted-context.js';
import { canonicalDigest, canonicalJson } from '../creative/digest.js';
import type { ProjectCoverResolver } from './project-cover-candidate.js';
import {
  produceAdoptedCoverFrames,
  type CoverFrameProduction,
  type CoverFrameProductionStores,
} from './project-cover-frame-production.js';
import {
  readCoverAdoptionBaseline,
  type CoverAdoptionBaseline,
} from './project-cover-adoption-authority.js';
import {
  verifyCoverProducerAuthority,
  type CoverProducerJobAuthority,
} from './project-cover-producer-authority.js';
import {
  COVER_PACKAGE_VERSION,
  publishCoverReviewPackageInScope,
} from './project-cover-package-publication.js';
import { isCoverCandidateProduction } from './project-cover-production.js';
import { CoverCandidateError, coverCandidateRefusalCode } from './cover-candidate-media.js';

/**
 * THE COVER CANDIDATE PRODUCER (NL-010 封面 lane).
 *
 * This is the private Host worker that produces the cover candidates of an adopted
 * source and publishes them as a review package. It is the **cover branch of the
 * ordinary created-task chain**: it is claimed by the ordinary worker, it settles
 * through the ordinary Job authority, and it writes through the ordinary workflow
 * service. It adds no queue, no Job kind, no table and no public route.
 *
 * **THE ORDER IS THE POINT.** The corrected order of this ticket is:
 *
 * 1. **THE ENTRY AUTHORIZES AND RESERVES** — the ordinary `task.prepare` route
 *    authorizes the task (the shared gate, with the cover stage's own action) and the
 *    reservation writes the durable task input, the Job row and the durable step
 *    attempt in ONE transaction. This module never reserves: it is the worker of an
 *    already reserved task.
 * 2. **THE CLAIM AND THE LEASE ARE ORDINARY** — the ordinary worker claims the Job
 *    from the real `PersistentJobStore` and holds a real lease. Nothing here mints a
 *    lease or a Job.
 * 3. **THE MEDIA IS OUTSIDE THE WRITE TRANSACTION** — the adopted baseline, the real
 *    decode, the real PNG writes and the real file checks happen with NO SQLite write
 *    transaction open. A frame that is extracted is never extracted under the write
 *    lock.
 * 4. **ONE WRITE TRANSACTION SETTLES** — the same transaction re-verifies the exact
 *    Job, the exact lease, the stage authorization and the current adoption, and only
 *    then publishes the candidate set and the review package and settles the attempt
 *    and the Job.
 *
 * **A REFUSAL WRITES NOTHING.** The verification in step 4 happens BEFORE the first
 * write of that transaction, so an invalid or an old attempt leaves no candidate
 * version, no review package, no gate pointer and no event behind. The Job keeps the
 * ordinary failure and cleanup semantics (`CreatedTaskStore.finishFailed`).
 *
 * **WHAT IS NOT LOOSENED.** The ordinary kind derivation, the old Runs, the personal
 * templates and the public refusal of a caller-supplied `cover_binding` are all
 * untouched: this worker only ever sees a task the ordinary gate already accepted.
 */

/** The ports of the producer: the real authorities, never a row read. */
export interface CoverCandidateProducerPorts {
  /** The real task store: the reserved input, the lease and the ordinary settlement. */
  readonly tasks: CreatedTaskStore;
  /** The real task gate: the worker's own stage verification. */
  readonly gate: CreatedTaskGate;
  /** The real product repository: the one write transaction of the settlement. */
  readonly repository: ProductSqliteRepository;
  /** The real workflow service: the durable attempt and the review package. */
  readonly workflow: FixedWorkflowService;
  /** The real revision store: the Job rows, the events and the baseline. */
  readonly revisions: RevisionStore;
  /** The real Job authority: the running Job and the live lease. */
  readonly jobs: CoverProducerJobAuthority;
  /** The real creation store: the geometry of the adopted source. */
  readonly creation: {
    sourceFact(project_id: string, snapshot_id: string): CreatedSourceFact | null;
  };
  /** The real committed snapshot authority: the film's own clips and rights. */
  readonly native: {
    acquireNativeFacts(
      project_id: string,
      transaction_id: string,
      principal_id: string,
    ): Promise<VerifiedNativeFactsLease>;
  };
  /** The real local asset registry: the owner, the trust and the re-hash. */
  readonly resolver: ProjectCoverResolver;
  /**
   * The PRIVATE, EXPLICITLY AUTHORISED WRITE ROOT of the candidate production.
   *
   * It is the root the PNGs of the candidates are written into, and it is NEVER the
   * read root and never a derived fallback: a Host that was not given a writable
   * purpose root has none, and the production refuses itself rather than writing into
   * a root that was never authorised for writing.
   */
  readonly private_candidate_root: string | null;
  /**
   * Whether the candidate production may run at all.
   *
   * `false` stops the production and nothing else: the old receipts, the old candidate
   * sets and the old review packages stay readable, and a new request commits nothing.
   */
  readonly may_produce: boolean;
  /** The clock of the settlement. */
  readonly now?: () => Date;
}

const unavailable = () => new ProductError('CAPABILITY_UNAVAILABLE', 'The cover candidate production is unavailable');

/**
 * THE FROZEN TASK AGAINST THE ADOPTED BASELINE.
 *
 * The task carries the revision, the source and the snapshot it was frozen against,
 * and the baseline carries the adoption the frames are actually taken out of. The two
 * must be the same thing: a task that names another revision, another source or
 * another snapshot is not this task's source, and the candidates would be compiled
 * out of a source the task was never reserved against.
 *
 * The check is asked TWICE — once before the frames are taken and once inside the
 * write transaction — so both drifts are refused: the drift between the RESERVATION
 * and the EXTRACTION, and the drift between the EXTRACTION and the PERSISTENCE.
 */
export function assertCoverTaskBinding(request: TaskPrepare, baseline: CoverAdoptionBaseline): void {
  if (!request || typeof request !== 'object' || !baseline || typeof baseline !== 'object') {
    throw new ProductError('INVALID_REQUEST', 'The cover task names no adopted source.');
  }
  if (request.snapshot_id === null) {
    throw new ProductError('REVISION_CONFLICT', 'The cover task names no snapshot of the adopted source.');
  }
  if (request.snapshot_id !== baseline.snapshot_id) {
    throw new ProductError('REVISION_CONFLICT', 'The cover task names another snapshot than the adopted source.');
  }
  if (request.source_digest !== baseline.source_digest) {
    throw new ProductError('REVISION_CONFLICT', 'The cover task names another source than the adopted source.');
  }
  if (request.base_revision !== baseline.revision) {
    throw new ProductError('REVISION_CONFLICT', 'The cover task names another revision than the adopted source.');
  }
}

/**
 * THE COVER OUTPUT REFUSAL, IF THE CHAIN CARRIES ONE.
 *
 * The refusal itself is what carries the errno underneath it, so the chain is walked
 * for the REFUSAL — not for a code string — and the errno mapping is asked of the
 * refusal that carries it. A refusal that lost its typing on the way here is not
 * found here, and the failure is then settled the ordinary way (see `coverFailureCode`).
 */
function coverOutputRefusal(error: unknown): CoverCandidateError | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 8 && current !== undefined && current !== null; depth += 1) {
    if (current instanceof CoverCandidateError && current.code === 'COVER_OUTPUT_UNAVAILABLE') return current;
    current = (current as {cause?: unknown}).cause;
  }
  return undefined;
}

/**
 * The code a failure is settled with, WITH THE CAUSE THAT ACTUALLY HAPPENED.
 *
 * The cover vocabulary wraps its own refusals, and the wrapper is not the fact: a
 * private candidate directory that could not be used is `COVER_OUTPUT_UNAVAILABLE`,
 * and the errno under that refusal is the fact the retry policy has to answer with.
 *
 * **THE ERRNO DECIDES THE POLICY.** `ENOSPC` and `ENOMEM` are this Host running out
 * of room: the ordinary retry policy may have another try, so the failure is settled
 * as `HOST_RESOURCE_EXHAUSTED` and it is requeued. Every other errno — and a refusal
 * that carries no errno at all — is a path that will fail the same way next time
 * (the directory is not a directory, it is read-only, the permission is missing), so
 * it is settled as `CAPABILITY_UNAVAILABLE` and it is NOT requeued: a retry policy
 * must not keep re-queueing a thing that cannot get better.
 *
 * The code is a PUBLIC code in both cases: the durable settlement of a Job carries a
 * code the wire already allows, and the cover vocabulary's own name stays inside the
 * refusal (and in the cause chain under it).
 */
function coverFailureCode(error: unknown): string {
  // THE REFUSAL, AND THE ERRNO UNDER IT.
  const refusal = coverOutputRefusal(error);
  if (refusal !== undefined) return coverCandidateRefusalCode(refusal);
  const own = error && typeof error === 'object' && 'code' in error ? String(error.code) : 'INTERNAL_ERROR';
  let current: unknown = error;
  for (let depth = 0; depth < 8 && current !== undefined && current !== null; depth += 1) {
    const code = current && typeof current === 'object' && 'code' in current ? String(current.code) : undefined;
    if (code === 'COVER_OUTPUT_UNAVAILABLE') return code;
    current = (current as {cause?: unknown}).cause;
  }
  return own;
}

/**
 * The package identity of one cover review package.
 *
 * It is RUN SCOPED: the review package's own immutable version is keyed by
 * (project, artifact_id, version), and the artifact id IS the package id. A second
 * attempt of the same cover step publishes a DIFFERENT package — a different attempt
 * is a different review — so the package id has to move with the attempt, while the
 * CANDIDATE SET's own row keeps its content derived identity and stays a replay.
 */
export function coverReviewPackageId(candidateSetId: string, runId: string, attempt: number): string {
  const suffix = canonicalDigest({ run_id: runId, attempt }).slice(0, 8);
  const id = `cover_pkg_${candidateSetId}_${suffix}`;
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(id)) throw unavailable();
  return id;
}

/**
 * THE COVER CANDIDATE PRODUCER.
 *
 * It is a `CreatedTaskProcessor`, so the ordinary worker drives it exactly like the
 * ordinary draft and render processors.
 */
export class CreatedCoverCandidateProcessor implements CreatedTaskApplicationProcessor {
  constructor(private readonly ports: CoverCandidateProducerPorts) {}

  #caller(task: TaskReservation) {
    return createTrustedCallerContext({
      principal_id: task.principal_id,
      channel: 'authenticated',
      source: 'driver_relay',
      session_ref: task.job_id,
    });
  }

  #now(): Date {
    return this.ports.now ? this.ports.now() : new Date();
  }

  #checkAbort(signal: AbortSignal): void {
    if (signal.aborted) throw new ProductError('CAPABILITY_UNAVAILABLE', 'The cover candidate production was interrupted');
  }

  /** The durable checkpoint of the attempt, in the live task transaction. */
  #progress(rows: TaskTransactionDb, task: TaskReservation, state: 'pending' | 'running' | 'waiting_user' | 'failed' | 'cancelled', now: Date): void {
    const e = task.request.execution;
    this.ports.repository.joinTaskTransaction(rows, (tx) =>
      this.ports.workflow.recordStepAttemptInTransaction(tx, {
        project_id: task.request.project_id,
        run_id: e.run_id,
        plan_version: 1,
        step_id: e.step_id,
        attempt: e.attempt,
        grant_id: e.authorization_id,
        input_digest: e.input_digest,
        state,
        job_id: task.job_id,
        input_refs: task.request.input_refs,
        observed_at: now.toISOString(),
      }, this.#caller(task)),
    );
  }

  /**
   * THE COVER CANDIDATE PRODUCTION.
   *
   * The three phases are the corrected order of this ticket, and the boundary between
   * them is the point of the whole design: the media happens with no write lock held,
   * and the settlement happens in ONE transaction that re-verifies everything first.
   */
  async execute(task: TaskReservation, lease: TaskLease, signal: AbortSignal): Promise<void> {
    if (!isCoverCandidateProduction(task.request)) throw unavailable();
    // THE PRODUCTION IS AUTHORISED OR IT IS NOT. There is no fallback root: a Host
    // without an explicitly authorised writable purpose root has no production, and a
    // Host whose production is switched off has no production either. The refusal
    // happens before anything is read and before anything is written.
    if (!this.ports.may_produce || this.ports.private_candidate_root === null) throw unavailable();
    const writeRoot = this.ports.private_candidate_root;
    this.#checkAbort(signal);
    const projectId = task.request.project_id;
    const execution = task.request.execution;

    // 1. THE DURABLE RUNNING ATTEMPT. This is the store's own transaction and the
    //    store's own lease check: the attempt may only run while THIS worker holds
    //    THIS lease. The gate re-verifies the stage authorization here.
    this.ports.tasks.withRunningTask(task.job_id, lease, (rows, current, now) => {
      this.ports.gate.assertWorker(rows, current, now);
      this.#progress(rows, current, 'running', now);
    });

    // 2. THE MEDIA, OUTSIDE EVERY WRITE TRANSACTION. The baseline is read from the
    //    real authorities, the frames are really decoded and really written, and the
    //    file checks are real. No SQLite write transaction is open at any point of
    //    this phase.
    const baseline: CoverAdoptionBaseline = readCoverAdoptionBaseline({
      revisions: this.ports.revisions,
      project_id: projectId,
    });
    // THE FROZEN TASK AGAINST THE ADOPTED BASELINE — THE FIRST DRIFT. The frames are
    // about to be taken out of the adopted source, and the task was frozen against a
    // revision, a source and a snapshot. A task that names another one is not this
    // task's source: the drift between the RESERVATION and the EXTRACTION is refused
    // here, before a single frame is taken.
    assertCoverTaskBinding(task.request, baseline);
    const stores: CoverFrameProductionStores = {
      revisions: this.ports.revisions,
      creation: this.ports.creation,
      native: this.ports.native,
    };
    const production: CoverFrameProduction = await produceAdoptedCoverFrames({
      resolver: this.ports.resolver,
      caller: this.#caller(task),
      project_id: projectId,
      stores,
      adopted_baseline: baseline,
      private_candidate_root: writeRoot,
      signal,
    });
    this.#checkAbort(signal);

    // 3. ONE WRITE TRANSACTION: VERIFY, PUBLISH, SETTLE.
    await this.ports.repository.transaction((tx) => {
      const now = this.#now();
      // (a) THE PRODUCER'S OWN AUTHORITY. The exact Job, the exact lease, the stage
      //     authorization and the current adoption, re-checked HERE, in the lock. A
      //     refusal happens before the first write, so it leaves NOTHING behind.
      verifyCoverProducerAuthority({
        tx,
        jobs: this.ports.jobs,
        tasks: this.ports.tasks,
        binding: execution,
        project_id: projectId,
        job_id: task.job_id,
        lease: { owner: lease.owner, attempt: lease.attempt },
        principal_id: task.principal_id,
        now: () => now,
      });
      // (b) THE FROZEN TASK AGAINST THE ADOPTION AS IT IS NOW — THE SECOND DRIFT.
      //     The adoption is read AGAIN in this transaction, and the task's own frozen
      //     revision, source and snapshot must still be that adoption. The drift
      //     between the EXTRACTION and the PERSISTENCE is refused here, before the
      //     first write of this transaction.
      const current: CoverAdoptionBaseline = readCoverAdoptionBaseline({
        revisions: this.ports.revisions,
        project_id: projectId,
      });
      assertCoverTaskBinding(task.request, current);
      // (c) THE PUBLICATION. The candidate set's own immutable row and the review
      //     package are written together, in this transaction, through the existing
      //     private seam. The baseline that is passed here is the one the FRAMES were
      //     taken from, so the publication's own re-read refuses the drift between the
      //     extraction and this write.
      const packageId = coverReviewPackageId(production.candidate_set_id, execution.run_id, execution.attempt);
      publishCoverReviewPackageInScope({
        workflow: this.ports.workflow,
        tx,
        revisions: this.ports.revisions,
        caller: this.#caller(task),
        baseline,
        execution,
        package_id: packageId,
        package_version: COVER_PACKAGE_VERSION,
        quality_digest: canonicalDigest({
          project_id: projectId,
          adopted: production.adopted,
          source_asset_id: production.source_asset_id,
          source_sha256: production.source_sha256,
          frame_indices: production.frame_indices,
          candidate_set: production.digest,
        }),
        chapter_id: null,
        source_shot_ids: [production.visible_clip.clip_id],
        selection_reason: 'The cover candidates of the adopted source of this run.',
        allowed_choices: ['accept', 'changes_requested', 'reject'],
        candidate_set: {
          artifact_id: production.publication.artifact_id,
          version: production.publication.artifact_version,
          digest: production.publication.content_digest,
          content_json: production.publication.content_json,
        },
        created_at: now.toISOString(),
      });
      // (d) THE DURABLE CHECKPOINT. The attempt now waits for the review decision.
      this.ports.workflow.recordStepAttemptInTransaction(tx, {
        project_id: projectId,
        run_id: execution.run_id,
        plan_version: 1,
        step_id: execution.step_id,
        attempt: execution.attempt,
        grant_id: execution.authorization_id,
        input_digest: execution.input_digest,
        state: 'waiting_user',
        job_id: task.job_id,
        input_refs: task.request.input_refs,
        observed_at: now.toISOString(),
      }, this.#caller(task));
      // (e) THE LEASE, RE-CHECKED WITH A FRESH CLOCK. The authority check above used
      //     the clock of the START of this transaction, and that clock is not enough:
      //     the transaction itself takes time, and the settlement is a CAS against the
      //     lease. The lease is therefore asked AGAIN here, with the clock of THIS
      //     moment, and the settlement is made with that same clock. A lease that
      //     expired in between rolls the whole transaction back: the package, the
      //     attempt and the Job are all undone together.
      const settleAt = this.#now();
      if (!this.ports.jobs.holdsLease(task.job_id, {owner: lease.owner, attempt: lease.attempt}, settleAt)) {
        throw new ProductError('REVISION_CONFLICT', 'The cover producer does not hold the running lease.');
      }
      // (f) THE SETTLEMENT. The Job completes and its event is written in the same
      //     transaction as the package it produced.
      const receipt = canonicalJson({
        kind: 'local.cover-candidates@1',
        project_id: projectId,
        run_id: execution.run_id,
        candidate_set_id: production.candidate_set_id,
        package_id: packageId,
        candidate_set_digest: production.digest,
        stage: 'COVER_CANDIDATES',
      });
      if (!this.ports.revisions.completeCallback(
        task.job_id,
        lease.owner,
        lease.attempt,
        'succeeded',
        'known',
        receipt,
        'COVER_CANDIDATES_READY',
        undefined,
        undefined,
        settleAt,
      )) {
        throw new ProductError('REVISION_CONFLICT', 'The cover candidate production lost its lease');
      }
      this.ports.revisions.appendJobEvent(task.job_id, 'succeeded', now.toISOString(), {
        message: 'Cover candidates published for review',
      }, true);
    });
  }

  /**
   * The ordinary failure and cleanup semantics.
   *
   * A resource exhaustion is a requeue (the ordinary retry policy); every other failure
   * is the ordinary failed settlement. A cover production prepares no source, so there
   * is nothing to unwind beyond the Job itself: the candidate PNGs are content
   * addressed and idempotent, so a later legitimate attempt writes the same bytes.
   *
   * **THE ERRNO UNDER THE REFUSAL DECIDES WHICH ONE IT IS.** The private candidate
   * directory failed with a refusal of the cover vocabulary, and the errno under that
   * refusal says whether this Host ran out of room (`ENOSPC`, `ENOMEM` — the ordinary
   * retry policy may have another try, so the Job is requeued) or whether the path
   * simply cannot be used (every other errno, or none at all — it will fail the same
   * way next time, so the Job is settled as failed and is NOT requeued).
   *
   * The durable settlement carries a PUBLIC code in both cases: `HOST_RESOURCE_EXHAUSTED`
   * for the exhausted Host, `CAPABILITY_UNAVAILABLE` for the path this Host cannot use.
   * The cover vocabulary's own name stays inside the refusal and in the cause chain
   * under it; it is not a wire code and it does not become the terminal reason of a Job.
   */
  async failed(task: TaskReservation, lease: TaskLease, error: unknown): Promise<void> {
    const code = coverFailureCode(error);
    if (code === 'HOST_RESOURCE_EXHAUSTED' && this.ports.tasks.retryRecoverable(task.job_id, lease, (rows, current, now) => {
      this.#progress(rows, current, 'pending', now);
    })) return;
    this.ports.tasks.finishFailed(task.job_id, lease, code, (rows, current, state, now) => {
      this.#progress(rows, current, state, now);
    });
  }

  /**
   * The recovery of this processor.
   *
   * The dedicated reaper of the task store owns EVERY created task, and the draft
   * processor's own call already reaps the cover tasks with the same durable rules
   * (the lease check, the checkpoint and the ordinary failure settlement). A second
   * scan of the same rows would be a duplicate of the same query, so this processor
   * does not add one.
   */
  recover(): void {
    // The store's dedicated reaper is shared; see the note above.
  }

  /**
   * A cover production PREPARES NOTHING.
   *
   * The prepared source is the draft's own fact and the draft's own proof; a cover
   * candidate production has no staged source at all, so the store's prepared hook
   * refuses it rather than letting a cover task pretend to have prepared one.
   */
  assertPrepared(
    rows: TaskTransactionDb,
    context: { task: TaskReservation; fact: PreparedTaskFact; proof: unknown; lease: TaskLease; now: Date },
  ): void {
    throw unavailable();
  }
}
