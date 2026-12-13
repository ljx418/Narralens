# NL-011 · app 取消控件的观察实例与有界对账（实现报告）

- 票：`task_dd0bd0e109a6` · dispatch `ctx_0a8f56893652` · terminal `term_34913f9b546125c6aa20c69d48a2ce12`
- 工作树：`/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`（分支 `agent-driven/main-a-integration`）
- HEAD：`fe665c32c491d2acc526fa4f05d334e58e436841`（本轮未提交；两个改动文件是未跟踪文件，属更早的 NL-011-B 票）
- 规范：`docs/execution/nl-011-queue-recovery/CANCEL_SCOPE_RECONCILIATION.md`（canonical 检出，只读）
- 范围：**只改** `src/app/observation/JobCancelControl.tsx` 与 `tests/app/JobCancelControl.test.tsx`。B2 服务端三个根因未重写。

## 1. 规范逐条落点

### 1.1 A → B → A 是三个观察实例；首个 A 的迟到结果不得写入第二个 A，也不得释放第二个 A 的请求状态

改动前控件用 **scope 字符串**（`project:run:job:attempt`）当身份：A → B → A 时字符串回到原值，首个 A 的迟到答复会通过 `identity.current !== current` 的检查而被显示，首个 A 的 `finally` 也会把第二个 A 的 busy 清掉。

改动后（`src/app/observation/JobCancelControl.tsx:236-247`、`:441-447`）：

- `interface ObservationInstance { token; scope; controller }`；`token` 是**一次性对象**（`createObservation` 每次 new 一个 `{}`），scope 字符串只说明「观察的是什么」，token 说明「这是哪一次观察」。
- scope 变化 ⇒ 新建实例（`setInstance`）+ 清 answer/message/busy/reconciling/reading/reconciliation + 清 pending 与请求标识。回到 A 时 scope 字符串虽与首个 A 相同，但实例 token 不同 ⇒ 仍是第三个实例。
- 所有异步回调（取消答复、读回每一轮、`finally`）都用 `isCurrent(token)` 判定：`alive.current && instanceRef.current.token === token`。首个 A 的答复与首个 A 的 `finally` 因此对第二个 A 无效（迟到答复被丢弃；`finally` 不清第二个 A 的 busy，也不清它的 pending）。
- 请求标识（幂等键）随 scope 变化释放 ⇒ 第二个 A 是**新的请求 token**（与规范「作业的幂等键仍按原服务合同处理、两种标识用途不同」一致：实例 token 是观察身份，幂等键是服务合同的身份，二者不混用）。

### 1.2 复用既有 AbortSignal；旧实例退出会中止传输与延时等待；中止等待 ≠ 撤销已提交的取消请求

- `JobCancelPort.cancel/read` 增加可选 `signal`，`createJobCancelPort` 把它作为 `transport.call(surface, operation, input, signal)` 的**第四个参数**传下去（`src/app/observation/JobCancelControl.tsx:170-196`）。`WorkbenchUiTransport.call` 与 `GatewayApiClient.uiCall` 本来就支持这个 signal（`src/app/agent-workbench-client.ts:57-59`、`src/app/m5/GatewayApiClient.ts:118-129`），**没有新增传输、没有新增凭据、没有改这两个文件**。
- signal 只出现在传输的第四个参数，**不进请求体**：既有测试断言 `job.cancel`/`job.read` 的 input 形状不变。
- 实例退出（scope 切换、卸载）时 `useEffect` 的 cleanup `controller.abort()`（`:446-450`）：传输与延时等待一起中止。
- 语义上中止**只停止浏览器等待**：代码里没有任何撤销动作，abort 后不重发、不改写 Host 侧状态；错误分支的文案明确写「中止只停止浏览器等待，已提交的取消请求不会被撤销」。
- 延时等待 `waitFor` 绑定 signal（`:249-266`），实例一结束，延时立刻结束。

### 1.3 有界墙钟内读作业；耗尽后保留已知的 cancel_requested 或明确未知

- 整个读回有墙钟（`readBackTimeoutMs`，默认 5000ms）：读回有自己的 `AbortController`（`:317-352`），墙钟到点即 abort；`readWithin`（`:270-295`）让**单次挂起的 read** 也在剩余墙钟内结束；读回结束时总是 `controller.abort()`，把挂起的传输释放掉。
- 读回耗尽后**保留已知状态**：最后一次已知回执（通常是 `cancel_requested`）原样显示，不谎称已取消；读失败/读被中止都不是确认。
- UI 上读回期间显示「正在读回该作业的终态…」，墙钟耗尽后该行消失，用户看得见「读回已经结束、状态仍未结算」。

### 1.4 对账时继续读同一作业，不再提交新取消；外层既有观察事实能提供终态时按原身份采用

- 取消提交后按钮「取消当前作业」消失（`target = answer === null ? candidate : null`），**不提供第二次取消**。
- 提供独立按钮「对账该作业状态」：只调用既有 `job.read`，读**同一个 job_id/project_id**，永远不调用 `job.cancel`。
- 外层观察事实的采用：`adoptSettledObservation`（`:359-376`）在外层 `jobs` 里找**同一 project_id + job_id + attempt** 的已结算回执（`succeeded/failed/cancelled/attention/completed_after_cancel`）；找到就按原身份采用为该作业的答复。**没有新定时器、没有持久状态、没有新写**。
  （Host 的 `Context.active_jobs` 只排除 `succeeded/failed/cancelled/attention`，`completed_after_cancel` 仍在其中，所以外层观察确实能带来终态。）

### 1.5 即时展示可信取消回执

取消答复一到就 `setAnswer(receipt)`（`:499-501`），不等读回结束；读回只是在同一身份下把状态收敛到终态。

## 2. 改动清单（只有两个文件）

`src/app/observation/JobCancelControl.tsx`

| 位置 | 改动 |
| --- | --- |
| `JobCancelPort.cancel/read` | 增加可选 `signal`（`AbortSignal \| undefined`） |
| `createJobCancelPort` | 把 signal 作为 `transport.call` 的第四个参数传下去，不进请求体 |
| `JobCancelControlProps` | 增加 `readBackTimeoutMs` |
| 新增 `ObservationInstance` / `createObservation` | 一次性 token + scope + AbortController |
| 新增 `waitFor` / `readWithin` | 可中止的延时；受墙钟约束的单次读取 |
| `readBackTerminalState` | 改为墙钟有界；自带 controller；结束时释放传输 |
| 新增 `adoptSettledObservation` | 采用外层观察里同一作业的已结算状态 |
| `JobCancelControl` | 实例 token 取代 scope 字符串当身份；`isCurrent(token)` 把关每个异步回调；即时显示回执；读回期间可见；新增「对账该作业状态」按钮；scope 切换/卸载 abort |

`tests/app/JobCancelControl.test.tsx`：25 个用例（新增 5 个，见 §3）。

## 3. 新增用例与变异可打红（mutation-killable）

新增/修改的用例（全部在 `tests/app/JobCancelControl.test.tsx`）：

1. `keeps the first A's late answer and its late finally out of the second A` —— A → B → A；首个 A 的取消永不答复，第二个 A 另有一次取消；首个 A 的迟到答复必须**不显示**，首个 A 的 `finally` 必须**不清掉第二个 A 的 busy**。
2. `aborts the transport and the wait when the observation ends` —— 卸载后该次交互的 signal 必须 `aborted === true`。
3. `keeps the known state when the read-back hangs past the wall clock` —— read 永不答复：读回在墙钟内结束（其 signal 被 abort）、保留已知 `cancel_requested`、仍可对账。
4. `reads the same Job again after the window expired, without cancelling again` —— 窗口耗尽后作业才结算：用**单独一次读**收敛，`job.cancel` 调用次数仍为 1。
5. `adopts the settled state the outer observation already carries` —— 外层观察带来同一作业的 `completed_after_cancel` 时按原身份采用，且不产生新的取消写。

变异证据（每次只改生产文件一处，跑完立刻还原）：

| 变异 | 结果 |
| --- | --- |
| `createObservation` 的 `token` 由 `{}` 改成 `scope`（令牌可复用，退回 A→B→A 缺陷） | `keeps the first A's late answer and its late finally out of the second A` **变红**（1 failed / 24 passed） |
| 读回的墙钟与单次读取上限都改成 3600_000（墙钟形同取消） | `keeps the known state when the read-back hangs past the wall clock` 与 `reads the same Job again after the window expired…` **变红**（2 failed / 23 passed） |

其余新增用例未被这两处变异打红，属已知边界，如实记录（见 §5）。

**磁盘状态**：所有临时变异都已还原；还原后 `src/app/observation/JobCancelControl.tsx` 的 SHA256 与本报告 §6 一致，`grep -n "3_600_000\|MAX_SAFE"` 无命中。未 reset/stash 任何别人的文件；工作树里其它 lane 的改动保持原样。

## 4. 实际命令与 exit

| 命令 | exit | 结果 |
| --- | --- | --- |
| `npx vitest run tests/app/JobCancelControl.test.tsx` | 0 | 25 passed |
| `npx vitest run tests/app/m5-job-cancel.test.tsx` | 0 | 3 passed |
| `npx tsc --noEmit` | 0 | 无错误（上一轮 A4 lane 的 `tests/host/media-admission.test.ts` 错误已不在本工作树） |
| `npx vitest run tests/app/JobCancelControl.test.tsx`（变异 M1：token 可复用） | 1 | 1 failed / 24 passed |
| `npx vitest run tests/app/JobCancelControl.test.tsx`（变异 M2：墙钟取消） | 1 | 2 failed / 23 passed |

聚焦测试输出留档：`docs/execution/nl-011-queue-recovery/NL011_CANCEL_APP_SCOPE_FOCUSED_TESTS.txt`（25 passed，exit 0）。

## 5. NOT_RUN / 已知边界 / 留给 MAIN

1. **浏览器侧 `JobReceipt` 契约校验器仍缺**：`src/contracts/agent-workbench-validator.ts` 没有 `JobReceipt` 定义，`src/contracts/**` 本轮不可写。控件仍用自带的窄门 `readJobReceipt`，只保证「控件用到的字段符合契约形状」，**不是合同级校验**。合同侧补定义后应改用 `validateAgentDefinition`。
2. **本候选不由我自签独立外审，也不自称任何阶段全绿**；`NL011_CANCEL_INDEPENDENT_REVIEW.md` 的 MAJOR 2/3 是本票目标，请未参与者复核。
3. **只跑了聚焦套件**：未跑全仓套件、未跑 `render-settlement-host` 等重型/渲染套件、未跑真实浏览器（无重型浏览器任务）。既有 `tests/host/proposal-job-lease.test.ts` 的负载偶发超时本轮未复跑（本票不碰该路径）。
4. **端到端未验**：本轮未通过真实 Gateway 走一遍「取消 → 外层观察带终态 → 采用」的完整链路（未写新的集成用例），只做了控件级与既有 `m5-job-cancel` 接线级验证。
5. **未覆盖的边界**：
   - 取消请求本身没有墙钟（只受实例 signal 约束）：若 Host 一直不答复，控件保持 busy，只能靠「对账该作业状态」读同一作业；这是「写请求不设墙钟」的取舍，规范只对读回要求墙钟。
   - 卸载时的 `finally` 不会写任何状态（`alive` 判定），因此卸载后 UI 上看不到「已提交但未知」的提示——这是刻意的：卸载即离开观察。
   - 新增用例 2（卸载）与 5（采用）在上述两次变异下**未变红**：卸载由 signal 的 `aborted` 断言覆盖、采用由采纳后的文案断言覆盖，它们不是这两处变异的目标。
6. **未改动**：`src/app/agent-workbench-client.ts`、`src/app/m5/GatewayApiClient.ts`、`src/app/m5/M5Panel.tsx`、`src/app/observation/PersonalRunControl.tsx`、`src/app/system/SystemControlPanel.tsx`、`src/contracts/**`、B2 的三个服务端文件（`creation-application.ts` / `created-preview-worker.ts` / `created-task-store.ts`）。M5Panel 既有接线 `{ call: (surface, operation, input, signal) => api.uiCall(surface, operation, input, signal) }` 本就把 signal 透传，无需改动即生效。
7. 本轮**没有新增任何 authority、状态机、CAS、定时器或持久状态**；唯一新增的定时器是读回的墙钟与可中止的延时等待，都在一次交互内结束。

## 6. 文件与 SHA256（磁盘实测）

```
76e7448a9a9f99cd0d735e44436e084ba9b43d5e60ba592168d101d6ea41d7dd  src/app/observation/JobCancelControl.tsx
a6f9548b1f68355dd58fbfd3db942a93f3d9d55f750377b2e831d5eb8db1228c  tests/app/JobCancelControl.test.tsx
```

（报告与留档文件的 SHA256 见 worker_done 正文；两个改动文件是未跟踪文件，未提交、未 push。）
