# NL-011-A4 · Job 权威内的共享媒体准入 + 真实 SQLite 聚焦测试 · 实施收据

派工：`task_71fcba9d79ed` / `ctx_9385f3da931d` / `term_e8b048486a8929ff89f9dadab56ab6d7`
实施者：本 lane 的 Claude Code（NL-011 共享媒体准入 A4）
冻结权威：`Narralens/docs/execution/nl-011-queue-recovery/SHARED_MEDIA_ADMISSION_IMPLEMENTATION_TICKET.md`

本收据只报 A4 票面范围内已经跑过的东西。未跑、未放行、未接线的部分写在第 5、6 节，不做任何推断式声明。

---

## 0. 写范围与磁盘 SHA256（交还前从磁盘重读）

工作目录：`/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`（`agent-driven/main-a-integration` 分支）

| 文件 | 本票角色 | SHA256（交还前从磁盘重算） |
| --- | --- | --- |
| `src/host/media-admission.ts` | **新增**：准入策略常量与类型（资源类、producer、理由、容量校验） | `33b39dcac0099e63ffda89b4012c063d0619adafb6966689aac7065e7e98a0ab` |
| `src/host/projects/revision-store.ts` | **修改**：准入决策落在 `RevisionStore.atomic` 内 | `c9da37d795d2776e2fff3b2d1f449d09f7681ab24b244d48838d5a8d21674975` |
| `src/host/persistent-job-store.ts` | **修改**：复用现有租约入口的门面（`claimMedia`） | `5c2c21742f61838435fb4e563186a3be288414b9704dbc728b43bcb0f29dc667` |
| `src/host/server.ts` | **修改**：只加配置注入（`mediaCapacity`） | `60016ac0a66794df2667e646c547a6695270a64953a2a18b538ebf526ff7bb5f` |
| `tests/host/media-admission.test.ts` | **新增**：18 例真实 SQLite 聚焦测试 | `8ba695e6e23cae637ef2e285fb83511a0bb790f13e1a5dbf04f637e84c165e3e` |
| `tests/fixtures/media-admission-competitor.ts` | **新增**：并发竞争用的第二个 Host 进程夹具 | `94bc478acf296c24abc9332b8967bbdda421f943ee332342f8649b24296746cc` |

**关于「修改」两行的诚实说明**：`src/host/server.ts` 与 `src/host/persistent-job-store.ts` 在本票之前就已带有本 lane 前序票（NL-011-A / A2）的**未提交**改动（提案租约心跳、提案同事务结算等）。上表的 SHA 覆盖整份文件，因而也覆盖那些不是我写的字节。本票自己的落点，逐行如下：

- `src/host/server.ts:266`（`mediaCapacity?: number` 及其合同注释）、`:448-450`（`mediaOptions` 与 Host 自己的 job store）、`:476`、`:512`（另两处 `new PersistentJobStore(this.revisions, mediaOptions)`）。
- `src/host/persistent-job-store.ts:76-80`（`#mediaCapacity` 与构造）、`:148-163`（`claimMedia`）。

**本票没有触碰的文件**（票据所有权边界）：`CreatedTaskStore`、`CreatedPreviewWorker`、`materialize-service`、`CreationApplication`、`app/`、任何 UI 与路由、`docs/` 下的既有文档。`tools/dbg-a4.ts`、`tools/dbg2-a4.ts` 是本票调试用的临时脚本，已删除。

---

## 1. 实现：准入决策在哪个事务里

### 1.1 入口与边界

`PersistentJobStore.claimMedia(request)`（`src/host/persistent-job-store.ts:148`）是唯一的公开入口，复用现有 Job 租约入口（`tryAcquireLease` + `appendJobEvent`）。它不新建表、不新建 Job 表、不建第二个调度循环、不重渲染任何东西：

```ts
claimMedia(request: MediaAdmissionRequest): MediaAdmissionOutcome {
  const now = request.now ?? new Date();
  const leaseMs = request.leaseMs ?? DEFAULT_LEASE_MS;              // 现有 30_000 默认
  const capacity = assertMediaCapacity(request.capacity ?? this.#mediaCapacity);
  const { outcome, event } = this.#store.claimMediaJob({ owner, now, expiresAt, capacity, producer, candidates, fault });
  if (outcome.claimed && event !== undefined) this.#notify(event as unknown as JobEvent);
  return outcome;
}
```

### 1.2 四件事在同一个 `RevisionStore.atomic` 内

`RevisionStore.claimMediaJob`（`src/host/projects/revision-store.ts:1389`）整体包在 `this.atomic(...)` 里，而 `atomic` 就是 `BEGIN IMMEDIATE`（`revision-store.ts:442`）。同一事务内依次完成：

1. **容量检查**（`:1399`）`const occupied = this.#mediaOccupancy();` → `occupied >= capacity` 即 `CAPACITY_EXHAUSTED`。
2. **候选选择**（`:1404`）`#nextMediaCandidate(...)` → 无候选即 `NO_ELIGIBLE_CANDIDATE`。
3. **领取 CAS**（`:1410`）`tryAcquireLease(candidate.job_id, owner, now, expiresAt)`，只接受 `state='queued'` 且没有活租约的行；失败即 `LEASE_NOT_ACQUIRED`。
4. **`running` 事件**（`:1416`）`appendJobEvent(job_id, "running", ..., true)`，与租约同一次写。

拒绝时**不写任何东西**：行仍是 `queued`，没有事件，没有状态变更（测试断言 `state === "queued"` 且 `runningEvents === 0`），由各 producer 既有调度循环稍后重试。

### 1.3 占用怎么算（只从既有持久租约事实推导）

`#mediaOccupancy()`（`:1432`）：

```sql
SELECT COUNT(*) AS n FROM job
  WHERE kind IN ('render','materialize','snapshot_publish')
    AND (state='running' OR (state='cancel_requested' AND lease_expires_at IS NOT NULL))
```

- `running` 的作业计入占用；`cancel_requested` 且**仍持有租约**的作业在 producer 完成或按既有规则恢复前**保守计入**占用；无租约的取消排队作业不计入、也不可领取。
- 没有计数器、没有独立容量表、没有第二份状态：占用永远从 `job` 表的租约列推导，所以重启后自动重建，两个 Host 进程看到同一份占用。
- 降低预算**不抢占**既有运行（`:343` 用例）。

### 1.4 候选怎么算（Job 行 + 已提交的 producer 输入行）

`#nextMediaCandidate`（`:1451`）对 `job` 做 LEFT JOIN 现存 producer 输入表（表不存在就跳过，`#tableExists`，`:1573`），然后逐行计算归属：

| producer | 关联事实 | 判据 |
| --- | --- | --- |
| `created_task` | `created_task_input` | `t.project_id = j.project_id` 且 `t.job_kind = j.kind` |
| `created_preview` | `created_preview_input` | 行存在且 `j.kind = 'render'` |
| `materialize` | `materialization` | `m.project_id = j.project_id`、`j.kind = 'materialize'`、`m.state ∈ (queued, running, validating)` |

- **归属恰好一个**才可领取（`:1505` `associations.length !== 1 → continue`）：没有输入行是老孤儿，不经本入口领取（由各 producer 既有路径标明原因和处置）；两个 producer 同时认领一个作业是事实互相矛盾，**拒绝而不是猜**。
- `MATERIALIZATION_CONSUMABLE_STATES = (queued, running, validating)` 比 `MaterializationStore.runnable()` 少一个 `cancel_requested`：这是本策略唯一一处比它所服务的 producer 更严的地方，正是票面「无租约的取消排队作业不可领取」所要求的。
- 调用方可以传 `candidates` 收窄，但**永不扩大**：收窄之后仍然要过上面全部持久事实校验（`:507` 用例）。
- `proposal_comparison` **不在**资源类内（资源类 = `render` / `materialize` / `snapshot_publish`）：提案 provider 继续按既有权威单独运行，运行中的提案不占媒体槽（`:457` 用例断言 `occupied: 0`），既有提案结算路径未被改动。

### 1.5 次序：标准队列，不宣称交互优先级

`#orderMediaCandidates`（`:1522`）：

- **项目轮转**来自持久领取事件：`#mediaProjectLastClaim`（`:1558`）取每项目 `job_event` 中 `type='running'` 的最大 `created_at`；从未领过媒体作业的项目排在所有领过的项目之前，其余按「最久没被服务」在前。`running` 事件与租约同一次写，所以它记录的是真正发生过的领取。
- **同项目内**按持久入队时刻 `j.created_at`，再按 `j.job_id`。
- 这是票面所说的**标准队列**。没有可信的优先级事实，因此**不宣称交互优先级已支持**。

### 1.6 预算来源

`mediaCapacity` 是**配置注入**，不是新状态：

- `PersistentJobStore` 构造参数 `{ mediaCapacity?: number }`，默认 `MEDIA_ADMISSION_DEFAULT_CAPACITY = 1`。
- `assertMediaCapacity` 拒绝非正安全整数，抛 `RangeError: MEDIA_CAPACITY_INVALID:<value>`（`:499` 用例）。
- `NarralensHost` 的 `HostDependencies.mediaCapacity`（`src/host/server.ts:266`）透传到 Host 自己建的三处 `PersistentJobStore`（`:450`、`:476`、`:512`），因此「带注入的现有 Host 配置」已经能验证容量边界（`:470` 用例：配置 2 → 领到两个，第三个 `occupied: 2` 被拒）。
- 运行中可配置与界面理由按票面留到接线阶段。

---

## 2. 真实 SQLite 聚焦测试（18 例）

夹具：真实文件型 SQLite（`mkdtempSync` + `host.sqlite`）、真实 `RevisionStore`、真实 `PersistentJobStore`、真实 `CreatedTaskStore` / `CreatedPreparedSourceStore` / `MaterializationStore`。**没有渲染、没有 provider、没有浏览器。** preview 的输入表 DDL 是在运行时从生产 worker 的源码里读出来的（`tests/host/media-admission.test.ts:119`），既不 import 也不抄，所以夹具不会和生产表漂移。

| # | 用例（`tests/host/media-admission.test.ts`） | 证明了什么 | 对应门槛 |
| --- | --- | --- | --- |
| 1 | `:172` gives the last slot to one of two connections and leaves the other queued without a running event | 同库两连接、容量 1：一方真正取得 Job 与 `running` 事件，另一方仍 `queued` 且无 `running` 事件 | **跨生产者**、**容量 1 竞争** |
| 2 | `:194` refuses the waiting Host when a concurrent process takes the last slot while its claim waits for the write lock | **真并发**：第二个 Host 进程持写锁提交领取后，等待锁的一方在事务内读到占用 1 并拒绝；对方作业 `running`、一个 `running` 事件，本方作业仍 `queued`、零事件 | **同库两连接真实竞争** |
| 3 | `:238` lets only one of two connections take the same job, and writes one running event | 同一作业只有一个赢家，只写一个 `running` 事件 | 领取 CAS |
| 4 | `:254` holds the write lock for the whole claim, so a second connection cannot take a lease meanwhile | 整个领取期间持有写锁；短 busy_timeout 的第二连接拿不到锁 | 同事务 |
| 5 | `:283` rolls the whole claim back when the transaction fails after the lease was taken | 租约之后事务失败 → 行未变、无事件 | 同事务 |
| 6 | `:300` promotes the next project once the running one settles | **结算促进下一项目** | 门槛 |
| 7 | `:319` rotates between projects by the durable claim events | **两个项目各有排队**时按持久领取事件轮转 | 门槛 + 项目轮转 |
| 8 | `:343` does not preempt a running job when the budget is lowered | **减小容量**不抢占既有运行 | 门槛 |
| 9 | `:361` rebuilds the occupancy from the durable facts after a reopen | **重开**后占用由持久事实重建 | 门槛 |
| 10 | `:375` never claims a queued job that is pending cancellation | **取消不可领取**（作业级与 materialization 级） | 门槛 |
| 11 | `:397` counts a cancelled job that still holds a lease as occupied | 持租约的 `cancel_requested` 保守计入占用 | 票面「保守计入」 |
| 12 | `:412` refuses a queued job that no producer input names | 老孤儿不经本入口领取 | 票面「老孤儿」 |
| 13 | `:424` tells the two producers apart when both of them render | 两个 `render` producer（created-task / created-preview）靠真实 producer 关联区分 | 门槛「preview 同名 kind」 |
| 14 | `:444` refuses a job two producers claim at once instead of guessing | 事实矛盾时拒绝 | 关联判据 |
| 15 | `:457` leaves the proposal provider on its own authority | 提案 provider 独立权威，不占媒体槽 | 资源类边界 |
| 16 | `:470` takes the budget from the Host configuration | **带注入的现有 Host 配置**验证容量边界 | 门槛 |
| 17 | `:499` takes the budget from the configuration and refuses an impossible one | 非法容量 → `MEDIA_CAPACITY_INVALID` | 预算来源 |
| 18 | `:507` claims the job a caller nominated, but only after the durable facts agree | 调用方提名只收窄、不扩大 | 候选判据 |

### 2.1 实际命令与输出

```
$ npx vitest run --config vitest.config.ts tests/host/media-admission.test.ts
 Test Files  1 passed (1)
      Tests  18 passed (18)        exit 0
```

聚焦回归（未跑全量测试：全量需 MAIN 资源预约）：

```
$ npx vitest run --config vitest.config.ts tests/host tests/agent-driven/integration/created-task-store.test.ts
 Test Files  13 passed (13)
      Tests  164 passed (164)       exit 0
```

类型检查：

```
$ npx tsc --noEmit
tests/architecture/m2.2-fitness.test.ts(85,42): error TS18048: 'node.arguments' is possibly 'undefined'.   exit 2
```

这一条错误**不在** A4 的任何文件里：它来自 `tests/architecture/m2.2-fitness.test.ts`，该文件在本工作树里是别的 lane 的未提交改动（`git diff` 显示新增的 `node.arguments.map(...)` 就在那一行）。A4 的六个文件没有一条错误。按「保留用户 dirty 工作」的约定，我没有改它，也没有替别的 lane 修它。

---

## 3. 变异审计（这些用例是否真的有牙齿）

一个不会失败的套件什么也证明不了，所以对实现做了四个定点变异，每次只动一处，跑完即还原：

| # | 变异 | 结果 |
| --- | --- | --- |
| 1 | 把容量检查移到事务外（`const before = this.#mediaOccupancy()` 放到 `atomic` 之前） | **被抓**：`:194` 真并发用例失败（等待锁的一方在别的进程提交后仍读到过期占用，于是抢走第二个作业）。还原后 18/18 全绿。 |
| 2 | 放宽归属判据（`associations.length !== 1` → `< 1`） | **被抓**：`:444`「两个 producer 认领同一作业」失败。 |
| 3 | 占用查询去掉 `cancel_requested` 分支 | **被抓**：`:397`「持租约的已取消作业计入占用」失败。 |
| 4 | 候选谓词放宽到 `j.state IN ('queued','cancel_requested')` | **被抓**：`:375`「取消排队作业不可领取」失败。 |

四个变异各自被**恰好一个**用例抓住，其余用例仍然通过；实现文件已按字节还原并复跑（18/18 绿、`tsc` 除上节那一处外无错）。

---

## 4. 下一交付要接线的地方（本票不改，按票面留给后续）

精确落点与建议改法：

| # | 落点 | 现状 | 接线要做什么 |
| --- | --- | --- | --- |
| 1 | `src/host/agent-driven/created-task-worker.ts:55` | 自己用 `this.#capacity`（内存 `#active` 集合）限流，自己 `acquireLease`，自己查候选（`ORDER BY j.created_at, j.job_id`，**没有**项目轮转） | 用 `jobs.claimMedia({ owner, producer: "created_task" })` 取代那一行 `acquireLease`；候选次序随之从「纯入队序」变成「项目轮转 + 入队序」（标准队列，非交互优先级） |
| 2 | `src/host/agent-driven/created-preview-worker.ts:191-195` | 自己的候选查询带 `cp_a0_run` 状态过滤与 research 模板过滤（`r.state IN ('ready','running','waiting_user')`、`r.template_id<>'personal-research-film'`），然后 `acquireLease` | 两条路可选：(a) 把准入的 preview 关联补上同样的 `created_prepared_source` / `cp_a0_run` 连接与 research 过滤；(b) 保持 worker 自己的候选查询，把它的候选 id 作为 `candidates` 传给 `claimMedia`（本票已实现「只收窄不扩大」，见 §1.4 与用例 18） |
| 3 | `src/host/materialize/materialize-service.ts:369` | 自己 `acquireLease(jobId, { owner, leaseMs, now })` | 换成 `jobs.claimMedia({ owner, producer: "materialize" })`；注意该服务用 `materialization` 行驱动，恢复路径（`recover()`）按既有 kind 规则不变 |
| 4 | `src/host/projects/project-creation-service.ts:100` | snapshot 路径自己 `acquireLease` | 快照发布的作业 kind 是 `snapshot_publish`，由 created-task producer 预留（`creation-application.ts:374` 的 `job_kind`），所以它**可以**经准入被 `created_task` 认领；但本路径自己取租约，需要决定是否改走 `claimMedia`（它在票面里是「按媒体资源保守计入」的类别） |
| 5 | `src/host/server.ts:266` | `mediaCapacity` 已可注入，**没有界面**，运行中不可改 | 运行中可配置与界面理由按票面在接线阶段验证；本票不建容量表，所以运行中变更只能改配置并重建 Host |

---

## 5. 不能证明的旧库语义（如实，不推断）

1. **老孤儿作业的处置**：本票能证明「没有 producer 输入行的 `queued` 媒体作业不经本入口领取」（用例 12），但**不能证明**它一定死了——它的 producer 输入可能存在于本库没有的表里（例如该库建于 producer 输入表存在之前）。精确差异：Job 权威只有 `job` 行，没有 producer 输入就判不出谁消费它。修正方案：处置仍归各 producer 的既有恢复路径（要能「标明原因和处置」，需要 producer 侧补一条孤儿巡检）；**不要**在准入里猜一个 producer。

2. **preview producer 的真实资格**：preview worker 的候选还要求 `cp_a0_run.state ∈ ('ready','running','waiting_user')`、run 的 `template_id` 不等于 `personal-research-film`（research 关闭时）、以及 `created_prepared_source` 与 run 的 join。**准入无法判定这些**：那些事实不在准入读的表里，research 还是 Host 配置。精确差异：准入的 preview 关联只证明「有一条已提交的 `created_preview_input` 行且 kind 是 `render`」，不证明 preview worker 会接受它——因此准入**可能挑中一个 preview worker 随后会拒绝的作业**（worker 只是不取租约，不算错误）。修正方案见 §4 第 2 条（补同样的 join，或用 `candidates` 收窄）。

3. **`snapshot_publish` 的保守计入**：它按媒体资源计入占用（票面要求），但**没有**独立的 snapshot producer 输入表；它只能凭 created-task producer 的 `created_task_input`（`job_kind='snapshot_publish'`）被认领，而 `project-creation-service.ts:100` 那条路径目前自己取租约、不经准入。在接线之前，`snapshot_publish` 的作业既计入占用、又不经本入口领取。

4. **写锁竞争超时**：准入在拿到写锁之后才读占用，所以「预算已满」的拒绝是干净的 `CAPACITY_EXHAUSTED`；但**等锁超过生产 busy_timeout（5000 ms）**时，SQLite 会抛 `SQLITE_BUSY`（"database is locked"），而不是干净地拒绝。用例 2 的并发只覆盖了「等得到锁」的情况。接线时各 producer 必须把 `SQLITE_BUSY` 也当成「现在不行」，而不是错误。

5. **跨库容量**：预算是**每个 Host 实例库**一个。不同数据库文件之间的容量协调没有证据，票面已声明需要独立证据，本票未做。

6. **交互优先级**：没有可信的优先级事实，所以只实现标准队列；**不宣称**交互优先级已支持。

7. **真实运行证据**：按票面，所有真实运行证据仍在统一接线后获取；本票只到 L1（真实 SQLite、纯逻辑、无渲染、无 provider）。

---

## 6. 声明

- 本收据自报**实际跑过**的命令与退出码；没有跑全量测试（全量需 MAIN 资源预约），没有跑浏览器或 UI 路径。
- 本票**不自签**独立外审，也不签任何阶段 PASS；A4 可独立复审，见证材料就是第 2、3 节的用例与变异记录。
- 本票**没有**实现任何调用方接线；第 4 节只是落点与建议改法。
- 第 5 节的六条限制是真实限制，不是待办清单里的软话。
