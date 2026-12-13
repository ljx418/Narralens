# NL-011 A9S 独立复核

2026-12-09。**冷启动接缝暂缓签收。** 两项实际通过的行为是 WAL 争用有界且保留原错误，以及常规共闸下相同预算共同启动、不同预算由唯一持久化行裁决。强制覆盖另一条仍可达的调度顺序后，同配置的一端仍因重复列而退出。无效启动参数也会留下刚打开的连接。

复核对象为 `Narralens-agents/main-integration` 工作树，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。A9S 回执所列五项 SHA-256 均一致。实际跑在 WSL Node v22.22.1，未改生产代码。

## 签收前需修复

1. **P1 · 双进程可同时读到待补的列。** `revision-store.ts:432–446` 在读取 `PRAGMA table_info` 后，分别执行 `ALTER TABLE`。全新库的初始 `CREATE TABLE project_state` 也缺少 `attention_reason` 和 `control_revision`。独立探针启动两个真实 Node 子进程，声明均为 2。先让双方执行真正的 SQLite `PRAGMA table_info(project_state)`，再通过共闸让两边继续。双方返回的旧列清单一致。结果一边成功，另一边在 `revision-store.ts:442` 抛出 `ERR_SQLITE_ERROR / duplicate column name: attention_reason`。探针只控制调度，两个 SQLite 连接均读取及修改真实库，未替换 SQLite 返回值。建议在同一个 `BEGIN IMMEDIATE` 内完成列检查和补列。`migration-store.ts:178` 有相同模式，应核对其旧库入口。旧 `job` 表大版本升级见 `job-kind-migration.ts:97–117`，也需查其并发发现、备份和提交边界。
2. **P2 · 无效声明在连接清理范围之外。** `revision-store.ts:345–364` 先打开 `DatabaseSync`，随后才调用 `mediaCapacityDeclaration`，此时尚未进入失败清理的 `try`。独立单次调用 `new RevisionStore(不存在的文件, { mediaCapacity: 0 })` 得到预期的 `RangeError / MEDIA_CAPACITY_INVALID:0`。该调用创建了数据库文件，按目标路径检查 `/proc/self/fd` 从 0 增至 1。已测 DDL 失败的连接释放通过。把纯输入校验移至开库前可以同时避免落盘和句柄遗留。两项缺口均早于 A9S，仍影响本轮启动合同。

## 已验证的范围

- 原独审方法复跑。两个子进程加载真实 `RevisionStore` 并分别回报 ready，父进程才发布共同的未来启动时间。新库 2/2 双成功且仅有一个预算行。另一个新库 1/2 由 2 获胜且保持一个预算行，另一端收到 `HOST_MEDIA_CAPACITY_MISMATCH:declared=1:persisted=2:source=option`。两组库均开启 WAL。
- WAL 持续忙使用独立进程持有 DELETE 日志库的未提交写事务，真实失败发生于 `PRAGMA journal_mode=WAL`，在 954 ms 后保留 SQLite errcode 5 和 `database is locked`。被拒进程指向该库的活跃文件描述符始终为 0。释放后新进程可达 WAL、busy timeout 5000 ms 和外键开关 1，历史数据 `id=42` 保留。实现的显式重试上限为 20 次，至多追加 19 个 50 ms 等待。954 ms 是本机这个锁形态的实测。实际端到端时长还包括 SQLite 各调用的等待，5 秒是每连接 busy handler 的配置。
- 独立运行 `nl-011-a9-startup-lock-seam.test.ts` 与 `nl-011-a7-capacity-authority.test.ts`，两文件 14/14，退出 0。包含 `MigrationStore` 早期 DDL 异常原样传播并释放、非 busy 首次抛出、busy 退出与恢复、旧预算冷接和历史任务/事件保留。初始化的首批 SQLite 语句已在正确顺序启用配置，正常路径和 WAL 耗尽路径都有实证。

实施回执的全树类型检查仍受并行 Cover 改动影响。该命令本轮未复跑。既有用例覆盖旧库预算接续，旧表升级的双进程原子性和 NL-011 整体队列验收仍待验证。未运行媒体、浏览器或跨库资源作业。
