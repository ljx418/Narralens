# NL-011 · 回放与计划增量 · 独立复核（未参与者，增量）

- 任务：Orca Task `task_1c76cd349d81`（Dispatch `ctx_85c7819f713e`）· 独立复核席
- **参与声明**：本席**未参与**本轮实施（回放/窗口实现席的产物为 `/tmp/nl-v2-1545` 下的 R3 脚本与三份增量文档）。本席此前只做过 R1/R2 独审、G-02 技术裁定与窗口增量独审。**无冲突。**
- 复核时 **HEAD = `3c6f05dc77d5ce126acb8920b13c896a67d9e49d`**（"Distinguish Route B byte restoration from permissions in five fixture probes"）
- 日期：2026-12-15（Asia/Shanghai）；工作树 `/mnt/c/workSpace/videoWorkLine/Narralens`
- **范围**：只做**增量**独审。前轮已审的 R2 激活包、`V2_NL011_R2_GATE_MAPPING.md`、`V2_NL011_C1_VENDOR.md`、`V2_NL011_MAIN_FREEZE_R2.json`、`V2_NL011_WINDOW_REVIEW.md` 的**既有内容不重复审**（引用，结论不变）。
- 限制：只读、离线；**未运行**任何 R3 脚本、未开窗口、未启动 Host/PLAN/渲染、未改脚本/git/EVID/ISO；**不签运行授权**、不签 readiness、不签任何阶段 PASS。

---

## 0. 两项独立判定

| # | 判定对象 | 结论 |
|---|---|---|
| **一** | **A-1 / A-2 可否重开** | **PASS（条件通过）** —— 停止根因已在代码层定位并修复，R3 链的授权/回执绑定、封闭路径、资源与"下游不执行"均可机械核验。附条件 C-1…C-5。 |
| **二** | **R7 PLAN / E-1 证据路径与警告分流增量可否用作后续准备** | **PASS（仅作后续准备材料，不构成可执行增量）** —— 路径冲突的诊断经冻结驱动与 R7 正文逐行核实属实，守卫只读探针的行为与守卫源码一致，警告分流探针行为属实；但**命令行增量尚未落到载体**，且 E-1 写集/归档规则需另签。 |

**第二项不作为第一项的阻塞**：两项分别成立，第一项的 PASS 不依赖第二项；第二项的未完成项（命令增量未落载体、探针用的是合成环境而非 R7 的 `plan_driver`）只影响 A-3 及以后的准备，不影响 A-1/A-2 重开。

---

## 1. 实审范围与增量 SHA

### 1.1 `/tmp/nl-v2-1545/r3.sha` 与实物（12/12）

| 文件 | r3.sha 声明 | 实测 | 判定 |
|---|---|---|---|
| a1r3.py | `18f64ba081494e8c95b1decb3ecba636824c668275419786b05b05bce3bda4ce` | 一致 | ✓ |
| authr3.py | `226c482a2066925d713903e66526c673c37f3a0523dfacff28206f877def4f5d` | 一致 | ✓ |
| verifyr3.py | `274c4adbb07dfe59e3f63e805ebdf1d4e1818b008c00bb86bb0aa589b4515b46` | 一致 | ✓ |
| issue-r3.py | `77164f305e7a4003ff8c70cca23aa83c4b9930a30a70d5dfd3dee17afa0a3640` | 一致 | ✓ |
| go-r3.sh | `880249f7d20bde27896df71bcf91f862ba852ce539e9d3c9a595d18591dbe0d5` | 一致 | ✓ |
| a2replay.py | `9fa4cb7729faf6dc64b36e4976d788c7a024415308dea423bbc555e13dd76f58` | 一致 | ✓ |
| runr3.py | `b9ab9e1896764e2acb29c53b604cbe5f46eac73b2cbda1c4bc328b0b698893b4` | 一致 | ✓ |
| closer3.py | `ade7dc3772826b5123df0eb610e9deeaa32de7006ef30bd4f0eadf8de122c844` | 一致 | ✓ |
| freeze-r3.py | `b1a131620a5aba8360f0ee23600fe7f3b530b7bbe9812c39337bc3007be18d17` | 一致 | ✓ |
| main-order.py | `d85bb97bacd8d8a13c7a777304d7a8b3342fc44677a7f33dd6e215842eb90e8d` | 一致 | ✓ |
| warnprobe.py | `1d52df0b57066613a3fdbf16d67a694dc46627dbe21165025d6195acfb9f9bbc` | 一致 | ✓ |
| probe.mjs | `29722b507323e6ae28e76c60e555c20be4f5ae9aa3dcff2ee1784fc13592cb7a` | 一致 | ✓ |

**0 漂移。**

### 1.2 本次实读并复核的文档

| 文档 | SHA-256 |
|---|---|
| `docs/process/V2_NL011_SECOND_STOP.md` | `8c713b396371e1d2268caa384b57278f27c86ba97c49b57a52deee5c9c96cb9e` |
| `docs/process/V2_NL011_REPLAY_DELTA.md` | `2bab4494b68ae59841e7d632d83bd92f1c513be95697f41aa70bb289cfb62234` |
| `docs/process/V2_NL011_PLAN_DELTA.md` | `864b9feb35f36bc985afab2bbf2533348e4f5ed35afbe2c7c9e60d999c387134` |
| `docs/process/V2_NL011_WINDOW_REVIEW.md`（前次独审，本席） | `89c02c0501e47b2ae5825c3a651f682964023d78dcec3b3abb11fe520db103c8` |

> 复核期间 HEAD 由 `ff32cee` 前进到 `3c6f05dc`；本席前次独审件的字节**未变**（`89c02c05…` 与上次记录一致），符合 W-2 的冻结要求。

### 1.3 增量产物（只读核对）

| 产物 | 声明 | 实测 | 判定 |
|---|---|---|---|
| 回放回归摘要 `/tmp/nl-v2-1545/replay/regression-20261215-172931/regression-summary.json` | `57922ea6ec0e5d33d5613a8b6097b549f7d3a36fe87f56bd9b38d6913d05e3dd` | 一致 | ✓ |
| MAIN 独立复核的 N-GATE stdout `replay/main-173000/evid/steps/N-GATE.stdout` | `b30799cbe5c8cf0894808c67ae333ef35223dec30306ff480c04200806c91a2b` | 一致 | ✓ |
| R2 主冻结的 13 件包 + 5 件依赖 | 保持原值 | **13/13 + 5/5，0 漂移** | ✓ |
| 警告基线 `/tmp/nl-v2-1545/sqlprobe/node.warnings` | 两行 + LF，PID 为正十进制 | 实测两行，PID `582046` | ✓ |
| R3 副本 `~/.local/state/nl011-replay-2ff3587` | 留存副本与回归摘要 | 目录存在（12 个脚本 + 日志） | ✓ |

### 1.4 本次**未**做

未运行 `a2replay.py`（任何模式）、`runr3.py`、`main-order.py`、`warnprobe.py`、`probe.mjs`、`a1r3.py` 或任何 `go-r3.sh` 步骤；未开窗口、未构建候选、未启动 Host/PLAN/渲染；未改动任何脚本、EVID、ISO 或 git 状态。

---

## 2. 第一项判定 · A-1 / A-2 可否重开 —— PASS（条件通过）

### 2.1 停止根因：已定位到代码层并修复（本次核心核对）

`V2_NL011_SECOND_STOP.md:3` 记：SRC-01 的外层 Python 重复计算集合摘要时**传入 str 而非 bytes**，启动器退出 125。逐行核对：

| 环节 | 证据 | 判定 |
|---|---|---|
| 旧实现的缺陷 | `a2next.py:134-135` `def sha_bytes(data): return hashlib.sha256(data).hexdigest()` —— 传 str 会抛 `TypeError`（Unicode-objects must be encoded before hashing）⇒ 启动器在 SRC-01 处以 125 退出 | **根因属实**，且**不是**产品/闭包缺陷 |
| 新实现的修复 | `a2replay.py:155-161` `sha_bytes` 现在**显式类型检查**并抛清晰信息（"sha_bytes takes bytes; encode the text as UTF-8 first"）；新增 `sha_text(text) = sha_bytes(text.encode("utf-8"))`，注释写明与原生入口 `createHash().update(string)` 同规则；`:434` 的集合摘要比较改用 `expected_set_digest(expected)` | **修复正确**：外层重算与原生入口的规则按构造一致 |
| 两种摘要规则的一致性 | `a2replay.py:242-260` 同时实现 `expected_set_digest`（合同序）与 `gate_expected_set_digest`（排序序），并以 `expected_set_rules_agree(stage)` 断言两者相等；我独立复算 R2 合同三根的路径列表**已是排序序**（83/56/66 全部 sorted），两序摘要相同：checkout `6895867e…`、cand `41bc7aaf…`、prep `3aa40534…` | **一致** ✓ |
| 与真实产物的交叉验证 | `SECOND_STOP.md:9`：第二轮真实候选 56 路径的摘要 `41bc7aaf…` **等于** SRC-01 的期望集合摘要（与我的复算相同）⇒ 第二轮的**产物字节**与冻结合同一致，坏的只是启动器 | **产物有效，判断链无效** ⇒ 必须重跑而非重建 |

### 2.2 真实与回放共用判断

| 项 | 证据 | 判定 |
|---|---|---|
| 回放调用的是**冻结的**入口与门 | `a2replay.py:77-78` `ENTRY = PACKAGE/"source_check_entry.v3.mjs"`、`GATE = PACKAGE/"n_branch_gate.v4.mjs"`；`:1130-1140` `run_entry_stage` 以 `NL011_EVIDENCE_DIR` 指向**临时独占 EVID**、对三个**真实根**只读运行；`:1143-1150` `run_gate` 同理 | **同判** ✓ 回放与真实窗口由同一套冻结判断代码给出裁决 |
| 回放与真实运行的分离 | 报告首字段 `"kind": "offline-replay-not-an-acceptance"`；输出只写临时目录；`REPLAY_DELTA.md:12`"不得启动 PLAN 或借用旧证据"；`SECOND_STOP.md:13`"保持正式运行与离线回放分离" | ✓ |
| 回放使用的记录 | `a2replay.py` 用第二轮的真实 C/N 记录（只读来源）+ **真实入口重算的三联** 驱动 `ReplayLedger` 的完整控制流 | ✓ 记录是真的，判断是真的，只有"命令执行"是回放 |

### 2.3 空根时序

| 项 | 证据 | 判定 |
|---|---|---|
| 上下文在首步前为空 | `a2replay.py:1299-1322` `build_context` 明确把 `candidate/sheet/preparation` 置 `None`，注释："The candidate and the sheet do NOT exist yet in a fresh window: they are the output of C-1 and C-3. They are therefore loaded when their step has run (load_candidate / load_sheet) — never before." | **空根时序的修复在代码里** ✓ |
| 载入函数 | `load_candidate` / `load_sheet` 分别在 C-1、C-3 之后读取 `cand/evidence/candidate.json` 与 `prep/acceptance-inputs.json` + `prep/evidence/preparation.json` | ✓ |
| 控制流模拟 | `main-order.py` 从**空临时目录**开始，逐步放入模拟产物，并在 C-1/C-3 处**按新路径重算** candidate id 与 manifest 摘要；`a.main(...)==0` 且 `STATE['verdict']=='N_GATE_PASS'`；模拟只替换外部命令/前置/监控，**不启动 Host 或 shell 步骤** | ✓（`REPLAY_DELTA.md:8` 自陈"此测试仅验证控制流"，与实现一致） |
| 被捕获的历史缺陷 | `REPLAY_DELTA.md:8` 称"原先在文件生成前读取、读取前判断均被测试捕获" | **部分可核**：保留的 9 份回归摘要**全为 OK**，失败那次未留存 ⇒ 该"曾被捕获"的历史在留存物证里**不可复现**（见 RP-8） |

### 2.4 授权 / 回执绑定

| 环节 | 证据 | 判定 |
|---|---|---|
| A-1 授权生成 | `authr3.py`：依赖集 = R2 清单 5 件（断言固定摘要前缀）+ `WINDOW_DELTA/A2_MAPPING/WINDOW_REVIEW/REPLAY_DELTA/REPLAY_REVIEW/PLAN_DELTA` 6 件；新 EVID 与新 ISO 必须不存在；`assert not f.exists()` 防覆盖；`evid` 与 `paths.EVID` 同一 base | ✓ |
| A-1 回执生成 | `verifyr3.py`：声明的授权摘要与终端号一致、声明文件不可写、pre.json 的 pin/fake 一致、W-0 与 6 个步骤三联 exit='0\n' 且 stderr 空、原始根清单 4 列 64 位摘要、W-5 无端口占用、42 个环境三联、scope 清单逐行摘要、**EVID 内每个文件都进回执并附摘要**、`assert not g.exists()` | ✓ |
| A-2 授权签发 | `issue-r3.py`：断言回执回指授权、证据 ≥156 项、依赖与证据逐件摘要一致、**ISO 不存在**；用 `open('x')` 写 `V2_NL011_A2_AUTH_R3.md`（**已存在即失败**）；正文写入 A-1 授权 SHA、**A-1 回执 SHA**、EVID、终端、ISO、范围与停止线 | ✓ **我上一轮的 W-1 由此闭合**：A-2 授权正文携带回执摘要 |
| 启动前的机械核对 | `go-r3.sh`：`set -eu`；先 `sha256sum -c r3.sha`（12/12 自检）；再 `verifyr3.py "$a"`；再 `issue-r3.py`；随后用 `grep -Fqx` **整行匹配** A-2 授权正文里的回执摘要行，才拼出 `runr3.py $h $a $r $s` | ✓ |
| A-2 入口 | `runr3.py`：四个 SHA 逐字钉住 `a2replay.py` 与三份 R3 文件；窗口/父 shell/`start_ticks` 绑定；新 ISO 必须在 `/tmp` 下且不存在；`receipt['authorization']==args[1]`；`MEM_FLOOR` 启动即核；C-4 走 `exact()`；N-13 绑定 `T-22==T-03`；C-1 后复查 39423 端口；受限子进程 + 运行期 live guard | ✓ |

### 2.5 停止（下游不执行）

| 负例 | 回放实际结果（`regression-summary.json`） | 判定 |
|---|---|---|
| 错误集合摘要 | `stopped_at: SRC-01`，`reason: SRC-01_SET_DIGEST`，`no_step_followed: true` | ✓ |
| 非零退出 | `stopped_at: N-13`，`reason: STEP_NONZERO_EXIT:N-13:3`，`no_step_followed: true` | ✓ |
| 资源越限 | `stopped_at: N-11`，`reason: RESOURCE_STOP:N-11:RSS_LIMIT_EXCEEDED`，`no_step_followed: true` | ✓ |
| "无后续"不是空话 | `a2replay.py:1402-1432`：负例由**篡改记录**构造（把 SRC-01 绑定行的 `expected_set_sha256` 改成 0×64；把 N-13 的退出码改成 3），并以 `ledger.attempted` 计算"失败步之后的步骤一个都没被尝试"，同时记录 `failing_step_ran` | ✓ 是真检查，不是断言 |
| 资源护栏 | A-1：单核、RSS 512 MiB、900 s、`/tmp` 可用 <2 GiB 停、证据 ≤64 MiB、`RLIMIT_FSIZE` 64 MiB（与授权 RES_01 同值）；A-2：`MEM_FLOOR=4 GiB`（启动与运行期各一次）、2 核/1800 s/RSS 2 GiB/ISO 3 GiB（与 A2_MAPPING 同值）、受控子进程超时即 kill 进程组 | ✓ |
| 峰值落盘 | 回放报告 `watch.peak_rss_bytes=23207936`、`peak_isolation_bytes=611278202`（限 2 GiB/3 GiB），并记录 `second_window_watch_section: false` ⇒ 第二轮的"资源峰值未持久化"缺口已被回放补齐 | ✓ |

### 2.6 封闭路径（不越界）

- 回放输出只进临时目录（`out_root`，先 `rmtree` 再建空 EVID）；真实根只读 ✓。
- `REPLAY_DELTA.md:12`：原 R2 主冻结、包、工具与 run_step 命令**保持原值**（实测 0 漂移 ✓）；只接受**新 R3 三份**授权/回执的精确 SHA 组合 ✓；N-GATE 成功后**仍停止**，`freeze-r3.py` 只记录供独审的实根（`open('x')` 防覆盖，且 scope 明写"非 A-4 冻结签字，未授权 A-3 或后续运行"）✓；X 另签 ✓。
- `freeze-r3.py` 的实根复核：要求 N-GATE 判 PASS、**全部步骤 exit 为 0**、`C-5a.stdout == C-5b.stdout`、`T-22 == T-03`、`independently_frozen` 仍为 false、manifest/closure 摘要与路径一致、候选与 PREP 的 host.sqlite 与 candidate.json 的 ledger 摘要三者相等 ✓ —— 这是一条独立的、可被独审核的封口链。

### 2.7 第一项结论与条件

**A-1 / A-2 可重开：PASS（条件通过）。**

条件：

- **C-1**：新窗口必须**从零**跑：C/N/SRC 链全跑，不借用第二轮的 EVID/ISO，不复用旧三联（`issue-r3.py` 断言 ISO 不存在；`a2replay` 对每个步骤 ID 断言三联不得已存在）✓。第二轮的**产物**虽有效，但它的**启动器判断链**无效（SECOND_STOP:9 已明说"启动器没有执行完该判断，人工复算不替代正式返回"）。
- **C-2**：A-2 授权只能由 `issue-r3.py` 在 **A-1 回执生成之后**签发（`open('x')` + 回执回指 + 证据逐件摘要 + ISO 不存在），并须由 `go-r3.sh` 的 `grep -Fqx` 整行核对回执摘要行；**不得**手工另写一份 A-2 授权绕过该链。
- **C-3**：**回放的 PASS 是控制流证据，不是验收**（报告自标 `offline-replay-not-an-acceptance`）；真实窗口仍须自产三联，且真实身份、端口、各路径与资源**必须在新窗口重测**（`REPLAY_DELTA.md:8` 已声明）。
- **C-4**：生成 `V2_NL011_A1_AUTH_R3.json` 后，本独审件 `V2_NL011_WINDOW_REVIEW.md` 与本件 `V2_NL011_REPLAY_REVIEW.md` 都会被写进授权的 `dependencies` 并摘要钉死（`authr3.py` 的依赖集含二者）⇒ **此后不得修改这两个文件**；追加意见请另出增补件。
- **C-5**：新窗口须确认**监控峰值已落盘**（第二轮缺此一项），并在收尾时随 EVID 一并归档。

---

## 3. 第二项判定 · R7 PLAN / E-1 证据路径与警告分流增量 —— PASS（仅作后续准备材料）

> 本项**不作为第一项的阻塞**；其未完成项只影响 A-3 及以后的准备。

### 3.1 路径冲突：诊断属实（逐行核实）

| 引用 | 冻结正文实际内容 | 判定 |
|---|---|---|
| 驱动 `:205-206` | `const EVIDENCE = process.env.NL011_EVIDENCE_DIR ?? (PREP === undefined ? "" : join(PREP, "evidence", "v2-materialize"));` | 驱动的默认证据根 = **PREP 内** ✓ |
| 驱动 `:534-535` | `["the evidence root", EVIDENCE, PREP ?? ""]` 交给 `judgeRootContainment` | 证据根**必须**在 PREP 内，否则驱动自拒 ✓ |
| 驱动 `:1676` | `mkdirSync(EVIDENCE, { recursive: true })` 位于 `if (!EXECUTE) { … return 0; }` 之后 | 该创建动作属于 **EXECUTE** 分支，**PLAN 不创建目标** ✓ |
| R7 `:329` | `plan_driver` 内：`NL011_EVIDENCE_DIR="$EVID/route-b/${id}.driver-evidence"` —— **外部** EVID | 与驱动 `:534` 的包含性判定**冲突** ✓ |
| R7 `:541` | E-1：`NL011_EVIDENCE_DIR="$EVID/E-1.driver-evidence"` —— 同样**外部** | 同样冲突 ✓ |
| 冲突的后果 | 若按 R7 原文执行，`judgeRootContainment` 会以"the evidence root … is not inside …"拒绝该轮 | **PLAN/E-1 按 R7 原文会被驱动自己的守卫拒绝** ⇒ 诊断成立，不是风格问题 |

### 3.2 守卫只读探针：行为与守卫源码一致

- `probe.mjs` 导入**冻结的真实守卫** `nl011-v2-materialize-host-guards.ts` 的 `judgeRootContainment`，四组期望：外部 EVID 路径 → 拒；`PREP/evidence/v2-materialize` → 收；`../escape` → 拒；同前缀兄弟目录（`…/prep-other/file`）→ 拒。
- 我核对了守卫源码 `isInside(root, path)`（`:116-121`）：`resolve` 两者后要求 `path == root` 或 `path.startswith(root + "/")` ⇒ **同前缀兄弟目录确实被拒**（前缀匹配不会误纳）✓ 探针的四组期望与源码语义自洽。
- 该探针只读真实守卫，**未改守卫**（`PLAN_DELTA.md:9`"不得改守卫"✓）。

### 3.3 警告分流：探针行为属实，但增量尚未落到载体

| 项 | 证据 | 判定 |
|---|---|---|
| 污染来源 | Node v22.22.1 导入 `node:sqlite` 会写两行警告（实测基线 `sqlprobe/node.warnings` 两行 + LF，PID 为正十进制）⇒ 污染 U1（U1 要求 stderr 恰一行） | 属实 ✓ |
| 分流机制 | 在 `"$NODE_BIN"` 之后、`--import tsx` 之前插入 `--redirect-warnings="$EVID/route-b/${id}.driver-evidence/node.warnings"`；该目录只接受这一个常规文件，原字节归档；**应用 stderr 不过滤**，仍按原步骤判断；**不得**对 EXECUTE 加该参数 | 设计与 Node 的参数位置相符 ✓ |
| 探针结果 | `warnprobe.py`：分流后 stderr 只剩 `sentinel\n`（退出 0）；再注入 `process.emitWarning("unexpected")` 时，**只有文件内容检查**才能判拒（stderr 仍是 sentinel）⇒ 证明"必须检查诊断文件内容" | 属实 ✓（两例均退出 0） |
| 尚未落载体 | `--redirect-warnings` 尚未写进任何被冻结或被映射的载体：R7 的 `plan_driver`（`:322-331`）逐字节未动；R3 的脚本里也没有 | **增量仍是"供独审的命令增量"，不是可执行增量** ⇒ 须走与 C-6b/X-2 同样的**对照表**机制，不得直接改 R7 |
| 探针环境 | `warnprobe.py` 用的是合成环境（`PATH=/usr/bin` 等），**不是** R7 `plan_driver` 的清洁环境（ACTION_PATH/PLAN_PATH/SAFE_HOME/SAFE_TMP/PREP/DRV_PORT/PLAN_DEADLINE 等） | 探针结论可迁移到机制，但**不可**当作 R7 `plan_driver` 下的实测 ⇒ 条件 |

### 3.4 第二项结论与条件

**PASS（仅作后续准备材料）。** 该增量可以作为 A-3 及以后准备的输入：冲突诊断经冻结驱动与 R7 正文逐行核实属实；解决方向就是驱动自己的默认目标 `PREP/evidence/v2-materialize`；守卫语义与探针期望自洽；警告分流的机制与探针行为属实。

条件：

- **D-1**：命令增量须落到**对照表**（与 C-6b/X-2 同机制），不得修改 R7 正文或冻结驱动；R7 的 `plan_driver` 与 E-1 的证据目录参数须在对照表里逐条替换并写明"PLAN 不创建目标、每次返回后再次确认不存在"。
- **D-2**：`--redirect-warnings` 只对 PLAN 生效，**不得**对 EXECUTE 生效；诊断文件必须是该目录里**唯一**的新增常规文件（原字节归档）；缺失、追加或写入失败即停。
- **D-3**：分流后必须**逐字**比对诊断文件（两行 + LF、PID 为正十进制、其余不得有差异）——探针已证明仅凭 stderr 不足以判别。
- **D-4**：E-1 的实际写集与"执行后按原相对结构逐文件核摘要归档到独占 EVID/E-1.driver-evidence"的规则须写进**E-1 的单独授权**；本增量不构成该授权。
- **D-5**：分流参数须在 **R7 `plan_driver` 的真实清洁环境**下复测一次（探针用的是合成环境）。

---

## 4. 具体反例

| # | 反例假设 | 求证 | 裁定 |
|---|---|---|---|
| **RP-1** | 第二轮的停止其实是候选/闭包字节不对，重开也白搭 | 真实候选 56 路径摘要 `41bc7aaf…` = 冻结合同 cand 集的期望摘要（我独立复算一致）；旧实现 `sha_bytes` 传 str 必抛 TypeError ⇒ 125 退出 | **不成立**（是启动器缺陷，不是产物缺陷） |
| **RP-2** | 回放 PASS 只是"自己判自己"，不能代表真实窗口 | 回放调用的是**冻结包内**的 `source_check_entry.v3.mjs` 与 `n_branch_gate.v4.mjs`（`a2replay.py:77-78`），对**真实三根**只读运行，输出进临时独占 EVID | **不成立**（同判不同环境）；但"真实窗口仍须自产三联"仍是条件 C-3 |
| **RP-3** | 回放会把真实根写脏 | `run_entry_stage` 只设 `NL011_EVIDENCE_DIR` 与 PATH，工作目录为 REPO，入口只读；输出写临时目录；`out_root` 先 `rmtree` 再重建空 EVID | **不成立** |
| **RP-4** | 负例的"无后续"是自证 | 负例由篡改记录构造，"后续未尝试"由 `ledger.attempted` 计算，并单独记录 `failing_step_ran` | **不成立** |
| **RP-5** | 授权链可被绕过（手写一份 A-2 授权即可） | `issue-r3.py` 用 `open('x')`（已存在即失败）并写入回执摘要；`go-r3.sh` 用 `grep -Fqx` 整行匹配后才拼命令；`runr3.py` 逐字钉住四个 SHA | **部分成立**：绕过需手改 `go-r3.sh` 的命令行，而这属于 MAIN 自身的执行脚本（不在冻结集内）⇒ 记为 C-2 的操作要求 |
| **RP-6** | 回放可借用第二轮的旧证据冒充本轮 | R3 约束"不得借用旧证据"；`a2replay` 的每次回归都写进**新的**临时根；`issue-r3.py` 断言新 ISO 不存在；每步 ID 的三联不得已存在 | **不成立** |
| **RP-7** | 资源护栏在回放里形同虚设 | 回放记录了 RSS 峰值与隔离子树峰值（并与第二轮"无 watch 段"对照），负例含资源停止（N-11 ⇒ RESOURCE_STOP:RSS_LIMIT_EXCEEDED） | **不成立**；但回放的采样数只有 1 ⇒ 回放峰值**不是**负载度量（条件 C-3/C-5） |
| **RP-8** | 增量声称"测试捕获了原先的缺陷"可被物证支持 | 保留的 9 份回归摘要**全为 OK、0 失败**；最早那次（172324）**没有摘要** ⇒ 失败态未留存 | **部分成立**：历史失败不可复现，只有最终绿态可核（记为说明，非阻塞） |
| **RP-9** | 第二项的路径冲突诊断是错的 | 驱动 `:205`/`:534` 与 R7 `:329`/`:541` 逐行核实，冲突真实；守卫 `isInside` 的语义与探针期望一致 | **不成立** |
| **RP-10** | 警告分流参数位置错误或会污染 EXECUTE | 探针证明 `node --redirect-warnings=… --import tsx` 可行且 stderr 只剩 sentinel；增量明写不得对 EXECUTE 加该参数 | **不成立**（命令增量未落载体，见 D-1） |
| **RP-11** | 本席与实施冲突 | 本席任务仅 R1/R2 独审、G-02 裁定、窗口增量独审；未参与任何实现或自签 | **不成立** |

---

## 5. 未运行 / 未做

| 项 | 状态 |
|---|---|
| `a2replay.py`（`--replay` / `--regression` / `--selftest` / `--static-review`）、`runr3.py`、`main-order.py`、`warnprobe.py`、`probe.mjs`、`a1r3.py`、`verifyr3.py`、`issue-r3.py`、`go-r3.sh`、`closer3.py`、`freeze-r3.py` | **未运行**（只读源码与既有产物） |
| A-1 窗口、A-2 窗口、关闭段、候选构建、隔离 Host、渲染、GPU、媒体、下载、生产根写入、PLAN、Route B、H5 | **NOT_RUN / 未授权** |
| 第二轮的 EVID `/home/administrator/.local/state/nl011-a1-20261215-1717` 与 ISO `/tmp/nl011-iso-20261215-1717` | **只读**（回放源、旧 ISO），未改动、未重跑 |
| R2 冻结包 13 件 / 依赖 5 件 / R7 正文 / run_step 命令 | **只读核对，0 漂移** ✓ |
| 任何脚本、git、EVID、ISO 的修改 | **NOT_RUN**（本轮只新增本件，未提交） |
| RES-01、A-1/A-2 具名授权、readiness、H5 裁定、tool.version | **NOT_RUN / 未代签 / OPEN** |

---

## 6. 结论

1. **第一项：A-1 / A-2 可重开 —— PASS（条件通过）。** 第二轮的停止根因（外层集合摘要以 str 喂给 `sha256`）在 `a2replay.py` 中被定位并按原生入口的 UTF-8 规则修复，且两套集合摘要规则被断言相等；回放与真实窗口**共用冻结的入口与门**对真实三根只读判断；空根时序（候选/表只在各自步骤之后载入）与控制流模拟均已落到代码；负例（错摘要→SRC-01、非零→N-13、资源→N-11）均证明**下游一步未执行**；授权/回执绑定是机械的（A-2 授权正文携带 A-1 回执摘要，且由 `grep -Fqx` 整行核对后才启动），R2 冻结集 0 漂移。附 C-1…C-5。
2. **第二项：R7 PLAN / E-1 证据路径与警告分流增量 —— PASS（仅作后续准备材料）。** 路径冲突经冻结驱动与 R7 正文逐行核实属实，解决方向即驱动自己的默认目标；守卫探针与源码语义一致；警告分流的机制与探针行为属实。增量尚未落到载体（须走对照表）、探针用的是合成环境、E-1 写集须另签 —— 附 D-1…D-5。**本项不阻塞第一项。**

**本件不签 NL-011 readiness、不签 H5、不签任何阶段 PASS、不放行任何阶段、不代签运行授权、不把回放的绿态当作真实窗口的验收。**
