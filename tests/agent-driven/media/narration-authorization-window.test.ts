import { afterEach, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { RevisionStore } from '../../../src/host/projects/revision-store.js';
import {
  NARRATION_INTENT_OPERATION_KIND, NARRATION_RECEIPT_OPERATION_KIND,
  NarrationSubmissionLedgerStore, readNarrationSubmissionState,
} from '../../../src/host/media/narration-ledger.js';
import { prepareNarrationCandidate } from '../../../src/host/media/narration-candidate.js';
import { synthesizeDraqivaNarration, type DraqivaNarrationConfig } from '../../../src/host/media/draqiva-narration.js';
import {
  NarrationProviderError, type NarrationSubmissionIntent, type NarrationSubmissionLedger,
  type NarrationSubmissionReceipt,
} from '../../../src/host/media/narration-provider.js';

/** R4: the authorization window around the durable claim.
 *
 * A claim can wait for another connection's write lock, and that wait can outlive the
 * caller's authority. These cases use a SECOND PROCESS holding a real SQLite write lock,
 * the production ledger, the production adapter and the production candidate seam, and a
 * real loopback service. Nothing here relaxes session expiry, project ownership or
 * same-key de-duplication: the authority that expires is the test's own deadline, and the
 * refusals are asserted, never worked around. */

const TSX = fileURLToPath(new URL('../../../node_modules/.bin/tsx', import.meta.url));
const HOLDER = fileURLToPath(new URL('./narration-lock-holder.ts', import.meta.url));

const sha256 = (value: string | Uint8Array): string => createHash('sha256').update(value).digest('hex');

const PROJECT = 'project-alpha';
const TEXT = '这是一段只用于本机测试的合成旁白文本。';
const VOICE_ID = 'fixture_voice';
const PURPOSE = 'narralens-local-narration';
const MODEL_REVISION = '29e01c4e8d000f4bcd70751be16fa94bf3d85a18';
const WORKFLOW_VERSION = 'cosyvoice3-narration-1';
const WORKFLOW_SHA256 = sha256('workflow');
const TASK_ID = 'task-fixture-1';
const PROMPT_ID = 'prompt-fixture-1';
/** Long enough to be a real wait, short enough to stay inside `busy_timeout=5000`. */
const HOLD_MS = 750;

/** The caller's own authority failing. It is NOT a narration refusal and must never be
 * answered as one. */
class SessionExpiredError extends Error {
  constructor() {
    super('The UI session expired while the claim waited for the write lock.');
    this.name = 'SessionExpiredError';
  }
}

function pcmWav(sampleRate = 16_000, channels = 1, bits = 16, frames = 1_600): Uint8Array {
  const blockAlign = (channels * bits) / 8, dataBytes = frames * blockAlign;
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(channels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * blockAlign, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bits, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataBytes, 40);
  for (let index = 0; index < dataBytes; index += 1) buffer[44 + index] = (index * 7) % 251;
  return new Uint8Array(buffer);
}

const PROFILE = {
  voice_id: VOICE_ID, display_name: 'Fixture voice', language: 'zh-CN', reference_text: '参考文本',
  authorization_status: 'authorized', authorization_scope: PURPOSE,
  reference_audio: 'reference.wav', source_audio: 'source.wav', created_at: '2026-12-08T00:00:00+00:00',
  reference_sha256: sha256('reference-bytes'),
};

interface Service { readonly base: string; readonly posts: string[]; readonly config: DraqivaNarrationConfig }

const roots: string[] = [];
const stores: RevisionStore[] = [];
const servers: Server[] = [];
const children: ChildProcess[] = [];

afterEach(async () => {
  for (const child of children.splice(0)) { try { child.kill('SIGKILL'); } catch { /* already gone */ } }
  for (const server of servers.splice(0)) await new Promise<void>((done) => { server.close(() => done()); });
  for (const store of stores.splice(0)) { try { store.close(); } catch { /* already closed */ } }
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

async function workspace(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'narralens-narration-window-'));
  roots.push(root);
  return root;
}

function open(path: string): RevisionStore {
  const store = new RevisionStore(path);
  stores.push(store);
  return store;
}

function ledgerFor(store: RevisionStore): NarrationSubmissionLedgerStore {
  return new NarrationSubmissionLedgerStore({ revisions: store, project_id: PROJECT });
}

function status(store: RevisionStore, workUnitId: string) {
  return readNarrationSubmissionState({ revisions: store, project_id: PROJECT, work_unit_id: workUnitId });
}

function rowCount(store: RevisionStore): number {
  return store.compose((db) => Number((db.prepare('SELECT COUNT(*) AS n FROM operation_idempotency').get() as { n: number }).n));
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try { await promise; } catch (error) { return error; }
  throw new Error('expected the call to be refused');
}

/** A real loopback service: it replaces the Draqiva process, never the adapter's checks. */
async function startService(): Promise<Service> {
  const posts: string[] = [];
  const audio = pcmWav();
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
    const json = (code: number, body: unknown): void => {
      const payload = JSON.stringify(body);
      response.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) });
      response.end(payload);
    };
    const record = (): Record<string, unknown> => ({
      task_id: TASK_ID, prompt_id: PROMPT_ID, voice_id: VOICE_ID, workflow_version: WORKFLOW_VERSION,
      workflow_sha256: WORKFLOW_SHA256, model_revision: MODEL_REVISION, status: 'COMPLETED',
      created_at: '2026-12-08T00:00:00+00:00', error: null, result: null,
    });
    if (request.method === 'GET' && path === '/health') { json(200, { status: 'ok', service: 'draqiva' }); return; }
    if (request.method === 'GET' && path === '/health/comfyui') {
      json(200, {
        status: 'ok', version: '0.3.0', workflow_version: WORKFLOW_VERSION,
        workflow_sha256: WORKFLOW_SHA256, model_revision: MODEL_REVISION,
      });
      return;
    }
    if (request.method === 'GET' && path === `/api/v1/voices/${VOICE_ID}`) { json(200, PROFILE); return; }
    if (request.method === 'POST' && path === '/api/v1/voiceover/generate') {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => { posts.push(Buffer.concat(chunks).toString('utf8')); json(202, record()); });
      return;
    }
    if (request.method === 'GET' && path === `/api/v1/tasks/${TASK_ID}`) { json(200, record()); return; }
    if (request.method === 'GET' && path === `/api/v1/tasks/${TASK_ID}/result`) {
      const frames = (audio.byteLength - 44) / 2;
      json(200, {
        duration_seconds: frames / 16_000, sample_rate: 16_000, channels: 1, bits_per_sample: 16, format: 'wav',
        sha256: sha256(audio), bytes: audio.byteLength, task_id: TASK_ID, prompt_id: PROMPT_ID,
        download_url: `/api/v1/tasks/${TASK_ID}/audio`,
      });
      return;
    }
    if (request.method === 'GET' && path === `/api/v1/tasks/${TASK_ID}/audio`) {
      response.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': audio.byteLength });
      response.end(Buffer.from(audio));
      return;
    }
    json(404, { error: { code: 'NOT_FOUND', message: 'Unknown route.' } });
  });
  servers.push(server);
  await new Promise<void>((done) => { server.listen(0, '127.0.0.1', () => done()); });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('fixture did not bind');
  const base = `http://127.0.0.1:${address.port}`;
  return { base, posts, config: { base_url: base, voice_id: VOICE_ID, authorization_purpose: PURPOSE, model_revision: MODEL_REVISION } };
}

/** A transport double for the adapter-level cases: the same routes, no socket. */
function fakeTransport(): { readonly posts: string[]; submitStatus: number; readonly fetcher: typeof fetch; readonly config: DraqivaNarrationConfig } {
  const posts: string[] = [];
  const transport = {
    posts, submitStatus: 202,
    config: { base_url: 'http://127.0.0.1:1', voice_id: VOICE_ID, authorization_purpose: PURPOSE, model_revision: MODEL_REVISION },
    fetcher: (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const path = new URL(String(input)).pathname;
      const json = (code: number, body: unknown): Response =>
        new Response(JSON.stringify(body), { status: code, headers: { 'Content-Type': 'application/json' } });
      if (path === '/health') return json(200, { status: 'ok', service: 'draqiva' });
      if (path === '/health/comfyui') {
        return json(200, {
          status: 'ok', version: '0.3.0', workflow_version: WORKFLOW_VERSION,
          workflow_sha256: WORKFLOW_SHA256, model_revision: MODEL_REVISION,
        });
      }
      if (path === `/api/v1/voices/${VOICE_ID}`) return json(200, PROFILE);
      if (path === '/api/v1/voiceover/generate') {
        posts.push(String(init?.body ?? ''));
        if (transport.submitStatus !== 202) return json(transport.submitStatus, { error: { code: 'GENERATION_FAILED', message: 'upstream' } });
        return json(202, { task_id: TASK_ID, prompt_id: PROMPT_ID, voice_id: VOICE_ID, status: 'SUBMITTED', created_at: '2026-12-08T00:00:00+00:00' });
      }
      return json(404, { error: { code: 'NOT_FOUND', message: 'Unknown route.' } });
    }) as typeof fetch,
  };
  return transport;
}

/** Holds the write lock in another process and resolves once it really owns it. */
async function holdWriteLock(databasePath: string, ms: number): Promise<void> {
  const child = spawn(TSX, [HOLDER, databasePath, String(ms)], { stdio: ['ignore', 'pipe', 'pipe'] });
  children.push(child);
  await new Promise<void>((done, fail) => {
    let seen = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      seen += chunk.toString('utf8');
      if (seen.includes('held')) done();
    });
    child.on('error', fail);
    child.on('exit', (code) => { if (!seen.includes('held')) fail(new Error(`the lock holder exited early with ${String(code)}`)); });
  });
}

function intent(overrides: Partial<NarrationSubmissionIntent> = {}): NarrationSubmissionIntent {
  return {
    format: 'narralens.narration-submission-intent@1',
    work_unit_id: 'narration-unit-1',
    provider: 'draqiva-cosyvoice3',
    request_sha256: sha256(TEXT),
    voice_id: VOICE_ID,
    voice_reference_sha256: sha256('reference-bytes'),
    model_revision: MODEL_REVISION,
    workflow_version: WORKFLOW_VERSION,
    workflow_sha256: WORKFLOW_SHA256,
    ...overrides,
  };
}

function receipt(overrides: Partial<NarrationSubmissionReceipt> = {}): NarrationSubmissionReceipt {
  return {
    format: 'narralens.narration-submission-receipt@1',
    work_unit_id: 'narration-unit-1',
    request_sha256: sha256(TEXT),
    task_id: TASK_ID,
    prompt_id: PROMPT_ID,
    accepted_status: 'SUBMITTED',
    accepted_at: '2026-12-08T00:00:00+00:00',
    ...overrides,
  };
}

/** THE BLOCKING CASE, through the production candidate seam. */

it('refuses inside the claim transaction when the session expires while the claim waits for the write lock', async () => {
  const root = await workspace();
  const databasePath = join(root, 'state.sqlite');
  const revisions = open(databasePath);
  const service = await startService();
  const workUnitId = 'narration-unit-window';

  const started = Date.now();
  await holdWriteLock(databasePath, HOLD_MS);
  // The authorization is current when the call starts and expires long before the lock
  // is released.
  const deadline = Date.now() + 150;
  const calls: number[] = [];
  const error = await rejection(prepareNarrationCandidate({
    revisions, projectId: PROJECT, workUnitId, text: TEXT, config: service.config,
    attemptRoot: join(root, 'attempts'), sourceRoot: join(root, 'source'),
    pollIntervalMs: 1, waitBudgetMs: 5_000,
    authorize: () => { calls.push(Date.now()); if (Date.now() >= deadline) throw new SessionExpiredError(); },
  }));

  // The caller's own failure, not a narration refusal and not a ledger fault.
  expect(error).toBeInstanceOf(SessionExpiredError);
  expect(error).not.toBeInstanceOf(NarrationProviderError);
  // Nothing was submitted, and nothing was recorded.
  expect(service.posts).toEqual([]);
  expect(status(revisions, workUnitId)).toEqual({ state: 'unrecorded', request_sha256: null });
  expect(rowCount(revisions)).toBe(0);
  // The authority was proved once, and only after the write lock had been waited for.
  expect(calls).toHaveLength(1);
  expect((calls[0] as number) - started).toBeGreaterThanOrEqual(HOLD_MS);
}, 60_000);

it('still takes the first submission, and reuses the same key, when the authorization is current after the same wait', async () => {
  const root = await workspace();
  const databasePath = join(root, 'state.sqlite');
  const revisions = open(databasePath);
  const service = await startService();
  const workUnitId = 'narration-unit-valid';
  const input = {
    revisions, projectId: PROJECT, workUnitId, text: TEXT, config: service.config,
    attemptRoot: join(root, 'attempts'), sourceRoot: join(root, 'source'),
    pollIntervalMs: 1, waitBudgetMs: 5_000,
    authorize: () => { /* still current */ },
  };

  await holdWriteLock(databasePath, HOLD_MS);
  const first = await prepareNarrationCandidate(input);
  expect(first.state).toBe('ready');
  expect(first.replayed_submission).toBe(false);
  expect(service.posts).toHaveLength(1);
  expect(status(revisions, workUnitId)).toEqual({ state: 'accepted', request_sha256: first.request_sha256 });

  // The same key with the same request is resumed, never submitted again.
  const second = await prepareNarrationCandidate(input);
  expect(second.replayed_submission).toBe(true);
  expect(second.request_sha256).toBe(first.request_sha256);
  expect(service.posts).toHaveLength(1);
  expect(status(revisions, workUnitId)).toEqual({ state: 'accepted', request_sha256: first.request_sha256 });
}, 60_000);

/** The adapter's own window: claimed, but nothing sent. */

it('cancels after the claim and before the send, with no request and no frozen work unit', async () => {
  const root = await workspace();
  const revisions = open(join(root, 'state.sqlite'));
  const ledger = ledgerFor(revisions);
  const transport = fakeTransport();
  const controller = new AbortController();
  const workUnitId = 'narration-unit-cancel';
  let calls = 0;

  const error = await rejection(synthesizeDraqivaNarration({
    config: transport.config, ledger, work_unit_id: workUnitId, text: TEXT,
    attempt_root: join(root, 'attempt-cancel'), poll_interval_ms: 1, deadline_ms: 5_000,
    signal: controller.signal, fetcher: transport.fetcher,
    // First call: inside the claim transaction. Second call: immediately before the POST.
    assert_submission_authorized: () => { calls += 1; if (calls === 2) controller.abort(); },
  }));

  expect(calls).toBe(2);
  expect(error).toBeInstanceOf(NarrationProviderError);
  expect((error as NarrationProviderError).code).toBe('NARRATION_CANCELLED');
  expect(transport.posts).toEqual([]);
  // The claim this call created was provably unsent, so it is gone and the key is free.
  expect(status(revisions, workUnitId)).toEqual({ state: 'unrecorded', request_sha256: null });
  expect(ledger.claimIntent(intent({ work_unit_id: workUnitId })).outcome).toBe('claimed');
});

it('leaves nothing recorded for a ledger that cannot retract, because the refusal happens inside the transaction', async () => {
  const root = await workspace();
  const databasePath = join(root, 'state.sqlite');
  const revisions = open(databasePath);
  const store = ledgerFor(revisions);
  // A ledger that cannot prove which call created a claim must not offer the retraction.
  const noRetract: NarrationSubmissionLedger = {
    durability: 'durable',
    claimIntent: (value, options) => store.claimIntent(value, options),
    recordReceipt: (value) => { store.recordReceipt(value); },
  };
  const transport = fakeTransport();
  const workUnitId = 'narration-unit-no-retract';

  await holdWriteLock(databasePath, HOLD_MS);
  const deadline = Date.now() + 150;
  const error = await rejection(synthesizeDraqivaNarration({
    config: transport.config, ledger: noRetract, work_unit_id: workUnitId, text: TEXT,
    attempt_root: join(root, 'attempt-no-retract'), poll_interval_ms: 1, deadline_ms: 5_000,
    fetcher: transport.fetcher,
    assert_submission_authorized: () => { if (Date.now() >= deadline) throw new SessionExpiredError(); },
  }));

  expect(error).toBeInstanceOf(SessionExpiredError);
  expect(transport.posts).toEqual([]);
  // No retraction was available, so only the in-transaction check can leave this clean.
  expect(status(revisions, workUnitId)).toEqual({ state: 'unrecorded', request_sha256: null });
  expect(rowCount(revisions)).toBe(0);
}, 60_000);

it('keeps the claim and never retracts once a request may already be upstream', async () => {
  const root = await workspace();
  const revisions = open(join(root, 'state.sqlite'));
  const ledger = ledgerFor(revisions);
  const transport = fakeTransport();
  const workUnitId = 'narration-unit-unknown';
  transport.submitStatus = 500;

  const error = await rejection(synthesizeDraqivaNarration({
    config: transport.config, ledger, work_unit_id: workUnitId, text: TEXT,
    attempt_root: join(root, 'attempt-unknown'), poll_interval_ms: 1, deadline_ms: 5_000,
    fetcher: transport.fetcher,
  }));
  expect((error as NarrationProviderError).code).toBe('NARRATION_SUBMISSION_OUTCOME_UNKNOWN');
  expect(transport.posts).toHaveLength(1);
  expect(status(revisions, workUnitId).state).toBe('awaiting_receipt');

  // A second call is told the outcome is unknown and is not given the submission again.
  const again = await rejection(synthesizeDraqivaNarration({
    config: transport.config, ledger, work_unit_id: workUnitId, text: TEXT,
    attempt_root: join(root, 'attempt-unknown-2'), poll_interval_ms: 1, deadline_ms: 5_000,
    fetcher: transport.fetcher,
  }));
  expect((again as NarrationProviderError).code).toBe('NARRATION_SUBMISSION_OUTCOME_UNKNOWN');
  expect(transport.posts).toHaveLength(1);
  expect(status(revisions, workUnitId).state).toBe('awaiting_receipt');
});

/** The retraction itself: one claim, this call's, unsent. */

it('retracts only the claim this call created, and only with its own credential', async () => {
  const revisions = open(join(await workspace(), 'state.sqlite'));
  const ledger = ledgerFor(revisions);
  const claimed = ledger.claimIntent(intent());
  if (claimed.outcome !== 'claimed') throw new Error('expected a claim');
  const credential = claimed.claim_credential;

  // Another call's credential, and another request's digest, never retract this claim.
  expect(ledger.releaseClaim({ work_unit_id: 'narration-unit-1', request_sha256: sha256(TEXT), claim_credential: 'not-this-call' })).toBe(false);
  expect(ledger.releaseClaim({ work_unit_id: 'narration-unit-1', request_sha256: sha256('另一段文本。'), claim_credential: credential })).toBe(false);
  expect(ledger.releaseClaim({ work_unit_id: 'narration-unit-2', request_sha256: sha256(TEXT), claim_credential: credential })).toBe(false);
  expect(status(revisions, 'narration-unit-1').state).toBe('awaiting_receipt');

  // A claim written before credentials existed cannot be attributed to anyone.
  revisions.compose((db) => {
    db.prepare('UPDATE operation_idempotency SET transaction_id=? WHERE operation_kind=?').run('', NARRATION_INTENT_OPERATION_KIND);
  });
  expect(ledger.releaseClaim({ work_unit_id: 'narration-unit-1', request_sha256: sha256(TEXT), claim_credential: credential })).toBe(false);
  expect(status(revisions, 'narration-unit-1').state).toBe('awaiting_receipt');

  // The real credential, on the claim this call created, removes exactly that row.
  revisions.compose((db) => {
    db.prepare('UPDATE operation_idempotency SET transaction_id=? WHERE operation_kind=?').run(credential, NARRATION_INTENT_OPERATION_KIND);
  });
  expect(ledger.releaseClaim({ work_unit_id: 'narration-unit-1', request_sha256: sha256(TEXT), claim_credential: credential })).toBe(true);
  expect(status(revisions, 'narration-unit-1')).toEqual({ state: 'unrecorded', request_sha256: null });
  // And the retraction is not repeatable: there is nothing left to remove.
  expect(ledger.releaseClaim({ work_unit_id: 'narration-unit-1', request_sha256: sha256(TEXT), claim_credential: credential })).toBe(false);
});

it('never retracts a claim that has a recorded result', async () => {
  const revisions = open(join(await workspace(), 'state.sqlite'));
  const ledger = ledgerFor(revisions);
  const claimed = ledger.claimIntent(intent());
  if (claimed.outcome !== 'claimed') throw new Error('expected a claim');
  ledger.recordReceipt(receipt());

  expect(ledger.releaseClaim({ work_unit_id: 'narration-unit-1', request_sha256: sha256(TEXT), claim_credential: claimed.claim_credential })).toBe(false);
  expect(status(revisions, 'narration-unit-1')).toEqual({ state: 'accepted', request_sha256: sha256(TEXT) });
  expect(rowCount(revisions)).toBe(2);
  expect(revisions.compose((db) => db.prepare('SELECT COUNT(*) AS n FROM operation_idempotency WHERE operation_kind=?').get(NARRATION_RECEIPT_OPERATION_KIND)))
    .toEqual({ n: 1 });
});
