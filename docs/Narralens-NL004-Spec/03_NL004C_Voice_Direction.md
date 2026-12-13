# NL-004C — Voice Direction

## 目标
对语义段落独立设计节奏、停顿、重音、能量、情绪方向和句尾处理。音色身份与演绎参数分开管理。

## 复用
Draqiva、ComfyUI/CosyVoice3、SenseVoice、现有字幕对齐与 FFmpeg 拼接。第一项工作必须做 API capability audit；不得假设部署暴露所有情绪、语速、音高或 SSML 参数。

## VoiceDirection
voice_direction_id、paragraph_id、narration_revision、voice_profile_ref、delivery_mode、pace_target、energy_target、pause_before_ms、pause_after_ms、emphasis_spans、pronunciation_overrides、provider_capabilities_snapshot、rendered_audio_ref、audio_hash、actual_duration_ms、alignment_ref、status。

delivery_mode：neutral / explanatory / emphasis / reflective / urgent / restrained。

## 生成策略
1. 按语义段切分。
2. 创建 VoiceDirection。
3. 按能力审计结果映射真实 provider 参数。
4. 不支持参数标记 unsupported，不伪造成功；可用标点/句段切分/人工停顿作为替代。
5. 单段生成试听，确认后锁定。
6. 拼接前检查响度、静音、爆音、截断。
7. 重新 ASR/对齐，以实际音频时长为准。
8. 更新字幕、图解 reveal 和镜头时间依赖。
9. 仅重渲染受影响范围。

## 规则
不修改 narration_text 来实现重音；声音重生成不改变文案版本；文案改变使旧音频 stale；时长变化传播时序但不覆盖锁定镜头；共享音频需列出所有消费者；试听时一次只播放一个声音源。

## QA
机器：文件有效、无异常截断、拼接边界、响度符合现有规范、ASR 回转差异可见、字幕时间不越界、旧音频不被错误复用。
人工：自然度、停顿、重音、克制度、是否读稿或过度表演；同段 A/B 盲听。
