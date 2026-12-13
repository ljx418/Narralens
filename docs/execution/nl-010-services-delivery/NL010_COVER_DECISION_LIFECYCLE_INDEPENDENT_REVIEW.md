# NL-010 B 封面审阅生命周期独立复核

2026-12-09。**上一轮两个迟到决定缺口定点关闭。封面工作台生命周期暂缓整体签收。** 正常自己的确认、版本切换、普通工作台与卸载均符合当前预期。独立发现取消 Run 仍留 pending gate 时审阅没有关闭，以及外部结算后普通迟到读仍会重开历史包。

实施工作树为 `Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。`M5Panel.tsx` 和直接用例 SHA-256 与回执 `f7129f69…e66e5d`、`4f61dbb0…33d874` 一致。独立执行封面 22、普通工作台 95、M5 取消 3，共 **120/120、退出 0**。另外运行四条独立探针，两条通过、两条失败。临时用例原样调用实际组件和 `AgentWorkbenchClient`，仅替换传输。结束后清理，生产与原测试未改。

## 本轮关闭

- 复跑上轮原反例。取消且 gate 已接受时，合法迟到决定被终态 guard 拦住。A→B→A 已由 `reviewEpoch` 与 `reviewBusyToken` 一并淘汰。旧版本 v1 不会覆盖已显示的同 ID v2。卸载后才释放合法决定回执，旧组件产生的补读数为零。
- 正常当前包确认保留。独立将 Context 的 gate `accepted` 与同一个 `decision_id` 先通过观察轮询交到组件，再交本地决定回执。旧审阅先暂时关闭，合法结果到达后正确展示 `decision-1`。普通审阅和下一个包的 busy 生命周期通过原聚焦。冻结负控由实施方在其隔离副本执行，独审复跑当前直接用例。

## 剩余 P1 · 已取消的 Run 仍可挂着之前的 pending 审阅

先让真实 M5 组件显示 `package-cover`，再仅把当前 Run 状态改为 `cancelled`，保留原 pending gate。生产 `fixed-workflow-service.ts:703–755、2010–2019` 取消确实会保留 checkpoint 的 gate 事实，只有取消 Run 时它仍可能由 `:1659–1666` 投影。独立验证出现 `cancelled` 后应没有审阅包，实收 `package-cover`，退出 1。`M5Panel.tsx:1075–1095` 目前仅在无 pending gate 的分支关审阅，终态使迟到回复失效，却没有撤下已显示的 pending 面板。真实 Host 拒绝取消 Run 的再决定；面板仍可提出已经无效的操作。应先于 pending gate 分支立即关闭并清理该域，使 UI 与仍记录在历史里的 gate 分开。

## 剩余 P1 · 外部接受后，普通迟到读把历史包重开

挂起首次 `review.read`，未发任何本地决定。观察收到同一仍活动 Run 的 `accepted` gate，持久决定 ID 为 `external-decision`，无 pending gate。核实界面为空，再释放正常的 accepted package 响应。预期界面保持为空，实收 `package-cover`，退出 1。`M5Panel.tsx:968–1023` 的读响应核对只有「scope.package 非空且不匹配才拒绝」。当前 scope 没有 pending package 时，被关闭的正常回读仍有资格落屏，绕过 `settledByOwnDecision` 的四身份和决定 ID 约束。这个结果无需模拟两个本地决定成功，独立对照中客户端的 `review.decide` 调用为零。

建议普通读落屏必须仍属于精确当前 pending gate 与活动生命周期。仅独立的自己确认回读可保留同一已接受包，并由当前 gate 的精确 `decision_id`、当前操作令牌和版本证明。观察关闭时统一失效旧查询、候选和选择。使用既有 epoch 和 busy 归属，无需扩大生产接口。

真实 Host 尚无守卫装配，封面包发布 helper 无生产调用点。浏览器、生产发布、真实接受、冻结及成片均未运行。本报告只判定 B 工作台行为，不代签阶段。
