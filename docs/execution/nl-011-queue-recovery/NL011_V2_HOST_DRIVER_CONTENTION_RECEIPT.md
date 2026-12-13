# NL-011 v2 Host 内受控验收 · 竞争驱动修订回执

2026-12-09。Orca 票 `task_a3c979343b4a` / `ctx_5dd8956d16dc`。

**本轮只改验收驱动与其自身用例，没有改任何生产代码**：没有改 403，没有注册 Workbench/HTTP/MCP 写操作，`src/`、`contracts/` 下的字节一个没动（媒体、浏览器、受控中断、EXECUTE 全部未跑）。

## 1. MAIN 的复核意见与本轮的落点

| MAIN 的意见 | 本轮落点 |
| --- | --- |
| 「await creation settle 后到 created 并在其后才 materialize，只证明四路依次能请求」 | 驱动改成**真 holder + 跨 producer 真等待**：project_creation 的 run 在自己 `after_lease` 处 park（租约已提交、heartbeat 持续续租），其余 producer 用**各自异步正常入口**在槽满时排队 |
| 「summary 用 `budget.length<=1`、总行数不减，不能证明同库竞争」 | 判账换成七条具名判据：单行 budget **且容量=1**、**跨 producer** 竞争（waiter ≥2 个 producer、queued/attempt0/无租约/无 `running` 事件）、**真实峰值 ≤1**（50ms 采样）、四 producer 的新 Job 按**各自持久输入**与 `running` 事件区分并**排除已有 7 行**、期望终态与**各自持久产物**、经典写路径仍 403、可信 secret 不出证据 |
| 「EXECUTE 暂不批准」 | 本轮 **未进入 EXECUTE**；只交付静态/纯逻辑证据与 PLAN（§7、§8） |
| 「只修验收驱动和自身用例」 | 改动只落在 `docs/execution/nl-011-queue-recovery/` 与 `tests/agent-driven/integration/` |

## 2. 本轮实际改了什么（相对上一轮的驱动）

上一轮的驱动**已经有**竞争形状（park + 跨 producer 等待 + 峰值判据），本轮做的是把它**收口成可交付、可验证、不再自相矛盾**的状态：

1. **驱动此前从未被编译过。** 仓库根 `tsconfig.json` 只 include `src/` 与 `tests/`，`docs/execution/` 下的驱动不在任何 typecheck 范围内。新增 `tsconfig.driver.json`（只含驱动自己的五个模块）。首跑即发现 **3 个类型错误**，其中 1 个是**真 bug**：
   - `relayContentDecision` 读 `intake.id`，而合同里的 `Intake` 字段是 `intake_id`（`src/contracts/agent-driven-types.ts:9`）⇒ 内容决定会被带成 `undefined` 而被拒。已修为 `intake.intake_id`。
   - 两处 `db.prepare(...).all(...args: unknown[])` 不满足 `node:sqlite` 的 `SQLInputValue` ⇒ 已改类型。
2. **闸门不可测 ⇒ 抽成纯函数。** runner shim、隔离根、catalog fixture、输入单严格性、preflight 拒绝、可信 secret、有限取消清理，原来内联在驱动里，无法被故意失败。新增 `nl011-v2-materialize-host-guards.ts`（纯函数、无 I/O），驱动只负责观察事实并提问。
3. **准备端与驱动端的输入单形状曾经对不上。** 驱动（上一轮）要求 `source_pin` 与 `composition`，而 `prepare` 仍写旧形状 ⇒ 驱动必定以 `FIELD_INVALID:composition` 拒绝自己准备的输入单。已修：`prepare` 现在用 `buildSheet` 写出**完整**输入单（composition：catalog fixture / budget / local assets / runner shim / classic fix 字节 / ledger sha / 已有 job 行数；source_pin：checkout manifest + `independently_frozen=false` + `frozen_by=null`）。
4. **classic fix 字节的「期望值」现在来自冻结常量，不是现场自比。** `prepare` 写入的 `expected_*` 是 round E 回执冻结的两个 sha（`87e277d1…` / `2f1090fc…`），现场观测值另写 ⇒ 这道闸门不再恒真。当前工作树的这两个文件**仍逐字节等于** round E 冻结值。
5. **准备端复制清单补齐驱动真正 import 的模块。** 原 `COPY_PATHS` 只复制了 `isolated-host` 与驱动本身，缺 `verdicts` 与 `guards` ⇒ 在副本里驱动会 import 失败。
6. **清理有界。** `host.close()` 改为经 `boundedClose`（15s 上限），超时写进 `resource-ledger.json` 的 `host_closed_in_time`，不再静默。
7. **未冻结的源不得带写。** `source_pin.independently_frozen` 是 execute 级闸门：准备端写 `false` ⇒ 未独立验收前，驱动拒绝启动（已实跑验证，见 §6）。

## 3. 不可用的 test seam（MAIN 明确要求报告的那一项）

**created_task / created_preview / materialize 三个 producer 没有可钉住的 seam。** 静态核实的事实：

- 生产的 `CREATION_WORK_BOUNDARIES`（`src/host/projects/project-creation-service.ts:17`）只挂在 project-creation producer 上；created-task 链与 preview worker **不接受** boundary 选项。
- `MaterializeService` 由 `src/host/server.ts` 内联构造，其 fault 点**经 Host 不可达**。
- admission 自己的 fault point（`MediaAdmissionFaultPoint`）在 `revision-store.ts:1642/1648`，位于 `claimMediaJob` 的写事务内，`atomic()` 抛错即 `ROLLBACK`（`:646-653`）⇒ 在那里 park **拿不到已提交的租约**，ledger 上不会出现 holder（只能证事务原子性）。

⇒ holder 只能是 `project_creation`；waiter 来自 `created_preview` 与 `materialize` 两个别的 producer（跨 producer 真重叠成立）。若 MAIN 要求「四个 producer 都能当 holder」，需要**另开生产票**给三条路径各加一个「已提交租约之后」的 boundary —— 那是生产代码改动，本票明令不做。

另两个**不是 seam 缺失**的限制（沿用上一轮结论，未变）：v2 runtime 交给它自己 Host 的是**空目录**（故重放的映射证明在真实 v2 上不可达，本轮用默认目录并在输入单里**明示为测试组合**）；真实 v2 没有任何写路径，403 原样保留。

## 4. 交付物与 SHA256

| 文件 | SHA256 |
| --- | --- |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts` | `343477e0e69cde6717268c9fd22a0c89597e1fc79adca8a7d7280bc9ca6e3f36` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts` | `20331aa2ca3d94d8959593dd1aa2068a43d68b5465bfeb7aa1af241c3e61a207` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-guards.ts`（新） | `76a18c3c3bea1dd5f3c95a410771ae91e8699f1234eff3df9acd706862d41f9e` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts` | `69f158a349fef9b1113859fd04b967d80f1d7416fdd4a4aa43308552fc09aa49` |
| `docs/execution/nl-011-queue-recovery/tsconfig.driver.json`（新） | `8ce4dcf1525086442e6e14263aa8e5bd8dc0839bd72841785b833cda63095d82` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.py`（新） | `a56287b8007538dd268208006dc9890fc2216719f6647370c3803e823900bd06` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.json`（新，证据） | `9de15b611afce640aa2fe29d21b0b4972d08550f495e10bb10d30c0a9df744d6` |
| `docs/execution/nl-011-queue-recovery/NL011_V2_HOST_DRIVER_CONTENTION_PLAN.md`（新） | `ad4e92f9a315cca64ebb4437595322c19bafd49c10c29bc9025ff220875aff51` |
| `tests/agent-driven/integration/nl-011-v2-host-guards.test.ts`（新，11 例） | `6d02662efdaf17b36d8de6aa5e88a1a372af8d0ad156c42e35de15ec9e365f3e` |
| `tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts`（14 例） | `35cf68601848758df93dcfc408a33abbb79ebe2edd9543af324c356f63d0cf28` |

静态跑出的证据（驱动的三条静态路径）：

| 文件 | SHA256 | 内容 |
| --- | --- | --- |
| `driver-static-evidence/driver-plan-no-sheet.txt` | `33d8e53e2668f53c899157b36a5b3ee5c8553c340b2d9d968c32770d4e43cd5f` | 没有输入单 ⇒ 拒绝，打印 PLAN，exit 2 |
| `driver-static-evidence/driver-plan-missing-shim.txt` | `be3eaf30a5a3b3138b889905377f8fbce7cbfd588f4dacc59bf28c69c27e2667` | **垫片缺失 ⇒ 拒绝启动**，绝无 PATH 回落，exit 2 |
| `driver-static-evidence/driver-plan-with-shim.txt` | `99e6ce3e4f2316a88bc56299e98746fd035251011f9eaea259d6699d0c9b5e52` | 垫片正确 ⇒ 闸门通过；composition 被明示打印；未冻结的源 ⇒ execute 级闸门拒绝，exit 2 |

未改动的 classic fix 文件（用于对照，非本轮产物）：

| 文件 | SHA256 |
| --- | --- |
| `src/host/materialize/comparison-identity.ts` | `87e277d1d7699e15fdfa6b622dac581b66c35326bf1d182057f03b3b31767775` |
| `src/host/materialize/materialize-service.ts` | `2f1090fc79f598ac675d8a49b9d67c7224e57622ef3e3b8427db3afcf74fcf1a` |

## 5. 实际命令与退出码

| 命令 | 退出码 | 说明 |
| --- | --- | --- |
| `npx tsc -p docs/execution/nl-011-queue-recovery/tsconfig.driver.json`（修订前） | **1** | 3 个类型错误（`intake.id` 一处是运行时 bug） |
| `npx tsc -p docs/execution/nl-011-queue-recovery/tsconfig.driver.json`（修订后） | **0** | 驱动五个模块类型通过 |
| `npx tsc --noEmit`（仓库根） | **0** | 新增用例在 `tests/` 下，随仓库门一起过 |
| `npx vitest run --config vitest.config.ts tests/agent-driven/integration/nl-011-v2-host-guards.test.ts tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts` | **0** | 2 文件 / **25 例** 全绿 |
| `python3 docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.py` | **0** | 14 个变异全部让对应用例变红，且每个文件都按字节还原（`restored=true`） |
| `node --import tsx …/nl011-v2-materialize-host-driver.ts`（无输入单，PLAN 模式） | **2** | 拒绝，PLAN 已打印，未启动任何东西 |
| `NL011_PREP_ROOT=/tmp/nl011-guardcheck … driver.ts`（垫片缺失，PLAN 模式） | **2** | `the runner shim is not there` / `nothing on the PATH answers for claude` ⇒ 拒绝启动 |
| `NL011_PREP_ROOT=/tmp/nl011-guardcheck … driver.ts`（垫片正确，PLAN 模式） | **2** | 垫片闸门通过、composition 打印；`independently_frozen=false` 的 execute 闸门拒绝 |

## 6. 「这些控能不能失败」的证明

`nl011-v2-guards-mutations.py` 对 14 条规则逐条做**许可化变异**（把「拒绝」改成「通过」），跑覆盖它的那批用例，要求**必须变红**，然后按字节还原并用 sha256 复核：

| 变异 | 期望变红的用例 | 观测 |
| --- | --- | --- |
| `runner-shim-always-ok` | 垫片缺失拒绝 | exit 1，红 |
| `runner-shim-ignores-the-path` | 垫片缺失拒绝 | exit 1，红 |
| `root-containment-always-ok` | 根包含 | exit 1，红 |
| `is-inside-always-true` | 前缀陷阱 | exit 1，红 |
| `catalog-fixture-always-ok` | catalog fixture | exit 1，红 |
| `secret-scan-always-ok` | 可信 secret | exit 1，红 |
| `preflight-always-ok` | preflight 拒绝 | exit 1，红 |
| `sheet-reader-never-refuses` | 输入单严格性 | exit 1，红 |
| `bounded-close-always-true` | 有界清理 | exit 1，红 |
| `budget-verdict-always-ok` | 单行 budget | exit 1，红 |
| `peak-verdict-always-ok` | 真实峰值 | exit 1，红 |
| `contention-verdict-always-ok` | 跨 producer 竞争 | exit 1，红 |
| `producer-verdict-always-ok` | producer 归属 | exit 1，红 |
| `output-verdict-always-ok` | 持久产物 | exit 1，红 |

逐条明细在 `nl011-v2-guards-mutations.json`；14/14 `restored=true`。

## 7. 未跑（如实登记）

- **EXECUTE 真实竞争跑：NOT_RUN。** 媒体资源由审片独占，且 MAIN 未批准 EXECUTE；真实队列需要 MAIN 的执行权限与资源预约。
- **未跑**：浏览器用例、受控中断、全量 `pnpm check`、媒体渲染、经典代理重跑、79 秒冻结包。
- **未取**用户凭据，**无**联网付费调用；本轮唯一的实跑是驱动的静态路径与纯逻辑用例。
- **未动**生产代码、合同、migration；未 push、未动 main、未 reset/stash 用户 dirty 工作（本工作树原有的 82 个 `src/`+`contracts/` 改动保持原样）。

## 8. 待 MAIN 裁定 / 放行

1. **执行权限**：何时给 EXECUTE + 媒体资源预约（审片独占结束之后）。真实跑之前还需要准备端生成隔离根（`prepare`）并由**独立验收**把 `source_pin.independently_frozen` 改为 `true` —— 实施者不自签这一位。
2. **classic E 旧隔离根**：按票要求**不复用为可变源**；本轮的准备端只把它当**只读来源**复制到新的 prep 根，其字节仍待独立验收冻结。
3. **§3 的 seam 缺口**：是否为 created_task / created_preview / materialize 各开一张生产票加「已提交租约之后」的 boundary（若不开口，holder 只能是 project_creation）。
4. **v2 空目录**：真实 v2 的目录为空 ⇒ 重放映射证明在真实 v2 上不可达；本轮以默认目录 + 明示测试组合代替。此组合是否被接受为「阶段验收」，请 MAIN 裁定。
5. 本结果**未经独立复核**：按 lane 约定，实施者不自签独审、不自签阶段 PASS。
