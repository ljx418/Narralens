# 08 · 需求—架构—阶段—验收追踪

## 当前追踪方法

沿用候选修订记录把作者原话关联至章节、证据、镜头、声音与封面。从最终标题反查作者是否说过、画面是否支撑。反向从一句修改列出失效范围。换题不继承未确认偏好。 每个外部镜头从来源回溯到采用时窗及使用凭据，梗记录可关闭版本，栏目只保留用户确认的复用项。

**V5 本轮交付 · 2026-12-21**　NL-023 试稿 → NL-024 edit 和 pacing → NL-025/026 图解及双风格帧 → NL-027 city → NL-028 三片 → NL-029 同位复现。详见交付表。 [证据与限制](V5_DELIVERY.md)

## 当前裁决 · 2026-12-21

NL-014 功能有意见通过，旧 Goal 保持暂停。Codex 已接回 V4 总控。V4 美食 93.7 秒、旅行 186.2 秒已获用户工程化验收，顺序与内容基本满足诉求。NL-022 工程验收通过。实际交互、剪前筛选体验与创作心流引导未签收，V5 完成后逐轮验收和优化。V5 在 NL-021 后集中提升作品质量。 用户原话“我认为NL14可以判定通过”。按已具备视频制作功能结项，创作品质后置。校时版只完成首个 1200 帧分段后停止，未出整片，未验收。保留原片与 r2。新声、跨题、封面、正式恢复和历史证据缺口未转为通过。

题材开放，真实口播后补。[编导设计](V4_DIRECTION.md) 与 [对标门槛](06_ACCEPTANCE_PLAN.md#parity) 纳入 V4。受限写入单独隔离，禁止重放 R6。 以 [实施路线](05_IMPLEMENTATION_ROADMAP.md) 和 [主计划](../../process/project-plan.json) 为准。下文旧验收要求仅作原范围记录。

## V4 需求映射

NL-019 选手法，NL-020 编译和局改，NL-021 留存五项有无效果对比、时间码、撤销与跨端重导证据。 [手法分期与实现边界](V4_DIRECTION.md#剪辑手法与镜头设计)

| 创作者动作 | 实施及验收编号 | 证据 |
|---|---|---|
| 给目录，查看可用原料 | NL-015、NL-016 | 管线清单、真实工具输出、源哈希与片段索引 |
| 看候选，换镜保声 | NL-017、NL-018 | 选段理由、入出点对照、工程修订与重导 |
| 自定义或按案例探索多案 | NL-019 | 差异表、风格来源、锁与样段实测 |
| 切换协作模式并验收 | NL-020、NL-021 | 恢复回执、跨题重导、OpenMontage 逐项对照和人工裁决 |

组件与验收细项见 [05](05_IMPLEMENTATION_ROADMAP.md)，下表为此前范围。

此前目标保留原 NL 编号，V4 从 NL-015 顺延。NL 状态来自 `docs/process/project-plan.json`，详见 [05_IMPLEMENTATION_ROADMAP.md](05_IMPLEMENTATION_ROADMAP.md)。架构实现状态引用阶段源文件和真实实现入口；变更候选必须在执行票中绑定当前源 SHA。

具体 C01–C12 的代码路径、模块合同、阻塞节点与 Agent 写入 scope 见 [09_COMPONENT_DESIGN_AND_EXECUTION_MAP.md](09_COMPONENT_DESIGN_AND_EXECUTION_MAP.md)；该文档不创建第二份 NL 状态源。

| 需求 | 目标体验 | 关键架构实体 | NL 归属 | 可核验验收 |
|---|---|---|---|---|
| PR-01 结构化聊天包 | 用户把聊天总结交给入口 Skill，AI 立场/事实/假设不会混淆 | conversation brief importer, CreativeService, MCP schema | NL-001/002 | brief 有效/失败/重复导入、读回和零副作用 |
| PR-02 大纲/旁白叙事 | 章节有问题链、个人表达和承接 | Outline/Narration artifacts, CreativeTask | NL-003/004/005 | 章目的—旁白—Claim—素材逐章核对 |
| PR-03 镜头贴题 | 真实素材说明旁白论点，而不是幻灯片堆叠 | ShotPlan, AssetPlanService, rights/provenance registry | NL-005/013 | 六章素材覆盖表、来源/权利、带声/静音抽样 |
| PR-04 解释图准确 | 结构化数据驱动文本/单位/年份和动画 | VisualPlan, RecipeRegistry, ExplainerSceneCompiler | NL-004/005/013 | SourceRef → data → layer，数值和呈现双重校验 |
| PR-05 统一视觉语言 | 纪录片基调，实拍+数据图+机制图，少量隐喻 | StyleProfile/Visual tokens/Recipe adapters | NL-005/013 | 跨章连续性 + 多尺度/带声审片 |
| PR-06 声音字幕 | 本人声档/允许声音、字幕单行且版本同步 | Voice Adapter, VTT, audio anchors, task deps | NL-004/005/010 | 实际音轨、字幕、时间锚版本核验 |
| PR-07 工作流透明 | 横向可折叠进度 Bar，任务详情可查 | WorkflowTopBar, TaskInspector, task read model | NL-006/009/013 | 真实任务详情、断线重连、错误与重试 |
| PR-08 控制服务 | 独立系统服务控制，不是 Agent 控制台 | SystemControlPanel, Health/Capability APIs | NL-006/009/010 | 服务状态 TTL、受控启停/预热/重试与故障路径 |
| PR-09 可改/可重开 | 镜头级反馈，局部重算，保持其他章节 | FeedbackAnchor, StyleProfile, Impact/Lock/History, Coordinator | NL-013 | 修改一镜 → 确认/提交 → reopen → 局部再导出及不变区 hash |
| PR-10 封面一致 | 贴题、可读、来源合法、源文件可回溯 | Cover recipe, asset/right ledger, candidate/adoption/Delivery | NL-010/014 | 大图/缩略图、正文一致、rights/hash与正式 revision 关联 |
| PR-11 单一正式写/渲染链 | Agent/Skill/Adapter 不绕开工程治理 | ProjectCoordinator, OpenFilm, NativeRenderer | NL-003/007/009/010/013 | route 负向用例、Coordinator commit 与 native reopen/QC |
| PR-12 集中验收 | 用户不被拆成小审片，最后集中看完整体验 | NL014 review pack, evidence index | NL-014 | 完整用户操作清单、路径、媒体证据、人工决定 |
| PR-13 一般规模能力 | 大型素材集和 100+ 镜头性能可测 | Task/ResourceScheduler、Renderer、monitoring | NL-012 | V2 benchmark; 本次未运行仍标 NOT_RUN |

## 差异分类

- **已有底座：** 个人 V1 真实工作流、OpenFilm/Coordinator/NativeRenderer、brief/task/scene 的受限路径、工作流顶 Bar 与 System health 显示等；具体范围需看对应阶段回执，不推断为全功能。
- **需补齐/通用化：** VisualPlan/RecipeRegistry 的一致版本/数据结构；叙事/素材/图解三线关系；StyleProfile 与反馈锚点；完整的系统控制动作；整片层面的视觉/封面验收证据。
- **未批准/后置：** 通用100+镜性能；任意流程编辑平台；商业云/批量外部生成；新增 renderer/timeline/job database；AI 自动发布。

正式执行票必须把本表相关 PR 项展开到具体源文件、输入输出、测试 id、命令和结果。仅有本追踪表不构成 implementation pass。

## 初验后验证路径

对照 [同段比较操作](03_EXPERIENCE_SPEC.md) 与 [创作质量回归](06_ACCEPTANCE_PLAN.md)。PR-02 从 C02 原话到 C04 送读参数与 C09 恢复摘要，对照同稿与第二句。PR-03 从 C04 素材区间到 C06 镜头，对照实际画面和权利。PR-04 从 C05 数据与解释意图到 C06 编译、C07 校验、C08 采用和 C11 导出。共用 C12 时间码与 C10 同版工程，交付时保留输入摘要、修订、输出及未运行原因。独立动效测试和服务投递回执都不证明实片已采用。
