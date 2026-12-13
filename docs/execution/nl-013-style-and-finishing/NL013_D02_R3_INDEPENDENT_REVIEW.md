# NL-013 D-02 R3 独立复核

结论为 **候选编译证据通过，D-02 出门待修**。复核针对 W 工作树及实施回执 §7。归档的真实 Archify 源可提取「装备数量」，并用现有合同把它编译为独立可改色的标签。作者入口和源标签绑定有两个 P1。此次只读审源码并运行小套件，未启动浏览器或视频渲染。

| 级别 | 发现 | 关闭条件 |
| --- | --- | --- |
| P1 | 缺少实际作者入口。`authorCausalLabelLayer` 与 `causalLabelWindows` 定义在 `explainer-causal-label.ts:48,81`，现有调用都在测试、fixture 或 `evidence/authored-label-table.mts`。从 fixture 拼装归档源的候选会经过生产校验器、编译器与改色函数。生产作者或适配流程如何实际产出该候选尚无接线证据。 | 在既有作者路径接入显式选中的源节点，保留生成的 Storyboard 与选中标签，调用正常生产入口证明其可被重点色改动。 |
| P1 | 编译器以文本值决定省略范围。`explainer-scene-compiler.ts:20–25,48,69,102` 把语义层文本传给每个 SVG 嵌入。适配器在 `explainer-source-adapter.ts:178–185` 对单份 SVG 按文本计数及删除，未核对该文本是否来自已定位的节点。两个嵌入各有一个同文的合法标签时都可被删除。单个嵌入中唯一一个同文的普通文本也可被删除。 | 用嵌入来源与显式节点定位共同绑定省略，核对唯一被标记的源文本。补同文跨嵌入与普通同文文本的保真回归。 |

## 已复核证据

- 校验走现有 Saxes XML 和 CSS 静态白名单、字节摘要、内部引用，未引入外部数据调用。真实源的组和文本自身带标记，节点、定位、尺寸由现有适配器读出。第一段定位逻辑与面向编译的省略调用相互独立，见第二个 P1。
- 现有真实候选中编译 HTML 的「装备数量」只有一个文本元素，其他五条对照标签各一个。归档 SVG、两个摘要和原 reveal 组在候选中相等，原底图半透明色 `rgba(6,78,59,0.4)` 留存。重点色改动只到目标文字 fill。这里核的是输出结构，画面中不同帧的实际可见效果尚待播放证据。
- 独立复跑 `explainer-authored-causal-label`、`workflow-route-storyboard-chain`、`explainer-source-adapter`，87 项、3 文件全部通过。复跑冻结对照脚本，6 个旧场景的编译及嵌入规范化输出零差异，48 组 comparison 用例的行为及文案均无差异。
- 既有 `planNativeDraft` 在 `native-draft-plan.ts:198` 调 `checkExplainerScenes`，`NativeDraftAssembler` 在 `native-draft-assembler.ts:49,82` 调 plan 并将编译 HTML 写入工作区。本轮执行的是其组成函数。真实候选由完整 `planNativeDraft`／assembler 写盘，以及原生预览、关系标签与人工视觉确认皆未运行或未证实。实现交接报告所述缺媒体待主线核实，不能据此推断本机全部归档均无资产。

实现证据在 `Narralens-agents/main-integration/docs/execution/d02-chart-accent-conditional-chain/RECEIPT.md` §7。
