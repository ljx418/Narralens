# NL‑008 · 图解重点色进入现有编译器

依据 `CONTRACT.md`，只写实施根下 `src/host/creative/workflow-route-storyboard.ts` 与 `tests/agent-driven/product/workflow-route-storyboard.test.ts`。MAIN 持有 MCP、持久化和工作台生产接线。

实现纯函数 `applyWorkflowChartAccent(board: Storyboard, target: { scene_id: string; layer_id: string; primitive_indices: readonly number[] }, accent: 'amber' | 'teal'): Storyboard`。闭合颜色为 amber=#f4c778、teal=#6cd9ad。对指定唯一 scene、唯一 layer、非空且无重复的安全整型索引进行匹配，只允许比较图场景内现有确定性 rect/text 节点的 fill。任何未知、未命中、歧义、SVG/recipe 或未获准的参数都抛出既有 ProductError。保持输入不变、全程无外部副作用，仅对指定节点替换填色。非目标数据、标签、字幕、背景、布局、动画时序逐字段保持。

自测读取已有冻结真实 NL‑007 Storyboard，用 PMI 的 production 图层作为可见消费者，比较 compileExplainerScene 生成的实际 HTML，验证受控填色及真实数据文字。另备最小业务形状的负例，避免用生成产物替代真实来源，不碰生产工程、不跑渲染、不修改固定 V1 文件与其他票。交付实现及测试结果。遇 429 停票保全。
