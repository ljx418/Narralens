import type { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { HttpError } from '../api-error.js';
import { OperationIdempotencyStore } from '../projects/operation-idempotency-store.js';
import type { RevisionStore } from '../projects/revision-store.js';
import {
  NarrationProviderError, type NarrationClaim, type NarrationClaimOptions, type NarrationClaimRelease,
  type NarrationSubmissionIntent, type NarrationSubmissionLedger, type NarrationSubmissionReceipt,
} from './narration-provider.js';

/** PRIVATE CANDIDATE. The durable submission ledger for narration adapters.
 *
 * MAIN ruled that this seam uses the existing `RevisionStore` and
 * `OperationIdempotencyStore`: no new database, no new table, no second state
 * machine. Both records live in the one `operation_idempotency` table, under two
 * namespaced operation kinds, keyed by the stable production work unit:
 *
 *   (project_id, 'agent.v1:narration.submission.intent',  work_unit_id)
 *   (project_id, 'agent.v1:narration.submission.receipt', work_unit_id)
 *
 * The intent row is the exclusive claim: `RevisionStore.atomic` opens
 * `BEGIN IMMEDIATE`, so the read-then-insert below is serialised across
 * connections and only one caller is ever told `claimed`. A loser is told
 * `held`, `replay` or `conflict` and must not POST. The receipt row is written
 * only after the claim exists and matches, and never replaces a recorded
 * result.
 *
 * Only recovery facts and digests are stored. The narration text stays in the
 * private attempt artefact, which is what makes a submission reproducible
 * without copying private content into the shared database. */

export const NARRATION_INTENT_OPERATION_KIND = 'agent.v1:narration.submission.intent';
export const NARRATION_RECEIPT_OPERATION_KIND = 'agent.v1:narration.submission.receipt';

/** Same shape the Host already uses for idempotency keys: path-safe, no whitespace. */
const WORK_UNIT_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const DIGEST = /^[a-f0-9]{64}$/;
const SAFE_TOKEN = /^[A-Za-z0-9._:-]{1,128}$/;

export interface NarrationLedgerOptions {
  /** The already open project database. An in-memory one cannot be durable. */
  readonly revisions: RevisionStore;
  /** Trusted project context supplied by the caller. It is never derived from the
   * narration request, which is what keeps two projects isolated for the same
   * work unit id. */
  readonly project_id: string;
  readonly now?: () => Date;
}

function assertWorkUnitId(value: unknown): string {
  if (typeof value !== 'string' || !WORK_UNIT_ID.test(value)) {
    throw new NarrationProviderError('NARRATION_CONFIG_INVALID', 'work_unit_id must be 1-128 path-safe characters.');
  }
  return value;
}

function assertIntentShape(intent: NarrationSubmissionIntent): void {
  const bad = (): never => { throw new NarrationProviderError('NARRATION_LEDGER_RECORD_INVALID', 'The submission intent is not a complete intent record.'); };
  if (!intent || typeof intent !== 'object' || intent.format !== 'narralens.narration-submission-intent@1') bad();
  assertWorkUnitId(intent.work_unit_id);
  for (const value of [intent.provider, intent.voice_id, intent.model_revision, intent.workflow_version]) {
    if (typeof value !== 'string' || !SAFE_TOKEN.test(value)) bad();
  }
  for (const value of [intent.request_sha256, intent.voice_reference_sha256, intent.workflow_sha256]) {
    if (typeof value !== 'string' || !DIGEST.test(value)) bad();
  }
}

function assertReceiptShape(receipt: NarrationSubmissionReceipt): void {
  const bad = (): never => { throw new NarrationProviderError('NARRATION_LEDGER_RECORD_INVALID', 'The submission receipt is not a complete receipt record.'); };
  if (!receipt || typeof receipt !== 'object' || receipt.format !== 'narralens.narration-submission-receipt@1') bad();
  assertWorkUnitId(receipt.work_unit_id);
  if (typeof receipt.request_sha256 !== 'string' || !DIGEST.test(receipt.request_sha256)) bad();
  for (const value of [receipt.task_id, receipt.prompt_id, receipt.accepted_status]) {
    if (typeof value !== 'string' || !SAFE_TOKEN.test(value)) bad();
  }
  if (receipt.accepted_at !== null && typeof receipt.accepted_at !== 'string') bad();
}

function readIntent(responseJson: string, workUnitId: string, requestDigest: string): NarrationSubmissionIntent {
  let parsed: unknown;
  try { parsed = JSON.parse(responseJson); } catch { parsed = null; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new NarrationProviderError('NARRATION_LEDGER_RECORD_INVALID', 'The recorded submission intent cannot be read; no submission will be issued.');
  }
  const intent = parsed as NarrationSubmissionIntent;
  assertIntentShape(intent);
  if (intent.work_unit_id !== workUnitId || intent.request_sha256 !== requestDigest) {
    throw new NarrationProviderError('NARRATION_LEDGER_RECORD_INVALID', 'The recorded submission intent does not belong to this work unit; no submission will be issued.');
  }
  return intent;
}

function readReceipt(responseJson: string, workUnitId: string, requestDigest: string): NarrationSubmissionReceipt {
  let parsed: unknown;
  try { parsed = JSON.parse(responseJson); } catch { parsed = null; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new NarrationProviderError('NARRATION_LEDGER_RECORD_INVALID', 'The recorded submission receipt cannot be read; the recorded result is never replaced.');
  }
  const receipt = parsed as NarrationSubmissionReceipt;
  assertReceiptShape(receipt);
  if (receipt.work_unit_id !== workUnitId || receipt.request_sha256 !== requestDigest) {
    throw new NarrationProviderError('NARRATION_LEDGER_RECORD_INVALID', 'The recorded submission receipt does not belong to this work unit.');
  }
  return receipt;
}

function sameReceipt(left: NarrationSubmissionReceipt, right: NarrationSubmissionReceipt): boolean {
  return left.format === right.format && left.work_unit_id === right.work_unit_id
    && left.request_sha256 === right.request_sha256 && left.task_id === right.task_id
    && left.prompt_id === right.prompt_id && left.accepted_status === right.accepted_status
    && left.accepted_at === right.accepted_at;
}

function isKeyConflict(error: unknown): boolean {
  return error instanceof HttpError && error.code === 'IDEMPOTENCY_KEY_CONFLICT';
}

function isBusy(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  const message = error instanceof Error ? error.message : '';
  return code === 'ERR_SQLITE_ERROR' && /busy|locked/i.test(message);
}

/** Every ledger failure leaves the caller with a controlled refusal, so the caller
 * never has to guess whether an unknown error happened before or after a submission.
 *
 * `escape` names the one failure that is NOT a ledger fault: the caller's own
 * authorization refusal, raised inside the claim transaction. Relabelling it as
 * `NARRATION_LEDGER_UNAVAILABLE` would tell the caller to reconcile a ledger it never
 * reached, and would hide the fact that nothing was recorded. */
function guardLedger<T>(operation: () => T, escape?: (error: unknown) => boolean): T {
  try {
    return operation();
  } catch (error) {
    if (error instanceof NarrationProviderError) throw error;
    if (escape?.(error)) throw error;
    if (isBusy(error)) {
      throw new NarrationProviderError('NARRATION_LEDGER_BUSY', 'The submission ledger is busy; this caller did not claim the work unit and must not submit.', { cause: error });
    }
    throw new NarrationProviderError('NARRATION_LEDGER_UNAVAILABLE', 'The submission ledger could not answer; this caller must not submit.', { cause: error });
  }
}

export class NarrationSubmissionLedgerStore implements NarrationSubmissionLedger {
  readonly durability = 'durable' as const;
  readonly #revisions: RevisionStore;
  readonly #operations: OperationIdempotencyStore;
  readonly #projectId: string;
  readonly #now: () => Date;

  constructor(options: NarrationLedgerOptions) {
    if (!options || typeof options !== 'object' || !options.revisions) {
      throw new NarrationProviderError('NARRATION_LEDGER_REQUIRED', 'A project RevisionStore is required to build the narration submission ledger.');
    }
    if (typeof options.project_id !== 'string' || !options.project_id.trim()) {
      throw new NarrationProviderError('NARRATION_LEDGER_REQUIRED', 'A trusted project id is required to build the narration submission ledger.');
    }
    if (options.revisions.databasePath === ':memory:') {
      throw new NarrationProviderError('NARRATION_LEDGER_NOT_DURABLE', 'An in-memory database loses every claim on exit; it cannot back a durable submission ledger.');
    }
    this.#revisions = options.revisions;
    this.#projectId = options.project_id;
    this.#now = options.now ?? (() => new Date());
    // The authority creates its own table on construction; a locked database at
    // that moment is a controlled refusal too, never a raw driver error.
    this.#operations = this.#run(() => options.revisions.compose((db: DatabaseSync) => new OperationIdempotencyStore(db)));
  }

  claimIntent(intent: NarrationSubmissionIntent, options?: NarrationClaimOptions): NarrationClaim {
    const workUnitId = assertWorkUnitId(intent?.work_unit_id);
    assertIntentShape(intent);
    // The caller's own authorization failure, remembered by identity so it can be told
    // apart from a ledger fault after the transaction has rolled back.
    let authorizationFailure: unknown;
    return guardLedger(() => this.#revisions.atomic(() => {
      const found = this.#operations.recall(this.#projectId, NARRATION_INTENT_OPERATION_KIND, workUnitId);
      if (found === undefined) {
        // A recorded result without its claim is never a reason to submit again.
        if (this.#operations.recall(this.#projectId, NARRATION_RECEIPT_OPERATION_KIND, workUnitId) !== undefined) {
          throw new NarrationProviderError('NARRATION_LEDGER_RECORD_INVALID', 'This work unit has a recorded result without a recorded claim; no submission will be issued.');
        }
        // The write lock is held now, which is the first moment at which this call is
        // really about to own a submission. Waiting for that lock can outlive the
        // caller's authority, so the authority is re-proved here and not before.
        if (options?.assertAuthorized !== undefined) {
          try { options.assertAuthorized(); } catch (error) { authorizationFailure = error; throw error; }
        }
        const credential = randomUUID();
        this.#operations.record({
          projectId: this.#projectId, operationKind: NARRATION_INTENT_OPERATION_KIND, idempotencyKey: workUnitId,
          requestDigest: intent.request_sha256, response: intent, transactionId: credential, now: this.#now(),
        });
        return { outcome: 'claimed', intent, claim_credential: credential };
      }
      try {
        this.#operations.assertSameRequest(found, intent.request_sha256, NARRATION_INTENT_OPERATION_KIND, this.#projectId);
      } catch (error) {
        if (isKeyConflict(error)) return { outcome: 'conflict' };
        throw error;
      }
      const recorded = readIntent(found.response_json, workUnitId, found.request_digest);
      const settled = this.#operations.recall(this.#projectId, NARRATION_RECEIPT_OPERATION_KIND, workUnitId);
      if (settled === undefined) return { outcome: 'held', intent: recorded };
      if (settled.request_digest !== found.request_digest) {
        throw new NarrationProviderError('NARRATION_LEDGER_RECORD_INVALID', 'The recorded result belongs to a different request than the recorded claim.');
      }
      return { outcome: 'replay', intent: recorded, receipt: readReceipt(settled.response_json, workUnitId, settled.request_digest) };
    }), (error) => authorizationFailure !== undefined && error === authorizationFailure);
  }

  recordReceipt(receipt: NarrationSubmissionReceipt): void {
    const workUnitId = assertWorkUnitId(receipt?.work_unit_id);
    assertReceiptShape(receipt);
    this.#run(() => this.#revisions.atomic(() => {
      const claim = this.#operations.recall(this.#projectId, NARRATION_INTENT_OPERATION_KIND, workUnitId);
      if (claim === undefined) {
        throw new NarrationProviderError('NARRATION_SUBMISSION_NOT_CLAIMED', 'No recorded claim exists for this work unit, so no result can be attached to it.');
      }
      if (claim.request_digest !== receipt.request_sha256) {
        throw new NarrationProviderError('NARRATION_RECEIPT_MISMATCH', 'The result does not belong to the request this work unit was claimed for.');
      }
      const found = this.#operations.recall(this.#projectId, NARRATION_RECEIPT_OPERATION_KIND, workUnitId);
      if (found !== undefined) {
        const recorded = readReceipt(found.response_json, workUnitId, found.request_digest);
        if (found.request_digest !== receipt.request_sha256 || !sameReceipt(recorded, receipt)) {
          throw new NarrationProviderError('NARRATION_SUBMISSION_ALREADY_SETTLED', 'A different accepted task is already recorded for this work unit; the recorded result is never replaced.');
        }
        return;
      }
      this.#operations.record({
        projectId: this.#projectId, operationKind: NARRATION_RECEIPT_OPERATION_KIND, idempotencyKey: workUnitId,
        requestDigest: receipt.request_sha256, response: receipt, now: this.#now(),
      });
    }));
  }

  /**
   * Retracts ONE claim: the one this call created and proved was never submitted.
   *
   * It is a compare-and-delete inside a single transaction, and every condition is a
   * fact this call already holds:
   *
   * - the claim must still carry exactly the credential this call was handed, so a claim
   *   taken by another call, an earlier process or an older release is never touched;
   * - the recorded request must be the request this call is retracting;
   * - no result may be recorded for the work unit, so an accepted task or an unknown
   *   outcome is never erased.
   *
   * It answers `true` only when the row it removed was that row. A ledger that cannot
   * prove all of this must not offer the seam at all.
   */
  releaseClaim(input: NarrationClaimRelease): boolean {
    const workUnitId = assertWorkUnitId(input?.work_unit_id);
    if (typeof input.request_sha256 !== 'string' || !DIGEST.test(input.request_sha256)) {
      throw new NarrationProviderError('NARRATION_LEDGER_RECORD_INVALID', 'A retracted claim must name the request digest it was taken for.');
    }
    if (typeof input.claim_credential !== 'string' || !input.claim_credential) {
      throw new NarrationProviderError('NARRATION_CONFIG_INVALID', 'A retracted claim must carry the credential of the call that created it.');
    }
    return this.#run(() => this.#revisions.atomic(() => this.#revisions.compose((db: DatabaseSync): boolean => {
      const claim = this.#operations.recall(this.#projectId, NARRATION_INTENT_OPERATION_KIND, workUnitId);
      if (claim === undefined) return false;
      if (claim.request_digest !== input.request_sha256) return false;
      // An empty recorded credential is a claim this seam cannot attribute to anyone.
      if (!claim.transaction_id || claim.transaction_id !== input.claim_credential) return false;
      if (this.#operations.recall(this.#projectId, NARRATION_RECEIPT_OPERATION_KIND, workUnitId) !== undefined) return false;
      const removed = db.prepare(
        'DELETE FROM operation_idempotency WHERE project_id=? AND operation_kind=? AND idempotency_key=? AND request_digest=? AND transaction_id=?',
      ).run(this.#projectId, NARRATION_INTENT_OPERATION_KIND, workUnitId, input.request_sha256, input.claim_credential);
      return Number(removed.changes) === 1;
    })));
  }

  /** Every ledger failure leaves the caller with a controlled refusal, so the
   * adapter never has to guess whether an unknown error happened before or
   * after a submission. */
  #run<T>(operation: () => T): T { return guardLedger(operation); }
}

/** What the durable record already holds for one work unit. */
export type NarrationLedgerState = 'unrecorded' | 'awaiting_receipt' | 'accepted';

export interface NarrationLedgerStatus {
  readonly state: NarrationLedgerState;
  /** The digest of the request the claim was taken for, or `null` when nothing is
   * recorded. It is never the request itself and never leaves the Host. */
  readonly request_sha256: string | null;
}

/**
 * The same read-only view, plus the immutable intent the claim was taken for.
 *
 * The intent is Host-internal evidence: it is what lets the Host prove that a recorded
 * request and a *current* text are the same request under the *recorded* binding, so a
 * changed voice can be told apart from a different sentence. It never leaves the Host.
 */
export interface NarrationLedgerRecord extends NarrationLedgerStatus {
  readonly intent: NarrationSubmissionIntent | null;
}

export interface NarrationLedgerReadOptions {
  /** The already open project database. */
  readonly revisions: RevisionStore;
  /** Trusted project context, never taken from a request. */
  readonly project_id: string;
  readonly work_unit_id: string;
}

interface StoredRow { readonly request_digest: string; readonly response_json: string }

/**
 * The READ-ONLY view of one work unit's submission record.
 *
 * This is the reconciliation seam: it answers what the durable ledger already holds so
 * an operator whose browser lost the answer can be told the truth without anything being
 * submitted, written or repaired. It therefore:
 *
 * - never constructs `NarrationSubmissionLedgerStore` or `OperationIdempotencyStore`
 *   (both create their table on construction, which is a write);
 * - never opens `BEGIN IMMEDIATE` (that takes the write lock); it reads inside one
 *   deferred transaction so the intent and the receipt are seen in the SAME view;
 * - never returns narration content, a binding or an upstream identifier — only the
 *   state, plus the claim's request digest for the Host's own use.
 *
 * `unrecorded` is positive evidence that nothing was submitted for this work unit: the
 * claim is taken before the POST and is durable, so no claim means no submission.
 * `awaiting_receipt` is the window in which a submission may or may not have been
 * accepted upstream, and `accepted` means an attributable task is recorded.
 */
export function readNarrationSubmissionState(options: NarrationLedgerReadOptions): NarrationLedgerStatus {
  const record = readNarrationSubmissionRecord(options);
  return { state: record.state, request_sha256: record.request_sha256 };
}

/** The same read-only view, with the recorded intent. Same guarantees: no write, no
 * write lock, one view for the intent and the receipt. */
export function readNarrationSubmissionRecord(options: NarrationLedgerReadOptions): NarrationLedgerRecord {
  if (!options || typeof options !== 'object' || !options.revisions) {
    throw new NarrationProviderError('NARRATION_LEDGER_REQUIRED', 'A project RevisionStore is required to read the narration submission ledger.');
  }
  if (typeof options.project_id !== 'string' || !options.project_id.trim()) {
    throw new NarrationProviderError('NARRATION_LEDGER_REQUIRED', 'A trusted project id is required to read the narration submission ledger.');
  }
  const workUnitId = assertWorkUnitId(options.work_unit_id);
  return guardLedger(() => options.revisions.compose((db: DatabaseSync): NarrationLedgerRecord => {
    const table = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='operation_idempotency'").get();
    // Without the table no claim can exist, so nothing was ever submitted for this key.
    if (table === undefined) return { state: 'unrecorded', request_sha256: null, intent: null };
    const read = (kind: string): StoredRow | undefined => {
      const row = db.prepare(
        'SELECT request_digest, response_json FROM operation_idempotency WHERE project_id=? AND operation_kind=? AND idempotency_key=?',
      ).get(options.project_id, kind, workUnitId) as { request_digest?: unknown; response_json?: unknown } | undefined;
      if (row === undefined) return undefined;
      return { request_digest: String(row.request_digest), response_json: String(row.response_json) };
    };
    // One deferred transaction: intent and receipt are read in the same view, so a
    // receipt written between two separate reads can never be missed. `BEGIN` fails
    // inside a caller's transaction, which already provides that view.
    let opened = false;
    try { db.exec('BEGIN'); opened = true; } catch { opened = false; }
    let intent: StoredRow | undefined, receipt: StoredRow | undefined;
    try {
      intent = read(NARRATION_INTENT_OPERATION_KIND);
      receipt = read(NARRATION_RECEIPT_OPERATION_KIND);
    } catch (error) {
      if (opened) { try { db.exec('ROLLBACK'); } catch { /* the read never wrote */ } }
      throw error;
    }
    if (opened) { try { db.exec('COMMIT'); } catch { /* a read-only transaction */ } }
    if (intent === undefined) {
      // A recorded result without its claim is never reported as "nothing recorded":
      // that would invite a second submission for a work unit that has one.
      if (receipt !== undefined) {
        throw new NarrationProviderError('NARRATION_LEDGER_RECORD_INVALID', 'This work unit has a recorded result without a recorded claim; the record cannot be reconciled.');
      }
      return { state: 'unrecorded', request_sha256: null, intent: null };
    }
    // Both records must still be the ones this work unit and this claim describe.
    const recordedIntent = readIntent(intent.response_json, workUnitId, intent.request_digest);
    if (receipt === undefined) {
      return { state: 'awaiting_receipt', request_sha256: intent.request_digest, intent: recordedIntent };
    }
    if (receipt.request_digest !== intent.request_digest) {
      throw new NarrationProviderError('NARRATION_LEDGER_RECORD_INVALID', 'The recorded result belongs to a different request than the recorded claim.');
    }
    readReceipt(receipt.response_json, workUnitId, receipt.request_digest);
    return { state: 'accepted', request_sha256: intent.request_digest, intent: recordedIntent };
  }));
}
