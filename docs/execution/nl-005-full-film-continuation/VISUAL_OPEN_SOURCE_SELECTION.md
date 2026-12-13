# NL-005 四类样本开源选型

本轮核对公开资料和本地现有接线。以下为选型及试验计划，候选画面尚未制作。现有 build-community-charts.mjs 和 candidate/community-charts/PROVENANCE.json 证明固定 ztd-charts 0.13.1 已实际生成 SVG。默认以这一现有链为比较基线。

| 样本 | 首选与用途 | 对照验收 |
|---|---|---|
| c01-p02 比较图 | 复用 [ztd-charts](https://github.com/Junhan2/ztd-charts) SVG 和 [DataMagic](https://github.com/HKUSTDial/DataMagic) 已选配方的揭示方法。把两个比较项放在共同零点，加入差值标注。减少卡片边框和标题层数，并让竞争焦点随旁白迁移。 | 原值、单位和零点一致。缩小播放仍看得清差值和比较对象。 |
| c03-p03 趋势图 | 复用 ztd 现有曲线，参考 [Observable Plot](https://observablehq.github.io/plot/why-plot) 的图层与 SVG 表达，先试关键年游标、近线标注和参照降权。固定 ztd 输出难以承载其中一项再做同数据的 Plot 对照。 | 保留尺度、时间和投影属性。观众能定位正在讲的年份与曲线，标签在三个关键状态均无碰撞。 |
| c04-p02 机制插画 | [Inkscape](https://inkscape.org/about/features/) 作为作者侧分层 SVG 工具。将传送台、订单、闸门和出口绘成原创、可编辑图层，利用对象停留和分流说明条件。 [Excalidraw](https://github.com/excalidraw/excalidraw) 用于草图比较和可编辑结构，手绘质感只在确有叙事价值时启用。 | 主体从轮廓即可辨别。关键状态至少能看出通过与阻断的区别。缩放后边缘清楚，光向和线重一致。 |
| 实拍混合 | 复用现有 FFmpeg 做素材裁切和基础色调匹配，沿现有 HTML/SVG 场景合成轮廓、引导线和局部蒙板。先用原帧时钟做同对象接续。只有既有能力不足时才评估可定位时间的 [Web Animations](https://www.w3.org/TR/web-animations-1/#dom-animation-currenttime)。[FFmpeg 滤镜文档](https://ffmpeg.org/ffmpeg-filters.html) | 选一段贴题实拍，对照全幅盖板与局部标注。当视线从实物转到图解时能认出同一对象，蒙板、叠层和单行字幕无冲突。 |

优先试做机制插画和实拍混合。这两类的主体造型和镜头衔接缺口最大。比较与趋势继续复用固定源。每个候选交实际合成 PNG、可编辑源、进入与退出连续短片及同内容 r7 对照。新增代码前冻结所选上游版本、许可与素材出处，再在既有 Compiler 和 NativeRenderer 验证正向播放、倒序定位与同帧重开。通过后回填现有 explainer Skill 的选型与审美检查。审美出口见 VISUAL_ART_ACCEPTANCE.md。
