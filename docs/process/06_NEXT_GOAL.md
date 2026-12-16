# Narralens · 06_NEXT_GOAL

唯一现行入口为 [开发计划](project-plan.json) 的 remaining_work_packages、[Agent 分工](13_PARALLEL_CREATIVE_DELIVERY_SPEC.md) 及 [执行快照](00_CURRENT_STATE.json)。按顺序读取，旧票及历史阶段目录不用于派发。

先核对实际工作树及未提交差异，保护用户改动。保留原有写入白名单、资源限制和验证合同。正式工程只经 ProjectCoordinator 写入，复用 OpenFilm 与 NativeRenderer。待审材料给出 Windows 路径。

[开发总览](../design/narralens-creative-system/development-overview.html) · [验证要求](04_VALIDATION_AND_HANDOFF_SPEC.md) · [资源预算](15_RESOURCE_BUDGET_SPEC.md)

## 当前恢复点

[试用副本证据](../execution/nl-012-long-film-performance/V2_TRIAL_CHANGE.json) · 核对全片预览、真实快照与 19 段来源提示，再导出并冷重开。保留原片。

六章修订 4 已导出 1080p，39095 帧，448 条单行字幕，Host 质检通过。冷重开后下载摘要一致。初验可开始。103 个首用组扣除 4 组连续机位后至多 99 组，另保留 7 组争议，原片按 92 组排期。试用副本核对 129 项，12 段替换中 1 段存疑，按 92＋11＝103 组复核。第三章底色单参保存并冷读一致。样片 1703 帧、首章 5237 帧解码通过。六章预览进行中。19 镜保留来源提示。长片新任务再导出及人工签收未完成。个人短片支持独立封面审核，研究片按 NL-010 合同拒绝。使用本机初验页审片与查看工程。保留修订 4 和原任务，另用经授权的试用副本验证单参修改、保存、重开与新任务再导出。

[初验步骤](V2_ACCEPTANCE_PREVIEW.html) · [交付](../execution/nl-012-long-film-performance/V2_ISOLATED_INTAKE.json) · [范围与独审](../execution/nl-012-long-film-performance/V2_TRIAL_REVIEW.json) · [版本对照](V2_CANDIDATE_BINDING.json)

`C:\Users\Administrator\Downloads\Narralens-V2-NL012-20261216\Narralens-六章-1080p.mp4`

[首开、重开及操作证据](../execution/nl-012-long-film-performance/V2_REV4_COLD_OPEN.json) · 修订 4 首开与重开字幕均返回 200。六章、5 处图解和 19 处来源提示共 30 个跳转已实测。

[缓存结算实测](../execution/nl-012-long-film-performance/V2_CACHE_SETTLEMENT.json)

[独立镜头复查](../execution/nl-012-long-film-performance/V2_TAKE_AUDIT.json) · 初验目录另有 `镜头核对.html`，镜头核对页 50 个跳转已测。本地另筛 143 个位置，复看 22 段，4 条线索未计入。先复查候诊室、医护交流、夜景和建筑立面的切点及语义。

## 后续执行

47aebd6e 重开实测首句字幕约 38 秒，再入约 24 秒。缓存回归已通过。读取 182 项、进程控制 127 项、Python 76 项，含真实绘制和过期拒绝。核对全片预览、真实快照与 19 段来源提示，再导出并冷重开。保留原片。保留修订 4，长片修改与再导出仅在获准副本上验证。

保留 NL-008 有意见通过、NL-009 与 NL-010 技术结论。[NL-011 R6](V2_NL011_R6_DISPOSITION.md) 已消耗，禁止重放原授权。当前功能初验仅限本机查看。使用 Start.cmd 打开隔离工程，结束用 Stop.cmd。点击进入后等待字幕加载，超过一分钟仍为空则记录时间和版本。禁止覆盖原片。

后续用独立试用副本验证修改与重导。研究片不要求封面，不改模板。记录冷暖耗时与进程峰值。保留 19 镜来源提示。画面风格和章节意见集中后置。NL-013 仅限制有依赖的操作，NL-014 保留集中签收。

MAIN 守护唯一主目录与冻结证据，ClaudeCode CLI 优先，独审替换实施席。不增加共享重型并发。每次停点更新现行状态、下一步和总览并检查链接。
