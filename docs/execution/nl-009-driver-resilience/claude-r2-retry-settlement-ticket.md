# NL-009 R2 生产渲染重试收敛

工作目录为本 Orca worktree Narralens-agents/main-integration。唯一任务是处理首次独审 MAJOR 1 和 MINOR 2。D 为相邻 Narralens 仓的 docs/execution/nl-009-driver-resilience，先读 D/INDEPENDENT_REVIEW.md 并保留所有旧证据。MAIN 负责证据冻结、验收页及独审。当前有大量继承未提交文件，请按相关文件编辑，勿 reset/stash/commit。不要启动重渲染、不要干预 53279 现存 Host 或其他项目。429 则停票报告。

合同：
1. 对同一运行与渲染步骤，旧 Job 标为 RENDER_INTERRUPTED_RECONCILIATION_REQUIRED 且无可信进程结算证明时，生产 Host 必须拒绝创建新的渲染 Job。精确幂等重放继续返回原回执且无写副作用。检查应处于创建事务路径，兼顾尝试推进时的并发竞争。保留已明确失败且 NativeRenderer 已证进程退出的正常重试。
2. 在既有受管本地 runtime、现有 Job 权威内实现正向恢复。优先复用 run-resource-bounded.py 既有 subreaper/全进程清理，生成只能由受管结束流程产生的原子、按拥有者和 generation 绑定的证明，或复用有等价证明的已有组件。若此路不能构成 job→renderer 的因果绑定，改用既有 Job 的确切 lease/attempt 与 Linux renderer 进程身份/进程组绑定，并在持久化握手后才允许媒体启动。必须 fail closed 于未知 legacy、PID 复用、结算不完整及证明未绑定到旧尝试的场景。禁止用手工测试脚本、日志搜索、PID 文件不存在、过期 lease、重启本身代替生产结算。禁引第二 Job DB。若需要 MAIN 决策，用 Orca ask 说明实际证据与最小备选，不要绕开。
3. 工作流/工作台不得在旧进程未证结算时提示可以直接重试，连接未知时不得从缓存继续给出重试焦点或写操作。
4. 测试至少覆盖过期而旧进程仍活、未验证/错误 generation 仍拒绝且原 key 可重放、正确证明正向放行且仅排一条新 Job、普通已退出失败重试、连接未知。尽量提供可廉价跑的真实 Linux helper/进程结算测试和实际 Host/路由入场断言。报告文件行号、命令和退出码、剩余约束。如有生产改动待动态 Host 验证，列复现命令和预期。
