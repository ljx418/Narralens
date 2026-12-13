# NL-013 Host DAG 有界修复票 MAIN R6

处置依据：[MAIN Host DAG 来源/拓扑处置 R6](NL013_MAIN_HOST_DAG_DISPOSITION_R6.md)  
授权状态：`AUTHORIZED_BOUNDED_CANDIDATE_TOPOLOGY_REPAIR_ONLY`

## 唯一目标

在新隔离候选中修正 Host W 图的成功边，使其遵循 R2 表内明确声明的产物输入依赖，并为每个边 occurrence 提供稳定唯一的候选身份。R2 原件、R5 候选及其 manifest 全部保留。

## 允许变更

1. 从当前已绑定 R5 输入/基线复制出全新 R6 候选，记录输入、R5 基线与候选产物 SHA；不在原目录覆盖。
2. 仅修正 Host W-01…W-08 成功目标：W-01→W-02、W-02→W-03、W-03→W-04、W-04→W-05、W-05→W-06、W-06→W-07、W-07→W-08、W-08→W-END。所有失败边继续到 W-STOP。
3. 为成功/失败边各 occurrence 生成唯一 `edge_id`；保留原始 `source_edge_id`，绑定来源文件摘要、精确表格行摘要、物理行和分支列。出现原始重复标签时必须显式报告，不得将其伪装成唯一来源 ID。
4. 只重建由矩阵源派生的 views、结构索引和清单；来源文件和历史结果只读。

## 强制验证

- 对新候选运行 strict schema、S-02 partial、edge occurrence 唯一性、artifact producer/consumer 顺序检查及 manifest 全覆盖/摘要核验。
- 负例：恢复任一原跳步应判红；交换 success/failure 应判红；删除任一 edge occurrence 应判红；重复 `edge_id` 应判红；同一原始 `source_edge_id` 的两个来源 occurrence 必须分别可追溯。
- S-02 partial 即使通过，也须把 guard AST 未编译、predicate 互斥/穷尽、source completeness 和运行时授权时序列为未覆盖，不得声明完整 S-02 PASS。
- R5 既有 5 条 SOURCE_CROSSWALK 和 193 条 source-role occurrence 必须逐字节保留，或通过逐字段/摘要对比证明不变。
- 每条命令分别留存 stdout、stderr、exit code；记录执行环境和候选 SHA。不得将既有 R5 输出复制冒充 R6 运行结果。

## 禁止范围与出口

不得修改 R1/R2 原件、A/C 矩阵语义、guard 条件、Host/生产代码、Host 数据、authority/历史归属或 NL-011/H5 状态；不得启动 T-A2、R9、Host 写入、H5、provider、媒体或网络任务。R6 是局部派生候选，不是 NL-013 全矩阵修复完成。

R6 完成本票后需对候选冻结并交未参与者独立复核。复核范围须包含允许变更、每项反例、候选源绑定和未覆盖边界。只有该复核通过后，MAIN 才评估是否继续关闭 full S-03/S-04…S-09；不得自动进入后继实施计划或 NL-014 人工验收。
