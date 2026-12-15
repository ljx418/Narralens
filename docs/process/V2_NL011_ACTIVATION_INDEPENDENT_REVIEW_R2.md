# NL-011 · MAIN R2 激活候选 · 独立复核 R2（未参与者，复用 R1 席）

- 任务：Orca Task `task_75ad056af2ac`（Dispatch `ctx_c9cf81e0cb76`）· 独立复核席
- 复核者身份：**未参与 R2 实施**（R2 实施席：`task_4e5192fdfde9` / `ctx_6063082a5f86`）。本席只做过 R1 独审（`docs/process/V2_NL011_ACTIVATION_INDEPENDENT_REVIEW_R1.md`，SHA `3d01391c…`），不参与 R2 的任何实施或自签。
- 日期：2026-12-15（Asia/Shanghai）
- 工作树：`/mnt/c/workSpace/videoWorkLine/Narralens`（Windows：`C:\workSpace\videoWorkLine\Narralens`）；复核时 HEAD = `abbba82`（"Freeze NL-011 single-tree activation R2 and isolate scope snapshots for review"）
- 限制遵守：全程**离线**、**临时目录**、**单线程**；未启动 Host/GPU/浏览器、未下载、未渲染、未跑 A-1…A-5、PLAN、Route B、H5；未做任何 Git 写入；未改产品源码；未改任何候选件。**唯一新增文件是本件。**

---

## 0. 前置校验（漂移即拒绝）

| 项 | 期望 | 实测 | 判定 |
|---|---|---|---|
| `docs/process/V2_NL011_MAIN_FREEZE_R2.json` 的外部给定 SHA-256 | `c72af5bc38b0a62388905d59502fcaf9998dc236baeed302a6843e9cca075187` | **完全一致** | ✓ 不拒绝 |
| `files`（13 件，包目录 `docs/process/V2_NL011_RUNTIME_ACTIVATION_R2/`） | 逐件 SHA-256 | **13/13 一致** | ✓ |
| `dependencies`（5 件） | 逐件 SHA-256 | **5/5 一致** | ✓ |
| `source` = `f23af6546df4047f7e3297c3204e59b0e134f011` | 存在 | 存在 | ✓ |
| 原 R1 独审件 `docs/process/V2_NL011_ACTIVATION_INDEPENDENT_REVIEW_R1.md` | `3d01391c…` | **一致**（MAIN 未改动我的 R1 回执） | ✓ |
| 原 R1 冻结清单 `docs/process/V2_NL011_MAIN_FREEZE_R1.json` | `170cff89…` | 一致 | ✓ |
| R7 正文 `…/NL011_H5_PREPARATION_READINESS_R7.md` | `ffeebed41…` | 一致 | ✓ |
| R7 工具锁模板 `…/NL011_R7_TOOL_LOCK_TEMPLATE.json` | `127885170…` | 一致 | ✓ |
| MAIN 单树补充 `docs/process/V2_NL011_EXECUTION_DEPENDENCIES_R1.md` | `2acbdae4…` | 一致 | ✓ |

**结论：R2 冻结清单无漂移，依赖链无漂移 ⇒ 受理复核，不拒绝。**

---

## 1. 裁决一：R2 激活候选（对 F-1…F-6、83/56/66、50 边、入口预校验与同包绑定、真实 R7 run_step、完整失败传递与拒绝旧回执、禁止替身推导生产通过）

### 裁决一 · 结论：**PASS（条件通过）** —— 候选本身可被 MAIN 冻结并被 A-1 具名授权引用；附 4 条必须随冻结一起记录的条件（C1…C4，见 §1.8）。本裁决**不签**任何阶段 PASS、**不签**运行授权、**不代签** A-1。

### 1.1 F-1…F-6 逐条处置（对照我 R1 独审的六条发现）

| R1 发现 | R2 处置 | 本次独立实测 | 判定 |
|---|---|---|---|
| **F-1（阻塞）** checkout 83 项中 2 行摘要因迁移提交 `3e09f36` 失配 | 按 MAIN《修复范围》指定摘要更新**仅这 2 行** | 合同 R2 vs 合同 R1：83 行同路径集，**摘要变化恰 2 行**（`offline-guard.test.ts` → `8bcd22fc…`、`tests/wave2/m4a/harness.ts` → `d5b817cf…`），与 MAIN 指定值**逐字相同**；**其余 81 行与 R1 逐字节相同**；R2 的 83 行对**当前真实树 83/83 命中** | **闭合** |
| **F-2（次要）** R1 冻结清单 5 条路径仍指已移除的根 | 只**记录**重映射与实测，R1 文件逐字节不动 | 原样自检仍为 **10 OK / 5 FAILED（exit 1）**；按 `Narralens-agents/main-integration/ → Narralens/` 重映射后 **15/15 一致、字节变化 0**（与合同 §unmigrated_paths 声明一致）；R2 包内**无**旧前缀残留 | **记录，未改（符合 R1 的处置约定）** |
| **F-3（次要）** 入口自身字节无任何执行断言绑定 | 三向绑定 B1/B2/B3 | B1：包校验器读**包外**受审清单（MAIN 冻结件）逐件核对；B2：门在回答前 `verifyEntryBytes()`；B3：入口绑定行申报 `entry_sha256`，门逐条核对（`n_branch_gate.v4.mjs:126`、`:182-185`、`:232`；`source_check_entry.v3.mjs:153`）。实测：入口对真实树打印 `entry_sha256=6e9d8e9d…`；门用例"入口被替换 ⇒ 不回答（exit 3）""收据由别的入口产出 ⇒ STOP ENTRY_BYTES_DIFFER""收据不申报入口 ⇒ STOP ENTRY_DIGEST_NOT_DECLARED" | **闭合** |
| **F-4（次要）** 模板与合同两处命令源 | 删 `commands` 副本，模板沉默 | 合同**无 `commands` 键**（消费者亦在 `activation_ledger_consumer.mjs:196-198` 拒绝带副本的合同，exit 2）；模板**不含** `run_step` / `--stage` / `plan_driver` 任一字符串；合同 `steps` 是唯一载体（6 条） | **闭合** |
| **F-5（提示）** PREP 预期集只绑定部分 lane 复制件 | 逐条列明权威集合与未绑定件 | 独立复算：`lane_runtime_files` 28 件中 **12 件是合同行（摘要绑定）、16 件只由名字在闭包里保证**；合同 §authoritative_set_and_evidence_boundaries 列的 16 项与我独立复算**逐条相同** | **闭合（按提示级记录）** |
| **F-6（提示）** 清单 `source` 已不是 HEAD | 写明本轮实际 HEAD | 合同 `produced_by.source_tree_head = 70ce08f…`；`git diff 0ed3851 70ce08f -- src contracts tests tools fixtures` **为空**（产品源码未变，仅 docs 变）⇒ 该声明成立 | **闭合** |

### 1.2 83/56/66 与 50 边（独立复算）

```
R1 合同 vs R2 合同：rows 83/83（同路径集）；roots.cand 逐字节相同；roots.prep 逐字节相同；edges 50 条逐字节相同；source_only 17 条逐字节相同
R2 合同 rows × 真实树：83/83 命中（0 缺失 / 0 摘要错）
roots.checkout 83 / roots.cand 56 / roots.prep 66：全部路径在真实树中存在（0 缺失）
rows[i].expected_roots ↔ roots 成员关系：矛盾 0
合同 roots/rows/edges 的规范摘要（verifier 的 contractContentDigest）= 5acc648d7099096eaba624c9257369ad35d9e8b06dc4d249301b219046d2e952
  → 与模板 manifest.content_sha256、合同 named_components.contract.content_sha256 三处一致
入口实跑（真实树，checkout 根）：expected=83 rows=83 edges=50 checked_edges=50 edges_not_checkable_here=0 → verifier_exit=0, exit 0
```

R2 与 R1 的差异**只有**那 2 行摘要；集合、关系、来源专属清单均未动 —— 符合 MAIN《修复范围》"只允许替换两条已核对的 checkout 来源摘要"。

### 1.3 入口预校验与同包绑定

- `SRC-00-pre` 的命令：`run_step SRC-00-pre "$CHECKOUT" "$NODE_BIN" "$PACKAGE_CHECKER" --manifest "$REVIEWED_LIST" --package-dir "$PACKAGE_DIR"` —— 预校验**在执行任何一步之前**、**从包外**读 MAIN 冻结件、**逐件**重算摘要。
- **用 MAIN 的真实冻结件实测**（非替身）：
  `node …/verify_activation_package.v1.mjs --manifest docs/process/V2_NL011_MAIN_FREEZE_R2.json --package-dir docs/process/V2_NL011_RUNTIME_ACTIVATION_R2`
  → `listed:13 matched:13 missing:0 mismatched:0 verdict:"MATCH"`，**exit 0**。**A-1 的这道预校验现在就能用真清单跑通。**
- 同包绑定：消费者强制 `$PACKAGE_DIR == dirname($ENTRY_FILE) == dirname($GATE_FILE)`，且入口/门/包校验器/合同**必须**是本包受审文件名（`REVIEWED_FILE_NAME_VIOLATED` / `REVIEWED_FILE_LOCATION_VIOLATED`，exit 2）；入口只按精确文件名从**自己所在目录**加载合同/模板/验证器，门只按精确文件名从**自己所在目录**加载合同与入口 ⇒ 被校验的正是**实际被执行的那一份**。
- 写集：入口 / 门 / 包校验器 / 验证器**四个可执行件均无任何写调用**（grep 无 `writeFileSync/mkdirSync/…`）；N 分支的全部写入 = R7 `run_step` 写的 `$EVID/steps/<ID>.{stdout,stderr,exit}`。**不写仓库、不写生产根。**

### 1.4 真实 R7 run_step

- 消费者 `activation_ledger_consumer.mjs` 的 `extractRunStep()` 从 **R7 文档正文**逐字抽取 `run_step() { … }`（R7 逐字节不动；R7 本身是 MAIN 冻结件，摘要已核）。
- 我独立复算：抽取结果与 R7 正文该函数块 **逐字符相同**（567 字符，`identical: true`）。
- R7 的 `run_step` 语义我核对无误：`shift 2` 后直接执行 `"$@"`；**只 return rc、不中止账本**；复用既有 ID 返回 **73**；CWD 与命令之间不插 `--`。

### 1.5 完整失败传递与拒绝旧回执

| 项 | 实现位置 | 实测 |
|---|---|---|
| 失败码不被 echo 掩盖 | `activation_ledger_consumer.mjs:165-168`（`exit $FAILED_RC`） | MAIN 在《依赖与接收条件》§"2026-12-15 · MAIN 单树复测与冻结前缺陷"记录的旧缺陷（末尾 echo 把外层退出码洗成 0）在此**被结构上消除**：消费者进程退出码 = 首个失败步骤的码 |
| 门失败 ⇒ 下游不跑 | `:123-136` `guard_ok()` 在**运行时**从 exit 文件判前置；`:157-160` 不满足则**不执行且不写三联** | 用例：篡改根 ⇒ 该链停止、**PLAN-BASE 从未被调用**；换合同 ⇒ 入口拒加载、链停；替换入口 ⇒ 预校验失败、**其后一步都没跑**、外层退出码非 0、PLAN 替身从未运行 |
| 拒绝旧回执 | 消费者先看**本轮自身状态**（`FAILED_RC != 0` 即停，"even if an old receipt of the same name is lying around with a 0 in it"）；再要求 `$EVID/steps` **为空** | 我实测：预置一个旧 `SRC-00.exit`（内容 0）后运行消费者 → `EVID_STEPS_NOT_EMPTY:…:SRC-00.exit`，**exit 2**（拒绝运行，不把旧回执当通过） |
| 门级拒绝旧轮三联 | `n_branch_gate.v4.mjs` 按 EVID 根/阶段/根/预期集/合同·模板·验证器·入口字节逐项核对 | 用例覆盖：三联不完整、收据未过、stderr 非空、字节不符、**旧轮三联拷进新根**、错根、错舞台、内外退出码不符、预期集不符 ⇒ 全部 STOP |
| 真实 PLAN 不会误发生 | 消费者 `--plan-standin` 必填，缺失即 exit 2 | 用例："the ledger refuses to run without a plan stand-in: no real PLAN can happen by accident" |

### 1.6 禁止替身推导生产通过

- 合同 `authorization_boundaries.this_contract_grants = "**什么都不授予**"`；`prohibitions` 含"不得把本目录的候选摘要当作冻结摘要使用"；候选件自述 `not_a_freeze`；回执与候选件均把 A-1/A-2 真实窗口、CAND/PREP 真实根、T-01…T-21 采集、真实旧库读回、Chromium 样本、任何阶段 PASS、自签冻结列入 NOT_RUN。
- 合同 `entry_binding.reviewed_list_status` 明确："本轮 MAIN 尚未下发 R2 的冻结清单 ⇒ 离线验证只使用**替身**清单；替身不得被当作冻结" —— 而本次复核已用 MAIN 的**真清单**独立跑通 13/13（MATCH），替身与真清单结论一致。

### 1.7 离线复现（三组用例，独立复跑）

| 用例 | 声称 | 实测 |
|---|---|---|
| `n_branch_gate.v4.test.mjs` | 14/14 | **14/14, exit 0** |
| `activation_package_binding.test.mjs` | 15/15 | **15/15, exit 0** |
| `activation_ledger_integration_r2.test.mjs` | 9/9 | **9/9, exit 0**（正支用**真实 checkout 根**：83/83 行、50/50 边） |

回归（冻结 15 件内、需在副本上重指路径）：`nl011-v2-runtime-wiring.test.mjs` **5/5**；R1 冻结的 `n_branch_gate.test.mjs` **11/11**；R1 冻结的 `verify_source_lock.v2.test.mjs` **11/12**、`source_check_entry.v2.test.mjs` **6/8**、`entry_ledger_integration.test.mjs` **1/3** —— 这三项的失败**同源于 R1 合同那两条旧期望摘要**，属 R1 的历史期望项失配（见 C1），**不要求改 R1**。

### 1.8 裁决一附带的 4 条条件（随冻结一起记录，均不阻塞"冻结候选"本身）

- **C1（R1 历史期望项失配，承认不修）**：R1 合同与 R1 冻结的 3 组用例继续以"两行旧摘要"的方式失败。处置：**保留 R1 原字节**，不复跑即失败；复现须在**副本**上重指路径。R2 的修复只对 R2 合同生效。
- **C2（依赖字节不在预校验覆盖内）**：包校验器只读 MAIN 清单的 `files`（13 件包内文件），**不读 `dependencies`（5 件）**。真实窗口必须按 MAIN 补充第 2 条**在包外**另行核对 5 件依赖字节（R7 正文、依赖说明、R1 独审、R1 冻结清单、R7 工具锁模板）。我已核 5/5 一致，但**窗口里仍要再核一次**；SRC-00-pre 的 MATCH **不等于**依赖已核。
- **C3（机械化的失败传递只在离线消费者里）**：真实的分段执行路径仍沿用 R7 的 `run_step`（**只 return rc**），MAIN 的补充第 2/4 条要求人工"每步核对本轮 run_step 返回值与新增退出文件，非零、旧回执、缺失、矛盾均立即终止"，并明确"activation_ledger_consumer.mjs 是整段离线替身测试器，**不能代替真实分段执行**"。⇒ 消费者要求 `$EVID/steps` 为空（`EVID_STEPS_NOT_EMPTY`，exit 2），而 MAIN 补充第 4 条要求 A-2 **复用同一 EVID** 跑 SRC-01/02/N-GATE —— 届时 `$EVID/steps` 已含 W-*/C-* 三联，消费者会拒绝。**结论：机械化的 STOP 传播目前只覆盖离线替身；真实窗口的停止仍是一线操作员的义务。** 这不阻塞 A-1（只两步、可逐条观察），但**必须在 A-2 前由 MAIN 决定**真实分段执行的停止由谁机械保证。
- **C4（被替换的旧 28 行路径在 R7 冻结正文里仍留有指向）**：命令层已替换（N-00a…N-00d、N-10 → SRC-00/01/02 + N-GATE），但 R7 冻结正文的**账本登记与权威指向**未随替换更新：
  - `NL011_H5_PREPARATION_READINESS_R7.md:528`（N-13 行）前置仍写 “**N-00/N-11 完成**”——N-00 在组合里已不存在，该前置在字面上悬空（R2 合同未写明它由 SRC-00-pre/SRC-00 承接）。
  - 同文件 `:421` 的 DAG 闭合表仍列 “N-00a…N-00d、N-01…N-13、T-22”；`:525`（N-10 行）仍是 28 行断言。
  - `:114-127`（§4.5 F-2 八类对账）F2-01/F2-02 的权威仍写 §4.1/§4.3；`:129-133`（§4.6）仍指 `NL011_R7_SOURCE_LOCK_TEMPLATE.json`（SHA `86166ec4…`，**28 行**）。我实测该模板对当前树 **6 行已变**（driver/prepare/freeze + materialize-service/materialization-store/proxy-renderer），故旧 N-00c/N-10 在当前树上**必然 STOP** —— 替换是必需而非可选，但**评审侧权威仍指向旧表**。
  - 处置建议（不改 R7 字节）：由 MAIN 另出一份“旧 28 行 ID ↔ SRC-00/01/02 + N-GATE”的对照与 §4.5/§4.6 权威更新说明，供 X-5 的账本 ID 核对与 F-2 对账使用。

### 1.9 裁决一的阻塞位置（若 MAIN 决定不冻结，就落在这里）

- 真正的**执行阻塞**只有一个且已消除：F-1 的两行摘要 ⇒ 现已 83/83 命中，`SRC-00` 实测 exit 0。
- 裁决一本身**不再产生新的阻塞**；C1…C4 是**记录义务**与**后续窗口的条件**，不是 R2 候选的缺陷。

---

## 2. 裁决二：G-02 —— R7 精确正文 + MAIN 单树补充（`V2_NL011_EXECUTION_DEPENDENCIES_R1.md` 最后一节）+ R2 的有效组合

### 裁决二 · 结论

**在可离线核验的范围内，该组合成立**：R7 正文逐字节未动、MAIN 补充逐字节未动、R2 逐字节冻结，三者的接口（命令、变量、ID、路径、工具、授权）逐条对得上，A-1 需要的两道步骤（SRC-00-pre、SRC-00）已用**真清单 + 真树**实测跑通。

**但本席不签 G-02 的 PASS**，理由不是"证伪"，而是：G-02 的 PASS 依 R7 §10.2 与 MAIN 补充第 1 条属于 **MAIN 的具名签发**（前置为 RES-01 + A-1 具名授权 + 本独审的结论），而这些前置**尚未产生**；同时 C3/C4 两项组合级缺口需要在 A-2 前由 MAIN 处置。**本席未证明该组合不可签 PASS，也不代签任何运行授权。**

### 2.1 组合的逐项核对（任务指定的 10 个面）

| # | 面 | 核对结果 | 证据/位置 |
|---|---|---|---|
| M-01 | **完整 DAG** | R7 的 20 节点 DAG（R7:143-162）与 MAIN 补充 4 条、R2 的 6 步三者**无重复节点、无孤儿**；R2 的 6 步恰好覆盖 R7 的 N 节点中被替换的命令并把 PLAN-BASE 接回 P 节点。**唯一悬空**：R7:528（N-13）的前置文字仍指 N-00（R2 未写承接关系）⇒ 见 C4 | R7:141-164、:407-435；R2 合同 §steps、§ordering.sequence；MAIN 补充 §"R2 单树观察窗执行补充" 1-4 条 |
| M-02 | **写集** | N 分支写入**只**是 `$EVID/steps/<ID>.{stdout,stderr,exit}`；四个可执行件无写调用；不写仓库、不写生产根；ENV/T 写入 `$EVID/environment/`（R7 原文）；W-1/W-2/X-4a/X-4b 按 MAIN 补充第 3 条重定向到 EVID 内**各自新建的空目录** | grep 无写调用；R7:189-233（capture_env/capture_tool 写 environment）、:405（run_step 写 steps）；MAIN 补充 :85-98（适配段 `sys.exit(73)` 拒绝非空目录） |
| M-03 | **捕获** | R7 的 `capture_env`/`capture_tool` **未改一字节**：`[[ -v "$name" ]]` → 未设时 exit 1（**unset 与失败不混同**）；`capture_tool` 任一 realpath/version/sha 失败即整条 exit 非零（后成功不覆盖前失败）。R2 的一步一动不触碰捕获层 | R7:189-233（逐字节）；MAIN 补充 :83（"保留变量未设与捕获失败区别"） |
| M-04 | **工具** | R2 合同把 `$NODE_BIN`（T-03）、`$SHA256SUM_BIN`（T-07）、`$ENV_BIN`（T-01/T-02 一带）写成**必须来自本窗口采集**的变量；消费者对 13 个变量缺一即 `VARIABLE_NOT_DECLARED` exit 2；R7:238 规定"不得用 PATH 里的 node"、工具路径需经 capture_tool 绑定。**新版工具锁 `NL011_VENDOR_ROOT`** = `<repo>/vendor/openfilm`，pin `e70d9d93…`；我实测：`git submodule status` 前缀为空格（已登记且与索引一致）、索引 gitlink = `160000 e70d9d93…`、vendor HEAD = `e70d9d93…` ⇒ 合同 §tool_lock 的声明成立 | R2 合同 §variables、§tool_lock；R7:238、:457（C-3 传 `NL011_VENDOR_ROOT`）、:585；MAIN 补充 :102（C-3 用主目录 vendor/openfilm） |
| M-05 | **实际生产消费者** | R2 的产物有真实消费者：SRC-00/01/02 三联 → N-GATE 逐项消费；83 行/50 边 → 入口与验证器消费；MAIN 冻结清单 → SRC-00-pre 消费。**未落地的消费者**：R7 冻结正文的账本 ID 登记与 §4.5/§4.6 权威仍指向旧 28 行表（`NL011_R7_SOURCE_LOCK_TEMPLATE.json` SHA `86166ec4…`，对当前树 **6 行已变**），旧表若被继续执行必在 N-00c STOP ⇒ 该消费链需要 MAIN 出对照（09 处置口径） | R2 合同 §downstream_constraint；MAIN 依赖说明 :29（09 处置）、:60（R7 28 项对账）；R7:521-525、:114-133 |
| M-06 | **R9 media-admission 漏项** | **已闭合**：`src/host/media-admission.ts` 是 R2 合同的 83 行之一（摘要 `499e75d1…`），且在 checkout/cand/prep **三根都在**；该摘要同时等于 R7 §5.4 的观察值与 R9 的观察值 ⇒ R9 BLOCKER-01（"生产源不在闭包输入中"）在 R2 合同层已解 | R9_READINESS_DELTA.md:8-18；R2 合同 rows；R7:585 |
| M-07 | **revision-store 漏项** | `src/host/projects/revision-store.ts` 是 83 行之一（摘要 `7963daef…`），**三根都在**；其角色被登记为"修订库：容量默认消费方 MEDIA_ADMISSION_DEFAULT_CAPACITY" ⇒ R7 §5.2 依赖的容量默认语义（`media-admission.ts` 的常量 → 消费方 `revision-store.ts`）两端都在闭包里。**但其 provenance_class = `observed-documentary-only`（"MAIN documentary only"）⇒ 字节被绑定、来源未被独立复核**；同时 media-admission 那一行的 role 只写了"媒体资源种类常量"，**没有写出 R7 实际依赖的 `MEDIA_ADMISSION_DEFAULT_CAPACITY=1`** | R2 合同 rows；R7:319、:585 |
| M-08 | **旧 28 行执行路径是否已被替换** | **命令层：是。** N-00a…N-00d、N-10 被 SRC-00/01/02 + N-GATE 取代；旧路径在当前树上**必然失败**（模板 28 行里 6 行已变 ⇒ N-00c 的逐项相等断言必 STOP）⇒ 替换是必需且成立的。**登记层：否。** R7 §6.3 的 DAG 闭合表、R7:528（N-13 前置）、§4.5 F2-01/F2-02 的权威、§4.6 的 28 行模板指向**仍是旧的**（C4） | R2 合同 §replaced_commands/§retained_commands；R7:421、:521-525、:528、:114-133；我实测旧模板 6/28 失配 |
| M-09 | **A-1 只读观察与各后续授权** | 边界清楚：R7 §7（`:587-599`）A-1 只产出 G-01/G-04/G-05-pre/G-06/G-07/G-08，**不 build**；A-2（C/N）、A-3（P/M）、A-4（freeze）、A-5（E-1）各自单独签发；R2 合同 `authorization_boundaries` 保留 A-1→A-5 顺序与 G 项产出点，`this_contract_grants = 什么都不授予`；MAIN 补充第 4 条写明"N-GATE 成功**仍需 A-3 授权**"。**未倒置**：R7:633 明确"A-1 只产生 G-05-pre，A-2 才能形成 G-05-final，两阶段不得合并或互作前置"；R2 合同 §ordering 把 SRC-00 放在 ENV/T 之后、A-2 产出之后才是 SRC-01/02，**T-22/N-11/N-12 明确"不得作 A-1 前置"** | R7:164、:591-599、:633；R2 合同 §ordering/§authorization_boundaries；MAIN 补充 :83、:102 |
| M-10 | **Route B / 恢复** | R2 不触碰路线 B：R7 §6 的 B-A…B-E 备份、M-A-1…M-E-4 五组变异/拒绝 PLAN/原字节复原/复原 PLAN、PLAN-FINAL 原样保留；R2 只把 P 节点的入口命令写成 `plan_driver PLAN-BASE`。**待记录的两点**：① R2 的 PLAN-BASE 命令预设 R7 清洁 shell 里的 `plan_driver` helper 及其环境（ACTION_PATH/PLAN_PATH/SAFE_HOME/SAFE_TMP/DRIVER/PREP…），而 R2 合同 §variables **只列 N 分支变量**，未列这组 ⇒ 属 A-3 窗口的接口说明缺口（不阻塞 A-1）；② MAIN 补充第 3 条的适配段解决"历史快照函数覆盖 round11-evidence"，我实测该脚本摘要 `5f7f7801…` 与补充里的断言**逐字相同**、且 `EVIDENCE` 是模块级全局（适配段 `main.__globals__['EVIDENCE']=root` 生效）、phase 名 define/open/post-mutation/close 与补充的四个步骤**一一对应** ⇒ 适配段可用 | R7:336-403、:579-585；MAIN 补充 :85-98；我实测 `sha256sum docs/execution/nl-011-queue-recovery/round11-evidence/make-scope-snapshot.py` = `5f7f7801…` |
| M-11 | **tool.version 与 H5 裁定** | 组合**未触碰**也**未试图闭合**：R7 §8（`:601-605`）规定 `tool.version=OPEN` 阻断无保留的 H5 PASS、不得改写成 proxy.tool.version、不得由本机 ffmpeg 版本推断；F4 谓词第 6 条要求 `tool.version` 仍按 OPEN 记录；A-6 任何 OPEN ⇒ 最终 verdict 不可能是普通 PASS。R2 是**执行期入口替换**，不产生也不消费 tool.version ⇒ **属以后窗口产出，不是 A-1 前置** | R7:170-181、:587-605、:624；R2 合同全文无 tool.version 承诺 |
| M-12 | **禁止用入口测试结论代签 G-02 或 A-1** | 遵守：本席的两条裁决分别给出，R2 的 14/15/9 全绿**只**支持裁决一，不被用作 G-02 或 A-1 的 PASS 依据；R2 合同 `authorization_boundaries`、候选件 `not_a_freeze`、回执 §"不签任何阶段 PASS" 三处一致 | MAIN 依赖说明 :77（"不得用入口测试结论代签 G-02 或 A-1"）；R2 合同 §authorization_boundaries |

### 2.2 真正阻塞 A-1 的项（缺一不可，且都**尚未产生**）

| # | 阻塞项 | 精确位置 | 现状 |
|---|---|---|---|
| B-1 | **RES-01**（MAIN 具名只读资源预算与停止条件：CPU/内存/临时盘/时长/端口/GPU 参与与否） | R7:411、:440、:616；MAIN 依赖说明 :7、:32 | **未签发**（R7:616 G-03 未满足）。**A-1 前置** |
| B-2 | **MAIN 的 A-1 具名只读观察授权**（须列精确命令 ID、写路径、端口、时间窗、停止条件、失败处理、排除项） | R7:164、:591、:633；MAIN 补充 :83 | **未签发**。**A-1 前置** |
| B-3 | **本独审的结论被 MAIN 接收**（G-02 独审 PASS 的前提） | R7:591、:615、:633 | 本件已给出裁决二，**待 MAIN 接收** |
| B-4 | **Orca 窗口元数据**：唯一 EVID 根、`window-declaration.json`（terminal/window ID、启动时刻、原始 cwd、R7 SHA、捕获定义 SHA）+ sha256sum/Python/realpath 的绝对路径 | R7:187（W-0 校验）、:241-299（bootstrap_evidence）；MAIN 补充 :83 | **未产生**（窗口未开）。**A-1 前置** |
| B-5 | **窗内 T-01…T-21 身份采集**（尤其 T-03→NODE_BIN、T-07→SHA256SUM_BIN、T-01/T-02→ENV_BIN/BASH_BIN） | R7:210-233、:236、:445；R2 合同 §variables | **未采集**。R2 的每一步都依赖它 ⇒ **A-1 前置**（不是倒置） |
| B-6 | **MAIN 的 R2 冻结清单作为 `$REVIEWED_LIST`** | R2 合同 §variables、§entry_binding.B1 | **已存在**（`c72af5bc…`，13/13 匹配，我已实测包校验器对真清单 MATCH/exit 0） |
| B-7 | **5 件 dependencies 的字节核对**（包校验器**不覆盖**，须在包外另核） | MAIN 补充 :84；R2 合同 §dependencies（C2） | 我已核 **5/5 一致**；窗口里仍须再核一次 |
| B-8 | **vendor/openfilm 已登记且与索引一致** | R2 合同 §tool_lock；MAIN 依赖说明 :45 | **已满足**（前缀空格、gitlink 与 vendor HEAD 同为 `e70d9d93…`） |
| B-9 | **两个生产根真实存在**（W-3 的守卫拒绝 MISSING_ROOT） | R7:444；`docs/execution/nl-011-queue-recovery/nl011-v2-original-roots-guard.sh` | **本次未核**（属产品环境事实，属 A-1 内的只读观察，非外部前置） |
| B-10 | **W-1/W-2/X-4a/X-4b 的输出目录为 EVID 内新建空目录**（适配段拒绝非空 ⇒ exit 73） | MAIN 补充 :85-98；我实测脚本摘要 `5f7f7801…` 与断言一致 | **程序性条件**（窗口内满足） |
| B-11 | （附带）**scope 定义所依赖的 `nl011-v2-prep-coherence.py` 字节未被任何摘要绑定** | 该脚本是 `source_only` 的一件、不在 83 行内；快照脚本 `make-scope-snapshot.py` 用 `importlib` 加载它来生成 scope 定义与摘要 | **观察缺口**：适配段只断言快照脚本自身摘要，不断言它加载的助手 ⇒ scope 定义的摘要等价于"未绑定的助手 + 已绑定的 freeze.ts"。**不阻塞 A-1**（A-1 的 scope 定义是观察），但应在 G-05-pre 的证据边界里写明 |

### 2.3 仅属以后窗口产出（**不得**倒置为 A-1 前置）

| 项 | 所属窗口 | 出处 |
|---|---|---|
| A-2 的 CAND/PREP 产出与**重冻**；SRC-01/SRC-02 | A-2 | R2 合同 §ordering.a2_note、§authorization_boundaries；MAIN 补充 :102 |
| N-GATE 三联消费 | A-2 后、A-3 前 | R2 合同 §steps |
| PLAN-BASE（U1 基线 PLAN）、路线 B 五变异/原字节复原/复原 PLAN、PLAN-FINAL | A-3 | R7:154-155、:336-403；MAIN 补充 :102（"N-GATE 成功仍需 A-3 授权"） |
| 独立 freeze review、F-1/F-2/F-3a…c、PLAN-FREEZE-PRE/POST | A-4 | R7:156、:427-429、:594 |
| 单次 EXECUTE（E-1） | A-5 | R7:157、:595 |
| X-1…X-5、ENV-CLOSE-01…21、A6-01…A6-05 | 收尾 | R7:158-161、:596-597 |
| T-22 / N-11 / N-12（执行期 Node 身份） | **A-2 链证据**，明确**不是** A-1 前置 | R7:236、:421、:526-527；R2 合同 §ordering.t03_note |
| G-05-final（实际 CAND/PREP 写集与字节闭包） | A-2 | R7:618、:633 |
| `tool.version` 闭合、H5 裁定 | 真实执行后 | R7:601-605、:624-625 |
| 真实旧库读回取证（SQLite 一致性备份/迁移收据/WAL） | 具名受控窗口 | MAIN 依赖说明 :54-56 |
| R9/R8 的旧 28 项表 → 新闭包的评审侧权威更新（C4） | A-4 的 F-2 之前 | MAIN 依赖说明 :60、:77 |

### 2.4 裁决二 · 精确阻塞位置（组合级）

1. **C3（机械失败传播只在离线消费者）** — `docs/process/V2_NL011_RUNTIME_ACTIVATION_R2/activation_ledger_consumer.mjs:271-275`（`EVID_STEPS_NOT_EMPTY`，与 MAIN 补充 :102 的"A-2 复用同一 EVID"冲突）＋ R7 的 `run_step` 只 return rc（`NL011_H5_PREPARATION_READINESS_R7.md` §6.3 表内 `run_step` 定义）。→ 需 MAIN 在 A-2 前指定真实分段执行的停止保证者。
2. **C4（旧 28 行路径在冻结正文里的残留指向）** — `NL011_H5_PREPARATION_READINESS_R7.md:421`（DAG 闭合表 ID 集）、`:525`（N-10 的 28 行断言）、`:528`（N-13 前置仍写"N-00/N-11完成"）、`:114-127`（§4.5 F2-01/F2-02 权威仍指 §4.1/§4.3）、`:129-133`（§4.6 仍指 28 行模板 `86166ec4…`，对当前树 6 行已变）。→ 需 MAIN 出一份对照（不改 R7 字节）。
3. **B-1…B-5、B-9…B-11**（A-1 的真实前置，见 §2.2）—— 未产生者不因本组合而免除。
4. **M-07 的来源深度** — `src/host/projects/revision-store.ts` 的 `provenance_class = observed-documentary-only`：字节已绑、来源未独立复核；media-admission 行的 role 未写出 R7 实际依赖的 `MEDIA_ADMISSION_DEFAULT_CAPACITY=1`。→ 属评审深度问题，不阻塞 A-1。

---

## 3. 证据与复现命令（全部离线、只读、临时目录）

```sh
# E1 R2 冻结清单与依赖无漂移
sha256sum docs/process/V2_NL011_MAIN_FREEZE_R2.json            # → c72af5bc…（与外部给定值一致）
python3 - <<'EOF'   # 逐件重算 files(13) 与 dependencies(5) 的 sha256 并与清单比对
EOF                  # → 13/13、5/5，total drift: 0

# E2 合同 R2 vs R1 的差异面
python3 - <<'EOF'   # rows 83/83；摘要变化恰 2 行；cand/prep/edges(50)/source_only 逐字节相同
EOF

# E3 三根与真实树
python3 - <<'EOF'   # R2 的 83 行对真实树 83/83；三根路径 0 缺失；rows×expected_roots 矛盾 0
EOF

# E4 入口对真实树（checkout 根）
rm -rf /tmp/evidR2 && mkdir -p /tmp/evidR2/steps
NL011_EVIDENCE_DIR=/tmp/evidR2 node \
  docs/process/V2_NL011_RUNTIME_ACTIVATION_R2/source_check_entry.v3.mjs \
  --stage checkout --root /mnt/c/workSpace/videoWorkLine/Narralens
# → expected=83 rows=83 edges=50 checked_edges=50 … verifier_exit=0, entry_sha256=6e9d8e9d…  exit 0

# E5 用 MAIN 的真清单跑包预校验（A-1 的 SRC-00-pre 输入）
node docs/process/V2_NL011_RUNTIME_ACTIVATION_R2/verify_activation_package.v1.mjs \
  --manifest docs/process/V2_NL011_MAIN_FREEZE_R2.json \
  --package-dir docs/process/V2_NL011_RUNTIME_ACTIVATION_R2
# → listed:13 matched:13 missing:0 mismatched:0 verdict:"MATCH"  exit 0

# E6 三组 R2 用例
cd docs/process/V2_NL011_RUNTIME_ACTIVATION_R2
node n_branch_gate.v4.test.mjs                  # → 14/14 exit 0
node activation_package_binding.test.mjs         # → 15/15 exit 0
node activation_ledger_integration_r2.test.mjs   # → 9/9  exit 0

# E7 消费者拒绝旧回执
rm -rf /tmp/evidC && mkdir -p /tmp/evidC/steps && echo 0 > /tmp/evidC/steps/SRC-00.exit
# 以 13 个变量 + --plan-standin 运行消费者（--dry-run 亦先过空目录检查）
# → EVID_STEPS_NOT_EMPTY:/tmp/evidC/steps:SRC-00.exit   exit 2

# E8 R7 run_step 逐字抽取
# → 抽取文本与 R7 正文该函数块逐字符相同（567 字符，identical: true）

# E9 旧 28 行模板对当前树
sha256sum docs/execution/nl-014-consolidated-acceptance/NL011_R7_SOURCE_LOCK_TEMPLATE.json
# → 86166ec4…（模板字节未动），但其 28 行对当前树 6 行已变 ⇒ 旧 N-00c/N-10 必 STOP

# E10 vendor/openfilm 登记与 pin
git submodule status | grep openfilm   # → ' e70d9d93… vendor/openfilm (v0.1.7-3-ge70d9d9)'（前缀空格）
git ls-files -s vendor/openfilm        # → 160000 e70d9d93… 0 vendor/openfilm
git -C vendor/openfilm rev-parse HEAD  # → e70d9d93…（三者一致）

# E11 快照脚本摘要（MAIN 补充第 3 条适配段的断言）
sha256sum docs/execution/nl-011-queue-recovery/round11-evidence/make-scope-snapshot.py
# → 5f7f78013608511599947ee2cde158fbc04b84863bd8c1405d23dd3cd05c5033（与补充里的断言逐字相同）
```

**关键精确位置索引**

| 主题 | 位置 |
|---|---|
| F-1 修复的两行指定摘要 | `docs/process/V2_NL011_RUNTIME_ACTIVATION_R2/V2_NL011_RUNTIME_ACTIVATION_CONTRACT_R2.json` §repair_scope.designated_checkout_digests |
| F-3 三向绑定 | 同件 §entry_binding（B1/B2/B3）；`n_branch_gate.v4.mjs:126`（verifyEntryBytes）、`:182-185`（entry_sha256 核对）、`:232`（回答前调用）；`source_check_entry.v3.mjs:153`（申报自身摘要） |
| F-4 命令唯一来源 | 同件 §command_authority；`activation_ledger_consumer.mjs:196-198`（拒绝第二副本） |
| F-5 未绑定复制件 16 件 | 同件 §authoritative_set_and_evidence_boundaries.copied_but_not_digest_bound |
| 6 步与 guard | 同件 §steps（SRC-00-pre / SRC-00 / SRC-01 / SRC-02 / N-GATE / PLAN-BASE） |
| 停止传播与旧回执拒绝 | `activation_ledger_consumer.mjs:123-136`（guard_ok）、`:159`（record_failure 1）、`:165-168`（exit $FAILED_RC）、`:271-275`（EVID_STEPS_NOT_EMPTY） |
| 旧 28 行残留指向 | `…/NL011_H5_PREPARATION_READINESS_R7.md:421`、`:525`、`:528`、`:114-127`、`:129-133` |
| MAIN 单树补充 | `docs/process/V2_NL011_EXECUTION_DEPENDENCIES_R1.md:79-104`（第 1-4 条）、`:38-45`（修复范围）、`:77`（R9 旧 28 项 / media-admission / revision-store 的裁示） |

---

## 4. 未运行 / NOT_RUN（本席本轮）

| 项 | 状态 |
|---|---|
| 真实窗口 W-0 / ENV-01…21 / T-01…21 / W-1…W-5 | **NOT_RUN**（无授权；本轮全部用本机 `node`/`sha256sum` 作**替身**，**不得**据此声称等于 T-03/T-07 采集值） |
| A-1 / A-2 / A-3 / A-4 / A-5 任何阶段 | **NOT_RUN / 未签发** |
| CAND / PREP 的真实根（本次的 56/66 根是替身） | **NOT_RUN**；A-2 产物**仍需重冻** |
| PLAN / PLAN-BASE / 路线 B / freeze / EXECUTE / X / A-6 | **NOT_RUN**（离线只到**受控替身**；消费者无替身即 exit 2） |
| Host / 浏览器 / Chromium / GPU / 渲染 / 媒体 / 下载 / 网络探测 | **NOT_RUN** |
| 生产根的存在性与只读快照（W-3 守卫）、真实旧库读回取证 | **NOT_RUN**（生产环境事实，未触碰） |
| 任何 Git 写入（提交/暂存/改历史） | **NOT_RUN**（本轮只新增本文件，未提交） |
| RES-01、A-1 具名授权、G-02 的 MAIN 具名签发 | **NOT_RUN / 未代签** |
| tool.version 闭合、H5 裁定、人工验收 | **NOT_RUN / OPEN** |
| R1…R7 任何一条的裁定（除本席 R1 独审外） | **NOT_RUN**；历史状态未回写 |
| 迁移备份 zip（`Narralens-migration-backups/governance-2026-12-15T15-12-45.zip`）核验 | **NOT_RUN** |

---

## 5. 结论

**裁决一 · R2 激活候选：PASS（条件通过，C1…C4 随冻结记录）。**
F-1…F-6 六条全部闭合或有据记录；15+6 结构（本轮为 13 包内件 + 5 依赖）逐项字节一致；83/56/66 与 50 边独立复算无误；R2 的 83 行对当前真实树 **83/83** 命中，`SRC-00` 实测 exit 0；入口三向绑定（B1 包外清单 / B2 门前核对 / B3 运行入口申报）成立，且**用 MAIN 的真清单**跑通包预校验 13/13；命令唯一来源成立；失败传播与旧回执拒绝成立（R7 的 `run_step` 逐字抽取、消费者 exit 码不掩盖、门逐项核对）；替身不得推导生产通过的边界写在合同与候选件里且被遵守。**R1 的两项历史期望项失配予以承认，不要求改 R1。**

**裁决二 · G-02 组合：在可离线核验的范围内成立，但 PASS 不由本席签发。**
R7 正文 + MAIN 单树补充 + R2 三者的接口逐条对得上，R9 的 media-admission 漏项已闭、revision-store 已入闭包、旧 28 行**命令路径**已被替换且旧路径在当前树上必然 STOP。**真阻塞 A-1 的是尚未产生的授权与观察**：RES-01（B-1）、A-1 具名授权（B-2）、MAIN 接收本独审（B-3）、Orca 窗口元数据（B-4）、窗内工具身份采集（B-5）、以及 W-3 所需生产根存在（B-9）与新空输出目录（B-10）——这些**不是**入口测试能代替的。**属以后窗口产出、不得倒置为 A-1 前置**的有：A-2 的 CAND/PREP 与重冻、SRC-01/02、N-GATE、PLAN-BASE、路线 B、freeze、EXECUTE、X/A-6、T-22/N-11/N-12、G-05-final、tool.version 与 H5 裁定。组合级待处置项两条：**C3**（机械停止传播目前只在离线消费者，真实分段执行仍需 MAIN 指定保证者）与 **C4**（R7 冻结正文里旧 28 行路径的登记与权威残留，需要一份对照而不改 R7 字节）。

**本件不签 NL-011 readiness、不签 G-02、不签任何阶段 PASS、不放行任何阶段、不代签运行授权、不把离线替身记为生产通过。**
