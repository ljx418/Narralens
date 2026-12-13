# NL-010 · 工作台旁白候选入口 — WORKER_REPORT

## lane / dispatch / HEAD

- lane：PRODUCT（`src/app/**`）＋ 聚焦测试。本票只改 UI 与客户端相关代码；Host 侧 `narration.candidate.prepare` 早已接线，本票未改 Host、合同或注册表。
- dispatch：`ctx_76fce1c39c72` / `task_ee640c976665` / terminal `term_df8d5388f402fa215f9b77f01a26ea32`。
- repo：`/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`（worktree），branch `agent-driven/main-a-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。
- status：入场时工作树已有大量 dirty 工作（其他 lane）。本票未 reset / stash / commit / push / 改 main。

## changed_paths

| 路径 | 变更 | SHA256 |
|---|---|---|
| `src/app/observation/NarrationCandidateEntry.tsx` | 新增（折叠入口组件 + 规范化/稳定工作键/未知判定） | `eea9486e17e4b0f401bafb9d820cfa471cd3a5379237c92518a3b8cd8cb96797` |
| `src/app/observation/LocalAssetRegistrationPanel.tsx` | 修改：新增可选 `narration` 属性，在素材区内渲染该入口（放在「已登记素材」之前） | `b3593da53451be0ce93344e0d09e2d3c12baaadf5d77cc62d0ae2028e90c19ae` |
| `src/app/observation/index.ts` | 修改：导出新组件与三个纯函数 | `758e7f550d4c603bc25fe29b03296c7e6187c52886be78f971fcebc5ed7faf2b` |
| `src/app/m5/M5Panel.tsx` | 修改：向素材区传入 `narration`（projectId / commitGeneration / 复用 `uiClient.prepareNarrationCandidate` / 引导刷新候选与清单） | `8a04fc4ab08fccfb1c95dc228e9652187c5e246141ea32fce0d192df41250293` |
| `tests/agent-driven/product/narration-candidate-entry.test.tsx` | 新增（11 例，happy-dom，固定响应） | `aa60efb7395ea09c711bc8557d3879975a5903dc39517e966ee65ea2111f1f79` |

未改动：`src/app/agent-workbench-client.ts`（复用既有 `prepareNarrationCandidate` 与 `NarrationCandidate`）、`contracts/*`、`src/host/**`、注册表、Gateway 别名与暴露计数。

## 实现要点

1. **稳定工作键 = 规范化实际请求内容。** `normalizeNarrationText`（CRLF/CR→LF、NFC、去首尾空白）之后对**实际发送的那段文本**做 SHA-256，`narration-<64 hex>`（73 字符，符合既有 `work_unit_id` 模式）。键只由内容决定：没有计数器、没有随机数、没有时钟，因此同一句重试、刷新后重打、网络异常后重试都是同一个键。改一个字符就是另一个键。
2. **结果不明明确禁止重发。** `PROVIDER_RESULT_UNKNOWN`（428）以及**任何不是 Host 明确回答的失败**（传输失败、回答不合规）都判定为结果不明：该键被冻结，按钮禁用并写明"禁止重发"。冻结键写入 `localStorage`（按 project 分组），刷新后仍禁止。文本变化后键随之变化，按钮文案为"创建新候选（新工作键，不是重试）"，且不出现"继续读取"按钮——新键不会被当作重试。
   唯一例外是客户端**发送前**的 `INVALID_NARRATION_CANDIDATE_REQUEST`（请求根本没发出），按明确失败处理。
3. **pending 继续读取同一任务。** 继续按钮发送的是**已提交的那一句文本与同一个键**，不是输入框里现在的文本；文本已改动时界面明说"继续读取的是已提交的那一句"。
4. **异步返回绑定当前项目/提交代次。** 每次调用捕获 `projectId + commitGeneration`；回答到达时若 token、代次或 AbortSignal 已变则整体丢弃（不显示、不冻结）。项目或提交代次变化时清空屏幕状态、取消在途请求。commitGeneration 由 M5Panel 取 `r{revision}.c{control_revision}`。
5. **成功只引导、不采用、不自签。** ready 时展示实测时长（`duration_seconds`）、合成标识（`recording_origin: synthetic` + `kind: audio` + "人工音质未确认"）、可定位文件名（`relative_path`）、字节与内容摘要；文案写明"不会自动采用，也不会替你声明任何权利"，并提供"刷新候选与清单"按钮跳回既有受控候选清单由操作者自行确认与声明。入口自身不含任何登记/采用调用。
6. **失败不显示候选。** 拒绝按 Host 的 code 如实呈现（`CAPABILITY_UNAVAILABLE` 写明"当前服务未开启"），`[data-nl-narration-ready]` 不出现。
7. **默认关闭。** 未配置时 Host 仍回 503 `CAPABILITY_UNAVAILABLE`；本票无真实配音、无渲染、无重型操作。

## actual_commands + exit + 计数

均在 worktree 内执行，Headless、无外部网络、无付费调用：

| 命令 | exit | 结果 |
|---|---|---|
| `vitest run tests/agent-driven/product/narration-candidate-entry.test.tsx`（最终） | 0 | 11 passed |
| 同上，**反向对照**：临时去掉"代次/项目"丢弃守卫后复跑 | 1 | 2 failed（`drops an answer that arrives after the project changed`、`… after the commit generation moved`），证明两条丢弃用例非空转；随后从副本还原（SHA 与还原前一致）并复跑 11 passed |
| `vitest run …/narration-candidate-entry.test.tsx …/local-asset-registration.test.tsx …/delivery-card-handoff.test.tsx` | 0 | 3 files / 28 tests passed |
| `vitest run …/narration-candidate-entry.test.tsx …/local-asset-registration.test.tsx …/delivery-card-handoff.test.tsx …/observation-ui.test.tsx`（最终合并） | 0 | 4 files / 123 tests passed |
| `./node_modules/.bin/tsc --noEmit`（最终） | 0 | 无输出 |
| `vitest run tests/architecture/m2.1-fitness.test.ts tests/architecture/m2.2-fitness.test.ts` | 1 | 4 failed / 152 passed —— **与本票无关**：违例文件为 `src/app/agent-workbench-client.ts`（`../host/creative/workflow-template-store.js` 类型导入）、`src/app/observation/WorkflowRoutePanel.tsx`、`src/contracts/workflow-route-contract.ts`、Host 侧 `research-template-schema.ts` 等，属其他 lane 的在途 dirty 工作；本票四个改动文件均不在违例列表中 |

## 已有交付下载行为

`tests/agent-driven/product/delivery-card-handoff.test.tsx`（4 例）与 `local-asset-registration.test.tsx`（13 例）复跑全绿，本票未触碰 `DeliveryCard.tsx` 与 MP4 下载路径。

## NOT_RUN

- 全仓测试套件、`pnpm check`、Vite 构建、真实浏览器点击（票据未要求；按 CLAUDE.md 重型/全量须 MAIN 资源预约）。
- 真实 Gateway / 真实 Host 链路：本票按"仅 UI + 客户端 + 聚焦测试"执行，全部为固定响应；未发起任何真实 `narration.candidate.prepare`。
- M5Panel 的接线（`narration={{…}}`）无自动化覆盖，仅由 `tsc --noEmit` 与组件级挂载用例间接保证。
- L2/FS/L3、独立外审、阶段验收、人验：本票**不自签**。

## limitations / integration_required

1. 冻结键存在 `localStorage`（`narralens.narration-unknown-work-units@1`，每项目保留最近 32 个）：换浏览器/清存储后前端不再记得冻结，但 Host 的持久账本仍保证同一 `work_unit_id` 不会二次提交。
2. `localStorage` 不可用时冻结只在本次会话有效（代码注释已如实说明），不会静默声称已持久。
3. `commitGeneration` 取 `projection.revision/control_revision`；若 MAIN 认为"提交代次"应以 `context.snapshot_id` 为准，接线点是一行。
4. 入口位于既有素材区（`LocalAssetRegistrationPanel`）内，属 PRODUCT 面板；MAIN/Codex 需复核挂载位置与文案。

## declaration_ceiling / next_allowed_action

- 声明上限：**L1 组件级（固定响应）在本机实跑通过**；不代表真实 Host/Gateway、全仓、V1 或人验通过。
- 未做：独立外审、阶段验收、人验，均 `REVIEW_PENDING`。
- 下一步允许动作：交同目录 Codex 只读复核（未参与者），由 MAIN 决定真实链路验证与接线复核。
- 429：本票全程未收到 429，未停票。
