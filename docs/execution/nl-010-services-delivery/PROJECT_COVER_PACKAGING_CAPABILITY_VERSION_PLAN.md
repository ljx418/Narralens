# NL-010 封面能力的版本化方案 v1（PACKAGING_CAPABILITY_VERSION_PLAN）

状态：**DESIGN_ONLY / PREPARATION_ONLY**，`human_acceptance: false`。
本文件是独立设计核验的产出，**不是**验收结论，**没有**替任何阶段签署 PASS，也**不是**独立外审。

- 方案版本：v1（2026-12-08）
- 依据合同：`PROJECT_COVER_PRODUCTION_CONTRACT.md`（canonical，sha256 `66ced5adc1ce9e1c…`）
- 依据现状报告：`PROJECT_COVER_PRODUCTION_PATH_REPORT.md`（worker 工作树，sha256 `bdbee72f7cd3b975…`）
- 任务：`task_4ab270d4f8b4` / dispatch `ctx_b0e9a252f3a6`（只读设计任务）

---

## 0. 本次核验的现场：两个根不是同一条线

### 0.1 canonical 根

`/mnt/c/workspace/videoworkline/Narralens`，分支 `migration/m2.2-coordinator-persistence`，HEAD `5bfd7ac`。

**该检出里没有 agent-driven 源码树**：`src/host/` 下只有 `adoption/ assets/ engine/ history/ impact/ materialize/ m5/ projects/ …`，既无 `src/host/agent-driven/` 也无 `src/host/creative/`；`contracts/` 下只有 `agent-driven-a.schema.json` 与 `agent-driven-a.registry.json`，**没有** `agent-driven-a.migration.sql`。

⇒ 合同正文（`docs/execution/nl-010-services-delivery/PROJECT_COVER_PRODUCTION_CONTRACT.md`）在 canonical 可读；**但「个人/研究模板的冻结表、type guard、schema migrations、生成验证器」这四组代码事实，在 canonical 根本不存在**，只能在 worker 工作树逐行核验。本文件的全部代码引用都来自 worker 工作树，行号按该树给出，并标注该树当前 dirty（332 项未提交改动）。

### 0.2 worker 工作树（W）

`/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`，分支 `agent-driven/main-a-integration`，HEAD `fe665c3`。

现状报告 `W/docs/execution/nl-010-services-delivery/PROJECT_COVER_PRODUCTION_PATH_REPORT.md` 就在这里。其中提到的新建件 `src/host/agent-driven/cover-review-binding.ts` **在磁盘上不存在**（`src/host/agent-driven/` 目录清单里没有它）；`src/host/media/project-cover-candidate.ts` 存在（811 行，mtime 2026-12-08 22:53）。

⇒ 报告 §6.2 所述「新建 cover 评审绑定模块」目前**没有落盘**。本文件不把报告的叙述当成既成事实。

### 0.3 本次核验的边界（自报）

- 未改任何产品源码、公共注册表、冻结合同；未提交、未推送、未改 main。
- 未跑全量测试、未跑产品、未渲染、未起浏览器、未开第二个数据库连接。
- 读的都是点名的受信根（canonical 的 `docs/`、`var/narralens.sqlite`；W 的 `src/`、`contracts/`、`tools/`、`var/`；以及从收据里读到的 `~/.local/state/narralens-v1-personal-film-001/host.sqlite*`）。
- 对四个真实数据库只做**只读**查询（`mode=ro`）。

---

## 1. 结论

### 1.1 裁定建议

采用 **(b)：同一 Run 上显式、不可变的包装能力版本**（任务级冻结事实 + 一个新的受控能力登记面）。
**不采用 (a)：整个 `template_version=2` 迁移。**

### 1.2 一句话理由

封面被选中时，Run 早已创建且其模板绑定已被触发器冻结 ⇒ **封面能力在时序上不可能是模板级属性**；(a) 还要连带改写此后每一个新 Run 的身份（plan digest / scope / 浏览器校验器 / 路线执行器），与「旧 Run 不被隐式升级」「原历史内容不经封面操作悄悄改变」正面相撞。

### 1.3 必须如实记下的一处措辞冲突（不���签）

合同 ¶1 的字面是「**为封面新增能力使用受控、版本化的模板配置**」。(b) 把版本放在**包装（任务）**上，不放在模板上。因此：

- 若 MAIN 裁定「模板配置」必须字面落在 `cp_a0_template_version` ⇒ 走 §5.4 的 B-2 变体（新增登记行，版本号仍为 1），并接受 §8 的 H-2 节点返工；
- 若 MAIN 裁定「受控、版本化的配置」可以是与模板正交的**包装能力登记** ⇒ (b) 直接成立。

**这一条本 lane 不自签**，列在 §8 的 H-1。

---

## 2. 事实基础（四组，逐条带行号）

### 2.1 冻结表（`contracts/agent-driven-a.migration.sql`，sha256 `5572530b5036728e…`，与 `agent-schema.ts:10` 的 `expectedMigrationSHA` 一致）

| 行 | 事实 | 对封面的含义 |
|---|---|---|
| `:53-58` | `cp_a0_template_version`：PK `(template_id, version)`；`version INTEGER NOT NULL CHECK(version=1)`；`execution_digest` 的 CHECK 是**逐 template_id 写死的一个摘要**；`capability_id IN('clip.prepare','snapshot.render','qc.inspect','delivery.package')` 且 `capability_version='1'` | 版本号与能力版本**都是单值 CHECK**；扩一个版本 = 改 CHECK = 改冻结表 |
| `:54` | `CHECK(version=1)` | (a) 必须放宽这一条；(b) 不碰 |
| `:55` | `execution_digest` CHECK 逐 template_id 绑定 | 新模板 ⇒ 新摘要 ⇒ 再一次放宽 |
| `:56` | `capability_id` 白名单 4 项、`capability_version='1'` | 「能力版本」概念**已存在但被钉死** |
| `:59-62` | `cp_a0_template_head(draft_version, published_version)` | 「当前发布版本」指针存在；读它来做旧 Run 就是**隐式升级** |
| `:72-78` | `cp_a0_run`：`FK(template_id,template_version) → cp_a0_template_version` | Run 的模板版本必须先在表里存在 |
| `:79-83` | `cp_a0_plan_version`：`CHECK(plan_version=1)` | plan 版本与 template 版本是两个维度 |
| `:86` | `cp_a0_review_request.gate IN(…,'cover',…)` | cover 闸门在冻结表里**已允许** |
| `:65` | `cp_a0_artifact_version.kind IN('brief','script','storyboard','chapter','cover')` | cover 产物类型**已允许** |
| `:106-113` | `cp_a0_execution_grant`：`capability_id IN(4 项)`、`capability_version='1'` | 授权能力白名单**同样闭合** |
| `:187-188` | `cp_a0_template_version` 的 UPDATE/DELETE 触发器 `RAISE(ABORT,'IMMUTABLE_TEMPLATE_VERSION')` | 模板版本行只增不改 |
| `:223` | `cp_a0_run_binding_immutable`：`scope_json`、`template_id`、`template_version`、`current_plan_version` 全部不可改 | **Run 的模板绑定与 scope 创建后即冻结** |

### 2.2 type guard / 类型字面量

| 位置 | 事实 |
|---|---|
| `src/contracts/agent-driven-types.ts:62-65` | `FixedWorkflowVersion` = 三个变体，每个 `template_version: 1` 字面量、`execution_digest` 字面量 |
| `:66-71` | `RunScope` = 三个变体，每个 `template_version: 1`、`plan_version: 1` 字面量 |
| `:73-74` | `ShortFilmRunPrepare.template_version: 1`；`RunPrepare` 只允许三个 template_id |
| `:27` | `TaskPrepare` = 9 个字段，**没有**封面/包装字段；`additionalProperties:false`（schema 侧） |
| `:35` | `Instance.contract_version` = `cp-a0-r4` \| `+personal-v1` \| `+research-intake-v1` \| `+research-v1` |
| `:78` | `RunGate.kind` 闭合集里**有** `'cover'` |
| `:83` | `ReviewPackage.kind` 闭合集里**有** `'cover'` |
| `src/host/creative/product-repository.ts:291-302` | `FixedPlan.template_version: 1`（类型字面量）；`:304-308` `FixedPlanStage.id` 闭合集含 `'cover'`；`:310` `FixedPlanCapability` = 4 项闭合 |
| `src/host/creative/execution-profile.ts:73-78` | `executionIdentity()` **永远**返回 `template_version: 1` |
| `:82-90` | `registeredExecutionPlanMatches()` 要求 `scope.template_version === 1` 且 plan 摘要等于注册摘要 |
| `src/host/creative/execution-guard.ts:763-777` | `assertAbleScope()`：`scope.template_version !== 1` ⇒ `CAPABILITY_UNAVAILABLE`（`:767`） |
| `:690-719` | `assertStageAndAction()`：每个 template 一张 **stage→action 白名单**；personal 只有 `sample`/`delivery`，research 多 `first_chapter`/`chapters` |
| `:722-749` | `assertGates()`：每个 template 一张 **stage→前置闸门** 表；personal 的 `delivery` 前置是 `sample` |
| `src/host/agent-driven/personal-use-policy.ts:10` | 读 `cp_a0_run` 并要求 `row.template_version !== 1 ⇒ false` |
| `src/host/creative/fixed-workflow-service.ts:104-112` | `RUN_GATE_KINDS`（legacy 含 `cover`） |
| `:138-144` | `PACKAGE_GATE`：`cover → 'cover'`（闸门） |
| `:425-438` | 新 Run 的闸门来自 `executionProfile(template).gates`：**personal = `definition,sample,qc,adoption`（无 cover 闸门）**；research = `definition,sample,first_chapter,chapter_pack,qc,adoption`（无 cover 闸门） |
| `:1596-1612` | `#ensureTemplate()`：写入 `cp_a0_template_version` 行，`version: 1`、`capability_id:'clip.prepare'`、`capability_version:'1'` |
| `:1719-1747` | `#assertGatePrerequisites()`：`:1726-1727` personal 只许 `sample`/`audio`；`:1728` research **显式拒绝** cover；`:1730-1736` cover 闸门的前置是 `chapter_pack` 必须 accepted |
| `:1325` | `actionDigest = impact?.plan_sha256 ?? request.plan_sha256 ?? packageDocument.output_digest` |
| `src/contracts/workflow-route-contract.ts:51, :91-95` | 路线的 `executor` 写死 `template_id:'personal-short-film'`、`template_version: {const:1}` |
| `src/host/creative/workflow-template-store.ts:152` | 路线版本的 executor 直接取 `PERSONAL_PLAN` 的 `template_version` 与 `PERSONAL_PLAN_DIGEST` |
| `src/host/creative/workflow-route-binding.ts:32-38` | 绑定校验**不**把路线的 executor 与当前 profile 比对（只比 published 与 definition 摘要） |

### 2.3 schema 迁移（层链）

| 位置 | 事实 |
|---|---|
| `src/host/agent-driven/agent-schema.ts:8-10` | 迁移 SQL 从磁盘读入，哈希必须等于 `5572530b…`，否则 `AGENT_SCHEMA_DRIFT` |
| `:22-62` | `applyAgentSchema()`：底座 `cp-a0-r4` 收据（表 `agent_driven_schema_receipt`）+ **一次事务**内建全部 `cp_a0_*` |
| `:33-41` | 分层派发：research 层 → personal 层 → 底座，三层的校验互不替代 |
| `:66-74` | `enablePersonalTemplateSchema()` / `enableResearchTemplateSchema()`：显式、逐层、**不在业务事务内** |
| `src/host/agent-driven/personal-template-schema.ts:19-26` | `personalSchemaSql()`：**从出厂 DDL 做字符串推导**，只放宽 `template_id` 与 `execution_digest` 两个 CHECK |
| `:38` | `COLUMNS` = 模板表的 9 列（拷贝列集） |
| `:39-80` | `migratePersonalSchema()`：封备份 → 校验备份 → 事务内建新表 → 拷行 → 逐字比对 → 换名 → 重建 2 个触发器 → `foreign_key_check` → 目标 schema 比对 → 写收据 → 再验 → COMMIT；异常 ROLLBACK |
| `src/host/agent-driven/research-template-schema.ts:17-26` | `researchSchemaSql()`：在 personal 推导之上再放宽一次（第三次） |
| `:27-38` | `trustedAncestry()`：祖先指纹**只从出厂 DDL 推导**，绝不执行收据里存的 SQL |
| `:64-66` | `verifyResearchSchema()` = 15 项检查全真 |
| `:68-101` | `migrateResearchSchema()`：与 personal 同构，多一条 `ancestor_sha256` 绑定祖先收据 |
| `src/host/agent-driven/agent-schema-definition.ts:59-63` | `matchesFrozenAgentSchema()`：拿**出厂 DDL** 比对库里的 `cp_a0_*` + 底座收据，不信库自报的收据 |
| `:66-71` | `matchesFrozenSchemaNamespace()`：**MAIN 内部命名空间**的比对器（「never weakens the frozen CP-A0 comparison」） |
| `src/host/projects/sealed-backup-authority.ts:80-91, :107-142` | `sealBackup()` / `verifySealedBackup()`：**唯一**允许开第二个连接的权威；`VACUUM INTO` 密封、只读打开、`quick_check`、路径/ inode 双重排除活库 |

**关键观察：两层既有迁移都只放宽了 `template_id` 与 `execution_digest` 两个 CHECK，从未动过 `CHECK(version=1)`。** 也就是说，本仓库自己的先例是「**新 template_id，版本号仍然是 1**」，不是「版本号 2」。

### 2.4 生成验证器

| 位置 | 事实 |
|---|---|
| `tools/build-native-workbench-validators.ts`（36 行） | 输入 7 个合同文件 + `workflow-route-contract.ts`，输出 `native-workbench-validators.mjs` 与 `native-workbench-validator-inputs.json`；`--check` 是构建门 |
| `:17` | 编译进浏览器包的 agent 定义只有 9 个：`Context, Workflow, ReviewPackage, ReviewDecision, HealthRead, Delivery, Intake, Decision, RunAuthorization` |
| 实测 | `src/contracts/native-workbench-validators.mjs` 里 **`TaskPrepare` 出现 0 次**；而 `RunScope`（schema53）与 `FixedWorkflowVersion`（schema52）**在包内**，其 `template_version` 是 `enum:[1]` |
| `src/contracts/native-workbench-validator-inputs.json` | 记录 7 个输入文件的 sha256；改 `agent-driven-a.schema.json` ⇒ 这一份哈希文件必须重生成 |

⇒ **对 (a) 与 (b) 的差别是硬的**：(a) 改 `RunScope`/`FixedWorkflowVersion` 的 `template_version` ⇒ 浏览器包 `.mjs` 内容变（`enum:[1]` → `enum:[1,2]`）⇒ 浏览器验收要重跑；(b) 只给 `TaskPrepare` 加一个可选字段 ⇒ `.mjs` **逐字节不变**，只有哈希文件变一行。

---

## 3. 两条路线对比

| 维度 | (a) 整个 `template_version=2` 迁移 | (b) 同 Run 上显式、不可变的包装能力版本 |
|---|---|---|
| 版本落在哪 | 模板（Run 创建时即固定） | 包装任务（冻结在 `created_task_input.request_json`） |
| 改冻结表 | 要：`cp_a0_template_version.version` 的 `CHECK(version=1)` 放宽 + `execution_digest` CHECK 再放宽 ⇒ **再一次**表重建 + 新收据 + 密封备份 + 指纹祖先 | **不改**：冻结表的 `version`/`digest`/`capability` CHECK 全部不动 |
| 收据链 | 新增第 4 层（base→personal→research→cover），每层都要 sealed backup + 指纹祖先 | 不动（`applyAgentSchema` 的三层派发原样成立） |
| 公共合同 | `FixedWorkflowVersion`/`RunScope`/`RunPrepare`/`FixedPlan` 的 `template_version` 字面量 1→`1|2`；`Instance.contract_version` 要加值 | `TaskPrepare` 加**一个可选字段**（其余全不动） |
| JSON schema | `RunScope`/`FixedWorkflowVersion`/`ShortFilmRunPrepare` 的 `const/enum` 放宽 | `TaskPrepare` 加一条 property（`additionalProperties:false` ⇒ 必须加） |
| 浏览器生成包 | **内容变**（schema52/53 的 `enum:[1]`） | **逐字节不变**（TaskPrepare 未编译进包） |
| 运行期守卫 | `executionIdentity`（返回常量 1）、`registeredExecutionPlanMatches`（`===1`）、`assertAbleScope`（`!==1`）、`personal-use-policy`（`!==1`）、`executionProfile` 的键（现按 template 字符串查）、`#ensureTemplate`（写 version:1）、闸门表与 stage/action 表（personal 无 cover 阶段） | **一处都不用动**：守卫读的是 Run 自己的 scope/plan，而封面事实不在 scope 里 |
| 新 Run 的身份 | **变了**：personal@2 要新的 `FixedPlan` ⇒ 新 execution_digest ⇒ 新 scope 摘要 ⇒ 新 plan 摘要 ⇒ 路线执行器（`workflow-template-store.ts:152` 写死 personal@1+digest）变陈旧，而 `workflow-route-binding.ts:32-38` **不**比对 executor ⇒ 陈旧是**静默**的 | **不变**：模板、plan、scope、闸门表全照旧 |
| 旧 Run / 旧摘要 | 表行不可改（`:187-188`、`:223`）⇒ 旧 Run 字节不变；但**任何按当前 profile 重算旧 Run 身份**的代码路径会得到不同值（`executionProfile` 按 template 字符串查 ⇒ personal@1 与 personal@2 需要新键） | 旧 Run、旧 `request_json`、旧 request_digest **一行不动**（实测真实库 66 条 `created_task_input` 全部是当前 9 键形状，无封面字段） |
| 与「同一 Run 的后续受控任务」 | 冲突：模板版本在 Run 创建时定死；要在 v1 Run 上加封面只能新开 Run（违反「同一 Run」），要在 v2 Run 上加封面则**所有**新 personal Run 都得升 v2（等于对全体新 Run 做隐式升级） | 相容：封面任务与原装配任务同 Run、同 step 的下一个 attempt（`created-task-gate.ts:40-41` 只要求「无活跃 attempt + attempt 连续」） |
| 与「封面评审在章节评审之后」 | personal@2 必须有一个 cover 阶段；而 personal 模板**没有章节阶段**（`execution-profile.ts:49-56`：stages = definition/sample/delivery），`#assertGatePrerequisites` 的 cover 前置是 `chapter_pack`（`:1730-1736`）⇒ 要么给 personal 造出章节阶段（合同未描述），要么让 cover 阶段的前置悬空 | 相容：封面不是阶段，是**评审包 + 冻结事实**；章节评审在 research 上照旧，personal 上前置为空即恒真 |
| 与「不得提前标记旧装配包含封面」「原历史内容不经封面操作悄悄改变」 | 需额外保证：v2 之前/之后的同 template_id 行并存 | 天然成立：新封面 ⇒ 新 request_digest ⇒ 新 `prepared_source_id`（`created-prepared-source-store.ts:118-134`）⇒ 新封装版本；旧封装版本行不可改（`:50-53` 触发器） |
| 改动面（估算） | 8+ 文件、约 600 行（路径报告估计）；外加浏览器包重生成与浏览器验收重跑 | 见 §5，约 6 个文件、其中 2 个是 MAIN 公共合同、1 个是 MAIN-Codex 注册表 |
| 风险 | 中高：版本语义从「模板=计划」扩成「模板=计划+可选后续能力」，而 `cp_a0_template_head.published_version` 的存在意味着将来一定会有人按 head 读 ⇒ 隐式升级 | 低：新维度与模板正交，物理上无法被 head 指针隐式带出 |

---

## 4. 两条论证

### 4.1 命题一（时序）：封面能力不能是模板级属性

1. 合同 ¶3：封面评审发生在章节评审之后；¶2：工作台发起**后续任务**在 `task.prepare` 事务里冻结事实。
2. Run 在 `workflow.run.prepare` 时创建，其 `template_id`/`template_version`/`scope_json` 由此后不可改（`migration.sql:223`）。
3. 封面的**选择**发生在 Run 之后 ⇒ 任何在 Run 创建时就固定下来的模板级事实，无法表达「这个 Run 后来选了封面」。
4. ⇒ (a) 只有两种落地方式，都违约：**(i)** 封面评审提前到 Run 创建之前（违反 ¶3，且要求重跑章节/provider，违反「不得要求为了选择封面重跑 provider 或章节内容」）；**(ii)** 封面走第二个 Run（违反「同一 Run 的后续受控任务」）。
5. ⇒ 承载封面的版本必须在 **Run 之下、Run 之上**：任务（包装）级。这正是 (b)。

### 4.2 命题二（兼容）：(b) 让「旧 Run/旧摘要完全照旧」成为物理事实而非承诺

1. 封面事实落在 `created_task_input.request_json`（`created-task-store.ts:208` 的 INSERT），该表 `BEFORE UPDATE`/`BEFORE DELETE` 触发器拒绝改写（`:100-101`）。
2. `TaskPrepare` 的可选字段缺省 ⇒ 旧行的 `request_json` 逐字不变 ⇒ `request_digest` 不变 ⇒ 读回（`:169-174` 的 `#decode` 会**重新按公共 schema 校验**）仍然通过 ⇒ 历史行不需要迁移、不需要回填。
3. 真实证据：个人 V1 活库 `~/.local/state/narralens-v1-personal-film-001/host.sqlite` 里 `created_task_input` 共 **66 行**，键集全部是当前的 9 个字段，无封面字段。
4. (a) 则相反：它必须让**此后每个** personal Run 的身份改变，而 `executionProfile()` 现在按 template 字符串查、`executionIdentity()` 恒返回 1 ⇒ 要同时表达 personal@1 与 personal@2，必须把键改成 `(template_id, version)`，所有调用点跟着改；并且要防止 `cp_a0_template_head.published_version` 被当成「当前版本」读进旧 Run（那就是隐式升级）。

### 4.3 命题三（既有先例）：本仓库已经用「新 template_id + version=1」做过了两次

`personal-short-film` 与 `personal-research-film` 都是这样加进来的：`cp_a0_template_version` 里 version 仍是 1，靠 `template_id` 区分，靠 `execution_digest` 区分，靠 `#ensureTemplate` 懒写行。**没有一层放宽过 `CHECK(version=1)`。** ⇒ 「版本号 2」在本仓库不是先例，而是新语义；而「受控、版本化的登记面」是。

---

## 5. (b) 的最小代码实体

### 5.1 公共合同（MAIN 域，本 lane 不改）

| 实体 | 改动 | 位置 | 兼容 |
|---|---|---|---|
| `TaskPrepare` | 加**一个可选**字段 `packaging?: PackagingBinding` | `src/contracts/agent-driven-types.ts:27`；`contracts/agent-driven-a.schema.json` 的 `$defs/TaskPrepare` | 旧请求、旧落库 `request_json`、旧 `#decode` 重校验全部照旧（可选字段 + 旧行无此键） |
| `PackagingBinding` | 新类型：`capability_id`（闭合枚举）、`capability_version`（整数）、`cover?: CoverBinding`（冻结封面事实） | 同上 | 新增类型不改旧类型 |
| `CoverBinding` | 冻结封面事实：`cover_id`、`candidate_set_id`、`source_asset_id`、`relative_path`、`media_type`、`sha256`、`bytes`、`width`、`height`、`source`、`license`、`rights_ref`、`selection_digest` | 形状对齐 `PreparedSourceCover`（`src/host/media/project-cover-candidate.ts:647-666`） | 与既有冻结块的字段名一致 ⇒ 读回链可复用 |
| 生成物 | `src/contracts/native-workbench-validator-inputs.json` 重生成（`pnpm run check:workbench-contracts` 绿） | `tools/build-native-workbench-validators.ts` | `.mjs` 逐字节不变（TaskPrepare 未编译进包，实测 0 次出现） |

**不得**改的东西（改了就是别的路线）：`FixedWorkflowVersion`、`RunScope`、`RunPrepare`、`FixedPlan`、`cp_a0_template_version`、`cp_a0_run`、`cp_a0_plan_version`、`execution-profile.ts`、`execution-guard.ts`、`personal-use-policy.ts`、`contracts/agent-workbench-ui-v1.registry.json`（owner MAIN-Codex，另见 §8 H-3）。

### 5.2 冻结事实的形状与生产者

- **生产者**：`task.prepare` 路由（`src/host/agent-driven/creation-application.ts:375-385`）在 `CreatedTaskStore.reserve()` 之前，把「已接受的 cover 评审 + 可信确认 + 活体候选集」解析成一份冻结事实。
- **冻结点**：`created-task-store.ts:186-210` 的 `reserve()`，INSERT 与 job 预留同一个原子事务内完成（`:208`）。
- **形状**：把路径报告 §4.5 的冻结事实（项目、选择 ID、候选集 ID、源资产 ID 与源摘要、相对路径、媒体类型、字节摘要与字节数、宽高、来源派生链、许可与权利引用、`selection_digest`）原样放进 `packaging.cover`。
- **选择 ID 不取缓存字面值**：按来源事实重算后与候选集文档比对（沿用路径报告 §6.1 的修法）。

### 5.3 能力登记面（新 MAIN 内部命名空间，不动冻结表）

新建一个 MAIN 内部命名空间（先例：`created_task_*`、`created_prepared_source_*`、`created_preview_receipt`），例如：

```
cover_packaging_capability(
  capability_id TEXT NOT NULL, capability_version INTEGER NOT NULL,
  definition_json TEXT NOT NULL, definition_digest TEXT NOT NULL, created_at TEXT NOT NULL,
  PRIMARY KEY(capability_id, capability_version));
+ IMMUTABLE 更新/删除触发器
```

- 自检用 `matchesFrozenSchemaNamespace(db, DDL, 'cover_packaging_')`（`agent-schema-definition.ts:66-71`）——**不削弱** CP-A0 的冻结比对。
- **关键收益**：`agentSchemaFingerprint()`（`personal-template-schema.ts:14-16`）只覆盖 `cp_a0_*` 与 `agent_driven_schema_receipt` ⇒ 新命名空间**不改变**底座/个人/研究三层的收据与指纹 ⇒ **三层收据、全部旧行、旧摘要原样有效**。
- 登记行的写入必须是「先有定义、后有使用」：能力版本未登记 ⇒ 冻结事实被拒（拒绝身份见 §6.3）。

### 5.4 B-2 变体（只在 MAIN 坚持「配置必须登记在 `cp_a0_template_version`」时）

沿既有先例**第三次放宽** `template_id`/`execution_digest` CHECK，新增一个登记行（版本号**仍为 1**），并写第 4 层收据（base→personal→research→新层），带 sealed backup 与指纹祖先。代价：多一层迁移（≈ §2.3 两层里的一层，约 80–100 行，可按 §9.3 推导），且**它仍然解决不了 §4.1 的时序问题**——所以 B-2 只能作为「登记面」，真正的版本仍须落在任务级。**若 MAIN 选 B-2，(b) 的任务级部分照旧，两件事叠加。**

### 5.5 运行期消费

- 处理器只读冻结字段：`created-draft-processor.ts:39-48` 已有 `cover` 端口（形状 `NativeDraftCover|null`），`:156-161` 在落任何字节之前解析一次封面。
- **接线缺口（实测）**：`creation-application.ts` 构造处理器时**没有**传 `cover` 端口 ⇒ 该端口在生产装配里恒为 `null`（与路径报告 §3.4 一致）。
- 运行期**不**读候选集、不读最新确认、不重跑 provider（合同 ¶2）。
- `native-draft-plan.ts:142-167` 的 `checkCoverFacts` 已经会再核一遍：封面必须派生自本稿已登记资产、权利链与源资产逐字相同、封面资产 ID 不与登记资产冲突 ⇒ 冻结事实若被篡改，plan 侧会拒。
- 读回链已闭合：`committed-snapshot-authority.ts:55-95`（快照封面角色）、`created-source-publisher.ts:333-335`（从冻结 plan 读回封面块）、`:258-276`（封面不单独登记媒体，权利随源资产）。

**注意一处需要 MAIN 定的语义**：`created-draft-processor.ts:45` 的端口注释说「never takes a path from a request」，而合同 ¶2 说运行期只消费冻结事实。两者的合取读法是：**封面字节与身份取自冻结事实（`request_json`），端口可再核其来源（确认 ID、候选集文档、权利链），但不得重读候选集**。这一读法需要 MAIN 点头（§8 H-4）。

### 5.6 明确不需要动的清单（这是 (b) 的主要收益）

`contracts/agent-driven-a.migration.sql`、`personal-template-schema.ts`、`research-template-schema.ts`、`agent-schema.ts`、`agent-schema-definition.ts`、`execution-profile.ts`、`execution-guard.ts`、`personal-use-policy.ts`、`product-repository.ts` 的 `FixedPlan`、`workflow-route-contract.ts`、`workflow-template-store.ts`、`workflow-route-binding.ts`、`fixed-workflow-service.ts` 的模板/闸门/stage 表、`created-task-store.ts` 的表结构、`created-task-gate.ts` 的闸门语义。

⇒ **(b) 不产生任何 schema 迁移。** 这是它与 (a) 最大的差别：没有升级，就没有回退面。

---

## 6. 升级与失败回退

### 6.1 升级

| 情形 | (b) 的动作 | 可回退性 |
|---|---|---|
| 既有库（任意层） | **不迁移**。新命名空间表在首次需要时按 `created_task_*` 的先例创建（`created-task-store.ts:133-135` 的做法：`if not found → atomic(exec DDL)`），且必须先过 `matchesFrozenSchemaNamespace` | 建表是加法；删表即回退（无历史数据依赖） |
| 旧 `request_json` | 不动。`#decode` 重新按公共 schema 校验，缺可选字段 ⇒ 通过 | — |
| 旧 Run / 旧 plan / 旧 scope | 不动（`:223` 触发器本就不许动） | — |
| 公共合同升级 | `TaskPrepare` 加可选字段 ⇒ 旧客户端请求仍然合法；新服务端读旧行仍合法 | 回退＝删掉可选字段（但已写入带该字段的 `request_json` 在回退后**读不回来** ⇒ 见 §6.3 R-4） |
| 浏览器端 | `.mjs` 不变；`inputs.json` 哈希更新 | 直接回退 |

### 6.2 失败回退（每一步都有「拒绝身份」，不留半成品）

| 失败点 | 行为 | 拒绝身份 |
|---|---|---|
| 能力版本未登记 | 冻结阶段就拒，不写库 | `CAPABILITY_UNAVAILABLE`（与 `assertAbleScope` 同族） |
| 候选集定位不到 / 不唯一 | 拒 | `COVER_SELECTION_UNCONFIRMED`（沿用路径报告 §4.3 的判定） |
| 冻结事实与公共 schema 不符 | 拒（`validateAgentDefinition`） | `INVALID_REQUEST`（`AgentContractError`） |
| 冻结后想改 | 表触发器拒绝 | SQLite `immutable created task input` |
| 运行期封面与本稿登记资产不一致 | `native-draft-plan.ts` 的 `checkCoverFacts` 拒 | 既有 draft 校验身份 |
| 快照封面角色与 plan 不一致 | `committed-snapshot-authority.ts:91` 抛「changed snapshot」 | 既有身份 |

**关键回退性质**：由于 (b) 不写任何旧表、不改任何旧行，**回退 = 停用新入口**（不开放工作台发起 / 不发新能力版本），库里最多多一张空登记表和若干带可选字段的新 `request_json` 行；旧链、旧 Run、旧交付完全不受影响。

### 6.3 残留风险（如实列出）

- **R-1（若 MAIN 选 B-2）**：B-2 会产生第 4 层迁移 ⇒ 有 sealed backup / ROLLBACK / 指纹祖先的完整链条要验，失败面从 0 变成 1 层。
- **R-2**：`created_task_input` 的 UNIQUE `(project_id,run_id,plan_version,step_id,execution_attempt)` ⇒ 同一 step 的新 attempt 号必须是「当前最大 + 1」（`created-task-gate.ts:40-41`）。若并发发起两次封面包装，必须由 MAIN 的幂等与 attempt 规则挡住，否则 `IDEMPOTENCY_CONFLICT`（`created-task-store.ts:204`）。
- **R-3**：公共合同回退后，已写入带 `packaging` 字段的 `request_json` 在 `#decode`（`:169-174`）会因 `additionalProperties:false` 失败 ⇒ **回退不是无成本的**。要真正可回退，要么合同里给 `packaging` 保留位置（不建议），要么接受「回退后新任务不可读」。**这一点必须在 MAIN 批准前写进决定。**
- **R-4**：若把 `packaging` 做成必填或改 `TaskPrepare` 其它字段的语义，R-3 会扩大到全部历史行 ⇒ **禁止**。

---

## 7. 四类老库 + 真实新 Run 的端到端验收

### 7.1 四类老库（都有真实文件，不是设想）

| 类别 | 形态 | 真实样本（只读） | 实测 |
|---|---|---|---|
| **L0** | CP-A0 之前的老库（无 `cp_a0_*`） | canonical `var/narralens.sqlite` | 5 张表，无 `agent_driven_schema_receipt`、无 `cp_a0_template_version` |
| **L1** | CP-A0 底座（只有 `cp-a0-r4` 收据） | `~/.local/state/narralens-v1-personal-film-001/host.sqlite.pre-personal-v1-65818754-61a8-4dc3-bb32-40535eacfa91.sqlite`（personal 迁移前的密封备份） | 58 张表，只有 `agent_driven_schema_receipt('cp-a0-r4', 5572530b…, f9cc9ddd…)`；`cp_a0_template_version` 0 行；`cp_a0_run` 0 行 |
| **L2** | 底座 + personal（`personal-short-film@1`），无 research | 由 L1 经 `enablePersonalTemplateSchema` 得到的形态（`agent-schema.ts:66-69`） | 代码路径确定；本机现存库均已升到 L3 |
| **L3** | 底座 + personal + research（`personal-research-film@1`）＝今天的生产形态 | `~/.local/state/narralens-v1-personal-film-001/host.sqlite`（76 表；模板行 `personal-short-film@1`/`personal-research-film@1`；Run 25 条：personal 18 + research 7；`created_task_input` 66 行）；W `var/live-title-binding-check/host.sqlite`（personal+research，模板 2 行） | 见 §0/§4.2 |

### 7.2 每类的验收判据（(b) 口径）

| 类别 | 必须成立 | 必须不成立 |
|---|---|---|
| L0 | 既有老库路径照旧可开；`applyAgentSchema` 的底座收据写入与既有行为逐字相同 | 不因封面工作多出任何表/行 |
| L1 | `applyAgentSchema` 通过；`hasPersonalSchema`/`hasResearchSchema` 判定不变；`agentSchemaFingerprint` 与收据里的指纹相等 | 指纹**不变**（新命名空间不进指纹域） |
| L2 | `verifyPersonalSchema` 15/15 类检查照旧成立；`cp_a0_template_version` 行逐字不变 | 不新增第 4 层收据（除非 MAIN 选 B-2） |
| L3 | `verifyResearchSchema` 15 项全真；`cp_a0_run`/`cp_a0_plan_version`/`created_task_input` 行数与摘要不变；`personalLocalUse()` 仍返回原值 | 旧 Run 的 `scope_json`/`run_scope_digest`/`plan_json` 一律不动 |

**四类共同的判据**：升级前后，对同一库取
`SELECT * FROM cp_a0_template_version`、`cp_a0_run`、`cp_a0_plan_version`、`agent_driven_schema_receipt`、`personal_template_schema_receipt`、`research_template_schema_receipt`、`created_task_input` 的**逐行 canonical JSON**，必须**逐字节相同**；(b) 只允许新增一张登记表与新增的 `created_task_input` 行。

### 7.3 真实新 Run 的端到端（(b) 的主线）

| # | 步骤 | 谁证明 | 判据 |
|---|---|---|---|
| E1 | 既有 Run 已装配（个人 V1，`assemble_draft` 成功，`created_prepared_source` 有一行） | 既有准备链 | 该行 `files_json` **不含**封面；plan 无 cover 块 |
| E2 | 工作台读候选 | `readProjectCoverCandidates`（`project-cover-candidate.ts:281`） | 候选集带来源与权利；无封面则后续仍走旧链 |
| E3 | 发布 cover 评审包 | 既有 `publishReviewPackage(kind='cover')` | 前置闸门满足；个人模板当前会拒（`fixed-workflow-service.ts:1726-1727`）⇒ **这是必须先解决的一步，见 §8 H-5** |
| E4 | 工作台提交选择 | `review.decide`（白名单内） | `plan_sha256` = 所选候选字节摘要 |
| E5 | 可信决定证据 | `decideReview` → `action_digest`（`:1325`）+ `trusted_confirmation` + `content_decision` | `action_digest` = 所选候选字节摘要；确认的 `purpose='review'`、`channel='trusted_ui'` |
| E6 | **同 Run 的后续任务冻结** | `task.prepare` → `reserve()`（`created-task-store.ts:186-210`） | 新 `request_json` 带 `packaging.cover`；`request_digest` 与 E1 那行**不同**；同一 `run_id`、同一 step 的下一个 attempt |
| E7 | 运行期只消费冻结事实 | `created-draft-processor.ts:156-161` | 端口只解析一次；不读候选集；不重跑 provider/章节 |
| E8 | 新封装版本 | `created_prepared_source` 新行 | `prepared_source_id` 与 E1 不同；旧行逐字不变（触发器 `:50-53`） |
| E9 | 快照封面角色读回 | `committed-snapshot-authority.ts:55-95` | 快照带封面角色，且与 plan 冻结块逐字一致 |
| E10 | 正式附件 | 既有交付/附件链 | 附件在同一条路径上；**原 79 秒成片旧包原样保留**（合同 ¶3 末句） |

### 7.4 负控（必须实跑并给出退出码）

1. 外来的候选集（不是本 Run 的）⇒ 拒。
2. 换 Run（封面确认与任务不同 Run）⇒ 拒。
3. 裸 Agent 选中（无 `channel='trusted_ui'` 的确认）⇒ 拒。
4. 来源改变（候选编译后源资产权利变了）⇒ 拒（`resolveConfirmedProjectCover` 的「受控活体权利」语义）。
5. 旧运行重开（旧 Run 上再发起封面包装）⇒ **按决定**：要么允许（新 attempt）、要么拒（若 MAIN 要求「旧 Run 不被隐式升级」⇒ 拒）。**这条要 MAIN 定，见 §8 H-6。**
6. 未选择封面 ⇒ 旧链照旧交付（`readPreparedSourceCover` 的 null 语义）。
7. 旧 `request_json` 回读 ⇒ 通过（可选字段缺省）。
8. 能力版本未登记 ⇒ 拒。

---

## 8. 需要 MAIN 审批的高返工节点

| 编号 | 节点 | 为什么高返工 | 需要 MAIN 决定什么 | 归属 |
|---|---|---|---|---|
| **H-1** | 「受控、版本化的模板配置」的措辞是否接受**包装能力登记**（与模板正交） | 决定整条路线；(a)/(b) 之争的根 | 接受 (b) 的登记面 / 要求 B-2 | MAIN |
| **H-2** | 若选 B-2：是否接受**第 4 层冻结 schema 迁移**（再放宽一次 `template_id`/`execution_digest` CHECK，版本号仍为 1） | 一旦开工就是冻结表重建 + 新收据 + 指纹祖先；`agent-schema.ts:33-41` 的三层派发要扩成四层 | 批准/否决 | MAIN |
| **H-3** | UI 入口：工作台如何发起后续任务 | `contracts/agent-workbench-ui-v1.registry.json` 的 `operation_allowlist.agent.v1` 18 个操作**不含** `task.prepare`；`workbench.v1` 里也没有；`src/app/` 全库无 `task.prepare` 调用 ⇒ 合同 ¶2 要求的「工作台发起的后续任务」今天不可达 | 是否把 `task.prepare` 加入 agent.v1（+ `cover.candidate.read` 进 workbench.v1，按 `narration.candidate.*` 先例） | MAIN-Codex |
| **H-4** | 封面端口的读法：冻结事实 vs「never takes a path from a request」 | `created-draft-processor.ts:45` 的注释与合同 ¶2「运行期只消费冻结事实」字面冲突；选错会让运行期重读候选集 | 冻结事实为权威、端口只做来源复核 | MAIN |
| **H-5** | 个人模板上的 cover 评审包今天被拒 | `fixed-workflow-service.ts:1726-1727`（personal 只许 `sample`/`audio`）、`:1728`（research 显式拒绝 cover）、`:1730-1736`（cover 闸门前置 `chapter_pack`，而 personal 没有章节阶段）⇒ 放开它就等于**改旧模板的行为**，违反合同 ¶1「旧版本仍沿用原行为」 | 是「旧模板保持拒绝、封面只在新能力/新链上」还是别的处置 | MAIN |
| **H-6** | 「旧运行重开」的处置 | 负控 5 要求拒，但 (b) 的形态天然允许在同一 Run 上再发一个 attempt | 旧 Run 上再发封面包装：允许（显式新 attempt）还是拒绝 | MAIN |
| **H-7** | 公共合同的回退代价（R-3） | `TaskPrepare` 回退后带 `packaging` 的历史行读不回来 | 接受该代价 / 另设兼容位 | MAIN |
| **H-8** | `Instance.contract_version` 是否加值 | 公共合同面；加了会影响 MCP facade 的合同清单（`src/mcp/mcp-server.ts:91`） | 加不加、加什么 | MAIN |

> 路径报告 §5 的 B（公共 `TaskPrepare` 封面字段形态）与 C（工作台入口）与本表 H-3/H-7 重合，结论一致：**B1 + C1**。

---

## 9. 可复用权威：600 行手动复制不是必需的

| # | 权威 | 在哪 | 复用什么 | 省掉什么 |
|---|---|---|---|---|
| A-1 | **密封备份权威** | `src/host/projects/sealed-backup-authority.ts:80-142` | `sealBackup()` / `verifySealedBackup()` | 任何迁移都不再自己写「VACUUM INTO + 第二连接 + 校验」（personal/research 两处各写了一遍；W 的未提交改动正在把 personal 收敛到它）。该文件的架构 fitness 测试**只允许它**开第二个连接 ⇒ 新代码不得再抄一份 |
| A-2 | **内部命名空间自检** | `agent-schema-definition.ts:66-71` + 先例 `created_task_*`（`created-task-store.ts:86-104`）、`created_prepared_source_*`（`created-prepared-source-store.ts:21-54`）、`created_preview_receipt` | `matchesFrozenSchemaNamespace()` + 不可变触发器 | 新的「受控、版本化」登记面可以**完全绕开**冻结表：不动 `cp_a0_template_version`、不动三层收据、不改指纹域 |
| A-3 | **DDL 字符串推导** | `personal-template-schema.ts:19-26` / `research-template-schema.ts:17-26` | 从出厂 DDL 推导下一层（只放宽两个 CHECK）+ `trustedAncestry()`（`:27-38`，祖先只从出厂 DDL 推导） | 若 MAIN 选 B-2，第 4 层可以照此**推导**，不必手抄 244 行迁移 SQL |
| A-4 | **生成器** | `tools/build-native-workbench-validators.ts` | 一条命令重生成哈希/包 | (b) 下 `.mjs` 逐字节不变，只更新 `inputs.json` 一行；不用手改生成物 |
| A-5 | **既有的「封装版本」机构** | `created-prepared-source-store.ts:43-49`（`created_prepared_source_package`：`package_id` + `package_version` + `receipt_digest`，不可改触发器 `:50-53`）、`:118-134`（`prepared_source_id` 由 `request_digest`/`fact_digest` 派生） | 这**就是**合同 ¶3 说的「封装版本」 | 「生成包含封面的封装版本」不需要新发明：封面改变 request ⇒ 改变 request_digest ⇒ 新的 prepared_source 与新的 package_version；旧版本原样不动 |
| A-6 | **既有封面冻结块与再核** | `native-draft-plan.ts:142-167`、`project-cover-candidate.ts:647-702`、`committed-snapshot-authority.ts:55-95`、`created-source-publisher.ts:258-276,333-335` | 冻结块的字段名与校验 | 冻结事实的形状可以**逐字沿用**既有 `PreparedSourceCover`，不必新造一套 |

**结论**：(a) 的约 600 行里，真正不可省的是「公共合同 + 冻结表 + 守卫 + 生成物」这一串**语义**改动；把它压到最小仍然要动 8+ 文件。而 (b) 用 A-2 + A-5 + A-6 把**语义改动**收敛到「一个可选字段 + 一张登记表 + 一段接线」，**并且完全不产生 schema 迁移** ⇒ 没有升级面、没有回退面、没有第 4 层收据。

**不能靠权威省掉的**（必须 MAIN 批）：公共 `TaskPrepare` 的字段（H-7）、UI 白名单（H-3）、个人模板上 cover 评审包的处置（H-5）。

---

## 10. 与既有票的关系、未做的事、不可自签的部分

- **与路径报告的关系**：本文件是对路径报告 §5-A 的**独立重算**。路径报告的 A1（第三层冻结 schema + 公共合同放宽 + 守卫 + 校验器，≈600 行）与 A2（MAIN 落地、本 lane 只交模板无关核心）与 A3（personal@1 加非闸门补充评审，明确不推荐）方向一致；本文件新增的是：(i) **时序命题**（§4.1）——模板级版本在结构上表达不了「同一 Run 的后续受控任务」；(ii) **既有先例**（§4.3）——本仓库两代模板都是「新 template_id + version=1」，`CHECK(version=1)` 从未被动过；(iii) **浏览器生成物的差别**（§2.4）——(a) 会改 `.mjs`，(b) 不会；(iv) **可复用权威清单**（§9）；(v) **四类老库的真实样本**（§7.1）。
- **报告与磁盘的两处不一致**（如实记）：报告 §6.2 说新建了 `src/host/agent-driven/cover-review-binding.ts`——**磁盘上没有该文件**；报告 §3.3 说 legacy `local-short-film@1` 是今天唯一可达封面的模板（Host 侧真实可达，浏览器不用）——本文件核对了 `fixed-workflow-service.ts:1726-1736` 与 `execution-profile.ts:40-48`，**与报告一致**。
- **本票未做**：未改任何源码/注册表/冻结合同；未实现 (b) 的任何实体；未跑任何测试；未渲染；未开浏览器；未起第二个数据库连接（对真实库只做 `mode=ro` 查询）。
- **不可自签**：本文件不是独立外审，不构成任何阶段的 PASS；§8 的八个节点未获 MAIN 裁定；§7 的验收尚未执行；「(b) 更贴近实际流程契约」是**基于磁盘事实的设计判断**，其最终成立与否取决于 MAIN 对 H-1/H-5 的裁定。

---

## 11. 核验记录

### 11.1 本次实际读过的文件（sha256 前 16 位）

canonical 根（`/mnt/c/workspace/videoworkline/Narralens`）：

| 文件 | sha256 |
|---|---|
| `docs/execution/nl-010-services-delivery/PROJECT_COVER_PRODUCTION_CONTRACT.md` | `66ced5adc1ce9e1c…` |

worker 工作树（`/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`）：

| 文件 | sha256 | 备注 |
|---|---|---|
| `docs/execution/nl-010-services-delivery/PROJECT_COVER_PRODUCTION_PATH_REPORT.md` | `bdbee72f7cd3b975…` | 现状报告 |
| `contracts/agent-driven-a.migration.sql` | `5572530b5036728e…` | 与 `agent-schema.ts:10` 的期望哈希一致 |
| `src/host/agent-driven/personal-template-schema.ts` | `c4f4a1dff223f38f…` | **含未提交改动**（改用密封备份权威） |
| `src/host/agent-driven/research-template-schema.ts` | `c55e4eb038afd493…` | |
| `src/host/agent-driven/agent-schema.ts` | `12f2162a12aa4e48…` | |
| `src/host/agent-driven/agent-schema-definition.ts` | `f79a768fd617ed04…` | |
| `src/host/agent-driven/created-task-store.ts` | `47bfd7bea3624905…` | |
| `src/host/agent-driven/created-task-gate.ts` | `a0febee5b1b7287a…` | |
| `src/host/agent-driven/created-prepared-source-store.ts` | `f234fc0d74bee887…` | |
| `src/host/creative/execution-profile.ts` | `24199502f872b5ab…` | |
| `src/host/creative/execution-guard.ts` | `088f0ef19f3518d9…` | |
| `src/host/creative/fixed-workflow-service.ts` | `d9c76dbd164fc4d7…` | |
| `src/contracts/agent-driven-types.ts` | `f08b06f2b95824d0…` | |
| `contracts/agent-driven-a.schema.json` | `08bbcfbe53afb58b…` | |
| `src/host/projects/sealed-backup-authority.ts` | `9c60abb5568db7a9…` | |
| `src/host/media/project-cover-candidate.ts` | `492b91ecc3523320…` | |

另读：`src/host/agent-driven/creation-application.ts`、`created-draft-processor.ts`、`native-draft-plan.ts`、`committed-snapshot-authority.ts`、`created-source-publisher.ts`、`src/host/creative/digest.ts`、`product-repository.ts`、`workflow-route-contract.ts`、`workflow-template-store.ts`、`workflow-route-binding.ts`、`src/contracts/workflow-route-contract.ts`、`src/contracts/agent-driven-validator.ts`、`src/contracts/native-workbench-validators.mjs`、`tools/build-native-workbench-validators.ts`、`contracts/agent-workbench-ui-v1.registry.json`、`contracts/agent-driven-a.registry.json`、`src/host/agent-driven/agent-schema.ts`。

### 11.2 真实数据库（只读）

| 库 | 观察 |
|---|---|
| `~/.local/state/narralens-v1-personal-film-001/host.sqlite` | 76 表；三层收据齐全；模板 2 行（version 均为 1）；Run 25 条；`created_task_input` 66 行，键集为当前 9 字段 |
| `…/host.sqlite.pre-personal-v1-65818754-….sqlite` | 58 表；只有底座收据；模板 0 行、Run 0 行（= L1 样本） |
| W `var/live-title-binding-check/host.sqlite` | 76 表；personal+research 收据；模板 2 行；Run 若干 |
| W `var/live-title-binding-check/store/host.sqlite` | 同上 |
| canonical `var/narralens.sqlite` | 5 表；无 `cp_a0_*`（= L0 样本） |

### 11.3 实际做过的命令（只读）

`git worktree list`；`git status --porcelain`（两个根）；`ls`/`wc -l`/`grep -n`（点名路径）；`sha256sum`（上表文件）；`python3 sqlite3`（`mode=ro` 查询上表 5 个库）；`python3 -c` 解析 `contracts/agent-driven-a.schema.json` 的 `$defs.TaskPrepare`、解析 `contracts/agent-workbench-ui-v1.registry.json` 的 `operation_allowlist`、`contracts/agent-driven-a.registry.json` 的 routes；`grep -c TaskPrepare src/contracts/native-workbench-validators.mjs`（= 0）。

**未执行**：任何 `pnpm`/`vitest`/`tsx`、任何渲染、任何浏览器、任何写操作、任何 `git add/commit/push/stash/reset`。
