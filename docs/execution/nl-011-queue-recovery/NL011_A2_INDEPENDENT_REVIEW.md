# NL‑011 A2 · 提案原子结算独立工程复核

**裁定：A2 范围内通过，可按限定范围继续。** 持久提案的成功状态、原比较结果和成功事件在同一 SQLite 事务内提交；等待写锁期间丢失或过期的租约不能发表结果。生产读取、旧文件兼容与同一专用结算调用的幂等性已核对。真实 provider 与超过 30 秒的运行仍是 NL‑011 阶段验证项。

复核工作区为 `Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。实施收据列出的七个源码及测试文件哈希在复核前后均相符。共享 `server.ts` 和 `revision-store.ts` 只核对 A2 路径及其直接依赖，其中别的票的区段未在本票签收。唯一写入为此复审报告。 [A2 实施收据](A2_PROPOSAL_ATOMIC_SETTLEMENT_RECEIPT.md) · [A2 任务范围](PROPOSAL_ATOMIC_SETTLEMENT_TICKET.md)

## 已通过核查

- **真实入口和锁内约束。** `POST /api/projects/:id/proposals` 在默认持久 store 路径创建 `proposal_comparison`、取得租约并启动 runner。runner 完成经 adapter 校验与序列化后，`#runJob` 调提案专用结算，期间不写可读比较文件。`BEGIN IMMEDIATE` 取得写锁之后，事务用当时时钟核对 Job kind、状态、owner、attempt 与过期时间；同一事务原子写入比较收据、整行终态、清空租约和追加事件。kind 由持久 store 固定并在写锁内检查。未拿到合格租约时不开放结果。原内存 store 保留其文件与原状态机路径。见 `server.ts:925–926,996–1017,1781–1837`、`persistent-job-store.ts:264–278`、`revision-store.ts:1505–1547`。
- **重复无副作用。** 独立短探针先以合法比较和真实 SQLite 行结算，再以完全相同的 Job、owner、attempt、receipt 调用。第二次返回 `STATE_NOT_RUNNING`，整行和完整事件列表逐字段相同，只有一个 `succeeded` 事件。该结论针对原子结算接缝。正常 Host 每个取得租约的 Job 只启动一个 runner；现有泛用迟到回调的隔离与审计事件语义照旧，未作为重复结算入口。见 `revision-store.ts:1523–1547`、`server.ts:1016,1810–1820`、`persistent-job-store.ts:209–250`。
- **同一新旧读取入口。** Host 构造时将原 Job 存储注入 `comparisons.read`。比较 HTTP、两条 materialize 接缝和 M5 回放经此方法，先读已成功 Job 上的新 kind，再读取合法旧文件。晚到隔离字段没有成为读取来源。真实 fixture 覆盖新收据与同名文件并存时新收据优先、同库重开、纯旧文件、旧格式回执回退，以及取消后迟到结果不可读。M5 回放自己的文件录制继续用原路径。见 `server.ts:428–447,510–514,941–946,1492–1498,1695–1705`、`comparison-replay-service.ts:97,143`、`proposal-comparison-adapter.ts:119–143`、`revision-store.ts:1557–1566`。
- **大小与兼容。** 新写入 cap 是完整版本化 UTF‑8 收据 1,048,576 字节，adapter 和专用 store 分别拒绝超限，不截断。独立短探针使用研究用合法数据构造 1,158,376 字节旧文件并读回全部 5,500 个 audit 模型名；同一个比较走新收据序列化时返回 `INVALID_PROPOSAL_SET`。这是约定的新写入边界，旧存量文件不受新 cap 限制。runner 的 stdout cap 虽同为 1 MiB，测量的是另一份 JSON，不能据此推断旧路径可接收的每个结构化结果都能写入新路径。该实施明确允许应用层上限，现有边界与旧读兼容符合派工。见 `proposal-comparison-receipt.ts:31,54–65`、`proposal-comparison-adapter.ts:108–109,119–143`、`revision-store.ts:1516–1522`、`controlled-agent-runner.ts:58–59,108–115`。

## 非阻塞随访

- **分辨没有新收据与新收据损坏。** `readRecordedProposalComparison` 目前把原始 JSON 损坏和部分已识别但不完整的值也归为 `undefined`，因此可能回退到同名历史文件。读取时也没重比 DB 行、收据外壳与内部结果的 ID 一致性。正常生产写入由同一个 adapter 同时生成二者且已做 schema/语义验证，本次未发现正常生产路径会构造不一致数据。应保持合法旧收据的回退，对已识别但损坏或错配的新事实明确拒绝，并增加负例。见 `revision-store.ts:1557–1566`、`proposal-comparison-receipt.ts:75–80`。
- **读取资格仍取决于工程当前修订。** 目前工程 revision 校验在结算事务之前，GET 则再次依据当下 revision 决定是否仍可打开。作业行内的结果持久与可直接通过当前工程的读取审查是两件事。若阶段需保证等待写锁时工程修订变化也阻止旧提案写成功，需单独约束作者状态并补双连接对照。既有版本拒绝规则保留。见 `server.ts:941–946,1785–1809`。

## 独立执行与后续裁定

以下单文件以单 worker 实跑 **11/11 通过**，退出 0，约 19 秒。包括两个真实 SQLite 写锁竞争、真实 Host 路由与重开、旧文件、新旧优先、取消迟到隔离和大小拒绝。另运行上述两个短探针，退出 0，临时目录已清理。测试中 provider 是仓库本地 fake runner 或进程内构造数据。 

```sh
VITEST_MAX_WORKERS=1 ./node_modules/.bin/vitest run --maxWorkers=1 --no-file-parallelism \
  tests/host/proposal-comparison-settlement.test.ts
```

本票没有调用真实 provider，也没有运行超过 30 秒的提案。A 票的短租约控制证明跨多次续租的逻辑，真实长跑及失租隔离仍需进入 NL‑011 真实联验。**这些缺口不阻塞 A2 的源码与轻量集成继续推进，也不允许签 NL‑011 整体运行通过。** 既有提案进行中重启不能从摘要恢复，不允许据此重复提交 provider；B2、共享队列以及 L2/L3/R6 分别按各自证据。没有浏览器、渲染或全仓测试。人工验收归 NL‑014。 [A 票续租证据](A_LEASE_RENEWAL_RECEIPT.md) · [阶段出门条件](QUEUE_ADMISSION_CONTRACT.md)
