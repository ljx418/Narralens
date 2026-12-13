# NL-011 v2 Host 内受控验收 · 第十轮：把**预览回执**的读法改成 fail-closed（h5 **没有**被构造）

> **状态摘要**：驱动/判据/用例/证据改完并**全绿**；**82 条变异全部归因 exact、`failures: []`、逐字节还原**；
> **h5 候选被协调者叫停**（共享树里混着 NL-010 的在途字节）⇒ **h5 不存在**，没有捕获件、没有 PLAN、没有冻结、没有签名。
> 本 lane **不签** NL-011 的 PASS，**不签**任何阶段的 PASS，**不签**独立外审。

---

## 0. 一句话

h4 的受控轮 exit=1 **只**因为一处**读法**缺陷：驱动去问 `created_preview_receipt` 要一个**这张表没有的列** `job_id`，
而它的 catch-all 查询助手把这个 SQL 异常**吞成了空数组** —— 「查询失败」被读成「预览什么都没产出」；
本轮只改 **NL-011 的驱动 / 判据 / 用例 / 证据**，把这条缝改成 fail-closed，并把这条读法钉死（82 条变异里新增 7 条）。

---

## 1. 根因：h4 的那一个假阴性

### 1.1 现场（h4，不可重跑，只读引用）

| 事实 | 出处 | 值 |
|---|---|---|
| 账本里**有**预览回执 | `/tmp/nl011-v2prep.2026-12-10h4/evidence/v2-materialize/composition.json` | `preview_receipt_present: true`，`preview_receipt_part_kinds: ["preview","narration","subtitles","shot_summary","rights_quality"]` |
| 任务腿与预览腿都**成功** | 同上 | `task_state: succeeded` / `SOURCE_ONLY`，`preview_bound_to_task: true` |
| 驱动却说**没有**回执 | `.../evidence/v2-materialize/summary.json` | `failures: ["every_producer_produced_its_output", "outputs: created_preview: no output (0/1 preview(s) produced a receipt)"]` |
| 15 条判据里**只有一条**为假 | 同上 | 其余 **14 条**为真（含 `cross_producer_contention_observed`） |

**同一个 h4 现场里，账本说回执在，驱动说回执不在。** 这就是本轮要修的那一处。

### 1.2 根因（沿生产的真实 schema 追出来的）

生产的两张表（DDL 在 `src/host/agent-driven/created-preview-worker.ts` 与 `src/host/agent-driven/created-preview-receipts.ts`）：

```
created_preview_input(job_id UNIQUE, prepared_source_id PRIMARY KEY, principal_id)
created_preview_receipt(prepared_source_id PRIMARY KEY, project_id, run_id, receipt_digest UNIQUE, receipt_json)
```

**回执表没有 `job_id` 列** —— job 在**输入**表那一侧，join 的钥匙是 `prepared_source_id`。
驱动的 `readOutputs` 却问 `created_preview_receipt.job_id`，SQL 抛 `no such column`，
而它的 catch-all 查询助手把异常**变成 `[]`**，于是「读失败」被读成「答案是空的」，
再被写成「预览没有产出回执」这条**假阴性**。

### 1.3 为什么这不是生产缺陷

生产的 `created_preview_receipt` 有 `IMMUTABLE_PREVIEW_RECEIPT` 触发器、`CHECK(json_valid(receipt_json))`、
`receipt_digest` 唯一约束；生产的 `#validate` 已经把「回执 JSON 的摘要 = 行里的摘要 = 内容重算的摘要」
和五槽位逐条查过。h4 的账本里**真的有一行预览输入和一行回执**，格式 `narralens.prepared-preview-receipt@1`，
五个槽位齐备、parts 各带 sha256。**缺陷在读法，不在写入方** ⇒ 本轮**没有**改 `src/`、**没有**改 `contracts/`。

---

## 2. 本轮改动：改了什么、为什么

### 2.1 文件表（本 lane **动过**的文件）

| 文件 | 状态 | 做了什么 |
|---|---|---|
| `docs/execution/nl-011-queue-recovery/nl011-v2-preview-receipts.ts` | **新建**（26 354 B） | 这条缝的**唯一**所有者：fail-closed 的读 + 纯的判（判据不碰数据库，可单独测） |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts` | 改（145 546 → 149 996 B） | `readOutputs` 改为 fail-closed；读失败**记成诊断**，不再变成空答案 |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts` | 改（37 114 → 39 232 B） | 新增 `judgePreviewReceipts` 与具名判据 `the_preview_receipt_is_verified`；`judgeComposition` 要求**恰好五个槽位** |
| `docs/execution/nl-011-queue-recovery/nl011-v2-freeze.ts` | 改（23 115 → 23 257 B） | 新模块进入 `REQUIRED_CLOSURE_FILES`（24 → **25**）与 `IMPORT_SCAN_PATHS` |
| `docs/execution/nl-011-queue-recovery/tsconfig.driver.json` | 改（703 → 739 B） | 新模块进入驱动的类型检查清单 |
| `docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.py` | 改 | 变异 75 → **82**（新增 7 条针对这条缝） |
| `tests/agent-driven/integration/nl-011-v2-preview-receipts.test.ts` | **新建**（22 250 B） | **13** 条用例（红/绿） |
| `tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts` | 改 | 40 → **41** 条（回执判据 + 槽位用例） |
| `docs/execution/nl-011-queue-recovery/round10-evidence/**` | **新建** | 本轮证据（清单、原始日志、逐条变异报告） |
| `docs/execution/nl-011-queue-recovery/NL011_V2_HOST_DRIVER_CONTENTION_ROUND10_RECEIPT.md` | **新建** | 本文件 |

### 2.2 没有改的东西（明写出来）

- **生产代码一个字节没动**：本 lane 没碰过 `src/`、`contracts/`、`fixtures/d1-30s`、`docs/agent-driven-v1/cp-a0`
  （§5 的逐字节比对给出证据；差异**全部**属于并发 NL-010 lane）。
- **没有** `NL011_ACCEPTANCE_EXECUTE=1`；**没有** freeze / 签名；**没有** provider / GPU / 浏览器 / UI 调用；
  **没有**媒体渲染；**没有**写生产根；**没有**桌面交互。
- **h4 一个字节没动**：h4 的准备副本、账本（当前 sha `88a945ea…`，mtime 15:48:18 = h4 那次受控 EXECUTE 的时刻，
  早于本 session）、证据与捕获件全部**只读**引用；**h4 的受控 EXECUTE 被消费过一次，永不重跑**。
- **没有** reset / stash / push；**没有**改 main；**没有**动用户与其他 lane 的 dirty 工作；
  **没有** force-stage 共享索引。

---

## 3. 这一条缝现在怎么读

### 3.1 fail-closed 的读（`nl011-v2-preview-receipts.ts`）

```sql
SELECT p.job_id AS input_job_id, p.prepared_source_id AS input_prepared_source_id,
       p.principal_id AS input_principal_id,
       r.prepared_source_id AS receipt_prepared_source_id, r.project_id AS receipt_project_id,
       r.run_id AS receipt_run_id, r.receipt_digest AS receipt_row_digest, r.receipt_json AS receipt_json
FROM created_preview_input p
LEFT JOIN created_preview_receipt r ON r.prepared_source_id = p.prepared_source_id
WHERE p.job_id = ?
```

- **SQL 异常不再变成空数组**：异常变成一条 `read_error`，判据为假，理由写着「回执读不出来（原文）」。
- 驱动把这条 `read_error` 记成一条 `missing("outputs", …)` 诊断 ⇒ **失败是可见的**。
- 驱动的其余三个生产者（`project_creation` / `created_task` / `materialize`）也换成了**会抛**的查询助手：
  它们的异常不再被吞成 `[]`，而是被记成诊断。

### 3.2 回执的判（纯函数，可单独测）

| 断言 | 说的是什么 |
|---|---|
| 行身份 | 回执行的 `prepared_source_id` / `project_id` / `run_id` 与 JSON 里的一样 |
| 摘要 | 行里的 `receipt_digest` = JSON 的 `receipt_digest` = **去掉 `receipt_digest` 后内容重算的 `canonicalDigest`** |
| 格式 | `narralens.prepared-preview-receipt@1` |
| 准备源身份 | `prepared_job_id` / `project_id` / `run_id` / `plan_version` / `step_id` / `execution_attempt` / `plan_sha256` / `rights_digest` / `frame_count` / `fps` 与准备源一致 |
| 任务事实 | `created_task_prepared.fact_json` 的 `fact_digest` 与源/plan/rights 摘要一致；`lease_attempt` = `producer_attempt`；`created_prepared_source.fact_digest` 相等 |
| 槽位 | **恰好五个**：`preview` / `narration` / `subtitles` / `shot_summary` / `rights_quality`；不多、不少、不重 |
| 每个 part | `object_id` 形如 `obj_[a-f0-9]{32}`；`sha256` 64 位小写十六进制；`bytes > 0`；`media_facts.kind` 与槽位相符；视频 part 的帧数与 fps 与回执相等 |
| 溯源 | 旁白 part 的 sha256 ∈ 本轮登记的 AUDIO 资产摘要；字幕 part 的 sha256 ∈ 准备源的文件摘要 |

### 3.3 判据层

`evaluateRound` 多了一条具名判据 **`the_preview_receipt_is_verified`**
（`evaluateRound` 的具名判据 13 → **14** 条；驱动写进 `summary.json` 的一共 **17** 条 —— h4 的 summary 是 16 条），
失败前缀 `preview-receipt: `；`judgeComposition` 从「三个 part」改成「**恰好五个槽位**」。

---

## 4. 红 / 绿（13 条新用例）

**绿**：
- 「回执**在那儿**的时候，它被找到了：第十轮的那个假阴性没了」
- 「回执是被**验证**的，不只是被**数**到的：摘要、身份、五个槽位」
- 「那条旧查询 —— 回执表被问了一个 `job_id` —— 已经不是查询了」（用例里**真的**执行旧 SQL 并断言它抛 `no such column`，
  同时断言新 join 返回 1 行）
- 「驱动是通过这个模块读回执的，而且它把一次失败的读记下来了」（对驱动源码的扫描断言）

**红**（各自一条用例）：行摘要与回执对不上、内容重算对不上、属于别的准备源、属于别的 job、
槽位少于五个、多了第六个槽、part 的媒体种类与槽位不符、旁白不是本轮登记的 AUDIO、一次失败的读被当成空答案。

---

## 5. 本轮跑过的命令与退出码（全部逐条）

| # | 命令 | exit | 时间 | 结果 |
|---|---|---|---|---|
| 1 | `python3 -u …/nl011-v2-guards-mutations.py --collect --reports-dir /tmp/nl011-r10-mut/collect --out /tmp/nl011-r10-mut/collect.json` | **0** | 16:15–16:28 | **诊断用**：82 条结果、`failures: []`，但**新增的 7 条期望向量还是空的** ⇒ 7 条归因不匹配（见 §8） |
| 2 | `python3 -u …/nl011-v2-guards-mutations.py --reports-dir …/round10-evidence/mutation-reports --out …/round10-evidence/mutation-report.json` | **0** | 16:36:29–16:53:26 | **82 条变异：全部 exit 1、全部逐字节还原、归因 exact 82/82、`failures: []`** |
| 3 | `npx vitest run --config vitest.config.ts` + **11 个聚焦文件** | **0** | 16:53:55–16:55:29 | **147 passed（11 files）**，93.08 s |
| 4 | `npx tsc -p docs/execution/nl-011-queue-recovery/tsconfig.driver.json --noEmit` | **0** | 16:55:33–16:55:51 | 驱动的类型检查（含新模块） |
| 5 | `npx tsc --noEmit`（根） | **0** | 16:55:54–16:56:42 | 根类型检查 |
| 6 | `bash …/round10-evidence/lane-diff.sh /tmp/nl011-v2prep.2026-12-10h4/repo` | **0** | 16:57:46–16:57:51 | 闭包 25 个文件逐个比对 + 生产树逐字节比对（§9） |
| 7 | `bash …/round10-evidence/make-manifest.sh`（**两遍**，确定性检查） | **0** / **0** | 16:58 之后 | 12 个条目、`sha256sum -c` 全 OK、清单 sha **两遍相同** `c480231c…` |
| 8 | h5 候选构造 / 准备 / 捕获 / 逐字节一致 / **PLAN** / 闭包负控 / 读回 | — | — | **NOT_RUN**（§9） |

**字节顺序的说明（诚实边界）**：第 3–5 步（聚焦套件与两次类型检查）跑在**变异跑完之后**，
变异跑结束前**所有被改过的文件都已经逐字节还原**（§6 的 sha 前后对照），所以这些检查跑的是**检出里的字节**。
**但**：本轮**没有**候选被构造，所以「检查跑的就是候选被构造出来的那份字节」这句话**本轮不成立** ——
h5 一旦构造，它拷的是**那一时刻**的检出，可能与本轮检查过的字节不同。

---

## 6. 变异证据（75 → 82）

### 6.1 总体

| 指标 | 值 |
|---|---|
| 变异条数 | **82**（75 + 7） |
| 每条的 exit | 全部 **1**（没有一条是绿的，绿的套件是失败） |
| 逐字节还原 | **82/82**（每条 `sha_before == sha_after`，`restored: true`） |
| 归因 | **exact 82/82**（观察到的红集合与期望集合**完全相等**，不多不少） |
| `failures` | **`[]`** |
| 归因自检 | 先跑，exit 0 |
| 变异运行合计耗时 | 1 016.5 s（82 次 vitest，各跑一个聚焦文件） |
| 证据 | `round10-evidence/mutation-report.json`、`mutation-run.txt`、`mutation-reports/`（82 份 JSON + 82 份控制台输出，各有一份逐字节相同的 `.txt` 孪生） |

### 6.2 新增的 7 条（针对这条缝）

| 变异名 | 改的是 | 期望变红的用例 | 观察到的红 | 归因 |
|---|---|---|---|---|
| `the-preview-receipt-is-asked-for-a-job-id` | 把新 join 改回**旧查询**（`AND r.job_id = p.job_id`，这张表没有这一列） | 10 条（回执找不到 ⇒ 10 条用到回执的用例全红） | **完全相同的 10 条** | **exact** |
| `a-failed-read-is-an-empty-answer` | 把 catch 里的 `read_error` 换成 `continue`（失败又被吞成空答案） | 「一次失败的读是失败，永远不是空答案」 | 同一条 | **exact** |
| `the-digest-of-the-receipt-is-not-recomputed` | `recomputed = canonicalDigest(content)` → `recomputed = String(digest)`（不重算） | 「一个不是它自己内容的摘要的摘要被拒绝」 | 同一条 | **exact** |
| `the-narration-may-be-anything` | 旁白溯源检查改成 `else if (false)` | 「一个不是本轮登记的本地 AUDIO 的旁白被拒绝」 | 同一条 | **exact** |
| `the-five-slots-are-not-required` | `REQUIRED_PREVIEW_SLOTS` 改成三个槽位 | 「构成必须是完整的：材料、输入、源、预览」 | 同一条 | **exact** |
| `the-driver-does-not-read-the-receipt-through-the-module` | 驱动不调用 `readPreviewReceipts` | 「驱动是通过这个模块读回执的，而且它把一次失败的读记下来了」 | 同一条 | **exact** |
| `the-driver-does-not-record-a-failed-read` | 驱动不把失败的读记成诊断 | 同上 | 同一条 | **exact** |

**brief 里点名要的那条**（「把旧的无效查询原样装回去，并证明它会让测试失败」）就是第一条：
`the-preview-receipt-is-asked-for-a-job-id` —— 它把 `LEFT JOIN … WHERE p.job_id = ?`
改回成问 `r.job_id`（这张表没有的列），**10 条**用例变红，`sha_before == sha_after`，
归因 **exact**；而**不是**它的那条用例（一次失败的读、旧的查询本身）**保持绿** ——
这正是「读失败」与「答案是空」被分开的证据。

---

## 7. SHA256

### 7.1 本轮改动的文件（当前字节）

```
972acd02a567743a3120a3bf1061d92963a6588313ca4b1ab6092f3e45e97f5d  docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts
eace21cc757666a3017bd51106871c0d948e703ef23b13eda42f74d23f62cf11  docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts
2b70f64aec69fa69a785ea58a72a669a6aa73f4ae8aef9055d74c1dd077c9993  docs/execution/nl-011-queue-recovery/nl011-v2-freeze.ts
9423c780b5a8aed8d01bcf00679e5a8a3b096638ba0eb2e6697c0c4c6531f88a  docs/execution/nl-011-queue-recovery/tsconfig.driver.json
c174661f16750ae7d925397b84034d8ea0011b3e1f21819eba8ad65ace123d35  docs/execution/nl-011-queue-recovery/nl011-v2-preview-receipts.ts     (新建)
89a6e87b654f38bc9a01b9b2230c21a0e5289a110514fc44ae4904ab5f888b39  docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.py
3448c9cc29bc38876d08165edc307138f23385b4b10359ba7a78dfe532b07248  tests/agent-driven/integration/nl-011-v2-preview-receipts.test.ts    (新建)
007123c6f786733ed2232fb8098b6bf6c419a08c93e693b4feddad82f1472d36  tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts
```

h4 基线里的对应字节（`/tmp/nl011-v2prep.2026-12-10h4/repo/…`）：
`dc5b7147…`（driver）、`f3d8ccd9…`（verdicts）、`dc6f0a7c…`（freeze）、`a09c479d…`（tsconfig.driver.json）。

### 7.2 证据目录

清单 `docs/execution/nl-011-queue-recovery/round10-evidence/SHA256SUMS.txt`
sha **`c480231c4aa949a37278a7e1e185621e7b3f39e040457ccbe59d4bcd65b9fccc`**（**跑两遍，字节相同**），
12 个条目，`sha256sum -c` 全 OK；嵌套清单 `mutation-reports/SHA256SUMS.txt` 覆盖 164 个逐条变异产物。

**关于 `.log` 的诚实边界**：仓库的 `.gitignore` 第 13 行忽略 `*.log`，
所以**原始命令日志的 `.txt` 孪生**才是被清单钉住、被人类复核的那一份
（清单脚本会先断言 `.log` 与 `.txt` **逐字节相同**，再用 `cmp -s` 证明这一点，然后哈希 `.txt`）。

---

## 8. 资源增量

| 项 | 第九轮（h4） | 第十轮 | 增量 |
|---|---|---|---|
| 闭包文件数 | 24 | **25** | **+1**（`nl011-v2-preview-receipts.ts`） |
| 本轮改动文件的字节 | 206 478 | 239 578 | **+33 100 B** |
| 聚焦用例 | 133（10 个文件） | **147（11 个文件）** | **+14**（新文件 13 条 + 判据 1 条） |
| 变异条数 | 75 | **82** | **+7** |
| 变异运行耗时 | — | **1 016.5 s** | 82 次 vitest，各跑一个聚焦文件 |
| 聚焦套件耗时 | — | **93.08 s** | — |
| 类型检查耗时 | — | 18 s（驱动）+ 48 s（根） | — |
| 证据目录 | — | **1.5 MB**（其中逐条变异产物 1.2 MB） | — |
| GPU / provider / 浏览器 / 媒体渲染 / 生产根写入 / 桌面交互 | 0 | **0** | — |
| 候选构造 / 准备副本 | h4：1 个候选 + 1 个准备副本 | **0**（未构造） | — |

---

## 9. h5：**没有**被构造（NOT_RUN）

**没有 h5 捕获件路径，没有 h5 PLAN 路径。** 原因与证据：`round10-evidence/h5-not-run.md`。

- 协调者的指令（原文在 `h5-not-run.md` §2）：共享的 `main-integration` 检出里**混着 NL-010 在途、未被独立复核的迁移字节**，
  **不得**从这棵混合树上构造、准备、捕获、冻结或签名 h5。
- **污染是真的，本轮把它量出来了**（`round10-evidence/lane-diff.txt`）：
  相对 h4 基线，生产树的差异**全部**是 NL-010 的：
  `src/host/agent-driven/agent-schema.ts`、`creation-application.ts`、`start-runtime.ts`（differ），
  `src/host/agent-driven/research-template-v2-identity.ts`、`research-template-v2-schema.ts`、
  `src/host/creative/research-plan-v2.ts`、`contracts/agent-driven-a.v2.migration.sql`、
  `contracts/agent-driven-a.v2.source-manifest.json`（仅检出有），以及闭包文件 `package.json`
  （新增 `check:research-v2-source-identity` 脚本）；
  `fixtures/d1-30s` 与 `docs/agent-driven-v1/cp-a0` **逐字节相同**。
- **证据**：`/tmp/nl011-v2cand.2026-12-10h5` 与 `/tmp/nl011-v2prep.2026-12-10h5` **都不存在**
  ⇒ 没有候选身份被消耗，没有半成品留在 `/tmp`，`nl011-v2-candidate-capture.json` 仍是 **h4** 的那一份
  （sha `3358dbbe…`，与 `round9-evidence/h4-candidate-capture.json` 逐字节相同）。
- **恢复条件**：NL-010 报完之后，由 MAIN **独立核对**并**宣布**一个稳定的字节边界；之后才重新评估 h5 的候选输入。
  本 lane 不自行重建 h5，也不自行宣布边界。

---

## 10. 失败与 NOT_RUN

**本轮跑红的命令**：只有第 1 步（`--collect`）带着**空期望向量**跑过 —— 它是**诊断**，不是结果：
82 条结果、`failures: []`，但新增的 7 条因为期望向量还是空的而归因不匹配。
这一轮的**原因**是**期望向量还没写**（不是生产行为错了）：把第 1 步观察到的红集合逐条写成期望向量，
**再跑一遍**，第 2 步的 82 条**全部 exact**。第 1 步的原始结果**原样保留**在
`round10-evidence/mutation-collect-diagnostic.json`（sha `04115792…`），没有覆盖、没有删除。

**并发树的外部诊断（不是本轮的回归）**：早先一次驱动类型检查曾 exit 2，报的是
`src/host/agent-driven/research-template-v2-schema.ts` 里的 5 个 TypeScript 错误
（缺 `migratePersonalSchema`、`SQLOutputValue` 的不安全转换）。那是**并发 NL-010 lane 的在途文件**，
本 lane **没有**碰它、**没有**把它当成本 lane 的回归；NL-010 在 16:12:35 修正该文件后，
本轮的两次类型检查（第 4、5 步）都是 exit 0。**记录为外部并发树诊断**。

**NOT_RUN**：
- h5 候选构造 / 准备 / 捕获 / 逐字节一致 / **PLAN** / 闭包负控 / 读回（§9）；
- 受控 EXECUTE（本轮**不**跑，也不该跑：h4 的那一次已被消费，永不重跑）；
- 独立冻结与独立外审（**MAIN 的动作**，本 lane 不自签）；
- 媒体渲染 / GPU / provider / 浏览器 / UI / 生产根写入 / 桌面交互（**0 次**）；
- 全量测试套件（只跑了 11 个聚焦文件）。

---

## 11. 交还与声明

### 11.1 残余风险（逐条，都是「没被证明」而不是「被证明不成立」）

| 残余风险 | 性质 | 为什么没被证明 | 谁来解 |
|---|---|---|---|
| **h5 候选不存在** | **本轮没做** | 协调者因共享树混着 NL-010 在途字节而叫停 | MAIN 宣布稳定字节边界后，本 lane 重建 h5 |
| **真实 Host 的逐 clip 映射** | **未证实** | 本轮**没有**跑受控轮（也没有跑过 h4 之后的新轮），所以「预览的五个 part 与真实 clip 一一对应」**没有被证明** | 由开 EXECUTE 的那一轮证明 |
| **`asset_requirement_ids` 的语义** | **未证实** | 本轮没有新增关于它的断言，也没有从真实数据里解出它的含义 | 由 MAIN/独立复核确认 |
| **共享工作树的独占性只是有限证据** | **诚实边界** | 本 lane 自己的命令是串行的；**82 条**变异的被改文件前后 sha 相同；但**不能**声称「那段区间里没有别的 writer」——共享检出里同时有 NL-010 在写 | 需要强独占时，由 MAIN 指定可独占的文件/工作树 |
| **h5 的闭包里会带哪一时刻的检出字节** | **未证实** | h5 一旦构造，拷的是**那一时刻**的检出；本轮的聚焦套件与类型检查跑的是**本轮当时的**字节 | 构造后必须重跑逐字节一致检查 |
| 预览腿能否在 round 时限内跑完（Chromium + ffmpeg，90 帧 320×180） | **未证实** | 第九轮起就没被证明过，本轮也没有跑 | MAIN 开 EXECUTE 时给足时限 |

### 11.2 本 lane **没有**声称的东西

- **没有**声称 NL-011 或任何阶段 PASS；**没有**签独立外审；**没有**签全阶段 PASS。
- **没有**跑受控 EXECUTE；**没有**冻结或签名任何候选；**没有**造 h5。
- **没有**改生产代码；**没有**改 `src/`、`contracts/`。
- **没有**声称共享工作树在变异区间内没有别的 writer。

### 11.3 交还

- 改动清单、命令与退出码、摘要、红绿与变异证据、资源增量：见本文件 §2、§5、§6、§7、§8。
- h5：**NOT_RUN**，原因与恢复条件见 §9 与 `round10-evidence/h5-not-run.md`。
- 证据清单：`docs/execution/nl-011-queue-recovery/round10-evidence/SHA256SUMS.txt`
  （sha `c480231c4aa949a37278a7e1e185621e7b3f39e040457ccbe59d4bcd65b9fccc`，12 条目）。
- 下一轮的入口：**h5**，输入是**MAIN 宣布的稳定字节边界**下的检出；
  本 lane 的驱动/判据/用例/证据已经就位，可以直接进 `prepare` → `capture`（未签名）→ **PLAN**。
