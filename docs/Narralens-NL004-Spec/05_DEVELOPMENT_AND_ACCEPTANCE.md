# NL-004 开发计划与验收

## NL-004.0 Inventory & Golden Sample
只读定位现有 Skills、Draqiva API、ComfyUI workflow、SenseVoice、字幕、ExplainerSceneCompiler（若存在）、Assembler/Renderer/Coordinator，以及 21:43 研究片复现路径。冻结 60–120 秒真实样本的原稿、claim/source、原配音、字幕、工程范围、hash 和 GPU/内存/磁盘基线。

## NL-004A Human Narration
A1 schema 与 claim/source binding；A2 叙事诊断和三版本；A3 meaning/claim diff；A4 文案 QA 和人工评审。出口：用户选定文案、事实主张可追溯、无虚构经历。

## NL-004B Explainer Studio
B1 解释任务分类与 VisualPlan；B2 SceneSpec schema/validator；B3 renderer routing；B4 三个 recipe：causal_chain、comparison_chart、concept_illustration；B5 OpenFilm compiler adapter；B6 visual QA/来源/编辑性 manifest。出口：一个章节三种真实解释场景；数据可核验；采用后仍可编辑。

## NL-004C Voice Direction
C1 Draqiva/CosyVoice capability audit；C2 schema；C3 语义段生成试听；C4 ASR/alignment refresh；C5 audio QA/依赖。出口：同段三种演绎候选，至少两种有真实声音差异；可单段采用/回退。

## NL-004D Integrated 90s Proof
三线共享 ID/时间映射；单项修改只使依赖产物 stale；一次真实 OpenFilm adoption、render、close/reopen、edit、rerender。出口：人工评审通过，证据绑定最终 commit 和素材 hash。

## NL-005 Full Film
按质量缺口逐章应用，不无条件重做六章；章节渲染与缓存；任务限流；全片播放、字幕、音频、黑帧、图解和来源检查。

## 资源策略
GPU 重任务受控串行；先低分辨率/短时预览；SVG/Plot 优先；缓存 key 含输入 hash、workflow/model version、参数和 SceneSpec hash；不因旁白标点修改重生成所有图像；只重渲染受影响镜头。

## 质量验收
文案：事实 claim/source 全绑定；meaning change 重审；人工六维 1–5 分，建议平均≥4、可信度≥4（拟议阈值，黄金样本后冻结）。
图解：至少因果机制、数据比较、概念插画三种；至少一个真实数据图、一个可编辑 SVG/HTML 场景、一个保留源文件的手绘或 ComfyUI 辅助资产；数字/单位/分母/时间/来源一致；无溢出遮挡；观众能说出图解解释的关系。
配音：每语义段有 VoiceDirection；三候选试听、两种真实差异；ASR 回转差异可见；时长变化更新字幕/图解时序。
工程：Coordinator 采用；revision +1；impact 准确；锁定不变；重开一致；预览与输出一致；无关任务不重跑。

## 不纳入
无人审查全片文案、一次性实现所有图解、Remotion 生产渲染、自动发布、插件市场、多用户。
