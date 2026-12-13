# NL-011 · 迁移身份兼容处置 · 工作者回执 R1

任务：`task_301adf190e29`（dispatch `ctx_1984138e889b`）· 2026-12-14 · 唯一写入者（本派发）。
授权票：`docs/process/V2_NL011_MIGRATION_IDENTITY_COMPAT_RELEASE_R1.md`（2026-12-14）。
实施稿：`docs/process/V2_NL011_MIGRATION_IDENTITY_COMPAT_DRAFT.md`。
依据：原生独审 `docs/process/V2_NL011_NATIVE_PROVENANCE_INDEPENDENT_REVIEW_R1.md` **§6.2 方案 B**。
实施根：`C:\workSpace\videoWorkLine\Narralens-agents\main-integration`。
文档根：`C:\workSpace\videoWorkLine\Narralens`。

**状态：实现候选已交付，不是验收结论。** 本件不签任何阶段 PASS、不自签独立外审、不代签人验。
预览选择独审继续并行，本票**没有**触碰它的任何文件。

---

## 0. 一句话结论

按方案 B 把「与当前 pin 严格相等」改成「与**已发布身份集合**中的某一个相等」：
**当前 pin 仍对当前树严格**（字节、清单、pin 三者必须一致），
**已独审的旧摘要 `aaab316f…` 作为带自己清单的历史身份被承认**，
**未登记的摘要仍然被拒**。数据库里**一个字都没有改**：
旧收据原样读回，新迁移只刻印更新后的真实摘要。pin 与清单已用**现有生成器**重新生成并 `--check` 通过。

---

## 1. 开工前的核对（逐条）

| 项 | 票面 / 稿面声明 | 开工前实测 | 结论 |
| --- | --- | --- | --- |
| 实施根 HEAD | `fe665c32c491d2acc526fa4f05d334e58e436841` | `fe665c32c491d2acc526fa4f05d334e58e436841` | ✅ 一致 |
| 原生独审 SHA | `1624dfbca97fda60f4999f8c16c6ecaa11162595190176e130336cc8bc38a45f` | 同左（`docs/process/V2_NL011_NATIVE_PROVENANCE_INDEPENDENT_REVIEW_R1.md`） | ✅ 一致 |
| `src/host/agent-driven/research-template-v2-schema.ts` | `9a2b6608073c966f125863599d22d84fe4913f4da4a614d3e40b39b3d9316289` | 同左 | ✅ 一致 |
| `src/host/agent-driven/research-template-v2-identity.ts` | `30ff8165e0e58349c5fc26d660619a813ce04439dd9abe1edf379a137f92c006` | 同左 | ✅ 一致 |
| `contracts/agent-driven-a.v2.source-manifest.json` | `b69af193844c02e7aa49b49380dc912d1c51151ec2840df7d0771943c842c4f0` | 同左 | ✅ 一致 |
| `tests/agent-driven/integration/research-template-v2-schema.test.ts` | `e3697998e39ae8e6a1504d8022a96d43f0b3990b41077c92cb92235e961f39ee` | 同左 | ✅ 一致 |
| `tests/agent-driven/media/offline-guard.test.ts` | `680a102c92cd20d06a3e2fc5bea09b6184678059c6d1db1790265af805380ce8` | 同左 | ✅ 一致 |
| 回执 `docs/process/V2_NL011_MIGRATION_IDENTITY_COMPAT_WORKER_RECEIPT_R1.md` | 新建 | 不存在 | ✅ 满足 |

**开工时的树状态（记录在案）**：`tsx tools/build-research-v2-source-identity.ts --check` **exit 1**，
报 `STALE_RESEARCH_V2_SOURCE_IDENTITY:contracts/agent-driven-a.v2.source-manifest.json`。
这与原生独审 §5.3 的 N-3 记载一致（原生实现改了覆盖集，清单与 pin 已过期，v2 路径在改之前是断的）。

**旧 manifest 的保全（生成前）**：按票面要求，旧清单在**执行生成之前**保存到临时目录并核对 SHA：

```
/tmp/nl011-migcompat/old/agent-driven-a.v2.source-manifest.json
  sha256 = b69af193844c02e7aa49b49380dc912d1c51151ec2840df7d0771943c842c4f0
```

与稿面声明、与 NL-010 closure-count 修复回执**一致**。生成之后又核了一次，**仍是同一 SHA**
（历史原始回执与历史清单都没有被改动）。

---

## 2. 写入范围（白名单）

| # | 文件 | 动作 | 票前 SHA | 票后 SHA |
| --- | --- | --- | --- | --- |
| 1 | `src/host/agent-driven/research-template-v2-schema.ts` | 改（**只改那一处比较**） | `9a2b6608073c966f125863599d22d84fe4913f4da4a614d3e40b39b3d9316289` | `7ef90b5558a5ccc0409caaa0c696aa300b1a4e7f962a70dacba045f79008934d` |
| 2 | `src/host/agent-driven/research-template-v2-identity.ts` | 改（新增**已发布身份集合**） | `30ff8165e0e58349c5fc26d660619a813ce04439dd9abe1edf379a137f92c006` | `a6af8752a499d3b95d578450d175d7bb57644d7ecaf80bae2b19631aced0575c` |
| 3 | `contracts/agent-driven-a.v2.source-manifest.json` | **由现有生成器重新生成** | `b69af193844c02e7aa49b49380dc912d1c51151ec2840df7d0771943c842c4f0` | `d1de058c3ec585f8446717108f4a0678e19d160f7286c517b2ccf65ebb8882db` |
| 4 | `tests/agent-driven/integration/research-template-v2-schema.test.ts` | 改（新增 5 个用例） | `e3697998e39ae8e6a1504d8022a96d43f0b3990b41077c92cb92235e961f39ee` | `ccb0b1b23f79fc97a74eb4faf6816b956f8ac3ee0650bcac0058c4544ac512ab` |
| 5 | `tests/agent-driven/media/offline-guard.test.ts` | 改（**只对齐断言**） | `680a102c92cd20d06a3e2fc5bea09b6184678059c6d1db1790265af805380ce8` | `c4abe6aec4860d53035ccd2651e92cc66338edbe50272942acd2358efb91ac49` |
| 6 | `docs/process/V2_NL011_MIGRATION_IDENTITY_COMPAT_WORKER_RECEIPT_R1.md`（文档根） | 新建（本回执） | — | 见 §9 |

**白名单外一律未改**：**DDL 未改**（`contracts/agent-driven-a.v2.migration.sql` 的 SHA 仍是
`f4c91f839f5200aed9deb9c128bdc174e0e57ed0e50d4f9ddc7cacd1f50ce12d`）、
**SQL 语义未改**、**旧数据库未改**、**模板语义未改**、**历史收据未改**、
**原生身份冻结源码未改**、**预览选择候选未改**、
`tools/build-research-v2-source-identity.ts` **未改**（用的是现有生成器）、
`tsconfig.driver.json` 未改、未做任何 Git 写入。

---

## 3. 方案 B 的实现

### 3.1 两种校验被分开（这是方案的关键）

| | **当前代码完整性校验** | **历史不可变迁移收据的身份校验** |
| --- | --- | --- |
| 源码 | `verifyV2SourceIdentity(reader, expected = V2_SOURCE_IDENTITY_DIGEST)` | 原：`checks.v2_migration = v2[0]?.migration_sha256 === identity.digest`；**现**：`checks.v2_migration = isPublishedV2SourceIdentity(v2[0]?.migration_sha256)` |
| 回答的问题 | 「**这棵树**是否仍实现被冻结的那个身份？」 | 「**这个收据**是不是被某个**已发布的**实现写下的？」 |
| 严格程度 | **仍然严格**：字节、清单文件表、闭包元数据、清单自身的 identity 字段、pin，五者必须一致 | **仍然是闭合的**：已发布集合之外**一律拒绝**；集合内每一条都带自己的清单 |
| 本票的影响 | 覆盖集变了 ⇒ 身份变了 ⇒ pin 与清单**必须再生成**（§5 已生成并 `--check` 通过） | 历史收据不再与**当前** pin 严格相等 ⇒ **既有库不再必断** |

### 3.2 已发布身份集合（`research-template-v2-identity.ts`）

新增三块：

1. **历史身份的清单（77 个成员与各自的摘要）**，以紧凑的元组表记录；
2. **`V2_PUBLISHED_HISTORICAL_IDENTITY_DIGEST` = `aaab316f…`**（已独审的那一个）；
3. **`isPublishedV2SourceIdentity(digest)`**：当前 pin 算数，已发布的历史身份算数，
   **两者之外的一律不算数**。

**这条登记项不是被相信的，是被重算的**：
`publishedHistoricalV2SourceIdentities()` 用生产规则 `canonicalJson` 重算清单体的摘要，
**必须等于它声明的 digest**，否则抛 `V2_PUBLISHED_HISTORICAL_IDENTITY_DRIFT`。
所以登记项一旦被篡改，模块会**拒绝**它，而不是照单全收。

**审计链（可独立复核）**：登记项渲染出的清单文本与**历史发布的那份清单文件逐字节相同**
（实测 `true`，见 §6 的命令与输出）。也就是说：代码里带着的那份历史清单，
就是当年发布在 `contracts/agent-driven-a.v2.source-manifest.json` 上、NL-010 独审逐文件复算过的那一份。

### 3.3 只改了一处比较

`research-template-v2-schema.ts` 里**只有一行判定变了**：

```ts
// 票前
checks.v2_migration = identity !== null && v2[0]?.migration_sha256 === identity.digest;
// 票后
checks.v2_migration = identity !== null && isPublishedV2SourceIdentity(v2[0]?.migration_sha256);
```

- `identity !== null` **保留**：当前树仍必须**严格**通过 pin + 清单校验，
  否则整条链判负（这是"当前源码仍严格验 pin 与 manifest"）。
- **检查项数量不变（仍是 26 项）**，键名不变，**没有任何一项被删**。
- 收据的**其它每一项仍逐项核对**：schema 指纹（`v2_from` / `v2_to` / `v2_target`）、
  父链（`v2_parent`）、备份形态（`v2_backup`）、版本记录（`v2_row_cardinality` / `v2_row_fields`）、
  身份（`v2_identity`）、SQL 绑定（`v2_source_identity`）——全部原样。
  **放宽的只有"这个摘要是不是已发布的"这一项。**

### 3.4 迁移侧一字未改

`migrateResearchTemplateV2Schema` 仍然是
`const identity = verifyV2SourceIdentity(...)` ⇒ 写进新收据的 `migration_sha256`
**就是更新后的真实摘要**（新库实测 = 新 pin `3e337a93…`）。
**历史收据不回写**、**数据库不动**、**不重签发**——这就是方案 B 与方案 A 的分界。

---

## 4. 旧摘要的核实（稿面点名）

| 项 | 核实结果 | 证据 |
| --- | --- | --- |
| **旧摘要** | `aaab316f7308064ab94d3534c185fcd90881550852033236951b10dea35be4e5` | 旧清单的 `identity_sha256`、旧 pin、NL-010 独审结论三者一致 |
| **旧摘要的 manifest** | 77 个成员（1 个 SQL + 76 个实现文件），version 4 | 旧清单文件（已保全，SHA `b69af193…`） |
| **manifest 体的重算** | 用生产 `canonicalJson` 重算旧清单体 ⇒ `aaab316f…`，与清单自述、与 pin **三者吻合** | 实测 `MATCH: true` |
| **旧摘要的 SQL** | `f4c91f839f5200aed9deb9c128bdc174e0e57ed0e50d4f9ddc7cacd1f50ce12d` | 与**当前** SQL 文件的 SHA **相同** ⇒ SQL 字节未变，**旧身份与新身份覆盖的是同一份 SQL** |
| **旧摘要的目标 schema** | `2fb3a15b2f19dad23d3d461a36b18c3c7090e5d510912740fcc6d121b8307e47`（冻结值，未动） | `research-template-v2-schema.ts` 的 `V2_TARGET_SHA256` 未改 |
| **迁移收据来源** | `personal-research-film@2`，父链指向 `personal-research-film@1`，父链摘要指向 research-v1 收据 | 旧库夹具里逐项核对（§6 用例） |

**登记项与历史文件的逐字节相同性**：代码里渲染出的历史清单文本与保全在临时目录的
旧清单文件**完全相同**（实测 `true`）。这是"登记项确实就是当年那一份"的最强证据。

---

## 5. pin 与清单的再生成（用现有生成器）

源码定稿后执行，**不是手改常量**：

```
$ tsx tools/build-research-v2-source-identity.ts
Generated the research-v2 source identity 3e337a93e6613ef5ac1bdf63ef50c870231e847c69bed168c47393c2051c05c4 over 77 covered files

$ tsx tools/build-research-v2-source-identity.ts --check
Verified the research-v2 source identity 3e337a93e6613ef5ac1bdf63ef50c870231e847c69bed168c47393c2051c05c4 over 77 covered files
```

| 项 | 旧 | 新 |
| --- | --- | --- |
| **真旧摘要** | `aaab316f7308064ab94d3534c185fcd90881550852033236951b10dea35be4e5` | — |
| **当前摘要（pin）** | `aaab316f…` | `3e337a93e6613ef5ac1bdf63ef50c870231e847c69bed168c47393c2051c05c4` |
| 清单文件 SHA | `b69af193844c02e7aa49b49380dc912d1c51151ec2840df7d0771943c842c4f0` | `d1de058c3ec585f8446717108f4a0678e19d160f7286c517b2ccf65ebb8882db` |
| 覆盖集 | 77 个路径 | **同一批 77 个路径**（闭包元数据逐字相同） |
| 成员摘要变化 | — | **8 个成员**：`agent-driven-a.schema.json`、`agent-driven-types.ts`、`prepared-preview.ts`、`fixed-workflow-service.ts`、`revision-store.ts`、`media-process-policy.mjs`（原生实现与在途改动带来），以及 **`research-template-v2-identity.ts`、`research-template-v2-schema.ts`（本票带来）** |

**新的当前摘要与已发布的历史摘要是两个不同的值**（`3e337a93…` ≠ `aaab316f…`），
所以"当前 pin"与"历史身份"在登记集合里是**两条不同的条目**，不会互相顶替。

**没有直接使用任何中间值**：pin 与清单都是在源码定稿**之后**由生成器算出来的。

---

## 6. 自验

### 6.1 命令、退出码、用例数

| # | 命令 | 退出码 | 用例数 | 结果 |
| --- | --- | ---: | ---: | --- |
| 1 | `node_modules/.bin/tsx tools/build-research-v2-source-identity.ts --check`（生成器 check） | **0** | — | `Verified … 3e337a93… over 77 covered files` |
| 2 | `node_modules/.bin/vitest run --config vitest.config.ts tests/agent-driven/integration/research-template-v2-schema.test.ts`（**定向旧库兼容**） | **0** | **15 / 15** | 全绿（原 10 + 新 5） |
| 3 | `node_modules/.bin/vitest run --config vitest.config.ts tests/agent-driven/integration/research-template-v2-source-identity.test.ts`（**源码身份**） | **0** | **29 / 29** | 全绿 |
| 4 | `node_modules/.bin/vitest run --config vitest.config.ts tests/agent-driven/media/offline-guard.test.ts`（**offline-guard**） | **0** | **8 / 8** | 全绿（原 7 红 1 → 全绿） |
| 5 | `node_modules/.bin/tsc --noEmit`（**tsc**） | **0** | — | 通过 |
| 6 | `node_modules/.bin/vitest run --config vitest.config.ts tests/agent-driven/media/native-preview-tool-identity.test.ts tests/agent-driven/media/media-process-policy.test.ts tests/agent-driven/media/process-group-inheritance.test.ts tests/wave2/m3/nl011-v2-renderer-identity-verdict.contract.test.ts`（**原生独审 §6.2 第 3 步的回归闸门，本票加跑**） | **0** | **65 / 65**（24+3+1+37） | 全绿 |

第 6 项是**超出授权票清单**的，如实登记：原生独审 §6.2 第 3 步把这一组列为本改动的回归闸门，
而授权票的清单较窄。它们全是**单元/合同测试**，不启动 Host、不渲染、不下载。

### 6.2 新增的 5 个用例（`research-template-v2-schema.test.ts`）

| # | 用例 | 证明了什么 |
| ---: | --- | --- |
| 1 | still verifies an old v2 database and reads its historical receipt back as it is | **旧库兼容**：临时旧库（收据刻印旧摘要 `aaab316f…`）**26 项检查全绿**；历史收据**原样读回**（逻辑快照逐字节相同）；**无额外迁移**（收据仍 1 行）、**无第二次备份**；并按 MAIN 中间复核的要求，**实际调用产品幂等入口 `enableResearchTemplateV2Schema`** 走已迁移分支后，回执 / 逻辑快照 / 备份数**原样**，再**关店重开 `RevisionStore`** 证明**跨实例**读回仍绿 |
| 2 | records the current source identity in a NEW v2 database and in the published set | **新库记录当前真实摘要**（= 新 pin `3e337a93…`），且该摘要在已发布集合内；当前 pin ≠ 历史摘要 |
| 3 | refuses a receipt that names an identity nobody published | **未知摘要拒绝**：`checks.v2_migration` 为 false、整链判负，而**其它项仍为真**（证明只放宽了一处）；`isPublishedV2SourceIdentity` 拒绝它 |
| 4 | publishes the historical identity with the manifest that was reviewed, and only that one | **历史登记项自证**：恰好 1 条；digest = 已独审值；清单体**重算**等于该 digest；77 个成员；SQL 成员摘要不变；集合外的、非字符串的、非摘要的一律拒绝 |
| 5 | refuses a tampered source: the current tree still answers strictly to its pin | **被篡改源码拒绝**：改动一个覆盖文件的字节 ⇒ 当前身份校验失败 ⇒ 收据不被接受（当前树仍严格） |

### 6.3 旧摘要与当前摘要的实测记录（票面点名要报的）

| 量 | 值 |
| --- | --- |
| **真旧摘要** | `aaab316f7308064ab94d3534c185fcd90881550852033236951b10dea35be4e5`（旧清单体用生产 `canonicalJson` 重算所得，与清单自述、旧 pin、NL-010 独审三者吻合） |
| **当前摘要** | `3e337a93e6613ef5ac1bdf63ef50c870231e847c69bed168c47393c2051c05c4`（生成器在源码定稿后算出，`--check` 复验通过） |
| **未知摘要拒绝结果** | 收据刻印 `f×64` ⇒ `checks.v2_migration === false`、整链判负；`isPublishedV2SourceIdentity('f'.repeat(64)) === false` |
| **独立临时库** | 每个用例一个 `mkdtemp(join(tmpdir(), 'narralens-research-v2-'))`，用完即删；**没有碰生产库** |
| **字节核验** | 旧清单保全 SHA `b69af193…`（生成前后各核一次，相同）；登记项渲染文本与该保全文件**逐字节相同**（实测 `true`）；新清单 SHA `d1de058c…`；pin 槽与清单 `identity_sha256` 同为 `3e337a93…`；SQL 成员 SHA `f4c91f83…` 未变 |

### 6.4 offline-guard 的对齐

票面："将既有断言对齐已受控的 checkpoint 模块，**不删任何 pin**"。

- 实际 pin（`src/host/render/openfilm-render-pin.json`）的 `guard_module_sha256` 现在有 **5** 个键，
  第 5 个是 **`src/host/render/native-render-checkpoints.mjs`**（已受控的 checkpoint 模块）。
- 断言由 4 键改为 **5 键**，**加进**了 checkpoint 模块；**没有删掉任何一条 pin**，
  **没有改 pin 文件本身**（它不在白名单内，也确实没动）。
- 第二条用例"is on disk exactly as the pin records it"本来就遍历 pin 的全部条目，
  所以 checkpoint 模块的**字节核验**随之自动覆盖 ⇒ **8/8 全绿**。

---

## 7. NOT_RUN 与边界

**未运行**（授权票明令）：生产 Host、测试 Host、渲染、下载、H5 / PLAN / Route B、恢复操作；
**未做任何 Git 写入**（无 `add` / `commit` / `push` / `reset` / `stash`）。

**未验证的项（如实登记）**：

1. **生产库上的读回**：本票的全部证据来自**临时测试库**。
   生产库读取、迁移与真实 Host **明确不在草案范围**，本票也没做。
2. **原生腿能否 BOUND**：§6.3 边界依旧——原生腿仍取决于那一次渲染是否真的经浏览器启动，
   本票**不改变**这一点，也**不签**它。
3. **`V2_SOURCE_MANIFEST_VERSION` 没有递增**：清单的**格式**没有变（仍是
   `narralens.research-v2.source-manifest@1` / version 4），变的是**清单所描述的覆盖集内容**，
   而内容由 `identity_sha256` 命名，所以版本号不变是自洽的。
   清单体本身的哈希变了，由 `identity_sha256` 承担这个变化。
4. **方案 B 的策略代价**：原生独审 §6.2 写明——B 把「陈旧实现可检测」换成
   「未知实现可检测」。本票**照此实施**，但**这个取舍是 MAIN 的决定**，本票不代签。
   实现的边界是：集合内**只有一条**历史身份，且它带自己的清单并被重算核验。

---

## 8. 与其它两条线的关系

| 线 | 关系 |
| --- | --- |
| **原生实现（另一派发）** | 本票**未触碰**它的任何文件。它带来的覆盖集变化（8 个成员里的 6 个）是本票重新生成 pin 的原因；本票的改动（2 个成员）也会再次改变摘要，所以**再生成必须在本票之后**，且**已经**在本票之后做过一次。 |
| **预览选择独审（并行）** | 本票**未触碰**它的任何文件（`nl011-v2-preview-selection.ts`、其合同测试与 driver 均未动）。 |

---

## 9. 交付路径与 SHA

| 交付物 | 路径 | SHA-256 | 字节 |
| --- | --- | --- | ---: |
| 已发布身份集合（改） | `…\src\host\agent-driven\research-template-v2-identity.ts` | `a6af8752a499d3b95d578450d175d7bb57644d7ecaf80bae2b19631aced0575c` | 73 842 |
| 收据读侧（改） | `…\src\host\agent-driven\research-template-v2-schema.ts` | `7ef90b5558a5ccc0409caaa0c696aa300b1a4e7f962a70dacba045f79008934d` | 34 135 |
| 清单（生成器再生成） | `…\contracts\agent-driven-a.v2.source-manifest.json` | `d1de058c3ec585f8446717108f4a0678e19d160f7286c517b2ccf65ebb8882db` | 14 694 |
| 旧库兼容用例（改） | `…\tests\agent-driven\integration\research-template-v2-schema.test.ts` | `ccb0b1b23f79fc97a74eb4faf6816b956f8ac3ee0650bcac0058c4544ac512ab` | 32 427 |
| offline-guard 断言（改） | `…\tests\agent-driven\media\offline-guard.test.ts` | `c4abe6aec4860d53035ccd2651e92cc66338edbe50272942acd2358efb91ac49` | 7 886 |
| 本回执（新） | `C:\workSpace\videoWorkLine\Narralens\docs\process\V2_NL011_MIGRATION_IDENTITY_COMPAT_WORKER_RECEIPT_R1.md` | 见交付消息（不能内含自身哈希） | — |

**冻结的只读件（未改，供复核比对）**：

| 文件 | SHA-256 |
| --- | --- |
| `docs/process/V2_NL011_NATIVE_PROVENANCE_INDEPENDENT_REVIEW_R1.md`（原生独审） | `1624dfbca97fda60f4999f8c16c6ecaa11162595190176e130336cc8bc38a45f` |
| `contracts/agent-driven-a.v2.migration.sql`（DDL / SQL，未改） | `f4c91f839f5200aed9deb9c128bdc174e0e57ed0e50d4f9ddc7cacd1f50ce12d` |
| `tools/build-research-v2-source-identity.ts`（生成器，未改） | `fd83a90eae4fb2a8ca5d7e74ad72b1b160a1405c98ca547694781574a65b24c9` |
| 旧清单（保全在 `/tmp/nl011-migcompat/old/`） | `b69af193844c02e7aa49b49380dc912d1c51151ec2840df7d0771943c842c4f0` |

---

## 10. 待复核

1. **未参与者的独立复核**：本票是实现方自测，**不构成**独立外审。
2. **方案 B 的策略取舍需要 MAIN 明写**：陈旧实现可检测 → 未知实现可检测（§7 第 4 条）。
3. **生产库上的读回**不在本票范围，需在集成时按 MAIN 的路径确认。
4. **原生腿**：仍然 OPEN，不由本票改变、不由本票签。
