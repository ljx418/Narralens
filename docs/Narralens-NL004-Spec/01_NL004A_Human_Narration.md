# NL-004A — Human Narration

## 目标
把研究材料与观点转化为可信、自然、有作者判断的中文讲述稿；不靠口头禅制造“人味”，不虚构亲历，不牺牲准确性。

## 输入
CreativeTask、用户原话与核心观点、SourceRegistry、ClaimRegister、旧稿与反馈、章节/段落时长预算。

## 段落输出
paragraph_id、chapter_id、order、narration_text、intent、claim_refs、source_refs、author_voice_note、visual_intent、delivery_intent、estimated_duration_ms、status。

intent 枚举：hook / question / claim / evidence / mechanism / counterpoint / implication / transition / conclusion。

## 章节结构
按内容选择：具体问题/场景 → 常见直觉或认知落差 → 核心判断 → 事实数据 → 机制解释 → 反例/边界 → 回到核心问题。不是机械模板。

每章包含 chapter_question、chapter_thesis、evidence_chain、unresolved_questions、chapter_takeaway。

## 多版本
关键段落最多三版：clear、conversational、tension。保持相同 claim set 和结论边界，输出 claim_diff 与 meaning_change。meaning_change=true 时必须用户重新确认。

## 质量门
机器检查：事实句是否绑定 claim/source；无来源数字、日期、引语、因果断言；长句、重复、抽象名词堆叠、同句式和口头禅异常。
人工 1–5 分：自然度、逻辑推进、具体程度、观点辨识度、可信度、朗读顺畅度。建议黄金样本平均≥4，可信度≥4；这是拟议阈值，须用户评审后冻结。

## 不变量
用户原话/观点/引用可分别锁定；事实、推断、价值判断区分；不得虚构第一人称经历；不得把相关性写成因果；修改不得静默改变来源关联；批准后生成内容 hash，修改创建新 revision。
