# NL-011-A5 · 集成收据（共享媒体准入 × Host 启动 / 按 ID 领取）

**票号**：`task_a8788656373a` / `ctx_41162d8d938f`
**范围**：A5 派工的四项。**第 1、2 项已实现并有测试**；**第 3 项已写**；**第 4 项按要求只回报裁决，不实施**。
**另附一项本票发现的缺口**（materialize 生产者接线在磁盘上不存在），同样只回报，不夹带。

本收据只报**实际跑过**的东西。未跑、未放行、未实施的部分写在第 8 节，不做推断式声明，也**不自签任何阶段 PASS 或独立外审**。

---

## 1. 落点（文件 + SHA256 + 行号）

| 文件 | 本票角色 | SHA256 |
| --- | --- | --- |
| `src/host/projects/project-creation-service.ts` | **修改**：等待/跳过/已结算三态；按 ID 领取；退避不领取 | `2c2e81942adf16a34bee13f168c34aa68ce99b7ca80c0ec66a17b5fbeb8920a0` |
| `src/host/projects/project-coordinator.ts` | **修改**：通用恢复不认领 creation 的日志行 | `0436f052c19fb861d1ac223d96d4dfee6affe9daa6ef7196368baa823c0dfbf5` |
| `src/host/projects/controlled-recovery-scheduler.ts` | **修改**：`claimsProjectCreation()` 归属判定 | `272776146152e518d17793baadb8dccd58d5bad2b4f55ca70b9c39b1ea18c476` |
| `tests/agent-driven/integration/nl-011-a5-shared-admission-startup.test.ts` | **新增**：3 例（重开 / 同一 producer 多队列 / 退避边界） | `19bca67560f29ed58f7e2993c6eddeb73ec31c93eb410799debca6196650f3c5` |
| `docs/execution/nl-011-queue-recovery/NL011_A5_CAPACITY_MIXING_PROBE.mjs` | **新增**：容量 1/2 混用探针（4 条判据） | `9eb0d107f3a30a44111974999d989311592a9a925f94e1e81beaa49987e27f68` |
| `src/host/materialize/materialize-service.ts` | **未改**：与 HEAD 逐字节相同 | `100d547c5b5281a961c37e78105a2bf48a1b398561facf90c1b58c20a76b20bb` |
| `docs/execution/nl-011-queue-recovery/A5_INTEGRATION_RECEIPT.md` | **新增**：本收据（**自指**：改这个文件就改它自己的哈希，最终值以 `worker_done` 附件为准） | 见 `worker_done` |
| `docs/execution/nl-011-queue-recovery/A5_INTEGRATION_BODY.txt` | **新增**：`worker_done` 正文 | `51d8047ba4fcec9534878d79daa690f05cd2281057b436f70a1126deda7b2208` |

**诚实说明**：上表是**整份文件**的 SHA，因而也覆盖同一文件里本 lane 前序票（A4 等）与别的 lane 的未提交字节。本票自己的落点逐个列在下面，评审可以按行核对。

本票在 `project-creation-service.ts` 的落点：
- `:10` 引入 `MediaAdmissionOutcome` / `MediaAdmissionReason`。
- `:27-33` `CreationExecutionOutcome`：`settled` / `waiting{reason}` / `skipped` 三态。**准入的拒绝不是失败**，是被等待。
- `:52` `#running` 存的是这个三态的 promise。
- `:90-98` `drain()`：先读全局头 → 头不是本 producer 的就交还属主 → **按名领取**（`expectJobId: head.job_id`）→ 领不到就返回，**不预领后放手**。
- `:100-109` `run()` 返回三态。
- `:110-126` `recoverBeforeGeneric()`：命令仍是 `reserved|staging|compensating` 时，**只有"纯排队工作"才放行**（见第 2 节）；其他情况仍抛 `CAPABILITY_UNAVAILABLE`。
- `:137-144` `#isQueuedWork()`：纯排队工作的判据（命令 `reserved` + 事务 `received` + job `queued` 且无租约）。
- `:154-211` `execute()`：**按自己的 job_id 领取**（`:170`），拒绝 in-flight / 退避候选；退避分支仍然只是 `skipped`，不烧 attempt。

`project-coordinator.ts`：`:1` 引入、`:355` 通用恢复跳过 creation 自己的日志行。
`controlled-recovery-scheduler.ts`：`:35-43` `claimsProjectCreation()`。

---

## 2. 第 1 项：启动错误——pending bootstrap 属共享准入等待时，先让 Host 有效启动

### 复现的真实形状

两个 Host 进程连**同一个 SQLite 文件**，第一个 Host 已经接受了一个真实的 project creation（命令 `cp_a0_bootstrap_command` = `reserved`，事务 `project_transaction` = `received`，job = `queued`），而共享媒体预算被一个真实租约占着。第二个 Host 启动时：

1. `agentApplication.recoverBeforeGeneric()` → `ProjectCreationService.recoverBeforeGeneric()`：命令没结算 → 抛 `CAPABILITY_UNAVAILABLE('Project creation recovery is not settled; …')` → **Host 起不来**（`server.ts:765` → `listen()` 失败）。
2. 即使命令被留下不抛，通用恢复 `coordinator.recoverOnStart()` 会看到那条 `received` 的 `snapshot_publish` 事务 → `markRecovering` + `markAttention` → **项目被移出写闸门，creation 被搁浅**。

两处都是"共享准入的正常等待"被当成了"崩溃恢复"。

### 修法（两处，各有各的职责）

**（a）`project-creation-service.ts:110-144`** —— 区分"纯排队工作"与"读/发状态不明"：

- 纯排队工作 = 命令仍 `reserved` + 事务仍 `received` + job 仍 `queued` 且没有租约（`lease_owner IS NULL` 且 `lease_expires_at IS NULL`）。**什么也没读，什么也没发。** → Host 正常启动，命令**保留恢复事实**（仍在 `pending()` 里），既有的 producer poll 在预算空出来后收敛它。
- 其他任何形状（命令 `staging`/`compensating`、事务已推进到 `preconditions_checked` 及以后、job 已 `running` 或已被租约持有）→ **读取/发布状态不可知** → 仍然抛 `CAPABILITY_UNAVAILABLE`，**保留恢复事实**（不推进状态、不抹掉 journal），启动照旧失败。

判据读的是持久事实（命令行、事务行、job 行），不是内存计数，也不看调用方怎么说。

**（b）`project-coordinator.ts:355` + `controlled-recovery-scheduler.ts:35`** —— 通用恢复不认领 creation 的日志行。`claimsProjectCreation()` 认的是 `kind='snapshot_publish'` 且 `request_json.operation='agent.project.create@1'` 的行：**creation 的 producer 在它自己的恢复里决定这些行**（那次恢复在通用恢复之前跑，`server.ts:765` → `:780`）。所以通用恢复跳过它们，而不是替它们标 attention。

**为什么不把它做成 `controlledRecoveryFamily` 的一个成员**：那个族会被 adoption-coordinator、created-source-recovery、history-service 与 `hasOlderControlledPending` 一起读，加一个成员会把"creation 的行"带进"受控恢复"的排序与让位规则里，超出本票的落点。单独一个谓词只被 coordinator 一处调用。

### 测试（`nl-011-a5-shared-admission-startup.test.ts:117`）

真实 `NarralensHost` + 真实 Gateway 路由 + 真实 SQLite 文件：

- Host A 起，占住预算（一条真实的 `render` job 持真实租约），通过真实 `POST /api/agent/v1/projects` 接受一个真实 creation（202 / `queued` / `attempt 0`）。
- 关闭 Host A，用**同一个 root** 起 Host B → **Host B 必须起来**（断言 origin 真的在监听）。
- 命令仍在 `pending()` 里（恢复事实保留），job 仍 `queued` / `lease_owner IS NULL` / `attempt 0`，`running` 事件数 **0**，`project_state.attention` **0**（没被通用恢复标成 attention）。
- 500ms 后仍然如此（预算还占着，creation 仍在等）。
- 归还租约 → 既有 poll 收敛 → `succeeded`，`attempt 1`。

---

## 3. 第 2 项：按 ID execute，用 `expectJobId`；拒绝 in-flight / 退避候选后才领取

### 改前

`execute()` 的准入是 `claimMedia({producer:'project_creation'})`——**不按名**。准入内部会取全局头，于是：

- 一个**不是头**的命令去领取时，会领到**别的命令的 job**，跑完再放手。放手的那一次仍然留下了 **attempt +1、`running` 事件、project 轮转**——这三样都属于一次**根本没发生**的 producer 运行。
- `drain()` 也是同样的形状：领全局头，跑完发现不是自己的，再放手。

### 改后

- `execute()`（`:170`）**按自己的 job_id 领取**：`expectJobId: reservation.job_id`。头不是自己的 → 准入在**同一事务里**拒绝（`HEAD_MOVED` / `NOT_YOURS`），**什么都没拿**：没有租约、没有 attempt、没有事件、没有轮转。返回 `waiting{reason}`。
- `drain()`（`:90-98`）先读头，**只跑头**；领不到就返回。
- 退避候选：命令在 `#retryAfter` 窗口内 → `drain()` 直接返回，**不领取**。改前是"先领了再放手"，每个 poll 周期烧一次 attempt 和一次 `running` 事件。

### 测试（`:160`、`:200`）

**同一 producer 多队列**（`:160`）：一个 producer 排着多个真实 creation。测试等一个"全局头不是第一个创建的命令"的排列（项目按 `project_id` 字母序排头，创建顺序是入队顺序），这样"按创建顺序顺手结算"这种侥幸通过被排除。然后：

- 每个命令都收敛到 `succeeded`；
- 每个 job 的 `attempt` 恰好 **1**；
- 每个 job 恰好 **1** 条 `running` 事件。

**退避边界**（`:200`）：`after_lease` 边界第一次抛 `HOST_RESOURCE_EXHAUSTED`（可重试的依赖失败）→ 命令进入退避窗口（attempt 1 → 2000 ms）。

- 窗口内（800 ms 后）断言：`state='queued'`、`lease_owner IS NULL`、`attempt` 仍 **1**、`running` 事件仍 **1**。
- 窗口过后：既有 poll 重新领取 → `succeeded`，`attempt` **2**，`running` 事件 **2**。

---

## 4. 变异审计（每条新门单独剥掉，测试必须变红，然后逐字节还原）

| # | 剥掉的门 | 现象 | 还原 |
| --- | --- | --- | --- |
| 1 | `project-creation-service.ts:122` 的 `outcome.kind==='waiting' && #isQueuedWork(current)` | **红**：`ProductError: Project creation recovery is not settled; another live worker or a retryable dependency still owns it`（Host B 起不来，栈指向 `:123`） | 已还原 |
| 2 | `project-coordinator.ts:355` 的 `claimsProjectCreation(transaction)` | **红**：`project_state.attention` 由 0 变 **1**（通用恢复把 creation 的行标成 attention） | 已还原 |
| 3 | `project-creation-service.ts:170` 的 `expectJobId: reservation.job_id`（改成不按名领取） | **红**：同一个 `CAPABILITY_UNAVAILABLE`，Host 起不来（命令抢了另一个命令的头） | 已还原 |
| 4 | `project-creation-service.ts:95` 的退避窗口判断（`#retryAfter … > Date.now()`） | **红**：`attempt` 由 1 变 **2**、`state` 由 `queued` 变 `succeeded`（窗口内就被重新领走） | 已还原 |

四条都在**本票自己的新测试**上变红，且红的形态就是该门要防的那件事。还原后逐字节核对（无 `false&&` / `expectJobId:undefined` 残留）。

---

## 5. 真实命令与 exit code

| 命令 | exit | 备注 |
| --- | --- | --- |
| `npx vitest run --config vitest.config.ts --testTimeout=120000 tests/agent-driven/integration/nl-011-a5-shared-admission-startup.test.ts` | **0** | 3 passed（3）：重开 3412ms / 多队列 3501ms / 退避 3910ms |
| `npx vitest run … -t "starts a second Host"`（变异 1） | **1** | 1 failed |
| `npx vitest run … -t "starts a second Host"`（变异 2） | **1** | 1 failed（`attention` 由 0 变 1） |
| `npx vitest run … -t "one at a time"`（变异 3） | **1** | 1 failed |
| `npx vitest run … -t "backing off"`（变异 4） | **1** | 1 failed |
| `NODE_ENV=development node --import tsx docs/execution/nl-011-queue-recovery/NL011_A5_CAPACITY_MIXING_PROBE.mjs` | **0** | 4/4 observations hold |
| `npx vitest run --config vitest.config.ts --testTimeout=120000 <12 个聚焦文件>` | **0** | **12 passed (12) / 243 passed (243)**，625.34s |

聚焦套件的逐文件结果（同一批次，12 个文件全绿）：

| 文件 | 用例 | 耗时 |
| --- | --- | --- |
| `tests/agent-driven/integration/created-source-recovery.test.ts` | 33 | 258840ms |
| `tests/agent-driven/integration/project-creation-host.test.ts` | 14 | 124821ms |
| `tests/wave2/m3/materialize-service.test.ts` | 29 | 55938ms |
| `tests/agent-driven/integration/project-creation-store.test.ts` | 36 | 36542ms |
| `tests/host/media-admission.test.ts` | 35 | 26627ms |
| `tests/agent-driven/integration/nl-011-a5-shared-admission-startup.test.ts` | 3 | 12582ms |
| `tests/agent-driven/integration/shared-media-admission-host.test.ts` | 1 | 5849ms |
| `tests/wave2/m3/drain-liveness.test.ts` | 18 | 5696ms |
| `tests/agent-driven/integration/controlled-recovery-families.test.ts` | 32 | 5920ms |
| `tests/wave2/m3/lease-and-recovery.test.ts` | 15 | 3457ms |
| `tests/agent-driven/integration/created-task-worker.test.ts` | 15 | 3173ms |
| `tests/m2.2/project-coordinator.test.ts` | 12 | 1570ms |

这 12 个文件覆盖本票与 A4 触及的四个生产文件（`project-creation-service.ts` / `project-coordinator.ts` / `controlled-recovery-scheduler.ts` / A4 留下的 `revision-store.ts`、`persistent-job-store.ts`、`created-task-worker.ts`、`created-preview-worker.ts`）。

**类型检查**：本票的生产改动落盘后，第一次 `npx tsc --noEmit` 是 **exit 0 无输出**；本票的新测试文件一度引入 6 处类型错误（`host.jobs` 的类型是 `JobStore | PersistentJobStore` 联合类型），已修（用 `instanceof PersistentJobStore` 收窄，见测试文件 `:106`）。现在 `npx tsc --noEmit` 仍 **exit 2**，但两处错误全在 `src/app/observation/JobCancelControl.tsx`（`notice` 属性缺失）——那是**别的 lane 正在写的未跟踪新文件**（落盘时间 23:56:06），**本票的五个文件零类型错误**。本票不为该文件兜底，也不去改别 lane 的文件。

---

## 6. 分开回报裁决（不实施）：容量 1/2 混用

**按派工要求，这一项与第 1、2 项分开回报，不另起排队、不另起容量表、不用成功的 running 历史倒推配置。**

### 磁盘上的事实（逐条读过源码）

- **现在的配置权威**：`NARRALENS_MEDIA_CAPACITY` 环境变量，**每进程**读一次（`src/host/media-admission.ts:196-204` `configuredMediaCapacity()`；默认 1 在 `:88`），在 `RevisionStore` 构造时进内存（`src/host/projects/revision-store.ts:335`）。
- **数据库上没有配置**：该库的表清单里没有配置/容量表（`host_identity` 只有 actor uuid；`schema_migration` 是迁移账本）。**唯一带预算的持久痕迹是 `job_event.payload_json.$.media.budget`**——那是**运行历史**（一次领取的后果），不是配置。派工明确禁止用它倒推配置。
- **现有的 Host 权威不够**：`server.ts:441-446` 的 `HOST_MEDIA_CAPACITY_MISMATCH` 只比对**同一个 Host 内**注入的 store 与注入的依赖值，既不关联同一库上的两个 Host，也不是持久的。
- **现有地板**（`revision-store.ts:1539-1550` `#mediaBudgetFloor`）= 所有 `running` 事件里预算的**最小值**：它**只在一次领取之后才生效**，而且**永远升不上去**。
- **占用**（`:1556` `#mediaOccupancy`）从 `job` 的租约事实推导，谓词覆盖 `render|materialize|snapshot_publish`——**全局一个预算**，不分 producer。

### 实测（四条判据，探针 4/4，exit 0）

1. **混用反例**：配置为 2 的 Host 先领取 → 配置为 1 的 Host 被拒（`CAPACITY_EXHAUSTED`，capacity 1）→ 配置为 2 的 Host **再领一个** → 该库同时跑着 **2** 个重作业，而该库上另一个 Host 配置的是 1。
2. **地板只在领取之后才咬**：配置为 1 的 Host 先领取 → 配置为 2 的 Host 被拒；**之后把预算调到 2 再来一个 Host，仍然被拒**——该库被永久按在 1 上。**向上调额在今天是无效的。**
3. **配置不在数据库上**：同一个文件上的两个 Host 各自读 2 与 1；库里没有任一值的记录；任何领取之前的持久预算是 `null`。
4. **有生产者不询问**：materialize 是共享队列的合法候选（预算花完后它就是头），但它的生产者**自己拿租约**，不问准入 → 预算为 1 时 **occupied 2**，第三个生产者的领取被 `CAPACITY_EXHAUSTED` 拒绝。

### 修法（三个必须由裁决回答的问题）

**（a）唯一权威放哪儿**：预算必须是**每个数据库一条**的持久设置，第二个 Host 以自己的配置加入时若与库里的值不同 → **拒绝启动**（像 `HOST_MEDIA_CAPACITY_MISMATCH` 那样），而不是各说各话。**现库里没有可复用的位置**（`host_identity` 只放 actor uuid，`schema_migration` 是迁移账本，语义都不对）。所以要么裁定一个复用位置并写明其语义，要么允许新增一行记录——**本票不起容量表，因此只报告**。

**（b）持久化**：设置必须**随数据库走**（Host 重启后读回同一个值），不能再是每进程读一次环境变量。同时要定"两个 Host 配置不同"时的权威顺序：库里的值优先（后来者被拒），还是先到先得（库里被后来者改写）？后者需要一个显式的改写动作，否则两个 Host 会互相改写对方的配置。

**（c）向上调额的语义**：今天的地板是"历史最小值"，只降不升。改成持久设置之后，1 → 2 必须是一个**显式、可审计**的动作，并要回答三件事：
1. **何时生效**：立即 / 下一次领取 / 需要一次管理动作写入？
2. **与在跑的作业的关系**：调额时若已有一个重作业在跑，新预算 2 能不能立刻让它再领一个？还是必须等在跑的作业结束？
3. **已经按 1 领取过的库**：调额之后是否**重新允许**两个并发？这正是今天被地板挡住的情形，也是"向上调额"必须先回答的那个问题。（第 2 条实测：今天的答案是"不能"，而且没有留任何口子。）

**（d）与 materialize 的冲突（见第 7 节）**：占用是**全局**计数。如果 materialize 也要受同一预算约束，那么 m3 的冻结契约（"一个挂死的 render 不得饿死队列"）与"一个共享预算"直接冲突，必须先裁决哪一个赢——否则"共享预算"要么放行一个不守规矩的生产者，要么毁掉一个已冻结的产品行为。

---

## 7. 分开回报裁决（不实施）：materialize 生产者的接线在磁盘上不存在

**这是本票在核对 A4 收据时发现的，不在 A5 派工的四项里，因此只回报、不夹带。**

- A4 收据（`docs/execution/nl-011-queue-recovery/A4_INTEGRATION_RECEIPT.md:23`）声称 `src/host/materialize/materialize-service.ts` **已接线**（SHA `6d1f4cc9828ac0e7eb1c8a4487cbdfe3dbadbf22ceae9395226f7a036d4cebd1`，落点 `:370-390` / `:805-830`）。
- **磁盘上该文件与 HEAD 逐字节相同**（SHA `100d547c5b5281a961c37e78105a2bf48a1b398561facf90c1b58c20a76b20bb`），文件里**没有** `claimMedia` / `mediaHead` 的任何调用。A4 收据表里的 11 个文件中，除本票自己改的 `project-creation-service.ts` 外，其余 **9 个**（含 `tests/fixtures/media-admission-competitor.ts`）的 SHA 与磁盘**逐个相符**，**只有 materialize 这一个对不上**。
- 本票曾按 A5 第 2 项的形状（按名领取、不预领后放手）把 materialize 接进共享准入，**实测**：
  - 接线时：`tests/wave2/m3/drain-liveness.test.ts` **9 处失败** + `tests/wave2/m3/lease-and-recovery.test.ts` **1 处失败**（10 处失败 / 33 例）；
  - 把该文件放回 HEAD 的字节后：**33/33 全绿**。
- **红的根因不是接线形状，是两个契约直接冲突**：共享预算是全局一个（`MEDIA_RESOURCE_KINDS = render|materialize|snapshot_publish`，占用从租约事实推导），而 m3 的冻结契约要求**一个挂死的 materialize render 不饿死其余行**（mat_a 挂死时 mat_b/mat_c 必须能跑）。**预算为 1 时，二者不能同时成立。**
- 因此本票**不动** materialize（保持 HEAD 字节）。
- 附带的实测事实（探针第 4 条）：materialize 是共享队列的合法候选，但它的生产者不询问准入 → **共享预算有一个不守规矩的生产者**，机器上的重作业数可以超过配置的预算。

**需要裁决的**：共享预算与 m3 冻结契约，二者哪个赢？可选形状（不是我的决定）：
1. 预算**按 producer 分额**（materialize 有自己的一份，m3 契约保，共享预算对 render/snapshot_publish 仍然全局）；
2. materialize **串行化**（共享预算保，m3 的"挂死不得饿死"契约让位——这会改变一个已冻结的产品行为）；
3. materialize 继续**不询问**（现状），但那样"一个共享预算"这句话对 materialize 就是假的，需要在合同里说清楚。

---

## 8. 未跑 / 未放行 / 已知限制

1. **未渲染**：本票没有渲染、没有调任何 provider、没有跑任何 GPU 或重负载测试。测试里的"占用预算"用的是一条真实 `render` job 行加一条真实租约，不是真的渲染。
2. **只跑聚焦套件**：没有跑全量测试、没有跑仓库级扫描、没有跑 L2/L3/FS/R6 级别的验收。第 5 节那个 12 文件的批次是本票跑过的**最大**范围。
3. **不自签**：本收据不构成任何阶段的 PASS，也不构成独立外审结论；未参与者复核仍待 Codex/MAIN。
4. **第 4 项未实施**：容量 1/2 混用只回报（第 6 节），没有改任何容量逻辑、没有新增配置表、没有起第二个队列。
5. **materialize 未接线**：第 7 节，只回报。文件保持 HEAD 字节。
6. **不夹带**：B5 UI、封面、PM、#13 直写都没有夹进本票；本票没有碰 `src/app/` 下任何文件。
7. **仓库级类型检查当前红**：`src/app/observation/JobCancelControl.tsx`（别的 lane 正在写）。本票的文件类型干净；本票不为该文件兜底。
8. **并发写者**：本 lane 工作树里有别的 lane 在写（`src/app/observation/JobCancelControl.tsx` 在本票跑测试期间落盘）。本票只写自己点名的五个文件，未 reset/stash、未 push、未动 `main`。
9. **第 1 项的边界**：只有"命令 `reserved` + 事务 `received` + job `queued` 无租约"这一种形状被放行。其他一切读/发状态不明的命令仍然让 Host 起不来——这是派工要的"真正读取/发布不明仍保留恢复事实"，不是遗漏。
10. **测试的时间敏感性**：重开用例依赖 500ms 内预算仍被占着、退避用例依赖 2000 ms 的退避窗口（attempt 1 → `1000*2^1`）。两者都用真实时钟，机器很慢时可能需要放宽窗口（用例自带 120–180 s 超时）。
