# NL-011-A4 集成阶段 · 把 scoped 核心变成真实生产共享准入 · 实施收据

派工：`task_e8cd1adaa085` / `ctx_b13ba33113a4` / `term_c7a54569-d428-4581-909e-4f67e77206c4`
实施合同：`Narralens/docs/execution/nl-011-queue-recovery/SHARED_MEDIA_ADMISSION_INTEGRATION_TICKET.md`（canonical，只读）
前序收据：`A4_SHARED_MEDIA_ADMISSION_RECEIPT.md`（scoped 核心，A4 前一阶段）
独立审查：`Narralens/docs/execution/nl-011-queue-recovery/NL011_A4_INDEPENDENT_REVIEW.md`

本收据只报本票范围内**实际跑过**的东西。未跑、未放行、未接线的部分写在第 7 节，不做推断式声明，也不自签任何阶段 PASS。

---

## 0. 写范围与磁盘 SHA256（交还前从磁盘重算）

工作目录：`/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`（`agent-driven/main-a-integration` 分支）

| 文件 | 本票角色 | SHA256 |
| --- | --- | --- |
| `src/host/media-admission.ts` | **新增**：准入策略、理由枚举、`expectJobId` 契约 | `80eddfcbc50d9ff3731bf7a698148f0d9e1e07d4adbafb89af1108fe30ea2cfa` |
| `src/host/projects/revision-store.ts` | **修改**：`claimMediaJob` 同事务决策 + `mediaHead()` 只读窥视 | `9809947c028c5eb42de13822b2a84fdd9d47a4b78fac68c99eeeeaccfdb4a639` |
| `src/host/persistent-job-store.ts` | **修改**：`claimMedia` 门面、`mediaHead()` 门面、观察者隔离 | `0368125eb22a9e902512d642f2ec2ad7da9c234fafac317858119015c6cce1d5` |
| `src/host/agent-driven/created-task-worker.ts` | **修改**：producer 接线（先窥视头，再按名领取） | `aee1903812a28d72517e96ae2cf9bad1b5490b1829da435d837988d16e28abdf` |
| `src/host/agent-driven/created-preview-worker.ts` | **修改**：producer 接线 | `66974d2ce3ae17a61fbd3495435ad4364ac3b20877239287e7bbbaa674287bfa` |
| `src/host/materialize/materialize-service.ts` | **修改**：producer 接线 | `6d1f4cc9828ac0e7eb1c8a4487cbdfe3dbadbf22ceae9395226f7a036d4cebd1` |
| `src/host/projects/project-creation-service.ts` | **修改**：producer 接线（直接 snapshot_publish 路径） | `2be9c7861ec95e007f81204d289fed5241dfa7e0cd02a8d5b8560207354ba8f2` |
| `tests/host/media-admission.test.ts` | **新增/修改**：35 例真实 SQLite 聚焦测试 | `e69e8cde41a65b02c09ae30da031c85ec9ff453ce33602920dbb6e3c37fcc021` |
| `tests/fixtures/media-admission-competitor.ts` | **新增**（前一阶段）：第二进程竞争夹具 | `ac76c24f20eff44db93d1c4fc95226c09884a1ae0509d599e55aa2d3dfc0de66` |
| `tests/agent-driven/integration/created-task-worker.test.ts` | **修改**：15 例（共享预算显式化 + 新增"不重复领取"一例） | `24a1f166f3e871e43aad87ec5db648b2e335b46d75d080a6401b72aef3a9a943` |
| `tests/agent-driven/integration/shared-media-admission-host.test.ts` | **新增**：真实 Host + 真实 Gateway 的不旁路证明 | `a4775732561c9a407f0b6e36bf27a1aceff7a7b5f37897d607a6314a23a5e3ea` |
| `docs/execution/nl-011-queue-recovery/A4_INTEGRATION_RECEIPT.md` | **新增**：本收据（**自指**：改这个文件就改它自己的哈希，最终值以 `worker_done` 附件为准） | 见 `worker_done` |
| `docs/execution/nl-011-queue-recovery/A4_INTEGRATION_BODY.txt` | **新增**：worker_done 正文（交还前重算） | `abb420ec972da73cb6618a59f4319d30c444a11afbbad08690e70c5f98a82c08` |

**诚实说明**：上表是**整份文件**的 SHA，因而也覆盖同一文件里本 lane 前序票（NL-011-A / A2 / B2 / B3）与别的 lane 的未提交字节。本票自己的落点逐个文件列在下面，评审可以按行核对。

- `src/host/media-admission.ts`：`MediaAdmissionReason` 增加 `HEAD_MOVED`；`MediaAdmissionRequest` 增加 `expectJobId`；`PREVIEW_CONSUMABLE_STEP_IDS` 与 `PREVIEW_RESEARCH_STEP_ID`（producer 的 step 白名单）。
- `src/host/projects/revision-store.ts`：`claimMediaJob` 的 `expectJobId` 拒绝分支（`:1460-1465`）、`mediaHead()`（`:1502-1513`）、`#isCreatedPreviewCandidate` 的 step 判据（`:1659-1661`）。
- `src/host/persistent-job-store.ts`：`claimMedia` 转发 `expectJobId`（`:147`）、`mediaHead()` 门面（`:156-167`）。
- `src/host/agent-driven/created-task-worker.ts`：`:59-71`（窥视头 → 按名领取 → 已在跑就不再领）。
- `src/host/agent-driven/created-preview-worker.ts`：`:190-197`。
- `src/host/materialize/materialize-service.ts`：`:370-390`（`#runOwned` 的准入分支）、`:805-830`（`#drainOnce`）。
- `src/host/projects/project-creation-service.ts`：`:56-77`（`drain`）、`:107-125`（`execute`）。

---

## 1. scoped 核心 → 生产共享准入：四件事在同一个事务里

`RevisionStore.claimMediaJob` 整体包在 `this.atomic(...)` 里（`atomic` = `BEGIN IMMEDIATE`，busy_timeout 5000，WAL）。同一事务内依次完成：

1. **占用量**：`#mediaOccupancy()` 从 `job` 的租约事实推导，谓词是 `kind IN ('render','materialize','snapshot_publish')` 且（`state='running'` 或（`state='cancel_requested'` 且 `lease_expires_at IS NOT NULL`）），不是内存计数器、不是容量表、不是第二张表。
2. **有效预算**：`#effectiveMediaCapacity()` = min(实例配置, 本次调用请求值, **durable 预算下限**)。下限来自 `job_event.payload_json $.media.budget` 的历史最小值，所以第二个 Host 进程在重启后仍被绑在更严的预算上；调用只能降、不能升。
3. **全局候选**：`#nextMediaCandidate()` 读**所有** producer 的已提交事实来判定归属（created_task / created_preview / materialize / project_creation 四类），再按「项目轮转 → 入队 `created_at` → `job_id`」排序。轮转的次序取自 durable 的 `job_event.event_id`（`running` 事件的插入序），不是时钟。
4. **领取 + 事件**：`tryAcquireLease` 的 CAS 与 `appendJobEvent(job_id,'running',…, {media:{budget,producer}})` 是同一次写。

**时钟在拿到写锁之后读**（`:1475`）。SQLite 竞争从结构化错误 `{code:"ERR_SQLITE_ERROR", errcode:5, errstr:"database is locked"}` 判定（`isSqliteBusyError` 只看 `code === "SQLITE_BUSY"` 会漏掉真实情况），竞争是 `LOCK_BUSY`（可重试的等待），**不写任何 failure/attention**，行仍是 `queued`、没有事件。

**提交后的观察者**：`PersistentJobStore.#notify` 对每个 listener 单独 try/catch，坏观察者不能吃掉已提交的领取结果。

**不窄化队列**：一个 producer 不是全局头的属主时得到 `NOT_YOURS`（不领、不改状态），它的属主在自己的下一轮 poll 取走它。四个 producer 都不再挑自己的队列。

---

## 2. 四个 producer 的接线

| producer | 入口 | 落点 |
| --- | --- | --- |
| created-task render | `CreatedTaskWorker.drain` | 先 `mediaHead()` 窥视头，再 `claimMedia({producer:'created_task', expectJobId:头})`；**已经在跑这个 job 时不再领**（否则每次 poll 都把 attempt 顶高，逼近 `max_attempts`） |
| created-preview render | `CreatedPreviewWorker.drain` | `claimMedia({producer:'created_preview'})`；准入内部套用 producer 自己的资格（prepared source、活的 run、**step 白名单**、research profile） |
| materialize | `MaterializeService.#drainOnce` / `#runOwned` | 领取全局头，再把头解析回自己的 materialization 行；不是自己的行就把租约还回去 |
| project creation（直接 snapshot_publish） | `ProjectCreationService.drain` / `execute` | 领取全局头，再按 `job_id` 解析回 `pending()` 的 reservation；没有 `created_task_input` 行也不需要（票据明确要求） |

**created-task 为什么用「窥视 + 按名领取」**：worker 可能正在跑一个被 reaper 回收又重新入队的 job。若直接领，等于对同一个 job 再领一次租约、把 attempt 顶高（旧写法会到 attempt 3），并让两个 processor 同时跑同一个 job。现在先读头（只读，不是第二个队列、没有表、没有定时器），若头是自己正在跑的 job 就跳过；若在读与领之间头动了，准入以 `HEAD_MOVED` 拒绝，**什么都不取**——调用方不会拿到一个自己没看过的 job。

**资格来自真实事实，不是调用方的说法**：preview 资格不是"输入存在"就算（要 prepared source → run 活着 → step 是 producer 渲染的那几个 → research profile 可用）；materialize 的 `materialization.job_id` 若不唯一就**拒绝**而不是取第一行；project creation 要「bootstrap command + project_transaction」双向绑定；两个 producer 同时声称一个 job 时**拒绝**而不是猜。

---

## 3. 真实 Gateway / Host 证明不旁路

`tests/agent-driven/integration/shared-media-admission-host.test.ts`（新增，1 例，真实 `NarralensHost` + 真实 `CreationApplication` + 真实 Gateway 路由）：

1. 用真实 `PersistentJobStore` 在真实数据库上写一个真实 media job 行并**真的拿到租约**（占用共享预算的那一个 slot）。
2. 通过**真实 Gateway** 再建一个 intake、确认、再 `POST /api/agent/v1/projects` → 202 受理。
3. 预算被占用期间持续轮询 2 秒：该 job 始终 `state='queued'`、`lease_owner=null`，**没有拿到自己的租约**；数据库里持有租约的 media job 只有占用者那一个。
4. 归还预算后同一个 job 收敛到 `succeeded`、`attempt=1` —— 证明这是**等待**而不是丢失。

四个 producer 在真实 Host 里都在跑（`CreationApplication.start()` 启动 project creation、created-task、created-preview 三个 producer），因此这条链证明的是生产接线本身没有旁路。

**静态核对**：全仓库里创建 media 类 job 的地方只有四处（`created-preview-worker.ts:107`、`created-task-store.ts:187`、`materialize-service.ts:224`、`project-creation-store.ts:122`），四处的 job 都由本票接线的 producer 领取。

---

## 4. 变异审计（这些测试有没有牙）

每一项都是：改生产代码 → 跑对应用例 → 记录红 → 还原。全部实际跑过。

| # | 变异 | 期望红的用例 | 实测 |
| --- | --- | --- | --- |
| 1 | 去掉 preview 的 step 白名单 | `does not claim a preview of a step the producer does not render` / `does not claim the research chapter pack for an ordinary run` | 两例都红（1 failed + 1 passed + 33 skipped） |
| 2 | 去掉 `expectJobId` 的 `HEAD_MOVED` 拒绝分支 | `refuses a head that moved between the read and the claim, and takes nothing` | 红（exit 1） |
| 3 | 去掉 durable 预算下限 | `binds the database to the smallest budget it has been claimed under` | 红（exit 1） |
| 4 | 把时钟读到写锁**之前** | `gives the waiting claim a live lease when the lock it waited for was free` | 红（exit 1）——见下方说明 |
| 5 | 去掉观察者隔离（try/catch） | `keeps a committed claim when an observer throws` | 红（exit 1） |
| 6 | 去掉 worker 的「已在跑就不领」守卫 | `does not take a second lease on the job it is already running` | 红（exit 1） |

关于第 4 项：原用例只断言"租约还活着"，一个**提前读**的时钟也能让它活着，所以它本来没有牙。已把断言收紧成「拿到的是一整条租约」：`lease_expires_at - 领取返回时刻 ≥ leaseMs - 500ms`。收紧后提前读时钟的变异确实变红（差 1.2 秒的等待量）。

第 6 项是新加的一例（`does not take a second lease on the job it is already running`）：worker 正在跑一个被回收又重新入队的 job 时，断言该 job 仍是 `queued` 且 `lease_owner=null`、processor 没有被调用第二次；等旧 processor 收尾后才以 attempt 2 重新领取。

---

## 5. 旧入口与额外受控路径依赖（完整报告）

**`PersistentJobStore.acquireLease` 仍然存在**，唯一的生产调用点是 `src/host/server.ts:1027`，它服务的是 **`proposal_comparison`** 作业（`this.jobs.create({projectId, kind:"proposal_comparison", …})`）。

- 这不是媒体旁路：票据与 `media-admission.ts` 都明确把 `proposal_comparison` 排除在共享资源之外（提案 provider 有自己的权威，不能被繁忙的渲染器挡住）。
- 该路径的租约与心跳（`ProposalJobLease`）是 NL-011-A 的既有实现，本票**没有触碰**，其聚焦测试 `tests/host/proposal-job-lease.test.ts` 12 例全绿。
- **结论：没有需要"先停该接线"的受控路径依赖。** 四个媒体 producer 的重活入口全部走准入，没有第二个队列、第二个调度循环、第二个 job 表。

其余既有入口的处理：

- `CreatedTaskStore.reapExpired` / created-task 的 `recover()`：仍是 producer 自己的恢复，**不领新租约**，不占预算；本票未改语义。
- `ProjectCreationService.drain` 的恢复环（`cancel_requested` / 过期租约）：只结算**自己**的作业，这些作业不持有租约，因此不占预算；重跑时经 `execute()` 走准入。
- `MaterializeService.recover()`：活租约的 running 行留给属主，queued/已回收的行重试时经 `run()` → `#runOwned` 走准入。

---

## 6. 实际命令与 exit

本票只跑聚焦测试，不渲染、不跑全量。

### 6.1 最终一批聚焦测试（一次运行，真实命令）

```text
npx vitest run --config vitest.config.ts --testTimeout=90000 \
  tests/host/media-admission.test.ts \
  tests/agent-driven/integration/created-task-worker.test.ts \
  tests/agent-driven/integration/shared-media-admission-host.test.ts \
  tests/agent-driven/integration/created-preview-publication.test.ts \
  tests/agent-driven/integration/research-disabled-preview.test.ts \
  tests/agent-driven/integration/observed-preview-stop.test.ts \
  tests/agent-driven/integration/project-creation-host.test.ts \
  tests/agent-driven/integration/project-creation-store.test.ts \
  tests/wave2/m3/materialize-service.test.ts \
  tests/agent-driven/integration/gateway-cancel-b2.test.ts \
  tests/agent-driven/integration/gateway-job-cancel.test.ts \
  tests/agent-driven/integration/created-task-runtime-recovery.test.ts
```

**exit 0**，`Test Files 12 passed (12)`，`Tests 162 passed (162)`：

| 测试文件 | 用例数 | 结果 |
| --- | --- | --- |
| `tests/host/media-admission.test.ts` | 35 | 全绿 |
| `tests/agent-driven/integration/project-creation-host.test.ts` | 14 | 全绿 |
| `tests/agent-driven/integration/created-preview-publication.test.ts` | 5 | 全绿 |
| `tests/wave2/m3/materialize-service.test.ts` | 29 | 全绿 |
| `tests/agent-driven/integration/project-creation-store.test.ts` | 36 | 全绿 |
| `tests/agent-driven/integration/gateway-cancel-b2.test.ts` | 4 | 全绿 |
| `tests/agent-driven/integration/gateway-job-cancel.test.ts` | 1 | 全绿 |
| `tests/agent-driven/integration/created-task-worker.test.ts` | 15 | 全绿 |
| `tests/agent-driven/integration/research-disabled-preview.test.ts` | 1 | 全绿 |
| `tests/agent-driven/integration/created-task-runtime-recovery.test.ts` | 5 | 全绿 |
| `tests/agent-driven/integration/shared-media-admission-host.test.ts` | 1 | 全绿 |
| `tests/agent-driven/integration/observed-preview-stop.test.ts` | 16 | 全绿 |

### 6.2 类型检查

```text
npx tsc --noEmit
```

**exit 0**（全仓库无类型错误）。

### 6.3 变异审计的真实命令（每一项：改 → 跑 → 记录红 → 还原）

```text
# 1 去掉 preview 的 step 白名单
npx vitest run --config vitest.config.ts --testTimeout=60000 tests/host/media-admission.test.ts -t "step the producer does not render"    # exit 1
npx vitest run --config vitest.config.ts --testTimeout=60000 tests/host/media-admission.test.ts -t "chapter pack"                          # exit 1
# 2 去掉 expectJobId 的 HEAD_MOVED 分支
npx vitest run --config vitest.config.ts --testTimeout=60000 tests/host/media-admission.test.ts -t "head that moved"                        # exit 1
# 3 去掉 durable 预算下限
npx vitest run --config vitest.config.ts --testTimeout=60000 tests/host/media-admission.test.ts -t "smallest budget it has been claimed under" # exit 1
# 4 把时钟读到写锁之前
npx vitest run --config vitest.config.ts --testTimeout=60000 tests/host/media-admission.test.ts -t "gives the waiting claim a live lease"     # exit 1
# 5 去掉观察者隔离
npx vitest run --config vitest.config.ts --testTimeout=60000 tests/host/media-admission.test.ts -t "keeps a committed claim when an observer throws" # exit 1
# 6 去掉 worker 的「已在跑就不领」守卫
npx vitest run --config vitest.config.ts --testTimeout=60000 tests/agent-driven/integration/created-task-worker.test.ts -t "does not take a second lease" # exit 1
```

每一次变异后都把生产文件从备份原样还原（`cp` 覆盖回原字节），还原后再跑一次对应用例确认绿。

### 6.4 运行中出现的失败及其处置（如实记录）

- `tests/agent-driven/integration/project-creation-store.test.ts` 在 **默认 5 秒超时**下出现过 1～3 例 `Test timed out in 5000ms`，**且两次运行红的用例互不相同**（第一次是 `does not mint a source proof for false native metadata: fps`，第二次是 `does not commit a proved snapshot when its author-source publication is replaced or absent`）。用 `--testTimeout=60000` 重跑同一文件：**36/36 全绿**（该文件与媒体准入无关：它测的是 source proof 校验与文件发布）。结论：机器负载下的**超时抖动**，不是本票改动引入的行为破坏。
- 本票改动后 `created-task-worker.test.ts` 曾有两例红：①「一个 slot 空出来时另一个 processor 仍在忙」——共享预算默认 1，而该用例要两个重活并行，已把该用例的夹具 Host 预算**显式**设为 2（断言未改）；②「被回收的租约以新的 attempt 重新领取」——旧写法领了又放，attempt 被顶到 3，已改为「先窥视全局头、再按名领取、已在跑就不领」，用例现绿（attempt 2）。

---

## 7. 未跑 / 未放行 / 已知限制

- **未跑**：任何渲染、任何全量测试、任何 GPU/重负载测试。本票只跑聚焦套件（按派工要求「只跑聚焦测试，不渲染」）。
- **未放行**：L2 / L3 / R6 等任何阶段 PASS 不由本收据自签；本收据不构成独立外审结论。
- **已知限制 1**：created-task producer 的 worker 自身 slot 上限仍是 1..2（`CreatedTaskWorker` 的 `capacity` 选项），而**共享预算默认是 1**。两者取小：默认配置下同一 Host 同时只会有一个重活。这不是缺陷，是「唯一预算、默认 1」的直接后果；`tests/agent-driven/integration/created-task-worker.test.ts` 里那例「一个 slot 空出来时另一个 processor 仍在忙」的用例因此把夹具 Host 的预算**显式**设为 2（断言一字未改，只改夹具 Host 的配置）。
- **已知限制 2**：占用量的谓词**不比较租约是否已过期**。一个租约已过期、但尚未被 reaper 回收的作业（`state='running'`）**仍然占预算**（保守方向：宁可少开也不重叠）；而一个已被 reaper 回收、重新入队（`state='queued'`）的作业**不占预算**——此时它的旧 producer 可能还在收尾，新作业已经开始，二者在预算上有一个短暂的重叠窗口。
- **已知限制 3**：`#mediaProjectLastClaim` 用 `job_event.event_id` 的 MAX 作为项目轮转次序，依赖 `running` 事件的插入序；历史库若被外部改写事件序，轮转次序会随之改变（这不是本票引入的）。

---

## 8. 交还

本收据是**实施候选**，不是独立外审结论，也不构成任何阶段的 PASS。自签独立复核与放行由 MAIN / Codex 按流程给出。

已发 `worker_done --outcome succeeded`，附本收据路径与本票全部改动文件的 SHA256（第 0 节）。
