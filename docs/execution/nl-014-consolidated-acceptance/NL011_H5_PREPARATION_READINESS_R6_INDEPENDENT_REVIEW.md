# NL-011 H5 readiness R6 独立复核

复核日期：2026-12-12（Asia/Shanghai）  
复核者：未参与 R6 撰写的独立 Codex 复核者  
对象：`NL011_H5_PREPARATION_READINESS_R6.md`  
对象 SHA-256：`5c88205e835406fbea56c59adb4344fd6359f5ec1446f0e63109c30205e41c82`

## 结论

**NOT PASS — BLOCKER=0 / MAJOR=1 / MINOR=1。** R6 不得进入 readiness PASS；H5 继续 **NO-GO / NOT_RUN**。

## 正向确认

- R6 SHA 与指定冻结值完全一致。
- R5 环境问题已得到实质修复：使用绝对工具路径和 `env -i`，移除 `NODE_OPTIONS`/`NODE_PATH` 与非白名单变量；`NARRALENS_DELIVERY_ROOT` 保持 unset；`NARRALENS_ENABLE_RESEARCH_PROFILE=0`。
- R4 findings 映射与 `tool.version OPEN` 对普通 PASS 的阻断规则保留；R6 没有签发执行授权。

## MAJOR-01：PLAN 执行清单没有闭合完整 DAG

**位置：** §5.1、§5 DAG、§6、§7 A-3。

§5.1 定义了 U1 baseline PLAN 谓词，§5.2 和 §6 定义了运行 PLAN 的环境与证据。但 §6 的 25 条命令仅覆盖 5 个备份项及 20 个 mutation/restore 动作，没有给出路线开始前的 baseline PLAN，也没有给出整树复原后的最终 `plan-final` 命令。§5 DAG 和 §7 A-3 又要求这两项发生。缺少精确命令、cwd、证据三联和期望判据，路线不完整且无法复现。

**修复要求：** 在继续冻结前新增一份从执行 DAG 派生的完整命令账本，至少覆盖窗口/变量观察、baseline PLAN、五项备份、每一项 mutation、mutation PLAN、原字节 restore、restore PLAN、整树 plan-final、freeze 前后 PLAN、关闭收尾。每个运行步骤均须有唯一 ID、精确命令、cwd、完整环境白名单、前置、唯一 stdout/stderr/exit 路径、逐字或结构化预期判据及失败/复原规则。账本与 DAG 必须双向核对：DAG 每个可执行节点恰有命令行，账本每条命令恰有 DAG 节点；禁止以总计数或叙述性文字替代映射。独立静态解析只证明语法，不证明清单完整。

## MINOR-01：A-1 环境观察表漏项

R6 §5.2 观察列表漏 `NARRALENS_MEDIA_CAPACITY`，而 `src/host/media-admission.ts` 第 93、246 行读取该变量。当前 PLAN 的 `env -i` 不把该环境值传给子进程，因此没有证实运行时穿透；缺少 A-1 原值记录仍是追溯性缺口。后续候选应纳入 allowlist、明确 clean env 的显式默认值，并说明其是否影响计划判定。

## 未运行与限制

复核者没有执行命令正文，没有核对报告中的生产源码 SHA 与实时字节；没有运行 PLAN、freeze、EXECUTE、H5、Host、测试、构建或媒体任务。该结论仅针对 readiness 文档完整性，不是执行许可。
