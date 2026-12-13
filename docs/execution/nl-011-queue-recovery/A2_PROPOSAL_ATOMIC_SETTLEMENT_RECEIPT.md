# NL-011-A2 · 提案结果与作业结算原子可读 · 实施收据

- 任务 `task_5cec2573b352` / 派发 `ctx_8d8f5099f07c` / 终端 `term_86dab90c57a57cc912006764a1f93eda`
- 工作树 `C:\workspace\videoworkline\Narralens-agents\main-integration`，分支 `agent-driven/main-a-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`
- 前置票：A 票 `task_697b1665e157`（续租与迟到隔离），收据 `A_LEASE_RENEWAL_RECEIPT.md`。本票只关闭 A 票 §4.1 遗留的原子性缺口。
- 本收据是**实施者自报**：不构成独立外审，不自签任何阶段 PASS；L2/L3/R6 未放行。

## 0. 写范围与磁盘 SHA256（交还前从磁盘重读）

| 文件 | 状态 | SHA256 |
|---|---|---|
| `src/host/proposal-comparison-receipt.ts` | 新增 | `a260a08e8a1a6a000d7e62a905248e04fe56683414a374a53dd815bd1cc26ee7` |
| `src/host/projects/revision-store.ts` | 修改（仅 job 段：import + 2 个新方法） | `12b0103fd190fcde350a6f4a863b732128e11358f7eeb82c398cfde5686ecb91` |
| `src/host/persistent-job-store.ts` | 修改（新增 2 个方法） | `9ed44894f06383e4a0a2daef9233da6e566dfff1b36cd9c08ccb7f53ad10f231` |
| `src/adapters/openmontage/proposal-comparison-adapter.ts` | 修改（读权威 + `receiptJson`） | `e77594e0d4d0add9e461830c7303c5ff04db13daacebcd4726c5f9319a08a002` |
| `src/host/server.ts` | 修改（`setAuthority` 接线 + 结算分支） | `b3dc80fd5716972bd95a21015aa608e00d9ee4ddd177416882b9964c0850a132` |
| `tests/host/proposal-comparison-settlement.test.ts` | 新增（11 例） | `70b9206791b52817325fcdb8e8df5a0bb27f3977b72ecb16cdf35b58d8a7a31d` |
| `tests/host/proposal-job-lease.test.ts` | 修改（A 票文件：2 处「已发布文件」断言改为「零文件 + 经路由可读」） | `ccf5fbbf7492ceed33a56308870067199ea375a298b8bcad1015a910f97b4635` |
| `docs/execution/nl-011-queue-recovery/A2_PROPOSAL_ATOMIC_SETTLEMENT_RECEIPT.md` | 新增（本文件） | 交还时由 MAIN 复算 |

**他窗口改动声明（不是本票产物，未触碰）**

- `src/host/server.ts` 内 `AgentHostApplication.workflowRoute?` 与 `AgentHttpRouter` 第四参数共两处 hunk 属于其他窗口；本票在该文件的 diff 只含 `setAuthority` 接线与 `#runJob` 结算分支。
- `src/host/projects/revision-store.ts` 内约第 588–655 行区段（另一窗口的 dirty hunk）未触碰；本票只加 import 与两个新方法。
- `tests/app/m5-job-cancel.test.tsx`（UI 取消）本票未触碰；该文件在本轮早先 `tsc` 中有一条错误，属他窗口，随后由其自行修复（见 §3）。

## 1. 实现事实

1. **结果与终态是同一次写**：比较结果经既有 `ProposalComparison` 校验后写入作业行**已有的** `provider_receipt_json`，收据带版本化 `kind = "local.proposal-comparison@1"`（与既有 `local.snapshot-delivery@1` / `local.native-draft@1` 同形）。该写入与终态 `state='succeeded'`、`comparison_id`、`cost_status`、`terminal_reason`、清空租约、以及 `succeeded` 事件**在同一个 `RevisionStore.atomic()`（`BEGIN IMMEDIATE`…`COMMIT`）里**完成。
2. **租约在事务内重检**：`state='running'`、`kind`、`lease_owner`、`attempt`、`lease_expires_at > now` 五项在**拿到写锁之后**用此刻时间核对（`now = new Date()` 取自事务体内）。因此在等锁期间被回收或过期的租约拿不到结算；SQLite 的 `UPDATE ... WHERE` 又带了同样的谓词，`changes !== 1` 记 `RACE_LOST`。
3. **持久路径不再写任何文件**：`#runJob` 的持久分支不再调用 `comparisons.save`；比较结果的落点是作业行本身，所以「已发布产物 / 已结算作业」这一对原本分属两个权威的缺口被构造性消除。
4. **单一读入口**：`ProposalComparisonAdapter` 新增 `setAuthority()` / `readRecorded()` 接缝，`read()` 先问作业行、再回退旧文件。Host 构造时把 `PersistentJobStore.readRecordedComparison` 注入，因此 **server 路由、materialize 的 `readComparison`、M5 `ComparisonReplayService`** 全部经由同一个 adapter 方法，无需改各自调用点，也未触碰 M5 UI。
5. **旧文件兼容、隔离文件不作回退**：读顺序是「succeeded 作业行的新格式收据 → 旧文件」。隔离产物存在 `quarantined_artifact_json`，权威查询只认 `state='succeeded'` 且收据 kind 匹配的行，故被拒的结果永不被读回。
6. **内存 `JobStore` 路径逐字保持**：无持久 store 时仍走 `comparisons.save` + 原 `transition`，行为不变（`tests/host/host-core.test.ts` 5 例仍绿）。
7. **大小界限**：`PROPOSAL_COMPARISON_RECEIPT_MAX_BYTES = 1 MiB`。adapter 侧（`receiptJson()`）超限抛既有 `INVALID_PROPOSAL_SET`（422），store 侧再挡一次（`RECEIPT_TOO_LARGE`），两侧都是**拒绝而非截断**。
8. **错误码未新增**：`ApiErrorCode`（`src/contracts/types.ts`）是封闭并集且合同归 MAIN，故未引入新码；超限用既有的 `INVALID_PROPOSAL_SET`，字节数放进 `details`。

## 2. 逐项证据（对照派工要求）

| 派工要求 | 实现位置 | 证据（本轮实跑，命令见 §3） |
|---|---|---|
| 禁止在 lease 检查之后、最终 Job CAS 之前写入可被 read 打开的文件 | `server.ts#runJob` 持久分支（不再 `comparisons.save`） | `writes the result and the terminal state in one write, and no file at all`：结算后比较暂存目录**零文件**，且 `GET /api/proposal-comparisons/{id}` 200 |
| 复用现有 Job 事务；写锁后按此刻时间验证 running/kind/owner/attempt/未过期 | `revision-store.ts#settleProposalComparison`（`atomic()` 内 `now = new Date()` + 五项谓词 + 同谓词 `UPDATE`） | `refuses a settlement whose lease was reclaimed while it waited for the write lock`（`STATE_NOT_RUNNING`）、`refuses a settlement whose lease expired while it waited for the write lock`（`LEASE_EXPIRED`） |
| 同一事务提交比较结果与已有终态+事件后才公开读取 | 同一 `atomic()` 内 `UPDATE job` + `appendJobEvent(..., withinTransaction=true)`；读权威只看 `state='succeeded'` 的行 | `writes the result and the terminal state in one write…`（行内同时有 `provider_receipt_json`、`state='succeeded'`、`comparison_id`，且事件流有 `succeeded`） |
| 结算竞争写锁中失去 lease 后结果不可读 | 同上 | 两个竞争例均断言 `readRecordedComparison(...) === undefined` 且事件里**没有** `succeeded` |
| 任一失败路径无成功事件 | 事务回滚即无事件 | 两个竞争例 + `writes no success event on the failure path`（`provider-529` → `failed`，无 `succeeded`，无 `comparison_id`）+ `refuses a receipt that is too large…`（`RECEIPT_TOO_LARGE`，行仍 `running`，无事件） |
| 有效 lease 持久化后重开可读同一结果 | `provider_receipt_json` 落在同一个 sqlite 文件 | `keeps a settled comparison readable after the Host is reopened`：关闭 Host、用同一 dbPath 开新 Host，同一 `comparison_id` 返回**逐字相同**的 JSON |
| 旧格式仍能读 | `proposalComparisonFromReceipt` 认 kind；无 kind 的旧值答 `undefined` → 回退文件 | `still reads a comparison that only exists as a legacy file`（只有文件、无作业行）＋ `falls back to the legacy file when the row carries an old-format receipt`（行里是 `{"comparison_id":…}` 旧格式时由文件回答） |
| 取消后迟到仍隔离 | 既有 `recordCallback` 隔离路径（未改语义） | `keeps a cancelled job's late result quarantined and unreadable`：终态 `cancelled`、`comparison_id` 为空、隔离字段含迟到 `comparison_id`、该 id 经路由 **404**、无 `succeeded` 事件、零文件 |
| 所有 server/工作台/重放消费者经同一读入口 | `server.ts` 注入 `setAuthority`；`server.ts:510,514`（materialize）、`m5/comparison-replay-service.ts:97` 均调 `comparisons.read` | 静态用例 `keeps the durable read entry the only way a comparison file is opened`：全 `src/**` 中除 adapter 外**无任何模块**直接读比较文件（`readers === []`） |
| 保持旧 FileComparison 读回和内存 JobStore 路径 | adapter `#readLegacyFile`（原语义不变）；`#runJob` else 分支（内存 store）逐字保留 | `tests/host/host-core.test.ts` 5 例绿（内存 store）；`still reads a comparison that only exists as a legacy file` 绿 |
| 其他 kind 与已有 callback 继续用原生命周期 | 只新增 proposal 专用方法，未改 `recordCallback`/`transition`/`reapExpiredLeases` | `tests/wave2/w2-job-kind-fresh.test.ts`、`w2-job-kind-migration.test.ts`、`tests/wave2/m3/*` 全绿（见 §3） |
| 报告旧文件兼容范围、不把隔离文件用于回退 | 见 §5 | 静态用例 + 404 用例 + `readRecordedProposalComparison` 只查 `state='succeeded'` |
| 单个有界测试集合；不调外部 provider / 浏览器 / 渲染 | 新文件 11 例 + A 票 12 例 + 8 个受影响回归文件 | runner 全部是仓库自带 `tests/fixtures/fake-runner.mjs`；未起浏览器、未渲染、未调真实 provider |
| 不触碰 UI 取消、封面或附件工作 | 写范围只有上表 7 个文件 | `git status --short` 见 §0；`tests/app/m5-job-cancel.test.tsx` 与 `src/host/media/cover-candidate-media.ts` 均未触碰 |

## 3. 实际命令与输出（最终字节）

```
npx tsc --noEmit
→ exit 0（最终字节；本票 7 个文件 0 错误）

npx vitest run --config vitest.config.ts tests/host/proposal-comparison-settlement.test.ts
→ Test Files 1 passed (1) / Tests 11 passed (11)（16.78 s；最终字节复跑 9.08 s / 11 passed）

npx vitest run --config vitest.config.ts tests/host/proposal-job-lease.test.ts
→ Test Files 1 passed (1) / Tests 12 passed (12)（23.34 s；A 票回归，改了 2 处文件断言）

npx vitest run --config vitest.config.ts tests/host/proposal-comparison-settlement.test.ts \
  tests/host/proposal-job-lease.test.ts
→ Test Files 2 passed (2) / Tests 23 passed (23)（最终字节复跑，exit 0）

npx vitest run --config vitest.config.ts tests/adapters/proposal-comparison-adapter.test.ts \
  tests/host/host-http.test.ts tests/host/host-core.test.ts tests/m5/comparison-replay.test.ts \
  tests/wave2/m3/materialize-service.test.ts tests/wave2/m3/binding-service.test.ts \
  tests/wave2/m3/materialize-routes.test.ts tests/wave2/w2-job-kind-fresh.test.ts \
  tests/wave2/w2-job-kind-migration.test.ts
→ Test Files 8 passed (8) / Tests 117 passed (117)（229.09 s；受影响面回归）
```

**非空性（变异）证据**

| 变异 | 期望 | 实际 |
|---|---|---|
| MUTATION-1：把事务内 `lease_expires_at <= now` 判据改成 `<= 0` | 只挂「等锁期间租约过期」例 | `Tests 1 failed \| 10 passed (11)`，正是该例（已还原） |
| MUTATION-2：让 adapter 的 `read()` 不问权威（`recorded = undefined`） | 挂「重开可读」「优先读记录结果」「旧文件回退」等依赖权威的例 | `Tests 5 failed \| 6 passed (11)`（已还原） |
| MUTATION-3：去掉 store 侧大小界限 | 只挂「超限拒绝」例 | `Tests 1 failed \| 10 passed (11)`（已还原） |
| MUTATION-4：在结算前再写一次比较文件（旧行为） | 只挂「一次写、零文件」例 | `Tests 1 failed \| 10 passed (11)`（已还原） |

四个变异全部还原，还原后从磁盘重算 SHA256 与变异前**逐字节相同**（`server.ts b3dc80fd…`、`revision-store.ts 12b0103f…`、adapter `e77594e0…`），且 `grep -n "MUTATION"` 在本票 6 个文件上为空。

## 4. 未覆盖 / OPEN（如实）

1. **真实 provider / 真实长跑未跑**：全部证据为仓库自带 `fake-runner.mjs` + 真实 SQLite + 真实 Host 路由。真实 provider、真实 >30 s 联验、L2/L3/R6 均 NOT_RUN，需 MAIN 预约资源。
2. **全量测试未跑**：只跑本票 11 例、A 票 12 例与 8 个受影响回归文件（117 例）。其余套件 NOT_RUN。
3. **重启后 in-flight `proposal_comparison` 仍不可恢复**（既有）：作业 payload 只有摘要、真实请求留在微任务闭包（见 `PRODUCER_RECOVERY_MAP.md` 第 7 行）。本票未触碰，也不宣称可恢复。
4. **超限错误码借用了既有 `INVALID_PROPOSAL_SET`**：`ApiErrorCode` 是封闭并集且合同归 MAIN，故未新增专用码。若 MAIN 认为「收据过大」需要独立码，需由 MAIN 改合同。
5. **`provider_receipt_json` 的容量只由应用层界限（1 MiB）保证**，未做更大规模的写入压测；SQLite 侧未加列约束。
6. **并发只覆盖了「结算时失去租约」**：未构造两个 Host 同时结算同一作业。真实路径靠 `lease_owner`/`attempt` 的 CAS 与单租约保证，但该场景未被显式用例覆盖。
7. **隔离产物体积仍无上限**（既有行为）：迟到 `comparison` 整体写入 `quarantined_artifact_json`，本票未加界限也未加裁剪。
8. **M5 `ComparisonReplayService` 仍会用同一个 adapter 的 `save()` 写文件**到同一暂存目录——那是 M5 自己的录制，不是提案作业的结果；由于读取顺序是「作业行优先」，M5 录制不会盖过已结算的结果。本票未改 M5 行为，也未触碰 M5 UI。
9. **旧内存 `JobStore` 路径**刻意保持原行为（无租约可失、无事务可复用），未加护栏、未加用例（该路径的既有 5 例仍绿）。
10. **容量 / 排队 / 优先级 / 跨 kind 公平**不在本票范围（`QUEUE_ADMISSION_CONTRACT.md` §14–16）。

## 5. 集成接口（其他票与 MAIN 可依赖的事实）

**新增文件** `src/host/proposal-comparison-receipt.ts`
- `PROPOSAL_COMPARISON_RECEIPT_KIND = "local.proposal-comparison@1"`、`PROPOSAL_COMPARISON_RECEIPT_MAX_BYTES = 1_048_576`
- `proposalComparisonReceipt(comparison)` / `proposalComparisonReceiptJson(comparison)`（超限抛 422 `INVALID_PROPOSAL_SET`）/ `proposalComparisonFromReceipt(value)`（非本 kind → `undefined`）

**`ProposalComparisonAdapter`**
- `setAuthority(authority: ProposalComparisonAuthority | undefined)`；`ProposalComparisonAuthority = { readRecorded(comparisonId): Promise<unknown | undefined> }`
- `receiptJson(comparison): string`（与 `save` 同一套校验 + 大小界限）
- `read(comparisonId)`：先权威、后旧文件；id 仍按 `^comparison_[A-Za-z0-9_-]+$` 校验，非法 id 仍 400 `INVALID_REQUEST`

**`PersistentJobStore`**
- `settleProposalComparison(jobId, lease, { comparisonId, receiptJson, message, terminalReason?, costStatus? }): { applied, reason }`，`reason ∈ { SETTLED, JOB_MISSING, KIND_MISMATCH, STATE_NOT_RUNNING, OWNER_MISMATCH, ATTEMPT_MISMATCH, LEASE_EXPIRED, RACE_LOST, RECEIPT_TOO_LARGE }`
- `readRecordedComparison(comparisonId): unknown | undefined`

**`RevisionStore`**
- `settleProposalComparison(input)`（事务内重检租约）、`readRecordedProposalComparison(comparisonId)`

**旧文件兼容范围（明确边界）**
- 读：`comparison_id` 若没有「`state='succeeded'` 的作业行里的新格式收据」，回退读 `<comparisonsStagingRoot>/<comparison_id>.json`（既有 `FileComparison` 读回语义不变）
- 写：**持久 proposal 路径不再写比较文件**；内存 `JobStore` 路径仍写（行为不变）
- 不作回退：隔离产物（`quarantined_artifact_json`）、旧格式收据（缺 `kind`）之外的任何半成品

**未改**：`src/contracts/**`、`src/contracts/types.ts`（含 `ApiErrorCode`）、路由与事件类型、`job-defaults.ts` 的状态机、`recordCallback`/`transition`/`reapExpiredLeases` 的既有语义、`src/app/**`（UI）、B 票文件、旁白。

## 6. 声明

- 未调用任何真实外部 provider；未跑全量；未做真实渲染或重渲；未起停共享服务；未触碰其他窗口进程与旧媒体/证据目录。
- 本次会话**未遇到 429**；既有 `QUOTA_STOP_task_697b1665e157.json` 原件保留未动。
- 未 push、未 reset、未 stash、未改 main；未自签独立外审；未宣称任何阶段 PASS。
- 本票实现与用例均由实施者本人完成，**尚未经未参与者独立复核**；按 lane 约定，交还后需 Codex/MAIN 独立复核。
