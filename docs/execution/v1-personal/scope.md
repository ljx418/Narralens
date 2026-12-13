# 个人 V1 实际范围

当前产品工作区：Narralens-agents/main-integration；主文档工作区：Narralens。MAIN Codex为唯一源码writer，未参与实现的Codex只读集中审查。Claude保持停止；用户本次方案A明确允许Codex直接实施至V1人工入口。

采用PRD v1.4/09_VERSION_SCOPE个人60–180秒旁白混合素材粗剪范围，复用原Script/Storyboard、NativeDraftAssembler、Coordinator、已提交Snapshot渲染、QC与交付。正常Agent入口Skill/MCP，以及固定source-only素材CLI分工：CLI准备下载、实测旁白、图视频与计划事实；工程采用与正式导出仍经Host。没有第二时间轴、通用DAG编辑器或任意shell MCP。固定上游仍是e70d9d93c7bebe3d634ff2caa6f7a738cdde59d3。

当前真实证据：四个正式1080p MP4，分别为首主题95.833秒首片/同工程概念与字幕修改后新片、第二主题109.7秒首片/同工程只替换第一实拍镜头的新片。技术QC/全解码/实际下载摘要均通过，旧片保留。actual AAC对比证明换镜前后旁白编码字节完全一致。最终Host26通过首片、第二主题、第二主题再开三次正常工作台检查；两MCP当前Run completed，r3/snapshot/native loaded一致。源码fe665c32c491d2acc526fa4f05d334e58e436841；独立复核/报告最终状态看checks-final.json及human-entry-ready.json，不自签人验。

Windows专用图标入口复用原owned-runtime，固定vendor，使用本机用户临时服务单元保持原foreground launcher；原lock/probe/安全stop仍是权威。新交付目录在本项目C卷，避免Linux卷余量不足，默认存储行为保留、无请求层任意路径。真实关闭generation21后Host/launcher/unit结束并重新cold启动22，日志保留。

输入为NASA Johnson固定公开素材、已安装Windows SAPI实测中文旁白、保留实际本地Comfy生成链的图/视频（第二主题复用而非伪称新生成），来源/非商业用途记录。原素材/工程/旧片不覆盖；原6PROC0未验WIP与历史失败完整保留。没有访问J盘、新模型下载、未经授权的付费/用户内容外传。全程Headless静音，自动UI决定仅为开发演练，human NOT_RUN。

原生缩略图/波形缓存受限并明确显示；完整成片/原始视频/WAV是本轮审片依据。旧cache producer pin红灯、通用PROC0、完整企业故障/监控/商用适配与V2/V3不改签通过。字幕采用实测章节/分镜时长，固定渲染器排版，不承诺逐字对齐/手工断行逐字保真。最终实际状态以NEXT.md与逐命令原始证据为准。


2026-12-01收口：新增owned子进程pageframes只读包装，停用GET工程隐式warm；observed原生每次显式open换新bridge/nativeproof，不重置旧序号，独立UI/legacy生命周期保持。真实三次最后只读复验没有重新采用或渲染，author与最终snapshot逐文件一致。原6PROC0 WIP未动，整工作树不声称clean。详见NATIVE_READ_CLOSURE.md。
