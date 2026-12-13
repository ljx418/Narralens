# NL-011 完整 Readiness 候选 R5｜MAIN 实施票 R1

日期：2026-12-13（Asia/Shanghai）  
状态：MAIN 已批准执行的候选重建票；完成后仍须 MAIN 核验、冻结、未参与者独立复核。  
版本：NL-011 / V2。  
候选目录：`docs/process/NL011_READINESS_CLOSURE_CANDIDATE_R5_20261213/`（若已存在，先检查是否属于本票；不得覆盖）。

## 1. 目标与边界

从当前权威来源重建一份**完整、可审、可冻结的 NL-011 readiness 候选**。它必须整合此前 R13 窄项结果、NL-011 完整 source/assertion/consumer/test/command 关系、tool identity/H5 门和 Route B 计划，但不得将任何局部 PASS 升格为阶段 PASS。

R4 仅作为未冻结的历史修复候选及事实输入；本票创建独立 R5 目录，不修改 R4、R3、R2、R1、旧捕获、历史归档或生产源码。R4 round-2 的 supersession 机制和 25 项声明漂移不自动成为 R5 的冻结规则；R5 捕获必须针对最终固定内容生成，最终 strict 与 frozen 均要求 **0 drift**。捕获后需修正文档时，停止本轮并在同一候选内以新的唯一标签完整重捕受影响证据，或另起保留历史的新候选；禁止回填旧捕获、改写历史证据或无记录修改冻结输入。

本票不授权 PLAN、runtime freeze、EXECUTE、H5、实际 Route B 变异/破坏性恢复/重放、Host 写入、网络下载、GPU、媒体渲染或产品全套测试。Route B 需精确列出计划命令和三联输出位置，并如实标记 `NOT_RUN`；不得为了让矩阵看起来完整而执行。

## 2. 权威输入与精确基线

R5 必须建立自己的独立 `PINNED_INPUTS` / source lock，不能继承旧候选的摘要作为本轮观测。至少核对并记录：

1. 当前实际实现工作树的仓库根、branch、HEAD、dirty/clean 状态与捕获时间；不得将 MAIN 交接 SHA 或其他 worktree SHA 冒充当前内容。
2. NL-011 normative source：R7 原始合同及各轮 readiness、R2/R3/R4 历史、R13 窄项证据、ROOT CAUSE retrospective、dependency closure draft、runtime graph/disposition、tool-provenance-reopen 的精确相对路径、字节数、SHA-256、来源角色和是否历史/规范/仅作发现。
3. 当前源、source-lock、CAND/PREP、执行模板、test assertions、唯一命令和 H5 verdict 的逐边关系。导入扫描仅可发现候选依赖，不能直接成为 normative lock。
4. 所有来源间的冲突、未知项、未运行项、不能证明的消费者或事件身份。不得用推断补齐，不得把 UNKNOWN 写成“无”。
5. R4 R2 package 及 DELIVERY_NOTE_R2 仅作事实输入。记录其当前目录实际 hashes；不要引用报告中的缩略 hash 代替重算。

每个输入必须有唯一身份、来源说明和当前读取摘要。来源闭包采用一份权威 Registry 驱动 derived source-lock、候选清单、执行检查和摘要；不得手工维护互相独立的同义范围表。若某关系没有可核实 source/test/command，状态就是 `OPEN`，不得由文本校验器替它关闭。

## 3. 必需 readiness 条件

### 3.1 完整关系闭包

按权威 R7 合同重建覆盖面，逐项实现双向可追溯：

`assertion → normative source → production consumer/producer → direct test assertion → unique command/capture → evidence artifact`

并逐项反向验证每个 Registry ID 均可回到规范断言。Scope 应覆盖真实 Host driver、静态和动态导入、生产消费者、测试中的正反断言、CAND/PREP、执行模板、source-lock、权限/工具身份和最终 verdict 消费者。类型依赖、运行依赖、注释/示例、已排除节点需显式分类与理由；不得以文件数量或扫描器节点数代替语义闭包。

机器校验不得仅检查标题或关键词。每条断言必须绑定可观察语义、期望结果、具体文件/符号或测试断言锚点、唯一命令及输出三联。断言、Registry、模板、锁文件和 captured commands 应互为闭包；孤儿、多余、重复、漏项和同义 ID 分叉均 fail-closed。

### 3.2 tool.version 与 H5

- 持久化 `tool_json` / 非空 `tool.version` 的存在，仅能证明记录行为；除非有真实本次输出绑定，不能证明“该视频实际使用的精确 renderer binary/version”。
- `tool.version` 完整实际身份及 H5 verdict consumer 仍为 `OPEN` 时，普通 H5 `PASS` 必须被 readiness gate 拒绝。候选不得把读回/字段存在测试称为 H5 通过。
- 任何准许例外都必须先有 MAIN 对精确例外、风险和替代证据的书面裁决；本票没有该例外，作者不得自创豁免。
- H5 始终 `NO-GO / NOT_RUN / unauthorized`。候选记录 authorization bits 全 false，并阻止任何 downstream runtime action。

### 3.3 Route B 五组变异/复原目录

依据权威 R7 §6.1–6.3 与 MAIN 处理记录，逐列 `M-A…M-E`，每组至少包括：

1. 唯一 mutation ID、目标字节/来源/保护条件、预计拒绝的**语义类别**和断言锚点；setup error、TypeError、超时或任意红灯不得计作目标拒绝。
2. mutation 命令与唯一 `stdout`、`stderr`、`exit` 路径。
3. restore 命令，证明恢复**原始字节**的检查命令及其唯一三联路径。
4. restore 后重新执行 PLAN/base predicate 的唯一命令与三联路径，证明全部适用基线 predicate 恢复。
5. 每项均使用新的、唯一、不复用的 command ID；Registry 与命令账本双向相等。
6. 此轮所有 Route B 命令和三联只登记为 `PLANNED / NOT_RUN`，并明确它们不是执行证据。实际运行需另外的明确授权。

总计应为 5 组 × mutation/expected rejection/restore/base PLAN 的 4 个明确操作槽（R7 若将组内操作细分，则按规范原子步骤增加，不可减少或聚合），所有 20 个基线操作槽必须可逐项检查命令唯一性与路径唯一性。若无法精确复原目标或无法定义语义拒绝类别，该组保持 OPEN 并说明原因。

## 4. 候选包与证据要求

候选目录至少包含：

- `00_EXECUTION_SUMMARY.md`：范围、版本、精确输入身份、状态、命令总表、所有 PASS/OPEN/NOT_RUN、限制与下一个合法门。
- `PINNED_INPUTS.json` 与 source lock：每项精确路径、bytes、SHA-256、角色、来源和状态。
- 单一权威 Registry：所有 assertion/source/consumer/test/command/evidence 的稳定 ID 与双向引用。
- `CLOSURE_MATRIX.md`：逐条需求覆盖和反向闭包。
- `ROUTE_B_COMMAND_MATRIX.md`：20 个唯一命令槽、预期语义、三联路径、`NOT_RUN` 与授权门。
- `TOOL_VERSION_AND_H5_GATE.md`：普通 H5 PASS 拒绝规则、证据边界、未授权说明。
- `OPEN_ITEMS.md`：每个未解决事实/风险的 owner、证据缺口和关闭条件。
- `INDEX.json`、`SHA256SUMS.txt`、`FREEZE_STATE.json` 及一次性捕获脚本。
- `evidence/commands/<unique-id>.stdout|stderr|exit|meta.json`：所有本轮**实际运行**的只读/静态验证命令。不得伪造 Route B 三联；其计划路径可写在 matrix，但文件不应以伪输出冒充实际回执。

所有摘要、矩阵、索引、脚本和命令清单先完成并由作者检查，再执行最终捕获。最终对捕获字节复核：strict=0 drift、frozen=0 drift、manifest 全项一致、unique command binding 双向闭合、所有证据路径可读且与 meta 输入摘要相符。任何失败都保持 NOT_READY。候选不得自行声明独立 PASS 或 MAIN 接受。

## 5. 最小自检与停止条件

- 仅运行构建候选所需的只读检查和候选本地检查；不运行产品 E2E/H5/PLAN。
- 对 schema、命令捕获、manifest、source lock、Route B 计划表和 H5 gate 做正向与 fail-closed 负例检查。负例不得触碰 production/Host 或真实 Route B 目标；使用临时隔离副本。
- 记录每条命令原文、唯一 ID、开始/结束时间、exit code、stdout/stderr 路径及输入摘要。
- 当前 worktree 若出现作者无权处置的改动、权威源冲突、实际权限边界要求或无法验证的输入，停止该命令并将对象设 OPEN；不自动改 MAIN 计划、生产代码或旧候选。
- ClaudeCode 报 429 时按流程停止本票并汇报，不自行转交其他 agent。

## 6. 交付给 MAIN 的报告

候选完成后仅提交候选目录路径、摘要和输入 SHA、全部检查命令/exit/三联位置、Route B `NOT_RUN` 声明、剩余 OPEN 项、所有 authorization bits、工作区状态。将候选保持未冻结/未独审，等待 MAIN 核验；不得触发下一阶段、不得提交或推送。

