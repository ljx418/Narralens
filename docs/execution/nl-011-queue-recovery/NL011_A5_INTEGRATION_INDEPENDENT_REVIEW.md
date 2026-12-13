# NL-011 A5 生产媒体共享准入独立复核

2026-12-08。**同库原子准入和在线新建工程接线局部通过，生产集成仍有启动阻塞。** 已在临时数据库和真实 Host/Gateway 复现重开失败。另有按 ID 领取产生虚假 attempt，以及同库不同容量配置无法立即收敛。真实媒体运行、跨库资源约束和 M2.2 第 13 条各自仍未通过。

## 阻塞与主要发现

1. **阻塞，正常预算等待会阻断 Host 重开。** `server.ts:765` 在通用恢复、materialize 轮询和 Host 监听之前等待 `CreationApplication.recoverBeforeGeneric()`。应用先执行 `ProjectCreationService.recoverBeforeGeneric()`，后者顺序尝试每个 pending reservation。`execute()` 遇全局头属于其他 producer、预算已满或争用时返回等待，但启动恢复发现 reservation 仍为 `reserved`/`staging` 就抛 `CAPABILITY_UNAVAILABLE`。会推进队列的轮询到 `server.ts:797,819` 才启动，当前启动未到达。独立诊断用真实 Gateway 留下一个 HTTP 202 的新建工程，使用本地 fixture `render` Job 留存尚未到期的实际租约，正常关闭原 Host，再构造第二个真实 Host 读同一 SQLite。`listen(0)` 拒绝，工程 Job 仍 `queued`、`attempt=0`，占用行仍 `running`。此例只发布空工程，用既有租约持久事实模拟尚未释放的槽位，未调用渲染器。源码同时显示另一 producer 的队首会进入同一等待返回，未另做该变体。修复应区分可安全留给正常轮询的排队作业与必须先隔离或恢复的旧 journal，保留专用 journal 先于通用恢复的原有保护。见 `creation-application.ts:686–687`、`project-creation-service.ts:87–95,107–125`。
2. **主要，按 ID 恢复和退避可以无执行地消耗 attempt 并推进轮转。** `ProjectCreationService.execute(commandId)` 与 `MaterializeService.#runOwned(materializationId)` 都先领当前全局头，随后才发现该 Job 属于本 producer 的另一个 ID 并归还。`ProjectCreationService.drain()` 也先领再查 `#running` / `#retryAfter`；退避窗口内每次命中该 Job 都可写一次没有实际生产者运行的 `running` 事件。`tryAcquireLease` 会增加 `attempt`，归还保留 attempt 并追加 `queued` 事件，项目轮转会计入这份 `running`。这会让其他作业被无谓挤占，并让状态观察者看到未执行的尝试。此项由源码对照得出。定向调用可复用已有 `expectJobId`，轮询可沿用 created-task 的全局头预读及事务内具名复核，在当前不能执行时无写退出。见 `project-creation-service.ts:56–76,115–125,157–159`、`materialize-service.ts:363–390`、`revision-store.ts:1407–1411,1763–1768,1814–1818`、`persistent-job-store.ts:183–191`。
3. **同库不同配置仍缺统一生效的权威。** 单实例的四个生产者共用 RevisionStore 容量，默认 1，单次请求只能压低该次上限。事件历史最小值在首次以低预算**成功**领取后约束其他连接，已独立复跑证实；之前的拒绝不记录低值。本轮使用同库两个真实 RevisionStore/Job store，容量分别为 2 和 1，登记两个真实 materialization 关联。容量 2 先领取第一个，容量 1 返回 `CAPACITY_EXHAUSTED`，容量 2 仍成功领取第二个，持久占用为 2。这尚不满足接线票对混配降容的要求。明确同库必须使用同一配置并验证其实施，或让既有权威在首个低预算成功领取之前决定全库上限。现行历史最小值也没有恢复到较高预算的生产语义。见 `revision-store.ts:335–337,1448–1454,1484–1486,1525–1544`、`server.ts:437–446`。

## 事务与入口验证

- `BEGIN IMMEDIATE` 后读取有效预算、占用和跨 producer 候选，按工程最近持久 `running` 事件 ID、同工程入队时间与 Job ID 排序，再校验 caller producer 与具名头是否匹配。租约 CAS 和事件同事务。阻塞锁释放后重新读占用，取租约时钟在锁后，结构化 SQLite busy 对应 `LOCK_BUSY` 无失败写入。同步通知在提交后逐个隔离，抛错观察者不影响领取结果或后续观察者。真实竞争子进程仅调用 Store，跨 producer 有独立 SQLite 夹具。见 `revision-store.ts:481–489,1434–1498,1575–1594,1725–1768`、`media-admission.ts:227–235`、`persistent-job-store.ts:140–153,401–407`。
- 四个生产 worker 的工作入口均调用共享准入。created-task 包括 `render_snapshot` 和 `assemble_draft`，先窥视全局头，再使用 `expectJobId` 领取并保护正在执行的同 Job。preview 在事务中核对 prepared source 工程、可消费 Run 状态、step 和 research 配置，再由 worker 重核实际租约与 Run。materialize 通过唯一 `materialization.job_id` 和状态区分归属。直接 project creation 需 bootstrap command、project transaction 及 Job 一致，无需伪造 created-task input。生产旧 `acquireLease` 的直接调用仍位于 proposal comparison，属于非媒体路径。见 `created-task-worker.ts:59–83`、`created-preview-worker.ts:175–225`、`materialize-service.ts:363–390,805–829`、`project-creation-service.ts:56–77,107–125`、`revision-store.ts:1612–1714`、`server.ts:1027`。
- 本地真实 Gateway 夹具执行 intake、确认、创建和 Job 查询。占用端是手工造的 `render` 行，通过旧 `acquireLease` 留下真实租约，没有业务 producer 输入。后续真实新工程约 2 秒保持 `queued`、无 lease，归还后同 Job 成功发布空原生快照。该用例未断言成功后的 attempt 值。它证明真实创建入口消费共享占用，不代表两条生产 producer 各从真实 HTTP/生产入口竞争最后一槽。该 fixture 未启用本地素材登记，因此没有装配 created-task 与 preview worker。两种 render producer 的区分和 materialize 对其他 producer 让队首，分别来自 SQLite 夹具。见 `shared-media-admission-host.test.ts`、`helpers/created-project-fixture.ts`、`creation-application.ts:260–285`、`media-admission.test.ts:321–355,596–623,847–859`。
- M2.2 作业唯一权威第 13 条定点复跑仍红，指出 `created-preview-worker.ts` 和 `created-task-store.ts` 直接写 Job 状态，A5 不关闭该守门项。媒体容量计的是同库当前租约事实。未回收的过期 `running` 保守占槽，回收重新排队后旧 producer 清理与下一工作仍可能短暂重叠。不同 SQLite 库或其他进程共享物理资源，以及真正渲染取消、GPU 和真实媒体吞吐均无本轮证据。

## 独立复跑与范围

| 独立验证 | 结果 |
| --- | --- |
| `pnpm exec vitest run tests/agent-driven/integration/shared-media-admission-host.test.ts --maxWorkers=1 --no-file-parallelism --testTimeout=90000` | 1/1，退出 0，30.65 秒 |
| `pnpm exec vitest run tests/host/media-admission.test.ts --maxWorkers=1 --no-file-parallelism --testTimeout=90000 -t 'last slot\|waiting claim a live lease\|binds the database\|keeps a committed claim\|durable insertion order\|does not own the head\|two producers apart\|busy write lock'` | 9/9，26 跳过，退出 0，27.16 秒 |
| `pnpm exec vitest run tests/architecture/m2.2-fitness.test.ts --maxWorkers=1 --no-file-parallelism -t 'every job state write goes through the store that owns the transition table'` | 1 失败，19 跳过，退出 1，第 13 条列出上述两个文件 |
| 临时库真实 Host 同库重开诊断 | 断言成功复现 `CAPABILITY_UNAVAILABLE`，排队项 attempt 0 |
| 临时库两连接异预算诊断 | 断言成功复现低预算拒绝后，较高预算仍取得第二槽 |

集成树为 `Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。实施收据 `A4_INTEGRATION_RECEIPT.md` 中 12 个可直接重算文件的 SHA-256 前后均匹配。共享文件含其他并行工作的字节，本审只评价媒体领取、直接生产与启动接缝。实施者的 162/162 和类型检查属于实施回执，本轮只复跑上述部分。独立诊断仅操作临时库和临时 Host，均已关闭并清理，只写本报告。没有正式渲染、provider、浏览器或人验。人工验收仍在 NL-014。 [接线合同](SHARED_MEDIA_ADMISSION_INTEGRATION_TICKET.md) [A4 核心独审](NL011_A4_INDEPENDENT_REVIEW.md)
