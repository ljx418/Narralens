# Narralens · 07_AGENT_WORKFLOW

**研发与使用分开**　Codex MAIN、MiniMax Code M4 和 Antigravity 只在研发时分工。实际创作由作者与任一能读 [Narralens Skill](../../../skills/narralens/SKILL.md)、调用本机工具的单个 Agent 完成。它按需切换编导、美术、剪辑、复核视角，不启动其他 Agent，不需要 Orca 或指定模型。换终端只交接本机文件、修订和已确认选择。正式 Host 操作仍需既有 MCP、授权与可信界面。

## 当前执行权

[13 分工](../../process/13_PARALLEL_CREATIVE_DELIVERY_SPEC.md)优先。Antigravity 负责艺术指导、粗剪评议、补拍和封面方案。M4 承担主实现与回归。Codex MAIN 组织、审核和验收，不代签作者偏好。 ChatGPT 仅做前期研究和创作草案，Antigravity 做节奏、反应与角色，M4 实施交接和本机制作。MAIN 核作者决定、来源和回退。

**V5 本轮交付 · 2026-12-21**　M4 已交声音桥，UX 已交只读评审，独立席接替复现烧烤。各服务由所属主干维护。MAIN 汇总与终验。 [证据与限制](V5_DELIVERY.md)

## 当前裁决 · 2026-12-21

NL-023 由 M4 实现单句修改，MAIN 编排双题材草案并验证局改。NL-022 由 M4 单写质量诊断，Antigravity 单写审片模板，MAIN 负责选材页、剪辑和总验收。两席已交付，未另派独审。

NL-014 功能有意见通过，旧 Goal 保持暂停。Codex 已接回 V4 总控。V4 美食 93.7 秒、旅行 186.2 秒已获用户工程化验收，顺序与内容基本满足诉求。NL-022 工程验收通过。实际交互、剪前筛选体验与创作心流引导未签收，V5 完成后逐轮验收和优化。V5 在 NL-021 后集中提升作品质量。 用户原话“我认为NL14可以判定通过”。按已具备视频制作功能结项，创作品质后置。校时版只完成首个 1200 帧分段后停止，未出整片，未验收。保留原片与 r2。新声、跨题、封面、正式恢复和历史证据缺口未转为通过。

题材开放，真实口播后补。[编导设计](V4_DIRECTION.md) 与 [对标门槛](06_ACCEPTANCE_PLAN.md#parity) 纳入 V4。受限写入单独隔离，禁止重放 R6。 以 [实施路线](05_IMPLEMENTATION_ROADMAP.md) 和 [主计划](../../process/project-plan.json) 为准。下文旧验收要求仅作原范围记录。

## 执行与验收

MAIN 在每次开发准备启动、恢复和即将停止时执行[总览全量同步](../../process/13_PARALLEL_CREATIVE_DELIVERY_SPEC.md#overview-sync)。子席提供证据，由 MAIN 在派发前及交接前分别核对总览。

Codex MAIN 主导架构、计划、派发、代码验收与集成。MiniMax Code M4 负责具体实现及局部验证。Antigravity 按需负责前端体验与交互设计。先跑已有脚本，只交接差异和异常。具体回执与降级规则见 [分工 13](../../process/13_PARALLEL_CREATIVE_DELIVERY_SPEC.md)。

## V4 交接

三线共用现有工位，实施与独审先后接力。详见分工 13。 [生产与共创闭环](V4_DIRECTION.md#生产复用与协同创作闭环)

遵循 [现行分工](../../process/13_PARALLEL_CREATIVE_DELIVERY_SPEC.md)。[业务 Skill](../../../skills/narralens/SKILL.md) 是跨终端交付入口。开发席负责补能力，制片 Agent 只能消费已暴露能力。没有执行回执的计划席均未派发。

唯一现行入口为 [开发计划](../../process/project-plan.json) 的 remaining_work_packages、[Agent 分工](../../process/13_PARALLEL_CREATIVE_DELIVERY_SPEC.md) 及 [执行快照](../../process/00_CURRENT_STATE.json)。按顺序读取，旧票及历史阶段目录不用于派发。

先核对实际工作树及未提交差异，保护用户改动。保留原有写入白名单、资源限制和验证合同。正式工程只经 ProjectCoordinator 写入，复用 OpenFilm 与 NativeRenderer。待审材料给出 Windows 路径。

[开发总览](development-overview.html) · [验证要求](../../process/04_VALIDATION_AND_HANDOFF_SPEC.md) · [资源预算](../../process/15_RESOURCE_BUDGET_SPEC.md)

## 初验后协作入口

[唯一执行分工](../../process/13_PARALLEL_CREATIVE_DELIVERY_SPEC.md) · [声音交接](DRAQIVA-VOICE-HANDOFF.md) · [跨项目投递状态](../../process/00_CURRENT_STATE.json) · [按组件查看工作位置](development-overview.html#architecture)

点“旁白联调”，双击服务节点查看 C04。计划责任、实际接单和人工听评分开显示。Narralens 只管理本侧实施席；Draqiva 主干自主调度服务端，不改变其唱声计划。
