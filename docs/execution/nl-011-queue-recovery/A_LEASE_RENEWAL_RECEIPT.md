# NL-011-A · 通用提案作业续租与结算 · 实施收据

- 任务 `task_697b1665e157` / 派发 `ctx_bb23bd3a9bd9` / 终端 `term_9aff6b6d1bb8e3b5e4874914281a03a9` / 协调句柄 `term_d0609fcf-56a7-4c1a-8aa3-e353fb2b0544`
- 工作树 `C:\workspace\videoworkline\Narralens-agents\main-integration`，分支 `agent-driven/main-a-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`
- 本收据是**实施者自报**：不构成独立外审，不自签任何阶段 PASS；L2/L3/R6 未放行。

## 0. 写范围与磁盘 SHA256（交还前从磁盘重读）

| 文件 | 状态 | SHA256 |
|---|---|---|
| `src/host/proposal-job-lease.ts` | 新增 | `44054723a321b14f567a162ea9d83ef31345065905928aafec4a32088977542a` |
| `src/host/server.ts` | 修改（仅 `#createProposal`/`#runJob` 及必要接线） | `a0041415bb50f7ebee769b484f819446ee8b57db7bad91beef80888ba2c82cb0` |
| `tests/host/proposal-job-lease.test.ts` | 新增（12 例） | `c0e1ffb3540c443b3167b9e5b13a5f1b58fa26e1822e247f268694f83071588c` |
| `docs/execution/nl-011-queue-recovery/A_LEASE_RENEWAL_RECEIPT.md` | 新增（本文件） | 交还时由 MAIN 复算 |

**他窗口改动声明（不是本票产物，未触碰）**

- `src/host/server.ts` 内 `WorkflowRouteDispatch` 导入与 `AgentHostApplication.workflowRoute?` / `AgentHttpRouter` 第四参数共三处 hunk 属于其他窗口；本票 diff 为 79 插入 / 28 删除，其中不含上述三处。
- `src/host/media/cover-candidate-media.ts` 是另一窗口在本次会话期间新建的**未跟踪**文件（mtime `2026-12-08 16:56:19`），`npx tsc --noEmit` 的 18 条错误**全部**落在该文件；本票三个文件零错误（见 §3）。

## 1. 实现事实

1. **续租**：`ProposalJobLease`（新 helper）用 `PersistentJobStore.renewLease` 的既有 CAS 续租，条件与 store 一致（`state='running' AND lease_owner=? AND attempt=? AND lease_expires_at>?`），因此已取消、被取代的 attempt、外来 owner 一律续不上。默认心跳 `leaseMs/3`，与 `created-task-worker` 同一节奏；计时器 `unref`。
2. **失去租约时终止本票可中断工作**：续租失败只做两件事——停心跳、abort 本 Host 的 `AbortController`。**不结算、不写产物**；作业状态仍只由既有 reaper 与 `recordCallback` 决定。
3. **发布护栏**：只有「本 attempt 在仍 running 的作业上持有未过期租约」才调用 `comparisons.save`。旧内存 `JobStore` 路径（无租约）行为逐字保持原样。
4. **串行结算**：心跳在结算前停止；结算仍只有一次 `recordCallback` 调用。迟到产物把 `artifact: comparison` 交给**原有隔离路径**（`recordCallback` → `quarantine`），不晋升。
5. **取消 / 旧 attempt / 非本 worker 不得写成功**：`holds()` 为假且作业仍 running 时**直接返回、不结算**（把决定权留给 reaper）；已取消走 `cancelled` 结算 + 隔离；作业已被回收则走隔离分支。
6. **清理**：成功、异常、`finally` 与 `#close()` 四条路径都 `stop()` 心跳并从 `#proposalLeases` 移除；`holds()`/tick 吞掉关库异常（读不到即视为未持租约）。

## 2. 逐项证据（对照派工要求）

| 派工要求 | 实现位置 | 证据（本轮实跑） |
|---|---|---|
| 运行中续租，跨越旧 30 s 租约 | `proposal-job-lease.ts`、`server.ts#createProposal` | `keeps a run that outlives several leases alive and settles it once`（lease 400 ms / 运行 1000 ms / reaper 50 ms；观察到 `lease_expires_at` 递增、attempt 1、`succeeded`、产物 1 份、runner 完成 1 次）＋ 反空对照 `proves the fixture reaps an unrenewed lease, so the case above is not vacuous`（未续租的控制作业 → `attention`） |
| 续租失去时终止可中断的本票工作 | `#tick` → `#lose` → `controller.abort` | `stops and aborts this Host's work when the lease can no longer be renewed`（reclaim 后 `lost`、abort、`onLost` 恰好 1 次、`active=false`、`holds()=false`；同 owner 过期后与外来 owner 的 `renewLease` 均为 false） |
| 运行中被回收 → 不得写成功 | `#runJob` 发布护栏 + running 分支 `return` | `never promotes a comparison whose lease was reclaimed while the runner worked`（终态 `attention`、`comparison_id` 为空、隔离字段含迟到产物、零发布、无 `succeeded` 事件） |
| 租约过期而 reaper 尚未动作 → 不得结算 | `else if (current.state === "running") return;` | `settles nothing when its lease expired and no reaper has acted yet`（reaper 间隔 600 s；行仍 `running` 且 owner/attempt 匹配 ⇒ 证明是本票护栏而非 store 阻止了结算） |
| 晚到产物不晋升、走原隔离路径 | `recordCallback`（既有）＋ `artifact: comparison` | `quarantines a result that arrives after cancellation instead of adopting it`（终态 `cancelled`、`comparison_id` 空、隔离字段含 `comparison_id`、零发布、无 `succeeded` 事件） |
| 取消后不得写成功 | `cancelled` 分支 | `publishes nothing for a job cancelled while its runner was still working`（取消端点 200 + `cancel_requested`；runner 遵守 abort → `cancelled`；`completed=0`、零发布、无 `succeeded`） |
| 关闭清理 | `#close()` 停全部心跳 + `finally` | `closes the Host during a run without a heartbeat surviving it or a late success`（关闭后重开库读回非 `succeeded`；`unhandledRejection` 采集为空） |
| 未改公开约束 | 路由/事件/错误码不变 | `leaves the public route unchanged: 202, monotonic events and one provider invocation`（202 + `{project_id,state:"queued"}`、SSE `after=1` 含 `id: 2` 与 `event: succeeded`、比较 200、恰好 1 份产物、runner 恰好 1 次；`provider-529` → `failed`/`PROVIDER_OVERLOADED`、1 次调用、零发布） |
| helper 自身边界 | 构造函数校验 | `refuses a lease shorter than the store's own minimum and a heartbeat that cannot renew in time`（`leaseMs=29` 抛错；`heartbeatMs>=leaseMs` 抛错） |
| 关库不崩溃 | `holds()`/`#tick` 吞异常 | `reports no lease at all once the store is closed, and never throws from stop`（关库后 `holds()=false`，心跳发现丢失并 abort，`stop()` 两次不抛） |

## 3. 实际命令与输出

```
npx tsc --noEmit
→ 本票三个文件 0 错误；18 条错误全部位于他窗口未跟踪文件 src/host/media/cover-candidate-media.ts（非本票范围，未修）

npx vitest run tests/host/proposal-job-lease.test.ts --maxWorkers=1
→ Test Files 1 passed (1) / Tests 12 passed (12)（38.21 s，最终字节）

npx vitest run tests/host/host-http.test.ts tests/host/host-core.test.ts \
  tests/m2.2/persistent-job-store.test.ts tests/app/NarralensApp.test.tsx --maxWorkers=1
→ Test Files 4 passed (4) / Tests 43 passed (43)（57.53 s，最终字节）
```

**非空性（变异）证据**

| 变异 | 期望 | 实际 |
|---|---|---|
| MUTATION-1：注释掉 `heartbeat.start()` | 只挂「跨越租约仍存活」 | 只该例失败（已还原） |
| MUTATION-2：把发布护栏强制为真 | 只挂「被回收不晋升」与「取消后迟到不晋升」 | `Tests 2 failed \| 9 passed (11)`，正是这两例（已还原） |
| MUTATION-3：让「过期且仍 running」分支照常结算 | 只挂新增的过期未回收例 | `Tests 1 failed \| 11 skipped (12)`，收到 `state: "succeeded"`（已还原） |

MUTATION-1/2/3 均已还原，最终字节上无 `MUTATION` 字样（`grep -n "MUTATION" src/host/server.ts` 为空）。M1/M2/M3 均早于最后一处改动（把迟到产物写入隔离字段 `artifact: comparison`）；该改动只增加隔离字段，未触碰任何护栏判据，其后整份套件与回归批均重跑为绿。

## 4. 未覆盖 / OPEN（如实）

1. **原子性缺口（需 MAIN 接缝，见 §6）**：`comparisons.save` 是作业 CAS 之外的文件写；`holds()` 判定与 `recordCallback` 之间存在窗口，reaper 可能恰好在此回收。store 的 CAS 仍保证不会被采纳，但「已发布产物」与「已结算作业」无法用现有接口做成同一原子动作。
2. **reaper 把过期 `cancel_requested` 转 `attention`（既有行为，MAIN 所有，本票未改）**：若 runner 不理会 abort 且取消后心跳停止，通用 reaper 会把该作业置 `attention` 而不是 `cancelled`。本票用两条用例把两种真实结局分开覆盖（遵守 abort → `cancelled`；租约够长不被回收 → 迟到结果走隔离并 `cancelled`），未改变该判定。
3. **重启后 in-flight `proposal_comparison` 仍不可恢复**：payload 只有摘要、真实请求留在微任务闭包（`PRODUCER_RECOVERY_MAP.md` 第 7 行）。本票未触碰，也不宣称可恢复。
4. **真实 >30 s 联验未跑**：全部证据为本地 fixture + 真实 store + 真实 Host 路由 + 仓库自带 `tests/fixtures/fake-runner.mjs`。真实 provider、真实长跑、L2/L3/R6 均 NOT_RUN；需要 MAIN 预约资源。
5. **未跑全量测试**：只跑本票套件与 4 个相关回归文件（43 例）。其余套件 NOT_RUN。
6. **隔离产物体积未设上限**：迟到 `comparison` 整体写入 `quarantined_artifact_json`，未做大小限制或裁剪。
7. **旧内存 `JobStore` 路径**刻意保持原行为（无租约可失），未加护栏、未测续租。
8. **容量 / 排队 / 优先级 / 跨 kind 公平**不在本票范围（`QUEUE_ADMISSION_CONTRACT.md` §14–16）。

## 5. 集成接口（其他票与 MAIN 可依赖的事实）

- **新增依赖项**：`HostDependencies.proposalLeaseMs?: number`（默认 30_000，须为 ≥30 的安全整数，否则构造抛错）。仅影响 proposal 作业的租约时长与心跳节奏；不改变 reaper、schema、事件、路由。
- **新增 helper**：`src/host/proposal-job-lease.ts`
  - `new ProposalJobLease({ jobs, jobId, lease, leaseMs, heartbeatMs?, controller, now?, onLost? })`
  - `start()` / `stop()`（均幂等，`stop` 不抛）/ `holds()` / `lost` / `renewals` / `active`
  - 语义承诺：**不结算、不写产物**；续租失败只停心跳并 abort 传入的 controller；`holds()` 在读不到时返回 `false`。
- **`#runJob` 私有签名**增加可选 `lease` / `leaseHeartbeat`；HTTP 路由、状态机、事件类型、错误码与 Job 记录字段均未变。
- **未改**：`src/host/persistent-job-store.ts`、`src/host/projects/revision-store.ts`、`src/host/job-defaults.ts`、`src/contracts/**`、server 的路由注册与 reaper 接线、B 票文件、旁白。

## 6. 给 MAIN 的最小接缝建议（不阻塞本票）

现状缺口：产物写（文件）与作业结算（CAS）分属两个权威。最小接缝二选一，由 MAIN 定：

1. **store 侧「结算并晋升」**：`RevisionStore.atomic` 内新增一个动作，先按 `state='running' AND lease_owner AND attempt AND lease_expires_at>now` 判定，再在同一事务写终态 + 事件；Host 侧把 `comparisons.save` 改为「先在事务内登记待晋升产物、事务提交后落盘」，落盘失败则写 `attention` 与明确原因。
2. **或**把 proposal 产物落盘纳入 `adoptionStagingRoot` 的既有暂存语义，使 `recordCallback` 成为唯一晋升点（与 created 作业的「专用结算权威」同形），Host 侧只写暂存、不写最终目录。

任一方案都不需要第二状态机或第二个 Job DB，符合 `QUEUE_ADMISSION_CONTRACT.md` §7。

## 7. 声明

- 未调用任何真实外部 provider；未跑全量；未做真实渲染或重渲；未起停共享服务；未触碰其他窗口进程与旧媒体/证据目录。
- 本次会话**未遇到 429**；既有 `QUOTA_STOP_task_697b1665e157.json` 原件保留未动。
- 未 push、未 reset、未 stash、未改 main；未自签独立外审；未宣称任何阶段 PASS。
