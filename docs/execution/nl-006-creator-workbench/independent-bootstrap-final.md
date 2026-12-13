# NL-006 bootstrap增量独立定点审查

结论：bootstrap仅观察传输pending、不借旧ACK及两处UI增量方向合理；发现一项新的bootstrap代次P2，尚不能给本候选源码窄通过。Host guard无需放宽。未签真实重开、qualification10或NL006/V1完成。此前全部独审保留。

本次只读桥、M5Panel、SystemControlPanel、局部CSS与测试，没有启动VM/测试、浏览器、服务、模型、渲染或SQL；只写本报告。

## P2：旧在途document正回执可覆盖新document入队失效

位置：studio-host-bridge.ts observationDocumentDelivered赋值，约132–142行。

具体事件序列：document A已在途；新view的hydration B先入队，document B随后入队，入队已将delivered置false。A旧DOCUMENT_ACCEPTED返回后，代码无条件重新置true。下一条hydration B若被仍持A view的Host正常拒为HYDRATION_VIEW_MISMATCH，当前bootstrapHydration检查会因true而锁failed；但最新document B其实尚未发送/接受。这重现“新view hydration早于document”的正常bootstrap，只是叠加了旧doc晚回。

建议以最新已入队document sequence或明确本地代次绑定readiness，只有对应最新document的DOCUMENT_ACCEPTED能置true。旧document回执不能覆盖后续入队的失效；不需要新时间线或Host更改。新增VM负例：A发出→HB入队→DB入队→A accepted→HB view mismatch→DB accepted→HB2 accepted，确保不错误锁failed且DB前不settled。现有reload bootstrap测试从未delivered的空页开始，没有旧document在途，漏此路径。

## 已核的合理边界

未接受document时状态保持pending，M5不能用旧loaded indicator掩盖pending或断开；copy原来要求settled/connected/完整Host ACK/current范围的门仍保留。正常bootstrap mismatch只继续传后续观察，不伪造文档或ACK；document接受后异常view仍应failed。修复上述代次后才能完整实现此承诺。

ClipEditRequestPanel的样式只在#narralens-m5-panel .m5-clip-edit作用域下将label/textarea/button块级化、100%宽、textarea最小92px、继承字体，不改变提交/存储或其他编辑器控件。实际窄栏是否够宽仍须真实UI截图。

SystemControlPanel Escape遇现存aria-modal dialog时返回，保留模态优先；没有模态仍走原非模态关闭。组合回归打开工作流模态后Escape只关模态、系统面板仍在，覆盖本次实际双关现象。不是全键盘/无障碍验收。

## 读取SHA256

- src/host/m5/studio-host-bridge.ts：f5c2c8357b5786c25f9f081d66aca81e6a375fdf7c54a222223a732d9d4b1b7d
- src/app/m5/M5Panel.tsx：a476d41542cb12f24f8a78c3eeda3ddbbf5c70ee0abbfdfcc087148fcff5e575
- src/app/m5/ClipEditRequestPanel.tsx：79ebe0881c3dde3cc96259e1f680cf352ffb67acd5f24c0ace01b8b52125815e
- src/app/m5/m5.css：c83c079029fe3f485ef701811cb2223d2a7a6b79497cdeed565ccf6f2fec892c
- src/app/system/SystemControlPanel.tsx：e34679234cde9320aa7d767fe08c72f86e51a67fdc0db5f2d07d60123a5f2400
- tests/agent-driven/product/native-observation-transport.test.ts：2203724f82fb9ea0e52e04c2ad4d01d5d22d9f4ce32700d44b9e8e3c7c22aeeb
- tests/agent-driven/product/observation-ui.test.tsx：65491f7738e5ec11256a6e26604136227f68b5dafb0c24e7500c444fb2624061
