<!-- UNIFIED-NL-20261202 -->
> **唯一开发编号已整改**：以[NL顺序编号规范](../../process/14_PROJECT_NUMBERING_SPEC.md)和`docs/process/project-plan.json`为准。V1剩余为NL-001..007，当前NL-001；旧IT/M/Wave/PROC仅历史别名，禁止据其新派工。此前“沿用17个IT作为当前编号”已由用户本次要求覆盖；需求/合同/case及封存证据编号不改。

<!-- CHAT-TO-VIDEO-20261202 -->
> **2026-12-02 当前执行口径**：以[聊天交接到视频三节点主计划](../../execution/chat-to-video-v1/PLAN.md)及 `docs/process/project-plan.json` 的 `chat_to_video_delivery` 为准。
> V1主线：网页聊天AI使用自包含Skill总结对话 → 用户交回结构化内容 → MAIN自动制作 → 工作台审片修改再导出。沿用17个IT编号、A-EXIT和已有工程；旧底座不重做。
> 下文为原范围/原排程参考，不再据其中旧“仅文档/429未恢复/人工录音必需/固定旧工期/全部框架前置”启动任务。历史PASS/FAIL及未完范围保留，后置不等于通过。当前返修独审、新声音与真实新入口验收仍未完成。
> 本轮只修订文档；不启动窗口、服务、模型、产品编码或付费任务。

> 2026-11-23 最新范围：PRD v1.4 / docs/process/09_VERSION_SCOPE.md优先。V1为个人60–180秒创作、审片修改、再导出与重复制作；V2效率/服务完善；V3长片/风格/通用产品。旧完整V1/全部矩阵文字为历史范围，不作新V1全量前置；旧Gate不改签。仅文档，429未恢复。

> 2026-11-23统一编号：仅原17个IT-*工作包；AD-S为阶段、AD-T为验收；PROC-0/R6等为包内技术标识。OF讨论别名退为历史；唯一主计划docs/process/project-plan.json，完整旧Gate不删除。

> 2026-11-23排序与状态更新：以PRD v1.3及[大纲驱动首片计划](../../outline-first-v1/02_DEVELOPMENT_ACCEPTANCE.md)为当前目标。下载、配音及Comfy一图一视频必要子集前移首片；旧A/B/C、IT/AD-T及全部V1承诺保留，不能整体提前关闭旧B。已存在源码与新设计见[真实差距](../../outline-first-v1/01_TARGET_ARCHITECTURE.md)，不要把下文旧PLANNED/待新增当最新实现结论。仅文档，不解除429停工。

> **当前版本范围覆盖（NL-012 裁决，2026-12-12；优先于本文历史细分门槛）**：通用 10–15 分钟/100+ 镜头母工程的规模样本，以及 AD-T24 四类操作各 100 个样本的性能矩阵，均归 NL-012/V2，不构成 V1 出门条件。AD-T21 中的规模压力样本移至 V2；制作、编辑、局部修改、重开和再导出的能力仍须在 NL-005 选定的约 21 分钟六章验证片上达到 V1 目标。保留 AD-T21、AD-T24、IT-C02 原编号和历史定义，不得把迁移记作通过或删掉旧证据。权威状态见 [`NL012_VERSION_SCOPE_DECISION_20261212.md`](../../process/NL012_VERSION_SCOPE_DECISION_20261212.md) 与 [`project-plan.json`](../../process/project-plan.json)。

# R4目标驱动的V1实施文档包

日期：2026-11-09。当前阶段：**文档开发/审查**。产品代码不开发，生产实现NOT_RELEASED。R4原型人工批准与冻结保持；本包是对已认可目标的实施设计候选，不能自动变成代码开工授权。

## 阅读与人类审核顺序

1. `review.html`：中文可视审查入口；逐页查看8页GAP与全部详细文档。
2. `Narralens-V1-R4-实施与验收-GAP.drawio`：可在diagrams.net打开编辑的8页中文源文件；同内容SVG在pages/。
3. `01_ARCHITECTURE_AND_GAP.md`：L0主链、22个L1实体的实际/拟定路径、状态、关系与owner。
4. `02_CONTRACTS_AND_RECOVERY.md`：producer/consumer/注册分离、数据权威、关键字段、状态/恢复、CP冻结与导出原子性。
5. `03_DELIVERY_PLAN.md`：准备轮+A/B/C、17包DoD、里程碑、团队流程与编码约束。
6. `04_ACCEPTANCE_SCENARIOS.md`：35个既有AD-T族的用户场景/操作/阈值；R4门、T20-A..H导出故障矩阵与人验脚本。
7. `05_RISKS_AND_DECISIONS.md`：12项风险、约束/待冻结事项、回退与声明边界。
8. `target-l1.architecture.html`：Archify生成的可信批准→提交边界L1图，独立于GAP总览。图箭头不是提前消费批准；消费与最终commit须同DB事务。
9. `reviews/`：源码现状、合同基线、最终体验/验收三个独立上下文审视与返修复核。它们不是代码外审或业务验收。

体验交流后的增补：`07_EXPERIENCE_SPEC.md`详列阶段交互、节点弹窗、样片/首章/稳定授权、章节审阅和自动服务准备；`08_WORKFLOW_MCP_CONTRACT.md`定义模板/运行版本、MCP能力边界、运行中修改和EX-01..23验收子case。用户已确认其核心方向；新增精确字段/工具名仍是待CP核验的设计，不声称已注册。8页总体架构保持，不新增V1流程编辑器。

## 当前代码事实

观察HEAD为fd3021c336387b4c6405b3db08abaafa81c842ff；保留用户已有dirty文档。已有migration/materialize/impact/adoption/history/Job/journal/snapshot生产接缝。普通Vite入口仍是旧演示；Gateway注入的M5真实存在但还未符合R4。两引擎adapter的render尚未开放；生产Agent/MCP、新建一般项目、R4增量UI、通用资源池/真实AI媒体/完整交付仍待实现。

“已有”仅表示源码接缝，不表示本轮重跑业务验收。产品开发中模块0。现有源码证据见current-code-audit；拟定路径均显式标注，不能将docs候选schema/SQL当生产API。

## 这次不发生的事情

不修改src/contracts根生产文件、server、产品UI或数据库；不执行迁移/服务/GPU/provider/真实媒体任务，不读J盘，不发实现release，不提交/合并/push用户工作。文档图表生成、验证与Headless截图属于文档产物操作，不计产品开发或业务验收。

## 设计与证据的三条界限

- R4体验HUMAN_APPROVED；12个真实产品体验case仍NOT_RUN。
- Archify `deliver`的9项检查与SHA证明产物一致性，不证明业务或人类审美。原生visual-check因WSL内无Chrome为skipped；Windows Headless CDP补充记录不修改该结果。实际视觉审视另记。
- 一份L0草图未通过Archify标签间距门，按Skill两轮无改善后停止，记录在archify-l0-rejected.md；未交付失败HTML。最终L0为GAP第3页/SVG镜像，Archify最终合格图为独立L1。

## 下一门槛

先审核架构风险、规格覆盖和阶段出门方向，闭环本包意见，再完成对应CP-A0精确schema/TS/DDL/注册/向量/实际命令与兼容探针设计。只有用户明确批准产品实现、MAIN汇报实际Agent分配并发放ReleaseAssignment后，才可进行A。不得把本轮文档通过扩大为所有未来合同冻结或V1完成。

旧根文档的原字节归档于`../history/pre-r4-implementation-design/manifest.json`；旧S0/R2/R4冻结文件与历史Gate不改写。后续方案须保持原PRD的13P0、6P1、6NFR、21体验及原长片/章节承诺。

## 首轮精确准备包已另行落盘

本文件前述“下一门槛”是当时状态；最新A候选为`../cp-a0/00_READ_FIRST.md`，综合页面为`../final-review/index.html`。最终Archify L0已通过9/9，源与交付在final-review/l0.architecture.*；前述未通过的草图保留历史，不作交付图。L1及8页GAP保持原字节。实际生产实现/客户端/媒体/人验仍NOT_RUN，不以这次文档完成取代实施授权。
