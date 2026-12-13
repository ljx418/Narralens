# NL-011 执行入口改接 · 未参与者独立复核 R1

日期：2026-12-14（Asia/Shanghai）
复核者：ClaudeCode worker（Orca Task `task_02431c1fad72` 之后的 `task_aa46d514a172` / Dispatch `ctx_a8a26400ef0d`），**未参与本候选的实施**
复核对象：`docs/process/V2_NL011_EXECUTION_ENTRY_R1/`（`SHA256SUMS` 锁定的九个文件）
实施源码基线：`C:\workSpace\videoWorkLine\Narralens-agents\main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`
依据票：`docs/process/V2_NL011_EXECUTION_ENTRY_TICKET_R1.md`

> **本复核不签 NL-011 readiness，不签 H5，不放行任何阶段，不代签人验。**
> 下面只针对「执行入口改接候选」这一件事；**判定范围明确限于离线入口层**（命令形态、冻结绑定、退出码、账本三联机制），**不覆盖**真实窗口。

---

## 0. 结论

| 判定 | 范围 |
|---|---|
| **候选在离线入口层 PASS** | 四项修订**逐字节可证**且**八次独立攻击全部被拒**；真实调用的路径、冻结字节与退出码成立；R7 原账本的 `run_step` 三联机制**我自己重跑**通过；SRC-00 的时点与 CAND/PREP 的分阶段门在契约里写明。 |
| **但整体 NOT PASS** | **静态复核发现三处真实执行阻塞**，都会让下一个窗口当场失败，且**都不是闭包内容的问题**：<br>**B1** PREP **不带** driver 静态 import 的 `nl011-v2-preview-selection.ts` ⇒ PREP 里的 driver **根本 import 不成**；<br>**B2** `prepare.ts` 与 `driver` **两处**写死的 `materialize-service.ts` 摘要都停在旧值 `239912b8…`（树里已是 `4b31ed0a…`）⇒ execute 阶段会被**拒**；<br>**B3** 同一份 82 行清单被绑到三根**携带内容不同**的根（CAND 56/82、PREP 64/82）⇒ SRC-01/SRC-02 会报 MISSING_ROW。 |
| **实际 gate 尚无消费者** | 契约里的 `same_round_binding` 四条消费条件**只写未实现** ⇒ 即便 SRC-00/01/02 全 exit 0，**今天没有任何东西**核对三行绑定摘要是否同轮同字节。 |

**⇒ 候选可作为冻结候选，但必须先修 B1/B2/B3 再接入执行入口。** 这三处都是**静态**可查的（我没有起 build、没有跑窗口）。

---

## 1. 九个文件的 SHA 与开工闸门

| 文件 | SHA-256 | `sha256sum -c` |
|---|---|---|
| `entry_ledger_integration.test.mjs` | `780a5303b68bd03f582449b271968af268652863e2c0134e0b54e7347b858256` | OK |
| `source_check_entry.mjs` | `01a2b075d9efd1371069db7481e3b31263602ca70816bc0c7d95b4876dca28b4` | OK |
| `source_check_entry.test.mjs` | `a291f0444eca775173ca5f570732fbfb904d2a3642825823722b52fe07619082` | OK |
| `verify_source_lock.r2.mjs` | `1106c118760b14f94f898f2fda97ce474a5bc7a2d7cb501bdfce2b2123cdb751` | OK |
| `verify_source_lock.r2.test.mjs` | `d6a9d52505fb92d9aac586a4cd80507576aa60e5b19ce6fd014824b1024c21c7` | OK |
| `CLOSURE_MANIFEST_CANDIDATE_R1.json` | `26ae65b5d3d1f94fb0b6d297d058e0460cfb0d7d09a17c31669a08ec4ac2cd4f` | OK |
| `EXECUTION_ENTRY_REPLACEMENT_CONTRACT_R1.json` | `3cf00ef14dd30e40badee5a600c87d6e4a5606b9a56083b2e5f841e7352173a8` | OK |
| `EXECUTION_SOURCE_TEMPLATE_R1.json` | `281d58eb1f3d9d224ccdba04929adf16ba63cb2a9ec279863e60e2a2a6a43de1` | OK |
| `V2_NL011_EXECUTION_ENTRY_RECEIPT_R1.md` | `aa4e2141be86e6f2253d870fd34cebeca05b53a638f6b0e3a27f4e6a02b5512e` | OK |

`sha256sum -c SHA256SUMS` ⇒ **9/9 OK，exit 0**；实施根 HEAD `fe665c32…` ✅。

**历史与上游原件实测未变**（逐位复核）：R7 readiness `ffeebed41…`、R7 source-lock 模板 `86166ec4…`、闭包 R1 五件（`26ae65b5…` / `281d58eb…` / `debb8cd9…` / `0bd6b695…` / `d3d498e9…`）、闭包独审回执 `501b69e8…`。
**候选里的模板与清单与闭包 R1 原件逐字节相同**（`cmp` 实测）⇒ 修订没有借改清单之便动闭包内容 ✅。

---

## 2. 四项修订：逐字节可证，且八次独立攻击全部被拒

### 2.1 差分只有四项（+ CLI 那一处）

`verify_source_lock.r2.mjs` 对 `verify_source_lock.mjs`（R1 原件）的差分是 **+37 / −19**，全部内容为：

| 修订 | 落地 |
|---|---|
| **MAJOR-1** | `--template` 必填：`if (!args.manifest \|\| !args.root \|\| !args.template \|\| args.template === true) ⇒ 用法错误 exit 2`；缺省 / 缺值 / 错位三者都拒 |
| **MINOR-1** | `!Array.isArray(manifest.edges) \|\| manifest.edges.length === 0 ⇒ MANIFEST_EDGES_MISSING` |
| **MINOR-2** | 清单路径**从模板所在目录解析**（`template.__dir`），与实际清单的**完整路径**核对（`resolve(actual) === expected`），不再只比 basename |
| **MINOR-3** | 盘符形式 `/^[A-Za-z]:[/\\]/` 与 UNC 形式 `/^\\\\/` **明确判为绝对路径** ⇒ `PATH_ESCAPE` |
| （附带） | CLI 判定改 `pathToFileURL(process.argv[1]).href === import.meta.url`；`main` 改为导出以便离线断言退出码；验证器新增 `template.__dir` |

**没有别的改动** ⇒ 闭包的判定语义未被顺手改宽 ✅。

### 2.2 我的八次攻击（全部在 `/tmp` 副本上，候选零写入）

| # | 攻击 | 实测 | 期望 |
|---|---|---|---|
| A1 | 验证器**不给** `--template` | **exit 2**（`the template binding is MANDATORY…`） | ✅ 不再静默降级 |
| A2 | `--template` 后面直接跟 `--root`（值被吞） | **exit 2** | ✅ |
| A3 | **旧 28 行形状**（沿用 R7 §4.6 行集、按当前字节重算）**带**模板 | **exit 1** `TEMPLATE_MANIFEST_CONTENT_MISMATCH` | ✅ 漂移形状判红 |
| A4 | **边集清空**带模板 | **exit 1** | ✅ |
| A5 | 入口目录里的**验证器被换** | **exit 3** `FROZEN_INPUT_SHA_MISMATCH` | ✅ 加载前就停 |
| A6 | 入口目录里的**清单被换**（冻结表不动） | **exit 3** | ✅ |
| A7 | 试图给入口**另指一份清单** | **exit 2** `unknown argument(s): manifest` | ✅ 入口没有这个参数 |
| A8 | 入口跑**真实集成树** | **exit 0** + 绑定摘要行（三个 SHA + `verifier_exit:0`） | ✅ |

⇒ **我上一轮的四项发现全部真的修好了**，不是换个说法。

---

## 3. 真实调用的路径与哈希

```
run_step SRC-00 "$CHECKOUT" "$NODE_BIN" "$ENTRY_FILE" --stage checkout --root "$SOURCE_ROOT"
  └─ source_check_entry.mjs
       ├─(1) 解析参数：只认 --stage/--root，多余参数 ⇒ exit 2（清单与模板无法被指到别处）
       ├─(2) 三个输入**从入口所在目录按精确文件名**解析（path.relative 判包含）
       ├─(3) **加载前**核对三个冻结字节 ⇒ 不符 exit 3（缺文件 exit 4）
       ├─(4) 阶段根必须已存在且是目录 ⇒ 否则 exit 5
       └─(5) spawn(process.execPath, [verifier, --manifest, --template, --root]) ⇒ 退出码即结论
```

- 入口**没有**清单/模板参数 ⇒ 三个输入只能来自它自己的目录（A7 实测）✅。
- 冻结字节在**加载任何东西之前**核对（A5/A6 实测 exit 3）✅。
- 退出码语义：**0** 通过 / **1** 该根与清单不符 / **2** 用法错误 / **3** 冻结字节不符 / **4** 输入缺失或异常 / **5** 阶段根缺失 —— 我实测到 2、3、5 与 0，**1** 由 A3/A4 与下文的 CAND 模拟覆盖 ✅。
- **已锁验证器不查 PATH、不派生外部程序**：只 import `node:crypto` / `node:fs` / `node:path` / `node:url`（离线用例逐项断言其字节）✅。

---

## 4. R7 原账本的三联（我自己重跑，不复用候选的抽取）

我从 **R7 文档原文**里抽出 `run_step`（与候选测试同形、**独立抽取**），放进临时目录，用**契约里的原样调用形式**跑：

| 复现 | 实测 |
|---|---|
| `run_step SRC-00 "$CHECKOUT" "$NODE_BIN" "$ENTRY_FILE" --stage checkout --root "$SOURCE_ROOT"` | 三联齐全：`<EVID>/steps/SRC-00.stdout`（含 `OK source lock verified` 与绑定摘要行）、`.stderr`（空）、`.exit` = `0\n`；`run_step` 返回 0 |
| 同一调用但在 CWD 与命令之间插入一个裸 `--` | **exit 127**（`--` 被当成命令名）⇒ 与回执所述一致 |
| R7 自身的 75 处 `run_step` 调用 | **无一处**在 CWD 后插裸 `--` ⇒ 契约的调用形式与 R7 既有惯例一致 |

**R7 的 `run_step` 原文**：`local id="$1" cwd="$2" rc base; shift 2` ⇒ `cd "$cwd"` 后 `"$@"` 直接执行 ⇒ **CWD 与命令之间没有分隔符**；契约里的 `--stage/--root` 属于**入口自己的参数**，位置正确 ✅。
**ID 命名空间**：R7 既有 **75** 个 `run_step` ID；`SRC-00/01/02` **不与之相撞**，且满足 `run_step` 自己的 ID 正则 ✅（我独立枚举核对）。

---

## 5. SRC-00 的时点：确实在 W-0 / ENV / T 之后

契约 `replaced_commands[].verification_time` 写明：

> SRC-00：**A-1 只读观察窗内，W-0 与 ENV-01…ENV-21 / T-01…T-21 身份采集完成之后**（此时 `$NODE_BIN` 已由 T-03 采集、`$SHA256SUM_BIN` 已由 T-07 采集），**且在任何对源码树的读取之前**；checkout 根此时已存在。

`ledger_preconditions.node_must_be_the_verified_one` 进一步写明：A-1 用 **T-03 已采集的 NODE_BIN**，因此 SRC-00 **在 ENV/T 采集之后**，既不是其前置也不早于它；**N-11 / N-12 / T-22 是 A-2 调用链的证据，不得当作 A-1 的前置**（保持原样）。

⇒ **时点成立且不与授权顺序冲突**（A-1 → A-2 → A-3 → A-4 → A-5 不变；本契约**不新增任何授权**）。

---

## 6. CAND / PREP 的门关联：**分阶段成立，但清单与根不匹配**

### 6.1 契约的阶段设计（成立）

| 旧 ID | 新 ID | 根 | 时点 |
|---|---|---|---|
| N-00a…N-00d | **SRC-00** | `$SOURCE_ROOT`（checkout） | A-1 窗内，W-0/ENV/T 之后、读源码树之前 |
| N-10 | **SRC-01** | `$CAND/repo` | A-2 产 CAND 之后、A-3 之前 |
| N-10 | **SRC-02** | `$PREP/repo` | 同上，**SRC-01 先于 SRC-02**；与 SRC-00 **同一轮、同一 EVID 根** |
| N-11 / N-12 / N-13 | **保留原样** | — | 不变 |

「每个阶段在对应根存在后单独调用」是**对旧 N-10 的一次调用要求三根同时存在**的正确替换 ✅。

### 6.2 B3（MAJOR）：同一份 82 行清单被绑到三根**携带内容不同**的根

我按**真实复制范围**（不启动 build，只读代码）逐根算了一遍：

| 根 | 复制范围（真实来源） | 携带的 82 行 |
|---|---|---:|
| **checkout** | 集成树本身 | **82 / 82** |
| **CAND** | `nl011-v2-candidate-build.mjs` 的 `COPY_PATHS` = `src`、`contracts`、`tools`、`fixtures`、`tests/fixtures`、`docs/agent-driven-v1/cp-a0`、`package.json`、`tsconfig.json`、`pnpm-lock.yaml`（+ 物化的 `node_modules`） | **56 / 82**（缺 26） |
| **PREP** | `nl011-v2-materialize-host-prepare.ts` 的 `COPY_PATHS` = 上一组 **+ `LANE_RUNTIME_FILES`（= `REQUIRED_CLOSURE_FILES`，26 个文件）** | **64 / 82**（缺 18） |

**CAND 缺的 26 行**：`docs/execution/nl-011-queue-recovery/` 下 **16** 个 + `tests/` 下 **10** 个。
**PREP 缺的 18 行**：`docs/execution/nl-011-queue-recovery/` 下 **8** 个 + **同样那 10** 个测试。

**实测复现**（不是推算）：我按 CAND 的真实 `COPY_PATHS` 铺了一个根（56/82 行），让**候选自己的入口**去校验它 ⇒

```
entry --stage cand --root <模拟真实 CAND 根>
  → exit 1
  → FAIL MISSING_ROW:（26 条）
  → FAIL EDGE_CONSUMER_MISSING:…nl011-v2-materialize-host-driver.ts
```

⇒ **在真实窗口里 SRC-01 会被判红**，原因与闭包是否正确**无关**：CAND 本来就不该带那些文件。
⇒ **离线夹具看不见这一条**：入口测试与账本集成测试的根都是用 `rootFromManifest()` **把清单的每一行都复制进去**造的（两处同形）⇒ 夹具的「三根」天然都带满 82 行 ⇒ **离线 fixture 的三根 ≠ 真实的三根**。

### 6.3 不改生产源码的修法（MAIN 追加问）

**推荐 A：每根一份预期清单（per-root expected set）。**
- 闭包清单保留 **82 行**作为 **checkout/source 根**的绑定（覆盖不降）；
- 清单里**显式**写出**每一根应当携带的行子集**（CAND 56 行、PREP 64 行），验证器按**该根的预期子集**判定：该有的**必须在且字节相符**，**不该有的既不要求也不报缺**；
- 子集必须是**写明的名单**，不是「有什么算什么」——否则会退化成它本来要消灭的那种弱绑定；
- 清单内容一变 ⇒ `content_sha256` 变 ⇒ 模板绑定**当场断裂** ⇒ **这正是本候选建起来的那台机器**把它变成结构性的；
- **全部落在候选文档里（清单/模板/验证器/入口），不碰任何产品源码** ✅。

**可选 B：把真实复制范围放宽**，让 CAND/PREP 真的带上全部 82 行。`nl011-v2-candidate-build.mjs` / `nl011-v2-materialize-host-prepare.ts` 是**验收程序自己的**助手文件（不是产品源码），所以「不改产品源码」可以满足；但它**改变 A-2 的 candidate/PREP 里装了什么**（字节闭包与 identity 都变），并且**放宽隔离**（把测试与执行证据复制进候选）⇒ 需要 MAIN 决定并**重冻 A-2 产物**。

**不推荐 C：只校验 checkout 根**——那会削弱 N-10 原本要证的「三根字节闭包」，与本票目的相反。

---

## 7. 「实际 gate 尚无消费者」的影响

契约的 `same_round_binding.gate_consumption` 写了四条消费条件（三联齐全且 exit=0；三行绑定摘要的 manifest/template/verifier 三个 SHA **逐字相同**；EVID 根相同且 stage 分别是 checkout/cand/prep；三个 root 分别是本轮的三根），**任一不符即该轮作废**。

**但实现者自己写明：「本轮未实现它，因为它属于执行窗口的门。」** 我核了候选目录：**没有任何检查器实现这四条**。

⇒ **影响**：即便 SRC-00/01/02 三条都 exit 0，**今天没有任何东西**核对这三条是否**同轮、同字节、同 EVID 根**。而这正是「三根字节闭包」这件事的最后一环 —— 前两环（入口内的绑定、行集来自清单）已经闭合，第三环（同轮消费）还是**纸面规则**。
⇒ **因此本候选的判定只能限在离线入口层**：命令形态、冻结绑定、退出码语义、账本三联机制 —— 这些我逐条验过；**「这一轮真的被绑住」不在判定范围内**。
⇒ 修法与 §6.3 同源：写一个**只读**的三联消费检查器（三联 + 三行摘要 + EVID 根 + root 映射），它属于执行窗口的门，本轮**未实现**。

---

## 8. B1 / B2：两处会让下一个窗口当场失败的旧固定

MAIN 追加指出并经我核实：**两处**写死的旧摘要都要看。

### 8.1 B2（MAJOR）：`materialize-service.ts` 的旧固定摘要，两处都停在旧值

| 位置 | 内容 | 与今天的树 |
|---|---|---|
| `nl011-v2-materialize-host-prepare.ts:73-75`（`FROZEN_MATERIALIZE_FIX`） | `materialize_service: "239912b8…"` | 树里是 **`4b31ed0a…`** ⇒ **陈旧** |
| `nl011-v2-materialize-host-driver.ts:184-187`（自己的 `FROZEN_MATERIALIZE_FIX`） | 同上 `239912b8…` | 同 ⇒ **陈旧** |
| `comparison-identity.ts` | `87e277d1…` | **一致** ✅ |

**生产者→消费者链（driver 里三处都拿它当判据）**：
1. `driver:577-585` — 把**盘上真实文件**的摘要与 driver 的常量比 ⇒ 门「the classic materialization fix bytes are the round E bytes」，**stage=`execute`**；
2. `driver:591-608` — 把**构建单里观察到的值**（由 prepare 写入）与 driver 的常量比 ⇒ 门「the sheet observed the round E bytes」，**stage=`execute`**；
3. `driver:610-623` — 执行清单必须**携带** round E 的摘要 ⇒ 门「the execution manifest is the pinned one and carries the round E bytes」，**stage=`execute`**。

（`nl011-v2-materialize-host-guards.ts:817-818` 只校验构建单那两个字段**是字符串**，是形状校验，不是数值消费者。）

⇒ **今天跑真实窗口，第 1 条就会红**（盘上是 `4b31ed0a…`，常量写的是 `239912b8…`）⇒ **execute 阶段被拒**，且理由与本轮的主题无关。
⇒ **两处必须一起动**：只改 prepare 那处会让第 2 条把「构建单写的是新值」与「driver 写的是旧值」判成不符；只改 driver 那处会让构建单带旧值、第 2 条同样红。

**MAIN 的要求「保留精确外部受审 pin、不能从实际 observed 自签」在此可以满足**：当前字节 `4b31ed0ae5a729a9bba8f6f47db77dff567ab2a5106c2c2b3962b4c04a440248` **已有一个外部受审 pin** —— `docs/execution/nl-014-consolidated-acceptance/NL011_TOOL_PROVENANCE_INTEGRATION_R4/source-sha256.txt` 的第二行，且该复核的结论是 **PASS B0/M0/m0**（范围有界地覆盖那六个文件）。⇒ 替换值应当**引用这个既有受审 pin**，而不是把树上 observed 值抄进去。

### 8.2 B1（MAJOR，最硬的一条）：PREP 不带 driver 静态 import 的文件

driver 的**静态相对 import 共 9 条**；我逐条解析后与 `freeze.ts` 的 `REQUIRED_CLOSURE_FILES`（= `LANE_RUNTIME_FILES`，PREP 按它复制）比对：

> **9 条里有 1 条不在复制名单里：`docs/execution/nl-011-queue-recovery/nl011-v2-preview-selection.ts`**

（另 8 条都在。`nl011-v2-preview-selection.ts` 正是预览选择那张票新建的文件。）

⇒ **PREP 复制了 driver，却没有复制 driver 静态 import 的那个模块** ⇒ **PREP 里的 driver 连 import 都过不去**，这一轮在 PREP 里**跑不起来**。
⇒ 这不是「来源校验会报红」，是**模块加载即失败** ⇒ 比 B2 更早、更硬。

**最小修复**：把 `docs/execution/nl-011-queue-recovery/nl011-v2-preview-selection.ts`（及其 `.d.mts`，若存在）**加入 `freeze.ts` 的 `REQUIRED_CLOSURE_FILES`** ⇒ 它自动随 `LANE_RUNTIME_FILES` 进入 PREP 的复制范围。
⇒ 这**不改变闭包的 82 行覆盖**（该文件**已经在**清单里，属 `locked-by-this-candidate-pending-review`），也**不改变产品源码**；改的是**验收程序自己的复制名单**。
⇒ **但它会改变 PREP 里装了什么**（多一个文件）⇒ PREP 的字节闭包与 identity 变 ⇒ **需要重冻 A-2 产物**并让 MAIN 知情。

### 8.3 我顺带核过的其它「旧指定」

- `prepare.ts` 的另一份冻结摘要 `comparison-identity.ts` = `87e277d1…` ⇒ 与树**一致** ✅；
- `REQUIRED_STATIC_PACKAGES = ["tsx"]` ⇒ 是包名而非摘要，无陈旧问题；
- 契约里的 `entry_contract.frozen_inputs` 三个 SHA 与候选磁盘上的字节**一致** ✅（A5/A6 实测）；
- 候选目录里**没有**其它写死的源码摘要表。

---

## 9. 判定（明确分层）

**通过（离线入口层）**：
1. 九个文件 SHA 全对，`sha256sum -c` 9/9；HEAD 与基线一致 ✅；
2. **四项修订逐字节可证**且**八次独立攻击全部被拒**（含旧 28 行形状与空边集）✅；
3. 真实调用的路径、冻结绑定、退出码语义成立（0/1/2/3/5 实测）✅；
4. **R7 原账本的 `run_step` 三联机制**成立（我独立抽取并重跑；`--` 变体 exit 127；R7 自身 75 处调用无此写法）✅；
5. **SRC-00 的时点**在 W-0/ENV/T 之后、读源码树之前；`$NODE_BIN` 取自 T-03；N-11/N-12/T-22 仍是 A-2 链证据 ✅；
6. **CAND/PREP 的分阶段门**在契约里写明（SRC-01 先于 SRC-02、同轮同 EVID 根）✅；
7. v2 身份轴仍绿（`3e337a93…`，77 个文件，exit 0）✅；历史与上游原件逐位未变 ✅。

**不通过（执行层，须先修）**：
- **B1** PREP 缺 `nl011-v2-preview-selection.ts` ⇒ PREP 的 driver import 不成 ⇒ **这一轮在 PREP 跑不起来**；
- **B2** `materialize-service.ts` 的旧固定摘要在 **prepare 与 driver 两处**都陈旧 ⇒ execute 阶段会被拒 ⇒ **两处必须一起改，且新值要引用既有的外部受审 pin**（R4 `source-sha256.txt` + 其 PASS 复核），不得从 observed 自签；
- **B3** 同一份 82 行清单绑到携带内容不同的三根 ⇒ SRC-01/SRC-02 会报 MISSING_ROW ⇒ 需**每根一份预期清单**（推荐，不改产品源码）或由 MAIN 决定放宽真实复制范围（需重冻 A-2）。

**未覆盖 / 不判定**：真实窗口的 SRC-00/01/02 执行与三联；真实三根闭包；`same_round_binding` 的四条件消费（**只写未实现**）；入口自身 SHA 的账本前置核对（SRC-00-pre，**只写未执行**）；A-1…A-5 授权；原生 Chromium 实际启动样本；既有库受控只读重开。

**⇒ 候选判定：离线入口层 PASS；作为可接入执行入口的候选 NOT PASS（B1/B2/B3 未修）。** 「候选通过」**不等于**「下一个窗口会通过」。

---

## 10. 下一步（按顺序）

1. **B1（最优先，它让整轮跑不起来）**：把 `nl011-v2-preview-selection.ts`（含其 `.d.mts`）加入 `freeze.ts` 的 `REQUIRED_CLOSURE_FILES` ⇒ 随 `LANE_RUNTIME_FILES` 进 PREP；**闭包 82 行覆盖不变**，但 **PREP 的字节闭包与 identity 变 ⇒ 需重冻 A-2 产物**。
2. **B2**：把 `materialize-service.ts` 的固定摘要在 **prepare 与 driver 两处**同步换成 **`4b31ed0ae5a729a9bba8f6f47db77dff567ab2a5106c2c2b3962b4c04a440248`**，并在两处**注明它引自 `NL011_TOOL_PROVENANCE_INTEGRATION_R4/source-sha256.txt` 与该复核的 PASS 结论**（外部受审 pin，不是 observed 自签）。
3. **B3**：给闭包清单加**每根预期行子集**（checkout 82 / CAND 56 / PREP 64），验证器按该根的子集判定；清单内容一变即断模板绑定 ⇒ 顺带把「清单换了要重冻」变成结构性的；**只动候选文档，不动产品源码**。若 MAIN 选放宽真实复制范围，则须重冻 A-2 并复核隔离语义。
4. **同轮消费检查器**：把 `same_round_binding` 的四条件落成一个**只读**检查器（读三联 + 三行绑定摘要 + EVID 根 + root 映射），否则「三根闭包」只闭合了两环。
5. 修完**重跑**本候选的四套离线用例 + 本复核的八次攻击 + §6.2 的 CAND 模拟（修完应**不再**报 MISSING_ROW），再交未参与者复核。
6. **候选 ≠ 已切换**：R7 的 N-00c/N-10 仍写死 28，**实际窗口仍走旧路径**，直到 MAIN 授权并重冻。

---

## 11. 未运行项与不签

- **未运行**：真实窗口、A-1…A-5、H5、EXECUTE、Route B、PLAN、runtime freeze、Host、渲染、下载、GPU、任何数据库写入、任何 Git 写入；**没有为取证启动 build**（§6.2 的三根覆盖是**静态**按 `COPY_PATHS` 计算并用**文件复制**复现的）。
- **只写**了本文一个文件：`docs/process/V2_NL011_EXECUTION_ENTRY_INDEPENDENT_REVIEW_R1.md`。候选目录、R1 闭包原件、R7 历史与实施树**全程只读**。
- 本复核**不签** NL-011 readiness、**不签** H5、**不放行**任何阶段、**不代签**人验、**不代签**闭包与原生身份的任何独审结论。
