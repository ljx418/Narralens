# NL-011 真实 v2 隔离联验 · materialize 比较身份修复与修后真实产品实跑回执（round E）

- 票：`task_85616a90c933` / dispatch `ctx_7e2761d173c6` / terminal `term_df742c9e5b55565e84968a09de5fc136`
- 上一轮：`task_96c1a90abcd4`（round D，回执 `NL011_ROUND_D_MATERIALIZE_PROXY_RECEIPT.md`）
- 仓库 HEAD：`fe665c32c491d2acc526fa4f05d334e58e436841`（工作树为用户 dirty 状态，dirty 计数 **382** 条；本轮**未做任何 git 写操作**、未 reset/stash、未 push、未动 main）
- 隔离根：`/tmp/nl011-v2run.iwXHIy`（**既有 classic 隔离库**，端口 39417），本轮**未新建隔离根**
- 证据目录：`docs/execution/nl-011-queue-recovery/round-e-evidence/`（36 份证据 + 6 份日志）
- 性质：实施者实跑回执，**不自签独审、不自签阶段 PASS**

---

## 0. 一句话结论

MAIN 裁定的那处修复**已实现**：比较身份的计算**收敛成一个函数**
（`src/host/materialize/comparison-identity.ts` 的 `comparisonIdentityText`），
**预约处与 worker 重读处两个调用点都用它**，两处不可能再各算各的；
`source-digest-v1` 的整数规范化与所有公共合同**一字未动**。

**修后**在**既有 classic 隔离库**里，合法请求现在真的走完了整条 materialize 链路：
`POST …/materialize` 返回 **202**，worker 领到租约、绑定成功、渲染完成，
materialization 落到 `ready_for_adoption`，Job `succeeded`（attempt 1/3，耗时 6565 ms），
产出 **300 帧 h264 1280×720 30 fps、0 条音频流**的代理，
文件 sha256 与行里记的一致，**全解码 300/300**，
PSNR 平均 **43.618433 dB**（最低 41.856），逐帧 YAVG 平均差 **0.0247**、最大差 **0.055**。
行里钉住的 `comparison_sha256` **就是**用产品自己的 `comparison-identity.ts` 对盘上比较重算出来的私有形式（逐字节相等，标记在位），
同时旧的 `canonicalJson` 对同一份比较**仍然抛** `CANONICAL_NON_INTEGER:0.0123`（即摘要规则没被放松）。

两条负控也各自走到了**绑定门**并被拒：短跨绑定 → materialization `stale` + `blocking_reasons:["INVALID_RANGE"]`，
Job 终态 `failed`、terminal_reason 为 "Segment segment_3_1 needs 100 frame(s) but the bound span has 50"
（另一条为 segment_1_1 需要 300 帧而绑定只有 100 帧）——**不是** `INTERNAL_ERROR`。

**时间线上的两类证据必须分开看**：

| 轮次 | 性质 | 合法请求 | 依据 |
|---|---|---|---|
| round D（2026-12-09 约 07:19Z） | **诊断副本证据**：产品树改不动，另起 `/tmp/nl011-roundd-diag` 副本，改的是模块注释明令禁止的「手搓变体」 | 生产路径 **500 INTERNAL_ERROR**；副本路径才跑通 | `NL011_ROUND_D_MATERIALIZE_PROXY_RECEIPT.md` |
| round E（本轮，约 07:59Z–08:00Z） | **修后真实产品证据**：改的是产品工作树里的两个文件，**逐字节复制**进既有隔离树后跑 | **202 → ready_for_adoption** | 本回执 |

round D 的成功结果**不能**当作产品证据；本轮的结果**才是**修后真实产品的证据。

---

## 1. MAIN 裁定的实现（改了什么 / 没改什么）

### 1.1 唯一新增的私有模块

`src/host/materialize/comparison-identity.ts`（新文件，89 行，sha256 `87e277d1d7699e15fdfa6b622dac581b66c35326bf1d182057f03b3b31767775`）：

```ts
export function comparisonIdentityText(comparison: ProposalComparison, correlationId?: string): string {
  const audit: { total_cost_usd?: unknown } | undefined = comparison.generation_audit;
  const cost: unknown = audit?.total_cost_usd;
  if (cost === undefined) throw invalidCost(comparison, "missing", correlationId);
  if (cost === null) return canonicalJson(comparison);                       // 旧字节，逐字节不变
  if (typeof cost !== "number") throw invalidCost(comparison, "not-a-number", correlationId);
  if (!Number.isFinite(cost)) throw invalidCost(comparison, "not-finite", correlationId);
  if (cost < 0) throw invalidCost(comparison, "negative", correlationId);
  if (Number.isSafeInteger(cost)) return canonicalJson(comparison);          // 旧字节，逐字节不变
  return canonicalJson({                                                       // 私有形式
    ...comparison,
    generation_audit: {
      ...comparison.generation_audit,
      total_cost_usd: `${COST_MARKER}${String(cost)}`,
    },
  });
}
```

- `COST_MARKER = "narralens.comparison-identity.total_cost_usd:"`；
- 私有形式**只改那一个字段**的值形态（数字 → 带标记的字符串序列化），**不改动原 audit 值**、**不改冻结对象**：
  被规范化的是一份**副本**，原 comparison 对象不被 mutate；
- 合法非整数值用 **ECMAScript number 序列化**（`String(cost)`）：往返到同一个 double，
  **不四舍五入、不丢精度**，两个不同的分数成本不可能得到同一段文本
  （`0.1+0.2` → `0.30000000000000004`，不会被写成 `0.3`）；
- 非法值（缺失 / 非 number / `NaN` / `±Infinity` / 负数）**fail closed**：
  抛 **422 `INVALID_REQUEST`**，details.reason = `INVALID_TOTAL_COST_USD:<missing|not-a-number|not-finite|negative>`；
  `ApiErrorCode` 是闭合联合（`src/contracts/types.ts:138-155`），**没有新增任何错误码**。

### 1.2 两个调用点收敛到这一个函数

`src/host/materialize/materialize-service.ts`（sha256 `2f1090fc79f598ac675d8a49b9d67c7224e57622ef3e3b8427db3afcf74fcf1a`）：

| 行 | 位置 | 改动 |
|---|---|---|
| 2 | import | `canonicalJson` 换成 `comparisonIdentityText`（该文件里 `canonicalJson` 原本**只有这两个**调用点用：写行与 worker 重读） |
| 227 | `request()`，**在 `jobs.create` 之前** | `const comparisonIdentity = comparisonIdentityText(input.comparison, input.projectId);` |
| 248 | 写行 | `comparisonSha256: comparisonIdentity`（原为 `canonicalJson(input.comparison)`） |
| 691 | `#bind()` 的 worker 重读 | `if (pinned !== "" && comparisonIdentityText(current, row.project_id) !== pinned) {`（原为 `canonicalJson(current)`） |

- **在 `jobs.create` 之前算身份**，所以成本非法的比较被拒时**不会留下任何 Job 行**
  （这正是 round D 的病灶：500 之后库里躺着 3 条 `failed` 的孤儿 materialize job，见 §6.4）；
- 预约处钉的字与 worker 重读处比的是**同一个函数的输出**，两处**不可能**再不一致。

### 1.3 明确**没动**的东西

- `src/host/engine/source-digest-v1.ts` —— **一字未动**（整数规范化规则保持，模块注释「no module may hand-roll a variant」的前提未被破坏）；
- **公共合同未动**：`contracts/proposal-comparison.schema.json` 仍是 `total_cost_usd: {"type":["number","null"],"minimum":0}`，
  没有改 schema、没有改 `ApiErrorCode`、没有加字段、没有改 migration；
- **没有回填、没有迁移改动**：存量行的 `comparison_sha256` 里存的旧文本原样有效（见 §3）；
- 没有动其他 lane 的文件、没有动 `main`、没有 push、没有 reset/stash 用户 dirty 工作。

---

## 2. 兼容性：存量行与新行如何共存

`comparison_sha256` 这一列**存的不是哈希，是 canonical 文本**（round D 已证实：列里是
`{"base_revision":1,...}` 这样的整段 JSON 文本）。因此：

- 成本是 **null 或安全整数**时，本模块输出与旧 `canonicalJson` **逐字节相同** ⇒
  所有**存量行**的钉住值与重读值仍然相等，**不会**因为「身份写法变了」而被误判成漂移；
- 成本是**合法分数**时，输出的是**私有形式**；因为该比较此前**根本进不到这一步**
  （旧代码在 `canonicalJson` 处就抛了），所以**不存在**需要兼容的「分数成本旧行」；
- 成本**非法**时，fail closed（422），**不写行、不建 Job**；
- 因此**不需要回填**，**不需要迁移**，存量数据零改动。

本轮实跑也直接验到了这一条：`verify.json → identity` 里
`legacy_canonical_json = "CANONICAL_NON_INTEGER:0.0123"`（摘要规则仍然拒绝分数）
而 `stored_equals_recomputed = true`、`stored_contains_marker = true`（钉住的是私有形式）。

---

## 3. 测试与「这些测试能失败」的证明

新增测试：`tests/agent-driven/integration/nl-011-comparison-identity.test.ts`
（6 个用例，sha256 `d44d413846e900d382ecea75beae74fc1b58832d08d430b7aebb0cd5e2dbd54d`）。

| # | 用例 | 覆盖的义务 |
|---|---|---|
| 1 | 整数/null 保留旧字节 | `comparisonIdentityText(c) === canonicalJson(c)`（null / 0 / 1 / 42 / -0） |
| 2 | 分数成本被识别且不四舍五入 | 旧 `canonicalJson` 抛 `CANONICAL_NON_INTEGER`；身份文本含 `0.0123`；稳定；`0.1+0.2` → 含 `0.30000000000000004` 且**不含** `0.3"` |
| 3 | 两个不同分数 ⇒ 两个不同身份，且分数 ≠ 整数身份 | 无碰撞 |
| 4 | 非法成本被拒 | `[-1, NaN, +Infinity, -Infinity, "0.5", undefined]` ⇒ 422 / `INVALID_REQUEST` / details.reason 含 `INVALID_TOTAL_COST_USD` |
| 5 | **真实 HTTP 路径** | 分数成本 0.0123 / 另一分数 0.0456 / 整数 0 三份比较各自 **202**；钉住的行值等于 `comparisonIdentityText(...)`（分数）与 `canonicalJson(...)`（整数）；Job state `queued`；**非法成本直接调 `materialize.request` ⇒ 422 且 job 数与 materialization 行数不变（没有孤儿 Job）** |
| 6 | **worker 重读**：成本变了 / 提案内容变了 ⇒ `stale` + `REVISION_CONFLICT`；短跨绑定 ⇒ `stale` + `INVALID_RANGE`（**且不是** `INTERNAL_ERROR`） | 漂移门 + 绑定门 |

**变异证明（两个正交变异，各自都能让套件红）**：

| 变异 | 改法 | 实际结果（`logs/mutation-a.log` / `logs/mutation-b.log`） | 覆盖到哪道门 |
|---|---|---|---|
| A | 私有模块退回旧 `canonicalJson`（分数成本直接走整数规范） | **exit 1**，4 failed / 2 passed；两个 HTTP 用例报 `{"code":"INTERNAL_ERROR"}`（与 round D 的病灶同形）；仍绿的两个正是「不含分数成本」的用例 | 预约处 + 合法路径 + 漂移门 |
| B | **只**把 worker 重读处（:691）退回 `canonicalJson(current)` | **exit 1**，1 failed / 5 passed；漂移用例报 `expected [ 'INTERNAL_ERROR' ] to include 'REVISION_CONFLICT'` | **worker 重读处**这一道门被独立覆盖 |

两个变异文件都已**逐字节还原**（还原后 sha256 回到 `87e277d1…` 与 `2f1090fc…`，
即与复制进隔离树的字节一致，见 §5）。

**回归（本轮实际跑，命令与退出码见 §4）**：
`npx tsc --noEmit` 通过；新增测试 6/6 绿；
`tests/wave2/m3`（**冻结套件**）10 文件 / 179 测试全绿；
`nl-011-a6-materialize-admission` + `nl-011-a7-capacity-authority` 12 测试全绿。

---

## 4. 本轮实际执行的命令（产品侧）

| # | 命令 | 退出码 / 结果 |
|---|---|---|
| 1 | `npx tsc --noEmit` | **0**（`logs/tsc-noemit.log`，26.3 s，无输出） |
| 2 | `npx vitest run --config vitest.config.ts tests/agent-driven/integration/nl-011-comparison-identity.test.ts` | **0**，1 文件 / 6 测试通过（`logs/test-comparison-identity.log`，24.5 s） |
| 3 | `npx vitest run --config vitest.config.ts tests/agent-driven/integration/nl-011-a6-materialize-admission.test.ts tests/agent-driven/integration/nl-011-a7-capacity-authority.test.ts` | **0**，2 文件 / 12 测试通过（`logs/test-a6-a7.log`，39.4 s） |
| 4 | `npx vitest run --config vitest.config.ts tests/wave2/m3` | **0**，10 文件 / 179 测试通过（`logs/test-wave2-m3.log`，4m17s） |
| 5 | 变异 A（私有形式退回旧 `canonicalJson`）后重跑 #2 | **1**，4 failed / 2 passed（`logs/mutation-a.log`） |
| 6 | 还原 A（sha256 复核 `87e277d1…`） | 还原成功 |
| 7 | 变异 B（只退 worker 重读处）后重跑 #2 | **1**，1 failed / 5 passed（`logs/mutation-b.log`） |
| 8 | 还原 B（sha256 复核 `2f1090fc…`）后重跑 #2 | **0**，6/6 通过（`logs/test-comparison-identity-after-restore.log`） |

本轮**未跑**全量 `pnpm check`、浏览器用例、79 秒包、四路联合、中断；
**未**下载任何资产；**未**在生产/共享根里跑任何东西。

---

## 5. 修后真实产品实跑（round E）——隔离 classic 路径

隔离根 `/tmp/nl011-v2run.iwXHIy`（**既有**隔离库，**未新建**），端口 39417，
DB `$PREP/runtime/host.sqlite`，provider 侧 `claude` shim → `tests/fixtures/fake-runner.mjs`（**零付费**，见 `provider-locality.txt`）。
本轮**只**把两个产品文件**逐字节复制**进这棵树（`e02-apply-fix.sh`），其余源码保持隔离树原有字节。

### 5.1 实际执行的命令

| # | 命令 | 结果 |
|---|---|---|
| 1 | `sh scripts/e01-preflight.sh` | PREP bytes 48,114,843｜HEAD `fe665c3…`｜dirty 382｜端口 39417-39419 无监听｜清单行数 roots=4835 / repo_var=1277 / fixtures=12｜**修复前**与产品工作树的 src 差异：仅 4 个其他 lane 文件 |
| 2 | `sh scripts/e02-apply-fix.sh` | 两文件复制完成；`fix-application.txt` 记录三组 sha256（产品 / 隔离树前 / 隔离树后）；**修复后**剩余差异仍是那 4 个其他 lane 文件 |
| 3 | `sh scripts/e03-start-classic.sh` | host pid 352844，`Narralens listening on http://127.0.0.1:39417`（`classic-host.log`） |
| 4 | `nohup sh scripts/e03b-sample.sh &` | 2 s 采样 RSS/VSZ/线程/tree bytes（`resource-samples.txt`） |
| 5 | `node --import tsx scripts/e04-facts.mjs` | target-history 200 / migration-report 200｜target revision 1、control 0｜**comparison total_cost_usd = 0.0123，safe integer = false**｜资产字节与账本一致 `matches_ledger: true`｜**本轮前 materialization 行数 = 0** |
| 6 | `timeout 400 node --import tsx scripts/e05-materialize.mjs` | P1 401 / P2 403 / P3 202 / P4 202 / **P5 202**，随后轮询到终态（`materialize-run.json`，elapsed 6565 ms） |
| 7 | `timeout 400 node --import tsx scripts/e06-verify.mjs` | 产出 `verify.json`（下方 §5.2 全部事实） |
| 8 | `sh scripts/e07-stop.sh` | host stopped: yes｜PREP 48,114,843 → 52,553,381 B｜端口无监听｜三份守卫清单 diff **空**｜session token 已删 |

补记：上述命令以 `| tail` 截断输出，**管道退出码恒为 0**；脚本自身的成功标记（`proxy sha matches row: true`、
`materialize rows before this round: 0` 等）与「脚本抛错则写不出 evidence 文件」的事实共同充当退出依据
（`materialize-run.json` 与 `verify.json` 均在盘上）。

### 5.2 五个探针（`probe-p1…p5.json`、`settled-p3/p4/p5.json`）

| 探针 | 意图 | HTTP | 终态 |
|---|---|---|---|
| P1 | 无 session 凭据 | **401** `INVALID_SESSION` | — |
| P2 | 有凭据、错 Origin | **403** `ORIGIN_REJECTED` | — |
| P3 | 负控：3 段各 50 帧（记录需要 100 帧） | **202** | materialization `stale` + `["INVALID_RANGE"]`；Job `failed`；terminal_reason「Segment segment_3_1 needs 100 frame(s) but the bound span has 50」 |
| P4 | 负控：单段 100 帧（记录需要 300 帧） | **202** | materialization `stale` + `["INVALID_RANGE"]`；Job `failed`；terminal_reason「Segment segment_1_1 needs 300 frame(s) but the bound span has 100」 |
| P5 | **合法**：3 段各 100 帧 | **202** | materialization **`ready_for_adoption`**；Job **`succeeded`** attempt 1/3 |

### 5.3 产物事实（`verify.json`）

- 代理文件 sha256 `3cde58db6b8e23f5d24598385ff7bbd0af3af28f0adbb7e24bfe66e7e62ad6f7`（2,776,699 B），
  **与 materialization 行里记的 sha256 逐字节相等**（`proxy_sha256_matches_row: true`）；
- ffprobe：h264 / **1280×720** / `r_frame_rate=30/1` / `nb_frames=300` / yuv420p / **音频流 0 条**；
- **全解码 300/300 帧**（framemd5，无错无截断），源同样 300/300；
- PSNR：`y:44.100979 u:43.015493 v:42.574554 average:43.618433 min:41.856266 max:52.671770`（`psnr.log`）；
- 逐帧 YAVG：平均绝对差 **0.0247**、最大差 **0.055**（300 帧对 300 帧）——不是移位或重放的副本；
- 身份：盘上比较文件 sha `6c42fa75…`，`total_cost_usd = 0.0123`；
  **行里钉住的文本 == 用产品自己的 `comparison-identity.ts` 重算的文本**（2559 字符，`stored_equals_recomputed: true`），
  文本里 `total_cost_usd` 的值形态为 `"narralens.comparison-identity.total_cost_usd:0.0123"`（`stored_contains_marker: true`）；
  同一份比较喂给**旧** `canonicalJson` 仍然抛 **`CANONICAL_NON_INTEGER:0.0123`**；
- derived 树：只有 **1** 个文件（内容寻址），sha 同上。

### 5.4 账本前后（`facts.json` / `verify.json`）

- `job`：4 → **7**（本轮 +3：P3 / P4 / P5）；
- `materialization`：0 → **3**（本轮 +3，全部来自本轮）；
- `job_event`：9 → 18；
- 派生库（`derived`）仍只 1 个文件——第二轮渲染不会增文件（round D 在诊断副本上验过两次渲染字节完全相同）。

**注意账本里那 3 条历史 `failed` 的 materialize job**（`job_1fcd0411…` / `job_99e07a91…` / `job_181fe312…`）：
那是 **round D 的缺陷留下的孤儿行**（500 发生在建行之前，Job 已建、行未建）。
本轮修法把身份计算**前移到 `jobs.create` 之前**，就是为了不再产生这种行；
存量孤儿行**未回填、未清理**（按裁定：无回填、无迁移改动）。

### 5.5 资源与围栏（`resource-samples.txt`、`df.*.txt`、`ports.*.txt`）

- RSS 116,484 kB → 149,020 kB；VSZ 43,824,464 kB → 43,920,296 kB；**线程数恒为 12**；
- derived 字节在渲染后稳定在 2,776,699 B；PREP 总字节 48,114,843 → 52,553,381（增量即本轮产物 + 账本）；
- 磁盘 97% 使用率，前后仅差约 25.7 MB（与上面的增量吻合）；
- **收尾**：host 已 SIGTERM 停止；39417/39418/39419 **无监听**；session token 已删除；
  守卫清单（原本两个状态根 / 仓库 `var/` / fixture `d1-30s`）**前后逐字节相同**：
  `original-roots` sha `96dd497c…`（before = after）、`repo-var` sha `8fccb7de…`（before = after）、fixture 同样相同，
  **三份 diff 均为空**。

---

## 6. 与 round D 的关系：诊断副本证据 vs 修后真实产品证据

- **round D 的成功结果来自诊断副本**（`/tmp/nl011-roundd-diag`），它改的是
  `materialize-service.ts` 的两个调用点并**加了一个本地 helper**，属于模块注释明令禁止的「手搓变体」，
  因此**不能**当作产品修法，也不能当作产品证据；round D 在**生产路径**上的合法请求是 **500**。
- **round E 是修后真实产品证据**：改的是产品工作树里的两个文件（一个新增私有模块 + 一处三行的接线），
  **逐字节复制**进既有隔离树后跑，产品源码没有第二份变体。
- 两条路线的**字节级巧合**（round E 的代理 sha `3cde58db…` 与 round D 副本产物的 sha 相同）只能说明
  渲染是确定性的、内容寻址的，**不能**反过来证明 round D 的副本「等于产品」。

---

## 7. 授权边界与「没做什么」

- 只用了票里点名的路径：`/tmp/nl011-v2run.iwXHIy`（既有隔离根）、
  `docs/execution/nl-011-queue-recovery/`（本 lane 目录）。
- **未**跑四路联合、中断、浏览器、79 秒包；**未**跑全量套件；**未**下载任何资产；
  **未**在原本/共享根/生产库里跑任何东西；**未**启动 v2 runtime；**未**写任何 v2 行；
  **未**开启 v2 禁用入口（`materialize` / `comparison.replay` 在 v2 仍是**保留 403**，本轮的改动只在 classic 私有模块里，**没有**新增任何 v2 注册或路由）；
- 素材是既有隔离库里的**本地零付费**静音资产
  `var/migrations/mig_97c8152eb5304476a4d8d8a11e13e645/assets/visual-10s.mp4`
  （sha256 `38cc9e8b…`，3,376,451 B，`matches_ledger: true`）；
- 单 worker：生产常量 `PER_PROJECT_CONCURRENCY=1`，本轮每时刻只有 1 个 materialize job 在跑；
- **未改公共合同**、**未动其他 lane**、**未 push**、**未动 main**、**未 reset/stash**；
- 本报告**不含任何 token 副本**：session bearer 只存在于 0600 的 `.session-token` 文件里，收工时已删除。

---

## 8. 失败与 NOT_RUN（如实登记）

- 本轮**产品侧无失败**：`tsc` 0、新增测试 0、a6/a7 0、wave2/m3 0；两次变异**预期失败**并已登记；
- 变异 A 与 B 之后的**还原**已用 sha256 复核（`87e277d1…` / `2f1090fc…`），还原后测试重新全绿；
- **NOT_RUN**：
  - 全量 `pnpm check`（含 `vite build`、M5 headless、契约黄金）——未跑，避免与并行 lane 抢资源；
  - 浏览器用例、79 秒冻结包、四路联合、中断——**票明确禁止**；
  - v2 侧任何写路径——**票明确禁止**（v2 的 `materialize` / `replay` 仍为保留 403，缺口清单见 round D 回执 §7，本轮未变）；
  - 存量 3 条 round D 孤儿 failed job 的清理——**裁定为不回填、不迁移**，故未做；
  - 「分数成本的比较在**旧**行里存在」这一情形不存在（旧代码在 `canonicalJson` 处即抛），故无兼容面需要实测。

---

## 9. 证据清单与 SHA256

### 9.1 改动文件

| 文件 | sha256 | 说明 |
|---|---|---|
| `src/host/materialize/comparison-identity.ts` | `87e277d1d7699e15fdfa6b622dac581b66c35326bf1d182057f03b3b31767775` | 新增（私有模块） |
| `src/host/materialize/materialize-service.ts` | `2f1090fc79f598ac675d8a49b9d67c7224e57622ef3e3b8427db3afcf74fcf1a` | 接线 4 处（import / :227 / :248 / :691） |
| `tests/agent-driven/integration/nl-011-comparison-identity.test.ts` | `d44d413846e900d382ecea75beae74fc1b58832d08d430b7aebb0cd5e2dbd54d` | 新增测试（6 用例） |

### 9.2 本轮脚本（`docs/execution/nl-011-queue-recovery/`）

`nl011-re-e01-preflight.sh` `93156508…`｜`nl011-re-e02-apply-fix.sh` `48799a74…`｜
`nl011-re-e03-start-classic.sh` `d1cc2f98…`｜`nl011-re-e03b-sample.sh` `5bd8bc8f…`｜
`nl011-re-e04-facts.mjs` `2cbd0155…`｜`nl011-re-e05-materialize.mjs` `24f14a9f…`｜
`nl011-re-e06-verify.mjs` `acfa8028…`｜`nl011-re-e07-stop.sh` `5149e51a…`

### 9.3 证据文件（`docs/execution/nl-011-queue-recovery/round-e-evidence/`，36 份 + `logs/` 6 份）

- `fix-application.txt`（两文件的产品/隔离树前/隔离树后三组 sha256）
- `source-parity.before.txt` / `source-parity.after.txt`（隔离树与产品工作树逐文件 sha 对照）
- `src-diff.before.txt` / `src-diff.after.txt`（**剩余差异只有 4 个其他 lane 的文件**，见 §7）
- `facts.json`（账本前事实：job 4 行、materialization 0 行、比较文件 sha、资产 sha、`total_cost_usd = 0.0123`）
- `probe-p1…p5.json`、`settled-p3/p4/p5.json`、`materialize-run.json`
- `verify.json`（产物 sha、ffprobe、全解码、PSNR、YAVG、三条 job 行与事件、三条 materialization 行、身份对照、derived 树）
- `psnr.log`、`classic-host.log`、`provider-locality.txt`、`resource-samples.txt`
- `db.before.sha256` / `db.after.sha256`、`db-files.after.txt`、`df.before.txt` / `df.after.txt`、
  `ports.before.txt` / `ports.after.txt`、`prep-du.before.txt` / `prep-du.after.txt`、
  `original-roots.before.txt` / `original-roots.after.txt`、`repo-var.before.txt` / `repo-var.after.txt`、
  `fixture-d1-30s.before.txt` / `fixture-d1-30s.after.txt`、`git-head.txt`、`git-status-count.txt`、`ffmpeg.before.txt`
- `logs/`：`tsc-noemit.log`、`test-comparison-identity.log`、`test-a6-a7.log`、`test-wave2-m3.log`、
  `mutation-a.log`、`mutation-b.log`、`test-comparison-identity-after-restore.log`

---

## 10. 待 MAIN / Codex 裁定或确认的开放项

1. **私有形式里的标记串**：`narralens.comparison-identity.total_cost_usd:` 目前由实施者自定。
   它只影响**本模块写入的行的字节**，对旧行无影响；是否需要 MAIN 冻结这个字面量，请裁定。
2. **`generation_audit` 整体缺字段**：本模块把「缺 `total_cost_usd`」判为非法（422）。
   合同里该字段是 `number | null`（不是可选），所以这是按合同读；但若线上存在**历史比较根本不带该字段**的存量，
   需要 MAIN 确认「缺失 = 非法」而不是「缺失 = 按 null 处理」。**本轮未能验证**是否存在这类历史比较
   （隔离库里只有一份比较文件）。实现里缺失走的是**拒绝**分支。
3. **CLI/接口面**：目前只加了 `details.reason = INVALID_TOTAL_COST_USD:<原因>`，**没有**新增错误码、
   **没有**改对外错误码。若 MAIN 希望把「非法成本」暴露成一个可枚举的原因，需要另开一张公共合同票。
4. **存量孤儿 job**：round D 留下的 3 条 `failed` materialize job 未清理（无回填/无迁移）。
   是否需要一次性运维清理，请裁定。
5. **v2 缺口未变**：`materialize` 与 `comparison.replay` 在 v2 侧仍是保留 403（round D §7 的缺口清单），
   本轮按票**未**开启任何 v2 入口；round E 的证据**只覆盖 classic 路径**。
6. **独立复核**：本轮结果**未**经独立复核；按 lane 约定，本实施者**不签**独审结论与阶段 PASS。

---

## 11. 自签边界声明

- 本文件是**实施者的实跑回执**，包含实际命令、实际退出码、证据文件与 SHA256；
- **不自签独立外审**，**不自签任何阶段 PASS**，**不代签 MAIN 的验收**；
- 上表 §8 的失败与 NOT_RUN 已如实登记，**没有**把未跑的部分写成已跑；
- §10 的开放项**保持开放**，等 MAIN/Codex 裁定。
