# NL-011 A8 共享媒体预算独立复核

2026-12-09。**领取事务与四类生产者接线有独立通过证据，A8 启动一致性合同有两项可复现缺口，暂缓容量切片签收。** 两项均未造成已证实的超额领取。复核针对 `Narralens-agents/main-integration` 的 A8 回执候选，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。A8 回执中列出的 16 项 SHA-256 全部匹配。

## 阻断容量切片的两项发现

1. **旧库第一次初始化有竞争时，明确冲突的输家能启动。** `revision-store.ts:1643–1669` 在写锁外读到无行后，在事务中计算 `initial=min(声明, 历史预算)`，然后做 `INSERT OR IGNORE`。判断用的是 `record !== initial`，未区分本连接成功插行还是另一连接已提交。用临时 SQLite、历史 `running` 事件预算 2、无预算行，令声明 3 的连接先看到无行，再让声明 2 的连接先完成插行。声明 3 的连接也成功，观测为 `{"sequenced":true,"winner":2,"loser":2}`。单进程内只包装一次 `RevisionStore.prototype.atomic` 以固定进锁顺序，两个 SQLite 连接、读取、写锁与插行均真实。现有夹具分别测试了新库双进程及旧库串行初始化，未覆盖两者的交叉。最小修复是在写锁内重新查行并按已存在行处理声称值，只有确实没有行且本连接负责初始化时才应用历史下限。本轮保留回执选定的首个串行迁移者可被保守调低行为。

2. **注入已打开 Store 的 Host 用旧缓存校验显式声明。** `server.ts:442–453` 读取 `revisionStore.mediaCapacity`，而该 getter 只返回打开时或本连接最近一次调额的值（`revision-store.ts:490、509、543`）。用两条同库真实连接以容量 2 打开，连接 A 调为 1，再用连接 B 构造真实 `NarralensHost`。声明 1 被拒并错误报告 `HOST_MEDIA_CAPACITY_MISMATCH:declared=1:persisted=2:source=option`，声明 2 获接受。此诊断只运行 Host 构造器，无监听端口。新建 Store 的默认 runtime 入口用 SQLite 行做检查，领取也仍查持久行。注入入口应复用 Store 对当前行的声明校验，形成同一启动判据，并补双向夹具。

## 通过证据与边界

- 正常分支按显式 option、显式环境变量、无声明区分。选项优先于环境配置，空变量按未声明处理。已有库先以 1 或 2 打开均拒绝反向冲突，未声明连接可使用库值；首个并行进程的现有新库夹具通过。旧库串行夹具确认最低有效历史预算只参与初始化，既有 Job 和事件保持，调高后旧事件不会继续限制领取。`media-admission.ts:220–255`、`revision-store.ts:1643–1688`。
- `claimMediaJob` 在 `BEGIN IMMEDIATE` 内一起读取持久预算、占用与全局 eligible head，然后完成租约 CAS 和 `running` 事件。单次请求只能降低该次上限。实测历史的跨进程等待最后一槽、同 Job 双连接、busy 和锁后计时断言均通过。`setMediaBudget` 只更新单行，第二条已打开连接的下一次领取随新值变化，调低时原 Job 仍持原租约。调额没有 HTTP 或 CLI 接线。`revision-store.ts:531–565、1513–1580`、`persistent-job-store.ts:140–153`。
- 生产 `project_creation`（重开与直接创建）、`created_preview`、`created_task`、`materialize` 都调用同一 `PersistentJobStore.claimMedia`。普通 runtime 由一个 Host SQLite 组成，create 独立封装的 job store 仍使用同库 RevisionStore。真实临时 Host/Gateway 测试覆盖 project creation 的等待，另有真实材料服务夹具覆盖 materialize 的等待与续领。preview 和 created task 本轮按生产调用与共同领取层审查。通用 `acquireLease` 的生产调用仍是 proposal comparison。`project-creation-service.ts:58、96、170`、`created-preview-worker.ts:195`、`created-task-worker.ts:66`、`materialize-service.ts:377`、`creation-application.ts:293–309`、`server.ts:526–529、1025–1034`。
- 旧 A5 探针原件 SHA 保留为 `9eb0d107f3a30a44111974999d989311592a9a925f94e1e81beaa49987e27f68`。M3 drain fixture 与 HEAD 的差异仅为声明容量 3 和说明，历史断言及捕获未改。旧 A4 “较小预算曾运行后约束同库”用例已按裁决替换，但最后一槽、跨进程与锁等待的原断言仍运行。本轮未重跑 M3 drain fixture 或旧 A5 探针，实施回执的已封存日志保留。

## 本轮运行

在实施工作树以 Vitest 单 worker、逐文件运行 `tests/host/media-admission.test.ts`、`tests/agent-driven/integration/nl-011-a7-capacity-authority.test.ts`、`tests/agent-driven/integration/shared-media-admission-host.test.ts` 和 `tests/agent-driven/integration/nl-011-a6-materialize-admission.test.ts`，4 文件 46/46，退出 0。另以 `NODE_ENV=development node --import tsx --input-type=module` 运行上述两个临时诊断，合同断言均退出 1。生产代码无改动。本轮未启动真实渲染、编码、GPU、浏览器或外部提供商。跨库资源、M2.2 第 13 项、取消以及 NL-011 整体阶段验收均不在此结论内。
