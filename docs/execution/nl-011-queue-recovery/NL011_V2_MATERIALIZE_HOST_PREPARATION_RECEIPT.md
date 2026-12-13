# NL-011 v2 Host 内受控验收 · 测试驱动与准备回执

2026-12-09。Orca 票 `task_f4399056bd26` / `ctx_26aa73755298`。

**本轮只写测试驱动与准备回执，没有改任何产品代码**：没有改 403，没有注册 Workbench/HTTP/MCP 写操作，没有动 `src/`、`contracts/` 下的任何字节。

## 1. 本轮做了什么，没做什么

做了：

- 一个可执行的**隔离 v2 Host 驱动**（`nl011-v2-materialize-host-driver.ts`）：一条 Host、一个物理 SQLite、一个预算、一个真实 worker。
- 一个**准备与清理入口**（`nl011-v2-materialize-host-prepare.ts`）：造隔离根、冻结输入单、路径隔离清单、资源回收。
- 只读校验、typecheck、静态/preflight、PLAN 模式。

没做（本票明令）：

- 未启动媒体渲染、浏览器、受控中断、真实竞争跑。
- 未进入 EXECUTE 模式：四个 producer 的真实跑是 **NOT_RUN**（§9）。
- 未取用户凭据，未联网付费调用。

## 2. 交付物与 SHA256

| 文件 | SHA256 |
| --- | --- |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts` | `bd836985a83d79eaa1edfe642aa7c443d6edc7db84e957fda1ff6f365e2936d4` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts` | `8a92956ee8d71405de09aadece7592518c7cad0cbe1175e934aa9659fe20a0fd` |
| 本回执 | 自哈希不可内含，见 Orca `worker_done` 与交付说明 |

准备产物（隔离根 `/tmp/nl011-v2host.accept`，可复算）：

| 产物 | SHA256 |
| --- | --- |
| `acceptance-inputs.json`（冻结输入单） | `14c33e86ee71d3407127f7662f6d8754dfcfb89d775aec0a015d40518ad804c5` |
| `evidence/preparation.json` | `adec4eb4139b591ff6eaf0883a09117a085370b6028b1d38785a6c1ec30b55a1` |
| `evidence/cleanup.json` | `067a13752c9345320d740e1f0aa6a987a18aabf6076c5ff38cca80eceb8a1c31` |
| `evidence/original-roots.before.txt` | `4204cfffc2073fd6c940d24a92ceac28950024001bb6b4491832ea573e1aa102` |
| `evidence/original-roots.after.txt` | `4204cfffc2073fd6c940d24a92ceac28950024001bb6b4491832ea573e1aa102` |
| `runtime/host.sqlite`（复制出来的那个物理库） | `d070cb9d305e9d917409cd254479d33c51e294b16e6e3be39c14ed289ae5d2d9` |
| `bin/claude`（确定性 runner 垫片） | `1da0027ee1b429c77707b92a38a5aedd5bcf06ce3d85d0c00b8f6fcde580728b` |

before/after 两份清单哈希相同：**本轮窗口内原根逐字节未变**。

## 3. 驱动的形状

MAIN 采纳的是 `NL011_V2_MATERIALIZE_INTERFACE_DECISION.md` §「不新增路由的阶段验收」的 Host 内受控验收方案。驱动严格照这个方案：

| producer | 入口 | 说明 |
| --- | --- | --- |
| 1 `project_creation` | `POST /api/agent/v1/projects` | 真实 v2 注册入口 |
| 2 `created_task` | `POST /api/agent/v1/projects/:id/tasks` | 真实 v2 注册入口 |
| 3 `created_preview` | Host 自己的 preview worker | SOURCE_ONLY 草稿之后的真实渲染 |
| 4 `materialize` | `host.m5Replay.replay(...)` → `host.materialize.request(...)` | Host 内部已组装的服务，用的就是被关闭路由会构造的那份 body 与那份 digest |

- 全部事实由 Host 写入：**不手插 Job、不造假租约、不写比较、不读物化行**。
- 物化只吃**真实正常迁移 + 已结算比较**的 target proof：迁移行取自账本，源比较取自账本里已结算的作业回执（§4）。
- 负控：经典 replay 与经典物化两条写路径必须仍答 `403`（源码事实：`src/host/server.ts:998` 对 legacy 非 GET/HEAD 写统一 `403 ORIGIN_REJECTED "Use the controlled project command path"`）。
- 有界：整轮一个墙钟截止（默认 900000 ms），每个等待各自有界；退出码 `0` 全绿 / `1` 判定不成立 / `2` 前置缺失 / `3` 有界等待超时。
- PLAN 模式：不设 `NL011_ACCEPTANCE_EXECUTE=1` 就只打印计划、退出 0，什么都不启动。

## 4. 复用的原 fixtures 与真实事实

输入单逐字段都有账本或磁盘上的来源，不是我编的：

| 字段 | 值 | 来源 |
| --- | --- | --- |
| `migration_id` | `mig_97c8152eb5304476a4d8d8a11e13e645` | 账本 `migration` 行，`state='reported'` |
| `source_project_id` / `target_project_id` | `d1-30s` / `of_d1-30s_4179b536` | 同上 |
| `migration_source_revision` | `2` | 同行的 `plan_json.source_revision` |
| `source_comparison_id` | `comparison_0fcb7207_d850_48af_9573_74f17bb62be1` | 账本里已结算的 `proposal_comparison` 作业回执 |
| 目标素材 | `asset_visual_baseline`、`asset_visual_d4_alt`，各 300 帧，`license.status='cleared'`、`commercial_use=true` | 账本 `migrated_asset` 行 |
| 目标 revision / digest | `revision=1`、`source_digest=fd42d360…be24f`、`control_revision=0` | 账本 `project_state` 行 |
| 预算 | `host_media_budget` 一行，`capacity=1` | 账本 |

**源比较不在 `var/proposal-comparisons/` 里**：那个目录只有两次*重放*产出的比较（`comparison_5acc1a25…`、`comparison_c65f8649…`）。源比较由账本里已结算的作业承载（`job.provider_receipt_json`），这正是 `src/host/server.ts:476` 的 `setAuthority({readRecorded: …readRecordedComparison})` 所保证的读权威。准备脚本因此从账本读它，并核 `project_id` 与 `base_revision === plan.source_revision`（=2）——两次都命中。

比较内容（只读）：`selection = shot-001 [0,300)`，三个提案，首个提案单段 300 帧；`generation_audit.total_cost_usd = 0.0123`（小数，见 §7.3）。

## 5. 路径隔离证据

- 隔离靠**复制源码树**：`projectRoot` 跟随模块位置（`src/host/projects/project-catalog.ts:24`、Host 的 `projectRoot` 同理），所以在原检出上跑驱动等于读写原根，不构成隔离。
- 准备脚本把 checkout 的 `src/ contracts/ tools/ fixtures/ tests/fixtures/ docs/agent-driven-v1/cp-a0/` 与本轮两个脚本复制进 `<prep>/repo`，`node_modules` 以符号链接共享（只读），再把已停止 classic 示例的 `var/` 与账本复制进去。
- 目录描述符里的路径全是相对路径（`run_file`、`studio_origin`、`narration_asset`、`asset_manifest`），复制体读的是复制体自己的 `fixtures/d1-30s`。
- 原根清单覆盖三处：classic 示例的 `var/`、classic 账本、本仓库的 `fixtures/d1-30s`。本轮窗口内 before/after 相同（§2 哈希相同）。

## 6. 无需用户凭据、无需联网付费

- 记录的比较**已经结算**：重放不调用 provider（`src/host/m5/comparison-replay-service.ts` 头注：never calls a provider, never spends money）。
- 准备脚本写 `<prep>/bin/claude`：它 `exec` 的是**复制体自己的** `tests/fixtures/fake-runner.mjs`——仓库自带的本地确定性夹具（不联网、不读凭据、输出 `total_cost_usd: 0.0123`）。classic 示例当年用的是同一个夹具（它的 `bin/claude` 就是这个垫片）。
- 驱动把它放在 `PATH` 首位，并把它连同 `credentials_used:"none"`、`network_paid_calls:"none"` 写进 `resource-ledger.json`。
- 本轮是 PLAN 模式，**没有 spawn 任何子进程**，没有起 Host，没有开端口。

## 7. 断点清单（真实的、不可移植或未决的地方）

**7.1 原 classic 示例在本轮窗口内被并发改写。** 第一次隔离 diff 显示原根变了（新文件 `var/derived/proxy/3cde58db….mp4`，账本 `12d9002d…` → `d070cb9d…`）。逐字节归因：**并发跑的 classic round E**（`/tmp/nl011-v2run.iwXHIy/evidence/round-e/`）——它的 `db.before.sha256` 就是 `12d9002d…`、`db.after.sha256` 就是 `d070cb9d…`，新代理文件也出现在它的 `materialize-run.json` 与 `original-roots.after.txt` 里。round E 的 Host（pid 352844，端口 39417）在我这轮窗口内启动并已退出。**结论：那些写入不是本轮写的；本轮最后重跑的隔离窗口是干净的。** 但同一 classic 示例上存在并发写者这件事必须记着。

**7.2 v2 runtime 给的是空目录，重放的映射证明需要源工程描述符。** `src/host/agent-driven/start-runtime.ts:45` 组 Host 时传 `new ProjectCatalog(new Map())`；而 `comparison-replay-service.ts:178` 的映射证明要 `catalog.readDescriptor(source.project_id)` 拿到源工程镜头表，空目录必然 422。驱动因此用**默认** `ProjectCatalog()`（`d1-30s → fixtures/d1-30s/narralens.project.json`）。这是**组合差异**，不是本轮的事实：真 v2 runtime 上这个映射证明不可达。要么产品侧给 v2 runtime 一个能读到迁移源工程的目录，要么这条受控验收保持在 Host 内测试进程里。

**7.3 物化依赖另一 lane 尚未提交的修复。** 源比较的 `total_cost_usd = 0.0123` 是小数，`canonicalJson` 只收整数，所以比较身份必须由 `src/host/materialize/comparison-identity.ts` 单独算。该文件是**别的 lane 的未跟踪文件**（`git status` 里没有它），`materialize-service.ts` 也在改。本轮复制体带的是**同样的字节**：`comparison-identity.ts` = `87e277d1…`、`materialize-service.ts` = `2f1090fc…`，与产品工作树、与 round E 打到 isolated tree 的字节三方一致。**若那票未落地，本轮驱动的物化腿会被拒绝**——这是依赖，不是本轮的发现。

**7.4 共享账本里已经躺着历史作业。** 复制进来的账本已有 7 条作业（`proposal_comparison` 成功 1、`materialize` 失败 5、`materialize` 成功 1）与 3 行 `materialization`（2 行 `stale`、1 行 `ready_for_adoption`），它们来自 classic 各轮，不属于本轮。驱动的 `jobs-before/jobs-after` 就是为了让这一点可查。

**7.5 `v2_user_materialize_entry = NOT_RUN`。** 创作者侧的真实物化入口本轮没有、也不该由本轮造出来；按裁决，产品工作台提交、迁移授权与浏览器体验仍需实际装配与运行后签。

**7.6 经典物化的小数修复是另一票。** 本轮没有改它的产品字节，只把它带进隔离体并在 §7.3 记下依赖。

**7.7 资源紧张。** `/` 已用 97%（剩 15 G）；隔离根 44 MB，其中复制体约 18 MB 材料 + 源码。媒体渲染类跑动仍需 MAIN 资源预约。

## 8. 本轮实际执行的命令与退出码

| 命令 | 退出码 | 说明 |
| --- | --- | --- |
| `npx tsc -p tsconfig.nlc-tmp.json` | `0` | 只含本轮两个脚本的定点 typecheck（临时 tsconfig，交付前已删） |
| `npx tsc --noEmit -p tsconfig.json` | `0` | 全仓 typecheck，零诊断 |
| `NL011_PREP_ROOT=… prepare` | `0` | 造隔离根、冻结输入单、写 before 清单 |
| `NL011_PREP_ROOT=… node --import tsx …-driver.ts`（PLAN） | `0` | 只打印计划；`NL011_ACCEPTANCE_EXECUTE` 未设，未启动任何东西 |
| `NL011_PREP_ROOT=… NL011_KEEP_PREP=1 cleanup` | `0` | 写 after 清单并比对：原根未变 |

准备脚本的一次中间失败也是真实记录：第一次 `prepare` 退出 `1`，报 `NO_SOURCE_COMPARISON_AT_THE_MIGRATION_BASELINE`——原因是从 `var/proposal-comparisons/` 找源比较（那里只有重放产物）。改为从账本的已结算回执读之后通过（§4）。

## 9. NOT_RUN 清单

- `EXECUTE` 轮：四个 producer 的真实跑 —— **NOT_RUN**（本票明令不启动媒体/浏览器/受控中断/真实竞争）。
- 经典 replay / 物化两条写路径的 `403` 负控实跑 —— **NOT_RUN**（源码事实已核，`src/host/server.ts:998`；实跑在 EXECUTE 轮内）。
- 物化腿真正落一行 `materialization` —— **NOT_RUN**。
- 两条及以上工程同时在同一个 `host_media_budget` 下取得 4 类持久输入、`attempt=0`、真实领取、峰值 1 —— **NOT_RUN**（裁决要求的验收形状，本轮只把驱动写好）。
- 浏览器工作台提交与迁移授权 —— **NOT_RUN**（§7.5）。
- 独立外审 —— 未做。本回执是实施者自述，不是验收签字。

## 10. 本轮资源与清理口

- 隔离根：`/tmp/nl011-v2host.accept`（44 MB）。驱动端口 39419（classic round E 用过 39417，已退出）。
- 清理：`NL011_PREP_ROOT=/tmp/nl011-v2host.accept npx tsx docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts cleanup` —— 它先写 after 清单并比对原根，再删除隔离根；加 `NL011_KEEP_PREP=1` 则保留（本轮保留，供复核）。
- 驱动自身的资源账：`evidence/v2-materialize/resource-ledger.json`（端口、pid、账本路径、runner 垫片、`stopped:true`），驱动结束时一定写，`finally` 里关 Host。
- 本轮没有起进程、没有占用端口、没有留下后台任务。

## 11. 复算方式

定点 typecheck 用的临时 tsconfig（交付时已从仓库删掉，MAIN 复算时照此重建）：

```json
{ "extends": "./tsconfig.json",
  "compilerOptions": { "noEmit": true, "types": ["node"] },
  "include": [
    "docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts",
    "docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts"
  ] }
```

（`docs/` 不在根 `tsconfig.json` 的 include 里，所以本轮脚本要靠这个定点配置单独 typecheck。）

```sh
# 造隔离根
NL011_PREP_ROOT=/tmp/nl011-v2host.accept npx tsx docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts prepare
# 看计划（不启动任何东西）
cd /tmp/nl011-v2host.accept/repo && NL011_PREP_ROOT=/tmp/nl011-v2host.accept \
  node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts
# 真正跑（本轮未授权）
cd /tmp/nl011-v2host.accept/repo && NL011_PREP_ROOT=/tmp/nl011-v2host.accept NL011_ACCEPTANCE_EXECUTE=1 \
  node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts
# 回收并核对原根
NL011_PREP_ROOT=/tmp/nl011-v2host.accept npx tsx docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts cleanup
```
