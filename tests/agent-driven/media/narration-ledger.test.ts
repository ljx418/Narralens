import { afterEach, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { RevisionStore } from '../../../src/host/projects/revision-store.js';
import {
  NARRATION_INTENT_OPERATION_KIND, NARRATION_RECEIPT_OPERATION_KIND, NarrationSubmissionLedgerStore,
  readNarrationSubmissionState,
} from '../../../src/host/media/narration-ledger.js';
import {
  NarrationProviderError, type NarrationSubmissionIntent, type NarrationSubmissionReceipt,
} from '../../../src/host/media/narration-provider.js';

/** The durable submission ledger, on the existing project database. No shared
 * service, no narration, no rendering: these cases are pure storage. */

const run = promisify(execFile);
const WORKER = fileURLToPath(new URL('./narration-ledger-claim-worker.ts', import.meta.url));
const TSX = fileURLToPath(new URL('../../../node_modules/.bin/tsx', import.meta.url));
const PROJECT = 'project-alpha';
const OTHER_PROJECT = 'project-beta';
const TEXT = '这是一段只用于本机测试的合成旁白文本。';

const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

const roots: string[] = [];
const stores: RevisionStore[] = [];

afterEach(async () => {
  for (const store of stores.splice(0)) { try { store.close(); } catch { /* already closed */ } }
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

async function databasePath(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'narralens-narration-ledger-'));
  roots.push(root);
  return join(root, 'state.sqlite');
}

function open(path: string): RevisionStore {
  const store = new RevisionStore(path);
  stores.push(store);
  return store;
}

function ledgerFor(store: RevisionStore, projectId = PROJECT): NarrationSubmissionLedgerStore {
  return new NarrationSubmissionLedgerStore({ revisions: store, project_id: projectId });
}

function intent(overrides: Partial<NarrationSubmissionIntent> = {}): NarrationSubmissionIntent {
  return {
    format: 'narralens.narration-submission-intent@1',
    work_unit_id: 'narration-unit-1',
    provider: 'draqiva-cosyvoice3',
    request_sha256: sha256(TEXT),
    voice_id: 'fixture_voice',
    voice_reference_sha256: sha256('reference-bytes'),
    model_revision: '29e01c4e8d000f4bcd70751be16fa94bf3d85a18',
    workflow_version: 'cosyvoice3-narration-1',
    workflow_sha256: sha256('workflow'),
    ...overrides,
  };
}

function receipt(overrides: Partial<NarrationSubmissionReceipt> = {}): NarrationSubmissionReceipt {
  return {
    format: 'narralens.narration-submission-receipt@1',
    work_unit_id: 'narration-unit-1',
    request_sha256: sha256(TEXT),
    task_id: 'task-1',
    prompt_id: 'prompt-1',
    accepted_status: 'SUBMITTED',
    accepted_at: '2026-12-08T00:00:00+00:00',
    ...overrides,
  };
}

function refusal(operation: () => unknown): NarrationProviderError {
  try { operation(); } catch (error) {
    expect(error).toBeInstanceOf(NarrationProviderError);
    return error as NarrationProviderError;
  }
  throw new Error('expected a controlled refusal');
}

function rows(store: RevisionStore, sql: string): Record<string, unknown>[] {
  return store.compose((db) => db.prepare(sql).all() as unknown as Record<string, unknown>[]);
}

it('claims once and replays after a close and reopen of the same database', async () => {
  const path = await databasePath();
  const first = open(path);
  const claimed = ledgerFor(first).claimIntent(intent());
  expect(claimed.outcome).toBe('claimed');
  expect(claimed).toMatchObject({ outcome: 'claimed', intent: intent() });
  // The credential names this claim, so only this call can ever retract it.
  expect((claimed as { claim_credential: string }).claim_credential).toMatch(/^[0-9a-f-]{36}$/);
  ledgerFor(first).recordReceipt(receipt());
  first.close();

  const second = open(path);
  expect(ledgerFor(second).claimIntent(intent())).toEqual({ outcome: 'replay', intent: intent(), receipt: receipt() });
  // A different work unit is still free.
  expect(ledgerFor(second).claimIntent(intent({ work_unit_id: 'narration-unit-2' })).outcome).toBe('claimed');
});

it('holds a work unit whose submission outcome is unknown, across a reopen', async () => {
  const path = await databasePath();
  const first = open(path);
  expect(ledgerFor(first).claimIntent(intent()).outcome).toBe('claimed');
  first.close();

  // The POST may or may not have been accepted upstream. A second claim must not
  // hand the submission out again.
  const second = open(path);
  expect(ledgerFor(second).claimIntent(intent())).toEqual({ outcome: 'held', intent: intent() });
  // A different request under the same work unit is still a conflict, not a claim.
  expect(ledgerFor(second).claimIntent(intent({ request_sha256: sha256('另一段文本。') })).outcome).toBe('conflict');
});

it('refuses a different request under the same work unit and keeps projects isolated', async () => {
  const path = await databasePath();
  const store = open(path);
  expect(ledgerFor(store).claimIntent(intent()).outcome).toBe('claimed');

  // Same work unit, different narration text: the key is already taken.
  expect(ledgerFor(store).claimIntent(intent({ request_sha256: sha256('另一段文本。') }))).toEqual({ outcome: 'conflict' });

  // The same work unit id in another project is a different claim entirely.
  expect(ledgerFor(store, OTHER_PROJECT).claimIntent(intent()).outcome).toBe('claimed');
  ledgerFor(store, OTHER_PROJECT).recordReceipt(receipt({ task_id: 'task-other-project' }));

  expect(ledgerFor(store).claimIntent(intent())).toEqual({ outcome: 'held', intent: intent() });
  expect(ledgerFor(store, OTHER_PROJECT).claimIntent(intent())).toEqual({
    outcome: 'replay', intent: intent(), receipt: receipt({ task_id: 'task-other-project' }),
  });
});

it('refuses a receipt that does not belong to the claim, and never replaces a recorded result', async () => {
  const path = await databasePath();
  const store = open(path);
  const ledger = ledgerFor(store);

  // No claim at all.
  expect(refusal(() => ledger.recordReceipt(receipt())).code).toBe('NARRATION_SUBMISSION_NOT_CLAIMED');

  expect(ledger.claimIntent(intent()).outcome).toBe('claimed');
  // The claim exists, but the result describes another request.
  expect(refusal(() => ledger.recordReceipt(receipt({ request_sha256: sha256('另一段文本。') }))).code)
    .toBe('NARRATION_RECEIPT_MISMATCH');

  ledger.recordReceipt(receipt());
  // The same receipt again is a no-op, not an overwrite.
  expect(() => ledger.recordReceipt(receipt())).not.toThrow();
  // A different accepted task for the same work unit never replaces the recorded one.
  expect(refusal(() => ledger.recordReceipt(receipt({ task_id: 'task-2' }))).code)
    .toBe('NARRATION_SUBMISSION_ALREADY_SETTLED');
  expect(ledger.claimIntent(intent())).toEqual({ outcome: 'replay', intent: intent(), receipt: receipt() });
});

it('stores only recovery facts under two namespaced operation kinds in the existing table', async () => {
  const path = await databasePath();
  const store = open(path);
  const ledger = ledgerFor(store);
  ledger.claimIntent(intent());
  ledger.recordReceipt(receipt());

  const tables = rows(store, "SELECT name FROM sqlite_master WHERE type='table'").map((row) => String(row.name));
  expect(tables).toContain('operation_idempotency');
  // No second state machine and no narration-specific table.
  expect(tables.filter((name) => name.includes('narration'))).toEqual([]);

  const recorded = rows(store, 'SELECT project_id, operation_kind, idempotency_key, request_digest, response_json FROM operation_idempotency ORDER BY operation_kind');
  expect(recorded).toHaveLength(2);
  expect(recorded.map((row) => row.operation_kind)).toEqual([NARRATION_INTENT_OPERATION_KIND, NARRATION_RECEIPT_OPERATION_KIND]);
  expect(recorded.every((row) => row.project_id === PROJECT && row.idempotency_key === 'narration-unit-1')).toBe(true);
  expect(recorded.every((row) => row.request_digest === sha256(TEXT))).toBe(true);
  // The narration text itself is never written into the shared database.
  expect(recorded.some((row) => String(row.response_json).includes(TEXT))).toBe(false);
  expect(String(recorded[0]?.response_json)).toContain('voice_reference_sha256');
});

it('gives exactly one of several racing connections the claim', async () => {
  const path = await databasePath();
  // Create the database once so the racers contend for the claim, not the schema.
  open(path).close();

  const payload = JSON.stringify(intent());
  const attempts: Promise<{ outcome: string; code?: string }>[] = [];
  for (let index = 0; index < 4; index += 1) {
    attempts.push(run(TSX, [WORKER, path, PROJECT, payload]).then(({ stdout }) => JSON.parse(stdout) as { outcome: string; code?: string }));
  }
  const outcomes = await Promise.all(attempts);
  const tokens = outcomes.map((entry) => (entry.outcome === 'error'
    ? (entry.code === 'NARRATION_LEDGER_BUSY' ? 'busy' : `error:${String(entry.code)}`)
    : entry.outcome));
  expect(tokens.filter((token) => token === 'claimed')).toHaveLength(1);
  // Every loser leaves through a controlled exit, and none of them is told to submit.
  for (const token of tokens) expect(['claimed', 'held', 'busy']).toContain(token);

  const store = open(path);
  expect(rows(store, 'SELECT idempotency_key FROM operation_idempotency')).toHaveLength(1);
  expect(ledgerFor(store).claimIntent(intent()).outcome).toBe('held');
}, 60_000);

it('reports a controlled refusal while another connection holds the write lock', async () => {
  const path = await databasePath();
  const store = open(path);
  const ledger = ledgerFor(store);
  const blocker = open(path);
  blocker.compose((db) => { db.exec('BEGIN IMMEDIATE'); });

  // The claim cannot be taken, and it must not be reported as one.
  expect(refusal(() => ledger.claimIntent(intent())).code).toBe('NARRATION_LEDGER_BUSY');
  blocker.compose((db) => { db.exec('ROLLBACK'); });

  expect(ledger.claimIntent(intent()).outcome).toBe('claimed');
  expect(rows(store, 'SELECT idempotency_key FROM operation_idempotency')).toHaveLength(1);
}, 60_000);

it('refuses a ledger that cannot be durable, has no trusted project, or is handed an unusable record', async () => {
  const memory = new RevisionStore(':memory:');
  stores.push(memory);
  expect(refusal(() => new NarrationSubmissionLedgerStore({ revisions: memory, project_id: PROJECT })).code)
    .toBe('NARRATION_LEDGER_NOT_DURABLE');

  const store = open(await databasePath());
  expect(refusal(() => new NarrationSubmissionLedgerStore({ revisions: store, project_id: '  ' })).code)
    .toBe('NARRATION_LEDGER_REQUIRED');
  expect(refusal(() => ledgerFor(store).claimIntent(intent({ work_unit_id: 'not path safe' }))).code)
    .toBe('NARRATION_CONFIG_INVALID');
  expect(refusal(() => ledgerFor(store).claimIntent(intent({ request_sha256: 'not-a-digest' }))).code)
    .toBe('NARRATION_LEDGER_RECORD_INVALID');
  // Nothing was written by any of the refusals.
  expect(rows(store, 'SELECT idempotency_key FROM operation_idempotency')).toHaveLength(0);
});

/** The READ-ONLY view: what the record already holds, with no write of any kind. */

function status(store: RevisionStore, projectId = PROJECT, workUnitId = 'narration-unit-1') {
  return readNarrationSubmissionState({ revisions: store, project_id: projectId, work_unit_id: workUnitId });
}

it('reads an unrecorded work unit without creating anything', async () => {
  const store = open(await databasePath());
  // A fresh project database has no idempotency table at all: the read must not create
  // one, because creating it would be a write.
  const before = rows(store, "SELECT name FROM sqlite_master WHERE type='table' AND name='operation_idempotency'");
  expect(before).toEqual([]);
  expect(status(store)).toEqual({ state: 'unrecorded', request_sha256: null });
  const after = rows(store, "SELECT name FROM sqlite_master WHERE type='table' AND name='operation_idempotency'");
  expect(after).toEqual([]);
});

it('reads awaiting_receipt after a claim and accepted after the receipt, through another connection', async () => {
  const path = await databasePath();
  const first = open(path);
  const ledger = ledgerFor(first);
  expect(ledger.claimIntent(intent()).outcome).toBe('claimed');
  expect(status(first)).toEqual({ state: 'awaiting_receipt', request_sha256: sha256(TEXT) });
  ledger.recordReceipt(receipt());
  expect(status(first)).toEqual({ state: 'accepted', request_sha256: sha256(TEXT) });

  // The same facts through a connection that never wrote anything.
  const second = open(path);
  expect(status(second)).toEqual({ state: 'accepted', request_sha256: sha256(TEXT) });
  // Another work unit of the same project, and the same work unit of another project,
  // are both unrecorded.
  expect(status(second, PROJECT, 'narration-unit-2')).toEqual({ state: 'unrecorded', request_sha256: null });
  expect(status(second, OTHER_PROJECT)).toEqual({ state: 'unrecorded', request_sha256: null });
  // No read ever added a row.
  expect(rows(second, 'SELECT idempotency_key FROM operation_idempotency')).toHaveLength(2);
});

it('answers while another connection holds the write lock, because it takes none', async () => {
  const path = await databasePath();
  const store = open(path);
  const ledger = ledgerFor(store);
  expect(ledger.claimIntent(intent()).outcome).toBe('claimed');

  const blocker = open(path);
  blocker.compose((db) => { db.exec('BEGIN IMMEDIATE'); });
  // A claim would be refused here; the read-only view still answers from the committed state.
  expect(status(store)).toEqual({ state: 'awaiting_receipt', request_sha256: sha256(TEXT) });
  blocker.compose((db) => { db.exec('ROLLBACK'); });
}, 60_000);

it('never reports a recorded result without its claim as unrecorded', async () => {
  const path = await databasePath();
  const store = open(path);
  const ledger = ledgerFor(store);
  expect(ledger.claimIntent(intent()).outcome).toBe('claimed');
  ledger.recordReceipt(receipt());
  // The claim is removed behind the ledger's back; a receipt without a claim must not
  // look like a free work unit.
  store.compose((db) => {
    db.prepare('DELETE FROM operation_idempotency WHERE operation_kind=?').run(NARRATION_INTENT_OPERATION_KIND);
  });
  expect(refusal(() => status(store)).code).toBe('NARRATION_LEDGER_RECORD_INVALID');
});

it('refuses an unusable work unit id and an untrustworthy record instead of answering', async () => {
  const store = open(await databasePath());
  expect(refusal(() => status(store, PROJECT, 'not path safe')).code).toBe('NARRATION_CONFIG_INVALID');
  expect(refusal(() => readNarrationSubmissionState({ revisions: store, project_id: '  ', work_unit_id: 'narration-unit-1' })).code)
    .toBe('NARRATION_LEDGER_REQUIRED');

  const ledger = ledgerFor(store);
  expect(ledger.claimIntent(intent()).outcome).toBe('claimed');
  // A recorded intent whose body no longer matches its digest is never read as a fact.
  store.compose((db) => {
    db.prepare('UPDATE operation_idempotency SET response_json=? WHERE operation_kind=?')
      .run(JSON.stringify({ ...intent(), request_sha256: sha256('另一段文本。') }), NARRATION_INTENT_OPERATION_KIND);
  });
  expect(refusal(() => status(store)).code).toBe('NARRATION_LEDGER_RECORD_INVALID');
});
