# NL‑008 · 工作台路线卡与版本影响

只写实施工作区的 `src/app/observation/WorkflowRoutePanel.tsx` 与 `tests/agent-driven/observation/workflow-route-panel.test.tsx`（若现有测试使用不同相邻目录，可在回报中说明对应实际文件）。MAIN 在 M5Panel 和 AgentWorkbenchClient 接入。参照现有工作台版式，沿用其按钮与状态视觉；保留时间线和现有面板体验。

导出 `WorkflowRoutePanel`，props 客户端以 `Pick<AgentWorkbenchClient,'listWorkflowRoutes'|'readWorkflowRoute'|'saveWorkflowRoute'|'publishWorkflowRoute'>` 表达。四个客户端方法由 MAIN 接入，下面是完整形状：

- `listWorkflowRoutes(signal?:AbortSignal): Promise<WorkflowRouteVersion[]>`
- `readWorkflowRoute(templateId:string,version:number): Promise<WorkflowRouteVersion>`
- `saveWorkflowRoute(input:{template_id:string|null;expected_version:number;definition:WorkflowRouteDefinition;idempotency_key:string}): Promise<WorkflowRouteVersion>`
- `publishWorkflowRoute(input:{template_id:string;expected_version:number;definition_sha256:string;idempotency_key:string}): Promise<WorkflowRouteVersion>`

只读类型在 `src/host/creative/workflow-template-store.ts` 可用 type-only import。面板默认收起，展开后真实取该创作者拥有的候选路线，可以按名称和叙事顺序对比，选择一个即在同页显示版本和重点色。选择新颜色时展示影响（只改已选图解中的重点色）以及选择前后值，点击保存修订增加一个草稿版本。旧版可读回并明确标注当前查看状态，发布动作绑定所示快照及摘要，失败保留现有显示和可重试信息。显示发布和执行授权的当前状态关系。用户不填 ID 或 hash。界面不产出虚拟候选、不发渲染，不在 UI 保存时预先发布。MAIN 负责实际草稿数据与授权及最终媒体。有界组件验证；无 Host、生成、渲染与窗口焦点操作。自测实际结果及失败随 Orca 回报。新 429 停票。
