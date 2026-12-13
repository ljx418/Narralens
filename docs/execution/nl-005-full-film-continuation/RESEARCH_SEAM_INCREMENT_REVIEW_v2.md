# 研究接缝增量独立复审 v2

2026-12-04。只读静态复审修后生产闭包及作者背景预处理脚本；保留初审 `RESEARCH_SEAM_INCREMENT_REVIEW.md` 原字节。本轮没有改生产、数据库、启动服务/浏览器、测试或ffmpeg。结论：**初审P1/P2在当前源码上已关闭；此次静态范围未发现新的阻断项。** 实际SQLite组合回归/tsc及资源守卫终态仍须MAIN完整收尾；本结论不等于当前Host已加载、已启用研究或长片成功。

## 1. P1关闭：真实Authority的研究授权期限

`created-run-authority.ts:277–282` 只在purpose为run.authorize时，按project_id/run_id读取同项目持久Run；同时要求record/template为personal-research-film、scope_json.template_id相同、scope input_digest与请求相等、run_scope_digest与action_digest相等，且没有显式confirmationTtlSeconds override，才使用28800秒上限。缺Run、跨项目、非research、错误input/action摘要、review/change purpose均不进入该例外；显式可信构造cap仍优先。旧session guard、整数时效/issued未来检查及confirmation绑定保持。

`fixed-workflow-service.ts:522` 新run.authorize使用模板政策；幂等旧请求仍回原记录，不续旧grant。`1297–1300` 已修为普通review/change使用原`#authorizationTtl??3600`，prepared adoption继续取`min(now+ttl, impact.expires_at)`。没有把长Run授权变成8小时可写impact，未修改原fresh impact/plan、实际UI确认、selection/CAS及Coordinator边界。普通action仍在execution-guard中严格检查expires；预算与授权剩余时间不匹配时仍会拒绝，不靠绕过expiry保证任务完成。

已读 `integration/created-run-authority.test.ts:62–80`：在真实SQLite repository/CreatedRunAuthority上登记8h research confirmation，并测短片、跨项目、摘要/上限、review/change与显式cap拒绝。该新例主要覆盖registerConfirmation真实存储边界，不应叙述为已完成真实HTTP/工作台UI授权或8小时长跑。当前日志尚在运行，不能把中途D09输出当整套PASS。

## 2. P2关闭：能力事实包含实际预算依赖

`personal-capabilities.ts` common实现hash已增加research-execution-budget.ts与created-run-authority.ts，readiness复查source map会覆盖这两文件后续变动。配置在researchEnabled时显式登记research_render_timeout_ms=10800000、research_preview_timeout_ms=10800000、research_run_authorization_ttl_seconds=28800，同时保留短片preview_timeout_ms=1800000。其余IMPLEMENTATIONS及当前预算政策未绕到请求DTO。

`CreatedRenderProcessor`与`CreatedPreviewWorker`仍从持久同项目Run选模板，只有精确research值获3h，其余/缺失30min，可信构造override不来自客户端。本轮未发现预算选择绕过。capability实现hash改变要求正常Host重启与重新采样实际capability，不应以旧运行进程自动继承修复。

## 3. 图解前缀复核保持

research-inputs的新代码仍只将timing_binding的narration_sha256、subtitle_cues_sha256归一为固定hash，其余完整canonical等同；按sample/first有序镜头集合筛选full scene，缺失/新增/重排/源/claim/layer/reveal/shot_start_frame/binding形态不等均拒绝。后续planNativeDraft仍用各阶段实际registry音轨SHA、累积起点、实际cue摘要联检，未将派生hash比较变成豁免。未发现新增前缀漏口。

## 4. 背景预处理脚本审查

对象：`prepare-background-assets.py`及其固定作者输入`fullfilm-source-map.json`。它是派生素材准备工具，**没有**Host HTTP/SQL、项目创建、grant/approval/native ack、Job成功或delivery发布代码；输出标为SOURCE_DERIVATIVES_NOT_REGISTERED_OR_ADOPTED、adopted=false，不能作为正式片/业务登记回执。

- 循环43段落的172个背景切片，逐源核source_sha256；ffmpeg保留每个source_offset_seconds作为输入-ss，显式应用原crop，再等比填充/crop到1920×1080、fps30，输出从零开始的背景，适配当前Assembler固定#t=0。不读取旧layer PNG、不draw字幕/色板/Recipe，`-an`禁音，段落concat仅map视频；因此不会主动复制旧烧录图解/字幕成为第二最终片。不是新增生产Renderer，最终图解/字幕/音轨仍须原NativeRenderer。
- 每段最后一片仅多补1尾帧（tpad clone，-frames限定），作为当前native毫秒trim的非采样handle；原shot_frames仍为duration_frames。输出ffprobe核duration_frames+1与30fps、记录probe/SHA/bytes/源keys/lineage；未把尾handle加进新Storyboard/旁白时钟。
- 以段落内容、offset/crop、源SHA、输出政策/version生成input_digest，重用需receipt相同且输出SHA相同；未知out/片段/log先拒绝，避免盲覆盖失败产物。完成后仅删本脚本work中的已生成piece，保留原源与成品/receipt。未知partial需要检查而不是反复自动重试。
- 非select模式仅按章节拼接PCM，固定mono/16bit/24kHz、不TTS不speed，核总samples=39095×800；不是编码正式音轨。此次只读实际WAV头：六章均1ch/2byte/24000Hz，samples分别4189600/5317600/6389600/4579200/4908800/5891200，符合当前固定拼接假设。输入各章节SHA仍由脚本运行时检查；本审未大文件hash或生成master。未来换异构声源时不能把该固定输入假设当通用重采样能力。
- 轻量读取source-map确认43段、172 slices，每段slice duration和恰等于段duration，最大段1150帧，章节总39095帧。脚本的prepare超时600秒/ffprobe30秒与外层既有media-edit资源守卫是素材步骤预算，不是正式research 3h预算，也不提高RSS/CPU；必须按原要求串行有界执行。

剩余证据门：实际输出需独立probe/full decode或原registry事实校验、派生source/rights映射、新项目真实LocalAsset登记及尾handle检查；source-map文字/字幕/音轨与源图解的语义仍需作者与后续审查，不因本工具静态合格就全片保真通过。新图解不能从已烧录旧章MP4平铺后声称可编辑。旧21分钟成片、83秒r7与失败证据保持。

## 5. 加载/实施资格与限制

在MAIN最终冻结这些字节且真实新增回归/受影响回归/tsc终态通过、资源守卫确认退出后，可进行**idle原Host/原DB正常重启并验证实际research capability**；随后使用真实新长片业务工程走原样片→首章→全稿门。这里没有签授权跳过任何实际UI/Coordinator、原工程覆盖、长片资源足够或正式导出成功。

未运行浏览器/测试/编码，未证明21分钟1080p渲染时长或资源、冷重开/编辑、全片音画/人耳/人验、V1。超8h授权不得延写旧grant；新阶段需真实新授权或按既有合法流程处理。

## D09既有package负例的错误预期校准

已对照source-before与当前created-run-authority的immutable review前置校验，两者在package_version等不等时抛REVIEW_STALE/“The decision differs from the immutable review”的代码逐字相同。测试故意递增package_version必先命中该路径；旧期待IMPACT_STALE/Prepared plan/package binding differs属于较后路径的错误预期。本次仅把package负例改成更早、精确code/message，仍检查approval=[]、review pending、源FD descriptor前后相等、revision=1；未改变生产拒绝逻辑或吞失败。原73过1败日志应保留，仍等修后完整终态，不能回写原失败为PASS。

## 文件版本

下列为修后读取SHA；初审失败候选仍另存原报告。

| W 文件 | SHA256 |
|---|---|
| `src/host/creative/research-inputs.ts` | `979cc8a4b45efaccb62b97fee7bf19b146c255ce881b0e474a7dba95b4e56044` |
| `src/host/creative/research-execution-budget.ts` | `ec03aa2d9d050aaa3ca05bb529654e56a915b2da5fee9d396a69315d751b685d` |
| `src/host/creative/fixed-workflow-service.ts` | `52381a212845ff515980005f439441a417c439e36eb72902e63ec987a6bb9f41` |
| `src/host/agent-driven/created-render-processor.ts` | `5f53d8a7a5bc3f11fc1d23ee11822eb882c553c1bd2e39cc7e59b5000748b281` |
| `src/host/agent-driven/created-preview-worker.ts` | `d4417da76d28950caee09ca7e66f20e107aa377a8fbbff1fe7c519abb2a09d98` |
| `src/host/agent-driven/created-run-authority.ts` | `2f9fb8aa00cafc7ea76f395ef839443697d49eb607cc7edd89a345f2da245479` |
| `src/host/agent-driven/personal-capabilities.ts` | `7d8392d89f1f1fc21c623c494068151e7eae75f7f7abfcddaa842e73d475c6d7` |
| `tools/launch-personal-v1.sh` | `019989bd8993459bad1a95ecc6f8697361070a6d0ad9b728772b84ac87772d53` |
| `tests/agent-driven/integration/created-run-authority.test.ts` | `721356119cf9e208dab4b45b62ec3a7343cc3e0fd721800b919b1b670dc3bd41` |

| R 作者工具/输入 | SHA256 |
|---|---|
| `prepare-background-assets.py` | `1c43648e2069a1ab6df697039c550f6f330c33ce176cf451d655890462cd99a1` |
| `fullfilm-source-map.json` | `1997ba7a154634e7f5fcdf050fd263bdb2c5ec0141bfc17f57ef0c121fd48d2d` |
