# NL-011 运行时接线冻结 · 未参与者独立复核 R1

日期：2026-12-14（Asia/Shanghai）
复核者：ClaudeCode worker（Orca Task `task_2b0a0936d29a` / Dispatch `ctx_787e018c9895`），**未参与本候选的实施**
复核对象：`Narralens/docs/process/V2_NL011_RUNTIME_WIRING_FREEZE_R1.sha256`（自身 SHA `748c36ee04bb818e50b95ee75279bf2dd83ff40257ab3049ba104062e36082de`）锁定的 **15 个文件**
实施基线：`C:\workSpace\videoWorkLine\Narralens-agents\main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`
上轮输入：`docs/process/V2_NL011_EXECUTION_ENTRY_INDEPENDENT_REVIEW_R1.md`（B1/B2/B3 三处运行阻塞）

> **本复核不签 NL-011 readiness，不签 H5，不放行任何阶段，不代签人验。**

---

## 0. 结论（三层分开说）

| 层 | 判定 | 依据 |
|---|---|---|
| **离线闭合** | **PASS** | 前次 B1/B2/B3 **三处全部闭合**（我逐条独立复算，不是照抄回执）；**34 + 5 = 39** 条离线用例我全部复跑并全绿；真实复制表 **83 / 56 / 66** 与我**独立重算**的结果**逐根相同**；N-GATE 的反例我**用 R7 原样的 `run_step` 自己重跑**过。 |
| **实际入口切换** | **NOT READY** | **两项 MAJOR**：① **授权载体陈旧** —— 唯一一份冻结的「实际入口替换契约」仍是**上一票的 R1 四件**（入口 `source_check_entry.mjs`@`01a2b075…`、验证器 `verify_source_lock.r2.mjs`@`1106c118…`、模板 `EXECUTION_SOURCE_TEMPLATE_R1.json`@`281d58eb…`、清单 `CLOSURE_MANIFEST_CANDIDATE_R1.json`@`26ae65b5…`），而本候选是**另一套四件**（`source_check_entry.v2.mjs`@`bd98b2dd…`、`verify_source_lock.v2.mjs`@`e1739496…`、`SOURCE_LOCK_TEMPLATE_R1.json`@`f7c7ba59…`、`SOURCE_LOCK_ROOT_CONTRACT_R1.json`@`506b036f…`）；该契约里 **`N-GATE` 出现 0 次** ⇒ 按它签发的授权会**写错字节**，且**账本里没有那道门**。② **N-GATE 的 `--contract` 可缺省** ⇒ 合同的字节核对与每根预期集的两道核对被**静默跳过**（实测：不带它仍判 **PASS**，exit 0）。另：**PREP 字节闭包变了 ⇒ A-2 产物需重冻**（回执已自陈，属实）。 |
| **执行授权** | **未授予** | 本候选**不构成**运行窗口的授权；A-1…A-5 **未签发**；**真实窗口仍走旧路径**（R7 的 N-00c/N-10 仍写死 `len(...)==28`）。 |

**⇒ 离线闭合可以冻结；接入口之前必须再出一份替换契约（点名 v2 四件 + N-GATE 步骤 + 每根子集），并重冻 A-2 产物。**

---

## 1. 冻结清单与闸门核对

`sha256sum -c Narralens/docs/process/V2_NL011_RUNTIME_WIRING_FREEZE_R1.sha256` ⇒ **15/15 OK，exit 0**；冻结文件自身 SHA = 票面 `748c36ee…` ✅；实施根 HEAD `fe665c32…` ✅。

| # | 文件 | SHA-256 | 类别 |
|---|---|---|---|
| 1 | `…/V2_NL011_RUNTIME_WIRING_R1/SOURCE_LOCK_ROOT_CONTRACT_R1.json` | `506b036fa164b456712cb7b60a470a5d753ceb75b59a894664fd988a6246aa91` | 文档树·每根子集合同 |
| 2 | `…/SOURCE_LOCK_TEMPLATE_R1.json` | `f7c7ba59007ccd42eaac416fc699917cd9a16e2e6e2704dd18bbdefe1ce5cf12` | 文档树·模板 |
| 3 | `…/V2_NL011_RUNTIME_WIRING_RECEIPT_R1.md` | `8104f60f828677bb91642c7f0341469c68a9ac93b2ff9bf85d0677a543421bd1` | 文档树·回执 |
| 4 | `…/entry_ledger_integration.test.mjs` | `2f21be90a1de2a1d9f24462bef08cb9f7c86c7756decd5fe772643977a475d09` | 文档树·账本集成用例 |
| 5 | `…/n_branch_gate.mjs` | `f7e06d02959b395a2693ffb48f69210f944ffd581d5d979e2cc93c24cf63f8e9` | 文档树·N 门 |
| 6 | `…/n_branch_gate.test.mjs` | `f1d14ed32d863b099bbb50c8e7ee7e5510e5e2a3406a5b179a4ed6f7a9beeb7b` | 文档树·门用例 |
| 7 | `…/source_check_entry.v2.mjs` | `bd98b2dd5fb2eeefdc0f6ffb78b819c822dd5daf26114a65a40b513c02c78f4e` | 文档树·入口 v2 |
| 8 | `…/source_check_entry.v2.test.mjs` | `f7965b5bbdd7d6ef155cee988439d0c6d4fb8d33c44139b12770fd6c368553cc` | 文档树·入口用例 |
| 9 | `…/verify_source_lock.v2.mjs` | `e1739496b56f3a8d01ded411c57c235265546b72d90b7cb879fc58b8ee9b4956` | 文档树·验证器 v2 |
| 10 | `…/verify_source_lock.v2.test.mjs` | `ce6d8f11e7b47180c0f5542fec76216f1ba3b7de765945fb03749585b83a91fd` | 文档树·验证器用例 |
| 11 | `…/nl011-v2-freeze.ts`（实施树） | `372d103a02525ac455ebbe1bb4ba71868f1c62f44519ae901cab64ff848497d0` | 实施树·复制名单 |
| 12 | `…/nl011-v2-materialize-fix-identity.ts`（实施树，**新**） | `c61bfca5152c2b773b0a0db0011f7de78b5082f9239cf8319ad27d8c13be8b0d` | 实施树·共享身份权威 |
| 13 | `…/nl011-v2-materialize-host-driver.ts`（实施树） | `b12789db067f55ad9c99c7089632521f428c5a08ffd1511efbf215e56c0e6664` | 实施树·driver |
| 14 | `…/nl011-v2-materialize-host-prepare.ts`（实施树） | `fd10c6a9b24458da8dc71cb1bf00d862013337e9136a02af7c496de00ae60fbe` | 实施树·prepare |
| 15 | `…/nl011-v2-runtime-wiring.test.mjs`（实施树，**新**） | `a01c6dcda7f25b3e8e78bf00979fbf02583cdd05452f8add5d16fc7b9c4dc06e` | 实施树·定向用例 |

**未动只读**（我实测复核）：上一票九件、R7 readiness `ffeebed41…`、R7 source-lock 模板 `86166ec4…`、R9 独审、闭包候选 `26ae65b5…`、判据模块与判据冻结测试。

---

## 2. 前次 B1 / B2 / B3：三处全部闭合（逐条独立复算）

### 2.1 B1 —— PREP 必须带上 driver 静态 import 的模块 ✅

我**自己**解析 driver 的静态相对 import（含 `new URL("./x.mjs", import.meta.url)` 形式，按仓库 `.js`→`.ts/.mts/.mjs` 约定解析），再与 `freeze.ts` 的 `REQUIRED_CLOSURE_FILES` 比对：

| 文件 | 静态相对 import | 不在复制名单里的 |
|---|---:|---:|
| `nl011-v2-materialize-host-driver.ts` | **10** | **0** |
| `nl011-v2-materialize-host-prepare.ts` | **5** | **0** |
| `nl011-v2-materialize-fix-identity.ts` | 0 | 0 |

`REQUIRED_CLOSURE_FILES` 由 26 增至 **28**（补入 `nl011-v2-preview-selection.ts` 与 `nl011-v2-materialize-fix-identity.ts`），且 `IMPORT_SCAN_PATHS`（12 项）**同时**补入了这两个模块 ⇒ 复制名单与导入扫描名单**一致**，不是只补一处 ✅。
**修法不是手写名单而是一条一般化断言**：新定向用例解析 driver 的**每一条**静态相对 import 并断言每条都在复制名单里 ⇒ 下一个新模块再漏复制会被同一条用例抓住 ✅。

### 2.2 B2 —— 一个权威，两处不再各写一份 ✅

| 文件 | 是否 import 共享权威 | 是否仍自带常量 |
|---|---|---|
| `nl011-v2-materialize-host-prepare.ts:42-46` | ✅ `from "./nl011-v2-materialize-fix-identity.js"` | ❌ 已无 |
| `nl011-v2-materialize-host-driver.ts:172-176` | ✅ 同上 | ❌ 已无 |

**期望值的外部出处**（我三方对齐实测）：

| 文件 | 共享模块的 current | R4 外部受审 pin | 今天的树 | 三者一致 |
|---|---|---|---|---|
| `materialize-service.ts` | `4b31ed0a…` | `4b31ed0a…`（`NL011_TOOL_PROVENANCE_INTEGRATION_R4/source-sha256.txt` 第 2 行，该复核 **PASS B0/M0/m0**） | `4b31ed0a…` | ✅ |
| `comparison-identity.ts` | `87e277d1…` | **R4 名单里没有这一项** | `87e277d1…` | 值正确，但出处是 **R7 §4.3 的观察值**（见 §5 的 MINOR-1） |

- **旧摘要 `239912b8…` 保留为 `MATERIALIZE_FIX_HISTORICAL`**（记录，不是期望）✅。
- 观察值被判成 **CURRENT / STALE / TAMPERED / MISSING** 四态，"STALE" 比"不一样"可行动 ✅。
- **driver 的三道门标题逐字保留**（R7 规则可能按文本消费 PLAN 行身份）：
  - `driver:594` 「the classic materialization fix bytes are the round E bytes」
  - `driver:622` 「the sheet observed the round E bytes」
  - `driver:645` 「the execution manifest is the pinned one and carries the round E bytes」
  
  三道门都是 `stage="execute"`，且现在与**同一个常量**比 ⇒ 构建单不能自证、树上的真实字节才是被比的对象 ✅。

### 2.3 B3 —— 每根预期子集 ✅

**我不采信回执的 83/56/66，自己重算**（真实 `COPY_PATHS` + 真实 `REQUIRED_CLOSURE_FILES`）：

| 根 | 我的独立重算 | 合同声明 | 一致 |
|---|---:|---:|---|
| checkout | **83** | 83 | ✅ |
| CAND（`candidate-build.mjs :: COPY_PATHS` + 物化依赖树） | **56** | 56 | ✅ |
| PREP（`prepare.ts :: COPY_PATHS` + `LANE_RUNTIME_FILES` + 物化依赖树） | **66** | 66 | ✅ |

**逐根的路径集合也逐条相等**（不只是个数）✅。合同把每根的**写明子集**与复制范围一起冻结（`copy_scope`），并把 **17 条 `source_only`**（源码专属的测试/记录）**逐条给出理由与出处**，无一条缺理由 ✅ ⇒ 不是"有什么算什么"。

---

## 3. 复跑：34 + 5 条离线用例（全部绿）

| # | 命令 | 退出码 | 结果 |
|---|---|---|---|
| 1 | `node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-runtime-wiring.test.mjs` | **0** | **5/5**（B1 一般化断言、B2 单一权威、四态分类、B3 每根子集、comparison identity 未变、两处不各写期望） |
| 2 | `node verify_source_lock.v2.test.mjs` | **0** | **12/12** |
| 3 | `node source_check_entry.v2.test.mjs` | **0** | **8/8** |
| 4 | `node n_branch_gate.test.mjs` | **0** | **11/11** |
| 5 | `node entry_ledger_integration.test.mjs` | **0** | **3/3** |
| 6 | `node source_check_entry.v2.mjs --stage checkout --root <实施根>` | **0** | `OK source lock verified`（83/83、50 条关系、绑定行带三个 SHA 与预期集摘要） |
| 7 | `tsc -p docs/execution/nl-011-queue-recovery/tsconfig.driver.json` | **0** | 无输出 |
| 8 | `tsc --noEmit`（仓库闸门） | **0** | 无输出 |

⇒ **34（文档树 12+8+11+3）+ 5（实施树）= 39**，与票面「34+5」相符 ✅。

---

## 4. 原账本与 N-GATE 的反例（我自己用 R7 原样的 `run_step` 重跑）

我从 **R7 文档原文**独立抽出 `run_step`（不调用候选的抽取函数），铺出三根（checkout = 真实树；cand/prep = 按合同的**每根子集**铺出），在临时目录里跑：

```
run_step SRC-00 … --stage checkout   → run_step SRC-01 … --stage cand
run_step SRC-02 … --stage prep      → run_step N-GATE … --evid … --checkout … --cand … --prep … --contract …
  →（仅当 N-GATE 通过）run_step PLAN-BASE …
```

| 分支 | 实测 |
|---|---|
| **正支**（三根诚实） | SRC-00/01/02 与 N-GATE 全 exit 0 ⇒ **PLAN-BASE 被调用**（标记文件存在，`PLAN-BASE.exit` = `0`） |
| **负支**（把 CAND 根的一个文件改掉） | SRC-01 exit 1 ⇒ **N-GATE exit 1** ⇒ **PLAN-BASE 根本没有被调用**（标记文件不存在，**`PLAN-BASE.exit` 连文件都没有**） |

⇒ **gate 对 PLAN-BASE 的落点成立**：它就落在 SRC-02 与 PLAN-BASE 之间，gate 不过，下游**一条都不跑** ✅。

**门本身的核对项**（我读实现逐条对照回执，全部相符，且**比"互等"更强**）：`TRIPLET_INCOMPLETE`、`RECEIPT_NOT_PASSED`（外层 exit≠0）、`RECEIPT_STDERR_NOT_EMPTY`（通过的收据 stderr 必须空）、`STAGE_MISMATCH` / `WRONG_ROOT`、`INNER_EXIT_MISMATCH`（绑定里的 `verifier_exit`）、`EVID_NOT_DECLARED` / `STALE_ROUND`（旧轮三联拷进新根被拒）、`CONTRACT_BYTES_DIFFER` / `TEMPLATE_BYTES_DIFFER` / `VERIFIER_BYTES_DIFFER`（**逐项对冻结权威比**，不是三条收据互相相等）、`EXPECTED_SET_SIZE_MISMATCH` / `EXPECTED_SET_DIGEST_MISMATCH`。
**它只是证据消费规则**：只读三联、只给 PASS/STOP，不发明门、不授权、不起第二套状态 ✅。

---

## 5. 发现（按严重性）

### MAJOR-1（实际入口切换层，不是离线层）：冻结的授权载体指向**旧四件**，且账本里**没有 N-GATE**

- 唯一一份「实际入口替换契约」是上一票的 `docs/process/V2_NL011_EXECUTION_ENTRY_R1/EXECUTION_ENTRY_REPLACEMENT_CONTRACT_R1.json`，**本票未改它**（回执自陈「上一票九件逐位未变」✅）。它的 `entry_contract` 里：
  - `entry_file = source_check_entry.mjs`、`entry_sha256 = 01a2b075…`、冻结输入 = `EXECUTION_SOURCE_TEMPLATE_R1.json`@`281d58eb…`、`CLOSURE_MANIFEST_CANDIDATE_R1.json`@`26ae65b5…`、`verify_source_lock.r2.mjs`@`1106c118…`；
  - 而本候选是**另一套**：`source_check_entry.v2.mjs`@`bd98b2dd…`、`verify_source_lock.v2.mjs`@`e1739496…`、`SOURCE_LOCK_TEMPLATE_R1.json`@`f7c7ba59…`、`SOURCE_LOCK_ROOT_CONTRACT_R1.json`@`506b036f…`。
  - 该契约的**旧 ID → 新 ID** 表覆盖 N-00a…N-00d / N-10 → SRC-00 / SRC-01 / SRC-02，**`N-GATE` 出现 0 次** ⇒ **那道门不在被授权的账本序列里**。
- 我扫了整个文档树：**除冻结清单本身外，没有任何文件点名 v2 四件**（`grep -rl "source_check_entry.v2|verify_source_lock.v2|SOURCE_LOCK_ROOT_CONTRACT_R1"` 只命中冻结清单与候选目录自身）⇒ 本候选**没有**自己的替换契约。
- **后果**：若 MAIN 依据现存那份替换契约签发入口切换授权，被写进授权的字节是**旧四件**，而被执行的将是 v2；而且账本里**没有 N-GATE** ⇒ 一道已实现、已离线证明的门会在真实窗口里**不被执行**。
- **最小修复**：出一份**替换契约 R2**（或修订现有一份），写明：v2 四件的冻结字节、**N-GATE 这一步**在 SRC-02 与 PLAN-BASE 之间的落点与三联归属、每根预期子集的合同绑定、以及 A-2 产物因 PREP 闭包变化而**重冻**的说明。

### MAJOR-2（实际入口切换层）：N-GATE 的 `--contract` **可缺省** ⇒ 三道核对被**静默跳过**

MAIN 中间核对指出，我核实并**实测复现**了：

- `n_branch_gate.mjs` 的用法串写的是 `[--contract <file>]` ⇒ **可缺省**；`run()` 里 `contractSha256` 与 `contract` 在缺参时都是 `undefined`。
- `judge()` 里三处核对被 `undefined` 短路：
  - `if (contractSha256 !== undefined && binding.contract_sha256 !== contractSha256)` ⇒ **`CONTRACT_BYTES_DIFFER` 不再执行**；
  - `if (contract !== undefined) { …EXPECTED_SET_SIZE_MISMATCH… EXPECTED_SET_DIGEST_MISMATCH… }` ⇒ **每根预期集的两道核对整体不再执行**。
- **门自己**只对**模板**与**验证器**用自己那份冻结表（`FROZEN_INPUTS`，从入口 import）核对；**对合同它不核对**——它只把「传进来的那个文件」当作权威。

**实测三种调用**（我铺出三根、在临时目录里跑）：

| 调用 | 实测 |
|---|---|
| **不带 `--contract`** | **verdict = PASS，exit 0**，输出里只有 `"contract_sha256": null` —— 三道核对**静默跳过**，**没有任何失败项** |
| 带**冻结合同** | PASS，exit 0（文档化的用法）✅ |
| 带**被篡改的合同** | STOP：`CONTRACT_BYTES_DIFFER:SRC-00/01/02`，exit 1 ✅ |

⇒ **「逐项对冻结权威核对」只在传了 `--contract` 时成立**；而**不带它也能判绿**，且唯一的痕迹是 JSON 里一个 `null`——账本消费者若不看这一行就**读不出这道门被削弱了**。
⇒ 这与本项目此前修掉的「`--template` 可缺省 ⇒ 静默降级判绿」是**同一类**缺陷，只是这次落在门这一侧。

**最小修复（两条任选，建议两条都做）**：
1. 把 `--contract` 改成**必填**（缺省/缺值 ⇒ 用法错误 exit 2），与 R2 验证器对 `--template` 的处理一致；
2. 让门**自己**把传入合同的摘要与 `FROZEN_INPUTS["SOURCE_LOCK_ROOT_CONTRACT_R1.json"]` 比对（它已经为模板与验证器这么做了）⇒ 即使传错文件也被拒，且预期集两道核对**永不可能**被跳过。

### MINOR-1：共享身份模块的头注释**对外受审覆盖面的表述过宽**

`nl011-v2-materialize-fix-identity.ts` 的头注释说 `current` 是「an external review pinned and passed（…R4/source-sha256.txt…）」，但 **R4 的 `source-sha256.txt` 只列了 `materialization-store.ts`、`materialize-service.ts` 与四个测试文件**，**不含 `comparison-identity.ts`**。该文件的 `87e277d1…` 的出处是 **R7 §4.3 的观察值**（值与树一致 ✅，但那不是一次独立复核）。建议把头注释改成**逐文件**注明出处（`materialize-service.ts` → R4 受审复核；`comparison-identity.ts` → R7 §4.3 观察值 + 树字节）。

### MINOR-2：新的模板**没有复述** `$NODE_BIN` 的 **T-03** 出处

新模板写明「SRC-00 在 A-1 只读窗内（W-0/ENV/T 采集之后、读源码树之前）」并使用 `$NODE_BIN` ✅，但 `T-03` 在模板里**出现 0 次**；「NODE_BIN 取自 T-03、N-11/N-12/T-22 不得作 A-1 前置」这条只写在**上一票那份已被 MAJOR-1 指出陈旧的契约**里。⇒ 建议把这条**出处链**写进新模板或新的替换契约（与 MAJOR-1 一并处理）。

### 记录项：PREP 的字节闭包与 identity 变了

PREP 多复制两个文件（预览模块 + 共享身份模块）⇒ **A-2 的 candidate/PREP 产物需要重冻**，且 MAIN 需知情（回执 §6.1 已自陈，与 R7 §4.7「CAND/PREP 字节闭包由 A-2 形成」一致）✅。

### 已核实、不构成问题的一项

「既有 verdict 标题逐字保留」的核对我做了：**这三个标题只出现在 driver 与历史回执里**，没有任何测试或门按文本消费它 ⇒ 保留标题是安全的（回执 §2.2 的说法属实）。

---

## 6. 三层的明确区分（本票点名）

| 层 | 状态 | 说明 |
|---|---|---|
| **离线闭合** | ✅ **成立** | B1/B2/B3 三处运行阻塞闭合；每根预期子集与 N 门消费可离线复跑；39 条用例全绿；真实复制表 83/56/66 与独立重算逐根相同。 |
| **实际入口切换** | ⛔ **未就绪** | 缺一份**点名 v2 四件 + N-GATE 步骤 + 每根子集**的冻结替换契约（MAJOR-1）；A-2 产物需因 PREP 闭包变化而重冻。 |
| **执行授权** | ⛔ **未授予** | 本候选不构成授权；A-1…A-5 未签发；**真实窗口仍走旧路径**——R7 的 N-00c / N-10 仍写死 `len(...)==28`，新模板与新入口都**尚未被接入**执行账本。 |

---

## 7. 下一步（按顺序）

1. **出替换契约 R2**：写明 v2 四件的冻结字节（`source_check_entry.v2.mjs`@`bd98b2dd…`、`verify_source_lock.v2.mjs`@`e1739496…`、`SOURCE_LOCK_TEMPLATE_R1.json`@`f7c7ba59…`、`SOURCE_LOCK_ROOT_CONTRACT_R1.json`@`506b036f…`）、**N-GATE** 在账本中的落点（与三联归属、失败即 STOP）、每根预期子集的绑定、以及 **`$NODE_BIN` 取自 T-03** 的出处链（MINOR-2 一并处理）。
2. **把 N-GATE 的合同绑定改成强制**：`--contract` 必填（缺省 ⇒ 用法错误 exit 2），并让门自己把传入合同的摘要与 `FROZEN_INPUTS["SOURCE_LOCK_ROOT_CONTRACT_R1.json"]` 比对（MAJOR-2 两条都做 ⇒ 预期集两道核对永不可能被跳过）。
3. **重冻 A-2 产物**（PREP 多两个文件 ⇒ 闭包与 identity 变），并让 MAIN 知情。
4. **修 MINOR-1**：共享身份模块的头注释改成**逐文件**注明外部受审出处（`materialize-service.ts` → R4 复核；`comparison-identity.ts` → R7 §4.3 观察值 + 树字节）。
5. 上述完成后**重跑**本票 39 条用例与本复核的 §4/§5 反例复现，再交未参与者复核；本票新增的两件实施树文件（共享身份模块、定向用例）目前**尚无独立复核**。
6. **候选 ≠ 已切换**：R7 的 N-00c/N-10 仍写死 28，**实际窗口仍走旧路径**，直到 MAIN 授权并重冻。

---

## 8. 未运行项与不签

- **未运行**：真实窗口、A-1…A-5、H5、EXECUTE、Route B、**正式 PLAN / PLAN-BASE**、runtime freeze、Host、渲染、媒体、GPU、下载、任何数据库写入、任何 Git 写入。§4 里的 PLAN-BASE 是**受控替身**（只 touch 一个标记文件）。
- **只写**了本文一个文件：`docs/process/V2_NL011_RUNTIME_WIRING_INDEPENDENT_REVIEW_R1.md`。候选十五件、上一票九件、R7/R8/R9 历史与实施树**全程只读**。
- 本复核**不签** NL-011 readiness、**不签** H5、**不放行**任何阶段、**不代签**人验、**不代签**闭包与原生身份的任何独审结论。
