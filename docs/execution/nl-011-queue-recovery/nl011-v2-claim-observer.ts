/**
 * NL-011 · the isolated v2 acceptance · the EPHEMERAL claim observer.
 *
 * The Round 9 review matrix (`docs/execution/nl-014-consolidated-acceptance/
 * NL011_ROUND9_MAIN_REVIEW_MATRIX.md`) asks for something a queue snapshot cannot give:
 * the proof that two different producers REALLY asked the shared media budget for the one
 * slot while the holder had it, and that the answer they really got was
 * `CAPACITY_EXHAUSTED` with `occupied=1` and `capacity=1`.
 *
 * A ledger row that is still `queued` with attempt 0 and no lease says only that the work
 * has not started. It does not say that anybody asked, it does not say who asked, and it
 * does not say what the answer was. The matrix says so in its own words: "a queue
 * snapshot without a claim invocation/result ... fails".
 *
 * So the round installs an observer around the ONE method every producer of the Host goes
 * through: `PersistentJobStore.claimMedia`. The observer is EPHEMERAL, TEST-ONLY and
 * READ-ONLY:
 *
 *  - it WRAPS the real method and DELEGATES to it EXACTLY ONCE;
 *  - it writes down what the real call was (producer, owner, the durable identity the
 *    real input resolves to, the moment) and what the real call RETURNED (reason,
 *    occupied, capacity, the job and the head);
 *  - it reads the HOLDER's lease INDEPENDENTLY, before and after every observed call,
 *    with its own read-only connection — the holder's liveness is never taken from the
 *    claim's own answer;
 *  - it NEVER writes to a business table and never changes what the Host answered.
 *
 * WHERE THE CALL CAME FROM (the rule the independent review refused as M4).
 *
 * The observer says nothing about the caller's NAME. It says which FILE the DIRECT
 * CALLER is, and it says so by an EXACT equality of the fully resolved path:
 *
 *  - the observer's OWN frames are dropped, and the FIRST frame that is left is the
 *    DIRECT CALLER — a frame further up the stack is an ancestor, and an ancestor is not
 *    the caller;
 *  - the direct caller's path is resolved to an ABSOLUTE, canonical path and compared to
 *    the resolved path of the allowed production module in THIS checkout, for EQUALITY.
 *    A path that merely CONTAINS the name — `created-preview-worker.ts.fake.ts`, a source
 *    map, a copy of the checkout under another root — is not that module;
 *  - the direct caller's FUNCTION has to be one of that module's own claim functions
 *    (`drain`, `#claim`, …). A frame of the module that is not a claim of it is not a
 *    claim;
 *  - the match has to be UNIQUE. An ambiguous match is not attributed, and an
 *    unattributed call is not evidence of contention.
 *
 * The four production producer modules are:
 *
 *   · `src/host/agent-driven/created-task-worker.ts`    → `created_task`
 *   · `src/host/agent-driven/created-preview-worker.ts` → `created_preview`
 *   · `src/host/materialize/materialize-service.ts`     → `materialize`
 *   · `src/host/projects/project-creation-service.ts`   → `project_creation`
 *
 * A call from one of them is STILL not attributed until it binds to ONE durable input of
 * the producer it claims: the round's own rule (`bindsToOwnInput`) answers that, and it
 * is REQUIRED — without it the observer attributes nothing.
 *
 * NOTHING HERE IS A PRODUCTION HOOK. The observer patches the prototype of the
 * production class FROM the round's own driver, IN the round's own process, and puts the
 * prototype back afterwards. If a future round ever needs this evidence from a Host
 * that runs in ANOTHER process, that is a production change and it has to be made on
 * purpose, with its own review — it is not smuggled in here. The allow-list below is
 * the whole of the coupling: four paths, and nothing else.
 *
 * The observer module is deliberately import-light: it reads the ledger with `node:sqlite`
 * in READ-ONLY mode and never opens a write connection.
 */
import { DatabaseSync } from "node:sqlite";
import { realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  MEDIA_RESOURCE_KINDS,
  type MediaAdmissionOutcome,
  type MediaAdmissionRequest,
  type MediaProducer,
} from "../../../src/host/media-admission.js";

/** One production module a real Host producer of the shared budget claims from.
 *
 *  A call that did not come from one of these is not a producer of the Host, whatever
 *  it says about itself. The list is the WHOLE of the coupling between this observer
 *  and production: four paths, and no production code is changed to make them count.
 *
 *  `functions` are the functions of that module which really claim the slot. The
 *  observer compares the DIRECT CALLER's function against them, so a frame of the module
 *  that is not a claim of it is not attributed to it. */
export interface ProductionClaimCallSite {
  /** The production module, named by its path inside the checkout. */
  readonly call_site: string;
  /** The producer that module belongs to. */
  readonly producer: MediaProducer;
  /** The functions of that module which claim the shared slot. */
  readonly functions: readonly string[];
}

export const PRODUCTION_CLAIM_CALL_SITES: readonly ProductionClaimCallSite[] = [
  {
    call_site: "src/host/agent-driven/created-task-worker.ts",
    producer: "created_task",
    functions: ["drain", "CreatedTaskWorker.drain"],
  },
  {
    call_site: "src/host/agent-driven/created-preview-worker.ts",
    producer: "created_preview",
    functions: ["drain", "CreatedPreviewWorker.drain"],
  },
  {
    call_site: "src/host/materialize/materialize-service.ts",
    producer: "materialize",
    functions: ["#claim", "MaterializeService.#claim"],
  },
  {
    call_site: "src/host/projects/project-creation-service.ts",
    producer: "project_creation",
    functions: ["drain", "run", "ProjectCreationService.drain", "ProjectCreationService.run"],
  },
];

/** One allowed production module, with the ABSOLUTE path it has in THIS checkout. */
export interface ResolvedClaimCallSite extends ProductionClaimCallSite {
  /**
   * The canonical path of the production module.
   *
   * This is what the observer compares the direct caller's path with, and what the
   * verdict compares the recorded path with. It is an equality of two ABSOLUTE paths,
   * never of a substring and never of a path suffix.
   */
  readonly resolved_path: string;
}

/** This module's own path, canonical. The observer's own frames are dropped by it. */
const OBSERVER_MODULE_PATH = canonicalPath(fileURLToPath(import.meta.url));

/**
 * The canonical form of a path.
 *
 * A path that cannot be resolved (a native frame, a frame of the runtime) is resolved
 * against the working directory instead of being dropped: the equality that follows is
 * between two canonical paths, and a path that is not there cannot equal a module that
 * is.
 */
export function canonicalPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

/** The root of the checkout this module lives in. */
function laneRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
}

/**
 * The allow-list, resolved against a checkout.
 *
 * The four production modules are named by their path inside the checkout, and the stack
 * names them by their path on this machine. The two are made comparable HERE, once, by
 * resolving both to absolute canonical paths. The comparison that follows is an
 * EQUALITY of those paths.
 */
export function resolveProductionClaimCallSites(root: string = laneRoot()): readonly ResolvedClaimCallSite[] {
  return PRODUCTION_CLAIM_CALL_SITES.map((site) => ({
    ...site,
    resolved_path: canonicalPath(resolve(root, site.call_site)),
  }));
}

/** The holder's lease, as an INDEPENDENT read-only observer saw it.
 *
 *  This is deliberately NOT the claim's own answer: the claim says how many jobs it
 *  counted, and the holder's lease is read from the durable `job` row with a separate
 *  read-only connection, before and after the call. */
export interface HolderLeaseState {
  /** The job that holds the slot. */
  readonly job_id: string;
  /** The state of that job, as the row says it. */
  readonly state: string;
  /** The owner of the lease, or null when the job holds none. */
  readonly lease_owner: string | null;
  /** Epoch milliseconds, or null when the job holds no lease. */
  readonly lease_expires_at: number | null;
  /** The attempt the row carries, or null when it could not be read. */
  readonly attempt: number | null;
  /** When the read happened. */
  readonly at: string;
  /** When the read happened, in epoch milliseconds. */
  readonly at_ms: number;
  /** Whether the read came back whole. */
  readonly read_ok: boolean;
  /** Why it did not, when it did not. */
  readonly read_error?: string;
  /** Whether the lease was live at the moment of the read. */
  readonly lease_live: boolean;
}

/**
 * One holder read, as the OBSERVER took it.
 *
 * The read carries the observer's own counter, so that "the lease was read before and
 * after the call" is a fact and not a claim: two reads have two numbers, and a read that
 * was REUSED has one.
 */
export interface ObservedHolderLease extends HolderLeaseState {
  /** The observer's own count of the holder reads it has taken. */
  readonly read_seq: number;
}

/** One observed invocation of the real `PersistentJobStore.claimMedia`. */
export interface ObservedClaim {
  /** The invocation's own number, in the order the observer saw them. */
  readonly seq: number;
  /** When the invocation was made. */
  readonly at: string;
  /** When the invocation was made, in epoch milliseconds. */
  readonly at_ms: number;
  /** The producer the REAL request named. */
  readonly producer: MediaProducer;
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
  /** The producer that module belongs to, when the call came from one. */
  readonly caller_producer: MediaProducer | null;
  /** The canonical path of the DIRECT CALLER, whether it was attributed or not. */
  readonly call_site_path: string | null;
  /** The function of the DIRECT CALLER, whether it was attributed or not. */
  readonly call_site_function: string | null;
  /** Why the call was not attributed, when it was not. */
  readonly attribution_problem: string | null;
  /** Whether the real call took a lease. */
  readonly claimed: boolean;
  /** The reason the REAL call returned. */
  readonly reason: string;
  /** How many media jobs the real call counted. */
  readonly occupied: number | null;
  /** The budget the real call decided against. */
  readonly capacity: number | null;
  /** The job the real call took, when it took one. */
  readonly job_id: string | null;
  /** The global head the real call saw, when it refused a head it was not allowed. */
  readonly head_job_id: string | null;
  /** Whether the real call threw. */
  readonly threw: boolean;
  /** Why it threw, when it threw. */
  readonly error?: string;
  /** The holder's lease, read BEFORE the call. */
  readonly holder_before: ObservedHolderLease | null;
  /** The holder's lease, read AFTER the call. */
  readonly holder_after: ObservedHolderLease | null;
}

/** Where the observer reads the holder from, and how it resolves an identity. */
export interface ClaimObserverOptions {
  /** The holder's lease, read independently and read-only. */
  readonly holderState: () => HolderLeaseState | null;
  /**
   * The producer-owned durable identity of a request.
   *
   * It is resolved from the REAL input of the producer, never invented by the round:
   * the preview worker asks for the slot without naming a job, and its identity is the
   * queued job of its own durable input.
   */
  readonly resolveIdentity?: (request: MediaAdmissionRequest) => string | null;
  /**
   * Whether the invocation binds UNIQUELY to the producer's own durable input.
   *
   * A call site alone does not make a call a producer's call: the same module can be
   * asking for a job that is not its own. The round's own attribution rule — the one
   * that reads the durable inputs of every producer — decides, and it answers YES only
   * when the job belongs to THAT producer. An invocation that cannot be bound to exactly
   * one durable input of that producer is NOT attributed, and an unattributed call can
   * never be evidence of contention.
   *
   * The binding is REQUIRED: without it the observer attributes nothing. A missing
   * answer is not an answer.
   */
  readonly bindsToOwnInput?: (request: MediaAdmissionRequest, identity: string | null) => boolean;
  /** The production modules a call may be attributed to. */
  readonly call_sites?: readonly ResolvedClaimCallSite[];
  /** How many invocations the trace keeps. */
  readonly max_entries?: number;
}

/** The shape of the method the observer wraps. */
export type ClaimMethod = (this: unknown, request: MediaAdmissionRequest) => MediaAdmissionOutcome;

/** Anything that owns a `claimMedia`. */
export interface ClaimTarget {
  claimMedia(request: MediaAdmissionRequest): MediaAdmissionOutcome;
}

/** Where a call came from. */
export interface ClaimCallerAttribution {
  /** Whether the call came from one of the Host's own producer modules. */
  readonly attributed: boolean;
  /** The production module it came from. */
  readonly call_site: string | null;
  /** The producer that module belongs to. */
  readonly producer: MediaProducer | null;
  /** The canonical path of the DIRECT CALLER. */
  readonly direct_path: string | null;
  /** The function of the DIRECT CALLER. */
  readonly direct_function: string | null;
  /** Why the call was not attributed, when it was not. */
  readonly problem: string | null;
}

/** One frame of a stack, as the observer reads it. */
interface StackFrame {
  /** The name of the function, when the frame names one. */
  readonly function_name: string | null;
  /** The file the frame names, as it was written in the stack. */
  readonly path: string;
}

/**
 * The file a stack frame names.
 *
 * The frame is read as a PATH, not as text: `at drain (/repo/src/host/agent-driven/
 * created-task-worker.ts:66:15)` names the file `/repo/src/host/agent-driven/
 * created-task-worker.ts`. A frame that names no file — a native frame, an anonymous
 * frame — names nothing and is skipped.
 */
function parseFrame(line: string): StackFrame | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("at ")) return null;
  const rest = trimmed.slice(3).replace(/^async\s+/, "");
  const parenthesised = /^([^\s(]+)?\s*\((.+):(\d+):(\d+)\)$/.exec(rest);
  if (parenthesised !== null) {
    const name = parenthesised[1];
    const path = parenthesised[2];
    if (path === undefined) return null;
    return { function_name: name === undefined || name === "" ? null : name, path };
  }
  const bare = /^(.+):(\d+):(\d+)$/.exec(rest);
  if (bare !== null) {
    const path = bare[1];
    if (path === undefined) return null;
    return { function_name: null, path };
  }
  return null;
}

/**
 * The file system path of a frame.
 *
 * A frame of an ES module names its file by a `file://` URL, a frame of a CommonJS module
 * by a plain path. Both name the same file, and both are turned into the same path HERE.
 */
function frameFilePath(raw: string): string {
  if (raw.startsWith("file://")) {
    try {
      return fileURLToPath(raw);
    } catch {
      return raw;
    }
  }
  return raw;
}

/**
 * Who made the call.
 *
 * The DIRECT CALLER decides, and nothing else does. The observer's own frames are
 * dropped, the first frame that is left is the direct caller, and that frame has to name
 * — by an EXACT equality of canonical absolute paths — one of the allowed production
 * modules, AND to be in one of that module's own claim functions.
 *
 * A frame further up the stack is an ancestor and is not the caller. A path that merely
 * contains the name of a module is not that module. A frame of a module that is not a
 * claim of it is not a claim. An ambiguous match is not a match. Everything that is not
 * attributed is not evidence of contention.
 */
export function classifyClaimCaller(
  stack: string | undefined | null,
  sites: readonly ResolvedClaimCallSite[] = resolveProductionClaimCallSites(),
): ClaimCallerAttribution {
  const nothing = {
    attributed: false, call_site: null, producer: null,
    direct_path: null, direct_function: null, problem: null,
  };
  if (typeof stack !== "string" || stack === "") return nothing;
  let direct: StackFrame | null = null;
  for (const line of stack.split("\n")) {
    const frame = parseFrame(line);
    if (frame === null) continue;
    // The observer's own frames are not the caller: the wrapper and the observe method
    // live in this very module.
    if (canonicalPath(frameFilePath(frame.path)) === OBSERVER_MODULE_PATH) continue;
    direct = frame;
    break;
  }
  if (direct === null) {
    return { ...nothing, problem: "the stack names no caller outside the observer" };
  }
  const directPath = canonicalPath(frameFilePath(direct.path));
  const matches = sites.filter((site) => site.resolved_path === directPath);
  if (matches.length === 0) {
    return {
      attributed: false, call_site: null, producer: null,
      direct_path: directPath, direct_function: direct.function_name,
      problem: "the direct caller is not one of the production producer modules",
    };
  }
  if (matches.length > 1) {
    return {
      attributed: false, call_site: null, producer: null,
      direct_path: directPath, direct_function: direct.function_name,
      problem: "the direct caller matches more than one production producer module",
    };
  }
  const site = matches[0]!;
  if (direct.function_name === null || !site.functions.includes(direct.function_name)) {
    return {
      attributed: false, call_site: null, producer: null,
      direct_path: directPath, direct_function: direct.function_name,
      problem: `the direct caller is not a claim of ${site.call_site}`,
    };
  }
  return {
    attributed: true, call_site: site.call_site, producer: site.producer,
    direct_path: directPath, direct_function: direct.function_name, problem: null,
  };
}

/**
 * Whether an attribution and a request together make a PRODUCER'S call.
 *
 * Three things have to hold at once, and each of them is a rule of its own:
 *
 *  - the call really came from one of the Host's own producer modules;
 *  - that module belongs to the producer the REQUEST named — a call made from the
 *    preview module that asks for a `materialize` slot is not a materialize call;
 *  - the invocation binds to ONE durable input of that producer.
 *
 * The three are stated here as one pure function, so that the rule can be read, and
 * broken, on its own.
 */
export function isProducerInvocation(
  attribution: ClaimCallerAttribution,
  request: MediaAdmissionRequest,
  binds: boolean,
): boolean {
  return attribution.attributed && attribution.producer === request.producer && binds;
}

/** The stack of the caller, without the observer's own frames. */
function captureStack(): string {
  const holder: { stack?: string } = {};
  Error.captureStackTrace(holder, captureStack);
  return holder.stack ?? "";
}

/**
 * The observer.
 *
 * It is installed for the length of the round and removed again: nothing it does
 * outlives the process that installed it.
 */
export class ClaimObserver {
  readonly #entries: ObservedClaim[] = [];
  readonly #options: ClaimObserverOptions;
  readonly #sites: readonly ResolvedClaimCallSite[];
  readonly #max: number;
  #seq = 0;
  #seen = 0;
  #dropped = 0;
  #readSeq = 0;

  constructor(options: ClaimObserverOptions) {
    this.#options = options;
    this.#sites = options.call_sites ?? resolveProductionClaimCallSites();
    this.#max = Math.max(1, options.max_entries ?? 512);
  }

  /** The bounded trace of the invocations the observer saw. */
  get entries(): readonly ObservedClaim[] { return this.#entries; }

  /** How many invocations the observer saw in all, including the ones the trace dropped. */
  get seen(): number { return this.#seen; }

  /** How many invocations the bounded trace dropped. */
  get dropped(): number { return this.#dropped; }

  /** The bound the trace keeps. */
  get bound(): number { return this.#max; }

  /** How many holder reads the observer has taken. */
  get reads(): number { return this.#readSeq; }

  /**
   * Wrap ONE object's `claimMedia`.
   *
   * The real method is called exactly once per invocation, and its answer is returned
   * untouched.
   */
  wrap<T extends ClaimTarget>(target: T): T {
    const original = target.claimMedia;
    const self = this;
    const patched: ClaimTarget["claimMedia"] = function (
      this: ClaimTarget, request: MediaAdmissionRequest,
    ): MediaAdmissionOutcome {
      return self.#observe(original, this, request);
    };
    target.claimMedia = patched;
    return target;
  }

  /**
   * Wrap the PROTOTYPE of the production class, so that every instance of it is
   * observed — including the ones the Host builds itself, inside the Host's own
   * composition.
   *
   * The returned function puts the prototype back, and it is the only way the round
   * removes the observer.
   */
  installOn(prototype: ClaimTarget): () => void {
    const original = prototype.claimMedia;
    const self = this;
    const patched: ClaimTarget["claimMedia"] = function (
      this: ClaimTarget, request: MediaAdmissionRequest,
    ): MediaAdmissionOutcome {
      return self.#observe(original, this, request);
    };
    prototype.claimMedia = patched;
    let restored = false;
    return () => {
      if (restored) return;
      restored = true;
      if (prototype.claimMedia === patched) prototype.claimMedia = original;
    };
  }

  #observe(original: ClaimMethod, receiver: unknown, request: MediaAdmissionRequest): MediaAdmissionOutcome {
    const at_ms = Date.now();
    const at = new Date(at_ms).toISOString();
    const attribution = classifyClaimCaller(captureStack(), this.#sites);
    const before = this.#readHolder();
    let outcome: MediaAdmissionOutcome | undefined;
    let failure: unknown;
    let threw = false;
    try {
      outcome = original.call(receiver, request);
    } catch (error) {
      threw = true;
      failure = error;
    }
    const after = this.#readHolder();
    const identity = this.#resolveIdentity(request);
    // A call from a producer module that names ANOTHER producer is not that
    // producer's call: the request and the call site have to agree — and the
    // invocation has to bind to ONE durable input of that producer. A call that
    // cannot be bound is not attributed, and an unattributed call is not evidence.
    const attributed = isProducerInvocation(
      attribution, request, this.#bindsToOwnInput(request, identity));
    const attribution_problem = attributed ? null
      : attribution.problem
        ?? (attribution.attributed
          ? (attribution.producer === request.producer
            ? "the invocation could not be bound to the producer's own durable input"
            : "the request and the call site name different producers")
          : "the call could not be attributed to a production producer module");
    this.#record({
      seq: ++this.#seq,
      at,
      at_ms,
      producer: request.producer,
      owner: request.owner,
      request_job_id: request.expectJobId ?? null,
      request_identity: identity,
      attributed,
      call_site: attributed ? attribution.call_site : null,
      caller_producer: attribution.producer,
      call_site_path: attribution.direct_path,
      call_site_function: attribution.direct_function,
      attribution_problem,
      claimed: outcome?.claimed ?? false,
      reason: outcome?.reason ?? "THREW",
      occupied: outcome?.occupied ?? null,
      capacity: outcome?.capacity ?? null,
      job_id: outcome?.job_id ?? null,
      head_job_id: outcome?.head_job_id ?? null,
      threw,
      ...(threw ? { error: failure instanceof Error ? failure.message : String(failure) } : {}),
      holder_before: before,
      holder_after: after,
    });
    if (threw) throw failure;
    if (outcome === undefined) throw new Error("NL011_CLAIM_OBSERVER_NO_OUTCOME");
    return outcome;
  }

  /**
   * The holder's lease, read once.
   *
   * Every read carries the observer's own counter, so that two reads are provably two
   * reads: a read that was REUSED for both sides of a call has one number, and the
   * verdict refuses it.
   */
  #readHolder(): ObservedHolderLease | null {
    const seq = ++this.#readSeq;
    try {
      const state = this.#options.holderState();
      if (state === null || state === undefined) return null;
      return { ...state, read_seq: seq };
    } catch (error) {
      return {
        job_id: "", state: "unknown", lease_owner: null, lease_expires_at: null,
        attempt: null, at: new Date().toISOString(), at_ms: Date.now(), read_ok: false,
        read_error: error instanceof Error ? error.message : String(error), lease_live: false,
        read_seq: seq,
      };
    }
  }

  #resolveIdentity(request: MediaAdmissionRequest): string | null {
    try {
      const resolved = this.#options.resolveIdentity?.(request);
      if (resolved !== undefined && resolved !== null) return resolved;
    } catch {
      // A resolver that cannot answer is not allowed to answer wrongly.
    }
    return request.expectJobId ?? null;
  }

  /**
   * Whether the invocation belongs to the producer's OWN durable input.
   *
   * The round's own attribution rule answers this, and it is REQUIRED: a call site and
   * a producer name are not enough, because the same module can ask for a job that is
   * not its own. Without an answer the invocation is not attributed, and an
   * unattributed invocation can never satisfy the verdict.
   */
  #bindsToOwnInput(request: MediaAdmissionRequest, identity: string | null): boolean {
    const binder = this.#options.bindsToOwnInput;
    if (binder === undefined) return false;
    try {
      return binder(request, identity) === true;
    } catch {
      return false;
    }
  }

  #record(entry: ObservedClaim): void {
    this.#seen += 1;
    if (this.#entries.length < this.#max) {
      this.#entries.push(entry);
      return;
    }
    // The trace is BOUNDED. A refusal is worth more than a success, so the oldest
    // success goes first; a trace that grows without bound is not evidence.
    const index = this.#entries.findIndex((candidate) => candidate.claimed);
    if (index >= 0) this.#entries.splice(index, 1);
    else this.#entries.shift();
    this.#dropped += 1;
    this.#entries.push(entry);
  }
}

/**
 * The observer's install, and the round's FIRST step under it.
 *
 * The production prototype is patched BEFORE the round's first step, so that everything
 * the round does from then on — the Host's own construction, the first ledger reads, the
 * first evidence writes — is observed. If that first step throws, the prototype is put
 * back exactly as it was and the fault is re-thrown: a restore that only covers the
 * round's happy path is not a restore, and a prototype left patched outlives the round
 * inside the process that owns it.
 *
 * The caller keeps the handle and calls `restore()` in its own `finally`, which covers
 * every path the first step does not.
 */
export interface ClaimObserverInstall {
  /** Put the production prototype back exactly as it was. */
  restore(): void;
}

export function installClaimObserver(
  prototype: ClaimTarget,
  observer: ClaimObserver,
  firstStep: () => void,
): ClaimObserverInstall {
  const restore = observer.installOn(prototype);
  try {
    firstStep();
  } catch (error) {
    restore();
    throw error;
  }
  return { restore };
}

/**
 * The holder of the one slot, read independently and read-only.
 *
 * The holder is the media job that OCCUPIES the shared budget: the same predicate the
 * production occupancy uses (`running`, or `cancel_requested` while it still holds a
 * lease) and a lease that is actually held. A database with two of them has no single
 * holder, and a database with none has no holder: both answers are `null`, and a refusal
 * that cannot name a live holder is not evidence of contention.
 *
 * The clock is read AFTER the rows, not before the query: a read that crossed an expiry
 * has to be judged by the moment its answer came back.
 */
export function readCurrentHolderLeaseState(dbPath: string): HolderLeaseState | null {
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const kinds = MEDIA_RESOURCE_KINDS.map(() => "?").join(",");
    const rows = db.prepare(
      `SELECT job_id, state, lease_owner, lease_expires_at, attempt FROM job
        WHERE kind IN (${kinds})
          AND (state='running' OR (state='cancel_requested' AND lease_expires_at IS NOT NULL))
          AND lease_owner IS NOT NULL`,
    ).all(...MEDIA_RESOURCE_KINDS) as {
      job_id: string; state: string; lease_owner: string | null;
      lease_expires_at: number | null; attempt: number | null;
    }[];
    // The clock is read AFTER the rows: the liveness is judged at the moment the read
    // came back, not at the moment it started.
    const at_ms = Date.now();
    const at = new Date(at_ms).toISOString();
    const live = rows.filter((row) => row.lease_expires_at !== null && row.lease_expires_at > at_ms);
    if (live.length !== 1) return null;
    const row = live[0]!;
    return {
      job_id: row.job_id,
      state: row.state,
      lease_owner: row.lease_owner,
      lease_expires_at: row.lease_expires_at,
      attempt: row.attempt === null || row.attempt === undefined ? null : Number(row.attempt),
      at,
      at_ms,
      read_ok: true,
      lease_live: true,
    };
  } catch (error) {
    const at_ms = Date.now();
    return {
      job_id: "", state: "unknown", lease_owner: null, lease_expires_at: null,
      attempt: null, at: new Date(at_ms).toISOString(), at_ms, read_ok: false,
      read_error: error instanceof Error ? error.message : String(error), lease_live: false,
    };
  } finally {
    if (db !== undefined) { try { db.close(); } catch { /* a closed connection cannot be closed twice */ } }
  }
}

/**
 * The producer-owned durable identity of a request that named no job.
 *
 * Only the preview worker asks for the slot without naming one: the global head decides
 * for it. The identity is read from the producer's OWN durable input — the queued
 * `created_preview_input` row — and only when exactly one such row is waiting: an
 * ambiguous answer is no answer, and no answer is no evidence.
 */
export function readQueuedPreviewIdentity(dbPath: string): string | null {
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const rows = db.prepare(
      "SELECT p.job_id FROM created_preview_input p JOIN job j ON j.job_id=p.job_id WHERE j.state='queued'",
    ).all() as { job_id: string }[];
    return rows.length === 1 ? rows[0]!.job_id : null;
  } catch {
    return null;
  } finally {
    if (db !== undefined) { try { db.close(); } catch { /* a closed connection cannot be closed twice */ } }
  }
}
