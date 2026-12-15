# NL-012 · 六章长片候选装配

ClaudeCode 在 f6a24e51 定位入口，MAIN 复查了派生文件、帧偏移和脚本边界。仅供候选准备。

## 已有输入

- [六章基线](../chat-to-video-v1/inputs/china-us-2040/full-film-preparation/render-plan.json) 共 14 项资产，六章各 24、29、35、25、27、32 个 clip。[旧映射](../nl-005-full-film-continuation/fullfilm-source-map.json) 为 43 段、172 个背景切片、448 条字幕、30 fps 共 39,095 帧。切片数不代表独立机位数。
- [新排期](V2_CACHED_TAKES.json) 的 83 窗使用 80 个编号。保留 F0134 三次和 F0139 两次的实际位置。两组相近机位暂扣 9 镜，按首次出现归章为 8、14、13、9、13、14 镜，离 103 镜各差 6、4、8、6、3、5 镜。仍需全长核对切点。
- [来源页](V2_SOURCE_PAGES.json) 与 [实际取窗](V2_BOUND_WINDOWS.json) 分开核对。旧缓存目录缺失不影响个人工程对象库中的 41 个本地窗。三份重新取得的上游文件用于对照，不覆盖已核对的派生文件。

## 操作及依赖

1. 从仓库根运行 `python3 docs/execution/nl-012-long-film-performance/check-v2-sources.py`，比对输出与取窗记录。脚本只读，要求本机 WSL 素材缓存和对象库。偏移按实际文件计算，路径先展开用户目录。F 系列取 local_file_frames，B1、B5 在原 WebM 分别从第 1196、1099 帧开始。UW-044 使用重封装版从 5.005 秒起。秒制窗应用扩窗后的区间，裁切转为 [X,Y,W,H]，含工作坊三窗。保留慢动作源正常播放速度，不借此推断实际生产节拍。
2. 补齐 25,689 帧连续衬底，其中 4,698 帧无图解。复用和图解不增加独立数。填补后逐段检查无重叠、无空档及语义匹配。现有候选未达此门。
3. 复用 [prepare-source-map.py](../nl-005-full-film-continuation/prepare-source-map.py) 的分段规则。保留章节、音频、对齐和字幕，按章节起点换算全片帧号，给每个候选 slice 绑定 source_key、source_path、source_sha256、source_offset_seconds、duration_frames、crop、legacy_clip_id、legacy_scene_id、paragraph_start_frame。依次验证各段长度、音频摘要和 448 条 cue。隔离候选输出，旧脚本默认写入基线，不可直接覆盖。
4. [prepare-background-assets.py](../nl-005-full-film-continuation/prepare-background-assets.py) 只负责背景派生，核对裁切、缩放、30 fps 与段尾额外一帧。按源登记署名及改动，经 ExplainerSceneCompiler 和 NativeDraftAssembler 生成可编辑候选，仅 ProjectCoordinator 正式写入。沿用 NativeRenderer 验证重开、局改、导出、资源峰值与恢复。禁止将历史 render-full-film.py 当作 V2 最终渲染入口。

本轮只校验输入，未执行装配、采用、重型渲染或人工验收。
