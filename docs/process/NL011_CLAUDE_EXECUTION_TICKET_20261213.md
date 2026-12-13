# NL-011 ClaudeCode 执行票（2026-12-13）

## 目标

在不触发 H5/PLAN/EXECUTE 的前提下，完成 NL-011 当前 readiness 候选的关系闭包和可复核证据绑定，形成一个新的、有界候选包，交 MAIN 做低成本整合检查，再交未参与者独立复核。

## 当前基线

- NL-011 当前仍为 NOT PASS / NOT READY；既有 R4/R5/R9/R13/R15 和所有历史复核、日志均为不可变历史证据。
- 主控已发现 readiness registry/matrix 存在 source→assertion→consumer→test→command 关系未闭合，且 U1-7/F4-4 跨 PLAN 阶段绑定、R9 的 source-lock/template 与 revision-store consumer 闭包等问题。请先从当前目录中的最新事实核对，不要把旧轮报告当作 current-tip。
- 已有的初始 drafts `NL011_READINESS_RELATION_REGISTRY_DRAFT_R1.json` 和 `NL011_READINESS_DEPENDENCY_CLOSURE_MATRIX_DRAFT_R1.md` 不得覆盖；本票新建候选版本并明确绑定来源 SHA。

## 允许写入

- 新建 `docs/process/NL011_READINESS_CLOSURE_CANDIDATE_R2/`，仅在此目录写本票候选、复算脚本（如确有必要）、命令原始输出、哈希清单和实施回执。
- 不得改旧轮 evidence、R1 drafts、`AGENTS.md`、项目计划/状态、产品源码、历史图、NL-013 候选或用户素材。
- 若判断必须改共享合同、生产代码或 MAIN 状态文件，停止该改变并在回执中说明依赖与建议，不得自行扩范围。

## 必须完成

1. 从真实当前目录重新确认每个引用源文件、review、命令及候选的 SHA/物理锚点；明确区分历史引用与当前绑定。不得依赖复制来的旧摘要。
2. 对每条 readiness 关系列出：需求/不变量、冻结来源与原文锚点、production assertion/真实消费者、直接测试与断言、唯一执行命令、stdout/stderr/exit 文件、被验证范围及 NOT_RUN 边界。
3. 闭合 U1-7 的跨阶段关系：PLAN-BASE 与 PLAN-FREEZE-POST 两侧都需有唯一映射和比较依据；无 producer row comparer / 直接测试时必须保持 OPEN，不得用文档推断 PASS。
4. 闭合 F4-4 的真实跨 PLAN 比较：明确 row id 集及可比较字段、source-pin 排除/保留规则、实际 comparer、正例和漂移负例。缺任一生产断言或测试都必须保持 OPEN。
5. 对最新独立 review 的所有未关闭 finding（至少核实 B1/M1）逐条给出精确根因、对应关系行和可执行关闭条件；修复方案必须在候选内能检查，无法闭合的继续标 OPEN。
6. 逐项核实 G-01…G-08、A6 及 revision-store/source-lock/template 等实际生产 consumer，避免漏掉可达传递依赖。引用新鲜只读扫描结果；静态图只能证明静态边，不得替代实际 assertion/test。
7. 如本票运行任何允许的只读/聚焦检查，每条命令单独记录真实 argv、cwd、开始/结束时间、exit、stdout、stderr 和输入 SHA。不能标记没运行的命令为通过。
8. 提供 manifest 与完整性脚本，复核者可从包内索引重算候选文件哈希并识别任何缺失或漂移。

## 禁止事项

- 不运行 NL-011 PLAN、H5、runtime freeze、EXECUTE、共享 Host 写入、服务启动、媒体渲染、网络下载、GPU/ComfyUI 或高磁盘任务。
- 不修改/创建授权或运行身份，不实际做 B 类变异、破坏性恢复或重放，不将静态 readiness 检查解释成 H5 通过。
- 不签署独立审查或 human acceptance，不写 NL-011 PASS、NL-014 ready 或产品/V1通过。
- 新报 ClaudeCode 429 时立即停该票，保留当前目录和精确 checkpoint，在回执中写明已完成/未完成项；不得重试、换供应商/密钥或由 Codex 接手实现。

## 完成回执

在候选目录内交付：执行摘要、source→assertion→consumer→test→command registry、关系矩阵、finding 对照、sha256 manifest、真实命令证据、未关闭项及明确结论（READY_FOR_MAIN_REVIEW 或 NOT_READY）。冻结后不再改包，交 MAIN 先检查范围/绑定，再由未参与者独立审查。任何缺口保持 OPEN。
