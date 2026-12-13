# NL-011 M2.2 迁移备份权威独立复审

**2026-12-08 · 现行受控目录下，两条迁移和连接职责通过定点复核；“摘要与 SQLite 打开的同一文件”在路径变化时仍缺强绑定。** 第 6、6b、6c 条通过，第 13 条仍正确拦截两处生产 Job 状态直写。此次结论限于迁移备份，M2.2 合并门仍红。

## 生产路径和回执

- **真实旧库与只读副本。** Host 从既有 `RevisionStore` 传入实例连接和其 `databasePath`。两个调用都在实例同目录以不同迁移标签和随机文件名执行 `VACUUM INTO`，再记副本字节的 SHA-256。候选路径与活动路径同名或 `dev/ino` 同一时拒绝。唯一附加的文件数据库构造在备份权威，以 `readOnly: true` 打开候选，设置并检查 `query_only`，执行 `quick_check`，在 `finally` 关闭。现有用例使用随包旧 DDL、真实本地 SQLite 文件与旧模板行，验证相异 inode、活动路径及硬链接拒绝、损坏和摘要失配拒绝及独立的只读句柄。定位 `src/host/agent-driven/creation-application.ts:219–220`、`src/host/projects/sealed-backup-authority.ts:60–90,107–155`、`tests/agent-driven/integration/sealed-backup-authority.test.ts:31–132`。
- **Personal。** 生产迁移在副本打开前确认活动库旧 schema/基线回执；在副本验证期间对照冻结模板行。切换事务在成功验证之后启动，重新检测活动库基线，复制并核对行、外键和目标 schema，再写入原形状 personal 回执，包含本次副本路径与摘要。真实旧库测试核对摘要和旧行；原迁移套件保留故障回滚与外键恢复断言。定位 `src/host/agent-driven/personal-template-schema.ts:39–79`、`tests/agent-driven/integration/personal-template-schema.test.ts:14–52`。
- **Research。** 生产迁移在副本内验证 personal schema 和冻结模板行。持写锁后重新检查 personal 祖先回执和活动库指纹，成功才切换并提交原形状 research 回执，包含祖先摘要和本次副本路径、摘要。真实文件用例确认旧行和 base/personal 回执保持、research 的字节摘要匹配、重开及重复启用不生成第二份 research 备份。两条迁移原来的内存分支仍跳过文件封存。定位 `src/host/agent-driven/research-template-schema.ts:68–100`、`tests/agent-driven/integration/research-template-schema.test.ts:11–40`。
- **拒绝发生在各自切换前。** 当前生产连线先核副本再开对应迁移事务。异常用例直接调用备份权威并查验旧库仍未迁移，覆盖权威拒绝；它未向生产 `enablePersonalTemplateSchema` / `enableResearchTemplateSchema` 注入封存失败。现有事务内 `afterCopy` 回滚用例覆盖另一阶段。首次启用 research 可先成功提交 personal，再进入自身迁移；若 research 封存失败，预期保留已提交的 personal。上述证据限定为旧库状态、旧行和迁移回执，并无整库进程崩溃恢复或断电实验。定位 `src/host/agent-driven/agent-schema.ts:64–74`、`tests/agent-driven/integration/sealed-backup-authority.test.ts:73–103`。

## 文件身份与架构门

- **文件身份为登记路径加分步检查。** 封存后读文件算摘要；验证时以 `stat` 比较路径、以 `readFileSync` 核验摘要，接着由 SQLite 按同一字符串另行打开。正常受控目录中这两次打开指向刚生成的副本；当前实现没有把文件身份固定到 SQLite 实际打开的那个对象，验证后也不复验文件身份与字节。检查和打开之间若发生本地维护换档，或活动路径变得无法读取，不能从现有检查推出同 inode/同摘要，其中 `namesTheSameFile` 将 `stat` 错误折为“不同”。若需要把路径变化故障纳入验收，须在权威处锁定或核实实际打开文件的身份，并在无法证明时拒绝；至少保留一个无害文件身份变化的回归。当前没有正常生产调用用错副本的证据。定位 `src/host/projects/sealed-backup-authority.ts:60–67,88–90,113–137,150–155`。
- **第 6 条改动聚焦直接构造。** 当前 AST 对 `node:sqlite` 的普通导入、具名别名和命名空间属性构造计数，对 type-only 不计数，允许的构造位置为两个精确文件。现场源文件只有两处此类构造。Research 为验证祖先还通过同一权威临时创建一个 `RevisionStore()`，其默认是 `:memory:`，只装可信 DDL 并关闭，与在线项目文件分离。门基于构造语法和当前源码，不能单独证明所有运行时连接的目标；第 6c 只断言调用文本的先后，实际错误控制流由生产代码和回归共同核对。定位 `tests/architecture/m2.2-fitness.test.ts:47–91,259–322`、`src/host/agent-driven/research-template-schema.ts:27–38`、`src/host/projects/revision-store.ts:293–309`。
- **第 13 条保留独立失败。** 与 HEAD 的 AST 文件 diff 只有扫描辅助函数和第 6 条范围，没有修改第 13 条。复跑唯一失败是 `every job state write goes through the store that owns the transition table`，输出 `created-preview-worker.ts` 与 `created-task-store.ts`，源码仍有相关 `UPDATE job SET state`。定位 `tests/architecture/m2.2-fitness.test.ts:206–219`、`src/host/agent-driven/created-preview-worker.ts:65,136`、`src/host/agent-driven/created-task-store.ts:258,309`。

## 独立证据

- 工作树 `Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。两个迁移、备份权威和备份测试的 SHA-256 与实施收据相符。架构测试实读为 `eafc1b8a3b52bb9b414d16aa8e589e8bbab049456a5f2fa8ddcffc52c86b04d5`，收据为 `f826d96441cea63af121229b5f95a5bec985c88c525500820cc03fdf1126e420`，也不是 LF/CRLF 归一化造成。复审结论针对实际测试版本。 [实施收据](NL011_M22_SEALED_BACKUP_RECEIPT.md)
- 执行 `pnpm exec vitest run tests/agent-driven/integration/sealed-backup-authority.test.ts tests/agent-driven/integration/personal-template-schema.test.ts tests/agent-driven/integration/research-template-schema.test.ts tests/architecture/m2.2-fitness.test.ts --maxWorkers=1`，**30 通过、1 失败，32.66 秒**。其中迁移和备份 **11/11**，架构 **19/20**，唯一失败为第 13 条。未改生产，未模拟非受控访问，未跑全量、provider 或渲染。仅写本报告。
