# Narralens · AGENTS

先区分开发和使用。下述开发分工、派发与总览同步只适用于研发。日常创作由当前单个 Agent 读 [Skill](skills/narralens/SKILL.md) 后独立执行，无需另开会话、同步研发文档或等待开发者。

唯一现行入口为 [开发计划](docs/process/project-plan.json) 的 remaining_work_packages、[Agent 分工](docs/process/13_PARALLEL_CREATIVE_DELIVERY_SPEC.md) 及 [执行快照](docs/process/00_CURRENT_STATE.json)。按顺序读取，旧票及历史阶段目录不用于派发。

先核对实际工作树及未提交差异，保护用户改动。保留原有写入白名单、资源限制和验证合同。正式工程只经 ProjectCoordinator 写入，复用 OpenFilm 与 NativeRenderer。待审材料给出 Windows 路径。

[开发总览](docs/design/narralens-creative-system/development-overview.html) · [验证要求](docs/process/04_VALIDATION_AND_HANDOFF_SPEC.md) · [资源预算](docs/process/15_RESOURCE_BUDGET_SPEC.md)

Codex MAIN 主导架构、计划、派发、代码验收与集成。MiniMax Code M4 负责具体实现及局部验证。Antigravity 按需负责前端体验与交互设计。总控按 [续接任务](docs/process/06_NEXT_GOAL.md) 组织实施，子席仅执行分派范围。

当用户直接询问本机授权素材、创作方向或按聊天意见改剪时，优先按 [Narralens Skill](skills/narralens/SKILL.md) 和 [对话编导入口](skills/narralens/auto-edit/conversation.md) 操作。素材共创页只作辅助。不得向远程模型提供私人媒体与转写。

## 研发总览必须在启动前和停止前完整更新

Codex MAIN 每次准备启动、恢复开发时，在派发或写业务代码前执行一次完整同步。每次结束、暂停、阻塞、移交、等待人工决策或资源耗尽前再执行一次。按 [启停检查](docs/process/13_PARALLEL_CREATIVE_DELIVERY_SPEC.md#overview-sync) 核对全页并生成、校验 development-overview.html。意外中断在下次恢复时先补核。禁止仅修改日期、沿用过期派发状态或把未验项目写成通过。
