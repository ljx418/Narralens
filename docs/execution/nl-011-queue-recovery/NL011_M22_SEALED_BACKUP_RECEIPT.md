# NL-011 M2.2 · 迁移备份只读连接 — 实施回执

- 票：`task_81c89d23f01b`（上一票：`task_c6b1778f2aae`）
- 工作树：`Narralens-agents/main-integration`，分支 `agent-driven/main-a-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`（本票未提交）
- 对应缺口：`INTEGRATION_FITNESS_GAP.md` 表格第三行「M2.2 单一在线项目数据库。research-template-schema」
- 声明：本文件是**实施者自述**，不是独立外审，也不构成任何阶段的全阶段 PASS。M2.2 的作业直写红灯（第 13 条）本票**故意保持红**，留给另一票。

---

## 0. 结论摘要

| 要求 | 落点 | 证据 |
|---|---|---|
| 先确认既有备份接缝（`job-kind-migration` / `personal-template-schema` / `RevisionStore`）能否复用 | **三者都不可复用**，理由见 §1 | `src/host/projects/job-kind-migration.ts:3`（只 import type，无只读验证）、`personal-template-schema.ts` 原第 2 行的别名、`revision-store.ts:301` |
| 收拢到明确的备份权威 | 新增 `src/host/projects/sealed-backup-authority.ts`：**全仓唯一**的第二连接持有者 | 架构规则 6/6b/6c |
| 只读连接限于封存副本 | 权威内唯一构造是 `new DatabaseSync(sealed.path,{readOnly:true})`，并置 `PRAGMA query_only=ON` 且断言其值为 1 | `sealed-backup-authority.ts:152 / 125–127` |
| 生产实例库仍是唯一活动连接 | `RevisionStore` 仍是唯一持有活动句柄的模块；权威只接收句柄参数，不创建它 | `revision-store.ts:301`（未改） |
| 逐字节备份摘要 | 封存时取副本字节的 SHA-256；回执里的 `backup_sha256` 与副本文件实测摘要相同；副本若在封存后被改动，验证直接拒绝 | `sealed-backup-authority.ts:89 / 119–121`；新回归用例 1、2 |
| `quick_check` | 权威在副本上执行 `PRAGMA quick_check`，非 `ok` 即拒绝（原因 `quick_check_failed`） | `sealed-backup-authority.ts:129–131` |
| 旧 schema 与冻结行校验 | personal：副本 `cp_a0_template_version` 行与迁移前逐字节相同；research：副本仍满足 `verifyPersonalSchema` 且行集相同 | `personal-template-schema.ts:52–53`、`research-template-schema.ts:80–81` |
| 失败 ⇒ 原库不迁移 | 验证发生在 `BEGIN IMMEDIATE` **之前**；拒绝时事务尚未开启，原库字节不变 | 架构规则 6c；新回归用例 2 |
| 不用宽松 allowlist / 别名 / 改断言藏第二连接 | 允许名单是**两个具名文件**；检测走 AST，解析导入名，别名与命名空间导入都算连接 | `tests/architecture/m2.2-fitness.test.ts` 规则 6/6b |
| 补轻量真实旧库 / 备份异常回归 | 新增 `tests/agent-driven/integration/sealed-backup-authority.test.ts`（3 个真实文件用例） | §5 |
| 保留作业直写红灯 | 第 13 条规则未改，本票后仍红（2 个文件） | §9 |

---

## 1. 备份接缝盘点（票据要求的第一步）

逐个查了任务书点名的三个候选，结论是**没有可复用的接缝**，因此按票据允许的方式收拢到一个新的、被允许的数据库所有者模块（`src/host/projects/`），并通过既有项目迁移模块接线；`RevisionStore` / `PersistentJobStore` 的共享部分**一行未插**。

| 候选 | 实际形状 | 为什么不可复用 |
|---|---|---|
| `src/host/projects/job-kind-migration.ts` | 第 3 行 `import type { DatabaseSync, SQLInputValue } from 'node:sqlite'`（只类型）；`migrateJobKind` 做 `VACUUM INTO` 备份 `${databasePath}.pre-job-kind-v2.bak` 后**再也不打开它** | 它只有「备份」，没有「只读验证」这一步，没有可复用的只读接缝；且它的备份名与本次语义不同 |
| `src/host/agent-driven/personal-template-schema.ts`（改前） | 第 1–2 行同时有 `import type { DatabaseSync }` 与 **`import { DatabaseSync as BackupDatabase }`**（值别名），第 50 行 `new BackupDatabase(backup,{readOnly:true})` | 这不是「可复用的接缝」，而是**被别名藏起来的第二个连接**。票据明令不得用别名把真连接藏掉。原静态规则用 `/new DatabaseSync\(/` 匹配，正好漏掉它 |
| `src/host/projects/revision-store.ts` | 第 301 行 `this.#db = new DatabaseSync(path)`，唯一持有活动实例句柄 | 它是活动句柄的持有者，没有备份验证接缝；且**另一票正在写它的核心**（本票期间该文件 mtime 18:07 仍在变动），票据禁止在共享部分插改 |

因此新建 `sealed-backup-authority.ts`：它**不创建活动句柄**，只接收调用方传入的句柄用于 `VACUUM INTO`，并且只以 `readOnly` 打开**自己封存的副本**。

---

## 2. 改动（逐文件）

### 2.1 新增 `src/host/projects/sealed-backup-authority.ts`（SHA256 `9c60abb5…`）

四条规定写在文件头注释里，并由代码与架构门共同固定：

1. **副本由 SQLite 自己封存**：`VACUUM INTO`（第 88 行），不手工拼装；封存后 `chmod 0600`（第 89 行）。
2. **只读打开**：`new DatabaseSync(sealed.path,{readOnly:true})`（第 152 行），并 `PRAGMA query_only=ON` 后断言 `PRAGMA query_only` 为 1（第 125–127 行）。副本因此**连写都做不了**。
3. **副本不是活动库**：路径比较 + `dev/ino` 比较（第 60–70 行 `namesTheSameFile`）。活动路径本身、以及指向活动库的硬链接，都被拒绝（第 116–118 行）。
4. **失败即不切换**：验证函数只读副本、只读活动库路径，**不写活动库**；调用方在开启事务之前调用它，拒绝时原库字节不变。

另外两处硬门：

- 副本在封存后被改动（字节摘要不再等于封存时记录的摘要）→ 拒绝，原因 `the sealed copy changed after it was sealed`（第 119–121 行）。
- 副本损坏到 SQLite 读不了 → 也归一为调用方自己的拒绝身份，原因 `the sealed copy cannot be read` / `the sealed copy cannot be opened`（第 132–137、150–156 行），调用方不会看到裸的 SQLite 异常。

错误身份 `SealedBackupUnverifiable` 带 `code`（调用方自己的，如 `RESEARCH_BACKUP_UNVERIFIABLE`）、`reason`、`backupPath`。**调用方的错误码没变**，只是消息从 `RESEARCH_BACKUP_UNVERIFIABLE` 变成 `RESEARCH_BACKUP_UNVERIFIABLE:<reason>`（旧码是前缀，substring 断言仍成立）。

### 2.2 `src/host/agent-driven/personal-template-schema.ts`（SHA256 `c4f4a1df…`）

改前（第 47–54 行）：

```ts
 backup=databasePath+'.pre-personal-v1-'+randomUUID()+'.sqlite';
 db.exec("VACUUM INTO '"+backup.replaceAll("'","''")+"'");chmodSync(backup,0o600);
 const checked=new BackupDatabase(backup,{readOnly:true});   // ← 别名藏起来的第二个连接
 try{if(checked.prepare('PRAGMA quick_check').get()?.quick_check!=='ok'||JSON.stringify(checked.prepare('SELECT '+COLUMNS+' FROM cp_a0_template_version ORDER BY template_id,version').all())!==before)
   throw Error('PERSONAL_SCHEMA_BACKUP_UNVERIFIABLE');}finally{checked.close();}
 backupHash=createHash('sha256').update(readFileSync(backup)).digest('hex');
```

改后（第 49–55 行）：

```ts
 // The sealed copy is the only thing that may be opened by a second connection, and it is
 // verified before the live database is touched: a refusal here leaves the live database
 // exactly as it was, because the transaction below has not been opened yet.
 const sealed=sealBackup(db,databasePath,'pre-personal-v1');
 backup=sealed.path;
 verifySealedBackup(sealed,databasePath,'PERSONAL_SCHEMA_BACKUP_UNVERIFIABLE',(copy)=>
  JSON.stringify(copy.prepare('SELECT '+COLUMNS+' FROM cp_a0_template_version ORDER BY template_id,version').all())===before);
 backupHash=sealed.sha256;
```

- 第 2 行的 `import { DatabaseSync as BackupDatabase } from 'node:sqlite'` **已删除**（这就是那个被藏起来的连接）；第 1 行的 `import type { DatabaseSync }` 保留（只类型，不构造）。
- 不再需要 `randomUUID` / `readFileSync` / `chmodSync`，相应 import 已删（`createHash` 仍被 `agentSchemaFingerprint` 等使用，保留）。
- 备份文件名格式、错误码、`quick_check`、行集比对、逐字节摘要，全部保持原样。

### 2.3 `src/host/agent-driven/research-template-schema.ts`（SHA256 `c55e4eb0…`）

改前（第 74–79 行）是未被别名、但同样绕过权威的直接连接：

```ts
 backup=path+'.pre-research-v1-'+randomUUID()+'.sqlite';db.exec("VACUUM INTO '...'");chmodSync(backup,0o600);
 const checked=new DatabaseSync(backup,{readOnly:true});
 try{if(checked.prepare('PRAGMA quick_check').get()?.quick_check!=='ok'||!verifyPersonalSchema(checked,migration,baseDDL)||JSON.stringify(...)!==before)throw Error('RESEARCH_BACKUP_UNVERIFIABLE');}finally{checked.close();}
 backupHash=hash(readFileSync(backup));
```

改后（第 77–83 行）：同形，改为 `sealBackup(db,path,'pre-research-v1')` + `verifySealedBackup(sealed,path,'RESEARCH_BACKUP_UNVERIFIABLE',copy=>verifyPersonalSchema(copy,migration,baseDDL)&&行集===before)`；`backupHash=sealed.sha256`。

- 第 1 行 `import {DatabaseSync} from 'node:sqlite'` 改为 `import type {DatabaseSync} from 'node:sqlite'`（本模块只把它当类型用，改后运行时不再引入该符号）。
- `randomUUID` / `chmodSync` / `readFileSync` 的 import 已删；`hash` 辅助函数仍被本文件其它处使用，保留。
- 旧 schema 校验（`verifyPersonalSchema(副本)`）、冻结行校验、`quick_check`、逐字节摘要、失败不迁移，全部保持。

### 2.4 `tests/architecture/m2.2-fitness.test.ts`（SHA256 `f826d964…`）

第 6 条规则从「正则扫 `/new DatabaseSync\(/`」改为 **AST 解析 + 精确允许名单**：

- 新增 `sqliteBindings(source)`：解析 `node:sqlite` 的**值导入**（`import type` 不算），别名 `import { DatabaseSync as X }` 解析成 `X`，命名空间导入 `import * as sqlite` 解析成 `sqlite.DatabaseSync`。
- 新增 `databaseConnections(source)`：对 `new` 表达式判定其被调用的标识符是否绑定到 `DatabaseSync`，返回**实参文本**。这是纯函数，因此可以用合成源码证明它能失败。
- 第 6 条规则现在的断言：
  - 全仓构造连接的文件集合 = {`revision-store.ts`（活动句柄）, `sealed-backup-authority.ts`（只读副本）}，其余为违规；
  - 活动句柄那一个构造**不是** `readOnly`；
  - 权威那一个构造实参必须匹配 `/^sealed\.path\s*,\s*\{\s*readOnly:\s*true\s*\}/`，且**不得**出现 `livePath`（即不能开活动库）；
  - 权威源码里不得出现 `INSERT|UPDATE|DELETE|ALTER|DROP|CREATE`（它只封存、不写），但必须含 `VACUUM INTO`。
- 新增第 6b 条：**合成源码**证明别名/命名空间导入仍被算作连接，type-only 导入不算。
- 新增第 6c 条：两个迁移模块**自身不构造任何连接**，都从 `../projects/sealed-backup-authority.js` 取能力，且 `verifySealedBackup(` 的位置**早于** `BEGIN IMMEDIATE`（这就是「失败禁止切换」的静态证据）。
- 第 13 条（作业直写）**未改**，仍是另一票的红灯。

### 2.5 新增 `tests/agent-driven/integration/sealed-backup-authority.test.ts`（SHA256 `8dfbe0e8…`）

见 §5。

---

## 3. 语义保留对照（逐条核对）

| 语义 | 改前 | 改后 | 是否改变 |
|---|---|---|---|
| 备份文件名 | `<path>.pre-personal-v1-<uuid>.sqlite` / `<path>.pre-research-v1-<uuid>.sqlite` | 同（`sealBackup` 用同一模板） | 否 |
| 逐字节摘要 | `sha256(readFileSync(backup))` 写入回执 | `sealed.sha256`（同一算法、同一字节） | 否 |
| `quick_check` | 副本上跑，非 `ok` 即拒绝 | 权威统一跑并拒绝 | 否（位置变了） |
| 旧 schema 校验 | research：`verifyPersonalSchema(副本)` | 同样，在权威回调里 | 否 |
| 冻结行校验 | 副本行集 JSON 与迁移前逐字节相同 | 同样 | 否 |
| 失败 ⇒ 原库不迁移 | 验证在 `BEGIN IMMEDIATE` 之前 | 同样（架构规则 6c 固定） | 否 |
| 只读连接范围 | research：直接 `new DatabaseSync(backup,{readOnly:true})`；personal：别名版 | 统一由权威开，且额外 `query_only=ON` | **收紧了** |
| 生产实例句柄 | RevisionStore 唯一 | RevisionStore 唯一（未改） | 否 |
| 错误码 | `PERSONAL_SCHEMA_BACKUP_UNVERIFIABLE` / `RESEARCH_BACKUP_UNVERIFIABLE` | 同（作为消息前缀） | 否 |
| 事务/外键语义 | `BEGIN IMMEDIATE` / `PRAGMA foreign_keys` | 未动 | 否 |

---

## 4. 架构门：红 → 绿

上一票末尾 `tests/architecture` 的失败**只有两条**，都在 `m2.2-fitness.test.ts`：第 13 条（作业直写）与第 6 条（第二连接）。

本票后：

- 第 6 条 → **绿**（并被改写成别名感知、具名允许、两端证明）。
- 第 13 条 → **仍红**（`src/host/agent-driven/created-preview-worker.ts`、`src/host/agent-driven/created-task-store.ts`），按票据要求**留给另一票**，本票未改这两处，也未放宽规则。

---

## 5. 新增回归（真实旧库 / 备份异常）

`tests/agent-driven/integration/sealed-backup-authority.test.ts`，3 个用例，全部用**真实 SQLite 文件**与**真实随包 DDL**（`applyAgentSchema`），无桩：

1. **真实旧库 → 封存副本**：在临时目录建真实 host 库（legacy schema + legacy `cp_a0_template_version` 行），跑真实 `enablePersonalTemplateSchema(db, path)`，然后断言：
   - 目录里恰好一个 `.pre-personal-v1-` 文件；
   - 回执 `backup_sha256` == 该副本文件**字节**的 SHA-256；
   - 副本 inode **不等于**活动库 inode（确证是副本，不是活动库）；
   - 在权威的回调里读到 `PRAGMA query_only` == **1**，写操作被拒（`CREATE TABLE` 抛错），副本里仍是**迁移前**的行集与**迁移前**的 schema（无 `personal_template_schema_receipt`）。
2. **备份异常 → 原库不迁移**：封存后往副本尾部追加字节 → 摘要不再匹配 → 拒绝，原因 `the sealed copy changed after it was sealed`；再把一个非 SQLite 文件按其自身摘要登记 → SQLite 读不了 → 拒绝（`the sealed copy cannot be …`）。两次拒绝之后，活动库仍然**没有**迁移（`personal_template_schema_receipt` 不存在、行集不变）。
3. **活动库及其硬链接被拒**：把活动库路径本身（摘要匹配）登记为「副本」→ 拒绝（`is the live database`）；把活动库的**硬链接**登记为「副本」（路径不同、inode 相同）→ 同样拒绝；登记一个不存在的路径 → 拒绝（`missing`）。

### 非空洞性实验（证明这些断言能失败）

临时把权威里的两道门（`namesTheSameFile` 与摘要比对）删掉后重跑：

```
Tests  2 failed | 1 passed (3)
```

失败的是用例 2 与用例 3 —— 说明「活动库/硬链接被拒」和「封存后被改动被拒」这两条断言**确实由那两道门支撑**，不是恒真。随后从备份恢复原文件，重跑 `3 passed (3)`。

---

## 6. 实际命令与结果（本票）

| 命令 | 结果 | exit |
|---|---|---|
| `npx tsc --noEmit -p tsconfig.json` | 通过（中途我自己引入过 1 处 `node.arguments` 可能未定义的 TS18048，已改为 `(node.arguments ?? [])`；修正后通过） | 0 |
| `npx vitest run tests/architecture/m2.2-fitness.test.ts` | `Tests 1 failed \| 19 passed (20)`；唯一失败 = 第 13 条（作业直写，故意留红） | — |
| `npx vitest run tests/agent-driven/integration/sealed-backup-authority.test.ts` | `Tests 3 passed (3)` | — |
| `npx vitest run tests/agent-driven/integration/sealed-backup-authority.test.ts tests/agent-driven/integration/personal-template-schema.test.ts tests/agent-driven/integration/research-template-schema.test.ts` | `Tests 11 passed (11)` | — |
| `npx vitest run tests/architecture tests/agent-driven/integration/created-run-authority.test.ts tests/agent-driven/integration/research-disabled-preview.test.ts` | `Tests 1 failed \| 79 passed (80)`；唯一失败 = 第 13 条 | — |
| 收尾合并跑：`npx vitest run tests/architecture tests/agent-driven/integration/sealed-backup-authority.test.ts tests/agent-driven/integration/personal-template-schema.test.ts tests/agent-driven/integration/research-template-schema.test.ts tests/agent-driven/integration/created-run-authority.test.ts tests/agent-driven/integration/research-disabled-preview.test.ts` | `Test Files 1 failed \| 6 passed (7)`，`Tests 1 failed \| 90 passed (91)`，227.84s；唯一失败 = 第 13 条（作业直写，故意留红） | — |
| `npx tsx tools/build-native-workbench-validators.ts --check` | `Verified static native workbench validators for 7 unchanged contract inputs`（本票未改那 7 个合同输入之一） | 0 |
| 非空洞性实验（临时删两道门 → 恢复） | 删门后 `2 failed \| 1 passed`；恢复后 `3 passed` | — |

既有 schema 迁移回归（`personal-template-schema.test.ts` 3 条、`research-template-schema.test.ts` 5 条）**未改断言**，全部原样通过；它们本来就断言了 `.pre-*-v1-` 文件数、回执摘要 == 副本字节摘要、旧行/祖先回执不变、`COPY_MISMATCH` 回滚、外键恢复。

---

## 7. 散列（SHA256，磁盘实测）

本票：

```
9c60abb5568db7a92d104160cd21a85fb7a119c8c18ed560ada8fd923c38808b  src/host/projects/sealed-backup-authority.ts
c4f4a1dff223f38f5fa14508455227559223f0bd2d340e30045cd51fbf976951  src/host/agent-driven/personal-template-schema.ts
c55e4eb038afd493a94aae602433e98b4797c169c9a8c2b4f692e8ab445b497c  src/host/agent-driven/research-template-schema.ts
f826d96441cea63af121229b5f95a5bec985c88c525500820cc03fdf1126e420  tests/architecture/m2.2-fitness.test.ts
8dfbe0e8ed4b61829fd9f1d6a285ed68f9f7fde261545d772f5e559b0b657fc7  tests/agent-driven/integration/sealed-backup-authority.test.ts
```

上一票（`task_c6b1778f2aae`，M2.1 依赖方向）：

```
33dea89e61625f021a019202c1632c979760a6bf74ecfbb76c016cd7e81ad17c  src/contracts/workflow-route-contract.ts
72b5e4bb8861e7b566c0ebd7a00341ce30f2644eae81534d6ed1d31b8afdd421  src/contracts/native-workbench-validator-inputs.json
834b06dd83b87b7628d3b5fc0d29c2fef3880e0616c6f4fac6c7ffbd9af3b00d  src/host/creative/workflow-template-store.ts
a12850ee9c3afff203106d98c69d9e3983eb8d0d4f364a6746179dab9c19078d  src/host/creative/workflow-route-binding.ts
e86cff3343f79edc595fde5d05b2953083e3d1eb535568bf3ef11840f76eac68  src/host/creative/workflow-template-graph.ts
ef9ce294502bf758da001538e8c90a7e7795d82f8aa25289c850a301d7c9c3dd  src/host/creative/workflow-route-storyboard.ts
01b7c09e964d8d0491237699274205debb8b8a14286bca2464bd58d2805791b5  src/app/agent-workbench-client.ts
df29d8eddc36c210e0e7014fc429c42fb0686090a362a83e57587df67c8848e4  src/app/observation/WorkflowRoutePanel.tsx
```

`src/contracts/native-workbench-validators.mjs` 重生成后**逐字节未变**（只有 inputs.json 里那一行哈希变）。

---

## 8. 上一票记录（M2.1 依赖方向，task_c6b1778f2aae）

工作流对外 DTO 的唯一定义迁到 `src/contracts/workflow-route-contract.ts`；Host 侧四个模块只做**类型再导出**，App 侧 `agent-workbench-client.ts` 与 `observation/WorkflowRoutePanel.tsx` 改为从 contracts 取类型。工作流验证、网络字段、历史版本读回均未动。

实际命令与结果：

| 命令 | 结果 |
|---|---|
| `npx vitest run --config vitest.config.ts tests/architecture/m2.1-fitness.test.ts` | 22/22 通过（在本票的架构复跑中同样全绿） |
| `npx vitest run --config vitest.config.ts tests/architecture tests/wave2/w2-route-fitness.test.ts` | 收口后 `Tests 2 failed \| 46 passed (48)`；两条失败**均在** `m2.2-fitness.test.ts`：第 13 条与第 6 条（第 6 条即本票关闭的那条） |
| `npx vitest run --config vitest.config.ts tests/agent-driven/product/workflow-template-store.test.ts … mcp-registry.test.ts`（8 个工作流套件） | `Tests 116 passed (116)`（改前一轮曾 `1 failed \| 115 passed`，失败为 `workflow-route-active-version` 的偶发 503 `CAPABILITY_UNAVAILABLE`；单独复跑通过，恢复改动后同批再跑 116/116；用 `ts.transpileModule` 对 7 个被改文件做改前/改后转译并 `diff -r`，结果 `EMITTED_JS_IDENTICAL`，证明该改动是纯类型、无法造成该抖动） |
| `npx vitest run --config vitest.config.ts tests/agent-driven/integration/agent-http-router.test.ts tests/agent-driven/bridge/mcp-stdio-client.test.ts tests/agent-driven/integration/host-application.test.ts` | `Tests 16 passed (16)` |
| `npx tsx tools/build-native-workbench-validators.ts --check` | 通过（改完合同文件后须重生成 inputs.json，否则报 `STALE_NATIVE_WORKBENCH_VALIDATOR`） |
| `npx tsc --noEmit` | 上一票末尾曾报 `tests/host/media-admission.test.ts` 的 `JobResponse`/`claimMedia` 类型错误，定位为**另一票并发改作业代码**所致（该文件当时 mtime 18:05 在变），非上一票改动；本票重跑 `tsc --noEmit` 已 **exit 0** |

---

## 9. 未做 / 仍红 / 限制

- **第 13 条（作业直写）仍红**，位于 `src/host/agent-driven/created-preview-worker.ts`、`src/host/agent-driven/created-task-store.ts`。按票据要求保留给另一票；本票未改这两处，也未放宽该规则。
- **未跑全仓测试**（重型任务需 MAIN 资源预约）。只跑了上表列出的定点套件。
- **未做独立外审**，本文件是实施者自述；不构成阶段 PASS。
- `RevisionStore` 与 `PersistentJobStore` 的共享部分**一行未插**（另一票正在写其核心）；本票只**新增**一个模块并让两个迁移模块从它取能力。
- `migratePersonalSchema` / `migrateResearchSchema` 在 `:memory:` 下不封存副本（与改前一致）。
- 本票未触碰 `creative-service`、`creation-application`、`DeliveryCard`、作业状态机与数据库 schema 本身；`agent-schema.ts` 的既有未提交改动**不是本票的**。
- 相邻但**故意未动**的一处：`src/host/agent-driven/personal-capabilities.ts` 第 25 行的能力指纹来源清单里列有 `research-template-schema.ts` 与 `personal-template-schema.ts`。本票改了这两个文件，因此 `implementation_digest` 会随之变化（它是运行时按文件字节算的，仓库里没有任何测试或合同固定它的取值——已 grep 确认）。新增的 `sealed-backup-authority.ts` **没有**被加进那份清单：那是「个人能力实现来源」的范围问题，不属于本票的备份连接职责，若需要由持有该清单的票决定。
- 工作树里存在大量其它票的未提交改动，本票**未** reset/stash/push，也未改 `main`。
