# V1多Agent职责与写入分工（2026-11-30当前权威）
用户已批准方案A与Codex直接实施到个人V1完成，覆盖旧Claude默认实施/逐层转派安排；原票和失败证据不改签。

| 角色 | 职责 | 状态与写入边界 |
|---|---|---|
| MAIN Codex | 总计划、最小架构/接口、依赖裁决、具体代码/接线、自验证、集成和人工入口 | 当前主控，可直接实施；默认唯一源码writer，自测不自签独立外审 |
| MEDIA/PRODUCT/BRIDGE Codex | 按具体问题提供媒体/前端/MCP分析或实现 | 按需派发，未派发不报已启动；同文件不得双写，接口和隔离明确才可并行 |
| REVIEW Codex | 冻结候选后集中审查代码与真实制作、修改、重开证据 | 必须未参与实现，只读源码；重大变更才针对性复审，不能代签人验 |
| ClaudeCode | 可选辅助，不是V1依赖 | 当前429窗口保持停止，不自动重试/换供应商；不等待额度才推进Codex已授权工作 |
| 用户 | 关键内容、新费用/外传/模型下载及重大路线、最终实际体验 | 普通编码、相关自测及可逆修复不重复审批 |

## 目录与唯一writer
B=/mnt/c/workspace/videoworkline/Narralens为权威文档；W=/mnt/c/workspace/videoworkline/Narralens-agents/main-integration为产品实施。先复用W，不新增嵌套worktree；Orca窗口在videoWorkLine平铺。
MAIN写同源时其他Agent只读；如分配实现者，MAIN在其范围内只读，归还后接写。server/DDL/合同/Coordinator/渲染/索引一次一个owner。重型渲染/Comfy/GPU串行占位，源冻结测试期间不改输入。
窗口管理常设授权继续有效：精确身份和guarded stop，回执确认停止才替换，不把窗口清理当删除源码/用户数据/证据的授权。

## 推进与审查
顺序为实际依赖/服务核查→首片→工作台修改与再导出→重开/第二主题→阶段集中验收→人验；沿用17个IT编号。
PROC0通用工具后置V2、DEFERRED_NOT_PASSED，不用未接受runner/checker出片。R6/R7/R8只按V1实际调用分类，不整包前置，也不跳实际工程/进程缺陷。
同主题超过两次返工，由MAIN集中分析producer/事件/consumer及整批反例，不机械转发。普通局部自测/修复按已授权批次连续完成，最终冻结后一次正式捕获/独立复核，不逐字段外审。
MAIN参与实现后必须由未参与者独立审查。自动通过只到V1_READY_FOR_HUMAN_REVIEW，用户通过后才V1_PERSONAL_WORKFLOW_READY。

## 429与授权
用户本次明确授权Codex接手个人V1，当前不再等待Claude恢复；原Claude任务保持停止。未来若另用Claude而新报429，立即停其任务保全、不自动重试/切供应商；不相关且已获授权的Codex工作不自动撤销，有共享输入/资源风险则暂停相关动作。
新费用/外传/模型下载、关键创作或高风险路线、真实不可消除阻塞与最终人验仍是停点。没有这些阻塞就连续推进。

## 2026-12-01 个人V1实施与人工入口交接
本轮MAIN Codex直接完成代码、媒体接线、制作与自验证；未参与实现的`/root/personal_v1_readonly_review`承担只读阶段审查，不能以同一实施者自签替代。Claude窗口保持停止，本轮不需要额度/供应商/旧Orca run恢复。该分工优先于历史Claude默认编码流程，后续V1必要返修继续由Codex直接实施；领域帮助按真实独立路径需求使用，不为窗口数派发。
个人范围自动闭环见docs/execution/v1-personal，源码fe665c32c491d2acc526fa4f05d334e58e436841。到达V1_READY_FOR_HUMAN_REVIEW后，由用户审片给创作意见；MAIN负责必要返修与对应复验，独立审查只看变更/未解决风险，用户签后才V1_PERSONAL_WORKFLOW_READY。不自动把个人入口通过扩成旧V1-Full或V2/V3开工。
