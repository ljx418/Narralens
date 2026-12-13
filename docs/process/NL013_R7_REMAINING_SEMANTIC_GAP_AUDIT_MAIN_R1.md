# NL-013 R7 剩余语义门 MAIN 审计 R1

日期：2026-12-13（Asia/Shanghai）  
性质：对现存 R7 候选的只读语义范围审计；不修改、不冻结、不接受 R7，也不授权后继计划、T-A2、Host、H5 或人工验收。

## 结论

R7 的 280/280 是封包完整性结果。现有 R7 检查能证明若干结构投影和同环境重复生成，不足以通过 R3 票要求的完整 S-02…S-09。继续给当前候选增加孤立校验器，仍无法弥补规范源缺少可判定语义字段的问题。下一候选须保留 R7 原件，并先补齐规范数据模型与来源冲突的明确处置，再实现全门验证。

## 本次复核基线

- 主仓 HEAD：`5bfd7ac68990ea59b5ecb89daeaab958ed5a17a8`。
- 主仓工作树：本次检查时 251 项 dirty；来源树非原子快照限制继续有效。
- R7 `matrix-source.json` SHA-256：`afde388ddc47e68540c764881a9b1206803696feda86cba640305eba27165e5f`。
- R7 manifest SHA-256：`5ea9417bcdbd955086c11da9c639888aa1ccfc597b784f28a1bc19fe7601e6cf`。
- R7 input-baseline SHA-256：`92adefb931347215bf2ac1b2b6ae206197a400b71e6241435e2b4ecdddbbbf01`。
- 权威合同：`NL013_MATRIX_R3_WORKING_20261213_R7/control/NL013_B2_MATRIX_MODEL_REBUILD_TICKET_MAIN_R3.md`。
- 只读核对的 R7 收据：`R7_VALIDATION_RECEIPT.md`、`R7_SCOPE_AND_STATUS.md`、`schema/matrix-source.schema.json`、`validation/validate_view_binding.py`。

## 发现与判定

| 门 | R7 可直接观察事实 | 还缺的判定能力 | 当前结论 |
|---|---|---|---|
| S-02 图与守卫 | `edges` 有 142 条；每条 `guard_compilation_status=NOT_COMPILED`、`guard_ast=null`。现有结构校验只覆盖可达性、无环和终态结构；Host 成功后继还存在来源原文与 MAIN 候选解释需区分的冲突。 | 先解决权威来源/DAG 冲突；定义固定守卫语法并编译；对每一判定域证明互斥、穷尽与唯一 fail-closed 边。 | OPEN，partial 结果不构成 S-02。 |
| S-03 producer/consumer | `artifacts` 71 条、`artifact_role_occurrences` 193 条；本地来源角色投影通过。 | producer 字段仍出现 `UNRESOLVED_FROM_NODE_ROW`；须证明每个输入唯一 producer/external、producer/consumer 双向闭合、跨图身份与运行时交接。 | OPEN，局部来源投影不构成 S-03。 |
| S-04 时间授权 | `authorities` 33 条；schema 核心字段为主体/状态代码/来源/原文证据。 | 没有结构化动作、对象范围、生效时点、失效时点及其与执行事件的可比较关系，无法证明授权发生在动作前且适用范围匹配。 | NOT_RUN / OPEN。 |
| S-05 守卫判定 | 142/142 条边均无已编译 AST。 | 没有可执行表达式与判定域，无法做互斥、穷尽、未知输入和漂移的反例验证。 | NOT_RUN / OPEN。 |
| S-06 身份及证据三联 | node 80、edge 142、artifact 71、authority 33、event 31、claim 634、transition 33 的当前主键均非空且各自唯一。 | 顶层没有规范化 command/evidence 记录；ID 唯一不等于“每条命令恰有唯一 stdout/stderr/exit 三联路径”。 | 局部 ID 唯一可观察；完整 S-06 OPEN。 |
| S-07 双向追溯 | `validate_view_binding.py` 检查 A/B/C 中候选 ID 与模型摘要，并核对 B 视图列出 Host 边 occurrence。 | 该验证器明确不覆盖 A/B/C 与规范源的完整语义双向覆盖、幽灵引用、遗漏和多重映射。 | OPEN；绑定摘要不能替代语义闭包。 |
| S-08 时间顺序 | 31 个 event 中 29 个 `time_raw` 明确为未知，仅 2 个包含非未知原始时间；33 个 transition 有相对顺序文本。 | 相对顺序文本未被证明为直接提交/事件/时间戳证据；不能据此推断先后。无直接依据的关系必须保留 `UNKNOWN`。 | OPEN；不得把自由文本顺序当实证。 |
| S-09 可复现性 | 同一输入、同一环境的重复生成字节一致。 | 尚未证明独立干净环境重放、冻结根路径包含性、manifest 自闭包、A/B/C 全量语义覆盖。 | partial PASS；完整 S-09 OPEN。 |

## 对下一候选的最小重建要求

1. **先封来源冲突**：规范源分别保存原始来源边、MAIN 处置推导边及被反证/仍冲突的来源断言；没有唯一裁决的边保持 OPEN，不自行补边或改 ID。
2. **规范化授权**：为 authority 明确主体、动作、对象、范围、来源、签发时点、生效/失效条件及关联事件；证据不足时显式 UNKNOWN，且相关执行分支停止。
3. **规范化守卫**：冻结有限且可执行的表达式语法、变量类型、判定域和默认拒绝行为；将所有 Host DAG 成功/失败边绑定到可编译表达式，并用负例验证互斥、穷尽、未知/漂移/缺件的单一停止出口。
4. **补命令和证据实体**：每条验证命令使用唯一 command ID，绑定唯一 stdout、stderr、exit 三联路径、工作目录、输入 SHA、工具版本和输出摘要；拒绝重用、缺项及幽灵路径。
5. **双向来源账**：对节点、边、产物、授权、事件、主张、命令与证据建立逐项 source occurrence 映射；从规范源生成 A/B/C，再从视图反查覆盖与幽灵项。
6. **时间关系只采直接证据**：每个先后结论绑定提交、事件或可核验时间戳；无法绑定则记录 UNKNOWN，并验证下游门不会将 UNKNOWN 当作已授权或已完成。
7. **完整复现**：由冻结输入在隔离干净目录生成候选、视图与 manifest；校验所有解析路径均位于候选根内，manifest/receipt 覆盖约定对象且不自指。

## 运行边界与下一步

- 本审计只读，不运行产品测试或 Host，不访问数据库、网络和媒体，不执行渲染，也没有改 R7 文件。
- R7 保持原样，仍为 `NOT_FROZEN_NOT_INDEPENDENTLY_REVIEWED`；完整 S-02…S-09 未通过，NL-013 未通过。
- 下一步应据此补充 MAIN 的候选重建合同/范围裁定，再建立单一新候选；每一门都要有独立、可复核的正反例和命令证据。不要把本审计作为验收回执，也不要在新候选全门闭合前起草后继实施计划。
