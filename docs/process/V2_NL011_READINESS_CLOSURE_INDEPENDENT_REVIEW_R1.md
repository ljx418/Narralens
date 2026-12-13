# NL-011 来源闭包与离线执行模板 · 未参与者独立复核 R1

日期：2026-12-14（Asia/Shanghai）
复核者：ClaudeCode worker（Orca Task `task_02431c1fad72` / Dispatch `ctx_738e295fac89`），**未参与本候选的实施**
复核对象：`docs/process/V2_NL011_READINESS_CLOSURE_R1/` 五个文件（作者 `ctx_63b7bda526db`）
实施源码基线：`C:\workSpace\videoWorkLine\Narralens-agents\main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`
依据票：`docs/process/V2_NL011_READINESS_CLOSURE_RELEASE_R1.md`

> **本复核不签 NL-011 readiness，不签 H5，不放行任何阶段，不代签人验。**
> 下面只针对「闭包清单 + 执行来源模板候选 + 只读验证器」这一件事。

---

## 0. 结论

| 判定 | 范围 |
|---|---|
| **候选在其自身范围内 PASS** | 闭包清单的形状与分类、48 条边的**真实语义**、模板不含行/行数、验证器 15 条离线场景、真实集成树只读实跑（`rows=82 locked=82 edges=48`，exit 0）——全部成立，且我独立复现。 |
| **但有 1 项 MAJOR、3 项 MINOR** | MAJOR 落在**执行绑定边界**：`--template` 缺省时验证器**静默降级**并通过，**28 行的旧清单与清空边集的清单都能拿到 `OK`**。这与工具自己声明的第一原则「缺什么就拒绝」相抵触。 |
| **候选通过 ≠ 旧真实入口已接新模板** | **明确不成立**：R7 的 **N-00c / N-10 仍把 28 写死在断言里**（§6）。漂移只在**候选路径**上被结构性消除，真实入口**尚未接入**（候选自己的 OPEN-01 亦如此登记）。 |

**总体：NOT PASS（候选可作冻结候选，但执行绑定边界须先修）。** 理由：不是清单或模板的内容有错，而是**能把旧 28 行形状判成绿的工具**目前存在，且它正是漂移的来源。

---

## 1. 五个文件的完整 SHA 与回执核对

| 文件 | SHA-256 | 字节 | 回执 §1 登记 | 一致 |
|---|---|---:|---|---|
| `CLOSURE_MANIFEST_CANDIDATE_R1.json` | `26ae65b5d3d1f94fb0b6d297d058e0460cfb0d7d09a17c31669a08ec4ac2cd4f` | 58 739 | 同 | ✅ |
| `EXECUTION_SOURCE_TEMPLATE_CANDIDATE_R1.json` | `281d58eb1f3d9d224ccdba04929adf16ba63cb2a9ec279863e60e2a2a6a43de1` | 4 068 | 同 | ✅ |
| `verify_source_lock.mjs` | `debb8cd91c3fce23f66e62d013d9cb267299333ad9e54a65ff503bd0faa85fa3` | 14 002 | 同 | ✅ |
| `verify_source_lock.test.mjs` | `0bd6b6959715bfc9b36ee2e17606ef44be4c61c6c112205c8bced09fc5cb7bf5` | 11 094 | 同 | ✅ |
| `V2_NL011_READINESS_CLOSURE_RECEIPT_R1.md` | `d3d498e96d9f866d7f8e934712dedd06a8959c24fc64192ce0967f54109c3d88` | 19 130 | （回执不内含自身哈希） | — |

**回执自身的一致性核对**（逐项复算，不是照抄）：
- 出处分类计数 **22 / 29 / 6 / 25**（`reviewed-independent` / `observed-lock-row` / `observed-documentary-only` / `locked-by-this-candidate-pending-review`）——与清单实际一致 ✅；
- 回执 §2.3 的边组分布（3+3+6+2+6+1+4+4+6+9+1 = **48**）与清单实际边数一致 ✅；
- 回执 §6 列出的失败项与代码里实际抛出的项**逐条对得上**（`TEMPLATE_BINDING_FIELD_MISSING`、`TEMPLATE_MANIFEST_PATH/SHA/CONTENT_MISMATCH`、`MALFORMED_ROW`、`MANIFEST_ROWS_MISSING`、`DUPLICATE_PATH`、`PATH_ESCAPE`、`MISSING_ROW`、`DIGEST_MISMATCH`、`EDGE_FIELD_MISSING`、`EDGE_EVIDENCE_EMPTY`、`EDGE_CONSUMER_NOT_LOCKED`、`EDGE_PRODUCER_NOT_LOCKED`、`EDGE_NOT_FOUND`）✅；
- 回执 §3 对 `materialize-service.ts` 的更正（上一份刷新回执记「无独审冻结」**过严**，此处改为「已独审、范围有界」）——我核了 `NL011_TOOL_PROVENANCE_INTEGRATION_R4/INDEPENDENT_REVIEW.md` 与 `source-sha256.txt`，**该文件确在六个哈希之内** ✅，更正**属实**。

---

## 2. 82 条路径与 48 条边：真实语义（独立复核）

### 2.1 48 条边**不是**字符串自称 —— 逐条独立解析

验证器对边的检查是「**证据串出现在消费者字节里**」。这**比自称强，但仍不是语义**——证据串可能出现在消费者里，却并不指向所声称的生产者（例如两个文件同名，或消费者其实引用了别处）。

我写了**自己的解析器**（不复用候选的任何代码）逐条解析：
- 提取消费者真实的 import / require / `import()` / **`new URL("./x.mjs", import.meta.url)`** 规格符；
- 按仓库的 `.js`→`.ts/.tsx/.mts` 约定把每个相对规格符解析成实际文件；
- 与该边声称的 `producer` 比对；
- 非 import 类边另按其语义核对（`data` 边：生产者的字节里确有对应表的 `CREATE TABLE`；`registry` 边：注册表消费者的字节里确实列着生产者的路径，且文件存在；`file-read` / `indirect-via-pin` 边同理）。

**结果：48 / 48 全部确认为真实引用，0 条只靠字符串命中。**

首轮我的解析器报了 4 条「只命中字符串」，逐条查证后**全部是我自己的检查器缺口，不是候选的缺陷**：两条是 worker 用 `new URL("./media-process-policy.mjs", import.meta.url)` 这类动态 URL 加载同目录文件（正则没覆盖），两条是 registry 边（我查错了方向——注册表在**消费者**一侧）。补齐后 48/48。

### 2.2 82 条路径：不是遗漏，是**写明的边界**

我扫了整棵树的 import 图（排除 node_modules/dist/var/vendor/fixtures）：**53 条被锁文件有锁外的导入者**。逐类看，它们都属于候选**明写**的边界规则之内：

| 类别 | 例 | 规则的哪一条 |
|---|---|---|
| 接受程序自己要比对的字节 | `nl011-v2-candidate-build.mjs`、`nl011-v2-prepare.ts`、`round11-evidence/*` | (a) |
| 枢纽模块 | `src/contracts/agent-driven-types.ts`（**223 个**导入者）、`src/host/projects/revision-store.ts`（**150+**）、`src/host/server.ts` | 规则外的**明写**承担机制 |
| 独立复核冻结件 | R2 判据模块、四条 NL-011 v2 独审线 | (b) |
| 已核实的消费边端点 | 48 条边的两端 | (c) |

**82 条里 34 条不是任何边的端点** —— 全部落在上面三类里（接受程序自己的脚本/证据、枢纽模块、测试与数据行）。**没有发现「被锁但读不到」的行**。

### 2.3 边界外 162 个导入者由谁承担：**v2 身份轴**，且它**此刻是绿的**

回执 §2.4 说：枢纽模块的直接导入者（**162** 个）不逐个进清单，它们的传递闭包由 **v2 身份轴**承担（机械闭合，77 成员，`--check` exit 0）。

我核了这一条：v2 源清单的 **77 个成员中，只有 13 个在 82 条被锁行内**，其余 **64 个**是**另一把锁**（`contracts/agent-driven-a.v2.source-manifest.json` + 自己的 identity digest）的内容 —— 也就是说，**边界外不是被本候选锁住的，而是被 v2 轴锁住的**。这与回执的表述一致，但要点明：**被承担的是另一把锁，不是这一把**。

**那把锁此刻是否绿？** 我实测：`src/host/agent-driven/research-template-v2-identity.ts:276` 的冻结常量现为 `3e337a93e6613ef5ac1bdf63ef50c870231e847c69bed168c47393c2051c05c4`，与**当前字节**算出的 identity digest **逐位相同** ⇒ **v2 轴现在是绿的**（MAIN 已在上游更新了该常量）⇒ 边界所依赖的承担机制**当前成立**。

---

## 3. 独立复跑

| # | 命令 | 退出码 | 结果 |
|---|---|---|---|
| 1 | `node verify_source_lock.test.mjs` | **0** | `15/15 scenarios behaved as expected`（逐条名称与回执 §6 的清单一致） |
| 2 | `node verify_source_lock.mjs --manifest CLOSURE_MANIFEST_CANDIDATE_R1.json --template EXECUTION_SOURCE_TEMPLATE_CANDIDATE_R1.json --root <实施根>` | **0** | `note manifest_content_sha256=043c6b60…` / `note rows=82 locked=82 edges=48` / `OK source lock verified` |

**只读**：验证器只 `SELECT`/读文件/算摘要；它**不执行**清单里的任何命令、不启动 Host、不渲染、不写库。复核全程未启动 Host、未执行窗口/H5/Route B、未渲染、未写库。

---

## 4. fail-closed 核对（逐条对代码）

**做到的**（我逐条读过并与实际失败项对照）：
- 行必填 `path/sha256/role/provenance_class/verification_boundary`，`sha256` 必须 64 位小写十六进制 ✅；
- 路径先规范化再比较：`src/a.ts` 与 `./src/a.ts` 算重复 ✅；
- 越界 / 绝对路径 / 含 `..` ⇒ `PATH_ESCAPE`；**符号链接的真实路径越界在读字节之前**判定 ✅（`pathEscapes` → 存在性 → `realPathEscapes` → 才读字节）；
- 缺文件 / 摘要不符 ⇒ `MISSING_ROW` / `DIGEST_MISMATCH` ✅；
- 边必填三字段，**`evidence` 为空即拒**（空串会匹配任意文本）✅；
- 边的两端**必须都在锁内**，否则 `EDGE_CONSUMER_NOT_LOCKED` / `EDGE_PRODUCER_NOT_LOCKED` ✅；
- 证据串不在消费者字节里 ⇒ `EDGE_NOT_FOUND` ✅；
- 清单没有行 ⇒ `MANIFEST_ROWS_MISSING` ✅。

**没做到的**（见 §5）：模板缺省不拒；边集为空不拒；POSIX 下 Windows 盘符不按绝对路径拒。

---

## 5. 执行绑定边界（MAIN 中间复核追加的三问）

> 全部复现在工作区外的 `/tmp/nl011-closure-review/`，**候选与实施树零写入**。

### 5.1 MAJOR-1 · `--template` 缺省 ⇒ 静默降级，旧 28 行形状判绿

**复现**：

```
构造一个 28 行的清单（沿用 R7 §4.6 的旧行集，按当前字节重算摘要），边集清空：
  node verify_source_lock.mjs --manifest /tmp/.../manifest-28.json --root <实施根>
    → exit 0   OK source lock verified          ← 旧形状被判绿

同样地，把 82 行清单的 48 条边全部删掉：
  node verify_source_lock.mjs --manifest /tmp/.../manifest-noedges.json --root <实施根>
    → exit 0   OK source lock verified          ← 48 条边一条不查也判绿

模板传了但值被 shell 吞掉（--template 后面直接跟下一个 --flag）：
  node verify_source_lock.mjs --manifest … --template --root <实施根>
    → exit 0   OK source lock verified          ← 静默降级，不提示

同样两个清单 WITH --template：
  → exit 1   TEMPLATE_MANIFEST_PATH_MISMATCH / _SHA_MISMATCH / _CONTENT_MISMATCH   ← 绑定确实起作用
```

**性质**：候选所声称的「结构性消除 28 行漂移」**只在传了 `--template` 时成立**。工具本身在 `main()` 里把 `--template` 做成**可选**，缺省时 `template = null`，于是 `verifyRoot` 里那个 `else if (template !== null && template !== undefined)` 分支**不成立**，模板绑定检查**整段被跳过**。而工具自己的头注释写的是「**FAIL CLOSED（这是本工具的第一原则）：缺什么就拒绝**」——**模板缺省这一项没有兑现**。

**严重度**：**MAJOR**。理由不是清单或模板的内容有错（它们都对），而是：
1. 这**正是**本候选要消灭的那种漂移形状（旧 28 行清单）现在**可以被判绿**；
2. 降级是**静默的**：`--template` 无值时也判绿，且没有任何提示；
3. 真实执行入口一旦漏写或写错这个参数，就会在**没有任何失败项**的情况下通过——这正是 fail-closed 要防的那一类。

**给执行入口的条件**（不是给候选工具的）：真实入口**必须**把模板绑定做成**强制**，且**必须**能证明它传了。三种可接受的形态，任选其一即可：
- (i) 入口把 `--template` 作为**必填参数**，缺参数 ⇒ 用法错误 ⇒ exit 2（工具已支持 exit 2 的用法错误通道）；
- (ii) 工具新增一个显式的 `--unbound` 模式：不给 `--template` 时**必须**显式声明 `--unbound`，并打印醒目标记、**用与通过不同的退出码**（例如 3），让「未绑定」永远不可能被读成「已验证」；
- (iii) 入口在调用前后**各算一次**清单与模板的绑定摘要并写入证据，缺任一次即 STOP。

### 5.2 MINOR-1 · 边集为空不被拒（回执 §6 的表述与实现不符）

**复现**：`edges: []`（数组但为空）⇒ `Array.isArray` 为真 ⇒ **不报 `MANIFEST_EDGES_MISSING`** ⇒ 判绿。代码里只判了「edges 不是数组」，**没判空**；而**行**是判了空的（`rows.length === 0` ⇒ `MANIFEST_ROWS_MISSING`）。回执 §6 的表格写的是「清单没有行 / 没有边 ⇒ `MANIFEST_ROWS_MISSING` / `MANIFEST_EDGES_MISSING`」——**「没有边」那一半没有实现**，15 条离线场景里也**没有**覆盖它（「empty manifest」那条测的是没有**行**）。

**严重度**：**MINOR**。传了 `--template` 时，内容摘要仍会因边集变化而断裂（实测 exit 1）⇒ 真正的执行路径是安全的；**不传模板时**（§5.1）48 条边完全不受约束。修复是一行：`manifest.edges.length === 0` 也报 `MANIFEST_EDGES_MISSING`。

### 5.3 MINOR-2 · 模板的清单路径只比 basename

**复现**：模板里 `manifest.path` 是相对路径时，比较**只取 basename**：
- 同名、字节相同、放在**另一个目录**的清单副本 ⇒ **exit 0 通过**（可接受：字节相同，本就是同一份）；
- 同名、**内容被改过**的副本 ⇒ 路径检查仍过（basename 相同），但 **SHA 与内容摘要两项都断** ⇒ exit 1 ✅。

**结论**：basename 比较**被 SHA + 内容摘要两项兜住**，**不是可利用的口子**；只是表述比它实际保证的更弱。**严重度 MINOR**（应比全路径比较）。

### 5.4 MINOR-3 · POSIX 下的 Windows 盘符被当成相对路径

**复现**：把一行改成 `C:\Windows\System32\drivers\etc\hosts` ⇒ 报的是 **`MISSING_ROW:C:/Windows/System32/drivers/etc/hosts`**，而不是 `PATH_ESCAPE`。

**性质**：`normalizeRelativePath()` 用 `isAbsolute()` 判绝对路径，而 POSIX 上 `isAbsolute("C:\\…")` 为假；`slashed.startsWith("/")` 也不成立 ⇒ **盘符形式被规范化成相对路径** `C:/Windows/…`，随后被解析到根内的 `<root>/C:/Windows/…` ⇒ **读不到 ⇒ MISSING_ROW**。
**fail-closed 仍然成立**（exit 1、拒绝、不放行），只是**失败原因不精确**（报「缺文件」而不是「路径非法」）。在 **Windows** 上 `isAbsolute("C:\\…")` 为真 ⇒ 正确报 `PATH_ESCAPE` ✅。

**严重度 MINOR**：不影响放行，只影响归因。修复是一行：把 `/^[A-Za-z]:[\\/]/` 也判为绝对路径。

---

## 6. 28 行漂移：候选路径已消除，**旧真实入口尚未接入**

**候选路径（已消除）** —— 我逐字核了模板：`row_set.source` 明写「本模板不写行数、不写路径、不写摘要」，模板的**唯一**绑定是清单的 `path` + 文件 `sha256` + `content_sha256`；实测模板 JSON 里**不含任何行、不含行数**（`contains a bare line count? False`）。清单改 ⇒ 内容摘要变 ⇒ 绑定当场断裂（实测 exit 1）⇒ **漂移在这条路径上被结构性消除，而不是再打一次补丁** ✅。

**旧真实入口（未接入）** —— R7 的命令账本里，**28 仍然写死在两处断言中**：

| 位置 | 原文 |
|---|---|
| R7 §6.3 **N-00c** | `... assert len(files)==28 and len({x["path"] for x in files})==28; ...`（并把模板自身的 SHA 钉死为 `86166ec4…`） |
| R7 §6.3 **N-10** | `... assert len(paths)==28 and len(set(paths))==28; ...`（`SOURCE_LOCK_SHA256` 取自 N-00d 的 stdout） |
| R7 §11 自检 | 「source-lock 模板 **28 路径**已建立」 |

⇒ **旧真实入口仍然会按 28 行断言**，一旦模板行集变化，它会以「漂移」的方式失败或（更糟）**按旧集合通过**。本候选只提供了**替换物**，**替换需要 MAIN 授权并重冻执行入口**（候选自己的 OPEN-01 登记**属实**）。

**⇒ 明确区分**：
- **候选通过**：清单/模板/验证器三件自洽且可复核；漂移在候选路径上被结构性消除；
- **旧真实入口未接新模板**：R7 的 N-00c / N-10 仍按 28 断言 ⇒ **当前**任何执行窗口走的**仍是旧路径**，候选**尚未**对真实执行产生任何约束力。

---

## 7. 未运行项与边界

- **未运行**：生产 Host、测试 Host、H5、EXECUTE、Route B、PLAN、runtime freeze、渲染、下载、GPU、任何**窗口**；未写任何库；未改任何源码、候选、历史材料或阶段状态；未 `git add/commit/push`。
- **未验证**：真实账本上的三根（source/CAND/PREP）闭包（候选与 PREP 尚未生成）；模板被**真实执行入口**采用的形态；原生 Chromium 的实际启动样本；既有库的受控只读重开。
- 本复核**只写了本文一个文件**：`docs/process/V2_NL011_READINESS_CLOSURE_INDEPENDENT_REVIEW_R1.md`。全部复现脚本、探针与中间产物都在工作区外的 `/tmp/nl011-closure-review/`。

---

## 8. 下一步（按顺序）

1. **先修 MAJOR-1**：让模板绑定在执行入口**强制且可证**（§5.1 的 (i)/(ii)/(iii) 任一）。**在此之前不要把候选接进真实执行入口** —— 现在接进去，一个漏参数就能让旧 28 行形状判绿。
2. **顺手修三处 MINOR**：边集为空即拒（`MANIFEST_EDGES_MISSING`）；模板清单路径比全相对路径而非 basename；POSIX 下把 Windows 盘符判为绝对路径。
3. **接入口时同步重冻 R7 的 N-00c / N-10**（它们仍写死 28），并把 §6 的「候选通过 ≠ 旧入口已接入」写进新执行入口的**判读说明**，避免有人把候选的 PASS 读成执行路径已换。
4. **交未参与者复核**（本候选的作者是上一份来源锁候选的作者，按其自述不得自签；本复核亦为第三方，可作为该闭包的独立复核来源之一）。
5. 其余 OPEN（原生 Chromium 实际启动、既有库受控只读重开、A-1…A-5 未签发、三方闭包未验）**不在本票范围**，维持 OPEN。

---

## 9. 明确不签

- 本复核**不签** NL-011 readiness、**不签** H5、**不放行**任何阶段、**不代签**人验、**不代签**原生身份的独立外审（那一票是另一条线）。
- 本复核**没有**把「候选通过」读成「旧真实入口已接新模板」—— §6 已把两者的差别写明。
- 本复核**没有**以文档结论代替运行：48 条边的**真实引用**是我逐条解析消费者字节得到的；快照/只读/清单摘要是**实跑**得到的；`--template` 缺省、边集为空、basename 比较、Windows 盘符四项**都是复现**得到的。
