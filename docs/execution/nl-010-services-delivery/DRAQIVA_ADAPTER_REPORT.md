# NL‑010 · Draqiva 旁白适配层与本机测试报告

工作树 `Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`（fe665c3）。用户 dirty 工作原样保留，未 reset / stash / 提交 / push。
本轮**只做适配层**：新增三个文件（两个源码 + 一个测试），未改任何生产源码、合同、注册表或 Skill，未启动/停止共享 Draqiva / ComfyUI / 生产 Host，未做真实生成，未使用本人声档，未下载模型，未渲染长片。

---

## 1. 交付文件（全部为本轮新增，untracked）

| 文件 | 行数 | sha256 |
|---|---|---|
| `src/host/media/narration-provider.ts` | 186 | `c1bd677168205e3941cd6178fb532d2acfc8ffb2bee1a529f07fa471dc35b167` |
| `src/host/media/draqiva-narration.ts` | 475 | `8a6c3dc44f49b2e4f6df9b2aaf3b67953cd902789278cb11a7d621461eac4b30` |
| `tests/agent-driven/media/draqiva-narration.test.ts` | 430 | `0fcbf8c43e5ba9ecf0a8704fd4d9de9bce8c48d9a1544cbccdcd158068b9eaf8` |

`narration-provider.ts` 是端口与共用合同（受控错误码、提交意图/收据、持久台账端口、PCM WAV 事实读取）；`draqiva-narration.ts` 是 Draqiva 适配。未新增其它文件——现有媒体约定（`attempt_root` + `flag:'wx'` 不可覆盖、`sha256` 收据）已足够，故没有另建工具模块。

---

## 2. 读到的服务实现（核实依据）

相邻仓库 `/mnt/c/workspace/videoworkline/Draqiva`：

| 事实 | 来源 |
|---|---|
| `GET /health` → `{"status":"ok","service":"draqiva"}` | `app/api.py:46-48` |
| `GET /health/comfyui` → `{"status":"ok","version":…,"workflow_version":…,"workflow_sha256":…,"model_revision":…}`；后端不可用时抛 `Failure` → `{"error":{"code","message"}}` | `app/api.py:51-53`、`app/comfyui.py:78-85`、`app/api.py:35-37` |
| `GET /api/v1/voices/{voice_id}` → profile（含 `authorization_status` / `authorization_scope` / `reference_text` / `reference_sha256`）；未知 id → 404 `VOICE_NOT_FOUND` | `app/api.py:87-89`、`app/storage.py:120-124` |
| 授权判定：`authorization_status != 'authorized'` 或 scope 为空 → 403 `VOICE_NOT_AUTHORIZED` | `app/storage.py:130-135` |
| `POST /api/v1/voiceover/generate` → **202** + 台账记录（`task_id` / `prompt_id` / `voice_id` / `status` / `created_at`） | `app/api.py:92-94`、`app/tasks.py:64-78` |
| 提交顺序：`prepare` → `authorized_reference` → `comfy.health` → `comfy.upload` → **写台账 `SUBMITTED`** → `comfy.submit`；`COMFYUI_UNAVAILABLE` 时不失败、只跟踪 prompt id | `app/tasks.py:45-78` |
| **上游无幂等键**：`api.py` 不读任何幂等头，`submit` 每次 `uuid4()` 新 task | `app/api.py:92-94`、`app/tasks.py:51` |
| 轮询状态集合：`SUBMITTED` / `RUNNING` / `POST_PROCESSING` / `COMPLETED` / `FAILED` | `app/tasks.py:64-116`、`app/comfyui.py:107-112` |
| `GET /api/v1/tasks/{id}` → 台账记录；未知 → 404 `TASK_NOT_FOUND` | `app/api.py:97-99`、`app/storage.py:171-174` |
| `GET /api/v1/tasks/{id}/result` → `FAILED` 409（带 `error.code`）、未完成 409 `TASK_NOT_READY`；成功返回 `duration_seconds/sample_rate/channels/bits_per_sample/format/sha256/bytes/task_id/prompt_id/download_url` | `app/api.py:102-104`、`app/tasks.py:118-124`、`app/comfyui.py:143-144` |
| `GET /api/v1/tasks/{id}/audio` → `audio/wav` 的 `final.wav`；缺文件 404 `OUTPUT_NOT_FOUND` | `app/api.py:107-114` |
| WAV 接受规则：完整 PCM、1–2 声道、16/24/32 位、帧数与数据块一致 | `app/storage.py:41-55` |
| `MAX_AUDIO = 64 MiB` | `app/storage.py:15` |
| 请求模型：`voice_id` + `script{content 1..6000, format}` + `delivery{style≤160, emotion≤60, speed 枚举, pause_policy 枚举, extra_instruction≤500}` + `output{format:'wav'}`，`extra="forbid"` | `app/domain.py:14-57`、`contracts/voiceover_request.schema.json`、`contracts/openapi.json` |
| 脚本规则：`<\|` 控制令牌、`[pause=Nms]` 仅 `light_markup`（1–10000ms）、必须含可读文本 | `app/text.py:1-47` |
| 服务端超时 1800s | `app/tasks.py:16` |
| 唯一已验证客户端：先写提交意图、POST 结果不明即停、轮询、`/result`、`/audio`、本地 `wave` 复核、`human_voice_quality_accepted: False` | `Narralens/docs/execution/chat-to-video-v1/inputs/china-us-2040/first-chapter-review/produce-voice.py` |

**只支持经证实的参数**：适配层只接受上表字段；`speed` / `pause_policy` / `script.format` 用枚举，其余字符串按服务端上限与控制令牌规则校验。任何未证实字段不会出现在请求里。

---

## 3. 适配层行为

`synthesizeDraqivaNarration(input)` 顺序：

1. 配置校验：`base_url` 必须是**无凭据、无路径/查询/片段的 loopback http origin**；`voice_id`、`authorization_purpose`、`model_revision` 必须显式给出（无默认值、无自动发现）。
2. 台账校验：缺台账 → `NARRATION_LEDGER_REQUIRED`；未声明 `durability:'durable'` → `NARRATION_LEDGER_NOT_DURABLE`。**在联系服务之前**。
3. 构造请求（固定键序）→ `request_sha256 = sha256(提交字节)`；客户端先行复核脚本与交付参数，**不合法就不提交**（避免烧掉一次性 key）。
4. 读台账：收据存在且 `request_sha256` 一致 → **重放**（不再 POST）；意图存在但无收据 → `NARRATION_SUBMISSION_OUTCOME_UNKNOWN`（**永不重发**）；同 key 不同请求 → `NARRATION_SUBMISSION_KEY_CONFLICT`；有收据无意图 → `NARRATION_LEDGER_NOT_DURABLE`。
5. 新建 `attempt_root`（已存在即 `NARRATION_ATTEMPT_EXISTS`），写入与提交体**逐字节相同**的 `request.json`。
6. `/health` 与 `/health/comfyui`：`status` 必须 ok，且 `model_revision` 必须与配置**精确一致**（否则 `NARRATION_MODEL_REVISION_MISMATCH`）。
7. 声档：`/api/v1/voices/{id}` 必须存在、`voice_id` 归属一致、`authorization_status==='authorized'`、scope 非空，且 **scope 必须包含配置的用途**（否则 `NARRATION_VOICE_SCOPE_MISMATCH`）。
8. 提交：**先写意图，再 POST**。除「已校验归属的 202」外，任何结局（连接失败、超时、取消、非 202、响应无法归属、收据写不进去）一律 `NARRATION_SUBMISSION_OUTCOME_UNKNOWN`，意图保留在台账里。
9. 轮询到终态；未知状态 → `NARRATION_TASK_STATUS_UNSUPPORTED`；`FAILED` → `NARRATION_TASK_FAILED`（保留服务端 code）；超时 → `NARRATION_TASK_NOT_SETTLED`。
10. `/result` 归属校验（`task_id` + `prompt_id` + `download_url` + `format`），`/audio` 校验 `audio/wav`、**字节数**、**sha256**、**WAV 内容**（采样率/声道/位深/时长与结果一致）。
11. 只有全部通过才写 `narration.wav` 与 `receipt.json`；任何失败写 `failed.json`（`usable_asset:false`）并抛出受控错误。

**不产生成功收据的情形**（均有测试）：配置缺失、不可达、取消、未授权、用途不符、模型版本不符、任务失败、状态未知、结果归属不符、下载字节/摘要/WAV 内容不符、台账不可用、attempt 目录已存在。
**从不回退 SAPI**：适配层不 import `local-narration.ts` / `personal-narration.ts`，失败即抛错。
收据固定 `human_voice_quality_accepted: false`、`synthesis_completed: true`，并含 `request_sha256`、产物 `sha256`/`bytes`、`voice_reference_sha256`、`authorization_scope` 与 `authorization_purpose`。

---

## 4. 幂等与需 MAIN 决定的持久化接缝

**上游事实**：`POST /api/v1/voiceover/generate` 没有幂等键，每次调用都会新建一个真实任务（`tasks.py:51` 的 `uuid4()`）。因此「不重复生成」只能由调用方自己的**持久**记录保证。

**本轮做法**：定义 `NarrationSubmissionLedger` 端口（`readIntent` / `recordIntent` / `readReceipt` / `recordReceipt`，均要求 create-if-absent），并强制 `durability:'durable'` 声明；未声明即拒绝，且**在发出任何 HTTP 之前**拒绝。适配层不实现任何存储，**没有用进程内 Map 冒充持久重放**；测试里的台账是真实文件实现（`flag:'wx'`，换一个新台账对象仍能重放）。

**需 MAIN 决定的接缝**：

1. **台账落到哪个持久边界**。候选 A：沿用现行媒体 attempt 目录（`attempt_root` 下不可覆盖文件）。候选 B：接到已登记的 Job/attempt 边界——`created_task_input`（`UNIQUE(project_id,run_id,plan_version,step_id,execution_attempt)`）与 `OperationIdempotencyStore.recall/record(projectId, operationKind, idempotencyKey)`（`src/host/projects/operation-idempotency-store.ts`）。两者都要 MAIN 定；本轮不选。
2. **key 的来源**：建议直接用 Job/attempt 身份（而非自由字符串），使「一次尝试一个 key」由 Host 保证。
3. **POST 失败是否可判为「确定未受理」**。本轮一律判为未知（最保守）。依据：`tasks.py:64-78` 在写台账 `SUBMITTED` **之后**才调用 `comfy.submit`，其失败会 `fail(record)` 并抛错——即**错误响应也可能已建出一个 FAILED 任务**，客户端无法区分。若 MAIN 要放宽，需要一条服务端可判定的「未受理」信号（例如错误码白名单 + 服务端保证），本轮不假设。
4. **授权用途判定强度**：现为「服务声明的 scope 必须包含配置用途」（子串，大小写不敏感）。若 MAIN 认为应精确相等或需要结构化 scope，需改配置形态。
5. **取消后的收敛**：取消只停止本地等待，上游任务仍会跑完；重放会接回同一 `task_id`。是否需要向 MAIN 暴露「孤儿任务」可见性，由 MAIN 定。

---

## 5. 测试与实测退出码

| 命令 | 退出码 | 结果 |
|---|---|---|
| `npx vitest run --config vitest.config.ts tests/agent-driven/media/draqiva-narration.test.ts` | **0** | 14 tests 全绿（409ms） |
| `npx tsc --noEmit`（全项目） | **0** | 无类型错误 |
| `npx vitest run --config vitest.config.ts tests/agent-driven/media/{personal-media-cli,personal-download,download,media-process-policy,personal-outline-plan}.test.ts` | **0** | 5 files / 30 tests 全绿（相邻回归） |
| 同上 + `offline-guard.test.ts` | 1 | 37 passed / 1 failed —— **与本轮无关的既有失败** |

`offline-guard.test.ts` 失败原因：`src/host/render/openfilm-render-pin.json` 处于 dirty 状态且 `src/host/render/native-render-checkpoints.mjs` 为其它窗口新增的 untracked 文件，断言的 pin 模块清单因此多一项。本轮只新增 `src/host/media/*` 与 `tests/agent-driven/media/draqiva-narration.test.ts` 三个文件，未触碰 `src/host/render`。未修该失败（不在本票范围）。

**测试形态**：真实 HTTP 协议的 loopback 临时 fixture（`node:http`，`127.0.0.1:0`），按上文核实过的路由、状态码与错误信封实现；合成 PCM WAV；未使用 mock fetch，未使用替身声音。14 条用例覆盖：一次提交全链路核验、持久重放不二次 POST、提交结果不明拒绝重发、同 key 冲突、无/非持久台账、服务不可达、未授权 / 用途不符 / 声档不存在、模型版本不符、任务失败 / 未知状态 / 结果归属不符、下载字节 / 摘要 / WAV 内容不符、取消后重放、脚本与配置非法（零 HTTP）、attempt 目录已存在、收据无法持久化。

---

## 6. Host 接线建议（MAIN 决定，本轮未做）

1. 由 MAIN 选定台账后端并实现 `NarrationSubmissionLedger`，key 绑定 Job/attempt。
2. 配置来源：`base_url`、`voice_id`、`authorization_purpose`、`model_revision` 必须是显式配置项；`model_revision` 与 `start-runtime.ts` 已登记的 `model-cosyvoice3` 健康判据保持同源（`29e01c4e8d000f4bcd70751be16fa94bf3d85a18`）。
3. 能力登记：`capability-fingerprint.ts` 的 `A_CAPABILITIES` 是 4 项闭集且长度断言会抛错，新增声音能力需 MAIN 先改；`Instance.contract_version` 为闭集枚举。
4. 对外暴露方式建议沿用 `agent-local-assets-v1` / `native-observation-v1` 的附加注册先例，不动冻结的 31 条路由。
5. 接线前不得把本适配层接到 `tools/personal-media.ts` 的 SAPI 路径上；两者必须互斥，失败不得回落。

---

## 7. 未验证项（NOT_RUN）

- **真实 Draqiva / CosyVoice3 生成：NOT_RUN**（本轮禁止；本机 8090/8188 亦未监听）。
- **真实声档授权链：NOT_RUN**（未使用 `mvp_main` 或任何本人声档；fixture 用的 `fixture_voice` 为合成 profile）。
- **真实 WAV 时长与音质：NOT_RUN**（仅合成 PCM WAV 走完整校验链）。
- **Host 接线、能力登记、Skill 文本：未做**（MAIN 范围）。
- **上游行为漂移**：本轮结论基于阅读相邻仓库当前字节，未做服务版本探测；`openapi.json` 标注 `0.2.0`。
- 未做独审、未签任何阶段 PASS；真实服务验收仅 MAIN 可签。

---

## 8. OPEN / 需 MAIN 裁决

1. 台账后端与 key 来源（§4.1、§4.2）。
2. POST 非 202 是否允许判为「确定未受理」（§4.3）。
3. 授权用途判定强度（§4.4）。
4. 是否需要为上游孤儿任务提供可见性（§4.5）。
5. `offline-guard.test.ts` 的既有失败归属（非本票）。
6. 本轮未遇 429。
