# NL-013 R2 pre-repair structural ID inventory — MAIN reconnaissance

状态：**READ-ONLY / MECHANICAL TOKEN INDEX ONLY / SRC-ALL NOT PASS / SET-BI NOT PASS**  
此产物用于根因处置后的预检，不是矩阵修复票，不改变 R2 NOT PASS，不授权 R9/T-A2/Host 写入。

## 输入字节

- `NL013_B2_PRODUCER_PARTITION_IMPLEMENTATION_PLAN_R8.md` (source_R8) SHA-256 `056c2699e8f4aab8b93127275241c4de760342cb3ca021c2e6e368c602f52bd1`
- `NL013_B2_MATRIX_A_STATE_REGISTER_R2.md` (matrix_A_R2) SHA-256 `abc28f532444aa579692484fb406861d6d0e9e66e2646ae3451ffeac49ba5c68`
- `NL013_B2_MATRIX_B_DAG_CLAIM_MAP_R2.md` (matrix_B_R2) SHA-256 `fdb503fbd157ecb6963fcaedcc35c1fc6024d25bb8204eef79fa51b1a1b7e0c9`
- `NL013_B2_MATRIX_C_HISTORY_EVENTS_R2.md` (matrix_C_R2) SHA-256 `f7010acb919c43e69925ebd5790ebf397213b7499252218ebc94b9539b8f9a39`

## 机械抽取统计

| 文件 | unique ID-like tokens | physical token occurrences |
|---|---:|---:|
| source_R8 | 445 | 1660 |
| matrix_A_R2 | 154 | 568 |
| matrix_B_R2 | 380 | 1974 |
| matrix_C_R2 | 178 | 751 |


扫描正则和逐 token 行号在 `NL013_R2_STRUCTURAL_ID_INVENTORY_MAIN_R1.json`。该脚本只识别带 ID 的字符串，不对散文断言进行语义判断；A/B/C 有不同责任范围，原始集合差不得直接算作遗漏。

## 已确认的差异

独立复核已确认 C R2 §5.1 只映射 A 的 SR-01…SR-28，而 A R2 登记 SR-01…SR-33，遗漏 SR-29…SR-33。其余 raw token differences 需按 ID 类型/矩阵责任逐项裁定，不能用总集合或字符串命中替代语义映射。

## 门状态

- **SRC-ALL：未通过。** 尚无从 R8 全文独立提取的无 ID 规范性散文主张清单及模板逐条映射。
- **SET-BI：未通过。** 已有机械 occurrence map，但尚未按职责定义来源→矩阵与矩阵→来源的唯一映射/有证据排除。
- **DAG-NORM：未通过。** R2 DAG 跳步和失败谓词重叠已被复核证实；还没有规范化模型与路径/互斥/穷尽检查。
- **COUNTEREX：部分已知。** 本轮复核给出四项实际反例，但没有覆盖全部历史 finding 的预注册判红规则。

## 后续规则

保留 R1/R2 原字节。本清单只供 MAIN 形成整体修复前置合同；所有未分类项继续 OPEN，不据此局部修改矩阵或签发后继实施计划。
