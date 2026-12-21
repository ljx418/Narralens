# V5 三题材本机候选 · 2026-12-21

[审片室](../../../var/main-transfer/NL-029/acceptance.html) · [文件与耗时](../../../var/main-transfer/NL-029/production.html) · [末帧](../../../var/main-transfer/NL-029/atlas.html) · [操作手册](../../../skills/narralens/auto-edit/operating-manual.md)。本机私有附件不随 Git 分发。公共协调资料在 videoWorkLine/docs/cross-project/video-production/01 至 06。

|位置|已使用与核验|仍需验证|
|---|---|---|
|NL-023 C02/C03|沿用七章九句，voice_patch 独立改一句。知识类改用本次初筛统计，五页无声讲解。director.md 列出试剪取向|实际朗读、授权新音与语气对照|
|NL-024 C03/C06|v5_cut.py → style_cut.validate → export-candidate.ts。旅行 33 镜五张照片，烧烤 19 镜两张照片。保留原顺序，调整段尾，sound_bridge 在相邻镜内借 200 ms 环境声|听辨是否重复对白。旅行第 19 镜、美食第 2 镜稳定性和历史 14 条部分抽样未重判。未增加跟踪或全量重识别|
|NL-025 C05|motion.js 八个模拟示例通过回跳、留读与换数快照。selection_story.py 另用可追溯点阵解释初筛。原版 D3 shape 3.2.0/path 3.1.0 ISC 见 motion/lib|无八图正式工程白名单或新声同步。DataMagic、ztd、Archify、Excalidraw、Vizzu 等未新增生产调用|
|NL-026 C04/C05|实拍与照片，知识片冷暖静帧比较|未发现可调用白名单实例。ComfyUI 未生成。Stickman、Lemo、Shotcraft 等未新增运行与许可验收|
|NL-027 C04/C11|city_mix.py 调 Draqiva CPU 器乐 deliver，核字节并侧链避让，前 5 秒留现场，55–60 秒收束。可回原声。Navia 合成字幕相对时码与空串拒绝通过|非 YuE2。配音仅模拟，语速音高情绪为意图。LVW 未激活，ASR 真机未跑|
|NL-028 C11/C12|实拍源区间快速装配、知识片 OpenFilm render。三片和试混完整解码。实拍 5241 / 2556 帧，音画时长一致，仅首帧黑与旧版一致。7 张照片中点相关系数 ≥0.939|未逐镜人工听看、OCR、口播、全片响度或主观清晰度签收。快速预览依赖预切代理和音频滤镜，单开 film.html 不能复现混音|
|NL-029 C01/C12|独立席换 3/4 镜，17 镜未改，范围外 2331 个视频包相同。独立改稿未配音。另两轮 8、11 镜分别变化 67、148 包，原声包一致，撤销重导视频包复原。Chromium 390/1440 宽、反馈往返及同位定位通过|WSL 实测，未代签 Windows 原机体验。B-NL018 隔离，未走正式写入、冷重开、独立正式重导或完整 NativeRenderer|

OpenMontage 9327439（AGPL-3.0）仅本机调用 verify_scene_pacing 与 scoring，见两片 pacing.json。ChatCut 仅借鉴，不宣称同源质量对标。照片与剪辑按 edit.json 重导。源区间及声音入口见 shots.csv，章节、画面任务见导演单和 NL-023 r1。视觉参考不得代替事实来源。

资源守卫墙钟含启动及收尾。旅行 61.57 秒，烧烤 36.74 秒，知识 42.81 秒，另试混 10.57 秒，局改两轮加回退 123.54 秒。目录采样 3.18 GiB，非净盘差。研发与按片调用、Token 和模型推理成本不详。两张工作席顺序复用，独立复现为另一工位。反馈按本轮版本保存，未经用户确认不沉淀个人偏好。
