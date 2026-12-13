import type { TaskPrepare } from '../../contracts/agent-driven-types.js';
import type { CreativeProjectAuthority } from './creative-project-authority.js';
import type { CreatedTaskStore, TaskPolicy, TaskReservation } from './created-task-store.js';
import type { ProductSqliteRepository } from './product-sqlite-repository.js';
import { ProductError } from '../creative/trusted-context.js';
import {
  prepareCoverReservationEvidence,
  verifyAdoptedCoverReservation,
  verifyCoverReservation,
  type CoverReservationEvidence,
} from '../media/project-cover-reservation.js';
import type { CoverAdoptionBaseline } from '../media/project-cover-adoption-authority.js';

/**
 * THE HOST-PRIVATE COVER RESERVATION (NL-010 报告 §5 的第 2 与第 3 项).
 *
 * This is the **branch** the cover takes, and it is private to the Host: no public route
 * and no workbench route calls it, the public `task.prepare` entry still refuses a
 * caller that brings a `cover_binding` of its own, and the generic guard is unchanged.
 * The route and the guard are the later ticket's business (§5 的第 5 与第 6 项); what is
 * settled here is the transaction:
 *
 * - the **historical replay is looked up FIRST**, after the scope is authenticated and
 *   BEFORE the media pre-read: the receipt of the cover operation is found by the
 *   ORIGINAL request digest and by the same owner and scope the write lock uses. The
 *   pre-read is evidence, and evidence must never stand between a caller and the
 *   receipt that already answers it — a reservation that was already made replays
 *   even when the candidate set cannot be read back any more;
 * - the **evidence** is prepared OUTSIDE the write lock, and only on a miss: the run's
 *   own cover gate, the package it names and the candidate set that package names,
 *   with the media bytes read back and re-hashed. The pre-read is evidence, never
 *   authority: it decides nothing, and the write lock is never held across a disk read;
 * - the **verification and the derivation** happen INSIDE the write lock, in the same
 *   `BEGIN IMMEDIATE` transaction that writes the task input: the current package
 *   pointer, the accepted package, the trusted decision, the adopted draft and the
 *   candidate set's own immutable artifact version are all read again there. The
 *   receipt is recalled AGAIN in that transaction, so a concurrent submission of the
 *   same key cannot slip between the pre-read and the write.
 *
 * A dedicated cover reservation writes a cover binding or it writes nothing: a run
 * with no accepted cover, or a Host that may not issue one, is refused with zero Job,
 * zero idempotency key and zero execution attempt.
 *
 * The caller supplies the request, the principal and the job policy; the Host supplies
 * everything else. Nothing here is reachable from a request.
 */
export interface CoverReservationOutcome {
  readonly task: TaskReservation;
  readonly replayed: boolean;
}

/**
 * Reserve one task that carries the run's accepted cover.
 *
 * The write switch stops the DERIVATION: with the switch off, a dedicated cover
 * reservation is refused and writes nothing — the ordinary, no-cover reservation is a
 * different operation and is not touched by that.
 */
export async function reserveProjectCoverTask(input: {
  readonly tasks: CreatedTaskStore;
  readonly repository: ProductSqliteRepository;
  readonly authority: CreativeProjectAuthority;
  readonly request: TaskPrepare;
  readonly principal_id: string;
  readonly policy: TaskPolicy;
  /** The private root the compiled cover candidates live in. */
  readonly private_candidate_root: string;
  /** Whether the Host may DERIVE a new cover binding. */
  readonly may_issue: boolean;
}): Promise<CoverReservationOutcome> {
  const request = input.request;
  // 1. THE HISTORICAL EXACT REPLAY, BEFORE THE MEDIA PRE-READ. The scope is
  //    authenticated first, then the receipt of the cover operation is looked up by
  //    the ORIGINAL request digest with the same owner and scope the write lock uses.
  const replay = input.tasks.recallCover(request, input.principal_id);
  if (replay !== null) return { task: replay.task, replayed: true };
  // 2. THE MEDIA PRE-READ, ONLY ON A MISS. It is evidence, never authority.
  const evidence: CoverReservationEvidence = await prepareCoverReservationEvidence({
    repository: input.repository,
    project_id: request.project_id,
    run_id: request.execution.run_id,
    private_candidate_root: input.private_candidate_root,
    may_issue: input.may_issue,
  });
  // 3. THE WRITE LOCK: the receipt is recalled again inside the transaction, the cover
  //    is derived there and the task input is written with it.
  return input.tasks.reserveCover({
    request,
    principal_id: input.principal_id,
    policy: input.policy,
    evidence,
    verify: (rows, context) => input.repository.joinTaskTransaction((rows), (tx) =>
      verifyCoverReservation({
        authority: input.authority,
        tx,
        request: context.request,
        principal_id: context.principal_id,
        evidence: context.evidence,
      })),
  });
}

/**
 * The DEDICATED cover reservation, against a REAL adoption.
 *
 * It is the entry the later dedicated route and worker will call, and it is the one the
 * adopted-authority contract was written for:
 *
 * - the **historical exact replay** is looked up FIRST and it answers with the STORED
 *   Job only: a request that carries a cover binding of its own is refused before any
 *   receipt is read, and a request that has already been made replays even when the
 *   candidate set cannot be read back any more;
 * - the **exact snapshot** the request names is then required: a dedicated creation is
 *   made against ONE adoption, and a request that names none is refused before the
 *   media pre-read — zero reads, zero writes. The exact match against the adoption that
 *   is CURRENT is proved inside the write lock, where the adoption is read again;
 * - the **evidence** is prepared OUTSIDE the write lock, and only on a miss: the run's
 *   own cover gate, the package it names and the candidate set that package names,
 *   with the media bytes read back and re-hashed;
 * - the **verification** happens INSIDE the write lock: the §2 verification AND the
 *   adopted authority — the adoption is read again there, the producer's lineage must
 *   be this Run's, and the package's `output_digest` must be the promise of that
 *   adoption.
 *
 * The baseline is the caller's, and it was proved OUTSIDE the lock: the file and the
 * media verification never happen under the write lock.
 */
export async function reserveAdoptedProjectCoverTask(input: {
  readonly tasks: CreatedTaskStore;
  readonly repository: ProductSqliteRepository;
  readonly authority: CreativeProjectAuthority;
  readonly request: TaskPrepare;
  readonly principal_id: string;
  readonly policy: TaskPolicy;
  /** The private root the compiled cover candidates live in. */
  readonly private_candidate_root: string;
  /** Whether the Host may DERIVE a new cover binding. */
  readonly may_issue: boolean;
  /** The baseline that was proved OUTSIDE the write lock. */
  readonly adopted_baseline: CoverAdoptionBaseline;
}): Promise<CoverReservationOutcome> {
  const request = input.request;
  // 1. THE HISTORICAL EXACT REPLAY, BEFORE THE MEDIA PRE-READ.
  const replay = input.tasks.recallCover(request, input.principal_id);
  if (replay !== null) return { task: replay.task, replayed: true };
  // 2. THE EXACT SNAPSHOT THE REQUEST NAMES. A dedicated creation is made against ONE
  //    adoption, and it NAMES it: a request that names no snapshot at all is not a
  //    request for this adoption, and it is refused here — before the media pre-read,
  //    before the write lock, so nothing is read and nothing is written. The exact
  //    match against the CURRENT adoption is proved inside the write lock, where the
  //    adoption is read again (the drift is refused there, not here).
  if (request.snapshot_id === null) {
    throw new ProductError('INVALID_REQUEST', 'The dedicated cover creation names no snapshot.');
  }
  // 3. THE MEDIA PRE-READ, ONLY ON A MISS. It is evidence, never authority.
  const evidence: CoverReservationEvidence = await prepareCoverReservationEvidence({
    repository: input.repository,
    project_id: request.project_id,
    run_id: request.execution.run_id,
    private_candidate_root: input.private_candidate_root,
    may_issue: input.may_issue,
  });
  // 4. THE WRITE LOCK: the receipt is recalled again inside the transaction, the cover
  //    is derived there and the task input is written with it.
  return input.tasks.reserveCover({
    request,
    principal_id: input.principal_id,
    policy: input.policy,
    evidence,
    verify: (rows, context) => input.repository.joinTaskTransaction((rows), (tx) =>
      verifyAdoptedCoverReservation({
        authority: input.authority,
        tx,
        request: context.request,
        principal_id: context.principal_id,
        evidence: context.evidence,
        adopted_baseline: input.adopted_baseline,
      })),
  });
}
