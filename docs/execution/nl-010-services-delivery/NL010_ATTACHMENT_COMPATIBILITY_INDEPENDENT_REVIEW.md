# NL-010 附件残留兼容独立复核

2026-12-08。**Host 附件错误契约已恢复，原对象绑定仍成立。** 授权主体读取缺失或无法解析的发布回执时，附件服务回复 `REVISION_CONFLICT`，工作台附件描述 RPC 按既有注册表映射为 HTTP 409。原生附件二进制 GET/HEAD 的外层 Gateway 仍沿用通用 HTTP 503 映射。两处出口的状态码不能合并为同一项验收。

## 兼容性结论

- `readAuthorised` 先读主体绑定的预约、核工程属主和 `render_snapshot`，随后才检查 `succeeded` 与包；缺失、读取失败或无效的发布回执在 `PublishedPackageStore.readReceipt` 返回 `null`。`DeliveryAuthorisationUnavailable` 在附件服务恢复成 `REVISION_CONFLICT` 与原英文 `Delivery bytes or binding changed`，公共 `delivery.read` 也继续返回同 code 和文案。两个文件内相同的入口映射均已核对。见 `published-package-store.ts:447–474`、`created-render-processor.ts:215–255`、`delivery-attachment.ts:388–402,429–442,592–603`。
- 非属主或不可见作业在查包前即被拒。现有 `NOT_FOUND` 仍透传，附件 judge 仍只给出 `ownershipMismatch`，无包是否存在或是否损坏的区分。非属主夹具同时令包回执缺失，测试确认不会返回 `REVISION_CONFLICT` 或包状态理由。没有重跑匿名会话的 HTTP 授权测试。见 `created-task-store.ts:155–165`、`created-render-processor.ts:234–243`、`delivery-attachment.ts:388–442`。
- 附件 judge 恢复 `ATTACHMENT_PACKAGE_CHANGED`，说明模板仍写「交付包与交付清单已不一致。」。实际说明先走公共交付读取。若发布回执在说明首读时就不可用，整个说明调用先按 409 拒绝；只有已通过说明首读、后续附件判定发生变化时，说明才会渲染上述理由。理由及中文分别由 judge 和渲染定点测试覆盖。本次实际恢复的是既有理由，不新增可供调用方区分缺失和损坏的词表。见 `creator-handoff.ts:607–613,777–806`、`creator-handoff-attachments.test.ts:322–359,578–616`。
- 对工作台 `delivery.attachment.describe`，`CreationApplication` 捕获错误，通过合同注册表输出 409 JSON，Gateway 转发该状态。原生二进制 `/narralens/api/ui/review-media/:ref` 直接调用 `attachments.open`，外层仅保留 `StudioAccessError` 的状态，当前将普通 `ProductError` 归为 `503 CAPABILITY_UNAVAILABLE`。该包装在本次修改范围外。上述 409 是首读拒绝的服务与 RPC 契约。若通过首读后在打开或发流复核时失效，附件服务按已有行为拒绝输出，复核失败仍关 fd 并返回 `null`。见 `creation-application.ts:491–500,599–623`、`openfilm-studio-gateway.ts:283–291,506–517,551–553,564–576`、`contracts/agent-driven-a.registry.json:599–601`。
- 生产 reader 继续把同次实际验证的 `PackageReceipt` 和持久 Job 收据摘要直接交给附件。定位取自该授权对象及文件条目，生产开流前仍复核同一 Job 收据内容、package、object、manifest 和条目，失败关句柄。独立复跑保留了同字节异对象、发流前 Job 收据改变及无下载引用反查等通过证据。`download.ts` SHA-256 仍为 `acedc03b2af30aebd0061ddaaa10b19367b0196d293b1a595cd7c287d6ddb68b`，与 R3 相同。实施收据中的两份共享生产文件 SHA 有标题 lane 的改动，复核限于实际附件调用点和 reader 的上述链路。 [对象权威交接独审](NL010_ATTACHMENT_HANDOVER_INDEPENDENT_REVIEW.md)

## 独立证据与范围

- 集成树 `Narralens-agents/main-integration`。`DELIVERY_ATTACHMENT_RESIDUAL_COMPATIBILITY_REPORT.md` 的五个文件 SHA-256 检查前后均匹配。只复跑两个直接测试文件的过滤用例。`pnpm exec vitest run tests/agent-driven/media/delivery-attachment.test.ts tests/agent-driven/media/creator-handoff-attachments.test.ts --maxWorkers=1 --no-file-parallelism -t 'package is gone|published receipt|which side of the package boundary|words it has always used|not the receipt the open was authorised by|another object|never looks the published package'` 实测 11/11、46 跳过，8.48 秒、退出 0。
- 回执缺失用例包含真实 `CreatedRenderProcessor`、文件包仓库和附件服务，预约、DB 与 owner 端口取自本地夹具。坏回执与未授权分支在所属夹具内验证。HTTP 层级判断来自源码及冻结注册表，未启动 Host/Gateway。实施者的 67/67 和仓库级 `tsc` 在并行 NL-011 文件报错的结果仅记为实施证据，本轮未重跑。只写本报告，未改生产，未启动浏览器或渲染，未重新读取历史产物。人工验收仍在 NL-014。
