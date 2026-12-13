# NL-011 · H5 输入边界声明 R1（哪些字节必须稳定、稳定到什么判据、由谁宣布）

Orca 票 `task_6054804a09e7` / dispatch `ctx_b0d2458027ba` / terminal `term_3e75ac80-ec6a-4602-9bf5-c5e87d934558`（Claude）。
2026-12-11。工作树：`/mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration`（= `C:\workspace\videoworkline\Narralens-agents\main-integration`）。

**本文件是输入边界的声明：它说清「哪些字节必须稳定」「稳定到什么判据」「由谁宣布窗口」。**
**它不是边界的宣告，不是候选，不是冻结，不是外审，不声明任何 PASS。**

---

## 0. 本文件是什么 / 不是什么

| 是 | 不是 |
|---|---|
| 一份**范围与判据的声明**：把「H5 的输入必须字节稳定」这件事写成可判定的形式 | 一份**边界宣告**：本文件**不**宣布任何时刻的字节边界，也不宣布任何窗口已开 |
| 一份**权限的声明**：写明只有 MAIN 可以开窗/关窗，本 lane 与其它 lane 不得自开 | 一份**授权书**：本文件**不**授权 build / prepare / capture / freeze / sign / EXECUTE / Host / media / render |
| 一份**证据要求的声明**：写明窗口要留下什么证据、证据放在哪、怎么自校验 | 一份**证据**：本文件**不是**任何一轮跑测的证据，也不替代 R11 回执 |

本轮**只做了**两件事：(a) 把 `nl011-v2-prep-coherence.py` 的清单来源改成 freeze 的**同一份** `REQUIRED_CLOSURE_FILES` 定义（§1.2）；(b) 写本文件。
本轮**没有**跑任何测试 / build / prepare / capture / freeze / sign / EXECUTE / Host / media / render；**没有**改 `src/`、`contracts/`、`tools/`、`fixtures/`、`tests/**`、`docs/execution/nl-010-*/`、`docs/execution/nl-013-*/`、既有回执与既有证据；**没有** commit / push / stage / reset / stash / clean。

---

## 1. 事实基础（本轮**直接**测量的快照，2026-12-11）

| 路径 | SHA-256 | 字节 | 说明 |
|---|---|---|---|
| `docs/execution/nl-011-queue-recovery/nl011-v2-freeze.ts` | `7a674202f1581e973b53f4b971e05acf2461b9953b1aadadc1d15a557bac60ec` | 23 395 | **未改**。`REQUIRED_CLOSURE_FILES`（第 56–83 行）= **26** 项；`LANE_RUNTIME_FILES`（第 92 行）= 同一份列表（`= REQUIRED_CLOSURE_FILES`） |
| `docs/execution/nl-011-queue-recovery/nl011-v2-prep-coherence.py`（改前） | `ddcad0736eadcd72b17fca974db628fd27591c5d4eff589bfe445a290bb9e0eb` | 3 880 | 旧手抄清单 **19** 项（第 21–39 行），比 freeze 少 **7** 项 |
| `docs/execution/nl-011-queue-recovery/nl011-v2-prep-coherence.py`（改后） | `d301ff9bd4a165a2959c9fd5aaa572483f5578ea8fd26726b6385d03e86664ce` | 9 953 | 清单**不再手抄**：从 freeze 读出；读不出即**停手** |
| `docs/execution/nl-011-queue-recovery/NL011_H5_PREP_READINESS_R1.md` | `ad5debb6a1ae98046eed820dbcc85c1e4617e255c89e3d3478bd0275bc38278f` | 34 442 | **未改**（只读审计报告） |
| `docs/execution/nl-011-queue-recovery/nl011-v2-candidate-build.mjs` | — | — | **未改**。`COPY_PATHS`（第 45–49 行） |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts` | — | — | **未改**。`COPY_PATHS`（第 58–62 行）= 候选的 9 项 **+ `LANE_RUNTIME_FILES`（= 26）** |

### 1.1 本轮窄改：`prep-coherence.py` 的清单同源（就绪度 R1 的 C3）

旧清单是**第二份手抄**：19 项，比 freeze 的 26 少 7 项 ⇒ H5 的「准备副本 == 检出」逐字节闸门在**这 7 项上没有任何证据**（就绪度 R1 §2.6），其中包含 R10 唯一新增的生产件 `nl011-v2-preview-receipts.ts`。改法：

- 清单**从** `nl011-v2-freeze.ts` 的 `REQUIRED_CLOSURE_FILES` **读出**（读的是与被比较的 freeze 同一份字节），不再在本文件里维护第二份清单；
- 读法**防御性**：声明缺失 / 不是数组字面量 / 元素不是纯字符串字面量 / 条目重复 / 路径不是仓库相对路径 / 列表为空 —— **一律 fail closed**（退出码 **2**，stderr 打印原因），**不得**退化成更短的清单；
- **比较语义与退出码未变**：`0` = 副本与检出同字节；`1` = 有差异或副本缺件；`2` = 用法错 / 准备树不在 / 清单读不出。

### 1.2 为什么「同源」是 H5 输入边界的一部分

prepare 端拷进副本的是 freeze 的 26 项；闸门比的就必须是**同一份 26 项**。清单不同源时，闸门可以在缺件的情况下**看起来通过**——它只检查自己知道的那几项。⇒ **scope B 的定义必须是 freeze 的 `REQUIRED_CLOSURE_FILES`，不是任何一份抄写。**

---

## 2. 范围：H5 输入里**必须字节稳定**的路径

### 2.1 scope A：H5 候选/准备副本要拷走的树（`COPY_PATHS`）

| 路径 | 种类 | 为什么在范围内 |
|---|---|---|
| `src/` | 树 | Host 的运行时代码；`prep-coherence` 也逐字节比这棵树 |
| `contracts/` | 树 | 合同（JSON/schema/registry） |
| `tools/` | 树 | 构建与身份脚本 |
| `fixtures/` | 树 | 夹具（`fixtures/d1-30s`） |
| `tests/fixtures/` | 树 | 假 runner 等夹具 |
| `docs/agent-driven-v1/cp-a0/` | 树 | 契约侧文档 |
| `package.json` | 文件 | 依赖与脚本；**同时**在 scope B |
| `tsconfig.json` | 文件 | 根 typecheck 的配置；**同时**在 scope B |
| `pnpm-lock.yaml` | 文件 | 锁文件；**同时**在 scope B |

（`candidate-build.mjs` 第 45–49 行；`materialize-host-prepare.ts` 第 58–62 行的前 9 项相同。）

### 2.2 scope B：闭包文件（`REQUIRED_CLOSURE_FILES`，**26** 项）

**定义处唯一**：`docs/execution/nl-011-queue-recovery/nl011-v2-freeze.ts` 第 56–83 行。

| 组 | 项数 | 路径 |
|---|---|---|
| lane 模块（`.ts`） | 9 | `nl011-v2-materialize-host-{driver,prepare,guards,verdicts}.ts`、`nl011-v2-claim-observer.ts`、`nl011-v2-preview-receipts.ts`、`nl011-v2-project-ledger.ts`、`nl011-v2-isolated-host.ts`、`nl011-v2-freeze.ts` |
| lane 模块（`.mjs`/`.d.mts`） | 6 | `nl011-v2-isolated-modules.{mjs,d.mts}`、`nl011-v2-owned-roots.{mjs,d.mts}`、`nl011-v2-candidate-{build,capture}.mjs` |
| lane 配置 | 1 | `tsconfig.driver.json` |
| lane 脚本（round E） | 4 | `nl011-re-e03-start-classic.sh`、`nl011-re-e04-facts.mjs`、`nl011-re-e05-materialize.mjs`、`nl011-re-e07-stop.sh` |
| lane 脚本（v2 run） | 2 | `nl011-v2run-start-classic-host.sh`、`nl011-v2run-start-v2-runtime.sh` |
| 夹具 | 1 | `tests/fixtures/fake-runner.mjs` |
| 根文件 | 3 | `package.json`、`pnpm-lock.yaml`、`tsconfig.json`（**与 scope A 重叠**） |

⇒ **A ∪ B = 32 条**（6 棵目录树 + 22 个 lane 文件 + `tests/fixtures/fake-runner.mjs` + 3 个根文件）。

### 2.3 scope C：依赖树（`node_modules/`）

候选与准备副本**不共享**依赖树：`candidate-build.mjs` 用 `replaceWithMaterializedCopy(CHECKOUT/node_modules)` 把它**物化**成自己的副本。所以检出里的 `node_modules/` 是 h5 的输入字节，判据是：

- `package.json` 与 `pnpm-lock.yaml` 的 sha256 在窗口内不变（**范围 A/B 内**，硬判据）；**且**
- prepare 端自己的依赖树审计通过（`nl011-v2-materialize-host-prepare.ts` 第 433 行：物化结果 `verified` 为真、无 escaping 链接、无 broken 链接；捕获件里对应 `escaping_links` / `broken_links` / `verified`），结果写进 h5 账本。

**本文件不要求**窗口内对整个 `node_modules/` 做逐文件再哈希：它的字节由锁文件钉住、其完整性由准备端的物化审计钉住；要求全量再哈希会把窗口的代价放大到不可用，且不增加任何一条可判定的保证。

### 2.4 明确**不在**范围内（范围外的写入不影响 H5 输入）

- `/tmp/nl011-v2prep.2026-12-10h4/**` 与 `/tmp/nl011-v2cand.2026-12-10h4/**`（h4 现场：**只读引用，永不覆盖**，h4 的受控 EXECUTE **已被消费，永不重跑**）；
- 既有证据目录 `round8-*`、`round9-evidence/**`、`round10-evidence/**`（**只读**；新证据写 `round11-evidence/**`）；
- `docs/execution/nl-010-*/`、`docs/execution/nl-013-*/`（别的 lane 的目录；**只读**）；
- 本 lane 目录内的**回执与报告**（散文，不是执行输入）；
- 运行时数据库与账本（`var/`、`runtime/host.sqlite`）——它们是**产物**，不是输入。

---

## 3. 判据：什么算「字节稳定」

### 3.1 定义

**「字节稳定」= 在窗口开启与关闭两个时刻，范围内每个路径的「内容字节」完全相同。**

- **不要求**树是干净的：范围内文件可以本来就是脏的（`M`/`??`），脏不脏与稳定无关；
- **不要求**没有别的 lane 在写：只要求**没有人写范围内**；
- **不要求**文件时间戳不变：`cpSync` 带 `preserveTimestamps`，而写者也能只改内容不动 mtime ⇒ **mtime 不是判据**。

### 3.2 四条判据（**全部**满足才算稳定）

| 判据 | 测什么 | 怎么测 | 失败意味着 |
|---|---|---|---|
| **A：成员集合** | 范围内**有哪些**文件、各自的脏状态 | 开窗/关窗各跑一次 `git status --porcelain --untracked-files=all -- <scope>`，两次输出**逐字相同** | 范围内有文件被**新增/删除/改名**（或被 `git add`/`git rm` 改变了脏状态） |
| **B：内容字节** | 范围内每个文件的**内容** | 开窗/关窗各存一次逐文件清单（路径 / 字节数 / sha256），两次清单**逐行相同** | 范围内某个文件的字节**变了**（哪怕它的脏状态前后都是 `M`） |
| **C：清单自身可钉** | 范围**定义**本身 | 窗口证据里写下 scope 清单文件自身的 sha256 | 范围被中途改写，判据失去意义 |
| **D：依赖树** | 依赖的**解析** | `package.json`/`pnpm-lock.yaml` 摘要不变（并入 A/B）**且** 准备端物化审计通过（scope C） | 依赖被改指，闭包不再是闭包 |

**A 单独不够**：一个在窗口开始前就已经是 `M` 的文件，在窗口内被**再次**改写，`git status` 两次仍然都是 `M` ⇒ 输出逐字相同而字节已变。**字节稳定的判据是 B**；A 只覆盖「集合成员」。

### 3.3 判据不满足时怎么办

**窗口作废，本轮证据作废**——不是「再跑一次就好」：

1. 发现判据不满足的一方**立即上报** MAIN，并把该窗口的证据标记为作废（附上两次清单的 diff）；
2. 作废窗口里的**任何**跑测结果**不得**用于 R11 回执或 h5 候选；
3. 重新开窗需要 MAIN 重新宣布（新窗口、新起止时刻、新清单）。

（与就绪度 R1 §4.1 的硬停条件第 4 条同义，但判据更严：那里只比 `git status` 的输出，这里 A 与 B 都要满足。）

---

## 4. 证据规则

### 4.1 位置

新证据写 `docs/execution/nl-011-queue-recovery/round11-evidence/**`（**新目录**）。**不覆盖** `round8-*`、`round9-evidence/**`、`round10-evidence/**`，**不覆盖** h4 的现场。

### 4.2 每个窗口必须留下的东西

| 件 | 内容 | 规则 |
|---|---|---|
| `window-open-status.txt` / `window-close-status.txt` | §3.2 判据 A 的两次 `git status` 原始输出 | 两次必须逐字相同；`cmp` 也要能验 |
| `scope-manifest-open.tsv` / `scope-manifest-close.tsv` | 判据 B 的两次逐文件清单（路径 / 字节数 / sha256，缺失写 `MISSING`） | 两次必须逐行相同 |
| `scope-diff.txt` | 两次清单的 diff | 必须为空；非空即作废 |
| 命令日志 | 每条命令的**命令行 + 起止时刻 + 退出码** | 沿用 `round10-evidence/run-logged.sh` 的写法；原始 `.log` 必须有**逐字节相同**的 `.txt` 孪生（仓库 `.gitignore` 忽略 `*.log`） |
| `SHA256SUMS.txt` | 本目录的证据清单 | **在目录内**跑 `sha256sum -c SHA256SUMS.txt` 自校验；清单不列自身，其自身摘要写进回执 |
| 窗口声明 | 宣布者、开窗时刻（ISO 8601）、关窗时刻、scope 清单的 sha256、资源预约编号 | 缺任一项 ⇒ 该窗口证据不完整 |

### 4.3 清单的形状

沿用 lane 已有做法（`nl011-v2-scope-manifest.py` 的 TSV 三列：`group` / `path` / `size` / `sha256`）。**注意**：该脚本的 group 是 h4 冻结闭包与两个 NL-010 运行时树，**不是**本文件的 scope A/B/C ⇒ H5 窗口需要**按本文件 §2 的范围**另出一份清单，不能直接复用它。

### 4.4 证据不得覆盖既有证据

既有证据目录里的任何文件**一个字节都不动**。新证据只能落在 `round11-evidence/**`。

---

## 5. 权限：谁开窗、谁宣布、谁作废

| 动作 | 唯一有权者 | 说明 |
|---|---|---|
| **宣布字节边界 / 开窗** | **MAIN**（协调者） | 必须给出：① scope 的确切清单（或其清单文件的 sha256）；② 开窗时刻（ISO 8601）；③ 「窗口内范围内不再被写」的**处置**（谁停手、谁被通知）；④ 重型/全量跑测的**资源预约**（`CLAUDE.md`：重型/全量须 MAIN 资源预约） |
| **跑测窗口内的写动作** | 无 | 窗口内**任何** lane 不得写 scope A/B/C 内的路径；需要写 ⇒ 先关窗 |
| **关窗 / 宣布判据通过** | **MAIN** | 关窗同样需要宣布，且必须附两次清单与 diff |
| **作废窗口** | **任何发现判据不满足的一方** | 发现者**必须**上报并作废；**不得**自行「再跑一次」当作无事发生 |
| **自宣布边界** | **无** | 本 lane、NL-010 lane、NL-013 lane**都不得**自行宣布边界（就绪度 R1 §3.2 C1 明写「本 lane 不自行宣布边界」）。本文件是**边界的形状**，不是边界本身 |

⇒ **本文件不打开任何窗口。** 窗口未开之前，H5 的任何一步（build / prepare / capture / freeze / sign）仍然**禁止**。

---

## 6. 与就绪度 R1 §3.2 的 C1–C6 的对应

| 就绪度条件 | 本文件覆盖的部分 | 仍缺的 |
|---|---|---|
| **C1** MAIN 宣布稳定字节边界 | §2（范围）、§3（判据）、§5（权限）给出「宣布」必须长什么样 | MAIN 实际的宣布（时刻、清单摘要、处置、资源预约） |
| **C2** 当前字节补跑聚焦套件 + 两项 typecheck + 变异收集，产出 R11 回执 | §4（证据规则）规定窗口证据与 R11 证据的形状 | 跑测本身（需 MAIN 开窗与资源预约） |
| **C3** `prep-coherence.py` 与 freeze 同源（26/26） | **本轮已完成**（§1.1） | — |
| **C4** 冻结由 MAIN / 独立验收签 | 不在本文件范围 | — |
| **C5** h4/h5 lineage 只读引用 | §2.4 | — |
| **C6** h5 capture 覆盖授权 | 不在本文件范围 | MAIN 的路径授权 |

---

## 7. 声明边界

- 本文件**不**声明 NL-011 PASS、**不**声明 H5 PASS、**不**声明 NL-014 PASS、**不**声明任何阶段 PASS。
- 本文件**不**签独立外审、**不**签冻结、**不**签候选。
- 本文件**不是** h5 候选：`/tmp/nl011-v2cand.2026-12-10h5` 与 `/tmp/nl011-v2prep.2026-12-10h5` 在本轮结束时**仍不存在**。
- 本文件**不**授权 build / prepare / capture / freeze / sign / EXECUTE / Host / 浏览器 / provider / 媒体 / render。
- 本文件**没有**打开任何窗口；窗口的开与关只在 §5 的权限下发生。
- 本轮**没有**跑任何测试 / build / prepare / capture / freeze / sign / EXECUTE / Host / media / render；**没有**改任何生产字节、测试字节、既有报告或既有证据；**没有** commit / push / stage / reset / stash / clean。
- 本轮改动的文件只有两个：`nl011-v2-prep-coherence.py`（清单来源）与本文件。`nl011-v2-freeze.ts` 与 `round10-evidence/**` 等既有证据**一个字节都没动**。
- 本文件里的一切范围/判据是**待 MAIN 采纳的提案**：MAIN 采纳并宣布之后它才生效；在那之前它只是一份写法建议。
