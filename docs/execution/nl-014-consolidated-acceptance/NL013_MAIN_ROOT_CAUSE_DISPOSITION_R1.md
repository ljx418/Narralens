# NL-013 Matrix A/B/C 根因复盘的 MAIN 处置 R1

日期：2026-12-12（Asia/Shanghai）  
责任：MAIN  只读基线与目录：`/mnt/c/workspace/videoworkline/Narralens`，branch `migration/m2.2-coordinator-persistence`，HEAD `5bfd7ac68990ea59b5ecb89daeaab958ed5a17a8`  
性质：项目级处置与后续文档设计授权；不是独立复审、实现验收、Host 写入授权或 NL-014 人工验收。

## 1. 处置决定

**接受根因判断，批准有限范围的矩阵模型重建候选；不接受 R1/R2/R8 为通过基线，不豁免任何既有门，不授权 T-A2、Host 写入或后继生产实现。**

NL-013 的冻结矩阵必须先从单一规范化模型生成或核验。只有新候选完成冻结并经未参与者独立复核 PASS，MAIN 才能另行评估是否签发下一阶段实现授权。复核通过本身不会自动扩大授权。

## 2. 本处置绑定的失败事实

以下报告来自 Orca 工作区 `Narralens-agents/main-integration`，均按其原文件字节绑定；不得把其报告内容移写成通过：

| 基线 | SHA-256 | 结果 |
|---|---|---|
| `docs/execution/nl-014-consolidated-acceptance/NL013_B2_PREDRAFT_MATRIX_ABC_INDEPENDENT_REVIEW_R1.md` | `adc2a2ddb17ab90057a95874ad60f68f70697f4342abc3ad2bad58597af801ee` | NOT PASS，BLOCKER=2 / MAJOR=5 / MINOR=1 |
| `docs/execution/nl-014-consolidated-acceptance/NL013_B2_PREDRAFT_MATRIX_ABC_INDEPENDENT_REVIEW_R2.md` | `d956ed436947df5e765461f653cc2db0a332687d3bc5d9662689ea34ea8b8718` | NOT PASS，BLOCKER=1 / MAJOR=5 / MINOR=1 |
| `docs/execution/nl-014-consolidated-acceptance/NL013_B2_R8_INDEPENDENT_REVIEW_CODEX_R1.md` | `95e01198d8573805e6b8b8c8ece90fe08aafa7986092ec56a48c130a4776635a` | NOT PASS；R8 越过起草前独立矩阵门；T-A2/Host 未获授权 |
| `docs/process/NL013_R1_R2_ROOT_CAUSE_RETROSPECTIVE.md` | `b2368e895340879792c70b28aa6b9a6dfb6a653f34213cc9e5502b8e8c01d01a`（MAIN 工作区当前字节） | MAIN 根因复盘，不是独立意见 |

R1/R2/R8 候选与审查原件必须逐字节保留在各自历史目录。上表哈希只绑定明确标注的字节，不推断另一工作树中的同名文件相同；新候选必须在其自身 manifest 中记录审查输入的完整路径、工作树、HEAD、完整 SHA 和采集时间。

## 3. 接受的根因与必须解决的问题

复盘提出的根因成立：Host DAG、输入生产/消费、授权边界、状态迁移、失败出口和证据身份分别散落在正文、表格、图与相互引用中，没有统一的规范来源和冻结前语义检查。由此出现成功路径跳过必需产物、后继授权被错误地作为前置输入、失败条件重叠或没有出口、历史事件归属误配等问题。摘要或 ID 覆盖检查通过不能证明这些逻辑关系正确。

新的矩阵候选必须具有唯一规范化源，至少逐项建模：

- 节点、唯一边 ID、入口和终态；
- 边守卫谓词及其判定域；
- 每个输入/产物、唯一 producer、consumer，或具名外部来源；
- 预先存在条件、动作授权、动作产物、完成后验收四类事件的区别；
- 状态机及状态迁移的前置、提交者和证据；
- 失败、漂移、缺件、未授权、未知身份等 fail-closed 出口；
- 原子 claim occurrence、来源引用、事件身份及明确的时间顺序证据。

A/B/C 各视图只能由该规范源生成，或由机器检查证明与其逐项一致；手工复制的第二份事实表不得成为独立权威。

## 4. 候选冻结前必须满足的检查

以下都是新候选的静态/语义门。检查结果应保留命令、版本、exit、stdout、stderr 与输入 SHA；任何一项失败均冻结候选为 NOT PASS：

1. DAG 无环；从入口可达全部必需节点；每个可达终态可分类。
2. 每个消费输入恰有一个合法 producer，或显式声明且可核验的外部来源；不得把动作后产生的授权、文件或状态作为同一动作的写前条件。
3. 同一判定域内的成功/失败守卫互斥且穷尽；未知、非法、漂移、缺件与未授权均有唯一 fail-closed 结果。
4. 节点 ID、边 ID、产物 ID、事件 ID 唯一；命令/证据 ID 与实际路径唯一绑定。
5. A/B/C 与规范源双向覆盖：源中每个必需 claim/event/node/edge 均在规定视图出现，每个视图引用都反向对应源；不允许仅按计数、前缀或字符串命中判定。
6. 每条历史顺序都有直接时间/提交证据；缺少证据时标 `UNKNOWN`，不得推断。
7. 对规范源与生成视图做冻结摘要后，独立复核者可从精确 SHA 重算所有门。

## 5. 范围与停止条件

- 当前只允许形成一个**矩阵模型重建候选与验证方案**，不执行模型中描述的 Host 操作。
- 本处置不允许新增或启动 R9、T-A2、Host 写入、production route、用户项目数据变更、资源下载或重型渲染。
- 新候选冻结后交给未参与者独立复核。若发现新的 BLOCKER/MAJOR，先按根因类别修复；同一根因在新候选再导致一次复审失败时，暂停局部修补，重新复盘方法，不继续累积补丁。
- 只有独立复核 PASS 且 MAIN 在后续单独记录范围、输入 SHA、写入根、停止/回滚方案及授权人后，才可考虑下一阶段执行票。未记录即未授权。
- 当前 NL-013 仍为 **NOT PASS / IMPLEMENTATION NOT AUTHORIZED**；本处置不改变这一状态。

## 6. 与后续 NL-014 人工验收的关系

NL-014 集中人工验收仍只在 NL-011 与 NL-013 技术状态稳定后刷新。用户此前要求集中到 NL-014 才人工验收；本文件不要求用户当前审查，也不代签。通用规模/100+ 镜头性能验证仍按已批准范围迁至 V2；六章验证片的内容、镜头、旁白、字幕、图解/动效、可编辑修改与再次导出质量责任仍保留在 V1。
