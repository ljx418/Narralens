# NL-011 v2 Host 内受控验收 · 400 的定位、租约的读回、单片段的定位（新候选 h，第六轮回执）

> **第七轮的续**：MAIN 对本回执点了三处（负控的段数要逐字、正控的 clip 映射要逐字段、`asset_requirement_ids` 的语义匹配要写成 NOT VERIFIED）。这三处的改法、证据与**全新候选 h2** 在 **NL011_V2_HOST_DRIVER_CONTENTION_ROUND7_RECEIPT.md**；本文件保持第六轮的原样（除本行），第六轮的 h 仍是第六轮的 h。

2026-12-10。Orca 票 `task_a7205a7814f9` / `ctx_306eed55b50f`，terminal `term_0225fe398f6cbbb2678c2064d476c4cb`。
仓库 HEAD：`fe665c32c491d2acc526fa4f05d334e58e436841`（分支 `agent-driven/main-a-integration`，**未提交、未推送、未改 main**）。

**本轮做了什么**：定位 g 那次 400 的**确切请求体/合同/校验器**错配；修掉它并给出**生产边界**上的解释；把"最终采样时物化作业仍持租约"这件事**用磁盘事实读回**并说明机制；定位物化失败的那条**单片段**原因并修驱动；补一条**真正驱动"创建→草稿任务→预览"**的聚焦回归；把协调员追加的六项要求（钉住的提案、证据字段、纠正后的负控判据、异步拒绝态、skipped/not_enqueued 的结局、显式的 expected_refusal 闸门、一对一原因）落到实现与闸门里；最后**重建一个全新的候选 h**，prepare/capture **未签名**，**未执行**。

**本轮没做什么**：**没有重跑 g**；**没有改 g 的冻结 capture、冻结记录、执行日志、prep 的 `runtime/host.sqlite`**（g 的账本只被**只读**打开过一次）；**候选 h 没有被执行**（`NL011_ACCEPTANCE_EXECUTE` 全程未设置）；没有媒体/GPU/浏览器/provider；正式库与正式交付根只读；**没有自签独立外审，也没有自签全阶段 PASS**。

写入范围：`src/host/projects/revision-store.ts`（**生产一处**：终态清租约）、`docs/execution/nl-011-queue-recovery/` 下的 `nl011-v2-isolated-host.ts`、`nl011-v2-materialize-host-driver.ts`、`nl011-v2-materialize-host-verdicts.ts`、`nl011-v2-lease-readback.mts`（新）、`nl011-v2-guards-mutations.py`、`nl011-v2-prep-coherence.py`（新）、`tests/agent-driven/integration/nl-011-v2-idempotency-key.test.ts`（新）、`nl-011-terminal-job-lease.test.ts`（新）、`nl-011-v2-materialize-bindings.test.ts`（新）、`nl-011-v2-content-decision-chain.test.ts`（新）、`nl-011-v2-host-verdicts.test.ts`（改）、本回执、`round6-evidence/`。**未触碰任何 NL-010 工作区文件，未触碰 f/g 的失败与冻结证据，未触碰 79 秒交付包。**

> 注：本 lane 的整个目录在 git 里是 **untracked**（`git status --porcelain` 只给出一行 `?? docs/execution/nl-011-queue-recovery/`），所以 `git diff` 对这些文件**零输出**。本回执里的一切"改了没有"一律以**磁盘 SHA256** 为准。

---

## 1. 那次 400 的确切定位（请求体 / 合同 / 校验器）

### 1.1 冻结现场（未改写）

`round4-evidence/round5-driver-execute.txt`（g 的 EXECUTE 原件，**本轮只读**）第 77-78 行：

```
"status": 400,
"body": "{\"schema_version\":\"agent.v1\",\"correlation_id\":\"request_a973515e518d47805d51fc71\",\"code\":\"INVALID_REQUEST\",\"http_status\":400,\"message\":\"请求未完成，请按当前权限和状态处理\",\"retryable\":false,\"next_actions\":[\"correct_request\"]}"
```

对应 g 的账本事实（同一文件第 60-72 行）：`content` 这一腿 `missing: "the content decision was refused"`，intake `intake-0ca757f6-daa4-4bfa-b232-74776478253e`；`task` 腿 `the project A does not hold the facts a real draft task needs`；`preview` 腿 `the preview worker did not enqueue a preview job for the SOURCE_ONLY`。**这三腿是同一件事的下游**——内容决策被拒 ⇒ 创建 A 没有内容 ⇒ 没有草稿任务 ⇒ 没有预览。

### 1.2 请求体错配在哪：79 个字符的键 vs 64 个字符的合同

冻结合同 `contracts/agent-driven-a.schema.json:11-14`：

```json
"idempotency_key": { "type": "string", "pattern": "^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$" }
```

**64 字符上限**。g 的驱动在**冻结副本**里写的是（`/tmp/nl011-v2prep.2026-12-10g/repo/docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts:1640`，**只读读出**）：

```ts
idempotency_key: `nl011-v2-host-content-${intakeId}-${stamp}`,
```

长度：`"nl011-v2-host-content-"` 22 + intake id 43 + `-` 1 + 13 位时间戳 = **79** ⇒ 违反 `{0,63}` ⇒ 模式不匹配。

同文件 `:751` 的 `nl011-v2-host-intake-${stamp}` 只有 33 个字符 ⇒ **intake 那一腿过了**，内容那一腿没过。这与现场完全一致：**intake 被受理、创建 A 结算，然后 content 决策 400**。

### 1.3 校验器在生产边界上的位置（为什么是 400 而不是别的）

`src/host/agent-driven/agent-http-router.ts:160`：

```ts
const input=validateAgentRouteInput(id,found.input===null?(Object.keys(body).length?body:undefined):body);
...
const result=await this.dispatcher.invoke(id,input,current);
```

**校验发生在派发之前**：`validateAgentRouteInput` → `validateAgentDefinition`（Ajv2020）先看 `Meta.idempotency_key` 的模式，**不匹配就抛 `AgentContractError('INVALID_REQUEST')`**，于是这一行之后的任何事都没有发生——归属检查、输入摘要比较、幂等回执**都没有跑到**。路由的失败映射（`:89`）把 `INVALID_REQUEST` 映到 `http_status 400` 与 `next_actions: ["correct_request"]`，与现场载荷逐字吻合。

**结论**：这不是"Host 拒绝了这份内容"，而是"这份请求**没进门**"。生产侧没有缺陷。

### 1.4 修法（不动合同）

新增**有界**的键构造器 `docs/execution/nl-011-queue-recovery/nl011-v2-isolated-host.ts:334-360`：

```ts
export const IDEMPOTENCY_KEY_MAX_LENGTH = 64;
export const IDEMPOTENCY_KEY_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;

export function boundedIdempotencyKey(scope: string, identity: string): string {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,31}$/.test(scope)) throw new Error(`IDEMPOTENCY_SCOPE_INVALID:${scope}`);
  const digest = createHash("sha256").update(identity).digest("hex").slice(0, 20);
  const key = `nl011-v2-${scope}-${digest}`;
  if (key.length > IDEMPOTENCY_KEY_MAX_LENGTH || !IDEMPOTENCY_KEY_PATTERN.test(key)) {
    throw new Error(`IDEMPOTENCY_KEY_UNBOUNDED:${key.length}`);
  }
  return key;
}
```

三条性质，都是构造出来的而不是靠人记住的：

- **长度有界**：身份先哈希成 20 个十六进制字符 ⇒ 键长 ≤ `9 + 31 + 1 + 20` = 61 ⇒ **即使 intake id 本身占满合同的 64 个字符也放得下**；
- **同一闭包两次问 ⇒ 同一个键**：身份是"这次决定关于什么"（intake id + 版本 + 输入摘要），不是墙钟 ⇒ 重试是**召回**第一次的决定，不是第二次决定（Host 召回时比请求摘要，所以决定性的请求体才让召回诚实）；
- **不同闭包不会撞**：身份被哈希，scope 也进键。

驱动侧**所有**键都改走它（`nl011-v2-materialize-host-driver.ts:758/1760/1773/1812/2191/2267/2277`，`nl011-v2-isolated-host.ts:284/302/393/400`），**模板只在这一处出现一次**。

### 1.5 这条规则的回归（7 例，冻结校验器）

`tests/agent-driven/integration/nl-011-v2-idempotency-key.test.ts`：

| 例 | 断言什么 |
|---|---|
| `the content decision the round sends is accepted by the frozen contract` | 绿例走**冻结校验器** `validateAgentRouteInput("content.relay", …)`，不是这里写的规则 |
| `the key the round really sent is refused by the frozen contract, and only for that` | 红孪生：g 那个 79 字符键被同一校验器拒，且**只**报 `/meta/idempotency_key` 一条 |
| `a key for an intake whose id fills the contract still fits` | 身份长到占满合同，键仍在界内 |
| `the same closure asks twice with the same key, and a different closure with a different one` | 确定性 ⇒ 重试=召回；不同闭包不撞 |
| `every key this lane builds is inside the frozen limit` | 13 个 scope 全在界内，且两两不同 |
| `no idempotency key of this lane is spelled out as a template` | 静态审计：lane 的三个脚本里任何一行**赋值**了含 `nl011-v2-` 的模板字面量 ⇒ 红 |
| `every key of this lane comes from the one bounded helper` | 全 lane 只有**一个**模板 `` `nl011-v2-${scope}-${digest}` ``，其余模板必须是 correlation_id |

---

## 2. 为什么"最终采样时物化作业仍持租约"

### 2.1 读回（只读，未重跑 g）

新脚本 `docs/execution/nl-011-queue-recovery/nl011-v2-lease-readback.mts`，以 `readOnly: true` 打开 g 的冻结账本。输出（`round6-evidence/lease-readback.txt`）：

```
FROZEN LEDGER: {
  "job_id": "job_e1ef9a585762409b9225c7c915197e45",
  "project_id": "of_d1-30s_4179b536", "kind": "materialize", "state": "failed",
  "lease_owner": "worker-253968", "lease_expires_at": 1796870211782, "attempt": 1,
  "terminal_reason": "A native plan needs one clip per segment and at least two segments; a single clip is a flattened composite",
  "error_json": null }
FROZEN EVENTS: queued → running("Lease acquired by worker-253968") → failed
```

**事实**：那行 `state` 已经是 `failed`，`lease_owner` 却仍然是 `worker-253968`。g 的执行日志里对应的裁决原文是 `the materialize job still holds a lease (worker-253968)`。

### 2.2 机制（三条，都可在生产代码里指到行）

1. **释放租约的调用在终态之后是空操作**：`releaseLease` 只匹配 `running` 行；作业在 `finally` 里被置为 `failed` 之后再释放 ⇒ **匹配不到** ⇒ 租约留在行上。探针在**修好的**生产路径上复现了这一点：`RELEASED: false (the release only matches a running row)`。
2. **回收器看不见它**：`expiredLeases` 只看 `running` 与 `cancel_requested` ⇒ 一个 `failed` 行上的过期租约**永远不会被回收**（探针：`REAPER VIEW: []`）。
3. **共享媒体预算其实没有被占住**：生产自己的 `#mediaOccupancy()`（`src/host/projects/revision-store.ts:1805`）只数 `running` 行 ⇒ 探针：`MEDIA OCCUPANCY (running rows): {"n":0}`。也就是说**那条租约是"看着像忙"的元数据，不是机器被占着**；是本 lane 自己更严的规则（`verdicts.ts:410-411` 要求物化作业 `lease_owner === null`）把它照了出来。

### 2.3 修法：终态即无主（生产一处）

`src/host/projects/revision-store.ts:2112-2134`（`setJobState`，唯一调用者是 `PersistentJobStore.#transition`）：

```ts
const terminal = TERMINAL_JOB_STATES.has(state);
this.#db.prepare(`UPDATE job SET state=?, terminal_reason=?, updated_at=?,
  proposal_id=COALESCE(?, proposal_id), comparison_id=COALESCE(?, comparison_id),
  error_json=COALESCE(?, error_json),
  lease_owner=CASE WHEN ? THEN NULL ELSE lease_owner END,
  lease_expires_at=CASE WHEN ? THEN NULL ELSE lease_expires_at END
  WHERE job_id=?`)
  .run(state, terminalReason, at, links.proposal_id ?? null, links.comparison_id ?? null,
    links.error_json ?? null, terminal ? 1 : 0, terminal ? 1 : 0, jobId);
```

**语义**：租约说的是"这个 worker 拥有这个作业"。一个**再也不会前进**的作业没有主人。`cancel_requested` **不是**终态——持有租约的 worker 还要去结算那次取消，所以它的租约留着。这不是"把错误藏起来"，而是**让行自己说真话**：终态行的租约是陈旧事实，而**回收器本来就不看终态行**，所以留着它等于永久占用一条读者看得见的元数据。

### 2.4 修好之后的读回（同一个探针，同一条生产路径）

```
ACQUIRED: true lease_owner = worker-readback
RELEASED: false (the release only matches a running row)
FIXED PATH: { "state": "failed", "lease_owner": null, "lease_expires_at": null,
              "terminal_reason": "NATIVE_PLAN_REFUSED" }
REAPER VIEW: []
MEDIA OCCUPANCY (running rows): {"n":0}
```

**修复后的行为**：终态转换**自己**清掉租约；那个 `finally` 里的释放依然返回 `false`（它本来就只匹配 `running` 行），但**已经是空操作也无妨**。回归 6 例在 `tests/agent-driven/integration/nl-011-terminal-job-lease.test.ts`：

| 例 | 断言什么 |
|---|---|
| `a job that fails holds no lease` | 失败的作业没有租约 |
| `every terminal state holds no lease` | 六个终态逐个核 |
| `a cancellation request keeps the lease, because the worker still has to settle it` | `cancel_requested` **不是**终态 ⇒ 租约留着（这是反例，防"一律清空"） |
| `the release of a settled job is a no-op, so the transition itself must clear the lease` | 释放确实只匹配 `running` ⇒ 清租约必须是转换做的 |
| `a terminal job is never reaped, because it holds no lease to reap` | 回收器看不见终态行 |
| `the reaper's blind spot: a failed row that kept its lease is invisible to it` | 回收器的盲区被写成用例（g 的现场） |

---

## 3. 物化失败的那条原因：单片段（驱动自己的错，不是生产的错）

### 3.1 冻结副本里 g 的驱动写了什么（只读读出）

`/tmp/nl011-v2prep.2026-12-10g/repo/.../nl011-v2-materialize-host-driver.ts`：

```ts
:1850  const proposal = comparison.proposals.find((entry) => entry.proposal_id === inputs.proposal_id)
:1851    ?? comparison.proposals[0];          // ← 没有钉住 ⇒ 取第一个
:1858  const segment = proposal.segments[0];   // ← 只取第一个片段
:1876  const bindings = [{ segment_id: segment.segment_id, asset_id: asset.asset_id,
                            source_start_frame: 0, source_end_frame_exclusive: segment.duration_frames }];
```

g 的 sheet 里 `proposal_id: null` ⇒ 走了 `?? comparison.proposals[0]` ⇒ 那是**只有一个片段**的提案。而 h 的候选账本里那三个提案的真实形状（`round6-evidence/h-comparison-readback.txt`，从 h 自己的账本读回）正是：

- `proposal_…_1`：**1** 个片段，300 帧；
- `proposal_…_2`：**2** 个片段，各 150 帧；
- `proposal_…_3`：**3** 个片段，各 100 帧。

⇒ **一个片段 ⇒ 一个绑定 ⇒ 计划构建器按名拒绝**：`NativePlanBuilder.build()` 要求 `bindings.length >= 2`（"A native plan needs one clip per segment and at least two segments; a single clip is a flattened composite"，退役的 D4.2 复合形状）。g 那一行的 `terminal_reason` 逐字就是这句话。

### 3.2 修法（驱动 + 验收端）

`nl011-v2-isolated-host.ts:459-481`：

```ts
export function chooseMaterializableProposal(
  proposals: readonly MaterializationProposal[],
  pinnedProposalId: string | null | undefined,
): MaterializationProposal | undefined {
  if (pinnedProposalId !== null && pinnedProposalId !== undefined) {
    // An explicit pin is never replaced by another proposal — not even by one that would
    // work. Either the pinned proposal is there, or the round refuses.
    return proposals.find((proposal) => proposal.proposal_id === pinnedProposalId);
  }
  return proposals.find((proposal) => proposal.segments.length >= 2) ?? proposals[0];
}
```

**钉住的提案永远不被替换**（这是 MAIN 的裁定）：钉了名字、比较里没有 ⇒ 那一轮**拒绝**，并说清"钉的是什么、比较里有什么"；钉了一个单片段的提案 ⇒ **也拒绝**，不偷偷换成一个能成的。`buildSegmentBindings`（`:483-…`）给**每个**片段一个绑定：优先用没用过且够长的资产，否则在已用资产上**接着**取（不重叠）。

驱动侧 `nl011-v2-materialize-host-driver.ts:1932-1957`：取不到提案 ⇒ `missing("materialize", inputs.proposal_id ? "the pinned proposal is not in the replayed comparison" : "the replayed comparison carries no proposal", …)`；单片段 ⇒ 明确写"the proposal carries a single segment, and a native plan needs one clip per segment"；没有够长的合格资产 ⇒ "no eligible migrated asset covers every segment"。

### 3.3 这条规则的回归（7 例，走生产自己的类）

`tests/agent-driven/integration/nl-011-v2-materialize-bindings.test.ts`——绿例走**生产的** `BindingService` 与 `NativePlanBuilder`（替身只换 resolver/inventory，比较与绑定是真的）：

| 例 | 断言什么 |
|---|---|
| `the round asks for a proposal that can become a native plan` | 没有钉住 ⇒ 选第一个**能成**的（两片段那个），不是单片段那个 |
| `a pin that names a proposal the comparison does not carry refuses, and never substitutes one` | 钉了不存在的 ⇒ `undefined`，**不替换** |
| `a pinned single-segment proposal is not replaced by a multi-segment one` | 钉了单片段的 ⇒ 仍是它自己（哪怕比较里有一个能成的） |
| `the bindings the driver builds become a native plan on production's own classes` | 2 个绑定 ⇒ 生产的 binder 收下（`bindings` 长度 2、`total_frames` 300）⇒ **生产的计划构建器**建成 2 个 clip 的计划、`plan_sha256` 64 字符 |
| `each segment is cut from its own asset when the assets allow it, and never over the same frames` | 两个片段 ⇒ 两个不同资产；复用时**不重叠** |
| `an ineligible or too short asset is never bound, and the round refuses instead of inventing one` | 不合格/太短的资产 ⇒ `undefined`（拒绝），不发明 |
| `the red twin: what the round of candidate g built is refused by the Host's own reasons` | 红孪生照抄 g 的请求：生产的 binder **收下**（一段一绑定，一一对应成立），**生产的计划构建器按名拒绝** `/at least two segments/`；多片段提案只给一个绑定 ⇒ 生产的 binder 拒绝 `/they must correspond one to one/` |

> 夹具的事实来源：比较与两个迁移资产（各 300 帧）是**从 h 候选自己的账本读回**的（`round6-evidence/h-comparison-readback.txt`、`h-assets-readback.txt`），不是编的 id。

---

## 4. 协调员追加的六项要求 → 落点

| 要求 | 落点 |
|---|---|
| 钉住的提案被拒（不替换） | `chooseMaterializableProposal`（§3.2）+ 绑定测试的第三例 |
| 证据要带提案/绑定/计划/代理/谱系 | `materialize.json` 增加 `proposal`（id、pinned、segments、candidates）、`bindings`、`binding_count`、`segment_count`；`materialization.json` 增加 `proposal_id`、`comparison_id`、`plan`（format、total_frames、plan_sha256、clips[]、clip_count）、`proxy`、`lineage` |
| 纠正后的负控判据（HTTP 负控**不**留下零行） | 负控断言的是**实际契约**：入队 → worker 拒绝 → job `failed`、materialization `stale` 且 `blocking_json` 带 `UNSUPPORTED_EDIT`、`terminal_reason` 带那句话、租约清空、无 proxy/plan、lineage 0、工程事实不变 |
| 预期的异步拒绝态 | `job_state === "failed"`、`materialization_state === "stale"`、`blocking_reasons` 含 `UNSUPPORTED_EDIT` |
| skipped / not_enqueued 的结局 | `status: "exercised" \| "not_enqueued" \| "skipped"`，**判据先立、后执行**；两者都判红 |
| 显式的 expected_refusal 闸门 | 回执里的 `the_malformed_binding_was_refused: input.malformedBinding.ok`；闸门不过 ⇒ 这一轮**失败退出** |
| 一对一原因、钉住的一对一 | `judgeMalformedBinding`（`verdicts.ts:452-…`）要求 `terminal_reason` 匹配 `/The proposal has \d+ segment\(s\) and 1 binding\(s\); they must correspond one to one/` |

负控的调用点：驱动 `nl011-v2-materialize-host-driver.ts:1501-1513`（在物化事实**之后**跑，避免扰动被测的争用），作业 id 从"本轮新增作业"的归属里**排除**（`:1535`）；判据函数 `verdicts.ts:452-…`，回执字段 `verdicts.ts:536/555/574`。

---

## 5. 内容决策的聚焦回归（创建 → 草稿任务 → 预览）

`tests/agent-driven/integration/nl-011-v2-content-decision-chain.test.ts`（2 例，**真跑** Agent 通道）：

1. `the agent channel accepts the round's content decision and refuses the key it used to send`——同一份请求体：现在这个键被受理，g 那个键被拒。
2. `an accepted content decision drives the creation, the draft task and the preview`——**被受理的内容决策 ⇒ 创建 ⇒ 草稿任务 ⇒ 预览**（g 的现场断在这里）。

这条回归是 dispatch 明确要求的"证明一个有效的内容决策驱动创建→草稿任务→预览"，也是 §1 的修复的**端到端**证据。

---

## 6. 新候选 h：构造、prepare、capture（未签名）、**未执行**

| 步骤 | 命令 | exit | 产物 |
|---|---|---|---|
| 构造 | `node docs/execution/nl-011-queue-recovery/nl011-v2-candidate-build.mjs --root /tmp/nl011-v2cand.2026-12-10h --port 39432` | **0** | `round6-evidence/candidate-build.txt`；migration `mig_d5b789342acb4a78bba4d688c37c5c9e`、comparison `comparison_cb4e6662_aeb1_415b_bffa_0e7516fc54f6`（revision 2） |
| prepare | `NL011_BASE_ROOT=/tmp/nl011-v2cand.2026-12-10h NL011_PREP_ROOT=/tmp/nl011-v2prep.2026-12-10h NL011_KEEP_PREP=1 node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts prepare` | **0** | `round6-evidence/prepare.txt`；closure 4622 条 / 104 包 / node v22.22.1；依赖树 14482 文件、676 链接、0 越界；`fix bytes: the round E bytes` |
| capture（**未签名**） | `node docs/execution/nl-011-queue-recovery/nl011-v2-candidate-capture.mjs --candidate /tmp/nl011-v2cand.2026-12-10h --prep /tmp/nl011-v2prep.2026-12-10h` | **0** | `round6-evidence/round6-candidate-capture.json`（`independently_frozen: false`，`frozen_by: null`）；标准路径 `nl011-v2-candidate-capture.json` 同步 |
| 闭包变异 A–E | `node docs/execution/nl-011-queue-recovery/nl011-v2-closure-mutations.mjs --prep /tmp/nl011-v2prep.2026-12-10h` | **0** | `round6-evidence/closure-mutations.txt`：5 组**全部** `mutated=yes restored=true refused=true` |
| PLAN（**不执行**） | `cd /tmp/nl011-v2prep.2026-12-10h/repo && NL011_PREP_ROOT=/tmp/nl011-v2prep.2026-12-10h node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts` | **0** | `round6-evidence/driver-plan.txt` |

**PLAN 的最后一段（关键）**：

```
    FAIL [execute] the source pin is frozen by an independent acceptance: the bytes of the source are not frozen by an independent acceptance
the round would be refused by 1 execute check(s); they are listed above.
NL011_ACCEPTANCE_EXECUTE is not set: the round was NOT run. Nothing was started.
```

**恰好一条** execute 检查不过，而且**正是那一条**：候选的源 pin 还没有被**独立验收**冻结。**那是 MAIN 的动作，不是本 lane 的**——本 lane 不自签独立冻结，也不自签独立外审。其余 17 条 preflight 全绿（隔离账本是钉住的那份 `407a079d1656…`、闭包 4622 条、依赖树在拷贝内、runner shim 是钉住的那份、目录夹具逐字节相同、round E 的两处 fix bytes 相同）。

**h 未被执行**：`NL011_ACCEPTANCE_EXECUTE` 全程未设置；h 的账本里 `materialization` 表**零行**（`round6-evidence/h-assets-readback.txt`：`--- materialization (0) ---`），没有任何作业被本轮启动。

### 6.1 准备出来的树**就是**当前检出（逐字节）

新脚本 `nl011-v2-prep-coherence.py`（可复跑）比对**准备时拷贝的每一个文件**：lane 的 18 个运行时文件 + 整棵 `src/` 树（369 个文件）。结果（`round6-evidence/prep-coherence.txt`）：**388 个文件，0 处差异** ⇒ 候选 h 跑的就是当前检出的字节。

### 6.2 g 的证据一个字节没动

- g 的冻结 capture：`round4-evidence/round5-candidate-capture-frozen.json`，SHA256 `889b1b4fa65b4319bbf855e27d6fe153506eda45ee6641f537372a05e84d0980`——**未改**。
- 标准路径 `nl011-v2-candidate-capture.json` 被 capture 工具改写为 h 的（工具的固定输出路径）；**g 的那份字节完整保存在上面那个 `-frozen` 副本里**（写入前核对过 SHA 相同）。
- g 的账本 `/tmp/nl011-v2prep.2026-12-10g/runtime/host.sqlite`：mtime `2026-12-10 10:36:22`（g 的执行时刻），本轮的读回是 **`readOnly: true`** 打开，**未写**。
- g 的 EXECUTE 日志 `round4-evidence/round5-driver-execute.txt`、g 的 freeze 记录：**未读改**。

---

## 7. 本轮跑过的命令与退出码（全部逐条）

| # | 命令 | exit | 证据 |
|---|---|---|---|
| 1 | `npx vitest run --config vitest.config.ts`（8 个聚焦文件：freeze 27 / host-guards 19 / host-verdicts 22 / owned-roots 6 / idempotency-key 7 / terminal-job-lease 6 / materialize-bindings 7 / content-decision-chain 2） | **0**（96 例全绿） | `round6-evidence/narrow-lane-tests.log` |
| 2 | `npx tsc -p docs/execution/nl-011-queue-recovery/tsconfig.driver.json --noEmit` | **0** | `round6-evidence/typecheck-driver.log`（空） |
| 3 | `npx tsc --noEmit`（根） | **0** | `round6-evidence/typecheck-root.log`（空） |
| 4 | `python3 docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.py`（**41** 个变异） | **0**（无一失败） | `round6-evidence/guards-mutations-run.log`、`guards-mutations.json` |
| 5 | `node …/nl011-v2-candidate-build.mjs --root /tmp/nl011-v2cand.2026-12-10h --port 39432` | **0** | `round6-evidence/candidate-build.txt` |
| 6 | `NL011_BASE_ROOT=… NL011_PREP_ROOT=… NL011_KEEP_PREP=1 node --import tsx …/nl011-v2-materialize-host-prepare.ts prepare` | **0** | `round6-evidence/prepare.txt` |
| 7 | `node …/nl011-v2-candidate-capture.mjs --candidate … --prep …` | **0** | `round6-evidence/candidate-capture.txt`、`round6-candidate-capture.json` |
| 8 | `node …/nl011-v2-closure-mutations.mjs --prep /tmp/nl011-v2prep.2026-12-10h` | **0** | `round6-evidence/closure-mutations.txt` |
| 9 | 驱动 PLAN（`NL011_ACCEPTANCE_EXECUTE` 未设置） | **0** | `round6-evidence/driver-plan.txt` |
| 10 | `node --import tsx/esm …/nl011-v2-lease-readback.mts <g 的账本> <g 的作业>`（**只读**） | **0** | `round6-evidence/lease-readback.txt` |
| 11 | `python3 …/nl011-v2-prep-coherence.py /tmp/nl011-v2prep.2026-12-10h` | **0** | `round6-evidence/prep-coherence.txt` |

### 7.1 变异（每条规则都必须能失败）

`nl011-v2-guards-mutations.py` 现有 **41** 条；本轮新增 **7** 条，都是本轮三条新规则的负控：

| 变异 | 锚点 | 期望红 |
|---|---|---|
| `the-idempotency-key-is-not-bounded` | `nl011-v2-isolated-host.ts` 的 `slice(0, 20)` → `slice(0, 80)` | 键用例红（构造器直接抛 `IDEMPOTENCY_KEY_UNBOUNDED`） |
| `the-driver-spells-the-key-out-again` | 驱动里把键模板再写一遍 | 两个静态审计用例红 |
| `a-terminal-job-keeps-its-lease` | `revision-store.ts` 的 `terminal ? 1 : 0, terminal ? 1 : 0` → `0, 0` | 租约用例红 |
| `only-the-first-segment-is-bound` | `nl011-v2-isolated-host.ts` 的 `for (const segment of proposal.segments)` → `.slice(0, 1)` | 绑定用例红 |
| `an-unknown-pin-is-replaced-by-another-proposal` | 钉住分支加了"退而选一个能成的" | 钉住用例红 |
| `any-reason-passes-as-the-binding-refusal` | `UNSUPPORTED_EDIT` 判据放宽成"任何原因" | 负控判据用例红 |
| `the-one-to-one-reason-is-not-required` | 一对一原因的正则放宽成 `/.*/` | 负控判据用例红 |

脚本本身对每条变异都核三件事：**exit ≠ 0**（规则不能失败 ⇒ 什么也证明不了）、**逐字节还原**（sha256 比对）、**期望的用例名出现在输出里**。本轮 41 条**全部**满足，`failures: []`。

---

## 8. 关键产物的 SHA256

### 8.1 源码与用例

| 文件 | SHA256 |
|---|---|
| `src/host/projects/revision-store.ts` | `dae33c813a6e03d932230188b42b0d1e8fec8b03b87811d9f2cb4d35b356af8a` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-isolated-host.ts` | `dacdfdf4f62a67c1b6a85c65edbbeed769f84817fd3895f93942ee19a1957ef6` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts` | `ec0f88335468d43fb54a8311f0af4ed3b005fef9dff755817fa1d4ef8f540028` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts` | `25dd7b89ec48c876d3b3087c7451388d9f1fb5c1bb2684a2c2f8f1cccb52e593` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-lease-readback.mts` | `463cdbc48f1ac323ca83a8dd49efebd330ca1cdeddbdf59fcd7f918b4208294a` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.py` | `53376603984bf822adf1d9723060778e7fc9db1e3623c76f917f21c2cb471c6f` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-prep-coherence.py` | `ddcad0736eadcd72b17fca974db628fd27591c5d4eff589bfe445a290bb9e0eb` |
| `tests/agent-driven/integration/nl-011-v2-idempotency-key.test.ts` | `69598fcaf28dff75d5c1a4473d6baa089d26285ad2d9a9bea09e079bae292392` |
| `tests/agent-driven/integration/nl-011-terminal-job-lease.test.ts` | `35bda74f96879255d0771a7427d6f8892e804cb666fb6ec2a5781450001eec7c` |
| `tests/agent-driven/integration/nl-011-v2-materialize-bindings.test.ts` | `22959e320f4b1996a0ef9108d272f116c4a6e7a49433241be5e1ec6d31c4f7ea` |
| `tests/agent-driven/integration/nl-011-v2-content-decision-chain.test.ts` | `7266497bcf582fc57b75b2e8157b21d6b8b1d0508903e17cd37912dd454021d4` |
| `tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts` | `97bf84617441a309ddaaae4f15f851740d8230018d89ab345cbdfd64334d3e7c` |

> `nl-011-v2-materialize-bindings.test.ts` 与 `nl-011-v2-host-verdicts.test.ts` 的 SHA 是**最终**那一版（绑定夹具后来按 h 的真实账本回填过，见 §3.3 的注）。

### 8.2 候选 h 的产物

| 产物 | SHA256 |
|---|---|
| `round6-evidence/round6-candidate-capture.json`（= `-unsigned.json`，= 标准路径） | `897a7e2e46fb4035d232890fdab972d958313bd634998a78e32464cfa63c88f4` |
| `/tmp/nl011-v2prep.2026-12-10h/execution-manifest.txt` | `c11993a27c315df2f55f3825cd2d9b5437b879def8bc68c35dd9543562baa362` |
| `/tmp/nl011-v2prep.2026-12-10h/execution-closure.txt` | `ff1b7b8fae39935af8ebf4b0ae2f60eef24c13be3e397399d5d63606f08fa4fb` |
| `/tmp/nl011-v2prep.2026-12-10h/acceptance-inputs.json` | `fe64a03ff14cea420205e07c9d67f6448c6ee65915ddcec5b6231777aa668fd0` |
| `/tmp/nl011-v2prep.2026-12-10h/runtime/host.sqlite`（h 的隔离账本，**未执行**） | `407a079d16569aa17d8b84b7be99f96203be12cf1dd47488a3d924e6d191b0f5` |
| `/tmp/nl011-v2cand.2026-12-10h/evidence/candidate.json` | `8f6bf689f6cd831d39baf7bdfa946f9432eca9b9043bc1911195f2d33118a044` |

### 8.3 证据文件

| 文件 | SHA256 |
|---|---|
| `round6-evidence/narrow-lane-tests.log` | `f01df5a33bb29f688da1be6c5529e07d4b2a00261d0f0a20a95866548e8e9b9b` |
| `round6-evidence/guards-mutations.json` | `41266e1def2089b21eea76d9dad5b84c3f86c7c916cfbd2bb12d1e5bf1cdd3df` |
| `round6-evidence/guards-mutations-run.log` | `fdef2a9ff4c7f91e3b936882e6971bed6c68b57541c5a7512674f404877b9aa9` |
| `round6-evidence/typecheck-driver.log` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`（空文件） |
| `round6-evidence/typecheck-root.log` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`（空文件） |
| `round6-evidence/candidate-build.txt` | `cb83a4cf8073b3efe3cc50f7f3885919dca57a67d540d6a6c0a65cfa4e199ff6` |
| `round6-evidence/prepare.txt` | `43cf005f653b41cc4e5fffee9bd8ffaae98287053d045fc97e984a6da1a6b718` |
| `round6-evidence/candidate-capture.txt` | `e458d6867143d96644617cc1eef96c67641ae7a8363c47a5e6b30b8fc0cb9987` |
| `round6-evidence/closure-mutations.txt` | `a2ee4f010a4c6b5f8181049047655ed860735669690d3f83ec5a0da1ac21d1c4` |
| `round6-evidence/driver-plan.txt` | `3527245c540f8d23cc276a57cecccdfe3b432b5adae17093d7ba7687c406dce4` |
| `round6-evidence/lease-readback.txt` | `32ef3026fc928bc0dd14a44f2d59d196520cdb4ae09d6dcd7cffda14c5f781c7` |

| `round6-evidence/h-comparison-readback.txt` | `402891264cb6804d86830b49aa75f5897f9289c34f3e8e9dc2bd677717731d24` |
| `round6-evidence/h-assets-readback.txt` | `f029eb03b65c9e71d65b8c1d7a62d9d9114331fe9434e2832c123aca745ef384` |
| `round6-evidence/g-comparison-readback.txt` | `ee3b182cb76d7e8f93a1ca8816b76466a866521916cf5f507a0b55e9d0ef7757` |
| `round6-evidence/prep-coherence.txt` | `25de18203b09727a9ec390fc9129473b33706bcd7e4e2a2224e54047763a95b5` |

完整清单（含本回执本身）见 `round6-evidence/SHA256SUMS.txt`。

---

## 9. NOT_RUN（本轮明确没做的事）

| 项 | 状态 | 原因 |
|---|---|---|
| **候选 h 的 EXECUTE** | **NOT_RUN** | dispatch 要求"leave h unexecuted"；PLAN 也被"源 pin 未被独立验收冻结"这一条挡住 |
| g 的任何重跑 | **NOT_RUN** | dispatch 明令"do NOT retry g" |
| 候选 h 的独立冻结（`frozen_by`） | **NOT_RUN** | 独立验收是 MAIN 的动作，本 lane 不自签 |
| 媒体渲染 / GPU / 浏览器 / provider | **NOT_RUN** | dispatch 明令禁止；本轮全部是 sqlite 与 HTTP 层面的事 |
| 正式库 / 正式交付根 | **NOT_RUN** | 只读；正式根从未被本轮触碰 |
| 全量测试套件 | **NOT_RUN** | 并行 lane 不得跑广域扫描；本轮只跑 8 个聚焦文件 |
| 本轮之后的 §3.3 夹具回填对候选 h 的影响 | **无影响** | 夹具在 `tests/agent-driven/integration/`，**不在**准备时拷贝的路径里；§6.1 的逐字节比对证明候选跑的仍是当前检出的字节 |

---

## 10. 交还与声明

- 本 lane **不签**独立外审，**不签**全阶段 PASS。候选 h 的 source pin 是 `independently_frozen: false`，独立冻结与独立复核留给 MAIN。
- 候选 h **未被执行**；PLAN 的那一条 FAIL 就是"还没人独立冻结它"这件事本身。
- 改动清单、命令与退出码、日志与产物的 SHA256、失败与 NOT_RUN，都在本回执与 `round6-evidence/` 里。
- 未 reset/stash、未 push、未改 main、未动用户的 dirty 工作（`src/`、`contracts/`、`docs/` 里并发的 NL-010 等 lane 改动一个字节没碰）。
