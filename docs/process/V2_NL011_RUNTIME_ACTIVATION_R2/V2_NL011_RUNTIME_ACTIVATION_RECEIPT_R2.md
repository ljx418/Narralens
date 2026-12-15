# NL-011 · V2 单树激活 R2 · 实施与证据回执

任务：`task_4e5192fdfde9`（dispatch `ctx_6063082a5f86`）· 2026-12-15 · **ClaudeCode A · 唯一实施席**。

**状态：候选实施件 / 证据回执，不是验收结论、不是冻结、不是运行授权。**
本件**不签**任何阶段 PASS、**不自签**独立外审、**不改动** R1 的任何既有件、**不改动**产品源码。

---

## 0. 结论摘要

1. **单树离线入口已就位**：本目录内自带入口、门、根清单合同、模板、验证器、包校验器与**账本消费者**，
   全部按精确文件名从**同目录**加载；**真实仓库根**实测 `SRC-00` **83/83 行 + 50/50 边**通过（exit 0）。
2. **F-1 已按 MAIN 指定摘要修复**：checkout 根只有 **2 行**摘要按 MAIN 指定值更新，其余 **81 行逐字节沿用 R1**，
   56/66 两个子集与 50 条关系**逐字节不变**。**未按当前树给任何行重签**。
3. **F-3 已从两侧封死**：入口自身字节由**执行前的包校验**（预置受审摘要）、**门在回答前的文件核对**、
   **运行入口在绑定行里申报自己的摘要**三条路绑定；**替换入口必须被拒绝**（实测 exit 1 / exit 3）。
4. **F-4 已消除命令双源**：合同里**删掉了** `commands` 副本，`steps[]` 是唯一命令载体；模板**不再复述任何命令行**。
5. **MAIN 两轮复核提的四个问题已在本包内修掉**（账本不实际拦截 / 入口与受审文件未对应 / 旧 `.exit` 0 覆盖 /
   binding 测试路径）：
   ① 账本**真的**按 `steps[].guard.requires` 链式停止，失败码**不被 echo 掩盖**，消费者进程退出码 = 首个失败步的码；
   ② 消费者把 `ENTRY_FILE` / `GATE_FILE` / `PACKAGE_CHECKER` 限定为**受审包的精确文件名**且必须在 `$PACKAGE_DIR` 内；
   ③ `guard_ok` **先看本轮 `FAILED_RC`**，且证据根必须是**本轮新建的空目录**（R7 的规则），旧的同名 `.exit` 0 不能顶替；
   ④ binding 测试里 MAIN 冻结清单的路径改为 `../V2_NL011_MAIN_FREEZE_R1.json`。
6. **待 MAIN**：下发 R2 的冻结清单（`$REVIEWED_LIST`），否则 `SRC-00-pre` 没有权威输入。**本件不自签冻结**。

---

## 1. 基线与实际 HEAD

| 项 | 实测值 |
| --- | --- |
| `git rev-parse HEAD` | `70ce08f4813c99de35507d5f67a0a0d8d409d644` |
| 与任务给定基线 | **一致**（任务给定 70ce08f） |
| `0ed3851..70ce08f` 的改动 | **只改 `docs/`**（11 个文件，全部是文档/清单）⇒ **产品源码与 0ed3851 相同** |
| 产品源码目录（`src/`、`tests/`、`tools/`、`contracts/`） | 本轮**零改动**（只读核对） |

### 1.1 先校验旧冻结清单（建包之前）

| 清单 | 结果 |
| --- | --- |
| `docs/process/V2_NL011_MAIN_FREEZE_R1.json`（21 件） | **21/21 一致**，0 失配、0 缺失 |
| 其 `original_manifest_sha256` | 与 `V2_NL011_RUNTIME_WIRING_FREEZE_R1.sha256` 的实测摘要**一致** |
| 旧冻结清单 15 件（**单树路径重映射后**：`Narralens-agents/main-integration/` → `Narralens/`，基准为工作区根） | **15/15 一致**，**0 字节变化** |
| 旧冻结清单 15 件（**原样**逐字自检，工作区根） | **10 OK / 5 FAILED，exit 1** —— 即独审 R1 的 F-2；R1 文件**逐字节不动**，R2 只记录重映射与实测 |

---

## 2. 本包交付物（逐项 SHA-256）

目录：`docs/process/V2_NL011_RUNTIME_ACTIVATION_R2/`（Windows：`C:\workSpace\videoWorkLine\Narralens\docs\process\V2_NL011_RUNTIME_ACTIVATION_R2\`）

| # | 文件 | SHA-256 | 字节 | 性质 |
| --- | --- | --- | ---: | --- |
| 1 | `SOURCE_LOCK_ROOT_CONTRACT_R2.json` | `22b8144f73d51e9acf105576184d38c9cdb11689ba0590370e08af6176df9f18` | 86 334 | 每根预期子集合同（83/56/66） |
| 2 | `SOURCE_LOCK_TEMPLATE_R2.json` | `44f8f7345964c6e4fdbb5f3df3bb8c4e15ffe7c6e5a16b8af7c336343c72c411` | 4 973 | 绑定模板（**无任何命令行**） |
| 3 | `V2_NL011_RUNTIME_ACTIVATION_CONTRACT_R2.json` | `91cb830558a2f80d2973aa50f2917bbeeceea6ea476fdd6eb6e5f58066bf1b6a` | 32 546 | 激活合同 R2（`steps[]` = 唯一命令载体） |
| 4 | `source_check_entry.v3.mjs` | `6e9d8e9de91d64021bb22fe6c4769a2b09f024077d0314b6d2bb6b641bc79d00` | 7 879 | 单树入口 |
| 5 | `n_branch_gate.v4.mjs` | `de7b94a8a4b510eba3f92608b2907c342fddfe1f02b11bc76612b5acca4fc1f6` | 12 430 | N 分支门（**先核对入口文件字节**） |
| 6 | `verify_source_lock.v2.mjs` | `e1739496b56f3a8d01ded411c57c235265546b72d90b7cb879fc58b8ee9b4956` | 15 656 | 每根验证器（**逐字节复用冻结件**） |
| 7 | `verify_activation_package.v1.mjs` | `4a30b3e792a19d248613cae3eab70c58acfa3cce498c39b5a573fd95181b1e16` | 6 067 | 执行前包校验（对照**预置受审摘要**） |
| 8 | `activation_ledger_consumer.mjs` | `0fb95e0b7950f2646e960887ccd77862202e541d19adb3534214df5e475c14dc` | 11 679 | **账本消费者**（链式停止 + 退出码传递） |
| 9 | `V2_NL011_RUNTIME_ACTIVATION_R2_CANDIDATE.json` | `7d1d22af5fa3753414a795eecfb63a2074f5e81ba3d6fda48cf8789c5f650e7f` | — | 机读候选清单（**不是冻结**） |
| 10 | `n_branch_gate.v4.test.mjs` | `5c5f0e72867217af18e9fa716559345cf2e9fcf37cdbe11bd5fa82b462a33c12` | 12 508 | 门单测（14 场景） |
| 11 | `activation_package_binding.test.mjs` | `e2adea7c914f82704cdcb7cfa48a233afdf88f86c6612a0557b57dca648ee863` | 15 985 | 绑定/口径单测（15 场景） |
| 12 | `activation_ledger_integration_r2.test.mjs` | `2d092fd6d544e2bb94fd10c500765af3b25c1b2488046fc5485eaea99154bb98` | 12 508 | 账本集成（9 场景） |
| 13 | `V2_NL011_RUNTIME_ACTIVATION_RECEIPT_R2.md` | 本文件（自引用，不能内含自身摘要） | — | 回执 |

**依赖关系（无环）**：根清单合同 → 模板 → 入口 → 门 → 激活合同 → 候选清单。
验证器是**逐字节复用**的冻结件（摘要与冻结清单同名件一致）。

---

## 3. 修复范围（只允许 MAIN 指定的两行）

MAIN 指定（`V2_NL011_EXECUTION_DEPENDENCIES_R1.md` §修复范围）：

| 行 | R1 合同里的摘要（was） | R2 合同里的摘要（now，MAIN 指定） | 当前树实测 |
| --- | --- | --- | --- |
| `tests/agent-driven/media/offline-guard.test.ts` | `c4abe6ae…` | `8bcd22fcd99c71528de544cc7cbcfb0f0b2b952540a09c624bdb110efe8065cd` | **一致** |
| `tests/wave2/m4a/harness.ts` | `1c97271b…` | `d5b817cf257b299ed4be790c1c639271a70e0a0081fcd030ab631e975ce80808` | **一致** |

- 其余 **81 行逐字节沿用 R1**（由 `activation_package_binding.test.mjs` 逐条断言 `R1.sha256 == R2.sha256`）。
- 56 / 66 两个子集、50 条关系、`copy_scope`、`source_only`：**逐字节不变**。
- **迁移提交核对**：`3e09f36` 只改这两行里的上游路径常量
  （`REAL_UPSTREAM` 固定绝对路径 → `${process.cwd()}/vendor/openfilm`；`REAL_UPSTREAM_PARENT` 固定绝对路径 → `process.cwd()`），
  除此之外无意外漂移（其余 81 行在 HEAD `70ce08f` 上逐字节命中）。
- **未按当前树给那 81 行重签**；R1 合同本身的字节由 MAIN 的冻结清单担保（21/21 一致）。

---

## 4. 实测结果（逐项退出码）

全部在**离线临时副本**上跑，未起 Host、未起浏览器、未用 GPU、未渲染、未下载、未写库、未做 Git 写。

### 4.1 本包的三套用例

| 用例 | 命令 | 退出码 | 结果 |
| --- | --- | ---: | --- |
| 门单测 | `node n_branch_gate.v4.test.mjs` | **0** | **14/14** 场景符合预期 |
| 绑定/口径单测 | `node activation_package_binding.test.mjs` | **0** | **15/15** 场景符合预期 |
| 账本集成 | `node activation_ledger_integration_r2.test.mjs` | **0** | **9/9** 场景符合预期 |

### 4.2 真实根上的校验（不是替身）

| 项 | 结果 |
| --- | --- |
| `verify_source_lock.v2.mjs --manifest SOURCE_LOCK_ROOT_CONTRACT_R2.json --template SOURCE_LOCK_TEMPLATE_R2.json --root /mnt/c/workSpace/videoWorkLine/Narralens --root-name checkout` | **exit 0**，`OK source lock verified`，`expected=83 rows=83 edges=50 checked_edges=50` |
| 集成用例正支里 SRC-00 的收据 | 同上（**真实仓库根**），`verifier_exit=0` |

### 4.3 正负与 STOP（账本集成用例实测）

| 场景 | 实测 |
| --- | --- |
| 正支 | SRC-00-pre/00/01/02/N-GATE/PLAN-BASE 全部 exit 0；PLAN 替身**被调用**；账本退出码 **0** |
| 候选根被篡改 | SRC-01 收据 exit 1 ⇒ **链在 SRC-01 处停**：SRC-02 / N-GATE / PLAN-BASE **没有三联**；PLAN 替身**未被调用**；账本退出码 ≠ 0；输出含 `the guard SRC-01 did not exit 0: SRC-02 is not run` 与 `ROUND STOPPED at SRC-01` |
| 合同被换（预检目录） | 预检 **exit 1**（包校验拒绝）⇒ SRC-00/01/02/N-GATE/PLAN-BASE **全部没有三联**；PLAN 替身**未被调用**；账本退出码 ≠ 0 |
| **入口被替换（F-3）** | 预检 **exit 1**（`MISMATCH source_check_entry.v3.mjs`）⇒ 其后**没有任何三联**；输出含 `the guard SRC-00-pre did not exit 0: SRC-00 is not run`；账本退出码 ≠ 0；PLAN 替身**未被调用** |
| 门侧入口被替换（门单测） | 门 **exit 3**、`STOP ENTRY_BYTES_DIFFER`，**不回答** |
| 门侧合同被换（门单测） | 门 **exit 3**、`STOP CONTRACT_BYTES_DIFFER`，**不回答** |
| 门收据冒名别的入口（门单测） | `STOP ENTRY_BYTES_DIFFER:SRC-01` |
| 门收据不申报入口（门单测） | `STOP ENTRY_DIGEST_NOT_DECLARED:SRC-02` |
| 消费者缺 PLAN 替身 | **exit 2**（拒绝运行 ⇒ 真实 PLAN 不可能因误操作发生） |

### 4.4 回归（冻结 15 件内的既有用例，**副本**上跑、根按单树重映射）

| 用例 | 退出码 | 结果 | 失败原因 |
| --- | ---: | --- | --- |
| `n_branch_gate.test.mjs` | **0** | 11/11 | — |
| `verify_source_lock.v2.test.mjs` | **1** | 11/12 | 唯一失败是 **checkout 实树**：R1 合同仍要求旧的两行摘要 ⇒ **正是本包修的 F-1** |
| `source_check_entry.v2.test.mjs` | **1** | 6/8 | 同上（2 处失败同源） |
| `entry_ledger_integration.test.mjs` | **1** | 1/3 | 同上（正支） |
| `nl011-v2-runtime-wiring.test.mjs`（实现树定向用例，冻结第 15 件） | **0** | 5/5 | — |

> **R1 的这三处失败是"预期内"的**：R1 的根清单合同是**冻结件**，按摘要受审，不得按当前树改写。
> R2 用**新合同**把同一个真实根修到 83/83 通过（§4.2）。本轮**未改 R1 的任何字节**。

### 4.5 其它实测

| 项 | 结果 |
| --- | --- |
| `vendor/openfilm` | **初观（本票实施期间）**：`git submodule status` = `-e70d9d93… vendor/openfilm` ⇒ 目录里的字节确实在 pin 上，但该子模块**未在超级项目的模块登记里初始化**；已登记请 MAIN 处置。**处置后（MAIN 执行 `git submodule init -- vendor/openfilm`）**：`git submodule status` = ` e70d9d93c7bebe3d634ff2caa6f7a738cdde59d3 vendor/openfilm (v0.1.7-3-ge70d9d9)` ⇒ **前缀为空格 = 已登记且与索引一致**；`git -C vendor/openfilm rev-parse HEAD` 与索引 gitlink（`160000 commit e70d9d93…`）**同为** `e70d9d93c7bebe3d634ff2caa6f7a738cdde59d3`，vendor 工作树干净。**本票未改动任何 Git 配置**，登记由 MAIN 完成 |
| R7 §4 的四张 SHA 表对账 | 34 行：**21 相同 / 6 改变 / 7 缺失**（§4.2 的 7 个是历史执行证据文件，本树没有，不构成漂移）。与依赖说明里 2026-12-14 那次「28 项 / 24 相同 / 4 改变」**范围不同**；R2 以本轮实测为准，并逐条给出 R7 值与树值 |
| 未迁移路径 | 旧冻结清单 5 条旧根前缀（**不动**，只记录重映射）；R1 三个包里共 9 个文件仍带旧根（**历史件，不动**）；R2 的四个可执行件**均不含旧根** |

---

## 5. 独审发现与 MAIN 两轮复核的处置

| 编号 | 级别 | 发现 | R2 的处置 | 证据 |
| --- | --- | --- | --- | --- |
| **F-1** | MAJOR | checkout 预期集失配 2/83，`SRC-00` 第一道门即停 | 按 MAIN 指定摘要更新**那两行**；其余 81 行不动；真实根实测 83/83 + 50/50 通过 | §3、§4.2 |
| **F-2** | MINOR | 冻结清单 5 条路径仍指向已移除的根 | **R1 不动**；记录重映射规则与实测（原样 10/5、映射后 15/15）；R2 的可执行件全部单树 | §1.1、§4.5 |
| **F-3** | MINOR | 入口自身字节没有任何执行断言绑定 | **三条绑定**：① 执行前包校验对预置受审摘要 ② 门在回答前核对入口文件字节 ③ 运行入口在绑定行申报自身摘要。替换入口被拒（预检 exit 1 / 门 exit 3） | §4.3 |
| **F-4** | MINOR | 模板命令与合同 steps 双源 | 合同**删除** `commands` 副本，`steps[]` 是唯一命令载体；模板**不再复述任何命令行**；用例会断言 | §4.1、绑定用例 |
| **F-5** | INFO | PREP 预期集只绑定 lane 复制件中的一部分 | 权威集合与**未绑定复制件的证据边界**逐条列明：28 件中 **12 件是合同行、16 件只由复制名单与静态闭包保证**（独审记的是 10/18，本轮实测为 12/16） | 合同 `authoritative_set_and_evidence_boundaries` |
| **F-6** | INFO | 清单的 `source` 已不是 HEAD | 合同写明本轮实际 HEAD `70ce08f` | §1 |
| **MAIN 轮 1** | 阻塞 | F-3 账本**未实际拦截**：R7 的 `run_step` 只 return rc；`SRC-00-pre` 失败后仍执行入口；N-GATE 失败后 echo 掩盖总退出码 | 交付**账本消费者**：`steps[].guard.requires` 链式停止、前置不满足则**该步不执行且不写三联**、账本总退出码 = 首个失败步的码；模板不再有旧形命令；R7 **逐字抽取、零改动** | §4.3 |
| **MAIN 轮 1** | 阻塞 | 校验器须覆盖**实际执行的同目录入口** | 消费者强制 `$PACKAGE_DIR` == 入口/门/验证器所在目录；集成正支在**真实包目录**里跑，负支在**整包副本**上跑 | §4.3 |
| **MAIN 轮 1** | 要求 | 篡改预检目录入口 + 标记绝不执行；预检失败无后续三联；shell 非零；无 PLAN 替身 | 四条反例全部落地并逐条断言 | §4.3 |
| **MAIN 轮 1** | 要求 | commands 与 steps 全等或取消重复；不得改 R7 | **取消重复**（删除 `commands` 副本）；R7 **未改一字节** | §4.5 |
| **MAIN 轮 2** | 阻塞 | binding 测试里 MAIN 冻结清单路径应为 `../` | 已改为 `../V2_NL011_MAIN_FREEZE_R1.json` | 绑定用例 |
| **MAIN 轮 2** | 阻塞 | consumer 仅核同目录不保证对应受审文件 | 消费者把 `ENTRY_FILE` / `GATE_FILE` / `PACKAGE_CHECKER` 限定为**受审包的精确文件名**且必须在 `$PACKAGE_DIR` 内，否则拒绝运行（exit 2） | §4.3 |
| **MAIN 轮 3** | 阻塞 | binding 用例第 291 行强制"未登记"的历史假设 | 改为断言**已登记且与索引一致**（前缀为空格）、索引 gitlink 与 checkout HEAD 同为 `e70d9d93…`、vendor 工作树干净；并**用 `trimEnd()` 而非 `trim()`**，否则登记标记那个前导空格会被吃掉 | 
| **MAIN 轮 2** | 阻塞 | 旧同名 `.exit` 0 不得覆盖本轮失败；`guard_ok` 要核本轮 `FAILED_RC` | ① 证据根必须是**本轮新建的空目录**（R7 规则），否则拒绝运行 ② `guard_ok` **先看本轮 `FAILED_RC`** ③ 被跳过的步骤**没有** exit 文件 | §4.3 |

---

## 6. 未运行 / NOT_RUN（本票明确没做）

- **未启动 Host、未起浏览器、未用 GPU、未渲染、未处理媒体、未下载、未取流、未做 HEAD/探测请求。**
- **未做 Git 写**：未提交、未暂存、未改历史；本票只新增本目录下的文件。
- **未跑 PLAN**：PLAN 步骤在离线验证里一律是**受控替身**（只 touch 一个标记文件）；消费者**缺替身即拒绝运行**。
- **未跑 A-1 / A-2 实窗、未跑 H5、未跑 Route B、未跑性能矩阵、未跑重型测试。**
- **未启动生产 Host、未做真实旧库读回取证**（SQLite 一致性备份、迁移收据核对、WAL 状态）：需要具名受控窗口与授权。
- **未采集 T-01…T-21 工具锁**：离线用的是本机 `node` 与 `sha256sum` 作**替身**，
  **不得**据此声称等于 R7 的 T-03 / T-07 采集值。
- **未生成 A-2 的真实 CAND / PREP 根**：本票的 cand/prep 是**按合同 56/66 项铺出的替身根**；
  真实产物**仍需重冻**（合同 `ordering.a2_note` 已写明）。
- **未做原生 Chromium 启动样本、未核迁移备份 zip。**
- **未做 A-1 的 G 项收集**（G-01/G-04/G-05-pre/G-06/G-07/G-08）与 RES-01。
- **未裁定 R1/R2/R3/R4/R5/R6/R7 中任何一条**；**未自签独立外审、未宣称任何阶段 PASS**。
- **未替 MAIN 冻结**：本目录里的一切仍是**候选**；冻结清单由 MAIN 另发。

---

## 7. 复核入口

1. `§1.1`（先校验旧冻结清单）→ `§2`（逐项 SHA）→ `§3`（只改两行的修复范围）
2. `§4.1`（本包三套用例的退出码）→ `§4.2`（真实根 83/83 + 50/50）→ `§4.3`（正负与 STOP）→ `§4.4`（回归与预期内失败）
3. `§5`（发现与 MAIN 两轮复核的逐条处置）→ `§6`（NOT_RUN）
4. 机读件 `V2_NL011_RUNTIME_ACTIVATION_R2_CANDIDATE.json`：`files`（执行前包校验覆盖的 8 件摘要）、`measured`、`r7_reconciliation`、`repair_scope`、`tool_lock`。

**命令（全部只读，除本目录）**：

```sh
# 本包三套用例
cd docs/process/V2_NL011_RUNTIME_ACTIVATION_R2
node n_branch_gate.v4.test.mjs                      # exit 0 · 14/14
node activation_package_binding.test.mjs            # exit 0 · 15/15
node activation_ledger_integration_r2.test.mjs      # exit 0 · 9/9

# 真实根上的校验
node verify_source_lock.v2.mjs --manifest SOURCE_LOCK_ROOT_CONTRACT_R2.json \
  --template SOURCE_LOCK_TEMPLATE_R2.json --root /mnt/c/workSpace/videoWorkLine/Narralens --root-name checkout
# exit 0 · OK source lock verified · expected=83 rows=83 edges=50 checked_edges=50

# 执行前包校验（对照候选清单；MAIN 的冻结清单下发后换用真清单）
node verify_activation_package.v1.mjs --manifest V2_NL011_RUNTIME_ACTIVATION_R2_CANDIDATE.json --package-dir .
# exit 0 · 8 listed / 8 matched / verdict MATCH

# 回归（冻结 15 件，副本上按单树重映射）
cd /tmp/nl011reg && node n_branch_gate.test.mjs            # exit 0 · 11/11
# verify_source_lock.v2.test.mjs → exit 1 · 11/12（R1 合同仍要求旧摘要 = F-1）
# source_check_entry.v2.test.mjs → exit 1 · 6/8（同源）
# entry_ledger_integration.test.mjs → exit 1 · 1/3（同源）
cd /mnt/c/workSpace/videoWorkLine/Narralens
node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-runtime-wiring.test.mjs   # exit 0 · 5/5
```

---

## 8. 下一步（等 MAIN）

1. **下发 R2 的冻结清单**（含本包 8 件可执行件的摘要与路径），作为 `SRC-00-pre` 的 `$REVIEWED_LIST`；
   在此之前 `SRC-00-pre` 只能用替身（**替身不构成授权**）。
2. `vendor/openfilm` 的登记**已由 MAIN 完成**（`git submodule init -- vendor/openfilm`）：实测 status 前缀为空格、
   gitlink 与 checkout HEAD 同为 `e70d9d93…`、工作树干净 ⇒ **此项无待办**（本票未改 Git 配置）。
3. A-1 / A-2 的具名授权、RES-01 与 G 项收集**仍由 MAIN 签发**；本票不推进这些。
4. 本票交付后**停止**，等待 MAIN 冻结与未参与者独立复核。

**本件不签 NL-011 readiness、不签 H5、不放行任何阶段、不构成运行授权。**
