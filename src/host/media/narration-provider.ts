import { createHash } from 'node:crypto';

/** PRIVATE CANDIDATE. Narration provider port shared by every voice adapter.
 *
 * The Host owns no voice service today: the only narration path is the fixed
 * source-only CLI behind `tools/personal-media.ts`, which signs nothing with a
 * new voice. This file declares the narrow port an adapter must satisfy and the
 * durable submission boundary every adapter must respect. Registration, Host
 * wiring and capability advertisement stay with MAIN; the durable ledger that
 * backs `NarrationSubmissionLedger` is `narration-ledger.ts`. */

export type NarrationProviderErrorCode =
  | 'NARRATION_CONFIG_INVALID'
  | 'NARRATION_LEDGER_REQUIRED'
  | 'NARRATION_LEDGER_NOT_DURABLE'
  | 'NARRATION_LEDGER_BUSY'
  | 'NARRATION_LEDGER_UNAVAILABLE'
  | 'NARRATION_LEDGER_RECORD_INVALID'
  | 'NARRATION_RECEIPT_MISMATCH'
  | 'NARRATION_REQUEST_INVALID'
  | 'NARRATION_ATTEMPT_EXISTS'
  | 'NARRATION_SERVICE_UNREACHABLE'
  | 'NARRATION_SERVICE_UNHEALTHY'
  | 'NARRATION_MODEL_REVISION_MISMATCH'
  | 'NARRATION_RESPONSE_INVALID'
  | 'NARRATION_VOICE_NOT_FOUND'
  | 'NARRATION_VOICE_NOT_AUTHORIZED'
  | 'NARRATION_VOICE_PURPOSE_MISMATCH'
  | 'NARRATION_SUBMISSION_OUTCOME_UNKNOWN'
  | 'NARRATION_SUBMISSION_KEY_CONFLICT'
  | 'NARRATION_SUBMISSION_NOT_CLAIMED'
  | 'NARRATION_SUBMISSION_ALREADY_SETTLED'
  | 'NARRATION_REPLAY_VOICE_CHANGED'
  | 'NARRATION_REPLAY_BINDING_CHANGED'
  | 'NARRATION_TASK_NOT_FOUND'
  | 'NARRATION_TASK_ATTRIBUTION_MISMATCH'
  | 'NARRATION_TASK_STATUS_UNSUPPORTED'
  | 'NARRATION_TASK_FAILED'
  | 'NARRATION_TASK_NOT_SETTLED'
  | 'NARRATION_RESULT_INVALID'
  | 'NARRATION_AUDIO_DOWNLOAD_FAILED'
  | 'NARRATION_AUDIO_INVALID'
  | 'NARRATION_AUDIO_MISMATCH'
  | 'NARRATION_CANDIDATE_PUBLICATION_REFUSED'
  | 'NARRATION_CANCELLED';

/** A controlled refusal. Public messages carry only what locates the problem and
 * what to do next: never narration text, never a private path, never a raw
 * upstream message. No adapter may fall back to another voice provider (in
 * particular not to the Windows SAPI stand-in) after throwing this. */
export class NarrationProviderError extends Error {
  constructor(readonly code: NarrationProviderErrorCode, message: string,
    options?: { cause?: unknown; service_code?: string | undefined; http_status?: number | undefined }) {
    super(message, options?.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'NarrationProviderError';
    this.service_code = options?.service_code;
    this.http_status = options?.http_status;
  }
  readonly service_code: string | undefined;
  readonly http_status: number | undefined;
}

export const sha256Hex = (value: string | Uint8Array): string => createHash('sha256').update(value).digest('hex');

/** Recovery facts only. The narration text is never written here: the private
 * attempt artefact keeps the exact submitted bytes for reproduction, and this
 * record keeps the digest that proves which request the submission belongs to. */
export interface NarrationSubmissionIntent {
  readonly format: 'narralens.narration-submission-intent@1';
  /** The stable production work unit. Not an attempt counter, random value or timestamp. */
  readonly work_unit_id: string;
  readonly provider: string;
  readonly request_sha256: string;
  readonly voice_id: string;
  readonly voice_reference_sha256: string;
  readonly model_revision: string;
  readonly workflow_version: string;
  readonly workflow_sha256: string;
}

/** Written only after the upstream service returned an attributable accepted task. */
export interface NarrationSubmissionReceipt {
  readonly format: 'narralens.narration-submission-receipt@1';
  readonly work_unit_id: string;
  readonly request_sha256: string;
  readonly task_id: string;
  readonly prompt_id: string;
  readonly accepted_status: string;
  readonly accepted_at: string | null;
}

export type NarrationClaim =
  /** This caller owns the submission and is the only one allowed to POST. The credential
   * names THIS claim: it is what lets the caller retract a claim it created and proved was
   * never submitted, without ever touching a claim it did not create. */
  | { readonly outcome: 'claimed'; readonly intent: NarrationSubmissionIntent; readonly claim_credential: string }
  /** The work unit is claimed with the same request and no accepted task is recorded.
   * The submission outcome is unknown: never POST again for this work unit. */
  | { readonly outcome: 'held'; readonly intent: NarrationSubmissionIntent }
  /** An accepted task is already recorded for this exact request: resume it, never POST. */
  | { readonly outcome: 'replay'; readonly intent: NarrationSubmissionIntent; readonly receipt: NarrationSubmissionReceipt }
  /** The work unit already belongs to a different request. */
  | { readonly outcome: 'conflict' };

/** How a claim is taken. In-process only; it is never a wire field. */
export interface NarrationClaimOptions {
  /**
   * Re-proved INSIDE the claim transaction: after the write lock has been acquired and
   * before the intent row is inserted.
   *
   * A durable claim can wait for another connection's write lock, and an authorization
   * that was current when the call started is not evidence that it is current when the
   * claim is finally taken. Checking here means a caller whose authority expired while it
   * waited never becomes the owner of a submission; the transaction rolls back and the
   * work unit stays unrecorded. Its error is not a ledger fault and is never relabelled
   * as one.
   */
  readonly assertAuthorized?: () => void;
}

/** Retracts a claim that THIS call created and PROVED was never submitted. */
export interface NarrationClaimRelease {
  readonly work_unit_id: string;
  readonly request_sha256: string;
  /** The credential returned with this call's own `claimed` outcome. */
  readonly claim_credential: string;
}

/** The durable submission boundary. Upstream voice services mint a new task per
 * POST and accept no idempotency key, so the caller's own durable record is the
 * only thing that can prevent a duplicate submission across process restarts.
 *
 * `durability` is a declaration the implementation must be able to honour: an
 * in-process Map, a cache or any other store that loses its content when the
 * process exits MUST NOT claim `'durable'`, because the adapter relies on it to
 * refuse a second POST for a work unit whose first outcome is unknown. */
export interface NarrationSubmissionLedger {
  readonly durability: 'durable';
  /** Atomic. Claims the work unit for this exact request, or reports what the
   * durable record already holds. Exactly one caller can be told `claimed`. */
  claimIntent(intent: NarrationSubmissionIntent, options?: NarrationClaimOptions): NarrationClaim;
  /** Atomic. Attaches the accepted task to the claim, after checking that it
   * belongs to the recorded intent. Never overwrites an existing result. */
  recordReceipt(receipt: NarrationSubmissionReceipt): void;
  /**
   * Atomic compare-and-delete of ONE claim. Optional: a ledger that cannot prove which
   * call created a claim simply does not retract, and the caller keeps the conservative
   * trail instead.
   *
   * It must remove the claim only when the recorded credential is exactly the one this
   * call was handed, the recorded request is the one this call is retracting, and no
   * result is recorded for the work unit. An older accepted claim, an unknown-outcome
   * claim or any recorded receipt is never erased.
   */
  releaseClaim?(input: NarrationClaimRelease): boolean;
}

export function assertDurableNarrationLedger(ledger: NarrationSubmissionLedger | undefined | null): NarrationSubmissionLedger {
  if (ledger === undefined || ledger === null) throw new NarrationProviderError('NARRATION_LEDGER_REQUIRED', 'A durable submission ledger is required before any upstream submission.');
  const methods = ['claimIntent', 'recordReceipt'] as const;
  if (methods.some((method) => typeof (ledger as unknown as Record<string, unknown>)[method] !== 'function')) {
    throw new NarrationProviderError('NARRATION_LEDGER_NOT_DURABLE', 'The submission ledger does not implement the required port.');
  }
  if (ledger.durability !== 'durable') {
    throw new NarrationProviderError('NARRATION_LEDGER_NOT_DURABLE', 'The submission ledger does not declare durable persistence; replay safety cannot be claimed.');
  }
  return ledger;
}

export interface PcmWavFacts {
  readonly format: 'wav';
  readonly sample_rate: number;
  readonly channels: number;
  readonly bits_per_sample: number;
  readonly block_align: number;
  readonly frames: number;
  readonly data_bytes: number;
  readonly duration_seconds: number;
}

/** PCM WAV facts, read from the bytes themselves. Mirrors the upstream
 * acceptance rule (complete PCM WAV, 1-2 channels, 16/24/32-bit sample width,
 * no truncated data chunk) so a downloaded artifact is never trusted on the
 * service's word alone. */
export function probePcmWav(bytes: Uint8Array): PcmWavFacts {
  const invalid = (reason: string): never => { throw new NarrationProviderError('NARRATION_AUDIO_INVALID', `Narration audio is not a complete PCM WAV: ${reason}`); };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (offset: number): string => String.fromCharCode(...bytes.subarray(offset, offset + 4));
  if (bytes.byteLength < 44 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return invalid('missing RIFF/WAVE header');
  let offset = 12;
  let channels = 0, sampleRate = 0, bits = 0, blockAlign = 0, seenFormat = false;
  let dataBytes = 0;
  while (offset + 8 <= bytes.byteLength) {
    const id = tag(offset), size = view.getUint32(offset + 4, true), body = offset + 8;
    if (id === 'fmt ' && !seenFormat) {
      if (size < 16 || body + 16 > bytes.byteLength) return invalid('truncated fmt chunk');
      const audioFormat = view.getUint16(body, true);
      channels = view.getUint16(body + 2, true);
      sampleRate = view.getUint32(body + 4, true);
      blockAlign = view.getUint16(body + 12, true);
      bits = view.getUint16(body + 14, true);
      if (audioFormat !== 1) return invalid(`unsupported audio format ${audioFormat}`);
      if (channels !== 1 && channels !== 2) return invalid(`unsupported channel count ${channels}`);
      if (bits !== 16 && bits !== 24 && bits !== 32) return invalid(`unsupported sample width ${bits}`);
      if (!sampleRate) return invalid('missing sample rate');
      if (blockAlign !== (channels * bits) / 8) return invalid('block alignment does not match the format');
      seenFormat = true;
    } else if (id === 'data') {
      if (!seenFormat) return invalid('data chunk precedes the fmt chunk');
      if (!size || size % blockAlign !== 0) return invalid('data chunk is empty or not frame aligned');
      if (body + size > bytes.byteLength) return invalid('truncated data chunk');
      dataBytes = size;
      break;
    }
    offset = body + size + (size % 2);
  }
  if (!seenFormat) return invalid('missing fmt chunk');
  if (!dataBytes) return invalid('missing data chunk');
  const frames = dataBytes / blockAlign;
  return { format: 'wav', sample_rate: sampleRate, channels, bits_per_sample: bits, block_align: blockAlign, frames, data_bytes: dataBytes, duration_seconds: frames / sampleRate };
}

export interface NarrationSynthesisReceipt {
  readonly format: 'narralens.narration-synthesis@1';
  readonly provider: string;
  readonly provider_service: string;
  readonly work_unit_id: string;
  readonly voice_id: string;
  readonly voice_reference_sha256: string;
  readonly authorization_status: 'authorized';
  readonly authorization_scope: string;
  readonly authorization_purpose: string;
  readonly request_sha256: string;
  readonly task_id: string;
  readonly prompt_id: string;
  readonly workflow_version: string;
  readonly model_revision: string;
  readonly output_path: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly duration_seconds: number;
  readonly pcm: { readonly sample_rate: number; readonly channels: number; readonly bits_per_sample: number; readonly frames: number };
  readonly synthesis_completed: true;
  /** Machine synthesis is never a human voice acceptance. */
  readonly human_voice_quality_accepted: false;
  /** True when this call did not issue the upstream submission itself. */
  readonly replayed_submission: boolean;
}
