# NL‑009 冻结候选独立复核

你是本轮未参与实现的独立审查者。读取 `C:\workspace\videoworkline\Narralens\docs\execution\nl-009-driver-resilience\CANDIDATE_FREEZE.json`，其对应 WSL 路径位于同一 `videoworkline` 下。只对已冻结候选判定。MAIN 在先前调用统筹，ClaudeCode 工作者实施与自测，不能用其自测回执替代你的复核。

1. 复算冻结证据摘要与生产源码/工作台 bundle 的摘要，核对 generation 97 的故障试验、资源保护停机及 generation 98 的实际恢复。检查 NL‑008 书面裁决和原交付是否保持。分辨 HEAD 上既有变更与 NL‑009 增量。不得重启 Host、渲染、真实服务或调用本地账户。
2. 查阅两边真实 CLI 的 tool_use/tool_result，独立核对请求、结果、同一 Run、同一幂等记录、单一 durable prepare 事件。检查两个工具入口与共享 Skill 的实际装配，以及权限边界、隔离工程与服务所有权。
3. 核对 v2 真正于运行开始后发布，原 v1 执行范围、Run、原分镜输入与实际样片/Coordinator 快照连续身份。样片媒体包含真实帧数、字幕和来源，证据页称谓要匹配范围。
4. 核验真实中断仅作用于专属原生渲染进程，首次 Job 已结算为 failed、存在结构化原因，工作台确实显示等待、失败与重新执行。原请求重放仍是原任务。第 2 次尝试在资源保护停止前沿用同一快照，核对租约结算、进程树清空、重新授权与在同一快照上的第 3 次尝试。正式交付和媒体文件需通过 Hash、完整解码及 QC。模型未上报应如实展示，不能声称模型已装载。
5. 检查代码的状态映射、错误传播、断连样本、尝试号、租约与重放。可运行聚焦测试，不运行并行重型任务。检查中文页入口、Windows 路径、声明截止于人验入口。输出实际发现，区分 BLOCKER/MAJOR/MINOR。适用时结论 PASS，否则 NOT PASS，并指出证据缺口和为什么阻断。

仅新增 canonical NL‑009 的 `INDEPENDENT_REVIEW.md` 与 `independent-review-receipt.json`，回执使用 `verdict`（`PASS` 或 `NOT PASS`）、整数 `blocker`、`major`、`minor`、`frozen_sha256`（CANDIDATE_FREEZE.json 的 SHA256）、`checks`、`limits` 和 `human_acceptance: false`。保持生产代码、既有回复、现场日志与冻结文件原样。不填写用户验收结论。碰到 429 停票并保留现场。
