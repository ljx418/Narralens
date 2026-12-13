# NL-010 封面预留 §2 定点修独立复核

2026-12-09。复核 `ctx_0d638f9f9588` 实施候选、冻结失败矩阵及 legacy 设计 §13。**历史精确回放优先、停发与无接受 gate 零写、评审决定指针及候选版本核验均有独立证据。§2 暂缓签收，同 Run 已采纳草稿权威和 P5 回放边界仍未闭合。普通 live `change.prepare@cover` 可作为 legacy 专用动作的底层授权。** 六项 SHA-256 与回执 §13.6 一致。

## §2 验证结果

- **通过。** `reserveProjectCoverTask` 先进入 scope 和持久回执查询。命中直接回读同 Job、owner、原始请求和执行，无媒体预读。首次未命中才准备锁外证据，写锁下再查同 key。开关开且候选目录已删的夹具用 repository 调用计数证明零媒体预读。查回执自身通过 `#atomic` 取得一个短写锁，与预读阶段分开。专用新建停发或无接受 gate 都拒绝，零 Job、输入、回执、事件和 outbox。停发恢复后原 key 可用，普通无封面分支仍使用自己的命名空间。见 `created-task-cover-reservation.ts:68–96`、`created-task-store.ts:254–284、320–336`、`project-cover-reservation.ts:185–205`。
- **通过。** 同锁重新读 cover gate、包、候选集不可变版本、决定与确认。错决定 ID、错版本或摘要、与基线不相符的资产或字节会拒绝并回滚。已采纳基线移动夹具具体证明旧请求携带的 revision/source 被当前 active commit 拒绝。它没有验证接受时的准确草稿身份随包持久绑定。夹具用真实 SQLite、Product Repository、工作流服务及可信通道决策，候选授权和任务绑定使用夹具 SQL 门和链接，源事实由夹具写入。见 `project-cover-reservation.ts:207–247、267–355`。
- **阻断，同 Run 的已采纳草稿存在性尚未核实。** 现实现仅从 `authority.creation.revisions` 取得项目当前 commit，按请求核 revision/source 和可选 snapshot，再从 `ProjectCreationStore.sourceFact` 查资产与 license。这个表既可由 bootstrap 创建，也在正式采用时写作 geometry；没有 Run、批准或采用事务身份。独立复用同一临时夹具，确认真实 `created_adopted_source_fact` 记录为 0，封面任务仍成功并获得绑定。换过基线，只要请求使用当前 commit 且该 commit 有同资产、SHA 与 license，现封面检查没有事实能识别接受包是为另一基线或 Run 作出的。建议从同连接同时核 `CreatedSourceAdoptionStore` 的实际 adoption/source lineage、其 `execution.run_id` 和当前 transaction/revision/snapshot/source，并让不可变包或候选生产绑定能证明**正是评审所针对的那个草稿**。另外 `assertCoverScope` 检了 plan/run/request scope，却遗漏 `review.run_scope_digest`，实时评审写入本来带此字段。见 `project-cover-reservation.ts:275–306、318–355`、`project-creation-store.ts:228–236、283`、`revision-store.ts:860–871`、`created-source-adoption-store.ts:262–280`。
- **P5 仍有私有回放合同缺口。** `reserveCover` 会拒请求自带绑定，前置 `recallCover` 没有同一校验，原始摘要又会去掉 `cover_binding`。独立临时探针先用合法原始请求取得历史 Job，再用同 owner、同 key 和请求额外携带同一合法绑定，观测为 `replayed=true`、同 Job、零新增。冻结矩阵 P5 要求拒绝。最小修复是让校验进入前置入口或复用请求校验，先于查询回执。既有公共 `task.prepare` 另有拒绝；没有公共专用接线。见 `created-task-store.ts:40、254–283、311–316`。

## 异步预读和撤销边界

预读失去候选字节时不会创无绑定 Job，包指针变化会由最终写锁拒绝。Owner 访问钩子在预读后会再次调用。此私有入口只接受 principal ID 和按值 `may_issue`，既没有 live trusted UI session 回调，也没有取消信号；当前静态停发配置可在请求边界决定，无法中止已经采样为允许的调用。未来专用入口应在新建写锁内、媒体 await 后复核当前可信 session 和 live grant，明确热切换若支持应复采开关。仅靠 Gateway 完成调用后的 session 复核，可能已经提交。旧历史回执仍只需当前获准读取，不与新派发的 live grant 或当前目录可用性绑定。本轮未用真实工作台 session 运行撤销时序。真实通用 Gate 测试验证了最终授权撤销时整个事务回滚，但它没有接到专用 legacy 模式。见 `created-task-cover-reservation.ts:56–96`、`created-task-store.ts:320–336`、`controlled-studio-access.ts:340–355`。

## R1 普通动作可达

冻结负例调用 `kind:'review_impact_prepare'`，它只为已完成 `SOURCE_ONLY` prepared source 服务，要求同一执行身份且 attempt 仍是 `waiting_user`。该路径无法为本次新预留提供证明。普通 `{kind:'action',action:'change.prepare',stage_id:'cover'}` 单独走 Run 可调度态、持久 scope、活 grant、当前 attempt 和 predecessor 检查，legacy `cover` 已允许此动作并要求 `chapter_pack` 接受。独立临时 SQLite 复用真实工作流的 legacy Run、可信持久 grant、最后接受的 chapter_pack 和 cover package。夹具登记下一号 cover attempt 为 pending，`readGuardFacts` 读到 Run 为 running、grant active、前置 accepted；普通动作通过。同一绑定在旧 attempt 时、缺 grant、Run waiting_user、缺前置均拒，窄效果仍因没有 completed prepared source 拒。

生产可以复用该普通底层授权，预留时用同锁下一号 prospective attempt，完成写入后以及 worker 用实际绑定 Job 的 attempt、同样 live guard。Host 私有模式需另外证明当前接受封面，以及同一 Run 的不可变已采纳草稿。当前 `CreatedTaskGate` 在预留和 worker 仍把 assemble 固定映射到 `clip.prepare`，没有根据受保护模式切换动作。独立探针证明守卫可达，较完整的 Job、worker 和生产候选接线仍待另一票。见 `execution-guard.ts:75–123、348–372、464–524、540–583、690–753、814–867`、`created-task-gate.ts:33–59`。

## 实跑范围

独立运行 `project-cover-reservation.test.ts`（20/20）、`created-task-gate.test.ts`（7/7），退出 0。额外临时探针复用固有工作流夹具，以生产读取和守卫记录上述对照；下一号 attempt 为夹具登记。仅写临时 SQLite 和证据文档，无生产改动或真实库写入，未启动工作台、浏览器、渲染、语音或 GPU，未签 NL-010 整体或人工验收。
