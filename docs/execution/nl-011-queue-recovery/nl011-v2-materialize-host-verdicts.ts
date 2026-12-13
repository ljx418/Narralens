/**
 * NL-011 · the isolated v2 Host driver · the verdict logic, as pure functions.
 *
 * The acceptance round has to say something precise about a shared budget: that the four
 * producers really competed for one slot, that only one of them held it at a time, that
 * the ones that waited cost no attempt and no lease, and that every job of the round is
 * attributable to a producer by its own durable inputs. Those are statements about a
 * ledger, so they are decided here, over plain rows, with no I/O at all — which is what
 * makes them testable without a Host, a database, a renderer or a network.
 *
 * The production rule is imported, not retyped: the media resource kinds come from
 * `src/host/media-admission.ts`, because the occupancy this module counts has to be the
 * occupancy the Host counts (`RevisionStore.#mediaOccupancy`).
 *
 * The shapes follow the production schema: `job.lease_expires_at` is an INTEGER of epoch
 * milliseconds (`src/host/projects/job-kind-migration.ts`), and `job_event.type` carries
 * the `running` record of a claim that really happened.
 */
import { MEDIA_RESOURCE_KINDS } from "../../../src/host/media-admission.js";
// The five slots of a prepared preview are the receipt module's own rule, not a list
// retyped here: the composition of the round has to require the slots the Host's own
// receipt carries.
import { REQUIRED_PREVIEW_SLOTS } from "./nl011-v2-preview-receipts.js";
// A TYPE import: the shape of an observation, and the reader that produces it, live
// in the ledger module. Nothing of that module is loaded at run time, so this module
// still does no I/O of its own.
import type { ProjectLedgerFacts, RowCount } from "./nl011-v2-project-ledger.js";

/** The job kinds that spend the one local-media slot. */
export const MEDIA_KINDS: readonly string[] = MEDIA_RESOURCE_KINDS;

/** The four producers of the round. */
export const PRODUCERS = ["project_creation", "created_task", "created_preview", "materialize"] as const;
export type ProducerName = typeof PRODUCERS[number];

/** One row of the `job` table, as the round reads it. */
export interface LedgerJobRow {
  readonly job_id: string;
  readonly kind: string;
  readonly project_id: string;
  readonly state: string;
  readonly attempt: number;
  readonly lease_owner: string | null;
  /** Epoch milliseconds, or null when the job holds no lease. */
  readonly lease_expires_at: number | null;
  readonly created_at: string;
  readonly updated_at: string;
}

/** One row of the `job_event` table. */
export interface JobEventRow {
  readonly job_id: string;
  readonly type: string;
  readonly created_at: string;
}

/** One row of `host_media_budget`. */
export interface BudgetRow {
  readonly id: number;
  readonly capacity: number;
  readonly source: string;
}

/** One observation of the ledger's occupancy, taken by the sampler. */
export interface OccupancySample {
  readonly at: string;
  /** Media jobs the production rule counts as occupying the slot. */
  readonly running_media: number;
  /** Media jobs that hold a lease right now. */
  readonly leased_media: number;
}

/**
 * The occupancy the production rule counts.
 *
 * A media job occupies the slot while it is `running`, and also while it is
 * `cancel_requested` with a live lease: the cancellation has not released the machine
 * yet. This mirrors `RevisionStore.#mediaOccupancy` exactly; the kinds come from the
 * production constant.
 */
export function mediaOccupancy(jobs: readonly LedgerJobRow[]): number {
  return jobs.filter((job) => MEDIA_KINDS.includes(job.kind)
    && (job.state === "running"
      || (job.state === "cancel_requested" && job.lease_expires_at !== null))).length;
}

/** The media jobs that hold a lease right now. */
export function leasedMediaJobs(jobs: readonly LedgerJobRow[]): LedgerJobRow[] {
  return jobs.filter((job) => MEDIA_KINDS.includes(job.kind) && job.lease_owner !== null);
}

/** The largest occupancy the sampler ever saw. */
export function peakOccupancy(samples: readonly OccupancySample[]): number {
  return samples.reduce((peak, sample) => Math.max(peak, sample.running_media), 0);
}

/**
 * A job that waited: it is queued, it never took an attempt and it holds no lease.
 *
 * This is what a producer that found the slot busy must look like on the ledger. A job
 * that shows an attempt, a lease or a `running` event while it was supposed to wait did
 * not wait — it competed.
 */
export function isQueuedWithoutLease(job: LedgerJobRow): boolean {
  return job.state === "queued" && job.attempt === 0 && job.lease_owner === null;
}

/** The jobs of the round: the rows that were not there before the round started. */
export function newJobsSince(before: ReadonlySet<string>, after: readonly LedgerJobRow[]): LedgerJobRow[] {
  return after.filter((job) => !before.has(job.job_id));
}

/** How many times each job was actually taken by a producer. */
export function runningEventCounts(events: readonly JobEventRow[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const event of events) {
    if (event.type !== "running") continue;
    counts.set(event.job_id, (counts.get(event.job_id) ?? 0) + 1);
  }
  return counts;
}

/** The holder of the one slot: a job that took a lease and has not given it back. */
export interface HolderObservation {
  readonly job_id: string;
  readonly producer: string;
  readonly state: string;
  readonly lease_owner: string | null;
  /** Epoch milliseconds. */
  readonly lease_expires_at: number | null;
  /** The moment the observation was taken. */
  readonly at: string;
}

/** A producer that was waiting for the slot while the holder had it. */
export interface WaitingObservation {
  readonly producer: string;
  readonly job_id: string;
  readonly state: string;
  readonly attempt: number;
  readonly lease_owner: string | null;
  readonly running_events: number;
}

/**
 * Whether the observation of the contention came back whole.
 *
 * The holder, the waiters and the `running` events are read inside ONE read
 * transaction. If that read did not come back whole — the transaction could not be
 * opened, a statement failed, the connection died — then the observation says nothing,
 * and a verdict built out of "no waiter was seen" would read as "no waiter competed".
 * That is exactly the shape of a false green, so an incomplete observation is a refusal.
 */
export interface ContentionObservation {
  /** Whether the whole observation was read and came back. */
  readonly complete: boolean;
  /** What went wrong, when it did not. */
  readonly error?: string;
}

/** What the contention has to show. */
export interface ContentionVerdict {
  readonly ok: boolean;
  readonly reasons: string[];
}

/**
 * The cross-producer contention.
 *
 * The holder has to hold a live lease at the moment of the observation, every waiting
 * producer has to look like a waiter (queued, no attempt, no lease, no `running` event),
 * and the waiting has to be *across* producers: a producer that waits for itself proves
 * nothing about the shared slot.
 */
export function judgeContention(holder: HolderObservation, waiting: readonly WaitingObservation[],
  observation: ContentionObservation): ContentionVerdict {
  const reasons: string[] = [];
  if (!observation.complete) {
    reasons.push(`the contention observation did not come back whole (${observation.error ?? "unknown reason"})`);
  }
  if (holder.lease_owner === null) reasons.push("the holder holds no lease");
  if (holder.state !== "running") reasons.push(`the holder is ${holder.state}, not running`);
  if (holder.lease_expires_at === null) {
    reasons.push("the holder's lease has no expiry");
  } else {
    const observedAt = Date.parse(holder.at);
    if (Number.isFinite(observedAt) && holder.lease_expires_at <= observedAt) {
      reasons.push("the holder's lease had already expired");
    }
  }
  if (waiting.length === 0) reasons.push("no producer waited for the slot");
  // The competition has to be ACROSS producers. One producer waiting for its own next
  // job proves nothing about a shared slot, so the waiters have to come from at least
  // two different producers.
  const waitingProducers = new Set(waiting.map((entry) => entry.producer));
  if (waiting.length > 0 && waitingProducers.size < 2) {
    reasons.push(`the waiters are all of one producer (${[...waitingProducers].join(", ")})`);
  }
  for (const entry of waiting) {
    if (entry.state !== "queued") reasons.push(`${entry.producer}: the waiting job is ${entry.state}, not queued`);
    if (entry.attempt !== 0) reasons.push(`${entry.producer}: the waiting job already spent attempt ${entry.attempt}`);
    if (entry.lease_owner !== null) reasons.push(`${entry.producer}: the waiting job holds a lease`);
    if (entry.running_events !== 0) reasons.push(`${entry.producer}: the waiting job was taken ${entry.running_events} time(s)`);
    if (entry.producer === holder.producer) reasons.push(`${entry.producer}: the waiting job is the holder's own producer`);
  }
  return { ok: reasons.length === 0, reasons };
}

/* ------------------------------------------------------------------ *
 * The REAL claim invocations.
 *
 * The queue snapshot above says that work has not started. It does not say that anybody
 * ASKED, who asked, or what the answer was — and the Round 9 review matrix is explicit
 * that "a queue snapshot without a claim invocation/result ... fails".
 *
 * So the round observes the real `PersistentJobStore.claimMedia` calls themselves: an
 * ephemeral, read-only observer wraps the production method, delegates to it exactly
 * once, and writes down what the real call was and what it really returned. These
 * verdicts are decided over that trace.
 * ------------------------------------------------------------------ */

/** The holder's lease, as the observer read it independently of the claim. */
export interface HolderLeaseObservation {
  /** The job that holds the slot. */
  readonly job_id: string;
  /** The state of that job, as the row says it. */
  readonly state: string;
  /** The owner of the lease, or null when the job holds none. */
  readonly lease_owner: string | null;
  /** Epoch milliseconds, or null when the job holds no lease. */
  readonly lease_expires_at: number | null;
  /** The attempt the row carried, or null when it could not be read. */
  readonly attempt: number | null;
  /** When the read happened, in epoch milliseconds. */
  readonly at_ms: number;
  /** Whether the read came back whole. */
  readonly read_ok: boolean;
  /** Whether the lease was live at the moment of the read. */
  readonly lease_live: boolean;
  /**
   * The observer's own count of the reads it had taken.
   *
   * Two reads of the holder's lease are two reads. A read that was REUSED for both
   * sides of a call carries one number, and the verdict refuses it.
   */
  readonly read_seq: number | null;
}

/** One observed invocation of the real `claimMedia`. */
export interface ClaimObservation {
  /** The producer the REAL request named. */
  readonly producer: string;
  /** The lease owner the REAL request named. */
  readonly owner: string;
  /** The job the real request named, when it named one. */
  readonly request_job_id: string | null;
  /** The producer-owned durable identity, as the real input resolved it. */
  readonly request_identity: string | null;
  /** Whether the call came from one of the Host's own producer modules. */
  readonly attributed: boolean;
  /** The production module the call came from, when it came from one. */
  readonly call_site: string | null;
  /**
   * The canonical path of the DIRECT CALLER the observer saw.
   *
   * The allow-list carries the canonical path of every allowed production module, and
   * the two are compared for EQUALITY. A call site that names a module but was reached
   * through another path is not that module.
   */
  readonly call_site_path: string | null;
  /** Whether the real call took a lease. */
  readonly claimed: boolean;
  /** The reason the REAL call returned. */
  readonly reason: string;
  /** How many media jobs the real call counted. */
  readonly occupied: number | null;
  /** The budget the real call decided against. */
  readonly capacity: number | null;
  /** When the invocation was made, in epoch milliseconds. */
  readonly at_ms: number;
  /** The holder's lease, read BEFORE the call. */
  readonly holder_before: HolderLeaseObservation | null;
  /** The holder's lease, read AFTER the call. */
  readonly holder_after: HolderLeaseObservation | null;
}

/** One production module a Host producer may claim the shared slot from.
 *
 *  The allow-list is DATA, not an import: the verdict module does no I/O and does not
 *  know the observer's own module. The round hands the list in, and a round that hands
 *  in nothing refuses every refusal — an empty allow-list is not a free pass. */
export interface ClaimCallSite {
  /** The production module the call came from. */
  readonly call_site: string;
  /** The producer that module belongs to. */
  readonly producer: ProducerName;
  /**
   * The canonical ABSOLUTE path of that module in this checkout.
   *
   * The observation carries the canonical path of the direct caller the observer saw,
   * and the two are compared for EQUALITY. A label alone proves nothing: a file that
   * merely carries the same name, in another root or with another suffix, is not that
   * module.
   */
  readonly resolved_path: string;
}

/**
 * What the ROUND's own facts about the one slot are.
 *
 * A refusal that is refused against a holder the round never parked, or after the round
 * gave the slot back, or for a job that was not one of the round's own waiters, proves
 * nothing about THIS round. These are the facts that bind the observed refusals to the
 * round: the holder the round parked, the window it held it for, the waiters the round
 * saw waiting, and what each of them was claimed by afterwards.
 *
 * The facts are DATA, like the allow-list: the verdict module does no I/O, and a round
 * that hands in nothing is refused.
 */
export interface ClaimWaiterFacts {
  /** The producer that owns this waiter. */
  readonly producer: string;
  /** The job that was waiting for the one slot. */
  readonly job_id: string;
  /** The state of the job BEFORE the holder was released. */
  readonly state_before: string;
  /** The attempt of the job BEFORE the holder was released. */
  readonly attempt_before: number;
  /** The lease owner of the job BEFORE the holder was released. */
  readonly lease_owner_before: string | null;
  /** How many `running` events the job had BEFORE the holder was released. */
  readonly running_events_before: number;
  /** How many `running` events the job has now. */
  readonly running_events_after: number;
  /** How many `running` events the job got AFTER the holder was released. */
  readonly running_events_after_release: number;
  /** The state of the job now. */
  readonly state_after: string;
}

/**
 * The ROUND's own facts about the one slot.
 *
 * A refusal that is refused against a holder the round never parked, or after the round
 * gave the slot back, or for a job that was not one of the round's own waiters, proves
 * nothing about THIS round. These are the facts that bind the observed refusals to the
 * round: the holder the round parked, the window it held it for, the waiters the round
 * saw waiting, and what each of them was claimed by afterwards.
 *
 * The facts are DATA, like the allow-list: the verdict module does no I/O, and a round
 * that hands in nothing is refused.
 */
export interface ClaimRoundFacts {
  /** The job the round parked as the holder of the one slot. */
  readonly holder_job_id: string;
  /** The holder's lease owner, as the round's own snapshot showed it. */
  readonly holder_lease_owner: string | null;
  /** The holder's state, as the round's own snapshot showed it. */
  readonly holder_state: string;
  /** The holder's lease expiry, as the round's own snapshot showed it. */
  readonly holder_lease_expires_at: number | null;
  /** When the round saw the holder take the slot. Null when it never saw it. */
  readonly holder_parked_at_ms: number | null;
  /** When the round gave the slot back. Null when the holder was never released. */
  readonly holder_released_at_ms: number | null;
  /** The round's own waiters: the jobs each producer was seen waiting on. */
  readonly waiters: readonly ClaimWaiterFacts[];
}

/** A refusal that is NOT evidence, and why it is not. */
export interface ClaimRefusalDiagnostic {
  /** The producer the real request named. */
  readonly producer: string;
  /** The durable identity the real input resolved to, when it resolved to one. */
  readonly request_identity: string | null;
  /** When the call was made, in epoch milliseconds. */
  readonly at_ms: number;
  /** Why this refusal is not evidence of contention. */
  readonly why: string;
}

/** What the real claim invocations have to show. */
export interface ClaimRefusalVerdict {
  readonly ok: boolean;
  readonly reasons: string[];
  /** The producer roles that really were refused behind a live holder. */
  readonly refused_roles: readonly string[];
  /** How many refusals the observer saw at all. */
  readonly refusals_seen: number;
  /** How many of them were made by a Host producer and joined to a durable input. */
  readonly qualifying: number;
  /**
   * The refusals that were NOT evidence — a background poll, a call outside the
   * holder's window, a call for a job that is not one of the round's waiters.
   *
   * They are KEPT, because a trace that hides them is a trace that hides something,
   * and they are NOT failures: a producer that polls while it has nothing to do really
   * gets `CAPACITY_EXHAUSTED`, and that fact says nothing about contention.
   */
  readonly diagnostics: readonly ClaimRefusalDiagnostic[];
}

/**
 * Why ONE observed refusal is not evidence of a real contention.
 *
 *  Every reason here is a way the refusal can be a lie, and each one is stated in the
 *  matrix's own terms: a call that reached a module by another path is not that module;
 *  a refusal that did not report `occupied=1, capacity=1` is not the shared budget being
 *  spent; a holder that was not live before and after the call means the slot was free
 *  and the refusal happened for some other reason; a holder that was not the holder the
 *  round parked says the refusal happened in a different round; and an invocation that
 *  cannot be joined to the producer's own durable input belongs to no producer at all. */
function claimRefusalProblems(
  entry: ClaimObservation,
  waiter: ClaimWaiterFacts,
  owned: ReadonlyMap<string, readonly string[]>,
  callSites: readonly ClaimCallSite[],
  facts: ClaimRoundFacts,
): string[] {
  const problems: string[] = [];
  // A record that CLAIMS the one slot and REFUSES it at the same time is not a refusal:
  // it contradicts itself. The real admission never answers that way — the capacity
  // branch answers `claimed: false, reason: CAPACITY_EXHAUSTED` — so a record that says
  // both is inconsistent observation data, and inconsistent data is never evidence.
  if (entry.claimed) {
    problems.push("the record claims the one slot and refuses it at the same time");
  }
  // The call site and the producer have to agree, and the call site has to be one of the
  // round's own production modules — reached through its OWN resolved path. A trace that
  // names a module nobody produces from, that names one module and attributes the call
  // to another, or that names a module it did not come from, is a forged trace.
  if (entry.call_site === null) {
    problems.push("the refusal names no production call site");
  } else {
    const site = callSites.find((candidate) => candidate.call_site === entry.call_site);
    if (site === undefined) {
      problems.push(`the refusal names an unknown call site: ${entry.call_site}`);
    } else if (site.producer !== entry.producer) {
      problems.push(`the call site ${entry.call_site} belongs to ${site.producer},`
        + ` not to ${entry.producer}`);
    } else if (entry.call_site_path === null) {
      problems.push("the refusal names no resolved path for the call site");
    } else if (entry.call_site_path !== site.resolved_path) {
      problems.push(`the call site ${entry.call_site} was reached through`
        + ` ${entry.call_site_path}, not through ${site.resolved_path}`);
    }
  }
  if (entry.occupied !== 1 || entry.capacity !== 1) {
    problems.push(`the refusal reported occupied=${entry.occupied ?? "unknown"},`
      + ` capacity=${entry.capacity ?? "unknown"}, expected occupied=1, capacity=1`);
  }
  // A request that NAMED a job has to name the very job the durable input resolved to.
  // A named job that is not the resolved identity is a request for something else.
  if (entry.request_job_id !== null && entry.request_job_id !== entry.request_identity) {
    problems.push(`the named job ${entry.request_job_id} and the resolved identity`
      + ` ${entry.request_identity ?? "none"} are not the same job`);
  }
  if (entry.request_identity === null) {
    problems.push("the invocation could not be joined to the producer's own durable input");
  } else {
    const ownedJobs = owned.get(entry.producer) ?? [];
    if (!ownedJobs.includes(entry.request_identity)) {
      problems.push(`${entry.request_identity} is not a durable job of ${entry.producer}`);
    }
  }
  const before = entry.holder_before;
  const after = entry.holder_after;
  // A missing read is NOT evidence, and the walk stops HERE: the reads below would read
  // a null. A missing read can never crash the verdict, and a verdict that crashed on a
  // missing read would prove nothing about the rule it is judging.
  if (before === null || after === null) {
    problems.push("the holder's lease was not read independently before and after the call");
    return problems;
  } else {
    if (!before.read_ok || !after.read_ok) problems.push("the holder's lease could not be read");
    // Two reads are two reads: the observer's own counter says so.
    if (before.read_seq === null || after.read_seq === null) {
      problems.push("the holder's reads carry no read sequence");
    } else if (before.read_seq === after.read_seq) {
      problems.push("the same holder read was used for both sides of the call");
    }
    if (!before.lease_live) problems.push("the holder held no live lease before the call");
    if (!after.lease_live) problems.push("the holder held no live lease after the call");
    if (before.job_id === "" || after.job_id === "") problems.push("the holder's job could not be named");
    if (before.job_id !== after.job_id) problems.push("the holder's job changed across the call");
    // The SAME holder: the one the round parked, and the one the round's own snapshot
    // showed. A refusal behind some other holder says nothing about this round.
    if (before.job_id !== facts.holder_job_id) {
      problems.push(`the holder was ${before.job_id}, not the ${facts.holder_job_id} the round parked`);
    }
    if (after.job_id !== facts.holder_job_id) {
      problems.push(`the holder was ${after.job_id} after the call,`
        + ` not the ${facts.holder_job_id} the round parked`);
    }
    if (before.lease_owner === null || after.lease_owner === null) {
      problems.push("the holder's lease has no owner");
    } else if (before.lease_owner !== after.lease_owner) {
      problems.push("the holder's lease owner changed across the call");
    } else if (before.lease_owner !== facts.holder_lease_owner) {
      problems.push(`the holder's lease owner was ${before.lease_owner},`
        + ` not the ${facts.holder_lease_owner ?? "none"} the round saw`);
    }
    if (before.state !== after.state) {
      problems.push("the holder's state changed across the call");
    } else if (before.state !== facts.holder_state) {
      problems.push(`the holder's state was ${before.state},`
        + ` not the ${facts.holder_state} the round saw`);
    }
    if (before.attempt === null || after.attempt === null) {
      problems.push("the holder's attempt could not be read");
    } else if (before.attempt !== after.attempt) {
      problems.push("the holder's attempt changed across the call");
    }
    if (before.lease_expires_at === null || after.lease_expires_at === null) {
      problems.push("the holder's lease has no expiry");
    } else {
      // A renewed lease moves its expiry FORWARD. It may not move it backwards.
      if (after.lease_expires_at < before.lease_expires_at) {
        problems.push("the holder's lease expiry moved backwards across the call");
      }
      if (entry.at_ms > before.lease_expires_at) {
        problems.push("the call happened after the holder's lease had expired");
      }
      if (entry.at_ms > after.lease_expires_at) {
        problems.push("the call happened after the holder's lease had expired");
      }
    }
    if (entry.at_ms > after.at_ms) problems.push("the call was recorded after the holder was read again");
    if (before.job_id === entry.request_identity) {
      problems.push("the holder is the refusing producer's own job");
    }
  }
  // The waiter: it really was waiting, and it really was taken AFTER the release.
  if (waiter.state_before !== "queued") {
    problems.push(`the waiter ${waiter.job_id} was ${waiter.state_before} before the release,`
      + " not queued");
  }
  if (waiter.attempt_before !== 0) {
    problems.push(`the waiter ${waiter.job_id} had attempt ${waiter.attempt_before} before the release,`
      + " not 0");
  }
  if (waiter.lease_owner_before !== null) {
    problems.push(`the waiter ${waiter.job_id} held a lease before the release`);
  }
  if (waiter.running_events_before !== 0) {
    problems.push(`the waiter ${waiter.job_id} already had ${waiter.running_events_before}`
      + " running event(s) before the release");
  }
  if (waiter.running_events_after_release < 1) {
    problems.push(`the waiter ${waiter.job_id} was not taken after the holder was released`);
  }
  if (waiter.running_events_after < 1) {
    problems.push(`the waiter ${waiter.job_id} was never taken`);
  }
  if (waiter.state_after === "queued") {
    problems.push(`the waiter ${waiter.job_id} is still queued after the release`);
  }
  return problems;
}

/** Why a refusal is NOT evidence, when it is a real refusal but not THIS round's. */
function windowProblem(entry: ClaimObservation, facts: ClaimRoundFacts): string | null {
  if (facts.holder_parked_at_ms === null) return "the round did not record when the holder was parked";
  if (facts.holder_released_at_ms === null) return "the round did not record when the holder was released";
  if (entry.at_ms < facts.holder_parked_at_ms) return "the call happened before the holder was parked";
  if (entry.at_ms >= facts.holder_released_at_ms) return "the call happened after the holder was released";
  return null;
}

/**
 * The real claim invocations behind the holder.
 *
 * The matrix asks for at least two DIFFERENT producer roles that really executed their
 * production claim path while the holder had a live lease, and that really got
 * `CAPACITY_EXHAUSTED` with `occupied=1` and `capacity=1`. A refusal that was not made
 * by a Host producer, a refusal that does not join to a durable producer input, a
 * refusal that happened after the holder gave the slot back, and a refusal whose holder
 * was not live across the call are all refused here — a trace that cannot say NO is not
 * evidence.
 *
 * The allow-list of production call sites comes in as data. A refusal has to name one of
 * the round's own producer modules, that module has to belong to the producer the
 * refusal claims, and the module has to have been reached through its OWN resolved path.
 * A trace that names a module nobody produces from is a forged trace, and an allow-list
 * that was not supplied refuses every refusal rather than passing it.
 *
 * The ROUND's own facts come in as data too. A refusal only counts when it happened
 * INSIDE the window in which the round held the one slot, and when it was made for one
 * of the round's own waiters. Everything else is a DIAGNOSTIC: a producer that polls
 * while it has nothing to do really gets `CAPACITY_EXHAUSTED`, and that says nothing
 * about contention — but it is kept, because a trace that hides it hides something.
 */
export function judgeClaimRefusals(input: {
  readonly observations: readonly ClaimObservation[];
  /** The durable job ids each producer owns, read from its own durable input. */
  readonly producer_owned_jobs: ReadonlyMap<string, readonly string[]>;
  /** The production modules a Host producer may claim the shared slot from. */
  readonly call_sites: readonly ClaimCallSite[];
  /** The ROUND's own facts: the holder, the window, the waiters. */
  readonly facts: ClaimRoundFacts;
  /** How many distinct producer roles have to have been refused. */
  readonly required_roles?: number;
}): ClaimRefusalVerdict {
  const required = input.required_roles ?? 2;
  const reasons: string[] = [];
  const diagnostics: ClaimRefusalDiagnostic[] = [];
  if (input.observations.length === 0) reasons.push("no claim invocation was observed at all");
  const refusals = input.observations.filter((entry) => entry.reason === "CAPACITY_EXHAUSTED");
  if (refusals.length === 0) reasons.push("no claim invocation was refused with CAPACITY_EXHAUSTED");
  const refusedRoles = new Set<string>();
  let qualifying = 0;
  for (const entry of refusals) {
    const diagnostic = (why: string): void => {
      diagnostics.push({
        producer: entry.producer, request_identity: entry.request_identity,
        at_ms: entry.at_ms, why,
      });
    };
    // A call that no producer of the Host made is not evidence of contention. It is
    // kept as a diagnostic, because a trace that hides it hides something.
    if (!entry.attributed) {
      diagnostic("the refusal was not made by a Host producer");
      continue;
    }
    // A call outside the window in which the round held the one slot is not evidence
    // about THIS round.
    const outside = windowProblem(entry, input.facts);
    if (outside !== null) {
      diagnostic(outside);
      continue;
    }
    // The refusal has to be for one of the round's own waiters, and for exactly one.
    const waiters = input.facts.waiters.filter((waiter) => waiter.job_id === entry.request_identity);
    if (waiters.length === 0) {
      diagnostic("the refusal was not for one of the round's own waiters");
      continue;
    }
    if (waiters.length > 1) {
      reasons.push(`${entry.producer}: the round's own waiters are ambiguous for`
        + ` ${entry.request_identity ?? "none"}`);
      continue;
    }
    const waiter = waiters[0]!;
    if (waiter.producer !== entry.producer) {
      reasons.push(`${entry.producer}: ${entry.request_identity ?? "none"} is the waiter of`
        + ` ${waiter.producer}, not of ${entry.producer}`);
      continue;
    }
    const problems = claimRefusalProblems(
      entry, waiter, input.producer_owned_jobs, input.call_sites, input.facts);
    if (problems.length === 0) {
      qualifying += 1;
      refusedRoles.add(entry.producer);
      continue;
    }
    for (const problem of problems) reasons.push(`${entry.producer}: ${problem}`);
  }
  if (refusedRoles.size < required) {
    reasons.push(`only ${refusedRoles.size} producer role(s) really were refused behind a live holder`
      + ` (${[...refusedRoles].join(", ") || "none"}), expected at least ${required}`);
  }
  return {
    ok: reasons.length === 0,
    reasons,
    refused_roles: [...refusedRoles],
    refusals_seen: refusals.length,
    qualifying,
    diagnostics,
  };
}

/**
 * What the ROUND itself knows about the one slot, BEFORE it gives the slot back.
 *
 * These are the facts the release gate is allowed to use. They are DATA, like the
 * allow-list and the round facts above: the gate does no I/O, and a round that hands in
 * nothing is refused.
 */
export interface PreReleaseRoundFacts {
  /** The job the round parked as the holder of the one slot. */
  readonly holder_job_id: string;
  /** When the round saw the holder take the slot. Null when it never saw it. */
  readonly holder_parked_at_ms: number | null;
  /**
   * The round's own waiters: the job that was waiting for the slot, AND the producer
   * that owns it.
   *
   * The association is part of the fact and not a detail of it. A flat list of job ids
   * cannot say who was waiting: a refusal for one of the round's waiters, made by a
   * producer that does NOT own that waiter, is a refusal about somebody else's
   * contention — and two waiters for one job id are an AMBIGUOUS association, which is
   * never evidence either. The final judge applies the same rule over the same facts.
   */
  readonly waiters: readonly PreReleaseWaiter[];
}

/** One of the round's own waiters: the job, and the producer that owns it. */
export interface PreReleaseWaiter {
  /** The job the round saw waiting for the one slot. */
  readonly job_id: string;
  /** The producer that owns that job. */
  readonly producer: ProducerName;
}

/** What the release gate decided about the refusals it has seen so far. */
export interface PreReleaseRefusalGate {
  /** The distinct producer roles that really qualify. */
  readonly roles: readonly string[];
  /** How many refusals qualify. */
  readonly qualifying: number;
  /** The waiter jobs the qualifying refusals belong to. */
  readonly eligible_waiter_job_ids: readonly string[];
  /**
   * The refusals that do NOT qualify, and why each one does not.
   *
   * They are KEPT, because a trace that hides them hides something: a producer that
   * polls while it has nothing to do, or a refusal that happened behind some other
   * holder, is a fact about the round and not a failure of it.
   */
  readonly rejected: readonly ClaimRefusalDiagnostic[];
  /** Whether the gate is satisfied: enough distinct roles really were refused. */
  readonly ok: boolean;
  /** Why it is not satisfied. */
  readonly reasons: readonly string[];
}

/**
 * Why the holder's own reads do not prove that the refusal happened behind the round's
 * holder — or null when they do.
 *
 * The reads are read as DATA, and a missing read is answered with a reason and not with
 * a crash: the gate has to be able to say "this refusal is not evidence" about a trace
 * whose read did not come back, and it cannot say that by dereferencing a null.
 */
function holderReadProblem(entry: ClaimObservation, holderJobId: string): string | null {
  const before = entry.holder_before;
  const after = entry.holder_after;
  if (before === null || after === null) {
    return "the holder's lease was not read independently before and after the call";
  }
  if (!before.read_ok || !after.read_ok) return "the holder's lease could not be read";
  if (!before.lease_live || !after.lease_live) {
    return "the holder held no live lease across the call";
  }
  // TWO READS ARE TWO READS: the observer's own counter says which read it was. A read
  // with no sequence, or the SAME sequence on both sides of the call, is one read used
  // twice — and the final judge refuses exactly that.
  if (before.read_seq === null || after.read_seq === null) {
    return "the holder's reads carry no read sequence";
  }
  if (before.read_seq === after.read_seq) {
    return "the same holder read was used for both sides of the call";
  }
  if (before.job_id !== holderJobId || after.job_id !== holderJobId) {
    return `the holder was ${before.job_id}, not the ${holderJobId} the round parked`;
  }
  return null;
}

/**
 * The gate the driver waits on BEFORE it releases the one slot.
 *
 * The driver used to wait for any two attributed, in-window refusals. That is not the
 * matrix: the two refusals have to be about THIS round's contention — for one of the
 * round's own waiters, made by the producer that OWNS that waiter, with the shared
 * budget really spent (`occupied=1, capacity=1`) and the round's own holder read
 * independently before and after the call, as TWO reads. A refusal for a job the round
 * never saw waiting, a refusal for one of the round's waiters made by a producer that
 * does not own it, a refusal whose waiter association is ambiguous, a refusal that does
 * not report the budget as spent, and a refusal whose holder reads are missing, carry
 * no read sequence, are one reused read, or name another holder are NOT this round's
 * contention, and a gate that counted them would release the holder and mark the round
 * green while the final judge refused it.
 *
 * So the gate counts only the refusals that qualify, and it stays PENDING for the rest:
 * the driver waits, BOUNDED, for a second role that really qualifies, and a round that
 * never gets one is a failed round and not a green one.
 */
export function judgePreReleaseRefusals(input: {
  readonly observations: readonly ClaimObservation[];
  /** The round's own facts: the holder it parked, and the waiters it saw waiting. */
  readonly facts: PreReleaseRoundFacts;
  /** How many distinct producer roles have to have been refused. */
  readonly required_roles?: number;
}): PreReleaseRefusalGate {
  const required = input.required_roles ?? 2;
  const roles = new Set<string>();
  const eligibleWaiters = new Set<string>();
  const rejected: ClaimRefusalDiagnostic[] = [];
  let qualifying = 0;
  const refuse = (entry: ClaimObservation, why: string): void => {
    rejected.push({
      producer: entry.producer, request_identity: entry.request_identity,
      at_ms: entry.at_ms, why,
    });
  };
  for (const entry of input.observations) {
    // Only a refusal is a candidate. A call that was not refused says nothing about
    // contention, and it is not even a diagnostic of the round's contention.
    if (entry.reason !== "CAPACITY_EXHAUSTED") continue;
    // A record that claims the slot and refuses it at the same time contradicts itself.
    if (entry.claimed) {
      refuse(entry, "the record claims the one slot and refuses it at the same time");
      continue;
    }
    // A call that no producer of the Host made is not evidence of contention.
    if (!entry.attributed) {
      refuse(entry, "the refusal was not made by a Host producer");
      continue;
    }
    // The round has to know when it parked the holder, or it cannot say that the
    // refusal happened behind it.
    if (input.facts.holder_parked_at_ms === null) {
      refuse(entry, "the round did not record when the holder was parked");
      continue;
    }
    if (entry.at_ms < input.facts.holder_parked_at_ms) {
      refuse(entry, "the call happened before the holder was parked");
      continue;
    }
    // The refusal has to be for one of the round's OWN waiters, AND the producer that
    // made it has to be the producer that OWNS that waiter: a refusal for a job the
    // round never saw waiting says nothing about THIS round's contention, and a refusal
    // for the round's waiter made by somebody else says nothing about it either.
    if (entry.request_identity === null) {
      refuse(entry, "the refusal was not for one of the round's own waiters");
      continue;
    }
    const waiters = input.facts.waiters.filter((waiter) => waiter.job_id === entry.request_identity);
    if (waiters.length === 0) {
      refuse(entry, "the refusal was not for one of the round's own waiters");
      continue;
    }
    // Two waiters for ONE job id are an ambiguous association: the round cannot say
    // which producer was waiting, so the refusal cannot be joined to a waiter at all.
    if (waiters.length > 1) {
      refuse(entry, `the round's own waiters are ambiguous for ${entry.request_identity ?? "none"}`);
      continue;
    }
    const owner = waiters[0]!.producer;
    if (owner !== entry.producer) {
      refuse(entry, `${entry.producer}: ${entry.request_identity ?? "none"} is the waiter of`
        + ` ${owner}, not of ${entry.producer}`);
      continue;
    }
    // The shared budget has to have really been spent, one slot and one holder.
    if (entry.occupied !== 1 || entry.capacity !== 1) {
      refuse(entry, `the refusal reported occupied=${entry.occupied ?? "unknown"},`
        + ` capacity=${entry.capacity ?? "unknown"}, expected occupied=1, capacity=1`);
      continue;
    }
    // The holder's lease has to have been read INDEPENDENTLY, before and after the call,
    // and the holder it names has to be the one the round parked. A refusal behind some
    // other holder says nothing about this round.
    const holderProblem = holderReadProblem(entry, input.facts.holder_job_id);
    if (holderProblem !== null) {
      refuse(entry, holderProblem);
      continue;
    }
    qualifying += 1;
    roles.add(entry.producer);
    eligibleWaiters.add(entry.request_identity);
  }
  const reasons: string[] = [];
  if (roles.size < required) {
    reasons.push(`only ${roles.size} producer role(s) really were refused behind the live holder`
      + ` (${[...roles].join(", ") || "none"}), expected at least ${required}`);
  }
  return {
    roles: [...roles],
    qualifying,
    eligible_waiter_job_ids: [...eligibleWaiters],
    rejected,
    ok: reasons.length === 0,
    reasons,
  };
}

/** What the round's own reconciliation of the eligible waiters says. */
export interface WaiterReconciliation {
  readonly ok: boolean;
  readonly reasons: readonly string[];
}

/**
 * The eligible waiters, reconciled with the round's own facts AFTER the release.
 *
 * The release gate named the waiters whose refusals really counted. Those waiters have
 * to be REALLY taken after the holder gave the slot back — a waiter that was never
 * taken proves nothing about the contention, and a waiter the round cannot even find in
 * its own facts was never reconciled at all.
 *
 * The final judge checks the same rule over the same facts. This is the ROUND's own
 * reconciliation, read from the ledger's own events: the gate's waiter and the round's
 * waiter have to be the same waiter.
 */
export function reconcileEligibleWaiters(input: {
  /** The waiter jobs the release gate named. */
  readonly eligible_waiter_job_ids: readonly string[];
  /** The round's own facts about every waiter it saw. */
  readonly waiters: readonly ClaimWaiterFacts[];
}): WaiterReconciliation {
  const reasons: string[] = [];
  for (const jobId of input.eligible_waiter_job_ids) {
    const waiter = input.waiters.find((candidate) => candidate.job_id === jobId);
    if (waiter === undefined) {
      reasons.push(`the eligible waiter ${jobId} was not reconciled with the round's own facts`);
      continue;
    }
    if (waiter.running_events_after_release < 1) {
      reasons.push(`the eligible waiter ${jobId} was not taken after the holder was released`);
    }
  }
  return { ok: reasons.length === 0, reasons };
}

/** What one producer's own durable inputs point at. */
export interface ProducerObservation {
  readonly producer: ProducerName;
  /** The jobs this producer owns, named by the producer's own persistent inputs. */
  readonly job_ids: readonly string[];
  /** The state the job has to end in. */
  readonly expected_terminal_state: string;
}

/** What one producer's jobs proved. */
export interface ProducerVerdict {
  readonly producer: ProducerName;
  readonly ok: boolean;
  readonly reasons: string[];
}

/**
 * The four producers, judged by their own durable inputs.
 *
 * A producer's job has to be a job of this round (not one of the rows that were already
 * there), it has to have been taken exactly once, and it has to end in the state the
 * round expects. Two producers may not claim the same job.
 */
export function judgeProducers(
  observations: readonly ProducerObservation[],
  newJobs: readonly LedgerJobRow[],
  events: readonly JobEventRow[],
): ProducerVerdict[] {
  const byId = new Map(newJobs.map((job) => [job.job_id, job]));
  const counts = runningEventCounts(events);
  const claimed = new Map<string, ProducerName>();
  const seen = new Set<ProducerName>();
  const verdicts = observations.map((observation) => {
    if (seen.has(observation.producer)) {
      return { producer: observation.producer, ok: false, reasons: ["the producer was observed twice"] };
    }
    seen.add(observation.producer);
    const reasons: string[] = [];
    if (observation.job_ids.length === 0) reasons.push("the producer owns no job of this round");
    for (const jobId of observation.job_ids) {
      const job = byId.get(jobId);
      if (job === undefined) {
        reasons.push(`${jobId}: not a job of this round`);
        continue;
      }
      const owner = claimed.get(jobId);
      if (owner !== undefined) {
        reasons.push(`${jobId}: also claimed by ${owner}`);
        continue;
      }
      claimed.set(jobId, observation.producer);
      const takes = counts.get(jobId) ?? 0;
      if (takes !== 1) reasons.push(`${jobId}: taken ${takes} time(s), expected exactly once`);
      if (job.state !== observation.expected_terminal_state) {
        reasons.push(`${jobId}: ended ${job.state}, expected ${observation.expected_terminal_state}`);
      }
    }
    return { producer: observation.producer, ok: reasons.length === 0, reasons };
  });
  // A producer that was not observed at all is not a passing producer. The round has
  // four of them, and a missing one is a missing check, not a green one.
  for (const producer of PRODUCERS) {
    if (!seen.has(producer)) {
      verdicts.push({ producer, ok: false, reasons: ["the producer was not observed at all"] });
    }
  }
  return verdicts;
}

/** The one budget row of the database. */
export interface BudgetVerdict {
  readonly ok: boolean;
  readonly reasons: string[];
}

/**
 * The budget: exactly one row, and it says one.
 *
 * "At most one row" is not enough. A budget of two would let two producers run at once
 * and still satisfy every other verdict, so the capacity itself is part of the verdict.
 */
export function judgeBudget(rows: readonly BudgetRow[]): BudgetVerdict {
  const reasons: string[] = [];
  if (rows.length !== 1) reasons.push(`the database holds ${rows.length} budget rows, expected exactly one`);
  if (rows.length === 1 && rows[0]!.capacity !== 1) reasons.push(`the budget is ${rows[0]!.capacity}, expected 1`);
  return { ok: reasons.length === 0, reasons };
}

/** The real peak: the largest number of media jobs that were running at the same time. */
export interface PeakVerdict {
  readonly ok: boolean;
  /** The largest occupancy that was SAMPLED. */
  readonly peak: number;
  /** How many samples the sampler took. */
  readonly samples: number;
  /** How far apart the samples were, in milliseconds. */
  readonly interval_ms: number;
  /** The sentence that says what this number is and is not. */
  readonly statement: string;
  readonly reasons: string[];
}

/**
 * The peak.
 *
 * The verdict states its own limit: the number is the largest occupancy the SAMPLER saw,
 * taken every `interval_ms`, and a peak that lasted less than one sampling interval
 * would not be in it. The round therefore claims a sampled peak and nothing more — the
 * statement travels with the number, so a receipt cannot read as a proof of a maximum.
 */
export function judgePeak(samples: readonly OccupancySample[], options: { readonly limit?: number; readonly interval_ms?: number } = {}): PeakVerdict {
  const limit = options.limit ?? 1;
  const interval = options.interval_ms ?? 0;
  const peak = peakOccupancy(samples);
  const reasons: string[] = [];
  if (samples.length === 0) reasons.push("the occupancy was never observed");
  if (peak > limit) reasons.push(`the peak occupancy was ${peak}, expected at most ${limit}`);
  const statement = `the sampled peak was ${peak} over ${samples.length} sample(s) every ${interval} ms; `
    + "a peak shorter than one sampling interval would not appear in it";
  return { ok: reasons.length === 0, peak, samples: samples.length, interval_ms: interval, statement, reasons };
}

/** What one producer's own output looks like in the ledger. */
export interface OutputObservation {
  readonly producer: ProducerName;
  /** Whether the producer's durable output is there. */
  readonly output_present: boolean;
  /** What the output is, in words. */
  readonly detail: string;
}

/** What the outputs of the round have to show. */
export interface OutputVerdict {
  readonly ok: boolean;
  readonly reasons: string[];
}

/**
 * The outputs.
 *
 * A job that ends in the right state has still not delivered anything: the producer's own
 * durable output has to be there as well — the created project, the prepared source, the
 * preview receipt, the materialization. A producer whose output is missing has not
 * finished, whatever its job says.
 */
export function judgeOutputs(observations: readonly OutputObservation[]): OutputVerdict {
  const reasons: string[] = [];
  const seen = new Set<ProducerName>();
  for (const observation of observations) {
    if (seen.has(observation.producer)) {
      reasons.push(`${observation.producer}: the output was observed twice`);
      continue;
    }
    seen.add(observation.producer);
    if (!observation.output_present) {
      reasons.push(`${observation.producer}: no output (${observation.detail})`);
    }
  }
  for (const producer of PRODUCERS) {
    if (!seen.has(producer)) reasons.push(`${producer}: the output was not observed at all`);
  }
  return { ok: reasons.length === 0, reasons };
}

/**
 * The composition of the acceptance round: the task's own inputs, the run's own
 * inputs, the SOURCE_ONLY the task produced and the preview that was spawned
 * from it.
 *
 * Round 8 proved that this composition can be WRONG and that every other
 * verdict can still be green: project A held only the `brief` carrier, so the
 * real created-task route never produced a task job, the Host's own preview
 * worker never produced a preview job, and the two producers that own those
 * jobs were reported as "the producer owns no job of this round" — while the
 * budget, the peak, the materialization and the cleanup were all fine.
 *
 * These are the facts that composition has to hold:
 *
 *  - the local material the round needs is really registered, a VIDEO and an
 *    AUDIO: a task whose shots name an unregistered asset is refused by the
 *    Host, so a round with no registered asset never gets as far as a task;
 *  - the task names EXACTLY the Script and the Storyboard — two refs, one of
 *    each kind — because the real gate says "Assembly requires exactly the
 *    authorized Script and Storyboard";
 *  - the run names the same two kinds: a task whose inputs exceed the run's
 *    approved inputs is refused;
 *  - the task settled into its SOURCE_ONLY and produced a prepared source;
 *  - the preview was spawned from THAT prepared source — it is bound to the
 *    task's own prepared source, and its parent carries the SOURCE_ONLY;
 *  - the preview really rendered: it has a receipt, and that receipt carries
 *    EXACTLY the five slots — the preview, the narration, the subtitles, the
 *    shot summary and the rights quality.
 */
export interface CompositionFacts {
  /** The kinds of the local material the round registered. */
  readonly registered_asset_kinds: readonly string[];
  /** The kinds of the artifacts the TASK named as its inputs. */
  readonly task_input_kinds: readonly string[];
  /** How many input refs the task carried. */
  readonly task_input_count: number;
  /** The kinds of the artifacts the RUN approved as its inputs. */
  readonly run_input_kinds: readonly string[];
  /** The state of the task's own job. */
  readonly task_state: string | null;
  /** The reason the task's own job carries when it settled. */
  readonly task_terminal_reason: string | null;
  /** Whether the task produced a prepared source. */
  readonly prepared_source_present: boolean;
  /** The frame count of the prepared source. */
  readonly prepared_source_frame_count: number | null;
  /** Whether the preview job is bound to the TASK's prepared source. */
  readonly preview_bound_to_task: boolean;
  /** The terminal reason of the job the preview was spawned from. */
  readonly preview_parent_terminal_reason: string | null;
  /** Whether the preview produced a receipt. */
  readonly preview_receipt_present: boolean;
  /** The kinds of the parts the preview receipt carries. */
  readonly preview_receipt_part_kinds: readonly string[];
}

/** What the composition of the round has to show. */
export interface CompositionVerdict {
  readonly ok: boolean;
  readonly reasons: string[];
}

export function judgeComposition(facts: CompositionFacts): CompositionVerdict {
  const reasons: string[] = [];
  const kinds = new Set(facts.registered_asset_kinds);
  if (!kinds.has("video")) reasons.push("the round registered no local VIDEO");
  if (!kinds.has("audio")) reasons.push("the round registered no local AUDIO (the narration)");
  const taskKinds = new Set(facts.task_input_kinds);
  if (!taskKinds.has("script")) reasons.push("the task named no Script");
  if (!taskKinds.has("storyboard")) reasons.push("the task named no Storyboard");
  if (facts.task_input_count !== 2) {
    reasons.push(`the task named ${facts.task_input_count} input refs, expected exactly 2`);
  }
  const runKinds = new Set(facts.run_input_kinds);
  if (!runKinds.has("script")) reasons.push("the run approved no Script");
  if (!runKinds.has("storyboard")) reasons.push("the run approved no Storyboard");
  if (facts.task_state !== "succeeded") {
    reasons.push(`the task job ended ${facts.task_state ?? "unknown"}, expected succeeded`);
  }
  if (facts.task_terminal_reason !== "SOURCE_ONLY") {
    reasons.push(`the task job carries ${facts.task_terminal_reason ?? "no reason"}, expected SOURCE_ONLY`);
  }
  if (!facts.prepared_source_present) reasons.push("the task produced no prepared source");
  if (facts.prepared_source_frame_count === null || facts.prepared_source_frame_count < 1) {
    reasons.push(`the prepared source carries ${facts.prepared_source_frame_count ?? "no"} frames`);
  }
  if (!facts.preview_bound_to_task) {
    reasons.push("the preview job is not bound to the task's own prepared source");
  }
  if (facts.preview_parent_terminal_reason !== "SOURCE_ONLY") {
    reasons.push(`the preview's parent carries ${facts.preview_parent_terminal_reason ?? "no reason"},`
      + " expected SOURCE_ONLY");
  }
  if (!facts.preview_receipt_present) reasons.push("the preview produced no receipt");
  // The receipt of a prepared preview carries EXACTLY the five slots — not three of them
  // and not a sixth. A receipt that carries fewer is a receipt that left a product out;
  // a receipt that carries more is a receipt that carries something the Host does not
  // produce.
  const parts = new Set(facts.preview_receipt_part_kinds);
  for (const slot of REQUIRED_PREVIEW_SLOTS) {
    if (!parts.has(slot)) reasons.push(`the preview receipt carries no ${slot} part`);
  }
  for (const slot of parts) {
    if (!REQUIRED_PREVIEW_SLOTS.includes(slot)) {
      reasons.push(`the preview receipt carries ${slot}, which is not one of the five required slots`);
    }
  }
  if (parts.size !== REQUIRED_PREVIEW_SLOTS.length) {
    reasons.push(`the preview receipt carries ${parts.size} slot(s), expected exactly`
      + ` ${REQUIRED_PREVIEW_SLOTS.length}`);
  }
  return { ok: reasons.length === 0, reasons };
}

/**
 * The preview's own receipt.
 *
 * The round does not count the receipt: it verifies it. The row's identity, the digest
 * in the row against the digest in the JSON against the digest recomputed from the
 * canonical content, the prepared source and the job the receipt is about, exactly the
 * five slots and each part's own digest and provenance. A receipt that could not be read
 * is not a receipt that was fine — it is a check that did not run, and it fails.
 */
export function judgePreviewReceipts(
  checks: readonly { readonly job_id: string; readonly verdict: OutputVerdict }[],
): OutputVerdict {
  const reasons: string[] = [];
  if (checks.length === 0) reasons.push("the preview produced no receipt to verify");
  for (const check of checks) {
    for (const reason of check.verdict.reasons) {
      reasons.push(`preview ${check.job_id}: ${reason}`);
    }
  }
  return { ok: reasons.length === 0, reasons };
}

/** The secret that must never reach a log. */
export const REDACTION = "[redacted]";

/** What the materialize leg has to show about ITS OWN job. */
export interface MaterializationOutcomeFacts {
  readonly job_id: string;
  readonly materialization_id: string;
  /** The state of the job row of the round. */
  readonly job_state: string;
  /** The state of the materialization. */
  readonly materialization_state: string;
  /** Whether the proxy was written. */
  readonly proxy_present: boolean;
  /** How many lineage entries the materialization carries. */
  readonly lineage_count: number;
  /** The blocking reasons of the materialization. */
  readonly blocking_reasons: readonly string[];
  /** The lease the job still holds after it settled; null when it gave it back. */
  readonly lease_owner: string | null;
  /** The occupancy of the one media slot after the job settled. */
  readonly occupancy_after: number;
}

/**
 * The materialize leg's own outcome.
 *
 * A materialization job that ended `succeeded` has not delivered a film. The row has
 * to carry the three artefacts `ready_for_adoption` promises — the plan, the proxy and
 * the lineage — and the job has to have given the one media slot back: a job that
 * settled while still holding a lease would leave the shared budget spent by a job that
 * is over, and the next producer would wait for a machine that is not being used.
 */
export function judgeMaterializationOutcome(facts: MaterializationOutcomeFacts): OutputVerdict {
  const reasons: string[] = [];
  if (facts.job_state !== "succeeded") {
    reasons.push(`the materialize job ended ${facts.job_state}, expected succeeded`);
  }
  if (facts.materialization_state !== "ready_for_adoption") {
    reasons.push(`the materialization is ${facts.materialization_state}, expected ready_for_adoption`);
  }
  if (!facts.proxy_present) reasons.push("the materialization carries no proxy");
  if (facts.lineage_count < 1) reasons.push(`the materialization carries ${facts.lineage_count} lineage entries`);
  if (facts.blocking_reasons.length > 0) {
    reasons.push(`the materialization is blocked by ${facts.blocking_reasons.join(", ")}`);
  }
  if (facts.lease_owner !== null) {
    reasons.push(`the materialize job still holds a lease (${facts.lease_owner})`);
  }
  if (facts.occupancy_after !== 0) {
    reasons.push(`the media slot is still occupied by ${facts.occupancy_after} job(s) after the materialization`);
  }
  return { ok: reasons.length === 0, reasons };
}

/**
 * The project's own ledger facts, as they were OBSERVED.
 *
 * The shape of an observation and the reader that produces it live in
 * `./nl011-v2-project-ledger.js`; the POLICY about them is here, and it is a pure
 * function: what makes an observation unusable is decided without a database.
 */
export type { ProjectLedgerFacts };

/** A count is a non-negative whole number. Anything else is not a count. */
function isCount(value: unknown): boolean {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/**
 * Why this observation cannot be trusted, or `null` when it can.
 *
 * The reasons are told apart on purpose: a row that is missing, a row that could not be
 * read and a count that is not a count are three different failures of the round, and a
 * reader that has to be repaired cannot tell them apart.
 */
export function projectLedgerObservationProblem(facts: ProjectLedgerFacts): string | null {
  if (facts.state_error !== null) {
    return `the project_state row could not be read (${facts.state_error})`;
  }
  if (!facts.state_present) {
    return "the project_state row is missing";
  }
  // The legal domain of the row's own columns. SQLite's type affinity does NOT enforce
  // the schema: a column declared INTEGER keeps a value it cannot convert, and a
  // negative number is a perfectly good INTEGER. The schema is what a WRITER promises;
  // the value that comes back is checked here, before it is allowed to prove anything.
  //
  // `revision` and `control_revision` are counters, and a counter starts at zero:
  // `ensureProject` writes a `revision` of 0 for a fresh project and `control_revision`
  // defaults to 0. `source_digest` is either the column's own default — the empty
  // string, which means the Host has not established a committed baseline yet — or a
  // sha256 in lowercase hex, which is what every writer of a real digest writes.
  if (typeof facts.revision !== "number" || !Number.isSafeInteger(facts.revision) || facts.revision < 0) {
    return "the project_state row has no usable revision";
  }
  if (facts.control_revision === null) {
    return "the control revision of the project could not be read";
  }
  if (typeof facts.control_revision !== "number"
    || !Number.isSafeInteger(facts.control_revision)
    || facts.control_revision < 0) {
    return "the control revision of the project is not a valid revision";
  }
  if (facts.source_digest === null) {
    return "the source digest of the project could not be read";
  }
  if (typeof facts.source_digest !== "string"
    || !(facts.source_digest === "" || /^[0-9a-f]{64}$/.test(facts.source_digest))) {
    return "the source digest of the project is not a digest";
  }
  const counts: readonly (readonly [string, RowCount])[] = [
    ["transactions", facts.transactions],
    ["snapshots", facts.snapshots],
    ["materializations", facts.materializations],
    ["jobs", facts.jobs],
  ];
  for (const [name, value] of counts) {
    if (value === null) {
      return `the count of ${name} could not be read`;
    }
    if (!isCount(value)) {
      return `the count of ${name} is not a valid count`;
    }
  }
  return null;
}

/**
 * Whether the project did not move — or `null` when the ledger could not be observed.
 *
 * `null` is not `false` and not `true`: it is the answer "the ledger could not be read
 * well enough to say", and the round has to treat it as a refusal, not as a pass.
 */
export function sameProjectLedger(before: ProjectLedgerFacts, after: ProjectLedgerFacts): boolean | null {
  const beforeProblem = projectLedgerObservationProblem(before);
  const afterProblem = projectLedgerObservationProblem(after);
  if (beforeProblem !== null || afterProblem !== null) {
    return null;
  }
  return before.revision === after.revision
    && before.source_digest === after.source_digest
    && before.control_revision === after.control_revision
    && before.transactions === after.transactions
    && before.snapshots === after.snapshots;
}

/**
 * The malformed-binding control.
 *
 * The bindings of a materialization correspond to the proposal's segments one to one, and
 * production refuses a request that does not: the binder says "The proposal has 2
 * segment(s) and 1 binding(s); they must correspond one to one". The number in that
 * sentence is the number of segments of the proposal the control malformed, so the
 * control has to know that number and the sentence has to carry exactly it. The request
 * itself is accepted and enqueued as designed — the ASYNC worker is the one that refuses
 * it — so the control's oracle is the worker's own settlement:
 *
 *  - the job settled `failed`, and it holds no lease any more;
 *  - the materialization went `stale` and carries the binding reason;
 *  - there is no proxy, no plan and no lineage: the film was not made;
 *  - the project did not move: no revision, no source, no transaction, no snapshot.
 *
 * A control that did not run is not a green control: `skipped` and `not_enqueued` are
 * reported as the outcomes they are, and neither of them is a pass.
 */
export interface MalformedBindingFacts {
  /** `exercised` — the request was enqueued and the worker refused it. */
  readonly status: "exercised" | "not_enqueued" | "skipped";
  readonly reason: string;
  /** How many segments the malformed proposal had.
   *
   * The binder's refusal quotes the count of the proposal it refused ("The proposal has 2
   * segment(s) and 1 binding(s)"), so the count is part of the evidence: it says WHICH
   * proposal was malformed, and a pattern that any count satisfies would accept the
   * refusal of a different proposal as this control's evidence. */
  readonly proposal_segment_count: number | null;
  readonly job_state: string | null;
  /** The reason the job itself carries: the binder's own sentence, verbatim. */
  readonly job_terminal_reason: string | null;
  readonly job_lease_owner: string | null;
  readonly materialization_state: string | null;
  readonly blocking_reasons: readonly string[];
  readonly proxy_present: boolean | null;
  readonly plan_present: boolean | null;
  readonly lineage_count: number | null;
  /** Whether the project's ledger was observed not to have moved.
   *
   * `null` means the ledger could NOT be observed — the state row was missing, it could
   * not be read, or a row count was unreadable or was not a count. An unobserved ledger
   * is not an unchanged project, and the judge below says so instead of reading it as
   * "the project moved" or as a pass. */
  readonly project_unchanged: boolean | null;
  /** Why the ledger could not be observed, when it could not. */
  readonly project_observation_problem?: string | null;
}

export function judgeMalformedBinding(facts: MalformedBindingFacts): OutputVerdict {
  const reasons: string[] = [];
  if (facts.status !== "exercised") {
    reasons.push(`the malformed-binding control was ${facts.status}: ${facts.reason}`);
    return { ok: false, reasons };
  }
  if (facts.job_state !== "failed") {
    reasons.push(`the malformed job ended ${facts.job_state ?? "unknown"}, expected failed`);
  }
  if (facts.materialization_state !== "stale") {
    reasons.push(`the malformed materialization is ${facts.materialization_state ?? "unknown"}, expected stale`);
  }
  // The reason has to be THE BINDING reason, not any reason at all: a row that went
  // stale for another cause — a source that drifted, an asset that vanished — carries a
  // reason too, and that is a different failure of the round.
  if (!facts.blocking_reasons.some((reason) => reason === "UNSUPPORTED_EDIT"
    || reason.startsWith("UNSUPPORTED_EDIT:"))) {
    reasons.push(`the malformed materialization is blocked by ${facts.blocking_reasons.join(", ")},`
      + " expected UNSUPPORTED_EDIT");
  }
  // And the sentence the binder itself wrote: the proposal has more segments than the
  // request bound. That is the one-to-one refusal, word for word — AND with the count of
  // the proposal the control actually malformed, because the binder's sentence carries
  // that count. A pattern any number satisfies would accept the refusal of a different
  // proposal as this control's evidence, so the sentence is compared, not matched.
  const expectedCount = facts.proposal_segment_count;
  const countKnown = typeof expectedCount === "number"
    && Number.isSafeInteger(expectedCount) && expectedCount >= 2;
  if (!countKnown) {
    reasons.push(`the malformed-binding control did not record a proposal of at least two segments`
      + ` (${expectedCount ?? "none"})`);
  } else {
    const expectedReason = `The proposal has ${expectedCount} segment(s) and 1 binding(s);`
      + ` they must correspond one to one`;
    if (facts.job_terminal_reason !== expectedReason) {
      reasons.push(`the malformed job does not carry the one-to-one binding reason`
        + ` (${facts.job_terminal_reason ?? "none"}); expected ${expectedReason}`);
    }
  }
  if (facts.job_lease_owner !== null) {
    reasons.push(`the malformed job still holds a lease (${facts.job_lease_owner})`);
  }
  if (facts.proxy_present !== false) {
    reasons.push("the malformed materialization carries a proxy");
  }
  if (facts.plan_present !== false) {
    reasons.push("the malformed materialization carries a plan");
  }
  if (facts.lineage_count !== 0) {
    reasons.push(`the malformed materialization carries ${facts.lineage_count ?? 0} lineage entries`);
  }
  if (facts.project_unchanged === null) {
    reasons.push(`the project's ledger could not be observed`
      + ` (${facts.project_observation_problem ?? "no reason recorded"}),`
      + " so the claim that the project did not move is not established");
  } else if (facts.project_unchanged !== true) {
    reasons.push("the project moved while the malformed request was refused");
  }
  return { ok: reasons.length === 0, reasons };
}

/**
 * The cleanup of the round.
 *
 * A Host that did not close in time is still running. The round says so, and a round
 * that says so is not a green round: the resource ledger may not call it stopped, and
 * the exit code may not be zero.
 */
export function judgeCleanup(closedInTime: boolean, detail: string): OutputVerdict {
  return closedInTime
    ? { ok: true, reasons: [] }
    : { ok: false, reasons: [`the Host did not close in time (${detail})`] };
}

/** The secret, wherever it appears in a string that is about to be written down. */
export function redactSecret(text: string, secret: string): string {
  if (secret === "") return text;
  return text.split(secret).join(REDACTION);
}

/** Every verdict of the round, and why it failed. */
export interface RoundVerdict {
  readonly verdicts: Record<string, boolean>;
  readonly failures: string[];
}

/**
 * The verdict of the round.
 *
 * Every check is named, and a check that could not be run counts as failed: a missing
 * observation is not a green observation.
 */
export function evaluateRound(input: {
  readonly budget: BudgetVerdict;
  readonly peak: PeakVerdict;
  readonly contention: ContentionVerdict;
  readonly claimRefusals: ClaimRefusalVerdict;
  readonly producers: readonly ProducerVerdict[];
  readonly outputs: OutputVerdict;
  readonly composition: CompositionVerdict;
  readonly previewReceipt: OutputVerdict;
  readonly materialization: OutputVerdict;
  readonly malformedBinding: OutputVerdict;
  readonly cleanup: OutputVerdict;
  readonly classicWritesRefused: boolean;
  readonly secretFreeEvidence: boolean;
  readonly productV2BoundaryStated: boolean;
}): RoundVerdict {
  // A producer that was not judged at all is a missing check, not a passing one: an
  // empty list of verdicts must not turn the producer verdict green.
  const judgedProducers = new Set(input.producers.map((entry) => entry.producer));
  const everyProducerJudged = PRODUCERS.every((producer) => judgedProducers.has(producer))
    && input.producers.every((entry) => entry.ok);
  const verdicts: Record<string, boolean> = {
    one_budget_row_of_capacity_one: input.budget.ok,
    real_peak_at_most_one: input.peak.ok,
    cross_producer_contention_observed: input.contention.ok,
    waiting_producers_cost_no_attempt_and_no_lease: input.contention.ok,
    real_producer_claims_refused_behind_the_live_holder: input.claimRefusals.ok,
    every_producer_job_is_new_and_claimed_once: everyProducerJudged,
    every_producer_produced_its_output: input.outputs.ok,
    the_task_and_preview_inputs_are_complete: input.composition.ok,
    the_preview_receipt_is_verified: input.previewReceipt.ok,
    the_materialization_is_ready_with_its_proxy_and_lineage: input.materialization.ok,
    the_malformed_binding_was_refused: input.malformedBinding.ok,
    the_host_closed_in_time: input.cleanup.ok,
    classic_write_paths_still_refuse: input.classicWritesRefused,
    no_trusted_secret_in_evidence: input.secretFreeEvidence,
    product_v2_403_boundary_stated: input.productV2BoundaryStated,
  };
  const failures: string[] = [];
  for (const [name, ok] of Object.entries(verdicts)) if (!ok) failures.push(name);
  for (const producer of PRODUCERS) {
    if (!judgedProducers.has(producer)) failures.push(`${producer}: the producer was not judged at all`);
  }
  for (const producer of input.producers) {
    for (const reason of producer.reasons) failures.push(`${producer.producer}: ${reason}`);
  }
  for (const reason of input.budget.reasons) failures.push(`budget: ${reason}`);
  for (const reason of input.peak.reasons) failures.push(`peak: ${reason}`);
  for (const reason of input.contention.reasons) failures.push(`contention: ${reason}`);
  for (const reason of input.claimRefusals.reasons) failures.push(`claim-refusals: ${reason}`);
  for (const reason of input.outputs.reasons) failures.push(`outputs: ${reason}`);
  for (const reason of input.composition.reasons) failures.push(`composition: ${reason}`);
  for (const reason of input.previewReceipt.reasons) failures.push(`preview-receipt: ${reason}`);
  for (const reason of input.materialization.reasons) failures.push(`materialize: ${reason}`);
  for (const reason of input.malformedBinding.reasons) failures.push(`malformed-binding: ${reason}`);
  for (const reason of input.cleanup.reasons) failures.push(`cleanup: ${reason}`);
  return { verdicts, failures };
}

/* ===========================================================================
 * The renderer identity of the round.
 *
 * The round produces artifacts with TWO different renderers, and they are two
 * different things:
 *
 *   - the PROXY: the comparison proxy the materialize leg renders with ffmpeg,
 *     and the identity that was persisted with it;
 *   - the NATIVE PREVIEW: the film the Host's own preview worker renders, with
 *     the Chromium and the ffmpeg that really produced it.
 *
 * They are not interchangeable. A proxy's identity says nothing about the
 * renderer that made the film, and the film's identity says nothing about the
 * proxy, so neither leg may be satisfied by the other's record: the two legs
 * are read from two different sources and the criteria refuse a leg whose
 * identity came from the other leg's source.
 *
 * The polarity is OPEN_BLOCKS_PASS. A leg that cannot name the renderer that
 * produced its artifact is not a leg that may pass, and the round's overall
 * success is blocked by it. There is no exception path here and none may be
 * added: a ruling that wants a different verdict needs a new ticket and a new
 * version of this module, exactly like the static evaluator of the R5
 * candidate, which is not a consumer either.
 *
 * Two statuses, and the difference between them matters:
 *
 *   REFUSED — something was observed and it is unusable: it names an unknown
 *             version, it names no exact binary where one was recorded, it is
 *             not bound to this round's artifact, it was read from the other
 *             leg's source, or the read itself failed.
 *   OPEN    — the evidence that would settle the leg DOES NOT EXIST YET. A
 *             version banner is not an identity: without the exact binary
 *             path and digest there is nothing to bind the artifact to, and
 *             the records that carry an identity today cannot carry one. A
 *             prepared preview's receipt has no renderer identity field at
 *             all, and a materialization's tool record has no binary path
 *             and no binary digest. Both are missing contracts, and they are
 *             named as such rather than dressed up as a defect.
 *
 * BOTH statuses block the round. OPEN is not a softer refusal: it says that the
 * evidence is absent, and a round whose renderer is unnamed is not a green
 * round either way.
 *
 * Nothing here fills a missing field from a version banner, a cache, a plan
 * file, or a boolean the caller supplied. A field without a real source
 * arrives here as null and stays OPEN.
 * ========================================================================= */

/** The two legs of the round's renderer identity. */
export type RendererIdentityLeg = "proxy" | "native";

export const RENDERER_IDENTITY_LEGS: readonly RendererIdentityLeg[] = ["proxy", "native"];

/**
 * Where a leg's identity may be read from.
 *
 * The two values are the ONLY sources each leg accepts. The proxy's identity
 * lives in the materialization row that also carries the proxy; the native
 * preview's identity has to live in the preview's own receipt. A leg that was
 * read from the other leg's source is refused, because that is exactly the
 * cross-corroboration this rule forbids.
 */
export const RENDERER_IDENTITY_SOURCE = {
  proxy: "materialization_row",
  native: "preview_receipt",
} as const;

/**
 * The tools the native preview has to name, by CANONICAL name.
 *
 * The native preview is rendered by a Chromium and by an ffmpeg, and the identity has to
 * name BOTH of them — as two separate entries, each with its own absolute path and its
 * own digest. A list that holds some other tool, or that holds one tool twice, is not an
 * identity of the renderer that produced the film.
 */
export const RENDERER_IDENTITY_REQUIRED_TOOLS: readonly string[] = ["chromium", "ffmpeg"];

/**
 * The names that mean a canonical tool — and nothing else.
 *
 * The match is EXACT. A tool's name has to BE one of the listed names, after trimming
 * and lowercasing, and nothing else. A name that merely CONTAINS a canonical name is not
 * that tool: a combined name such as "chromium+ffmpeg" names neither of them, and it is
 * refused rather than counted for both.
 *
 * The one compatibility is narrow and stated here: the Chromium the renderer actually
 * launches is the headless shell, so "chromium-headless-shell" is accepted as
 * "chromium". No other name is accepted, and a name outside this table names no known
 * tool at all.
 */
export const RENDERER_IDENTITY_TOOL_ALIASES: Readonly<Record<string, readonly string[]>> = {
  chromium: ["chromium", "chromium-headless-shell"],
  ffmpeg: ["ffmpeg"],
};

/** The canonical name a tool's name stands for, or null when it names no known tool. */
export function canonicalRendererTool(name: unknown): string | null {
  if (typeof name !== "string") return null;
  const normalized = name.trim().toLowerCase();
  for (const [canonical, aliases] of Object.entries(RENDERER_IDENTITY_TOOL_ALIASES)) {
    if (aliases.includes(normalized)) return canonical;
  }
  return null;
}

/**
 * Whether a name mentions MORE THAN ONE canonical tool without being any of them.
 *
 * This is the combined name — "chromium+ffmpeg", "ffmpeg-chromium" — that a substring
 * rule would happily count for both requirements at once. It is refused.
 */
function combinedRendererTool(name: unknown): boolean {
  if (typeof name !== "string") return false;
  const normalized = name.trim().toLowerCase();
  if (canonicalRendererTool(normalized) !== null) return false;
  return RENDERER_IDENTITY_REQUIRED_TOOLS.filter((canonical) => normalized.includes(canonical)).length > 1;
}

/** How one leg's identity ended up. */
export type RendererIdentityStatus = "BOUND" | "OPEN" | "REFUSED";

/** The state of one leg. */
export interface RendererIdentityLegVerdict {
  readonly leg: RendererIdentityLeg;
  readonly status: RendererIdentityStatus;
  readonly reasons: readonly string[];
}

/** The state of both legs, and of the round. */
export interface RendererIdentityVerdict {
  readonly ok: boolean;
  readonly status: RendererIdentityStatus;
  readonly reasons: readonly string[];
  readonly legs: readonly RendererIdentityLegVerdict[];
}

/** What the round observed about the proxy renderer. */
export interface ProxyRendererIdentityFacts {
  /** The materialization the round asked for. */
  readonly materialization_id: string | null;
  /** Where the identity was read from. */
  readonly identity_source: string | null;
  /** The renderer profile the row persisted with its proxy. */
  readonly recorded_profile_id: string | null;
  /** The renderer version the row persisted with its proxy. */
  readonly recorded_version: string | null;
  /** The absolute path of the binary that really rendered the proxy. */
  readonly recorded_binary_path: string | null;
  /** The digest of that binary. */
  readonly recorded_binary_sha256: string | null;
  /** The digest of the proxy that was in the SAME row as the identity. */
  readonly recorded_artifact_sha256: string | null;
  /** The digest of the proxy the round read through the Host's own read. */
  readonly round_artifact_sha256: string | null;
  /** The reason the identity could not be read. */
  readonly read_error: string | null;
}

/** What the round observed about the native renderer. */
export interface NativeRendererIdentityFacts {
  /** The preview job of the round — the job the preview worker enqueued for itself. */
  readonly preview_job_id: string | null;
  /** The task job of the round — the job that PREPARED the source. */
  readonly task_job_id: string | null;
  /**
   * The prepared source of the round, as the round's OWN task prepared it: the one row
   * of `created_prepared_source` whose `job_id` is the round's task job.
   */
  readonly round_source_id: string | null;
  /** How many source rows that task prepared. Zero and more than one are both refused. */
  readonly round_source_row_count: number;
  /** The prepared source the SELECTED preview's own input row names. */
  readonly preview_input_source_id: string | null;
  /** The run of the round. */
  readonly round_run_id: string | null;
  /** The project of the round. */
  readonly round_project_id: string | null;
  /** Where the identity was read from. */
  readonly identity_source: string | null;
  /** The exact tools that really produced the preview. */
  readonly recorded_tools: readonly {
    readonly tool: string;
    readonly binary_path: string | null;
    readonly binary_sha256: string | null;
  }[];
  /** The digest of the preview artifact that was recorded with the identity. */
  readonly recorded_artifact_sha256: string | null;
  /** The digest of the preview artifact the round's own receipt carries. */
  readonly round_artifact_sha256: string | null;
  /**
   * The job the receipt names for itself — its OWN claim, not a join's.
   *
   * This is the job that PREPARED THE SOURCE, which is the round's TASK job. It is not
   * the preview job: the preview worker enqueues a job of its own, and the receipt
   * contract has no field for that one at all.
   */
  readonly receipt_job_id: string | null;
  /** The prepared source the receipt names for itself. */
  readonly receipt_source_id: string | null;
  /** The run the receipt names for itself. */
  readonly receipt_run_id: string | null;
  /** The project the receipt names for itself. */
  readonly receipt_project_id: string | null;
  /** The reason the identity could not be read. */
  readonly read_error: string | null;
}

/** A SHA-256, in the one shape this module accepts. */
const RENDERER_HASH = /^[a-f0-9]{64}$/;

/** A path that names a file rather than a command on a PATH. */
const isAbsolutePath = (value: string): boolean =>
  value.startsWith("/") || value.startsWith("\\\\") || /^[A-Za-z]:[\\/]/.test(value);

/**
 * A value that is really a non-empty string.
 *
 * The facts arrive from records, so a field can be absent, null, or — when a record was
 * parsed by hand — something that is not a string at all. A rule that throws on such a
 * value would turn a malformed observation into a crash instead of a refusal, and a crash
 * is not a verdict: the round would abort with an error instead of naming the leg that
 * could not be judged. So every field is checked for its shape first, and a field of the
 * wrong shape is a MISSING field.
 */
const isText = (value: unknown): value is string => typeof value === "string" && value !== "";

/**
 * The proxy leg.
 *
 * The proxy's identity is the one the R4 repair persisted ATOMICALLY with the
 * proxy itself, and that repair was independently reviewed. What is checked
 * here is the rest of the chain that the R4 scope never covered.
 *
 * A version banner is NOT an identity. The record that the R4 repair persists carries
 * a profile and a banner — "ffmpeg version 6.0" — and nothing that says WHICH binary
 * produced the proxy: no absolute path, no digest. Two different binaries can report the
 * same banner, so a banner plus the proxy's digest cannot bind the artifact to a
 * renderer. The leg therefore stays OPEN until the record carries the exact binary,
 * and a banner on its own is never enough for BOUND.
 *
 * What IS observed and therefore REFUSED: a version of "unknown" (the proxy renderer
 * falls back to that literal when the banner does not match, and a renderer that could
 * not name itself has not been identified), an identity read from the wrong source, a
 * read that failed, and an identity that belongs to another proxy.
 */
export function judgeProxyRendererIdentity(facts: ProxyRendererIdentityFacts): RendererIdentityLegVerdict {
  const blocking: string[] = [];
  const missing: string[] = [];
  if (!isText(facts.materialization_id)) {
    blocking.push("the round's materialization was not identified");
  }
  if (facts.read_error !== null) {
    blocking.push(`the proxy renderer's identity could not be read: ${facts.read_error}`);
  }
  if (facts.identity_source !== RENDERER_IDENTITY_SOURCE.proxy) {
    blocking.push(`the proxy renderer's identity came from ${facts.identity_source ?? "no source"}, not from ${RENDERER_IDENTITY_SOURCE.proxy}`);
  }
  if (!isText(facts.recorded_profile_id) || !isText(facts.recorded_version)) {
    // No identity was recorded at all, so there is no evidence to judge. That is a
    // missing source, not an observed contradiction.
    missing.push("the materialization carries no renderer identity");
  } else {
    if (facts.recorded_version.trim().toLowerCase() === "unknown") {
      blocking.push("the proxy renderer's identity names an unknown version");
    }
    if (!isText(facts.round_artifact_sha256) || !RENDERER_HASH.test(facts.round_artifact_sha256)) {
      blocking.push("the round's materialization carries no proxy to bind the renderer identity to");
    }
    if (!isText(facts.recorded_artifact_sha256) || facts.recorded_artifact_sha256 !== facts.round_artifact_sha256) {
      blocking.push("the proxy renderer's identity is not bound to this round's proxy");
    }
  }
  // The exact binary. The record does not carry one today, and a banner is not a
  // substitute for it: without the path and the digest of the binary that really ran,
  // the artifact is not bound to a renderer.
  if (!isText(facts.recorded_binary_path) || !isAbsolutePath(facts.recorded_binary_path)) {
    missing.push("the proxy renderer's exact binary path is not recorded");
  }
  if (!isText(facts.recorded_binary_sha256) || !RENDERER_HASH.test(facts.recorded_binary_sha256)) {
    missing.push("the proxy renderer's exact binary digest is not recorded");
  }
  if (blocking.length === 0 && missing.length === 0) return { leg: "proxy", status: "BOUND", reasons: [] };
  if (blocking.length === 0) return { leg: "proxy", status: "OPEN", reasons: missing };
  return { leg: "proxy", status: "REFUSED", reasons: [...blocking, ...missing] };
}

/**
 * The native leg.
 *
 * The native preview has to be bound to the artifact it produced, to the run and the
 * project of the round, and to the EXACT identity of the tools that really produced it —
 * the Chromium and the ffmpeg, by absolute path and by digest, because a version banner
 * is not an identity and two binaries may report the same banner.
 *
 * THE ROUND'S OWN ANCHOR. The round's source is the source the round's TASK prepared —
 * the one row of `created_prepared_source` whose `job_id` is the round's task job. Zero
 * such rows and more than one such row are both refused: the source of a round has to
 * be one thing, and a round that cannot name its own source cannot be judged against
 * it. The expected values are never taken from the receipt that is being judged.
 *
 * THE RECEIPT'S OWN CLAIMS. The receipt names the job that PREPARED THE SOURCE, which
 * is the round's TASK job — and NOT the preview job. The preview worker enqueues a job
 * of its own, the receipt contract has no field for that one at all, and comparing the
 * two would compare two different namespaces and could never match. The receipt also
 * names its own source, its own run and its own project, and those four have to be this
 * round's.
 *
 * The receipt of a prepared preview carries no renderer identity field today, so the
 * identity is missing and the leg is OPEN: a missing contract, named as such, and a
 * round that is blocked by it exactly as it is blocked by a refusal.
 */
export function judgeNativeRendererIdentity(facts: NativeRendererIdentityFacts): RendererIdentityLegVerdict {
  const blocking: string[] = [];
  const missing: string[] = [];
  // ---- the round's own anchor: the source its TASK prepared ----
  if (!isText(facts.task_job_id)) blocking.push("the round's task job was not identified");
  if (facts.round_source_row_count === 0) {
    blocking.push("the round's task prepared no source");
  } else if (facts.round_source_row_count > 1) {
    blocking.push("the round's task prepared more than one source");
  } else if (!isText(facts.round_source_id)) {
    blocking.push("the round's prepared source was not identified");
  }
  if (!isText(facts.preview_job_id)) blocking.push("the round's preview job was not identified");
  // The preview has to have been spawned from the round's OWN source.
  if (!isText(facts.preview_input_source_id)) {
    blocking.push("the round's preview names no prepared source");
  } else if (isText(facts.round_source_id) && facts.preview_input_source_id !== facts.round_source_id) {
    blocking.push("the preview was not spawned from this round's prepared source");
  }
  if (!isText(facts.round_run_id)) blocking.push("the round's run was not identified");
  if (!isText(facts.round_project_id)) blocking.push("the round's project was not identified");
  if (facts.read_error !== null) {
    blocking.push(`the native renderer's identity could not be read: ${facts.read_error}`);
  }
  if (facts.identity_source !== RENDERER_IDENTITY_SOURCE.native) {
    blocking.push(`the native renderer's identity came from ${facts.identity_source ?? "no source"}, not from ${RENDERER_IDENTITY_SOURCE.native}`);
  }
  // ---- the receipt's own claims, against the round's ----
  const claims: readonly (readonly [string, string | null, string | null])[] = [
    ["job", facts.receipt_job_id, facts.task_job_id],
    ["source", facts.receipt_source_id, facts.round_source_id],
    ["run", facts.receipt_run_id, facts.round_run_id],
    ["project", facts.receipt_project_id, facts.round_project_id],
  ];
  for (const [what, claimed, expected] of claims) {
    if (!isText(claimed)) {
      blocking.push(`the preview receipt names no ${what}`);
    } else if (!isText(expected) || claimed !== expected) {
      blocking.push(`the preview receipt is not this round's receipt (its ${what} differs)`);
    }
  }
  // ---- the tools: two DIFFERENT entries, each named exactly ----
  const tools = Array.isArray(facts.recorded_tools) ? facts.recorded_tools : [];
  if (tools.length === 0) {
    missing.push("the prepared preview's receipt carries no renderer identity");
  } else {
    const counts = new Map<string, number>();
    for (const tool of tools) {
      const name = isText(tool?.tool) ? tool.tool : "an unnamed tool";
      if (combinedRendererTool(name)) {
        blocking.push(`the native renderer's identity names a combined tool (${name})`);
        continue;
      }
      const canonical = canonicalRendererTool(name);
      if (canonical !== null) counts.set(canonical, (counts.get(canonical) ?? 0) + 1);
      if (!isText(tool?.binary_path) || !isAbsolutePath(tool.binary_path)) {
        blocking.push(`the native renderer's identity names no absolute binary for ${name}`);
      }
      if (!isText(tool?.binary_sha256) || !RENDERER_HASH.test(tool.binary_sha256)) {
        blocking.push(`the native renderer's identity names no digest for ${name}`);
      }
    }
    for (const required of RENDERER_IDENTITY_REQUIRED_TOOLS) {
      const count = counts.get(required) ?? 0;
      if (count === 0) {
        blocking.push(`the native renderer's identity names no ${required}`);
      } else if (count > 1) {
        blocking.push(`the native renderer's identity names ${required} twice`);
      }
    }
    if (!isText(facts.round_artifact_sha256) || !RENDERER_HASH.test(facts.round_artifact_sha256)) {
      blocking.push("the round's preview carries no artifact to bind the renderer identity to");
    }
    if (!isText(facts.recorded_artifact_sha256) || facts.recorded_artifact_sha256 !== facts.round_artifact_sha256) {
      blocking.push("the native renderer's identity is not bound to this round's preview");
    }
  }
  if (blocking.length === 0 && missing.length === 0) return { leg: "native", status: "BOUND", reasons: [] };
  if (blocking.length === 0) return { leg: "native", status: "OPEN", reasons: missing };
  return { leg: "native", status: "REFUSED", reasons: [...blocking, ...missing] };
}

/**
 * The renderer identity of the round.
 *
 * Both legs have to be BOUND for the round's renderer identity to be ok. A
 * single missing or refused leg blocks it: the round's artifacts would be
 * described without saying which renderer produced them, and that is exactly
 * what the rule forbids.
 */
export function judgeRendererIdentity(facts: {
  readonly proxy: ProxyRendererIdentityFacts;
  readonly native: NativeRendererIdentityFacts;
}): RendererIdentityVerdict {
  const legs = [
    judgeProxyRendererIdentity(facts.proxy),
    judgeNativeRendererIdentity(facts.native),
  ];
  const reasons = legs.flatMap((leg) => leg.reasons.map((reason) => `${leg.leg}: ${reason}`));
  const ok = legs.every((leg) => leg.status === "BOUND");
  const status: RendererIdentityStatus = ok
    ? "BOUND"
    : (legs.some((leg) => leg.status === "REFUSED") ? "REFUSED" : "OPEN");
  return { ok, status, reasons, legs };
}

/* ===========================================================================
 * The round's own aggregation.
 *
 * The driver used to build four things in three places: the verdict map that goes
 * into the summary, the reason list that goes with it, the names of the verdicts
 * that are not green, and the exit code. Nothing tested them together, so a change
 * could write a verdict into the summary and still exit zero, or exit non-zero
 * without ever naming the reason.
 *
 * They are built here, in one place, and the driver uses THIS function. The thing
 * that is tested is then the thing that runs: one call produces the map that is
 * written, the reasons that are written with it, the failed names and the exit
 * code — and they cannot drift apart.
 *
 * The polarity is unchanged and remains fail-closed: a verdict that is not green
 * makes the round fail, and a round that fails exits non-zero. Nothing here can
 * turn a failed verdict into a green one, and there is no path here that lets the
 * round exit zero with a failed verdict.
 * ========================================================================= */

/** What the round ends up with. */
export interface RoundAggregation {
  /** Every verdict of the round, by name. */
  readonly verdicts: Record<string, boolean>;
  /** Every reason the round failed, by name. */
  readonly failures: string[];
  /** The names of the verdicts that are not green. */
  readonly failed: string[];
  /** The exit code of the round. Zero only when nothing failed. */
  readonly exit_code: number;
}

/**
 * The round's verdicts, its reasons, its failed names and its exit code — together.
 *
 * The renderer identity enters here as one more verdict and as its own reasons. Its
 * polarity is OPEN_BLOCKS_PASS: `ok` is false for OPEN exactly as it is for REFUSED,
 * so the round fails and exits non-zero either way, and the reason says which of the
 * two it was.
 */
export function aggregateRoundVerdicts(input: {
  /** The verdicts the round's own checks produced. */
  readonly round_verdicts: Readonly<Record<string, boolean>>;
  /** The reasons the round's own checks produced. */
  readonly round_failures: readonly string[];
  /** The verdicts the driver itself adds. */
  readonly driver_verdicts: Readonly<Record<string, boolean>>;
  /** The renderer identity of the round. */
  readonly renderer_identity: RendererIdentityVerdict;
}): RoundAggregation {
  const verdicts: Record<string, boolean> = {
    ...input.round_verdicts,
    ...input.driver_verdicts,
    the_renderer_identity_is_bound_to_this_round: input.renderer_identity.ok,
  };
  const failures: string[] = [
    ...input.round_failures,
    ...input.renderer_identity.reasons.map((reason) => `renderer-identity: ${reason}`),
  ];
  const failed = Object.entries(verdicts).filter(([, ok]) => !ok).map(([name]) => name);
  return { verdicts, failures, failed, exit_code: failed.length === 0 ? 0 : 1 };
}
