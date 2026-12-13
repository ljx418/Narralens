# NL-011 B5 取消租约计数独立复核

2026-12-08。**生产 Job 回执具备区分租约计数和执行绑定的事实。B5 控件部分通过，仍有两项会影响正常取消和对账的时序。** 冻结 B5、B3 探针与 42 条聚焦用例均通过。同一 Job 加领租约会中止本次请求的观察，手动对账确认取消后仍可能再次发送。另有两个无效或旧回执的防御性缺口。

## Host 事实与已通过的控件行为

- `job.read` 按 owner、project、Job 读取实际生产者的回执。created-task 的 `receipt` 保留预约中的完整 `task.accepted.execution`，顶层 `attempt` 来自当前 `job.attempt`，以 `tryAcquireLease` 增加。preview 从同一 prepared source mapping 取 `execution`，顶层同样读当前 `job.attempt`。`job.cancel` 在写入前核对 Job 工程与属主，created-task 逐项比对七个字段，preview 比对同一绑定的规范摘要。两路均返回本生产者的 Job 回执。`Workflow ExecutionBinding.attempt` 可以不变，顶层 lease attempt 仍能在重领后增加。见 `creation-application.ts:292–304,369–408`、`created-task-store.ts:149–160,359–373`、`created-preview-worker.ts:160–172`、`revision-store.ts:1407–1411`。
- B5 的持久 UI 记录键由 project、Job 和七字段绑定组成。同绑定时复用原请求的 `meta`。同一已存租约上的终态不被回读或旧投影降级，外层新租约会更新已存记录，外层消失后已采纳的终态仍保留。冻结探针中的别 Job、别绑定和单个旧租约回执均无权覆盖记录。M5 实际使用现有 `uiCall` 和 signal。Host 当前取消路径已处于 `cancel_requested` 或终态时直接返回，UI 重用相同 key，Host 这里靠 Job 当前状态防止重复状态推进。见 `JobCancelControl.tsx:258–290,628–709,871–891`、`M5Panel.tsx:615–617`、`persistent-job-store.ts:240–247`。
- `Context.active_jobs` 不返回 `succeeded`、`failed`、`cancelled`、`attention`。外层投影带 `completed_after_cancel` 的夹具保留了该终态的显示承诺。其余终态正常依赖主动 `job.read`，不能把这类夹具的外层回执当成生产取消后的通用证据。见 `project-context-service.ts:53–64`。

## 独立定点诊断

四项均用 Node、Happy DOM 与原控件执行。后两项为受控回执的防御性合同，未在真实 Host 注入异常。

1. **主要，同 Job 新租约仍切掉本次取消观察。** 初始 `queued`、租约 0，点击取消并挂起 RPC。同一 project/Job/完整绑定的投影更新到 `running`、租约 1，旧 signal 被中止，取消按钮重新可用。原调用随后返回同绑定的 `cancelled`、租约 1，控件丢弃有效答复。再次点击可发送第二个 RPC，虽沿用同一 key。原因是记录键已改，实际观察范围仍含 `candidate.attempt`，且切换时清空 `pending`、替换 token、abort transport。应把同绑定的租约变化视为原操作的更新，同时保留不同 Job、不同绑定和 A→B→A 的观察隔离。见 `JobCancelControl.tsx:543–595,864–919`。
2. **主要，手动回读已证取消，仍可再发写请求。** 初始投影 `running`、租约 1，第一次 `job.cancel` 运输拒绝并显示结果未核实。点击对账，由原 `createJobCancelPort` 读到同绑定 `cancel_requested`、租约 2，控件显示「取消已记录」，但外层尚未刷新时仍显示并能点击取消。第二次调用复用同一请求 key。原因是 `reconcile` 让 `accept` 保留 `status: "unknown"`，写入口只用 `answered` 状态或终态关闭。应从可信 read 的 `cancel_requested` 或终态结束可重发状态；普通 `running` 仍可表达操作结果未知。见 `JobCancelControl.tsx:649–660,839–862,920–936,947–981`。
3. **未验证答复的状态路径不一致。** `createJobCancelPort` 对格式错误、跨工程、跨 Job 答复抛错，进入「结果尚未核实」并留同 key。若响应结构合法但同 Job 携带另一执行绑定，则 `accept` 返回 false，调用方仍启动自动读并使用刚被拒绝的绑定作为读回基准。独立夹具返回错误绑定的 `cancel_requested`，自动读返回正确绑定的 `cancelled`，也被过滤，控件既无已确认答复也无未核实提示。手动读用原请求绑定，可以正常恢复。应由原操作边界处理被拒绝的答复，自动读从原 Project/Job/ExecutionBinding 出发。见 `JobCancelControl.tsx:168–215,478–488,638–647,902–928`。
4. **合成旧回执可在自动读的同一轮里覆盖已见的较新租约。** 从同绑定 `cancel_requested`、租约 1 开始，自动 read 依次返回 `running`、租约 2 与 `cancelled`、租约 1，控件最终显示租约 1 已取消。自动循环逐条覆盖局部 `latest`，退出才调用一次 `accept`，此时持久 UI 记录尚未看到租约 2，因而挡不住租约 1。正常串行 SQLite 读取不应自己倒退，本审未证实生产会产生这个输入，但它与 B5「旧租约不得覆盖已见租约」的契约不符。应在同一轮的 read 缓冲应用相同单调性，保留通过校验的最近事实。见 `JobCancelControl.tsx:450–488,628–664`。

## 独立证据与范围

- 集成树 `Narralens-agents/main-integration`，基线 HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。控件 `63734894f3c1eede0800bcbe8d63cf0777f57f382017ca53277487db847ac4df` 与测试 `f22f94269627d70ca47692776aecdcad91d2762488ef90861a37597f8c0706f5` 前后匹配，实施报告另列的八份证据 SHA-256 均匹配。变异脚本会修改生产字节，本次只校验和阅读其封存证据。实施报告的全仓 `tsc` 因同期附件测试里的四个 `readerOf` 未定义退出 2，本次未重跑类型检查。
- 冻结探针通过 `NODE_ENV=development node --import tsx` 在 W 根执行 `NL011_CANCEL_B5_LEASE_ATTEMPT_PROBE.mjs` 与 `NL011_CANCEL_B3_FROZEN_PROBE.mjs`，均退出 0。B5 `broken: []`，B3 四项均为 `false`。独立运行 `pnpm exec vitest run tests/app/JobCancelControl.test.tsx tests/app/m5-job-cancel.test.tsx --maxWorkers=1`，2 文件、42/42，40.17 秒，退出 0。
- 新诊断完整覆盖同绑定异 lease 的待返回写请求、错误后手动可信读、异绑定答复后自动/手动正确读取，以及双轮自动读倒序。仅使用临时内存夹具，未改生产，未启动 Host/Gateway/浏览器，未运行渲染或人工验收。此前的生产 Gateway 审核仍限于旧证据范围。人工验收仍在 NL-014。 [B2 生产回路复审](NL011_CANCEL_B2_INDEPENDENT_REVIEW.md) [B4 控件复审](NL011_CANCEL_B4_INDEPENDENT_REVIEW.md)
