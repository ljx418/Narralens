# 测试与人工质量评审方案

## 本轮实际执行

- Spec14项SHA检查通过；审批原JSON保留。
- 27个只读API GET成功；23类节点元数据与3图模板检查，配置权重名可选；无模型推理。
- 草稿Schema10个探针：两个示例通过，未知顶层字段拒绝；重复层ID/不存在目标/越界帧/缺source/无输出generated等被草稿放过，明确是待修缺口，不冒充门禁通过。
- 90秒样本完整解码2700帧、WAV2160000样本、原声范围字节一致、3张真实截帧、字幕范围与文本保存；原全片SHA复核。
- EBU R128测量保留实际−19.5LUFS/+0.2dBTP；不是音频质量PASS。
- 受保护核心/Skill/服务源与Spec保持字节不变；未运行全量pnpm check、工作台/原生渲染、浏览器、TTS、生图、人评。

## 下阶段自动化

| 线 | 有价值的反例/行为测试 | 既有回归复用 |
|---|---|---|
| A | 数据年份/引用/因果边界变化必须产生diff；用户锁定原话不可静默改；不得自造经历；未知字段不被剥掉放行 | agent-driven合同/CreativeService相关测试；旧Script/Storyboard仍有效 |
| B | 重复layer_id、dangling target、frame==duration、无效fps、无数据事实图、无来源数字、motion非确定性、字体溢出 | native-draft.test.ts / native-draft-real-render.test.ts / native-renderer.test.ts；真实frame(t)与原生编辑单样段 |
| C | unsupported参数不下发、不被念出；不同音频hash即失效；同duration不同词时序也重算；重复词重音定位；晚到结果不能采用 | process/test_personal_comfy.py；既有WAV检测和SenseVoice receipts；当前provider不扩充假接口 |
| 依赖 | 只改色彩不重TTS/Comfy；voice-only不改正文revision；meaning变更撤销旧内容批准；锁定镜头不被时长更新覆盖 | 现有impact/locks/controlled-recovery/created-source测试 |
| D | 真ID、真adoption、revision只+1、冲突拒绝、关服重开一致、改一处再导出 | project-coordinator.test.ts、host-coordinator-integration.test.ts及现有production-delivery集成范围 |

生产代码没有变更的阶段不反复跑完整1000项；共享合同或采用链改变时再跑相应依赖闭包及最终完整check/build。模型推理与重型渲染串行，预算不足就保留NOT_RUN。

## 人工评审

先核对本轮选段是否适合作为质量对照，不要求把旧样本评为合格。后续A：自然度、逻辑推进、具体程度、观点辨识、可信度、朗读顺畅，1–5分；平均≥4且可信度≥4仅拟议。

B：分别看因果机制、真实数据比较、手绘/Comfy概念资产；问“画面解释了什么关系”，而不是“颜色好不好看”。核数字/分母/年份、是否误把隐喻当纪实；区分源码可改与工作台实际元素可改。

C：同文三候选匿名顺序试听，一次一个音源；分别评自然/停顿/重音/克制/读稿感/过度表演。记录不同seed，盲听是偏好评估，不是单参数因果实验证明。音色身份沿用已认可声档，不要求重新录音。

D：在工作台播放选定范围，提出一项修改；确认声音/字幕/图层同步、旧片保留、无关段不重做；关服重开后再次导出。只有用户明确反馈可签人验，Agent评分不代签。

拟议评分、段落选择、声音方向由未来真实评审冻结，本轮仅样本字节冻结。所有待审入口给Windows路径。
