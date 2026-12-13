<!-- UNIFIED-NL-20261202 -->
> **唯一开发编号已整改**：以[NL顺序编号规范](14_PROJECT_NUMBERING_SPEC.md)和`docs/process/project-plan.json`为准。统一NL-001..NL-014编号持续有效；当前滚动收口为NL-010..NL-014；旧IT/M/Wave/PROC仅历史别名，禁止据其新派工。此前“沿用17个IT作为当前编号”已由用户本次要求覆盖；需求/合同/case及封存证据编号不改。

# Narralens当前开发入口（2026-12-13）

0. `../design/narralens-creative-system/README.md`：已统一的 PRD、目标架构、体验/视觉规格、NL 路线、验收和 Agent 协作顶层设计；[FAMS 式总览](../design/narralens-creative-system/development-overview.html)。这是目标规格入口；当前执行状态仍由 `project-plan.json` / `00_CURRENT_STATE.json` 唯一维护。
1. `00_CURRENT_STATE.json`：NL-010至NL-014当前现状、红门与未验边界。
2. `18_CROSS_WORKTREE_STATUS_RECONCILIATION_20261213.md`：NL-011 R13 与 NL-013 R8 的跨工作树证据对账及哈希覆盖边界。
3. `project-plan.json`：唯一NL顺序任务和当前滚动收口状态。
4. `../execution/chat-to-video-v1/PLAN.md`：完整目标、架构接缝、分工和工期。
5. `../execution/chat-to-video-v1/ACCEPTANCE.md`：场景/操作/门槛。
6. `../execution/chat-to-video-v1/PROGRESS_GAP.md`：研究、GAP、阻塞方案与Windows路径。
7. `06_NEXT_GOAL.md`：NL-010至NL-014滚动推进goal。
8. `13_PARALLEL_CREATIVE_DELIVERY_SPEC.md`：当前少量长期窗口、成组任务和冻结后复审机制。

新目标：可携带聊天总结Skill→内容包→MAIN自动制作→工作台审片修改再导出。复用既有底座，原5步创作流程归入制作节点。历史PROC0/R6/M*/CP*文档和封存失败记录是历史，不再作为默认开工主线；需要实际触达的安全/恢复问题仍必须修复。
当前窗口调度按13号流程v2执行：默认MAIN+1个长期ClaudeCode实施窗，只有写入路径、依赖、验证及资源全隔离才增加第二实施窗；冻结后最多一个独立复审窗。NL-014封板前集中人验，阶段中不要求用户逐票体验。

2026-12-02新增：[共享工作站资源预算](15_RESOURCE_BUDGET_SPEC.md)。重型开发验证/渲染先走 `tools/run-resource-bounded.py`，超限停自己的树，禁止挤占其他项目或反复重启崩溃浏览器。

日常出片按[日常制片、验证与模型 Token 计数](17_DAILY_VIDEO_PRODUCTION_AND_TOKEN_ACCOUNTING.md)执行。从内容包到审片回执使用同一 `run_id`，模块开发与 NL 阶段验收沿用现有流程。
