# NL-011 独立复核与当前跟进

日期：2026-12-10  
范围：NL-011 v2 materialize/binding seam，只读审查；不覆盖 NL-011 全项结论。

## 独立复核快照

独立复核者返回 **BLOCKER=0 / MAJOR=1 / MINOR=2**。复核未运行测试、未访问 DB 或证据库。复核快照哈希：

| 文件 | SHA-256 |
|---|---|
| `tests/agent-driven/integration/nl-011-v2-materialize-bindings.test.ts` | `87b3256d22a3a8bfa668d99eaa5c18a7a3532d4f376c810e15534fb18515c586` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-isolated-host.ts` | `dacdfdf4f62a67c1b6a85c65edbbeed769f84817fd3895f93942ee19a1957ef6` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts` | `25dd7b89ec48c876d3b3087c7451388d9f1fb5c1bb2684a2c2f8f1cccb52e593` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts` | `ec0f88335468d43fb54a8311f0af4ed3b005fef9dff755817fa1d4ef8f540028` (文件在审查过程中变动，结论只针对该末次快照) |

## 发现

### MAJOR：负控原因必须唯一归因于绑定拒绝

复核快照中的 `judgeMalformedBinding` 只要求 Job 失败、materialization stale、任意 blocking reason 非空以及产物/项目状态正确。这样源漂移、素材失效等无关错误也可能被认成绑定负控成功，无法证明生产 BindingService 的一对一约束实际执行。

### MINOR：正控缺少逐 clip 映射断言

正控只验证绑定数、总帧数、plan clip 数量和 hash 长度。还需逐项核对 `segment_id`、`asset_id`、`asset_sha256`、源帧/时间线半开范围与顺序。

### MINOR：素材 requirement 到 asset 的语义匹配未覆盖

样本中的 `asset_requirement_ids` 为空，当前驱动依据 eligible 与时长分配素材。独立复核将其列为未覆盖范围，而非当前 D4.1 / BindingService 合同下已证实的生产缺陷。若要宣称语义匹配已验收，需先补充明确合同和测试。

## MAIN 对当前工作树的跟进检查

独立复核返回后，工作树中的 verdict 已新增 `UNSUPPORTED_EDIT` 与 BindingService 一对一拒绝文本判定；`nl-011-v2-host-verdicts.test.ts` 也已新增“其他 stale/failed 原因不得通过”的控制。该更新快于独立复核快照，**需要独立复审确认，不等同于 MAJOR 已关闭**。

当前正控测试仍只断言 `plan.clips` 数量、总帧数和 hash 长度；未逐 clip 比对上述字段，故该 MINOR 仍开放。

## 收口条件

1. 负控 verdict 必须把实际 proposal segment 数与 Job 错误文本中的 N 对齐；并用无关失败负例证明确切拒绝原因是 `N segment(s) / 1 binding(s)`。
2. 正控用真实生产 Binder 与 NativePlanBuilder，逐 clip 比较 proposal/binding 到 plan 的字段和值与顺序。
3. 说明 `asset_requirement_ids` 语义匹配属于本轮范围还是明确列为未验收边界；不得将当前 evidence 夸大成语义匹配已通过。
4. 为以上测试和 driver/verdict 修正获取一份固定快照的独立复审。候选 g 的失败证据继续保留，不得重跑或覆盖。

## 候选状态边界

Candidate g 的冻结 EXECUTE 失败及日志仍是历史事实，不能改写为通过。新候选须具有全新身份；先完成聚焦测试、类型检查与未冻结 PLAN，再决定是否执行一次受控捕获。当前 MAIN 检查时未找到可确认的 h candidate 目录或捕获，不据此声称 NL-011 通过。
