# 09 · 组件模块、阻塞落点与 Agent 实施映射

## 当前实施入口

C02/C03 从对话摘要到个人大纲，C04/C05 处理素材与表达，C06/C11 装配、声音、导出与封面，C12 反馈和恢复。具体入口与交付见[分日任务包](05_IMPLEMENTATION_ROADMAP.md)。 沿用现有合同及 OpenMontage 网络限制，允许手动交接或已准来源。

**V5 本轮交付 · 2026-12-21**　C03/C06 见 v5_cut.py，C04 接入 city_mix.py，C05 见 motion.js，C11 见 export-candidate.ts，C12 见 v5_review.py。变更不引入正式时间线。 [证据与限制](V5_DELIVERY.md)

## 当前裁决 · 2026-12-21

NL-014 功能有意见通过，旧 Goal 保持暂停。Codex 已接回 V4 总控。V4 美食 93.7 秒、旅行 186.2 秒已获用户工程化验收，顺序与内容基本满足诉求。NL-022 工程验收通过。实际交互、剪前筛选体验与创作心流引导未签收，V5 完成后逐轮验收和优化。V5 在 NL-021 后集中提升作品质量。 用户原话“我认为NL14可以判定通过”。按已具备视频制作功能结项，创作品质后置。校时版只完成首个 1200 帧分段后停止，未出整片，未验收。保留原片与 r2。新声、跨题、封面、正式恢复和历史证据缺口未转为通过。

题材开放，真实口播后补。[编导设计](V4_DIRECTION.md) 与 [对标门槛](06_ACCEPTANCE_PLAN.md#parity) 纳入 V4。受限写入单独隔离，禁止重放 R6。 以 [实施路线](05_IMPLEMENTATION_ROADMAP.md) 和 [主计划](../../process/project-plan.json) 为准。下文旧验收要求仅作原范围记录。

## V4 目标增量

C12 本地采集，C01 读包，C04 转写，C02/C03 编导，C06 投影，C09 关联旧修订。实际局改待接通。 [生产与共创闭环](V4_DIRECTION.md#生产复用与协同创作闭环)

新增决策附件和锁定范围见 [C01–C12 输入输出](V4_DIRECTION.md#组件与状态)。新能力均为设计目标，图中沿用现有节点。

沿用 C01–C12。新增的上游桥接、片段证据、选段提案与混音映射位于原组件内部。参见 [模块合同](OPENMONTAGE.md) 与 [NL 对应表](05_IMPLEMENTATION_ROADMAP.md)。原有代码快照仅证明基线，不表示已运行新路径。

## 1 本页用途与证据边界

本页补足系统级架构之下的组件图、模块合同、当前阻塞位置和 Agent 写入/计划职责。对应总图：[Draw.io 第 7 页（组件架构）和第 8 页（阻塞与 Agent 映射）](development-overview.drawio)。

**当前主目录** 为 Narralens，迁移提交 3e09f36。旧工作树已归档，后续按实际 HEAD 核对。

**历史源码观察基线**：`Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。 本仓库总控内嵌的 Archify 部件图则以当前 checkout HEAD `5bfd7ac68990ea59b5ecb89daeaab958ed5a17a8` 为路径基线；该工作树非干净，因此本图未审查全部未提交差异，也不证明其行为。两者是不同工作树，不得拼接成同一份 HEAD。当前 checkout 中找不到的 MCP bridge、解释场景编译器、统一 Visual Skill-Lib 等节点在 Archify 图上标为规划/待证。该工作树当前有未提交文件；实现路径表使用只读代码地图 `docs/design/nl-004-realignment/CURRENT_CODE_MAP.md`（观察于 2026-12-03）及其绑定提交，不把目录中同名文件推定为当前已部署运行。新的实现票必须再次记录准确 source-before。

**当前门状态权威**：`docs/process/project-plan.json`、`docs/process/00_CURRENT_STATE.json` 和各 NL 原始回执。本页不另建状态机。阻塞状态以最新的 `project-plan.json#current_blocker_register` 与当前回执为准；Agent 会话只有当前 dispatch/receipt 才显示为运行态。历史快照保留在原始回执中，不沿用作活动状态。

状态图例：**已实现**=来源代码证明有实现；**部分/条件**=仅部分接线、opt-in 或需运行证据；**需补齐**=已规划但未形成统一代码合同；**阻塞**=当前阶段门不允许后继动作；**延后**=当前路线不实施。

## 2 组件地图与数据合同

| ID / 组件 | 代码实现锚点 | 输入 → 输出 | 状态与权威 | NL / owner |
|---|---|---|---|---|
| C01 Agent/MCP Bridge | `src/mcp/stdio-main.ts`, `mcp-server.ts`, `registry-view.ts`, `tool-schemas.ts` | Agent tool/resource 请求 → Host application port 调用与结构化响应 | 已实现；MCP 是 facade，不持有项目状态或写权限 | NL-001/002/009/010；MAIN 定合同，ticket writer 修改专属 MCP 文件 |
| C02 Brief / Creative | `src/host/creative/conversation-brief-import.ts`, `creative-service.ts`, `trusted-context.ts` | 原始 brief + 来源/用户决策 → 校验、归一化、创作 artifact/context | 已实现子集；导入不等于创作批准或工程提交 | NL-001…005；内容合同由 MAIN/内容 owner 定义 |
| C03 Fixed Workflow / Task | `execution-profile.ts`, `fixed-workflow-service.ts`, `src/host/agent-driven/created-task-application.ts`, `created-task-worker.ts`, `created-task-store.ts` | 固定 profile / artifact → 持久任务、lease、阶段结果 | 部分/条件；个人研究 profile opt-in，非任意 DAG；复用现有 PersistentJobStore | NL-003…007、NL-011；writer 仅限获批任务/worker 边界 |
| C04 Asset / Voice / Comfy adapters | `src/host/agent-driven/local-asset-registry.ts`, `src/host/assets/asset-import-service.ts`, 既有声音/Comfy 接口与 pinned workflow 证据 | 用户授权的素材/声音/workflow 请求 → candidate media、metadata、provenance | 部分；服务可用性、rights、模型参数及候选→正式采用按能力逐项核验；外部下载/付费需独立门 | NL-004/005/010/013；媒体 writer 需单独票，GPU/网络串行 |
| C05 Visual Skill-Lib / VisualPlan | `src/host/render/recipes/`, `datamagic-ranked-recipe.ts`, `explainer-chain-authoring.ts`；配方研究见 `docs/execution/nl-004-skill-lib/` | 旁白目的 + claim/source/data → versioned recipe、图层和 reveal 计划 | 部分；已有配方/适配试验，不代表统一 RecipeRegistry、StyleProfile 合同或整体风格通过 | NL-004/005/013；MAIN 冻结 schema，作者只改获批 recipe 文件 |
| C06 Scene Compiler / Native Assembler | `src/host/render/explainer-scene-compiler.ts`, `native-draft-plan.ts`, `native-draft-assembler.ts` | SceneSpec + 可验证素材/data → 受限 SVG/HTML + OpenFilm candidate draft | 已实现受限子集；不是通用图形编辑器，也不是独立最终 Renderer | NL-004/005/013；render writer 需隔离，改动需保留 OpenFilm 合同 |
| C07 Prepared Draft Gate | `src/host/agent-driven/created-draft-processor.ts`, `prepared-draft-verifier.ts`, `created-prepared-source-store.ts` | candidate + base/revision/rights/source facts → 可验证 prepared proof 或 fail-closed 拒绝 | 已实现候选验证边界；不是用户审美验收，不得跳过 | NL-003/007/010/013；作者不能自行签独立复核 |
| C08 Formal Adoption / Coordinator | `created-source-adoption-service.ts`, `src/host/projects/project-coordinator.ts`, `lock-service.ts`, `impact-service.ts` | 已验证 proof + 当前批准/锁/base → 原子受控工程写入与 revision | 已实现；`ProjectCoordinator` 是唯一正式工程写入口 | NL-003/007/009/010/013；所有正式写都必须经过此边界 |
| C09 Durable State | `persistent-job-store.ts`, `projects/revision-store.ts`, `snapshot-store.ts`, `outbox.ts`, `history/` | job/revision/snapshot/history 命令 → 持久记录、恢复与事件 | 已实现并复用；不得建立同义第二 Job DB 或影子 timeline state | NL-003/009/010/013；DB ownership 为 MAIN/Host owner |
| C10 OpenFilm Project | OpenFilm `film.html` 原生格式与 asset tree；装配证据在 `src/host/render/native-draft-assembler.ts` | prepared revision → 唯一原生项目/时间线与可编辑素材关系 | 已有生产底座；scene 内 SVG group 不保证 GUI 独立 clip 编辑 | NL-003/005/006/010/013；project source only via C08 |
| C11 Native Render / Delivery | `src/host/agent-driven/created-render-processor.ts`, `src/host/render/render-snapshot.ts`, `native-renderer.ts`, `created-delivery-http.ts` | committed snapshot → NativeRenderer → QC、media/VTT/manifest/交付引用 | 已实现正式渲染路径；只认 committed snapshot，不新增 Renderer | NL-003/005/010/012/014；重型渲染串行并限资源 |
| C12 Creator Workbench | `src/app/m5/M5Panel.tsx`, `src/app/observation/WorkflowTopBar.tsx`, `src/app/system/SystemControlPanel.tsx`, `src/host/m5/workbench-service.ts` | Host task/health/revision read models → workflow bar、服务状态、审片/修改界面 | 部分；真实任务观察存在；模型/服务控制完整闭环与全片审改体验仍需证据/完善 | NL-006/009/010/013/014；工作台修改只调用 C01/C08 的受控命令 |

## 3 关键模块合同

| 合同 | 提供方 → 使用方 | 不变量 / 错误行为 | 可验收结果 |
|---|---|---|---|
| Brief contract | C02 → C03 | 用户观点、来源事实、未核验主张、AI 建议和 unresolved decision 分字段；无批准不得自动将建议变成已确认事实 | 真实包往返读回、重复导入幂等、坏包零工程副作用 |
| Workflow/Job contract | C03 → C04/C05/C06 | 固定流程状态与持久 Job 同源；进程重启从已记录 checkpoint 恢复；未知/过期状态显示 unknown 或 failed | 状态单一、错误与重试可观察、worker 完成不被误报为已采用 |
| Candidate/Provenance contract | C04/C05/C06 → C07 | 候选记录输入 digest、recipe/model/workflow 版本、asset hash/rights、时间基准和变更范围；未知来源 fail closed | prepared verifier 在真实消费者前重建 proof；缺字段拒绝 |
| Formal adoption contract | C07 → C08 → C09/C10 | base revision、锁、impact、用户授权与 proof 必须同一提交边界验证；失败不得部分写入 | 成功时 revision 一次递增；失败状态、pointer、outbox 等无副作用或按合同收敛 |
| Render/delivery contract | C10 → C11 → C09 | 只渲染 committed snapshot；媒体、字幕、音频、时间基准、权利和 delivery hash 属于同一 revision | 冷重开工程、局部修改、再次导出；不变章节 hash 保持 |
| Workbench observation/action | C03/C08/C09 → C12; C12 → C01/C08 | C12 是读模型；“启动/预热/重试/采用”均调用受控 Host 命令并显示真实回执，不能由前端伪造运行态 | 故障/等待/成功对用户可区分；状态、impact 和最终修订读回一致 |

## 4 历史门记录 · 当前状态见项目总览与主计划

阻塞是覆盖在节点/契约上的交付门，不是另一个产品微服务。总览从 `project-plan.json#current_blocker_register` 读取下列记录；点击 L0/L1/L2 节点可查看 observed、精确 gap、impact、owner、期望答复和 unblock event。NL-013 的 D-01…D-07 完整答案字段及成本见 [决策答复规格](../../process/NL013_BLOCKER_DECISION_PACKET_R1.md)。

| Blocker ID | 架构落点 | 已观察事实 | 精确阻塞内容 | 影响与解阻条件 |
|---|---|---|---|---|
| B-NL011 | C01/C03/C07/C09/C11 | 激活票离线自验 N-GATE 9/9、账本 5/5、既有回归39/39、冻结清单15/15；不等于阶段通过。 | 候选缺 MAIN 冻结及未参与者独审；A-2 要按最新 PREP 闭包重冻；真实 renderer `tool.version` 与执行期 H5 verdict consumer 证据缺失；readiness registry 仍有12项 OPEN。 | 当前不得运行 H5/Route B/PLAN/runtime freeze/EXECUTE/Host。须同包冻结/独审、补真实身份和 consumer 正负路径证据、逐项处置 OPEN；owner 与回执字段见总览详情和 [NL-011 激活回执](../../process/V2_NL011_RUNTIME_ACTIVATION_R1/V2_NL011_RUNTIME_ACTIVATION_RECEIPT_R1.md)。 |
| B-NL013 | C03/C07/C08 | R2 MAIN 审计：S-02/S-03/S-05 FAIL，S-04 OPEN；8个 pyc 漏 SHA 清单，冻结时间晚于审计时钟。 | §5.2仅6/10成功节点可达而§10称10/10；H-END/H-STOP未分类；STOP_RECORD双 producer；16/16边无来源 guard；7 authority中5项缺stop edge且授权时间全 UNKNOWN；P分区重叠/漏分类/多失败出口。 | 禁止矩阵冻结/独审、NL-013后继计划、T-A2/Host写入。须逐项来源修订或有限有权裁决；缺证保留UNKNOWN；新候选完整验证S-01…S-09并正确封包后再复核。答案表见 [NL-013答复规格](../../process/NL013_BLOCKER_DECISION_PACKET_R1.md)。 |
| B-NL012 | C03/C04/C09/C10/C11/C12 | 六章恢复导出，暂计 102 组 | 复核独立性、来源与性能 | MAIN |
| B-NL014 | C11/C12 | 验收包过期；`human_acceptance=false`。 | 缺同 revision 工程/视频/VTT/rights/冷重开/修改再导出证据与 Windows 操作说明。 | 用户当前不能做有效的集中功能验收；技术门稳定、包刷新并经未参与者复核后才交用户签收。 |

阻塞权威来源、观察日期、完整期望答复、成本选项见 [NL-013 阻塞决策包](../../process/NL013_BLOCKER_DECISION_PACKET_R1.md) 与 `project-plan.json#current_blocker_register`。NL-011、NL-012、NL-014 的当前证据链接在总览阻塞详情中。


## 5 Agent 映射

[实时查阅总览快照](development-overview.html#agents) · [唯一分工规范](../../process/13_PARALLEL_CREATIVE_DELIVERY_SPEC.md)

MAIN 维护内部架构与来源规范。缺证的历史时间保持 UNKNOWN，新运行采集真实事件。NL-013 仅在有可复现的 V2 依赖时阻塞对应操作。V2 初验入口保留，观看缺陷立即进入整改计划。图解、文案与精修在 NL-014 全范围集中验收前验证。

## 2026-12-17 六章副本实测

C03/C04 的 quality-materials/candidate.py 生成选段，quality/shot-options.py 输出只读备选。C05/C06 的 quality/author-scenes.mts 将揭示时点绑定到原声，经 ExplainerSceneCompiler 编译。C07/C08 通过 Host 与 ProjectCoordinator 采用到隔离副本。C09/C10 保存修订 4 及检查点，C11 NativeRenderer 恢复原任务，C12 由本地审片页核对两版。独立工程修订 4，1080p、39,095 帧、448 条单行字幕、14 处图解。62 镜重建，低清曝光上界由 14,293 降至 7,304 帧。恢复导出成功。对照页 26 点、单层页 38 点通过。

[证据边界](../../execution/nl-012-long-film-performance/quality/README.md) · 逐章对照修订 4，在 NL-014 合并反馈。授权新题独立补证。核实独立机位、残留低清与来源，验证换音、锁定撤销、跨题包装及稳定性能。 本轮未开放 NL-013 写入。

## 当前增量 · 2026-12-17

C03/C04/C09 的接缝为 narration-candidate.ts → draqiva-narration.ts → 本地 Draqiva → narration-ledger.ts。C05/C06 的接缝为 motion/build.py 独立配方 → 受控编译适配（拟增）→ explainer-scene-compiler.ts。两条线在实音对齐后交给 C07，不改变 C08 唯一写入权。完整输入、回退和状态见 [增量架构](02_TARGET_ARCHITECTURE.md)。[总览](development-overview.html) 的组件详情从主计划关联依赖，窗口信息来自执行快照。
