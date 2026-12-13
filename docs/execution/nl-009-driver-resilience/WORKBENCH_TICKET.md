# NL‑009 工作台状态可见性实现

在已存在的 `Narralens-agents/main-integration` 实施，HEAD fe665c3 且有既有未提交改动，保留全部原工作。你只写 `src/app/system/SystemControlPanel.tsx` 和新增 `tests/agent-driven/product/nl009-system-run-status.test.tsx`。MAIN 独占 M5Panel 和共享装配。

在原非模态系统面板加可选只读属性 `run?: WorkflowRun | null`、`workflow?: Workflow | null`，类型均由现有 `src/contracts/agent-driven-types.ts` 导入。显示真实 Run 的等待原因对应状态、Workflow 当前步骤的状态与已读取原因、已有尝试编号和恢复结果。只有读取到的 facts 才进入文案，连接丢失/未读回时显示未知，不能把旧成功当现状，服务配置与模型装载分开显示。共享服务保持只读，只用已有 callback 导航到现行重试/授权操作。用户能区分等待资源、失败待处理、重试进行、恢复完成；不得由 attempt 或可点击按钮本身推断重试成功。现有调用未传新属性时保持兼容。

写作用例至少覆盖等待资源、真实失败原因、同一节点的新尝试进行与完成、断连后旧数据不冒充现状，和原共享只读语义。自测指定文件（单 worker）；不改 CSS、合同或 M5Panel，不启动 Host、模型、Chromium、渲染。回执列明命令、测试数和需要 MAIN 接线的边界。新 429 立即停票。
