import { createHash, randomUUID } from "node:crypto";
import { HttpError } from "./api-error.js";
import type { ApiError, JobEvent, JobResponse, JobState } from "../contracts/types.js";
import {
  JOB_TRANSITIONS, QUARANTINE_MESSAGE_PREFIX, TERMINAL_JOB_STATES,
  maxAttemptsFor, type JobKind,
} from "./job-defaults.js";
import type { JobRow, RevisionStore } from "./projects/revision-store.js";
import {
  assertMediaCapacity,
  type MediaAdmissionOutcome, type MediaAdmissionRequest, type MediaProducer,
} from "./media-admission.js";

/**
 * PersistentJobStore (`03_M2_M4_MODULE_DESIGN.md` §2.4, AC-012).
 *
 * Jobs, their events and their leases live in the project's one database, so a restart
 * keeps them. A worker takes a lease by compare-and-set; two workers can never both own a
 * job. A lost lease never becomes a success, an unknown provider outcome never auto-retries,
 * an unknown cost is never recorded as zero, and a result that arrives after cancellation is
 * quarantined rather than adopted.
 */

export interface JobSpec {
  readonly projectId: string;
  readonly kind: JobKind;
  readonly payload: unknown;
  readonly maxAttempts?: number;
}

export interface CallbackResult {
  readonly state: Extract<JobState, "succeeded" | "failed" | "cancelled" | "attention">;
  readonly providerReceipt?: unknown;
  readonly costStatus?: "unknown" | "known";
  readonly artifact?: unknown;
  readonly terminalReason?: string;
  readonly message?: string;
  readonly error?: ApiError;
  readonly comparisonId?: string;
}

export interface JobRecord extends JobResponse {
  readonly attempt: number;
  readonly max_attempts: number;
  readonly lease_owner: string | null;
  readonly cost_status: "unknown" | "known";
  readonly quarantined_artifact: unknown;
  readonly quarantined_receipt: unknown;
  readonly terminal_reason: string;
}

export interface AcquireLeaseOptions {
  readonly owner: string;
  readonly leaseMs?: number;
  readonly now?: Date;
}

export interface LeaseIdentity {
  readonly owner: string;
  readonly attempt: number;
}

const DEFAULT_LEASE_MS = 30_000;
type Listener = (event: JobEvent) => void;

export class PersistentJobStore {
  readonly #store: RevisionStore;
  readonly #listeners = new Map<string, Set<Listener>>();

  constructor(store: RevisionStore) {
    this.#store = store;
  }

  // ── lifecycle ───────────────────────────────────────────────────────────────────────

  create(spec: JobSpec | string, now = new Date()): JobResponse {
    // A bare string keeps the legacy `create(projectId)` shape working for existing callers.
    const resolved: JobSpec = typeof spec === "string" ? { projectId: spec, kind: "proposal_comparison", payload: {} } : spec;
    const made = this.#store.atomic(() => this.createWithinTransaction(resolved, now));
    // The observers hear about the job only once it is committed: an event published
    // inside the transaction would describe a row that a rollback can take away.
    made.publish();
    return made.job;
  }

  /**
   * Creates the job row inside a transaction the caller already owns.
   *
   * The idempotency decision and the job row have to be one write. A job created outside
   * that transaction is a job nobody may ever run: the request that lost the race has
   * already been told which job won, so the row it created would sit in the queue for
   * ever, holding a place in the shared media budget that no worker will ever claim.
   *
   * The queued event is returned rather than published, so the caller can publish it
   * after the transaction commits.
   */
  createWithinTransaction(spec: JobSpec, now = new Date()): { job: JobResponse; publish: () => void } {
    const jobId = `job_${randomUUID().replaceAll("-", "")}`;
    const at = now.toISOString();
    this.#store.createJobRow({
      job_id: jobId, project_id: spec.projectId, kind: spec.kind,
      payload_digest: createHash("sha256").update(JSON.stringify(spec.payload ?? null)).digest("hex"),
      state: "queued", lease_owner: null, lease_expires_at: null, attempt: 0,
      max_attempts: maxAttemptsFor(spec.kind, spec.maxAttempts), cost_status: "unknown",
      created_at: at, updated_at: at,
    });
    const event = this.#store.appendJobEvent(jobId, "queued", at, { message: "Job queued" }, true);
    const job = this.#toResponse(this.require(jobId));
    return { job, publish: () => { this.#notify(event as unknown as JobEvent); } };
  }

  get(jobId: string): JobResponse | undefined {
    const row = this.#store.readJob(jobId);
    return row === undefined ? undefined : this.#toResponse(row);
  }

  /** Full record, including the fields added for M2.2 that old clients may ignore. */
  record(jobId: string): JobRecord | undefined {
    const row = this.#store.readJob(jobId);
    return row === undefined ? undefined : this.#toRecord(row);
  }

  // ── lease ───────────────────────────────────────────────────────────────────────────

  /**
   * Compare-and-set. Only a queued job can be taken, and only when no live lease is held,
   * so exactly one worker wins.
   */
  acquireLease(jobId: string, options: AcquireLeaseOptions): boolean {
    const now = options.now ?? new Date();
    const expires = now.getTime() + (options.leaseMs ?? DEFAULT_LEASE_MS);
    let event: ReturnType<RevisionStore["appendJobEvent"]> | undefined;
    const won = this.#store.atomic(() => {
      const acquired = this.#store.tryAcquireLease(jobId, options.owner, now.getTime(), expires);
      if (acquired) event = this.#store.appendJobEvent(jobId, "running", now.toISOString(),
        { message: `Lease acquired by ${options.owner}` }, true);
      return acquired;
    });
    if (!won) return false;
    this.#notify(event as unknown as JobEvent);
    return true;
  }

  /**
   * NL-011-A4 · take one local-media job under the shared budget.
   *
   * The capacity check, the global candidate choice, the lease compare-and-set and the
   * `running` event are one transaction, so two Hosts on one database cannot both take the
   * last slot. A refusal is not an error: the job stays `queued` with no event and the
   * producer's own scheduling loop tries again later.
   *
   * The budget is this database's configured capacity. A request may lower it for one
   * claim; it may never raise it. The candidate is chosen from the durable job row and the
   * committed facts of every producer; the caller does not say which job it wants, and a
   * caller that does not own the global head is told to wait.
   */
  claimMedia(request: MediaAdmissionRequest): MediaAdmissionOutcome {
    const leaseMs = request.leaseMs ?? DEFAULT_LEASE_MS;
    const clock = request.clock ?? (() => Date.now());
    const { outcome, event } = this.#store.claimMediaJob({
      owner: request.owner,
      leaseMs,
      clock,
      producer: request.producer,
      ...(request.expectJobId === undefined ? {} : { expectJobId: request.expectJobId }),
      ...(request.capacity === undefined ? {} : { requestedCapacity: assertMediaCapacity(request.capacity) }),
      ...(request.fault === undefined ? {} : { fault: request.fault }),
    });
    if (outcome.claimed && event !== undefined) this.#notify(event as unknown as JobEvent);
    return outcome;
  }

  /**
   * The head of the global media queue, read without taking anything.
   *
   * A producer that must not take a job it is already running reads the head first and
   * names it in `claimMedia`. A head that moved in between is refused with `HEAD_MOVED`
   * rather than replaced, so the queue is never narrowed to the caller's own rows.
   */
  mediaHead(): { readonly job_id: string; readonly producer: MediaProducer } | undefined {
    return this.#store.mediaHead();
  }

  /**
   * Extend a lease this worker still owns, for an attempt it still holds.
   *
   * A long render outlives the lease unless it says otherwise, and the lease is the only
   * thing that distinguishes this worker from the next one.
   */
  renewLease(jobId: string, identity: LeaseIdentity, leaseMs = DEFAULT_LEASE_MS, now = new Date()): boolean {
    return this.#store.renewLease(jobId, identity.owner, identity.attempt, now.getTime(),
      now.getTime() + leaseMs);
  }

  /** Whether this worker may still act on the job. Checked at every publishing boundary. */
  holdsLease(jobId: string, identity: LeaseIdentity, now = new Date()): boolean {
    return this.#store.holdsLease(jobId, identity.owner, identity.attempt, now.getTime());
  }

  releaseLease(jobId: string, owner: string, now = new Date()): boolean {
    let event: ReturnType<RevisionStore["appendJobEvent"]> | undefined;
    const released = this.#store.atomic(() => {
      const changed = this.#store.releaseLease(jobId, owner, now.getTime());
      if (changed) event = this.#store.appendJobEvent(jobId, "queued", now.toISOString(),
        { message: `Lease released by ${owner}` }, true);
      return changed;
    });
    if (event !== undefined) this.#notify(event as unknown as JobEvent);
    return released;
  }

  /**
   * Reclaim a lease nobody is holding any more. A reclaimed job goes back to `queued` while
   * attempts remain, and to `attention` once they do. It never becomes `succeeded`.
   */
  reapExpiredLeases(now = new Date(), excludedJobIds: ReadonlySet<string> = new Set()): Array<{ job_id: string; requeued: boolean; attention: boolean }> {
    // Dedicated journal owners settle these jobs before generic attention handling.
    const expired = this.#store.expiredLeases(now.getTime()).filter(job => !excludedJobIds.has(job.job_id));
    for (const job of expired) {
      const requeue = job.state === "running" && job.attempt < job.max_attempts;
      let event: ReturnType<RevisionStore["appendJobEvent"]> | undefined;
      const reclaimed = this.#store.atomic(() => {
        if (!this.#store.reclaimLease(job.job_id, requeue, now)) return false;
        event = this.#store.appendJobEvent(job.job_id, requeue ? "queued" : "attention", now.toISOString(),
          { message: requeue ? "Lease expired; returned to the queue for another attempt"
            : `Lease expired and attempts are exhausted (${job.attempt}/${job.max_attempts})` }, true);
        return true;
      });
      if (!reclaimed) continue;
      this.#notify(event as unknown as JobEvent);
      if (!requeue) {
        this.#store.markAttention(job.project_id, `txn_job_${job.job_id}`, "JOB_LEASE_LOST_EXHAUSTED",
          `失 lease 且已达 max_attempts 的 job ${job.job_id}`);
      }
    }
    return expired.map((job) => ({ job_id: job.job_id,
      requeued: job.state === "running" && job.attempt < job.max_attempts,
      attention: job.state === "cancel_requested" || job.attempt >= job.max_attempts }));
  }

  // ── state ───────────────────────────────────────────────────────────────────────────

  transition(jobId: string, to: JobState, extra: Partial<CallbackResult>
    & { message?: string; proposalId?: string; comparisonId?: string } = {}, now = new Date()): JobResponse {
    const current = this.require(jobId);
    const state = current.state;
    if (TERMINAL_JOB_STATES.has(state)) {
      throw new HttpError(409, "REVISION_CONFLICT", `JOB_TERMINAL:${state}`);
    }
    if (!(JOB_TRANSITIONS[state] ?? []).includes(to)) {
      throw new HttpError(409, "REVISION_CONFLICT", `INVALID_JOB_TRANSITION:${state}->${to}`);
    }
    this.#transition(jobId, to, now, extra);
    return this.#toResponse(this.require(jobId));
  }

  requestCancel(jobId: string, now = new Date()): JobResponse {
    const current = this.require(jobId);
    if (TERMINAL_JOB_STATES.has(current.state) || current.state === "cancel_requested") {
      return this.#toResponse(current);
    }
    this.#transition(jobId, "cancel_requested", now,
      { message: "Cancellation requested; completion may still arrive" });
    return this.#toResponse(this.require(jobId));
  }

  /**
   * A worker result. Only a job that is still `running` may be finalised; anything else is a
   * late arrival from a worker whose lease was reclaimed, so it is quarantined and the
   * current state is left alone.
   */
  recordCallback(jobId: string, lease: LeaseIdentity, result: CallbackResult,
    now = new Date()): { applied: boolean; quarantined: boolean } {
    const current = this.require(jobId);
    if (current.state === "cancel_requested" && current.lease_owner === lease.owner
      && current.attempt === lease.attempt) {
      let event: ReturnType<RevisionStore["appendJobEvent"]> | undefined;
      const applied = this.#store.atomic(() => {
        this.#store.quarantine(jobId, JSON.stringify(result.artifact ?? null),
          JSON.stringify(result.providerReceipt ?? null), now);
        const changed = this.#store.completeCancelledCallback(jobId, lease.owner, lease.attempt, now);
        if (changed) event = this.#store.appendJobEvent(jobId, "cancelled", now.toISOString(),
          { message: `${QUARANTINE_MESSAGE_PREFIX} result arrived after cancellation` }, true);
        return changed;
      });
      if (applied) {
        this.#notify(event as unknown as JobEvent);
        return { applied: false, quarantined: true };
      }
    }
    let event: ReturnType<RevisionStore["appendJobEvent"]> | undefined;
    const applied = this.#store.atomic(() => {
      const changed = current.state === "running"
        ? this.#store.completeCallback(jobId, lease.owner, lease.attempt, result.state,
          result.costStatus ?? "unknown", JSON.stringify(result.providerReceipt ?? null),
          result.terminalReason ?? "", result.comparisonId, result.error, now)
        : false;
      if (!changed) {
        this.#store.quarantine(jobId, JSON.stringify(result.artifact ?? null),
          JSON.stringify(result.providerReceipt ?? null), now);
        const latest = this.require(jobId);
        event = this.#store.appendJobEvent(jobId, latest.state, now.toISOString(),
          { message: `${QUARANTINE_MESSAGE_PREFIX} lease owner or attempt no longer matches` }, true);
      } else {
        event = this.#store.appendJobEvent(jobId, result.state, now.toISOString(),
          { message: result.message ?? `Job ${result.state}`,
            ...(result.error === undefined ? {} : { error: result.error }) }, true);
      }
      return changed;
    });
    this.#notify(event as unknown as JobEvent);
    if (!applied) return { applied: false, quarantined: true };
    return { applied: true, quarantined: false };
  }

  /**
   * NL-011-A2 · settle a proposal job and record its comparison in the same transaction.
   *
   * The result and the terminal state are one write. Either both are there or neither
   * is: there is no state in which the comparison is readable but the job is not settled,
   * and none in which the job is settled but its comparison was never written. The lease
   * is re-checked inside that transaction, so a lease lost while the caller was waiting
   * for the write lock loses the settlement too.
   *
   * Every other kind keeps the lifecycle its own callback always had.
   */
  settleProposalComparison(jobId: string, lease: LeaseIdentity, input: {
    readonly comparisonId: string;
    readonly receiptJson: string;
    readonly message: string;
    readonly terminalReason?: string;
    readonly costStatus?: "unknown" | "known";
  }): { applied: boolean; reason: string } {
    const outcome = this.#store.settleProposalComparison({
      jobId, owner: lease.owner, attempt: lease.attempt, kind: "proposal_comparison",
      comparisonId: input.comparisonId, receiptJson: input.receiptJson,
      costStatus: input.costStatus ?? "unknown", terminalReason: input.terminalReason ?? "",
      message: input.message,
    });
    if (outcome.applied && outcome.event !== undefined) this.#notify(outcome.event as unknown as JobEvent);
    return { applied: outcome.applied, reason: outcome.reason };
  }

  /**
   * The comparison a settled job recorded, or `undefined` when no settled job owns it.
   *
   * This is the read authority for a comparison this Host settled. The quarantined
   * artifact of a late result is never returned: a quarantined result is a result that
   * was refused, and a refused result is not readable.
   */
  readRecordedComparison(comparisonId: string): unknown | undefined {
    return this.#store.readRecordedProposalComparison(comparisonId);
  }

  // ── events and SSE ──────────────────────────────────────────────────────────────────

  /** Per-job monotonic sequence. `after` is a seq, so a reconnect never repeats or skips. */
  eventsAfter(jobId: string, after: number, limit = 500): JobEvent[] {
    this.require(jobId);
    // The wire event carries both ids: `seq` to resume by, `event_id` to dedupe by.
    return this.#store.jobEventsAfter(jobId, after, limit)
      .map((event) => ({ ...event }) as unknown as JobEvent);
  }

  subscribe(jobId: string, listener: Listener): () => void {
    this.require(jobId);
    const listeners = this.#listeners.get(jobId) ?? new Set<Listener>();
    listeners.add(listener);
    this.#listeners.set(jobId, listeners);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) this.#listeners.delete(jobId);
    };
  }

  // ── internals ───────────────────────────────────────────────────────────────────────

  require(jobId: string): JobRow {
    const row = this.#store.readJob(jobId);
    if (row === undefined) throw new HttpError(404, "NOT_FOUND", "Job not found");
    return row;
  }

  #transition(jobId: string, to: JobState, now: Date, extra: Partial<CallbackResult>
    & { message?: string; proposalId?: string; comparisonId?: string }): void {
    const at = now.toISOString();
    const message = extra.message
      ?? (extra.proposalId === undefined ? undefined : `proposal ${extra.proposalId}`);
    const event = this.#store.atomic(() => {
      this.#store.setJobState(jobId, to, at, extra.terminalReason ?? "", {
        ...(extra.proposalId === undefined ? {} : { proposal_id: extra.proposalId }),
        ...(extra.comparisonId === undefined ? {} : { comparison_id: extra.comparisonId }),
        ...(extra.error === undefined ? {} : { error_json: JSON.stringify(extra.error) }),
      });
      return this.#store.appendJobEvent(jobId, to, at, {
        ...(message === undefined ? {} : { message }),
        ...(extra.proposalId === undefined ? {} : { proposal_id: extra.proposalId }),
        ...(extra.comparisonId === undefined ? {} : { comparison_id: extra.comparisonId }),
        ...(extra.error === undefined ? {} : { error: extra.error }),
      }, true);
    });
    this.#notify(event as unknown as JobEvent);
  }

  #appendEvent(jobId: string, type: JobState, at: string,
    extra: { message?: string; proposal_id?: string; comparison_id?: string; error?: ApiError } = {}): void {
    const event = this.#store.appendJobEvent(jobId, type, at, extra);
    this.#notify(event as unknown as JobEvent);
  }

  /**
   * Tell the observers about an event that is already committed.
   *
   * A broken observer cannot undo what was committed and must not look like it did: the
   * claim that produced this event is durable, so a listener that throws is isolated here
   * instead of travelling back into the producer as if the claim itself had failed. The
   * other observers still receive the event, and anybody can read the committed state back
   * from the database.
   */
  #notify(event: JobEvent): void {
    for (const listener of this.#listeners.get(event.job_id) ?? []) {
      try { listener(event); }
      catch { /* a broken observer cannot consume a committed result */ }
    }
  }

  #toResponse(row: JobRow): JobResponse {
    // Same fields as before M2.2: old clients must see no difference.
    return {
      job_id: row.job_id, project_id: row.project_id, state: row.state,
      created_at: row.created_at, updated_at: row.updated_at,
      ...(row.proposal_id === null ? {} : { proposal_id: row.proposal_id }),
      ...(row.comparison_id === null ? {} : { comparison_id: row.comparison_id }),
      ...(row.error_json === null ? {} : { error: JSON.parse(row.error_json) as ApiError }),
    };
  }

  #toRecord(row: JobRow): JobRecord {
    const stored = this.#store.readJob(row.job_id);
    const response = this.#toResponse(row);
    return {
      ...response, attempt: row.attempt, max_attempts: row.max_attempts,
      lease_owner: row.lease_owner, cost_status: row.cost_status,
      quarantined_artifact: safeParse(stored?.quarantined_artifact_json ?? "null"),
      quarantined_receipt: safeParse(stored?.quarantined_receipt_json ?? "null"),
      terminal_reason: row.terminal_reason,
    };
  }
}

function safeParse(value: string): unknown {
  try { return JSON.parse(value) as unknown; } catch { return null; }
}
