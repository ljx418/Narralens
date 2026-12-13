# NL‑010 · 交付说明接入工作台 — PACKAGE_INTEGRATION_WORKER_REPORT

## lane / release / wave / ticket / contract_sha

- lane：MEDIA 交付包装（`src/host/delivery`）＋ 本票授权的工作台接线（`src/host/agent-driven/creation-application.ts`、`src/app/*`、`contracts/agent-workbench-ui-v1.registry.json`）。同目录 Codex 负责设计与验收，MAIN 负责公共合同、Host 路由、Job/快照、不可变交付目录与集成。
- ticket：`docs/execution/nl-010-services-delivery/PACKAGE_INTEGRATION_TICKET.md`（本票）。`SERVICE_*` 属另一窗口，本票未等待、未触碰。
- dispatch：`ctx_e84bdb3e9fa9` / `task_97bd2f9237ff` / terminal `term_c23063c248e1c59675ed2af96adf379d`。
- 裁定：MAIN `msg_4d895f78ebe5`（方案 C）。本票按裁定实现，**以裁定替换票据原 GET 方案**。
- contract_sha（工作树字节，本票未修改 a/v1 冻结合同）：
  - `contracts/agent-driven-a.schema.json` = `08bbcfbe53afb58bbfe44507006dd3f1317258ae18967672a330961e592a90cb`
  - `contracts/agent-driven-a.registry.json` = `05f29d947ec65398fee37851a583afc781adc87d6b7d382b1da45eb46f80dc4f`

## repo / branch / base_sha / HEAD / status

- repo：`/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`（worktree）
- branch：`agent-driven/main-a-integration`
- HEAD：`fe665c32c491d2acc526fa4f05d334e58e436841`
- status：入场时工作树已有大量用户 dirty 工作。本票**未** reset / stash / 覆盖 / 提交 / push / 合 main。

## 实际路由与裁定（为什么不是 GET）

票据原方案是 `GET /api/ui/v1/projects/:projectId/deliveries/:jobId/handoff`。实测这在真实工作台上不可达，已按票据要求先报 MAIN（`msg_dd97b824c483`），MAIN 裁定为方案 C：

- 工作台由 Gateway 提供，Gateway 只放行两条别名（`POST /narralens/api/ui/call`、`GET /narralens/api/ui/review-media/:ref`），`/api/ui/v1/...` 不在 `ALLOWED_READS` 内，浏览器直接读 Host HTTP 会被 Gateway 白名单拒绝。
- 因此改为**只新增 `workbench.v1/delivery.handoff.read` 只读操作**，复用既有 Gateway UI RPC、工作台会话与项目/任务归属链；无 Host GET、无额外 Gateway HTTP 别名，**暴露面计数不变**（31 frozen + 7 reviewed adjunct + 2 Gateway），不进入 `agent.v1`/MCP。

## changed_paths

| 路径 | 变更 | SHA256 |
|---|---|---|
| `src/host/delivery/creator-handoff.ts` | 新增（本票在首段文件上追加 `readCreatorHandoffNote` / `HANDOFF_NOTE_MAX_BYTES` / `CreatorHandoffNote`） | `8555f18f860d071a0d0d4134026c99750a71baed7f920eebd344e5b2ef07818a` |
| `tests/agent-driven/media/creator-handoff.test.ts` | 新增（本票追加 9 例 reader 用例，26→35） | `3da7f368bcea9869e17d13ac22927f20dda3861e96f18c9bed770b9d5f705e81` |
| `src/host/agent-driven/creation-application.ts` | 修改：`#uiInvoke` 的 `workbench.v1` 分支新增 `delivery.handoff.read` | `a8d5510463a46e72c989272686d4e5e7d7ffe24038500befffdcc7753cb888f7` |
| `contracts/agent-workbench-ui-v1.registry.json` | 修改：allowlist + availability + `delivery_handoff_read` 说明块（`counting` 未动） | `0f5463b9e437c0505d2fb119ae59ff2419fd8a438d8e22d564f0bc2970cc623f` |
| `src/app/agent-workbench-client.ts` | 修改：`DeliveryHandoffNote` 类型 + `readDeliveryHandoff` | `ed582afc9ebabc28441b12d8347a91a1ee571c367cb19f2bed2fde06bd5d9a78` |
| `src/app/observation/DeliveryCard.tsx` | 修改：ready 时"下载交付说明"（Blob `.md`），错误与过期响应处理 | `8ca657b121bb5b0279a4721e8a35aaca5d74518a0e58af16069ef7b4043d8534` |
| `tests/agent-driven/product/delivery-card-handoff.test.tsx` | 新增（4 例） | `6a0d5d41e3ff9f7c39660e76d744880e1c6376911a7f183c110406e5e4dd28cf` |
| `tests/agent-driven/integration/delivery-handoff-ui.test.ts` | 新增（真实 Gateway + 真实 ready 交付，1 例 8 组断言） | `66f95bf2161432803e662ae3d1ff9d7f77188cdc1b297780532f55a2813648a5` |
| `tests/agent-driven/bridge/mcp-registry.test.ts` | 修改：路由库存期望加 `delivery.handoff.read`（该文件入场时已是用户 dirty，本票只加一行） | `15b7a52f6e310ff8c167997110ec3613cb41acfe0c7b36366c57b7bb7184b53f` |

说明：`PACKAGE_WORKER_REPORT.md` 中 `creator-handoff.ts` 的行数/SHA（498 / `13af4f04…`）已被本票更新为 582 / `8555f18f…`；其余内容未变。

## prohibited_path_check（实际核对）

- 未修改 a/v1 冻结合同（`contracts/agent-driven-a.*`、`src/contracts/*`）；本票只**调用**既有 `validateAgentDefinition` / `validateDeliveryManifest`。
- 未新增 Host HTTP 路由、未新增 Gateway 别名、未改 `GATEWAY_UI_EXPOSURE_COUNTING`；`gateway_routes` 仍为 2 条。
- 未新增 Job、未新增状态表、未改发布流程；未改 `published-package-store.ts`、`qc.ts`、`manifest.ts`、`package-layout.ts`、`download.ts`、`delivery-service.ts`、`created-delivery-http.ts`、`agent-http-router.ts`。
- 未触碰 `SERVICE_*` 文件、在线 Host 或发布记录；未跑长片/整库渲染（测试媒体为既有 320×180 / 60 秒本地诊断信号）。
- 未 reset / stash / commit / push / 改 main。

## 实现要点

1. **同一个真实 reader。** `delivery.handoff.read` 调用 `this.#render.read(projectId, jobId, principal.principal_id)`——即 `agent.v1/delivery.read` 用的那一个；归属由它判定，本操作不引入第二权威。
2. **输入只有 `job_id`。** 项目、principal、owner session 全部来自 UI delegate；Host 侧要求键集恰为 `{job_id}` 且符合既有 id 模式，否则 `INVALID_REQUEST`。浏览器发路径/清单/摘要一律被拒。
3. **非 ready / 不归属 = NOT_FOUND，且无附件。** `delivery.state!=='ready'`、记录与请求的 job/project 不符、handoff 无可取得附件，全部 `NOT_FOUND`；404 响应体是既有 `Error` DTO，不含 markdown。
4. **有界。** `HANDOFF_NOTE_MAX_BYTES = 65536`；超界返回 `PAYLOAD_TOO_LARGE`（413）而**不截断**——截断会丢质检事实却看起来完整。
5. **不泄露。** 响应只有 8 个键（`format/project_id/job_id/snapshot_id/delivery_id/filename/markdown/handoff_digest`），**不含** `download_ref`、不含 handoff 本体；markdown 经 `redactPublicText`。
6. **不宣称计划中的文件可下载。** 补充文件仍进 `not_obtainable`，说明中保持"未随本说明提供的补充文件"标记。
7. **UI 侧。** `DeliveryCard` 仅在 `state==='ready'` 时露出按钮；`client.readDeliveryHandoff` 走 `workbench.v1` + 严格响应校验；Blob `text/markdown;charset=utf-8` 以 `delivery-handoff-<jobId>.md` 保存；换项目/任务时 `generation` 与 AbortController 双重丢弃过期响应；MP4 下载路径未改。

## actual_commands + exit + 计数

均在 `Narralens-agents/main-integration` 下执行，Headless、无外部网络、无付费调用：

| 命令 | exit | 结果 |
|---|---|---|
| `vitest run tests/agent-driven/integration/created-native-entry.test.ts`（入场基线） | 0 | 4 passed（39.26s） |
| `vitest run tests/agent-driven/integration/personal-production-delivery.test.ts`（真实发布链基线） | 0 | 1 passed（251.48s） |
| `vitest run tests/agent-driven/media/creator-handoff.test.ts` | 0 | 35 passed（26 首段 + 9 本票） |
| `vitest run tests/agent-driven/product/delivery-card-handoff.test.tsx` | 0 | 4 passed |
| 同上，**反向对照**：临时去掉过期响应守卫后复跑 | 1 | 1 failed（`drops an answer that arrives after the Job changed`），证明该用例非空转；随后从副本还原并复跑 4 passed |
| `vitest run tests/agent-driven/bridge/mcp-registry.test.ts`（加库存前） | 1 | 1 failed / 40 passed（路由库存精确列表） |
| `vitest run tests/agent-driven/bridge/mcp-registry.test.ts`（加库存后） | 0 | 41 passed |
| `vitest run tests/agent-driven/integration/delivery-handoff-ui.test.ts` | 0 | 1 passed（252.62s） |
| `vitest run`（9 个受影响/邻近套件合并） | 0 | 9 files / 181 tests passed |
| `vitest run tests/agent-driven/integration/created-native-entry.test.ts`（Host 改动后复跑） | 0 | 4 passed |
| `./node_modules/.bin/tsc --noEmit`（最终） | 0 | 无输出 |

一次中间 `tsc` 运行曾报两类错误：(a) 我在 `delivery-card-handoff.test.tsx` 的一处 `readonly` 声明错误——已修；(b) `tests/agent-driven/media/draqiva-narration.test.ts` 的多处错误——该文件是**并行写入者**在 12:43 新增的未跟踪文件，不属本票范围，本票未触碰；最终 `tsc` 为 0。

## 真实 Gateway 请求的证据（`delivery-handoff-ui.test.ts`）

真实链路：真实 Host → 真实注册 personal 流水线跑到已发布交付包 → 真实 `/api/ui/v1/projects/:id/native-open` → Gateway `/narralens/session/exchange` 铸造独立 UI cookie + UI CSRF → `POST {gateway}/narralens/api/ui/call`。

| 断言组 | 实测 |
|---|---|
| 成功 | 200；`narralens.delivery-handoff-note@1`；project/job/snapshot/delivery_id 与真实交付一致；`handoff_digest` 64 位十六进制；键集恰为 8 个 |
| 中文与内容 | 含 `## 可取得的附件`、`## 质检结论`、`320×180`、摘要 |
| 不泄露 | 整包 JSON 不含 `download_ref`、不含临时根路径；markdown 不含 `Bearer`、不含盘符路径 |
| 可重复 | 同一请求两次，响应 `toEqual` |
| 未授权 | native cookie+native proof → 401；无 cookie → 401；无 proof → 401；错 proof → 401；错 Origin → 403 |
| 不是 agent.v1 / 不是别的操作 | `agent.v1 + delivery.handoff.read` → 400；`workbench.v1/delivery.handoff.write` → 400；信封多字段 → 400 |
| 浏览器只能给 job_id | 加 `project_id`(本项目) → 400；加 `project_id`(他项目) → 403（Gateway 拦）；加 `manifest` → 400；加 `sha256` → 400；只给 `path` → 400；非法 id → 400；`{}` → 400；`[]` → 400 |
| 越权 / 非交付 | 他人任务 id → 404 `NOT_FOUND`；真实但非交付的 `assemble_draft` 任务 → 404 `NOT_FOUND`；两者响应体均无 `markdown`。外部 principal 请求 native-open → 404（根本拿不到 UI 会话） |
| 既有行为保持 | `delivery.read` 仍 200 且 `ready/passed`；MP4 下载仍 206、ETag 仍为 media sha256；读说明后 `activeCommit` 不变（不产生新 revision） |

## NOT_RUN

- 全仓测试套件、`pnpm check`、Vite 构建、真实浏览器点击下载（票据未要求；按 CLAUDE.md 重型/全量须 MAIN 资源预约）。
- 真实"非 ready 交付"的 Gateway 层 404：模块层已穷举 `preparing/blocked/failed`，Gateway 层只用真实但非交付的任务 id 证明了 404 语义。
- 真实跨项目越权（第二个真实项目）：本票用"非本 principal 的任务 id"与"外部 principal 拿不到 UI 会话"两条证明，未建第二个项目。
- L2/FS/L3、独立外审、阶段验收、人验：本票**不自签**。

## limitations / integration_required

1. supplement 仍无角色、无下载路径，说明中保持"未随本说明提供"标记；让它成为可取得附件需要公共合同变更（MAIN 单写入）。
2. `redactPublicText` 是模式匹配而非完备密钥识别；公用说明仍应按"不得外发"对待。
3. 集成接线点位于 MAIN 持有的 `creation-application.ts`（`#uiInvoke`）与 `contracts/agent-workbench-ui-v1.registry.json`（MAIN-Codex owner）；本票按裁定授权范围修改，需 MAIN/Codex 复核。
4. 接线后需由 MAIN 重跑真实组合链并做未参与者独立复核。

## declaration_ceiling / next_allowed_action

- 声明上限：**真实 Gateway 链路在本机临时环境实跑通过（L1 + 真实 Host/Gateway/发布链单例）**；不代表全仓、V1、人验或跨项目越权矩阵通过。
- 未做：独立外审、阶段验收、人验，均 `REVIEW_PENDING`。
- 下一步允许动作：交同目录 Codex 只读复核（未参与者），由 MAIN 决定集成与 supplement 增量是否立项。
- 429：本票全程未收到 429，未停票。
