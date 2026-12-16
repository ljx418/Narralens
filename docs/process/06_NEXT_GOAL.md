# Narralens · 06_NEXT_GOAL

唯一现行入口为 [开发计划](project-plan.json) 的 remaining_work_packages、[Agent 分工](13_PARALLEL_CREATIVE_DELIVERY_SPEC.md) 及 [执行快照](00_CURRENT_STATE.json)。按顺序读取，旧票及历史阶段目录不用于派发。

先核对实际工作树及未提交差异，保护用户改动。保留原有写入白名单、资源限制和验证合同。正式工程只经 ProjectCoordinator 写入，复用 OpenFilm 与 NativeRenderer。待审材料给出 Windows 路径。

[开发总览](../design/narralens-creative-system/development-overview.html) · [验证要求](04_VALIDATION_AND_HANDOFF_SPEC.md) · [资源预算](15_RESOURCE_BUDGET_SPEC.md)

## 当前恢复点

六章独立试用副本已交付，1080p、39095 帧、448 条单行字幕。第三章分镜改色、保存、冷读、导出、重开通过。原片 92 组，副本另补 12 段，扣除 1 段争议后暂计 103 组。19 段来源提示保留。候选 7c220b54 已通过 163 项界面测试、隔离短片路线再导出与中断恢复。六章 38 个定位和 Windows 启停实测通过。

`C:\Users\Administrator\Downloads\Narralens-V2-NL012-20261216\独立试用\初验.html`

[操作步骤](V2_ACCEPTANCE_PREVIEW.html) · [交付与实测](../execution/nl-012-long-film-performance/V2_TRIAL_CHANGE.json) · [版本对照](V2_CANDIDATE_BINDING.json)

## 下一行动

[四类图解预览](../design/narralens-creative-system/development-overview.html#visual-lab) 已可对照本地六章试片。只作为设计参考，不计为生产完成。

从现行计划的首包开始。保留旧版、两个工程各自的修订 4 及 19 项来源提示。先在副本对照裸片、播放器与源素材，复现双字幕、低清和画面错配。记录时间码、修复前后证据，再验证跨章复用。素材清点可并行。按顺序持续推进至新对话整片，所有局改须可撤销、重开与再次导出。

NL-008 有意见通过，NL-009、010 技术结论保留。研究片不开封面。NL-011 R6 不重放。NL-013 矩阵未过只停止相关写入。缺新题材时先完成独立工作，禁止代造用户聊天或签收。NL-014 保留全范围人验。每次停止前更新状态、下一行动和总览。

[架构与增量边界](../design/narralens-creative-system/02_TARGET_ARCHITECTURE.md) · [观看验收](../design/narralens-creative-system/06_ACCEPTANCE_PLAN.md)

## 可直接运行的 Goal · 2026-12-16 批准

在 C:\workSpace\videoWorkLine\Narralens 从最新 main 和实际工作区接续，保护已有修改。只用 Codex，按 AGENTS.md、docs/process 下 project-plan.json 的 remaining_work_packages、00_CURRENT_STATE.json 和 13_PARALLEL_CREATIVE_DELIVERY_SPEC.md 连续实施八包，直至完成所有可执行的整片验证，交付一次集中决策包。不要等待 ClaudeCode 恢复，不在中间节点索要审片。

1. 保留独立试用原片与两套工程。先在副本对照源素材、裸 MP4、初验页，消除默认双字幕，保留可选 VTT。按同时间码检查清晰度、水印、错配、裁切和字幕可读性，优先换用已有授权素材，复算低清曝光。
2. 按旁白目的生成分镜与备选。将总览四类样稿转为真实可编辑场景，验证比较、机制、概念和素材展示，补第六章。优先复用核验过的配方，图表数字、单位和文字来自结构化来源。未获准的生图、声音或素材服务用授权替代路径并记明差异。
3. 改善个人口吻、章节衔接和配音节奏，检查换音后的字幕与揭示时点。实测多方案比选、局改、锁定、撤销、冷重开及再导出，核对未改段。新题材验证标题和独立封面，保留旧研究片封面开关。
4. 核对 100+ 独立镜头、来源和权利，测长片耗时、资源峰值、失败恢复和重复采用。区分制片、研发和复核 token，无回执记 UNKNOWN。复用 ProjectCoordinator、OpenFilm、NativeRenderer 和现有 Job，禁止重放 R6，NL-013 未通过仅隔离受限写入。
5. 查找可用且获准的全新真实聊天包，跑通导入、整片、修改、重开和交付。若缺输入，继续完成已有六章整片回归，新题材记待定。逐项核对原 PRD 与 NL-014 验收表，不能用网页样稿、离线测试或旧片代替实际运行。
6. Codex MAIN 负责调度与总验，可直接实施。单工作树单源码写入者，最多两个子席。独审由未参与者承担。重型任务串行，观察内存、磁盘与进程，避免空转。同根因两次失败后停止局部补丁，换验证方法或隔离该项，继续其他工作。
7. 非功能性分歧、非关键门禁缺证及可回退取舍，采用可逆默认值或保持原状，登记待定。只在无法绕开的功能阻塞、重大架构冲击或必要授权缺失且无其他可推进工作时提前停下。不得把待定计入通过，不冒签、不发布。
8. 交付同版完整视频、工程、字幕、来源清单、前后时间码、运行证据和 Windows 审阅入口。集中列出通过、失败、未运行、待定，每个待定项写明影响、推荐方案、替代成本和所需答复。停点前同步项目状态、下一行动、研发总览，校验链接和节点，清理本轮临时产物，提交并同步 GitHub。
