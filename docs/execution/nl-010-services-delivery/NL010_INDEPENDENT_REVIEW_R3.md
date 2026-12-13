# NL‑010 独立工程复审 R3

**工程裁定：仍需修正一处授权阻塞。** UI 会话已经接入 Host，恢复继任键和发布前复核均已补齐。提交授权仍在 SQLite claim 之前检查。在实际数据库锁等待中，会话到期后 Host 依然发起了上游 POST。R3 源码工程签收待该反例关闭。79 秒真实链路保留为此前版本的已完成证据。

在 `Narralens-agents/main-integration` 审查工作区字节，HEAD 为 `fe665c32c491d2acc526fa4f05d334e58e436841`。R3 清单 SHA-256 `2dd3f2eee6321640ae02794f4344d47b1f0b429fc55d5a5995fe9454ff93cb94`，前后校验均 30/30 匹配。初审和 R2 报告原样保存。 [R3 源码清单](REVIEWED_SOURCE_R3.sha256) · [R2 复审](NL010_INDEPENDENT_REVIEW_R2.md) · [R3 实施报告](R3_CLOSURE_REPORT.md)

## 仍阻塞 · 权限通过后，SQLite claim 可等到会话失效才发 POST

Gateway 的 `recheckUi` 核对本次准确的 UI proof、到期时间和父授权当前性，经非 wire 的回调传到实际 Host。Host 把会话和项目所有权并列复核。上游提交仍从 `authorize('submission')` 进入 `store.claimIntent()`，后者通过 `RevisionStore.atomic` 取得 `BEGIN IMMEDIATE` 事务锁。连接设置 `busy_timeout=5000`。SQLite 事务等待虽为同步，仍会跨过授权到期，也允许另一数据库连接在释放锁前提交新事实。Adapter 拿到 `claimed` 后直接调用实际 POST。调用末尾 Gateway 再拒绝已到期请求，无法追回已送出的文本。见 `controlled-studio-access.ts:308–312,340–354`、`creation-application.ts:556–581`、`narration-candidate.ts:504–514`、`narration-ledger.ts:163–178`、`revision-store.ts:293–302,435–441`、`draqiva-narration.ts:365–404`。

独立反例使用生产 candidate、ledger 和 adapter，以及实际临时 SQLite 文件。第二进程在最后一次声档 GET 的进程内 fixture 中持有写锁 750 ms。授权回调只执行一次，在到期前 180 ms 通过。fake fetch 在到期后 578 ms 收到 POST，台账为 `accepted`。这个探针使用带截止时间的真实生产授权回调接缝，未打开 Gateway 服务器；Gateway 到该接缝的传递由源码和实施 fixture 分别核对。退出 0，所有临时文件已清理。实施者现有的失效测试在较早的健康预检时撤销，无法覆盖事务等待。

关闭条件为写锁等待后的检查和实际发送前的检查。对已经落盘但确知未发 POST 的 claim 明确处理，避免误把这一路又冻结为永久未知。若在事务内发现失效，回滚并保留 `unrecorded`；真正已经发出的任务保留收据。复验以同一条有时间截止的会话覆盖持锁等待，断言零 POST 和准确的账本状态，另保留有效会话作为阳性对照。

**发布侧已修正。** 授权在创建目录前检查一次，在文件写入、同步、关闭完成后再检查一次，紧邻最终 `link()`，中间只有同步路径拼接。后一次拒绝会清理 staging 文件并原样抛出会话拒绝，先前已提交的流水不受影响。实施 fixture 在 `/audio` 阶段撤销，覆盖了前一个发布检查。stage 完成后单独触发拒绝的窗口由源码确认，仍缺单独动态用例。见 `narration-candidate.ts:374–445,555–568`、`narration-candidate-gateway.test.ts:669–691`。

## 已解决的 R2 问题和随访项

| 项目 | R3 独立裁定 |
| --- | --- |
| B2 主键和继任键恢复 | **修正，同 origin 的正常刷新可恢复。** 发送前按工程写入真实尝试键与文本摘要，页面重开可直接对任一记录键发起只读核对，无需原文。重开或续读以原文摘要匹配记录，用记录里的键而非重算的主键。无 claim 允许原键重开，有收据沿同键读取，无收据保留并停止本句继续提交。撤权、无有效原因的网关失败和传输异常导向同键读账。关闭配音后，已有授权的工程仍可读账。见 `NarrationCandidateEntry.tsx:89–142,305–357,386–459,521–563,640–665` 与 `creation-application.ts:591–604`。 |
| B2 证据范围 | 产品 fixture 分别模拟实际主键丢响应后卸载重挂和预置继任键收据后的同键继续。Gateway fixture 运行主键无 claim、无 202、收据落盘后客户端断开；继任键跑了无 claim 和无 202，未运行真实 Gateway 的继任键 `accepted` 后丢响应。所谓「未到 Host」案例实际到了 Host，只在 provider 预检阶段拒绝，其零 POST 和 `unrecorded` 有效。按生产链路读回，同一重试机制对两个键形状一致。见 `narration-candidate-entry.test.tsx:524–585`、`narration-candidate-gateway.test.ts:801–857`。 |
| MAJOR 1 换声档与真实终态 | **修正。** 以既存 intent 内的 voice ID 重建当前输入的旧请求，只有摘要相符且原 claim 有收据时，R2 的同句换声档冲突才改为绑定变化并签发继任键。异文保留冲突，账本缺收据不给新键，任务 404 明确表示当前不可查。实施 Gateway fixture 对同句换声档和异文均核对零新 POST。可归因的绑定变化仍允许操作者开另一份绑定的尝试，其旧远端任务可能继续。见 `narration-candidate.ts:232–281`、`narration-candidate-gateway.test.ts:692–725,752–773`。 |
| MAJOR 2 错误语义 | **主要修正。** 配置关闭、服务不可达、远端不可查、明确终态、发布失败的 UI 文案分开，发布的普通 I/O 错误映射到固定安全理由。仍应把 token 词表真正封闭：分类函数目前认可任意符合正则且不在未知集合的 token。现有 Host 流程只发其自有枚举，未知 token 属异常响应兼容随访。共享固定端口观察仍独立于真实旁白预检。见 `NarrationCandidateEntry.tsx:151–225`、`narration-candidate.ts:374–452`。 |
| MAJOR 4 项目隔离 | **维持已修正。** scope 判据、素材列表、登记、M5 项目标识与 R2 同字节。发布仍使用由受信项目推导的保留分区并核对目录，旁白回执查询仍以已授权项目和键定位。普通共享素材保持既有用途。 |
| B1、MAJOR 5 | **维持已修正。** startup 及指纹相关文件与 R2 同字节；旧的无指纹运行实例仍需一次显式重开。Adapter 保留仅字面 loopback 和拒绝重定向。 |
| 两项 MINOR | **随访。** pending 私有日志仍归为 failed、轮询预算仍晚于提交起算；无法在素材列表直接定位大目录中本次候选，交付说明仍沿用旧取用途径文案。 |

本地恢复记录保留最近 32 条，存储不可用会失去刷新恢复，同 origin 下多个标签页也没有逐记录同步。R2 已落在旧格式的冻结键没有自动迁移。已发布候选与每项目每字面工作键的 Host 持久防重均独立于这份浏览器记录。工作台保护同一句的操作范围包括已记录的继任键；当前 Host 依然没有为任意客户端提供整个句子的跨键防重保证。若需覆盖这些操作环境或扩大服务端合同，需单独补充验证。

## 真实链路和候选边界

先前真实工作台完成了新旁白候选、人工操作入口的主动登记、同键重开回读、样片采用和正式交付。样片与成片各 2370 帧、79.000 秒，均一条 AAC 轨，与登记旁白的包络互相关为 1.0、lag 0。交付 ready、QC passed，浏览器下载 MP4 和中文说明，MP4 完整 200、前 1024 字节 Range 206、无凭据 401，重开后工程 revision 2、Run completed。端到端重放未增加上游任务或 Job。这里引用执行者的票据，成功链路发生在 R3 授权和恢复修复之前。预览同登记共用的有理数向上取整已进入 R3 清单，独立源码核对其不填充或截断 WAV。 [79 秒实链实施证据](LIVE_CHAIN_WORKER_REPORT.md)

四项既有 architecture fitness 失败保持 R1/R2 的 NL‑008 / NL‑009 归因。R3 未新增有效工程库连接或旁路 Job 写入。复审不改变全绿主线门的既有红项。 [初审归因](NL010_INDEPENDENT_REVIEW.md)

本票只写入此报告。独立以单 worker 运行 `narration-candidate-entry.test.tsx` 和 `narration-candidate-scope.test.ts`，20 + 5 项全部通过，退出 0。除此仅运行上述临时 SQLite/fake fetch 探针，未启动真实 Host、配音、浏览器、GPU 或渲染，未运行全仓或正式门。R3 仍需完成授权收口并独立复验。人工验收归 NL‑014。
