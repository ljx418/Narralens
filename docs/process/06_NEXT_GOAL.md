# Narralens · NL-022 剪前选材与风格样段

V4 双片工程验收保留。NL-022 已交四条候选，等待一次集中反馈。入口为 [审片室](../../var/main-transfer/NL-022/acceptance.html)，[分镜与成本](../../var/main-transfer/NL-022/production.html) 及 [素材页](../../var/main-transfer/NL-022/review.html)。

每次启动或恢复前先按 [启停检查](13_PARALLEL_CREATIVE_DELIVERY_SPEC.md#overview-sync) 更新总览。每次即将停止或交接前再完整更新一轮。

进入 /mnt/c/workspace/videoworkline/Narralens。读 AGENTS.md、docs/process/project-plan.json 的 remaining_work_packages、13_PARALLEL_CREATIVE_DELIVERY_SPEC.md、00_CURRENT_STATE.json、设计包 V4_DIRECTION.md、05、06、UX_CONVERSATION.md 和 skills/narralens/auto-edit 下的 conversation.md、reaction.md。检查未提交改动、工位、回执、缓存、原片可读性和恢复点，保护原片、旧工程及历史候选。NL-014 已功能结项，不恢复旧 Goal。

Codex MAIN 主控、创作指导、差异审查、总验收。复用 Orca 可见 MiniMax Code M4 实现和局测，Antigravity 负责交互设计与体验复核。最多两名子席，独审接替空席。M4 不可用时 MAIN 接关键路径。单写，重推理和渲染串行。按产物和回执监督。其他客户端接入留 V6，V4 仅用本机 Codex CLI。Windows 看片器可选。

1. 复用 NL-019 双片与 NL-022 筛选基线。只在本机读取 var/main-transfer/NL-019/metadata-sample.json 指定的两组已授权目录，复用 NL-019 索引与只读 MCP。核实缺样、重复、附图流及音轨。LVW 按已有授权执行，未放行时不向其他项目分发私人内容。优先本地识别与 Navia。不得将原片、帧、音频、私人转写或敏感信息发给云端模型。区分采样推断、实看和用户确认。
2. 核对用户导出意见的版本与摘要。区分个人选择和模拟反馈，按原片秒数导入人工取舍。完整旅行片第 19 镜及美食第 2 镜有源级抖动提示。保留 14 条不完整抽样记录。
3. 在新目录复制对应 edit.json，只调整反馈涉及的镜头。复核未变段、声音与字幕，更新版本映射并交付。无人审结论时保留候选状态。正式冷重开、独立重导、知识与口播样本另列。
4. 更新主计划、快照、总览与分工。不得上传私人材料，不跨库，不重放 R6。配乐及多客户端按原阶段执行。
