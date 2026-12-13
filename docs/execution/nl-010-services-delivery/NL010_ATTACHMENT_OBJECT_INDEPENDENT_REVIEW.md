# NL-010 附件对象绑定 R3 独立复核

2026-12-08。**锚点建立后的对象校验通过。R2 留下的 Job 授权对象与附件文件绑定仍阻塞。** 生产 reader 核验持久 Job 收据的 `object_id` 后，只向附件服务返回公共 `Delivery`。附件随后从另一份读取结果取对象 ID。两次读取的 manifest 相等只能证明清单一致，无法证明获授权的对象与最终打开的对象一致。

## 生产权威在附件锚点之前断开

1. `creation-application.ts:419–421,480` 将真实附件读取接到 `render.read`，并从正常媒体入口调用附件服务。`created-render-processor.ts:194–210` 核 owner、工程与任务种类、Job `succeeded`，读取持久 `local.snapshot-delivery@1`，调用 `verifyPackage(value.package_id)` 并对照 `receipt.object_id === value.object_id` 和 manifest。返回前重核 owner、Job 状态和原始收据 JSON。公开 `Delivery` 保留清单和下载引用，但无 `package_id`、`object_id`、获验证的文件条目或本次 Job 收据身份。
2. `delivery-attachment.ts:330–355` 另调用 `resolveDownloadRef`，按下载引用重新读取发布索引。工程、下载引用和 manifest 摘要通过后，服务把这次读取的 `object_id`、`files` 放进解析结果，并据此建立锚点。`package-layout.ts:88–105` 和 `published-package-store.ts:568–575` 只能证明 `dl_` 对应同一 `pkg_` 索引。`object_id` 由对象分配器独立产生，默认随机 UUID。它既不在 manifest 里，也不是 package ID 的函数。回执结构校验将多项元数据与 manifest 逐一对照，`object_id` 仅要求是非空字符串。由相同 manifest 推出相同对象的实现报告结论不成立。见 `published-package-store.ts:209,447–474,709–726`。
3. `delivery-attachment.ts:579–591` 在开 fd 后重走生产 reader，生产 reader 会再次证明当时的 owner、Job 和其对应的已发布对象。附件侧仅对照返回 manifest 的摘要。它没有将首次或末次 reader 证明的 `object_id`、已验证的文件条目和 Job 收据身份与 fd 的锚点对照。因此两次通过的生产读取各自可以自洽，仍无法证明中间锚点出自同一份授权。长期、稳定的错误索引会被生产 reader 拒绝。这里的缺口是受控发布目录发生分次读不一致时的失败关闭保证。

这是**精确对象来源**阻塞。正常发布用排他 link，冲突重试验证并复用获胜回执。附件还要求所选补充项 SHA 等于 Job 已验证的清单，用同一 fd 复算摘要并保留身份核验。本审没有不同内容流出、跨工程读取或正常发布必然失败的证据。见 `published-package-store.ts:368–395`、`delivery-attachment.ts:373–390`、`download.ts:382–398`。

## R3 已收紧的范围与最小收口

- `download.ts:338–372` 根据已建立的锚点比对包、对象、清单、ref、文件名、摘要和长度，再以锚点对象和文件名定位。定位不再隐式重读收据，也没有额外调用 `verifyPackage`。原有 fd 摘要、普通文件与前后身份检查仍在。真实生产附件打开仍首尾各调用一次完整的生产 reader，因此仍有两次生产整包校验。这个路径的改进是移除了打开 helper 自己的第三次整包校验。无锚点的成片别名保持既有流程。
- 继续沿用同一生产 reader。提取一个内部授权读取，向附件返回此次核验得到的发布收据、完整身份及授权关联的文件表，连同原始 Job 收据身份。公开 `delivery.read` 继续投影为当前 `Delivery`。附件用这份已经核验的收据建立锚点并从其对象目录开 fd。保留开流前的权威重核，将返回的 Job 收据身份和同一对象及条目对照到原锚点。若为了复核发布索引仍读回执，逐项和原授权回执比对，始终使用原锚点定位。该改法可复用首次整包验证，不需要增加持久格式、公开字段或普通媒体路径。
- 下轮回归应经过生产 reader 与附件下载的直接接线，明确证明锚点来自真实 `verifyPackage` 的返回对象与文件条目，且末次重核与同一 Job 收据绑定。现有两个对象的夹具在 `serviceOf` 注入 `readerOf`，它校验参数并返回预制 `Delivery`，没有真实 Job 收据或首次 `verifyPackage`。其改变发生在附件读到发布回执之后，因此能证明新 helper 拒绝不同对象，无法验证生产 reader 与这次发布回执读取间的身份传递。所谓旧包用例也由当前 fixture 生产同形状回执，验证格式兼容和 helper 不额外哈希，不能独立说明生产整包校验次数。见 `delivery-attachment.test.ts:162–175,580–622,625–704`。

## 独立验证与版本范围

- 工作树 `Narralens-agents/main-integration`，基线 HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。`DELIVERY_ATTACHMENT_OBJECT_BINDING_FIX_REPORT.md` 的四个文件 SHA-256 在独立检查前后均匹配。额外读取了接线和生产 reader，最后核对时 SHA-256 分别为 `8f16609ce570bf70cc219dbea2b28d59b9a6710143419de168e52adefc5fe3f6` 与 `b57c80159203b8705fdfd3d08a26d08654105d6f0a306379c1a8187936585e2c`。
- 独立运行 `pnpm exec vitest run tests/agent-driven/media/delivery-attachment.test.ts --maxWorkers=1 --no-file-parallelism`，27/27 通过，退出 0，用时 12.11 秒。实施者 57/57 是其三文件组合记录，本次只复跑直接相关的一个文件。独立最终 `pnpm exec tsc --noEmit` 退出 0、无诊断。实施报告最终两次 `tsc` 曾因并发封面夹具缺 `ProjectCoverSelection.source_sha256` 退出 2。此次读盘时相应封面夹具已有字段。这是不同共享工作树时点的结果，均予保留。本审未编辑封面或生产文件。
- 79 秒成片的旧冻结证据已证明该封存 Job 与发布收据的 package、object 和 manifest 相等，也已见正常工作台下载两个附件。这证明此前正常个案，自然不涵盖此次源码变更或多次读取不一致时的保证。本轮仅复用该封存报告，无重新打开封存包、启动浏览器、运行 Host 或重渲染，也没有复现攻击。人工验收仍在 NL-014。 [原现场独审](NL010_ATTACHMENT_LIVE_INDEPENDENT_REVIEW.md) [R2 独审](NL010_ATTACHMENT_R2_INDEPENDENT_REVIEW.md)
