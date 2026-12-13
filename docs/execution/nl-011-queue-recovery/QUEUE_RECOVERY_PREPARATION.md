# NL-011 · 通用队列与恢复治理 · 并行准备（只读）

- 任务 `task_480b1f8f54d4` / 派发 `ctx_3839deaeb376` / 终端 `term_664109ccb4984a9b5611b5c86a917adb`
- 工作树 `C:\workspace\videoworkline\Narralens-agents\main-integration`，分支 `agent-driven/main-a-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`
- 本文件是**静态准备**：只读代码与点名的文档；未改源码、未起停任何服务、未跑整库、未新建 Job DB 或第二状态机、未递归扫旧媒体/证据。
- 本文件**不是**验收结论，也不自签独立外审；所有"已证明"都指向既有实测原件。

## 0. 基准来源（本次实际读取）

| 基准 | 路径 | 本文引用的事实 |
|---|---|---|
| canonical 计划 | `docs/process/02_REMAINING_PLAN.md:25-27` | NL-009「多机接管、通用并发队列和资源池仍待后续范围核定」；NL-011「复用现有 Job 与恢复权威…截点前允许并行研究和隔离实现，联合出门遵循依赖」；NL-010「R3 独审发现写锁等待后会话过期仍提交，R4 修复中」 |
| NL-009 R3 实测 | `docs/execution/nl-009-driver-resilience/{WORKER_R3_RECEIPT.md,INDEPENDENT_REVIEW_R3.md,PROGRESS.json,SCOPE.md}` | 真实中断→对账→attempt 3 交付；R3 独审 PASS·MINOR 1；L2/L3/R6 **NOT_RUN** |
| Host Job 权威 | `src/host/persistent-job-store.ts`、`src/host/job-defaults.ts`、`src/host/projects/revision-store.ts` | 租约/状态机/隔离/事件续读 |
| 调度与恢复 | `src/host/agent-driven/{created-task-worker,created-task-application,created-task-store,created-preview-worker,created-draft-processor,created-render-processor,creation-application}.ts`、`src/host/server.ts` | 容量、续租、专用恢复、取消入口、reaper 接线 |
| PROC-0 | `docs/process/proc-0/{PLAN.md,CONTRACT.md}`、`docs/process/proc-0/l2-review-post078/REVIEW.md` | L2 = **REQUEST_CHANGES** |
| R6 | `docs/process/r6-resume/{READ_FIRST.md,STATIC_PREFLIGHT.json}` | 准备件，非执行许可；全部运行 NOT_RUN |

## 1. 一页状态矩阵

图例：**实测**＝有真实运行原件；**代码**＝实现存在但本次未见实测原件；**缺口**＝仍需实现。

| 领域 | 已实测证明 | 代码已存在（未实测） | 仍需实现（缺口） |
|---|---|---|---|
| **Job** | 单库持久化 Job/事件/租约在真实 runtime 上工作：NL-010 本工程 8 个 Job、24 条事件，交付发布后零新增（`live-chain/step15b-job-facts.json`） | `PersistentJobStore`（`persistent-job-store.ts:62-261`）；四种 kind 与 max_attempts 写进行（`job-defaults.ts:11-19`、`created-task-store.ts:187`） | 没有**通用**作业入口：公开 Host HTTP 路由只创建 `proposal_comparison`（`server.ts:968-970`），其余三类由专用 store 创建；无跨 kind 的统一排队、优先级与公平 |
| **worker** | NL-010 真实跑通 preview/render/snapshot_publish；NL-009 R3 进程归属（pidfd 定向发送）在 L1 实测并经独审 | `CreatedTaskWorker`（容量默认 2、硬上限 2、poll 250 ms、lease 30 s、heartbeat lease/3：`created-task-worker.ts:31-32,49,55,68-71`）；`CreatedPreviewWorker` 单槽（`created-preview-worker.ts:157-162`） | `proposal_comparison` **不经任何 worker**：在 HTTP 请求内同步取租约后 `queueMicrotask` 执行（`server.ts:971-981`），无容量、无排队、无心跳 |
| **取消** | 进程级取消/宽限/未结算保全在 NL-009 R3 的 L1 实测（`WORKER_R3_RECEIPT.md` §1、§6）；真实主机动态取消 **NOT_RUN**（同文件 §6） | `requestCancel`（`persistent-job-store.ts:194-202`，**不经 `JOB_TRANSITIONS` 校验**，queued 也会被写成 `cancel_requested`）；HTTP `POST /api/jobs/{id}/cancel`（`server.ts:1819-1827`，同时 abort 控制器）；agent `job.cancel`（`creation-application.ts:373-392`，拒绝 native_bridge、要求精确 execution 绑定）；无主取消结算 `completeUnownedCancellation`（`revision-store.ts:1418-1426`）；Director 面板「取消」按钮（`src/app/director/NarralensApp.tsx:124` → `src/app/director/api/HostApiClient.ts:74`） | M5 工作台/系统面板对 created_task 作业**没有**取消入口（`src/app` 内 `.cancel(` 只有 Director 与 client 定义；`SystemControlPanel.tsx:395` 只有「前往重试」导航，`PersonalRunControl.tsx:28` 只有授权）；`cancel_requested` 的结算依赖各专用恢复器，通用 reaper 只看「租约已过期」（`revision-store.ts:1428-1435` 要求 `lease_expires_at IS NOT NULL`） |
| **重启恢复** | NL-009 真实换代：第 97 代 SIGTERM/资源停止 → 第 98 代对账、重新授权、attempt 3 交付（`PROGRESS.json` `live_failure_recovery`）；NL-010 重启到 generation 3 后 run/授权/工程事实仍成立（`live-chain/step17b-run-after-restart.json`） | `instance_id` 跨重启保留、只升 generation（`src/host/agent-driven/owned-runtime.ts:99`）；启动时 `recoverBeforeGeneric`（`server.ts:719` → `creation-application.ts:630`）；优雅关闭同事务释放租约与 checkpoint（`created-task-store.ts:325`） | created_task_input 的专用恢复**只在 Host 启动时跑**（`created-task-application.ts:165` → `created-draft-processor.ts:173` / `created-render-processor.ts:183` → `created-task-store.ts:291`），运行期无周期调用（preview 有：`created-preview-worker.ts:156`）；in-flight `proposal_comparison` 重启后无人接手 |
| **租约超时** | render 租约丢失 → `attention` 在真实换代中观察到（`PROGRESS.json` `live_failure_recovery.attempt_states`：attempt 2 = attention） | 通用 reaper 1 s（`server.ts:679,761-765`）+ 排除集（`creation-application.ts:629`）；L1 四例：重入队一次、无主取消结算一次、不得结算活跃 owner、共享写回滚（`tests/agent-driven/integration/job-recovery-authority.test.ts:23-51`） | 通用 reaper 的 `JOB_LEASE_LOST_EXHAUSTED`（`persistent-job-store.ts:168-171`）在任何实测运行中**未观察到**；`proposal_comparison` 无续租（全仓仅四处续租：preview worker、task worker、`materialize-service.ts:619`、`project-creation-service.ts:103`），而 runner 默认超时 180 s（`src/adapters/openmontage/controlled-agent-runner.ts:58`）> 租约 30 s（`persistent-job-store.ts:59`）⇒ 超过 30 s 的比较会被 reaper 置 `attention`、结果进隔离区 |
| **重放** | NL-009 双驱动同请求重放 durable 1/1/1（`PROGRESS.json` `driver_replay`）；NL-010 同键重放返回同一 Job、零新增（`live-chain/step13-delivery-replay.json`） | created_task_input 幂等（`reserve` + `request_digest`，`created-task-store.ts:164,187`）；事件按 `seq` 续读（`persistent-job-store.ts:256`） | 取消后的重放语义、「取消已发出而结果后到」的隔离路径（`persistent-job-store.ts:209-251`）只在 L1 覆盖，未在真实主机实测 |
| **资源并发** | **无实测**。NL-009 明确 `parallel_heavy_work: false`（`PROGRESS.json` `live_sequence`），靠串行纪律而非系统权威 | 两个调度器各自的容量（2 / 1） | 无全局资源类、资源池或跨工程公平；`proposal_comparison` 完全不受容量约束；没有「同一时刻只允许一个重型渲染」的权威 |

补充观察（不是缺口，但划定边界）：`src/host/materialize/materialization-store.ts:30-38` 已有自己的行状态机（同一库内）。NL-011 **不得**再新增第二个状态机或第二个 Job DB。

## 2. PROC-0 / R6：用具体证据区分待证（禁止换名算新）

**PROC-0（交付准入工具）**

- L2 独立源码安全审 post078 结论 **REQUEST_CHANGES**（`docs/process/proc-0/l2-review-post078/REVIEW.md:3`），冻结 `f0617ad13dbe0077bdc495951f9a342e44c15b98`，父提交 `9739e2da8e34974c2f236e02988be32d1ed71762`，release 外部 SHA256 `b2637519e01e132963e67aa53010ce32893281512020b5c4fb70c11713c60580`（同文件 `:24`）。
- 未闭合项：P078-01 **BLOCKER**（最后一条终态不能证明更早的未清资源已结算）、P078-02 **MAJOR**、P078-03 **MAJOR**、P078-04 **MINOR**；P077-01/02/03 仍 **PARTIAL**（同文件 `:7-10,16-18`）。四项均为静态控制流推导，**尚未动态复验**。
- 这些缺口是**准入工具的终态责任证明**，与队列/恢复不是同一件事：不得计入 NL-011 的队列进展，也不得因队列工作而声称其关闭。

**R6（cache 进程续做）**

- `docs/process/r6-resume/READ_FIRST.md` 标题即「不是执行许可」，`:20` 写明「当前所有运行 NOT_RUN」；`STATIC_PREFLIGHT.json` 的 `status = STATIC_PREPARATION_NOT_A_RELEASE`，`implementation_release` / `runtime_release` 均为 false。
- 释放前提（`READ_FIRST.md:11`）：先 PROC-0 合同/工具完整验收，再按原 R6 rev2 合同释放原 8 条源码/测试；C/Host 单 writer。
- R6 的 cache 进程监管与通用队列无关，**不得改名为队列票**。

**对第一批两票的约束**：两票都不得触碰 PROC-0 受审工具与 R6 的 source8，不得声称其待证项被本票覆盖。

## 3. 第一批两票（可独立开发、写范围不重叠）

### NL-011-A · 通用作业的续租与结算护栏

- **目标**：`proposal_comparison`（唯一由公开 Host 路由创建的通用作业）在超过 30 s 时不再被 reaper 置 `attention`；租约真被回收时绝不结算成功。
- **真实代码锚点**：`src/host/server.ts:959-983`（创建→同步取租约→`queueMicrotask`）、`src/host/server.ts:1737-1799`（`#runJob`，无 `renewLease`、无 `holdsLease` 前置）、`src/host/persistent-job-store.ts:106-135`（`acquireLease`/`renewLease`/`holdsLease`）、`src/host/persistent-job-store.ts:209-251`（`recordCallback` 隔离）、`src/host/server.ts:761-765`（reaper）、`src/adapters/openmontage/controlled-agent-runner.ts:58`（180 s 超时）。
- **可复用 store**：`PersistentJobStore`（租约、状态、事件、隔离）与既有 `RevisionStore`；**不新建 DB、不新增状态机**，只补续租心跳与结算前的租约护栏。
- **用户可见操作**：Director 面板「生成并比较提案」（`src/app/director/NarralensApp.tsx:124`）——一次超过 30 s 的真实比较应以 `succeeded` 结束并显示结果，而不是 `attention`/隔离。
- **轻量负例**：在集成测试里让租约在运行中被回收（真实 store 的 `reclaimLease`），断言最终**不得**写 `succeeded`、结果进隔离区、状态保持 `attention`；证明护栏不是无条件续租。无需真实 provider。
- **最终联验**：临时 runtime 上经真实 Host 路由发一次 >30 s 的真实比较，Job 事件含续租、终态 `succeeded`；同一 runtime 再注入一次租约丢失 → `attention` + 隔离；同请求重放不产生第二个等价 Job。
- **写范围**：`src/host/server.ts`（仅 `#createProposal`/`#runJob` 区段）、新增 `src/host/generic-job-lease.ts`、新增 `tests/agent-driven/integration/generic-job-lease.test.ts`。

### NL-011-B · created_task 作业的运行期恢复与工作台取消可见

- **目标**：Host 运行期也能结算 created_task_input 的过期租约与无主取消；用户能在工作台取消当前作业并看到真实恢复原因。
- **真实代码锚点**：`src/host/agent-driven/created-task-application.ts:160-171`（`recoverBeforeGeneric` 只在启动被调）、`src/host/agent-driven/created-task-store.ts:290-318`（排除集 + `reapExpired`，含 `cancel_requested` 且租约为空的结算）、`src/host/agent-driven/created-task-worker.ts:49`（只 claim `queued`）、`src/host/agent-driven/creation-application.ts:373-392`（`job.cancel`）、`src/app/system/SystemControlPanel.tsx:186-202,395`、`src/app/observation/PersonalRunControl.tsx:28`。
- **可复用 store**：`CreatedTaskStore`（`read`/`receipt`/`reapExpired`）、`PersistentJobStore.requestCancel`、`CreatedRenderSettlement` 的 attention 查询；**不新建 DB、不新增状态机**，只补周期调用与一个取消入口。
- **用户可见操作**：系统面板/运行控制里对当前作业的「取消」，以及取消或失联后显示的真实原因（`RENDER_INTERRUPTED_RECONCILIATION_REQUIRED` / `RENDER_PROCESS_RECONCILIATION_REQUIRED` / `JOB_LEASE_LOST_EXHAUSTED`），不把「重试中」显示成「恢复完成」（沿用 `SystemControlPanel.tsx:186-202` 的既有措辞纪律）。
- **轻量负例**：① 用过期或他人的 execution 绑定调用 `job.cancel` → 必须 `REVISION_CONFLICT`/`RUN_SCOPE_REQUIRED`，且 Job 状态与事件零变化；② 对已终态作业再次取消 → 幂等返回终态、不产生新事件。
- **最终联验**：临时 runtime 上跑一次真实 `task.prepare`，在工作台点取消 → 观察到 `cancel_requested` → `cancelled`（render 则为 `attention`），重开后读回一致；另在 Host **不重启**的情况下让一个 created_task 租约过期 → 周期恢复在有界时间内结算。
- **写范围**：`src/host/agent-driven/created-task-application.ts`、`src/app/system/SystemControlPanel.tsx`、`src/app/observation/PersonalRunControl.tsx`、新增取消控件与新增测试文件。

### MAIN 持有的共用文件（两票都不得自行改）

`src/host/persistent-job-store.ts`、`src/host/job-defaults.ts`、`src/host/projects/revision-store.ts`、`src/contracts/**`、`src/host/server.ts` 的路由注册与 reaper 接线区段（NL-011-A 只允许改 `#createProposal`/`#runJob`，若需扩大须先回 MAIN）。两票若发现必须改 store 或状态机，**停下并交 MAIN**，不得就地扩权。

## 4. 并行与必须等前置合同的边界

**可并行**

- 与 **NL-010**：本票的只读准备、A 的 Host 侧改动、B 的 app 侧改动可并行；但任何需要真实重型渲染或真实浏览器的联验必须等 NL-010 收尾，并由 MAIN 预约资源。NL-010 的 R4 修复（`02_REMAINING_PLAN.md:26`：写锁等待后会话过期仍提交）若触及 `server.ts` 或会话/锁代码，由 MAIN 统一排期，避免与 A 撞同一区段。
- 与 **NL-012 / NL-013**：两票的实现与 L1 测试可并行；NL-012（长片/100+ 镜规模）与 NL-013（风格精修）都是 V3 后置，其重型联验不得与本票同时跑。

**必须等前置合同**

1. **真正的通用队列**（跨 kind 准入、优先级、资源类、跨工程公平、容量变更的兼容语义）需 MAIN 先出队列准入合同；在此之前不得开工，也不得用「两票」冒充队列已实现。
2. **PROC-0 L2 REQUEST_CHANGES 未闭合前**不得触碰 R6，也不得把 R6 的 source8 纳入任何票。
3. **多机接管/多机队列**属 `02_REMAINING_PLAN.md:25` 明确的「后续范围核定」，本票不定义、不实现。

## 5. 本票 NOT_RUN 与声明

- 未修改任何源码；未启动或停止任何服务；未跑整库或任何测试；未新建 Job DB 或第二状态机。
- 未做动态测量：本文所有「已实测」均引用既有原件（NL-009 R3、NL-010 live-chain），本次未复跑。
- 未自签独立外审，未宣称任何阶段 PASS；PROC-0 与 R6 的待证项原样保留。
- 未触碰共享服务、其他窗口进程与旧媒体/证据目录。
