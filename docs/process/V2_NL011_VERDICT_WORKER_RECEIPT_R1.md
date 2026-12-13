# V2 首票 worker 回执 R1 — NL-011 H5 判据首段实现

日期：2026-12-13（Asia/Shanghai）
作者：ClaudeCode worker（Orca Task `task_d6cd504d5853` / Dispatch `ctx_7dc42ba189fa`）
对象票：`docs/process/V2_NL011_VERDICT_RELEASE_R1.md`（MAIN ReleaseAssignment · NL-011 H5 判据首段实现）
实施根：`C:\workSpace\videoWorkLine\Narralens-agents\main-integration`
结论：**执行期拒绝接线已落地并通过纯判据验证。NL-011 readiness 仍 `NOT_READY / NOT_PASS`，H5 仍 `NO-GO / NOT_RUN / unauthorized`，本回执不签 readiness、不签 H5、不自行放行。**

---

## 0. 摘要

- **本票实现的是接线，不是闭合**：driver 在执行期真实读取两条 renderer 身份记录，把**纯判据**的结果并入 `summary.json` 的 `verdicts` 与 `failures`，并使其进入**实际退出路径**（任一条腿未 BOUND → 该 verdict 为 false → `failed` 非空 → exit 1）。
- **两条腿今天都是 OPEN，且这是诚实状态**：代理腿的持久化记录只有版本横幅、没有精确 binary（path/SHA 缺失 → OPEN）；原生腿的预览收据**根本没有 renderer 身份字段**（→ OPEN）。按 MAIN 中间审阅的裁决，OPEN 与 REFUSED **同样阻断整体成功**。
- **未运行任何真实资格动作**：未启动 Host、未跑 PLAN/H5/Route B/EXECUTE、未渲染媒体、未下载、未用 GPU、未提交推送。全部验证是**纯判据**与**静态**（vitest 纯函数用例 + `tsc --noEmit`）。
- **写入范围未扩**：实施根只动了本票允许的 3 个文件（2 改 1 增），其余 467 条既有 dirty/untracked 原样保全，HEAD 未动。
- **原始字节可证**：两个既有文件在 git 中**未被跟踪**，因此我用反向重建还原了原始字节，并用 MAIN 票钉住的 SHA 校验通过；**逐文件 diff 因此是针对确切原始字节的**（见 §3）。

---

## 1. 开工闸门（MAIN 票要求，不一致即停）

| 项 | MAIN 票钉住值 | 开工实测 | 一致 |
|---|---|---|---|
| 实施根 HEAD | `fe665c32c491d2acc526fa4f05d334e58e436841` | `fe665c32c491d2acc526fa4f05d334e58e436841` | ✅ |
| `nl011-v2-materialize-host-driver.ts`（原始） | `a4adf16ddf4c2eb4796927a6a543dcff3699e956302e3e0f1a0afbee567fd63a` | 同 | ✅ |
| `nl011-v2-materialize-host-verdicts.ts`（原始） | `536ea1a2ebb6ad8167fb2d1537e4f71582500622320420089304d10f669229fa` | 同 | ✅ |

- 适用规则已读：实施根 `AGENTS.md`、文档根 `AGENTS.md`、`CLAUDE.md`、`docs/agent-driven-v1/parallel-plan.json`（`implementationRelease = NOT_RELEASED`）。
- 既有 dirty/untracked 工作**全部保留**：开工 467 条，收工 467 条（§7）。

---

## 2. 架构裁决的落地方式（MAIN 票第 2 段）

MAIN 的裁决是「按实际产物区分代理与原生 renderer，两者不可互证」。本票把它落成**三条可判定的规则**，全部写在纯判据里：

| 裁决 | 落地 |
|---|---|
| 代理 materialize 证据绑定对应 proxy | 代理身份只从**物化行**读（`materialization.tool_json` + 同行的 `proxy_json`）；判据要求身份记录的 proxy 摘要 == 本轮经 Host 公共读看到的 proxy 摘要 |
| 实际 H5 原生 preview 证据绑定对应预览产物、job/source 与产生它的真实 Chromium/ffmpeg 的精确身份 | 原生身份只从**预览收据**读；判据要求收据**自身**声明的 job / prepared source / run / project 与本轮一致，且收据点名的工具里**必须有名为 chromium 与名为 ffmpeg 的两个**，各自带绝对路径与 SHA-256 |
| 两者不可互证 | 每条腿记录自己的 `identity_source`（`materialization_row` / `preview_receipt`）；来源不是本腿允许的那个 → REFUSED |
| R4 保留，只作为代理落盘证据 | R4 的六文件与 `tool_json` 原子落盘**未改一行**；本票只在其之外补上「读了它、按规则用它的消费者」 |
| 不签例外，OPEN_BLOCKS_PASS | 判据里**没有任何例外路径**；`main_exception_ruling = NONE` 的口径被继承；OPEN 与 REFUSED 一样阻断 |

---

## 3. 逐文件 SHA（原始 → 最终）

| 文件 | 原始 SHA | 最终 SHA | 变化 |
|---|---|---|---|
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts` | `536ea1a2ebb6ad8167fb2d1537e4f71582500622320420089304d10f669229fa` | `6a925a49f9bcee1821278dc06897e35d25df3a3d1c99fdb0891020c814f14612` | 改（+333 / −1） |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts` | `a4adf16ddf4c2eb4796927a6a543dcff3699e956302e3e0f1a0afbee567fd63a` | `3ed117d410aac67bd00fb649a892b13afac0c4a5d0fa243795d528a9a2b9a99c` | 改（+260 / −7） |
| `docs/execution/nl-011-queue-recovery/nl011-v2-renderer-identity-verdict.contract.test.ts` | （不存在，新建） | `f2c4377d7236372b9f8337f565b6185aa34daf83bb75dd7a784eee407353e4dc` | 增（336 行） |
| 文档根 `docs/process/V2_NL011_VERDICT_WORKER_RECEIPT_R1.md` | （不存在，新建） | （本文件，自摘要 SHA） | 增 |

### 3.1 diff 为何可信（这两个文件在 git 中未被跟踪）

`docs/execution/nl-011-queue-recovery/` 整个目录在实施根是 **untracked**（`git status` 显示 `??`），所以 `git diff` 无基线。为使逐文件 diff 可证，我做了**反向重建**：把本票的全部改动逆向还原，得到原始字节，再用 MAIN 票钉住的 SHA 校验：

```
verdicts.orig.ts  536ea1a2ebb6ad8167fb2d1537e4f71582500622320420089304d10f669229fa   ← 与 MAIN 票钉住值一致
driver.orig.ts    a4adf16ddf4c2eb4796927a6a543dcff3699e956302e3e0f1a0afbee567fd63a   ← 与 MAIN 票钉住值一致
```

**重建出的字节哈希等于 MAIN 票钉住的原始 SHA**，因此 §8 的 unified diff 是针对**确切原始字节**的 diff，而不是近似基线。重建脚本与前像放在 `/tmp/nl011-verdict-diff/`（工作区外，未写入仓库）。

---

## 4. 消费边界的设计：OPEN 与 REFUSED 的分界

MAIN 中间审阅要求「缺真实证据保持 OPEN」。本票把两态做成了**两类理由桶**，并明确二者都阻断：

| 状态 | 含义 | 举例 | 是否阻断 |
|---|---|---|---|
| `REFUSED` | **观察到了**证据，但证据不可用或自相矛盾 | 版本是字面量 `"unknown"`；身份来自另一条腿的来源；读取失败；身份绑定的不是本轮产物；收据自称的 job/run/project 与本轮不符；工具列表有但缺 chromium 或缺 ffmpeg；工具没有绝对路径或没有摘要 | **是** |
| `OPEN` | 能定这件事的**证据还不存在**（缺合同） | 物化行的 `tool_json` 没有 binary path/SHA；预览收据根本没有 renderer 身份字段 | **是** |

关键点：`OPEN` **不是**更软的成功。它与 `REFUSED` 一样使 `the_renderer_identity_is_bound_to_this_round=false`，一样进 `failed`，一样让退出码为 1。区别只在**归因**：OPEN 说「合同缺失」，REFUSED 说「证据不对」。

---

## 5. 消费者接线证据（driver 端真实调用链）

### 5.1 判据侧（纯函数，`nl011-v2-materialize-host-verdicts.ts`）

| 行 | 内容 |
|---|---|
| 1626 | `RENDERER_IDENTITY_SOURCE = { proxy: "materialization_row", native: "preview_receipt" }` — 两条腿各自唯一允许的来源 |
| 1640 | `RENDERER_IDENTITY_REQUIRED_TOOLS = ["chromium", "ffmpeg"]` — 原生必须具名的两个工具 |
| 1661 / 1683 | `ProxyRendererIdentityFacts` / `NativeRendererIdentityFacts` — 事实形状（全部 `readonly`） |
| 1754 | `judgeProxyRendererIdentity(facts)` |
| 1813 | `judgeNativeRendererIdentity(facts)` |
| 1880 | `judgeRendererIdentity({proxy, native})` — 合成为一轮的状态；只有两条腿都 BOUND 才 `ok` |

### 5.2 driver 侧（`nl011-v2-materialize-host-driver.ts`）

| 行 | 内容 |
|---|---|
| 134 | 从判据模块引入 `judgeRendererIdentity`；同时引入 `RENDERER_IDENTITY_SOURCE` 与两个事实类型 |
| 1269 | `readRendererIdentityFacts(...)` — 只读打开 `inputs.shared_db`，从**两条真实记录**读事实 |
| ~1290 | 代理腿：`SELECT materialization_id, tool_json, proxy_json FROM materialization WHERE materialization_id=?`；读 `profile_id` / `version` / `binary_path` / `binary_sha256` / 同行 `proxy_json.sha256` |
| ~1310 | 原生腿：本轮 run 取自 `created_task_input.run_id`（本轮自己的任务行）；`created_preview_input` → `created_preview_receipt.receipt_json`；读收据**自身**的 `prepared_job_id` / `prepared_source_id` / `run_id` / `project_id` 与 `parts[preview].sha256` |
| 2242 | `const rendererIdentityFacts = readRendererIdentityFacts(inputs.shared_db, materializeLeg?.materialization_id, previewJobId, roundProxySha256, taskJobId, projectA?.project_id ?? null)` |
| 2246 | `const rendererIdentityVerdict = judgeRendererIdentity(rendererIdentityFacts)` — **实际 driver 端结果汇总调用纯判据** |
| 2251 | 证据落盘 `<EVIDENCE>/renderer-identity.json`（facts + verdict） |
| 2453 | `the_renderer_identity_is_bound_to_this_round: rendererIdentityVerdict.ok` — 并入 `verdicts` |
| 2458–2461 | `failures` 合并 `rendererIdentityVerdict.reasons`，并以 `renderer-identity: <reason>` 前缀命名 |
| 2483 | `summary.json` 增加 `renderer_identity: { facts, verdict }` |
| 2444+ / 退出路径 | `const failed = Object.entries(verdicts).filter(([, value]) => !value)`；`return failed.length === 0 ? 0 : 1` — **未 BOUND 即 exit 1** |

### 5.3 没有被改动的门与行为（按票要求「保持其它门和 PLAN 行为」）

- `evaluateRound()` **未改一行**：它的 verdict 集合、failures 集合与既有测试 `tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts` 完全不受影响（该文件在受保护前缀下，本票不得改）。
- 新 verdict 是在 driver 的**结果汇总层**并入的，因此 `summary.json` 的 `verdicts` 同时含原有 15 项与新增 1 项。
- PLAN 路径（`judgePreflight` / preflight checks）**未触碰**：renderer identity 不进入 PLAN 判据，PLAN 行为逐字不变。
- 未新增任何门、未删任何门、未改任何既有 verdict 的语义。

### 5.4 真实来源与「不补值」

driver 只从记录里取值，取不到就是 `null`：

| 字段 | 来源 | 今天的真实状态 |
|---|---|---|
| 代理 `recorded_version` | `materialization.tool_json` → `.version` | 有（横幅，如 `ffmpeg version 6.0`） |
| 代理 `recorded_binary_path` / `recorded_binary_sha256` | `materialization.tool_json` → `.binary_path` / `.binary_sha256` | **无此字段** → null → OPEN |
| 代理 `recorded_artifact_sha256` | 同行 `proxy_json` → `.sha256` | 有 |
| 代理 `round_artifact_sha256` | 本轮经 Host 公共读 `materialization.proxy.sha256` | 有 |
| 原生 `receipt_job_id` / `receipt_source_id` / `receipt_run_id` / `receipt_project_id` | `created_preview_receipt.receipt_json` 的**自身字段** | 有 |
| 原生 `round_run_id` | `created_task_input.run_id`（本轮任务行） | 有 |
| 原生 `round_artifact_sha256` | 收据 `parts[slot=preview].sha256` | 有 |
| 原生 `recorded_tools` / `recorded_artifact_sha256` | 收据 `renderer_identity` 字段 | **收据无此字段** → 空 → OPEN |

**没有**从版本横幅、渲染缓存、计划文件或调用者给的通过布尔值补任何一格：横幅只被当作「一个非 unknown 的版本」用于**拒绝**判断，从不被当作 binary 身份使用；缓存与计划文件在本票中根本没有被读取。

---

## 6. 命令结果（全部为纯判据 / 静态验证，无 Host）

> 说明：仓库 `vitest.config.ts` 的 `include` 是 `tests/**`，新测试文件按 MAIN 票要求放在 `docs/execution/nl-011-queue-recovery/`，因此用一份**工作区外**的临时配置（`/tmp/nl011-verdict-vitest.config.ts`）把它纳入；未改仓库任何配置。

| # | 命令 | 退出码 | 结果 |
|---|---|---|---|
| 1 | `./node_modules/.bin/vitest run --config /tmp/nl011-verdict-vitest.config.ts` | 0 | `Test Files 1 passed (1)` / `Tests 25 passed (25)` |
| 2 | `./node_modules/.bin/vitest run --config vitest.config.ts tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts` | 0 | `Test Files 1 passed (1)` / `Tests 41 passed (41)`（既有独审用例未回归） |
| 3 | `./node_modules/.bin/tsc --noEmit`（仓库闸门） | 0 | 无输出 |
| 4 | `./node_modules/.bin/tsc -p /tmp/nl011-verdict-diff/tsconfig.check.json`（对本票 3 个文件做定向类型检查） | 0 | 无输出 |
| 5 | `python3 /tmp/nl011-verdict-diff/reconstruct.py`（原始字节反向重建 + SHA 校验） | 0 | 两个重建文件 SHA **等于** MAIN 票钉住值 |
| 6 | `diff -u` 对重建原像与最终文件 | 1（有差异，符合预期） | verdicts +333/−1；driver +260/−7 |

### 6.1 命令 1 的用例清单（25 条，逐条对应一条规则）

| 用例 | 覆盖的失败模式 |
|---|---|
| 两条腿都具名且绑定 → 唯一可通过形状 | 正向 |
| **横幅 + proxy 摘要不是身份**：缺精确 binary path/SHA → **OPEN**（MAIN 中间审阅第 1 条） | OPEN |
| 物化行没有身份 → OPEN | OPEN |
| 版本是 `"unknown"` → REFUSED | REFUSED |
| 版本是空串 → 视作缺失 → OPEN | OPEN |
| 版本根本不是字符串 → 视作缺失 → OPEN（**首轮运行真的抓到过一个 TypeError**，见 §6.2） | OPEN |
| 身份不绑定本轮 proxy → REFUSED | REFUSED |
| 代理身份来自预览收据 → REFUSED（不可互证） | REFUSED |
| 读取失败 → REFUSED | REFUSED |
| 原生收据没有身份 → OPEN，且 OPEN 阻断整轮 | OPEN |
| **非空工具列表但缺 chromium → REFUSED**（MAIN 中间审阅第 2 条） | REFUSED |
| **非空工具列表但缺 ffmpeg → REFUSED**（同上） | REFUSED |
| **同一工具列两次 ≠ 两个工具 → REFUSED**（同上） | REFUSED |
| 工具只有命令名没有绝对路径 → REFUSED | REFUSED |
| 工具没有摘要 → REFUSED | REFUSED |
| 身份不绑定本轮 preview → REFUSED | REFUSED |
| 原生身份来自物化行 → REFUSED（不可互证） | REFUSED |
| **收据自称的 job 不是本轮的 → REFUSED**（MAIN 中间审阅第 3 条） | REFUSED |
| **收据自称的 run 不是本轮的 → REFUSED**（同上） | REFUSED |
| **收据自称的 project 不是本轮的 → REFUSED**（同上） | REFUSED |
| **收据自称的 prepared source 不是本轮的 → REFUSED**（同上） | REFUSED |
| 收据自称没有 run → REFUSED（无名的声明不是匹配） | REFUSED |
| 代理身份不能满足原生腿 → REFUSED（不可互证） | REFUSED |
| REFUSED 优先于 OPEN（整轮状态取更差者） | 极性 |
| 两条腿都 OPEN（今天的真实状态）→ 仍阻断整轮 | 极性 |

### 6.2 首轮运行的负向控制抓到的真实缺陷（已修）

第一次运行（15 条用例）时，`a value that is not a string at all is a missing identity` **失败**，报 `TypeError: Cannot read properties of undefined (reading 'trim')`：判据里 `recorded_version.trim()` 在运行期收到 `undefined` 时会抛异常，而不是给出拒绝——一个畸形观察会把「拒绝」变成「崩溃」，崩溃不是判据。已修：所有字段先过形状检查（`isText`），形状不对即视作缺失；`recorded_tools` 亦先过 `Array.isArray`。修复后 25 条全绿。

这是本票的负向控制真正起了作用的一次记录，不是设计说明。

---

## 7. 写入范围核对

| 允许写入 | 是否写入 |
|---|---|
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts` | 是（改） |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts` | 是（改） |
| `docs/execution/nl-011-queue-recovery/nl011-v2-renderer-identity-verdict.contract.test.ts` | 是（新建） |
| 文档根 `docs/process/V2_NL011_VERDICT_WORKER_RECEIPT_R1.md` | 是（新建，本文件） |

实施根在本票期间被修改的文件（`find -newermt` 全量扫描，排除 `node_modules` 与 `.git`）**只有上述 3 个**：

```
./docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts
./docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts
./docs/execution/nl-011-queue-recovery/nl011-v2-renderer-identity-verdict.contract.test.ts
```

**未触碰**（票明令不得动）：受保护 DTO（`src/contracts/wave2-types.ts`、`src/contracts/prepared-preview.ts`）、DB schema、renderer 实现（`src/host/render/*`、`src/host/materialize/*`）、既有冻结回执、历史候选、任何 `tests/agent-driven/integration/` 下的文件。

实施根状态：HEAD 仍 `fe665c32…`；`git status --porcelain` 条目 **467 → 467**（新增的测试文件落在本来就未跟踪的目录内，故条目数不变）；未 reset / stash / commit / push。

---

## 8. 未运行项（逐条保留 NOT_RUN）

| 项 | 状态 |
|---|---|
| 真实 PLAN / PLAN-FREEZE-POST | **NOT_RUN**（未触碰 PLAN 路径） |
| H5 / EXECUTE / A-5 | **NOT_RUN / unauthorized** |
| Route B（20 槽 + 5 备份） | **NOT_RUN / unauthorized** |
| Host 启动（`NarralensHost`） | **NOT_RUN**（本票所有验证均为纯函数与静态） |
| runtime freeze | **NOT_RUN** |
| 媒体渲染 / 重型渲染 | **NOT_RUN** |
| 下载 / 网络 | **NOT_RUN** |
| GPU | **NOT_RUN** |
| 产品测试套件全量 | **NOT_RUN**（只跑了 1 个纯判据文件 + 1 个既有判据文件） |
| mutation / replay | **NOT_RUN** |
| 提交 / 推送 | **NOT_RUN** |
| 429 | 未发生 |

**执行期证据状态**：本票**没有产生**任何执行期闭合证据。§6 的 25 条用例是**合同测试**，证明的是规则会拒绝什么、极性对不对；它**不**证明任何一轮真实运行里 renderer 身份已被绑定。下一票把生产侧合同补上之前，两条腿都仍是 OPEN。

---

## 9. 给 MAIN 下一票：原生与代理的最小源码合同及写入范围

> 以下是**建议**，不是放行；每一项都需要 MAIN 另行签票。

### 9.1 代理腿（materialize 的 proxy）

**缺的合同**：物化行持久化的 renderer 身份要能回答「**哪个**二进制渲染了这个 proxy」，而不只是「ffmpeg 自称版本几」。

最小合同（两处）：

| # | 写入位置 | 改什么 | 为什么必须 |
|---|---|---|---|
| P1 | `src/host/materialize/proxy-renderer.ts`（`<ProxyRenderer>` 结果的 `tool` 字段） | 在 `tool` 里增加 `binary_path`（**realpath 后的绝对路径**）与 `binary_sha256`（该二进制文件的 SHA-256） | 横幅不能定位二进制；两个不同二进制可以报同一横幅 |
| P2 | `src/host/materialize/materialization-store.ts`（`setProxyAndTool` 的入参与写入） | 把 `binary_path` / `binary_sha256` 一并**原子**写入 `tool_json`；校验里要求 path 为绝对路径、digest 为 64 位十六进制 | 身份必须与 proxy 同一次写入落盘，否则又出现「身份属于另一个产物」 |
| P3 | `src/contracts/wave2-types.ts`（`MaterializationV1`）——**受保护 DTO** | **可选**：若希望外部消费者经公共读接口看到身份，需增 `tool` 字段 | 本票在 driver 内直读物化行以避开改受保护 DTO；长期应由公共 DTO 承担 |

代理腿的写入范围建议：`src/host/materialize/proxy-renderer.ts`、`src/host/materialize/materialization-store.ts`、（可选）`src/contracts/wave2-types.ts` + `src/host/server.ts`（若公共读响应形状随之变化）。测试建议落在 `tests/wave2/m3/`（**不**在受保护的 `tests/agent-driven/integration/` 下）。

**验收（下一票的最小负向/通过用例）**：通过——正常 materialize 后 `tool_json.binary_path` 为绝对路径且 `binary_sha256` 为 64 位十六进制，driver 的代理腿 BOUND；负向 N1——`binary_path`/`binary_sha256` 缺失 → 代理腿 OPEN 且整轮阻断；负向 N2——`version` 为 `"unknown"` → 代理腿 REFUSED；负向 N3——同一横幅但二进制被替换（path/digest 不同）→ 身份与本轮产物不匹配 → REFUSED。

### 9.2 原生腿（created_preview 的实际片）

**缺的合同**：预览收据要记录**产生这一轮片子**的 renderer 的精确身份，并把收据自身与本轮绑定。

最小合同（三处）：

| # | 写入位置 | 改什么 | 为什么必须 |
|---|---|---|---|
| N1 | `src/host/render/native-render-checkpoints.mjs`（`nativeRuntimeIdentity`，第 82–109 行） | 该函数**已经**能算出 ffmpeg/ffprobe 的 realpath 二进制 SHA-256、chromium headless shell 字节、node 版本、字体目录摘要——但它目前**只被当作 checkpoint 缓存键**（`openfilm-render-worker.mjs:365`）。需要把它变成**可持久化的产出身份** | 能力已在树内，缺的是落盘通道 |
| N2 | `src/host/render/openfilm-render-worker.mjs` | 把 runtime identity 随渲染产出带出（与产物同一次写入），至少含 `tools[]`：`{ tool, binary_path(绝对), binary_sha256 }`，且 `tool` 必须能分别指认 chromium 与 ffmpeg | 判据要求**具名**的两个工具；只给一个笼统的「renderer」不够 |
| N3 | `src/contracts/prepared-preview.ts`（`PreparedPreviewReceiptV1`）——**受保护 DTO** + `src/host/agent-driven/created-preview-receipts.ts`（`created_preview_receipt` 表）——**受保护前缀** | 收据增 `renderer_identity`：`{ artifact_sha256, tools: [{tool, binary_path, binary_sha256}] }`，并随 `receipt_digest` 一起被覆盖 | 收据是这一轮实际片子的耐久记录；身份必须与收据同一次写入、同一个 digest 覆盖，否则身份可以脱离产物 |
| N4 | `src/host/render/preview-prepared-source.ts`（`PreparedPreviewService.#run` 构造收据处，约 560–575 行） | 把 N2 带出的身份写进收据 | 收据的生产点 |

原生腿的写入范围建议：`src/host/render/native-render-checkpoints.mjs` + `.d.mts`、`src/host/render/openfilm-render-worker.mjs`、`src/host/render/preview-prepared-source.ts`（以上在 media lane 的 `src/host/render/` 白名单内），以及**受保护的** `src/contracts/prepared-preview.ts`、`src/host/agent-driven/created-preview-receipts.ts`（需 MAIN 合同动作）。测试建议落在 `tests/agent-driven/media/`（media lane 白名单内）。

**验收（下一票的最小负向/通过用例）**：通过——一次真实预览后，收据带 `renderer_identity`，其中有名为 chromium 与名为 ffmpeg 的两个工具、各带绝对路径与 SHA-256，且 `artifact_sha256` 等于收据 `parts[preview].sha256`；driver 的原生腿 BOUND；负向 N4——收据缺 `renderer_identity` → 原生腿 OPEN 且整轮阻断；负向 N5——收据自称的 `run_id`/`project_id`/`prepared_job_id`/`prepared_source_id` 与本轮不符 → REFUSED；负向 N6——工具列表非空但缺 chromium 或缺 ffmpeg → REFUSED；负向 N7——工具只有命令名没有绝对路径 → REFUSED。

### 9.3 下一票**不应**做的事

- 不应改本票的两个判据函数与 driver 接线：它们是**接收方**，合同补齐后应当从 OPEN 变 BOUND，而不是为了让轮次变绿去放宽规则。
- 不应引入任何例外路径：`main_exception_ruling = NONE`，判据里没有也不该有。
- 不应把代理身份与原生身份互相顶替：两条腿的来源是分开的。
- 不应把 banner、缓存或计划文件当作身份来源。

---

## 10. 逐文件 diff（针对经 SHA 校验的确切原始字节）

见 §10.1 与 §10.2。两个 diff 由 `diff -u <重建原像> <最终文件>` 生成；重建原像的 SHA 见 §3.1，与 MAIN 票钉住的原始 SHA 逐位相同。

### 10.1 `nl011-v2-materialize-host-verdicts.ts`

```diff
--- verdicts.orig.ts	2026-12-13 22:54:55.375492602 +0800
+++ /mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration/docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts	2026-12-13 22:51:35.870586500 +0800
@@ -1560,3 +1560,335 @@
   for (const reason of input.cleanup.reasons) failures.push(`cleanup: ${reason}`);
   return { verdicts, failures };
 }
+
+/* ===========================================================================
+ * The renderer identity of the round.
+ *
+ * The round produces artifacts with TWO different renderers, and they are two
+ * different things:
+ *
+ *   - the PROXY: the comparison proxy the materialize leg renders with ffmpeg,
+ *     and the identity that was persisted with it;
+ *   - the NATIVE PREVIEW: the film the Host's own preview worker renders, with
+ *     the Chromium and the ffmpeg that really produced it.
+ *
+ * They are not interchangeable. A proxy's identity says nothing about the
+ * renderer that made the film, and the film's identity says nothing about the
+ * proxy, so neither leg may be satisfied by the other's record: the two legs
+ * are read from two different sources and the criteria refuse a leg whose
+ * identity came from the other leg's source.
+ *
+ * The polarity is OPEN_BLOCKS_PASS. A leg that cannot name the renderer that
+ * produced its artifact is not a leg that may pass, and the round's overall
+ * success is blocked by it. There is no exception path here and none may be
+ * added: a ruling that wants a different verdict needs a new ticket and a new
+ * version of this module, exactly like the static evaluator of the R5
+ * candidate, which is not a consumer either.
+ *
+ * Two statuses, and the difference between them matters:
+ *
+ *   REFUSED — something was observed and it is unusable: it names an unknown
+ *             version, it names no exact binary where one was recorded, it is
+ *             not bound to this round's artifact, it was read from the other
+ *             leg's source, or the read itself failed.
+ *   OPEN    — the evidence that would settle the leg DOES NOT EXIST YET. A
+ *             version banner is not an identity: without the exact binary
+ *             path and digest there is nothing to bind the artifact to, and
+ *             the records that carry an identity today cannot carry one. A
+ *             prepared preview's receipt has no renderer identity field at
+ *             all, and a materialization's tool record has no binary path
+ *             and no binary digest. Both are missing contracts, and they are
+ *             named as such rather than dressed up as a defect.
+ *
+ * BOTH statuses block the round. OPEN is not a softer refusal: it says that the
+ * evidence is absent, and a round whose renderer is unnamed is not a green
+ * round either way.
+ *
+ * Nothing here fills a missing field from a version banner, a cache, a plan
+ * file, or a boolean the caller supplied. A field without a real source
+ * arrives here as null and stays OPEN.
+ * ========================================================================= */
+
+/** The two legs of the round's renderer identity. */
+export type RendererIdentityLeg = "proxy" | "native";
+
+export const RENDERER_IDENTITY_LEGS: readonly RendererIdentityLeg[] = ["proxy", "native"];
+
+/**
+ * Where a leg's identity may be read from.
+ *
+ * The two values are the ONLY sources each leg accepts. The proxy's identity
+ * lives in the materialization row that also carries the proxy; the native
+ * preview's identity has to live in the preview's own receipt. A leg that was
+ * read from the other leg's source is refused, because that is exactly the
+ * cross-corroboration this rule forbids.
+ */
+export const RENDERER_IDENTITY_SOURCE = {
+  proxy: "materialization_row",
+  native: "preview_receipt",
+} as const;
+
+/**
+ * The tools the native preview has to name.
+ *
+ * The native preview is rendered by a Chromium and by an ffmpeg, and the identity has to
+ * name BOTH of them by name. A list that holds some other tool — or a list that holds one
+ * tool twice — is not an identity of the renderer that produced the film, and a
+ * non-empty list is not enough: the rule asks for the two tools that really made the
+ * preview, matched by name, each with its own absolute path and its own digest.
+ */
+export const RENDERER_IDENTITY_REQUIRED_TOOLS: readonly string[] = ["chromium", "ffmpeg"];
+
+/** How one leg's identity ended up. */
+export type RendererIdentityStatus = "BOUND" | "OPEN" | "REFUSED";
+
+/** The state of one leg. */
+export interface RendererIdentityLegVerdict {
+  readonly leg: RendererIdentityLeg;
+  readonly status: RendererIdentityStatus;
+  readonly reasons: readonly string[];
+}
+
+/** The state of both legs, and of the round. */
+export interface RendererIdentityVerdict {
+  readonly ok: boolean;
+  readonly status: RendererIdentityStatus;
+  readonly reasons: readonly string[];
+  readonly legs: readonly RendererIdentityLegVerdict[];
+}
+
+/** What the round observed about the proxy renderer. */
+export interface ProxyRendererIdentityFacts {
+  /** The materialization the round asked for. */
+  readonly materialization_id: string | null;
+  /** Where the identity was read from. */
+  readonly identity_source: string | null;
+  /** The renderer profile the row persisted with its proxy. */
+  readonly recorded_profile_id: string | null;
+  /** The renderer version the row persisted with its proxy. */
+  readonly recorded_version: string | null;
+  /** The absolute path of the binary that really rendered the proxy. */
+  readonly recorded_binary_path: string | null;
+  /** The digest of that binary. */
+  readonly recorded_binary_sha256: string | null;
+  /** The digest of the proxy that was in the SAME row as the identity. */
+  readonly recorded_artifact_sha256: string | null;
+  /** The digest of the proxy the round read through the Host's own read. */
+  readonly round_artifact_sha256: string | null;
+  /** The reason the identity could not be read. */
+  readonly read_error: string | null;
+}
+
+/** What the round observed about the native renderer. */
+export interface NativeRendererIdentityFacts {
+  /** The preview job of the round. */
+  readonly job_id: string | null;
+  /** The prepared source the preview was spawned from. */
+  readonly prepared_source_id: string | null;
+  /** The run of the round. */
+  readonly round_run_id: string | null;
+  /** The project of the round. */
+  readonly round_project_id: string | null;
+  /** Where the identity was read from. */
+  readonly identity_source: string | null;
+  /** The exact tools that really produced the preview. */
+  readonly recorded_tools: readonly {
+    readonly tool: string;
+    readonly binary_path: string | null;
+    readonly binary_sha256: string | null;
+  }[];
+  /** The digest of the preview artifact that was recorded with the identity. */
+  readonly recorded_artifact_sha256: string | null;
+  /** The digest of the preview artifact the round's own receipt carries. */
+  readonly round_artifact_sha256: string | null;
+  /** The job the receipt names for itself — its OWN claim, not a join's. */
+  readonly receipt_job_id: string | null;
+  /** The prepared source the receipt names for itself. */
+  readonly receipt_source_id: string | null;
+  /** The run the receipt names for itself. */
+  readonly receipt_run_id: string | null;
+  /** The project the receipt names for itself. */
+  readonly receipt_project_id: string | null;
+  /** The reason the identity could not be read. */
+  readonly read_error: string | null;
+}
+
+/** A SHA-256, in the one shape this module accepts. */
+const RENDERER_HASH = /^[a-f0-9]{64}$/;
+
+/** A path that names a file rather than a command on a PATH. */
+const isAbsolutePath = (value: string): boolean =>
+  value.startsWith("/") || value.startsWith("\\\\") || /^[A-Za-z]:[\\/]/.test(value);
+
+/**
+ * A value that is really a non-empty string.
+ *
+ * The facts arrive from records, so a field can be absent, null, or — when a record was
+ * parsed by hand — something that is not a string at all. A rule that throws on such a
+ * value would turn a malformed observation into a crash instead of a refusal, and a crash
+ * is not a verdict: the round would abort with an error instead of naming the leg that
+ * could not be judged. So every field is checked for its shape first, and a field of the
+ * wrong shape is a MISSING field.
+ */
+const isText = (value: unknown): value is string => typeof value === "string" && value !== "";
+
+/**
+ * The proxy leg.
+ *
+ * The proxy's identity is the one the R4 repair persisted ATOMICALLY with the
+ * proxy itself, and that repair was independently reviewed. What is checked
+ * here is the rest of the chain that the R4 scope never covered.
+ *
+ * A version banner is NOT an identity. The record that the R4 repair persists carries
+ * a profile and a banner — "ffmpeg version 6.0" — and nothing that says WHICH binary
+ * produced the proxy: no absolute path, no digest. Two different binaries can report the
+ * same banner, so a banner plus the proxy's digest cannot bind the artifact to a
+ * renderer. The leg therefore stays OPEN until the record carries the exact binary,
+ * and a banner on its own is never enough for BOUND.
+ *
+ * What IS observed and therefore REFUSED: a version of "unknown" (the proxy renderer
+ * falls back to that literal when the banner does not match, and a renderer that could
+ * not name itself has not been identified), an identity read from the wrong source, a
+ * read that failed, and an identity that belongs to another proxy.
+ */
+export function judgeProxyRendererIdentity(facts: ProxyRendererIdentityFacts): RendererIdentityLegVerdict {
+  const blocking: string[] = [];
+  const missing: string[] = [];
+  if (!isText(facts.materialization_id)) {
+    blocking.push("the round's materialization was not identified");
+  }
+  if (facts.read_error !== null) {
+    blocking.push(`the proxy renderer's identity could not be read: ${facts.read_error}`);
+  }
+  if (facts.identity_source !== RENDERER_IDENTITY_SOURCE.proxy) {
+    blocking.push(`the proxy renderer's identity came from ${facts.identity_source ?? "no source"}, not from ${RENDERER_IDENTITY_SOURCE.proxy}`);
+  }
+  if (!isText(facts.recorded_profile_id) || !isText(facts.recorded_version)) {
+    // No identity was recorded at all, so there is no evidence to judge. That is a
+    // missing source, not an observed contradiction.
+    missing.push("the materialization carries no renderer identity");
+  } else {
+    if (facts.recorded_version.trim().toLowerCase() === "unknown") {
+      blocking.push("the proxy renderer's identity names an unknown version");
+    }
+    if (!isText(facts.round_artifact_sha256) || !RENDERER_HASH.test(facts.round_artifact_sha256)) {
+      blocking.push("the round's materialization carries no proxy to bind the renderer identity to");
+    }
+    if (!isText(facts.recorded_artifact_sha256) || facts.recorded_artifact_sha256 !== facts.round_artifact_sha256) {
+      blocking.push("the proxy renderer's identity is not bound to this round's proxy");
+    }
+  }
+  // The exact binary. The record does not carry one today, and a banner is not a
+  // substitute for it: without the path and the digest of the binary that really ran,
+  // the artifact is not bound to a renderer.
+  if (!isText(facts.recorded_binary_path) || !isAbsolutePath(facts.recorded_binary_path)) {
+    missing.push("the proxy renderer's exact binary path is not recorded");
+  }
+  if (!isText(facts.recorded_binary_sha256) || !RENDERER_HASH.test(facts.recorded_binary_sha256)) {
+    missing.push("the proxy renderer's exact binary digest is not recorded");
+  }
+  if (blocking.length === 0 && missing.length === 0) return { leg: "proxy", status: "BOUND", reasons: [] };
+  if (blocking.length === 0) return { leg: "proxy", status: "OPEN", reasons: missing };
+  return { leg: "proxy", status: "REFUSED", reasons: [...blocking, ...missing] };
+}
+
+/**
+ * The native leg.
+ *
+ * The native preview has to be bound to the artifact it produced, to the job and the
+ * source it was spawned from, to the run and the project of the round, and to the EXACT
+ * identity of the tools that really produced it — the Chromium and the ffmpeg, by
+ * absolute path and by digest, because a version banner is not an identity and two
+ * binaries may report the same banner.
+ *
+ * The receipt's OWN claims are what is checked against the round. The SQL join that
+ * found the row is not enough: a query can find a row and the row can still be another
+ * round's receipt. The receipt names its own job, its own prepared source, its own run
+ * and its own project, and those four have to be this round's.
+ *
+ * The receipt of a prepared preview carries no renderer identity field today, so the
+ * identity is missing and the leg is OPEN: a missing contract, named as such, and a
+ * round that is blocked by it exactly as it is blocked by a refusal.
+ */
+export function judgeNativeRendererIdentity(facts: NativeRendererIdentityFacts): RendererIdentityLegVerdict {
+  const blocking: string[] = [];
+  const missing: string[] = [];
+  if (!isText(facts.job_id)) blocking.push("the round's preview job was not identified");
+  if (!isText(facts.prepared_source_id)) blocking.push("the prepared source of the round's preview was not identified");
+  if (!isText(facts.round_run_id)) blocking.push("the round's run was not identified");
+  if (!isText(facts.round_project_id)) blocking.push("the round's project was not identified");
+  if (facts.read_error !== null) {
+    blocking.push(`the native renderer's identity could not be read: ${facts.read_error}`);
+  }
+  if (facts.identity_source !== RENDERER_IDENTITY_SOURCE.native) {
+    blocking.push(`the native renderer's identity came from ${facts.identity_source ?? "no source"}, not from ${RENDERER_IDENTITY_SOURCE.native}`);
+  }
+  // The receipt's own claims, against the round's. Four of them, and each one has to
+  // match: the join that found the row is not evidence that the row is this round's.
+  const claims: readonly (readonly [string, string | null, string | null])[] = [
+    ["job", facts.receipt_job_id, facts.job_id],
+    ["source", facts.receipt_source_id, facts.prepared_source_id],
+    ["run", facts.receipt_run_id, facts.round_run_id],
+    ["project", facts.receipt_project_id, facts.round_project_id],
+  ];
+  for (const [what, claimed, expected] of claims) {
+    if (!isText(claimed)) {
+      blocking.push(`the preview receipt names no ${what}`);
+    } else if (!isText(expected) || claimed !== expected) {
+      blocking.push(`the preview receipt is not this round's receipt (its ${what} differs)`);
+    }
+  }
+  const tools = Array.isArray(facts.recorded_tools) ? facts.recorded_tools : [];
+  if (tools.length === 0) {
+    missing.push("the prepared preview's receipt carries no renderer identity");
+  } else {
+    // The two tools that really made the preview, by name. A list that holds some other
+    // tool is not an identity of the renderer that produced the film.
+    for (const required of RENDERER_IDENTITY_REQUIRED_TOOLS) {
+      const named = tools.some((tool) => isText(tool?.tool) && tool.tool.toLowerCase().includes(required));
+      if (!named) blocking.push(`the native renderer's identity names no ${required}`);
+    }
+    for (const tool of tools) {
+      const name = isText(tool?.tool) ? tool.tool : "an unnamed tool";
+      if (!isText(tool?.binary_path) || !isAbsolutePath(tool.binary_path)) {
+        blocking.push(`the native renderer's identity names no absolute binary for ${name}`);
+      }
+      if (!isText(tool?.binary_sha256) || !RENDERER_HASH.test(tool.binary_sha256)) {
+        blocking.push(`the native renderer's identity names no digest for ${name}`);
+      }
+    }
+    if (!isText(facts.round_artifact_sha256) || !RENDERER_HASH.test(facts.round_artifact_sha256)) {
+      blocking.push("the round's preview carries no artifact to bind the renderer identity to");
+    }
+    if (!isText(facts.recorded_artifact_sha256) || facts.recorded_artifact_sha256 !== facts.round_artifact_sha256) {
+      blocking.push("the native renderer's identity is not bound to this round's preview");
+    }
+  }
+  if (blocking.length === 0 && missing.length === 0) return { leg: "native", status: "BOUND", reasons: [] };
+  if (blocking.length === 0) return { leg: "native", status: "OPEN", reasons: missing };
+  return { leg: "native", status: "REFUSED", reasons: [...blocking, ...missing] };
+}
+
+/**
+ * The renderer identity of the round.
+ *
+ * Both legs have to be BOUND for the round's renderer identity to be ok. A
+ * single missing or refused leg blocks it: the round's artifacts would be
+ * described without saying which renderer produced them, and that is exactly
+ * what the rule forbids.
+ */
+export function judgeRendererIdentity(facts: {
+  readonly proxy: ProxyRendererIdentityFacts;
+  readonly native: NativeRendererIdentityFacts;
+}): RendererIdentityVerdict {
+  const legs = [
+    judgeProxyRendererIdentity(facts.proxy),
+    judgeNativeRendererIdentity(facts.native),
+  ];
+  const reasons = legs.flatMap((leg) => leg.reasons.map((reason) => `${leg.leg}: ${reason}`));
+  const ok = legs.every((leg) => leg.status === "BOUND");
+  const status: RendererIdentityStatus = ok
+    ? "BOUND"
+    : (legs.some((leg) => leg.status === "REFUSED") ? "REFUSED" : "OPEN");
+  return { ok, status, reasons, legs };
+}
```

### 10.2 `nl011-v2-materialize-host-driver.ts`

```diff
--- driver.orig.ts	2026-12-13 22:54:55.345841741 +0800
+++ /mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration/docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts	2026-12-13 22:53:20.535148700 +0800
@@ -131,15 +131,16 @@
 import {
   evaluateRound, judgeBudget, judgeCleanup, judgeComposition, judgeContention, judgeMalformedBinding,
   judgeClaimRefusals, judgeMaterializationOutcome, judgeOutputs, judgePeak, judgePreviewReceipts,
-  judgePreReleaseRefusals, judgeProducers, reconcileEligibleWaiters,
+  judgePreReleaseRefusals, judgeProducers, judgeRendererIdentity, reconcileEligibleWaiters,
   leasedMediaJobs, mediaOccupancy, newJobsSince, PRODUCERS, projectLedgerObservationProblem,
-  runningEventCounts, sameProjectLedger,
+  runningEventCounts, sameProjectLedger, RENDERER_IDENTITY_SOURCE,
   type ClaimObservation, type ClaimRoundFacts, type ClaimWaiterFacts, type CompositionFacts,
   type HolderLeaseObservation, type LedgerJobRow,
   type MalformedBindingFacts as VerdictMalformedBindingFacts,
-  type MaterializationOutcomeFacts, type OccupancySample, type OutputObservation,
-  type PreReleaseRefusalGate, type PreReleaseRoundFacts,
+  type MaterializationOutcomeFacts, type NativeRendererIdentityFacts, type OccupancySample,
+  type OutputObservation, type PreReleaseRefusalGate, type PreReleaseRoundFacts,
   type ProducerName, type ProducerObservation, type ProjectLedgerFacts,
+  type ProxyRendererIdentityFacts,
 } from "./nl011-v2-materialize-host-verdicts.js";
 import {
   ClaimObserver, installClaimObserver, readCurrentHolderLeaseState, readQueuedPreviewIdentity,
@@ -1174,6 +1175,206 @@
   return { observations, failures, previewChecks };
 }
 
+/** A JSON object, or null when the value is not one. */
+function parseJsonObject(value: unknown): Record<string, unknown> | null {
+  if (typeof value !== "string") return null;
+  try {
+    const parsed = JSON.parse(value) as unknown;
+    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
+      ? parsed as Record<string, unknown>
+      : null;
+  } catch { return null; }
+}
+
+/** The digest of the preview part of a prepared preview's receipt. */
+function previewPartDigest(receipt: Record<string, unknown> | null): string | null {
+  const parts = receipt?.parts;
+  if (!Array.isArray(parts)) return null;
+  for (const part of parts) {
+    if (part === null || typeof part !== "object") continue;
+    const entry = part as Record<string, unknown>;
+    if (entry.slot !== "preview") continue;
+    return typeof entry.sha256 === "string" ? entry.sha256 : null;
+  }
+  return null;
+}
+
+/**
+ * The renderer identity a prepared preview's receipt carries.
+ *
+ * The field does not exist today. The receipt of a prepared preview records the artifact
+ * it produced and NOTHING about the renderer that produced it — not the Chromium, not
+ * the ffmpeg, not their bytes. The shape read here is the CONTRACT the producing side
+ * has to implement, and this reader is what will read it once that contract exists.
+ *
+ * Until then it reads nothing and the native leg stays OPEN: a missing source, named as
+ * such, rather than a defect that was observed. Nothing is borrowed from the proxy's
+ * record, from a version banner, from the render cache, or from a plan file — the two
+ * renderers produced two different artifacts and their identities do not cross.
+ */
+function readRecordedNativeIdentity(receipt: Record<string, unknown> | null): {
+  artifact_sha256: string | null;
+  tools: { tool: string; binary_path: string | null; binary_sha256: string | null }[];
+} {
+  const identity = receipt?.renderer_identity;
+  if (identity === null || typeof identity !== "object" || Array.isArray(identity)) {
+    return { artifact_sha256: null, tools: [] };
+  }
+  const record = identity as Record<string, unknown>;
+  const tools: { tool: string; binary_path: string | null; binary_sha256: string | null }[] = [];
+  const raw = record.tools;
+  if (Array.isArray(raw)) {
+    for (const entry of raw) {
+      if (entry === null || typeof entry !== "object") continue;
+      const tool = entry as Record<string, unknown>;
+      tools.push({
+        tool: typeof tool.tool === "string" ? tool.tool : "",
+        binary_path: typeof tool.binary_path === "string" ? tool.binary_path : null,
+        binary_sha256: typeof tool.binary_sha256 === "string" ? tool.binary_sha256 : null,
+      });
+    }
+  }
+  return {
+    artifact_sha256: typeof record.artifact_sha256 === "string" ? record.artifact_sha256 : null,
+    tools,
+  };
+}
+
+/**
+ * A facts object that the reader may fill in field by field.
+ *
+ * The verdict module's facts are readonly on purpose — they are what a reader hands over,
+ * and nothing may rewrite them after the fact. The READER, though, fills them in as it
+ * reads, so it builds a mutable copy and hands that over.
+ */
+type MutableFacts<T> = { -readonly [K in keyof T]: T[K] };
+
+/**
+ * The renderer identity of the round, read from the two durable records that can carry it.
+ *
+ * The PROXY's identity is read from the materialization row: that row holds the proxy and
+ * the identity that was persisted with it, atomically, in the same UPDATE — the R4 repair
+ * that was independently reviewed. The row is read directly because the Host's public
+ * materialization read does not expose the identity: the DTO carries no such field, and
+ * this ticket does not change a protected DTO. The digest the round saw through the
+ * Host's own read is carried alongside, so the criteria can check that the identity's row
+ * and the round's own observation are the same proxy.
+ *
+ * The NATIVE preview's identity is read from the preview's own receipt, and the receipt
+ * has no such field yet, so the leg is OPEN.
+ *
+ * Nothing is invented here: a value that is not in a record stays null, and the criteria
+ * decide what a null means.
+ */
+function readRendererIdentityFacts(dbPath: string, materializationId: string | undefined,
+  previewJobId: string | undefined, roundProxySha256: string | null,
+  taskJobId: string | undefined, roundProjectId: string | null): {
+    proxy: ProxyRendererIdentityFacts;
+    native: NativeRendererIdentityFacts;
+  } {
+  const proxy: MutableFacts<ProxyRendererIdentityFacts> = {
+    materialization_id: materializationId ?? null,
+    identity_source: null,
+    recorded_profile_id: null,
+    recorded_version: null,
+    recorded_binary_path: null,
+    recorded_binary_sha256: null,
+    recorded_artifact_sha256: null,
+    round_artifact_sha256: roundProxySha256,
+    read_error: null,
+  };
+  const native: MutableFacts<NativeRendererIdentityFacts> = {
+    job_id: previewJobId ?? null,
+    prepared_source_id: null,
+    round_run_id: null,
+    round_project_id: roundProjectId,
+    identity_source: null,
+    recorded_tools: [],
+    recorded_artifact_sha256: null,
+    round_artifact_sha256: null,
+    receipt_job_id: null,
+    receipt_source_id: null,
+    receipt_run_id: null,
+    receipt_project_id: null,
+    read_error: null,
+  };
+  const db = new DatabaseSync(dbPath, { readOnly: true });
+  try {
+    // ---- the proxy: the row that carries the proxy AND the identity together ----
+    if (materializationId === undefined) {
+      proxy.read_error = "the round asked for no materialization";
+    } else {
+      try {
+        const row = db.prepare(
+          "SELECT materialization_id, tool_json, proxy_json FROM materialization WHERE materialization_id=?",
+        ).get(materializationId) as Record<string, unknown> | undefined;
+        if (row === undefined) {
+          proxy.read_error = "the round's materialization row was not in the ledger";
+        } else {
+          proxy.identity_source = RENDERER_IDENTITY_SOURCE.proxy;
+          const tool = parseJsonObject(row.tool_json);
+          proxy.recorded_profile_id = typeof tool?.profile_id === "string" ? tool.profile_id : null;
+          proxy.recorded_version = typeof tool?.version === "string" ? tool.version : null;
+          // The exact binary. The record carries a banner today and nothing else; the
+          // path and the digest of the binary that really ran are what the record has
+          // to carry, and until it does, the leg stays OPEN rather than green.
+          proxy.recorded_binary_path = typeof tool?.binary_path === "string" ? tool.binary_path : null;
+          proxy.recorded_binary_sha256 = typeof tool?.binary_sha256 === "string" ? tool.binary_sha256 : null;
+          const persisted = parseJsonObject(row.proxy_json);
+          proxy.recorded_artifact_sha256 = typeof persisted?.sha256 === "string" ? persisted.sha256 : null;
+        }
+      } catch (error) {
+        proxy.read_error = error instanceof Error ? error.message : String(error);
+      }
+    }
+    // ---- the native: the preview's own receipt ----
+    if (previewJobId === undefined) {
+      native.read_error = "the round enqueued no preview job";
+    } else {
+      try {
+        // The round's OWN run, from the round's own task row. The receipt names a run,
+        // and it has to be this one.
+        if (taskJobId !== undefined) {
+          const task = db.prepare("SELECT run_id FROM created_task_input WHERE job_id=?")
+            .get(taskJobId) as Record<string, unknown> | undefined;
+          native.round_run_id = task === undefined ? null : String(task.run_id);
+        }
+        const input = db.prepare("SELECT prepared_source_id FROM created_preview_input WHERE job_id=?")
+          .get(previewJobId) as Record<string, unknown> | undefined;
+        if (input === undefined) {
+          native.read_error = "the round's preview input row was not in the ledger";
+        } else {
+          native.prepared_source_id = String(input.prepared_source_id);
+          const receipt = db.prepare("SELECT receipt_json FROM created_preview_receipt WHERE prepared_source_id=?")
+            .get(native.prepared_source_id) as Record<string, unknown> | undefined;
+          if (receipt === undefined) {
+            native.read_error = "the round's preview receipt row was not in the ledger";
+          } else {
+            native.identity_source = RENDERER_IDENTITY_SOURCE.native;
+            const parsed = parseJsonObject(receipt.receipt_json);
+            native.round_artifact_sha256 = previewPartDigest(parsed);
+            // The receipt's OWN claims. A join that found this row is not evidence that
+            // the row is this round's receipt; the receipt says which job, source, run
+            // and project it is about, and those are what is compared.
+            native.receipt_job_id = typeof parsed?.prepared_job_id === "string" ? parsed.prepared_job_id : null;
+            native.receipt_source_id = typeof parsed?.prepared_source_id === "string" ? parsed.prepared_source_id : null;
+            native.receipt_run_id = typeof parsed?.run_id === "string" ? parsed.run_id : null;
+            native.receipt_project_id = typeof parsed?.project_id === "string" ? parsed.project_id : null;
+            const recorded = readRecordedNativeIdentity(parsed);
+            native.recorded_artifact_sha256 = recorded.artifact_sha256;
+            native.recorded_tools = recorded.tools;
+          }
+        }
+      } catch (error) {
+        native.read_error = error instanceof Error ? error.message : String(error);
+      }
+    }
+  } finally {
+    db.close();
+  }
+  return { proxy, native };
+}
+
 /** The durable output of one producer, read from the ledger. */
 function readProducerOutput(db: DatabaseSync, producer: ProducerName,
   jobs: readonly string[]): OutputObservation {
@@ -1953,6 +2154,11 @@
     // too — a materialization that is ready while its job still holds the one media slot
     // would leave the shared budget spent by a job that is over.
     let materializationFacts: MaterializationOutcomeFacts | undefined;
+    // The proxy the round read through the Host's OWN read. The renderer identity is
+    // read from the same materialization's row, and the criteria check that the two
+    // are the same proxy: an identity that belongs to another proxy is not this
+    // round's identity.
+    let roundProxySha256: string | null = null;
     if (materializeLeg === undefined) {
       missing("materialize", "the round asked for no materialization");
     } else {
@@ -1966,6 +2172,9 @@
           host.materialize.read(materializeLeg.materialization_id));
         materializationState = materialization.state;
         proxyPresent = materialization.proxy !== null && materialization.proxy !== undefined;
+        roundProxySha256 = materialization.proxy === null || materialization.proxy === undefined
+          ? null
+          : materialization.proxy.sha256;
         lineageCount = materialization.lineage.length;
         blockingReasons = materialization.blocking_reasons;
         writeFileSync(join(EVIDENCE, "materialization.json"), JSON.stringify({
@@ -2018,6 +2227,33 @@
       });
     }
 
+    // ---- the renderer identity of the round ------------------------------------------------
+    //
+    // The two renderers are read from their OWN records: the proxy's identity from the
+    // materialization row that carries the proxy, the native preview's identity from the
+    // preview's own receipt. Neither leg may be satisfied by the other's record — they
+    // produced two different artifacts, so their identities do not cross.
+    //
+    // The criteria are pure and decide what the round observed; they read nothing
+    // themselves. The native leg has no source today — a prepared preview's receipt
+    // carries no renderer identity field — so it is OPEN, and OPEN blocks the round's
+    // success exactly like a REFUSED leg does. That is the boundary this ticket wires:
+    // the round cannot end green while one of its two renderers is unnamed.
+    const rendererIdentityFacts = readRendererIdentityFacts(
+      inputs.shared_db, materializeLeg?.materialization_id, previewJobId, roundProxySha256,
+      taskJobId, projectA?.project_id ?? null,
+    );
+    const rendererIdentityVerdict = judgeRendererIdentity(rendererIdentityFacts);
+    timeline.mark("renderer.identity", {
+      status: rendererIdentityVerdict.status,
+      legs: rendererIdentityVerdict.legs.map((leg) => ({ leg: leg.leg, status: leg.status })),
+    });
+    writeFileSync(join(EVIDENCE, "renderer-identity.json"), JSON.stringify({
+      facts: rendererIdentityFacts,
+      verdict: rendererIdentityVerdict,
+      at: new Date().toISOString(),
+    }, null, 1));
+
     // ---- the malformed-binding control: ONE binding for a TWO-segment proposal ------------
     //
     // It runs AFTER the round's own materialization has settled, so it cannot disturb the
@@ -2210,9 +2446,21 @@
       every_leg_reached_a_verdict: prerequisites.length === 0,
       the_new_jobs_exclude_the_pre_existing_rows: newJobs.every((job) => !beforeIds.has(job.job_id)),
       the_contention_observation_came_back_whole: snapshot.complete,
+      // The renderer identity of the round. It is a gate of the round and not a note in
+      // the evidence: a round whose artifacts cannot be traced to the renderer that
+      // produced them has not shown what it claims to show. OPEN blocks it exactly like
+      // a refusal does, and there is no exception path here.
+      the_renderer_identity_is_bound_to_this_round: rendererIdentityVerdict.ok,
     };
+    // The reasons the round failed, in one list: the round's own reasons and the
+    // renderer identity's, so that a blocked identity is named in the evidence and not
+    // only counted as a failed boolean.
+    const failures = [
+      ...round.failures,
+      ...rendererIdentityVerdict.reasons.map((reason) => `renderer-identity: ${reason}`),
+    ];
     writeFileSync(join(EVIDENCE, "summary.json"), JSON.stringify({
-      verdicts, failures: round.failures, prerequisites, optional, budget: after.budget,
+      verdicts, failures, prerequisites, optional, budget: after.budget,
       holder: holderObservation, waiting, outputs, secret_scan: secretScan,
       claim_refusals: {
         seen: claimObserver.seen, recorded: claimObserver.entries.length,
@@ -2228,6 +2476,11 @@
         facts: claimFacts,
       },
       materialization: materializationFacts ?? null,
+      // What the round observed about the two renderers, and what the criteria said
+      // about it. The facts are kept next to the verdict so that a reader can see which
+      // observation produced which refusal, and which of them is still OPEN because the
+      // source that would carry it does not exist yet.
+      renderer_identity: { facts: rendererIdentityFacts, verdict: rendererIdentityVerdict },
       peak_statement: peakVerdict.statement,
       cleanup: { closed_in_time: closed, detail: closeDetail },
       boundary: "the classic 403 is the product's own refusal of the classic write paths on a v2 Host; it does not prove that a v2 user can materialize",
@@ -2237,7 +2490,7 @@
       timeline.entries.map((entry) => JSON.stringify(entry)).join("\n") + "\n");
     timeline.mark("round.finished", verdicts);
     const failed = Object.entries(verdicts).filter(([, value]) => !value).map(([name]) => name);
-    console.log(JSON.stringify({ verdicts, failed, failures: round.failures, prerequisites }, null, 1));
+    console.log(JSON.stringify({ verdicts, failed, failures, prerequisites }, null, 1));
     return failed.length === 0 ? 0 : 1;
   } catch (error) {
     const expired = error instanceof Timeout;
```

---

## 11. 本回执的自我边界

- 本票**通过**只证明一件事：**执行期拒绝接线是实的**——driver 会读、纯判据会判、verdict 会并入 summary、失败会进 exit code。
- 它**不**证明：任何一轮真实运行里 renderer 身份已被绑定；NL-011 readiness；H5；NL-013/NL-014；V1；产品全量。
- §6 的用例是**合同测试**，不是执行期证据；§9 的合同补齐之前，两条腿都仍是 OPEN，整轮仍会被阻断——这是**预期状态**，不是缺陷。
- 原始字节、历史候选、既有冻结回执与正式状态一律未改；未提交、未推送；未自行放行。
