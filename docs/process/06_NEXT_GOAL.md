# Narralens · 06_NEXT_GOAL

唯一现行入口为 [开发计划](project-plan.json) 的 remaining_work_packages、[Agent 分工](13_PARALLEL_CREATIVE_DELIVERY_SPEC.md) 及 [执行快照](00_CURRENT_STATE.json)。按顺序读取，旧票及历史阶段目录不用于派发。

先核对实际工作树及未提交差异，保护用户改动。保留原有写入白名单、资源限制和验证合同。正式工程只经 ProjectCoordinator 写入，复用 OpenFilm 与 NativeRenderer。待审材料给出 Windows 路径。

[开发总览](../design/narralens-creative-system/development-overview.html) · [验证要求](04_VALIDATION_AND_HANDOFF_SPEC.md) · [资源预算](15_RESOURCE_BUDGET_SPEC.md)

## 当前恢复点

MAIN 已冻结 0ed3851 的原清单 15 项与激活包 6 项，均匹配 Git。单树复跑 N-GATE 9/9，账本集成 1/5。独审与素材盘点已送达，等待结论。账本测试仍从已移除的 main-integration 读文件，SRC-00 没有回执。checkout 83 项中 offline-guard.test.ts 和 m4a/harness.ts 两个摘要因 3e09f36 改动失配，二者均不在 CAND/PREP。需更新受审来源、模板及入口绑定，复测后重新独审。PREP 必须显式传入 NL011_VENDOR_ROOT 指向主目录 vendor/openfilm。收取 NL-011 独审和 NL-012 清点。按结论派 A 修订迁移候选，保留 R1 旧字节，复测 83/56/66、账本正反例与拒绝路径，再重冻 A-2。见 [MAIN 冻结清单](V2_NL011_MAIN_FREEZE_R1.json)。

主目录静态对账 81/83，CAND 与 PREP 所需的源文件分别符合 56/56、66/66。尚未生成实际运行根。12 个历史登记项已逐条分流，路径身份沿用既有关闭，两处源码归属已裁定。详见 [12 项处置及迁移修复边界](V2_NL011_EXECUTION_DEPENDENCIES_R1.md)。

## V2 功能初验长程 Goal

在 Narralens 主目录从最新 HEAD 与实际差异恢复，核对 vendor/openfilm 和本地原生构建。保持 NL-008 有意见通过及 NL-009、010 技术结论。MAIN 负责范围、冻结、证据和体验复核，复用一个 ClaudeCode CLI 实施席。仅可另开一席并行清点素材，独审替换实施席。按现行计划连续执行到 V2 可试用或真实阻塞。

1. NL-011 核对激活包 15 项与迁移差异，按最新 PREP 重冻 A-2，交未参与者复核。逐项处理 12 个 OPEN，证明真实渲染器 tool.version 和 H5 结果在执行时被正确接受或拒绝。前置与授权满足后依序执行 PLAN、冻结、EXECUTE、H5，单列 Route B 恢复证据。
2. NL-012 核对独立 take、时间码、权利、段落和 B1/B5 帧证据。从 47 镜历史下界复算距 103 镜的真实缺口。依赖满足后串行完成获准的百镜长片、峰值、故障恢复与导出验证。
3. 同一候选交付 NL-008 至 012 的 Windows 入口、复用与单参修改、冷重开再导出、服务中断恢复、大工程和交付实测，列明限制和未运行项。NL-013 只阻塞有证据的相关操作，NL-014 保留集中人验。用户实操前不登记通过。
4. 禁止绕过 ProjectCoordinator。遇 429、缺授权、缺权威输入或同因两次失败，保全回执、暂停受影响票，继续独立工作。每次停下前刷新状态、下一步和总览，运行 build-overview-map.py --check 并检查证据链接。
