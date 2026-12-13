# NL-011 真实 v2 隔离联验 · 比较重放轮（comparison replay）实跑回执

- 票：`task_25b113b6a9e8` / dispatch `ctx_e3e6e1f0f4c5` / terminal `term_3c0639971714eb6067d5f88255f0b24a`
- 轮次：2026-12-09（上一轮为 `task_e8d4e4106e9b`，回执 `NL011_V2_ISOLATED_RUN_RECEIPT.md`）
- 仓库 HEAD：`fe665c32c491d2acc526fa4f05d334e58e436841`（工作树为用户 dirty 状态，本轮**未改任何产品代码**）
- 隔离根：`/tmp/nl011-v2run.iwXHIy`（沿用上一轮的隔离根与**同一份盘上账本** `runtime/host.sqlite`）
- 性质：实施者实跑回执，**不自签独审、不自签阶段 PASS**

---

## 0. 一句话结论

MAIN 裁定的那条路**在生产代码上已经存在，本轮真跑通了**：既有的
`POST /api/migration/v1/projects/:target/comparisons/replay`（`src/host/server.ts:944-945` → `#replayComparison` → `src/host/m5/comparison-replay-service.ts`）
在本轮可控经典隔离 Host / 同盘账本上，用**已结算的源比较**与**已激活 target**、**正常鉴权**实跑 5 次 POST：
**2 次 200（其中第二次是幂等重放）、3 次按设计被拒**（409 × 2）。
据此证明了真实迁移/plan 源版本、目标 revision、真实 shot→clip 映射、目标所属 comparison/lineage 与幂等不变；
materialize 所需的 17 项前置**全部可由可证当前事实构造**并通过冻结合同的离线校验（**未发送**）；
真实 v2 Host 在**任何可信凭据下都到不了这条写路径**（403，设计如此），闭环差异已如实记录。

同时更正上一轮 §2 的误判：**"对迁移后的 target 新建一次 provider 比较"确实不成立，但"把已结算的源比较重放到 target"成立**，而且是既有生产路径。

---

## 1. 本轮实际执行的命令（全部在隔离根内，附实际退出码）

| # | 命令 | 结果 |
|---|---|---|
| 1 | `sh scripts/c02-guard.sh before` | 0（4835 / 1261 / 12 行清单） |
| 2 | `sh scripts/c03-start-classic.sh`（`node --import tsx src/host/start.ts`，`NARRALENS_DB_PATH=$PREP/runtime/host.sqlite`，端口 39417） | 0，日志 `Narralens listening on http://127.0.0.1:39417` |
| 3 | `node scripts/c04-session-and-facts.mjs`（`GET /api/session` 带 Origin 取 bearer，再读迁移报告/target 历史/源比较/源工程/target engine） | 0（session 200；迁移报告 200；target 历史 200；源比较 200；源工程 200；**target engine 404**） |
| 4 | `node scripts/c05-replay.mjs`（5 次真实 POST 重放） | 0（r1 200 / r2 200 replayed=true / r3 409 / r4 409 / r5 200） |
| 5 | `node scripts/c06-readback-and-ledger.mjs`（读回比较 + 只读账本快照） | 0 |
| 6 | `node --import tsx scripts/c07-materialize-preconditions.mjs`（构造并**离线**校验 materialize 载荷） | 0（17 项 PASS，合同校验 ok） |
| 7 | `bash scripts/start-v2-runtime.sh`（`tools/start-agent-runtime.sh start --root $PREP/runtime-v2 --port 39418`） | 0，`{"event":"host.listening",...,"origin":"http://127.0.0.1:39418","health":"degraded"}` |
| 8 | `node scripts/c08-v2-check.mjs` / `c09-v2-session-headers.mjs` / `c10-v2-check2.mjs`（v2 探针） | 0（见 §7） |
| 9 | `kill -TERM <classic pid>` → `classic stopped`；`./tools/start-agent-runtime.sh stop --root $PREP/runtime-v2` → `{"event":"host.stopped"}` | 0；`ss -ltn` 复核 39417/39418 **无监听**，`ps` 无残留 Host 进程 |
| 10 | `sh scripts/c02-guard.sh after` + 三份 diff | 0（见 §8） |
| 11 | `node scripts/c11-final-ledger.mjs`（只读账本终态快照） | 0 |

全部宿主端口都是本轮自己的 loopback（39417 经典、39418 v2），没有占用任何既有端口；两个 Host 跑完都已停干净。

---

## 2. 复用到的生产面（**未改一行产品代码**）

| 复用的东西 | 位置 | 性质 |
|---|---|---|
| 比较重放服务 | `src/host/m5/comparison-replay-service.ts`（`ComparisonReplayService.replay`） | 既有生产实现 |
| 既有路由 | `src/host/server.ts:944-945` → `#replayComparison`（`:1393`） | 既有生产路由，**未新增路由** |
| 请求合同 | `src/contracts/validator.ts:492` `validateComparisonReplayRequest` + `contracts/comparison-replay-request.schema.json` | 既有冻结合同 |
| 账本与解析 | `ProjectResolver`（`src/host/projects/project-resolver.ts`）、`RevisionStore`、`OperationIdempotencyStore`、`ProposalComparisonAdapter` | 既有生产件 |
| 素材/目标事实 | `AssetInventoryPort`（读 `migrated_asset` 账本并**重新哈希目标字节**） | 既有生产件 |

**没有做**（MAIN 裁定的三条禁区，全部守住）：没改 `ProjectCatalog`（`src/host/projects/project-catalog.ts:25` 的注册表仍只有 `d1-30s`，未加 `registerProject` 实现）；没有授权远端 provider（本轮重放**根本没有调用 provider**，见 §5.4）；没有新增任何比较路由。

---

## 3. 更正上一轮 §2 的误判（票面要求）

上一轮 §2 写的是：

> "迁移后的 target 对经典工程路由是 404（`GET /api/projects/<target>`、`…/engine`、`…/assets`、`POST …/proposals` 全 404），因为 ProjectCatalog 注册表只有 d1-30s 且 registerProject 是空实现；只有 `GET /api/migration/v1/projects/<target>/history` 能读到它 ⇒ '先迁移再对 target 做提案比较'在经典面上不成立，真实比较的唯一合法主体是源工程 d1-30s。"

**更正**：上面这句把两件不同的事混成了一件，误判点在"新建比较"和"重放比较"没有分开。

1. 404 的只是**经 `ProjectCatalog` 解析的经典工程路由**（`server.ts:952-959`）。这一点本轮复验仍然成立：`GET /api/migration/v1/projects/<target>/engine` 依旧 **404**（证据 `target-engine.json`），`GET /api/projects/<target>` 依旧 404。
2. **迁移后的 target 有自己的合法比较入口**，而且是既有生产路径：`POST /api/migration/v1/projects/<target>/comparisons/replay` 走的是 `ProjectResolver`（不是 `ProjectCatalog`），本轮对**已激活 target** 真实 POST 得到 **200**，并产出了**归属于 target** 的新比较。
3. 因此正确的表述是：
   - **"对已迁移 target 新建一次 provider 比较"不成立** —— 经典路由认不了 target，而 A-mode 注册表里没有比较路由（`contracts/agent-driven-a.registry.json` 中 `replay` 出现 **0** 次），生产上不存在"对 target 发起新的模型调用"这条路；
   - **"把已结算的源比较重放到 target"成立** —— 这正是 `ComparisonReplayService` 的职责，而且它**不调用模型、不花钱、不改源/修订/快照/账本**。
4. 上一轮因此把"唯一合法主体是源工程"写成了对 target 全面的否定；实际只否定了"新建"，没有否定"重放"。上一轮 §2 末尾请求 Codex/MAIN "裁一个设计决定（经典路由认不了 target）"的那条**不需要再裁**：设计决定已经在代码里，且本轮实跑证明它是可用的。

---

## 4. 实跑明细：5 次真实 POST（正常鉴权 = 经典会话 bearer + Origin）

请求体合同：`{format:"narralens.comparison-replay-request@1.0", source_comparison_id, base_revision, idempotency_key}`；
URL：`/api/migration/v1/projects/of_d1-30s_4179b536/comparisons/replay`。

| 探针 | base_revision | idempotency_key | HTTP | 关键结果 | 新增比较文件 |
|---|---|---|---|---|---|
| r1 | 2（= plan.source_revision） | `…-source-baseline-1` | **200** | 新建 target 所属比较 `comparison_5acc1a25_cc8c_41eb_85e4_e2519dc8433b`，`replayed=false` | 1（`comparison_5acc1a25….json`） |
| r2 | 2 | 同 r1 的 key | **200** | `replayed=true`，**comparison_id / comparison / lineage 与 r1 逐字节相同**，**零新增文件** | **0** |
| r3 | 2 | 同 r1 的 key，但换了 source_comparison_id | **409** `IDEMPOTENCY_KEY_CONFLICT`（`operation_kind: comparison.replay`） | 幂等键绑定请求摘要：同键不同请求被拒 | 0 |
| r4 | 99（既非 plan.source_revision 也非 target revision） | 新键 | **409** `REVISION_CONFLICT`（中文原文："该提案早于迁移基线，M5 不会重新调用模型；请选择与迁移基线匹配的已录制提案"，details `{migration_source_revision:2, target_revision:1, comparison_base_revision:2}`） | 基线门是真的 | 0 |
| r5 | 1（= target 当前 revision） | 新键 | **200** | 第二个 target 所属比较 `comparison_c65f8649_35f5_49ce_a12b_8530c905cb78`；映射与 lineage 与 r1 完全相同 | 1 |

r3 先于 r5 跑，证明"同键 ⇒ 同一结果"的读回不是缓存巧合，而是 `OperationIdempotencyStore` 真的记住了请求摘要。

---

## 5. 票面要求证明的五项事实

### 5.1 真实迁移 / plan 源版本

- 迁移：`mig_97c8152eb5304476a4d8d8a11e13e645`（源 `d1-30s` → target `of_d1-30s_4179b536`，`state=reported`，`complete=true`）。
- **plan.source_revision = 2**（`GET /api/migration/v1/migrations/<id>` 的 `plan` 字段，账本 `migration.plan_json` 同值）。
- 源比较 `comparison_0fcb7207_d850_48af_9573_74f17bb62be1` 的 `base_revision = 2`。
- 服务里的冻结规则是 `source.base_revision !== plan.source_revision ⇒ 409`（`comparison-replay-service.ts` 的基线段）。本轮 r1 用 **plan.source_revision(2)** 通过 ⇒ **该比较确实是相对迁移基线录制的**；r4 用 99 被 409 挡住，并回出 `migration_source_revision: 2 / comparison_base_revision: 2` ⇒ 这道门是**真的**，不是空转。
- 源工程当前 revision 也是 2（`GET /api/projects/d1-30s` → `revision: 2`，`frame_rate 30`、`frame_count 900`）。

### 5.2 目标 revision

- 账本 `project_state`：`of_d1-30s_4179b536` → `revision = 1`、`control_revision = 0`、`source_digest = fd42d3608f47df9781aa7690151fb314cdb6b398c5ea4f19a6c438fe539be24f`。
- `active_commit.revision = 1`；`GET /api/migration/v1/projects/<target>/history` → `entries[0].revision = 1`、`snapshot_id = 1450bea0…`、`transaction_id = mig_97c8152e…`。
- 重放产出的比较 **`base_revision = 1`**，即**绑定到目标自己的修订**（服务注释写明：留着录制时的基线会让它无法在目标上授权任何事）。
- 三处独立来源（replay 响应 / 账本 `project_state` / 账本 `active_commit` + history 路由）**同值 = 1**。

### 5.3 真实 shot→clip 映射

- 源比较的 selection 是 `shot-001 / [0, 300)`（源描述符 `fixtures/d1-30s/narralens.project.json` 里 shot-001 正是 `[0,300)`）。
- 目标侧的映射是**证出来的**，不是字符串规则：服务用**迁移器自己的 `clipIdFor`**（`src/host/projects/openfilm-migrator.ts:67`，本例是恒等）去**当前目标投影**里找**恰好一条** clip，再要求 selection 落在**投影真实帧长**内。
- 可观测结果：r1 返回的 `comparison.selection.shot_id = "shot-001"`、`start_frame=0`、`end_frame_exclusive=300` —— 即**目标里的 clip id**（不是源 shot id 的另一种写法）。
- 目标自己的源树也印证同一条 clip：`repo/var/migrations/mig_97c8152e…/film.html` 里 `<iframe id="shot-001" src="scenes/shot-001.html#t=0,10">`（另有 shot-002 `at="10"`、shot-003 `at="20"`，共 30s / 900 帧，与 `migration.target_total_frames = 900` 一致）。
- **一个必须写清的细节**：`MigrationReportV1.target_clips` 在本轮是 **`[]`（空）**。也就是说这次映射**不是**从 report 的 `target_clips` 拿的（那是个非持久化附加位），而是走了投影实读路径——这正是服务注释里写明的那条区分。

### 5.4 目标所属 comparison / lineage

r1 响应里的 lineage（原样）：

```json
{"source_comparison_id":"comparison_0fcb7207_d850_48af_9573_74f17bb62be1",
 "source_project_id":"d1-30s",
 "migration_id":"mig_97c8152eb5304476a4d8d8a11e13e645",
 "source_sha256":"af90a60117c6074b65b650d8332445bd902bb838e6f0824566431c9caaa1b33b"}
```

- `source_sha256` = `migration.source_sha256_before`，与迁移报告的 `source_before_sha256` / `source_after_sha256`（两者相等，af90a601…）一致 ⇒ lineage 指的是**这次迁移真正复制的那份源**。
- 新比较的归属事实：`project_id = of_d1-30s_4179b536`（属 target，不是源）、`base_revision = 1`（目标修订）、`comparison_id` 是新 id；`generation_audit` 与 `intent_sha256` **原样继承录制**（`stdout_sha256 = 44cd8e30…`、`intent_sha256 = e73be51b…`），三个 `proposal_id` 也原样继承 ⇒ 这是"重放"，不是"新调用"。
- **诚实标注（沿用上一轮）**：这份审计里的 `model_names=["fake-model"]`、`total_cost_usd=0.0123`、`service_tier="test"` 是上一轮**确定性夹具写死的常量，不是测量值**；本轮证明的是 Host 链路与归属语义，**不是**模型文笔。
- 落盘事实：比较的**权威文件**在隔离树内 `repo/var/proposal-comparisons/comparison_5acc1a25….json`，其**字节与响应的 `comparison` 完全相同**（`sha256 6c42fa75ac74400007b5d8f87b127e02a9c1785fa7659d590e2c10b7954a21b1`），且文件里的 `comparison_id` 与响应一致。
- **一处不对称，要如实记**：用经典路由 `GET /api/proposal-comparisons/<新 id>` 读回**得到 404 "Project not found"** —— 因为那条路由要 `writes.projectState(comparison.project_id)`，而经典写入面只认 `ProjectCatalog` 的工程、认不了迁移出来的 target。**所以 target 所属比较的可证来源是「重放响应 + 与它逐字节相同的落盘文件」，不是那条经典读路由**（M5 面板读它走的是 Studio/Gateway 的 studio 面，见 §7）。

### 5.5 幂等不变

- r1 → r2 同键：`comparison_id` 相同、`comparison` **逐字节相同**、`lineage` 相同，只有 `replayed` 由 `false` 变 `true`；**新增文件 0 个**。
- 账本侧：`operation_idempotency` 现有 **2 行**（两个键各一行，`operation_kind = comparison.replay`，各带请求摘要 `2fb1c6df…` / `7dd8b375…`）；**`job` 仍是 1 行**（上一轮那条已结算的源比较作业），**`materialization` 0 行** ⇒ 重放**不建作业、不建物化行**，也不触发 provider。
- r3 证明键绑定请求摘要；r5 用另一个键 → 一份**新的**比较（新的 `comparison_id`、新的落盘文件），说明**幂等单位是键**，而不是"target 只能有一份比较"。

---

## 6. materialize 请求所需前置：**构造 + 离线校验，未发送**

票面要求核"proposal ID、目标 revision/source/control、ledger asset、segment binding 来自可证当前事实"。做法：把每个字段的**来源**与**交叉验证**列出来，再用**仓库自己的冻结合同校验器**离线校验整份请求体（`validateMaterializeRequest`）。**全程没有发出 materialize**（无 HTTP 调用、无作业行、无物化行——§8 终态快照可证）。

would-be URL：
`POST /api/migration/v1/projects/of_d1-30s_4179b536/proposals/proposal_0fcb7207_d850_48af_9573_74f17bb62be1_1/materialize`

请求体（`docs/…/NL011_V2_REPLAY_ROUND_RECEIPT.md` 同目录证据 `materialize-preconditions.json`）：

```json
{"format":"narralens.materialize-request@1.0",
 "comparison_id":"comparison_5acc1a25_cc8c_41eb_85e4_e2519dc8433b",
 "base_revision":1,
 "expected_source_digest":"fd42d3608f47df9781aa7690151fb314cdb6b398c5ea4f19a6c438fe539be24f",
 "control_revision":0,
 "profile":{"profile_id":"wave2-proxy-720p30-v1"},
 "segment_bindings":[{"segment_id":"segment_1_1","asset_id":"asset_visual_baseline",
                      "source_start_frame":0,"source_end_frame_exclusive":300}],
 "idempotency_key":"nl011-round-c-materialize-precondition-only-8"}
```

17 项核对（全部 PASS，见 `materialize-preconditions.json` 的 `checks[]`）：

| 事实 | 值 | 来源 / 交叉验证 |
|---|---|---|
| comparison_id | `comparison_5acc1a25_…` | r1 响应 + 与其逐字节相同的落盘文件 |
| 比较归属目标 | `of_d1-30s_4179b536` | 重放响应 `comparison.project_id` |
| 比较基线 == 请求基线 | 1 == 1 | 重放响应 / 账本 `project_state.revision` |
| 目标 revision（账本） | 1 | 账本 `project_state.revision` |
| 目标 revision（提交指针 + history） | 1 | 账本 `active_commit.revision` 与 `GET …/history`（三处同值） |
| expected_source_digest | fd42d360… | 账本 `project_state.source_digest` == 迁移报告 `target_source_digest` |
| control_revision | 0 | 账本 `project_state.control_revision`（`RevisionStore.controlRevision` 读的就是这一列） |
| proposal_id | `proposal_0fcb7207_…_1` | 重放响应 `comparison.proposals[]`（重放继承原 id） |
| segment_id | `segment_1_1` | 重放响应 `comparison.proposals[].segments[]`（该提案正好 1 段） |
| ledger asset | `asset_visual_baseline` | 账本 `migrated_asset`（project_id=target、migration_id=mig_97c8152e…） |
| 资产字节仍合账本声明 | 38cc9e8b… | 重算 `repo/var/migrations/mig_97c8152e…/assets/visual-10s.mp4` 的 sha256 |
| 资产可用 | license `cleared`、commercial_use `true` | 账本 `migrated_asset.license_json` + 重算字节（`AssetInventoryPort` 的两类阻塞理由都不成立） |
| 绑定跨度 ≥ 段时长 | 300 ≥ 300 | 重放响应 `segment.duration_frames` |
| 绑定跨度 ≤ 资产时长 | 300 ≤ 300 | 账本 `migrated_asset.duration_frames` |
| 绑定正好覆盖选区 | 300 == 300 | 重放响应 `comparison.selection`（[0,300)） |
| 目标 clip | `shot-001` | 目标 `film.html` 的 `<iframe id="shot-001">` + 迁移器 `clipIdFor` |
| 合同校验 | ok | 仓库 `validateMaterializeRequest`（离线，未发送） |

上表前 16 行与 `binding-service.ts` 的实际闸门一一对应（比较归属、比较基线、提案存在、绑定一对一、资产已登记且可用、跨度非空且不超资产、跨度不短于段时长、绑定总长正好等于选区），末行是冻结合同校验——**说明这份请求体在当前事实上是"能被接受"的那一份**；但**是否接受只能由真实调用回答，而票面禁止调用**，故此处只到"前置可证 + 合同通过"为止。

---

## 7. 单独核：真实 v2 Host 能否用现有可信会话到达同一生产路径

对象：本轮隔离根里的**真实 v2 托管运行时**（`tools/start-agent-runtime.sh start --root $PREP/runtime-v2 --port 39418`，即 `src/host/agent-driven/start-runtime.ts` 组合的 `NarralensHost`）。
**没有**去启动机器上那个生产 v2 Host（`/home/administrator/.local/state/nl010-live-…/runtime/connection.json` 指向 53375，**当前无人监听**）——启动它就等于在生产账本上开一个写权威，票面禁止；也**没有**让 v2 运行时共用经典 Host 的账本（它有**自己的** `runtime-v2/host.sqlite`）。

可信会话：先 `POST /api/workbench/session/open`（用 workbench-operator bearer）→ `POST /api/workbench/session/exchange` → 拿到真实会话（`set-cookie: narralens_a_…`，`csrf` 43 字符，`session_ref session_45aa3240…`）。

探针结果（全部实跑，见 `v2-check-2.json`）：

| 探针 | 凭据 | HTTP | 结果 |
|---|---|---|---|
| `GET /api/agent/v1/instance` | workbench 会话 | **200** | v2 面活着（`contract_version cp-a0-r4+research-intake-v1`） |
| `POST …/comparisons/replay` | 仅连接 bearer | **403** | `ORIGIN_REJECTED` / "Use the controlled project command path" |
| `POST …/comparisons/replay` | workbench 会话（cookie+CSRF） | **403** | 同上 |
| `POST …/comparisons/replay` | bearer + 会话 | **403** | 同上 |
| `GET …/comparisons/replay` | workbench 会话 | **404** | "Route not found"（越过会话门后，这条路径**只有 POST**） |
| `GET …/history` | workbench 会话 | **404** | "Project not found" —— v2 自己的账本里**没有**这个迁移 target |
| `GET …/history` | 仅连接 bearer | **403** | "Use the trusted workbench session"（v2 的读要可信会话） |

**闭环差异（三条，全部是设计而非故障）**

1. **写路径在 v2 上被方法门挡死**：`server.ts:998` 的 `#authenticate` 在 `agentApplication` 存在时，对一切非 GET/HEAD 直接 `403 "Use the controlled project command path"`，而且**在认证之前**⇒ **换成任何凭据都到不了这条路由**。本轮三种凭据变体各测一次，三次都是同一个 403。
2. **面板那条路（Studio/Gateway → studio 服务）同样被挡**：`server.ts:1437` 的白名单是 `["workbench","inventory","materialization.read","history.read"]`，**不含 `comparison.replay`** ⇒ M5 面板的 "comparison.replay" 操作在 v2 Host 上必然 403。**这一条是代码级事实，本轮未执行**（要真正执行必须把 OpenFilm Studio 拉起来，超出票面"不起渲染/浏览器"的边界）。
3. **A-mode 注册表里没有比较路由**：`contracts/agent-driven-a.registry.json` 中 `replay` 出现 **0** 次 ⇒ v2 的受控命令面里根本没有这条路由。

**因此"同一生产路径"的归属是清楚的**：比较重放这条生产路径**只存在于经典 Host**（`agentApplication` 缺席时），这也正是 §5 那些重放跑得通的原因。v2 Host 与它是**两条面、两份账本**，本轮没有让它们共用。

---

## 8. 包含性、原根守卫与终态

**守卫（前后两份清单，同一工具、同一格式）**

| 清单 | before | after | 结论 |
|---|---|---|---|
| 原根 `/home/administrator/.local/state/{nl010-live-…,narralens-v1-personal-film-001}` | 4835 行 | 4835 行 | **内容 0 变化**：只有两个 sqlite 共享内存文件 `host.sqlite-shm` 的 **mtime** 变了（sha256 前后相同 `fd4c9fda…`），主库 `host.sqlite`（自 12-07）与 `host.sqlite-wal`（0 字节）**未被触碰**。本轮**没有**打开过这两个库（本轮只打开 `$PREP/runtime/host.sqlite` 与 `$PREP/runtime-v2/host.sqlite`）；这两个 shm 的 mtime 来自本机上**并行的其它 lane**（同一时间窗里 `repo/var/` 出现了 `nl010-entry-probe-*.mjs`、`nl010-worker-done-body.txt` 等他 lane 产物）。 |
| 仓库 `var/` 树 | 1261 行 | 1269 行 | 增多的 8 行全是**别的 lane 的文件**（`nl010-entry-probe-*.{mjs,out.txt}`、`nl010-worker-done-body.txt`）；**本轮一行都没写**（本轮的写全在 `$PREP/repo/var/` 内） |
| `fixtures/d1-30s` | 12 行 | 12 行 | **逐字节相同**（sha256 `c04c1f38…` 前后一致） |

另：`/tmp/nl011-v2prep.DrBMC3x4/evidence/original-roots.before.txt`（上一轮的原始基线，4833 行，用 `stat` 格式）与本轮 before（4835 行，node 格式）**格式不同不可直接 diff**；按 path+size+sha 三列比对：**只有 2 行新增、0 行内容变化**。

**本轮在隔离根内的全部写**（就这些，全部在 `$PREP` 内）：

- `repo/var/proposal-comparisons/comparison_5acc1a25_cc8c_41eb_85e4_e2519dc8433b.json`（sha256 `6c42fa75ac74400007b5d8f87b127e02a9c1785fa7659d590e2c10b7954a21b1`）
- `repo/var/proposal-comparisons/comparison_c65f8649_35f5_49ce_a12b_8530c905cb78.json`（sha256 `1e79f2d79e7c24be3afa54fcdc8d452d1181f91975ed1290b4fcd19ee3c9bd27`）
- `runtime/host.sqlite` 的 `operation_idempotency` 2 行
- 本轮证据目录 `evidence/round-c/`（含请求/响应原件、清单、diff）

**终态账本（只读快照 `ledger-final.json`）**：非空表 `migration 1 / migration_step 8 / project_state 2 / active_commit 1 / snapshot 1 / engine_binding 2 / migrated_asset 2 / job 1 / job_event 3 / operation_idempotency 2`；**`materialization` = 0 行**、**`job` = 1 行且仍是上一轮那条源比较作业** ⇒ **没有 materialize、没有渲染、没有新 provider 调用**。两个 Host 都已停止（39417/39418 无监听、无残留进程）。

---

## 9. NOT_RUN（按票面禁止或前置未满足）

| 项 | 原因 |
|---|---|
| materialize 请求 | 票面明令"暂不发 materialize" ⇒ 只构造 + 离线校验，**未发** |
| 任何渲染 / FFmpeg / 浏览器 | 票面明令禁止 |
| 对真实 LLM provider 的比较 | 前置是"授权远端付费绑定"；本轮重放**不需要 provider**（继承录制审计），故此腿仍 NOT_RUN |
| Studio/Gateway 面上的 `comparison.replay` 执行 | 需要拉起 OpenFilm Studio（超出票面边界）⇒ 只给代码级事实（§7 第 2 条） |
| 目标所属比较经经典 `GET /api/proposal-comparisons/<id>` 读回 | 已实跑并**被设计拒**（404，见 §5.4），不是 NOT_RUN |
| 生产 v2 Host 的实跑探针 | 启动它等于在生产账本上开写权威 ⇒ 按票面禁止；改为核"它当前无人监听"这一事实 |
| 四路竞争 / 受控中断 / 79 秒重渲 | 票面禁止（上一轮同样 NOT_RUN） |
| 独立外审 / 阶段 PASS | 本票是实施者回执，**不自签** |

---

## 10. 产物与 SHA256

隔离根：`/tmp/nl011-v2run.iwXHIy`（`evidence/round-c/` 为本轮证据）

| 文件 | sha256 |
|---|---|
| evidence/round-c/replay-r1-source-baseline.json | 75117d4ccfe5ec453b99cc99c7283610469ed4980e0d29cc0cc755a3a49cb612 |
| evidence/round-c/replay-r2-same-key-again.json | 061c881b5d70950c0a428c83b7e6106337ab416a7964832135a782f418bca7c0 |
| evidence/round-c/replay-r3-same-key-other-request.json | 44b966aa1343b222dcaf3ccddc208c1e41c74ebda47171c5c18aab4089eea50f |
| evidence/round-c/replay-r4-wrong-baseline.json | 99cde138a666b11900f79e0f3ea4e9bbe5c10e622364cd8101fe7e11ffb70b80 |
| evidence/round-c/replay-r5-target-baseline.json | 72c642fc4afbb5404d892597910c3a4516cd4a5deda129acc3f6b0eba5a8612a |
| evidence/round-c/materialize-preconditions.json | edcdfefa77c3befc0d3f9e81117fea448d554c3c42084a3b5842955db3dfe361 |
| evidence/round-c/ledger-final.json | 76b68fecc9b36ea64011bca5304c2548d1eb4f7d2cd0330004828ff41771cb3c |
| evidence/round-c/v2-check-2.json | e48acff08a9ffd8c2c5c9a80599b50699de441945fb2aae0a5039e282b27789b |
| evidence/round-c/migration-report.json | debad72e7bdfd9031c989ceeca72536e414fd3f8162d120c4431356553df63a2 |
| repo/var/proposal-comparisons/comparison_5acc1a25….json | 6c42fa75ac74400007b5d8f87b127e02a9c1785fa7659d590e2c10b7954a21b1 |
| repo/var/proposal-comparisons/comparison_c65f8649_….json | 1e79f2d79e7c24be3afa54fcdc8d452d1181f91975ed1290b4fcd19ee3c9bd27 |

本轮脚本（连同上一轮的，复制到 lane 目录以便复现）：`docs/execution/nl-011-queue-recovery/nl011-replay-*.{mjs,sh}`。

---

## 11. 遗留与提醒（交给下一棒）

1. **"重放"不等于"新比较"，也不等于"新的授权"**：重放产出的比较绑定目标修订（1），proposal id 与录制**共用**（`proposal_0fcb7207_…_1`），所以同一组 proposal id 在源比较与目标比较里同时存在。若将来要在界面上按 proposal id 唯一定位，需要额外区分（例如按 comparison_id 定位）。
2. **target 所属比较在经典读路由上读不到**（404），它的可证来源只有"重放响应 + 逐字节相同的落盘文件"。任何要读 target 比较的客户端都得走 target 解析面，不能走 `ProjectCatalog` 面。
3. **materialize 的最后一格仍未点**：请求体已可证且合同通过，但"接受与否"只有真实调用能回答；本票按令未发。
4. **v2 Host 上没有这条路径**：若产品要让 A-mode 面板对迁移 target 做比较重放，需要 MAIN 另裁（扩写 studio 白名单 / 在 A-mode 注册表里加受控命令），**不是**本轮能顺手改的产品代码。
5. **本机生产 v2 Host（53375）当前未运行**；本轮没有启动它，也没有让它与隔离经典 Host 共用账本。
6. **同机并发 lane**：本轮窗口内 `/home/administrator/.local/state/…` 与仓库 `var/` 有其它 lane 的活动痕迹（两个 `host.sqlite-shm` 的 mtime、他 lane 的 probe 文件）。判断"谁动了共享根"时要先看这个，别默认是本票。
