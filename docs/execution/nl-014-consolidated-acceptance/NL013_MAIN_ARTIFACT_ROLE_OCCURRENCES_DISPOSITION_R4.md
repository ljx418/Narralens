# NL-013 MAIN 对图级产物角色出现记录的处置 R4

日期：2026-12-13（Asia/Shanghai）  
决定者：MAIN  
状态：`AUTHORIZED_SOURCE_ROLE_PROJECTION_ONLY_FULL_S03_OPEN`

## 决策范围

授权在 R3 工作候选的唯一规范源 `matrix-source.json` 中新增 `artifact_role_occurrences[]`，逐条保存来源表明确写出的产物角色。该字段是来源断言的无损投影，不是第二套产物清单，不改变图拓扑、生产行为、历史结论或任何执行授权。

每条记录必须保留确定性 occurrence ID、图/来源域、原始 artifact ID、来源中明示的角色、责任节点/原文主体、证据类型、原始 cell 和完整 `source_ref`。同一原始 ID 在不同图出现时保留为不同 occurrence；**不得**仅凭 ID 相同推导身份同一、跨图交接、依赖边、生产者或消费者。

## 保持不变的合同

1. 既有 `artifacts[]` 保持唯一规范化产物实体集合及其唯一 ID；原 producer 必须仍可追溯到唯一 node 或具名 external origin。发生多生产者、来源异常、缺少唯一归属或映射未裁定时，不选边、不合并语义、不伪造唯一 producer，完整 S-03 保持 OPEN/FAIL。
2. R1/R2/R8 原件、R1/R2 MAIN 处置、R3 冻结票及既有证据逐字节保留；R4 只补充角色来源的表示与检查边界。
3. 本处置不改 R2 §5.2/table-021 的显式边集，不补边、不重编号 FW-02…FW-08、不编译 16 条 Host guard，不裁定 table-021 与 table-090 的冲突，也不裁定 W-06 的 `AR-W06` 与 `AR-50` 关系。
4. `AR-10` 的来源文本“当前不存在”保留为来源异常；不以候选模型生成或修正该 artifact。
5. 候选保持 `WORKING_INCOMPLETE_NOT_FROZEN_NOT_REVIEWED`。即使新增角色记录逐项匹配，也只表示抽取闭合；不构成 S-03 完整 PASS、S-02 PASS、独立复核、后继实施计划、T-A2 或 Host 写入授权。

## 实施与复验约束

- 先保存当前 R3 工作包的只读历史快照并记录文件 SHA-256；不得覆盖既有 `history/`。
- 更新严格 schema、确定性 builder 与 views，使角色记录完全由冻结来源表 010/016/021/022 产生。
- 独立角色校验器从已 pin 的源表清单重新抽取期望 occurrences，双向比较 ID、图、角色、责任主体、原始 cell 和行 SHA；少项、多项、重复 occurrence ID、幽灵来源或跨图被误表述为交接均失败。
- 保留既有 Host 局部检查及历史捕获；重建候选后重跑 S-01、局部 S-03、S-09 同基线复现检查。S-02 的既有不可达仍为 FAIL，不得以角色修复覆盖。
- 更新 R3 manifest/input baseline 以 pin 本处置与新增 validator；所有相关新输出保存 stdout/stderr/exit。新候选 SHA 必须进入 progress 与流程状态文件；历史 SHA 不得静默替换。
- R4 复验失败时修复原因并重跑；不得为获得绿灯降低 schema 或把 OPEN 强改为 PASS。

## 明确未裁定的问题

- `AR-48`、`AR-50`、`EXT-HW-1…4` 等跨图原始 ID 的身份映射和真实交接关系；
- W-06 同时出现 `AR-W06` 和 `AR-50` 的关系；
- `AR-10` 被来源标记为不存在时，ND-13 的前置语义；
- 全部 legacy/predraft/Host 产物的唯一 producer、消费者集合和历史 finding 双向闭合。

上述问题须依据现有权威来源和历史 finding 继续复核；本处置不预先决定其答案。
