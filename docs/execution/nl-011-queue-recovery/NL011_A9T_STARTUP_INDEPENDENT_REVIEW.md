# NL-011 A9T 启动事务独立复核

2026-12-09。**签收 A9S 的 P1 和 P2 定点修复。** 已证明全新库和只缺增量列的旧库可由两个真实 Node 进程同库启动，同配置两端成功，异配置由单条预算记录裁决。旧版 `job` 表仍待升级的双进程首启留有独立风险。NL-011 整体队列和 A10 实际恢复仍待确认。

复核对象为 `Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841` 的当前工作树。独立核对回执所列 7 项 SHA-256，全部匹配。生产源码只读，所有写入在既有测试的临时库内。

## 已关闭的原复核项

| 项 | 独立核查 |
|---|---|
| P1 启动重入时重复增列 | `revision-store.ts:387–520` 将 `MigrationStore` 建表、`PRAGMA table_info` 和后续 `ALTER` 按同一个启动写锁提交。全新 `project_state` 已直接含 `attention_reason`/`control_revision`。双进程夹具共闸，SQLite 真实写入。相同配置两端成功，旧库三个目标列各一次，异配置只拒一端且报 `HOST_MEDIA_CAPACITY_MISMATCH`。 |
| P2 不合法配置打开文件和遗留连接 | `revision-store.ts:351–353` 先做 `mediaCapacityDeclaration` 和纯 profile 读取，再创建 SQLite 连接。明确测了 0、-1 和 1.5，得到原错误且文件未创建，描述符计数无变化。 |
| schema 失败原错误、回滚与重开 | 既有测试用 SQLite 不区分标识符大小写的同名列在 DDL 事务中触发真实 `duplicate column name`。原错误可见，表和列清单回到调用前，描述符释放。去除该夹具注入的同名冲突后重开成功。回滚范围是 schema 事务内的变更，连接开库和 WAL 在事务之前，预算判定、v1 表迁移在 schema 提交之后。 |

`sqlite-startup-seam.ts:119–128` 由 `BEGIN IMMEDIATE`、执行、`COMMIT` 构成，失败回滚并重抛。`MigrationStore` 构造只执行 DDL。`migrateJobKind` 在该事务返回后调用，预算初始化的 `atomic()` 也在后面。核实该路径没有事务嵌套。独立复跑 A9T、A9S、容量权威三个文件共 **19/19，退出 0**。A9T 的 5 项覆盖上述界面，A9S 的 4 项包含真实早期 DDL 错误和连接释放，容量权威 10 项包含旧任务和事件保留。

原负控的两份封存源码与 A9S 冻结 SHA-256 一致，日志中真实 5/5 红。失败形态逐项对应本轮用例，包含 `attention_reason` 重复列、预算冲突被早期 DDL 掩盖、无效参数落盘及 schema 残留。独立核对了封存文件、日志和夹具实际共闸分支，本轮沿用此负控记录，未在实施树置换源码再执行负控。

## 旧库合同的范围

- **经典 `job.kind` v1 双启动升级仍待修。** 现有 A9T 旧库夹具仅构造缺列的 `project_state`/`edit_journal`。后续 `job` 表走 v2 DDL。源码中，真正存在 v1 `job` 的库仍进入 `job-kind-migration.ts:97–117`，在写事务前读取迁移状态、按固定路径操作 `VACUUM INTO` 备份，再于 `:200–249` 开独立替换事务。两个进程均可在迁移记录出现前认定需要升级，后来的事务不会重新核定该决定。先前同路径备份也可能被误当作残留文件处理。该结论来自代码路径，未扩充实测。如果出门文字承诺所有历史版本可并发首启，这是缺项。如果仅签收新库、已迁到 v2 的数据库和增量列补齐，可将经典升级独立处理。现有串行首升再启第二进程可控制该特定竞态。
- **`MigrationStore.setTargetSnapshot` 仍在业务路径无条件加同一列。** `migration-store.ts:175–182` 对每次非空 `totalFrames` 执行 `ALTER TABLE`。先前已存在 `target_total_frames` 时，重复业务调用即可重复增列。`server.ts:792` 在 Host 启动时调用 `migrations.recover()`，`migration-service.ts:446–466` 会执行符合条件的未终态任务，因而启动后的 `validated` 恢复可达该路径，并由恢复循环捕获错误、保留待恢复状态。它独立于 A9T 的 Store 构造与容量合同。如果 A10 要求包含中断的工程迁移恢复，需要为这条业务链另设用例与修复。

本轮只复跑了三个小套件。未执行媒体、浏览器、跨库资源、全树类型检查与完整队列验证。实施回执中首轮聚焦批次的负载超时及并行 Cover 类型错误仍保留为历史证据。
