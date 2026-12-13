# NL-011 共享媒体准入实施票

## 冻结的权威入口

以 Host 实例库为调度边界。复用 PersistentJobStore 获取现有 Job 租约的入口，容量、候选顺序、领取 CAS 和 running 事件在同一个 RevisionStore.atomic 内完成。入门拒绝保留 queued，由已有 worker 调度循环重新尝试。保留原有按 kind 的恢复与结算。沿用当前生产入口，三个消费者（created task、created preview、materialize）都要纳入。不同 Host 实例库的跨库容量协调仍需独立证据。

- 资源类首期包含 created-task render、created-preview render、materialize，以及按媒体资源保守计入的 snapshot_publish。用现有 Job kind 加既有 producer 输入表关联识别，不由调用方自报。Proposal provider 单独按现有权威运行。
- 容量从现有持久 lease 事实推导。running 或持有租约的 cancel_requested 在 producer 完成或按现有规则恢复前，保守计入占用。无租约的取消排队作业不可领取。重启用持久事实恢复，既有运行不因降低预算抢占。默认容量 1。先用带注入的现有 Host 配置验证容量边界，运行中可配置及界面理由在接线阶段验证。
- 候选从 Job 和已提交的 producer 输入共同校验。只允许已知生产者可消费的 queued 行参与，老孤儿由各 producer 的既有路径标明原因和处置。由现有持久入队时刻与 Job ID 排同项目次序，由持久领取事件确定项目轮转。没有可信优先级事实且无法证明优先级安全时，先实现标准队列，不宣称交互优先级已支持。
- A4 先交付 Job 权威内实现和真实 SQLite 跨生产者聚焦测试。需要调用方或表接线的改动写入后续交付项。B2 专用取消修复尚未释放 CreatedTaskStore、CreatedPreviewWorker、UI 与路由，A4 不改这些文件，也不动 materialize-service。无独立容量表、Job 表或第二调度循环，无重渲染。

## A4 实测门槛

同库两连接在容量 1 下竞争，正向证明一方实际取得 Job 与 running 事件，另一方仍 queued 且无 running 事件。测试优先覆盖跨生产者、两个项目各有排队、结算促进下一项目、减小容量、重开以及取消不可领取。对 preview render 同名 kind 使用真实 producer 关联或明确覆盖它。若既有事件和生产者输入无法安全判定某一合同，先报精确差异与修正方案。所有真实运行证据仍在统一接线后获取，A4 可独立复审。
