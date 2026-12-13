# NL-011 / NL-013 跨工作树状态对账

日期：2026-12-13（Asia/Shanghai）  
性质：只读证据归档与计划状态校准；不构成阶段接受、实现放行或人工验收。

## 范围与工作树

- 计划维护工作树：`C:\workSpace\videoWorkLine\Narralens`，branch `migration/m2.2-coordinator-persistence`，HEAD `5bfd7ac68990ea59b5ecb89daeaab958ed5a17a8`。
- 较新阶段证据来源：`C:\workspace\videoworkline\Narralens-agents\main-integration`，branch `agent-driven/main-a-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。
- 两个工作树均存在既有未提交变更；本次未重置、清理、暂存、提交或推送。下列证据仅以文件字节和摘要对账，不表示两个工作树已合并或其全部变更已集成。
- 来源工作树中与本报告相关的文件均为未跟踪文件；本次在计划维护工作树中按原相对路径复制，复制前后逐字节复核 SHA-256。来源文件未被修改。

## 已归档的较新证据

| 来源文件 | SHA-256 | 复核范围 |
|---|---|---|
| `docs/execution/nl-011-queue-recovery/round13-evidence/NL011_R13_ATTRIBUTION_CORRECTION_AND_TWO_FOCUSED_REPAIRS_RECEIPT_R1.md` | `784792095ade60ceb71d88b9ebba779d117ca472aeefc6f17041a6387cf75388` | R13 两项 mutation 定点修复回执 |
| `docs/execution/nl-014-consolidated-acceptance/NL011_R13_MUTATION_REPAIR_INDEPENDENT_REVIEW_R1.md` | `4ad32d381e8efa164119b4ec1f4c1db1c15bc5dcaa16abaa7aa2800ef1138f37` | R13 窄项独立复核：B0/M0/m0；82 个去重 mutation ID 的窄项归因结论 |
| `docs/execution/nl-014-consolidated-acceptance/NL011_H5_R11_INDEPENDENT_REVIEW_R1.md` | `6c4de0bba176449669022742dabb3ae6a64eb0207ae3aabeda891f2afe2eac39` | R11 稳定输入窗口与 H5 总体未通过范围；不是 H5 执行通过 |
| `docs/execution/nl-014-consolidated-acceptance/NL013_B2_PRODUCER_PARTITION_IMPLEMENTATION_PLAN_R8.md` | `056c2699e8f4aab8b93127275241c4de760342cb3ca021c2e6e368c602f52bd1` | R8 完整计划候选 |
| `docs/execution/nl-014-consolidated-acceptance/NL013_B2_R8_INDEPENDENT_REVIEW_CODEX_R1.md` | `95e01198d8573805e6b8b8c8ece90fe08aafa7986092ec56a48c130a4776635a` | R8 独立复核：NOT PASS，B1/M0/m0 |
| `docs/execution/nl-014-consolidated-acceptance/MAIN_COORDINATION_NOTES.md` | `53912dc0ef93c1c8118bd0376b510c2bd9ad3b749d39aef72cb7c63726d2ba2e` | R8 候选写作依赖的 MAIN 历史协调记录，止于 §105 |

R13 证据目录当前包含 11 个数据文件及 `SHA256SUMS.txt`。目录内清单引用的 11 个证据文件已逐项校验通过。清单另外引用两份实现工作树测试源码（`tests/agent-driven/integration/nl-011-v2-materialize-bindings.test.ts`、`tests/agent-driven/integration/nl-011-v2-preview-receipts.test.ts`）；本计划维护工作树内不存在这两份源码，本次没有复制或集成，因此从计划工作树执行整份清单时这两项无法读取。两份源码在实现工作树中存在，当前 SHA 分别为 `37a3031ca81406422e003ca94951b51dee56984d0ec46e28ec364ab55fda0859` 与 `a6b4644485c610d6ead24de1f307d5cf4f5cb374849a8a293ded77bfec0baea7`，均与清单一致。当前结论是“目录内证据哈希通过；测试源码仅在实现工作树校验通过、未集成到计划工作树”，不可称计划工作树整份 R13 清单全绿或两个工作树已合并。

## 状态校准

### NL-011

R13 的两项 mutation 修复、恢复检查和严格去重归因获得窄项独立复核通过；这补充并更新了旧计划中停在 R8/R9 的 mutation 子项状态。R11 报告中的 mutation attribution 重大问题应作为历史发现保留；R13 只对其明确覆盖的两个 mutation 和 82 项去重汇总提供后续证据。

**NL-011/H5 阶段仍未关闭。** R11 报告明确指出 H5 candidate / NL-011 未运行或未通过；R13 复核也明确不签署 NL-011、H5 或 NL-014。当前尚无一份把 R13 窄项结果、R11 发现、完整 readiness 来源闭包、tool 身份及 H5 门槛合并后通过独审并获 MAIN 接受的阶段候选。因此保持 H5 `NOT_RUN` / `NO-GO`，不得据 82/82 宣称阶段通过，也不得把旧 R10 名称视为已经进入或完成。

### NL-013

R8 计划为 SHA `056c2699…f52bd1` 的候选；独立复核绑定同一候选，结论 `NOT PASS — B1/M0/m0`。BLOCKER 是冻结的起草前矩阵独审门没有满足：候选承认回执缺失，却仍将起草节点标为完成；DAG 未将 MAIN 处置建模成明确外部输入。复核明确不接受追溯性放行，不授权 T-A2 或 Host 写入。

按用户已批准的推荐顺序，不选择追溯例外；在编制新计划前，先实际完成并接受冻结合同要求的起草前矩阵独立复核，之后才可起草后继候选。R1/R2/R5/R6.x/R7/R8 及各自复核保持原样。NL-013 不得根据局部候选或较早 R6 票宣称 S-02、全矩阵或阶段通过。

### NL-014

集中验收 HTML 仍为草稿。NL-011 与 NL-013 的技术状态稳定、计划映射一致，且架构/代码地图/Draw.io 按真实实现更新并独立复核之前，不交付正式人验邀请；`human_acceptance=false`。

## 下一动作

1. 以本报告和归档冻结证据更新统一项目计划；保留 R8/R9、R11/R13、R1…R8 各候选的历史结论和范围，不抹平状态差异。
2. NL-011 先形成一份统一的当前 readiness 输入/来源闭包与 H5 门槛，再确定候选编号；候选冻结并经未参与者独立复核前，不运行 H5、PLAN、runtime freeze、EXECUTE 或 Host。
3. NL-013 补齐起草前矩阵独立复核门并记录结果；没有该门的 PASS 与 MAIN 接受，不创建后继实施计划或启动 T-A2/Host。
4. 两条技术线稳定后，刷新 NL-014 包，列明用户操作、预期、实际证据、Windows 路径及未验证项，再做技术总复核。

这份对账没有测试、构建、Host、浏览器、provider、下载、媒体、GPU 或渲染结果；也不覆盖两个工作树全部未提交文件的语义合并。
