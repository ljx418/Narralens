# NL-011-A3 · 长于旧租约的提案 + created_task/materialize 领取与旁路盘点 · 实施收据

- 任务 `task_86d64a81e48f` / 派发 `ctx_78edf40b45c8` / 终端 `term_5dfd3d7ab0ffff7c2ddb83a6b0fa16e2`
- 工作树 `C:\workspace\videoworkline\Narralens-agents\main-integration`，分支 `agent-driven/main-a-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`
- 前置票：A 票 `task_697b1665e157`（续租与迟到隔离）、A2 票 `task_5cec2573b352`（提案结果与终态原子结算）
- 本收据是**实施者自报**：不构成独立外审，不自签任何阶段 PASS；L2/L3/R6 未放行。

## 0. 写范围与磁盘 SHA256（交还前从磁盘重读）

| 文件 | 状态 | SHA256 |
|---|---|---|
| `tools/nl011-a3-long-lease-proof.ts` | 新增（第一部分的可复现证明脚本） | `2a4ccdd3dec99062d7db2cfece350f032007dc29cb7a5c6996ce88a22f4b4dc5` |
| `docs/execution/nl-011-queue-recovery/A3_LONG_LEASE_AND_ADMISSION_SEAMS_RECEIPT.md` | 新增（本文件） | 自引用，故写在 worker_done 正文与本节末尾 |

**本票零生产代码改动。** `git status --short` 的其余条目是用户既有 dirty 工作与他窗口产物，本票未触碰（见 §5 第 9 条）。
本票**未修改** B2 的专用取消修复文件、**未修改**通用持久状态逻辑（`revision-store.ts` / `persistent-job-store.ts` 逐字节未动）、**未发重型渲染**。

---

## 第一部分 · 真实墙钟超过旧 30 秒 lease 的提案由现有心跳续租完成

### 1.1 证明装置

脚本 `tools/nl011-a3-long-lease-proof.ts`，运行命令：

```
npx tsx tools/nl011-a3-long-lease-proof.ts
```

装置的每一件都是生产件：

| 部件 | 用的是生产实现 | 证据 |
|---|---|---|
| Host | `NarralensHost`（生产 `src/host/server.ts`） | 真 `listen(0)`、真路由 `POST /api/projects/{id}/proposals` |
| 存储 | 生产 `PersistentJobStore` + 生产 `RevisionStore` + 真 SQLite 文件 | `dbPath: join(dir,"host.sqlite")` |
| 租约时长 | **生产默认 30 000 ms**（脚本**不传** `proposalLeaseMs`） | `server.ts` 的 `#proposalLeaseMs` 默认值 |
| 续租 | 生产 `ProposalJobLease` 心跳（既有实现，本票未改） | `lease_renewals_observed` |
| provider | **夹具**：仓库自带 `tests/fixtures/fake-runner.mjs`（本地子进程，无外网、无账号、无付费） | 脚本内 `DelayedFixtureRunner extends ControlledAgentRunner`，`executable: process.execPath` |

**夹具不是真实 provider。** 脚本输出的 `provider` 字段原文写明：
`"FIXTURE tests/fixtures/fake-runner.mjs (local child process, no network, no account, no cost)"`。
本收据任何一处都不把该夹具称作真实 provider。

唯一与生产不同的一处，是 **provider 调用前的可控延时**：夹具 runner 在真正调用前 `await sleep(35_000)`，用来把墙钟拉长到超过旧租约。延时之后的**全部**环节（Host、租约、心跳、结算、读回）都是生产路径。

### 1.2 实际测得的输出（最终字节，第四次运行）

```
{
  "provider": "FIXTURE tests/fixtures/fake-runner.mjs (local child process, no network, no account, no cost)",
  "lease_ms": 30000,
  "planned_run_ms": 35000,
  "proposal": {
    "job_id": "job_91cd2b6872f34fe9b0689a794892b7f5",
    "state": "succeeded",
    "attempt": 1,
    "comparison_id": "comparison_d352d0c2_c6cb_4911_a8e4_af256dd647b3",
    "lease_renewals_observed": 3,
    "provider_invocations": 1,
    "elapsed_ms": 36232, "elapsed_s": 36.23,
    "exceeds_old_30s_lease": true,
    "result_matches_fast_reference": true
  },
  "control": {
    "job_id": "job_c5e5cdb0fea94fc4996f68a01c9e97a2",
    "lease_taken": true,
    "renewed": false,
    "final_state": "attention",
    "reclaimed_after_ms": 31583,
    "timeline": [
      { "at_ms": 657,   "state": "running",   "lease_expires_at": 1796723266014 },
      { "at_ms": 31583, "state": "attention", "lease_expires_at": null }
    ]
  },
  "assertions": {
    "settled_after_the_old_lease": true,
    "delivered_once": true,
    "result_identical_to_fast_run": true,
    "control_reclaimed_without_renewal": true,
    "comparison_readable": true
  },
  "verdict": "PASS"
}
```

脚本自身墙钟：`real 0m42.761s`。

四次运行的实测耗时（同一脚本、同一装置、脚本字节不变）：

| 运行 | 提案结算耗时 | 脚本总墙钟 | 观测续租次数 | provider 调用次数 | 对照组被收回 | 结论 |
|---|---|---|---|---|---|---|
| 1 | 36.43 s | ≈ 46 s | 3 | 1 | 是 | PASS |
| 2 | 37.48 s | ≈ 47 s | 3 | 1 | 是 | PASS |
| 3 | 36.22 s | 43.89 s | 3 | 1 | 31 545 ms | PASS |
| 4（最终字节） | **36.23 s** | **42.76 s** | 3 | 1 | 31 583 ms | PASS |

### 1.3 逐项对照派工要求

| 派工要求 | 证据 |
|---|---|
| 用生产 Host/存储 | `NarralensHost` + `PersistentJobStore` + 真 SQLite 文件；路由是生产路由；租约时长是生产默认 30 000 ms（脚本不传 `proposalLeaseMs`） |
| 可控本地 provider 夹具（无外网、无付费） | 仓库自带 `tests/fixtures/fake-runner.mjs`，`executable: process.execPath`；无网络、无账号、无付费 |
| 真实墙钟超过旧 30 秒 lease | `elapsed_s: 36.22` > 30.000；`exceeds_old_30s_lease: true` |
| 由现有心跳续租完成 | `lease_renewals_observed: 3`；脚本**没有**新增任何续租代码，`grep` 本票新增文件无 `renew` 字样。心跳是既有 `ProposalJobLease` |
| 同一投递计数 | `provider_invocations: 1`、`attempt: 1`、`state: "succeeded"`。控制组证明这不是「跑两遍也算成功」：同样的 30 s 租约若无人续租，会在 31 545 ms 被 Host 自己的 reaper 收走变成 `attention` |
| 结果一致 | `result_matches_fast_reference: true`。对照跑是**同一请求、同一夹具、零延时**的第二个 Host 实例，结果按「除 `comparison_id` / `created_at` / `proposal_id` / `materialization_cost` 外的全部字段」逐字节比较，`JSON.stringify` 相等 |
| 控制组确实会被收回 | 控制作业：同一数据库、同一条 30 s 租约、`owner="control_no_renewal"`、**无人续租**。时间线 `running`@657 ms → `attention`@31 583 ms（即 30 s 租约到期后由 `reapExpiredLeases` 收回），`final_state: "attention"` |

**「同一投递计数」的完整含义**：提案作业 `attempt=1`（没有被重试），provider 只被调用一次，而没有续租的对照组在同样时长下已经被换主。两者合起来证明「旧 30 秒租约本身不会导致重复投递」。

### 1.4 真实 provider 可访问性核对（**单独证据行**，与夹具严格区分）

| 项 | 实测 | 命令 |
|---|---|---|
| 本机是否有真实 provider 可执行文件 | **有**：`/home/administrator/.npm-global/bin/claude`，版本 `2.1.300 (Claude Code)` | `which claude` / `claude --version` |
| 生产 runner 的默认可执行文件 | `ControlledAgentRunner` 默认 `options.executable ?? "claude"`（`src/adapters/openmontage/controlled-agent-runner.ts:56`） | 源码只读 |
| 本票是否调用过真实 provider | **没有。** 一次也没有 | 脚本内可执行文件是 `process.execPath`，不是 `claude` |
| 为什么没跑 | 真实 provider 是**外部调用 + 付费副作用**，本票派工明确要求夹具无外网无付费；跑真实 provider 需要 MAIN 预约资源与单独授权 |
| 结论 | 「本地存在可用真实 provider」这一条**已核对为真**；但**本票的运行证据全部来自夹具**，真实 provider 上的长跑**NOT_RUN**，需 MAIN 单列证据行 |

**不得把夹具写成真实 provider**：本收据、脚本输出、注释三处均写明 `FIXTURE`，并在 §1.4 单列本机真实 provider 的可达性与未执行状态。

---

## 第二部分 · created_task / materialize 的直接领取、旁路、可复用的同事务接缝、最小测试设计

以下全部为**只读走查**的事实（canonical `QUEUE_ADMISSION_CONTRACT.md` / `PRODUCER_RECOVERY_MAP.md` 为准绳），本票**未改任何生产代码**。

### 2.1 直接领取入口（direct claims）

#### A. created_task（作业 kind ∈ {`render`, `snapshot_publish`}）

| 步骤 | 位置 | 是否在事务内 |
|---|---|---|
| 排队（建作业 + 存输入事实） | `CreatedTaskStore.reserve`（`src/host/agent-driven/created-task-store.ts:166-200`）：idempotency 复查 → `revisions.createJobRow(state='queued', attempt=0, lease_owner=NULL)` → `INSERT INTO created_task_input` → `appendJobEvent('queued')` → `enqueueOutbox` → `commands.record` | **是**，`this.#atomic(() => …)` 一次提交。作业 kind 由 `creation-application.ts:374` 定为 `render` / `snapshot_publish`，`max_attempts: 3` |
| 读队列 | `CreatedTaskWorker.drain()`（`src/host/agent-driven/created-task-worker.ts:49`）：`revisions.compose(db => SELECT t.job_id,t.principal_id FROM created_task_input t JOIN job j ON j.job_id=t.job_id WHERE j.state='queued' ORDER BY j.created_at,j.job_id LIMIT ?)` | **否**。`compose` 只是同连接执行一段 SQL，**不开事务**；读在领取事务之外 |
| 领取（CAS） | `created-task-worker.ts:55`：`jobs.acquireLease(id,{owner,leaseMs})` → `PersistentJobStore.acquireLease`（`src/host/persistent-job-store.ts:106-121`）：`atomic(() => tryAcquireLease(...) + appendJobEvent('running', withinTransaction=true))`，事务外才通知事件 | **是**（CAS 与事件同事务） |
| 续租 | `created-task-worker.ts:68-71`：心跳间隔 `leaseMs/3`，`jobs.renewLease(task.job_id, lease, leaseMs)`；失败即 `controller.abort` | 否（单条 CAS UPDATE） |
| 容量 | worker 私有 `#capacity`：构造默认 `2`，合法范围 `1..2`（`created-task-worker.ts:31-32`）；**生产接线是 `capacity: 1`**（`creation-application.ts:260` `worker:{capacity:1,pollMs:250}`） | 否。容量是**进程内计数** `this.#active.size`，**不是持久事实**，两个 Host 进程之间互不知情 |
| 顺序 | `ORDER BY j.created_at, j.job_id` —— 已是「最早入队 + 持久 ID 破同刻」，但**没有项目轮转** | — |

#### B. materialize（作业 kind = `materialize`）

| 步骤 | 位置 | 是否在事务内 |
|---|---|---|
| 排队 | `MaterializeService.request`（`src/host/materialize/materialize-service.ts:223`）：先 `jobs.create({kind:'materialize'})`，再建 `materialization` 行；materialization 行创建失败时**显式**把 job `transition('failed')`，不留孤儿 queued 作业（`materialize-service.ts:248-249`） | 否（两次独立写；注释里写明这是刻意顺序，幂等键先判） |
| 读队列 | `#drainOnce`（`materialize-service.ts:788`）遍历 `materializations.runnable()`（`materialization-store.ts:235`：`SELECT * FROM materialization WHERE state IN ('queued','running','validating','cancel_requested') ORDER BY created_at`），再用 `jobs.require(row.job_id).state !== 'queued'` 二次过滤 | **否**，读与过滤都在领取事务之外 |
| 领取（CAS） | `materialize-service.ts:369`：`jobs.acquireLease(jobId,{owner,leaseMs,now})` → 与 A 同一个 `PersistentJobStore.acquireLease` 原子路径 | **是** |
| 容量 | **没有准入层容量**。`#drainOnce` 的注释原文：「实际并发上限是渲染器的 —— 全局 2、单项目 1」；上限实现在 `ProxyRenderer`（`src/host/materialize/proxy-renderer.ts:39-40` `GLOBAL_CONCURRENCY = 2` / `PER_PROJECT_CONCURRENCY = 1`，`#globalSlots` / `#projectSlots` 信号量，`concurrency()` 观察口） | 否。是**渲染器内部信号量**，且只覆盖走 ProxyRenderer 的那条路径 |
| 顺序 | `ORDER BY created_at`，一次最多 `limit = 8` 个；**没有项目轮转** | — |

### 2.2 旁路清单（bypasses）——按合同 §12「任一旁路存在时不得签跨 kind 容量或公平性」

全仓 `acquireLease` 调用点共 **5 处**（`grep -rn "acquireLease" src/`）：

| # | 位置 | 作业 kind | 资源类 | 是否纳入 shared media 容量 | 备注 |
|---|---|---|---|---|---|
| 1 | `src/host/agent-driven/created-task-worker.ts:55` | `render` / `snapshot_publish` | 媒体重（render）/ 轻（snapshot_publish） | **应纳入**（本票第一版集成入口之一） | 输入事实完整（`created_task_input` 不可变） |
| 2 | `src/host/materialize/materialize-service.ts:369` | `materialize` | 媒体重 | **应纳入**（本票第一版集成入口之一） | 输入事实**缺同形不可变输入表**（见 2.3 第 8 条） |
| 3 | `src/host/agent-driven/created-preview-worker.ts:195` | `render` | 媒体重 | **当前是旁路** | 作业来自 `created_preview_input`（不是 `created_task_input`），该 worker **自己**取租约；渲染走 `NativeRenderer`（`src/host/render/preview-prepared-source.ts:393`），**不受 ProxyRenderer 的 2/1 上限约束** |
| 4 | `src/host/projects/project-creation-service.ts:100` | `snapshot_publish` | 轻（编排） | 合同 §13 允许「实际轻量编排或无媒体工作是否可单独放行必须由 producer 标识和测试证明」 | 自取租约，`leaseMs` 默认 60 000 |
| 5 | `src/host/server.ts:1005` | `proposal_comparison` | 独立（provider 副作用） | 合同 §13 明令「独立计入含 provider 副作用的 proposal_comparison」 | Host 在 `#createProposal` 里**同步**取租约后 `queueMicrotask` 执行；作业 payload 只有 `payload_digest`，真实请求在闭包里 → 重启不可恢复（A2 §4 第 3 条已记） |

**旁路结论（写给 MAIN）**：
- 媒体类重操作现在有**三个互不相识的执行入口**：`materialize → ProxyRenderer(2/1)`、`created_task(render) → NativeRenderer(无上限)`、`created_preview(render) → NativeRenderer(无上限)`。合同 §13「默认同机重型并发 1」与 §14「同一资源类按项目轮转」**目前没有任何一层在持久事实上强制**。
- 第 3 条（created_preview 的 `render`）是**最容易被漏掉的旁路**：它的作业 kind 与 created_task 的 render **同名**，但既不在 `created_task_input` 里，也不在共享准入入口里。
- 因此**在第 3 条被纳入之前，不得签跨 kind 容量或公平性**（合同 §12 末句）。

### 2.3 可复用的「同一 SQLite 事务内」接缝

| # | 接缝 | 位置 | 性质 |
|---|---|---|---|
| 1 | `RevisionStore.atomic(op)` | `src/host/projects/revision-store.ts:438-446` | `BEGIN IMMEDIATE` / `COMMIT` / `ROLLBACK`。**不可重入**（嵌套会因 "cannot start a transaction within a transaction" 失败）——共享准入若复用它，不能在 `atomic` 里再套 `atomic` |
| 2 | `RevisionStore.compose(fn)` | `revision-store.ts:436` | 同连接执行一段 SQL，**不开事务**。可在 `atomic` 内使用（此时就在同一事务里） |
| 3 | `RevisionStore.tryAcquireLease(jobId, owner, now, expiresAt)` | `revision-store.ts:1364-1370` | 单条 `UPDATE job SET state='running', lease_owner=?, lease_expires_at=?, attempt=attempt+1 … WHERE job_id=? AND state='queued' AND (lease_owner IS NULL OR lease_expires_at IS NULL OR lease_expires_at<=?)`；`changes===1` 才算领到。**这是唯一的领取 CAS** |
| 4 | `RevisionStore.renewLease` / `holdsLease` / `releaseLease` / `reclaimLease` | `revision-store.ts:1382` / `1396` / `1403` / `1445` | 续租带 `state='running' AND lease_owner=? AND attempt=? AND lease_expires_at>?` 四项谓词；到期租约由 `reclaimLease` 收回 |
| 5 | `PersistentJobStore.acquireLease(jobId,{owner,leaseMs,now})` | `src/host/persistent-job-store.ts:106-121` | **= `atomic(() => tryAcquireLease + appendJobEvent('running', withinTransaction=true))`，事务外再通知事件**。领取 CAS 与作业事件**已经在同一事务内**——这是 MAIN 冻结「唯一事务内入口」时最现成的落点 |
| 6 | `RevisionStore.appendJobEvent(..., withinTransaction=true)` | `revision-store.ts:1577` | `withinTransaction=false` 时自己 `BEGIN IMMEDIATE`；`true` 时复用外层事务 |
| 7 | 容量核算所需的**已有**作业表字段 | `src/host/projects/job-kind-migration.ts:39-50` 的 job DDL | `kind`、`project_id`、`state`、`lease_expires_at`、`attempt`、`created_at`、`max_attempts`、`cost_status` 全部已在 `job` 表内，**无需新表即可算「当前媒体类占用」**（`state='running' AND kind IN (…)` 按 `project_id` 分组） |
| 8 | producer 输入事实 | `created_task_input`（`created-task-store.ts:66-73`，不可变触发器在 `:80-81`）带 `no_update` / `no_delete` 触发器，**不可变** | 含 `request_json / request_digest / run_id / plan_version / step_id / execution_attempt / job_kind / max_attempts / stage_token / principal_id / project_id` —— created_task 侧的 restart 事实**齐备** |
| 9 | materialize 侧的输入事实 | `materialization` 表 | **没有同形的不可变输入表**；`materializations.runnable()` 的状态集合含 `running/validating/cancel_requested`，与 job 表状态各自独立演进。合同 §16「通用实现前必须补全各 producer 输入的 restart 事实清单」在此处**尚未闭合** |

### 2.4 为什么容量必须进同一事务（现形状的竞态分析）

- created_task：`drain()` 先 `compose` 读队列、再逐个 `acquireLease`。两个 Host 进程可同时读到同一行，但 `tryAcquireLease` 的 CAS 保证**只有一个**成功 → **同一作业不会双领**（这一条现在是安全的）。
- 但容量是各自的**进程内**计数（`#active.size`）：两个 Host 各跑各的 `#capacity`，**共享容量在今天不存在**，任何「共享」都只是约定。
- materialize：形状相同；且 `runnable()` 含非 queued 行，`#drainOnce` 的 `jobs.require(...).state !== 'queued'` 过滤**发生在事务外**。
- ⇒ 共享容量的正确接缝是：**在同一个 `atomic()` 内**完成「读候选 → 计算当前媒体类占用 → `tryAcquireLease` → 写占用事实」。候选读可用 `compose`（接缝 2）在事务内做；占用事实需要一个**持久的**来源——要么复用 `job` 表的 `state='running'` 行（接缝 7），要么新增 MAIN 冻结的容量事实行。
- 合同 §9 的原话在此适用：「成功领取和资源检查以同一权威的事务或等效已有锁覆盖，跨异步检查点不得出现两名合法领取者」。接缝 5 已经把「领取」放进事务，缺的是把「资源检查」也放进去。

### 2.5 两项目共享容量的最小测试设计（L1，真实 SQLite，无渲染、无 provider、无浏览器）

**前置（MAIN 冻结，本票不实现）**：一个共享的准入服务，两个消费者（created_task worker 与 materialize drain）**都经它**；容量事实持久化；容量预算默认「同机重型并发 1」（合同 §13）；同资源类按项目轮转（合同 §14）。

最小测试集（每条只证明一件；都跑在真 SQLite 上）：

| # | 用例 | 断言要点 | 对应合同条款 |
|---|---|---|---|
| T1 | **两项目、同资源类、容量 1** | A、B 各一作业；A 先领、B 保持 `queued` 且**有可见原因**（不是静默等待）；A 结算后 B 被领 | §14 |
| T2 | **跨消费者同容量**（**核心**） | A 的作业是 created_task（`kind='render'`），B 的作业是 materialize（`kind='materialize'`）；容量 1；断言**两者不会同时 running** | §14「共用容量必须覆盖两个消费者的真实领取入口」；`PRODUCER_RECOVERY_MAP.md` 第 9 行 |
| T3 | **项目轮转** | 容量 1，A 有 2 个作业、B 有 1 个；断言 B 至少被领一次（不被 A 饿死），且领取顺序由显式轮转规则裁定、可复现 | §14「按项目轮转」「老化防饥饿」 |
| T4 | **容量降低不打断活动** | 容量 2 → 1；已 running 的作业正常跑到终态，只阻止**新**领取 | §15 |
| T5 | **容量恢复** | 预算恢复后，被挡住的排队作业在下一轮被领取 | §15 |
| T6 | **取消仍在等待的请求** | 排队中的作业被取消 → 不再被领取；容量立即让给别的作业 | §20「取消仍在等待的请求」 |
| T7 | **重启后重建容量** | Host 关闭时正在跑的作业，重开后占用按**持久活跃行**重建，不被当成闲置 | §15「Host 重启从持久作业和既有恢复事实重建可用容量」；`PRODUCER_RECOVERY_MAP.md` 第 10 行 |
| T8 | **旁路纳入核验（静态）** | 枚举 `src/**` 中全部 `acquireLease` 调用点（当前 5 处），逐处断言其**必经共享入口**或**被显式分类为该资源类之外的独立通道**；`created_preview` 的 `render` 必须出现 | §12「调度核验需证明所有旧直接领取分支都被纳入适用资源类；任一旁路存在时不得签跨 kind 容量或公平性」 |
| T9 | **不确定结果零重复提交** | provider 结果不确定时**不自动重试**；`proposal_comparison` 的 `max_attempts = 1`（`src/host/job-defaults.ts`）在测试里被断言为值 | §13「不得自动重试结果不确定的调用」、§20 |
| T10 | **入口唯一性（静态 + 动态）** | 共享准入入口只有一个；两个消费者在同一容量下**只有一个**能领到最后一个槽 | §9「不得出现两名合法领取者」 |

**L2/L3（本票 NOT_RUN）**：真实 ffmpeg 渲染下验证「同机重型并发 1」在 `ProxyRenderer` 与 `NativeRenderer` 两条真实媒体路径上同时成立；工作台记录等待、取消、恢复与最终产物，并对账实际 Job 数（合同 §20）。**重型执行串行**，需 MAIN 预约资源。

---

## 3. 实际命令与输出（第一部分）

```
npx tsx tools/nl011-a3-long-lease-proof.ts
→ exit 0；JSON 报告见 §1.2；脚本墙钟 real 0m42.761s（第四次运行，最终字节）
→ 注：stderr 有 Node 的 "SQLite is an experimental feature" ExperimentalWarning，与本票无关

sha256sum tools/nl011-a3-long-lease-proof.ts
→ 2a4ccdd3dec99062d7db2cfece350f032007dc29cb7a5c6996ce88a22f4b4dc5

which claude ; claude --version
→ /home/administrator/.npm-global/bin/claude
→ 2.1.300 (Claude Code)

git rev-parse HEAD
→ fe665c32c491d2acc526fa4f05d334e58e436841
```

第二部分全部为只读走查（`grep` / `sed` 读源码），**未运行任何第二部分的代码**，**未写任何生产代码**，**未跑任何测试套件**。

## 4. 未覆盖 / OPEN（如实）

1. **真实 provider 上的长跑 NOT_RUN**：本机有可用真实 provider（`claude` 2.1.300），但真实调用是外部 + 付费副作用，本票明确不跑；需 MAIN 预约资源并单列证据行。
2. **第二部分是纸面设计，不是实现**：共享准入服务、容量事实表、两个消费者的接线**均未实现**。T1–T10 未写成测试，**NOT_RUN**。本票只交付「入口盘点 + 接缝 + 测试设计」，供 MAIN 冻结集成入口。
3. **第二部分的行号会随他窗口改动漂移**：本收据的行号来自交还时刻的磁盘字节（HEAD `fe665c3` + 用户 dirty）。他窗口改动 `created-task-worker.ts` / `materialize-service.ts` 等文件后需重新核对。
4. **`created_preview` 的 `render` 旁路未修**：它仍自取租约、走无上限的 `NativeRenderer`。**在它被纳入之前不能签跨 kind 容量或公平性**（合同 §12）。
5. **materialize 侧 restart 事实清单未补全**：没有同形不可变输入表（2.3 第 9 条），合同 §16 的前置未闭合。
6. **`proposal_comparison` 的排队不可恢复**（既有）：作业 payload 只有摘要、真实请求在微任务闭包（A2 §4 第 3 条）。本票未触碰，也不宣称可恢复。
7. **未跑任何测试套件**：本票零生产改动、零测试改动，故未跑 vitest（避免与他窗口并发占用 runner）。全量 NOT_RUN。
8. **未发重型渲染**：没有跑 ffmpeg、没有跑 `ProxyRenderer`/`NativeRenderer` 的真实媒体路径、没有起浏览器。
9. **未触碰他窗口文件**：`created-task-worker.ts` / `created-preview-worker.ts` / `created-task-application.ts` / `materialize-service.ts` / `creation-application.ts` / `revision-store.ts` / `persistent-job-store.ts` / `src/app/**`（UI）/ B2 的取消修复文件 —— 全部**只读**，逐字节未动。

## 5. 声明

- 未调用任何真实外部 provider；未跑全量测试；未做真实渲染或重渲；未起停共享服务；未触碰其他窗口进程与旧媒体/证据目录。
- 本次会话**未遇到 429**；既有 `QUOTA_STOP_task_697b1665e157.json` 原件保留未动。
- 未 push、未 reset、未 stash、未改 main；未自签独立外审；未宣称任何阶段 PASS。
- 本票的脚本与报告由实施者本人完成，**尚未经未参与者独立复核**；按 lane 约定，交还后需 Codex/MAIN 独立复核。
