# NL-010 附件修复独立复审 R2

**2026-12-08 · 原跨清单、不同字节的阻塞已关闭，精确的已授权收据与持物身份仍差一步。** 工作台异步摘要后的 Job 防护和附件 64 MiB 同源判定通过聚焦复核。独立复跑 54 项通过，并在冻结的 79 秒包上验证两个真实附件。真实 Job 属主、Gateway 流及浏览器保存按联验单独取证，人验仍在 NL-014。

## 三项对照

| 原发现 | 当前证据和判定 |
| --- | --- |
| 首次授权清单与打开的附件脱钩 | **不同清单或不同 SHA/长度的字节阻塞已关闭。** 初读由生产接线的 `CreatedRenderProcessor.read` 核 project/Job/owner、成功态、持久交付回执、对象 ID、清单和整包；附件只认可原 `supplement_refs` 槽。实际打开时校验 package ID、清单摘要、ref ID、SHA 和长度，并用同一 fd 做摘要、大小及身份检查。打开后再经真实 reader 核授权，拒绝时关闭 fd。真实 Gateway 的现有调用链在写响应前重查会话，并在分块前后重复检查会话及文件身份。已发布原收据和实际打开的对象之间的身份残差见下。 |
| UI 摘要期间切 Job 后仍保存 | **目标回归通过。** 摘要完成后、建立 Blob 和 click 前，先核观察世代，再核 ready、project、Job、delivery、snapshot 和该槽 SHA；过期或描述符与槽不符时不触发下载。实测使用 Happy DOM 暂停摘要再改变 Job，以及同 Job 的描述符与显示槽 SHA 不同。世代由 effect 生命周期更新，测试依赖 React 已执行对应 cleanup；没有以真实浏览器/会话核对 commit 到被动 effect 的更窄时序。附件读取当前仍未传 scope 的 AbortSignal，切换后的结果会丢弃，网络等待可继续。 |
| 说明承诺取得的附件超过 UI 上限 | **已关闭。** `delivery-attachment-limit.ts` 是 64 MiB 与中文说明的共同来源；Host judge 超限标为不可取，binary open 在开 fd 前拒绝；浏览器先用描述符判断，Gateway 客户端再检查 Content-Length，卡片将 `INLINE_MEDIA_LIMIT` 映射到同一句文案。说明和卡片均用原数组索引，首项不可取也保留「附件 2」。工作台仍可点击以得到超限原因，组件用例确认未发出二进制请求。 |

定位以集成工作树为准。生产接线 `creation-application.ts:410–414,463–473,555–574`，生产 Job 回执 `created-render-processor.ts:194–210`，取用 `delivery-attachment.ts:320–341,358–399,459–569`、`download.ts:285–350`，响应和会话 `openfilm-studio-gateway.ts:564–628`、`controlled-studio-access.ts:368–397`，卡片 `DeliveryCard.tsx:12–22,57–86`，上限 `delivery-attachment-limit.ts:17–39`、`creator-handoff.ts:448–465,537–543`。

## 剩余 · 精确收据和对象身份

当前 `PackageFileAnchor` 只记录 package ID、manifest 摘要、ref ID、文件摘要和大小。初次已授权 `object_id` 与文件名没有传给它。随后 `verifyPackage` 读取发布收据，`resolvePackageFile` 又读取一次，后者仅用第二份回执中的对象目录解析路径。调用方比较两个 entry 的文件名、SHA、长度，未把第三次解析用的 `object_id` 或收据身份与获授权的对象作比较。开 fd 后的 Job 重核证明**当时权威中的 Job 与包**自洽且清单相同，无法证明这个 fd 来源就是这份收据指定的对象。当前 fd 摘要仍受首次授权约束，所以这是精确收据身份的缺口，没有证实不同字节流出。常规发布用排他 link，范围是受控发布目录中多读不一致时的失败关闭。实现者的反例同时改变清单和附件摘要，能证明已关闭的不同内容情况，未证明同字节但对象来源改变时也会拒绝。定位 `delivery-attachment.ts:333–341,483–489,559–568`、`download.ts:285–295,324–347`、`published-package-store.ts:368–395,471–479,530–550`。

可复用生产 reader 的同一次权威读取。内部返回此次已验证的 package/object ID、原始 Job 收据身份及该 entry，用该份已验证收据的对象目录直接定位 fd，保留现有 fd 摘要和身份检查。发流前重新核属主，并比对同一 Job 的 succeeded 状态与原始收据身份。这样可以去掉用于解析文件位置的无条件重读和重复整包校验，已有持久 authority 与既有 Gateway 入口继续承载该链。原审另指出说明第二读明确拒绝时仍可能保留首读 MP4 ready，当前说明只对补充附件降级；这次三项修复未改变该说明分支。定位 `creator-handoff.ts:710–740`。

## 已验证的冻结件与证据边界

- 集成工作树 `Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。实施报告列出的 9 个文件审前后 SHA-256 均一致；共享 Gateway、交付卡片、说明、下载 helper 和创建应用只核本附件和直接依赖的分支。本轮仅写本报告。工作树根的实施报告为 `DELIVERY_ATTACHMENT_REVIEW_FIX_REPORT.md`。 [上轮独审](NL010_ATTACHMENT_INDEPENDENT_REVIEW.md)
- 独立执行 `pnpm exec vitest run tests/agent-driven/media/delivery-attachment.test.ts tests/agent-driven/media/creator-handoff-attachments.test.ts tests/agent-driven/product/delivery-attachment-card.test.tsx --maxWorkers=1 --no-file-parallelism`，**3 文件、54/54，44.15 秒**。包含真实临时包、变包及开句柄后拒绝的 fixture、说明和 Happy DOM 测试；Job 拒绝以注入 reader 取证，本轮未运行真实浏览器、渲染、provider、全量或类型检查。
- 独立只读检查了冻结包 `pkg_7bc2a90229495f10a5162a4e4b7cbd56`，原发布收据 SHA-256 为 `7b39de5cef22c5e28734cd406f8c7d12f786c3dd7a5dd6afeb49dd31b186d505`，收据所指 ffprobe 时长精确为 79 秒。通过真实 `PublishedPackageStore.verifyPackage` 和 `DeliveryAttachmentService.describe → open → read`，核到两个已发布附件，`supplement_0.vtt` 为 1,980 B、`text/vtt`，`supplement_1.json` 为 788 B、`application/json`。二者与对象目录中的字节逐一相等，长度、清单 SHA、ETag 和 MIME 相符。读取由基于冻结收据的测试 DeliveryReader 承接，未实际使用真实作业库。运行后原收据散列仍相同。
- MAIN 已只读确认真实运行库 `/home/administrator/.local/state/nl010-live-d43749afa54e/runtime/host.sqlite` 中正式导出 Job 为 succeeded，持有同包回执。该证据与本轮的两个附件字节互补。该 Job 的用户归属、实际 `att_` HTTP 传输和冻结包的最终浏览器/磁盘下载仍待另开的真实联验。实施者脚本的 MP4 校验使用带锚点 helper；正常 `dl_` Gateway/浏览器在 R2 后没有由本轮复跑。 [79 秒历史实链](LIVE_CHAIN_WORKER_REPORT.md)
