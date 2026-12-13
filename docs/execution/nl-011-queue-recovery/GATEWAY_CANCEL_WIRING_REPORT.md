# NL-011 · 工作台取消生产接线与 Gateway 复验 — 实施报告

- 票：`task_001db16e50e2` / 派单 `ctx_6172d27bd464` / 终端 `term_173d608a6ea52e410e1f0be30d80065b`
- 工作树：`Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`
- 接续：`RUNTIME_RECOVERY_CANCEL_REPORT.md` §4.2 的第 2、3 项（工作台接线未做 / 端到端 `job.cancel` 路由未跑）
- 范围：未渲染、未调用真实 provider、未跑全仓、未改 `src/app/agent-workbench-client.ts`、`src/app/m5/GatewayApiClient.ts`、`src/host/agent-driven/creation-application.ts`、`src/contracts/**`、全局入口、`DeliveryCard`。

---

## 0. MAIN 裁定的执行结果

| 裁定 | 本轮做法 | 证据 |
| --- | --- | --- |
| 确认 created-task-worker 已有每 250ms recover，沿用同一轮询，**禁止第二 timer** | 本轮**没有新增任何 timer**，`src/host/agent-driven/created-task-worker.ts` 未改 | §5 未改清单 |
| 让新取消控件从**实际 M5 工作台入口**可达，仅限现有 `PersonalRunControl` 调用位置与必要 import | 只改了 `src/app/m5/M5Panel.tsx` 的三处（1 个 import、1 个 `useMemo`、1 个调用位置），见 §1.1 | §2 命令 1、2 |
| 取消只带当前上下文提供的 `active_jobs`/`execution` | 控件只从 `context.active_jobs` 里挑作业，只发 `job_id` + `execution`（逐字段等于上下文里那一条） | `tests/app/m5-job-cancel.test.tsx` 断言 1 |
| 先核浏览器 shape、项目和运行状态，server 再按现有 `job.cancel` 鉴权 | 浏览器 shape（`sessionStorage['narralens.ui.session']` + 同源 Cookie + 闭合注册表）在真实 Gateway 上复验；项目/运行状态由控件筛，鉴权由 Host 的 `job.cancel` 现有规则判 | `tests/agent-driven/integration/gateway-job-cancel.test.ts` |
| 复用 `GatewayApiClient.uiCall` | 生产类未改一行，测试直接 `new GatewayApiClient(gatewayOrigin).uiCall(...)` | §1.3 |
| 在 M5Panel 联接时按已有 React pattern 稳定 port，避免轮询重置用户可见状态 | port 用既有 `useMemo` pattern（依赖 `[api]`）；控件把「被问的那条作业」留在 ref 里，轮询不再清空答复 | §1.1、§1.2 |
| 交付附件窗独占 `DeliveryCard` 及交付边界，两个窗口互不改对方范围 | `DeliveryCard.tsx` 未碰（其 mtime 2026-12-08 17:02 是别的窗口的未提交改动，本轮未读写） | §5 |
| 不把 fixture 结算称为真实渲染联验 | 本轮**没有渲染、没有媒体、没有真实 provider**；fixture 只提供「预留权威」与「浏览器 cookie jar」，其余全是生产件 | §2.2 |

---

## 1. 改动

### 1.1 `src/app/m5/M5Panel.tsx`（本轮只动这三处，其余未提交改动是别的窗口的）

```tsx
// 1) 必要 import
import {createJobCancelPort} from '../observation/JobCancelControl.js';

// 2) 稳定 port：与既有 uiClient 同一个 useMemo pattern，依赖只有 [api]
const jobCancelPort = useMemo(() => createJobCancelPort(
  { call: (surface, operation, input, signal) => api.uiCall(surface, operation, input, signal) },
), [api]);

// 3) 现有 PersonalRunControl 调用位置
{uiClient && connection === "connected" ? <PersonalRunControl client={uiClient} run={context?.active_run??null} nowMs={nowMs}
  jobs={context?.active_jobs??null}
  cancel={jobCancelPort}/> : null}
```

`connection === "connected"` 这个条件是工作树里**既有的**未提交改动，不是本轮加的；本轮只在同一条调用位置上补了 `jobs` 与 `cancel` 两个 prop。

### 1.2 `src/app/observation/JobCancelControl.tsx`（本轮唯一的生产逻辑改动）

轮询稳定性。原先控件的「问题对象」只由**当前候选**决定：作业被取消后它的状态不再是 `queued/running`，下一次 1.5s 轮询就会让它从候选里消失，scope 随之改变，用户刚看到的答复被清空。现在被问过的那条作业留在 ref 里：

```tsx
const subject = useRef<JobReceipt | null>(null);
const candidate = selectCancellableJob(props.jobs, props.projectId, props.runId);
if (candidate !== null) subject.current = candidate;
// 轮询不是一次新的提问：Host 给过的答复必须活过下一次读。
const asked = candidate ?? subject.current;
const scope = `${props.projectId}:${props.runId ?? ""}:${asked?.job_id ?? ""}:${asked?.attempt ?? ""}`;
```

换了项目、换了 Run、换了作业，scope 仍然会变，答复照旧被清空（不同的问题不共用一个答复）。

### 1.3 未改（逐个点名）

`src/app/agent-workbench-client.ts`、`src/app/m5/GatewayApiClient.ts`、`src/host/agent-driven/creation-application.ts`、`src/contracts/**`、`src/app/observation/DeliveryCard.tsx`、`src/app/observation/index.ts`、`src/host/agent-driven/created-task-worker.ts`、`src/host/agent-driven/created-task-application.ts`、`src/host/agent-driven/created-task-store.ts`。

> `src/app/observation/index.ts` 仍未导出新控件：该文件在本轮期间被别的写入者改动过（mtime 2026-12-08 17:00），按单 writer 约束本轮不写它。MAIN 接线时可直接具名导入 `../observation/JobCancelControl.js`，本轮就是这么接的。

---

## 2. 真实 Gateway 复验

### 2.1 被跑通的链路（全部是生产件）

```
GatewayApiClient.uiCall('agent.v1','job.cancel', {meta, project_id, job_id, execution})
  → POST <gateway>/narralens/api/ui/call
  → OpenFilmStudioGateway.#uiCall
      · #access.authenticateUi：独立 UI cookie + X-Narralens-Workbench-CSRF
      · 信封必须恰好 surface/operation/input 三字段
      · 闭合注册表 operation_allowlist（agent.v1 含 job.cancel / job.read）
  → ControlledStudioAccess.invokeUi：body.project_id 必须等于会话自己的项目
  → CreationApplication.#uiInvoke → dispatcher.invoke('job.cancel', …)
  → job.cancel 路由：ownsProject → preview 分支 → tasks.read → 逐字段比对 execution
      → PersistentJobStore.requestCancel（幂等）
      → CreatedTaskStore.receipt
  → 真实 HTTP 响应体 = 真实 JobReceipt
```

工作台侧读这个响应体用的是**工作台自己的窄门** `readJobReceipt`（`src/app/observation/JobCancelControl.tsx`）。浏览器侧 `agent-workbench-validator.ts` 仍然**没有 `JobReceipt` 定义**（上一轮 §4.1-1 的 MAIN 项未闭合），所以这条门仍然是控制自带的，不是合同级校验。

### 2.2 夹具里到底是什么（只有两处不是生产件）

1. **预留权威**：测试用真实 `CreatedTaskStore`（同一个 `f.host.revisions` 数据库）预留 created task，但 gate 的三个 port（`assertAllowed`/`bindStep`/`assertPrepared`）是空实现。也就是说「作业存不存在」是夹具给的，「作业存不存在之后发生的一切」全是生产件：job 行、`job_event`、取消、结算、回执、读回。
2. **浏览器的 cookie jar**：Node 的 `fetch` 没有 cookie jar，`sessionStorage` 也不存在。测试补上浏览器本来就有的两样东西——同源 `Cookie` 头（`narralens_ui_*`）与 `sessionStorage['narralens.ui.session']`（真实 exchange 返回的 csrf/expires_at）。生产客户端代码一行未改。

被夹具**按住**的是「谁持有租约」：生产 worker 只领取 `state='queued'` 的 created task，测试在同一次同步执行里把 job 置为 `running` 并持有租约，所以生产 worker 不会抢走它（真实 `drain()` 的领取条件见 `created-task-worker.ts:63`）。

**没有渲染，没有媒体，没有真实 provider。** 本轮不声称任何真实渲染联验。

---

## 3. 实际执行的命令与结果

| # | 命令 | exit | 结果 |
| --- | --- | --- | --- |
| 1 | `npx vitest run tests/app/m5-job-cancel.test.tsx`（首跑） | **1** | 3 tests / 3 failed：面板停在 `data-narralens-panel="idea"`（缺 `#/refine/project-1` 路由），见 §3.1 |
| 2 | `npx vitest run tests/app/m5-job-cancel.test.tsx`（补路由后） | **1** | 1 failed：`INVALID_CONTEXT` —— 我抄的 `RUN.workflow.stage_ids` 少了三个阶段，合同要求 `local-short-film` 的完整阶段表，见 §3.1 |
| 3 | `npx vitest run tests/app/m5-job-cancel.test.tsx`（修正后） | **0** | **3 passed** |
| 4 | `npx vitest run tests/app/m5-job-cancel.test.tsx`（**变异复验**：把 `asked = candidate ?? subject.current` 改回 `asked = candidate`） | **1** | `keeps the answer when the workbench polls again` 失败（答复被轮询清空）⇒ 断言真的命中了修复点；随后已从磁盘恢复原文件 |
| 5 | `npx vitest run tests/agent-driven/integration/gateway-job-cancel.test.ts`（首跑） | **1** | `This execution attempt already has a job` —— 两次预留用了同一个 `(project, run, plan, step, attempt)`，见 §3.1 |
| 6 | `npx vitest run tests/agent-driven/integration/gateway-job-cancel.test.ts`（修正后） | **0** | **1 passed**（真实 Gateway 全链路，11.4s） |
| 7 | `npx vitest run tests/agent-driven/integration/gateway-job-cancel.test.ts`（补上下文读回与持久行断言后） | **0** | **1 passed**（14.2s） |
| 8 | `npx tsc --noEmit` | **0** | 首跑有 1 处 TS2493（我的 mock 少声明 `input` 形参），改正后无输出、exit 0 |
| 9 | `npx vitest run tests/agent-driven/product/observation-ui.test.tsx tests/agent-driven/product/creator-workbench.test.tsx tests/agent-driven/product/research-run-control.test.tsx tests/agent-driven/product/nl009-system-run-status.test.tsx tests/agent-driven/integration/created-task-runtime-recovery.test.ts` | **0** | **5 files / 139 passed**（M5 面板套件 95 例在内） |
| 10 | `npx vitest run tests/app/JobCancelControl.test.tsx tests/app/m5-job-cancel.test.tsx tests/agent-driven/integration/gateway-job-cancel.test.ts tests/agent-driven/integration/created-task-runtime-recovery.test.ts tests/agent-driven/product/observation-ui.test.tsx tests/agent-driven/product/creator-workbench.test.tsx tests/agent-driven/product/research-run-control.test.tsx tests/agent-driven/product/nl009-system-run-status.test.tsx` | **0** | **8 files / 157 passed**（见 §3.2） |

未执行：B1 全仓、任何渲染、任何真实 provider、任何 GPU/重型测试。真实取消渲染按本阶段约定串行执行（本轮只有一条真实取消，且没有渲染）。

### 3.1 首跑失败的 3 处与处置（都是测试侧，生产行为正确）

1. **面板停在 idea 阶段**：M5 面板按 Studio 页的 `#/refine/<project>` 路由装载，既有工作台夹具在 `beforeEach` 里设这个 hash。补上。
2. **`INVALID_CONTEXT`**：浏览器合同里 `WorkflowRun.workflow.stage_ids` 必须等于 `local-short-film` 的完整阶段表（我抄成 3 个阶段）。用合同自己的阶段表。
3. **预留冲突**：`created_task_input` 对 `(project_id, run_id, plan_version, step_id, execution_attempt)` 唯一。给每条预留自己的 `attempt`。

### 3.2 覆盖面

| 文件 | 用例 | 断言的事 |
| --- | --- | --- |
| `tests/app/m5-job-cancel.test.tsx` | 3 | M5 入口真的出现「取消当前作业」；点下去发的正是 `uiCall('agent.v1','job.cancel', {meta, project_id, job_id, execution})`，其中 `execution` 与上下文里那一条逐字段相等；页面显示的是 **Host 答复的状态**（「取消已记录，尚未结算；结果仍可能到达」），不是本地推定；答复之后不再提供第二次取消；1.5s 轮询之后答复仍在、按钮仍不出现；上下文没有活动作业时根本不提供取消 |
| `tests/agent-driven/integration/gateway-job-cancel.test.ts` | 1（含 9 段断言） | 真实链路的取消（回执 `cancel_requested`，持久 job 行也是 `cancel_requested`）；`job.read` 读回同一状态；重复取消**不新增 job_event**；错配 `execution` → `REVISION_CONFLICT` 且该作业的事件数不变；另一个项目的作业 → `NOT_FOUND`；信封里的 `project_id` 不是会话自己的项目 → `ORIGIN_REJECTED` 403；没有 UI 证明 → `UNAUTHORIZED` 401；另一个 principal 连 native-open 都是 404；`context.read` 真的把这条作业和它的绑定发布在 `active_jobs` 里 |
| `tests/app/JobCancelControl.test.tsx` | 14 | 上一轮既有（控件自身） |

---

## 4. 覆盖与缺口

### 4.1 本轮闭合的 §4.2 缺口

| 上轮缺口 | 本轮 |
| --- | --- |
| 2. 工作台接线未做（`M5Panel.tsx:1720`） | **已做**，并有 M5 入口级用例（§1.1、§3 命令 1–4） |
| 3. 端到端 `job.cancel` 路由未跑 | **已跑**：取消、读回、重复、越权（跨项目 403 / 跨项目作业 NOT_FOUND）、错配绑定 REVISION_CONFLICT，全部走真实 Gateway |
| 1. 浏览器侧缺 `JobReceipt` 校验器 | **仍未闭合**（MAIN 项）：本轮继续用控件自带的窄门 `readJobReceipt`，它只校验控件读/显示的字段，不等于合同级校验 |

### 4.2 仍未做 / NOT_RUN

1. **浏览器合同仍无 `JobReceipt` 定义**（`src/contracts/agent-workbench-validator.ts`）。`readJobReceipt` 是控制自带的窄门：身份、状态枚举、`attempt` 整数、可空 ref、可空 `bootstrap`、`next_actions`、`execution` 结构。它**不是**完整合同校验。需要 MAIN 在 contracts 侧补定义后改为 `validateAgentDefinition('JobReceipt', …)`。
2. **真实渲染取消未联验**：本轮的作业是真实预留、真实取消、真实回执，但没有跑过「渲染中取消 → `attention` + `RENDER_INTERRUPTED_RECONCILIATION_REQUIRED`」这条真实渲染链路（上一轮用真实 store + 夹具 processor 证过语义，本轮沿用那个结论，未再跑渲染）。
3. **预览执行分支未跑**：`job.cancel` 里 `this.#previews.execution(...)` 那条分支（预览作业）本轮未触达——它需要真实发布预览，代价过高。其余分支（created task）已实测。
4. **`src/app/observation/index.ts` 未导出新控件**：该文件本轮被别的写入者改动过（mtime 17:00），按单 writer 不动。
5. **并发写入的未提交改动**：工作树里 `src/host/agent-driven/creation-application.ts`（mtime 17:23）、`src/app/observation/DeliveryCard.tsx`（17:02）、`src/app/observation/index.ts`（17:00）、`src/app/agent-workbench-client.ts`（16:58）在本轮期间被别的窗口改过。本轮**没有**读写这几个文件，但命令 10 的实跑结果因此是在当时的磁盘内容上取得的；MAIN 复核时请以自己 checkout 的内容再跑一次。
6. **`native_bridge` 通道未跑**：`job.cancel` 对 `native_bridge` 主体返回 `ORIGIN_REJECTED`。本票的 Gateway 路径只产生 `trusted_ui` 主体，该分支未实测。

---

## 5. 文件与 SHA256（磁盘实测）

| 文件 | 状态 | SHA256 |
| --- | --- | --- |
| `src/app/observation/JobCancelControl.tsx` | M（上一轮 A，本轮改轮询稳定性） | `718e26547ddc95a2d2454fb00bdb3c8bcb69a512d91958577b32d9ed942718ab` |
| `src/app/m5/M5Panel.tsx` | M（**含别的窗口的未提交改动**；本轮只加 §1.1 那三处） | `b101b6349df1bedeaa094c64b3c75714994c4686f48f4a626c5326415cd4be67` |
| `tests/app/m5-job-cancel.test.tsx` | A | `380992572fa8123ab90ff6d993785285cc8a6e2b96c2b0b029ef8c403027d714` |
| `tests/agent-driven/integration/gateway-job-cancel.test.ts` | A | `555c2b91f0410382359aa7b87f5f8f46f44aaadeee3e58d1faaf8c01eff5b25f` |

未改（逐个点名）：`src/app/agent-workbench-client.ts`、`src/app/m5/GatewayApiClient.ts`、`src/host/agent-driven/creation-application.ts`、`src/contracts/**`、`src/app/observation/DeliveryCard.tsx`、`src/app/observation/index.ts`、`src/app/observation/PersonalRunControl.tsx`、`src/app/system/SystemControlPanel.tsx`、`src/host/agent-driven/created-task-*.ts`、`src/host/agent-driven/creation-application.ts`、`tests/agent-driven/integration/helpers/created-project-fixture.ts`、`tests/agent-driven/product/observation-ui.test.tsx`（含别的窗口的未提交改动，本轮未读写）。

本报告不构成独立外审，也不构成任何阶段 PASS。
