# NL-014 · UX 验收条款交叉表（AD-E01..AD-E21 原文恢复与早期证据重绑）

机读件：`UX_CRITERIA_CROSSWALK.json`（format `narralens.nl014-ux-criteria-crosswalk@1`）

状态：**PREPARATION_ONLY**，`human_acceptance: false`。本文件不是验收结论，也没有替用户签署任何一行。

对账基准：`EVIDENCE_RECONCILIATION_EARLY.json`（46 行，sha256 `81b34f858bece3d73a48e7a8dbdcd6c325ff235711de3eba7605d886872ce1cb`）

intake：`REQUIREMENT_INTAKE.json`（当前磁盘 sha256 `32bf06fb2f7c4a8e13f5e048944b4f2c11d0e75270fed2ce7f987c6d6c26a364`；46 行文件当时记录的 sha256 为 `1f35664b1dfd8aeef9be9b3183e0499dbed7669af3a6e1d5a4bd3373211c4094`）

## 一、这份文件补的是什么

46 行早期证据对账里，21 条 AD-E 行被 intake 的转述文本限制成「个人 V1 固定制作路径与最小可用交互」（13 行逐字相同）与「原完整体验规格后置 V2」（4 行），因此无法逐条区分覆盖与缺口。本文件把**原条款**取回来，再按原条款逐条重绑。

- 原条款逐字取自 canonical `docs/design/nl-004-realignment/history/docs/01_PRD.md` 第 **110–130** 行（§9.4 原AD-E体验规格），由脚本解析表格行，未人工转写。
- 对照件：`docs/agent-driven-v1/history/pre-r4-implementation-design/docs__01_PRD.md` 第 146–166 行；`docs/01_PRD.md` 第 145–165 行（canonical 检出上的 `docs/01_PRD.md` 是 51 行的早期版本、不含 AD-E 表，该镜像行号取自 worker 工作树）。
- 版本切分沿用既有分配（intake / `docs/design/nl-004-realignment/LEGACY_REQUIREMENT_MAP.md` 第 26–46 行 / `docs/process/project-plan.json` 三处一致），本表**不新增版本裁定**。
- 未改 intake 原件、未改 46 行对账文件、未改任何历史证据与既有裁决；未渲染、未起浏览器、未跑测试、未跑产品。

## 二、覆盖状态口径

| 状态 | 含义 |
|---|---|
| `COVERED_PROVEN` | 早期证据直接证明该条具体动作（含可按摘要复核的工件级事实）。 |
| `COVERED_SUBSET` | 早期证据只覆盖该条动作的一部分或更窄范围。 |
| `COVERED_ENGINEERING_UNVERIFIED` | 工程/复审证据成立，但没有人工作出该条的验收裁决。 |
| `COVERED_PROVEN_PROTOTYPE_ONLY` | 证据只在 s0-r4 原型层成立；生产实现未放行（productionRelease=NOT_RELEASED / productionAcceptance=NOT_RUN）。 |
| `COVERED_PREPARATION_ONLY` | 只有准备/盘点文档，没有通过结果。 |
| `NOT_COVERED` | 早期证据集内没有对应工件。 |

通用整片、摘要或原型截图不作为某一条 AD-E 具体动作的替代证据；每个原子动作单独给覆盖状态与剩余动作。

### 原型 / 正式的分界

- **原型层**：`s0-r4/prototype.html 及其同目录 CSS/JS 所呈现的交互目标`；2026-11-09 用户批准「批准当前原型通过，按此前端目标作为V1的体验出门门限」；状态：前端目标原型 HUMAN_APPROVED；产品真实体验 NOT_RUN；生产实现 NOT_RELEASED。
  映射：AD-E15→R4-UX-07；AD-E20→R4-UX-07；AD-E21→R4-UX-08/09/10；AD-E08/E09/E10 原精修·审批·恢复承诺→R4-UX-01..06/12。
  原型中的历史编辑器截图、矢量示意帧和模拟定时回报只表达布局与交互，不属于生产验收素材（V1_FRONTEND_EXIT_GATE.md 正文）。
- **正式层**：NL-005/007/008/009/011 的真实 Host/runtime/工程/导出工件，以及 D4.1/WAVE2 的历史 Gate 证据。
  WAVE2 组合外审 PASS 但 Gate D4.2 未关闭；NL-009 human_acceptance=false（人验延后到 NL-014）；NL-011 的 A3/A4 为实施者自报收据，不构成独立外审结论。
- **仅准备**：`docs/execution/nl-012-long-film-performance/`、`docs/execution/nl-013-style-and-finishing/`。

## 三、46 行原有编号对账（本表不重号）

本表不新增、不重排、不改号。46 行原有编号：1–40 = individual_requirements（AD-E01..AD-E21 占 20–40），41–46 = original_p1（P1-01..P1-06）。本表每一行沿用其原 id 作为 crosswalk_row_id。

| 行号 | ID | 分区 | 版本（46 行文件） | 46 行状态 | intake scope（逐字） | 本表行 |
|---|---|---|---|---|---|---|
| 1 | P0-01 | individual_requirements | V1 | PROVEN_SPECIFIC | 单用户项目创建/保存；复杂任务包兼容V2 | — |
| 2 | P0-02 | individual_requirements | V1 | PROVEN_SPECIFIC | 一个大纲与逐段旁白/镜头关系 | — |
| 3 | P0-03 | individual_requirements | V1 | PERSONAL_V1_SUBSET_ONLY | 真实预览/字幕/时间对应 | — |
| 4 | P0-04 | individual_requirements | V1+V3 | PERSONAL_V1_SUBSET_ONLY | 复用现有时间轴；新增高级精修V3 | — |
| 5 | P0-05 | individual_requirements | V1 | PROVEN_SPECIFIC | 选镜和局部修改V1；专业逐帧能力扩展V3 | — |
| 6 | P0-06 | individual_requirements | V2 | ENGINEERING_NOT_HUMAN_VERIFIED | 3–6案比较 | — |
| 7 | P0-07 | individual_requirements | V1+V2 | PROVEN_SPECIFIC | 既有约束保持、换镜保留旁白时长；完整三锁交互矩阵V2 | — |
| 8 | P0-08 | individual_requirements | V1+V2 | PROVEN_SPECIFIC | 固定来源/本地素材可用与来源记录；多来源通用适配V2 | — |
| 9 | P0-09 | individual_requirements | V1 | PROVEN_SPECIFIC | 修改范围可说明与确认，不新增通用影响分析框架 | — |
| 10 | P0-10 | individual_requirements | V1 | PROVEN_SPECIFIC | 保存旧产物、旧版本可找回；高级历史/并发冲突UX扩展V2 | — |
| 11 | P0-11 | individual_requirements | V1 | PROVEN_SPECIFIC | 工程重开、真实MP4再次导出 | — |
| 12 | P0-12 | individual_requirements | V2 | ENGINEERING_NOT_HUMAN_VERIFIED | 完整标题封面候选区 | — |
| 13 | P0-13 | individual_requirements | V1+V2 | ENGINEERING_NOT_HUMAN_VERIFIED | 基本音画字幕/缺材检查V1；完整QC规则平台V2 | — |
| 14 | NFR-01 | individual_requirements | V1 | ENGINEERING_NOT_HUMAN_VERIFIED | 保留本地默认、必要外调授权与凭据保护 | — |
| 15 | NFR-02 | individual_requirements | V1+V2 | PROVEN_SPECIFIC | 已保存工程重开/旧文件保全V1；完整崩溃恢复矩阵V2 | — |
| 16 | NFR-03 | individual_requirements | V1+V2 | ENGINEERING_NOT_HUMAN_VERIFIED | 真实步骤状态/失败提示V1；全面实时监控与告警V2 | — |
| 17 | NFR-04 | individual_requirements | V1+V3 | PROVEN_SPECIFIC | 真实制作/修改/导出及必要负例V1；全合同/故障矩阵扩展V3 | — |
| 18 | NFR-05 | individual_requirements | V3 | MISSING_OR_PENDING_NL010_013 | 长片/100+镜性能；V1只要求短片可用 | — |
| 19 | NFR-06 | individual_requirements | V1 | PERSONAL_V1_SUBSET_ONLY | 保留现有可访问能力、不引入明显操作障碍；专项全面审计V3 | — |
| 20 | AD-E01 | individual_requirements | V1+V2 | PERSONAL_V1_SUBSET_ONLY | V1仅个人固定制作路径与最小可用交互，原扩展条款V2 | AD-E01 |
| 21 | AD-E02 | individual_requirements | V1+V2 | PERSONAL_V1_SUBSET_ONLY | V1仅个人固定制作路径与最小可用交互，原扩展条款V2 | AD-E02 |
| 22 | AD-E03 | individual_requirements | V1+V2 | PERSONAL_V1_SUBSET_ONLY | V1仅个人固定制作路径与最小可用交互，原扩展条款V2 | AD-E03 |
| 23 | AD-E04 | individual_requirements | V2 | MISSING_OR_PENDING_NL010_013 | 原完整体验规格后置V2 | AD-E04 |
| 24 | AD-E05 | individual_requirements | V1+V2 | PERSONAL_V1_SUBSET_ONLY | V1仅个人固定制作路径与最小可用交互，原扩展条款V2 | AD-E05 |
| 25 | AD-E06 | individual_requirements | V1+V2 | PERSONAL_V1_SUBSET_ONLY | V1仅个人固定制作路径与最小可用交互，原扩展条款V2 | AD-E06 |
| 26 | AD-E07 | individual_requirements | V1+V2 | PERSONAL_V1_SUBSET_ONLY | V1仅个人固定制作路径与最小可用交互，原扩展条款V2 | AD-E07 |
| 27 | AD-E08 | individual_requirements | V1+V2 | PERSONAL_V1_SUBSET_ONLY | V1仅个人固定制作路径与最小可用交互，原扩展条款V2 | AD-E08 |
| 28 | AD-E09 | individual_requirements | V1+V2 | PERSONAL_V1_SUBSET_ONLY | V1仅个人固定制作路径与最小可用交互，原扩展条款V2 | AD-E09 |
| 29 | AD-E10 | individual_requirements | V1+V2 | PERSONAL_V1_SUBSET_ONLY | V1仅个人固定制作路径与最小可用交互，原扩展条款V2 | AD-E10 |
| 30 | AD-E11 | individual_requirements | V1+V2 | PERSONAL_V1_SUBSET_ONLY | V1仅个人固定制作路径与最小可用交互，原扩展条款V2 | AD-E11 |
| 31 | AD-E12 | individual_requirements | V2 | MISSING_OR_PENDING_NL010_013 | 原完整体验规格后置V2 | AD-E12 |
| 32 | AD-E13 | individual_requirements | V2 | MISSING_OR_PENDING_NL010_013 | 原完整体验规格后置V2 | AD-E13 |
| 33 | AD-E14 | individual_requirements | V1+V2 | PERSONAL_V1_SUBSET_ONLY | V1仅个人固定制作路径与最小可用交互，原扩展条款V2 | AD-E14 |
| 34 | AD-E15 | individual_requirements | V1+V2 | PERSONAL_V1_SUBSET_ONLY | V1仅个人固定制作路径与最小可用交互，原扩展条款V2 | AD-E15 |
| 35 | AD-E16 | individual_requirements | V3 | MISSING_OR_PENDING_NL010_013 | 长片/风格/多驱动综合体验 | AD-E16 |
| 36 | AD-E17 | individual_requirements | V1+V2 | PERSONAL_V1_SUBSET_ONLY | V1仅个人固定制作路径与最小可用交互，原扩展条款V2 | AD-E17 |
| 37 | AD-E18 | individual_requirements | V1+V2 | PERSONAL_V1_SUBSET_ONLY | V1可编辑概念文字/图形；专场模板/高级AI转场V2 | AD-E18 |
| 38 | AD-E19 | individual_requirements | V2 | MISSING_OR_PENDING_NL010_013 | 原完整体验规格后置V2 | AD-E19 |
| 39 | AD-E20 | individual_requirements | V1+V2 | ENGINEERING_NOT_HUMAN_VERIFIED | V1真实步骤/失败提示；精确延迟SLO、事件补偿/版本ack全面体验V2 | AD-E20 |
| 40 | AD-E21 | individual_requirements | V1+V2 | ENGINEERING_NOT_HUMAN_VERIFIED | V1已有系统面板显示固定服务就绪/失败与必要重试；完整模型生命周期/资源采样/共享服务治理V2 | AD-E21 |
| 41 | P1-01 | original_p1 | 未标注（按原文为整片稳定性要求） | PROVEN_SPECIFIC | — | — |
| 42 | P1-02 | original_p1 | 未标注 | ENGINEERING_NOT_HUMAN_VERIFIED | — | — |
| 43 | P1-03 | original_p1 | 未标注 | ENGINEERING_NOT_HUMAN_VERIFIED | — | — |
| 44 | P1-04 | original_p1 | 未标注 | ENGINEERING_NOT_HUMAN_VERIFIED | — | — |
| 45 | P1-05 | original_p1 | 未标注 | MISSING_OR_PENDING_NL010_013 | — | — |
| 46 | P1-06 | original_p1 | 未标注 | ENGINEERING_NOT_HUMAN_VERIFIED | — | — |

⚠ 标记的 3 行在 intake 上的 release 已与本表所列不同（intake 现值与 `LEGACY_REQUIREMENT_MAP.md` 的既有版本分配一致，46 行文件仍记旧值）；scope 两侧逐字相同。21 条 AD-E 行两侧完全一致，详见第七节。

## 四、逐条交叉表

### AD-E01

**原条款**（`docs/design/nl-004-realignment/history/docs/01_PRD.md` 第 110 行 · 9.4 原AD-E体验规格）

| 列 | 原文 |
|---|---|
| 用户操作与预期体验 | 双击图标启动服务与工作台，Agent 可发现同一实例 |
| 验收条件 | 不输入命令；显示就绪/失败原因；生产项目关窗后保留；不暴露凭据 |
| 关联 | P0-01,NFR-01 |

镜像定位：`docs/01_PRD.md` 第 145 行（worker_worktree）；`docs/agent-driven-v1/history/pre-r4-implementation-design/docs__01_PRD.md` 第 146 行（canonical）；既有版本映射：`docs/design/nl-004-realignment/LEGACY_REQUIREMENT_MAP.md` 第 26 行（版本 V1+V2，NL 任务 NL-003/007，UX 分类 UX-复做与V1）。

**版本切分**（既有分配：V1+V2）

- V1：双击图标启动服务与工作台；显示就绪/失败原因；生产项目关窗后保留；不暴露凭据
- V2：Agent 可发现同一实例（服务发现的一般化）
- V3：—

**intake 转述**（不是原文，仅供对账）：V1仅个人固定制作路径与最小可用交互，原扩展条款V2

**46 行对账行**：第 20 行，state `PERSONAL_V1_SUBSET_ONLY`，绑定说明：46 行文件的该行绑定建立在 intake 转述之上；本表按原条款重绑并给出逐条覆盖。

**逐条覆盖**（5 个原子动作）

| # | 原子验收动作 | 覆盖 | 证据 | 剩余具体动作 |
|---|---|---|---|---|
| AD-E01.1 | 双击图标即启动服务与工作台，不输入命令 | `COVERED_SUBSET` | `docs/execution/nl-008-workflow-reuse/LIVE_EVIDENCE.md` — 「Windows 启动脚本以无界面的 -CheckOnly 完成实际冷启动，第 94 代运行的交付在第 95 代读回」<br>`docs/execution/nl-007-personal-v1/acceptance/Start-NL007-Workbench.cmd` — canonical 侧转发 CMD（155 B）指向 agents 工作树的入口 | -CheckOnly 是无界面自检，不是用户双击的真实交互；且该 CMD 只存在于 agents 工作树，canonical 仓库根没有 Narralens-Personal-V1.cmd（见 46 行文件 windows_entry_points.absent）。需在正式入口落点由普通 Windows 用户实跑一次双击启动并记录就绪/失败原因原文。 |
| AD-E01.2 | 显示就绪/失败原因 | `COVERED_ENGINEERING_UNVERIFIED` | `docs/execution/nl-009-driver-resilience/isolated-waiting-ui.json` — 等待状态 UI 报告当时可见的模型与服务状态<br>`docs/execution/nl-009-driver-resilience/ACCEPTANCE_READY.json` — human_acceptance=false，人工验收被显式延后到 NL-014 | 提示内容尚未被人看过；集中验收需由用户侧看到一次真实就绪与一次真实失败原因。 |
| AD-E01.3 | 生产项目关窗后保留 | `COVERED_PROVEN` | `docs/execution/nl-007-personal-v1/acceptance/REOPEN_ACCEPTANCE.md` — 重开验收文档（11900 B）<br>`docs/execution/nl-007-personal-v1/runtime/pmi-verified-export.json` — 重开后导出为 PUBLISHED_FULL_DECODE_PASS，generation 92 | NL-007 为整体裁决、无逐项勾选；集中验收需按本条原文重走一次关窗—重开。 |
| AD-E01.4 | 不暴露凭据 | `NOT_COVERED` | — | 无任何早期证据。需补负例：凭据不出现在前端、项目 JSON 与日志中（同 P0-08/NFR-01 负例要求）。 |
| AD-E01.5 | Agent 可发现同一实例 | `NOT_COVERED` | `docs/execution/nl-007-personal-v1/acceptance/browser-reopen-gen92-native-clip/browser-reopen-receipt.json` — 工作台侧可见 host.instance_id=instance_cb9391099c2dfe4184c1f2d32044ea9a、generation=92、health=ready | 工作台侧已能读出实例标识与 generation；但没有任何工件显示 Agent 侧发现的是同一个实例。需补一条「Agent 看到的实例标识 = 工作台启动的实例」的对照记录。 |

**原型/正式证据**

- 原型层：`docs/agent-driven-v1/s0-r4/prototype.html` — 原型入口（9791 B），批准对象是交互目标，不是生产功能验收
- 正式层：`docs/execution/nl-007-personal-v1/acceptance/Start-NL007-Workbench.cmd`；`docs/execution/nl-008-workflow-reuse/cold-workbench-evidence/receipt.json`

**剩余具体动作**

- 在正式入口落点由普通 Windows 用户双击启动一次（不输入命令），记录就绪/失败原因原文。
- 补「凭据不暴露」负例（前端 / 项目 JSON / 日志）。
- 补 Agent 服务发现同一实例的对照记录。
- 由 MAIN 裁定 Windows 入口的正式落点（canonical 根 / 安装包 / 工作树）。

**备注**：46 行文件按 intake 转述把本行绑到「个人 V1 固定路径」；按原文，本行的「Agent 可发现同一实例」在 V2 侧完全无证据，「不暴露凭据」在 V1 侧也无证据，两者都不可被「个人 V1 最小可用交互」这句话覆盖。

---

### AD-E02

**原条款**（`docs/design/nl-004-realignment/history/docs/01_PRD.md` 第 111 行 · 9.4 原AD-E体验规格）

| 列 | 原文 |
|---|---|
| 用户操作与预期体验 | 说出一个想法后，Agent 主动启发式提问，工作台同步呈现创作简报 |
| 验收条件 | 覆盖主题/受众/观点/资料/时长/风格/声音/预算与禁改项；分批询问、可跳过且显示假设，回答可在界面修改并回传 Agent，不一次性填长表或索取已知信息 |
| 关联 | P0-01 |

镜像定位：`docs/01_PRD.md` 第 146 行（worker_worktree）；`docs/agent-driven-v1/history/pre-r4-implementation-design/docs__01_PRD.md` 第 147 行（canonical）；既有版本映射：`docs/design/nl-004-realignment/LEGACY_REQUIREMENT_MAP.md` 第 27 行（版本 V1+V2，NL 任务 NL-001/002/004，UX 分类 UX-复做与V1 / UX-数据语义）。

**版本切分**（既有分配：V1+V2）

- V1：说出一个想法后 Agent 主动启发式提问，工作台同步呈现创作简报（覆盖主题/受众/观点/资料/时长/风格/声音/预算/禁改项，分批、可跳过、界面可改、可回传 Agent）
- V2：扩展创作简报项与 Agent 交互方式
- V3：—

**intake 转述**（不是原文，仅供对账）：V1仅个人固定制作路径与最小可用交互，原扩展条款V2

**46 行对账行**：第 21 行，state `PERSONAL_V1_SUBSET_ONLY`，绑定说明：46 行文件的该行绑定建立在 intake 转述之上；本表按原条款重绑并给出逐条覆盖。

**逐条覆盖**（6 个原子动作）

| # | 原子验收动作 | 覆盖 | 证据 | 剩余具体动作 |
|---|---|---|---|---|
| AD-E02.1 | 覆盖主题/受众/观点/资料/时长/风格/声音/预算与禁改项八类要素的启发式提问 | `NOT_COVERED` | — | 早期证据里没有任何按要素提问的记录。需补一次真实会话的提问序列（问题文本 + 触发的缺项）。 |
| AD-E02.2 | 分批询问，不一次性填长表 | `NOT_COVERED` | — | 无早期证据。需补一次分批提问的会话留痕。 |
| AD-E02.3 | 可跳过且显示假设 | `NOT_COVERED` | — | 无早期证据。需补「跳过 → 界面显式显示被代填假设」的界面留痕。 |
| AD-E02.4 | 回答可在界面修改 | `COVERED_SUBSET` | `docs/execution/nl-008-workflow-reuse/actual-route-drafts.json` — 两个 options（evidence_first / concept_first）、两个 draft，各带 template_id 与 version=1 | 只证明路线草稿有版本并可被改出第二版；不证明「Agent 提问得到的回答在界面里被修改」。 |
| AD-E02.5 | 回答可回传 Agent，Agent 读到同一份 | `COVERED_SUBSET` | `docs/execution/nl-008-workflow-reuse/PROGRESS.json` — host_mcp_validation.verified 含 published reference and changed storyboard persisted in the prepared event<br>`docs/execution/nl-008-workflow-reuse/sample-review-package.json` — 审阅包工件<br>`docs/execution/nl-008-workflow-reuse/sample-coordinator-applied.json` — Coordinator 采用回执 | 证明工作台与 Agent 之间有事实回传通道；不证明本条要求的「启发式提问—简报—回传」闭环。 |
| AD-E02.6 | 不索取已知信息 | `NOT_COVERED` | — | 无早期证据。需补一次「已给信息不再被追问」的会话留痕。 |

**原型/正式证据**

- 正式层：`docs/execution/nl-008-workflow-reuse/actual-route-drafts.json`；`docs/execution/nl-008-workflow-reuse/sample-review-package.json`

**剩余具体动作**

- 跑一次真实「一句话想法 → 启发式提问 → 分批 → 跳过并显示假设 → 界面修改 → 回传 Agent」的会话，逐项留痕。
- 把「八类要素覆盖」写成可核对的检查表，不以「有路线草稿」代替。

**备注**：本行在 46 行文件中被绑到「重开—再导出」段（NL-007 导出收据），与原文要求的提问—简报闭环不是同一个动作；该绑定不能算作本条原文的覆盖。

---

### AD-E03

**原条款**（`docs/design/nl-004-realignment/history/docs/01_PRD.md` 第 112 行 · 9.4 原AD-E体验规格）

| 列 | 原文 |
|---|---|
| 用户操作与预期体验 | 审阅资料、论点、脚本和章节 |
| 验收条件 | 主张标为已证实/争议/作者判断/待核验；保留引用、时间与原话；修改形成版本 |
| 关联 | P0-02 |

镜像定位：`docs/01_PRD.md` 第 147 行（worker_worktree）；`docs/agent-driven-v1/history/pre-r4-implementation-design/docs__01_PRD.md` 第 148 行（canonical）；既有版本映射：`docs/design/nl-004-realignment/LEGACY_REQUIREMENT_MAP.md` 第 28 行（版本 V1+V2，NL 任务 NL-004，UX 分类 UX-复做与V1 / UX-可见制作）。

**版本切分**（既有分配：V1+V2）

- V1：审阅资料/论点/脚本/章节；主张分四类标注；保留引用、时间与原话；修改形成版本
- V2：扩展的审阅层级与版本治理
- V3：—

**intake 转述**（不是原文，仅供对账）：V1仅个人固定制作路径与最小可用交互，原扩展条款V2

**46 行对账行**：第 22 行，state `PERSONAL_V1_SUBSET_ONLY`，绑定说明：46 行文件的该行绑定建立在 intake 转述之上；本表按原条款重绑并给出逐条覆盖。

**逐条覆盖**（4 个原子动作）

| # | 原子验收动作 | 覆盖 | 证据 | 剩余具体动作 |
|---|---|---|---|---|
| AD-E03.1 | 主张标为已证实/争议/作者判断/待核验 | `NOT_COVERED` | — | 早期证据无任何四分类标注记录。需补一条真实主张的标注留痕（四类各至少一例）。 |
| AD-E03.2 | 保留引用、时间与原话 | `COVERED_SUBSET` | `docs/execution/nl-008-workflow-reuse/actual-route-drafts.json` — draft 带 template_id 与 version=1，来源文档 sha256 8c224d8d… | 只证明草稿可回溯到来源文档摘要；不证明逐条主张的引用/时间/原话被保留。 |
| AD-E03.3 | 修改形成版本 | `COVERED_SUBSET` | `docs/execution/nl-008-workflow-reuse/actual-route-drafts.json` — 两个 draft 各有独立 version=1，host generation=93<br>`docs/execution/nl-005-full-film-continuation/nl006-r8-review-run-02/HUMAN_REVIEW_RECEIPT.json` — revision=9、snapshot_id=39020957209a…、reviewed_movie_sha256=fa31c606… | 版本机制在工程上成立；不证明「审阅资料/论点」这一层的版本化。 |
| AD-E03.4 | 在界面审阅并分层呈现（资料/主张/脚本/章节） | `NOT_COVERED` | — | r9 的四项人工勾选针对镜头定位、状态区分、图表清晰、采用重开，与本条的分层审阅不是同一动作。需补分层审阅界面留痕。 |

**原型/正式证据**

- 正式层：`docs/execution/nl-005-full-film-continuation/nl006-r8-review-run-02/HUMAN_REVIEW_RECEIPT.json`

**剩余具体动作**

- 补一次四分类主张标注的界面留痕（每类至少一条）。
- 补引用/时间/原话保留的字段级证据。
- 补资料—主张—脚本—章节四层在同一界面的审阅留痕。

**备注**：AD-E03 在 PRD 的开放议题中被用户标记「待讨论但未附原因」，保留原承诺、建议正文为主；该建议未自动获得认可（docs/01_PRD.md §14 记录）。本交叉表保留原承诺，不采纳该建议。

---

### AD-E04

**原条款**（`docs/design/nl-004-realignment/history/docs/01_PRD.md` 第 113 行 · 9.4 原AD-E体验规格）

| 列 | 原文 |
|---|---|
| 用户操作与预期体验 | 比较 3–6 个结构不同的方案并选择 |
| 验收条件 | 工作台选中任意方案，Agent 可读到同一选择；只有被选方案准备昂贵素材，禁止固定第一项 |
| 关联 | P0-06 |

镜像定位：`docs/01_PRD.md` 第 148 行（worker_worktree）；`docs/agent-driven-v1/history/pre-r4-implementation-design/docs__01_PRD.md` 第 149 行（canonical）；既有版本映射：`docs/design/nl-004-realignment/LEGACY_REQUIREMENT_MAP.md` 第 29 行（版本 V2，NL 任务 NL-008，UX 分类 后置V2扩展体验；当前不关闭）。

**版本切分**（既有分配：V2）

- V1：—（本条按既有分配不在 V1 范围）
- V2：比较 3–6 个结构不同的方案并选择：工作台选中任意方案、Agent 读到同一选择、只有被选方案准备昂贵素材、禁止固定第一项
- V3：—

**intake 转述**（不是原文，仅供对账）：原完整体验规格后置V2

**46 行对账行**：第 23 行，state `MISSING_OR_PENDING_NL010_013`，绑定说明：46 行文件的该行绑定建立在 intake 转述之上；本表按原条款重绑并给出逐条覆盖。

**逐条覆盖**（5 个原子动作）

| # | 原子验收动作 | 覆盖 | 证据 | 剩余具体动作 |
|---|---|---|---|---|
| AD-E04.1 | 给出 3–6 个结构不同的方案 | `COVERED_SUBSET` | `docs/evidence/D4.1/evidence-manifest.json` — real_runner.proposal_count=3，真实 CLI 2.1.205，total_cost_usd=0.209945，first_failed_attempt_preserved<br>`docs/evidence/D4.1/artifacts/real-comparison-e2e.json` — 真实提案对照工件<br>`docs/design/nl-004-realignment/history/docs/05_Acceptance_Plan.md` — B.1「单次真实 Claude Code CLI 请求返回用户指定的 3–6 个候选，真实阶段已验 3 个」 | 真实证据只到 3 个候选，未覆盖 3–6 的上界与结构差异校验的上界。 |
| AD-E04.2 | 结构不同（不是同一方案的三种措辞） | `COVERED_SUBSET` | `docs/evidence/D4.1/evidence-manifest.json` — automated_gate.tests_passed=80，tests_failed=0<br>`docs/design/nl-004-realignment/history/docs/11_V1_Traceability.md` — P0-06 行记 D41-CONTRACT/COUNT/DIVERSITY/DURATION/REF/TRUST/STAGING/REV/NOWRITE/CANCEL/PROVIDER/RUNNER/UI/A11Y/SEC/REGRESSION 全族，done 为「D4.1 生产实现、80/80、真实 CLI 三案、浏览器/NOWRITE 与内外实现审查通过；不包含 P0-07 采用」 | 见 11_V1_Traceability.md 对 D4.1 的限定：只到 3 案与单镜选区。 |
| AD-E04.3 | 工作台选中任意方案（不固定第一项） | `COVERED_PROVEN` | `docs/evidence/D4.1/evidence-manifest.json` — browser.real_keyboard_option_switch=true；artifacts/ui-comparison-*.png 四视口<br>`docs/evidence/D4.1/artifacts/browser-comparison-e2e.json` — 浏览器对照工件 | 键盘切换已证；「选中落盘」不在 D4.1 范围。 |
| AD-E04.4 | Agent 可读到同一选择 | `COVERED_ENGINEERING_UNVERIFIED` | `docs/execution/nl-008-workflow-reuse/sample-coordinator-applied.json` — Coordinator 采用回执<br>`docs/execution/nl-008-workflow-reuse/LIVE_EVIDENCE.md` — 「采用使用该次可信工作台决策返回的批准和新影响 ID，并核对实际事务提交的是同一个目标快照」 | 属正式链路的工程证据，无人验；D4.1 known_limits 明确「does not adopt proposals or write Source」。 |
| AD-E04.5 | 只有被选方案准备昂贵素材（浏览不触发全部生成） | `COVERED_PROVEN` | `docs/design/nl-004-realignment/history/docs/05_Acceptance_Plan.md` — B「浏览候选不自动触发所有昂贵生成」已勾选<br>`docs/evidence/D4.1/evidence-manifest.json` — no_write.write_actor_execute_count=0，source/run/narration/revision 前后一致 | — |

**原型/正式证据**

- 正式层：`docs/evidence/D4.1/evidence-manifest.json`；`docs/evidence/D4.1/artifacts/browser-comparison-e2e.json`

**剩余具体动作**

- 补 4–6 候选的真实一次对照（结构差异 + 素材缺口 + 费用 + baseRevision）。
- 补「选中落盘并被 Agent 读到同一选择」的一次端到端留痕（Wave2 采用事务已 PASS 但 Gate D4.2 未关闭、未人验）。

**备注**：46 行文件按 intake 转述把本行判为 MISSING_OR_PENDING_NL010_013；按原文，D4.1 封存证据覆盖「3 案比较 / 键盘切换 / 浏览不触发生成 / 不写工程」四段，缺的是「3–6 上界」与「选择被 Agent 读到」。这是本表与 46 行结论最实质的一处差异，必须由 MAIN 裁定是否改判本行 state。

---

### AD-E05

**原条款**（`docs/design/nl-004-realignment/history/docs/01_PRD.md` 第 114 行 · 9.4 原AD-E体验规格）

| 列 | 原文 |
|---|---|
| 用户操作与预期体验 | 素材按主题→章节脚本→镜头/台词的相关性分阶段搜索和下载 |
| 验收条件 | 先返回可审查的来源与缩略候选，再为确认脚本/所选方案下载；镜头局部重做只补缺口；每项关联语义用途/范围/许可/来源/缓存，允许本地或生成替代 |
| 关联 | P0-08,P1 |

镜像定位：`docs/01_PRD.md` 第 149 行（worker_worktree）；`docs/agent-driven-v1/history/pre-r4-implementation-design/docs__01_PRD.md` 第 150 行（canonical）；既有版本映射：`docs/design/nl-004-realignment/LEGACY_REQUIREMENT_MAP.md` 第 30 行（版本 V1+V2，NL 任务 NL-004/005/007，UX 分类 UX-数据语义 / UX-复做与V1（固定素材下载/来源用途））。

**版本切分**（既有分配：V1+V2）

- V1：素材按主题→章节脚本→镜头/台词的相关性分阶段搜索和下载；先可审查的来源与缩略候选；镜头局部重做只补缺口；每项关联语义用途/范围/许可/来源/缓存；允许本地或生成替代
- V2：多来源通用检索与下载适配
- V3：—

**intake 转述**（不是原文，仅供对账）：V1仅个人固定制作路径与最小可用交互，原扩展条款V2

**46 行对账行**：第 24 行，state `PERSONAL_V1_SUBSET_ONLY`，绑定说明：46 行文件的该行绑定建立在 intake 转述之上；本表按原条款重绑并给出逐条覆盖。

**逐条覆盖**（5 个原子动作）

| # | 原子验收动作 | 覆盖 | 证据 | 剩余具体动作 |
|---|---|---|---|---|
| AD-E05.1 | 先返回可审查的来源与缩略候选，再为确认脚本/所选方案下载（分阶段） | `NOT_COVERED` | — | 早期证据是「本地账本已登记资产」的复用，不是分阶段检索/下载。需补一次真实分阶段取料的留痕。 |
| AD-E05.2 | 镜头局部重做只补缺口 | `COVERED_SUBSET` | `docs/execution/nl-012-long-film-performance/LONG_FILM_100_SHOT_ACCEPTANCE_PREPARATION.md` — §2.2 未采纳 shot 候选 = 15 条登记但未进 r8 分镜的资产<br>`docs/execution/nl-009-driver-resilience/isolated-delivery-replay.json` — 相同请求重放仍指向原任务 | 只证明缺口盘点与重放不重复取料；不证明「局部重做只补缺口」的取料行为。 |
| AD-E05.3 | 每项关联语义用途/范围/许可/来源/缓存 | `COVERED_SUBSET` | `docs/execution/nl-012-long-film-performance/LONG_FILM_100_SHOT_ACCEPTANCE_PREPARATION.md` — §2.1 58 条资产（55 视频 + 3 旁白），58/58 blob 在盘，55/55 ffprobe 通，55 条视频 license.status=cleared<br>`docs/execution/nl-008-workflow-reuse/reuse-registered-assets.json` — 九项重新登记的素材的真实登记回执 | 许可/来源/在盘可读三项已证；「语义用途」与「缓存」两项未证。 |
| AD-E05.4 | 允许本地或生成替代 | `COVERED_SUBSET` | `docs/execution/nl-012-long-film-performance/LONG_FILM_100_SHOT_ACCEPTANCE_PREPARATION.md` — §结论「本机现在「合法可读」的真实内容是已登记派生物，不是原始片」 | 「本地替代」已证；「生成替代」无证据（见 AD-E17）。 |
| AD-E05.5 | 外部来源检索（可信来源 manifest） | `NOT_COVERED` | `docs/evidence/D4.1/evidence-manifest.json` — known_limits「trusted research source manifest remains P0-01」 | 外部检索与下载未证。 |

**原型/正式证据**

- 正式层：`docs/execution/nl-012-long-film-performance/LONG_FILM_100_SHOT_ACCEPTANCE_PREPARATION.md`；`docs/execution/nl-008-workflow-reuse/reuse-registered-assets.json`

**剩余具体动作**

- 补一次分阶段取料留痕：先来源+缩略候选，再为确认脚本/所选方案下载。
- 补素材记录的「语义用途」与「缓存命中」字段级证据。
- 外部来源检索仍受 P0-01 阻塞，需 MAIN 裁定是否纳入 V1。

**备注**：本行的原文覆盖面远大于 intake 转述（「固定素材下载/来源用途」）。46 行把 a2/a3/a4 混在一句「重开—再导出」上，无法逐条核对。

---

### AD-E06

**原条款**（`docs/design/nl-004-realignment/history/docs/01_PRD.md` 第 115 行 · 9.4 原AD-E体验规格）

| 列 | 原文 |
|---|---|
| 用户操作与预期体验 | 提交本人录音或选择授权配音 |
| 验收条件 | 可试听、查看声音来源与费用；字幕/对齐版本关联；仅改画面不重算锁定旁白 |
| 关联 | P0-07,P1 |

镜像定位：`docs/01_PRD.md` 第 150 行（worker_worktree）；`docs/agent-driven-v1/history/pre-r4-implementation-design/docs__01_PRD.md` 第 151 行（canonical）；既有版本映射：`docs/design/nl-004-realignment/LEGACY_REQUIREMENT_MAP.md` 第 31 行（版本 V1+V2，NL 任务 NL-010（完整提交UI）；NL-004C现有配音复用，UX 分类 UX-声音与节奏（既有本人音色/授权配音与真实音轨）；完整提交UI V2不关闭）。

**版本切分**（既有分配：V1+V2）

- V1：提交本人录音或选择授权配音；可试听、查看声音来源与费用；字幕/对齐版本关联；仅改画面不重算锁定旁白
- V2：完整配音提交 UI 与授权配音来源
- V3：—

**intake 转述**（不是原文，仅供对账）：V1仅个人固定制作路径与最小可用交互，原扩展条款V2

**46 行对账行**：第 25 行，state `PERSONAL_V1_SUBSET_ONLY`，绑定说明：46 行文件的该行绑定建立在 intake 转述之上；本表按原条款重绑并给出逐条覆盖。

**逐条覆盖**（5 个原子动作）

| # | 原子验收动作 | 覆盖 | 证据 | 剩余具体动作 |
|---|---|---|---|---|
| AD-E06.1 | 提交本人录音的入口 | `COVERED_SUBSET` | `docs/execution/nl-012-long-film-performance/LONG_FILM_100_SHOT_ACCEPTANCE_PREPARATION.md` — §2.2 账本含全片旁白 wav（asset_ea99917d5…，39095 帧 / 1303.2 s，cleared / 不可商用） | 证明旁白作为已登记资产存在；不证明用户提交本人录音的入口。 |
| AD-E06.2 | 可试听 | `NOT_COVERED` | — | 无早期证据。需补一次试听操作留痕。 |
| AD-E06.3 | 查看声音来源与费用 | `NOT_COVERED` | `docs/execution/nl-012-long-film-performance/LONG_FILM_100_SHOT_ACCEPTANCE_PREPARATION.md` — 旁白 license 记录为「不可商用」，来源可查 | 「来源」在账本里可查；「费用」无证据。 |
| AD-E06.4 | 字幕/对齐版本关联 | `COVERED_SUBSET` | `docs/execution/nl-005-full-film-continuation/art-rollout-run-01/formal/chapters-storyboard.json` — subtitle_cues=448，fps=30<br>`docs/execution/nl-008-workflow-reuse/LIVE_EVIDENCE.md` — 「全解码证据有 4,549 帧、52 条单行字幕和五个文件的校验值」 | 字幕存在且与帧对齐；「字幕/对齐版本」的版本关联未证。 |
| AD-E06.5 | 仅改画面不重算锁定旁白（旁白哈希不变） | `COVERED_PROVEN` | `docs/evidence/D4.1/evidence-manifest.json` — no_write.narration_sha256_before_after_equal=true；regression.narration_unchanged=true<br>`docs/execution/nl-005-full-film-continuation/nl006-r8-review-run-02/HUMAN_REVIEW_RECEIPT.json` — r9 人工确认改镜后重开并核对输出 | — |

**原型/正式证据**

- 正式层：`docs/evidence/D4.1/evidence-manifest.json`

**剩余具体动作**

- 补本人录音提交入口与试听留痕。
- 补「声音来源 + 费用」在界面上的呈现证据。
- 补字幕/对齐的版本关联证据。

**备注**：「仅改画面不重算锁定旁白」是本条唯一被强证据覆盖的动作，且它同时是 P0-07 的核心承诺。

---

### AD-E07

**原条款**（`docs/design/nl-004-realignment/history/docs/01_PRD.md` 第 116 行 · 9.4 原AD-E体验规格）

| 列 | 原文 |
|---|---|
| 用户操作与预期体验 | Agent 组装出可播放初稿 |
| 验收条件 | 真实原生可编辑 clips、音轨、字幕；工作台播放工程，不以扁平 MP4 冒充可编辑工程 |
| 关联 | P0-03..05 |

镜像定位：`docs/01_PRD.md` 第 151 行（worker_worktree）；`docs/agent-driven-v1/history/pre-r4-implementation-design/docs__01_PRD.md` 第 152 行（canonical）；既有版本映射：`docs/design/nl-004-realignment/LEGACY_REQUIREMENT_MAP.md` 第 32 行（版本 V1+V2，NL 任务 NL-003/004D，UX 分类 UX-可见制作 / UX-导出与局部改）。

**版本切分**（既有分配：V1+V2）

- V1：Agent 组装出可播放初稿；真实原生可编辑 clips、音轨、字幕；工作台播放工程，不以扁平 MP4 冒充可编辑工程
- V2：扩展的可编辑工程能力
- V3：—

**intake 转述**（不是原文，仅供对账）：V1仅个人固定制作路径与最小可用交互，原扩展条款V2

**46 行对账行**：第 26 行，state `PERSONAL_V1_SUBSET_ONLY`，绑定说明：46 行文件的该行绑定建立在 intake 转述之上；本表按原条款重绑并给出逐条覆盖。

**逐条覆盖**（4 个原子动作）

| # | 原子验收动作 | 覆盖 | 证据 | 剩余具体动作 |
|---|---|---|---|---|
| AD-E07.1 | 真实原生可编辑 clips | `COVERED_PROVEN` | `docs/execution/nl-008-workflow-reuse/LIVE_EVIDENCE.md` — 第二份聊天新工程完成原生粗剪，全解码 4,549 帧<br>`docs/execution/nl-005-full-film-continuation/art-rollout-run-01/formal/full-film-native-reopen-proof.json` — 整片工程重开证据 | — |
| AD-E07.2 | 音轨与字幕真实存在 | `COVERED_PROVEN` | `docs/execution/nl-005-full-film-continuation/art-rollout-run-01/formal/chapters-storyboard.json` — shots=43，explainer_scenes=32，subtitle_cues=448，fps=30<br>`docs/execution/nl-007-personal-v1/runtime/pmi-verified-export.json` — PUBLISHED_FULL_DECODE_PASS，4549 帧，151.633333 s | — |
| AD-E07.3 | 工作台播放的是工程（可编辑），不是扁平 MP4 | `COVERED_PROVEN` | `docs/execution/nl-007-personal-v1/acceptance/BROWSER_REOPEN.md` — 浏览器重开检查（13061 B）<br>`docs/execution/nl-007-personal-v1/acceptance/browser-reopen-gen92-native-clip/browser-reopen-receipt.json` — BROWSER_REOPEN_ACK_PASS；project_id=project_ed2ee705…、revision=3、snapshot_id=b1c112d4…、native_sync=loaded、选区 2276—2760 帧、export state=ready、ack_is_fresh_versus_previous=true | — |
| AD-E07.4 | Agent 组装（不只是人工导入素材） | `COVERED_SUBSET` | `docs/execution/nl-008-workflow-reuse/PROGRESS.json` — prepared event 中发布的参考与改后分镜均已持久化 | 「组装」这一步的 Agent 参与记录只到准备事件，不构成逐镜组装链路的验收。 |

**原型/正式证据**

- 正式层：`docs/execution/nl-007-personal-v1/acceptance/BROWSER_REOPEN.md`；`docs/execution/nl-007-personal-v1/runtime/pmi-verified-export.json`

**剩余具体动作**

- 补「由 Agent 组装出初稿」的一次端到端留痕（准备 → 组装 → 原生打开 → 播放）。

**备注**：本行是 21 条中早期证据覆盖最扎实的一条之一：原生工程、完整解码、浏览器重开三类工件都在。

---

### AD-E08

**原条款**（`docs/design/nl-004-realignment/history/docs/01_PRD.md` 第 117 行 · 9.4 原AD-E体验规格）

| 列 | 原文 |
|---|---|
| 用户操作与预期体验 | 在片中选一镜说“换画面、保留旁白和时长” |
| 验收条件 | Agent 获得明确项目/选区版本；出现候选和真实前后预览、范围、保留项、许可/费用；旧选区失效要求重读 |
| 关联 | P0-05..09 |

镜像定位：`docs/01_PRD.md` 第 152 行（worker_worktree）；`docs/agent-driven-v1/history/pre-r4-implementation-design/docs__01_PRD.md` 第 153 行（canonical）；既有版本映射：`docs/design/nl-004-realignment/LEGACY_REQUIREMENT_MAP.md` 第 33 行（版本 V1+V2，NL 任务 NL-006，UX 分类 UX-正式采用 / UX-导出与局部改）。

**版本切分**（既有分配：V1+V2）

- V1：在片中选一镜说「换画面、保留旁白和时长」；Agent 获得明确项目/选区版本；出现候选和真实前后预览、范围、保留项、许可/费用；旧选区失效要求重读
- V2：多候选与影响面分析的完整能力
- V3：—

**intake 转述**（不是原文，仅供对账）：V1仅个人固定制作路径与最小可用交互，原扩展条款V2

**46 行对账行**：第 27 行，state `PERSONAL_V1_SUBSET_ONLY`，绑定说明：46 行文件的该行绑定建立在 intake 转述之上；本表按原条款重绑并给出逐条覆盖。

**逐条覆盖**（5 个原子动作）

| # | 原子验收动作 | 覆盖 | 证据 | 剩余具体动作 |
|---|---|---|---|---|
| AD-E08.1 | Agent 获得明确的项目/选区版本 | `COVERED_SUBSET` | `docs/evidence/D4.1/evidence-manifest.json` — known_limits「single registered-shot selection only」<br>`docs/execution/nl-005-full-film-continuation/nl006-r8-review-run-02/HUMAN_REVIEW_RECEIPT.json` — r9「可以实际定位镜头并复制带范围的修改要求」=true | 单镜选区已证；多选区/跨镜未证。 |
| AD-E08.2 | 出现候选与真实前后预览 | `COVERED_PROVEN` | `docs/execution/nl-008-workflow-reuse/accent-frame-evidence.json` — 同帧对比证明生产柱由琥珀色改为青绿<br>`docs/evidence/D4.1/artifacts/ui-comparison-1440.png` — 四视口对照截图 | — |
| AD-E08.3 | 显示范围与保留项 | `COVERED_SUBSET` | `docs/execution/nl-008-workflow-reuse/LIVE_EVIDENCE.md` — 「采用使用该次可信工作台决策返回的批准和新影响 ID，并核对实际事务提交的是同一个目标快照」 | 影响 ID 与批准存在；「保留项（旁白/时长）在界面上显式呈现」未逐项留痕。 |
| AD-E08.4 | 显示许可/费用 | `COVERED_SUBSET` | `docs/execution/nl-008-workflow-reuse/LIVE_EVIDENCE.md` — 首轮实际消费的受控参数是重点色（编译前定位到 scene-nl007-pmi / production / [1,2]）<br>`docs/evidence/D4.1/evidence-manifest.json` — real_runner.total_cost_usd=0.209945 | 费用有真实数值；许可在候选界面上的呈现未证。 |
| AD-E08.5 | 旧选区失效要求重读 | `NOT_COVERED` | — | 无早期证据；过期 revision 的 409 语义只在 WAVE2 测试族与未关闭的 Gate D4.2 范围内。需补一次「选区已过期 → 要求重读」的界面留痕。 |

**原型/正式证据**

- 正式层：`docs/execution/nl-008-workflow-reuse/accent-frame-evidence.json`

**剩余具体动作**

- 补「旧选区失效 → 要求重读」的一次真实留痕。
- 补候选界面上的许可/费用/保留项三项显式呈现的截图或事件记录。

**备注**：本条对应 R4-UX-03/R4-UX-04（原型已批、生产未放行），生产侧只到单镜。

---

### AD-E09

**原条款**（`docs/design/nl-004-realignment/history/docs/01_PRD.md` 第 118 行 · 9.4 原AD-E体验规格）

| 列 | 原文 |
|---|---|
| 用户操作与预期体验 | 确认修改，或拒绝/撤回 |
| 验收条件 | 准备阶段不改工程；确认后一次提交 revision+1；拒绝/失败+0；人工和 Agent 不重复提交 |
| 关联 | P0-09..10 |

镜像定位：`docs/01_PRD.md` 第 153 行（worker_worktree）；`docs/agent-driven-v1/history/pre-r4-implementation-design/docs__01_PRD.md` 第 154 行（canonical）；既有版本映射：`docs/design/nl-004-realignment/LEGACY_REQUIREMENT_MAP.md` 第 34 行（版本 V1+V2，NL 任务 NL-006，UX 分类 UX-正式采用 / UX-导出与局部改）。

**版本切分**（既有分配：V1+V2）

- V1：确认修改或拒绝/撤回；准备阶段不改工程；确认后一次提交 revision+1；拒绝/失败 +0；人工和 Agent 不重复提交
- V2：并发/冲突下的一致性扩展
- V3：—

**intake 转述**（不是原文，仅供对账）：V1仅个人固定制作路径与最小可用交互，原扩展条款V2

**46 行对账行**：第 28 行，state `PERSONAL_V1_SUBSET_ONLY`，绑定说明：46 行文件的该行绑定建立在 intake 转述之上；本表按原条款重绑并给出逐条覆盖。

**逐条覆盖**（4 个原子动作）

| # | 原子验收动作 | 覆盖 | 证据 | 剩余具体动作 |
|---|---|---|---|---|
| AD-E09.1 | 准备阶段不改工程 | `COVERED_PROVEN` | `docs/evidence/D4.1/evidence-manifest.json` — no_write.source/run/narration/revision 前后一致，write_actor_execute_count=0<br>`docs/execution/nl-008-workflow-reuse/cold-workbench-evidence/receipt.json` — route_write_performed=false | — |
| AD-E09.2 | 确认后一次提交 revision+1 | `COVERED_ENGINEERING_UNVERIFIED` | `docs/design/nl-004-realignment/history/docs/11_V1_Traceability.md` — W2.0–M4C 组合外审 PASS（WAVE2_EDITABLE_ADOPTION_READY），唯一 adopt 路由、原子 source 发布、revision/impact/projection/ledger/outbox/idempotency 同事务<br>`docs/design/nl-004-realignment/history/docs/05_Acceptance_Plan.md` — C.1.3「采用复用 typed media.replace，revision 恰好 +1」仍为未勾选项 | 工程证据成立但 Gate D4.2 未关闭、无人验；需在集中验收用真实工程走一次 revision 恰好 +1。 |
| AD-E09.3 | 拒绝/失败 +0 | `COVERED_ENGINEERING_UNVERIFIED` | `docs/evidence/D4.1/evidence-manifest.json` — D4.1 全部走 no_write 路径<br>`docs/execution/nl-009-driver-resilience/isolated-delivery-failure.json` — 失败结算 RENDER_EXIT_FAILED | 失败被如实结算已证；「拒绝后 revision 不变」未在同一次会话里被逐项核对。 |
| AD-E09.4 | 人工与 Agent 不重复提交（唯一 Coordinator） | `COVERED_ENGINEERING_UNVERIFIED` | `docs/execution/nl-008-workflow-reuse/sample-coordinator-applied.json` — Coordinator 采用回执<br>`docs/execution/nl-009-driver-resilience/isolated-delivery-replay.json` — 相同请求重放仍指向原任务 | 幂等与唯一写入点有工程证据；未人验。 |

**原型/正式证据**

- 原型层：`docs/agent-driven-v1/s0-r4/prototype.html` — R4-UX-04 只在原型层被批准
- 正式层：`docs/evidence/D4.1/evidence-manifest.json`；`docs/execution/nl-009-driver-resilience/isolated-delivery-replay.json`

**剩余具体动作**

- 在真实工程上走一次「确认 → revision 恰好 +1」，并记录拒绝与失败各一次。
- 人工同时编辑与 Agent 提交并行一次，证明不重复提交。

**备注**：R4-UX-04 明确「取消确认无写入；批准后经唯一 Coordinator 提交，恰好 revision+1」，是本条的正式判据来源。

---

### AD-E10

**原条款**（`docs/design/nl-004-realignment/history/docs/01_PRD.md` 第 119 行 · 9.4 原AD-E体验规格）

| 列 | 原文 |
|---|---|
| 用户操作与预期体验 | Agent 中断、换窗口或换驱动继续 |
| 验收条件 | 项目与任务可重开，读取检查点继续；已完成任务不重算，未知付费结果不盲重试 |
| 关联 | NFR-02..03 |

镜像定位：`docs/01_PRD.md` 第 154 行（worker_worktree）；`docs/agent-driven-v1/history/pre-r4-implementation-design/docs__01_PRD.md` 第 155 行（canonical）；既有版本映射：`docs/design/nl-004-realignment/LEGACY_REQUIREMENT_MAP.md` 第 35 行（版本 V1+V2，NL 任务 NL-006/009，UX 分类 UX-正式采用 / UX-可见制作）。

**版本切分**（既有分配：V1+V2）

- V1：Agent 中断、换窗口或换驱动继续；项目与任务可重开、读取检查点继续；已完成任务不重算；未知付费结果不盲重试
- V2：多驱动/多窗口的一般化恢复
- V3：—

**intake 转述**（不是原文，仅供对账）：V1仅个人固定制作路径与最小可用交互，原扩展条款V2

**46 行对账行**：第 29 行，state `PERSONAL_V1_SUBSET_ONLY`，绑定说明：46 行文件的该行绑定建立在 intake 转述之上；本表按原条款重绑并给出逐条覆盖。

**逐条覆盖**（4 个原子动作）

| # | 原子验收动作 | 覆盖 | 证据 | 剩余具体动作 |
|---|---|---|---|---|
| AD-E10.1 | 中断后可继续（读取检查点） | `COVERED_ENGINEERING_UNVERIFIED` | `docs/execution/nl-009-driver-resilience/isolated-delivery-interruption.json` — 专属渲染子进程被 SIGTERM，首次任务结算 RENDER_EXIT_FAILED<br>`docs/execution/nl-009-driver-resilience/isolated-delivery-recovered-ui.json` — 恢复后的界面状态<br>`docs/execution/nl-007-personal-v1/acceptance/REOPEN_ACCEPTANCE.md` — 重开验收 | 工程链路成立；NL-009 human_acceptance=false，人工验收被显式延后到 NL-014。 |
| AD-E10.2 | 已完成任务不重算 | `COVERED_ENGINEERING_UNVERIFIED` | `docs/execution/nl-009-driver-resilience/isolated-delivery-replay.json` — 相同请求重放仍指向原任务<br>`docs/execution/nl-009-driver-resilience/isolated-delivery-media-verified.json` — 恢复后交付完整解码通过（4549/4549 帧，151.633333 s） | — |
| AD-E10.3 | 未知付费结果不盲重试 | `COVERED_ENGINEERING_UNVERIFIED` | `docs/execution/nl-008-workflow-reuse/LIVE_EVIDENCE.md` — 「正式导出第一次由资源监督器终止，原因为 WSL_MEMORY_RESERVE … 原 Job 进入 attention，Run 提示 retry_failed_step；工作台为同一范围重新授权，已发送第二次正式任务，保留原失败和首次启动回执」 | 重试前先对账已证；「未知付费结果」的账单侧证据仍缺。 |
| AD-E10.4 | 换窗口 / 换驱动继续 | `COVERED_SUBSET` | `docs/execution/nl-008-workflow-reuse/cold-workbench-evidence/receipt.json` — 冷启动后读回 version_1 / version_2<br>`docs/execution/nl-009-driver-resilience/ACCEPTANCE_READY.json` — isolated-active-version-durable-job.json 等工件 | 冷重开与版本续跑已证；「换驱动」（不同 Agent 客户端）未证。 |

**原型/正式证据**

- 正式层：`docs/execution/nl-009-driver-resilience/isolated-delivery-interruption.json`；`docs/execution/nl-007-personal-v1/acceptance/REOPEN_ACCEPTANCE.md`

**剩余具体动作**

- 由用户在集中验收中真实触发一次中断/恢复（NL-009 明确要求人触发）。
- 补「换驱动」一次：换一个 Agent 客户端读取检查点继续。

**备注**：本条与 AD-E11 在早期证据里共用同一批 NL-009/NL-007 工件，但原文动作不同（一个讲 Agent 侧，一个讲工作台/后台侧），不可互相代替。

---

### AD-E11

**原条款**（`docs/design/nl-004-realignment/history/docs/01_PRD.md` 第 120 行 · 9.4 原AD-E体验规格）

| 列 | 原文 |
|---|---|
| 用户操作与预期体验 | 关工作台后继续后台任务，重新打开 |
| 验收条件 | 状态、错误、预览、已确认决定可恢复；停止服务通过独立动作，不能关窗即删生产工程 |
| 关联 | P0-11,NFR-02 |

镜像定位：`docs/01_PRD.md` 第 155 行（worker_worktree）；`docs/agent-driven-v1/history/pre-r4-implementation-design/docs__01_PRD.md` 第 156 行（canonical）；既有版本映射：`docs/design/nl-004-realignment/LEGACY_REQUIREMENT_MAP.md` 第 36 行（版本 V1+V2，NL 任务 NL-006，UX 分类 UX-正式采用 / UX-资源与服务）。

**版本切分**（既有分配：V1+V2）

- V1：关工作台后继续后台任务、重新打开；状态/错误/预览/已确认决定可恢复；停止服务通过独立动作；不能关窗即删生产工程
- V2：完整崩溃恢复矩阵
- V3：—

**intake 转述**（不是原文，仅供对账）：V1仅个人固定制作路径与最小可用交互，原扩展条款V2

**46 行对账行**：第 30 行，state `PERSONAL_V1_SUBSET_ONLY`，绑定说明：46 行文件的该行绑定建立在 intake 转述之上；本表按原条款重绑并给出逐条覆盖。

**逐条覆盖**（4 个原子动作）

| # | 原子验收动作 | 覆盖 | 证据 | 剩余具体动作 |
|---|---|---|---|---|
| AD-E11.1 | 状态、错误、预览、已确认决定可恢复 | `COVERED_PROVEN` | `docs/execution/nl-008-workflow-reuse/cold-workbench-evidence/receipt.json` — 冷启动后读回 version_1 / version_2，route_write_performed=false<br>`docs/execution/nl-007-personal-v1/acceptance/BROWSER_REOPEN.md` — 浏览器重开检查（13061 B）<br>`docs/execution/nl-008-workflow-reuse/LIVE_EVIDENCE.md` — 「冷重开后从持久化事件和事务事实读回实际复用绑定、刷新后的采用计划、锁和批准的消费事务」 | — |
| AD-E11.2 | 停止服务通过独立动作（不随关窗发生） | `COVERED_SUBSET` | `docs/execution/nl-009-driver-resilience/generation98-resource-reconciliation.json` — 资源停止后监督器清理自有进程、Host 换代、旧任务结算证据齐备后重新授权 | 「独立停止动作」有资源侧证据；用户侧的停止入口未逐项留痕。 |
| AD-E11.3 | 关窗不删除生产工程 | `COVERED_PROVEN` | `docs/execution/nl-009-driver-resilience/generation98-resource-reconciliation.json` — 资源停止后工程与任务证据仍在，可重新授权续跑<br>`docs/execution/nl-005-full-film-continuation/art-rollout-run-01/formal/full-film-native-reopen-proof.json` — 整片工程重开证据 | — |
| AD-E11.4 | 错误可恢复（错误态本身也被恢复） | `COVERED_SUBSET` | `docs/execution/nl-009-driver-resilience/isolated-delivery-failed-ui.json` — 失败态界面结构化原因<br>`docs/execution/nl-009-driver-resilience/isolated-delivery-recovered-ui.json` — 恢复后界面 | 错误与恢复都被观察并留档，但无人工确认。 |

**原型/正式证据**

- 正式层：`docs/execution/nl-008-workflow-reuse/cold-workbench-evidence/receipt.json`；`docs/execution/nl-009-driver-resilience/generation98-resource-reconciliation.json`

**剩余具体动作**

- 补用户侧「停止服务」独立入口的操作留痕。
- 由人确认一次「关窗—重开—状态/错误/预览/已确认决定」全部恢复。

**备注**：—

---

### AD-E12

**原条款**（`docs/design/nl-004-realignment/history/docs/01_PRD.md` 第 121 行 · 9.4 原AD-E体验规格）

| 列 | 原文 |
|---|---|
| 用户操作与预期体验 | 同时手工编辑或启动第二个 Agent |
| 验收条件 | 默认一个活动驱动租约；接管有记录；仍校验 base/锁/审批，旧驱动与旧预览不得覆盖新状态 |
| 关联 | P0-07..10 |

镜像定位：`docs/01_PRD.md` 第 156 行（worker_worktree）；`docs/agent-driven-v1/history/pre-r4-implementation-design/docs__01_PRD.md` 第 157 行（canonical）；既有版本映射：`docs/design/nl-004-realignment/LEGACY_REQUIREMENT_MAP.md` 第 37 行（版本 V2，NL 任务 NL-009，UX 分类 后置V2扩展体验；当前不关闭）。

**版本切分**（既有分配：V2）

- V1：—（本条按既有分配不在 V1 范围）
- V2：同时手工编辑或启动第二个 Agent；默认一个活动驱动租约；接管有记录；仍校验 base/锁/审批；旧驱动与旧预览不得覆盖新状态
- V3：—

**intake 转述**（不是原文，仅供对账）：原完整体验规格后置V2

**46 行对账行**：第 31 行，state `MISSING_OR_PENDING_NL010_013`，绑定说明：46 行文件的该行绑定建立在 intake 转述之上；本表按原条款重绑并给出逐条覆盖。

**逐条覆盖**（4 个原子动作）

| # | 原子验收动作 | 覆盖 | 证据 | 剩余具体动作 |
|---|---|---|---|---|
| AD-E12.1 | 默认一个活动驱动租约 | `COVERED_SUBSET` | `docs/execution/nl-009-driver-resilience/ACCEPTANCE_READY.json` — isolated-delivery 独占渲染与资源监督器工件<br>`docs/execution/nl-011-queue-recovery/A4_SHARED_MEDIA_ADMISSION_RECEIPT.md` — 准入策略常量与类型，Job 权威内的共享媒体准入（实施者自报） | A4 是实施者自报、未放行；并发租约互斥在正式链路上未人验。 |
| AD-E12.2 | 接管有记录 | `COVERED_ENGINEERING_UNVERIFIED` | `docs/execution/nl-009-driver-resilience/generation98-resource-reconciliation.json` — 重新授权与换代记录<br>`docs/execution/nl-009-driver-resilience/isolated-delivery-reauthorization-ui.json` — 重新授权界面 | 接管/重新授权在工程上留痕，无人工确认。 |
| AD-E12.3 | 仍校验 base/锁/审批 | `COVERED_ENGINEERING_UNVERIFIED` | `docs/design/nl-004-realignment/history/docs/11_V1_Traceability.md` — W2.0–M4C 组合外审 PASS；影响/锁/批准与 outbox/idempotency 同事务<br>`docs/design/nl-004-realignment/history/docs/05_Acceptance_Plan.md` — C.1.3 影响批准、typed media.replace、revision +1 仍未勾选 | Gate D4.2 未关闭、未人验。 |
| AD-E12.4 | 旧驱动与旧预览不得覆盖新状态 | `COVERED_SUBSET` | `docs/execution/nl-008-workflow-reuse/LIVE_EVIDENCE.md` — 「原 Job 进入 attention … 保留原失败和首次启动回执」，旧任务未被静默覆盖 | 旧任务隔离已证；「旧预览」不得覆盖新状态未证。 |

**原型/正式证据**

- 正式层：`docs/execution/nl-009-driver-resilience/generation98-resource-reconciliation.json`；`docs/execution/nl-011-queue-recovery/A4_SHARED_MEDIA_ADMISSION_RECEIPT.md`

**剩余具体动作**

- 补一次「人工同时编辑 + 第二个 Agent 接管」的真实并发用例，并记录接管。
- 补旧预览不覆盖新状态的界面留痕。
- 裁定 A4 这类实施者自报收据能否计入本条证据（按 lane 规则不得自签外审）。

**备注**：46 行文件把本行判为 MISSING_OR_PENDING_NL010_013；按原文，本行有部分工程证据（NL-009/NL-011），但都未人验，state 应落在 ENGINEERING_NOT_HUMAN_VERIFIED 附近而非「无原文」。

---

### AD-E13

**原条款**（`docs/design/nl-004-realignment/history/docs/01_PRD.md` 第 122 行 · 9.4 原AD-E体验规格）

| 列 | 原文 |
|---|---|
| 用户操作与预期体验 | 审阅 8 标题、4 封面候选 |
| 验收条件 | 基于正文事实；展示来源/生成标记及不一致风险；用户选择落盘，Agent 可读取 |
| 关联 | P0-12 |

镜像定位：`docs/01_PRD.md` 第 157 行（worker_worktree）；`docs/agent-driven-v1/history/pre-r4-implementation-design/docs__01_PRD.md` 第 158 行（canonical）；既有版本映射：`docs/design/nl-004-realignment/LEGACY_REQUIREMENT_MAP.md` 第 38 行（版本 V2，NL 任务 NL-010，UX 分类 后置V2扩展体验；当前不关闭）。

**版本切分**（既有分配：V2）

- V1：—（本条按既有分配不在 V1 范围）
- V2：审阅 8 标题、4 封面候选；基于正文事实；展示来源/生成标记及不一致风险；用户选择落盘，Agent 可读取
- V3：—

**intake 转述**（不是原文，仅供对账）：原完整体验规格后置V2

**46 行对账行**：第 32 行，state `MISSING_OR_PENDING_NL010_013`，绑定说明：46 行文件的该行绑定建立在 intake 转述之上；本表按原条款重绑并给出逐条覆盖。

**逐条覆盖**（5 个原子动作）

| # | 原子验收动作 | 覆盖 | 证据 | 剩余具体动作 |
|---|---|---|---|---|
| AD-E13.1 | 生成 8 个标题候选 | `NOT_COVERED` | `docs/design/nl-004-realignment/history/docs/05_Acceptance_Plan.md` — E 节「生成 8 个标题候选和至少 4 个封面方向；最终项经人工确认」为未勾选项 | 无候选工件；需真实生成并留存候选集。 |
| AD-E13.2 | 至少 4 个封面方向 | `NOT_COVERED` | `docs/design/nl-004-realignment/history/docs/05_Acceptance_Plan.md` — 同上，未勾选 | — |
| AD-E13.3 | 基于正文事实（标题/封面与正文一致） | `NOT_COVERED` | — | 需逐条候选标注其正文依据。 |
| AD-E13.4 | 展示来源/生成标记及不一致风险 | `NOT_COVERED` | — | 需一次不一致提示的真实留痕。 |
| AD-E13.5 | 用户选择落盘且 Agent 可读取 | `NOT_COVERED` | `docs/execution/nl-008-workflow-reuse/actual-route-drafts.json` — 路线草稿的发布/版本机制可作落盘通道的参考实现 | 落盘通道有参考实现，但标题/封面候选区未建；需补选择落盘 + Agent 读取的一条链路。 |

**剩余具体动作**

- 真实生成 8 标题 + 4 封面候选并留存候选集与来源标记。
- 补不一致风险提示与人工确认留痕。
- 补「用户选择落盘 → Agent 可读取」的链路证据。

**备注**：本条是 21 条里原文最具体、证据最空的一条：验收条件里带明确数量（8/4）与明确派生关系（基于正文事实），可以直接作为集中验收的用例清单。

---

### AD-E14

**原条款**（`docs/design/nl-004-realignment/history/docs/01_PRD.md` 第 123 行 · 9.4 原AD-E体验规格）

| 列 | 原文 |
|---|---|
| 用户操作与预期体验 | 检查并导出影片与附属文件 |
| 验收条件 | QC pass/warn/block/NA；阻断项不能发正式交付；MP4/字幕/来源许可/封面标题/版本费用记录绑定已提交 snapshot |
| 关联 | P0-11..13 |

镜像定位：`docs/01_PRD.md` 第 158 行（worker_worktree）；`docs/agent-driven-v1/history/pre-r4-implementation-design/docs__01_PRD.md` 第 159 行（canonical）；既有版本映射：`docs/design/nl-004-realignment/LEGACY_REQUIREMENT_MAP.md` 第 39 行（版本 V1+V2，NL 任务 NL-005/007，UX 分类 UX-复做与V1 / UX-导出与局部改）。

**版本切分**（既有分配：V1+V2）

- V1：检查并导出影片与附属文件；QC pass/warn/block/NA；阻断项不能发正式交付；MP4/字幕/来源许可/封面标题/版本费用记录绑定已提交 snapshot
- V2：完整 QC 规则平台
- V3：—

**intake 转述**（不是原文，仅供对账）：V1仅个人固定制作路径与最小可用交互，原扩展条款V2

**46 行对账行**：第 33 行，state `PERSONAL_V1_SUBSET_ONLY`，绑定说明：46 行文件的该行绑定建立在 intake 转述之上；本表按原条款重绑并给出逐条覆盖。

**逐条覆盖**（7 个原子动作）

| # | 原子验收动作 | 覆盖 | 证据 | 剩余具体动作 |
|---|---|---|---|---|
| AD-E14.1 | QC 四态（pass/warn/block/NA）分类 | `NOT_COVERED` | `docs/execution/nl-008-workflow-reuse/LIVE_EVIDENCE.md` — 「第二次正式任务到达 succeeded，Host 交付为 ready / qc passed」 | 只出现一个 qc passed 状态；四态分类与 block/NA 的界面呈现未证。 |
| AD-E14.2 | 阻断项不能发正式交付 | `NOT_COVERED` | — | 需一次「存在 block 项 → 正式交付不可用并显示原因」的真实用例。 |
| AD-E14.3 | MP4 与附属文件一起交付并绑定已提交 snapshot | `COVERED_SUBSET` | `docs/execution/nl-007-personal-v1/runtime/pmi-verified-export.json` — 交付绑定 generation 92 的已提交快照，4549 帧完整解码<br>`docs/execution/nl-007-personal-v1/acceptance/EXPORT_COMPARISON.md` — 两版交付对照（10030 B） | MP4 与 snapshot 的绑定已证；附属文件清单（字幕/来源许可/封面标题/版本费用记录）未证。 |
| AD-E14.4 | 字幕文件随交付 | `COVERED_SUBSET` | `docs/execution/nl-008-workflow-reuse/LIVE_EVIDENCE.md` — 「全解码证据有 4,549 帧、52 条单行字幕和五个文件的校验值」 | 字幕存在并可校验；随交付包一起发出的事实未逐项确认。 |
| AD-E14.5 | 来源/许可清单随交付 | `COVERED_SUBSET` | `docs/execution/nl-012-long-film-performance/LONG_FILM_100_SHOT_ACCEPTANCE_PREPARATION.md` — §2.1 55 条视频 license.status=cleared，权利记录在 chapters-review-media/rights-quality.json | 权利记录存在；是否进入正式交付包未证。 |
| AD-E14.6 | 封面/标题随交付 | `NOT_COVERED` | — | 与 AD-E13 同源，未证。 |
| AD-E14.7 | 版本与费用记录随交付 | `COVERED_SUBSET` | `docs/evidence/D4.1/evidence-manifest.json` — real_runner.total_cost_usd=0.209945、duration_ms=47454 | 费用数值存在；随交付包固化未证。 |

**原型/正式证据**

- 正式层：`docs/execution/nl-007-personal-v1/acceptance/EXPORT_COMPARISON.md`；`docs/execution/nl-007-personal-v1/runtime/pmi-verified-export.json`

**剩余具体动作**

- 补 QC 四态（pass/warn/block/NA）各一次的界面与判定留痕。
- 补一次阻断项阻断正式交付的负例。
- 补完整交付包清单核对（MP4 + 字幕 + 来源许可 + 封面标题 + 版本费用 + snapshot 绑定）。

**备注**：本条与 P0-13「基本音画字幕/缺材检查 V1；完整 QC 规则平台 V2」对应；原文把「阻断项不能发正式交付」写成了无条件要求，不是 V2-only。

---

### AD-E15

**原条款**（`docs/design/nl-004-realignment/history/docs/01_PRD.md` 第 124 行 · 9.4 原AD-E体验规格）

| 列 | 原文 |
|---|---|
| 用户操作与预期体验 | 现有工作台顶部新增可折叠横向工作流Bar，显示节点、状态、依赖和输入输出，复用原操作入口 |
| 验收条件 | 点击节点复查脚本/素材/声音/预览及其版本，编辑与批准由原导演入口或外部Agent发起；变更形成版本并显示受影响下游，确认后只重跑相关分支；不把业务流程图变成必须会用的 Comfy 节点编辑器 |
| 关联 | NFR-03,06 |

镜像定位：`docs/01_PRD.md` 第 159 行（worker_worktree）；`docs/agent-driven-v1/history/pre-r4-implementation-design/docs__01_PRD.md` 第 160 行（canonical）；既有版本映射：`docs/design/nl-004-realignment/LEGACY_REQUIREMENT_MAP.md` 第 40 行（版本 V1+V2，NL 任务 NL-006，UX 分类 UX-可见制作（R4仍约束））。

**版本切分**（既有分配：V1+V2）

- V1：顶部可折叠横向工作流 Bar，显示节点/状态/依赖/输入输出，复用原操作入口；点击节点复查脚本/素材/声音/预览及其版本；变更形成版本并显示受影响下游；确认后只重跑相关分支；不把业务流程图变成必须会用的 Comfy 节点编辑器
- V2：扩展的分支重跑与下游影响面
- V3：—

**intake 转述**（不是原文，仅供对账）：V1仅个人固定制作路径与最小可用交互，原扩展条款V2

**46 行对账行**：第 34 行，state `PERSONAL_V1_SUBSET_ONLY`，绑定说明：46 行文件的该行绑定建立在 intake 转述之上；本表按原条款重绑并给出逐条覆盖。

**逐条覆盖**（6 个原子动作）

| # | 原子验收动作 | 覆盖 | 证据 | 剩余具体动作 |
|---|---|---|---|---|
| AD-E15.1 | 顶部可折叠横向 Bar，显示节点/状态/依赖/输入输出 | `COVERED_PROVEN_PROTOTYPE_ONLY` | `docs/agent-driven-v1/s0-r4/prototype.html` — 原型（9791 B），人工批准对象<br>`docs/agent-driven-v1/s0-r4/FREEZE.json` — state=HUMAN_APPROVED_TARGET，productionRelease=NOT_RELEASED，productionAcceptance=NOT_RUN<br>`docs/agent-driven-v1/s0-r4/APPROVAL.json` — scope=V1 frontend target experience; not production feature acceptance；productCasesStatus=NOT_RUN<br>`docs/agent-driven-v1/s0-r4/layout-1440-collapsed.png` — 折叠布局截图<br>`docs/agent-driven-v1/s0-r4/layout-1440-expanded.png` — 展开布局截图 | 只有原型层证据；生产实现未放行。 |
| AD-E15.2 | 复用原操作入口（不重写导演入口） | `COVERED_SUBSET` | `docs/execution/nl-008-workflow-reuse/LIVE_EVIDENCE.md` — 工作台复用真实路由卡、预览差异与历史读回 | 生产工作台存在阶段视图；Bar 组件本身无生产证据。 |
| AD-E15.3 | 点击节点复查脚本/素材/声音/预览及其版本 | `COVERED_PROVEN_PROTOTYPE_ONLY` | `docs/agent-driven-v1/s0-r4/01-intent.png` — 原型截图<br>`docs/agent-driven-v1/V1_FRONTEND_EXIT_GATE.md` — R4-UX-07「顶部工作流可折叠、横向布局；展开能定位当前阶段」 | 原型已批，生产未放行（对应 R4-UX-07 仍是待验收项）。 |
| AD-E15.4 | 变更形成版本并显示受影响下游 | `COVERED_SUBSET` | `docs/execution/nl-008-workflow-reuse/LIVE_EVIDENCE.md` — 采用影响与新影响 ID 的刷新与等价核对 | 影响计算在工程上存在；「受影响下游」在界面上的呈现未证。 |
| AD-E15.5 | 确认后只重跑相关分支 | `NOT_COVERED` | — | 无早期证据；需一次局部重跑而全片不重算的证据。 |
| AD-E15.6 | 不把业务流程图变成必须会用的 Comfy 节点编辑器 | `COVERED_PROVEN_PROTOTYPE_ONLY` | `docs/agent-driven-v1/s0-r4/05-system-nonmodal.png` — 非模态系统面板原型<br>`docs/agent-driven-v1/V1_FRONTEND_EXIT_GATE.md` — 变更控制段禁止退化成节点编辑器堆叠 | 原型约束已写进门限；生产需在评审时逐项核对。 |

**原型/正式证据**

- 原型层：`docs/agent-driven-v1/s0-r4/prototype.html`；`docs/agent-driven-v1/s0-r4/FREEZE.json`；`docs/agent-driven-v1/s0-r4/APPROVAL.json`；`docs/agent-driven-v1/s0-r4/browser-check.json`

**剩余具体动作**

- 按 R4-UX-07 在生产实现上逐项取证（折叠态仍有目标/等待状态；展开不写工程；未知进度不造百分比；断线保留最后时间）。
- 补「只重跑相关分支」的局部重跑证据。

**备注**：本行是「原型已批 / 生产未放行」最典型的一条：R4 门限文件明写「前端目标原型 HUMAN_APPROVED；产品真实体验 NOT_RUN；生产实现 NOT_RELEASED」。

---

### AD-E16

**原条款**（`docs/design/nl-004-realignment/history/docs/01_PRD.md` 第 125 行 · 9.4 原AD-E体验规格）

| 列 | 原文 |
|---|---|
| 用户操作与预期体验 | 完成完整 10–15 分钟项目并记录反馈 |
| 验收条件 | 20+镜、3处局部修改、重开、恢复、双导出；风格版本/评论锚点/成本可追踪；三个驱动兼容状态逐个披露 |
| 关联 | P1,NFR-04..05 |

镜像定位：`docs/01_PRD.md` 第 160 行（worker_worktree）；`docs/agent-driven-v1/history/pre-r4-implementation-design/docs__01_PRD.md` 第 161 行（canonical）；既有版本映射：`docs/design/nl-004-realignment/LEGACY_REQUIREMENT_MAP.md` 第 41 行（版本 V3，NL 任务 NL-012/013/014，UX 分类 完整风格/长片/多驱动体验V3；当前不关闭）。

**版本切分**（既有分配：V3）

- V1：—（本条按既有分配不在 V1 范围）
- V2：—
- V3：完成完整 10–15 分钟项目并记录反馈：20+ 镜、3 处局部修改、重开、恢复、双导出；风格版本/评论锚点/成本可追踪；三个驱动兼容状态逐个披露

**intake 转述**（不是原文，仅供对账）：长片/风格/多驱动综合体验

**46 行对账行**：第 35 行，state `MISSING_OR_PENDING_NL010_013`，绑定说明：46 行文件的该行绑定建立在 intake 转述之上；本表按原条款重绑并给出逐条覆盖。

**逐条覆盖**（8 个原子动作）

| # | 原子验收动作 | 覆盖 | 证据 | 剩余具体动作 |
|---|---|---|---|---|
| AD-E16.1 | 完整 10–15 分钟项目 | `COVERED_PREPARATION_ONLY` | `docs/execution/nl-012-long-film-performance/BASELINE_AND_GATE_PREPARATION.md` — 处于准备状态，未执行重型实验<br>`docs/execution/nl-012-long-film-performance/T2_INTERRUPTED_INTAKE_REVIEW.md` — 已封存 21:43 六章成片与原 10–15 分钟母工程用例分别保留，100+ 镜工程仍需全部验证 | 长片母工程用例存在但未按本条验收；100+ 镜/性能/恢复/导出全部待验。 |
| AD-E16.2 | 20+ 镜 | `COVERED_SUBSET` | `docs/execution/nl-005-full-film-continuation/art-rollout-run-01/formal/chapters-storyboard.json` — shots=43（r8 六章分镜） | 43 镜是 r8 章节分镜，不是本条要求的 20+ 镜长片体验验收（且镜头独立性另案，见下）。 |
| AD-E16.3 | 3 处局部修改 | `COVERED_SUBSET` | `docs/execution/nl-005-full-film-continuation/nl006-r8-review-run-02/HUMAN_REVIEW_RECEIPT.json` — r9 人工确认改镜并重开核对 | 只有一处人工确认的改镜；不是同片三处的连续用例。 |
| AD-E16.4 | 重开、恢复、双导出 | `COVERED_PROVEN` | `docs/execution/nl-007-personal-v1/runtime/original-verified-export-retry2.json` — generation 91 导出<br>`docs/execution/nl-007-personal-v1/runtime/pmi-verified-export.json` — generation 92 导出（两个不同 job 与两个不同 generation）<br>`docs/execution/nl-007-personal-v1/acceptance/REOPEN_ACCEPTANCE.md` — 重开验收 | 双导出与重开在个人 V1 短片上成立；长片上的同三项未证。 |
| AD-E16.5 | 风格版本可追踪 | `COVERED_PREPARATION_ONLY` | `docs/execution/nl-013-style-and-finishing/FUNCTIONAL_ACCEPTANCE_PREPARATION.md` — 账号风格与版本一行明确列出「要补的实证」 | 文档明示未代签新的人工艺术质量结论。 |
| AD-E16.6 | 评论锚点可追踪 | `COVERED_PREPARATION_ONLY` | `docs/execution/nl-013-style-and-finishing/FUNCTIONAL_ACCEPTANCE_PREPARATION.md` — 章节评论与反馈锚点一行明确列出「要补的实证」 | — |
| AD-E16.7 | 成本可追踪 | `COVERED_SUBSET` | `docs/evidence/D4.1/evidence-manifest.json` — real_runner.total_cost_usd=0.209945<br>`docs/execution/nl-008-workflow-reuse/LIVE_EVIDENCE.md` — 首轮实际消费的受控参数与真实 Host 交付记录 | 成本数值可记；长片全流程成本账未证。 |
| AD-E16.8 | 三个驱动兼容状态逐个披露 | `NOT_COVERED` | — | 无任何端到端记录。 |

**剩余具体动作**

- 冻结 164 个互异 take 清单并逐镜视觉确认（c02 缺 613 帧 / 20.4 s）。
- 在长片上跑 20+ 镜 / 3 处局部修改 / 重开 / 恢复 / 双导出完整用例。
- 风格版本、评论锚点、成本三项各补一次正式人工签署。
- 三个驱动兼容状态逐个披露。

**备注**：长片侧的结论必须引用 T1 的实测否决（108 窗口方案 98/108 重复、最多 42 互异），不得引用原计划口径。

---

### AD-E17

**原条款**（`docs/design/nl-004-realignment/history/docs/01_PRD.md` 第 126 行 · 9.4 原AD-E体验规格）

| 列 | 原文 |
|---|---|
| 用户操作与预期体验 | 选择本地 AI 生图/生视频来补概念画面与镜头素材 |
| 验收条件 | 注册本机 ComfyUI 模板后，用户调语义参数并看草图→短预览→正式结果；模型/工作流/seed/输入版本可追溯，结果经资产验证后再采用；模板存在不等于可运行 |
| 关联 | P0-08,P1 |

镜像定位：`docs/01_PRD.md` 第 161 行（worker_worktree）；`docs/agent-driven-v1/history/pre-r4-implementation-design/docs__01_PRD.md` 第 162 行（canonical）；既有版本映射：`docs/design/nl-004-realignment/LEGACY_REQUIREMENT_MAP.md` 第 42 行（版本 V1+V2，NL 任务 NL-004/005/007，UX 分类 UX-复做与V1（已有Comfy一图一视频真实能力）/ UX-图解适用）。

**版本切分**（既有分配：V1+V2）

- V1：选择本地 AI 生图/生视频补概念画面与镜头素材；注册本机 ComfyUI 模板；调语义参数并看草图→短预览→正式结果；模型/工作流/seed/输入版本可追溯；结果经资产验证后再采用；模板存在不等于可运行
- V2：生成服务适配的完整能力
- V3：—

**intake 转述**（不是原文，仅供对账）：V1仅个人固定制作路径与最小可用交互，原扩展条款V2

**46 行对账行**：第 36 行，state `PERSONAL_V1_SUBSET_ONLY`，绑定说明：46 行文件的该行绑定建立在 intake 转述之上；本表按原条款重绑并给出逐条覆盖。

**逐条覆盖**（5 个原子动作）

| # | 原子验收动作 | 覆盖 | 证据 | 剩余具体动作 |
|---|---|---|---|---|
| AD-E17.1 | 注册本机 ComfyUI 模板 | `NOT_COVERED` | — | NL-005..013 早期证据集内没有 ComfyUI 模板注册记录；仓库内 Comfy 字样只出现在已被取代的 A/implementation-20261111 历史树中，不构成验收证据。 |
| AD-E17.2 | 用户调语义参数并看草图→短预览→正式结果三级结果 | `NOT_COVERED` | — | 无早期证据。 |
| AD-E17.3 | 模型/工作流/seed/输入版本可追溯 | `NOT_COVERED` | — | 无早期证据。 |
| AD-E17.4 | 结果经资产验证后再采用 | `COVERED_SUBSET` | `docs/execution/nl-012-long-film-performance/LONG_FILM_100_SHOT_ACCEPTANCE_PREPARATION.md` — §2.1 资产登记时 blob_matches_fact_sha256 全为真、blob_path_present=true、55/55 ffprobe 通<br>`docs/execution/nl-009-driver-resilience/observe-system-panel.py` — 资产验证用受控工具（本地台账） | 资产验证这一步在台账侧成立；「生成结果的资产验证后再采用」未证。 |
| AD-E17.5 | 模板存在不等于可运行（需探测） | `COVERED_SUBSET` | `docs/execution/nl-009-driver-resilience/observe-system-panel.py` — 系统面板对模型/服务状态的探测与未知态处理 | 探测机制在 NL-009 有工程证据；Comfy 模板的就绪/未知态无实例。 |

**剩余具体动作**

- 在本机注册一个 ComfyUI 模板并做真实三级结果（草图→短预览→正式）留痕。
- 记录模型/工作流/seed/输入版本的可追溯字段。
- 对「模板存在但不可运行」做一次负例。

**备注**：本条在 46 行文件中被绑到「旧版读回—旧产物保留」，那是 NL-008 的事实，与原文的 Comfy 生成链完全不是同一件事；该绑定应视为无效绑定并重绑。

---

### AD-E18

**原条款**（`docs/design/nl-004-realignment/history/docs/01_PRD.md` 第 127 行 · 9.4 原AD-E体验规格）

| 列 | 原文 |
|---|---|
| 用户操作与预期体验 | 制作主题专场/概念说明片段与可选 AI 转场 |
| 验收条件 | 概念的术语/数字/关系由可编辑文字/SVG/原生图形表达，AI负责背景/风格/动态；转场绑定相邻镜头及首尾参考，不改变锁定旁白或总时长；不可用时可选普通转场 |
| 关联 | P0-04..09,P1 |

镜像定位：`docs/01_PRD.md` 第 162 行（worker_worktree）；`docs/agent-driven-v1/history/pre-r4-implementation-design/docs__01_PRD.md` 第 163 行（canonical）；既有版本映射：`docs/design/nl-004-realignment/LEGACY_REQUIREMENT_MAP.md` 第 43 行（版本 V1+V2，NL 任务 NL-004/006，UX 分类 UX-图解适用 / UX-保真与可读（源可编辑不代签GUI元素））。

**版本切分**（既有分配：V1+V2）

- V1：制作主题专场/概念说明片段；概念的术语/数字/关系由可编辑文字/SVG/原生图形表达，AI 负责背景/风格/动态
- V2：专场模板与可选 AI 转场（绑定相邻镜头及首尾参考，不改锁定旁白与总时长；不可用时可选普通转场）
- V3：—

**intake 转述**（不是原文，仅供对账）：V1可编辑概念文字/图形；专场模板/高级AI转场V2

**46 行对账行**：第 37 行，state `PERSONAL_V1_SUBSET_ONLY`，绑定说明：46 行文件的该行绑定建立在 intake 转述之上；本表按原条款重绑并给出逐条覆盖。

**逐条覆盖**（6 个原子动作）

| # | 原子验收动作 | 覆盖 | 证据 | 剩余具体动作 |
|---|---|---|---|---|
| AD-E18.1 | 术语/数字/关系由可编辑文字/SVG/原生图形表达 | `COVERED_PROVEN` | `docs/execution/nl-005-full-film-continuation/art-rollout-run-01/formal/chapters-storyboard.json` — explainer_scenes=32（图解场景），shots=43，fps=30<br>`docs/execution/nl-008-workflow-reuse/accent-frame-evidence.json` — 同帧对比证明 PMI 生产柱确实由琥珀色改为青绿（可编辑原生图形确实被改并编译进成片） | — |
| AD-E18.2 | AI 负责背景/风格/动态 | `COVERED_SUBSET` | `docs/execution/nl-008-workflow-reuse/LIVE_EVIDENCE.md` — 编译前定位到 scene-nl007-pmi / production / [1,2] 的柱与数值文字，参数绑定到分镜 | 参数确实作用于 AI 生成的图形；「背景/风格/动态」的分工未逐项留痕。 |
| AD-E18.3 | 转场绑定相邻镜头及首尾参考 | `NOT_COVERED` | — | 无早期证据；需相邻镜头绑定与首尾参考的一次留痕。 |
| AD-E18.4 | 不改变锁定旁白或总时长 | `COVERED_SUBSET` | `docs/evidence/D4.1/evidence-manifest.json` — no_write.narration_sha256_before_after_equal=true<br>`docs/execution/nl-005-full-film-continuation/art-rollout-run-01/formal/chapters-storyboard.json` — 43 镜分镜与 448 条字幕 cue 的时间对应 | 旁白不变已证；总时长不变在转场语境下未证。 |
| AD-E18.5 | 不可用时可选普通转场 | `NOT_COVERED` | — | 无早期证据。 |
| AD-E18.6 | 专场模板 | `COVERED_PREPARATION_ONLY` | `docs/execution/nl-013-style-and-finishing/FUNCTIONAL_ACCEPTANCE_PREPARATION.md` — 明确列出专场模板与风格版本仍列为待补实证 | — |

**原型/正式证据**

- 正式层：`docs/execution/nl-008-workflow-reuse/accent-frame-evidence.json`；`docs/execution/nl-005-full-film-continuation/art-rollout-run-01/formal/chapters-storyboard.json`

**剩余具体动作**

- 补转场相邻镜头绑定与首尾参考的留痕。
- 补普通转场降级路径的一次用例。
- r8 的 3 条视觉反馈与 r9 的字体/审美/图例备注仍未闭合（见 46 行文件 AD-E18 remaining_acceptance）。

**备注**：r9 备注与 follow_up 指向 NL-007 用独立视觉候选版本验证字体与字号层级、图文精细度和图例布局——该 follow_up 的结果应回填本条。

---

### AD-E19

**原条款**（`docs/design/nl-004-realignment/history/docs/01_PRD.md` 第 128 行 · 9.4 原AD-E体验规格）

| 列 | 原文 |
|---|---|
| 用户操作与预期体验 | 同时准备多个镜头/章节，知道等待哪个资源 |
| 验收条件 | IO下载、CPU拼接/音频与GPU生成分池调度；独立准备任务可并发，单项目正式提交仍串行；显示排队/等待显存/进度/取消和结果，不把一个驱动误解为一个任务 |
| 关联 | NFR-03,05,P1 |

镜像定位：`docs/01_PRD.md` 第 163 行（worker_worktree）；`docs/agent-driven-v1/history/pre-r4-implementation-design/docs__01_PRD.md` 第 164 行（canonical）；既有版本映射：`docs/design/nl-004-realignment/LEGACY_REQUIREMENT_MAP.md` 第 44 行（版本 V2，NL 任务 NL-008/010，UX 分类 后置V2扩展体验；当前不关闭）。

**版本切分**（既有分配：V2）

- V1：—（本条按既有分配不在 V1 范围）
- V2：同时准备多个镜头/章节并知道等待哪个资源；IO下载/CPU拼接/音频/GPU生成分池调度；独立准备任务可并发、单项目正式提交仍串行；显示排队/等待显存/进度/取消和结果；不把一个驱动误解为一个任务
- V3：—

**intake 转述**（不是原文，仅供对账）：原完整体验规格后置V2

**46 行对账行**：第 38 行，state `MISSING_OR_PENDING_NL010_013`，绑定说明：46 行文件的该行绑定建立在 intake 转述之上；本表按原条款重绑并给出逐条覆盖。

**逐条覆盖**（5 个原子动作）

| # | 原子验收动作 | 覆盖 | 证据 | 剩余具体动作 |
|---|---|---|---|---|
| AD-E19.1 | IO下载 / CPU拼接 / 音频 / GPU生成分池调度 | `COVERED_ENGINEERING_UNVERIFIED` | `docs/execution/nl-011-queue-recovery/A4_SHARED_MEDIA_ADMISSION_RECEIPT.md` — 准入策略常量与类型、容量校验、第二个 Host 进程夹具的并发竞争测试（18 例真实 SQLite 聚焦测试）<br>`docs/execution/nl-011-queue-recovery/A3_LONG_LEASE_AND_ADMISSION_SEAMS_RECEIPT.md` — 长于旧 30 秒 lease 的提案由心跳续租完成 | A3/A4 均为实施者自报收据，lane 规则明确不构成独立外审、不自签 PASS；生产上线状态未放行。 |
| AD-E19.2 | 独立准备任务可并发，单项目正式提交仍串行 | `COVERED_ENGINEERING_UNVERIFIED` | `docs/execution/nl-008-workflow-reuse/LIVE_EVIDENCE.md` — 「原 Job 进入 attention … 工作台为同一范围重新授权，已发送第二次正式任务」<br>`docs/execution/nl-009-driver-resilience/isolated-delivery-interruption.json` — 独占渲染子进程 | 串行与隔离有工程证据；并发准备任务的真实并行度未测。 |
| AD-E19.3 | 显示排队/等待显存/进度/取消和结果 | `COVERED_ENGINEERING_UNVERIFIED` | `docs/execution/nl-009-driver-resilience/isolated-waiting-ui.json` — 等待状态 UI 报告当时可见的模型与服务状态<br>`docs/execution/nl-009-driver-resilience/isolated-delivery-retry-running-ui.json` — 重试中界面<br>`docs/execution/nl-011-queue-recovery/RUNTIME_RECOVERY_CANCEL_REPORT.md` — 取消接线报告 | 等待/重试/取消有工程证据，无人验；「等待显存」的具体显示未逐项确认。 |
| AD-E19.4 | 不把一个驱动误解为一个任务 | `COVERED_SUBSET` | `docs/execution/nl-009-driver-resilience/ACCEPTANCE_READY.json` — job/run/attempt 多层工件并存 | — |
| AD-E19.5 | 知道等待哪个资源（资源归属可见） | `COVERED_ENGINEERING_UNVERIFIED` | `docs/execution/nl-009-driver-resilience/generation98-resource-reconciliation.json` — 资源停止后的进程清理与换代<br>`docs/execution/nl-011-queue-recovery/A4_SHARED_MEDIA_ADMISSION_RECEIPT.md` — 自有/共享准入边界 | — |

**原型/正式证据**

- 正式层：`docs/execution/nl-011-queue-recovery/A3_LONG_LEASE_AND_ADMISSION_SEAMS_RECEIPT.md`；`docs/execution/nl-011-queue-recovery/RUNTIME_RECOVERY_CANCEL_REPORT.md`

**剩余具体动作**

- 把 A3/A4 的实施者自报收据送独立复核后才能计入本条证据。
- 补一次多镜头并行准备（分池 + 排队显示）的真并发用例。
- 补「取消」在等待队列里的如实显示（已请求取消 / 已产生费用）。

**备注**：本条在 46 行文件中被判为 MISSING_OR_PENDING；按原文，NL-011 的 A3/A4 提供了实质工程证据，但按 lane 规则它们不是独立外审结论，state 必须写成「工程证据未独立复核」。

---

### AD-E20

**原条款**（`docs/design/nl-004-realignment/history/docs/01_PRD.md` 第 129 行 · 9.4 原AD-E体验规格）

| 列 | 原文 |
|---|---|
| 用户操作与预期体验 | 工作台实时同步工作流、节点与任务状态 |
| 验收条件 | Host确认的节点变化正常连接下p95≤2秒可见；提交revision/snapshot与原生编辑区已加载版本分别展示，未取得native确认不能声称画面已同步；显示attempt、真实进度、等待原因、更新时间；断线后显示失联/最后已知，重连按游标补事件并校准快照，不靠刷新页面 |
| 关联 | NFR-02,03,06 |

镜像定位：`docs/01_PRD.md` 第 164 行（worker_worktree）；`docs/agent-driven-v1/history/pre-r4-implementation-design/docs__01_PRD.md` 第 165 行（canonical）；既有版本映射：`docs/design/nl-004-realignment/LEGACY_REQUIREMENT_MAP.md` 第 45 行（版本 V1+V2，NL 任务 NL-006/009，UX 分类 UX-可见制作（真实状态）；精确SLO/事件补偿/完整ack体验V2）。

**版本切分**（既有分配：V1+V2）

- V1：工作台实时同步工作流/节点/任务状态；Host 确认的节点变化 p95≤2 秒可见；提交 revision/snapshot 与原生编辑区已加载版本分别展示；未取得 native 确认不能声称画面已同步；显示 attempt、真实进度、等待原因、更新时间；断线后显示失联/最后已知，重连按游标补事件并校准快照，不靠刷新页面
- V2：精确延迟 SLO、事件补偿与版本 ack 的完整语义
- V3：—

**intake 转述**（不是原文，仅供对账）：V1真实步骤/失败提示；精确延迟SLO、事件补偿/版本ack全面体验V2

**46 行对账行**：第 39 行，state `ENGINEERING_NOT_HUMAN_VERIFIED`，绑定说明：46 行文件的该行绑定建立在 intake 转述之上；本表按原条款重绑并给出逐条覆盖。

**逐条覆盖**（6 个原子动作）

| # | 原子验收动作 | 覆盖 | 证据 | 剩余具体动作 |
|---|---|---|---|---|
| AD-E20.1 | Host 确认的节点变化 p95≤2 秒可见 | `NOT_COVERED` | `docs/agent-driven-v1/s0-r4/FREEZE.json` — productionAcceptance=NOT_RUN | 没有任何 p95 延迟测量；原型不能替代。 |
| AD-E20.2 | 提交 revision/snapshot 与原生编辑区已加载版本分别展示 | `COVERED_PROVEN_PROTOTYPE_ONLY` | `docs/agent-driven-v1/s0-r4/03-sync-pending.png` — 原型「已提交待同步」界面<br>`docs/agent-driven-v1/V1_FRONTEND_EXIT_GATE.md` — R4-UX-05「未确认不报画面已更新」 | 原型已批，生产未放行。 |
| AD-E20.3 | 未取得 native 确认不能声称画面已同步 | `COVERED_ENGINEERING_UNVERIFIED` | `docs/execution/nl-007-personal-v1/acceptance/browser-reopen-gen92-native-clip/browser-reopen-receipt.json` — native_sync=loaded，ack_observed_at 2026-12-06T16:27:46.864Z，ack_is_fresh_versus_previous=true，timed_out_reads=0<br>`docs/execution/nl-009-driver-resilience/generation98-native-checkpoint-observation.json` — 原生检查点观察工件<br>`docs/execution/nl-009-driver-resilience/isolated-delivery-media-verified.json` — 恢复后完整解码通过 | 工程上有原生确认与未确认两种态的区分（ack 新鲜度、timed_out_reads）；未人验。 |
| AD-E20.4 | 显示 attempt、真实进度、等待原因、更新时间 | `COVERED_ENGINEERING_UNVERIFIED` | `docs/execution/nl-009-driver-resilience/isolated-waiting-ui.json` — 等待原因与当时可见状态<br>`docs/execution/nl-009-driver-resilience/isolated-delivery-retry-running-ui.json` — 重试中界面 | — |
| AD-E20.5 | 断线后显示失联/最后已知，重连按游标补事件并校准快照，不靠刷新页面 | `NOT_COVERED` | — | 无重连游标/校准快照的早期证据；需一次真实断线—重连留痕（含最后已知时间与补事件计数）。 |
| AD-E20.6 | p95≤2 秒的 SLO 判定 | `NOT_COVERED` | — | AD-E20 的验收条件里写死了 p95≤2 秒；46 行文件把这一整块判为「无任何延迟 SLO 数值」，与原文一致。 |

**原型/正式证据**

- 原型层：`docs/agent-driven-v1/s0-r4/prototype.html`；`docs/agent-driven-v1/s0-r4/03-sync-pending.png`；`docs/agent-driven-v1/s0-r4/FREEZE.json`；`docs/agent-driven-v1/s0-r4/APPROVAL.json`
- 正式层：`docs/execution/nl-009-driver-resilience/isolated-waiting-ui.json`

**剩余具体动作**

- 测一次真实 p95（Host 确认 → 工作台可见）并给出数值。
- 补断线—重连按游标补事件的留痕与快照校准证据。
- 按 R4-UX-05/07 在生产上取证（提交态与原生已加载版本分开展示）。

**备注**：R4-UX-07 与本条对应；门限文件要求「正常连接事件呈现符合 PRD p95≤2 秒；未知进度不造百分比，断线保留最后时间」。

---

### AD-E21

**原条款**（`docs/design/nl-004-realignment/history/docs/01_PRD.md` 第 130 行 · 9.4 原AD-E体验规格）

| 列 | 原文 |
|---|---|
| 用户操作与预期体验 | 独立系统控制面板管理本项目服务、模型与运行恢复 |
| 验收条件 | 查看Host/MCP/Studio/Gateway/worker/Comfy与已配置适配服务的实例、就绪/降级/离线/未知、探测时间、影响范围和恢复动作；CPU/RAM/GPU/磁盘与队列来自真实采样，不支持显示未知；仅对自有/已接管实例开放受控启动、预热、模型加载/卸载与重试，执行中安全阻断，共享实例不擅自管理 |
| 关联 | NFR-01,03,05 |

镜像定位：`docs/01_PRD.md` 第 165 行（worker_worktree）；`docs/agent-driven-v1/history/pre-r4-implementation-design/docs__01_PRD.md` 第 166 行（canonical）；既有版本映射：`docs/design/nl-004-realignment/LEGACY_REQUIREMENT_MAP.md` 第 46 行（版本 V1+V2，NL 任务 NL-006/009/010，UX 分类 UX-资源与服务（必要检查/恢复）；完整模型生命周期V2）。

**版本切分**（既有分配：V1+V2）

- V1：独立系统控制面板管理本项目服务、模型与运行恢复；查看 Host/MCP/Studio/Gateway/worker/Comfy 与已配置适配服务的实例、就绪/降级/离线/未知、探测时间、影响范围和恢复动作；CPU/RAM/GPU/磁盘与队列来自真实采样，不支持显示未知
- V2：仅对自有/已接管实例开放受控启动、预热、模型加载/卸载与重试；执行中安全阻断；共享实例不擅自管理
- V3：—

**intake 转述**（不是原文，仅供对账）：V1已有系统面板显示固定服务就绪/失败与必要重试；完整模型生命周期/资源采样/共享服务治理V2

**46 行对账行**：第 40 行，state `ENGINEERING_NOT_HUMAN_VERIFIED`，绑定说明：46 行文件的该行绑定建立在 intake 转述之上；本表按原条款重绑并给出逐条覆盖。

**逐条覆盖**（6 个原子动作）

| # | 原子验收动作 | 覆盖 | 证据 | 剩余具体动作 |
|---|---|---|---|---|
| AD-E21.1 | 面板独立、非模态、默认关闭 | `COVERED_PROVEN_PROTOTYPE_ONLY` | `docs/agent-driven-v1/s0-r4/05-system-nonmodal.png` — 非模态系统面板原型<br>`docs/agent-driven-v1/V1_FRONTEND_EXIT_GATE.md` — R4-UX-08「系统控制独立、非模态、默认关闭」 | 原型已批，生产未放行。 |
| AD-E21.2 | 查看各服务实例的就绪/降级/离线/未知与探测时间、影响范围、恢复动作 | `COVERED_ENGINEERING_UNVERIFIED` | `docs/execution/nl-009-driver-resilience/observe-system-panel.py` — 观察系统面板的脚本工件<br>`docs/execution/nl-009-driver-resilience/isolated-waiting-ui.json` — 等待态报告当时可见的模型与服务状态<br>`docs/execution/nl-011-queue-recovery/GATEWAY_CANCEL_WIRING_REPORT.md` — 网关取消接线报告 | 四态分类与「探测时间/影响范围/恢复动作」未逐项留痕；面板内容未经人验。 |
| AD-E21.3 | CPU/RAM/GPU/磁盘与队列来自真实采样，不支持显示未知 | `COVERED_ENGINEERING_UNVERIFIED` | `docs/execution/nl-009-driver-resilience/generation98-resource-reconciliation.json` — 真实资源观测与资源停止后的进程清理<br>`docs/execution/nl-008-workflow-reuse/LIVE_EVIDENCE.md` — 正式导出第一次由资源监督器终止，原因为 WSL_MEMORY_RESERVE | 真实采样有证据；「不支持则显示未知」的界面行为未证。 |
| AD-E21.4 | 仅对自有/已接管实例开放受控启动、预热、模型加载/卸载与重试 | `COVERED_ENGINEERING_UNVERIFIED` | `docs/execution/nl-011-queue-recovery/A4_SHARED_MEDIA_ADMISSION_RECEIPT.md` — 自有/共享准入边界与容量校验<br>`docs/execution/nl-009-driver-resilience/generation98-resource-reconciliation.json` — 监督器只清理自有进程 | A4 为实施者自报、未独立复核、未放行。 |
| AD-E21.5 | 执行中安全阻断（不破坏活动或未核实任务） | `COVERED_ENGINEERING_UNVERIFIED` | `docs/execution/nl-009-driver-resilience/isolated-delivery-interruption.json` — 结算 RENDER_EXIT_FAILED 而非静默丢弃<br>`docs/execution/nl-009-driver-resilience/ACCEPTANCE_READY.json` — 恢复链与重新授权工件 | — |
| AD-E21.6 | 共享实例不擅自管理 | `COVERED_ENGINEERING_UNVERIFIED` | `docs/execution/nl-011-queue-recovery/A4_SHARED_MEDIA_ADMISSION_RECEIPT.md` — 共享媒体准入的 own/shared 边界 | 同上：自报收据，未独立复核。 |

**原型/正式证据**

- 原型层：`docs/agent-driven-v1/s0-r4/05-system-nonmodal.png`；`docs/agent-driven-v1/s0-r4/prototype.html`；`docs/agent-driven-v1/s0-r4/APPROVAL.json`
- 正式层：`docs/execution/nl-009-driver-resilience/observe-system-panel.py`；`docs/execution/nl-009-driver-resilience/generation98-resource-reconciliation.json`

**剩余具体动作**

- 对系统面板做一次人工确认（四态 + 探测时间 + 影响范围 + 恢复动作）。
- 把 A4 的 own/shared 边界送独立复核后再计入。
- 按 R4-UX-08/09/10 在生产实现上取证。

**备注**：R4-UX-08/09/10 与本条对应；门限文件要求「真实 runtime/探针和状态时间；owned/shared 边界；无采样显示未知，不伪造显存/资源」。

---

## 五、与 46 行 state 并列的差异（不是改判）

下表只说明「按原条款看，该行已经有部分证据」，改判 46 行 state 的权限在 MAIN。

| ID | 46 行行号 | 46 行 state | 本表按原条款得到的状态 |
|---|---|---|---|
| AD-E04 | 23 | `MISSING_OR_PENDING_NL010_013` | `COVERED_ENGINEERING_UNVERIFIED`、`COVERED_PROVEN`、`COVERED_SUBSET` |
| AD-E12 | 31 | `MISSING_OR_PENDING_NL010_013` | `COVERED_ENGINEERING_UNVERIFIED`、`COVERED_SUBSET` |
| AD-E16 | 35 | `MISSING_OR_PENDING_NL010_013` | `COVERED_PREPARATION_ONLY`、`COVERED_PROVEN`、`COVERED_SUBSET`、`NOT_COVERED` |
| AD-E19 | 38 | `MISSING_OR_PENDING_NL010_013` | `COVERED_ENGINEERING_UNVERIFIED`、`COVERED_SUBSET` |

统计：21 行 / 109 个原子动作 — `COVERED_SUBSET` 35；`COVERED_ENGINEERING_UNVERIFIED` 21；`COVERED_PROVEN` 13；`NOT_COVERED` 31；`COVERED_PROVEN_PROTOTYPE_ONLY` 5；`COVERED_PREPARATION_ONLY` 4。

## 六、开放问题（需 MAIN 裁定）

- intake 在 46 行对账文件写成之后被改过：文件级 sha256 与对账文件记录的 sha256 不同，candidate_evidence_index 由 19 条增至 28 条，P0-05 / P0-10 / NFR-06 三行的 release 在 intake 里已改为与 LEGACY_REQUIREMENT_MAP 一致（V1+V3 / V1+V2 / V1+V3），而对账文件仍记 V1。21 条 AD-E 行两边完全一致。请裁定这 3 行以哪一侧为准，并确认 intake 的改动来源。本表未改任一方。
- AD-E04：46 行文件按 intake 转述判为 MISSING_OR_PENDING；按原条款，D4.1 封存证据覆盖「3 案比较 / 键盘切换 / 浏览不触发生成 / 不写工程」，缺「3–6 上界」与「选择被 Agent 读到」。请裁定本行 state 是否改判。
- AD-E12 / AD-E13：46 行文件判为 MISSING_OR_PENDING；按原条款，AD-E12 有 NL-009/NL-011 的工程证据（未人验），AD-E13 仍无任何候选工件。请裁定改判口径。
- AD-E17：46 行把本行绑到 NL-008 的「旧版读回」，与原文的 ComfyUI 生成链无关，本表按无效绑定处理并重绑；请确认。
- AD-E19 / AD-E21：NL-011 的 A3/A4 是实施者自报收据，按 lane 规则不能自签外审结论；请裁定这些收据能否计入本表证据，或必须先送独立复核。
- AD-E16：NL-012 的 164 个互异 take 未冻结、c02 缺 613 帧（20.4 s）；长片相关行只能记为待补，冻结时机请裁定。
- Windows 入口链只存在于 agents 工作树，canonical 根没有 Narralens-Personal-V1.cmd；AD-E01「双击图标」与 AD-E09「普通用户可访问」的正式落点请裁定。
- 本表是准备产物：未代用户签署任何一行，未改 intake 原件、46 行对账文件或任何历史证据与既有裁决；未渲染、未起浏览器、未跑测试、未跑产品。

## 七、核验

- 本表引用的 evidence 路径 55 条，磁盘存在 55 条，缺失 0 条；仅存在于 worker 工作树的 0 条。
- 原条款解析 21 条，行号区间 110–130；镜像文件解析 {"docs/01_PRD.md": 21, "docs/agent-driven-v1/history/pre-r4-implementation-design/docs__01_PRD.md": 21}；既有版本映射解析 21 行；对账编号 46 行。
- intake 与 46 行文件的 40 行比较：scope 全部逐字一致；release 有 3 行不同（P0-05、P0-10、NFR-06）。21 条 AD-E 行两边完全一致。
- 40 行中 scope 全部逐字一致；release 有 3 行不同（P0-05、P0-10、NFR-06：intake 现值 V1+V3 / V1+V2 / V1+V3，与 LEGACY_REQUIREMENT_MAP 的既有版本分配一致，46 行文件仍记 V1）。21 条 AD-E 行的 id/release/scope 两边完全一致。intake 的文件级 sha256 与 46 行文件记录的 sha256 不同，且 candidate_evidence_index 由 19 条增至 28 条——差异出现在 46 行文件写成之后。本表按磁盘现值记录，未改 intake、46 行文件或任何既有裁决。
- 本表不修改上述任何源文件；sha256 仅用于证明对账基准未变。

## 八、边界

未改 intake 原件、46 行对账文件、任何历史证据与既有裁决；未渲染、未起浏览器、未跑测试、未跑产品；未代用户签署任何一行。文中每条依据都可按 `path` 定位到具体工件或回执，不用通用整片或摘要替代对应动作。
