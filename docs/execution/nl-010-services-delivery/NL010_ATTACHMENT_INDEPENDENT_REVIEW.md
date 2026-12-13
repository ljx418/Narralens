# NL‑010 · 已发布附件与中文交付说明独立工程复核

**裁定：附件接缝需要修正后复审。** 常规下载的所有权、ready Job、清单引用和双端字节核验已接入生产权威。取用过程中重读的包收据仍可能脱离首次授权绑定。浏览器切换 Job 或工程后也可能保存上一交付的附件。工作台的尺寸限制还可能让中文说明承诺一个该按钮无法取得的文件。

审查 `Narralens-agents/main-integration` 工作区，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。独立校验 `delivery-attachment.ts`、`creator-handoff.ts`、`download.ts` 与两个附件测试文件，分别命中各自最新实施收据的哈希。共享 `CreationApplication`、`DeliveryCard`、`AgentWorkbenchClient` 与 Gateway 只读核对附件和说明分支及其直接依赖；同文件中的封面、标题、取消和其他票逻辑未签收。唯一写入为此报告。 [附件实施报告](DELIVERY_ATTACHMENT_REPORT.md)

## 阻塞 · 二次读取必须保持首次授权的清单绑定

`CreationApplication` 用真实 `CreatedRenderProcessor.read` 和同一个 `PublishedPackageStore` 装配附件服务。这个 reader 证实 Job 的工程、属主、`render_snapshot`、持久成功收据、快照、源、配置和 canonical manifest，在整包字节验证完成后再查一次 owner 与 Job 收据。附件服务随后按本工程解 `download_ref`，检查 manifest 摘要，把候选限制为 `supplement_refs`，排除 MP4、ffprobe 和 full-decode 原始证据，匹配引用 SHA。UI 请求只带 Job/附件 ID，二进制取用走已有 `review-media` alias；可逆 `att_` 是标识符，会话和项目仍由真实委托绑定。

缺口发生在上述授权之后。附件 `open()` 只把 `package_id`、文件 ID 和 MIME 交给共享 helper，丢掉了首次已授权的 manifest/object 和期望 SHA/大小。helper 在独立异步步骤重新验证包、再次读收据解析路径，最后将打开的 fd 与**第二次**查到的 entry 比较。若两次之间发布收据改变为同一 package key 下自洽的另一份，后来读到的附件可能通过自洽验证却脱离首次已授权的 Job manifest。正常发布使用排他 link，普通重放不会覆写；这是收据变化时的失败关闭缺口，并非已有任意路径读取入口。Gateway 在打开前后和每个分块检查 UI 会话，但该会话检查不会重证 package 与当前 Job 的绑定；附件也没有主 MP4 在打开后所做的 owner/Job 收据重核。浏览器 hash 不符可阻止常见点击保存，无法补上服务端给直接 Gateway 读者发送字节前的权威判断。见 `delivery-attachment.ts:302–359,414–475`、`download.ts:292–310`、`published-package-store.ts:368–395,446–475,530–550`、`created-render-processor.ts:194–221`、`controlled-studio-access.ts:368–393`。

应把首次授权的不可变包身份、manifest 摘要及附件引用/大小绑定到真正打开的文件，任何后续收据或引用不一致都关闭句柄。首次读取之后若 owner/Job 收据失效，响应前拒绝。补打开窗口中的替换与会话/Job 失效测试，保留合法固定包对照，并核对零字节输出。

## MAJOR

1. **工作台异步 digest 之后仍可落盘旧附件。** `downloadAttachment` 在 descriptor 和媒体读取之后检查 generation，但随后 `await sha256Hex`。Job 或工程可在 digest 进行中改变。接下来的 generation 判定只保护 `setDescribed`，依然无条件建 Blob 并点击保存。并且客户端只验证 descriptor 的 project/job/attachment ID，没把 `delivery_id`、`snapshot_id`、SHA 再与用户点击时读回的 manifest 槽位对齐。常规生产不可变事实使这几项正常相同，失败关闭仍应在 Blob/点击之前验证。补 deferred digest 后切 Job/工程的产品用例，并拒绝同 id 但与当前 manifest 摘要不符的描述符。见 `DeliveryCard.tsx:12–18,39–55`、`agent-workbench-client.ts:746–763`。
2. **编号正确，说明中的可取得承诺未覆盖实际按钮限制。** 两端都按原 `supplement_refs` 的索引加一，说明过滤附件不重新排号。有拒绝原因时工作台仍为该槽位渲染可点击按钮，点击后按服务真实拒绝。更具体的反例是白名单类型且大于 64 MiB 的已发布附件：`judge` 不核对尺寸上限，说明会列为可用并引导到按钮，按钮却通过 `reviewMedia(..., MAX_INLINE_REVIEW_BYTES)` 确定拒绝，错误还使用了视频过长的文案。现有常见小型补充物不受该上限影响。应使同一编号下的可用性表达与真实 UI 取用能力一致，保留不可取的具体原因，并测“不支持类型在第一个槽位、第二项可下载”和超限。见 `delivery-attachment.ts:334–359`、`creator-handoff.ts:446–464,586–620`、`DeliveryCard.tsx:43–49,70–72`、`GatewayApiClient.ts:35,155–162`。

## 说明来源、双读与已验证范围

- 说明请求和附件描述实际调用同一个生产 delivery reader，并以相同项目、Job、主体核对。说明的附件判定和 describe/open 复用 `#judgeOne`，没有第二份类型白名单。说明公开正文只列通用编号和清单引用事实，未出现下载令牌、路径或推断角色，正常生产清单的原始 QC 证明不作为附件。另有一个失败关闭随访：第二读若明确发现所有权/包状态已变，当前说明仍从第一读导出 MP4 ready 与旧事实，只降级补充文件。应在复用已验证状态或减少整包读时一起明确，无需让报告承诺第二读已经判无效的旧事实。见 `creation-application.ts:406–409,543–570`、`creator-handoff.ts:433–468,690–749`。
- 含已发布 manifest 的说明调用生产 `render.read` **两次**，首次取说明输入，随后 judge 一次读取并在内存核整批附件；两次各包含整包 SHA，故 MP4 每份说明重复哈希两次，并非每个补充物一次。没有补充文件也进入第二次 judge。独立附件下载还会在 descriptor 请求、binary open 的生产读取，以及 helper 检查中校验包，并对最终 fd 哈希和每块身份复核；浏览器另外核对大小、SHA、ETag 与 MIME。全文件字节正确与“对应当次授权的原始 manifest”需要两层都满足。
- 独立执行 `VITEST_MAX_WORKERS=1 ./node_modules/.bin/vitest run --maxWorkers=1 --no-file-parallelism tests/agent-driven/media/creator-handoff-attachments.test.ts`，**18/18 通过**，退出 0，约 11 秒。使用真实封存形状的临时包和 fixture reader。上一票的附件/DOM/传输回归保留原归因。本票没运行真实浏览器、真实渲染或整库，未动态复测以上开放窗口。

**79 秒证据边界。** 此前实链证明 MP4 与旧交付说明的浏览器取用、完整读取/Range 和哈希对账。它没有验证这版说明上的「附件 N」、真实 `delivery.attachment.describe` 和 `att_` 字节经浏览器保存的完整路径，也没有附件的跨项目/跨会话拒绝证据。修复后可优先用仍保留且含补充物的已发布包做联验，核说明编号、RPC 绑定、Gateway 鉴权、下载字节与清单 SHA，无须为取用验证重渲已有完整包。封面、其他 QC 和人验归各自票据，人验仍在 NL‑014。 [79 秒实链原件索引](LIVE_CHAIN_WORKER_REPORT.md)
