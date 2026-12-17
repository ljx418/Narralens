# Narralens · 06_NEXT_GOAL

唯一现行入口为 [开发计划](project-plan.json) 的 remaining_work_packages、[Agent 分工](13_PARALLEL_CREATIVE_DELIVERY_SPEC.md) 及 [执行快照](00_CURRENT_STATE.json)。按顺序读取，旧票及历史阶段目录不用于派发。

先核对实际工作树及未提交差异，保护用户改动。保留原有写入白名单、资源限制和验证合同。正式工程只经 ProjectCoordinator 写入，复用 OpenFilm 与 NativeRenderer。待审材料给出 Windows 路径。

[开发总览](../design/narralens-creative-system/development-overview.html) · [验证要求](04_VALIDATION_AND_HANDOFF_SPEC.md) · [资源预算](15_RESOURCE_BUDGET_SPEC.md)

## 当前恢复点 · 2026-12-17

创作者确认六章初验通过，保留创作质量意见。八种动效仅完成独立 OpenFilm 48 秒模拟样片，Draqiva 已接单，模拟验证有两项异常，未实读。 [八图说明](../../.agents/skills/narralens-explainer/motion/README.md) · [配音交接](../design/narralens-creative-system/DRAQIVA-VOICE-HANDOFF.md)

独立工程修订 4，1080p、39,095 帧、448 条单行字幕、14 处图解。62 镜重建，低清曝光上界由 14,293 降至 7,304 帧。恢复导出成功。对照页 26 点、单层页 38 点通过。 [交付、实测和决策清单](../execution/nl-012-long-film-performance/quality/README.md)

`C:\Users\Administrator\Downloads\Narralens-Quality-1216\集中审片.html`

## 下一行动 · 复制以下 Goal 启动

```text
在 C:\workSpace\videoWorkLine\Narralens 启动已批准的 NL-004 / NL-005 创作质量迭代，持续到同段实片与可执行的跨题验证交付。只用 Codex。先读 AGENTS.md、docs/process 下 project-plan.json、13_PARALLEL_CREATIVE_DELIVERY_SPEC.md、00_CURRENT_STATE.json 和 docs/design/narralens-creative-system 下 02、05、06、DRAQIVA-VOICE-HANDOFF.md。核对当前 HEAD 和工作树。六章修订 4 功能初验已通过，保护原片，勿重复索要签收。

先核对 voice_dispatch、已有消息与相邻 Draqiva/docs/narralens-voice/HANDOFF.md，已接单，勿重复派单。服务侧两项磁盘变更探针失败，接入侧必须核对非空授权用途与实际下载字节摘要，不符则隔离。Narralens MAIN 默认兼 A，同树最多两个子席，B 并行核素材，独审接替空席。跨项目 GPU 与重渲染串行，禁止上传声音、越权写入、执行未知工作流。

取有依据的 45–90 秒段落，保留原话、反问、转折与来源，制作两稿。音色和正文固定后每次只变一项，做双读法及第二句复验。贯通候选、delivery、摘要与重启恢复。Draqiva 未回交先跑模拟正反例与旧声试排，禁止冒充新音。同步核对整镜时长、画面语义、权利和清晰度。以真实数据接入描线和单位图，核对分母、读数及对象连续性，再按解释需求复用其余配方。比较手绘与流水线同稿效果。仅用既有 OpenFilm、ProjectCoordinator、NativeRenderer、作业与修订链，候选先隔离。

选定实际音频后重新绑定单行字幕与图解，交付可播放同码对照。验证标签局改、换镜、锁定、撤销、冷重开、再导出和未改段。NL-013 未通过写入继续隔离。若已有授权新题，连续完成聊天导入、整片、8 标题与 4 封面候选；无新题仅标该项未运行，继续独立工作。不要重制旧题整片或把样稿当生产验收。

只在无法绕过的功能阻塞、重大架构决策、必要授权缺失且无独立工作、同因两次复盘仍无进展或阶段交付时停下。普通偏好集中待定。停止前更新计划、快照、下一行动、分工、架构及总览，验证页面，提交并同步有效成果。交付 Windows 审片入口、可编辑副本、来源与回退、同码差异、成本与 Token 分账、PRD/NL-014 差距、未运行项及集中决策清单。创作者统一听评和签收。
```

## V4 · 当前质量对照交付后的接续 Goal

完成可执行的同段对照后，从 NL-015 连续推进至 NL-021。保留原路线和未结判定。先读主计划、OPENMONTAGE.md、05、06 与 skills/narralens/SKILL.md。固定子模块 9327439d，先验证上游代码和管线，再写必要适配。先跑通目录到一条原声口播，再扩旅行、探店，完成非零入点、声画分离、单行字幕、局改重开、换端续剪和旧聊天路线回归。只经原 Host 与 OpenFilm 链路。交三类真实样片和可复用业务 Skill。无授权素材先跑夹具并记录缺口，未运行不签收。沿用上述分工、资源和停点更新规则。
