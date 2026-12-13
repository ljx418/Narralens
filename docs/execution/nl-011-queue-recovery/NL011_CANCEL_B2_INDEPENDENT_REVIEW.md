# NL-011 B2 取消链独立复审

**2026-12-08 · 服务端三项关闭，前端第 4 项需要返工。** 原独审的跨项目 BLOCKER 已关闭。当前有两项 MAJOR，需关闭后再确认 B2 工程范围。此次复审的目标是取消链，人工验收仍在 NL-014。

## 四项结论

| 原独审要求 | 结论 | 依据 |
| --- | --- | --- |
| 同 owner 的另一项目预览不可取消 | 关闭 | Host 先验证调用者拥有入参项目，再读 Job 权威并比较 Job 的 `project_id`。项目一致才进入 producer 的执行绑定校验和取消写入。真 Gateway 用例让 A 会话提交合法的 A 项目字段及 B 预览 Job，同一 owner 持有 A/B，得到 `NOT_FOUND`，Job 状态、attempt、owner、事件计数均未改变。 |
| 原 producer 收敛无租约排队预览 | 关闭 | 既有 `drain()` 先检查无 owner 的 `cancel_requested` 预览。attempt 0 走既有 CAS，状态与取消事件同事务；有领取历史的孤儿保留 `attention`。没有新增 timer。真 Gateway 用例收到 `cancel_requested`，等待真正的 preview producer，再经既有 `job.read` 得到 `cancelled`。 |
| 区分从未领取正式导出与已领取后失去租约 | 关闭，生产调用链由源码验证 | Store 在事务内重新读 Job 和时钟。仅 `attempt===0` 且 owner 为空才调用无 owner 取消 CAS；CAS 同时约束 `cancel_requested`、原 attempt、原 expiry 及到期条件。已领取且效果未知仍进 `attention/RENDER_INTERRUPTED_RECONCILIATION_REQUIRED`。生产 scheduler 经 `createdMediaProcessor → draft.recover() → CreatedTaskStore.reapExpired()`，同事务使用保留的执行绑定更新 step/checkpoint，再追加 Job 事件。现有夹具实际跑 Store 分支，结算回调和真实 Run 的缺口见下。 |
| 取消控件隔离并发，稳定有界读回 | 未关闭 | 真实端口使用已注册的 `job.read`，验证 receipt 的 project/job。快速终态、A→B 单向切换、读取次数上限已有组件证据；A→B→A 和迟滞网络仍有下面两项缺口。 |

主要源码定位以集成工作树为准。Host 路由 `src/host/agent-driven/creation-application.ts:377–400`，Gateway 项目会话拦截 `src/host/m5/controlled-studio-access.ts:340–355`，预览 `src/host/agent-driven/created-preview-worker.ts:121–142,174–198`，正式 Job `src/host/agent-driven/created-task-store.ts:291–315`，CAS `src/host/projects/revision-store.ts:1627–1634`。生产恢复和 checkpoint 接线见 `created-media-processor.ts:6–12`、`created-draft-processor.ts:101–103,173`、`src/host/creative/fixed-workflow-service.ts:799–859`。

## 待关闭的发现

1. **MAJOR · 返回同一 scope 时，旧回执和旧清理能影响新请求。** 控件用 project/run/job/attempt 拼成的字符串兼作异步身份，`pending` 也用同一值。第一次 A 尚未结束时切到 B，再切回相同的 A 并发出第二次 A，首个 A 的迟到回执和 `finally` 又会匹配当前字符串。它可写入旧答复、清掉新请求的幂等标识和 busy。即使首个 A 的结果仍是 Host 的有效历史回执，同 scope 的第二次请求依然必须由自己的生命周期管理。用 scope 世代和独立请求身份约束异步写入及收尾，并在切换或卸载时停止旧读。加 A→B→A 双延迟用例，检查第二个 A 的 busy 直到自己结束。源码 `src/app/observation/JobCancelControl.tsx:248–282,287–333`，现有单向夹具 `tests/app/JobCancelControl.test.tsx:177–191`。
2. **MAJOR · 回读只限制次数，遇到慢清理和停住的读取时无法稳定显示终态。** `await port.read()` 没有时限，端口也未把 signal 传给支持它的生产 transport。任一次读取停住便不进入 `finally`，已确认的 `cancel_requested` 也因 `setAnswer` 等待整轮而不显示。若四轮均迅速返回 `cancel_requested`，四次之间默认只留约 750ms 等待；用尽后控件保留旧回执且移除取消按钮，没有只读刷新，后续 `active_jobs` 投影不替它核对已退出活跃列表的 Job。收到取消回执即展示，为回读加实际时限和生命周期取消，并在超界后允许只读刷新。同一取消无需再次提交。加挂起读和超过自动窗口后收敛两项覆盖。源码 `src/app/observation/JobCancelControl.tsx:171–180,218–242,314–359`、`src/app/m5/M5Panel.tsx:615–617,1734`、`src/app/m5/GatewayApiClient.ts:118–128`。

原 B 独审记录的共享取消存储并发问题仍归共享 Job 结算修复。本次源码的 `PersistentJobStore.requestCancel` 仍先读当前态再调用转移。此次四项范围内没有开启第二写者压力测试或核销该项。源码 `src/host/persistent-job-store.ts:238–245`。[原 B 独审](NL011_CANCEL_INDEPENDENT_REVIEW.md)

## 证据范围

- 集成工作树 HEAD 为 `fe665c32c491d2acc526fa4f05d334e58e436841`。审前及复跑后核对实施报告第 4 节七个文件 SHA-256，均相符。CreationApplication、preview worker 和 task store 为共享文件，报告只覆盖 B2 取消段和直接依赖。审阅者未参与实现，本轮仅写入本报告。
- 独立执行 `pnpm exec vitest run tests/agent-driven/integration/gateway-cancel-b2.test.ts tests/app/JobCancelControl.test.tsx --maxWorkers=1`，**2 文件、24 用例通过，55.32 秒**。实施者另有 **4 文件、28 用例通过** 的日志。两个 MAJOR 来自生产控制流，现有通过的用例未覆盖这些时序。
- B2 Gateway fixture 使用真实 HTTP Gateway、真实 session exchange、UI cookie/proof、闭合路由和 SQLite；客户端由 Node 手动携带 cookie，并以 fixture 提供 storage。A/B 项目经 Host 正常创建。预览输入由真实 store/表预置，由现有 preview producer 结算；其 fixture 没有可开跑的 Run。正式导出两例用真实 Job/Task store，但预留 guard、绑定及结算回调用 stub；未领取用例为保住 attempt 0，在进程内调同一 dispatcher，已领取用例通过 HTTP 提交取消并注入已有租约，再由真实 store 跑到 `attention`。独立复跑和实施者日志均在后一例出现 `TASK_QUEUE_READ_FAILED`，该夹具没有真实 Run，生产 worker 的真实 checkpoint 回调不能由这项测试证明。两次实际验证均未要求从这条 stub 路径推断生产 checkpoint 联动成功。
- 独立复审没有启动真实浏览器、GPU 或渲染器。用于区分领取历史的 fixture 不需要启动实际渲染。本报告不核销真实正式渲染取消时的进程退出或媒体清理。

证据位置为集成工作树 `docs/execution/nl-011-queue-recovery/NL011_CANCEL_B2_REPORT.md`、`NL011_CANCEL_B2_FOCUSED_TESTS.txt` 和 `tests/agent-driven/integration/gateway-cancel-b2.test.ts:197–358`。
