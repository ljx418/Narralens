# Narralens · 06_NEXT_GOAL

唯一现行入口为 [开发计划](project-plan.json) 的 remaining_work_packages、[Agent 分工](13_PARALLEL_CREATIVE_DELIVERY_SPEC.md) 及 [执行快照](00_CURRENT_STATE.json)。按顺序读取，旧票及历史阶段目录不用于派发。

先核对实际工作树及未提交差异，保护用户改动。保留原有写入白名单、资源限制和验证合同。正式工程只经 ProjectCoordinator 写入，复用 OpenFilm 与 NativeRenderer。待审材料给出 Windows 路径。

[开发总览](../design/narralens-creative-system/development-overview.html) · [验证要求](04_VALIDATION_AND_HANDOFF_SPEC.md) · [资源预算](15_RESOURCE_BUDGET_SPEC.md)

## 当前恢复点

六章修订 4 已导出 1080p，39095 帧，448 条单行字幕，Host 质检通过。冷重开后下载摘要一致。初验可开始。103 组暂计，19 镜保留来源提示。长片新任务再导出、同片封面及人工签收未完成。先按初验页核对成片与原生工程。保留修订 4，不重发已完成任务。后续另建受控修改与再导出操作。

[初验步骤](V2_ACCEPTANCE_PREVIEW.html) · [交付](../execution/nl-012-long-film-performance/V2_ISOLATED_INTAKE.json) · [范围与独审](../execution/nl-012-long-film-performance/V2_TRIAL_REVIEW.json) · [版本对照](V2_CANDIDATE_BINDING.json)

`C:\Users\Administrator\Downloads\Narralens-V2-NL012-20261216\Narralens-六章-1080p.mp4`

## 后续执行

保留 NL-008 有意见通过、NL-009 与 NL-010 技术结论。[NL-011 R6](V2_NL011_R6_DISPOSITION.md) 已消耗，禁止重放原授权。当前功能初验仅限本机查看。使用 Start.cmd 打开隔离工程，结束用 Stop.cmd。若首次字幕为空，重进一次，仍失败记录时间与版本。禁止覆盖原片。

后续先复现工作副本打开时序，再用另行授权的试用副本走单参修改、保存、重开、新任务再导出及同片封面。记录冷暖耗时与进程峰值。103 组不等于已证百镜，回看相近机位、19 镜提示及授权范围。画面风格和章节意见集中后置。NL-013 仅限制有依赖的操作，NL-014 保留集中签收。

MAIN 守护唯一主目录与冻结证据，ClaudeCode CLI 优先，独审替换实施席。不增加共享重型并发。每次停点更新现行状态、下一步和总览并检查链接。
