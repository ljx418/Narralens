# NL‑010 · 串联旁白适配与真实持久层 + 生产接线代码地图

工作树 `Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`（fe665c3）。用户与其它窗口的 dirty 工作原样保留；未 reset / stash / commit / push，未改 main。

本轮范围（按票）：把 `synthesizeDraqivaNarration` 直接接到**生产** `NarrationSubmissionLedgerStore`（真 `RevisionStore` + 真 SQLite 文件）并用 loopback HTTP fixture 实测；发现真缺陷则只修本票已有的旁白文件并补回归；另给 MAIN 一份现有生产接线代码地图。

未拓宽冻结合同、未改共享生产源码（除下表 1 个旁白文件）、未起停共享服务、未用真实声档、未做任何真实配音或渲染、未修改已交付测试。**本票不声明 Host 已使用适配器**，接线仍属 MAIN。

---

## 1. 本轮改动与交付文件（磁盘实测）

| 文件 | 行数 | sha256 | 本轮状态 |
|---|---|---|---|
| `src/host/media/draqiva-narration.ts` | 512 | `05212b2dace384d1c45f11af2d5d5aaf5339ee29952035c867f13a94f128e7bc` | **修订**（缺陷修复，见 §4） |
| `tests/agent-driven/media/narration-adapter-ledger.test.ts` | 273 | `fa11b2031ae32106516dab211f2f10a99a98a34e80c37115f88fd25c6500f762` | **新增**（组合测试） |
| `src/host/media/narration-ledger.ts` | 221 | `5a87d61c687178981d1f33d002dd1d6db921391aeb0f1198916b8f9e753be4bf` | 未改动（上一轮交付） |
| `src/host/media/narration-provider.ts` | 210 | `375e75253b2d38ec01a02ab61373db24c8b8bfb2ee31378cc7e2d27060f4941d` | 未改动（上一轮交付） |
| `tests/agent-driven/media/draqiva-narration.test.ts` | 523 | `2d70bdef0c1ed40c4bd2f24101a793eb0f04204b77204cea3642b853384c2215` | 未改动（已交付测试） |
| `tests/agent-driven/media/narration-ledger.test.ts` | 235 | `33dbea2c2b2726b3ca995f1dd000ab6cb072ea91198e3f36bf8b1375910976ef` | 未改动（已交付测试） |

本报告：`/mnt/c/workspace/videoworkline/Narralens/docs/execution/nl-010-services-delivery/NARRATION_WIRING_REPORT.md`（与上一轮 `NARRATION_LEDGER_REPORT.md` 同目录）。

---

## 2. 组合测试做了什么（`narration-adapter-ledger.test.ts`，3 条全绿）

一条用例里同时在场的真东西：`RevisionStore` 打开临时目录下的真实 `state.sqlite`；`NarrationSubmissionLedgerStore({revisions, project_id:'project-alpha'})`；`synthesizeDraqivaNarration`；一个 `node:http` loopback fixture，按相邻 Draqiva 实现读到的路由作答（`/health`、`/health/comfyui`、`/api/v1/voices/{id}`、`POST /api/v1/voiceover/generate`、`GET /api/v1/tasks/{id}[/result|/audio]`）；音频是本文件自己构造的合成 PCM WAV。**没有启动/停止任何共享服务，没有真实声档，没有真实生成。**

1. **首次提交 → 关闭全部连接 → 重开同一 SQLite 文件**：断言 `posts.length === 1`（无第二个 POST）、`replayed_submission === true`、`task_id` / `prompt_id` / `request_sha256` 与首次完全相同、`sha256` / `bytes` 相同、磁盘上第二次产出的字节摘要等于 `sha256(state.audio)`；并断言库里正好两行（`agent.v1:narration.submission.intent` / `...receipt`），键都是 `narration-unit-1`，且**不含旁白正文**。
2. **回归（针对 §4 缺陷）**：结算并重开后，让被重放任务的记录报出另一个 `voice_id`，再报出另一个 `workflow_sha256` → 两次都是 `NARRATION_TASK_ATTRIBUTION_MISMATCH`；`posts.length` 仍为 1，两个 attempt 目录都没有写出 `narration.wav`。
3. **对端收后断线**：fixture 在读完整个 POST body 后 `socket.destroy()`（对端已收到，什么都不回）。首次调用 → `NARRATION_SUBMISSION_OUTCOME_UNKNOWN`，恰好 1 次 POST、库里 1 行意图；关闭并重开后第二次调用 → 仍 `NARRATION_SUBMISSION_OUTCOME_UNKNOWN`，**仍是 1 次 POST**，公开消息含 `inspect the service`。

---

## 3. 两种实测结果对应的操作者动作

| 结果 | 实测事实 | 操作者动作 |
|---|---|---|
| **已结算后重开（replay）** | 关闭重开后再调用同一 `work_unit_id`：POST 仍为 1、复用同一 `task_id`/`prompt_id`、同一 PCM 摘要与字节、`replayed_submission:true` | **无需任何重发动作**，沿用同一工作单元继续即可。同一工作单元可安全重复调用（幂等）；只有旁白正文或声音/工作流绑定**确实**改变时才换新的 `work_unit_id`，否则台账给 `conflict`（`NARRATION_SUBMISSION_KEY_CONFLICT`）。 |
| **对端收后断线（结果未知）** | 首次与重开后**都**是 `NARRATION_SUBMISSION_OUTCOME_UNKNOWN`，POST 总数恒为 1，意图行存活 | **禁止重发、禁止自动重试**。操作者去查 Draqiva 服务/任务列表确认这次提交到底有没有被受理：①若已被受理，由知道受理任务的一方调用 `ledger.recordReceipt(receipt)`（只要求与领取的 `request_sha256` 一致，且**永不覆盖**已有结果，`narration-ledger.ts:181-205`），该工作单元随即变为可重放的 replay；②若确认上游没有受理，也**不会**由台账自动放行——必须由人显式开一个新的 `work_unit_id`（新旁白工作），是否允许属 MAIN 策略。 |

---

## 4. 发现并修复的真缺陷（恢复路径的归属核对）

**缺陷**：轮询循环只核对 `task_id` 与 `prompt_id`。在**重放/恢复路径**上，如果上游任务记录里带的是另一个 `voice_id` / `workflow_version` / `workflow_sha256` / `model_revision`，旧实现会静默接受，并把该任务的结果当作「本次领取绑定」的产物返回——即把别人的任务算作本工作单元的结果。上游 `tasks.py` 把声音与工作流绑定写进任务记录（`task_id, prompt_id, voice_id, **workflow.version, status, ...`），所以这个核对是可做的、也是必须做的。

**修复**（`draqiva-narration.ts`，本轮唯一生产改动）：
- `:341` 新增 `let bound: NarrationSubmissionIntent = intent;`，`:368` 在 replay 分支 `bound = claim.intent;` —— 后续核对一律以**实际领取到的绑定**为准（claimed 与 replay 两条路径都覆盖）。
- `:418-426` 轮询里新增 `foreign(field, expected)` 判据：任务记录中出现与绑定不同的 `voice_id` / `workflow_version` / `workflow_sha256` / `model_revision` 即 `NARRATION_TASK_ATTRIBUTION_MISMATCH`（与已有的「声档不一致」「结果不属于本提交」同一受控码，不新增错误码）。

**证据**：临时把新判据改弱（`|| false && foreign(...)`）后重跑，第 2 条回归用例失败（`expected a controlled refusal`）；恢复修复后三条全绿。改弱字节未留在磁盘，当前 sha256 即修复版。

---

## 5. 给 MAIN 的现有生产接线代码地图（只读核对，锚点为本工作树当前字节）

### 5.1 旁白现在何时产生 / 项目何时存在

- **旁白现在只在 Host 之外产生**：`tools/personal-media.ts:27-30` 的 `narrate` → `preparePersonalNarration`（`src/host/media/personal-narration.ts`）→ 逐段 `synthesizeLocalNarration`（`src/host/media/local-narration.ts:21`，Windows SAPI，收据 `provider:'windows-sapi'`、`audible:false`）。该 CLI 文件头自述为「source-only preparation… No Host DB, UI credentials, project commit」。**结论：项目内目前没有任何旁白产生点**，本票的适配器与台账都仍是私有候选、未接线。
- **项目只在 `project.create` 之后存在**：`src/host/projects/project-creation-store.ts:105` `reserve()`，幂等键来自 `request.meta.idempotency_key`、落在既有 `bootstrap_command` 行（`:112`、`:127`），摘要不符即 `IDEMPOTENCY_CONFLICT`；同时铸造 `project_<token>` / `create_<token>` / `job_<token>` / `txn_<token>`。旁白要进项目，必须晚于这一步（台账构造需要 `project_id` 与已开的 `RevisionStore`）。

### 5.2 可原样复用的发布 / 素材导入路径

- **素材导入：可原样复用 `LocalAssetRegistry`**（`src/host/agent-driven/local-asset-registry.ts`，`OP = 'agent.v1:local-asset.import'` `:69`）。它接受 `kind:'audio' | 'video'`（`:273`）、音频要求 `recording_origin ∈ {human_recording, synthetic, unknown}`（`:305`）、`source.kind ∈ {owned, generated, licensed, derived}`（`:284`）；前置是 `revisions.activeCommit(project_id)` 与 `creation.sourceFact(...)`（`:426-432`）；用 `probeLocalMedia` 校验（`:434`）；先链 blob，再在 `revisions.atomic` 里插入 + `#commands.record(...)`（`:470`）+ outbox `asset.local.registered`（`:473`）；读取用 `resolve`（`:712`）。**Draqiva 产出的 WAV 正好落在 `kind:'audio'` + `recording_origin:'synthetic'` + `source.kind:'generated'`，无需改它。** HTTP 面在 `local-asset-http.ts:34-36`（`/api/ui/v1/projects/<id>/local-assets` 等）。
- **发布：旁白不需要走发布路径**。`CreatedSourcePublisher.publish()`（`created-source-publisher.ts:374`）发布的是 source root（`engine:'openfilm'`、`prepared`/`published` 日志阶段）；旁白以 **local asset id** 形式存在即可。
- **不可原样复用**：`AssetImportService.importRequest`（`src/host/assets/asset-import-service.ts:45`）是 HTTP 上传形状，且硬编码 `media_type:'video/mp4'`、`kind:'video'`、`project_path: media/<sha>/source.mp4`。

### 5.3 可承接持久执行的既有 Job / 受控边界

- `CreatedTaskStore`（`src/host/agent-driven/created-task-store.ts`）`OPERATION='agent.v1:task.prepare'`（`:21`），`created_task_input` DDL（`:67`）带 `UNIQUE(project_id, run_id, plan_version, step_id, execution_attempt)`（`:73`）与不可变触发器（`:80-81`），`:76` 的 `job` 行由既有 `PersistentJobStore`（`src/host/server.ts:419` 附近构造）承接；执行由 `created-media-processor.ts:8-9` 按 kind 分派（`assemble_draft` → draft，其余 → render）。
- **冻结边界（不可自行拓宽）**：`TaskPrepare.kind` 是闭集 `"assemble_draft" | "render_snapshot"`（`src/contracts/agent-driven-types.ts:27`）；`JOB_KINDS_V2` 只有 `proposal_comparison / render / snapshot_publish / materialize`（`src/host/projects/job-kind-migration.ts:53`）；`job-defaults.ts` 明确「provider 驱动的作业不得自动重试，上限为 1」——与本台账「永不二次 POST」的语义天然一致。**因此旁白不能作为新的 task kind / job kind 出现**，只能作为既有 kind 内部的一个步骤，或作为项目内的一次受控调用。
- **旁白如何被消费（已存在、不用改）**：`MaterialStrategy.narration_asset_id`（`agent-driven-types.ts:47`）与 `ShortFilmBrief.narration_asset_id` / `local_asset_ids`（`:5`）；`CreatedDraftProcessor.#resolveAssets(task, brief, storyboard, narrationId = brief.narration_asset_id)`（`created-draft-processor.ts:95`）要求该 id ∈ `brief.local_asset_ids` 并经 `this.assets.resolve(...)` 解析；`native-plan-builder.ts:105` 是 `narration_policy: "preserve"`；`personal-outline-plan.ts` 已编译 `narration_asset_id` 与 `narration_segments`（`text_sha256`、`duration_frames`）。
- **错误映射建议（供 MAIN 定）**：`NARRATION_SUBMISSION_OUTCOME_UNKNOWN` → 线上 `PROVIDER_RESULT_UNKNOWN`（`agent-driven-types.ts:43` 已有该码）；领取 `conflict` / `NARRATION_SUBMISSION_KEY_CONFLICT` → `IDEMPOTENCY_CONFLICT`；`NARRATION_LEDGER_BUSY` → 可重试的 `HOST_RESOURCE_EXHAUSTED`/503（**但不得据此重发提交**）。注册表 `contracts/agent-driven-a.registry.json` 的 31 条路由目前全部 `production:"NOT_IMPLEMENTED"`，**没有旁白路由**，本票未加。

### 5.4 具体调用顺序（建议，未实现）

1. 项目已由 `project.create` 建好（`ProjectCreationStore.reserve`），Host 已持有 `this.revisions`（`src/host/server.ts:419`；`src/host/start.ts:8` 默认 `var/narralens.sqlite`）。
2. 从既有 Job 身份派生**稳定** `work_unit_id`（如 `narration:<job_id>:<step_id>`；必须匹配 `narration-ledger.ts:35` 的 `/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/`）——**不得**用 attempt 次数、随机值或时间戳。
3. `new NarrationSubmissionLedgerStore({ revisions: this.revisions, project_id })`（不新建库/表；`:memory:` 会被拒）。
4. `synthesizeDraqivaNarration({ config, ledger, work_unit_id, text, attempt_root, poll_interval_ms, deadline_ms, signal })`：适配器内部顺序为 健康 → ComfyUI 绑定 → 声档与用途精确匹配 → **领取** → POST → 轮询（含 §4 归属核对）→ 下载 → `probePcmWav` → 收据；产物只写私有 attempt 目录（0700）。
5. 用 `LocalAssetRegistry` 以 `kind:'audio'`、`recording_origin:'synthetic'`、`source.kind:'generated'`、`sha256 = receipt.sha256` 登记该 WAV → 得到 `asset_id`。
6. 把 `asset_id` 写进 `brief.local_asset_ids` 与 `brief.narration_asset_id`，既有 `CreatedDraftProcessor.#resolveAssets` 原样消费。
7. 拒绝时按 §5.3 映射；`NARRATION_SUBMISSION_OUTCOME_UNKNOWN` **不重试同一工作单元**，按 §3 走人工确认。

### 5.5 生产接线所需最小文件清单

| 文件 | 作用 | 状态 |
|---|---|---|
| `src/host/media/narration-provider.ts` | 端口与共享契约 | 已存在（候选） |
| `src/host/media/narration-ledger.ts` | 持久台账（既有表、两条 kind） | 已存在（候选） |
| `src/host/media/draqiva-narration.ts` | 适配器 | 已存在（候选，本轮修一处） |
| `src/host/media/narration-asset-registration.ts`（建议新增，薄层） | 收据 → `LocalAssetRegistry.register` 调用 | **未创建** |
| 既有调用点之一：`src/host/agent-driven/created-draft-processor.ts` 或 `created-media-processor.ts` 内的既有 kind 步骤 | 触发旁白并写入 `brief.narration_asset_id` | **未改**（kind 冻结，取舍属 MAIN） |
| 旁白配置来源（`base_url` / `voice_id` / `authorization_purpose` / `model_revision`） | 目前生产中不存在 | **未创建**，MAIN 定 |

不需要改合同或注册表——**除非** MAIN 决定要一条 agent.v1 旁白路由（那是拓宽冻结合同，本票未做）。

---

## 6. 实测命令与退出码

| 命令 | 退出码 | 结果 |
|---|---|---|
| `npx vitest run --config vitest.config.ts --maxWorkers=1 tests/agent-driven/media/narration-adapter-ledger.test.ts tests/agent-driven/media/draqiva-narration.test.ts tests/agent-driven/media/narration-ledger.test.ts` | **0** | 3 files / **27 tests 全绿**（组合 3 + 适配层 16 + 台账 8），25.26s |
| `npx tsc --noEmit`（全项目） | **0** | 无类型错误（上一轮记录的 `delivery-card-handoff.test.tsx(74,64) TS2540` 本轮未复现，成因未查、未修） |
| 改弱 §4 判据后的验证运行（临时字节，未保留） | 1 | 组合第 2 条用例失败 `expected a controlled refusal` ⇒ 回归确实咬住缺陷 |

---

## 7. 未验证项（NOT_RUN）

- **真实 Draqiva / CosyVoice3 生成：NOT_RUN**（本票禁止；未启动共享服务、未用真实声档、未渲染）。
- **Host 接线：未做**（本票不声明 Host 已使用适配器；§5 只是只读代码地图）。
- **相邻回归（上一轮的 `personal-media-cli` / `personal-download` / `download` / `media-process-policy` / `personal-outline-plan` 共 5 files / 30 tests）：本轮 NOT_RUN**（本票限制 Vitest 文件清单；上一轮 exit 0）。
- **整目录 `tests/agent-driven/media`：NOT_RUN**（上一轮 600s 未结束后主动中止，本轮仍按票限制清单，不重跑、不猜测挂起用例）。
- 上游行为漂移未探测（结论基于阅读相邻 Draqiva 仓库当前字节，`openapi.json` 标注 `0.2.0`）。
- 未做独立外审，未自签任何阶段 PASS；真实服务验收仅 MAIN 可签。
- 本轮**未遇 429**。

## 8. OPEN / 需 MAIN 裁决

1. `work_unit_id` 的具体派生式（建议 `narration:<job_id>:<step_id>`），以及是否允许人工在「确认上游未受理」后开新工作单元。
2. 旁白步骤挂在哪个既有 kind 内（`assemble_draft` 之前/内部），因 `TaskPrepare.kind` 与 `JOB_KINDS_V2` 均冻结。
3. 旁白配置来源与凭据边界（目前生产无此配置）。
4. 是否需要 agent.v1 旁白路由（= 拓宽冻结合同）。
5. §5.3 的错误映射（尤其 `PROVIDER_RESULT_UNKNOWN` 是否 `retryable:false`）。
