/**
 * NL-011-A4 · the shared local-media admission policy.
 *
 * One Host database runs heavy local media work in four producers — created-task render,
 * created-preview render, materialize and the direct `snapshot_publish` of a project
 * creation — and all of them spend the same machine. Today each of those producers takes
 * its own lease in its own transaction, so nothing on the durable facts limits how many of
 * them run at once on this machine.
 *
 * This module holds the policy and nothing else: which job kinds share the resource,
 * which producer owns which job, what a refusal looks like and which single configuration
 * authority sets the budget. The decision itself lives in `RevisionStore.claimMediaJob`,
 * because the capacity check, the candidate choice, the lease compare-and-set and the
 * `running` event have to happen inside one write transaction.
 *
 * There is deliberately no second job table and no second scheduler. The budget is one
 * record on the database (`host_media_budget`, written by `RevisionStore`), so every
 * producer of a Host reads the same one; the occupancy is derived from the lease facts
 * that are already in `job`.
 */

/**
 * The job kinds that share the local media resource.
 *
 * `snapshot_publish` is counted conservatively: publishing a snapshot moves the same
 * bytes a render moves, so it takes a slot even though no producer input table names it.
 * `proposal_comparison` is deliberately absent — the proposal provider runs on its own
 * authority and must not be blocked by a busy renderer.
 */
export const MEDIA_RESOURCE_KINDS = Object.freeze(["render", "materialize", "snapshot_publish"] as const);
export type MediaResourceKind = (typeof MEDIA_RESOURCE_KINDS)[number];

/**
 * The producers whose committed input says a job is theirs to run.
 *
 * The association comes from the producer's own durable facts, never from what the caller
 * says about the job. Two producers claiming one job is refused rather than guessed at.
 *
 * `project_creation` is the direct snapshot path: `ProjectCreationStore` reserves the
 * `snapshot_publish` job, the journal transaction and the bootstrap command itself, so it
 * has no `created_task_input` row and must never be asked for one.
 */
export type MediaProducer = "created_task" | "created_preview" | "materialize" | "project_creation";
export const MEDIA_PRODUCERS = Object.freeze(
  ["created_task", "created_preview", "materialize", "project_creation"] as const,
);

/**
 * The materialization states a materialize producer may still consume.
 *
 * These are the states `MaterializationStore.runnable()` reports, minus `cancel_requested`:
 * a queued job whose materialization is already pending cancellation must not be
 * claimable, even though the producer's own recovery path still lists the row. The
 * difference is deliberate and is the one place where this policy is stricter than the
 * producer it serves.
 */
export const MATERIALIZATION_CONSUMABLE_STATES = Object.freeze(["queued", "running", "validating"] as const);

/**
 * The run states a preview producer may consume.
 *
 * These are the states the preview producer itself filters on: a run that is still being
 * prepared, is running, or waits for the user's review decision.
 */
export const PREVIEW_CONSUMABLE_RUN_STATES = Object.freeze(["ready", "running", "waiting_user"] as const);

/**
 * The template whose production the research profile gates.
 *
 * The profile is a Host capability, not a fact about a job: a Host that does not enable it
 * cannot execute a research job, so such a job must not sit at the head of the global
 * queue where nobody can take it.
 */
export const RESEARCH_TEMPLATE_ID = "personal-research-film";

/**
 * The steps the preview producer renders.
 *
 * A preview job of any other step is not work the producer can do. The admission applies
 * the same rule, because a job nobody can execute must not hold the head of the global
 * queue: the producer would take it, find it unusable and hand it back, and the queue
 * would never move again.
 */
export const PREVIEW_CONSUMABLE_STEP_IDS = Object.freeze(["sample", "first_chapter"] as const);

/** The chapter pack only a research run produces. */
export const PREVIEW_RESEARCH_STEP_ID = "chapters";

/** One heavy local job at a time, unless a Host is configured otherwise. */
export const MEDIA_ADMISSION_DEFAULT_CAPACITY = 1;

/** The environment variable that sets the one budget every producer of a Host shares. */
export const MEDIA_CAPACITY_ENV = "NARRALENS_MEDIA_CAPACITY";

/** The environment variable that decides whether the research profile is available. */
export const RESEARCH_PROFILE_ENV = "NARRALENS_ENABLE_RESEARCH_PROFILE";

/** Why a claim did not happen. `CLAIMED` is the only outcome that took a lease. */
export type MediaAdmissionReason =
  /** The global head was this caller's job and the lease was taken. */
  | "CLAIMED"
  /** The budget is already spent by the media jobs this database holds. */
  | "CAPACITY_EXHAUSTED"
  /** No queued job in this database has a producer that can execute it. */
  | "NO_ELIGIBLE_CANDIDATE"
  /** The head was taken by somebody else between the read and the lease. */
  | "LEASE_NOT_ACQUIRED"
  /** The global head belongs to another producer. The caller waits; its owner takes it. */
  | "NOT_YOURS"
  /** The head is not the job the caller expected. Nothing was taken. */
  | "HEAD_MOVED"
  /** The write lock could not be taken in time. Retryable, never a failure. */
  | "LOCK_BUSY";

/**
 * The test seam inside the claim transaction.
 *
 * `after_lease` fires between the lease compare-and-set and the `running` event, which
 * is the only place where a half-written claim could hide. A fault there must leave no
 * lease and no event behind.
 */
export type MediaAdmissionFaultPoint = "before_lease" | "after_lease";

export interface MediaAdmissionRequest {
  /** The worker that will own the lease. */
  readonly owner: string;
  readonly leaseMs?: number;
  /**
   * Lowers the budget for this one call. It can never raise it: the database's own
   * configuration is the ceiling, and a call that asks for more is clamped down.
   */
  readonly capacity?: number;
  /**
   * The millisecond clock, read inside the claim transaction.
   *
   * It is read after the write lock has been taken, so a lock wait never eats the lease
   * the caller is about to receive.
   */
  readonly clock?: () => number;
  /**
   * Which producer is asking.
   *
   * The global head decides, not the caller: a producer that is not the owner of the head
   * is told to wait instead of being handed a narrower queue.
   */
  readonly producer: MediaProducer;
  /**
   * The job the caller believes is the head of the global queue.
   *
   * The caller reads the head first (`mediaHead`) and then asks for it by name. If the
   * head moved in between, nothing is taken: the claim is refused with `HEAD_MOVED`
   * rather than given a job the caller did not look at. It never narrows the queue — the
   * head is still decided globally, and a caller that names a job that is not the head
   * gets nothing.
   */
  readonly expectJobId?: string;
  /** Test-only seam; see `MediaAdmissionFaultPoint`. */
  readonly fault?: (point: MediaAdmissionFaultPoint) => void;
}

export interface MediaAdmissionOutcome {
  readonly claimed: boolean;
  readonly job_id: string | null;
  /** The producer that owns the global head, whoever asked. */
  readonly producer: MediaProducer | null;
  readonly reason: MediaAdmissionReason;
  /**
   * How many media jobs this database held when the claim was decided, or `null` when the
   * write lock could not be taken and the occupancy was therefore never read.
   */
  readonly occupied: number | null;
  /** The budget that was actually in force for this decision. */
  readonly capacity: number;
  /** The global head, when the caller was not allowed to take it. */
  readonly head_job_id: string | null;
}

/**
 * The budget has to be a positive integer. A zero budget would refuse everything and a
 * fractional one would never be reached, so both are configuration mistakes rather than
 * values to round.
 */
export function assertMediaCapacity(value: number): number {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(`MEDIA_CAPACITY_INVALID:${String(value)}`);
  }
  return value;
}

/**
 * The one budget configuration authority for a Host.
 *
 * Every producer of a Host reads the same database configuration, so they cannot drift
 * apart. An unusable value is a configuration mistake and is refused loudly instead of
 * being rounded into something that looks deliberate.
 */
export function configuredMediaCapacity(): number {
  return mediaCapacityDeclaration(undefined).value;
}

/**
 * Where a budget came from — and, the part that matters, whether anybody said it.
 *
 * `default` is not a declaration: it is what a Host uses when nobody said anything at
 * all. Only `option` and `environment` are explicit statements about the budget, and only
 * those may be compared with the value a database already holds. A connection that
 * declared nothing uses the value of the database and is never a configuration mistake.
 */
export type MediaCapacitySource = "option" | "environment" | "default";

export interface MediaCapacityDeclaration {
  /** The number that is in force. */
  readonly value: number;
  /** Where the number came from. */
  readonly source: MediaCapacitySource;
  /** Whether the number was said out loud, as opposed to being the default. */
  readonly declared: boolean;
}

/**
 * The budget this process declares through the environment, or `null` when it declares
 * none.
 *
 * An unset or empty variable is not a declaration: it is the absence of one. A value that
 * is there but unusable is a configuration mistake and is refused loudly.
 */
export function declaredMediaCapacity(raw: string | undefined): number | null {
  if (raw === undefined || raw.trim() === "") return null;
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`MEDIA_CAPACITY_INVALID:${raw}`);
  }
  return assertMediaCapacity(value);
}

/**
 * What this connection declares about the budget.
 *
 * The option wins over the environment: an option is said by the composition that opened
 * the connection, and the environment is said by whoever started the process. When
 * neither says anything the default applies — and that is the one case that is not a
 * declaration at all.
 */
export function mediaCapacityDeclaration(
  option: number | undefined,
  raw: string | undefined = process.env[MEDIA_CAPACITY_ENV],
): MediaCapacityDeclaration {
  if (option !== undefined) {
    return { value: assertMediaCapacity(option), source: "option", declared: true };
  }
  const declared = declaredMediaCapacity(raw);
  if (declared !== null) {
    return { value: declared, source: "environment", declared: true };
  }
  return { value: MEDIA_ADMISSION_DEFAULT_CAPACITY, source: "default", declared: false };
}

/**
 * The configuration mistake a second process makes when it declares a budget the
 * database does not hold.
 *
 * The budget belongs to the database. A process that declares a different one is not
 * allowed to change it implicitly, and it is not allowed to run against a value it did
 * not ask for either — so the start-up is refused instead of being resolved silently.
 */
export function mediaCapacityConflict(
  declared: number, persisted: number, source: MediaCapacitySource,
): Error {
  return new Error(
    `HOST_MEDIA_CAPACITY_MISMATCH:declared=${declared}:persisted=${persisted}:source=${source}`,
  );
}

/**
 * Whether this Host may execute research production.
 *
 * The research profile is a Host capability. A job of the research template that no
 * instance of this Host can execute must not take the head of the global queue.
 */
export function researchProfileEnabled(): boolean {
  return process.env[RESEARCH_PROFILE_ENV] === "1";
}

/**
 * Whether an error is SQLite's "somebody else holds the write lock".
 *
 * The runtime reports the contention as a structured error, not as a `SQLITE_BUSY` code:
 * `{ code: "ERR_SQLITE_ERROR", errcode: 5, errstr: "database is locked" }`. Matching the
 * `code` alone misses every real occurrence, so the numeric SQLite code and the message
 * are both read.
 *
 * A busy lock is contention, not a failure: it is retried by the producer's own loop and
 * it never becomes a failed or an attention job.
 */
export function isSqliteBusyError(error: unknown): boolean {
  if (error === null || typeof error !== "object") return false;
  const candidate = error as { code?: unknown; errcode?: unknown; errstr?: unknown; message?: unknown };
  const errcode = typeof candidate.errcode === "number" ? candidate.errcode : undefined;
  if (errcode === 5 || errcode === 6) return true;
  const text = [candidate.errstr, candidate.message]
    .filter((value): value is string => typeof value === "string")
    .join(" ");
  return /database (?:is )?locked|database table is locked/i.test(text);
}
