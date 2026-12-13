# NL-013 全矩阵规范源重建与冻结候选票 MAIN R1

日期：2026-12-13（Asia/Shanghai）  
决定者：MAIN  
状态：`AUTHORIZED_CANDIDATE_REBUILD_ONLY`  
项目阶段编号：NL-013（不改变 NL-001…NL-014 的唯一顺序）

## 1. 授权边界

本票授权制作**一个新的隔离矩阵候选**，并实现/运行候选内的静态语义检查与证据封存。候选由 MAIN 冻结，再交给未参与者独立复核。

本票不构成 NL-013 PASS、实施计划、T-A2、Host、生产代码、用户项目数据写入、H5、R9、媒体生成或 NL-014 人工验收授权。候选及其验证器不得访问 Host、项目数据库、用户素材、网络、GPU、ComfyUI 或服务凭据。

所有旧目录和历史字节只读：R1/R2/R5/R6/R6R1/R7、R8 实施计划、既有独审报告、回执、失败捕获和历史归档均不得覆盖、改名、删除或修补。当前 R7 只能作为历史派生候选/缺口证据，不能成为上游来源事实。不得在现有 R7 目录里继续修补。

## 2. 当前绑定基线与输入核实

候选启动前先在当前 worktree 记录 HEAD、branch、工作区状态、cwd、UTC 时间；逐个核对下面的实际路径与字节。实际 SHA 必须在候选 `input-baseline.json` 写全；若与已知摘要不符，停止相应抽取、保留不符事实并上报，不能猜测或静默重绑定。

- 本票绑定的根因复盘：`docs/process/NL013_R1_R2_ROOT_CAUSE_RETROSPECTIVE.md`（已知 SHA `b2368e895340879792c70b28aa6b9a6dfb6a653f34213cc9e5502b8e8c01d01a`）。
- MAIN 根因处置：`docs/execution/nl-014-consolidated-acceptance/NL013_MAIN_ROOT_CAUSE_DISPOSITION_R1.md`（已知 SHA `55c2cf01c833bd0de412f4685a27b76ef2b3198d8e554c79208ae3479251232c`）。
- MAIN 矩阵重建票 R3：`docs/execution/nl-014-consolidated-acceptance/NL013_B2_MATRIX_MODEL_REBUILD_TICKET_MAIN_R3.md`；它是本票的九门合同基础，逐项执行 S-01…S-09，不得缩窄。
- 权威源候选：冻结的 R1、R2、R8 原始来源/实现计划/独审输入及其原始 review；准确路径与 SHA 从 R7 `input-baseline.json`、Main 处置及候选本身逐字节重验。不要依靠相同文件名推断字节相同。
- 有约束力的后续 MAIN 处置：Host DAG R6、拓扑对账 R1、来源冲突处置 R1–R3、artifact-role R4、source-crosswalk R5；逐项记录路径、workspace、HEAD、完整 SHA、字节数和采集时间。
- R7：`docs/execution/nl-014-consolidated-acceptance/NL013_MATRIX_R3_WORKING_20261213_R7/` 仅作历史候选及 gap 输入；已知 matrix-source SHA `afde388ddc47e68540c764881a9b1206803696feda86cba640305eba27165e5f`，input-baseline SHA `92adefb931347215bf2ac1b2b6ae206197a400b71e6241435e2b4ecdddbbbf01`。确认其实际状态为 `WORKING_INCOMPLETE_NOT_FROZEN_NOT_INDEPENDENTLY_REVIEWED`。

所有源文件必须保留 source path、workspace 身份、HEAD、完整 SHA、字节数、采集 UTC；所有原文断言引用必须能定位到物理行/表格行及其 SHA。未能核实的记录列为 `OPEN/UNKNOWN`，不得依据 R7 的派生字段补写来源事实。

## 3. 唯一交付

建立全新唯一目录，例如 `docs/execution/nl-014-consolidated-acceptance/NL013_MATRIX_FULL_REBUILD_CANDIDATE_R1_20261213/`；目录已存在则使用新唯一后缀，绝不覆盖旧目录。至少包含：

1. `matrix-source.json` 与严格 JSON Schema：唯一规范化语义源；把 raw source occurrences、MAIN dispositions 和 derived execution model 明确分层，身份与跨图关系不作无依据合并。
2. `views/A.md`、`views/B.md`、`views/C.md`：由规范源确定性生成，或以逐字段独立 validator 证明双向一致；手写内容不得增加第二权威。
3. `source-inventory.json`：从权威 R1/R2/R8 来源独立提取全部可识别 claim、节点、边、产物、authority、状态迁移、事件、表行、ID occurrence 与散文断言；列出输入原文范围和提取覆盖。抽取失败/歧义逐条 OPEN，不能从作者已给出的集合推断全集。
4. `review-map.md`：逐条绑定 R1、R2、R8 的每项 finding 到精确 raw occurrence、规范源字段、A/B/C 视图位置、反例/回归以及 gate；没有来源事实支持的关闭项保持 OPEN。
5. `validation/`：冻结的 schema、可复现构建器、S-01…S-09 检查、反例/变异测试及 stdout/stderr/exit/argv/input SHA 证据。无网络依赖，不读取工作区外用户文件。
6. `manifest.json`、`INDEX.json`、`SHA256SUMS.txt`、`FREEZE_STATE.json`、`DELIVERY.md`：精确绑定输入和输出；记录真实命令、工具/Python 版本、HEAD、路径、时间及限制。完成前状态为 `NOT_PASS`，独立复核状态 `PENDING`；不得自签 PASS。

## 4. 必须完整执行的门

逐项采用 R3 票 S-01…S-09 的完整判据：严格 schema；无环/入口可达/终态完备；唯一 producer 或明确 external origin 且 consumer 闭合；授权时序和范围；守卫互斥且穷尽并 fail-closed；所有 ID 与证据绑定唯一；源与 A/B/C 逐 occurrence 双向完整；时间有直接证据否则 UNKNOWN；从精确 SHA 在干净候选副本重建、所有文件在候选根内且 manifest 自闭合。

特殊事实约束：

- Host 来源 §5.2 显式后继与 §10 可达性摘要的矛盾必须同时作为 raw source facts 保留；MAIN R6 的执行派生另列并绑定裁定，不得改写来源原文。可执行 DAG 的完整性要对独立的执行派生图计算，不得把来源冲突静默算成不存在。
- `FW-02…FW-08` 成功/失败 occurrence 是不同的边，即使 raw ID 相同也不可合并；ID 唯一检查针对 occurrence ID，同时保留 raw ID 与其重复来源事实。
- 16 个 guard 必须有可编译、确定、受限词表的判定表达式；逐域生成有限判定表，证明成功/失败互斥且穷尽。无法编码的来源语义不得被猜测，记 OPEN 且相应门不 PASS。
- `AR-W06` 与 `AR-50` 不得合并、改名或断言等价。各自 source occurrence、producer/consumer 逐来源提取；未获事实授权的跨图身份关系保留为 `UNRESOLVED/UNKNOWN`，不能凭空补一个 runtime handoff。
- authority 必须分别表达授权主体、动作、对象、范围、证据、生效/过期时间及动作时间；授权缺失/失效/范围不匹配有唯一停机边。
- 时间戳只能从对应的原始 Git/提交/事件证据直接提取；将 29/31 等历史未知时间原样保留为 `UNKNOWN`，不得以文件名、列表顺序、叙述先后推断真实时序。
- 原始散文中没有稳定 ID 的断言也要进入 occurrence inventory，赋候选内部 occurrence ID 且引用原文 SHA/行号；不得因“没有 ID”排除。
- 所有历史 finding 必须有可打红的反例：将复现/变异期望写入测试并运行；“找到一行映射”不等于 finding 关闭。

任何门不能被诚实地证明 PASS 时，候选仍是 NOT PASS，精确列出 OPEN/NOT_RUN 和原因；不要用重命名 gate、部分 PASS、计数覆盖或局部测试绿灯替代完整矩阵门。

## 5. 流程与协作停止条件

- 候选目录由本票作者唯一写入；不得更改 `docs/process/`、本票、总计划、NL-014、生产源码或任一历史目录。
- 最终 manifest 生成后冻结候选；把确切 manifest SHA 交 MAIN。之后任何修改作废该冻结，必须生成新候选轮并保留旧候选。
- 作者不做独立复核、不更新 NL-013 为 PASS、不创建后继实施计划、不启动 T-A2/Host。
- 若来源 SHA 不符、源事实与现有裁定冲突、模型必须假定方可闭合、原始信息无法完整枚举或出现第二次同根因结构问题，立即将其列为 OPEN 并交 MAIN；不得自选实质政策或历史事实。
- 未参与者独立复核由 MAIN 在冻结后另行派发。R4/R5/R7 作者不得担任 NL-013 的该复核人。
- 不提交、不 push、不 reset、clean 或 stash；工作区中的其他文件不是本票范围。

## 6. 最终汇报

只汇报新目录、输入基线摘要、候选 manifest SHA、S-01…S-09 每门状态和对应证据、R1/R2/R8 finding 总数及关闭/OPEN 对账、未执行事项、工作区改动清单。明确 NL-013 仍需 MAIN 冻结与未参与者复核；绝不声明 V1/V2、人验、Host 或产品通过。
