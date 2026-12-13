# 21:43研究片与90秒样本复现地图

本轮只执行90秒基线截取、解码和检查；没有执行全片生产命令。下列旧脚本会写旧准备目录/调用模型，**是历史复现路径而非本轮可直接重跑授权**。

输入根R=`C:\workSpace\videoWorkLine\Narralens\docs\execution\chat-to-video-v1\inputs\china-us-2040`。

| 阶段 | 真实文件 | 输出/约束 |
|---|---|---|
| 文案/旁白/镜头 | R/chapter-01..06-script.json；full-script-draft.json；原始conversation brief | 原文与spoken_text区分；当前旧字段audio_asset_id/null不抹去另表真实声音事实 |
| 生产准备 | full-film-preparation/prepare.py、production-preparation.json | 六章语义分组、字幕文本；不是正式Run |
| 声音 | produce-full-voice.py、voice-unit-plan.json、voice-progress.json、voice/*/voice-pilot*.json | 86unit，历史任务回执；已授权本地声音，不能重POST当复现 |
| ASR/时序 | align-full-voice.py、chapters/cXX/alignment.json、narration.wav、subtitles.ass | 24kHz音频→16k临时输入→SenseVoice CPU/VAD3000/SRT→字符插值→30fps |
| 图层 | build-charts.py、build-concept-graphics.py、rasterize-chart-layers.py、graphics、chart-manifest.json | 旧r4首章图层与后续概念图；人口官方预测/生产率假设区别保留 |
| 素材与裁剪 | render-plan.json.assets/.clips、旧r3 assets/manifest.json、extra-footage-probes.json、maintenance-source.json | 路径、来源/许可、offset、crop、duration、hash；缓存原件不重复下载 |
| 分章渲染 | render-full-film.py --chapter c01（其他章同理） | 当前离线FFmpeg脚本，单worker，原章摘要存在就核验复用；不绕过Host作正式采用 |
| 全片拼接/解码 | render-full-film.py 无--chapter；assemble-and-decode.launch.json | 6章串接、连续PCM master、AAC、39095帧全解码；不是原生工程Run |

历史真实参数数组在snapshots/render-c01.launch.json和assemble-and-decode.launch.json；对应脚本快照仅供审计，因__file__相对根及硬编码cache路径，**不能直接在snapshots目录执行并假称完整可移植复现**。要源重建，需先复制准备树到候选新目录、重定向输出/cache并核原始输入，不覆盖旧片；这属于后续Ticket，不是NL004.0。

本轮90秒命令完整数组：evidence/golden-extract-command.json。它复用既有FFmpeg，通过run-resource-bounded.py的review-encode单核/512MiB档执行；来源帧[1005,3675)加30帧尾停。输出独立golden-sample，不读写正式工程。原声WAV用PCM帧精确截取，尾加24000静音样本；检查见golden-validation.json。

重做同一个90秒基线时只改命令里的候选输出路径，保留-n拒绝覆盖；先核原chapter与冻结WAV hash，fresh预算预检。FFmpeg版本、所有输入hash与实际退出日志齐备；编码器/平台变化不保证MP4字节完全一致，不把视觉等价当bit-identical。

原片完整复现的限制：大素材与模型仍是本机外部引用，权重未重新全量hash；TTS的task随机seed/服务版本影响重新生成。已生成音频的字节复用可重建对照，重新TTS不承诺同hash。SOURCE_ONLY范围不代表存在正式OpenFilm项目。
