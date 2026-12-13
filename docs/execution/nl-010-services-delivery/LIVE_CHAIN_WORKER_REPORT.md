# NL-010 · 真实工作台与交付联验 · 实施者报告（最终）

- 任务 `task_d43749afa54e` / 派发 `ctx_a20950e0a1a9` / 终端 `term_30a004aaca0ed91b89e4e6ad234a70a7`
- 工作树 `C:\workspace\videoworkline\Narralens-agents\main-integration`（分支 `agent-driven/main-a-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`）
- 证据根目录（Windows 可直接打开）：`C:\workspace\videoworkline\Narralens\docs\execution\nl-010-services-delivery\live-chain\`
- 证据索引：同目录 `EVIDENCE_INDEX.md`（105 个文件，逐个字节数与 SHA256）
- 结论：**本票链路已从真实工作台入口跑到正式交付并独立验证**。过程中两次预览被生产规则拒绝；第二次是生产缺陷，由 MAIN 修复后本票按同一 run 做受控重试完成。
- 本报告**不含任何凭据**，**不代签人体验收（NL-014）**，**不自签独立外审**。

## 1. 本票实际跑通的链路（真实执行，非模拟）

临时运行时（WSL 侧，非 Windows 路径）：`/home/administrator/.local/state/nl010-live-d43749afa54e/runtime`，
Host `instance_23fcd98b04cea462f069fd9a9c6fff8e`（最终 generation 3），工程 `project_d0d9e3eae3eb4169b24b0b0c382d3b3f`，
唯一活 run `run-43739bfc-f69a-4bb7-936c-be344ccbf215`（最终 `completed`）；被放弃的第一个 run
`run-43ca1442-f22b-4eed-a8ce-80a9f7d629c0` 已取消。

| 步骤 | 真实动作 | 收据 |
|---|---|---|
| 1 | 临时 runtime 启动、指纹、workbench ready、close/open、health + 两跳 loopback | `step1-runtime-probe.json` |
| 2 | 正常入口建 intake | `step2-intake.json` |
| 3 | headless Chromium 在真实 M5 工作台点「确认以上创作内容」一次 | `step3-intake-confirm.json`、`evidence/step3-intake-confirmed.png` |
| 4 | `project.create` + bootstrap；生成前基线（revision 1、素材 0、旁白台账空） | `step4-project.json` |
| 5 | 工作台入口提交一次短旁白 → 候选 ready | `step5-narration-candidate.json`、`step5-receipt-correction.json`（OWN 更正） |
| 5b | 新浏览器上下文重开工程、同键再读：1 个上游任务、台账 4 行不变 | `step5b-reopen-same-key.json` |
| 6 | 工作台「素材登记」表单登记候选并声明 | `step6-registration.json`、`evidence/step6-registration.png` |
| 7 | 真实台账 / 候选 / 独立 ffprobe 对账；生成前后清单 | `step7-reconciliation.json` |
| 8 / 8b / 8c | 按实测语音排镜头与字幕、挂素材、content relay、`workflow.run.prepare`；补 28 条 `subtitle_cues` 后重排 Storyboard 并准备第二个 Run；取消被放弃的第一个 Run | `step8-prepare.json`、`step8b-prepare.json`、`step8c-first-run-cancelled.json` |
| 9 / 9b / 9c | 受信任 UI 授权三次（第一个 Run、第二个 Run、样片被拒后的重新授权） | `step9-authorization.json`、`step9b-authorization.json`、`step9c-reauthorization.json` |
| 10 / 10b | `workflow.run.start` + `task.prepare`（`assemble_draft` / `sample` / attempt 1）两次，均在预览处被拒 | `step10-run-started.json`、`step10-sample-job.json`、`step10b-run-started.json`、`step10b-sample-job.json`、`step10b-sample-failure.json` |
| 10c | MAIN 修复后同一 run 的 **attempt 2**（不重合成、不填充 WAV、不建新 Run）→ 审阅包就绪 | `step10c-sample-job.json`、`step10c-sample-review.json` |
| 11 | 样片独立验证 | `step11-sample-verified.json` |
| 12 | 受信任 UI「确认并采用」一次 | `step12-adoption-ui.json`、`evidence/step12-adoption.png` |
| 13 | `change.apply` 采用、`render_snapshot` 正式渲染、`delivery.read`、同键重放 | `step13-adoption.json`、`step13-delivery-job.json`、`step13-delivery.json`、`step13-delivery-replay.json` |
| 14 | 浏览器取得交付说明与 MP4 | `step14-delivery-ui.json`、`evidence/step14-delivery-ui.png` |
| 15 / 15b / 15c | 交付 HTTP 事实、Job 只读清单与计数、完成后在新进程重读 | `step15-http-checks.json`、`step15b-job-facts.json`、`step15c-reopen-read.json` |
| 16 / 17 / 17b / 18 | 阶段停机盘点、本次 Host/浏览器版本摘要、重启后 Run 事实、交付后最终对账 | `step16-parked-state.json`、`step17-host-versions.json`、`step17b-run-after-restart.json`、`step18-final-reconciliation.json` |
| 19 / 20 | 证据索引、结束时只停本票进程 | `EVIDENCE_INDEX.md`、`step20-final-stop.json` |

## 2. 两次预览拒绝与 MAIN 的修复

**第一次（第一个 Run，已取消）** — 预览 4 秒即失败，`CAPABILITY_UNAVAILABLE`，无 renderer_code。
原因：我的第一版 Storyboard 既没有镜头 caption 也没有 `subtitle_cues`，装配出的 prepared source 为
`"subtitles": []`，`src/host/render/preview-prepared-source.ts:493` 在任何渲染之前就拒绝没有字幕源的 prepared source。
这是生产合同的正确行为，**是我的输入缺失，不是代码缺陷**（`step10-sample-failure-diagnosis.json`）。

**第二次（当前 run，attempt 1）** — 补齐 28 条 `subtitle_cues` 后预览真实渲染 171 秒
（`07:32:24.162Z` → `07:35:15.353Z`），随后被 `REVISION_CONFLICT` 拒绝
（`job_7a5e762c9a5040dc949d1cc480c189a8`，`terminal_reason=PREVIEW_FAILED`）。同一条旁白 WAV 被两条生产规则量成两个帧数：

| 规则 | 位置 | 结果 |
|---|---|---|
| 登记：整数上取整 | `src/host/agent-driven/local-media-probe.ts:188` | 1 895 520 samples @24 kHz = 2369.4 → **2370** |
| 计划：draft 必须等于登记帧数 | `src/host/render/native-draft-plan.ts:145` | Storyboard 与计划 **2370** |
| 预览：解码后 `Math.round` 必须等于计划帧数 | `src/host/render/preview-prepared-source.ts:203-204`（修复前） | round(2369.4) = **2369 ≠ 2370** |

实测数字与三条规则的 file:line 见 `step10b-preview-conflict-diagnosis.json`。本票把它升级给 MAIN
（`msg_6f80400076d2`），MAIN 决定由独立窗口修复并补回归（`msg_c8be73f2325c`、`msg_b551d1781b9a`）。

**修复后的字节**（本票只读核对，未修改）：`src/host/render/preview-prepared-source.ts:210` 改为
`ceilAudioFrames(sampleCount, sampleRate, fps)`，新模块 `src/host/media/audio-frame-rounding.ts`
用 bigint 做精确上取整。Host 从源码经 `tsx` 启动，重启即加载。

**可诊断性缺口（仍然存在，如实记录）**：失败的预览收据只保留 `error_code`（以及存在 renderer 时的 `renderer_code`），
渲染产物在失败时已删除，因此无法从 Host 自身记录判断是视频探针还是旁白探针拒绝了那一次渲染；
旁白探针的违规是独立可证的。

## 3. 续跑中的一次能力阻塞（已处置，非代码缺陷）

按 MAIN 批准重启到 generation 2 后，五项能力（`clip_prepare` / `snapshot_render` / `qc_inspect` /
`delivery_package` / `research_workflow`）一度 `blocked`，`health=degraded`，理由
`personal_executor_source_changed_restart_required`。原因：`src/host/agent-driven/personal-capabilities.ts:40-41`
在 readiness 时重读每个 descriptor 源文件并与构造时的哈希比对，而另一窗口（R3 旁白恢复）在我的 Host 构造之后
改写了 `src/host/agent-driven/creation-application.ts`（descriptor 源之一，07:48:16Z），随后 07:49:27Z 还有写入。
处置：观察源码树 45 秒无变化后**只重启一次**（generation 3），能力全部恢复 `available`；
本票未修改任何生产文件，也未循环重试。版本摘要见 `step17-host-versions.json`
（Chromium `Google Chrome for Testing 156.0.8078.4`）。

## 4. 交付与验证事实

**样片（attempt 2）** — 审阅包 `review_792a33b50d4c85bdb397090414c1f7c69efc9819dad08225`，
`output_digest d060d9f549aa389c…`，五个 part：`preview`（2 482 588 字节）、`narration`（3 791 084 字节，
SHA256 `dbf565590276faa3…` 与登记素材逐字节相同）、`subtitles`、`shot_summary`、`rights_quality`。
独立验证：解码 2370 帧 = 计划 2370 帧，79.000 秒，完整解码无错误，恰好一条 AAC 音轨，
登记候选与样片音轨的包络互相关 **1.0、lag 0**（`step11-sample-verified.json`）。

**采用** — 受信任 UI「确认并采用」一次，`accept_and_adopt`，`impact_id imp_2325ef818c98454791d7cf41e0adfdc1`；
`change.apply` 后工程 revision 1 → 2，快照 `394607832b1c672b…`（`step12-adoption-ui.json`、`step13-adoption.json`）。

**正式渲染与交付** — `job_c9a9b4d49f1d4044ae02736ee254dacf`，`delivery.read` 为 `ready`、`qc passed`，
`download_ref dl_7bc2a90229495f10a5162a4e4b7cbd56`，`published_at 2026-12-08T07:58:40.621Z`。
成片独立验证：2370 帧、79.000 秒、完整解码无错误、恰好一条 AAC 音轨、旁白包络互相关 **1.0、lag 0**
（`step13-delivery-verified.json`）。

**浏览器** — 新会话从入口进入工程，「成片与导出」卡片为 `ready`；「保存 MP4」实际下载
3 020 879 字节、SHA256 `e25fc123cdb965cb…`，与交付记录 `media_ref.sha256` 一致；
「下载交付说明」实际下载 2 787 字节、SHA256 `afee5b8a93da8b0d…`，与 Host handoff markdown 一致
（`handoff_digest 4216b2265d8bae1d…`）。

**HTTP 事实** — 无凭据读取被拒 **401**；`Range: bytes=0-1023` 回答 **206** 且 1024 字节与浏览器 MP4 前缀逐字节一致；
完整读取 **200**、3 020 879 字节（`step15-http-checks.json`）。

**重开** — 浏览器侧由 step 14 的新会话覆盖；进程侧由 `step15c-reopen-read.json` 覆盖：
交付 `ready`、run `completed`、revision 2、节点 `definition/sample/delivery` 全部 `succeeded`、无活动 Job。

**Job 计数** — 本工程共 8 个 Job（4 `snapshot_publish` + 4 `render`；6 成功、2 失败且失败记录保留），
24 条 Job event；交付发布之后**没有新 Job**；同键重放 `task.prepare` 返回同一 Job
（`step15b-job-facts.json`、`step13-delivery-replay.json`）。

**最终对账** — 相对「生成并登记之后」：revision 1 → 2（唯一变化就是采用），登记素材仍为 1 个且
SHA256 未变，旁白台账仍为 1 个任务 / 4 行（`step18-final-reconciliation.json`）。

## 5. 已验证 / 缺项

**已验证（真实执行并留证）**
- 临时 runtime 唯一实例、工作台入口、健康与两跳 loopback。
- 真实工作台入口下的 intake 确认、工程创建、候选生成、同键重读（上游任务数与台账行数不变）、素材登记。
- 真实台账 / 候选 / 独立 ffprobe / 登记回读四者一致；生成前后与交付后两次清单对账。
- 按实测语音（31 处静音、64.396 s 有声）排出 6 个镜头与 28 条字幕。
- 授权（三次，均为受信任 UI 控件）、Run 启动、样片 attempt 2、审阅包、受信任 UI 采用、`change.apply`。
- 正式渲染、交付 `ready` 且 `qc passed`、浏览器取得交付说明与 MP4（与交付记录逐字节一致）。
- 独立解码、帧数、单一音轨、**新旁白确实出现在样片与成片的音轨中**（包络互相关 1.0）。
- 无凭据读取被拒、Range 206、完整读取 200、重开读取、Job 计数与同键重放不产生新 Job。

**缺项（NOT_RUN）**
- 人体验收（NL-014）与独立外审：均未做，也不得由本票代签。
- NL-009 产物仅作回归：本票未跑 NL-009 回归。
- 跨工程或错误凭据的拒绝：只测了「无凭据」这一种拒绝（401）。
- 同主题的**第二次旁白合成**未做（禁止重合成）；已证的是同键重读不产生新的上游任务。
- 共享工程未被修改的快照比对未做；本票只证明未触碰本票端口与进程、共享服务 `127.0.0.1:8188` 仍应答。

## 6. 资源状态（结束时）

- 本票 Host 已通过 launcher 停止：`instance_23fcd98b04cea462f069fd9a9c6fff8e`，最终 generation 3，
  本票端口已关闭，本票进程数 0（`step20-final-stop.json`）。
- 本票合成服务 8196 / 8097 全程未在正式渲染时运行；本票浏览器实例均由各自脚本关闭；无后台轮询任务。
- 共享服务 `127.0.0.1:8188` 仍应答（200）且本票未触碰。
- 临时 runtime 与临时工程保留（`host.sqlite` SHA256 前 16 位 `c949af83ae8b3b34`），供续跑或复核。
- 机器上另有窗口在 `/mnt/c/workSpace/videoWorkLine/Draqiva/experiments/...` 运行其自身实验进程，本票未触碰。

## 7. 声明

- 本票**未修改任何生产文件**。`preview-prepared-source.ts` 的修复与新模块 `audio-frame-rounding.ts`
  来自 MAIN 的窗口；`creation-application.ts` 等 R3 改动来自另一窗口；工作树当前有 107 条 dirty 路径，均非本票所写。
- `docs/execution/nl-010-services-delivery/live-chain/` 下全部为本票新增薄验证脚本与不含凭据的收据/证据。
- 未使用真实用户声档；旁白为本票隔离合成（Draqiva CosyVoice3）。
- 本报告是实施者报告，**不是**验收结论；代码审查、真实服务、联验与 NL-014 人体验收各自独立结论。
