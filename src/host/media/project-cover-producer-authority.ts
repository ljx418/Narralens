import type { ExecutionBinding } from '../../contracts/agent-driven-types.js';
import { ProductError } from '../creative/trusted-context.js';
import type { ProductTransaction } from '../creative/product-repository.js';
import {
  A_DISPATCHABLE_ATTEMPT_STATES,
  A_DISPATCHABLE_RUN_STATES,
  guardExecution,
  readGuardFacts,
} from '../creative/execution-guard.js';
import type { JobRecord } from '../persistent-job-store.js';
import type { TaskReservation } from '../agent-driven/created-task-store.js';

/**
 * THE COVER PRODUCER'S OWN AUTHORITY (NL-010 封面 lane, MAIN 裁定 R7).
 *
 * 这一层是 **Host 私有**的**核验**：它在**调用者已经持有的那一笔写事务里**，核对这个
 * 封面生产者**自己**的身份。它不写任何行、不开事务、不开路由，也**不**生产媒体。
 *
 * **它核的是十件事实**，而且每一件都由**既有权威**读出来，而不是由裸行读出来：
 *
 * 1. **预留输入**（`CreatedTaskStore.read`）：生产者真正预留的那一笔任务输入——它的
 *    `execution` 必须**就是**调用者交来的那个 `execution`（Run、plan、step、attempt、
 *    input、scope、授权），它的属主必须是那个 principal。
 * 2. **真实 Job**（`PersistentJobStore.record`）：那一笔 Job 必须在**这个项目**名下、
 *    必须是 **running**。它与预留输入的绑定是**任务存储自己的**不变量（预留时写入、
 *    回执里带着同一个 `job_id`，读取时再核一次），本层不重复推导它。
 * 3. **当前 running 借用的 lease**（`PersistentJobStore.holdsLease` + Job 行自己的
 *    owner/attempt）：租约必须**此刻**仍由这个 owner 持有、且是**这一次的 attempt**。
 * 4. **owner**：租约的 owner 与作业的 owner 必须是**同一个字符串**。
 * 5. **attempt**（`readGuardFacts`）：durable 的 step attempt 必须就是这个 step 的
 *    **当前** attempt，它的 input digest 与 grant 必须与 binding 一致。
 * 6. **Run**（`readGuardFacts`）：Run 必须是可派发的，它自己的 scope digest 必须就是
 *    binding 的 scope digest。
 * 7. **live grant**（`readGuardFacts`）：授权必须是 **active**、必须是**这个 binding 的**
 *    授权、必须属于**同一个 scope**、必须由**同一个 principal** 持有，且它的签发与
 *    失效时刻必须落在**现在**之内。
 *
 * **为什么不在这里查 stage/action**：这一层**不**自己写一张阶段/动作表。封面的
 * 生产派发走的是**通用守卫**自己的那一张（`A_STAGE_ACTIONS.cover` 收
 * `change.prepare`），所以这一层**调用**那个守卫、**不改**它：动作的准入、授权范围、
 * 前置门与 attempt 的身份都由**它**回答，而不是由这里再抄一份。
 *
 * **但那个阶段不是调用者说的**：这一层交给守卫的阶段是**已裁定的封面阶段**
 * （`COVER_PRODUCER_STAGE_ID`），**不是** `binding.step_id`。通用守卫的阶段表对
 * `sample`、`first_chapter`、`chapters` **也**收 `change.prepare`，所以一个**普通**
 * 生产的 Job（它的 durable attempt 属于那些阶段之一）本来就能满足上面那十件事实：
 * 十件事实核的是「这一笔执行是谁」，**没有**核「这一笔执行是不是封面候选生产」。
 * 阶段冻成封面阶段之后，守卫自己的那一条（「效果阶段必须就是 durable attempt 的
 * 阶段」）才把普通生产挡在外面：**这个 Job 属于封面候选生产**，而不是「调用者说
 * 它属于」。这一层因此仍然**不新增**一个码，也**不再抄**一张表。
 *
 * **它现在多核三件事实**（这一层的第一版没有核）：
 *
 * 8. **当前的计划版本**：binding 的 `plan_version` 必须是这个 Run **此刻**的计划版本。
 *    durable attempt 是按 `plan_version` 选的，所以一个还停在上一个计划版本的 binding
 *    会挑到**别的** attempt；这一层在这里就拒绝，而不是等到后面某个诊断上。
 * 9. **持久化的 `step_attempt.job_id`**（worker 自己的规则）：那一条 durable attempt
 *    必须**带着这个 Job**。worker 的语义是「这条 attempt 是我的」（`assertWorker`），
 *    这一层用**同一条规则、同一张 durable 行**：owner 与 attempt 说得对，而 durable
 *    attempt 上写的是**别的** Job 时，这一层拒绝。
 * 10. **活的 `change.prepare` 权威**：这一层把这一笔派发交给**通用守卫**，用封面对
 *     真实使用的那个动作（`change.prepare`）**和已裁定的封面阶段**。范围里没有这个
 *     动作、阶段不收这个动作、前置门没接受、授权不是活的、attempt 不是当前可派发的
 *     那一个——都由**守卫自己**回答，码也由它自己的词汇给出；而**不是**封面阶段的
 *     那一笔 attempt（普通生产）由守卫自己回答「效果阶段与 durable attempt 的阶段
 *     不符」。
 *
 * 通用守卫**不被改动**：这一层只是**调用**它。生产接线（把封面的任务派发接进通用
 * 任务门）仍然是**下一票**的事：通用任务门现在按 `kind` 推导动作
 * （`assemble_draft ⇒ clip.prepare`），封面要的是 `change.prepare`。
 *
 * **写锁**：调用者必须**已经**持有那一笔写事务（`BEGIN IMMEDIATE`）。Job 与任务行在
 * **同一条连接**上（同一个 `RevisionStore`），所以这里读到的 Job 行、租约与 attempt
 * 都是**那把锁里**的事实。拒绝发生在任何写入之前，所以一次拒绝**零写**。
 *
 * **码**：全部取自既有的公开词汇（`NOT_FOUND`、`REVISION_CONFLICT`、`RUN_SCOPE_REQUIRED`、
 * `RUN_PLAN_STALE`、`RUN_GATE_BLOCKED`、`UNAUTHORIZED`），**不新增任何一个码**。
 */

/**
 * THE COVER PRODUCER'S OWN STAGE.
 *
 * The cover is produced by the COVER stage, and that is adjudicated (MAIN 裁定): it is
 * not something the caller gets to say. The shared guard admits `change.prepare` at
 * the ordinary stages as well (`sample`, `first_chapter`, `chapters`), so a stage
 * taken from the caller's binding would let an ordinary production Job through this
 * verifier — its ten facts would all hold, because they prove *which execution* this
 * is and not *that this execution is a cover candidate production*.
 *
 * The stage of the effect is therefore THIS constant. The guard's own rule — the
 * effect's stage must be the durable attempt's stage — is what then refuses an
 * attempt that is not the cover stage's, in the guard's own vocabulary.
 */
export const COVER_PRODUCER_STAGE_ID = 'cover';

/** The lease a running producer holds. */
export interface CoverProducerLease {
  /** The owner of the lease: the identity that borrowed the Job. */
  readonly owner: string;
  /** The attempt of the Job the lease was taken for. */
  readonly attempt: number;
}

/**
 * THE JOB AUTHORITY: the real one, not a row read.
 *
 * `PersistentJobStore` is the authority of the Job rows and of the leases. It is over
 * the **same** `RevisionStore` connection as the caller's transaction, so a read here
 * happens inside the caller's write lock.
 */
export interface CoverProducerJobAuthority {
  /** The full record of the Job, lease owner and attempt included. */
  record(jobId: string): JobRecord | undefined;
  /** Whether this owner still holds this lease for this attempt. */
  holdsLease(jobId: string, identity: CoverProducerLease, now?: Date): boolean;
}

/**
 * THE TASK AUTHORITY: the reserved input of the producer.
 *
 * `CreatedTaskStore.read` re-derives the request from the immutable reserved row and
 * re-checks its digest, so the request it returns is the reserved input itself.
 */
export interface CoverProducerTaskAuthority {
  read(jobId: string, principalId: string): TaskReservation;
}

/** What the producer proved about itself. */
export interface CoverProducerAuthority {
  readonly project_id: string;
  readonly job_id: string;
  readonly run_id: string;
  readonly step_id: string;
  readonly attempt: number;
  readonly lease_owner: string;
  readonly lease_attempt: number;
  readonly input_digest: string;
  readonly grant_id: string;
  readonly principal_id: string;
}

/**
 * Verify the cover producer's own authority, inside the caller's write transaction.
 *
 * The order is the order of the facts: the RESERVED INPUT first (it names the
 * execution), then the JOB (it is the running one), then the LEASE (it is the current
 * borrow), then the RUN, the ATTEMPT and the GRANT (the workflow authority's own
 * facts).
 *
 * Every refusal happens before a single row is written.
 */
export function verifyCoverProducerAuthority(input: {
  /** The caller's own write transaction. The caller already holds the write lock. */
  readonly tx: ProductTransaction;
  /** The real Job authority. */
  readonly jobs: CoverProducerJobAuthority;
  /** The real task authority: the reserved input. */
  readonly tasks: CoverProducerTaskAuthority;
  /** The execution the cover is produced under. */
  readonly binding: ExecutionBinding;
  readonly project_id: string;
  readonly job_id: string;
  /** The lease the producer holds. */
  readonly lease: CoverProducerLease;
  readonly principal_id: string;
  /** The clock of the workflow authority, in epoch seconds. */
  readonly now_epoch_seconds?: number;
  /** The clock of the lease. */
  readonly now?: () => Date;
}): CoverProducerAuthority {
  const binding = input.binding;
  const projectId = input.project_id;
  const jobId = input.job_id;
  const lease = input.lease;
  const principalId = input.principal_id;
  if (!binding || typeof binding !== 'object' || typeof binding.run_id !== 'string' || binding.run_id.length === 0
    || typeof binding.step_id !== 'string' || binding.step_id.length === 0
    || !Number.isSafeInteger(binding.attempt) || binding.attempt < 1
    || typeof binding.input_digest !== 'string' || binding.input_digest.length === 0
    || typeof binding.run_scope_digest !== 'string' || binding.run_scope_digest.length === 0
    || typeof binding.authorization_id !== 'string' || binding.authorization_id.length === 0) {
    throw new ProductError('INVALID_REQUEST', 'The cover producer names no execution.');
  }
  if (typeof projectId !== 'string' || projectId.length === 0
    || typeof jobId !== 'string' || jobId.length === 0
    || typeof principalId !== 'string' || principalId.length === 0) {
    throw new ProductError('INVALID_REQUEST', 'The cover producer names no job.');
  }
  if (!lease || typeof lease.owner !== 'string' || lease.owner.length === 0
    || !Number.isSafeInteger(lease.attempt) || lease.attempt < 1) {
    throw new ProductError('INVALID_REQUEST', 'The cover producer names no lease.');
  }

  // 1. THE RESERVED INPUT. The task store's own read re-derives the request from the
  //    immutable reserved row; the execution it carries must be THIS execution.
  let task: TaskReservation;
  try {
    task = input.tasks.read(jobId, principalId);
  } catch (error) {
    if (error instanceof ProductError) throw error;
    throw new ProductError('NOT_FOUND', 'The cover producer task is unavailable.', {
      details: { reason: error instanceof Error ? error.message : 'unknown' },
    });
  }
  const reserved = task.request.execution;
  if (task.request.project_id !== projectId
    || reserved.run_id !== binding.run_id
    || reserved.plan_version !== binding.plan_version
    || reserved.step_id !== binding.step_id
    || reserved.attempt !== binding.attempt
    || reserved.input_digest !== binding.input_digest
    || reserved.run_scope_digest !== binding.run_scope_digest
    || reserved.authorization_id !== binding.authorization_id) {
    throw new ProductError('RUN_PLAN_STALE', 'The cover producer task is another execution.');
  }

  // 2. THE REAL JOB. It is the running one, of this project, and it carries the
  //    digest of the reserved input.
  const job: JobRecord | undefined = input.jobs.record(jobId);
  if (job === undefined) {
    throw new ProductError('NOT_FOUND', 'The cover producer job is unavailable.');
  }
  if (job.project_id !== projectId) {
    throw new ProductError('REVISION_CONFLICT', 'The cover producer job belongs to another project.');
  }
  if (job.state !== 'running') {
    throw new ProductError('REVISION_CONFLICT', 'The cover producer job is not running.');
  }
  // 3. AND 4. THE LEASE AND ITS OWNER: the job's own lease owner and attempt are the
  //    ones the caller claims.
  if (job.lease_owner !== lease.owner || job.attempt !== lease.attempt) {
    throw new ProductError('REVISION_CONFLICT', 'The cover producer does not own the running lease.');
  }
  // 5. THE CURRENT BORROW: the lease is still held, right now, by this owner, for this
  //    attempt. This is the Job authority's own answer, not an inference from a row.
  const now = input.now ? input.now() : new Date();
  if (!input.jobs.holdsLease(jobId, lease, now)) {
    throw new ProductError('REVISION_CONFLICT', 'The cover producer does not hold the running lease.');
  }

  // 6. THE RUN, THE ATTEMPT AND THE LIVE GRANT: the workflow authority's own facts,
  //    read here, in this transaction.
  const nowEpoch = input.now_epoch_seconds ?? Math.floor(now.getTime() / 1000);
  const facts = readGuardFacts(input.tx, projectId, binding, principalId, nowEpoch);
  if (facts.run.run_id !== binding.run_id) {
    throw new ProductError('RUN_PLAN_STALE', 'The cover producer is another run.');
  }
  // 8. THE CURRENT PLAN VERSION. The durable attempt is chosen by the run's CURRENT
  //    plan version, so a binding that still names an older one would be answered by
  //    another attempt. The run's own current plan version is the one fact that says
  //    which attempt is meant, and the binding has to be that one.
  if (facts.run.current_plan_version !== binding.plan_version) {
    throw new ProductError('RUN_PLAN_STALE', 'The run moved on since this binding was made');
  }
  if (!A_DISPATCHABLE_RUN_STATES.includes(facts.run.state)) {
    throw new ProductError('RUN_GATE_BLOCKED', 'The run is not dispatchable.');
  }
  if (facts.run.run_scope_digest !== binding.run_scope_digest) {
    throw new ProductError('RUN_SCOPE_REQUIRED', 'The cover producer is another run scope.');
  }
  const grant = facts.grant;
  if (grant === null || grant === undefined) {
    throw new ProductError('RUN_SCOPE_REQUIRED', 'The run has no authorization for this effect');
  }
  if (grant.grant_id !== binding.authorization_id) {
    throw new ProductError('RUN_SCOPE_REQUIRED', 'The binding names another authorization');
  }
  if (grant.run_scope_digest !== facts.run.run_scope_digest) {
    throw new ProductError('RUN_SCOPE_REQUIRED', 'The authorization belongs to a different scope');
  }
  if (grant.state !== 'active') {
    throw new ProductError('RUN_SCOPE_REQUIRED', 'The authorization is not active');
  }
  if (!Number.isSafeInteger(grant.issued_at) || grant.issued_at > nowEpoch || grant.issued_at >= grant.expires_at) {
    throw new ProductError('RUN_SCOPE_REQUIRED', 'The authorization is not yet valid or lacks its issuance facts');
  }
  if (nowEpoch >= grant.expires_at) {
    throw new ProductError('RUN_SCOPE_REQUIRED', 'The authorization has expired');
  }
  if (grant.principal_id !== principalId) {
    throw new ProductError('UNAUTHORIZED', 'The authorization belongs to another principal');
  }
  const attempt = facts.attempt;
  if (attempt === null || attempt === undefined) {
    throw new ProductError('RUN_PLAN_STALE', 'The step has no durable attempt to continue');
  }
  if (attempt.step_id !== binding.step_id) {
    throw new ProductError('RUN_PLAN_STALE', 'The binding names another step');
  }
  if (attempt.attempt !== binding.attempt) {
    throw new ProductError('RUN_PLAN_STALE', 'The attempt is not the current attempt of this step');
  }
  if (attempt.input_digest !== binding.input_digest) {
    throw new ProductError('RUN_PLAN_STALE', 'The attempt was made against another input');
  }
  if (attempt.grant_id !== binding.authorization_id) {
    throw new ProductError('RUN_SCOPE_REQUIRED', 'The attempt was made under another authorization');
  }
  if (!A_DISPATCHABLE_ATTEMPT_STATES.includes(attempt.state)) {
    throw new ProductError('RUN_PLAN_STALE', 'The attempt is over');
  }

  // 9. THE DURABLE ATTEMPT IS THIS PRODUCER'S. This is the WORKER's own rule, read
  //    from the same durable row the worker reads: the step attempt of this step and
  //    this attempt must exist and must carry THIS job. An owner, a lease and an
  //    attempt number that all agree are not enough: the durable attempt is what the
  //    workflow will settle, and it has to be bound to this Job.
  const durable = input.tx.get('step_attempt', {
    project_id: projectId,
    run_id: binding.run_id,
    plan_version: binding.plan_version,
    step_id: binding.step_id,
    attempt: binding.attempt,
  });
  if (durable === null || durable === undefined) {
    throw new ProductError('RUN_PLAN_STALE', 'The cover producer has no durable step attempt');
  }
  if (durable.job_id !== jobId) {
    throw new ProductError('RUN_PLAN_STALE', 'The cover producer does not own the durable step job');
  }

  // 10. THE LIVE `change.prepare` AUTHORITY. The cover is produced by a live
  //     `change.prepare` effect, and that effect is answered by the SHARED guard:
  //     the action has to be inside the authorized scope, the stage has to admit it,
  //     its predecessor gates have to be accepted, the grant has to be live and the
  //     attempt has to be the current dispatchable one. The guard is CALLED here, not
  //     copied and not changed: its own vocabulary answers.
  //
  //     THE STAGE IS THE ADJUDICATED COVER STAGE, NOT THE CALLER'S. The stage the
  //     guard answers for is `COVER_PRODUCER_STAGE_ID`; the caller's binding cannot
  //     move it to an ordinary stage, where the shared table admits `change.prepare`
  //     too. The guard's own rule — the effect's stage must be the durable attempt's
  //     stage — is what refuses an ordinary production Job here.
  guardExecution(binding, { kind: 'action', action: 'change.prepare', stage_id: COVER_PRODUCER_STAGE_ID }, facts);

  return {
    project_id: projectId,
    job_id: jobId,
    run_id: binding.run_id,
    step_id: binding.step_id,
    attempt: binding.attempt,
    lease_owner: lease.owner,
    lease_attempt: lease.attempt,
    input_digest: binding.input_digest,
    grant_id: binding.authorization_id,
    principal_id: principalId,
  };
}
