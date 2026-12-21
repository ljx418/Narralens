> NL-014 功能有意见通过，旧 Goal 保持暂停。Codex 已接回 V4 总控。V4 美食 93.7 秒、旅行 186.2 秒已获用户工程化验收，顺序与内容基本满足诉求。NL-022 工程验收通过。实际交互、剪前筛选体验与创作心流引导未签收，V5 完成后逐轮验收和优化。V5 在 NL-021 后集中提升作品质量。 [路线](05_IMPLEMENTATION_ROADMAP.md)


# Narralens 创作系统顶层设计资产包

**状态：** 用户已批准以 `docs/review-drafts/nl-creative-top-level-design-alignment/review.html` 的五项推荐选择为统一设计方向；本资产包将该方向展开为可追踪的 PRD、架构、体验、视觉、实施、验收与 Agent 规则。它定义未来开发基线，不替代当前 NL 阶段状态与既有技术门，也不自动授权未批准的 Host 写入、下载、GPU、H5、付费或用户验收。

**设计版本：** `NARRALENS-DESIGN-2026-12-21-R4`　**项目任务编号：** 继续使用唯一的 `NL-001…NL-029`，不新增并行编号序列。

## 归档 · V3 六章精修与集中验收

六章修订 4 功能初验通过。NL-014 功能有意见通过，旧 Goal 已停。[声音接力](DRAQIVA-VOICE-HANDOFF.md) 与 [风格复用](VISUAL-STYLE-REUSE.md) 并行。总览按 C04 与 C05/C06 展示实际缺口。

## 进行中 · V4 · 编导与风格化剪辑

[代码复用与组件契约](OPENMONTAGE.md) · [业务操作 Skill](../../../skills/narralens/SKILL.md) · [NL-015 至 NL-021](05_IMPLEMENTATION_ROADMAP.md)。[多方案与参考创作](V4_DIRECTION.md) · [OpenMontage 出门条件](06_ACCEPTANCE_PLAN.md#parity)。

## V5 · NL-022 至 NL-029

[作品质量持续迭代](05_IMPLEMENTATION_ROADMAP.md) · [创作目标与审片入口](development-overview.html#quality-v5)

## 本包文件

| 文件 | 用途 |
|---|---|
| [01_PRD.md](01_PRD.md) | 用户、目标体验、内容输入、视频规格、非目标与质量要求 |
| [02_TARGET_ARCHITECTURE.md](02_TARGET_ARCHITECTURE.md) | 当前实现事实、目标代码实体、边界、依赖、架构风险与迁移原则 |
| [architecture.json](architecture.json) / [architecture.html](architecture.html) | Archify 系统级目标架构图 |
| [architecture-components.json](architecture-components.json) / [architecture-components.html](architecture-components.html) | Archify 部件级当前 checkout 图；组件状态、阻塞编号与 Agent 责任标签嵌入总控页面 |
| [architecture-components.visual-check.json](architecture-components.visual-check.json) | Archify 自动浏览器检查回执；当前 Chrome/Chromium 不可用，状态为 skipped |
| [architecture.visual-check.json](architecture.visual-check.json) | Archify 浏览器检查回执；当前 Chrome 缺失，状态为 skipped/pending |
| [03_EXPERIENCE_SPEC.md](03_EXPERIENCE_SPEC.md) | Agent 对话、工作流 Bar、系统控制面板、审片与局部修改体验 |
| [04_VISUAL_STYLE_AND_COVER_SPEC.md](04_VISUAL_STYLE_AND_COVER_SPEC.md) | 混合素材视觉圣经、Recipe/Skill-Lib 路由、图解/动效和封面流程 |
| [05_IMPLEMENTATION_ROADMAP.md](05_IMPLEMENTATION_ROADMAP.md) | 完整 NL 路线、依赖、当前状态、先后顺序、粗略工作量与出门条件 |
| [06_ACCEPTANCE_PLAN.md](06_ACCEPTANCE_PLAN.md) | 每项目标的用户操作、可观察结果、证据和不通过规则 |
| [07_AGENT_WORKFLOW.md](07_AGENT_WORKFLOW.md) | MAIN、ClaudeCode、独立 Codex、研究/内容角色的协作合同 |
| [08_TRACEABILITY.md](08_TRACEABILITY.md) | PRD → 架构实体 → NL → 验收证据追踪矩阵 |
| [09_COMPONENT_DESIGN_AND_EXECUTION_MAP.md](09_COMPONENT_DESIGN_AND_EXECUTION_MAP.md) | L2 模块合同、阻塞落点、Agent 写入/计划责任及当前窗口回执快照 |
| [development-overview.html](development-overview.html) | 交互架构总览，内含阶段筛选、L0–L2 下钻、执行映射及开发详案 |
| [development-overview.drawio](development-overview.drawio) | 中文 8 页总览；第 8 页将组件拓扑、阻塞锚点、Agent 计划/实现写权与详细开发/验收计划合并为一张总控图 |

## 权威关系与状态读取

1. 本包是**未来目标体验、目标架构、视觉规则、NL 交付定义和验收方案**的统一设计来源。遇到旧文档中的目标描述与本包冲突时，后续派发应引用本包，并把需要废止/保留的旧段落记入追踪矩阵，不靠口头记忆。
2. **实时阶段状态、实际提交、测试/独审回执与用户批准**仍以 `docs/process/project-plan.json`、`docs/process/00_CURRENT_STATE.json`、阶段原始证据及用户实际签收为准。这个 HTML 不创建第二份任务数据库；状态卡是带观察日期的只读快照。
3. NL-011 readiness、NL-013 矩阵与 NL-014 集中验收仍按其原有技术门推进。文档设计完成不把 NOT PASS 变成 PASS，不改变 H5、Host、T-A2、媒体任务、人工审片权限。当前总览状态更新时间为 2026-12-17；真实阶段状态见 `docs/process/project-plan.json#current_blocker_register` 与各原始回执。
4. NL-012 通用 100+ 独立镜头和性能矩阵保留在 V2；NL-005 所选六章片的事实、章节、素材贴合、旁白、字幕、图解/动效、局部修改和重新导出仍按用户已批准的当前版本义务处理。
5. 本包不删旧候选、失败捕获、审查、PRD 历史或现有提交，不重命名 NL 编号。所有追溯链接指向原始阶段证据。
6. 视图分层：Archify 图是系统主拓扑；Draw.io Archify 部件图嵌入总控 HTML；节点标签定位阻塞与 Agent 责任。Draw.io 第 7 页提供 L2 组件细节，第 8 页将组件拓扑、阻塞覆盖、Agent 责任和开发/验收路线合并在一图内。模块状态和当前 Agent 回执只是一份有日期观察快照，不能覆盖 checkpoint。

## 冻结决策

- 视频定位为**大纲驱动、旁白为主、真实素材为主，配以结构化数据图解和少量概念视觉的研究型解释片**。
- 全片采用统一视觉圣经；不同画法由解释目的选择，不为追求数量混拼风格。默认视觉方向为「纪实数据编辑部」，历史段落可用档案拼贴，抽象关系可有限使用手绘/Stickman。
- 开源方案先盘点、许可审查和 recipe 化，再以适配器生成 OpenFilm 原生可编辑场景；不能增加第二最终渲染器、时间线、Job 数据库或正式写入口。
- 先制作同一真实段落的最多三种视觉 treatment；系统内部验证后用于集中审片，不要求创作者逐图/逐章审批。存在重大立场、素材权利、费用或高失败风险才停下询问。
- NL-010 技术关闭不重开。封面画面质量进入集中验收质量项；未有新的授权票前不执行封面重制。
- Agent 完成日常低价值制作与核验；用户集中审查完整视频、封面及少量代表性片段，不能由 Agent 代签审美或最终人工验收。

## 历史基线快照（2026-12-17）

以 `project-plan.json` 当前任务条目及 `00_CURRENT_STATE.json` 为准：NL-001…003 已有个人 V1 链路证据；NL-004 为 `ACCEPTED_WITH_NOTES`、视觉提升仍计划中；NL-005…009 已记录用户/技术有意见接受；NL-010 技术关闭且人验延期；NL-011 激活票已离线交付但 readiness OPEN、H5 NO-GO；NL-012 六章修订 4 初验通过，通用性能仍待证；NL-013 全矩阵 R2 NOT_PASS；NL-014 验收包过期、`human_acceptance=false`。逐项缺口与期望答复见 [NL-013阻塞决策包](../../process/NL013_BLOCKER_DECISION_PACKET_R1.md)。更多精确证据见 [05 实施路线](05_IMPLEMENTATION_ROADMAP.md)。

> 这是冻结后的目标设计包，不是独立代码审查结论；实现派发前，MAIN 仍需按当时真实 HEAD、实现工作树和原始证据做 source-before。若架构现状或阶段状态发生变化，只更新执行状态源和生成的概览快照，不悄悄改写已冻结目标规格。

## 总览展示与更新

打开 `development-overview.html` 进入 L0。卡片下方标明阻塞编号、Agent 角色及涉及阶段。单击卡片查看证据，双击、按 Enter 或在详情区选择“打开模块”进入 L1。模块图保留可追溯的上游与下游，展开部件进入 L2，查看数据合同、源码及治理落点。阶段选择随下钻保留，面包屑返回上一级，浏览器地址可保存当前入口。详细开发及验收计划在同一文件下方。

总览内嵌 Archify 的系统 SVG、组件源码快照和交互脚本，直接从 Windows 打开即可阅读。源码观察、阶段完成度以及 Agent 会话状态各自显示。蓝色阶段标记表示变更范围，阻塞编号汇总自组件；Writer? 表示没有核实当前会话。生产基础关系与待接通关系在部件图上分别使用实线和虚线。

维护者更新计划或图源后，在本目录运行 `python3 build-overview-map.py` 刷新嵌入内容，使用 `--check` 检查输出是否与输入一致。阶段状态来自项目计划；涉及阶段的节点由脚本中的映射维护。若资格、矩阵或验收包状态变化，先对照原始回执更新对应标记，再生成总览。
