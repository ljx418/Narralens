# 旁白 → 镜头用途与声音意图
每镜绑定具体旁白句，说明画面证明/解释/对照/过渡的作用。列真实候选来源、画面内容、概念卡文案、素材缺口；未知候选标待找，不用无关风景填时长。参考UP视频不自动成为可采用素材。原生工程仍是唯一编辑timeline。
声音由同工作空间未来服务提供，手册未交付。现在只交section_id/utterance_id/spoken_text、script_version、语气/语速/重音/停顿/读音备注。示例见canonical docs/execution/v1-creative-quality/voice-intent-example.json，明确为内容交接草案，非运行API。
无服务绑定/实际音频时：audio_asset_id、actual_duration_seconds为空，generation_status=NOT_REQUESTED。estimated duration可空或标估计，不能写实测帧数、伪造任务ID、音色ID、成功回执或SSML能力。
旁白短句和字幕文字可先校对；精确cue/段界必须用真实声音复核。未来服务结果仍经既有资产入口、真实媒体探测与受控工程采用；声音替换引发的时长/字幕/镜头变化需重算，不裸改author source。旧SAPI是兼容历史路径，非本阶段新声音验收。
