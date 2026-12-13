# NL-010 封面：facts-reader 接线 + 两个独审缺口的确定性修复 + §5(a) 入口设计

2026-12-08。工作树 `Narralens-agents/main-integration`，分支 `agent-driven/main-a-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。

本票只做三件事：①把 MAIN 在 `PROJECT_COVER_WIRING_NOTE.md §3` 指出的唯一共享点接完；②按 MAIN 的中转指令顺序修掉独立复核的两个缺口；③给出 §5(a) 的真实可复用入口设计，交 MAIN 裁定。

**本报告不是独立外审，也不声称任何阶段 PASS。** 生产接线（工作台确认、Run 阶段）、人工验收、正式整片渲染均未发生。

---

## 1. 改动清单

### 1.1 `src/host/agent-driven/created-source-facts-reader.ts`（授权的共享点，已接完）

- `:20` 新增导入 `ProjectCoverError, readPreparedSourceCover, registeredAssetIds, PreparedSourceCover`。
- `:89-99` 新增私有 `#cover(draft)`：从暂存 plan 读回那一个冻结封面块；封面块不可用时按「已变更」拒绝，其余错误照原样抛出。
- `:138` 把查找注册行的 id 集合改为 `registeredAssetIds(metadata.assets, this.#cover(draft))`。

理由：封面**不是注册媒体**（图片无法登记），因此没有自己的 `created_local_asset` 行；它的权利搭在派生自它的那个已登记资产的登记上。改动前的共享入口会把封面自己的 `asset_id` 拿去查登记，于是带封面的草稿必然被「Prepared rights are unavailable」拒掉。

定点回归：`tests/agent-driven/media/project-cover-facts-readback.test.ts`（本票新增，2 例）——带封面时封面不进登记查询、权利条目仍只有已登记资产；**无封面时查的 id 集合与改动前逐字相同**（`registeredAssetIds(assets, null)` 等于全部资产 id），且不出现任何 `cover/` 根或文件。

### 1.2 `src/host/agent-driven/committed-snapshot-authority.ts`（独审发现 1：阻塞）

- `:24` 新增 `import {coverAssetId, coverRelativePath} from '../render/native-draft-plan.js'`（与 `prepared-draft-verifier.ts:16` 同一对既有助手）。
- `:85` 块校验：删除「`asset_id` 必须等于 `cover_id`」，改为要求 `asset_id` 非空、且 `source_asset_id` 为非空字符串。
- `:98` 内容摘要约束：删除「`cover_id` 必须等于 `cover-${sha256.slice(0,32)}`」，改为 `asset_id === coverAssetId(sha256)` 且 `relative_path === coverRelativePath(sha256)`。
- `:107` 返回值新增 `source_asset_id`；`:61` `NativeCoverFact`、`:146` `VerifiedNativeFacts.cover`、`:715` 事实装配同步新增 `source_asset_id`。

理由：同一张封面有**两个不同的推导**，不能混为一谈——候选 `cover_id` 是**选择身份**（由工程、源资产、帧与 PNG 摘要推导，`cover-candidate-media.ts:411-413`）；native 树里的 `asset_id` / `relative_path` 是**内容身份**（只由 PNG 摘要推导，`native-draft-plan.ts:133-135,170-172`）。旧约束要求两者相等、并要求候选 id 等于 PNG 摘要截断值，于是任何正常编译并成功提交的封面在正式读回时都会 `REVISION_CONFLICT`。修正后：候选 id 原样保留（完整选择身份），内容摘要约束只施加在树标识与路径上。

### 1.3 `src/host/media/project-cover-candidate.ts`（独审发现 2：私有缓存重读没有把来源身份冻住）

- `:116` `ProjectCoverCandidate.source_sha256` 已在册；`:146` 新增 `ProjectCoverSelection.source_sha256`——**冻结记录自己指名来源**。
- `:492` `bindProjectCoverSelection`：候选没有指名编译来源的字节 ⇒ `COVER_CANDIDATE_INVALID`。
- `:502,513` 选择记录与 `selectionDigest` 输入都带上 `source_sha256` ⇒ 摘要覆盖来源身份。
- `:562-566` `verifyProjectCoverSelection`：读回的候选 `source_asset_id` 与 `source_sha256` 必须与冻结记录相等，否则 `COVER_SELECTION_UNCONFIRMED`（「候选来自另一个源资产」/「候选是用别的源字节编译的」）。
- `:789` `resolveConfirmedProjectCover`：**当前活着的登记**的 `asset.sha256` 必须等于冻结记录的 `source_sha256`，否则 `COVER_RIGHTS_DRIFTED`（「封面的已登记源字节变了」）。

理由：候选文件会被重哈希，但**缓存里的来源元数据可以移动**——同一张 PNG 可以从一个来源身份已经变过的缓存里读回来。旧代码用冻结记录的旧 `source_asset_id` 重算选择摘要、又用缓存读回的 `candidate.source_asset_id` 查实时登记，两者之间没有等值断言，登记摘要与缓存 `source_sha256` 也没有比对，于是权利与血缘可能被归到不同授权来源。

### 1.4 测试改动

- `tests/agent-driven/media/project-cover-candidate.test.ts:280`：手写选择字面量补 `source_sha256`（类型要求；历史误拼引用不改，只更正新承诺）。
- `tests/agent-driven/media/project-cover-snapshot-authority.test.ts`（本票新增，2 例）：见 §3。

---

## 2. §5(a)：真实可复用入口设计（交 MAIN 裁定）

### 2.1 结论一：intake 题不是入口，且在结构上不可能

- 确认的作用域是 `(project_id, run_id, principal_id)`，而 intake 闭包在 `workflow.prepareRun`（`fixed-workflow-service.ts:301`）之前就已冻结：run 建立时 `intake_content_decision` 已被读入（`:321`），被冻结的 `creativeInputClosure` 摘要同时是 run 的 `input_digest` 与 task 的 `input_digest`。
- `created-task-gate.ts:69` 要求 `canonicalDigest(creativeInputClosure(tx, intake_id, head.current_version)) === request.execution.input_digest`，否则 `REVIEW_STALE`。即：**intake 题一旦变化，run 与已预留任务全部作废**。
- 而确认要指名的 `project` / `run` 在题被回答时还不存在（项目尚未创建、run 尚未准备）。把「选哪张封面」写进 intake 题，会同时撞上「被冻结的闭包会变」和「确认指向尚不存在的对象」。

⇒ **不能把确认塞回已冻结的 intake 题。** 封面选择只能发生在 run 之后。

### 2.2 结论二：真正可复用的入口是**原有的 cover review**，不需要新状态库

既有生产链路（全部已在 `fixed-workflow-service.ts`）：

1. `publishReviewPackage`（`:961`）发布 `kind='cover'` 的包；封面包必须带 `preview` 部件（`:1662-1665`）。
2. `#assertGatePrerequisites`（`:1719-1744`）：`cover` 包依赖的 gate 是 `chapter_pack`，后者依赖 `sample` 与 `first_chapter`——**逐级 accepted 才能发**（`:1738-1749`）。
3. `decideReview`（`:1220`）走 `#requireTrustedUi`（`:1222`），写 `content_decision`（`:1388`）与 `trusted_confirmation`，并把该 gate 置为 accepted。

⇒ 被选中的封面这一事实**已经存在**于 `review_request` + `artifact_version`(kind='cover') + `content_decision` + `trusted_confirmation` + `run.checkpoint_json.gates[cover]` 之中。**优先复用原 cover review**，不合成确认、不另建状态库。

两个硬前提（必须由 MAIN 处置，我不改 profile 与公共合同）：

- **模板可达性**：`local-short-film@1` 有 cover 阶段（`stage_ids` 含 `cover`，`:97`）；`personal-short-film` 拒绝除 `sample`/`audio` 以外的包（`:1731-1732`）；`personal-research-film` 明确拒绝 cover 包（`:1728`）。⇒ personal/research 上的封面需要**正式采用一个版本化的新 profile**（例如含 cover 阶段的新版本）才可达；否则这些模板上的封面路径不存在。
- **时序**：cover 包的发布依赖 `chapter_pack` 已 accepted ⇒ 选择事件发生在**章节包之后**，即 post-draft。

### 2.3 结论三：冻结点是 `task.prepare`，不是 `execute()` 里的 cover 端口

- `task.prepare` 路由（`creation-application.ts:375-384`）→ `CreatedTaskStore.reserve` → 写入 `created_task_input.request_json`（`created-task-store.ts:188`）。该表有 `BEFORE UPDATE` / `BEFORE DELETE` 触发器禁止改写（`:80-81`）⇒ **任务输入一旦预留即不可变**。
- 现行 cover 端口在 `created-draft-processor.ts:159` 被调用，位置在**取得租约、登记运行进度之后**、暂存落盘之前；带既有 prepared fact 的重试不再调端口。端口在这里拒绝，会留下已经变化过的任务状态；而「读最新一次确认」在重试时可能读到另一份确认。

⇒ **封面绑定必须进 TaskPrepare 请求，在 `task.prepare` 时刻冻结**，处理器只读冻结字段。

### 2.4 建议接线（命名与最终合同由 MAIN 定）

1. **读候选**：当前**完全没有** cover 相关的生产路由（`creation-application.ts` 的路由表里没有 cover 条目，`agent-http-router.ts` 里也没有）。需要一条**只读**入口（例如 `cover.candidates.read`），返回 `candidate_set_id / cover_id / sha256 / relative_path / frame_index / width / height / rights_ref`；候选 PNG 留在私有候选根目录，**绝对路径不进合同**。
2. **产生选择事件**：复用原 cover review——用户发布的 `kind='cover'` 包里带上所选候选（`cover_id` / `candidate_set_id` / `sha256`），由 `decideReview` 在受信 UI 通道上产生 `content_decision` + `trusted_confirmation`。这一步是**真实授权**，不需要合成 `narralens.project-cover-confirmation@1`。
3. **在 `task.prepare` 冻结**：`assemble_draft` 的 TaskPrepare 增加一个可选 `cover_binding` 字段。Host 在预留时刻读出该 run 的 `cover` gate → 已 accepted 的 `review_request` → `artifact_version`(kind='cover') 的内容中选中的 `cover_id`，再对**活的**候选集与登记执行 `bindProjectCoverSelection` + `resolveConfirmedProjectCover`（本票 §1.3 已把来源身份冻进选择与摘要），把结果（`cover_id / candidate_set_id / sha256 / source_asset_id / source_sha256 / selection_digest`）写进请求并随 `created_task_input` 冻结。
4. **处理器只读冻结字段**：`created-draft-processor.ts` 的 cover 端口改为读 `task.request.cover_binding`，不再现读「最新选择」。
5. **无封面的旧 Run 完全不变**：`cover_binding` 缺失即 null，暂存 plan 不写封面块（已由本票 §3 的第二例证明）。

`narralens.project-cover-confirmation@1` 应当由第 2 步的受信确认**读出**（其 `answer_ref` 指向真实存在的 review/decision），而不是由调用方拼装。

### 2.5 可验 UI 后续合同（MAIN 验收时需要能被读回的东西）

| 合同 | 读回处 | 判据 |
|---|---|---|
| 候选列表 | 新增的 cover 只读入口 | 每条候选带 `cover_id/candidate_set_id/sha256/relative_path`，无绝对路径；PNG 可预览 |
| 选择事件 | `review.read` / `workflow.read` | 该 run 的 cover review 包、`content_decision`、`trusted_confirmation` 可读；`run.checkpoint_json.gates[cover].state === 'accepted'` |
| 冻结事实 | `task.prepare` 回执（`accepted.task`） | 回显被冻结的 `cover_id / candidate_set_id / sha256 / source_asset_id / selection_digest`，使 UI 能证明「提交准备任务时冻结的是哪一张」 |
| 提交后的封面 | 快照权威读回 / 交付读回 | 封面 `relative_path` + `sha256` 与冻结事实一致（本票已证明：`facts.cover` 带候选 `cover_id`、PNG 派生的 `asset_id`、`source_asset_id`、`candidate_set_id`、`selection_digest`） |

### 2.6 明确不做 / 不声称

- 不合成确认；不另建状态库；不动公共 routes / Job / 其他 shared files（本票只改了 §1 列出的三个被授权文件 + 两个测试文件）。
- personal / research 模板的 cover 阶段缺口属于**版本化生产阶段契约**，需 MAIN 正式采用；本票不新增 profile 版本。
- 没有工作台确认、没有人工验收、没有正式整片渲染、没有浏览器验证。

---

## 3. 定点测试

### 3.1 新增 `tests/agent-driven/media/project-cover-snapshot-authority.test.ts`（2 例）

- **正例（读回）**：真实编译候选（真实帧、真实 PNG 字节、真实摘要）→ 准备草稿 → 用生产 publisher 与生产 commit **在同一个事务里**提交 → **新打开**一个 `CommittedSnapshotAuthority` 实例（同一 revisions / snapshots / creation store）→ `acquireNativeFacts` 读回：封面存在，且同时带**候选 `cover_id`、PNG 派生的 `asset_id`、`source_asset_id`、`candidate_set_id`、`selection_digest`、`sha256`、`relative_path`**；并断言 `cover_id !== asset_id` 且 `cover_id !== 'cover-'+sha256.slice(0,32)`（**两个 id 确实不同**——这正是旧约束会误杀的那一种）；提交树里的封面条目 `role === 'cover'`、字节与摘要相符。
- **负例（来源身份移动）**：私有缓存里 (a) 源 **ID** 移动 → 在 **verify 阶段** `COVER_SELECTION_UNCONFIRMED`（「候选来自另一个源资产」）；(b) 源 **SHA** 移动 → 同阶段 `COVER_SELECTION_UNCONFIRMED`（「候选是用别的源字节编译的」）；(c) **当前活着的登记**在同一个 asset id 下指向别的字节 → 在 **resolve 阶段** `COVER_RIGHTS_DRIFTED`（「封面的已登记源字节变了」）。

### 3.2 命令与结果

| 命令 | 结果 | 退出码 |
|---|---|---|
| `npx tsc --noEmit` | 无输出（干净） | 0 |
| `npx vitest run tests/agent-driven/media/project-cover-snapshot-authority.test.ts --maxWorkers=1` | 2 passed / 2，47.03s | 0 |
| `npx vitest run tests/agent-driven/media/project-cover-{authority,candidate,facts-readback,prepared-source,snapshot-authority}.test.ts --maxWorkers=1` | 5 files / 26 tests passed，140.75s | 0 |
| `npx vitest run tests/agent-driven/integration/committed-snapshot-host.test.ts --maxWorkers=1 --reporter=basic` | 11 passed / 11，44.09s | 0 |
| `npx vitest run tests/agent-driven/integration/created-native-source-reader.test.ts --maxWorkers=1 --reporter=basic`（540s 上限） | **NOT_RUN**：被我自己的 `timeout` 杀掉，只输出 `Terminated`，未取得任何用例结果 | 143 |

`created-native-source-reader.test.ts` 的夹具不含封面块（`tests/agent-driven/integration/helpers/native-source-fixture.ts` 里没有 cover），封面分支在其上不可达；**但这不等于绿态**，如实记为 NOT_RUN。

**「没有修复就会红」的证明**（两次临时回退，均已按磁盘 SHA 复原）：

| 回退 | 现象 |
|---|---|
| 把 `committed-snapshot-authority.ts` 的内容摘要约束改回旧规则（`asset_id===cover_id` 且 `cover_id==='cover-'+sha.slice(0,32)`） | 正例红：`ProductError: The committed snapshot facts or bytes changed`（`REVISION_CONFLICT`），栈在 `readNativeCoverFact`（`committed-snapshot-authority.ts:91`）→ `CommittedSnapshotAuthority.#nativeLineage` → `acquireNativeFacts`。**这复现了独审的阻塞项**：正常编译并提交的封面无法正式读回。 |
| 把 `project-cover-candidate.ts` 的两个来源身份断言短路 | 负例红：期望 `COVER_SELECTION_UNCONFIRMED`，实得 `NOT_FOUND`（旧代码没有冻结来源身份，请求滑到了登记查找）。 |

两次回退后 `sha256sum` 均与回退前逐字节相同（见 §4）。

---

## 4. 证据（SHA-256 从磁盘重算）

| 文件 | SHA-256 |
|---|---|
| `src/host/agent-driven/created-source-facts-reader.ts` | `9d65fb15f7c86573eabea628b2ffee616d855eebb921ecd8c0f119947989bdc3` |
| `src/host/agent-driven/committed-snapshot-authority.ts` | `896db6232a0f6b69a4c36d333a273dc19996cfcf69f9eecae1f5348968c322f5` |
| `src/host/media/project-cover-candidate.ts` | `492b91ecc3523320c0108fe2bae2c78d0e2b9bc95f39522876d7c4f53d7e840a` |
| `tests/agent-driven/media/project-cover-snapshot-authority.test.ts` | `4f0ef50beaac2da2c70efc130ac834c12f2c26ea9cacedf6d9cacdde30052f9a` |
| `tests/agent-driven/media/project-cover-facts-readback.test.ts` | `d5f9d05b4703d40a1722f4f5b9f900ce13c2cd4dd3e2028790fe0a5a59800c3f` |
| `tests/agent-driven/media/project-cover-candidate.test.ts` | `782f9cf991506d972669007b5b08eb1c7ac1fec342721e7399405f97d2573015` |

`created-source-facts-reader.ts` 的 SHA 与独审报告 §证据中记录的一致（`9d65fb15…`），说明该共享点自独审以来未被他人改动。

---

## 5. 边界、失败与 NOT_RUN

- **未跑全量**：没有跑 567 秒的整套测试，没有跑其他 lane 的宽域扫描，只跑了上表列出的聚焦文件。
- **NOT_RUN**：`tests/agent-driven/integration/created-native-source-reader.test.ts`（540s 上限内未跑完，被超时杀掉，无任何结果）。
- **没有重渲**：没有启动 OpenFilm 正式渲染；夹具用的仍是本地合成小视频与真实 ffmpeg 抽出的 PNG。
- **没有开浏览器、没有真实工作台确认、没有人工验收**。
- **NOT_RUN**：生产入口接线（§2.4）**完全未实现**——它要动公共路由/合同/profile，属 MAIN 的裁定与授权范围；本票只交付设计。
- **未闭合的独审项（不在本票授权内，如实列出）**：
  1. `readProjectCoverCandidates`（`project-cover-candidate.ts:300-370`）从缓存读回时**不重建**由来源派生的候选 id（缓存里的 `cover_id` 是被信任读入的）；独审发现的「缓存来源元数据变化」现在被 §1.3 的等值断言挡住，但「缓存里换了一个别的 cover_id」仍需另一次修复。
  2. 生产工作台确认与 Run 阶段接线（独审发现 3）未落地。
- 本票**不构成**独立外审，**不声称**任何阶段 PASS；上述所有结论都只覆盖本票列出的代码、命令与产出物。
