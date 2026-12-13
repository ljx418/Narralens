# NL005 六章全片：研究生产接缝只读审计

审计日期：2026-12-04。审计者：独立只读 reviewer。结论：现有生产架构有研究固定流程及当前 ExplainerScene 编译/Verifier 闭包，**尚不具备把旧六章计划不经转换直接投入正式全片生产的资格**。下列是具体接线工作与证据边界，不是长片通过证明。未修改生产、数据库，未启动服务、浏览器、测试或媒体任务；仅写本报告。当前 r7/83 秒已接受工程必须保留，新长片需真实新建业务工程。

## 1. 启用开关与真实启动链

- `tools/start-agent-runtime.sh:1` → `tools/agent-runtime.ts:9` → `src/launcher/local-runtime-ports.ts:45–58` → `src/host/agent-driven/start-runtime.ts:33`。owned launcher 持锁、继承 `process.env`，Host 只有 `NARRALENS_ENABLE_RESEARCH_PROFILE==='1'` 才传 `enableResearchProfile:true`。环境变量不直接来自客户端请求。
- `tools/launch-personal-v1.sh` 通过 `systemd-run --setenv` 只显式传 PATH、delivery root、local-assets root；没有显式转发 research 开关。仅在调用终端 export 不能保证 systemd user service 得到它。`status` 成功也只证明已有 Host 活着，不重新配置已有进程。
- `creation-application.ts:128,149,167,174–190,214,220` 将同一 flag 传播至 creation/schema、Workflow、TaskGate/TaskApplication、Source、Preview、Capabilities 和 CreativeService。启用时做原 DB research schema composition；没有另一 DB/Job 队列。
- 判定应取实际 `/instance` 的 `cp-a0-r4+research-v1`、`research_workflow.available` 以及 executor readiness；`research_intake.available` 单独不表示能执行。MAIN 已报告当前 gen54 实测仍为 `cp-a0-r4+research-intake-v1/content_storage_only_execution_profile_unavailable`；本审未自行调用服务，不将该消息冒充独立 HTTP 采样。

最小接线：launcher 显式 opt-in 传环境；idle、无在途 Job 时正常关闭/冷启同一 owned Host/DB，保留原工程。禁止借换数据库、复制 grant、覆盖 r7 或只改 intake 标签来制造“研究已启用”。开关变化后重新核真实 capability/config identity。

## 2. 实际内容合同与研究阶段

`creative/execution-profile.ts` 的 `RESEARCH_PLAN` 固定为 definition → sample → first_chapter → chapters → delivery；template=`personal-research-film` v1，execution digest=`1ea58843a3acd145b36adca1038fcece4c72e239ce5cd0a668da665a6464961c`，30fps、总帧不超过108000。`chapters` 是**完整稿**的一个 stage，不是六个独立 chapter Job；不存在本轮可假设的动态 chapter DAG、skip 或补丁流水线。

`agent-driven-types.ts:6,68–74` / schema `$defs.ResearchBrief,ResearchInputs,RunPrepare` 要求：

1. ResearchBrief 的 `intake_profile=chaptered_research`，保留 conversation_content/conversation_digest，duration 与其 intent target_duration 一致；`assertBriefConsistency` (`creative-service.ts:1137`) 重算 conversation digest、校对材料 ID 引用、material_strategy 的 asset IDs / narration / style digest。任意历史 plan JSON 不是 Brief。
2. 三个角色各有同项目不可变 `script_ref,storyboard_ref,narration_asset_id`；全稿 narration 必须等于 Brief narration，三角色音轨都在 Brief 的 local_asset_ids。RunPrepare 的 input_refs 精确等于三个角色 refs 的去重并集；真实 style_ref、intake/content decision、input closure、RunScope 与真实 UI grant 仍需原链产生。
3. `research-inputs.ts:16–51` 逐条查实际 artifact version/kind/digest，first paragraphs 严格为 full 的**真前缀**且不能等于 full；sample 为 first 的非空前缀（可等于 first）。first_chapter_paragraph_ids 精确相等；镜头不但按段落筛选，还须有序前缀逐字相等；字幕 cues 为全稿相应段落的绝对帧前缀，不是任意片段挪回零点。
4. `created-task-gate.ts:64–86` 按 step 只接受该角色的两个 refs；研究总帧1..108000（短片仍1800..5400），delivery 必须已提交 source。`created-draft-processor.ts:121–148` 按 stage 选真实角色 narration，再经原 registry / Assembler / Verifier。
5. `native-draft-plan.ts:143–180` 每角色 narration 必须恰好覆盖该角色镜头总帧，不trim、不retime。显式 cues 与 shot caption 不能两套同时存在；cue 文本须覆盖实际 Script 文本、落在所属段落连续镜头覆盖内。旧 ASR 对齐是计划输入，不可因此声明精确听感/强制字级对齐。

因此已接受的 83 秒质量基线只证明 Recipe/运动/画面能力，不自动成为全稿 sample；只有其实际 Script、shots、cues 恰为拟用全稿开头时才能绑定。需要选择完整开头若干段，不能把中间工业片段或整个全稿重命名 first_chapter 绕门。新真实项目必须重新登记实际资产、发布版本并授权；旧项目 ID/rights/grant 不移植成新项目权力。

## 3. 必须补齐的 ExplainerScene 跨阶段前缀绑定

**P2，真实语义缺口：** `research-inputs.ts` 比较 paragraphs/shots/cues，完全不读取 `explainer_scenes`。构造同 shots/cues 的 sample/first/full，而令 full 的相同 shot 图解删除、改变数字、来源或 reveal，当前函数不会因图解不一致拒绝。后续当前 planner 会逐阶段核安全/音轨绑定，但不证明 sample 与 full 图解语义一致；不是任意 JS 漏洞，也不是后续 full review 不存在。

最小正确比较：以每阶段有序 shot IDs 从 full.explainer_scenes 提取期望场景，保证场景的存在/缺失/顺序和完整场景内容一致。双方**仅去掉** `timing_binding.narration_sha256` 与 `timing_binding.subtitle_cues_sha256` 两个角色派生值后做 canonical 等同；保留 binding 存在形态、`shot_start_frame`、scene/shot/paragraph IDs、duration、recipe、raw SVG/backend/source hash、claims、layers、reveals、DataMagic rows/row_frames、位移等全部字段。前缀不改变 shot 起点，不能忽略 shot_start_frame。不要只比较 scene_id 或剥除整个 timing_binding 后不再校验。

各角色仍须独立调用当前 `planNativeDraft` 对真实 registry audio.sha256、实际累积 shotStart 和该角色 canonical cues digest 联检**完整 binding**；剥离比较只是证明跨角色同语义，不能替代真实派生值验证。测试需覆盖改变源/数字/reveal、删scene、添scene、错起点拒绝，以及不同角色合法 audio/cues SHA 通过。不要要求整个场景逐字相等而使合法不同音轨/字幕摘要无法绑定。

当前同一入口已支持图解：`native-draft-assembler.ts:49,74,110–112` 编译 scene、按需写受控 DataMagic runtime 和 source sidecar；`prepared-draft-verifier.ts:210,229–238` 重建实际计划，逐字复核 page、runtime、sidecar、精确文件闭包。研究 worker 走该同一入口，无需新增 renderer、frame clock、外部页面路径或任意 JS 字段。源页 ready/安全区/seek 检查仍应逐场景实际运行；83 秒通过不能覆盖新增全片 scene。

## 4. 旧六章资产的具体不兼容与最小媒体转换

旧 `full-film-review/review-result.json` / `delivery-audit.json`：39095帧、1303.1667秒、1920×1080/30、6章、448字幕、完整解码，master SHA=`0c313f3950caaa33c9ad64b3ad862b5d324552edca7e3b3479d05fee460ca55d`。该 README 和结果明确 SOURCE_ONLY、formal_workbench_run_acceptance=false、human NOT_RUN。它是可保留/核对的历史素材与粗剪，不是正式 research Run 已通过。

本审从 `full-film-preparation/render-plan.json` 轻量解析：172 clips，章节镜头数24/29/35/25/27/32，14个源视频；六章 Script 共43 paragraphs（7/7/8/6/7/8），voice-unit-plan 有86 units。现有合同：Script≤128段、Storyboard≤128镜、subtitle_cues≤512、explainer_scenes≤32、Brief local_asset_ids≤64；单镜/scene≤18000帧。448旧 cues/43段/39095总帧分别可落在上限内，**172镜不能直接落合同**；全片新增字幕/图解需再计数，不能只看时长小于一小时。

更直接的媒体语义：旧 clips 有 `source_offset_seconds`、`crop` 和 layer timing；当前 StoryboardShot 无 offset/crop，`native-draft-assembler.ts:78–80` 与 `native-draft-entry.ts:11` 总是 `<video ...#t=0,duration>`、object-fit contain。直接把14源资产 ID填进去会反复播放开头，丢掉旧镜头选段/裁切；旧 PNG layer 也不会自动变成可编辑 Recipe。不能丢字段后称保真移植。

最小无生产IR扩展方案：作者准备可追溯的**仅背景**阶段/段落媒体，将实际选段、必要裁切及实拍切换先变成从零开始的有限视频资产，图解和字幕保留当前 native 可编辑层；例如按43段落聚合可同时控制128镜及64资产上限（还需计三角色音轨、实际旁白切点与scene切分；不是保证43一定足够）。所有派生视频记录源 SHA/区间/crop/输出 frames/rights，不可把已烧录旧图解字幕的 c01.mp4 整体当新背景而产生双图/双字幕。段落长镜须检查18000帧上限；为毫秒trim准备当前 planner 要求的合法尾 handle。

若创作必须维持172独立可编辑实拍镜头，应显式提出合同容量及受控 source trim/crop 的最小扩展，覆盖 Assembler、Verifier、native重建和真实边界回归，而非在文档旁路塞 fields。该选择属于后续实现范围，本审不自写生产补丁。

声轨优先复用六章原 wav，按已验证采样/帧预算组合全稿、第一章和严格开头 sample，记录派生关系与新SHA，不重新TTS、不提速。脚本旧 `render-full-film.py:79–88` 曾组合 full-narration.wav；是否仍存在且适合当前业务输入要实际核文件/音频帧。每章 alignment cues 加章节整数帧累积偏移，保留448单行字幕后核实际 Script 文字规范化，不依赖旧脚本路径或声学推断。六章 wav 与14源存在由 MAIN 已核，本审未重新大文件hash/ffprobe，不替代实际新registry receipts。

## 5. 长片预算、租约与缓存的真实支持

- `created-preview-worker.ts:43,181,189`：30秒lease、约10秒heartbeat；render 默认1800000ms。`created-task-worker.ts:31,68–71` 默认同样30秒lease并持续renew，失租abort；lease不是30秒最长Job，也不是故意把lease延至3小时即可解决长片。
- `render-snapshot.ts:80,396` 正式默认30分钟；`CreatedRenderProcessor.Options.timeoutMs` 存在并传入服务 (`:84`)，但当前 `creation-application.ts:179–183` 没给它，Preview亦未传自定义timeout。`start-runtime` 也无研究渲染预算环境。最小应为可信Host-only、有界、research模板专用预算选择；短片保持既有30分钟，不能新增客户端任意timeout/改pin/降QC。
- **P2，预算联动未解决：** `fixed-workflow-service.ts:266` 默认Run grant3600秒；`created-render-processor.ts:74–78` 的后置fence仍走 `guardExecution(kind:action,snapshot.render)`；`execution-guard.ts:464–487` 普通动作严格expiry。历史已完成review例外仅 narrow effect，不赋予继续编码/发布权。把timeout设3h，不等于1h授权之后Job可发布。需明确且有界地设计长片授权期限/在途完成资格，保留撤销/取消/身份/scope与lease校验，并实际测跨expiry边界；不可直接把completedReview例外挪到普通dispatch。各阶段开始时也须有有效真实授权。
- 正式路径是 `CreatedRenderProcessor` → `SnapshotRenderService` → `NativeRenderer` → pinned worker。worker 单workers/单threads、seekable=false (`openfilm-render-worker.mjs:251–267`)，没有本轮可依赖的分布式或章节并发；preview为等帧全长度960×540代理 (`personal-preview-profile.ts`)，最终1920×1080。30min甚至3h是否够要受资源守卫的真实样片/首章测量，不能从媒体时长推定。
- SOURCE复用有：`created-draft-processor.ts:139–144` 对同Job已完成prepared fact走 `proveExisting`、重新验证registry/源闭包。它不是跨stage任意复用、不代表免preview/免最终编码。
- 正式渲染有确定delivery/package keys和发布去重 (`render-snapshot.ts:354–365,632`)，不等于分段编码缓存。该当前processor直接构造SnapshotRenderService，每次到native_renderer.render；没有连接仓库 `CommittedRenderPhases` 的encoded/QC事实复用。旧 `render-full-film.py` 有按clip/chapter输入hash复用完成缓存，且会删除owned regenerable clips；那是离线粗剪脚本，不是当前正式Job或全片局部重编码能力。不能把旧章MP4/83秒导出复制进正式delivery当新Job成功。
- 任一局部图解变更，当前正式路径仍整片编码；暂停/Host重启后的lease/reconciliation不等于断点续码。预算或资源stop保留原失败证据，确认owned树清空再依原重试合同继续，不增第二Job表/SQL修状态。

## 6. 建议实施顺序与防假绿检查

1. freeze现有代码/83秒/r7；建立独立长片候选目录和真实新工程。先静态生成三套Script/Storyboard、阶段音轨/cues/scene binding、素材派生台账，校数量/字节（HTTP body上限 `agent-http-router.ts:17` 为1MiB，32个raw SVG不能假设一定装得下）。
2. 最小生产接线限research启动转发、可信有界预算及授权时效、图解前缀比较；有必要才扩媒体接口/容量。每项保留短片旧行为和负例，不混入新clock/renderer或旧source直写。
3. 真正启用后实际新项目登记/immutable publish/RunPrepare；sample→真实审片/采用门→first_chapter→真实审片/采用门→full chapters→真实最终门，不能仅任务states成功省略原UI授权、Coordinator和源/快照事实。最先可测的首章不是把全稿伪装样片。
4. 每个新scene过当前Compiler/ready/正逆seek与实际Worker+Verifier闭包；全片每章在实际实拍背景下看语义、单位/数据/时间、单行字幕、过程运动。画面时点截图不是连续视听或人耳。
5. 正式交付要求实际Job、committed snapshot/source、renderer正常退出、full decode精确总帧、QC/ownerHTTP实hash、冷Host持久重开native loaded；最终整片集中人审与本审分开。旧fullfilm的两处ASR低相似度及9处示意/占位镜头不能在升级中消失于文档。

证据资格：NL003 `nl003-research-execution/diagnostic-181s-proof.json` 明示 synthetic工程诊断：181秒5430帧、320×180、sine音频、tests-only UI confirmations、human=false；可证明旧研究生产stage/ref/first-chapter门及实际导出曾跑通，**不证明21分钟中文旁白/1080p/新Explainer/普通用户无辅助UX**。本报告不签NL005全片完成、V1、发布题材或人验。

## 7. 读取版本与文件 SHA256

Git HEAD为 `fe665c32c491d2acc526fa4f05d334e58e436841`；工作树非干净，HEAD不能代替候选字节。下列为本次读取后记录的文件hash；后续MAIN生产改动应按新hash复核。本报告是改前研究接缝审计，不接受后续代码变动自动继承结论。

| W 文件 | SHA256 |
|---|---|
| `tools/start-agent-runtime.sh` | `840a9e2b94fd6ce08720a1605d10d141f9e7d84b8d698d561c7921426fd5cc31` |
| `tools/launch-personal-v1.sh` | `28a223d4a36cbb88ff1669d53606af71b84b47272b58947ceb5594ea2b26abae` |
| `src/launcher/local-runtime-ports.ts` | `bf885c40271d7a73a772cbdafffa798b5cc143dbaa383fd43c19ec4117885f0d` |
| `src/host/agent-driven/start-runtime.ts` | `09d5b4c6b26d2a01d1b6277e9c0778ebb211dc706a3eb3d55dd8fed6da4b91ad` |
| `src/host/agent-driven/creation-application.ts` | `a2de314a6c12bec26141a7b381a1617afa8513bd19a864835d5190d44e7880aa` |
| `src/host/creative/execution-profile.ts` | `24199502f872b5aba3fb2c5631fdac73debe7f95f4b4cdea29c08afacf7a5bd2` |
| `src/host/creative/research-inputs.ts` | `06186bdb68fec9c09cbcdee6df8315eabc9721805195929ae65e6dc2b1fba12d` |
| `src/host/creative/creative-service.ts` | `7e0d1dbbbf293bf6b645e8133661653c988e596ba40cd0d89a87214425ead7fa` |
| `src/host/creative/fixed-workflow-service.ts` | `1e0189d2bee196a99d73b6c2a069d0cadab037f554c5247f57c1da541baa3eff` |
| `src/host/creative/execution-guard.ts` | `088f0ef19f3518d964c239ead63e90144303e500f9633e7469dcbfab9f85924a` |
| `src/host/agent-driven/created-task-gate.ts` | `45c0e7c69ee437d39a5712ea1d47d213da280bcb18fb8561e09dbca7608a6773` |
| `src/host/agent-driven/created-draft-processor.ts` | `b37d237744c5be0d517bd51b581c9e7f6902b0f67b7c2ea87794cc117eb62126` |
| `src/host/agent-driven/created-preview-worker.ts` | `2576b23db2a66d5897931e7f9ad1cc553a86123e1bc1c168a800961b9ae5c54a` |
| `src/host/agent-driven/created-render-processor.ts` | `4951ebd80de71629c130a45f692ad808ac1f931b2d17ffb9ec3603e2272f419c` |
| `src/host/agent-driven/created-task-worker.ts` | `79f141851e449a6e5dfc2139c78a511f62c0f99a6843eb58649c86627d91692f` |
| `src/host/agent-driven/prepared-draft-verifier.ts` | `5502bd676d9dfe495693b26d7d3525a1f817a071ba7c456a293be823731228d8` |
| `src/host/render/native-draft-plan.ts` | `20fca796ba47b4067e0bc26a3ca8b7607470f6b23393e56f7dc5db8695d8432b` |
| `src/host/render/native-draft-assembler.ts` | `00a933365fde06fa56cd077bf60c9877eaf6b38636738cd581bdb119c6713bd4` |
| `src/host/render/native-draft-entry.ts` | `cc1ffa2b3d85be5ef6645d1e8a2044989cf71d2baf40f85e65638b974566add0` |
| `src/host/render/render-snapshot.ts` | `7101725fdadf4cc970bffadba4a1903fe7c65a096587515a52ab5b3dbc506475` |
| `src/host/render/openfilm-render-worker.mjs` | `66ad326248c42acb3a633e6e68512da55f042827bf232562565f4d07aa2e2ae9` |
| `contracts/agent-driven-a.schema.json` | `be598a507da71aae988a610e7732e810554ea51c167591d74c1d1f8eccfa7894` |
| `src/contracts/agent-driven-types.ts` | `798d84b31cc7d7cb03d84666d8ea8ddfba3b60d47d284e51d866faeef4c3b7b1` |

| B 证据 | SHA256 |
|---|---|
| `docs/execution/chat-to-video-v1/nl003-research-execution/README.md` | `0f4dbf5270de81d855004d0fa9175c685a2bbc3a44f39826ff6dbad216c8b654` |
| `docs/execution/chat-to-video-v1/nl003-research-execution/diagnostic-181s-proof.json` | `c21caa126c28d4e5355898be6f4d862b83688c8aecdabbc186f6f85fef5a2d6e` |
| `docs/execution/chat-to-video-v1/inputs/china-us-2040/full-film-preparation/render-plan.json` | `f181fa0816daa3567bb68b8ef79d0fc68db8ec1979f3c0921233b22b66b1e6bf` |
| `docs/execution/chat-to-video-v1/inputs/china-us-2040/full-film-preparation/render-full-film.py` | `94f0e96196d88e6fe5eee71c54a8e60e012dbbcf27611e787aac5884f70e4798` |
| `docs/execution/chat-to-video-v1/inputs/china-us-2040/full-film-review/review-result.json` | `11d9da4ce03e0589a0132035054b90e82beea823e7e9ca4112be787b299efc2a` |
| `docs/execution/chat-to-video-v1/inputs/china-us-2040/full-film-review/delivery-audit.json` | `f9c16e9ae4ce87626a78322a6321fc39c87bfd28288bdbbac33e0387e3776187` |
