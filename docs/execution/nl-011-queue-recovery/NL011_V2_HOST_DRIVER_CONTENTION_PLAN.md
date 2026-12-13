# NL-011 v2 Host 内受控验收 · 竞争驱动修订 PLAN

2026-12-09。Orca 票 `task_a3c979343b4a` / `ctx_5dd8956d16dc`。

MAIN 的复核意见（原文要点）：当前驱动是「await creation settle 后到 created 并在其后才 materialize，只证明四路依次能请求；summary 用 `budget.length<=1`、总行数不减，不能证明同库竞争或实际峰值」，因此 **EXECUTE 暂不批准**。

本 PLAN 是针对该意见的**驱动修订计划**，以及配套的静态/小纯逻辑正负控清单。本轮 **不进入 EXECUTE**：媒体资源由审片独占，真实队列只能等执行权限。

## 0. 本轮的边界（先说没做什么）

- **没有改任何生产代码**：`src/`、`contracts/` 下的字节一个没动（本票只许改验收驱动与其自身用例）。
- **没有跑 EXECUTE**：四个 producer 的真实竞争跑是 **NOT_RUN**，等 MAIN 的执行权限与资源预约。
- **没有启动媒体渲染、浏览器、受控中断、没有取用户凭据、没有联网付费调用。**
- 唯一的实跑是：驱动自身的**静态**路径（PLAN 模式、preflight 拒绝路径）与**纯逻辑**用例。

## 1. 旧驱动为什么不能证明竞争

旧驱动的形状是「四路依次请求」：

1. creation A settle → 到 created；
2. created task settle → SOURCE_ONLY；
3. materialize 才被请求。

在这种顺序里**任何时刻只有一个 producer 在跑**，因此：

- `budget.length <= 1` 只说明预算表没有多行，不说明有人争过；
- 「总行数不减」只说明 job 表只增不减，不说明任何一个 job 曾经**排队等过**；
- 没有任何观测点是「一个 job 持租约、另一个 job queued/attempt0/无租约」的**同时**成立。

结论：它证明的是「四路都能被请求」，不是「四路争同一个槽」。MAIN 的复核是对的。

## 2. 修订后的形状：一个真 holder + 跨 producer 的真等待

核心改动只有一个，但它决定了整个驱动：**把「被钉住的那一次」变成一个真实的、已经取到租约且尚未收尾的 run，而不是驱动自己写的一行。**

### 2.1 复用的既有受控 pause seam

| 项 | 事实 | 出处 |
| --- | --- | --- |
| seam | `CreationApplicationOptions.worker.boundary` 的 `after_lease` | `src/host/projects/project-creation-service.ts:17`（`CREATION_WORK_BOUNDARIES`）、`:46`（签名）、`:177`（调用） |
| 租约何时提交 | `claimMedia(...)` 在 `:170` 完成，**之后**才 `boundary('after_lease')`（`:180`） | `claimMediaJob` 在 `revision-store.ts:1613` 的 `atomic()` 里提交租约 |
| 租约会续 | heartbeat `setInterval` 每 `leaseMs/3` 续租（`:175`），park 期间不失效 | 同上 |
| 不用手写 Job | holder 是 producer 自己的 run，ledger 里的 `job` 行由生产路径写 | — |

**为什么不能用别的 seam（这是本轮静态核实过的事实，不是假设）：**

- admission 自己的 fault point（`MediaAdmissionFaultPoint`：`before_lease` / `after_lease`）在 `revision-store.ts:1642/1648`，**在 `claimMediaJob` 的写事务内部**；`atomic()` 抛错即 `ROLLBACK`（`:646-653`），所以在 fault point 停下 ⇒ 租约**没有提交**、写锁还握着 ⇒ ledger 上看不到 holder。它只能证「事务原子性」，不能证「一个已取租约的 holder」。
- created-task 链与 preview worker **没有** boundary 选项，无法被钉住。
- `MaterializeService` 由 `src/host/server.ts` 内联构造，它自己的 fault 点**经 Host 不可达**。

⇒ **当前唯一可用的 test seam 是 project_creation producer 的 `after_lease`；created_task / created_preview / materialize 三个 producer 没有可钉住的 seam。**（§6 再述这是不是缺口。）

### 2.2 拍子（为什么是序列而不是竞态）

四个 producer 花的是**同一个**槽（`MEDIA_RESOURCE_KINDS` = render / materialize / snapshot_publish，`src/host/media-admission.ts`），全局队首由持久事实决定（`RevisionStore.#orderMediaCandidates`：从未取过媒体 job 的项目排在取过的前面）。

| 拍 | 做什么 | 期望的 ledger 形状 |
| --- | --- | --- |
| 1 | 真实 v2 入口建项目 A，其 creation job 取槽、发布空 native draft、结算 | A 已取过媒体 job |
| 2 | 真实 v2 入口发 A 的草稿 task（也是 `snapshot_publish`），产出 SOURCE_ONLY 并结算 | preview worker 由该 completion 自然生成 preview render job（**只能由自己的 SOURCE_ONLY 产生**，故依赖拆成两拍） |
| 3 | 在槽满时用**同一真实入口**建项目 B | B 的 creation job：`queued`、attempt 0、无租约 —— 第一份等待证据（读出来的，不是断言的） |
| 4 | B 的 creation 取到队首，在 `after_lease` park 住 | **holder**：running + 活租约，heartbeat 持续续租 |
| 5 | 用各 producer 自己的正常入口请求余下工作：materialize（`host.materialize.request`）与 preview（Host 自己的 preview worker 已排的 job） | 两个 job：`queued`、attempt 0、无租约、无 `running` 事件 |
| 6 | **holder 仍持槽时**读 ledger | holder 是 running + 活租约；每个 waiter 是 queued / attempt 0 / 无租约 / 无 `running` 事件；waiter 来自**两个不同 producer** |
| 7 | 释放 holder | waiter 依次收敛 |
| 8 | 判账 | 见 §3 |

第 4 拍与第 5 拍的顺序保证「跨 producer 真重叠」：holder 属 `project_creation`，waiter 属 `created_preview` 与 `materialize` —— 三个不同 producer，不是一个 producer 排自己的队。

### 2.3 异步入口

第 3 拍与第 5 拍都是**只请求、不等结算**（`POST` 拿到 job receipt 就走）。这正是「异步正常入口让第二项目和剩余可达 producer 在槽满时排队」的落点：排队是生产路径自己的行为，不是驱动造的状态。

## 3. 判账（任何一条缺失/失败 ⇒ 非零）

| 判据 | 规则所在 | 备注 |
| --- | --- | --- |
| 单一 budget 行 = 1 | `judgeBudget` | 「≤1 行」不够；**容量本身**也必须是 1，否则两个 producer 可以同时跑而其它判据照样绿 |
| 真实峰值 ≤ 1 | `judgePeak` + 50ms 采样 | 采样读的是**生产同款**占用规则（`RevisionStore.#mediaOccupancy`） |
| 跨 producer 真竞争 | `judgeContention` | holder 必须持活租约且 `running`；waiter 必须 queued/attempt0/无租约/无 `running` 事件；waiter 至少来自 **2 个** producer；waiter 不得是 holder 自己的 producer |
| 四 producer 的新 Job 可区分 | `judgeProducers` + `attributeProducers` | 归属靠**各自的持久输入**（`created_task_input` / `created_preview_input` / `materialization` / `cp_a0_bootstrap_command` + `project_transaction`），并靠 `running` 事件数=1；**排除已有 7 行**（`newJobsSince` 用 round 前的 job_id 集合） |
| 期望终态与输出 | `judgeOutputs` | job 状态对了还不算：各自的持久产物（origin / prepared source / preview receipt / materialization）也要在 |
| 经典写路径仍 403 | `runNegativeControls` | 真实产品的 403，见 §5 |
| 可信 secret 不出证据 | `judgeSecretScan` | operator secret / agent token / session token 扫过整个证据目录 |

## 4. 闸门（拒绝启动，而不是失败后补救）

| 闸门 | 规则 | 落地 |
| --- | --- | --- |
| runner shim | **缺失即拒绝启动，绝不回落到 PATH 上的真 provider** | `judgeRunnerShim`：sheet 必须点名；文件必须在；必须是被钉的字节；必须可执行；**PATH 必须回答 `claude` 的就是它**（否则就是真 provider 会被跑起来） |
| PATH | 垫片目录在前，系统目录在后 | `sanitizedPath` |
| 隔离根 | round 写的每个根都在它被给的根里 | `judgeRootContainment`（含 `/a/bc` 不算在 `/a/b` 里的前缀陷阱） |
| 目录/端口 | 先校验路径与端口，再开 Host | `preflight`：根 → 端口空闲 → shim → catalog fixture → source pin → fix 字节 |
| portfolio/catalog fixture | **明示的测试组合**，按字节钉住 | `judgeCatalogFixture`：目录描述符必须在且 sha256 相符；空目录＝拒（否则会声称读过一个其实没读的项目） |
| 输入单 | 严格读，缺字段即停 | `readSheet`（准备端与驱动端共用同一个形状：`buildSheet` / `readSheet`） |
| 可信 session | 不进日志 | `judgeSecretScan` |
| 有限取消/清理 | close 有界，不挂死 | `boundedClose`（超时＝记录的事实，不是沉默） |
| 未冻结的源 | 独立验收冻结字节之前不许带写 | `source_pin.independently_frozen`（execute 级闸门；准备端写 `false`） |

## 5. 403 的证明界限（保留，不得读多）

负控是**产品自己**对经典写路径的拒绝（`src/host/server.ts:998`）。它**不**证明「v2 用户可以 materialize」——没有这条路由，本轮也不新增一条。摘要里原样保留这句边界。

## 6. 不可用的 test seam（MAIN 明确要求报告的那一项）

**created_task / created_preview / materialize 三个 producer 没有可钉住的 seam。** 生产的 `CREATION_WORK_BOUNDARIES` 只属于 project-creation producer；created-task 链与 preview worker 不接受 boundary；`MaterializeService` 由 Host 内联构造，其 fault 点经 Host 不可达。

后果与取舍：

- holder 只能是 **project_creation**（这仍满足「真 holder 已取租而未收尾」且「不手写 Job」）；
- 等待方只能从**另外两个** producer（created_preview、materialize）取 —— 于是「跨 producer 真重叠」成立，但**不是四路都能当 holder**；
- 若 MAIN 要求「每个 producer 都能被钉住」，那需要**另开生产票**：给 created-task 链 / preview worker / materialize 路径各加一个 committed-lease 之后的 boundary。这是生产代码改动，本票明令不做。

另有两个**不是 seam 缺失**、而是**组合事实**的限制（沿用上一轮结论）：

- v2 runtime 交给它自己 Host 的是**空目录**，所以「重放的映射证明」在真实 v2 上不可达；本轮用的是**默认目录**（d1-30s fixture），且在输入单里**明示为测试组合**。
- 真实 v2 没有任何写路径：materialize / comparison.replay 仍是保留的 403。本轮不新增任何 v2 注册或路由。

## 7. 本轮的静态与纯逻辑交付

| 交付物 | 内容 |
| --- | --- |
| `nl011-v2-materialize-host-guards.ts` | 闸门与输入单的**纯函数**形态（可被故意失败） |
| `nl011-v2-materialize-host-verdicts.ts` | 判账的纯函数形态 |
| `nl011-v2-materialize-host-driver.ts` | 驱动本体（真 holder + 跨 producer 等待 + 判账） |
| `nl011-v2-materialize-host-prepare.ts` | 造隔离根、写**完整**输入单（含 composition 与 source pin） |
| `tsconfig.driver.json` | 驱动的 typecheck 闸门（仓库根 tsconfig 只含 `src/` 与 `tests/`，驱动此前**从未被编译过**） |
| `tests/…/nl-011-v2-host-guards.test.ts` | 闸门的正负控（11 例） |
| `tests/…/nl-011-v2-host-verdicts.test.ts` | 判账的正负控（14 例） |
| `nl011-v2-guards-mutations.py` | 「这些控能不能失败」的变异证明（14 个变异） |

## 8. 等 MAIN 放行的下一步

1. MAIN（或独立验收）对**准备端的隔离根字节**签字：`source_pin.independently_frozen` 由 `false` 改为 `true`（这需要独立验收，不是实施者自签）。
2. MAIN 预约资源（媒体渲染是审片独占）后，执行 `NL011_ACCEPTANCE_EXECUTE=1` 跑一次真实竞争。
3. 真实跑的收据与 §3 的七条判据逐条对账；任何一条缺失/失败 ⇒ 非零退出。
4. 真实产品 v2 的 403 边界与「v2 不能 materialize」继续原样保留，不因本轮而放宽。
