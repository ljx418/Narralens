# NL-011 · R6 真实 E-1 后置证据只读核查（Post-run review）

- 任务：Orca Task `task_b862dfd3be20`，Dispatch `ctx_121b7e2bbf32`。
- **参与声明**：本席**参与了独审、未参与实施**。本席做过 R3 激活包独审（`ctx_7aae1944356c`）、第六窗口 A-2 实根独审（`ctx_247e89587c66`）与 R7 **F-1 独审**（`ctx_11980c63cbcb`，回执 `R7-independent-review.md` SHA `d9c9ccff7930acaacfd407cc515d80d7989d1a2e80faa078d4741a4a8c95c274`，已被本轮 `E1_RESULT_R6.F1` 绑定）。本席**未参与** A-1…A-3、PLAN-FREEZE-PRE、E-1、X-1…X-5 的任何实施、写入或签发；本件是**后置证据核查**，不是 F-1 重审。
- 复核时 HEAD `8fb36490e1721ca08c75691cb1ac602f180454b5`（＝ `E1_RESULT_R6.head` ＝ `A3_AUTH_R6.checkout_head` ＝ 本轮实跑树）。
- 受审件：`docs/process/V2_NL011_E1_RESULT_R6.json`，任务给定 SHA `316a1a5e92d9714726dcdb72a059a12b869cbaff3ed137a12af8601e4da94824`，**实测一致**。
- 只读：未跑 git status、Host、渲染、测试、网络、下载；未签任何授权；未提交；未改任何其他文件。数据库仅以 `mode=ro&immutable=1` 打开。
- **修订 R1（2026-12-15，同日）**：本件按协调者指正**只修订原报告**，补入初版遗漏的四组已跑证据（`V2_NL011_A4_RECEIPT_R6.json`、`EVID/steps/F-3{a,b,c}` 三联、`PLAN-FREEZE-POST` 三联，实测退出码均 0），并按 R7 §8 存储语义、`V2_NL011_EXECUTION_DEPENDENCIES_R1.md:50` 与 `nl011-v2-materialize-host-verdicts.ts:1708/1747/1855/1933` **复核并撤回**初版"原生腿还要版本字符串"这一**推断**，改以合同原文为准；同时补入旧库留档的实查结论。文件仍只此一件。

---

## 0. 结论（直接给）

| # | 判定对象 | 结论 |
|---|---|---|
| **一** | **R6 后置证据是否足以交 MAIN 裁定 H5** | **足以交 MAIN 裁定，但裁定只能是 `NOT_PASS_TOOL_VERSION_OPEN`，不能是普通 PASS。** 19/19 verdict 为真、双路身份 BOUND、产物齐备、关闭无差异、授权与归档 0 漂移、冻结链（F-3a/b/c + PLAN-FREEZE-POST）已跑且 exit 0；唯 `tool.version` 仍 OPEN，按 R7 §8（`:16` `:603` `:624` `:635`）OPEN 时确定 verdict 即 `NOT_PASS_TOOL_VERSION_OPEN`，除非 MAIN 另发具名、限范围的书面裁决。MAIN 自己的 `A4_RECEIPT_R6.F4` 亦写明 "tool.version OPEN, H5 NOT PASS"。 |
| **二** | **本包技术出口（`remaining_work_packages` NL-011「同候选双路工具身份与原生交付完整，H5 和关闭核对通过」）是否达成** | **未达成（修订后）。** 双路身份与原生交付已完成、关闭核对通过、**冻结与冻后复验已闭合**（初版误记为未跑）；但 **H5 只能是 NOT_PASS_TOOL_VERSION_OPEN**，且**服务故障恢复未证**、**真实旧库读回取证未做**、**样本为隔离诊断样本而非真实成片** ⇒ 三项未闭合，技术出口不能签。 |
| **三** | **PROC0 / R6 / 服务故障恢复三者中哪些未证** | **PROC0 未证且不在本包范围**（V1 遗留，DEFERRED_NOT_PASSED）；**R6 的执行面已证**（A-1→A-2→A-3→PLAN-FREEZE-PRE→E-1→X→A6→**F-3a/b/c→PLAN-FREEZE-POST** 全跑）；**服务故障恢复未证**（本轮唯一失败是**故意负例**，不是故障；路线 B 的字节复原**不得**充当服务恢复）。 |

---

## 1. 关键证据（只读复算）

### 1.0 冻结链与 A-4 回执（初版遗漏，本修订补入）

| 项 | 实测 | 判定 |
|---|---|---|
| `docs/process/V2_NL011_A4_RECEIPT_R6.json` | `stage="A-4 PASS"`、`head=8fb3649…`、`F1=d9c9ccff…`（本席 F-1）、`F2=029c9703…`（MAIN F-2）、`F3=[F-3a,F-3b,F-3c]`；**16 条 pins 逐条复算 ⇒ 0 漂移**；`F4` 六项：`exit 0, no static failures` / `signed fields and F-3c match` / `F2 roots and manifest pins unchanged` / `19/19 rows match except signed state` / `NOT_RUN, no Host or renderer evidence` / **`tool.version OPEN, H5 NOT PASS`** | ✓ MAIN 自己的冻结结论与 R7 §8 一致 |
| `F-3a`（未签 sheet 备份） | exit **0**；stdout/stderr 均 0 字节；产物 `$EVID/acceptance-inputs-unsigned.json` SHA **`ce916186…`** ＝ 冻结前 sheet 的实算摘要 ⇒ **备份与输入同字节** | ✓ |
| `F-3b`（加冻结标记） | exit **0**；只改 `source_pin.independently_frozen=true` 与 `frozen_by=d9c9ccff7930acaacfd407cc515d80d7989d1a2e80faa078d4741a4a8c95c274`（**本席 F-1 回执的 SHA**）；冻结后 sheet SHA `9458b5525bb93908943b30564c02e453aebbb52c7a0447dd7a119c4264fcc781`（＝ A4 回执钉值） | ✓ 冻结标记指向**独审回执**，未自签 |
| `F-3c`（冻后双摘要） | exit **0**；stdout 两行：未签备份 `ce916186…` 与冻结后 `9458b552…`，与盘上实算**逐字相符** | ✓ |
| `PLAN-FREEZE-POST`（冻后 PLAN） | exit **0**，stderr **0 字节**；stdout 4822 B，与 `PLAN-FREEZE-PRE` 4816 B 的**唯一差异**是两行：`source pin : … (frozen: false)` → `(frozen: true)`，以及 `FAIL [execute] the source pin is frozen…` → `ok [execute] … frozen_by=d9c9ccff…`；其余 19 行检查集合**逐字节相同**；末行仍为 `NL011_ACCEPTANCE_EXECUTE is not set: the round was NOT run. Nothing was started.` ⇒ **无 Host/渲染器子进程、无静态失败** | ✓ 冻后复验闭合（F4-1…F4-6 的可观测部分） |

> **修订说明**：初版把 F-3a/F-3b/F-3c 与 PLAN-FREEZE-POST 记为"未跑"，属**事实性遗漏**（该四组三联于 19:46 生成，早于初版成文）。初版由此得出的"冻结后复验未闭合""12 项中 04 未闭合"一并更正。

### 1.1 归档、授权、关闭

| 项 | 实测 | 判定 |
|---|---|---|
| E-1 归档 | `$EVID/E-1.driver-evidence/` 共 **20** 件，逐件复算 **size + SHA ⇒ 20/20 一致，0 漂移** | ✓ |
| 四份授权 | `A4_AUTH_R6 3e027b22…`、`A4_RECEIPT_R6 4179d6f1…`、`A5_AUTH_R6 586d481d…`、`X_AUTH_R6 615f4715…` ⇒ 逐件一致 | ✓ |
| 关闭 | `close-receipt.json`：**141** 组三联、`env_difference: []`、`exceptions: []`、`independent_manifest_rows: 155`；`original-roots.diff.txt` **0 字节**（生产根无差异）；`close-session.json` 记录原终端与 HOST_MARKER | ✓ |
| X 写集 | A5 授权的写集**先列明** `projects-tasks`、`projects-preview-workspaces`、`projects-preview-objects`、`host.sqlite.pre-personal-v1-<uuid>.sqlite`（ENV C-1），运行时四者**确实存在**（`host.sqlite.pre-personal-v1-324b7b7e-18ff-404a-9aac-973db52d084d.sqlite` 等），关闭**无例外** | ✓ |
| 浏览器前后 | `browser-after.json` 与 A5 授权 `browser` 块**逐字段相同**（revision 1228、两份可执行摘要、`browsers.bytes_sha256=40b32170…`）⇒ ENV C-5 前后无漂移 | ✓ |

### 1.2 双路身份与产物（只读 immutable 库 + 归档）

| 项 | 实测 | 判定 |
|---|---|---|
| 渲染器 | `renderer.ok=true`、**proxy 与 native 两腿均 BOUND**，19 个布尔 verdict **全为 true**（含 `the_renderer_identity_is_bound_to_this_round`） | ✓ |
| 原生工具 | `native_tools` 与库内 `created_preview_receipt.receipt_json.renderer_identity.tools` **一致**：chromium = `/home/administrator/.cache/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-linux64/chrome-headless-shell`（`670ba079…`）、ffmpeg `/usr/bin/ffmpeg`（`ed16af62…`）、ffprobe（`272f6ebc…`）—— **第四轮缺失的 Chromium 身份已在真实轮次补上** | ✓ |
| 预览产物 | 5 件 part（video 86342 B / narration 288078 B / subtitles 266 B / shot_summary 392 B / rights_quality 1767 B）**逐件 SHA 相符**；2 件本地资产相符；muxed 144384 B、90 帧、144000 采样、3 条 VTT（0–3 s，按分镜计时） | ✓ |
| 收据 | 库内 `created_preview_receipt` 一行，`receipt_digest 1fa56227…` ＝ 结果记录；`created_preview_input` 指向 `job_6e62f32e…`；该 render job `state=succeeded` | ✓ |
| 物化 | `mat_9c706124…` **ready_for_adoption**，`proxy_json`/`tool_json`/`lineage_json`（2 输入 / 300 帧）与 A6-04 所记**逐项相同**；代理身份与 T-11（`ffmpeg version 6.1.1-3ubuntu5`）相符 | ✓ |
| 资源 | A6-03：443 次采样峰值 RSS **1,056,284,672**（< 2 GiB）、ISO **629,536,214**（< 3 GiB）、Host **15 s 内关闭**、未调度 GPU、无例外 | ✓ |
| 右/媒体 | A6-04：4 个来源逐项权利闭合（`cleared`、`commercial_use=true`、来源 `generated`） | ✓ |

### 1.3 `tool.version` 的存储语义与两腿各自的要求（复核后**撤回初版的推断**）

**初版的一处推断，现予撤回**：初版写"原生腿还要版本字符串"，并给出"再来一轮 E-1 让持久化物化落有原生版本"的最小路径。**该表述是本席的推断，不是合同要求**，现按合同原文更正如下。

| 合同出处 | 原文要点 | 对本轮的直接含义 |
|---|---|---|
| **R7 §8（`:603`）** | "renderer 返回的 `tool` 与 `proxy` **平级**；**persisted materialization 不含 `tool.version`**，所以 source 和可恢复性均 OPEN。**不得改写成 `proxy.tool.version`**，也不得从本机 `ffmpeg -version` 推断已持久化版本" | `tool.version` 讲的是**持久化物化里的那个字段**；它与 `proxy` 平级 ⇒ **代理的版本不能顶替原生腿的版本**。R7 `:16`/`:624`/`:635`：`tool.version=OPEN` 阻断**无保留的** H5 PASS，OPEN 时确定 verdict 为 **`NOT_PASS_TOOL_VERSION_OPEN`**，只有 MAIN 另发具名、限范围的书面裁决才能调整 |
| **`nl011-v2-materialize-host-verdicts.ts:1708`（`ProxyRendererIdentityFacts`）** | 代理腿事实含 `recorded_profile_id`、**`recorded_version`**、`recorded_binary_path`、`recorded_binary_sha256`、`recorded_artifact_sha256` | 代理腿**有**版本字段要求，其来源是**物化行里的 `tool_json`** |
| **同文件 `:1747`（原生腿事实）** | 原生腿的 `recorded_tools: { tool; binary_path; binary_sha256 }[]` —— **只有三项，没有 version** | **原生腿的事实结构里根本没有版本字段** |
| **同文件 `:1855`（原生腿判据注释）** | "…to the EXACT identity of the tools that really produced it — the Chromium and the ffmpeg, **by absolute path and by digest, because a version banner is not an identity and two binaries may report the same banner**" | **明文**：原生腿以**绝对路径 + 摘要**为准；**版本横幅不是身份**（两个二进制可能报同一横幅），故原生腿**不要求**版本字符串 |
| **同文件 `:1933`（原生腿逐工具检查）** | 每个工具必须有**绝对路径**（否则 blocking）与**摘要**（否则 blocking）；不得是 combined tool；`RENDERER_IDENTITY_REQUIRED_TOOLS = ["chromium","ffmpeg"]`（`:1639`）各**恰一次** | 原生腿的判据集：**路径 + 摘要 + 名称集合**，**无版本项** |
| **`V2_NL011_EXECUTION_DEPENDENCIES_R1.md:50`** | "H5 **代理腿**须从同一物化记录读取 `tool_json` 与 `proxy_json`，同时核对当轮 Host 观测的产物摘要。**原生腿**须核对当轮 task 与 preview 的实际关联、预览收据所记产物摘要和**真实工具列表**" | 两腿**分列**：代理腿＝物化记录里的 `tool_json`+`proxy_json`；原生腿＝**真实工具列表**（即 path+摘要的列表），**未要求版本** |

**据此，本轮事实与合规判定**：

| 项 | 实测 | 判定 |
|---|---|---|
| 持久化物化的 `tool_json` | `{profile_id:"wave2-proxy-720p30-v1", version:"ffmpeg version 6.1.1-3ubuntu5", argv_is_fixed, binary_path:"/usr/bin/ffmpeg", binary_sha256:"ed16af62…"}` —— 这是**代理腿**的版本（与 A6-04 所记、与 T-11 采集一致） | 代理腿版本**已具**；按 R7 §8 此值**不得**改写成原生腿版本 |
| 原生腿事实 | 预览收据 `renderer_identity.tools` 三件：chromium（`/home/administrator/.cache/ms-playwright/chromium_headless_shell-1228/chrome-headless-shell-linux64/chrome-headless-shell`，`670ba079…`）、ffmpeg（`/usr/bin/ffmpeg`，`ed16af62…`）、ffprobe（`/usr/bin/ffprobe`，`272f6ebc…`）——**路径为绝对路径、摘要齐备、无版本字段** | **原生腿按其合同（path+digest+名称集合）已满足**；"原生腿缺版本"**不是**合同缺陷 |
| 原生腿其余判据 | 收据自记 job `job_6e62f32e…` ＝ 库内 render job（`succeeded`）；`prepared_job_id=job_b1191f8…`、`prepared_source_id=ps_f04f5c78…` ＝ 库内 `created_prepared_source` **唯一一行**（其 `job_id` 即 `job_b1191f8…`，该 job 为 `snapshot_publish`/`succeeded`）；身份所记产物摘要 `d214d898…` ＝ 轮次收据所记产物摘要（`media_check.identity.artifact_sha256`）；该行 `plan_sha256=b80db3d9…` ＝ 预览收据的 `plan_digest` | task↔preview 关联、产物摘要、计划摘要**三者相符** |
| **仍未闭合者** | 持久化物化**没有原生腿的版本**，原生腿也不需要它；真正 OPEN 的是"**持久化物化自身的 `tool.version` 语义**"——按 R7 §8，代理的值不可顶替原生 | ⇒ **H5 仍不能报普通 PASS**：确定 verdict 为 **`NOT_PASS_TOOL_VERSION_OPEN`**（R7 `:16`/`:635`），除非 MAIN 另发具名、限范围的书面裁决 |
| **最小执行路径（更正后）** | **不再需要"新 E-1 让持久化物化落原生版本"**（那是初版的推断，合同未要求）。合同支持的路径只有一条：**MAIN 出具具名、限范围的书面裁决**，明确接受"原生腿以 path+摘要为身份、不要求版本横幅"的处置范围与后果；若 MAIN 不接受，则需 MAIN 另行决定 schema/产品侧改动（**不属本席权限**） | ⇒ 本席**不代裁、不签授权** |

### 1.4 12 项处置的当前状态（`V2_NL011_EXECUTION_DEPENDENCIES_R1.md` ＋ `V2_NL011_CHROMIUM_REPAIR.md`）

| 后缀 | 本轮后状态 | 依据 |
|---|---|---|
| R2-01 | **闭合** | 文件身份沿用核对，75 项无漂移 |
| DRIFT-SRC-02 | **闭合** | `src/host/materialize/materialize-service.ts` 实算 `4b31ed0a…`，与 PLAN 输出所记"reviewed current identity"一致 |
| DRIFT-SRC-03 | **闭合** | `src/host/materialize/materialization-store.ts` 实算 `31c8c11c…`（`comparison-identity.ts` ＝ `87e277d1…`，同在 round-E 字节内） |
| 07 | **闭合** | 当轮 T-01…T-22 采到真实绝对路径/版本/摘要；旧 64 例未被抵扣 |
| 09 | **闭合** | R3 激活包**真被消费**（SRC-00-pre/00/01/02 与 N-GATE 在真实窗口执行，12/12 MATCH、gate PASS） |
| 06 | **闭合** | checkout **83/83** 命中（R2 时期的 81/83 已不复存在） |
| 08 | **闭合** | 新执行入口已交未参与者核对：F-1 独审 PASS（`d9c9ccff…`）＋ MAIN F-2（`029c9703…`）＋ A-2 实根独审 PASS |
| 05 | **闭合** | A-1 已运行，ENV 22 项与 T-22 齐备 |
| 03 | **闭合** | A-2 已运行，F2-01…F2-08 有实测；**F2-03 的历史回执已由 MAIN 在迁移备份中登记为只读来源**，本席复核其中 4 件实算摘要与 MAIN 登记值**逐字相符**（见 §2.5） |
| 02 | **闭合** | A-3 全部 27 步实跑（5 槽 rc=2、复原回基线、共享树前后相同） |
| 04 | **闭合**（修订） | 基线/变异/复原/PLAN-FINAL/PLAN-FREEZE-PRE 已跑；**F-3a/F-3b/F-3c 与 PLAN-FREEZE-POST 亦已跑且 exit 0**，冻后差异仅两行（frozen 标记与 frozen_by），19 行检查集合逐字节相同且仍 `NOT_RUN`、无 Host/渲染器证据（见 §1.0） |
| 01 | **部分闭合** | 真实 E-1 已跑，双腿身份（原生腿按其合同 path+摘要）与产物、拒绝路径齐备；但持久化物化 `tool.version` 语义仍 OPEN ⇒ H5 只能 `NOT_PASS_TOOL_VERSION_OPEN`，且成片为**隔离诊断样本**（见 §2） |

---

## 2. 未证事项：PROC0 / R6 / 服务故障恢复

### 2.1 R6 的执行面：**已证**（供对照）

A-1 → A-2 → A-3（27 步）→ PLAN-FREEZE-PRE → **F-3a/F-3b/F-3c** → **PLAN-FREEZE-POST** → E-1 → X-1…X-5 → A6 五份回执 全链实跑（冻结链的 exit 与证据见 §1.0）；F-1/F-2 绑定、关闭 141 三联、生产根零差异、峰值落盘。**R6 的执行链上不再有未跑的链段**（除旧库取证与真实成片内容，见 §2.4）。

### 2.2 **服务故障恢复：未证**（本轮唯一失败是故意负例）

- 库内 7 个 job 中只有 **1 个 failed**：`job_64d3d8168d3a4374ac80d0e5a56fc8f8`（materialize，`attempt=1`），`terminal_reason = "The proposal has 2 segment(s) and 1 binding(s); they must correspond one to one"`，其物化 `mat_25a2f01833df4954ba1cfc3c30296ba4` `state=stale`、`blocking_json=["UNSUPPORTED_EDIT"]`、`idempotency_key=nl011-v2-negative-binding-…` ⇒ 这是**故意的畸形绑定拒绝**（对应 verdict `the_malformed_binding_was_refused=true`），**不是服务故障**。
- `E-1.driver-evidence/timeline.jsonl` 共 34 行，**0** 处 restart/crash/recover；资源账本显示 Host 正常 15 s 内关闭 ⇒ **本轮没有发生过任何 Host 崩溃、端口失联、租约过期或物料化真实故障后的恢复**。
- **路线 B 的字节复原（M-*-3 / M-E-3 恢复实体目录、inventory 回到 `74c7ca77…`）已证，但按任务与 R7 的界限，它证明的是"文件被改回原字节"，**不是"服务故障后系统能恢复"**；**不得以路线 B 充当真实服务恢复**。
- `remaining_work_packages` 的 NL-011 范围本身写着"逐项执行 PLAN、**拒绝与恢复**"与"保留工具身份、执行期消费及**恢复验证**" ⇒ 该出口项要求的是**真实恢复验证**，本轮只覆盖了"拒绝"。

**最小执行路径（需新具名授权，不在本席权限内）**：在隔离 PREP 内做一次**真实故障注入**（例如物化进行中杀掉 Host 子进程，或让物料化租约自然过期），验收点为：① 失败 job 有可读终态与原始证据保留；② 重试 job 以 `succeeded` 收敛且**不产生第二条 stale 物化**；③ 端口/进程在窗口内收尾干净；④ 共享树与生产根零差异。**路线 B 不可替代此项**。

### 2.3 **PROC0：未证，且不在本包范围**

`docs/process/11_V1_EXECUTION_SPEC.md:35` 与 `12_PROGRESS_GAP_AND_RECOVERY_20261130.md:34-36` 记 PROC0 为 V1 遗留的通用交付程序（`run-delivery`/`check-delivery-spec`/`process-admission` 一路），当前状态 **DEFERRED_NOT_PASSED**、"不作为出片工具使用"、其 REQUEST_CHANGES 与 WIP 保留、**不签 PASS**。本包 NL-011 走的是 V2 真实 Host 与隔离候选路径，**与 PROC0 无执行关系** ⇒ **不得由本轮 E-1 的成功反推 PROC0 已可用**。

### 2.4 其余明确未证项（合同阻塞 + 最小路径）

| 项 | 合同阻塞 | 最小执行路径 |
|---|---|---|
| **H5 普通 PASS** | R7 §8：持久化物化的 `tool.version` 语义 OPEN ⇒ 阻断无保留的 H5 PASS，确定 verdict 为 `NOT_PASS_TOOL_VERSION_OPEN`；无 MAIN 具名、限范围的书面裁决不得改写。**注意**：原生腿按其合同（`verdicts.ts:1747/1855/1933`、依赖表 `:50`）只要求**绝对路径 + 摘要 + 名称集合**，**不要求版本字符串** ⇒ 不存在"原生腿缺版本"的合同缺陷 | **仅一条路径**：MAIN 出具**具名、限范围**的书面裁决，明确接受"原生腿以 path+摘要为身份、不要求版本横幅"的处置范围与后果；若 MAIN 不接受，由 MAIN 决定 schema/产品侧改动（**不属本席权限**）。**本席不签、不代裁**。（初版所列"新 E-1 让持久化物化落原生版本"一条**撤回**：合同未要求） |
| **真实旧库读回取证** | `EXECUTION_DEPENDENCIES_R1.md §真实旧库读回取证`：须在具名只读窗口取生产库一致性备份并对照迁移收据/WAL/备份数 | 另开只读窗口，用 SQLite 一致性备份取隔离样本，**不启动生产 Host**；证据只留散列与统计。本轮**未做**，见 §2.5 |
| **F2-03 历史回执** | R7 §4.2 的 7 份历史文件不在当前树 | **已闭合**：MAIN 按迁移备份与 R8 更正值独立对账，本席复核 4 件实算摘要与登记值逐字相符（§2.5） |
| **真实成片而非诊断样本** | 本轮为 90 帧、3 条分镜计时字幕（"the first diagnostic shot"…）、`status="A6 reviewed · isolated diagnostics only"`、关闭回执自述 "**No H5 verdict**" | NL-012 的 100+ 独立镜头内容包另轮验证；**不得**以诊断样本代表交付 |
| **人工初验** | NL-012 / 用户侧 | 属人验，不在本包技术出口内 |

### 2.5 旧库是否已有留档（实查）

| 问 | 实测 | 判定 |
|---|---|---|
| **F2-03 的历史回执是否已有留档** | **有。** 在迁移备份 `Narralens-migration-backups/unify-20261215/Narralens-agents/main-integration/docs/execution/nl-011-queue-recovery/round9-evidence/` 下，`h4-driver-plan-exit-capture.log` `a40ffdf3…`、`h4-frozen-inputs/post-freeze-plan.log` `1ed08814…`、`h4-frozen-inputs/controlled-execute.log` `cb8a09b4…`、`h4-frozen-inputs/MAIN_FREEZE_AND_EXECUTE_AUTHORIZATION.md` `d0e6ff3e…` —— 本席实算**与 MAIN 在 F-2 中登记的值逐字相符** | ✓ **已有只读留档**（由 MAIN 对账） |
| **真实旧库本体是否还在、本轮是否被动过** | **在，且零改动。** `$EVID/original-roots.before.txt` 共 **4833** 行，含 `~/.local/state/narralens-v1-personal-001/host.sqlite`、`narralens-v1-personal-film-001/host.sqlite`（14,258,176 B）及其 `pre-personal-v1` / `pre-research-v1` 备份、`nl010-live-*` 库等；`original-roots.after.txt` 与 `original-roots.diff.txt`（**0 字节**）证明本轮**未改一个字节** | ✓ 旧库在位且未被触碰 |
| **旧库是否已有 v2 迁移收据（即是否已被迁移留档）** | **没有。** 以只读 immutable 打开：`narralens-v1-personal-001/host.sqlite` ⇒ `migration` **0** 行、`schema_migration` **0** 行、无 `personal_template_schema_receipt`；`narralens-v1-personal-film-001/host.sqlite` ⇒ `migration` **0** 行、`schema_migration` **0** 行，仅 `personal_template_schema_receipt` **1** 行 | ⇒ **旧库未被迁移**，只作为"未改动的旧库"被观察 |
| **§真实旧库读回取证的产物在本轮是否存在** | **不存在。** EVID 内只有生产根的**范围清单**（4833 行 before/after/diff），**没有**一致性备份样本、**没有**"用候选实现跑启动校验分支→关闭再打开→对照历史收据/版本行/备份数→报告是否发生额外迁移"的记录；本轮候选的来源是**仓内 fixture**（`fixtures/d1-30s/`、其 `.hypit/runtimes/local/runtime.sqlite`），**不是**用户的真实旧库 | ⇒ **未做**（且对本轮候选不适用） |
| 本轮隔离样本自身的迁移留档 | 候选 `host.sqlite` 内：`migration` **1** 行（`mig_b4a6e9f…`，`state=reported`，含 `source_sha256_before`、目标快照与源摘要）、`migration_step` **8** 行全部 `done`、`snapshot` 3 行、`personal_template_schema_receipt` 1 行（`backup_sha256=2396ad55…` ＝ 盘上 `host.sqlite.pre-personal-v1-324b7b7e-….sqlite` 实算值 ✓）、`schema_migration` **0** 行（该样本无额外 schema 迁移） | ✓ 隔离样本自身自洽（**但它是 fixture 派生，不是旧库**） |

**结论（留档三问）**：① **历史回执（F2-03）已有只读留档**（迁移备份，摘要逐字相符）；② **旧库本体在位且本轮零改动，但未被迁移、无 v2 迁移收据**；③ **§真实旧库读回取证的产物本轮不存在**，候选是 fixture 派生 ⇒ 该取证在本轮**不适用且未做**，不得以"旧库未动"冒充"旧库已取证"。

---

## 3. 交给 MAIN 的两句话

1. **可交**：R6 后置证据（20/20 归档、4/4 授权、A4 回执 16/16 钉、F-3a/b/c 与 PLAN-FREEZE-POST 三联 exit 0、19/19 verdict、双腿 BOUND、5 件产物、141 三联关闭零差异、资源在限内、12 项中 **11 项闭合、仅 01 部分**）**足以让 MAIN 裁定 H5**，但按 R7 §8 裁定值只能是 **`NOT_PASS_TOOL_VERSION_OPEN`**（持久化物化的 `tool.version` 语义 OPEN，代理的值不得顶替原生腿；**原生腿本身按合同以 path+摘要为身份，不要求版本字符串**）。唯一路径是 **MAIN 出具具名、限范围的书面裁决**。
2. **不可签**：NL-011 的技术出口「H5 和关闭核对通过」**未达成**——H5 只能是 NOT_PASS、**服务故障恢复未证**（本轮唯一失败是故意负例；路线 B 的字节复原不得充当服务恢复）、**§真实旧库读回取证未做**（旧库在位且零改动，但未被迁移、无 v2 迁移收据；历史回执 F2-03 已在迁移备份留档且摘要相符）、PROC0 仍 DEFERRED_NOT_PASSED 且不在本包范围、样本为隔离诊断样本。本席**不签授权、不签 PASS、不放行**。
