# NL-011-A9 · 定点修复：A8 独立复核的两项启动缺口

2026-12-09。Orca 任务 `task_0921694e05f8`，dispatch `ctx_3236a85de323`，terminal `term_2a10cb0c37c4cc323d31d9131c15ddc6`。
实施工作树 `/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`，分支 `agent-driven/main-a-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。

**这是实施候选，不是独立复核，也不是任何阶段的 PASS。** 复核结论仍由未参与实现的复核者给出。

## 1 · 被修的两项缺口（来自 canonical 的 `NL011_A8_CAPACITY_INDEPENDENT_REVIEW.md`）

复核对 A8 候选给出两项阻断容量切片签收的发现，本轮按任务要求定点修复：

| # | 复核的发现 | 本轮的修法 |
| --- | --- | --- |
| 1 | 旧库第一次初始化有竞争时，明确冲突的输家能启动。`#initializeMediaBudget` 在写锁外读到无行后，在事务里用 `initial=min(声明, 历史下限)` 插行，判断用的是 `record !== initial`，分不清「本连接插的行」与「另一连接已提交的行」。旧库上 `initial` 恰好等于别人的记录，冲突就被当成自己的保守值，输家照常启动。 | 在 `BEGIN IMMEDIATE` 写锁**之内**重读持久行：已有行 ⇒ 按显式声明与该行**精确**对比，不一致即拒；确实无行 ⇒ 本连接才是首写者，此时才应用历史 floor 并写入。 |
| 2 | 注入已打开 Store 的 Host 用旧缓存校验显式声明。`server.ts` 读 `revisionStore.mediaCapacity`，那是打开时（或本连接最近一次调额时）的缓存值，另一连接改过预算后即过期。 | 启动判据下沉到 Store：`RevisionStore.assertMediaCapacityDeclaration()` 按**当前行**判定；`server.ts` 的注入路径改调它。 |

复核自述的两条观测（`{"sequenced":true,"winner":2,"loser":2}` 与 `declared=1:persisted=2`）在本轮被冻结为回归用例，见 §3。

## 2 · 改动

只有 A8 容量相关的两处生产块与轻量测试；没有改公共合同，没有重渲，没有新增路由或 CLI。

### `src/host/projects/revision-store.ts`

- `#initializeMediaBudget`（`revision-store.ts:1677–1714`）：写锁内重读持久行；已有行 ⇒ 精确对比显式声明；确无行 ⇒ 首写者应用历史 floor。锁外那次读只用于「数据库已有预算时不取写锁」这一快路径，判定不再依赖它。
- `assertMediaCapacityDeclaration(capacity)`（`revision-store.ts:547–570`）：新增的公开方法。`undefined` 直接返回（未声明不是声明）；否则按 `assertMediaCapacity` 校验数值，再与**当前行**（缺行时为默认值 1）精确比较，不一致即 `HOST_MEDIA_CAPACITY_MISMATCH`。它不读缓存。

### `src/host/server.ts`

- 注入 Store 的启动判据改为 `dependencies.revisionStore.assertMediaCapacityDeclaration(dependencies.mediaCapacity)`（`server.ts:456–458`）；随旧判据一起失效的 `mediaCapacityConflict` 导入已删除（`server.ts:39` 原行）。

### 语义变化（既有行为）

- **旧库首写的「保守调低」不变**：真正首写的连接仍可被历史 floor 调低（A8 裁决保留）。
- **变化一**：已有持久行时，声明与该行不一致一律拒绝，不再有「等于自己算出的保守候选就算数」这条豁免。旧库上「声明 3 / 记录 2」现在会被拒——这正是复核发现 1 要的。
- **变化二**：注入已打开 Store 的 Host 现在按当前行判定。降额后旧声明（2）被拒、新声明（1）被接受；未声明照旧用库值。

## 3 · 冻结为回归的两条复核反例

`tests/agent-driven/integration/nl-011-a7-capacity-authority.test.ts`（10 个用例，A8 的 8 个 + 本轮 2 个）：

- `refuses the loser of a first-initialization race whose conflict the history floor hides`（`:444`）——**两种顺序**都记录：
  - 顺序 A：声明 3 的连接先读到「无行」→ 被声明 2 的连接抢先提交 → 声明 3 必须被拒（`declared=3:persisted=2`）；获胜方持有 2、一行记录。
  - 顺序 B：声明 3 的连接拿到首写 → 历史 floor 把它降到 2 → 随后声明 2 的连接读到记录 2，与之相符，放行；两者都落在同一条记录上。
  - 顺序由 `withAtomicHook`（`:412`）决定而不是靠竞态：把 `RevisionStore.prototype.atomic` 包一层，在**开事务之前**触发一次，因此钩子里的另一个连接是在写锁之外提交的。旧库夹具 `oldDatabase`（`:435`）先落一条 `media.budget=2` 的 `running` 事件再删掉预算表，使 floor 恰好等于 2——即「floor 正好掩盖冲突」的那个反例。
- `judges the declaration of an injected store by the row the database holds now`（`:490`）——同库两条真实连接，开于容量 2；连接 A 调额到 1；连接 B 仍报缓存值 2。此时构造**真实 `NarralensHost`**（只跑构造器，不监听端口）：声明 1 被接受（与当前行相符）、声明 2 被拒（`declared=2:persisted=1`）、不声明正常；正在运行的作业仍是 `running / lease_owner=host_a / attempt=1`，`running` 事件仍 1 条，预算仍 1。

### 负控（证明新用例会红）

把两处生产逻辑临时还原成修复前的字节，跑新用例，两条都红：

| 用例 | 修复前实际结果 |
| --- | --- |
| 初始化竞争 | `expected 'undefined' to match /HOST_MEDIA_CAPACITY_MISMATCH/` —— 输家照常启动（复核的 `winner=2, loser=2` 复现） |
| 注入 Store 的 Host | `Error: HOST_MEDIA_CAPACITY_MISMATCH:declared=1:persisted=2:source=option` —— 与库值相符的声明被误拒（复核发现 2 复现） |

还原后用 `sha256sum -c` 确认两份生产文件回到修复后的字节（`c5ff2a5e…` / `b93d8c25…`）。

## 4 · 本轮运行（全部在实施工作树）

| # | 命令 | 结果 | 证据 |
| --- | --- | --- | --- |
| 1 | `npx vitest run --config vitest.config.ts --testTimeout=120000 --maxWorkers=1 --no-file-parallelism tests/host/media-admission.test.ts tests/wave2/m3/materialize-service.test.ts tests/agent-driven/integration/nl-011-a5-shared-admission-startup.test.ts tests/agent-driven/integration/nl-011-a7-capacity-authority.test.ts tests/agent-driven/integration/shared-media-admission-host.test.ts tests/wave2/m3/drain-liveness.test.ts tests/wave2/m3/lease-and-recovery.test.ts tests/agent-driven/integration/nl-011-a6-materialize-admission.test.ts` | **8 文件 113 通过**，退出 0（A8 候选时是 111，本轮 +2） | `A9_FOCUSED_SUITES.txt` |
| 2 | `npx vitest run --config vitest.config.ts --testTimeout=120000 --maxWorkers=1 --no-file-parallelism tests/agent-driven/integration/project-creation-host.test.ts tests/agent-driven/integration/project-creation-store.test.ts tests/agent-driven/integration/shared-media-admission-host.test.ts tests/agent-driven/integration/controlled-recovery-families.test.ts tests/agent-driven/integration/created-task-worker.test.ts tests/m2.2/project-coordinator.test.ts tests/m2.2/persistent-job-store.test.ts` | **7 文件 129 通过**，退出 0 | `A9_REGRESSION_SUITES.txt` |
| 3 | `NODE_ENV=development node --import tsx docs/execution/nl-011-queue-recovery/NL011_A7_CAPACITY_AUTHORITY_PROBE.mjs` | 退出 0，§1 6/6、§2 7/7 | `A9_CAPACITY_AUTHORITY_PROBE_RUN.txt` |
| 4 | `NODE_ENV=development node --import tsx docs/execution/nl-011-queue-recovery/NL011_A5_CAPACITY_MIXING_PROBE.mjs` | 退出 0，4/4 | `A9_CAPACITY_MIXING_PROBE_RUN.txt` |
| 5 | `npx tsc --noEmit` | **退出 0**，无输出 | `A9_TSC.txt`（空文件 sha256 `e3b0c442…`） |
| 6 | 负控：还原修复前逻辑后重跑两条新用例 | 两条都红（见 §3） | 记录在本节表格 |
| 7 | 回归批的一次**失败**运行（机器负载尖峰期） | 7 文件 2 失败 / 127 通过、1 error —— 两个用例是 120s **超时**（`project-creation-store.test.ts` 的 "does not mint a source proof for false native metadata: fps / upstream"），不是断言不符 | `A9_REGRESSION_SUITES_LOAD_SPIKE_FAIL.txt` |

**关于第 7 项的如实说明：** 该次运行整批耗时 836s，而同一份生产字节下的另两次运行是 186s / 189s；失败的两个用例都是超时（一个 201680ms、一个 148913ms），并伴随 vitest worker 的 `Timeout calling "onTaskUpdate"` 与一次 `ENOTEMPTY` 清理冲突。同期机器负载 `load average 39`（并行 lane 的 claude 进程、Playwright、journald 同时在跑）。**未按「与本轮改动无关」一笔带过**，而是复跑确认：

- 单独重跑 `tests/agent-driven/integration/project-creation-store.test.ts`：**36 通过**，退出 0，耗时 42.75s；
- 随后整批回归重跑：**129 通过**，退出 0，耗时 188.91s（即 `A9_REGRESSION_SUITES.txt`）。

本轮改动的两处生产块都不在这两个超时用例的路径上：容量初始化只在**没有预算行**时走写锁，而超时用例走的是 created source 的存证路径；`server.ts` 的改动只在构造器里按当前行核对一次声明。

两批都是**在最终字节上**跑的：类型修正（`as T`）改了测试文件字节之后，聚焦批与回归批都重跑了一遍。

### SHA-256

| 文件 | sha256 |
| --- | --- |
| `src/host/projects/revision-store.ts` | `c5ff2a5e42a3bd60a5cf548af76e800c0883965eefb2cf8905c4620f767ddc96` |
| `src/host/server.ts` | `b93d8c25db0611aae6f64fe9ca030b98aa37c7a67e476702063b9a0af686777d` |
| `tests/agent-driven/integration/nl-011-a7-capacity-authority.test.ts` | `f871dba1d7d54f567f3f110b33e979352a9b3fa464f60a2487a0f4cdd30e0aca` |
| `docs/execution/nl-011-queue-recovery/A9_FOCUSED_SUITES.txt` | `da1feb864f8a09a03860716fe43755a3064b52b4cf1c5928853184f872549778` |
| `docs/execution/nl-011-queue-recovery/A9_REGRESSION_SUITES.txt` | `a58c6c83417d3ed4099fa9dfa5ac990d788a7f9175723126b25ea86afbdb8863` |
| `docs/execution/nl-011-queue-recovery/A9_REGRESSION_SUITES_LOAD_SPIKE_FAIL.txt` | `12485b9fc75dc8ac80910cf4ef6ce989f63e45a394d944b61458a2c746ffb9ee` |
| `docs/execution/nl-011-queue-recovery/A9_TSC.txt` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| `docs/execution/nl-011-queue-recovery/A9_CAPACITY_AUTHORITY_PROBE_RUN.txt` | `664a08f7c0296bf191740437c10f582756731b6911c726571681c6c2cf73b1ba` |
| `docs/execution/nl-011-queue-recovery/A9_CAPACITY_MIXING_PROBE_RUN.txt` | `68c866cb8ea25852080532efeaf2ae8aa83f525e9404c892569a26fcbd5d0d54` |

## 5 · 失败与 NOT_RUN

- 失败：**回归批有一次运行红在两处超时**（见 §4 第 7 项），原因是机器负载尖峰，不是断言不符；已复跑确认（单文件 36/36、整批 129/129）。该次失败的输出原样保留为 `A9_REGRESSION_SUITES_LOAD_SPIKE_FAIL.txt`，未删除、未改写。
- 首轮（聚焦批、回归批、两个探针、类型检查）都是绿的。
- NOT_RUN：
  - **未跑**真实渲染、编码、GPU、浏览器、外部提供商——本轮无任何媒体生产。
  - **未跑**NL-011 整体阶段验收、M2.2 第 13 项、取消链路、跨库资源。
  - **未跑**复核里提到的旧 A5 探针原件与 M3 drain fixture 的重跑（沿用 A8 回执已封存的日志）。
  - **未做**独立复核本身：本轮是实施侧的定点修复，复核结论仍待未参与实现者给出。
  - 本轮**没有**新增 HTTP 路由或 CLI，`setMediaBudget` 仍是 Host 内部的 Store 方法；`RevisionStore` 之外没有新的公开入口。

## 6 · 边界

- 本轮只碰 A8 容量相关的两处生产块与一个测试文件；公共合同（`contracts/`、`src/contracts/`）未改。
- 工作树在本轮之前就是 dirty（并行 lane 的改动在树里），本轮没有 reset/stash，没有 push，没有动 `main`；`docs/execution/nl-011-queue-recovery/` 与该测试文件在 git 里是 untracked。
- 两条新用例里的 `NarralensHost` 只跑构造器、不 `listen()`：不监听端口、无定时器。测试直接关连接而不是关 Host，因为 `Host.close()` 会把注入的 Store 一起关掉。
