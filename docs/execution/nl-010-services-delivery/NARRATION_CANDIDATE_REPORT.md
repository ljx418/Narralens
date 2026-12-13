# NL-010 · 项目内生成旁白候选（workbench.v1 / narration.candidate.prepare）

- ticket: `task_f0c7597e1165` / dispatch `ctx_c7551e265191` / terminal `term_1f6afb48e6f63f47430187f0c90b5fc8`
- worktree: `/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`
- HEAD at delivery: `fe665c32c491d2acc526fa4f05d334e58e436841`（未提交改动保留在工作树，未 push、未动 main、未 stash）

## 1. 做了什么

在工程创建后、Run 输入闭包冻结前，用**现有** Gateway 工作台 RPC（`POST /narralens/api/ui/call`，surface `workbench.v1`）接入一个旁白候选操作。没有新增 HTTP 路由、没有新增 Job kind、没有新增数据库、没有改 `agent.v1` 冻结合同、没有塞进 `assemble_draft`。

| 文件 | 动作 | 行数 | sha256 |
|---|---|---|---|
| `src/host/media/narration-candidate.ts` | 新增 | 267 | `1ab546f31645b947aa1155119b9afbf45cb1429a658d5b2f11a32b81c443a8e4` |
| `src/host/media/narration-provider.ts` | 增补错误码 | 211 | `061827f6b3b202b4d0b9c110516250ec133ee046213f9c1fe3c0f33eb1f23f0a` |
| `src/host/agent-driven/creation-application.ts` | 限定接线 + 启动选项 | 563 | `7776e4d878c433d80920cc7c69e6457b5e803a1787df2559ee13bd98bc3afc77` |
| `src/app/agent-workbench-client.ts` | 客户端方法与严格响应校验 | 1064 | `7fc14cf276be545d272b28680069c584d1211d6e893647509a3bf689f3adccfd` |
| `contracts/agent-workbench-ui-v1.registry.json` | 追加 allowlist/availability/文档块 | 143 | `4ddfff3a834a729b5fad00daa36816213cd31389d70e5a2c773c7709f8618575` |
| `tests/agent-driven/integration/narration-candidate-gateway.test.ts` | 新增聚焦测试 | 328 | `cae910b9cda3d28091609471490de6b8d8f331518a586b8342f5c95dbdcc674b` |

### 行为要点

- **输入精确为 `{work_unit_id, text}`**：键集排序后不等于 `text,work_unit_id` 一律 `INVALID_REQUEST`（400）；project 与 principal 只来自可信 UI 委托。
- **顺序**：先 `principal.channel==='trusted_ui'`（否则 `ORIGIN_REJECTED`），再 `CreativeProjectAuthority.assertOwner`（否则 404 `NOT_FOUND`），再检查 Host 启动配置（未配置 503 `CAPABILITY_UNAVAILABLE`），**之后**才建 attempt 目录、读 provider。
- **配置只来自 Host 启动选项** `CreationApplicationOptions.narration`（`baseUrl` / `voiceId` / `authorizationPurpose` / `modelRevision` / 可选 `attemptRoot` / `waitBudgetMs` / `pollIntervalMs`），默认关闭；请求里不接受任何路径、服务地址或声档。
- **账本**：`NarrationSubmissionLedgerStore` 绑定 `project_id + work_unit_id`，重放用相同键。
- **文本大小**：1–6000 字符且 ≤24000 字节，在任何文件/ provider 读取之前拒绝。
- **输出只有**：`format` / `project_id` / `work_unit_id` / `state` / `request_sha256` / `replayed_submission` / `human_voice_quality_accepted` / `candidate{relative_path,sha256,bytes,duration_seconds,kind,recording_origin}` / `next_action`。无本机绝对路径、无参考样本、无 token、无上游原始错误文本（公开消息由 Host 自己的固定文案给出）。
- **结果不明**：`NARRATION_SUBMISSION_OUTCOME_UNKNOWN` → 既有 `PROVIDER_RESULT_UNKNOWN`（428），**不重发**；**未完成**：有界轮询到 `waitBudgetMs` 后返回 `state:'pending'` + `next_action:'resume_same_work_unit'`，沿用原键恢复，不拉长全局超时。
- **发布**：只有 receipt 已确认且再次自证的 WAV 才发布；私有 attempt 留在 Host 劳作目录（`createdRoot + '-narration-attempts'`，不在 sourceRoot 内）；终名 `narralens-narration-candidates/narration-<sha256>.wav`，先写隐藏临时名 `.publish-<uuid>`（0600 + `sync`）再 `link` 原子落位；**EEXIST 时只证明既有字节摘要并返回同一相对路径，绝不重写**；同目录下不同内容占用该名则拒绝。
- **不自动改 brief、不自动采用**：不登记素材、不动分镜/输入闭包。

## 2. 实测

命令 1：
```
npx vitest run --config vitest.config.ts --maxWorkers=1 \
  tests/agent-driven/integration/narration-candidate-gateway.test.ts
```
结果：**exit 0**，`Test Files 1 passed (1)`，`Tests 4 passed (4)`，42.45 s。

命令 2：`npx tsc --noEmit` → **exit 0**。

命令 3（回归）：
```
npx vitest run --config vitest.config.ts --maxWorkers=1 \
  tests/agent-driven/media/draqiva-narration.test.ts \
  tests/agent-driven/media/narration-ledger.test.ts \
  tests/agent-driven/media/narration-adapter-ledger.test.ts \
  tests/agent-driven/integration/local-assets-transport.test.ts
```
结果：**exit 0**，`Test Files 4 passed (4)`，`Tests 31 passed (31)`，80.75 s。

### fixture 证明了什么（真实 Gateway 路径）

夹具：临时 SQLite + 临时 `sourceRoot`/`storageRoot`；driver intake → 可信 UI 确认 → `project.create` → 轮询 Job → `native-open` → `/narralens/session/exchange` → 独立 UI cookie + `grant.ui.csrf` → `POST /narralens/api/ui/call`。provider 是 loopback `node:http` 协议 fixture（`/health`、`/health/comfyui`、`/api/v1/voices/:id`、`POST /api/v1/voiceover/generate`、`GET /api/v1/tasks/:id`、`/result`、`/audio`），音频是本文件构造的 synthetic PCM WAV（16 kHz / 单声道 / 16-bit / 1600 帧）。**没有起停共享服务、没有真实声档、没有下载模型、没有跑渲染。**

1. **归属检查**（✓）：另一 principal 拿不到本工程的 delegate（`native-open` 非 200）；在会话存活期间把 `cp_a0_bootstrap_command.principal_id` 改走后再调用 → **404 `NOT_FOUND`**，provider **0 次 POST**，sourceRoot 目录为空（未发布任何候选）。同一情形下 `local-source-files.read` 也变为 404。
2. **配置未启用**（✓）：Host 不带 `narration` 选项构建 → **503 `CAPABILITY_UNAVAILABLE`**，provider 0 次 POST，`local-source-files.read` 返回 `items: []`。
3. **候选成功可被现有素材入口枚举**（✓）：200 + `state:'ready'`、`replayed_submission:false`、`human_voice_quality_accepted:false`、`next_action:'confirm_import'`、`recording_origin:'synthetic'`、`relative_path` 形如 `narralens-narration-candidates/narration-<64hex>.wav`、sha256/bytes 与 fixture 音频一致；随后 `local-assets.v1/local-source-files.read` 枚举到**唯一**一项（`display_name` 为该文件名、`kind:'audio'`、`bytes` 相符、`candidate_id` 为 `cand_<56hex>`）；`asset-inventory.read` 仍为 `[]`；`revisions.activeCommit(projectId)` 前后相等（brief 未改）。
4. **同键重放**（✓）：同键同文 → 200、`replayed_submission:true`、同一 `relative_path`/`sha256`/`request_sha256`、provider 仍 **1 次 POST**、已发布文件的 `ino/mtimeNs/ctimeNs/size` 逐项不变（未改写字节）。
5. **冲突**（✓）：同键不同文 → **409 `IDEMPOTENCY_CONFLICT`**，provider 仍 1 次 POST。
6. **严格输入**（✓）：缺 `text`、缺 `work_unit_id`、多字段（`voice_id`）、`null`、数组、`work_unit_id` 非字符串、空文本 → 全部 400；provider POST 数不变。注册表未命名的 `narration.candidate.adopt` 在 Gateway 就被 400 拒绝。
7. **未完成 → 待继续 → 原键恢复**（✓）：任务一直 `RUNNING` → 200 `state:'pending'`、`candidate:null`、`replayed_submission:null`、`next_action:'resume_same_work_unit'`、`request_sha256` 为适配器实际存下的 `request.json` 摘要；期间 sourceRoot 无任何发布；随后服务转 `COMPLETED` 用**同一 work unit** 再调 → `state:'ready'`、`replayed_submission:true`、同一 `request_sha256`，provider 仍 **1 次 POST**。
8. **响应卫生**（✓）：序列化后的响应不含 sourceRoot、attemptRoot、`/tmp/`、`reference_sha256`、`token`、旁白文本、参考文本。

## 3. sourceRoot 约束与 RPC 响应模型（brief 要求先反馈的冲突）

- **sourceRoot 约束：无需调整。** 候选落在 `<sourceRoot>/narralens-narration-candidates/`（目录名不以 `.` 开头、深度 ≤ 4、扩展名 `.wav` 在既有媒体白名单内），因此 `LocalAssetRegistry.listSourceFiles` 的既有规则直接枚举得到；临时文件用 `.publish-<uuid>`（点前缀 + 非媒体扩展名）保证不被枚举。没有改动任何全局约束。
- **RPC 响应模型：不存在冻结的响应模型冲突，但也确实没有既有模型可沿用。** `workbench.v1` 的既有操作里没有同类"候选"响应，因此本票在模块与客户端里**自行定义并严格校验**了 `narralens.narration-candidate@1`（服务端构造、客户端按精确键集/类型/路径安全性逐项校验，不符即 `INVALID_NARRATION_CANDIDATE`）。它只登记在 `contracts/agent-workbench-ui-v1.registry.json` 的新增文档块里，**没有进入 `agent.v1` 冻结合同**，Gateway 别名计数仍为 2。
- **Gateway 请求体上限**：现有 `readJsonBody` 上限 65 536 字节；6000 字符 / 24 000 字节的旁白上限远低于它，无需改动全局上限。
- **契约计数**：Host 路由数、Job kind 集合（`JOB_KINDS_V2`）、`TaskPrepare.kind` 均未变化；`contracts/agent-driven-a.registry.json` 未改。

## 4. NOT_RUN / 未覆盖

- **NOT_RUN**：真实 Draqiva / ComfyUI 服务、真实声档、真实模型、任何渲染或 GPU 路径（全票只跑 L1：临时 SQLite + loopback fixture + synthetic PCM）。
- **NOT_RUN**：`agent-workbench-client.ts` 的 `prepareNarrationCandidate` 客户端方法**没有**跑端到端浏览器/UI 测试；它只经 `tsc --noEmit` 静态验证。客户端的严格校验未实跑。
- **NOT_RUN**：Skill 指引、正式服务验收（按 brief 由 MAIN 收口）。
- **未覆盖**：`PROVIDER_RESULT_UNKNOWN`（428）路径没有端到端用例（只做了映射表与单元级 `narrationCandidateRefusal` 分支）；`HOST_RESOURCE_EXHAUSTED`（账本忙）同样未跑；声档未授权 / purpose 不匹配 / 模型版本不符 / 音频摘要不符在**本票**未跑端到端（适配器层已有既有用例）。
- **未覆盖**：同一 work unit 在"未完成"之后被**不同文本**占用的组合（现有冲突用例走的是已结算键）。

## 5. 留给 MAIN 的 OPEN

1. `narration.candidate.prepare` 目前**只在 `CreationApplication` 限定接线**里，没有进入能力清单 / MCP 工具列表；是否对外可见由 MAIN 决定。
2. 启动配置项 `CreationApplicationOptions.narration` 只有 Host 启动配置这一条来源；**默认关闭**已实现，但是否要在正式 Host 入口（`src/host/server.ts` 的装配处）接上环境变量/配置文件读取，本票未做（brief 限定"启动选项"）。
3. 候选的 `recording_origin:'synthetic'` 与 `human_voice_quality_accepted:false` 是候选响应里的**声明**；走既有 `local-assets.import` 确认导入时，仍需操作者提供 `attestation_ref` 等既有必填项——是否要为 synthetic 候选提供一条受控的 attestation 入口，属 MAIN 的收口范围。
4. 报告与 `worker_done` 由实现者发出，**不构成独立外审或全阶段 PASS**。
