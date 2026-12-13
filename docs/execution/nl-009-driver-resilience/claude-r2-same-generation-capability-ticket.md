# NL‑009 R2 收口：同一 Host 结算后能力恢复

本票接续已完成的 ctx_c6fae71f0a41。前票回执已归档 D/r2-claude-completion-receipt.json。仅修/测下面两个发现，无需重跑全部 174 或另渲染长片。D 是相邻 Narralens 仓的 docs/execution/nl-009-driver-resilience。生产 Host 第 99 代正在运行，请勿停止、重新启动、访问用户工程或触发供应商。使用局部夹具，重型测试串行。429 停票报告。

1. CreatedRenderProcessor 的 #uncertain 在 requires_reconciliation 后被置 true，但 reconcileRenderProcesses() 写入 exact durable proof 后未解除；PersonalCapabilities 的 executorsReady 用 render.ready()，同代 Host 可能永远失去能力，且工作台的工作流已经提示重试。请保持权威在已有 Job 和 settlement，不允许一条 proof 清掉别的未结束尝试或清掉未知绑定。添加复现先读到未就绪，下一次读在同代成功结算后可用；双未结算至少证明一条仍阻断。若 markRenderAttention 失败，必须安全地保留对未知结果的阻断。重启的旧记录继续 fail closed。
2. agent-http-router.failure() 将 settlement 的可辨别原因和 next_actions 换成泛化响应。请仅按现有安全响应合同，为明确的 render reconciliation 提供中文可读原因及合法可执行/可观察的 next_actions，不公开 PID、路径和内部细节，不扩展通用 Error schema。其他 RUN_GATE_BLOCKED 保持现有语义。至少驱动响应序列一条，不仅在 service 内检查。若现有合同已能让 workbench、Agent 正常读具体原因，给真实验证与明确界限，不扩大改动。

仅相关源码和有失败风险的针对性回归。不要 reset/stash/commit。提供原始命令、真退出码、变更文件与剩余风险。
