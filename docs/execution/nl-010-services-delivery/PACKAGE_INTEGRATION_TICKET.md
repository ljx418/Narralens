# NL-010 交付说明接入工作台

MAIN 确定接线范围。复用 creator-handoff 让 Gateway 工作台的 DeliveryCard 从真实 ready 交付下载中文说明。入口是现有 Gateway UI RPC 上的 `workbench.v1/delivery.handoff.read` 只读操作，沿用工作台会话、Origin 约束及项目和任务归属检查，复用 `delivery.read` 的真实 reader。返回有界 Markdown，由浏览器保存为 .md。非 ready 或未归属按既有 NOT_FOUND 语义处理。浏览器输入只包含现有项目和任务 ID。

DeliveryCard 仅在 ready 时露出“下载交付说明”，沿用有鉴权的客户端读取和 Blob 下载，处理错误、换项目／任务时的过期响应。保留现有 MP4 下载。无公开下载路径的补充物保持明确标记；不将计划中文件声明为已能下载。沿用现有 Gateway HTTP 白名单与暴露面计数。此操作不进入 Agent/MCP 工具清单，不新增 Job 或状态表，不修改生产发布流程。

允许修改 Workbench 下载 UI、限定的 Host UI 接线、直接相关测试与路由库存说明。不得修改并行服务任务文件、在线 Host 或发布记录，不运行长片／整库渲染。用临时测试环境自测真实请求成功、未授权／跨归属拒绝、非 ready 无附件、中文内容及输出不暴露本机路径；验证既有交付读取与 MP4 行为保持。完成后列出改动路径、实际测试命令、计数和缺口。沿用 429 停票规则。

Orca 裁决 msg_4d895f78ebe5。工作台由 Gateway 提供，直接读取 Host HTTP 路径会被 Gateway 白名单拒绝。
