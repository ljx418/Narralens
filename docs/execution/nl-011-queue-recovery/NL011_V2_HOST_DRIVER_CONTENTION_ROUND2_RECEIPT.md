# NL-011 v2 Host 内受控验收 · 竞争驱动修订回执（第二轮）

2026-12-10。Orca 票 `task_3b8497814e81` / `ctx_4f0ca18eb1a0`，terminal `term_ee5550b1-2d4e-47ad-b3c0-e32212c280db`。
仓库 HEAD：`fe665c32c491d2acc526fa4f05d334e58e436841`（分支 `agent-driven/main-a-integration`，未提交、未推送、未改 main）。

**本轮只改验收驱动、闸门、准备端与它们自己的用例。生产代码零改动**：`src/`、`contracts/` 的字节一个没动，公开 403 原样保留（经典 replay / materialize 写路径仍由产品自己拒）。`EXECUTE` 没跑，Host 没启动，浏览器/媒体/provider 没跑，正式库与正式交付根只读。

写入范围：`docs/execution/nl-011-queue-recovery/nl011-v2-*`、本回执、以及两份独立的 NL011 驱动用例（`tests/agent-driven/integration/nl-011-v2-host-*.test.ts`）。**未触碰任何 NL-010 工作区文件。**

---

## 1. 上一轮独立复核的四条意见 → 本轮落点

| 复核意见 | 本轮落点（可点的位置） |
| --- | --- |
| ① materialize release 后不要用只支持 created 任务的 agent jobs route；改用既有 materialize 读端口或该 job 的只读账本行；保留负控；给整轮轮询与 fetch 加**有界取消** | materialize 这一腿**不再读 agent jobs route**：它的终态从账本的**精确 job 行**读（`readJobRow` / `waitForLedgerJob`，driver:737），materialization 本身从 Host 自己的读端口读（`host.materialize.read`，driver:1333）；created_task / created_preview 仍走各自 route。**经典写路径的 403 负控保留**（`runNegativeControls`，driver:1875）。**整轮轮询与所有 fetch 都可取消**：`legSignal`（driver:214）/ `callBounded`（driver:223）给每个请求 30 s 上限且受整轮 deadline 约束，超时是 `REQUEST_ABORTED` 事实而不是挂死 |
| ② 在**一个 SQLite 读事务**里观察 holder/waiter/job 事件；读失败要**进入判据**；采样峰值要严谨陈述；采样器自己拥有的连接要关闭 | `readSnapshot`（driver:300）用 `BEGIN DEFERRED` 一次读出 `job` 与 `job_event`，holder / waiter / 事件计数来自**同一快照**（driver:1256-1283）。读失败时 `complete=false` 且带 `error`，`judgeContention` 对不完整的观测**拒绝**（不是"没看到"）。`judgePeak` 返回 `peak / samples / interval_ms / statement`，statement 明说"短于一个采样间隔的峰值不会出现在其中"。采样器 `stop()` 关闭它自己打开的 `DatabaseSync`（driver:822/826），并统计 `failedSamples` |
| ③ 对那个精确 Job 核 `ready_for_adoption` / proxy / lineage / 清理；**失败的 close 不得仍记 `stopped=true` 或成功** | 新增 `judgeMaterializationOutcome`：要求 job `succeeded`、materialization `ready_for_adoption`、proxy 存在、`lineage_count ≥ 1`、无 `blocking_reasons`、租约已释放（`lease_owner=null`）、媒体占用归零（`occupancy_after=0`）。**close 移到评估之前**（driver:1415），`judgeCleanup` 进入 round 判据；资源账本的 `stopped` 现在是 `hostClosed`（driver:1492），关闭失败时退出码非零 |
| ④ 执行前按**实际字节**核 Round E 代码、隔离 SQLite、catalog、runner shim 与执行清单的 SHA；空/假/错 pin、错根、残留交付配置必须是**可判定的失败**；对正式根与隔离根做**只读**准备；冻结源若因重启丢失，只给**可复现的源选项与证据**，**不得自签 `independently_frozen`** | 全部按实际字节核：Round E 修复字节用驱动内的冻结常量 `FROZEN_MATERIALIZE_FIX` 对真实文件比（`judgePinnedFiles`）；隔离 SQLite / catalog / runner shim 同样从真实文件取 SHA（`judgePinnedFiles` + `judgeIsolatedLedger`）；执行清单按**清单文件自身的字节**核且必须带齐必需条目（`judgeExecutionManifest`）；生产根**双向**判别（`isProductionRoot`，两个方向都判，driver:458）；交付根用输入单自己的根，**残留的 `NARRALENS_DELIVERY_ROOT` 落在接受根之外 = 可判定失败**（`judgeDeliveryRoot`，driver:497）。空/假/错 pin、错根、残留配置各自有独立 reason。准备端只读：源缺失即 `PRECONDITION_MISSING` + exit 2，**不替换账本、不造占位数据**；`independently_frozen=false`、`frozen_by=null` 始终由准备端写死，**本 lane 不自签** |

---

## 2. 冻结源丢失与可复现的源选项（④ 的后半段）

**事实**：上一轮准备好的冻结基根 `/tmp/nl011-v2run.iwXHIy` 已随机器重启丢失（`ls -d /tmp/nl011-v2run.iwXHIy` 与 `ls -d /tmp/nl011-*` 均无输出）。准备端现在**拒绝**而不是替换：

```
PRECONDITION_MISSING: /tmp/nl011-v2run.iwXHIy/repo, /tmp/nl011-v2run.iwXHIy/runtime/host.sqlite, /tmp/nl011-v2run.iwXHIy/repo/var/migrations
```

可复现选项与证据写在 `nl011-v2-source-options.json`（由准备端打印并落盘）：

- **选项 A —— 用本检出重建同一形状的基根**：`mkdir -p <base>/{repo,runtime,bin,scripts}` → 复制本检出 → 写 `<base>/bin/claude` 为调用 `tests/fixtures/fake-runner.mjs` 的本地替身（**不是凭据、不是网络**）→ 用 `nl011-re-e03-start-classic-host.sh` 起 classic Host → 把 d1-30s 夹具迁成已激活工程 → 在迁移基线上**结算一条**比较 → 停 Host 保留 `<base>/runtime/host.sqlite` → `NL011_BASE_ROOT=<base> node --import tsx …/nl011-v2-materialize-host-prepare.ts prepare`。
  该轮真正需要的三条事实：`migration` 行处于 `reported`；源工程一条**已结算**的 `job` 行其 `provider_receipt_json` 带该 `source_revision` 上的比较；`host_media_budget` 那一行（容量 1）。
- **选项 B —— 用另一份真的持有同样三条事实的账本**（不必是同一个文件）。检查方法：准备端读它们并拒绝——`NO_TERMINAL_MIGRATION_IN_THE_LEDGER` / `NO_SOURCE_COMPARISON_AT_THE_MIGRATION_BASELINE` / 找不到 budget 行。**已检查并否决**：`var/live-title-binding-check/host.sqlite`（migration 行 0、`host_media_budget` 表不存在、materialization 行 0、job 行 113）⇒ **不是替代品**，它没有迁移事实也没有预算行。

明确不做（写进同一份文件的 `forbidden`）：复用别的 lane 的隔离根当可变源；**由实施 lane 写 `independently_frozen: true`**；用占位数据准备的账本跑完再称通过。

---

## 3. 交付物与 SHA256

| 文件 | SHA256 |
| --- | --- |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts` | `ef7eb6765a1f31e0362b57541b710ca7a90ca505b62e439f9a47cc603d2ad7ea` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-guards.ts` | `ea2f82d9c5301cb7e4dcde47543049d12baa5f2f80d5c1e560bf1405a7971b6f` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts` | `75800d17d01f155e221986b867516f5b9178c89c496b19d18a35bf390bcce8ae` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts` | `324dc7ae3e9fdce77d68d2277e3c41e00ad6ad4bea4ed4b3c3bd302b44516dd4` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-isolated-host.ts` | `01656639b7c8d3b085a4faf14b625375ad9b5fb5af83b5e3d9fb1ef4681aa2bd` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.py` | `64a311d8531624fa541af3577b0d82d86417ac98800e48c3f4f8fffc61c53e57` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.json`（证据） | `6114208ad6abf3e94ac3f380c20b294c31f51ac681e76099173ac09840993c0f` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-source-options.json`（新，证据） | `381ec090ec319e898b666ed3c4a42ad6e7cd23a90ac51248c4fcdb282d44e535` |
| `docs/execution/nl-011-queue-recovery/tsconfig.driver.json` | `8ce4dcf1525086442e6e14263aa8e5bd8dc0839bd72841785b833cda63095d82` |
| `tests/agent-driven/integration/nl-011-v2-host-guards.test.ts`（19 例） | `e1504c1ffb94a49464b18c8cadab3561787e3e84e87709d4705f9c584ca74002` |
| `tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts`（18 例） | `e24abd8e5120e2a84ce7a07576af9bd538fc03150a6d2832c4c0f35344d991fa` |

静态跑出的证据（本轮重跑）：

| 文件 | SHA256 | 内容 |
| --- | --- | --- |
| `driver-static-evidence/round2-driver-plan-no-sheet.txt` | `c55303391c2844ba81e704464213d8ac41f9d4fbfd01fb39a1fc0166e1b93124` | 无输入单时的 PLAN：`NL011_PREP_ROOT_REQUIRED`，**什么都没启动** |
| `driver-static-evidence/round2-prepare-plan.txt` | `64790d0e7d24052bb9078d3b52c7c57a39e787fa222550211ba3af07bf2af3d5` | 准备端 PLAN：逐条打印源缺失事实与可复现选项 |
| `driver-static-evidence/round2-prepare-refused.txt` | `8567c1dfd76efa3c372dade91bcc53591cd3712efde852d0708f023cb66fcb2d` | 准备端 `prepare` 的**拒绝**：`PRECONDITION_MISSING` + 选项全文 |

---

## 4. 命令、退出码与通过数

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `npx tsc -p docs/execution/nl-011-queue-recovery/tsconfig.driver.json --noEmit` | **0** | 驱动的五个模块无类型错误 |
| `npx tsc --noEmit`（仓库根） | **0**（本次会话末尾复跑）／**2**（本次会话早先同一条命令） | 早先那次唯一的错误在 `tests/agent-driven/integration/project-cover-candidate-binding.test.ts:239`（TS2345 `'unknown' is not assignable to 'SQLInputValue'`）——该文件**未跟踪、属 NL-010 cover lane 的并发写者，本 lane 未触碰**；会话末尾复跑已为绿。两次都如实记录，不据此声称任何一方的问题已解决 |
| `npx vitest run --config vitest.config.ts tests/agent-driven/integration/nl-011-v2-host-guards.test.ts tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts` | **0** | **37 passed (19 + 18)** |
| `python3 docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.py` | **0** | **23 个变异全部把对应用例变红**（每个 exit 1），**全部逐字节还原**（`restored=true`），`failures=[]`（上一轮 14 个 + 本轮新增 9 个）。新增的 9 个：`contention-ignores-an-incomplete-observation`、`materialization-outcome-always-ok`、`cleanup-verdict-always-ok`、`pinned-files-always-ok`、`isolated-ledger-always-ok`、`execution-manifest-always-ok`、`delivery-root-always-ok`、`source-pin-always-ok`、`production-root-always-false` |
| `node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts`（无 `NL011_PREP_ROOT`，PLAN） | **2** | `NL011_PREP_ROOT_REQUIRED`；**没有启动任何东西** |
| `node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts plan` | **0** | 打印计划、源缺失事实与可复现选项 |
| `node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts prepare` | **2** | `PRECONDITION_MISSING`（源丢失），**拒绝**、不替换、不造占位 |

只跑了这两个相关测试文件；未跑全量套件（票面只允许跑相关测试）。

**正式根只读的核对**（`stat` mtime，与本轮开工前一致，未被写入）：

```
2026-12-08 17:39:35 +0800  /home/administrator/.local/state/narralens-v1-personal-film-001
2026-12-08 15:05:38 +0800  /home/administrator/.local/state/nl010-live-d43749afa54e
2026-12-08 23:07:12 +0800  var/live-title-binding-check/host.sqlite
```

---

## 5. NOT_RUN 与仍然存在的缺口

- **NOT_RUN**：`NL011_ACCEPTANCE_EXECUTE=1` 的真实一轮（EXECUTE）；classic/v2 Host 启动；浏览器用例；媒体渲染/预览；provider 调用；整仓 `pnpm check` 与全量测试。
- **缺口 1（真实竞争证据仍未产生）**：冻结源丢失 ⇒ 四路同库竞争的**实跑**证据本轮仍然没有。本轮交付的是**可执行的隔离副本 PLAN + 可判定的门**，不是"跑通了"。
- **缺口 2（`independently_frozen` 未签）**：准备端写 `independently_frozen=false` / `frozen_by=null`；即便源被重建，驱动在 EXECUTE 模式下也会因这道 execute 级门拒绝启动。**这只能由独立验收签。**
- **缺口 3（不可用的 seam 仍在）**：沿用上一轮结论——`created_task` / `created_preview` / `materialize` 三条路径**没有**"已提交租约之后"的 park seam，只有 `project_creation` 的 `after_lease` 可用 ⇒ holder 只能是 project_creation，waiter 来自另两个 producer（跨 producer 真重叠成立）。要四个 producer 都能当 holder，需另开生产票。
- **缺口 4（v2 runtime 的空目录）**：v2 runtime 交给它自己 Host 的是空目录，故"重放映射"在真实 v2 上不可达；本轮用默认目录并在输入单里明示为**测试组合**，不是产品默认。

---

## 6. 下一条可运行命令

源被重建之后（选项 A 或 B 的产物就位），按顺序：

```bash
# 1) 只读准备：写输入单、清单与隔离副本；源缺失则 exit 2 并打印选项
NL011_BASE_ROOT=<base> NL011_PREP_ROOT=<prep> \
  node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts prepare

# 2) 仍然只读：PLAN —— 不启动任何东西，退出码 0（可判定）或 2（被门拒绝）
NL011_PREP_ROOT=<prep> \
  node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts

# 3) 只有在独立验收把 source_pin.independently_frozen 签成 true 之后，才是 EXECUTE
NL011_PREP_ROOT=<prep> NL011_ACCEPTANCE_EXECUTE=1 \
  node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts
```

复核本轮的门与判据：

```bash
npx vitest run --config vitest.config.ts \
  tests/agent-driven/integration/nl-011-v2-host-guards.test.ts \
  tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts
python3 docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.py
```

---

## 7. 声明

本文件是**实施者候选回执**：代码、测试、实际命令与退出码、日志/产物 SHA256、失败与 NOT_RUN 都已如实记录。**本 lane 不自签独立外审，也不自签全阶段 PASS。** 本轮的任何模块都没有被未参与者复核过；`independently_frozen` 仍为 `false`，必须由独立验收签署。上一轮的四条意见已逐条落到可点的位置，但**「可执行」不等于「已跑通」**：真实一轮尚未产生竞争证据。
