# 后端实际调用与视频交接

这是一套方法库与薄适配，不是新的生成平台。所有后端共用本项目的来源、候选产物、音轨和Coordinator。

|后端|实际输出|交接注意|
|---|---|---|
|Observable Plot/D3|实际库生成的SVG与原始数据/图形参数|保留path、group、transform、clipPath、单位与年份；不是手工模拟库风格|
|Archify|v2作者源＋真实CLI生成HTML/SVG与验证回执|读取其Skill，validate/deliver/browser/视觉结论分开；自动布局不等于视频构图完成|
|Excalidraw|可编辑.excalidraw＋官方exportToSvg产物|稳定seed/ID，保留曲线与笔触；simple-svg回退单独标注，不冒充正式输出|
|hand-drawn-diagrams|选型/手绘表达方法|复用本地Excalidraw源，不默认上传到托管编辑器|
|video-shotcraft|具体卡片版本、适用意图、运动参数|只把所需配方移植到既有frame(t)，不启Remotion最终渲染或另起工作台|
|本地ComfyUI|已验证workflow输入输出、seed/模型/节点版本和图像hash|只概念插画；不用图像生成准确文字和数据，不下载模型，不抢共享任务|

## 实际证据记录

每项保存backend/version/license/source/command/exit/output_sha256、源文件、限制。状态依次区分RESEARCHED、INSTALLED、GENERATED、ADAPTED、NATIVE_RENDERED、ADOPTED；不存在产物即不能记GENERATED。后端不适用可说明理由，不追求每镜使用所有工具。

## 一条时间权威

作者源的steps仅表达语义揭示顺序。音轨选定后，把anchor_id绑定已有对齐结果中的整数帧；音频hash不匹配应拒绝绑定。禁止在Skill内建立另一套时间轴或Job数据库。原生frame(t)应可乱序调用，恢复到同一帧状态，不依赖前一帧执行。

## 保真适配门

以同源上游SVG和编译后的原生镜头检查路径、文本、颜色、线宽、分组与变换。拒绝不支持元素，不静默丢弃。脚本/外链/动态注入按现有源合同隔离；不要通过整图截图丢掉所有可编辑信息后宣称矢量可编辑。正式工程写入仍由ProjectCoordinator；候选目录不等于采用。


## 2026-12-03 实施增量（不代签原生验收）

真实Plot0.6.19、Archify2.17与Excalidraw0.18.1正式SVG输出及各自来源摘要见 docs/execution/nl-004-vector-adapter/sample-sources。生产受限SVG adapter/Compiler已实现，图源仍是候选，正式采用必须走既有Coordinator。

旁白驱动的新SVG镜头必须携带 timing_binding，绑定实际registry音轨摘要、镜头绝对起点与完整subtitle_cues摘要；更换同长度配音也不能复用旧绑定。静音图与历史primitive兼容不代表完成音频对齐。

局部motion port为unit_reveal@1：参考固定commit的chart-live-moves/B，移植150/13弹簧和三批8帧错峰到既有frame(t)，保留实际Plot格子与最终位置，动作后静止。不是完整三幕swarm demo。仅允许已登记SVG group中1..512个实际rect/circle/ellipse单位、至少25帧；定义容器、use实例、父子两步同时控制同一单位均拒。详细参数、许可、明确未移植部分见sample-sources/shotcraft/unit-grid-port.json。原生运动效果仍待实片验证。
