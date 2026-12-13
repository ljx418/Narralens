# NL-013 · 差异与复用矩阵（只读核查）

- 票：`task_d5f87458ba47` · dispatch `ctx_d64ae74eb2b7` · terminal `term_a73210cec737d3d0017810a2b32fe02f`
- 性质：**只读核查**。未改任何生产代码，未启动任何测试，未合成任何媒体，未参考作者推断的风格。
- 核查工作树：`/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`（分支 `agent-driven/main-a-integration`），HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`，工作树原有 299 处脏改动（其它 lane），本轮**未新增任何改动**。
- 规范来源（canonical，只读）：`docs/process/project-plan.json` 的 NL-013 条目、`docs/execution/nl-013-style-and-finishing/FUNCTIONAL_ACCEPTANCE_PREPARATION.md`、`docs/Narralens-Complete-Spec.md` §5.4、`docs/agent-driven-v1/02_DEVELOPMENT_AND_ACCEPTANCE.md` §M7 与 `06_ITERATION_EXECUTION_PLAN.md` IT-C01 行。

NL-013 计划条目（canonical `project-plan.json`）：

```
{"id":"NL-013","order":13,"version":"V3","title":"个人风格与高级精修","delivery_node":"完整产品",
 "deliverable":"风格体系、局部override、评论与完整后期",
 "gate":"用真实创作者反馈确认，不靠参考UP推断代签",
 "status":"DEFERRED_NOT_PASSED",
 "historical_aliases":["IT-C01"],"dependencies":["NL-012"],
 "human_trial":"DEFERRED_TO_NL014_FINAL_CONSOLIDATED_REVIEW"}
```

IT-C01 的原文要求（canonical `06_ITERATION_EXECUTION_PLAN.md:147`）：

> 保持 B 稳定契约，补齐 StyleProfile、反馈锚点和未完成的原 PRD 精修操作。裁切/缩放/入出点/字幕/速度/关键帧及声音操作逐项验证；不支持的承诺必须实现或由用户明确批准规格变更，不能仅显示 disabled 算完成。

---

## 0. 一句话结论

**底座比预想的完整，缺口比预想的集中在「语义实体」上。** 具体地：

- 「版本 / 发布 / 旧产物不变 / 覆盖点可见 / 影响与采用 / 历史回退 / 导出清单」这一整条骨架**已经存在且是强权威**（工作流路线版本表 + change→approval→apply 影响链 + HistoryService + DeliveryManifest/CreatorHandoff）。
- 真正缺的是三样**语义实体**：`StyleProfile`（把图解参数 + 旁白节奏 + 画面偏好作为账号级可发布版本）、**「指定某镜头某参数」的请求实体**、**评论/反馈锚点实体**（含 orphan 判定）。
- 另外有一处**参数覆盖面事实**必须写进验收口径：现存唯一受控可见参数（图解重点色）**只作用于 `comparison_v1` 一种 recipe**，验收要求的「两类不同图解中各改一项实际可见参数」今天在产品里**不可能成立**。

---

## 1. 验收四行 ↔ 现有权威落点速览

| 验收行（canonical 表述） | 现有权威（可复用） | 真正缺失（不可复用） |
|---|---|---|
| 账号风格与版本 | 工作流路线版本：`WorkflowTemplateStore`（owner 私有、版本不可变、发布需 trusted_ui、CAS、幂等）+ `WorkflowRouteVersion.definition_sha256` + `RunScope.style_ref: Ref{id,version,sha256}`；工作台卡片 `WorkflowRoutePanel`（保存/发布前先显示“会改哪个字段”） | **没有 StyleProfile 实体**（`grep -rn "StyleProfile\|style_profile" src/ tests/ contracts/` 命中 0）；路线定义只允许 4 个字段，装不下「具体图解 + 旁白节奏 + 画面偏好」 |
| 镜头级覆盖与回退 | `SelectionCoordinator`（clip/帧区间身份、revision 变更时 relocate 或询问）+ `ClipEditRequestPanel`（带定位依据的“修改要求”，明确不是授权）+ `change.prepare→change.approve→change.apply` 影响链（`affected_ranges`/`affected_consumers`/`locks_checked`/`rights_digest`/`native_plan_sha256`）+ `HistoryService.restore/undo/redo` | **没有「指定镜头 + 指定参数 + 指定取值」的请求实体**（`PrepareChange` 无载荷）；**App 侧没有任何 `accent_target` 生产者**；受控可见参数只有 1 个且只覆盖 1 种 recipe |
| 章节评论与反馈锚点 | 身份可复用：`project_id` / `snapshot_id` / `clip_id` / 帧区间 / `shot_id` / `scene_id` / `paragraph_id`；审片入口 `review.read` / `review.decide` / `CreativeReviewPanel` | **没有任何 comment / feedback 实体**（`grep -rn "feedback" src/ -i` 命中 0；`comment` 的命中全是代码注释与 markdown 注释节点）；**没有锚点解析与 orphan 判定**；`chapter_id` 是 nullable 透传字段，**生产代码里无人填非 null**（唯一生产发布者 `created-preview-worker.ts:243` 写死 `chapter_id:null`） |
| 后期与交付 | `NATIVE_MUTATION_REGISTRY`（51 条入口，逐条带 policy/impact_class/lock_class/reason，是“精修操作真伪”的权威清单）+ `EditOperation`（`set_visual_fit` / `replace_visual_asset`）+ `DeliveryManifest` + `CreatorHandoff` + `CreatedDeliveryHttp` | PRD §5.4 的裁切/入出点/移动/分割/速度/字幕行/字幕样式/音频轨/混音/inspector 字段/inspector 样式 **全部 `blocked`**（38/51 条）；`export.create` 也 `blocked`（reason 写的是 “that capability opens in M6”） |

---

## 2. 差异矩阵（逐条：具体代码实体 / 读写边界 / 可测动作 / 两条无冲突实现切片）

> 切片约定：**公共合同**（`src/contracts/**`、`contracts/*.json`、`contracts/agent-workbench-ui-v1.registry.json`、冻结 schema 与 validators 产物）归 MAIN 单独一批，本矩阵的两条实施切片**都不写公共合同**；`src/app/observation/index.ts` 是共享导出行，两条 app 切片也不并发写（列为 MAIN 合并步）。因此下列每对切片的**文件集互不相交**，可以并行派工。

### D-01 · StyleProfile（账号风格与版本）

- **具体代码实体**
  - 可复用：`src/host/creative/workflow-template-store.ts:26-46`（`personal_workflow_route_version` / `personal_workflow_route_publication` + `no_update`/`no_delete` 触发器，版本不可变）、`:85-104`（save：CAS `expected_version` + 幂等键）、`:119-134`（publish：必须 `isTrustedUi`）、`:136-155`（read：重算 `canonicalDigest` 并与存盘摘要比对）、`:167-182`（`OperationIdempotencyStore` 幂等）。
  - 可复用：`src/contracts/workflow-route-contract.ts:44-53`（`WorkflowRouteVersion`）、`:36-42`（`WorkflowRouteDefinition`）、`:110-139`（五个 op 与其 schema）。
  - 可复用：`src/contracts/agent-driven-types.ts:48`（`StyleDirection{style_id,version,visual_direction,voice_direction,subtitle_direction,style_digest}`）、`:66-71`（`RunScope.style_ref: Ref{id,version,sha256}`）、`:73`（`ShortFilmRunPrepare.style_ref`）。
  - 缺失：`StyleProfile` 无任何定义（命中 0）；`workflow-template-store.ts:50` 的字段白名单 `chart_accent,narrative,nodes,title` 使路线**无法承载图解/节奏/画面偏好**；`conversation-brief-import.ts:57-66` 是当前唯一的 style 生产者，写死 `style_id:'conversation-import',version:1`，文本来自对话约束，**不是账号级可发布版本**。
- **读写边界**
  - 写：只有 `workflow.route.save`（owner 作用域，`expected_version` CAS）与 `workflow.route.publish`（trusted_ui，通道选择在 `src/host/agent-driven/agent-http-router.ts:114`：publish ⇒ `trusted_ui`，其余 ⇒ `authenticated`）能写路线版本；`publish` 需要 `definition_sha256` 与屏上显示的一致。
  - 读：`workflow.route.list|read`（owner 作用域）、`workflow.route.prepare` 的绑定校验（`workflow-route-binding.ts:36-45`：路线必须 `published`、摘要必须一致、**产出的分镜摘要必须等于「源分镜 + 已发布 accent」的摘要**）。
  - 风格摘要校验现有点：`src/host/creative/creative-service.ts:1361-1366`（`styleDigest(style)` 必须自洽）。
- **可测动作（现成可跑）**
  1. save→read：版本号 +1、`definition_sha256` 稳定、再次 save 同摘要不漂移。
  2. publish 后再 save 新版本：`read(旧版本).published` 仍为 true、旧版本内容**逐字节不变**（触发器保证）⇒「发布后旧工程的实际产物和绑定不变」由**既有权威直接满足**。
  3. `workflow.route.prepare` 用未发布版本 → `REVIEW_STALE`（`workflow-route-binding.ts:37`）。
  4. 「继承覆盖点在工作台可见」：`WorkflowRoutePanel`（`src/app/observation/WorkflowRoutePanel.tsx:291-433`，其中 `:433` 是“修订影响”区块，`:234-235` 明确“新增草稿版本…尚未发布，也不会自动用于执行授权”）在保存前显示字段级前后差异；`src/app/m5/M5Panel.tsx:1737` 已挂载。
- **真正缺失的语义**：把「一组图解参数 + 一条旁白节奏 + 一组画面偏好」作为一个**账号级、可发布、可被第二个主题选择、且发布后旧产物不变**的版本。现状是：版本机制有（可复用），**被版本化的那个东西没有**（真缺）。
- **两条无冲突实现切片**
  - **切片 A（Host + 新合同文件）**：新增 `src/contracts/style-profile-contract.ts`（**新文件**，自带 DTO + 五个 op 的 schema，不动冻结 schema）与 `src/host/creative/style-profile-store.ts`（**新文件**，照搬 `WorkflowTemplateStore` 的 owner/CAS/幂等/不可变触发器语义），并在 `src/host/agent-driven/creation-application.ts` 加一处接线（既有文件，1 处）。**不碰** `src/contracts/agent-driven-types.ts`、`workflow-route-contract.ts`、冻结 schema。
  - **切片 B（app）**：新增 `src/app/observation/StyleProfilePanel.tsx`（**新文件**，样式与行为对齐 `WorkflowRoutePanel` 的“保存不发布、发布带屏上摘要、失败保留屏上版本”三条规则）+ `src/app/agent-workbench-client.ts` 追加 4 个方法（既有文件，仅追加）。**不碰** `creation-application.ts`、任何 `src/contracts/**`。
  - 冲突检查：A = {新合同, 新 Host store, creation-application.ts}；B = {新面板, agent-workbench-client.ts} ⇒ 交集为空。
  - 公共合同依赖（MAIN 一批）：`contracts/agent-workbench-ui-v1.registry.json` 的 `workbench.v1` operation_allowlist 需要新增 style-profile 操作 id；两切片都**不写**该文件。

### D-02 · Explainer 图解参数覆盖面（验收硬条件：“两类不同图解中各改一项实际可见参数”）

- **具体代码实体**
  - 可复用：`src/host/creative/workflow-route-storyboard.ts:24-27`（闭合 accent 枚举与固定 hex）、`:36`（`ACCENTABLE_KINDS = {rect,text}`）、`:275-302`（`applyWorkflowChartAccent`：深拷贝整板、只改目标 `fill`、输入永不被改）、`:40-225`（固定拒绝顺序 1–10，每条一个稳定 reason）。
  - 可复用：`src/contracts/workflow-route-contract.ts:30-34`（`WorkflowChartAccentTarget{scene_id,layer_id,primitive_indices}`）——**目标形状本身已能指向任意 scene/layer/primitive**，不依赖 recipe。
  - 可复用：`src/host/render/explainer-scene-compiler.ts:94-177`（`compileExplainerScene` 纯编译，输出可见变化）+ `:178-180`（`explainerSourceSidecar` 独立源输入）。
  - **缺失（关键）**：`workflow-route-storyboard.ts:38` 的 `ACCENTABLE_RECIPE = "comparison_v1"`；`:163-187` 的 `assertComparisonScene` 对 `recipe !== comparison_v1` 直接 `scene_recipe_not_supported`，且任一层含 `datamagic_ranked` 也拒。
    ⇒ 后果：`conditional_chain_v1` 与 `logistics_handdrawn_v1` 的场景**今天拿不到任何受控可见参数**；连 `comparison_v1` 里用 `datamagic_ranked` 或纯 `svg_group` 的场景也拿不到。
- **读写边界**
  - 写：`workflow.route.save` 改 `chart_accent`（`amber|teal`）；`workflow.route.prepare` 的 binding 携带 `accent_target`。两者都在 Host 侧二次校验（`workflow-route-binding.ts:42-45` 重算摘要）。
  - 读：`workflow.route.list|read` 读回定义与摘要；`compileExplainerScene` 读场景产出可见结果。
  - **App 侧没有生产者**：`grep -rn "accent_target" src/app/` 命中 0；`src/app/agent-workbench-client.ts:925-951` 只有 list/read/save/publish 四个方法，**没有 prepare**；`contracts/agent-workbench-ui-v1.registry.json` 的 `workbench.v1` allowlist 也没有 `workflow.route.prepare`（`creation-application.ts:503` 明确在 workbench 面拒绝它）。⇒ 「工作台里改一个镜头的图解参数」**今天没有任何 UI 入口**。
- **可测动作**
  1. 对 `comparison_v1` 场景的 `rect/text` 目标改色 ⇒ 只有目标 `fill` 变，其余图元逐字段不变（`applyWorkflowChartAccent` 的拷贝语义）。
  2. 对 `conditional_chain_v1` 场景发起同一请求 ⇒ 现在必得 `scene_recipe_not_supported`（**这就是验收所需的“两种图解”当前失败点，可直接作为回归基线**）。
  3. 拒绝顺序稳定性：同一输入永远只出一个 reason（`:12-16` 的顺序表）。
- **真正缺失的语义**：不是“再造一个参数”，而是**让已有参数覆盖第二（第三）种 recipe**，并把“选哪一处”的动作交到工作台。
- **两条无冲突实现切片**
  - **切片 A（Host 规则扩展）**：在 `src/host/creative/workflow-route-storyboard.ts` 内把「recipe → 允许命中的层/图元」做成一张**显式表**（例如 `comparison_v1` → 全部 `rect/text`；`conditional_chain_v1` → `readability-panel`/`question` 之类具名层的 `rect/text`），保持同一拒绝顺序与纯数据拷贝语义；配套新增 `tests/host/workflow-route-storyboard-recipe-matrix.test.ts`（**新文件**）。**不需要改任何公共合同**（目标形状不变、accent 枚举不变）。
  - **切片 B（app 选点）**：新增 `src/app/observation/ExplainerParamTargetPicker.tsx`（**新文件**）+ `src/app/m5/explainer-target-picker.ts`（**新文件**，纯函数：从既有 projection 列出 scene/layer/primitive 与其 kind/fill，产出 `WorkflowChartAccentTarget`），在 `src/app/m5/M5Panel.tsx` 加一处挂载（既有文件，1 处）。
  - 冲突检查：A = {workflow-route-storyboard.ts, 新测试}；B = {两个新文件, M5Panel.tsx} ⇒ 交集为空。
  - **待 MAIN 裁定**：`comparison_v1` 之外的第二种 recipe 选哪一个（`conditional_chain_v1` 有作者化 `rect/text`，最接近；`logistics_handdrawn_v1` 也具备）。本矩阵不替 MAIN 定这一项。

### D-03 · Audio / 旁白节奏

- **具体代码实体**
  - 可复用：`src/host/agent-driven/narration-startup-configuration.ts:18-40`（provider 绑定：base_url / voice_id / authorization_purpose / model_revision，**来自宿主环境，请求里不得指名**）、`src/host/media/narration-candidate.ts`（`work_unit_id` + `text` → 候选；`narrationRequestDigest` 把 voice/model/text 绑成一个摘要；`narrationCandidateReason` 给出稳定拒绝原因）。
  - 可复用：`src/contracts/agent-driven-types.ts:144`（`ExplainerScene.timing_binding{narration_sha256, shot_start_frame, subtitle_cues_sha256}`）+ `src/host/render/native-draft-plan.ts:254-257`（**过期即拒**：“Explainer timing binding is stale; rebuild motion against the current narration and cues”）。
  - 可复用：`src/contracts/prepared-preview.ts:5`（审片件槽位 `preview|narration|subtitles|shot_summary|rights_quality`）、`:13-18`（实测音频事实：sample_rate/sample_count/channels）、`:25-28`（实测时间轴）。
  - **缺失**：`grep -rn "rhythm" src/` 命中 0 ⇒ **没有任何节奏/语速/停顿参数实体**；`StyleDirection.voice_direction` 是自由文本（`conversation-brief-import.ts:59`：“仅准备声音文本意图；未绑定声音服务。”），**从不进入 provider 绑定**；`timing_binding` 只做**过期检查**，不做**编排**（没有任何地方按节奏生成或校验 cue 间隔）；`PreparedPreviewPartKind` 的 `audio` 槽位是**审片件**，不是可调参数。
- **读写边界**
  - 写：`narration.candidate.prepare`（workbench.v1）只接受 `text` + `work_unit_id`；voice/model/purpose 只能由宿主环境决定。
  - 读：`narration.candidate.read`（只读宿主持久记录，不联系服务）；`PreparedPreviewPartV1`（实测）；`timing_binding`（随场景）。
  - 场景↔旁白的绑定校验在 `native-draft-plan.ts:254-257`（读侧）。
- **可测动作**
  1. `timing_binding.narration_sha256` 与当前旁白不符 ⇒ `native-draft-plan` 拒（现成、可测）。
  2. 同 `text` + 不同 `voice_id` ⇒ `narrationRequestDigest` 不同（已有 digest 机制可直接复用）。
  3. 审片包 `audio` 槽位的实测事实与渲染产物的 sample_rate/sample_count 对不上 ⇒ 现有 `assertManifestMatches` 类比检查（`delivery/manifest.ts:125-142`）可作为模板。
- **真正缺失的语义**：**节奏声明**（可发布的、可版本化的、能改变声音请求摘要的旁白节奏参数）以及**风格版本 → 旁白绑定**。
- **两条无冲突实现切片**
  - **切片 A（Host + 新合同文件）**：新增 `src/contracts/narration-rhythm-contract.ts`（**新文件**：`RhythmDeclaration{profile_id, version, pace, pause_pattern}` + 摘要规则）并在 `src/host/media/narration-candidate.ts` 把节奏声明并入 `narrationRequestDigest`（既有文件，改一处摘要输入），配套 `tests/host/narration-rhythm-digest.test.ts`（**新文件**）。**不动** `src/contracts/agent-driven-types.ts`、不动 provider 配置的四个环境变量语义。
  - **切片 B（app）**：新增 `src/app/observation/NarrationRhythmEntry.tsx`（**新文件**，与既有 `NarrationCandidateEntry.tsx` 并列而不改它），只做“声明 + 展示当前绑定摘要”，不自行发起 provider 调用。
  - 冲突检查：A = {新合同, narration-candidate.ts, 新测试}；B = {新组件} ⇒ 交集为空。

### D-04 · 每镜覆盖（镜头级 override）

- **具体代码实体**
  - 可复用（定位）：`src/app/m5/SelectionCoordinator.ts:23-121`（`selectClip`/`selectFromStudio`/`relocate`/`clear`；revision 变化时 relocate 或询问，绝不静默跳到 0 帧）；`src/app/m5/ClipEditRequestPanel.tsx:12-18`（`clipEditPrompt`：带 `project_id/base_revision/snapshot_id/source_digest/clip_id/frame_range` 的“修改要求”，并明写「此文本只是修改要求，不是执行授权或采用批准」）。
  - 可复用（影响与采用）：`src/host/agent-driven/created-source-change-service.ts:84-138`（`change.prepare`）+ `src/host/agent-driven/created-source-impact-store.ts:77-115`（`CreatedImpactRange{start_frame,end_frame_exclusive,clip_id}`、`CreatedImpactConsumer{kind,id,action}`、`CreatedImpactLock`、`CreatedImpactSpecV1`）+ `:64-73`（`created_impact_fact` 不可变事实表）+ `src/host/agent-driven/created-source-adoption-service.ts`（`change.apply` 要求绑定的活动 `Approval`）+ `src/contracts/agent-driven-types.ts:36-41`（`PrepareChange/Change/ApproveChange/Approval/ApplyChange/Applied`）。
  - 可复用（真正会写画面的 typed edit）：`src/contracts/types.ts:7-19`（`EditOperation = FitEditOperation | MediaEditOperation`）、`src/host/engine/native-write-gateway.ts:135-137`、`src/host/projects/project-coordinator.ts:75,235`、`src/host/projects/lock-service.ts:100-101`。
  - **缺失**：`PrepareChange`（`agent-driven-types.ts:36`）**没有任何载荷字段**——只有 `materialization_id/base_revision/source_digest/selection_version/execution`；`CreatedSourceChangeService.prepare` 生成的摘要是固定的 “Adopt the verified native draft into this project”（`created-source-change-service.ts:130`）⇒ **没有任何请求能表达“把这个镜头的这个参数改成这个值”**。
  - **缺失**：`change.prepare` 的 `affected_ranges` 来自 prepared facts，**不是按镜头/帧区间算出来的**；`Selection` 里的 `shot_ids/start_frame/end_frame_exclusive`（`agent-driven-types.ts:44`）没有被换算进 impact。
  - **缺失**：App 侧只有**文本**请求（`ClipEditRequestPanel`），没有结构化 override；`accent_target` 无 App 生产者（见 D-02）。
- **读写边界**
  - 写：Host 的 typed edit 通道（`native-write-gateway` → `project-coordinator` → `project-write-actor`），**必须**经 impact + approval；`set_visual_fit` / `replace_visual_asset` 是当前仅有的两条。
  - 读：Selection/clip 身份、impact fact（不可变）、delivery manifest。
  - App 的 ClipEditRequestPanel **只写本地草稿**（localStorage，键 `narralens.m5.clip-draft:{project_id}:{clip_id}`），**不写宿主**。
- **可测动作**
  1. 选一段 → 改 `set_visual_fit` → 影响范围落在该 shot 的帧区间；其他章节与旧交付不变（用 `CreatedImpactRange` 与 `DeliveryManifest.snapshot_id/source_digest` 对照）。
  2. 恢复旧版本：`HistoryService.restore`（`src/host/history/history-service.ts:125`）走 impact + approval + 事务；`history.restore` / `history.undo` / `history.redo` 在 registry 里是 `translated`（`native-mutation-registry.ts:114-131`）。
  3. 重开定位：`native.reopen`（`creation-application.ts:507` → `#openNative`）+ `SelectionCoordinator.relocate`（revision 变化时 relocate 或询问）。
- **真正缺失的语义**：**结构化的镜头级 override 请求**（含“改哪个镜头的哪个参数”），以及**按镜头换算影响范围**。
- **两条无冲突实现切片**
  - **切片 A（Host 影响换算）**：在 `src/host/agent-driven/created-source-impact-store.ts` 新增“`Selection{shot_ids,start_frame,end_frame_exclusive}` → `CreatedImpactRange[]`”的换算与校验（既有文件，新增导出 + 新表/列另开），配套 `tests/host/created-impact-shot-ranges.test.ts`（**新文件**）。**不改** `PrepareChange` 形状 ⇒ 不需要公共合同改动。
  - **切片 B（app 结构化 override 表单）**：新增 `src/app/m5/ShotOverrideForm.tsx`（**新文件**）产出结构化 override（`{shot_id, parameter, value}`），并沿用 `ClipEditRequestPanel` 既有措辞（“只是修改要求，不是执行授权或采用批准”）；挂载点 `src/app/m5/M5Panel.tsx`（既有文件，1 处）。
  - 冲突检查：A = {created-source-impact-store.ts, 新测试}；B = {新表单, M5Panel.tsx} ⇒ 交集为空。
  - **待 MAIN 裁定（合同）**：把 override 变成**可执行请求**（进 `PrepareChange` 或新 op）必须改 `src/contracts/agent-driven-types.ts` 与冻结 schema ⇒ 归 MAIN 合同批；两条切片都按该合同尚未落地来设计（切片 A 只做换算，切片 B 只产出“要求”）。

### D-05 · 章节定位

- **具体代码实体**
  - 可复用（章节的真实身份今天是段落）：`src/contracts/agent-driven-types.ts:69`（`ResearchInputs.first_chapter_paragraph_ids: string[]`）——**章节 = 段落 id 集合**；`src/host/creative/personal-outline-plan.ts:64-65,142,146`（`section_id` → `paragraph_id` → `shot_id` 的一一映射，且 section id 唯一性被校验）；`src/contracts/agent-driven-types.ts:144`（`ExplainerScene.paragraph_id`）、`:18`（`StoryboardShot.paragraph_id`）。
  - 可复用（章节位在门与审片包上的位置）：`:78`（`RunGate.chapter_id`）、`:83`（`ReviewPackage.chapter_id`，kind 有 `first_chapter|chapter_pack`）、`:84-86`（`ReviewRead`/`ReviewDecisionInput`/`ReviewDecision`）。
  - **缺失**：`chapter_id` 在**生产代码里无人填非 null**——唯一生产发布者 `src/host/agent-driven/created-preview-worker.ts:242-243` 写死 `chapter_id:null`；`fixed-workflow-service.ts:1019,1113` 只是透传调用方给的（生产侧同样没人给）；`:1769-1772` 的复用校验因此恒等。（测试里出现过 `chapter_id:"chapter-1"` 这类字面量，如 `tests/agent-driven/product/fixed-workflow-service.test.ts:605`、`tests/agent-driven/product/observation-ui.test.tsx:72` ⇒ **字段本身可用，但没有任何生产路径产生章节身份**。）
  - **缺失**：没有章节实体、没有章节↔段落的持久绑定、没有“章节重排”的权威；`ReviewPackage.chapter_id` 因此不能回答“这一包是第几章”。
- **读写边界**
  - 写：章节身份只能来自**内容准备**（脚本段落 / outline sections）⇒ 写侧唯一入口是 intake/brief 的内容面。
  - 读：`review.read`（package + chapter_id）、`RunGate.chapter_id`、`Selection`/`clip` 帧区间。
- **可测动作**
  1. `ResearchInputs.first_chapter_paragraph_ids` 是**段落集合**（不是章号）⇒ “首章”= 段落集合，可直接读回核对。
  2. 审片包 kind 与 chapter_id 的一致性：现在 `kind:'first_chapter'` 与 `chapter_id:null` 并存 ⇒ 可作为待修事实直接观测。
  3. 段落→镜头→场景链路可从真实产物核对（见 §3）。
- **真正缺失的语义**：**章节实体**（章 id、章内段落序、章序）与“章节重排”对定位的影响。
- **两条无冲突实现切片**
  - **切片 A（Host 只读投影）**：新增 `src/host/agent-driven/chapter-index.ts`（**新文件**）：把脚本段落/outline sections 投影为章节（`chapter_id` ← 稳定的段落 id 或显式章 id），并给出 `chapter → shots → scenes` 的只读映射与「重排后哪些定位仍可解析」的判定函数；不改任何既有合同。
  - **切片 B（app 章节定位视图）**：新增 `src/app/observation/ChapterLocator.tsx`（**新文件**），复用 `SelectionCoordinator` 的身份与 `selectFromStudio` 选段；不改 `SelectionCoordinator`、不改 `ClipEditRequestPanel`。
  - 冲突检查：A = {新 Host 模块}；B = {新组件} ⇒ 交集为空。

### D-06 · 章节评论与反馈锚点

- **具体代码实体**
  - 可复用（身份）：`project_id` / `snapshot_id`（`BootstrapResult`）/ `clip_id` + 帧区间（`SelectionContext`：`src/app/m5/SelectionCoordinator.ts`）/ `shot_id` / `scene_id` / `paragraph_id`。
  - 可复用（入口）：`src/contracts/agent-driven-types.ts:127-128`（`review.read` / `review.decide`）、`:85-86`（决策形状，`choice` 含 `changes_requested`，**但没有任何自由文本字段**）、`src/app/observation/CreativeReviewPanel.tsx`（审片面板）、`src/app/observation/ClipEditRequestPanel.tsx`（“要求 ≠ 授权”的既有措辞可沿用）。
  - **缺失（全部）**：`grep -rn "feedback" src/ -i` **命中 0**；`grep -rn "comment" src/ -i` 只命中代码注释、`src/host/render/openfilm-render-pin.json` 的 `$comment` 与 `src/host/m5/native-effective-sidecars.ts` 的 markdown 注释节点 ⇒ **没有评论/反馈实体**；没有锚点解析器；没有 orphan/stale 标记；没有“反馈指向具体修改”的绑定（`ReviewDecision` 无载荷）。
  - 关联缺口：`chapter_id` 恒 null（D-05）⇒ “章节重排后锚点仍可解析”连被锚定的对象都不存在。
- **读写边界**
  - 写：应有独立的反馈事实表（append-only），与审片决策、影响、采用**分离**；`review.decide` 是“人做决定”，反馈是“人留下意见”，两者不可混用。
  - 读：锚点解析器把锚点解析到**当前 revision** 的 shot/帧；解析不到 ⇒ 标 `stale`，**不静默改指**。
- **可测动作**
  1. 在指定镜头建锚点 → 剪辑移动/章节重排/版本变化后 → 锚点解析到新位置**或**明确标过期（两者都必须可测）。
  2. 反馈指向的修改进入 `ClipEditRequestPanel` 的要求文本 ⇒ 仍是要求，**不自动采用**（`change.apply` 仍需 `Approval`）。
  3. 反馈生命周期：open → resolved；锚点失效的反馈不得被当作有效反馈计入验收。
- **真正缺失的语义**：**全部**（实体 + 锚点解析 + orphan 判定 + 与修改的绑定）。
- **两条无冲突实现切片**
  - **切片 A（Host + 新合同文件）**：新增 `src/contracts/feedback-anchor-contract.ts`（**新文件**：`FeedbackAnchor{anchor_id, project_id, snapshot_id, target{shot_id?|scene_id?|clip_id?, frame_range}, body, state: open|resolved|stale, created_at, resolved_at?}` + 解析规则）与 `src/host/agent-driven/feedback-anchor-store.ts`（**新文件**：append-only 事实表 + 解析器 + 过期判定），配套 `tests/host/feedback-anchor-resolution.test.ts`（**新文件**）。**不改** `src/contracts/agent-driven-types.ts`、不改 `review.decide`。
  - **切片 B（app 反馈面板）**：新增 `src/app/observation/FeedbackAnchorPanel.tsx`（**新文件**），复用 `SelectionCoordinator` 的 clip/帧区间与 `CreativeReviewPanel` 的入口；产出仍是“修改要求”，与既有措辞一致；不新增任何宿主写。
  - 冲突检查：A = {新合同, 新 store, 新测试}；B = {新组件} ⇒ 交集为空。

### D-07 · 后期精修操作（PRD §5.4 逐项）

- **具体代码实体（权威清单就在仓里）**：`src/host/engine/native-mutation-registry.ts` —— 51 条原生入口，每条带 `policy` / `impact_class` / `lock_class` / `reason` / `test_id`；`:240-254` 的 `NATIVE_INVENTORY_COVERAGE` 逐行覆盖原生清单。统计（实测）：**`translated` 6 条、`translated_host_service` 1 条、`read_only` 5 条、`blocked` 38 条**。
  - 已可用的 6 条 `translated`：`timeline.set_visual_fit`、`timeline.replace_visual_asset`、`timeline.adopt_materialization`、`history.restore`、`history.undo`、`history.redo`。
  - PRD §5.4 要求的其余项**当前全部 blocked 且带原因**：`timeline.trim`（“No integer half-open frame range typed edit exists before M2.2”）、`timeline.move`、`timeline.split`、`timeline.speed`（“Speed affects shared narration consumers; requires the M4 lock closure”）、`inspector.field.set`、`inspector.style.set`、`subtitle.line.set`、`subtitle.style.set`、`subtitle.transcribe`、`subtitle.translate`、`audio.track.replace`、`audio.mix.set`（“not yet covered by the narration lock model”）、`export.create`（“that capability opens in M6”）。
  - 也就是说：**裁切/缩放/入出点/字幕/速度/关键帧/声音**七项里，今天只有“缩放”（`set_visual_fit` 的 contain/cover）有 typed edit；**入出点、速度、字幕、声音、关键帧全部无 typed edit**。
- **读写边界**
  - 写：只有 `typed_intent != null` 的入口可写；未注册入口默认拒绝并记安全事件（`native-mutation-registry.ts:9-12`）。
  - 读：`markers.put` / `cli.look` / `cli.render` / `export.reveal` / `filewatch.external_change` 是 5 条 `read_only`；`asset.import` 是唯一的 `translated_host_service`（写清单，不写片修订）。
  - 恢复：`history.restore|undo|redo` 走 impact + approval + 事务（`src/host/history/history-service.ts:125-441`）。
- **可测动作**
  1. 对每条 PRD 操作，查 registry 的 `policy`：非 `translated` 即“今天不支持”（IT-C01 明令不能只显示 disabled 算完成 ⇒ 必须逐项实现或由用户明确批准缩范围）。
  2. 已支持项：`set_visual_fit` 走 impact → approval → 写 → 重开 → 导出，全链可跑。
  3. `export.create` blocked 但导出**另有权威**：`src/host/agent-driven/created-render-processor.ts` + `src/host/delivery/manifest.ts:51-69` + `src/host/agent-driven/created-delivery-http.ts:18-37`（owner 作用域、origin/CSRF 校验、按 `delivery_id` + `download_ref` 发放二进制）⇒ “重开定位变化、恢复旧版本并重新导出”里，**恢复有、重新导出没有直接入口**（导出绑定在当前 render 结果上）。
- **真正缺失的语义**：多数在 PRD 里是承诺项，须逐项判决。
- **两条无冲突实现切片**
  - **切片 A（Host 实现一条最典型的：入出点裁切）**：合同侧 `trim_clip`（半开帧区间）归 MAIN 的 `src/contracts/types.ts` 批；Host 侧可在本 lane 做：`src/host/engine/native-write-gateway.ts`（翻译）、`src/host/engine/native-mutation-registry.ts`（`timeline.trim` 由 `blocked` 改 `translated` 并补 `impact_class`/`lock_class`/`reason`）、`src/host/projects/project-coordinator.ts`（落盘）、`src/host/projects/lock-service.ts`（锁类）、`tests/host/**` 新测试。
  - **切片 B（app 时间轴控件）**：新增 `src/app/m5/TrimInOutControl.tsx`（**新文件**）：以 `SelectionCoordinator` 的选区为入出点，产出 typed edit 请求；不改 `SelectionCoordinator`、不改合同。
  - 冲突检查：A = {native-write-gateway.ts, native-mutation-registry.ts, project-coordinator.ts, lock-service.ts, 新测试}；B = {新控件} ⇒ 交集为空。
  - **待 MAIN/用户裁定**：IT-C01 要求“不支持的承诺必须实现或由用户明确批准规格变更”⇒ 38 条 blocked 里哪些进入 NL-013 范围，是用户级决定，本矩阵只给事实与优先级（音频/字幕/速度影响 narration 锁，裁切/移动/分割影响 duration 锁与 clip 身份）。

### D-08 · 历史与导出接口（可复用，基本无需新建）

- **具体代码实体**
  - `src/host/history/history-command-translator.ts:30-84`：restore / undo / redo → **只产出一个带 `target_snapshot_id` 的 typed intent**（不批、不提交、不指版本）。
  - `src/host/history/history-service.ts:125-441`（restore 的事务/影响/批准/崩溃恢复）、`:442-458`（intent）、`:460-525`（启动时恢复）、`src/host/history/historical-snapshot-resolver.ts`、`restore-planner.ts`、`restore-rights.ts`、`history-fault-registry.ts`。
  - `src/host/delivery/manifest.ts:20-69`（`DeliveryManifest`：delivery_id / project_id / snapshot_id / source_digest / render_spec / render_config_digest / attempt / media_ref / ffprobe_ref / full_decode_ref / supplement_refs / qc / published_at / download_ref）、`:125-142`（`assertManifestMatches` 防“混片”）。
  - `src/host/delivery/creator-handoff.ts:140-165`（`CreatorHandoff`：delivery_id / snapshot_id / source_digest / render_config_digest / engine 版本 / attachments / not_obtainable / qc / handoff_digest）、`:560-574`（人读说明）。
  - `src/host/agent-driven/created-delivery-http.ts:18-47`（下载：origin/Host 头唯一性/CSRF/owner 校验，`ready` + `download_ref` 匹配才发）。
  - `src/contracts/agent-driven-types.ts:82`（`ReviewPart`）、`src/contracts/prepared-preview.ts:31-38`（审片件的 `object_id/sha256/media_facts`）。
- **读写边界**：历史写 = 恢复（受控）；导出读 = 下载（owner 作用域）。两者都不新增写面。
- **可测动作**
  1. restore 后 `project_revision` 前进、`snapshot_id` 变为目标快照、旧交付的 `download_ref` 仍可读（历史不动旧交付）。
  2. `assertManifestMatches` 在混片时拒绝。
  3. `handoff_digest` 对同一输入稳定。
- **真正缺失的语义**：**“导出版本”没有独立版本号**——导出的身份是 `delivery_id + snapshot_id + source_digest + attempt + render_config_digest`；以及**“以恢复后的旧版本重新导出”没有现成入口**（`export.create` 在 registry 里 blocked，而交付渲染只从当前 render 结果出发）。
- **两条无冲突实现切片**
  - **切片 A（Host：按快照重导）**：`src/host/agent-driven/created-render-processor.ts` 增加“按 `snapshot_id` 重新渲染并生成新的 `delivery_id`/`download_ref`”的入口（既有文件，新增一处），`RenderSpec` 复用既有形状；`created-delivery-http.ts` **不改**（仍按 delivery_id + download_ref 发放）。配套新测试。
  - **切片 B（app：交付对照）**：新增 `src/app/observation/DeliveryComparePanel.tsx`（**新文件**）：并列显示新旧两份 manifest 的 `delivery_id / snapshot_id / source_digest / attempt / render_config_digest / qc`，数据来自既有 `delivery.handoff.read` / `delivery.read`，不新增宿主读。
  - 冲突检查：A = {created-render-processor.ts, 新测试}；B = {新组件} ⇒ 交集为空。

---

## 3. 现存产物给出的对照位置（不合成媒体、不推断风格）

### 3.1 两类图解（同一批现存产物）

| 类型 | 现存产物（canonical，只读） | 具体靶点（可直接喂给一次受控改参） | 今天能不能改 |
|---|---|---|---|
| **A. `comparison_v1`（作者化 rect/text）** | `docs/execution/nl-007-personal-v1/runtime/actual-storyboard-artifact.json`（**真实产品分镜**：6 段落 / 11 镜头 / 52 字幕 cue / 5 个场景，全是 `comparison_v1`） | `scene-nl007-pmi` / layer `frame` / primitive **1** = `rect fill #f4c778`；`scene-nl007-c01-scale` / layer `frame` / primitive **3** = `text fill #EFC578`（文本“01 看尺度”） | **能**（kind 在 `{rect,text}` 内，recipe 是 `comparison_v1`） |
| **B. `conditional_chain_v1`（同 kind，不同 recipe）** | `docs/execution/nl-004-compat/storyboard-production-candidate.json`（与 `nl-004-compat/formal/http-artifact-put-nl004-formal-storyboard-v1.json` 里那次 `artifact.put`（`http_status=200`，`project_83c60a8489ae46acb86060335074860a`）的载荷**逐字段相同**，唯一差别是四个 `shots[].asset_id`：候选文件用占位 `backdrop-1..4`，正式 PUT 用真实 asset id） | `scene-nl004-p04-causal`（353 帧）/ layer `question` / primitive **0** = `text fill #f4e8d3`（“多一件装备，就多一分胜算？”）；layer `readability-panel` / primitive **0** = `rect fill #102e36` | **不能**：被 `workflow-route-storyboard.ts:38,164-186` 的 recipe 门拒绝（`scene_recipe_not_supported`） |

补充（同文件内可再取第三、四种）：`scene-nl004-p02` = `comparison_v1` + `datamagic_ranked`（`:176-186` 亦拒）、`scene-nl004-p03` = `comparison_v1` + 纯 `svg_group`（无 rect/text 可着）、`scene-nl004-p04-concept` = `logistics_handdrawn_v1`。
诚实声明：`nl-004-compat/cross-topic/` 下的同族分镜自带来源标签 “Explicit illustrative fixture numbers; not measured research data”，因此**类型 B 的首选对照位置取 `storyboard-production-candidate.json`（真实落库产物）**，cross-topic 只作形态参考。

**验收含义**：“两类不同图解中各改一项实际可见参数”今天**不成立**，且失败点不是“缺一个参数”，而是**已有参数被一道 recipe 门锁在一个 recipe 上**；B 类型的 `rect/text` 在 kind 层面已经合规 ⇒ 扩覆盖是**规则扩展**而非新参数模型。

### 3.2 两个章节（同一真实产物内）

| 章节 | 现存产物定位 | 结构差异（决定对照价值） | 可对照的事实 |
|---|---|---|---|
| **章节 1：`p-nl007-c02`** | `shot-nl007-c01` → `scene-nl007-c01-scale`，**968 帧**，1 镜 1 场景 | 一层 `frame` 承载 **29 个作者化图元**（含 `rect #EFC578` idx 1、`text #EFC578` idx 3/14/23、`rect #91CEC4` idx 12/21、`rect #E08C7A` idx 25）＋ 一层 `art`（1 个 `svg_group`）；`timing_binding.shot_start_frame = 530` | “参数集中在一层、一镜一章” ⇒ 改一处 ⇒ 该章节内可见，其余章节不动 |
| **章节 2：`p-nl007-c04`** | `shot-nl007-pmi`（484 帧）+ `shot-nl007-china-cpi`（433 帧）⇒ **两镜两场景** | 章节 2 的两个场景**层结构不同**：`scene-nl007-pmi` = `frame` / `axis` / `production` / `orders`；`scene-nl007-china-cpi` = `frame` / `cpi`；`scene-nl007-pmi` 的 `frame` idx 1 是 `rect fill #f4c778`（与 accent 的 `amber` **逐字相同**） | “一章多镜、层结构不同” ⇒ 可验证“改一处不影响同章另一镜，也不影响别的章节与旧交付” |

> 这两个章节的划分依据是**段落 id**（今天“章节”的真实身份就是段落/章节的 id 集合，见 D-05），不是本报告自造的章号。

### 3.3 可直接复用的反馈输入（已记录的人评，不含任何作者风格推断）

- `docs/execution/nl-005-full-film-continuation/art-rollout-run-01/formal/human-review-receipt.json`：`decision=ACCEPTED_WITH_NOTES`、`revision=8`、`open_visual_feedback=[图表表达条理, 全片统一设计语言, 图表精致度和风格审美]`、`v1_release_acceptance=false`。
- `docs/execution/nl-008-workflow-reuse/HUMAN_REVIEW_RECEIPT.json`：`new_itemized_feedback=[视频质量, 风格, 图例绘制, 章节组织]`，并明确 “优先完成统一计划中的功能开发；功能收口后集中制定质量提升计划”。
- 二者均为**记录事实**，不是“应达到的风格”；NL-013 的 gate 仍是 `用真实创作者反馈确认，不靠参考UP推断代签` ⇒ 本报告不产出任何风格结论。

---

## 4. 三项明确判定

| 问 | 判定 | 依据 |
|---|---|---|
| **StyleProfile 版本** | **版本机制可用现有权威；StyleProfile 语义真缺** | 可用：`WorkflowTemplateStore` 的 owner 作用域 + 不可变版本 + trusted_ui 发布 + CAS + 幂等 + 摘要自校验；`RunScope.style_ref` 已经带 `id/version/sha256` 三元组（`agent-driven-types.ts:66-73`）——「版本」这件事系统已经会做。缺：被版本化的对象不存在（`StyleProfile` 命中 0），路线定义只允许 4 个字段，装不下「具体图解 + 旁白节奏 + 画面偏好」；现有 `StyleDirection` 是**每个项目一份的自由文本**，不是账号级可发布版本 |
| **每镜覆盖** | **影响/采用/回退链可用现有权威；“指定镜头某参数”的请求实体与第二种图解覆盖面真缺** | 可用：`change.prepare→approve→apply`（含 `affected_ranges`/`affected_consumers`/`locks_checked`/`rights_digest`/`native_plan_sha256`、不可变影响事实）、`SelectionCoordinator` 的定位身份、`HistoryService` 的恢复、`DeliveryManifest` 的“旧交付不变”对照。缺：`PrepareChange` 无载荷（无法表达“改这个镜头的这个参数”）、影响范围不按镜头换算、App 只有文本请求、**唯一受控可见参数只覆盖 1 种 recipe** |
| **章节评论与反馈锚点** | **几乎全部真缺；只有身份与审片入口可用** | 可用：`project_id`/`snapshot_id`/`clip_id`/帧区间/`shot_id`/`scene_id`/`paragraph_id` 这些定位身份，以及 `review.read`/`review.decide`/`CreativeReviewPanel` 入口。缺：**没有任何评论/反馈实体**（`grep -rn "feedback" src/ -i` 命中 0）、没有锚点解析器、没有 orphan/stale 判定、`ReviewDecision` 无自由文本载荷；且 `chapter_id` 在生产代码里**无人填非 null**（唯一生产发布者写死 null），所以“章节重排后锚点仍可解析”连被锚定的章节对象都不存在 |

---

## 5. 派工顺序建议（供 Codex/MAIN 排期，本报告不自行开工）

1. **MAIN 合同批（先行，两条实施切片都依赖）**：`src/contracts/agent-driven-types.ts`（override 请求 / StyleProfile 引用）、`src/contracts/**` 新 DTO 文件的落位、`contracts/agent-workbench-ui-v1.registry.json` 的 operation_allowlist、冻结 schema 与 validators 产物的哈希耦合（改 schema 必须同步重生成 `src/contracts/native-workbench-validators.mjs`，否则 build 门红）。
2. **可立刻并行、互不冲突的实施切片**（文件集见各条“冲突检查”）：D-02-A、D-02-B、D-04-A、D-04-B、D-05-A、D-05-B、D-06-A、D-06-B、D-07-A、D-07-B、D-08-A、D-08-B、D-03-A、D-03-B、D-01-A、D-01-B。
3. **必须先有裁定才能动的**：D-02 的“第二种 recipe 选哪个”（MAIN 语义裁定）、D-07 的“38 条 blocked 里哪些进 NL-013、哪些由用户批准缩范围”（用户级）、D-04 的“可执行 override 进哪个 op”（合同裁定）。
4. **共享接线点（不能并发写）**：`src/app/observation/index.ts` 的导出行、`src/app/m5/M5Panel.tsx` 的挂载行、`src/host/agent-driven/creation-application.ts` 的路由行 ⇒ 各自只允许一条切片动，其余切片只交付新文件 + 一份“接线清单”。

---

## 6. 本轮明确**没有**做的事（NOT_RUN / 边界）

1. **未改任何生产代码、测试或合同**（开票时工作树 dirty 299 处、交还时 300 处，差 1 处为其它 lane 新增的文件；`git status --porcelain | grep -i 'nl-013'` 命中 0 ⇒ 本票未向工作树写入任何文件；未 reset/stash/提交/push）。本轮**唯一新增的文件**是 canonical 仓里的本报告（`docs/execution/nl-013-style-and-finishing/NL013_GAP_AND_REUSE_MATRIX.md`，新文件，未覆盖任何既有文件）。
2. **未启动任何测试**（未跑 vitest / tsc / 任何 suite）——本票是只读核查。
3. **未合成任何媒体**（未渲染、未出图、未出片）；§3 只引用现存产物。
4. **未参考作者推断风格**：所有风格相关陈述均为“记录事实”（填充色、图层、文本、既有回执原文），不含任何“应该是什么样”的推断。
5. **未给任何阶段签 PASS，也未自签独立外审**：本报告是**差异与复用矩阵**，不是验收结论；NL-013 计划状态仍为 `DEFERRED_NOT_PASSED`，`human_trial` 仍归 NL-014。
6. **未覆盖的核查面**（如实记录）：
   - `src/host/agent-driven/created-native-workspace.ts`（1310 行）与 `created-native-observation.ts` 只做了接口级核查（`native.reopen` → `#openNative`），**未逐段核对原生工程的重开定位细节**。
   - `src/host/m5/native-effective-sidecars.ts`（原生 sidecar 生效面）只确认它**不含**用户反馈语义（其 `comment` 是 markdown 注释节点），**未核查其时间轴副作用是否会影响 §3 的对照位置**。
   - 未核查 `openfilm-engine-adapter.ts` 之外的其它 adapter（`hypit`、`openmontage`）是否有可复用的节奏/图解参数——`grep -rn "rhythm" src/` 命中 0 已覆盖全局命名，但**未逐个核对 provider 私有参数**。
   - 未核查 NL-012 的 58 条登记资产与本票两个对照位置的关系（对照位置只用了分镜产物，未用素材）。
7. **证据文件 SHA256（磁盘实测）**：
   - canonical：`nl-007-personal-v1/runtime/actual-storyboard-artifact.json` = `fc83b0d100179492ac3b849d2034ae478420859f2e8a578b73db2987aeac0fe4`
   - canonical：`nl-004-compat/storyboard-production-candidate.json` = `23fc03ad1cb731030b4f1f6bf5b5103271d5457ec16a484ba86dc26455530c65`
   - canonical：`nl-005 …/human-review-receipt.json` = `cb5116f8056193df3373a99981940116f134ef940a2ed23ac17fe76ab785bbb7`
   - canonical：`nl-008-workflow-reuse/HUMAN_REVIEW_RECEIPT.json` = `54b191491607cf4212c949200a05e4c98e756073ea3f48a3e960487b006d614d`
   - 工作树：`workflow-route-storyboard.ts` = `ef9ce294502bf758da001538e8c90a7e7795d82f8aa25289c850a301d7c9c3dd`；`workflow-template-store.ts` = `834b06dd83b87b7628d3b5fc0d29c2fef3880e0616c6f4fac6c7ffbd9af3b00d`；`workflow-route-contract.ts` = `33dea89e61625f021a019202c1632c979760a6bf74ecfbb76c016cd7e81ad17c`；`native-mutation-registry.ts` = `7b75ecbe817c009ad8ac7fa99ccd2a17d27b05368cff2b53664b8c3593b0c0b7`；`agent-driven-types.ts` = `f08b06f2b95824d0c99c31b379bfb928adb7cb48908ddbb5c76df966d26bdec6`；`SelectionCoordinator.ts` = `616c9074ebc0af807bcd1f013adf2478a2328e9cd973101a7da9b48908123dc0`；`ClipEditRequestPanel.tsx` = `79ebe0881c3dde3cc96259e1f680cf352ffb67acd5f24c0ace01b8b52125815e`；`WorkflowRoutePanel.tsx` = `df29d8eddc36c210e0e7014fc429c42fb0686090a362a83e57587df67c8848e4`；`history-service.ts` = `55238f929cf4ddf64589c59e5e8a2ec4de0ce1771a844d68b1304d659ee40044`；`history-command-translator.ts` = `f93a5e0e75d90aa9c67891cf7b3993bdc0e22b901e971d2fa2c3e7c38d7c6eee`；`delivery/manifest.ts` = `febde5178245aab3d6146fae8793c17aa9c2c0155aa896c418e8c89f5ae1856d`。
