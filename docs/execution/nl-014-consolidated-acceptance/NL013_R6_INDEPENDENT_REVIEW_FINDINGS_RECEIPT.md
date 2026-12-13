# NL-013 R6 独立复核发现回执

复核者：未参与 R6 候选编写的独立复核 Agent  
复核范围：仅 R6 窄范围候选  
结论：`NOT PASS — BLOCKER 0 / MAJOR 1 / MINOR 1`

## 核验通过项

- 冻结摘要与包完整性通过复算：`matrix-source.json` SHA 为 `a1212ffd9976535955fdcd5b2ef153fe37560b15c84e789caecfb257255ce62c`，manifest SHA 为 `d1e56381b4f7e1d2494303068d43613f51b4acc28269dbd0ebd6ab9aea902fae`；431 条记录全部匹配并覆盖除 manifest 与 receipt 外的文件。冻结输入中的 8 个输入和 4 个补充输入 SHA 与包内副本一致。
- 16 条 Host edge occurrence 覆盖 W-01…W-08，每节点一条成功边和一条指向 W-STOP 的失败边；成功路径为 W-01→W-02→…→W-08→W-END。每条边绑定 Matrix B 文件 SHA、物理行、行 SHA、分支列和原始 edge label。复核者独立重算的 16 个 `HWEO-…` ID 均与绑定字段一致。bounded oracle 可检测恢复旧跳步、交换分支、删除 occurrence 和重复 edge ID。
- R5 crosswalk 与 role occurrence 有限保留检查通过：5 个 crosswalk occurrence 与 193 个 role occurrence 的数组与 R5 完全相等；该项不构成完整 S-03。

## Finding

**MAJOR：A/C 视图仍指向 R5。** R6 repair ticket 要求更新 A/B/C views，但 `views/A.md` 和 `views/C.md` 仍标注 R5 candidate 与 R5 model SHA。R6 view-binding checker 只检查 B，因此 receipt 的 view-binding PASS 未覆盖 A/C。候选存在与 R6 `matrix-source.json` 不一致的派生视图。

**MINOR：edge ID 派生缺少 validator 断言。** 当前 16 个 ID 经独立复算正确，但 `validate_r6_candidate.js` 只检查唯一性和 binding fields，没有重新计算并比较 `edge_id`；验证器无法发现唯一但错误的派生 ID。

## 明确边界

R6 receipt 的状态仍为 `FROZEN_PENDING_INDEPENDENT_REVIEW`；本复核不是 SRC-ALL、SET-BI、完整 DAG、COUNTEREX、S-02…S-09、前置矩阵门或 NL-013 PASS，也不授权后继计划、T-A2 或 Host 写入。

此文件将独立复核者在协作回执中的结论存档。原 R6 冻结包未改动。
