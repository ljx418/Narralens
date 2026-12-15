# NL-011 · A-2 实根 R4 与 Route B 离线入口 · 独立复核 R1（未参与者）

- 任务：Orca Task `task_982cbd4ade06`（Dispatch `ctx_5cce64da5e04`）· 独立复核席
- **参与声明**：本席**未参与**第四窗口的实施（A-1/A-2 的执行、实根记录、Route B 入口与 A-3 草案均由实施席/MAIN 产出）。本席此前只做过 R1/R2 独审、G-02 技术裁定、窗口/回放增量独审与 R4 修订独审。**无冲突。**
- 复核时 **HEAD = `700194d0106f82b5f2b23c73b66be4c2e6bd9de4`**（窗口期树 `7bd57a46d6c977e9fc3215370f69129531216221`，二者**仅 docs 不同**，`src/tests/contracts/tools/fixtures/docs/execution` 的 diff 为空）。
- 只读范围：本项目、同轮 ISO 与 EVID、`/tmp/nl-v2-1545/win4`、上一轮入口的差异。**未做全盘 find**；未运行任何脚本/PLAN/Host/浏览器探针；未写库、未改仓、未联网、未改 EVID/ISO、未清理原终端；未签 A-4 及后续授权；未提交。

---

## 0. 两项独立判定

| # | 判定对象 | 结论 |
|---|---|---|
| **一** | **第四窗口 A-2 实根 → 能否交 MAIN 进入 A-3** | **PASS（可交 MAIN）** —— 252 条证据与 11 条钉 0 漂移；三根 83/56/66 全部命中且 **CAND/PREP 来源差异 0**；G-05-final 为字节闭包；35 组三联 exit 全 0；资源在限内；窗口在 N-GATE 处正确停止。**遗留 5 项（L-1…L-5）**。 |
| **二** | **Route B 离线入口 + PLAN_MAPPING → A-3 能否签发** | **PASS（可由 MAIN 逐 ID 签发）** —— 入口相对第三轮**仅改一行文档名**，逻辑未变；A-3 草案的 12 条钉 0 漂移，且其 conditions 已把 D-5 写成**窗口内首步**条件而非签发前置。附条件 D-1…D-5。 |

两项互不依赖；第二项的未覆盖项（真实 U1 文本、真实驱动输出、D-5 实采）属窗口内采证，不是签发门槛。

---

## 1. 实审范围与审核 SHA

| 件 | 任务给定 SHA | 实测 | 判定 |
|---|---|---|---|
| `docs/process/V2_NL011_A2_REAL_ROOTS_R4.json` | `65e41e5b679bfb513cf389ad511ad6020450ef6b1e826ef551bcff30ca6a5103` | **一致** | ✓ |
| `/tmp/nl-v2-1545/win4/draft3.json`（A-3 草案，**未签发**） | `04f47cb4a71db12a1ad2c8e608abc6b4c041f43479c1cd21df34bff45a73fbfa` | **一致** | ✓ |

另读并关联：`V2_NL011_A1_AUTH_R4.json`、`V2_NL011_A1_RECEIPT_R4.json`、`V2_NL011_A2_AUTH_R4.md`、`V2_NL011_REPLAY_REVIEW.md`（`b5cdaaa5…`）、`V2_NL011_REPLAY_DELTA.md`（`2bab4494…`）、`V2_NL011_WINDOW_REVIEW.md`（`89c02c05…`）、`V2_NL011_WINDOW_DELTA.md`（`ba31adbe…`）、`V2_NL011_MAIN_FREEZE_R2.json`（`c72af5bc…`）、`V2_NL011_ENV_REVIEW_R4.md`（`4e8cb63f…`，与本席的 `/tmp/nl-v2-1545/r4-review.md` **逐字节相同**）及原 R2 包（R2 合同 `22b8144f…`、R2 对照 `6e0dcb5d…`、仓内 PLAN_MAPPING `c871a847…`）。

**第四窗口身份**：EVID `/home/administrator/.local/state/nl011-a1-20261215-1830`、ISO `/tmp/nl011-iso-20261215-1830`、候选 `nl011-v2-candidate-513bbfab83c0f4ed`、终端 `term_de8e8d44-1b4c-4bfd-8709-8f7289f8bc7c` ⇒ 与前三轮（1641/1717/1737）**完全不同**，未复用任何旧根。

---

## 2. 第一项 · 第四窗口 A-2 实根

### 2.1 真实 C/N/T/SRC 三联

| 项 | 实测 | 判定 |
|---|---|---|
| 封存证据 | `A2_REAL_ROOTS_R4.json` 的 **252** 条 evidence：逐条重算 ⇒ **缺失 0、漂移 0** | ✓ |
| 钉 | **11** 条 pins ⇒ **漂移 0**（含 R4 的 A1_AUTH/A1_RECEIPT/A2_AUTH 与 sheet/manifest/closure/preparation/candidate/capture/两库） | ✓ |
| 步骤三联 | `EVID/steps/` 共 **35** 个 ID（`SRC-00-pre`、`SRC-00`、`C-0a…C-6c`、`N-01…N-09`、`N-11`、`N-13`、`SRC-01`、`SRC-02`、`N-GATE`、`W-1/2/3/5`）**全部 exit = 0** | ✓ |
| 环境采集 | **44** 组三联 = ENV-01…**ENV-22** + T-01…T-21 + T-22；`T-22.stdout` 与 `T-03.stdout` **逐字节相同** ✓ | ✓ |
| ENV-22 的语义 | `ENV-22.stdout` 为空、`exit = 1`、`stderr` 为 0 字节 ⇒ PLAYWRIGHT_BROWSERS_PATH 在 A-1 窗口**未设置**，且"未设"与"失败"未被混同 ✓ | ✓ |
| N-GATE | 观察记录 `verdict: N_GATE_PASS`；`stopped: "N-GATE success: the window stops here (no PLAN-BASE, no A-3)"` ⇒ **未越界进入 A-3** ✓ | ✓ |

### 2.2 真实路径及内容、G-05-final、CAND/PREP 来源差异

| 项 | 实测 | 判定 |
|---|---|---|
| 三根 | 对冻结 R2 合同逐条复算：checkout **83/83**、cand **56/56**、prep **66/66**（缺失 0、摘要失配 0） | ✓ |
| **来源差异** | 56 条 cand 路径与 66 条 prep 路径**逐条与 checkout 同路径字节完全相同** ⇒ **差异 0** | ✓ |
| sheet | `source_pin`：`base_root=<ISO>/cand`、`closure_root=<ISO>/prep/repo`、`candidate_id` 与实根记录一致；`manifest_path`/`closure_manifest_path` 指向本轮 PREP 的真实文件且**摘要相符**；`independently_frozen=false`、`frozen_by=null`（**冻结前的正确状态**） | ✓ |
| 两库 | `cand/runtime/host.sqlite` == `prep/runtime/host.sqlite` == `candidate.json.ledger.sha256` = `803acdeffd4f27d1…`，**三方同字节** | ✓ |
| 依赖清单 | `preparation.json` 与 `candidate.json` 的 `link_inventory_sha256` **相同** | ✓ |
| 轮次特异性 | manifest 摘要 `f9bc58dc…` 与第三轮**相同**，closure 摘要 `a3b201a6…` 与第三轮**不同** ⇒ closure 由本轮 prepare 生成、必须逐轮钉（记录已钉） | ✓（记录） |

### 2.3 实际 A-1 来源（区分）

- 本 A-2 用的是**同窗第四窗口的 A-1**：`V2_NL011_A1_AUTH_R4.json` 的顶层 `evid` 与 `paths.EVID` **同址**（`…/nl011-a1-20261215-1830`，目录存在）✓；A1_RECEIPT_R4（terminal `term_de8e8d44…`、window `169d6ea7…`、**159** 项证据）的 159 项**全部落在 A-2 实根清单内且摘要一致（159/159、0 不符）** ✓ ⇒ 不是前三轮（1641/1717/1737）的观察。
- 环境白名单的修订方式：`win4/a1r4.py:39-40` 在**运行时**对从 R7 抽取的函数文本做字符串替换（`NARRALENS_MEDIA_CAPACITY)` → `NARRALENS_MEDIA_CAPACITY|PLAYWRIGHT_BROWSERS_PATH)` 并插入第 22 条 ENV 命令 ⇒ **R7 原件逐字节未动**、白名单**只增一个名字**、其余仍 `return 64` ⇒ 我上一轮的 C-2 条件在实现层成立 ✓。

### 2.4 资源与停止

| 项 | 实测 | 限 | 判定 |
|---|---|---|---|
| watch 峰值 RSS | 353,636,352（≈337 MiB），28 次采样 | 2 GiB | ✓ |
| watch 峰值隔离子树 | 611,117,006（≈583 MiB） | 3 GiB | ✓ |
| 可用盘 | 9,593,376,768 B（≈8.9 GiB） | ≥3 GiB | ✓ |
| 可用内存含交换 | 13,281,804,288 B（≈12.4 GiB） | ≥4 GiB | ✓ |
| CPU / 时限 | `cpu_affinity [0,1]`、budget 1800 s | 2 核 / 1800 s | ✓ |
| gitlink / vendor | `gitlink == vendor_head == e70d9d93…`，vendor_root 路径存在 ✓ | — | ✓ |
| 停止 | N-GATE 后停；未生成 PLAN-BASE | — | ✓ |

### 2.5 第一项结论与遗留

**第四窗口 A-2 实根可交 MAIN 进入 A-3。** 遗留项：

- **L-1（硬前置）**：`C-1`、`C-3`、`C-5a`、`C-5b` 的 **stderr 各为两行 node:sqlite 警告**（170 字节，除 PID 外逐字节相同）。外层控制流只判 rc 与 exit 文件、不判 stderr ⇒ 按设计通过；但 U1 要求 stderr **恰一行** ⇒ **PLAN 前必须完成警告分流**（D-2/D-3）。与第三窗口同一现象，未被掩盖。
- **L-2**：`tool.version` 仍 OPEN；代理身份判断的边界（零摘要/非法版本/换路径仍 BOUND）未变；真实物化记录与 `renderer-identity.json` 尚不存在 ⇒ 不构成 H5 通过。
- **L-3**：冻结本身未做（`independently_frozen=false`）；F2-03 的 7 份历史回执仍不在树内，须由 MAIN 按迁移备份与 R8 更正值独立对账。
- **L-4**：依赖闭包只到 `link_inventory` 摘要相同；逐文件依赖目录的 device:inode 与 inventory 对账未做。
- **L-5（窗期）**：窗口期树 `7bd57a46…`，现 HEAD `700194d0…`，差异**仅 docs**（产品与执行树未变，三根仍命中）⇒ A-3 签发须**显式钉住树**。

---

## 3. 第二项 · Route B 离线入口 + PLAN_MAPPING → A-3 能否签发

### 3.1 入口相对第三轮的差异

`win4/route3/a3entry.py`（`cb10cd13…`）与 `route3/a3entry.py`（`a30b6ddc…`）逐行 diff **仅一行**：

```
-   source drift    the pins of V2_NL011_A2_REAL_ROOTS.json must still hold
+   source drift    the pins of V2_NL011_A2_REAL_ROOTS_R4.json must still hold
```

⇒ **仅文档名变化，逻辑逐字节未变** ⇒ 上一轮已核的机制（27 步完整指令、前序与每 ID 预期退出码、预期拒绝 exit 2 与两处判据同改、静态闭包三名字/必含 pinned/N 计数/CRLF 不归一、D-1…D-4、恢复路径与子进程边界）**继续成立**，无需重复离线复审。

### 3.2 A-3 草案（`draft3.json`，**未签发**）

| 项 | 实测 | 判定 |
|---|---|---|
| 状态 | `stage: "DRAFT"`，无签发字段 ⇒ **未签发** | ✓ |
| ids / writes | **27** 个 ID（与第三轮同序）/ **11** 项写集 | ✓ |
| pins | **12** 条逐条复算 ⇒ **漂移 0**（含 R7 原件、R2 对照、仓内 PLAN_MAPPING、实根与 A-1 授权，以及 win4 的 `main-budget.py`/`one3.py`/`slot-proof.py`/`a3-pre.py`/`a3entry.py`/`shared.py`/`rows.py`；`shared.py` 与 `rows.py` 的摘要与第三轮**相同** ⇒ 未变） | ✓ |
| conditions | "先验 **PLAN-BASE 的 D-5、U1 及 19 行**，再逐个备份"；"每次 -2 只准 rc=2 和对应 closure 静态拒绝"；"**-4 及 FINAL 必须逐行回归基线**"；"M-E-1 前和 M-E-3 后 shared.py 两次摘要必须相同才能进入 M-E-4"；"PLAN 不创建 PREP/evidence/v2-materialize" | ✓ **D-5 被写成窗口内首步条件，不是签发前置**（正是我上一轮的 A-2 要求） |
| resource / stop | 与第三窗口同口径（2 核、1800 s、RSS 2 GiB、ISO 3 GiB、盘 ≥3 GiB、内存含交换 ≥4 GiB、不用 GPU、异常即停并保全现场） | ✓ |
| 绑定的根 | `a` → `V2_NL011_A1_AUTH_R4.json`、`roots` → `V2_NL011_A2_REAL_ROOTS_R4.json`；`win4/a3-pre.py` 以**入口自身代码**跑 `verify_pins/verify_tool_lock/verify_target` 并核对 shell/terminal/ticks | ✓ |

### 3.3 PLAN_MAPPING 的处置与我的旧条件

| 条件 | R4 状态 | 判定 |
|---|---|---|
| **A-1** 表↔代码对账须在**仓内表**上跑 | 仓内表摘要 `c871a847…` **与上轮一致**；`win4/route3/` 内**没有** PLAN_MAPPING 副本 ⇒ 结构上只剩仓内表一个权威；入口逻辑未变 ⇒ 对账**因不变而继续有效**（重跑仍属加固） | ✓（以不变性成立） |
| **A-2** D-5 属窗口内首步采证 | 草案 conditions 明写"先验 PLAN-BASE 的 D-5、U1 及 19 行" | ✓ 已采纳 |
| **A-3** 共享树以前后快照为据 | 草案 conditions 明写"M-E-1 前和 M-E-3 后 shared.py 两次摘要必须相同才能进入 M-E-4" | ✓ 已采纳 |
| **A-4** 真实 U1 文本待窗口内采证 | 同 A-2（PLAN-BASE 的 U1 与 19 行先验） | ✓ 已采纳 |
| **A-5** 资源/停止/窗期另核 | 草案的 resource/stop 字段 + `checkout_head` | ✓ 已采纳 |

### 3.4 第二项结论与条件

**A-3 可以由 MAIN 逐 ID 签发**（每次一个 ID、绑定 A-1 授权与 R4 实根摘要、写明 EVID/ISO/PREP、排除清单与 stop 条件）。条件：

- **D-1**：草案须由 MAIN **逐 ID 签发**（当前 `draft3.json` 为 DRAFT、未签发）；每个 ID 的前置仍是"前一步 exit 等于该 ID 自己的预期"。
- **D-2**：**D-5 是窗口内首步（PLAN-BASE）的采证条件**，不得写成签发前置（否则循环）。
- **D-3**：共享树写集只能靠 M-E-1 前 / M-E-3 后的两次 `shared.py` 快照证明，且**只证明两点间无可见净变化**；B-E/M-E-3 只证明隔离目录。
- **D-4**：真实 U1 文本（stdout 恰一条 execute FAIL、stderr 恰一行）与真实驱动输出**只能**在窗口内采证；离线模拟不是证据。
- **D-5**：A-3 的签发须**显式钉住树**（窗口期 `7bd57a46…`；现 HEAD `700194d0…` 仅 docs 不同 ⇒ 产品字节未漂移，但钉住是必要的）。

**与 R4 修订独审的关系**：该修订的四项写集（`projects-tasks`、`projects-preview-workspaces`、`projects-preview-objects`、那一个 `host.sqlite.pre-personal-v1-<uuid>.sqlite`）属 **A-5/E-1 的写集**，**不是 A-3 的写集**（A-3 不启 Host）⇒ 不阻塞 A-3 的签发，但必须在 E-1 的授权里先列明。

---

## 4. 具体反例

| # | 反例假设 | 求证 | 裁定 |
|---|---|---|---|
| **RR4-1** | 实根清单可被事后补写 | 252 条 evidence + 11 条 pins 逐条重算 ⇒ 0 漂移 0 缺失；A-1 回执的 159 项与之交叉一致（159/159） | **不成立** |
| **RR4-2** | 候选/PREP 与来源有漂移 | 56/56、66/66 命中合同，且逐条与 checkout 同路径字节相同 ⇒ 来源差异 0 | **不成立** |
| **RR4-3** | A-2 用了别的窗口的 A-1 | 授权/回执/实根三者的 EVID 同为 `…-1830`；回执 159 项全在实根清单内且摘要一致 | **不成立** |
| **RR4-4** | 窗口在 N-GATE 后越界 | `stopped: "…no PLAN-BASE, no A-3"`；无 PLAN-BASE 三联 | **不成立** |
| **RR4-5** | ENV-22 的"未设"被当成失败 | ENV-22 空 stdout + exit 1 + 空 stderr，且捕获层仍在 A-1 的只读范围 | **不成立**；ENV-22 反映的是"该变量在 A-1 未设"，由 E-1 授权显式注入 |
| **RR4-6** | 入口逻辑被改过 | 与第三轮仅一行文档名差异 | **不成立** |
| **RR4-7** | A-3 草案已被签发 | `stage: "DRAFT"`，无签发字段 | **不成立** |
| **RR4-8** | 草案的钉有漂移 | 12/12 一致 | **不成立** |
| **RR4-9** | C 链 stderr 的警告意味着步骤失败 | 四步 exit 全 0、字节内容是已知警告 ⇒ 属设计（外层不判 stderr）；但**下游以 stderr 为判据者不可复用** ⇒ 记为 L-1 | **部分成立**（边界，非缺陷） |
| **RR4-10** | 表↔代码对账已在新副本上重跑 | `win4/route3/` 无 PLAN_MAPPING 副本 ⇒ 未重跑；因表与逻辑均未变，对账**继续有效** | **部分成立**（以不变性成立） |
| **RR4-11** | 本席与实施冲突 | 本席只做独审/裁定 | **不成立** |

---

## 5. 未运行 / 未做

未运行任何脚本、PLAN、Host、浏览器探针；未写库、未改仓、未联网、未改 EVID/ISO、未清理原终端；未签 A-3/A-4/A-5/H5 或任何运行授权；未复核 MAIN 的 F-2 对账；未以首轮或前轮材料补证本轮。

---

## 6. 结论

1. **第一项 · 第四窗口 A-2 实根可交 MAIN 进入 A-3：PASS。** 封存字节 0 漂移；三根 83/56/66 全命中且来源差异 0；G-05-final 是字节闭包（两库与候选 ledger 三方同值 `803acdef…`）；35 组三联 exit 全 0；ENV **22** 项与 T-22（与 T-03 逐字节相同）齐备，且白名单只增一个名字、R7 未动；资源在限内、峰值已落盘；窗口在 N-GATE 正确停止。**遗留 L-1…L-5**，其中 **L-1（PLAN 前必须警告分流）是 A-3 的执行前必要条件**，L-5 要求签发时钉住树。
2. **第二项 · A-3 可由 MAIN 逐 ID 签发：PASS（附 D-1…D-5）。** 入口相对第三轮**仅文档名变化**；草案 12 条钉 0 漂移、27 个 ID、11 项写集，其 conditions 已把 D-5 写成窗口内首步条件、把共享树快照与逐行回归写成硬条件。**D-1…D-5** 随交接登记；R4 修订的四项写集属 A-5/E-1，不阻塞 A-3。

**本件不签 NL-011 readiness、不签 A-3/A-4/A-5/H5、不签任何阶段 PASS、不代签运行授权；不把离线替身或模拟 stdout 当作真实执行结论；不把首轮或前轮的失败材料用来补证本轮。**
