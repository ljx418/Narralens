# NL-011 激活 R3 候选 · 未参与者独立复核（增量 G-02）

- 复核者：Orca 独审席 `task_5f85faa2e9b8` / `ctx_7aae1944356c`（未参与实施）。
- 复核时 HEAD：`555c86436f3ccabdee00b4bfac42d614f6d5a7c5`（"Track NL-011 Chromium repair and independent R3 review in V2 overview"），父提交 `efdadc864133cd187d093da51d4e69bdda2534fc`（程序/测试变更在此）；`555c864` 只改 6 个 docs 文件，不触及产品源码与激活包。工作树干净，基线 `f0ba31c`。
- 受审范围：第四轮真实 E-1 的 Chromium 身份缺失修复 + 激活 R3 候选（包内文件名保留 R2 接口）+ 第五窗口差异。
- 限制：离线、只读、未跑 PLAN/Host/渲染/下载/重型测试、未联网、未提交；唯一新增文件是本件。

## 0. 未参与声明

- Chromium 修复与 R3 包由实施席 `task_9d3493e35336` / `ctx_bf62a895f7d1` 完成（据其 `worker_done` 自述"本席不能独审自己的修复"）。本席与其实施记录无重叠。
- 本席亦非此前各席：R2 实施席 `task_4e5192fdfde9` / `ctx_6063082a5f86`、R1/R2 独审席 `task_f25c03fcecb8` / `task_75ad056af2ac`、G-02 裁定席 `task_5b8fd9335bfe`、ENV_REVIEW_R4 席 `task_b1d5aef13532`。**无冲突**。

## 1. 字节复算（无漂移 ⇒ 受理）

| 对象 | 期望 | 实测 | 判定 |
|---|---|---|---|
| `docs/process/V2_NL011_MAIN_FREEZE_R3.json` | `1847152c90439b7226e0ed9191055565e0b992e2908f138ed5e6a05e84a84371`（外部给定） | **一致** | ✓ |
| ├ R3 包 `files` 12 件 | 逐件 | **12/12 一致** | ✓ |
| └ R3 清单 `dependencies` 12 件 | 逐件 | **12/12 一致** | ✓ |
| `docs/process/V2_NL011_MAIN_FREEZE_R2.json` | `c72af5bc38b0a62388905d59502fcaf9998dc236baeed302a6843e9cca075187` | **一致**；其 `files` 13/13、`dependencies` 5/5 亦逐件一致 | ✓ |
| 15 件历史冻结（`V2_NL011_RUNTIME_WIRING_FREEZE_R1.sha256`） | 按原单树规则重映射（`Narralens-agents/main-integration/` → `Narralens/`，`Narralens/` → 仓库根） | **15/15 一致，0 失败，0 字节变化** | ✓ |
| R3 合同 83 行对真实树 | checkout 根 | **83/83 命中** | ✓ |

## 2. 判据核对

### 2.1 Chromium 修复（相对 `f0ba31c` 仅三项程序/测试变更）

| 变更件 | 内容 | 判定 |
|---|---|---|
| `src/host/render/media-process-policy.mjs` | 仅在 `BROWSER_BINARIES`（现 `:85`）增精确名 `chrome-headless-shell` | 只加一个精确名，**未放宽** |
| `src/host/render/openfilm-render-pin.json` | 该模块摘要 `0f66d81d…` → `27bd2684…` | 与文件实算一致 ✓ |
| `tests/agent-driven/media/native-preview-tool-identity.test.ts` | 新增 3 例 | 见下 |

未动的判定面（逐条核对，行号按修复后文件）：目录规则 `PLAYWRIGHT_CHROMIUM_DIRECTORY = /^chromium(_headless_shell)?-\d+$/` 与 ≤6 层上溯（`:76`、`:127`）、精确名判定 `renderToolKind()`（`:119`–`:124`）、候选解析 `launchCandidate()`（`:179`）、成功启动才登记（`:267`–`:274`）、成功后重读 identity+digest（`:233`–`:238`）——**全部与修复前同义**。

四个必检面：

- **真实捕获**：Playwright 1.61.1 版式 `chromium_headless_shell-1228/chrome-headless-shell-linux64/chrome-headless-shell` 被记为 `chromium`，且 `binary_sha256` 与磁盘摘要相符。
- **近似名**：`chrome-headless-shell-lookalike`（在真实 Playwright 目录内）记为空 ✓。
- **错误目录**：同名但不在 Playwright 浏览器目录内（`not-a-browser-directory/`）记为空 ✓（目录规则未被放宽）。
- **启动失败**：解释器不存在时 `spawnSync` 带 `error` ⇒ 不登记，身份为空 ✓（原有用例，未改）。
- **成功重读**：运行中二进制被改写 ⇒ 重读 identity/digest 不符 ⇒ 该 kind 不进列表，身份为空 ✓（原有用例，未改）。

实施席自述"修复前该正例实测失败（expected [] to have a length of 1 but got +0）"——用例非空转，可信。

### 2.2 83/56/66 根、50 边与其余 80 行

- R3 合同 vs R2 合同：**行数 83→83；新增 0、删除 0；仅 3 行摘要变动**（即上表三项），**其余 80 行逐字节沿用**；`provenance_class` 由 `reviewed-independent` 降为 `candidate-pending-review`，`provenance_ref` 改为 `V2_NL011_E1_RESULT_R4.json`（未自签独立复核）。
- 三根集合 `checkout/cand/prep` = **83/56/66**，与 R2 逐项相同；**50 条边逐条相同**；`source_only` 17 条相同；`prohibitions` 4 条相同。R3 合同自述 `rows_unchanged: 80`、`edges_unchanged: 50` ✓。
- 变更行在树上的实算摘要 = 清单指定摘要（三行全中）。

### 2.3 模板、入口、门、账本（防放宽）

| 件 | R2 → R3 差异 | 判定 |
|---|---|---|
| `SOURCE_LOCK_TEMPLATE_R2.json` | 只改 `purpose`、`produced_by`、合同 sha/content_sha256 与路径指向；**不含任何命令行** | 未复述命令 ✓ |
| `source_check_entry.v3.mjs`（入口） | **仅**改合同/模板两个摘要 | 无放宽 ✓ |
| `n_branch_gate.v4.mjs`（门） | **仅**改合同/模板/入口三个摘要 | 无放宽 ✓ |
| `activation_ledger_consumer.mjs`（账本） | 与 R2 **逐字节相同** | 无放宽 ✓ |
| `n_branch_gate.v4.test.mjs` | 与 R2 **逐字节相同** | 判据未降 ✓ |
| `V2_NL011_RUNTIME_ACTIVATION_CONTRACT_R2.json` | `steps[]` 六步（SRC-00-pre/SRC-00/SRC-01/SRC-02/N-GATE/PLAN-BASE）与 R2 **逐字节相同**；入口三重绑定（F-3）原样保留 | 无放宽 ✓ |

### 2.4 本轮实跑的只读校验（仅复算，非 PLAN/Host/渲染/重型测试）

| 命令 | 结果 |
|---|---|
| `verify_source_lock.v2.mjs`（R3 合同 + R3 模板，checkout 根 = 真实树） | `exit 0`：`expected=83 rows=83 edges=50 checked_edges=50`，`contract_content_sha256=fee0095257257034f1fa7891973bdb40e761734954df37d31d827ae763290f8e`（与模板声明一致） |
| `verify_activation_package.v1.mjs --manifest MAIN_FREEZE_R3` | `12/12 MATCH，exit 0` |
| 同上 `--manifest` 候选自身清单 | `8/8 MATCH，exit 0` |
| R2 包对当前树（旁证 fail-closed） | `exit 1`，失配**恰为**那 3 条指定行 ⇒ 误用旧包会停，不会放行 |
| R3 包三份离线场景 | `14/14`、`14/14`、`9/9`，`exit 0` |

### 2.5 第四轮 E-1 的事实（复盘依据，不在本席重判）

`V2_NL011_E1_RESULT_R4.json`（head `700194d`）为 **NOT PASS**：19 个布尔中 18 真，唯一假项 `the_renderer_identity_is_bound_to_this_round`；native 腿 `REFUSED`（唯一理由 `the native renderer's identity names no chromium`）；`native_tools` 只有 ffmpeg/ffprobe；关闭 141 组三联、`env_differences 0`、`original_root_differences 0`、`exceptions []`。**修复发生在该轮之后**（`efdadc8`），故修复效果尚未经任何真实 E-1 验证。

### 2.6 第五窗口差异（只审指向与摘要绑定，不审历史环境）

- `/tmp/nl-v2-1545/win5/before.sha` 实测 `38de59bd3bdafdaa17bae3d5f11420691186d633ff36d7ddb8a22240142c2773`（与外部给定一致）；与 win4 的 `a4e01bfe…` **文件集与摘要均不同**。
- **脚本文件名沿用旧接口**（`a1r4.py`、`freeze-r4.py`、`freeze4.py`、`verifyr4.py`、`x54.py` 仍带 r4/r3 字样），但内容**改指 R3**：`a1r4.py` 读 `V2_NL011_MAIN_FREEZE_R3.json` 并断言 `1847152c9…`；`a2replay.py` 的 `PACKAGE = …/V2_NL011_RUNTIME_ACTIVATION_R3`；`f2.py` 的 package 指向 R3 目录；`state.py` 以 R3 冻结为当前检查点；`authr5.py` 把 `MAIN_FREEZE_R3`、`R2_GATE_MAPPING`、`C1_VENDOR`、`ACTIVATION_INDEPENDENT_REVIEW_R2`、`G02_INDEPENDENT_DECISION` 与**本增量独审件**（经 `argv[2]` 传入其摘要）钉进窗口依赖。五份既有摘要我已逐件复算，与脚本断言一致。
- 第四轮只作历史，本轮不复用其结论。

## 3. 条件处置（依原 `V2_NL011_G02_INDEPENDENT_DECISION.md` 与 `V2_NL011_ENV_REVIEW_R4.md`）

| 条件 | 本轮核对 | 状态 |
|---|---|---|
| **K-1**（硬条件，A-1 前） | R3 清单 `dependencies` 12 项**不含** `V2_NL011_R2_GATE_MAPPING.md`(`6e0dcb5d…`)、`V2_NL011_C1_VENDOR.md`(`ee0f859a…`)、`V2_NL011_ACTIVATION_INDEPENDENT_REVIEW_R2.md`(`b07b1d83…`) ⇒ **清单层未闭合**；但第五窗口 A-1 授权脚本 `authr5.py` 已把这三件钉进窗口依赖 ⇒ **窗口层已闭合** | **实质闭合，清单层待增补** |
| K-2（F2-03 旧档） | 未变，A-4 阶段义务 | 仍 OPEN |
| K-3（对照表 ID 级语义措辞） | 对照表未改 | 记录义务，仍 OPEN |
| K-4（`revision-store.ts` 来源；`media-admission.ts` 的 role 未写 `MEDIA_ADMISSION_DEFAULT_CAPACITY`） | 两行仍为原值（在 80 行未变集内） | 记录义务（G-05-pre 证据边界写明），仍 OPEN |
| K-5（PLAN-BASE 的 `plan_driver` 环境；R3 合同 `variables` 仍无此项） | 未变 | A-3 前义务，仍 OPEN |
| K-6（对照表须显式指向 C-1） | 对照表本体未改（仍不提 C-1）；但第五窗口 `mapping_addendum` 明写"C-1 明确排除于对照表的其他步骤通则，仅按 `V2_NL011_C1_VENDOR.md`" | A-2 前在窗口层处置 |
| ENV C-1（写集先列明） | 第四轮 `A5_AUTH_R4.writes` 已列 `projects-tasks`/`projects-preview-workspaces`/`projects-preview-objects`/`host.sqlite.pre-personal-v1-<uuid>.sqlite`；第四轮 `close.exceptions` 为空 | 已满足；下一窗口仍须先列明 |
| ENV C-2（增量件钉住、白名单只增一个名字） | 第四轮增量由 `A5_AUTH_R4` 的 `command`（`env -i` 中 HOME 后**只**插 `PLAYWRIGHT_BROWSERS_PATH` 一个名字）、`writes`、`browser`（revision 1228 + 两份可执行摘要 + `browsers.bytes_sha256=40b32170…`）承载，并经 `E1_RESULT_R4` 钉进 R3 清单；但承载增量文字的 `V2_NL011_RENDER_DIAGNOSIS_R3.md`(`3ef62e55…`) **不在** R3 清单依赖内 | 建议下一窗口授权钉住该增量件 |
| ENV C-3/C-4/C-5/C-6（空根收证、代理不得替代原生、执行前后复算摘要并记录 revision、先做最小浏览器探针） | 属下一窗口执行义务，本轮未运行 | 未变；`tool.version` 仍 OPEN |

## 4. 结论

> **增量 G-02 独审：PASS（技术裁定）。**

依据：无漂移（24 项复算全一致 + 15 件历史单树映射全一致）；修复只增一个精确浏览器名、四个判定面（近似名/错误目录/启动失败/成功重读）齐备且不放宽；R3 包相对 R2 仅三条指定来源变动、其余 80 行与 50 边与 83/56/66 三根逐字节沿用；模板仍不含命令行；入口、门、账本无放宽；`steps[]` 与 R2 相同；两份验证器与三份离线场景实测全绿；旧 R2 包对当前树 fail-closed（恰 3 行失配）。

**效力边界**：本裁定**只**覆盖 R3 候选字节与 Chromium 修复的**可执行性与自洽性**；它**先于** RES-01 与 A-1，**不替代** A-1 具名授权，**不签** readiness、**不签** H5、**不签**任何阶段 PASS、**不放行**任何阶段、**不代签**运行授权。

**可否交 MAIN 签发 A-1**：**可以交，但须先由 MAIN 处置 K-1**（建议以 R3 冻结清单增补，把 `R2_GATE_MAPPING.md`、`C1_VENDOR.md`、`ACTIVATION_INDEPENDENT_REVIEW_R2.md` 纳入 `dependencies`；窗口层已由 `authr5.py` 覆盖）。A-1 仍需 MAIN 另具名授权、G-03/RES-01 与 Orca 窗口声明，本席**不代签、不放行**。

## 5. 剩余风险

1. **修复未经真实 E-1 验证**：第四轮在修复前运行且 native 腿仍 `REFUSED`；本轮仅以替身二进制与单元用例证明捕获路径成立，真实预览是否记出 chromium 未证。
2. 识别规则绑定 Playwright 版式（`chromium_headless_shell-<rev>/chrome-headless-shell-linux64/chrome-headless-shell`）；缓存换版式或换名即再次落空。
3. 第四轮 PREP 副本仍是 `0f66d81d…`，旧副本不可复用，下一轮必须用新根。
4. K-1 在 R3 冻结清单层未闭合（窗口层已闭）。
5. K-2/K-3/K-4/K-5 未闭合；F2-03 旧档仍 OPEN。
6. 三条变更行 `provenance_class` 仍为 `candidate-pending-review`，须由 MAIN 在采纳后改记（本席不改字节）。
7. 第五窗口脚本文件名沿用 r4/r3 旧接口，易误读；本席只核其指向与摘要绑定，其执行语义属 A-2 席范围。
8. `tool.version`、H5、人工初验（NL-012）、关窗与生产根复核均另判。

## 6. 本件未做 / NOT_RUN

PLAN、Route B、freeze、EXECUTE、X、A-6、H5；Host、浏览器、GPU、渲染、媒体、下载、联网；真实 E-1 与任何新窗口；生产根只读快照与旧库读回；`tool.version` 闭合；RES-01、A-1 具名授权、窗口声明；readiness 或任何阶段签署；任何 Git 写入（本件未提交）。
