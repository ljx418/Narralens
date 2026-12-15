# Narralens · 06_NEXT_GOAL

唯一现行入口为 [开发计划](project-plan.json) 的 remaining_work_packages、[Agent 分工](13_PARALLEL_CREATIVE_DELIVERY_SPEC.md) 及 [执行快照](00_CURRENT_STATE.json)。按顺序读取，旧票及历史阶段目录不用于派发。

先核对实际工作树及未提交差异，保护用户改动。保留原有写入白名单、资源限制和验证合同。正式工程只经 ProjectCoordinator 写入，复用 OpenFilm 与 NativeRenderer。待审材料给出 Windows 路径。

[开发总览](../design/narralens-creative-system/development-overview.html) · [验证要求](04_VALIDATION_AND_HANDOFF_SPEC.md) · [资源预算](15_RESOURCE_BUDGET_SPEC.md)

## 当前恢复点

六章修订 4 已技术采用。样片、首章、全片分别完整解码 1703、5237、39095 帧，448 条单行字幕及三份旁白匹配。960×540 预览可看。C11 原生 1080p 导出两次超过 2048 MiB 进程树上限，峰值 2055.5、2059.2 MiB。第二次缩短编码预读仍失败，试改已撤回。两次无残留进程，Host 已停。暂停同因重试。优先分测 Host、Chromium、编码器峰值和快照驻留，保持 2 GiB 后再验证。备选单次隔离测试上限 2.5 GiB，须创作者明确选择。恢复先核对第二次任务、结算证明、快照和授权，禁止直接重发。

`C:\Users\Administrator\Downloads\Narralens-V2-NL012-20261216\preview.mp4`

[首批公开片源](../execution/nl-012-long-film-performance/V2_PUBLIC_WINDOWS.json) · [两段复原](../execution/nl-012-long-film-performance/V2_C2_REPLAY.json) · [第二批选窗](../execution/nl-012-long-film-performance/V2_WORKSHOP_GROCERY.json) · [统一复算](../execution/nl-012-long-film-performance/V2_UNIFIED_WINDOWS.json) · [第三批](../execution/nl-012-long-film-performance/V2_TOKYO_WINDOWS.json) · [第四批](../execution/nl-012-long-film-performance/V2_PORT_SERVICES.json) · [第五批及逐段空档](../execution/nl-012-long-film-performance/V2_CLASSROOM_MACHINING.json) · [图解复算](../execution/nl-012-long-film-performance/V2_OVERLAY_GAPS.json) · [连续窗](../execution/nl-012-long-film-performance/V2_CONTINUITY.json) · [扩展取窗](../execution/nl-012-long-film-performance/V2_EXTENDED_WINDOWS.json) · [背景复核](../execution/nl-012-long-film-performance/V2_BACKGROUND_CHECK.json) · [115 窗](../execution/nl-012-long-film-performance/V2_ADDITIONAL_WINDOWS.json) · [实际读源](../execution/nl-012-long-film-performance/V2_MEDIA_PROBE.json) · [上版排期](../execution/nl-012-long-film-performance/V2_ADDITIONAL_CHECK.json) · [118 窗](../execution/nl-012-long-film-performance/V2_RECONCILED_WINDOWS.json) · [300 切片抽查](../execution/nl-012-long-film-performance/V2_RECONCILED_PROBE.json) · [来源及分组](../execution/nl-012-long-film-performance/V2_WINDOW_PROVENANCE.json) · [126 镜与来源核对](../execution/nl-012-long-film-performance/V2_SHOT_PLAN_CHECK.json) · [九组换源与复核](../execution/nl-012-long-film-performance/V2_PORT_REPLACEMENTS.json) · [登记前核对](../execution/nl-012-long-film-performance/V2_IMPORT_PREFLIGHT.json) · [三阶段核对](../execution/nl-012-long-film-performance/V2_RESEARCH_INTAKE_CHECK.json) · [26 个来源与对应镜头](../execution/nl-012-long-film-performance/V2_LOCAL_REVIEW_SOURCES.json) · [工作台登记与运行](../execution/nl-012-long-film-performance/V2_ISOLATED_INTAKE.json) · 合并三组近似画面并补三窗，累计 118 窗。115 个候选编号，相近机位暂扣 12 镜，按 103/103 估算，独审 f200cfa2 仅认可离线装配。已核验 126 份背景与六章音轨，103 组候选机位加 23 个过渡镜头。独审复现 0cde86dd，允许隔离登记准备。已补四段同源切点及六组对照。独审复现容量与三阶段输入。29da91c2 修复来源地址，129 项已复算。独审 a4a917ff 已返回。隔离工作台登记 126 段视频、3 份旁白，三页读回 129/129 匹配。六份脚本与分镜回执已核对。六章修订 4 已技术采用。样片、首章、全片分别完整解码 1703、5237、39095 帧，448 条单行字幕及三份旁白匹配。960×540 预览可看。C11 原生 1080p 导出两次超过 2048 MiB 进程树上限，峰值 2055.5、2059.2 MiB。第二次缩短编码预读仍失败，试改已撤回。两次无残留进程，Host 已停。129 项离线分三页 64/64/1，三份本人旁白历史回执已匹配，登记测试 24/24 退出 0。126 镜对应 26 个来源。研究片上限已改为 131，短片仍限 64。三阶段 126 视频与 3 音轨共 129 项离线核对通过，19 镜保留来源提示。六章修订 4 已技术采用。样片、首章、全片分别完整解码 1703、5237、39095 帧，448 条单行字幕及三份旁白匹配。960×540 预览可看。C11 原生 1080p 导出两次超过 2048 MiB 进程树上限，峰值 2055.5、2059.2 MiB。第二次缩短编码预读仍失败，试改已撤回。两次无残留进程，Host 已停。已用六份来源的九段画面替换 Cork，21 镜重新预处理，105 镜复用。两条 USDA 源涉及 16 镜，已留 Flickr 原页标记，Commons 仍待核。未正式采用。43 段共 39,095 帧，首用 16,193 帧、复用 22,902 帧，性能候选保留五处完整图解，复用中 3,033 帧有图解，19,869 帧无图解。合并相近机位按首次出现归章，六章暂计 14、18、21、15、16、19 镜。复用不计新镜，纽约航拍待核原授权，未计入。暂停同因重试。优先分测 Host、Chromium、编码器峰值和快照驻留，保持 2 GiB 后再验证。备选单次隔离测试上限 2.5 GiB，须创作者明确选择。恢复先核对第二次任务、结算证明、快照和授权，禁止直接重发。19 镜保留来源提示，仅本机非商业功能审片。Wikimedia 连续 429，暂停该路径，优先本地获准素材。缓存 ~/.cache/narralens-nl012-public 和 ~/.cache/narralens-nl012-c2。

[候选证据对照](V2_CANDIDATE_BINDING.json) · 4891af02 对照复用、工作台和封面四份回执，27 项文件摘要匹配。重试与再导出的快照不同，仍缺同片交付。模拟网关实测定位零授权、确认一次、拒绝无重发。真人实操待验。按同一工程记录路线、快照、恢复任务、封面与交付摘要。继续 NL-012 实际装配。

[同轮工作台与交付](../execution/nl-009-driver-resilience/V2_PANEL.json) · 同一隔离任务的工作台等待审片、首次失败、重试运行、恢复完成均已实测，交付 QC 通过，重建 Host 后媒体摘要一致。按审批返回的新 impact_id 采用。独审确认四态读回，人工按钮路径尚未验证。保留原权限边界，无需再次注入同一故障。

[复用与再导出](../execution/nl-008-workflow-reuse/V2_ROUTE_REEXPORT.json) · 同工程复用两版路线、改色、重建 Host 读回旧片及同快照新任务再导出均通过隔离实测。源文件仅两处填色变化，提交整片渲染任务，未测缓存命中范围。

[工作台复测](../execution/nl-009-driver-resilience/V2_STATUS_UI_CHECK.json) 122/122。[本地视频逐帧复核](../execution/nl-012-long-film-performance/V2_LOCAL_FRAME_CHECK.json) 7,107 帧未发现完全重复。按[现场合同](../execution/nl-009-driver-resilience/LIVE_PROOF_CHECKLIST.md)保持 Host 运行，中断限定为专属渲染进程。不得额外要求终止整个 Host，保留同版工作台恢复核对与重开再导出。

[隔离恢复](../execution/nl-011-queue-recovery/V2_RENDER_INTERRUPTION.json) · 隔离渲染中断后，原键重放返回原任务，重新授权后第二次尝试通过。重建 Host 后同一制品摘要一致。[本地24份素材](../execution/nl-012-long-film-performance/V2_LOCAL_MEDIA_BINDING.json) 摘要与帧数相符。

[备份清查](../execution/nl-012-long-film-performance/V2_B1_B5_ARCHIVE_LOOKUP.json) 另查 34,326 个备份文件和 19 个压缩包内 90,571 个文件条目，B1/B5 原转码大小均未命中。 已查范围无需重复。

[第六轮判定](V2_NL011_R6_DISPOSITION.md) · [独审](V2_NL011_POSTRUN_REVIEW_R6.md) · [实测](V2_NL011_E1_RESULT_R6.json)。封面与交付界面模拟测试 41/41。两库副本迁移重开通过。租约与重复请求 5/5，60 秒诊断导出通过。R6 的 H5 限定结论不转签。暂停同因重试。优先分测 Host、Chromium、编码器峰值和快照驻留，保持 2 GiB 后再验证。备选单次隔离测试上限 2.5 GiB，须创作者明确选择。恢复先核对第二次任务、结算证明、快照和授权，禁止直接重发。19 镜保留来源提示，仅本机非商业功能审片。按同一候选绑定 V2 证据。 只绑定 worker_done 最终摘要。

[原生失败复盘](V2_NL011_RENDER_DIAGNOSIS_R3.md) · [真实执行与收尾](V2_NL011_E1_RESULT_R3.json)。旧窗口不得复用。

原 19 个空白段均已补入候选。仍需确认每段内容、授权和空档。

[跨章拆窗复核](../execution/nl-012-long-film-performance/V2_CROSS_CHAPTER_OPTION.json)。早期跨章拆窗估计多覆盖 3 段，但栈桥有叠影，机械臂仅贴合工厂示例。历史基线为 38 镜、24 段部分覆盖。

43 段共 39,095 帧，首用 16,193 帧、复用 22,902 帧，性能候选保留五处完整图解，复用中 3,033 帧有图解，19,869 帧无图解。 [逐段安排](V2_ACCEPTANCE_PREVIEW.html)。

[NL-010 界面复测](../execution/nl-010-services-delivery/V2_COVER_UI_CHECK.json) 已完成。NL-010 已恢复 5 份历史报告，R4 清单 22/33 仍一致，交付附件、封面质检与预检离线复测 37/37 通过。该轮未启动 Host。此后 60 秒诊断导出与工作台交付读取通过。 [本机预验入口](V2_ACCEPTANCE_PREVIEW.html)。下一次只补同候选运行证据。

[新增镜头与排期](../execution/nl-012-long-film-performance/V2_CACHED_TAKES.json) · [权利回溯](../execution/nl-012-long-film-performance/V2_RIGHTS_ROLLUP.json)。[取窗复核](../execution/nl-012-long-film-performance/V2_BOUND_WINDOWS.json) · [来源版本](../execution/nl-012-long-film-performance/V2_SOURCE_PAGES.json) · [装配路线](../execution/nl-012-long-film-performance/V2_ASSEMBLY_PATH.md) · MAIN 核对 39 文件、300 切片首中尾、六章旁白及 448 条字幕。182 段复用不计新镜，59 对同源相邻待复查。

## 隔离工程与三阶段运行

合并相近机位按首次出现归章，六章暂计 14、18、21、15、16、19 镜。复用不计新镜，纽约航拍待核原授权，未计入。暂停同因重试。优先分测 Host、Chromium、编码器峰值和快照驻留，保持 2 GiB 后再验证。备选单次隔离测试上限 2.5 GiB，须创作者明确选择。恢复先核对第二次任务、结算证明、快照和授权，禁止直接重发。19 镜保留来源提示，仅本机非商业功能审片。Wikimedia 连续 429，暂停该路径，优先本地获准素材。先看连续窗 uncovered_without_diagram 的 c03-p07、c01-p01、c02-p07。c04-p06 已有车间与医院，仍需普通企业与社区办事大厅。B1/B5 已按摘要复原。

## V2 功能初验长程 Goal

在 Narralens 主目录从最新 HEAD 与实际差异恢复，核对 vendor/openfilm 和本地原生构建。保持 NL-008 有意见通过及 NL-009、010 技术结论。MAIN 负责范围、冻结、证据和体验复核，复用一个 ClaudeCode CLI 实施席。仅可另开一席并行清点素材，独审替换实施席。按现行计划连续执行到 V2 可试用或真实阻塞。

1. NL-011 R6 授权已消耗。暂停同因重试。优先分测 Host、Chromium、编码器峰值和快照驻留，保持 2 GiB 后再验证。备选单次隔离测试上限 2.5 GiB，须创作者明确选择。恢复先核对第二次任务、结算证明、快照和授权，禁止直接重发。19 镜保留来源提示，仅本机非商业功能审片。按同一候选绑定 V2 证据。同工程复用两版路线、改色、重建 Host 读回旧片及同快照新任务再导出均通过隔离实测。长片待独审。
2. NL-012 核对独立 take、时间码、权利、段落和 B1/B5 帧证据。合并相近机位按首次出现归章，六章暂计 14、18、21、15、16、19 镜。依赖满足后串行完成获准的百镜长片、峰值、故障恢复与导出验证。
3. 同一候选交付 NL-008 至 012 的 Windows 入口、复用与单参修改、冷重开再导出、服务中断恢复、大工程和交付实测，列明限制和未运行项。NL-013 只阻塞有证据的相关操作，NL-014 保留集中人验。用户实操前不登记通过。
4. 禁止绕过 ProjectCoordinator。遇 429、缺授权、缺权威输入或同因两次失败，保全回执、暂停受影响票，继续独立工作。每次停下前刷新状态、下一步和总览，运行 build-overview-map.py --check 并检查证据链接。

抽样复核只按实际取窗。帧区间长度用终点减起点，段内坐标另加段落基址。转帧裁切后再取首中尾，单一滤镜链，禁用整段原始帧内存捕获。先验一个本地窗、B1、一个秒制窗的首尾帧号。相似机位不能仅按不同 UID 认定独立。
