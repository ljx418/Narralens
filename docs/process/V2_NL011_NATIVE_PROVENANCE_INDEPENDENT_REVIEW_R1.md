# NL-011 原生预览工具身份 · 未参与者独立复核 R1

日期：2026-12-13（Asia/Shanghai）
复核者：ClaudeCode worker（Orca Task `task_14ba26afc1b0` / Dispatch `ctx_e5f74c3db316`），**未参与原生实施**
复核对象：`docs/process/V2_NL011_NATIVE_PROVENANCE_WORKER_RECEIPT_R1.md`（SHA `08c01a2ddf7a4f9cc3433dc549b68fa0c4c4813a4dca62b4da5a5f1b3d2eb17b`，实测一致）
文档根：`C:\workSpace\videoWorkLine\Narralens`　实施根：`C:\workSpace\videoWorkLine\Narralens-agents\main-integration`
依据票：`docs/process/V2_NL011_NATIVE_PROVENANCE_REVIEW_TICKET_R1.md`、`docs/process/V2_NL011_NATIVE_PROVENANCE_RELEASE_R1.md`、`docs/process/V2_NL011_NATIVE_PROVENANCE_TICKET_DRAFT.md`

> **本复核只读，未改任何源码。** 我**没有**替换 `V2_SOURCE_IDENTITY_DIGEST`，**没有**改清单，**没有**启动真实 Host、渲染、宽集、PLAN/H5/Route B、下载、Git 写入。复跑仅限票面允许的「轻量专项 + 类型检查」。
> **本复核不签** NL-011 readiness、**不签** H5、**不放行**任何阶段、**不代签**判据 R2 独审。

---

## 0. 结论摘要

**分两项结论，因为这两件事的结论不同。**

**（一）原生票的实现本身：成立。** 身份在**启动边界**捕获（调用前读绝对路径 + 文件身份 + 真实 SHA）、**只在启动真正成功时登记**、**收尾时重新真读**该文件并比对身份与摘要；身份**绑定到本收据自己的 preview part**；收据侧是**只读合同校验**（缺失=兼容、非法/重复/跨产物=拒绝）；**旧收据照常可读**；argv 策略、进程组与本地协议白名单**逐字未动**；pin 仍指向磁盘上的字节（我逐个复算：worker + 5 个 guard 模块**全部一致**）。24 条新增用例实测全绿。

**（二）集成可否放行：不可放行，且不是「再改一行常量」就能放行。** 回执 §7 的口径有三处与事实不符，且**漏掉了一个会打断既有库的真问题**：

| 编号 | 严重性 | 一句话 | 证据 |
|---|---|---|---|
| **N-1** | **高（集成阻断）** | **历史 v2 迁移收据与「当前」摘要是严格相等比较**（`v2[0].migration_sha256 === identity.digest`），而那张收据**有 UPDATE/DELETE 触发器不可变**、且既有库**没有重新迁移路径** ⇒ **改常量会让每一个已迁移的 v2 库无法重开**（`applyAgentSchema` 抛 `AgentSchemaError`），只读审计（NL-013 feedback store）同样失败 | §5.1 |
| **N-2** | **高（集成阻断）** | **「一行常量替换」不足**：`verifyV2SourceIdentity` 在比对 pin 之后还要比对**清单**（`manifest.files` 与 `manifest.identity_sha256`），而清单也是被覆盖集的一部分 ⇒ 清单必须**一并再生成**；只换常量，清单仍旧 ⇒ 闸门仍红、**新库迁移仍被拒** | §5.2 |
| **N-3** | **高（当前树状态）** | **当前这棵树已经把 v2 路径打断了**：原生字节已落地、pin 未更新 ⇒ `V2_SOURCE_IDENTITY_DRIFT` ⇒ **既有库重开失败**（v2 链校验失败）**且新库迁移被拒**（迁移在写任何东西之前就拒）。我实测 `research-template-v2-source-identity.test.ts` **6 红**、`research-template-v2-schema.test.ts` **8 红**（含「在全新库上落出行与收据」这条） | §5.3 |
| **N-4** | 中 / 记录 | 回执 §7 的两处陈述不准确：说「会失败 **4** 条」——实测是 **6 条**；说「一行的常量替换」——漏了清单，且未说明中间态已经打断 v2 路径 | §5.4 |
| **N-5** | 低 / 记录 | §6.1 的 offline-guard「4 个 guard 模块」断言与本票**无关**：票前基线 pin **本来就是 5 个**（本票只改了两个 SHA，未增删任何键）⇒ 该失败**先于本票存在**，本票既未造成也未修复。我实测：offline-guard **1 红 12 绿**，同批 4 个定向文件合计 **35 绿 1 红** | §5.5 |
| **N-6** | 低 / 残余 | 原生腿能否判 BOUND 仍取决于「那一次渲染是否经浏览器启动」：树里那份真实收据带 ffmpeg+ffprobe 而**无 chromium**（那次没起浏览器）；全缓存命中同理 ⇒ 该腿仍 OPEN（fail-closed，非缺陷） | §5.6 |
| **N-7** | 低 / 残余 | 判据侧读取端与本票形状**契合**（同产物链成立），但 **driver 在本票之后被另一派发改过**（预览选择），我按票要求**只记录归属**，不评 | §5.7 |
| **N-8** | 低 / 记录 | 覆盖集判断**正确**：本票 7 个文件里**只有 2 个**落在覆盖集内（`media-process-policy.mjs`、`prepared-preview.ts`），另 5 个与代理 lane 的两个文件都**不在** ⇒ 只有这两个文件改变 v2 身份；新摘要 `d9da3d01…` 我**独立复算一致** | §5.8 |

**给 MAIN 的一句话**：原生票的实现可以签；但**必须**把「pin + 清单的再生成」与「历史 v2 收据怎么办」当成**本票集成的一部分**一起决策，**不能**当作事后可选的跟进——否则今天这棵树上的 v2 路径就是断的。

---

## 1. 冻结候选核对（任一变化即停 —— 实测全部一致，未停）

| 项 | 票面钉住值 | 实测 | 一致 |
|---|---|---|---|
| 实施根 HEAD | `fe665c32c491d2acc526fa4f05d334e58e436841` | 同 | ✅ |
| 实施回执 `V2_NL011_NATIVE_PROVENANCE_WORKER_RECEIPT_R1.md` | `08c01a2ddf7a4f9cc3433dc549b68fa0c4c4813a4dca62b4da5a5f1b3d2eb17b` | 同 | ✅ |
| `src/host/render/openfilm-render-worker.mjs` | `69ac9350d390ee0714250b850fb2ce7ab4263b65cb9e6862f823a2bd130db721` | 同 | ✅ |
| `src/host/render/media-process-policy.mjs` | `0f66d81d71ffd91a22c894fabd61945f942f90f046aac08b1aae971ac2524c63` | 同 | ✅ |
| `src/host/render/native-renderer.ts` | `31f1dba71f0fe9d6ec1cfedb9aa17c4411aa0c010ea0372756b797ea053e2b1d` | 同 | ✅ |
| `src/host/render/openfilm-render-pin.json` | `85fb3b4ff2fce9753b186aafaa97482adf1afb791e4211240ad8b6e7a7187953` | 同 | ✅ |
| `src/host/render/preview-prepared-source.ts` | `040b36b9ed489037189107a65b23a77c05b2cd384d7537cca638b88dc6477c30` | 同 | ✅ |
| `src/contracts/prepared-preview.ts` | `8a6be7708af53f034e9a4fc2ae253389364f16e75bb434b63b8f4f495f84f238` | 同 | ✅ |
| `src/host/agent-driven/created-preview-receipts.ts` | `882d6d3d885971816b8cb17b03385197e953d67f6c1150d2d85e6e67e9f24c6d` | 同 | ✅ |
| `tests/agent-driven/media/native-preview-tool-identity.test.ts` | `1238a1e3ece8ccb13d5854b95787a0080ecf6b4485c8af6d948ad0f47afc7b11` | 同 | ✅ |

**八个候选文件全部一致**，无一项需要停。

---

## 2. 实现机制复核（读生产代码，不采信回执自述）

### 2.1 实际启动前捕获 / 成功才登记 / 结束重读 ✅

`src/host/render/media-process-policy.mjs`：

- **调用前捕获**：`launchCandidate(command, options)`（`:171-196`）在 `Reflect.apply(original, this, [launched, …])` **之前**完成解析与读取 —— 绝对路径（`realpathSync`）、文件身份（`fileIdentity`：dev/ino/size/mtimeNs/ctimeNs，`:283-292`）、**真实 SHA-256**（`fileDigest` 直接读文件字节，`:294-306`）。
- **成功才登记**：`child.once("spawn", …)` 才 `observedLaunches.push(candidate)`；`spawnSync` 仅在 `result.error === undefined` 时登记（`:255-263`）⇒ **启动失败的不是工具**。
- **结束重读**：`observedToolIdentities()`（`:208-233`）在收尾时**重新** `fileIdentity(path)` 与 `fileDigest(path)`，任一与启动前不一致（`identity !== launch.identity` 或 `digest !== launch.digest`）即**该类不出现**（`continue`），**不是错误身份，是没有身份**。
- **同类冲突不择一**：同一 kind 若出现两个不同 path/digest ⇒ `existing.conflicted = true` ⇒ 整类不出现（`:217-221`）；同一文件重复启动 ⇒ 归为一个身份（count 递增，path/digest 相同）。
- **不推断**：不读安装树、不探 PATH、不读版本横幅；识别不到就没有。

**「记录的路径就是启动的路径」**：裸命令被解析成绝对路径后，`launched = candidate.launched`（`:250-252` 的注释与代码）⇒ 被启动的就是被记录的那个路径；**其它命令一字不改**（`launchCandidate` 对未识别命令返回 `null` ⇒ `launched = command` 原样透传）。✓ 与 MAIN 中间复核第 3 点一致。

### 2.2 Worker → 规范收据 → H5 reader 的同产物链 ✅

| 环节 | 位置 | 事实 |
|---|---|---|
| Worker 附上工具列表 | `openfilm-render-worker.mjs`（普通路径与 checkpoint 路径**汇合处**） | `tools: mediaPolicy.observedToolIdentities()`；checkpoint 的 `identity.runtime` **仍只是缓存键**，没有被当作证明 |
| Renderer 校验并暴露 | `native-renderer.ts:783-788` | `parseNativeRenderTools(response.tools)` **整份要么全对要么全拒**；暴露在 `requireSuccessfulRendererExit(exited)` **之后**（`:779`）；`tools` 为空数组时**不产生** `renderer_identity`（全缓存命中 ⇒ 没有浏览器 ⇒ 没有 chromium） |
| 绑定到本产物 | `preview-prepared-source.ts:573-575` | `artifact_sha256 = previewPart.sha256`（**本收据自己的 preview part**），`tools = renderedTools`（同一次调用的返回值，`#renderWithinSlot` 内的局部量） |
| 进入 canonical digest | `preview-prepared-source.ts:586-587` + `created-preview-receipts.ts:38` | 身份进 `content` ⇒ 进 `canonicalDigest(content)` ⇒ **加不上去也拿不走** |
| 收据侧只读校验 | `created-preview-receipts.ts:45` | 写路径与读路径**都**调 `preparedPreviewRendererIdentityState(receipt)`，`INVALID` 一律 `changed()` |
| H5 reader 形状契合 | driver `readRecordedNativeIdentity`（`receipt.renderer_identity` → `artifact_sha256` + `tools[].{tool,binary_path,binary_sha256}`） | 与本票写入的形状**逐字段一致**；工具名 `chromium`/`ffmpeg` 与判据的 canonical 名一致；路径绝对、摘要小写 64 位十六进制（`createHash('sha256').digest('hex')`）⇒ 判据可绑定 |

**同产物链**：`artifact_sha256` = preview part 的 sha256；driver 的 `round_artifact_sha256` = `previewPartDigest(parsed)`（driver `:1196-1206`，读的正是 `slot === "preview"` 的 `sha256`）⇒ 两者**必等** ⇒ 判据的 `recorded_artifact_sha256 === round_artifact_sha256` 这一条成立。

### 2.3 缓存命中缺证据 / 重复工具 / 旧收据 / 非法形状 ✅

| 场景 | 行为 | 位置 |
|---|---|---|
| **缓存命中**（全 checkpoint 命中，未起浏览器） | 列表里没有 chromium ⇒ 不是完整身份 ⇒ 腿 OPEN | `native-renderer.ts:788`（空数组不产生身份）+ `observedToolIdentities` 只登记**真的启动过**的工具 |
| **重复工具** | 同一 tool 出现两次 ⇒ `INVALID` ⇒ 拒绝 | `prepared-preview.ts` 的 `preparedPreviewRendererIdentityState`（`named.has(entry.tool)` ⇒ INVALID） |
| **旧收据**（无身份） | `ABSENT` ⇒ **兼容，照常可读** | 同上（`identity === undefined ⇒ 'ABSENT'` ⇒ 不是 `INVALID` ⇒ 不 `changed()`） |
| **非法形状 / 跨产物** | `INVALID` ⇒ 拒绝（写路径与读路径 alike） | 同上 + `created-preview-receipts.ts:45` |
| **公开投影未扩展** | `CreatedPreviewReceipts.parts()` 仍只投影 `ReviewPart` | 未改（回执 §2.3 的口径成立；`review-media-transport.test.ts` 5 条实测全绿） |

**树里的真实证据**（只读观察，非本票验证）：`docs/parallel/lane-media/A-R1-20261111/evidence/prepared-preview-real-1797176347493/receipt.json` 带 `renderer_identity`，其 `artifact_sha256` = `16413a94195f1d85…` **等于**同一收据里 preview part 的 sha256 ⇒ **绑定成立**；其 tools 为 `ffmpeg`+`ffprobe`、**没有 chromium** ⇒ 那次渲染没经浏览器启动 ⇒ 按判据该腿仍 OPEN（fail-closed 的正确表现）。同目录其余 **19 份**真实收据**均无** `renderer_identity` ⇒ 旧收据兼容在真实数据上成立。

### 2.4 媒体固定 argv 与进程控制未退化 ✅

- `localMediaArgs(command, args)`（`:8`）**逐字未动**；`detached:false` 的进程组约束**逐字未动**（`:239-251`，含 POSIX 上 Playwright 请求 `detached:true` 时的覆盖逻辑）；本地协议白名单未动。
- `spawn`/`spawnSync`/`execFile` 三个方法的覆盖逻辑保留；只有被识别的三类工具（`chromium`/`ffmpeg`/`ffprobe`）被换成解析后的绝对路径。
- 实测：`media-process-policy.test.ts` **3/3 绿**、`process-group-inheritance.test.ts` **1/1 绿**（进程组行为未变）。

---

## 3. 回执 §7 的源码身份摘要变更：逐条查证

### 3.1 覆盖集判断：✅ 正确

- `research-template-v2-identity.ts:139`（`src/contracts/prepared-preview.ts`）与 `:210`（`src/host/render/media-process-policy.mjs`）在覆盖集内；其余五个本票文件（`openfilm-render-worker.mjs`、`native-renderer.ts`、`preview-prepared-source.ts`、`created-preview-receipts.ts`、`openfilm-render-pin.json`）与代理 lane 的两个文件（`proxy-renderer.ts`、`materialization-store.ts`）**都不在**。
- 已发布清单 `contracts/agent-driven-a.v2.source-manifest.json`（version 4，**77** 个成员）实测同样只含那两个文件 ⇒ **只有它们改变 v2 身份**，与回执 §7 的表一致。

### 3.2 新摘要：✅ 独立复算一致

我用 `computeV2SourceIdentity(fileSystemV2SourceReader)` 独立重算（只读脚本在 `/tmp`）：

```
new_digest:        d9da3d01141ed318c495c97e76e3464f79406bc967a23a1e7b16b24e6a028c4f
covered_files:     77
  src/contracts/prepared-preview.ts      8a6be7708af53f03…
  src/host/render/media-process-policy.mjs  0f66d81d71ffd91a…
```

**与回执 §7 的新值逐位一致** ✓。

### 3.3 旧 v2 迁移收据是否与当前摘要做严格比较：✅ **是，严格相等**

**这就是本票最要紧的一条。** 源码证据：

```ts
// src/host/agent-driven/research-template-v2-schema.ts:512
checks.v2_migration = identity !== null && v2[0]?.migration_sha256 === identity.digest;
```

`===`，严格相等；`identity.digest` 是**当前**（磁盘字节算出的）身份。

而这张收据**不可变、也不可重新迁移**：

```sql
-- contracts/agent-driven-a.v2.migration.sql:43-44
CREATE TRIGGER IF NOT EXISTS research_template_v2_schema_receipt_no_update BEFORE UPDATE ON research_template_v2_schema_receipt BEGIN SELECT RAISE(ABORT,'IMMUTABLE_RESEARCH_TEMPLATE_V2_SCHEMA_RECEIPT'); END;
CREATE TRIGGER IF NOT EXISTS research_template_v2_schema_receipt_no_delete BEFORE DELETE ON research_template_v2_schema_receipt BEGIN SELECT RAISE(ABORT,'IMMUTABLE_RESEARCH_TEMPLATE_V2_SCHEMA_RECEIPT'); END;
```

```ts
// src/host/agent-driven/research-template-v2-schema.ts:586-590
if (hasResearchTemplateV2Schema(db)) {
  if (!verifyResearchTemplateV2Schema(db, migration, baseDDL, identityReader)) {
    throw new Error('RESEARCH_V2_SCHEMA_UNVERIFIABLE');
  }
  return;                       // ← 已迁移的库：只校验，不重写
}
```

**既有库的重开路径**：

```ts
// src/host/agent-driven/agent-schema.ts:38-42
if (hasResearchTemplateV2Schema(db)) {
  if (receipt.schema_sha256 !== migrationSHA || !verifyResearchTemplateV2Schema(db, migration, receiptDDL)) {
    throw new AgentSchemaError();      // AGENT_SCHEMA_DRIFT
  }
  …
}
// src/host/agent-driven/product-sqlite-repository.ts:59
this.#db = revisions.compose(db => { applyAgentSchema(db); return db; });   // ← 每次开库都走这里
```

`verifyResearchTemplateV2Schema`（`:542-549`）= **26 项检查全为真**才算通过，而 `v2_migration` 是其中一项。

**只读审计路径**同样受影响：

```ts
// src/host/agent-driven/nl013-feedback-store.ts:169-171
if (hasResearchTemplateV2Schema(db)) {
  if (!verifyResearchTemplateV2Schema(db, migration, baseDDL)) throw new Nl013FeedbackSchemaError();
```

### 3.4 改常量后的三种影响（票面点名）

| 场景 | 结果 | 依据 |
|---|---|---|
| **重开真实既有库**（已迁移 v2） | **断**：无论常量改不改都断。改前 → `verifyV2SourceIdentity` 抛 `V2_SOURCE_IDENTITY_DRIFT` ⇒ `identity = null` ⇒ `v2_migration` 假；改后 → 库里的旧摘要 ≠ 新摘要 ⇒ `v2_migration` 假 ⇒ `verifyResearchTemplateV2Schema` 假 ⇒ `AgentSchemaError`（`AGENT_SCHEMA_DRIFT`）⇒ **Host 开不了这个库** | §3.3 的三处源码 |
| **只读审计**（NL-013 feedback store、v2 诊断） | **断**：同一严格比较 ⇒ `Nl013FeedbackSchemaError` / 检查项为假 | `nl013-feedback-store.ts:169` |
| **创建新库**（跑 v2 迁移） | **必须先修 pin 与清单才可能通过**：`migrateResearchTemplateV2Schema` 在写任何东西之前先 `verifyV2SourceIdentity(...)`（`:582`），失败即抛，数据库保持原样；通过后收据写入的是**当时的** `identity.digest`，与当次磁盘字节自洽 ⇒ **新库自洽** | `research-template-v2-schema.ts:582-586`、`:717-724` |

---

## 4. 我独立复跑的命令结果（只读；无真实 Host、无渲染、无宽集、无下载、无 Git 写入）

| # | 命令 | 退出码 | 结果 |
|---|---|---|---|
| 1 | `sha256sum`（回执 + §8 八个候选文件） | 0 | **10 项逐位一致**（§1） |
| 2 | `tsx /tmp/nl011-native-review/identity.ts`（`computeV2SourceIdentity`） | 0 | `new_digest = d9da3d01…c4f`（与回执 §7 一致），覆盖 77 个文件 |
| 3 | `tsx tools/build-research-v2-source-identity.ts --check` | **1** | `STALE_RESEARCH_V2_SOURCE_IDENTITY:contracts/agent-driven-a.v2.source-manifest.json` —— **清单先于 pin 被检查**，两者都要更新（§5.2） |
| 4 | `vitest run --config vitest.config.ts tests/agent-driven/integration/research-template-v2-source-identity.test.ts` | **1** | **`Tests 6 failed / 23 passed (29)`**；6 条全为 `V2_SOURCE_IDENTITY_DRIFT:d9da3d01…`（§5.3） |
| 5 | `vitest run --config vitest.config.ts tests/agent-driven/integration/research-template-v2-schema.test.ts` | **1** | **`Tests 8 failed / 2 passed (10)`**；含「在全新库上落出行与收据」「对既有库幂等」「逐字节保全历史收据」等，全部因 `V2_SOURCE_IDENTITY_DRIFT` 而在**写库之前**就拒（§5.3） |
| 6 | `vitest run … tests/agent-driven/media/native-preview-tool-identity.test.ts`（本票新增） | 0 | **`Tests 24 passed (24)`** —— 与回执一致 |
| 7 | `vitest run … media-process-policy.test.ts` + `process-group-inheritance.test.ts` | 0 | `3 passed` / `1 passed` —— argv 与进程组未退化 |
| 8 | `vitest run … offline-guard.test.ts` | **1** | `1 failed / 12 passed`；失败的是「pin 邻接的上游只有 4 个 guard 模块」——**票前基线 pin 本来就是 5 个**，与本票无关（§5.5） |
| 9 | 上述 4 个 media 定向文件合跑 | 1 | `35 passed / 1 failed`（唯一的红就是 #8 那条） |
| 10 | 逐个复算 pin 的 worker + 5 个 guard 模块的磁盘 SHA | 0 | **全部 OK**；worker `69ac9350…` 与 pin 一致；guard 计数 = **5**（§5.5） |
| 11 | 读树里 20 份真实 preview 收据的 `renderer_identity` | 0 | 1 份带身份且**绑定到 preview part**；19 份无身份（旧收据兼容） |
| 12 | 读 `research-template-v2-schema.ts` / `agent-schema.ts` / `product-sqlite-repository.ts` / `nl013-feedback-store.ts` / `agent-driven-a.v2.migration.sql` | 0 | §3.3–§3.4 的全部源码证据 |
| 13 | `git rev-parse HEAD`、`sha256sum` 判据 R2 三个冻结件 | 0 | HEAD 一致；判据**模块** `98c108e7…` 与判据**冻结测试** `87929300…` **未变**；**driver 已变**为 `f4dc8745…`（由预览选择派发，见 §5.7） |

**未运行**：真实 Host、真实渲染 / 重型渲染、宽集（产品套件全量）、PLAN、H5、Route B、GPU、下载 / 网络、任何 DB 写入或迁移、`git add`/commit/push/reset/stash、以及**任何对常量与清单的改写**（我按票面要求「不要替换常量」）。

---

## 5. 发现明细

### 5.1 N-1（高，集成阻断）历史 v2 迁移收据与当前摘要严格相等 ⇒ 改常量会打断既有库

- **事实链**（全部在 §3.3 给出源码出处）：`checks.v2_migration = v2[0]?.migration_sha256 === identity.digest`（严格相等）→ 收据行有 `no_update`/`no_delete` 触发器（不可变）→ 已迁移的库走 `migrateResearchTemplateV2Schema` 的**只校验不重写**分支 → `applyAgentSchema` 在 `product-sqlite-repository.ts:59` 的 `compose` 里**每次开库**都跑它 → 不通过即 `AgentSchemaError`（`AGENT_SCHEMA_DRIFT`）。
- **后果**：**把常量换成新值 ⇒ 每一个已迁移的 v2 库都开不了**（收据里是旧摘要），**而不换 ⇒ 连新库都建不出来**（迁移在写库之前就因漂移拒绝）。**两条路都会断**，除非同时处理「历史收据」。
- **这不是实现缺陷**，而是**方案缺口**：回执 §7 只描述了「改常量」这一步，没有处理被冻结的历史收据。MAIN 必须先做**策略决策**（§6）。
- **严重性**：高。它决定「集成可否放行」这一项的答案。

### 5.2 N-2（高，集成阻断）「一行常量替换」不足：清单必须一并再生成

- **事实**：`verifyV2SourceIdentity`（`research-template-v2-identity.ts:509-529`）在 pin 比对之后还要比对三样：`manifest.files` vs `identity.files`（→ `V2_SOURCE_MANIFEST_DRIFT`）、`manifest.closure` vs `identity.body.closure`（→ `V2_SOURCE_MANIFEST_CLOSURE_DRIFT`）、`manifest.identity_sha256` vs `identity.digest`（→ `V2_SOURCE_MANIFEST_IDENTITY_DRIFT`）。
- **工具的形状**：`tools/build-research-v2-source-identity.ts:63-81` 的再生产物是**两件**（`contracts/agent-driven-a.v2.source-manifest.json` + `research-template-v2-identity.ts` 里的槽位）；`--check` 两件都查，且**清单先查**。
- **实测**：`--check` 报的是 `STALE_…:contracts/agent-driven-a.v2.source-manifest.json`（清单先红）。⇒ **只换常量，清单仍旧 ⇒ 闸门仍红 ⇒ `verifyV2SourceIdentity` 仍抛 ⇒ 新库迁移仍被拒、既有库仍开不了。**
- **最小做法**：用**被授权的工具**再生成两件（不带 `--check`），而不是手改常量；工具本身保证「常量写回不改变身份」这一不动点。

### 5.3 N-3（高，当前树状态）中间态已经把 v2 路径打断

- 我实测的两个定向文件（票面允许的轻量专项）：`research-template-v2-source-identity.test.ts` **6 红**（全是 `V2_SOURCE_IDENTITY_DRIFT:d9da3d01…`），`research-template-v2-schema.test.ts` **8 红**（含「在全新库上落出行与收据」——**新库迁移被拒**；「对既有库幂等」「逐字节保全历史收据」——**既有库校验被拒**）。
- 也就是说：**今天这棵树**（原生字节已落地、pin 与清单未更新）里，v2 迁移与 v2 校验**都是断的**。这与「把常量更新当作事后跟进」的处理方式不相容：常量/清单的再生成**必须**是本票集成的一部分，而不是可选后续。
- 附带一个可观察的**错误优先级变化**：两条「拒绝陈旧 pin / 拒绝清单闭包漂移」的用例现在先撞上 `V2_SOURCE_IDENTITY_DRIFT` 而不是各自期望的漂移码（pin 先于清单被比对）⇒ pin 与清单必须**同时**更新，否则断言的错误码也会错位。

### 5.4 N-4（中，记录）回执 §7 的两处陈述不准确

| 回执原文 | 实测 |
|---|---|
| 「`research-template-v2-source-identity.test.ts` 在此之前会失败 **4** 条（identity 比对与两条漂移用例）」 | **6 条**：publishes an identity… / is not self-referential… / rejects a stale pin and a stale manifest / rejects a manifest whose closure metadata does not match the identity / pins every value the migration writes outside the identity / passes the build gate…（`research-template-v2-schema.test.ts` 另有 **8** 条红，回执未提） |
| 「MAIN 需要把第 276 行的常量换成上表的新值…保证这是一处**一行的常量替换**」 | 漏了**清单**（N-2），漏了**历史收据**（N-1），也未说明**中间态已经打断 v2 路径**（N-3）。另：§7 未指出新值只在「那两个文件的字节不再变动时」成立——这句是对的，但真正需要同时更新的是**两件产物** |

字节级与功能级结论不受影响（覆盖集判断、新摘要值都正确），属**披露与口径**问题。

### 5.5 N-5（低，记录）offline-guard 的 4/5 断言与本票无关

- **断言内容**：`tests/agent-driven/media/offline-guard.test.ts:52-57` 期望 `Object.keys(RENDER_PIN.guard_module_sha256).sort()` 恰好是 **4** 个键；pin 里实际是 **5** 个（多出 `src/host/render/native-render-checkpoints.mjs`）。
- **归属**：回执 §9.7 的 diff 显示**票前基线 pin 里那 5 个键已经都在**（本票只改了 `worker_sha256` 与 `media-process-policy.mjs` 的 SHA，**未增删任何键**）⇒ 该失败**先于本票存在**。我复算：pin 的 worker + 5 个 guard 模块**全部与磁盘一致** ✓，guard 计数 = 5 ⇒ 断言本身过时（不是 pin 错）。
- **实测**：offline-guard **1 红 12 绿**；失败的是「is pinned next to the upstream it stands in front of」；**「is on disk exactly as the pin records it」通过**（逐条核对磁盘字节）——这正是回执 §5 命令 3 所称「pin 与磁盘一致那条现在通过」的那条，我独立确认 ✓。
- **与本票相关吗**：**无关**。本票既未造成，也未修复；它不是本票的放行闸门。但它是 media lane 的一条既有红，应由 MAIN 单独路由（要么改断言、要么改 pin 的键集合——**后者会削弱 checkpoint 路径的守卫覆盖面**，回执的判断正确）。

### 5.6 N-6（低，残余）原生腿能否 BOUND 取决于那次渲染是否经浏览器启动

- 全 checkpoint/缓存命中 ⇒ 没有浏览器启动 ⇒ 列表里没有 chromium ⇒ 不是完整身份 ⇒ 腿 OPEN。
- 树里那份真实收据正是如此：tools 为 ffmpeg+ffprobe、**无 chromium**。
- 判据要求 `chromium` 与 `ffmpeg` **各自具名一次** ⇒ 该腿在那种渲染下仍 OPEN（fail-closed，**不是缺陷**）。本票只保证「没有就是没有」，不补值。

### 5.7 N-7（低，残余）判据侧形状契合；driver 已由另一派发改动（只记录归属）

- **形状契合**：判据侧（driver）读的 `renderer_identity.tools[].{tool,binary_path,binary_sha256}` 与 `artifact_sha256`，与本票写入的形状**逐字段一致**；工具名与判据的 canonical 名一致；路径绝对、摘要小写 64 位十六进制 ⇒ 判据可绑定（§2.2）。
- **driver 的变化（按票面只记录归属）**：driver 的 SHA 从我上一票冻结的 `f59f3f4f…` 变为 **`f4dc8745…`**，mtime **23:52:57** —— 晚于本票 7 个文件写入窗口（23:32–23:35），且**不在本票白名单**内；其内容已换成 `selectPreviewForTask(db, anchor)`（按 **task 锚**选择预览，状态含 `pending`/`refused`/`selected`）⇒ 属**预览选择派发**，**不是**本票改动。**我不据此评价该改动。**
- **本票未触碰判据 R2 的冻结件**：判据**模块** `98c108e7…` 与判据**冻结测试** `87929300…` 复测**逐位未变**；三者中的 **driver 已被预览选择派发改过**（`f59f3f4f…` → `f4dc8745…`），**不是**本票（§4 #13）。

### 5.8 N-8（低，记录）覆盖集判断与新摘要均经独立复算

覆盖集里只有 `media-process-policy.mjs` 与 `prepared-preview.ts`（§3.1）；新摘要 `d9da3d01…c4f` 独立复算一致（§3.2）⇒ 回执 §7 的**技术事实**成立，问题只在**处置方案**（N-1/N-2/N-3）。

---

## 6. 最小兼容方案（票面点名：源码证据 + 最小方案 + 两种校验的严格区分）

### 6.1 先把两种校验分开（这是本方案的关键）

| | **当前代码完整性校验** | **历史不可变迁移收据的身份校验** |
|---|---|---|
| 源码 | `verifyV2SourceIdentity(reader, expected = V2_SOURCE_IDENTITY_DIGEST)`（`research-template-v2-identity.ts:509`） | `checks.v2_migration = v2[0]?.migration_sha256 === identity.digest`（`research-template-v2-schema.ts:512`） |
| 回答的问题 | 「**这棵树**是否仍实现被冻结的那个身份？」 | 「**这个库**是不是被现在跑着的实现迁移的？」 |
| 对象 | 磁盘上的**字节** + 清单 | 数据库里**不可变的历史收据行** |
| 该有多严 | **必须严**：pin 漂移即拒，闸门 `pnpm build` 就是它 | **不该拿「当前 pin」去比**：历史收据记录的是**当时**的实现，与今天跑的实现不同是**常态**，不是伪造 |
| 本票的影响 | 字节变了 ⇒ 身份变了 ⇒ **pin 与清单必须再生成** | 身份变了 ⇒ 库里的旧收据**永远**不等于新身份 ⇒ 严格相等 ⇒ **既有库必断** |

**把这两件事混为一谈，正是「改一行常量就会打断既有库」的成因。**

### 6.2 最小兼容方案（建议 MAIN 采用 B；A 为备选）

**第 0 步（MAIN 决策，不可跳过）**：选定历史收据的处置口径。

- **方案 B（最小、推荐）：身份登记表 —— 把「当前 pin」改成「已发布身份集合」。**
  - **不动任何数据库**：历史收据保持原样。
  - 改动点：把 §6.1 右栏的严格比较，从「与**当前** pin 相等」改为「与**已发布的身份集合**中的某一个相等」；集合里每个身份都带自己的清单（成员与摘要），可审计、可回溯。
  - 性质保留：pin 与清单对**当前树**仍然严格（构建闸门不变）；数据库里出现**未登记**的摘要仍然被拒。
  - 代价：「陈旧实现可检测」变成「未知实现可检测」——这是**策略取舍**，需要 MAIN 明写。
- **方案 A（保持「一张不可变收据」的强不变量）：受审计的收据重签发。**
  - 新增一个**声明式**的 v2.1 操作：备份 → 解除该行的不可变触发器 → 以**当前**身份重写 `migration_sha256` → 重建触发器 → 留下自己的收据之收据。
  - 代价：改 schema/数据路径（触发器与数据），须**另开一票并独立复核**；且必须逐库执行。
- **方案 C（缩小覆盖集）**：把 render/contract 文件移出覆盖集 —— 但覆盖集是**机械核对的运行时导入闭包**，闭包确实到达这两个文件 ⇒ 需要重构闭包长尾，**规模大**，不建议。
- **方案 D（把实现搬出覆盖集）**：回滚这两个文件的字节、另寻实现位置 —— 合同与策略正是该功能该在的地方，**不可行**。

**第 1 步（MAIN 执行，非本票白名单）**：用**被授权的工具**再生成**两件**产物，而不是手改常量：

```
tsx tools/build-research-v2-source-identity.ts        # 写清单 + 写回常量槽（不动点）
tsx tools/build-research-v2-source-identity.ts --check # 必须 exit 0
```

**第 2 步**：按第 0 步的决策处置既有库（方案 B 无需动库；方案 A 需逐库执行并留证）。

**第 3 步（回归闸门）**：至少复跑并要求全绿 —— `research-template-v2-source-identity.test.ts`、`research-template-v2-schema.test.ts`、`tools/build-research-v2-source-identity.ts --check`、本票的 `native-preview-tool-identity.test.ts`（24 条）、`media-process-policy`（3）、`process-group-inheritance`（1）、以及判据 R2 的 `nl011-v2-renderer-identity-verdict.contract.test.ts`（37 条，我上一票冻结的那份）。

### 6.3 一条必须写明的边界

即使第 0–3 步全部完成，**原生腿仍然不是「已证 BOUND」**：只有**那一次渲染确实经浏览器启动**时才会有 chromium（§5.6）。本票不改变这一点，本复核也不签它。

---

## 7. 结论（分项）

### 7.1 原生票审查结论

**通过（有条件）**：本票交付的**实现**——启动前捕获、成功才登记、收尾真重读、同类冲突不择一、不推断、绑定本产物、收据只读校验（旧收据兼容、非法/重复/跨产物拒绝）、argv 与进程控制未退化、pin 指向磁盘——**逐项在源码层核实成立**；24 条新增用例实测全绿；相邻的 4 个定向文件 35 绿 1 红（那 1 红**先于本票存在**）。**条件**：§7.2 的集成项。

### 7.2 集成可否放行（分项）

| 分项 | 结论 | 依据 |
|---|---|---|
| 原生身份的实现与暴露 | ✅ **可** | §2 |
| 与判据的字段/同产物链契合 | ✅ **可**（判据侧未改，形状逐字段一致） | §2.2、§5.7 |
| 覆盖集判断与新摘要 | ✅ **可**（独立复算一致） | §3.1、§3.2、§5.8 |
| **pin 与清单的再生成** | ❌ **不可放行**（回执低估为一行；实际须两件产物，且必须用工具） | N-2（§5.2） |
| **历史 v2 收据的兼容** | ❌ **不可放行**（严格相等 ⇒ 既有库必断；需 MAIN 先定 A/B） | N-1（§5.1）、§6 |
| **当前树状态** | ❌ **不可放行**（v2 路径已断：既有库重开失败 + 新库迁移被拒；6/29、8/10 定向用例红） | N-3（§5.3） |
| Windows 边界 | ℹ️ POSIX-only；Windows 入口经 WSL 才会走到本路径；原生 Windows **无身份**（fail-closed） | 回执 §4（我核对了 `resolveBareCommand` 在 win32 直接不解析） |
| 真实证据 | ℹ️ 树里 1 份真实收据证明绑定成立，但**无 chromium** ⇒ 该腿仍 OPEN | §2.3、§5.6 |
| offline-guard 的 4/5 红 | ℹ️ 与本票无关（票前既有），单独路由 | N-5（§5.5） |

### 7.3 本复核**没有**证明 / **不签**的事

- **不**证明任何一轮真实运行的 renderer 身份已被绑定；**不**证明原生腿可判 BOUND。
- **不**签 NL-011 readiness、**不**签 H5、**不**放行任何阶段、**不**代签判据 R2 独审。
- **不**替换常量、**不**再生成清单、**不**改任何源码、**不**改任何数据库。

---

### 附：证据出处（便于 MAIN 抽查）

| 结论 | 出处 |
|---|---|
| 回执 + 八个候选 SHA 逐位一致 | `sha256sum`（命令 #1） |
| 新摘要独立复算一致 | `tsx /tmp/nl011-native-review/identity.ts`（命令 #2）→ `d9da3d01…c4f`，覆盖 77 文件 |
| 清单先于 pin 变红 | `tools/build-research-v2-source-identity.ts:63-81` + `--check` 实测（命令 #3） |
| 历史收据严格相等 | `research-template-v2-schema.ts:512` |
| 收据不可变 | `contracts/agent-driven-a.v2.migration.sql:43-44` |
| 已迁移库只校验不重写 | `research-template-v2-schema.ts:586-590` |
| 既有库开库即校验 | `agent-schema.ts:38-42` + `product-sqlite-repository.ts:59` |
| 只读审计同受影响 | `nl013-feedback-store.ts:169-171` |
| 新库迁移先验身份 | `research-template-v2-schema.ts:582-586`、`:717-724` |
| 两种校验的区分 | `research-template-v2-identity.ts:509-529` vs `research-template-v2-schema.ts:512` |
| 当前树已断 v2 | 命令 #4（6 红）与 #5（8 红），错误码 `V2_SOURCE_IDENTITY_DRIFT:d9da3d01…` |
| 启动前捕获 / 成功登记 / 收尾重读 / 同类不择一 | `media-process-policy.mjs:171-196`、`:255-263`、`:208-233`、`:283-306` |
| argv 与进程组未动 | `media-process-policy.mjs:8`、`:239-251`；命令 #7 |
| 同产物链 | `preview-prepared-source.ts:573-575`、`:586-587`；driver `:1196-1206`、`:1382` |
| 旧收据兼容 / 重复 / 跨产物 / 非法 | `src/contracts/prepared-preview.ts:127-160`；`created-preview-receipts.ts:45` |
| 真实收据绑定成立、无 chromium | `docs/parallel/lane-media/A-R1-20261111/evidence/prepared-preview-real-1797176347493/receipt.json`（命令 #11） |
| pin 指向磁盘、guard 计数 5 | 命令 #10；`offline-guard.test.ts:52-57`（命令 #8） |
| driver 归属另一派发 | driver SHA `f4dc8745…`、mtime 23:52:57、`selectPreviewForTask(db, anchor)` |
