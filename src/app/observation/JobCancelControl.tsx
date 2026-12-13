import { useEffect, useRef, useState } from "react";
import type { ExecutionBinding, JobReceipt, Meta } from "../../contracts/agent-driven-types.js";
import type { WorkbenchUiTransport } from "../agent-workbench-client.js";

/**
 * NL-011-B · cancelling the current created-task Job from the workbench.
 *
 * Four rules govern this control, and each one is a refusal rather than a convenience:
 *
 * - **A write is only offered for a Job that was read back and is legally bound to this
 *   project and this Run.** The Host's `job.cancel` demands the exact `execution` binding
 *   of the reservation; this control never invents one, never offers a button for a Job of
 *   another project or another Run, and never offers one for a Job that is not active.
 * - **The answer is the original Job's own state.** What is shown after a cancellation is
 *   the state the Host returned for that Job — never "cancelled" by assumption, and never
 *   "recovered". A Job that went to `attention` still requires its original reconciliation;
 *   an unobserved renderer is never presented as cancelled.
 * - **An unknown result stays unknown.** A refused or unverified call says so and keeps
 *   the request identity, so a retry reconciles the same request instead of issuing a new
 *   one.
 * - **One world, one observation; one Job, one operation.** The observation instance
 *   belongs to the project and the Run: another Job of the same Run is another question
 *   inside the same world, and it does not tear the observation apart. Every interaction
 *   carries a token that is never reused, so the answer of a world that is gone can
 *   neither write into the world that is here nor release its request state. The
 *   lifecycle controller is created by the effect's own setup and is replaced when the
 *   effect is replayed, so a development build's StrictMode replay cannot hand an
 *   already-aborted signal to the first click.
 * - **One reconciliation, one operation.** A read belongs to an operation, and an
 *   operation is a whole reconciliation: the automatic read-back of every round, or one
 *   manual reconciliation. A manual reconciliation takes the channel and gives the
 *   automatic read-back up entirely — the delay before its next round included — so the
 *   automatic round never comes back and never takes the channel away from the
 *   operator's own read.
 * - **The read channel is owned.** The one channel knows the Job it reads and the hand
 *   that asked for it. A manual reconciliation takes the channel from anything, because
 *   it is the operator's own read and the newest reconciliation is the one that speaks.
 *   A read-back that the control started by itself never takes it: it waits for the
 *   operator's read to be over and reads afterwards. One read at a time, and the late
 *   answer of one Job never interrupts the reconciliation of another Job of the same
 *   Run.
 * - **A terminal state that was known stays known.** The settled state the outer
 *   observation carries is adopted under the Job's own identity and is kept there: an
 *   outer list that is momentarily unavailable does not drag a settled Job back into
 *   "not settled", and the operator can always say which Job a reconciliation is for.
 * - **One operation, one identity: the project, the Job and its execution binding.**
 *   A cancellation belongs to the Job it was made for and to the complete Workflow
 *   ExecutionBinding that Job was reserved with; that identity is the request identity
 *   as well, so a retry reconciles the same request. The lease counter is not part of
 *   it: the Host counts the leases it takes for a Job, and a new lease of the same Job
 *   is still the same cancellation of the same Job. What may update the observation is
 *   a fact of the same project, the same Job and the same complete binding whose lease
 *   attempt moves forward. An older lease, another binding and another Job never speak
 *   for an operation, and a new lease never inherits the terminal state of the old one.
 *
 * The lifecycle of the observation and the operation of a Job are two different things,
 * and they are kept apart. The observation belongs to the world — the project and the
 * Run — and to nothing else; the operation belongs to the project, the Job and the
 * complete binding, and the lease counter is not part of it. Another Job of the same
 * Run is another question inside the same world: the request that was sent for the
 * first one is not aborted, and its reconciliation entry stays. Another project or
 * another Run is another world: everything learned there is dropped and every wait of
 * that world ends. A new lease of the same Job is the same operation: it does not tear
 * the observation apart, it does not open a second write, and it does not make the
 * answer of the first write stale.
 *
 * Every event of an operation goes through one state transition: the dispatch of the
 * write, the answer of the write, the facts of a read, the facts of the outer poll, the
 * failure of the transport and the end of the request. The transition decides what the
 * operation's own state becomes, whether a write is still offered for it and which
 * notice it shows — the view derives all three from the record of the operation, and
 * there is no flag per callback and no exception per caller. The evidence only moves
 * forward: a confirmed cancellation is never walked back into an unknown one by a late
 * failure, and a read that only says the Job is still running does not clear the notice
 * that says the result is not known.
 *
 * The control performs no polling of its own: it shows the facts it was given, the answer
 * it got, and the one read-back it is allowed to make.
 */

/** The one Host operation this control uses, expressed as a port. */
export interface JobCancelPort {
  cancel(input: {
    readonly project_id: string;
    readonly job_id: string;
    readonly execution: ExecutionBinding;
    readonly meta: Meta;
    /**
     * The observation instance's own signal.
     *
     * It ends the browser's waiting. It never revokes a cancellation that was already
     * submitted: the Host is not told that anything was withdrawn.
     */
    readonly signal?: AbortSignal | undefined;
  }): Promise<JobReceipt>;
  /**
   * The read-back of the Job's own state.
   *
   * It is the existing `job.read`, not a second write: the control uses it to learn
   * which terminal state the Host's own producer reached after a cancellation, and
   * it bounds how long it waits for that answer.
   */
  read(input: {
    readonly project_id: string;
    readonly job_id: string;
    readonly signal?: AbortSignal | undefined;
  }): Promise<JobReceipt>;
}

/** The states a Job may still be cancelled from. */
const ACTIVE_JOB_STATES: ReadonlySet<JobReceipt["state"]> = new Set(["queued", "running"]);

/**
 * The Job this control may cancel, or `null`.
 *
 * A Job qualifies only when it belongs to this project, carries a real execution binding,
 * is bound to this Run, and is still active. Everything else — another project, another
 * Run, an unbound Job, a settled Job — is not offered at all.
 */
export function selectCancellableJob(
  jobs: readonly JobReceipt[] | null,
  projectId: string,
  runId: string | null,
): JobReceipt | null {
  if (jobs === null || runId === null) return null;
  for (const job of jobs) {
    if (job.project_id !== projectId) continue;
    if (job.execution === null || job.execution.run_id !== runId) continue;
    if (!ACTIVE_JOB_STATES.has(job.state)) continue;
    return job;
  }
  return null;
}

/**
 * What a Job state means, in the panel's own words.
 *
 * `attention` is deliberately not a recovery: an interrupted render keeps its original
 * reconciliation requirement, and `completed_after_cancel` keeps the fact that the result
 * arrived anyway.
 */
export function describeJobState(state: JobReceipt["state"]): string {
  switch (state) {
    case "queued":
      return "排队中，尚未开始";
    case "running":
      return "执行中";
    case "cancel_requested":
      return "取消已记录，尚未结算；结果仍可能到达";
    case "succeeded":
      return "已完成";
    case "failed":
      return "已失败";
    case "cancelled":
      return "已取消";
    case "attention":
      return "需要按原对账流程人工核对，未自动恢复";
    case "completed_after_cancel":
      return "取消后结果仍已到达，按原对账语义保留";
    default:
      return "未知";
  }
}

/** Every state the contract defines for a Job. Anything else is not a Job state. */
const JOB_STATES: ReadonlySet<string> = new Set([
  "queued", "running", "cancel_requested", "succeeded", "failed", "cancelled", "attention",
  "completed_after_cancel",
]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function isExecutionBinding(value: unknown): value is ExecutionBinding {
  return isRecord(value)
    && typeof value.run_id === "string"
    && value.plan_version === 1
    && typeof value.step_id === "string"
    && Number.isInteger(value.attempt)
    && typeof value.input_digest === "string"
    && typeof value.run_scope_digest === "string"
    && typeof value.authorization_id === "string";
}

/**
 * The answer of `job.cancel`, read strictly and refused when it is not a Job receipt.
 *
 * NL-011-B · the browser contract validator (`agent-workbench-validator.ts`) has no
 * `JobReceipt` definition, and `src/contracts/**` is not writable in this round, so this
 * control carries its own narrow gate instead of trusting the payload. It checks exactly
 * the facts this control reads or displays — identity, state, attempt, binding, the
 * nullable refs and the action list — and refuses everything else. It is NOT the full
 * contract validation: adding `JobReceipt` to the browser validator set remains a MAIN
 * item, and until then a receipt that passes here is "shaped as the contract's JobReceipt
 * on every field this control uses", not "contract-validated".
 */
export function readJobReceipt(value: unknown): JobReceipt {
  if (!isRecord(value)) throw new Error("INVALID_JOB_RECEIPT");
  if (typeof value.job_id !== "string" || value.job_id === "") throw new Error("INVALID_JOB_RECEIPT");
  if (typeof value.project_id !== "string" || value.project_id === "") throw new Error("INVALID_JOB_RECEIPT");
  if (typeof value.state !== "string" || !JOB_STATES.has(value.state)) throw new Error("INVALID_JOB_RECEIPT");
  if (!Number.isInteger(value.attempt) || (value.attempt as number) < 0) throw new Error("INVALID_JOB_RECEIPT");
  if (value.snapshot_id !== null && typeof value.snapshot_id !== "string") throw new Error("INVALID_JOB_RECEIPT");
  if (value.result_ref !== null && !isRecord(value.result_ref)) throw new Error("INVALID_JOB_RECEIPT");
  if (value.bootstrap !== null && !isRecord(value.bootstrap)) throw new Error("INVALID_JOB_RECEIPT");
  if (!Array.isArray(value.next_actions) || value.next_actions.some((entry) => typeof entry !== "string")) {
    throw new Error("INVALID_JOB_RECEIPT");
  }
  if (value.execution !== null && !isExecutionBinding(value.execution)) throw new Error("INVALID_JOB_RECEIPT");
  return value as unknown as JobReceipt;
}

/**
 * The port over the existing closed transport.
 *
 * It sends the reviewed `job.cancel` input and nothing else, and it checks the answer
 * against what was asked: a receipt for another project or another Job is refused here
 * rather than displayed. The observation's own `AbortSignal` rides along as the
 * transport's fourth argument — the signal the transport already supports — and never
 * becomes part of the request body.
 */
export function createJobCancelPort(transport: WorkbenchUiTransport): JobCancelPort {
  return {
    async cancel(input) {
      const body = await transport.call("agent.v1", "job.cancel", {
        meta: input.meta,
        project_id: input.project_id,
        job_id: input.job_id,
        execution: input.execution,
      }, input.signal);
      const receipt = readJobReceipt(body);
      if (receipt.project_id !== input.project_id || receipt.job_id !== input.job_id) {
        throw new Error("INVALID_JOB_RECEIPT");
      }
      return receipt;
    },
    async read(input) {
      const body = await transport.call("agent.v1", "job.read", {
        project_id: input.project_id,
        job_id: input.job_id,
      }, input.signal);
      const receipt = readJobReceipt(body);
      if (receipt.project_id !== input.project_id || receipt.job_id !== input.job_id) {
        throw new Error("INVALID_JOB_RECEIPT");
      }
      return receipt;
    },
  };
}

export interface JobCancelControlProps {
  /** The project this workbench is showing. */
  readonly projectId: string;
  /** The Run that was read back, or `null` when nothing was read. */
  readonly runId: string | null;
  /** The active Jobs that were read back, or `null` when nothing was read. */
  readonly jobs: readonly JobReceipt[] | null;
  /** The port over `job.cancel`. Without it no write is offered at all. */
  readonly cancel?: JobCancelPort;
  /** The connection is not known to be live: no write may be offered. */
  readonly unavailable?: boolean;
  /** How often the terminal state is read back after a cancellation. */
  readonly readBackAttempts?: number;
  /** The pause between two read-backs. */
  readonly readBackDelayMs?: number;
  /** The wall clock of the whole read-back. When it is spent, the known state is kept. */
  readonly readBackTimeoutMs?: number;
}

/** The states a Job never leaves. A read-back that reaches one of them is the end. */
const SETTLED_JOB_STATES: ReadonlySet<JobReceipt["state"]> = new Set([
  "succeeded", "failed", "cancelled", "attention", "completed_after_cancel",
]);

/**
 * Where a fact about a Job comes from.
 *
 * The answer of the write this control sent, the answer of a trustworthy read, or the
 * projection of the workbench's own poll. The three of them are judged by one state
 * machine, and only the strength of their voice differs.
 */
type FactSource = "write" | "read" | "outer";

/**
 * How much a proven state says.
 *
 * A settled state is the end of the Job, a recorded cancellation is the answer of the
 * operation itself, and an active state says only that the Job is still running. A
 * proven fact of a higher rank never regresses into a lower one: the state that was
 * proven for the current lease is kept.
 */
const factRank = (state: JobReceipt["state"]): number => {
  if (SETTLED_JOB_STATES.has(state)) return 2;
  if (state === "cancel_requested") return 1;
  return 0;
};

/**
 * The state of an operation after a fact about it was accepted.
 *
 * The answer of the write settles the operation: the Host answered it. A trustworthy
 * read settles it when it confirms the cancellation or a terminal state — a second
 * cancellation of the same operation is not offered then. A read that only says the Job
 * is still running leaves the state exactly as it was: the result of the operation is
 * still unknown, and the operator may ask again with the same request identity.
 */
const nextStatus = (
  record: JobRecord | undefined,
  fact: { readonly receipt: JobReceipt; readonly source: FactSource },
): JobRecord["status"] => {
  const current = record?.status ?? "pending";
  if (fact.source === "write") return "answered";
  if (fact.source === "read" && factRank(fact.receipt.state) >= 1) return "answered";
  return current;
};

/**
 * The notices an operation may show.
 *
 * A notice is a fact about one operation, and it lives in that operation's record: the
 * view shows the notice of the record it is about, never a message that some callback
 * left behind.
 */
const UNVERIFIED_NOTICE = "取消结果尚未核实，请刷新观察后重试；本次请求标识会保留。";
const ABORTED_NOTICE = "这次观察已经结束：中止只停止浏览器等待，已提交的取消请求不会被撤销。";
const READ_FAILED_NOTICE = "对账读取没有拿到答复；已提交的取消请求不受影响，可以稍后再对账。";

/**
 * The events that move one operation on.
 *
 * The dispatch of the write, the answer of the write, the facts of a read, the facts of
 * the outer poll, the failure of the transport and the end of the request are events of
 * the same kind: they all enter the same transition, and there is no second place where
 * the state of an operation is decided.
 */
type OperationEvent =
  /** A write was sent for this operation. */
  | {
      readonly kind: "submit";
      readonly project_id: string;
      readonly job_id: string;
      readonly execution: ExecutionBinding | null;
      readonly attempt: number;
      readonly meta: Meta;
    }
  /** A fact about the Job arrived. */
  | { readonly kind: "fact"; readonly receipt: JobReceipt; readonly source: FactSource }
  /** The write did not reach the Host, or its answer did not confirm this operation. */
  | { readonly kind: "unknown_result"; readonly aborted: boolean }
  /** A read did not answer. */
  | { readonly kind: "read_failed" }
  /** The request ended without an answer of its own. */
  | { readonly kind: "end" };

/**
 * The notice that follows an event.
 *
 * A notice is only cleared by a fact that confirms the operation: the answer of the
 * write, a read that confirms the cancellation or a terminal state, or an outer
 * projection that carries a terminal state. A read that only says the Job is still
 * running says that the result of the operation is not known — it does not clear the
 * notice that says so. And a failure never walks a confirmed operation back into an
 * unknown one: the evidence only moves forward.
 */
const nextNotice = (record: JobRecord | undefined, event: OperationEvent): string | null => {
  const current = record?.notice ?? null;
  switch (event.kind) {
    case "submit":
      // A new attempt is in flight: the verdict of the attempt before it is stale.
      return null;
    case "fact": {
      if (event.source === "write") return null;
      if (event.source === "read") return factRank(event.receipt.state) >= 1 ? null : current;
      // An outer projection carries a terminal state or it carries nothing.
      return SETTLED_JOB_STATES.has(event.receipt.state) ? null : current;
    }
    case "unknown_result": {
      // A confirmed operation never regresses into an unknown one.
      if (record !== undefined && record.status === "answered") return current;
      return event.aborted ? ABORTED_NOTICE : UNVERIFIED_NOTICE;
    }
    case "read_failed":
      return current ?? READ_FAILED_NOTICE;
    case "end":
      return current;
  }
};

const DEFAULT_READ_BACK_ATTEMPTS = 4;
const DEFAULT_READ_BACK_DELAY_MS = 250;
/** The wall clock of the whole read-back: it bounds the delays and the reads together. */
const DEFAULT_READ_BACK_TIMEOUT_MS = 5000;

/**
 * The complete Workflow ExecutionBinding, written down.
 *
 * The binding is compared as a whole: another plan version, another step, another
 * workflow attempt or another authorization is not the binding this operation was made
 * against, and a receipt that carries no binding at all confirms nothing.
 */
const bindingKey = (execution: ExecutionBinding | null): string =>
  execution === null
    ? ""
    : JSON.stringify([
      execution.run_id,
      execution.plan_version,
      execution.step_id,
      execution.attempt,
      execution.input_digest,
      execution.run_scope_digest,
      execution.authorization_id,
    ]);

/** Are these two the same complete execution binding? */
const sameBinding = (left: ExecutionBinding | null, right: ExecutionBinding | null): boolean =>
  left === null || right === null
    ? left === right
    : bindingKey(left) === bindingKey(right);

/**
 * The identity of one user operation.
 *
 * It is what the operator acted on, as it was observed: the project, the Job and the
 * complete Workflow ExecutionBinding of that Job's reservation. The lease counter is
 * deliberately not part of it — the Host counts the leases it takes for a Job, and a
 * new lease of the same Job is still the same cancellation of the same Job, with the
 * same request identity.
 */
const operationKey = (
  project_id: string,
  job_id: string,
  execution: ExecutionBinding | null,
): string => JSON.stringify([project_id, job_id, bindingKey(execution)]);

/**
 * What this control knows about one Job of the current domain.
 *
 * The record outlives the observation instance: a Job whose cancellation was submitted
 * keeps its record — and its read-only reconciliation entry — while the workbench moves
 * on to another Job of the same project and Run. It does not outlive the domain: another
 * project or another Run is another world, and nothing learned there is a fact here.
 */
interface JobRecord {
  readonly project_id: string;
  readonly job_id: string;
  /** The complete Workflow ExecutionBinding this operation was made against. */
  readonly execution: ExecutionBinding | null;
  /**
   * The lease attempt of the latest trustworthy fact.
   *
   * This is the Job's own lease counter — how many times a lease was taken for it — and
   * not the workflow attempt of the binding. It only moves forward: a fact of an older
   * lease never speaks for the lease this record is about.
   */
  readonly attempt: number;
  /**
   * The state of the cancellation request this control submitted for this Job.
   *
   * `pending` is a write that is in flight, `unknown` is a write whose result was not
   * verified, and `answered` is an operation whose outcome is known: the Host answered
   * the write, or a trustworthy read confirmed the cancellation or a terminal state.
   * The operation may be sent again only while its state is `pending` or `unknown`.
   */
  readonly status: "pending" | "answered" | "unknown";
  /** The last receipt this control actually accepted for this Job. */
  readonly receipt: JobReceipt | null;
  /** The order in which the record was accepted: the newest accepted fact is the one that is kept. */
  readonly sequence: number;
  /** The request identity of the submitted cancellation: a retry of the same Job reuses it. */
  readonly meta: Meta | null;
  /**
   * The notice this operation shows.
   *
   * It belongs to the operation, not to the view: the notice is cleared by a fact that
   * confirms the operation and by nothing else, and a failure that arrives late never
   * replaces the notice of an operation that is already confirmed.
   */
  readonly notice: string | null;
}

/**
 * The name of a reconciliation entry.
 *
 * With one entry there is nothing to tell apart. With several, the operator has to be
 * able to say which Job a button reconciles: the name carries the Job, because the DOM
 * attribute alone is nothing a person can read. Two entries of the same Job can only
 * differ in their execution binding, so their workflow attempt is named as well — the
 * lease attempt of the Job is the other number and must not stand in for it.
 */
const reconciliationSuffix = (records: readonly JobRecord[], record: JobRecord): string => {
  if (records.length === 1) return "";
  const sameJob = records.filter((other) => other.job_id === record.job_id).length;
  const workflowAttempt = record.execution?.attempt;
  return sameJob > 1 && workflowAttempt !== undefined
    ? `（作业 ${record.job_id} · 第 ${workflowAttempt} 次执行）`
    : `（作业 ${record.job_id}）`;
};

/**
 * One observation instance.
 *
 * The scope says *what* is observed; the token says *which* observation this is. A token
 * is never reused: another project or another Run produces another token even though the
 * scope of the first and of the last one is the same string, so the answer of the world
 * that is gone can never be written into the world that is here.
 */
interface ObservationInstance {
  readonly token: object;
  readonly scope: string;
}

function createObservation(scope: string): ObservationInstance {
  return { token: {}, scope };
}

/**
 * The one read channel that may be in flight.
 *
 * A read owns its own controller, so the transport of a read that is given up on is
 * really aborted — the wait ends *and* the request is released. Only one channel exists
 * at a time: a newer read supersedes the older one and aborts its transport.
 *
 * The channel knows who owns it. The Job it is about and the hand that asked for it
 * are part of the channel, so that a read of one Job never takes the channel away
 * from the operator's own read of another Job.
 */
interface ReadChannel {
  readonly token: object;
  readonly controller: AbortController;
  /** The order in which this read was started: a newer read wins over an older one. */
  readonly sequence: number;
  /** The Job this read is about. */
  readonly job_id: string;
  /** The operator asked for this read by hand: it has priority over an automatic one. */
  readonly manual: boolean;
  /** Settles when this read is over, so a read that waited for it may go on. */
  readonly done: Promise<void>;
}

/**
 * One reconciliation operation.
 *
 * An operation is a whole reconciliation, not a single read: the automatic read-back
 * of every round, or one manual reconciliation. It owns a controller of its own, so
 * giving an operation up ends *all* of it at once — the delay before the next round
 * and the transport of the read that is in flight. A read that belongs to an operation
 * that was given up never speaks for the Job.
 */
interface ReadOperation {
  readonly token: object;
  readonly controller: AbortController;
  /** The Job this operation is about. */
  readonly job_id: string;
  /** The operator asked for this reconciliation by hand. */
  readonly manual: boolean;
  /** Removes the lifecycle listener this operation installed. */
  release(): void;
}

/**
 * Who owns a read.
 *
 * The Job the read is about, and the hand that asked for it. The Job is what keeps two
 * questions of the same world apart; the hand is what gives the operator's own read
 * priority over the read-back that the control starts by itself.
 */
interface ReadOwner {
  readonly job_id: string;
  readonly manual: boolean;
}

/** The reads this control is allowed to start. */
interface ReadRunner {
  /**
   * Begin an operation.
   *
   * A manual reconciliation takes the channel: the operation before it is given up
   * entirely — its waits end at once and the transport of its read is aborted. An
   * automatic read-back never takes a read of the operator away: it waits for it.
   */
  begin(owner: ReadOwner): ReadOperation;
  /**
   * Start a read inside an operation.
   *
   * A read of an operation that was given up is refused: it neither takes the channel
   * nor aborts the transport of the read that owns it now.
   */
  start(
    operation: ReadOperation,
    request: { readonly project_id: string; readonly job_id: string },
    timeoutMs: number,
  ): { readonly channel: ReadChannel; readonly promise: Promise<JobReceipt | null> };
  current(): ReadChannel | null;
}

/**
 * A wait that never outlives its observation.
 *
 * When the instance ends, the delay is over at once: an old observation does not keep a
 * timer alive in a new one.
 */
function waitFor(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * The bounded read-back of the terminal state.
 *
 * The Host's own producer settles the Job on its own cadence, so the control asks the
 * existing `job.read` a few times and stops. The whole read-back has a wall clock: when
 * it is spent, the known state is kept — the `cancel_requested` the Host already answered
 * with, or an explicit unknown when there was none. A read that is superseded by a newer
 * one — a manual reconciliation of the same Job, say — is abandoned instead of answered:
 * the newer read is the current fact.
 *
 * The read-back reads the Job of the operation: the project, the Job and the complete
 * binding the operation was made against. An answer that was refused never becomes the
 * subject of the read-back — the baseline of a read-back is the binding of the operation,
 * not the binding of the last answer that happened to arrive.
 *
 * The lease only moves forward inside one round as well: a fact of an older lease of the
 * same Job never overwrites the newer fact that the same round has already seen.
 *
 * The whole round operation belongs to one operation: when that operation is given up,
 * the delay before the next round ends at once and no further round is started. An
 * automatic read-back never comes back after a manual reconciliation took the channel.
 */
async function readBackTerminalState(
  runner: ReadRunner,
  operation: ReadOperation,
  subject: {
    readonly project_id: string;
    readonly job_id: string;
    readonly execution: ExecutionBinding | null;
    /** The fact the round starts from: the answer that was accepted, if there was one. */
    readonly receipt: JobReceipt | null;
  },
  options: {
    readonly attempts: number;
    readonly delayMs: number;
    readonly timeoutMs: number;
    readonly isCurrent: () => boolean;
  },
): Promise<{ readonly receipt: JobReceipt | null }> {
  let latest = subject.receipt;
  let latestAttempt = subject.receipt?.attempt ?? -1;
  const started = Date.now();
  for (let round = 0; round < options.attempts; round += 1) {
    if (latest !== null && SETTLED_JOB_STATES.has(latest.state)) break;
    if (!options.isCurrent() || operation.controller.signal.aborted) break;
    const remaining = options.timeoutMs - (Date.now() - started);
    if (remaining <= 0) break;
    if (round > 0 && options.delayMs > 0) {
      await waitFor(Math.min(options.delayMs, remaining), operation.controller.signal);
      if (!options.isCurrent() || operation.controller.signal.aborted) break;
    }
    const { channel, promise } = runner.start(
      operation,
      { project_id: subject.project_id, job_id: subject.job_id },
      options.timeoutMs - (Date.now() - started),
    );
    const read = await promise;
    // A newer read took the channel: this one no longer speaks for the Job.
    if (runner.current() !== channel) break;
    if (read === null) break;
    if (read.project_id !== subject.project_id || read.job_id !== subject.job_id) break;
    // A read of another execution binding is a fact about another reservation.
    if (!sameBinding(read.execution, subject.execution)) break;
    // The lease only moves forward: an older lease of the same Job does not overwrite
    // the newer fact this round has already seen.
    if (read.attempt < latestAttempt) continue;
    latest = read;
    latestAttempt = read.attempt;
  }
  return { receipt: latest };
}

/**
 * The terminal state the outer observation already carries for this Job.
 *
 * The workbench's own poll is a read-back of the same Job. When it carries a settled
 * state, that state is adopted under the Job's own identity: no new write, no new timer,
 * no new question. The identity is the complete execution binding, and the lease counter
 * of the outer observation must not be older than the one this subject is about.
 */
export function adoptSettledObservation(
  jobs: readonly JobReceipt[] | null,
  subject: JobReceipt | null,
): JobReceipt | null {
  if (jobs === null || subject === null) return null;
  for (const receipt of jobs) {
    if (receipt.project_id !== subject.project_id) continue;
    if (receipt.job_id !== subject.job_id) continue;
    if (!sameBinding(receipt.execution, subject.execution)) continue;
    if (receipt.attempt < subject.attempt) continue;
    if (!SETTLED_JOB_STATES.has(receipt.state)) continue;
    return receipt;
  }
  return null;
}

export function JobCancelControl(props: JobCancelControlProps) {
  const [reconciling, setReconciling] = useState(false);
  /** The bounded read-back of the terminal state is running. */
  const [reading, setReading] = useState(false);
  /** Only a re-render trigger: the facts themselves live in the refs below. */
  const [, setRevision] = useState(0);

  /** The mounted lifecycle: one controller per effect setup, never reused after a replay. */
  const lifecycleRef = useRef<{ token: object; controller: AbortController } | null>(null);
  /** The instance the visible state belongs to. */
  const instanceRef = useRef<ObservationInstance | null>(null);
  /** The one read channel that may be in flight: it knows which Job owns it. */
  const channelRef = useRef<ReadChannel | null>(null);
  /** The manual reconciliation that is in flight: the operator's own read. */
  const manualRef = useRef<ReadOperation | null>(null);
  /** The automatic read-back that is in flight: an operation owns all of its rounds. */
  const automaticRef = useRef<ReadOperation | null>(null);
  /** What this control proved about the Jobs of the current domain. */
  const recordsRef = useRef(new Map<string, JobRecord>());
  /** The operation this control last learned about. */
  const latestRef = useRef<string | null>(null);
  /** The order in which the operations were started. */
  const sequenceRef = useRef(0);
  /** The component is still mounted. */
  const alive = useRef(true);

  const candidate = selectCancellableJob(props.jobs, props.projectId, props.runId);
  /**
   * The domain: the outer project and Run.
   *
   * Another project or another Run is another world. The Job that was asked about there
   * is not a fact about this one, so neither its record nor its reconciliation entry
   * stays behind.
   */
  const domain = `${props.projectId}::${props.runId ?? ""}`;
  const domainRef = useRef(domain);
  if (domainRef.current !== domain) {
    domainRef.current = domain;
    recordsRef.current = new Map();
    latestRef.current = null;
  }
  /**
   * The scope of the observation.
   *
   * The scope is the world: the project and the Run. The lifecycle of the observation
   * belongs to that world and to nothing else — not to the Job that is asked about in
   * it. Another Job of the same Run is another question inside the same world: the
   * request that was sent for the first one is not aborted, and its reconciliation
   * entry stays. Another project or another Run is another world: the records of the old
   * one are dropped and every wait of the old observation ends.
   *
   * The lease attempt is deliberately not part of the scope either. A new lease of the
   * same Job is the same question — the same Job, the same complete binding, the same
   * operation — so it must not tear the observation apart, and the write that is in
   * flight must not be aborted by it.
   */
  const scope = domain;

  const [instance, setInstance] = useState<ObservationInstance>(() => createObservation(scope));
  let active = instance;
  if (instance.scope !== scope) {
    active = createObservation(scope);
    setInstance(active);
    setReconciling(false);
    setReading(false);
  }
  instanceRef.current = active;

  /**
   * The lifecycle of the mounted observation.
   *
   * The controller is created by the effect's own setup, so a replayed setup always
   * starts from a controller that was never aborted: the first click of a development
   * build carries a live signal. The cleanup ends the browser's waiting of the
   * observation it belongs to; it never revokes a cancellation that was submitted.
   */
  useEffect(() => {
    const controller = new AbortController();
    lifecycleRef.current = { token: instance.token, controller };
    return () => {
      controller.abort();
      if (lifecycleRef.current?.token === instance.token) lifecycleRef.current = null;
    };
  }, [instance]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  /** Is this still the observation the answer belongs to? */
  const isCurrent = (token: object): boolean =>
    alive.current && instanceRef.current?.token === token;

  /** Record a fact about a Job and let the view see it. */
  const remember = (key: string, record: JobRecord): void => {
    recordsRef.current.set(key, record);
    setRevision((value) => value + 1);
  };

  /**
   * The one state transition every event of an operation passes.
   *
   * An event is one of six things: the dispatch of the write, a fact about the Job, the
   * failure of the transport, the failure of a read, or the end of the request. They all
   * enter here, and the record of the operation is the only thing they change: what the
   * operation's own state becomes, whether a write is still offered for it and which
   * notice it shows are all derived from that record afterwards. There is no second
   * place where the state of an operation is decided, and no flag per callback.
   *
   * The refusals of a fact are the same for every source:
   *
   * - a receipt of another execution binding is a fact about another reservation, and it
   *   never becomes the baseline of this operation;
   * - an older lease of the same Job does not speak for the lease this operation is
   *   about;
   * - a state that was already proven for the current lease never regresses into a
   *   weaker one — a settled state stays settled, and a recorded cancellation is not
   *   walked back into "still running".
   *
   * The outer poll has the narrower voice of the sources: at the same lease it speaks
   * only when it is settled, because a projection is a snapshot and not the answer of an
   * operation. A lease that moved forward is a new lease: the projection of the new
   * lease is the current fact, and the terminal state of the lease before it does not
   * follow into it.
   *
   * The evidence only moves forward. A failure advances an operation that is not
   * confirmed yet into the unknown; an operation that is already confirmed keeps its
   * confirmed state and its notice, whatever arrives afterwards.
   */
  const advance = (key: string, event: OperationEvent, token: object): boolean => {
    if (!isCurrent(token)) return false;
    const record = recordsRef.current.get(key);
    if (event.kind === "submit") {
      const next: JobRecord = {
        project_id: record?.project_id ?? event.project_id,
        job_id: record?.job_id ?? event.job_id,
        execution: record?.execution ?? event.execution,
        // The lease attempt of the record only moves forward.
        attempt: record?.attempt ?? event.attempt,
        status: "pending",
        receipt: record?.receipt ?? null,
        sequence: (sequenceRef.current += 1),
        meta: event.meta,
        notice: nextNotice(record, event),
      };
      remember(key, next);
      latestRef.current = key;
      return true;
    }
    if (record === undefined) return false;
    if (event.kind === "fact") {
      const receipt = event.receipt;
      // The baseline of the operation is the binding the operation was made against: a
      // receipt of another binding never replaces it.
      const baseline = record.execution ?? receipt.execution;
      if (!sameBinding(baseline, receipt.execution)) return false;
      // An older lease of the same Job does not speak for the lease this operation is
      // about.
      if (receipt.attempt < record.attempt) return false;
      if (receipt.attempt === record.attempt) {
        if (event.source === "outer") {
          // At the same lease the outer poll speaks only when it is settled.
          if (!SETTLED_JOB_STATES.has(receipt.state)) return false;
          if (record.receipt !== null && SETTLED_JOB_STATES.has(record.receipt.state)) return false;
        } else if (
          record.receipt !== null
          && factRank(record.receipt.state) > factRank(receipt.state)
        ) {
          // A proven state of this lease never regresses into a weaker one.
          return false;
        }
      }
      const next: JobRecord = {
        // The record keeps the identity of the operation: the project, the Job and the
        // binding it was made against. The lease attempt is the latest trustworthy one —
        // the two are not the same field and one number must not stand in for the other.
        project_id: record.project_id,
        job_id: record.job_id,
        execution: record.execution,
        attempt: receipt.attempt,
        status: nextStatus(record, event),
        receipt,
        sequence: (sequenceRef.current += 1),
        meta: record.meta,
        notice: nextNotice(record, event),
      };
      remember(key, next);
      // The outer poll does not make its Job the subject of the control: the Job the
      // operator asked about stays the subject.
      if (event.source !== "outer") latestRef.current = key;
      return true;
    }
    if (event.kind === "unknown_result") {
      // The result of the operation is not known. A confirmed operation keeps its
      // confirmed state: a failure that arrives late does not walk it back.
      const next: JobRecord = {
        ...record,
        status: record.status === "answered" ? "answered" : "unknown",
        sequence: (sequenceRef.current += 1),
        notice: nextNotice(record, event),
      };
      remember(key, next);
      return true;
    }
    if (event.kind === "read_failed") {
      const next: JobRecord = {
        ...record,
        sequence: (sequenceRef.current += 1),
        notice: nextNotice(record, event),
      };
      remember(key, next);
      return true;
    }
    // The request ended without an answer of its own: an operation that is still
    // pending has no answer either.
    if (record.status !== "pending") return false;
    const next: JobRecord = {
      ...record,
      status: "unknown",
      sequence: (sequenceRef.current += 1),
      notice: nextNotice(record, event),
    };
    remember(key, next);
    return true;
  };

  /**
   * The state the outer observation carries stays with the Job it belongs to.
   *
   * The workbench's own poll is a read-back of the same Job. When it carries a state
   * for a Job this control holds a record of, that state is adopted under the Job's own
   * identity — the same project, the same Job and the same complete execution binding —
   * and it stays there: the outer list may be unavailable for a moment, and a terminal
   * state that was already known never regresses into the older `cancel_requested` that
   * came before it.
   *
   * The projection is judged by the same state machine as every other fact: at the same
   * lease it speaks only when it is settled, and a lease that moved forward is a new
   * lease whose projection is the current one — the terminal state of the lease before
   * it does not follow into it.
   */
  useEffect(() => {
    const jobs = props.jobs;
    if (jobs === null) return;
    const token = instanceRef.current?.token;
    if (token === undefined) return;
    for (const receipt of jobs) {
      const key = operationKey(receipt.project_id, receipt.job_id, receipt.execution);
      if (!recordsRef.current.has(key)) continue;
      advance(key, { kind: "fact", receipt, source: "outer" }, token);
    }
  }, [props.jobs]);

  /**
   * A new reconciliation operation, bound to the lifecycle of the observation.
   *
   * The operation knows which Job it is about and whether the operator asked for it by
   * hand. Its controller is created here, so an operation that was given up ends all of
   * itself at once: the delay before its next round and the transport of its read.
   */
  const createOperation = (owner: ReadOwner): ReadOperation => {
    const controller = new AbortController();
    const lifecycle = lifecycleRef.current;
    const forward = (): void => controller.abort();
    if (lifecycle !== null) {
      if (lifecycle.controller.signal.aborted) controller.abort();
      else lifecycle.controller.signal.addEventListener("abort", forward, { once: true });
    }
    return {
      token: {},
      controller,
      job_id: owner.job_id,
      manual: owner.manual,
      release: () => lifecycle?.controller.signal.removeEventListener("abort", forward),
    };
  };

  /**
   * The reads this control may start.
   *
   * Each read owns a controller of its own and aborts the transport when its deadline is
   * spent, when it is superseded, or when the observation ends. Only one channel exists
   * at a time, so a manual reconciliation takes over from the automatic read-back
   * instead of running beside it.
   *
   * The channel is owned: it knows the Job it reads and the hand that asked for it. A
   * manual reconciliation takes the channel from anything — it is the operator's own
   * read, and the newest reconciliation is the one that speaks. An automatic read-back
   * never takes it: it waits for the operator's read to be over, and it starts its own
   * read afterwards. One read at a time, and the operator's read is never interrupted
   * by a read-back that the control started by itself.
   *
   * A read belongs to an operation, and an operation belongs to one reconciliation. When
   * a newer operation of the same kind begins, the older one is given up entirely: its
   * delay before the next round ends at once, its read is aborted and settled, and a
   * round it had not started yet is never started. The automatic read-back therefore
   * cannot come back after a manual reconciliation took the channel, and it never takes
   * the channel back.
   */
  const runner: ReadRunner = {
    begin(owner) {
      if (owner.manual) {
        // The operator's own reconciliation takes the channel: the read-back that ran
        // by itself is given up entirely, and so is a previous manual reconciliation.
        for (const previous of [manualRef.current, automaticRef.current]) {
          if (previous === null) continue;
          previous.release();
          previous.controller.abort();
        }
        manualRef.current = null;
        automaticRef.current = null;
        const previousChannel = channelRef.current;
        if (previousChannel !== null) {
          previousChannel.controller.abort();
          channelRef.current = null;
        }
        const operation = createOperation(owner);
        manualRef.current = operation;
        return operation;
      }
      // The automatic read-back gives up the read-back that ran before it — one read at
      // a time — but it never takes the channel away from the operator's own read.
      const previousAutomatic = automaticRef.current;
      if (previousAutomatic !== null) {
        previousAutomatic.release();
        previousAutomatic.controller.abort();
        automaticRef.current = null;
      }
      const previousChannel = channelRef.current;
      const operatorOwnsChannel = previousChannel !== null && previousChannel.manual;
      if (previousChannel !== null && !operatorOwnsChannel) {
        previousChannel.controller.abort();
        channelRef.current = null;
      }
      const operation = createOperation(owner);
      automaticRef.current = operation;
      return operation;
    },
    start(operation, request, timeoutMs) {
      // The operation was given up: this read never speaks for the Job, and it does not
      // take the channel from the read that owns it now.
      const owns = operation.manual
        ? manualRef.current?.token === operation.token
        : automaticRef.current?.token === operation.token;
      if (!owns) {
        const controller = new AbortController();
        controller.abort();
        const channel: ReadChannel = {
          token: {},
          controller,
          sequence: 0,
          job_id: request.job_id,
          manual: operation.manual,
          done: Promise.resolve(),
        };
        return { channel, promise: Promise.resolve(null) };
      }
      const previous = channelRef.current;
      // The operator's own read keeps the channel: an automatic read waits for it
      // instead of interrupting it.
      const waits = previous !== null && previous.manual && !operation.manual;
      if (previous !== null && !waits) {
        previous.controller.abort();
        channelRef.current = null;
      }
      const controller = new AbortController();
      if (operation.controller.signal.aborted) controller.abort();
      const sequence = (sequenceRef.current += 1);
      let settle: () => void = () => {};
      const done = new Promise<void>((resolve) => { settle = resolve; });
      const channel: ReadChannel = {
        token: {},
        controller,
        sequence,
        job_id: request.job_id,
        manual: operation.manual,
        done,
      };
      const promise = new Promise<JobReceipt | null>((resolve) => {
        let settled = false;
        let abandon: (() => void) | null = null;
        const finish = (value: JobReceipt | null): void => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (abandon !== null) operation.controller.signal.removeEventListener("abort", abandon);
          resolve(value);
          // The read is over: the read that waited for it may go on.
          settle();
        };
        const timer = setTimeout(() => {
          // The deadline is spent: the wait ends and the transport is really aborted.
          controller.abort();
          finish(null);
        }, Math.max(0, timeoutMs));
        const port = props.cancel;
        if (port === undefined) {
          finish(null);
          return;
        }
        // The operation is given up: the wait ends at once and the transport is aborted.
        abandon = (): void => {
          controller.abort();
          finish(null);
        };
        operation.controller.signal.addEventListener("abort", abandon, { once: true });
        const beginRead = (): void => {
          if (settled) return;
          if (controller.signal.aborted) {
            finish(null);
            return;
          }
          // The channel is taken only if it is still free: another read may have taken
          // it while this one waited for the operator's read.
          const current = channelRef.current;
          if (current !== null && current !== previous) {
            finish(null);
            return;
          }
          channelRef.current = channel;
          port.read({
            project_id: request.project_id,
            job_id: request.job_id,
            signal: controller.signal,
          }).then(
            (value) => finish(value),
            () => {
              controller.abort();
              finish(null);
            },
          );
        };
        if (waits && previous !== null) {
          // The operator's read of this world keeps the channel: this read waits for it
          // instead of interrupting it.
          previous.done.then(beginRead);
        } else {
          beginRead();
        }
      });
      return { channel, promise };
    },
    current() {
      return channelRef.current;
    },
  };

  /** The operation this control is about: the one it last learned about. */
  const subjectKey = latestRef.current;
  const subjectRecord = subjectKey === null ? undefined : recordsRef.current.get(subjectKey);
  const subjectReceipt = subjectRecord?.receipt ?? null;
  const adopted = adoptSettledObservation(props.jobs, subjectReceipt ?? candidate);
  /**
   * The receipt that is shown.
   *
   * A terminal state that was proven for this attempt wins over everything: an earlier
   * `cancel_requested` never drags a settled Job back into "not settled". The outer
   * observation's own settled state is adopted under the Job's own identity.
   */
  const answered = subjectReceipt !== null && SETTLED_JOB_STATES.has(subjectReceipt.state)
    ? subjectReceipt
    : (adopted ?? subjectReceipt);
  const shown = answered ?? candidate;

  /**
   * The notice the control shows.
   *
   * It belongs to the operation that carries it, and the view shows the newest one: a
   * notice is cleared by a fact that confirms its own operation and by nothing else, so
   * the notice of an operation that is still unverified stays until that operation is
   * confirmed — and it never appears on an operation that is not the one it is about.
   */
  const notice = [...recordsRef.current.values()]
    .filter((record) => record.notice !== null)
    .sort((left, right) => right.sequence - left.sequence)[0]?.notice ?? null;

  /**
   * The Job a cancellation may be written for.
   *
   * It is the active Job of this domain, and only while this control has not already
   * got an answer for it: a Job that was answered is read back, never cancelled again.
   * The answer may come from the write itself or from a trustworthy read that confirmed
   * the cancellation — a Job whose cancellation is already recorded is not cancelled a
   * second time, whatever the outer projection still says about it.
   */
  const candidateKey = candidate === null
    ? null
    : operationKey(candidate.project_id, candidate.job_id, candidate.execution);
  const candidateRecord = candidateKey === null ? undefined : recordsRef.current.get(candidateKey);
  const candidateAnswered = candidateRecord !== undefined
    && (candidateRecord.status === "answered"
      || (candidateRecord.receipt !== null && SETTLED_JOB_STATES.has(candidateRecord.receipt.state)));
  const target = candidate !== null && !candidateAnswered ? candidate : null;
  /**
   * The write of this target is in flight.
   *
   * It is a fact of that operation and not of the view: another Job of the same Run is
   * another question, and its own write is not busy because of it.
   */
  const busy = candidateRecord !== undefined && candidateRecord.status === "pending";

  /**
   * The reconciliations this control may still perform.
   *
   * A Job whose cancellation was submitted keeps its read-only entry while the
   * workbench moves on to another Job: the active list dropping a Job says nothing
   * about its terminal state.
   */
  const reconciliations = [...recordsRef.current.values()]
    .filter((record) => record.meta !== null)
    .filter((record) => {
      if (record.receipt !== null && SETTLED_JOB_STATES.has(record.receipt.state)) return false;
      // The outer observation may already carry this Job's terminal state: the entry is
      // closed by that fact too, not only by a read of this control's own.
      return adoptSettledObservation(props.jobs, record.receipt) === null;
    });

  const requestCancel = async (): Promise<void> => {
    const current = instanceRef.current;
    if (current === null || !alive.current) return;
    if (target === null || target.execution === null || props.cancel === undefined) return;
    const lifecycle = lifecycleRef.current;
    if (lifecycle === null || lifecycle.token !== current.token) return;
    const key = operationKey(props.projectId, target.job_id, target.execution);
    const existing = recordsRef.current.get(key);
    // The write of this operation is already in flight: it is not sent a second time.
    if (existing !== undefined && existing.status === "pending") return;
    // The same declaration always reuses the same request identity, so an unknown result
    // is reconciled with the same key instead of issuing a second cancellation.
    const meta = existing?.meta ?? {
      idempotency_key: `ui-job-cancel-${crypto.randomUUID()}`,
      correlation_id: crypto.randomUUID(),
    };
    // The request is sent: the operation is pending until it has an answer of its own.
    advance(key, {
      kind: "submit",
      project_id: props.projectId,
      job_id: target.job_id,
      execution: target.execution,
      attempt: target.attempt,
      meta,
    }, current.token);
    try {
      const receipt = await props.cancel.cancel({
        project_id: props.projectId,
        job_id: target.job_id,
        execution: target.execution,
        meta,
        signal: lifecycle.controller.signal,
      });
      // The answer of the old observation never reaches the new one.
      if (!isCurrent(current.token)) return;
      // The Host's own answer is shown at once: the receipt is the fact, not a guess.
      // An answer that does not confirm this operation is not shown, and it does not
      // become the subject of the read-back either: the operation stays unknown, and
      // the read-back still reads the binding of the operation.
      const confirmed = advance(key, { kind: "fact", receipt, source: "write" }, current.token);
      if (!confirmed) {
        // The answer does not confirm this operation: its result is not known.
        advance(key, { kind: "unknown_result", aborted: false }, current.token);
      }
      // The Host's own producer settles the Job. The control asks the existing `job.read`
      // for the terminal state, bounded by a wall clock, and shows what the Host says.
      setReading(true);
      // The read-back is one operation: a manual reconciliation that takes the channel
      // gives this whole operation up, the delay before the next round included. An
      // automatic read-back never takes the channel away from the operator's own read:
      // it waits for that read to be over.
      const operation = runner.begin({ job_id: target.job_id, manual: false });
      const settled = await readBackTerminalState(runner, operation, {
        project_id: props.projectId,
        job_id: target.job_id,
        execution: target.execution,
        receipt: confirmed ? receipt : (recordsRef.current.get(key)?.receipt ?? null),
      }, {
        attempts: props.readBackAttempts ?? DEFAULT_READ_BACK_ATTEMPTS,
        delayMs: props.readBackDelayMs ?? DEFAULT_READ_BACK_DELAY_MS,
        timeoutMs: props.readBackTimeoutMs ?? DEFAULT_READ_BACK_TIMEOUT_MS,
        isCurrent: () => isCurrent(current.token),
      });
      if (!isCurrent(current.token)) return;
      if (settled.receipt !== null) {
        // The read-back is judged by the same transition as every other fact. A read
        // that only says the Job is still running leaves the result of the operation
        // unknown, and it leaves the notice that says so.
        advance(key, { kind: "fact", receipt: settled.receipt, source: "read" }, current.token);
      }
    } catch {
      if (!isCurrent(current.token)) return;
      // The transport did not answer: the result of the operation is not known, unless
      // it is already confirmed — a confirmed operation never regresses.
      advance(key, { kind: "unknown_result", aborted: lifecycle.controller.signal.aborted }, current.token);
    } finally {
      // The request ended: an operation that is still pending has no answer of its own.
      advance(key, { kind: "end" }, current.token);
      if (isCurrent(current.token)) setReading(false);
    }
  };

  /**
   * The independent reconciliation of the same Job.
   *
   * It reads the Job the cancellation was submitted for and it never writes: a second
   * `job.cancel` for the same declaration is not offered while a cancellation is pending
   * or after it was answered. The read takes the one channel from the automatic read-back
   * and aborts its transport.
   */
  const reconcile = async (record: JobRecord): Promise<void> => {
    const current = instanceRef.current;
    if (current === null) return;
    if (props.cancel === undefined) return;
    if (!alive.current) return;
    const key = operationKey(record.project_id, record.job_id, record.execution);
    setReconciling(true);
    try {
      // A manual reconciliation is a new operation: the automatic read-back of the same
      // Job is given up entirely, and it never takes the channel back. It is the
      // operator's own read, so it keeps the channel until it is over.
      const operation = runner.begin({ job_id: record.job_id, manual: true });
      const { channel, promise } = runner.start(
        operation,
        { project_id: record.project_id, job_id: record.job_id },
        props.readBackTimeoutMs ?? DEFAULT_READ_BACK_TIMEOUT_MS,
      );
      const read = await promise;
      // A newer read took the channel: this one no longer speaks for the Job.
      if (runner.current() !== channel) return;
      if (!isCurrent(current.token)) return;
      if (read === null) {
        // The read did not answer: the operation keeps what it knows, and the notice
        // says that the read may be repeated.
        advance(key, { kind: "read_failed" }, current.token);
        return;
      }
      if (read.project_id !== record.project_id || read.job_id !== record.job_id) return;
      // A read of another execution binding is a fact about another reservation.
      if (!sameBinding(read.execution, record.execution)) return;
      // The read is judged by the same transition as every other fact: a read that
      // confirms the cancellation or a terminal state settles the operation, and a read
      // that only says the Job is still running leaves its result unknown — and it
      // leaves the notice that says so.
      advance(key, { kind: "fact", receipt: read, source: "read" }, current.token);
    } catch {
      if (!isCurrent(current.token)) return;
      advance(key, { kind: "read_failed" }, current.token);
    } finally {
      if (isCurrent(current.token)) setReconciling(false);
    }
  };

  if (props.cancel === undefined) return null;

  return (
    <section className="m5-section" aria-label="当前作业" data-nl-job-cancel={target === null ? "none" : "available"}>
      <h3>当前作业</h3>
      {props.jobs === null ? (
        <p>未读回作业事实，状态未知。</p>
      ) : shown === null ? (
        <p>本次制作没有可取消的活动作业。</p>
      ) : (
        <p data-nl-job-fact="state">
          作业 {shown.job_id} · 第 {shown.attempt} 次尝试 · {describeJobState(shown.state)}
        </p>
      )}
      {answered === null ? null : (
        <p role="status" data-nl-job-answer="state">
          Host 对取消请求的答复：{describeJobState(answered.state)}
        </p>
      )}
      {reading ? (
        <p className="nl-muted" data-nl-job-reading="true">正在读回该作业的终态…</p>
      ) : null}
      {props.unavailable === true ? (
        <p className="nl-muted">当前连接未确认，不提供取消。</p>
      ) : (
        <>
          {target === null || props.jobs === null ? null : (
            <button type="button" disabled={busy} onClick={() => void requestCancel()}>
              {busy ? "正在记录取消…" : "取消当前作业"}
            </button>
          )}
          {reconciliations.length === 0 || props.jobs === null ? null : reconciliations.map((record) => {
            const suffix = reconciliationSuffix(reconciliations, record);
            return (
              <button
                key={operationKey(record.project_id, record.job_id, record.execution)}
                type="button"
                data-nl-job-reconcile="read"
                data-nl-job-id={record.job_id}
                disabled={reconciling}
                onClick={() => void reconcile(record)}
              >
                {`${reconciling ? "正在对账…" : "对账该作业状态"}${suffix}`}
              </button>
            );
          })}
        </>
      )}
      {notice ? <p role="status">{notice}</p> : null}
    </section>
  );
}
