# NL-011 同键物化的 Job 绑定窄修复：Codex 独立复核 R1

2026-12-11 · 复核者：Codex MAIN · 对象：NL-011 G5 修复回执 R1、实现与聚焦证据

**结论：实现与证据通过本票的窄范围复核，B0 / M0 / m0。** 修复把幂等裁决、Job 行和物化行放入同一个 `BEGIN IMMEDIATE` 写事务；代码路径、写集哈希、红/绿报告和 SQLite 读回相互一致。此结论只接受同键并发 Job 绑定缺陷的修复候选，不表示 NL-011、H5、NL-014 或 V1 已完成，也不批准提交或发布。

## 独立检查

### 生产接缝

- `MaterializeService.request()` 只在 `MaterializationStore.createWithJob()` 中请求创建 Job，并使用事务返回的 `outcome.job_id` 和持久行 `materialization_id` 组成响应。没有发现“先创建 Job，后竞争物化幂等键”的残余路径。
- `MaterializationStore.createWithJob()` 在 `RevisionStore.atomic()` 内先查 `(project_id, idempotency_key)`：同摘要返回持久行、零写；异摘要以 409 退出；仅新键路径调用 Job 创建回调并插入绑定行。`RevisionStore.atomic()` 使用 `BEGIN IMMEDIATE`，并在异常时回滚。
- `PersistentJobStore.createWithinTransaction()` 复用同一 `RevisionStore`/SQLite 连接，插入 Job 和 queued 事件；事件通知在 transaction commit 后发布。普通 `create()` 对外接口保持既有签名，并使用新的事务内 helper。
- Host composition 将 `MaterializationStore`、`PersistentJobStore` 和 materialize service 接到同一个 `RevisionStore`；两条路由仍从创建结果读取同一个 Job ID。
- 故障点 `after_job_create` 现在发生在完整事务提交之后。回执如实登记此语义变化，并没有声称它与旧的事务中断语义完全等价。

### 测试与账面证据

复核了回执 §2–§8、测试源码、红/绿日志和 SQLite 读回 JSON。七个实现/回执文件的当前 SHA-256 与回执表完全一致；七个保存的日志/JSON 的 SHA-256 与回执清单一致。

- 同一回归文件修复前 6 败 / 3 过，修复后 9/9 通过；读回是一条 Job、一条物化行，二者互指，两请求返回同一 ID。
- `tests/wave2/m3` 报告为 11 文件 / 188 用例全过，`tsc --noEmit` exit 0。
- NL-011 集成子集报告为 39/40；唯一失败 `shared-media-admission-host` 5000 ms 超时，修复前对照日志记录同一用例同样失败。它保持为失败，没有被误列为通过。
- 当前复核没有重新运行测试；以上测试结果是对保留日志、命令和精确哈希的证据审读，不是本轮重新执行。

## 残余边界

1. `queued` 通知从事务内变为事务提交后，是消费者可观察的时序变化；既有聚焦集覆盖不等于所有监听器时序均已验证。若监听器依赖同步发生在 `create()` 返回前的通知，应在后续集成验收确认。
2. 新回归中的 `after_job_create` 故障点位于提交后，测试证明 crash 后不会留下未绑定 Job；没有模拟物理进程丢失或完整重启恢复。本票不声称已验证那类进程模型。
3. 集成子集保留一个修复前同样存在的超时。该超时不阻断本票已明确限定的事务不变量，但集成子集并非全绿。
4. 红证据在 `/tmp/redtree` 复现；报告披露三份生产文件由会话 transcript 还原并按摘要校验，副本其余文件取自拷贝时点。它能证明被测接缝的修复前失败，不证明全仓所有字节均是 HEAD 基线。

以上均已在修复回执中披露，不构成本票 BLOCKER 或 MAJOR。

## 裁决

可将这项窄修复记为 **独立代码复核通过**，供 MAIN 后续整合使用。继续保留既有基线超时和上述集成边界；NL-011 / H5 / NL-014 的阶段判定仍需其各自全范围证据及门限，不从本复核外推。

本复核只做了源代码和报告的静态检查、摘要重算及历史日志审读；没有运行测试、Host、浏览器、渲染、GPU、完整构建或全片任务，没有修改产品代码、提交或推送。
