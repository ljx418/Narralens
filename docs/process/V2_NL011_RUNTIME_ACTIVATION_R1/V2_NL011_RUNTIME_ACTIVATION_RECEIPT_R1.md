# NL-011 · 运行激活（正式入口替换合同）· worker 回执 R1

日期：2026-12-14（Asia/Shanghai）
任务：Orca Task `task_a6d19c363e69`（Dispatch `ctx_1c8735670813`）· ClaudeCode
依据票：`docs/process/V2_NL011_RUNTIME_WIRING_INDEPENDENT_REVIEW_R1.md`（最终回执 SHA `5be2901ba66604f6819042a2f53210a078acc893359acbcfdd3b74e7e60264ee`，确认两项 MAJOR）与 `docs/process/V2_NL011_RUNTIME_WIRING_TICKET_R1.md`
写入范围：**仅** `docs/process/V2_NL011_RUNTIME_ACTIVATION_R1/`（新建）
实施根：`C:\workSpace\videoWorkLine\Narralens-agents\main-integration`（本票**只读**；HEAD `fe665c32c491d2acc526fa4f05d334e58e436041` 未动）

**状态：候选与离线验证已交付，不是验收结论。** 不签任何阶段 PASS、不自签独立外审、不代签人验；**未启动真实窗口、Host、PLAN/H5、渲染，未写库，未做任何 Git 写入。**

---

## 0. 摘要

独审的两项 MAJOR 与两项 MINOR 已在**一份可被 A-1/A-2 具名授权引用**的正式合同里闭合：

| 发现 | 处置 | 证据 |
|---|---|---|
| **MAJOR-1** 冻结的授权载体指向**旧四件**，账本里**没有 N-GATE** | 新增**正式入口替换合同** `V2_NL011_RUNTIME_ACTIVATION_CONTRACT_R1.json`：点名**新入口 / gate / 合同 / 模板 / 验证器**及其字节摘要，给出**实际命令**、**EVID** 归属、**T-03 顺序**，把 N-00a…N-00d / N-10 映射到 SRC-00 / SRC-01 / SRC-02 **并新增 N-GATE 这一步** | §2.1；离线集成用例**直接消费合同里的命令与顺序**（4/4） |
| **MAJOR-2** N-GATE 的 `--contract` **可缺省** ⇒ 三道核对被静默跳过 | 激活版 gate **v3**：**不接受 `--contract`**，**从自己所在目录按精确文件名固定加载**受审合同，并与其**授权摘要**比对；不符/缺失 ⇒ **不回答**（exit 3）。合同字节核对与每根预期集两道核对**再也不可能被跳过** | §2.2；gate 用例 9/9 |
| **N-GATE 无正式命令行与下游约束** | 合同的 `steps[]` 就是**账本入口本身**（顺序 + 命令行 + **每步的 guard**）；`PLAN-BASE` 的 guard 写明「**只有 N-GATE 退出码为 0 才可运行**」；gate 的输出也印出同一条约束 | §2.3；负支实测 PLAN-BASE **连 exit 文件都没有** |
| **MINOR-2** 新模板未复述 **T-03** 出处 | 合同的 `variables` 与 `ordering.t03_note` 写明：`$NODE_BIN` 取自 **T-03**、`$SHA256SUM_BIN` 取自 **T-07**；**N-11 / N-12 / T-22 是 A-2 链证据，不得作 A-1 前置** | §2.4 |
| **MINOR-1** 共享身份模块头注释的受审覆盖面表述过宽 | 该文件在**冻结的 15 件**内 ⇒ **不改它**；改由合同的 `provenance_correction` **逐文件**给出准确出处：`materialize-service.ts` ← R4 受审复核；`comparison-identity.ts` ← **R7 §4.3 的只读观察值**（无独立复核） | §2.5 |

**冻结的 15 件与全部历史材料逐字节未动**（`sha256sum -c …FREEZE_R1.sha256` ⇒ **15/15 OK, exit 0**）；实施根**零写入**。

---

## 1. 交付物（SHA-256）

**新建目录 `docs/process/V2_NL011_RUNTIME_ACTIVATION_R1/`（五件）**：

| 文件 | SHA-256 | 性质 |
|---|---|---|
| `V2_NL011_RUNTIME_ACTIVATION_CONTRACT_R1.json` | `03ec9b14593ea7c8affff939bea2653d2f67944607685562b7a7607a4eafb3de` | **正式入口替换合同**：新入口 / gate / 合同 / 模板 / 验证器 + 摘要 + 实际命令 + EVID + T-03 顺序 + `steps[]` 账本入口 |
| `n_branch_gate.v3.mjs` | `ab6d0996ad46a3fee8cce6e5c8d4d700a04e5434e1d6a0e5e4b33e2cce2a9ddd` | **激活版 N 门**：固定加载同目录受审合同并核授权摘要 |
| `SOURCE_LOCK_ROOT_CONTRACT_R1.json` | `506b036fa164b456712cb7b60a470a5d753ceb75b59a894664fd988a6246aa91` | 每根预期子集合同（**与冻结候选目录里的同名文件逐字节相同**，供 gate 从同目录加载） |
| `n_branch_gate.v3.test.mjs` | `49bbc84b6ab399460923ab03d8365aa251ae179a842fc2a9ffd1d9b0bf6c6fe3` | gate 离线场景（9 条） |
| `activation_ledger_integration.test.mjs` | `ffbd67592ce4c62d78b9b02b4e409e250b4a924a9710f0e7297a9f52e387cc0f` | 账本集成（5 条）：**消费合同里的命令与顺序** + R7 原样 `run_step` |
| `V2_NL011_RUNTIME_ACTIVATION_RECEIPT_R1.md`（本件） | 见交付消息（不能内含自身哈希） | 回执 |

**被点名但**不复制**的组件**（合同按路径与摘要引用，字节在冻结处）：

| 组件 | 路径 | SHA-256 |
|---|---|---|
| 新入口 | `docs/process/V2_NL011_RUNTIME_WIRING_R1/source_check_entry.v2.mjs` | `bd98b2dd5fb2eeefdc0f6ffb78b819c822dd5daf26114a65a40b513c02c78f4e` |
| 模板 | `docs/process/V2_NL011_RUNTIME_WIRING_R1/SOURCE_LOCK_TEMPLATE_R1.json` | `f7c7ba59007ccd42eaac416fc699917cd9a16e2e6e2704dd18bbdefe1ce5cf12` |
| 验证器 | `docs/process/V2_NL011_RUNTIME_WIRING_R1/verify_source_lock.v2.mjs` | `e1739496b56f3a8d01ded411c57c235265546b72d90b7cb879fc58b8ee9b4956` |

**实施树四件**（复制名单、共享身份权威、driver、prepare）在本票**只读**，其摘要登记在合同的 `named_components.implementation_items`，供授权引用。

---

## 2. 逐项处置

### 2.1 MAJOR-1 · 授权载体（合同的 `named_components` / `commands` / `steps` / `replaced_commands`）

合同点名 **v2 四件 + 激活版 gate** 的字节摘要，给出**实际命令**（`commands`）与**实际顺序**（`steps`）：

| 步 | 命令 | 时点 |
|---|---|---|
| `SRC-00-pre` | `run_step SRC-00-pre "$CHECKOUT" "$SHA256SUM_BIN" -- "$ENTRY_FILE"` | A-1 窗内，ENV/T 之后 |
| `SRC-00` | `run_step SRC-00 "$CHECKOUT" "$NODE_BIN" "$ENTRY_FILE" --stage checkout --root "$SOURCE_ROOT"` | 同上，读源码树之前 |
| `SRC-01` | `run_step SRC-01 "$CHECKOUT" "$NODE_BIN" "$ENTRY_FILE" --stage cand --root "$CAND/repo"` | A-2 之后 |
| `SRC-02` | `run_step SRC-02 "$CHECKOUT" "$NODE_BIN" "$ENTRY_FILE" --stage prep --root "$PREP/repo"` | A-2 之后 |
| `N-GATE` | `run_step N-GATE "$CHECKOUT" "$NODE_BIN" "$GATE_FILE" --evid "$EVID" --checkout "$SOURCE_ROOT" --cand "$CAND/repo" --prep "$PREP/repo"` | SRC-02 之后、PLAN-BASE 之前 |
| `PLAN-BASE` | `run_step PLAN-BASE "$PREP/repo" plan_driver PLAN-BASE` | **仅当 N-GATE exit 0** |

R7 的 `run_step` 形状（`run_step <ID> <CWD> <cmd...>`，`shift 2` 后直接执行 `"$@"`）在合同里写明：**CWD 与命令之间不插单独的 `--`**（`SRC-00-pre` 里的 `--` 是 **sha256sum 自己的**参数分隔符）。

旧 → 新映射：N-00a/N-00b/N-00c → **SRC-00**；N-00d → **SRC-00/SRC-01/SRC-02**；N-10 → **SRC-01/SRC-02**；**（新增）N-GATE**。**其余 N 门（N-01…N-10 未被替换者、N-11、N-12、N-13）保持原样**，授权边界（RES-01、G-01/G-04/G-05/G-06/G-07/G-08、A-1…A-5 的顺序、EVID 唯一根与三联规则）**未动**；H5 与 Route B **保持未运行、未授权**。

### 2.2 MAJOR-2 · N-GATE 的合同不能缺省（`n_branch_gate.v3.mjs`）

- **不接受 `--contract`**：传了即**用法错误 exit 2**（离线用例实测）⇒ 门**无法被指向别处的合同**。
- **固定加载**：从**自己所在目录**按精确文件名 `SOURCE_LOCK_ROOT_CONTRACT_R1.json` 读取；字节与**授权摘要**不符 ⇒ **不回答**（exit 3，`CONTRACT_BYTES_DIFFER`）；文件缺失 ⇒ exit 3（`CONTRACT_MISSING`）。
- 因此合同的字节核对与**每根预期集的两道核对**（大小与摘要）**再也不可能被跳过**：合同不加载 ⇒ 门不回答；加载了但不是受审的那一份 ⇒ 门不回答。
- 其余核对逐项保留并**逐项对冻结权威**（不是三条收据互相相等）：三联完整、外层 exit=0 且绑定 `verifier_exit`=0、通过的收据 stderr 必须为空、绑定的 EVID/舞台/根、合同/模板/验证器字节、预期集大小与摘要。

### 2.3 N-GATE 的下游约束（合同的 `steps[].guard`）

合同的 `steps[]` **就是账本入口本身**：每一步有顺序、命令行与**前置门**。`PLAN-BASE` 的 `guard = {step: "N-GATE", exit_code: 0}` ⇒ **gate 不通过，下游一条都不跑**。这不是消费者的自觉，是**合同里的一条数据**；离线集成用例正是按这份 `steps` 生成脚本并**在运行期**读 `N-GATE.exit` 来决定 PLAN-BASE 是否执行 ⇒ 负支实测：`PLAN-BASE.exit` **连文件都没有**。

**STOP 必须传到阶段 shell**，而不只是「让下游那一步安静地不出现」：载体是**门自己的 exit 文件**（非零），阶段 shell 读它并据此判该轮作废；guard 分支还会把拒绝说明**打印到 shell 的输出**里。离线用例对两支负例都断言：门步骤的 exit 文件**非零**、shell 输出里**含 guard 的拒绝说明**、且 `PLAN-BASE.exit` **不存在**。

**EVID 必须显式到达入口**（否则门会拿到 `evid: null` 而误判「本轮未声明」）：合同的正式命令把 `NL011_EVIDENCE_DIR=$EVID` 经账本已绑定的 **`$ENV_BIN`** 传给**每一次**入口调用 ⇒ 不依赖账本 shell 有没有 `export EVID`；离线用例按同一份命令生成脚本，并断言**三条收据的绑定行都带本轮 EVID**。

### 2.4 T-03 与 EVID 的出处链（合同的 `variables` / `ordering`）

- `$NODE_BIN` = **T-03 已采集**的 Node 绝对路径；一切调用都用它，**不得**用 PATH 里的 node。
- `$SHA256SUM_BIN` = **T-07 已采集**的 sha256sum。
- `$EVID` = 本轮唯一证据根；三联写入 `$EVID/steps/`；**入口把 EVID 写进绑定行**（从账本的环境取），门据此**拒绝旧轮三联拷进新根**。
- 顺序：**W-0 → ENV/T 采集（T-03/T-07）→ SRC-00-pre → SRC-00 → A-2 产 CAND/PREP → SRC-01 → SRC-02 → N-GATE → PLAN-BASE**。**N-11 / N-12 / T-22 是 A-2 链的证据，不得作 A-1 前置**（它们保持原样）。

### 2.5 逐文件出处更正（合同的 `provenance_correction`）

| 文件 | 期望值出处 |
|---|---|
| `src/host/materialize/materialize-service.ts` | **R4 受审复核**（`NL011_TOOL_PROVENANCE_INTEGRATION_R4/source-sha256.txt`，PASS B0/M0/m0） |
| `src/host/materialize/comparison-identity.ts` | **R7 §4.3 的只读观察值** + 树字节一致；**没有**独立复核 |

共享身份模块本身在**冻结的 15 件**内，本票**不改它**（避免为一句注释去重冻实施树），更正写在合同里。

---

## 3. 命令与结果（全部离线、只读；无窗口、无 Host、无 PLAN/H5、无渲染、无库写入、无 Git 写入）

| # | 命令 | 退出码 | 结果 |
|---|---|---|---|
| 1 | `node n_branch_gate.v3.test.mjs` | **0** | **`9/9`**：完整轮 PASS 且印出下游约束；合同固定加载且核授权摘要；**合同被换 ⇒ 不回答（exit 3）**；**合同缺失 ⇒ 不回答**；**不接受 `--contract`（exit 2）**；预期集核对恒执行；三类字节不符；三联/退出码/stderr/旧轮/错根/错舞台；绑定行定位 |
| 2 | `node activation_ledger_integration.test.mjs` | **0** | **`5/5`**：合同自己的顺序与命令就是账本跑的；**正支**门通过且下游替身**被调用**；**篡改一根** ⇒ 门非零、**STOP 传到阶段 shell**（其 exit 文件非零，且 shell 输出里带 guard 的拒绝说明）且 **PLAN-BASE 从未被调用**；**换合同** ⇒ 门不回答（exit 3）、**STOP 同样传到 shell**、**PLAN-BASE 从未被调用**；**EVID 显式到达入口**（三条收据的绑定行都带本轮 EVID） |
| 3 | `sha256sum -c Narralens/docs/process/V2_NL011_RUNTIME_WIRING_FREEZE_R1.sha256`（工作区根） | **0** | **15/15 OK** —— 冻结的 15 件逐字节未动 |
| 4 | `git rev-parse HEAD` / `git status --porcelain \| wc -l`（实施根） | 0 | `fe665c32…` / **477** ⇒ 本票**零写入** |
| 5 | 复跑冻结候选的既有离线用例（每根验证器 12/12、入口 8/8、gate 11/11、账本集成 3/3、实现树 5/5） | 0 | **39/39** 全绿（本票**未改**它们） |

**复现命令**：

```
cd /mnt/c/workSpace/videoWorkLine/Narralens/docs/process/V2_NL011_RUNTIME_ACTIVATION_R1
node n_branch_gate.v3.test.mjs
node activation_ledger_integration.test.mjs
cd /mnt/c/workSpace/videoWorkLine
sha256sum -c Narralens/docs/process/V2_NL011_RUNTIME_WIRING_FREEZE_R1.sha256
```

---

## 4. 实际窗口未跑项（逐条保留 NOT_RUN）

| 项 | 状态 |
|---|---|
| 真实窗口的 SRC-00-pre/SRC-00/01/02/N-GATE 执行与三联 | **NOT_RUN**（无窗口、无授权；本轮的根是按合同复制范围离线铺出的替身） |
| A-1 只读观察窗（A1-E1…A1-E10） | **NOT_RUN / 未签发** |
| A-2 产出的**真实** CAND/PREP | **NOT_RUN**；且 PREP 的字节闭包因多复制两个模块而**变了 ⇒ A-2 产物需要重冻**（MAIN 需知情） |
| 正式 PLAN / PLAN-BASE / Route B / H5 | **NOT_RUN / 未授权**（PLAN 在离线用例里只是**受控替身**） |
| 外部工具锁 T-01…T-22 的绝对路径/版本/SHA | **NOT_RUN**（N-11/N-12/N-13 保持原样） |
| 原生 Chromium 的实际启动样本；既有库的受控只读重开 | **NOT_RUN / OPEN**（原生线、迁移兼容线，不在本票范围） |
| Host / 渲染 / 媒体 / GPU / 下载 / 写库 / Git 写入 | **NOT_RUN**（未启动、未渲染、未写库、未下载、未做任何 Git 写入） |

---

## 5. 剩余风险与待 MAIN 决定

1. **本合同与激活版 gate 需要 MAIN 冻结与独立复核**：本件的作者是上一票与本票的实现者，**不得自签**；本包的独立复核须由未参与者做。
2. **A-2 产物需重冻**（PREP 字节闭包变了），且 **MAIN 需知情**：这会影响 A-2 的候选/准备字节与 identity。
3. **本合同取代的是上一票那份替换契约的「授权载体」地位**，那份契约保持原字节不动（历史）；引用它签发授权会写错字节、且账本里没有 N-GATE。
4. **`steps[]` 是合同的账本入口**：谁执行 A-2 的 N 分支，就必须**按这份 `steps`** 跑，而不是另写一份条件；若窗口另有实现，须逐条对 `steps` 核对。
5. **旧轮三联**已被门拒绝（`STALE_ROUND`），但**跨轮复用**尚无受审机制；若 MAIN 需要，另立规则。

---

## 6. 结论

**本票通过（候选 + 离线自验）。** 两项 MAJOR 与两项 MINOR 已闭合：正式入口替换合同可直接被 A-1/A-2 具名授权引用；N-GATE 固定加载同目录受审合同并核授权摘要，不可缺省、不可换字节、不可跳过核对；下游约束写在合同的 `steps[].guard` 里，负支实测 PLAN-BASE 从未被调用；T-03 出处与逐文件出处更正已写明。冻结的 15 件与全部历史**逐字节未动**，实施根**零写入**。

**本件不签** NL-011 readiness、**不签** H5、**不放行**任何阶段、**不代签**任何独立外审；**不构成**运行窗口的授权。
