# NL-011 · 连接真实复制、源码身份和执行判据 · worker 回执 R1

日期：2026-12-14（Asia/Shanghai）
任务：Orca Task `task_c8f8212b3ae0`（Dispatch `ctx_d2ce793f8293`）· ClaudeCode
依据票：`docs/process/V2_NL011_RUNTIME_WIRING_TICKET_R1.md`
输入：`docs/process/V2_NL011_EXECUTION_ENTRY_INDEPENDENT_REVIEW_R1.md`（三处运行阻塞 B1/B2/B3）、`docs/process/V2_NL011_EXECUTION_ENTRY_R1/`（九件冻结候选，只读）、R7/R8/R9 历史（只读）
实施根：`C:\workSpace\videoWorkLine\Narralens-agents\main-integration`（基线 HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`）
文档根：`C:\workSpace\videoWorkLine\Narralens`

**状态：候选与离线验证已交付，不是验收结论。** 不签任何阶段 PASS、不自签独立外审、不代签人验；未启动 Host、未运行真实窗口、未跑 PLAN/H5/Route B、未写库、未渲染、未做任何 Git 写入。

---

## 0. 摘要

三处运行阻塞已按工单**合并修复**（一处工作包），并把「每根预期子集」与「三根检查被 A-2 消费」做成**可执行、可离线复跑**的东西：

| 阻塞 | 修法 | 离线证据 |
|---|---|---|
| **B1** PREP 不带 driver 静态 import 的 `nl011-v2-preview-selection.ts` | `freeze.ts` 的 `REQUIRED_CLOSURE_FILES`（⇒ `LANE_RUNTIME_FILES` ⇒ PREP 复制）与 `IMPORT_SCAN_PATHS` 补上它**与本票新增的身份模块** | 实现树定向用例**一般化**地断言：driver 的**每一条**静态相对 import 都在复制名单里（5/5） |
| **B2** prepare 与 driver 两处写死旧摘要 `239912b8…` | 期望值改为**受审当前身份** `4b31ed0a…`（引用 R4 工具出处集成复核的既有 pin），**两处共用一个新模块** `nl011-v2-materialize-fix-identity.ts`；旧摘要作为**记录**保留；观察到的字节被判为 **CURRENT / STALE / TAMPERED / MISSING** | 实现树用例 5/5；`comparison-identity` 的摘要**未变** |
| **B3** 同一份 82 行清单绑到携带内容不同的三根 | **每根预期子集**写进新合同（checkout 83 / cand 56 / prep 66），按各根自己的子集判定；**源码专属测试/记录不进运行目录** | 新验证器 12/12；真实 CAND/PREP 复制范围离线复现通过 |

**三根检查现在被消费**：新 `n_branch_gate.mjs` 读 SRC-00/01/02 三联，逐项对**冻结权威**核对（三联完整、内外退出码一致、合同/模板/验证器字节逐项一致、**本轮 EVID**、预期 stage/root、预期集大小与摘要、stderr 必须为空），**缺项/不一致/旧轮/错根一律 STOP**；并用 **R7 原样的 `run_step`** 离线跑到 PLAN-BASE 前，**正负两支**都证明（3/3）：正支下游替身被调用，负支 gate STOP 后**下游替身根本没被调用**。

---

## 1. 交付物与 SHA-256

### 1.1 实施树（白名单内；共 4 改 + 1 新增定向测试）

| 文件 | 票前 SHA | 票后 SHA | 改动 |
|---|---|---|---|
| `docs/execution/nl-011-queue-recovery/nl011-v2-freeze.ts` | `7a674202f1581e973b53f4b971e05acf2461b9953b1aadadc1d15a557bac60ec` | `372d103a02525ac455ebbe1bb4ba71868f1c62f44519ae901cab64ff848497d0` | `REQUIRED_CLOSURE_FILES` 与 `IMPORT_SCAN_PATHS` 补入 `nl011-v2-preview-selection.ts` 与 `nl011-v2-materialize-fix-identity.ts` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts` | `57630fcc78256d37c12820c51b00b7f76f4360601d63bf20f8dcba23b45c6921` | `fd10c6a9b24458da8dc71cb1bf00d862013337e9136a02af7c496de00ae60fbe` | 期望值改用**共享权威**；历史 round E 字节保留为记录；观察状态分类入证据 |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts` | `f4dc8745226886db34fb86359773952eb5145f83d90ed66a5885debccdc314ab` | `b12789db067f55ad9c99c7089632521f428c5a08ffd1511efbf215e56c0e6664` | 同上；三道门的**理由**带 CURRENT/STALE/TAMPERED/MISSING；**既有 verdict 标题逐字保留** |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-fix-identity.ts`（**新**） | （不存在） | `c61bfca5152c2b773b0a0db0011f7de78b5082f9239cf8319ad27d8c13be8b0d` | **一个权威**：受审当前身份 + 历史记录 + 分类函数 |
| `docs/execution/nl-011-queue-recovery/nl011-v2-runtime-wiring.test.mjs`（**新**，定向测试） | （不存在） | `a01c6dcda7f25b3e8e78bf00979fbf02583cdd05452f8add5d16fc7b9c4dc06e` | B1/B2/B3 的离线断言（5 条） |

### 1.2 文档树 `docs/process/V2_NL011_RUNTIME_WIRING_R1/`（**新建**，十件）

| 文件 | SHA-256 | 性质 |
|---|---|---|
| `SOURCE_LOCK_ROOT_CONTRACT_R1.json` | `506b036fa164b456712cb7b60a470a5d753ceb75b59a894664fd988a6246aa91` | **每根预期子集**合同：83 行 / 50 条关系 / 三根的写明子集 |
| `SOURCE_LOCK_TEMPLATE_R1.json` | `f7c7ba59007ccd42eaac416fc699917cd9a16e2e6e2704dd18bbdefe1ce5cf12` | 模板：只绑定合同的路径 + 文件 SHA + 内容摘要，**不含行与行数** |
| `verify_source_lock.v2.mjs` | `e1739496b56f3a8d01ded411c57c235265546b72d90b7cb879fc58b8ee9b4956` | **每根**验证器（fail closed） |
| `verify_source_lock.v2.test.mjs` | `ce6d8f11e7b47180c0f5542fec76216f1ba3b7de765945fb03749585b83a91fd` | 12 条离线场景（含复制对账与 A1…A4） |
| `source_check_entry.v2.mjs` | `bd98b2dd5fb2eeefdc0f6ffb78b819c822dd5daf26114a65a40b513c02c78f4e` | 新入口（按 stage 取子集；冻结字节加载前核对） |
| `source_check_entry.v2.test.mjs` | `f7965b5bbdd7d6ef155cee988439d0c6d4fb8d33c44139b12770fd6c368553cc` | 8 条离线场景（A5…A8 + 每根语义） |
| `n_branch_gate.mjs` | `f7e06d02959b395a2693ffb48f69210f944ffd581d5d979e2cc93c24cf63f8e9` | **N 分支**消费者：读三联、逐项对冻结权威核对 |
| `n_branch_gate.test.mjs` | `f1d14ed32d863b099bbb50c8e7ee7e5510e5e2a3406a5b179a4ed6f7a9beeb7b` | 11 条离线场景 |
| `entry_ledger_integration.test.mjs` | `2f21be90a1de2a1d9f24462bef08cb9f7c86c7756decd5fe772643977a475d09` | 用 **R7 原样 `run_step`** 跑到 PLAN-BASE 前的正负两支 |
| `V2_NL011_RUNTIME_WIRING_RECEIPT_R1.md`（本件） | 见交付消息（不能内含自身哈希） | 回执 |

**只读未动**（实测字节未变）：上一票的**九件原件逐位未变**（回执 `V2_NL011_EXECUTION_ENTRY_RECEIPT_R1.md` 仍为 `aa4e2141…`；该目录另有一份 MAIN 新增的 `SHA256SUMS`（`19d82705…`），**不是**回执的摘要，本票未写它）；R7 readiness `ffeebed41…`、R7 source-lock 模板 `86166ec4…`、R9 独审 `47041b97…`；闭包候选 `CLOSURE_MANIFEST_CANDIDATE_R1.json` `26ae65b5…`；判据模块与判据冻结测试。

**实施根状态**：HEAD 仍 `fe665c32…`；`git status --porcelain` 仍 **477** 条（本票改的文件在 `docs/execution/` 下，该目录本就未被跟踪，故条目数不变）；未改任何产品源码、公共 DTO、数据库 schema 或阶段状态文件。

---

## 2. 三处阻塞的修法（逐条）

### 2.1 B1 · PREP 必须带上 driver 静态 import 的模块

- **根因**：driver 有 9 条静态相对 import，其中 `nl011-v2-preview-selection.ts` **不在** `REQUIRED_CLOSURE_FILES`（= `LANE_RUNTIME_FILES` = PREP 的复制名单）⇒ PREP 复制了 driver，却没复制 driver import 的那个模块 ⇒ PREP 里的 driver **连 import 都过不去**。
- **修法**：`freeze.ts` 的两个名单都补上它。**本票新增的 `nl011-v2-materialize-fix-identity.ts` 一并补上**（MAIN 中间核对指出：不能修一个漏复制又引入另一个）。
- **覆盖方式不是手写名单，而是一条一般化的断言**：新定向用例解析 driver 的**每一条**静态相对 import（含 `new URL("./x.mjs", import.meta.url)` 形式，并按仓库 `.js`→`.ts`/`.mjs` 约定解析），断言**每一条**都在复制名单里 ⇒ 下一个新模块再漏复制会被同一条用例抓住。

### 2.2 B2 · 一个权威，两处不再各写一份

| | 值 | 出处 |
|---|---|---|
| **受审当前身份**（期望） | `materialize-service.ts` = `4b31ed0ae5a729a9bba8f6f47db77dff567ab2a5106c2c2b3962b4c04a440248` | `NL011_TOOL_PROVENANCE_INTEGRATION_R4/source-sha256.txt`（该复核 **PASS B0/M0/m0**，范围有界地覆盖该文件） |
| **历史记录**（round E） | `239912b8e7472cc4b0f7955ca1600961d18d97ffaa55068850c757c2b858729a` | round E 冻结值，**保留为记录**，不再是期望 |
| `comparison-identity.ts` | `87e277d1…`（两处相同，**未变**） | 既有 |

- **期望值不再写两处**：新模块 `nl011-v2-materialize-fix-identity.ts` 是唯一出处，prepare 与 driver 都 import 它 ⇒ 两处不可能漂移。
- **期望不来自树、不来自 sheet**：driver 的常量是编译期常量；sheet 的观察值与**同一个常量**比较 ⇒ sheet 不能自证。
- **拒绝的理由是可行动的**：观察到 CURRENT / **STALE**（旧摘要）/ **TAMPERED**（别的字节）/ **MISSING**（没读到）四态，旧摘要不再只报「不一样」而报「陈旧」。
- **既有 verdict 标题逐字保留**（MAIN 中间核对要求保留可能被 R7 规则消费的 PLAN 行身份）：三道门的标题仍是 `…are the round E bytes` 等原样；新事实只进**理由**。已核：这三个标题只出现在 driver 与**历史**回执里，无测试或门按文本消费。

### 2.3 B3 · 每根预期子集（而不是把全量绑给携带内容不同的根）

| 根 | 真实复制范围（出处） | 预期集 |
|---|---|---:|
| **checkout** | 集成树本身 | **83**（受审全量） |
| **CAND** | `nl011-v2-candidate-build.mjs :: COPY_PATHS`（src/contracts/tools/fixtures/tests-fixtures/cp-a0 + 三个根文件）**+ 物化的依赖树** | **56** |
| **PREP** | `nl011-v2-materialize-host-prepare.ts :: COPY_PATHS` **+ `LANE_RUNTIME_FILES`** **+ 物化的依赖树** | **66**（原 64 + 预览模块 + 共享身份模块） |

- **子集是写明的名单**，由真实复制定义导出，并由合同的内容摘要绑定 ⇒ 不是「有什么算什么」。
- **全量绑定没有被削弱**：checkout 根仍绑全部 83 项与 50 条关系。
- **源码专属的测试/记录不进运行目录**：合同里 `source_only` 逐条给出理由与出处；判据对**不在该根预期集里**的行**既不要求也不报缺**；离线路线用例断言「一个源码专属文件恰好在那里」时校验**照样通过**（既不误报缺失，也不误报多余）。
- **缺项仍然拒**：该根应有的行缺了 ⇒ `MISSING_ROW`；字节变了 ⇒ `DIGEST_MISMATCH`；关系的两端都在该根时，证据串必须在消费者字节里 ⇒ `EDGE_NOT_FOUND`；两端不在该根的关系**计为不可在此判定**（不是静默跳过）。

---

## 3. 三根检查被 A-2 消费（N 分支）

`n_branch_gate.mjs` 读 `<EVID>/steps/SRC-00|01|02.{stdout,stderr,exit}`，逐项对**冻结权威**核对：

| 核对 | 不符时的停止理由 |
|---|---|
| 三联**完整**（stdout/stderr/exit 都在） | `TRIPLET_INCOMPLETE` |
| 外层 exit 文件为 0，**且**绑定里的 `verifier_exit` 为 0（内外一致） | `RECEIPT_NOT_PASSED` / `INNER_EXIT_MISMATCH` |
| 通过的收据 **stderr 必须为空** | `RECEIPT_STDERR_NOT_EMPTY` |
| 绑定的**合同/模板/验证器字节**与冻结权威**逐项**一致（不是只互等） | `CONTRACT_BYTES_DIFFER` / `TEMPLATE_BYTES_DIFFER` / `VERIFIER_BYTES_DIFFER` |
| 绑定的 **EVID** 就是本轮的 EVID ⇒ **旧轮三联拷进新根被拒** | `STALE_ROUND` / `EVID_NOT_DECLARED` |
| 绑定的 stage 与 root 是本轮声明的那一对 | `STAGE_MISMATCH` / `WRONG_ROOT` |
| 绑定的**预期集大小与摘要**是合同里该 stage 的那一个 | `EXPECTED_SET_SIZE_MISMATCH` / `EXPECTED_SET_DIGEST_MISMATCH` |

**它不是第二套状态或授权机制**：只读三联、只给 PASS/STOP、不发明门、不授权；产品流程与 H5 driver 的生产工具证据与 verdict 合同**未动**。

**离线实跑（用 R7 文档里原样抽出的 `run_step`）**：`SRC-00 → SRC-01 → SRC-02 → N-GATE →（仅当 gate 通过）PLAN-BASE`。PLAN 命令是**受控替身**（只 touch 一个标记文件；**不跑真实 PLAN**）。正支：三个收据与 gate 全 exit 0，替身**被调用**；负支（把 CAND 根的一个文件改掉）：`SRC-01` exit 1 ⇒ gate exit 1 ⇒ **替身根本没有被调用**（`PLAN-BASE` 的 exit 文件都不存在）。

---

## 4. 命令与结果（全部离线、只读；无窗口、无 Host、无渲染、无库写入、无 Git 写入）

| # | 命令 | 退出码 | 结果 |
|---|---|---|---|
| 1 | `node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-runtime-wiring.test.mjs`（实现树定向） | **0** | **`5/5`**（B1 一般化断言、B2 单一权威与四态分类、B3 每根子集 56/66、comparison identity 未变、两处不各写期望） |
| 2 | `node docs/process/V2_NL011_RUNTIME_WIRING_R1/verify_source_lock.v2.test.mjs` | **0** | **`12/12`**（复制对账、checkout 全量通过、cand/prep 各按自己的子集通过、缺项拒、篡改拒、源码专属文件不误报、A1…A4） |
| 3 | `node docs/process/V2_NL011_RUNTIME_WIRING_R1/source_check_entry.v2.test.mjs` | **0** | **`8/8`**（A5 验证器被换 exit 3、A6 合同被换 exit 3、A7 无此参数 exit 2、A8 真实集成树 exit 0 + 绑定行、每根语义、根缺失 exit 5、未知 stage exit 2、绑定行带 EVID） |
| 4 | `node docs/process/V2_NL011_RUNTIME_WIRING_R1/n_branch_gate.test.mjs` | **0** | **`11/11`**（完整轮 PASS 且内外退出码一致、缺收据、三联不完整、未通过、stderr 非空、三类字节不符、旧轮三联拷入新根、错 stage/错 root、内外退出码不符、预期集不符） |
| 5 | `node docs/process/V2_NL011_RUNTIME_WIRING_R1/entry_ledger_integration.test.mjs` | **0** | **`3/3`**（R7 原样 `run_step` 跑到 PLAN-BASE 前：正支下游被调用、负支 gate STOP 后下游未被调用、三条收据同轮同 EVID） |
| 6 | `node docs/process/V2_NL011_RUNTIME_WIRING_R1/source_check_entry.v2.mjs --stage checkout --root <实施根>` | **0** | `OK source lock verified`（83/83、50 条关系、绑定行含三个 SHA 与预期集摘要） |
| 7 | `tsc -p docs/execution/nl-011-queue-recovery/tsconfig.driver.json` | **0** | 无输出（实施树类型闸门） |
| 8 | `tsc --noEmit` | **0** | 无输出（仓库闸门） |
| 9 | `sha256sum`（本票 5 个实施树文件 + 10 个文档树文件 + 上一票九件 + R7/R8/R9 三件） | 0 | 全部逐位一致或按本票改动登记（§1） |

**复现命令**（逐字）：

```
cd /mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration
node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-runtime-wiring.test.mjs
cd /mnt/c/workSpace/videoWorkLine/Narralens/docs/process/V2_NL011_RUNTIME_WIRING_R1
node verify_source_lock.v2.test.mjs
node source_check_entry.v2.test.mjs
node n_branch_gate.test.mjs
node entry_ledger_integration.test.mjs
```

---

## 5. 实际窗口未跑项（逐条保留 NOT_RUN）

| 项 | 状态 |
|---|---|
| 真实窗口的 SRC-00/01/02 与 N-GATE 执行与三联 | **NOT_RUN**（本轮无窗口、无授权；只有离线替身） |
| A-1 只读观察窗（A1-E1…A1-E10） | **NOT_RUN / 未签发** |
| A-2 产出的**真实** CAND/PREP 根 | **NOT_RUN**（本轮的 CAND/PREP 根是按合同复制范围离线铺出来的替身） |
| 正式 PLAN / PLAN-BASE / Route B / H5 | **NOT_RUN / 未授权**（PLAN 在本轮只是**受控替身**） |
| 外部工具锁 T-01…T-22 的绝对路径/版本/SHA | **NOT_RUN**（N-11/N-12/N-13 保留原样） |
| 原生 Chromium 的实际启动样本 | **NOT_RUN / OPEN**（原生线，不在本票范围） |
| 既有库的受控只读重开 | **NOT_RUN / OPEN**（迁移兼容线，不在本票范围） |
| Host / 渲染 / 媒体 / GPU / 下载 / 写库 / Git 写入 | **NOT_RUN**（未启动、未渲染、未写库、未下载、未做任何 Git 写入） |

---

## 6. 剩余风险与待 MAIN 决定

1. **PREP 的字节闭包与 identity 变了**：PREP 多复制了两个文件（预览模块 + 共享身份模块）⇒ **A-2 产物需要重冻**，MAIN 需知情并重冻（这一条与 R7 §4.7「CAND/PREP 字节闭包由 A-2 形成」一致）。
2. **本票改动的三行摘要随之变化**（`freeze.ts` / `prepare.ts` / `driver.ts`）⇒ 合同里这三行标为 `changed-by-this-ticket-pending-independent-review`；**MAIN 冻结后**它们才成为受审字节。
3. **本票新增的两件实施树文件**（共享身份模块、定向用例）**尚无独立复核**；本作者**不得自签**（与前几票同一规矩）。
4. **合同里的 `prep` 子集（66）依赖 `LANE_RUNTIME_FILES` 的当前内容**：该名单再变，子集必须重算——合同的内容摘要会当场断裂（这是设计，不是缺陷）。
5. **旧轮三联**已被 gate 拒绝（STALE_ROUND），但**尚未**有跨轮复用的正式机制；若 MAIN 希望复���，需要另立受审的轮次绑定规则。

---

## 7. 结论

**本票通过（实现候选 + 离线自验）。** B1/B2/B3 三处运行阻塞已合并修复；每根预期子集与 N 分支消费都已**可执行、可离线复跑**；九件冻结候选与 R7/R8/R9 历史只读未动；实现根零写入。

**本件不签** NL-011 readiness、**不签** H5、**不放行**任何阶段、**不代签**任何独立外审；**不构成**运行窗口的授权。
