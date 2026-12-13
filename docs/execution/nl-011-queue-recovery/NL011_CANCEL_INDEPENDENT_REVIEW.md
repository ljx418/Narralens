# NL‑011 B · 作业取消与运行期恢复独立工程复核

**裁定：需要修正后复审。** created_task 的真实 Gateway 取消回执和既有周期恢复有证据。当前 M5 入口也会选中预览作业，而预览分支存在工程绑定缺口和无主取消不结算的问题。正式渲染的未启动取消分类与工作台最终结算回读仍需修正。

在 `Narralens-agents/main-integration` 审查工作区，HEAD 为 `fe665c32c491d2acc526fa4f05d334e58e436841`。清单 SHA-256 为 `12b3794014c479bda9d2963a37b67e4280ec760b4ec848bd56a5fb67b8de1d60`，前后均 9/9。共享 `CreationApplication` 只核查取消、回执、worker 装配与生命周期；`server.ts`、Job/Revision store、context 和 producer 源码仅作为只读依赖，均不在这九项内。本轮唯一写入是此报告。 [冻结清单](CANCEL_REVIEW_SOURCE.sha256) · [运行期恢复实施](RUNTIME_RECOVERY_CANCEL_REPORT.md) · [Gateway 接线实施](GATEWAY_CANCEL_WIRING_REPORT.md)

## 阻塞 · 预览取消没有绑定到会话所在工程

Gateway 校验封包 `project_id` 等于该 UI 会话固定工程。Host 检查该主体拥有封包工程。进入预览分支后，`CreatedPreviewWorker.receipt` 核对主体是否拥有**预览自己的工程**，`execution()` 随后只返回绑定；`job.cancel` 比较 execution 后直接写 Job。两个工程都属于同一个本机主体时，没有一步校验目标预览 Job 所属工程等于封包工程。写入后，浏览器才可因回执工程不符拒绝展示，无法撤回已发生的变更。created_task 分支已有 `task.request.project_id` 检查，`job.read` 的共享读取器也会先比较持久 Job 的 `project_id`。见 `creation-application.ts:285–294,377–395`、`created-preview-worker.ts:131–143`、`controlled-studio-access.ts:340–354`、`JobCancelControl.tsx:145–158`。

预览路径在 HEAD 原已存在。NL‑011 B 的实际新按钮使用全部 `context.active_jobs` 中同工程、同 Run、有 execution 的排队/活动回执，生产共享解析器包含预览，因此这条路径进入了本票验收范围。建议 MAIN 在写入前复用持久 Job 和 producer 回执的工程约束，保留现有的精确 execution 校验。补同主体双工程的 Gateway 拒绝和状态、事件零变动断言，并有同工程正确预览绑定的阳性对照。普通来自其他项目的 created_task 拒绝用例无法覆盖这条分支。

## MAJOR

### 1. 排队取消的生产者结算不一致

- **预览排队取消会一直停在 `cancel_requested`。** 排队且未领取的 preview 没有 lease，`requestCancel` 保留空 lease 并改 state。preview worker 只领取 `queued`，专用恢复仅选择有到期时间的 row，通用回收又排除了 preview。停止、重开也走同一 SELECT，无法使这条记录获得终态。正在运行的预览另有自身 abort/cleanup 路径，无主取消时不会进入该路径。见 `persistent-job-store.ts:194–201`、`created-preview-worker.ts:57–69,145–164,220–249`、`creation-application.ts:666–668`。应在原专用权威内对确知未启动的预览作业做受约束的无主终态结算，或在该生产者具备语义前从当前取消范围明确排除。
- **从未开始的正式 render 会被标为「渲染中断」。** 同一按钮允许对 `queued`、`attempt=0`、无 lease 的 `render_snapshot` 提交取消。专用回收将其纳入无主取消扫描，却随即按 kind 走 `attention` 和 `RENDER_INTERRUPTED_RECONCILIATION_REQUIRED`，没有 renderer 曾启动的证据。这可使 Run 获得错误的失败/人工对账路径。这里复用了既有分支，新按钮把已知未启动的 render 带到这条路径。已有「已运行渲染与未开始任务」夹具只证明一个未取消的 queued 作业不受影响，没有取消排队 render。见 `created-task-store.ts:291–316`、`created-draft-processor.ts:101–103,173`、`created-task-runtime-recovery.test.ts:100–117`。应区分首次未领取的确定事实与已经运行、曾有未知副作用或 cleanup 未证实的 render，保留后者的对账语义。复验应覆盖三种状态及对应 checkpoint/event。

### 2. 取消请求后无法可靠看到原 Job 的真实终态

`cancel_requested` 的即时文案如实反映「取消已记录，尚未结算」。但控件将该一次回执长期缓存，`answer ?? candidate` 把它作为当前事实；`selectCancellableJob` 主动跳过 `cancel_requested`，终态又通常从 `active_jobs` 移出，实际工作台没有对所问 Job 调用 `job.read`。页面可长期显示「尚未结算」，切到下一个 Job 时也可直接丢掉上一条结果。现有 `JobReceipt` 没有 `terminal_reason`，`attention` 只是通用说明，这个控件不能承诺显示原 Job 的具体终态原因。见 `JobCancelControl.tsx:45–57,186–203,223–259`、`project-context-service.ts:53–65`、`created-task-store.ts:353–363`、`agent-driven-types.ts:16`。

建议保留「Host 对取消请求的原始答复」作为历史，利用既有 `job.read` 回读固定范围内的原 Job 并标明当前事实；需要具体原因时复用已授权的原恢复事实来源。终态回读应区分 `cancelled`、`attention`、实际已完成及 `completed_after_cancel`。网络失败也只表示结果未知；刷新后如原 Job 已离开 active 列表，仍应能按原 Job 核实。M5 实际接线落在 `PersonalRunControl`；`SystemControlPanel` 支持可选参数，当前 M5 未把 Job/port 传给它。

### 3. 切换 Job、Run 或作业尝试时可能永久禁用取消

请求把共享 `busy` 设为 true，轮询发生 scope 变化时只清答案、消息和请求键。旧请求的 `finally` 清 `pending.current`，但只有旧 scope 仍匹配才清 `busy`。因此队列中的 Job 在请求期间升为下一作业尝试，或同一挂载点切到其他 Run/Job 后，旧请求完结也可能让下一可取消作业永远显示「正在记录取消…」直至重挂载。scope 当前还只用 Job 的 runtime attempt，响应核验只对照项目和 Job ID。这一项应采用 scope 或请求令牌绑定 in-flight 状态，迟到响应继续丢弃，且不能锁住新对象。见 `JobCancelControl.tsx:176–240,261–265`。现有轮询测试覆盖列表暂时消失且仍是同一询问对象，未覆盖请求未结束时轮换 scope。

## 已核实及后续边界

- **真实 Gateway 可达。** 独立运行 `VITEST_MAX_WORKERS=1 ./node_modules/.bin/vitest run --maxWorkers=1 --no-file-parallelism tests/agent-driven/integration/gateway-job-cancel.test.ts`，1/1 通过，退出 0，约 32 秒。使用真实 HTTP Gateway、会话交换、UI cookie/CSRF、公共客户端、dispatcher 与原 Job DB，持久行和读回均为 `cancel_requested`；重复不多记 event，精确 execution 错配被拒，created_task 跨项目和错误会话被拒。原预留的 gate 端口及租约持有人是 fixture，真正结算、preview 分支、native_bridge 分支、过期实际生产授权、浏览器都不在此动态复验范围。M5 接线由另一产品用例覆盖，其结果引用实施报告。 [Gateway 实施证据](GATEWAY_CANCEL_WIRING_REPORT.md)
- **运行期 cadence 与关闭。** `CreatedTaskWorker.start` 的现有 poll 在容量判断前同步调 `processor.recover()`。生产 `createdMediaProcessor` 只选 `draft.recover()` 驱动同一 `CreatedTaskStore`，由 Job kind 决定恢复结果；启动 recovery 和运行期没有新增计时器。关闭先挡新增恢复并停 timer、abort/等待 active，然后关闭 processor；Host 在结束专用组件后才释放 DB。既有关闭重复调用和慢清理未做并发动态验收。这个结论限于 `created_task_input` 的 `assemble_draft/render_snapshot` 组合。独立 preview worker、project bootstrap、materialize、proposal/通用恢复及全局容量各有自己的路径，不能从 B 得出整个 Host 已覆盖。见 `created-task-application.ts:159–194`、`created-task-worker.ts:34–60,67–108`、`created-media-processor.ts:6–16`、`creation-application.ts:665–682`、`server.ts:743,765–805`。 [生产者范围](PRODUCER_RECOVERY_MAP.md)
- **并发/客户端合同随访。** 当前 `PersistentJobStore.requestCancel` 先读出 terminal/重复状态，再由另一写事务的 `setJobState` 按 job_id 无条件更新。在同一 Host JavaScript 调用栈里同步执行，所跑 fixture 不产生交错。若有第二个可写连接，终态可在检查与写入之间变更，应由共享结算票处理事务内比对/写入及双连接回归。浏览器的窄校验能消费真实回执，未验证完整 `JobReceipt` 和精确响应 execution，仍由共享合同随访。见 `persistent-job-store.ts:194–201,321–338`、`revision-store.ts:1452–1459`、`JobCancelControl.tsx:99–158`。

共享依赖的观察范围限于上述区段。复审期间前后抽核的 `server.ts`、`persistent-job-store.ts`、`revision-store.ts`、`creation-application.ts`、`project-context-service.ts`、`created-task-store.ts`、`created-task-worker.ts`、`created-preview-worker.ts` 字节未变，它们仍属于其他票或共享基线。未运行实际渲染、provider、浏览器、GPU 或全仓，不据此签通用队列、交付附件或人验。人工验收归 NL‑014。
