# NL-011 v2 Host 内受控验收 · 第七轮：负控的段数逐字、正控的 clip 映射逐字段（新候选 h2）

票 task_639e8c4f288c / dispatch ctx_3375eb58d0c3 / terminal term_2d09da56f4114c5491473902b6822bd5。
上一轮（task_a7205a7814f9 / ctx_306eed55b50f）的回执是 NL011_V2_HOST_DRIVER_CONTENTION_ROUND6_RECEIPT.md。

**本轮做了什么**：MAIN 在第六轮回执与源码上点了三处，三处都已按字面改完并各自带了会红的证据：
① 负控的拒绝理由不再用「任何数字都算数」的正则，而是与**这次被弄坏的提案的段数**逐字比对；
② 正控的 plan 里的每个 clip 与对应的提案段/绑定**逐字段**对上（段、资产、资产摘要、源半开区间、时间线半开区间、顺序）；
③ `asset_requirement_ids` 的语义匹配明确写成 **NOT VERIFIED / 不在本接缝内**。

**证据边界**：聚焦套件 8 个文件 101 例全绿（exit 0）；驱动类型检查 0；根类型检查 0；变异 45 条全部 exit≠0 且逐字节还原（新增 5 条，failures: []）。**全新候选 h2** 已构造、prepare、capture（`independently_frozen: false`、`frozen_by: null`），**未被执行**：PLAN 恰好被那一条「源 pin 未被独立验收冻结」挡住，其余 18 条 preflight 全绿（共 19 条检查）。**g 与第六轮 h 的捕获件/证据一个字节没动。**

**本 lane 不签独立外审、不签 NL-011 PASS**：h2 的冻结与独立复核留给 MAIN。

**429 情况**：本轮**没有遇到 429**，全程没有额度中断、没有写 `HANDOFF.md`、没有任何子进程被因此打断；下述所有命令都是一次跑完并各自留下退出码。

---

## 1. 纠正一：负控的段数必须逐字对上

### 1.1 事实：binder 的那句拒绝带段数

生产的 `BindingService.bind()`（src/host/materialize/binding-service.ts:124-128）在绑定的数量与提案的段数不等时拒：

```ts
if (bySegment.size !== proposal.segments.length) {
  throw new HttpError(422, "UNSUPPORTED_EDIT",
    `The proposal has ${proposal.segments.length} segment(s) and ${bySegment.size} binding(s); they must correspond one to one`,
```

句子里的数字**就是那个提案的段数**，而且它是被弄坏的那个提案的段数。第六轮的判定侧只用 `/The proposal has \d+ segment\(s\) and 1 binding\(s\); …/`（旧 verdicts.ts:474-479）去**匹配**：任何数字都能过，包括另一个提案的数字。MAIN 要求的就是把它变成等值比较。

### 1.2 改法（判定侧）：把段数带进事实，逐字比对

`docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts`：

- `MalformedBindingFacts`（:438）新增 `readonly proposal_segment_count: number | null`（:448），并写明它为什么是证据的一部分：binder 的句子**指认了被拒的是哪个提案**。
- `judgeMalformedBinding`（:461）：

```ts
const expectedCount = facts.proposal_segment_count;                       // :486
const countKnown = typeof expectedCount === "number"
  && Number.isSafeInteger(expectedCount) && expectedCount >= 2;           // :487
if (!countKnown) {
  reasons.push(`the malformed-binding control did not record a proposal of at least two segments`
    + ` (${expectedCount ?? "none"})`);
} else {
  const expectedReason = `The proposal has ${expectedCount} segment(s) and 1 binding(s);`
    + ` they must correspond one to one`;                                 // :493
  if (facts.job_terminal_reason !== expectedReason) {                    // :495  ← 等值，不是匹配
    reasons.push(`the malformed job does not carry the one-to-one binding reason`
      + ` (${facts.job_terminal_reason ?? "none"}); expected ${expectedReason}`);
  }
}
```

四类东西因此都被拒：段数不符（说的是 3 段）、绑定数不符（`and 2 binding(s)`）、**别的** UNSUPPORTED_EDIT（同样挂着 UNSUPPORTED_EDIT 但原因是另一件事，例如资产不可用）、以及别的 failed/stale 原因（源摘要漂移之类）。
另外 `count >= 2` 是这条控制的前提：一段的提案配一个绑定**并不畸形**，那一句话根本不会成为拒绝理由。

### 1.3 改法（驱动侧）：把这次弄坏的提案的段数记录下来

`nl011-v2-materialize-host-driver.ts` 的 `runMalformedBindingNegative`（:2121）本来就已经记录了 `proposal_segments`（段 id 列表），本轮补上**段数** `proposal_segment_count`，五条返回分支都有：:2133（提案不存在 ⇒ 0）、:2152、:2167、:2207、:2232。段数取自被比较读回来的比较里那个提案（`proposal.segments.length`），不是从请求里数出来的。

### 1.4 用例（tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts，22 → 26 例）

- 夹具补上 `proposal_segment_count: 2`（被弄坏的那个提案有两段）。
- 新增「a malformed job that quotes another segment count is not the binding refusal」：事实说两段、理由里写三段 ⇒ 必须拒，且理由里要能看到 `expected The proposal has 2 segment(s) and 1 binding(s)`。
- 新增「a malformed job that quotes another binding count is not the binding refusal」：`and 2 binding(s)` ⇒ 拒。
- 新增「a malformed job refused for another UNSUPPORTED_EDIT is not the binding refusal」：blocking 仍是 UNSUPPORTED_EDIT，但 terminal reason 是资产不可用 ⇒ 拒。
- 新增「a malformed control that did not record the segment count is not a green control」：段数是 null ⇒ 拒（缺失的观测不是绿的观测）。
- 既有「every predicate of the malformed-binding control is load-bearing」的清单里加了 `proposal_segment_count: null` 一条。

### 1.5 变异（nl011-v2-guards-mutations.py，41 → 45 中的 3 条）

| 变异 | 改了什么 | 期望红的用例 |
| --- | --- | --- |
| `the-one-to-one-count-is-not-compared` | `facts.job_terminal_reason !== expectedReason` → `!== null`（不再比对内容） | 三条新的计数/绑定数/别的 UNSUPPORTED_EDIT 用例 |
| `any-count-passes-as-the-binding-refusal` | 等值比较 → 旧的 `\d+` 匹配（任何数字都算数） | 计数不符 + 绑定数不符两条用例 |
| `the-one-to-one-reason-is-not-required` | 这一句根本不要求（`if (false)`） | 计数不符 + 两条既有用例 |

第三条是上一轮那条 `the-one-to-one-reason-is-not-required` 的改写：上一轮锚的是旧的正则字面量，本轮那段代码已经不存在，所以同一条变异按新形状重写，名字与语义不变。

---

## 2. 纠正二：正控的 clip 映射逐字段

### 2.1 生产的 clip 类型（字段来自生产类型，不是猜的）

`src/contracts/wave2-types.ts:45-53`：

```ts
export interface NativePlanClipV1 {
  clip_id: string; segment_id: string; asset_id: string; asset_sha256: Sha256;
  timeline: HalfOpenRange;   // { start_frame, end_frame_exclusive }
  source: HalfOpenRange;     // { start_frame, end_frame_exclusive }
  track_id: string;
}
```

`NativePlanBuilder.build()`（src/host/materialize/native-plan-builder.ts:86-94）逐 clip 填的就是这些字段：clip_id 是 `clip-${segment_id}`，asset_sha256 取自绑定（绑定里的摘要又来自**库存**那一行），source 与 timeline 都是半开区间。

### 2.2 绿例（tests/agent-driven/integration/nl-011-v2-materialize-bindings.test.ts）

「the bindings the driver builds become a native plan on production's own classes」现在多断言了一整张映射表，而且**期望值来自提案、绑定与库存，绝不来自 plan**：

- `expect(clipMapping(plan)).toEqual(expectedMapping(proposal, bindings, INVENTORY))`——期望映射由提案的段（顺序、时长）、绑定的资产与源区间、库存里那个资产的摘要是**独立算出来**的；
- 逐 clip 展开：段身份（`segment_id` 与 `clip_id`）、资产身份（`asset_id`）、**那个资产的摘要**（`asset_sha256` 对库存里该 asset_id 的 `sha256`）、源半开区间（起止与长度都等于段长）、时间线半开区间（从 selection 首帧起**连续**、按提案顺序）；
- 收口：clips 覆盖到 `selection.end_frame_exclusive`，且段顺序与提案的段顺序一致。

### 2.3 直接负例：同一套比对能把错法抓出来

「a plan whose clips do not map one to one onto the segments is caught, field by field」用**绿例用的同一个比对函数**（`clipMapping`）去比八种被弄坏的 plan：顺序颠倒、第一个 clip 的段身份/资产身份/资产摘要/源区间/时间线区间、第二个 clip 的源区间/时间线区间。每一种都必须与期望映射**不同**，而且是在**带着这个错的那个 clip 上**不同（所以只比集合的比法也抓不住）。

### 2.4 变异（新增 2 条）

| 变异 | 改了什么 | 期望红的用例 |
| --- | --- | --- |
| `the-second-segment-takes-the-asset-of-the-first` | `buildSegmentBindings` 里「优先没用过的资产」这个条件被去掉（nl011-v2-isolated-host.ts:492-493） | 绿例 + 逐字段负例 + 「每个段都从自己的资产上切」 |
| `the-proposal-segments-are-not-in-their-own-order` | `chooseMaterializableProposal` 把选中的提案的段**倒序**返回（同文件 :468） | 绿例 + 逐字段负例 |

这两条都落在**本 lane 自己的文件**上（`nl011-v2-isolated-host.ts`），不动生产的计划构建器：共享工作树里有别的 lane 在改 `src/`，变异脚本会把自己读到的字节原样写回，若那段时间有并发写者就会覆盖别人的改动。**顺序**这一项因此由 2.3 的直接负例承担（它用的就是绿例的比对函数），而不是靠变异生产代码。

### 2.5 夹具的事实来源（诚实说明）

夹具的比较与两个迁移资产，是**从候选 h2 自己的账本读回来的**（round7-evidence/h2-candidate-readback.txt）：比较 `comparison_242ffad3_d6dc_4f5f_9806_6998370a38e9`，三个提案 1×300 / 2×150 / 3×100，提案 id 是跑批真正用的 `proposal_…_1/_2/_3`；两个资产各 300 帧、摘要 38cc9e8b… 与 95b24adf…、许可 cleared。**不是编的 id**。一处**占位值**已在用例里注明：`inventory_sha256` 是 `"c".repeat(64)`——这里库存是桩，本接缝里没有任何东西重算它，生产的库存存储才是从账本的行算出来的。

---

## 3. 纠正三：`asset_requirement_ids` 的语义匹配 = NOT VERIFIED

夹具比较的每个段的 `asset_requirement_ids` 都是**空数组**（读回来的事实如此），而生产的 `BindingService.bind()` 与 `NativePlanBuilder` **都不看这个字段**：绑定是这一轮自己的 resolver 挑的资产。因此：

- **命题「某段的资产要求被满足了」在本轮 NOT VERIFIED，且不在本接缝内**；
- 用例文件顶部与本回执都写明了这一点，任何一条用例都不得被读成该命题的证据；
- 本轮没有、也不打算在接缝里补这条语义匹配：它是提案侧的语义问题（要求 → 资产），与本轮要证明的**绑定 → clip 的机械对应**是两件事。若 MAIN 认为它必须进接缝，需要另开一票并先冻结命题。

---

## 4. 新候选 h2：构造、prepare、capture（未签名）、**未执行**

| 步骤 | 命令 | 退出码 | 结果 |
| --- | --- | --- | --- |
| 构造 | `node docs/execution/nl-011-queue-recovery/nl011-v2-candidate-build.mjs --root /tmp/nl011-v2cand.2026-12-10h2 --port 39433` | 0 | 全新身份：migration `mig_de61785481254320b44653f7bb7f703f`、comparison `comparison_242ffad3_d6dc_4f5f_9806_6998370a38e9`、revision 2、账本 793f2147a120… |
| prepare | `NL011_BASE_ROOT=/tmp/nl011-v2cand.2026-12-10h2 NL011_PREP_ROOT=/tmp/nl011-v2prep.2026-12-10h2 NL011_KEEP_PREP=1 node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts prepare` | 0 | 闭包 4622 条 / 103 包 / 104 解析；依赖树 14482 文件 676 链接 0 越界；fix bytes = the round E bytes |
| capture | `node docs/execution/nl-011-queue-recovery/nl011-v2-candidate-capture.mjs --candidate /tmp/nl011-v2cand.2026-12-10h2 --prep /tmp/nl011-v2prep.2026-12-10h2` | 0 | **independently_frozen: false, frozen_by: null**；隔离账本 793f2147a120…（candidate bytes: true）；闭包摘要 1437b96a148f…（与 h 的 ff1b7b8f… 不同 ⇒ 闭包带的是本轮的字节） |
| 闭包变异 | `node docs/execution/nl-011-queue-recovery/nl011-v2-closure-mutations.mjs --prep /tmp/nl011-v2prep.2026-12-10h2` | 0 | 5 组全部 mutated=yes restored=true refused=true |
| 逐字节一致 | `python3 docs/execution/nl-011-queue-recovery/nl011-v2-prep-coherence.py /tmp/nl011-v2prep.2026-12-10h2` | 0 | 388 个文件（lane 运行时文件 + 整棵 src/ 树）、**0 处差异**：「the prepared tree IS the checkout」（在变异脚本跑完之后又跑了一遍，仍然 0 差异） |
| PLAN（不执行） | `cd /tmp/nl011-v2prep.2026-12-10h2/repo && NL011_PREP_ROOT=… node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts`（**没有设 NL011_ACCEPTANCE_EXECUTE**） | 0 | 恰好一条 execute 检查不过且正是那一条：「the source pin is frozen by an independent acceptance」⇒「the round would be refused by 1 execute check(s)」⇒「NL011_ACCEPTANCE_EXECUTE is not set: the round was NOT run. Nothing was started.」其余 18 条 preflight 全绿（共 19 条检查） |

**h2 的账本没有作业被启动**（只读读回，round7-evidence/h2-candidate-readback.txt / h2-readback.txt）：`job` 1 行（那条已结算的 proposal_comparison）、`materialization` **0 行**、`host_media_budget` 1 行容量 1。

**上一轮的准备副本没有被复用**：第六轮的 h 是 `/tmp/nl011-v2cand.2026-12-10h` 与 `/tmp/nl011-v2prep.2026-12-10h`，本轮是全新的 `…h2` 两棵树；本轮的闭包摘要与 h 不同。

---

## 5. 本轮跑过的命令与退出码（全部逐条）

| # | 命令 | 退出码 | 备注 |
| --- | --- | --- | --- |
| 1 | `npx vitest run --config vitest.config.ts <8 个聚焦文件>` | **0** | 101 passed（freeze 27 / host-guards 19 / host-verdicts 26 / owned-roots 6 / idempotency-key 7 / terminal-job-lease 6 / materialize-bindings 8 / content-decision-chain 2） |
| 2 | `npx tsc -p docs/execution/nl-011-queue-recovery/tsconfig.driver.json --noEmit` | **0** | 日志为空 |
| 3 | `npx tsc --noEmit`（根） | **0** | 日志为空 |
| 4 | `python3 docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.py` | **0** | **45** 条变异：全部 exit≠0、全部逐字节还原、期望用例名全部出现在输出里；`failures: []` |
| 5 | `node …/nl011-v2-candidate-build.mjs --root /tmp/nl011-v2cand.2026-12-10h2 --port 39433` | 0 | 见 §4 |
| 6 | `NL011_BASE_ROOT=… NL011_PREP_ROOT=/tmp/nl011-v2prep.2026-12-10h2 NL011_KEEP_PREP=1 node --import tsx …/nl011-v2-materialize-host-prepare.ts prepare` | 0 | 见 §4 |
| 7 | `node …/nl011-v2-candidate-capture.mjs --candidate … --prep …` | 0 | 见 §4 |
| 8 | `node …/nl011-v2-closure-mutations.mjs --prep …` | 0 | 5 组全红全还原 |
| 9 | 驱动 PLAN（**不执行**） | 0 | 恰好一条 execute 检查不过（独立冻结） |
| 10 | `python3 …/nl011-v2-prep-coherence.py /tmp/nl011-v2prep.2026-12-10h2` | 0 | 388 文件 0 差异（变异跑完后复跑，仍 0） |
| 11 | `node --input-type=module`（只读读回 h2 的账本） | 0 | 比较、资产、materialization 行数、预算行 |

**顺序纪律**（MAIN 的要求）：**本轮没有任何一次变异与一次干净的 Vitest 套件或类型检查重叠。** 具体按时间：

1. 聚焦用例 → 两处类型检查 → **第一遍 45 条变异** → 一致性检查；
2. 构造 h2 / prepare / capture / 闭包变异 / 一致性检查 / PLAN / 账本读回（**第一遍变异跑完之后**才做的：候选构造会拷贝检出，变异在飞时拷贝会把变异的字节带进去）；
3. 把夹具改成 h2 自己账本里的真实 id 与真实形状（只改了**测试**文件，**不在**闭包里、也不被 prepare 拷贝）⇒ 聚焦用例、两处类型检查、45 条变异**完整又跑了一遍**。`round7-evidence/` 里留的是**这一遍**的日志与 JSON；这一遍在候选构造**之后**，所以它的「逐字节还原」由 §4 最后那次一致性检查担保：**变异跑完之后**再跑，仍是 388 个文件、**0 处差异**——准备出来的树既等于检出，也没被变异留下任何痕迹。

---

## 6. SHA256

### 6.1 本轮改动的文件

```
4d26b193712538bf1e1240f5d072bfe8d12d6376cc21e1be61a07c316bff7455  docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts
13eed343e1cabbc6c09091bd82f94fcd70ea0ec8dc0c8afd2b018bef1ce44310  docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts
e85af2ad6e5c11053905179d9fca62e5f02f47f039f47d69a51766e1106da7d5  docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.py
2b96405fb56082029d7b657df8beaeba48913f23d1d2975a3dcd295001652454  tests/agent-driven/integration/nl-011-v2-materialize-bindings.test.ts
f3858aedecc1c4132115b032bc27f35c36659361ef61177ff3a37112b92a179a  tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts
```

未改动但列出来（便于对账）：`nl011-v2-isolated-host.ts` dacdfdf4f62a6…（本轮只作为变异目标，没有改）、`src/host/projects/revision-store.ts` dae33c813a6e…（第六轮那处终态清租约，本轮未动）、`nl011-v2-prep-coherence.py` ddcad0736ead…、`nl011-v2-lease-readback.mts` 463cdbc48f1a…。

### 6.2 候选 h2 的产物

```
937324e9f3b724ee83d4378598a4b1265228096ec62eeb8f86f7912e17030e81  docs/execution/nl-011-queue-recovery/nl011-v2-candidate-capture.json (= round7-evidence/round7-candidate-capture.json = -unsigned.json)
1437b96a148fb107feffda95ff119592f39c58a64a339fbb601b0aa1405b8f1c  /tmp/nl011-v2prep.2026-12-10h2/execution-closure.txt
c11993a27c315df2f55f3825cd2d9b5437b879def8bc68c35dd9543562baa362  /tmp/nl011-v2prep.2026-12-10h2/execution-manifest.txt
793f2147a12090c4098a47c68ff2d0bfd1440da9d818bde7612f056d16f5f155  /tmp/nl011-v2cand.2026-12-10h2/runtime/host.sqlite（h2 的隔离账本）
```

（`execution-manifest.txt` 只覆盖 `src/`、`contracts/`、`docs/agent-driven-v1/cp-a0`、`fixtures/d1-30s`，本轮没动这些，所以它的摘要与 h 相同；闭包摘要不同，因为本轮改了 lane 的运行时文件。）

### 6.3 证据目录

`docs/execution/nl-011-queue-recovery/round7-evidence/`（16 个文件 + `SHA256SUMS.txt`，清单在该目录内用 `sha256sum -c` 逐条核对通过）：candidate-build.txt、candidate-capture.txt、closure-mutations.txt、driver-plan.txt、guards-mutations-run.log、guards-mutations.json、h2-candidate-readback.txt、h2-readback.txt、narrow-lane-tests.log、prep-coherence.txt、prepare.txt、round7-candidate-capture.json、round7-candidate-capture-unsigned.json、standard-capture-before-h2.json、typecheck-driver.log、typecheck-root.log。

### 6.4 上一轮与更早的证据（**未动**）

- g 的冻结捕获件 `round4-evidence/round5-candidate-capture-frozen.json` = `889b1b4fa65b4319bbf855e27d6fe153506eda45ee6641f537372a05e84d0980`（与第六轮回执里记的相同）。
- 第六轮 h 的捕获件 `round6-evidence/round6-candidate-capture.json` = `897a7e2e46fb4035d232890fdab972d958313bd634998a78e32464cfa63c88f4`（= -unsigned.json）。
- 捕获工具的固定输出路径 `nl011-v2-candidate-capture.json` 被本轮的 capture 改写为 h2 的（该工具写死的路径）；**h 的那份字节完整保存在 `round6-evidence/round6-candidate-capture.json`**，改写前的字节另存为 `round7-evidence/standard-capture-before-h2.json`（= 897a7e2e…，与 h 的那份相同）。
- g 的账本、EXECUTE 日志、freeze 记录：本轮**只读**打开过，没有写；g 的 prep 账本 mtime 未变。

---

## 7. 失败与 NOT_RUN

**本轮没有跑红的用例、命令或类型检查，也没有遇到 429**（无额度中断、无 `HANDOFF.md`、无被中断的子进程）。过程中三处自己的错误如实记录并已修：

1. 第一次写完判定侧的改动后，旧的变异 `the-one-to-one-reason-is-not-required` 的锚点（旧正则字面量）已经不存在——那条变异会报「the mutation anchor is not in the file any more」。已按新形状重写（§1.5）。
2. 夹具最初带的是第六轮候选 h 的比较 id 与 `${COMPARISON_ID}_n` 这种**并不存在于任何地方的提案 id**（真实的提案 id 是 `proposal_<uuid>_n` 形状）。已改成**从 h2 自己的账本读回的真实 id 与真实形状**（§2.5），并因此重跑了聚焦套件、两处类型检查与 45 条变异，使证据与最终字节一致。
3. `INVENTORY.inventory_sha256` 是占位值；已在用例里注明，没有把它说成读回来的事实。

**NOT_RUN**：

- 候选 h2 的 **EXECUTE**（MAIN 要求 h2 留着不执行；PLAN 被「源 pin 未被独立验收冻结」挡住，这一条是 MAIN 的动作）。
- h2 的**独立冻结**与**独立复核**（MAIN 的动作；本 lane 不自签）。
- g 的任何重跑；第六轮 h 的任何重跑或改写。
- 媒体渲染 / GPU / 浏览器 / provider。
- 正式库、正式交付根与任何生产根的写。
- 整仓全量套件（并行 lane 不得跑广域扫描；本轮只跑 8 个聚焦文件）。
- `asset_requirement_ids` 的语义匹配（§3，NOT VERIFIED，不在本接缝）。

---

## 8. 交还与声明

- 回执：本文件；运行证据在同目录 `round7-evidence/`；变异明细在 `docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.json`（45 行，`failures: []`）。
- **本 lane 不签独立外审、不签 NL-011 PASS、不签全阶段 PASS**：h2 的 `independently_frozen` 仍是 false，`frozen_by` 仍是 null。按回执 §4，在签之前只跑 PLAN 与红变异；签之后才允许 EXECUTE。
- 请 MAIN 在 h2 的捕获件（`round7-evidence/round7-candidate-capture.json`，SHA 937324e9f3b7…）上签冻结，或退回并给出具体条目。
- 本轮**未** reset / stash / push，**未**改 main，**未**动用户与其他 lane 的 dirty 工作（`src/`、`contracts/`、`docs/` 里并发的 NL-010 等改动一个字节没碰；本轮对 `src/` 的唯一触碰是变异脚本临时改写 `src/host/projects/revision-store.ts` 的一行并**当条还原**——还原由脚本按 SHA 核对，且脚本结束时该文件仍是 dae33c813a6e…）。
- 下一轮开始前请等 MAIN 的固定快照复核与独立复核意见；本 lane 不自行进入下一轮。

### 8.1 现存阻塞（按性质分开，都不是「实现没写完」）

| 阻塞 | 性质 | 谁来动 |
| --- | --- | --- |
| h2 的 `independently_frozen` 仍是 `false`、`frozen_by` 仍是 `null` | **流程**：PLAN 里唯一被挡住的那一条 execute 检查就是它；未签之前不允许 EXECUTE | MAIN 在 h2 的捕获件上签冻结（SHA 937324e9f3b7…） |
| 固定快照复核与独立复核尚未发生 | **流程**：本 lane 不得自签 | MAIN / 独立复核者 |
| `asset_requirement_ids` 的语义匹配（要求 → 资产） | **范围**：明确 NOT VERIFIED，不在本接缝；若要进接缝需 MAIN 先冻结命题再另开一票 | MAIN 裁定是否另开票 |
| 生产 `native-plan-builder.ts` 未做「clip 顺序」变异 | **有意留白**：共享工作树有并发写者，而变异脚本按字节改写文件，有覆盖他人改动的风险；顺序由 §2.3 的直接负例（八种错法逐字段比对）承担 | 若 MAIN 要求生产级变异，需先指定一个可安全改写的独占文件 |
| `INVENTORY.inventory_sha256` 是占位值 `"c".repeat(64)` | **诚实边界**：不是读回来的事实，只用于字段形状 | 如需真实值，要另取一次库存读回并单独记哈希 |

### 8.2 后续建议（给 MAIN 的可选项，本 lane 不自行执行）

1. 先在 h2 的捕获件上签冻结，再开 EXECUTE 的那一轮（EXECUTE 只在签之后允许）。
2. 独立复核时优先看 §1.2 的等值判定与 §2.2 的「期望值独立于 plan」这两处——它们是本轮两处纠正的承重点。
3. 若认为「clip 顺序」必须有生产级变异，请指定一个本轮可独占的文件（最好是 lane 目录下的克隆而不是 `src/` 里的生产文件），本 lane 可补该条变异并重跑一次变异套件。
4. 若认为 `asset_requirement_ids` 必须进接缝，请先冻结命题（本轮主张：它与「绑定 → clip 的机械对应」是两件事）。
