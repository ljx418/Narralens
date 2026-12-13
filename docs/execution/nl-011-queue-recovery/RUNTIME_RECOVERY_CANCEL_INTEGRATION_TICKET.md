# NL-011 · 工作台取消生产接线与 Gateway 复验

接续 RUNTIME_RECOVERY_CANCEL_REPORT.md §4.2。MAIN 裁定：确认 created-task-worker 已有每 250ms recover，沿用同一轮询，禁止第二 timer。让新取消控件从实际 M5 工作台入口可达，仅限现有 PersonalRunControl 调用位置与必要 import；交付附件窗独占 DeliveryCard 及交付边界，两个窗口互不改对方范围。取消只带当前上下文提供的 active_jobs/execution；先核浏览器 shape、项目和运行状态，server 再按现有 job.cancel 鉴权。复用 GatewayApiClient.uiCall。在 M5Panel 联接时按已有 React pattern 稳定 port，避免轮询重置用户可见状态。

用真实 Gateway 生产函数加隔离 fixture 实测本项目 queued/active job 的取消与读回、重复、越权和错配执行绑定，确认网络返回实际 JobReceipt 能被工作台消费。尽量复用原测试的正常按钮测试或现有工作台 fixture，保持资源轻量。若需修改公共合同或别的窗口正在用的 src/app/agent-workbench-client.ts, GatewayApiClient, CreationApplication 或全局入口，先给 MAIN 精确冲突；本票不改上述文件，不把 fixture 结算称为真实渲染联验。真实取消渲染本阶段统一串行执行。遇429停本票。
