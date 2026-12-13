# Narralens NL-004 质量增强规格
版本：NL-004-SPEC-1.0｜日期：2026-12-02

## 目标与边界
NL-004 同步改善中文文案表达、解释图解、配音演绎。复用现有 Narralens Host、CreativeService、Job/lease/event/outbox、ProjectCoordinator、revision/snapshot/journal/recovery、OpenFilm、Draqiva、ComfyUI、CosyVoice3、SenseVoice 和 NativeRenderer。

不新增第二个最终渲染器、第二份时间线、第二套项目数据库、通用插件市场或自动发布系统。Remotion 仅用于研究镜头配方，不进入生产最终渲染链。

## 已确认创作方向
主视觉：混合式知识纪录片。辅助风格：handdrawn、cinematic、comfy、minimal。第一优先级：文案、图解、配音三者同步提升。

- Editorial：默认基底，清晰层级、专业图表、克制排版。
- Handdrawn：概念、关系、机制草图。
- Cinematic：少数关键揭示、纵深、视差与镜头运动。
- Comfy：氛围插画、材质、背景；不负责事实文字和数据。
- Minimal：数据密集时留白，延长阅读时间。

## 三条工作流
- NL-004A Human Narration：口语文案与论证质量。
- NL-004B Explainer Studio：解释场景、图解路由和 OpenFilm 场景编译。
- NL-004C Voice Direction：语义段配音指导、局部生成、时序和字幕依赖更新。

三条线共享稳定语义 ID 和时序，不各自维护时间线。

## 推荐顺序
1. NL-004.0 只读盘点与 90 秒黄金样本冻结。
2. A/B/C 分别产出候选，不改正式工程。
3. 人工评审选定版本。
4. 编译为 OpenFilm 可消费的场景/媒体。
5. 通过现有 Coordinator 受控采用。
6. 仅渲染受影响章节/片段并 QA。
7. 90 秒通过后推广六章。

本包是目标规格，不代表已实现。新字段须与仓库现有合同合并，不能覆盖既有权威 ID 和证据。
