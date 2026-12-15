/**
 * NL-011 · the service's own recovery, proved on a real database in a temporary directory.
 *
 * WHAT THIS IS
 *   A lightweight, REAL measurement of the scheduling/recovery service: a process that
 *   takes a lease is interrupted (killed, without any cleanup), a second process opens
 *   the same SQLite file and reads the job back, and the facts that decide the next
 *   attempt are checked against the product's own code.
 *
 *   Nothing here is simulated: the database is a real SQLite file, the lease, the
 *   idempotency and the adoption facts are written by the product's own stores, and the
 *   interrupted process is a real process that is really killed - the evidence records
 *   the signal the kernel delivered, not an assumption.
 *
 * WHAT THIS IS NOT
 *   It is not an acceptance of the Host, not a rendering or media run, not a PLAN, and
 *   not a production or old-project exercise: it opens a NEW temporary directory, touches
 *   no database but the one it creates, reaches no network, and stops only the child
 *   processes it starts itself.
 *
 * WHAT IT PROVES
 *   1. a lease held by a killed owner survives the crash and is read back as that
 *      owner's lease;
 *   2. nobody may take that lease over while it is live;
 *   3. the lease can be taken over only after it has expired, and the attempt counter
 *      moves on;
 *   4. repeating the same operation under the same idempotency key replays the first
 *      response instead of acting twice, a contradicting repeat is refused, and the same
 *      committed source may be adopted again without failing.
 *
 * WHAT IT DOES NOT COVER
 *   The Host's own start-up and shutdown, the outbox delivery fan-out, the media budget,
 *   the renderer, and every path that needs a production root.
 *
 * HOW TO RUN IT
 *   node --import tsx docs/execution/nl-011-queue-recovery/v2-service-restart-proof.ts
 *   node --import tsx docs/execution/nl-011-queue-recovery/v2-service-restart-proof.ts --keep
 *
 * The evidence is written next to this file as V2_SERVICE_RESTART_PROOF.json.
 */

import { createHash } from 'node:crypto';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { RevisionStore } from '../../../src/host/projects/revision-store.js';
import { PersistentJobStore } from '../../../src/host/persistent-job-store.js';
import { OperationIdempotencyStore } from '../../../src/host/projects/operation-idempotency-store.js';
import { CreatedSourceAdoptionStore } from '../../../src/host/agent-driven/created-source-adoption-store.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const SELF = resolve(HERE, 'v2-service-restart-proof.ts');
const EVIDENCE_PATH = join(HERE, 'V2_SERVICE_RESTART_PROOF.json');

const JOB_ID = 'job_restart_proof';
const PROJECT_ID = 'proj_restart_proof';
const OWNER_A = 'proc-A-interrupted';
const OWNER_B = 'proc-B-restart';
/** Long enough to cover the child's own start-up (tsx loads before the lease is taken). */
const LEASE_MS = 30_000;
const READY_TIMEOUT_MS = 120_000;
const EXPIRY_TIMEOUT_MS = 120_000;

const sha = (value: string | Buffer): string => createHash('sha256').update(value).digest('hex');
const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

type Phase = 'parent' | 'owner' | 'restart';

interface Args {
  readonly phase: Phase;
  readonly db?: string;
  readonly keep: boolean;
}

/**
 * The arguments are read strictly: the phase is the value AFTER `--phase`, an unknown
 * argument is refused, and a phase that is not one of the three ends the process. A
 * mistyped phase therefore stops the run instead of falling back to the parent, which
 * would spawn children that run the parent again.
 */
function parseArgs(argv: readonly string[]): Args {
  const known = new Set(['--phase', '--db', '--keep']);
  const phase: Phase = 'parent';
  let selected: Phase | undefined;
  let db: string | undefined;
  let keep = false;
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index]!;
    if (token === '--keep') { keep = true; continue; }
    if (token === '--phase') {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith('--')) {
        throw new Error(`PHASE_ARGUMENT_MISSING:${token}`);
      }
      if (value !== 'parent' && value !== 'owner' && value !== 'restart') {
        throw new Error(`PHASE_ARGUMENT_UNKNOWN:${value}`);
      }
      selected = value;
      index += 1;
      continue;
    }
    if (token === '--db') {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith('--')) {
        throw new Error(`DB_ARGUMENT_MISSING:${token}`);
      }
      db = value;
      index += 1;
      continue;
    }
    if (!known.has(token)) throw new Error(`ARGUMENT_UNKNOWN:${token}`);
  }
  return { phase: selected ?? phase, db, keep };
}

/** The child that takes the lease and is then interrupted. */
async function ownerPhase(db: string): Promise<void> {
  const store = new RevisionStore(db);
  const now = Date.now();
  store.createJobRow({
    job_id: JOB_ID,
    project_id: PROJECT_ID,
    // A kind the job table accepts: the lease and its recovery do not depend on it.
    kind: 'materialize',
    payload_digest: sha('restart-proof-payload'),
    state: 'queued',
    lease_owner: null,
    lease_expires_at: null,
    attempt: 0,
    max_attempts: 3,
    cost_status: 'unknown',
    created_at: new Date(now).toISOString(),
    updated_at: new Date(now).toISOString(),
  });
  const acquired = store.tryAcquireLease(JOB_ID, OWNER_A, now, now + LEASE_MS);
  const row = store.readJob(JOB_ID);
  writeSync(1, `${JSON.stringify({
    proof: 'ready',
    acquired,
    lease_owner: row?.lease_owner ?? null,
    lease_expires_at: row?.lease_expires_at ?? null,
    attempt: row?.attempt ?? null,
  })}\n`);
  // The owner stays alive on an ACTIVE handle, so the process is still there when the
  // parent kills it: a promise that never settles would let the event loop empty and the
  // process would leave by itself, which is not an interrupt.
  const timer = setInterval(() => {}, 1000);
  await new Promise<void>(() => { void timer; });
}

/** The second process: it opens the same file and reads the job back. */
async function restartPhase(db: string): Promise<void> {
  const store = new RevisionStore(db);
  const now = Date.now();
  const row = store.readJob(JOB_ID);
  const attempt = row?.attempt ?? 0;
  const takeoverWhileLive = store.tryAcquireLease(JOB_ID, OWNER_B, now, now + LEASE_MS);
  writeSync(1, `${JSON.stringify({
    proof: 'restart',
    lease_owner: row?.lease_owner ?? null,
    lease_expires_at: row?.lease_expires_at ?? null,
    state: row?.state ?? null,
    attempt,
    old_owner_holds_the_lease: store.holdsLease(JOB_ID, OWNER_A, attempt, now),
    takeover_while_live_refused: takeoverWhileLive === false,
  })}\n`);
  store.close();
}

interface Proof {
  readonly step: string;
  readonly observed: unknown;
  readonly passed: boolean;
}

/** One child, and the ONE promise that waits for it. */
interface Child {
  readonly process: ChildProcess;
  readonly ready: Promise<string>;
  readonly closed: Promise<{ readonly code: number | null; readonly signal: string | null }>;
}

function startChild(phase: 'owner' | 'restart', db: string): Child {
  const child = spawn(process.execPath, ['--import', 'tsx', SELF, '--phase', phase, '--db', db], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  let stderr = '';
  let resolveReady: (value: string) => void = () => {};
  let rejectReady: (error: Error) => void = () => {};
  const ready = new Promise<string>((done, failed) => { resolveReady = done; rejectReady = failed; });
  let resolveClosed: (value: { code: number | null; signal: string | null }) => void = () => {};
  const closed = new Promise<{ code: number | null; signal: string | null }>((done) => { resolveClosed = done; });
  // The READY promise settles on the child's own output, not on its exit: the owner is
  // supposed to still be running when the parent interrupts it.
  child.stdout.on('data', (chunk) => {
    out += String(chunk);
    if (out.includes('\n') && out.trim().length > 0) resolveReady(out);
  });
  child.stderr.on('data', (chunk) => { stderr += String(chunk); });
  // ONE close handler: it settles the close promise, and refuses a child that left
  // without saying anything.
  child.on('close', (code, signal) => {
    if (out.trim().length === 0) rejectReady(new Error(`CHILD_EXITED_WITHOUT_OUTPUT:${phase}:${code}:${signal}:${stderr}`));
    resolveClosed({ code, signal });
  });
  return { process: child, ready, closed };
}

async function parentPhase(keep: boolean): Promise<number> {
  const root = mkdtempSync(join(tmpdir(), 'nl011-restart-proof-'));
  const db = join(root, 'restart.sqlite');
  const proofs: Proof[] = [];
  // Only the children this parent started are ever signalled, and only on the way out.
  const started: Child[] = [];
  const stopChildren = (): void => {
    for (const child of started) {
      if (child.process.exitCode === null && child.process.signalCode === null) {
        child.process.kill('SIGKILL');
      }
    }
  };
  process.on('exit', stopChildren);

  // 1. the owner takes the lease and is interrupted for real.
  const owner = startChild('owner', db);
  started.push(owner);
  let ownerOut: string;
  try {
    ownerOut = await Promise.race([
      owner.ready,
      sleep(READY_TIMEOUT_MS).then(() => { throw new Error('OWNER_READY_TIMEOUT'); }),
    ]);
  } catch (error) {
    stopChildren();
    rmSync(root, { recursive: true, force: true });
    throw error;
  }
  const ownerReady = JSON.parse(ownerOut.trim().split('\n').filter(Boolean).pop() ?? '{}') as {
    acquired?: boolean; lease_owner?: string | null; lease_expires_at?: number | null; attempt?: number;
  };
  const killAccepted = owner.process.kill('SIGKILL');
  const ownerClose = await owner.closed;
  const interrupted = {
    kill_accepted: killAccepted,
    close_code: ownerClose.code,
    close_signal: ownerClose.signal,
    killed_by_signal: ownerClose.signal === 'SIGKILL' && ownerClose.code === null,
  };
  proofs.push({
    step: 'the owner took the lease and was killed by SIGKILL without releasing it',
    observed: { ...ownerReady, ...interrupted },
    passed: ownerReady.acquired === true
      && ownerReady.lease_owner === OWNER_A
      && killAccepted === true
      && ownerClose.signal === 'SIGKILL'
      && ownerClose.code === null,
  });

  // 2. a restart reads the job back: the old ownership is intact and untouchable.
  const restart = startChild('restart', db);
  started.push(restart);
  const restartOut = await Promise.race([
    restart.ready,
    sleep(READY_TIMEOUT_MS).then(() => { throw new Error('RESTART_READY_TIMEOUT'); }),
  ]);
  const restartClose = await restart.closed;
  const restartFacts = JSON.parse(restartOut.trim().split('\n').filter(Boolean).pop() ?? '{}') as {
    lease_owner?: string | null; old_owner_holds_the_lease?: boolean; takeover_while_live_refused?: boolean; attempt?: number;
  };
  proofs.push({
    step: 'the restart reads the old owner\'s lease back and may not take it over',
    observed: { ...restartFacts, restart_exit_code: restartClose.code, restart_exit_signal: restartClose.signal },
    passed: restartFacts.lease_owner === OWNER_A
      && restartFacts.old_owner_holds_the_lease === true
      && restartFacts.takeover_while_live_refused === true,
  });

  // 3. the lease is taken over only after it expired, and the attempt moves on.
  //    A lease can only be TAKEN from a queued job, so the expired one is reaped first:
  //    the product's own reaper returns it to the queue, and only then may another owner
  //    pick it up.
  const store = new RevisionStore(db);
  const untilExpiry = (store.readJob(JOB_ID)?.lease_expires_at ?? 0) + 50;
  const expiryDeadline = Date.now() + EXPIRY_TIMEOUT_MS;
  while (Date.now() < untilExpiry && Date.now() < expiryDeadline) await sleep(100);
  const expired = store.expiredLeases(Date.now()).map((row) => row.job_id);
  const reaped = new PersistentJobStore(store).reapExpiredLeases(new Date());
  const afterReap = store.readJob(JOB_ID);
  const takenOver = store.tryAcquireLease(JOB_ID, OWNER_B, Date.now(), Date.now() + LEASE_MS);
  const after = store.readJob(JOB_ID);
  const oldOwnerStillHolds = afterReap?.lease_owner === OWNER_A
    && store.holdsLease(JOB_ID, OWNER_A, afterReap?.attempt ?? 0, Date.now());
  const newOwnerHolds = store.holdsLease(JOB_ID, OWNER_B, after?.attempt ?? 0, Date.now());
  proofs.push({
    step: 'the expired lease is reaped, then taken over, and the old owner is refused',
    observed: {
      expired_leases: expired,
      reaped,
      lease_owner_after_the_reap: afterReap?.lease_owner ?? null,
      state_after_the_reap: afterReap?.state ?? null,
      old_owner_still_holds_after_the_reap: oldOwnerStillHolds,
      taken_over_by_the_new_owner: takenOver,
      lease_owner: after?.lease_owner ?? null,
      attempt: after?.attempt ?? null,
      new_owner_holds_the_lease: newOwnerHolds,
    },
    passed: expired.includes(JOB_ID)
      && reaped.some((entry) => entry.job_id === JOB_ID && entry.requeued === true)
      && oldOwnerStillHolds === false
      && takenOver === true
      && after?.lease_owner === OWNER_B
      && newOwnerHolds === true
      && (after?.attempt ?? 0) === (restartFacts.attempt ?? 0) + 1,
  });

  // 4. repeating the same operation replays; a contradicting repeat is refused.
  const idempotency = store.compose((handle) => {
    const commands = new OperationIdempotencyStore(handle);
    const key = 'restart-proof-key';
    const digest = sha('restart-proof-request');
    const first = commands.rememberOperation(store, {
      projectId: PROJECT_ID,
      operationKind: 'restart.proof',
      idempotencyKey: key,
      requestDigest: digest,
      response: { ok: true },
    });
    const second = commands.rememberOperation(store, {
      projectId: PROJECT_ID,
      operationKind: 'restart.proof',
      idempotencyKey: key,
      requestDigest: digest,
      response: { ok: true },
    });
    const rows = handle.prepare('SELECT count(*) AS n FROM operation_idempotency').get() as { n: number };
    let conflict = 'NOT REFUSED';
    try {
      commands.rememberOperation(store, {
        projectId: PROJECT_ID,
        operationKind: 'restart.proof',
        idempotencyKey: key,
        requestDigest: sha('a-different-request'),
        response: { ok: false },
      });
    } catch (error) {
      conflict = String((error as { code?: string }).code ?? (error as Error).message);
    }
    return { first, second, rows: rows.n, conflict };
  });
  proofs.push({
    step: 'the same operation under the same key replays instead of acting twice',
    observed: idempotency,
    passed: idempotency.first.replayed === false
      && idempotency.second.replayed === true
      && idempotency.rows === 1
      && idempotency.conflict === 'IDEMPOTENCY_KEY_CONFLICT',
  });

  // 5. the same committed source may be adopted again.
  const adoption = store.compose(() => {
    const adoptions = new CreatedSourceAdoptionStore(store);
    const fact = {
      format: 'narralens.created-source-fact@1' as const,
      project_id: PROJECT_ID,
      transaction_id: 'txn_restart_proof',
      prepared_source_id: 'prepared_restart_proof',
      impact_id: 'impact_restart_proof',
      approval_id: 'approval_restart_proof',
      snapshot_id: 'snapshot_restart_proof',
      source_digest: sha('restart-proof-source'),
      plan_sha256: sha('restart-proof-plan'),
      facts_digest: sha('restart-proof-facts'),
      revision: 1,
      execution: { kind: 'restart_proof', package_id: 'restart_proof' },
      created_at: new Date().toISOString(),
    };
    const first = adoptions.insertOrVerifySourceFact({ fact, now: new Date() });
    const second = adoptions.insertOrVerifySourceFact({ fact, now: new Date() });
    const rows = store.compose((handle) =>
      handle.prepare('SELECT count(*) AS n FROM created_adopted_source_fact').get()) as { n: number };
    let conflict = 'NOT REFUSED';
    try {
      adoptions.insertOrVerifySourceFact({
        fact: { ...fact, source_digest: sha('another-source') },
        now: new Date(),
      });
    } catch (error) {
      conflict = String((error as { code?: string }).code ?? (error as Error).message);
    }
    return {
      first_replayed: first.replayed,
      second_replayed: second.replayed,
      rows: rows.n,
      conflict,
    };
  });
  proofs.push({
    step: 'the same committed source is adopted again without failing, and another source under the same snapshot is refused',
    observed: adoption,
    passed: adoption.first_replayed === false && adoption.second_replayed === true
      && adoption.rows === 1 && adoption.conflict === 'REVISION_CONFLICT',
  });

  store.close();
  const evidence = {
    format: 'narralens.nl011.v2-service-restart-proof@1',
    state: 'MEASURED',
    scope: 'the scheduling/recovery service on a real SQLite file in a temporary directory',
    not_covered: [
      'the Host\'s start-up and shutdown',
      'the outbox delivery fan-out',
      'the media budget and the renderer',
      'any production root, old project, PLAN, render, GPU or network',
    ],
    commands: [
      'node --import tsx docs/execution/nl-011-queue-recovery/v2-service-restart-proof.ts',
    ],
    facts: {
      job_id: JOB_ID,
      project_id: PROJECT_ID,
      owner_interrupted: OWNER_A,
      owner_after_expiry: OWNER_B,
      lease_ms: LEASE_MS,
      interrupt: interrupted,
      database_sha256: sha(readFileSync(db)),
      database_bytes: existsSync(db) ? readFileSync(db).length : 0,
    },
    proofs,
    verdict: proofs.every((proof) => proof.passed) ? 'PASS' : 'FAIL',
  };
  writeFileSync(EVIDENCE_PATH, `${JSON.stringify(evidence, null, 2)}\n`, 'utf8');
  process.stdout.write(`${JSON.stringify({
    verdict: evidence.verdict,
    proofs: proofs.map((proof) => ({ step: proof.step, passed: proof.passed })),
    evidence: EVIDENCE_PATH,
  })}\n`);
  if (!keep) rmSync(root, { recursive: true, force: true });
  return evidence.verdict === 'PASS' ? 0 : 1;
}

const args = parseArgs(process.argv.slice(2));
if (args.phase === 'owner') await ownerPhase(args.db!);
else if (args.phase === 'restart') await restartPhase(args.db!);
else process.exit(await parentPhase(args.keep));
