# NL-010 B 第三轮统一审阅权威独立复核

2026-12-09。**上一轮两个生命周期缺口已关闭，工作台提交入口仍有一项 P1。** 已观察到另一 Run 和新待审包时，若新包详情尚未返回，旧包仍能实际发出决定提交。历史回读防线通过其原场景，当前提交前置还需接入同一权威。

对象为 `Narralens-agents/main-integration`。`M5Panel.tsx` 和直接测试 SHA-256 同回执 `a1da3f21…dac99`、`6edfa345…dfffb`。独立执行封面 27、普通工作台 95、取消 3，共 **125/125，退出 0**。另外运行一条最小独立反例，失败退出 1。复用真实 M5 与 `AgentWorkbenchClient`，仅替换传输，结束清理临时测试。未改生产、原测试或既有验收工件。

## 已关闭

- 取消 Run 仍保留 pending gate，现有已显示包连同选择一起撤下，后续轮询没有再读该包。`reviewAuthorityOf` 在 pending 寻址生效前拒绝终态，facts effect 走 `closeReviewDomain`。
- 外部接受后的普通在途读不会开回历史。`closeReviewDomain` 同时增加读 generation 与取消之前读；读答复需经 `reviewAuthority`，accepted 还需本地提交 token、同 `decision_id` 和版本。当前行为证据包括异决定身份的外部结算和本地无提交的迟到读。
- 自己的精确 `decision_id` 先出现在当前 Run 事实，随后收到同一决定回执，界面能显示真实决定。既有同 ID 新版、A→B→A、切 Run 后的迟到提交答复、卸载零补读及普通章审通过。未复跑实施方变异副本。

## P1 · 后继详情在途时，旧包仍可送出写请求

1. 进入等待封面审阅的 Run A，显示 `package-cover` 并选中候选。此时没有决定在途。
2. 通过正常观察轮询把当前选择切换到另一个活动 Run B，后者的 pending gate 指向 `package-cover-2`。确认真实组件已发起读取 B 的请求，控制该请求暂不完成。
3. 此时旧包和可点击的「接受」仍留在面板。点击后捕获到 **一条明确送往 A 的 `review.decide`**。预期零条，反例退出 1。独立测试观察的是送达客户端传输层的写请求，没有运行真实 Host 或宣称已写库。

`M5Panel.tsx:1230–1267` 已算得新的 pending 权威，启动读 B 前未撤下或禁用 A。`CreativeReviewPanel.tsx:258、408` 只依据旧 document 的 pending 状态与局部 `busy/stale` 来允许按钮。`M5Panel.tsx:1843–1919` 的请求发出前未调用已有权威判断，第一次 `stillOurs()` 在 `await uiClient.decideReview` 之后。Host `fixed-workflow-service.ts:505–514、1659–1666` 允许新 Run 进入同工程并按最近活动 Run 投影，旧 Run 可仍存在。`decideReview:1302–1383` 查请求所指 Run 与包的合法性，没有要求它们等于观察当前的 Run。故旧包本身仍 pending 时，错误目标的决定存在被正常记账的路径。弃用回执无法撤销这种写入。

定点返修应在观察到代际或 pending 目标变更的同一步撤下旧交互，也须在写请求发出前同步检查已显示包是当前 pending 权威。用上述新包详情在途的窗口验证零写，同时保持 B 到达后可正常提交、自己的已接受回执可显示、普通章审不回归。

当前真实 Host 封面守卫和包发布仍待生产装配。没有运行浏览器、媒体或发布→选择→冻结，未签阶段。
