# NL-011 R2 readiness 候选只读独立复核票

## 目标

对 `docs/process/NL011_READINESS_CLOSURE_CANDIDATE_R2/` 做未参与者、只读、独立复核。冻结基线是 `docs/process/NL011_READINESS_CLOSURE_CANDIDATE_R2_FREEZE_MAIN_R1.json`。只判断 R2 候选是否完整、其 `NOT_READY` 结论是否由证据支持、是否有过度或矛盾声明；不要替作者修复。

## 必查内容

1. 先核对冻结收据中的 HEAD、包内 `SHA256SUMS.txt`、索引与关键文件摘要；运行包内完整性校验器或只读等价检查。
2. 对照 `docs/execution/nl-014-consolidated-acceptance/NL011_H5_PREPARATION_READINESS_R7.md`、`docs/process/NL011_CLAUDE_EXECUTION_TICKET_20261213.md` 和 R2 registry/matrix/open items，核实需求→源码/消费者→断言/测试→唯一命令→证据的双向关系闭包及明确 OPEN 理由。
3. 重点逐项审查 U1-7、F4-4、FND-01、FND-02、`tool.version`、tree drift、C14 首次失败与后续修复、R1/R8/R9/R11/R13 历史边界；核实没有把包完整误报为 readiness 通过。
4. 对发现列精确候选路径、行号或证据文件，区分 BLOCKER/MAJOR/MINOR；对未能核实的点明确标记，不能猜测。

## 写入边界与禁项

- 只读，不修改候选、收据、规范、源码、项目状态、历史证据或其他文件；将报告通过 Orca worker_done 返回，不落盘。
- 不运行 PLAN、H5、EXECUTE、共享 Host 写入、网络下载、GPU/ComfyUI、媒体渲染或高资源测试。
- 不得将本次窄范围独立复核解释为 NL-011 PASS、H5 授权/通过、NL-014 READY、产品/V1 通过或人工验收。

## 交付

返回复核结论 `PASS` / `NOT PASS`，BLOCKER/MAJOR/MINOR 数，精确证据与范围限制。若 NOT PASS，给有顺序的最小修复票建议；不要自行实施。
