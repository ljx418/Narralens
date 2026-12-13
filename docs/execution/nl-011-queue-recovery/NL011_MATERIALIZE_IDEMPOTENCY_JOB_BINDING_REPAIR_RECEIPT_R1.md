# NL-011 同键并发物化的 Job 绑定窄修复票 R1 · 回执

- 票：`NL-011 同键并发物化的 Job 绑定窄修复票 R1`
- 角色：实现者（Claude Code，同 lane 单 writer）
- 基线工作树：`/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`，分支 `agent-driven/main-a-integration`
- 集成 HEAD（本次未提交、未推送、未改分支）：`fe665c32c491d2acc526fa4f05d334e58e436841`
- 相关准备报告（只读）：`docs/execution/nl-014-consolidated-acceptance/NL011_H5_CONSOLIDATED_ACCEPTANCE_PREP_R1.md`
  SHA-256 `a2478a9c223289932a46c9a27c3d759f68749036e38da3c4ae32afe80fb5bf32`（与票面一致，已核对）
- 状态：**实现候选，待独立复核**。本文件不自签 NL-011 / H5 / NL-014。
- 共享工作树的既有脏改动：**未清理、未重置、未 stash、未提交、未推送**。本次只动了第 2 节列出的 14 个文件（3 个生产 + 3 个测试/脚本 + 本回执 + 7 个证据文件）。

---

## 1. 结论摘要

1. 缺陷**可复现**。旧实现下，同一 project / 同一 idempotency key / 同一 request digest 的两个并发请求，会各自创建一个 Job；`MaterializationStore.create()` 的事务把**后到者映射到先到者的行**，于是后到者的响应 `job_id` ≠ 持久物化行的 `job_id`，并且它自己建的那个 Job 成为没有任何物化行指向的孤儿（永远不会被 worker 领取、却占着共享媒体预算）。
2. 缺陷已修：幂等裁决、Job 行、物化行改为**同一次 SQLite 事务**（复用既有 `RevisionStore.atomic`、既有 `MaterializationStore`、既有 `PersistentJobStore` 唯一 Job 权威）。竞态的败者**一个字节都不写**，两个响应返回的都是持久行绑定的那一个 Job。
3. **没有新增第二套 Job/幂等数据库、队列或渲染器；没有改合同、没有改表结构**（`materialization` 表 DDL 一字未动）。
4. 新测试在**修复前红（9 个用例 6 败 3 过，exit 1）**、**修复后绿（9 个用例全过，exit 0）**，红/绿用的是**同一个测试文件**（SHA 相同）。
5. 聚焦回归：`tests/wave2/m3` 全绿（11 文件 / 188 用例，exit 0）；NL-011 集成集 40 个用例中 39 过、1 个失败，**该失败在修复前基线上逐字复现**，与本次改动无关（见第 5 节与第 8 节）。

---

## 2. 改动文件（精确写集）

### 2.1 生产代码（3 个）

| 文件 | 修复前 SHA-256 | 修复后 SHA-256 |
|---|---|---|
| `src/host/materialize/materialize-service.ts` | `2f1090fc79f598ac675d8a49b9d67c7224e57622ef3e3b8427db3afcf74fcf1a` | `239912b8e7472cc4b0f7955ca1600961d18d97ffaa55068850c757c2b858729a` |
| `src/host/materialize/materialization-store.ts` | `d26125a1dac6a8d7df7e23135bf8ddff80ee90529221abfc77a8ed51091e2113` | `ea4df74e6a0d2b5c69b1154efd01219b436b3bc302db88b462c34697c3c3b44e` |
| `src/host/persistent-job-store.ts` | `0368125eb22a9e902512d642f2ec2ad7da9c234fafac317858119015c6cce1d5` | `16ff80c1aa33148faf3b6e73d2c6ddbe3711345c69b0973a3b51e66e491a86bb` |

修复前 SHA 的来源：`materialization-store.ts` 本票开工前是**干净文件**，故修复前 = `git show HEAD:` 的字节（`d26125a1…`，已核对）；另两个文件本票开工前**已有他人脏改动**，其修复前字节从本次会话自己的 transcript 里还原（编辑前的 Read 输出、以及编辑的反向应用），还原结果与开工前记录的 SHA 逐字节相符（`2f1090fc…` / `0368125e…`）。还原字节与 HEAD 不同，**不是** `git stash`/`git checkout` 得到的。

改动内容：

- `materialize-service.ts`：`request()` 里“读键 → 建 Job → 写行”三步改为一次 `materializations.createWithJob(input, () => jobs.createWithinTransaction(...))`；删掉原来那段 `catch` 里把 Job 置 `failed` 的补救（Job 现在与物化行同生共死，不再需要“行没建成就把 Job 判死”的补丁）；返回 `job_id` 取**持久行绑定的** Job，`replayed` 取 `!outcome.created`。
- `materialization-store.ts`：新增 `createWithJob(input, createJob)`：在一个 `revisions.atomic` 事务里先按 `(project_id, idempotency_key)` 查、查不到才 `createJob()` 并插行；查到同 digest 直接返回既有行（`created:false`），查到异 digest 抛 409。`create()` 原样保留给其他调用方。新增导出类型 `MaterializationCreation`。
- `persistent-job-store.ts`：`create()` 改为委托新的 `createWithinTransaction(spec, now)`；后者在**调用方已拥有的事务内**插 Job 行与 queued 事件，并把事件**延后到事务提交后**再发布（回滚时不会发布一个已不存在的行的事件）。`create()` 的对外签名与返回形状不变。

### 2.2 测试与证据（11 个）

| 文件 | SHA-256 | 说明 |
|---|---|---|
| `tests/wave2/m3/materialize-idempotency-job-binding.test.ts` | `bbcbae7044314469fafd3f251bd32f36098a4bb9f11e2aa22bfd610723f5b37a` | 新增回归套件（9 用例） |
| `tests/wave2/m3/helpers/materialize-idempotency-harness.ts` | `0e5842ac321b673787bd051a1eba093e7ff28ed630307572a0a8dad217ed049f` | 窄测试辅助：真实 host 夹具 + 确定性 barrier |
| `tests/wave2/m3/helpers/materialize-idempotency-readback.ts` | `257ba926fd65c3ba3012f61f036b8b6e92f84e8aa31b3600861cbbf8e6962076` | 读回脚本（`npx tsx` 运行） |
| `docs/execution/nl-011-queue-recovery/NL011_MATERIALIZE_IDEMPOTENCY_JOB_BINDING_REPAIR_RECEIPT_R1.md` | 见第 9 节 | 本回执 |
| `…/nl011-idem-job-binding-evidence/red-before-fix.log` | `e87e2a117f9ba7b7ef7834814adcf4cf24c7d3f5128fba422895edcda23392cd` | 红证据（修复前源码） |
| `…/nl011-idem-job-binding-evidence/green-after-fix.log` | `2a59edd8b48d021513030b5444fd8814d34ed060a18193f58eef4bb546637a2f` | 绿证据（修复后源码，同一测试文件） |
| `…/nl011-idem-job-binding-evidence/readback.json` | `c34ef6133052e1dbb55db7303ab7bb38f3196823bed19c08f53646fb6587389d` | 最终 Job/物化行读回 |
| `…/nl011-idem-job-binding-evidence/green-wave2-m3-suite.log` | `5c3c6179fbdd0ed064bbd903e2b7661594e37503453c03b6402509dbd8ab76c0` | wave2/m3 全量回归日志 |
| `…/nl011-idem-job-binding-evidence/nl011-integration-suite.log` | `b804e1c62d40002d20bb7a802af619bda8c7e2927ae9f8f7a1cc974f1179df29` | NL-011 集成集日志 |
| `…/nl011-idem-job-binding-evidence/shared-media-admission-host-current.log` | `cbd032e7bda5fb9d3dd624a52a2c327f99d37b3e67eab4e91fcbd02ac72cf611` | 唯一失败用例（修复后） |
| `…/nl011-idem-job-binding-evidence/shared-media-admission-host-prefix-baseline.log` | `2461da146d915c5fa00c7a84f19f17006eec8d81be773446e759e1c8e1799cac` | 同一用例在**修复前基线**上的对照 |

（证据目录：`docs/execution/nl-011-queue-recovery/nl011-idem-job-binding-evidence/`。）

### 2.3 明确未触碰

- `src/host/server.ts`（两条 materialize 路由未改；它们读 `created.job_id`，修复后该 id 即持久行绑定的 Job，见第 6 节）。
- `materialization` / `job` 表结构、任何合同文件（`contracts/`、`src/contracts/`）。
- `src/host/materialize/comparison-identity.ts`（本票开工前已存在的未跟踪文件，非本次产出）。
- `tests/wave2/m3/drain-liveness.test.ts`（工作树中本票开工前即为脏，mtime 2026-12-09，非本次改动）。

---

## 3. 复现：交错与失败证据

### 3.1 修复前的三次写

```
request A: 读幂等键 → 空          request B: 读幂等键 → 空
request A: 建 Job A（已持久化）    request B: 建 Job B（已持久化）
request A: 写物化行（行 → Job A）  request B: 写物化行 → 事务命中 UNIQUE(project_id, idempotency_key)
                                             → 返回 A 的行
A 响应: job A / 行 A              B 响应: job B / 行 A     ← job B 不被任何物化行指向
```

败者的响应给出的 `job_id` 是**它自己建的那个 Job**，不是持久行绑定的那个；它建的那个 Job 永远留在队列里，没有 worker 会领取它（没有物化行指向它），却占着共享媒体预算的名额。

### 3.2 确定性交错（不靠随机 sleep）

`tests/wave2/m3/helpers/materialize-idempotency-harness.ts` 里的 `BarrierMaterializationStore` 在**物化写之前**（事务外）设闸：两个请求都到达 `parties=2` 才放行。

- barrier 放在事务**外**是必须的：store 与 `PersistentJobStore` 共用同一个 SQLite 连接，若把请求停在事务中间，它会持有写锁，另一个请求会撞上 "cannot start a transaction within a transaction"，测的就不是竞态而是锁。
- barrier 覆盖 `create()` 与 `createWithJob()` **两条**写路径，所以**同一个测试文件**既能打旧实现（三次写）也能打新实现（一次写）。
- 闸在“写之前”而不是“Job 建好之后”，因此两个请求必然都读到了空键 —— 这正是要复现的交错，而不是调度器碰巧给出的交错。

### 3.3 红证据（修复前源码，同一个测试文件）

`…/nl011-idem-job-binding-evidence/red-before-fix.log`，exit 1，**9 个用例 6 败 3 过**：

| 用例 | 修复前 | 修复后 |
|---|---|---|
| 两个响应都拿到持久行绑定的 Job | ✗ `expected 'job_e59e162940254fdfb8c349eb3abaa6ae' to be 'job_0f23b70aed7f4f9bb34507f4aeae15b3'` | ✓ |
| 一行只对应一个 Job 行 | ✗ 期望长度 1，实得 2 | ✓ |
| 没有不被物化行指向的 Job 行 | ✗ `expected false to be true` | ✓ |
| 败者报为胜者那一行的 replay | ✗ 期望 `[false,true]`，实得 `[false,false]` | ✓ |
| 不把胜者那一行的 Job 判成 failed | ✓（修复前也过，见残余风险 R1） | ✓ |
| 同键异摘要：409 且不多写 | ✗ Job 行 2 个（多写了一个） | ✓ |
| 中断（`after_job_create` 故障）不留孤儿 | ✗ 留下无人指向的 Job | ✓ |
| 顺序 replay 不变 | ✓ | ✓ |
| 同键异摘要顺序请求不多写 | ✓ | ✓ |

红跑的做法：**没有改动共享工作树**。把本工作树的 `src/tests/contracts/fixtures` 与配置复制到 `/tmp/redtree`，只把上述 3 个生产文件换回逐字节相同的修复前版本（SHA 已核对），在副本里跑。副本里的测试文件与本工作树**同一份字节**（SHA 见 2.2）。

---

## 4. 修复说明（为什么这样修）

1. **一次事务做三件事**：查键 → 建 Job → 插行，全在 `revisions.atomic` 里。败者在事务里读到既有行就**直接返回，一个字节都不写**（Job 也不会建）。这正面满足准备报告 §3-G5 的口径：“用原 SQLite 权威统一幂等裁决、Job 与物化行写入，返回同一持久行”。
2. **Job 建在调用方的同一个事务里**：`PersistentJobStore.createWithinTransaction()` 在事务内插 Job 行与 queued 事件；事件**延后到提交后**发布，所以回滚时不会有一个已不存在的行的事件流给观察者。
3. **败者不会误标胜者的 Job**：`materialize-service.ts` 里原先那段 `catch`（把 Job 置 `failed`）整段删除。Job 与物化行现在同生共死，不存在“行没建成、Job 还在”的中间态，也就不需要把它判死。
4. **409 语义不变**：同键异摘要仍是 409 `IDEMPOTENCY_KEY_CONFLICT`。区别只是**冲突现在在任何写入之前就被裁决**（旧实现里败者已经建过一个 Job 才撞冲突，于是多出一个 Job 行 —— 这也是红证据里那一项）。
5. **不新增任何基础设施**：没有第二个 Job/幂等库、没有新队列、没有新渲染器；仍是那一个 `PersistentJobStore` 权威、那一个 `materialization` 表。

---

## 5. 聚焦验证：命令、退出码、总数

全部命令的工作目录均为 `/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`（除第 4 行在 `/tmp/redtree`）。退出码取命令本身（不接管道）。

| # | 命令 | 退出码 | 结果 |
|---|---|---|---|
| 1 | `npx vitest run --config vitest.config.ts --reporter=verbose tests/wave2/m3/materialize-idempotency-job-binding.test.ts` | **0** | 1 文件 / **9 用例全过**（证据 `green-after-fix.log`） |
| 2 | `cd /tmp/redtree && npx vitest run --config vitest.config.ts --reporter=verbose tests/wave2/m3/materialize-idempotency-job-binding.test.ts`（修复前源码） | **1** | 1 文件 / **6 败 3 过**（证据 `red-before-fix.log`） |
| 3 | `npx tsc --noEmit` | **0** | 无诊断（覆盖 `src` 与 `tests`） |
| 4 | `npx vitest run --config vitest.config.ts --reporter=verbose tests/wave2/m3` | **0** | **11 文件 / 188 用例全过**（证据 `green-wave2-m3-suite.log`） |
| 5 | `npx vitest run --config vitest.config.ts --reporter=verbose tests/agent-driven/integration/nl-011-a6-materialize-admission.test.ts tests/agent-driven/integration/nl-011-a7-capacity-authority.test.ts tests/agent-driven/integration/nl-011-v2-idempotency-key.test.ts tests/agent-driven/integration/nl-011-v2-materialize-bindings.test.ts tests/agent-driven/integration/shared-media-admission-host.test.ts tests/agent-driven/integration/nl-011-terminal-job-lease.test.ts tests/agent-driven/integration/nl-011-comparison-identity.test.ts` | **1** | 7 文件 / 40 用例：**39 过、1 败**（证据 `nl011-integration-suite.log`） |
| 6 | `npx vitest run --config vitest.config.ts --reporter=verbose tests/agent-driven/integration/shared-media-admission-host.test.ts`（单独跑，修复后） | **1** | 1 用例，**5000ms 超时**（证据 `shared-media-admission-host-current.log`） |
| 7 | `cd /tmp/redtree && npx vitest run --config vitest.config.ts --reporter=verbose tests/agent-driven/integration/shared-media-admission-host.test.ts`（单独跑，**修复前基线**） | **1** | 1 用例，**同样 5000ms 超时**（证据 `shared-media-admission-host-prefix-baseline.log`） |
| 8 | `npx tsx tests/wave2/m3/helpers/materialize-idempotency-readback.ts` | **0** | 写出 `readback.json` |

第 5 项的分文件用例数：`nl-011-v2-materialize-bindings` 8、`nl-011-v2-idempotency-key` 7、`nl-011-terminal-job-lease` 6、`nl-011-comparison-identity` 6、`nl-011-a7-capacity-authority` 10、`nl-011-a6-materialize-admission` 2、`shared-media-admission-host` 1（**失败**）。

**关于那 1 个失败**：它不是本次改动造成的。第 6 项在修复后的树上是超时，第 7 项在**逐字节相同的修复前源码**上以同样方式超时（同一用例名、同样 5000ms 上限），因此判定为**基线既有失败**。本次没有去修它（超出本票范围），也没有把它记成通过。

### 没有跑（NOT RUN）

- 浏览器 / Host 大型联验、真实 OpenFilm 渲染、全片渲染、任何 GPU 或重型任务 —— 按票面禁止，未启动。
- 全仓 `npx vitest run`（整目录广域扫描）—— 未跑；本票只跑聚焦集。
- `npm run build` / 打包门 —— 未跑（本票未改 UI、未改合同 JSON，不触发该门；但未执行即未验证，如实记为未跑）。
- 正式 H5 输入、H5 启动、NL-014 人工验收 —— 未跑、未碰。
- `git commit` / `git push` / 分支操作 —— 未做（票面禁止）；工作树保持脏状态原样。

---

## 6. 最终 Job / 物化行读回

`npx tsx tests/wave2/m3/helpers/materialize-idempotency-readback.ts`（exit 0）产出的 `readback.json`（SHA `c34ef613…`），场景为“同 project、同幂等键、同请求摘要的两个并发请求”：

```json
{
  "responses": [
    { "job_id": "job_17169e6afff74ec193701422d4b242ca",
      "materialization_id": "mat_45eafee3f4b642ef87a49ff2806faef1", "replayed": true },
    { "job_id": "job_17169e6afff74ec193701422d4b242ca",
      "materialization_id": "mat_45eafee3f4b642ef87a49ff2806faef1", "replayed": false }
  ],
  "job_rows": [ { "job_id": "job_17169e6afff74ec193701422d4b242ca", "state": "queued" } ],
  "materialization_rows": [
    { "materialization_id": "mat_45eafee3f4b642ef87a49ff2806faef1",
      "job_id": "job_17169e6afff74ec193701422d4b242ca", "state": "queued" } ]
}
```

即：**一个 Job 行、一个物化行、两者互指一致**；两个响应给出**同一个** `job_id` 与**同一个** `materialization_id`；其中一个报 `replayed:true`（败者），另一个 `replayed:false`（胜者）；Job 停在 `queued`，**没有被判成 failed**。

对照旧行为（红证据）：同样的场景会产生 **2 个 Job 行、1 个物化行**，两个响应给出**两个不同的** `job_id`，其中一个不对应任何物化行。

对 HTTP 的影响（未改路由，仅陈述）：两条 materialize 路由都是 `const job = this.jobs.get(created.job_id)` 再拼上 `materialization_id`。修复后 202 响应体里的 `job_id` 与 `GET /materializations/:id` 里的 `job_id` 必然一致；旧实现下并发竞态时这两者可以不是同一个 Job。

---

## 7. 生产改动对既有行为的影响（逐条）

| 既有行为 | 影响 |
|---|---|
| 顺序 replay 的 API 响应 | 不变：同键同摘要仍返回同一 `job_id` / `materialization_id`，`replayed:true`（用例覆盖） |
| 状态迁移 | 不变：Job 仍是 `queued`，物化行仍是 `queued`；新增路径没有引入新状态 |
| 恢复语义 | 不变：`MaterializationStore` 的状态机、`resumeOrReset`、`recover()` 一行未改；Job 权威的租约/回收逻辑一行未改 |
| 409（同键异摘要） | 代码、状态码、`materialization_id` 载荷不变；只是**裁决提前到任何写入之前** |
| 既有测试断言 | `tests/wave2/m3` 188/188 通过；NL-011 集成集 39/40（那 1 个是基线既有失败） |
| `PersistentJobStore.create()` 对外签名 | 不变（`JobSpec | string` → `JobResponse`）；只有 queued 事件的**发布时机**从事务内改为事务提交后 |
| `MaterializationStore.create()` 对外签名 | 不变，原样保留给其他调用方 |

---

## 8. 残余风险（请复核时重点看这四条）

- **R1 · `after_job_create` 故障点语义位置变了。** 旧实现里该故障点位于“Job 已建、物化行未写”之间，崩溃会留下一个孤儿 Job（这正是红证据里那一项）。新实现里 Job 与物化行同属一次事务，故障点挪到**整次写已持久化之后**：崩溃留下的是一行一 Job 互相一致的状态，重试同键会 replay 回去。**这是行为变化，不是等价重排** —— 仓内唯一依赖旧位置的是本次新增用例，但下游若有“崩溃后 Job 判死”的期望，需要 MAIN 判定。连带地，旧的 `catch`（行没建成就把 Job 置 `failed`）已被删除，故现在**不存在**“Job 被判 failed 而行不存在”的路径。
- **R2 · queued 事件的发布时机从事务内挪到提交后。** 事务内发布遇上回滚会留下一个描述已消失之行的事件；挪后更安全，但对监听方是**可观察的时序变化**。`#notify` 的异常隔离逻辑未动。`tests/wave2/m3` 与 NL-011 集成集均通过。
- **R3 · 竞态败者的 `replayed` 由 `false` 变为 `true`。** 这正是修复的目的（败者本来就拿到的是胜者的行），但服务层调用方若读了该标志，观测值会变。**两条 HTTP 路由不使用该标志**（只回 `job_id` 与 `materialization_id`）。
- **R4 · 提交成功但响应未送达的窗口。** 事务提交后、响应到达客户端前崩溃，客户端没拿到 id，却留下一行已排队的物化。**同键重试会 replay 回来**；若客户端换新键重试，则会渲染两次。这是“请求已被受理”语义的固有窗口，现在被显式化了（旧实现下这个窗口留下的是孤儿 Job，更糟）。
- **R5 · 红证据的运行环境是副本。** 共享工作树不允许重置，所以红跑在 `/tmp/redtree` 副本里做：3 个生产文件是逐字节还原并核对过 SHA 的修复前版本，其余文件是同一时刻（05:52）的拷贝。若别的 lane 在该时刻之后改过 `src/`，副本会与最新 `src` 有差异 —— 但那不影响被测接缝本身（3 个文件是显式替换的）。
- **R6 · 一个既有失败用例仍在失败。** `tests/agent-driven/integration/shared-media-admission-host.test.ts`（"a real Host project creation waits for the shared media budget instead of taking a lease of its own"，5000ms 超时）在修复前基线上**同样**超时，判定为基线既有失败。本票未修它。

---

## 9. 交还

- 验证到此为止，**不再自签 NL-011 / H5 / NL-014**，等独立复核。
- 本文件自身的 SHA-256（写完后从磁盘重算）：见交还消息中给出的值。
- 本次精确写集 = 第 2 节列出的 14 个文件（3 个生产 + 3 个测试/脚本 + 本回执 + 7 个证据文件）。工作树其余脏改动保持原样。
- 未提交、未推送、未改分支、未清理他人改动。
