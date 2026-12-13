# TITLE_BINDING_FROZEN_REPORT — NL-010 · 交付标题接缝（首次可证标题的冻结）

任务 `task_ea98ba59ebeb` / 派单 `ctx_8e1a32e5a8c5` / 终端 `term_5f6f64c0e980727842b19aab504a4e54`，
lane：PRODUCT。工作树 `/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`，
分支 `agent-driven/main-a-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。

上一票：`task_86190ccc0a1b`（历史标题的**证明**），报告 `docs/execution/nl-010-services-delivery/TITLE_DELIVERY_BINDING_REPORT.md`
（sha256 `df666a8d614660a278ef274a64cfb6efa0b6ce08bebc4be69d5e4c0ee96e7425`）。本票在其**证明链**之上加一层**冻结**。

本轮**未做任何 git 写入**（无 commit / push / reset / stash / branch 改动）；用户与其它 lane 的 dirty 工作原样保留。
**本报告不自签独立外审，也不声明任何阶段 PASS。** 文中「实测」只覆盖 §6 列出的命令；其余结论留给 MAIN 与 Codex。

---

## 1. 裁决与语义

### 1.1 裁决（来自独立复核）

复核确认：真实 79 秒旧 Job 的**原始库在本机磁盘上**，而它的**原始确切闭环（closure）里没有标题** ⇒
那一次的**派生标题是正确结果**，不是缺陷。

由此得到的裁决是：**一次交付首次可证的标题，必须与那次交付的版本绑在一起而稳定下来**；
它不能因为**后来对同一简报版本又答了题**、或**无关的 head 变化**而丢失。

### 1.2 这一票实现出来的语义

| 情形 | 标题来源 | 说明 |
| --- | --- | --- |
| 交付结算时**证到了**标题 | 该标题（冻结） | 写进这次交付**自己的 receipt**；之后简报版本的 closure 再动，也**不丢** |
| 交付结算时**没证到**（旧包） | 派生标题 | receipt 里**没有** `title_binding` 字段；读取时按老办法走证明链，链不成立就是派生标题 |
| 冻结了标题、但读取时行对不上 | 派生标题 | 冻结绑定必须属于**这一个**交付（`run_id` + `input_digest` 对上交付尝试行），且行本身仍是创作者自己的确认 |

两条读法**从不混用**：有冻结绑定就用冻结绑定（并对它指名的那几行不可变行做复核），没有才走证明链。
**没有证明就是关于这次交付的事实，绝不是关于创作者的说法。**

### 1.3 为什么「读时不以当前 heads 重算覆盖」是被满足的

- 冻结绑定里记的是**精确版本**：`intake_id` / `intake_version` / `question_version` / `answer_version`。
- 读取时用这些版本去读**不可变的行**（`readTitleFactAtVersions`），而不是查任何 head。
- 归属校验用的是**不可变的交付尝试行**（`run_id`、`input_digest`），不是当前状态。

---

## 2. 保存点：为什么是交付自己的 receipt

### 2.1 选中的保存点

**`job.provider_receipt_json`**（kind `local.snapshot-delivery@1`）新增一个**可选字段** `title_binding`：

- 它由结算在**写终态的同一次事务/同一次写**里落盘；
- `readAuthorised` 读它时会**比对前后一致**（既有机制），所以它本身是只写一次、可校验的事实；
- 它**跟着这次交付版本走**——交付的 receipt 就是交付版本的载体；
- **不需要改任何 schema**：`job` 表没有 payload 列，而 `cp_a0_artifact_version.kind` 有 CHECK 约束，加不进一个标题槽位。

### 2.2 被否掉的替代方案（连同否的理由）

| 替代 | 否的理由 |
| --- | --- |
| 在 `cp_a0_step_attempt` 上加一列存标题 | `cp_a0_step_attempt` 的可变列只有 `state / job_id / output_artifact_id / output_version / updated_at`；加列=改 schema，且 step attempt 不是交付版本的载体 |
| 在 `cp_a0_artifact_version` 上加标题槽 | `kind` 有 CHECK 约束，装不下另一种记录形状 |
| 新建一张「交付标题」表 | 多一张表=多一份 schema 与多一份并发读；而标题是**交付自己的事实**，交付自己的 receipt 就是它 |
| 在读取时重算当前 head 的标题 | 正是被裁定的旧现象：无关的 head 变化会让一次**已经做完**的交付丢掉标题 |
| 把标题写进交付物 manifest / 公开包 | 属于改交付物本身与旧包，超出「只改 handoff 标题区」的边界 |

### 2.3 旧包为什么天然不受影响

旧 receipt 的键是 `kind, manifest, object_id, package_id`（§6.3 实测输出），**没有** `title_binding`。
读取端用**严格键集形状检查**（`readDeliveryTitleBindingFact`）判定：键集对不上 ⇒ 没有绑定 ⇒ 走老路。
所以「旧无证包照旧」不是靠特判旧包，而是靠**新字段的缺席**。

---

## 3. 共享文件的最小边界

本票**没有**改任何冻结的公开合同（`contracts/*.schema.json`）、没有改任何 `cp_a0_*` schema、没有动
`src/host/delivery/*` → `src/host/agent-driven/*` 的分层方向（依赖方向仍是 agent-driven → delivery）。

| 文件 | 本票碰的部分 | 说明 |
| --- | --- | --- |
| `src/host/delivery/delivery-title-binding.ts` | **整文件（我自己的新文件）** | 冻结绑定的类型、严格形状读、`titleBindingForExecution`（结算侧）、`resolveDeliveryTitleBinding`（读取侧）、以及上一票的证明链 |
| `src/host/agent-driven/created-task-store.ts` | **2 处**：`RenderedTaskFact` 增加一个可选字段 `title_binding?`；新增 `renderedDeliveryFact()` 构造器 | 缺字段即缺事实，旧 receipt 与新 receipt 靠**形状**分辨 |
| `src/host/agent-driven/created-render-processor.ts` | **3 处独立 hunk**：两条 import、一个私有方法 `#titleBindingOf`、`#commit` 里构造 fact 的一行 | **在附件读的 `readAuthorised` 之外**（该函数属附件 lane，本票未改其一行） |
| `src/host/agent-driven/creation-application.ts` | **2 处**：私有方法 `#deliveryReceipt(jobId)`（第 436–441 行，从 Job 账本读 `provider_receipt_json`）、`titles.resolve`（第 594 行）把 receipt 交给解析器 | 读取侧接线 |
| `tests/agent-driven/integration/delivery-title-frozen.test.ts` | **新增**（我自己的文件） | §5 的 4 条用例 |

**`created-render-processor.ts` 里本票的 hunk 的确切位置**（磁盘当前字节，行号）：
第 22 行与第 25 行两条 import；`#titleBindingOf` 是第 178–183 行的独立私有方法；
`#commit` 里的一行是第 193 行 `const fact=renderedDeliveryFact({...},title),proof=Object.freeze({});`。
附件 lane 的 `readAuthorised` 在第 234 行起，**本票未改其一行**。该文件的其余 diff 属附件 lane，未计入本票。

---

## 4. 旧现象的负控（先冻结，再实现）

**旧现象**：一次交付把标题读成「当前 closure 里有、就拿来用」，所以**同一简报版本上多答一道无关题目**，
那次交付的标题就变了。

**负控（frozen negative control）**：`tests/agent-driven/integration/delivery-title-frozen.test.ts` 第 2 条用例
——「gives the derived title to a delivery that froze none」：

1. 先让整条链**证得到**标题（closure 未动）；
2. 在**同一个简报版本**上加一道**无关题目** ⇒ closure 摘要移动 ⇒ 证明链不成立；
3. 断言：该交付（**没冻结过**）的标题回到**派生标题**，note 里出现 `标题来源：由交付信息派生。`。

这条用例证明的是**旧行为没有被悄悄改变**：没有冻结过的东西，仍然按老办法读，仍然会在 closure 移动时退回派生标题。
它与第 1 条用例成对：**冻过的不丢，没冻的不变**。

---

## 5. 新增测试（4 条，全绿）

文件：`tests/agent-driven/integration/delivery-title-frozen.test.ts`
（真实 sqlite store、真实 `FixedWorkflowService`、真实 closure 摘要、真实 `deliveryReceiptBody` 落盘；
测试里的 fact 用**生产构造器** `renderedDeliveryFact(...)` 造，与结算路径同一条代码）。

| # | 用例 | 断言要点 |
| --- | --- | --- |
| 1 | keeps the title it froze, when the closure of its brief version moves | 冻结绑定字段正确；加无关题目后 closure 摘要**确实移动**；**链单独读已是 null**（证明链确实失效），而**带 receipt 的读仍返回冻结的标题**；note 首行是所选标题且含 `标题来源：创作者自述。` |
| 2 | gives the derived title to a delivery that froze none | **负控**（§4）：链失效 ⇒ 派生标题；note 含 `标题来源：由交付信息派生。` 与 `成片交付说明` |
| 3 | gives each of two deliveries its own title, and keeps both | 两次交付（不同简报版本、各自标题）各留各的标题；A 的链单独读为 null 但 A 仍保有自己的标题 |
| 4 | reads the same title when the delivery is opened again | **重开**：closure 变化前后各读一次 note，markdown 与 `handoff_digest` **完全一致** |

---

## 6. 实测：命令 / exit / 日志 / SHA256

### 6.1 类型检查

```
$ pnpm exec tsc --noEmit
```

**exit 非零**：7 个错误，**全部不在本票碰过的文件里**，也不在本票新增的文件里：

| 文件 | 错误数 | 归属 |
| --- | --- | --- |
| `tests/agent-driven/integration/nl-011-a5-shared-admission-startup.test.ts` | 6（TS2345 / TS2339 ×4） | 未跟踪文件，mtime 23:26，**NL-011-A5 lane**，非本票 |
| `tests/agent-driven/product/explainer-authored-causal-label.test.ts` | 1（TS2353 `omitAuthoredTexts`） | 未跟踪文件，mtime 23:55，**D-02 lane**（本票运行期间被改写），非本票 |

本票的四个生产文件与测试文件**零错误**。

### 6.2 聚焦测试（本票 + 上一票的相关用例）

```
$ pnpm exec vitest run \
  tests/agent-driven/integration/delivery-title-binding.test.ts \
  tests/agent-driven/integration/delivery-title-frozen.test.ts \
  tests/agent-driven/integration/title-frozen-run-closure.test.ts \
  tests/agent-driven/integration/title-run-binding.test.ts \
  tests/agent-driven/integration/delivery-handoff-ui.test.ts
```

**Test Files 5 passed (5) / Tests 10 passed (10) / exit 0**（duration 324.52s），日志
`var/live-title-binding-check/logs/vitest-frozen-sweep.log`
（sha256 `cafbbe5cbb300b5e486178166d2bf6eb8938a601374d135112f0277f1e44eea3`）。

单文件复跑：

```
$ pnpm exec vitest run tests/agent-driven/integration/delivery-title-frozen.test.ts
```

**Test Files 1 passed (1) / Tests 4 passed (4) / exit 0**（在改用生产构造器 `renderedDeliveryFact` 之后复跑）。

### 6.3 真机对照探针（真实旧库，只读副本）

```
$ pnpm exec tsx var/live-title-binding-check.ts
```

**exit 0**，日志 `var/live-title-binding-check/logs/probe-2026-12-09T0000.log`。
探针把真实库**先复制再打开**（`readOnly`），**没有向真实旧库写任何行**，也没有重渲。

实测要点（原文见日志）：

```
live  /home/administrator/.local/state/nl010-live-d43749afa54e/runtime/host.sqlite
  sha256=c949af83ae8b3b34d291706e0bb168f264a6b0f9d92134d613d4e9d1e0818777 bytes=1064960
copy  .../var/live-title-binding-check/store/host.sqlite
  identical: true
```

```
the receipt of that job carries a frozen title binding: no
receipt keys: kind, manifest, object_id, package_id
binding: null
  run_id=run-43739bfc-f69a-4bb7-936c-be344ccbf215 attempt=1 plan_version=1
  plan.input_digest=24dc222b91ff6b392c93219438f056a427da42b95718a8f67144c26d97f35251
  confirmation channel=trusted_ui purpose=run.authorize actor=local-owner
  decision intake=intake-6d38a2ba-d495-4bd9-8ab3-67e4147fc460 version=2
  recomputed closure digest=24dc222b91ff6b392c93219438f056a427da42b95718a8f67144c26d97f35251
  -> the closure carries no 'title-candidates' question: no title to prove

title_source: derived
# 成片交付说明 · project_d0d9e3eae3eb4169b24b0b0c382d3b3f · 1920×1080 · 30 fps
标题来源：由交付信息派生。
```

即：**旧包在新读法下仍然是派生标题，未被改变**——与 §1.1 的复核结论一致。
该库中成功的交付尝试共 1 条，就是这一条；逐条探针结果见同一日志。

### 6.4 产物 SHA256

| 产物 | sha256 |
| --- | --- |
| `src/host/delivery/delivery-title-binding.ts` | `ac1a673ae7ac47a7ac45581c7266b9719cb9f671c8f5366583314fbd0c8410e8` |
| `src/host/agent-driven/created-task-store.ts` | `47bfd7bea362490563ffb4ad669a74c05111d63fa88d10b55aa0810a692cc7cd` |
| `src/host/agent-driven/created-render-processor.ts` | `6b905e6775f1e8e42d4dee6c7d7b4fd56471f235412508bfc852631751837a4e` |
| `src/host/agent-driven/creation-application.ts` | `bf8b19c8bb1d41920b106398a287481878f0390a01614a493be3d814e0fab4e3` |
| `tests/agent-driven/integration/delivery-title-frozen.test.ts` | `76e12383932659431dffd03f8c7be4144c67728b269fbff11195f3a6411f8d79` |
| `var/live-title-binding-check.ts` | `ec38dd830531b98ceb93a3bb0e540a8f16f20f033abaf8205bbcd7289f768b7a` |
| `var/live-title-binding-check/logs/probe-2026-12-09T0000.log` | `a995658be69ce1853ba9be85df6a003b1a75818ce1e50ef217e62b2f28f19279` |

（`created-render-processor.ts` 与 `creation-application.ts` 的 sha256 是**当前工作树字节**，
其中含其它 lane 的未提交改动；本票 hunk 的位置见 §3。）

---

## 7. 失败与 NOT_RUN（如实记录）

| 项 | 状态 |
| --- | --- |
| `pnpm exec tsc --noEmit` | **非零**：7 个错误，全部在其它 lane 的未跟踪文件里（§6.1）。本票文件零错误 |
| 聚焦 5 文件 vitest | 全绿，10 tests，exit 0 |
| 本票新增 4 条用例 | 全绿，exit 0 |
| 真机探针 | exit 0（旧包读作派生标题） |
| **全量测试套件** | **NOT_RUN**（`AGENTS.md` 第 160 行：重型/全量须 MAIN 资源预约；本 lane 不得自行跑全目录广域扫描） |
| **ffmpeg / 重渲 / 头部渲染用例** | **NOT_RUN**（同上；且本票明确**不重渲**，也**不向真实旧库写行**） |
| **浏览器 / UI 路由用例** | **NOT_RUN**（同上） |
| L2 / L3 / R6 阶段 | **NOT_RUN**，不属于本 lane 放行范围 |

---

## 8. 交给 Codex / MAIN 的事项

1. **裁定留档**：§1.1 的裁决（首次可证标题与交付版本绑定、旧包照旧）请 MAIN 确认口径；
   上一票报告 §6 第 1 条已由「待裁定」改为指向本报告。
2. **最小边界**：§3 的共享文件改动面（`created-task-store.ts` 2 处、`created-render-processor.ts` 3 处独立 hunk、
   `creation-application.ts` 2 处）请复核是否可接受；本票**未**碰附件 lane 的 `readAuthorised`。
3. **`title_binding` 是交付 receipt 的新可选字段**：它会出现在**新**写的交付 receipt 里
   （`job.provider_receipt_json`）。若公共合同文档要登记这个字段，需要 MAIN 指示落点（本票未改任何
   `contracts/*.schema.json`，也未改 `cp_a0_*` schema）。
4. **其它 lane 的 tsc 红灯**（§6.1 两处）请转交对应 lane；本票未去动它们。
5. **独立复核**：按 lane 约定，Codex 接手实现的候选也须由**未参与者**独立复核；本票**不自签**外审。
6. **未放行**：本票**只完成**产品侧实现与聚焦实测，**没有**任何阶段 PASS 的主张。
