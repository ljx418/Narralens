# NL-010 · 生产启动接线与不确定结果回归

- ticket: `task_92db60986a00` / dispatch `ctx_3a2d4fc96c48` / terminal `term_6497f286b72b6e301949d4a4bc60fbf3`
- worktree: `/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`
- HEAD: `fe665c32c491d2acc526fa4f05d334e58e436841`（改动留在工作树，未 push、未动 main、未 stash）

## 1. 做了什么

把 `CreationApplicationOptions.narration` 接入现行启动入口 `src/host/agent-driven/start-runtime.ts`，并补上真实 Gateway 路径的"不确定结果"实测。

| 文件 | 动作 | 行数 | sha256 |
|---|---|---|---|
| `src/host/agent-driven/narration-startup-configuration.ts` | 新增（启动配置解析与拒绝） | 121 | `b5d9dc7cfe71474d49892a61e0837e48e5cfac47230110458362e878ff1ad545` |
| `src/host/agent-driven/start-runtime.ts` | 入口接线 + 具因失败输出 | 115 | `4f9d0e4574240e40e8bce3ae8a04b9099ce80dae379c137c915a35fa89d94cbc` |
| `tests/agent-driven/integration/narration-startup-entry.test.ts` | 新增（解析 + 真实子进程入口） | 139 | `137d26c3e67e685344762d3d58c23af02cf0c46432cdbeb3ffbcb77731db7eac` |
| `tests/agent-driven/integration/narration-candidate-gateway.test.ts` | 补 PROVIDER_RESULT_UNKNOWN 用例 | 377 | `a6604c7db435184d858b701bde116238eec564cd7570ccfe177ff950b097c525` |

未修改：工作台面板、Skill、其他票的文件（`src/app/**`、`skills/**` 的 dirty 改动来自其他窗口，本轮未触碰）。

注意：`start-runtime.ts` 在本轮开始时**已经**带着其他窗口的未提交改动（`enableResearchProfile` 选项与 `NARRALENS_OBSERVE_LOCAL_CREATIVE_PROVIDERS` 的共享 provider 只读采样块）。本轮只在同一文件里追加了三处：import、一行启动前配置闸、`...(narration?{narration}:{})` 与失败输出；这些既有改动原样保留，未回退、未改写。

### 接线要点

- **显式配置才启用**：`NARRATION_*` 六个变量**一个都没声明**时返回 `undefined`，入口不多传任何选项、不新增任何 health 条目，运行时行为与改动前一致。
- **部分配置报具因错**：任何部分声明在 `beginRuntime` **之前**被拒绝，runtime 目录里不写 `instance.json`、不接管锁、不起监听；stderr 输出
  `NARRALENS_RUNTIME_START_FAILED:INVALID_NARRATION_CONFIGURATION:<detail>`。
- **日志禁止输出私有值**：`detail` 只含环境变量名与形状词（`missing=…` / `invalid=<NAME>(<shape>)`），从不回显地址、声档、用途或模型版本。测试对子进程 stderr 逐项断言不含这些值。
- **配置拒绝非 loopback 服务地址**：只接受 `http:` 且 host ∈ {`127.0.0.1`,`localhost`,`[::1]`}，且无凭据、无路径、无查询、无片段；否则 `invalid=NARRALENS_NARRATION_BASE_URL(not_a_loopback_http_origin)`。这是启动期的前置闸，适配器自身的同款校验仍在调用期保留。
- **私有 attempt 位于 runtime root**：`attemptRoot = <runtime root>/narration-attempts`，不在 sourceRoot 内。
- **声音绑定用途需已授权**：沿用适配器在调用期的只读核验（`GET /api/v1/voices/<voice_id>`：`authorization_status==='authorized'` 且 `authorization_scope` 与配置用途**精确相等**）。启动期不做网络探测，避免拖慢启动与额外资源。
- **补上的接线缺口（内部缺陷修复）**：narration 已配置但 `NARRALENS_LOCAL_ASSETS_ROOT` 缺失时，旧行为会静默保持 503（候选无处落地）；现在启动即报 `missing=NARRALENS_LOCAL_ASSETS_ROOT`。

## 2. 启动配置

| 环境变量 | 必填 | 形状 / 范围 |
|---|---|---|
| `NARRALENS_NARRATION_BASE_URL` | 是 | loopback http origin：`http://127.0.0.1[:port]`、`http://localhost[:port]`、`http://[::1][:port]`；无用户名/密码/路径/查询/片段 |
| `NARRALENS_NARRATION_VOICE_ID` | 是 | `^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$` |
| `NARRALENS_NARRATION_AUTHORIZATION_PURPOSE` | 是 | 非空、≤128 字符、无控制字符 |
| `NARRALENS_NARRATION_MODEL_REVISION` | 是 | `^[a-zA-Z0-9._-]{1,80}$` |
| `NARRALENS_LOCAL_ASSETS_ROOT` | 是（启用旁白时） | 候选落地的 sourceRoot；旁白不能没有它 |
| `NARRALENS_NARRATION_WAIT_MS` | 否 | 整数 1–60000（默认 20000） |
| `NARRALENS_NARRATION_POLL_MS` | 否 | 整数 0–10000（默认 1000） |

有界等待只作为**轮询截止**传给适配器（`deadline_ms`），单次读仍用适配器既有的 20 s 超时，**没有改动任何既有超时常量**：未完成只回答 `pending`，不拉长全局超时。60 000 ms 这个上限是本轮自定的界（见 OPEN 2）。

## 3. 启动与恢复操作

**启动**：无需新命令。既有 launcher（`src/launcher/local-runtime-ports.ts`）以 `env: process.env` 拉起 `start-runtime.ts`，操作者在启动该 runtime 的环境里声明上表变量即可；stderr 被 launcher 继承（`stdio[2]='inherit'`），具因拒绝直接可见。

**只读健康/配置检查（可选）**：沿用既有 `NARRALENS_OBSERVE_LOCAL_CREATIVE_PROVIDERS=1`，它对 `127.0.0.1:8090` 的 `/health`、`/health/comfyui` 与 `127.0.0.1:8188` 的 `/system_stats` 做只读采样，产出 `draqiva` / `comfyui` / `model-cosyvoice3` 三条 health。要让它描述被配置的 provider，`NARRALENS_NARRATION_BASE_URL` 应指向同一 host:port。本轮**没有**新增启动期探测。

**恢复**：

- **PENDING** → 用**同一个 `work_unit_id` 和同一段文本**再调一次；不会产生第二次 POST（账本已持有受理回执）。
- **SERVICE UNKNOWN** → **不要重发同一 work unit**（会得到同样的 428，且公开错误标记 `retryable:false`）。先只读检查服务侧是否已有该任务；确认没有之后，用**新的 `work_unit_id`** 重新生成。
- **同键不同请求 / 声档或模型绑定变化** → 409 `IDEMPOTENCY_CONFLICT`；换新的 `work_unit_id`。
- **候选已发布未导入** → 走既有 `local-assets.v1/local-assets.import`，由操作者确认；候选本身不登记素材、不改 brief。

## 4. MODE / PENDING / SERVICE UNKNOWN 如何辨认

| 现象 | HTTP | 载荷 | `retryable` | 含义 / 下一步 |
|---|---|---|---|---|
| 未配置（MODE: off） | 503 | `code:'CAPABILITY_UNAVAILABLE'` | false | Host 没声明 provider；候选操作不存在 |
| 配置错（MODE: misconfigured） | — | 进程起不来，stderr `NARRALENS_RUNTIME_START_FAILED:INVALID_NARRATION_CONFIGURATION:<detail>` | — | 按 `detail` 里点名的变量补齐或改正 |
| PENDING | 200 | `state:'pending'`、`candidate:null`、`replayed_submission:null`、`next_action:'resume_same_work_unit'` | — | 任务仍在跑；用同一 work unit 继续 |
| SERVICE UNKNOWN | 428 | `code:'PROVIDER_RESULT_UNKNOWN'`、`next_actions:['open_trusted_workbench']` | **false** | 提交结果不明；**禁止自动重发** |
| READY | 200 | `state:'ready'`、`next_action:'confirm_import'`、`recording_origin:'synthetic'` | — | 候选已发布到 sourceRoot 保留目录，等操作者确认导入 |
| 输入不合规 / 上游答复不可用 | 400 | `code:'INVALID_REQUEST'` | false | 修输入或修服务 |
| 非属主 | 404 | `code:'NOT_FOUND'` | false | 归属检查拒绝 |
| 同键不同请求 | 409 | `code:'IDEMPOTENCY_CONFLICT'` | false | 换 work unit |
| 账本忙 | 503 | `code:'HOST_RESOURCE_EXHAUSTED'` | **true** | 唯一允许自动重试的错误 |

### "不可自动重发"的核查结论

1. 公开错误体由 `CreationApplication.#uiInvoke` 统一构造，`retryable` 只对 `HOST_RESOURCE_EXHAUSTED` 置 true ⇒ `PROVIDER_RESULT_UNKNOWN` 为 `retryable:false`（**本轮实测断言**）。
2. `src/app/agent-workbench-client.ts` 中**没有任何重试逻辑**（grep `retry` 无命中），客户端不会自动重发。
3. `contracts/agent-workbench-ui-v1.registry.json` 的 `narration_candidate_prepare.note` 已写明 "An unknown submission outcome answers PROVIDER_RESULT_UNKNOWN and is never resubmitted"。
4. `contracts/agent-driven-a.registry.json` 的 `errorMapping` 只规定 `PROVIDER_RESULT_UNKNOWN` → 428，本轮未改动任何冻结合同。

## 5. 实测

命令 1：
```
npx vitest run --config vitest.config.ts --maxWorkers=1 \
  tests/agent-driven/integration/narration-startup-entry.test.ts \
  tests/agent-driven/integration/narration-candidate-gateway.test.ts \
  tests/agent-driven/media/draqiva-narration.test.ts \
  tests/agent-driven/media/narration-ledger.test.ts \
  tests/agent-driven/media/narration-adapter-ledger.test.ts \
  tests/agent-driven/integration/local-assets-transport.test.ts
```
结果：**exit 0**，`Test Files 6 passed (6)`，`Tests 44 passed (44)`，208.73 s。

命令 2：`npx tsc --noEmit` → **exit 0**。

### 启动入口（`narration-startup-entry.test.ts`，8 tests）

解析器直接测 5 项；真实子进程入口 spawn 3 次，**每次都在 runtime 打开之前被拒绝**，不启动任何监听、数据库或共享服务：

- 部分声明 → exit 1，stderr 恰含 `NARRALENS_RUNTIME_START_FAILED:INVALID_NARRATION_CONFIGURATION:missing=NARRALENS_NARRATION_VOICE_ID,NARRALENS_NARRATION_AUTHORIZATION_PURPOSE,NARRALENS_NARRATION_MODEL_REVISION`，runtime 目录文件列表为 `[]`。
- 非 loopback（`http://198.51.100.7:8090`）→ exit 1，`invalid=NARRALENS_NARRATION_BASE_URL(not_a_loopback_http_origin)`，stderr **不含**该地址。
- 完整声明 → 通过旁白闸（stderr **不含** `INVALID_NARRATION_CONFIGURATION`，也不含声档/用途/模型版本），随后在本次 spawn 不持有的 runtime 锁处失败，exit 1，目录仍为 `[]`。
- 解析器另证：一个变量都没声明 → `undefined`；可选旋钮单独声明也算部分声明；缺 sourceRoot → `missing=NARRALENS_LOCAL_ASSETS_ROOT`；8 种非 loopback 写法（含 https、非本机 IP、带路径/查询/片段/凭据、非 URL）全部拒绝且不回显；声档/用途/模型/等待与轮询的形状与范围逐项拒绝；完整声明的 `attemptRoot` 落在 runtime root 内。

### Gateway（`narration-candidate-gateway.test.ts`，5 tests，含新增）

新增用例「POST 收件后断线」——fixture 收下提交体后 `response.destroy()`，不回任何响应：

- 首次调用 → **428**，`code:'PROVIDER_RESULT_UNKNOWN'`，`http_status:428`，`schema_version:'agent.v1'`，**`retryable:false`**，`next_actions:['open_trusted_workbench']`；响应体不含旁白文本、不含 sourceRoot / attemptRoot、不含 work unit id。provider 收到 **1 次 POST**；`readdir(sourceRoot)` 为 `[]`；`local-source-files.read` 与 `asset-inventory.read` 均为空。
- **同键重试** → 仍是 428 `PROVIDER_RESULT_UNKNOWN`、`retryable:false`；provider 仍 **1 次 POST**；sourceRoot 仍为空。
- 换**另一个 work unit** → 再次 428，POST 计数变 2（不确定结果按 key 隔离，不会连累别的键）。

既有 4 项继续成立：归属检查 404、配置未启用 503、候选可被 `local-source-files.read` 枚举且 `asset-inventory.read` 为空与 `activeCommit` 不变、同键重放不改写已发布字节、异文冲突 409、严格输入 400，以及 **pending → 用同一 work unit 恢复、provider 仍只有一次 POST**。

## 6. NOT_RUN / 未覆盖

- **NOT_RUN**：真实 Draqiva / ComfyUI 服务、真实声档、模型下载、任何渲染或 GPU 路径。
- **NOT_RUN**：用真实 launcher 起停一个完整 runtime（三次子进程都在 runtime 锁之前失败，未起监听）。
- **NOT_RUN**：`agent-workbench-client.ts` 的 `prepareNarrationCandidate` 端到端（仅 `tsc` 静态验证）。
- **NOT_RUN**：账本忙（`HOST_RESOURCE_EXHAUSTED`）端到端；声档未授权 / 用途不符 / 模型版本不符 / 音频摘要不符的端到端（适配器层既有 16 项用例覆盖同款拒绝）。
- **未覆盖**：unknown 之后人工在服务侧确认"其实没受理"再换新键的完整流程（只测到换键会重新提交）。

## 7. 留给 MAIN 的 OPEN

1. 启动期**不做** provider 只读探测是本轮的取舍（保启动速度与零额外资源）；若 MAIN 要求"配置即校验"，需要在入口加一次有界只读检查并接受启动依赖网络。
2. `NARRALENS_NARRATION_WAIT_MS` 上限定为 60 000 ms 是本轮自定的界；若 MAIN 要与某条既有传输时限对齐，需要给出该时限的正式数值。
3. 报告与 `worker_done` 由实现者发出，**不构成独立外审或全阶段 PASS**。
