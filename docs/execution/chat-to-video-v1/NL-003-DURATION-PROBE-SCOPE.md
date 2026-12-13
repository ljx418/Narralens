# NL-003 分章边界探针释放

用户批准继续资料收口与分章边界核查。MAIN仅新增`tools/probe-research-duration.ts`与`tests/agent-driven/integration/research-duration-boundary.test.ts`。既有492份候选及NL-002四文件不改，不恢复旧窗口。探针使用自有临时源，静音、Headless、固定上游/渲染器，181秒三段原生概念clip，无音频、无字幕，不是用户样片。

目标：真实验证低层原生组装/解析/渲染/全解码是否跨过180秒，区分底层媒体能力与上层Brief/compiler/gate的短片策略。另对23分钟仅做纯计划校验，不宣称已经渲染23分钟或通过Host/Coordinator/提交/重开。保留产物/真实失败/摘要，清理自有浏览器/进程/临时目录；不得据探针绕过生产校验。
