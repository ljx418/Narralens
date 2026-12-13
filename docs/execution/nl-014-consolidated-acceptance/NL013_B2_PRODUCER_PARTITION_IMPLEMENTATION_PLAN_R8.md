# NL-013 B2 producer chapter partition — implementation-level plan R8

日期：2026-12-11（UTC+08:00）
作者：R8 作者，Orca worker `task_d2ef1de5e120` / dispatch `ctx_6da8bbe443a2` / terminal `term_f84c529d5419dfc8c51b5e849397fec7`
写作依据：`MAIN_COORDINATION_NOTES.md` §104（MAIN 对 R7 最终字节独审的处置：R8 必须是**新文件**、修复全部 BLOCKER/MAJOR/MINOR、继续不授权 T-A2），本文件即其产物
文件：`docs/execution/nl-014-consolidated-acceptance/NL013_B2_PRODUCER_PARTITION_IMPLEMENTATION_PLAN_R8.md`
性质：**计划候选**。本文件的候选状态登记在 `SR-12`（状态码见 §3.1）。R6.x 与 R7 保持原样有效为**不可变历史**。

本文件**不是**在 R7 上打的局部补丁。R7 的三组构造（状态表、门序表、全引用表）在本文件中被整体替换为
**§3 唯一状态登记 + §4 历史事件账 + §5 单一规范动作 DAG + §2 来源登记（含 168 条 `SRC-REF` 及其逐行落点）**，
并对 R7 的最终字节独审结论（`EV-23`：**BLOCKER 2 / MAJOR 8 / MINOR 1**）逐项给出结构性消除方式（§10）。

---

## 0. 如何读这份文件——六条读法规则

**规则 RR-1 · 唯一状态登记。**
§3 是本文件中**唯一**允许写入"某受管主体的当前状态谓词"的位置。其他任何章节若需要状态，
只能引用 §3 的 `SR` 行 ID、§4 的 `EV` 行 ID 或 §11 的 `HD` 行 ID。若别处的句子读起来像在陈述当前状态，
该句子是错的，必须回到 §3 更正。§3 的每一行还把**权威**（只有谁能置位）与**证据**（支撑它的字节或产物）
分列两栏；其它章节引用 `SR` 行 ID 时，只能引用它，不得复述它的状态码或散文展开。

**规则 RR-2 · 状态词闭集。**
状态词只能取自 §3.1 的封闭词表 `SV-01 … SV-27`。任何其他位置不得引入新的状态词，
也不得把 `SV-xx` 展开成散文里的近义词（"还没做"、"没批"、"过了"、"跑完了"等）来规避规则 RR-1。

**规则 RR-3 · 历史不可变，裁决不混同。**
§4 的行是**不可变的冻结历史事件**，每行自带时点基线、归属主体、事件类型与来源。
**复审（REVIEW）不等于接受（ACCEPTANCE）**：全文任何"某复审 / 某处置接受、放行、批准了某物"的归属句，
只能出现在 §4 的事件行里，且只能出现在事件类型为 `ET-02`（MAIN 接受）且归属主体为 MAIN 的行里。
§3 中带 `ACCEPT` 语义的状态码（`SV-01`、`SV-02`、`SV-20`、`SV-21`、`SV-22`、`SV-23`）其权威列必须是 MAIN。

**规则 RR-4 · 顺序只由 §5 表述。**
§5 的节点表与边表是本文件唯一的规范性顺序表述。其他章节若要断言顺序，必须点名它对应的 §5 边 ID
（`ED-xx`）或节点 ID（`ND-xx`）。不点名的顺序句一律无效。

**规则 RR-5 · 一个事实一个权威来源。**
任何关于代码、合同、样本、裁决的事实，必须引用 §2 中**恰好一个**权威来源。同一事实引两个权威，
或者引用 §2 中不存在的来源，都是缺陷。佐证材料可以出现在同一格里，但佐证**不得**被引用为该事实的权威。

**规则 RR-6 · 只用稳定 ID 引用。**
本文件的跨章节引用一律指向稳定 ID（`SR-xx`/`EV-xx`/`ET-xx`/`ND-xx`/`ED-xx`/`AR-xx`/`CF-xx`/`HD-xx`/
`OPEN-xx`/`MT-xx`/`RT-xx`/`INV-xx`/`SRC-xx`/`MX-xx`/`EXT-xx`），**不指向会移动的章节号**。
"当前限制清单在 §X" 这类导航指针在本文件中不存在。

### 0.1 这份文件不是什么

- 它不是实现授权。它不派发任何票，不接受任何阶段，不产生任何产品结论。
  T-A2 的状态见 `SR-05`；B2 / NL-013 / NL-014 / V1 的状态见 `SR-11`；R8 自身的状态见 `SR-12`；
  真实 Host 写入与正式验收项目的状态见 `SR-09` 与 `SR-10`。放行它们的门见 §5 的节点表，本文件只描述门，不打开门。
- 它不是 R7 的补丁。R7 的处置要求"另建完整结构化计划候选，修复全部发现"，本文件是该要求的产物；
  R7 本身按 `SR-14` 保持原样，未被本文件改动一个字节；R6.x 按 `SR-15` … `SR-17` 保持冻结。
- 它不是独立复核。本文件的作者没有、也不能给自己的独立复核签字（`SR-13`、`OPEN-07`）。

### 0.2 写集

本文件的作者写集 = **本文件一个路径**（新增）。没有创建、修改、删除、移动或重命名仓库中的任何其它文件。
§13 记录作者读过的全部路径与所用命令。

### 0.3 输入的读取顺序

按 §2.2 的 Source ID 顺序读，不读旧计划的正文，只读其结论与被引事实：

1. `SRC-D-01` 样本权威决策 R2（§20 是 membership 唯一权威）
2. `SRC-D-02` R2 冲突裁决（C-1 / C-2 / C-3；C-3 含 v4→v5、保留 v4 原始字节、四个受审变更文件及其理由）
3. `SRC-D-07` MAIN 对 R5 独审发现的裁定（M1–M7、m1–m2 逐项解除条件）
4. `SRC-D-03` MAIN 协调记录 §94–§105（T0 当前字节复验与窄接受、T-A1 回执与窄复核、R6.3 拒绝与冻结、
   R7 派发、R7 最终字节独审、R8 的修订门、NL-014 人验入口维持草稿的边界）
5. `SRC-D-09` / `SRC-D-12` / `SRC-D-14` / `SRC-D-15` / `SRC-D-20` / `SRC-D-21` 六份复审与处置
6. `SRC-D-22` 全引用处置（168 条）与 `SRC-D-23` 状态门序处置
7. `SRC-D-30` / `SRC-D-31` / `SRC-D-32` / `SRC-D-41` / `SRC-D-42` / `SRC-D-43` 收据、复核与 Host 就绪独审
8. `SRC-D-04` 合同版本决策 R1（精确协商值、发送 RunPrepare 前拒绝、版本不替换旧行为）
9. `SRC-P-01 … SRC-P-25` 被引文件的当前字节（§2.3）

### 0.4 本轮相对 R7 的结构性变更（预告，详情见 §10）

R8 不是局部补丁。相对 R7，本文件在**结构**上做了八处重写：

1. §5 的 DAG 改为 **交付 → 票内验证 → 票内独审 → 接受** 的分段结构，每票的接受节点只依赖本票产出（消除票序循环）。
2. §5 新增 **Host 写授权门**（`ND-49`）与 **正式验收回执节点**（`ND-50`、`ND-51`），
   `NT-END` 的闭包输入由四项正式回执构成（消除"可绕过正式 Host 证据闭合"）。
3. §3 改为**权威与证据分列**的单一登记，每行恰一个权威来源；每个门在 §5 中写出**结果状态**。
4. §4 把**事件类型 ID（`ET-xx`）与事件行 ID（`EV-xx`）分离**，并新增"起草前矩阵独立复核**无回执**"的事件行。
5. §5 的顺序改为**按 MAIN §96–§99 的实际时序**重建（初始守卫候选 → T-A1 → 矩阵 → 综合修复 → 当前字节门），
   并把"起草前矩阵独立复核"显式建模为节点 `ND-10`（其回执是 `ND-13` 的前置，当前不存在）。
6. §7.4 的路由矩阵改为按 **操作 × 能力** 唯一分类，并要求 **生产者 preflight / 门面 pre-dispatch / 直接 Host backstop**
   三处证明；`MT-09` 的变异极性已更正。
7. §8.3 的投影变异改为**保持权威声明与 stage script 固定、只篡改产出事实**，并把"合法空 stage 省略"单列为**正控**。
8. §2.4 的 168 条 `SRC-REF` 每一行新增**落点 ID 与落点说明**（或显式省略理由），逐行可核。

---

## 1. 权威、边界与本文件的职责

### 1.1 权威链——谁可以改变什么

| 层 | 权威 | 唯一可改变的东西 | 改变它需要什么 |
|---|---|---|---|
| **A1** | 冻结合同与已接受证据 | 合同字节、既有回执、既有证据文件 | 一个新的 MAIN 决策 + 未参与者独立复核；**计划编辑永远不能改** |
| **A2** | MAIN 裁决 | §4 的历史事件行、§11 的 hold、§3 的状态置位 | MAIN 的书面处置 |
| **A3** | 本计划（候选） | §5 的门序、§6 的合同事实归属、§7 的写集与路由矩阵、§8 的测试层与变异 | 未参与者独立复核 + MAIN 接受；本文件自身不能自签（`SR-13`） |
| **A4** | 实现票 | 票面写集内的字节 | MAIN 的派发；票面绑定的 R8 SHA / 派发时 schema、types SHA / 精确写集 / 路由矩阵 |

**§3 的状态登记不是第四层。** 它是 A2 层的一个**派生视图**：§3 每一行的权威列指向 A1 或 A2 层的某个
Source ID 或某个已执行节点的产物记录。§3 不得引入 A1/A2 层没有的事实。

### 1.2 本文件决定什么 / 留给 MAIN 什么

| 本文件决定（本文件的效力范围） | 本文件不决定（留给 MAIN 或后续实施） |
|---|---|
| 受管主体的唯一集合与各自的状态词、权威、唯一来源、证据、时点基线与更新身份（§3） | 任何主体的实际状态（§3 是登记；置位权与更新权在 MAIN） |
| 历史事件的类型、归属主体、结论、时点与来源（§4） | 历史事件本身（不可变） |
| 阶段动作 DAG 的节点、边、层级、失败边与唯一后继（§5） | 门是否通过（§5 的门要由执行者满足） |
| 每个合同事实的唯一权威（§6） | 合同事实本身的变更（需要 A1/A2 层） |
| 每张票的 owner、精确写集、精确测试写集、禁止写集、输入基线与三类依赖（§7） | 票的派发（§5 的 `ND-14`） |
| 路由矩阵（操作 × 能力 × 三处证明点）（§7.4） | 路由在真实环境中的端到端跑通结果（`OPEN-02`） |
| 测试层、测试文件归属与变异目标（§8） | 测试的执行与结论 |
| 独立验证协议与其红变异（§9） | 验证的执行与结论 |
| hold 的处置方式与解除条件的**提法**（§11） | hold 的解除（只有 MAIN 能解除） |
| 确切未决事实清单（§12） | — |

### 1.3 文档级非声明（`NC-1 … NC-8`）

下列各条的对象是**本文件自身的效力**，不是 §3 中任何受管主体的状态，因此不受规则 RR-1 的计数约束；
每一条都指向 §3、§4 或 §5 的 ID，以便逐条核对。

| NC ID | 非声明 | 锚点 |
|---|---|---|
| `NC-1` | 本文件没有运行任何测试、build、typecheck、Host、浏览器、provider、媒体、GPU 或渲染任务 | §13.2 |
| `NC-2` | 本文件没有产生任何新的运行证据；§13.1 的命令全是只读的 | §13.1 |
| `NC-3` | 本文件不解除 §11 的任何 hold，也不把任何历史处置说成已解除 | `SR-18`、`HD-01`…`HD-14` |
| `NC-4` | 本文件不构成对自己的独立复核；作者不是本文件的复核者 | `SR-13`、`OPEN-07` |
| `NC-5` | 本文件没有改动任何生产代码、测试、合同、Schema、夹具或既有证据文件 | §13.2 |
| `NC-6` | 本文件的写集只有一个路径 | §0.2 |
| `NC-7` | 本文件不授权 `T-A2` 或任何其它票 | `ND-14` 的前置、`SR-05` |
| `NC-8` | 本文件不宣称 B2 / NL-013 / NL-014 / V1 的任何结果，也不宣称任何历史候选已被接受 | `SR-11`、`SR-13` |

---

## 2. 来源登记（Source Register）

### 2.1 Source ID 的种类与规则

| 前缀 | 种类 | 含义 | 引用方式 |
|---|---|---|---|
| `SRC-D-xx` | 文档来源 | 一手裁决、计划候选、独审报告、MAIN 处置、回执、票据、协调记录 | 事实行引用它作为**权威** |
| `SRC-P-xx` | 字节来源 | 被引文件的当前字节与 digest | 事实行引用它作为**字节身份** |
| `SRC-REF-nnn` | 引用行来源 | R6.2 中含版本名的 168 条物理行，逐条绑定到 §2.4 与 §2.5 | 事实行引用它作为**被审计引用的落点** |

**规则 R2.1（一个事实一个权威来源）。** 一个事实行只能有**一个**权威来源。同一事实若需要两个来源，
说明它其实是两个事实——拆开，各引各的。佐证可以并列，但不得被引用为权威。

**规则 R2.2（digest 必须在评审时重读）。** §2.2 / §2.3 的每一个 digest 都是作者在写作时从磁盘读到的值。
独立复核者必须**从磁盘重算**并比对；任何一项不符即为 MAJOR，且该行的事实失去字节身份。
作者写作时的实测结果见 §13.1。

**规则 R2.3（`SRC-REF` 只表示"被审计引用的落点"，不表示当前状态）。**
`SRC-REF-nnn` 的一行只回答："R6.2 的这一行物理内容是什么、它属于哪一类、它在 R8 里由哪一条承载"。
它**不**回答任何主体的当前状态。当前状态只由 §3 回答。

**规则 R2.4（活文档的 digest 会漂移）。** `SRC-D-03`（MAIN 协调记录）是活文档；本文件记录的是作者写作时
读到的 digest。复核者重算时若摘要不同，应以"该文档已追加"理解，并据新内容核对本文件引用的小节，
而不是把本文件的其它行判为失真——但**凡以 `SRC-D-03` 为唯一权威的行**，摘要不符时必须回到 MAIN 取新的处置。

### 2.2 文档来源登记 `SRC-D-xx`

| Source ID | 文档 | SHA-256 | 角色 | 历史/当前 | 复审或 MAIN 结论（归属与类型） |
|---|---|---|---|---|---|
| `SRC-D-01` | `NL013_B2_SAMPLE_AUTHORITY_DECISION_R2.md` | `afbd523362b305d44a90cb81cbc6a95daf6804a1a02264a762b476b28722267e` | 样本权威决策 R2；§20 是六章/43 ID membership 的唯一权威 | 冻结 | MAIN 决策记录（`EV-01`）；待未参与者复审（见其抬头自述） |
| `SRC-D-02` | `NL013_B2_R2_MAIN_CONFLICT_RULING_R1.md` | `fca98c307bcc2e7f7c91488a204cad42004bc4cc53d751b0934c1b8fdf6ae5fc` | MAIN 对 R2 计划的冲突裁决（C-1/C-2/C-3） | 在效 | MAIN `RULING`（`EV-30`） |
| `SRC-D-03` | `MAIN_COORDINATION_NOTES.md` | `53912dc0ef93c1c8118bd0376b510c2bd9ad3b749d39aef72cb7c63726d2ba2e` | MAIN 协调记录；本文件读 §94–§105 | 活文档（作者写作期间已漂移两次，见 §13.1 与 §13.4） | MAIN `COORDINATION_RECORD`；作者写作时的摘要见 §13.1 |
| `SRC-D-04` | `NL013_B2_CONTRACT_VERSION_DECISION_R1.md` | `0be8421afa9f556bf80a49acaea4a412ab56f504d301dc2a96d3b52d8c1172eb` | 合同版本枚举决策；精确协商值与"发送 RunPrepare 前拒绝" | 冻结 | MAIN `DECISION`（`EV-31`） |
| `SRC-D-05` | `NL013_B2_PRODUCER_PARTITION_IMPLEMENTATION_PLAN_R5.md` | `3843aac5221a2e521258740c6360797a53c22f0fdeacda2fbb23a94695151c12` | 计划 R5 | 历史（不可变） | 被 `SRC-D-06` 复审 |
| `SRC-D-06` | `NL013_B2_PLAN_R5_INDEPENDENT_REVIEW_R1.md` | `e0ce5263d4f887b968d7b102ffb041ac3fec4c9f59a35a89d1308c0f295297ba` | R5 独立复核 | 历史 | `REVIEW`；结论 **B0 / M7 / m2**；复审者未参与 R5 写作（`EV-05`） |
| `SRC-D-07` | `NL013_B2_R5_REVIEW_FINDINGS_MAIN_DISPOSITION_R1.md` | `195f064559e4d532cee86bbb6cc59a328d48d84fb3663655dfbc3defc0e49811` | MAIN 对 R5 复审发现的裁定（M1–M7、m1–m2 解除条件；§4 派工门） | 在效 | MAIN `DISPOSITION`（`EV-06`）；**它本身不是接受**，它规定本计划必须逐项落实并经独立复核达 B0/M0 才可派 T-A2 |
| `SRC-D-08` | `NL013_B2_PRODUCER_PARTITION_IMPLEMENTATION_PLAN_R6.md` | `f1dc3ce389c8144222fa20bd298c85ce1b54a35b0042aed27ae06e4b25a6bbe5` | 计划 R6 | 历史（不可变） | 被 `SRC-D-09` 复审 |
| `SRC-D-09` | `NL013_B2_PLAN_R6_INDEPENDENT_REVIEW_R1.md` | `1a213b593e51ad25f4f3f4b90bcc07b8f0e45a630bae93e8565296e0a420e783` | R6 独立复核 | 历史 | `REVIEW`；结论 **B0 / M2 / m2**（`EV-07`） |
| `SRC-D-10` | `NL013_B2_PRODUCER_PARTITION_IMPLEMENTATION_PLAN_R6_1.md` | `53df0cce612700fac2603fe0ea6d1fcb41e52bbe99acf02de8567e4b913eb3c0` | 计划 R6.1 | 历史（不可变） | 被 `SRC-D-11` 复审 |
| `SRC-D-11` | `NL013_B2_PLAN_R6_1_INDEPENDENT_REVIEW_R1.md` | `d3f031d640771fc01e3c937a253a7eb8e7b020626da8f4a2a6ac2e31e00b7898` | R6.1 独立复核 | 历史 | `REVIEW`；结论 **B0 / M2 / m3**（`EV-08`） |
| `SRC-D-12` | `NL013_B2_R6_1_MAIN_DISPOSITION_AND_REPAIR_RETROSPECTIVE.md` | `7a2da0fb7345f1b7ff243ec409e65a53ef70db3e8bbd7749391114c0b8b1834c` | MAIN 对 R6.1 复核的处置与返工复盘 | 在效 | MAIN `DISPOSITION`（`EV-09`）；结论为 R6.1 `HOLD`；指出"实施后证据被要求作为派发前条件"的自循环模式 |
| `SRC-D-13` | `NL013_B2_PRODUCER_PARTITION_IMPLEMENTATION_PLAN_R6_2.md` | `30ebb70596a8fc452f0f5a496abff9bd13fa39f262dd43ac14b935d9139f5141` | 计划 R6.2 | 历史（不可变） | 被 `SRC-D-14` 复审、被 `SRC-D-15` 反查审计 |
| `SRC-D-14` | `NL013_B2_PLAN_R6_2_INDEPENDENT_REVIEW_CODEX_R1.md` | `e2e02bf67c05fdde4061d6a766cc521db831fca744307173904b23286002f5db` | R6.2 独立复核 | 历史 | `REVIEW`；结论 **B0 / M0 / m1**；其文末明写"**本复核不接受 R6.2**"（`EV-10`） |
| `SRC-D-15` | `NL013_B2_R6_2_MAIN_REVERSE_SEARCH_AUDIT_R1.md` | `7038317b164c3f558fcc2e02abe5bf44bfc5cb99886394109829b4f934938a3e` | MAIN 对 R6.2 的状态与门槛反向搜索审计 | 历史 | `AUDIT`；结论 **B0 / M2 / m0**（`EV-11`） |
| `SRC-D-16` | `NL013_B2_R6_2_OCCURRENCE_DISPOSITION_R1.md` | `0e0328d63535cfe95052e792f403d0d67328cab1cf4002bda543f3408bc5496d` | R6.2 occurrence 处置 | 历史 | 事实记录（`EV-20`） |
| `SRC-D-17` | `NL013_B2_R6_2_PREEDIT_OCCURRENCE_INVENTORY_R1.md` | `5f10337585223b33108250b82752d9f499cae37d462dae5a59a957e20c5dd4cf` | R6.2 改写前 occurrence 清单 | 历史 | 事实记录（`EV-20`） |
| `SRC-D-18` | `NL013_B2_R6_2_REVISION_AUTHOR_RECEIPT_R1.md` | `30fc77ea96c4a9807ef32de25e4f51a03a8461b1245c9c5796af44d9b7578b10` | R6.2 作者回执 | 历史 | 作者自述（`EV-20`） |
| `SRC-D-19` | `NL013_B2_PRODUCER_PARTITION_IMPLEMENTATION_PLAN_R6_3.md` | `e6d19c9443c1b4b4d57c9fc62824e8d1f8220022f7b2fe3be73fd9181efd79e3` | 计划 R6.3（被拒绝的候选） | 冻结（见 `SR-15`） | 被 `SRC-D-20` 复审、被 `SRC-D-21` 处置 |
| `SRC-D-20` | `NL013_B2_R6_3_INDEPENDENT_REVIEW_CODEX_R1.md` | `9f8b537385da4d10cab22e41f18678e8ea783c153d14cede0392936fbf4b7877` | R6.3 独立复核 | 历史 | `REVIEW`；结论 **BLOCKER 0 / MAJOR 3 / MINOR 2**（`EV-12`） |
| `SRC-D-21` | `NL013_B2_R6_3_MAIN_DISPOSITION_AND_RETROSPECTIVE_R1.md` | `df84e68bf62f9d691dcb57db670a7c2ee414184987e799a1be495b130f581b14` | MAIN 对 R6.3 的处置与重复返工复盘 | 在效 | MAIN `DISPOSITION`（`EV-13`）；结论为 R6.3 不接受并冻结、不做 R6.4、另拟结构性方案并单独批准写作票；**新方案起草前必须由独立审阅者先验证矩阵**；该处置**不授权 T-A2** |
| `SRC-D-22` | `NL013_B2_R6_3_FULL_REFERENCE_DISPOSITION_R1.md` | `a43dd578a48177d49fac5d24b68e097661878827cb47d23d8a4bcbe4f0cc7049` | 168 条引用的全量处置表（R6.3 冻结件） | 历史（不可变） | 事实记录（`EV-29`）；本文件 §2.4 的 168 行由它逐行转录 |
| `SRC-D-23` | `NL013_B2_R6_3_STATUS_GATE_DISPOSITION_R1.md` | `55604f7e1fb467f2838edab7b5a71c795cfecb8009ecd670fda7c974fd64afd3` | 108 条 detector 与 96 条门序行的处置表 | 历史（不可变） | 事实记录（`EV-29`） |
| `SRC-D-24` | `NL013_B2_R6_3_STATUS_GATE_PREEDIT_INVENTORY_R1.md` | `50921b9d8c24fbdf662aba175f4a7239fb325db948796454b88f93582cbc24e2` | R6.3 改写前的 detector/门号清单 | 历史（不可变） | 事实记录（`EV-29`） |
| `SRC-D-25` | `NL013_B2_R6_3_REVISION_AUTHOR_RECEIPT_R1.md` | `5394f8a7d92139df757c7b416fc6236e094707fc1c1e64b1d23dca5abfbafc14` | R6.3 作者回执 | 历史 | 作者自述（`EV-21`） |
| `SRC-D-26` | `NL013_B2_T0_GUARD_SCHEMA_NODE_MATRIX_R1.md` | `fe45d9a833a00eb05899526bb1f8a06828019381d1c572494a982b0950cdf989` | T0 守卫的 JSON Schema 节点矩阵 | 历史 | 被 `SRC-D-27` 复核、被 `SRC-D-28` 裁决（`EV-14`） |
| `SRC-D-27` | `NL013_B2_T0_GUARD_SCHEMA_NODE_MATRIX_INDEPENDENT_REVIEW_R1.md` | `7859e98e79a1f17a578850742e0b62483c983d6420e6bb83307a590914bdc0ef` | 节点矩阵独立复核 | 历史 | `REVIEW`；结论 **B0 / M1 / m1**（`EV-14`） |
| `SRC-D-28` | `NL013_B2_T0_GUARD_MAIN_ADJUDICATION_R1.md` | `b45dfeb8cdaa32192d8c9c7243977a43d204e2014ad002c94cf9bc2f14eeabcb` | MAIN 对节点矩阵的裁决 | 在效 | MAIN `ADJUDICATION`（`EV-14`） |
| `SRC-D-29` | `NL013_B2_T0_GUARD_COMPREHENSIVE_REPAIR_TICKET_R1.md` | `0755680736a8c72bb2f8e9f9063c5b181509d651f30af98eacfb2e2717a9b8e6` | T0 综合修复票（冻结 D-a…D-g） | 历史 | 票面（`EV-15`） |
| `SRC-D-30` | `NL013_B2_T0_GUARD_INDEPENDENT_REVIEW_R1.md` | `1e5eb49e7a59d869e335f31529209922add99a88c3766a75aa0ac86b7b84dd15` | T0 守卫实现独立复核 | 历史 | `REVIEW`；结论 **B0 / M0 / m1**（`EV-16`） |
| `SRC-D-31` | `NL013_B2_TA1_CONTRACT_SURFACE_RECEIPT_R1.md` | `9460190f5fed84fc35246ece65884cc633369a06ce5e1f999a438bf6d8383d0a` | T-A1 合同面交付回执 | 历史 | 作者自述（`EV-17`） |
| `SRC-D-32` | `NL013_B2_TA1_CONTRACT_SURFACE_INDEPENDENT_REVIEW_R1.md` | `94657dbc449a62b9d09f3b11a2e8190f32da76ebd48d7a2d3eda02ea0d8d32f3` | T-A1 窄合同面未参与者复核 | 历史 | `REVIEW`；结论 **B0 / M0 / m1**（`EV-17`）；其唯一 MINOR 是 AJV 探针不可重放、仓库内无正/负 validator 用例，**并被指派给 T-B/T-H** |
| `SRC-D-33` | `NL013_B2_TA1_CURRENT_TREE_DRIFT_NOTICE_R1.md` | `52b396f8e7de6fb6dc2d0f305a0719a4208832ffb3a60858dd45198a5a18b03e` | 共享树漂移通知 | 历史 | 事实记录（`EV-26`） |
| `SRC-D-34` | `NL013_B2_R7_STRUCTURAL_PLAN_TICKET_R1.md` | `47782651c4bd677573fb62cc243d833c374d0a33459cf252d7fcc55364478fd3` | R7 的写作票 | 历史 | MAIN `WRITING_TICKET`（`EV-22`） |
| `SRC-D-35` | `NL013_B2_R6_3_MAIN_DISPATCH_TICKET_R1.md` | `f3e282c0009df01d9a9c514df4077eb8311137ca594ff8e8f34b64af58088c27` | R6.3 的派发票（MAIN→作者） | 历史 | 票面（`EV-20` 的组成部分） |
| `SRC-D-36` | `NL013_B2_R6_3_INDEPENDENT_REVIEW_TICKET_MAIN_R1.md` | `dc2432932803e624d20a02d2c528a5c87a81e1dede1f122cb2c147fdaec7d06d` | R6.3 的独立复核票 | 历史 | 票面 |
| `SRC-D-37` | `NL013_B2_PRODUCER_PARTITION_IMPLEMENTATION_PLAN_R2.md` | `5e8582e76a1f1a785981f3e7e2c8e64c9529533273ced735d84177ce76bcd690` | 计划 R2 | 历史（不可变） | 其独立复核在本工作树中不是文件；按 `SRC-D-03` §90–§95 **转述**，不作一手复述（`EV-02`） |
| `SRC-D-38` | `NL013_B2_PRODUCER_PARTITION_IMPLEMENTATION_PLAN_R3.md` | `9abb2f121d25ccf63686b08ea4d0559a792321022b112bb2facfe7c4a9535beb` | 计划 R3 | 历史（不可变） | 同上，转述（`EV-03`） |
| `SRC-D-39` | `NL013_B2_PRODUCER_PARTITION_IMPLEMENTATION_PLAN_R4.md` | `73173459f79e2e9a622ab704ee690891310fea955e55a255e8481ed47e1625b3` | 计划 R4 | 历史（不可变） | 同上，转述（`EV-04`） |
| `SRC-D-40` | `NL013_B2_PLAN_COORDINATION_TICKET_R1.md` | `c809841d05c8978deaf5e8f8a54b5590c331ed54c0a363dc306ee07ca9ba47b7` | B2 计划协调票（含 membership 权威的书面固定） | 历史 | 票面 |
| `SRC-D-41` | `NL013_B2_T0_GUARD_COMPREHENSIVE_REPAIR_RECEIPT_R1.txt` | `9e1319a7515dc400afc7a672da77d7102f0ff9526f360a9ac19868c68b501ce1` | T0 综合修复回执 | 历史 | 作者自述（`EV-15`） |
| `SRC-D-42` | `NL013_B2_CONTRACT_FREEZE_GUARD_RECEIPT_R3.txt` | `1fea5446e933447ef955b1053663b8896e83cc9c4adaf5de7a59a99281eb1723` | T0 R3 补强回执 | 历史 | 作者自述（`EV-19`） |
| `SRC-D-43` | `NL013_MAJOR8_HOST_ACCEPTANCE_READINESS_INDEPENDENT_REVIEW_R1.md` | `2f446d5b4fe5da7f38abe732185fb5f478e251a0fca8a0cf1af88080f829df78` | MAJOR-8 Host 验收就绪独审：§6.1–§6.8 冻结验收矩阵、copy-equivalence 裁定要求 | 历史 | `REVIEW`；结论 **MAJOR 8 blocked**（`EV-28`） |
| `SRC-D-44` | `NL013_B2_R6_2_PLAN_REPAIR_TICKET_MAIN.md` | `e9494f855b47a65f08e35752a147c72c6b44f12a8f0d362920adcba8cdbefb08` | MAIN 的 R6.2 窄修复票 | 历史 | 票面（`EV-20`） |
| `SRC-D-45` | `NL013_B2_R6_2_PREEDIT_OCCURRENCE_INVENTORY_TICKET.md` | `9d681f37a05796dc85003d93dcffcb91fef915ae5da13f3c7c5354b1e5b668e0` | MAIN 的 R6.2 occurrence 清单票 | 历史 | 票面（`EV-20`） |
| `SRC-D-46` | `NL013_B2_CONTRACT_FREEZE_GUARD_TICKET_R1.md` | `dc19bf80448404662cf630afc79719540b7a06bb235ca705567e6f2067e19cdf` | T0 合同冻结守卫的初始票 | 历史 | 票面（`EV-19`） |
| `SRC-D-47` | `NL013_B2_CONTRACT_FREEZE_GUARD_TICKET_R3.md` | `b202b077f6a62a1218c5ec02a2d87371eeda249a57b9f7ce9b9e297493315d4e` | T0 守卫 R3 补强票 | 历史 | 票面（`EV-19`） |
| `SRC-D-48` | `NL013_B2_CONTRACT_FREEZE_GUARD_REPAIR_TICKET_R1.md` | `2c2da8168c5300bc21b9241035e4b8b667bd148bff7c420e4a57b109ca98cfaf` | T0 守卫修复票（R3 收据的依据） | 历史 | 票面（`EV-19`） |
| `SRC-D-49` | `NL013_B2_TA1_CONTRACT_SURFACE_TICKET_R1.md` | `8a98a18fb881a04567d5c8bcf884bb9c0d65be7c229f052d4f6001dab8f99262` | T-A1 合同面票 | 历史 | 票面（`EV-17`） |

### 2.3 字节来源登记 `SRC-P-xx`

全部 digest 为作者在写作时从磁盘读到的值（`sha256sum`）。路径相对仓库根。

| Source ID | 路径 | 归属 | 角色 | SHA-256（写作时） |
|---|---|---|---|---|
| `SRC-P-01` | `docs/execution/nl-005-full-film-continuation/art-rollout-run-01/formal/chapters-script.json`（规范根） | 样本 | pinned 六章脚本（43 段平表） | `ad366234efc0bee8356c25d2dbc2cdf62eb263fd74c7e1bfb2576bd0db07afcf` |
| `SRC-P-02` | `.../chapters-storyboard.json`（规范根） | 样本 | pinned 分镜（43 shots / 32 explainer scenes / 448 subtitle cues） | `d1ae1ce6fee8404ad5c8d568bf2bd4decb1490666c5f11e74603e00a6d032b91` |
| `SRC-P-03` | `.../human-review-receipt.json`（规范根） | 样本 | pinned 人工六章范围收据 | `cb5116f8056193df3373a99981940116f134ef940a2ed23ac17fe76ab785bbb7` |
| `SRC-P-04` | `contracts/agent-driven-a.schema.json` | T-A1 | 公开 JSON Schema | `2d59d8147469e189aa5a915ae4047d8a46a92b2eed3607376bd678245fbf1361` |
| `SRC-P-05` | `src/contracts/agent-driven-types.ts` | T-A1 | 公开 TS 合同面 | `6ddb1ba251c4014822170f0b0d2981d7afb50617e38061ce6e8f81fa1528dfc5` |
| `SRC-P-06` | `tests/agent-driven/integration/contract-freeze.test.ts` | T0 | 合同冻结守卫（唯一文件） | `12aa678c569740a0339b6ec8293d30bdc3c6fdfb1166d67b95c8f26ea4b9da05` |
| `SRC-P-07` | `fixtures/nl013-b2/agent-driven-a-post-b2.schema.json` | T0 | 隔离候选 B 的 durable fixture | `2861165489877c3729ef790d02f11479e42bd4da4bcfa0e0bfc615a8a431236e` |
| `SRC-P-08` | `src/mcp/mcp-server.ts` | T-A2 | 门面契约版本协商 | `653a1b0616c1dacfacd72fb6edea180bba21647012f73ac1c3cf305ee8f41c9e` |
| `SRC-P-09` | `src/host/agent-driven/creation-application.ts` | T-A2 | Host 实例生产者 | `5a6a21a153a8882c39fd3f49a5ab3057109ee9ad1578cdb4d7238f3e24280c4f` |
| `SRC-P-10` | `src/host/creative/conversation-brief-import.ts` | T-A2 | intake 导入 | `0563e02ec6dea22b23913fd00db7580cfe26e4bd8ca15b32ad28bf19496ebf39` |
| `SRC-P-11` | `src/host/agent-driven/start-runtime.ts` | T-A2 | 运行期启动与开关 | `8dde2bb55203f10f46d2629ad11d5f3cb15cdd74a3b29d0ccf1a19c093849a70` |
| `SRC-P-12` | `src/host/creative/fixed-workflow-service.ts` | T-A2 | Host 侧拒绝点 P3 | `be6ee489e4255fb37d88f6bee59e3f82d3ab6a195f38e5013df615dc78801126` |
| `SRC-P-13` | `src/host/creative/research-inputs.ts` | T-B | 生产者校验（C3） | `979cc8a4b45efaccb62b97fee7bf19b146c255ce881b0e474a7dba95b4e56044` |
| `SRC-P-14` | `src/host/render/assembly-ports.ts` | T-C | 载体与装配端口 | `5c9ed81cc56bee66e1400aef5498f7ffd11d1394508ef42f52b5016f8a450a38` |
| `SRC-P-15` | `src/host/render/native-draft-plan.ts` | T-C | 计划事实与摘要 | `43f237d8ab90c8a1a098def1634a56ace84c49d7da1ff752d9f4f2b0fac0363a` |
| `SRC-P-16` | `src/host/agent-driven/created-draft-processor.ts` | T-D | stage 投影 | `bd5b6f33163d9e1552431dd787c2688b365c0f512a0750bf04bb6b3a53e8a94a` |
| `SRC-P-17` | `src/host/agent-driven/prepared-draft-verifier.ts` | T-E | verifier 往返 | `7161d69e458fd92cb948049745d1156a9d13239df0e81b09ff05b3a6f58d2c07` |
| `SRC-P-18` | `src/host/agent-driven/nl013-chapter-facts.ts` | T-F | 生产读取（M1 接缝） | `cfaf37d8df71973c245b8ddabc5160a55c56c4906ee858425deceda0e2e8fee0` |
| `SRC-P-19` | `src/host/agent-driven/nl013-feedback-service.ts` | M1 接缝（**不属于任何 B2 票**） | 反馈服务 | `becb082d90b8c6f3670c4c64c6b1d5edfb1807c1ef52e2f5d242f8b84900c215` |
| `SRC-P-20` | `src/contracts/native-workbench-validators.mjs` | T-A3（重新生成） | 原生工作台校验器 | `3f03a2ec1ceed91fa1f590897c7a7b1aef0ac5d5a02a9ac0c7525c955d9da199` |
| `SRC-P-21` | `src/contracts/native-workbench-validator-inputs.json` | T-A3（重新生成） | 生成器输入 | `e1c512561c7e4b24935230fb9454e074cf8a6a4ef5effd3ba4064f230858007b` |
| `SRC-P-22` | `contracts/agent-driven-a.v2.source-manifest.json` | T-A3（重新 pin） | research-v2 来源身份清单 | `b69af193844c02e7aa49b49380dc912d1c51151ec2840df7d0771943c842c4f0` |
| `SRC-P-23` | `src/host/agent-driven/research-template-v2-identity.ts` | T-A3（重新 pin） | 身份计算实现 | `30ff8165e0e58349c5fc26d660619a813ce04439dd9abe1edf379a137f92c006` |
| `SRC-P-24` | `src/host/agent-driven/chapter-index.ts` | 无（既有代码） | `chapterDeclarationsFromSections` helper（禁止作为 membership 来源，见 §6.3 `P-3`） | `a1b0315ce620c2385d498552c4ce5312cd0d47329b6f184f604251eff1ee39c4` |
| `SRC-P-25` | `src/host/agent-driven/nl013-feedback-store.ts` | M1 接缝（**不属于任何 B2 票**） | 反馈持久化 | `73fbc32b5d444e0a3bc9ae8a2993fb9ae2ff89ed21ce8213d4f8173228ad27cb` |

`SRC-P-01 … SRC-P-03` 位于**规范根** `Narralens/docs/…`，不在本 agent-driven 工作树内。
作者在写作时从规范根重读并确认三者 digest 与 `SRC-D-01` 的 pin 逐字相同（§13.1 记录命令与退出码）。

### 2.4 被审计引用全集 `SRC-REF-001 … SRC-REF-168` 与逐行落点

下表逐行转录 `SRC-D-22`（R6.3 的 168 条全量处置表）中含版本名的 168 条物理引用行，
并为每一行给出**在 R8 中的落点**：一个 R8 的稳定 ID（事实行 / 事件行 / 节点 / 边 / 登记行 / hold / 不变量 / 源行），
或 `OMITTED` 加**显式省略理由**。

**列的含义。** `源`= R6.2 中的行号；`类`= 该行在 R6.3 处置表中的分类（`REWR` R6.2 重写 / `HIST` 继承的历史块 / `FIXIN` R6.1 需修处 / `PTR` 指针行）；
`摘要`= 该行前 12 个十六进制字符所对应的源文件 digest 片段（来源：`SRC-D-22` 的处置表）；
`落点`= R8 承载该行内容的稳定 ID；`落点说明`= 落点为什么在**语义上**承载该行。

**规则 R2.5（落点必须逐行可核）。** 表中 168 行必须与 `SRC-D-22` 的 168 行一一对应，编号连续无缺；
每一行的落点必须是本文件中已定义的 ID（或 `OMITTED` 加理由）；
**不得**以「机械行数相等」代替语义核对：复核者必须对每一行验证「该行的断言」与「落点所承载的断言」是否同一件事，
凡语义不符即判该行 MAJOR。

| 引用 | 源 | 类 | 摘要 | 落点 | 落点说明 |
|---|---|---|---|---|---|
| `SRC-REF-001` | L1 | REWR | `69591c48ad4c` | `EV-20` | R6.2 的抬头与作者行：其为一次文档修订，唯一落点是作者回执事件行 |
| `SRC-REF-002` | L4 | REWR | `99566d4a44d4` | `EV-20` | R6.2 的状态行（PLAN ONLY / 未独审）：落在 R6.2 的作者回执事件行 |
| `SRC-REF-003` | L5 | REWR | `c07f4bc36d30` | `EV-20` | R6.2 的作者行：落在 R6.2 的作者回执事件行 |
| `SRC-REF-004` | L17 | HIST | `77c2840aad0e` | `SR-16` | 「R6.2 supersedes R6.1，R6.1 及更早计划字节不变」落在 R6.2 的登记行（SV-08） |
| `SRC-REF-005` | L22 | FIXIN | `83f94482da2e` | `SRC-D-12` | 该行引用 MAIN 对 R6.1 复核的处置 digest：其字节身份落在该 Source 行 |
| `SRC-REF-006` | L23 | REWR | `a5c00c8ff052` | `SR-17` | 「R6.2 是新文件」落在 R6.1 的登记行 |
| `SRC-REF-007` | L25 | REWR | `794de31e5473` | `EV-20` | 「R6.2 只改文档，不改任何决定」落在 R6.2 的作者回执事件行 |
| `SRC-REF-008` | L37 | HIST | `7f9b19142478` | `EV-09` | MAIN 复盘的根因 4：落在 MAIN 对 R6.1 的处置与返工复盘事件行 |
| `SRC-REF-009` | L40 | REWR | `b67ea752380a` | `RR-1` | 「唯一活体状态条目」规则在 R8 由 §0 规则 RR-1 承载 |
| `SRC-REF-010` | L54 | REWR | `fbed9eda7895` | `SR-15` | 继承块逐字保留：落在 R6.3 的冻结登记行 |
| `SRC-REF-011` | L67 | REWR | `345138c8ca01` | `MX-08` | 「四个输入、各自决定什么」在 R8 由来源登记与变异/事实矩阵共同承载，落 §2.2 起的来源表与 MX-08 |
| `SRC-REF-012` | L69 | REWR | `6420e01dc1e1` | `SRC-D-12` | 输入表的一行（MAIN 处置 digest）：落在该 Source 行 |
| `SRC-REF-013` | L72 | HIST | `72828a837607` | `SRC-D-17` | 输入表的一行（occurrence 清单 digest）：落在该 Source 行 |
| `SRC-REF-014` | L78 | HIST | `38f8ee290220` | `EV-20` | 「清单标出的行不等于全部行」的作者声明：落在 R6.2 的作者回执事件行 |
| `SRC-REF-015` | L80 | FIXIN | `fb07102fc3b3` | `OMITTED` | 省略理由：该行是 R6.2 §0.9 的内部待办条目，不是 R8 的受管主体；其活体后继是 R8 §12 的未决事实，不重复登记 |
| `SRC-REF-016` | L98 | FIXIN | `a619e64398a8` | `EV-20` | 「R6.2 相对 R6.1 的十项变更」落在 R6.2 的作者回执事件行 |
| `SRC-REF-017` | L102 | FIXIN | `35f2ea668f69` | `EV-20` | 「§0.3 重写为唯一活体状态条目」落在 R6.2 的作者回执事件行 |
| `SRC-REF-018` | L125 | FIXIN | `dcb9d59c56a4` | `EV-20` | 「R6.2 是状态与门修订，不作新决定」落在 R6.2 的作者回执事件行 |
| `SRC-REF-019` | L177 | REWR | `b31dcaca4dd0` | `EV-11` | 该行指向 MAIN 的裁决段落：落在 MAIN 对 R6.2 的反向搜索审计事件行 |
| `SRC-REF-020` | L272 | HIST | `a8abcd73819d` | `SR-17` | 被逐字保留的 R6.1 §0.2.3 块：落在 R6.1 的登记行 |
| `SRC-REF-021` | L300 | REWR | `6f2c4dc6a32d` | `RR-1` | 「指针块」的作用是唯一活体状态条目：R8 由 §0 规则 RR-1 承载 |
| `SRC-REF-022` | L304 | REWR | `8ce7e40cd594` | `RR-1` | 「唯一活体状态条目」在 R8 由 §0 规则 RR-1 承载 |
| `SRC-REF-023` | L310 | REWR | `db32c926f005` | `SR-27` | 「一次时间基线」在 R8 由写作时的仓库快照登记行承载 |
| `SRC-REF-024` | L312 | REWR | `92ad843ee52d` | `SR-27` | 「状态是读到的，不是产出的」在 R8 由快照登记行与 §3 的时点基线列承载 |
| `SRC-REF-025` | L322 | HIST | `287c5881503f` | `EV-09` | 「MAIN 处置持有 R6.1、未接受 R6.2」落在 MAIN 对 R6.1 的处置事件行 |
| `SRC-REF-026` | L334 | REWR | `922571b0ba2e` | `MX-02` | 票状态表在 R8 由票矩阵承载（每票的 owner/写集/测试写集/前置） |
| `SRC-REF-027` | L338 | FIXIN | `c4356a148ccc` | `T-A2` | T-A2 行（五个生产文件）：落在 T-A2 票矩阵行 |
| `SRC-REF-028` | L343 | FIXIN | `82ffab1cce45` | `SR-13` | 「本计划自身的复核 OPEN」在 R8 由 R8 的独审登记行承载 |
| `SRC-REF-029` | L348 | REWR | `c8536965b8ac` | `SR-01` | 「当前冻结候选、守卫 16/16」落在 T0 合同冻结守卫的登记行 |
| `SRC-REF-030` | L357 | REWR | `0b706e419baf` | `EV-19` | R3 §9.6 的复发记录：落在 T0 R3 补强收据事件行（修复前/后定点结果） |
| `SRC-REF-031` | L366 | FIXIN | `93ca48710d49` | `SR-18` | 「计划复审仍是 OPEN hold」落在 hold 集合的登记行 |
| `SRC-REF-032` | L386 | REWR | `458d119eebe5` | `SR-12` | 「必须达 B0/M0 且被 MAIN 接受」落在 R8 候选自身的登记行与其接受门 ND-13 |
| `SRC-REF-033` | L389 | REWR | `941916b97a40` | `NC-7` | 「本票不授权 T-A2」落在文档级非声明 NC-7 |
| `SRC-REF-034` | L412 | REWR | `eda32b1b67d4` | `ND-12` | G-1（本计划的独立复核）在 R8 由 R8 独审节点承载 |
| `SRC-REF-035` | L413 | FIXIN | `d53fbf2e67c0` | `ND-13` | G-2（MAIN 复接受 R8）在 R8 由 MAIN 裁定节点承载 |
| `SRC-REF-036` | L428 | REWR | `0a313f80cef8` | `INV-D10` | 「派发后证据不得作为派发前条件」在 R8 由三类依赖分离不变量承载 |
| `SRC-REF-037` | L434 | FIXIN | `7ff6367b47cc` | `OMITTED` | 省略理由：该行是历次门号对照表；R8 用 §5 的单一 DAG 取代门号对照，门的沿革改由 §4 事件行承载 |
| `SRC-REF-038` | L436 | HIST | `4024d3f24194` | `EV-14` | 「门号语义不变、活体对象改变」落在节点矩阵与其 MAIN 裁决的事件行 |
| `SRC-REF-039` | L533 | HIST | `7746a664e410` | `EV-09` | 「本节是 R6.1 的记录与 MAIN 的处置」落在 MAIN 对 R6.1 的处置事件行 |
| `SRC-REF-040` | L534 | HIST | `89b50d1c28f1` | `EV-09` | 同上的三点保留声明：落在 MAIN 对 R6.1 的处置事件行 |
| `SRC-REF-041` | L537 | HIST | `3440ce86e274` | `SR-18` | 「holds 仍然开放，解除条件未变」落在 hold 集合的登记行 |
| `SRC-REF-042` | L538 | HIST | `199422f78d81` | `SR-18` | 同上的保持声明：落在 hold 集合的登记行 |
| `SRC-REF-043` | L605 | HIST | `dd9ad773235f` | `EV-09` | R6.1 的四派工门映射块：落在 MAIN 对 R6.1 的处置事件行 |
| `SRC-REF-044` | L625 | HIST | `d7918ee8d6b4` | `RR-4` | 「指针块」的作用是把顺序指向唯一处：R8 由 §0 规则 RR-4 承载 |
| `SRC-REF-045` | L650 | HIST | `7a5443d0b8fc` | `EV-09` | 「四个根因与 R6.2 的回答」落在 MAIN 对 R6.1 的处置事件行 |
| `SRC-REF-046` | L653 | HIST | `bd77ffb1a932` | `EV-09` | 「冻结 R6.1，禁止零散改写」落在 MAIN 对 R6.1 的处置事件行 |
| `SRC-REF-047` | L656 | HIST | `7f5f9958ef4d` | `EV-09` | 根因表头：落在 MAIN 对 R6.1 的处置事件行 |
| `SRC-REF-048` | L660 | HIST | `be9eb9111f47` | `EV-11` | 根因 ③（复核设计只查表层字段与 diff 子集）：R8 的承载者是 MAIN 的反向搜索审计事件行；该根因在本轮以 R7 的 MAJOR-1/MAJOR-6 再现，消除构造见 §10.3 与 §10.8 |
| `SRC-REF-049` | L663 | HIST | `20b4fe8b9d15` | `EV-13` | 「MAIN 允许的下一步」落在 MAIN 对 R6.3 的处置事件行 |
| `SRC-REF-050` | L664 | FIXIN | `ccc91ff1a4ad` | `EV-20` | 「窄修订票 + 先交全篇 occurrence 清单」落在 R6.2 的作者回执事件行 |
| `SRC-REF-051` | L668 | HIST | `b40c04ac976e` | `EV-13` | 「以下逐字保留」落在 MAIN 对 R6.3 的处置事件行 |
| `SRC-REF-052` | L670 | HIST | `79b51571ed33` | `EV-13` | 逐字引文（R6.2 只做计划文档与新回执）：落在 MAIN 对 R6.3 的处置事件行 |
| `SRC-REF-053` | L671 | HIST | `3b38f5155326` | `ND-13` | 逐字引文（达 B0/M0 且 MAIN 接受后才可起草下一版；独审+MAIN 确认后才可能派 T-A2）：落在 MAIN 裁定节点，其后继是派发节点 |
| `SRC-REF-054` | L674 | HIST | `f0347cb5ed7b` | `NC-3` | 「R6.2 不做什么」落在文档级非声明 NC-3 |
| `SRC-REF-055` | L681 | HIST | `3572cda1a341` | `EV-08` | 「R6.1 的独立复核成为文件」落在 R6.1 的复核事件行 |
| `SRC-REF-056` | L688 | HIST | `557d8d78acd6` | `EV-08` | 「R6.2 对五项发现的逐项处置」落在 R6.1 的复核事件行 |
| `SRC-REF-057` | L690 | REWR | `373c820d6bea` | `SR-18` | 「复审结论作为开放 hold 承载」落在 hold 集合的登记行 |
| `SRC-REF-058` | L692 | REWR | `acb2c59a16e7` | `EV-08` | findings 表头：落在 R6.1 的复核事件行 |
| `SRC-REF-059` | L694 | HIST | `fc9ac85eb2a8` | `HD-10` | R6.1 MAJOR 1（活体对象）：落在对应的 hold 行 |
| `SRC-REF-060` | L695 | HIST | `a6c905138208` | `HD-11` | R6.1 MAJOR 2（自指派发门）：落在对应的 hold 行与 INV-D10 |
| `SRC-REF-061` | L696 | HIST | `92bbb7f9cc9f` | `HD-12` | R6.1 MINOR 1（复述算法欠定）：落在对应的 hold 行 |
| `SRC-REF-062` | L697 | HIST | `72259f6e0d99` | `HD-13` | R6.1 MINOR 2（裸写守卫 16/16）：落在对应的 hold 行 |
| `SRC-REF-063` | L698 | HIST | `7f86aec5c542` | `HD-14` | R6.1 MINOR 3（守卫复跑义务指向）：落在对应的 hold 行 |
| `SRC-REF-064` | L700 | REWR | `2a4cdffda0c6` | `SR-18` | 「R6.2 不解决五项发现」落在 hold 集合的登记行 |
| `SRC-REF-065` | L708 | REWR | `354504f646e7` | `EV-08` | 「R6.1 的复核是输入且被读过」落在 R6.1 的复核事件行 |
| `SRC-REF-066` | L715 | FIXIN | `3eab9ddb83a3` | `EV-20` | 「授权 = occurrence 清单 + 窄修订票」落在 R6.2 的作者回执事件行 |
| `SRC-REF-067` | L719 | REWR | `fbbf35a937ec` | `SR-13` | 「R6.2 自身独审不存在」在 R8 由 R8 的独审登记行承载 |
| `SRC-REF-068` | L721 | REWR | `a9544fdeb695` | `SR-16` | 「不是 MAIN 已接受 R6.2」落在 R6.2 的登记行（SV-08 SUPERSEDED） |
| `SRC-REF-069` | L736 | REWR | `7b2f39dab65b` | `RR-3` | 「复核是历史、不是接受」在 R8 由 §0 规则 RR-3 承载 |
| `SRC-REF-070` | L742 | HIST | `22a00ec091b6` | `EV-09` | 根因表头：落在 MAIN 对 R6.1 的处置事件行 |
| `SRC-REF-071` | L744 | PTR | `167c3646352e` | `HD-10` | MAIN 复盘里的 MAJOR 1：落在对应的 hold 行 |
| `SRC-REF-072` | L745 | REWR | `f8ca25e81d96` | `INV-D10` | MAIN 复盘里的 MAJOR 2（派发门自指、两个前置互为后继）：R8 由三类依赖分离不变量承载，消除构造见 §10.1 |
| `SRC-REF-073` | L746 | HIST | `5f76e0c42140` | `HD-12` | MINOR 1（复述算法欠定）：落在对应的 hold 行 |
| `SRC-REF-074` | L747 | PTR | `e7f8740cd199` | `HD-13` | MINOR 2（裸写守卫 16/16）：落在对应的 hold 行 |
| `SRC-REF-075` | L750 | REWR | `318d8b0eb05e` | `SR-18` | 「R6.2 对全部发现的处置」落在 hold 集合的登记行 |
| `SRC-REF-076` | L752 | REWR | `8935e958e78d` | `SR-18` | 「每项发现挂为显式 hold」落在 hold 集合的登记行 |
| `SRC-REF-077` | L754 | REWR | `a861cc13c6b3` | `NC-7` | 「不实现、不授权、不派发」落在文档级非声明 NC-7 |
| `SRC-REF-078` | L755 | PTR | `b35cf423cbd6` | `ND-13` | 逐字引文（达 B0/M0 且 MAIN 接受后才可起草下一版）：落在 MAIN 裁定节点 |
| `SRC-REF-079` | L760 | REWR | `cff4f74afd30` | `EV-09` | 继承文本表头：落在 MAIN 对 R6.1 的处置事件行 |
| `SRC-REF-080` | L767 | HIST | `3d602c58483d` | `SR-21` | 「冻结的合同形状、路径范围、验证矩阵」落在合同版本与路径范围的登记行 |
| `SRC-REF-081` | L770 | REWR | `8cf92908735f` | `SR-18` | 「十四项 hold，无一被 R6.2 释放」落在 hold 集合的登记行 |
| `SRC-REF-082` | L772 | REWR | `9025ba4ae40f` | `EV-20` | 「R6.2 是窄文档修订」落在 R6.2 的作者回执事件行 |
| `SRC-REF-083` | L775 | REWR | `c3a99c58d835` | `SR-18` | holds 表头：落在 hold 集合的登记行 |
| `SRC-REF-084` | L777 | HIST | `64dd47f9ba7c` | `HD-01` | R5 的 M1：落在对应的 hold 行 |
| `SRC-REF-085` | L786 | REWR | `c90c603fa18c` | `HD-10` | R6.1 MAJOR 1：落在对应的 hold 行 |
| `SRC-REF-086` | L788 | REWR | `0ed9b1ed8459` | `HD-12` | R6.1 MINOR 1：落在对应的 hold 行 |
| `SRC-REF-087` | L800 | REWR | `4e7d58db051c` | `EV-29` | 历史块表头：落在历史台账的冻结事件行 |
| `SRC-REF-088` | L813 | REWR | `3eb8af2f4f98` | `SR-18` | 「R6/R6.1 的每版本限制清单」落在 hold 集合的登记行 |
| `SRC-REF-089` | L819 | FIXIN | `a0dd260c2e4a` | `EV-20` | 「occurrence 清单被引用」落在 R6.2 的作者回执事件行 |
| `SRC-REF-090` | L821 | HIST | `d5691edbb1a1` | `EV-20` | 「清单拒绝猜测」落在 R6.2 的作者回执事件行 |
| `SRC-REF-091` | L826 | REWR | `2f6c0bf5b578` | `EV-20` | AMBIGUOUS 处置表头：落在 R6.2 的作者回执事件行 |
| `SRC-REF-092` | L828 | REWR | `9ac6a7c1515b` | `HD-09` | occurrence 项 1（L6 矩阵行是否属老合同形状）：落在 AJV/validator 用例覆盖的 hold 行，指派给 T-B/T-H |
| `SRC-REF-093` | L831 | REWR | `3eddbdb47aa3` | `SR-27` | occurrence 项 4（时间基线自指）：落在写作时的仓库快照登记行 |
| `SRC-REF-094` | L833 | HIST | `ff2322eecbf1` | `SR-27` | occurrence 项 6（两句话是否旧条件）：落在写作时的仓库快照登记行 |
| `SRC-REF-095` | L834 | REWR | `6fac5886a8b8` | `EV-20` | occurrence 项 7（是否存在未登记的执行条目）：落在 R6.2 的作者回执事件行 |
| `SRC-REF-096` | L930 | FIXIN | `cbf296f95927` | `SRC-D-08` | 源清单第 45 行（R6 计划文件）：落在该 Source 行 |
| `SRC-REF-097` | L932 | FIXIN | `6a88c017f680` | `SRC-D-09` | 源清单第 47 行（R6 复核文件）：落在该 Source 行 |
| `SRC-REF-098` | L933 | REWR | `26eae74af36f` | `SRC-D-12` | 源清单第 48 行（MAIN 对 R6.1 的处置）：落在该 Source 行 |
| `SRC-REF-099` | L934 | HIST | `3650c57a6572` | `SRC-D-44` | 源清单第 49 行（MAIN 的 R6.2 修复票）：落在该 Source 行 |
| `SRC-REF-100` | L935 | HIST | `961c133a48fc` | `SRC-D-45` | 源清单第 50 行（occurrence 清单票）：落在该 Source 行 |
| `SRC-REF-101` | L999 | FIXIN | `1850be2ea194` | `SR-26` | 「R6.1 44 行中新增若干行」的计数陈述：落在被审计引用全集的登记行 |
| `SRC-REF-102` | L1000 | HIST | `2435d0b0f394` | `SR-26` | 「没有一行不等」的陈述：落在被审计引用全集的登记行 |
| `SRC-REF-103` | L1028 | FIXIN | `3685d5ace6a9` | `SR-26` | 「基线差」的计数陈述：落在被审计引用全集的登记行 |
| `SRC-REF-104` | L1029 | HIST | `e9d028adaa01` | `EV-20` | 「R6.2 未改任何生产/测试/合同文件」落在 R6.2 的作者回执事件行 |
| `SRC-REF-105` | L1031 | HIST | `521d030a11aa` | `EV-20` | 「新增七行」的陈述：落在 R6.2 的作者回执事件行 |
| `SRC-REF-106` | L1032 | FIXIN | `3aac604a6cf0` | `EV-20` | 新增行的逐行说明：落在 R6.2 的作者回执事件行 |
| `SRC-REF-107` | L1033 | FIXIN | `cc11ee6a5af1` | `EV-20` | 「移除若干行」的陈述：落在 R6.2 的作者回执事件行 |
| `SRC-REF-108` | L1034 | HIST | `1b57fbfa9a84` | `SR-26` | 「44 行相同 + 7 行新增」的计数陈述：落在被审计引用全集的登记行 |
| `SRC-REF-109` | L1036 | FIXIN | `d917f9016f2a` | `EV-20` | 「其后写的文件其 digest 会在其后公布」落在 R6.2 的作者回执事件行 |
| `SRC-REF-110` | L2487 | REWR | `3569f5aa82a6` | `MX-02` | 「当前 T-A2 条件」的指针：在 R8 由票矩阵承载 |
| `SRC-REF-111` | L2607 | HIST | `938bcfd2912c` | `HD-02` | 「R6.2 对 M2 第一、第四条的锚点」落在 M2 的 hold 行 |
| `SRC-REF-112` | L2613 | REWR | `0ed03e3f865b` | `MX-02` | 「M2 要求的写集矩阵由下一版产出」在 R8 由票矩阵承载 |
| `SRC-REF-113` | L2682 | REWR | `9653e0194046` | `RR-1` | 「本节不声明自己的状态」在 R8 由 §0 规则 RR-1 承载 |
| `SRC-REF-114` | L2688 | REWR | `4cada19501bc` | `SR-16` | 「复核半边的活体对象是 R6.2」落在 R6.2 的登记行 |
| `SRC-REF-115` | L2693 | REWR | `7cec8259429d` | `EV-07` | 「复核已执行，冻结 R6 已记录」落在 R6 的复核事件行 |
| `SRC-REF-116` | L2694 | REWR | `8f856b1f2e66` | `SR-13` | 「剩下的只是复核半边」在 R8 由 R8 的独审登记行承载 |
| `SRC-REF-117` | L2696 | FIXIN | `f2e136517070` | `EV-09` | 「R6.1 复核已交付、MAIN 持有 R6.1」落在 MAIN 对 R6.1 的处置事件行 |
| `SRC-REF-118` | L2704 | REWR | `c6d9f86ef687` | `T-A2` | T-A2 的写集行（五个生产文件）：落在 T-A2 票矩阵行 |
| `SRC-REF-119` | L2827 | REWR | `16e1c224465a` | `EV-20` | 「R6.2 不重排任何边、不扩任何写集」落在 R6.2 的作者回执事件行 |
| `SRC-REF-120` | L2957 | HIST | `376e5241586d` | `L-6` | L6 合同版本协商测试层：在 R8 由测试层 L-6 承载 |
| `SRC-REF-121` | L3113 | REWR | `452b1fc6588f` | `SR-18` | 「R6.2 未解除任何事」落在 hold 集合的登记行 |
| `SRC-REF-122` | L3331 | REWR | `527ab383019d` | `HD-03` | M-12（拼写出现在 schema）：落在 M3 的能力/有效谓词 hold 行 |
| `SRC-REF-123` | L3336 | REWR | `75ed42bb4258` | `EV-14` | M-17（MAIN 对合同冻结守卫的裁定）：落在节点矩阵与其 MAIN 裁决的事件行 |
| `SRC-REF-124` | L3340 | FIXIN | `6140fa9faea3` | `SR-18` | M-21（R5 复核发现的释放）：落在 hold 集合的登记行 |
| `SRC-REF-125` | L3415 | REWR | `213cf94ee8a9` | `SR-01` | 「下游同时依赖守卫与 R5 处置」落在 T0 合同冻结守卫的登记行 |
| `SRC-REF-126` | L3416 | REWR | `11ac2dce0602` | `EV-18` | 「§99 运行与 T-A1 回执」落在 MAIN 当前字节复跑事件行 |
| `SRC-REF-127` | L3437 | REWR | `eced82c8db9e` | `ND-12` | 「门就是复核半边」在 R8 由独审节点承载 |
| `SRC-REF-128` | L3481 | REWR | `6516a712a743` | `RR-1` | 「活体状态在唯一处」在 R8 由 §0 规则 RR-1 承载 |
| `SRC-REF-129` | L3482 | REWR | `c0a21bbb3fff` | `RR-4` | 「门的顺序在唯一处」在 R8 由 §0 规则 RR-4 承载 |
| `SRC-REF-130` | L3485 | HIST | `14c7b216f773` | `EV-09` | 本节指针：落在 MAIN 对 R6.1 的处置事件行 |
| `SRC-REF-131` | L3487 | REWR | `237560a63a08` | `SR-13` | 「复核半边指向本版复核」在 R8 由 R8 的独审登记行承载 |
| `SRC-REF-132` | L3488 | REWR | `351b26408511` | `EV-09` | 「C-2 门措辞锚定 R6.2」落在 MAIN 对 R6.1 的处置事件行 |
| `SRC-REF-133` | L3489 | REWR | `d3fc6b07cc2b` | `EV-20` | 「R6.2 未运行任何东西」落在 R6.2 的作者回执事件行 |
| `SRC-REF-134` | L3490 | REWR | `22ee934ac041` | `EV-20` | 「未改完成判据、变异目标与计数」落在 R6.2 的作者回执事件行 |
| `SRC-REF-135` | L3879 | PTR | `02e21e68bc6f` | `NC-1` | 「当前限制清单」的指针：在 R8 由文档级非声明 NC-1 承载 |
| `SRC-REF-136` | L3881 | HIST | `409fde6bc3a5` | `NC-1` | R6.2 自身限制清单：在 R8 由文档级非声明 NC-1 承载 |
| `SRC-REF-137` | L3883 | HIST | `456d035db36a` | `SR-16` | 「R6.2 待 MAIN 接受、自身未独审」落在 R6.2 的登记行 |
| `SRC-REF-138` | L3885 | HIST | `fc5b7657da99` | `RR-3` | 「MAIN 的窄接受按原样记录，不是对 B2 等的接受」在 R8 由 §0 规则 RR-3 承载 |
| `SRC-REF-139` | L3886 | FIXIN | `8b711d3a9893` | `NC-8` | 「不构成对 B2/NL-013/NL-014/V1 的接受」落在文档级非声明 NC-8 |
| `SRC-REF-140` | L3888 | HIST | `0e9f0b4c8ad5` | `NC-1` | 「R6.2 未运行任何东西」落在文档级非声明 NC-1 |
| `SRC-REF-141` | L3890 | HIST | `c0ba04d4e033` | `SR-01` | 「每个数字都来自既有运行」落在 T0 合同冻结守卫的登记行 |
| `SRC-REF-142` | L3893 | HIST | `d08c91bbf417` | `EV-20` | 「贡献是文本」落在 R6.2 的作者回执事件行 |
| `SRC-REF-143` | L3896 | HIST | `d9ed4c29b33a` | `SR-18` | 「不释放任何事」落在 hold 集合的登记行 |
| `SRC-REF-144` | L3900 | HIST | `9ae81e76db50` | `SR-13` | 「R6.2 自身独审不存在、作者不得自签」在 R8 由 R8 的独审登记行承载 |
| `SRC-REF-145` | L3903 | HIST | `19b263c7b600` | `SR-05` | 「票未开」落在 T-A2 的登记行（未派发） |
| `SRC-REF-146` | L3905 | HIST | `35e7c47c8f9f` | `EV-20` | 「未改生产字节、测试、合同、夹具」落在 R6.2 的作者回执事件行 |
| `SRC-REF-147` | L3906 | FIXIN | `87dba6f29b9d` | `EV-20` | 「只写了 R6.2 及其回执」落在 R6.2 的作者回执事件行 |
| `SRC-REF-148` | L3909 | HIST | `154747e2fc07` | `NC-5` | 「未重哈希任何生产文件」落在文档级非声明 NC-5 |
| `SRC-REF-149` | L3910 | HIST | `431a1095dc75` | `SR-28` | 「只重读了 digest」在 R8 由字节来源登记的实测登记行承载 |
| `SRC-REF-150` | L3912 | FIXIN | `31b81b960b4d` | `EV-20` | 「R6.2 自身 SHA 公布在作者回执」落在 R6.2 的作者回执事件行；R8 的对应物是 §13.3 |
| `SRC-REF-151` | L3914 | HIST | `7074b0495120` | `SR-19` | 「未改合同形状、membership 规则、票面」落在 membership 权威的登记行 |
| `SRC-REF-152` | L3921 | FIXIN | `e98a74fc5dac` | `EV-29` | 「occurrence 处置映射每一处出现」落在历史台账的冻结事件行 |
| `SRC-REF-153` | L3922 | HIST | `28e91a4f703f` | `EV-29` | 「映射不关闭任何事」落在历史台账的冻结事件行 |
| `SRC-REF-154` | L3925 | HIST | `7e96dd6eb810` | `EV-29` | 「不声称 MAIN 的验证」落在历史台账的冻结事件行 |
| `SRC-REF-155` | L3926 | FIXIN | `477224caac6d` | `EV-20` | 「827 处 0 未解释命中是作者的主张」落在 R6.2 的作者回执事件行 |
| `SRC-REF-156` | L3928 | REWR | `04c6fb2ecd7e` | `RR-3` | 「R6/R6.1 的限制保留为历史」在 R8 由 §0 规则 RR-3 承载 |
| `SRC-REF-157` | L4050 | REWR | `c291cfb8c9c0` | `SR-18` | 「限制清单按 owner 归属」落在 hold 集合的登记行 |
| `SRC-REF-158` | L4057 | PTR | `8000ec8878b8` | `SR-16` | B-1（R6.2 未被 MAIN 接受）：落在 R6.2 的登记行 |
| `SRC-REF-159` | L4060 | FIXIN | `2b2819bf08ea` | `EV-02` | B-4（部分复核报告不是文件）：落在 R2 复核的转述事件行 |
| `SRC-REF-160` | L4063 | REWR | `35ca2e1261c4` | `ND-49` | B-7（真实 Host 侧未动且有门）：在 R8 由 Host 写授权节点承载 |
| `SRC-REF-161` | L4069 | FIXIN | `5ad669aeccf7` | `SR-18` | B-13（R5 的七个 MAJOR 未释放）：落在 hold 集合的登记行 |
| `SRC-REF-162` | L4071 | REWR | `27e9f27e2cd4` | `SR-13` | B-15（R6.2 独审不存在、MAIN 复接受待做）：落在 R8 的独审登记行 |
| `SRC-REF-163` | L4072 | HIST | `b4ef3a12339b` | `EV-20` | B-16（827 处处置是文档行为）：落在 R6.2 的作者回执事件行 |
| `SRC-REF-164` | L4076 | REWR | `c764a9537eb8` | `RR-1` | 「只保留一个账」在 R8 由 §0 规则 RR-1 承载 |
| `SRC-REF-165` | L4080 | HIST | `bf2825f9ba6b` | `EV-20` | 「R6.2 删除该表且未标为历史」的自我记述：落在 R6.2 的作者回执事件行 |
| `SRC-REF-166` | L4093 | HIST | `6a626a854cbc` | `SR-18` | 「§0.7.1 指引」落在 hold 集合的登记行 |
| `SRC-REF-167` | L4098 | HIST | `254dab41c217` | `NC-1` | 「§8.6 指引」落在文档级非声明 NC-1 |
| `SRC-REF-168` | L4110 | REWR | `2ed0e91644bb` | `SR-18` | 「五项发现 + 十四 hold + 自身限制」的合流指引：落在 hold 集合的登记行 |

**落点分布（按落点 ID 计数，供 §9 的 `V-F` 复核）。**

| 落点 | 行数 | 落点 | 行数 | 落点 | 行数 |
|---|---|---|---|---|---|
| `EV-02` | 1 | `HD-14` | 1 | `SR-12` | 1 |
| `EV-07` | 1 | `INV-D10` | 2 | `SR-13` | 6 |
| `EV-08` | 4 | `L-6` | 1 | `SR-15` | 1 |
| `EV-09` | 13 | `MX-02` | 3 | `SR-16` | 5 |
| `EV-11` | 2 | `MX-08` | 1 | `SR-17` | 2 |
| `EV-13` | 3 | `NC-1` | 4 | `SR-18` | 17 |
| `EV-14` | 2 | `NC-3` | 1 | `SR-19` | 1 |
| `EV-18` | 1 | `NC-5` | 1 | `SR-21` | 1 |
| `EV-19` | 1 | `NC-7` | 2 | `SR-26` | 4 |
| `EV-20` | 30 | `NC-8` | 1 | `SR-27` | 4 |
| `EV-29` | 4 | `ND-12` | 2 | `SR-28` | 1 |
| `HD-01` | 1 | `ND-13` | 3 | `SRC-D-08` | 1 |
| `HD-02` | 1 | `ND-49` | 1 | `SRC-D-09` | 1 |
| `HD-03` | 1 | `OMITTED` | 2 | `SRC-D-12` | 3 |
| `HD-09` | 1 | `RR-1` | 6 | `SRC-D-17` | 1 |
| `HD-10` | 3 | `RR-3` | 3 | `SRC-D-44` | 1 |
| `HD-11` | 1 | `RR-4` | 2 | `SRC-D-45` | 1 |
| `HD-12` | 3 | `SR-01` | 3 | `T-A2` | 2 |
| `HD-13` | 2 | `SR-05` | 1 | — | — |

**省略行清单（`OMITTED`，共 2 行）。** 

- `SRC-REF-015` —— 省略理由：该行是 R6.2 §0.9 的内部待办条目，不是 R8 的受管主体；其活体后继是 R8 §12 的未决事实，不重复登记
- `SRC-REF-037` —— 省略理由：该行是历次门号对照表；R8 用 §5 的单一 DAG 取代门号对照，门的沿革改由 §4 事件行承载

**未落点检查（作者侧自检，见 §13.1）。** 表中不存在既无落点也无省略理由的行；
不存在落点指向本文件未定义 ID 的行；`OMITTED` 的行全部带显式理由。

### 2.5 落点语义规则

**规则 R2.5.1（同一断言）。** 落点所承载的断言，必须与源行所断言的是**同一件事**。
只是"都提到了同一个 ID"、"都提到了同一个门"、"都提到了同一个文件"不算同一断言。
复核者对 168 行逐行做这一判定；只要有一行不满足，即判该行 MAJOR，并要求作者改落点或改源行的处置说明。

**规则 R2.5.2（分类计数与处置表一致）。** 168 行的分类计数必须与 `SRC-D-22` 的处置表一致。
作者写作时读到的分类分布如下（§13.1 记录了读取命令与退出码）：

| 分类 | 行数 | 含义 |
|---|---|---|
| `REWR` | 71 | R6.2 重写的行 |
| `HIST` | 63 | 从 R6.1 逐字继承的历史块行 |
| `FIXIN` | 29 | R6.1 记录在案、需修处的行 |
| `PTR` | 5 | 指针行 |
| **合计** | **168** | 与 `SRC-D-22` 的 168 行一一对应，编号连续无缺 |

**规则 R2.5.3（"当前状态"不是落点）。** 落点不得是 §3 以外的位置描述（章节号、散文句子）。
`SRC-REF-048` 在 R7 中落到"另一版的陈旧状态"，本版把它落到 `EV-11`，并在 §2.4 的落点说明中
写明源↔目标的同一断言关系与本轮的再现路径（§10.3、§10.8）。

**规则 R2.5.4（历史行落到历史行）。** 源行属于 `HIST` 或 `PTR` 类、断言的是"某历史候选的自身状态/限制/未决"时，
其落点必须是 §4 的事件行或 §3 的登记行中**明确标注该历史候选**的那一行，
不得落到与该历史候选无关的当前行（例如"某票现在可以怎么写"）。

---

## 3. 状态登记（State Register）

### 3.1 状态词闭集

下表是本文件允许使用的**全部**状态词。别处出现状态词，必须是本表中的码，或引用 §3.2 的 `SR` 行 ID。

| 状态码 | 状态词 | 含义（不得扩写为其它含义） |
|---|---|---|
| `SV-01` | `EXECUTED_ACCEPTED_NARROW` | 已执行并被 MAIN **窄接受**（只覆盖该窄范围，不等于阶段通过） |
| `SV-02` | `CLOSED_NARROW` | 已由独立复核闭合，且其唯一 MINOR 已按其释放条件指派 |
| `SV-03` | `OPEN_NOT_DISPATCHED` | 未派发（票面或产物尚不存在） |
| `SV-04` | `NOT_AUTHORIZED` | 未获授权；本轮不得发生 |
| `SV-05` | `NOT_PASSED` | 未通过（验收层级尚未取得结论） |
| `SV-06` | `BLOCKED_REVIEW_PENDING` | 候选已成形，等待独立复核 |
| `SV-07` | `CANDIDATE_FROZEN` | 候选被冻结（不再修改） |
| `SV-08` | `SUPERSEDED` | 已被后一版取代 |
| `SV-09` | `DECIDED_IN_FORCE` | 裁决在效 |
| `SV-10` | `FROZEN_UNCHANGED` | 冻结且字节未变 |
| `SV-11` | `STALE` | 已陈旧（字节身份已过期） |
| `SV-12` | `DIRTY_SHARED` | 共享工作树，存在他人 WIP |
| `SV-13` | `VERIFIED_PINNED` | 已由未参与者复核并钉住 |
| `SV-14` | `OPEN_HOLD` | 开放的 hold |
| `SV-15` | `NOT_REVIEWED` | 未被独立复核 |
| `SV-16` | `UNVERIFIED_NO_RECEIPT` | 被要求过，但**没有任何回执**存在 |
| `SV-17` | `HANDOFF_EQUIVALENCE_UNVERIFIED` | 交接等价性未验证 |
| `SV-18` | `STOPPED_AWAITING_FRESH_DISPOSITION` | 已停止，等待 MAIN 的新处置 |
| `SV-19` | `REVIEW_COMPLETE` | 独立复核已完成（结论另记） |
| `SV-20` | `ACCEPTED_PLAN_CANDIDATE` | 计划候选被 MAIN 接受 |
| `SV-21` | `MERGE_ACCEPTED` | 票的产出被接受 |
| `SV-22` | `FORMAL_WRITE_AUTHORIZED` | 正式写入已获授权 |
| `SV-23` | `CLOSED_BY_MAIN_DECISION` | 由 MAIN 的决定关闭 |
| `SV-24` | `IN_REPAIR` | 已进入修复/补强阶段 |
| `SV-25` | `DISPATCHED` | 已派发（尚未接受） |
| `SV-26` | `IMPLEMENTED_PENDING_VERIFICATION` | 已交付，待验证 |
| `SV-27` | `EXECUTED_PENDING_REVIEW` | 已执行，待独立复核 |

### 3.2 登记行 `SR-01 … SR-33`

**列的含义。** `主体`= 受管对象；`状态`= §3.1 的状态码；`唯一权威`= **只有它**能改变该主体的状态；
`唯一来源`= 该事实的**唯一权威来源**（规则 R2.1；`SR-28` 例外，见其备注）；`证据`= 支撑该状态的字节或产物；
`时点基线`= 该状态读到的时点；`更新身份`= 谁能更新本行。

| 登记 | 主体 | 状态 | 唯一权威 | 唯一来源 | 证据 | 时点基线 | 更新身份 |
|---|---|---|---|---|---|---|---|
| `SR-01` | T0 合同冻结守卫（当前字节） | `SV-01` | MAIN | `SRC-D-03` | 守卫文件 digest `12aa678c…`（`SRC-P-06`）；schema `2d59d814…`（`SRC-P-04`）；types `6ddb1ba2…`（`SRC-P-05`）；夹具 `28611654…`（`SRC-P-07`）；16/16 exit 0 的那次运行属 `EV-18` | MAIN 当前字节复跑时（`EV-18`） | MAIN（复验时） |
| `SR-02` | T-A1 合同面（types + schema） | `SV-02` | MAIN | `SRC-D-32` | 回执 `9460190f…`（`SRC-D-31`）；窄复核 `94657dbc…`（`SRC-D-32`）；字节见 `SR-01` 证据列的 schema/types digest | T-A1 窄复核时（`EV-17`） | MAIN |
| `SR-03` | T0 综合修复的隔离变异证据集（O1–O8 / C1–C33 / K1–K3 + 反向还原） | `SV-01` | MAIN | `SRC-D-30` | 修复回执 `9e1319a7…`（`SRC-D-41`）；复核 `1e5eb49e…`（`SRC-D-30`）；守卫测试文件 SHA 前 `09d35ae5…` 后 `84bc1964…`（`EV-19`） | T0 综合修复独审时（`EV-16`） | MAIN |
| `SR-04` | 起草前矩阵的独立复核（MAIN 要求的门） | `SV-16` | MAIN | `SRC-D-21` | **无回执**：`SRC-D-03` §96–§104 与本目录中均无该复核的回执文件（作者检索见 §13.1） | R8 写作时（`SR-27`） | MAIN |
| `SR-05` | T-A2 合同版本协商（票未派发） | `SV-03` | MAIN | `SRC-D-07` | 派工门 §4 的解除条件；当前新拼写只出现在 `SRC-P-04`/`SRC-P-05`/`SRC-P-08` 三处 | R8 写作时（`SR-27`） | MAIN |
| `SR-06` | T-A3 生成产物与钉住身份（v4） | `SV-03` | MAIN | `SRC-D-02` | 清单 `b69af193…`（`SRC-P-22`）、身份实现 `30ff8165…`（`SRC-P-23`）、version 4 / identity `aaab316f…` | R8 写作时（`SR-27`） | MAIN |
| `SR-07` | 生产票 T-B（合同面投影测试） | `SV-03` | MAIN | `SRC-D-02` | 依赖序 C-3；无产物 | R8 写作时（`SR-27`） | MAIN |
| `SR-08` | 测试侧票 T-G（夹具与 L0） | `SV-03` | MAIN | `SRC-D-07` | m2 与 M2 的解除条件；无产物 | R8 写作时（`SR-27`） | MAIN |
| `SR-09` | Host 正式写入授权 | `SV-04` | MAIN | `SRC-D-07` | M7 的解除条件；**无授权回执**；copy-equivalence 未裁定（`EV-28`） | R8 写作时（`SR-27`） | MAIN |
| `SR-10` | 正式 acceptance project 与 §6.1–§6.8 验收结果 | `SV-05` | MAIN | `SRC-D-43` | §6.1–§6.8 八项均为 `None`（`EV-28`） | R8 写作时（`SR-27`） | MAIN |
| `SR-11` | B2 / NL-013 / NL-014 / V1 验收层级 | `SV-05` | MAIN | `SRC-D-21` | 无阶段结论 | R8 写作时（`SR-27`） | MAIN |
| `SR-12` | 本计划 R8 | `SV-06` | MAIN | `SRC-D-03` | 本文件；前缀 SHA 自证见 §13.3；完整 SHA 由交还消息报告 | R8 写作时（`SR-27`） | MAIN（接受时） |
| `SR-13` | R8 的独立复核 | `SV-15` | MAIN | `SRC-D-03` | 无复核者指派记录（`OPEN-07`） | R8 写作时（`SR-27`） | MAIN |
| `SR-14` | 计划候选 R7 | `SV-08` | MAIN | `SRC-D-03` | R7 SHA-256 `6b62323ccb25666d97c40af0cd0a91aad0e796f9c796e98a081cbebd1a6603b7`；最终字节独审结论 BLOCKER 2 / MAJOR 8 / MINOR 1（`EV-23`） | R8 写作时（`SR-27`） | MAIN |
| `SR-15` | 计划候选 R6.3 | `SV-07` | MAIN | `SRC-D-21` | digest `e6d19c94…`（`SRC-D-19`）；冻结事实（`EV-13`） | R8 写作时（`SR-27`） | MAIN |
| `SR-16` | 计划候选 R6.2 | `SV-08` | MAIN | `SRC-D-14` | digest `30ebb705…`（`SRC-D-13`）；其独审文末明写不接受 R6.2（`EV-10`） | R8 写作时（`SR-27`） | MAIN |
| `SR-17` | 计划候选 R6.1 | `SV-08` | MAIN | `SRC-D-11` | digest `53df0cce…`（`SRC-D-10`）；MAIN 处置为 HOLD（`EV-09`） | R8 写作时（`SR-27`） | MAIN |
| `SR-18` | hold 集合（M1–M7、m1–m2、R6.1 五项） | `SV-14` | MAIN | `SRC-D-06` | 逐条 hold 行见 §11 | R8 写作时（`SR-27`） | MAIN |
| `SR-19` | 六章 / 43 段落 ID 的 membership 权威 | `SV-10` | MAIN | `SRC-D-01` | §20 是唯一权威；43 个 ID 只在 §6.1 出现一次 | R8 写作时（`SR-27`） | MAIN（需新裁决） |
| `SR-20` | pinned 样本产物（三件） | `SV-13` | 样本 owner | `SRC-P-01` | `ad366234…` / `d1ae1ce6…` / `cb5116f8…`，作者写作时从规范根重读一致（§13.1） | R8 写作时（`SR-27`） | 样本 owner |
| `SR-21` | 合同版本枚举裁决与路径范围裁决 | `SV-09` | MAIN | `SRC-D-02` | C-1/C-2 在效；`SRC-D-04` 的版本决策在效 | R8 写作时（`SR-27`） | MAIN |
| `SR-22` | research-v2 来源身份清单（version 4） | `SV-11` | T-A3 lane | `SRC-D-02` | 77 覆盖、3 个已变（C-3 的前提）；`SRC-P-22` | R8 写作时（`SR-27`） | T-A3 lane（重新 pin 时） |
| `SR-23` | 原生工作台校验器对 | `SV-11` | T-A3 lane | `SRC-D-07` | M6：`--check` ≠ 客户端消费；`SRC-P-20`/`SRC-P-21` 未随 schema 更新 | R8 写作时（`SR-27`） | T-A3 lane（重新生成时） |
| `SR-24` | M1 接缝交付与当前交接的等价性 | `SV-17` | MAIN | `SRC-D-06` | accepted service hash `f590b1fc…` ≠ live `becb082d…`（`SRC-P-19`）；facts hash 仍相同（`EV-27`） | R8 写作时（`SR-27`） | MAIN |
| `SR-25` | 本共享工作树 | `SV-12` | 多个 lane | `SRC-D-33` | HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`；分支 `agent-driven/main-a-integration`；porcelain 449 项（§13.1） | R8 写作时（`SR-27`） | 各 lane |
| `SR-26` | 被审计引用全集（168 条）的 R8 转录与落点指派 | `SV-13` | R8 作者（转录）；MAIN 复核 | `SRC-D-22` | §2.4 表 168 行 + §2.5 规则；作者侧自检见 §13.1 | R8 写作时（`SR-27`） | MAIN（复核时） |
| `SR-27` | R8 写作时的仓库快照（时点基线） | `SV-10` | R8 作者 | `SRC-D-33` | HEAD / 分支 / porcelain 计数 / 关键文件 digest，见 §13.1 | R8 写作时 | R8 作者（重测时） |
| `SR-28` | §2.3 字节来源登记的实测值 | `SV-13` | R8 作者 | `SRC-D-33` | 25 个 `SRC-P` digest 的逐个实测与 §2.3 表格一致（§13.1） | R8 写作时 | R8 作者（重测时） |
| `SR-29` | 生产票 T-C（L1 层） | `SV-03` | MAIN | `SRC-D-02` | 依赖序 C-3；无产物 | R8 写作时（`SR-27`） | MAIN |
| `SR-30` | 生产票 T-D（L2 层） | `SV-03` | MAIN | `SRC-D-02` | 依赖序 C-3；无产物 | R8 写作时（`SR-27`） | MAIN |
| `SR-31` | 生产票 T-E（verifier 往返） | `SV-03` | MAIN | `SRC-D-02` | 依赖序 C-3；无产物 | R8 写作时（`SR-27`） | MAIN |
| `SR-32` | 生产票 T-F（读侧 remap 与 M1 接缝交接） | `SV-03` | MAIN | `SRC-D-02` | 依赖序 C-3；无产物 | R8 写作时（`SR-27`） | MAIN |
| `SR-33` | 测试侧票 T-H（分层矩阵与集成 L6 端到端证明） | `SV-03` | MAIN | `SRC-D-07` | m2 与 M2 的解除条件；无产物 | R8 写作时（`SR-27`） | MAIN |

**每票一行（`SR-29`–`SR-33`）。** 生产票与测试票各自的状态在 §5.2 的节点表里被逐节点改写，因此**每张票必须有自己的一行**，否则「当前状态只写一次」会退化为多行并存。`SR-07`（T-B）、`SR-08`（T-G）因此只承载各自那一张票；`T-C`、`T-D`、`T-E`、`T-F`、`T-H` 各自为 `SR-29`–`SR-33`。
**每票一行的写入者。** 这五行的状态只由 MAIN 在 §5.2 的 `ACCEPT` 节点上改写（`ND-26`、`ND-30`、`ND-34`、`ND-38`、`ND-47`），票内 owner 无权改写；这与 `SR-18`（hold 集合）、`SR-19`（membership 权威）的分工一致。

`SR-28` 的唯一来源写作 `SRC-D-33`（漂移通知）是不成立的——它是**作者自测**，不是外部来源。
按规则 R2.1 的例外处理：`SR-28` 是本文件对"§2.3 的 digest 是否与磁盘一致"的**自证行**，
其证据是 §13.1 中作者执行的命令与退出码；**复核者必须独立重算**这些 digest（规则 R2.2）。
作者不把它当作外部事实引用。

### 3.3 §3 的规则

**不变量 INV-S1（唯一状态登记）。** 任何主体的当前状态谓词只出现在 §3.2 的一行里。
其它章节出现状态陈述即违反本不变量。

**不变量 INV-S2（权威与证据分离）。** §3.2 的"唯一权威"列只允许出现 MAIN、样本 owner、T-A3 lane、
多个 lane、R8 作者这五类主体之一。"证据"列只允许引用 Source ID、digest 或事件行 ID，
不得在证据列写状态词。

**不变量 INV-S3（每行恰一个权威来源）。** §3.2 每行的"唯一来源"列恰好填一个 Source ID（或 `SR-28` 的自证例外）。
任何一行的来源数 ≠ 1 即违反本不变量。

**不变量 INV-S4（闭集）。** §3.1 之外不得出现状态码；任何章节引用状态必须引用 §3.1 的码。

**不变量 INV-S5（更新身份唯一）。** 每行的"更新身份"列恰好填一个主体，且与"唯一权威"列一致
（`SR-20` 的"样本 owner"两列一致；`SR-26`/`SR-27`/`SR-28` 的更新身份是作者、复核者是 MAIN）。

**不变量 INV-S6（接受类状态的权威必须是 MAIN）。** 状态码 `SV-01`、`SV-02`、`SV-20`、`SV-21`、`SV-22`、`SV-23`
所在行的"唯一权威"列必须是 MAIN。

**不变量 INV-S7（缺回执不得写成已复核）。** 任何"被要求过但无回执"的事实，其状态只能是 `SV-16`，
且"证据"列必须写明"无回执"与检索范围。

**不变量 INV-S8（membership 只写一次）。** 43 个段落 ID 的全集只在 §6.1 出现一次；
其它任何章节引用它们时只能引用 §6.1 的所在行。

---

## 4. 历史事件账（Event Ledger）

### 4.1 事件类型闭集 `ET-xx`

`ET` 是**事件类型**（这一类事件的语义）；`EV` 是**事件行**（一次具体事件）。
两者**不得混用**：一个 `ET` 不描述任何具体发生，`EV` 不复用 `ET` 的编号。

| 事件类型 | 含义 |
|---|---|
| `ET-01` | 独立复核（REVIEW）出具结论 |
| `ET-02` | MAIN 接受（ACCEPTANCE）某窄范围 |
| `ET-03` | MAIN 处置 / 裁定 / 复盘（DISPOSITION） |
| `ET-04` | MAIN 拒绝并冻结（REJECTION + FREEZE） |
| `ET-05` | MAIN 审计（AUDIT） |
| `ET-06` | 转述的复核（RELAYED REVIEW，非一手文件） |
| `ET-07` | 裁决 / 决策（DECISION） |
| `ET-08` | 候选被后一版取代（SUPERSEDED） |
| `ET-09` | 作者回执（AUTHOR RECEIPT） |
| `ET-10` | 票据 / 派发（TICKET / DISPATCH） |
| `ET-11` | 漂移通知（DRIFT NOTICE） |
| `ET-12` | 被要求但无回执的复核（PRE-DRAFT REVIEW WITHOUT RECEIPT） |
| `ET-13` | 守卫变异实测结果（GUARD MUTATION RESULT） |

### 4.2 事件行 `EV-01 … EV-31`

**列的含义。** `事件行`= 稳定 ID；`类型`= §4.1 的事件类型；`时点基线`= 事件发生或被记录的时点；
`归属主体`= 结论的出具者；`结论`= 结论本身（**"复审结论"与"MAIN 接受"是不同的事件类型**）；
`唯一来源`= 该事实的权威来源；`佐证`= 非权威的支撑材料。

| 事件行 | 类型 | 时点基线 | 归属主体 | 结论 | 唯一来源 | 佐证 |
|---|---|---|---|---|---|---|
| `EV-01` | `ET-07` | R2 决策时 | MAIN | 样本权威决策：六章 / 43 段的 membership 唯一权威是 R2 §20 | `SRC-D-01` | `SRC-D-40`（书面固定） |
| `EV-02` | `ET-06` | MAIN §90–§95 记录时 | 原独立复核者（经 MAIN 转述） | R2 的独立复核结论 | `SRC-D-03` | 本工作树无该复核文件（`SRC-D-37` 行内自述） |
| `EV-03` | `ET-06` | MAIN 记录时 | 原独立复核者（经 MAIN 转述） | R3 的独立复核结论 | `SRC-D-03` | `SRC-D-38` |
| `EV-04` | `ET-06` | MAIN 记录时 | 原独立复核者（经 MAIN 转述） | R4 的独立复核结论 | `SRC-D-03` | `SRC-D-39` |
| `EV-05` | `ET-01` | R5 完成后 | 未参与 R5 写作的复核者 | R5 复核：**B0 / M7 / m2** | `SRC-D-06` | — |
| `EV-06` | `ET-03` | R5 复审后 | MAIN | 对 R5 发现的裁定：M1–M7 与 m1–m2 的**逐项解除条件**；§4 派工门。**本裁定本身不是对任何阶段的接受** | `SRC-D-07` | — |
| `EV-07` | `ET-01` | R6 完成后 | 未参与 R6 写作的复核者 | R6 复核：**B0 / M2 / m2** | `SRC-D-09` | — |
| `EV-08` | `ET-01` | R6.1 完成后 | 未参与 R6.1 写作的复核者 | R6.1 复核：**B0 / M2 / m3**（含五项发现：MAJOR 1/2、MINOR 1/2/3） | `SRC-D-11` | `SRC-D-12` |
| `EV-09` | `ET-03` | R6.1 复审后 | MAIN | R6.1 **HOLD**；四类根因；"实施后证据被要求作为派发前条件"的自循环模式 | `SRC-D-12` | — |
| `EV-10` | `ET-01` | R6.2 完成后 | 未参与 R6.2 写作的复核者 | R6.2 复核：**B0 / M0 / m1**；其文末明写"**本复核不接受 R6.2**" | `SRC-D-14` | — |
| `EV-11` | `ET-05` | R6.2 复审后 | MAIN | 对 R6.2 的状态与门槛反向搜索审计：**B0 / M2 / m0**。其结论指向"复核设计只查表层字段与 diff 子集"这一根因 | `SRC-D-15` | — |
| `EV-12` | `ET-01` | R6.3 完成后 | 未参与 R6.3 写作的复核者 | R6.3 复核：**BLOCKER 0 / MAJOR 3 / MINOR 2** | `SRC-D-20` | — |
| `EV-13` | `ET-04` | R6.3 复审后 | MAIN | **R6.3 不接受并冻结**；不做 R6.4；另拟结构性方案并**单独批准写作票**；**新方案起草前必须由独立审阅者先验证矩阵**；**不授权 T-A2** | `SRC-D-21` | — |
| `EV-14` | `ET-03` | 矩阵裁决时 | MAIN | T0 节点矩阵（`SRC-D-26`）→ 独立复核 **B0 / M1 / m1**（`SRC-D-27`）→ MAIN 裁决（`SRC-D-28`）：综合修复的冻结票面约束 | `SRC-D-28` | `SRC-D-26`、`SRC-D-27` |
| `EV-15` | `ET-09` | T0 综合修复时 | 实现者 | O1–O8 逐条红、C1–C33 持续红、K1/K2 绿 K3 红、恢复后 baseline 16/16、反向还原 R3 守卫 SHA | `SRC-D-41` | `SRC-D-29` |
| `EV-16` | `ET-01` | T0 综合修复后 | 未参与实现的复核者 | T0 守卫综合修复复核：**B0 / M0 / m1** | `SRC-D-30` | — |
| `EV-17` | `ET-01` | T-A1 交付后 | 未参与 T-A1 实现的复核者 | T-A1 窄合同面复核：**B0 / M0 / m1**；唯一 MINOR = AJV 探针不可重放且仓库内无正/负 validator 用例，**指派给 T-B/T-H** | `SRC-D-32` | `SRC-D-31`（交付回执）、`SRC-D-49`（票） |
| `EV-18` | `ET-02` | MAIN 当前字节复跑时 | MAIN | 守卫 16/16（exit 0），运行前后四份 digest 相同；**T0 综合守卫窄接受**（仅限当前冻结候选上的守卫 16/16；**不接受 B2、不声明阶段 PASS**） | `SRC-D-03` | — |
| `EV-19` | `ET-13` | R3 补强收据时 | 实现者 | **修复前**：baseline 16/16 exit 0，且两处变异（`chapters.maxItems`、`paragraph_ids.maxItems`）**各 16/16 exit 0**（缺口复现，未被拒）；**修复后**：baseline 16/16 exit 0，两处变异**各 1 failed / 15 passed（16）exit 1**，分别命中 `contract-freeze.test.ts:559` 与 `:576` 的不同断言；测试文件 SHA 前 `09d35ae5…` 后 `84bc1964…` | `SRC-D-42` | `SRC-D-46`、`SRC-D-47`、`SRC-D-48`（票） |
| `EV-20` | `ET-09` | R6.2 完成时 | R6.2 作者 | R6.2 只改文档与新回执；occurrence 处置、改写前清单、MAIN 的修复票与清单票 | `SRC-D-16` | `SRC-D-17`、`SRC-D-18`、`SRC-D-44`、`SRC-D-45`、`SRC-D-35` |
| `EV-21` | `ET-09` | R6.3 完成时 | R6.3 作者 | R6.3 作者回执 | `SRC-D-25` | `SRC-D-36` |
| `EV-22` | `ET-10` | R7 派发时 | MAIN | R7 写作票与派发 | `SRC-D-34` | `SRC-D-03`（§102） |
| `EV-23` | `ET-01` | R7 最终字节复核时 | 未参与 R7 写作的复核者 | 开/闭 SHA 一致（`6b62323c…`）；结论 **BLOCKER 2 / MAJOR 8 / MINOR 1**。**本结论是复核结论，不是 MAIN 接受** | `SRC-D-03`（§104 记录结论与终末 SHA） | 复核终端 `term_4d1133b4-39e0-441f-8ec3-d21abd15dafe` 的最终输出（**非文件**，作者只读取得） |
| `EV-24` | `ET-03` | R7 复核后 | MAIN | 不接受 R7；要求新建 R8 全量结构修订候选（§104）；**T-A2 仍未授权**；79 秒交付与既有证据不变 | `SRC-D-03` | — |
| `EV-25` | `ET-12` | R8 写作时 | MAIN（要求的发出者） | **起草前矩阵独立复核：要求见 `EV-13`，但没有任何回执存在**（检索范围见 §13.1） | `SRC-D-21` | `EV-13`（要求的出处）；作者检索结果 |
| `EV-26` | `ET-11` | T-A1 期间 | MAIN | 共享树漂移通知：记录当时 schema/types 摘要变化，要求收口前按票面核实 | `SRC-D-33` | — |
| `EV-27` | `ET-05` | R5 复核后 | MAIN | M1 接缝交付与当前交接**不等价**：accepted service hash `f590b1fc…` ≠ live `becb082d…`；facts hash 仍相同；交付等价与当前交接等价是两件事 | `SRC-D-06` | `SRC-D-03`（§86） |
| `EV-28` | `ET-01` | Host 就绪复核时 | 未参与该复核之外的实现方 | **MAJOR 8 blocked**；§6.1–§6.8 全部缺合格证据；MAIN 必须在"受保护副本等价"与"明确放行的同库运行"之间裁定；**没有完全只读的运行能满足 §6** | `SRC-D-43` | — |
| `EV-29` | `ET-09` | R6.3 完成时 | R6.3 作者 | 168 条引用的全量处置表、状态门序处置表、改写前 detector/门号清单（冻结事实记录） | `SRC-D-22` | `SRC-D-23`、`SRC-D-24` |
| `EV-30` | `ET-07` | R2 计划后 | MAIN | R2 计划的冲突裁决 C-1 / C-2 / C-3；C-3 含 version 4→5、保留版本 4 原始字节、记录四个受审变更文件及其理由、由未参与实现者复核覆盖集与摘要、**"生成摘要本身不等于独立审查通过"** | `SRC-D-02` | — |
| `EV-31` | `ET-07` | 合同版本决策时 | MAIN | 合同版本枚举决策：新拼写是加法式扩展；带分区生产者须在**发送 RunPrepare 前**以 capability-unavailable 拒绝；门面 allowlist 须更新；**不得替换 `research-v1` 的 prepare gate** | `SRC-D-04` | — |

### 4.3 §4 的规则

**不变量 INV-H1（事件类型与事件行分离）。** `ET-xx` 只出现在 §4.1 与 §4.2 的"类型"列；
`EV-xx` 只出现在 §4.2 的"事件行"列与别处的引用中。两者不得互用编号。

**不变量 INV-H2（历史行不可变）。** §4.2 的行一旦写入即为冻结事实。修正只能追加新行并指向被修正的行，
不得就地改写。

**不变量 INV-H3（复核 ≠ 接受）。** 类型为 `ET-01` / `ET-06` 的行**不得**包含"接受""放行""批准"作为其结论；
类型为 `ET-02` 的行**不得**出现（`ET-02` 只表示 MAIN 的窄接受，且其结论必须写明窄范围）。
全文任何"接受了某物"的句子必须落在 `ET-02` 行内。

**不变量 INV-H4（每行一个权威来源）。** §4.2 每行的"唯一来源"列恰好一个 Source ID；"佐证"列的条目
**不得**被别处引用为该事件的权威。

**不变量 INV-H5（缺回执写成事件，不写成空行）。** "被要求但无回执"必须有一条 `ET-12` 行（`EV-25`），
不得靠留白表达。

**不变量 INV-H6（实测结果必须带前后基线）。** `ET-13` 行必须同时记录**修复前**与**修复后**的实测结果
（含退出码与命中位置），不得只记其一（`EV-19` 即依此写成）。

**指向说明。** `INV-H1` 与 `INV-H4` 指向**本节（§4.3）的规则表**，不指向任何其它小节；
本节也不引用 §9 的任何小节。

---

## 5. 规范动作 DAG（唯一一处顺序表述）

### 5.1 记号、三类依赖与外部输入

- **节点** `ND-xx`= 一个动作或门；**终点** `NT-END`= 成功终态。
- **成功边** `ED-xx`= 从节点到它的**唯一后继**；**失败边** `EF-x`= 从节点到某个失败类节点；
  **停止边** `NF-x → NF-STOP`= 失败类节点的终止边。
- **产物** `AR-xx`= 节点产出的证据或回执。`AR-xx` 是 §5.1.1 的依赖单位。
- **外部必需输入** `EXT-xx`= 尚未产生的、由本计划之外的行动方出具的书面件（目前只有 `EXT-HW-1 … EXT-HW-4`）。

**三类依赖类（这是消除票序循环的结构基础，见 `INV-D10`、`INV-D11`）。**

| 依赖类 | 含义 | 允许的证据来源 | 禁止 |
|---|---|---|---|
| **交付（DELIVER）** | 某票把自己的字节写到票面写集里 | 该票自身的产出 | 不得引用**别的**票的"后续产出"作为自己的前置 |
| **票内验证（VERIFY）** | 某票自己的聚焦测试跑通 | 该票自己的字节 + 该票自己的测试 | 不得依赖尚未存在的集成环境 |
| **合并接受（ACCEPT）** | MAIN 接受某票的产出 | **仅**该票自己的交付、验证、复核三类产物 | **不得**要求任何"尚未产生的下游票"作为前置 |

**规则 D1.1（票内自足）。** 一张票的 ACCEPT 节点的前置里，出现其它票的 ACCEPT 产物是允许的
（那是**依赖序**，不是**票内证据**）；但 ACCEPT 节点的**票内证据**部分（该票自己的交付/验证/复核产物）
必须自足，且不得包含任何"由本票产出、但要求下游票先完成"的证据。
这正是 R7 的 BLOCKER-1 所缺的区分：T-C 的产出**不是** T-B 接受的前置，T-B 接受也**不是** T-C 产出的前置。

**规则 D1.2（pre-T-B 的 L6 证明有 owner）。** 合同版本协商的 **pre-T-B L6 拒绝证明**由 `T-A2` 拥有
（节点 `ND-16`，产出 `AR-16`），其 scope 明确限定为三个证明点：生产者 preflight、门面 pre-dispatch、
直接 Host backstop。**集成 L6 端到端证明**由 `T-H` 拥有（节点 `ND-45`，产出 `AR-45`），
其前置是全部票的接受产物。两份证明**不是**同一件事，不得互相顶替。

**规则 D1.3（依赖序不得倒灌成票内前置）。** 若某票的前序票尚未被接受，该票不得开工；
这一约束表达为 §7.2 票矩阵的"前序收口"列与 §5 的 `ED` 边，**不**表达为"本票的验收需要前序票之后的集成证据"。

**外部必需输入清单。**

| ID | 内容 | 由谁出具 | 关联 |
|---|---|---|---|
| `EXT-HW-1` | MAIN 的**正式 Host 写授权**书面件 | MAIN | `ND-49` |
| `EXT-HW-2` | **受保护副本等价**的裁定（受保护副本等价 vs 明确放行的同库运行） | MAIN | `ND-49`、`EV-28` |
| `EXT-HW-3` | **五项写前检查**的回执（§7.8） | 写前检查的执行方 | `ND-49` |
| `EXT-HW-4` | 正式 acceptance project 的 owner commit + re-adoption + §6.1–§6.8 的真实结果回执 | 正式 acceptance project 的 owner | `ND-50` |

### 5.2 节点表

| 节点 | 类 | 前置（产物 / 外部输入） | 触发 | 输出 | 结果状态（`SR` 行：前态 → 后态） | 失败边 | 唯一后继 | λ |
|---|---|---|---|---|---|---|---|---|
| `ND-01` | HIST | — | MAIN 的 T0 守卫票 | AR-01 | 无（`EV-19`） | EF-A | `ND-02` | 1 |
| `ND-02` | DELIVER | `AR-01` | T-A1 票 | AR-02 | 无（`EV-17`） | EF-A | `ND-03` | 2 |
| `ND-03` | REVIEW | `AR-02` | 窄复核票 | AR-03 | `SR-02`：`SV-26` → `SV-02` | EF-A | `ND-04` | 3 |
| `ND-04` | DELIVER | `AR-01` | MAIN 的节点矩阵票（只读文档） | AR-04 | 无（`EV-14`） | EF-A | `ND-05` | 4 |
| `ND-05` | REVIEW | `AR-04` | 矩阵复核票 | AR-05 | 无（`EV-14`） | EF-A | `ND-06` | 5 |
| `ND-06` | GATE | `AR-05` | MAIN 裁决 | AR-06 | 无（`EV-14`） | EF-A | `ND-07` | 6 |
| `ND-07` | DELIVER | `AR-06` | 综合修复的冻结票面 D-a…D-g | AR-07 | 无（`EV-15`） | EF-A | `ND-08` | 7 |
| `ND-08` | REVIEW | `AR-07` | 复核票 | AR-08 | 无（`EV-16`） | EF-A | `ND-09` | 8 |
| `ND-09` | GATE | `AR-07`, `AR-08` | MAIN 在当前字节上复跑守卫 | AR-09 | `SR-01`：`SV-24` → `SV-01`；`SR-03`：`SV-26` → `SV-01` | EF-A | `ND-10` | 9 |
| `ND-10` | REVIEW | `AR-06` | MAIN 指派起草前矩阵独立复核 | AR-10（**当前不存在**） | `SR-04`：`SV-15` → `SV-16` | EF-B | `ND-11` | 10 |
| `ND-11` | DELIVER | `AR-07`, `AR-09` | MAIN §104 派发 R8 写作票 | AR-11 | `SR-12`：`SV-03` → `SV-06` | EF-B | `ND-12` | 11 |
| `ND-12` | REVIEW | `AR-11` | 复核票（复核者未指派，见 `OPEN-07`） | AR-12 | `SR-13`：`SV-15` → `SV-19` | EF-B | `ND-13` | 12 |
| `ND-13` | GATE | `AR-12`, **`AR-10`** | MAIN 裁定 | AR-13 | `SR-12`：`SV-06` → `SV-20`；`SR-04`：`SV-16` → `SV-09`（当 MAIN 就该门另有书面处置时） | EF-B | `ND-14` | 13 |
| `ND-14` | GATE | `AR-13` | MAIN 派发 T-A2 | AR-14 | `SR-05`：`SV-03` → `SV-25` | EF-B | `ND-15` | 14 |
| `ND-15` | DELIVER | `AR-14` | T-A2 票面 | AR-15 | `SR-05`：`SV-25` → `SV-26` | EF-C | `ND-16` | 15 |
| `ND-16` | VERIFY | `AR-15` | T-A2 票内测试（pre-T-B 的 L6 拒绝证明） | AR-16 | 无（证据并入 `AR-15` 的随附记录） | EF-C | `ND-17` | 16 |
| `ND-17` | REVIEW | `AR-16` | T-A2 票内复核票 | AR-17 | 无 | EF-C | `ND-18` | 17 |
| `ND-18` | ACCEPT | `AR-15`, `AR-16`, `AR-17` | MAIN 接受 T-A2 | AR-18 | `SR-05`：`SV-26` → `SV-21` | EF-C | `ND-19` | 18 |
| `ND-19` | DELIVER | `AR-18` | T-B 票面 | AR-19 | `SR-07`：`SV-03` → `SV-25` | EF-C | `ND-20` | 19 |
| `ND-20` | VERIFY | `AR-19` | T-B 票内测试（新增生产者投影测试） | AR-20 | `SR-07`：`SV-25` → `SV-26` | EF-C | `ND-21` | 20 |
| `ND-21` | REVIEW | `AR-20` | T-B 票内复核票 | AR-21 | 无 | EF-C | `ND-22` | 21 |
| `ND-22` | ACCEPT | `AR-19`, `AR-20`, `AR-21` | MAIN 接受 T-B | AR-22 | `SR-07`：`SV-26` → `SV-21` | EF-C | `ND-23` | 22 |
| `ND-23` | DELIVER | `AR-22` | T-C 票面 | AR-23 | `SR-29`：`SV-03` → `SV-25` | EF-C | `ND-24` | 23 |
| `ND-24` | VERIFY | `AR-23` | T-C 票内测试（L1） | AR-24 | `SR-29`：`SV-25` → `SV-26` | EF-C | `ND-25` | 24 |
| `ND-25` | REVIEW | `AR-24` | T-C 票内复核票 | AR-25 | 无 | EF-C | `ND-26` | 25 |
| `ND-26` | ACCEPT | `AR-23`, `AR-24`, `AR-25` | MAIN 接受 T-C | AR-26 | `SR-29`：`SV-26` → `SV-21` | EF-C | `ND-27` | 26 |
| `ND-27` | DELIVER | `AR-26` | T-D 票面 | AR-27 | `SR-30`：`SV-03` → `SV-25` | EF-C | `ND-28` | 27 |
| `ND-28` | VERIFY | `AR-27` | T-D 票内测试（L2） | AR-28 | `SR-30`：`SV-25` → `SV-26` | EF-C | `ND-29` | 28 |
| `ND-29` | REVIEW | `AR-28` | T-D 票内复核票 | AR-29 | 无 | EF-C | `ND-30` | 29 |
| `ND-30` | ACCEPT | `AR-27`, `AR-28`, `AR-29` | MAIN 接受 T-D | AR-30 | `SR-30`：`SV-26` → `SV-21` | EF-C | `ND-31` | 30 |
| `ND-31` | DELIVER | `AR-30` | T-E 票面 | AR-31 | `SR-31`：`SV-03` → `SV-25` | EF-C | `ND-32` | 31 |
| `ND-32` | VERIFY | `AR-31` | T-E 票内测试（新增 verifier 往返测试） | AR-32 | `SR-31`：`SV-25` → `SV-26` | EF-C | `ND-33` | 32 |
| `ND-33` | REVIEW | `AR-32` | T-E 票内复核票 | AR-33 | 无 | EF-C | `ND-34` | 33 |
| `ND-34` | ACCEPT | `AR-31`, `AR-32`, `AR-33` | MAIN 接受 T-E | AR-34 | `SR-31`：`SV-26` → `SV-21` | EF-C | `ND-35` | 34 |
| `ND-35` | DELIVER | `AR-34` | T-F 票面（含 M1 接缝交付） | AR-35 | `SR-32`：`SV-03` → `SV-26` | EF-C | `ND-36` | 35 |
| `ND-36` | VERIFY | `AR-35` | T-F 票内测试（读侧 remap + 交接等价） | AR-36 | `SR-24`：`SV-17` → `SV-13`（当且仅当本节点给出交接等价证据；否则保持 `SV-17`） | EF-C | `ND-37` | 36 |
| `ND-37` | REVIEW | `AR-36` | T-F 票内复核票 | AR-37 | 无 | EF-C | `ND-38` | 37 |
| `ND-38` | ACCEPT | `AR-35`, `AR-36`, `AR-37` | MAIN 接受 T-F | AR-38 | `SR-32`：`SV-26` → `SV-21` | EF-C | `ND-39` | 38 |
| `ND-39` | DELIVER | `AR-38`, `AR-15`, `AR-19` | MAIN 批准的位置：T-F 接受之后执行 T-A3 的重新生成与 v4→v5 重新 pin | AR-39 | `SR-06`：`SV-03` → `SV-26`；`SR-22`：`SV-11` → `SV-26`；`SR-23`：`SV-11` → `SV-26` | EF-C | `ND-40` | 39 |
| `ND-40` | REVIEW | `AR-39` | 重新 pin 的独立复核票 | AR-40 | 无 | EF-C | `ND-41` | 40 |
| `ND-41` | ACCEPT | `AR-39`, `AR-40` | MAIN 接受 T-A3 | AR-41 | `SR-06`：`SV-26` → `SV-21`；`SR-22`：`SV-26` → `SV-13`；`SR-23`：`SV-26` → `SV-13` | EF-C | `ND-42` | 41 |
| `ND-42` | DELIVER | `AR-41`, `AR-15` | T-G 票面（夹具 + L0） | AR-42 | `SR-08`：`SV-03` → `SV-26` | EF-C | `ND-43` | 42 |
| `ND-43` | VERIFY | `AR-42` | T-G 票内测试（L0） | AR-43 | 无 | EF-C | `ND-44` | 43 |
| `ND-44` | ACCEPT | `AR-42`, `AR-43` | MAIN 接受 T-G | AR-44 | `SR-08`：`SV-26` → `SV-21` | EF-C | `ND-45` | 44 |
| `ND-45` | DELIVER | `AR-18`, `AR-22`, `AR-26`, `AR-30`, `AR-34`, `AR-38`, `AR-41`, `AR-44` | T-H 票面（分层矩阵 + **集成 L6** 端到端证明） | AR-45 | `SR-33`：`SV-03` → `SV-26` | EF-C | `ND-46` | 45 |
| `ND-46` | REVIEW | `AR-45` | T-H 票内复核票 | AR-46 | 无 | EF-C | `ND-47` | 46 |
| `ND-47` | ACCEPT | `AR-45`, `AR-46` | MAIN 接受 T-H | AR-47 | `SR-33`：`SV-26` → `SV-21` | EF-C | `ND-48` | 47 |
| `ND-48` | REVIEW | `AR-47` | B2 广域合并的独立复核票 | AR-48 | 无 | EF-D | `ND-49` | 48 |
| `ND-49` | AUTH | `AR-48`, `EXT-HW-1`, `EXT-HW-2`, `EXT-HW-3` | MAIN 的**正式 Host 写授权门** | AR-49 | `SR-09`：`SV-04` → `SV-22` | EF-E | `ND-50` | 49 |
| `ND-50` | EXECUTE | `AR-49` | 正式 acceptance project：owner commit + re-adoption + §6.1–§6.8 真实结果 | AR-50 | `SR-10`：`SV-05` → `SV-27` | EF-E | `ND-51` | 50 |
| `ND-51` | REVIEW | `AR-50` | 正式验收结果的独立复核票 | AR-51 | `SR-10`：`SV-27` → `SV-19` | EF-E | `ND-52` | 51 |
| `ND-52` | CLOSE | `AR-48`, `AR-49`, `AR-50`, `AR-51` | MAIN 的 **B2 关闭决定** | AR-52 | `SR-10`：`SV-19` → `SV-23`；`SR-11` 保持 `SV-05`（B2 关闭不等于 NL-013 / NL-014 / V1 通过） | EF-F | `NT-END` | 52 |
| `NT-END` | END | `AR-52` | B2 关闭决定已作出 | — | — | — | — | 60 |

**节点表的读法。** "前置"列只允许出现**已存在或将被本 DAG 更早节点产出**的 `AR-xx`，
以及 `EXT-xx`（外部书面件）。"结果状态"列给出该节点执行后**每一个被它改动的登记行**的前态与后态
（未列出的登记行在该节点上不变）。"唯一后继"列是该节点**唯一**的出边目标（`ED` 边）。

**关于 `ND-10` 的诚实标注。** `ND-10`（起草前矩阵独立复核）是 MAIN 在 `EV-13` 中要求的门，
作者检索后**确认没有任何回执存在**（`EV-25`、`SR-04` 的 `SV-16`）。因此 `AR-10` **当前不存在**，
而 `ND-13`（MAIN 对 R8 的裁定）把 `AR-10` 列为**前置**——这意味着 **`ND-13` 当前不可满足**。
R8 按 MAIN §104 的明确派发起草（`ND-11` 已执行），但 R8 被接受的前提之一是
MAIN 补齐该复核或就该门作出书面处置（`OPEN-15`）。本文件不替 MAIN 补齐它，也不声称它已完成。

### 5.3 边表

**成功边（`ED-01 … ED-52`）。**

| 边 | 源 → 目标 | λ 差 | 边 | 源 → 目标 | λ 差 | 边 | 源 → 目标 | λ 差 |
|---|---|---|---|---|---|---|---|---|
| `ED-01` | `ND-01` → `ND-02` | 2 | `ED-02` | `ND-02` → `ND-03` | 3 | `ED-03` | `ND-03` → `ND-04` | 4 | `ED-04` | `ND-04` → `ND-05` | 5 |
| `ED-05` | `ND-05` → `ND-06` | 6 | `ED-06` | `ND-06` → `ND-07` | 7 | `ED-07` | `ND-07` → `ND-08` | 8 | `ED-08` | `ND-08` → `ND-09` | 9 |
| `ED-09` | `ND-09` → `ND-10` | 10 | `ED-10` | `ND-10` → `ND-11` | 11 | `ED-11` | `ND-11` → `ND-12` | 12 | `ED-12` | `ND-12` → `ND-13` | 13 |
| `ED-13` | `ND-13` → `ND-14` | 14 | `ED-14` | `ND-14` → `ND-15` | 15 | `ED-15` | `ND-15` → `ND-16` | 16 | `ED-16` | `ND-16` → `ND-17` | 17 |
| `ED-17` | `ND-17` → `ND-18` | 18 | `ED-18` | `ND-18` → `ND-19` | 19 | `ED-19` | `ND-19` → `ND-20` | 20 | `ED-20` | `ND-20` → `ND-21` | 21 |
| `ED-21` | `ND-21` → `ND-22` | 22 | `ED-22` | `ND-22` → `ND-23` | 23 | `ED-23` | `ND-23` → `ND-24` | 24 | `ED-24` | `ND-24` → `ND-25` | 25 |
| `ED-25` | `ND-25` → `ND-26` | 26 | `ED-26` | `ND-26` → `ND-27` | 27 | `ED-27` | `ND-27` → `ND-28` | 28 | `ED-28` | `ND-28` → `ND-29` | 29 |
| `ED-29` | `ND-29` → `ND-30` | 30 | `ED-30` | `ND-30` → `ND-31` | 31 | `ED-31` | `ND-31` → `ND-32` | 32 | `ED-32` | `ND-32` → `ND-33` | 33 |
| `ED-33` | `ND-33` → `ND-34` | 34 | `ED-34` | `ND-34` → `ND-35` | 35 | `ED-35` | `ND-35` → `ND-36` | 36 | `ED-36` | `ND-36` → `ND-37` | 37 |
| `ED-37` | `ND-37` → `ND-38` | 38 | `ED-38` | `ND-38` → `ND-39` | 39 | `ED-39` | `ND-39` → `ND-40` | 40 | `ED-40` | `ND-40` → `ND-41` | 41 |
| `ED-41` | `ND-41` → `ND-42` | 42 | `ED-42` | `ND-42` → `ND-43` | 43 | `ED-43` | `ND-43` → `ND-44` | 44 | `ED-44` | `ND-44` → `ND-45` | 45 |
| `ED-45` | `ND-45` → `ND-46` | 46 | `ED-46` | `ND-46` → `ND-47` | 47 | `ED-47` | `ND-47` → `ND-48` | 48 | `ED-48` | `ND-48` → `ND-49` | 49 |
| `ED-49` | `ND-49` → `ND-50` | 50 | `ED-50` | `ND-50` → `ND-51` | 51 | `ED-51` | `ND-51` → `ND-52` | 52 | `ED-52` | `ND-52` → `NT-END` | 8 |

**失败边（`EF-A … EF-F`）。** 每个 `ND` 节点**恰好**一条失败边；失败边按节点的 λ 区间归入失败类，互斥且穷尽。

| 失败类 | 覆盖节点 | 失败边数 | 目标 | 语义 |
|---|---|---|---|---|
| `EF-A` | `ND-01` … `ND-09` | 9 | `NF-A` | 守卫与合同面阶段失败 |
| `EF-B` | `ND-10` … `ND-14` | 5 | `NF-B` | 计划复核、派发阶段失败 |
| `EF-C` | `ND-15` … `ND-47` | 33 | `NF-C` | 实施阶段失败 |
| `EF-D` | `ND-48` | 1 | `NF-D` | 广域合并复核失败 |
| `EF-E` | `ND-49` … `ND-51` | 3 | `NF-E` | Host 授权与正式验收阶段失败 |
| `EF-F` | `ND-52` | 1 | `NF-F` | 关闭决定未作出 |
| **合计** | `ND-01` … `ND-52` | **52** | — | 每个节点恰好一条 |

**停止链（失败终止）。**

| 节点 | λ | 出边 | 说明 |
|---|---|---|---|
| `NF-A` | 61 | `NF-A` → `NF-STOP` | 守卫/合同面阶段停止 |
| `NF-B` | 62 | `NF-B` → `NF-STOP` | 计划/派发阶段停止 |
| `NF-C` | 63 | `NF-C` → `NF-STOP` | 实施阶段停止 |
| `NF-D` | 64 | `NF-D` → `NF-STOP` | 广域复核停止 |
| `NF-E` | 65 | `NF-E` → `NF-STOP` | Host 授权与正式验收停止 |
| `NF-F` | 66 | `NF-F` → `NF-STOP` | 关闭决定停止 |
| `NF-STOP` | 67 | 无 | **唯一终止失败态**：等待 MAIN 的新处置（状态 `SV-18`） |

### 5.4 结构性证明

**证明 T1（节点级无环）。** 定义层级函数 λ：`ND-xx` 的 λ = xx（1…52），`NT-END` 的 λ = 60，
`NF-A…NF-F` 的 λ = 61…66，`NF-STOP` 的 λ = 67。对**每一条**边 e=(u,v)，有 λ(v) − λ(u) ≥ 1：

- `ED-i`（i = 1…51）：λ(v) − λ(u) = 1；
- `ED-52`：60 − 52 = 8；
- `EF-A`：61 − λ(u) ≥ 61 − 9 = 52；`EF-B`：62 − λ(u) ≥ 48；`EF-C`：63 − λ(u) ≥ 16；
  `EF-D`：64 − 48 = 16；`EF-E`：65 − λ(u) ≥ 14；`EF-F`：66 − 52 = 14；
- 停止边：67 − λ(u) ≥ 67 − 66 = 1。

λ 在每条边上**严格**增大（严格不等式，不是"非减"），因此不存在任何有向环。
**证毕。**

**证明 T2（实际可达）。** 从 `ND-01` 出发：
沿 `ED-01 … ED-52` 可达全部 52 个 `ND` 节点与 `NT-END`；
沿 `EF-*` 可达 `NF-A … NF-F`；
由每个 `NF-x` 沿其停止边可达 `NF-STOP`。
故全边集上的可达节点集合 = {`ND-01`…`ND-52`, `NT-END`, `NF-A`…`NF-F`, `NF-STOP`}= **60 个节点，全部可达**。
**证毕。**

**证明 T3（每条路径终止）。** 任一节点沿 `ED` 前进，λ 严格增大且上界 67，有限步内必达 `NT-END`；
任一节点沿 `EF` 前进，两步内必达 `NF-STOP`。故不存在无穷路径。
**证毕。**

**证明 T4（唯一成功后继）。** 每个 `ND` 节点在 `ED` 中**恰好**出现一次作为源，即出度恰为 1；
`NT-END` 与 `NF-STOP` 出度为 0。故每个节点的成功后继唯一。
**证毕。**

**证明 T5（唯一成功路径）。** 只沿成功边（`ED`）从 `ND-01` 出发的极大路径只有一条：
`ND-01 → ND-02 → … → ND-52 → NT-END`（52 条边）。
**证毕。**

**证明 T6（失败终止与失败归因）。** 每个 `ND` 节点**恰好**一条失败边；该边按节点的 λ 区间
唯一确定其失败类（`EF-A`…`EF-F`），因此"失败发生在哪个节点"与"属于哪个失败类"**共同唯一确定**失败原因。
从根出发的失败路径共 **52** 条，每条形如 `ND-01 → … → ND-xx → NF-y → NF-STOP`（长度 = xx + 1）。
**证毕。**

> **对 R7 的显式更正。** R7 曾声称"从根到 `NF-STOP` 的路径唯一"。**该命题为假**：
> `EF-A` 有 9 个源节点、`EF-C` 有 33 个源节点，失败路径必然不唯一。
> 唯一性只属于**成功路径**（证明 T5）。本文件不再作"失败路径唯一"这类断言。

**证明 T7（与 §7.2 票矩阵一致）。** §7.2 的每一行的"三门节点"列，取值只能是本节点表中该票的
DELIVER / VERIFY / ACCEPT 三个节点；§7.2 的"前序收口"列取值必须是本节点表中该票的 ACCEPT 节点的
`ED` 前驱。两处必须逐票相等（`INV-D8`）。
**证毕（由构造；核对方式见 §9 的 `V-B`）。**

### 5.5 票序与 MAIN 记录的时序一致

R7 的门序把"初始守卫候选"与"综合 T0 修复"混为一谈，并把复核与裁决的先后倒置。
本文件的节点顺序**按 MAIN 记录的时序**重建（`EV-14` … `EV-19`）：

| 实际发生（MAIN 记录） | 节点 | 事件行 |
|---|---|---|
| T0 守卫候选（R1/R2/R3 三份收据） | `ND-01` | `EV-19` |
| T-A1 合同面实现 | `ND-02` | `EV-17` |
| T-A1 未参与者窄复核 | `ND-03` | `EV-17` |
| 节点矩阵（只读文档） | `ND-04` | `EV-14` |
| 节点矩阵独立复核 | `ND-05` | `EV-14` |
| MAIN 对矩阵的裁决 | `ND-06` | `EV-14` |
| T0 综合修复实现 | `ND-07` | `EV-15` |
| T0 综合修复独立复核 | `ND-08` | `EV-16` |
| MAIN 当前字节复跑 + T0 窄接受 | `ND-09` | `EV-18` |

**漂移处理规则 D5.1（只停等，不自动重钉）。** 若在实现期发现相关钉住字节漂移
（`SRC-P-04`、`SRC-P-05`、`SRC-P-22` 等），受影响的票**立即停止并等待 MAIN 的新处置**；
**不得**自行重新钉住、不得静默采用新值、不得把漂移写成"已重钉"。
唯一允许的处置是：记录漂移事实（`ET-11` 事件行）、停止推进、请求 MAIN 处置（`SV-18`）。

**复核先于裁决规则 D5.2.** 任何 MAIN 的裁决节点，其前置**必须**包含该被裁决对象的独立复核产物。
`ND-06`（前置 `AR-05` = 矩阵复核）与 `ND-13`（前置 `AR-12` = R8 独审）都满足这一条；
`ND-09` 的前置是实现与复核，不含裁决。

### 5.6 §5 的不变量

**不变量 INV-D1（单一 DAG）。** 本文件只有 §5 这一处顺序表述；其它章节的顺序句必须点名 `ND`/`ED`。

**不变量 INV-D2（唯一后继）。** 每个 `ND` 节点在 `ED` 中恰有一条出边。

**不变量 INV-D3（严格层级增）。** 每条边的 λ 差 ≥ 1（严格不等式）。

**不变量 INV-D4（可达）。** 全边集上从 `ND-01` 可达全部 60 个节点。

**不变量 INV-D5（终止）。** 每个节点到某个终止态的路径有限。

**不变量 INV-D6（唯一成功路径）。** 只走成功边的极大路径恰有一条。

**不变量 INV-D7（失败归因唯一）。** 每个 `ND` 恰有一条失败边，且失败类互斥穷尽。

**不变量 INV-D8（依赖只写一次）。** §5.2 与 §7.2 互为镜像；同一依赖不得在两处各写一套不同版本。

**不变量 INV-D9（前置合法）。** 任一节点的前置项，要么是 λ 更小的节点产出的 `AR-xx`，
要么是显式登记的 `EXT-xx`；不得引用 λ 更大节点的产物。

**不变量 INV-D10（三类依赖分离）。** 交付 / 票内验证 / 合并接受三类必须可分辨；
派发后的证据不得成为派发前的前置（这是 R7 BLOCKER-1 与 MAIN 复盘中"自指派发门"根因的消除构造）。

**不变量 INV-D11（票内自足，无票序循环）。** 任一票的 ACCEPT 节点不得要求**尚未产生**的票的产出；
任一票的 DELIVER/VERIFY 节点不得要求其**下游**票的产出。

**不变量 INV-D12（门必须写出结果状态）。** §5.2 的"结果状态"列非空：要么写"无（事件行）"，
要么写出被改动的 `SR` 行与前态、后态。

**不变量 INV-D13（关闭输入完备）。** `ND-52`（B2 关闭决定）的前置必须包含
`AR-48`（广域复核）、`AR-49`（Host 写授权）、`AR-50`（正式验收回执）、`AR-51`（正式验收结果复核）四项。
**不得**只凭 `AR-23`（或任何单一份证据）关闭 B2。

**不变量 INV-D14（失败类穷尽互斥）。** 52 个 `ND` 节点被 `EF-A … EF-F` 划分为 6 个不相交的区间。

**不变量 INV-D15（外部输入显式化）。** 任何本 DAG 之外出具的书面件，必须先登记为 `EXT-xx` 并进入某个节点的前置，
不得在正文里以散文形式出现（"待 MAIN 授权即可"这类写法禁止）。

---

## 6. 合同事实与其唯一权威

### 6.1 `CF-01` membership 的唯一权威与全集

**唯一权威：`SRC-D-01`（样本权威决策 R2）的 §20。** 由 `SRC-D-40` 书面固定，由 `EV-01` 记录。
本计划中**不重新推导、不重新切分、不按比例推算**任何成员关系。

**六章规模**：`7 / 7 / 8 / 6 / 7 / 8`，合计 **43** 个段落 ID。

**43 个 ID 的全集（这是本文件中它们唯一一次出现的地方；`INV-S8`）**：

| 章 | 段落 ID | 数量 |
|---|---|---|
| 第 1 章 | `c01-p01`、`c01-p02`、`c01-p03`、`c01-p04`、`c01-p05`、`c01-p06`、`c01-p07` | 7 |
| 第 2 章 | `c02-p01`、`c02-p02`、`c02-p03`、`c02-p04`、`c02-p05`、`c02-p06`、`c02-p07` | 7 |
| 第 3 章 | `c03-p01`、`c03-p02`、`c03-p03`、`c03-p04`、`c03-p05`、`c03-p06`、`c03-p07`、`c03-p08` | 8 |
| 第 4 章 | `c04-p01`、`c04-p02`、`c04-p03`、`c04-p04`、`c04-p05`、`c04-p06` | 6 |
| 第 5 章 | `c05-p01`、`c05-p02`、`c05-p03`、`c05-p04`、`c05-p05`、`c05-p06`、`c05-p07` | 7 |
| 第 6 章 | `c06-p01`、`c06-p02`、`c06-p03`、`c06-p04`、`c06-p05`、`c06-p06`、`c06-p07`、`c06-p08` | 8 |

**其它章节如何引用它们**：只能引用 `CF-01` 这一行（即上表），不得再列一次，不得逐章复述成员，
也不得在测试期望里另写一份清单——测试期望必须从 `CF-01` 派生（见 §8.2）。

### 6.2 合同事实行 `CF-01 … CF-17`

| 事实 | 断言 | 唯一权威 | 佐证 |
|---|---|---|---|
| `CF-01` | membership 的唯一权威是 R2 §20；全集见 §6.1 的表 | `SRC-D-01` | `SRC-D-40` |
| `CF-02` | 六章规模为 7/7/8/6/7/8，合计 43 | `SRC-D-01` | `SRC-P-01` |
| `CF-03` | pinned 样本三件产物的 digest 见 `SR-20` 证据列 | `SRC-P-01` | `SRC-P-02`、`SRC-P-03` |
| `CF-04` | 样本规模：39,095 帧 @30fps；32 个 explainer 场景；448 条字幕 cue | `SRC-P-03` | `SRC-P-02` |
| `CF-05` | 第 2 章的帧区间为 `[5237, 11884)`，共 6,647 帧 | `SRC-P-03` | `SRC-D-01` |
| `CF-06` | 新合同版本拼写为 `cp-a0-r4+research-partition-v1`，是**加法式**扩展（不替换既有拼写） | `SRC-D-04` | `SRC-D-02` |
| `CF-07` | `ResearchInputs.chapter_partition` 承载生产者的分区事实；语义见 §6.2 的行 | `SRC-D-04` | `SRC-P-13` |
| `CF-08` | 门面的 `FACADE_SUPPORTED_CONTRACTS` allowlist **必须**随新拼写更新 | `SRC-D-04` | `SRC-P-08` |
| `CF-09` | 带分区的生产者**必须在发送 RunPrepare 之前**确认 Host 明确支持；不支持时以 capability-unavailable 拒绝，零 run、零 scope、零副作用 | `SRC-D-04` | `SRC-D-31` |
| `CF-10` | `research-v1` 的 prepare gate **不得**被新版本替换；旧行为逐字保持 | `SRC-D-04` | `SRC-P-12` |
| `CF-11` | 直接 Host backstop（拒绝点 P3）位于 `fixed-workflow-service.ts` | `SRC-D-07` | `SRC-P-12` |
| `CF-12` | 投影语义：`declared_chapter.paragraph_ids ∩ stage_script.paragraph_ids`，按完整**有序**投影逐字比较 | `SRC-D-07` | `SRC-P-16` |
| `CF-13` | 空章省略**仅当** stage 确实不含该章时才允许；省略后仍必须与完整有序投影逐字相等 | `SRC-D-07` | `SRC-P-16` |
| `CF-14` | 冻结结果必须**逐字**等于完整有序投影（不只是集合相等） | `SRC-D-07` | `SRC-P-16` |
| `CF-15` | M1 接缝：**交付等价 ≠ 当前交接等价**；两者必须分别有证据 | `SRC-D-06` | `SRC-P-19` |
| `CF-16` | T-A3：version 4→5，记录四个受审变更文件及其理由，保留 version 4 的原始字节，由未参与实现者复核覆盖集与摘要；**生成摘要本身不等于独立审查通过** | `SRC-D-02` | `SRC-P-22` |
| `CF-17` | 正式验收的 §6.1–§6.8 矩阵（冻结） | `SRC-D-43` | `EV-28` |

### 6.3 禁止的推导 `P-1 … P-7`

下列推导**一律禁止**；任何实现或测试都不得以它们为依据。违规即为 MAJOR。

| ID | 禁止的推导 | 为什么禁止 |
|---|---|---|
| `P-1` | 从渲染输出、装配结果或时长比例反推 membership | membership 的唯一权威是 `CF-01`；渲染不是权威 |
| `P-2` | 以 `chapterDeclarationsFromSections`（`SRC-P-24`）作为 membership 来源 | 该 helper 依据 section 声明，与段落成员不是同一事物 |
| `P-3` | 按镜头数、场景数或帧长把段落**切分**或**归并** | 成员是给定的，不是算出来的 |
| `P-4` | 由编号连续性推断某 ID 属于某章 | 编号不是权威 |
| `P-5` | 当 stage 缺某章时**回填**该章的成员 | `CF-13` 只允许省略，不允许回填 |
| `P-6` | 用 key 或 ordinal 代替内容地址作为身份 | 身份是内容地址；ordinal 不是身份 |
| `P-7` | 把"声明的章"与"stage 的章"取**并集**后再比较 | `CF-12` 要求交集语义；并集会让缺失被掩盖 |

### 6.4 §6 的不变量

**不变量 INV-C1（唯一权威）。** 每条 `CF` 行恰有一个权威来源；membership 的权威只能是 `CF-01` 指向的 `SRC-D-01` §20。

**不变量 INV-C2（ID 只出现一次）。** 43 个段落 ID 的全集只在 §6.1 出现一次；其它章节不得重复列举。

**不变量 INV-C3（期望派生）。** 测试中的成员期望必须从 `CF-01` 派生（读取或引用该表），
不得在测试文件内另写一份字面清单（否则会有两份权威）。

**不变量 INV-C4（禁止推导可判红）。** `P-1 … P-7` 中的每一条都必须在 §9 有一个**对应的红变异**，
否则视为未覆盖。

**不变量 INV-C5（旧行为不可变）。** 任何触及 `CF-10` 的改动，必须同时给出旧行为的逐字回归证据。

---

## 7. 阶段、票、写集、路由与关闭条件

### 7.1 阶段模型与票面规则（`MX-01`）

**阶段模型（规范性顺序由 §5 给出；此处只给分类）。**

| 阶段 | 覆盖节点 | 性质 |
|---|---|---|
| 阶段 0 · 合同与守卫 | `ND-01` … `ND-09` | 已发生的不可变历史 |
| 阶段 1 · 计划与派发 | `ND-10` … `ND-14` | 本计划自身的复核与派发 |
| 阶段 2 · 实施 | `ND-15` … `ND-47` | 票交付 → 票内验证 → 票内独审 → 接受 |
| 阶段 3 · 广域合并 | `ND-48` | 独立复核 |
| 阶段 4 · Host 与正式验收 | `ND-49` … `ND-51` | 授权 → 正式执行 → 独立复核 |
| 阶段 5 · 关闭 | `ND-52` | MAIN 的关闭决定 |

**票面规则 `T-R1 … T-R10`。**

- `T-R1`（写集穷尽）每张票的"精确写集"列必须列出**全部**允许写入的路径，一条不多一条不少；
  未列出的路径写入即违规。
- `T-R2`（写集最小）写集不得包含"顺手改一下"的路径。共享文件被多票触及的，按 `T-R3` 串行化。
- `T-R3`（共享文件串行）`contracts/agent-driven-a.schema.json` 与 `src/contracts/agent-driven-types.ts`
  由 `T-A1` 独占；后续票如需触及，必须由 MAIN 另行指派并更新本表。**不得**并发修改。
- `T-R4`（测试写集分离）每张票的测试写集与生产写集不相交；测试写集不得包含生产文件。
- `T-R5`（禁止写集）每张票必须列出禁止写集；禁止写集里的路径被改动即该票失败。
- `T-R6`（输入基线钉住）每张票在派发时必须钉住：R8 的完整 SHA-256、派发时的
  `SRC-P-04`（schema）与 `SRC-P-05`（types）摘要、以及该票的全部依赖字节摘要。
- `T-R7`（票内验证可跑）每张票的 VERIFY 节点必须能在**不依赖尚未存在的集成环境**的前提下跑通。
- `T-R8`（独审者未参与）每张票的 REVIEW 节点要求复核者**未参与该票的实现**；作者不得自签（`NC-4`）。
- `T-R9`（T-A3 的位置唯一）T-A3 的重新生成与 v4→v5 重新 pin **只在 `ND-39`** 执行，即 **T-F 被接受之后**；
  其后是 `ND-40` 的独立复核与 `ND-41` 的接受。T-A3 **不得**在 T-F 之前执行，也**不得**在别处再执行一次。
- `T-R10`（空缺即失败）任一票的"精确写集 / 精确测试写集 / 禁止写集"任一为空，
  该票**不得**被派发（空缺不是"无限制"）。

### 7.2 票矩阵（`MX-02`）

**列的含义。** `前序收口`= 该票开工前必须已完成的节点（表达为 §5 的 `ED` 边来源）；
`三门节点`= §5.2 中该票的 DELIVER / VERIFY / ACCEPT 节点。

| 票 | owner | 前序收口（`ED` 边） | 三门节点 | 精确写集 | 精确测试写集 | 禁止写集 | 输入基线 | 测试层与归属 |
|---|---|---|---|---|---|---|---|---|
| `T0` | T0 lane | — | `ND-01` / `ND-01` / `ND-09` | `tests/agent-driven/integration/contract-freeze.test.ts`；`fixtures/nl013-b2/agent-driven-a-post-b2.schema.json` | 同左（该文件即守卫本体） | 生产文件；`contracts/agent-driven-a.schema.json`；`src/contracts/agent-driven-types.ts` | `SRC-P-06`、`SRC-P-07`（历史，当前字节见 `SR-01`） | `L0` + `L-G`（`MX-05`） |
| `T-A1` | T-A1 lane | `ED-01`（`ND-01` 交付守卫候选） | `ND-02` / `ND-03` / `ND-03` | `src/contracts/agent-driven-types.ts`；`contracts/agent-driven-a.schema.json` | 见 `MX-05` 的 `T-A1` 行 | `src/host/**`；`tests/**` 以外的任何路径 | `SRC-P-06`、`SRC-P-07` | `L2`、`L-G`（`MX-05`） |
| `T-A2` | T-A2 lane（待 MAIN 指派，`OPEN-06`） | `ED-13`（`ND-13` 接受 R8） | `ND-15` / `ND-16` / `ND-18` | `src/mcp/mcp-server.ts`；`src/host/agent-driven/creation-application.ts`；`src/host/creative/conversation-brief-import.ts`；`src/host/agent-driven/start-runtime.ts`；`src/host/creative/fixed-workflow-service.ts` | `MX-05` 的 `T-A2` 行（三个新文件） | `src/contracts/agent-driven-types.ts`；`contracts/agent-driven-a.schema.json`；`src/host/creative/research-inputs.ts` | `SRC-P-04`、`SRC-P-05`、`SRC-P-08`…`SRC-P-12` | `L6.1`–`L6.9`（`MX-05`） |
| `T-B` | T-B lane | `ED-18`（`ND-18` 接受 T-A2） | `ND-19` / `ND-20` / `ND-22` | `src/host/creative/research-inputs.ts` | `MX-05` 的 `T-B` 行（一个新文件） | `src/mcp/mcp-server.ts`；`src/host/agent-driven/creation-application.ts`；`src/host/creative/fixed-workflow-service.ts`；合同与 schema | `SRC-P-04`、`SRC-P-05`、`SRC-P-13` | `L6.10`、`L6.14`（`MX-05`） |
| `T-C` | T-C lane | `ED-22`（`ND-22` 接受 T-B） | `ND-23` / `ND-24` / `ND-26` | `src/host/render/assembly-ports.ts`；`src/host/render/native-draft-plan.ts` | `MX-05` 的 `T-C` 行（既有 `L1` 载体） | `src/host/creative/research-inputs.ts`；`src/mcp/mcp-server.ts` | `SRC-P-13`、`SRC-P-14`、`SRC-P-15` | `L1`（`MX-05`） |
| `T-D` | T-D lane | `ED-26`（`ND-26` 接受 T-C） | `ND-27` / `ND-28` / `ND-30` | `src/host/agent-driven/created-draft-processor.ts` | `MX-05` 的 `T-D` 行（既有 `L2` 载体） | `src/host/creative/research-inputs.ts`；`src/host/render/**` | `SRC-P-15`、`SRC-P-16` | `L2`（`MX-05`） |
| `T-E` | T-E lane | `ED-30`（`ND-30` 接受 T-D） | `ND-31` / `ND-32` / `ND-34` | `src/host/agent-driven/prepared-draft-verifier.ts` | `MX-05` 的 `T-E` 行（一个新文件） | `src/host/creative/research-inputs.ts`；`src/host/render/**` | `SRC-P-16`、`SRC-P-17` | `L3`（`MX-05`） |
| `T-F` | T-F lane | `ED-34`（`ND-34` 接受 T-E） | `ND-35` / `ND-36` / `ND-38` | `src/host/agent-driven/nl013-chapter-facts.ts`；**M1 接缝交付**（交付物为回执，不改 `SRC-P-19`/`SRC-P-25`） | `MX-05` 的 `T-F` 行（既有 `L3` 载体） | `src/host/creative/research-inputs.ts`；`src/mcp/mcp-server.ts`；`src/host/agent-driven/created-draft-processor.ts` | `SRC-P-17`、`SRC-P-18`、`SRC-P-19`、`SRC-P-25` | `L3`（`MX-05`） |
| `T-A3` | T-A3 lane | `ED-38`（`ND-38` 接受 T-F）—— **`T-R9` 的唯一位置** | `ND-39` / `ND-40` / `ND-41` | `contracts/agent-driven-a.v2.source-manifest.json`；`src/host/agent-driven/research-template-v2-identity.ts`；`src/contracts/native-workbench-validators.mjs`；`src/contracts/native-workbench-validator-inputs.json` | `MX-05` 的 `T-A3` 行 | `src/host/creative/**`；`contracts/agent-driven-a.schema.json`；`src/contracts/agent-driven-types.ts` | `SRC-P-04`、`SRC-P-05`、`SRC-P-20`、`SRC-P-21`、`SRC-P-22`、`SRC-P-23` | `L-G`（`MX-05`） |
| `T-G` | T-G lane | `ED-41`（`ND-41` 接受 T-A3） | `ND-42` / `ND-43` / `ND-44` | `fixtures/nl013-b2/**` | `MX-05` 的 `T-G` 行 | `src/**`；`contracts/**` | `SRC-P-07`、`SRC-P-20`、`SRC-P-21` | `L0`（`MX-05`） |
| `T-H` | T-H lane | `ED-44`（`ND-44` 接受 T-G） | `ND-45` / `ND-46` / `ND-47` | 无生产写集（**只写测试**） | `MX-05` 的 `T-H` 行（一个新文件 + `L4` 路径待定） | `src/**`；`contracts/**`；`fixtures/**` | 全部前置票的接受产物 | `L6.10`–`L6.14`（集成）、`L4`（`OPEN-11`） |

### 7.3 派发绑定 `B-1 … B-9`

每张票的派发必须携带下列绑定；缺一项即不得开工（`T-R10` 的推论）。

| 绑定 | 内容 |
|---|---|
| `B-1` | R8 的**完整** SHA-256；复核者在开工时与收工时各重算一次，任一次不符即 `STALE_CANDIDATE` |
| `B-2` | 派发时的 `SRC-P-04`（schema）与 `SRC-P-05`（types）摘要 |
| `B-3` | 该票的精确写集、精确测试写集、禁止写集（`MX-02` 的三列逐字复制） |
| `B-4` | 该票的全部依赖字节摘要（`MX-02` 的"输入基线"列） |
| `B-5` | 该票的 DELIVER / VERIFY / ACCEPT 节点 ID（`MX-02` 的"三门节点"列） |
| `B-6` | 该票的测试层归属与必须覆盖的 `RT` 行号（`MX-04`、`MX-05`） |
| `B-7` | 该票必须被判红的变异 ID（`MX-08` 中归属该票的行） |
| `B-8` | 复核者的指派与"未参与实现"的声明（`T-R8`） |
| `B-9` | 漂移处置规则 `D5.1` 的引用（发现相关钉住字节漂移即停等 MAIN） |

### 7.4 路由矩阵 `MX-04`（`RT-01 … RT-11`）

**分类键 = （操作，请求版本，能力状态）三元组。** 每个三元组**恰好命中一行**。

**操作。**

| 操作 | 含义 |
|---|---|
| `OP-0` | 生产者 preflight：生产者自建生产者实例并**在发送 RunPrepare 之前**做的能力确认 |
| `OP-1` | intake 导入：把 research 输入导入会话 |
| `OP-2` | 发送 RunPrepare：正式请求运行 |
| `OP-3` | 读回分区事实 |

**能力状态（由 Host 在该次调用时宣告）。**

| 能力 | 含义 |
|---|---|
| `CAP-A` | `PARTITION_CAPABLE`：Host 明确宣告支持新拼写，且分区载体、schema/runtime validator、prepare / verifier / read 链**全部**可用 |
| `CAP-B` | `LEGACY_ONLY`：只支持 `research-v1`，不支持分区 |
| `CAP-C` | `RESEARCH_DISABLED`：research 被关闭 |
| `CAP-D` | `UNKNOWN`：版本未宣告或不可判定 |

**三处证明点。**

| 证明点 | 位置 | 覆盖的 `RT` 行 |
|---|---|---|
| 生产者 preflight | 生产者实例（`OP-0`） | `RT-01`、`RT-02`、`RT-03` |
| 门面 pre-dispatch | 门面在把请求交给 Host 之前 | `RT-06`、`RT-07`、`RT-08`、`RT-09` |
| 直接 Host backstop | Host 自身的拒绝点 | `RT-07`、`RT-08`、`RT-09`、`RT-11` |

**路由矩阵。**

| RT | 操作 | 请求版本 / 载荷 | 能力 | 期望结论（唯一） | 证明点 | 归属票 | 层 |
|---|---|---|---|---|---|---|---|
| `RT-01` | `OP-0` | 新拼写 + 带分区 | `CAP-A` | **放行**（继续进入 `OP-2`） | 生产者 preflight | `T-A2` | `L6.1` |
| `RT-02` | `OP-0` | 新拼写 + 带分区 | `CAP-B` / `CAP-C` / `CAP-D` | **拒绝 capability-unavailable**；零 run、零 scope、零副作用 | 生产者 preflight | `T-A2` | `L6.2` |
| `RT-03` | `OP-0` | `research-v1` + 不带分区 | `CAP-A` / `CAP-B` | **放行**（无分区语义，旧行为逐字保持） | 生产者 preflight | `T-A2` | `L6.3` |
| `RT-04` | `OP-1` | 任意版本 / 任意载荷 | 任意 | **接受导入**。intake-only：**不**因此产生能力声明，**不**因此拒绝（intake 不创建 run，故"发送前拒绝"不适用于此行） | 生产者 preflight 的边界 | `T-A2` | `L6.4` |
| `RT-05` | `OP-2` | `research-v1` + 不带分区 | `CAP-B` | **逐字保持旧行为**；旧 prepare gate 不被替换 | 门面 pre-dispatch | `T-A2` | `L6.5` |
| `RT-06` | `OP-2` | 新拼写 + 带分区 | `CAP-A` | **全链贯通**：prepare → verifier → read 全部成功 | 门面 pre-dispatch + 直接 Host backstop（须为**允许**） | `T-A2` + `T-H` | `L6.6` |
| `RT-07` | `OP-2` | 新拼写 + 带分区 | `CAP-B` / `CAP-C` / `CAP-D` | **拒绝 capability-unavailable**；零 run、零 scope、零副作用 | 门面 pre-dispatch **或** 直接 Host backstop（至少一处生效） | `T-A2` | `L6.7` |
| `RT-08` | `OP-2` | 任意 | `CAP-C` | **拒绝**（Host 既有的 research-disabled 拒绝点；本票**不得改写其文案**） | 门面 pre-dispatch + 直接 Host backstop | `T-A2` | `L6.8` |
| `RT-09` | `OP-2` | 未知 / 未宣告版本 | 任意 | **拒绝**（既有版本拒绝路径） | 门面 pre-dispatch + 直接 Host backstop | `T-A2` | `L6.9` |
| `RT-10` | `OP-3` | 新拼写 | `CAP-A` | **只回读已提交的事实**；不得重建、过滤或推断 membership | 直接 Host backstop（读链） | `T-B` + `T-E` + `T-H` | `L6.10` |
| `RT-11` | `OP-3` | 新拼写 | 分区载体缺失 | 走**既有读拒绝路径** | 直接 Host backstop | `T-E` | `L6.11` |

**规则 R4.1（唯一分类）。** 任一 (操作, 请求版本/载荷, 能力) 三元组在 `MX-04` 中**恰好命中一行**。
两个行同时命中或都不命中，都是 MAJOR。

**规则 R4.2（不重叠的显式判据）。** `RT-01`…`RT-03` 的键是 `OP-0`；`RT-04` 的键是 `OP-1`；
`RT-05`…`RT-09` 的键是 `OP-2`；`RT-10`…`RT-11` 的键是 `OP-3`。四个操作互斥 ⇒ 四组行互斥。
同一操作内部再按（版本/载荷, 能力）细分：`OP-2` 内 `RT-05`（`research-v1` + 无分区）、`RT-06`/`RT-07`（新拼写 + 带分区，按能力分）、
`RT-08`（`CAP-C`）、`RT-09`（未知版本）四类互斥且穷尽——注意 `RT-08` 优先于 `RT-09` 的情形由"能力为 `CAP-C` 且版本已知"刻画，
`RT-09` 覆盖"版本未知/未宣告"这一剩余情形。

**规则 R4.3（三处证明点必须各出现一次）。** 每一行必须点名至少一个证明点；
**能力允许**（`RT-06`）的行必须同时被门面 pre-dispatch 与直接 Host backstop 覆盖；
**能力不允许**（`RT-02`、`RT-07`）的行必须在 preflight 或 backstop 之一生效。

### 7.5 投影规则（`INV-P1 … INV-P5`）

- `INV-P1`（交集）分区 = `declared_chapter.paragraph_ids ∩ stage_script.paragraph_ids`。
- `INV-P2`（有序逐字）冻结结果必须**逐字**等于完整有序投影；集合相等但顺序或内容不同即失败。
- `INV-P3`（省略的许可条件）只有当 stage **确实不含**该章时，才允许省略该章；
  "stage 含该章但投影为空"不允许省略。
- `INV-P4`（不得并集）不得用声明章与 stage 章的并集比较（`P-7`）。
- `INV-P5`（读回不改写）读回路径不得重建、过滤或推断 membership（`RT-10`）。

### 7.6 生成器证据边界

`SRC-P-20` / `SRC-P-21`（原生工作台校验器对）与 `SRC-P-22`（v4 来源身份清单）由 `T-A3` 重新生成。
`MX-02` 的 `T-A3` 行规定它们**只能**在 `ND-39` 被改写；`T-R9` 规定该位置唯一。
生成器**只检查覆盖 / 排序 / 绑定**：它**不得**决定 43 个 membership ID（`CF-01` 的权威在 `SRC-D-01` §20），
也**不得**在生成时静默修正成员。`CF-16` 另规定：生成摘要本身**不等于**独立审查通过（`ND-40` 另立）。

### 7.7 B2 关闭条件矩阵（`MX-06`）

| 关闭输入 | 来源节点 | 产出 | 缺它时的后果 |
|---|---|---|---|
| 广域合并独立复核 | `ND-48` | `AR-48` | `ND-52` 不可满足 |
| **正式 Host 写授权**（MAIN 授权 + copy-equivalence 裁定 + 五项写前检查回执） | `ND-49` | `AR-49` | `ND-52` 不可满足；**当前 Host 写入仍属未授权** |
| 正式 acceptance project 的 owner commit + re-adoption + §6.1–§6.8 **真实结果** | `ND-50` | `AR-50` | `ND-52` 不可满足 |
| 正式验收结果的独立复核 | `ND-51` | `AR-51` | `ND-52` 不可满足 |
| **以上四项缺一即不得关闭 B2** | — | — | `INV-D13` |

**规则 R4.4（不得以单一证据关闭）。** 仅凭 `AR-23`（或任何单一份回执）关闭 B2，违反 `INV-D13`，
是 R7 的 BLOCKER-2 所指的缺陷。

### 7.8 五项写前检查（`MX-07`）

`EXT-HW-3` 的内容清单；五项**全部**通过才允许进入 `ND-50`。

| 编号 | 检查 | 通过标准 | 失败后果 |
|---|---|---|---|
| `PC-1` | 写授权 | `EXT-HW-1` 存在且覆盖本次写入 | 拒绝写入 |
| `PC-2` | 副本等价 | `EXT-HW-2` 的裁定为"受保护副本等价"，或明确放行同库运行并声明维护窗口 | 拒绝写入 |
| `PC-3` | 钉住字节一致 | 全部 `SRC-P` 摘要与派发时一致（否则走 `D5.1`） | 拒绝写入 |
| `PC-4` | 幂等与回滚 | 写入可回滚；重复运行不产生第二份事实 | 拒绝写入 |
| `PC-5` | 观测与归因 | §6.1–§6.8 的每一项都能被记录为"实际结果"而非"预期" | 拒绝写入 |

### 7.9 测试文件归属矩阵（`MX-05`）

**列的含义。** `归属`= 该测试文件的**唯一** owner 票；`路径`= 路径（既有文件须在派发时钉住精确路径，本计划不臆造）；
`层`= §8 的测试层；`覆盖`= 必须覆盖的 `RT` 行或 `CF` 行。

| 归属 | 路径 | 类别 | 层 | 该文件必须断言的 `RT` / `CF` 行 |
|---|---|---|---|---|
| `T0` | `tests/agent-driven/integration/contract-freeze.test.ts` | 既有 | `L0` | `CF-02`、`CF-05`、`CF-17` |
| `T-A1` | 合同面既有测试文件（**派发时钉住精确路径**） | 既有 | `L2`、`L-G` | `CF-06`、`CF-07` |
| `T-A2` | `tests/agent-driven/integration/contract-version-negotiation-l6.test.ts` | **新文件** | `L6.1`–`L6.5` | `RT-01`、`RT-02`、`RT-03`、`RT-04`、`RT-05` |
| `T-A2` | `tests/agent-driven/integration/facade-version-refusal-l6.test.ts` | **新文件** | `L6.6`–`L6.9` | `RT-06`、`RT-07`、`RT-08`、`RT-09` |
| `T-A2` | `tests/agent-driven/integration/host-version-backstop-l6.test.ts` | **新文件** | `L6.11` | `RT-07`、`RT-11` |
| `T-B` | `tests/agent-driven/integration/producer-projection.test.ts` | **新文件** | `L6.10`、`L6.14` | `CF-12`、`CF-13`、`CF-14`、`RT-10` |
| `T-C` | `L1` 既有测试文件（派发时钉住精确路径） | 既有 | `L1` | `CF-05`、`RT-10` |
| `T-D` | `L2` 既有测试文件（派发时钉住精确路径） | 既有 | `L2` | `CF-12` |
| `T-E` | `tests/agent-driven/integration/prepared-draft-verifier-roundtrip.test.ts` | **新文件** | `L3` | `CF-14`、`RT-10`、`RT-11` |
| `T-F` | `L3` 既有测试文件（派发时钉住精确路径） | 既有 | `L3` | `CF-15` |
| `T-A3` | 生成器与清单的既有测试文件（派发时钉住精确路径） | 既有 | `L-G` | `CF-16` |
| `T-G` | `fixtures/nl013-b2/**` 与 `L0` 既有测试文件（派发时钉住精确路径） | 既有 + 夹具 | `L0` | `CF-02`、`CF-03` |
| `T-H` | `tests/agent-driven/integration/b2-partition-integration-l6.test.ts` | **新文件** | `L6.12`–`L6.14` | `RT-06`、`RT-10`（集成 L6 证明） |
| `T-H` | `L4` 端到端消费测试（**路径待定，`OPEN-11`**） | 待定 | `L4` | `HD-06` 对应的消费断言 |

**变异与断言位置的对应由 `MX-08` 给出**（该表同时登记每个变异归谁做、在哪个测试文件里判红）。

**规则 R4.5（不臆造路径）。** 本表标"既有"且未给出精确路径的行，其路径**必须**在派发时以精确路径钉住（`B-3`）。
本计划不得写出一个未经核对的路径，也不得在正文里以"某个测试文件"指代它们。

**规则 R4.6（AJV 覆盖的归属）。** `T-A1` 窄复核的 MINOR（AJV 探针不可重放、仓库内无正/负 validator 用例）
按其释放条件归 **T-B 与 T-H**（`HD-09`），并由 `MT-19` 判红；`T-A2` 的三个 L6 文件**不**承担该覆盖。

**规则 R4.7（写集与测试写集不相交）。** 每一行的"路径"若为生产文件，则该行不属任何测试写集；
`T-H` 的生产写集为空。

---

## 8. 测试层、断言来源与变异目标

### 8.1 测试层

| 层 | 名称 | 测什么 | 归属 |
|---|---|---|---|
| `L0` | 冻结与夹具层 | 合同冻结守卫、夹具的字面清单、样本范围常量 | `T0`、`T-G` |
| `L1` | 载体与装配端口层 | 载体端口、装配端口、章级容器 | `T-C` |
| `L2` | 计划事实与摘要层 | 计划事实、摘要计算、投影写入 | `T-D`、`T-A1` |
| `L3` | verifier 往返层 | prepared draft 的往返一致性与读回 | `T-E`、`T-F` |
| `L4` | 端到端消费层 | 客户端对 `--check` 结果的真实消费（`HD-06`） | `T-H`（路径待定，`OPEN-11`） |
| `L6` | 合同版本协商层 | 合同版本协商的 14 个证明点 `L6.1`–`L6.14` | `T-A2`、`T-B`、`T-H` |
| `L-G` | 生成器层 | 原生工作台校验器与来源身份清单的重新生成 | `T-A3`、`T-A1` |

**规则 R8.1（层闭集）。** 本表是层的全集。**本版不设 `L5`**：没有独立的 `L5` 层。
若实施中认为需要新增层，必须由 MAIN 批准并在本表登记；**不得**在测试文件里私下造层。

**`L6.1`–`L6.14` 与 `RT` 行的对应。** `L6.1`=`RT-01`、`L6.2`=`RT-02`、`L6.3`=`RT-03`、`L6.4`=`RT-04`、
`L6.5`=`RT-05`、`L6.6`=`RT-06`、`L6.7`=`RT-07`、`L6.8`=`RT-08`、`L6.9`=`RT-09`、`L6.10`=`RT-10`、
`L6.11`=`RT-11`、`L6.12`=`L6.13`=`L6.14`= 集成 L6 的三个证明点（prepare→verifier→read 的贯通、
零副作用、失败归因）。

### 8.2 membership 的断言来源

**规则 R8.2（期望必须派生）。** 任何断言 43 个成员之一的测试，其期望值必须**从 `CF-01` 派生**
（读取 §6.1 的表，或在测试中引用同一张表），**不得**在测试文件内另写一份字面清单。
理由：两份字面清单就是两份权威，一旦不一致，无人知道哪份对（`INV-C3`）。

**规则 R8.3（顺序敏感）。** 断言必须比较**有序**投影的逐字相等，而非集合相等（`CF-14`、`INV-P2`）。

### 8.3 变异清单 `MX-08`（`MT-01 … MT-22`）

**列的含义。** `保持不变`= 变异期间**不得**改变的对象；`预期变红`= 必须变红的断言；
`归属票`= 谁负责实施这个变异（= 变异对象文件的 owner）；`判红位置`= 断言所在测试文件；
`判红方式`= 该变异是"必须变红"还是"必须保持绿"。

**规则 R8.4（变异必须改字节或改期望来源）。** 一个变异若在语义上改变了行为、但**没有改变任何字节**
（例如改写期望的算法本身），它不是合法变异；合法变异必须改动**被测字节**或**期望的来源字节**。

**规则 R8.5（投影变异的形状）。** 对投影与分区语义的变异（`MT-01`–`MT-07`）：
**权威声明（`CF-01` 的声明侧输入）与 stage script 保持不变**，只篡改**产出事实**
（被写入的分区事实、被提交的章级事实、被读回的分区）。
期望结果是**拒绝 + 零写入**（不是"接受了错误的值"，也不是"以另一处错误值接受"）。

**规则 R8.6（正控不得充当负例）。** "stage 确实不含该章 ⇒ 允许省略该章"是一个**合法的正控**，
它必须被**接受**，并且**不得**被写成"应当拒绝"的负例断言。
若一个负例断言把这种合法情形当作应拒绝，则该断言本身是缺陷（`MT-22`）。

| 变异 | 变异对象 | 保持不变 | 预期变红 / 保持绿 | 归属票 | 判红位置 | 判红方式 |
|---|---|---|---|---|---|---|
| `MT-01` | 产出事实中**删去整章** | 权威声明、stage script | 拒绝 + 零写入 | `T-B` | `producer-projection.test.ts` | 必须变红 |
| `MT-02` | 产出事实中**删去一个成员** | 同上 | 拒绝 + 零写入 | `T-B` | 同上 | 必须变红 |
| `MT-03` | 产出事实中**把成员移到另一章**（拆章） | 同上 | 拒绝 + 零写入 | `T-B` | 同上 | 必须变红 |
| `MT-04` | 产出事实中**换序**（章内或章间） | 同上 | 拒绝（逐字不等） | `T-B` | 同上 | 必须变红 |
| `MT-05` | 产出事实中**多出一个声明外的章** | 同上 | 拒绝 + 零写入 | `T-B` | 同上 | 必须变红 |
| `MT-06` | 新版本下**分区为空或缺失** | 同上；旧版 legacy 路径 | 新版拒绝；旧版保持绿 | `T-B` | 同上 | 必须变红 |
| `MT-07` | 产出事实中**收窄**（少一章成员） | 同上 | 拒绝 + 零写入 | `T-B` | 同上 | 必须变红 |
| `MT-08` | `SRC-P-04` schema 的枚举**移除新拼写** | 门面 allowlist、其余字节 | `RT-06`（受支持的新版本必须被接受） | `T-A1` | `facade-version-refusal-l6.test.ts` | 必须变红 |
| `MT-09` | `SRC-P-08` 门面 `FACADE_SUPPORTED_CONTRACTS` **移除新拼写** | schema、其余字节 | **`RT-06` 必须变红**（声明支持却拒绝，是缺陷）。**`RT-07` 的拒绝断言不应因此变红** | `T-A2` | `facade-version-refusal-l6.test.ts` | 必须变红 |
| `MT-10` | 门面**接受**但 Host 侧不兑现（backstop 被吞掉） | 其余字节 | `RT-07`（不支持的版本必须被拒） | `T-A2` | `host-version-backstop-l6.test.ts` | 必须变红 |
| `MT-11` | 读链缺失，但能力仍被宣告 | 其余字节 | `RT-06`（全链贯通） | `T-E` | `facade-version-refusal-l6.test.ts` | 必须变红 |
| `MT-12` | 用新版本**替换** `research-v1` 的 prepare gate | 其余字节 | `RT-05`（旧行为逐字保持） | `T-A2` | `contract-version-negotiation-l6.test.ts` | 必须变红 |
| `MT-13` | 第 2 章的帧区间写成 `[0, 6647)` | 其余常量 | `CF-05` 断言 | `T0` | `contract-freeze.test.ts` | 必须变红 |
| `MT-14` | 夹具的字面清单里**改一个 ID** | 其余条目 | `L0` 字面清单断言 | `T-G` | `L0` 文件（派发时钉住路径） | 必须变红 |
| `MT-15` | 把**临时 AJV 探针**的形态当作仓库测试 | 仓库测试文件 | "仓库内无正/负 validator 用例"的核对项 | `T-B` | 核对项（非某断言） | 必须变红（核对项） |
| `MT-16` | 用 **disposable commit** 顶替正式 owner commit | 其余证据 | `MX-06` 的关闭输入核对项 | 正式验收执行方 | 核对项 | 必须变红（核对项） |
| `MT-17` | 以**前缀分组**作为测试期望 | 期望来源 | "期望来源"核对项 | `T-A3` | 核对项 | 必须变红（核对项） |
| `MT-18` | **去掉生产者 preflight**（不 preflight 直接发 RunPrepare） | 其余字节 | `RT-02`（必须在发送前拒绝） | `T-A2` | `contract-version-negotiation-l6.test.ts` | 必须变红 |
| `MT-19` | 仓库内**没有**正/负 validator 用例 | 其余字节 | `HD-09` 的覆盖核对项 | `T-B` / `T-H` | 核对项 | 必须变红（核对项） |
| `MT-20` | **绕过写授权门**（无 `AR-49` 即进行正式写入） | 其余字节 | `INV-D13` 的关闭输入核对项 | 正式验收执行方 | 核对项 | 必须变红（核对项） |
| `MT-21` | 把 T-F 的**交接等价**当作已验证 | 其余字节 | `SR-24` 的状态核对项 | `T-F` | 核对项 | 必须变红（核对项） |
| `MT-22` | 让**正控**（合法的空 stage 省略）被当成负例拒绝 | 其余字节 | 正控断言本身必须变红（"拒绝合法情形"是缺陷） | `T-B` | `producer-projection.test.ts` | 必须变红 |

**对 R7 的显式更正（`MT-09` 与 `MT-05`/`MT-22`）。**
R7 的 `MT-09` 把"移除门面对新拼写的支持"的期望写成"握手不再拒绝"——**极性相反**：
移除支持后，一个**受支持**的新版本请求被拒绝，正确的期望是 `RT-06` 变红（缺陷暴露），而不是 `RT-07` 变红。
R7 也没有把"合法空 stage 省略"与负例分开；本文件以 `MT-22` 单列该正控，并要求 `MT-05`（多出一个章）
保持为负例。

### 8.4 断言来源的独立性（oracle 独立）

**规则 R8.7（oracle 不得同源）。** 期望值不得由被测实现自身的输出计算得出。
投影类测试的期望值必须由**测试侧独立重算**的"完整有序投影"给出：
由**权威声明**与 **stage script** 计算（`INV-P1` 的交集 + 有序 + 逐字），
而**被测对象**产出的是**产出事实**；两者独立。

**规则 R8.8（不得用被测常量做期望）。** 期望里不得出现"从生产代码里 import 出来的成员清单常量"；
那会让"常量被改错"这类缺陷无法被测出（这正是 `MT-17` 判红的那一类）。

### 8.5 每票必须判红的变异（由 `B-7` 绑定）

| 票 | 必须判红的变异 |
|---|---|
| `T0` | `MT-13` |
| `T-A1` | `MT-08` |
| `T-A2` | `MT-09`、`MT-10`、`MT-12`、`MT-18` |
| `T-B` | `MT-01`、`MT-02`、`MT-03`、`MT-04`、`MT-05`、`MT-06`、`MT-07`、`MT-15`、`MT-19`、`MT-22` |
| `T-C` | `RT-10` 的读链断言（无独立变异编号） |
| `T-D` | `MT-03` 的读侧断言 |
| `T-E` | `MT-11` |
| `T-F` | `MT-21` |
| `T-A3` | `MT-17` |
| `T-G` | `MT-14` |
| `T-H` | `MT-19`、`MT-20`、`MT-16`（核对项） |

---

## 9. 独立验证协议

**本节只描述「输入 / 不变量 / 红变异 / 判定」四件事。**
本节**不写代码**，也**不声称**本仓库中已经存在任何校验器、脚本或 CI 任务；
`§9.9` 列出的复核者只读清单，是给复核者**自己动手**时的输入清单，不是本计划交付的工具。

### 9.1 `V-A` 状态唯一性

| 项 | 内容 |
|---|---|
| 输入 | §3.1 的状态词表、§3.2 的 33 行登记表、§4.2 的事件表、§5.2 的"结果状态"列 |
| 不变量 | `INV-S1`、`INV-S2`、`INV-S3`、`INV-S4`、`INV-S5`、`INV-S6`、`INV-S7`、`INV-D12`（见 §10） |
| 红变异 M-A1 | 在 §3.2 之外的一节里写"某主体的当前状态是 X" ⇒ 违反 `INV-S1` |
| 红变异 M-A2 | 把某行的"唯一来源"列填成两个 Source ID ⇒ 违反 `INV-S3` |
| 红变异 M-A3 | 把某行的"唯一权威"列填成 MAIN，而该行的状态码是 `SV-21` ⇒ 违反 `INV-S6` |
| 红变异 M-A4 | 把"无回执"的事实写成 `SV-19`（复核完成）⇒ 违反 `INV-S7` |
| 红变异 M-A5 | 让某门节点在 §5.2 的"结果状态"列留空 ⇒ 违反 `INV-D12` |
| 判定 | 任一红变异被"接受"即本项不通过 |

### 9.2 `V-B` DAG 的完整性与边

| 项 | 内容 |
|---|---|
| 输入 | §5.2 的 52 行节点表、§5.3 的边表、§7.2 的票矩阵 |
| 不变量 | `INV-D1`、`INV-D2`、`INV-D3`、`INV-D4`、`INV-D5`、`INV-D8`、`INV-D9`、`INV-D10`、`INV-D11`、`INV-D12` |
| 红变异 M-B1 | 删掉某个 `ND` 节点的一条 `ED` 出边 ⇒ 违反 `INV-D2` |
| 红变异 M-B2 | 把某条边的 λ 差改成 0（改为非增）⇒ 违反 `INV-D3` |
| 红变异 M-B3 | 让某票的 ACCEPT 节点的前置包含一张**尚未被接受**的票的产出 ⇒ 违反 `INV-D11`（票序循环） |
| 红变异 M-B4 | 让某票的 DELIVER/VERIFY 节点的前置包含**其下游**票的产出 ⇒ 违反 `INV-D11` |
| 红变异 M-B5 | 让 `ND-52` 的前置少掉四项正式回执中的任意一项 ⇒ 违反 `INV-D13` |
| 红变异 M-B6 | 让 §7.2 某行的"三门节点"与 §5.2 中该票的三个节点不一致 ⇒ 违反 `INV-D8` |
| 红变异 M-B7 | 在前置里引用一个 λ 更大的节点的 `AR-xx` ⇒ 违反 `INV-D9` |
| 红变异 M-B8 | 把外部书面件写成散文里的"待 MAIN 授权即可"⇒ 违反 `INV-D15` |
| 判定 | 任一红变异被"接受"即本项不通过 |

### 9.3 `V-C` 全边可达与终止

| 项 | 内容 |
|---|---|
| 输入 | §5.2、§5.3 的**全部**边（52 条 `ED` + 52 条 `EF` + 6 条停止边 = 110 条）、60 个节点 |
| 不变量 | `INV-D3`、`INV-D4`、`INV-D5`、`INV-D6`、`INV-D7`、`INV-D14` |
| 红变异 M-C1 | 删掉一条 `EF` 边 ⇒ 某节点没有失败边，违反"每节点恰一条"（`INV-D7` / `INV-D14`） |
| 红变异 M-C2 | 把两条 `ED` 边指向同一个目标 ⇒ 该目标有两条入边，唯一后继被破坏（`INV-D2`） |
| 红变异 M-C3 | 把某个失败类的边界移动，使某节点既属 `EF-C` 又属 `EF-D` ⇒ 违反 `INV-D14`（互斥） |
| 红变异 M-C4 | 断言"从根到 `NF-STOP` 的路径唯一" ⇒ 该命题为假（R7 的错误，§5.4 的显式更正） |
| 红变异 M-C5 | 只遍历 `ED` 边而声称"全部节点可达"⇒ 违反 `INV-D4`（漏掉失败类节点与 `NF-STOP`） |
| 判定 | 任一红变异被"接受"即本项不通过；特别地，**复核者必须确认失败路径数 = 52、成功路径数 = 1** |

### 9.4 `V-D` 来源归属

| 项 | 内容 |
|---|---|
| 输入 | §2.2 的 49 个 `SRC-D` 行、§2.3 的 25 个 `SRC-P` 行、§2.4 的 168 行、§3.2、§4.2、§6.2 |
| 不变量 | `INV-S3`、`INV-H4`、`INV-C1`、规则 `R2.1`、`R2.2`、§2.5 的 `R2.5.1`–`R2.5.4` |
| 红变异 M-D1 | 把某行的"唯一来源"改成另一个同题材的 Source ID（换源）⇒ 字节身份不符（规则 R2.2） |
| 红变异 M-D2 | 引用一个 §2 中不存在的 Source ID ⇒ 违反 §0 的 `RR-5` |
| 红变异 M-D3 | 把某 `EV` 行的"佐证"当作权威引用 ⇒ 违反 `INV-H4` |
| 红变异 M-D4 | 把 `SRC-REF-048` 的落点改回"另一版的陈旧状态" ⇒ 违反 `R2.5.1`（落点须承载同一断言） |
| 红变异 M-D5 | 只改 §2.4 表的行数而不改落点 ⇒ 违反 `R2.5.4`（不得以行数代替语义核对） |
| 判定 | 任一红变异被"接受"即本项不通过；复核者必须**从磁盘重算** §2.2 / §2.3 的每个 digest |

### 9.5 `V-E` 历史 verdict 的全量扫描

| 项 | 内容 |
|---|---|
| 输入 | §4.2 的全部事件行、§2.4 中 `HIST`/`PTR` 类来源行、全文所有含"接受/放行/批准/通过"的句子 |
| 不变量 | `INV-H1`、`INV-H2`、`INV-H3`、`INV-H5`、`INV-H6`、`RR-3` |
| 红变异 M-E1 | 把某条 `ET-01`（复核）行的结论改写成"接受并放行" ⇒ 违反 `INV-H3` |
| 红变异 M-E2 | 在 §4.2 之外写"某复核接受了某物" ⇒ 违反 `INV-H3` 与 `RR-3` |
| 红变异 M-E3 | 删掉 `EV-19` 的"修复前"结果只留"修复后" ⇒ 违反 `INV-H6` |
| 红变异 M-E4 | 把 `EV-25`（无回执）删掉，改为留白 ⇒ 违反 `INV-H5` |
| 红变异 M-E5 | 把 `EV-23`（R7 最终字节复核）写成 MAIN 已接受 R7 ⇒ 违反 `INV-H3`（复核 ≠ 接受） |
| 判定 | 任一红变异被"接受"即本项不通过；扫描必须**覆盖全部 168 行来源**与全部事件行，不得抽样 |

### 9.6 `V-F` 引用全集与逐行落点

| 项 | 内容 |
|---|---|
| 输入 | §2.4 的 168 行表、§2.5 的规则、§3.2 / §4.2 / §5.2 / §6.2 / §7.4 / §8.3 / §9 / §11 / §12 中出现的全部 ID |
| 不变量 | `R2.5.1`、`R2.5.2`、`R2.5.3`、`R2.5.4`、`INV-S8` |
| 红变异 M-F1 | 把 §2.4 的一行删掉 ⇒ 违反 `R2.5.2`（连续无缺） |
| 红变异 M-F2 | 把某行的落点改成本文件中**不存在的 ID** ⇒ 违反 `R2.5.1` 的前置检查 |
| 红变异 M-F3 | 在正文里引用一个从未定义的 ID ⇒ 违反 `RR-6`（只引用稳定 ID）与本项的"存在性 + 语义"双查 |
| 红变异 M-F4 | 把 `SRC-REF-048` 的落点由 `EV-11` 改为一个语义不同的行 ⇒ 违反 `R2.5.1` |
| 红变异 M-F5 | 在 §6.1 之外再列一次 43 个 ID ⇒ 违反 `INV-S8` |
| 判定 | 任一红变异被"接受"即本项不通过；**存在性与语义两查都必须做**（只查存在性不查语义，R7 的 MINOR-1 仍然成立） |

### 9.7 `V-G` 字节自证

| 项 | 内容 |
|---|---|
| 输入 | 本文件的完整字节；§13.3 的前缀 SHA 自证；§2.2 / §2.3 的 digest 列表 |
| 不变量 | 规则 R2.2、`INV-D12`（本节的每一项都必须能由第三方从磁盘重算） |
| 红变异 M-G1 | 在本文件末尾追加一行而不更新 §13.3 ⇒ 前缀 SHA 自证失效 |
| 红变异 M-G2 | 改动 §2.2 / §2.3 的任一 digest 而不重算 ⇒ 与磁盘不符（复核者重算即发现） |
| 判定 | 任一红变异被"接受"即本项不通过；复核者必须独立重算 §2.2 / §2.3 的每一个 digest 与 §13.3 的前缀 SHA |

### 9.8 `V-H` 路由矩阵与变异极性

| 项 | 内容 |
|---|---|
| 输入 | §7.4 的 11 行路由矩阵、§8.3 的 22 行变异表、§6.2 的 `CF` 行 |
| 不变量 | `R4.1`、`R4.2`、`R4.3`、`R8.5`、`R8.6` |
| 红变异 M-H1 | 让某个 (操作, 版本, 能力) 三元组命中两行（或零行）⇒ 违反 `R4.1` |
| 红变异 M-H2 | 把 `MT-09` 的"预期变红"改回 `RT-07` ⇒ 违反 `R8.6`/极性更正（§8.3 的显式更正） |
| 红变异 M-H3 | 把 `MT-22`（合法空 stage 的正控）的期望改成"应当拒绝"⇒ 违反 `R8.6` |
| 红变异 M-H4 | 让 `MT-01`–`MT-07` 之一在变异时**同时改动**权威声明或 stage script ⇒ 违反 `R8.5`（形状错误） |
| 红变异 M-H5 | 把 `RT-04`（intake）改成"带分区即拒绝"⇒ 与 `RT-02` 重叠，且违反 `R4.2`（intake 不创建 run） |
| 判定 | 任一红变异被"接受"即本项不通过 |

### 9.9 复核者的只读输入清单

复核者为了执行 `V-A` … `V-H`，需要读下列材料（**本计划不提供任何工具，以下只是清单**）：

1. 本文件全文。
2. §2.2 / §2.3 列出的全部 `SRC-D` 与 `SRC-P` 文件（从磁盘重算 digest）。
3. `SRC-D-22`（168 条处置表）、`SRC-D-23`、`SRC-D-24`（用于核对 §2.4 的转录）。
4. `SRC-D-03` 的 §94–§104（用于核对 §4 的事件行与 §5.5 的时序）。
5. `SRC-D-43`（§6.1–§6.8 矩阵与 copy-equivalence 要求）、`SRC-D-21`（起草前复核的要求）。
6. `SRC-D-06`、`SRC-D-07`（M1–M7 / m1–m2 的解除条件，用于核对 §11 的 hold 提法）。

**复核者不应修改本计划文件的任何字节**；复核结论以独立的复核报告出具。

---

## 10. 对照矩阵：R7 最终字节独审的 11 项发现 → 本版的结构性消除

**说明。** 下表的"症状"栏复述 `EV-23`（R7 最终字节独审，绑定 R7 SHA-256 `6b62323c…`）各项发现的要点，
其原始措辞以独审终端输出为准；本表给出**本版用什么结构消除它**，以及**复核者如何判红**。
本表**不是**自签复核：作者无权宣称这些发现"已闭合"，只能给出结构与判红方式，由未参与者判定。

| # | 严重度 | R7 的症状 | 本版的消除构造（ID） | 承载不变量 | 复核者如何判红 |
|---|---|---|---|---|---|
| 1 | BLOCKER | 票序循环：`T-C` 被要求在 `T-B` 之前被接受，而 `T-C` 的产出又是 `T-B` 接受所需的证据 | §5.2 的三段式节点（DELIVER → VERIFY → ACCEPT）；每票的 ACCEPT 只依赖本票产出（`ND-22` 依赖 `AR-19`/`AR-20`/`AR-21`）；pre-T-B 的 L6 拒绝证明由 `T-A2` 拥有（`ND-16`），集成 L6 由 `T-H` 拥有（`ND-45`） | `INV-D10`、`INV-D11` | `V-B` 的 `M-B3`、`M-B4` |
| 2 | BLOCKER | 正式 Host 关闭边界：规范 DAG 可在缺少正式 Host 写授权与回执的情况下闭合 | `ND-49`（Host 写授权门）+ `ND-50`（正式 owner commit / re-adoption / §6.1–§6.8 真实结果）+ `ND-51`（正式结果独立复核）+ `ND-52`（关闭决定，四项前置齐备） | `INV-D13`、`R4.4` | `V-B` 的 `M-B5`、`M-B8`；`V-H` 的 `MT-20` |
| 3 | MAJOR | 状态多重权威；权威与证据混写；一个事实引多个"唯一来源" | §3.2 的单一登记（33 行），"唯一权威"与"唯一来源"分列且每行恰一个来源；§3.1 的状态词闭集；§0 的 `RR-1`–`RR-6` | `INV-S1`–`INV-S8` | `V-A` 的 `M-A1`–`M-A5` |
| 4 | MAJOR | 历史与票序：初始守卫候选与综合 T0 修复被混同；门序与 MAIN 记录的时序不符；复核与裁决的先后倒置；漂移后自行重钉 | §5.5 的时序对照表（`ND-01`…`ND-09` 按 `EV-14`…`EV-19` 重建）；规则 `D5.1`（漂移即停等 MAIN，不得自动重钉）；规则 `D5.2`（复核先于裁决） | `INV-D1`、`INV-D9`、`D5.1`、`D5.2` | `V-B` 的 `M-B7`、`M-B8`；`V-E` 的 `M-E5` |
| 5 | MAJOR | 路径语义：无环与层级证据不足；"唯一成功路径"的证明错误；成功/失败边遍历不全；层级用"不等"而非"严格增" | §5.4 的证明 T1–T7：严格 λ 增、全边集 110 条边的遍历、可达 60 节点、唯一成功路径、失败路径数 52 与失败归因；并**显式更正** R7 "失败路径唯一"的错误命题 | `INV-D3`、`INV-D4`、`INV-D5`、`INV-D6`、`INV-D7` | `V-C` 的 `M-C1`–`M-C5` |
| 6 | MAJOR | 路由判定：`R-01`/`R-05` 重叠；未要求生产者 preflight / 门面 / 直接 Host 三处证明；`MT-09` 极性相反 | §7.4 的 `MX-04`（`RT-01`–`RT-11`，按 操作 × 版本/载荷 × 能力 唯一分类）+ 规则 `R4.1`–`R4.3`；三处证明点分别由 `RT-01`–`RT-03`（生产者 preflight）、`RT-05`–`RT-09`（门面 pre-dispatch 与直接 Host backstop）、`RT-10`/`RT-11`（读链 backstop）承担 | `R4.1`、`R4.2`、`R4.3` | `V-H` 的 `M-H1`、`M-H5`；`MT-09` 的极性更正见 §8.3 |
| 7 | MAJOR | 历史台账：事件类型 ID 与事件行 ID 混用；R3 变异的修复前/后结果被写成单一结果；MAIN 要求的"起草前矩阵独立复核"没有真实回执却被当作满足 | §4.1 的 `ET-01`–`ET-13` 与 §4.2 的 `EV-01`–`EV-31` 分离；`EV-19` 同时保留**修复前 16/16 exit 0（含两处变异同样 16/16）**与**修复后各 1 failed / 15 passed exit 1**及命中位置与测试文件 SHA；`EV-25`（`ET-12`）明确记录**无回执**，`SR-04` 状态为 `SV-16` | `INV-H1`、`INV-H5`、`INV-H6`、`INV-S7` | `V-E` 的 `M-E3`、`M-E4`、`M-E5` |
| 8 | MAJOR | 引用语义：168 条 `SRC-REF` 只做行数核对，未逐行落到具体事实；`SRC-REF-048` 落到 R6.3 的陈旧状态；源↔目标语义未校验 | §2.4 的 168 行逐行"落点 + 落点说明"；§2.5 的 `R2.5.1`–`R2.5.4`；`SRC-REF-048` 改落 `EV-11`（MAIN 的反向搜索审计）并写明同一断言关系与本轮再现路径 | `R2.5.1`、`R2.5.4`、`INV-S8` | `V-D` 的 `M-D4`、`M-D5`；`V-F` 的 `M-F1`–`M-F5` |
| 9 | MAJOR | v4 保留与 T-A3：T-F 的交接、原 v4 字节、四个受审变更文件及理由、当前字节重 pin 的独立复核未进入同一 DAG；T-A3 的位置悬空（`OPEN-12` 空着却已由 DAG 固定位置） | §5.2 的 `ND-35`–`ND-41`：T-F 的交接交付（`AR-35`）、`ND-36` 的交接等价复核、v4→v5 重新 pin（`ND-39`）、重新 pin 的独立复核（`ND-40`）、接受（`ND-41`）；`CF-16` 与 `T-R9` 固定 T-A3 的**唯一**位置 | `INV-D8`、`INV-D11`、`T-R9` | `V-B` 的 `M-B6`；`V-A` 的 `M-A1`；§12.2 记录 `OPEN-12` 已闭合 |
| 10 | MAJOR | 投影拒绝变异的 oracle 独立性：变异改的是权威声明本身；"合法空 stage"被当作负例 | §8.3 规则 `R8.5`（权威声明与 stage script **保持不变**，只篡改产出事实，期望"拒绝 + 零写入"）；`MT-22` 把合法空 stage 单列为**正控**；§8.4 规则 `R8.7`/`R8.8`（oracle 独立、期望不得用被测常量） | `R8.5`、`R8.6`、`R8.7` | `V-H` 的 `M-H3`、`M-H4` |
| 11 | MINOR | 交叉引用的目标与语义错误：引用了一个在本版来源集中并不存在的条目；`INV-H1`/`INV-H4` 的指向落在历史小节而不是事件规则小节；`SR-02` 的 AJV 缺口被路由到 `HD-13` 而非 `HD-09`；`T-A1` 的 `HD-09`/`HD-13` 指针错误 | 本版**不引用**该不存在条目（§2.3 的来源集只到 `SRC-P-25`）；`INV-H1`/`INV-H4` 改为指向 §4 自身的规则表；`SR-02` 的 AJV 缺口按其释放条件归 **T-B/T-H**，即 `HD-09`（`R4.6`、`MT-19`）；`MX-05` 的 `T-A1` 行不挂 `HD-13` | `RR-6`、`R4.6` | `V-F` 的 `M-F2`、`M-F3`（存在性 + 语义两查） |

**规则 R10.1（不得自签）。** 上表只是"本版用什么结构消除"与"如何判红"。
作者**不**据此宣称任何一项已闭合；闭合与否由未参与者的独立复核与 MAIN 的处置决定（`SR-13`、`NC-4`）。

---

## 11. Hold 登记（`HD-01 … HD-14`）

**规则 R11.1（不解除）。** 本文件**不解除**任何 hold，也**不放宽**任何解除条件。
下表的"解除条件"列**逐字沿用** MAIN 在 `SRC-D-07` 与 `SRC-D-11`/`SRC-D-12` 中的提法（只做指针化，不做改写）。

| hold | 来源 | 严重度 | 解除条件（沿用 MAIN 的提法） | 本版由哪个构造承载 | 状态 |
|---|---|---|---|---|---|
| `HD-01` | `SRC-D-06`（R5 的 M1） | MAJOR | M1 接缝的**交付等价**与**当前交接等价**分别取得证据 | `CF-15`、`ND-35`/`ND-36`、`SR-24`、`MT-21` | 开放 |
| `HD-02` | `SRC-D-06`（R5 的 M2） | MAJOR | 三类依赖分离 + 精确写集矩阵 + T-F 的 v4→v5 重新 pin 在全部源字节稳定后进行 | `T-R1`–`T-R10`、`MX-02`、`ND-39`/`ND-40` | 开放 |
| `HD-03` | `SRC-D-06`（R5 的 M3） | MAJOR | 能力声明与有效谓词一致；intake-only 不得声称可执行 RunPrepare | `RT-01`–`RT-04`、`CF-08`、`CF-09` | 开放 |
| `HD-04` | `SRC-D-06`（R5 的 M4） | MAJOR | 投影 = `declared ∩ stage`；空章仅在 stage 确实不含该章时省略；结果须逐字等于完整有序投影 | `CF-12`、`CF-13`、`CF-14`、`INV-P1`–`INV-P5` | 开放 |
| `HD-05` | `SRC-D-06`（R5 的 M5） | MAJOR | 第 2 章区间以样本为准（`[5237, 11884)`，6,647 帧） | `CF-05`、`MT-13` | 开放 |
| `HD-06` | `SRC-D-06`（R5 的 M6） | MAJOR | `--check` 与客户端真实消费分别取证 | `L4`（`MX-05` 的 `T-H` 行，路径待定 `OPEN-11`） | 开放 |
| `HD-07` | `SRC-D-06`（R5 的 M7） | MAJOR | 正式 owner commit + re-adoption + §6.1–§6.8 真实结果 + copy-equivalence + 五项写前检查，且**在任何 Host 写入之前** | `ND-49`、`ND-50`、`ND-51`、`MX-06`、`MX-07` | 开放 |
| `HD-08` | `SRC-D-06`（R5 的 m1） | MINOR | 复核设计须覆盖全文与写作模板，而非表层字段与 diff 子集 | §2.4 的逐行落点与 §9.5 的语义核对；`EV-11` | 开放 |
| `HD-09` | `SRC-D-32`（T-A1 窄复核的唯一 MINOR） | MINOR | 仓库内须有**可重放的正/负 validator 用例**（AJV 探针不可重放、仓库无正/负用例），由 **T-B 与 T-H** 承担 | `R4.6`、`MT-15`、`MT-19`、`MX-05` 的 `T-B`/`T-H` 行 | 开放 |
| `HD-10` | `SRC-D-11`（R6.1 MAJOR 1） | MAJOR | 复审的活体对象必须唯一 | §3 的单一登记、`RR-1`、`EV-14` | 开放 |
| `HD-11` | `SRC-D-11`（R6.1 MAJOR 2） | MAJOR | 派发门不得自指（派发前条件不得由派发后产出满足） | `INV-D10`、`INV-D11`、`D1.3` | 开放 |
| `HD-12` | `SRC-D-11`（R6.1 MINOR 1） | MINOR | 复述/重算算法须是欠定问题的确定解（可复算） | §5.4 的 T1–T7 与 §9.3 | 开放 |
| `HD-13` | `SRC-D-11`（R6.1 MINOR 2） | MINOR | 守卫 `16/16` 的表述须指明**哪一次运行**（命令、退出码、digest） | `EV-18`、`EV-19`、`SR-01` 的证据列 | 开放 |
| `HD-14` | `SRC-D-11`（R6.1 MINOR 3） | MINOR | 守卫复跑义务须指向具体责任方与触发点 | `ND-09`（MAIN 当前字节复跑门）与 `SR-01` 的更新身份 | 开放 |

**规则 R11.2（`HD-09` 的归属不得改道）。** `HD-09` 的释放条件写明由 **T-B 与 T-H** 承担，
因此本文件**不得**把它路由到 `HD-13`，也**不得**让 `T-A2` 承担该覆盖（`R4.6`）。

---

## 12. 未决事实

### 12.1 仍未决

| ID | 未决事实 | 为什么仍未决 | 谁能决 | 阻塞什么 |
|---|---|---|---|---|
| `OPEN-01` | 第 2 章的**正式**帧锚点是否取自样本的 `CF-05` 区间 | 样本给的是实测范围，正式锚点需要 MAIN 确认 | MAIN | `HD-05` 的闭合表述 |
| `OPEN-02` | 哪些路由需要**端到端**跑通（本票只承诺分层与集成证明） | 取决于正式验收范围 | MAIN | `MX-06` 的最终措辞 |
| `OPEN-03` | 浏览器消费面的取证路径 | 本计划不接触浏览器 | MAIN | `HD-06` |
| `OPEN-04` | 关闭清单的**最终措辞** | `MX-06` 是本版的提法，非 MAIN 的定稿 | MAIN | `ND-52` |
| `OPEN-05` | v4→v5 的**实际覆盖集**（77 个文件中的确切集合） | 需要重新 pin 时逐文件核对 | T-A3 lane + 复核者 | `HD-02` |
| `OPEN-06` | `T-A2` 的 owner 指派 | MAIN 尚未指派 | MAIN | `ND-14` |
| `OPEN-07` | **R8 的独立复核者** | 作者不得自签（`NC-4`） | MAIN | `SR-13`、`ND-12` |
| `OPEN-08` | 派发时的 schema / types SHA | 派发时才有 | MAIN（派发时） | `B-2` |
| `OPEN-09` | research-disabled 的既有拒绝点位置与其文案 | 本计划不改写既有文案 | MAIN | `RT-08` 的断言位置 |
| `OPEN-10` | membership 的任何变更 | 需要新的 MAIN 裁决 | MAIN | `CF-01`、`INV-S8` |
| `OPEN-11` | `L4` 端到端消费测试的**路径** | 本计划不臆造路径（`R4.5`） | MAIN / T-H | `HD-06`、`MX-05` |
| `OPEN-13` | 共享树中他人 WIP 的归属 | 不可由本 lane 判定 | 各 lane | 票面基线（`D5.1`） |
| `OPEN-15` | **起草前矩阵独立复核的回执**（`EV-25`：要求存在、回执不存在） | MAIN 尚未补齐或豁免 | MAIN | **`ND-13` 当前不可满足**（`AR-10` 不存在） |
| `OPEN-16` | copy-equivalence 的裁定：受保护副本等价 **vs** 明确放行的同库运行（含维护窗口） | `EV-28` 指出没有完全只读的运行能满足 §6 | MAIN | `EXT-HW-2`、`ND-49`、`HD-07` |
| `OPEN-17` | M1 接缝的**当前交接等价**（`SR-24`） | 交付与当前交接是两件事（`CF-15`） | MAIN + T-F | `HD-01` |
| `OPEN-18` | 正式验收项目的**样本与权威**（谁的项目、用哪个库、谁是 owner） | `EV-28` 要求先定样本与权威 | MAIN | `ND-50`、`HD-07` |
| `OPEN-19` | `T-H` 集成 L6 的 owner 与运行环境 | 本版把它放给 T-H，但环境未定 | MAIN | `ND-45` |

### 12.2 本版已闭合的原未决事实（**不是**开放项）

| 原 ID | 结论 | 承载构造 |
|---|---|---|
| `OPEN-12`（v4→v5 的位置） | **已定**：T-A3 的重新生成与重新 pin **只在 `ND-39`** 执行，即 T-F 被接受之后；其后为 `ND-40` 复核与 `ND-41` 接受 | `T-R9`、`CF-16`、`ND-39`–`ND-41` |
| `OPEN-14`（每票是否需要独立复核） | **已定**：需要。§5.2 为每一张票建立了 `REVIEW` 节点（`ND-03`、`ND-05`、`ND-08`、`ND-17`、`ND-21`、`ND-25`、`ND-29`、`ND-33`、`ND-37`、`ND-40`、`ND-46`），并由 `T-R8` 要求复核者未参与该票实现 | `INV-D10`、`T-R8`、`B-8` |
| `OPEN-11` 的前半（`L4` 是否属于本票） | **已定**：属于 `T-H`；但**路径仍待定**（见 §12.1） | `MX-05` 的 `T-H` 行 |

---

## 13. 作者回执

### 13.1 实际执行的只读命令

| RC | 目的 | 命令 | 退出码 | 关键输出 |
|---|---|---|---|---|
| `RC-01` | 取写作起点 HEAD | `git rev-parse HEAD` | 0 | `fe665c32c491d2acc526fa4f05d334e58e436841` |
| `RC-02` | 取分支 | `git rev-parse --abbrev-ref HEAD` | 0 | `agent-driven/main-a-integration` |
| `RC-03` | 取共享树 dirty 快照计数 | `git status --porcelain=v1 \| wc -l` | 0 | `449` |
| `RC-04` | 活文档 `SRC-D-03` 的摘要 | `sha256sum MAIN_COORDINATION_NOTES.md` | 0 | 写作期间两次：`b7b77a4b1146…` → `53912dc0ef93…`（§13.4） |
| `RC-05` | 读 `SRC-D-03` 的最新小节 | `grep -n "^## \|^# " MAIN_COORDINATION_NOTES.md \| tail -15`；`tail -40 MAIN_COORDINATION_NOTES.md` | 0 | 最新小节为 §105（NL-014 人验入口维持草稿）；§104 的 R8 修订门措辞与本文件一致 |
| `RC-06` | 逐行提取 `SRC-D-22` 的 168 条引用行 | 只读解析 `SRC-D-22` 的处置表，输出 `id / 行号 / 分类 / 摘要 / 源行文本` | 0 | 168 行，分类计数见 §2.5 |
| `RC-07` | 校验 §2.2 / §2.3 的全部 digest | `python3 /tmp/r8gen/verify_digests.py`（仓库外脚本，只读） | 0 | `SRC-D` 49 行：0 缺失、0 不符（`SRC-D-03` 的摘要按 §13.4 取写作后期的值 `53912dc0ef93…`）；`SRC-P` 25 行：0 缺失、0 不符 |
| `RC-08` | 结构自检（见 §13.1.1） | `python3 /tmp/r8gen/selfcheck.py`（仓库外脚本，只读） | 0 | 见 §13.1.1 的逐项计数 |
| `RC-09` | 取 Orca 收件 | `orca-ide orchestration check --terminal term_f84c529d5419dfc8c51b5e849397fec7` | 0 | 收到 1 条（`msg_b867d7c3ca5a`，NL-013 R8 进度检查点） |
| `RC-10` | 读取 R7 最终字节独审的原始输出 | `orca-ide terminal read --terminal term_4d1133b4-39e0-441f-8ec3-d21abd15dafe` | 0 | 11 项发现（BLOCKER 2 / MAJOR 8 / MINOR 1），与 `SRC-D-03` §104 一致 |

**作者另外以只读方式读取了**：`SRC-D-01`（§20）、`SRC-D-02`（C-1/C-2/C-3）、`SRC-D-03` §94–§105、
`SRC-D-04`、`SRC-D-06`、`SRC-D-07`、`SRC-D-11`、`SRC-D-12`、`SRC-D-13`、`SRC-D-14`、`SRC-D-15`、
`SRC-D-19`、`SRC-D-20`、`SRC-D-21`、`SRC-D-22`、`SRC-D-23`、`SRC-D-24`、`SRC-D-30`、`SRC-D-31`、
`SRC-D-32`、`SRC-D-33`、`SRC-D-41`、`SRC-D-42`、`SRC-D-43`、以及 `SRC-D-37` 的 §9.3 与 §9.5。

#### 13.1.1 结构自检的逐项结果

作者在仓库外运行了一个**只读**的结构自检脚本（脚本在仓库外，不进写集），逐项检查本文件自身：

| 检查 | 结果 |
|---|---|
| `ND` 节点数 / 边数（`ED`+`EF`+停止边） | 52 / 110（52 + 52 + 6） |
| 每条边的 λ 严格增 | 全部满足（最小差 1） |
| 每节点的唯一 `ED` 后继 | 全部满足（无孤立、无双出） |
| 全边集可达节点数 | 60 / 60 |
| 成功路径数 / 失败路径数 | 1 / 52 |
| §3.2 登记行数 | 33（`SR-01`–`SR-33`，编号连续） |
| §3.2 登记行的"唯一权威 / 唯一来源 / 更新身份"各恰一个 | 全部满足 |
| 43 个段落 ID 的出现处数 | 1（仅 §6.1） |
| §2.4 的行数 / 有落点或省略理由的行数 | 168 / 168 |
| 落点指向未定义 ID 的行数 | 0 |
| 跨章节引用的 ID 中不存在于本文件的 | 0 |

### 13.2 明确未执行的动作

`NC-1` … `NC-8` 见 §1.3；具体到命令层面：本轮**没有**执行任何测试、build、typecheck、lint、
Host 启动、浏览器、provider、媒体处理、GPU 任务、渲染或任何写操作（除本文件一个路径）。
`RC-01` … `RC-10` 全部为只读命令。

### 13.3 字节自证

**前缀 SHA-256 自证。** 下表给出本文件**在 §13.3 之前的前缀字节**的 SHA-256；
复核者可用 `head -c <字节数> <文件> | sha256sum` 重算并比对。
若前缀被改动，自证立即失效（这是 `V-G` 的 `M-G1`）。

| 项 | 值 |
|---|---|
| 前缀截止位置 | §13.3 表格之前（本节的标题行之前） |
| 前缀字节数 | 157614 |
| 前缀 SHA-256 | e31e8762957c02539930ed6291b971d23878323aa1fa1c4fdcbb8b86a26bfc3b |

**完整文件 SHA-256** 由交还消息报告（作者在写出后重算一次）。

### 13.4 漂移与时效

- `SRC-D-03`（`MAIN_COORDINATION_NOTES.md`）在作者写作期间**追加了内容**：作者第一次读到 §104 时摘要为
  `b7b77a4b1146…`，写作后期重读已含 §105，摘要为 `53912dc0ef93…`。§2.2 记录的是**作者写作时**的摘要。
  按规则 `R2.4`，复核者重算时若摘要不同，应理解为"该文档已追加"，并据新内容核对本文件引用的小节；
  但凡以 `SRC-D-03` 为唯一权威的行（`SR-01`、`SR-14`、`SR-15`、`SR-16`、`SR-17`、`SR-23`、`SR-24`、
  `SR-25`、`SR-26`、`SR-27`、`SR-28`、`EV-01`、`EV-02`、`EV-03`、`EV-04`、`EV-11`、`EV-13`、
  `EV-18`、`EV-22`、`EV-23`、`EV-24`、`EV-27`），摘要不符时**必须回到 MAIN 取新的处置**。
- §105 的内容（NL-014 人验入口维持草稿）与本文件的写集不冲突：本文件**只新增一个 markdown**，
  **不**触碰 `HUMAN_REVIEW_ENTRY_DRAFT.html` 或任何既有证据文件。
- 共享工作树在本轮仍在被其它 lane 修改；本文件对 `SRC-P` 的 digest 是**写作时**的值。
  任何票在派发时必须**重钉**（`B-4`），并按规则 `D5.1` 处理漂移。

### 13.5 交还与后续

按 MAIN §103 的协同门序：作者显式完成并报告**完整 SHA-256** → MAIN 独立复算该 SHA 并确认作者终端已结束
→ 复核票**绑定该 SHA** → 复核在开始与结束**分别**重算候选 SHA；任一时点不一致即标记 `STALE_CANDIDATE`，不得签字。

**本文件的后续门（规范性顺序见 §5.2）：** `ND-11`（本文件，已完成）→ `ND-12`（R8 独立复核，
复核者待指派，`OPEN-07`）→ `ND-13`（MAIN 裁定；**其前置 `AR-10` 当前不存在**，`OPEN-15`）
→ `ND-14`（T-A2 派发）…… 在 `ND-13` 被满足之前，**T-A2 不被授权**，`SR-05` 保持 `SV-03`。

**本文件不作、也不得被读作**：B2 / NL-013 / NL-014 / V1 的任何结论（`SR-11` 保持 `SV-05`）、
Host 写入的授权（`SR-09` 保持 `SV-04`）、任何 hold 的解除（`SR-18` 保持 `SV-14`）、
以及本文件自身的独立复核（`SR-13` 保持 `SV-15`）。
