# TTS Provider Capability Matrix

证据：evidence/live-readonly-api.json、node-module-fingerprints.json、protected-code-before.json；底层实现文件见代码地图。结构支持、代码路径、实际听感为三种不同证据。

| 能力 | 公共映射 | 证据与真实支持 | 下阶段规则 |
|---|---|---|---|
| 本人音色 | voice_id + 已授权reference | API与完整片历史产物证明可用；本轮未合成；supported_existing | 不重注册/不覆盖声档；继续仅本地授权用途 |
| 语速档 | delivery.speed=slow/normal/fast → 0.9/1/1.1 | 真实API/编译/节点字段均可见；底层mel时轴插值；supported_acoustic_timescale_not_prosody | 不把任意pace_target直接下发；默认1.0，速度效果需听审 |
| 风格/情绪 | style/emotion/extra_instruction → instruction文本 | 真实软提示管线；无本轮参数效果试听；soft_hint_unverified_effect | 保留意图和实际请求，不签精确情绪控制 |
| 行间隔 | pause_policy natural/strict/minimal → .15/0/.05s | 源码构造Silence；strict=0不消除模型内部所有停顿；supported_inserted_gap | 按语义块，不按每条字幕断开 |
| 显式停顿 | script.format=light_markup + [pause=1..10000ms] | API解析并下发[pause秒]，实际节点插入Silence；supported_nonverbal_gap | VoiceDirection前后停顿可映射拼接层，须记录，不篡改narration_text |
| 逐词重音 | 无强类型字段 | 只能尝试软提示；没有强度/位置保证；unsupported_precise; optional_soft_hint | 文本范围先校验；保留unsupported而非伪造成功 |
| 能量/响度 | 无energy参数；节点统一响度归一化 | 目标-16LUFS或RMS近似，峰值限制会降低实际响度；unsupported_semantic_energy | energy仅导演意图；本次基线-19.5LUFS/+0.2dBTP，不能当合格证明 |
| 发音覆盖/音素/音高 | 无公开phoneme/pitch/lexicon接口 | 当前生产脚本有AI/PWT等spoken_text规范化；unsupported_native | 显式alias适配须保持文案/字幕原文与语义，不伪造SSML支持 |
| SSML | 无SSML格式，只有plain_text/light_markup | OpenAPI与parser无SSML分支；unsupported | 拒绝或列替代，不将XML直接送去朗读 |
| 随机种子 | API无seed；task UUID派生节点seed | 内部确有seed，但每次请求变化；not_publicly_controllable | 三候选记录seed；不把差异全部归因语气。若要因果实验另作受控provider合同 |
| 取消 | 无公共cancel路由 | Narralens既有pilot有外部prompt级取消措施，不等于Draqiva自身保证；not_public_api | 复用已核prompt协作取消，拒绝全局interrupt；晚到结果留候选，不自动采用 |
| 幂等/重试 | 无公共idempotency_key | Draqiva可跟踪同prompt未知响应；客户端重POST仍可能重复；not_public_api | 复用现有submission-intent与回执；超时未知先查同task/prompt，不盲重提 |
| 能力发现 | 无专门capability路由 | 可GET openapi/health和节点schema；bridge_audit_only | 本轮matrix快照必须绑定代码/模板/节点摘要 |
| 音频/对齐结果 | WAV/result/hash/duration；无word timestamps | API返回有效WAV与sample信息；audio_supported_alignment_external | SenseVoice独立测时，不能伪造provider词时间戳 |

API关键路由：GET /health、/health/comfyui、/openapi.json；POST /api/v1/voiceover/generate；GET /api/v1/tasks/{task_id}、/result、/audio。POST本轮全部未调用。
