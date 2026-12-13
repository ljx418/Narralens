# NL-013 MAIN 来源交叉引用语义补充处置 R5

日期：2026-12-13（Asia/Shanghai）  
决定者：MAIN  
状态：`AUTHORIZED_SOURCE_CROSSWALK_PROJECTION_ONLY_FULL_S03_OPEN`

## 目的与适用范围

本文件补充而不覆盖 MAIN R4。R4 对图级角色出现记录的原始投影规则继续有效；R4 progress、manifest、validator 输出及既有审计文件均保持原样。本文件纠正对来源表 010/021/022 关系的解释，并授权将表 022 明示的跨视图交叉引用作为**来源关系**投影到候选中。交叉引用不是运行时对象同一证明，也不是执行交接或图边。

输入来源固定为 R3 pinned 输入 `NL013_B2_MATRIX_B_DAG_CLAIM_MAP_R2.md`，当前 SHA-256：`fdb503fbd157ecb6963fcaedcc35c1fc6024d25bb8204eef79fa51b1a1b7e0c9`。所有表格行都须使用 manifest 行 SHA 与物理行定位复验。

## 经复核的来源语义

1. 表 021 第 545–547 行明确：W-06 生成 `AR-W06`；W-07 前置为 `AR-W06`；W-08 前置包含 `AR-W06`。行 SHA 分别为 `bf6f7951c20586f3d5daacb010efcf27881e8743d70510dcd65070e67858944e`、`dc2145458867165b614ee6751079225336f2873b05e449cc82e16897c46363de`、`35bff8d8ddc64777a341786ed166ffb05baaabd865e13c92bb0f4886195e195e`。
2. 表 022 第 558 行（row SHA `72a24b20392e1ccb3312390c08a276d35b917829c6e67fdc0d7e01cd8fee680e`）明确：`EXT-HW-4` 是 W-06 的输入，写后真实结果由正式 acceptance project owner 出具；R8 `ND-50` 与其相关。第 559 行（row SHA `db1dcc07a117d816329def0095977479ee63b6ecfeb5281fa306914582b58655`）明确：`AR-50` 是 W-06 输出，供 W-07 与 W-08 消费，并对应 R8 `ND-50` 输出 `AR-50`。这已明确两种图表达的阶段关系与消费者关系。
3. 来源没有明确断言 `AR-W06` 与 `AR-50` 是别名、同一 artifact、组成/包含关系，或两个都独立必需的结果。因此候选必须保留两条各自有来源的 raw ID 断言；不得合并、重命名、互相映射为等价 ID，也不得只挑其中一个作为规范身份。此项仍是 S-03 OPEN。
4. 表 022 第 555–557 行分别以 row SHA `8f2dd69b444e4c41405d50639b1efc7ea092608ec7e925c43825393665115b84`、`647ff354266f83043c306346aa24d331dfcd3deb853dd3374c66dc5588641287`、`2271956551ce3b7e9b1f341945d998a4afa5d6f4c4da4eed4baab508f87df5a3` 明确 `EXT-HW-1…3` 的 producer、Host W 节点 consumer、唯一落点及 R8 `ND-49` 对应；表 010 第 257 行（row SHA `88d4c3840f606e2c1a87499abd925f2044b392d1b2eb854f0cd8b10325e540f4`）又明确 R8 `ND-49` 消费同三项外部件。R4 的 occurrences 已分别保留这些来源角色。候选可新增显式 `SOURCE_CROSSWALK` 关系记录，表明两处来源对同一 raw ID 的交叉引用；不得将其提升为 runtime hand-off、因果边或跨图 identity assertion。
5. `AR-48` 的来源角色分别见表 010 第 256、257、260 行与表 021 第 540 行：Legacy `ND-48` 输出并在 `ND-49`、`ND-52` 被消费；Host `W-01` 将它作为前置。来源没有把此处描述成运行时 hand-off。逐处保留 source-role occurrence；本处置不额外宣告 artifact identity 等价。

## 对前次审计措辞的修正

`NL013_ARTIFACT_ROLE_AUDIT_20261213/artifact-role-audit.json`（SHA-256 `d7125660e692b09f1fce5f96290db88df0bc39f1eb351534961b4fdcc68e7ae4`）是有效的旧诊断证据，字节不改。本文件将其中“table rows do not state whether AR-W06 and AR-50 are separate outputs/sequential/aliases”解释收窄为：来源已明确它们所处阶段及各自消费者；仅二者之间的身份/关系未声明。该 JSON 不再作为当前语义结论的唯一依据。

## 授权的候选修复边界

只允许增加一个来源派生的 `source_crosswalk_occurrences[]`（或经 schema 证明等价的字段），最小字段为：稳定 occurrence ID、raw artifact ID、source graph/reference side、target graph/reference side、关系类型 `SOURCE_CROSSWALK`、来源原文、source table/row/row SHA。其输入只能来自已 pin 的表 010、021、022；构建器与独立验证器必须各自从这些表重新解析并双向比较。

要求：

- table 022 对 `EXT-HW-1…4`、`AR-50` 的交叉引用逐项保留；table 010 的对应 Legacy 角色另作 source occurrence 记录。
- 交叉引用记录不创建新拓扑边，不改 `nodes[]` / `edges[]`，不合并 `artifacts[]`，也不产生身份等价结论。
- `AR-W06` 与 `AR-50` 继续作为两个 raw ID；验证器要有负向断言证明缺少两者等价裁决时不会合并。
- `AR-10` 不存在、R2 table-021/table-090 冲突、FW-02…FW-08 ID 复用、16 条未编译 guard 均维持 OPEN；不改源文件。
- 现有 193 个 `artifact_role_occurrences[]` 及其 SHA / manifest 不重写。新候选应在新目录/新 manifest 下构建，R4 原件与快照保留。

## 状态与退出条件

本处置只授权来源交叉引用投影，不关闭 S-03，不关闭 S-02，不授予冻结、独审、后继实施计划、T-A2、Host 写入或人工验收权限。S-03 仍需另行证明规范 artifact producer/consumer 闭合、来源交叉引用覆盖、冲突和缺失项处理；完整 S-01…S-09 与未参与者独立复核均未完成。候选只有在复验及独审后才能更新状态；任何来源歧义继续显式 OPEN。
