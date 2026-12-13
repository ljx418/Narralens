# NL-011 判据修复 · 未参与者独立复核 R2

日期：2026-12-13（Asia/Shanghai）
复核者：ClaudeCode worker（Orca Task `task_4feef473439b` / Dispatch `ctx_22061f283dd7`），**未参与 R2 实施**
复核对象：`docs/process/V2_NL011_VERDICT_REPAIR_RECEIPT_R2.md` 所记 R2 候选
文档根：`C:\workSpace\videoWorkLine\Narralens`　代码根：`C:\workSpace\videoWorkLine\Narralens-agents\main-integration`
依据票：`docs/process/V2_NL011_VERDICT_REPAIR_RELEASE_R2.md`（MAIN ReleaseAssignment）、`docs/process/V2_NL011_VERDICT_REPAIR_REVIEW_TICKET_R2.md`
独审依据：`docs/process/V2_NL011_VERDICT_INDEPENDENT_REVIEW_R1.md`（SHA `24068fd935ff2a71ea6650e246a1ecfb00bc0eb9272d0e50cf937ae766058d67`，实测一致）

> **本复核只签「判据修复」。** 它**不签** NL-011 readiness，**不签** H5，**不放行**任何阶段，**不代签**任何其它外审结论。
> **F4（原生生产侧）与两条腿的真实执行证据仍然 OPEN**，按票不在本票范围内，本复核逐条保留 NOT_RUN。

---

## 0. 结论摘要

**R2 候选成立：F1 / F2 / F3 / F5 四项按 R1 独审意见确实修好，fail-closed 未被削弱，冻结候选逐位一致，R2 回执所印 diff 逐字节可证，默认闸门实测全绿。**

我在 `/tmp/nl011-r2-review/`（工作区外）独立重做了 R1 独审同款的**反向重建**：从 R2 回执正文抽取它自己的 §9 diff，对 R2 终值 `patch -R`，重建出的字节 SHA **等于** R1 回执 §3 与 R2 票开工闸门钉住的 R1 终值（`6a925a49…` / `3ed117d4…`）。因此 §9 的 diff 就是 R1 终值→R2 终值的**完整**差分，而不是近似基线；据此可以断言这两个文件**除 diff 覆盖的 hunk 外与 R1 逐字节相同**——`evaluateRound`（15 项既有门）与 `judgePreflight`（PLAN 路径）我另行做了逐字节比对，**完全相同**。

关于票面点名的**多源误拒**问题，我的独立结论是：**同一本轮任务在现行生产路径下不可能产生第二个 prepared source**，新增的 `round_source_row_count > 1` 拒绝因此**不是误拒**，而是把一条「靠约定维持、schema 未强制」的不变量变成了显式拒绝（fail-closed 方向）。但我在相邻处发现一条**尚未成为事实、却已埋下**的耦合：driver 取 preview 是**按项目**取的，判据的锚却是**按任务**的——今天轮次只有一个任务故不可见，一旦同一项目出现第二个任务/源，新断言会把**合法**的一轮判成 REFUSED。详见 §3.4。

| 编号 | 严重性 | 一句话 | 本票处置 |
|---|---|---|---|
| **F1**（高） | **已闭合 ✅** | 原生腿「收据自称 job」已改对到**本轮 task job** 命名空间；「source」已锚到本轮 task 自己准备的 source；期望值不再从待验证的收据推导 | 签（§3.1–§3.3） |
| **F2**（中） | **已闭合 ✅** | 合同测试已进仓库默认 `vitest.config.ts` 的 include；实测默认配置 37 条全绿，旧路径已不存在 | 签（§4） |
| **F3**（中） | **已闭合 ✅** | 汇总函数 `aggregateRoundVerdicts()` 已提取到纯判据模块并由 driver **直接使用**；测试测的就是同一个函数 | 签（§5） |
| **F5**（低） | **已闭合 ✅** | 工具名按 canonical 名称**精确**匹配；组合名与重复条目都明确拒绝；兼容规则窄化到唯一一条 | 签（§6） |
| **F4**（中） | **仍 OPEN**（按票后置） | 原生身份的**生产侧**未做：无条件计算 + 具名 `{tool, binary_path, binary_sha256}` 形状 | 不签，留下一票（§7） |
| **R2-记①**（记录） | 新 | R2 回执 §7.1 的用例分组计数 9/11/6/3/5 = **34**，与实测 **37** 不符（字节级与功能级均不受影响） | 记，不阻断（§8.1） |
| **R2-记②**（记录） | 新 | R2 回执 §7 命令 #3 称的「仓库闸门 `tsc --noEmit`」**并不覆盖 driver**（driver 在 `docs/` 下，仓库 tsconfig 的 include 只有 `src/`、`tests/`、`vite.config.ts`）；driver 的真实闸门是树内 `docs/execution/nl-011-queue-recovery/tsconfig.driver.json`，我实测它 **exit 0**（比回执用的 `/tmp` 变体更强） | 记，建议 MAIN 以后用树内闸门（§8.2） |
| **R2-残①**（残余风险） | 新 | driver 取 preview **按项目**（`findPreviewJob`，`ORDER BY p.job_id DESC`），判据锚**按任务**；同项目一旦出现第二个任务/源，合法轮次会被新断言判 REFUSED | 留作下一票的可选收紧（§8.3） |
| **R2-残②**（残余风险） | 新 | `created_prepared_source` **没有** `UNIQUE(job_id)`；「一任务一源」靠约定维持；store 自己的 `byJob()` 用 `.get()` 会静默取任意一行 | 记（§8.4） |

---

## 1. 冻结候选核对（任一变化即停 —— 实测全部一致，未停）

| 项 | 票面/回执钉住值 | 实测 | 一致 |
|---|---|---|---|
| 实施根 HEAD | `fe665c32c491d2acc526fa4f05d334e58e436841` | 同 | ✅ |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts` | `f59f3f4f07de824df0e53d55870483ec88b18fb87e91ecea6059e0d66a0a4e56` | 同 | ✅ |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts` | `98c108e7455bd30619d5de3849e7672d03e9a317a1e11b933ad40b04a9a08853` | 同 | ✅ |
| `tests/wave2/m3/nl011-v2-renderer-identity-verdict.contract.test.ts` | `8792930072fb931c5c89e9d7d7df6fa2a224a5d83f26049d6ab3a20248b113a8` | 同 | ✅ |
| 文档根 `docs/process/V2_NL011_VERDICT_REPAIR_RECEIPT_R2.md` | `1c4e7ef7d7103ef25be37d2914b4bcb0d64386bd1a82a84a1a43545979c05863` | 同 | ✅ |
| R1 回执 `V2_NL011_VERDICT_WORKER_RECEIPT_R1.md` | `582ece3b66c3cec0d36de2cf94e4dba5335a5680a2ef066f7995a2f323324cc8` | 同 | ✅ |
| R1 独审回执 `V2_NL011_VERDICT_INDEPENDENT_REVIEW_R1.md` | `24068fd935ff2a71ea6650e246a1ecfb00bc0eb9272d0e50cf937ae766058d67` | 同 | ✅ |

### 1.1 回执所印 diff 的可证性（我独立重建，未采信回执自述）

两个源码文件在 git 中**未被跟踪**（`git ls-files | grep -c nl-011-queue-recovery` = **0**），`git diff` 无基线。我按 R1 独审的同款方法在 `/tmp/nl011-r2-review/` 重做：

```
# 从 R2 回执 §9.1 / §9.2 的 ```diff 块抽取，文件头改写为工作副本名
patch -R -p0 < verdicts.ts.diff
patch -R -p0 < driver.ts.diff
sha256sum verdicts.ts driver.ts
```

重建结果：

```
6a925a49f9bcee1821278dc06897e35d25df3a3d1c99fdb0891020c814f14612  verdicts  ← R1 回执 §3 钉住的 R1 终值
3ed117d410aac67bd00fb649a892b13afac0c4a5d0fa243795d528a9a2b9a99c  driver   ← R1 回执 §3 钉住的 R1 终值
```

**与 R1 终值逐位相同。** 因此 §9 的 diff 是针对**确切 R1 终值字节**的完整差分；由此可断言这两个文件除该差分外**未被改动**。

### 1.2 差分规模与「未动的东西」

| 项 | R2 回执 §8.2/§7 命令 #7 | 我的实测 | 一致 |
|---|---|---|---|
| verdicts 差分 | +174 / −32 | **+174 / −32** | ✅ |
| driver 差分 | +60 / −36 | **+60 / −36** | ✅ |

| 「没动」的对象 | 我的核法 | 结果 |
|---|---|---|
| `evaluateRound`（15 项既有门） | 抽出 R1 终值与 R2 终值两版的函数体逐字节比对 | **完全相同**（`3c074fbe6112d4ed` = `3c074fbe6112d4ed`） |
| `judgePreflight`（PLAN 判据） | 同上 | **完全相同**（`094eed91711fa9e2` = `094eed91711fa9e2`） |
| PLAN / preflight 调用区 | R2 差分的 6 个 hunk 的行号是 R1 侧的 `132 / 1284 / 1327 / 1366 / 2441 / 2489`，**无一落在** preflight/PLAN 区（R1 侧 `1600/1603`） | ✅ |
| 代理腿判据 | R2 差分的 9 个 hunk 全部在 `≥1629`（原生腿与汇总），代理腿函数体未出现在差分中 | ✅ |

汇总后既有门数：`evaluateRound` **15** + driver 级 **3** + 身份 **1** = **19** 项，与 R1 独审更正后的口径一致（R2 回执 §8.4 亦采此口径）。

### 1.3 写入范围（实施根）

`find . -newermt "2026-12-13 22:50" -type f`（排除 `node_modules`/`.git`）在实施根命中**恰好 3 个文件**，与回执 §8.1 一致：

```
./docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts   (mtime 23:08:19)
./docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts (mtime 23:07:55)
./tests/wave2/m3/nl011-v2-renderer-identity-verdict.contract.test.ts         (mtime 23:08:43)
```

未触碰（mtime 早于本票窗口，可证）：`vitest.config.ts`（2026-11-09）、`package.json`（2026-12-10）、`src/contracts/prepared-preview.ts`（2026-11-11）、`src/host/render/native-render-checkpoints.mjs`（2026-12-04）。旧测试路径 `docs/execution/nl-011-queue-recovery/nl011-v2-renderer-identity-verdict.contract.test.ts` 在磁盘上**已不存在**（目录列表无此文件）。

`git status --porcelain | wc -l` = **468**（R1 独审记 467，+1 即新增的 `?? tests/wave2/m3/nl011-v2-renderer-identity-verdict.contract.test.ts`；`docs/execution/nl-011-queue-recovery/` 整个目录本就未跟踪，删旧文件不改变条目数）。HEAD 未动；无 reset/stash/commit/push。

### 1.4 复核期间的**并发写入**（如实记录；不是本次复核所为）

**本复核对实施根零写入**，全部重建与直调在 `/tmp/nl011-r2-review/`。但在我完成 §1.3 的测量之后、**写完本文件之前的 23:25:56**，实施根出现了**第四个**被修改的文件：

```
src/host/materialize/proxy-renderer.ts   mtime 2026-12-13 23:25:56   git diff --stat: 94 insertions(+), 38 deletions(-)
```

我复核其内容：这是**代理腿的生产侧**改动 —— `ProxyToolHost` 的 tool 记录从 `{profile_id, version, argv_is_fixed}` 扩展出 `binary_path` 与 `binary_sha256`（并把 ffmpeg 的版本查询改为经由绝对路径），即 R2 回执 §11 第 2 条所描述的那一票（代理腿补 binary）。**它不是本次复核写的，也不属于本冻结候选。**

对本复核结论的影响：**无**。

- 三个冻结候选的 SHA 与 HEAD 在并发写入后**复测仍逐位一致**（`f59f3f4f…` / `98c108e7…` / `87929300…` / `fe665c32…`）；
- 我的结论针对的是**判据与接线**，判据文件未被触碰；
- 工作树条目数由 468 变为 **469**（+1 即该文件），这是并发的另一写入者所致，**不是**本复核造成的状态变化。

**给 MAIN 的提示**：代理腿生产侧正在**与本独审并行**推进，代理腿的最终状态（是否 BOUND）**必须**在那一票的独立复核里判定，**不得**用本文件的「代理腿 OPEN」快照代替。本文件的结论只覆盖**判据修复**。

---

## 2. 两条实际生产路径与收据键（按票面要求逐条读生产代码，不看夹具）

### 2.1 TASK 路径（准备源）

```
POST /api/agent/v1/projects/{id}/tasks
  → created_task_input（job_id PK，UNIQUE(project_id,run_id,plan_version,step_id,execution_attempt)）  src/host/agent-driven/created-task-store.ts:117-124
  → created_task_prepared（job_id PK，fact 不可变）                                                          created-task-store.ts:125-133
  → finishPrepared 的 settle 内 #prepared.register(...)                                                     created-draft-processor.ts:176
  → created_prepared_source（prepared_source_id PK；**job_id 无唯一约束**）                                created-prepared-source-store.ts:21-42
```

要点：
- 任务输入**不可变**（`created_task_input_no_update/no_delete` 触发器），`run_id` 写入的就是该任务 request 的 `execution.run_id`（`created-task-store.ts:429`）。
- 每个任务的**准备事实只有一份且不可变**：`created_task_prepared.job_id` 是主键，`recordPrepared` 对「同一 job 的不同事实」直接 `IDEMPOTENCY_CONFLICT`（`created-task-store.ts:444-460`）。
- `created_prepared_source` 的身份是 `digest{project_id, job_id, request_digest, fact_digest}`（`created-prepared-source-store.ts:118-134`）；这三项对同一 job 都是不可变的。

### 2.2 PREVIEW 路径（预览与其收据）

```
created-preview-worker.#enqueue()
  → 选 created_prepared_source 中「还没有 preview input」的源                created-preview-worker.ts:95-100
  → 自建一个 job：'job_'+randomUUID()，kind 'render'                        created-preview-worker.ts:106-109
  → INSERT INTO created_preview_input(prepared_source_id, job_id, principal_id)   （prepared_source_id 为主键 ⇒ 一源一预览）
  → 渲染完成后写收据：created_preview_receipt（prepared_source_id PK ⇒ 一源一收据）
```

**收据键**（`src/contracts/prepared-preview.ts:41-56`）：`project_id` / `run_id` / `plan_version` / `step_id` / `execution_attempt` / **`prepared_job_id`** / **`prepared_source_id`** / `source_digest` / `plan_digest` / `rights_digest` / `producer_attempt` / `fps` / `frame_count` / `parts` / `receipt_digest`。

- 合同里**没有** preview job 字段 → 「收据自称 job」只能是**准备源的那个 job**。✓ 与 R1 独审 F1 的事实一致，也与 R2 的修法一致。
- 合同里**没有** `renderer_identity` 字段 → 原生腿今天必然 OPEN（F4 未做，见 §7）。

**Host 自己的收据校验**（`src/host/agent-driven/created-preview-receipts.ts:41-46`）已经把收据与源绑死：

```
mapping.job_id               !== receipt.prepared_job_id   → changed()
mapping.project_id           !== receipt.project_id        → changed()
mapping.execution.run_id     !== receipt.run_id            → changed()
mapping.prepared_source_id   !== receipt.prepared_source_id → changed()（外键 + PK）
```

### 2.3 结论（F1 的方向正确、可满足）

`receipt.prepared_job_id` **确实是 task job 命名空间**（Host 自己就是这么校验的）；R2 把它与**本轮 task job** 比对，是**同命名空间、可满足**的比对。R1 指出的「跨命名空间恒不可满足」在 R2 已被消除。

---

## 3. 本轮 run / project / source 的**独立锚点**（期望值不得来自待验证的收据）

### 3.1 R2 的锚点及其来源

| 期望值 | R2 取自 | 是否独立于待验证对象 |
|---|---|---|
| `task_job_id` | driver 自己那一轮的任务 job（`driver:1887`） | ✅ 与收据无关 |
| `round_source_id` | `SELECT prepared_source_id FROM created_prepared_source WHERE job_id=?`（本轮 task job）→ **取全部行**，行数 1 才取值（`driver:1343-1349`） | ✅ 不是从收据推导 |
| `round_source_row_count` | 同上的行数（0 / >1 都明确拒绝） | ✅ |
| `round_run_id` | `SELECT run_id FROM created_task_input WHERE job_id=?`（本轮 task 行）→ `driver:1350-1352` | ✅ 本轮任务自己的行 |
| `round_project_id` | 本轮创建的项目（`driver:1294`，来自 `projectA.project_id`） | ✅ |
| `preview_input_source_id` | `SELECT prepared_source_id FROM created_preview_input WHERE job_id=?`（被选中的 preview 输入行） | ✅ 独立读出，并**另行**与 `round_source_id` 比对 |

收据本身是按 **preview 输入行的 source id** 去查的（`driver:1370-1371`），然后读收据**自己的**四个声称（`receipt_job_id` / `receipt_source_id` / `receipt_run_id` / `receipt_project_id`，`driver:1383-1386`），再与上表的期望值比对（`verdicts:1903-1915`）。**期望值一条都不是从收据推导的** → 满足票面「不从待验证收据推导期望值」。

### 3.2 一处**改善**（R2 无意或有意，值得记下）

R1 里 `round_run_id` 是在「有 preview job」的分支里读的，因此没有 preview 时 run 恒为 null。R2 把这次读取**移到了 task 锚点块**（`driver:1341-1356`），于是 run 这一项**不再依赖 preview 是否存在**——这正是票面要的「本轮 run 的独立锚点」。`read_error` 的合并也从覆盖改为 `??`（先到先得），不会丢错。

### 3.3 「原生生产是否可能为同一本轮任务产生多源」——票面点名的问题

**结论：不可能。新增的 `round_source_row_count > 1` 拒绝在现行生产路径下不可达，因此不是误拒。** 证据链（全部来自实施根当前源码）：

1. `created_prepared_source` 的 DDL（`created-prepared-source-store.ts:21-42`）**没有** `UNIQUE(job_id)` → 约束上允许多行。（见 §8.4 残余风险）
2. 但**全树只有一处生产 INSERT**：`created-prepared-source-store.ts:190`，它只被 `register()` 调用（`:172-205`）。
3. `register()` 的**唯一生产调用点**是 `created-draft-processor.ts:176`，位于 `finishPrepared` 的 settle 回调里 —— 与「完成该任务 Job」**同一事务**（`created-task-store.ts:470-479`）。事务回滚则行也不落。
4. 传给 `register()` 的 `fact_digest` 是 `canonicalDigest(preparedFact)`，而 `preparedFact` 来自 `created_task_prepared`（`job_id` 主键、不可变），`recordPrepared` 对「同一 job 的不同事实」直接冲突拒绝（`created-task-store.ts:444-460`）。**同一 job 不可能有第二个不同的 fact**。
5. `request_digest` 来自不可变的任务输入行；`project_id` 来自同一任务的 request。
6. 结论：身份 `digest{project,job,request_digest,fact_digest}` 对同一 job 唯一 → `register()` 幂等返回同一行 → **一 task job 一 prepared source**，是**当前生产路径的结构性事实**，不是巧合。
7. 旁证：`created_task_input` 的 `UNIQUE(project_id,run_id,plan_version,step_id,execution_attempt)`（`created-task-store.ts:123`）意味着同一 run 的同一步同一次尝试只有一个 task job。

**因此新增断言的性质是**：把「一任务一源」这条**靠约定维持**的不变量，升级成**显式拒绝**（歧义即拒绝，票面口径「零行/歧义结果明确拒绝」）。这是**收紧**，方向与 fail-closed 一致；而且比 store 自己的读法更严 —— `CreatedPreparedSourceStore.byJob()` 用 `.get()`（`created-prepared-source-store.ts:216-221`），多行时会**静默取任意一行**，而新判据改为**读全部行、歧义即拒**。

### 3.4 相邻的、**尚未成为事实**的耦合（残余风险，见 §8.3）

driver 取 preview 的方式是**按项目**而不是按任务（`driver:2979-2999`）：

```sql
SELECT p.job_id FROM created_preview_input p JOIN created_prepared_source s
  ON s.prepared_source_id=p.prepared_source_id WHERE s.project_id=? ORDER BY p.job_id DESC LIMIT 1
```

而新判据的锚是**按任务**的（`preview_input_source_id` 必须等于本轮 task 的 `round_source_id`）。

- **今天不会发生**：本轮只 post **一个** draft task（`driver:1883`，模板 `local-short-film`，`driver:2937`），且项目 A 是本轮新建的 → 项目里只有一个源、一个预览。
- **将来会咬人**：preview worker 对 `step_id ∈ {sample, first_chapter}`（以及 `personal-research-film` 的 `chapters`）都会各起一个预览（`created-preview-worker.ts:99-100`）。同一个项目一旦出现第二个任务/源，`findPreviewJob` 取到的预览可能属于**另一个任务的源**，新的「the preview was not spawned from this round's prepared source」就会把一轮**合法**轮次判成 REFUSED。仍然 fail-closed（不会误绿），但会**误拒**。
- 顺带一条既有性质（非本票引入）：`ORDER BY p.job_id DESC` 排的是 `'job_'+uuid`，**不是时间序**；预览多于一个时，取到哪一个是任意的。
- 更稳的写法（**属下一票，本票不改代码**）：按 `created_preview_input JOIN created_prepared_source WHERE s.job_id = taskJobId` 取预览，与锚同域。

### 3.5 本轮原生腿的可达性总账（今天仍非 BOUND，预期状态）

| 事实 | 出处 | 后果 |
|---|---|---|
| 收据合同无 `renderer_identity` 字段 | `src/contracts/prepared-preview.ts:41-56` | driver 的 `readRecordedNativeIdentity` 读到 `undefined` → `tools: []`（`driver:1220-1223`）→ 原生腿 **OPEN**（missing） |
| `tool_json` 无 `binary_path` / `binary_sha256` | R1 独审实测 `materialization-store.ts:460` / `proxy-renderer.ts:309`（**我未重复该行**；R2 未触碰该文件，但复核期间该文件已被**并发**改写，见 §1.4） | 代理腿 **OPEN**（missing）—— **这是复核时刻的快照** |
| OPEN 与 REFUSED 同等阻断 | `verdicts:1952-1954`、`aggregateRoundVerdicts`（`verdicts:2031-2041`） | 两条腿都 OPEN ⇒ 整轮仍被阻断 |

**这是预期状态，不是缺陷**：判据侧的接线与极性已就位，等 F4 生产侧把证据写出来。

---

## 4. F2：合同测试是否真的进了默认闸门（实测）

`vitest.config.ts` 的 `include` 是 `["tests/**/*.test.{ts,tsx}"]`（本票**未改**该文件，mtime 2026-11-09）。新测试位于 `tests/wave2/m3/`，落在 include 内 → 默认闸门直接收录。

实测（见 §9 命令 #1、#4）：

- 默认配置下新文件 **37 passed**，`Test Files 1 passed (1)`；
- 旧路径在默认配置下 **`No test files found`（exit 1）** —— 直接反证旧位置已不在闸门外、测试确实搬进了 `tests/`。

**F2 闭合。** 附注：R1 独审 §3 建议的「落进 `tests/`」的 lane 白名单被采纳，且**没有**改 `vitest.config.ts`/`package.json`（mtime 证据见 §1.3）。

---

## 5. F3：接线（汇总、失败记录、退出码）是否有自动化覆盖

### 5.1 提取与接线

| 复核点 | 出处 | 结论 |
|---|---|---|
| 汇总函数在**纯判据模块**里 | `verdicts:2021-2042` `aggregateRoundVerdicts` | ✅ 与票面「提取到现有纯判据模块」一致 |
| driver **直接使用**该函数 | `driver:135` 导入；`driver:2474` 调用 | ✅ 不是自己另写一份 |
| `summary.json` 的 `verdicts` | `driver:2484` `const verdicts = aggregated.verdicts;` → `driver:2486-2512` 写入 | ✅ 同一对象 |
| `summary.json` 的 `failures` | `driver:2485` `const failures = aggregated.failures;` | ✅ 同一对象 |
| 身份证据仍在 summary 里 | `driver:2507` `renderer_identity: { facts, verdict }` | ✅ 保留可追溯性 |
| 退出码 | `driver:2516` `const failed = aggregated.failed;` → `driver:2518` `return aggregated.exit_code;` | ✅ 由**同一个函数**给出 |
| 既有门未增删 | `driver_verdicts` 仍是那 3 项；`round_verdicts` 仍是 `evaluateRound` 原样 | ✅ |
| PLAN 行为 | 见 §1.2 | ✅ |
| 无 Host | 纯判据模块运行期 import 只有 `MEDIA_RESOURCE_KINDS`（`src/host/media-admission.ts:30`，该文件**零 import**，只是一个冻结常量数组）、`REQUIRED_PREVIEW_SLOTS`（`nl011-v2-preview-receipts.ts`，只 import `canonicalDigest` 与一个 type-only `node:sqlite`）、以及一个 type-only import | ✅ 无 DB、无 Host、无网络 |

### 5.2 「一个函数产出四件不能漂移的东西」——我实测了它的真实输出

我用 `tsx` 直接调用 `aggregateRoundVerdicts`（工作区外的 `/tmp` 脚本，纯函数、无 Host），喂进**今天树里的真实状态**（代理腿只有横幅、原生腿没有身份）：

```json
{
  "verdict_names": 6,
  "verdicts": { "…5 项既有门…": true, "the_renderer_identity_is_bound_to_this_round": false },
  "failures": [
    "budget: the capacity is two",
    "renderer-identity: proxy: the proxy renderer's exact binary path is not recorded",
    "renderer-identity: proxy: the proxy renderer's exact binary digest is not recorded",
    "renderer-identity: native: the prepared preview's receipt carries no renderer identity"
  ],
  "failed": ["the_renderer_identity_is_bound_to_this_round"],
  "exit_code": 1
}
```

即：**失败记录逐条带理由（不是只数一个布尔）**、**失败名被点名**、**退出码 1**，且不存在「失败但退出 0」的路径（`failed` 由合并后的 verdicts 逐项算出，`exit_code = failed.length === 0 ? 0 : 1`，`verdicts:2040-2041`）。

### 5.3 覆盖情况与残留

合同测试的 5 条汇总用例（全绿 / OPEN→exit 1 / REFUSED→exit 1 / 别的门失败→exit 1 / 不可翻绿）**测的就是 driver 调用的那个函数** → 「被测的就是在跑的」成立。

**残留（如实记录）**：driver → `summary.json` → 进程退出码这条**端到端**路径仍然只有**静态复核**（没有任何测试 import driver；import 它就会起 Host）。这与票面口径一致（「静态复核 driver 调用、summary 写入和 return，避免引入真实 Host」），因此 **F3 按票闭合**；但 MAIN 应知道：**接线端到端仍无人守护**，只有「汇总函数本身」被自动化覆盖。

---

## 6. F5：工具名的**精确**匹配（票面点名核对）

规则（`verdicts:1654-1680`）：

```ts
RENDERER_IDENTITY_TOOL_ALIASES = { chromium: ["chromium", "chromium-headless-shell"], ffmpeg: ["ffmpeg"] };
canonicalRendererTool(name)  // trim + toLowerCase 后【完全等于】某个别名 → canonical；否则 null
combinedRendererTool(name)    // 不是任何别名，但【同时提及】≥2 个 canonical 名 → 组合名
```

判定（`verdicts:1916-1944`）：

| 情况 | 结果 | 理由串 |
|---|---|---|
| `chromium` + `ffmpeg` 两个**不同**条目，各带绝对路径与摘要 | **BOUND** | — |
| 只列 ffmpeg | REFUSED | `names no chromium` |
| 只列 chromium-headless-shell | REFUSED | `names no ffmpeg` |
| 同一工具列两次 | REFUSED | `names ffmpeg twice`（chromium 重复同理） |
| `chromium+ffmpeg` 组合名 | REFUSED | `combined tool` + `names no chromium` + `names no ffmpeg` |
| `FFMPEG`（大小写） | 视为 `ffmpeg`（trim+lowercase 后全等） | — |
| `ffprobe` | **不具名任何工具**；它不属任何别名、也不构成组合名 → 不计入两项要求 | 作为额外条目仍需自带绝对路径与摘要，否则 `no absolute binary` / `no digest` |

**F5 闭合**：不再是子串包含；组合名与重复条目都被明确拒绝；兼容规则**唯一且窄化**（`chromium-headless-shell` → `chromium`，因为渲染器真正拉起的就是 headless shell —— 见 §7 中 `nativeRuntimeIdentity` 解析 `chromium_headless_shell-*` 目录的事实）。

一条**对下一票有用**的口径：判据**不禁止额外工具**（如 `ffprobe`），只要求两个必备工具**各出现且仅出现一次**。F4 生产侧若把 `ffprobe` 一并写进去（当前 `nativeRuntimeIdentity` 就产出 `ffmpeg` 与 `ffprobe`），不会因此被判不合格。

---

## 7. F4：原生生产侧**仍 OPEN**（按票后置；我独立复核了实况）

| 事实 | 出处 | 与 R2 回执 §6 的一致性 |
|---|---|---|
| `nativeRuntimeIdentity` 的 `tools` 只有 `{ffmpeg: <sha256>, ffprobe: <sha256>}` —— **只有摘要，没有绝对路径**（`realpath` 被丢进了 `fileDigest`） | `src/host/render/native-render-checkpoints.mjs:82-109` | 一致 |
| **chromium 根本不在 `tools` 里**，只在 `browsers: {bytes_sha256, metadata_sha256}` —— 整棵浏览器安装树的**聚合摘要**，不是具名二进制的 path+digest | 同上 | 一致 |
| 唯一调用点在 `if(checkpointed){…}` 分支内；非 checkpoint 路径 `if(!checkpointed) result = await renderModule.render(…)` **根本不计算** runtime identity | `src/host/render/openfilm-render-worker.mjs:361-365` | 一致 |

**因此下一票要做的不是「落盘」，而是「无条件计算 + 形状扩展」**：① 在预览渲染路径上无条件计算；② 形状扩成具名的 `{tool, binary_path(绝对), binary_sha256}`，chromium 从聚合树摘要改成**具名二进制**身份；③ 随产物写进预览收据的 `renderer_identity`。

**R2 回执 §6 的口径更正成立**：R1 回执 §9.2「能力已在树内，缺的只是落盘通道」确实低估了工作量；R2 按实况改写，而 **R1 回执保持原字节**（我实测 `582ece3b…` 未变）。

---

## 8. 本次复核的新发现

### 8.1 R2-记①（记录级）：回执 §7.1 的分组计数与实测不符

R2 回执 §7.1 列「代理腿 9 / 原生腿 11 / 工具命名 6 / 跨腿与极性 3 / 汇总与退出码 5」，合计 **34**；实测总数 **37**，实际分组为 **9 / 12 / 8 / 3 / 5**（我逐条列出 37 个 `it(...)` 标题核对）。**字节级与功能级均不受影响**（总数 37 与实测一致），属计数口径问题——与 R1 独审的 F6 同类。**不阻断。**

### 8.2 R2-记②（记录级）：仓库默认 `tsc --noEmit` **不覆盖 driver**

仓库 `tsconfig.json` 的 `include` 是 `["src/**/*.ts", "src/**/*.tsx", "tests/**/*.ts", "tests/**/*.tsx", "vite.config.ts"]`。driver 位于 `docs/execution/…` 下，**没有任何 `src/` 或 `tests/` 文件 import 它**，因此它**不在** `tsc --noEmit` 的程序里。我用 `tsc --noEmit --listFiles` 实测：程序内含 9 个 `nl-011-queue-recovery` 文件（verdicts、freeze、project-ledger、guards、claim-observer、preview-receipts、isolated-host 等），**独独不含 `nl011-v2-materialize-host-driver.ts`**。

后果：R2 回执 §7 命令 #3 标称的「仓库闸门 `tsc --noEmit`」**不构成 driver 的类型证据**（它只覆盖了 verdicts 模块，因为新测试 import 了它）。driver 的真实闸门是**树内**的 `docs/execution/nl-011-queue-recovery/tsconfig.driver.json`（其文件头自己就写明「仓库自己的 tsconfig 只包含 src/ 与 tests/，所以 driver —— 住在 docs/execution/ 下 —— 从来没有被编译过」）。

我改跑**树内闸门**（比回执用的 `/tmp` 变体更强，且不落任何临时文件）：

```
$ ./node_modules/.bin/tsc -p docs/execution/nl-011-queue-recovery/tsconfig.driver.json
EXIT=0        # 无输出
```

**结论不变、证据更强**：driver 及其 8 个同目录模块类型检查通过。**建议 MAIN 后续一律以树内闸门为准**，不要再用 `/tmp` 变体（`/tmp` 的 tsconfig 不在树内，MAIN 无法复核）。

### 8.3 R2-残①（残余风险）：preview 的取法是**项目域**，锚是**任务域**

见 §3.4。今天不可见（一个项目一个任务），将来同一项目出现第二个任务/源时会把合法轮次判成 REFUSED。**不阻断本票**（今天不可达、方向是 fail-closed），但建议下一票把 preview 的取法改成与锚同域（`WHERE s.job_id = taskJobId`）。

### 8.4 R2-残②（残余风险）：「一任务一源」**没有 schema 约束**

`created_prepared_source` 的 `job_id` 无 `UNIQUE`，而 store 自己的 `byJob()` 用 `.get()` 在多行时**静默取任意一行**（`created-prepared-source-store.ts:216-221`）。今天靠 §3.3 的结构事实保证唯一；R2 的新断言把歧义变成显式拒绝（**好**），但 store 侧的读法仍是静默的。若下一票要更彻底，可考虑：① 在 `created_prepared_source` 上加 `UNIQUE(job_id)`（**属生产 DDL/迁移，本票不得动**），或 ② 让 `byJob()` 与新判据一样对多行显式报错。

### 8.5 我**没有**发现的项（明确记录，避免被误读为「已查且无问题」）

| 检查项 | 结果 |
|---|---|
| 是否存在任何能绕过判据、让失败轮次退出 0 的路径 | **未发现**。`failed` 由合并后的 verdicts 逐项算出；`aggregateRoundVerdicts` 之外没有第二处决定退出码 |
| 是否有任何地方用「横幅/缓存/计划文件/调用者布尔」补身份 | **未发现**。代理腿的 `version` 只用于拒绝 `"unknown"`；原生腿的 `tools` 只来自收据的 `renderer_identity` |
| 是否存在**旧的**事实字段名残留（`job_id` / `prepared_source_id` 作为原生事实） | **未发现**。全仓 `NativeRendererIdentityFacts` 的消费者只有 driver 与新测试两处，均已同步 |
| 是否有其它文件消费原生事实 API 而被改坏 | **未发现**。同目录其它 verdict 消费者（claim-observer / project-ledger）实测 38 条全绿（§9 命令 #5） |

---

## 9. 我独立复跑的命令结果（全部纯判据 / 静态 / 类型；无 Host、无渲染、无下载、无提交）

| # | 命令 | 退出码 | 结果 |
|---|---|---|---|
| 1 | `./node_modules/.bin/vitest run --config vitest.config.ts tests/wave2/m3/nl011-v2-renderer-identity-verdict.contract.test.ts` | **0** | `Test Files 1 passed (1)` / **`Tests 37 passed (37)`** —— **仓库默认配置** |
| 2 | `./node_modules/.bin/vitest run --config vitest.config.ts tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts` | **0** | `Test Files 1 passed (1)` / **`Tests 41 passed (41)`** —— 既有独审用例未回归 |
| 3 | `./node_modules/.bin/tsc --noEmit` | **0** | 无输出（**注意：此闸门不覆盖 driver**，见 §8.2） |
| 4 | `./node_modules/.bin/vitest run --config vitest.config.ts docs/execution/nl-011-queue-recovery/nl011-v2-renderer-identity-verdict.contract.test.ts` | **1** | `No test files found` —— 旧路径已不在闸门外（F2 的直接反证） |
| 5 | `./node_modules/.bin/vitest run --config vitest.config.ts tests/agent-driven/integration/nl-011-v2-claim-observer.test.ts tests/agent-driven/integration/nl-011-v2-project-ledger.test.ts` | **0** | `Test Files 2 passed (2)` / **`Tests 38 passed (38)`** —— 同模块的其它消费者未回归（无 Host、无媒体） |
| 6 | `./node_modules/.bin/tsc -p docs/execution/nl-011-queue-recovery/tsconfig.driver.json` | **0** | 无输出 —— **driver 与其 8 个同目录模块的类型闸门**（树内闸门，强于回执的 `/tmp` 变体） |
| 7 | `sha256sum`（4 个冻结候选 + R1 回执 + R1 独审回执） | 0 | 6 项**逐位一致**（§1） |
| 8 | 抽取 R2 回执 §9 diff → `patch -R` → `sha256sum` | 0 | 重建出的 R1 终值 SHA **等于** R1 回执 §3 钉住值 —— **§1.1** |
| 9 | `diff -u`（R1 终值 vs R2 终值）计数 | 1（有差异，符合预期） | verdicts **+174 / −32**；driver **+60 / −36** —— 与回执一致 |
| 10 | `find . -newermt "2026-12-13 22:50" -type f`（实施根，排除 `node_modules`/`.git`） | 0 | 命中**恰好 3 个**文件（§1.3）—— **该测量之后（23:25:56）又出现第 4 个并发写入的文件，见 §1.4** |
| 11 | `git status --porcelain \| wc -l`（实施根） | 0 | **468**（R1 记 467，+1 即新测试文件） |
| 12 | `tsc --noEmit --listFiles \| grep nl-011-queue-recovery` | 0 | 9 个 docs 文件**不含** driver —— §8.2 的直接证据 |
| 13 | `tsx /tmp/nl011-r2-review/agg.ts`（直接调用 `aggregateRoundVerdicts`，喂今天树里的真实状态） | 0 | 实测输出见 §5.2：`failed=["the_renderer_identity_is_bound_to_this_round"]`、`failures` 4 条带理由、**`exit_code=1`** |
| 14 | `grep` 读生产源码（`created-prepared-source-store.ts` / `created-task-store.ts` / `created-preview-worker.ts` / `created-preview-receipts.ts` / `prepared-preview.ts` / `native-render-checkpoints.mjs` / `openfilm-render-worker.mjs`） | 0 | §2–§3、§7 的全部事实出处 |

**没有运行**：真实 Host、真实 PLAN / PLAN-FREEZE-POST、H5 / EXECUTE / A-5、Route B、媒体渲染、`tests/wave2/m3/` **整目录**（其中 `materialize-service.test.ts` 会真渲染 proxy，属媒体渲染，票明令禁止）、下载 / 网络、GPU、产品套件全量、mutation / replay、提交 / 推送。

---

## 10. 本次复核的边界（逐条保留 NOT_RUN）

| 项 | 状态 |
|---|---|
| 真实 PLAN / PLAN-FREEZE-POST | **NOT_RUN**（只读判读 PLAN 代码，未执行） |
| H5 / EXECUTE / A-5 | **NOT_RUN / unauthorized** |
| Route B（20 槽 + 5 备份） | **NOT_RUN / unauthorized** |
| Host 启动（`NarralensHost`） | **NOT_RUN**（全部验证为纯函数、静态读码与类型检查） |
| runtime freeze | **NOT_RUN** |
| 媒体渲染 / 重型渲染 | **NOT_RUN** |
| 下载 / 网络 | **NOT_RUN** |
| GPU | **NOT_RUN** |
| 产品测试套件全量 | **NOT_RUN**（只跑 4 个针对性测试文件 + 2 次类型检查 + 1 次纯函数直调） |
| mutation / replay | **NOT_RUN** |
| 提交 / 推送 | **NOT_RUN** |
| 429 | 未发生 |

**写入范围**：本复核**只写了文档根的一个文件** —— `docs/process/V2_NL011_VERDICT_REPAIR_INDEPENDENT_REVIEW_R2.md`。**实施根零写入**（重建、抽取与直调脚本全在 `/tmp/nl011-r2-review/`）。未改代码、未动配置、未提交、未推送。

---

## 11. 独审结论

**通过 R2 候选（仅就「判据修复」这一件事）。**

1. **F1（高）已闭合**：原生腿的「收据自称 job」现比对**本轮 task job**，与收据合同的实际语义（`receipt.prepared_job_id` = 准备源的那个 job，由 Host 自己在 `created-preview-receipts.ts:43` 强制）**同命名空间且可满足**；「source」现锚定**本轮 task 自己准备的源**；run / project 的锚**独立于待验证的收据**；期望值无一从收据推导；零行与多行**都明确拒绝**。合同测试改用**两个不同 job id**，并新增「旧 preview/receipt 自洽但不属于当前 task」的拒绝用例——夹具不再自洽地掩盖缺陷。
2. **F2 已闭合**：合同测试落在 `tests/wave2/m3/`，默认闸门实测收录并 37 条全绿；旧路径已删除且在默认闸门下 `No test files found`。
3. **F3 已闭合**（按票口径）：真正的汇总函数已提取到纯判据模块并由 driver 直接使用，测试测的就是同一个函数；driver 调用点 / summary 写入 / return 已静态复核；实测真实输出确认失败记录逐条带理由、失败名被点名、退出码 1。
4. **F5 已闭合**：工具名按 canonical 名称**精确**匹配，组合名与重复条目都拒绝，兼容规则唯一且窄化。
5. **fail-closed 未被削弱**：OPEN 与 REFUSED 仍同等阻断；未发现任何「失败但退出 0」的路径；既有 15 项门与 PLAN 路径逐字节未改。
6. **票面点名的多源问题**：**不成立**（同一本轮任务在现行生产路径下不可能产生第二个 prepared source，证据链见 §3.3）；新增的多源拒绝是把一条靠约定的不变量升级成显式拒绝，方向是收紧而非误拒。相邻的「preview 取法是项目域、锚是任务域」耦合记为残余风险（§8.3），今天不可达。
7. **本票不签**：F4（原生生产侧：无条件计算 + 具名 `{tool, binary_path, binary_sha256}` 形状）与**两条腿的真实执行证据**仍然 **OPEN**；按复核时刻树里的合同（`tool_json` 无 binary 字段、预览收据无 `renderer_identity` 字段），两条腿都仍非 BOUND、整轮仍被阻断——**这是预期状态，不是缺陷**。**注意**：代理腿的生产侧正在被**并发**改写（§1.4），代理腿的最终状态须由那一票的独立复核判定，不得用本文件这一快照代替。
8. **本复核不签** NL-011 readiness，**不签** H5，**不放行**任何阶段，**不代签**任何其它外审结论。

---

### 附：证据出处（便于 MAIN 抽查）

| 结论 | 出处 |
|---|---|
| 四个冻结候选 + 两份 R1 回执 SHA 逐位一致 | `sha256sum`（命令 #7） |
| R2 回执所印 diff 字节级可证 | `/tmp/nl011-r2-review/`：抽取 §9 diff → `patch -R` → `sha256sum`（命令 #8） |
| 差分规模 +174/−32、+60/−36 | `diff -u` 计数（命令 #9） |
| `evaluateRound` / `judgePreflight` 未改 | 抽出两版函数体逐字节比对（§1.2） |
| 写入范围恰好 3 个文件 | `find -newermt`（命令 #10）+ mtime 对比（§1.3） |
| 收据键与「无 preview job 字段、无 renderer_identity 字段」 | `src/contracts/prepared-preview.ts:41-56` |
| 收据的 `prepared_job_id` 是 task job（Host 强制） | `src/host/agent-driven/created-preview-receipts.ts:41-46` |
| preview job 是 preview worker 自建的另一 job | `src/host/agent-driven/created-preview-worker.ts:106-109` |
| 一 task job 一 prepared source | `created-prepared-source-store.ts:118-134/172-205`、`created-draft-processor.ts:176`、`created-task-store.ts:125-133/429/444-460/470-479` |
| 本轮锚点与收据声称的独立来源 | `driver:1294/1341-1356/1362-1391/1903-1915`（判据） |
| preview 取法是项目域 | `driver:2979-2999` |
| 汇总函数与接线 | `verdicts:2021-2042`、`driver:135/2474/2484-2486/2507/2516-2518` |
| 真实汇总/失败记录/退出码 | `tsx` 直调输出（命令 #13，§5.2） |
| 工具名精确匹配 | `verdicts:1654-1680/1916-1944`；用例 `tests/wave2/m3/…:322-408` |
| F4 仍 OPEN | `src/host/render/native-render-checkpoints.mjs:82-109`、`src/host/render/openfilm-render-worker.mjs:361-365` |
| 默认 tsc 不覆盖 driver | `tsc --noEmit --listFiles`（命令 #12）+ 树内闸门通过（命令 #6） |
