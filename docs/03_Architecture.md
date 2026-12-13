## 已批准的开源优先架构与完整后续计划

> **架构状态提示（2026-12-13）**：本文件是 NL-004 前后批准的目标架构与实现差距方案，部分“拟新增/未开发/本轮仅计划”文字已被后续实现取代，不应直接当作当前运行架构。实际代码实体以 [`design/nl-004-realignment/CURRENT_CODE_MAP.md`](design/nl-004-realignment/CURRENT_CODE_MAP.md)、对应源码字节和当前阶段回执核验；该地图及 Draw.io 均须在 NL-014 前重新按 OpenFilm/Host/Coordinator/NativeRenderer 实际链路复核并独立审查。

NL-004 的开源方案批准记录见[PLAN](execution/nl-004-open-source-plan/PLAN.md)与[APPROVAL](execution/nl-004-open-source-plan/APPROVAL.json)，其后的 NL-004…NL-007 顺序是已完成的历史阶段。当前统一排程以[完整开发大纲](process/02_REMAINING_PLAN.md)与 `process/project-plan.json` 为准：NL-010 已技术关闭并留集中人验；NL-011 R4 捕获绑定修复后须重建 R5 readiness；NL-013 完整矩阵候选与之并行；两条技术门稳定并独审后再刷新 NL-014。NL-012 通用规模/性能归 V2，六章验证片内容质量仍属 V1；后置范围不等于通过。

本轮仅计划落盘。新DataMagic/ztd候选尚未运行；已有保真适配和原生83秒基线保留。VisualPlan仅作者计划，唯一生产ExplainerScene、Coordinator和NativeRenderer不变。具体实体/状态、实施票、操作/证据/出门门槛以批准方案与统一大纲为准，以下旧文档及证据保留，旧工期/题材绑定/实施次序不覆盖此批准增量。

## 1 分层与边界

L0创作侧：用户/网页AI→便携内容包→外部Agent，Agent组织流程和内容，Narralens提供能力与可见工作台，不内置第二聊天平台。

L1方法侧：现有skills/narralens入口、narralens-lib文案方法，加项目内narralens-concept-diagrams解释模型。Skill-lib是文件级方法、来源与真实后端路由；作者JSON与story仅是生成中间产物，不能独立执行项目、批准采用或维护第二时间轴。

L2服务与候选侧：CreativeService/FixedWorkflowService、既有MCP/Run/Task/Job控制；Plot/Archify/Excalidraw生成矢量源，既有Comfy与Draqiva生成候选媒体。当前Research固定profile是条件启用，不是无条件生产开放；由NARRALENS_ENABLE_RESEARCH_PROFILE=1和真实资产registry等前置决定。

L3源编译与写入侧：拟新增图源薄适配器→现有ExplainerSceneCompiler→planNativeDraft/PinnedNativeDraftAssembler→CreatedDraftTaskProcessor/PreparedDraftVerifier→当前prepared事实。实际采用由CreatedSourceAdoptionService调用ProjectCoordinator.controlledWrite，Publisher发布，RevisionStore记录commit/snapshot/revision/outbox。原生源/视频媒体是内容，SQLite只保存已有审计/绑定事实，不成为第二最终时间线。

L4呈现与导出侧：M5Panel内保留固定OpenFilm编辑区；WorkflowTopBar只呈现阶段/任务详情，SystemControlPanel独立非模态。CreatedRenderProcessor→SnapshotRenderService→NativeRenderer→固定OpenFilm worker；最终输出绑定committed snapshot。源码编译/技术解码/人类体验分别验。

## 2 当前实体与差距

B=文档仓库Narralens；W=实施树Narralens-agents/main-integration。以下“已实现”仅代码接缝存在；当前源码含继承WIP，source-baseline.json记录实际字节，不能仅用HEAD替代。精确行号见[当前代码地图](design/nl-004-realignment/CURRENT_CODE_MAP.md)。

|实体|名称|路径|状态|实际职责及限制|
|---|---|---|---|---|
|E01|外部Agent入口|W/skills/narralens/SKILL.md；W/src/mcp/mcp-server.ts|已实现接缝|发现服务、读取上下文、调用受控工具；不成为视频时间线或项目写权威|
|E02|聊天导入与内容版本|W/src/host/creative/conversation-brief-import.ts；creative-service.ts|已实现接缝|保存原包与出处、版本/问答/确认；确认intake不等于批准所有后续采用|
|E03|固定研究工作流|W/src/host/creative/execution-profile.ts；fixed-workflow-service.ts；W/src/host/agent-driven/creation-application.ts|已实现；条件启用|enableResearchProfile与localAssets前置；definition→sample→first_chapter→chapters→delivery；非任意流程编辑器|
|E04|概念解析Skill与方法库|B/.agents/skills/narralens-concept-diagrams/SKILL.md；scripts/concept.py；references/*.md|作者源可运行；需扩展|问题→误解→条件/关系→语义揭示；16项测试及独立前测已证；不能自动证明事实/语义忠实|
|E05|真实开源图源|B/docs/execution/nl-004-skill-lib/plot-attempt-03；concept-final；Excalidraw正式exportToSvg待接|部分生成|Plot/Archify已有真实产物；Excalidraw、shotcraft生产移植未完成；Comfy只按需补插画|
|E06|图源保真适配器|W/src/host/render/explainer-source-adapter.ts（拟新增）|未开发|adaptExplainerSource：验证上游源、清理白名单、稳定ID/分组/坐标变换，生成既有场景的向量组|
|E07|场景编译器|W/src/host/render/explainer-scene-compiler.ts；W/contracts/agent-driven-a.schema.json|开发中；需修改|现支持rect/text/polyline及纯frame(t)；计划增加受限svg_group，不插第二播放器或时钟|
|E08|原生计划与组装|W/src/host/render/native-draft-plan.ts；native-draft-assembler.ts；native-draft-entry.ts|已有；同源最终验证待过|PinnedNativeDraftAssembler.prepare写stage；scene page＋视频＋音轨＋字幕；现有video/audio资产合同不伪装支持图片|
|E09|任务与prepared验证|W/src/host/agent-driven/created-draft-processor.ts；prepared-draft-verifier.ts；created-task-store.ts；W/src/host/persistent-job-store.ts|已实现接缝；样本待证|task→assembler.prepare→metadata→verifier→register；复用原Job/lease与Artifact input_refs|
|E10|唯一正式采用|W/src/host/agent-driven/created-source-adoption-service.ts；created-source-publisher.ts；W/src/host/projects/project-coordinator.ts；revision-store.ts|已实现接缝；样本待证|apply→controlledWrite→publisher→commitPreparedCreatedSource；base/impact/可信确认/锁、revision、snapshot/outbox|
|E11|唯一最终原生渲染|W/src/host/agent-driven/created-render-processor.ts；W/src/host/render/render-snapshot.ts；native-renderer.ts|已有；新图解原生实片未证|CreatedRenderProcessor→SnapshotRenderService→NativeRenderer→固定OpenFilm worker；从committed snapshot导出|
|E12|可见工作台与服务状态|W/src/app/m5/M5Panel.tsx；observation/WorkflowTopBar.tsx；system/SystemControlPanel.tsx；W/src/host/observability/service-health-registry.ts|已有组件；需补闭环|顶部横向可折叠Bar＋任务详情；原编辑器；非模态系统侧面板。当前health只读、未接actions|
|E13|声音与对齐复用|Draqiva现有API；W/tools/personal-comfy.py；B/docs/execution/nl-004-native-integration/voice/alignment.json|已有真实音轨；整段听感待验|已选本人声音、前缀复用；ASR段锚＋字符插值；不是逐字强制对齐，不假设SSML/情绪控制|

## 3 NL-004B详细变动（目标，未编码）

1. 新增W/src/host/render/explainer-source-adapter.ts，导出adaptExplainerSource(source, policy)。输入是有backend/version/license/source hash/output hash的候选图源和分组揭示模型；输出现有场景层，不另造生成服务。
2. 现有contracts/agent-driven-a.schema.json与src/contracts/agent-driven-types.ts的Storyboard.explainer_scenes保持唯一业务入口。拟增加闭合ExplainerSvgGroup：kind=svg_group、layer_id、view_box、svg、source_ref、backend/version与源/输出hash、稳定reveal_group_ids。具体schema及生成validator在后续获实施授权后同批变更，当前文档不注册这些字段。
3. 适配器白名单：svg/g/path/text/tspan/rect/line/polyline/polygon/circle/ellipse/defs/clipPath/marker及其明确属性；样式归一与ID命名空间隔离；只允许内部#引用。脚本、事件处理器、foreignObject、外链/字体下载、未许可外部图像与未知元素一律拒绝，不静默删除后宣称等价。不使用整图PNG替代矢量后宣称可编辑。
4. Compiler扩展受限svg_group，保留曲线、stroke、group、transform与内部裁剪；场景仍为原生page clip。纯window.film.frame(t)按现有整数帧定义恢复状态，乱序调用结果一致，不依赖requestAnimationFrame或UI事件。
5. provenance写入既有explainer-sources sidecar并纳入source digest；PreparedDraftVerifier从同一Artifact input_refs重建适配/场景/film和sidecar。不能只信客户端hash或另建来源数据库。单个SVG最多256KiB、单场景合计最多1MiB（目标上限，实施须做实际解析内存测试，不因超限抬门）。
6. Skill解释关系的边类型、证据、推论边界及语义锚点先成立，真实音轨选定后绑定已有对齐结果的整数帧。story.json是编译输入，不是第二播放时钟；音频hash不匹配拒绝时序复用。shotcraft仅做局部揭示/聚焦/比较运动配方，必须标具体卡片和版本。

调用关系：PinnedNativeDraftAssembler调用planNativeDraft和Compiler；Compiler在需要svg_group时调用拟适配器，Verifier以相同路径重建；它们均不直接commit。Archify总图箭头表示候选到提交的产物流，真实调用边见第5页GAP与[当前代码地图](design/nl-004-realignment/CURRENT_CODE_MAP.md)，不把图源工具画成正式工程writer。

## 4 共享服务与系统面板

复用Draqiva/CosyVoice3、SenseVoice、已有Comfy workflow/模型。当前样本已有真实音轨；Comfy前景插画未生成，不因工具可用而强制每镜生图。素材下载许可与内容用途分别记录；UP研究视频不自动成为可用成片资产。

SystemControlPanel当前只读health且M5未传actions。NL-006拟补W/src/host/observability/service-check-service.ts与既有server/client接线：仅检查现有受管服务、复核阻断依赖、查询所属任务并进行显式允许的有限恢复；组件不执行shell。V1不承诺任意模型加载/卸载，共享Comfy/Draqiva禁止全局重启/卸载。既有启动脚本tools/launch-personal-v1.sh等复用，不新建桌面应用或通用运维控制器。

## 5 唯一权威与状态

原始聊天/观点出处由intake/artifact保存；候选图源与provider receipt引用入既有artifact/source closure；Run/Task/Job负责既有执行事实；音轨hash绑定字幕与reveal；prepared不是committed；Coordinator提交后才有新revision/snapshot；native ack证明原生区实际加载；导出任务只读committed snapshot。不得用相邻状态成功补签缺失状态。

## 6 当前架构尚未达成的目标

保真适配器/闭合svg_group、正式Excalidraw导出、shotcraft生产运动、新候选同源最终验证/Host prepared/正式采用/native加载/原生渲染、工作台必要服务检查与当前内容闭环、整段听感和完整样片审美均未通过。现有21:43离线样例与历史Gate保持，不能替代新链路验收。当前目标架构是延伸现有系统，不重建底座。

## 7 样本与研究片执行身份（独审修订）

NL-004D使用现有personal-short-film profile的独立样本intake/project/run，83秒符合60–180秒范围。它从已选同段文稿/声音/素材生成真实项目作用域下的Artifact与媒体登记，校验原bytes/hash；不能复制原project的approval/asset ID或把研究intake降级。创建/definition/sample/qc/adoption继续遵守现有可信确认与固定门。

NL-005才在原personal-research-film工程推广。research-inputs.ts当前要求sample、first_chapter、chapters完整工件并满足严格前缀/同帧/同cue关系；实施前要形成一致的完整输入集。若新版样本仍选正文中段，不能直接冒充research前缀sample；应制作符合完整首章前缀的同质量样本，而不是伪造paragraph ID。此处不承诺已实现lazy章节输入或动态跳过首章。

集中审阅是减少往返的完整会话，不是一次点击批准所有未来事实。MAIN先完成prepared原生候选与内部质量检查，用户在同一会话中审片、核影响并按实际门确认；其后受控提交、原生加载、正式导出/重开/局部修改证据收口。拒绝或修改后需要按原规则新确认，不能伪造trusted_ui或以聊天已选风格替代当前采用批准。

短片profile接线约束：Brief.duration_seconds填整数83（规划值），媒体事实仍为2489帧/82.9667秒。selected-inputs/assets.json不是registry receipt；必须以相同bytes/hash在新project登记真实视频/音频和rights，使brief.local_asset_ids与material_strategy.asset_ids一致且narration_asset_id匹配。新项目发布Script/Storyboard两份immutable artifact，run prepare绑定style_ref/已确认script_ref；task只引用同项目获授权的两工件，不能跨项目借ref或自造ID。此路径复用既有合同，不要求新建sample profile。
