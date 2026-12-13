# NL-011 资格候选来源刷新

ClaudeCode 只读复核并生成文档候选。只允许新增文档根 `docs/process/V2_NL011_READINESS_REFRESH_WORKER_RECEIPT_R1.md` 与 `docs/process/V2_NL011_READINESS_SOURCE_LOCK_CANDIDATE_R1.json`。不得改源码、R7 历史材料、用户工作树布局或现有阶段状态。

读 V2_NL011_EXECUTION_DEPENDENCIES_R1.md 和原 R7 readiness/source-lock。用现有最新代理、原生、预览选择、迁移兼容独审的冻结 SHA 去核实际集成树文件。将原 28 条路径和新真实生产链需要的文件映射到接收/消费及验证边界，核对 v2 生成器覆盖的完整身份。区分历次独审实际签署范围与新的统一来源审查。列出真正仍 OPEN 的项、先后关系和可执行的 A-1 前置证据，保持 H5 和 Route B 未运行。特别核对原生 Chromium 必须实际启动、既有库受控只读重开仍待实证。若发现无法建立出处、闭包或跨阶段授权即报告；禁止用文档结论代替运行。

不得启动 Host、渲染、PLAN、H5、Route B、下载、改库或 Git 写入。只运行轻量哈希/源码核对及所需生成器 check。交付注明路径、SHA、核验结果。
