# NL-010 独立工程复审 R4：提交前授权窗口

2026-12-11 · Codex MAIN 独立复核 · 实现工作区 `Narralens-agents/main-integration`

**裁定：R3 的唯一授权阻断已由 R4 窄修复关闭；本票 B0 / M0 / m1。** 在真实 SQLite `BEGIN IMMEDIATE` 锁等待跨过会话期限后，过期调用在事务内被拒绝，未形成持久 claim、未发出 provider POST；有效会话在同样锁等待后仍能提交并按同键重放。R4 候选可作为 NL-010 的代码修复证据。本裁定不表示整个 NL-010、NL-014 或 V1 已验收，也不替代集中人验。

## 复核对象与接缝

- 实施记录：`R4_CLOSURE_REPORT.md`，由作者在主项目 `docs/execution/nl-010-services-delivery/` 提供。
- 授权阻断的前置独审：`NL010_INDEPENDENT_REVIEW_R3.md`。
- 本地实现：`src/host/media/narration-provider.ts`、`narration-ledger.ts`、`draqiva-narration.ts`、`narration-candidate.ts`。
- 新增回归：`tests/agent-driven/media/narration-authorization-window.test.ts` 与第二进程持锁器 `narration-lock-holder.ts`。

### 生产代码检查

1. `NarrationSubmissionLedgerStore.claimIntent()` 在 `RevisionStore.atomic()` 的 `BEGIN IMMEDIATE` 写锁取得后，仅对新 claim 调用进程内授权回调，再写 intent。授权回调失败会触发事务回滚；通过引用身份把该异常与 ledger 错误区分，原样抛回调用方。
2. `synthesizeDraqivaNarration()` 在取得 `claimed` 结果后、调用生成 POST 前再次同步检查会话与取消信号。该检查在 provider 的“请求可能已送达”异常折叠区之外；到调用 `send()` 之间没有 `await`。仅这条确证未发送路径尝试释放 claim。
3. `releaseClaim()` 在独立事务内按项目/工作键、请求摘要、随机领取凭据以及“尚无 receipt”共同匹配后删除一行；错凭据、旧空凭据、其他工作单元、摘要不符或已有 receipt 均不删除。若收回失败或端口不支持收回，则保留保守台账，不伪造未提交的成功状态。
4. `prepareNarrationCandidate()` 把现有授权判据作为非 wire 回调传给 adapter。没有新增权限体系、SQL 表、DDL 或第二份状态权威。

## 复验

在 `Narralens-agents/main-integration` 独立执行：

```sh
pnpm exec vitest run --maxWorkers=1 --no-file-parallelism tests/agent-driven/media/narration-authorization-window.test.ts
```

结果：1 个文件、7/7 测试通过，Vitest 摘要显示用例执行 5.12 秒、总时长 11.87 秒。覆盖真实第二进程持有同一临时 SQLite 文件的 750 ms 写锁、期限内/期限后授权、零 POST、无 claim、有效提交、同键重放、发送前取消、不能收回的 ledger 保守路径、可能已送达的请求不收回、领取凭据比较和有 receipt 时拒绝删除。该测试用真实 loopback HTTP fixture 取代 Draqiva 进程，不是 Draqiva GPU 或真实配音测试。

审阅了 R4 报告中 8 个改动文件的当前 SHA-256，均与报告表一致；测试执行为本次独立重跑，不依赖作者保存的绿日志。

## MINOR 与剩余范围

- **m1 · 取消错误的 reason 仍用 `outcome_unknown`。** R4 将预发送取消的台账恢复为 `unrecorded`，并证明不会发 POST；既有 `NARRATION_CANCELLED` 对外 reason 仍可能写成 `outcome_unknown`。这会让调用方拿到比真实事实更含混的 reason。它是既有合同词表决策，不影响 R3 授权安全阻断已关闭；后续若调整需单独修改固定错误合同及客户端映射，不在本次窄修复里扩大。

以下边界在作者报告中明确保留，不视为已验证：

- 持锁过期用例直达真实 candidate / ledger / adapter 加 loopback provider，不通过完整 Gateway HTTP server；Gateway 的授权回调传递由先前 Gateway 测试覆盖，但两者尚未在同一持锁场景组合。
- `link` 授权独立窗口、收回写入失败/库忙的专门 fixture，以及 provider 真服务、浏览器、GPU、音频生成没有在本轮运行。
- 若 POST 前授权检查拒绝后 `releaseClaim()` 因 SQLite 忙或不可用而失败，claim 会留在 `awaiting_receipt`，同键不会自动重发。这是有意的保守策略，但可能需要后续手工对账。
- 该代码测试不能单独证明 UI 端对取消 reason 的文案或恢复体验。

## 结论边界

R4 关闭 NL010 R3 提出的“写锁等待期间授权到期，仍向上游发 POST”的 BLOCKER。独立重跑确认修复后的锁等待和同键不变量。R4 报告中的其它 81 项测试和反例矩阵属于作者报告，本次没有重跑。此前 79 秒真实链路仍是独立的历史交付证据，本轮没有重制、读取或重新验收媒体。

本复核仅新增本报告；无媒体、网络外连、Host、浏览器、渲染或重型任务；未提交、未推送、未重置、未清理共享工作树。
