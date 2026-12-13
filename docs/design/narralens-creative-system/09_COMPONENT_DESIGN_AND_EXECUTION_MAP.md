# 09 · 组件模块、阻塞落点与 Agent 实施映射

## 1 本页用途与证据边界

本页补足系统级架构之下的组件图、模块合同、当前阻塞位置和 Agent 写入/计划职责。对应总图：[Draw.io 第 7 页（组件架构）和第 8 页（阻塞与 Agent 映射）](development-overview.drawio)。

**源码观察基线**：`Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。 本仓库总控内嵌的 Archify 部件图则以当前 checkout HEAD `5bfd7ac68990ea59b5ecb89daeaab958ed5a17a8` 为路径基线；该工作树非干净，因此本图未审查全部未提交差异，也不证明其行为。两者是不同工作树，不得拼接成同一份 HEAD。当前 checkout 中找不到的 MCP bridge、解释场景编译器、统一 Visual Skill-Lib 等节点在 Archify 图上标为规划/待证。该工作树当前有未提交文件；实现路径表使用只读代码地图 `docs/design/nl-004-realignment/CURRENT_CODE_MAP.md`（观察于 2026-12-03）及其绑定提交，不把目录中同名文件推定为当前已部署运行。新的实现票必须再次记录准确 source-before。

**当前门状态权威**：`docs/process/project-plan.json`、`docs/process/00_CURRENT_STATE.json` 和各 NL 原始回执。本页不另建状态机。阻塞与人员分派栏是 2026-12-13 的观察快照；下次更新须以最新 checkpoint/Orca receipt 替换，不得沿用过期活动状态。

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

## 4 阻塞在架构中的实际位置

阻塞是覆盖在节点/契约上的交付门，不是另一个产品微服务。

| Blocker ID | 架构落点 | 当前实证状态 | 影响范围 | 解阻事件 / 决策 owner | 独立可继续工作 |
|---|---|---|---|---|---|
| B-NL011 | C01 capability/tool identity + C03 workflow execution qualification + Route B evidence contract | Canonical checkpoint：readiness `NOT_READY/NOT_PASS`; H5 `NO-GO/NOT_RUN/unauthorized`; R5 R2 候选级复核 PASS 不等于 readiness/H5 PASS；Route B `PLANNED_NOT_RUN`。本轮 agent 完成 R7 closure receipt 只读核对，未改变阶段结论 | 通用资格/恢复门未关闭；不得以候选完整性代替运行资格；不得擅自 H5、EXECUTE、Host 写 | 精确补齐 tool.version identity/实际 verdict consumer、readiness OPEN 处置和逐项命令/回执；按原授权门由 MAIN 冻结、未参与者复核 | NL-012 V2 范围整理、NL-014 静态资产索引，不触发 H5/网络/GPU |
| B-NL013 | C03/C08 的 Host DAG、producer/consumer 与授权判定合同；跨切 C07 gate 与矩阵证据闭包 | Canonical MAIN audit：全矩阵 R2 `NOT_PASS`：S-02/S-03/S-05 FAIL、S-04 OPEN；清单漏 8 个 pyc，冻结时间晚于复核时钟。当前 review agents 另报告 R7 / full-rebuild candidate 的不完整或报告源 SHA 不匹配；须先按最新字节对账，不能提升状态 | 禁止将任一候选标 PASS；禁止据局部包启动 T-A2/Host 写入和后继 StyleProfile/feedback 功能计划 | 权威来源修订或有权 MAIN 明确裁决语义缺口；对唯一当前候选完整验证 S-01…S-09、闭包与时间后再冻结独审 | 可以整理现有代码地图与静态功能归属；不可启动受阻功能实现 |
| B-NL014 | C11 Delivery artifact → C12 Review UI → stage evidence package | `NL014_PACKET_STALE_NOT_READY`; `human_acceptance=false` | 用户还不能进行集中签收；旧媒体/HTML/rights/revision 路径可能不匹配最新候选 | NL-011/013 状态稳定后重建媒体、工程、VTT、rights、Windows 路径和 evidence map；独立技术复核通过后通知用户 | 可维护验收步骤模板与静态映射，不得把过期证据呈现为当前交付 |

当前候选 MAIN 审计的精确位置：`docs/process/NL013_MATRIX_FULL_REBUILD_MAIN_AUDIT_R2.md`。NL-011 现状与边界：`docs/process/NL011_R5_R2_MAIN_FREEZE_AND_DISPOSITION_R1.md`。历史 R1/R2 根因复盘不等于本轮门已通过，必须读取 `00_CURRENT_STATE.json` 的最新 `current_task` 和 `next_gate`。

## 5 Agent 实施和计划修改映射（观察快照）

### 5.1 常驻角色：目标职责，不代表当前有窗口运行

| Role ID | 负责的架构平面 | 可修改的计划/实现面 | 不可做 | 证据/交付 |
|---|---|---|---|---|
| A-MAIN · 主控 Codex | C01-C12 跨域；尤其 C08 唯一写权、B-NL011/B-NL013/B-NL014 | PRD/架构/合同/roadmap/验收/版本迁移；批准票和source-before；集成与状态更新 | 不代签用户审美验收；不把候选状态提升为阶段 PASS | main disposition、精确合同与状态回执 |
| A-WRITER · ClaudeCode CLI | 获批票指定的单个组件/契约，如 R7 readiness evidence 或 NL013 矩阵重建；非所有模块 | 票内独占文件、实现、自验证、原始日志与候选包 | 不改票外公共合同/主状态；429 停止；不自审/不旁路 Host | dispatch receipt、文件 allowlist、source HEAD、自验命令和证据 |
| A-REVIEW · 未参与独立审查者 | 冻结候选映射的 C 节点、契约及阻塞关闭证据 | 只读检查、挑战真实消费者/反例/完整性 | 不修改候选、不把检查不到说 PASS | 有范围/哈希的独立审查报告 |
| A-CREATOR · 用户 | C02 内容意图、C12 审片体验与任何需授权的外部服务/媒体动作 | 对高影响内容/权利/费用授权；NL-014 整片、代表图解/封面和修改体验签收 | 不应被逐个低价值文本/音频生成节点频繁打断；Agent 不代签 | 明确用户指令或 NL-014 验收结论 |

### 5.2 当前可观察工作窗口

观察时间：2026-12-13（本轮 `collaboration.list_agents` 和项目状态读取）。当前工具列出的 Agent 工作树：

| Seat / 活动 | 任务位置 | 实际回执 | 状态解释 |
|---|---|---|---|
| `/root` MAIN | 全局路线与设计/协调域 | 本轮正在补充本组件设计与治理规格 | 当前运行 |
| `nl011_r7_closure_inventory` | B-NL011 → R7 candidate evidence package | 完成：对 MAIN 冻结收据锚点做只读核验并更新报告；报告 SHA `1baaa957…cbbef8` | 已完成只读检查，不是 H5/readiness 通过 |
| `nl013_r6r1_readonly_review` | B-NL013 → R6/R7 matrix evidence and Host DAG | 完成：指出 R7 仅封包完整性范围 PASS，full rebuild 当前模型缺有效全门报告/冻结包，建议按 current bytes 重做门 | 已完成只读盘点，不是候选 PASS |
| `nl013_r6r1_review` | B-NL013 independent review gate | 完成：候选正文无法读取，未运行命令、未改文件、无实证结论 | 此窗口未形成复核；不能计作 PASS 或独审通过 |
| ClaudeCode implementation seat | 用户预期的单 writer 票 | `06_NEXT_GOAL.md` 的 18:40 快照记录 dispatch `ctx_2e6b3c3a1b61` / terminal `term_fb4df286-a793-4cd2-a63a-3040851e8fa0`；较新的 18:43 `00_CURRENT_STATE.json` 与 `project-plan.json` 记录 R2 NOT PASS 并等待来源处置。本轮未刷新 Orca terminal receipt | 状态冲突待核：不得称当前活跃、已交付或已验收；先对账最新 terminal receipt |

Live agent roster 会变化；本表只能当观察快照。`collaboration.list_agents` 显示三个只读子窗口已 completed，但它们的完成不推进 NL-013 阶段。`06_NEXT_GOAL.md` 与较新的主状态对 ClaudeCode 派发是否仍有效存在时间差；本轮未刷新 Orca terminal receipt，故状态为 UNKNOWN/需对账。后续更新必须区分 `created → trusted → dispatched → acknowledged → active → completed`；只有 dispatch 不表示工作已交付。

### 5.3 Plan-to-architecture 映射规则

1. MAIN 修改计划时，NL ID 必须连到至少一个 Cxx 组件、输入/输出合同、验收项和证据位置；架构没有对应节点时新增明确的 target component 或保留 unmapped blocker。
2. 实施者派发必须指明单个 accountable owner、写入 allowlist、禁止触及的公共接口、依赖、源 SHA、自验命令、失败收敛和证据路径。
3. 独审者只接冻结字节；审查结果绑定同一 SHA，不得复用不同源版本结果。
4. 阻塞直接覆盖受影响 Cxx/edge/contract，显示它阻止的下一动作、owner 和解阻事件；不得通过把任务移出架构图或改成“等待”来消除。
5. 计划/架构图不授予网络、媒体、GPU、Host 写入、H5、外部上传或付费调用权限。
