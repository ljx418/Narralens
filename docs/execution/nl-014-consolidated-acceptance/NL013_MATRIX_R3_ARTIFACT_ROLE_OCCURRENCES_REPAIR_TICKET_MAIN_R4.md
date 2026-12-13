# NL-013 R3 图级产物角色出现记录窄修复票 MAIN R4

日期：2026-12-13（Asia/Shanghai）  
前置处置：[MAIN R4 图级角色处置](NL013_MAIN_ARTIFACT_ROLE_OCCURRENCES_DISPOSITION_R4.md)  
候选起点 SHA-256：`1646abe44d1de6222c4e508585b9917c9066d1ddb23a9752f187b5da4f1a86a1`  
起点快照：`NL013_MATRIX_R3_WORKING_20261213/history/pre-artifact-role-occurrences-1646abe44d1d/`，53 文件；快照清单 SHA-256 `d5b469b45e612942c790299c2f34abff7b5acd2b27a5fe51dbb31f6187fd2d8b`

## 唯一允许的变更

1. 在 strict schema 与唯一规范源新增 `artifact_role_occurrences[]`，准确保存表 010/016/021 的前置、箭头/输出角色，表 016 输入定义，以及表 022 显式外部角色断言。
2. role occurrence 必须采用确定性 ID，包含 `graph_id`、`artifact_id_raw`、`role`、`owner_or_consumer_raw`、`evidence_kind`、`raw_cell`、`source_ref`。原始 source cell 不得被规范化值覆盖。
3. builder 从已 pin 的 `source-table-inventory.json` 与原始表行生成 occurrences；审计器/验证器独立重新抽取并双向比对。不得将现有审计报告直接作为生产 builder 输入。
4. A/B/C 视图由规范源生成；B 视图须展示来源角色记录及其边界说明。
5. 更新 input baseline pin、本 MAIN R4 处置、R4 票、验证器及必要的运行清单；保留所有旧捕获并为新运行单独写 stdout/stderr/exit。

## 禁止变更

- 不调整 `nodes[]` / `edges[]` 拓扑，不补边、不重编号、不编译 guard。
- 不把跨图相同 raw ID 推断为同一运行时 artifact 或 producer-consumer hand-off。
- 不修改 R1/R2/R8 或既有 MAIN 处置，不自动择定多个/不明 producer；`AR-10` 与 W-06 `AR-W06`/`AR-50` 保持显式未决。
- 不将来源角色抽取闭合标记为完整 S-03 PASS；候选仍非冻结状态。不得启动后继实现计划、T-A2、Host 写入或人类验收。

## 复验命令与收据

从 R3 目录执行并逐条保存 exit/stdout/stderr：

1. `python3 validation/build_matrix_candidate.py`；
2. `python3 validation/validate_schema.py`（S-01）；
3. `python3 validation/validate_host_artifact_roles.py`（既有局部 Host 检查）；
4. `python3 validation/validate_artifact_role_occurrences.py`（新增全来源 occurrence 双向闭合）；
5. `python3 validation/check_reproducibility.py`（仅声明脚本支持的同基线重放范围）；
6. `git diff --check`、JSON parse 与本目录 manifest 逐文件哈希核对。

若 S-02 复跑，只记录当前明确的 Host 6/10、W-02/W-04/W-06/W-08 不可达 FAIL；该票不授权改 S-02。

## 退出条件

全部新增来源 occurrences 双向闭合、旧 Host 局部检查与 strict schema 通过、同基线重放一致，且所有未裁定来源关系仍显式呈现。任一规则或来源身份无法确定则保持 OPEN 并记录，不以猜测修复。完成仅代表该窄票交付，NL-013 仍须完成 S-02 与 S-03…S-09、冻结及未参与者独立复核。
