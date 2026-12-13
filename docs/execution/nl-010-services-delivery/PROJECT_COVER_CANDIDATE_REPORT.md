# PROJECT_COVER_CANDIDATE_REPORT — NL-010 · 封面候选连接工程与正式快照

任务 `task_c9d0b2a172c4` / 派单 `ctx_6f7e3202e803` / 终端 `term_a907ebb1d85eea0709048ac827c88906`。
工作树：`/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。
本轮**未做任何 git 写入**（无 commit / push / reset / stash / branch），用户 dirty 工作原样保留。

**本报告不自签独立外审，也不声明任何阶段 PASS。**

---

## 1. 做了什么

### 1.1 落地范围（按票面分工）

| 归属 | 文件 | 状态 |
| --- | --- | --- |
| **本票独占**（新模块） | `src/host/media/project-cover-candidate.ts` | 新增（608 行） |
| 本票独占（原生侧封面分支） | `src/host/render/assembly-ports.ts` | 改（新增 `NativeDraftRequest.cover` 与 `NativeDraftCover`） |
| 本票独占（原生侧封面分支） | `src/host/render/native-draft-plan.ts` | 改（plan 的可选 `cover` 块与它的校验） |
| 本票独占（原生侧封面分支） | `src/host/render/native-draft-io.ts` | 改（工作区接受并复核封面输入） |
| 本票独占（原生侧封面分支） | `src/host/render/native-draft-assembler.ts` | 改（复制、登记、声明为 root） |
| 本票独占（原生侧封面分支） | `src/host/agent-driven/committed-snapshot-authority.ts` | 改（提交快照的 `role:'cover'` 事实） |
| 测试 | `tests/agent-driven/media/project-cover-candidate.test.ts`（12 例） | 新增 |
| 测试 | `tests/agent-driven/media/project-cover-native.test.ts`（12 例） | 新增 |
| 测试 | `tests/agent-driven/media/project-cover-authority.test.ts`（7 例） | 新增 |

**没有做**：新的任务库、新的候选状态机、新的时间线、任何页面、合同/schema/注册表/Coordinator/交付/队列文件的改动。
冻结的 Agent 类型、profile digest、旧快照与原生轨道**一个字节都没动**。

### 1.2 这一步是什么

把**同一个工程里、已经登记在项目里的那一个视频**编译出的封面候选，接进**既有原生草稿的既有提交闭包**：

1. **候选事实**（工程私有、可读回）：用 `LocalAssetRegistry.resolve` 拿到那份登记素材的**当前字节**，
   用**项目帧率**编译两张 PNG 候选；候选事实**再读回一次**（重新哈希）才交出去。
2. **冻结的选择**：一次选择必须由**已授权工作台**确认，且确认的形状与**当前 intake/Run 范围**都要对上；
   选择绑定到**确定的候选集**与**确定的字节摘要**。
3. **只认真正冻结的那一个**：不认「当前最新候选」、不认客户端自带的文件、不认口头标签、不认未确认的材料。
4. **封面进已有提交闭包**：选定的字节被放进**已准备好的原生数据树**与**既有 commit closure**；
   提交快照里带 `role=cover`、摘要与来源权利依据。

### 1.3 保证与其落点（行号取自磁盘当前字节）

模块 `src/host/media/project-cover-candidate.ts`：

| 保证 | 落点 |
| --- | --- |
| 源只经**既有注册表**取得（本模块不重实现 owner/信任/重哈希） | `ProjectCoverResolver` L69；`produceProjectCoverCandidates` L388（`input.resolver.resolve(...)`） |
| 源必须是**这个工程里登记的那份资产** | L390-392（`asset.project_id`/`asset.asset_id` 必须对上） |
| 源必须有**尺寸**（音频资产 `width/height` 为 null ⇒ 拒） | L393-395 |
| 项目帧率必须是**恒定有理数** | `assertFrameRate` L193-201（`num/den` 为安全正整数，`num ≤ 240`） |
| 候选集读回时**逐张重新哈希**，且必须是**普通文件、不是符号链接**、长度相符 | L331-339 |
| 候选集必须属于**这个工程** | L298-300（`stored.project_id`）、L321-323（`cover.project_id` 与 `cover.asset_id`） |
| 候选必须**住在自己那个集合的目录里**（不是别处） | L324-328（`relative_path` 必须以 `<project>/<set>/` 开头） |
| 取消只在**每一处读之前**被命名 | L329、L387（读之前各一次） |
| 确认的**形状**逐项核对（format/project/run/principal/answer_ref/confirmed_at） | `assertConfirmation` L203-225 |
| 范围（run_id + principal_id）必须与**当前**范围一致 | `assertScope` L227-235；L462-464（绑定时）、L526-529（使用时） |
| 选择必须**指名字节**：候选摘要必须等于所选摘要 | L477-479（绑定）、L539-541（使用）、L563-565（出事实时） |
| 选择摘要把**候选集 + 字节 + 确认**绑成一处 | `selectionDigest` L238-262；复核在 L542-552 |
| 覆盖的**来源**是**派生**的，并指名它从哪份登记资产来 | `projectCoverDraftFacts` L566-570（`kind:'derived'`，`lineage:[source_asset_id]`） |
| 覆盖的**权利链继承**自那份登记资产（不发明许可） | L579-582（`license`/`rights_ref` 原样带走） |
| 拒绝码只用**既有 wire 词表** | `projectCoverRefusalCode` L593-607（`INVALID_REQUEST` / `CAPABILITY_UNAVAILABLE`） |

原生侧：

| 保证 | 落点 |
| --- | --- |
| plan 的 `cover` 是**可选**的（没有封面就是普通 plan） | `native-draft-plan.ts` L112（`readonly cover: DraftPlanCover \| null`）、L245（`request.cover === undefined ? null : ...`）、L261（plan **事实**里 `...(cover ? { cover } : {})` ⇒ 没有封面时事实的键集合不变） |
| 封面的**身份由摘要决定**，路径也由摘要决定 | `coverAssetId` L133（`cover-<sha32>`）、`coverRelativePath` L135（`cover/cover-<sha>.png`） |
| 封面必须**继承源资产的权利链** | `checkCoverFacts` L142-181（`license`/`rights_ref` 与源资产逐项相等） |
| 封面必须**是派生**的并**指名源资产** | 同上（`kind:'derived'`，`lineage` 含 `source_asset_id`） |
| 封面必须属于**这个 plan 的工程**，且源资产**是这个 draft 已登记的资产** | 同上 |
| 工作区把封面**当成受保护目录下的输入**来复核 | `native-draft-io.ts` L42（`create(..., cover?)`）、L59-63（封面的 dirname 进受保护路径）、L76-87（与普通资产**同样**的 regular-file/长度/身份/realpath 检查） |
| 复制封面时**再核一次摘要与长度** | `native-draft-io.ts` L182（`copyAsset` 里既有的复核；本次**未**改这一段逻辑，封面与普通资产走同一条） |
| 封面被复制进树并**登记为资产**（`duration_frames:0`、`media_type:'image/png'`） | `native-draft-assembler.ts` L69-73 |
| 封面被**声明为 root**（它不是场景，必须自己进闭包） | `native-draft-assembler.ts` L129-131 |
| 提交快照读出**冻结的封面事实** | `committed-snapshot-authority.ts` `readNativeCoverFact` L76（导出，供自己的测试用） |
| 封面 id/路径必须**由摘要决定** | `committed-snapshot-authority.ts` L76 段内（`cover-<sha32>`、`cover/cover-<sha>.png`） |
| 权利依据与 plan 冻结的**不一致 ⇒ 快照已变** | 同上（staged 与 plan 的 `license`/`rights_ref`/`source` 逐项比较） |
| 快照条目上带 `role:'cover'` | `committed-snapshot-authority.ts` L678、L798（两条 entry 循环）、L707（lease 事实） |

---

## 2. 现有接线：`LocalAssetRegistry.resolve` + 项目帧率（本票未改 Registry / Coordinator）

`LocalAssetRegistry.resolve(project, assetId, caller)`（`src/host/agent-driven/local-asset-registry.ts:734`）
→ `#resolve`（L739-752）：owner 检查 → 信任检查 → 行查找 → 存储断言 → 取 blob 绝对路径 →
**用 fd 对已登记的 blob 重新哈希** → 返回 `{ asset, absolute_path }`。
本模块**只读它的返回**，不重新实现其中任何一步，也**从不从请求里取路径**。

本模块的调用形状：

```ts
const { asset, absolute_path } = await registry.resolve(project_id, asset_id, caller);
const candidates = await produceProjectCoverCandidates({
  resolver: registry,                       // 既有注册表，本模块不包装它的语义
  caller,                                   // TrustedCallerContext
  project_id,
  asset_id,
  fps: { num: projectFps.num, den: projectFps.den },   // ← Registry 不携带，见 OPEN-1
  frame_indices: [first, second],
  private_candidate_root: privateRoot,
});
```

**帧率来自工程档**：`LocalAsset` **不携带**项目帧率（见 `COVER_CANDIDATE_MEDIA_REPORT` 的 OPEN-1）。
本模块把它当作**必填输入**并核对它是恒定有理数，**不猜**这个数。
测试里帧率取自 `app.creation.sourceFact(projectId, snapshotId).fps`（真实工程档）。

**候选 PNG 不是注册表的一行**：`LocalAssetInput.kind` 只有 `'video' | 'audio'`，
**图片无法登记**。所以封面 PNG 的 `absolute_path` 只能来自**私有候选根 + 候选的 `relative_path`**，
不能来自 `resolve`（这一点直接决定 §5(b)、§5(d) 的接线形状）。

---

## 3. 冻结选择的语义：只认真正冻结的那一个

- **确认由工作台授权闭包产生**，形状是 `narralens.project-cover-confirmation@1`
  （`project_id` / `run_id` / `principal_id` / `answer_ref` / `confirmed_at`）。
  本模块**只核对形状与范围**，**不发明授权**（L203-235、L459-464）。
- **绑定**：`bindProjectCoverSelection`（L445-501）把「候选集 + 字节摘要 + 确认」算成
  一个 `selection_digest`（L238-262），并把 `run_id`/`principal_id`/`answer_ref`/`confirmed_at` 写进选择。
- **复核**：`verifyProjectCoverSelection`（L510-554）在**使用**时**重新读**候选集、摘要与确认，
  重新算一次 `selection_digest`；对不上就拒。
- **因此**：
  - 「当前最新候选」不成立——后来的候选集**不接受**旧的冻结选择；
  - 「客户端文件」不成立——选择必须指向**候选集里那个候选**的摘要，且候选集本身要被重新哈希；
  - 「口头标签」不成立——绑定只吃 `cover_id` + `sha256`，**标签不在摘要里**（同一份事实的同一字节，
    无论用什么标签描述，绑出来的 `selection_digest` 相同，测试里已断言）；
  - 「未确认材料」不成立——没有确认、或确认不属于当前 intake/Run 范围 ⇒ `COVER_SELECTION_UNCONFIRMED`。
- **旧 Run 不被挪动**：没有封面选择的旧 Run **完全不受影响**（plan 的 `cover` 可选，
  测试「leaves a draft without a cover an ordinary draft」断言了 plan 事实的**精确键集合**不变；
  「leaves the closure of a draft without a cover exactly as it was」断言了闭包逐字节不变）。
- **封面是可选的**：它的缺席**没有**变成任何一道强制门——封面分支整体是 `if (plan.cover)` / `cover ? … : null`。

---

## 4. 选定的字节怎样进入既有提交闭包

1. `native-draft-assembler.ts` L57-58 建工作区时把封面**作为输入**交给 `DraftWorkspace`
   （它的目录进受保护路径，它自己被重新复核）。
2. L69-73 把封面**复制**进树（`cover/cover-<sha>.png`）并**登记为资产**
   （`duration_frames:0`、`media_type:'image/png'`、`recording_origin:null`）。
3. L129-131 把封面**声明为 root**。这一步是承重的：影片**不引用**它，
   而 `computeSourceDigest` 只把「root 或被引用」的文件收进 `manifest.assets`。
   **反例对照 NC-5** 证明：去掉这一句，封面字节**立刻不在**提交闭包里。
4. `created-draft-processor.ts#metadata`（L110-118）**不用改**：它按 `draft.assets` 写
   `prepared-native-output@1`，并把**每个资产路径**并进 `roots` ⇒ 封面的路径自动落进 metadata。
5. `committed-snapshot-authority.ts#nativeLineage`（L431）读出冻结的封面事实，
   两条 entry 循环（L678、L798）把封面那一行的 `role` 置成 `'cover'`。
   `SnapshotEntry.role` 是自由字符串 ⇒ **不需要**扩展冻结的 `SourceFileRole`，**不需要**改合同。

---

## 4.1 收口口径（按协调要求：正式封面采用 / 持久角色读回 / 聚焦事实）

**(1) 正式封面采用 —— 本票落地的是「消费冻结封面事实」的那一段；「发布侧的正式采纳」尚未接线。**

| 环节 | 状态 | 落点 / 证据 |
| --- | --- | --- |
| 冻结选择 → 原生请求 | **本票已落地接口**（`NativeDraftRequest.cover`） | `assembly-ports.ts` L28 / L40 |
| 原生请求 → 树内字节 | **已落地**（复制 + 登记为资产） | `native-draft-assembler.ts` L69-73 |
| 树内字节 → 提交闭包 | **已落地**（声明为 root） | `native-draft-assembler.ts` L129-131；反例 **NC-5** |
| 提交闭包 → 提交快照事实 | **已落地**（`role:'cover'` 的条目 + `cover` 事实） | `committed-snapshot-authority.ts` L678 / L705-708 / L798 |
| **发布侧的正式采纳**（adoption plan / rights / `prepared_source`） | **未接线，属 MAIN** | `created-source-publisher.ts#registry` L254-261、L270、L320、L482-487 ⇒ §5(d)(e) |

**(2) 持久角色读回（`role='cover'` 与它的事实能**从提交侧读回来**）**

- 提交快照的 `entries` 里，封面那一行的 `role` 是 **`'cover'`**：
  `committed-snapshot-authority.ts` L678（原生条目循环）与 L798（另一条循环）。
- `VerifiedNativeFacts.cover` 是**冻结事实**的一部分，带 `role:'cover' as const`、
  `rights_ref`、`source`、`license`、`candidate_set_id`、`selection_digest`：
  `committed-snapshot-authority.ts` L705-708。
- 读回时**重新对照**：plan 冻结的封面 ⇄ metadata 里的资产行 ⇄ manifest 里的资产行，
  三者不一致就 `changed()`（快照已变）：`readNativeCoverFact` L76。
- 证据：`project-cover-authority.test.ts` 7 例（读出、缺封面、字节不同、权利依据不同、
  登记资产不是 plan 指名的那个、封面块不合法、无封面即普通源）。

**(3) 聚焦事实（封面在各处留下的**可核对的事实**）**

| 事实 | 形状 | 落点 |
| --- | --- | --- |
| 候选事实（工程私有、可读回） | `ProjectCoverCandidate` | `project-cover-candidate.ts` L107-128 |
| 冻结选择 | `narralens.project-cover-selection@1` + `selection_digest` | 同上 L131-145、L480-499 |
| 交给 plan 的封面事实 | `ProjectCoverDraftFacts`（**派生来源** + **继承的权利**） | 同上 L148-162、L561-585 |
| plan 事实里的封面块 | `DraftPlanCover`（id/路径**由摘要决定**） | `native-draft-plan.ts` L116-130、L261 |
| metadata 里的封面资产行 | `assets[]` 的一行（`image/png`、`duration_frames:0`） | `native-draft-assembler.ts` L72；`created-draft-processor.ts#metadata` L110-118 |
| manifest 里的封面资产行 | `manifest.assets[]` 的一行 | 由 root 声明产生；`native-draft-assembler.ts` L129-131 |
| 提交快照里的封面事实 | `VerifiedNativeFacts.cover` | `committed-snapshot-authority.ts` L705-708 |

**这些事实里没有路径以外的宿主细节**：候选事实与选择事实**不含任何绝对路径**；
唯一需要绝对路径的地方是 `NativeDraftCover.absolute_path`，它**只存在于 Host 内存里**，
不进任何事实、不进 wire（与 `NativeDraftRequest.assets[].absolute_path` 同一约定）。

---

## 5. MAIN 必须补的精确接线映射（本票**未**改这些共享点）

> 下面每条都给出**确切文件与落点**，可直接合并或移交。

**(a) 确认的来源（intake/answer 闭包，MAIN 所属）**
现有问答闭包要在选定封面时铸出
`narralens.project-cover-confirmation@1`：`project_id` / `run_id` / `principal_id` /
`answer_ref`（指向那次问答）/ `confirmed_at`。
本模块**只核对形状与范围**，不生产它（`project-cover-candidate.ts` L203-225）。

**(b) 把封面交给 assembler（`created-draft-processor.ts` L148）**
该行现在构造 `NativeDraftRequest` 时**没有** `cover`。需要补上：

```ts
// 冻结选择的封面事实（Host-only 绝对路径，绝不进 DTO）
...(coverFacts ? {
  cover: {
    project_id, cover_id, candidate_set_id, source_asset_id,
    absolute_path: join(privateCandidateRoot, candidate.relative_path),  // Host-only
    sha256, bytes, width, height, source, license, rights_ref, selection_digest,
  },
} : {}),
```

形状就是 `src/host/render/assembly-ports.ts` L40 的 `NativeDraftCover`（L28 是它在 request 上的位置）。
**注意**：封面 PNG **不是注册表的一行**（图片无法登记），所以这里的 `absolute_path`
只能由**私有候选根 + 候选 `relative_path`** 拼出，**不能**来自 `registry.resolve`。

**(c) 复核侧必须拿到同一份封面事实（`prepared-draft-verifier.ts`）**
- L210 的**重新 plan** 现在**没有**传 `cover` ⇒ 带封面的草稿在复核时会重算出**不同的 `plan_digest`**，
  现有的「plan 一致 / `plan_digest` 相等」检查会失败。必须把同一份 `NativeDraftCover` 传进去。
- L217-223 的 `expectedAssets` 与 `rights.json` 期望**由 `draft.assets` 推导**；
  封面已在 `draft.assets` 里（assembler 登记的），所以这两处**自动**包含封面 —— 但**前提**是 (b) 已接上。
- L204-210 的 `assets` 映射是从**注册表**取事实的：封面**不在注册表里** ⇒
  这里要显式承认封面行（与 (b) 同一份 `absolute_path`），否则 `check(a)` 会失败。

**(d) 发布侧要给封面一个权利依据（`created-source-publisher.ts#registry` L254-261）**
该函数对**每一个几何资产**都要求一条 `created_local_asset` 行，并核它的
`license.status === 'cleared'` 与 `registration_digest`。
封面**没有**这一行（图片不能登记）⇒ MAIN 需要：
- 把**封面**从这条「每个几何资产都要有登记行」的要求里**豁免**，
- 改为**通过它那份源资产的登记**来证明权利（封面的权利链本来就是继承源资产的，见 L579-582）；
- 同时 L270 的 `rights`（`ref_id`/`sha256`）与 L320 / L482 / L486 的 `registry` 摘要比对
  必须**一致地**包含这条豁免，否则 `rights_digest` 会在两处算出不同的值。

**(e) 采纳计划（adoption plan）的 rights / roots 要带上封面**
`created-source-publisher.ts` L144（`metadata.assets` → plan 的 assets）、L270（rights）、
L320（`#registry` 与 `prepared.rights_digest` 比对）、L482-487（复核时的两次比对）。
封面在 `metadata.assets` 里（assembler 登记 ⇒ `#metadata` 写入）⇒
这些点**自动**看见它；需要 MAIN 确认的是**权利依据**与 (d) 一致。

**(f) 交付归档的补充件（MAIN 的交付窗口）**
封面是**既有交付归档的补充件**，**不写进活动工程**。本票**没有**碰
`src/host/delivery/**`，**没有**碰 `creation-application.ts` / registry / delivery 的任何字节。
封面的**正式文件**由交付窗口按 (a)(b) 的冻结选择生成。

**(g) 明确不需要做的事**
- **不需要**改合同 / schema / 注册表 JSON；
- **不需要**扩展冻结的 `SourceFileRole`（`role` 在 `SnapshotEntry` 上是自由字符串）；
- **不需要**新的任务库、候选状态机或时间线；
- **不需要**为封面做任何强制门（缺席是普通状态）。

---

## 6. 实际命令与结果

| 命令 | exit | 结果 |
| --- | --- | --- |
| `./node_modules/.bin/tsc --noEmit` | **1** | 全仓库仅 **1 条**诊断，来自**并发会话**未跟踪的 `tests/app/JobCancelControl.test.tsx(34,3)`（`JobCancelPort` 缺 `read`）——**不是本票文件、本票未触碰**；本票 9 个文件的诊断数为 **0**（日志 `/tmp/nl010/tsc.txt`） |
| `vitest run tests/agent-driven/media/project-cover-candidate.test.ts` | 0 | 1 file / **12 tests 全绿** |
| `vitest run tests/agent-driven/media/project-cover-native.test.ts` | 0 | 1 file / **12 tests 全绿** |
| `vitest run tests/agent-driven/media/project-cover-authority.test.ts` | 0 | 1 file / **7 tests 全绿** |
| `vitest run tests/agent-driven/media/native-draft.test.ts` + 本票三个新文件 | 0 | 4 files / **50 tests 全绿**（44.2 s） |
| `vitest run tests/agent-driven/integration/created-draft-processor.test.ts` | 0 | 1 file / **7 tests 全绿**（67.1 s） |
| `vitest run tests/agent-driven/integration/committed-snapshot-host.test.ts` | 0 | 1 file / **11 tests 全绿**（69.6 s） |
| `vitest run tests/agent-driven/media/preview-prepared-source.test.ts` + `tests/agent-driven/integration/created-native-source-reader.test.ts` | **1** | 2 files / 108 tests ⇒ **107 passed、1 failed**（1156 s）：失败在 `created-native-source-reader.test.ts > K04-c refuses a duration whose film was changed and written back`，报 `CacheDrawError: The draw channel ended before the finalisation was authorised`（`src/adapters/openfilm/cache-process-supervisor.ts:2630`，来自 `Socket.onDrawEnd` L2936） |
| **复跑**（单文件，不重渲染）：`vitest run tests/agent-driven/integration/created-native-source-reader.test.ts` | **1** | 1 file / 94 tests ⇒ **93 passed、1 failed**（1331.8 s）：**同一个 K04-c 用例、同一处报错、同一位置** ⇒ 该失败**可复现**，不是负载抖动。见 §9.2 |

只跑轻量单 worker（`--maxWorkers=1 --no-file-parallelism`）；
**未**起浏览器、**未**跑 GPU/渲染、**未**跑长片、**未**跑全库。
测试用**一个本地临时工程 + 合成视频**（160×90、60 帧的真实 MP4），
**没有**跑生产全片。

### 6.1 三个新文件的 31 个用例（下面按**测试名**逐条列出）

**`project-cover-candidate.test.ts`（12 例，真实注册表）**
1. `produces project-private candidate facts out of a registered asset and reads them back`——
   从**已登记的真实资产**编译出工程私有候选事实并**读回**：格式/项目/资产/源摘要/两张 PNG/
   尺寸/字节/权利事实原样；真实 PNG 探针（IHDR/IDAT/无 acTL/IEND/CRC32）独立复核。
2. `binds ONE confirmed selection to the candidate set and to the exact bytes`——
   产出 `narralens.project-cover-selection@1`，含 `selection_digest`；
   并断言**口头标签不在绑定里**：同一份事实的同一字节 ⇒ 同一个 `selection_digest`。
3. `refuses a selection that was never confirmed`⇒ `COVER_SELECTION_UNCONFIRMED`。
4. `refuses a selection that names other bytes or another candidate`⇒
   `COVER_DIGEST_MISMATCH` / `COVER_CANDIDATE_UNKNOWN`。
5. `refuses a selection of another project`⇒ `COVER_PROJECT_MISMATCH`。
6. `refuses a candidate set that belongs to another project`⇒ `COVER_PROJECT_MISMATCH`
   （含**跨工程植入**的集合）。
7. `recognises only the frozen selection and not the latest candidate set`——
   后来出现的候选集**不接受**旧的冻结选择。
8. `refuses a selection a client made up`⇒ 拒。
9. `refuses a candidate whose bytes drifted on disk`⇒ `COVER_CANDIDATE_INVALID`。
10. `refuses an asset that is not registered`——注册表自己拒，且**不**是本模块的 `ProjectCoverError`。
11. `hands the plan the facts of the selected cover and of its rights chain`——
    `projectCoverDraftFacts` 携带**派生来源**与**继承的权利**。
12. `answers every refusal with a code the wire already allows`。

**`project-cover-native.test.ts`（12 例，真实 assembler + 真实上游解析器）**
1. `leaves a draft without a cover an ordinary draft`——
   断言 plan 事实的**精确键集合**不变。
2. `freezes the confirmed cover in the plan fact and covers it with the plan digest`。
3. `refuses a cover whose source asset is not a registered asset of this draft`。
4. `refuses a cover whose rights chain is not the one of its source asset`。
5. `refuses a cover whose provenance does not name the asset it came from`（来源不是派生）。
6. `refuses a cover of another project and a cover without a frozen selection`。
7. `never lets the cover collide with a registered asset identifier`。
8. `copies the cover into the tree, stages it as an asset and declares it as a root`——
   assembler **复制、登记、声明 root** 三件事都发生。
9. `puts the cover bytes inside the commit closure and never inside a scene`——
   封面字节**在** `computeSourceDigest(...).manifest.assets` 里，**且从不是**一个 scene。
10. `leaves the closure of a draft without a cover exactly as it was`——
    没有封面的 draft 的**闭包逐字节不变**。
11. `refuses a cover whose bytes drifted and writes nothing to the source`⇒
    `DRAFT_SOURCE_CHANGED`，**源一个字节都没写**。
12. `refuses a cover whose file is not there at all and writes nothing to the source`。

**`project-cover-authority.test.ts`（7 例，纯事实层）**
1. 没有封面的源是**普通源**（返回 null）。
2. 读出 producer 冻结的封面（id/路径/摘要/字节/权利/选择摘要/来源/许可）。
3. 拒：提交树里**没有**那张封面。
4. 拒：提交字节**与冻结的不同**（摘要不同 / 长度不同 / 路径不同）。
5. 拒：权利依据**与冻结的不同**（许可不同 / `rights_ref` 不同 / 来源不同）。
6. 拒：**登记的资产不是 plan 指名的那个**。
7. 拒：**根本不是封面的封面块**（id 形状错 / 摘要错 / 选择摘要错 / 类型错 / 长度 0 / 路径越界）。

---

## 7. 反例对照（证明新用例非空转）

每组对照后都把生产文件从 `/tmp/nl010/` 还原，`sha256sum` 确认**逐字节相同**，再继续下一轮。
七个文件在本轮结束时的磁盘 SHA256 见 §8（与还原后的值一致）。

| # | 对照改动 | 实测 |
| --- | --- | --- |
| NC-1 | `bindProjectCoverSelection` 去掉「候选摘要必须等于所选摘要」 | **1 failed**：「拒一个指名别的字节的选择」变绿失败 |
| NC-2 | `readProjectCoverCandidates` 去掉「候选属于别的工程」的判定 | **1 failed**：跨工程用例拿到 `COVER_CANDIDATE_INVALID` 而不是 `COVER_PROJECT_MISMATCH` ⇒ 证明**专用诊断**由该门给出 |
| NC-3 | `bindProjectCoverSelection` 去掉「确认必须属于当前范围」 | **1 failed**：「拒一个从未被确认的选择」变绿失败 |
| NC-4 | `native-draft-plan.ts` 把「封面必须继承源资产权利链」改成恒真 | **1 failed**（该用例在 5 s 超时内红；同轮另一用例也红） |
| NC-5 | `native-draft-assembler.ts` 去掉「把封面声明为 root」 | **2 failed**：「封面字节进提交闭包」红 ⇒ 证明**闭包靠这一句**成立 |
| NC-6 | `native-draft-io.ts` 把 `copyAsset` 的摘要复核改成恒真 | **1 failed**：漂移用例红 ⇒ 证明**复制时再核一次**是承重的 |
| NC-7 | `committed-snapshot-authority.ts` 把「权利依据与 plan 一致」的判定改成恒真 | **1 failed**：「拒权利依据不同的封面」红 ⇒ 证明**权利依据比对**是承重的 |

NC-5 即票面要求的「选定的图像**真的**进入提交闭包」的直接反证。

---

## 8. 改动清单（磁盘 SHA256）

| 文件 | 状态 | SHA256 |
| --- | --- | --- |
| `src/host/media/project-cover-candidate.ts` | 新增（本票独占） | `467248e133d61494c919343c8a7094425f134f778812db7ddff9de140a99f779` |
| `src/host/render/assembly-ports.ts` | 改（封面分支） | `5c9ed81cc56bee66e1400aef5498f7ffd11d1394508ef42f52b5016f8a450a38` |
| `src/host/render/native-draft-plan.ts` | 改（封面分支） | `43f237d8ab90c8a1a098def1634a56ace84c49d7da1ff752d9f4f2b0fac0363a` |
| `src/host/render/native-draft-io.ts` | 改（封面分支） | `bf2712754643d06f2efb56ea6978995c7ea182f1edfeac85fa3fa9ade9ae4983` |
| `src/host/render/native-draft-assembler.ts` | 改（封面分支） | `04fe54067b37a06f0d0883b034350cb8636b5bd16edecc2af342334fdd22fff8` |
| `src/host/agent-driven/committed-snapshot-authority.ts` | 改（封面分支） | `70a0cc6f493c2892c88a0368340806d5c8641958b122e3fbf9ffbdd1a5376e08` |
| `tests/agent-driven/media/project-cover-candidate.test.ts` | 新增 | `ecf708cda5c98090b100f54d68291b134b2ad0c55060ef48854639b643857582` |
| `tests/agent-driven/media/project-cover-native.test.ts` | 新增 | `9248f0e028e3df677e0817336ab9f6e1be52b6e31a73657578d77cf5ed1c33e5` |
| `tests/agent-driven/media/project-cover-authority.test.ts` | 新增 | `5767f7dfc368b80f35d071659ba081ad01a0b60c7eb13e5c3d1efce42cf90ca9` |
| `docs/execution/nl-010-services-delivery/PROJECT_COVER_CANDIDATE_REPORT.md` | 新增（本报告） | 本报告自身含上表摘要，摘要会随本行改动而变 ⇒ **交还时以磁盘实测为准**；上表其余 9 个文件是最终值 |

### 8.1 关于「diff 对 HEAD」的说明（重要）

**工作树在我接手前就已经带着别的 lane 的未提交改动**，且其中三个文件与我改的是同一批文件。
所以 `git diff --stat` 对 HEAD 的数字**不全是我的**：

| 文件 | 本票的改动 | 该文件里**不是**本票的既有改动 |
| --- | --- | --- |
| `src/host/render/native-draft-plan.ts` | `DraftPlan.cover` / `DraftPlanCover` / `coverAssetId` / `coverRelativePath` / `checkCoverFacts` / plan 事实里的可选 `cover` | `vttStamp`、字幕来源改写（`planSubtitleSource` 一族） |
| `src/host/render/native-draft-io.ts` | `DraftWorkspaceCover` / `Input.asset` 放宽 / `create(..., cover?)` / `#initialize` 收封面 | `copyAsset` 的 `#copyPacer` 节流 |
| `src/host/render/native-draft-assembler.ts` | 工作区带封面、复制并登记封面、封面进 roots | `datamagic-ranked-recipe` / `explainer-scene-compiler` / `native-draft-entry` 一族导入与场景改写 |
| `src/host/agent-driven/committed-snapshot-authority.ts` | `NativeCoverFact` / `readNativeCoverFact` / `role:'cover'` | 「已采纳的项目不能退回 legacy 解析」的 `created_adoption_fact` 判定 |

**我没有回退、覆盖或"整理"这些别人的改动**，也没有替别人修它们。

未触碰：`local-asset-registry.ts`、`local-media-probe.ts`、`media-process-policy.mjs`、
`creation-application.ts`、任何合同/schema/注册表 JSON、`src/host/delivery/**`、
Coordinator、队列/Job 相关文件、其它 lane 的任何文件。

---

## 9. 失败与 NOT_RUN

### 9.1 失败（均为本轮自修、已绿）

1. `project-cover-native.test.ts` 首次跑：「把封面字节放进提交闭包」⇒ `DRAFT_IO_FAILED`。
   原因：**同一个测试里第二次 `prepare()` 复用了同一个 stage 目录**（已存在 ⇒ `EEXIST`）——
   测试仪器问题，不是生产问题。改为每个用例用**不同的 target 目录**后绿。
2. `project-cover-native.test.ts`：「不许撞名」用例首版把封面的 sha 设成视频的摘要（**并不撞**）。
   改为把**已登记视频资产**的 `asset_id` 改名为 `cover-<sha32>` 后，该用例才真正打到撞名。
3. `project-cover-native.test.ts`：首版把封面写进 `input.cover`（只读属性）⇒ TS 拒绝。
   改为在构造 request 的字面量里展开 `cover`。
4. `project-cover-authority.test.ts`：「封面块不合法」首版**没红**——因为权威侧当时用的是宽松 id 形状
   `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`。**这是生产侧的缺口**，已把 `readNativeCoverFact` 收紧为
   `cover-[a-f0-9]{32}` / `[a-f0-9]{32}` / `asset_id === cover_id`，并加上
   「id 与路径都由摘要决定」两条关系。收紧后绿。
5. `project-cover-candidate.test.ts` 首版有两条**测试自身的缺陷**：
   一条 `rights_ref` 断言写成了无意义的形式（改为正则核对）；一条「未登记资产」用了
   `refusal()` 辅助函数，而注册表抛的是 `ProductError` 不是 `ProjectCoverError`
   （改为显式 try/catch 并断言 `not.toBeInstanceOf(ProjectCoverError)`）。
6. `project-cover-native.test.ts` 在机器负载下出现 **2 次 5 s vitest 超时**（负控第 4 轮）。
   给 5 个走 assembler 的用例**显式**加了 30 s 超时后稳定。
7. `tsc --noEmit`：本票两个文件的 2 条错误已修（`as unknown as ProjectCoverConfirmation`、
   `format` 收窄为 `as const`）。

### 9.2 回归里**可复现**的失败（不是 NOT_RUN，如实记录）

**`created-native-source-reader.test.ts > K04-c refuses a duration whose film was changed and written back`**

```
CacheDrawError: The draw channel ended before the finalisation was authorised
 ❯ CacheProcessSupervisor.#latchFailure src/adapters/openfilm/cache-process-supervisor.ts:2630:19
 ❯ Socket.onDrawEnd src/adapters/openfilm/cache-process-supervisor.ts:2936:34
```

- **跑了两遍，两遍都红**：
  ① 与 `preview-prepared-source.test.ts` 同跑 ⇒ 2 files / 108 tests / **1 failed**（1156 s）；
  ② **单文件复跑**（不重渲染，只跑这一个文件）⇒ 1 file / 94 tests / **1 failed**（1331.8 s）。
  失败用例、报错文本、报错位置**三样都相同** ⇒ **可复现，不是负载抖动**。
- **这个用例走的是真实固定浏览器 draw**（`createPinnedOpenFilmCacheProducer(vendorRoot)`），
  失败点在 **openfilm 的 draw 通道**（`src/adapters/openfilm/cache-process-supervisor.ts`），
  **不在**本票改过的任何文件里（`cache-process-supervisor.ts` 在工作树里**没有**改动）。
- **本票的改动与它无关的理由**（可从 §8.1 的逐 hunk 核对）：
  本票在 `assembly-ports.ts` / `native-draft-plan.ts` / `native-draft-io.ts` /
  `native-draft-assembler.ts` / `committed-snapshot-authority.ts` 上的每一处改动
  **要么被「有封面」这个条件守着**（`plan.cover` / `request.cover === undefined`），
  **要么是纯类型放宽**（`Input.asset` 从 `NativeDraftAsset` 放宽成它的 4 字段子集，运行时无差别）。
  K04-c 这个 draft **没有封面**，所以本票的改动在它那条路上**不产生任何运行时差异**。
  同一批文件里**另有别 lane 的在途改动**（`datamagic-ranked-recipe` / `explainer-scene-compiler` /
  `native-draft-entry` / `subtitle_timing_basis` / `DraftCopyPacer`），它们**会**改变 `film.html` 的内容，
  而 K04-c 正是**对 `film.html` 做真实 draw** 的用例。
- **本次没有做、也不声称做过的判定**：**没有**在「去掉本票改动」的干净 HEAD 上跑基线，
  因此**不**声称「这是先于本票就存在的失败」。按协调要求（不要起广域复跑、不改其他票文件、不重渲染），
  本轮**不再**起第三次复跑。这条**留给独立复核**去判定归属。

### 9.3 NOT_RUN

1. **端到端的「带封面的已提交快照」集成测试**：做不了，原因是
   `created-source-publisher.ts#registry`（L254-261）要求**每个几何资产**都有
   `created_local_asset` 登记行，而**图片无法登记**（`LocalAssetInput.kind` 只有
   `'video' | 'audio'`）⇒ 这正是 §5(d) 要 MAIN 解的接线缺口。
   因此权威侧的封面分支是通过**导出的纯读取器** `readNativeCoverFact` 逐条打红的，
   **不是**通过一条端到端的提交快照测试打红的。
2. **未**跑 GPU/渲染、**未**跑长片/生产全片、**未**跑全库、
   **未**起真实 Gateway、**未**跑 L2/FS/L3 任何层面验证。
   （K04-c 那条回归**自己**要真实浏览器 draw，那是**别 lane 的既有用例**，不是本票引入的。）
3. **未**做并发写同一候选集、**未**做「源文件在编译过程中被替换」的极端情形实测。
4. **未**在干净 HEAD 上跑「去掉本票改动」的基线（见 §9.2 末条）。

### 9.4 精确未覆盖项 / OPEN

1. **OPEN-1**：项目帧率**不由注册表携带**，必须由调用方从工程档取（本模块**不猜**）。
2. **OPEN-2**：封面 PNG **不是注册表的一行**（图片不能登记）⇒ (b)(c)(d) 三处必须显式处理它。
3. **OPEN-3**：本模块的私有事实**没有**上 wire 的 DTO / schema（与兄弟模块 `covers.json` 同样的处境）。
   上 wire 的字段与版本号由 MAIN 定。
4. **OPEN-4**：交付归档里的**正式封面文件**由 MAIN 的交付窗口按 (a)(b) 生成；
   本票**没有**碰 `src/host/delivery/**`。
5. **OPEN-5**：`readNativeCoverFact` 是**导出**的（与既有的 `nativeFactsLiveParseCopies` /
   `observeNativeFacts` 测试钩子同一形状）；它是纯事实读取，不是新的权威。
6. **OPEN-6**：本工作树里**有并发会话在同时写文件**（未跟踪的
   `src/app/observation/JobCancelControl.tsx` 与 `tests/app/JobCancelControl.test.tsx`）。
   交还时的全仓库 `tsc --noEmit` 有 **1 条**与本票无关的诊断；本票**没有**触碰这些文件，
   也没有替别人修。本票 9 个文件的诊断数为 0。
7. **OPEN-7（归属待独立复核）**：`created-native-source-reader.test.ts` 的 **K04-c** 用例
   **可复现地**红在 openfilm 的 draw 通道（详见 §9.2）。本票的改动在那个用例的路上
   **不产生运行时差异**（全部被「有封面」守着或是纯类型放宽），但本轮**没有**在干净 HEAD 上
   跑基线，**不**声称它是先于本票存在的失败，也**不**声称它由别 lane 的在途改动造成。
   按协调要求本轮**不再**起第三次复跑，归属**留给独立复核**判定。
8. 期间**未**收到 429。

---

## 10. 交还说明

本报告是**实现候选**，不是独立外审；**没有**任何阶段被声明为 PASS。
按分工，下一步由 MAIN 合并 §5 的接线映射，或把它移交；同目录 Codex 负责验收。

### 10.1 本次的不确定边界（明确不声称的部分）

1. **K04-c 的归属未定**（§9.2 / OPEN-7）：两次运行都红，**可复现**；
   本票改动在那条路上**不产生运行时差异**，但**没有**干净 HEAD 基线 ⇒ **不声称**它先于本票存在，
   也**不声称**它由别 lane 的在途改动造成。**原失败与原日志已留存**（§9.2 原文），
   按协调要求本轮**不再**起第三次复跑。
2. **发布侧的正式采纳未接线**（§5(d)(e)）⇒ 端到端的带封面提交快照测试 **NOT_RUN**。
3. **`tsc --noEmit` 全仓库非零**：唯一那条诊断来自并发会话的未跟踪文件，本票未触碰。
4. 本轮**未**起浏览器、**未**跑 GPU/渲染、**未**跑生产全片、**未**跑全库。
