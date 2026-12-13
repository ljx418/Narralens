# NL-011-A6 · 物化生产者的共享准入（收据）

**票号**：`task_a8788656373a` / dispatch `ctx_3189fac593af`
**派工范围**：先核当前盘面 → 补回 `MaterializeService` 的精确 `expectJobId` 入口（不重写其他票）→ 补「同库已占槽下真实物化不领、槽释放后同 Job 证明」→ 1/2 预算混配仍待方案，只回报裁决 → 优先小回归、禁真实编码。
**本收据只报实际跑过的东西。** 未跑、未放行、未实施的部分写在第 8、9 节；**不自签任何阶段 PASS，也不自签独立外审**。

---

## 1. 落点（文件 + SHA256 + 行号）

| 文件 | 本票角色 | SHA256 |
| --- | --- | --- |
| `src/host/materialize/materialize-service.ts` | **修改**：物化生产者接入共享准入（按名领取 + 拒绝即什么都没取 + drain 收敛） | `605657d79a70b1ab5a62953d308f9d6d753a6b95e805f47ceee8528f2183b8d5` |
| `tests/agent-driven/integration/nl-011-a6-materialize-admission.test.ts` | **新增**：2 例（占槽不领 + 槽释放后同 Job 证明；同一时刻只跑一个物化） | `2e5eac8e4aae73166680fcdfac015e220942ab5ad7512f8075bb94821f728f95` |
| `docs/execution/nl-011-queue-recovery/A6_MATERIALIZE_ADMISSION_RECEIPT.md` | **新增**：本收据（**自指**：改它就改它自己的哈希） | 见 `worker_done` |
| `docs/execution/nl-011-queue-recovery/A6_BODY.txt` | **新增**：`worker_done` 正文 | `7dd3b1702cb8fa9370a7b524dc8a003a27ace7cca29cc254fc4593e61b048bdb` |
| `docs/execution/nl-011-queue-recovery/A6_GREEN_SUITES.txt` | **新增**：绿批日志（4 文件 49 例） | `bab1dc7a9d1d987c120802269f85982c9c2da3c20dc183ca352b9218d4638337` |
| `docs/execution/nl-011-queue-recovery/A6_REGRESSION_SUITES.txt` | **新增**：回归日志（7 文件 145 例） | `d1da15b24ec45584e719e26148613617e9eee13f0f405c878aa95aeb6ed077ad` |
| `docs/execution/nl-011-queue-recovery/A6_FROZEN_DRAIN_LIVENESS_CURRENT.txt` | **新增**：冻结 m3 文件在当前字节下的日志（10 红 / 8 绿） | `cdf3bcd6335c6fec0422ee2672191789298b8c48f43169b31f922d6c64f2803d` |
| `docs/execution/nl-011-queue-recovery/A6_BASELINE_DRAIN_LIVENESS_AND_NEW_TEST.txt` | **新增**：基线日志（同一工作树其余字节 + HEAD 的 `materialize-service.ts`：冻结文件 18/18 绿、新测试 1 红） | `7e85f79899a4906f52ac09ec2232791943089aef3e9fc5fcbdc7a38be46f2da4` |
| `docs/execution/nl-011-queue-recovery/A6_MUTATION_NEW_TEST_RED.txt` | **新增**：变异审计日志（把旁路装回去，新测试 2 例都红） | `a9d206e5e19c8bf5b3f4090443d453e805f4fac123bfac8ea92f5b1c482a57b1` |

**诚实说明**：上表是**整份文件**的 SHA。`materialize-service.ts` 在本票之前就带着 A4/A5 lane 的未提交字节；本票自己的改动只在下表的行号上，`git diff` 可逐行核。

本票在 `src/host/materialize/materialize-service.ts` 的落点：

| 行 | 落点 |
| --- | --- |
| `:9` | `import type { MediaAdmissionOutcome } from "../media-admission.js";` |
| `:333` | `run(materializationId, owner, claim?)`：drain 先领好的准入结果随行传下去，避免同一次运行里再问一次预算 |
| `:364-383` | **新增 `#claim(jobId, owner, leaseMs)`**：`jobs.claimMedia({ owner, leaseMs, producer: "materialize", expectJobId: jobId, clock })`。时钟在写锁内读（锁等待不能吃掉即将拿到的租约） |
| `:385-400` | `#runOwned(...)`：准入未中即 `return { state: <job 当前状态>, quarantined: false }`——**什么都没取**：没有租约、没有 attempt、没有 `running` 事件，行保持 `queued` |
| `:771-782` | **新增 `#waitingForTheBudget()`**：数还等着预算的行（job 仍 `queued` 的可运行行） |
| `:785-822` | `#drainLoop(limit)`：以「等待行数是否减少」判定这一趟有没有进展；无进展即停（不自旋）；异常仍记 `materialize.drain` 诊断（**记诊断的代码在 try 内**，否则一次抛出会变成拒绝而不是诊断） |
| `:835-866` | `#drainOnce(limit)`：**按名逐行领取**（`expectJobId: row.job_id`）；被拒就跳过该行，**不预领后放手** |

---

## 2. 先核当前盘面（派工第一句）

| 核对项 | 盘面事实 | 证据 |
| --- | --- | --- |
| A5 的三个焦点是否还成立 | 成立。`tests/agent-driven/integration/nl-011-a5-shared-admission-startup.test.ts`（SHA `19bca675…`）在本票前后都 **3/3 绿** | §6 表第 3 行 |
| A6 独审的阻塞项 1（物化绕过共享准入） | **成立**。HEAD 的 `materialize-service.ts` blob = `100d547c5b5281a961c37e78105a2bf48a1b398561facf90c1b58c20a76b20bb`，与 A6 独审引用的 SHA 相同；该文件里没有任何 `claimMedia` / `expectJobId` / `mediaHead` 调用，`#runOwned` 直接 `jobs.acquireLease(...)` | 基线树 `/tmp/a6-base` 的 `git show HEAD:…` 的 SHA |
| A6 独审的阻塞项 2（1/2 混配） | **仍成立**，本票按派工**只回报裁决，不实施**（第 9 节） | §9 |
| 本票是否越界 | 只改 `materialize-service.ts`（生产者侧）与新增测试。**没有动** `RevisionStore` / `PersistentJobStore`（MAIN 持有的公共合同）、没有动 `server.ts`、没有动其他 producer、没有碰 B5 UI / 封面 / PM / #13 直写 | `git status --short` |

**基线树的做法**：`/tmp/a6-base` 是当前工作树的副本（`src`/`tests`/`fixtures`/`contracts` + 配置，`node_modules` 为符号链接），只把 `src/host/materialize/materialize-service.ts` 换成 HEAD 的字节。因此基线与当前之间**只有这一个文件的差别**，归因不靠推理。

---

## 3. 修法（为什么物化必须进共享预算）

**权威依据（canonical 文档，非本票自拟）**：

- `docs/execution/nl-011-queue-recovery/QUEUE_ADMISSION_CONTRACT.md:13`：「将 native render、snapshot_publish 中的媒体重操作及 materialize 归入本机媒体资源类，默认同机重型并发 1」；`:20`：「重型执行串行」。
- `docs/execution/nl-011-queue-recovery/PRODUCER_RECOVERY_MAP.md:9`：物化现在的容量与 created worker 独立，「**不能代表跨 kind 上限**」，「**共用容量必须覆盖两个消费者的真实领取入口**」，且「任一旁路存在时不得签跨 kind 容量或公平性」。

**改法**：

1. **一个入口**：物化不再自己取租约，改问共享准入（`claimMedia`），并**按名**领取（`expectJobId`）。按名是必要的：准入在事务内拒绝「队首不是这一行」的领取（`HEAD_MOVED` / `NOT_YOURS`），所以物化**不会**去领别人的队首。
2. **拒绝 = 什么都没取**：未中即返回，行保持 `queued`，**没有租约、没有 attempt、没有 `running` 事件**。这正是 A5 修掉的「预领后放手」形状：放手一次就留下 attempt+1、一个 `running` 事件和一次项目轮转，三样都属于一次根本没发生的 producer 运行。
3. **drain 收敛但不空转**：一趟里被拒的行只是跳过；一趟走完，若「还等着的行数」变少了就再来一趟，没变就停。因此（a）预算一空出来，同一次 drain 就能把下一行领走；（b）失败或退避的行不会被同一个 drain 反复重试。
4. **我自己写错并已修的一处**：最初把「等待行数」的统计写在 `try` 之外，一次 `runnable()` 扫描抛出会把**诊断**变成**拒绝**（冻结 m3 的 "records a scheduler failure, which is different from a row failing" 因此变红）。现在统计在 `try` 内（`#drainOnce` 已经扫过一次 `runnable()`，用它的计数即可），异常仍记 `materialize.drain` 诊断。

---

## 4. 新测试的形状（`tests/agent-driven/integration/nl-011-a6-materialize-admission.test.ts`）

真实 SQLite 文件、真实 `RevisionStore` / `PersistentJobStore` / `MaterializationStore` / `MaterializeService`。**不渲染**：每个 run 都停在服务自己的 `after_lease` 故障点（绑定解析与渲染器之前），其余端口一律抛 `UNEXPECTED_*`。

**例 1「占槽时不领，槽释放后同一个 Job 领」**

1. 另建一条真实 `render` job 并用真实租约占住本库唯一的媒体槽（准入读的就是这些持久事实）。
2. `drain()` → 断言 `faults` 为空、目标 job 仍是 `{state:"queued", lease_owner:null, attempt:0}`、`running` 事件 0 条、**持久占用仍是 1**。
3. 归还租约 → 同一个 `drain()` 收敛**同一个** job：恰好 1 次 `after_lease`、`attempt` 恰好 1、`running` 事件恰好 1 条。

**例 2「同一时刻只跑一个物化」**（例 1 在旧版只证明「不领」，本例额外证明「不会同时跑两个」）

1. 两个真实物化行 → `drain()`。
2. 第一个领到唯一的槽并**停在故障点占着**；断言第二个**没有开始**：`faults` 仍只有一条、第二个 job 仍 `{queued, 无租约, attempt 0}`、它的 `running` 事件 0 条、持久占用 1。
3. 放开第一个 → **同一个 drain** 收敛第二个：恰好再一条 `after_lease`、第二个 job `attempt` 1、`running` 事件 1 条；两个 job 各自恰好被领过一次。

---

## 5. 变异审计（证明测试有牙）

把旁路装回去（在基线树里用 HEAD 的 `materialize-service.ts`，其余字节与当前树相同）：

| 装回的旁路 | 新测试的结果 | 断言原文 |
| --- | --- | --- |
| `#runOwned` 直接 `jobs.acquireLease`（无共享准入） | 例 1 **红** | `expected [ 'after_lease' ] to deeply equal []`（预算被占也照样开跑） |
| 同上 | 例 2 **红** | `expected [ 'after_lease', 'after_lease' ] to deeply equal [ 'after_lease' ]`（预算为 1 却同时跑两个） |

命令与日志见 §6 表第 5 行与 `A6_MUTATION_NEW_TEST_RED.txt`（exit 1，2 failed）。基线树里被测的**只有** `materialize-service.ts` 一个文件是 HEAD 字节。

---

## 6. 实际跑过的命令与退出码

| # | 命令 | 结果 | 日志 |
| --- | --- | --- | --- |
| 1 | `npx vitest run --config vitest.config.ts --testTimeout=60000 tests/wave2/m3/drain-liveness.test.ts --reporter=verbose`（**当前字节**） | **10 failed / 8 passed（18）**，exit **1** | `A6_FROZEN_DRAIN_LIVENESS_CURRENT.txt` |
| 2 | 同上文件 + 新测试，跑在**基线树** `/tmp/a6-base`（HEAD 的 `materialize-service.ts`） | 冻结文件 **18/18 绿**；新测试 **1 红**（例 1），exit **1** | `A6_BASELINE_DRAIN_LIVENESS_AND_NEW_TEST.txt` |
| 3 | `npx vitest run --config vitest.config.ts --testTimeout=90000 --maxWorkers=1 --no-file-parallelism tests/host/media-admission.test.ts tests/agent-driven/integration/shared-media-admission-host.test.ts tests/agent-driven/integration/project-creation-host.test.ts tests/agent-driven/integration/project-creation-store.test.ts tests/agent-driven/integration/created-task-worker.test.ts tests/agent-driven/integration/controlled-recovery-families.test.ts tests/m2.2/project-coordinator.test.ts` | **7 文件 145 例全绿**，exit **0** | `A6_REGRESSION_SUITES.txt` |
| 4 | `npx vitest run --config vitest.config.ts --testTimeout=90000 --maxWorkers=1 --no-file-parallelism tests/agent-driven/integration/nl-011-a6-materialize-admission.test.ts tests/agent-driven/integration/nl-011-a5-shared-admission-startup.test.ts tests/wave2/m3/materialize-service.test.ts tests/wave2/m3/lease-and-recovery.test.ts` | **4 文件 49 例全绿**，exit **0** | `A6_GREEN_SUITES.txt` |
| 5 | `cd /tmp/a6-base && npx vitest run … tests/agent-driven/integration/nl-011-a6-materialize-admission.test.ts`（变异审计） | **2 failed（2）**，exit **1** | `A6_MUTATION_NEW_TEST_RED.txt` |
| 6 | `npx tsc --noEmit -p tsconfig.json` | **无输出**，exit **0**（本票两个文件零类型错误；此前 A5 收据记录的 `src/app/observation/JobCancelControl.tsx` 两处错误已不在当前盘面） | — |

第 3 行覆盖准入核心（`tests/host/media-admission.test.ts`）、真实 Host 上的 project_creation 准入（`shared-media-admission-host.test.ts`）、project_creation 的 Host/Store、created_task worker、通用恢复家族与 M2.2 协调器；第 4 行覆盖 A5 的三个焦点 + m3 的两个物化租约套件（29 + 15）+ 本票新测试（2）= 49。**created_preview worker 自己的套件不在这一批里（NOT_RUN）**，它在本票的改动范围之外。

---

## 7. 本票新增的**绿**覆盖与边界

- 新测试证明的是**准入纪律**：占槽不领、按名领、同一时刻只跑一个、每个 job 恰好被领过一次。
- **不覆盖**：真实渲染、真实编码、真实媒体、GPU、多机。**没有跑任何渲染**。
- 没有改任何公共合同（`RevisionStore` / `PersistentJobStore` / `server.ts` 一律未动）；没有新增队列、没有新增容量表。

---

## 8. 未绿：冻结 m3 `drain-liveness.test.ts` 的 10 处（**不自行改冻结文件**）

**实测**：当前字节下该文件 **10 failed / 8 passed（18）**，exit 1（第 6 节第 1 行）；**同一工作树其余字节不变、只把 `materialize-service.ts` 换回 HEAD 字节时，该文件 18/18 全绿**（第 6 节第 2 行）。因此这 10 处是**本次改动带来的**，不是别的 lane 的漂移。

**10 处的共同前提都是「两个或三个物化渲染同时在跑」**：

| 用例 | 断言位置 | 等待条件 | 失败形态 |
| --- | --- | --- | --- |
| still runs other runnable rows while one render is parked | `:199-200` | `parked() >= 2 \|\| entered.length >= 2` | WAIT_FOR_TIMEOUT（9 239 ms） |
| resumes on its own after the held work is released, with no new request | `:211` | `entered.length >= 2` | WAIT_FOR_TIMEOUT（10 232 ms） |
| never runs the same row twice, whichever way overlapping ticks are joined | `:224` | 先 `entered.length >= 1`，`releaseAll()` 之后 `await Promise.all(drains)` | 测试超时（60 031 ms）：预算为 1 时第二个物化在 `releaseAll` **之后**才开跑，没有闸门可放 |
| does not sweep a staging file owned by another active worker | `:239` | `parked() === 3` | WAIT_FOR_TIMEOUT（10 197 ms） |
| records a row failure with enough to act on it | `:284` | `diagnostics.length > 0 \|\| entered.length >= 2`，之后 `await drain` | 测试超时（60 009 ms） |
| keeps draining after a failure, rather than stopping for the rest of the process | `:302` | `entered.length >= 2` | 测试超时（60 009 ms） |
| a drain that throws during shutdown does not reject | `:333` | `entered.length >= 2` | 测试超时（60 005 ms） |
| leaves the row retryable when the layer below says the facts were not verified | `:556` | `entered.length >= 2` | WAIT_FOR_TIMEOUT（10 192 ms） |
| preserves the host-resource code when a ready row cannot be reverified | `:574` | `parked() === 3` | WAIT_FOR_TIMEOUT（10 193 ms） |
| still strands a row when the facts were genuinely disproven | `:595` | `entered.length >= 2` | 测试超时（60 008 ms） |

**根因（实测，不是推理）**：该文件自己的诊断行就打印了盘面形状——
`DRAIN_STATE ["mat_a"] [] [["mat_a","running"],["mat_b","queued"],["mat_c","queued"]]`：
只有一个物化进了渲染器，另两个仍排队。共享媒体预算为 1 时，三个物化**不可能**同时在跑。

**这是冻结合同与 NL-011 合同的正面冲突，不是形状缺陷**：

- m3 冻结合同（文件自述）：「a hung render must not starve the queue」，用例注释还特意说明「每个用例一个项目，免得渲染器的**每项目一个**的上限把饿死这件事遮住」——它要证明的是**跨项目的并发**。
- NL-011 合同（canonical）：`QUEUE_ADMISSION_CONTRACT.md:13` 把 materialize 归入本机媒体资源类、默认同机重型并发 **1**；`:20`「重型执行串行」；`PRODUCER_RECOVERY_MAP.md:9` 要求共用容量覆盖物化的真实领取入口，「任一旁路存在时不得签跨 kind 容量或公平性」。
- 预算为 1 时，「一个挂死的 render 不得饿死队列」与「重型执行串行」**不能同时成立**：挂死的 render 正占着那唯一的槽。

**本票的处理**：**没有改这个冻结文件**（改旧用例求绿不是可接受的做法）。本票的实现满足该文件**自述的行为**（drain 不需要新的请求就会继续收敛、一次失败不停止整条队列），只有**并发计数**这一类断言在预算为 1 时无法成立。

**请 MAIN 裁决（三选一）**：

1. **物化串行化（本票的现状）**：接受 m3 该文件的并发断言被 NL-011 合同取代，改写该文件的并发前提（属另一票，本票不动）。
2. **按 producer 分额**：物化另有一个额度（m3 的并发断言在物化自己的额度内仍成立），代价是「共用容量覆盖两个消费者」这一条不再是字面事实。
3. **物化不进共享预算**（回到 A6 独审指出的旁路）：则跨 kind 上限与公平性**不得签**（`PRODUCER_RECOVERY_MAP.md:9`），且第 9 项的 1/2 混配会更难收敛。

本票倾向 1（合同有明文，且 `:20` 的「重型执行串行」是验收条款），但**不代签**。

---

## 9. 第 4 项（1/2 预算混配）：**只回报裁决，不实施**

派工原文：「先找现有同库唯一设置/Host 权威，无法复用则把修法、持久化与向上调额语义从上述两项拆开回报裁决，**不另起排队或容量表**」；中turn 又说「不要将全库历史事件当配置权威」。

### 9.1 复用搜索结果（盘面事实）

| 找过的位置 | 结论 |
| --- | --- |
| 配置权威 | `configuredMediaCapacity()`（`src/host/media-admission.ts:196-204`）读**每进程**的 `NARRALENS_MEDIA_CAPACITY`；`RevisionStore` 构造时取一次（`src/host/projects/revision-store.ts:335`）。**两个进程可以配成 1 和 2** |
| 同库唯一设置 | **没有**。`RevisionStore` 的建表语句里没有任何 settings / capacity 表 |
| `host_identity` | 单行表（`id INTEGER PRIMARY KEY CHECK (id=1)`，`actor_uuid`、`created_at`），语义是**本机的 actor uuid**（`:2063-2070` 读写），不是预算 |
| `engine_binding` | **每项目**一行（`project_id` 主键），钉的是引擎 upstream sha，不是预算 |
| `schema_migration` / `MigrationStore` | 迁移账本，不是设置 |
| 跨进程一致性 | 唯一的跨进程机制是 `#mediaBudgetFloor()`（`revision-store.ts:1539-1548`）：**全库 `running` 事件 `media.budget` 的最小值**。它只在**领取成功之后**才咬（拒绝不写事件），且**永远升不上去**——曾经以 1 领过的库，之后即便把预算调成 2 也仍被钉在 1 |
| 进程内不一致 | `HOST_MEDIA_CAPACITY_MISMATCH`（`src/host/server.ts:443-446`）只比对**同一个 Host 内**的注入值与自带值，两个进程之间从不相遇 |

**结论**：**现有盘面没有可复用的「同库唯一设置 / Host 权威」**。而 `RevisionStore` 是 MAIN 持有的公共合同与总装配，本票不擅改其 schema；派工又禁止另起容量表。**因此第 4 项只能回报裁决。**

### 9.2 需要裁决的三件事

1. **权威放在哪儿**（与既有 schema 的关系）：
   - (a) 复用 `host_identity` 那唯一的单行槽位加一列——**改变了该表的语义**，且既有库需要迁移；
   - (b) 新表——派工禁止；
   - (c) 继续用环境变量，但让**每个进程**都读同一个持久权威（那么权威仍需持久化，回到 (a)/(b)）。
2. **持久化**：权威必须**每库一条**、重启后可读（`QUEUE_ADMISSION_CONTRACT.md:15`：「Host 重启从持久作业和既有恢复事实重建可用容量」）。同时**不得**再拿全库历史事件当配置权威——今天的 `#mediaBudgetFloor` 正是这种历史派生物，它把「曾经以 1 领过」永久钉死，**向上调额今天无效**。
3. **向上调额的语义**：`:15` 写的是「增大容量**实时可观察**」「降低容量只阻止新领取，既有活动作业正常收敛」。要裁的是：
   - 调高从哪一刻生效（下一个领取即刻生效，还是需要一次显式写权威的动作）？
   - 两个 Host 配置不同时谁优先（当前是「各自 min(自身配置, 地板)」，等价于**各自受限**，而不是**全库受限**——这正是混配反例成立的形状）？
   - 已经在跑的作业是否受影响（按 `:15`，只影响新领取）。

### 9.3 本票**没有**做的事

没有新表、没有新队列、没有改 `RevisionStore` / `PersistentJobStore` / `server.ts`、没有把环境变量改成别的语义。**只回报。**

---

## 10. 本票发现、但**不在**派工范围内的观察（只报，不改）

`src/host/agent-driven/created-preview-worker.ts:195-198`：该 producer 用 `claimMedia({ producer: 'created_preview' })` 领取，**没有 `expectJobId`**；准入本身会拒绝「队首属于别的 producer」，所以它不会领走别人的队首；但它领到自己的队首后，若 `#input(claim.job_id)` 读不出可运行的输入（`#input` 返回空），它会 `releaseLease` 放手——**这一次放手留下 attempt+1、一个 `running` 事件**，正是 A5 修掉的「预领后放手」形状。影响面小（只在预览自己的事实读不出来时发生），且属 created_preview lane 的既有字节；**本票未改，留给 MAIN/对应 lane 判断**。

---

## 11. 边界声明

- **未跑**任何真实渲染、编码、GPU、全量测试；本票所有用例都在 `after_lease` 处停下。
- **未自签**任何阶段 PASS，**未自签**独立外审；第 8 节的 10 处红如实列出，冲突请 MAIN 裁决。
- **未夹带** B5 UI、封面、PM、#13 直写。
- 未 `reset`/`stash` 覆盖用户 dirty 工作，未 push，未改 `main`。
- 基线树在 `/tmp/a6-base`（只读比对用，仓库外）；仓库内新增的只有本收据、证据日志与 `worker_done` 正文。
