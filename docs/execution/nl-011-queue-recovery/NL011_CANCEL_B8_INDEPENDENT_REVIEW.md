# NL-011 B8 取消读通道独立复核

2026-12-09。**B7 剩余的跨 Job 手动读抢占已关闭，B8 限控件范围通过。** A 的迟到取消答复保留为 A 的事实，其自动读等 B 的手动对账结束后才发出。独立诊断的峰值在途读取数为 1。同一交错途中切换 Run 会中止 B，并阻止等待中的 A 发出请求。

## 时序与边界

- 单域保留一个传输通道。手动开始可结束已有自动轮次及传输。自动开始只替换上一自动轮次，看到手动通道时等待其 `done`。手动读的结果先 resolve 并归入原 Job 状态，自动读醒来才重新核当前槽、取消信号和截止时间并发出。等待计入原先的对账时限。实现仅保留最近的自动操作，新的自动操作会替换旧的自动操作，没有逐 Job 的无界排队或每项都必自动收敛的保证。可对账的 Job 仍保留人工入口。见 `JobCancelControl.tsx:642–689,726–732,1018–1163`。
- 独立用实际控件和受控 port 重放 B7 顺序。A、B 各发一条取消，B 手动读先启动，A 再收到正常的 `cancel_requested`。B 信号未中止，A 等待期间没有发出读。释放 B 后实际调用顺序为 `[job-b, job-a]`，峰值为 1。重复该序列，在 B 手动读和 A 等待同时存在时切换 Run，B 信号已中止，旧受控端口随后送回的 B 回执未进入新域，实际读调用仍只有 `[job-b]`。这是客户端路径和 signal 的证据。线上 `GatewayApiClient.uiCall` 将 signal 传给 `fetch`，本轮未测服务端内部读取并发或请求取消的网络时序。见 `JobCancelControl.tsx:757–810,1282–1304,1326–1365`、`GatewayApiClient.ts:118–128`。
- 同 Job 的迟到写答复也不能中止手动读。既有用例覆盖了手动接管已开始自动读、手动在自动轮次之间接管、超时中止底层读取、StrictMode 与卸载，以及相同绑定和旧 lease 回执的规则。业务记录仍使用完整执行绑定和租约单调判断，成功读或失败读继续走 B7 的操作状态转换。消费者仍由 M5/PersonalRunControl 使用现有 `job.cancel` 和 `job.read`。见 `JobCancelControl.tsx:674–687,849–940,1287–1365`、`JobCancelControl.test.tsx:1211–1326`。 [B7 独审](NL011_CANCEL_B7_INDEPENDENT_REVIEW.md)

## 独立证据与范围

- 工作树 `Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。生产控件 SHA-256 `1bc64040a2d5c0978e3cb94a810eba782a2cfa472ddea3ac4b492cc05d99c22d`，直接测试 `7f9c1e61388eaa3793779d8f73561bcd5fe7775c4874d11b42912a8c263e0f6e`，检查前后相符。还核对了冻结旧字节，其 SHA-256 `4780f5300c0887a583991c210509686a50cc10816490ec6b374551c6b4d57ea9` 与 B7 独审一致。旧红日志与新版、B3、B5、Gateway、类型检查证据摘要均匹配实施收据。旧日志里两条新用例均因人工读信号被中止而失败。本轮未覆盖在盘生产字节复跑旧版。
- 独立运行 `pnpm exec vitest run tests/app/JobCancelControl.test.tsx tests/app/m5-job-cancel.test.tsx --maxWorkers=1`，54/54，70.49 秒，退出 0。冻结 B3 与 B5 探针也独立运行，B3 四项均为 `false`，B5 `broken: []`，均退出 0。独立补充跨 Job 的实际调用顺序、峰值与换域清理。
- 只写本报告，没有改生产代码。实施者的 Gateway 5/5 与并行文件引起的仓库级类型失败保留为原证据，本次未重跑。未启动 Host、浏览器或渲染，人工验收仍在 NL-014。
