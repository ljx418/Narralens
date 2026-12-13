# NL-004 共享合同与依赖

## ID
project_id、chapter_id、paragraph_id、claim_id、shot_id、scene_id、layer_id、voice_direction_id、asset_id。shot 与 OpenFilm native clip 不要求一对一；一个 shot 可含多个 native clips，一个 paragraph 可被多个 shot 消费。

## 依赖图
Narration revision → voice render → ASR/alignment → subtitle timing → scene reveal → shot/chapter timing → render。
Explainer data/source revision → chart source → SceneSpec → OpenFilm scene → render。
VoiceDirection-only change → voice render → alignment → subtitle/reveal（若时长改变）→ render。

## 状态
draft → generated → review → approved → adopted → rendered；异常状态 failed/stale/blocked/cancelled。approved 不等于 adopted；adopted 不等于 rendered。

## 受控采用
候选先暂存。采用时通过现有 ProjectCoordinator：校验 revision 与依赖 hash、三类锁、impact snapshot；只写批准对象；失败走 compensation/recovery；成功 revision 恰好 +1；保留源文件、参数、来源、license、模型和 hash。

## 局部重渲染
仅图解变化：重建对应 scene/片段。
声音演绎变化但时长不变：重生成对应音频和消费者。
声音时长变化：重新对齐并传播后续依赖，锁定节点提示冲突。
文案变化：旧音频、字幕和相关视觉语义标 stale。
ComfyUI 背景变化：只替换对应 asset，不重生成确定性图表。
