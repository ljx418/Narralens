> 2026-12-15 执行口径以 [现行计划](project-plan.json) 和 [分工机制](13_PARALLEL_CREATIVE_DELIVERY_SPEC.md) 为准。以下旧排期、派发和待裁决描述仅供追溯。MAIN 维护内部架构与来源规范。缺证的历史时间保持 UNKNOWN，新运行采集真实事件。NL-013 仅在有可复现的 V2 依赖时阻塞对应操作。先做 V2 功能初验，NL-014 保留全范围集中验收，之后集中优化视频、风格、图例与章节。

# NL-013 阻塞决策与答案规格 R1

日期：2026-12-15（Asia/Shanghai）
性质：解释当前阻塞并收集权威来源/项目裁决；不授权 Host、T-A2、PLAN、freeze、EXECUTE、H5、Route B、下载、GPU 或候选写入。

## 为什么现在停住

R2 不通过不是“Agent 还没修完”或“检查次数不够”。问题分为两类：

1. **上游语义没有唯一答案。** 来源文档同一章节内互相矛盾，部分节点/产物/授权没有定义。候选作者或 MAIN 若自行猜测，可能把错误执行路径、伪造授权关系写成规范数据。
2. **候选封包也有可修的完整性错误。** 8 个 `validation/__pycache__/*.pyc` 在目录内却未入 SHA 清单；冻结时间戳比审计时钟晚。即便修好这些打包错误，语义门仍不通过。

权威审计：`NL013_MATRIX_FULL_REBUILD_MAIN_AUDIT_R2.md`。此前逐项 triage：`NL013_MATRIX_SEMANTIC_GAP_MAIN_TRIAGE_R1.md`。R7 说明局部结构检查不能证明语义闭包：`NL013_R7_REMAINING_SEMANTIC_GAP_AUDIT_MAIN_R1.md`。

## 必须回答的语义项

| ID | 现在实际看到的内容 | 需要的明确答案/材料 | 未回答时处理 |
|---|---|---|---|
| D-01 · Host 主成功路径 | 权威 R2 §5.2 的显式成功边只让 W-01 的 6/10 节点可达；同一来源 §10 声称 10/10 可达。MAIN R6 连续路径只是派生解释，不能覆盖原文。 | 有权来源维护者给出修订版；列出每条权威成功边的 `edge_id/from/to/type/source_occurrence/guard`，解释如何从入口到达全部必需节点；明确修正 §10 或 §5.2 中哪一项。附旧版与新 SHA、变更理由。 | S-02 FAIL；不得据派生路径继续做候选。
| D-02 · 历史终点 | `H-END`、`H-STOP` 是可达分支终点，但来源没有说明它们是成功结束、失败停止、取消还是仅历史记录终止。 | 分别给出 `node_id / source_occurrence / terminal_class / user-visible meaning / allowed predecessors / allowed successors / evidence`。若来源无法确定，显式保留 UNKNOWN。 | S-02 FAIL/OPEN；不得按名称推断。
| D-03 · 产物唯一来源 | 多个 artifact 没有唯一 origin；`STOP_RECORD` 有两个 producer，身份尚未解析。 | 给出 artifact 全表，每条含 `artifact_id / producer_node_or_external / producer_occurrence / consumer_nodes / handoff_event / evidence / source_sha`。多 producer 若确实合法，写清互斥条件和具体运行身份，不要强行压成一个。 | S-03 FAIL；无法证明输入如何产生和流转。
| D-04 · Host 边判定条件 | 16/16 条 Host 边没有来自权威来源的 guard。 | 每条 `edge_id` 需要 `typed_inputs / predicate / true-result / false-result / precedence / source_occurrence / source_sha / positive witness / negative witness / unknown-missing-drift behavior`。同一分支集合必须证明互斥且穷尽；未知值走明确唯一的 fail-closed edge。 | S-03/S-05 FAIL；不允许把作者提议的 guard 当事实。
| D-05 · 授权缺失的停止路径 | 7 个 authority 中有 5 个来源未登记缺失、失效或越域时对应的停止边。 | 逐 authority 给出 `authority_id / subject / action / object-scope / valid-scope / invalid-or-missing condition / unique stop edge_id / source_occurrence / evidence`。 | S-04 OPEN；不得由通用原则自行补边。
| D-06 · 授权时间真实性 | 所有 authority 的 action/effective/expiry time 均为 UNKNOWN。 | 提供可审计的签发、生效、失效/过期与消费事件原件/事件ID、时区、时间来源、SHA 和先后证据。若实际没有记录，直接写 `UNKNOWN_NO_SOURCE_RECORD`，不要估算或反推。 | S-04 OPEN；真实授权时点仍未知，涉及分支继续停止。
| D-07 · 决策表的完备性 | P-02/P-03/P-04 存在重叠；P-01/P-02/P-02D/P-03/P-05 有未分类输入；P-02/P-03 存在多个失败出口。 | 每行给出 `partition_id / input-domain / included witness IDs / excluded witness IDs / predicate / precedence / single success-or-stop outcome / unknown behavior / source_occurrence / positive-negative witnesses`。证明域之间两两不重叠、总体覆盖合法输入，所有失败/未知只有唯一停止结果。 | S-05 FAIL；不能通过删掉冲突 witness 或随意设置优先级解决。

## 候选完整性项（与语义裁决分开）

- R2 审计时，84 个文件出现在 `SHA256SUMS.txt`；目录还有 8 个未列出的 pyc。下一轮只能在新隔离目录按明确纳入规则构建；生成后对目录逐文件做集合差，确保清单没有漏项、幽灵项或自指错误。不要改写 R2 原件。
- `FREEZE_STATE.json` 的 `2026-12-13T12:00:00Z` 晚于 MAIN 当时的 `10:38:40Z`。新冻结必须来自真实系统时钟，并在冻结前后捕获时钟与文件清单；禁止手填未来时间。
- 完整性修复不能代替 D-01…D-07 的来源答案。两类均通过后，才可一次重建 S-01…S-09 并申请独审。

## 谁需要给答案

- **来源事实和规范路径**：应由原规范文件维护者修订；内部规范由 MAIN 负责，外部事实保留证据边界。
- **无法从来源恢复的产品语义**：由有权项目所有者作明确、有限范围的决策。决策须写明依据和适用边界，并生成一份正式 disposition；不能覆盖已有历史事实。
- **授权时间、实际执行结果**：只接受直接证据。即使项目所有者回答“可以”，也不会自动生成过去的签发/生效时间或一次真实运行结果。
- **候选生成与验证**：只在来源修订/决策完成后由单一 Writer 按新票实施；MAIN 复核冻结包，未参与者独审。

## 可直接复制的答复格式

每个 D 项单独填一份；可以选择保留未知。源文件修订和产品语义裁决要明确区分。

```yaml
item_id: D-01
mode: source_revision | owner_semantic_decision | retain_unknown
source_owner: "姓名/角色；未知则写 UNKNOWN"
decision_authority: "姓名/角色；未知则由 MAIN 指派"
source_ref: "正式来源路径或裁决记录"
source_sha256: "新来源 SHA；retain_unknown 时可留空"
rows:
  - source_occurrence: "原文行号/稳定 ID"
    canonical_value: "明确的节点、边、类别、谓词或时间结论"
    rationale: "为何这是规范解释及其适用边界"
    evidence_ref: "直接证据路径/事件 ID"
unresolved_rows: []
unknown_policy: "若证据不足，写 UNKNOWN 并指定唯一停止行为"
```

只回复“批准继续”不足以消除这些阻塞，因为它没有给出 D-01…D-07 的实际值、来源依据或未知项处置。可以先回复 `retain_unknown`：这会明确决策并保留安全停点，但不会让 NL-013 门通过。

## 后续门与成本

| 路线 | 动作 | 工作量/成本 | 风险/结果 |
|---|---|---|---|
| A · 权威修订（建议） | 指派原来源 owner，修 D-01…D-07，发布新 SHA；随后新候选全门验证、MAIN 冻结、独立复核 | 约 1 个来源整理/裁决包 + 1 个候选重建与全门验证包 + 1 次独立审查；具体工时取决于原始来源能否恢复 | 语义风险最低；完整保留历史及可追溯性 |
| B · 有权项目决策 | 对确属产品意图而非历史事实的字段，项目所有者出有边界的 disposition；事实/时间缺证的字段仍 UNKNOWN；之后同样新建候选 | 约 1 个决策包 + 1 个候选全门包 + 1 次审查 | 决策可较快；若把意图误当历史事实会污染模型，因此必须分字段、分来源 |
| C · 保留未知并暂停 NL-013 后继 | 先处理独立 NL-011 冻结/证据工作，不建新矩阵候选，不跑 Host/T-A2 | 无语义重建成本；NL-013 后继与 NL-014 就绪时间顺延 | 不引入臆测；仅在存在实际依赖时影响相应 V2 操作 |

工作量以交付包计，不承诺无证据的日历工期。D-01/D-02/D-03/D-05/D-06 不能由代码作者猜；D-04/D-07 可在权威语义明确后由候选验证器机械校验。NL-011 可在不触碰受限运行操作的前提下继续做冻结与证据复核。NL-012 与 NL-014 的具体门列于主状态及项目总览。
