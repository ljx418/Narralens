# NL-010 冻结 79 秒包附件实链独立核验

**2026-12-08 · 限范围通过。** 已有记录证明真实交付 Job 在专属 Host 副本上，经正常工作台界面取到原 79 秒 MP4、中文交付说明和两个附件。独立重算了本地证据的散列，并比较封存对象与浏览器下载的实际字节。专属 Host 已停。此次未重开浏览器、重启 Host 或发出网络请求。

## 封存 Job 与发行包

- 原实例库与票专属副本为不同文件，`host.sqlite` 同为 1,064,960 B，当前 SHA-256 同为 `c949af83ae8b3b34d291706e0bb168f264a6b0f9d92134d613d4e9d1e0818777`，与实施报告开始、结束基线相同。两个库以 SQLite 只读、不可变方式查询，均有同一项目、同一正式 render Job，持久状态为 `succeeded`。持久 `local.snapshot-delivery@1` 的 package ID、object ID 和完整 manifest 等于现有发布收据。
- `step13-delivery-job.json` 记录的是该 Job 提交时的 `queued` 回执，Job 的后续 `succeeded` 由封存 `step15b-job-facts.json` 和两个 SQLite 库确认。原 `step14-delivery-ui.json` 的项目、Job、快照、delivery ID 与本次证据一致。封存 `step13-delivery-verified.json` 记录 79 秒及同一成片摘要，包身份取自持久 Job 和发布收据。发布收据 `pkg_7bc2a90229495f10a5162a4e4b7cbd56` 的 SHA-256 为 `7b39de5cef22c5e28734cd406f8c7d12f786c3dd7a5dd6afeb49dd31b186d505`。原封存 step13、step14、step20 文件重算符合实施报告。 [原实链](LIVE_CHAIN_WORKER_REPORT.md)

## HTTP 与正常浏览器取用

| 封存请求 | 状态 | 核验 |
| --- | --- | --- |
| Agent health | 200 | 正向日志状态为 ready，HTTP 证据关联 generation 5。 |
| 有权会话读取真实 `delivery.read` | 200 | 返回 `ready`、`qc=passed`；项目、Job、快照、delivery ID、media ref 和两个 supplement refs 与封存收据一致。 |
| 同一 delivery.read 匿名请求 | 401 | 现存负例落在交付读取。 |
| owner 正式 MP4 全量读取 | 200 | 3,020,879 B，记录摘要等于发布清单及浏览器下载。 |
| 同一 MP4 的 `bytes=0-1023` | 206 | 记录 1,024 B，同一脚本对比完整响应前缀为真。保留了断言结果，未另存本次原始 Range 响应体。 |

浏览器脚本用既有启动器取得本机工作台入口、选中已有工程并点击「进入原生剪辑」，等待「成片与导出」原生卡片 ready。随后使用按钮和链接完成「保存 MP4」「下载交付说明」「附件 1」「附件 2」，以 Chromium 下载事件保存证据。脚本中的响应监听只捕获实际说明 RPC 的返回给对账，现存脚本没有替换响应或跳过原生会话。截图直接显示成片卡和两个编号、文件名。本次独立核验依赖封存的浏览器记录、截图与下载文件，未重演点击。

| 浏览器保存项 | 字节数 | 独立重算 SHA-256 |
| --- | ---: | --- |
| 79 秒 MP4 | 3,020,879 | `e25fc123cdb965cb135028101a24856c020b7ba12c7d80ab132cd10a8956c354` |
| 附件 1 · `supplement_0.vtt` | 1,980 | `a9ddea84bacec43081eeb6385e9c8a79be22ce53e30e08c852394811702609af` |
| 附件 2 · `supplement_1.json` | 788 | `40ee7578cf6e93a572b4be296536929fd1d40e7f4abc87437ed7a982ff97b1ec` |
| 当前交付说明 | 2,965 | `e9560dd9f1cd3812789d8aa161f3fd49bfd8dc1e1c91d823532bab8cc120070f` |

MP4 和两个附件分别与发布对象目录原件逐字节相等，并匹配原清单。成片同时匹配原封存浏览器摘要与 79.000000 秒媒体探测。交付说明包含两个同序号附件、对应引用与摘要，记录显示其内容等于 `delivery.handoff.read` 返回的 Markdown。原封存说明为 2,787 B，原文把补充文件列在未提供区；本次为 2,965 B，把两个附件列为可取，成片字节保持一致。实施报告列出的 7 个证据文件与 3 个脚本的散列均已独立重算相符。 [现场报告](/home/administrator/.local/state/nl010-attach-6266af54/REPORT.md) [HTTP 证据](/home/administrator/.local/state/nl010-attach-6266af54/evidence/http-proof.json) [浏览器证据](/home/administrator/.local/state/nl010-attach-6266af54/evidence/browser-proof.json) [卡片截图](/home/administrator/.local/state/nl010-attach-6266af54/evidence/browser-proof.png)

## 上一 503、停机与未执行范围

- 上一票现场日志只有一条可归属的 generation 4 `host.listening`，其 health 为 `degraded`。没有请求级记录可锁定当时 URL 或响应根因。本次 generation 5 ready，同一 Job 的生产交付读取为 200。操作者会话直连工作台 RPC 得 403 是实施报告单独记录的负例，正常下载证据来自浏览器原生工作台会话。
- 独立检查专属 runtime `instance.json` 显示 generation 5、`stopped`。对应 systemd unit 为 `inactive/dead`、`MainPID=0`，原 PID 已不存在，专属 loopback 端口 53079 无监听。原实例历史停机记录与本次副本区分。
- **NOT_RUN。** 本冻结包的两个附件都小于 2 KiB，本次真实链未验证超 64 MiB 拒绝；没有在下载中途切 Run；匿名 401 的测试路径为交付读取，未直接测试匿名、跨项目或跨会话的附件二进制拒绝。此次没有封面、标题、重新渲染或人工验收证据。既有 R2 精确收据与文件对象身份的多读时序问题不由这条正常流消解。人工验收仍在 NL-014。 [R2 源码独审](NL010_ATTACHMENT_R2_INDEPENDENT_REVIEW.md)
