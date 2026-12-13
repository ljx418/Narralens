M2.2「单一在线项目数据库」红灯已收口（只处理本票范围）。

【备份接缝盘点，票据第一步】三个候选都不可复用：job-kind-migration.ts 只做 VACUUM INTO 备份、从不打开它，没有只读验证接缝；personal-template-schema.ts 原来第 2 行 `import { DatabaseSync as BackupDatabase } from 'node:sqlite'` 是被**别名**藏起来的第二个连接（原正则规则 `/new DatabaseSync\(/` 正好漏检），不是可复用接缝，且票据禁用别名藏连；RevisionStore 只持有活动实例句柄、无备份验证接缝，且另一票正在写它的核心（共享部分禁止插改）。故按票据允许的方式收拢到**新增**模块，RevisionStore / PersistentJobStore 一行未插。

【做法】新增 src/host/projects/sealed-backup-authority.ts，作为**全仓唯一**允许打开第二连接的地方：VACUUM INTO 封存副本 + chmod 0600 + 副本字节 SHA-256；只读打开副本并置 PRAGMA query_only=ON 且断言其值为 1；路径 + dev/ino 比对，拒绝活动库本身及其硬链接；副本封存后被改动、quick_check 非 ok、损坏到 SQLite 读不了，一律按调用方自己的错误码拒绝。personal-template-schema.ts 与 research-template-schema.ts 改为经它封存/验证（personal 的别名连接与 research 的直连都删掉）。保留项逐条未变：逐字节备份摘要（回执 backup_sha256 仍等于副本文件字节摘要）、quick_check、旧 schema 校验（research 的 verifyPersonalSchema(副本)）、冻结行校验、失败原库不迁移（验证仍在 BEGIN IMMEDIATE 之前）、备份文件名格式、错误码。生产实例库仍由 RevisionStore 唯一持有活动句柄。

【架构门】第 6 条从正则改为 **AST 解析导入名**：别名（import { DatabaseSync as X }）与命名空间导入（new sqlite.DatabaseSync）都算连接，type-only 不算。允许名单是 revision-store.ts 与 sealed-backup-authority.ts 两个**具名文件**（不是宽松 allowlist），并断言权威那唯一连接实参匹配 sealed.path + readOnly:true、不得出现 livePath，权威源码内无任何 INSERT/UPDATE/DELETE/ALTER/DROP/CREATE（只封存不写）但必须有 VACUUM INTO。新增 6b（用合成源码证明别名/命名空间仍被识别、type-only 不算）、6c（两个迁移模块自身不构造任何连接，且 verifySealedBackup( 早于 BEGIN IMMEDIATE —— 这就是「失败禁止切换」的静态证据）。第 13 条作业直写按票据要求**保持红**（created-preview-worker.ts / created-task-store.ts），未改该规则、未改那两处。

【回归】新增 tests/agent-driven/integration/sealed-backup-authority.test.ts，3 个真实 SQLite 文件用例（真实随包 legacy DDL，非桩）：(1) 真实旧库 → 封存副本：恰好一个 .pre-personal-v1- 文件、回执摘要 == 副本字节摘要、副本 inode != 活动库 inode、权威回调内 PRAGMA query_only == 1 且写操作被拒、副本仍是迁移前的 schema 与行集；(2) 备份异常：副本封存后被追加字节 → 摘要不匹配 → 拒（the sealed copy changed after it was sealed）；非 SQLite 文件按其自身摘要登记 → 拒；两次拒绝后活动库仍未迁移（无 personal_template_schema_receipt、行集不变）；(3) 活动库路径本身、指向活动库的硬链接、不存在的路径，三者都被拒。非空洞性实验：临时删掉权威里的 inode 比对与摘要比对后，3 个用例有 2 个失败；恢复后 3 个全过。

【实际结果】npx tsc --noEmit → exit 0；收尾合并跑 `npx vitest run tests/architecture + sealed-backup-authority + personal-template-schema + research-template-schema + created-run-authority + research-disabled-preview` → Test Files 1 failed | 6 passed (7)，Tests 1 failed | 90 passed (91)，227.84s，唯一失败即第 13 条；定点跑 sealed-backup-authority 3/3、两个 schema 套件合计 11/11；npx tsx tools/build-native-workbench-validators.ts --check → Verified static native workbench validators for 7 unchanged contract inputs（exit 0）。

【回执】/mnt/c/workspace/videoworkline/Narralens/docs/execution/nl-011-queue-recovery/NL011_M22_SEALED_BACKUP_RECEIPT.md —— 含上一票（task_c6b1778f2aae，M2.1 依赖方向）的命令与散列、本票逐文件改动与语义保留对照、命令与 exit、磁盘 SHA256、未做项。工作树同路径有一份逐字节相同（SHA256 ff3d56f22255fcf94c3943d9f635203616acf363ba7b00944471774b42f3d8e5）。

【未做 / 声明】全仓重型测试未跑（需 MAIN 资源预约）；作业直写红灯留给另一票；本条与回执都是**实施者自述**，不是独立外审，也不构成任何阶段的全阶段 PASS。工作树里大量其它票的未提交改动未被 reset/stash/push，未改 main。
