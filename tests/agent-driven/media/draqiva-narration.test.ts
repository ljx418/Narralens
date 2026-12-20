import { afterEach, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { access, mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { synthesizeDraqivaNarration, type DraqivaNarrationInput } from '../../../src/host/media/draqiva-narration.js';
import {
  NarrationProviderError, type NarrationSubmissionIntent, type NarrationSubmissionLedger,
  type NarrationSubmissionReceipt, type NarrationSynthesisReceipt,
} from '../../../src/host/media/narration-provider.js';

/** Real HTTP against a loopback fixture that speaks the routes and envelopes read
 * from the adjacent Draqiva implementation. No mock transport, no stand-in voice:
 * the fixture only replaces the service process, never the adapter's own checks.
 *
 * The ledger below is a file-backed port double, so this file exercises the
 * adapter's side of the contract. The production ledger — the one that must hold
 * across two connections and a restart — is exercised in narration-ledger.test.ts. */

const sha256 = (value: string | Uint8Array): string => createHash('sha256').update(value).digest('hex');

const MODEL_REVISION = '29e01c4e8d000f4bcd70751be16fa94bf3d85a18';
const WORKFLOW_VERSION = 'cosyvoice3-narration-1';
const WORKFLOW_SHA256 = sha256('workflow');
const VOICE_ID = 'fixture_voice';
const PURPOSE = 'narralens-local-narration';
const TEXT = '这是一段只用于本机测试的合成旁白文本。';
/** Free text the service may put in an error body. It must never reach a public message. */
const UPSTREAM_LEAK = `${TEXT} /srv/draqiva/private/voices/fixture_voice.wav`;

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
  health: Record<string, unknown>;
  comfy: Record<string, unknown>;
  profile: Record<string, unknown> | null;
  statuses: string[];
  submitStatus: number | null;
  audio: Uint8Array;
  /** What the /result envelope describes; defaults to the served audio. */
  resultAudio: Uint8Array | null;
  resultOverride: Record<string, unknown>;
  taskOverride: Record<string, unknown>;
  taskId: string;
  promptId: string;
}

function newState(): FixtureState {
  return {
    requests: [], posts: [],
    health: { status: 'ok', service: 'draqiva' },
    comfy: { status: 'ok', version: '0.3.0', workflow_version: WORKFLOW_VERSION, workflow_sha256: WORKFLOW_SHA256, model_revision: MODEL_REVISION },
    profile: {
      voice_id: VOICE_ID, display_name: 'Fixture voice', language: 'zh-CN', reference_text: '参考文本',
      authorization_status: 'authorized', authorization_scope: PURPOSE,
      reference_audio: 'reference.wav', source_audio: 'source.wav', created_at: '2026-12-08T00:00:00+00:00',
      reference_sha256: sha256('reference-bytes'),
      reference_metadata: { duration_seconds: 3, sample_rate: 16_000, channels: 1, bits_per_sample: 16 },
    },
    statuses: [], submitStatus: null, audio: pcmWav(), resultAudio: null, resultOverride: {}, taskOverride: {},
    taskId: 'task-fixture-1', promptId: 'prompt-fixture-1',
  };
}

const servers: Server[] = [];
const roots: string[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) await new Promise<void>((done) => server.close(() => done()));
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

async function startFixture(state: FixtureState): Promise<string> {
  let status = 'SUBMITTED';
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const path = url.pathname;
    state.requests.push(`${request.method} ${path}`);
    const json = (code: number, body: unknown): void => {
      const payload = JSON.stringify(body);
      response.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) });
      response.end(payload);
    };
    const failure = (code: number, error: string, message: string): void => json(code, { error: { code: error, message } });
    const record = (): Record<string, unknown> => ({
      task_id: state.taskId, prompt_id: state.promptId, voice_id: VOICE_ID,
      workflow_version: WORKFLOW_VERSION, workflow_sha256: WORKFLOW_SHA256, model_revision: MODEL_REVISION,
      status, created_at: '2026-12-08T00:00:00+00:00', accepted_epoch: 1, error: null, result: null, ...state.taskOverride,
    });
    if (request.method === 'GET' && path === '/health') { json(200, state.health); return; }
    if (request.method === 'GET' && path === '/health/comfyui') { json(200, state.comfy); return; }
    if (request.method === 'GET' && path.startsWith('/api/v1/voices/')) {
      const id = path.slice('/api/v1/voices/'.length);
      if (!state.profile || id !== state.profile.voice_id) { failure(404, 'VOICE_NOT_FOUND', `Unknown voice ${id}: ${UPSTREAM_LEAK}`); return; }
      json(200, state.profile);
      return;
    }
    if (request.method === 'POST' && path === '/api/v1/voiceover/generate') {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        state.posts.push(Buffer.concat(chunks).toString('utf8'));
        if (state.submitStatus !== null) { failure(state.submitStatus, 'GENERATION_FAILED', UPSTREAM_LEAK); return; }
        status = 'SUBMITTED';
        json(202, record());
      });
      return;
    }
    const taskMatch = /^\/api\/v1\/tasks\/([^/]+)(\/result|\/audio)?$/.exec(path);
    if (request.method === 'GET' && taskMatch) {
      const id = taskMatch[1], suffix = taskMatch[2];
      if (id !== state.taskId) { failure(404, 'TASK_NOT_FOUND', `Unknown task ${id}: ${UPSTREAM_LEAK}`); return; }
      if (!suffix) {
        if (state.statuses.length) status = state.statuses.shift() as string;
        if (status === 'FAILED') { json(200, { ...record(), error: { code: 'GENERATION_FAILED', message: UPSTREAM_LEAK } }); return; }
        json(200, record());
        return;
      }
      if (status === 'FAILED') { failure(409, 'GENERATION_FAILED', UPSTREAM_LEAK); return; }
      if (status !== 'COMPLETED') { failure(409, 'TASK_NOT_READY', 'Audio is still being generated.'); return; }
      if (suffix === '/result') {
        const described = state.resultAudio ?? state.audio;
        const frames = (described.byteLength - 44) / 2;
        json(200, {
          duration_seconds: frames / 16_000, sample_rate: 16_000, channels: 1, bits_per_sample: 16,
          format: 'wav', sha256: sha256(described), bytes: described.byteLength,
          task_id: state.taskId, prompt_id: state.promptId, download_url: `/api/v1/tasks/${state.taskId}/audio`,
          ...state.resultOverride,
        });
        return;
      }
      response.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': state.audio.byteLength });
      response.end(Buffer.from(state.audio));
      return;
    }
    failure(404, 'NOT_FOUND', 'Unknown route.');
  });
  servers.push(server);
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', () => done()));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('fixture did not bind');
  return `http://127.0.0.1:${address.port}`;
}

/** A durable port double: immutable files that survive a new ledger object.
 * Exclusive creation is the claim; a second claim never overwrites. */
function fileLedger(directory: string): NarrationSubmissionLedger {
  const read = (name: string): unknown => {
    try { return JSON.parse(readFileSync(join(directory, name), 'utf8')); } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  };
  return {
    durability: 'durable',
    claimIntent: (intent) => {
      const existing = read(`${intent.work_unit_id}.intent.json`) as NarrationSubmissionIntent | null;
      if (existing) {
        if (existing.request_sha256 !== intent.request_sha256) return { outcome: 'conflict' };
        const receipt = read(`${intent.work_unit_id}.receipt.json`) as NarrationSubmissionReceipt | null;
        return receipt ? { outcome: 'replay', intent: existing, receipt } : { outcome: 'held', intent: existing };
      }
      writeFileSync(join(directory, `${intent.work_unit_id}.intent.json`), JSON.stringify(intent) + '\n', { flag: 'wx' });
      return { outcome: 'claimed', intent, claim_credential: `fixture-claim:${intent.work_unit_id}` };
    },
    recordReceipt: (receipt) => {
      writeFileSync(join(directory, `${receipt.work_unit_id}.receipt.json`), JSON.stringify(receipt) + '\n', { flag: 'wx' });
    },
  };
}

async function workspace(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'narralens-draqiva-'));
  roots.push(root);
  await mkdir(join(root, 'ledger'));
  return root;
}

function input(baseUrl: string, root: string, attempt: string, workUnitId: string, overrides: Partial<DraqivaNarrationInput> = {}): DraqivaNarrationInput {
  return {
    config: { base_url: baseUrl, voice_id: VOICE_ID, authorization_purpose: PURPOSE, model_revision: MODEL_REVISION },
    ledger: fileLedger(join(root, 'ledger')),
    work_unit_id: workUnitId,
    text: TEXT,
    attempt_root: join(root, attempt),
    poll_interval_ms: 1,
    deadline_ms: 5_000,
    ...overrides,
  };
}

async function refusal(promise: Promise<unknown>): Promise<NarrationProviderError> {
  try { await promise; } catch (error) {
    expect(error).toBeInstanceOf(NarrationProviderError);
    return error as NarrationProviderError;
  }
  throw new Error('expected a controlled refusal');
}

async function expectNoAsset(root: string, attempt: string): Promise<void> {
  await expect(access(join(root, attempt, 'receipt.json'))).rejects.toThrow();
  await expect(access(join(root, attempt, 'narration.wav'))).rejects.toThrow();
}

it('submits once and verifies status, attribution, size and WAV content before writing a receipt', async () => {
  const state = newState(), root = await workspace(), base = await startFixture(state);
  state.statuses = ['RUNNING', 'POST_PROCESSING', 'COMPLETED'];
  const receipt = await synthesizeDraqivaNarration(input(base, root, 'attempt-1', 'work-unit-1'));
  expect(state.posts).toHaveLength(1);
  const stored = await readFile(join(root, 'attempt-1', 'request.json'), 'utf8');
  expect(state.posts[0]).toBe(stored);
  expect(JSON.parse(stored)).toEqual({
    voice_id: VOICE_ID, script: { content: TEXT, format: 'plain_text' },
    delivery: { style: 'professional_narration', emotion: 'engaging', speed: 'normal', pause_policy: 'natural', extra_instruction: '' },
    output: { format: 'wav' },
  });
  const bytes = await readFile(receipt.output_path);
  expect(receipt).toMatchObject({
    format: 'narralens.narration-synthesis@1', provider: 'draqiva-cosyvoice3', provider_service: 'draqiva',
    work_unit_id: 'work-unit-1', voice_id: VOICE_ID, voice_reference_sha256: sha256('reference-bytes'),
    authorization_status: 'authorized', authorization_purpose: PURPOSE, authorization_scope: PURPOSE,
    request_sha256: sha256(stored), task_id: 'task-fixture-1', prompt_id: 'prompt-fixture-1',
    workflow_version: WORKFLOW_VERSION, model_revision: MODEL_REVISION,
    sha256: sha256(state.audio), bytes: state.audio.byteLength, duration_seconds: 0.1,
    pcm: { sample_rate: 16_000, channels: 1, bits_per_sample: 16, frames: 1_600 },
    synthesis_completed: true, human_voice_quality_accepted: false, replayed_submission: false,
  });
  expect(sha256(bytes)).toBe(receipt.sha256);
  expect(JSON.parse(await readFile(join(root, 'attempt-1', 'receipt.json'), 'utf8'))).toEqual(receipt);
  // The shared ledger keeps recovery facts only; the narration text is never copied into it.
  const ledgerIntent = JSON.parse(await readFile(join(root, 'ledger', 'work-unit-1.intent.json'), 'utf8')) as Record<string, unknown>;
  expect(ledgerIntent).toEqual({
    format: 'narralens.narration-submission-intent@1', work_unit_id: 'work-unit-1', provider: 'draqiva-cosyvoice3',
    request_sha256: receipt.request_sha256, voice_id: VOICE_ID, voice_reference_sha256: sha256('reference-bytes'),
    model_revision: MODEL_REVISION, workflow_version: WORKFLOW_VERSION, workflow_sha256: WORKFLOW_SHA256,
  });
  expect(JSON.stringify(ledgerIntent)).not.toContain(TEXT);
  const ledgerReceipt = JSON.parse(await readFile(join(root, 'ledger', 'work-unit-1.receipt.json'), 'utf8')) as NarrationSubmissionReceipt;
  expect(ledgerReceipt).toMatchObject({ work_unit_id: 'work-unit-1', request_sha256: receipt.request_sha256, task_id: 'task-fixture-1', prompt_id: 'prompt-fixture-1' });
});

it('replays a settled submission from the durable ledger without a second POST', async () => {
  const state = newState(), root = await workspace(), base = await startFixture(state);
  state.statuses = ['COMPLETED'];
  const first = await synthesizeDraqivaNarration(input(base, root, 'attempt-1', 'work-unit-1'));
  state.statuses = ['COMPLETED'];
  const second = await synthesizeDraqivaNarration(input(base, root, 'attempt-2', 'work-unit-1'));
  expect(state.posts).toHaveLength(1);
  expect(second.replayed_submission).toBe(true);
  expect(second.task_id).toBe(first.task_id);
  expect(second.request_sha256).toBe(first.request_sha256);
  expect(second.sha256).toBe(first.sha256);
  await expect(access(join(root, 'attempt-2', 'receipt.json'))).resolves.toBeUndefined();
});

it('refuses to resubmit when the first submission outcome is unknown', async () => {
  const state = newState(), root = await workspace(), base = await startFixture(state);
  state.submitStatus = 500;
  const first = await refusal(synthesizeDraqivaNarration(input(base, root, 'attempt-1', 'work-unit-1')));
  expect(first.code).toBe('NARRATION_SUBMISSION_OUTCOME_UNKNOWN');
  expect(first.http_status).toBe(500);
  expect(state.posts).toHaveLength(1);
  await expectNoAsset(root, 'attempt-1');
  expect(JSON.parse(await readFile(join(root, 'attempt-1', 'failed.json'), 'utf8'))).toMatchObject({
    state: 'failed', reason: 'NARRATION_SUBMISSION_OUTCOME_UNKNOWN', usable_asset: false,
  });
  const second = await refusal(synthesizeDraqivaNarration(input(base, root, 'attempt-2', 'work-unit-1')));
  expect(second.code).toBe('NARRATION_SUBMISSION_OUTCOME_UNKNOWN');
  expect(state.posts).toHaveLength(1);
  await expectNoAsset(root, 'attempt-2');
});

it('refuses a different request under the same work unit', async () => {
  const state = newState(), root = await workspace(), base = await startFixture(state);
  state.statuses = ['COMPLETED'];
  await synthesizeDraqivaNarration(input(base, root, 'attempt-1', 'work-unit-1'));
  const conflict = await refusal(synthesizeDraqivaNarration(input(base, root, 'attempt-2', 'work-unit-1', { text: '另一段文本。' })));
  expect(conflict.code).toBe('NARRATION_SUBMISSION_KEY_CONFLICT');
  expect(state.posts).toHaveLength(1);
});

it('requires a durable ledger before it contacts the service', async () => {
  const state = newState(), root = await workspace(), base = await startFixture(state);
  const missing = await refusal(synthesizeDraqivaNarration({ ...input(base, root, 'attempt-1', 'work-unit-1'), ledger: undefined as unknown as NarrationSubmissionLedger }));
  expect(missing.code).toBe('NARRATION_LEDGER_REQUIRED');
  const ephemeral = { ...fileLedger(join(root, 'ledger')), durability: 'ephemeral' } as unknown as NarrationSubmissionLedger;
  const notDurable = await refusal(synthesizeDraqivaNarration({ ...input(base, root, 'attempt-2', 'work-unit-1'), ledger: ephemeral }));
  expect(notDurable.code).toBe('NARRATION_LEDGER_NOT_DURABLE');
  expect(state.requests).toEqual([]);
  expect(state.posts).toEqual([]);
});

it('refuses when the service is unreachable', async () => {
  const state = newState(), root = await workspace(), base = await startFixture(state);
  for (const server of servers.splice(0)) await new Promise<void>((done) => server.close(() => done()));
  const refused = await refusal(synthesizeDraqivaNarration(input(base, root, 'attempt-1', 'work-unit-1')));
  expect(refused.code).toBe('NARRATION_SERVICE_UNREACHABLE');
  await expectNoAsset(root, 'attempt-1');
});

it('authorises the voice only for the exact purpose the profile publishes', async () => {
  const state = newState(), root = await workspace(), base = await startFixture(state);
  state.profile = { ...(state.profile as Record<string, unknown>), authorization_status: 'unauthorized' };
  const unauthorized = await refusal(synthesizeDraqivaNarration(input(base, root, 'attempt-1', 'work-unit-1')));
  expect(unauthorized.code).toBe('NARRATION_VOICE_NOT_AUTHORIZED');

  // A sentence that merely mentions the purpose is not an authorisation for it.
  state.profile = { ...(state.profile as Record<string, unknown>), authorization_status: 'authorized', authorization_scope: `User authorized ${PURPOSE} for local tests` };
  const mentioned = await refusal(synthesizeDraqivaNarration(input(base, root, 'attempt-2', 'work-unit-2')));
  expect(mentioned.code).toBe('NARRATION_VOICE_PURPOSE_MISMATCH');

  // A different purpose is not this purpose.
  state.profile = { ...(state.profile as Record<string, unknown>), authorization_scope: `${PURPOSE}-extended` };
  const extended = await refusal(synthesizeDraqivaNarration(input(base, root, 'attempt-3', 'work-unit-3')));
  expect(extended.code).toBe('NARRATION_VOICE_PURPOSE_MISMATCH');

  state.profile = null;
  const missing = await refusal(synthesizeDraqivaNarration(input(base, root, 'attempt-4', 'work-unit-4')));
  expect(missing.code).toBe('NARRATION_VOICE_NOT_FOUND');
  expect(state.posts).toEqual([]);

  // Surrounding whitespace is trimmed on both sides, then compared exactly.
  state.profile = { ...newState().profile as Record<string, unknown>, authorization_scope: `  ${PURPOSE}\n` };
  state.statuses = ['COMPLETED'];
  const accepted = await synthesizeDraqivaNarration(input(base, root, 'attempt-5', 'work-unit-5'));
  expect(accepted.authorization_scope).toBe(PURPOSE);
  expect(state.posts).toHaveLength(1);
});

it('refuses a model revision the service does not confirm', async () => {
  const state = newState(), root = await workspace(), base = await startFixture(state);
  state.comfy = { ...state.comfy, model_revision: 'a-different-revision' };
  const refused = await refusal(synthesizeDraqivaNarration(input(base, root, 'attempt-1', 'work-unit-1')));
  expect(refused.code).toBe('NARRATION_MODEL_REVISION_MISMATCH');
  expect(state.posts).toEqual([]);
});

it('refuses a replay whose voice reference or model binding changed', async () => {
  const state = newState(), root = await workspace(), base = await startFixture(state);
  state.statuses = ['COMPLETED'];
  await synthesizeDraqivaNarration(input(base, root, 'attempt-1', 'work-unit-1'));

  state.statuses = ['COMPLETED'];
  state.profile = { ...(state.profile as Record<string, unknown>), reference_sha256: sha256('a new reference recording') };
  const voice = await refusal(synthesizeDraqivaNarration(input(base, root, 'attempt-2', 'work-unit-1')));
  expect(voice.code).toBe('NARRATION_REPLAY_VOICE_CHANGED');
  await expectNoAsset(root, 'attempt-2');

  state.profile = { ...(state.profile as Record<string, unknown>), reference_sha256: sha256('reference-bytes') };
  state.statuses = ['COMPLETED'];
  state.comfy = { ...state.comfy, workflow_sha256: sha256('a different workflow graph') };
  const binding = await refusal(synthesizeDraqivaNarration(input(base, root, 'attempt-3', 'work-unit-1')));
  expect(binding.code).toBe('NARRATION_REPLAY_BINDING_CHANGED');
  await expectNoAsset(root, 'attempt-3');

  // The old result is never presented as the result of the new binding, and no
  // second submission is made to obtain one.
  expect(state.posts).toHaveLength(1);
});

it('refuses a failed task, an unsupported status and a foreign result without a receipt', async () => {
  const state = newState(), root = await workspace(), base = await startFixture(state);
  state.statuses = ['FAILED'];
  const failed = await refusal(synthesizeDraqivaNarration(input(base, root, 'attempt-1', 'work-unit-1')));
  expect(failed.code).toBe('NARRATION_TASK_FAILED');
  expect(failed.service_code).toBe('GENERATION_FAILED');
  await expectNoAsset(root, 'attempt-1');

  state.statuses = ['PAUSED_BY_SOMEONE'];
  const unsupported = await refusal(synthesizeDraqivaNarration(input(base, root, 'attempt-2', 'work-unit-2')));
  expect(unsupported.code).toBe('NARRATION_TASK_STATUS_UNSUPPORTED');

  state.statuses = ['COMPLETED'];
  state.resultOverride = { task_id: 'task-of-another-submission' };
  const foreign = await refusal(synthesizeDraqivaNarration(input(base, root, 'attempt-3', 'work-unit-3')));
  expect(foreign.code).toBe('NARRATION_TASK_ATTRIBUTION_MISMATCH');
  await expectNoAsset(root, 'attempt-3');
  expect(state.posts).toHaveLength(3);
});

it('refuses a download whose bytes, digest or WAV content disagree with the service', async () => {
  const state = newState(), root = await workspace(), base = await startFixture(state);
  state.statuses = ['COMPLETED'];
  const original = state.audio;
  state.resultAudio = original;
  state.audio = pcmWav(16_000, 1, 16, 800);
  const size = await refusal(synthesizeDraqivaNarration(input(base, root, 'attempt-1', 'work-unit-1')));
  expect(size.code).toBe('NARRATION_AUDIO_MISMATCH');
  await expectNoAsset(root, 'attempt-1');

  state.resultAudio = null;
  state.audio = original;
  state.statuses = ['COMPLETED'];
  state.resultOverride = { sha256: sha256('a different artifact') };
  const digest = await refusal(synthesizeDraqivaNarration(input(base, root, 'attempt-2', 'work-unit-2')));
  expect(digest.code).toBe('NARRATION_AUDIO_MISMATCH');

  state.statuses = ['COMPLETED'];
  state.resultOverride = { sample_rate: 48_000 };
  const content = await refusal(synthesizeDraqivaNarration(input(base, root, 'attempt-3', 'work-unit-3')));
  expect(content.code).toBe('NARRATION_AUDIO_MISMATCH');
  await expectNoAsset(root, 'attempt-3');
  expect(state.posts).toHaveLength(3);
});

it('stops on cancellation and later resumes the same task instead of submitting again', async () => {
  const state = newState(), root = await workspace(), base = await startFixture(state);
  state.statuses = ['RUNNING'];
  const controller = new AbortController();
  const pending = synthesizeDraqivaNarration(input(base, root, 'attempt-1', 'work-unit-1', { signal: controller.signal }));
  setTimeout(() => controller.abort(), 25);
  const cancelled = await refusal(pending);
  expect(cancelled.code).toBe('NARRATION_CANCELLED');
  await expectNoAsset(root, 'attempt-1');
  expect(state.posts).toHaveLength(1);

  state.statuses = ['COMPLETED'];
  const resumed = await synthesizeDraqivaNarration(input(base, root, 'attempt-2', 'work-unit-1'));
  expect(state.posts).toHaveLength(1);
  expect(resumed.replayed_submission).toBe(true);
  expect(resumed.task_id).toBe('task-fixture-1');
});

it('refuses an unusable script, configuration or attempt directory before any request', async () => {
  const state = newState(), root = await workspace(), base = await startFixture(state);
  const cases: [Partial<DraqivaNarrationInput>, string][] = [
    [{ text: '含控制令牌的文本 <|end' }, 'NARRATION_REQUEST_INVALID'],
    [{ text: '停顿标记 [pause=500ms] 只能用于 light_markup' }, 'NARRATION_REQUEST_INVALID'],
    [{ text: `控制字符${String.fromCharCode(7)}` }, 'NARRATION_REQUEST_INVALID'],
    [{ text: '   ' }, 'NARRATION_REQUEST_INVALID'],
    [{ text: TEXT, script_format: 'light_markup', delivery: { extra_instruction: '提示 <|token' } }, 'NARRATION_REQUEST_INVALID'],
    [{ text: TEXT, delivery: { speed: 'turbo' as unknown as 'fast' } }, 'NARRATION_REQUEST_INVALID'],
    [{ text: TEXT, config: { base_url: 'https://example.org', voice_id: VOICE_ID, authorization_purpose: PURPOSE, model_revision: MODEL_REVISION } }, 'NARRATION_CONFIG_INVALID'],
    [{ text: TEXT, config: { base_url: base, voice_id: VOICE_ID, authorization_purpose: '', model_revision: MODEL_REVISION } }, 'NARRATION_CONFIG_INVALID'],
    [{ text: TEXT, work_unit_id: 'not path safe' }, 'NARRATION_CONFIG_INVALID'],
  ];
  for (const [index, [overrides, code]] of cases.entries()) {
    const refused = await refusal(synthesizeDraqivaNarration(input(base, root, `attempt-${index}`, `work-unit-${index}`, overrides)));
    expect(refused.code).toBe(code);
  }
  await mkdir(join(root, 'attempt-existing'));
  const exists = await refusal(synthesizeDraqivaNarration(input(base, root, 'attempt-existing', 'work-unit-existing')));
  expect(exists.code).toBe('NARRATION_ATTEMPT_EXISTS');
  expect(state.requests).toEqual([]);
});

it('refuses every base URL that is not a literal loopback address, and sends nothing', async () => {
  const root = await workspace();
  const attempted: string[] = [];
  const spy = (async (target: unknown) => { attempted.push(String(target)); throw new Error('must not be called'); }) as unknown as typeof fetch;
  // A host name is refused even though it normally resolves to loopback: the socket
  // is not proven to connect back to this machine.
  const bases = ['http://localhost:8090', 'http://LOCALHOST:8090', 'http://localhost.:8090', 'http://[::ffff:127.0.0.1]:8090',
    'http://198.51.100.7:8090', 'https://127.0.0.1:8090', 'http://127.0.0.1:8090/api'];
  for (const [index, base_url] of bases.entries()) {
    const refused = await refusal(synthesizeDraqivaNarration(input(base_url, root, `attempt-${index}`, `work-unit-${index}`, { fetcher: spy })));
    expect(refused.code).toBe('NARRATION_CONFIG_INVALID');
  }
  // No request, no body and no attempt directory: the narration text never left the Host.
  expect(attempted).toEqual([]);
  await expect(access(join(root, 'attempt-0'))).rejects.toMatchObject({ code: 'ENOENT' });
});

it('refuses when the accepted task cannot be persisted, instead of leaving an unrecorded submission', async () => {
  const state = newState(), root = await workspace(), base = await startFixture(state);
  state.statuses = ['COMPLETED'];
  const ledger = fileLedger(join(root, 'ledger'));
  const refusing: NarrationSubmissionLedger = { ...ledger, recordReceipt: () => { throw new Error('storage unavailable'); } };
  const refused = await refusal(synthesizeDraqivaNarration({ ...input(base, root, 'attempt-1', 'work-unit-1'), ledger: refusing }));
  expect(refused.code).toBe('NARRATION_SUBMISSION_OUTCOME_UNKNOWN');
  expect(refused.message).toContain('task-fixture-1');
  await expectNoAsset(root, 'attempt-1');
  const replay = await refusal(synthesizeDraqivaNarration(input(base, root, 'attempt-2', 'work-unit-1')));
  expect(replay.code).toBe('NARRATION_SUBMISSION_OUTCOME_UNKNOWN');
  expect(state.posts).toHaveLength(1);
});

it('keeps narration text, private paths and upstream free text out of public messages', async () => {
  const state = newState(), root = await workspace(), base = await startFixture(state);
  const attempt = join(root, 'attempt-1');
  state.submitStatus = 500;
  const submission = await refusal(synthesizeDraqivaNarration(input(base, root, 'attempt-1', 'work-unit-1')));
  expect(submission.code).toBe('NARRATION_SUBMISSION_OUTCOME_UNKNOWN');

  state.submitStatus = null;
  state.statuses = ['FAILED'];
  const failed = await refusal(synthesizeDraqivaNarration(input(base, root, 'attempt-2', 'work-unit-2')));
  expect(failed.code).toBe('NARRATION_TASK_FAILED');

  state.profile = null;
  const missing = await refusal(synthesizeDraqivaNarration(input(base, root, 'attempt-3', 'work-unit-3')));
  expect(missing.code).toBe('NARRATION_VOICE_NOT_FOUND');

  for (const error of [submission, failed, missing]) {
    expect(error.message).not.toContain(TEXT);
    expect(error.message).not.toContain(UPSTREAM_LEAK);
    expect(error.message).not.toContain('/srv/draqiva');
    expect(error.message).not.toContain(attempt);
    expect(error.message).not.toContain(root);
    expect(error.message.length).toBeLessThan(400);
  }
  // The controlled service code is kept: it locates the failure without carrying text.
  expect(failed.service_code).toBe('GENERATION_FAILED');
});

it('records the exact submitted bytes and never signs a human voice acceptance', async () => {
  const state = newState(), root = await workspace(), base = await startFixture(state);
  state.statuses = ['COMPLETED'];
  const receipt: NarrationSynthesisReceipt = await synthesizeDraqivaNarration(input(base, root, 'attempt-1', 'work-unit-1', {
    script_format: 'light_markup', delivery: { style: 'documentary', emotion: 'calm', speed: 'slow', pause_policy: 'strict', extra_instruction: '语气自然。' },
    text: '第一句。[pause=500ms]第二句。',
  }));
  const submitted = JSON.parse(state.posts[0] as string) as Record<string, unknown>;
  expect(submitted.script).toEqual({ content: '第一句。[pause=500ms]第二句。', format: 'light_markup' });
  expect(submitted.delivery).toEqual({ style: 'documentary', emotion: 'calm', speed: 'slow', pause_policy: 'strict', extra_instruction: '语气自然。' });
  expect(receipt.human_voice_quality_accepted).toBe(false);
  expect(receipt.synthesis_completed).toBe(true);
});

it('refuses an authorized voice whose published scope is blank, before any POST', async () => {
  const state = newState(), root = await workspace(), base = await startFixture(state);
  const profile = newState().profile as Record<string, unknown>;
  // The flag says authorized, but nothing is published as the scope: a blank scope
  // is not a scope, so the voice is never used and the text never leaves the Host.
  const blanks: [string, string][] = [
    ['', 'NARRATION_RESPONSE_INVALID'],        // an absent scope is not a usable response field
    ['   ', 'NARRATION_VOICE_NOT_AUTHORIZED'], // a blank scope is not an authorisation
    ['\t\n ', 'NARRATION_VOICE_NOT_AUTHORIZED'],
  ];
  for (const [index, [scope, code]] of blanks.entries()) {
    state.profile = { ...profile, authorization_status: 'authorized', authorization_scope: scope };
    const refused = await refusal(synthesizeDraqivaNarration(input(base, root, `attempt-${index}`, `work-unit-${index}`)));
    expect(refused.code).toBe(code);
    await expectNoAsset(root, `attempt-${index}`);
  }
  expect(state.posts).toEqual([]);
});

it('refuses a download of equal length whose PCM differs by one byte while the service result is unchanged', async () => {
  const state = newState(), root = await workspace(), base = await startFixture(state);
  state.statuses = ['COMPLETED'];
  const original = state.audio;
  const mutated = new Uint8Array(original);
  const offset = 44 + 512;
  const sampleByte = mutated[offset];
  if (sampleByte === undefined) throw new Error('Missing PCM sample in test fixture');
  mutated[offset] = sampleByte ^ 0x01; // one PCM sample byte; header, length and frame count untouched
  expect(mutated.byteLength).toBe(original.byteLength);
  // The service keeps describing the original artifact; only the served bytes moved.
  state.resultAudio = original;
  state.audio = mutated;
  const refused = await refusal(synthesizeDraqivaNarration(input(base, root, 'attempt-1', 'work-unit-1')));
  expect(refused.code).toBe('NARRATION_AUDIO_MISMATCH');
  await expectNoAsset(root, 'attempt-1');
  expect(state.posts).toHaveLength(1);
});
