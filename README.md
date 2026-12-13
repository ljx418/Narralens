<!-- UNIFIED-NL-20261202 -->
> **唯一开发编号已整改**：以[NL顺序编号规范](docs/process/14_PROJECT_NUMBERING_SPEC.md)和`docs/process/project-plan.json`为准。V1剩余为NL-001..007，当前NL-001；旧IT/M/Wave/PROC仅历史别名，禁止据其新派工。此前“沿用17个IT作为当前编号”已由用户本次要求覆盖；需求/合同/case及封存证据编号不改。

<!-- CHAT-TO-VIDEO-20261202 -->
> **2026-12-02 当前执行口径**：以[聊天交接到视频三节点主计划](docs/execution/chat-to-video-v1/PLAN.md)及 `docs/process/project-plan.json` 的 `chat_to_video_delivery` 为准。
> V1主线：网页聊天AI使用自包含Skill总结对话 → 用户交回结构化内容 → MAIN自动制作 → 工作台审片修改再导出。沿用17个IT编号、A-EXIT和已有工程；旧底座不重做。
> 下文为原范围/原排程参考，不再据其中旧“仅文档/429未恢复/人工录音必需/固定旧工期/全部框架前置”启动任务。历史PASS/FAIL及未完范围保留，后置不等于通过。当前返修独审、新声音与真实新入口验收仍未完成。
> 本轮只修订文档；不启动窗口、服务、模型、产品编码或付费任务。

# Narralens（叙镜）

由外部Agent驱动的本地视频制作工作台：Agent负责创作问答与编排，项目通过受控Skill/MCP提供素材、剪辑、配音字幕、预览及导出能力。目标仍在开发中，不能把当前面板或底层测试视为完整自动成片能力。

开发与恢复从[当前流程入口](docs/process/README.md)开始；[剩余计划](docs/process/02_REMAINING_PLAN.md)、[分工](docs/process/03_TEAM_AND_OWNERSHIP.md)、[下一goal](docs/process/06_NEXT_GOAL.md)。当前A/N1N2/R6未验收。WIP恢复提交不代表发布，历史Gate与原始失败证据保留。

主控文档在本目录，当前源码候选位于同一Git仓的agent-driven/main-a-integration分支及登记集成worktree。固定OpenFilm隔离树保留。目录清理/恢复清单见[维护记录](docs/process/cleanup-20261120/README.md)。
