# NL-013 MAIN 对 R2 Host DAG 边标识冲突的补充处置 R2

日期：2026-12-13（Asia/Shanghai）  
决定者：MAIN  
状态：`WORKING_DISPOSITION_NOT_PASS_NOT_AUTHORIZATION`  
范围：补充 R1 对 R2 Matrix B §5.2/table-021 的边标识核查；不改写、不覆盖 R1。

## 输入与复核方法

输入为 R3 工作包内的冻结副本 `NL013_B2_MATRIX_B_DAG_CLAIM_MAP_R2.md`，SHA-256：`fdb503fbd157ecb6963fcaedcc35c1fc6024d25bb8204eef79fa51b1a1b7e0c9`。复核对照 §5.2/table-021 的“失败边”列和“唯一成功后继”列，以及 R3 `matrix-source.json` 中 `HOST_WRITE_DAG` 的 `source_edge_id`、`edge_kind`、`from_node`、`to_node` 和 `guard_compilation_status`。没有从顺序、名称或业务意图推断行为。

## 发现

表格把同一标识连续用于两个不同列、两个不同节点和两种不同结果：

| 来源标识 | 前一节点的唯一成功后继 | 后一节点的失败边 |
|---|---|---|
| FW-02 | W-01 → W-03 | W-02 → W-STOP |
| FW-03 | W-02 → W-04 | W-03 → W-STOP |
| FW-04 | W-03 → W-05 | W-04 → W-STOP |
| FW-05 | W-04 → W-06 | W-05 → W-STOP |
| FW-06 | W-05 → W-07 | W-06 → W-STOP |
| FW-07 | W-06 → W-08 | W-07 → W-STOP |
| FW-08 | W-07 → W-END | W-08 → W-STOP |

因此复用范围是 `FW-02` 至 `FW-08` 七个标识，而不是仅 `FW-02`。若 `FW-*` 是全图边的唯一身份，则存在七组冲突；来源没有定义可证明这些标识分别属于不同命名空间。R3 生成的组合 `edge_id` 虽然可区分“来源行 + 结果类型”，但这是模型端消歧，不能证明来源标识本身唯一，也不能替代上游裁决。

此外，R3 中 Host 的 16 条边均为 `guard_ast=null` / `NOT_COMPILED`。来源表目前给出结果标签和后继关系，没有给出可直接编译的输入条件。不能把 `FW-*` 标签当成布尔守卫，也不能推造守卫表达式。

## 处置

1. 保留 R2 原表和既有 R1 处置，不改动其字节。
2. 把 `FW-02…FW-08` 记录为来源边身份歧义；不得重编号、合并边或把模型生成的组合 ID 当成来源修复。
3. 对 S-02，将 Host 可达性失败与边身份/守卫语义未定义分别保留为失败/未闭合项。来源权威方须发布带新 SHA 的明确边身份规则及可验证的边条件，才能据此重建候选。
4. 此补充不解决 §5.2 与 §10/table-090 的 6/10 对 10/10 拓扑矛盾，不改变 S-02 FAIL，不构成 NL-013 PASS，不授权后继计划、T-A2 或 Host 写入。

## 后续冻结要求

R3 review-map 与 claim ledger 必须同时覆盖七组标识复用及缺少机器可判定守卫的事实。只有经授权的上游修订提供明确身份/条件后，才可更新规范模型并重跑 S-02；随后仍须完成 S-03…S-09、全量 finding 双向映射、冻结和未参与者独立复核。
