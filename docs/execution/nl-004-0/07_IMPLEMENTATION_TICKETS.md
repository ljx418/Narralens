# NL-004A/B/C 具体实施Ticket（本轮未实施）

唯一主阶段仍NL-004；A/B/C是已批准子线，不新增平行项目编号。原NL-005声音工作归入本次C；本Spec的NL-005为六章推广，NL-006/007审改/最终交付仍保留。正式机器计划旧字段不得被当作本轮已实施；开发前用此映射同步，不静默删掉历史证据。

MAIN Codex先冻结共享兼容方案；之后可按文件边界并行候选，但生产闭包单writer、GPU重任务串行。独立只读审查集中在共享合同与D集成出口，不把每个小Ticket做多轮模块外审。

| Ticket | 具体范围/路径（W为实施树） | 可验证出口 | 依赖与限制 |
|---|---|---|---|
| NL-004A1 合同/ID映射 | 现有agent-driven-a.schema.json的Script/Storyboard边界评估，先在候选区写Narration/Claim/Source格式及映射；草稿仅为输入，不覆盖原合同 | 旧样本仍通过；新增字段不能偷偷进入闭合payload；标明原ID、审计别名、来源hash与状态权威 | 所有生产合同修改先做兼容设计；不建第二内容库 |
| NL-004A2 文案候选 | 复用skills/narralens-lib/lib/outline-composer.md；给冻结3段产clear/conversational/tension | 最多三版，同claim集合/结论边界；保留自然朗读稿和审计层 | A1；只候选，不生成整片 |
| NL-004A3 差异与QA | 新增小型候选检查器，输出claim_diff/meaning_change、无来源数字/引语/因果、重复/长句诊断 | 删改事实、把推测改确定、虚构亲历均能被标出；机器不签人味 | A2；问题/分析不强迫伪造source，明确分类 |
| NL-004A4 人评 | 用本轮90秒段落对照原稿与候选，记录用户选版/修改 | 六维评分和语义变化确认，锁定新文案hash | 无用户选择不伪造approved；拟议平均≥4/可信度≥4仍待冻结 |
| NL-004B1 解释计划 | 扩展B/.agents/skills/narralens-explainer，不重做整套Skill；选compare/causal/concept三场景 | 每镜有理解任务、证据/边界、1–3方案、揭示顺序 | A1；现有pilot仅flow/comparison |
| NL-004B2 Schema+语义校验 | 候选区修订SceneSpec草案与validator，再确定合同接入；原Spec包不改写 | 唯一层ID/目标存在、0<=frame<duration、排序、30fps、相对范围、事实/数据绑定、状态回执均校验 | A1；针对本轮schema-probes反例打红；不新建Job |
| NL-004B3 确定性recipe | 复用SVG/HTML试用，因果链、真实比较与手绘概念源；可按需Plot/Excalidraw | 来源/单位/年份正确；每步一理解动作，源码可改；至少三类 | B1/B2；无数据不画预测曲线 |
| NL-004B4 本机图像候选 | 仅当有理解收益时复用tools/personal-comfy.py + 一套已核模板；先Qwen，H3后备 | 真参考图/提示/seed/模型/节点/version/hash、成功输出与实测资源；AI标识；按prompt取消 | GPU预算未实测→NO-GO执行；可用手绘满足概念资产出口，不等待重模型 |
| NL-004B5 原生Compiler | W/src/host/render/explainer-scene-compiler.ts（拟新增薄适配）+ native-draft-assembler/plan/ports的最小兼容扩展 | 既有frame(t)渲染同一scene；层名和源映射稳定；实际验证工作台编辑，不能仅凭SVG源声称逐元素编辑 | B2/B3；现有资产kind仅video/audio，先证明图像/源绑定方案；不新增Renderer |
| NL-004B6 视觉QA | 安全区/单行字幕/前景层级/实际揭示时序/本机字体；只渲染所选范围 | 无溢出遮挡；观众能说出关系；源/preview/manifest同版 | B5及C4实际时间；浏览器8GiB门槛不可绕过 |
| NL-004C1 能力映射 | 复用Draqiva真实API、本轮matrix；更新visual-and-voice-intent过时描述；定义VoiceDirection映射 | soft_hint/unsupported/真实支持区分；不发送SSML/任意浮点pace/虚构cancel字段 | A1；不修改邻项目provider合同来假装已有能力 |
| NL-004C2 VoiceDirection候选合同 | 定pace单位/基准、字符范围与同字重复歧义、能力快照hash、产物必需条件与状态 | 无真实音频不能generated；模型结果不等于approved/adopted；文案与声音revision分离 | C1；共享状态rendered/cancelled归属先决议 |
| NL-004C3 三演绎候选 | 同一选定语义段，neutral/explanatory/reflective等三版，复用本人音色和现有短任务 | 至少两版有实际可听差异，盲听记录；保留seed并披露混杂，不能据三次随机结果证明参数因果 | A4/C2；不改正文来假装重音，暂不重整90秒声音 |
| NL-004C4 对齐回流 | 从现有align-full-voice.py封装测时/锚点输入输出；复用SenseVoice CPU | 音频hash变更重测；cue/reveal全在整数帧内，不把字符插值称强制对齐 | C3；不新建第二时间线 |
| NL-004C5 音频与依赖QA | 按既有WAV/ffmpeg工具核响度/真峰值/拼接/ASR/取消晚到结果；做小型依赖规则 | 本轮+0.2dBTP问题明确处理；拟议−16LUFS附近与≤−1dBTP须先核现有规范并人审；单段替换只影响消费者 | C4；不要因样本平均响度差异全片归一化；模型内归一化不替代最终测量 |
| NL-004D1 集成前绑定 | 读取真实Host项目、clip、revision/snapshot；绑定所选段，确认meaning_change与候选批准 | 不把c01-sXX当真实clipID，不造impact/approval | A4/B6/C5；正式采用前NO-GO |
| NL-004D2 90秒闭环 | 复用现有prepared-source/Coordinator/locks/impact/NativeRenderer | 一次真实采用revision+1；render、close/reopen、改一层/一句、rerender；无关素材不重生成 | 禁止绕过Coordinator；原片保留；集成人验后才NL-005推广 |

## 顺序与停点

1. A1 + B2/C2合同映射先完成；A2/B1/C1可共享只读输入并行准备。
2. A候选先选定，B确定性图解同步推进；C只用选定文字试听，避免重做。
3. 本机生成和原生预览按资源门运行；未满足时做确定性源/手绘，不盲试模型。
4. A/B/C候选人验后才进入D；D通过再逐章推广，不一次性重制21分钟。

GO只意味着可准备这些Ticket，不代表本轮已开始实施、用户已选段、模型已就绪或正式采用获准。
