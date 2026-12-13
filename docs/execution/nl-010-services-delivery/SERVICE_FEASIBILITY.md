# NL‑010 · 服务增量选择与真实最小可行性

工作树 `Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`（fe665c3），dirty 工作原样保留（210 条，未 reset/stash/提交）。
本票只做只读盘点与本机只读服务探测，**未修改任何生产源码**，唯一新增文件是本文件。

---

## 0. 结论

**首个服务增量选定为：把已登记的共享声音服务 Draqiva / CosyVoice3，从「只读健康观察」升级为 Host 正式登记的旁白 provider（替换当前 Windows SAPI 替身）。**

选它的规则：NL‑010 自身交付清单（素材 / 声音 / Comfy 模板 / 封面标题 / QC）里，**只有「声音」同时满足「已登记」「尚未作为 Host 服务存在」「有真实新价值」**；素材与 Comfy 执行已在 NL‑007 实测过（属改名），封面不在现行 profile 的登记范围，QC 包装由 PACKAGE 票负责。

**但它今天不满足 SCOPE.md 的「本机可复验」**：实测 8090 / 8188 在 Windows 与 WSL 两侧都没有监听，运行中的 Host 真实回报 `draqiva = degraded / provider_unreachable`。因此首段必须分两层，可复验的一层现在就能做，真实生成的一层要 MAIN 排程（见 §7、§10）。

另报一个**可立即本机复验的已登记缺口**（不占 NL‑010 首段，建议 MAIN 单独裁决）：冻结路由与 MCP 资源 `events.snapshot` 已登记、Skill 已写明，但运行中的 Host **没有 producer**，实测 503 `CAPABILITY_UNAVAILABLE`（§3.8、§11）。

---

## 1. 本票做了什么 / 没做什么

做了：读现有 provider、冻结路由、MCP 工具与资源、Skill、已登记工作流与历史实测；对运行中的 owned runtime 做两次**只读** MCP 探测；对 8090 / 8188 / 4173 做端口探测（含 Windows 侧只读查询）。

没做（按票面禁止）：未发送任何私有素材、未调用付费接口、未安装模型、未触发 GPU / 全片、未写生产 Host 数据、未改生产源码、未起停任何服务、未创建工程 / Run / Job。

---

## 2. 实测证据（命令与真实退出码）

| # | 命令 | 退出码 | 用途 |
|---|---|---|---|
| P1 | `node /tmp/nl010-probe/probe.mjs <owned runtime root> <repo>` | **0** | 经受权封装 `tools/agent-mcp.ts` 只读调用 `tools/list`、`resources/list`、`narralens_capabilities`、`narralens_health_read` |
| P2 | `node /tmp/nl010-probe/probe2.mjs <root> <repo> project_83c60a…` | **0** | `resources/templates/list`、`resources/read`（services/health、context 对照、events-snapshot） |
| P3 | `curl --noproxy '*' http://127.0.0.1:{8090,8188,4173}/health` | 7（连接被拒） | WSL 侧端口探测 |
| P4 | `powershell.exe -NoProfile -NonInteractive -Command "Get-NetTCPConnection -State Listen …"` | **0**（枚举到 50 个监听，无 8090/8188/4173/54371） | Windows 侧只读监听查询 |
| P5 | `ss -ltn`（WSL） | 0 | WSL 侧监听清单 |
| P6 | `bash -c 'exec 3<>/dev/tcp/127.0.0.1/33060'` | 0（OPEN） | 验证 WSL 能否访问 Windows 侧 loopback 监听 |
| P7 | `git rev-parse HEAD` / `git status --porcelain` | 0 | 基线与 dirty 保全核对 |

探测脚本写在 `/tmp/nl010-probe/`，**不在仓库内**，未污染工作树。

### P1 关键载荷（真实运行实例）

- 实例 `instance_cb9391099c2dfe4184c1f2d32044ea9a`，**generation 101**，`state=listening`，origin `http://127.0.0.1:54371`，`contract_version = cp-a0-r4+research-v1`，`health = ready`。
- `tools/list` = **28** 个工具（24 个基础 + 4 个 `narralens_workflow_route_*`），与 SKILL.md:61 的「24 + 路线复用 4」一致。
- `resources/templates/list` = 5 个模板：`context` / `workflow` / `jobs` / `events-snapshot` / `local-assets`。
- `narralens_capabilities` 实际登记 **7** 个能力：`clip_prepare`、`snapshot_render`、`qc_inspect`、`delivery_package`、`research_intake`、`research_workflow`、`workflow_route_reuse`。**没有任何旁白 / 声音能力。**
- `narralens_health_read` 实际登记 **7** 个服务：

| service_id | ownership | state | reason |
|---|---|---|---|
| host | owned | ready | loopback_listener_bound |
| openfilm | owned | ready | pinned_parser_verified |
| credentials | owned | ready | credential_current |
| video-production | owned | ready | registered_local_executors_and_pinned_tools_verified |
| **draqiva** | **shared** | **degraded** | **provider_unreachable** |
| **comfyui** | **shared** | **degraded** | **provider_unreachable** |
| **model-cosyvoice3** | **shared** | **degraded** | **configuration_unverified** |

`sample_interval_ms=5000`、`stale_after_ms=15000`（合同常量，`src/launcher/health-registry.ts:23-25`）。

### P2 关键载荷（已登记但无 producer 的对照实验）

| 资源 | 结果 |
|---|---|
| `narralens://services/health` | 200，7 个服务，同 P1 |
| `narralens://projects/nl010probe0/context`（合成 id） | **404 `NOT_FOUND`** —— 对照组，证明合成 id 本身不是 503 的原因 |
| `narralens://projects/nl010probe0/events-snapshot?filter_digest=0{64}` | **503 `CAPABILITY_UNAVAILABLE`** |
| `narralens://projects/project_83c60a…/context`（真实工程） | 200，返回真实 context（revision 7 / workflow_revision 13） |
| `narralens://projects/project_83c60a…/events-snapshot?filter_digest=0{64}` | **503 `CAPABILITY_UNAVAILABLE`** |

静态对应：`src/host/agent-driven/creation-application.ts:256-330` 构造的 `ApplicationDispatcher` handler 表里**没有 `events.snapshot`**，而 `src/host/agent-driven/application-dispatcher.ts:14-18` 明确「缺 handler 即 `CAPABILITY_UNAVAILABLE`，绝不假成功」。冻结注册表 `contracts/agent-driven-a.registry.json` 却登记了路由 `events.snapshot`（31 条之一）与资源 `narralens://projects/{id}/events-snapshot`，`skills/narralens/SKILL.md:136-138` 也把它写成可用资源。

### P3–P6 网络事实

- 8090（Draqiva）、8188（ComfyUI）、4173（旧默认 Host 口）在 WSL 与 Windows 两侧**都没有监听**（P3 连接被拒；P4 枚举 50 个 Windows 监听，无这三个口；P5 WSL 侧亦无）。
- P6：Windows 侧 MySQL X 协议 `33060` 在 Windows 监听清单里、WSL 侧 `ss` 里没有，但从 WSL 连 `127.0.0.1:33060` **成功**。⇒ **WSL 里的 Host 用 `127.0.0.1:8090` 探测 Windows 侧 Draqiva 是可行的**，健康观察路径本身没有被网络模式挡住。今天拿不到 ready，原因是服务没起，不是探针够不着。
- 未解释现象（如实记录，不据此下结论）：P4 的 Windows 查询里看不到 WSL Host 自己的 `54371`，因此该查询不能当作 WSL 监听的镜像；本报告只用它证明 8090/8188 在 Windows 侧未监听。

---

## 3. 候选盘点与排除（先排除「已验功能改名」）

| # | 候选 | 登记依据 | 是否已验 | 判定 |
|---|---|---|---|---|
| 3.1 | 更多素材来源 | `agent-local-assets-v1.registry.json`（R1_RUNTIME_REGISTERED）、live `local-assets` 资源模板 | **已验**：NL‑007 实测素材下载 + 本地素材登记 | **排除（改名）** |
| 3.2 | Comfy 模板 / 生成 | live health `comfyui`（shared）、`tools/personal-comfy.py`、Skill `personal-v1.md` | **执行已验**：NL‑007「本地 ComfyUI 各一次生图、生视频」 | **排除（改名）**；且注册表 `deferred` 仍写 `Comfy execution (B)`，需 GPU，本票禁止 |
| 3.3 | 标题 / 封面 | 仅 legacy `local-short-film` 有 `cover` 阶段与门（`execution-profile.ts:44,47`） | 未验 | **排除（对现行 profile 未登记）**：`personal-short-film` 只有 `definition/sample/delivery`、门 `definition/sample/qc/adoption`（`execution-profile.ts:49-56`）；`personal-research-film` 明确拒绝 cover 审片（`fixed-workflow-service.ts:1728`）。要加必须改冻结 plan digest ⇒ 属 MAIN 合同变更，不是「已登记增量」 |
| 3.4 | 全 QC / 交付包装 | `qc.inspect`、`delivery.package` 能力；`delivery.read` 路由 | 部分已验 | **排除（另一票）**：PACKAGE 票负责；`tests/agent-driven/media/creator-handoff.test.ts` 已存在（357 行，本轮在写），本票不碰 |
| 3.5 | `review.part.describe` | `agent-workbench-ui-v1.registry.json` allowlist + `review_part_describe` 合同段 | **磁盘已实现**：`creation-application.ts:425-436` → `review-media-http.ts` | **排除（已实现，非增量）**；且该注册表 `availability.workbench.v1["review.part.describe"] = "BLOCKED_NO_PRODUCER"`（第 80 行）与同文件 `review_part_describe.availability = "PERSONAL_V1_CONDITIONAL_…"`（第 117 行）**自相矛盾且已过期** ⇒ 报 OPEN |
| 3.6 | `audio` 审片包 producer | `PACKAGE_GATE.audio = null`（`fixed-workflow-service.ts:142`）、`audio` 需 `narration` part（1668-1673）、personal profile 允许 `sample`/`audio`（1726） | 未验 | **排除（价值弱）**：唯一发布者 `created-preview-worker.ts:208-214` 只发 `sample/first_chapter/chapter_pack`；但 `audio` **不满足任何门**，做出来不能推进流程，且现有 sample 包已含 `narration` part（`created-preview-receipts.ts:55`），增量价值边际 |
| 3.7 | `events.snapshot` 观察快照服务 | 冻结路由 + 注册资源 + 合同 DTO + `src/host/observability/event-snapshot.ts` + SKILL.md:136-138 | **从未跑通**（P2 实测 503） | **不选为首个增量**（不进 NL‑010 生产链，属观察/监控面，疑为 NL‑009「全面监控」遗留）；**作为 OPEN 报 MAIN**（§11） |
| 3.8 | **声音服务 Draqiva / CosyVoice3** | live health `draqiva` + `model-cosyvoice3`（shared）；`start-runtime.ts:41-74` 采样；`SystemControlPanel.tsx:109-117,368` 显示；NL‑010 交付清单写「声音」 | **作为 Host 服务从未验** | **选中** |

---

## 4. 选定增量：登记依据与「不是改名」论证

**已登记（真实存在，非设想）**

- 运行实例真实回报服务 id `draqiva`、`model-cosyvoice3`（P1）。
- 采样实现：`src/host/agent-driven/start-runtime.ts:56-74` —— `GET 127.0.0.1:8090/health`（要求 `service==="draqiva" && status==="ok"`）、`GET 127.0.0.1:8188/system_stats`、`GET 127.0.0.1:8090/health/comfyui`（要求 `status==="ok"` 且 `model_revision` 匹配 `^[a-zA-Z0-9._-]{1,80}$`）。
- 工作台已把它当服务显示：`SystemControlPanel.tsx:115` 「Draqiva 配音」、`:368` 「CosyVoice3 配音 · 配置未确认 · 装载状态未上报」。
- 开关：`NARRALENS_OBSERVE_LOCAL_CREATIVE_PROVIDERS=1`（本机运行实例的 `/proc/<pid>/environ` 里确认为 `1`）。

**尚未作为 Host 服务存在**

- live `narralens_capabilities` 只有 7 个能力，**没有旁白/声音**（P1）。
- live `tools/list` 28 个工具里**没有旁白工具**（P1）。
- 旁白今天只存在于**带外固定准备命令**：`tools/personal-media.ts` → `src/host/media/personal-narration.ts` → `src/host/media/local-narration.ts` → `sapi-narration.ps1`。`personal-narration.ts:52` 的收据写死 `provider:'windows-sapi'`、`voice:'Microsoft Huihui Desktop'`、`audible:false`。
- `skills/narralens-lib/lib/personal-v1.md` 明确：「narrate 需要本机已安装 Windows Huihui 声音…**不安装新声音**」。

**不是已验功能改名**

- NL‑005 确实用过 Draqiva：`docs/execution/chat-to-video-v1/PROGRESS_GAP.md:17`「已发现并核对 Draqiva 本地服务与手册，28 句真实配音生成及机器转写核对完成」；脚本 `inputs/china-us-2040/first-chapter-review/produce-voice.py` 直连 `http://127.0.0.1:8090`，用 `voice_id='mvp_main'`（断言 `authorization_status=='authorized'`），`POST /api/v1/voiceover/generate` → 轮询 `/api/v1/tasks/{id}` → `/result` → `/audio`，并把 `human_voice_quality_accepted: False` 如实写进收据。
- 但那是**一次性带外脚本**：不进 Host 合同、不进能力登记、不进收据/门、不进 Skill、用的还是研究片路径。把它当作「声音服务已验」就是把带外脚本改名成服务。
- 反向证据：现行个人 V1 正式旁白仍是 SAPI，且 `AGENTS.md:101` 写明「未来声音由同工作空间服务提供…**不调用旧 SAPI 代签新声音**」，`SKILL.md:166` 写明「当前只准备声音意图，后续服务手册未到」。

**真实新价值**：今天创作者拿到的旁白是 `audible:false` 的 SAPI 替身，且规则禁止用它签新声音；把已登记的 Draqiva 变成正式 provider，才能让「声音」这一 NL‑010 交付项第一次具备真实可审的音频来源。

---

## 5. 真实 / 替身差别（不得把替身当成功）

| 维度 | 真实（Draqiva / CosyVoice3） | 替身（Windows SAPI Huihui，现行） |
|---|---|---|
| 服务形态 | 本机 HTTP 服务 `127.0.0.1:8090` + 常驻 ComfyUI `127.0.0.1:8188` | 本机 PowerShell `System.Speech`，无服务、无健康登记 |
| 登记状态 | 已在 Host 健康注册表登记（shared），未登记为能力 | 不在任何注册表里；只在 CLI 收据里写死 provider 名 |
| 模型 | CosyVoice3，节点契约 `Draqiva/contracts/cosyvoice3-binding.json`：`version=cosyvoice3-narration-1`、`model_revision=29e01c4e8d000f4bcd70751be16fa94bf3d85a18`、节点 `DraqivaP0Narration` **必须** `reference_audio` + `reference_text` | 无模型；系统已装中文音色 |
| 授权要求 | 必须先有**已授权声音档案**（`POST /api/v1/voices`，参考片段 0.5–30 秒完整 PCM WAV，重复 id 409） | 无 |
| 交付 | 任务制：`/api/v1/tasks/{id}` → `/result`（时长、下载地址）→ `/audio`（WAV），原始请求/工作流版本/产物存 `storage/output/{task_id}` | 单次同步写文件 |
| 请求合同 | `contracts/voiceover_request.schema.json`：`required=[voice_id, script]`，`additionalProperties=false`，`script.content ≤ 6000`、`format ∈ {plain_text, light_markup}`、`delivery.speed ∈ {slow,normal,fast}`、`pause_policy ∈ {natural,strict,minimal}`、`output.format ≡ wav` | `narralens.sapi-request@1`，`voice` 写死 `Microsoft Huihui Desktop`，`text ≤ 6000` |
| 时长依据 | 服务返回时长 + 本地 `ffprobe` 实测 | 仅本地 `ffprobe` 实测 |
| 成本 | 需 GPU / 需授权参考声 / 可能触发节点下载权重（`FL_CosyVoice3_ModelLoader` 有 `download_source`、`force_redownload`） | 免费、无 GPU、无外传 |
| 可签性 | 唯一可作为「新声音」候选 | **不可**：`AGENTS.md:101`、`SKILL.md:166` 明确禁止代签 |

---

## 6. 项目权限与授权边界

- 本票禁止项（已全部遵守）：私有素材外发、付费接口、模型安装、GPU / 全片、生产 Host 数据写入、生产源码修改。
- **真实生成被三重门挡住**：① 服务未运行（P3/P4）；② 参考声必须是**用户已授权的本人声档**（`produce-voice.py` 的 `mvp_main` 属用户私有授权范围，`publication_authorized: False`），本票不得发送私有素材、也不得替用户扩授权；③ CosyVoice3 走 ComfyUI 属重型 / GPU，按 `AGENTS.md` 与 `15_RESOURCE_BUDGET_SPEC.md` 须 MAIN 排程。
- Draqiva / ComfyUI 在健康注册表里是 `ownership: shared`。按 `src/launcher/launcher-plan.ts:91-102`，共享实例**只可 attach，永不可 stop**；Narralens 侧不得停别人的进程。
- 探测凭据：P1/P2 走受权封装 `tools/agent-mcp.ts`，它自己读私有连接并刷新凭据；**本票没有读取、没有打印任何 token**（未读 `connection.json`）。
- 只读边界：P2 对真实工程只做了 `context` 与 `events-snapshot` 两次读；未创建工程、未 prepare/start/cancel 任何 Run 或 Job。

---

## 7. 候选 → 正式采用路径

分两段，**可复验段现在就能做，真实段必须 MAIN 排程**。

**A 段（本机可复验，无 GPU、无私有素材、无付费）**

1. 新增旁白 provider 端口与 Draqiva 适配（只读探测 + 提交/轮询/取回 + 收据），输入用公开/合成夹具，**不提交任何真实生成**。
2. 把「服务缺失」做成第一等结局：不可达 / 未配置 / 未授权一律 fail-closed，不回落 SAPI，不产生「成功」收据。
3. 收据与对外输出不含绝对路径、凭据、task 内部路径。
4. 用 §8 的两套验收跑绿。

**B 段（需 MAIN 排程与用户授权）**

5. MAIN 起 Windows 侧 ComfyUI + Draqiva（`Draqiva/deployment/Start-ComfyUI-Draqiva.cmd`、`Start-Draqiva.cmd`），按既有 2GiB / 2CPU 预算串行；共享服务只 attach。
6. 用户就参考声档给出**本次明确授权**后，才允许建 voice profile；未授权不得复用 `mvp_main`。
7. 真实一次生成 → `ffprobe` 实测时长 → 收据 → 进入既有旁白资产与审片链；`human_voice_quality_accepted` 保持 `false` 直到人验。

**合同与登记（全部 MAIN 独占，本票不碰）**

8. 能力登记：`src/host/agent-driven/capability-fingerprint.ts:3` 的 `A_CAPABILITIES` 是**闭集 4 项**，且 `:12` 在数量不等于 4 时抛错；新增 `narration_synthesize` 必须由 MAIN 改。`Instance.capabilities` 本身是开放数组（`Capability.id` 为 `^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$`，`state ∈ {available, blocked, unverified}`，`maxItems 64`），但 `Instance.contract_version` 是**闭集枚举**（`cp-a0-r4` / `+personal-v1` / `+research-intake-v1` / `+research-v1`）—— 是否新开 `cp-a0-r4+narration-v1` 由 MAIN 裁决。
9. 冻结 31 条路由与 `contracts/agent-driven-a.schema.json` 不改；旁白若需对外，按 `agent-local-assets-v1` / `native-observation-v1` 的**附加（adjunct）注册**先例另立注册表。
10. Skill 文本（`skills/narralens/SKILL.md`、`skills/narralens-lib/lib/personal-v1.md`）只在 MAIN 冻结合同后由 MAIN 改。
11. 未参与者独审 + NL‑014 封板前集中人验。

---

## 8. 两种验收（可用 / 缺失）

**服务可用时（真实验收，B 段）**

- `narralens_health_read`：`draqiva = ready / provider_responding`；`model-cosyvoice3 = ready / configuration_verified:29e01c4e8d000f4bcd70751be16fa94bf3d85a18`（revision 必须通过 `start-runtime.ts:63-64` 的正则）；`comfyui = ready`。
- 一次真实 `POST /api/v1/voiceover/generate` → 任务 `COMPLETED` → `/result` → `/audio` 落 WAV；本地 `ffprobe` 实测时长与服务结果一致；收据含 request sha256、task id、产物 sha256、`human_voice_quality_accepted=false`。
- 同一输入重放：按同一 `request_sha256` 复用既有任务或明确拒绝，**不得产生第二个等价任务**（对齐 NL‑009 的精确重放要求）。
- 服务失败注入：任务 `FAILED` / 不可达时 provider 必须拒绝并保留失败记录，不得回落 SAPI 冒充成功。

**服务缺失时（现在就能跑，A 段）**

- `narralens_health_read` 现状即基线：`draqiva = degraded / provider_unreachable`、`comfyui = degraded / provider_unreachable`、`model-cosyvoice3 = degraded / configuration_unverified`（P1 已实测）。
- provider 调用必须以 `CAPABILITY_UNAVAILABLE`（或等价受控拒绝）结束，**不写任何成功收据、不产生旁白资产、不改写既有 attempt 目录**。
- 替身（若为验证管道而跑 SAPI）必须在收据里显式标 `provider: windows-sapi` 且 `audible:false`，并在报告里写明它**不是**本增量的成功。
- 回归：既有 `tools/personal-media.ts narrate` 路径与 `tests/agent-driven/media/personal-media-cli.test.ts` 不受影响。

---

## 9. 建议独占文件范围

**本票建议给 A 段的独占新增（实施窗口写，MAIN 不并发写）**

- `src/host/media/narration-provider.ts`（新，provider 端口 + 结局类型）
- `src/host/media/draqiva-narration.ts`（新，8090 适配、fail-closed、收据）
- `tests/agent-driven/media/draqiva-narration.test.ts`（新）
- 本目录下的报告文件

**明确不写（MAIN 独占 / 其他窗口占用）**

- `contracts/**`（含 `agent-driven-a.schema.json`、`agent-driven-a.registry.json`、`agent-workbench-ui-v1.registry.json`）
- `src/host/agent-driven/agent-http-router.ts`、`src/host/server.ts`、`src/host/agent-driven/start-runtime.ts`、`src/host/agent-driven/creation-application.ts`、`src/host/agent-driven/capability-fingerprint.ts`
- `skills/narralens/SKILL.md`、`skills/narralens-lib/**`
- `src/host/media/local-narration.ts`、`personal-narration.ts`、`sapi-narration.ps1`（现行替身链；改动即影响已验的 `personal-media-cli` 路径）
- `tests/agent-driven/media/creator-handoff.test.ts` 及 `src/host/delivery/creator-handoff.ts`（**PACKAGE 窗口正在写**，本轮已存在 357 行测试）
- 用户 dirty 工作、原 DB / 运行根、已封存媒体包

---

## 10. 本机服务不可用：本地替代与成本

**事实**：8090 / 8188 两侧均未监听（P3/P4）；Host 真实回报 degraded（P1）。Draqiva 的 `models/` 目录里只有 `VocalRender-Pro`，未见 CosyVoice3 权重；权重是否已在 Windows 侧 ComfyUI 安装中**未核实（NOT_RUN，本票不越界扫描该安装目录）**，且本票禁止安装模型。

| 替代 | 可做什么 | 成本 | 不可做什么 |
|---|---|---|---|
| **A. Windows SAPI Huihui（现行替身）** | 立刻验证 provider 管道：真实 WAV、真实 `ffprobe` 时长、真实收据与失败保留 | 0（已装、免费、无 GPU、无外传） | **不能**作为本增量成功；`audible:false`；规则禁止代签新声音 |
| **B. 起 Windows 侧 Draqiva + ComfyUI** | 真实 CosyVoice3 生成 | 重型：需 MAIN 资源预约（2GiB / 2CPU 串行）、GPU、可能触发节点下载权重；且**必须**用户就参考声档明确授权（私有素材） | 本票范围内不可执行 |
| **C. 云 / 付费 TTS** | — | — | **票面禁止**（付费接口、外传） |

**已排除的伪替代**：把 mock / 静态示例音频当作「服务已接入」——本报告与后续实施都不得这样记。

**成本结论**：A 段（登记 + fail-closed + 替身标注 + 两套验收）现在零外部成本可做；B 段真实声音需要一次 MAIN 排程的重型任务 + 一次用户授权，两者都不在本票。

---

## 11. OPEN / 需 MAIN 裁决

1. **`events.snapshot` 已登记但无 producer（实测 503）**：冻结路由、注册资源、SKILL.md:136-138 都声明可用，运行实例 `creation-application.ts:256-330` 的 handler 表里没有它。属观察/监控面（疑 NL‑009「全面监控」遗留），**不占 NL‑010 首段**，请 MAIN 定归属。另注：`src/host/observability/event-snapshot.ts` 的 `projectEventSnapshot` / `readEventSnapshot` 与 `cursor.ts` 签名链都在，缺的是接线与 `filter_digest` 策略（该值是调用方提供并回显的，Skill 未说明 agent 如何取得它）。
2. **`agent-workbench-ui-v1.registry.json` 内部矛盾且过期**：同一操作 `review.part.describe` 在 `availability`（第 80 行）写 `BLOCKED_NO_PRODUCER`，在 `review_part_describe.availability`（第 117 行）写 `PERSONAL_V1_CONDITIONAL_REAL_PREVIEW_JOB_PACKAGE_AND_IMMUTABLE_RECEIPT`；磁盘上 `creation-application.ts:425-436` 已实现。请 MAIN 校正登记，本票未改该文件。
3. **实例级 health 与服务级 health 口径不一致**：P1 中 3 个 shared 服务 degraded，实例 `health` 仍为 `ready`。`start-runtime.ts:38` 用的是 `listening && productionReadiness().available`，而 `src/launcher/launcher-plan.ts:151-163` 的 `planInstanceHealth` 在任一服务 degraded/unknown 时应判 `degraded`。是否有意（共享服务不参与本机实例就绪）请 MAIN 明确，本票不下结论。
4. **NL‑010 `SCOPE.md` 曾在盘点开始时缺失**（`00_CURRENT_STATE.json:11-12`、`project-plan.json` 的 NL‑010 `current_checkpoint`、`06_NEXT_GOAL.md:3` 都指向它），现已在同目录出现；本报告按其「本机可复验的真实服务」口径对齐。
5. **能力登记闭集**：`capability-fingerprint.ts:3,12` 的 4 项闭集与长度断言会挡住任何新能力 id，需 MAIN 先改。

---

## 12. 未跑 / 未验清单（如实）

- 真实 Draqiva 生成：**NOT_RUN**（服务未起 + 需授权参考声 + 需 GPU）。
- ComfyUI / CosyVoice3 权重是否已装：**NOT_RUN**（未越界检查 Windows 侧 ComfyUI 安装目录）。
- `narralens_workflow_route_*`、`delivery.read`、`review.read` 等其它工具：**NOT_RUN**（本票只需服务与能力清单）。
- 任何生产源码 / 合同 / Skill 修改：**无**。
- 本票未做独审、未签任何阶段 PASS。
