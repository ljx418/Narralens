# NL-011 R3 · R2 独审 MAJOR 定点修复票

日期：2026-12-13（Asia/Shanghai）

## 目标与边界

基于 `NL011_READINESS_CLOSURE_CANDIDATE_R2/` 的独立复核报告修复交付缺陷，产出全新、可冻结复核的 R3 候选。R2 包、R2 冻结收据和 R2 独审结论均为不可变历史；不得改写或覆盖。R3 仍可得出 NOT_READY，严禁以“修好候选包”冒充 readiness PASS。

独审基线：MAIN 冻结收据 `NL011_READINESS_CLOSURE_CANDIDATE_R2_FREEZE_MAIN_R1.json`；Orca Task `task_b133e97ecfc5` / Dispatch `ctx_3e468a8839ea`，结论 NOT PASS（BLOCKER=0 / MAJOR=3 / MINOR=1）。

写入边界：仅新建 `docs/process/NL011_READINESS_CLOSURE_CANDIDATE_R3/`、本票指定的执行报告（放在 R3 包内）及本票；禁止修改生产源码、当前项目计划、既有审查/证据/用户材料、R1/R2 候选、冻结收据与 NL-013 文件。

## 必须关闭的复核发现

### R3-M01：修正 tool.version 门条件

- R2 `04_OPEN_ITEMS_R2.md` OPN-14 将条件写反。按 R7 §8、registry `closure_rules` 的既有规范，明确记载 **tool.version=OPEN 时必须阻止普通 H5 PASS；只有满足已冻结关闭条件才可 PASS**。
- 在 R3 的规则和完整性检查里使用同一语义；添加一正一负可打红用例：OPEN 输入不得出现普通 PASS；已关闭输入仅在所有必要关系闭合时允许候选通过相应静态规则。
- 本项只修正 readiness 判据文字/验证逻辑，不创建 H5 的 PASS 消费者；若真实执行时仍没有 verdict consumer，仍须将 tool.version 保持 OPEN。

### R3-M02：使 relation registry 的 covers 与直接测试关系双向闭合

- 修正 R2 中 VS-04 / VS-10 的 `covers` 与 direct_test 目标错配；修正 VS-12 未反向涵盖 F4-6 的遗漏。
- 逐项检查 VS-05/07/08/13/14/15/16/17/18/19/20。只有实际测试中存在与 assertion 语义相符的直接断言，才可作为 direct_test 绑定；“某测试文件能导入相关 store”、文案中提到、测试标题相似都不算直接证据。
- `CONTRACT-SHAPE` 不得绑定只证明 terminal lease 清理的测试来声称请求/响应/产物契约完整。没有直接断言时标 `OPEN` / `partial`，说明确切缺口；不得虚构测试、覆盖或 PASS。
- registry schema/checker 必须执行双向关系约束：每条 closed verification 都要至少绑定一个语义匹配的 production assertion 与 direct test，所有绑定必须反向列出一致的 requirement/verification ID；没有 direct test 的 verification 只能 OPEN。报告列精确路径、实际 test title、test assertion 行锚点和覆盖语义。
- 增加 checker 回归用例：错配、孤儿 verification、孤儿 requirement、反向遗漏、仅间接导入、错误测试语义全部失败；正确的一对多映射通过。
- R2 C10/C11 的静态关键词/正则扫描不能证明“全树不存在比较器”。R3 只能表述其实际证明范围；若无规范化结构化验证，不得声称绝对不存在。

### R3-M03：冻结校验器 fail-closed

- R3 完整性校验要提供明确严格/冻结模式；在冻结模式下，任何未列入 INDEX/SHA256SUMS 的包内文件均失败，包括 `evidence/` 中无 meta 的文件。不得自动把它归类为 in-flight 并忽略。
- 严格校验必须重算 INDEX 对每个路径记录的 SHA-256 与 byte size，并与磁盘逐字节一致；再校验 SHA256SUMS 与 INDEX 路径集完全一致，且两者均不遗漏候选文件。
- 加回归用例：篡改 bytes、size、hash、路径集、加未登记 evidence 文件、删除被列文件、重复路径、路径越界都必须失败；冻结候选的实际严格模式通过。
- 不得以 R2 复核者额外手工复算弥补 R3 checker 的能力缺口；报告和校验器声明的保证范围必须一致。

### R3-M04：修复命令输入绑定并保留不可重演事实

- R2 MINOR：对新捕获的每个命令，记录实际 argv、cwd、时间、exit、stdout/stderr 及所有输入文件摘要；至少绑定被测脚本/validator、所读 R3 清单与 registry 的 SHA-256。检查器输入随 R3 版本变化时须有对应哈希。
- 对 C14/C01 等历史输入副本确实不存在或已被覆盖的事实原样披露，禁止伪造重放或补写历史 SHA。新捕获使用新的 command ID，不覆盖旧证据。

## R3 交付与检查

1. R3 包必须保留 `NOT_READY`、未关闭项和所有禁止声明；列出本轮具体修复、仍未关闭要求和历史边界。
2. R3 的 INDEX、SHA 列表和 integrity checker 由 R3 包生成；在严格冻结模式下完整校验，记录真实命令三联与输入哈希。
3. 逐项输出 R3-M01…M04 的证据映射、实际测试名及断言锚点、结果、exit code；任何证据缺失继续 OPEN。
4. 不运行或授权 PLAN、runtime freeze、EXECUTE、H5、Host 写入、网络下载、GPU/ComfyUI、渲染或高资源任务；不得编辑生产 implementation 来“补绿”。
5. 完成后只提交 worker 报告；候选由 MAIN 对账冻结并交未参与者独立复核。未到 MAIN 复核前不得声明 R3 包已独审。

## 429 与资源

若 ClaudeCode 返回 429，立即停止本票，保全当前状态并报告；不得切换供应商、由 Codex 接手实现或自行重派。命令只运行局部轻量校验，不进行完整产品测试或重型任务。
