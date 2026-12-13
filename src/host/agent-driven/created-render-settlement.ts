import type { DatabaseSync } from 'node:sqlite';
import type { RevisionStore } from '../projects/revision-store.js';
import { canonicalDigest } from '../creative/digest.js';
import { ProductError } from '../creative/trusted-context.js';
import { matchesFrozenSchemaNamespace } from './agent-schema-definition.js';
import {
  observeCacheProcessGroup,
  observeCacheProcessIdentity,
  type CacheGroupObservation,
  type CacheProcessIdentity,
  type CacheProcessObservation,
} from '../../adapters/openfilm/cache-process-supervisor.js';
import { pinnedTargets } from '../render/native-renderer.js';
import { signalPinnedProcess, type PinnedSignalTarget } from '../render/pinned-signal.js';
import type { TaskLease, TaskTransactionDb } from './created-task-store.js';

/**
 * The settlement of a render process, inside the ORIGINAL job database.
 *
 * A render job whose lease is lost while its renderer may still be running is parked in
 * `attention` with a reconciliation reason and is never requeued. Nothing about a lost
 * lease, an expired lease, a restart, a missing PID file or a log line says that the
 * renderer and its ffmpeg/Chromium descendants really stopped. Until that is PROVEN, a
 * second render of the same step could run next to the first one.
 *
 * So this module holds the three facts that make the proof possible, all of them private
 * rows about the SAME original job - never a second job table, queue or state machine:
 *
 *  1. `created_render_settlement_intent`  - written BEFORE the renderer is spawned, inside
 *     the live task transaction. The authority to bind a process exists before any media.
 *  2. `created_render_settlement_process` - the kernel identity (pid/pgid/sid/start_ticks)
 *     of the exact process that was spawned for that exact lease attempt.
 *  3. `created_render_settlement_proof`   - written only by the settlement pass below,
 *     after every recorded group was observed to be quiet, bound to the owner, the
 *     attempt, the recorded identity and the generation the identity was recorded in.
 *
 * Every row is immutable. Nothing here reads a client request, a log or a PID file.
 */

/** The terminal reasons that mean "this renderer's settlement is unknown". */
export const RENDER_RECONCILIATION_REASONS = Object.freeze([
  'RENDER_INTERRUPTED_RECONCILIATION_REQUIRED',
  'RENDER_PROCESS_RECONCILIATION_REQUIRED',
] as const);

export const CREATED_RENDER_SETTLEMENT_DDL = `
CREATE TABLE created_render_settlement_intent (
 job_id TEXT NOT NULL REFERENCES created_task_input(job_id),
 lease_attempt INTEGER NOT NULL CHECK(lease_attempt>=1),
 lease_owner TEXT NOT NULL,
 host_generation INTEGER NOT NULL CHECK(host_generation>=1),
 intent_digest TEXT NOT NULL CHECK(length(intent_digest)=64),
 recorded_at TEXT NOT NULL,
 PRIMARY KEY(job_id,lease_attempt)
);
CREATE TRIGGER created_render_settlement_intent_no_update BEFORE UPDATE ON created_render_settlement_intent BEGIN SELECT RAISE(ABORT,'immutable render intent'); END;
CREATE TRIGGER created_render_settlement_intent_no_delete BEFORE DELETE ON created_render_settlement_intent BEGIN SELECT RAISE(ABORT,'immutable render intent'); END;
CREATE TABLE created_render_settlement_process (
 job_id TEXT NOT NULL REFERENCES created_task_input(job_id),
 lease_attempt INTEGER NOT NULL CHECK(lease_attempt>=1),
 pid INTEGER NOT NULL CHECK(pid>0),
 lease_owner TEXT NOT NULL,
 host_generation INTEGER NOT NULL CHECK(host_generation>=1),
 pgid INTEGER NOT NULL CHECK(pgid>0),
 sid INTEGER NOT NULL CHECK(sid>0),
 start_ticks INTEGER NOT NULL CHECK(start_ticks>=0),
 observed_at TEXT NOT NULL,
 PRIMARY KEY(job_id,lease_attempt,pid)
);
CREATE TRIGGER created_render_settlement_process_no_update BEFORE UPDATE ON created_render_settlement_process BEGIN SELECT RAISE(ABORT,'immutable render process binding'); END;
CREATE TRIGGER created_render_settlement_process_no_delete BEFORE DELETE ON created_render_settlement_process BEGIN SELECT RAISE(ABORT,'immutable render process binding'); END;
CREATE TABLE created_render_settlement_proof (
 job_id TEXT NOT NULL REFERENCES created_task_input(job_id),
 lease_attempt INTEGER NOT NULL CHECK(lease_attempt>=1),
 pid INTEGER NOT NULL CHECK(pid>0),
 lease_owner TEXT NOT NULL,
 pgid INTEGER NOT NULL CHECK(pgid>0),
 sid INTEGER NOT NULL CHECK(sid>0),
 start_ticks INTEGER NOT NULL CHECK(start_ticks>=0),
 binding_generation INTEGER NOT NULL CHECK(binding_generation>=1),
 issued_generation INTEGER NOT NULL CHECK(issued_generation>=1),
 settled_at TEXT NOT NULL,
 proof_digest TEXT NOT NULL CHECK(length(proof_digest)=64),
 PRIMARY KEY(job_id,lease_attempt,pid)
);
CREATE TRIGGER created_render_settlement_proof_no_update BEFORE UPDATE ON created_render_settlement_proof BEGIN SELECT RAISE(ABORT,'immutable render settlement proof'); END;
CREATE TRIGGER created_render_settlement_proof_no_delete BEFORE DELETE ON created_render_settlement_proof BEGIN SELECT RAISE(ABORT,'immutable render settlement proof'); END;
`;

const NAMESPACE = 'created_render_settlement';

/** The kernel identity that was bound to one exact lease attempt. */
export interface RenderProcessBinding {
  readonly job_id: string;
  readonly lease_attempt: number;
  readonly lease_owner: string;
  readonly host_generation: number;
  readonly pid: number;
  readonly pgid: number;
  readonly sid: number;
  readonly start_ticks: number;
}

/** The proof a managed termination wrote. */
export interface RenderSettlementProof extends RenderProcessBinding {
  readonly binding_generation: number;
  readonly issued_generation: number;
  readonly settled_at: string;
  readonly proof_digest: string;
}

/** How the kernel is asked. The seam exists so a test can drive a real fault. */
export interface RenderProcessObserver {
  identity(pid: number): CacheProcessObservation;
  group(pgid: number): CacheGroupObservation;
  /**
   * Signal ONE pinned process, through a handle proven to be that process.
   *
   * There is deliberately no group form: a group number is not an identity, and a send
   * that follows a read of that number can be redirected by a reuse of it.
   */
  signalPinned(target: PinnedSignalTarget, signal: NodeJS.Signals): boolean;
}

/** The real kernel. Each process is signalled through its own proven handle. */
export const realRenderProcessObserver: RenderProcessObserver = {
  identity: (pid) => observeCacheProcessIdentity(pid),
  group: (pgid) => observeCacheProcessGroup(pgid),
  signalPinned: (target, signal) => signalPinnedProcess(target, signal) === 'sent',
};

export interface ReconcileOptions {
  /** The Host startup generation that performs the managed termination. */
  readonly issued_generation: number;
  readonly observer?: RenderProcessObserver;
  readonly grace_ms?: number;
  readonly confirm_ms?: number;
  /**
   * Whether a process that is still running may be terminated.
   *
   * The default is false: the pass then only READS the kernel, proves the settlement of
   * a renderer that has already ended and refuses everything else. Termination is an
   * explicit request, and even then a signal is only sent while the recorded identity is
   * confirmed again by the kernel in the same iteration.
   */
  readonly terminate?: boolean;
  /** Restrict the pass to one job; the default is every pending interrupted render. */
  readonly job_id?: string;
}

export type RenderSettlementOutcome =
  | { readonly job_id: string; readonly attempt: number; readonly settled: true; readonly terminated: boolean; readonly proof_digest: string }
  | { readonly job_id: string; readonly attempt: number; readonly settled: false; readonly reason: string };

const DEFAULT_GRACE_MS = 3_000;
const DEFAULT_CONFIRM_MS = 15_000;
const POLL_MS = 50;

function proofFact(input: {
  readonly job_id: string; readonly lease_attempt: number; readonly lease_owner: string;
  readonly pid: number; readonly pgid: number; readonly sid: number; readonly start_ticks: number;
  readonly binding_generation: number; readonly issued_generation: number; readonly settled_at: string;
}): Record<string, unknown> {
  return { format: 'narralens.created-render-settlement@1', ...input };
}

function intentFact(input: { readonly job_id: string; readonly lease_attempt: number; readonly lease_owner: string; readonly host_generation: number }): Record<string, unknown> {
  return { format: 'narralens.created-render-intent@1', ...input };
}

/** A group is quiet when nothing in it can still run. A zombie cannot write. */
function groupIsQuiet(observation: CacheGroupObservation): boolean {
  if (observation.presence === 'gone') return true;
  if (observation.presence !== 'known') return false;
  // An enumerated group whose members are all zombies holds nothing that can write.
  // A group that exists but could not be enumerated is never treated as quiet.
  if (observation.members.length === 0) return false;
  return observation.members.every((member) => member.state === 'Z');
}

function blocked(reason: string, jobId: string, attempt: number): ProductError {
  return new ProductError('RUN_GATE_BLOCKED', 'A previous render of this step has not been proven settled', {
    next_actions: ['reconcile_render_process'],
    details: { reason, job_id: jobId, attempt },
  });
}

/**
 * The settlement authority over the original job database.
 *
 * It is constructed once per Host instance, outside any transaction, so the private
 * tables exist before the first render is reserved. Every later operation only READS the
 * frozen shape; it never migrates a live database in the middle of a reservation.
 */
export class CreatedRenderSettlement {
  readonly #db: DatabaseSync;
  #schemaVersion = -1;

  constructor(private readonly revisions: RevisionStore, private readonly now: () => Date = () => new Date()) {
    this.#db = revisions.compose((db) => db);
    const found = this.#db.prepare("SELECT name FROM sqlite_master WHERE name GLOB ? LIMIT 1").get(NAMESPACE + '*');
    if (!found) this.revisions.atomic(() => this.#db.exec(CREATED_RENDER_SETTLEMENT_DDL));
    this.#schema();
  }

  #schema(): void {
    const version = Number(this.#db.prepare('PRAGMA schema_version').get()?.schema_version);
    if (version === this.#schemaVersion) return;
    if (!matchesFrozenSchemaNamespace(this.#db, CREATED_RENDER_SETTLEMENT_DDL, NAMESPACE)) {
      throw new ProductError('CAPABILITY_UNAVAILABLE', 'Render settlement schema differs');
    }
    this.#schemaVersion = version;
  }

  #binding(row: unknown): RenderProcessBinding {
    const value = row as Record<string, unknown> | undefined;
    if (!value) throw new ProductError('CAPABILITY_UNAVAILABLE', 'Render process binding is missing');
    return {
      job_id: String(value.job_id), lease_attempt: Number(value.lease_attempt), lease_owner: String(value.lease_owner),
      host_generation: Number(value.host_generation), pid: Number(value.pid), pgid: Number(value.pgid),
      sid: Number(value.sid), start_ticks: Number(value.start_ticks),
    };
  }

  #proof(row: unknown): RenderSettlementProof {
    const value = row as Record<string, unknown> | undefined;
    if (!value) throw new ProductError('CAPABILITY_UNAVAILABLE', 'Render settlement proof is missing');
    return {
      ...this.#binding(value),
      binding_generation: Number(value.binding_generation), issued_generation: Number(value.issued_generation),
      settled_at: String(value.settled_at), proof_digest: String(value.proof_digest),
    };
  }

  /** Every process bound to one exact lease attempt. An attempt with none is unknown legacy. */
  #bindings(jobId: string, attempt: number, rows?: TaskTransactionDb): RenderProcessBinding[] {
    const sql = 'SELECT * FROM created_render_settlement_process WHERE job_id=? AND lease_attempt=? ORDER BY pid';
    const found = rows ? rows.prepare(sql).all(jobId, attempt) : this.#db.prepare(sql).all(jobId, attempt);
    return (found as unknown[]).map((row) => this.#binding(row));
  }

  /**
   * The handshake BEFORE any media exists. It runs inside the live task transaction, so
   * an intent can never be recorded for a lease that is not the current one.
   */
  recordIntent(rows: TaskTransactionDb, input: { readonly job_id: string; readonly lease: TaskLease; readonly host_generation: number }): void {
    this.#schema();
    if (!Number.isSafeInteger(input.host_generation) || input.host_generation < 1) {
      throw new ProductError('INVALID_REQUEST', 'A Host generation is required to bind a render');
    }
    const digest = canonicalDigest(intentFact({
      job_id: input.job_id, lease_attempt: input.lease.attempt, lease_owner: input.lease.owner, host_generation: input.host_generation,
    }));
    const existing = rows.prepare('SELECT * FROM created_render_settlement_intent WHERE job_id=? AND lease_attempt=?').get(input.job_id, input.lease.attempt);
    if (existing) {
      const row = existing as Record<string, unknown>;
      if (row.intent_digest !== digest || row.lease_owner !== input.lease.owner || Number(row.host_generation) !== input.host_generation) {
        throw new ProductError('REVISION_CONFLICT', 'The recorded render intent differs');
      }
      return;
    }
    rows.prepare('INSERT INTO created_render_settlement_intent(job_id,lease_attempt,lease_owner,host_generation,intent_digest,recorded_at) VALUES(?,?,?,?,?,?)')
      .run(input.job_id, input.lease.attempt, input.lease.owner, input.host_generation, digest, this.now().toISOString());
  }

  /**
   * The identity of the process that was really spawned for this exact lease attempt.
   *
   * It opens its own transaction and re-reads the ORIGINAL job row: a binding is only
   * accepted while the very lease that asked for it is still the live one.
   */
  recordProcess(jobId: string, lease: TaskLease, hostGeneration: number, identity: CacheProcessIdentity): void {
    this.#schema();
    if (!Number.isSafeInteger(identity.pid) || identity.pid < 1 || !Number.isSafeInteger(identity.pgid) || identity.pgid < 1
      || !Number.isSafeInteger(identity.sid) || identity.sid < 1 || !Number.isSafeInteger(identity.start_ticks) || identity.start_ticks < 0) {
      throw new ProductError('CAPABILITY_UNAVAILABLE', 'The renderer process identity is unusable');
    }
    this.revisions.atomic(() => {
      const job = this.#db.prepare('SELECT state,lease_owner,attempt,lease_expires_at FROM job WHERE job_id=?').get(jobId) as Record<string, unknown> | undefined;
      if (!job || job.state !== 'running' || job.lease_owner !== lease.owner || Number(job.attempt) !== lease.attempt) {
        throw new ProductError('REVISION_CONFLICT', 'The render process binding lost its lease');
      }
      // The lease has to be LIVE, not merely recorded: a binding written after the lease
      // expired would authorise a process this job may no longer own, and the expiry is
      // read in the SAME transaction that writes the binding.
      const expires = job.lease_expires_at;
      if (expires === null || expires === undefined || typeof expires !== 'number' || !Number.isFinite(expires)) {
        throw new ProductError('REVISION_CONFLICT', 'The render process binding lost its lease');
      }
      if (this.now().getTime() >= expires) {
        throw new ProductError('REVISION_CONFLICT', 'The render process binding lost its lease');
      }
      const intent = this.#db.prepare('SELECT lease_owner,host_generation FROM created_render_settlement_intent WHERE job_id=? AND lease_attempt=?').get(jobId, lease.attempt);
      if (!intent || String((intent as Record<string, unknown>).lease_owner) !== lease.owner
        || Number((intent as Record<string, unknown>).host_generation) !== hostGeneration) {
        throw new ProductError('REVISION_CONFLICT', 'No recorded intent owns this render process');
      }
      const existing = this.#db.prepare('SELECT * FROM created_render_settlement_process WHERE job_id=? AND lease_attempt=? AND pid=?').get(jobId, lease.attempt, identity.pid);
      if (existing) {
        const bound = this.#binding(existing);
        if (bound.pgid !== identity.pgid || bound.sid !== identity.sid || bound.start_ticks !== identity.start_ticks) {
          throw new ProductError('REVISION_CONFLICT', 'A different process is already bound to this identity');
        }
        return;
      }
      this.#db.prepare('INSERT INTO created_render_settlement_process(job_id,lease_attempt,lease_owner,host_generation,pid,pgid,sid,start_ticks,observed_at) VALUES(?,?,?,?,?,?,?,?,?)')
        .run(jobId, lease.attempt, lease.owner, hostGeneration, identity.pid, identity.pgid, identity.sid, identity.start_ticks, this.now().toISOString());
    });
  }

  /** The interrupted renders of one project/run/step whose settlement is not proven. */
  #interrupted(scope: { readonly project_id: string; readonly run_id: string; readonly step_id: string }, rows?: TaskTransactionDb): { job_id: string; attempt: number }[] {
    const sql = `SELECT t.job_id AS job_id, j.attempt AS attempt FROM created_task_input t JOIN job j ON j.job_id=t.job_id
      WHERE t.project_id=? AND t.run_id=? AND t.step_id=? AND t.job_kind='render' AND j.state='attention'
      AND j.terminal_reason IN (?,?) ORDER BY t.execution_attempt`;
    const args = [scope.project_id, scope.run_id, scope.step_id, ...RENDER_RECONCILIATION_REASONS];
    const found = rows
      ? rows.prepare(sql).all(...args)
      : this.#db.prepare(sql).all(...args);
    return (found as Record<string, unknown>[]).map((row) => ({ job_id: String(row.job_id), attempt: Number(row.attempt) }));
  }

  /** One interrupted render, and whether its proof is complete and bound to its own attempt. */
  #verified(jobId: string, attempt: number, rows?: TaskTransactionDb): { readonly ok: true } | { readonly ok: false; readonly reason: string } {
    const bindings = this.#bindings(jobId, attempt, rows);
    // An attempt that recorded no process at all is unknown legacy: nothing may be
    // inferred about a renderer this Host never bound.
    if (bindings.length === 0) return { ok: false, reason: 'RENDER_SETTLEMENT_UNBOUND' };
    const read = <T>(sql: string, ...args: (string | number)[]): T => (rows
      ? rows.prepare(sql).get(...args)
      : this.#db.prepare(sql).get(...args)) as T;
    for (const binding of bindings) {
      if (binding.lease_attempt !== attempt || binding.job_id !== jobId) return { ok: false, reason: 'RENDER_SETTLEMENT_UNBOUND' };
      const rawProof = read<unknown>('SELECT * FROM created_render_settlement_proof WHERE job_id=? AND lease_attempt=? AND pid=?', jobId, attempt, binding.pid);
      if (!rawProof) return { ok: false, reason: 'RENDER_SETTLEMENT_MISSING' };
      const proof = this.#proof(rawProof);
      if (proof.lease_attempt !== attempt || proof.lease_owner !== binding.lease_owner
        || proof.pid !== binding.pid || proof.pgid !== binding.pgid || proof.sid !== binding.sid || proof.start_ticks !== binding.start_ticks) {
        return { ok: false, reason: 'RENDER_SETTLEMENT_NOT_BOUND_TO_ATTEMPT' };
      }
      if (proof.binding_generation !== binding.host_generation) return { ok: false, reason: 'RENDER_SETTLEMENT_GENERATION_MISMATCH' };
      const expected = canonicalDigest(proofFact({
        job_id: proof.job_id, lease_attempt: proof.lease_attempt, lease_owner: proof.lease_owner,
        pid: proof.pid, pgid: proof.pgid, sid: proof.sid, start_ticks: proof.start_ticks,
        binding_generation: proof.binding_generation, issued_generation: proof.issued_generation, settled_at: proof.settled_at,
      }));
      if (proof.proof_digest !== expected) return { ok: false, reason: 'RENDER_SETTLEMENT_PROOF_DAMAGED' };
    }
    return { ok: true };
  }

  /**
   * The dispatch gate. It runs on the caller's own transaction, so a concurrent attempt
   * cannot slip between the read and the reservation: the whole reservation already holds
   * the write lock of the one database.
   */
  assertClear(rows: TaskTransactionDb, scope: { readonly project_id: string; readonly run_id: string; readonly step_id: string }): void {
    this.#schema();
    for (const interrupted of this.#interrupted(scope, rows)) {
      const verdict = this.#verified(interrupted.job_id, interrupted.attempt, rows);
      if (!verdict.ok) throw blocked(verdict.reason, interrupted.job_id, interrupted.attempt);
    }
  }

  /** The step of this run whose interrupted render is still unsettled, or null. */
  unsettledStep(projectId: string, runId: string): string | null {
    this.#schema();
    const found = this.#db.prepare(`SELECT DISTINCT t.step_id AS step_id FROM created_task_input t JOIN job j ON j.job_id=t.job_id
      WHERE t.project_id=? AND t.run_id=? AND t.job_kind='render' AND j.state='attention' AND j.terminal_reason IN (?,?) ORDER BY t.step_id`)
      .all(projectId, runId, ...RENDER_RECONCILIATION_REASONS) as Record<string, unknown>[];
    for (const row of found) {
      const stepId = String(row.step_id);
      for (const interrupted of this.#interrupted({ project_id: projectId, run_id: runId, step_id: stepId })) {
        if (!this.#verified(interrupted.job_id, interrupted.attempt).ok) return stepId;
      }
    }
    return null;
  }

  /**
   * A read-only probe of the authority itself: its own frozen shape.
   *
   * It proves the settlement tables can still be read and validated. It says nothing
   * about any attempt, and it is NOT the whole-database pending list - a caller that
   * needs to know whether one attempt is proven asks `isSettled`.
   */
  healthy(): boolean {
    this.#schema();
    return true;
  }

  /**
   * Whether this EXACT attempt already holds a complete proof bound to its own
   * bindings.
   *
   * It answers for one attempt only and it reads the same rows `assertClear` reads:
   * an attempt this Host never bound is never "settled", and a proof that belongs to
   * another attempt, another generation or another identity does not count. It is
   * read-only and it never writes a proof.
   */
  isSettled(jobId: string, attempt: number): boolean {
    this.#schema();
    return this.#verified(jobId, attempt).ok;
  }

  /** Every interrupted render whose settlement is still unproven. */
  pending(): { job_id: string; attempt: number }[] {
    this.#schema();
    const found = this.#db.prepare(`SELECT t.job_id AS job_id, j.attempt AS attempt FROM created_task_input t JOIN job j ON j.job_id=t.job_id
      WHERE t.job_kind='render' AND j.state='attention' AND j.terminal_reason IN (?,?) ORDER BY j.created_at, t.job_id`)
      .all(...RENDER_RECONCILIATION_REASONS) as Record<string, unknown>[];
    return found
      .map((row) => ({ job_id: String(row.job_id), attempt: Number(row.attempt) }))
      .filter((item) => !this.#verified(item.job_id, item.attempt).ok);
  }

  /**
   * One bound process, observed until it is quiet or until it must be refused.
   *
   * A signal is only ever sent in an iteration that has JUST read the recorded identity
   * from the kernel and found it unchanged - pid, start time, group AND session. While
   * that identity exists the group number cannot have been reused, so the group is
   * provably the one this job owns. The moment the recorded process is gone, or is no
   * longer the recorded one, NOTHING is signalled any more: the group number may now
   * belong to somebody else, and a bare `kill(-pgid)` would hit an innocent process.
   * From then on the pass is read-only and simply refuses.
   */
  async #settleBinding(
    binding: RenderProcessBinding,
    observer: RenderProcessObserver,
    grace: number,
    confirm: number,
    terminate: boolean,
  ): Promise<{ readonly ok: true; readonly terminated: boolean } | { readonly ok: false; readonly reason: string }> {
    const startedAt = Date.now();
    const hardAt = startedAt + grace;
    const deadline = hardAt + confirm;
    let terminated = false;
    for (;;) {
      const leader = observer.identity(binding.pid);
      if (leader.presence === 'unknown') return { ok: false, reason: 'RENDER_SETTLEMENT_UNOBSERVABLE' };
      const group = observer.group(binding.pgid);
      if (group.presence === 'unknown') return { ok: false, reason: 'RENDER_SETTLEMENT_UNOBSERVABLE' };
      if (leader.presence === 'gone') {
        // `gone` means the kernel says the pid does not exist, and its identity is null
        // by definition. The group is still watched - watching is safe - but it is never
        // signalled and it is only settled when it is really quiet.
        if (groupIsQuiet(group)) return { ok: true, terminated };
        if (Date.now() >= deadline) return { ok: false, reason: 'RENDER_SETTLEMENT_GROUP_UNBOUND' };
        await new Promise<void>((done) => { setTimeout(done, POLL_MS); });
        continue;
      }
      const identity = leader.identity;
      if (identity === null) return { ok: false, reason: 'RENDER_SETTLEMENT_UNOBSERVABLE' };
      if (identity.start_ticks !== binding.start_ticks) return { ok: false, reason: 'RENDER_SETTLEMENT_PID_REUSED' };
      if (identity.pgid !== binding.pgid) return { ok: false, reason: 'RENDER_SETTLEMENT_GROUP_MOVED' };
      if (identity.sid !== binding.sid) return { ok: false, reason: 'RENDER_SETTLEMENT_SESSION_MOVED' };
      if (group.members.some((member) => member.sid !== binding.sid)) {
        return { ok: false, reason: 'RENDER_SETTLEMENT_MEMBER_FOREIGN' };
      }
      if (groupIsQuiet(group)) return { ok: true, terminated };
      if (!terminate) return { ok: false, reason: 'RENDER_SETTLEMENT_PROCESS_STILL_RUNNING' };
      if (Date.now() >= deadline) return { ok: false, reason: 'RENDER_SETTLEMENT_INCOMPLETE' };
      // The snapshot taken at the top of this iteration is NOT what authorises the
      // signal. The identity and the group are read AGAIN, immediately before it, and
      // the signal is sent only when that last reading still names this job's process
      // in this job's group and session.
      // Nothing is sent to a group NUMBER. Each process of this attempt is signalled
      // through its OWN handle: the handle is opened first and the identity is checked
      // after, so the delivery cannot be redirected by a number that was reused in
      // between - see `src/host/render/pinned-signal.ts`. A process this pass cannot
      // prove is simply left alone, and the attempt stays unsettled.
      const signal = Date.now() >= hardAt ? 'SIGKILL' : 'SIGTERM';
      for (const target of pinnedTargets(binding, {
        observe_identity: (pid) => observer.identity(pid),
        observe_group: (pgid) => observer.group(pgid),
      })) {
        if (observer.signalPinned(target, signal)) terminated = true;
      }
      await new Promise<void>((done) => { setTimeout(done, POLL_MS); });
    }
  }

  /**
   * The settlement pass. It is the only place a proof is written.
   *
   * By default the pass is READ-ONLY: it proves the settlement of a renderer that has
   * already ended, and it refuses everything that is still running or that cannot be
   * attributed to the recorded attempt. Termination is a separate, explicit request, and
   * even then a signal is only sent while the recorded identity is confirmed again.
   *
   * It refuses - it never guesses - when the kernel cannot be read, when the recorded pid
   * now belongs to another process, when the group still holds a running member that
   * cannot be tied to the recorded renderer, or when the job moved while it worked.
   */
  async reconcile(options: ReconcileOptions): Promise<RenderSettlementOutcome[]> {
    this.#schema();
    const observer = options.observer ?? realRenderProcessObserver;
    const grace = options.grace_ms ?? DEFAULT_GRACE_MS;
    const confirm = options.confirm_ms ?? DEFAULT_CONFIRM_MS;
    const terminate = options.terminate === true;
    if (!Number.isSafeInteger(options.issued_generation) || options.issued_generation < 1) {
      throw new ProductError('INVALID_REQUEST', 'A Host generation is required to settle a render');
    }
    const outcomes: RenderSettlementOutcome[] = [];
    for (const item of this.pending()) {
      if (options.job_id !== undefined && options.job_id !== item.job_id) continue;
      outcomes.push(await this.#settleOne(item, observer, grace, confirm, options.issued_generation, terminate));
    }
    return outcomes;
  }

  async #settleOne(item: { job_id: string; attempt: number }, observer: RenderProcessObserver, grace: number, confirm: number, issuedGeneration: number, terminate: boolean): Promise<RenderSettlementOutcome> {
    const refuse = (reason: string): RenderSettlementOutcome => ({ job_id: item.job_id, attempt: item.attempt, settled: false, reason });
    const bindings = this.#bindings(item.job_id, item.attempt);
    if (bindings.length === 0) return refuse('RENDER_SETTLEMENT_UNBOUND');

    let terminated = false;
    for (const binding of bindings) {
      if (binding.lease_attempt !== item.attempt) return refuse('RENDER_SETTLEMENT_UNBOUND');
      const verdict = await this.#settleBinding(binding, observer, grace, confirm, terminate);
      if (!verdict.ok) return refuse(verdict.reason);
      terminated = terminated || verdict.terminated;
    }

    // Everything is verified again after the last signal: nothing is written from the
    // state that was observed before the termination.
    for (const binding of bindings) {
      const afterGroup = observer.group(binding.pgid);
      if (afterGroup.presence === 'unknown') return refuse('RENDER_SETTLEMENT_UNOBSERVABLE');
      if (!groupIsQuiet(afterGroup)) return refuse('RENDER_SETTLEMENT_INCOMPLETE');
      if (afterGroup.members.some((member) => member.sid !== binding.sid)) {
        return refuse('RENDER_SETTLEMENT_MEMBER_FOREIGN');
      }
      const afterLeader = observer.identity(binding.pid);
      if (afterLeader.presence === 'unknown') return refuse('RENDER_SETTLEMENT_UNOBSERVABLE');
      if (afterLeader.presence === 'known') {
        const identity = afterLeader.identity;
        if (identity === null) return refuse('RENDER_SETTLEMENT_UNOBSERVABLE');
        if (identity.start_ticks !== binding.start_ticks) return refuse('RENDER_SETTLEMENT_PID_REUSED');
        if (identity.pgid !== binding.pgid) return refuse('RENDER_SETTLEMENT_GROUP_MOVED');
        if (identity.sid !== binding.sid) return refuse('RENDER_SETTLEMENT_SESSION_MOVED');
        if (identity.state !== 'Z') return refuse('RENDER_SETTLEMENT_INCOMPLETE');
      }
    }

    const settledAt = this.now().toISOString();
    const proofs = bindings.map((binding) => {
      const fact = proofFact({
        job_id: binding.job_id, lease_attempt: binding.lease_attempt, lease_owner: binding.lease_owner,
        pid: binding.pid, pgid: binding.pgid, sid: binding.sid, start_ticks: binding.start_ticks,
        binding_generation: binding.host_generation, issued_generation: issuedGeneration, settled_at: settledAt,
      });
      return { binding, digest: canonicalDigest(fact) };
    });
    const attemptDigest = canonicalDigest(proofs.map((proof) => proof.digest).sort());
    return this.revisions.atomic(() => {
      const job = this.#db.prepare('SELECT state,terminal_reason,attempt FROM job WHERE job_id=?').get(item.job_id) as Record<string, unknown> | undefined;
      if (!job || job.state !== 'attention' || !RENDER_RECONCILIATION_REASONS.includes(job.terminal_reason as typeof RENDER_RECONCILIATION_REASONS[number])
        || Number(job.attempt) !== item.attempt) {
        return refuse('RENDER_SETTLEMENT_JOB_MOVED');
      }
      // One transaction for the whole attempt: a partially proven attempt is never visible.
      // A proof that is already there was not written by this pass, so it is never
      // overwritten and the attempt stays refused: an attempt with a damaged or foreign
      // proof is never quietly repaired.
      for (const proof of proofs) {
        const existing = this.#db.prepare('SELECT proof_digest FROM created_render_settlement_proof WHERE job_id=? AND lease_attempt=? AND pid=?')
          .get(proof.binding.job_id, proof.binding.lease_attempt, proof.binding.pid);
        if (existing) return refuse('RENDER_SETTLEMENT_PROOF_CONFLICT');
      }
      for (const proof of proofs) {
        this.#db.prepare(`INSERT INTO created_render_settlement_proof(job_id,lease_attempt,pid,lease_owner,pgid,sid,start_ticks,binding_generation,issued_generation,settled_at,proof_digest)
          VALUES(?,?,?,?,?,?,?,?,?,?,?)`)
          .run(proof.binding.job_id, proof.binding.lease_attempt, proof.binding.pid, proof.binding.lease_owner,
            proof.binding.pgid, proof.binding.sid, proof.binding.start_ticks,
            proof.binding.host_generation, issuedGeneration, settledAt, proof.digest);
      }
      return { job_id: item.job_id, attempt: item.attempt, settled: true as const, terminated, proof_digest: attemptDigest };
    });
  }
}
