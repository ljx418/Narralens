import { randomUUID } from 'node:crypto';
import { link, lstat, mkdir, open, readFile, realpath, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import type { RevisionStore } from '../projects/revision-store.js';
import { narrationRequestDigest, synthesizeDraqivaNarration, type DraqivaNarrationConfig } from './draqiva-narration.js';
import { NarrationSubmissionLedgerStore, readNarrationSubmissionRecord } from './narration-ledger.js';
import {
  NARRATION_CANDIDATE_DIRECTORY, NarrationCandidatePathError,
  narrationCandidateDirectory, narrationCandidateRelativePath,
} from './narration-candidate-path.js';

/** Kept on this module's own surface for existing readers; the one definition lives in
 * the scope predicate module. */
export { NARRATION_CANDIDATE_DIRECTORY };
import { NarrationProviderError, sha256Hex, type NarrationSynthesisReceipt } from './narration-provider.js';

/** PRIVATE CANDIDATE. One narration candidate inside an owned project.
 *
 * The Host owns every fact this module uses: the project and the work unit come from
 * the trusted UI delegate, the provider address / voice / purpose / model revision come
 * from the Host's own start-up configuration, and the publication target is the
 * configured local-asset source root. Nothing in a request may name a path, a service
 * address or a voice.
 *
 * A candidate is only ever a *candidate*: the published WAV lands in the Host's own
 * reserved directory inside the configured source root, where the existing workbench
 * local-material entry can enumerate it and the operator can confirm the import. This
 * module never registers an asset, never edits a brief and never adopts anything. */

/** The upstream script bound (`Draqiva/app/text.py`); the Host refuses earlier, before
 * any attempt directory or provider read. */
export const NARRATION_CANDIDATE_MAX_TEXT = 6000;
/** Keeps the whole RPC envelope far below the Gateway's own 64 KiB body bound. */
export const NARRATION_CANDIDATE_MAX_TEXT_BYTES = 24_000;

const WORK_UNIT_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
/** The bounded wait of one call. It never widens a transport timeout: an unsettled task
 * answers `pending` and the SAME work unit is resumed later. */
export const NARRATION_CANDIDATE_DEFAULT_WAIT_MS = 20_000;
export const NARRATION_CANDIDATE_DEFAULT_POLL_MS = 1_000;

export type NarrationCandidateRefusal =
  | 'INVALID_REQUEST'
  | 'NOT_FOUND'
  | 'IDEMPOTENCY_CONFLICT'
  | 'CAPABILITY_UNAVAILABLE'
  | 'PROVIDER_RESULT_UNKNOWN'
  | 'HOST_RESOURCE_EXHAUSTED';

/** One narration candidate the operator may confirm through the existing local-material
 * entry. It carries a relative path, a duration, digests and the synthetic marker, and
 * nothing else: no absolute path, no reference sample, no credential, no upstream text. */
export interface NarrationCandidateAnswer {
  readonly format: 'narralens.narration-candidate@1';
  readonly project_id: string;
  readonly work_unit_id: string;
  readonly state: 'ready' | 'pending';
  readonly request_sha256: string;
  /** `null` while the task is still running: the submission in flight may be the first
   * one or a resumed one, and nothing is published yet. */
  readonly replayed_submission: boolean | null;
  readonly human_voice_quality_accepted: false;
  readonly candidate: {
    readonly relative_path: string;
    readonly sha256: string;
    readonly bytes: number;
    readonly duration_seconds: number;
    readonly kind: 'audio';
    readonly recording_origin: 'synthetic';
  } | null;
  readonly next_action: 'confirm_import' | 'resume_same_work_unit';
}

export interface NarrationCandidateInput {
  /** The already open project database. */
  readonly revisions: RevisionStore;
  /** The trusted project of the UI delegate. Never taken from a request. */
  readonly projectId: string;
  readonly workUnitId: string;
  readonly text: string;
  /** Host start-up configuration only. */
  readonly config: DraqivaNarrationConfig;
  /** The Host's private labour directory; attempts are never written into the source root. */
  readonly attemptRoot: string;
  /** The configured local-asset source root the candidate is published into. */
  readonly sourceRoot: string;
  readonly waitBudgetMs?: number;
  readonly pollIntervalMs?: number;
  readonly signal?: AbortSignal;
  /** Re-checks the caller's current authorization — the session AND the project — at the
   * irreversible points: right before the durable claim that gates the upstream
   * submission, before anything is created in the source root, and immediately before the
   * final link that publishes the candidate. A throw stops the operation; at the claim
   * nothing has been submitted, and after it the submitted task keeps its recorded
   * receipt and nothing is published. */
  readonly authorize?: (phase: 'submission' | 'publication' | 'link') => void;
}

/** The closed wire code one provider refusal answers with. The public message is the
 * Host's own: no upstream text, no private path and no reference sample ever leaves. */
export function narrationCandidateRefusal(error: unknown): NarrationCandidateRefusal {
  if (!(error instanceof NarrationProviderError)) return 'CAPABILITY_UNAVAILABLE';
  switch (error.code) {
    case 'NARRATION_SUBMISSION_OUTCOME_UNKNOWN':
      return 'PROVIDER_RESULT_UNKNOWN';
    case 'NARRATION_SUBMISSION_KEY_CONFLICT':
    case 'NARRATION_REPLAY_VOICE_CHANGED':
    case 'NARRATION_REPLAY_BINDING_CHANGED':
    case 'NARRATION_SUBMISSION_ALREADY_SETTLED':
      return 'IDEMPOTENCY_CONFLICT';
    case 'NARRATION_LEDGER_BUSY':
      return 'HOST_RESOURCE_EXHAUSTED';
    case 'NARRATION_CONFIG_INVALID':
    case 'NARRATION_REQUEST_INVALID':
    case 'NARRATION_ATTEMPT_EXISTS':
    case 'NARRATION_RESPONSE_INVALID':
    case 'NARRATION_RESULT_INVALID':
    case 'NARRATION_TASK_STATUS_UNSUPPORTED':
    case 'NARRATION_TASK_ATTRIBUTION_MISMATCH':
    case 'NARRATION_AUDIO_INVALID':
    case 'NARRATION_AUDIO_MISMATCH':
    case 'NARRATION_RECEIPT_MISMATCH':
    case 'NARRATION_SUBMISSION_NOT_CLAIMED':
    case 'NARRATION_LEDGER_RECORD_INVALID':
      return 'INVALID_REQUEST';
    default:
      return 'CAPABILITY_UNAVAILABLE';
  }
}

/**
 * The closed set of safe reasons a refusal may carry.
 *
 * A reason is a token of the Host's own vocabulary: it says which part of the chain
 * refused — the operation is not configured, the voice service could not be reached,
 * the authorization or the binding does not match, the recorded task is terminally
 * finished, the candidate could not be published, the request itself was refused, the
 * ledger could not answer, or the submission outcome is unknown. It never quotes an
 * upstream message, never names a path and never repeats the narration text.
 */
export type NarrationCandidateReason =
  | 'operation_not_configured'
  | 'service_unreachable'
  | 'authorization_or_binding_refused'
  | 'recorded_task_terminal'
  /** A recorded task exists, but the service cannot be asked about it right now. This
   * proves nothing about the task, so it is never a terminal state. */
  | 'recorded_task_unqueryable'
  /** The work unit already belongs to a different request, and the recorded request could
   * not be proved to be this same sentence under the recorded binding. */
  | 'recorded_request_conflict'
  | 'candidate_publication_refused'
  | 'request_refused'
  | 'ledger_unavailable'
  | 'outcome_unknown';

/** The safe reason of one provider refusal. Unknown input is never an invitation. */
export function narrationCandidateReason(error: unknown): NarrationCandidateReason {
  if (!(error instanceof NarrationProviderError)) return 'outcome_unknown';
  switch (error.code) {
    case 'NARRATION_SERVICE_UNREACHABLE':
    case 'NARRATION_SERVICE_UNHEALTHY':
      return 'service_unreachable';
    case 'NARRATION_VOICE_NOT_FOUND':
    case 'NARRATION_VOICE_NOT_AUTHORIZED':
    case 'NARRATION_VOICE_PURPOSE_MISMATCH':
    case 'NARRATION_MODEL_REVISION_MISMATCH':
    case 'NARRATION_REPLAY_VOICE_CHANGED':
    case 'NARRATION_REPLAY_BINDING_CHANGED':
    case 'NARRATION_TASK_ATTRIBUTION_MISMATCH':
    case 'NARRATION_SUBMISSION_ALREADY_SETTLED':
    case 'NARRATION_RECEIPT_MISMATCH':
      return 'authorization_or_binding_refused';
    // A work unit that belongs to another request digest. `refuse` may upgrade this to a
    // changed binding — and only with the recorded intent's own evidence.
    case 'NARRATION_SUBMISSION_KEY_CONFLICT':
      return 'recorded_request_conflict';
    case 'NARRATION_TASK_FAILED':
      return 'recorded_task_terminal';
    // A 404 from the task read proves only that the service cannot show the task now.
    case 'NARRATION_TASK_NOT_FOUND':
      return 'recorded_task_unqueryable';
    case 'NARRATION_CANDIDATE_PUBLICATION_REFUSED':
      return 'candidate_publication_refused';
    case 'NARRATION_LEDGER_REQUIRED':
    case 'NARRATION_LEDGER_NOT_DURABLE':
    case 'NARRATION_LEDGER_BUSY':
    case 'NARRATION_LEDGER_UNAVAILABLE':
      return 'ledger_unavailable';
    case 'NARRATION_SUBMISSION_OUTCOME_UNKNOWN':
    case 'NARRATION_CANCELLED':
      return 'outcome_unknown';
    default:
      return 'request_refused';
  }
}

/**
 * A refusal that carries the Host's own safe reason, and — only where the durable record
 * proves the previous attempt reached a known terminal state or a different binding — a
 * Host-minted successor work unit for an explicitly confirmed new attempt.
 */
export class NarrationCandidateRefused extends NarrationProviderError {
  readonly reason: NarrationCandidateReason;
  readonly successor_work_unit_id: string | null;
  constructor(original: NarrationProviderError, reason: NarrationCandidateReason, successor: string | null) {
    super(original.code, original.message, {
      cause: original, service_code: original.service_code, http_status: original.http_status,
    });
    this.name = 'NarrationCandidateRefused';
    this.reason = reason;
    this.successor_work_unit_id = successor;
  }
}

/**
 * A short, public digest of the Host's current narration binding.
 *
 * It changes exactly when the configured service origin, voice, authorization purpose or
 * model revision changes, so the workbench can say "the binding moved" without ever
 * being told what the binding is.
 */
export function narrationConfigurationGeneration(config: DraqivaNarrationConfig): string {
  return sha256Hex(JSON.stringify([
    typeof config?.base_url === 'string' ? config.base_url : '',
    typeof config?.voice_id === 'string' ? config.voice_id : '',
    typeof config?.authorization_purpose === 'string' ? config.authorization_purpose : '',
    typeof config?.model_revision === 'string' ? config.model_revision : '',
  ])).slice(0, 16);
}

/**
 * Only these refusals may be answered with a successor, and only with a recorded receipt.
 *
 * A task the service cannot show (`NARRATION_TASK_NOT_FOUND`) is NOT here: a 404 proves
 * only that the record cannot be read now, so it never authorizes a new attempt.
 */
const SUCCESSOR_MINTABLE: ReadonlySet<string> = new Set([
  'NARRATION_TASK_FAILED',
  'NARRATION_REPLAY_VOICE_CHANGED',
  'NARRATION_REPLAY_BINDING_CHANGED',
]);

function mintSuccessorWorkUnit(projectId: string, workUnitId: string, recordedRequestDigest: string, generation: string): string {
  return `narration-${sha256Hex(`narralens.narration-successor@1|${projectId}|${workUnitId}|${recordedRequestDigest}|${generation}`).slice(0, 48)}`;
}

function refuse(input: NarrationCandidateInput, error: NarrationProviderError): NarrationCandidateRefused {
  let reason = narrationCandidateReason(error);
  let successor: string | null = null;
  const conflict = error.code === 'NARRATION_SUBMISSION_KEY_CONFLICT';
  if (SUCCESSOR_MINTABLE.has(error.code) || conflict) {
    try {
      // A successor is only ever minted on evidence: the durable record must show an
      // accepted task for this work unit. An unknown outcome never gets one.
      const record = readNarrationSubmissionRecord({
        revisions: input.revisions, project_id: input.projectId, work_unit_id: input.workUnitId,
      });
      if (record.state === 'accepted' && record.request_sha256 !== null && record.intent !== null) {
        if (!conflict) {
          // A replay refusal already means the request digest matched, so the sentence is
          // proved identical; only the voice reference, the model or the workflow moved.
          successor = mintSuccessorWorkUnit(input.projectId, input.workUnitId, record.request_sha256,
            narrationConfigurationGeneration(input.config));
        } else {
          // The work unit belongs to another request digest. Rebuilding the recorded
          // request from the immutable intent's OWN voice id and this text is the only
          // evidence that separates "the same sentence under a changed binding" from "a
          // different sentence under the same key". Anything else keeps the conflict and
          // never mints a key.
          const rebuilt = narrationRequestDigest({ voice_id: record.intent.voice_id, text: input.text });
          if (rebuilt === record.intent.request_sha256) {
            reason = 'authorization_or_binding_refused';
            successor = mintSuccessorWorkUnit(input.projectId, input.workUnitId, record.request_sha256,
              narrationConfigurationGeneration(input.config));
          }
        }
      }
    } catch { /* the original refusal is the answer; a successor is never guessed */ }
  }
  return new NarrationCandidateRefused(error, reason, successor);
}

/** What the read-only reconciliation of one work unit answers. */
export interface NarrationCandidateStatusAnswer {
  readonly format: 'narralens.narration-candidate-status@1';
  readonly project_id: string;
  readonly work_unit_id: string;
  readonly state: 'unrecorded' | 'awaiting_receipt' | 'accepted';
  readonly next_action: 'restart_same_work_unit' | 'read_again' | 'resume_same_work_unit';
  /** The short public digest of the Host's current narration binding, or `null` when the
   * Host has no narration configuration at all. Reconciliation stays available then: a
   * record that already exists must be readable even after the provider is switched off. */
  readonly configuration_generation: string | null;
}

export interface NarrationCandidateStatusInput {
  readonly revisions: RevisionStore;
  readonly projectId: string;
  readonly workUnitId: string;
  /** The Host's narration configuration, when it has one. The record is readable without it. */
  readonly config?: DraqivaNarrationConfig | null;
}

/**
 * The read-only reconciliation of one work unit.
 *
 * It reads the durable ledger and nothing else: no provider request of any kind, no
 * write, no repair. `unrecorded` proves nothing was submitted for this work unit, so the
 * same key may be started again; `awaiting_receipt` is the window in which a submission
 * may or may not have been accepted, and may be read again as often as needed;
 * `accepted` means an attributable task is recorded and the same key and text resume it.
 * The answer carries no narration content, no binding and no upstream identifier.
 */
export function readNarrationCandidateStatus(input: NarrationCandidateStatusInput): NarrationCandidateStatusAnswer {
  if (typeof input.projectId !== 'string' || !input.projectId) {
    throw new NarrationProviderError('NARRATION_CONFIG_INVALID', 'A trusted project is required.');
  }
  if (typeof input.workUnitId !== 'string' || !WORK_UNIT_ID.test(input.workUnitId)) {
    throw new NarrationProviderError('NARRATION_CONFIG_INVALID', 'work_unit_id must be 1-128 path-safe characters.');
  }
  const record = readNarrationSubmissionRecord({
    revisions: input.revisions, project_id: input.projectId, work_unit_id: input.workUnitId,
  });
  return {
    format: 'narralens.narration-candidate-status@1',
    project_id: input.projectId,
    work_unit_id: input.workUnitId,
    state: record.state,
    next_action: record.state === 'unrecorded' ? 'restart_same_work_unit'
      : record.state === 'awaiting_receipt' ? 'read_again' : 'resume_same_work_unit',
    configuration_generation: input.config ? narrationConfigurationGeneration(input.config) : null,
  };
}

function assertText(text: string): void {
  if (typeof text !== 'string' || text.length < 1 || text.length > NARRATION_CANDIDATE_MAX_TEXT
    || Buffer.byteLength(text, 'utf8') > NARRATION_CANDIDATE_MAX_TEXT_BYTES) {
    throw new NarrationProviderError('NARRATION_REQUEST_INVALID',
      `text must be 1-${NARRATION_CANDIDATE_MAX_TEXT} characters and at most ${NARRATION_CANDIDATE_MAX_TEXT_BYTES} bytes.`);
  }
}

async function assertRegularFile(path: string): Promise<void> {
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink()) {
    throw new NarrationProviderError('NARRATION_CANDIDATE_PUBLICATION_REFUSED', 'The candidate location is not a regular file.');
  }
}

/**
 * Publish the receipt-confirmed WAV into the Host's reserved directory of the
 * configured source root.
 *
 * The final name carries the content digest, so the same content always lands on the
 * same name. The bytes are staged under a hidden temporary name and linked into place,
 * which is atomic; an existing final name is NEVER rewritten — its bytes are proved,
 * and a different content under that name is a refusal.
 *
 * The location is NOT decided here: it is the one scope predicate's own
 * project-partitioned path, so a candidate is published exactly where the local-material
 * entry is willing to enumerate it for the project that produced it.
 */
/**
 * Every failure of the publication I/O is one refusal: a raw driver error here would
 * otherwise be classified as an unknown outcome, which is false — the submission is
 * already recorded, only the file did not land. The native message is never quoted.
 */
function publicationFailure(error: unknown): NarrationProviderError {
  if (error instanceof NarrationProviderError) return error;
  return new NarrationProviderError('NARRATION_CANDIDATE_PUBLICATION_REFUSED',
    'The candidate could not be written into the controlled source directory.', { cause: error });
}

async function publishCandidate(
  bytes: Uint8Array, sha256: string, sourceRoot: string, projectId: string,
  authorize?: { readonly before?: () => void; readonly link?: () => void },
): Promise<string> {
  // Before anything is created in the source root: a caller whose authority is gone
  // leaves no directory behind either. An authorization error is the caller's own and is
  // never reclassified as a publication failure.
  authorize?.before?.();
  let relative: string;
  let directory: string;
  let temporary: string;
  try {
    try {
      relative = narrationCandidateRelativePath(projectId, sha256);
      directory = join(sourceRoot, narrationCandidateDirectory(projectId));
    } catch (error) {
      if (!(error instanceof NarrationCandidatePathError)) throw error;
      throw new NarrationProviderError('NARRATION_CANDIDATE_PUBLICATION_REFUSED', 'The candidate path could not be derived.');
    }
    try { await mkdir(directory, { mode: 0o700, recursive: true }); } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    // Both the reserved directory and this project's partition inside it must be real
    // directories of the configured root: a symlink at either level would publish outside
    // it, and the partition is what scopes the candidate to one project.
    for (const part of [join(sourceRoot, NARRATION_CANDIDATE_DIRECTORY), directory]) {
      const info = await lstat(part);
      if (!info.isDirectory() || info.isSymbolicLink() || await realpath(part) !== part) {
        throw new NarrationProviderError('NARRATION_CANDIDATE_PUBLICATION_REFUSED', 'The reserved candidate directory is not a real directory.');
      }
    }
    temporary = join(directory, `.publish-${randomUUID()}`);
    const handle = await open(temporary, 'wx', 0o600);
    try {
      await handle.writeFile(bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
  } catch (error) {
    throw publicationFailure(error);
  }
  // The second irreversible point. The task was already sent and its receipt stays in the
  // ledger; nothing is linked for a caller whose session or project authority is gone.
  try { authorize?.link?.(); } catch (error) {
    await unlink(temporary).catch(() => undefined);
    throw error;
  }
  const name = `narration-${sha256}.wav`;
  const destination = join(directory, name);
  try {
    await link(temporary, destination);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      // The name already exists. Its bytes are proved and kept exactly as they are.
      try {
        await assertRegularFile(destination);
        if (sha256Hex(await readFile(destination)) !== sha256) {
          throw new NarrationProviderError('NARRATION_CANDIDATE_PUBLICATION_REFUSED',
            'A different content already occupies the candidate name; nothing was rewritten.');
        }
      } catch (existing) {
        await unlink(temporary).catch(() => undefined);
        throw publicationFailure(existing);
      }
      await unlink(temporary).catch(() => undefined);
      return relative;
    }
    await unlink(temporary).catch(() => undefined);
    throw publicationFailure(error);
  }
  await unlink(temporary).catch(() => undefined);
  try {
    await assertRegularFile(destination);
    if (sha256Hex(await readFile(destination)) !== sha256) {
      throw new NarrationProviderError('NARRATION_CANDIDATE_PUBLICATION_REFUSED', 'The published candidate does not match the receipt digest.');
    }
  } catch (error) {
    throw publicationFailure(error);
  }
  return relative;
}

function answer(input: NarrationCandidateInput, receipt: NarrationSynthesisReceipt, relativePath: string): NarrationCandidateAnswer {
  return {
    format: 'narralens.narration-candidate@1',
    project_id: input.projectId,
    work_unit_id: input.workUnitId,
    state: 'ready',
    request_sha256: receipt.request_sha256,
    replayed_submission: receipt.replayed_submission,
    human_voice_quality_accepted: false,
    candidate: {
      relative_path: relativePath,
      sha256: receipt.sha256,
      bytes: receipt.bytes,
      duration_seconds: receipt.duration_seconds,
      kind: 'audio',
      recording_origin: 'synthetic',
    },
    next_action: 'confirm_import',
  };
}

/** One narration candidate for an owned project, through the existing adapter and the
 * existing durable ledger. It never submits twice for a work unit. */
export async function prepareNarrationCandidate(input: NarrationCandidateInput): Promise<NarrationCandidateAnswer> {
  if (typeof input.projectId !== 'string' || !input.projectId) {
    throw new NarrationProviderError('NARRATION_CONFIG_INVALID', 'A trusted project is required.');
  }
  if (typeof input.workUnitId !== 'string' || !WORK_UNIT_ID.test(input.workUnitId)) {
    throw new NarrationProviderError('NARRATION_CONFIG_INVALID', 'work_unit_id must be 1-128 path-safe characters.');
  }
  assertText(input.text);
  const waitBudgetMs = input.waitBudgetMs ?? NARRATION_CANDIDATE_DEFAULT_WAIT_MS;
  const pollIntervalMs = input.pollIntervalMs ?? NARRATION_CANDIDATE_DEFAULT_POLL_MS;
  if (!Number.isFinite(waitBudgetMs) || waitBudgetMs <= 0 || !Number.isFinite(pollIntervalMs) || pollIntervalMs < 0) {
    throw new NarrationProviderError('NARRATION_CONFIG_INVALID', 'The bounded wait must be finite and positive.');
  }
  try {
    return await prepare(input, waitBudgetMs, pollIntervalMs);
  } catch (error) {
    // A provider refusal leaves as the Host's own safe reason; anything else — an
    // authorization failure raised by the caller's own re-check — is not ours to relabel.
    if (error instanceof NarrationProviderError) throw refuse(input, error);
    throw error;
  }
}

async function prepare(input: NarrationCandidateInput, waitBudgetMs: number, pollIntervalMs: number): Promise<NarrationCandidateAnswer> {
  const store = new NarrationSubmissionLedgerStore({ revisions: input.revisions, project_id: input.projectId });
  // The claim is the only gate in front of the upstream POST, and it can wait for another
  // connection's write lock. The authorization re-check therefore rides on the adapter's
  // submission seam, which proves it inside that transaction and once more immediately
  // before the POST — not once, before the wait.
  const authorize = input.authorize;
  // A new attempt directory per call: the adapter refuses an existing one, and the
  // durable claim — not the directory — is what keeps a second submission from happening.
  const unit = join(input.attemptRoot, input.projectId, input.workUnitId);
  await mkdir(unit, { recursive: true, mode: 0o700 });
  const attempt = join(unit, randomUUID());

  let receipt: NarrationSynthesisReceipt;
  try {
    receipt = await synthesizeDraqivaNarration({
      config: input.config,
      ledger: store,
      work_unit_id: input.workUnitId,
      text: input.text,
      attempt_root: attempt,
      poll_interval_ms: pollIntervalMs,
      deadline_ms: waitBudgetMs,
      ...(input.signal ? { signal: input.signal } : {}),
      ...(authorize === undefined ? {} : { assert_submission_authorized: () => { authorize('submission'); } }),
    });
  } catch (error) {
    if (error instanceof NarrationProviderError && error.code === 'NARRATION_TASK_NOT_SETTLED') {
      // The task is still running upstream. Nothing is published and the SAME work unit
      // is resumed later; the claim already prevents a second submission. The request
      // digest is the digest of the exact submitted body the adapter stored.
      const submitted = await readFile(join(attempt, 'request.json'), 'utf8');
      return {
        format: 'narralens.narration-candidate@1',
        project_id: input.projectId,
        work_unit_id: input.workUnitId,
        state: 'pending',
        request_sha256: sha256Hex(submitted),
        replayed_submission: null,
        human_voice_quality_accepted: false,
        candidate: null,
        next_action: 'resume_same_work_unit',
      };
    }
    throw error;
  }

  // Only the receipt-confirmed WAV is published, and its bytes are proved again here.
  const bytes = new Uint8Array(await readFile(receipt.output_path));
  if (sha256Hex(bytes) !== receipt.sha256 || bytes.byteLength !== receipt.bytes) {
    throw new NarrationProviderError('NARRATION_AUDIO_MISMATCH', 'The produced WAV does not match the receipt digest.');
  }
  // The publication has two more checks of its own: before anything is created in the
  // source root, and immediately before the final link. The task was already sent and its
  // trail is kept, but nothing is created or linked for a caller whose session or project
  // authority was withdrawn in the meantime.
  const relative = await publishCandidate(bytes, receipt.sha256, input.sourceRoot, input.projectId,
    authorize === undefined ? undefined : {
      before: () => authorize('publication'),
      link: () => authorize('link'),
    });
  return answer(input, receipt, relative);
}
