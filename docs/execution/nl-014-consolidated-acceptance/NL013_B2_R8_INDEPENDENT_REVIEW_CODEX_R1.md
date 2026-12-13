# NL-013 B2 R8 独立复核

日期：2026-12-11（Asia/Shanghai）  
候选：`NL013_B2_PRODUCER_PARTITION_IMPLEMENTATION_PLAN_R8.md`  
候选 SHA-256：`056c2699e8f4aab8b93127275241c4de760342cb3ca021c2e6e368c602f52bd1`  
结论：**NOT PASS — BLOCKER=1 / MAJOR=0 / MINOR=0**。R8 不接受；T-A2 与 Host 写入仍未授权。

## 复核范围

未参与 R8 写作的独立 Codex 对候选最终字节只读复核，起止 SHA 与作者回执一致。核对目标：R7 最终字节复核发现的 BLOCKER 2 / MAJOR 8 / MINOR 1 是否落实、行动 DAG 是否有环、状态登记与 168 条 SRC-REF 映射、活 MAIN 文档摘要、OPEN 项及授权边界。未修改文件；未运行测试、构建、Host、浏览器、provider、媒体、GPU 或渲染。

## 正向核对

- 行动 DAG 的 λ 递增、边无环；成功路径没有直接授予 T-A2 或 Host 写入。
- T-A2 派发位于 ND-14，依赖 ND-13；正式 Host 写授权另由 ND-49 建模，并要求 EXT-HW-1/2/3；owner/re-adoption、结果与复核再由 ND-50/51/52 收口。
- R8 诚实保留 OPEN-15 / OPEN-16，不声称 MAIN 接受或阶段通过。
- `MAIN_COORDINATION_NOTES.md` 摘要为 `53912dc0ef93c1c8118bd0376b510c2bd9ad3b749d39aef72cb7c63726d2ba2e`，与磁盘一致。
- SRC-REF-001…168 连续；33 条 SR 状态登记行唯一；SRC-REF-048 已映射至 EV-11 并给出语义说明。

## BLOCKER-01：R8 起草违反冻结的起草前矩阵独审门

依据：R8 §2.2 / §3.2 的 `SR-04`、§4 的 `EV-25`、§5.2 的 `ND-10` / `ND-11` / `ND-13`、§12.1 `OPEN-15`、§13.5；重点位置约为 R8 行 546、656、755–758、804–808、963、1548。

`MAIN_COORDINATION_NOTES.md` §104 引用的 R6.3 MAIN disposition `NL013_B2_R6_3_MAIN_DISPOSITION_AND_RETROSPECTIVE_R1.md` 明确要求：新计划起草前由独立审阅者先验证矩阵。R8 查明并如实记载该回执不存在（EV-25 / OPEN-15 / AR-10 不存在），但仍将 R8 的计划起草节点 ND-11 标为已完成；成功 DAG 通过 ND-10→ND-11 把缺失的前置门绕开。ND-13 文本虽提到“MAIN 另行书面处置”可能替代 AR-10，却没有将该处置建模为 `EXT-xx` 输入，也没有对应的正式状态登记，违反 R8 自身 INV-D15 的外部依赖显式化要求。

因此，R8 的候选可以诚实地作为**未接受、被阻断的草案**保留，但不能作为符合冻结门限的最终计划接受，也不能派发 T-A2。补救有两条：

1. MAIN 出具明确书面处置，承认未满足的“起草前”时序，并将其作为带适用范围的例外显式登记到 R8 后继版本的 EXT 输入；不得表述为追溯满足原门限。是否批准该例外须由 MAIN/项目决策人明确决定。
2. 不作例外，先完成矩阵独立复核，再授权一份遵循该门限的后继计划；R8 保持未接受历史候选。

R8 本身并未满足上述任一处置。复核不代 MAIN 接受例外，也不授权 T-A2。

## 处置

保持 R8 `REVIEW_PENDING / BLOCKED`，不接受、不派发 T-A2、不启动 Host 写入。先依据原始 R6.3 disposition 明确 OPEN-15 的处理路径；若选择例外，必须留有明确批准并由后继计划建模；若不选择例外，必须先做矩阵独审，再编制合规后继版本。NL-014 人工验收入口不得更新为正式邀请。
