# NL-011 · 作业生产者重建与共享准入接线

本表基于当前主线源码只读走查，供通用准入的实现票使用。此处的生产者能力仅是代码事实，等待实际运行证据。

| 作业 | 现行入口与恢复事实 | 通用准入要求 |
|---|---|---|
| proposal_comparison | 接口在 `NarralensHost.#createProposal` 校验选择和 revision，`PersistentJobStore.create` 只存 `payload_digest`，实际 body 与 project 对象留在微任务闭包。历史裸字符串 create 也能生成同 kind 空请求摘要 | 旧排队行无输入则明确处置，不重建 provider 请求。若要支持真正排队，应在建旧表 Job 的同一事务保存一种不可变、版本可读、经字段限制的提案输入事实，重建前重新校验 origin 权威、源 revision/选择与 provider 授权。不允许从摘要猜请求。已有第一次不明的尝试保留原判定 |
| snapshot_publish / render | `CreatedTaskStore.reserve` 在创建 Job 时保留 `created_task_input`，`CreatedTaskWorker.drain` 可由该表和 job 联读排队，按自身 capacity 领取。Render 保持既有 `CreatedRenderSettlement` 的恢复分类 | 重用已保存 request 和现有 guard。保留两类 Job 粒度与因果顺序，工作台显示同一次领取与实际结果。旧绑定不可由共享调度器补写 |
| materialize | `MaterializeService.drain` 拉取已有 materialization/job 对，现有 DB 有声明及专用恢复。与 created worker 的容量独立，不能代表跨 kind 上限 | 共用容量必须覆盖两个消费者的真实领取入口；受限时只让 task 保持排队或既有状态并可见原因，不能让每个 worker 分别认为自己拥有最后一个资源槽 |
| 启动与运行期 | Host 已有专用在前、通用在后的启动恢复顺序。Created worker poll 中运行同步 processor recovery，不能据调用名推定包含 created_task 逾期租约结算 | B 票核对真实恢复函数范围。共享准入在专用恢复之后开始，取得容量依据来自持久活跃行及已有隔离，不能把正在恢复的不确定工作当作闲置成功 |

第一版集成入口优先选择 created_task 与 materialize，覆盖真正的共享媒体容量，而 proposal_comparison 的独占授权和待作业 payload 单独解决。对已有 Job 状态不扩大生命周期。调度核验需证明所有旧直接领取分支都被纳入适用资源类；任一旁路存在时不得签跨 kind 容量或公平性。

当前前置为 A/B 无冲突修复完成，以及 MAIN 确定通用领取的唯一事务内入口。只读结论来自 `src/host/server.ts`、`persistent-job-store.ts`、`agent-driven/created-task-{store,worker}.ts`、`materialize/materialize-service.ts`。未执行动态重启或 provider 调用。
