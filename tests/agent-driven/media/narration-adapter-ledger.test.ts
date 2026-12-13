import { afterEach, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { RevisionStore } from '../../../src/host/projects/revision-store.js';
import { NarrationSubmissionLedgerStore } from '../../../src/host/media/narration-ledger.js';
import { synthesizeDraqivaNarration, type DraqivaNarrationInput } from '../../../src/host/media/draqiva-narration.js';
import {
  NarrationProviderError, type NarrationSynthesisReceipt,
} from '../../../src/host/media/narration-provider.js';
import {
  NARRATION_INTENT_OPERATION_KIND, NARRATION_RECEIPT_OPERATION_KIND,
} from '../../../src/host/media/narration-ledger.js';

/** The adapter wired to the production ledger on a real project SQLite file.
 *
 * Everything here is loopback and synthetic: a `node:http` fixture speaks the
 * routes read from the adjacent Draqiva implementation, and the audio is a PCM
 * WAV this file builds. No shared service is started or stopped, no real voice
 * profile is used and no narration is generated. */

const MODEL_REVISION = '29e01c4e8d000f4bcd70751be16fa94bf3d85a18';
const WORKFLOW_VERSION = 'cosyvoice3-narration-1';
const VOICE_ID = 'fixture_voice';
const PURPOSE = 'narralens-local-narration';
const PROJECT = 'project-alpha';
const TEXT = '这是一段只用于本机测试的合成旁白文本。';

const sha256 = (value: string | Uint8Array): string => createHash('sha256').update(value).digest('hex');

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

interface FixtureState {
  requests: string[];
  posts: string[];
  statuses: string[];
  /** The peer receives the whole POST body and then drops the connection. */
  dropAfterReceive: boolean;
  /** Applied to the task status record only, never to the accepted submission. */
  taskOverride: Record<string, unknown>;
  audio: Uint8Array;
  taskId: string;
  promptId: string;
}

function newState(): FixtureState {
  return {
    requests: [], posts: [], statuses: [], dropAfterReceive: false, taskOverride: {},
    audio: pcmWav(), taskId: 'task-fixture-1', promptId: 'prompt-fixture-1',
  };
}

const servers: Server[] = [];
const roots: string[] = [];
const stores: RevisionStore[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) await new Promise<void>((done) => server.close(() => done()));
  for (const store of stores.splice(0)) { try { store.close(); } catch { /* already closed */ } }
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

async function startFixture(state: FixtureState): Promise<string> {
  let status = 'SUBMITTED';
  const server = createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://127.0.0.1').pathname;
    state.requests.push(`${request.method} ${path}`);
    const json = (code: number, body: unknown): void => {
      const payload = JSON.stringify(body);
      response.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) });
      response.end(payload);
    };
    const failure = (code: number, error: string): void => json(code, { error: { code: error, message: 'not used publicly' } });
    const record = (): Record<string, unknown> => ({
      task_id: state.taskId, prompt_id: state.promptId, voice_id: VOICE_ID,
      workflow_version: WORKFLOW_VERSION, workflow_sha256: sha256('workflow'), model_revision: MODEL_REVISION,
      status, created_at: '2026-12-08T00:00:00+00:00', error: null, result: null,
    });
    if (request.method === 'GET' && path === '/health') { json(200, { status: 'ok', service: 'draqiva' }); return; }
    if (request.method === 'GET' && path === '/health/comfyui') {
      json(200, { status: 'ok', version: '0.3.0', workflow_version: WORKFLOW_VERSION, workflow_sha256: sha256('workflow'), model_revision: MODEL_REVISION });
      return;
    }
    if (request.method === 'GET' && path === `/api/v1/voices/${VOICE_ID}`) {
      json(200, {
        voice_id: VOICE_ID, display_name: 'Fixture voice', reference_text: '参考文本',
        authorization_status: 'authorized', authorization_scope: PURPOSE,
        reference_sha256: sha256('reference-bytes'),
      });
      return;
    }
    if (request.method === 'POST' && path === '/api/v1/voiceover/generate') {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        state.posts.push(Buffer.concat(chunks).toString('utf8'));
        // The peer has the whole request; it answers nothing at all.
        if (state.dropAfterReceive) { request.socket.destroy(); return; }
        status = 'SUBMITTED';
        json(202, record());
      });
      return;
    }
    const taskMatch = /^\/api\/v1\/tasks\/([^/]+)(\/result|\/audio)?$/.exec(path);
    if (request.method === 'GET' && taskMatch) {
      const id = taskMatch[1], suffix = taskMatch[2];
      if (id !== state.taskId) { failure(404, 'TASK_NOT_FOUND'); return; }
      if (!suffix) {
        if (state.statuses.length) status = state.statuses.shift() as string;
        json(200, { ...record(), ...state.taskOverride });
        return;
      }
      if (status !== 'COMPLETED') { failure(409, 'TASK_NOT_READY'); return; }
      if (suffix === '/result') {
        const frames = (state.audio.byteLength - 44) / 2;
        json(200, {
          duration_seconds: frames / 16_000, sample_rate: 16_000, channels: 1, bits_per_sample: 16,
          format: 'wav', sha256: sha256(state.audio), bytes: state.audio.byteLength,
          task_id: state.taskId, prompt_id: state.promptId, download_url: `/api/v1/tasks/${state.taskId}/audio`,
        });
        return;
      }
      response.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': state.audio.byteLength });
      response.end(Buffer.from(state.audio));
      return;
    }
    failure(404, 'NOT_FOUND');
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', () => done()));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('fixture did not bind');
  return `http://127.0.0.1:${address.port}`;
}

function open(path: string): RevisionStore {
  const store = new RevisionStore(path);
  stores.push(store);
  return store;
}

async function workspace(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'narralens-narration-wired-'));
  roots.push(root);
  return root;
}

function call(baseUrl: string, ledger: NarrationSubmissionLedgerStore, attempt: string, overrides: Partial<DraqivaNarrationInput> = {}): Promise<NarrationSynthesisReceipt> {
  return synthesizeDraqivaNarration({
    config: { base_url: baseUrl, voice_id: VOICE_ID, authorization_purpose: PURPOSE, model_revision: MODEL_REVISION },
    ledger, work_unit_id: 'narration-unit-1', text: TEXT, attempt_root: attempt,
    poll_interval_ms: 1, deadline_ms: 5_000, ...overrides,
  });
}

async function refusal(promise: Promise<unknown>): Promise<NarrationProviderError> {
  try { await promise; } catch (error) {
    expect(error).toBeInstanceOf(NarrationProviderError);
    return error as NarrationProviderError;
  }
  throw new Error('expected a controlled refusal');
}

function rows(store: RevisionStore, sql: string): Record<string, unknown>[] {
  return store.compose((db) => db.prepare(sql).all() as unknown as Record<string, unknown>[]);
}

it('submits once, then reuses the same task and the same PCM digest after the SQLite file is closed and reopened', async () => {
  const state = newState(), root = await workspace(), base = await startFixture(state);
  const path = join(root, 'state.sqlite');
  state.statuses = ['RUNNING', 'COMPLETED'];

  const first = await call(base, new NarrationSubmissionLedgerStore({ revisions: open(path), project_id: PROJECT }), join(root, 'attempt-1'));
  expect(state.posts).toHaveLength(1);
  expect(first.replayed_submission).toBe(false);

  // Every connection is closed; what survives is the file.
  for (const store of stores.splice(0)) store.close();

  const reopened = open(path);
  state.statuses = ['COMPLETED'];
  const second = await call(base, new NarrationSubmissionLedgerStore({ revisions: reopened, project_id: PROJECT }), join(root, 'attempt-2'));

  // No second submission, and the same upstream task.
  expect(state.posts).toHaveLength(1);
  expect(second.replayed_submission).toBe(true);
  expect(second.task_id).toBe(first.task_id);
  expect(second.prompt_id).toBe(first.prompt_id);
  expect(second.request_sha256).toBe(first.request_sha256);
  // The same PCM artifact, by digest and by bytes.
  expect(second.sha256).toBe(first.sha256);
  expect(second.bytes).toBe(first.bytes);
  expect(sha256(await readFile(second.output_path))).toBe(sha256(await readFile(first.output_path)));
  expect(sha256(await readFile(second.output_path))).toBe(sha256(state.audio));

  // The durable record holds one claim and one result, and no narration text.
  const recorded = rows(reopened, 'SELECT operation_kind, idempotency_key, response_json FROM operation_idempotency ORDER BY operation_kind');
  expect(recorded.map((row) => row.operation_kind)).toEqual([NARRATION_INTENT_OPERATION_KIND, NARRATION_RECEIPT_OPERATION_KIND]);
  expect(recorded.every((row) => row.idempotency_key === 'narration-unit-1')).toBe(true);
  expect(recorded.some((row) => String(row.response_json).includes(TEXT))).toBe(false);
});

it('refuses a resumed task whose recorded voice or workflow binding is not the claimed one', async () => {
  const state = newState(), root = await workspace(), base = await startFixture(state);
  const path = join(root, 'state.sqlite');
  state.statuses = ['COMPLETED'];
  await call(base, new NarrationSubmissionLedgerStore({ revisions: open(path), project_id: PROJECT }), join(root, 'attempt-1'));
  expect(state.posts).toHaveLength(1);

  for (const store of stores.splice(0)) store.close();
  const reopened = open(path);
  const ledger = new NarrationSubmissionLedgerStore({ revisions: reopened, project_id: PROJECT });

  // The resumed task reports a voice this work unit was never claimed for.
  state.statuses = ['COMPLETED'];
  state.taskOverride = { voice_id: 'another_voice' };
  const foreignVoice = await refusal(call(base, ledger, join(root, 'attempt-2')));
  expect(foreignVoice.code).toBe('NARRATION_TASK_ATTRIBUTION_MISMATCH');

  // The resumed task reports a workflow this work unit was never claimed under.
  state.statuses = ['COMPLETED'];
  state.taskOverride = { workflow_sha256: sha256('a different workflow graph') };
  const foreignWorkflow = await refusal(call(base, ledger, join(root, 'attempt-3')));
  expect(foreignWorkflow.code).toBe('NARRATION_TASK_ATTRIBUTION_MISMATCH');

  // Neither refusal produced a second submission or a usable asset.
  expect(state.posts).toHaveLength(1);
  await expect(readFile(join(root, 'attempt-2', 'narration.wav'))).rejects.toThrow();
  await expect(readFile(join(root, 'attempt-3', 'narration.wav'))).rejects.toThrow();
});

it('never posts again when the peer received the submission and then dropped the connection', async () => {
  const state = newState(), root = await workspace(), base = await startFixture(state);
  const path = join(root, 'state.sqlite');
  state.dropAfterReceive = true;

  const first = await refusal(call(base, new NarrationSubmissionLedgerStore({ revisions: open(path), project_id: PROJECT }), join(root, 'attempt-1')));
  expect(first.code).toBe('NARRATION_SUBMISSION_OUTCOME_UNKNOWN');
  expect(state.posts).toHaveLength(1);
  // The claim survives the failure: the outcome is unknown, not "not submitted".
  expect(rows(open(path), 'SELECT operation_kind FROM operation_idempotency')).toHaveLength(1);

  for (const store of stores.splice(0)) store.close();
  state.dropAfterReceive = false;
  state.statuses = ['COMPLETED'];

  // Reopening the database must not turn an unknown outcome into a second submission.
  const second = await refusal(call(base, new NarrationSubmissionLedgerStore({ revisions: open(path), project_id: PROJECT }), join(root, 'attempt-2')));
  expect(second.code).toBe('NARRATION_SUBMISSION_OUTCOME_UNKNOWN');
  expect(state.posts).toHaveLength(1);
  // The refusal tells the operator what to do next instead of resubmitting.
  expect(second.message).toContain('inspect the service');
});
