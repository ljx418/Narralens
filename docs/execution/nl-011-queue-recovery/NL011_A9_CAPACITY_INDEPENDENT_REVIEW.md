# NL-011 A9 共享预算启动修复独立复核

2026-12-09。**签收 A8 两项定点修复。真正同时打开空库的 Host 启动仍有前置 SQLite 锁竞争，完整并发启动承诺暂不能签收。** 本轮只审核容量切片。实施工作树为 `Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`，A9 回执所列 9 项 SHA-256 均一致。

## 两项定点复验

1. **旧库初始化时，写锁内现在按获胜行裁决。** 独立复跑 A8 原最小诊断。临时库保留预算 2 的 `running` 事件并去掉预算行。声明 3 的连接先看到无行，开写事务之前让独立连接以 2 写入。声明 3 现返回 `HOST_MEDIA_CAPACITY_MISMATCH:declared=3:persisted=2:source=option`，获胜与无声明连接均读到 2。现有夹具还覆盖声明 3 真正先获得写锁并由历史预算降至 2，随后声明 2 接库。沿源码，`BEGIN IMMEDIATE` 内读到有行就依当前值比较，只有实际首次写入才用历史最低预算。旧事件和 Job 保留，历史预算不会继续压低后续领取。见 `revision-store.ts:585–591、1677–1713`。
2. **注入已经打开的 Store 时，Host 用当前 SQLite 行校验。** 同库两连接从 2 打开，A 调成 1，B 的缓存 getter 仍返回 2。用 B 构造真实 `NarralensHost`，显式 1 成功，显式 2 返回 `HOST_MEDIA_CAPACITY_MISMATCH:declared=2:persisted=1:source=option`，无声明成功。原运行 Job 的完整记录与调额前相同。本轮也复跑了保留 `running`、原租约 attempt 和单个事件的现有测试。构造校验只读行，正常 `start-runtime.ts:45` 用路径建立 Store 时仍执行原 option/env/无声明规则。缓存 getter 留给已知是快照的调用，生产领取在其写事务中从表读预算和占用。见 `server.ts:441–458`、`revision-store.ts:509、531–570、1551–1561`。

## 真实同时冷启动的前置缺口

独立启动两个 Node 子进程，两边先加载实际 `RevisionStore` 并回报 ready，再按同一个未来时间对同一全新 SQLite 文件调用构造器。六个新库中有三个用声明 2/2，三个用 1/2。**6/6 都有一边成功、另一边返回 `ERR_SQLITE_ERROR: database is locked`。** 追加一次同声明运行采栈，失败来自 `MigrationStore` 构造时的 `CREATE TABLE IF NOT EXISTS`，经 `RevisionStore` 构造进入，此时尚未配置 busy timeout 或进入预算判定。此复验中的同步方式只协调启动时刻，不替换生产代码或 SQLite 调用。

- 同声明一侧暂时不可启动，混配一侧收到通用锁错误。这没有产生双行或超额领取。当前工作树与基线 HEAD 都是先构造 `MigrationStore` 再设置 `busy_timeout`，`migration-store.ts` 与 HEAD 无差异，所以该缺口早于 A9。见 `migration-store.ts:70–86`、`revision-store.ts:344–357`。
- 已有 fresh 测试在 spawn 后立即由父进程打开库，并未等子进程加载完毕或同步两边开库。该绿灯仍可证明先启动、后接库的结果。若发布判据要求同库同步冷启，需要在受竞争的启动步骤前处理可重试锁冲突，并用子进程 ready 共闸守住相同声明及相异声明两个结果。当前保全两项 A9 修复与原历史等候证据，不把预算行正确性等同于完整启动可用性。

## 运行与边界

独立复跑 `nl-011-a7-capacity-authority.test.ts`（10/10）和 `shared-media-admission-host.test.ts`（1/1），退出 0。另独立重跑两条原反例，均退出 0。额外六组同步冷启动的合同断言退出 1，追加栈复现输出保留在本报告。实施方的 113 项聚焦、129 项回归、类型检查及中途 2 项负载相关超时记录均经哈希核对，本轮未复跑整批。生产源码无修改，所有写入在临时夹具库。未运行真实媒体、浏览器、跨库资源或 M2.2 第 13 项，未签 NL-011 整体阶段。
