import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import {
  NarrationProviderError, assertDurableNarrationLedger, probePcmWav, sha256Hex,
  type NarrationProviderErrorCode, type NarrationSubmissionIntent, type NarrationSubmissionLedger,
  type NarrationSubmissionReceipt, type NarrationSynthesisReceipt,
} from './narration-provider.js';

/** PRIVATE CANDIDATE. Draqiva / CosyVoice3 narration adapter.
 *
 * Every route, status, field and limit below was read from the adjacent service
 * implementation (`Draqiva/app/api.py`, `tasks.py`, `domain.py`, `storage.py`,
 * `comfyui.py`, `contracts/openapi.json`, `contracts/voiceover_request.schema.json`)
 * and from the one proven client (`produce-voice.py`). Only parameters that this
 * evidence covers are accepted; anything else is refused before a submission.
 *
 * Host wiring, capability registration and the durable store behind
 * `NarrationSubmissionLedger` are MAIN's. This adapter never starts or stops a
 * shared service, never falls back to the Windows SAPI stand-in, and never
 * writes a success receipt for a submission it cannot attribute. */

const PROVIDER_ID = 'draqiva-cosyvoice3';
const SERVICE_ID = 'draqiva';
const VOICE_ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const WORK_UNIT_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const MODEL_REVISION = /^[a-zA-Z0-9._-]{1,80}$/;
const TASK_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const HASH = /^[a-f0-9]{64}$/;
/** What may be quoted from an upstream answer in a public message. */
const SAFE_LABEL = /^[A-Za-z0-9_.-]{1,64}$/;
/** Literal loopback addresses only. A name such as `localhost` is refused: this
 * adapter must be able to prove that the socket connects back to this machine, and
 * a URL allow-list cannot promise that for a name whose resolution is not controlled
 * here. The start-up gate refuses the same shapes before a listener is opened. */
const LOOPBACK = new Set(['127.0.0.1', '[::1]']);
const CONTROL_CHARS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/;
const PAUSE_MARKER = /\[pause=(\d{1,5})ms\]/gi;
const PAUSE_CONTROL = /\[\s*pause\b/i;
const SPEEDS = ['slow', 'normal', 'fast'] as const;
const PAUSE_POLICIES = ['natural', 'strict', 'minimal'] as const;
const SCRIPT_FORMATS = ['plain_text', 'light_markup'] as const;
/** `MAX_AUDIO` in `Draqiva/app/storage.py`. */
const MAX_AUDIO_BYTES = 64 * 1024 * 1024;
/** Statuses the service can write: `tasks.py` (`SUBMITTED`, `POST_PROCESSING`,
 * `COMPLETED`, `FAILED`) plus `comfyui.queued_status` (`RUNNING`, `SUBMITTED`). */
const TASK_STATUSES = new Set(['SUBMITTED', 'RUNNING', 'POST_PROCESSING', 'COMPLETED', 'FAILED']);
/** Client timeouts taken from the proven client: 20s reads, 40s submit, 60s audio. */
const READ_TIMEOUT_MS = 20_000;
const SUBMIT_TIMEOUT_MS = 40_000;
const AUDIO_TIMEOUT_MS = 60_000;
const POLL_INTERVAL_MS = 2_000;
/** `TaskService(timeout=1800)` upstream; the client stops polling at the same bound. */
const DEADLINE_MS = 1_800_000;

export interface DraqivaNarrationConfig {
  /** Literal loopback HTTP origin of the already running Draqiva service, e.g.
   * `http://127.0.0.1:8090` or `http://[::1]:8090`. A host name is refused. */
  readonly base_url: string;
  /** Explicitly configured voice profile. There is no default and no discovery. */
  readonly voice_id: string;
  /** The purpose this adapter may use the voice for. The service profile must
   * publish exactly this purpose; nothing is inferred from a longer sentence. */
  readonly authorization_purpose: string;
  /** Expected CosyVoice3 revision; the service must confirm exactly this one. */
  readonly model_revision: string;
}

export interface DraqivaDeliveryInput {
  readonly style?: string;
  readonly emotion?: string;
  readonly speed?: (typeof SPEEDS)[number];
  readonly pause_policy?: (typeof PAUSE_POLICIES)[number];
  readonly extra_instruction?: string;
}

export interface DraqivaNarrationInput {
  readonly config: DraqivaNarrationConfig;
  readonly ledger: NarrationSubmissionLedger;
  /** The stable production work unit this narration belongs to. It is never an
   * attempt counter, a random value or a new timestamp: the same authorised
   * project and the same work unit must always present the same value, or the
   * durable claim cannot stop a duplicate submission. */
  readonly work_unit_id: string;
  readonly text: string;
  /** A NEW attempt directory; an existing one is refused. */
  readonly attempt_root: string;
  readonly script_format?: (typeof SCRIPT_FORMATS)[number];
  readonly delivery?: DraqivaDeliveryInput;
  readonly signal?: AbortSignal;
  readonly fetcher?: typeof fetch;
  readonly poll_interval_ms?: number;
  readonly deadline_ms?: number;
  /**
   * In-process, never a wire field. Re-proves that this caller may still submit.
   *
   * It runs twice: inside the durable claim's transaction, after the write lock has been
   * acquired, and once more immediately before the POST with nothing awaited in between.
   * A refusal at either point is positive proof that no request was issued, so it is
   * answered as such instead of being folded into an unknown submission outcome.
   */
  readonly assert_submission_authorized?: () => void;
}

interface NormalizedConfig {
  readonly base: string;
  readonly voice_id: string;
  readonly authorization_purpose: string;
  readonly model_revision: string;
}

function normalizeConfig(config: DraqivaNarrationConfig): NormalizedConfig {
  if (!config || typeof config !== 'object') throw new NarrationProviderError('NARRATION_CONFIG_INVALID', 'An explicit Draqiva configuration is required.');
  let base: string;
  try {
    const url = new URL(config.base_url);
    if (url.protocol !== 'http:' || !LOOPBACK.has(url.hostname) || url.username || url.password || url.search || url.hash || (url.pathname !== '' && url.pathname !== '/')) {
      throw new Error('unsupported');
    }
    base = url.origin;
  } catch {
    throw new NarrationProviderError('NARRATION_CONFIG_INVALID', 'base_url must be a loopback http origin without credentials, path, query or fragment.');
  }
  if (typeof config.voice_id !== 'string' || !VOICE_ID.test(config.voice_id)) {
    throw new NarrationProviderError('NARRATION_CONFIG_INVALID', 'voice_id must be explicitly configured and match the service voice id pattern.');
  }
  const purpose = typeof config.authorization_purpose === 'string' ? config.authorization_purpose.trim() : '';
  if (!purpose || purpose.length > 200 || CONTROL_CHARS.test(purpose)) {
    throw new NarrationProviderError('NARRATION_CONFIG_INVALID', 'authorization_purpose must state the intended use in 1-200 characters.');
  }
  if (typeof config.model_revision !== 'string' || !MODEL_REVISION.test(config.model_revision)) {
    throw new NarrationProviderError('NARRATION_CONFIG_INVALID', 'model_revision must be explicitly configured.');
  }
  return { base, voice_id: config.voice_id, authorization_purpose: purpose, model_revision: config.model_revision };
}

function assertHint(value: string, field: string, max: number): string {
  if (typeof value !== 'string' || value.length > max || CONTROL_CHARS.test(value) || value.includes('<|')) {
    throw new NarrationProviderError('NARRATION_REQUEST_INVALID', `${field} must be at most ${max} characters without model control tokens.`);
  }
  return value;
}

/** Mirrors `Draqiva/app/text.py` so a request the service would reject is never
 * submitted: an unresubmittable POST would otherwise burn the work unit. */
function assertScript(content: string, format: (typeof SCRIPT_FORMATS)[number]): void {
  if (typeof content !== 'string' || content.length < 1 || content.length > 6000 || CONTROL_CHARS.test(content)) {
    throw new NarrationProviderError('NARRATION_REQUEST_INVALID', 'script.content must be 1-6000 characters without control characters.');
  }
  if (content.includes('<|')) throw new NarrationProviderError('NARRATION_REQUEST_INVALID', 'script.content contains a model control token.');
  let spoken = content;
  if (format === 'light_markup') {
    for (const marker of content.matchAll(PAUSE_MARKER)) {
      const milliseconds = Number(marker[1]);
      if (!Number.isInteger(milliseconds) || milliseconds < 1 || milliseconds > 10_000) {
        throw new NarrationProviderError('NARRATION_REQUEST_INVALID', 'Explicit pauses must be 1-10000 ms.');
      }
    }
    spoken = content.replace(PAUSE_MARKER, '');
  }
  if (PAUSE_CONTROL.test(spoken)) {
    throw new NarrationProviderError('NARRATION_REQUEST_INVALID', 'Use light_markup and [pause=500ms] for pauses.');
  }
  // Python's `\w` is Unicode-aware, so CJK narration counts as speakable text.
  if (!/[\p{L}\p{N}_]/u.test(spoken)) throw new NarrationProviderError('NARRATION_REQUEST_INVALID', 'script.content requires speakable text.');
}

/** The serialized request for one text under one voice binding. Fixed key order: the
 * serialized bytes are the submitted request and its digest. */
function serializeRequest(voiceId: string, text: string, format: (typeof SCRIPT_FORMATS)[number], delivery: DraqivaDeliveryInput): string {
  const speed = delivery.speed ?? 'normal';
  const pausePolicy = delivery.pause_policy ?? 'natural';
  if (!SPEEDS.includes(speed) || !PAUSE_POLICIES.includes(pausePolicy)) {
    throw new NarrationProviderError('NARRATION_REQUEST_INVALID', 'Unsupported delivery speed or pause policy.');
  }
  const request = {
    voice_id: voiceId,
    script: { content: text, format },
    delivery: {
      style: assertHint(delivery.style ?? 'professional_narration', 'delivery.style', 160),
      emotion: assertHint(delivery.emotion ?? 'engaging', 'delivery.emotion', 60),
      speed,
      pause_policy: pausePolicy,
      extra_instruction: assertHint(delivery.extra_instruction ?? '', 'delivery.extra_instruction', 500),
    },
    output: { format: 'wav' },
  };
  return JSON.stringify(request);
}

function buildRequest(config: NormalizedConfig, input: DraqivaNarrationInput): string {
  const format = input.script_format ?? 'plain_text';
  if (!SCRIPT_FORMATS.includes(format)) throw new NarrationProviderError('NARRATION_REQUEST_INVALID', 'Unsupported script format.');
  assertScript(input.text, format);
  return serializeRequest(config.voice_id, input.text, format, input.delivery ?? {});
}

/**
 * The digest of the request this adapter would submit for one text under one voice
 * binding, with this adapter's own fixed delivery defaults.
 *
 * It exists so a recorded request can be REBUILT from the immutable intent's voice id
 * and compared with a current text. That comparison is the only way to tell "the same
 * sentence under a changed binding" from "a different sentence under the same work
 * unit", and it never submits anything.
 */
export function narrationRequestDigest(input: { readonly voice_id: string; readonly text: string }): string {
  if (typeof input?.voice_id !== 'string' || !VOICE_ID.test(input.voice_id)) {
    throw new NarrationProviderError('NARRATION_CONFIG_INVALID', 'voice_id must match the service voice id pattern.');
  }
  if (typeof input.text !== 'string') throw new NarrationProviderError('NARRATION_REQUEST_INVALID', 'text must be a string.');
  assertScript(input.text, 'plain_text');
  return sha256Hex(serializeRequest(input.voice_id, input.text, 'plain_text', {}));
}

interface ServiceFailure { readonly status: number; readonly code: string | undefined }

/** Reads only what may be quoted publicly. The upstream `message` is free text
 * that can carry script content or a service-side path, so it is never used. */
async function describeFailure(response: Response): Promise<ServiceFailure> {
  let text = '';
  try { text = await response.text(); } catch { /* body unavailable */ }
  let code: string | undefined;
  try {
    const parsed: unknown = JSON.parse(text);
    const error = (parsed as { error?: { code?: unknown } }).error;
    if (error && typeof error === 'object' && typeof error.code === 'string' && SAFE_LABEL.test(error.code)) code = error.code;
  } catch { /* not the documented error envelope */ }
  return { status: response.status, code };
}

const quoted = (label: string | undefined): string => (label === undefined ? '' : ` (${label})`);

async function send(url: string, init: RequestInit, timeoutMs: number, signal: AbortSignal | undefined, fetcher: typeof fetch): Promise<Response> {
  const timeout = AbortSignal.timeout(timeoutMs);
  try {
    return await fetcher(url, { ...init, redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  } catch (error) {
    if (signal?.aborted) throw new NarrationProviderError('NARRATION_CANCELLED', 'The narration request was cancelled.', { cause: error });
    throw new NarrationProviderError('NARRATION_SERVICE_UNREACHABLE', `Draqiva did not respond at ${new URL(url).origin}; start the service and retry.`, { cause: error });
  }
}

async function readObject(response: Response): Promise<Record<string, unknown>> {
  let parsed: unknown;
  try { parsed = await response.json(); } catch (error) {
    throw new NarrationProviderError('NARRATION_RESPONSE_INVALID', 'Draqiva returned a body that is not JSON.', { cause: error });
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new NarrationProviderError('NARRATION_RESPONSE_INVALID', 'Draqiva returned a JSON value that is not an object.');
  }
  return parsed as Record<string, unknown>;
}

async function expectObject(response: Response, code: NarrationProviderErrorCode, what: string): Promise<Record<string, unknown>> {
  if (!response.ok) {
    const failure = await describeFailure(response);
    throw new NarrationProviderError(code, `${what} failed with HTTP ${failure.status}${quoted(failure.code)}.`,
      { service_code: failure.code, http_status: failure.status });
  }
  return readObject(response);
}

function requireString(value: unknown, field: string, code: NarrationProviderErrorCode): string {
  if (typeof value !== 'string' || !value) throw new NarrationProviderError(code, `Draqiva did not return a usable ${field}.`);
  return value;
}

function requireDigest(value: unknown, field: string, code: NarrationProviderErrorCode): string {
  const digest = requireString(value, field, code);
  if (!HASH.test(digest)) throw new NarrationProviderError(code, `Draqiva returned an unusable ${field}.`);
  return digest;
}

function sleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise<void>((resolvePromise, reject) => {
    if (signal?.aborted) { reject(new NarrationProviderError('NARRATION_CANCELLED', 'The narration request was cancelled.')); return; }
    const onAbort = (): void => { clearTimeout(timer); reject(new NarrationProviderError('NARRATION_CANCELLED', 'The narration request was cancelled.')); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolvePromise(); }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function readCapped(response: Response, max: number): Promise<Uint8Array> {
  if (!response.body) throw new NarrationProviderError('NARRATION_AUDIO_DOWNLOAD_FAILED', 'The audio response had no body.');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) throw new NarrationProviderError('NARRATION_AUDIO_MISMATCH', 'The downloaded audio exceeds the service audio limit.');
      chunks.push(value);
    }
  } finally {
    try { await reader.cancel(); } finally { reader.releaseLock(); }
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

/** One real narration through the already running Draqiva service. */
export async function synthesizeDraqivaNarration(input: DraqivaNarrationInput): Promise<NarrationSynthesisReceipt> {
  const config = normalizeConfig(input.config);
  const ledger = assertDurableNarrationLedger(input.ledger);
  if (typeof input.work_unit_id !== 'string' || !WORK_UNIT_ID.test(input.work_unit_id)) {
    throw new NarrationProviderError('NARRATION_CONFIG_INVALID', 'work_unit_id must be 1-128 path-safe characters and stable across attempts.');
  }
  const requestJson = buildRequest(config, input);
  const requestSha256 = sha256Hex(requestJson);
  const fetcher = input.fetcher ?? fetch;
  const signal = input.signal;
  const pollInterval = input.poll_interval_ms ?? POLL_INTERVAL_MS;
  const deadlineMs = input.deadline_ms ?? DEADLINE_MS;
  if (!Number.isFinite(pollInterval) || pollInterval < 0 || !Number.isFinite(deadlineMs) || deadlineMs <= 0) {
    throw new NarrationProviderError('NARRATION_CONFIG_INVALID', 'Polling bounds must be finite and positive.');
  }

  const root = resolve(input.attempt_root);
  try { await mkdir(root, { mode: 0o700 }); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new NarrationProviderError('NARRATION_ATTEMPT_EXISTS', 'The attempt directory already exists; narration attempts are never overwritten.');
    }
    throw error;
  }
  // Byte-identical to the submitted body, so the stored request hashes to request_sha256.
  await writeFile(join(root, 'request.json'), requestJson, { flag: 'wx', mode: 0o600 });

  try {
    const health = await expectObject(await send(`${config.base}/health`, { method: 'GET' }, READ_TIMEOUT_MS, signal, fetcher), 'NARRATION_SERVICE_UNHEALTHY', 'Service health');
    if (health.status !== 'ok' || health.service !== SERVICE_ID) {
      throw new NarrationProviderError('NARRATION_SERVICE_UNHEALTHY', 'Draqiva did not report a healthy draqiva service; start it and retry.');
    }
    const comfy = await expectObject(await send(`${config.base}/health/comfyui`, { method: 'GET' }, READ_TIMEOUT_MS, signal, fetcher), 'NARRATION_SERVICE_UNHEALTHY', 'ComfyUI health');
    if (comfy.status !== 'ok') throw new NarrationProviderError('NARRATION_SERVICE_UNHEALTHY', 'Draqiva did not confirm a healthy ComfyUI backend; start it and retry.');
    const workflowVersion = requireString(comfy.workflow_version, 'workflow_version', 'NARRATION_RESPONSE_INVALID');
    const workflowSha256 = requireDigest(comfy.workflow_sha256, 'workflow digest', 'NARRATION_RESPONSE_INVALID');
    if (comfy.model_revision !== config.model_revision) {
      const reported = typeof comfy.model_revision === 'string' && MODEL_REVISION.test(comfy.model_revision) ? comfy.model_revision : 'an unrecognised revision';
      throw new NarrationProviderError('NARRATION_MODEL_REVISION_MISMATCH',
        `Draqiva confirmed model revision ${reported}; ${config.model_revision} is configured. Reconcile the configuration with the running service.`);
    }

    const voiceResponse = await send(`${config.base}/api/v1/voices/${config.voice_id}`, { method: 'GET' }, READ_TIMEOUT_MS, signal, fetcher);
    if (voiceResponse.status === 404) throw new NarrationProviderError('NARRATION_VOICE_NOT_FOUND', `Draqiva has no voice profile ${config.voice_id}; configure an existing profile.`);
    const profile = await expectObject(voiceResponse, 'NARRATION_RESPONSE_INVALID', 'Voice profile read');
    if (profile.voice_id !== config.voice_id) {
      throw new NarrationProviderError('NARRATION_TASK_ATTRIBUTION_MISMATCH', 'Draqiva returned a different voice profile than the configured one.');
    }
    const declaredScope = requireString(profile.authorization_scope, 'authorization_scope', 'NARRATION_RESPONSE_INVALID').trim();
    requireString(profile.reference_text, 'reference_text', 'NARRATION_RESPONSE_INVALID');
    const referenceSha256 = requireDigest(profile.reference_sha256, 'reference digest', 'NARRATION_RESPONSE_INVALID');
    if (profile.authorization_status !== 'authorized' || !declaredScope) {
      throw new NarrationProviderError('NARRATION_VOICE_NOT_AUTHORIZED', 'The configured voice profile is not authorized for use; obtain an authorized profile.');
    }
    // Exact match after trimming. The service publishes one purpose string, and a
    // substring test would let a profile that merely mentions the purpose through.
    if (declaredScope !== config.authorization_purpose) {
      throw new NarrationProviderError('NARRATION_VOICE_PURPOSE_MISMATCH',
        'The service profile publishes a different authorization purpose than the configured one; configure the purpose the profile declares.');
    }

    const intent: NarrationSubmissionIntent = {
      format: 'narralens.narration-submission-intent@1', work_unit_id: input.work_unit_id, provider: PROVIDER_ID,
      request_sha256: requestSha256, voice_id: config.voice_id, voice_reference_sha256: referenceSha256,
      model_revision: config.model_revision, workflow_version: workflowVersion, workflow_sha256: workflowSha256,
    };
    // The durable claim is the only gate in front of the POST, and it is taken
    // after the service facts are known so the claim records what the submission
    // will actually be bound to. The caller's authority is re-proved inside that
    // transaction, because waiting for the write lock can outlive it.
    const claim = ledger.claimIntent(intent,
      input.assert_submission_authorized === undefined ? undefined : { assertAuthorized: input.assert_submission_authorized });
    /** The binding this result may be attributed to: what was claimed, which on a
     * replay is the recorded intent after it was checked against the service. */
    let bound: NarrationSubmissionIntent = intent;
    let taskId: string, promptId: string, replayed: boolean;
    if (claim.outcome === 'conflict') {
      throw new NarrationProviderError('NARRATION_SUBMISSION_KEY_CONFLICT',
        'This work unit already belongs to a different narration request; use a new work unit for a different request.');
    }
    if (claim.outcome === 'held') {
      // A previous submission may or may not have been accepted upstream.
      // Resubmitting could create a second real generation, so this call stops.
      throw new NarrationProviderError('NARRATION_SUBMISSION_OUTCOME_UNKNOWN',
        'A previous submission for this work unit has no recorded outcome; inspect the service before using a new work unit.');
    }
    if (claim.outcome === 'replay') {
      // The recorded result belongs to the binding it was submitted with. If the
      // referenced voice or the model/workflow changed since then, the old task
      // must not be presented as the result of the new binding.
      if (claim.intent.voice_reference_sha256 !== referenceSha256 || claim.intent.voice_id !== config.voice_id) {
        throw new NarrationProviderError('NARRATION_REPLAY_VOICE_CHANGED',
          'The recorded submission used a different voice reference than the profile now serves; use a new work unit for the new voice.');
      }
      if (claim.intent.model_revision !== config.model_revision || claim.intent.workflow_version !== workflowVersion
        || claim.intent.workflow_sha256 !== workflowSha256) {
        throw new NarrationProviderError('NARRATION_REPLAY_BINDING_CHANGED',
          'The recorded submission used a different model or workflow binding than the service now reports; use a new work unit for the new binding.');
      }
      taskId = claim.receipt.task_id;
      promptId = claim.receipt.prompt_id;
      bound = claim.intent;
      replayed = true;
    } else {
      // Nothing has left this process yet: the claim is taken, but no request was issued.
      // Both the authority to submit and the caller's own cancellation are re-read here,
      // synchronously, with NO await before the POST below. A refusal at this point is
      // therefore positive proof that nothing was sent, and it is answered as such — it
      // must never be folded into the unknown-outcome catch below, which exists only for
      // requests that may already be upstream.
      try {
        input.assert_submission_authorized?.();
        if (signal?.aborted) {
          throw new NarrationProviderError('NARRATION_CANCELLED', 'The narration request was cancelled before any submission was issued.');
        }
      } catch (error) {
        // The claim this call created is provably unsent, so it is retracted — and only
        // it: the retraction carries the credential this call was handed, and the ledger
        // refuses it against any other claim or any recorded result. A ledger that cannot
        // retract leaves the conservative trail in place; the caller is still told the
        // truth about why it was stopped.
        try {
          ledger.releaseClaim?.({ work_unit_id: input.work_unit_id, request_sha256: requestSha256, claim_credential: claim.claim_credential });
        } catch { /* the claim stays; no submission was issued either way */ }
        throw error;
      }
      // From here to a validated accepted task the outcome is unknown. Any failure
      // leaves the claim in place and never issues a second POST.
      let accepted: Record<string, unknown>;
      try {
        const response = await send(`${config.base}/api/v1/voiceover/generate`,
          { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: requestJson },
          SUBMIT_TIMEOUT_MS, signal, fetcher);
        if (response.status !== 202) {
          const failure = await describeFailure(response);
          throw new NarrationProviderError('NARRATION_SUBMISSION_OUTCOME_UNKNOWN',
            `Draqiva did not accept the submission (HTTP ${failure.status}${quoted(failure.code)}); the outcome is unknown.`,
            { service_code: failure.code, http_status: failure.status });
        }
        accepted = await readObject(response);
      } catch (error) {
        if (error instanceof NarrationProviderError && error.code === 'NARRATION_SUBMISSION_OUTCOME_UNKNOWN') throw error;
        throw new NarrationProviderError('NARRATION_SUBMISSION_OUTCOME_UNKNOWN',
          'The submission outcome is unknown; no second POST will be issued for this work unit. Inspect the service before using a new work unit.',
          { cause: error, service_code: error instanceof NarrationProviderError ? error.service_code : undefined,
            http_status: error instanceof NarrationProviderError ? error.http_status : undefined });
      }
      const acceptedTaskId = accepted.task_id, acceptedPromptId = accepted.prompt_id, acceptedStatus = accepted.status;
      if (typeof acceptedTaskId !== 'string' || !TASK_ID.test(acceptedTaskId) || typeof acceptedPromptId !== 'string' || !TASK_ID.test(acceptedPromptId)
        || typeof acceptedStatus !== 'string' || !TASK_STATUSES.has(acceptedStatus) || accepted.voice_id !== config.voice_id) {
        throw new NarrationProviderError('NARRATION_SUBMISSION_OUTCOME_UNKNOWN',
          'Draqiva returned an accepted task that cannot be attributed to this request; no second POST will be issued for this work unit.',
          { http_status: 202 });
      }
      const submissionReceipt: NarrationSubmissionReceipt = {
        format: 'narralens.narration-submission-receipt@1', work_unit_id: input.work_unit_id, request_sha256: requestSha256,
        task_id: acceptedTaskId, prompt_id: acceptedPromptId, accepted_status: acceptedStatus,
        accepted_at: typeof accepted.created_at === 'string' ? accepted.created_at : null,
      };
      try { ledger.recordReceipt(submissionReceipt); } catch (error) {
        throw new NarrationProviderError('NARRATION_SUBMISSION_OUTCOME_UNKNOWN',
          `Task ${acceptedTaskId} was accepted but its receipt could not be persisted; no second POST will be issued for this work unit.`, { cause: error });
      }
      taskId = acceptedTaskId;
      promptId = acceptedPromptId;
      replayed = false;
    }

    const deadline = Date.now() + deadlineMs;
    for (;;) {
      const taskResponse = await send(`${config.base}/api/v1/tasks/${taskId}`, { method: 'GET' }, READ_TIMEOUT_MS, signal, fetcher);
      if (taskResponse.status === 404) throw new NarrationProviderError('NARRATION_TASK_NOT_FOUND', `Draqiva has no task ${taskId}; the recorded submission can no longer be resumed.`);
      const task = await expectObject(taskResponse, 'NARRATION_RESPONSE_INVALID', 'Task status read');
      // The task record carries the voice and the workflow binding it was actually
      // submitted with (`tasks.py` writes both into the ledger record). Comparing
      // them with the claimed binding is what keeps a resumed task from being
      // presented as the result of a binding it was never submitted under.
      const foreign = (field: string, expected: string): boolean => typeof task[field] === 'string' && task[field] !== expected;
      if (task.task_id !== taskId || (typeof task.prompt_id === 'string' && task.prompt_id !== promptId)
        || foreign('voice_id', bound.voice_id) || foreign('workflow_version', bound.workflow_version)
        || foreign('workflow_sha256', bound.workflow_sha256) || foreign('model_revision', bound.model_revision)) {
        throw new NarrationProviderError('NARRATION_TASK_ATTRIBUTION_MISMATCH', 'Draqiva returned a task that does not belong to this submission.');
      }
      const status = task.status;
      if (typeof status !== 'string' || !TASK_STATUSES.has(status)) {
        const reported = typeof status === 'string' && SAFE_LABEL.test(status) ? status : 'an unrecognised status';
        throw new NarrationProviderError('NARRATION_TASK_STATUS_UNSUPPORTED', `Draqiva reported ${reported}; this adapter only understands the documented task statuses.`);
      }
      if (status === 'FAILED') {
        const error = task.error as { code?: unknown } | null | undefined;
        const serviceCode = typeof error?.code === 'string' && SAFE_LABEL.test(error.code) ? error.code : undefined;
        throw new NarrationProviderError('NARRATION_TASK_FAILED',
          `Draqiva task ${taskId} failed${quoted(serviceCode)}; inspect the service before submitting a new work unit.`,
          { service_code: serviceCode });
      }
      if (status === 'COMPLETED') break;
      if (Date.now() >= deadline) {
        throw new NarrationProviderError('NARRATION_TASK_NOT_SETTLED', `Draqiva task ${taskId} did not settle before the deadline; resume the same work unit later.`);
      }
      await sleep(pollInterval, signal);
    }

    const result = await expectObject(await send(`${config.base}/api/v1/tasks/${taskId}/result`, { method: 'GET' }, READ_TIMEOUT_MS, signal, fetcher),
      'NARRATION_RESULT_INVALID', 'Task result read');
    if (result.task_id !== taskId || result.prompt_id !== promptId) {
      throw new NarrationProviderError('NARRATION_TASK_ATTRIBUTION_MISMATCH', 'Draqiva returned a result that does not belong to this submission.');
    }
    const expectedDownload = `/api/v1/tasks/${taskId}/audio`;
    if (result.download_url !== expectedDownload || result.format !== 'wav') {
      throw new NarrationProviderError('NARRATION_RESULT_INVALID', 'Draqiva returned an unexpected result location or format.');
    }
    const serviceSha256 = requireDigest(result.sha256, 'result digest', 'NARRATION_RESULT_INVALID');
    const serviceBytes = result.bytes, serviceDuration = result.duration_seconds;
    const serviceRate = result.sample_rate, serviceChannels = result.channels, serviceBits = result.bits_per_sample;
    if (!Number.isSafeInteger(serviceBytes) || Number(serviceBytes) <= 0 || Number(serviceBytes) > MAX_AUDIO_BYTES
      || typeof serviceDuration !== 'number' || !Number.isFinite(serviceDuration) || serviceDuration <= 0
      || !Number.isSafeInteger(serviceRate) || !Number.isSafeInteger(serviceChannels) || !Number.isSafeInteger(serviceBits)) {
      throw new NarrationProviderError('NARRATION_RESULT_INVALID', 'Draqiva returned an unusable audio result description.');
    }

    const audioResponse = await send(`${config.base}${expectedDownload}`, { method: 'GET' }, AUDIO_TIMEOUT_MS, signal, fetcher);
    if (!audioResponse.ok) {
      const failure = await describeFailure(audioResponse);
      throw new NarrationProviderError('NARRATION_AUDIO_DOWNLOAD_FAILED',
        `The WAV download failed with HTTP ${failure.status}${quoted(failure.code)}; resume the same work unit to retry the download.`,
        { service_code: failure.code, http_status: failure.status });
    }
    if (audioResponse.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !== 'audio/wav') {
      throw new NarrationProviderError('NARRATION_AUDIO_DOWNLOAD_FAILED', 'The downloaded artifact is not served as audio/wav.');
    }
    const bytes = await readCapped(audioResponse, MAX_AUDIO_BYTES);
    if (bytes.byteLength !== Number(serviceBytes)) {
      throw new NarrationProviderError('NARRATION_AUDIO_MISMATCH', `The downloaded WAV is ${bytes.byteLength} bytes; the service reported ${String(serviceBytes)}.`);
    }
    if (sha256Hex(bytes) !== serviceSha256) {
      throw new NarrationProviderError('NARRATION_AUDIO_MISMATCH', 'The downloaded WAV does not match the digest the service reported.');
    }
    const facts = probePcmWav(bytes);
    if (facts.sample_rate !== Number(serviceRate) || facts.channels !== Number(serviceChannels) || facts.bits_per_sample !== Number(serviceBits)
      || Math.abs(facts.duration_seconds - Number(serviceDuration)) > 1e-6) {
      throw new NarrationProviderError('NARRATION_AUDIO_MISMATCH', 'The downloaded WAV does not match the audio facts the service reported.');
    }

    const output = join(root, 'narration.wav');
    await writeFile(output, bytes, { flag: 'wx', mode: 0o600 });
    const receipt: NarrationSynthesisReceipt = {
      format: 'narralens.narration-synthesis@1', provider: PROVIDER_ID, provider_service: SERVICE_ID, work_unit_id: input.work_unit_id,
      voice_id: config.voice_id, voice_reference_sha256: referenceSha256,
      authorization_status: 'authorized', authorization_scope: declaredScope, authorization_purpose: config.authorization_purpose,
      request_sha256: requestSha256, task_id: taskId, prompt_id: promptId,
      workflow_version: workflowVersion, model_revision: config.model_revision,
      output_path: output, sha256: serviceSha256, bytes: bytes.byteLength, duration_seconds: facts.duration_seconds,
      pcm: { sample_rate: facts.sample_rate, channels: facts.channels, bits_per_sample: facts.bits_per_sample, frames: facts.frames },
      synthesis_completed: true, human_voice_quality_accepted: false, replayed_submission: replayed,
    };
    await writeFile(join(root, 'receipt.json'), JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    return receipt;
  } catch (error) {
    // A failed attempt keeps its request and reason; it never becomes a usable asset.
    try {
      await writeFile(join(root, 'failed.json'), JSON.stringify({
        state: 'failed', work_unit_id: input.work_unit_id, request_sha256: requestSha256,
        reason: error instanceof NarrationProviderError ? error.code : 'UNKNOWN', usable_asset: false,
      }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    } catch { /* the original failure is the result */ }
    throw error;
  }
}
