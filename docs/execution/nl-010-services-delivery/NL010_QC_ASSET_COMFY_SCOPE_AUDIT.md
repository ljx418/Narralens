# NL-010 交付质检、附件与 Comfy 范围核对

日期：2026-12-12  
状态：范围核对证据；不代表 NL-010 整体关闭。  
候选工作树：`C:\workSpace\videoWorkLine\Narralens-agents\main-integration`  
WSL：`/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`  
branch：`agent-driven/main-a-integration`  
HEAD：`fe665c32c491d2acc526fa4f05d334e58e436841`

## 1. 结论

- 机器质检已覆盖快照/素材事实、渲染参数与上游固定版本、视频容器和编码、画面规格、帧数/时长、全文件解码、附属文件摘要/长度、必需角色及可选封面。错误或无法证明的事实均阻断；可选封面缺失是带理由的 `not_applicable`。
- 人工质量边界明确：画面审美、镜头是否贴切、叙事/事实论证是否成立、字幕语义、配音表达不能由 probe/decode 证明。本候选不把这些标成机器 PASS，集中人工验收仍留在 NL-014。
- 当前唯一生产 `warn` 来源是预检中的低可用磁盘空间（低于 2 GiB）。该阈值作为非阻断资源提示保留在 QC/handoff 中，不充当最低磁盘余量门。技术错误仍阻断；其他需要人类决策的内容 warning 仍需 MAIN 明确 disposition。
- 标题真实交付说明、封面附件读回、字幕/权利附件读取均有现存实现与测试证据。封面专项独审 PASS；标题真实 Host 测试通过；本轮附件/QC/preflight 定向测试 3 文件 / 37 测试通过。
- 当前本地清单的 6 个 Comfy 候选文件存在且摘要与既有只读盘点一致；2 个 `ComfyUI-aki-v2` 图像工作流记录路径不存在。没有任何候选工作流被登记为 Narralens 生产模板或执行；本轮没有调用 ComfyUI/GPU。
- 结论：完成了 R4 对 QC/附件/Comfy 的现状核证，但 NL-010 仍待本轮独审。无生产 Comfy 增量是现状，不被伪报为已接入功能。

## 2. QC 规则与处置边界

### 2.1 渲染前预检

| ID | 机器核对事实 | 不通过时 |
|---|---|---|
| `snapshot_identity` | closure 的 project、snapshot、source digest 与请求完全一致 | `block` |
| `inputs_local` | source/补充项是允许的本地相对路径、对象在快照内且摘要/长度匹配 | `block` |
| `inputs_rights` | 所有素材与补充项的已记录权利状态允许当前 intended use | `block`；个人非商业只允许相应声明，不升级为商业许可 |
| `inputs_complete` | 主原生入口、预期帧数，以及必需字幕/权利等 supplement 均存在 | `block` |
| `render_spec` | Host 支持固定 engine/version、MP4/H.264/AAC、合法尺寸和帧率 | `block` |
| `render_config` | digest 确实绑定 render spec、固定上游 SHA 与 renderer 参数 | `block` |
| `upstream_pin` | 固定 OpenFilm checkout 与 worker 摘要正确 | `block` |
| `output_space` | 可用空间可读且大于 0；低于 2 GiB 时产生资源提示 | 无法测量或空间耗尽为 `block`；低空间为 `warn` 并保留在 delivery handoff，不阻断发布 |

### 2.2 成片机器质检

| ID | 机器核对事实 | 不通过时 |
|---|---|---|
| `media_container` | 可探测且容器为 MP4 | `block` |
| `media_video_codec` / `media_audio_codec` | 视频/音频编码分别符合冻结规格 H.264/AAC | `block` |
| `media_dimensions` / `media_frame_rate` | 尺寸与有理帧率完全匹配渲染规格 | `block` |
| `media_streams` | 恰好一条视频流、一条音频流，不含未描述的其他流 | `block` |
| `media_frames` / `media_duration` | 帧数/时长与不可变原生文档一致，容差最多一帧 | `block` |
| `media_full_decode` | 固定单线程 FFmpeg 对所有流完整解码成功且无解码错误 | `block` |
| `supplements` | 每个交付 supplement 的实际摘要/长度与清关事实一致，承诺角色齐全 | `block` |
| `cover` | 按 manifest role 检查可选封面字节；缺失时为有理由的 `not_applicable` | 存在但摘要/长度不符为 `block` |

`warn` 不是 pass。一般需要人类判断的 warning 必须具有 MAIN 所持的决策标识；否则生成 `qc_disposition=block`，不发布交付包。`output_space` 是唯一例外：它只是低可用空间观测，不要求创作者决定是否忽略最低余量门；warning 原样保存在 manifest 中，Creator handoff 显示 `passed_with_warnings` 和提示。空间不可测或已耗尽仍是预检 `block`。工作台没有通用 disposition 操作；其他语义 warning 不会被自动放行。

### 2.3 机器无法验证、保留给集中人工审片的事项

- 镜头与旁白是否贴切、镜头节奏/覆盖率是否自然。
- 图表、流程图和概念图是否帮助理解、视觉层级与艺术质量是否达标。
- 事实与来源的实质正确性、推理是否公允、观点是否符合作者意图。
- 字幕在语义、断句、阅读节奏上的质量；仅检查字幕文件随包及完整性不等于字幕语义已验。
- 人声清晰度、语气、节奏和情绪是否合适；存在 AAC 音频流不证明声音可接受。

这些项目不能由 MP4 probe、摘要或全量 decode 替代，也不在本轮生成“人工通过”结论。NL-014 按用户要求集中验收。

## 3. 交付物、附件和未随包素材

| 内容 | 当前路径/角色 | 可读回/验证状态 |
|---|---|---|
| 成片 | `media.mp4`，manifest `media_ref`，现有 delivery download | 有正式下载路径；title E2E 通过生产 `delivery.handoff.read` 读回说明 |
| 字幕 | supplement，强制角色 `subtitles`，`.vtt`/`.srt` 可经白名单附件服务提供 | 必需角色、摘要/长度有机器校验；附件服务由 22 项测试覆盖；本轮不声称字幕语义通过 |
| 权利说明 | supplement，强制角色 `rights` | 必需角色、摘要/长度有机器校验；同附件服务路径；声明不自动证明上游权利真实 |
| 封面 | 可选 supplement，manifest 的 cover role | missing=`not_applicable`；存在时摘要/长度校验。真实 Host 重开后附件读回已有独立封面证据 |
| 标题 | 精确绑定最终简报/当前 Run 的创作者自述，写入 delivery handoff note | 标题来源绑定 E2E 通过；不是独立媒体附件 |
| probe/decode 证据 | `ffprobe.json`、`full_decode.log` 和 manifest QC refs | 是机器 QC 证据；不是普通 supplement 下载项 |
| 原生工程 | 包内 `native_film.html`、`native_source.json` | 随包生成；交付 manifest 的常规下载 refs 不把它们变成创作者附件按钮 |
| 原始下载素材/旁白源音频 | 作为快照渲染输入 | 不会因参与渲染而自动作为交付附件；需要显式登记为 snapshot supplement 才会进入附件 manifest |
| Comfy 生成结果/模板源 | 当前没有 Narralens 正式生产接入 | 本候选不自动带入交付；目录中存在不等于已登记、已执行或已获权利证明 |

附件可读回必须从已验证的 ready delivery manifest 获取 ID，再经现有 owner/project/session 与 CSRF 安全路由核验；调用方不能用路径指定任意文件。允许的媒体附件扩展名集合为 VTT、SRT、JSON、TXT、MD、PNG、JPG/JPEG、WEBP、PDF、WAV、MP3；此白名单表示可提供类型，不表示它们都已被当前交付承诺。

## 4. Comfy 候选现状复核

本轮仅读取路径、字节数与 SHA-256，没有执行任一 workflow、加载模型、提交 prompt 或启动 GPU。原始候选清单：`docs/agent-driven-v1/local-comfy-inventory.json`（原盘点时间 2026-11-08）。本次对仍存在文件重新计算的结果：

| ID | 路径 | 本次观察 | Narralens 状态 |
|---|---|---|---|
| `h3-ref` | `comfyui-ai-comic-workflows/workflows/api/01_H3_R2V_Character_Cinematic_5s.api.json` | 4,118 bytes；SHA `7471dadc4001b8260edb7c9fc27fa95474d470f304c97b186b45df0a86cc3d7f` | 未登记；未运行 |
| `h3-first-last` | `/mnt/c/workspace/videoworkline/comfyui-ai-comic-workflows/workflows/api/02_H3_FL2V_Storyboard_5s.api.json` | 3,807 bytes；SHA `757f6ccbae3364f300974b3e8471ab19be4e30127660376ac67625336b74831c` | 未登记；未运行 |
| `wan-i2v` | `/mnt/c/workspace/videoworkline/comfyui-ai-comic-workflows/workflows/api/03B_Wan22_I2V_Wrapper_LowMem_Smoke.api.json` | 4,158 bytes；SHA `d90f7789506350ee01595c32dc25af1f3e34a1b681a588d95de1d2a440f74cbe` | 未登记；未运行 |
| `rife` | `/mnt/c/workspace/videoworkline/comfyui-ai-comic-workflows/workflows/api/05A_Finish_RIFE_Prepare_30fps.api.json` | 1,654 bytes；SHA `f6e7dea30142d9c6ed9428cad31b7b177435c554c365549b71b4fa8e51113660` | 未登记；未运行 |
| `upscale` | `/mnt/c/workspace/videoworkline/comfyui-ai-comic-workflows/workflows/api/05B_Finish_Fast_AnimeSharp_1080p.api.json` | 1,338 bytes；SHA `121f834991b81b8f158726f48ccf22a095fbdf0805e6507651e07a0b3d054de3` | 未登记；未运行 |
| `seedvr2` | `/mnt/c/workspace/videoworkline/comfyui-ai-comic-workflows/workflows/api/06_Finish_HQ_SeedVR2_1080p.api.json` | 510 bytes；SHA `c868a1e01d31771f4c52b1a4776068352be6e54f94b84dce50e294c94234f385` | 未登记；未运行；自定义长任务节点需另审 |
| `image-6` | 旧 `ComfyUI-aki-v2/.../image_z_image_turbo.json` | 记录路径不存在，无法重算原摘要 | 未确认现位置；未登记 |
| `image-7` | 旧 `ComfyUI-aki-v2/.../（工作流）image_z_image_turbo.json` | 记录路径不存在，无法重算原摘要 | 未确认现位置；未登记 |

代码查询只发现 Draqiva/Comfy 健康状态读取以及其返回的 workflow version/hash 核验；没有 Narralens Comfy 模板 registry、模板到资产/任务的生产 dispatcher 或候选附件接线。contracts 中的通用 workflow/template 项明确标为 B blocked，不能把它误认作 Comfy 已接入。

## 5. 本轮执行证据

此前同轮已完成的真实标题交付链：见 `NL010_TITLE_DELIVERY_HOST_E2E_EVIDENCE.md`，最终结果为 1 file / 1 test passed，`pnpm exec tsc --noEmit` 和 `git diff --check` exit 0。中间两次测试断言失败均保留在该报告中；均为测试简报版本/Markdown 标题格式预期修正，生产实现未改。

本轮新增执行：

```text
pnpm vitest run --maxWorkers=1 --no-file-parallelism \
  tests/agent-driven/media/preflight.test.ts \
  tests/agent-driven/media/qc-cover-item.test.ts \
  tests/agent-driven/media/creator-handoff-attachments.test.ts
EXIT=0; 3 files passed; 37 tests passed; duration=12.09s
```

为移除低空间软阈值造成的发布死路，本轮将 `output_space` 从通用人工 disposition gate 中列为唯一资源 advisory：warning 保留在 delivery manifest/handoff；其他 warning 仍需要 disposition。验证：

```text
pnpm vitest run --maxWorkers=1 --no-file-parallelism tests/agent-driven/media/render-snapshot.test.ts
EXIT=0; 1 file / 22 tests passed

pnpm vitest run --maxWorkers=1 --no-file-parallelism tests/agent-driven/media/committed-render-phases.test.ts -t 'output-space advisory|warning that has no recorded decision'
EXIT=0; 2 matched tests passed; 72 filtered

pnpm exec tsc --noEmit && git diff --check
EXIT=0
```

封面 12 文件 / 98 测试、封面独立复核 PASS 的原始证据在 `NL010_COVER_GATE_NEUTRAL_IMPLEMENTATION_EVIDENCE.md` 与 `NL010_COVER_GATE_NEUTRAL_INDEPENDENT_REVIEW.md`。本轮仅因共享 `render-snapshot.ts` 的 QC gate 增量刷新 cover 清单中该文件 SHA；当前 cover 清单 SHA-256 为 `64d8d84299435546e6d0051836cad2faa4d331f467c94374ae2b365ab3e6f215`，50 项全部核对通过；此外重新运行 cover QC 测试 4/4。封面全链 12 文件测试未重跑。本轮没有执行全仓测试、浏览器、Comfy 或正式影片渲染。

canonical 相邻工作树 `Narralens/docs/execution/nl-010-services-delivery/R4_SLICE_ACCEPTANCE.json` 本轮只读，SHA-256 仍为 `10c730251eb81c2f71ce901f2807ef847d322ac507bd4a085df30a5a925069f1`；`stage_closed:false`、`human_acceptance:false`。原树未被修改。

## R4 冻结更新说明（2026-12-12）

本文件末尾原先记录的是本轮独立复核前的 canonical 状态，保留该历史记录。复核后，R4 接受记录已登记原三项范围及其对应证据：`Narralens/docs/execution/nl-010-services-delivery/R4_SLICE_ACCEPTANCE.json` 当前 SHA-256 为 `03dc0ba510152e85d9c492053670c5bc66491a0605b6d4668baa6d7469eec61e`，`remaining=[]`、`independent_review_pending=true`，且 `stage_closed=false`、`human_acceptance=false`。此更新只登记证据，不表示独立复核通过或阶段关闭。

## R4 阶段状态更新（2026-12-12）

R1 技术证据独立复核已 PASS（BLOCKER=0 / MAJOR=0 / MINOR=1），复核记录为 `NL010_R4_INDEPENDENT_REVIEW_R1.md`。canonical R4 当前 SHA-256 为 `22215ad48799f7f34e775056bb0e865ad6eebe29e14af798ce7637bee3c45e5a`，`remaining=[]`、`stage_closed=true`、`human_acceptance=false`。该状态仅关闭 R4 技术阶段；人工成片验收仍计划在 NL-014 集中进行。
