# NL-011 B7 取消控件独立复核

2026-12-09。**B6 的三项冻结问题已修，同域多 Job 仍有一项会中断手动对账的交错。** B7 按 project/Run 保存两个作业的在途取消和各自回执，但两个作业仍共用同一个读通道。A 的迟到写答复能启动自动读并中止 B 已经发出的手动 `job.read`。

## 冻结验收

| B6 失败路径 | B7 复核 |
| --- | --- |
| 原取消仍在途，手动先证 `cancel_requested`，写稍后报错 | 通过。只有一次 `job.cancel`，`unknown_result` 不再降级确认状态，提示和按钮保持已确认。 |
| 未知后主动读取只证明 `running` | 通过。工作流绑定与租约事实可被更新，仍显示操作未核实，后续重试复用原请求键。 |
| 在 A 的写请求仍在途时，同一 project/Run 将 B 选为候选 | 通过。候选变化不再换观察实例，A 的 signal、请求身份及答复仍有效，B 写操作保持自己的 key。真实 Run 切换仍中止并隔离旧操作。 |

`advance` 已统一处理派发、可信事实、运输错误、读失败与结束。`nextStatus`、`nextNotice` 从同一条记录派生状态。记录身份仍由工程、Job 与七字段执行绑定组成，租约次数单独单调比较。回读走原绑定，旧租约的单个回执及同轮倒序不会降低已知租约事实。见 `JobCancelControl.tsx:300–379,394–425,616–655,715–764,813–908`。 [复盘裁定](CANCEL_SCOPE_REVIEW_HOLD.md) [B6 独审](NL011_CANCEL_B6_INDEPENDENT_REVIEW.md)

## 同域作业的读通道仍互相抢占

独立定点用真实控件、Happy DOM 与受控 port。外层先给出 `[A running, B running]`，发出 A 取消且令写回包等待。外层改为 `[A cancel_requested, B running]` 后发出 B 取消，两条写都仍在途。点击 B 的「对账该作业状态」，B 的手动 `job.read` 确实开始且 signal 未中止。随后令 A 的原写返回正确绑定的 `cancel_requested`。这会发出 A 的自动 `job.read`，同时中止 B 的手动读。B 没有终态，仍需重新对账。诊断结果为 `writes=[job-a,job-b]`、`reads={a:1,b:1}`、`bManualAbortedByLateAWrite=true`、`bStillNeedsReconciliation=true`。

原因是每个 Job 的记录已隔离，但 `operationRef` 和 `channelRef` 仍各只有一个域全局槽。A 回调不关心正在处理的读属于哪个 Job，直接调用 `runner.begin()`；该函数无条件中止已有读和 controller。按 Job 隔离对账通道，或让现有单通道有明确的跨 Job 归属和手动优先规则，才能避免迟到的自动读中止另一 Job 的人工读。此为普通合法回执和同域交错。现有 L1 证据没有显示生产 Host 状态或身份串写，也未要求浏览器或媒体运行。见 `JobCancelControl.tsx:690–699,951–976,1151–1172,1200–1225`。

## 消费者与证据范围

- M5 在连接状态下把 `Context.active_jobs` 和当前 Run 传给 `PersonalRunControl`，后者实际挂载 `JobCancelControl`。关闭或切 Run 仍换域或卸载。真实 port 用 `uiCall` 向 `job.cancel` 提交元数据及原执行绑定，通过 `job.read` 按工程和 Job 对账，两者都转交 signal。Context 保留 `cancel_requested`，通常不保留 `succeeded/failed/cancelled/attention`，因此上述 `[A cancel_requested, B running]` 形状符合生产投影，A 或 B 的普通终态须主动回读。见 `M5Panel.tsx:615–617,1731–1735`、`PersonalRunControl.tsx:11–17`、`project-context-service.ts:53–64`。
- 集成树 `Narralens-agents/main-integration`。控件 SHA-256 `4780f5300c0887a583991c210509686a50cc10816490ec6b374551c6b4d57ea9`，测试 `b4432d83ca20cb4f1905ba43d3c33c3daeb8777b4c8f14e13afd4f612f6b9e5d`，检查前后与实施报告匹配。旧 B6 文件 `/tmp/nl011-b6-scratch/JobCancelControl.new.tsx` 的 SHA 与 B6 独审一致。已核实施者封存的旧版日志，6 红、43 绿，六个失败均属本轮定点和生命周期变更。其日志 SHA-256 为 `1d5e782ec618b5d46408abda0db7509d058d393ed55fbdd9661353b8213e3533`；本轮没有覆盖生产文件重新跑旧版。
- 独立执行 `pnpm exec vitest run tests/app/JobCancelControl.test.tsx tests/app/m5-job-cancel.test.tsx --maxWorkers=1`，52/52，30.86 秒，退出 0。`NODE_ENV=development node --import tsx` 分别复跑冻结 B3 和 B5 探针，均退出 0，B3 四项均为 `false`，B5 `broken: []`。实施收据内的 Gateway 5/5 和类型检查是既有记录，本次未重跑。实现者再次遇到 429 后停止，本轮仅复核已交付盘面并写本报告。未改生产、未启动 Host/Gateway/浏览器或渲染，人工验收仍在 NL-014。
