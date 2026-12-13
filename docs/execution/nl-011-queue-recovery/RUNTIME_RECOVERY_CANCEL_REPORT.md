# NL-011-B · created_task 运行期恢复与取消可见 — 实施报告

- 票：`task_c3bd9e7283eb` / 派单 `ctx_af1891e43d44` / 终端 `term_4ec7300cd5019b74ed904c5e1158bfaf`
- 工作树：`Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`
- 本轮 429 证据原样保留：`docs/execution/nl-011-queue-recovery/QUOTA_STOP_task_c3bd9e7283eb.json`（未读未改）
- 范围：未渲染、未调用真实 provider、未跑全仓、未改 server.ts / Job store / schema / 公共合同 / NL-010 文件。

---

## 0. 前提更正（MAIN 必读）

`QUEUE_RECOVERY_PREPARATION.md` §1 称「created_task 专用恢复只在 Host 启动时运行，运行期没有周期调用」。**实测该前提不成立**，证据是精确调用点：

| 位置 | 事实 |
| --- | --- |
| `src/host/agent-driven/created-task-worker.ts:39-44` | `drain()` 的**第一句**就是 `this.processor.recover()`，并且在容量判断之前 |
| `src/host/agent-driven/created-task-worker.ts:34` | `start()` 用 `setInterval(()=>this.drain(), pollMs)` 周期调用 `drain()` |
| `src/host/agent-driven/created-media-processor.ts:12` | `recover:()=>draft.recover()` |
| `src/host/agent-driven/created-draft-processor.ts:173` | `recover(){this.tasks.reapExpired(...)}` —— 与启动恢复**同一个** `CreatedTaskStore`/`CreatedRenderSettlement` 路径 |
| `src/host/agent-driven/creation-application.ts:631` | `start(){…;this.#tasks?.start();…}` |
| `src/host/server.ts:787` | `listen` 之后调用 `this.#agentApplication?.start?.()`，即生产上该 worker 一直在轮询 |
| `src/host/agent-driven/creation-application.ts:256` | 生产参数 `capacity:1`、`pollMs` 默认 250 |

`created-media-processor.ts:11` 的既有注释写明：「Run it once, never let two recoverers race the same original Job」。

**因此本轮没有新增第二个定时器。** 两个驱动会竞争同一批 `reapExpired` 事务，而该注释已经把「单一 recoverer」写成了设计约束。运行期周期已经存在且正确：本轮做的是（a）用真实 Store fixture 证明它成立，（b）补关闭守卫，（c）把挂点精确交给 MAIN。若 MAIN 仍要在别处加周期，**唯一安全的挂点是延长既有 poll 语义，而不是再开一个 timer**；冲突点即上表 `drain():39-44` 与 `creation-application.ts:631`。

---

## 1. 改动

### 1.1 Host（本轮独占文件）

`src/host/agent-driven/created-task-application.ts`

- `recoverBeforeGeneric()` 与 `start()` 增加 `#closed` 守卫：关闭之后任何结算都被拒绝（`close()` 之后数据库正在关闭，结算会写一个正在关闭的库）。
- 注释写明「运行期周期 = worker 的 poll」，以及为什么不加第二个 timer。
- `close()` 行为不变。

### 1.2 工作台

- **新增** `src/app/observation/JobCancelControl.tsx`（相关新控件）
  - `selectCancellableJob(jobs, projectId, runId)`：只有「同项目 + 带真实 execution 绑定 + 绑定到本 Run + 状态仍为 queued/running」的作业才可能被提供取消；其它一律不提供。
  - `describeJobState(state)`：显示**原 Job 自己的终态**。`attention` 文案是「需要按原对账流程人工核对，未自动恢复」，`completed_after_cancel` 是「取消后结果仍已到达，按原对账语义保留」——**从不显示「已取消」推定，也从不显示「恢复完成」**。
  - `createJobCancelPort(transport)`：只发 `agent.v1` / `job.cancel`（复用既有 operation，未新增 Job 状态权威），并对回执做身份校验：另一项目或另一 Job 的回执在这里被拒绝，不予显示。
  - `readJobReceipt(value)`：见 §4.1。
  - 组件：没有 port ⇒ 什么都不渲染（fail closed）；`jobs===null` ⇒ 显示「未读回作业事实，状态未知。」且不提供写；`unavailable` ⇒ 显示「当前连接未确认，不提供取消。」且不提供写；一次请求成功后**不再从旧事实提供第二次取消**；结果未知时保留同一 `meta.idempotency_key`/`correlation_id`，重试是对同一请求的对账而不是新发一次取消。
- `src/app/observation/PersonalRunControl.tsx`：新增可选 `jobs` / `cancel`，渲染上面的控件；**省略时与本轮之前完全一致**。
- `src/app/system/SystemControlPanel.tsx`：新增可选 `projectId` / `jobs` / `cancel`，在「本次制作状态」区内渲染同一控件；**省略时与本轮之前完全一致**。

---

## 2. 实际执行的命令与结果

| # | 命令 | exit | 结果 |
| --- | --- | --- | --- |
| 1 | `npx vitest run tests/app/JobCancelControl.test.tsx`（首跑） | **1** | 12 tests / 5 failed（见 §3） |
| 2 | `npx vitest run tests/app/JobCancelControl.test.tsx`（修正后） | **0** | **14 passed** |
| 3 | `npx vitest run tests/agent-driven/integration/created-task-runtime-recovery.test.ts` | **0** | **5 passed** |
| 4 | `npx tsc --noEmit` | **0** | 无输出 |
| 5 | `npx vitest run tests/agent-driven/product/creator-workbench.test.tsx tests/agent-driven/product/nl009-system-run-status.test.tsx tests/agent-driven/product/observation-ui.test.tsx tests/agent-driven/product/research-run-control.test.tsx tests/app/JobCancelControl.test.tsx` | **0** | **5 files / 148 passed**（既有 134 + 新增 14） |

未执行：B1 全仓、任何渲染、任何真实 provider、任何 GPU/重型测试。

---

## 3. 首跑失败的 5 处与处置

1. **4 处是我的测试夹具错**：`binding()` 直接用了合同向量的 `run_id`（`id1`），与被测 Run 不符，于是「合法绑定」用例里根本没有候选。改为默认 `run_id: RUN`。
2. **1 处是真实生产缺口（重要）**：`createJobCancelPort` 最初用 `validateAgentDefinition<JobReceipt>('JobReceipt', body)`，实际抛 `Unknown workbench contract definition` —— 浏览器侧校验器 `src/contracts/agent-workbench-validator.ts` 只注册了 11 个定义，**没有 `JobReceipt`**。也就是说第一版实现在生产上会拒绝每一个真实回执。`src/contracts/**` 不在本轮可写范围，故改用本文件内的窄门 `readJobReceipt`（见 §4.1），并把「补浏览器侧 JobReceipt 校验器」列为 MAIN 项。

---

## 4. 覆盖与缺口

### 4.1 已验证（真实 Store / 真实传输形状，无渲染）

`tests/agent-driven/integration/created-task-runtime-recovery.test.ts`（真实 `RevisionStore` + `PersistentJobStore` + `CreatedTaskStore` + `CreatedTaskWorker`，只有预约权威与 processor 是夹具）：

- **运行期逾期结算，无需重启 Host**：草稿类预留的租约过期后，worker 的 poll 把 `reapExpired` 的结算回调以 `pending` 落账，作业以 attempt 2 重新领取；结算前状态保持 `running`/`lost-worker`（证明不是启动时做的）。
- **无主取消**：`cancel_requested` 且无租约 ⇒ 结算为 `cancelled`，只多一条事件，且**永不重新领取**（`executed===0`）。
- **重复取消**：`requestCancel` 两次只产生一次事件；结算为 `cancelled` 之后再取消不再产生事件。
- **已运行渲染 vs 未开始任务**：过期租约的 `render_snapshot` ⇒ `attention` + `terminal_reason='RENDER_INTERRUPTED_RECONCILIATION_REQUIRED'`，租约清空，**从不声明为已取消、从不自动重试**；同一趟里未开始的 queued 任务与租约仍健康的 running 作业**完全不被触碰**；第二趟 `reapExpired` 返回 0。
- **生产组合 + 关闭停止计时**：真实 `CreatedTaskApplication` 的启动恢复与运行期周期结算同一个 `reapExpired`；`close()` 之后再让一条租约过期，等待 120ms，`recover` 计数不变、作业仍是 `running`；`recoverBeforeGeneric()` 与 `start()` 都抛 `Created task application is closed`。

`tests/app/JobCancelControl.test.tsx`（happy-dom + Testing Library，14 例）：

- 无 port ⇒ 空渲染；`jobs===null` ⇒ 未知文案且无按钮；另一项目 / 另一 Run / 无绑定 / 已结算作业 ⇒ 无按钮；`unavailable` ⇒ 无按钮；
- 合法活动作业 ⇒ 发送的正是读回的那条 `{project_id, job_id, execution, meta}`，并显示 Host 答复的**原状态**；答复后不再提供第二次取消；
- `attention` 答复保留对账文案，且页面上不出现「恢复完成」；
- 结果未知 ⇒ 显示「取消结果尚未核实…」，重试复用同一 `idempotency_key` 与 `correlation_id`；
- `readJobReceipt` 接受合同自带的 `definition:JobReceipt:valid` 向量，拒绝 null/字符串/数组/非字符串 job_id/未知状态/非整数 attempt/非字符串 next_actions/非法 execution/非对象 result_ref 与 bootstrap；
- `createJobCancelPort` 只发 `agent.v1`/`job.cancel` 且输入字段与合同一致，拒绝另一 Job 的回执；
- `SystemControlPanel`：不传 `projectId` 时不出现取消控件；`observationUnavailable` 时不出现按钮。

### 4.2 未做 / NOT_RUN（需 MAIN 或真实联验）

1. **浏览器侧缺 `JobReceipt` 校验器**（`src/contracts/agent-workbench-validator.ts`）。本轮用 `JobCancelControl.tsx` 内的窄门 `readJobReceipt` 顶上：它只校验本控件读取/显示的字段（身份、状态枚举、attempt 整数、可空 ref、next_actions、execution 结构），**不等于完整合同校验**。建议 MAIN 在 contracts 侧补 `JobReceipt` 定义后，改为调用 `validateAgentDefinition('JobReceipt', …)`。
2. **工作台接线未做**（`src/app/m5/M5Panel.tsx` 不在本轮可写范围）。精确挂点：`src/app/m5/M5Panel.tsx:1720`
   ```tsx
   <PersonalRunControl client={uiClient} run={context?.active_run??null} nowMs={nowMs}
     jobs={context?.active_jobs ?? null}
     cancel={createJobCancelPort({call:(s,o,i,sig)=>api.uiCall(s,o,i,sig)})} />
   ```
   （`GatewayApiClient.uiCall` 是 public；`AgentWorkbenchClient.#call` 是私有，故必须走 Gateway 传输。）
3. **端到端 `job.cancel` 路由未跑**：跨项目 `NOT_FOUND`、过期/错配绑定 `REVISION_CONFLICT`、`native_bridge` `ORIGIN_REJECTED`、预览执行分支，都需要真实 `CreationApplication` + 真实预留任务 + 运行中的 worker；本轮禁止渲染与真实 provider，故**未执行**。已验证的只有 store 层 `requestCancel` 幂等与本控件的绑定筛选。
4. **`src/app/observation/index.ts` 未导出新控件**：该文件本轮已被其他写入者修改，按单 writer 约束本轮不动；MAIN 接线时可直接从 `../observation/JobCancelControl.js` 具名导入。
5. **仍需真实联验**：
   - 真实 Host + 真实 Run 授权下，运行期 poll 对 `render_snapshot` 逾期租约的 `attention` 结算与 `CreatedRenderSettlement` 的联动（本轮用真实 store + 夹具 processor 证明语义，未跑真实渲染器）；
   - 关闭期间正在飞行的 `drain()` 与 `close()` 的竞态（本轮证明 close 之后不再结算，未构造并发关闭窗口）；
   - 工作台在真实 Gateway 下的取消往返（传输层、CSRF、幂等键重放）。

---

## 5. 文件与 SHA256（磁盘实测）

| 文件 | 状态 | SHA256 |
| --- | --- | --- |
| `src/host/agent-driven/created-task-application.ts` | M | `688ea3adcee8ea84f51a4ae7fd93be2cf82f1cbe76a936deb57b5f8b008ea65b` |
| `src/app/observation/JobCancelControl.tsx` | A | `5b131c68f10bc48bc4b28bd0260eab3d992105bdf4b876ae87d219fedd747a70` |
| `src/app/observation/PersonalRunControl.tsx` | M | `87ffd64a9158731414c6c2347f7fb57ba0f7b774e7ffec38ba3e9995bb41c38d` |
| `src/app/system/SystemControlPanel.tsx` | M | `c2eeb4581d846930c8c0f20897a325af05c41fb25c8575d1612d6e9a09e85cff` |
| `tests/app/JobCancelControl.test.tsx` | A | `0b1122816bc15def21cb0280cec13237ef24944e8a280332bfd1e30a8bf00050` |
| `tests/agent-driven/integration/created-task-runtime-recovery.test.ts` | A | `7641832d0c351250ac62cc6ac8f3f657a3c80164726e30d99cff43c03c549462` |

未改：`src/host/server.ts`、`src/host/persistent-job-store.ts`、`src/host/agent-driven/created-task-store.ts`、`src/host/agent-driven/created-task-worker.ts`、`src/host/agent-driven/creation-application.ts`、`src/contracts/**`、`tests/agent-driven/integration/helpers/created-project-fixture.ts`，以及 NL-010 的工作台旁白/发布文件。

本报告不构成独立外审，也不构成任何阶段 PASS。
