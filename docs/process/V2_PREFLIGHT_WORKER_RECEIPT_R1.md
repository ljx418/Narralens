# V2 首票预检 Worker 回执 R1 — NL-011 readiness 差异核对

日期：2026-12-13（Asia/Shanghai）
作者：ClaudeCode worker（Orca Task `task_15959d00f001` / Dispatch `ctx_0fa7746e304f`）
对象：NL-011 readiness 12 条冻结 OPEN 的逐项对账；实际 renderer 身份与 H5 verdict 消费者的真实调用链定位
结论：**回执交付，不自行放行。NL-011 readiness 仍 `NOT_READY / NOT_PASS`；H5 仍 `NO-GO / NOT_RUN / unauthorized`；本回执不签 readiness、不签独立外审、不签任何运行授权。**

---

## 0. 摘要

- **基线核对**：两棵树 HEAD 与派发基线**完全一致**（文档根 `5bfd7ac…`、实施根 `fe665c3…`）。实施根 dirty 条目 467 条，与 R5 候选登记值逐位相同；文档根 dirty 计数大于 R5 登记值，差额全部来自 12-13 16:51 之后 MAIN 新增的过程/预览文档，属**文档侧新增**，不触及实施源码。
- **冻结候选字节完好**：R5 R2 候选的 5 个锚点 SHA 与 MAIN 冻结收据逐字节相同；包内 `SHA256SUMS.txt` 75/75 OK；**91 个文件输入 0 drift / 0 missing**（相对 2026-12-13T08:51:50Z 的登记值）。
- **12 条 OPEN 分类**：**已裁 2**（`OPN-R5-R2-01`、`OPN-R5-08`）、**可做源码修复 2**（`OPN-R5-07`、以及 `OPN-R5-01` 的**消费者段**）、**需授权的真实资格运行 5**（`OPN-R5-02/03/04/05/06`）、**未确定的合同 3**（`OPN-R5-01` 的身份合同段、`OPN-R5-09`、`OPN-R5-DRIFT-SRC-02/03`）。
- **两个此前未被点名的源码级断点**（调用链实证，非关键词推断）：
  1. **暴露断点** — `tool_json` 已落盘，但公共 DTO `MaterializationV1` **不含 tool 字段**（`src/contracts/wave2-types.ts:89`；`src/host/materialize/materialization-store.ts:652` 的 `toView()` 不映射 `tool_json`），因此 H5 驱动经 Host 公共读接口**根本看不到** renderer 身份。
  2. **能力断点** — 树内**已经存在**能算出真实 renderer 二进制级身份的能力（`src/host/render/native-render-checkpoints.mjs:95` 对 ffmpeg/ffprobe 的 realpath 二进制 SHA-256 + chromium headless shell 字节），但它**只被用作 checkpoint 缓存键**（`src/host/render/openfilm-render-worker.mjs:365`），**不落盘、无任何消费者**。而 H5 实际片输出的耐久收据 `PreparedPreviewReceiptV1`（`src/contracts/prepared-preview.ts:48`）**没有任何 renderer 字段**。
- **`consumer_status=ABSENT` 经真实调用链复核确认**：H5 驱动 `nl011-v2-materialize-host-driver.ts` 与判据模块 `nl011-v2-materialize-host-verdicts.ts` 中，字符串 `tool`（不分大小写）出现次数为 **0**（驱动仅 1 处无关注释，`driver:2394`）。`judgeMaterializationOutcome`（verdicts:1249）检查 7 项事实，**无一项是 renderer/tool 身份**。

---

## 1. 范围、边界与本轮实际动作

### 1.1 已做（只读定位与哈希对照）

| 动作 | 说明 |
|---|---|
| 读规则 | 两处适用 `AGENTS.md`、`docs/agent-driven-v1/parallel-plan.json`、`CLAUDE.md`、R7 readiness、`V2_EXECUTION_CHECKPOINT_R1.md`、`NL011_R5_R2_MAIN_FREEZE_AND_DISPOSITION_R1.md`、R5 R2 registry / `PINNED_INPUTS.json` / `05_OPEN_ITEMS.md` / `04_TOOL_VERSION_AND_H5_GATE.md`、`NL011_R5_R2_INDEPENDENT_REVIEW_R1.md`、R4 独审与收据 |
| 基线核对 | 两棵树 `git rev-parse HEAD`、`git status --porcelain` 计数 |
| 哈希对照 | 冻结候选 5 锚点 SHA；包内 `SHA256SUMS.txt` 全量 `sha256sum -c`；R5 `PINNED_INPUTS.json` 91 文件输入逐个重算；R4 `source-sha256.txt` 六文件 `sha256sum -c` |
| 源码定位 | 沿实际调用链读取 `proxy-renderer.ts` / `materialize-service.ts` / `materialization-store.ts` / `wave2-types.ts` / `native-render-checkpoints.mjs` / `openfilm-render-worker.mjs` / `prepared-preview.ts` / `created-preview-receipts.ts` / `nl011-v2-materialize-host-verdicts.ts` / `nl011-v2-materialize-host-driver.ts` |
| 写入 | **仅本文件** `docs/process/V2_PREFLIGHT_WORKER_RECEIPT_R1.md` |

### 1.2 未做（明令禁止项，逐条确认）

- 未改任何源码、正式状态（`00_CURRENT_STATE.json`、`project-plan.json` 等）、历史候选（R2/R3/R4/R5 候选目录与固定字节）。
- 未启动 PLAN、冻结后 PLAN、EXECUTE、Route B（20 槽 / 5 备份）、Host 写入、媒体渲染、下载、GPU、产品测试套件、mutation/replay。
- 未提交、未 push、未 reset/stash、未改任何既有 dirty 文件；实施根 467 条 dirty 与文档根既有 dirty **原样保全**。
- 未自签独立外审、未签 readiness、未放行、未替 MAIN 出具任何限定接受裁决。
- 未收到 429。

### 1.3 本回执不构成（禁止推导）

不得把「冻结候选完整性 PASS」「候选范围独审 PASS」「MAIN 冻结」「`OPN-R5-R2-01` 项目级关闭」「R4 代理 provenance 独审 PASS」推导为 NL-011 readiness、H5、NL-013、NL-014、V1 或产品全量通过。R7 §1/§8 的约束继续有效：`tool.version` 未闭合时，最终 verdict 至多 `NOT_PASS_TOOL_VERSION_OPEN`。

---

## 2. 基线核对（实际 HEAD 与 dirty 文件）

| 树 | 派发基线 | 实际 HEAD | 一致 | dirty 条目 | R5 R2 登记 | 说明 |
|---|---|---|---|---|---|---|
| 文档根 `Narralens` | `5bfd7ac68990ea59b5ecb89daeaab958ed5a17a8` | `5bfd7ac68990ea59b5ecb89daeaab958ed5a17a8` | ✅ | 286（54 M / 232 ??） | 275 | 差额为 12-13 16:51Z 之后 MAIN 新增的文档侧文件：`docs/process/V2_ACCEPTANCE_PREVIEW.html`、`V2_PREFLIGHT_WORKER_TICKET_R1.md`、`V2_NL012_INTAKE_SCOPE_REVIEW_R1.md`、`V2_EXECUTION_CHECKPOINT_R1.md`，以及 `docs/process/README.md`、`DOCUMENT_INDEX.json`、`00_CURRENT_STATE.json`、`project-plan.json`、`06_NEXT_GOAL.md`、`docs/design/`。计数为**移动值**（MAIN 仍在写文档）。 |
| 实施根 `Narralens-agents/main-integration` | `fe665c32c491d2acc526fa4f05d334e58e436841` | `fe665c32c491d2acc526fa4f05d334e58e436841` | ✅ | 467（131 M / 336 ??） | 467 | **逐位相同**；实施源码在本候选生成后**没有新增 dirty 条目**。 |

- 两棵树 HEAD 均与派发基线一致 → 派发前提成立。
- 实施根 HEAD 为 `agent-driven/main-a-integration`（R7 §2 记录）。
- **关键提醒**：两棵树都处于 dirty 状态，**HEAD 不能代表字节**；下文所有结论一律绑定**文件摘要**，不绑定 HEAD。

---

## 3. 冻结候选与已独审范围的现状（只读复核）

### 3.1 R5 R2 候选字节（MAIN 已冻结对象）

| 锚点 | MAIN 冻结收据登记 SHA | 本轮实测 SHA | 一致 |
|---|---|---|---|
| `INDEX.json` | `c5389605d273cd5bd541dd77fd6276d159411b2e3fb6aa537373b6143bf09481` | 同 | ✅ |
| `SHA256SUMS.txt` | `b3a586b5cb100e7160129f10110166c1c57e36b3a0251af8cc47291daaed1071` | 同 | ✅ |
| `01_RELATION_REGISTRY_R5.json` | `265daba35f3142830b4ed62cef95baf6966d217a3295e32840d6a0524b09eda6` | 同 | ✅ |
| `PINNED_INPUTS.json` | `ef5139706d319b3a74c53e65c9f5fff1b0001fad0db9921ac6353efcf8787ce2` | 同 | ✅ |
| `FREEZE_STATE.json` | `423e882bb54979de701acfd5f603741e2b6b0bab9f7df24f8eb7e336b305f2fc` | 同 | ✅ |

- 包内 `sha256sum -c SHA256SUMS.txt`：**75/75 OK，0 失败**（目录实有 77 个文件 = 75 + `INDEX.json` + `SHA256SUMS.txt` 自排除，与 MAIN 收据「INDEX.json 声明 75 个文件」一致）。
- **R5 源锁重算**：对 `PINNED_INPUTS.json` 的 92 条输入逐个重算 → **91 个文件输入全部匹配（0 drift / 0 missing）**；1 条为目录输入 `NS-TOOLPROV-DIR`（实施树 `docs/execution/nl-014-consolidated-acceptance/NL011_TOOL_PROVENANCE_INTEGRATION_R2/`），实测**仍为空目录（0 条目）**，与登记一致。
- 结论：**R5 R2 候选字节完好无损**，MAIN 的冻结对象仍然成立；候选内部 `FREEZE_STATE.json` 仍如实为 `NOT_FROZEN_BY_DESIGN`（按 MAIN 处置不改写）。

### 3.2 R4 已独审的代理 provenance 范围（本轮只核哈希）

`NL011_TOOL_PROVENANCE_INTEGRATION_R4/source-sha256.txt` 六项，在实施根重跑 `sha256sum -c`：**6/6 OK**。

| 文件 | SHA-256 |
|---|---|
| `src/host/materialize/materialization-store.ts` | `6a032f49c8387760eabd69e0c32758c7d1a262211dbe80466252311f118e8a32` |
| `src/host/materialize/materialize-service.ts` | `4b31ed0ae5a729a9bba8f6f47db77dff567ab2a5106c2c2b3962b4c04a440248` |
| `tests/wave2/m3/materialization-store.test.ts` | `bf16b2067e2b31060eadcd573f7d9a6abfa4fa114207f1fb2c5af3083d27a1ef` |
| `tests/wave2/m3/materialize-service.test.ts` | `164720b6f4f8e298d956f6b9f041982b982cda13638b4664c27f17d89a863d65` |
| `tests/wave2/m3/lease-and-recovery.test.ts` | `40cec26378de1b276e9b11522887d3454563c5aab8bfbfd836f92de48b19b408` |
| `tests/wave2/m4a/harness.ts` | `1c97271b74bb2d47f3ed29d0c47f1426f9c7d0e4efccdfb9d57573523bb95cae` |

R4 独审结论原文即自限于这六个文件与代理身份落盘：`PASS — BLOCKER 0 / MAJOR 0 / MINOR 0`，并明示「This PASS is bounded. It does **not** close NL-011 readiness … or H5」。R4 留存回执报告 `tsc --noEmit` exit 0 与 66/66 测试（3 个 focused 文件，exit 0）；**本轮未重跑这些测试**，只核哈希。

---

## 4. 12 条冻结 OPEN 的逐项对账

分类定义：
**已裁** = 已有 MAIN 或已完成独审的书面处置，不需要本票再产生动作；**可做源码修复** = 不需要运行授权、不需要 H5 窗口，但需要 MAIN 发行生产实现 release 后由 MAIN lane 执行；**需授权的真实资格运行** = 必须在 A-1…A-5 具名授权窗口内真实运行才可能关闭；**未确定的合同** = 缺 MAIN 的书面裁定/裁决，任何实现动作都会先于裁定而变成擅自。

| # | open_id | 分类 | 现状证据（本轮实测） | 关闭还需要什么 | owner |
|---|---|---|---|---|---|
| 1 | `OPN-R5-01` | **未确定的合同**（身份合同段）+ **可做源码修复**（消费者段） | 持久化的 `tool_json` 只证明记录行为。真实调用链复核：`tool_json` 落盘 ✅（store:459-468）→ **公共 DTO 不暴露 ✗**（`wave2-types.ts:89` 无 tool 字段；store:652 `toView()` 不映射）→ **无消费者读它 ✗**（verdicts 模块与 driver 中 `tool` 出现 0 次；`judgeMaterializationOutcome` verdicts:1249-1270 的 7 项事实无 renderer 字段）。同时，已有的二进制级身份能力（`native-render-checkpoints.mjs:95`）只作缓存键（`openfilm-render-worker.mjs:365`），不落盘；H5 实际片输出的耐久收据 `prepared-preview.ts:48` 无任何 renderer 字段 | ① MAIN 裁定「H5 的实际 renderer」指 materialize 代理的 ffmpeg，还是原生渲染器工具链（chromium + ffmpeg）——**这是合同问题**；② MAIN 裁定后在 §6 白名单内实现「持久化 + 暴露 + 消费者阻断」三段；③ 或 MAIN 出具书面限定接受裁决（决策人/范围/理由/风险/期限），否则 H5 只能是 NO-GO | MAIN + 实现 lane |
| 2 | `OPN-R5-02` | **需授权的真实资格运行** | A-1 未签发；EVID 根、PREP/DRIVER/FAKE_RUNNER/NODE_BIN 未绑定；25 条命令全部 `PLANNED_NOT_RUN`；registry `route_b_slot_contract.all_not_run=true`，20 槽 + 5 备份，包内无伪造三联 | MAIN 签发 A-1（绑定 EVID/变量）与 A-3（授权变异/复原/PLAN），按 R7 §6 `run_step` 语义执行 | MAIN（A-3） |
| 3 | `OPN-R5-03` | **需授权的真实资格运行** | CAND 与 PREP 均未生成；R7 §4.5 的 F-2 八类表仍是空表 | A-2 生成 CAND/PREP 后按 §4.5 逐类填三方路径、摘要、比较结果、差异归因 | MAIN（A-2） |
| 4 | `OPN-R5-04` | **需授权的真实资格运行** | U1/F4 谓词已登记为断言（closure matrix:10-21），基线 PLAN 与冻后 PLAN 均未运行 | 授权窗口内按 R7 §5.1/§5.5 **逐字**判据执行并留存三联 | MAIN（A-3/A-4） |
| 5 | `OPN-R5-05` | **需授权的真实资格运行** | 本候选只记录 dirty 树的只读观测，不构成 H5 窗口快照 | A-1 在具名窗口内产生新的 G-01/G-04/G-05-pre/G-06/G-07/G-08 观察 | MAIN（A-1） |
| 6 | `OPN-R5-06` | **需授权的真实资格运行**（MAIN 冻结动作） | 候选钉住的是它读过的 91 个文件的逐字节摘要；dirty 树下 HEAD 不能代表内容，整树一致性无冻结树可比对 | MAIN 冻结实施树后重算全树摘要，或登记为冻结树的逐文件比对 | MAIN |
| 7 | `OPN-R5-07` | **可做源码修复（登记级）** | **事实仍成立**：实施树 `docs/execution/nl-014-consolidated-acceptance/NL011_TOOL_PROVENANCE_INTEGRATION_R2/` 实测为**空目录（0 条目）**；`PINNED_INPUTS.json` 的 `NS-TOOLPROV-DIR` 登记 `kind=DIR, status=NO_BYTE_CONTENT, sha256=null`。注意：同名目录在**文档根**另有 8 个文件副本（含 `source-sha256.txt`、`focused.*`、`worktree-status.txt`）——**两棵树同名不同物**，不能互相顶替 | 补齐实施树该目录下的实际收据/证据，**或**撤销其作为输入的登记（后者是登记动作，与第 9 项裁定耦合） | 实现 lane（但当前实施树属 MAIN canonical 树 → 见 §6 归属说明） |
| 8 | `OPN-R5-08` | **已裁（限 R2 候选字节）** | 候选已由未参与者独审（`NL011_R5_R2_INDEPENDENT_REVIEW_R1.md`：BLOCKER=0/MAJOR=0/MINOR=0，范围内 PASS），并由 MAIN 冻结字节（§1 锚点 + 本轮复核 5 锚点全中、75/75 OK） | 无需再动作。但**独审/冻结不推导 readiness** | MAIN + 未参与者 |
| 9 | `OPN-R5-09` | **未确定的合同** | 约 60 条来源被钉住但无断言把它们作为规范判据的生产消费者（`NS-R7`…`SRC-B03`，含 `NS-TOOLPROV-TEST` 与 `NS-TOOLPROV-DIR`）。本轮实测：`NS-TOOLPROV-TEST`（`tests/wave2/m3/tool-provenance-reopen.test.ts`，SHA `77cea37f…`）**存在且字节未变**，但**该测试文件不在 R4 已独审的六文件清单内**，即「有测试、无独审、无断言绑定」 | MAIN 裁定这些来源是范围内依赖（需补断言与消费者）还是仅历史/工具输入（在本票来源角色中明确降级） | MAIN |
| 10 | `OPN-R5-R2-01` | **已裁（项目级）** | MAIN 冻结与处置收据 §2 已接受 R2 的 `(dev,ino)` 身份判定口径并关闭该项目级缺陷；本轮复核：R2 候选 `SHA256SUMS.txt` 75/75 OK、5 锚点全中；路径身份修复工具 `tools/path_identity.py` 在包内且字节被 `SHA256SUMS.txt` 覆盖 | 无需再动作。候选内部 OPEN 仅是冻结时点记录，按 MAIN 处置**不回写候选** | MAIN（已裁） |
| 11 | `OPN-R5-DRIFT-SRC-02` | **未确定的合同（事实已固定）** | `src/host/materialize/materialize-service.ts`：R7 §4 记录 `239912b8…`，当前字节 `4b31ed0a…`——**与 R5 R2 候选登记的「当前字节」一致**，且**与 R4 已独审清单一致**。即漂移**未再前进**，候选绑定的是活字节 | MAIN 裁定该漂移的归属轮次，并决定候选绑定哪一个字节 | MAIN / 对应 lane |
| 12 | `OPN-R5-DRIFT-SRC-03` | **未确定的合同（事实已固定）** | `src/host/materialize/materialization-store.ts`：R7 §4 记录 `ea4df74…`，当前字节 `6a032f49…`——同上，**未再前进**，且在 R4 已独审清单内 | 同上 | MAIN / 对应 lane |

**分类小计**：已裁 2（#8、#10）｜可做源码修复 2（#7、#1 的消费者段）｜需授权的真实资格运行 5（#2、#3、#4、#5、#6）｜未确定的合同 3（#1 身份合同段、#9、#11+#12）。

> 注：#11 与 #12 是两条独立 OPEN，本表合并成一行呈现但逐条编号列出；合计仍为 **12 条**。

---

## 5. 真实调用链定位（这是本回执的核心）

### 5.1 实际 renderer 身份：生产链四段 + 两处断点

**第一段 — 代理渲染器产出身份**

| 位置 | 内容 |
|---|---|
| `src/host/materialize/proxy-renderer.ts:71` | 结果类型：`tool: { profile_id, version, argv_is_fixed: true }` |
| `proxy-renderer.ts:384-393` | `#ffmpegVersion()`：`run("ffmpeg", ["-version"])`（**按 PATH 解析，非绝对路径**），取 `/ffmpeg version [^\s]+/u` 的首行匹配；**匹配不上时返回字面量 `"unknown"`** |
| `proxy-renderer.ts:306-310` | `return { proxy: {...}, lineage, tool: { profile_id, version: await this.#ffmpegVersion(), argv_is_fixed: true } }` — `tool` 与 `proxy` **平级**（与 R7 §8 的字段结构描述一致） |
| `proxy-renderer.ts:453-470` | `lineageDigest(entries, tool)`：把 `tool.profile_id/version` 折进 lineage 摘要（MT-03）——**身份进了 lineage 摘要，但 lineage 仍不带二进制路径/摘要** |

**第二段 — 服务层落盘**

| 位置 | 内容 |
|---|---|
| `src/host/materialize/materialize-service.ts:481` | `await this.#deps.materializations.setProxyAndTool(materializationId, rendered.proxy, rendered.tool);` — proxy 与身份**原子**同写 |
| `materialization-store.ts:459-468` | `setProxyAndTool`：校验 `profile_id.length>0 && version.length>0 && version.length<=500 && argv_is_fixed===true`，否则 `INVALID_RENDERER_TOOL_PROVENANCE`；一条 UPDATE 同时写 `proxy_json` + `tool_json` |

**第三段 — 行级门（R4 已独审范围）**

| 位置 | 内容 |
|---|---|
| `materialization-store.ts:126 / 160 / 173` | `tool_json` 列、DDL、向后兼容的 `ALTER TABLE` 迁移 |
| `materialization-store.ts:350-353` | `isComplete()`：`tool_json !== null` 是完整性的必要条件之一 |
| `materialization-store.ts:382` | `resumeOrReset()`：`ready_for_adoption` 且 `tool_json !== null` 才认 `ready` |
| `materialization-store.ts:415-419` | `withdrawUnattributedReady()`：已 ready 但 `tool_json IS NULL` 的旧行 → 原子转 `attention` + `RENDERER_TOOL_IDENTITY_UNAVAILABLE`（读路径与恢复路径都会触发） |
| `materialization-store.ts:512` | `#assertReady()`：缺 `tool_json` → `missing.push("renderer_tool_identity")` |

**第四段 — 暴露与消费（两处断点）**

| 断点 | 证据 |
|---|---|
| **断点 A：公共 DTO 不暴露** | `src/contracts/wave2-types.ts:89-110` 的 `MaterializationV1` 字段为 `native_plan / proxy / lineage / blocking_reasons / …`，**没有任何 tool 字段**；`materialization-store.ts:643`（`toRow`）**读出** `tool_json`，但 `materialization-store.ts:652-665`（`toView`）**不映射**它。`materialize-service.ts:281` 的 `read()` 返回的正是这个 DTO。→ **H5 驱动经公共读接口拿到 materialization 时，物理上不可能看到 renderer 身份。** |
| **断点 B：无任何 verdict 消费者** | H5 驱动 `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts:1966` 调用 `host.materialize.read(...)`；`:2004` 组装 `MaterializationOutcomeFacts`；`:2196` 调 `judgeMaterializationOutcome`；`:2208-2240` 汇总最终 `verdicts` 并写 `summary.json`。判据模块 `nl011-v2-materialize-host-verdicts.ts:1221-1239` 的 `MaterializationOutcomeFacts` 字段为 `job_state / materialization_state / proxy_present / lineage_count / blocking_reasons / lease_owner / occupancy_after`——**无 tool 字段**；`:1249-1270` 的 `judgeMaterializationOutcome` 检查这 7 项，**无一涉及 renderer 身份**。`:1399-1462` 的 malformed-binding control 事实同样无 tool 字段。**实测：verdicts 模块中 `tool`（不分大小写）出现 0 次；driver 中 1 次且是无关注释（`:2394`「local media tools」）。** |

### 5.2 实际 H5 所需的能力，树内已有但未接上

| 位置 | 能力 | 现状 |
|---|---|---|
| `src/host/render/native-render-checkpoints.mjs:82-109` | `nativeRuntimeIdentity(upstreamRoot)`：node 版本、平台/架构、boot_id、chromium headless shell **文件字节摘要**、**ffmpeg/ffprobe 的 realpath 二进制 SHA-256**（`:95`）、字体目录摘要、locale | **已实现、强度远高于 `ffmpeg -version` 横幅**（二进制级、路径级） |
| `src/host/render/openfilm-render-worker.mjs:365` | 唯一消费点：把 `nativeRuntimeIdentity(...)` 塞进 checkpoint 的 `identity` 对象 | **只用作 checkpoint 缓存键**（`NativeSegmentCache`），**不落盘、渲染结束即丢、无任何 verdict 读它** |
| `src/contracts/prepared-preview.ts:48-66` | `PreparedPreviewReceiptV1`（H5 轮次 `created_preview` producer 的耐久产出收据） | 字段为 `source_digest / plan_digest / rights_digest / fps / frame_count / parts[] / receipt_digest`——**没有任何 renderer 身份字段** |
| `src/host/agent-driven/created-preview-receipts.ts` | 该收据的落盘表 `created_preview_receipt` | 落盘内容同样不含 renderer 身份 |

**因此**：`tool.version` 现在的证据强度是「**代理比较件的 ffmpeg 版本横幅字符串**」；而 H5 真正要绑的是「**产出这一轮实际片子的 renderer 的精确 binary/version**」。两者**不是同一个对象**，也**不在同一条链上**。

### 5.3 R4 已独审的「代理 provenance」 vs 实际 H5 所需能力

| 维度 | R4 已独审并 PASS 的范围 | 实际 H5 所需 |
|---|---|---|
| 审查对象 | materialize **代理**（比较用 proxy）的 renderer 身份**落盘行为** | 本轮**实际片输出**的 renderer 身份 |
| 身份强度 | `ffmpeg -version` 横幅首行（`proxy-renderer.ts:387`），**无绝对路径、无二进制摘要** | 「精确 renderer binary/version」（R7 §8 / `OPN-R5-01` 原文）→ 需路径 + 二进制摘要 |
| 落盘 | ✅ `materialization.tool_json` | 需**落到本轮实际片输出的收据**上（当前 `PreparedPreviewReceiptV1` 无此字段） |
| 暴露 | ❌ `MaterializationV1` 不含 tool 字段 | 需经公共读接口可见 |
| 执行期消费 | ❌ 无 | 需「按规则阻断普通 H5 PASS」的消费者 |
| 覆盖的 renderer | 仅 materialize 代理 | materialize 代理 + 原生渲染器工具链（chromium + ffmpeg），**两个 renderer** |
| 独审覆盖 | 6 个源码/测试文件（本轮 6/6 SHA OK） | 上述全部 |
| 独审原文边界 | 「This PASS is bounded. It does not close NL-011 readiness … or H5」 | — |

**结论**：R4 的修复**保留、不重做**（V2 checkpoint 已确认其 6 文件 SHA 全中）；但它**不能**被当作 H5 的 renderer 身份能力。缺的是「精确 binary 身份」「暴露」「执行期消费者」「实际片输出侧的绑定」四件，且四件中的第一件与「哪个 renderer 算数」是同一个**未确定合同**。

### 5.4 两处源码级事实（非推断，逐行可查）

1. **`"unknown"` 可以合法通过行级门**：`proxy-renderer.ts:387` 在横幅不匹配时返回 `"unknown"`；`materialization-store.ts:461-462` 只要求 `version.length > 0`。于是「未被识别的 renderer」也能写出非空 `tool_json`，并满足 `isComplete` / `ready` 门。**当前没有任何一处拒绝 `"unknown"`。**
2. **版本横幅不绑定具体 binary**：`proxy-renderer.ts:386` 以 `"ffmpeg"`（PATH 解析）调用，无绝对路径、无 realpath、无二进制摘要。**两个不同的 ffmpeg 二进制可以给出同一条横幅**，因此「本次输出绑定到精确 renderer binary」在现有持久化格式下**不可检出**。

---

## 6. 建议白名单（建议，非放行）

### 6.1 归属与前置

- `parallel-plan.json`：`implementationRelease = NOT_RELEASED`；`current_execution_authority = docs/execution/chat-to-video-v1/PLAN.md`。
- `Narralens-agents/` 下**只有 `main-integration`**，无 lane 工作树。`main-integration` 是 AGENTS 定义的 **canonical 主 Agent（MAIN）集成树**；三条 lane 的 `allowPrefixes`（bridge / product / media）**都不覆盖** `src/host/materialize/`、`docs/execution/nl-011-queue-recovery/`、`tests/wave2/m3/`。
- 因此下列「可做源码修复」**必须由 MAIN 发行生产实现 release 后在 MAIN 树执行**；不能以 lane 身份直接改。若要下沉到 lane，只能经 `docs/parallel/lane-*/requests/` 请求。

### 6.2 白名单（按受保护状态分层）

| 文件 | 归属 | 受 protected 约束 | 建议动作 |
|---|---|---|---|
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts` | MAIN 树 | 否 | 在 `MaterializationOutcomeFacts`（:1221）与 `judgeMaterializationOutcome`（:1249）加入 renderer 身份事实与拒绝分支（OPEN_BLOCKS_PASS 极性） |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts` | MAIN 树 | 否 | `:1966` 读回后填充 tool 事实；`:2208` 的最终 `verdicts` 增加对应条目 |
| `src/host/materialize/materialization-store.ts` | MAIN 树 | 否 | `toView()`（:652）映射 tool 身份，使公共 DTO 可见 |
| `src/host/materialize/proxy-renderer.ts` | MAIN 树 | 否 | 记录 renderer 绝对路径 + 二进制摘要（复用 `native-render-checkpoints.mjs` 的 `fileDigest`/`realpathSync` 口径）；拒绝 `"unknown"` 形式的身份 |
| `src/host/render/native-render-checkpoints.mjs` + `.d.mts` | **media lane allowPrefixes**（`src/host/render/`） | 否 | 把 `nativeRuntimeIdentity` 的结果从「缓存键」提升为**可持久化的产出身份** |
| `src/host/render/openfilm-render-worker.mjs` | **media lane allowPrefixes** | 否 | 把 runtime identity 写入渲染产出/收据，使「实际片输出」侧有身份 |
| `tests/wave2/m3/`（新增用例） | MAIN 树 | 否（`tests/agent-driven/integration/` 才受保护） | 新增 §7 的负向/通过用例 |
| `src/contracts/wave2-types.ts` | MAIN | **是**（`src/contracts/`） | `MaterializationV1` 增 tool 字段 → **公共合同变更，需 MAIN 显式合同动作** |
| `src/contracts/prepared-preview.ts` | MAIN | **是** | `PreparedPreviewReceiptV1` 增 renderer 身份 → **公共合同变更** |
| `src/host/agent-driven/created-preview-receipts.ts` | MAIN | **是**（`src/host/agent-driven/`） | 收据落盘新字段 |
| `src/host/server.ts`（若读接口响应形状需改） | MAIN | **是**（protectedFiles） | 需 MAIN 显式批准 |

### 6.3 明确不在白名单内

`src/host/server.ts`、`src/host/persistent-job-store.ts`、`package.json`、`pnpm-lock.yaml`、`vitest.config.ts`、`AGENTS.md`、`CLAUDE.md` 等 protectedFiles；`src/host/agent-driven/`、`src/contracts/`、`contracts/`、`vendor/` 等 protectedPrefixes（除上表已标注需 MAIN 合同动作者）。`vendor/` 内的 OpenFilm 上游**不得改动**——`nativeRuntimeIdentity` 正是从 vendor 上游解析浏览器与工具的依赖面。

---

## 7. 最小负向 / 通过验证（建议；**本轮全部未运行**）

> 全部为**源码级、无需 Host/媒体/GPU**的用例；前提是 MAIN 发行实现 release。下表的断言刻意使用**短边界片段**，避免失败信息被截断时丢失关键片段。

### 7.1 源码级组（MAIN release 后可在 `tests/wave2/m3/` 内完成）

| ID | 类型 | 构造 | 必须成立的断言 |
|---|---|---|---|
| **P1** | 通过 | 正常 materialize 完成，renderer 可识别 | 持久化 tool 身份非空且**匹配** `^ffmpeg version \S+$`；`MaterializationV1` 公共读接口**能读到**该字段；verdict 的 renderer 身份条目 `ok === true` |
| **P2** | 通过 | 同上，但走原生渲染器路径 | 实际片输出的收据携带 renderer 身份（binary 摘要 + 路径），且可经公共接口读回 |
| **N1** | 负向 | 持久化 `tool.version = "unknown"`（横幅不匹配的 fallback） | **必须被拒绝**（行级门或 verdict 侧）。**当前实现会通过** → 这是必须新增的负向 |
| **N2** | 负向 | `tool_json IS NULL` 且行已 `ready_for_adoption` | 行被撤回到 `attention` + `RENDERER_TOOL_IDENTITY_UNAVAILABLE`（R4 已覆盖），**且 verdict 侧也必须拒绝**（当前 verdict 侧不覆盖 → 新增） |
| **N3** | 负向 | 同一 `ffmpeg version` 横幅、但二进制被替换（realpath/摘要不同） | **必须被拒绝或判为不同身份**。当前格式不可检出 → 必须先有二进制摘要才可能通过 |
| **N4** | 负向 | 预览收据缺 renderer 身份 | **必须被拒绝**（不得判为普通 PASS） |
| **N5** | 负向 | verdict 模块的 renderer 身份项缺证据 | 断言用**短边界片段**，例如 `expect(reasons.join()).toContain("renderer")`；避免断言整句长文本 |

### 7.2 需授权的真实资格运行（**不在本票范围，本轮一律 NOT_RUN**）

| 阶段 | 授权 | 产出 |
|---|---|---|
| A-1 | MAIN 具名观察授权 + `RES-01` 资源预算回执 + Orca 唯一 EVID 根与 window declaration | G-01 / G-04 / G-05-pre / G-06 / G-07 / G-08 |
| A-2 | A-1 PASS 后另发 | CAND / PREP、F-2 八类三方对账、G-05-final |
| A-3 | A-2 完成后 | PLAN-BASE、Route B 20 槽 + 5 备份（按 R7 §6 `run_step` 语义）、plan-final |
| A-4 | A-3 通过后 | 独立 freeze review、MAIN 对账、冻结 sheet、PLAN-FREEZE-POST |
| A-5 | 单独一次性 EXECUTE 授权 | 单次 E-1 |
| A-6 | 非授权，是后置门 | 最终 verdict；**`tool.version` 未闭合时只能是 `NOT_PASS_TOOL_VERSION_OPEN`** |

---

## 8. 需要 MAIN 裁定的三件事（本回执不代裁）

1. **renderer 身份合同**：「H5 的实际 renderer」指 materialize 代理的 ffmpeg，还是原生渲染器工具链（chromium headless shell + ffmpeg）？两者落盘位置、身份强度、可检出性都不同（§5.2）。**此裁定不定，§6 的白名单与 §7 的负向用例无法定稿。**
2. **`tool.version` 未闭合时的 verdict 口径**：MAIN 是否签发书面限定接受裁决（决策人/范围/理由/已知风险/期限/失效条件），还是维持 `NOT_PASS_TOOL_VERSION_OPEN`？R7 §1/§8 与 R5 `04_TOOL_VERSION_AND_H5_GATE.md` 的极性都是 `OPEN_BLOCKS_PASS`，且 `main_exception_ruling = NONE`——**任何实现动作都不得自创豁免**。
3. **来源角色与漂移归属**：`OPN-R5-09` 的约 60 条来源是范围内依赖还是历史/工具输入（含 `NS-TOOLPROV-DIR` 的空目录如何处置、`NS-TOOLPROV-TEST` 这一「有测试、无独审、无断言绑定」的来源如何归位）；以及 `OPN-R5-DRIFT-SRC-02/03` 的归属轮次与候选应绑定的字节（本轮实测：两处**均未再前进**，候选绑定的仍是活字节，且与 R4 已独审范围一致）。

---

## 9. 现状证据 SHA 汇总

### 9.1 实施根（`Narralens-agents/main-integration`，HEAD `fe665c3…`）

| 路径 | SHA-256 |
|---|---|
| `src/host/materialize/proxy-renderer.ts` | `a2fbcd84fe2c7456eb23102f9b888f8a7afd71e2e54e47a2fd52405dcd980a10` |
| `src/host/materialize/materialize-service.ts` | `4b31ed0ae5a729a9bba8f6f47db77dff567ab2a5106c2c2b3962b4c04a440248` |
| `src/host/materialize/materialization-store.ts` | `6a032f49c8387760eabd69e0c32758c7d1a262211dbe80466252311f118e8a32` |
| `src/host/materialize/comparison-identity.ts` | `87e277d1d7699e15fdfa6b622dac581b66c35326bf1d182057f03b3b31767775` |
| `src/host/materialize/derived-artifact-store.ts` | `be449c128b87fd4e03f539f064be6a685713d9e1283d646825b5b4df30203278` |
| `src/contracts/wave2-types.ts` | `969c10228729156c273c43a29762f7c127b2af9fe01c0127bc821a9e84876976` |
| `src/contracts/prepared-preview.ts` | `7da67257dd016fa4aeff34ca418642467ec0a999b91d518eda0a507ebed8c6c0` |
| `src/host/agent-driven/created-preview-receipts.ts` | `bf51dbab3b6ef6a6ae6114b79ca88d7456c51a8540b304f3868972923b5313d7` |
| `src/host/render/native-render-checkpoints.mjs` | `7bc464aebb198c79a00f8a984b786d4687aadcca2564d0864c34b557d2308c5b` |
| `src/host/render/native-render-checkpoints.d.mts` | `7d68c14b9db67c0120515d6e1fcdc1ff79fcbb6cab2e1d13ef8e2c49c345e4e1` |
| `src/host/render/openfilm-render-worker.mjs` | `3e184e644bacab6f06fbb6307a1ce6cd87e4b6f70a9d631fa79792123b94cfa7` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts` | `536ea1a2ebb6ad8167fb2d1537e4f71582500622320420089304d10f669229fa` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts` | `a4adf16ddf4c2eb4796927a6a543dcff3699e956302e3e0f1a0afbee567fd63a` |
| `tests/wave2/m3/tool-provenance-reopen.test.ts` | `77cea37f588fb22cc97b5657118de0e0108d89f9564aefee99d6263c9fc86821` |

### 9.2 文档根（`Narralens`，HEAD `5bfd7ac…`）

| 路径 | SHA-256 |
|---|---|
| `docs/execution/nl-014-consolidated-acceptance/NL011_H5_PREPARATION_READINESS_R7.md` | `ffeebed41899b30979799f997b737ec67b0be653904ab1d4de40a9d1bc2a2594` |
| `docs/execution/nl-014-consolidated-acceptance/NL011_TOOL_PROVENANCE_INTEGRATION_R4/source-sha256.txt` | `818fd6d525e20d2635dee50a265d975665a1a55d26bda75ae15d884a82dc7a0e` |
| `docs/process/NL011_R5_R2_MAIN_FREEZE_AND_DISPOSITION_R1.md` | `6e18d6222092c14bb6d6baf1bcb217e3c05440c7446af0988286264eb5cdfe8f` |
| `docs/process/NL011_R5_R2_INDEPENDENT_REVIEW_R1.md` | `1baaa9570ecd97e4a35f2009af903c6e54755049439c3862704832f613cbbef8` |
| `docs/process/V2_EXECUTION_CHECKPOINT_R1.md` | `e644aad063e99159f71f15720d4347b5bad2af25e885459d713d0e305b813290` |

### 9.3 候选包锚点（`docs/process/NL011_READINESS_CLOSURE_CANDIDATE_R5_20261213_R2/`）

| 路径 | SHA-256 |
|---|---|
| `INDEX.json` | `c5389605d273cd5bd541dd77fd6276d159411b2e3fb6aa537373b6143bf09481` |
| `SHA256SUMS.txt` | `b3a586b5cb100e7160129f10110166c1c57e36b3a0251af8cc47291daaed1071` |
| `01_RELATION_REGISTRY_R5.json` | `265daba35f3142830b4ed62cef95baf6966d217a3295e32840d6a0524b09eda6` |
| `PINNED_INPUTS.json` | `ef5139706d319b3a74c53e65c9f5fff1b0001fad0db9921ac6353efcf8787ce2` |
| `FREEZE_STATE.json` | `423e882bb54979de701acfd5f603741e2b6b0bab9f7df24f8eb7e336b305f2fc` |

---

## 10. 本回执的自我边界

- 本回执是**只读核对结果**，不是 readiness 证据、不是独立外审、不是授权、不是放行。
- 「consumer_status = ABSENT」这一结论以**调用链与调用点**为据（`toView` 不映射 → 公共 DTO 无字段 → driver 无引用 → 判据模块无字段无分支），关键词检索只作辅证。
- 「候选 91 文件输入 0 drift」是**本轮观察窗口内**的非原子快照，不等于未来窗口的结论；dirty 树下 HEAD 不代表字节。
- 所有 `NOT_RUN` 保留原样：H5、PLAN、Route B、EXECUTE、freeze、Host、媒体、下载、GPU、产品测试套件**均未运行**。
- 实施根 467 条 dirty、文档根既有 dirty **原样保全**，未做任何写入、暂存、提交或清理。
