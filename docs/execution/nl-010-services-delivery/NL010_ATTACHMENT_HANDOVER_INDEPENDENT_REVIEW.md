# NL-010 附件生产权威交接独立复核

2026-12-08。**R3 的精确对象绑定阻塞已关闭。** 首次生产核验的 Job 收据、发布对象和文件条目进入同一附件锚点。开流前复证发现同一 Job 收据变更时，已打开的句柄确实关闭。公共 `Delivery` DTO 和正常下载路由兼容。发布收据缺失或不可解析时，附件接口有一处错误码行为变化。

## 权威从首次核验到开流

1. 真实入口 `CreationApplication` 将附件服务接到 `CreatedRenderProcessor.readAuthorised`。后者核对调用主体、预约工程和 `render_snapshot`、快照及 `succeeded` Job，从持久 Job 收据取 package ID、object ID 与 manifest。真实 `verifyPackage` 用该 package ID 读取同名回执并验证对象所有文件。生产 reader 比对 Job 收据中的 object ID、清单和请求绑定，再查属主与 Job 状态，要求本次验证开始及结束读取到相同的原始 Job 收据 JSON。返回此次 `verifyPackage` 的原回执与持久 Job 收据的规范摘要。`job_receipt_digest` 绑定的是 JSON 内容，不依赖字段顺序或空白字符。见 `creation-application.ts:419–425,476–485`、`created-render-processor.ts:194–235`、`published-package-store.ts:447–478`。
2. 附件服务不再通过 `download_ref` 反查对象。它用同一次内部交接的 package、object、manifest 和文件表，选取 manifest 声明的补充项，核条目 SHA 和可提供的类型，构造对象和文件名锚点。打开 helper 只从该锚点定位。它先比对发布回执的对象、清单及选定条目，再通过同一个 fd 核验长度、摘要和身份，并在分块读取前后保留 fd 身份检查。它没有第三次整包哈希。生产 open 仍首尾各调用一次整包核验。见 `delivery-attachment.ts:400–445,455–479,587–605`、`download.ts:338–398`。
3. fd 打开后，服务再次经相同 project、Job 和主体调用生产 reader，对照原 Job 收据摘要、package、object、清单及该 entry 的文件名、长度、摘要后才交出句柄。失败立即关闭并返回 `null`。独立离线诊断实际读原 79 秒包，只在替身 DB 端口第三次读取时改变内存中的 Job 收据内容，保持同一 package、object 与 manifest。重核进入时 `/proc/self/fd` 有一个指向该附件的 fd，返回 `null` 后变为零。实际生产工作台的上层 access 还有开句柄后与分块前后的会话复核，晚到或已失效的句柄由上层关闭。见 `delivery-attachment.ts:654–695`、`controlled-studio-access.ts:368–397`。

## 兼容性与证据边界

- 公共 `agent.v1/delivery.read` 仍返回原 `Delivery`，不暴露内部 Job/对象身份。真实工作台附件入口与请求字段未改，包和 Job 收据格式未改。新增同字节异对象用例用真实包仓库证明另一对象也能通过其自身整包校验，但生产 reader 会因对象与 Job 收据不同而拒绝。旧有下游锚点夹具另验证打开前拒绝对象变化。该保证针对受控发布仓库的持久对象 ID，与同 fd 的字节校验分别成立。见 `created-render-processor.ts:195–199`、`creation-application.ts:581–593`、`delivery-attachment.test.ts:655–747,780–924`。
- **一处附件错误语义变更。** `verifyPackage` 返回 `null` 时，公开 `delivery.read` 依旧返回 `REVISION_CONFLICT`。上一轮 `#find` 会透传这一生产 reader 的错误。现在 `#resolve` 把内部 `DeliveryAuthorisationUnavailable` 转为附件 `NOT_FOUND`，交付说明也会用既有词表中的「包不可用」替代以前该路径的「包已变化」。`readReceipt` 返回 `null` 还包括不可解析或不可读取回执。独立小诊断用真实生产 reader 和空临时包仓库确认了当前两个公开调用的错误码分歧。该分支始终拒绝下载，未影响精确对象绑定的验收。若此次要求公开附件错误语义也原样保留，应保留旧 `REVISION_CONFLICT` 映射，并把内部原因用于交付说明。见 `created-render-processor.ts:195–199,223–230`、`delivery-attachment.ts:358–373,400–413,563–574`、`published-package-store.ts:447–474`。 [R3 比较基线](NL010_ATTACHMENT_OBJECT_INDEPENDENT_REVIEW.md)
- 独立使用原 79 秒 `succeeded` Job 在封存 SQLite 的持久收据和预约输入，以 `mode=ro&immutable=1` 只读提取。新版生产 reader 和附件服务直接核验原 package，并通过实际 fd 读出两个附件。旧发布收据 SHA-256 仍为 `7b39de5cef22c5e28734cd406f8c7d12f786c3dd7a5dd6afeb49dd31b186d505`。附件 1 为 1,980 B，SHA-256 `a9ddea84bacec43081eeb6385e9c8a79be22ce53e30e08c852394811702609af`。附件 2 为 788 B，SHA-256 `40ee7578cf6e93a572b4be296536929fd1d40e7f4abc87437ed7a982ff97b1ec`。均与旧清单及此前封存浏览器字节相符。生产 reader 执行了包、对象及请求一致性检查，在线 owner 和 DB 端口由本地受控夹具提供。这是历史真实包的离线读取，未重演 HTTP 或工作台。 [旧浏览器实链复核](NL010_ATTACHMENT_LIVE_INDEPENDENT_REVIEW.md)
- 实施套件中的四个接缝用例运行真实 `CreatedRenderProcessor`、真实包仓库、真实附件服务和 fd。构造器周围的数据库、任务和 owner authority 是夹具，使用与生产相同的函数接线，没有实例化真正的 `CreationApplication`/Gateway。计数 `resolveDownloadRef=0` 与旧形状兼容测试使用另一层夹具，后者不测实际生产的首尾整包校验次数。历史包离线读取补了实际磁盘旧格式证据，真实会话兼容仍依赖既有实链证据与本轮源码对照。见 `delivery-attachment.test.ts:573–652,750–771,927–961`。

## 独立复跑与范围

- 集成树 `Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。`DELIVERY_ATTACHMENT_AUTHORITY_HANDOVER_REPORT.md` 的五个文件 SHA-256 在检查前后均相符。共享 `CreationApplication` 与 render processor 文件含其他票的工作，本审只裁定附件权威与直接入口。
- `pnpm exec vitest run tests/agent-driven/media/delivery-attachment.test.ts --maxWorkers=1 --no-file-parallelism` 独立通过 32/32，退出 0，6.20 秒。实施者三文件 62/62 和 `tsc` 属其证据，本轮没有重跑。另独立做了历史双附件读回、首末收据不一致时 fd 释放和缺失包错误映射三项离线定点诊断。
- 独审只写本报告，旧归档和生产源码保持只读。未启动 Host、浏览器、渲染器或网络，未重渲。人工验收仍在 NL-014。
