# NL‑008 · Orca 实施票 · 工作流图验证器

当前从 `Narralens-agents/main-integration` 的状态增量开发。只写 `src/host/creative/workflow-template-graph.ts` 和 `tests/agent-driven/product/workflow-template-graph.test.ts`，MAIN 持有所有正式共享接线。阅读 canonical `Narralens/docs/execution/nl-008-workflow-reuse/SCOPE.md`。

交付纯函数 `validateWorkflowTemplateGraph(nodes, registeredCapabilities)`。输入为 unknown，允许 1～16 个仅含 `id`、`after`、`capabilities` 的记录，列表均为不重复的字符串，节点 ID 为 1～32 字符的小写 ASCII 字母/数字/连字符且首字符是字母。按服务端传入只读集合校验能力；检查依赖存在、自引用、成环、重复节点和字段类型，失败用 ProductError（使用项目已有错误码），details 或稳定文案可辨原因。成功返回输入的独立快照，保留节点和各数组的顺序，便于 MAIN 生成摘要。规则与 `personal-short-film` 兼容，执行路径和审阅门绑定由 MAIN 管理。禁止任意脚本、动态注册、路径输入、调度、网络、副作用和更改约束。给出针对畸形、未知能力、缺依赖、成环的负例，正例使用冻结三节点；测试按现有 Vitest 方式执行。无需重跑无关测试，不改生成文件、其他源码或现存 WIP。保留逐条结果，用 worker_done 报实际改动、自测、已知限制。遇到 429 则保全当前票并停止。
