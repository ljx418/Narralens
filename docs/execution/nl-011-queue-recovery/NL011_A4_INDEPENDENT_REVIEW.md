# NL-011 A4 持久媒体准入独立复审

**2026-12-08 · 同库原子准入核心验证通过，按生产合同接线仍有前置项。** 当调用者使用相同的容量并走 `claimMedia` 时，同一个 SQLite 数据库的最后一槽只会被领取一次。项目轮转和生产候选判定存在下列范围限制。此结论允许继续接线工作，统一调度、真实媒体运行和 NL-014 人工验收分别需要各自的证据。

## 已验证

- **原子领取。** `BEGIN IMMEDIATE` 成功后才读取占用、选择候选、运行租约 CAS 并追加 `running`。在 lease 与事件之间注入故障，Job 仍排队，未增加事件。容量不足时事务内无状态写入。独立子进程实际调用相同的 Store 争用文件型 SQLite，赢家有一个持久事件，等待锁的一方重新读取占用并拒绝。跨 producer 用例使用两个独立连接，真实重叠的子进程竞争用例使用两个 created-task 候选。源码 `src/host/projects/revision-store.ts:442–449,1367–1420`，测试 `tests/host/media-admission.test.ts:172–298`。
- **持久占用与恢复边界。** `render`、`materialize` 与 `snapshot_publish` 共用同一分类；proposal 不占槽。媒体 `running` 以及仍记录租约的 `cancel_requested` 保守计入，包括到期但未由旧 producer 结算的租约；没有租约的取消排队行不可领取。使用现有 Job 行重开连接可重建占用，低预算只拒绝新领取。按 kind 的回收和结算沿原入口。源码 `src/host/media-admission.ts:21–60`、`src/host/projects/revision-store.ts:1432–1438,1470–1476`，测试 `tests/host/media-admission.test.ts:343–410,457–497`。
- **既有表和历史行。** 无新增容量表、Job 表或计时器；生产者表不存在时跳过关联。无 input 的 queued 孤儿保持原态，双 producer 同报同一 Job 且双方关系成立时拒绝。已有 `acquireLease` 保持原接口，旧事件继续进入历史。现有测试对带生产者表的 fixture 增加孤儿行；逐版本旧库迁移及孤儿标因处置没有独立运行证据。源码 `src/host/projects/revision-store.ts:1451–1512,1572–1575`，测试 `tests/host/media-admission.test.ts:412–454,507–518`。

## 接线前需要处理的合同

1. **候选读取必须核对真实 producer。** `created_preview_input` 有外键指向 prepared source，但 A4 只读该行是否存在，未将 mapping 的项目及 Run 状态与 Job 绑定核对，也未采用 worker 的 research 配置。现有 worker 领取前会用 prepared source 和 Run join 过滤。外部传 `candidates` 可以安全缩小 ID 集合，然而候选外部读取与 `BEGIN IMMEDIATE` 之间的 Run 变化仍需在锁后核对，或在接线合同中明确由领取前的生产资格检查承担。materialization 的 `job_id` 索引未声明唯一，候选循环却以第一条匹配结果去重；如需覆盖存在多条关联的旧库，应拒绝歧义或先证明其唯一。源码 `src/host/projects/revision-store.ts:1451–1511`、`src/host/agent-driven/created-preview-worker.ts:24–28,190–195`、`src/host/materialize/materialization-store.ts:135–147`。
2. **项目轮转目前限于调用方可见的候选。** producer 与候选 ID 的过滤发生在排序之前。created task 服务 A、materialize 服务 B 时，任一轮询方先到都可领取自己的候选，全局较久未服务的 B 无法迫使先到的 A 让槽。当前证据覆盖未过滤的一组标准候选及主进程重开占用。并且轮转基于 `MAX(created_at)`，同毫秒用项目 ID 打平，遇到锁等待前取时或时钟回拨时，时间戳不等同提交次序。已有 `job_event.event_id` 是同库持久插入顺序，可作为最近领取依据。接线验收需覆盖两个 producer 各有排队、抢先轮询以及重开后的顺序。现有实现没有交互优先级事实。源码 `src/host/projects/revision-store.ts:402–405,1505–1568,1780–1795`，测试 `tests/host/media-admission.test.ts:319–341,361–373`。
3. **统一上限有旧入口和配置边界。** created task、预览、materialize 仍用 `acquireLease`，该入口可在已满时领取另一个 Job。另有真实项目创建：`ProjectCreationStore` 自己原子预留 `snapshot_publish` Job、journal 与 bootstrap command，`ProjectCreationService` 直接取租约。A4 可计入其运行占用，但目前没有该 producer 的候选分类；不能把该 Job 指派给 created task。生产接线须明确该路径如何参与同一预算。Host 构造配置是每实例值，`request.capacity` 还可覆盖它；同库 1 与 2 同时在线时，按 2 的调用者可领第二槽。已测低配置一方不抢占现有 Job，尚无证据表明其他 Host 同步降低配置。保持同库有效配置一致，或在调用合同中约束覆盖值，再验证混用或降容。源码 `src/host/persistent-job-store.ts:121–163`、`src/host/server.ts:448–450,476,512`、`src/host/projects/project-creation-store.ts:119–127`、`src/host/projects/project-creation-service.ts:92–104`。
4. **SQLite 争用与领取回执须可区分。** 拿不到写锁时，`BEGIN IMMEDIATE` 抛出，未进入事务体。当前 Node 驱动的两连接实测对象是 `{code:"ERR_SQLITE_ERROR",errcode:5,errstr:"database is locked"}`。按 `error.code === "SQLITE_BUSY"` 匹配会漏掉。本票数值上限是可拒绝的业务结果，锁等待耗尽是可重试争用；materialize 当前若遇抛错会报告 `attention`，drain 对未 ready 的结果计失败，需要在接线时翻译为 queued/deferred 并由现有循环重试。成功拿锁时，`now` 和 expiry 已在事务前取好，锁等待会扣减领取后可用租期；较短自定义租期甚至可能成功写入已经到期的 lease，建议锁后取领取时间。另外，应用内 listener 在 COMMIT 后同步通知且可抛出，若发生这一情况调用者会以为 claim 抛错而丢失已提交的领取结果；接线时需要隔离 observer，或在调用契约处理已提交身份。源码 `src/host/projects/revision-store.ts:309,442–449,1410–1419`、`src/host/persistent-job-store.ts:148–162,392–394`、`src/host/materialize/materialize-service.ts:332–371,786–805`；锁测试 `tests/host/media-admission.test.ts:254–280`。

## 独立证据

- 集成工作树 `Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。复跑前后六份文件 SHA-256 均与实施收据第 0 节相符。共享的 RevisionStore、Job store 和 Server 文件包含并行票据字节，判断范围为 A4 落点和直接调用链。
- 运行 `pnpm exec vitest run --config vitest.config.ts tests/host/media-admission.test.ts --maxWorkers=1`，**18/18 通过，38.77 秒**。另用临时数据库的两个原生 SQLite 连接核对错误字段，测后清除临时目录。未重跑全量、类型检查、浏览器、provider 或渲染，生产源码保持只读，只写本报告。 [实施收据](A4_SHARED_MEDIA_ADMISSION_RECEIPT.md) [冻结实施票](SHARED_MEDIA_ADMISSION_IMPLEMENTATION_TICKET.md)
