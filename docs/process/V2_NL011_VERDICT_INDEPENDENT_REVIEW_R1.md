# NL-011 判据首票 · 未参与者独立复核 R1

日期：2026-12-13（Asia/Shanghai）
复核者：ClaudeCode worker（Orca Task `task_aa71b90c370b` / Dispatch `ctx_4d38771fcb7d`），**未参与本候选的实现**
复核对象：`docs/process/V2_NL011_VERDICT_WORKER_RECEIPT_R1.md` 所记候选
文档根：`C:\workSpace\videoWorkLine\Narralens`　代码根：`C:\workSpace\videoWorkLine\Narralens-agents\main-integration`
依据票：`docs/process/V2_NL011_VERDICT_RELEASE_R1.md`（MAIN ReleaseAssignment）、`docs/process/V2_NL011_VERDICT_REVIEW_TICKET_R1.md`

> **本复核不签 NL-011 readiness，不签 H5，不放行任何阶段。** 下面所有结论只针对「首票的拒绝接线」这一件事。

---

## 0. 结论摘要

**首票的主张成立：执行期拒绝接线是实的，且是可复核的。** 冻结候选逐位一致；回执所印逐文件 diff 经我独立反向重建，**逐字节复现了 MAIN 票钉住的两个原始 SHA**；driver 端真实路径上确有「读取 → 纯判据 → 并入 `summary.json` 的 `verdicts`/`failures` → 非零退出」；OPEN 与 REFUSED **同等阻断**；PLAN 路径与其它门**逐字节未改**；纯验证**不连接 Host**。

但复核同时发现 **1 项高严重性缺陷、3 项中严重性缺口、2 项低/记录项**，其中高严重性缺陷与中严重性 (F3)(F4) 都落在**下一票**身上：

| 编号 | 严重性 | 一句话 |
|---|---|---|
| **F1** | **高** | 原生腿的「收据自称 job」比对的是**两个不同的 job 命名空间**，在现行收据合同下**恒不可能满足**；下一票即使补齐 `renderer_identity`，原生腿**仍然到不了 BOUND**。 |
| **F2** | 中 | 新合同测试**不在仓库默认测试闸门的 include 范围内**；25 条用例只在临时 `/tmp` 配置下跑过，默认闸门实测 `No test files found`。 |
| **F3** | 中 | 本票的**实际交付物（接线）本身零自动化覆盖**：没有任何测试导入 driver，无人守护「verdict 进 summary」「非零退出」这两条。 |
| **F4** | 中 | 回执 §9.2 对下一票的「能力已在树内，缺的只是落盘通道」**低估了生产侧工作量**：`nativeRuntimeIdentity` 在非 checkpoint 路径**根本不计算**，且其返回形状**不满足**本判据要求的 `{tool, binary_path, binary_sha256}`。 |
| **F5** | 低 | 「两个具名工具」靠**子串包含**判定：单个名字同时含 `chromium` 与 `ffmpeg` 的工具项可同时满足两项要求。 |
| **F6** | 记录 | 回执 §3 的行数（+333/−1、+260/−7）与其所印 diff 实测（+332/−0、+259/−6）不符；§5.3 的 verdict 条数表述亦不精确。**字节级一致性不受影响**，属计数口径问题。 |

**F1 是必须先修的**：它不削弱任何门（**fail-closed 保持**，今天两条腿仍阻断整轮），但它会让下一票**按回执的验收标准无法通过**，并且让今天真实状态被**误标**（回执称原生腿是 OPEN，实际会是 REFUSED，且理由是误导性的「不是本轮的收据」）。下一票的作者若照 §9.2 施工，会去追一个错的靶子。

---

## 1. 冻结候选核对（任一变化即停 —— 实测全部一致，未停）

| 项 | 票面/回执钉住值 | 实测 | 一致 |
|---|---|---|---|
| 实施根 HEAD | `fe665c32c491d2acc526fa4f05d334e58e436841` | 同 | ✅ |
| 回执 `V2_NL011_VERDICT_WORKER_RECEIPT_R1.md` | `582ece3b66c3cec0d36de2cf94e4dba5335a5680a2ef066f7995a2f323324cc8` | 同 | ✅ |
| `nl011-v2-materialize-host-verdicts.ts`（终值） | `6a925a49f9bcee1821278dc06897e35d25df3a3d1c99fdb0891020c814f14612` | 同 | ✅ |
| `nl011-v2-materialize-host-driver.ts`（终值） | `3ed117d410aac67bd00fb649a892b13afac0c4a5d0fa243795d528a9a2b9a99c` | 同 | ✅ |
| `nl011-v2-renderer-identity-verdict.contract.test.ts`（终值） | `f2c4377d7236372b9f8337f565b6185aa34daf83bb75dd7a784eee407353e4dc` | 同 | ✅ |
| `nl011-v2-materialize-host-verdicts.ts`（原始，MAIN 票钉住） | `536ea1a2ebb6ad8167fb2d1537e4f71582500622320420089304d10f669229fa` | 见 §1.1 **重建复现** | ✅ |
| `nl011-v2-materialize-host-driver.ts`（原始，MAIN 票钉住） | `a4adf16ddf4c2eb4796927a6a543dcff3699e956302e3e0f1a0afbee567fd63a` | 见 §1.1 **重建复现** | ✅ |

### 1.1 回执所印 diff 的可证性（我独立重建，未采信回执自述）

这两个文件在 git 中未被跟踪，`git diff` 无基线。回执 §3.1 声称用**反向重建**还原原始字节并以 MAIN 钉住值校验。我在 `/tmp/nl011-review/`（工作区外）独立做了一遍：从回执正文**抽取**其 §10.1/§10.2 的 unified diff（不引用回执的任何中间产物），对当前终值文件 `patch -R`：

```
536ea1a2ebb6ad8167fb2d1537e4f71582500622320420089304d10f669229fa  verdicts 重建原像
a4adf16ddf4c2eb4796927a6a543dcff3699e956302e3e0f1a0afbee567fd63a  driver   重建原像
```

**两个重建原像的 SHA 与 MAIN 票钉住的原始 SHA 逐位相同。** 因此回执所印 diff 是针对**确切原始字节**的 diff，不是近似基线；§3.1 的可信度主张成立。同时这也**独立证明**了「只动了这两个文件的这几处」——因为除 diff 覆盖的 hunk 外，字节与原始完全一致。

### 1.2 写入范围与工作树保全

- 实施根 `find . -newermt "2026-12-13 22:00" -type f`（排除 `node_modules`、`.git`）结果**只有 3 个文件**：driver、verdicts、新合同测试 —— 与回执 §7 一致。
- `git status --porcelain` 条目 **467**，与回执 §7 的 467→467 一致；HEAD 未动；无 reset/stash/commit/push。
- 受保护面未被触碰：`src/contracts/wave2-types.ts`、`src/contracts/prepared-preview.ts`、`src/host/render/*`、`src/host/materialize/*`、`tests/agent-driven/integration/*` 均无本票改动（由 §1.1 的字节级 diff 与写入范围扫描共同保证）。

---

## 2. 逐项核对结果

### 2.1 实际 driver 路径（不只看 fixture）

我读的是**真实 driver 源码**，并按票面要求逐条核对：

| 核对项 | 结论 | 证据（文件:行） |
|---|---|---|
| 两条腿的**来源**与**本轮绑定**分开，且不可互证 | ✅ | `verdicts:1626` `RENDERER_IDENTITY_SOURCE={proxy:"materialization_row", native:"preview_receipt"}`；`verdicts:1754/1813/1880` 三个判据函数按来源判定，来源不符即 REFUSED |
| 代理腿**真从物化行读**，且身份与 proxy **同行** | ✅ | `driver:1290-1306`：`SELECT materialization_id, tool_json, proxy_json FROM materialization WHERE materialization_id=?`，`recorded_artifact_sha256` 取自**同行** `proxy_json.sha256`；`driver:2172` 的 `round_artifact_sha256` 取自**经 Host 公共读**的 `materialization.proxy.sha256`，判据比对二者（`verdicts:506`） |
| 原生腿**真从预览收据读**，并核对收据**自称**的 job/source/run/project | ⚠️ **部分** | `driver:1348-1364` 从 `created_preview_receipt.receipt_json` 读 `prepared_job_id`/`prepared_source_id`/`run_id`/`project_id` 并与本轮比对 —— 但「job」一项比对的是**错误命名空间**，「source」一项**未锚定本轮**。**详见 F1** |
| 缺真实身份**保持 OPEN** | ✅ | `verdicts:513-518` 缺 binary path/digest → `missing` → 状态 OPEN；`verdicts:570-573` 收据无 `renderer_identity` → `missing` → OPEN。OPEN 与 REFUSED 在 `verdicts:519-521` 走**同一条**阻断分支 |
| OPEN **与** REFUSED 都进 `summary` | ✅ | `driver:2453` `the_renderer_identity_is_bound_to_this_round: rendererIdentityVerdict.ok`（`ok=false` 两者皆然）；`driver:2458-2461` 理由并入 `failures`；`driver:2483` `summary.json` 增 `renderer_identity:{facts,verdict}` |
| OPEN **与** REFUSED 都导致**非零退出** | ✅ | `driver:2493` `const failed = Object.entries(verdicts).filter(([,v])=>!v)`；`return failed.length===0?0:1`。另：`driver:2498` 的 catch 返回 `expired?3:1`，**无 fail-open 路径**（即使 `readRendererIdentityFacts` 抛错也非零） |
| **PLAN 路径未被改动** | ✅ | PLAN/preflight 全部在 `driver:1600-1620`（`preflight()` / `judgePreflight(checks, EXECUTE)`）；§1.1 的字节级 diff 显示本票 8 个 hunk **无一落在** preflight/PLAN 区域；`verdicts` 模块只有**末尾追加**，`evaluateRound`（`verdicts:1527-1541`，15 项）**逐字节未动** |
| 其它门**未被改动** | ✅ | 同上：`evaluateRound` 的 verdict 集合、failures 集合逐字节未动；driver 新增的是**汇总层**的一个布尔与一组理由，**未增删任何既有门**（`verdicts:2444-2453` 的 `verdicts` 对象 = `round.verdicts` + 3 个 driver 级 + 1 个新增） |
| **不从横幅/缓存/计划文件/调用者布尔补值** | ✅ | 横幅（`tool_json.version`）只用于**拒绝** `"unknown"`（`verdicts:500`），从不当身份用；本票**未读取**任何渲染缓存或计划文件；driver 只把记录里的值交给判据，取不到即 `null` |

**关于「缺真实身份保持 OPEN」的实测确认（只读）**：`src/host/materialize/materialization-store.ts:460` 的 `setProxyAndTool` 写入的 `tool` 形状是 `{profile_id, version, argv_is_fixed}` —— **没有 `binary_path`、没有 `binary_sha256`**；`src/host/materialize/proxy-renderer.ts:309` 正是这个形状，`version` 来自 `:387` 的 `/ffmpeg version [^\s]+/`（兜底 `"unknown"`）。所以**代理腿今天确实是 OPEN**，不是回执的说法，是树里的事实。原生腿侧：`src/contracts/prepared-preview.ts:49-65` 的 `PreparedPreviewReceiptV1` **确无 `renderer_identity` 字段** —— 回执 §4/§5.4 对「今天两条腿都是 OPEN」的**归因是正确的**（归因错误的是 F1 所说的那条额外的 job 比对）。

### 2.2 测试覆盖与纯验证

| 核对项 | 结论 | 证据 |
|---|---|---|
| 是否覆盖**独立反例** | ✅ | 合同测试 25 条，其中 20 条为负向控制，每条**断言具体理由串**（`toContain("names no chromium")`、`toContain("not bound to this round's preview")` 等），不是只断言布尔 —— 判据若因别的原因失败，用例即失败 |
| 是否覆盖**收据错配** | ✅（覆盖面）/ ⚠️（夹具有缺陷） | 覆盖 job / run / project / prepared source 四项错配 + 「收据自称没有 run」（`:263`–`:296`）。**但夹具本身编码了错误的领域事实**，见 F1 |
| **纯验证不连接 Host** | ✅ | 测试只 `import` 纯判据模块 `nl011-v2-materialize-host-verdicts.js`；该模块的运行期 import 只有 `MEDIA_RESOURCE_KINDS`（`src/host/media-admission.ts` 的常量数组，无 I/O）、本地 `REQUIRED_PREVIEW_SLOTS` 常量，以及一个 **type-only** import。**无 DB、无 Host、无 renderer、无网络**。已实测：两次 vitest 运行均未起 Host |
| 既有独审用例未回归 | ✅ | `tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts` 实测 41/41 通过 |

---

## 3. 发现明细

### F1（高）原生腿的「收据自称 job」比对跨越了两个 job 命名空间，恒不可满足

**事实链（全部来自实施根当前源码）**：

1. `receipt.prepared_job_id` 是**created_task 的 job id**，不是 preview job id。
   - `src/host/agent-driven/created-source-publisher.ts:374`：`prepared_job_id: task.job_id`；
   - `src/host/render/preview-prepared-source.ts:567`：`prepared_job_id: binding.prepared_job_id`；
   - `src/host/agent-driven/created-preview-receipts.ts:43` 收据校验：`mapping.job_id !== receipt.prepared_job_id` 即 `changed()`，其中 `mapping` 是 `created_prepared_source` 的映射；
   - `src/host/agent-driven/created-preview-bindings.ts:45`：`attempt.job_id !== receipt.prepared_job_id` 即拒绝，`attempt` 是 created_task 的尝试。
   - 而 `created_prepared_source.job_id` 就是本轮的 task job（driver 自己在 `:1503-1504` 用 `SELECT prepared_source_id, frame_count FROM created_prepared_source WHERE job_id=?` 取的正是 `taskJobId`）。
   - 反向确认：preview job 是预览 worker **另起**的一个 job —— `src/host/agent-driven/created-preview-worker.ts:106-109` 生成 `'job_'+randomUUID()`、`kind:'render'`，写入 `created_preview_input.job_id`。
2. driver 把 `facts.job_id` 设为 **preview job id**：`driver:1287` `job_id: previewJobId ?? null`（`previewJobId` 来自 `findPreviewJob`，即 `created_preview_input.job_id`，`driver:2955-2969`）。
3. driver 把 `facts.receipt_job_id` 设为**收据自称的 prepared_job_id**：`driver:1359`。
4. 判据把两者直接比对：`verdicts:1858` `["job", facts.receipt_job_id, facts.job_id]`，`verdicts:1863-1868` 不等即 `blocking.push("the preview receipt is not this round's receipt (its job differs)")`。

**后果**：

- `receipt.prepared_job_id`（task job）**永远不等于** `created_preview_input.job_id`（preview job）→ 该项**恒为 blocking** → 原生腿**恒为 REFUSED**。
- **今天**：原生腿不是回执 §4/§5.4 所述的 OPEN，而是 REFUSED，且理由是**误导性的**「不是本轮的收据」——而它**恰恰就是**本轮的收据。回执据此写下的下一票验收标准 N5 也会误判。
- **下一票之后**：即使 §9.2 N3 把 `renderer_identity` 写进收据、原生腿的全部身份字段都对，**它仍然到不了 BOUND**，因为这条 job 断言独立于身份字段、恒失败。回执 §9.2 写的「一次真实预览后 … driver 的原生腿 BOUND」在 F1 修好之前**不可达**。
- **不削弱门**：OPEN 与 REFUSED 同等阻断（§2.1 已验），因此**没有 fail-open**。严重性来自「下一票被硬阻断 + 归因误导」，不是来自放宽。

**另一处相关弱点（同一处代码）**：「source」一项**没有锚定本轮**。`facts.prepared_source_id` 取自**被选中的那个 preview job** 的输入行（`driver:1342-1347`），不是本轮 task 自己的 prepared source。于是只要收据与自己被选中的 preview 自洽，四项断言中 source/job/run/project 都可能通过，而**未与本轮 task 的产物比对**。

**driver 里已有正确的锚点，且本票未复用**：`driver:1511-1513`（本票**未改动**的既有代码）已经这样绑定预览与本轮：

```
prepared     = created_prepared_source WHERE job_id = taskJobId    → 本轮 task 的 prepared source
previewInput = created_preview_input   WHERE job_id = previewJobId → 被选中 preview 的 prepared source
bound        = previewInput.prepared_source_id === prepared.prepared_source_id
```

**建议（属下一票，本票不改源码）**：

1. 把「job」断言改为 `receipt.prepared_job_id` 对**本轮 task job id**（`taskJobId`）；或直接删掉该断言——因为 `PreparedPreviewReceiptV1`（`src/contracts/prepared-preview.ts:49-65`）**根本没有 preview job id 字段**，收据合同下「预览 job 身份」无从自称，任何指向 preview job 的断言都不可满足。
2. 把「source」断言改为 `receipt.prepared_source_id` 对**本轮**的 `created_prepared_source.prepared_source_id WHERE job_id = taskJobId`（复用 `driver:1503-1504` 已有读取），使收据真正锚到本轮产物。
3. 合同测试夹具必须同步改正：`boundNative()` 现在把 `job_id` 与 `receipt_job_id` 都写成 `"job_preview"`（测试文件 `:90` 与 `:101`），**把同一个错误事实同时写进两侧**，所以夹具永远自洽、永远抓不到这个缺陷。改正后应让夹具体现真实的两个 job id。

### F2（中）新合同测试不在仓库默认测试闸门内

`vitest.config.ts` 的 `include` 是 `["tests/**/*.test.{ts,tsx}"]`，而新测试在 `docs/execution/nl-011-queue-recovery/` 下。实测：

```
$ vitest run --config vitest.config.ts docs/execution/nl-011-queue-recovery/nl011-v2-renderer-identity-verdict.contract.test.ts
No test files found, exiting with code 1
filter: docs/execution/nl-011-queue-recovery/nl011-v2-renderer-identity-verdict.contract.test.ts
include: tests/**/*.test.{ts,tsx}
```

回执 §6 已如实披露这一点（用了工作区外临时配置），**不是隐瞒**；路径也是 MAIN 票明令的（「只许写 … 同目录新建 …contract.test.ts」）。但后果是实在的：**这 25 条判据极性用例在仓库的常规测试闸门下不会运行**，后续任何改动若破坏极性，常规闸门抓不到。

**建议**：下一票按回执 §9 自荐的 lane 白名单（`tests/agent-driven/media/` 或 `tests/wave2/m3/`）把合同测试落进 `tests/`，或在 `vitest.config.ts` 增一条 include；无论哪种，都应让默认闸门能看到它。

### F3（中）本票的实际交付物（接线）零自动化覆盖

本票要交付的是**接线**，而合同测试只 `import` 了纯判据模块，**没有任何测试导入 driver**。回执 §5.2「消费者接线证据」是**代码阅读 + diff**，不是测试。因此以下三条目前**无人守护**：

- driver 真的在执行期调用 `judgeRendererIdentity`（`driver:2246`）；
- verdict 真的落进 `summary.json` 的 `verdicts` 与 `failures`（`driver:2453/2458-2461/2483`）；
- 非 BOUND 真的导致退出码非零（`driver:2493`）。

回执 §11 已诚实声明「本票通过只证明执行期拒绝接线是实的」，其证据是 diff + 读码；但作为**回归防线**，这三条是零覆盖。同样，测试面被 MAIN 票限定为「fixture 验证输入形状和判据极性」，因此这是**范围裁剪的后果，不是 worker 的失职** —— 但 MAIN 应当知道：首票的接线证据目前完全依赖人读 diff。

### F4（中）回执 §9.2 低估了下一票在生产侧的工作量

回执 §9.2 N1 写「该函数**已经**能算出 ffmpeg/ffprobe 的 realpath 二进制 SHA-256、chromium headless shell 字节 … 缺的是落盘通道」。我读了 `src/host/render/native-render-checkpoints.mjs:82-109`，实况是：

1. **返回形状不满足本判据的要求**。判据要 `{tool, binary_path(绝对), binary_sha256}`；`nativeRuntimeIdentity` 返回的 `tools` 是 `{ffmpeg: <sha256>, ffprobe: <sha256>}` —— **只有摘要，没有绝对路径**（`tools[name]=fileDigest(realpathSync(p))` 把 realpath 丢掉了）；而 chromium **根本不在 `tools` 里**，它落在 `browsers: {bytes_sha256, metadata_sha256}`，是**整棵浏览器安装树的聚合摘要**，不是某个具名二进制的 path+digest。判据的 `RENDERER_IDENTITY_REQUIRED_TOOLS = ["chromium","ffmpeg"]` 要求**分别具名**。
2. **它只在 checkpoint 路径上被计算**。`src/host/render/openfilm-render-worker.mjs:365` 的调用位于 `if(checkpointed){…}` 分支内；非 checkpoint 路径（`:361` `result = await renderModule.render(...)`）**根本不计算** runtime identity。

**后果**：下一票若照「能力已在树内、只差落盘」的假设施工，会同时撞上「函数要在预览渲染路径上无条件计算」与「返回形状要扩成具名的 path+digest」两件事，并把 chromium 从聚合摘要改成具名二进制身份。

**肯定的部分**：**分层是对的**。`src/host/render/native-renderer.ts:6` 经 `upstream-pin.js` 的 `renderWorkerPath` 启动 `openfilm-render-worker.mjs`，而该 worker 的上游渲染器**正是**拉起 ffmpeg 与 Chromium 的那个进程 —— 身份必须在**它内部**采集才真正对应「产生本轮片子的工具」。回执 §9.2 N2/N4 把落点定在 worker 与 `preview-prepared-source.ts`，方向正确。

### F5（低）「两个具名工具」靠子串包含判定

`verdicts:1848`：`tools.some((tool) => isText(tool?.tool) && tool.tool.toLowerCase().includes(required))`。

- 单个工具项若名字同时含 `chromium` 与 `ffmpeg`（如 `"chromium+ffmpeg"`），**一个 path + 一个 digest 即可同时满足两项要求**；判据并不要求两个**不同**的条目。
- 回执 §6.1 列的「同一工具列两次 ≠ 两个工具 → REFUSED」，实际证明的只是「两个 `ffmpeg` 条目缺 `chromium`」（测试文件 `:211-222`），**没有**证明「必须是两个不同工具」。
- 当前不构成漏洞（原生腿本就 OPEN/REFUSED，且下一票由生产侧自己写这份工具表），但下一票的工具表形状与判据的匹配口径应一并收紧：按**规范化后的具名**匹配，并要求两个**不同条目**。

### F6（记录）回执中的计数口径

- §3 写 verdicts「+333 / −1」、driver「+260 / −7」；其所印 diff 实测为 **+332 / −0** 与 **+259 / −6**（差 1 行，且各自少一个删除行，与文件末尾换行的 `\ No newline at end of file` 标记一致）。**字节级一致性已由 §1.1 独立证明**，故属计数口径，非实质不符。
- §5.3 称 `summary.json` 的 `verdicts` 含「原有 15 项与新增 1 项」；实际是 `evaluateRound` 的 15 项 + driver 级 3 项 + 新增 1 项 = **19 项**。表述不精确，无功能影响。

---

## 4. 我独立复现的命令结果

全部为**纯判据 / 静态**验证；**未启动 Host、未跑 PLAN/H5/Route B、未渲染媒体、未下载、未用 GPU、未改源码、未提交**。

| # | 命令 | 退出码 | 结果 |
|---|---|---|---|
| 1 | `vitest run --config <临时 /tmp 配置>`（纳入本票合同测试） | 0 | `Test Files 1 passed (1)` / `Tests 25 passed (25)` — **与回执一致** |
| 2 | `vitest run --config vitest.config.ts tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts` | 0 | `Tests 41 passed (41)` — **与回执一致**，既有独审用例未回归 |
| 3 | `tsc --noEmit`（仓库闸门） | 0 | 无输出 — **与回执一致** |
| 4 | `vitest run --config vitest.config.ts <本票合同测试路径>` | 1 | `No test files found` — **F2 的直接实测证据** |
| 5 | 从回执抽取 diff → `patch -R` 重建原像 → `sha256sum` | 0 | 两个重建原像 SHA **等于** MAIN 票钉住的原始 SHA — **§1.1** |
| 6 | `find . -newermt "2026-12-13 22:00"`（实施根，排除 node_modules/.git） | 0 | 命中**恰好 3 个**文件，与回执 §7 一致 |
| 7 | `git status --porcelain \| wc -l`（实施根） | 0 | **467**，与回执 §7 的 467→467 一致 |

回执 §6 表格中的 #4（对 3 个文件做定向 `tsc -p`）我未复现（需要回执自建的 `/tmp` tsconfig 工程，与本票结论无关）；#5/#6（回执自身的重建脚本与 `diff -u`）我以**独立重做**（本表 #5）替代，结论相同且更强。

---

## 5. 本次复核的边界（未运行项，逐条保留 NOT_RUN）

| 项 | 状态 |
|---|---|
| 真实 PLAN / PLAN-FREEZE-POST | **NOT_RUN**（只读判读 PLAN 代码，未执行） |
| H5 / EXECUTE / A-5 | **NOT_RUN / unauthorized** |
| Route B（20 槽 + 5 备份） | **NOT_RUN / unauthorized** |
| Host 启动（`NarralensHost`） | **NOT_RUN**（全部验证为纯函数与静态） |
| runtime freeze | **NOT_RUN** |
| 媒体渲染 / 重型渲染 | **NOT_RUN** |
| 下载 / 网络 | **NOT_RUN** |
| GPU | **NOT_RUN** |
| 产品测试套件全量 | **NOT_RUN**（只跑 1 个纯判据文件 + 1 个既有判据文件 + 1 次 `tsc --noEmit`） |
| mutation / replay | **NOT_RUN** |
| 提交 / 推送 | **NOT_RUN** |
| 429 | 未发生 |

**本次复核只写了这一个文件**：`docs/process/V2_NL011_VERDICT_INDEPENDENT_REVIEW_R1.md`。实施根**零写入**（所有重建与临时配置在 `/tmp/nl011-review/`）。

---

## 6. 下一票必须先做的事（给 MAIN 的排序建议）

1. **先修 F1**（高）：原生腿的 job/source 断言改为**本轮锚定**（复用 driver 已有的 `created_prepared_source WHERE job_id=taskJobId` 锚点），并改正合同测试夹具，使夹具**不再自洽地掩盖**该缺陷。**在此之前不要开下一票** —— 否则下一票的「原生腿 BOUND」验收标准不可达。
2. **F4 的生产侧工作量要重新估**：`nativeRuntimeIdentity` 需在预览渲染路径上**无条件**计算，并把返回形状扩成**具名的** `{tool, binary_path(绝对), binary_sha256}`（chromium 目前只是聚合树摘要，不在 `tools` 里）。回执 §9.2 的「能力已在树内」需要按实况改写。
3. **F2 / F3 纳入下一票**：合同测试落进仓库默认闸门可见的位置；并为**接线**补最小覆盖（verdict 进 `summary.verdicts`、非零退出）。
4. **F5** 在下一票的工具表形状里一并收紧（两个不同具名条目，规范化匹配）。

---

## 7. 明确不签

- 本复核**不签** NL-011 readiness，**不签** H5，**不放行**任何阶段，**不代签**任何独立外审结论。
- 本票候选（回执 `582ece3b…` 与 §3 三个终值 SHA）**未被冻结、未被推翻**：五项钉住值逐位一致，diff 字节级可证，接线属实，OPEN/REFUSED 同等阻断，PLAN 与其它门未改。
- 但**首票的通过只等于「执行期拒绝接线是实的」**；它**不**证明任何一轮真实运行里 renderer 身份已被绑定 —— 按今天树里的合同（`tool_json` 无 binary 字段、收据无 `renderer_identity` 字段）**两条腿都仍非 BOUND、整轮仍被阻断**，这是**预期状态**，不是缺陷。真实 renderer 证据生产属于下一票，且下一票必须先解决 **F1**。
- §3 的所有发现**不影响**「拒绝接线已落地」这一结论；其中 F1/F4 会**影响下一票的可行性**，请 MAIN 在签下一票前采信。

---

### 附：本次复核的证据出处（便于 MAIN 复核者抽查）

| 结论 | 出处 |
|---|---|
| 冻结候选五项一致 | `sha256sum` on 回执 + 三个候选文件；`git rev-parse HEAD` |
| diff 字节级可证 | `/tmp/nl011-review/extract.py` 抽取回执 diff → `patch -R` → `sha256sum` |
| job 命名空间错位 | `created-source-publisher.ts:374`、`preview-prepared-source.ts:567`、`created-preview-receipts.ts:43`、`created-preview-bindings.ts:45`、`created-preview-worker.ts:106-109`、`driver:1287/1359/1858`、`verdicts:1858-1868` |
| 正确的本轮锚点（未复用） | `driver:1503-1504` 与 `driver:1511-1513`（本票未改动） |
| 代理腿今天确为 OPEN | `materialization-store.ts:460`、`proxy-renderer.ts:309/387` |
| 收据确无 renderer_identity | `src/contracts/prepared-preview.ts:49-65` |
| 接线与退出路径 | `driver:1269/2242/2246/2251/2453/2458-2461/2483/2493/2498` |
| PLAN 与其它门未改 | §1.1 的字节级 diff + `driver:1600-1620`、`verdicts:1527-1541` |
| 纯验证不连 Host | 合同测试与 `verdicts` 模块的 import 面；两次 vitest 实测 |
| 默认闸门漏掉新测试 | `vitest.config.ts` include + 命令 #4 实测 |
| 下一票生产侧低估 | `native-render-checkpoints.mjs:82-109`、`openfilm-render-worker.mjs:361/365`、`native-renderer.ts:6` |
