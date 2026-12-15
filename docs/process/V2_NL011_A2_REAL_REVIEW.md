# NL-011 · A-2 实根 与 Route B 离线入口 · 独立复核 R1（未参与者）

- 任务：Orca Task `task_270909db63f3`（Dispatch `ctx_080e1d3fad5f`）· 独立复核席
- **参与声明**：本席**未参与**本轮实施（A-2 窗口、实根记录、Route B 入口与对照表均由实施席/MAIN 产出）。本席此前只做过 R1/R2 独审、G-02 技术裁定、窗口增量独审与回放增量独审。**无冲突。**
- **HEAD（以 `git rev-parse HEAD` 为准）= `8642ed47f5289a61259d01a191abb98809d13b7d`**（"Track NL-011 multi-failure closure checks before actual PLAN"）
- 窗口期树 HEAD（实根记录内）= `a389dc3e804d07b394ab4463ba1746418be360bd` —— 与当前 HEAD **不同**，见遗留项 L-5
- 日期：2026-12-15（Asia/Shanghai）；只读离线；未改 EVID/ISO/脚本，未开 Host，未运行 PLAN，未清理原终端，未签 A-4 及后续授权，未提交。

---

## 0. 两项独立判定

| # | 判定对象 | 结论 |
|---|---|---|
| **一** | **A-2 实根 → 能否交 MAIN 进入 A-3** | **PASS（可交 MAIN）** —— 实根的三联、三根内容、G-05-final、资源与停止均由真实证据独立复算通过；**遗留 5 项（L-1…L-5）**须随交接一起登记，其中 **L-1 是 A-3 的硬前置**（PLAN 前必须做警告分流）。 |
| **二** | **Route B 离线入口 + PLAN_MAPPING → 能否签发 A-3** | **PASS（可由 MAIN 逐 ID 签发）** —— 入口与对照表的 27 步、前序与状态、预期拒绝 exit 2、恢复路径与子进程边界在离线自测中成立；**D-5 是执行后实测、不是签发前置**，不得倒置。附 5 条签发条件（A-1…A-5）。 |

两项互不依赖：第一项的 PASS 不依赖第二项；第二项的未覆盖项（D-5、真实 U1、真实驱动输出）属窗口内采证，不是签发门槛。

---

## 1. 实审范围与审核 SHA

### 1.1 任务给定的 SHA 与实测

| 件 | 给定 SHA-256 | 实测 | 判定 |
|---|---|---|---|
| `docs/process/V2_NL011_A2_REAL_ROOTS.json` | `68712824ed25c8826b8eecf23325a2313f52609d560666bb4f73a4a9c2d4cd20` | **一致** | ✓ |
| `docs/process/V2_NL011_PLAN_MAPPING.md`（仓内，含 MAIN 澄清） | `c871a847b0dedae9f099eebfc1c868b6c7c7287457487fbaf235e58560b0d2cc` | **一致** | ✓ |
| `/tmp/nl-v2-1545/route3/a3entry.py` | `a30b6ddc1a7e945a1fff3648ba781492747075c8e5d4a77df7c5f2bb328ec320` | 一致 | ✓ |
| `/tmp/nl-v2-1545/route3/a3selftest.py` | `7364b8c939e603e1ec4c2665636e65d76567dbd30c744fed9373f1fc33fee181` | 一致 | ✓ |
| `/tmp/nl-v2-1545/route3/PLAN_MAPPING.md`（**历史原件**） | `344fb780b12580fe392cabd2cf0b3bf028dfeca2da8d3bfb9fd04d8a3d069415` | 一致 | ✓ |
| `/tmp/nl-v2-1545/outer2.py` | `981d43816d7a84beb6b91c3053ff152082607ba1c5496a3f10c962c9be26f631` | 一致 | ✓ |
| `/tmp/nl-v2-1545/rows.py` | `9f2715e0e359addacfeddcf8535f6cb447890e5a71afc56300322bfbbca87e86` | 一致 | ✓ |
| `/tmp/nl-v2-1545/shared.py` | `3b76e3e4869fac03167a4c647da36d4fc3cd1b9fd2f128cf0a2971e9f6d40394` | 一致 | ✓ |
| `/tmp/nl-v2-1545/check-proxy.mjs` | `2ac5cd95cc8df728bf80d5c0ad14a4e477ee832a341c185029aab282d2fe0f77` | 一致 | ✓ |
| `/tmp/nl-v2-1545/toolcheck.mjs` | `ee235e176041b262a9da28a94a56028f476f42455d9e54be75d68bd8d3b8aefb` | 一致 | ✓ |
| `/tmp/nl-v2-1545/route3/selftest.log` | `f398f604513dff9aeb762b7950b67a15abaf775ea28ec0ab3e1cf7eebbf3f599` | 一致 | ✓ |

**0 漂移。** 实审输入另含：`V2_NL011_A1_AUTH_R3.json`、`V2_NL011_A1_RECEIPT_R3.json`、`V2_NL011_A2_AUTH_R3.md`、本席的 `V2_NL011_REPLAY_REVIEW.md`（`b5cdaaa5…`）、`V2_NL011_REPLAY_DELTA.md`（`2bab4494…`）、`V2_NL011_WINDOW_REVIEW.md`（`89c02c05…`）、`V2_NL011_WINDOW_DELTA.md`（`ba31adbe…`）、`V2_NL011_MAIN_FREEZE_R2.json`（`c72af5bc…`）及 R2 包 13 件 / 依赖 5 件（实测 0 漂移）。

---

## 2. 第一项判定 · A-2 实根（第三窗口）→ 可交 MAIN 进入 A-3

**窗口身份**：EVID `/home/administrator/.local/state/nl011-a1-20261215-1737`，ISO `/tmp/nl011-iso-20261215-1737`，候选 `nl011-v2-candidate-176471d6e6e76e30`，终端 `term_0c9265de-baa0-4188-9448-01eb7d45bdbd`。

### 2.1 真实三联（逐项复算）

| 项 | 实测 | 判定 |
|---|---|---|
| 证据清单 | `A2_REAL_ROOTS.json` 的 **249** 条 evidence：逐条重算 sha256 ⇒ **缺失 0、漂移 0** | ✓ |
| 钉 | **11** 条 pins：逐条重算 ⇒ **漂移 0**；其中三份文档（`A1_AUTH_R3.json` / `A1_RECEIPT_R3.json` / `A2_AUTH_R3.md`）与仓内字节一致 | ✓ |
| 步骤三联 | `EVID/steps/` 共 **35** 个 ID 的三联：`SRC-00-pre`、`SRC-00`、`C-0a…C-0c`、`C-1`、`C-2a…d`、`C-3`、`C-4`、`C-5a/b`、`C-6a/b/c`、`N-01…N-09`、`N-11`、`N-13`、`SRC-01`、`SRC-02`、`N-GATE`；**全部 exit = 0** | ✓ |
| 环境采集 | `environment/` 共 **42** 个 exit（ENV-01…21 + T-01…21）+ `T-22`（`capture_tool` 的独立三联，非 run_step ✓ 符合 R7 §6.3） | ✓ |
| T-22 ↔ T-03 | `T-22.stdout` 与 `T-03.stdout` **逐字节相同** ✓（N-13 的绑定成立） | ✓ |
| SRC-00/01/02 绑定行 | SRC-01：`stage=cand`、`root=<ISO>/cand/repo`、`expected_set_size=56`、`expected_set_sha256=41bc7aaf…`、`entry_sha256=6e9d8e9d…`、`contract_sha256=22b8144f…`、`verifier_exit=0`；SRC-02 同形（66、`3aa40534…`、`<ISO>/prep/repo`）；SRC-00：83、`6895867e…`、根=仓库根 | ✓ |
| N-GATE | `verdict: PASS`、`exit_code: 0`，逐条列出三联及其根，并印出 `downstream: "PLAN-BASE may run only when this gate exits 0"` | ✓ |
| 停止 | 观察记录 `stopped: "N-GATE success: the window stops here (no PLAN-BASE, no A-3)"`；`cleanup: {killed_pids: [], ports_busy_after_stop: []}` ⇒ **没有 PLAN-BASE、没有 A-3 越界** | ✓ |

### 2.2 真实路径与内容（三根）

| 根 | 合同预期 | 实测 | 判定 |
|---|---|---|---|
| checkout（仓库根） | 83 行 | **83/83 存在且摘要命中**（当前 HEAD `8642ed47…`） | ✓ |
| cand（`<ISO>/cand/repo`） | 56 行 | **56/56 存在且摘要命中** | ✓ |
| prep（`<ISO>/prep/repo`） | 66 行 | **66/66 存在且摘要命中** | ✓ |
| **CAND/PREP 来源差异** | — | 56 条 cand 路径与 66 条 prep 路径**逐条与 checkout 同路径字节完全相同** ⇒ **来源差异 = 0**（复制未引入任何漂移） | ✓ |

### 2.3 G-05-final（真实写集与字节闭包）

| 项 | 实测 | 判定 |
|---|---|---|
| sheet 的 `source_pin` | `base_root=<ISO>/cand`、`closure_root=<ISO>/prep/repo`、`candidate_id` 与实根记录一致、`independently_frozen=false`（A-4 尚未发生 ✓） | ✓ |
| manifest / closure | `manifest_path`、`closure_manifest_path` 指向本轮 PREP 下的真实文件，且**摘要与路径逐一相符** | ✓ |
| 数据库三方 | `cand/runtime/host.sqlite` == `prep/runtime/host.sqlite` == `candidate.json.ledger.sha256`（`3bc9fa5e…`）**三者相同** | ✓ |
| 依赖清单 | `preparation.json` 与 `candidate.json` 的 `link_inventory_sha256` **相同** | ✓ |
| 捕获件 | `<ISO>/nl011-v2-candidate-capture.json` 存在且被实根记录钉住 | ✓ |

### 2.4 实际 A-1 来源（区分）

- 本 A-2 用的是**同窗第三窗口的 A-1**：`V2_NL011_A1_AUTH_R3.json`（signed 17:37:52）的顶层 `evid` 与 `paths.EVID` **同址**（`…/nl011-a1-20261215-1737`）✓；`A1_RECEIPT_R3.json`（terminal `term_0c9265de…`、window `af40a9b8…`、156 项证据）的 **156 项全部落在 A-2 实根清单内且摘要一致（156/156、0 不符）** ✓ ⇒ **不是**第二轮（1717）或第一轮（1641）的 A-1 观察。
- A-1 侧三联：`W-0`、`SRC-00-pre`、`SRC-00`、`W-1/2/3/5` 的 exit 全为 0 ✓；回执计数：scope_paths 757、checkout 83、env 21、tools 21、roots_files 4833、端口 39423/39419 空闲 ✓。
- A-2 观察记录的预检：`a1_evidence_items_verified: 156`、`scope_paths_reverified: 757`、树 HEAD 与 gitlink/vendor HEAD 三者一致（`e70d9d93…`）✓。

### 2.5 资源与停止（真实值）

| 项 | 实测 | 限 | 判定 |
|---|---|---|---|
| watch 峰值 RSS | **358,539,264**（≈342 MiB），29 次采样 | 2 GiB | ✓ |
| watch 峰值隔离子树 | **611,117,006**（≈583 MiB） | 3 GiB | ✓ |
| 磁盘可用 | 10,786,050,048 B（≈10.0 GiB） | ≥3 GiB | ✓ |
| 内存含交换可用 | 12,694,491,136 B（≈11.8 GiB） | ≥4 GiB | ✓ |
| CPU / 时限 | `cpu_affinity [0,1]`、budget 1800 s | 2 核 / 1800 s | ✓ |
| 端口 | 预检后空闲，C-1 后复查 39423 未监听 | — | ✓ |
| 峰值落盘 | `A-2-observations-R3/watch-peak.json` **已落盘**（`reason: null`）⇒ 我上一轮的 C-5 条件**已闭合** | — | ✓ |

### 2.6 修订在真实窗口生效

观察记录 `corrections` 逐字记录 C-6b 由 R7 顶层字段改为 `source_pin` 形式（与 `V2_NL011_WINDOW_DELTA.md` 的命令一致 ✓），该步 exit 0 ✓；X-2 属关闭段，本轮未含。

### 2.7 第一项结论与遗留项

**A-2 实根可交 MAIN 进入 A-3。** 遗留项（须随交接登记）：

- **L-1（硬前置）**：`C-1`、`C-3`、`C-5a`、`C-5b` 的 **stderr 各为两行 node:sqlite 警告**（170 字节，除 PID 外逐字节相同）。R2 对照表的外层控制流**只判 rc 与 exit 文件、不判 stderr**，故这四步"带 stderr 通过"是设计使然，不是缺陷；但任何以 stderr 为判据的下游（如 U1 要求 stderr **恰一行**）**不能**复用这几步的输出 ⇒ **A-3 跑 PLAN 前必须完成警告分流**（即 D-2/D-3）。这是 A-3 的**执行前必要条件**。
- **L-2**：`tool.version` 仍 OPEN；代理工具身份只到"判断函数能力边界"层面 —— MAIN 的 `V2_NL011_TOOL_CROSSCHECK.md` 记录：工具摘要全零、版本非法、路径换成 `/another/ffmpeg` 三种反例**仍返回 BOUND**（未发现真实产物被替换，但边界已知）；真实物化记录、原生腿、实物摘要均未证。`check-proxy.mjs` 的非 `--test` 模式需要 `iso/prep/evidence/v2-materialize/renderer-identity.json` 与 `evid/E-1.driver-evidence/renderer-identity.json` —— **两者目前都不存在**（实测），该模式**尚不能运行、也未被运行** ⇒ 不构成 H5 通过。
- **L-3**：`independently_frozen=false`；A-4 的冻结、F-1/F-2 八类对账未做；F2-03 的 7 份历史回执仍不在树内（沿用上一轮的登记）。
- **L-4**：本轮的依赖闭包只到 **link_inventory 摘要相同**；逐文件的依赖目录 device:inode 与 inventory 对账（F2-07）在窗口内只观察到 757 路径与 `node_modules` 为实体目录，未做逐文件闭包比对。
- **L-5（窗期）**：窗口期树 HEAD 为 `a389dc3e…`，**当前 HEAD 已是 `8642ed47…`** ⇒ A-3 若签发，其"当前来源"必须**显式固定**到某一棵树，并在逐 ID 对账时记录该树；否则 checkout 83 行的复核对象会漂移（本复核的 83/83 是在**当前** HEAD 上复算的）。

---

## 3. 第二项判定 · Route B 离线入口 + PLAN_MAPPING → A-3 能否签发

### 3.1 27 步完整指令、前序与状态

| 项 | 证据 | 判定 |
|---|---|---|
| 27 步 | `a3entry.py` 的 `ORDER = ["PLAN-BASE"] + B-A…B-E + M-A-1…M-E-4 + ["PLAN-FINAL"]`，`ALLOWED = set(ORDER)`；`len(ORDER)==27` 由自测断言 ✓ | ✓ |
| 命令逐字取自 R7 | `R7_COMMANDS` 由正则从 R7 表格行抽取 `run_step …`（无字符串清洗）；`ROUTE_B_COMMANDS` 另取 §6.1/§6.2 的三列表 ✓ | ✓ |
| 前序存在与**前序退出码** | `verify_order` 要求前驱在场，**且其 exit 必须等于该 ID 自己的预期**（`M-*-2` 预期 2，其余 0）⇒ 还原槽不被 exit 2 挡住；自测覆盖 `PREDECESSOR_MISSING` / `PREDECESSOR_FAILED:B-E:3!=0` / `PREDECESSOR_FAILED:M-A-2:0!=2` ✓ | ✓ |
| 允许的 ID 白名单 | 仅 27 个；`PLAN-FREEZE-PRE/POST`、`E-1`、`F-*`、`X-*` 一律拒（自测：`ID_NOT_ALLOWED:E-1`）✓ | ✓ |
| 每 ID 一次、禁批循环 | 表 §5.2 逐 ID 调用；自测按顺序走完 27 步 ✓ | ✓ |
| 无恢复路径 | 自测断言"the code has no resume path"；重复 ID 被拒（`DUPLICATE:PLAN-BASE`）✓ | ✓ |

### 3.2 预期拒绝 exit 2 与真实静态闭包报错

| 项 | 证据 | 判定 |
|---|---|---|
| 两处判据同时改 | `R2_OUTER_FAIL2` 同时替换 `(( rc == 0 )) \|\| exit "$rc"` **与** `[[ …exit" == 0 ]] \|\| exit 125`；并在替换未命中时 `SystemExit("R2_OUTER_FAIL2_ANCHOR_MISSING")`（锚点缺失即失败）✓；表 §1.4 明写"只改末行是不够的：首行会先退出" | ✓ |
| 静态闭包的真实形态 | 只允许三个检查名（pinned / coverage / isolation）、**必须含 pinned**、stderr 的 `N` 必须等于唯一名集合大小、**字节不归一化**（CRLF 被拒） | ✓ |
| 反例覆盖 | 自测：`EXPECTED_FAIL_COUNT:1!=2`、`3!=2`、`EXPECTED_FAIL_WITH_AN_UNRELATED_STATIC_FAILURE`、`EXPECTED_FAIL_WITHOUT_THE_CLOSURE_PINNED`、`EXPECTED_FAIL_STDERR`、CRLF 版 stderr、`EXPECTED_FAIL_WITHOUT_A_STATIC_FAILURE`、以及"两条闭包失败同时出现"被接受 ✓ | ✓ |
| 五个 -2 槽的实跑 | 自测日志逐条列出 M-A-2/M-B-2/M-C-2/M-D-2/M-E-2 "exited 2 as R7 expects" ✓ | ✓ |

### 3.3 D-1…D-5 的落实

| 条件 | 落实 | 判定 |
|---|---|---|
| **D-1** 命令增量只在本载体 | `PLAN_DRIVER_DELTA` 两处替换（证据目录 → `$PREP/evidence/v2-materialize`；`--redirect-warnings` 插在 `"$NODE_BIN"` 之后、`--import tsx` 之前），锚点缺失即 `SystemExit` ✓；R7 与冻结驱动逐字节未动 ✓；ID 白名单保持 R7 原文 ✓ | ✓ |
| **D-2** 只对 PLAN 生效、目录只收一个常规文件、原字节归档、缺失/追加即停 | `--redirect-warnings` 只出现在 `plan_driver` 内；`judge_driver_evidence_dir` 拒绝多余条目（`DRIVER_EVIDENCE_DIR_CONTENTS`）；缺失 → `DIAGNOSTICS_FILE_MISSING` ✓ | ✓ |
| **D-3** 逐字比对 | 诊断文件必须恰为两行、`(node:<正十进制PID>) ExperimentalWarning: SQLite …` + `(Use \`node --trace-warnings ...\` …)`、末尾 LF 任一不符即拒；自测覆盖行数、缺 LF、空文件、PID=0、改首行、CRLF ✓ | ✓ |
| **D-4** E-1 另签 | 表 §1.3 的 M-3 **只列出不实施**；§3 要求把 E-1 的实际写集与"执行后按原相对结构逐文件核摘要归档到独占 EVID/E-1.driver-evidence"写进 **E-1 自己的授权**；入口对 E-1 直接拒 ✓ | ✓ |
| **D-5** 真实清洁环境复测 | 表 §4 明写**未覆盖**：`warnprobe.py` 用的是合成环境；分流参数必须在 R7 `plan_driver` 的真实清洁环境、由真实驱动、跑一次真实 PLAN 才算复测 —— **那一次属于 MAIN 签发的 A-3 窗口** | ✓ 已如实登记（见 A-2 条件） |

### 3.4 恢复路径与子进程边界

| 项 | 证据 | 判定 |
|---|---|---|
| 还原真的还原 | `M-*-3` 要求备份在场且**还原后摘要与备份相同**；自测："the driver bytes came back" ✓ | ✓ |
| 权限差异 | 还原模式 0755 与初值不同，但**摘要与大小不变** ⇒ F-2 只对账摘要与大小，不受影响（表 §5.5 与自测均记录）✓ | ✓ |
| E 槽的目录形态 | `M-E-1` 前必须是实体目录、运行后恰为指向共享树的链接；`M-E-3` 前必须是链接且指向共享树、运行后还原成实体目录；自测："the E slot left an entity directory" ✓ | ✓ |
| 子进程边界 | `Popen(..., start_new_session=True)`；**只有超时**才 `os.killpg(process.pid, 9)`（子进程自己的组）；入口**绝不**对自己或父 shell 的组发信号 ✓（自测："the guard only reaches the child's own group"） | ✓ |
| 硬链/软链目标 | 目标为软链或硬链一律拒（`TARGET_IS_A_SYMLINK` / `TARGET_HAS_HARD_LINKS`）；硬链规则只对常规文件（目录 nlink 本就为 2）✓ | ✓ |

### 3.5 MAIN 补充判据与仓内表 / 历史原件的差异

- **历史原件（`route3/PLAN_MAPPING.md`）与仓内表（`docs/process/V2_NL011_PLAN_MAPPING.md`）的实质差异只有三处**（逐字 diff 核出）：① 原件称"共享树**未被写入**……由两个槽自己的输出证明"，仓内表改为"**隔离 PREP 依赖目录**的身份和链接清单由两个槽自己的输出核对" —— **收窄了主张** ✓；② 覆盖项由"共享树只读"改为"**临时共享树样例**" ✓；③ 仓内表新增"MAIN 补充判据（独审候选）"一节：shared.py 在 M-E-1 前 / M-E-3 后只读遍历 `CHECKOUT/node_modules` 比快照（条目数与 SHA-256；摘要含相对路径、设备与 inode、模式、大小、mtime、内容摘要与链接原目标、不跟随链接；变化或采集失败即停；**快照相等只证明两点间无可见净变化，不能排除期间写入再还原**）；rows.py 从驱动提取 **19** 项名称/顺序/阶段并比较基准、各次拒绝与恢复；outer2.py 只在临时样例中以替身替代 PLAN 类动作的 Node 可执行文件、保留原 shell 控制流、M-E-2 模拟同时出现两条闭包拒绝 —— **均不构成真实 PLAN 通过** ✓。
- 我核了 `rows.py` 的实现：从冻结驱动的 `preflight()` 里正则抽出 **19** 个 push 名与阶段（`assert len(names)==19 and len(set(names))==19`），并对基准/负例/事后三种形态做行级比对与若干反例 ✓；`outer2.py` 的替身脚本断言 `--import tsx` 的参数位置与 `NL011_EVIDENCE_DIR` 的取值，并在 `M-*-2` 时以 stdout+stderr 双写退出 2 ✓ ⇒ 确为**临时替身实验**，不产生真实 PLAN 证据 ✓。
- `shared.py`/`rows.py`/`outer2.py` 的 SHA 与任务给定一致（见 §1.1）；`check-proxy.mjs`/`toolcheck.mjs` 亦一致，且 `toolcheck.mjs` 的 7 个合成状态期望 `['BOUND','REFUSED','OPEN','REFUSED','OPEN']` 与 MAIN 记录的边界一致 ✓。

### 3.6 第二项结论与签发条件

**A-3 可以由 MAIN 逐 ID 签发**（表 §5.3 的授权结构：每次一个 ID、绑定 A-1 授权与实根摘要、写明 EVID/ISO/PREP、排除清单、stop 条件）。签发条件：

- **A-1**：**表↔代码的对账跑的是历史原件**（`a3selftest.py:525` 读 `HERE/"PLAN_MAPPING.md"`，即临时表），不是仓内表。我逐项核对：仓内表**含全部 12 个对账锚点**（"未签发"、"不构成任何授权"、三个静态检查名、`(( rc == 2 ))`、`read_bytes()`、"反序"、"前驱的 exit"、"killpg(p.pid)"、"单独授权"、"已存在"），代码侧对应锚点齐备 ⇒ 仓内表与代码**不冲突**；但**已记录的对账证据不覆盖仓内表的字节** ⇒ 签 A-3 前应把该对账在**仓内表**上重跑一次（离线只读）。
- **A-2**：**D-5 属执行后实测，不是签发前置** —— 分流复测必须由真实驱动在真实清洁环境跑一次真实 PLAN，那正是 A-3 窗口的第一个 ID（PLAN-BASE）⇒ 不得把它写成"签发前必须已满足"，否则循环。正确写法：作为**窗口内首步的采证条件**（PLAN-BASE 返回后核诊断文件与 stderr，再决定是否继续）。
- **A-3**：共享树的写集只能靠 MAIN 的 `shared.py` 前后快照证明，且**只证明两点间无可见净变化**；B-E/M-E-3 只证明隔离目录（仓内表已按此收窄措辞 ✓）⇒ A-3 的授权里须写明"M-E-1 前 / M-E-3 后各采一次快照"。
- **A-4**：rows.py 的 19 项比对是对**驱动源码**的名称/顺序/阶段提取；**真实 U1 文本**（stdout 恰一条 execute FAIL、stderr 恰一行）与真实驱动 stdout 未证 ⇒ 须在窗口内由真实 PLAN 采证。
- **A-5**：每 ID 的**资源、停止与窗期**由 MAIN 另核（授权结构含 stop 字段；窗口期树须固定，见 L-5）。

---

## 4. 具体反例

| # | 反例假设 | 求证 | 裁定 |
|---|---|---|---|
| **RR-1** | 实根清单的证据摘要可以被事后补写 | 249 条 evidence 与 11 条 pins 我逐条重算 ⇒ 缺失 0、漂移 0；且 A-1 回执的 156 项与之**交叉一致**（156/156、0 不符）⇒ 不是事后凑数 | **不成立** |
| **RR-2** | 候选/PREP 内容与来源有漂移 | 56/56 与 66/66 摘要命中合同，且**逐条与 checkout 同路径字节相同** ⇒ 来源差异 0 | **不成立** |
| **RR-3** | G-05-final 只是"文件存在" | 数据库三方（cand==prep==candidate.json ledger `3bc9fa5e…`）、依赖清单两处相同、manifest/closure 摘要与路径相符、`independently_frozen=false` ⇒ 是字节闭包而非存在性 | **不成立** |
| **RR-4** | A-2 用了别的窗口的 A-1 观察 | 授权/回执/实根三者的 EVID 同为 `…-1737`，回执 156 项全部落在实根清单内且摘要一致 ⇒ 同窗同源 | **不成立** |
| **RR-5** | 窗口在 N-GATE 之后越界继续 | `stopped: "N-GATE success: the window stops here (no PLAN-BASE, no A-3)"`；无 PLAN-BASE 三联；端口无残留 | **不成立** |
| **RR-6** | C 链步骤的 stderr 非空说明有错误 | 四步 stderr 逐字是 node:sqlite 的两行警告（除 PID 外相同），exit 全 0；对照表的外层控制流不判 stderr ⇒ 属**已知现象**（L-1），但**任何以 stderr 为判据的下游都不可复用** ⇒ 记为 L-1 与 A-3 的硬前置 | **部分成立**（不是缺陷，是必须登记的边界） |
| **RR-7** | 入口会因 M-*-2 的 exit 2 挡住还原槽 | `R2_OUTER_FAIL2` 两处判据同改 + 每 ID 预期退出码表 ⇒ 还原槽照跑；自测逐条记录五个 -2 槽 exit 2 且还原槽随后运行 ✓ | **不成立** |
| **RR-8** | 入口会误杀父 shell 或自身进程组 | `start_new_session=True` + 只在超时 `killpg(process.pid)`（子进程自己的组）；自测断言"only reaches the child's own group" | **不成立** |
| **RR-9** | 表↔代码的对账覆盖了仓内表 | 对账读的是**历史原件** ⇒ **不覆盖仓内表**；但仓内表含全部对账锚点、与代码不冲突 ⇒ 记为 A-1（重跑一次即可） | **部分成立**（条件 A-1） |
| **RR-10** | D-5 可以作为签发前置 | D-5 需真实 PLAN 采证，而真实 PLAN 正是 A-3 窗口的第一个 ID ⇒ 倒置会造成循环；表 §4 已如实登记"未覆盖" | **不成立**（必须写成窗口内首步条件，A-2） |
| **RR-11** | B-E/M-E-3 能证明共享树未被写 | 二者只覆盖 PREP 内移走又移回的实体目录；仓内表已按 MAIN 澄清把主张收窄为"隔离 PREP 依赖目录"，共享树另由 shared.py 前后快照证明且**只证明两点间无可见净变化** ⇒ **不成立**（作为证明；作为证据边界成立） | **不成立**（条件 A-3） |
| **RR-12** | 代理工具身份已闭合 | `toolcheck.mjs` 的合成反例显示零摘要/非法版本/换路径仍 BOUND；真实物化记录与 renderer-identity.json 均不存在（实测）⇒ 未闭合 | **成立**（遗留 L-2） |
| **RR-13** | 本席与实施冲突 | 本席只做独审/裁定，未参与任何实施或自签 | **不成立** |

---

## 5. 未运行 / 未做

| 项 | 状态 |
|---|---|
| `a3entry.py`、`a3selftest.py`、`rows.py`、`shared.py`、`outer2.py`、`check-proxy.mjs`、`toolcheck.mjs` | **未运行**（只读源码与已存 `selftest.log`；其"101 passed, 0 failed"为既有记录，未复跑） |
| 真实 PLAN / PLAN-BASE / 路线 B 整链 / 真实变异与还原 | **NOT_RUN / 未授权** |
| Host / 渲染 / GPU / 媒体 / 下载 / 生产写入 | **NOT_RUN** |
| 第三窗口的 EVID 与 ISO | **只读**（逐文件摘要复算），未改动、未重跑、未清理原终端 |
| `check-proxy.mjs` 的非 `--test` 模式 | **NOT_RUN**（其所需的 `iso/prep/evidence/v2-materialize/renderer-identity.json` 与 `evid/E-1.driver-evidence/renderer-identity.json` 实测均不存在） |
| A-3 / A-4 / A-5 / H5 授权 | **未签发、不代签** |
| 任何脚本、EVID、ISO、git 的修改 | **NOT_RUN**（本轮只新增本件，未提交） |

---

## 6. 结论

1. **第一项 · A-2 实根可交 MAIN 进入 A-3：PASS。** 249 条证据与 11 条钉 0 漂移；35 组三联 exit 全 0；SRC-00/01/02 与 N-GATE 的绑定行逐项与合同一致（83/56/66、`41bc7aaf…`/`3aa40534…`、入口与合同摘要）；三根 83/56/66 全部命中且 **CAND/PREP 来源差异为 0**；G-05-final 是字节闭包（DB 三方相同、清单摘要相同）；**实际 A-1 来源是同窗第三窗口**（156/156 交叉一致）；资源与停止在限内且峰值已落盘；窗口在 N-GATE 处正确停止。**遗留 L-1…L-5**，其中 **L-1（PLAN 前必须做警告分流）是 A-3 的执行前必要条件**，L-2/L-3/L-4 属 A-4 及以后，L-5 需在签发时固定窗期树。
2. **第二项 · Route B 离线入口 + PLAN_MAPPING：A-3 可由 MAIN 逐 ID 签发：PASS（附 A-1…A-5）。** 27 步完整、前序与每 ID 预期退出码、预期拒绝 exit 2（两处判据同改、静态闭包三名字/必含 pinned/N 计数/CRLF 不归一）、D-1…D-4 落实、恢复路径与子进程边界（只 kill 子进程自己的组）均在离线自测中成立；仓内表已把"共享树未被写入"的主张收窄并补入 MAIN 的 shared.py / rows.py / outer2.py 判据。**A-1** 表↔代码对账须在仓内表上重跑一次；**A-2 D-5 属窗口内首步采证、不是签发前置**；**A-3** 共享树以前后快照为据；**A-4** 真实 U1 文本待窗口内采证；**A-5** 资源/停止/窗期由 MAIN 另核。

**本件不签 NL-011 readiness、不签 A-3/A-4/A-5、不签 H5、不签任何阶段 PASS、不代签运行授权；不把离线替身或模拟 stdout 当作真实执行结论；不把首轮/第二轮的失败材料用来补证本轮。**
