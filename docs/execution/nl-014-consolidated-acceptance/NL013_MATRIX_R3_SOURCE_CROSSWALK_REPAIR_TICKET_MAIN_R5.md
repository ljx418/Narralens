# NL-013 R3 来源交叉引用窄修复票 MAIN R5

前置处置：[MAIN R5 来源交叉引用语义补充处置](NL013_MAIN_SOURCE_CROSSWALK_DISPOSITION_R5.md)  
修复起点：R4 候选仅作只读来源，禁止覆盖；新候选须从已归档输入重新生成。  
授权状态：`SOURCE_CROSSWALK_PROJECTION_ONLY`; full S-03 remains `OPEN`.

## 单一目标

在不改变 R4 的 193 条 source-role occurrence 与拓扑的前提下，结构化保留表 022 对 table 010 / Legacy R8 图的显式来源交叉引用。只表达“来源 A 明确引用来源 B 的 raw ID”，不表达运行时 artifact identity 或交接。

## 实施边界

1. 新建严格 schema 字段 `source_crosswalk_occurrences[]`；字段只能承载 table 022 原文中的 R8 位置/节点引用，并链接到被引用来源表行。不得从相同 ID 自行生成交叉引用。
2. Builder 从冻结的 table 022 行生成记录；独立 validator 只读 table inventory 和原始表行重新生成期望项，按 occurrence ID、raw ID、来源/目标定位、关系类型、原文及 row SHA 双向比较。
3. 覆盖 `EXT-HW-1…4`、`AR-50` 对应 table 010 / R8 引用。对 table 021/010 的同 raw ID 角色分别保留 occurrences；不能合并或修改角色记录。
4. 添加 `AR-W06` 与 `AR-50` 不等价的负向测试：除非存在新的明确 MAIN identity ruling 和权威来源，该字段、builder、views 都不得输出 alias / same-entity / replacement 关系。
5. 不处理 `AR-48` 为跨图 identity；它的角色出现继续保留在既有 occurrences。
6. 更新新候选 schema、builder、validator、A/B/C views、baseline 与独立 manifest；运行输出分开保存 stdout / stderr / exit。R4 历史 manifest/hash 不改。

## 验收命令和范围

在新候选目录执行：

- 构建候选、schema validation；
- role-occurrence 原有双向验证；
- 新 crosswalk-occurrence 独立双向验证；
- Host local S-03 验证；
- 同基线重放检查；
- manifest 全文件 SHA 核验、JSON 解析与 `git diff --check`。

原 S-02 已知失败仍需如实报告；本票不授权重算或改图来获得通过。全来源 S-03 仍可能因唯一 producer / consumer closure 与 source conflict 而 OPEN。此票不得调整图拓扑、状态/事件、历史归属、guard 或任何 Host 行为。

## 退出与复核

修复产物完成上述有界验证后，更新候选 progress，准确列出仍 OPEN 的门与历史 finding；由未参与实施的人独立复核。独审不得以字段验证 PASS 替代全量 S-03，也不得批准后继写入。遇到来源不足时停止在 OPEN，不猜测补齐。
