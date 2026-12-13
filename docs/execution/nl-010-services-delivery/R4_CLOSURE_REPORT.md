# R4_CLOSURE_REPORT — NL-010 · R4 关闭唯一授权阻断

任务 `task_c4323e9afc92` / 派单 `ctx_0c3973f26973` / 终端 `term_976aeda37bf3acdaf24108b8b395ce30`。
工作树：`/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。
本轮**未做任何 git 写入**（无 commit / push / reset / stash），用户 dirty 工作原样保留。

依据 `NL010_INDEPENDENT_REVIEW_R3.md` 的唯一阻断项（写锁等待后的授权失效仍会发出 POST）与
`R4_POST_AUTHORIZATION_TICKET.md`。只改旁白 adapter / ledger / 授权回调接线与聚焦测试。

**本报告不自签独立外审，也不声明任何阶段 PASS。**

---

## 1. 做了什么

### 1.1 写锁拿到之后、插入意图之前，在事务内重查授权

`src/host/media/narration-ledger.ts`：

- `claimIntent(intent, options?)` 新增进程内 `options.assertAuthorized`（**非 wire 字段**）。
  它在 `RevisionStore.atomic` 的 `BEGIN IMMEDIATE` **已经拿到写锁之后**、`operation_idempotency`
  插入 intent 行**之前**调用。此时本调用才真正即将拥有一份提交，等待锁期间失效的调用方
  **根本不会成为 claim 的主人**。
- 抛出即 `atomic` 的 `ROLLBACK` ⇒ 台账保持 `unrecorded`（正证据：什么都没提交）。
- `guardLedger(operation, escape?)` 增加一条「不是台账故障」的逃逸：授权错误按**同一对象身份**
  原样抛出，**不会**被改写成 `NARRATION_LEDGER_BUSY` / `NARRATION_LEDGER_UNAVAILABLE`。
- 只在「将要插入」分支检查；`held` / `replay` / `conflict` 分支不发 POST，行为不变。

### 1.2 adapter 在真正 fetch POST 之前，无 await 再查一次

`src/host/media/draqiva-narration.ts`：

- `DraqivaNarrationInput` 新增进程内 `assert_submission_authorized?: () => void`。
- `claimIntent` 调用点把它交给 ledger（事务内一次）。
- `claimed` 分支在 **POST 之前**新开一段独立 try：先 `assert_submission_authorized?.()`，
  再检查 `signal?.aborted`。它与下面的 `send(...)` 之间**没有任何 await**
  （`send` 在首个 await 之前同步调用 `fetcher`），因此此处的拒绝是「**已确证未发请求**」。
- 该检查**不在**把一切折叠成 `NARRATION_SUBMISSION_OUTCOME_UNKNOWN` 的 provider 故障捕获块内，
  也不会被它吞掉。
- 命中时：先用本次 claim 的**唯一领取凭据**收回这一条（见 1.3），再**原样抛出**调用方自己的错误
  （授权错误原样逃逸；取消抛 `NARRATION_CANCELLED`）。POS 发出之后的一切仍走原来的保守轨迹。

### 1.3 唯一领取凭据 + 原子比较的收回

- `NarrationClaim` 的 `claimed` 变体新增 `claim_credential`（`randomUUID()`），
  写入既有列 `operation_idempotency.transaction_id`。**未新增表、未新增数据权威、未改 DDL。**
- `NarrationSubmissionLedger.releaseClaim?(input)`（可选端口）实现为**单个事务内的比较并删除**，
  必须同时满足：记录里的 `transaction_id` 正是本次被授予的凭据（空凭据＝无法归属，永不删）、
  记录的请求摘要就是本次要收回的请求、该 work unit **没有**任何 receipt 行。
  满足才 `DELETE … WHERE project_id AND operation_kind AND idempotency_key AND request_digest AND transaction_id`，
  只有 `changes === 1` 才返回 `true`。
  ⇒ **旧的已受理 claim、未知结局的 claim、任何已记录 receipt 都抹不掉。**
- 端口是可选的：不能证明归属的 ledger 就不提供收回，adapter 保持原保守轨迹（见 §5 极短窗口）。

### 1.4 授权回调接线（未新增授权体系）

`src/host/media/narration-candidate.ts`：删除原先「在 `store.claimIntent()` **之前**」的 ledger 代理，
改为把 `authorize('submission')` 作为 `assert_submission_authorized` 交给 adapter。
`authorize` 的三个 phase（`submission` / `publication` / `link`）与其余接线不变；
`creation-application.ts` / `controlled-studio-access.ts` / 合同 / 注册表**本轮未改**。

未放松任何东西：会话过期、工程归属、同键防重的判据一个字都没动；到期是测试自己的截止时间。

---

## 2. 实际命令与结果

| 命令 | exit | 结果 |
| --- | --- | --- |
| `./node_modules/.bin/tsc --noEmit` | 0 | 无诊断（还原字节上最终复跑） |
| `vitest run --maxWorkers=1 --no-file-parallelism tests/agent-driven/media/narration-authorization-window.test.ts` | 0 | 1 file / **7 tests 全绿** |
| `vitest run --maxWorkers=1 --no-file-parallelism tests/agent-driven/media/narration-authorization-window.test.ts tests/agent-driven/media/narration-ledger.test.ts tests/agent-driven/media/draqiva-narration.test.ts` | 0 | 3 files / **37 tests 全绿**（7 + 13 + 17） |
| `vitest run --maxWorkers=1 --no-file-parallelism tests/agent-driven/integration/narration-candidate-gateway.test.ts tests/agent-driven/integration/narration-candidate-scope.test.ts tests/agent-driven/media/narration-candidate-path.test.ts` | 0 | 3 files / **31 tests 全绿**（21 + 5 + 5） |
| `vitest run --maxWorkers=1 --no-file-parallelism tests/agent-driven/product/narration-candidate-entry.test.tsx` | 0 | 1 file / **20 tests 全绿** |

合计 **88 tests 全绿**（其中 37 与 31 两组是在负控还原后的最终字节上跑的；product 20 亦在最终字节上）。
只跑轻量单 worker；未启动真实 Host / 配音 / 浏览器 / GPU / 渲染，未跑全库。

### 2.1 锁等待是真的

`tests/agent-driven/media/narration-lock-holder.ts`：**第二个进程**打开同一个 SQLite 文件并
`BEGIN IMMEDIATE` 持有 750 ms，写出 `held` 后到点 `ROLLBACK`。
（同线程的第二个连接无法在主调用自己的 `BEGIN IMMEDIATE` 忙等期间被释放，所以必须是独立进程。）
`busy_timeout=5000` > 750 ms，等待是真实等待而非立即失败。

### 2.2 新用例（`tests/agent-driven/media/narration-authorization-window.test.ts`，7 项）

1. **过期路径（候选层，真实 Gateway 之外的完整生产 candidate/ledger/adapter + 真实 loopback 服务）**：
   持锁 750 ms、授权在第 150 ms 到期 ⇒ 断言拒绝对象就是调用方自己的 `SessionExpiredError`
   （不是 `NarrationProviderError`）、`posts === []`、台账 `unrecorded`、表内 0 行、
   授权只被证明了 **1 次**且发生在 `>= HOLD_MS` 之后（即写锁等待之后）。
2. **阳性对照（同一条持锁等待，授权仍有效）**：首次提交成功（`ready`、`replayed_submission:false`、
   POST=1、台账 `accepted`）；**同键同文再调** ⇒ `replayed_submission:true`、POST 仍为 1、台账仍 `accepted`。
3. **领取成功后、发送前取消**：授权回调第 1 次（事务内）放行、第 2 次（POST 前）abort 信号
   ⇒ `NARRATION_CANCELLED`、POST=0、台账 `unrecorded`，且**同键可再次领取**（未被冻结）。
4. **不能收回的 ledger + 持锁等待中失效**：包装成没有 `releaseClaim` 的端口 ⇒ 0 POST、台账 `unrecorded`、
   0 行。这一条专门证明**事务内那道门**在起作用（没有它就只能留下 `awaiting_receipt`）。
5. **可能已发出的请求绝不被收回**：POST 返回 500 ⇒ `NARRATION_SUBMISSION_OUTCOME_UNKNOWN`、
   POST=1、`awaiting_receipt`；同键第二次仍被拒且 POST 仍为 1。
6. **收回只认本次凭据**：错凭据 / 错摘要 / 别的 work unit / 空凭据（模拟旧版本写入）一律 `false`
   且记录仍在；正确凭据 `true` 且变 `unrecorded`；重复收回 `false`。
7. **有收据的 claim 永不收回**：`false`、台账仍 `accepted`、两行都在。

---

## 3. 反例对照（证明新用例非空转）

| # | 对照改动 | 期望 | 实测 |
| --- | --- | --- | --- |
| NC-A | 去掉 ledger 的**事务内**授权检查 | 「不能收回的 ledger」与取消用例红 | **2 failed**（exit 1）；过期候选用例仍绿（被 POST 前那道门 + 收回救回） |
| NC-B | 同时去掉**事务内**与**POST 前**两道检查（＝R3 前的旧代码形状） | 过期路径打红 | **3 failed**（exit 1）：过期路径 `posts` 变为 1（**到期后仍发出 POST**）、取消用例红、不能收回用例红 |
| NC-C | 只去掉 **POST 前**检查 | 取消用例红 | **1 failed**（exit 1） |
| NC-D | 把 `releaseClaim` 改成无条件删除（不比较凭据/摘要、不看收据） | 两条收回守卫用例红 | **2 failed**（exit 1） |

NC-B 即票面要求的「证明旧代码打红」：**同一条带截止时间的授权、同一段真实写锁等待下，
旧形状会在授权到期之后发出 1 次 POST。**
每次对照后均已还原，`diff -q` 与 `sha256sum` 确认两个生产文件与对照前**逐字节相同**，
随后在还原字节上重跑 37 tests 全绿。

---

## 4. 改动清单（磁盘 SHA256）

| 文件 | 状态 | SHA256 |
| --- | --- | --- |
| `src/host/media/narration-provider.ts` | 修改 | `2da96e17073456ba302fef814c8313cf42ea71a1dd401d3264599ba6cf049bf9` |
| `src/host/media/narration-ledger.ts` | 修改 | `aacb10b17945a5a75df0021a049287def72dd294df9dc85e80f56bdd01116c01` |
| `src/host/media/draqiva-narration.ts` | 修改 | `906069091f100ccca10e317266233561a957e5730e54883ca03104a975a8ad01` |
| `src/host/media/narration-candidate.ts` | 修改 | `42898d84a36c126e39a4223e637fa684f070e80ce33eeadb65560be3688f242a` |
| `tests/agent-driven/media/narration-authorization-window.test.ts` | 新增 | `773da28850b00e4c7c67276000df830341bbe746b92085a35014fd1953424367` |
| `tests/agent-driven/media/narration-lock-holder.ts` | 新增 | `4c6e380f034a5574a82c482f9977e03e0b987f45fc96bf4d46a6be586be2bf66` |
| `tests/agent-driven/media/narration-ledger.test.ts` | 修改（`claimed` 现带凭据） | `ab984b918a5dd7b3e572b8b4f929afb1c6bf548a0d393301c6db94df3279770e` |
| `tests/agent-driven/media/draqiva-narration.test.ts` | 修改（文件型 port double 带凭据） | `adc2d337fd6b70dd6c76c4333d5fba290c309daebce80e26555ad52cdb38d511` |

未触碰：`creation-application.ts`、`controlled-studio-access.ts`、`agent-workbench-client.ts`、
`NarrationCandidateEntry.tsx`、注册表、合同 schema/DDL、`operation-idempotency-store.ts`、
`revision-store.ts`、其它 lane 文件。**没有新增表、字段或数据权威**；凭据落在既有
`operation_idempotency.transaction_id` 列。

---

## 5. 极短窗口与解释性决定（需 MAIN / Codex 确认）

1. **收回失败时的极短窗口**：POST 前那道门命中后，收回本身是一次写事务，可能失败（库忙/不可用）。
   此时调用方仍被原样告知「未获授权 / 已取消」，而台账保留该 claim（`awaiting_receipt`）——
   即**原保守轨迹**，不会抹任何东西，也不会伪造「已提交」。这条路径没有专门 fixture。
2. **不能收回的 ledger**：端口是可选的。没有 `releaseClaim` 的实现不会提供任何收回，
   adapter 保持保守轨迹；此时**事务内那道门是唯一的干净路径**（用例 4 就是它的证明）。
3. **`NARRATION_CANCELLED` 的 reason 仍是 `outcome_unknown`**（既有映射，本轮未改）。
   发送前取消在台账上是 `unrecorded`（正证据），UI 的只读对账会读到「什么都没记录」；
   但 token 本身没有表达「已确证未发」。是否新增一个 reason 属合同决定。
4. **两道门是有意冗余**：事务内那道保证「不成为 claim 主人」（无需收回、别的连接看不到
   `awaiting_receipt`）；POST 前那道覆盖「claim 之后、发送之前」这一段。任一缺失都会让
   过期调用方发出请求（NC-A / NC-C 已分别实测）。
5. **凭据只存在于内存**：它随 `claimed` 返回、只用于本次收回，不落任何 wire、不进日志。

## 6. 精确未覆盖项 / OPEN

1. 未在真实 Gateway 服务器下复跑持锁等待（本轮用例不经 Gateway HTTP 层，直接用生产
   candidate/ledger/adapter 与真实 loopback 服务）；Gateway 到授权回调的传递由 R3 既有
   gateway 用例（21 项，含两条会话在途用例，本轮全绿）覆盖。
2. `link` 授权点的独立窗口仍无专门 fixture（R3 遗留，本轮未扩大范围）。
3. R3 的 MINOR 随访项（pending 私有日志归类、轮询预算起算、reason token 词表真正封闭）本轮未动。
4. 未跑整片、真实服务、任何 L2/FS/L3 层面验证；`vitest` 只跑了上表 4 条命令列出的 7 个文件。
5. 期间未收到 429。
