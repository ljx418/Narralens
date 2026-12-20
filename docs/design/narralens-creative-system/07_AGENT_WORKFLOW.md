# Narralens · 07_AGENT_WORKFLOW

## 当前裁决 · 2026-12-20

NL-014 功能有意见通过，旧 Goal 保持暂停。Codex 已接回 V4 总控。V4 已完成上游映射、片段索引与选段的模块验证。NL-018 为候选粗剪，NL-020 仅只读预检通过。NL-019 已指定美食与旅行素材，待本地预检，口播后补。V5 在 NL-021 后集中提升作品质量。 用户原话“我认为NL14可以判定通过”。按已具备视频制作功能结项，创作品质后置。校时版只完成首个 1200 帧分段后停止，未出整片，未验收。保留原片与 r2。新声、跨题、封面、正式恢复和历史证据缺口未转为通过。

先美食，再旅行，口播待有素材后补。NL-021 后进入 V5。受限写入单独隔离，禁止重放 R6。 以 [实施路线](05_IMPLEMENTATION_ROADMAP.md) 和 [主计划](../../process/project-plan.json) 为准。下文旧验收要求仅作原范围记录。

## 执行与验收

Codex MAIN 主导架构、计划、派发、代码验收与集成。MiniMax Code M4 负责具体实现及局部验证。Antigravity 按需负责前端体验与交互设计。先跑已有脚本，只交接差异和异常。具体回执与降级规则见 [分工 13](../../process/13_PARALLEL_CREATIVE_DELIVERY_SPEC.md)。

## V4 交接

遵循 [现行分工](../../process/13_PARALLEL_CREATIVE_DELIVERY_SPEC.md)。[业务 Skill](../../../skills/narralens/SKILL.md) 是跨终端交付入口。开发席负责补能力，制片 Agent 只能消费已暴露能力。没有执行回执的计划席均未派发。

唯一现行入口为 [开发计划](../../process/project-plan.json) 的 remaining_work_packages、[Agent 分工](../../process/13_PARALLEL_CREATIVE_DELIVERY_SPEC.md) 及 [执行快照](../../process/00_CURRENT_STATE.json)。按顺序读取，旧票及历史阶段目录不用于派发。

先核对实际工作树及未提交差异，保护用户改动。保留原有写入白名单、资源限制和验证合同。正式工程只经 ProjectCoordinator 写入，复用 OpenFilm 与 NativeRenderer。待审材料给出 Windows 路径。

[开发总览](development-overview.html) · [验证要求](../../process/04_VALIDATION_AND_HANDOFF_SPEC.md) · [资源预算](../../process/15_RESOURCE_BUDGET_SPEC.md)

## 初验后协作入口

[唯一执行分工](../../process/13_PARALLEL_CREATIVE_DELIVERY_SPEC.md) · [声音交接](DRAQIVA-VOICE-HANDOFF.md) · [跨项目投递状态](../../process/00_CURRENT_STATE.json) · [按组件查看工作位置](development-overview.html#architecture)

点“旁白联调”，双击服务节点查看 C04。计划责任、实际接单和人工听评分开显示。Narralens 只管理本侧实施席；Draqiva 主干自主调度服务端，不改变其唱声计划。
