# NL-011 · 执行入口来源校验改接 · worker 回执 R1

日期：2026-12-14（Asia/Shanghai）
任务：Orca Task `task_82dd17e4dcf6`（Dispatch `ctx_71debb7537b9`）· ClaudeCode
依据票：`docs/process/V2_NL011_EXECUTION_ENTRY_TICKET_R1.md`（含独审修订要求）
独审输入：`docs/process/V2_NL011_READINESS_CLOSURE_INDEPENDENT_REVIEW_R1.md`（SHA `501b69e8c2dc1bb080b4b5f7371d3dae3e26eb9677c137f49e913b1f4de851da`）
实施根：`C:\workSpace\videoWorkLine\Narralens-agents\main-integration`（基线 HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`）
文档根：`C:\workSpace\videoWorkLine\Narralens`

**状态：修订候选与离线验证已交付，不是验收结论。** 本件不签任何阶段 PASS、不自签独立外审、不代签人验；**H5 与 Route B 保持未运行**；本票**不是**运行窗口的授权。

---

## 0. 摘要

- **四项修订先修完，再接入口**（一个工作包）：MAJOR-1（`--template` 强制必填）、MINOR-1（空边集即拒）、MINOR-2（清单路径从模板目录解析并核对完整实际路径）、MINOR-3（POSIX 明确拒绝盘符与 UNC 来源行）。**R1 闭包原件五份逐字节未动**，修订在**新目录**里。
- **新入口是可执行的，不靠报告标记**：`source_check_entry.mjs` 在**加载任何东西之前**核对模板/清单/验证器三者的 SHA 与 MAIN 冻结表，然后调用验证器校验 checkout / CAND / PREP 三根，**每个阶段在对应根存在后单独调用一次**，退出码即该阶段的结论。
- **旧 R7 命令 ID 的替换关系已写成语义契约**：N-00a…N-00d → **SRC-00**；N-10 → **SRC-01（CAND）/ SRC-02（PREP）**；N-11/N-12/N-13 **保留原样**；授权顺序不变。新 ID 走 **SRC-** 命名空间，不与既有执行期 ID（尤其 **E-1**）混淆。
- **按 MAIN 两次中间核对追加处理**（同一轮，未另开）：目录包含判定改用 `path.relative`、CLI 判定改用 `pathToFileURL/fileURLToPath`（路径含空格与 Windows 路径均不再判错）；**账本在加载入口前核入口自身 SHA**、调用一律用 R7 已核的 `$NODE_BIN`（A-1 取 **T-03** 已采集的那一个，**N-11/N-12/T-22 是 A-2 链证据、不得作 A-1 前置**）；**已锁验证器不查 PATH、不派生外部程序**；**同一轮三根的绑定与最终 gate 的消费规则**写明（最终摘要校验**必须覆盖同轮三个根**，缺一即该轮作废）。
- **命令形式与原账本逐字对接**：R7 的 `run_step` 是 `run_step <ID> <CWD> <cmd...>`（`shift 2` 后直接执行 `"$@"`），**CWD 与命令之间不插单独的 `--`**。MAIN 亦已从 R7 原文原样抽出 `run_step` 实证：`run_step ID CWD -- /usr/bin/true` 退出 **127**，去掉该分隔符后退出 **0**，三联均被记录 ⇒ 分隔符会让命令根本跑不起来。我已从 R7 文档**原样抽出 `run_step`**，在临时目录跑新契约的**原样调用**并核对了三联（`entry_ledger_integration.test.mjs`，4/4）。
- **离线兼容已实测**：R2 验证器 **23/23**、新入口 **14/14**、R1 闭包原件 **15/15**，对**真实集成树**只读校验 **exit 0**（`rows=82 locked=82 edges=48`）。
- **实际执行未授权也未发生**：没有真实窗口、A-1…A-5、H5、Route B、PLAN、EXECUTE、Host、渲染或数据库写入。

---

## 1. 交付物（路径与 SHA-256）

**新目录 `docs/process/V2_NL011_EXECUTION_ENTRY_R1/`**：

| 文件 | SHA-256 | 性质 |
|---|---|---|
| `source_check_entry.mjs` | `01a2b075d9efd1371069db7481e3b31263602ca70816bc0c7d95b4876dca28b4` | 新执行入口（可执行，只读） |
| `verify_source_lock.r2.mjs` | `1106c118760b14f94f898f2fda97ce474a5bc7a2d7cb501bdfce2b2123cdb751` | 验证器 **R2**（四项修订） |
| `verify_source_lock.r2.test.mjs` | `d6a9d52505fb92d9aac586a4cd80507576aa60e5b19ce6fd014824b1024c21c7` | R2 离线场景测试（23 条） |
| `source_check_entry.test.mjs` | `a291f0444eca775173ca5f570732fbfb904d2a3642825823722b52fe07619082` | 入口离线场景测试（14 条） |
| `EXECUTION_SOURCE_TEMPLATE_R1.json` | `281d58eb1f3d9d224ccdba04929adf16ba63cb2a9ec279863e60e2a2a6a43de1` | 执行来源模板（与闭包原件**逐字节相同**，仅文件名不同） |
| `CLOSURE_MANIFEST_CANDIDATE_R1.json` | `26ae65b5d3d1f94fb0b6d297d058e0460cfb0d7d09a17c31669a08ec4ac2cd4f` | 受审清单（与闭包原件**逐字节相同**） |
| `entry_ledger_integration.test.mjs` | `780a5303b68bd03f582449b271968af268652863e2c0134e0b54e7347b858256` | 入口与**原账本**的集成测试（4 条：原样抽出 R7 的 `run_step`、原样调用、三联核对、ID 不碰撞） |
| `EXECUTION_ENTRY_REPLACEMENT_CONTRACT_R1.json` | `3cf00ef14dd30e40badee5a600c87d6e4a5606b9a56083b2e5f841e7352173a8` | **实际入口替换契约**（旧命令 ID → 新命令 ID、发生时点、日志归属、同轮绑定） |
| `V2_NL011_EXECUTION_ENTRY_RECEIPT_R1.md`（本件） | 见交付消息（不能内含自身哈希） | 回执 |

**保留未动**（实测字节未变）：

| 文件 | SHA-256 | 说明 |
|---|---|---|
| `docs/process/V2_NL011_READINESS_CLOSURE_R1/CLOSURE_MANIFEST_CANDIDATE_R1.json` | `26ae65b5…` | R1 原件 |
| `…/EXECUTION_SOURCE_TEMPLATE_CANDIDATE_R1.json` | `281d58eb…` | R1 原件 |
| `…/verify_source_lock.mjs` | `debb8cd9…` | R1 原件（**未被 R2 取代**） |
| `…/verify_source_lock.test.mjs` | `0bd6b695…` | R1 原件 |
| `…/V2_NL011_READINESS_CLOSURE_RECEIPT_R1.md` | `d3d498e9…` | R1 原件 |
| `docs/execution/nl-014-consolidated-acceptance/NL011_H5_PREPARATION_READINESS_R7.md` | `ffeebed41…` | **R7 历史原件** |
| `…/NL011_R7_SOURCE_LOCK_TEMPLATE.json` | `86166ec4…` | **R7 历史原件** |
| `docs/process/V2_NL011_READINESS_CLOSURE_INDEPENDENT_REVIEW_R1.md` | `501b69e8…` | 独审回执 |

**实施根零写入**：`git status --porcelain` 仍 **477** 条，HEAD 仍 `fe665c32…`；未改任何源码、配置、测试、pin、清单或阶段状态；未做 Git 写入。

---

## 2. 四项修订（先修，再接入口）

| 编号 | 修订前（R1 闭包原件） | 修订后（R2） | 离线证据 |
|---|---|---|---|
| **MAJOR-1** | `--template` 缺省 ⇒ `template = null` ⇒ 绑定检查整段跳过 ⇒ **旧 28 行形状与清空边集的清单都能拿到 `OK`**，且降级**静默** | `--template` **必填且必须带值**：缺省 / 缺值 / 错位（值被下一个 `--flag` 顶掉）⇒ **用法错误 exit 2**，绝不判绿 | R2 场景 B1a/B1b/B1c：三种错法都 exit 2，且 stdout 里**没有** `OK source lock verified` |
| **MINOR-1** | 只判 `edges` 不是数组，**不判空** ⇒ `edges: []` 判绿 | `edges` 不是数组**或为空** ⇒ `MANIFEST_EDGES_MISSING` | R2 场景 B2（带绑定模板时也拒） |
| **MINOR-2** | 模板的清单路径只比 **basename** ⇒ 同名异目录的副本路径检查通过 | 模板的清单路径**从模板所在目录解析**，与实际清单的**完整路径**核对 | R2 场景 B3（同名异目录 ⇒ `TEMPLATE_MANIFEST_PATH_MISMATCH`）、B3b（模板与清单同迁 ⇒ 仍通过） |
| **MINOR-3** | POSIX 下 `isAbsolute("C:\\…")` 为假 ⇒ 盘符形式被规范化成相对路径，报 **缺文件**而非**路径非法** | 盘符形式与 UNC 形式**明确判为绝对路径** ⇒ `PATH_ESCAPE` | R2 场景 B4/B4b：报 `PATH_ESCAPE`，**不再**报 `MISSING_ROW:C:` |

> MINOR-2 与 MINOR-3 的修法都在**验证器**里；MAJOR-1 与 MINOR-1 同理。四项修完后，**旧形状**（28 行 + 空边集）在任何调用形态下都拿不到 `OK`。

---

## 3. 新执行入口（可执行，不是报告标记）

### 3.1 调用链

```
run_step SRC-00 "$CHECKOUT" "$NODE_BIN" "$ENTRY_FILE" --stage checkout --root "$SOURCE_ROOT"
   └─ source_check_entry.mjs
        ├─ (1) 核对冻结字节：模板 / 清单 / 验证器 三者的 SHA vs MAIN 冻结表   ← 加载任何东西之前
        ├─ (2) 三个输入从入口所在目录按精确相对文件名解析（path.relative 判包含）
        ├─ (3) 阶段根必须已存在
        └─ (4) spawn: "$NODE_BIN" verify_source_lock.r2.mjs --manifest <abs> --template <abs> --root <root>
                 └─ 逐行核对 82 行 + 48 条边（证据串在消费者字节里）
        → 退出码 = 验证器退出码；stdout 含验证器原样输出 + 一行绑定摘要 JSON
```

### 3.2 为什么它不是「靠报告标记改接」

- **绑定是强制且可证的**：入口**没有**清单/模板参数（传入未知参数 ⇒ exit 2），三个输入只能来自它自己的目录；SHA 不符 ⇒ **在加载前** exit 3。
- **行数不是判据**：入口与验证器都**不**按行数判断；清单换绑后行数变了照样通过（离线场景「manifest swap」）。
- **每个阶段在对应根存在后单独调用**：checkout 现在就有；CAND/PREP 在 A-2 之后；不再有「一次调用要求三根同时存在」。
- **退出码即结论**：0 通过；1 该根与清单不符；2 用法错误；3 冻结字节不符；4 输入缺失/异常；5 阶段根缺失。

### 3.3 按 MAIN 中间核对追加处理（同轮，未另开）

| 要求 | 处理 | 离线证据 |
|---|---|---|
| 目录包含判定在原生 Windows 上要成立 | `resolveInput` 改用 `path.relative` 判包含，**不做** `HERE + "/"` 字符串拼接 | 入口场景全部通过（14/14） |
| CLI 判定在带空格或 Windows 路径下要可靠 | 入口与 R2 验证器的 CLI 判定改用 `pathToFileURL(process.argv[1]).href === import.meta.url` | 入口场景「spaces in the path」：路径含空格仍 exit 0 且判绿 |
| 账本须在**加载入口前**核入口自身 SHA | 契约 `ledger_preconditions.entry_sha_must_be_checked_before_loading`：先 `run_step SRC-00-pre "$CHECKOUT" "$SHA256SUM_BIN" -- "$ENTRY_FILE"`，摘要须等于 MAIN 冻结的 `01a2b075…`，不符即 STOP | 契约已写明；本轮**未执行**（无窗口） |
| 命令要用 R7 已核的 `$NODE_BIN`，不是 PATH 里的 node | 契约 `ledger_preconditions.node_must_be_the_verified_one`；所有调用串一律 `$NODE_BIN`（绝对路径，N-11 解析、T-22 采集） | 契约已写明；N-11/N-12/N-13 **保留原样** |
| 已锁的验证器不使用 PATH 或外部依赖 | 验证器只用 `node:crypto` / `node:fs` / `node:path` / `node:url`；**无** `child_process`、**无** `execFile/execSync/spawnSync/spawn`、**无** `sha256sum/python/bash/ffmpeg/git` | 入口场景「locked verifier」逐项断言其字节 |
| 明确同一轮三根与最终 gate 的绑定 | 契约 `same_round_binding`：三个 ID 共享同一 EVID 根与同一份三件字节；入口在 stdout 打印绑定摘要行；消费门必须核对三联齐全且 exit=0、三行绑定摘要的三个 SHA **逐字相同**、EVID 根相同，任一不符即该轮作废 | 契约已写明；本轮**未执行**（无窗口） |

---

## 4. 旧 R7 命令 ID 的替换契约（摘要；全文见 `EXECUTION_ENTRY_REPLACEMENT_CONTRACT_R1.json`）

| 旧 ID | 旧语义与旧问题 | 新 ID | 新语义 | 验证发生时点 | 日志归属 |
|---|---|---|---|---|---|
| **N-00a** | 复制 R7 那份 **28 行**模板 | **SRC-00** | 直接用受审清单（82 行）校验 checkout 根 | A-1 只读窗内、W-0/ENV/T 采集之后、读取源码树之前 | `<EVID>/steps/SRC-00.{stdout,stderr,exit}` |
| **N-00b** | 把模板 SHA 写死成常量 `86166ec4…` | **SRC-00** | 入口在加载前核对三件字节与 MAIN 冻结表 | 同 SRC-00 | 同 SRC-00 |
| **N-00c** | 建执行锁并断言 `len(files)==28` ⇒ **行数写死**（R9 BLOCKER-01） | **SRC-00** | 入口 → R2 验证器；**行集只有清单一个来源** | 同 SRC-00 | 同 SRC-00 |
| **N-00d** | 锁文件摘要在命令之间手工传递 | **SRC-00/SRC-01/SRC-02** | 每阶段自核自己的输入字节，无跨命令手抄 | 每阶段各一次 | 各 ID 各自三联 |
| **N-10** | 一次调用要求三根同时存在 + `len(paths)==28` | **SRC-01 / SRC-02** | **分阶段**：CAND、PREP 各自单独调用 | A-2 产 CAND/PREP 之后、A-3 之前；SRC-01 先于 SRC-02 | `steps/SRC-01.*`、`steps/SRC-02.*` |
| N-11 / N-12 / N-13 | 工具采集与 PATH 闭包 | — | **保留原样**，顺序不变 | 不变 | 不变 |

**授权顺序不变**（A-1 → A-2 → A-3 → A-4 → A-5）；**本契约不新增任何授权**；SRC-00/SRC-01/SRC-02 **不是**授权，没有 MAIN 的具名授权就不得调用。

---

## 5. 命令与结果（全部离线、只读；无窗口）

| # | 命令 | 退出码 | 结果 |
|---|---|---|---|
| 1 | `node verify_source_lock.r2.test.mjs` | **0** | **`23/23 scenarios behaved as expected`**（R1 的 15 条基线 + 四项修订的 8 条） |
| 2 | `node source_check_entry.test.mjs` | **0** | **`14/14 scenarios behaved as expected`**（成功、三阶段、三根各一被篡改、缺模板、验证器被换、冻结摘要不符、换清单不靠行数、同名异目录、根缺失、用法错误、无外部依赖、路径含空格） |
| 3 | `node ../V2_NL011_READINESS_CLOSURE_R1/verify_source_lock.test.mjs`（**R1 原件**） | **0** | **`15/15`** —— R1 原件未被 R2 改坏 |
| 3b | `node entry_ledger_integration.test.mjs`（**从 R7 文档原样抽出 `run_step`**，在临时目录跑新契约的原样调用） | **0** | **`4/4`** —— `run_step` 原样抽出；SRC-00 的三联齐全且 exit 文件为 `0\n`；被篡改的根在三联里记为 `1`；新 ID 与 R7 既有 `run_step` ID 无碰撞 |
| 4 | `node verify_source_lock.r2.mjs --manifest CLOSURE_MANIFEST_CANDIDATE_R1.json --template EXECUTION_SOURCE_TEMPLATE_R1.json --root <实施根>` | **0** | `note rows=82 locked=82 edges=48` / `OK source lock verified` —— **真实集成树的只读校验** |
| 5 | 同上但**不给** `--template` | **2** | `the template binding is MANDATORY: --template is required and must carry a path` |
| 6 | `sha256sum`（本目录 7 个文件 + R1 闭包 5 个原件 + R7 两件历史） | 0 | 全部逐位一致（§1） |
| 7 | `git status --porcelain \| wc -l` / `git rev-parse HEAD`（实施根） | 0 | **477** 条；`fe665c32…` ⇒ 零写入 |
| 8 | `tsx tools/build-research-v2-source-identity.ts --check` | **0** | `Verified the research-v2 source identity 3e337a93… over 77 covered files`（v2 轴仍绿） |
| 9 | `node source_check_entry.mjs --stage checkout --root <实施根>`（**新入口跑真实集成树**） | **0** | `OK source lock verified` + 绑定摘要行（`manifest_sha256`/`template_sha256`/`verifier_sha256`/`verifier_exit:0`） |

**调用链与受检字节**：入口 → R2 验证器 → 清单的 82 行 + 48 条边；被检文件的逐项 SHA 在 `CLOSURE_MANIFEST_CANDIDATE_R1.json` 内（与闭包原件逐字节相同）；入口自身与三个冻结输入的 SHA 在契约 `entry_contract.frozen_inputs` 与 `ledger_preconditions` 内。

---

## 6. 历史证据字节不变（实测）

| 件 | SHA-256 | 与前次记录一致 |
|---|---|---|
| R7 readiness | `ffeebed41899b30979799f997b737ec67b0be653904ab1d4de40a9d1bc2a2594` | ✅ |
| R7 source-lock 模板 | `86166ec49527d46797ad6ce58afabb5efd8fa0f06c62f2a61179f1bd06112a6a` | ✅ |
| 闭包 R1 五件 | `26ae65b5…` / `281d58eb…` / `debb8cd9…` / `0bd6b695…` / `d3d498e9…` | ✅ 全部未变 |
| 闭包独审回执 | `501b69e8c2dc1bb080b4b5f7371d3dae3e26eb9677c137f49e913b1f4de851da` | ✅ |
| 上游来源锁候选 | `ebd037310cb210a69d7c0a62498dcd9aab9ce3b8b329aee9c1218158d8a9fddc` | ✅ |

---

## 7. 离线兼容 vs 实际执行（明确分开）

| | 状态 |
|---|---|
| **离线兼容** | ✅ 已验证：临时目录里的成功与失败路径、跨平台路径判定（`path.relative` / `pathToFileURL`）、绑定强制性（模板必填、冻结字节前置核对）、清单换绑与**行数无关**、三根任一被篡改即停、缺模板 / 同名异目录 / 验证器被换 / 冻结摘要不符 / 根缺失 / 用法错误 / 无外部依赖 / 路径含空格；以及**真实集成树**的只读校验（exit 0） |
| **实际执行** | ❌ **未授权、未执行**：没有真实窗口、A-1…A-5、H5、Route B、PLAN、EXECUTE、Host、渲染、下载、数据库写入、Git 写入 |

**离线兼容 ≠ 执行授权。** 本件不改变任何授权或阶段状态；切换到新入口需要 MAIN 授权、重冻执行入口，并在新窗口按 SRC-00/SRC-01/SRC-02 调用。

### 实际窗口未跑项（逐条保留）

| 项 | 状态 |
|---|---|
| 真实窗口的 SRC-00 / SRC-01 / SRC-02 执行与三联 | **NOT_RUN**（本轮无窗口、无授权） |
| 入口自身 SHA 的账本前置核对（SRC-00-pre） | **NOT_RUN**（仅写入契约） |
| source / CAND / PREP 三根的**真实**闭包（CAND/PREP 尚未生成） | **NOT_RUN**（本轮只验证了 checkout 根与离线复制根） |
| 外部工具锁 T-01…T-22 的绝对路径/版本/SHA | **NOT_RUN**（N-11/N-12/N-13 保留原样，本票未采集） |
| 原生 Chromium 的实际启动样本 | **NOT_RUN / OPEN**（属原生线，不在本票范围） |
| 既有库的受控只读重开 | **NOT_RUN / OPEN**（属迁移兼容线，不在本票范围） |
| A-1…A-5 授权、H5、Route B | **NOT_RUN / 未签发** |

---

## 8. 独审建议（给未参与者的复核者）

1. **先复核四项修订本身**：R2 验证器与 R1 原件的差分应当只有（a）`--template` 必填与 exit 2、（b）空边集拒绝、（c）清单路径按模板目录解析并比全路径、（d）盘符/UNC 判为绝对路径；**外加** CLI 判定的 `pathToFileURL` 改动。回执 §2 给了逐项前后对照与对应场景编号。
2. **再看入口的绑定是否真的强制**：建议专门尝试「不给 `--template`」「`--template` 后面直接跟 `--root`」「把验证器换掉」「把清单换掉但不改冻结表」「把清单换掉并重绑模板与冻结表」五种调用，逐个看退出码与 stdout。
3. **核对同轮绑定规则是否可执行**：契约 `same_round_binding` 的三条消费条件（三联齐全且 exit=0、三行绑定摘要的三个 SHA 逐字相同、EVID 根相同）应当能被一个只读检查器实现；本轮**未**实现它，因为它属于执行窗口的门。
4. **核对「不新增基础设施」**：入口不创建目录、不写库、不启动 Host、不渲染、不派生外部程序；离线用例断言了验证器无 `child_process`、无 `sha256sum/python/bash/ffmpeg/git`。
5. **核对候选 ≠ 已切换**：本件只提供替换物与契约；R7 的 N-00c/N-10 仍写死 28，**实际窗口仍走旧路径**，直到 MAIN 授权并重冻。
6. **本作者不得自签**：本件的作者也是来源锁候选与闭包候选的作者 ⇒ 本闭包的独立复核须由未参与者做（闭包独审 R1 已作为该闭包的独立复核来源之一）。

---

## 9. 明确不签

本件**不签** NL-011 readiness、**不签** H5、**不放行**任何阶段、**不代签**人验、**不代签**闭包与原生身份的任何独审结论、**不改写** R7/R8/R9 历史与既有阶段状态、**不改**任何产品源码与既有执行入口、**不做**任何 Git 或数据库写入。
