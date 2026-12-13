# NL-013 MAIN Host DAG 来源/拓扑处置 R6

日期：2026-12-13（Asia/Shanghai）  
决定者：MAIN  
状态：`AUTHORIZED_BOUNDED_CANDIDATE_TOPOLOGY_REPAIR_ONLY`

## 1. 绑定来源

- 被审矩阵 B R2：`docs/execution/nl-014-consolidated-acceptance/NL013_MATRIX_R3_WORKING_20261213_R5/inputs/NL013_B2_MATRIX_B_DAG_CLAIM_MAP_R2.md`，SHA-256 `fdb503fbd157ecb6963fcaedcc35c1fc6024d25bb8204eef79fa51b1a1b7e0c9`。
- 上游分区计划 R8：同目录 `inputs/NL013_B2_PRODUCER_PARTITION_IMPLEMENTATION_PLAN_R8.md`，SHA-256 `056c2699e8f4aab8b93127275241c4de760342cb3ca021c2e6e368c602f52bd1`。
- 当前有界投影候选：`NL013_MATRIX_R3_WORKING_20261213_R5`，candidate SHA-256 `11254310c930a6c4c17bf3ca1892f7959c4e5df133ec8c555281eba67b4ea4c4`；R5 不覆盖或替代 R2 原件。
- R2 独立复核：`docs/execution/nl-014-consolidated-acceptance/NL013_B2_MATRIX_ABC_R2_INDEPENDENT_REVIEW_R1.md`，结论仍是 NOT PASS（B1/M3/m0）。

## 2. MAIN 对成功路径的裁定

Matrix B R2 §5.2 的 W 表为每阶段声明了输入和输出回执：W-01 输出 AR-W01、W-02 输入 AR-W01；W-02 输出 AR-W02、W-03 输入 AR-W02；依此类推，W-07 输出 AR-W07、W-08 输入 AR-W07。§5.5 N-H1 也将正式写入前置链明示为 AR-W04 → AR-W03 → AR-W02 → AR-W01 → AR-48。上游 R8 将这些写前件汇总在 ND-49，再由 ND-50 执行，并不否定候选 W 图中已逐项声明的 producer/consumer 依赖。

因此，对这个候选图，成功转移必须跟随已声明的输出/输入生产者—消费者关系：

`W-01 → W-02 → W-03 → W-04 → W-05 → W-06 → W-07 → W-08 → W-END`。

每一 W 阶段的失败出口到 W-STOP。R2 §5.2 成功边跳过下一消费者节点（W-01→W-03、W-02→W-04 等），与同表回执依赖及 §5.5 叙述矛盾；该问题可在候选派生层修复，不需要猜测新增业务阶段或改变上游 R8。

## 3. Edge ID 处置

R2 的原始 `FW-02…FW-08` 在相邻阶段成功边和失败边中重复。保留原始文本和原始 source ID；它们是来源标签，不能单独充当候选图的唯一 edge identity。下一候选须为每一个边 occurrence 生成稳定唯一的模型 `edge_id`，并以 source file SHA、物理行/表格行 SHA、分支列（success/failure）绑定原始标签。禁止合并重复 occurrence、覆盖源矩阵或将原始标签冲突隐去。

## 4. 限定与未决项

本处置仅授权生成新隔离候选，修复 Host 写图的成功目标与唯一 edge occurrence identity，并重建直接派生视图及相应结构验证。不得修改 R1/R2、R5 或其历史 manifest；不得改变节点、回执、guard 内容、authority、历史归属、Host 运行代码或产品状态。16 个 guard AST 未编译、guard 互斥/穷尽、source prose 完整性、full S-03 与 S-04…S-09 均仍 OPEN。拓扑局部检查通过也不得写成完整 S-02 或矩阵 PASS。

不授权冻结或独立复核前置未满足的全矩阵，不授权 R9、T-A2、Host 写入、H5、媒体/provider/网络或 NL-014 人工验收。新候选需从已绑定快照复制；候选完整性、拓扑反例和独立复核均 PASS 后才可更新阶段状态。
