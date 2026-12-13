# NL‑008 冻结代码独审

你是本阶段的新独审上下文，未参加实现。代码在 C:\workspace\videoworkline\Narralens-agents\main-integration，证据在 C:\workspace\videoworkline\Narralens\docs\execution\nl-008-workflow-reuse。请先从工作树以 sha256sum -c 验证 CODE_FREEZE-NL008.sha256。只读审代码和现有测试证据，唯一写入为证据目录 INDEPENDENT_CODE_REVIEW.md。正式 1080p 正在渲染，请勿启动浏览器、Host、全量或集成测试、渲染、第二个观察者。不要使用 README 或实现者摘要替代源代码核对。

重点：真实 STDIO MCP 的增量发现和网关可信发布；图的拒绝路径和固定能力；正常旧执行链与原 31 工具兼容；所有者隔离、版本/CAS 和追加权限，历史版本复用；绑定到已登记输入和被应用的分镜，发布不能获得运行权限；工作台是真通道且旧版只读；测试可移植、旧渲染、时间线、状态机和任务 DB 权威一致；核对 Coordinator 采用基于可信 UI 决策实际返回的 ID。可读取已存在的真实工作台回执、MCP 集成日志和已采用快照，但不得据此宣布正式导出、冷重开或人工验收“通过”。把待最终媒体独审的项目列出。

交付 BLOCKER/MAJOR/MINOR、具体代码或证据路径与影响、代码阶段 PASS 或 NOT PASS、待媒体确认点。新 429 按停票规则交接。
