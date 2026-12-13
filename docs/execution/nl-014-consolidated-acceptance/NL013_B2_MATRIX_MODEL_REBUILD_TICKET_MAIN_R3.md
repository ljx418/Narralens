# NL-013 Matrix A/B/C 规范源重建票 MAIN R3

日期：2026-12-12（Asia/Shanghai）  
前置处置：[NL-013 MAIN 根因处置 R1](NL013_MAIN_ROOT_CAUSE_DISPOSITION_R1.md)  
范围：只编制一个新的、可冻结的矩阵模型候选；本票本身不构成独立审查、实施计划、T-A2/Host 授权或项目验收。

## 0. 当前放行状态

允许编写矩阵模型候选并准备静态/语义验证。禁止在候选独立复核 PASS 之前创建后继实施计划、启动 T-A2、运行 Host 或写入正式项目。NL-013 当前仍为 **NOT PASS**。历史 R1/R2/R8 文件和摘要必须逐字节保留。

## 1. 唯一交付

交付一个冻结目录，至少含：

1. `matrix-source.json`：唯一规范化源；所有权威节点、边、产物、事件、状态迁移和外部来源只能在此定义。
2. `views/A.md`、`views/B.md`、`views/C.md`：由规范源生成，或由确定性校验器逐字段核对；不能手工增添第二份权威事实。
3. `validation/`：源格式、图关系和视图双向覆盖的静态校验器及冻结输入/输出证据。校验器不得接触 Host、项目数据库、用户素材或网络。
4. `manifest.json`：每个文件的路径、字节数、完整 SHA-256、生成/校验命令与版本、stdout/stderr/exit 收据位置、基线工作树和 HEAD。
5. `review-map.md`：将 R1/R2/R8 每个 finding 映射到规范源字段、生成视图、验证规则及回归用例。

不得把既有 R1/R2/R8 目录覆盖或改名。新候选放入独立的新版本目录，不以旧目录的局部覆盖作为修复。

## 2. 规范源最小数据模型

规范源必须通过 JSON Schema 严格校验，未知字段拒绝。至少包含：

- `schema_version`、`candidate_id`、`based_on`（历史输入路径、工作树、HEAD、完整 SHA、观测时间）；
- `nodes[]`：稳定且唯一的 `node_id`、类别、责任主体、输入、产物、执行前置、所需授权、成功/失败结果；
- `edges[]`：唯一 `edge_id`、起点/终点、判定域、可机器求值的守卫表达式、优先级/排他组；
- `artifacts[]`：唯一 ID、类型、producer 恰为一个节点或显式 external origin、consumer、形成时点、内容身份/摘要策略；
- `authorities[]`：授权主体、适用动作/对象/范围、来源证据、有效区间；授权必须在动作前存在且满足范围；
- `state_transitions[]`：来源状态、目标状态、触发事件、前置、提交点、可观察证据；
- `claims[]` / `events[]`：原子主张和事件身份、唯一 occurrence、支持来源、时间证据、置信/未知状态；
- `terminals[]` / `failure_outcomes[]`：终态分类、停止原因、允许后续动作（默认空），不得隐式继续。

字段定义、受限词表和守卫表达式语法必须同目录冻结；禁止在 Markdown 中以自由文本改变规范源语义。

## 3. 必需静态/语义检查

以确定性命令完成，所有检查对冻结候选只读：

| Gate | 判定 |
|---|---|
| S-01 Schema | 候选符合固定 schema；未知键、缺键、重复 ID、非法类型均非零退出 |
| S-02 Graph | DAG 无环；入口可达全部 required 节点；所有可达分支到达唯一分类终态 |
| S-03 Producer/consumer | 每个输入恰有一个 producer 或一个具名外部源；每个产物的 consumer 与依赖双向闭合 |
| S-04 Temporal authority | 前置授权在动作前生成且范围匹配；动作后产物不能充当前置；无前置授权时唯一 fail-closed |
| S-05 Guards | 每个判定域内成功/失败守卫互斥且穷尽；未知/非法/漂移/缺件/未授权全部命中唯一停止边 |
| S-06 IDs/evidence | node/edge/artifact/authority/event/claim/command/evidence ID 唯一；一个命令对应唯一证据三联路径 |
| S-07 Bidirectional trace | A/B/C 和规范源逐条双向闭合；漏项、多项、幽灵引用均失败；不得以数量或子串命中代替语义映射 |
| S-08 Chronology | 时间先后有直接提交/事件/时间戳证据；无证据标 `UNKNOWN`，不得推断先后 |
| S-09 Reproducibility | 从冻结 SHA 重跑生成器/校验器，视图与摘要逐字节一致；路径不能逸出候选根 |

所有 Gate 均 PASS 且输入候选 SHA 完全绑定才可请求独立复核。任何 OPEN 或未执行项保持显式状态，不得标 PASS。

## 4. R1/R2/R8 必须回归覆盖的语义

至少逐项覆盖：

- build 之前不得要求 build 之后生成的 repo/ledger/migrations；
- 成功路径不得跳过后续 consumer 所需产物；
- 事后授权不能倒置为事前授权；
- 同一判定域成功和失败不得同时成立，也不得留下未分类输入；
- 缺件、摘要漂移、来源归属不明、权限不足、异常终态只允许 fail-closed；
- 源表、视图和 finding 引用必须双向对应且 occurrence 原子化；
- 历史文件、审查意见、接受/拒绝状态按各自事件身份记录；未知顺序保持 UNKNOWN；
- 任何 review PASS、H5 readiness、阶段技术关闭和人工验收必须作为不同状态，不能互相推导。

具体 finding 的逐项输入和历史 SHA 以 R1/R2/R8 原报告本身为准。复核包必须记录这些原件的绝对工作区路径与 SHA，不得依赖“同名文件就是相同字节”的假设。

## 5. 独立复核与后续授权

候选冻结后由未参与者以只读方式独立复核；报告应记录输入 manifest SHA、逐 gate 结果、BLOCKER/MAJOR/MINOR、未运行项。候选被修改即旧复核失效，必须重新冻结/复核。

- 独立复核 NOT PASS：只修根因相关项并重新冻结；重复同一根因失败时暂停局部补丁并回到方法复盘。
- 独立复核 PASS：只说明矩阵候选符合该设计门，不自动授权任何实现或执行动作。MAIN 必须另行签发明确、受范围限制的实施决议，才可讨论 T-A2/Host。
- 当前不批准 T-A2、Host 写入、R9、网络下载、媒体/GPU/渲染或用户项目状态变更。

## 6. 最小交付摘要

完成者仅提交候选目录、manifest SHA、所有 Gate 的 exit 及证据索引、R1/R2/R8 finding 映射、OPEN/NOT_RUN 项、变更文件清单。不得提交或 push；不得声称 NL-013 通过、V1 已验收或 NL-014 可供人工验收。
