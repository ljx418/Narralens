# NL-011 迁移身份兼容 · 未参与者独立复核 R1

日期：2026-12-14（Asia/Shanghai）
复核者：ClaudeCode worker（Orca Task `task_8fba094ac324` / Dispatch `ctx_a759fcaefcfd`），**未参与兼容实施**
复核对象：`docs/process/V2_NL011_MIGRATION_IDENTITY_COMPAT_WORKER_RECEIPT_R1.md`（SHA `06b587aaf80ae76db64e06ebde0af8c9e0ef996367eb45ab3b3fadf1fbbe06b5`，实测一致）
文档根：`C:\workSpace\videoWorkLine\Narralens`　实施根：`C:\workSpace\videoWorkLine\Narralens-agents\main-integration`
依据票：`docs/process/V2_NL011_MIGRATION_IDENTITY_COMPAT_RELEASE_R1.md`、`docs/process/V2_NL011_MIGRATION_IDENTITY_COMPAT_DRAFT.md`、`docs/process/V2_NL011_NATIVE_PROVENANCE_INDEPENDENT_REVIEW_R1.md` **§6.2 方案 B**（SHA `1624dfbca97fda60f4999f8c16c6ecaa11162595190176e130336cc8bc38a45f`，实测一致）

> **本复核只读，未改任何源码、未改任何数据库、未做任何 Git 写入。** 未启动 Host、未渲染、未跑 H5 / PLAN / Route B、未下载。复跑仅限定向用例与类型检查，并**使用临时测试库**。
> **本复核不签** NL-011 readiness、**不签** H5、**不放行**任何阶段、**不代签**方案 B 的策略取舍（那是 MAIN 的决定）。

---

## 0. 结论摘要

**方案 B 按原生独审 §6.2 的要求落地，且落地得比那张纸更严。** 三项结论分别如下（票面要求分开给）：

| 结论维度 | 结论 | 一句话依据 |
|---|---|---|
| **① 历史兼容**（已迁移的既有 v2 库） | ✅ **通过** | 旧收据（刻印 `aaab316f…`）在**产品自己的幂等入口**（`enableResearchTemplateV2Schema`）与**关店重开**两条路径上都**原样读回**：26 项检查全绿、逻辑快照逐字节相同、**无第二次备份**、收据仍 1 行；**断链/目标 schema/未知摘要仍拒绝** |
| **② 现行源码完整性**（pin / 清单 / 字节） | ✅ **通过** | `tools/build-research-v2-source-identity.ts --check` **exit 0**（`Verified … 3e337a93… over 77 covered files`）；`tsc --noEmit` exit 0；**篡改一个覆盖文件的字节 ⇒ 当前身份校验失败 ⇒ 收据不被接受**（新用例 5）——即**兼容在当前源码完整性校验之后**，没有反过来 |
| **③ 当前源码集成**（这棵树现在是否自洽、可否被接受） | ⚠️ **有条件通过** | pin、清单、源码三者现在**自洽**（`3e337a93…`），v2 路径由「断」恢复为「通」；**但**「当前身份」仍是一个**随覆盖集字节漂移**的量——本票自己就改了两个成员，所以**今后任何覆盖文件的变化都要再生成一次**（§5.6）；且**方案 B 的策略代价**（陈旧实现可检测 → 未知实现可检测）**仍待 MAIN 明写**，我不代签 |

**没有发现阻断项。** 回执的技术陈述我逐条复现，**实测全部相符**（§4）；我另外做了三处回执没有做的独立取证：

| 我的独立取证 | 结果 |
|---|---|
| **登记项渲染出的历史清单文本** 与**保全的旧清单文件**、与**一份独立留档**（`/tmp/redtree/contracts/…`，SHA 同为 `b69af193…`）**逐字节相同** | ✅ 14694 字节全等；77 个成员路径、77 个成员摘要、闭包元数据、format/version、identity_sha256 **逐项相同** |
| **schema 模块的差分**（对比独立留档的票前基线 `9a2b6608…`） | ✅ **只有一处判定变了**（外加一行 import 与一段说明注释）；把改动反向撤掉后**逐字节重建出票前基线 SHA** ⇒ 该文件没有别的改动 |
| **登记项不是被相信而是被重算** | ✅ `publishedHistoricalV2SourceIdentities()` 用生产 `canonicalJson` 重算清单体摘要，**必须等于**它声明的 `aaab316f…`，否则抛 `V2_PUBLISHED_HISTORICAL_IDENTITY_DRIFT`；我实测重算值 == 声明值 |

**残余与边界**（§5）：R-1 生产库未验（全部证据来自临时库）；R-2 方案 B 的策略代价待 MAIN 明写、且登记项**单调增长**；R-3 覆盖集里**每个文件**的字节变化都会改身份（操作负担）；R-4 「断链 / 目标 schema 不符」有机制保障但**没有专门的新用例**；R-5 `offline-guard.test.ts` 的**票前 SHA 无独立留档可字节复核**（实质变更已核实）。

**真实 Chromium / FFmpeg 同轮产物证据**按票面要求**留给获准运行窗口**，本复核不代跑、不代签。

---

## 1. 冻结候选与只读件核对（任一变化即停 —— 实测全部一致，未停）

| 项 | 票面/回执钉住值 | 实测 | 一致 |
|---|---|---|---|
| 实施根 HEAD | `fe665c32c491d2acc526fa4f05d334e58e436841` | 同 | ✅ |
| 实施回执 `V2_NL011_MIGRATION_IDENTITY_COMPAT_WORKER_RECEIPT_R1.md` | `06b587aaf80ae76db64e06ebde0af8c9e0ef996367eb45ab3b3fadf1fbbe06b5` | 同 | ✅ |
| `src/host/agent-driven/research-template-v2-identity.ts`（终值） | `a6af8752a499d3b95d578450d175d7bb57644d7ecaf80bae2b19631aced0575c` | 同 | ✅ |
| `src/host/agent-driven/research-template-v2-schema.ts`（终值） | `7ef90b5558a5ccc0409caaa0c696aa300b1a4e7f962a70dacba045f79008934d` | 同 | ✅ |
| `contracts/agent-driven-a.v2.source-manifest.json`（终值） | `d1de058c3ec585f8446717108f4a0678e19d160f7286c517b2ccf65ebb8882db` | 同 | ✅ |
| `tests/agent-driven/integration/research-template-v2-schema.test.ts`（终值） | `ccb0b1b23f79fc97a74eb4faf6816b956f8ac3ee0650bcac0058c4544ac512ab` | 同 | ✅ |
| `tests/agent-driven/media/offline-guard.test.ts`（终值） | `c4abe6aec4860d53035ccd2651e92cc66338edbe50272942acd2358efb91ac49` | 同 | ✅ |
| 原生独审回执（只读件） | `1624dfbca97fda60f4999f8c16c6ecaa11162595190176e130336cc8bc38a45f` | 同 | ✅ |
| `contracts/agent-driven-a.v2.migration.sql`（DDL/SQL，只读件） | `f4c91f839f5200aed9deb9c128bdc174e0e57ed0e50d4f9ddc7cacd1f50ce12d` | 同 | ✅ |
| `tools/build-research-v2-source-identity.ts`（生成器，只读件） | `fd83a90eae4fb2a8ca5d7e74ad72b1b160a1405c98ca547694781574a65b24c9` | 同 | ✅ |
| `src/host/render/openfilm-render-pin.json`（只读件） | `85fb3b4ff2fce9753b186aafaa97482adf1afb791e4211240ad8b6e7a7187953` | 同 | ✅ |

**旧清单的保全**：回执 §1 称旧清单在生成前保存到 `/tmp/nl011-migcompat/old/agent-driven-a.v2.source-manifest.json`。**实测该文件仍在，SHA `b69af193844c02e7aa49b49380dc912d1c51151ec2840df7d0771943c842c4f0`**，与票面声明、与 NL-010 closure-count 修复回执**一致** ✓（生成前后各核一次的第二核我无法重演，只能确认当前字节）。

**一份独立留档**（本复核新发现，非本票产物）：`/tmp/redtree/contracts/agent-driven-a.v2.source-manifest.json` 的 SHA **同为 `b69af193…`** ⇒ 那份历史清单有两处互不相干的留档，可交叉核对。

---

## 2. 兼容机制复核（读生产代码，不采信回执自述）

### 2.1 两种校验被分开 —— 方案 B 的关键，做对了 ✅

| | **当前代码完整性校验** | **历史不可变迁移收据的身份校验** |
|---|---|---|
| 源码 | `verifyV2SourceIdentity(reader, expected = V2_SOURCE_IDENTITY_DIGEST)`（`research-template-v2-identity.ts`） | `checks.v2_migration = identity !== null && isPublishedV2SourceIdentity(v2[0]?.migration_sha256)`（`research-template-v2-schema.ts:527`） |
| 回答的问题 | 「**这棵树**是否仍实现被冻结的那个身份？」 | 「**这个收据**是不是被某个**已发布的**实现写下的？」 |
| 严格程度 | **未放宽**：字节、清单文件表、闭包元数据、清单自身的 identity 字段、pin，五者仍必须一致 | **仍然闭合**：已发布集合之外**一律拒绝** |
| 顺序 | **先执行**：`identity !== null` 仍是前置条件 ⇒ 当前树不匹配 pin 时，整条链判负 | 后执行 |

**「兼容在完整性校验之后」这一点有直接证据**：新用例「refuses a tampered source」把一个覆盖文件的字节改掉（`readerOverTampered`），结果是 `checks.v2_migration === false`、整链判负——**尽管**该收据刻印的摘要本身是**已发布的**历史身份。⇒ **当前源码的完整性没有被历史兼容绕过** ✅（票面点名要核的那一条）。

### 2.2 差分范围：schema 模块**只有一处判定**变了 ✅（我独立重建）

对比独立留档里的**票前基线**（`/tmp/redtree/src/host/agent-driven/research-template-v2-schema.ts`，SHA `9a2b6608…` = 票面声明的票前值），差分**只有**：

1. 一行 import（`isPublishedV2SourceIdentity`）；
2. **一处判定**（`checks.v2_migration`）；
3. 判定上方一段 14 行说明注释。

**我把这三处反向撤掉后重算 SHA，得到 `9a2b6608073c966f125863599d22d84fe4913f4da4a614d3e40b39b3d9316289` —— 与票前基线逐位相同** ⇒ 该文件**没有别的改动**。检查项**仍是 26 项**、键名未变、**没有任何一项被删**；收据的其它每一项仍逐项核对（`v2_from`/`v2_to`/`v2_target` 指纹与目标 schema、`v2_parent` 父链、`v2_backup` 备份形态、`v2_row_cardinality`/`v2_row_fields` 版本行、`v2_identity`、`v2_source_identity` SQL 绑定）。

### 2.3 identity 模块的差分：登记项 + 一个共用规则 ✅

对比留档基线（`30ff8165…`）：**+195 / −3**，内容是三块：

1. **pin 槽**由生成器改写（`aaab316f…` → `3e337a93…`）；
2. **已发布身份集合**（历史清单的 77 个成员元组表 + 声明的 digest + `isPublishedV2SourceIdentity`）；
3. **抽出共用规则** `v2SourceManifestBodyDigest(body)`，`computeV2SourceIdentity` 改为调用它 ⇒ **登记项与生成器不可能对「什么是一个身份」有分歧**（这是好设计，我认可）。

### 2.4 迁移侧一字未改 ✅

`migrateResearchTemplateV2Schema` 仍然是 `const identity = verifyV2SourceIdentity(...)` ⇒ **写进新收据的 `migration_sha256` 就是当前真实摘要**（新库实测 = `3e337a93…`，见 §4 #5）。**历史收据不回写、数据库不动、不重签发** —— 方案 B 与方案 A 的分界守住了。

---

## 3. 旧身份登记与历史留档的逐项匹配（票面点名）

我做了**三条**互相独立的取证：

| 取证 | 方法 | 结果 |
|---|---|---|
| **登记项 ⇄ 保全的旧清单文件** | 把 `publishedHistoricalV2SourceIdentities()[0].manifest` 按生产渲染方式还原为文本，与 `/tmp/nl011-migcompat/old/…` **逐字节比较** | ✅ **全等**（14694 字节 = 14694 字节） |
| **登记项 ⇄ 独立留档** | 与 `/tmp/redtree/contracts/…`（SHA 同为 `b69af193…`）逐字节比较 | ✅ **全等** |
| **逐项** | 77 个成员**路径**逐项、77 个成员**摘要**逐项、闭包元数据、format/version、`identity_sha256` | ✅ 全部相同 |

**登记项不是被相信，是被重算**（`research-template-v2-identity.ts`）：

```ts
const manifest = parseV2SourceManifest(renderPublishedHistoricalManifest());
if (manifest.identity_sha256 !== V2_PUBLISHED_HISTORICAL_IDENTITY_DIGEST) {
  throw new Error('V2_PUBLISHED_HISTORICAL_IDENTITY_DRIFT');
}
```

我实测：**重算值 == 声明值 == `aaab316f…`** ✓；登记项**恰好 1 条** ✓。

**接受矩阵**（我实测 `isPublishedV2SourceIdentity`）：

| 输入 | 结果 |
|---|---|
| 当前 pin `3e337a93…` | ✅ 算数 |
| 历史 `aaab316f…` | ✅ 算数 |
| 未知摘要 `f…f` | ❌ 不算数 |
| 历史摘要的**大写**形式 | ❌ 不算数 |
| 非字符串（数字 / null / 空串） | ❌ 不算数 |

**当前 pin ≠ 历史摘要**（两个不同的值，不会互相顶替）✓。

**SQL 字节未变**：登记项里的 SQL 成员摘要 `f4c91f83…` == **当前** `contracts/agent-driven-a.v2.migration.sql` 的实测 SHA ⇒ **旧身份与新身份覆盖的是同一份 SQL**，历史收据的 SQL 绑定项仍然成立 ✓。

**清单差分**：旧清单 `aaab316f…` → 新清单 `3e337a93…`，**路径集合相同（77）、闭包元数据相同、format/version 相同**，**成员摘要变化 8 个**——与回执 §5 所列**完全一致**（`agent-driven-a.schema.json`、`agent-driven-types.ts`、`prepared-preview.ts`、`fixed-workflow-service.ts`、`revision-store.ts`、`media-process-policy.mjs` ← 原生实现与在途改动；`research-template-v2-identity.ts`、`research-template-v2-schema.ts` ← 本票）。

---

## 4. 我独立复跑的命令结果（只读；临时测试库；无 Host、无渲染、无 PLAN/H5/Route B、无下载、无 Git 写入）

| # | 命令 | 退出码 | 结果 |
|---|---|---|---|
| 1 | `sha256sum`（回执 + 5 个交付文件 + 5 个只读件） | 0 | **11 项逐位一致**（§1） |
| 2 | `tsx tools/build-research-v2-source-identity.ts --check` | **0** | `Verified the research-v2 source identity 3e337a93… over 77 covered files` —— **生成器闸门绿** |
| 3 | `vitest run … tests/agent-driven/integration/research-template-v2-schema.test.ts` | **0** | **`Tests 15 passed (15)`**（原 10 + 新 5）—— 旧库兼容定向套件全绿 |
| 4 | `vitest run … tests/agent-driven/integration/research-template-v2-source-identity.test.ts` | **0** | **`Tests 29 passed (29)`** —— 源码身份套件全绿（此前在原生票后是 6 红） |
| 5 | `vitest run … tests/agent-driven/media/offline-guard.test.ts` | **0** | **`Tests 8 passed (8)`** —— 此前那条「4 个 guard 模块」红**已转绿** |
| 6 | `tsx /tmp/nl011-compat-review/registry.ts`（只读直调登记项） | 0 | 登记项 **1 条**、77 成员、重算值 == 声明值、当前 ≠ 历史；接受矩阵见 §3 |
| 7 | `tsx /tmp/nl011-compat-review/render.ts`（登记项渲染文本 ⇄ 旧清单 ⇄ 独立留档） | 0 | **两处均逐字节全等**；成员路径/摘要、闭包、format/version、`identity_sha256` 逐项相同 |
| 8 | 反向重建 schema 基线（撤 import + 注释 + 判定） | 0 | 重建 SHA **== `9a2b6608…`** ⇒ 该文件只有那一处判定变了 |
| 9 | 清单差分（旧 ⇄ 新） | 1（有差异，符合预期） | 路径/闭包/version 相同；**成员摘要变化 8 个**（与回执一致）；SQL 成员未变 |
| 10 | `vitest run … native-preview-tool-identity / media-process-policy / process-group-inheritance / nl011-v2-renderer-identity-verdict.contract`（原生独审 §6.2 第 3 步的回归闸门） | **0** | **`Tests 65 passed (65)`**（24+3+1+37） |
| 11 | `tsc --noEmit` | **0** | 无输出（24.9 s） |
| 12 | pin 复核：读 `guard_module_sha256` 的键与字节 | 0 | 仍是 **5** 个键（含 checkpoint），pin 文件**未改**（`85fb3b4f…`） |

**未运行**：真实 Host、测试 Host、真实渲染、媒体任务、GPU、下载 / 网络、H5 / PLAN / Route B、宽集（产品套件全量）、任何生产库读写、任何恢复操作、任何 Git 写入（无 `add`/`commit`/`push`/`reset`/`stash`）。

---

## 5. 复核结论与剩余风险

### 5.1 历史兼容（既有 v2 库）：✅ 通过

- **旧库原样读回**：临时库先跑真实迁移，再用**夹具**把收据刻印成当年的 `aaab316f…`（夹具自己**先取出并复原**不可变触发器，**不假装生产改过收据**）⇒ **26 项检查全绿**、`checks.v2_migration === true`、收据**逐行相同**、逻辑快照**逐字节相同**、备份文件清单**不变**、收据仍 **1 行**。
- **实际启动与幂等迁移路径都沿用该受控历史身份**：测试**实际调用产品入口** `enableResearchTemplateV2Schema`（→ `migrateResearchTemplateV2Schema` 的「已迁移」分支 → `applyAgentSchema`），走完后**回执/逻辑快照/备份数原样**；**关店重开 `RevisionStore`** 后**跨实例**读回仍绿 ⇒ 不依赖某个打开句柄。
- **仍然拒绝**：未知摘要 ⇒ `checks.v2_migration === false`、整链判负，而**其它项仍为真**（证明只放宽了一处）；`isPublishedV2SourceIdentity` 亦拒。
- **未发布 ≠ 陈旧**：集合外一律拒。

### 5.2 现行源码完整性：✅ 通过

- pin / 清单 / 源码三者一致，`--check` exit 0；`tsc --noEmit` exit 0。
- **被篡改的源码不被接受**（§2.1）：当前树不匹配 pin 时，历史身份**不能**替它背书。

### 5.3 当前源码集成：⚠️ 有条件通过

- 本票把 v2 路径从「原生票后断裂」（我在原生独审里实测 6 红 / 8 红）恢复到**全绿**（15/15、29/29、8/8、65/65、生成器 exit 0）⇒ **集成方向正确、结果可复核**。
- **条件**：① **方案 B 的策略取舍必须由 MAIN 明写**（§5.4）；② 今后**任何**覆盖文件的字节变化都要**再生成一次** pin 与清单（§5.5）；③ **生产库上的读回**未验（§5.3 附注）。

### 5.4 R-2（残余，策略层）方案 B 的代价由 MAIN 承担

原生独审 §6.2 已写明：B 把「**陈旧实现可检测**」换成「**未知实现可检测**」。本票**照此实施**且没有偷跑扩大——集合内**只有一条**历史身份，它带自己的清单并被重算核验。但要点名三条：

1. **一旦发布就永远算数**：登记项没有「有效期」也没有「撤回」；若将来复审认为那条历史身份不应再被接受，只能再改代码（**单调增长**）。
2. **接受的是「实现身份」而不是「代码正确性」**：历史身份被接受，只说明「这份收据是由那个已独审的实现写下的」，**不代表**那个实现今天仍然可接受用于任何别的用途。代码注释把这条写清楚了（`isPublishedV2SourceIdentity` 的文档注释明确说「是否仍可接受是策略问题，策略写在读取处」）——**分寸得当**。
3. **策略本身不由实施者、也不由本复核签**。本复核只确认：实现与 §6.2 的方案 B **一致**，没有偷偷扩成「任何摘要都算数」。

### 5.5 R-3（残余，操作层）当前身份仍是一个随覆盖集漂移的量

本票自己就改了两个覆盖成员（identity / schema 两个模块）⇒ 身份从 `aaab316f…` 变为 `3e337a93…` ⇒ **清单与 pin 必须再生成**（已做）。往后**每次**改动任一覆盖文件（77 个成员中的任何一个）都要再生成一次，否则 `--check` 与构建闸门会红。**这是既有设计的固有性质，不是本票引入的**，但它意味着「当前 pin」是一个**持续维护的量**，MAIN 需要把它纳入变更流程（否则下一次覆盖文件变动会重演我在原生独审里记录的 N-3 那种「中间态打断」）。

### 5.6 R-1（残余）生产库未验

本票的全部证据来自**临时测试库**（`mkdtemp(join(tmpdir(), 'narralens-research-v2-'))`，用完即删）。**生产库上的读回、迁移与真实 Host**明确不在范围，本复核也**没有**碰生产库。集成时需要按 MAIN 的路径在受控窗口内确认一次（这是本票 §7 第 3 条自己列出的待办，我确认它**仍然未做**）。

### 5.7 R-4（残余）断链 / 目标 schema 不符：机制在，但**没有专门的新用例**

- **机制仍在**：`checks.v2_parent`（`parent_receipt_sha256 === parentReceiptDigest(research[0])`，由库内内容重算）、`checks.v2_target`（`target_schema_sha256 === sha(target)`，目标 schema 是冻结值）都**未改**；新用例 1 明确断言这两项在**历史收据**上**仍为真**，用例 3 断言未知摘要时**其它项仍为真**。
- **缺口**：本票**没有**新增一个「把旧库的 v2 父链或目标 schema 改坏 ⇒ 拒绝」的专门用例；这两个拒绝路径靠**既有**检查项与既有用例间接保障。**不阻断**（机制未动），但若 MAIN 希望历史兼容这一块有独立防线，值得再补一条。

### 5.8 R-5（残余，记录）`offline-guard.test.ts` 的票前 SHA 无独立留档

回执 §1 声明的票前 SHA `680a102c…` **无法字节复核**（我在 `/tmp` 下找不到该文件的任何留档副本）。但**实质变更已核实**：当前断言列出 **5** 个键，与 **pin 里实际的 5 个键完全一致**（含 `src/host/render/native-render-checkpoints.mjs`），**没有删掉任何一条 pin**，且 **pin 文件本身未改**（`85fb3b4f…`，5 键）；第二条用例「is on disk exactly as the pin records it」遍历 pin 全部条目 ⇒ checkpoint 模块的**字节核验随之自动覆盖**，实测 **8/8 全绿**。这与我在原生独审里登记的 N-5（那条红**票前既有**、与原生票无关）**首尾一致**：本票是对齐断言，**不是**放宽 pin。

### 5.9 一处**记录**级观察：第三份留档清单不是「已发布历史清单」

`/tmp/nl011-gate-review.VAWgyz/contracts/agent-driven-a.v2.source-manifest.json` 的 SHA 是 `4da8e24b…`，其 `identity_sha256` = `8c9a0c95…`、成员 **75** 个 —— 那是一份**更早的状态**（NL-010 之前），**不是**登记项所引的那份 77 成员、version 4 的已发布清单。登记项与已发布清单**逐字节相同**（§3 已证）。登记此项，以免有人把第三份留档误当「历史清单」。

---

## 6. 结论（按票面要求的三个维度分别给）

1. **历史兼容：✅ 通过。** 既有 v2 库的历史收据在**实际启动路径**与**幂等迁移路径**上被**受控地**承认，**原样读回、无新备份、无逻辑写入**；**断链、目标 schema 不符、未知摘要仍拒绝**；登记项与旧清单、独立留档**逐字节相同**且**被重算核验**。
2. **现行源码完整性：✅ 通过。** pin / 清单 / 字节三者一致，生成器 `--check` exit 0，`tsc --noEmit` exit 0；**当前源码不匹配 pin 时，历史身份不能替它背书**。
3. **当前源码集成：⚠️ 有条件通过。** 本票把 v2 路径从断裂恢复为全绿，集成方向正确；条件是 **MAIN 明写方案 B 的策略取舍**、把「覆盖文件变动 ⇒ 重新生成 pin 与清单」纳入变更流程、以及在受控窗口内完成**生产库读回**的确认。

**留给获准运行窗口的**：真实 Chromium / FFmpeg **同轮**产物证据 —— 本复核**未跑、未代签**。

**本复核不签**：NL-011 readiness、H5、任何阶段放行、方案 B 的策略取舍本身。

---

### 附：证据出处（便于 MAIN 抽查）

| 结论 | 出处 |
|---|---|
| 回执 + 5 个交付文件 + 5 个只读件 SHA 逐位一致 | `sha256sum`（命令 #1） |
| 旧清单保全与独立留档 | `/tmp/nl011-migcompat/old/…`（`b69af193…`）、`/tmp/redtree/contracts/…`（同 SHA） |
| 登记项 ⇄ 旧清单 ⇄ 独立留档逐字节全等、逐项相同 | 命令 #7（`render.ts`） |
| 登记项被重算而非被相信 | `research-template-v2-identity.ts` 的 `publishedHistoricalV2SourceIdentities()`；命令 #6 |
| 接受矩阵（当前/历史/未知/大写/非字符串） | 命令 #6 |
| schema 模块只有一处判定变了（反向重建得票前 SHA） | 命令 #8；差分对比 `/tmp/redtree/src/host/agent-driven/research-template-v2-schema.ts` |
| identity 模块的差分范围（+195/−3：pin 槽、登记项、共用规则） | 差分对比 `/tmp/redtree/src/host/agent-driven/research-template-v2-identity.ts` |
| 兼容在完整性校验之后（篡改源码不被接受） | 新用例「refuses a tampered source」（`research-template-v2-schema.test.ts`）；`identity !== null` 前置条件 |
| 旧库原样读回、无新备份、跨实例读回 | 新用例「still verifies an old v2 database…」（`enableResearchTemplateV2Schema` 实调 + `RevisionStore` 重开） |
| 新库刻印当前摘要 | 新用例「records the current source identity in a NEW v2 database…」；`migrateResearchTemplateV2Schema` 的 `identity.digest` |
| 未知摘要拒绝 | 新用例「refuses a receipt that names an identity nobody published」 |
| 生成器 `--check` exit 0 | 命令 #2 |
| 清单差分：同路径同闭包，8 个成员摘要变化，SQL 未变 | 命令 #9 |
| offline-guard 5 键、无 pin 被删、pin 文件未改 | 命令 #12；`tests/agent-driven/media/offline-guard.test.ts:51-60` |
| 定向套件与回归闸门全绿 | 命令 #3、#4、#5、#10、#11 |
