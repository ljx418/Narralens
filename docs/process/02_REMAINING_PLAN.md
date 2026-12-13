> **当前主线：NL‑010 至 NL‑014 滚动技术收口。** NL‑009 技术验收已完成、其人工体验并入 NL‑014；NL‑010 至 NL‑013 逐段技术验收与独审，NL‑014 封板前一次集中人验。当前不要求用户逐阶段或逐图验收。六章验证片的视频内容、素材贴合、旁白、字幕、图解/动效与局部可编辑质量仍属 V1 目标；当前存在的风格、图例和章节组织差距必须在集中验收中如实呈现，未达到 V1 门槛前不得宣布 V1 全面验收通过。

> **当前状态：个人创作工作流基线已由 NL‑007 有意见通过；NL‑010 至 NL‑014 的集中技术收口与最终 V1 综合验收尚未完成。** NL‑007 双主题验证已完成，用户结论为「有意见通过，意见可以后置」。既有审片意见不等于六章验证片所有 V1 质量目标已满足；风格、图例和章节组织差距仍需在集中验收包中列明，未达到 V1 门槛前不宣布全面验收通过。[NL‑007 人验回执](../execution/nl-007-personal-v1/acceptance/HUMAN_REVIEW_RECEIPT.json) · [工作状态](00_CURRENT_STATE.json)

> **2026-12-05 历史交付**　r8 六章正式成片集中审片为有意见通过。可读性和信息密度已满足本次交付，图表条理性、全片整体设计和图表精致度列为后续视觉改进项。下一阶段以 NL-006 工作台真实审改体验为门槛。[审片回执](../execution/nl-005-full-film-continuation/art-rollout-run-01/formal/human-review-receipt.json)。下方开工状态为历史记录。

> 2026-12-05 实际进展更正：六章导演表、32个可编辑图解、research接线、完整baseline导出/重开、5处图解时序及12个背景引用修改、r7正式采用均已完成。新版21:43正式MP4已真实ready并owner下载（SHA2938c748…bb174），独立完整QC正在执行；最终r7重开、动态媒体独审、集中HTML和人审待完成。下文工时为开工前预算，不能再次全额算作剩余。当前状态以NL005/PROGRESS.json的current_summary及真实回执为准。

# Narralens 统一项目计划：全片回到主线

2026-12-04用户已明确选择：用现有约21分钟六章研究内容验证全片升级，不视为最终发布题材。真实确认与实施细节见[NL-005全片接续](../execution/nl-005-full-film-continuation/PLAN_AND_GAP.md)。83秒样本四项接受仍有效，不等于新版六章全片交付。本轮只修计划和盘点，未改变生产代码或启动渲染。

## 完整大纲（仍只有NL-001..014）

|编号|目标|当前事实与主要剩余|
|---|---|---|
|NL-001|聊天总结入口 Skill|已有真实网页聊天交接包，NL‑007 的第二主题沿用原入口|
|NL-002|导入与归一化|第二主题真实导入、幂等重放和读回已验证|
|NL-003|同一生产底座|六章主片和第二主题短片均走既有生产链，NL‑007 另验证了采用、重开和再导出|
|NL-004|文案/图解/声音质量基线|三个Recipe及83秒质量样本已验；成熟上游仅选中子集，艺术与全片应用并入NL005|
|NL-005|约21分钟六章完整片升级|r8 六章成片已交付，人验有意见通过|
|NL-006|工作台可见状态与审改|r8 到 r9 正式再导出，四项人验均通过。视觉样式意见进入 NL‑007 独立候选|
|NL-007|跨主题与个人V1交付|第二份真实聊天包已走同一入口，完成约 152 秒全片、局部审改、两版正式导出与重开验证。集中人验有意见通过|
|NL-008（V2）|复杂候选与工作流编辑/固化|有意见通过；路线选择、保存、修订与跨聊天复用已交付。视觉与章节意见后置|
|NL-009（V2）|多驱动与模型/服务状态|首轮双驱动、实际中断恢复交付、工作台状态和运行版本绑定已通过独审，人工验收合并至 NL‑014。多机接管、通用并发队列和资源池仍待后续范围核定|
|NL-010（V2）|更多素材/声音/生成服务及封面包装|R4 剩余范围已技术关闭：R4 回执 `stage_closed=true`、`remaining=[]`、独立技术复核 B0/M0/m1 PASS；人工验收仍为 `false` 并集中到 NL‑014。79 秒交付保留。project-plan 已记录技术关闭与集中人验延期；不重开封面实现。|
|NL-011（V2）|通用队列与完整恢复治理|R13 mutation 与 tool.version 关库重开仅为窄范围 PASS，不关闭 NL-011/H5。R3 独审 NOT PASS（B0/M1/m0）。R4 round 2 已交付（strict 0 drift；frozen 0 未声明漂移，但有 25 项声明式 supersession），MAIN 尚未接受该冻结规则，R4 仍 NOT_READY/NOT_PASS、未冻结/未独审。R5 R2 候选已由 MAIN 冻结并完成候选级独立复核 PASS（B0/M0/m0）；NL-011 readiness 仍 NOT_READY/NOT_PASS：12 个 OPEN 保留，tool.version 实际身份/执行期 consumer 缺失，Route B 20 个操作槽与 5 个备份均 NOT_RUN，H5 NO-GO/未授权。历史扫描和局部测试不升格为阶段通过。|
|NL-012（V2）|通用长片、100+ 独立镜头规模与性能矩阵|用户批准此通用规模/性能范围由 V3 迁入 V2；不改变 NL‑005 中所选六章片的 V1 内容和画面质量目标。历史盘点仍为 47/103 候选、16 段覆盖空洞、语义适配闭环 0/47、性能矩阵 0/7；既有成片不等于 NL‑012 通过。所有候选/权利/下载计划及未执行事实原样保留；C2/C4 下载与 100+ 镜性能运行未获本轮授权。|
|NL-013（V3）|个人风格与高级精修能力|R7 仅历史包完整性。ClaudeCode 已完成授权续接，R2 全矩阵候选 NOT_PASS：S-02/03/05 FAIL、S-04 OPEN；候选虽自报 S-06…S-09 PASS，MAIN 发现 8 个未列入 SHA256SUMS 的 pyc 文件且冻结时间戳晚于审计时钟，不接受文件闭包自报。当前还缺上游语义/权威裁决；候选原件与历史失败证据只读保留。按候选自身规则未请求独审；来源修订/授权裁定并以全新候选通过完整 S-01…S-09 前，不编后继计划、不启动 T-A2/Host。见 [MAIN 审计 R2](NL013_MATRIX_FULL_REBUILD_MAIN_AUDIT_R2.md)。|
|NL-014（V3）|统一范围对账与封板前集中验收|当前 HTML 验收稿过期，不可发人验。须先复核/更新 `03_Architecture.md`、代码地图与 Draw.io，使它们准确区分当前 OpenFilm/Host/Coordinator/NativeRenderer 实现和未完成目标架构；随后独立复核，再汇总 NL‑010 至 NL‑013 实际门状态、未覆盖范围、成片/媒体/VTT/工程重开证据、Windows 可达路径和限制，经集中技术复核后一次性交用户。用户未签收前不宣布阶段封板通过。|

NL-011 后续闭包参考：[编译器 API runtime graph 扫描脚本](NL011_RUNTIME_GRAPH_SCAN_MAIN_R1.mjs)、[本次扫描结果](NL011_RUNTIME_GRAPH_DISCOVERY_MAIN_R1.json)与[MAIN 范围裁定](NL011_RUNTIME_GRAPH_DISPOSITION_MAIN_R1.md)。该观察从实际 Host driver 解析到 314 个本地 runtime-reachable 节点、1,401 条 runtime 边、644 条 type-only 边、22 个外部 specifier，并标出 9 个非字面量动态导入点。它用于扩大依赖候选发现，不是 normative source-lock；不得把 314 节点直接等同必须锁定集合。R9 仍 NOT PASS（B1/M1），H5 仍 NO-GO/NOT_RUN。

## 当前执行顺序与阶段门（2026-12-13）

1. **NL‑010 已技术关闭**，不重开封面实现；R4 技术回执仍保留 `human_acceptance=false`，NL‑014 再集中审片。
2. **计划与版本范围对齐**：NL‑012 通用规模/性能已按路线 B 归 V2；保留 NL 编号和历史 47/103、16 段、0/47、0/7 及未执行状态。六章 V1 验证片的内容、素材贴合、旁白、字幕、图解/动效与局部编辑质量仍是 V1 目标。状态变化与跨工作树证据边界见 [状态对账](18_CROSS_WORKTREE_STATUS_RECONCILIATION_20261213.md)。
3. **NL‑011 / NL‑013 门**：NL‑011 仅 R13 mutation 子项窄范围 PASS（B0/M0/m0、82 个去重 ID）；R11 H5 readiness 结论仍未通过/未运行。尚无整合后的阶段候选通过独审并被 MAIN 接受；H5 为 NO-GO/NOT_RUN，不运行 PLAN、runtime freeze、EXECUTE 或 H5。NL‑013 R8 实施计划仍 NOT PASS（B1/M0/m0）；R6 候选独审 NOT PASS（B0/M1/m1）。R6R1 两项修复已通过独立复核（B0/M0/m0），但只关闭窄修复票，不等于完整矩阵门或 NL‑013 通过。新增 [MAIN 拓扑再对齐 R1](NL013_MAIN_R6_TOPOLOGY_RECONCILIATION_R1.md)（SHA-256 `3f2769f2f2d49e381460b8d90f0969c3d027bb65b44ac6844e19c11b5a664e71`）明确：R6 连续路径只能视为 MAIN 候选解释，不能覆盖 Matrix B R2 原始跳边与 §10 汇总结论的矛盾；R7 候选的 S-02 partial 只通过可达性/无环/终端结构检查；guard 未编译，完整 S-02 仍 OPEN。后续新候选须分别保留原始边、MAIN 推导边、冲突汇总结论及 guard 未编译状态，再做完整 S-01…S-09 映射、独立复核与 MAIN 接受；不追溯豁免、不写后继实施计划、不启动 T-A2/Host。旧候选与复核原件保留。
4. **NL‑012** 的 100+镜规模、通用长片与性能矩阵现归 V2，非 NL‑014 前置执行项。历史 47/103、16段、0/47、0/7 保留为当前证据坐标；C2/C4 下载及重型性能任务仍未授权。六章验证片的内容质量不得后置到 V2。
5. **NL‑014** 仅在 NL‑011 与 NL‑013 状态稳定后重建集中验收包：按当前代码重绘并独审架构图和代码地图；核对 HTML、媒体/VTT/rights/工程重开证据、Windows 路径和每个场景的实际操作/结果/限制；技术独审 PASS 后才交用户集中验收。保留 `human_acceptance=false`，不代签。

实施默认MAIN + 一个长期ClaudeCode写入窗。只有写入闭包、验证和资源真正隔离时才增开第二写入窗。NL‑013 Matrix A/B/C的并行分写已发生，本轮改由MAIN合并成一个候选，不再继续按矩阵拆Agent。完整派发上限与429规则见[并行交付流程 v2](13_PARALLEL_CREATIVE_DELIVERY_SPEC.md)。

## 功能收口与集中质量提升

按 NL‑009 至 NL‑014 的原编号推进。NL‑012 的通用长片、100+独立镜头规模与性能矩阵现属 V2；NL‑013 风格与局部精修按现有冻结门序继续。六章 V1 验证片的真实内容与画面质量仍须在 V1 范围内达到计划目标。各阶段留存技术证据与独审，NL‑014 封板前一次集中人工验收。串行运行渲染与故障恢复，仅在写入、依赖和资源互不冲突时并行文档工作。

功能收口后，用同一份多章节基线一次制定质量提升计划。范围包含镜头与素材表达、全片视觉风格、图例绘制与动效、叙事与章节组织。沿用统一编号和现有候选、复核、受控采用流程。质量意见保留到该计划，不重开 NL‑008 人验，也不把单图打磨设成 NL‑009 出门条件。

## NL‑008 建议切入范围

现有 `FixedWorkflowService` 和 `execution-profile.ts` 能运行固定模板并读回审阅、授权和交付状态。先复用 [工作流 MCP 合同](../agent-driven-v1/implementation-design/08_WORKFLOW_MCP_CONTRACT.md)，对照实际注册的能力，冻结一条可编辑、可校验、可发布并可在另一项目复用的路线。首轮沿用 Agent 前期选案和工作台集中确认，优先交付两种可比较的路线、一份可复用方案及清晰的变更范围。活跃运行的通用改图和可视化图编辑器可在本阶段根据真实使用价值再定范围。

集中验收建议使用一个新聊天包。由用户选方案并保存，修改一个受控参数，查看差异后保存新版本。用相同入口在另一项目复用，实际运行到完整短片并重开。检查已发布旧版本、在途运行和 V1 冻结交付均能读回，且用户全程无需填写内部 ID。负例至少覆盖未知能力、依赖缺失或成环、陈旧版本冲突、发布后未获得运行授权。

### 历史实施状态快照（NL-011 R3/R4 阶段；已由文末 17:12 状态覆盖）

NL-011 R2 候选已由 MAIN 冻结并完成未参与者独立复核；结论 **NOT PASS（B0/M3/m1）**，仅针对候选交付质量。R2 包、冻结收据和独审记录均保留，不回写。R2 发现包括 tool.version 的 OPEN 阻断条件写反、verification/direct-test 双向语义关系不闭合、严格冻结校验未 fail-closed，以及命令输入 SHA 绑定不足。独审证据及精确路径见 [NL-011 R2 MAIN 状态](NL011_R2_MAIN_STATUS_UPDATE_R1.md)。ClaudeCode 已交付隔离 R3 定点修复候选；MAIN 重跑 strict/frozen、命令绑定、M01–M04 回归和历史归档清单均 exit 0。曾发现摘要 §0 与 §5 的计数分别为 30/28，已由同一 ClaudeCode 窗口更正并添加两条防复发回归；新捕获 `R3-31…R3-37` 全部 exit 0。MAIN 已冻结 R3 候选，随后独立复核结论 **NOT PASS（B0/M1/m0）**：完整性校验 S7 可能漏过未登记目录符号链接。复核详见 [R3 独立复核 R1](NL011_READINESS_CLOSURE_CANDIDATE_R3_INDEPENDENT_REVIEW_R1.md)。R3 冻结原件保留；同一 ClaudeCode 窗口正在建立隔离 R4 修复候选，修复/回归/冻结/复审均未完成。NL-011 仍 NOT_READY / NOT_PASS，H5 仍 NO-GO/NOT_RUN/未授权。

本段是较早状态快照。最新执行状态见下方增量：NL-011 R4 与 NL-013 并行是当时的历史状态；后续状态见本文件末尾 17:00 更新。

## 已走过的实施顺序

1. **NL-005 技术基线。** r7 六章 21:43 已正式导出，39,095 帧独立解码通过。保留原视频、截图和历史失败证据。原生重开及既有证据缺口按实际回执收尾。
2. **NL-005 艺术候选。** 先做原创机制插画与实拍混合，再做比较与趋势，形成约 60–90 秒连续对照。比较和趋势沿现有 ztd/DataMagic，机制使用可编辑矢量源。按两秒首视、1080p 与缩小播放、静音理解、带声节拍及跨镜一致性淘汰候选。选型和退回条件分别见 [开源选型](../execution/nl-005-full-film-continuation/VISUAL_OPEN_SOURCE_SELECTION.md) 与 [审美验收](../execution/nl-005-full-film-continuation/VISUAL_ART_ACCEPTANCE.md)。
3. **NL-005 配方复用及六章交付。** 合格做法回填现有 Explainer Skill，用不同题材的一段先验证迁移。六章只改质量缺陷段。经原 Coordinator 采用，NativeRenderer 输出一次新版整片，核对音画、重开和证据，附实际对照片段、中文 HTML 与 Windows 路径，进入一次集中人审。
4. **NL-006 工作台。** 可并行验证已有工作台。用一条真实修改走选镜、候选、采用、重开、再导出的完整体验。
5. **NL-007 个人 V1。** 用第二个真实聊天主题制作完整 60–180 秒视频，验正常桌面冷启动与审改交付。NL-008～014 仍按 V2/V3 排期。

此前“两条候选制作线并行”属于NL‑005历史执行，不作为NL‑010至NL‑014默认窗口数。当前按并行交付流程v2，以一个长期实施窗串行完成成组票；仅路径、依赖、验收及资源均可隔离时才开第二条写入线。NL‑005工时为历史预算，不代表当前剩余工期。

## 图解与动效必须一起交付

按每章论证安排关键解释段落，内部先评估约18–30段，数量随内容调整。优先共同标尺/差值揭示、趋势/结构、因果流向/瓶颈、同对象条件对照；不能只是增加色块或图标入场。主叙事对象、辅助图标、真实视频与必要概念插画分工，跨章保持对象身份和艺术方向。

先用固定DataMagic配方、ztd/现有数据图、Archify/概念方法与Excalidraw等已有源；必要Comfy辅助候选，不让生成模型画数字/坐标/准确标签。最多两项确有必要的新动效原语，复用原Compiler和frame(t)。不重写图库、安装整套重叠系统或新造渲染器。

## 分工与效率

MAIN Codex负责总计划、合同、资源编排、共享集成与阶段验收。ClaudeCode长期实施窗成组完成研究、实现、自测和证据整理。候选冻结后由未参与者集中独审；不按阶段微票逐项开窗，也不把逐图微审变成主交付。当前派发门槛、窗口上限与429处理见[并行交付流程](13_PARALLEL_CREATIVE_DELIVERY_SPEC.md)。

同一质量主题最多两轮内部修正，未收敛则先找作者计划/上游组件/编译接缝原因，不继续给旧短样加装饰。功能无关不重跑历史全仓；改动相关检查＋冻结候选整合门即可。源级复用不等于编码级局部缓存，未验证能力保持明示。

重型2GiB/2CPU树预算与paging授权保持，不干预共享服务；实际视频/浏览器结束即清自有进程。原83秒和旧21分钟素材/声音/证据继续保留。

### 历史并行执行状态（2026-12-13 16:12 Asia/Shanghai；已由下方 17:00 状态覆盖）

- **NL-011：**R3 独审 NOT PASS（B0/M1/m0），原件保留。R4 round 2 已交付，strict 98 项/0 drift；frozen 0 未声明漂移，但有 25 项声明式 supersession。MAIN 尚未接受该机制，R4 不冻结/不独审。R5 完整 readiness 已按 MAIN R1 票派发；内容包括精确 SHA、关系闭包、tool.version/H5 门和 Route B 五组共 20 个唯一计划命令槽及三联路径，Route B 实际全部 NOT_RUN。H5 仍 NO-GO/NOT_RUN/未授权。
- **NL-013：**R7 只具部分验证，完整矩阵门未通过。MAIN R1 全矩阵重建票已落盘；另一 ClaudeCode 窗口在新隔离候选目录按完整 S-01…S-09 重建。R7 和所有历史候选只读保留；未独审前不编后继实施计划、不启动 T-A2/Host。
- **NL-012 / NL-014：**通用长片、100+镜头和性能范围仍属 V2 且 NOT_RUN；六章片 V1 内容质量义务不后移。NL-014 HTML 仍过期，待 NL-011、NL-013 稳定后刷新并独审；`human_acceptance=false`。
- **协作：**NL-011 R5 与 NL-013 矩阵重建使用不重叠候选目录，允许并行；R4 仅作为历史输入只读保留。最多两条写入线；不提交、不推送，不做网络下载、Host 写入、GPU/媒体渲染、H5 或未经授权的 Route B 实际变异/恢复。


### 历史执行状态（2026-12-13 17:12 Asia/Shanghai；ClaudeCode 429 停止时；现已按用户授权续接）

- **NL-011：**R5 R2 候选由 MAIN 冻结并经未参与者候选范围复核 PASS（B0/M0/m0）。这不是 readiness/H5 通过：12 个 OPEN 保留，`tool.version` 的真实 renderer 身份和执行期 verdict consumer 缺失；Route B 20 个操作槽及 5 个备份均 NOT_RUN；H5 仍 NO-GO/NOT_RUN/未授权。证据：[MAIN 冻结与处置](NL011_R5_R2_MAIN_FREEZE_AND_DISPOSITION_R1.md)、[独立复核](NL011_R5_R2_INDEPENDENT_REVIEW_R1.md)。
- **NL-013：**R1/R2 根因复盘和 MAIN 处置已完成。当前全矩阵候选 `docs/execution/nl-014-consolidated-acceptance/NL013_MATRIX_FULL_REBUILD_CANDIDATE_R1_20261213/` 的 `matrix-source.json` SHA 为 `64c14b37d889d174b45a70c0fd3fbbbf82b73a1c3bfacdef755f8af4066159a0`；`validation/gate-report.json` SHA `10319e9705261e01107cd0048175f853e295be10984b55562f9457fac7ec5dad` 绑定旧源 SHA `de098764f2c5615b3c2b30aa19331413cc5ee47d34e0e303391fd9a8f306d9e3`，故不能作为当前源的有效门证据。该报告为 NOT_PASS（S-02 FAIL、S-03 FAIL/OPEN）；候选无当前冻结/独审。作者 dispatch `ctx_624b58ce73ef` 因 ClaudeCode 429 已停止。不得自动重试、改派或由 MAIN 接手实现；等用户明确授权后再恢复。
- **NL-012 / NL-014：**通用 100+ 镜头与性能矩阵迁 V2；六章 V1 内容质量责任保留。NL-014 包仍过期，需等技术门稳定后刷新并独审；`human_acceptance=false`。
- **执行边界：**未运行 H5、PLAN、Route B、runtime freeze、EXECUTE、Host 或 T-A2；不提交/推送、不 reset/clean/stash。


### 当前执行状态（2026-12-13 18:04 Asia/Shanghai；用户授权后续接）

- **NL-011：**R5 R2 候选冻结、候选范围独审 PASS（B0/M0/m0）；readiness 仍 NOT_PASS，12 个 OPEN、tool.version 执行期身份/consumer 缺失，Route B NOT_RUN，H5 NO-GO/未授权。
- **NL-013：**旧 R1 候选和 stale gate-report 原样保留。用户确认额度恢复并授权续接原 task `task_f6b7bf3aa715`；新 dispatch `ctx_2e6b3c3a1b61` 已于同一 Run、原工作区启动可见 ClaudeCode（terminal `term_fb4df286-a793-4cd2-a63a-3040851e8fa0`）。执行仍受 MAIN R1 冻结票限制：新唯一隔离候选、全 S-01…S-09、报告必须绑定当前源 SHA；MAIN 审核前不冻结/独审、不进入 T-A2/Host。
- **NL-012 / NL-014：**通用规模/性能留在 V2；六章 V1 质量不迁移。NL-014 包仍过期，`human_acceptance=false`。
- **执行边界：**重试遇 429 即停止报告；不提交/推送、不 reset/clean/stash；未授权的 H5、Route B、Host、T-A2、网络、GPU 和媒体任务不运行。


### 最新执行状态（2026-12-13 18:40 Asia/Shanghai；覆盖此前 NL-013 dispatch 状态）

- **NL-013：**ClaudeCode 已完成原 Task 授权续接，交付隔离候选 R2，overall NOT_PASS。S-01 PASS、S-02 FAIL、S-03 FAIL、S-04 OPEN、S-05 FAIL、S-06…S-09 候选自报 PASS。MAIN 发现 `SHA256SUMS.txt` 的 84 项未覆盖目录中 8 个 `__pycache__/*.pyc` 文件；且 `FREEZE_STATE.json` 记录 `12:00Z`，晚于 MAIN 审计时 `10:38Z`。故不接受 S-09/冻结闭包自报，候选仍 NOT_PASS。原件只读保留，见 [MAIN 审计 R2](NL013_MATRIX_FULL_REBUILD_MAIN_AUDIT_R2.md)。
- **独立复核：**不发起。候选自身冻结规则将所有门 PASS 和输入绑定作为请求条件；当前门有 FAIL/OPEN，且文件闭包不成立。上游来源权威修订或有权 MAIN 语义裁决是前置条件，不能由作者或验证脚本猜补。
- **禁止推进项：**NL-013 后继实施计划、T-A2、Host 写入继续禁止；NL-011 readiness/H5 仍 NOT_PASS/NO-GO；NL-012 通用规模/性能仍属 V2；NL-014 包过期，`human_acceptance=false`。
