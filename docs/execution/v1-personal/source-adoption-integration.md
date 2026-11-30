# A-INT：既有候选源采用服务接线（个人V1，2026-11-30）

不新增项目体系、事务表或API。复用现有 `change.prepare` / `change.apply` 合同；仅有配置本地资产入口的Host启用。未产生真实审查包与工作台决定时，采用仍应拒绝，不能由实现者补写批准行。

- `CreatedDraftTaskProcessor` 在原Job结算事务内登记 `CreatedPreparedSourceStore`，候选源尚不等于工程提交。
- `CreationApplication` 装配同一连接的 `CreatedSourceImpactStore`、`CreatedSourceFactsReader`、`CreatedSourceChangeService`、`CreatedSourceAdoptionService`、`CreatedSourceRecovery`。选择版本使用真正 `NativeObservationService`，不使用常量或请求回显。
- `FixedWorkflowService` 与TaskStore存在构造依赖环；以只转派到最终实例的权限端口解除构造顺序，未初始化必须拒绝，不提供默认批准。`CreatedRunAuthority` 取得真正TaskStore与verifier后才接审查批准事务。
- `change.prepare` 只准备impact；`review.decide` 使用同一权限实例；`change.apply` 仍走Coordinator、原publisher与原唯一提交事务。重复/过期/base/锁/取消语义沿用原服务。
- 启动：bootstrap恢复→候选源专属恢复→任务恢复→Host既有受控与通用恢复→启动worker。已有 `controlledRecoveryFamily` 保留未决created事务，不将未知改成已恢复。
- 关闭：先停权限和采用/恢复的在途操作，再关闭任务/verifier、原生观测、资产与工作副本。存在未决清理则保留失败，不能上报成功。
- 真实能力清单、审查媒体生产者、提交snapshot导出尚需后续接线；本次接线不把空能力清单改成available，不虚构审查包或NativeAck。

验收：生产HTTP拒绝未准备/跨项目/无批准；原有真实发布、幂等和恢复保持通过；实际审查包生产者接入后，从工作台决定到revision恰好+1、snapshot与原生工作副本更新、关服重开再实证。仅HTTP或模块通过不等于完整出片/人验通过。
