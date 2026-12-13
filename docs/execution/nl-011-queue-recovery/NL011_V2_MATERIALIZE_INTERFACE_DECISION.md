# NL-011 v2 物化接口裁决候选

2026-12-09，只读。**本阶段优先采用 Host 内受控验收，保留 v2 现有入口。** NL-011 需要证明项目创建、任务、预览、物化共享同一持久容量与恢复权威。旧工程物化是否成为创作者可用的工作台功能是产品裁决。加入真实用户入口时，以下方案限定为一项候选代理操作。

## 已证和仍挡住的路径

- Classic 的实际 `comparison.replay` 已产出 target 所属比较。相同键与请求第二次返回同一比较、同一 lineage，零新增文件。不同请求复用键及错误基线均 409。该操作无新增 Job、无 provider 再调用。v2 所有 legacy 非 GET/HEAD 在 `server.ts:994–1008` 保留 403。Studio 委托在 `:1437` 也只允许 `workbench`、`inventory`、`materialization.read`、`history.read`。v2 已实测 legacy replay 403。物化 POST 同走该方法门，本轮只核源码。 [Round C 回执](../../../../Narralens-agents/main-integration/docs/execution/nl-011-queue-recovery/NL011_V2_REPLAY_ROUND_RECEIPT.md)
- `ComparisonReplayService.replay` 已用 `ProjectResolver.resolveActivated` 核 terminal migration、原工程、迁移基线和目标片段映射。`MaterializeService.request` 已要求 `activated`，查当前 revision、control revision、source digest；worker 再查绑定与资产账本，走 `claimMedia`。`ProjectResolver` 无法从这些事实证明调用者权限。现有 `CreativeProjectAuthority.assertOwner` 来自 **已提交的 created 工程**归属。v2 原生工作台会话也是固定项目、属主、代际和已提交工作区。迁移目标需要明确的授权事实，不能借同一属主的其他工作区、题材或相似 ID 代签。
- Round D 的 300 帧代理、负例 422 和内容地址复跑发生于诊断副本。生产 `MaterializeService` 请求和绑定重验仍见同样两处 `canonicalJson(comparison)`，当前比较的 `estimated_cost_usd=0.003` 会被整数合同拒绝。应先对比较指纹定义一致的受测输入和兼容读取，保留损坏或漂移拒绝。请求拒绝在创建 Job 之前，或用正式事务把 Job 与物化行一起落。若改用已授权的真实整数/空成本记录，只能验证队列，分数兼容继续记开放。 [Round D 回执](../../../../Narralens-agents/main-integration/docs/execution/nl-011-queue-recovery/NL011_ROUND_D_MATERIALIZE_PROXY_RECEIPT.md)

## 若产品决定开放一项受控操作

在现有 trusted Workbench UI 关闭注册面新增一项，例如 **`workbench.v1 / proposal.recorded-preview.prepare`**。沿 `NativeStudioUiGrantV1` 和 `assertSessionCurrent` 接到 Host 内部；保持 legacy 两层 403，不注册通用 MCP/Agent 写操作，也不开放旧 API 凭据。会话来自真实属主、固定项目、实例 generation 及打开时的已提交 revision/snapshot。先证明该 session 对**实际 migrated ledger 目标**有可撤销的授权。若要跨工程受托，持久事实必须明确指向该唯一 ledger 目标、授权方和用途。当前缺此事实，操作应显示不可用。

请求只携带用于定位的 `run_id`, `authorization_id`, `package_id`, `package_version`, `candidate_id`, `meta`。服务端在真正写入前重验同一 session 的有效期、属主、授权 scope、当前 Run/gate/审阅包版本与 digest。用包内不可变引用派生源比较、目标 `proposal_id`、绑定资产和帧域。再由 `ProjectResolver` 验目标 ledger、版本、控制版本、快照和 source digest。`ComparisonReplayService` 复用已有记录的比较，stdout 摘要取持久比较，payload 摘要取可证的原 Job/已冻结记录。浏览器不声明 replay 谱系、路径、目标工程、资产权利或源码。 可复用 `change.prepare` 的 Run 权威与授权检查编排。现有 `change.prepare` 路由有独立的 created/prepared-source 合同，不能直接代替物化注册。若确实需要创作者指定绑定，通过被冻结的审阅版本表达，写入前重验 ledger 权利。

用现有 operation idempotency、Job 与 materialization 状态。统一摘要绑定范围、审阅版本、comparison/proposal、当前修订和规范绑定，分配稳定的下游操作键。同键同事实复用原 Job/物化和 lineage，异事实 409，并验证两个并发请求只有一对 Job/行。当前 `MaterializeService.request` 的预读、先建 Job、异步插入仍是分开的，`MaterializationStore.create` 的同键事务可回旧行。并发接缝在暴露前要用原 SQLite 权威收口，不能把已有顺序重放当成并发证明。回参只给候选 receipt 与已授权 lineage 投影，读走限定 scope 的现有通道，`job.read` 要先有该 producer 的合法投影。产物停在 `ready_for_adoption`，本操作不采用、不改源、不提权。停用通过关闭这一注册，保留已有候选、原媒体和历史；失败只能恢复可证步骤。出门对照包括旧 HTTP/Studio 403、错误 session 及外项目零副作用、旧审阅 409、同键并发、真实一份代理、零 provider 和源/快照/ledger 无写变更。

## 不新增路由的阶段验收

复用现有隔离 v2 Host，在**同一物理 SQLite**保留可证的旧迁移事实和目标资产，普通三个 producer 由 v2 已注册入口创建。材料先从已停止的隔离 classic 示例的一致副本导入此同一验收库，或在验收前用隔离宿主预置并关闭，正式计时只有同一账本。用受控测试调用 Host 已组装的 `m5Replay.replay` 和 `materialize.request`，真实比较来源、帧绑定、工作库目录与使用权限由验收输入单冻结。禁止手插 Job/假造租约、读凭据或改 403。正常生产 worker 自行 drain，在至少两个工程下取得 4 类持久输入、等待 `attempt=0`、真实领取、峰值 1、终态与短代理解码；核对同一 `host_media_budget` 与 SQLite 标识，记录经典 API 仍拒绝的负控。独立列 `v2_user_materialize_entry=NOT_RUN` 与业务范围。这个办法足以证明队列容量和恢复接缝，生产工作台提交、迁移授权与浏览器体验仍需实际装配和运行后签。
