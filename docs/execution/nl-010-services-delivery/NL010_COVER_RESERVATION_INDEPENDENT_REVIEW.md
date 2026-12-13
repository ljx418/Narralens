# NL-010 封面预留事务独立复核

2026-12-09。**§5 第 3 项的候选版本校验与第 2 项的原子写入在 Host 私有分支成立。第 2 项的完整合同暂缓签收，需补历史回执优先、专用新建停发和已采纳草稿权威。** 复核对象为 `Narralens-agents/main-integration` 的 `PROJECT_COVER_RESERVATION_TRANSACTION_REPORT.md` 候选，回执所列 5 个 SHA-256 全部匹配。

## 第 2 项仍需闭合

1. **先读历史回执的顺序尚未贯穿编排。** `reserveProjectCoverTask` 先 await 预读，再进入 `reserveCover`。停发时测试同时删除候选根，但停发本身跳过了预读，所以这个绿灯没有证明开关开启时重放不会查询候选。启用时，第一次 gate 查询位于捕获范围之外。如果它失败，流程无法到达合法历史回执。Store 内部的顺序正确，先核 access，再按独立 operation namespace 和原始请求摘要检查落盘回执，同查 owner、执行范围、持久任务及 Job 的派生摘要。接线应先走同一套校验命中回执，未命中才做媒体预读，最终写锁内保留第二次 recall 处理同时提交。见 `created-task-cover-reservation.ts:59–79`、`project-cover-reservation.ts:91–110`、`created-task-store.ts:255–283`。顺序缺口据源码确认，未注入历史读取错误。
2. **专用封面请求停发时会消费 key 和 execution attempt，却留下无封面 Job。** 停发用例实测成功返回且持久 `cover_binding` 缺席，回执仍记在封面 operation namespace。开放后，同一 key 只能回放这条无封面任务。无已接受的 cover gate 且预读同样未发现包，源码也会走到无绑定写入。显式封面新建在这两个状态应拒绝并保持零写入，恢复后可用原 key 合法发起。普通无封面预留继续使用既有路径。已经冻结的封面任务继续从原回执和稳定读根读回。见 `project-cover-reservation.ts:176–186`、`created-task-store.ts:268–283`、聚焦用例 11。
3. **当前已采纳草稿及评审的完整关系尚未进入同锁封面证明。** 新分支重读同 project/Run 当前接受 gate 的包指针、可信同 actor 决定与回执，匹配唯一获准 PNG 摘要。所谓第 8 步实际上只冻结封面、评审、决定、确认和候选身份，未读已采纳 revision/snapshot/source，也未把接受包与同一 Run 的已采纳草稿身份相等绑定。聚焦成功夹具只设置 `project_state` revision 0 和自制 SQL 门，`bindStep` 写的是夹具链接。普通生产 gate 已可同锁检查当前 commit 的 revision/source 和 Snapshot（请求提供时），仍需封面专用模式复核确切 adopted lineage 及其所属 Run。可复用 `CreatedSourceAdoptionStore` 的已有 source/adoption facts 与持久 impact。当前 gate reader 只保留 `review_package_id`，还应核 gate 自身 `decision_id`、当前 Run scope/plan/input、接受包、决定和可信确认的输入绑定；固定工作流已持久化这些值。此项为源码和绿色夹具边界所见，未另造旧数据用例。见 `project-cover-adoption.ts:149–220、294–347`、`created-task-gate.ts:21–49、62–72`、`committed-snapshot-authority.ts:603–623`。

## 成立的边界

- `CreatedTaskStore` 开 `BEGIN IMMEDIATE`，同步 hook 通过 `joinTaskTransaction` 验锁和同一连接身份。拒绝在事务内回滚，异步 hook 或越生命周期能力会失败。Job、任务输入、绑定 attempt 的钩子、事件、outbox 和幂等回执共用同一提交。独立运行普通任务 Store 46 条回归。夹具的封面成功路径证明真实 SQLite 和同事务的钩子表写入，真实生产的 attempt 门及专用路由尚未覆盖。
- 包正文和候选集合正文均用 `CreativeProjectAuthority.ref` 对同 project 的准确 ID、版本、存储摘要和重算正文摘要作校验，并检查 `kind=cover`。候选精确引用取自包正文。私有文件预读重新验证候选身份、尺寸与字节 SHA，事务内用候选事实重算规范摘要与不可变候选正文相等。独立跑通指针变化、缺版本、错版本、错摘要、错 kind、错文件字节的零写入断言。这个边界保证提交的是经预读的批准身份。文件系统不参加 SQLite 事务，提交后实际使用的文件仍须走现有装配的复制校验。候选版本夹具用 SQL 建行，生产候选发布者仍属 §5/6。
- 当前 `src/host` 中专用函数没有调用方，普通入口拒绝外来的内部绑定。现有 legacy 守卫仍不授权该装配动作。稳定读根和停发边界沿原票，工作台专用入口、候选生产者和生产评审发布留在既定接线票。

## 运行与范围

单 worker 复跑 `tests/agent-driven/media/project-cover-reservation.test.ts`（12/12）和 `tests/agent-driven/integration/created-task-store.test.ts`（46/46），合计 58/58、退出 0。只使用临时库和夹具候选。未改生产代码，未接专用路由，未写真实库，未运行渲染或工作台。实施回执载有旧 snapshot-authority 用例的失败与归因，本轮未复跑该失败，也未重扫其只读旧库与 19 个交付对象；它们保持各自原证据范围。未签 NL-010 阶段或人工验收。
