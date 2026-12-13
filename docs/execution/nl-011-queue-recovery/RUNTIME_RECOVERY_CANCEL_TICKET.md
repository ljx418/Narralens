# NL-011 · created_task 运行期恢复与取消可见

按 QUEUE_RECOVERY_PREPARATION.md §3 B 开工。独占 created-task-application.ts、SystemControlPanel.tsx、PersonalRunControl.tsx 及相关新控件/聚焦测试。不得改 server.ts、既有 Job store/schema、公共合同或 NL-010 工作台旁白/发布文件。复用启动恢复同一个 CreatedTaskStore/CreatedRenderSettlement，补 Host 运行期受控周期与关闭清理，避免挤占健康活跃任务；与执行租约或通用 reaper 的挂点冲突时给 MAIN 精确调用点，不新增 Job 状态权威。

工作台仅对当前项目、Run、合法绑定的活动 Job 显示取消，复用既有 job.cancel，显示原 Job 实际终态与原因，保留曾有不确定副作用时的原对账语义。用轻量真实 Gateway/Store fixture 验证运行期逾期结算、重复取消、跨项目/过期绑定、关闭停止计时、已运行渲染与未开始任务的区别。禁止渲染、真实 provider、全仓和改占用中的权限接缝。记录仍需真实联验项。遇429停此票。
