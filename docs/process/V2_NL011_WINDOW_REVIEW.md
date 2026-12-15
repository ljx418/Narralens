# NL-011 · 窗口增量独立复核（未参与者）

- 任务：Orca Task `task_de9e50f4534e`（Dispatch `ctx_e3b50bdcc54c`）· 独立复核席
- **参与声明**：本席**未参与**本轮实施（窗口实现席的产物为 `/tmp/nl-v2-1545` 下的启动器与两份修订文档；本席此前只做过 R1/R2 独审与 G-02 技术裁定）。**无冲突。**
- 复核日期：2026-12-15（Asia/Shanghai）；工作树 `/mnt/c/workSpace/videoWorkLine/Narralens`；HEAD `ff32cee`
- **范围边界**：本件是**增量**复核，只审"原 G-02 之后新增的部分"。R2 激活包、`V2_NL011_R2_GATE_MAPPING.md`、`V2_NL011_C1_VENDOR.md`、`V2_NL011_MAIN_FREEZE_R2.json` 与本席的 R2 独审、G-02 裁定的**既有内容不重复审**（直接引用，结论不变）。
- 限制：只读、离线；**未实际运行窗口/Host/渲染/构建**，未改任何脚本或原始证据，未做任何 Git 写入；**不签运行授权**、不签 readiness、不签任何阶段 PASS。

---

## 0. 判定

> **G-02 增量执行性：PASS（条件通过）**
>
> 新增的两条单树命令（C-6b、X-2）**与真实生产者一致**、**失败形态 fail-closed**；同窗授权顺序、真实样本字段、C/N/T/SRC/清理组合在启动器里**机械可执行**；上一轮的两个启动器缺陷（`start` 遮蔽、跨 `/tmp` 扫描）已消除。附 4 条条件（W-1…W-4），其中 **W-1 属授权面**、**W-2 属证据冻结面**，W-3/W-4 属执行纪律。
>
> **本裁定仍是技术裁定**：不构成运行授权，不替代 RES-01 / A-1 / A-2 具名授权，不签 readiness。

---

## 1. 实审范围与增量 SHA

### 1.1 本次实读并复核的增量件

| 件 | SHA-256 | 实审内容 |
|---|---|---|
| `docs/process/V2_NL011_WINDOW_DELTA.md` | `ba31adbe94917c982e3cddbba5cfef8e39efc9a64d829f4b01d7644bcc37fc8c` | 两条替换命令（C-6b / X-2）逐字核对；C/N/T/SRC/清理的要求；8 个启动文件的 SHA 表；预检反例的判定口径 |
| `docs/process/V2_NL011_A2_STOP.md` | `960dea45713c66f02d97261c00d5f61d8efe77dc543ae894362f59631d5cbe7e` | 首轮停止的根因与授权撤销范围；X-2 的 `original_roots_unchanged=false` 与"env -i 遗漏 NL011_BASE_ROOT" |
| `docs/process/V2_NL011_A2_MAPPING.md` | `ae8ee5c6f3d20d08c09218631072f54b0c4bb9f6301d2136b41aac72f548c81e` | A-2 增补与具名授权；C-1 移出通则；C-4 / N-06 的 ISO 副本与摘要；资源与停止线 |
| `/tmp/nl-v2-1545/a1next.py` | `9ed2c9eeb6dca731c765a6cb06c2a077d6bb5fb4c6107dcb6d01c8dc45648ca0` | A-1 启动器：授权冻结、窗口绑定、ENV/T 采集、SRC-00-pre/00、W-1…W-5、资源护栏 |
| `/tmp/nl-v2-1545/authnext.py` | `5cba5bfbd07c671b99a0d35c7e85c809464091a22db8b9944038f0d997edb0d5` | A-1 授权生成器：依赖摘要、evid 同址、RES-01、映射增补 |
| `/tmp/nl-v2-1545/verifynext.py` | `628c712289ec7d70e9f18dbe47867959f7c4953862003cb5e4e7b90186121549` | A-1 回执生成器：42 项环境、8 个步骤三联、证据逐件摘要 |
| `/tmp/nl-v2-1545/a2next.py` | `a1229d9f9da59655f61c7b3b367eedc271445b01e76c13905afe31fa1a5961d3` | A-2 启动器：授权钉、evid 同址断言、A-1 证据逐件复核、ID 不复用、命令覆盖表、护栏 |
| `/tmp/nl-v2-1545/runbound.py` | `0564137ddc8d3dcec2fd95cabddcdc3917de0c80bb5391bd3cbd2efd677472c0` | A-2 唯一入口：四 SHA 钉、窗口/父 shell/ticks 绑定、ISO 独占、C-4 路径绑定、N-13↔T-22、子进程清理与内存地板 |
| `/tmp/nl-v2-1545/closenext.py` | `3f67aa377c73fcd59e9466c49ff8c022373c6cebed3f18283d30b6c104cda774` | 关闭段：X-1a/b、X-2（修订）、X-3、X-4a/b、ENV-CLOSE 21、清单比对 |
| `/tmp/nl-v2-1545/guard-test.py` | `66cf3099688a4a80aab080bab22747d2e18152b404ae82bd4ebfd6f16e7e59d7` | C-4 路径绑定的 6 组独立样本 |
| `/tmp/nl-v2-1545/delta-test.py` | `87b95565643a48453da076e10f86794e9f0bef71687a03c2936f69acb7cf4ab4` | C-6b / X-2 的负例与真实样本 |

**8/8 启动器 SHA 与 delta:27-34 的清单逐字节一致（0 漂移）**；4 份文档的 SHA 如上（本次实测），delta、A2_STOP、A2_MAPPING 均已被 MAIN 入库或引用。

### 1.2 已审件（引用，不重复审）

`V2_NL011_MAIN_FREEZE_R2.json` `c72af5bc…` · `V2_NL011_R2_GATE_MAPPING.md` `6e0dcb5d…` · `V2_NL011_C1_VENDOR.md` `ee0f859a…` · `V2_NL011_ACTIVATION_INDEPENDENT_REVIEW_R2.md` `b07b1d83…` · `V2_NL011_G02_INDEPENDENT_DECISION.md` `a12217c5…`（本席）——结论不变，仅在 §3 记录其**被增量件继承/闭合**的情况。

### 1.3 上轮结构取用（只读）

`/tmp/nl011-iso-20261215-1641/a2-20261215-165501`（首轮真实 ISO）——被 `delta-test.py` / `guard-test.py` 当作**真实样本**读取 `prep/acceptance-inputs.json` 与 `prep/execution-manifest.txt`；本席只读核对其存在与字段位置，**未运行任何脚本**。

### 1.4 本次**未**做

未运行 `/tmp/nl-v2-1545` 下任何脚本（含 delta-test / guard-test 的复跑）、未开窗口、未构建候选、未启动 Host/渲染/GPU、未改任何脚本或证据、未写 Git。

---

## 2. 增量核对（六个面）

### 2.1 新增单树命令（逐字核对）

| 项 | R7 原文 | delta 修订 | 生产者事实 | 判定 |
|---|---|---|---|---|
| **C-6b** | R7:510 `p=s["manifest_path"]; … assert h==s["manifest_sha256"]`（顶层） | `p=s["source_pin"]["manifest_path"]; … assert h==s["source_pin"]["manifest_sha256"]`，其余（`$PYTHON_BIN -I -B -c … "$PREP/acceptance-inputs.json"`）不变 | 生产者 `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts:575-578` 把 `manifest_path`/`manifest_sha256` 写在 **source_pin** 内；消费方 `nl011-v2-materialize-host-driver.ts:629` 读 `inputs.source_pin.manifest_path`；同族 C-6c 已用 `source_pin` 形式 | **修订正确**：与真实生产者/消费方一致；顶层形式确实读不到字段（首轮 exit 1 的根因） |
| **X-2** | R7:544 只传 `NL011_PREP_ROOT="$PREP" NL011_KEEP_PREP=1` | 追加 `NL011_BASE_ROOT="$CAND"`、`NL011_VENDOR_ROOT="$VENDOR_ROOT"`，其余不变 | `nl011-v2-materialize-host-prepare.ts:51-52` 的默认是**已退役**的 `/tmp/nl011-v2run.iwXHIy` 与退役 vendor 路径 ⇒ 首轮 X-2 "使用旧默认目录"、三项 original_roots 不匹配、`original_roots_unchanged=false`（A2_STOP:7）；C-3（R7:505）本就传 `NL011_BASE_ROOT="$CAND"` | **修订正确**：与 C-3 共享同一 BASE 与 vendor；**不需要改冻结源码**（delta:12 "禁止…修改冻结源码"成立） |

### 2.2 同窗授权顺序

| 环节 | 实现 | 判定 |
|---|---|---|
| A-1 授权的 evid 同址 | `authnext.py`：`paths=dict(EVID=base,…)` 且顶层 `evid=str(base)`；`a2next.py`：`check(str(auth["evid"])==str(auth_paths["EVID"]),"A1_AUTH_EVID_DISAGREEMENT")` | **机械强制** ✓ 顶层 evid 与 paths.EVID 必须同址，否则 A-2 启动器在首步前拒绝 |
| A-1 回执的生成条件 | `verifynext.py`：42 个环境三联、W-0/SRC-00-pre/SRC-00/W-1…W-5 三联 exit='0\n' 且 stderr 空、原始根清单 4 列且末列为 64 位摘要、W-5 无 39423/39419 占用、pin/fake 与授权一致、声明文件不可写、终端号一致 → 才写 `V2_NL011_A1_RECEIPT_R2.json`（`assert not g.exists()`） | **不可预造、不可覆盖** ✓ |
| A-2 授权与启动 | `a2next.verify_authorization` + `runbound.run`：A1_AUTH_R2 / A1_RECEIPT_R2 / A2_AUTH_R2 三件都必须存在且 **SHA 逐字匹配** argv；且 `receipt['authorization']==argv[1]`（回执必须回指 A-1 授权） | **机械强制** ✓ A-2 窗口不可能在缺任一文件/摘要不符时启动 |
| A-1 证据的漂移 | `a2next.precheck_environment`：把 A-1 回执里**每一个证据文件**的摘要与当前 EVID 复算，任一漂移/缺失/软链 ⇒ `A1_EVIDENCE_DRIFT` | **机械强制** ✓ |
| 旧证据不重用 | `a2next`：新 ISO 必须不存在（`iso.parent==Path('/tmp')`、`not iso.exists()`、非软链）、观察目录 `A-2-observations-R2` 不得已存在（"this window already ran"）、**R7 全部步骤 ID 与合同步骤 ID 的三联一个都不许已存在** | **机械强制** ✓ |
| 旧启动器缺陷 | 新的 `Watcher` 用 `start_watching()`（不再遮蔽 `Thread.start`）；唯一的目录扫描是 `self.isolation_root.rglob("*")`（限定在 ISO，不扫 `/tmp`）；进程清理用 `psutil` 的**本次子进程**（`_own_pids`），不做路径发现 | **两处旧缺陷已消除** ✓ |
| 资源与停止 | A-1：单核（`sched_setaffinity`）、RSS 512 MiB、900 s、`/tmp` 可用 < 2 GiB 停、证据 ≤ 64 MiB、`RLIMIT_FSIZE` 64 MiB，与授权内 RES_01 一致；A-2：≤2 核、1800 s、RSS 2 GiB、ISO ≤ 3 GiB、`MEM_FLOOR = 4 GiB` 与 A2_MAPPING 的停止线一致 | **一致且可执行** ✓ |

### 2.3 真实样本字段

- `delta-test.py` 用**首轮真实 ISO** 的 `prep/acceptance-inputs.json` 作样本，并先断言 `source_pin.manifest_path == prep/execution-manifest.txt` —— 证明"生产者实际写法"与修订命令一致 ✓。
- C-6b 内层检查的 4 组样本：`original`→0；`missing`（删 source_pin）→非 0；`bad_digest`（摘要改 0×64）→非 0；`wrong_path`（同字节换路径）→**0**。后者是**设计如此**：C-6b 只管摘要，**路径绑定由另一道检查负责**（delta:18 明说"同字节清单换路径会通过单独的摘要检查"）。
- 该"另一道检查"确实存在且机械：`runbound.py` 的 `exact(prep)` 在 **C-4** 绑定 `manifest_path`/`closure_manifest_path` 必须**精确等于** `PREP/execution-manifest.txt` / `PREP/execution-closure.txt`、必须是常规文件且 `resolve()==f`（软链即拒）；`guard-test.py` 的 6 组样本（1 正 + 2×(异路径、软链)）全过；`a2next.py` 的 C-3 预检还核对 `source_pin.closure_root == prep/repo`、`base_root == cand`。
- 步骤顺序保证绑定先于摘要：C-3 → **C-4** → C-5a/b → C-6a → **C-6b** → C-6c（`a2next.py:794/823/834/835/837/838/839`）✓ ⇒ C-6b 之前路径已被钉死。
- X-2 的三组样本：`good`/`wrong_base`/`changed` 的**进程退出码都是 0**，布尔回执依次 true/false/false ⇒ **退出码不具区分力，区分力在内容**。这与 delta:12 "每步同时核对退出和内容" 一致，且 `closenext.py` 对 X-2 的内容断言逐条落实（`original_roots_unchanged is True`、`prep_root==PREP`、三项 `original_roots` 精确相等、前后清单同摘要且无 `MISSING_ROOT`）。

### 2.4 C / N / T / SRC / 清理组合

| 段 | 内容 | 判定 |
|---|---|---|
| C | C-0a…C-0c → C-1（按 C-1_VENDOR 修订）→ C-2a…d → C-3 → C-4（Q 指向 ISO、capture 写入 ISO）→ C-5a/b → C-6a/b/c（b 用修订命令） | 顺序完整、每步一次 ✓；C-4 的 ISO 副本摘要 `a4aac303…`、N-06 的 `5726bcf3…` 与 A2_MAPPING 一致，也与 R2 合同行摘要一致 ✓ |
| N | N-01…N-13 保留；N-05 在准备副本内核对真实路径；N-13 被 `runbound` 绑定到 **T-22.stdout 与 T-03.stdout 逐字节相同** | ✓（T-03/T-22 同源被机器强制） |
| T | T-01…T-21 由 A-1 采集（路径 realpath + 版本 + SHA）；`a2next.tool_lock` 从 **A-1 证据**回读并核对 `path=/usr/bin/<name>`；T-22 由 N-12 采、需 N-11 先定 | ✓ |
| SRC | `CONTRACT_STEPS = [SRC-01, SRC-02, N-GATE]`，集合取自 `SOURCE_LOCK_ROOT_CONTRACT_R2.json` 的 roots（56 / 66），与激活合同 `expected_sets` 对应（delta:18） | ✓ |
| 清理 | `closenext.py` 单独授权后执行：先断言 cleanup 产物**尚不存在**（不覆盖）→ 写 close-session → X-1a/b（R7 原命令）→ **X-2（delta 修订命令）** → X-3（差异为空）→ X-4a/b（用 MAIN 适配段 + 各自新空目录）→ ENV-CLOSE 21 项（exit 0 或 1 均可）→ 断言 ENV-CLOSE 与 ENV 逐件同摘要、X-4a/b 与 W-2 的 scope 清单同摘要且状态文件为空 | ✓ 关闭段与 delta:12 的要求逐条对应 |

### 2.5 对我上一轮 G-02 条件的继承情况

| 我的条件 | 增量件的继承 |
|---|---|
| **K-1**（mapping / C-1 说明 / 独审件未在窗口要复算的摘要集内） | **实质闭合**：`authnext.py` 把 `MAIN_FREEZE_R2.json`、`R2_GATE_MAPPING.md`、`C1_VENDOR.md`、`ACTIVATION_INDEPENDENT_REVIEW_R2.md`、`G02_INDEPENDENT_DECISION.md`、`WINDOW_DELTA.md`、`A2_MAPPING.md`、`WINDOW_REVIEW.md` **8 件全部写进 A-1 授权的 `dependencies`**，并对前 5 件断言固定摘要前缀；`a1next.freeze()`、`a2next` 的 `A1_DEPENDENCY_DRIFT`、`verifynext` 都在首步前逐项复算 ⇒ 窗口路径上这三份文件**已被摘要钉住**。残留：`MAIN_FREEZE_R2.json` 本身仍不含它们，故 SRC-00-pre 的覆盖与授权的覆盖不一致（仍建议增补进清单本身） |
| **K-5**（R2 合同未列 plan_driver 环境，A-3 前明确） | `A2_MAPPING.md` 与 `authnext.py` 的 `mapping_addendum` 均写明"A-3 前核实 R7 §5.2 plan_driver 白名单" ✓ 已登记 |
| **K-6**（对照表须显式指向 C-1 说明、把 C-1 移出通则） | `A2_MAPPING.md:5`："C-1 从'其他步骤'移出，只按已修订 C-1 执行" ✓ 已处置 |
| **K-2 / K-3 / K-4**（F2-03 旧档、EVID/steps 语义、revision-store 出处） | `mapping_addendum` 写明"F2-03 旧档及 K-4 来源限制仍保留" ✓ 登记保留 |

---

## 3. 具体反例（对 PASS 的压力测试）

| # | 反例假设 | 求证 | 裁定 |
|---|---|---|---|
| **CW-1** | C-6b 的修订仍读错层级（生产者其实写在顶层） | 生产者 `nl011-v2-materialize-host-prepare.ts:575-578` 的 `base_root/manifest_path/manifest_sha256/independently_frozen` 处于 `source_pin` 块内；消费方 `driver:629` 读 `inputs.source_pin.manifest_path`；首轮真实样本的 `acceptance-inputs.json` 的 `source_pin.manifest_path` 指向本轮 `prep/execution-manifest.txt` ✓ | **不成立** |
| **CW-2** | X-2 修订后仍会用旧默认目录 | 修订命令显式传 `NL011_BASE_ROOT="$CAND"` 与 `NL011_VENDOR_ROOT="$VENDOR_ROOT"`；`prepare.ts:51-52` 的两个退役默认值只在环境变量缺席时生效 ⇒ 不会回落 | **不成立** |
| **CW-3** | "同字节换路径"的清单能混过 C-6b ⇒ 生产闭包可被换 | C-6b 只管摘要（设计如此）；路径由 C-4 的 `exact()` 钉死，且 C-4 在 C-6b **之前**执行；`exact()` 拒绝异路径与软链（6/6 样本）；C-3 预检另核 `closure_root`/`base_root` ⇒ 换路径必被拒 | **不成立**（前提：C-4 不得被跳过；A2 映射明确 C-4 只能在 ISO 内执行） |
| **CW-4** | X-2 的失败（错根 / 内容变化）会被漏过，因为退出码都是 0 | `closenext.py` 对 X-2 **只信内容**：`original_roots_unchanged is True`、`prep_root==PREP`、三项 `original_roots` 精确相等、前后清单同摘要、无 `MISSING_ROOT`；delta:12 亦要求"每步同时核对退出和内容" ⇒ 内容变化必被拒 | **不成立**（但**依赖执行纪律**：任何只判退出码的消费者会漏检） |
| **CW-5** | A-2 授权可以先于 A-1 回执签发并直接开窗 | `a2next.verify_authorization` 要求 A1_RECEIPT_R2 **存在且摘要匹配**，`runbound` 另要求 `receipt['authorization']==argv[1]` ⇒ **回执不存在则 A-2 窗口无法启动** ✓。但：A-2 授权文档的**正文从不被解析**（只校验存在与摘要），因此"MAIN 在回执生成前不得签 A2_AUTH_R2.md"在**签署时刻**是程序性约定而非机器强制，也无时间戳/内容绑定 | **部分成立** ⇒ 条件 **W-1** |
| **CW-6** | 启动器会复用旧窗口的证据或旧 ID | 新 EVID/ISO 必须不存在；ISO 直接位于 `/tmp` 下无额外子层；观察目录不得已存在；**R7 全部步骤 ID + 合同步骤 ID + T-22 的三联一个都不许已存在**；`closenext` 另断言 cleanup 产物不得已存在 | **不成立** |
| **CW-7** | 首轮的两个启动器缺陷仍在 | `Watcher` 已改名 `start_watching()`（不再遮蔽 `Thread.start`）；唯一的 `rglob` 限定在 `isolation_root`；进程清理用 `psutil` 子进程列表，不做路径发现 | **不成立** |
| **CW-8** | 增量件的字节与 delta 声明不一致 | 8 个启动文件逐一复算，**8/8 与 delta:27-34 逐字节一致**；4 份文档本次实测并记录 | **不成立** |
| **CW-9** | 资源护栏被削弱 | A-1：单核 + RSS 512 MiB + 900 s + 盘 < 2 GiB + 证据 ≤ 64 MiB + `RLIMIT_FSIZE` 64 MiB（授权内 RES_01 同值）；A-2：≤2 核 + 1800 s + RSS 2 GiB + ISO ≤ 3 GiB + `MEM_FLOOR 4 GiB`（与 A2_MAPPING 同值）；`runbound` 的子进程监视每次循环都调 `_guard('live')` 并在超限时 kill 进程组 | **不成立** |
| **CW-10** | 独审与实施冲突 | 本席仅做 R1/R2 独审与 G-02 裁定；未参与任何实现或自签 | **不成立** |

---

## 4. 结论与条件

**G-02 增量执行性：PASS（条件通过）。**

依据：两条新增单树命令与真实生产者/消费方**逐字一致**（CW-1、CW-2）；失败形态 **fail-closed**（摘要错 → 非 0；路径错 → C-4 的 `exact()` 拒；根错/内容变 → X-2 内容回执 false）；同窗授权顺序、真实样本字段、C/N/T/SRC/清理组合在启动器里**机械可执行**（CW-3…CW-9）；增量件字节 8/8 无漂移（CW-8）；上一轮 G-02 的 K-5/K-6 已被 `V2_NL011_A2_MAPPING.md` 采纳，K-1 在窗口路径上已由 A-1 授权的 8 项 `dependencies` 实质闭合。

**条件**

- **W-1（授权面，签 A-2 授权前处置）**：A-2 授权文档的正文当前**不被任何检查读取**（只校验存在与摘要）。建议 MAIN 在 `V2_NL011_A2_AUTH_R2.md` 正文写入 A-1 回执的 SHA-256（本轮 EVID 根、终端、预算与停止线），并由启动器在 `verify_authorization` 中断言该回执摘要出现在正文里 ⇒ 把"回执生成后才签 A-2"从程序性约定变成机器可检。
- **W-2（证据冻结面，生成 A-1 授权前须知）**：`authnext.py` 把 `V2_NL011_WINDOW_REVIEW.md`（本件）写进 A-1 授权的 `dependencies`。**一旦 MAIN 生成 `V2_NL011_A1_AUTH_R2.json`，本件即被摘要钉死**；此后任何对本件的追加/修改都会让 `A1_DEPENDENCY_DRIFT` 触发、窗口拒绝启动。后续追加意见应另出增补件，不要改本件。
- **W-3（执行纪律）**：X-2 的判据在**内容**而非退出码；任何只判退出码的消费者会漏掉"错根/内容变化"。按 delta:12 的要求，A-2 的每步必须**同时**核对退出与内容（`closenext.py` 已如此实现）。
- **W-4（执行纪律）**：C-6b 的路径绑定依赖 C-4 先执行（`exact()` 在 C-4）；C-4 不得被跳过或后置，也不得在主树内执行（A2_MAPPING 已规定 C-4 只在 ISO 内写 capture）。

**与上一轮 G-02 裁定的关系**：本件只追加增量结论，**不改动** `V2_NL011_G02_INDEPENDENT_DECISION.md` 的任何裁决与条件；K-1 的闭合状态由"未闭合"更新为"窗口路径上已实质闭合，清单本身仍建议增补"。

---

## 5. 未运行 / 未做（逐条）

| 项 | 状态 |
|---|---|
| `/tmp/nl-v2-1545` 下的任何脚本（含 `delta-test.py`、`guard-test.py`、`a2next.py --selftest`） | **未运行**（本次只读核对源码与已存 SHA；样本结论引用 delta 与启动器自述，未复跑） |
| A-1 窗口（W-0 / ENV / T / SRC-00-pre / SRC-00 / W-1…W-5） | **NOT_RUN / 未授权** |
| A-2 窗口（C-0a…C-6c、N-01…N-13、T-22、SRC-01、SRC-02、N-GATE） | **NOT_RUN / 未授权** |
| 关闭段（X-1a/b、X-2、X-3、X-4a/b、ENV-CLOSE） | **NOT_RUN / 需另行授权** |
| 候选构建 / 隔离 Host / 渲染 / GPU / 媒体 / 下载 / 生产根写入 / PLAN / 路线 B / H5 | **NOT_RUN** |
| 首轮真实 ISO `/tmp/nl011-iso-20261215-1641/a2-20261215-165501` | **只读取样**（字段位置与清单路径），未改动、未重跑 |
| 任何脚本/证据的修改、任何 Git 写入 | **NOT_RUN**（本轮只新增本件，未提交） |
| RES-01、A-1/A-2 具名授权、readiness、H5 裁定、tool.version | **NOT_RUN / 未代签 / OPEN** |

---

**本件不签 NL-011 readiness、不签 H5、不签任何阶段 PASS、不放行任何阶段、不代签运行授权、不把离线样本当作真实执行结论。**
