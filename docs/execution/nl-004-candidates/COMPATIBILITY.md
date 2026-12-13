# NL-004 候选接入与后续实施边界

本包是候选文件与校验工具，不是生产合同注册、第二内容库、时间线、渲染器或Job库。原Spec和NL-004.0保持原字节；新合同仅在本包内使用。

## 共享合同

NarrationCandidate、ExplainerSceneCandidate、VoiceDirectionCandidate三份闭合schema加语义校验。原生产Script闭合形态只接受kind及paragraphs内的paragraph_id/text。先校验候选，再显式投影；legacy-script-projection三份已通过真实旧Script schema，未POST。审计字段保留sidecar，不能丢失后声称全部已接入。

段落沿用c01-p02/p03/p04，它们是内容ID，不是正式clipID。revision是正文SHA256。声音字符范围采用Unicode码点，不用JS UTF-16索引冒充；后续调用需保持转换。重复文本按位置绑定。状态词汇统一，但候选入口拒绝自签approved/adopted/rendered，段落同样拒绝；任何真实采用必须另走现有批准与ProjectCoordinator。

## 图解

复用narralens-explainer解释计划方式、原片未改的SVG子集栅格化脚本及OpenFilm既有frame(t)接口形态。新增编译脚本只生成本地源；它不是生产ExplainerSceneCompiler。因果/概念为分析示意，不是证实因果或部署预测。数据图绑定来源、国家、年份、分母、单位及几何，不能替换标签而保留错值。

每个场景900帧是独立演示预算，不是新的工程时间线。HTML可点击源演示不证明原生解析、确定性渲染、工作台逐元素编辑。B5还需核NativeDraftAsset当前仅video/audio的边界、图像/源引用与Assembler最小扩展；不得直接把候选写入正式film.html。Excalidraw源尚未在实际编辑器导入验证。

## 声音

能力矩阵与OpenAPI来自NL-004.0冻结快照，描述当次核验，不等于服务当前在线。三份请求均NOT_SUBMITTED，输出与时长/对齐为空。原生normal=1.0相同，不通过后期加速造成假差异；文本相同，语气仅软提示。PWT转为宾大世界表是独立spoken_text别名，不改正文。精确重音/能量/SSML/phoneme/seed/cancel/idempotency无已证公开接口，不发送伪字段。

先选稿，再fresh健康/队列/资源准入，再短段顺序试听。每任务保留实际UUID、能力快照、输入/输出hash、资源日志；不能重复POST修观察超时。随机seed不可固定，三次差异不证明单参数因果。

## 依赖与局部失效规则（设计约束，非已接线运行机制）

|变更|必须重验/重算|可保留|
|---|---|---|
|正文或spoken别名|声音、实测时长、字幕对齐及消费段落揭示|未消费段落的既有媒体|
|声音/停顿/演绎|音频hash、响度/真峰、对齐、cue/reveal整数帧|正文与无关素材|
|图表数据/单位/年份|来源与claim核查、数值几何、画面及相关文案适用性|不涉及该事实的声音|
|纯色板/布局|视觉安全区与对应渲染|正文、音轨、已证时长|
|源/计划/rights/正式revision漂移|现有impact/锁/快照前置重验|候选历史及原片|

不做第二依赖数据库；本表将在C4/B5/D消费现有事实与状态机。旧黄金样本真峰+0.2dBTP必须保留风险，新声音测量后处理，不先全片归一化。

## 实施顺序与出门

1. 本包收口：三文案/三图/三声音意图，合同与语义测试，静态预览与独立只读复核，集中人审。
2. 人审只选内容与表现方向，不等于声音已听、原生已验或正式采用获批。随后C3短段试听→C4/C5实际测时/音频QA；B5/B6所选图解接既有原生链并验证编辑。
3. 另行进入NL-004D：真实项目/clip/revision绑定，现有Coordinator采用、render、重开、局部修改再导出。
4. D人审后才进入NL-005逐章推广；NL-006工作台审改和NL-007第二主题/交付仍未通过。V2/V3保持后置。
