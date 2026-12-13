# NL‑008 冻结代码独审（未参与实现）

- 审查任务：`task_fc9762a667ae` / dispatch `ctx_1c973abe7565` / terminal `term_5fee8158-a59c-4f3f-998f-799b3be90b56`
- 代码根：`C:\workspace\videoworkline\Narralens-agents\main-integration`（工作树 `/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`）
- 证据根：`C:\workspace\videoworkline\Narralens\docs\execution\nl-008-workflow-reuse`
- 审查方式：只读。未启动浏览器、Host、任何测试（全量/集成/单元）、渲染或第二个观察者；未执行任何项目代码。唯一写入为本文件。
- 本报告不宣布正式导出、冷重开或人工验收「通过」。

## 1. 结论

**代码阶段：NOT PASS（证据与读回口径）。**

在所审源码路径中**未发现 BLOCKER**：发布确实只能由可信 UI 达成，所有者隔离、CAS、追加只读、幂等、绑定校验与受控参数的真实消费都成立（见第 5 节）。但冻结字节**没有任何一份测试或类型检查证据与之对应**，且存在一处与验收设计直接冲突的读回缺口（第 4 节 M4）。按「不得自签独立外审或全阶段 PASS」的约束，本阶段不能签 PASS。

翻转条件（须由 MAIN 在资源预约后执行，本审查不代跑）：

1. 在冻结清单不变的字节上重跑并留存：`workflow-template-graph.test.ts` + `workflow-template-store.test.ts`、`workflow-route-storyboard.test.ts`、`workflow-route-reuse.test.ts`、`workflow-route-panel.test.tsx`；
2. 补一条断言「真实 STDIO façade 同时暴露 24 个基础工具与 4 个路线工具」的用例（M3）；
3. 对 `WorkflowRoutePanel.tsx` 与 `m5.css` 的冻结字节补一次类型检查留痕（M6）；
4. 就 M4 给出裁决：扩展 `workflow.run.read` 投影，或正式接受「路线绑定只能从 `workflow.run.prepared` 事件读回」并据此改写 ACCEPTANCE_DESIGN.md:45。

## 2. 冻结校验（第一步，已执行）

从工作树执行：

```
sha256sum -c /mnt/c/workspace/videoworkline/Narralens/docs/execution/nl-008-workflow-reuse/CODE_FREEZE-NL008.sha256
```

结果：**28 个条目全部 OK**（清单 28 行，`CODE_FREEZE-NL008.sha256` 自身 mtime 2026‑12‑07 18:24:19）。冻结清单与当前工作树字节一致，后续所有源码判断均基于这 28 个文件。

补充核对：`src/contracts/native-workbench-validator-inputs.json` 中 7 个 pin 与磁盘上 `contracts/created-workbench.schema.json`、`contracts/workbench.schema.json`、`contracts/public-lock.schema.json`、`contracts/owned-projects.schema.json`、`contracts/native-entry.schema.json`、`contracts/agent-driven-a.schema.json`（`08bbcfbe…`）、`src/contracts/workflow-route-contract.ts`（`fcf5537d…`）的 SHA‑256 一致，静态生成校验器不是陈旧产物。

## 3. BLOCKER

**未发现。** 逐条核对过的「可能成为 BLOCKER」的假设及其结论：

| 假设 | 结论 |
| --- | --- |
| 工作台四个路线方法因 `WorkflowRouteVersion` 不在 `contracts/agent-driven-a.schema.json` `$defs`（`grep -c WorkflowRoute` = 0）而必然抛「Unknown contract definition」 | **不成立**。`src/app/agent-workbench-client.ts:16` 从 `../contracts/agent-workbench-validator.js` 导入 `validateAgentDefinition`，该模块把 `WorkflowRouteList` / `WorkflowRouteVersion` 映射到生成的静态校验器 `workflowRouteList` / `workflowRouteVersion`（`src/contracts/native-workbench-validators.mjs:5431` 与 `:6229`）。 |
| 发布可从 MCP 或 driver 渠道达成 | **不成立**，五层独立拦截：`workflow-route-contract.ts` 中 `workflow.route.publish.tool = null`；`src/mcp/stdio-main.ts` 按 `tool !== null` 过滤端口；`agent-http-router.ts` 对 publish 强制 `channel='trusted_ui'`；`scoped-auth.ts:75` 的渠道判定 + 可信 UI 必须 cookie（非 bearer）且非 GET 需 CSRF；`workflow-template-store.ts` 的 `publish` 再判 `isTrustedUi`（否则 `APPROVAL_REQUIRED`）。集成用例也在 driver 渠道上实测到拒绝。 |
| 受控参数（重点色）是「只写不读」的空参数 | **不成立**。`explainer-scene-compiler.ts` 的 `layerSvg` 直接输出 `<rect … fill="${p.fill}"/>` 与 `<text … fill="${p.fill}" …>`；`workflow-route-storyboard.ts` 的 `assertComparisonScene` 拒绝的 `datamagic_ranked` 正是编译器会分流到 `compileRankedRecipe` 的那一条分支，二者边界一致。 |
| 绑定可绕过已登记输入或被应用的分镜 | **不成立**。`verifyWorkflowRouteBinding`（`workflow-route-binding.ts`）要求 `request.template_id === 'personal-short-film'`、路线已发布且 `definition_sha256` 相等、storyboard 记录 `kind==='storyboard'` 且 `input_digest === request.input_digest`、`content_digest === ref.sha256` 且 `canonicalDigest(content_json) === ref.sha256`，并**重算** `applyWorkflowChartAccent(source, accent_target, route.definition.chart_accent)` 的摘要与 `storyboard_ref.sha256` 比对，还要求 `request.input_refs` 中恰好一条等于该引用。校验发生在 `prepareRun` 的同一事务内（`fixed-workflow-service.ts:366‑369`）。 |
| 发布获得运行权限 | **不成立**。发布只插入 `personal_workflow_route_publication` 一行；`actual-reuse-prepared-run.json` 中 Run 为 `state: ready`、`authorization: null`、门未放行；集成用例两次核对 `countJobs()` 不变。 |

## 4. MAJOR

### M1 — 没有任何测试证据产生于冻结字节之上

`CODE_FREEZE-NL008.sha256` 写于 18:24:19；下列冻结文件的 mtime 晚于与之对应的全部证据：

| 冻结文件 mtime | 对应证据 | 证据时间 |
| --- | --- | --- |
| `src/host/creative/workflow-template-store.ts` 17:15:03 | `store-test.txt` / `store-test-immutability.txt`（34 tests） | 17:05:48 / 17:08:51（Start at 17:08:42） |
| `tests/agent-driven/integration/workflow-route-reuse.test.ts` 18:00:10 | `mcp-host-prepare-retry.txt`（最后一次集成通过） | 17:27:02（Start at 17:26:22） |
| `tests/agent-driven/fixtures/nl007-pmi-storyboard-fragment.ts` 17:59:48、`.json` 18:01:22 | 同上（集成用例与 storyboard 用例共用该夹具） | 17:27:02 |
| `tests/agent-driven/product/workflow-route-storyboard.test.ts` 18:00:01 | 无 | — |

说明：17:14:15、17:15:03、17:16:47、17:17:06 四个毫秒级相邻的写入簇形态更像一次性批量改写，我**无法**证明 17:15:03 那次写入改变了 `workflow-template-store.ts` 的内容（无中间版本可查）。因此这是一条**证据缺口**，不是已证实的代码缺陷。

影响：冻结清单与证据之间存在时间空档，「冻结字节已被测试覆盖」这一命题目前无证据支撑。本审查不执行测试（正式 1080p 渲染正在占用资源，且已发生过一次 `WSL_MEMORY_RESERVE` 终止），无法自行补齐。

### M2 — `workflow-route-storyboard.test.ts`（19 个用例）完全没有运行证据

证据目录中不存在任何针对该文件的运行留痕（`store-test*.txt` 只含 graph 32 + store 2 = 34；`route-panel-polish-tests.txt` 只含 panel 16）。`PROGRESS.json` 的 `consumer.tests = 18` 与冻结文件实际 19 个用例不符。

加重项：夹具 `nl007-pmi-storyboard-fragment.json` 最后写入于 18:01:22，晚于所有证据；而唯一能验证该夹具自洽的断言是 `workflow-route-storyboard.test.ts:125` 的 `canonicalDigest(BOARD) === NL007_FRAGMENT_PROVENANCE.fragment_sha256`（以及 :130/:132 的逐场景摘要）。**该断言从未运行过。** 冻结字节下夹具是否仍与 provenance 摘要一致，属未知。

### M3 — 「24 基础工具 + 4 增量工具」从未被任何用例断言

- `tests/agent-driven/bridge/mcp-registry.test.ts:135` 以**不带** `workflowRoutePorts` 的方式构造 façade，其 `expect(exposedToolNames()).toHaveLength(24)`（:149）、`AGENT_ROUTES` 31（:166/:653）、`:435` 的全量名称相等断言，只覆盖「NL‑008 不存在」的配置。
- `tests/agent-driven/integration/workflow-route-reuse.test.ts:40‑46` 只过滤 `narralens_workflow_route_` 前缀的 4 个名称，未断言基础 24 个仍在。

影响：任务明确要求核对「正常旧执行链与原 31 工具兼容」。代码路径上是纯追加（`src/mcp/mcp-server.ts:337‑346` 先 `buildToolDefinitions()` 再按条件 push），但没有测试守护这一不变量；`tools/list` 现在会触碰 Host（见 m1），该改动对基础清单的影响也没有回归。

### M4 — Run 读回路径不含路线绑定，与验收设计冲突

`fixed-workflow-service.ts` 中 `#projectRun`（1961 起，被 481/609/702/860/930/1521 六个读回出口共用）只用 run / scope / checkpoint / grants 构造 `workflow.run.read` 的输出，**不包含 `workflow_route`**；绑定只写进 `workflow.run.prepared` 的 outbox payload（:477）。

`ACCEPTANCE_DESIGN.md:45` 要求「读出已持久化的模板三元组、plan version、输入摘要、scope digest、状态和门」。`actual-reuse-prepared-run.json` 中 `run` 对象确实没有 `workflow_route`，`binding` 来自 driver 自己抓的请求体，而不是 Host 读回。

缓解事实（已核对）：`prepareRun:293` 把 `route_binding` 计入 `contentDigest`，因此绑定被密码学地绑进 Run 身份，错误绑定无法被静默复用；集成用例也直接从 outbox 表读回了 `workflow_route` 并逐字段断言。

影响：验收所需的「从 Run 读回持久化绑定」目前只能靠直接查 outbox 表完成，合同读接口做不到。要么扩展 `WorkflowRun` 投影（属合同变更），要么正式接受现状并改写验收设计。

### M5 — 被批准引用的「刷新后影响」没有被独立读回

`sample-coordinator-applied.json` 中的 `reviewed_impact` 是刷新**前**的影响（`imp_8e29a2cfd7174f299a36e38405931122`、`plan_sha256 90cfa604…`），而实际采用所依据的批准与计划来自 `sample-review-ui-decision.json` 的 `imp_caed1842fe7440e3a499e85b7cbc328a` / `plan_sha256 f6382a569e46e816e74a0e4bc6c772dfc32b538997478b6f719f07fd7993be8e`。只有**旧**影响的 `target_snapshot_id` 与已提交快照做过比对。

影响：`LIVE_EVIDENCE.md:26` 关于「采用使用该次可信工作台决策返回的批准和新影响 ID」的表述，只能在 ID 层面证实；新影响 ID 对应的影响内容（目标快照、计划、锁）没有独立读回。

### M6 — 类型检查证据早于面板与样式的冻结字节

`post-mount-typecheck.txt`（17:26:52，0 字节，`.exit=0`）早于 `src/app/observation/WorkflowRoutePanel.tsx`（17:43:53）与 `src/app/m5/m5.css`（17:59:47）。`workbench-final-build.txt`（17:59:59）的命令是 `tsx tools/build-native-workbench-validators.ts --check && vite build && vite build --config vite.m5.config.ts`——vite 构建不做类型检查。

影响：冻结的 507 行面板与样式改动没有任何类型检查覆盖。（0 字节 + exit 0 本身是 `tsc` 成功的正常签名，不是异常；问题只在时间与覆盖范围。）

## 5. MINOR

| # | 位置 | 事实与影响 |
| --- | --- | --- |
| m1 | `src/mcp/mcp-server.ts` 头部注释 vs `:339`、`:255‑259` | 头部仍称 `tools/list` 是 protocol‑only、从不触碰 Host、暴露「精确白名单」。实际 `ListTools` 现在调用 `ensureHandshake()`，且该函数注释明确「结果从不保留」，即**每次** `tools/list` 都会向 Host 发一次 `instance` 读取；握手失败时静默只返回 24 个基础工具（`.then(canReuseRoutes, () => false)`），调用方无法区分「无路线能力」与「Host 不可达」。行为本身符合「增量发现依赖真实 Host」的设计，但注释已失真。 |
| m2 | `src/app/observation/WorkflowRoutePanel.tsx:233` | `answer.published ? … : …` 分支不可达：`agent-workbench-client.ts` 的 `saveWorkflowRoute` 在 `route.published` 时抛错，且存储层对新版本返回 `published:false`。面板用例也未覆盖该分支。 |
| m3 | `WorkflowRoutePanel.tsx` | 面板无法创建第一份路线：`template_id: null` 在 `WorkflowRouteSaveInput` 中存在但面板从不使用，首版必须由 MCP `narralens_workflow_route_save` 产生（实际流程确实如此，`actual-route-drafts.json` 由 `create-route-drafts.mts` 生成）。属能力边界，未在 UI 上说明。 |
| m4 | `WorkflowRoutePanel.tsx:161‑166`、`:203‑242` | 冲突后的重试必然再失败：`REVISION_CONFLICT` 后面板提供「重试保存修订」并复用同一 `idempotency_key`，但 `expected_version` 仍是屏幕上的旧版本；「重新读取路线」只 `setRoutes` 不刷新 `viewing`，必须再点一次单选才会拿到最新。面板用例用假 client 让重试成功（`workflow-route-panel.test.tsx:331‑351`），未覆盖真实语义。 |
| m5 | `contracts/agent-workbench-ui-v1.registry.json` | `availability.workbench.v1` 未列出四个路线操作，尽管它们在 `operation_allowlist` 中且已实现。 |
| m6 | `contracts/agent-driven-a.registry.json`（不在冻结清单内） | `deferred` 仍把 `workflow_template_draft/revise/validate/publish/deprecate` 标为 B blocked，与已部署的 `workflow.route.*` 不一致。 |
| m7 | `src/contracts/workflow-route-contract.ts` | `validate()` 每次调用都 `ajv.compile(schema)`，无校验器缓存（与 `agent-driven-validator.ts` 的缓存做法不一致）。 |
| m8 | `src/host/creative/workflow-template-store.ts` `decodeDefinition` | 每次读取都用模块级 `PERSONAL_PLAN.capabilities` 重新校验**已存**的图。若该常量将来收缩，历史版本会变成不可读（`CAPABILITY_UNAVAILABLE`），与「追加只读、历史版本复用」的目标存在前向兼容风险。 |
| m9 | `src/mcp/mcp-server.ts` CallTool | adjunct 分支先于 `route === null` 检查，且没有与 registry 工具名的重名保护。当前无重名，属潜在冲突面。 |
| m10 | `src/mcp/mcp-server.ts`、`agent-http-router.ts` | MCP 侧把 `AgentContractError` 压成通用 `INVALID_REQUEST 'Invalid workflow route request.'`，图拒绝的 `reason` 在 MCP 通道丢失；`routeGraphFailureMessages` 只映射 3 个 reason 且只在 `save` 时生效。 |

## 6. 已核对成立的项（无缺口）

- **冻结**：28/28 OK（见第 2 节）；7 个生成器输入 pin 与磁盘一致；`workbench-final-build.txt` 的 `--check` 在 17:59:59 实跑报「Verified static native workbench validators for 7 unchanged contract inputs」。
- **图的拒绝路径与固定能力**：`workflow-template-graph.ts` 字段集恰为 `{id, after, capabilities}`，1–16 节点，id 正则 `^[a-z][a-z0-9-]{0,31}$`，拒绝 accessor / 非 plain 原型 / symbol / 多余或缺失字段 / 非字符串项 / 重复项 / `node_id_duplicate` / `node_self_dependency` / `after_dependency_missing` / `capability_not_registered` / `dependency_cycle`，检查顺序固定（注册表参数 → 列表形状与规模 → 逐节点形状 → 关系 → 环），并返回冻结的独立快照。32 个用例与该顺序逐一对应。任一合法但非固定的图会被 `stageDigest` 钉死（`CAPABILITY_UNAVAILABLE 'Workflow route must preserve the registered short-film execution stages'`）。
- **所有者隔离 / 版本 CAS / 追加只读**：`personal_workflow_route_version` PK(owner, template_id, version)、`personal_workflow_route_publication` 带 FK，四个 BEFORE UPDATE/DELETE 触发器抛 `IMMUTABLE_WORKFLOW_ROUTE_VERSION` / `IMMUTABLE_WORKFLOW_ROUTE_PUBLICATION`；`save` 的 `expected_version` 必须等于 `#latest`，`template_id === null` 要求 `expected_version === 0`；`#read` 重新解码并重算摘要，不符即拒。存储层与幂等记录在 `revisions.atomic`（同连接 `BEGIN IMMEDIATE`）内原子。`PERSONAL_PLAN_DIGEST = 4359ab2f62a1fec87610dc02c9b13feb8177333f7638ad3e232339e80930311f` 与验收基线一致。
- **历史版本复用**：`parent_version = version === 1 ? null : version - 1`；集成用例在 v2 发布后精确读回 v1（`{...v1, published:true}`），存储层用例验证重开后两版仍在。
- **工作台是真通道、旧版只读**：面板默认折叠、首次展开才读列表；历史版本时 `isLatest` 关闭重点色选择、保存与发布按钮；发布请求携带屏幕上那一份的 `definition_sha256`，**从不自行重算摘要**；失败时保留屏幕版本。`#uiInvoke` 的 `workbench.v1` 分支显式拒绝 `workflow.route.prepare`，工作台无法准备运行。
- **时间线 / 状态机 / 任务 DB 权威**：重点色只改写 `rect`/`text` 的 `fill`；storyboard 用例以 `withoutLayer` 逐字节比对证明目标层之外的编译输出完全不变、其余场景与 `shots`/`subtitle_cues` 相等、输入不被修改。路线管理全链路 `countJobs()` 不变。
- **Coordinator 采用基于可信 UI 决策实际返回的 ID**：`approval_id approval_590a1780397340a1b2b7d4fd610b5fc3`、`impact_id imp_caed1842fe7440e3a499e85b7cbc328a`、`plan_sha256 f6382a569e46e816e74a0e4bc6c772dfc32b538997478b6f719f07fd7993be8e` 与 `sample-review-ui-decision.json` 逐字段一致；`gates[1].decision_id = review-decision-c6dc2994…` 一致；`applied.snapshot_id = e635cc20…` 与 `reviewed_impact.target_snapshot_id` 一致；`applied.source_digest = 27bfeb5c…` 与决策的 `output_digest` 一致。（新影响本身未独立读回，见 M5。）
- **真实草稿与发布**：两份候选确实来自同一来源 A（`8c224d8d9c51a6556e926ab642ed05bd8a2a65a6be917521e3afccb139ad3f7b`）：`route-e15f7c77…`（`evidence_first`）与 `route-5db197f7…`（`concept_first`）；仅前者发布，v1 amber（`6c01977d…`）→ v2 teal（`8e255c67…`），`starts_jobs: false`。实跑 Host generation 93 在 `cp-a0-r4+research-v1` 下通告 `workflow_route_reuse` v1 `available`。
- **测试可移植**：夹具 `nl007-pmi-storyboard-fragment.ts` 只用相对 JSON import，无 fs/env/绝对路径；storyboard 用例明确以「不读运行时源产物」为前提。`workflow-route-reuse.test.ts` 以 `process.execPath` + `require.resolve('tsx/esm')` 起真实 `StdioClientTransport`，无硬编码路径。
- **面板用例是唯一证据覆盖冻结字节的测试**：`route-panel-polish-tests.txt`（Start at 17:44:11，16 passed）晚于 `WorkflowRoutePanel.tsx`（17:43:53）与该用例文件（17:44:06）。最终构建（17:59:59）覆盖全部冻结前端字节。
- **错误码**：`workflow-route-contract.ts` 与存储层使用的 `ProductError` 码均在 `registry.errorMapping` 中存在。

## 7. 待最终媒体独审（不得由本报告宣布通过）

1. **正式 1080p 导出仍在进行**：`PROGRESS.json` 状态 `NL008_ADOPTED_FORMAL_EXPORT_RETRY_RUNNING`，attempt 2，checkpoint `frame_end_exclusive 1800 / plan_frames 4549`；首次由资源监督器以 `WSL_MEMORY_RESERVE` 终止（`generation93-resource-supervisor.jsonl`）。
2. **完整解码**：帧数、时长、52 条单行字幕、五个文件的校验值，以及无黑段/缺字/遮挡/断裂。
3. **同一语句时刻的图解截帧**：teal 重点色是否真实出现在 `scene-nl007-pmi / production / [1,2]` 的柱与数值文字上，旁白、字幕与数据是否对应（`verify-accent-frame.py` 已就位，**尚无结果文件**）。
4. **Windows 冷重开**：`verify-cold-reopen.mts` 存在，但 `reuse-cold-reopen-resource-stop.exit`（18:09）与 `reuse-delivery-check-resource-stop.exit` 表明冷重开被资源监督器打断，**尚无通过证据**。
5. **从已采用快照的正式再导出**，以及 owner 下载回执与新 Job/attempt。
6. **真实 Studio / native Ack**：`sample-coordinator-applied.json` 中 `native_ack = null`，`native_sync` 由 `pending` 变为 `unknown`，未取得 `native_sync=loaded` 的真实 Ack。
7. **人工验收**：所有 `human_acceptance` 均为 `false`。
8. **「活动中的 V1 Run 在 V2 发布后继续按 V1」**：`ACCEPTANCE_DESIGN.md:33` 明确列为**待测**。
9. **冷启动后 V1/V2、原 Run、B 的 V2 Run 与计数的逐字段比对**（`ACCEPTANCE_DESIGN.md:34`），以及跨进程 / API / UI 三类证据。
10. **本报告 M1/M2/M3/M6 的补跑结果**——它们属代码阶段，但在正式渲染结束后与媒体证据一并复核更经济。

## 8. 审查边界与可复核性

- 本报告所有时间戳取自审查当时的磁盘 `stat`；证据目录在审查期间仍有他人写入（例如 `build-acceptance-page.py` 18:30、`PROGRESS.json` 18:25），`PROGRESS.json` 在本报告之后可能变化。
- 未使用 README 或实现者摘要替代源码核对：所有判断均来自冻结清单内的源文件与证据目录内的原始日志；实现者摘要仅在第 6 节中作为「与源码一致的陈述」被交叉验证，未作为依据。
- 未创建子代理、未启动第二观察者、未运行任何测试或构建；`sha256sum -c` 是本次唯一执行的命令。
- 未收到 429，未触发停票交接。
