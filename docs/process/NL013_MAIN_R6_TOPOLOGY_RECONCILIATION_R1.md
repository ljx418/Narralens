# NL-013 MAIN 对 R6 拓扑候选与来源冲突的再对齐 R1

日期：2026-12-13（Asia/Shanghai）  
决定者：MAIN  
状态：`SOURCE_CONFLICT_REMAINS_OPEN / S-02_FAIL / NO_SUCCESSOR_PLAN / NO_T-A2_OR_HOST`  
范围：澄清 R6/R6R1 候选与既有来源裁决的关系；保留所有来源和候选原件。本文件不构成矩阵 PASS、独立复核或执行授权。

## 1. 精确输入

| 输入 | SHA-256 | 作用 |
|---|---|---|
| `NL013_MAIN_SOURCE_CONFLICT_DISPOSITION_R1.md` | `d33da3c0f0eac57a77fb7aec1471d4e4e21e8b95b517a50e39a25b5498439586` | R2 明示边与汇总结论冲突：不补入来源没有列出的边；S-02 保持 FAIL，除非上游正式修订并给出新 SHA |
| `NL013_MAIN_SOURCE_CONFLICT_DISPOSITION_R2.md` | `2dc9f923c759530d69877850f7c7f8608b95b4a71f0443fcda6ecb6c442922a1` | FW-02…FW-08 在不同 occurrence/分支复用；模型身份不能替来源消歧，guard 未定义仍 OPEN |
| `NL013_MAIN_SOURCE_CONFLICT_DISPOSITION_R3.md` | `b18d25b0d82d5a86b3716d075303245a3e5259e8a48a25589035f708e21d56d2` | 继续保留来源角色及唯一 occurrence 限制 |
| `NL013_MAIN_HOST_DAG_DISPOSITION_R6.md` | `f4abf6df04ba82d3723925fba1eccf88131b2dd9becd298d1b5f0dd19c4db616` | R6 允许在隔离候选中采用 producer/consumer 顺序形成连续成功路径 |
| R6R1 `input-baseline.json` | `f17397b1147a940bfef9f3f95c8434e9d41ce0b3758bc16e292426fcb9a949ee` | 冻结 29 个输入/支持材料；含来源处置 R1/R2/R3，但不含 MAIN R6 disposition、R3 rebuild ticket、MAIN root-cause disposition 或完整 R6 修复票的 SHA 绑定 |
| `NL013_R6R1_INDEPENDENT_REVIEW_R1.md` | `134c140d11b1c6d02e1fe585d61c5b3243c19130837b6284d5889b76328d881e` | 窄审查 PASS；范围仅三视图绑定与 edge-id 重算，不审完整 S-02 或全矩阵 |
| `NL013_MAIN_ROOT_CAUSE_DISPOSITION_R1.md` | `55c2cf01c833bd0de412f4685a27b76ef2b3198d8e554c79208ae3479251232c` | 接受根因、允许形成新矩阵候选；仍要求完整 S-01…S-09，未授权 T-A2/Host |
| `NL013_B2_MATRIX_MODEL_REBUILD_TICKET_MAIN_R3.md` | `1f7f1ddbc7db0f3417cf8619c2a164cf0fdb0915bcc6ddeb5ea774ac7852c7f2` | 完整矩阵重建范围及 S-01…S-09 门槛 |

上表摘要已对本工作树相应文件逐字节重算。R6R1 review PASS 仅关闭其票内两项；不把未绑定输入追溯视为已审查。

## 2. 裁定

1. R6 的连续成功路径是 MAIN 在派生候选中的依赖顺序解释，不是 Matrix B R2 的原始显式边，也不能反向证明原始来源没有矛盾。
2. R1 对来源的优先级要求仍然有效：R2 §5.2 的明示成功边和 §10 的“全部节点可达”汇总结论必须同时保留并分别建模；不能用依赖顺序、业务常识或 R6 候选覆盖任何一方。
3. 因来源没有正式修订版及新 SHA，Host DAG 的规范语义仍未唯一确定。FW 标签重复和 16 个 guard 未编译也继续是未解决项。因此完整 S-02 维持 `FAIL/OPEN`。任何 R6/R6R1 局部检查结果均不得把该状态改成 PASS。
4. 本裁定不撤销 R6/R6R1 历史结果，不改写 R1/R2/R3，不追溯豁免 R8 起草前矩阵门；不接受或编制后继实施计划，不授权 T-A2 或 Host 写入。

## 3. 允许的后续工作与停止条件

- 可继续整理一个新隔离候选的来源忠实性表示：逐条保留原始边、汇总结论、重复 label occurrences、guard 的原始状态，以及 MAIN 推导边；清楚标注来源事实、推导解释和冲突状态，禁止把推导边呈现为来源声明。
- 新候选输入清单须绑定本文件、根因复盘与处置、R3 重建票、R1/R2/R8 原件、R6/R6R1 候选及复核的精确 SHA。每项 finding 与规范源/视图/验证器双向映射。
- 如果新候选在不修改来源、不推断语义的条件下仍不能满足 S-02，则如实冻结为 NOT PASS 并记录阻塞为“上游规范来源需正式修订并产生新 SHA，或由有权决策者另行批准明确的有界例外”。不能为了取得 PASS 改写来源或扩大 MAIN 推断权限。
- 只有满足 R3 票要求、全量 S-01…S-09 通过、候选与输入冻结并经未参与者完整独立复核及 MAIN 接受后，才可进入下一阶段计划。Host/T-A2 仍需单独授权。

## 4. 非目标与验证界限

本文件是 MAIN 的书面边界裁定，不是未参与者独立复核。本轮没有运行矩阵 validator、功能测试、Host、T-A2、构建或媒体任务；没有产生产品行为证据。NL-013、NL-011、NL-014 均未关闭，用户集中人工验收仍待 NL-014 正式验收包技术复核通过。
