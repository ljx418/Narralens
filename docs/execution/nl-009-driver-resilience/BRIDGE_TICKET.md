# NL‑009 owned-runtime MCP 接入

在已存在的 `Narralens-agents/main-integration` 工作树实施。HEAD fe665c3，基线含大量已有未提交改动，保留全部既有工作。唯一允许写入是 `tools/agent-mcp.ts` 和新增 `tests/agent-driven/bridge/owned-workflow-route-mcp.test.ts`。读取 `src/mcp/stdio-main.ts`、`src/contracts/workflow-route-contract.ts` 和当前仓库 MCP 测试。

发现实际 Agent 的私有 owned-runtime 入口 `tools/agent-mcp.ts` 尚未接上 NL‑008 的四个增量路线工具。把同一现有合同接入，不复制工作流/权限逻辑。保持基础工具、素材清单与代际变化自动拒绝旧连接的语义；发布仍是工作台可信动作。加针对实际 stdio 入口的有界回归，证明基础工具保持且在 Host 通告 capability 后路线工具真实可发现，并验证接入用的真实 Host 请求路径。测试中的临时循环回接不等于最终双驱动验收。若另一个入口需要共享生产改动，先报告 MAIN，保持你的写闭包。

只跑相关测试（单 worker），不启动现行 Host、Chromium、模型或渲染，不记录或读取生产凭据，不改 Code Freeze 或验收结果。回执需命令、计数、失败和下一步真实 Codex/ClaudeCode 覆盖建议。新 429 立即停票。
