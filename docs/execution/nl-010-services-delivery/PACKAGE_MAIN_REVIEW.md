# NL-010 工作台交付说明 · 主线接收

Orca 实施回执 `msg_7b762d8e3a0e`。工作台沿用 Gateway UI RPC，通过 `workbench.v1/delivery.handoff.read` 下载中文 Markdown。入口只接 Job ID，现行委托提供项目及主体，读取复用正式交付 reader；MP4 保持既有鉴权下载入口。

核对实现与测试后更正回执的一处描述：归属不符和交付未就绪是 `NOT_FOUND`。已通过交付读取但记录与清单存在冲突时是 `REVISION_CONFLICT`。两类错误均不提供 Markdown。交付说明不改工程 revision。

实施者已跑真实 Host → Gateway 路径及 MP4 Range 回归。真实浏览器下载与第二项目矩阵未跑，后续与服务接线一起集中独审。当前为工程接收，尚未签 NL-010 阶段通过。
