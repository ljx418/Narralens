# NL-013 MAIN 对 R3 Host 产物身份与角色投影缺陷的处置 R3

日期：2026-12-13（Asia/Shanghai）  
决定者：MAIN  
状态：`SOURCE_FAITHFUL_REPAIR_IMPLEMENTED_PARTIAL_S03_PASS_FULL_S03_OPEN`  
范围：仅修复 R3 候选对冻结来源中明确产物 ID、输入/输出方向和 §5.3 外部边界的投影；不更改 R2 来源、不改变 Host DAG 边、不授权 Host 行为。

## 冻结来源事实

输入是 R3 工作包内冻结副本 `NL013_B2_MATRIX_B_DAG_CLAIM_MAP_R2.md`，SHA-256：`fdb503fbd157ecb6963fcaedcc35c1fc6024d25bb8204eef79fa51b1a1b7e0c9`。

1. §5.2/table-021 的“输入 → 输出”列明确标注方向；节点的“前置”列明确列出消费该节点的产物。例如 W-01 输出 `AR-W01`，W-02 前置为 `AR-W01`；W-05 输出 `AR-W05`，W-06 前置为 `AR-W05`。
2. §5.3/table-022 明确给出 `EXT-HW-1…4` 与 `AR-50` 的产物类别、生产者、消费者、前/后写时点和历史引用。
3. R3 原抽取器把 table-022 第一列用 `plain(cell).split()[0]` 取 ID。由于首个 inline-code span 后紧接描述文本，结果会把闭合反引号带入 ID，造成 `EXT-HW-1` 和 `EXT-HW-1` 后再带一个来源反引号的两条记录。
4. 原抽取器对 table-021 只按“输入 → 输出”全文提取 token，并将全部 token 当作当前节点的消费者；没有从箭头区分输入和输出，也没有读取前置列建立后续消费者关系。因此 `AR-W01` 等生产者/消费者数据存在反向或缺失。

## MAIN 处置

- 将上述问题定性为 R3 的来源投影缺陷，不是上游来源含义冲突。按完整 inline-code token 读取 ID；按箭头左右侧投影输入/输出角色；按节点前置列投影消费者；table-022 的显式外部产物信息优先于通用 token，并与 table-021 使用位置保留为同一规范 ID 的多来源记录。
- 原始 Markdown cell、source row SHA 和来源字节必须保留；不得以规范化结果覆盖 source cells。
- 建立范围受限的 Host 产物角色检查。通过仅表示 table-021/table-022 可直接读出的产物身份及角色投影正确，不表示完整 S-03 通过。
- 保留此前 `6bbacd42…` 候选及其 S-01/S-02/S-09 捕获于 `history/pre-host-artifact-role-normalization-6bbacd42cd2d/`，不得覆盖或声称旧候选已经满足新角色合同。
- 该修复不解决 §5.2/table-021 与 §10/table-090 的拓扑矛盾、FW-02…FW-08 标识复用或未定义守卫；S-02 继续 FAIL，NL-013 仍不得冻结/独审/进入后继计划或 Host 写入。

## 验收范围

新候选必须将 table-021 的 `AR-W01…AR-W08` producer/consumer 角色与箭头和前置列一致投影；将 table-022 的 `EXT-HW-1…4`、`AR-50` 规范化到单一 ID，保留 table-021/table-022 两类来源引用；不存在尾部 Markdown 标记变体。验证结果只标记为 `S-03_HOST_ARTIFACT_ROLES_PARTIAL`，并列出未覆盖的历史/自由文本关系。

## 当前实现结果

R3 当前工作候选已按上述来源事实修正；`validate_host_artifact_roles.py` 对 8 个内部产物、4 个外部边界及 `AR-50` 的规范 ID、角色和双表来源引用给出 `PASS_WITHIN_HOST_SOURCE_ROLE_PROJECTION_SCOPE`。这只关闭该局部投影问题；完整 S-03 仍 OPEN，其他图的产物语义、自由文本与历史 finding 双向闭合仍待完成。Host DAG 的 S-02 拓扑失败及身份/守卫来源缺口保持不变。
