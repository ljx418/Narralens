# NL-004B — Explainer Studio Skill

## 目标
把旁白中的理解任务转为结构化解释场景，生成可编辑、可追溯、与旁白时序关联的视觉层。优先确定性 SVG/HTML；必要时使用 Excalidraw 或 ComfyUI；最终由现有 OpenFilm NativeRenderer 渲染。

## 解释任务
compare、causal_chain、process、timeline、structure、relationship、flow、scenario、concept、evidence。

## 视觉路由
- 准确数据、趋势、人口结构：Observable Plot/D3/SVG；禁止图像模型生成数字、坐标轴。
- 因果、流程、关系：SVG/HTML；借鉴 Archify 的 schema、布局与验证方法。
- 手绘概念：Excalidraw 可编辑 JSON；保留源文件。
- 氛围插画、概念重建、背景：本机 ComfyUI 固定 workflow；必须标识 AI 生成，不得冒充历史/新闻证据。
- 真实事件：自有或授权素材，来源与许可可追溯。
- 动态镜头：OpenFilm scene/frame(t)；从 video-shotcraft 提炼 recipe，不引入 Remotion 生产渲染。

## Skill 流程
1. 读取 NarrationSegment、ClaimRegister、SourceRegistry。
2. 识别 explain_intent，提出 1–3 个视觉方案。
3. 生成 VisualPlan：理解目标、数据来源、层级、揭示顺序、时长。
4. 审核方案。
5. 路由 SVG/Plot、Excalidraw、ComfyUI 或真实素材。
6. 生成 source、preview、manifest。
7. ExplainerSceneCompiler 转换为 OpenFilm scene/layer。
8. 预览后经 Coordinator 采用。
9. QA：数据、文字安全区、对比度、节奏、遮挡、渲染。

## ExplainerSceneSpec
scene_id、chapter_id、shot_id、paragraph_id、explain_intent、visual_intent、primary_style、supporting_styles、duration_frames、fps_ref、claims、sources、dataset_ref、layers、reveal_steps、motion_recipe_ref、generated_assets、provenance、qa_status、approval_status。

layers 使用稳定 layer_id，声明 kind/source_ref/editable/z_index/layout/style。reveal_steps 使用相对帧偏移，不使用浮点秒累积。

## 数据图表规则
保存单位、分母、时间范围、地区、来源、更新时间；坐标轴截断须明确；关键数字和因果箭头绑定 claim/source；无法验证的数据不得生成确定性图表。

## ComfyUI Port
只调用已验证 workflow。固定 workflow_id/version、输入输出节点映射、模型/LoRA/VAE/节点版本；记录 seed/prompt/model/parameters/output hash；支持取消/超时/失败/排队。先打通一个 workflow，再加第二个。GPU 与 Draqiva 共用资源时串行或统一排队。

## 复用
Archify：结构化图解方法，不作为所有图表引擎。
Excalidraw Diagram Skill：可编辑 scene JSON、稳定 ID。
hand-drawn-diagrams：图类型路由方法，生产优先本地文件。
Observable Plot：确定性 SVG/HTML 数据图。
video-shotcraft：提炼意图、参数和 QA；不引入 Remotion Workbench。
video-talkcraft：只研究方法；PolyForm Noncommercial 许可下不得未经授权作为商业生产依赖。
