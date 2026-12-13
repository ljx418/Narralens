# NL-011 v2 Host 内受控验收 · 第八轮：观测 fail-closed、判红归因、独占性的诚实边界（新候选 h3）

票 task_a55be0aa0dca / dispatch ctx_80b6af0195e9 / terminal term_fd500e9aaa0aec0d714ea8a6c05ce68a。
上一轮（task_639e8c4f288c / ctx_3375eb58d0c3）的回执是 NL011_V2_HOST_DRIVER_CONTENTION_ROUND7_RECEIPT.md。

**本轮做了什么**：Codex 独立审查对 M1/M2 的修复 HOLD，MAIN 转来三条必须修复项，三条都已改完并各自带了会红的证据：

① **M1 项目账本观测 fail-closed**：缺失的 `project_state` 行、读不出来的行、读不出来的计数、不像计数的计数、负 revision、不像 revision 的 control_revision、不像摘要的 `source_digest`，**一律不得**产生 `project_unchanged = true`；`exercised` / `not_enqueued` / `skipped` 三个分支都不能把「观测不到」判成绿。
② **M2 变异判红归因**：改用 Vitest 的 JSON reporter 取出**实际失败的断言集合**，与 expected_red **精确相等**；不符即整轮失败；并按 MAIN 的补充，把 `any-count-passes-as-the-binding-refusal` 的「错误 binding-count」用例列入 must-stay-green（它必须保持绿）。
③ **M3 串行区间与逐字节还原**：每条变异记录 sha_before / sha_after / 起止时间 / 退出码 / 还原结论；并如实标注共享工作树下**独占性只是有限证据**。

**证据边界**：聚焦套件 9 个文件 123 例全绿（exit 0）；驱动类型检查 0；根类型检查 0；变异 61 条全部 exit≠0、全部逐字节还原、归因全部 exact、`failures: []`。**全新候选 h3** 已构造、prepare、capture（`independently_frozen: false`、`frozen_by: null`），**未被执行**：PLAN 恰好被那一条「源 pin 未被独立验收冻结」挡住，其余 preflight 全绿。**h3 那一串命令本身不是全绿**——它的读回步骤 exit 1 并使整串中止（§4.1）；改正读回助手后**另起一次**读回两个库，两次都 exit 0。证据目录有**确定的校验清单** `round8-evidence/SHA256SUMS.txt`（27 条，`sha256sum -c` 全 OK，清单自身的 sha 记在 §6.3）。**round7 的 h2、round6 的 h、g 及全部失败证据一个字节没动。**

**本 lane 不签独立外审、不签 NL-011 PASS**：h3 的独立冻结与独立复核留给 MAIN。

**429 情况**：本轮**没有遇到 429**，全程没有额度中断、没有写 `HANDOFF.md`、没有任何子进程被因此打断；下述所有命令都是一次跑完并各自留下退出码。

---

## 1. M1：项目账本的观测必须 fail-closed

### 1.1 旧形状为什么会把「观测不到」说成「项目没动」

上一轮的观测把几件事塞进同一组 `number | null`：

- `project_state` 的行**不在**（读回来是 undefined）；
- 这一行**读不出来**（查询抛错）；
- 行里的 `revision` / `source_digest` / `control_revision`；
- 四个行计数。

读不出来的时候，旧形状把它们映成 null 或 -1，然后再逐字段比较。`null === null` 与 `-1 === -1` 于是对一个**从来没有被观测过**的账本说出了「项目没有动」。这不是保守，是**谎报**：这个句子的含义是「我们看过，前后一样」，而实际上「我们没看成」。

更要紧的是：**SQLite 的类型亲和性不强制声明的域**。`src/host/projects/revision-store.ts:400-415` 的 `project_state` 声明是

```sql
revision         INTEGER NOT NULL
source_digest    TEXT    NOT NULL DEFAULT ''
control_revision INTEGER NOT NULL DEFAULT 0
```

但 `INTEGER` 列会**原样保留一个它转换不了的 TEXT**，`INTEGER NOT NULL` 也**接受负数**。所以「列的声明」是**写者的承诺**，不是**读者的保证**；一次损坏的行可以带着负 revision、TEXT 的 control_revision 或一个不是摘要的 `source_digest` 回到判定侧，而在上一轮那样的观测里，它们和 0、`''`、0 一样合法。

### 1.2 改法（读取器）：把观测单独成模块，并且原样交出

新文件 `docs/execution/nl-011-queue-recovery/nl011-v2-project-ledger.ts`：

- `ProjectLedgerFacts`（:67-80）带自己的**有效性**：`state_present: boolean`、`state_error: string | null`，以及 `revision` / `source_digest` / `control_revision` / 四个计数；
- 值的类型是 `ObservedValue`（:26）——**读回来的样子**，不是「应该是的样子」：`number | null | string | bigint | boolean | Uint8Array | undefined`。文档里写明了为什么：亲和性会保留转换不了的 TEXT，声明 INTEGER 的列可以回来 TEXT，计数也可以是 REAL；
- `RowCount`（:37）= `ObservedValue`，并且 **`null` 只表示一件事：查询失败**。任何一个回来的值都**原样交出**（`readCountValue`，:96-106）。这一点是 M1c 的纠正：早先的 `count()` 把每一个非数字都折成 `null`，于是「计数不像计数」被藏到「计数读不出来」后面——两种不同的失败被合成了一种，读者没法分辨该修哪一处；
- `readProjectLedgerFacts(dbPath, projectId)`（:116-146）**只读**打开数据库（`{ readOnly: true }`），把「行不在」「行读不出来」「查询失败」分别报成自己，绝不把失败变成一个值。

读取器**不做任何判断**——它只是观测。判断全在策略侧，因此策略仍然是一个不需要数据库就能决定的纯函数，而读取器可以被指向一个**真的 SQLite 文件**，域的正确性因此是**证出来的**，不是假设的。

### 1.3 改法（策略）：每一类观测不到都有它自己的理由

`docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts`：

- `projectLedgerObservationProblem(facts)`（:444-494）按顺序给出**互不相同**的理由：
  - `the project_state row could not be read (…)`（:445）
  - `the project_state row is missing`（:448）
  - `the project_state row has no usable revision`（:461）
  - `the control revision of the project could not be read`（:464）
  - `the control revision of the project is not a valid revision`（:467）
  - `the source digest of the project could not be read`（:472）
  - `the source digest of the project is not a digest`（:475）
  - `the count of <name> could not be read`（:486）
  - `the count of <name> is not a valid count`（:489）
- `sameProjectLedger(before, after)`（:502-513）的返回类型是 **`boolean | null`**：`null` 的意思是「账本没有被观测到足以说话」，不是 false，也不是 true。判定侧把 `null` 当**拒绝**。
- `judgeMalformedBinding`（:565-624）的账本分支（:616-622）：`project_unchanged === null` 时说的是 **“the project's ledger could not be observed (…), so the claim that the project did not move is not established”**，与「项目动了」**分开**；`project_unchanged !== true` 才是「项目动了」。
- 驱动侧（`nl011-v2-materialize-host-driver.ts`）的三条分支都带着观测的问题：`:2117-2118`（skipped：提案不在比较里）、`:2138-2139`（skipped：提案不到两段）、`:2154-2155`（skipped：没有可用资产）、`:2195-2196`（not_enqueued：请求在门口被拒）、`:2233-2234`（exercised）。`projectObservationProblem`（:2059-2061）把两次观测里**先出现**的那个问题带出来。
- `judgeMalformedBinding` 的第一个门（:567-570）把 `status !== "exercised"` 直接判成不绿：**skipped 与 not_enqueued 都不是绿**。

### 1.4 用例

判定侧 `tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts`（26 → **37** 例），新增 11 例：

| 用例 | 它钉住的东西 |
| --- | --- |
| a project whose state row is missing cannot be observed as unchanged | 行不在 ⇒ `null`，不是 true |
| a project whose state row could not be read cannot be observed as unchanged | 读不出来 ⇒ `null` |
| a project whose count could not be read cannot be observed as unchanged | 查询失败 ⇒ `null` |
| a project whose count is not a count cannot be observed as unchanged | -1 / 1.5 / NaN ⇒ `null` |
| a project whose revision is not a revision cannot be observed as unchanged | 负 revision / 非整数 ⇒ `null` |
| a project whose control revision is not a revision cannot be observed as unchanged | TEXT 的 control_revision ⇒ `null` |
| a project whose source digest is not a digest cannot be observed as unchanged | 非 64 位十六进制 ⇒ `null` |
| a count that came back as something else is not a count that could not be read | 「不像计数」与「读不出来」是**两件事**，理由不串 |
| the malformed-binding verdict says what could not be observed, not that the project moved | 判定侧的说法是「观测不到」，不是「项目动了」 |
| no branch of the malformed-binding control reads an unobserved ledger as unchanged | 三个分支都不把 null 当 true |
| （夹具补正） | `revision: "3"` / `control_revision: "1"` 不再用 `as unknown as number` 撒谎 |

真库侧 **新文件** `tests/agent-driven/integration/nl-011-v2-project-ledger.test.ts`（10 例）：夹具是**真的 SQLite 文件**，建表语句**逐字抄自生产**（`src/host/projects/revision-store.ts`），然后真的往里写进：

- 负 revision（`revision = -1`），
- INTEGER 列里的 **TEXT**（`control_revision = 'not-a-number'`），
- 一个不是摘要的 `source_digest = 'not-a-digest'`，
- 缺 `project_state` 行的工程、连 `project_state` 都没有的库、根本不存在的文件，

并**先断言这些非法值真的被存下来、真的被读回原值**（SQLite 的亲和性不强制它们），再断言**策略拒收**它们；还断言 `typeof(COUNT(*))` 在 SQL 里是 `integer`，以及 `readCountValue` 保留 `"abc"` 与 `1.5`、只对失败的查询给 `null`。

### 1.5 变异（16 条新的）

M1 的 6 条（策略侧）：`the-unreadable-state-row-is-observed-anyway`、`the-missing-state-row-is-observed-anyway`、`an-unreadable-count-is-observed-anyway`、`an-invalid-count-is-observed-anyway`、`the-unobservable-project-is-called-unchanged`、`the-unobservable-project-is-not-distinguished-from-a-moved-one`。

M1b/M1c 的 10 条：策略侧 6 条（`a-negative-revision-is-accepted`、`a-missing-control-revision-is-accepted`、`an-invalid-control-revision-is-accepted`、`a-missing-source-digest-is-accepted`、`an-invalid-source-digest-is-accepted`、`a-malformed-count-is-reported-as-unreadable`），读取器侧 4 条（`the-illegal-revision-is-masked-by-the-reader`、`the-illegal-control-revision-is-masked-by-the-reader`、`the-illegal-digest-is-masked-by-the-reader`、`a-malformed-count-is-masked-by-the-reader`）。

读取器那 4 条的意义：**策略只能拒它看见的东西**。一个把非法值洗成合法值（或洗成「读不出来」）的读取器，是把损坏藏起来，不是拒绝它。

---

## 2. M2：变异判红归因

### 2.1 旧办法为什么不算证据

上一轮的脚本判定「一条变异生效了」的方式，是在 Vitest 的**控制台输出里搜用例名**。Vitest 会把**跑过的**每个用例名都打出来（包括通过的），也会把一个因为完全无关的原因失败的用例名打出来。**输出里的名字不是「这条用例红了」的证据**，而一条无关的失败就足以满足一条期待别的东西的变异。

### 2.2 改法：只信 reporter 自己的判定

新文件 `docs/execution/nl-011-queue-recovery/nl011-v2-mutation-attribution.py`：

- `extract_failures(payload)` 读 Vitest **JSON reporter** 的 `testResults[].assertionResults[]`，取 `status == "failed"` 的用例标题。**通过的用例无论叫什么名字都不在集合里**；
- `extract_suite_errors(payload)` 读 `testResults[].message`：**文件连收集都没收集起来**是「构建坏了」，不是「一条红用例」——两种都会让变异看起来红了，脚本把它们分开；
- `failure_messages(payload)` 保留失败消息，回执里能给出**为什么**红；
- `compare_red_sets(expected, observed)` 是**集合的精确相等**：多一条、少一条都算不符。

脚本侧（`nl011-v2-guards-mutations.py`）：

- 每条变异的 `expected_red` 现在是**用例标题的集合**，与 reporter 的失败集合**精确相等**；不符 → `problems` 非空 → 整轮 `failures` 非空 → 退出码非 0；
- 变异**跑绿**（退出码 0）本身就是一条 problem：「the cases stayed GREEN (exit 0) — the rule cannot fail」；
- **must-stay-green**：某个变异**必须**保持绿的用例集合（§2.3），跑红即 problem。

### 2.3 MAIN 的补充：`any-count-passes-as-the-binding-refusal`

这条变异把「逐字比对绑定失败那句」换回旧的 `\d+` 匹配（任何数字都算数）。它装上的那个模式**仍然硬编码要求 1 binding**（`and 1 binding(s)`），所以一个引用**别的 binding 数**（`and 2 binding(s)`）的畸形作业**仍然被变异体拒绝**——它的用例**必须保持绿**。旧脚本把它列进 expected_red，而且是被「输出里出现了这个名字」满足的。

现在它是 `MUST_STAY_GREEN` 里的一���（脚本 :454-462）：

```python
MUST_STAY_GREEN: dict[str, list[str]] = {
    "any-count-passes-as-the-binding-refusal": [
        "a malformed job that quotes another binding count is not the binding refusal",
    ],
}
```

跑红即 problem。

### 2.4 归因工具自己的自检

新文件 `nl011-v2-mutation-attribution-selftest.py`（6 个 unittest，全绿）：**一台说不清「什么是红」的仪器，对自己说的任何话都不作数**。自检在整轮变异**之前**跑，退出码非 0 就直接终止整轮。

### 2.5 expected_red 的重新推导（漂移是本轮的真实问题）

新增用例之后，有 5 条变异的 observed 集合比 expected 集合**多**了用例。逐条核对之后，**每一条多出来的红灯都是同一条规则的另一个用例**，不是无关的失败：

| 变异 | 多出来的红灯 | 为什么它是因果的 |
| --- | --- | --- |
| an-unreadable-count-is-observed-anyway | a count that came back as something else is not a count that could not be read | 去掉 null 判断后，「读不出来」的计数落进「不像计数」；新用例正好钉住这两个理由不串 |
| an-invalid-count-is-observed-anyway | 同上 | 去掉 isCount 后，一个 TEXT 计数被接受；新用例钉住它必须被拒 |
| the-unobservable-project-is-called-unchanged | 负 revision / control_revision / source digest / 计数四例 | 去掉观测门后，这四类损坏都「没有动」；四个新用例各钉一类 |
| the-unobservable-project-is-not-distinguished-from-a-moved-one | the malformed-binding verdict says what could not be observed, not that the project moved | 判定侧不再区分 null 与 false 之后，这条用例正好钉住「说的是观测不到，不是项目动了」 |
| a-malformed-count-is-reported-as-unreadable | a project whose count is not a count cannot be observed as unchanged | 把「不像计数」说成「读不出来」，旧用例正好钉住那个理由 |

**结论**：没有一条变异因此变成「设计错了」——**全部 exit≠0，全部逐字节还原**，只有期望向量要按观测重写。重写后的向量是**手工核对过的**（每一项都能说出是哪条规则），不是「把 observed 抄进 expected」。这一遍的原始证据留在 `round8-evidence/mutation-collect-drift.json`（那一遍就是用它推导的）。

---

## 3. M3：串行区间、逐字节还原、独占性的诚实边界

### 3.1 每条变异都记这些

`sha_before` / `sha_after` / `started_at` / `finished_at` / `exit_code` / `observed_red` / `problems` / `restored`（`sha_after == sha_before`），全部落在 `round8-evidence/mutation-report.json` 里。最终那一遍：**61 条，全部 exit_code ≠ 0，全部 restored = true，全部 sha_before == sha_after，attribution = exact，problems 全空，顶层 `failures: []`。**

### 3.2 本轮真实发生的两次事故：被打断的变异把脏字节留在了磁盘上

这是本轮最该记下来的事情，如实写。**两次**同样的事故，同一个原因，同一个被我打断的跑法：

- 我**主动停掉**过两遍变异跑（一次是为了改一处只改类型的东西，好让变异记录的 sha 与最终字节一致；一次是在看到多余的红灯之后想先定位）。停的方式是发信号；**信号杀掉的进程没有机会执行 `finally`**，于是那一刻正在注入的那一行**留在了磁盘上**：
  - 第一遍停在 `catalog-fixture-always-ok` 上：`nl011-v2-materialize-host-guards.ts` 的 `judgeCatalogFixture` 里留下了 `return ok();`；
  - 第二遍停在 `materialization-outcome-always-ok` 上：`nl011-v2-materialize-host-verdicts.ts` 的 `judgeMaterializationOutcome` 里留下了 `return { ok: true, reasons: [] };`；
- 被污染的文件在下一遍里被当成了**基线**。于是 GUARDS 那几条变异的 observed 集合全都**多**了一条与本规则无关的红灯（`the catalog fixture is the one the sheet names, byte for byte`），VERDICTS 那几条全都**多**了 `the materialization has to be ready, with its proxy, its lineage and the slot given back`——看起来像「一条变异被好几个不变量观察到」，也像「生产被改坏了」。**两个都是假的**：被污染的是基线，不是生产；
- **定位方法**：第七轮 h2 的**准备副本**是一份**独立**的基线（它不是这一轮写的）。逐字节比对的结果：
  - `nl011-v2-materialize-host-guards.ts` 与基线**只差**那一行 `return ok();`；
  - `nl011-v2-materialize-host-verdicts.ts` 与基线**只差**那一行 `return { ok: true, reasons: [] };`，其余全部是合法的 M1 改动（新增的类型 import、`projectLedgerObservationProblem`、`sameProjectLedger`、判定侧的 null 分支）；
  - `nl011-v2-owned-roots.mjs`、`nl011-v2-isolated-host.ts`、`src/host/projects/revision-store.ts` 与基线**逐字节相同**；
  - `nl011-v2-freeze.ts` 只多出 ledger 文件的两行（合法的 M1b 改动），`nl011-v2-materialize-host-driver.ts` 只多出合法的 M1 接线。
  - **生产没有被改坏，是我自己留下的脏字节。**
- **处置**：(1) 按基线逐字节还原那两处；(2) **变异脚本加了信号守卫**：`SIGTERM`/`SIGINT` 的处理函数把正在改写的文件按**读到的字节**写回，脚本里的恢复也从 `write_text` 改成 `write_bytes`（不再重新编码）；(3) 还原之后**重取**了聚焦套件与两处类型检查的证据（字节变了，旧的证据就不作数了）；
- **系统化的防复发**：新写了一个污染审计：对**全部 61 条**变异逐条问「被改写的文件里是不是**已经含有**这条变异要注入的那段文本」——**0 命中**。这一次，残留不再靠人眼看出来；
- **证明**：`round8-evidence/mutation-signal-guard-proof.txt`——跑到第 5 条在飞时发 `SIGTERM`，进程退出码 **130**，八个目标文件 `sha256sum -c` **全部 OK**。

这条事故也是「**逐字节还原**」这句话为什么必须逐条记 sha 的理由：没有 sha，光看「文件看起来对」是看不出残留的；而**当时那份「多了一条红灯」的报告，看上去完全像一条正当的发现**。

### 3.3 独占性：只是有限证据，不是证明

共享工作树里有**并发的写者**（其他 lane 正在改 `src/`、`contracts/`、`docs/`）。本轮因此**不能**声称「变异跑的时候没有别人在写」：

- 可以说的是：**本 lane 自己的**命令是**串行**的，没有任何一次变异与一次干净的 Vitest 套件或类型检查**重叠**（见 §5 的时间区间）；
- 可以说的是：每条变异的**目标文件**在变异前后 sha 相同；变异跑完之后，h3 的准备副本与检出**逐字节一致**（388 个文件、0 差异）；
- **不能**说的是「那段区间里没有别的 writer」——那是**有限证据**，不是证明。

---

## 4. 新候选 h3

h3 是**全新**的两棵树，与 round7 的 h2、round6 的 h、g 都不是同一棵：

- 候选根 `/tmp/nl011-v2cand.2026-12-10h3`，准备根 `/tmp/nl011-v2prep.2026-12-10h3`；
- 候选身份 `nl011-v2-candidate-d4f4308c0085ba2f`；
- 迁移 `mig_7fc9824863674aedbc8c4e521dc218ca`（d1-30s → of_d1-30s_4179b536），源 revision 2；
- 比较 `comparison_a7174a9c_8f1b_491f_8fee_a2587db6d22e`（3 个提案：1 / 2 / 3 段），作业 `job_0a808f80fa734aeb875026295a5718ec`（kind `proposal_comparison`，state `succeeded`）；
- 选段的 `intent_sha256 = 88a2f32c002391dae36d63a8571658b7f844a7f11a0dd2a3c4734c1fbf10d8cb` 与 h2 **相同** ⇒ 同一个选段，**可复现**；
- 闭包：4623 个条目、103 个包、104 个解析；依赖树 14482 个文件、676 条链接、**0 条逃逸**；加载器解析在副本内；
- 账本：隔离库 sha `20d858b2c0f4…`，**materialization 0 行**、job_event 3 行、`host_media_budget` 1 行（容量 1）——**这轮什么都没被启动**；
- 闭包负控：5 组全部 `mutated=yes restored=true refused=true`；
- 逐字节一致：`nl011-v2-prep-coherence.py` 比对 388 个文件（lane 的运行时文件 + 整个 `src/`），**0 差异** ⇒ 准备出来的树**就是**检出。

**PLAN（只跑不执行）**：19 条检查里**恰好一条**不过——

```
FAIL [execute] the source pin is frozen by an independent acceptance: the bytes of the source are not frozen by an independent acceptance
```

——其余 18 条（static 与 execute 都有）全绿。驱动的最后一句是 `NL011_ACCEPTANCE_EXECUTE is not set: the round was NOT run. Nothing was started.`。这正是本轮要的那一条：**只有「源 pin 未被独立验收冻结」挡住了执行**，没有任何意外的 preflight 失败。

**捕获件是未签名的**：`independently_frozen: false`、`frozen_by: null`，`signature_note` 写着「this capture is unsigned by construction: only an independent acceptance may freeze a candidate」。捕获工具的固定输出路径 `nl011-v2-candidate-capture.json` 现在装的是 **h3** 的捕获件（该工具写死的路径）；**h2 的那份字节完整保存在 `round8-evidence/capture-before-h3.json`**（= 937324e9…，与 `round7-evidence/round7-candidate-capture.json` 相同）。

**h3 的账本没有被执行**，h3 的捕获件**没有被冻结**。

### 4.1 h3 这一串命令**本身不是全绿**（MAIN 指出后如实改写）

MAIN 复核时读到「h3 那一串里的读回是 exit 1」。这是对的，如实写：

- h3 的那一串脚本（`/tmp/nl011-r8-h3.sh`）的最后两步是两次读回。**第一次读回 exit 1**——那个读回助手查的是 `proposal_comparison` 这张**并不存在**的表（这个 schema 没有这张表），脚本于是 `|| exit 1` **中止**；
- 因此：**h3 那一串的整体退出码是 1，不是 0**；**该串里的「准备副本读回」根本没有跑过**（它在中止点之后）。所以**不能说「h3 那一串全绿」**；
- 中止点**之前**的步骤（build / prepare / capture / 闭包负控 / 逐字节一致 / PLAN）都是各自 exit 0 的，它们的日志逐份保留；
- **exit 1 的原件被逐字节保留**为 `round8-evidence/h3-candidate-readback-FAILED-OLD.log`（sha `799c2e83…`），**不被覆盖**；
- 改正读回助手之后，我**另起一次**（不是重跑那一串）读回了**两个**库，**两次都 exit 0**：候选 `/tmp/nl011-v2cand.2026-12-10h3/runtime/host.sqlite` 与准备副本 `/tmp/nl011-v2prep.2026-12-10h3/runtime/host.sqlite`，两份的 sha 都是 `20d858b2c0f4…`（彼此逐字节相同）。这一次单独记在 `round8-evidence/h3-readback-success.log` 里，**带命令、时间、退出码和它读到的三个 sha**（读回助手的 sha、两个账本的 sha）；
- 读回助手改好之后，**逐字节一致又复跑了一遍**（`h3-prep-coherence-recheck.log`）：388 个文件、**0 差异**（读回助手与新日志不在被比对的 388 个文件里）；
- 捕获件也**重新核了一遍完整性**（`h3-capture-integrity-recheck.log`）：三个捕获件文件的 sha **都是** `96e9c747…`；`independently_frozen = false`、`frozen_by = null`；`isolated_db.same_bytes = true`；闭包与 source manifest 的 pinned digest 与实际 digest **相同**；依赖树 0 条链接逃逸；准备确实读的是候选自己的账本（`ledger_sha256_equal = true`）。**这一次的退出码取自检查命令本身**（第一版的检查脚本在一个 shell 块里取 `$?`，拿到的是块里最后一条 `echo` 的 0 而不是检查器的码，已作废重写）。

**一句话**：h3 的**构建、准备、捕获、闭包负控、逐字节一致、PLAN** 各自 exit 0；h3 那一串的**读回步骤 exit 1 并使整串中止**；读回是**之后另起一次**、对两个库分别 exit 0 的；**h3 的账本没有被执行，捕获件没有被冻结**。

---

## 5. 本轮跑过的命令与退出码（全部逐条）

### 5.1 最终那一遍（干净字节）

| # | 命令 | 退出码 | 区间 | 备注 |
| --- | --- | --- | --- | --- |
| 1 | `npx vitest run --config vitest.config.ts` + 9 个聚焦文件 | **0** | 12:50:14–12:51:02 | 123 passed（9 files）；日志 `round8-evidence/focused-tests.log` |
| 2 | `npx tsc -p docs/execution/nl-011-queue-recovery/tsconfig.driver.json --noEmit` | **0** | 12:51:05–12:51:17 | 日志带 COMMAND/START/END/EXIT |
| 3 | `npx tsc --noEmit`（根） | **0** | 12:51:17–12:51:40 | 同上 |
| 4 | `python3 -u docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.py --out /tmp/nl011-r8-final3-report.json --reports-dir /tmp/nl011-r8-final3-reports` | **0** | 12:51:42–12:57:11 | **61 条**变异：全部 exit≠0、全部逐字节还原、归因全部 exact、`failures: []` |
| 5 | `node …/nl011-v2-candidate-build.mjs --root /tmp/nl011-v2cand.2026-12-10h3 --port 39434` | 0 | 12:58:01–12:58:24 | h3 候选 |
| 6 | `NL011_BASE_ROOT=… NL011_PREP_ROOT=/tmp/nl011-v2prep.2026-12-10h3 NL011_KEEP_PREP=1 node --import tsx …/nl011-v2-materialize-host-prepare.ts prepare` | 0 | 12:58:24–12:58:46 | h3 的准备副本 |
| 7 | `node …/nl011-v2-candidate-capture.mjs --candidate … --prep …` | 0 | 12:58:46–12:58:46 | **未签名**：`independently_frozen: false`、`frozen_by: null` |
| 8 | `node …/nl011-v2-closure-mutations.mjs --prep …` | 0 | 12:58:46–12:58:46 | 5 组：mutated=yes restored=true refused=true |
| 9 | `python3 …/nl011-v2-prep-coherence.py /tmp/nl011-v2prep.2026-12-10h3` | 0 | 12:59:13–12:59:14 | 388 文件 0 差异 |
| 10 | 驱动 **PLAN**（**不执行**，`NL011_ACCEPTANCE_EXECUTE` 未设） | 0 | 12:59:14 | 19 条检查，恰好 1 条 execute 不过（源 pin 未被独立验收冻结） |
| 11 | `node …/round8-evidence/readback.mjs`（h3 候选账本，**h3 那一串里的**） | **1** | 12:59:14 | 助手查了不存在的表 ⇒ **那一串在此中止**（整体退出码 1）；原件保留为 `h3-candidate-readback-FAILED-OLD.log` |
| 12 | `node …/round8-evidence/readback.mjs`（h3 准备副本账本，**h3 那一串里的**） | **未跑** | — | 在第 11 步之后，脚本已中止 |
| 13 | `node …/round8-evidence/readback.mjs`（h3 候选账本，**改正助手后另起一次**） | 0 | 12:59:38 | 只读；日志 `h3-candidate-readback.log` |
| 14 | `node …/round8-evidence/readback.mjs`（h3 准备副本账本，**改正助手后另起一次**） | 0 | 12:59:38 | 只读；日志 `h3-prep-readback.log` |
| 15 | `node …/round8-evidence/readback.mjs` ×2（**MAIN 复核后**的**新的一次**，带 sha） | 0 / 0 | 13:01:57 | 候选与准备副本各一次；日志 `h3-readback-success.log`（含助手与两个账本的 sha） |
| 16 | `python3 …/nl011-v2-prep-coherence.py`（读回助手修正之后**复跑**） | 0 | 12:59:51 | 388 文件 0 差异（读回助手不在被比对的 388 个文件里）；日志 `h3-prep-coherence.log` |
| 17 | `python3 …/nl011-v2-prep-coherence.py`（**MAIN 复核后复跑**） | 0 | 13:01:57 | 388 文件 0 差异；日志 `h3-prep-coherence-recheck.log` |
| 18 | `node /tmp/nl011-r8-capture-integrity.mjs`（捕获件完整性复核，**检查器自己的退出码**） | 0 | 13:02:12 | 三个捕获件 sha 相同；`independently_frozen=false`、`frozen_by=null`；日志 `h3-capture-integrity-recheck.log` |
| 19 | `bash docs/execution/nl-011-queue-recovery/round8-evidence/make-manifest.sh` | 0 | 13:03 | 27 条目，`sha256sum -c` 全 OK；清单 sha `c3a6f192…` |

**h3 那一串脚本的整体退出码是 1**：它在第 11 步（读回）中止，所以**「h3 那一串全绿」这句话不成立**；中止点之前的每一步各自的退出码见上表。

**顺序纪律**：本 lane 自己的命令**串行**执行，**没有任何一次变异与一次干净的 Vitest 套件或类型检查重叠**。h3 的 build 在**变异跑完之后**才开始（候选构造会拷贝检出，变异在飞时拷贝会把变异的字节带进去）。

### 5.2 诊断性的跑（保留，但不作结论）

| 命令 | 退出码 | 为什么保留 |
| --- | --- | --- |
| `python3 …/nl011-v2-guards-mutations.py --collect --out /tmp/nl011-r8-collect2.json …` | 0 | 用来**重新推导** expected_red 的那一遍；它报告的 5 处不符就是 §2.5 的漂移来源。证据：`round8-evidence/mutation-collect-drift.json` 与 `mutation-collect.log` |
| 被信号停掉的两遍 | 130 / 被杀 | 诊断证据：它们暴露了 §3.2 的两次污染（残留的注入行）。日志：`round8-evidence/mutation-run-diagnostic-final2.log`（第二遍） |
| 信号守卫的证明跑（第 5 条在飞时 SIGTERM） | **130**（设计如此） | `round8-evidence/mutation-signal-guard-proof.txt`：八个目标文件的 sha 全部 OK |

---

## 6. SHA256

### 6.1 本轮改动的文件

```
d576af1996cf4ad7e6b6f4202df79889c9e556bf71b2b12cef7ae5282728aec6  docs/execution/nl-011-queue-recovery/nl011-v2-project-ledger.ts（新建）
b0a114c2ccaed5434d4d4860c7040d278d6e50f14feffdaa6ee7a490ff5389f9  docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts
19e138b9b2cad7460e64c0f30ceea74b949bbd541d473a118827787c9c426d36  docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts
dc6f0a7c2c66555b210a1c94972abce8b3d87dfe6c8a21b2806d2da424100386  docs/execution/nl-011-queue-recovery/nl011-v2-freeze.ts
a09c479dcaa84051a1e153f580e70821b10a37f53a0cb8782740cb56db1ba917  docs/execution/nl-011-queue-recovery/tsconfig.driver.json
6a25c09cbd814ce0cdb10cb227ee72ca6a431faf7abe56cacd44743a0c6fb2be  docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.py
3a59396b2caeb3f03f9be2c2b2eb5b38c1b6d32df8c7d92f65d8baf3b0221eef  docs/execution/nl-011-queue-recovery/nl011-v2-mutation-attribution.py（新建）
8804db5f98fa1d06259aa7f66d3f5a7ef8a1396e0a8da73be1ddca7ce3e4e3b7  docs/execution/nl-011-queue-recovery/nl011-v2-mutation-attribution-selftest.py（新建）
680b9a8506194aaac59cdbcdc63f1b7030e487de8f718ca3aad41a2655d0a381  tests/agent-driven/integration/nl-011-v2-project-ledger.test.ts（新建）
4bdbc17faf4e9d88b7eac269d345eb421b24ed4708c7b25c4c04bf6cf41b3f0c  tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts
```

未改动但列出来（便于对账）：`nl011-v2-materialize-host-guards.ts` efb3c78a307f…（本轮只作为变异目标，按基线还原后未改）、`nl011-v2-owned-roots.mjs`、`nl011-v2-isolated-host.ts`、`src/host/projects/revision-store.ts` dae33c813a6e…（本轮只作为变异目标，未改）。

### 6.2 候选 h3 的产物

```
96e9c747f9aa2b58614f78ab0a61df78ac148ba586b32630d08bae4b6a3a4cf0  docs/execution/nl-011-queue-recovery/nl011-v2-candidate-capture.json (= round8-evidence/round8-candidate-capture.json = -unsigned.json)
17e2bbc0fa609b7d9ef88acf56dc4df73a2e888505a40c5004bc0e0b6c0c9511  /tmp/nl011-v2prep.2026-12-10h3/execution-closure.txt
c11993a27c315df2f55f3825cd2d9b5437b879def8bc68c35dd9543562baa362  /tmp/nl011-v2prep.2026-12-10h3/execution-manifest.txt
20d858b2c0f4110850c3a19263bb6918adff172eba612107336cc1f8e8e0059f  /tmp/nl011-v2cand.2026-12-10h3/runtime/host.sqlite（h3 的隔离账本）
```

（`execution-manifest.txt` 只覆盖 `src/`、`contracts/`、`docs/agent-driven-v1/cp-a0`、`fixtures/d1-30s`，本轮没动这些，所以它的摘要与 h2 相同；闭包摘要不同，因为本轮改了 lane 的运行时文件。）

### 6.3 证据目录

`docs/execution/nl-011-queue-recovery/round8-evidence/`（27 个被清单列出的条目 + 清单自身）：

- **清单**：`docs/execution/nl-011-queue-recovery/round8-evidence/SHA256SUMS.txt`，**sha256 = `c3a6f1925b5d9a165e15248174725061148631205df4e27bf78b5e33b496a258`**；
- 清单**不列自己**（文件装不下自己的摘要），它自己的摘要写在这里，因此清单仍可被钉住；
- 清单是**确定的**：不含时间戳、不含任何随运行变化的内容——**连跑两次得到同一份字节、同一��� sha**（`c3a6f192…`）；
- 清单在**证据目录内**用 `sha256sum -c` 逐条核对：27 条**全部 OK**（相对路径，所以必须在那个目录里跑）；
- 清单的条目**分组并标注**：
  - **evidence（20 条）**：本轮的结果；
  - **diagnostic（4 条）**：失败与被打断的尝试，**不是结果**；
  - **helper（2 条）**：产出这些证据的脚本；
  - 清单末尾另列「本目录里没有被清单列出的文件」，只有 `SHA256SUMS.txt` 自己。

其中最关键的几条：

```
81750f5134b0bef08307a8d3b6e853efcb2f14d820e71eed828ba6a465d24015  mutation-report.json（61 条变异的完整明细；顶层 failures: []）
eff44be48143b99cb42ac53182f4a886455e94a0c506d1f848dec12bd9903956  mutation-run.log（最终那一遍）
de962a6c3acc13bf59e8e346fad58b2324f44bbb53a5913ef0d6173c8e773dab  mutation-signal-guard-proof.txt（信号守卫的证明）
96e9c747f9aa2b58614f78ab0a61df78ac148ba586b32630d08bae4b6a3a4cf0  round8-candidate-capture.json（h3 的捕获件，未签名）
937324e9f3b724ee83d4378598a4b1265228096ec62eeb8f86f7912e17030e81  capture-before-h3.json（h2 的捕获件，改写前存下）
e56b98f7c8d0a2bd7c23070a5ec241a47d5355645d23940967afd10bc6dd006f  h3-driver-plan.log（PLAN；19 条检查，1 条 execute 拒绝）
0cf2f7c580864b330fa900ffffba3e112069a65dfd6aa36cdab9ef382cb91bb6  h3-readback-success.log（改正助手后新的一次读回，两个库各 exit 0）
8cdaebc079fda4a3662c5654996051d287e495437274d7e99ef8a432b8caf367  h3-capture-integrity-recheck.log（捕获件完整性，未签名）
799c2e8373f894bc88d5584b81c2c8a1f9e799483a480d9fce5e17d35b70d97e  h3-candidate-readback-FAILED-OLD.log（DIAGNOSTIC：h3 那一串里的读回 exit 1）
```

### 6.4 上一轮与更早的证据（**未动**）

- g 的冻结捕获件 `round4-evidence/round5-candidate-capture-frozen.json` = `889b1b4fa65b4319bbf855e27d6fe153506eda45ee6641f537372a05e84d0980`。
- 第六轮 h 的捕获件 `round6-evidence/round6-candidate-capture.json` = `897a7e2e46fb4035d232890fdab972d958313bd634998a78e32464cfa63c88f4`。
- 第七轮 h2 的捕获件 `round7-evidence/round7-candidate-capture.json` = `937324e9f3b724ee83d4378598a4b1265228096ec62eeb8f86f7912e17030e81`（= `round8-evidence/capture-before-h3.json`，本轮改写前存下的字节）。
- 捕获工具的固定输出路径被本轮的 capture 改写为 h3 的（该工具写死的路径）；h2 的那份字节在 `round7-evidence/` 与 `round8-evidence/capture-before-h3.json` 两处都完整。
- g 的账本、EXECUTE 日志、freeze 记录：本轮**只读**打开过，没有写。

---

## 7. 失败与 NOT_RUN

**本轮没有跑红的用例、类型检查，也没有遇到 429**（无额度中断、无 `HANDOFF.md`、无被 429 打断的子进程）。**有一步命令跑红了**：h3 那一串里的读回步骤 exit 1（§4.1），那一串因此中止。过程中**自己的**六处错误如实记录：

1. 补丁脚本的锚点写错（接口的文档字符串里是 `can go wrong`，我的脚本里是 `can wrong`）⇒ 锚点命中 0 次 ⇒ 改成按位置切片；
2. 聚焦用例里两处断言写错（JS 没有 integer 类型 ⇒ 改成 `typeof === "number"` + `Number.isInteger` + SQL 侧 `typeof(COUNT(*))`；`CREATE TABLE nothing` 里的 `nothing` 是 SQLite 关键字 ⇒ 改名 `unrelated_rows`）；
3. **两次把变异的残留留在磁盘上**（§3.2），以及**两次主动停掉变异跑**这件事本身——这三次是本轮最该被记下来的错误；
4. 读回助手（`round8-evidence/readback.mjs`）查的是 `proposal_comparison` 这张**并不存在**的表（这个 schema 里没有这张表；已结算的比较在 `job.provider_receipt_json` 里）⇒ 读回脚本报错退出 1 ⇒ **h3 那一串在此中止**（§4.1）⇒ 改正后**另起**两次读回（均 exit 0），并**在改正之后复跑**了一次逐字节一致检查（仍是 388 文件 0 差异：读回助手不在被比对的 388 个文件里）；
5. **捕获件完整性检查的第一版取错了退出码**：它把检查器包在一个 shell 块里，`$?` 拿到的是块里最后一条 `echo` 的 **0**，而不是检查器自己的码（那一版的检查器其实因为一个字段路径写错而崩了）。这一版已作废：检查器改成独立的 `node` 程序，**退出码由它自己给出**，并对 8 条不变量逐条判定（`independently_frozen`/`frozen_by`/三份 sha 相同/`same_bytes`/准备读的是候选自己的账本/无逃逸链接/pinned digest 相等）；
6. **回执先写了「清单已生成并核对通过」，而那一刻清单还不存在**——MAIN 复核时找不到 `SHA256SUMS.txt`，指出来了。清单现已生成（在证据目录内 `sha256sum -c` 27 条全 OK）、是**确定的**（连跑两次同一份字节），条目**分组标注**（evidence / diagnostic / helper），失败与被打断的文件**明确标为 diagnostic 而不是结果**。

**NOT_RUN**：

- 候选 h3 的 **EXECUTE**（MAIN 要求 h3 留着不执行；PLAN 被「源 pin 未被独立验收冻结」挡住，那一条是 MAIN 的动作）。
- h3 的**独立冻结**与**独立复核**（MAIN 的动作；本 lane 不自签）。
- g 的任何重跑；第六轮 h、第七轮 h2 的任何重跑或改写（字节已在 §6.4 里逐个核对）。
- 媒体渲染 / GPU / 浏览器 / provider。
- 正式库、正式交付根与任何生产根的写。
- 整仓全量套件（并行 lane 不得跑广域扫描；本轮只跑 9 个聚焦文件）。
- `asset_requirement_ids` 的语义匹配（**NOT VERIFIED**，不在本接缝）。
- **真实 Host 返回的逐 clip 资产/摘要映射**（见 §8.1）：本轮的单元测试覆盖的是**生产自己的类**，**不等于**真实 Host 的 clip 映射被证明通过。

---

## 8. 交还与声明

- 回执：本文件；运行证据在同目录 `round8-evidence/`（**清单**：`round8-evidence/SHA256SUMS.txt`，sha `c3a6f1925b5d9a165e15248174725061148631205df4e27bf78b5e33b496a258`，27 条，`sha256sum -c` 全 OK，条目按 evidence / diagnostic / helper 分组标注）；变异明细在 `round8-evidence/mutation-report.json`（61 行，`failures: []`）。
- **本 lane 不签独立外审、不签 NL-011 PASS、不签全阶段 PASS**：h3 的 `independently_frozen` 仍是 false，`frozen_by` 仍是 null。未签之前只跑 PLAN 与红变异；签之后才允许 EXECUTE。
- 请 MAIN 在 h3 的捕获件上签冻结，或退回并给出具体条目。
- 本轮**未** reset / stash / push，**未**改 main，**未**动用户与其他 lane 的 dirty 工作（`src/`、`contracts/`、`docs/` 里并发的 NL-010 等改动一个字节没碰；本轮对 `src/host/projects/revision-store.ts` 的唯一触碰是变异脚本临时改写它的一行并**当条还原**——还原由脚本按 SHA 核对）。
- 下一轮开始前请等 MAIN 的固定快照复核与独立复核意见；本 lane 不自行进入下一轮。

### 8.1 残余风险（逐条，都是「没被证明」而不是「被证明不成立」）

| 残余 | 性质 | 本轮做到哪一步 | 谁来动 |
| --- | --- | --- | --- |
| **真实 Host 返回的逐 clip 资产/摘要映射** | **未证实** | 本轮的绑定用例覆盖的是**生产自己的类**（`BindingService`、`native-plan-builder` 的逐字段对照）；**真实 Host 的 clip 映射没有被证明通过**。生产单元测试**不能**当成真实 Host 的 clip 映射证据 | MAIN 决定是否另开一票去证明它 |
| `asset_requirement_ids` 的语义（要求 → 资产） | **范围** | 明确 **NOT VERIFIED**，不在本接缝；本轮没有碰它 | MAIN 先冻结命题再另开票 |
| h3 的 `independently_frozen` 仍是 false、`frozen_by` 仍是 null | **流程** | PLAN 里唯一被挡住的那一条 execute 检查就是它 | MAIN 在 h3 的捕获件上签冻结 |
| 固定快照复核与独立复核尚未发生 | **流程** | 本 lane 不得自签 | MAIN / 独立复核者 |
| **共享工作树有并发写者 ⇒ 变异期间的独占性只是有限证据** | **诚实边界** | 本 lane 自己的命令是串行的，每条变异的 touched file 前后 sha 相同，跑完之后 h3 的准备副本与检出逐字节一致（388 文件 0 差异）；但**不能**声称「那段区间里没有别的 writer」 | 需要强独占时，由 MAIN 指定一个可独占的文件/工作树 |
| `INVENTORY.inventory_sha256` 是占位值 | **诚实边界** | 仍是占位值，只用于字段形状，不是读回来的事实 | 如需真实值，另取一次库存读回并单独记哈希 |

### 8.2 后续建议（给 MAIN 的可选项，本 lane 不自行执行）

1. 先在 h3 的捕获件上签冻结，再开 EXECUTE 的那一轮（EXECUTE 只在签之后允许）。
2. 独立复核时优先看两处承重点：**§1.3 的观测门**（七种「观测不到」各有各的理由，`null` 不等于 `false`）与 **§2.2 的精确相等归因**（reporter 的失败集合 vs expected_red）。
3. **§3.2 的两次污染**建议写进 lane 的规矩：变异跑被打断时，**必须**留下可核对的 sha 记录，否则下一遍会把残留当基线；本轮的信号守卫与污染审计是这条规矩的落地形式。
4. 若认为「真实 Host 的逐 clip 资产/摘要映射」必须进接缝，请另开一票并冻结命题——本 lane 不把它说成已经通过。
