# NL-011 · A-2 实根 R6 与 Route B 离线入口 · 独立复核 R1（未参与者）

- 任务：Orca Task `task_a358a7ae27c3`（Dispatch `ctx_247e89587c66`）· 独立复核席
- **参与声明**：本席**未参与**第六窗口的实施（A-1/A-2 的执行、实根记录、Route B 入口与 A-3 草案均由 MAIN 及其执行席产出）。本席此前只做过 R3 激活包独审（`task_5f85faa2e9b8` / `ctx_7aae1944356c`，报告 `V2_NL011_ACTIVATION_INDEPENDENT_REVIEW_R3.md`），与实施记录无重叠。**无冲突。**
- 复核时 **HEAD = `8fb36490e1721ca08c75691cb1ac602f180454b5`**（`git rev-parse HEAD`）；**窗口期树 = `b9592ebd15dbfc014ba76c64f0e17f7229eb77f0`**（= A-1 回执的 `source` = A-2 观察记录的 `precheck.tree.head`，二者同值）。两者的差异**仅 docs**（5 个概览/状态文件 + 本轮 R6 证据四件被提交）⇒ 已复算：**变更文件与合同 83 行的交集为空**，三根在现 HEAD 下仍为 **83/83、56/56、66/66** 命中 ⇒ **产品与执行树未漂移**。
- 只读范围：本项目、同轮 ISO 与 EVID、`/tmp/nl-v2-1545/win6`、上一轮入口差异。**未做全盘 find**；未运行任何脚本/PLAN/Host/浏览器探针；未写库、未改仓、未联网、未改 EVID/ISO、未清理原终端；未签 A-4 及后续授权；未提交。唯一新增文件是本件。

---

## 0. 两项独立判定

| # | 判定对象 | 结论 |
|---|---|---|
| **一** | **第六窗口 A-2 实根 → 能否交 MAIN 进入 A-3** | **PASS（可交 MAIN）** —— 252 条证据与 11 条钉 0 漂移；三根 83/56/66 全部命中且 **CAND/PREP 来源差异 0**；G-05-final 为字节闭包；35 组三联 exit 全 0；资源在限内；窗口在 N-GATE 处正确停止。**遗留 6 项（L-1…L-6）**。 |
| **二** | **Route B 离线入口 + PLAN_MAPPING → A-3 能否签发** | **PASS（可由 MAIN 逐 ID 签发）** —— 入口相对第四/第五轮**仅改一行文档名**，逻辑未变；A-3 草案的 12 条钉 0 漂移，且其 conditions 已把 D-5 写成**窗口内首步**条件而非签发前置。附条件 **D-1…D-5**。 |

两项互不依赖；第二项的未覆盖项（真实 U1 文本、真实驱动输出、D-5 实采）属窗口内采证，不是签发门槛。

---

## 1. 实审范围与审核 SHA

| 件 | 任务给定 SHA | 实测 | 判定 |
|---|---|---|---|
| `docs/process/V2_NL011_A2_REAL_ROOTS_R6.json` | `293a95a52d907720b29e33b46d76cbdc4bd84f135538f41f9c2ddfdb7c8fd042` | **一致** | ✓ |
| `/tmp/nl-v2-1545/win6/draft3.json`（A-3 草案，**未签发**） | `5d04cee81b8bf41f4eafd93af33302af2d84dc8290dffaabea1b462731f06d74` | **一致** | ✓ |
| `docs/process/V2_NL011_PLAN_MAPPING.md`（仓内表） | `c871a847b0dedae9f099eebfc1c868b6c7c7287457487fbaf235e58560b0d2cc` | **一致**，且与第四窗口同一摘要（**未变**） | ✓ |

另读并关联：`V2_NL011_A1_AUTH_R6.json`、`V2_NL011_A1_RECEIPT_R6.json`、`V2_NL011_A2_AUTH_R6.md`、`V2_NL011_REPLAY_REVIEW.md`、`V2_NL011_REPLAY_DELTA.md`、`V2_NL011_WINDOW_REVIEW.md`、`V2_NL011_WINDOW_DELTA.md`、`V2_NL011_A2_MAPPING.md`、`V2_NL011_ENV_REVIEW_R4.md`、`V2_NL011_MAIN_FREEZE_R3.json`、`V2_NL011_MAIN_FREEZE_R3_ADDENDUM.json`、原 R2 包（R3 目录，文件名保留 R2 接口）与 `V2_NL011_A1_STOP_R5.json`。

**第六窗口身份**：EVID `/home/administrator/.local/state/nl011-a1-20261215-1924`、ISO `/tmp/nl011-iso-20261215-1924`、候选 `nl011-v2-candidate-e631affc60b9a0f2`、终端 `term_5c492df8-d84d-429d-bb69-9791313276b6`、窗口 `62aea4be-27b0-4911-9380-22b33cd26aa6` ⇒ 与第四窗口（1830）、**已停止的第五窗口（1923）**、第三窗口（1737）**完全不同**，未复用任何旧根。

**上一轮停止的处置（第五轮 → 第六轮）**：第五轮 `A1_STOP_R5.json` 记录 `STOP before SRC-00`，原因是 `win5/a1r4.py:119` 写死 `assert j['matched']==j['listed']==13`，而 R3 冻结清单只有 **12** 件 ⇒ AssertionError，未建 ISO、未启 Host、未做 A-2/H5，终端已关。第六轮 `win6/a1r4.py:119` 改为 **`== len(m['files'])`（从冻结清单实读数量）** 并追加 **`Path(j['manifest'])==main` 与 `Path(j['package_dir'])==pack`（两路径绑定）**，且 `main`/`pack` 均取自清单自身（`main=D/'V2_NL011_MAIN_FREEZE_R3.json'`、`pack=Path(m['package']).resolve()`）⇒ **数量与两路径都改为按清单实读，判据只放宽为“与清单一致”，未放宽为“任意数”**。本轮 `SRC-00-pre` 实测 **12/12 MATCH、exit 0**，停止原因已消解且**未以失败补证**。

**冻结增补件**：`V2_NL011_MAIN_FREEZE_R3_ADDENDUM.json` 8 条依赖逐条复算 ⇒ **8/8 一致**（含 `MAIN_FREEZE_R3`、`R2_GATE_MAPPING`、`C1_VENDOR`、`ACTIVATION_INDEPENDENT_REVIEW_R2`、本增量独审件 `92d0d771…`、`RENDER_DIAGNOSIS_R3`、`G02_INDEPENDENT_DECISION`、`ENV_REVIEW_R4`）⇒ 原 G-02 条件的 **K-1（清单层缺口）已由增补件闭合**。

---

## 2. 第一项 · 第六窗口 A-2 实根

### 2.1 真实 C/N/T/SRC 三联

| 项 | 实测 | 判定 |
|---|---|---|
| 封存证据 | `A2_REAL_ROOTS_R6.json` 的 **252** 条 evidence：逐条重算 ⇒ **缺失 0、漂移 0** | ✓ |
| 钉 | **11** 条 pins ⇒ **漂移 0**（A1_AUTH_R6 / A1_RECEIPT_R6 / A2_AUTH_R6 + sheet、manifest、closure、preparation、candidate、capture、两库） | ✓ |
| 步骤三联 | `EVID/steps/` 共 **35** 个 ID（`W-1/2/3/5`、`SRC-00-pre`、`SRC-00`、`C-0a…C-6c`、`N-01…N-09`、`N-11`、`N-13`、`SRC-01`、`SRC-02`、`N-GATE`），**每 ID 三联齐全、exit 全为 0** | ✓ |
| 环境采集 | **44** 组三联 = ENV-01…**ENV-22** + T-01…**T-22**；`T-22.stdout` 与 `T-03.stdout` **逐字节相同**（`8d00a372…`）✓；T-22 的 mtime（19:26:01）落在 N 段而非 A-1 段（19:24:27）⇒ 由 N 分支单独采集 ✓ | ✓ |
| 未设与失败未混同 | 44 项中 **19** 项 `exit=1`（unset：ENV-01…10、12、13、15、17…22 含 **ENV-22**），其余 25 项 `exit=0`；空 stdout 与 unset **可区分** ✓ | ✓ |
| SRC-00-pre | `listed 12 / matched 12 / missing 0 / mismatched 0 / verdict MATCH`，清单=`MAIN_FREEZE_R3`、包目录=R3 包 ✓ | ✓ |
| SRC 三联 | SRC-00 checkout **83 行 / 50 边全检**、`expected_set_sha256=6895867e…`；SRC-01 cand **56 行 / 44 边可检 + 6 边不可检**、`41bc7aaf…`；SRC-02 prep **66 行 / 50 边全检**、`3aa40534…`；三者 `contract_content_sha256=fee00952…` 与模板声明一致、`entry_sha256=5844d90e…` ✓ | ✓ |
| N-GATE | `verdict: PASS`、`exit_code: 0`、回执三项 SRC-00/01/02 的根与合同一致；观察记录 `stopped: "N-GATE success: the window stops here (no PLAN-BASE, no A-3)"` ⇒ **未越界进入 A-3** ✓ | ✓ |

### 2.2 真实路径及内容、G-05-final、CAND/PREP 来源差异

| 项 | 实测 | 判定 |
|---|---|---|
| 三根 | 对 R3 冻结合同逐条独立复算：checkout **83/83**、cand **56/56**、prep **66/66**（缺失 0、摘要失配 0） | ✓ |
| **来源差异** | 56 条 cand 路径与 66 条 prep 路径**逐条与 checkout 同路径字节完全相同**（差异 0）；cand∩prep 的 56 条**两两同字节**（差异 0）⇒ **来源差异 0** | ✓ |
| prep 多出的 10 条 | 全为 `docs/execution/nl-011-queue-recovery/` 的执行脚本（build/capture/freeze/isolated-modules/fix-identity/host-driver/host-guards/host-prepare/host-verdicts/preview-selection）⇒ 与“PREP 携带执行驱动、候选根不携带”的既有分层一致 | ✓（记录） |
| sheet | `source_pin`：`base_root=<ISO>/cand`、`closure_root=<ISO>/prep/repo`、`candidate_id` 与实根记录一致；`manifest_path`/`closure_manifest_path` 指向**本轮 PREP 的真实常规文件**（realpath 一致）且**摘要与声明、与钉三方相符**；`independently_frozen=false`、`frozen_by=null`（**冻结前的正确状态**，未自签） | ✓ |
| 两库 | `cand/runtime/host.sqlite` == `prep/runtime/host.sqlite` == `candidate.json.ledger.sha256` = `94b35919…`，**三方同字节**（capture 亦记 `same_bytes: true`） | ✓ |
| 依赖清单 | `preparation.json` 与 `candidate.json` 的 `link_inventory_sha256` **相同** = `74c7ca77…`（cand 侧 14482 文件 / 676 链 / 0 逃逸） | ✓ |
| 轮次特异性 | 本轮 manifest `0fbce4ca…`、closure `4cb9a504…` 与第三轮（`f9bc58dc…`/`3506d0d9…`）、第四轮（`f9bc58dc…`/`a3b201a6…`）**均不同** ⇒ 由本轮 prepare 重新生成、必须逐轮钉（已钉） | ✓（记录） |
| C-4 捕获 | `candidate-capture.json`：候选 id 一致、`independently_frozen:false`、两库同字节、闭包 4905 条 / 104 包 / 105 解析、source manifest 摘要 `0fbce4ca…` 与 sheet 相符、runner target `db4852ec…` 与 A-1 授权的 `fake_sha256` 相符、loader 解析**落在副本内** ✓ | ✓ |
| ISO 独占 | ISO 顶层为 `cand/ home/ prep/ tmp/` + 捕获件，**无额外子层**；EVID 顶层为 `steps/ environment/ route-b/` + 窗口件 ✓ | ✓ |

### 2.3 实际 A-1 来源（区分）

- 本 A-2 用的是**同窗第六窗口自己的 A-1**：`V2_NL011_A1_AUTH_R6.json` 顶层 `evid` 与 `paths.EVID` **同址**（`…/nl011-a1-20261215-1924`，目录存在）✓，且与 A-2 实根记录的 `evid` 同址 ✓；回执的 terminal `term_5c492df8…`、window `62aea4be…` 与 A-2 观察记录、实根记录**三者一致** ✓。
- A1_RECEIPT_R6 的 **159** 项证据**全部落在 A-2 实根清单内且摘要一致（159/159、0 不符、0 缺失）** ✓ ⇒ 不是第五窗口（1923，已停）、第四窗口（1830）或更早窗口的观察。
- 窗口声明 `window-declaration.json` 记录 `shell_process 846824`、`start_ticks 2463012`、`btime 1797309229`、`hz 100`（来源：`/proc/ppid/stat` 第 22 字段 + UTC 启动时刻 + CLK_TCK）、`r7_sha256=ffeebed41…`、`capture_definition_sha256=b1dea28d…`（与 A-1 授权增补一致）、`authorization=97c84847…` ✓ ⇒ 同一终端、同一父 shell 与启动 ticks 可被机器核对。

### 2.4 资源与停止

| 项 | 实测 | 限 | 判定 |
|---|---|---|---|
| watch 峰值 RSS | 387,547,136 B（≈370 MiB），25 次采样 | 2 GiB | ✓ |
| watch 峰值隔离子树 | 611,194,489 B（≈583 MiB） | 3 GiB | ✓ |
| 可用盘 | 9,078,190,080 B（≈8.5 GiB） | ≥3 GiB | ✓ |
| 可用内存含交换 | 14,397,095,936 B（≈13.4 GiB） | ≥4 GiB | ✓ |
| CPU / 时限 | `cpu_affinity [0,1]`、budget 1800 s、每步 ≤900 s | 2 核 / 1800 s | ✓ |
| gitlink / vendor | `gitlink == vendor_head == e70d9d93…`，`vendor_root` 存在 | — | ✓ |
| 端口 / 清理 | 39419、39423 仅观察未开服务；停止后 `killed_pids: []`、`ports_busy_after_stop: []` | — | ✓ |
| 停止 | N-GATE 后停；**未生成 PLAN-BASE**、未启 Host、未渲染、未进 A-3 | — | ✓ |

### 2.5 第一项结论与遗留

**第六窗口 A-2 实根可交 MAIN 进入 A-3。** 遗留项：

- **L-1（硬前置）**：`C-1`、`C-3`、`C-5a`、`C-5b` 的 **stderr 各为 170 字节两行**（`node:sqlite ExperimentalWarning` + `trace-warnings` 提示，除 PID 外逐字节相同）。外层控制流只判 rc 与 exit 文件、不判 stderr ⇒ 按设计通过；但 U1 要求 stderr **恰一行** ⇒ **PLAN 前必须完成警告分流**（与 D-2/D-3 同）。该现象与第三、四窗口**完全相同**，未被掩盖，也未被本轮修复。
- **L-2**：`tool.version` 仍 OPEN；真实物化记录与 `renderer-identity.json` 尚不存在 ⇒ 不得据此报告普通 PASS 或 H5 PASS。
- **L-3**：冻结本身未做（`independently_frozen=false`、`frozen_by=null`）；F2-03 的 7 份历史回执仍不在树内，须由 MAIN 按迁移备份与 R8 更正值独立对账。
- **L-4**：依赖闭包只到 `link_inventory_sha256` 两侧相等；逐文件依赖目录的 device:inode 与 inventory 的对账未做。
- **L-5（窗期树）**：窗口期树 `b9592ebd…` 与现 HEAD `8fb3649…` **仅 docs 不同**（产品与执行树未变，三根仍命中）⇒ A-3 签发须**显式钉住树**（钉窗口期 `b9592ebd…` 或现 HEAD，由 MAIN 选择并写明）。
- **L-6（记录）**：`V2_NL011_A2_MAPPING.md:7` 写死“**先核 A-1 156 项证据**”，而本轮 A-1 回执实为 **159** 项（第四窗口亦为 159）。本轮启动器按**回执全文**核验（`a1_evidence_items_verified: 159`），且 159 项全部落在 A-2 清单内并摘要一致 ⇒ **实质覆盖充分**；仅“156”是旧窗口的计数，**建议下一版映射改为按回执实读项数**（本席不改字节）。

---

## 3. 第二项 · Route B 离线入口 + PLAN_MAPPING → A-3 能否签发

### 3.1 入口相对上一轮的差异

`win6/route3/a3entry.py`（`63788442…`）与 `win5/route3/a3entry.py`（`3880aab9…`）、`win4/route3/a3entry.py`（`cb10cd13…`）逐行 diff **均仅一行**：

```
-   source drift    the pins of V2_NL011_A2_REAL_ROOTS_R5.json must still hold
+   source drift    the pins of V2_NL011_A2_REAL_ROOTS_R6.json must still hold
```

⇒ **仅文档名变化，逻辑逐字节未变** ⇒ 第四轮已核的机制（27 步完整指令、前序与每 ID 预期退出码、预期拒绝 exit 2 与两处判据同改、静态闭包三名字/必含 pinned/N 计数/CRLF 不归一、恢复路径、子进程边界）**继续成立**，无需重复离线复审。本轮抽查确认其内部常量仍在：`ORDER = PLAN-BASE + 5 备份 + 20 变异槽 + PLAN-FINAL`（27）、`EXPECTED_FAIL_IDS = M-{A..E}-2`（5 项，exit 2 + 静态 FAIL）、`R2_OUTER_FAIL2` **同时**改 rc 判据与 exit 文件判据（两处必同改，否则 `|| exit 125`）、`U1_IDS = {PLAN-BASE, PLAN-FINAL, M-*-4}`（7）、前序期望退出码按 `previous in EXPECTED_FAIL_IDS` 取 2 或 0；恢复路径仍在 `ORIGINALS`（B-A 起空、B-B 起不得为空、逐槽复原），子进程边界仍是 `start_new_session=True` + 只对**本次子进程组** `killpg`（不触及他人进程）。

### 3.2 A-3 草案（`win6/draft3.json`，**未签发**）

| 项 | 实测 | 判定 |
|---|---|---|
| 状态 | `stage: "DRAFT"`，无签发字段 ⇒ **未签发** | ✓ |
| ids / writes | **27** 个 ID（与第四窗口同序）/ **11** 项写集 | ✓ |
| pins | **12** 条逐条复算 ⇒ **漂移 0**（含 R7 原件、R2 对照、仓内 PLAN_MAPPING、A1_AUTH_R6、A2_REAL_ROOTS_R6 及 win6 的 `main-budget.py`/`one3.py`/`slot-proof.py`/`a3-pre.py`/`route3/a3entry.py`/`shared.py`/`rows.py`；其中 `shared.py`、`rows.py` 摘要与第四窗口**相同** ⇒ 未变） | ✓ |
| conditions | "实根和入口审查通过并复核前不生效。先验 **PLAN-BASE 的 D-5、U1 及 19 行**，再逐个备份。M-A 至 D 仅追加指定文本，M-E 仅对隔离目录替换和还原。每次 -2 只准 rc=2 和对应 closure 静态拒绝，-4 及 FINAL 必须逐行回归基线。M-E-1 前和 M-E-3 后 shared.py 两次摘要必须相同才能进入 M-E-4。PLAN 不创建 PREP/evidence/v2-materialize" | ✓ **D-5 被写成窗口内首步条件，不是签发前置** |
| resource / stop | 与第四窗口同口径，参考值换成**本轮 A-2 实测**（RSS `387547136`、隔离 `611194489`）；2 核、1800 s、每步 ≤900 s、RSS 2 GiB、ISO 3 GiB、盘 ≥3 GiB、内存含交换 ≥4 GiB、不用 GPU、异常即停并保全现场 | ✓ |
| 绑定的根 | `a1` → `V2_NL011_A1_AUTH_R6.json`、`roots` → `V2_NL011_A2_REAL_ROOTS_R6.json`；`win6/slot-proof.py` 以**入口自身代码**跑 `verify_pins/verify_tool_lock/verify_target` 并核对 shell/terminal/ticks；其 `execution-closure.txt` 摘要断言与实根钉（`4cb9a504…`）一致 ✓ | ✓ |
| 相对第四轮的实际变化 | 仅：terminal/iso/evid 换本轮、A1/A2 文档名与摘要换本轮、win4→win6 脚本路径与摘要、scope 文案“第四窗口→第六窗口”、resource 峰值换本轮实测；`ids`/`writes`/`conditions`/`stop` **逐字未变** | ✓ |

### 3.3 PLAN_MAPPING 的处置与我的旧条件

| 条件 | R6 状态 | 判定 |
|---|---|---|
| **A-1** 表↔代码对账须在**仓内表**上跑 | 仓内表摘要 `c871a847…` **与第四窗口一致（未变）**；`win6/route3/` 内**没有** PLAN_MAPPING 副本（只有 `a3entry.py`）⇒ 结构上只剩仓内表一个权威；入口逻辑未变 ⇒ 对账**因不变而继续有效** | ✓（以不变性成立） |
| **A-2** D-5 属窗口内首步采证 | 草案 conditions 明写“先验 PLAN-BASE 的 D-5、U1 及 19 行” | ✓ 已采纳 |
| **A-3** 共享树以前后快照为据 | 草案 conditions 明写“M-E-1 前和 M-E-3 后 shared.py 两次摘要必须相同才能进入 M-E-4” | ✓ 已采纳 |
| **A-4** 真实 U1 文本待窗口内采证 | 同 A-2；另 `U1_EXECUTE_FAIL` 文本常量仍在入口内 | ✓ 已采纳 |
| **A-5** 资源/停止/窗期另核 | 草案 `resource`/`stop` + `checkout`（路径 `/mnt/c/workSpace/videoWorkLine/Narralens`）；窗期树由 MAIN 在签发时另行钉住 | ✓ 已采纳 |

### 3.4 第二项结论与条件

**A-3 可以由 MAIN 逐 ID 签发**（每次一个 ID、绑定 A-1 授权与 R6 实根摘要、写明 EVID/ISO/PREP、排除清单与 stop 条件）。条件：

- **D-1**：草案须由 MAIN **逐 ID 签发**（当前 `draft3.json` 为 DRAFT、未签发）；每个 ID 的前置仍是“前一步 exit 等于该 ID 自己的预期”（M-*-2 前序期望 2，其余 0）。
- **D-2**：**D-5 是窗口内首步（PLAN-BASE）的采证条件**，不得写成签发前置（否则循环）；**L-1 的警告分流必须在此之前完成**。
- **D-3**：共享树写集只能靠 M-E-1 前 / M-E-3 后的两次 `shared.py` 快照证明，且**只证明两点间无可见净变化**；B-E/M-E-3 只证明隔离目录。
- **D-4**：真实 U1 文本（stdout 恰一条 execute FAIL、stderr 恰一行）与真实驱动输出**只能**在窗口内采证；离线模拟不是证据。
- **D-5**：A-3 的签发须**显式钉住树**（窗口期 `b9592ebd…` 与现 HEAD `8fb3649…` 仅 docs 不同、产品树未漂移，但钉住是必要的）。

**与第四轮修订独审的关系**：ENV_REVIEW_R4 的四项写集（`projects-tasks`、`projects-preview-workspaces`、`projects-preview-objects`、那一个 `host.sqlite.pre-personal-v1-<uuid>.sqlite`）属 **A-5/E-1 的写集**，**不是 A-3 的写集**（A-3 不启 Host）⇒ 不阻塞 A-3 签发，但必须在 E-1 的授权里先列明。**ENV-CLOSE-22 与 X-5 的两组三联属 X 阶段，本窗口尚未运行**（X 另签）⇒ 不得计入本轮 ENV 结论。

---

## 4. 具体反例

| # | 反例假设 | 求证 | 裁定 |
|---|---|---|---|
| **RR6-1** | 实根清单可被事后补写 | 252 条 evidence + 11 条 pins 逐条重算 ⇒ 0 漂移 0 缺失；A-1 回执 159 项与之交叉一致（159/159） | **不成立** |
| **RR6-2** | 候选/PREP 与来源有漂移 | 56/56、66/66 命中合同；56 条 cand 与 66 条 prep 逐条与 checkout 同字节；cand∩prep 56/56 同字节 | **不成立** |
| **RR6-3** | G-05-final 只是“文件存在” | 两库与候选 ledger 三方同值 `94b35919…`；`link_inventory_sha256` 两侧同为 `74c7ca77…`；manifest/closure 路径与摘要相符、`independently_frozen=false` | **不成立** |
| **RR6-4** | 窗口越界进入 A-3 / PLAN | 观察记录 `stopped` 明写无 PLAN-BASE；`steps/` 内无 PLAN-BASE、无 X-*、无 E-1；`cleanup.killed_pids=[]` | **不成立** |
| **RR6-5** | 失败的一轮被用来补证 | 第五轮 `A1_STOP_R5.json` 明确 `STOP before SRC-00`、无 ISO/Host/A-2/H5；本轮 EVID/ISO 为全新根（1924 ≠ 1923 ≠ 1830 ≠ 1737），159 项 A-1 证据全部来自本窗 | **不成立** |
| **RR6-6** | 第五轮停止原因被“放宽”绕开 | `win6/a1r4.py:119` 断言改为 `len(m['files'])` + 两路径相等 + `missing==mismatched==0` + `verdict=='MATCH'` ⇒ 判据**绑定清单**而非放宽；实测 12/12 MATCH | **不成立** |
| **RR6-7** | 草案的钉指向旧窗口 | 12 条钉逐条复算 0 漂移，`a1`/`roots` 均指向 R6 件；`slot-proof.py` 读 R6 实根并断言 closure 摘要 `4cb9a504…` | **不成立** |
| **RR6-8** | 独立席与实施席冲突 | 本席仅做过 R3 激活独审；实施为 MAIN 及其执行席（第五轮实现席 `ctx_bf62a895f7d1` 等），无重叠 | **不成立** |
| **RR6-9** | K-1 仍未闭合 | `V2_NL011_MAIN_FREEZE_R3_ADDENDUM.json` 8 条依赖逐条一致，已纳入 `R2_GATE_MAPPING`/`C1_VENDOR`/`ACTIVATION_INDEPENDENT_REVIEW_R2`/本增量独审件 ⇒ **清单层已闭合**（唯 K-6 的实际处置只落在窗口级授权增补，对照表本体摘要未变、仍 0 处提及 C-1） | **已闭合（K-6 部分仍为窗口级，见 L-1/D-2）** |

---

## 5. 未做 / NOT_RUN

未运行 PLAN、Route B、freeze、EXECUTE、X、A-6、H5；未启 Host、浏览器、GPU、渲染、媒体、下载、联网；未执行 `a3entry.py`、`draft3.py` 或任何 win6 脚本；未做真实 E-1；未复核旧窗口（1641/1717/1737/1830/1923）的历史环境本身；未写 EVID/ISO、未改脚本、未改仓、未联网、未签 A-3/A-4/A-5/E-1、未提交；未代签任何阶段 PASS。

## 6. 结论

1. **第一项 · 第六窗口 A-2 实根可交 MAIN 进入 A-3：PASS。** 封存字节 0 漂移；三根 83/56/66 全命中且来源差异 0；G-05-final 是字节闭包；35 组三联 exit 全 0；ENV 22 项 + T-22（与 T-03 逐字节相同）齐备；资源在限内、峰值已落盘；窗口在 N-GATE 正确停止；**实际 A-1 来源是本窗自己**（159/159 交叉一致）。**遗留 L-1…L-6**，其中 **L-1（PLAN 前必须做警告分流）是 A-3 的执行前必要条件**，L-2/L-3/L-4 属 A-4 及以后，L-5 只需钉住树（窗口期 `b9592ebd…`，现 HEAD `8fb3649…` 仅 docs 不同）。
2. **第二项 · Route B 离线入口 + PLAN_MAPPING：PASS，A-3 可由 MAIN 逐 ID 签发**，附 **D-1…D-5**；入口相对第四/第五轮仅改一行文档名，草案 12 钉 0 漂移、`ids`/`writes`/`conditions` 逐字未变；**D-5 与真实 U1 文本只能在签发后的窗口内以 PLAN-BASE 采证**，离线模拟不作证据。
3. 本件**不签** NL-011 readiness、**不签** H5、**不签**任何阶段 PASS、**不放行**任何阶段、**不代签** A-3 及后续授权。
