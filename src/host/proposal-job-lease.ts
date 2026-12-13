import type { LeaseIdentity, PersistentJobStore } from "./persistent-job-store.js";

/**
 * NL-011-A · the lease one proposal job holds while its runner is working.
 *
 * The Host route used to take a lease and then never renew it, so a comparison that ran
 * longer than the lease (30 s by default, against a runner that may take 180 s) was reaped
 * underneath a worker that was still producing. This keeps the lease alive with the very
 * same compare-and-set the store already owns — `renewLease` matches on `state='running'`,
 * `lease_owner` and `attempt` — so a cancelled job, a superseded attempt and a foreign
 * owner can never be renewed.
 *
 * Nothing here settles a job and nothing here writes an artifact. When a renewal fails the
 * only action is to stop the heartbeat and abort the interruptible work this Host owns; the
 * existing reaper and `recordCallback` remain the only authorities for the job's state.
 */
export interface ProposalJobLeaseOptions {
  readonly jobs: PersistentJobStore;
  readonly jobId: string;
  /** The exact owner and attempt this Host acquired. Never re-derived. */
  readonly lease: LeaseIdentity;
  readonly leaseMs: number;
  /** Defaults to a third of the lease, the cadence every other worker in the Host uses. */
  readonly heartbeatMs?: number;
  /** Aborts this Host's own runner when the lease can no longer be renewed. */
  readonly controller: AbortController;
  readonly now?: () => Date;
  /** Observation only; a throwing observer never changes the outcome. */
  readonly onLost?: (reason: string) => void;
}

export class ProposalJobLease {
  readonly #options: ProposalJobLeaseOptions;
  readonly #heartbeatMs: number;
  #timer: ReturnType<typeof setInterval> | undefined;
  #stopped = false;
  #lost = false;
  #renewals = 0;

  constructor(options: ProposalJobLeaseOptions) {
    if (!Number.isSafeInteger(options.leaseMs) || options.leaseMs < 30) {
      throw new Error("Invalid proposal job lease duration");
    }
    const heartbeatMs = options.heartbeatMs ?? Math.max(1, Math.floor(options.leaseMs / 3));
    if (!Number.isSafeInteger(heartbeatMs) || heartbeatMs < 1 || heartbeatMs >= options.leaseMs) {
      throw new Error("Invalid proposal job lease heartbeat");
    }
    this.#options = options;
    this.#heartbeatMs = heartbeatMs;
  }

  /** Idempotent. A stopped lease never restarts, so no timer can outlive its job. */
  start(): void {
    if (this.#stopped || this.#timer !== undefined) return;
    this.#timer = setInterval(() => { this.#tick(); }, this.#heartbeatMs);
    this.#timer.unref?.();
  }

  /** Idempotent, never throws, and safe to call from every success, failure and close path. */
  stop(): void {
    this.#stopped = true;
    if (this.#timer !== undefined) {
      clearInterval(this.#timer);
      this.#timer = undefined;
    }
  }

  get lost(): boolean { return this.#lost; }

  get renewals(): number { return this.#renewals; }

  get active(): boolean { return this.#timer !== undefined; }

  /**
   * Whether this exact owner and attempt still hold an unexpired lease on a running job.
   * A closed or failing store answers `false`: a worker that cannot prove its lease may not
   * publish anything.
   */
  holds(): boolean {
    try {
      return this.#options.jobs.holdsLease(this.#options.jobId, this.#options.lease, this.#now());
    } catch {
      return false;
    }
  }

  #now(): Date { return this.#options.now?.() ?? new Date(); }

  #tick(): void {
    if (this.#stopped || this.#lost) return;
    let renewed = false;
    try {
      renewed = this.#options.jobs.renewLease(this.#options.jobId, this.#options.lease,
        this.#options.leaseMs, this.#now());
    } catch {
      renewed = false;
    }
    if (renewed) { this.#renewals += 1; return; }
    this.#lose("The proposal job lease could not be renewed");
  }

  #lose(reason: string): void {
    if (this.#lost) return;
    this.#lost = true;
    this.stop();
    try { this.#options.onLost?.(reason); } catch { /* observation never decides the outcome */ }
    if (!this.#options.controller.signal.aborted) this.#options.controller.abort(new Error(reason));
  }
}
