# NL-011 · 预览选择按本轮任务锚定 · 工作者回执 R1

任务：`task_cb05f956ae2e`（dispatch `ctx_2342219bc258`）· 2026-12-13 · driver 选窗唯一写入者。
授权票：`docs/process/V2_NL011_PREVIEW_SELECTION_RELEASE_R1.md`（2026-12-13）。
实施稿：`docs/process/V2_NL011_PREVIEW_SELECTION_TICKET_DRAFT.md`。
实施根：`C:\workSpace\videoWorkLine\Narralens-agents\main-integration`。
文档根：`C:\workSpace\videoWorkLine\Narralens`。

**状态：实现候选已交付，不是验收结论。** 本件不签任何阶段 PASS、不自签独立外审、不代签人验。
原生生产侧在另一派发，本票**没有**触碰原生实现的任何文件；交付后由**未参与者**复核变更。

---

## 0. 一句话结论

预览选择**从"按项目查、按随机 job ID 排序"改成"按本轮 task 的 job ID 锚定"**：
用 `created_prepared_source.job_id` 找到本轮 task 的 source，再从 `created_preview_input`
取该 source 的预览，**一条只读快照查询同时读出 source 数量与预览关联**。
**零行是等待、多行是拒绝、项目不符是拒绝、库读不动是读不动**——四者各有各的退出证据，
不再被一条 INNER JOIN 悄悄压成一行。

---

## 1. 开工前的基线核对

| 项 | 票内声明 | 开工前实测 | 结论 |
| --- | --- | --- | --- |
| 实施根 HEAD | `fe665c32c491d2acc526fa4f05d334e58e436841` | `fe665c32c491d2acc526fa4f05d334e58e436841` | ✅ 一致 |
| driver SHA | `f59f3f4f07de824df0e53d55870483ec88b18fb87e91ecea6059e0d66a0a4e56` | `f59f3f4f07de824df0e53d55870483ec88b18fb87e91ecea6059e0d66a0a4e56` | ✅ 一致（与 MAIN 的核验同值） |
| `docs/execution/nl-011-queue-recovery/nl011-v2-preview-selection.ts` | 须不存在 | 不存在 | ✅ 满足 |
| `tests/wave2/m3/nl011-v2-preview-selection.contract.test.ts` | 须不存在 | 不存在 | ✅ 满足 |

**一处必须写明的仓库事实**：`docs/execution/nl-011-queue-recovery/` 整个目录
**不在 git 的跟踪范围里**（`git ls-files` 对该路径为空，也未被 `.gitignore` 命中）。
所以本票对 driver 的改动**无法用 git diff 呈现**，证据是**基线 SHA 与改后 SHA 这一对**；
同时"未做 Git 写入"在本票里是天然成立的（没有 `add` / `commit` / `push`）。

---

## 2. 写入范围

| # | 文件 | 动作 | 票前 SHA | 票后 SHA |
| --- | --- | --- | --- | --- |
| 1 | `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts` | 改（**仅**预览查找调用与查询辅助函数接线） | `f59f3f4f07de824df0e53d55870483ec88b18fb87e91ecea6059e0d66a0a4e56` | `f4dc8745226886db34fb86359773952eb5145f83d90ed66a5885debccdc314ab` |
| 2 | `docs/execution/nl-011-queue-recovery/nl011-v2-preview-selection.ts` | 新建（只读小函数，可由默认 Vitest 导入） | — | `95fc4453c27307d434dd0dc2dd062efb258e1f871c0f23639708154cc3f77411` |
| 3 | `tests/wave2/m3/nl011-v2-preview-selection.contract.test.ts` | 新建（合同测试） | — | `8f657c6af5b289063daf807189de6e1bb4b6aabc29e3bd8b39a560e02754cd4c` |
| 4 | `docs/process/V2_NL011_PREVIEW_SELECTION_WORKER_RECEIPT_R1.md`（文档根） | 新建（本回执） | — | 见 §9 |

**白名单外一律未改**：

- **原生实现的文件**（另一派发的范围）本票**未触碰**；
- **R2 判据旧独审原样保留**：
  `nl011-v2-renderer-identity-verdict.contract.test.ts`
  （SHA `8792930072fb931c5c89e9d7d7df6fa2a224a5d83f26049d6ab3a20248b113a8`）与
  `nl011-v2-materialize-host-verdicts.ts`
  （SHA `98c108e7455bd30619d5de3849e7672d03e9a317a1e11b933ad40b04a9a08853`）
  —— 两个文件**一个字节都没动**，本票只**读**它们并跑它们；
- `tsconfig.driver.json` **未改**：新模块被 driver import，TypeScript 会自动把它拉进程序，
  所以 `tsconfig.driver.json` 的 `include` 不需要加它（实测 driver tsc 已覆盖新模块）；
- `nl011-v2-materialize-host-verdicts.ts` 里的 R2 判据汇总与退出层**未动**。

---

## 3. 缺陷与修法

### 3.1 票前：按项目查，按随机 job ID 排序

```sql
SELECT p.job_id FROM created_preview_input p JOIN created_prepared_source s
  ON s.prepared_source_id=p.prepared_source_id
 WHERE s.project_id=? ORDER BY p.job_id DESC LIMIT 1
```

三个问题：

1. **它答的不是本轮的问题。** 本轮要的是"**本轮 task** 的 SOURCE_ONLY 所产生的预览"，
   而这条查询答的是"这个项目里 job ID 字典序最大的那个预览"。job ID 是随机的，
   所以这个顺序既不是时间也不是归属：**它挑中的是哪一个，与证据无关**。
   同一项目的另一个 task 的预览，只要 ID 排得更大，就会被选中。
2. **INNER JOIN 把歧义过滤掉了。** `created_preview_input` 每个 source 至多一行，
   而一个 task 可能有多个 source。INNER JOIN 会**丢掉没有预览的 source**，
   于是"两个 source、其中一个有预览"这种情况被压成一行，**然后被接受**——
   歧义在有人看之前就消失了。
3. **四种状态被压成一种。** 零行、多行、项目不符、读库失败，
   在票前都是"没有找到 job"，最后都落到同一句 missing 上。

### 3.2 票后：按本轮 task 锚定

新增的只读模块 `nl011-v2-preview-selection.ts` 导出：

```ts
export interface PreviewAnchor {
  readonly task_job_id: string;   // 本轮 task 的 job ID
  readonly project_id: string;    // 本轮 task 所属项目
}
export function selectPreviewForTask(db: DatabaseSync, anchor: PreviewAnchor): PreviewSelection;
```

**一条只读快照查询**（`BEGIN DEFERRED` … `COMMIT`）同时读出 source 数量与预览关联：

```sql
SELECT s.prepared_source_id, s.project_id, p.job_id AS preview_job_id
  FROM created_prepared_source s
  LEFT JOIN created_preview_input p ON p.prepared_source_id = s.prepared_source_id
 WHERE s.job_id = ?
 ORDER BY s.prepared_source_id
```

- **LEFT JOIN 是关键**：没有预览的 source **也留在结果里**，所以 source 的**数量**是看得见的。
  INNER JOIN 会把"两个 source 只有一个有预览"压成一行（§6 的用例把这一点当场跑给读者看）。
- **锚点只用两个事实**：本轮 task 的 job ID 与本轮的项目 ID。
  查询**只按 job ID 过滤**，项目在代码里比对——如果把项目也写进 WHERE，
  "项目不符"就会退化成"零行"，那条拒绝理由就没了。
- **快照**：source 数量与预览关联来自**同一时刻**，读不到中途被写进去的第二个 source。

### 3.3 driver 的三处改动（仅接线）

| # | 位置 | 改动 |
| --- | --- | --- |
| ① | import 段 | 新增 `selectPreviewForTask` / `PreviewAnchor` / `PreviewSelection` |
| ② | `findPreviewJob` | 入参由 `(dbPath, bounded, projectId, budgetMs)` 改为 `(dbPath, bounded, anchor, budgetMs)`；返回由 `string \| undefined` 改为 `PreviewSelection`；只对**一种**状态继续等待 |
| ③ | 调用点（beat 5） | 传锚点 `{ task_job_id: taskJobId, project_id: projectA.project_id }`，并按结果分派各自的 `missing(...)` |

**R2 判据汇总与退出层未动**；**七步执行流程（beat 1…7）未动**；
**beat 6b 的真实拒绝路径（`judgePreReleaseRefusals` 那段）未动**；
**read-only 未动**（所有读仍是 `DatabaseSync(path, { readOnly: true })`）；
**Host enqueue 未动**；**PLAN 与 Route B 合同未动**。

---

## 4. 四种状态，四份各自的退出证据

| 状态 | 判据 | 轮的等待？ | driver 写出的证据（`missing("preview", …)`） |
| --- | --- | --- | --- |
| **selected** | 恰好一个 source、项目相符、有预览 | — | 走成功路径：`previewJobId` 落位，`legJobs` 记 `created_preview` |
| **pending / no_source_yet** | 本轮 task 还没有 source | **等待**（既有预算内） | 预算耗尽时：**"the preview worker did not enqueue a preview job for the SOURCE_ONLY"** |
| **pending / no_preview_yet** | source 属于本轮，但预览还没入队 | **等待**（既有预算内） | 同上 |
| **refused / multiple_sources** | 本轮 task 有多于一个 source | **不等**（等也不会变） | **"the round's own task prepared more than one source, so no preview of it can be attributed"** |
| **refused / project_mismatch** | 该 source 属于别的项目 | **不等** | **"the round's own task prepared a source that belongs to another project"** |
| **unreadable** | 库读不动 | 预算内继续读，但**记住失败** | **"the ledger could not be read to select the preview of the round's own task"**（带 `error`） |
| **本轮 task 未知** | `taskJobId` / `projectA` 缺失 | — | **"the round's own draft task is not known, so no preview of it can be selected"** |

**读失败与"没预览"是两条不同的证据**：票前 `catch { /* a busy ledger is polled again */ }`
把读失败**整个吞掉**了，失败最终会以"没有预览"的样子出现。票后失败被**记住**，
预算耗尽时若最后一次读失败，报的是**读失败**，不是缺失。

**四种状态都仍然是"轮次失败"**（`missing` 进 `prerequisites`），
所以**拒绝的力度没有变松**，变的只是**理由被说准了**。

---

## 5. 自验：命令、退出码、用例数

| # | 命令 | 退出码 | 用例数 | 结果 |
| --- | --- | ---: | ---: | --- |
| 1 | `node_modules/.bin/vitest run --config vitest.config.ts tests/wave2/m3/nl011-v2-preview-selection.contract.test.ts`（**新**定向合同测试） | **0** | **8 / 8** | 全绿 |
| 2 | `node_modules/.bin/vitest run --config vitest.config.ts tests/wave2/m3/nl011-v2-renderer-identity-verdict.contract.test.ts`（**旧**定向合同测试，R2 冻结独审，**只读**） | **0** | **37 / 37** | 全绿 |
| 3 | `node_modules/.bin/tsc -p docs/execution/nl-011-queue-recovery/tsconfig.driver.json`（**树内 driver tsc**） | **0** | — | 通过（新模块被 driver import，自动进入程序） |
| 4 | `node_modules/.bin/tsc --noEmit`（**仓库默认类型检查**；本票**加跑**的，见 §5.2） | **0** | — | 通过 |

**新模块确实在 driver 的类型检查程序里**（不是被 `include` 漏掉而"看起来通过"）：
`tsc -p docs/execution/nl-011-queue-recovery/tsconfig.driver.json --listFiles`
的输出里**出现一次**
`docs/execution/nl-011-queue-recovery/nl011-v2-preview-selection.ts`。
这正是 `tsconfig.driver.json` **不需要改**的原因（被 import 的模块自动进入程序）。

### 5.1 新合同测试的 8 个用例

| # | 用例 | 证明了什么 |
| ---: | --- | --- |
| 1 | does not take a same-project OLD task whose preview id sorts higher | **同项目旧任务不能被选中**；用例内**同时跑旧查询**并断言它会取到 `job_zzz_old` |
| 2 | takes the preview of a legitimate single source of the round's own task | 合法单源命中 |
| 3 | refuses a task with more than one source, even when only one of them has a preview | **多源歧义被拒**；用例内跑 INNER JOIN 并断言它只剩 1 行 |
| 4 | refuses a source that belongs to another project | 项目不符被拒 |
| 5 | waits when the round's own source has no preview yet | 尚无预览 ⇒ **等待**，不是拒绝 |
| 6 | waits when the round's own task has no source yet | 零行 ⇒ 等待 |
| 7 | does not take a preview of another task of the same project when the round's task has none | 项目里只有别人的预览时**等待**，不借用 |
| 8 | reports a ledger that cannot be read as unreadable, and not as an absence | 读不动 ⇒ **unreadable**，不是缺失 |

### 5.2 关于第 4 条命令（超出授权票清单的部分，如实登记）

授权票写的是"只跑新旧定向合同测试和树内 driver tsc"。本票**额外**跑了一次仓库默认
`tsc --noEmit`，理由是：新合同测试文件落在 `tests/` 下，**默认门 `pnpm check` 的第一步
就是它**；不跑这一条就无法证明新测试文件不会让默认门变红。
这是**类型检查**，不是测试运行：不启动任何 Host、不入队、不渲染、不下载、不写任何状态。
若 MAIN 认为超范围，这一条可以单独删除而不影响其余证据。

---

## 6. 授权票点名要报的两条用例结果

**① 同项目旧任务不能被选中**（用例 1）

- 布置：同一项目 `proj_a` 下，旧 task `task_old` 的预览 ID 为 `job_zzz_old`，
  本轮 task `task_new` 的预览 ID 为 `job_aaa_new`。**旧 ID 排得更大**（`zzz > aaa`）。
- 旧查询（`ORDER BY p.job_id DESC LIMIT 1`）实测取到 **`job_zzz_old`** —— 旧 task 的预览。
  这就是缺陷本身，当面跑出来，不是描述。
- 锚定选择实测取到 **`job_aaa_new`** / `src_new` —— 本轮 task 自己的预览。
- 补充用例 7：即使本轮 task 一个 source 都没有、旧查询会取到 `job_aaa_new`，
  锚定选择也**等待**（`pending / no_source_yet`），**不借用**别人的预览。

**② 多源歧义**（用例 3）

- 布置：本轮 task `task_new` 有两个 source（`src_a`、`src_b`），**只有 `src_b` 有预览**。
- INNER JOIN 实测**只返回 1 行**（`job_aaa_new`）—— 歧义在有人看之前就被 JOIN 吃掉了。
- 锚定选择（LEFT JOIN）实测返回 **`refused / multiple_sources`** —— 不接受、不挑一个。

---

## 7. 保持不变的合同（逐项核对）

| 项 | 状态 |
| --- | --- |
| **read-only** | 所有读仍是 `DatabaseSync(path, { readOnly: true })`；新模块只 `SELECT`，`BEGIN DEFERRED`/`COMMIT` 后即止 |
| **Host enqueue** | 未动：入队仍走 Host 自己的路由 |
| **七步执行流程** | 未动：beat 1…7 的顺序、边界与事件标记原样 |
| **轮次的真实拒绝路径** | 未动：beat 6b 的 `judgePreReleaseRefusals` 等待与计数原样 |
| **R2 判据汇总与退出层** | 未动：`nl011-v2-materialize-host-verdicts.ts` 一个字节没改 |
| **PLAN 与 Route B 合同** | 未动 |
| **R2 旧独审** | 保留且只读：37/37 全绿 |
| **下游消费** | 未动：`previewJobId` 仍进 `readCompositionFacts` 与 native leg 的读，`created_preview_input WHERE job_id=?` 的读法原样 |

**一处值得指出的对齐**：R2 判据侧的 `readCompositionFacts` 本来就是按
`created_prepared_source WHERE job_id=?`（本轮 task）取 source，再拿
`created_preview_input` 的 `prepared_source_id` 与它比对。
也就是说**判据一侧本来就是锚定的**，只有 driver 的**选择**是不锚定的——
本票把选择这一侧补齐，两侧现在说的是同一件事。

---

## 8. NOT_RUN 与边界

**未运行**（授权票明令）：

- 生产 Host、测试 Host；**全 M3**；渲染；H5；PLAN；Route B；恢复操作；下载。
- 只跑了 §5 的两**定向合同测试**与两条类型检查，**没有启动任何测试宽集**。
- 未提交、未推送、未 `git add`、未 `reset`/`stash`、未做任何 Git 写入。
- 未改原生实现的任何文件。

**未验证的项（如实登记）**：

1. **真实账本上的端到端行为**：本票的证据全部来自**内存 SQLite 的真实查询**，
   没有在真实 Host 的账本上跑过一轮完整的预览选择。
   真实账本上的多 source / 项目不符 / 读失败这三种情形，
   需要 MAIN 在自己的轮次里看到，本票**不代签**。
2. **`created_preview_input` 表缺失的旧库**：本票把它当作 `unreadable` 处理（读不动），
   这是有意的；但"旧库没有这张表"在真实环境里应当由迁移保证，不在本票范围。
3. **driver 的 `findPreviewJob` 轮询路径**没有在真实账本上跑过（本票不启动 Host）。

---

## 9. 交付路径与 SHA

| 交付物 | 路径 | SHA-256 | 字节 |
| --- | --- | --- | ---: |
| driver（改） | `C:\workSpace\videoWorkLine\Narralens-agents\main-integration\docs\execution\nl-011-queue-recovery\nl011-v2-materialize-host-driver.ts` | `f4dc8745226886db34fb86359773952eb5145f83d90ed66a5885debccdc314ab` | 183 113 |
| 共享只读函数（新） | `…\docs\execution\nl-011-queue-recovery\nl011-v2-preview-selection.ts` | `95fc4453c27307d434dd0dc2dd062efb258e1f871c0f23639708154cc3f77411` | 6 956 |
| 合同测试（新） | `…\tests\wave2\m3\nl011-v2-preview-selection.contract.test.ts` | `8f657c6af5b289063daf807189de6e1bb4b6aabc29e3bd8b39a560e02754cd4c` | 10 009 |
| 本回执（新） | `C:\workSpace\videoWorkLine\Narralens\docs\process\V2_NL011_PREVIEW_SELECTION_WORKER_RECEIPT_R1.md` | 见交付消息（不能内含自身哈希） | — |

**冻结的只读件（未改，供复核比对）**：

| 文件 | SHA-256 |
| --- | --- |
| `…\tests\wave2\m3\nl011-v2-renderer-identity-verdict.contract.test.ts`（R2 旧独审） | `8792930072fb931c5c89e9d7d7df6fa2a224a5d83f26049d6ab3a20248b113a8` |
| `…\docs\execution\nl-011-queue-recovery\nl011-v2-materialize-host-verdicts.ts`（R2 判据模块） | `98c108e7455bd30619d5de3849e7672d03e9a317a1e11b933ad40b04a9a08853` |
| driver 基线（票内 / MAIN 已核） | `f59f3f4f07de824df0e53d55870483ec88b18fb87e91ecea6059e0d66a0a4e56` |

---

## 10. 待复核

1. **未参与者的独立复核**：本票是实现方自测，**不构成**独立外审。
   授权票已写明"交付后由未参与者复核变更"。
2. **真实账本上的端到端**：见 §8 第 1 条。
3. **新 driver 冻结后的消费链核对**：实施稿 §"派发前划定范围"最后一句要求
   "新 driver 冻结后需要核对它与**两种工具身份**写入的实际消费链"——
   本票只负责把预览**选中**并交给下游（`previewJobId`），**没有**改动
   工具身份（proxy 的 `binary_path`/`binary_sha256`、native 的 preview receipt）那两条链，
   它们属于另一派发。**这一核对本票未做，也没有资格做。**
