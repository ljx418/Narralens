# NL-011 最小最终验收方案

2026-12-09，只读计划。按 [队列准入合同](QUEUE_ADMISSION_CONTRACT.md) 和 [A9T 独审](NL011_A9T_STARTUP_INDEPENDENT_REVIEW.md)，本阶段验收对象是同库本机媒体队列、持久领取、取消和实际恢复。以旧生产账本的 v2 形态启动，在隔离环境只跑一轮真实业务竞争、一项真实墙钟长租约和一次受控进程中断。人的工作台体验归 NL-014。本轮未开始实际验收。

## 正式基线的 SQLite 实况

| 原库，只读检查 | 已确认 | 用途 |
|---|---|---|
| `~/.local/state/narralens-v1-personal-film-001/host.sqlite` | 14,258,176 B，76 表，WAL 0 B，Job CHECK 包含 `materialize`，因此为 v2。共 113 个历史 Job，其中 `render` 66 个、`snapshot_publish` 47 个；无 queued/running、无预算行表、迁移表空。 | 检查当前个人生产数据的版本和既有事实集。 |
| `~/.local/state/nl010-live-d43749afa54e/runtime/host.sqlite` | 1,064,960 B，76 表，WAL 0 B，Job CHECK 同为 v2。4 个 render、4 个 snapshot_publish，均已终态；无预算行表、迁移表空。历史 79 秒交付已经封存。 | 优先用其快照副本节省装料、写盘和复核开销。 |

两库的 `schema_migration` 均存在、无 v1 首升记录，这与直接创建 v2 相符。版本判断依据实际 CHECK。`Narralens/var/narralens.sqlite` 只有 5 张表，不能代替正式 Host 旧库。两个原库均以 `mode=ro&immutable=1` 检查，本轮没有复制、启动或修改。

## 四个媒体生产者与已冻结的证明

| 生产者 | 运行时注册入口 | 可复用证据与还缺的事实 |
|---|---|---|
| `project_creation` | `project.create`，`POST /api/agent/v1/projects`。`ProjectCreationService` 具名 `claimMedia`。 | A5 真实 Gateway 与关开恢复已证预算等待和 `attempt=0`。其真实租约占位来自手工创建行。需要实际竞争来补占位端。 |
| `created_task` | `task.prepare`，`POST /api/agent/v1/projects/:id/tasks`，走已授权 Run。`CreatedTaskStore` 保存输入，`CreatedTaskWorker` 的正式职能含 `snapshot_publish` 和 `render`。 | B2 与运行期恢复用例证明排队取消和运行不确定性的不同归宿。有 SQLite/生产组件证据。需 HTTP 正常提交、小型真实产物与原 Job 对账。 |
| `created_preview` | `task.prepare` 的 `SOURCE_ONLY` 结果在 `sample` / `first_chapter` 或允许的研究 `chapters` 步骤，由 `CreatedPreviewWorker.#enqueue` 自动产生 `render` Job，使用 `created_preview_input`。读取消走 Job 接口。 | B2 真实 Gateway 取消使用预造 `created_preview_input`。NL-010 曾有真实业务样片，但还缺当前候选与其他 producer 实际抢占同一槽。不得自己插行代替生产注册。 |
| `materialize` | `POST /api/migration/v1/projects/:id/proposals/:proposal/materialize`、`GET /api/migration/v1/materializations/:id`。`MaterializeService` 具名 `claimMedia`。 | A6 当前集成的两条真 store 定点用例与 A9T 的实现方 113 项聚焦已有回执。需从已迁移工程有效计划、资产和授权正常入队。一段 3–8 秒本地静音媒体足以取得可验收代理。 |

`proposal_comparison` 在 `POST /api/projects/:id/proposals` 走独立提供商侧路径与 `ProposalJobLease`，不计为上述四个本机媒体 producer。A3 已通过生产 Host、SQLite、真实时钟 36.22 秒、3 次续租与无续租对照。使用的是本机受控子进程。B8 已独审客户端跨 Job 顺序、峰值一次读、切 Run 清理，54/54，Gateway 冻结证据仍单列。实际阶段需要在当前源码上绑定工作台/Gateway/生产任务，不能拿组件数据作为组合运行结果。 [B8 独审](NL011_CANCEL_B8_INDEPENDENT_REVIEW.md) · [A3 回执](A3_LONG_LEASE_AND_ADMISSION_SEAMS_RECEIPT.md)

## 建议运行次序与出门证据

1. **从真实旧账本冷启。** 源库归属和路径先固定。存续 WAL 由 SQLite 只读 backup API 取得一致副本，WAL 保持 0 且实例停止时才可使用逐字节副本。独立副本校验 `quick_check`、CHECK、旧 Job/事件摘要和 job 数。新 Host 由默认容量 1 初始化 `host_media_budget`，同库第二 Host 校验一致声明；只在两端都关闭时保存副本回执。运行期间用只读 SQLite 看唯一预算行和事件。用 A9T 19 项证据覆盖真实子进程启动的异值拒绝和 DDL 失败，不再为真实旧库批量重复争抢。资产和快照登记须先确认绝对根落在隔离目录，避免旧指针引用在线工程写路径。
2. **四路真实业务争用一次。** 至少两个测试工程。以一个已有授权的 10–20 秒 native sample/render 占最后一个槽，确认 `running` 和已取租后，分别从剩余的正常入口排队。建立记录时允许重复使用同一短素材及同一组本地字幕和旁白。四个 producer 同一份 SQLite/预算、各一份持久标识。记录等待行无 owner、`attempt=0`，顺序和轮转与当前队头条件一致，等待项目未被错误标记 attention。放行后记录按槽串行，当前预算峰值为一，至少一个真实短 native 媒体产物可解码。批量容量升降/重排的定点定量保证沿用 A7/A9T 结果，真实运行只负担一条主场景。不要为合成并发制造四次完整成片。
3. **在同一竞争中验证 B8。** 工作台仅取消一个等待的受控 Job。以既有 `job.cancel` 和 `job.read` 携带当前 project/run/step/execution。保存工作台状态、真实 HTTP 回执、`queued → cancel_requested → cancelled` 及唯一事件、记录 `attempt=0` 和输出缺失。保留一个不同 Job 的正常手动对账。B8 双取消交错和切 Run 请求绑定采用冻结组件用例，无须重复真实并发注入多套时序。对已开工的任务使用下一步受控中断查恢复。
4. **长租约只跑一次。** 在当前候选复跑 A3 真实墙钟脚本。记录 30 秒之后仍是同 Job/同 execution 执行，续租至少一次，提供端调用数 1，成功事件和比较结果同一事实。无续租对照应收敛到预期 `attention` 且没有发布。真实网络/付费提供商有独立需求时再验证，当前本机假提供端的证明只覆盖租约与原子结算。
5. **中断并恢复一次。** 选择在 `running` 后尚未确认输出的实际 preview/render。记录起点 Job ID、lease owner/expiry、attempt、进程树与候选文件。让测试持有者通过既有可控边界等待，然后只中断本轮隔离 Host 进程树一次。保存退出码和真正已经退出的证据，用同一 runtime 根重开，保留 Job、Run、revision。观察过期后原专用 producer 的切面。对于正在跑且产物不明的 preview/render，合法结果通常是可见的 `attention`/待对账，既有代码给出具体 termination reason。证明不重复发表、不自动补填 provider 参数，同一中断未让第二生产者越过预算。恢复后运行已经排队的正常工作，成功产物归原 Job。若已有正式输入证明容许重做，应按既有语义核 attempt 和结算。此处优先实际进程退出和同库重开，纯时间注入、异常抛出、优雅 close 只能作为补充。

收集 `schema-before/after.json`、四路 Gateway 请求摘要、两条项目时间序列、`jobs-before/after.json`、事件序号和发布对账、资源 log、取消/恢复工作台画面、短媒体 ffprobe/完整解码、启动版本和产物 SHA。屏幕验证优先 headless，结束关闭本轮浏览器。现有 PROC‑0、M2.2 直写和 R6 红灯分别按其合同检查。

## 可复用命令与隔离

工作树 `Narralens-agents/main-integration`。这些是下一轮拟运行命令，本轮未启动。

```bash
pnpm exec vitest run --maxWorkers=1 --no-file-parallelism --testTimeout=90000 \
  tests/agent-driven/integration/nl-011-a9t-startup-atomicity.test.ts \
  tests/agent-driven/integration/nl-011-a9-startup-lock-seam.test.ts \
  tests/agent-driven/integration/nl-011-a7-capacity-authority.test.ts
pnpm exec vitest run --maxWorkers=1 --no-file-parallelism --testTimeout=90000 \
  tests/agent-driven/integration/nl-011-a5-shared-admission-startup.test.ts \
  tests/agent-driven/integration/nl-011-a6-materialize-admission.test.ts \
  tests/agent-driven/integration/gateway-cancel-b2.test.ts \
  tests/agent-driven/integration/created-task-runtime-recovery.test.ts \
  tests/app/JobCancelControl.test.tsx tests/app/m5-job-cancel.test.tsx
pnpm exec tsx tools/nl011-a3-long-lease-proof.ts
```

复用隔离启动与关闭入口 `NARRALENS_PERSONAL_RUNTIME_ROOT="$audit_root/runtime" bash tools/launch-personal-v1.sh start`，同一环境变量调用 `status` 和 `stop`。默认值为 1。增减容量使用测试进程内已有 `RevisionStore.setMediaBudget`，没有公共按钮/API，个人 systemd launcher 也没有显式透传 `NARRALENS_MEDIA_CAPACITY`。正式双 Host 用例可沿 A5/A9T 创建两个 loopback 端口、同一份临时工作库，每个子进程均带独立运行日志。`tools/launch-personal-v1.sh` 同 root 有实例锁，不应用它伪装出两个竞争进程。真实工作台状态与短片只需一个 owned runtime。以 `$(mktemp -d /tmp/nl011-accept.XXXXXXXX)` 建唯一运行根，项目/候选/导出/资产全部绑定在该根或明确只读的短样本，证据使用单独 run ID，守住已启动服务与未进本轮的窗口。磁盘挂载实测 C 盘可用约 163 GiB、WSL 根约 16 GiB，`available` 约 9.3 GiB、swap 剩约 122 MiB，仅供本次读数参考。省去整片与重复 Chromium，重型一条线，采样进程树 RSS、临时目录尺寸和可用空间。若资源增长异常，停止本轮进程树后检查既有目录，无须更改用户资源阈值。

## 分开的历史迁移取证

| 缺口 | 取证计划与判据 | 对当前 v2 正式基线 |
|---|---|---|
| 经典 `job.kind` v1 双进程首升 | 从 `tests/wave2/w2-job-kind-migration.test.ts` 的旧表夹具取真实 v1。两 Node 用同一未来启动时间，重点在决策后、`VACUUM INTO` 同路径备份以及事务开始三处交错。要求一份可验证 v1 备份、一个 `schema_migration` v1→v2 记录、旧 Job/事件和新 `materialize` 均可读、两端合法收敛。单机旧库运营可先串行首升。 | 两份正式库都已 v2，当前主链不经过这项升级。扩大到所有经典受支持版本才进入本轮阻塞。 |
| `MigrationStore.setTargetSnapshot` 准备状态恢复 | 一以存在 `target_total_frames` 的旧库重复真实 `setTargetSnapshot` 证明缺陷。二用已完成第一条迁移与第二条 `validated` 聚焦项目，在真实启动 `migrations.recover()` 收敛并核 snapshot、revision、事务态。验新增列一次，第二条推进，重开与重复恢复一致。 | 已读正式库两份的 `migration` 表为空。若四路物化需要在同一个工作库执行第二条工程迁移，会进入该业务缺口。采用一个完整可信的既有迁移快照闭包，或只建一条验证迁移；此安排不证明多次迁移恢复。 |

当前可直接筹备 v2 的隔离运行。真正需要拿到的材料是一个可复核的已迁移短工程及其真实 proposal，或有权在隔离库新建一条迁移。这是物化入队前提。其余路径可复用既有短样本和生产录入。若该项缺失，应以四路联验待完成记录，不能用手写库行代替。
