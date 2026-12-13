# NL-013 全矩阵语义缺口 MAIN 分流 R1

日期：2026-12-13（Asia/Shanghai）  
状态：`NOT_PASS / CANDIDATE_TRIAGE_ONLY / NO_SUCCESSOR_PLAN / NO_T-A2_OR_HOST`  
用途：把当前全矩阵门禁失败拆为候选可修项与规范来源待补项，避免通过补造事实或反复重跑候选来追求表面全绿。

本文件不是 NL-013 PASS、独立复核、MAIN 接受、后继实施计划、Host/T-A2 写入或人工验收授权。

## 1. 固定观察对象

- 候选：`docs/execution/nl-014-consolidated-acceptance/NL013_MATRIX_FULL_REBUILD_CANDIDATE_R1_20261213/`
- `matrix-source.json` SHA-256：`de098764f2c5615b3c2b30aa19331413cc5ee47d34e0e303391fd9a8f306d9e3`
- `validation/gate-report.json` SHA-256：`10319e9705261e01107cd0048175f853e295be10984b55562f9457fac7ec5dad`
- 两个 SHA 在本分流记录建立前逐字节重算一致。
- 门状态：S-01 PASS；S-02 FAIL；S-03 FAIL；S-04 OPEN；S-05 FAIL；S-06 OPEN；S-07、S-08、S-09 PASS。完整候选仍 `NOT_PASS`，不得冻结为通过。

## 2. 候选可修项

这些项目应由候选作者继续核对或实现；仅在原始 occurrence/来源证据支持时才能关闭。

| 项 | 当前证据 | 候选处理 |
|---|---|---|
| S-02-4 `HISTORY_EXECUTION_DAG` 终端分类 | `H-END`、`H-STOP` 两个可达分支端未分类 | 回到冻结源 occurrence 核对其明确的终端语义；能逐项绑定才分类。无源证据则保留 OPEN/FAIL，不按名字猜测。 |
| S-03-1 artifact producer/external origin 投影 | 多个 artifact 无唯一 origin；`STOP_RECORD` 有两个 producer，身份 unresolved | 对每个 artifact 回到源 role occurrence 与双向 consumer/producer 记录，排查是否是抽取/投影漏项。源未说明时保留 unresolved，不合并身份、不填入假 producer。 |
| S-05 决策表的实现正确性 | P-02/P-03/P-04 有重叠；P-01/P-02/P-02D/P-03/P-05 有未分类输入；P-02/P-03 有多条 failure exit | 逐项把 witness 对回冻结源行与 guard。若候选建模/状态空间错误则修候选；若源事实不足则升为规范来源缺口。不得为了通过而删减 witness、放宽未知态或臆造优先顺序。 |
| S-06-4 命令与证据三联 | 候选模型未登记 command collection，无法建立一对一 command→stdout/stderr/exit | 按重建票为候选验证命令建立唯一 command ID 与三联路径，捕获本候选实际只读检查。不能把候选验证命令伪称为历史源事实或产品执行证据。 |

## 3. 规范来源待补项

以下事实由上游来源决定。候选作者、验证器与 MAIN 不得自行补边、补时间、补授权或替来源消歧；必须由有权源文件维护者正式修订规范来源、生成新版本并绑定新 SHA。否则相关门保持 FAIL/OPEN。

| 项 | 精确缺口 | 所需的权威修订内容 |
|---|---|---|
| S-02-3 Host DAG 冲突 | R2 §5.2 显式成功边仅使 W-01 的 6/10 节点可达；同一来源 §10 声称 10 个节点全可达。MAIN R6 连续路径是派生解释，不能覆盖来源事实。 | 来源维护者给出正式修订版，逐边说明权威成功路径及与 §10 的一致关系；保留旧版与新 SHA、变更理由及 source-occurrence 对照。未修订前继续按 MAIN R6 对账记录双事实并保持 S-02 FAIL。 |
| S-03-5 Host edge guards | 16/16 Host 边没有 source-derived guard；现有 guard 只可能是候选提议，MAIN 来源处置要求上游新 SHA 后才可主张语义。 | 对每条边提供有类型输入、真值条件、互斥/穷尽规则及未知/缺失/漂移时的结果；各自绑定来源行与新 SHA。 |
| S-04-2 authority stop edges | 7 个 authority 中 5 个来源未登记对应停止边。 | 对每项缺失、失效、越域授权，来源明确唯一 fail-closed 停止出口及适用对象；不得从通用原则反推具体边。 |
| S-04-3 authority time | 所有 authority 的 action/effective/expiry time 均 UNKNOWN。 | 提供直接、可审计的签发/生效/过期/消费事件证据及顺序；若历史上确无证据，则保持 UNKNOWN，S-04 不通过。 |
| S-05 输入分类/优先规则 | overlap 与 unclassified witness 是否可被源语义唯一判定尚未证明。 | 对每个 witness 输入域在规范来源中明确互斥、穷尽及唯一停止规则，并明确未知态；新规则需有源 occurrence、新 SHA 和负例。 |

已存在的 MAIN 处置明确：Host DAG 的来源矛盾在正式来源修订与新 SHA 前维持 OPEN/FAIL；R6 推导不能回写成来源声明。参见 `NL013_MAIN_R6_TOPOLOGY_RECONCILIATION_R1.md` 与其引用的 R1/R2/R3 来源处置。此记录不撤销这些处置。

## 4. 停止与恢复规则

1. 候选作者可完成第 2 节中可由冻结源直接证明的修正，重建候选并运行完整 S-01…S-09；旧候选、旧门禁报告和失败证据不得覆盖。
2. 第 3 节的上游修订未到位时，完整矩阵可以如实交付 `NOT_PASS`，不能冻结成通过，也不能进入后继计划、T-A2 或 Host。
3. 如有权源维护者无法给出第 3 节需要的语义事实，MAIN 应把对应项交给项目决策者确认；选择保持 OPEN 会继续阻断 NL-013 后继阶段与 NL-014 技术就绪。不能以有界例外追溯豁免现有起草前矩阵门。
4. 新来源版本到达后，创建新候选并冻结全部来源 SHA，再运行门禁；不得在本候选中静默重绑定来源。
5. 只有完整候选 S-01…S-09 按冻结源 PASS、未参与者对同一冻结字节独审 PASS、MAIN 接受后，才可编制后继计划。NL-014 仍需等 NL-011 稳定并经过其独立复核。

## 5. 验证边界

本分流只读使用候选 gate report 与规范来源处置，不访问 Host、数据库、网络、GPU、媒体或服务凭据。它不把门禁失败归因扩大为产品故障，也不把候选结构通过等同 NL-013 或 V1 通过。人工验收继续集中到 NL-014，当前 `human_acceptance=false`。
