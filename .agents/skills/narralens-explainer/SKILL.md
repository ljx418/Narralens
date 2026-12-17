---
name: narralens-explainer
description: 将研究旁白转换为有来源、可编辑、按解释顺序揭示的视频图解；支持流程机制、比较、趋势、时间轴和概念插画的路由与声音节拍交接。适用于旁白研究片的前景图表和机制解释。
---

# Narralens 视频图解

先回答「观众看完这一镜，应该多理解什么」，再选图形。当前项目允许保持既有视频衬底与全屏暗蒙板；不要因改前景重新生成背景。

## 工作顺序

1. 从原文提取问题、结论、支持材料与不确定性。保留用户追问，不伪造经历。把文案中可用画面解释的关系圈出，避免把段落全文搬上图。
2. 选表达语法：数值趋势→矢量曲线/面积；角色指标差异→对照/坡度图；传导机制→因果链/存量流量；年代变化→时间轴；地理关系→有来源的地图；抽象隐喻→手绘/Comfy插画。每镜围绕一个论证，不以固定数量强行堆图。
3. 先写作者层 `VisualPlan`：观众问题、主要解释意图、事实/假设/隐喻、来源与数据文件、语义锚点、选中配方及选择原因。然后转换到现有生产合同 `Storyboard.explainer_scenes` / `ExplainerScene`（真实合同在生产树 `src/contracts/agent-driven-types.ts` 和 `contracts/agent-driven-a.schema.json`）。旧 examples/flow.json 的字段仅是 legacy 作者试用格式，不得直接传入生产或创建第二套业务场景合同。读取 [实际配方路由](references/recipe-routing.md) 后选择已验证路径。
4. 输出关键状态图，核对标签、边方向、单位、年份和遮挡，再输出动效预览。坐标轴不可随旁白偷偷变换；同步年份；没有数据不画看似实测的曲线。事实图须带真实来源，来源元信息进入审片页，片内保留必要单位/年份，避免冗长图注。
5. 镜头切分依解释动作：提出疑问→揭示关系→突出反例→停留理解→进入下一问题。可借用 video-shotcraft 单镜头运动语法；先读准确镜头卡和许可，不整包安装，不引入第二条权威时间轴。研究片以语义/实测声音为时钟，不默认跟音乐节拍。
6. 配音单独交接：逐语义块标「追问／解释／对比／收束」、重音、停顿、可选相对速度。先核服务确实支持哪些控制；不把提示词当已生效的韵律参数。不默认变更本人音色、不全片乘速率；用两段相同文本比较。字幕根据选定音频重新对齐，仍保持一行。
7. 审片页并列展示规格、关键帧、真实动效与来源，分别记录文案、视觉和声音结论。工具检查通过不等于创意通过。旧 scripts/render.py 只做静态 SVG + 点击揭示 HTML；正式生成复用现有 Compiler/Assembler/Verifier/Coordinator/NativeRenderer。记录每一层实际状态，不把旧脚本、隔离页面或SOURCE_ONLY候选冒充正式采用。

需要从可读图解提升到对象、状态与整片艺术一致性时，读取 [对象与状态叙事](references/object-state-storytelling.md)。

四类候选的实际制作与回归方法见 [研究片的四类制作办法](references/editorial-visual-patterns.md)。

## Legacy 作者原型调用（不进入生产）

```bash
python3 scripts/render.py examples/flow.json /tmp/explainer-flow
```

支持 `flow` 和数值 `comparison`。输出 `.svg`、`.html`；后者点击/滑杆查看揭示状态。该脚本的其余图种仅是路由说明。当前实际接入状态以 references/recipe-routing.md 和项目检查点为准；不要继续扩展此脚本去重复实现上游图表。

项目调用前读取当前 `docs/process/15_RESOURCE_BUDGET_SPEC.md`。此脚本无浏览器、无模型；Comfy生成须另外检查实际节点、权重、资源与队列，只提交一个有记录的任务。使用本机 comfy-reference-assets 时先读其 SKILL；不要静默下载模型或调用远程计费节点。

手绘/Comfy的用途、图解字段与镜头规则见 [references/production.md](references/production.md)。

跨期数据动效优先查 [可运行的八种候选](motion/README.md)。区分固定排名揭示和跨期排序。只让数据变化或新的解释意图引发动作，末尾留出读数时间。另见 [中文风格与镜头配方](../../../docs/design/narralens-creative-system/VISUAL-STYLE-REUSE.md) 和 [配音交接](../../../docs/design/narralens-creative-system/DRAQIVA-VOICE-HANDOFF.md)。
