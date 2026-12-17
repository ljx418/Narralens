# Narralens · 07_AGENT_WORKFLOW

## 当前执行范围 · V3

以《中美长期国力竞争》六章修订 4 为对照，完成 NL-013 逐章精修及 NL-014 整片验收。短样仅供内部校准。下方 V4 为已批准的后续设计，NL-014 关闭前不启动。见 [执行次序](05_IMPLEMENTATION_ROADMAP.md)。

## 执行与验收

Codex MAIN 定义工作包、架构边界和子阶段验收，处理纠偏与总验。在 Orca 当前工作区复用一个可见实施页。MiniMax Code 以 MiniMax-M4 为开发席，DeepSeek-Flash 为按需只读统计席。先跑已有脚本，只交接差异和异常。具体回执与降级规则见 [分工 13](../../process/13_PARALLEL_CREATIVE_DELIVERY_SPEC.md)。

## V4 交接

遵循 [现行分工](../../process/13_PARALLEL_CREATIVE_DELIVERY_SPEC.md)。[业务 Skill](../../../skills/narralens/SKILL.md) 是跨终端交付入口。开发席负责补能力，制片 Agent 只能消费已暴露能力。没有执行回执的计划席均未派发。

唯一现行入口为 [开发计划](../../process/project-plan.json) 的 remaining_work_packages、[Agent 分工](../../process/13_PARALLEL_CREATIVE_DELIVERY_SPEC.md) 及 [执行快照](../../process/00_CURRENT_STATE.json)。按顺序读取，旧票及历史阶段目录不用于派发。

先核对实际工作树及未提交差异，保护用户改动。保留原有写入白名单、资源限制和验证合同。正式工程只经 ProjectCoordinator 写入，复用 OpenFilm 与 NativeRenderer。待审材料给出 Windows 路径。

[开发总览](development-overview.html) · [验证要求](../../process/04_VALIDATION_AND_HANDOFF_SPEC.md) · [资源预算](../../process/15_RESOURCE_BUDGET_SPEC.md)

## 初验后协作入口

[唯一执行分工](../../process/13_PARALLEL_CREATIVE_DELIVERY_SPEC.md) · [声音交接](DRAQIVA-VOICE-HANDOFF.md) · [跨项目投递状态](../../process/00_CURRENT_STATE.json) · [按组件查看工作位置](development-overview.html#architecture)

点“旁白联调”，双击服务节点查看 C04。计划责任、实际接单和人工听评分开显示。Narralens 只管理本侧实施席；Draqiva 主干自主调度服务端，不改变其唱声计划。
