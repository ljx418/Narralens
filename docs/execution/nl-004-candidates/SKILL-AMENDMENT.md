# 复用现有Skill的候选增补（尚未安装）

现有narralens-explainer、outline-composer及visual-and-voice-intent保持不变，避免改动冻结来源。本文件只提出后续合并内容，不注册第二套同名Skill。

- 文案：沿用outline-composer/个人叙事方法卡的提问—区分—解释结构；不模仿具体UP口头禅或编造亲历。新增候选固定claim/source/paragraph hash及三种表达对照。
- 图解：沿用narralens-explainer的理解任务、揭示顺序、确定性SVG和frame接口，补数据比较/条件因果/手绘概念recipe。参考Archify的分层与实体关系检查，但未调用Archify生图引擎；没有AI图像生成或新增事实图表文字。
- 视觉：本轮应用Visual Storyteller与frontend-design的叙事聚焦、逐步揭示、一次一个场景和连续正文；不用营销指标冒充创作质量验收。
- 声音：将visual-and-voice-intent过时的服务待接描述在未来正式增补中替换为能力快照；每项控制标明supported/soft/unsupported。未试听不得标效果通过。
- 候选校验入口：scripts/validate_candidates.py；反例：scripts/test_candidates.py；源：scripts/compile_visual_sources.py。原栅格化脚本原字节复用，不另建生产渲染器。
- 合并条件：用户选方向、生产合同兼容与B5真实接入确定后再更新现有Skill；当前不声称已安装或完成生产接线。
