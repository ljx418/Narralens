# NL‑006 r8 真实审改执行记录

**r9 已完成正式再导出，NL‑006 有意见通过。** [人工回执](../nl-005-full-film-continuation/nl006-r8-review-run-02/HUMAN_REVIEW_RECEIPT.json)。 从 [中文验收页](review-r8.html) 播放对照或按步骤在 Windows 工作台操作。 [机器核对与独审回执索引](../nl-005-full-film-continuation/nl006-r8-review-run-02/HUMAN_HANDOFF.json)

本轮基线是已「有意见通过」的约 21:43 六章影片，工程为 project_1c03b5f061d647c0be7a5b1949012184。修正后的现行执行目录为 [nl006-r8-review-run-02](../nl-005-full-film-continuation/nl006-r8-review-run-02)。此前 r7 的 UI 记录和验收页作为历史证据。

实际工作台已选中 14044–15191 帧的第三章趋势镜头，从原生工作台复制修改要求。措辞由 Agent 根据 r8 意见拟定，交接包含真实项目、修订、快照、源摘要和原生选区。相邻公式镜头为 15191–16341 帧，来自请求句的明确范围。候选内容只改两镜的图解源、版式及揭示样式，保留数据口径、输入脚本、原声、字幕、素材和段长。受控采用机制仍按整份原生快照提交，确认前应同时检查内容差异和提交范围。

在 [首次候选](../nl-005-full-film-continuation/nl006-r8-review-run-01/viewport-first-candidate-rejection) 的原生检查点画面中，国家端点标签的笔画被嵌套图表视口截断。独审定为可读性问题，旧 Run 已由 Host 取消，r8 工程保持现状。修正版为两镜共同的图表视口恢复溢出显示，保留曲线、坐标与揭示节奏。[编译页面浏览器取证](r8-visual-candidate-viewport-fix/compiled-viewport-browser-check.json) 核实标签完整且与右栏分隔。原生媒体仍需复核。

修正版前缀沿用已有样片与首章门。前缀只做技术审阅。整章候选的实际媒体经过完整解码、逐窗原声对账和独立画面检查后，才进入工作台采用、关闭重开及再导出。

## 运行与恢复

- 首次候选的前缀、检查点、视口缺陷及取消回执保留在 run‑01。现行候选在 run‑02，使用原工程的新工作流运行记录。
- run‑02 已完成同一运行的工作台授权。首次冷启动超时，后续正常启动将 Host 从第 84 代推进到第 85 代。复用既有 Host 身份、运行根与授权，重新通过真实 API 核对了 r8 原修订、快照和源摘要。旧启动失败输出和[恢复回执](../nl-005-full-film-continuation/nl006-r8-review-run-02/formal/verified-host-restart-before-sample.json)均已保留。
- `narralens-nl006-viewport-prefixes-02` 和 `narralens-nl006-viewport-chapters-02` 已完成。六章候选通过完整解码、原声核对和[独立画面复核](../nl-005-full-film-continuation/nl006-r8-review-run-02/formal/preview-visual-review.json)，随后在原工程通过工作台与 Coordinator 提交为 r9。
- 首次重开时字幕读取遇到工作副本变化，选镜确认超时。保留原失败日志后，`narralens-nl006-viewport-adopt-export-03` 从已提交的 r9 继续，取得两次独立打开的[原生确认回执](../nl-005-full-film-continuation/nl006-r8-review-run-02/formal/full-film-native-reopen-proof.json)，并通过冷启动发起同一快照的 1080p 正式导出。
- 系统面板读取已有 Host 及共享服务的循环采样。Draqiva 和 ComfyUI 使用本机只读健康入口。已验证的模型配置与权重装载状态分别显示，观察不到的驻留状态明确写未上报。
- 长片程序化下载由已有 Owner HTTP 逐块读取并核验 SHA。验收用真实短对照片段或完整本地文件，工作台内嵌预览在读入长片前有界退出。
- 第一轮真实授权等待超时已保留。查证计划仍 ready、无授权后，在同一计划上重新打开并由私有浏览器完成授权，保留真实原生工作台和 trusted UI 回执。

正式 r9 全片为 1920×1080、30 fps，共 39,095 帧。正式交付下载经 SHA 校验，完成逐帧解码及 43 段原声核对。独审检查两处修改及前后切换的 25 对帧，两版约 08:26 的同一位置均有一帧黑画面，下一帧恢复。验收页通过桌面与窄屏无头检查。实际 Windows 桌面操作与审美判断由创作者验收。
