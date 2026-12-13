# NL-011 多任务预览选择 · 未参与者独立复核 R1

日期：2026-12-14（Asia/Shanghai）
复核者：ClaudeCode worker（Orca Task `task_cb7acbc8cb83` / Dispatch `ctx_3ca65607ae24`），**未参与本票实施**
复核对象：`docs/process/V2_NL011_PREVIEW_SELECTION_WORKER_RECEIPT_R1.md`（SHA `34e43f43cea463f57a5815b48083346a90d955d15975e01977f5e114c2efdc2d`）所述候选
实施根：`C:\workSpace\videoWorkLine\Narralens-agents\main-integration`
依据票：`docs/process/V2_NL011_PREVIEW_SELECTION_REVIEW_TICKET_R1.md`

> **本复核不签 NL-011 readiness，不签 H5，不放行任何阶段，也不代签原生身份的独立外审。**
> 下面所有结论只针对「预览选择的锚定与接线」这一件事。原生身份（`renderer_identity` 的生产与消费）本复核**只核接口消费链**，不评价其实现质量、不代签其独审。

---

## 0. 结论摘要

**在票面范围内通过，附四项风险与两项范围外事实。**

| 核对项 | 结论 | 依据 |
|---|---|---|
| 三件冻结 SHA | **一致** | §1 |
| 快照只读 | **通过** | §2.1，含我在真实只读句柄上的独立复现 |
| 多源歧义 | **通过** | §2.2 |
| 旧任务排除 | **通过** | §2.3 |
| 预算耗尽 | **通过（与票前同形）** | §2.4 |
| 错误分类 | **通过** | §2.5 |
| `previewJobId` 流入 R2 判据与退出逻辑 | **通过（静态连接已证；端到端未证）** | §3 |
| 写入范围「仅接线」 | **通过（逐字节可证）** | §4 |
| 代理字段 / 原生收据的真实读取边界 | **静态连接已证；端到端未证** | §5 |

**没有发现 BLOCKER，也没有发现 MAJOR。** 四项风险全部登记在 §6，其中三项是**既有形状**（票前即如此），一项是**耦合风险**（今天成立，将来可能被绕过）。

---

## 1. 冻结候选核对（任一变化即停 —— 实测全部一致，未停）

| 项 | 票面/回执钉住值 | 实测 | 一致 |
|---|---|---|---|
| 实施根 HEAD | `fe665c32c491d2acc526fa4f05d334e58e436841` | 同 | ✅ |
| 实施回执 `V2_NL011_PREVIEW_SELECTION_WORKER_RECEIPT_R1.md` | `34e43f43cea463f57a5815b48083346a90d955d15975e01977f5e114c2efdc2d` | 同 | ✅ |
| driver（改） | `f4dc8745226886db34fb86359773952eb5145f83d90ed66a5885debccdc314ab`（183 113 B） | 同，同字节数 | ✅ |
| 共享只读函数（新） | `95fc4453c27307d434dd0dc2dd062efb258e1f871c0f23639708154cc3f77411`（6 956 B） | 同，同字节数 | ✅ |
| 合同测试（新） | `8f657c6af5b289063daf807189de6e1bb4b6aabc29e3bd8b39a560e02754cd4c`（10 009 B） | 同，同字节数 | ✅ |
| R2 旧独审用例（**冻结只读**） | `8792930072fb931c5c89e9d7d7df6fa2a224a5d83f26049d6ab3a20248b113a8` | 同 | ✅ |
| R2 判据模块（**冻结只读**） | `98c108e7455bd30619d5de3849e7672d03e9a317a1e11b933ad40b04a9a08853` | 同 | ✅ |

**R2 判据与 R2 旧独审用例确实一个字节都没动** —— 这两件是本票**不得**碰的，而实测它们与 R2 冻结值逐位相同。

---

## 2. 逐项核对

### 2.1 快照只读 —— 通过

**读法**：`selectPreviewForTask()` 在**一个** `BEGIN DEFERRED` … `COMMIT` 事务里读出 source 数量与预览关联；失败时 `ROLLBACK`。句柄由调用方以 `readOnly: true` 打开，模块自己不打开、不写、不执行。

**我在真实只读句柄上的独立复现**（合同测试用的是**内存库**，没有 `readOnly`，因此它**没有**证明这一条）：

```
读只读文件库： BEGIN DEFERRED → SELECT → COMMIT  →  ok，行读出正常
```

`BEGIN DEFERRED` 在 `readOnly: true` 的句柄上**可用** —— 这一点合同测试没有覆盖，是我补的。

**快照性质的独立复现**（两种日志模式各跑一次）：

| 模式 | 事务内第一次读 | 事务内第二次读（中途有别的连接写入第二个 source） | 提交后再读 | 快照是否成立 |
|---|---|---|---|---|
| 默认（rollback journal） | `[src_1]` | —— | —— | ✅ 且**写入方被 `database is locked` 挡住**，比快照更强 |
| **WAL**（生产账本用的模式） | `[src_1]` | `[src_1]`（写入方提交成功） | `[src_1, src_2]` | ✅ 事务内始终只见 `src_1` |

⇒ **"数量与关联来自同一时刻"这条主张成立**，而且在 WAL 下正是本票最需要的形状：第二个 source 在事务期间落库，**这一轮看不见它**，下一轮看得见——于是歧义是在**下一次**读里被拒，而不是在这一轮里被压成一行。

**只读**：`driver` 里新路径的每一处读都仍是 `new DatabaseSync(dbPath, { readOnly: true })`（`findPreviewJob` 内每次轮询新开、用完 `finally` 关闭）；新模块只 `SELECT`。

### 2.2 多源歧义 —— 通过

- 查询是 **LEFT JOIN**：没有预览的 source **留在结果里**，所以 source 的**数量**看得见。
- `rows.length > 1` → `refused / multiple_sources`，**不挑一个**。
- 合同测试用例 3 当场跑了 INNER JOIN 并断言它只剩 1 行（歧义在有人看之前被 JOIN 吃掉），锚定读则拒 —— **缺陷被当面跑出来，不是描述**。
- 我独立复核了 schema 前提：`created_prepared_source.prepared_source_id` 是主键、`created_preview_input.prepared_source_id` 是主键 ⇒ **每个 source 至多一行预览** ⇒ `rows.length` 就是 **source 数量**，JOIN 不会把行数放大。这一点合同测试没有断言，我补了。

### 2.3 旧任务排除 —— 通过

- 选择只以 `s.job_id = ?`（**本轮 task 的 job id**）过滤；同项目旧 task 的 source 的 `job_id` 不同 ⇒ 不在结果里。
- 合同测试用例 1 **同时跑了票前那条按项目、按 job ID 倒序的读**，断言它会取到 `job_zzz_old`（旧 task 的预览），而锚定读取到 `job_aaa_new` ⇒ **缺陷本身被跑出来**。
- 用例 7 补了另一半：本轮 task 一个 source 都没有时，旧读会取到别人的预览，而锚定读**等待**，不借用。

**一个必须写清的边界**：锚定只在**选择**这一层。归因层 `attributeProducers()` 判 `created_preview` 的依据是「该 preview 的 source 的 **project** 与 job 的 project 相符」，**不是**「source 属于本轮 task」。今天 `legJobs` 里只有被选中的那一个 job，所以成立；但**将来若有人往 preview 这一腿再塞一个 job**，旧 task 的预览会在**归因层**被重新计入。⇒ 见 §6 风险 R3。

### 2.4 预算耗尽 —— 通过（与票前同形）

- 轮询上界 `Math.min(Date.now() + budgetMs, bounded.deadline)`：**预算与轮的截止时间双封顶** ✅。
- 只有**一种**状态继续等（`pending`）；`refused` 立即返回（等也不会变）✅。
- 预算耗尽时返回**最后一次读**的结果：最后一次是 `pending` ⇒ 报「没有入队预览」；最后一次是 `unreadable` ⇒ 报「账本读不动」✅ —— 与回执 §4 的描述一致。
- **读失败被记住**：票前是 `catch { /* a busy ledger is polled again */ }`，**整个吞掉**，失败最终以「没有预览」的样子出现；票后失败进入 `last` 并在预算耗尽时被报出来。这条我逐字比对了 diff：**旧代码确实吞，新代码确实记** ✅。

### 2.5 错误分类 —— 通过

四种状态各有各的证据，且**都不是猜测**：

| 状态 | 判据 | 轮的等待 | driver 写出的证据 |
|---|---|---|---|
| selected | 恰好一个 source、项目相符、有预览 | — | 成功路径：`previewJobId` 落位，`legJobs` 记 `created_preview` |
| pending / no_source_yet | 本轮 task 还没有 source | 等 | 预算耗尽：「the preview worker did not enqueue a preview job for the SOURCE_ONLY」 |
| pending / no_preview_yet | source 属于本轮，预览还没入队 | 等 | 同上 |
| refused / multiple_sources | 本轮 task 多于一个 source | **不等** | 「the round's own task prepared more than one source, so no preview of it can be attributed」 |
| refused / project_mismatch | source 属于别的项目 | **不等** | 「the round's own task prepared a source that belongs to another project」 |
| unreadable | 库读不动 | 预算内继续读、**记住失败** | 「the ledger could not be read to select the preview of the round's own task」（带 error） |
| 本轮 task 未知 | `taskJobId`/`projectA` 缺失 | **不等** | 「the round's own draft task is not known, so no preview of it can be selected」 |

**项目比对刻意放在代码里而不是 WHERE 里**：若把项目也写进 `WHERE`，「项目不符」会退化成「零行」，那条独立的拒绝理由就没了 —— 这一点回执写明了，实测代码也如此（`only.project_id !== anchor.project_id`）✅。

**拒绝的力度没有变松**：四种状态都走 `missing(...)` ⇒ 进 `prerequisites` ⇒ `every_leg_reached_a_verdict = prerequisites.length === 0` 为 false ⇒ 该轮失败、退出码非零。**变的是理由被说准了，不是门被放松了** ✅。

---

## 3. `previewJobId` 是否真的流进 R2 判据与退出逻辑 —— 通过（静态连接已证）

我把 `previewJobId` 的去向逐处追到底：

```
选择（锚定）
  └─ previewJobId = selection.job_id                      driver:1996
     ├─ legJobs.push({producer:"created_preview", job_id}) driver:1997
     │    └─ attributeProducers → 只因 preview 的 source 的 project 相符才归入 created_preview
     │       └─ readOutputs → readPreviewReceipts → judgePreviewReceipts
     │          └─ evaluateRound 的 the_preview_receipt_is_verified / every_producer_produced_its_output
     │             └─ verdicts → failed → return exit_code                        ← 退出逻辑
     ├─ readCompositionFacts(..., taskJobId, previewJobId) driver:2381
     │    └─ created_preview_input WHERE job_id = previewJobId，与本轮 task 的 source 比对
     └─ readRendererIdentityFacts(..., previewJobId, ..., taskJobId, ...)  driver:2300
          └─ created_preview_input WHERE job_id = previewJobId → created_preview_receipt
             └─ 收据自身的 job/source/run/project + renderer_identity
                └─ judgeNativeRendererIdentity → judgeRendererIdentity
                   └─ the_renderer_identity_is_bound_to_this_round → verdicts → exit code
```

⇒ **`previewJobId` 确实同时进了 R2 判据与退出逻辑**，而且**判据一侧本来就是锚定的**（它按 `created_prepared_source WHERE job_id = taskJobId` 取本轮 source，再与 preview input 的 source 比对）—— 本票把**选择**这一侧补齐，两侧现在说的是同一件事。

**一处值得肯定的同向性**：R2 判据的原生腿对「本轮 task 准备了多于一个 source」的拒绝，与本票选择层的 `multiple_sources` 拒绝，**是同一个事实的两次独立表达**（判据 `round_source_row_count > 1`；选择 `rows.length > 1`）—— 两处都拒，不会一处拒一处放。

---

## 4. 写入范围「仅接线」—— 通过（逐字节可证）

`docs/execution/nl-011-queue-recovery/` 不在 git 跟踪范围内，所以本票对 driver 的改动**无法**用 `git diff` 呈现。我用**两次回执里印的 diff 链**独立重建了票前字节：

```
R1 原始（重建，SHA a4adf16d…） + R1 回执所印 diff → R1 终值 3ed117d4…（逐位一致）
R1 终值 + R2 回执所印 diff（从回执正文抽取，不引用任何中间产物）→ R2 终值 f59f3f4f…（逐位一致，= 本票票前基线）
```

于是本票对 driver 的改动是**逐字节**可得的：**只有 3 个 hunk**，共 **+61 / −19**：

| hunk | 位置 | 内容 |
|---|---|---|
| 1 | import 段（:153） | 新增 `selectPreviewForTask` / `PreviewAnchor` / `PreviewSelection` |
| 2 | 调用点（:1978） | 传锚点、按四种状态各自 `missing(...)` |
| 3 | `findPreviewJob`（:3001） | 由「按项目查、按 job ID 倒序」改为「按锚点查、只等一种状态、记住读失败」 |

**没有别的**：R2 的判据读取、`aggregateRoundVerdicts` 汇总与退出层、`evaluateRound`、七步 beat 结构、`judgePreReleaseRefusals` 的真实拒绝路径、Host enqueue、PLAN 与 Route B 合同，**全部未落进任何 hunk**。

---

## 5. 两条工具身份的真实读取边界（**静态连接**与**端到端证据**的区分）

### 5.1 代理字段

| 环节 | 现状 | 性质 |
|---|---|---|
| 生产 | `materialization.tool_json` 现在带 `binary_path` / `binary_sha256`（**另一派发**的实现）；`setProxyAndTool` 的持久化形状在无 binary 时**逐字节保持旧的三个字段**，有 binary 时两个字段**一起**写入，半对即拒（`INVALID_RENDERER_TOOL_BINARY_PAIR`） | 静态连接 ✅ |
| 读取 | R2 driver 从**同一行**读 `tool.binary_path` / `tool.binary_sha256`（driver:1330-1331），并把同行的 `proxy_json.sha256` 作为「与身份的绑定物」 | 静态连接 ✅ |
| 判据 | 缺 path 或缺 digest ⇒ **OPEN**（verdicts:1840/1843）；身份与本轮 proxy 摘要不符 ⇒ **REFUSED**（verdicts:1833） | 静态连接 ✅ |
| 端到端 | **无**：没有任何一轮真实运行被观察到带着这两个字段 | ❌ 未证 |

### 5.2 原生预览收据

| 环节 | 现状 | 性质 |
|---|---|---|
| 生产 | 预览收据的 `renderer_identity` 由**我实现的那一票**写入（生产侧由该票负责，**本复核不评价其实现质量**） | — |
| 读取 | R2 driver 从收据 JSON 读 `renderer_identity`（`readRecordedNativeIdentity`）与其自身声明的 job/source/run/project | 静态连接 ✅ |
| 判据 | 两条腿都要求**具名**的 chromium 与 ffmpeg、各带绝对路径与 64 位摘要；缺 ⇒ **OPEN**；与本轮产物不符 ⇒ **REFUSED** | 静态连接 ✅ |
| 端到端 | **无**：树中可见的一次真实预览收据（`docs/parallel/lane-media/A-R1-20261111/evidence/prepared-preview-real-1797176347493/receipt.json`，**另一路**跑的诊断渲染，**不是**本票的验证）里带的是 `ffmpeg` + `ffprobe`，**没有 chromium** ⇒ 按 R2 判据，**原生腿会是 OPEN 而非 BOUND** | ❌ 未证 |

⇒ **两条链都是"静态连接已证、端到端未证"**。原生腿的 chromium 捕获目前只由策略层的**单元用例**（临时目录里的假 headless shell）证明，**没有一次真实浏览器启动被观察到**。这是**原生生产票**该闭合的事，本复核只登记边界，**不代签原生独审**。

---

## 6. 风险登记

| # | 风险 | 级别 | 说明 |
|---|---|---|---|
| **R1** | 轮询起始时若轮的截止时间**已过**，循环一次都不跑，直接返回初值 `pending / no_source_yet`，driver 于是报「没有入队预览」——**而这一次读都没有做过**。 | 低 · **票前同形** | 逐字比对 diff：票前同样是 `while (Date.now() < until)` + 返回 `undefined` + 同一条 missing。**不是本票引入的**，但它是一条「未经检查的断言」路径仍在。实际不可达：beat 5 在轮次早期。 |
| **R2** | `unreadable` 只是**最后一次读**的性质：中途读失败、最后一次读成功且 pending，则失败被遗忘，报「没有入队预览」。 | 低 · **设计如此** | 回执 §4 已如实写明（「若最后一次读失败，报的是读失败」）。最后一次读是真相，所以这是正确的；但读者不应理解成「账本曾经读不动」。 |
| **R3** | **锚定只在选择层**。归因层 `attributeProducers()` 判 `created_preview` 的依据是 source 的 **project** 相符，**不是** source 属于本轮 task。 | 中 · **耦合风险** | 今天 `legJobs` 里只有被选中的那个 job，成立。**将来若有人往 preview 腿再塞一个 job，旧 task 的预览会在归因层被重新计入**，而选择层的锚定救不了。建议在归因层也加一句「source 的 job 必须是本轮 task」，或至少把这条耦合写进 driver 的注释。 |
| **R4** | 两条工具身份链**都只有静态连接，没有端到端证据**；原生腿的 chromium 捕获只有单元用例证明。 | 中 · 范围外 | 见 §5。这是原生生产票与后续真实轮次的事，本复核**不代签**。 |

**两项范围外的树内事实**（不是本票造成，但复核者会看到）：

- `tests/agent-driven/media/offline-guard.test.ts` 有 **1 条失败**（guard 键 5 个 vs 期望 4 个）——**开工前即存在**；本票未动那个键集合，也未动该文件。
- `src/host/agent-driven/research-template-v2-identity.ts` 的 `V2_SOURCE_IDENTITY_DIGEST` 仍是旧值（原生票的受影响冻结字节，待 MAIN 更新），因此 `research-template-v2-source-identity.test.ts` 有 4 条红。

---

## 7. 实际命令与退出码

| # | 命令 | 退出码 | 结果 |
|---|---|---|---|
| 1 | `sha256sum`（driver / 新模块 / 新测试 / R2 旧独审用例 / R2 判据模块 / 实施回执） | 0 | 六项**全部**与票面钉住值逐位一致（§1） |
| 2 | `wc -c`（三件交付物） | 0 | 183 113 / 6 956 / 10 009，与回执 §9 相同 |
| 3 | `git rev-parse HEAD` | 0 | `fe665c32c491d2acc526fa4f05d334e58e436841` |
| 4 | `vitest run --config vitest.config.ts tests/wave2/m3/nl011-v2-preview-selection.contract.test.ts`（**新**定向合同测试） | **0** | `Test Files 1 passed (1)` / **`Tests 8 passed (8)`** |
| 5 | `vitest run --config vitest.config.ts tests/wave2/m3/nl011-v2-renderer-identity-verdict.contract.test.ts`（**旧**定向合同测试，**只读**） | **0** | `Test Files 1 passed (1)` / **`Tests 37 passed (37)`** |
| 6 | `tsc -p docs/execution/nl-011-queue-recovery/tsconfig.driver.json`（**树内 driver tsc**） | **0** | 通过 |
| 7 | 同上 `--listFiles` | 0 | 新模块在程序里**恰好出现一次**（不是被 `include` 漏掉而"看起来通过"） |
| 8 | `node` 探针：只读文件库上跑 `BEGIN DEFERRED` → SELECT → COMMIT | 0 | 可用，行读出正常 |
| 9 | `node` 探针：两种日志模式下测「事务内两次读」的快照性质 | 0 | 默认模式写入方被 `database is locked` 挡住；WAL 模式事务内只见旧快照、提交后才见两行 —— **快照成立** |
| 10 | 回执 diff 链重建（R1 原始 + R1 回执 diff → R1 终值；+ R2 回执 diff → 本票票前基线），再 `diff -u` | 0 | 票前基线 **逐位重建为 `f59f3f4f…`**；本票对 driver 的改动**只有 3 个 hunk，+61 / −19**（§4） |

**未运行（票面明令）**：生产 Host、测试 Host、H5、PLAN、Route B、恢复操作、渲染、下载、宽集、Git 写入（`add`/`commit`/`push`/`reset`/`stash`）、任何代码修改。

**本复核只写了本文一个文件**：`docs/process/V2_NL011_PREVIEW_SELECTION_INDEPENDENT_REVIEW_R1.md`。实施根**零写入**；全部重建与探针都在工作区外的 `/tmp`。

---

## 8. 通过范围（明确边界）

**通过，且仅在以下范围内**：

1. **选择语义**：锚定到本轮 task、同项目旧 task 不被选中、多源歧义被拒、项目不符被拒、两种 pending 是等待而非拒绝、读不动是 unreadable 而非缺失 —— **在内存账本（生产 schema）上成立**，并由我在真实只读句柄上补证了「只读可用」与「快照成立」两点。
2. **接线范围**：对 driver 的改动**只有 3 个 hunk**，R2 判据、汇总与退出层、beat 结构、Host enqueue、PLAN/Route B 合同**全部未动**（逐字节可证）。
3. **消费链（静态）**：`previewJobId` 进入 R2 判据与退出逻辑；代理的 `binary_path`/`binary_sha256` 与原生收据的 `renderer_identity` 各自接到 R2 判据上。
4. **三种定向验证**：新合同测试 8/8、R2 旧独审用例 37/37、树内 driver tsc exit 0（新模块确在程序里）。

**不通过 / 不覆盖（明确声明）**：

- **真实账本上的端到端**：没有在真实 Host 的账本上跑过一轮完整的预览选择；`findPreviewJob` 的轮询路径也没有在真实账本上跑过。**本复核不代签。**
- **两条工具身份链的端到端**：代理腿与原生腿都**没有**被观察到 BOUND；原生腿的 chromium 捕获只有单元用例证明。**本复核只核接口消费链，不评价原生实现、不代签原生独审。**
- **R2 判据本身**：本复核确认它**没被本票改动**（SHA 逐位一致），但**没有**复核它的正确性 —— 那是 R2 独审的事。
- 本复核**不签** NL-011 readiness、**不签** H5、**不放行**任何阶段、**不代签**人验。
