# NL-010 · 生产启动接线与不确定结果回归

将 CreationApplicationOptions.narration 接入现行 src/host/agent-driven/start-runtime.ts 入口。Host 操作者显式配置才启用，缺失保持原行为，部分配置报告具因配置错，日志禁止输出私有值，配置拒绝非 loopback 服务地址。复用现有受控 runtime 与配置解析习惯，私有 attempt 位于 runtime root，声音绑定用途需已授权。与其他窗口区分，本票独占启动入口、真实 Gateway integration 待补异常用例及旁白内部缺陷修复；不修改工作台面板、Skill、其他票。给出启动配置、启动与恢复操作，以及 MODE/PENDING/SERVICE UNKNOWN 如何辨认。

重点补 Gateway 实测：POST 收件后断线映射 PROVIDER_RESULT_UNKNOWN，重试同键无第二 POST、无候选；pending 恢复沿用同一个键。核查该公开错误标记为不可自动重发。测试用 loopback fixture，禁止起停共享服务、用真实声档、模型下载或渲染。健康和配置如能只读检查可以做，注意资源。429 停票。
