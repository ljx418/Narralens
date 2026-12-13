# NL-011-B2 · 取消的四项独审要求 — 实施报告

- 票：`task_d790294ada93` / 派单 `ctx_32593f9c7406` / 终端 `term_56f7f77a0a09d4f6ea2425530317af55`
- 工作树：`Narralens-agents/main-integration`，分支 `agent-driven/main-a-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`
- 范围：只做 `job.cancel` 相关分支。`creation-application.ts` 的 delivery 分支未碰（另有人负责）；A2 交付的 Job/Revision Store 未改，只复用既有 CAS；没有第二个定时器；没有重渲染。
- 声明：本报告是**实施者自述**，不是独立外审，也不构成任何阶段的全阶段 PASS。独审报告 `NL011_CANCEL_INDEPENDENT_REVIEW.md` 在本工作树中不存在（它在 canonical 检出里），本轮**没有读到它**；下面是按任务书正文列出的四项执行的结果。

---

## 0. 四项要求 → 本轮落点一览

| # | 要求 | 落点 | 证据 |
| --- | --- | --- | --- |
| 1 | 预览取消在 **Job 权威处**校验「绑定项目 == 作业项目」；同 owner 跨项目也拒绝，且**零状态变化** | `creation-application.ts` 的 `job.cancel`：在预览分支**之前**、任何写入之前，读 `jobs.get(input.job_id)` 并比 `job.project_id` | 用例 1（真 Gateway；项目 B 由**同一个 owner** 走真实 intake→decision→create 建出） |
| 2 | 无租约的排队预览取消由**既有 producer** 收敛终态（**不得另增定时器**） | `created-preview-worker.ts`：同一个 `setInterval` 的 `drain()` 里调用新增的 `#settleCancelledPreviews()`（`drain` 第 186 行；方法第 121–142 行） | 用例 2（真 Gateway 取消 → 真预览 producer 收敛 → 既有 `job.read` 读回） |
| 3 | 从未领取且无副作用证据的排队**正式导出**取消 → `cancelled`；已开始且效果未知 → 保留 `attention` | `created-task-store.ts` 的 `reapExpired`：`render_snapshot` 分支最前面加「从未领取」分支（297–306 行）；已开始分支**原样保留** `attention` / `RENDER_INTERRUPTED_RECONCILIATION_REQUIRED` | 用例 3（从未领取→`cancelled`）、用例 4（已开始→`attention`） |
| 4 | 切换项目/run/job/尝试时**不继承 busy**；旧响应**不污染**新界面；用**既有 `job.read`** 有界读回终态并清理 | `src/app/observation/JobCancelControl.tsx`：scope = `project:run:job:attempt`；scope 变化即清 `answer/message/busy/pending/key`；`pending` 是 scope 字符串而非布尔；响应回来时 `identity.current !== current` 即丢弃；`readBackTerminalState()` 用既有 `job.read` 有界读回（默认 4 次 / 250ms） | `tests/app/JobCancelControl.test.tsx` 新增 5 个控件用例 + 1 个 port 用例 |

---

## 1. 改动（逐处）

### 1.1 `src/host/agent-driven/creation-application.ts`（第 377–400 行的 `job.cancel`）

本轮只动这一段；该文件的其它未提交改动（交付附件、研究 intake 能力等）**不是本票的**，未读写。

```ts
   'job.cancel':async(input,principal)=>{
    if(principal.channel==='native_bridge')throw new AgentRouteError('ORIGIN_REJECTED');
    if(!this.#tasks)throw new AgentRouteError('CAPABILITY_UNAVAILABLE');
    if(!this.creation.ownsProject(input.project_id,principal.principal_id))throw new AgentRouteError('NOT_FOUND');
+   const jobs=host.jobs instanceof PersistentJobStore?host.jobs:new PersistentJobStore(host.revisions);
+   // The Job authority decides which project a Job belongs to. A Job of another project
+   // is not this project's Job - not even when the same owner owns both - so the
+   // refusal happens here, before anything is written and before any state changes.
+   const job=jobs.get(input.job_id);
+   if(!job||job.project_id!==input.project_id)throw new AgentRouteError('NOT_FOUND');
    const previewExecution=this.#previews?.execution(input.job_id,principal.principal_id);
    if(previewExecution){
     if(canonicalDigest(previewExecution)!==canonicalDigest(input.execution))throw new AgentRouteError('RUN_SCOPE_REQUIRED');
-    const jobs=host.jobs instanceof PersistentJobStore?host.jobs:new PersistentJobStore(host.revisions);
     jobs.requestCancel(input.job_id);
     return this.#previews!.receipt(input.job_id,principal.principal_id)!;
    }
```

要点：

- 校验点搬到了 **Job 权威**（`PersistentJobStore.get` 返回的 `project_id`），而不是「同一个 owner 是不是也拥有另一个项目」。owner 相同不再构成放行理由。
- 拒绝发生在 `requestCancel` **之前**，因此跨项目取消**零状态变化**：不改 `state`、不改 `attempt`/`lease_owner`、不追加 `job_event`。
- 只把同一个 `jobs` 句柄上提，两处分支共用；没有新增状态机、没有新增 CAS、没有新增写。

### 1.2 `src/host/agent-driven/created-preview-worker.ts`

本轮只动两处；该文件里 `researchEnabled` / `template_id` / `chapters` 的未提交改动**不是本票的**。

```ts
+ /** NL-011-B2 · a cancelled preview converges in the producer that already owns it.
+  *
+  * A preview that was cancelled while it was still queued was never claimed: no
+  * renderer ever ran, so there is nothing to reconcile and the Job may end
+  * `cancelled`. A preview that was already started may have left a renderer behind,
+  * so it keeps the `attention` an interrupted preview always needed. No second timer
+  * is added: this runs inside the drain that already pumps this producer. */
+ #settleCancelledPreviews():void{
+  const rows=this.#db.prepare(`SELECT p.job_id,j.attempt,j.lease_expires_at FROM created_preview_input p JOIN job j ON j.job_id=p.job_id
+   WHERE j.state='cancel_requested' AND j.lease_owner IS NULL`).all();
+  for(const row of rows){
+   const job_id=String(row.job_id),attempt=Number(row.attempt),at=new Date().toISOString();
+   const expiry=row.lease_expires_at===null?null:Number(row.lease_expires_at);
+   this.o.revisions.atomic(()=>{
+    if(attempt===0){
+     // Never claimed: the existing unowned-cancellation CAS settles it as cancelled.
+     if(this.o.revisions.completeUnownedCancellation(job_id,attempt,expiry,new Date(at)))
+       this.o.revisions.appendJobEvent(job_id,'cancelled',at,{message:'Queued preview cancelled before it was claimed'},true);
+     return;
+    }
+    // It ran before: the renderer may have left something behind, so it keeps the
+    // reconciliation an interrupted preview always needed.
+    const changed=this.#db.prepare(`UPDATE job SET state='attention',terminal_reason='PREVIEW_INTERRUPTED_RECONCILIATION_REQUIRED',
+     lease_owner=NULL,lease_expires_at=NULL,updated_at=? WHERE job_id=? AND state='cancel_requested' AND lease_owner IS NULL AND attempt=?`)
+     .run(at,job_id,attempt);
+    if(changed.changes)this.o.revisions.appendJobEvent(job_id,'attention',at,{message:'Cancelled preview was already started; renderer reconciliation required'},true);
+   });
+  }
+ }
```

```ts
    // A cancelled preview that holds no lease has to reach a terminal state in this
    // same producer cycle: one that was never claimed has nothing to reconcile, and
    // one that was started keeps the renderer reconciliation it always needed.
+   this.#settleCancelledPreviews();
```

要点：

- **没有第二个定时器**：收敛发生在既有的 `drain()` 里（同一个 `setInterval`，`pollMs` 由 fixture 给成 10ms，生产是 250ms）。
- 从未领取（`attempt===0` 且 `lease_owner IS NULL`）用**既有的** `completeUnownedCancellation` CAS 落 `cancelled`；已开始（`attempt>0`）保持 `attention` 与 `PREVIEW_INTERRUPTED_RECONCILIATION_REQUIRED` —— 效果未知的渲染结果仍要人工核对。

### 1.3 `src/host/agent-driven/created-task-store.ts`（`reapExpired`，第 296–306 行）

```ts
       if(task.request.kind==='render_snapshot'){
+        // A renderer that never ran cannot have left anything behind. NL-011-B2: a Job
+        // that was never claimed has no side effect to reconcile, so a cancellation of
+        // it ends `cancelled` - the unowned-cancellation CAS, not an assumption.
+        if(job.attempt===0&&job.lease_owner===null){
+          const cancelled=this.revisions.completeUnownedCancellation(job.job_id,job.attempt,job.lease_expires_at,at);
+          if(!cancelled)return;
+          this.#hook(db=>settle(db,task,'cancelled',at));
+          this.revisions.appendJobEvent(job.job_id,'cancelled',at.toISOString(),{message:'Cancelled export was never claimed; no renderer was started'},true);
+          count++;return;
+        }
```

要点：

- 「从未领取」由 `attempt===0 && lease_owner===null` **证明**（不是假设），用同一套 CAS（`completeUnownedCancellation`），与预览侧同一把尺子。
- 「已开始」的分支**一字未动**：`attention` + `RENDER_INTERRUPTED_RECONCILIATION_REQUIRED`。
- 结算函数仍是 `reapExpired`（created-task producer 的 `recover()` 调的就是它），没有另起一条恢复路径。

### 1.4 `src/app/observation/JobCancelControl.tsx`（第 4 项）

- `JobCancelPort` 增加 `read(input)`，注释写明它**是既有 `job.read`，不是第二次写**。
- `createJobCancelPort` 增加 `read`：调 `agent.v1` / `job.read`，回执的 `project_id`/`job_id` 必须与所问的一致，否则 `INVALID_JOB_RECEIPT`。
- 新增 `SETTLED_JOB_STATES` 与 `readBackTerminalState(port, receipt, attempts, delayMs, isCurrent)`：最多读 `attempts` 次（默认 4）、间隔 `delayMs`（默认 250ms），命中终态即停；**读失败不是确认**（catch 后保留 Host 的原答复），未结算就保持「未知」。
- scope 化：`scope = ${projectId}:${runId ?? ""}:${job_id ?? ""}:${attempt ?? ""}`；scope 变化时清 `answer`、`message`、`busy`、`pending`、`key`。
- `pending` 从布尔改成 **scope 字符串**：新 scope 不会被旧 scope 阻塞，旧 scope 的收尾也不会清掉新 scope 的 busy。
- 响应回来时若 `identity.current !== current`（问题已经换了）→ **直接丢弃**，不显示、不写入。
- 读回结束后 `key.current = null`（请求标识释放），下一个问题用新的幂等/关联标识；读回失败时**保留**标识以便同键重试对账。

---

## 2. 测试

### 2.1 新增套件：`tests/agent-driven/integration/gateway-cancel-b2.test.ts`（4 个用例）

链路是生产的：`GatewayApiClient.uiCall` → 真 `POST /narralens/api/ui/call` → 真 `OpenFilmStudioGateway` → `ControlledStudioAccess.invokeUi`（独立 UI cookie + proof、闭合注册表、会话自己的项目）→ 真 `CreationApplication` 调度器 → 真 `job.cancel` 路由 → 真 `PersistentJobStore.requestCancel`；终态由真 producer 收敛。

| 用例 | 覆盖 | 结果 |
| --- | --- | --- |
| 1 · 跨项目预览被拒 | 项目 B 与项目 A **同一个 owner**（B 由真实 intake→decision→create 建出）；在真 Gateway 上取消 B 的预览 → `NOT_FOUND`；作业仍是 `queued`、`attempt=0`、`lease_owner=NULL`，`job_event` 计数**零变化** | 通过 |
| 2 · 本项目预览取消并收敛 | 真 Gateway 取消 → 回执 `cancel_requested` → 真预览 producer 在同一 producer 周期收敛到 `cancelled`（`attempt` 仍 0、租约仍空）→ 再用**既有** `job.read` 读回 `cancelled` | 通过 |
| 3 · 从未领取的正式导出 | 真实 `render_snapshot` 预留（`attempt=0`、无租约）→ 取消 → 结算 → `cancelled`、无租约、结算钩子收到 `cancelled` | 通过 |
| 4 · 已开始的正式导出 | 作业持有租约（`attempt=1`）→ 取消 → 租约到期 → `attention` + `RENDER_INTERRUPTED_RECONCILIATION_REQUIRED` | 通过 |

### 2.2 什么是真的、什么是夹具（不夸大）

**真的**：Gateway 及其会话/cookie/注册表校验；`job.cancel` 与 `job.read` 路由；`PersistentJobStore.requestCancel`；`CreatedPreviewWorker.#settleCancelledPreviews` 与其 drain；`CreatedTaskStore.reapExpired` 的选择、判定与 CAS；工作台侧既有 `job.read`。

**夹具（以及为什么）**：

1. **浏览器的 cookie jar 与 `sessionStorage`** —— Node 的 `fetch` 没有 jar、没有 `sessionStorage`；测试补上浏览器会带的那两样，生产客户端/Gateway/Host 一行未改。
2. **created task 的预留权威（gate ports）** —— fixture 的项目没有 Run，真实 gate 会拒；测试用**替身端口**预留真实任务行（既有 `gateway-job-cancel.test.ts` 同一做法）。
3. **prepared source 映射与预览作业行** —— fixture 的项目没有可发布预览的素材；测试用**生产 `CreatedPreparedSourceStore`** 与**生产 `job` 行**写出，其 `execution` 不指向任何 Run，所以预览 producer 永不领取、永不渲染。
4. **created-task 结算钩子背后的 step-attempt 记账** —— 结算**函数**（`reapExpired`）和 CAS 是生产的，只有结算钩子里的「记一次 step attempt」被替身，因为 step attempt 只能记在 Run 上（真实 `#progress` → `recordStepAttemptInTransaction` → `#requireRun` 在没有 Run 时抛 `NOT_FOUND`，整笔事务回滚）。
5. **「从未领取的导出」那条取消走进程内的生产路由**（`host.app.dispatcher.invoke("job.cancel", …)`），不是 HTTP 往返 —— 往返会让调度器在 10ms 轮询里先领走排队中的导出，那会变成另一个用例（用例 4）。其余两条取消用例都走真 Gateway。

### 2.3 命令与真实 exit code

| # | 命令 | exit | 结果 |
| --- | --- | --- | --- |
| 1 | `npx vitest run tests/agent-driven/integration/gateway-cancel-b2.test.ts` | **1 → 0** | 第一次失败：套件报 `TypeError: Cannot read properties of undefined (reading 'compose')` —— 我把 fixture 当成了 `NarralensHost`（应为 `fixture.host.revisions`）。改正后重跑：**4 passed** |
| 2 | `npx vitest run tests/agent-driven/integration/gateway-job-cancel.test.ts tests/app/JobCancelControl.test.tsx` | 0 | 21 passed |
| 3 | `npx vitest run tests/agent-driven/integration/created-task-store.test.ts created-task-worker.test.ts created-preview-publication.test.ts observed-preview-stop.test.ts research-disabled-preview.test.ts job-recovery-authority.test.ts` | 0 | 90 passed（其中 `created-preview-publication` 是**既有**套件自己会渲染真实预览，75s；本轮没有新加任何重渲染） |
| 4 | `npx vitest run tests/app/m5-job-cancel.test.tsx tests/host/proposal-job-lease.test.ts` | **1** | 14 passed / **1 failed**：`proposal-job-lease › keeps a run that outlives several leases alive and settles it once` 超时（`timed out waiting for the settled job`）。该用例**不碰** `job.cancel`、created task、预览任何一处 |
| 5 | `npx vitest run tests/host/proposal-job-lease.test.ts`（单独重跑） | 0 | 12 passed ⇒ 判定为负载相关的**既有偶发**，非本票改动所致（本票没碰 `persistent-job-store.ts`、proposal 路由、租约心跳） |
| 6 | `npx vitest run tests/agent-driven/integration/gateway-cancel-b2.test.ts tests/agent-driven/integration/gateway-job-cancel.test.ts tests/app/JobCancelControl.test.tsx tests/app/m5-job-cancel.test.tsx` | 0 | **28 passed**（4 文件）。输出存 `NL011_CANCEL_B2_FOCUSED_TESTS.txt` |
| 7 | `npx tsc --noEmit` | **2** | 4 处错误，**全部**在 `tests/host/media-admission.test.ts`（未跟踪文件，属别的 lane 的 NL-011-A4 媒体准入改动；`src/host/persistent-job-store.ts` 的未提交改动也不是本票的）。**本票四个文件 0 错误**。未修（不在本票范围） |

用例运行中 stderr 出现 `{"source":"created-task-worker","code":"TASK_QUEUE_READ_FAILED","job_id":null}`：这是**宿主真实 worker** 的 `recover()` → `reapExpired(真实 settle)` 在本 fixture 里因「没有 Run」抛 `NOT_FOUND` 而回滚的诊断，**预期**且已被上面第 4 点解释；它同时证明宿主的真实结算路径没有偷偷把作业结算掉。

---

## 3. 未做项 / NOT_RUN

1. **浏览器侧 `JobReceipt` 契约校验器仍缺**：`src/contracts/agent-workbench-validator.ts` 没有 `JobReceipt` 定义，`src/contracts/**` 本轮不可写。控件自带窄门 `readJobReceipt`，只能说「在本控件读到的字段上符合契约形状」，**不能**说「已契约校验」。这仍是 MAIN 项。
2. **未跑全仓套件**；未跑 `render-settlement-host` 等重型渲染套件。
3. **`native_bridge` 分支未覆盖**：`job.cancel` 对 `native_bridge` 直接 `ORIGIN_REJECTED`，本轮没有专门用例。
4. **真实渲染中被取消、结果随后到达**的路径未新增用例；本轮只覆盖「已开始且效果未知 → `attention`」。结果晚到后被隔离（quarantine）的语义由既有 `PersistentJobStore.recordCallback` 承担，未改。
5. **未读独审报告**：`NL011_CANCEL_INDEPENDENT_REVIEW.md` 不在本工作树（canonical 检出中）；本轮按任务书正文的四项执行，**不由我自签独立外审或全阶段 PASS**。
6. **未改**：`creation-application.ts` 的 delivery 分支（另有人负责）；A2 交付的 Job/Revision Store；`src/app/agent-workbench-client.ts`；`src/app/m5/GatewayApiClient.ts`；`DeliveryCard.tsx`；`src/contracts/**`。
7. `src/app/observation/index.ts` **未加导出**：控件由 `PersonalRunControl` 与 `SystemControlPanel` 直接 import，不需要经 index 转发。
8. **没有新增任何定时器**；没有新增状态机或 CAS；没有重渲染媒体。

---

## 4. 磁盘 SHA256（交还前从磁盘重算）

| 文件 | SHA256 |
| --- | --- |
| `src/host/agent-driven/creation-application.ts` | `69485942e4fcc02799b01f8f63bd7e5a8477717539a645f58ad6d6faa99e7140` |
| `src/host/agent-driven/created-preview-worker.ts` | `33e8fcf9d75eff4db8de85da7173c8fadaf7a3968b2ffc5c9429c76e912663d6` |
| `src/host/agent-driven/created-task-store.ts` | `c9b7fae4ac4b1517035fdcc2500037dec9895f873853b3dab5ead26166f2e08f` |
| `src/app/observation/JobCancelControl.tsx` | `acc62457ce020d266acfba7ef590393f12702af9bd72e694b2c0befeaf1775d5` |
| `tests/app/JobCancelControl.test.tsx` | `5b6b206cc77c43c4452d2c9892cd6ba50ba7f39123ef12a6714c6e06f49070c8` |
| `tests/agent-driven/integration/gateway-cancel-b2.test.ts` | `ceb57887d83d572772066edf74c83ff4011973bf13cabb319fc153e65de7728e` |
| `docs/execution/nl-011-queue-recovery/NL011_CANCEL_B2_FOCUSED_TESTS.txt` | `f10bad27dce6407b146defc99240b045b9e1a596297c8f9330dbb5c04205f565` |

注：`creation-application.ts`、`created-preview-worker.ts`、`created-task-store.ts` 的未提交内容里**混有别的 lane 的改动**（交付附件、研究预览 profile、媒体准入等），上表的哈希覆盖的是**磁盘上的当前文件**，不只覆盖本票的 hunk。本票的 hunk 范围已在 §1 逐处给出。

---

## 5. 交还状态

- 代码：已完成，四项均有生产落点与可复跑的证据。
- 测试：聚焦套件全绿（28 passed）；一次首跑失败（我自己的夹具取法错）与一次他套件偶发（单独重跑绿）均如实记录。
- 未做项：见 §3（尤其浏览器侧 `JobReceipt` 契约校验器仍缺、独审报告未读）。
- 本候选**未**由我自签独立外审，也**未**自称任何阶段全绿；请由未参与者复核。
