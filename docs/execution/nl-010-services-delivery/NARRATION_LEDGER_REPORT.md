# NL‑010 · 旁白提交恢复接缝（ledger）报告

工作树 `Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`（fe665c3）。用户 dirty 工作原样保留，未 reset / stash / 提交 / push，未改 main。

本轮按 MAIN 裁定：**只用现有 `RevisionStore` + `OperationIdempotencyStore`** 落地旁白专用 ledger，未新增数据库、表或第二个状态机；并按本票要求修订了上一轮新增的 `narration-provider.ts` / `draqiva-narration.ts`。未启动/停止共享 Draqiva / ComfyUI / 生产 Host，未做真实配音或渲染，未发送私有素材，未调用付费接口。

**本票不声明 Host 已使用适配器**：Host 接线、能力登记、配置来源仍属 MAIN，本轮未做。

---

## 1. 交付文件

| 文件 | 行数 | sha256 | 状态 |
|---|---|---|---|
| `src/host/media/narration-ledger.ts` | 221 | `5a87d61c687178981d1f33d002dd1d6db921391aeb0f1198916b8f9e753be4bf` | 本轮新增（生产候选） |
| `src/host/media/narration-provider.ts` | 210 | `375e75253b2d38ec01a02ab61373db24c8b8bfb2ee31378cc7e2d27060f4941d` | 上一轮新增，本轮**修订** |
| `src/host/media/draqiva-narration.ts` | 501 | `d1428dac5a8e4bf8f4aa692b55a30184fd971d31e307d9cad65226a64cbd9731` | 上一轮新增，本轮**修订** |
| `tests/agent-driven/media/narration-ledger.test.ts` | 235 | `33dbea2c2b2726b3ca995f1dd000ab6cb072ea91198e3f36bf8b1375910976ef` | 本轮新增 |
| `tests/agent-driven/media/narration-ledger-claim-worker.ts` | 22 | `33ba621ec144a4ff941d6067d9dd2be8fae973f6ff6ffdb794beb34aba138651` | 本轮新增（**测试用**子进程 worker，非生产） |
| `tests/agent-driven/media/draqiva-narration.test.ts` | 523 | `2d70bdef0c1ed40c4bd2f24101a793eb0f04204b77204cea3642b853384c2215` | 上一轮新增，本轮**修订**（见 §5 披露） |

未触碰任何既有生产接线、合同、注册表、Skill 或其它窗口文件。

---

## 2. ledger 实现（`narration-ledger.ts`）

- 两条**有命名空间的不可变 operation kind**（`narration-ledger.ts:31-32`）：
  `agent.v1:narration.submission.intent` / `agent.v1:narration.submission.receipt`，
  都落在**既有** `operation_idempotency(project_id, operation_kind, idempotency_key)` 主键上；`idempotency_key` 就是稳定生产工作单元 `work_unit_id`（不是 attempt 次数、随机值或新时间戳）。未新建库、未新建表、未引入第二个状态机（测试断言 `sqlite_master` 中没有任何名字含 `narration` 的表）。
- **独占领取**（`narration-ledger.ts:149-179`）：`claimIntent` 在 `revisions.atomic()`（`BEGIN IMMEDIATE`）里「读—判—插」；返回四态 `claimed | held | replay | conflict`。只有拿到 `claimed` 的一方才会去 POST；并发输家拿到 `held`（结果未知，禁止再发）/ `replay`（复用已知 task）/ `conflict`（同键异请求），或拿到受控 `NARRATION_LEDGER_BUSY`（另一连接持写锁时）。冲突判定复用 `OperationIdempotencyStore.assertSameRequest`，把它的 `HttpError(409, IDEMPOTENCY_KEY_CONFLICT)` 翻成端口态 `conflict`，不吞掉。
- **收据先核对再保存**（`narration-ledger.ts:181-208`）：`recordReceipt` 先要求意图存在（否则 `NARRATION_SUBMISSION_NOT_CLAIMED`），再要求 `request_digest` 与收据摘要一致（否则 `NARRATION_RECEIPT_MISMATCH`），已有收据时**永不覆盖**：完全相同则幂等无操作，不同则 `NARRATION_SUBMISSION_ALREADY_SETTLED`。
- **跨项目隔离**：`project_id` 由调用方作为可信上下文传入，不从旁白请求推导；同 `work_unit_id` 在两个项目下互不可见（已测）。
- **只存恢复所需事实与摘要**：意图存 `work_unit_id / provider / request_sha256 / voice_id / voice_reference_sha256 / model_revision / workflow_version / workflow_sha256`；**旁白正文不再写入共享库**（上一轮的 `request_json` 已从意图中移除），原私有 attempt 目录的 `request.json` 仍逐字节保留供复现。
- **持久性诚实**：`durability: 'durable'`；拒绝 `:memory:` 数据库（`NARRATION_LEDGER_NOT_DURABLE`），因为它退出即丢。
- 所有 ledger 失败都是受控错误（`NARRATION_LEDGER_BUSY` / `NARRATION_LEDGER_UNAVAILABLE` / `NARRATION_LEDGER_RECORD_INVALID`），不把原始驱动异常抛给调用方。

**端口形状变化（需 MAIN 知悉）**：`NarrationSubmissionLedger` 由上一轮的异步 `readIntent/recordIntent/readReceipt/recordReceipt` 改为**同步** `claimIntent(intent): NarrationClaim` / `recordReceipt(receipt): void` —— 因为 `RevisionStore.atomic` 与 `OperationIdempotencyStore` 都是同步 API，异步包装会破坏「领取与插入在同一事务内」的原子性。

---

## 3. 适配层修订点（`draqiva-narration.ts`）

1. `key` → `work_unit_id`（稳定生产工作单元）；请求摘要仍为提交体 sha256。
2. **领取位置**（`:338`）：改为「健康/ComfyUI/声档与用途校验之后、POST 之前」，因为意图必须记录**真实绑定事实**（`voice_reference_sha256` / `model_revision` / `workflow_version` / `workflow_sha256`）。POST 之后的任何失败仍然一律 `NARRATION_SUBMISSION_OUTCOME_UNKNOWN`，**永不自动重发**；非 202 仍按不确定处理（上游 `tasks.py` 在 `comfy.submit` 之前就写台账，错误响应也可能已建出 FAILED 任务，无服务端可判定信号前不放松）。
3. **用途授权改为精确匹配**（`:326`）：服务档案公布的 `authorization_scope` 修剪首尾空白后必须**精确等于**已配置授权用途；不再做子串推断。原先的 `NARRATION_VOICE_SCOPE_MISMATCH` 更名为 `NARRATION_VOICE_PURPOSE_MISMATCH`。
4. **replay 绑定核对**（`:355`、`:360`）：重放时用记录意图与当前服务事实比对——声音参考摘要变化 → `NARRATION_REPLAY_VOICE_CHANGED`；模型/工作流版本或摘要变化 → `NARRATION_REPLAY_BINDING_CHANGED`。两种情况都**不再 POST**，也**不把旧任务当作新绑定的结果**。
5. **公开错误卫生**：不再把上游自由文本（`error.message`）、旁白正文或私有路径放进任何公开消息；只保留 HTTP 状态与**受限形状**的服务码（`/^[A-Za-z0-9_.-]{1,64}$/`），并给出定位与下一步。上游无法识别为安全标签的值一律不引用（模型版本、任务状态同样处理）。
6. 收据仍固定 `human_voice_quality_accepted: false`；失败写 `failed.json`（`usable_asset: false`）。

错误码集合变化：移除 `NARRATION_SUBMISSION_REJECTED`（非 202 一律归入 `NARRATION_SUBMISSION_OUTCOME_UNKNOWN`）；新增 `NARRATION_VOICE_PURPOSE_MISMATCH`、`NARRATION_SUBMISSION_NOT_CLAIMED`、`NARRATION_SUBMISSION_ALREADY_SETTLED`、`NARRATION_REPLAY_VOICE_CHANGED`、`NARRATION_REPLAY_BINDING_CHANGED`、`NARRATION_RECEIPT_MISMATCH`、`NARRATION_LEDGER_BUSY`、`NARRATION_LEDGER_UNAVAILABLE`、`NARRATION_LEDGER_RECORD_INVALID`。

---

## 4. 测试与实测命令 / 退出码

| 命令 | 退出码 | 结果 |
|---|---|---|
| `npx vitest run --config vitest.config.ts tests/agent-driven/media/narration-ledger.test.ts` | **0** | 8 tests 全绿 |
| `npx vitest run --config vitest.config.ts tests/agent-driven/media/draqiva-narration.test.ts` | **0** | 16 tests 全绿 |
| `npx vitest run --config vitest.config.ts tests/agent-driven/media/{personal-media-cli,personal-download,download,media-process-policy,personal-outline-plan}.test.ts` | **0** | 5 files / 30 tests 全绿（相邻回归） |
| `npx tsc --noEmit`（全项目） | **2** | 1 处错误：`tests/agent-driven/product/delivery-card-handoff.test.tsx(74,64) TS2540` —— **不在本票任何文件内**，未修（见 §6） |
| `npx vitest run --config vitest.config.ts tests/agent-driven/media`（整目录） | **NOT_RUN（已中止）** | 见 §6 |

**ledger 用例覆盖（本票点名的四类）**：
- 关闭重开同一临时 SQLite：领取→收据→`close()`→同路径重开→`replay`；未结算的领取重开后仍是 `held`。
- 两个连接并发：4 个**独立进程**各开自己的连接同时抢同一工作单元（`narration-ledger-claim-worker.ts`，用 `node_modules/.bin/tsx` 启动）→ 恰好 1 个 `claimed`，其余为 `held`/`busy` 的受控退出，库里只有 1 行；另有「另一连接持 `BEGIN IMMEDIATE` 写锁」用例 → 领取得到受控 `NARRATION_LEDGER_BUSY`，**不会被报成已领取**。
- 任务已受理 / 结果未知：收据存在 → `replay`（复用已知 task）；收据缺失 → `held`（禁止再发）；收据不属于该领取 → `NARRATION_RECEIPT_MISMATCH`；不同任务收据 → `NARRATION_SUBMISSION_ALREADY_SETTLED`（不覆盖）；无领取写收据 → `NARRATION_SUBMISSION_NOT_CLAIMED`。
- 同键异正文 / 不同项目：同 `work_unit_id` 不同请求摘要 → `conflict`；同 `work_unit_id` 在另一 `project_id` → 独立 `claimed`，互不影响。
- 另：只存恢复事实（断言共享库 JSON 不含旁白正文、两个 kind、复用既有表、无 narration 表）；`:memory:` 被拒；无受信 project 被拒。

**适配层用例**：16 条，含上一轮的 14 条（按新端口改写台账替身）加：精确用途匹配（句子中提及不算、扩展名不算、空白修剪后相等可接受）、replay 声音参考变更 / 模型工作流绑定变更（且 `posts` 仍为 1）、公开消息不含正文/私有路径/上游自由文本。全部使用 loopback `node:http` fixture 与合成 PCM WAV，未启动任何共享服务、未做真实配音。

---

## 5. 需要披露的改动

1. **`tests/agent-driven/media/draqiva-narration.test.ts` 被修订**（本票允许修订的两个源码文件之外）：台账替身从异步文件实现改为符合新同步端口的**文件替身**（`flag:'wx'` 独占创建），并新增/改写断言。生产台账的并发与持久性由 `narration-ledger.test.ts` 单独验证；适配层测试**没有**用生产 ledger，因此「适配层 + 生产 ledger」的组合本轮未跑（见 §6）。
2. 新增测试 worker `narration-ledger-claim-worker.ts`（仅测试使用，不进生产）。
3. 上一轮报告（`DRAQIVA_ADAPTER_REPORT.md`）中的 `readIntent/recordIntent` 端口、意图里的 `request_json`、子串用途判定、上游自由文本进公开消息等描述**已失效**，以本报告为准。

---

## 6. 未验证项（NOT_RUN）与已知失败

- **真实 Draqiva / CosyVoice3 生成：NOT_RUN**（本票禁止；未启动共享服务，未做真实配音或渲染）。
- **适配层 + 生产 ledger 的端到端组合：NOT_RUN**（两个文件各自跑绿，但没有一个用例把 `synthesizeDraqivaNarration` 直接接到 `NarrationSubmissionLedgerStore` 上；接线属 MAIN）。
- **整目录 `tests/agent-driven/media` 全量：NOT_RUN（已中止）** —— 命令启动后 600s 未结束并转入后台，输出被 `tail` 缓冲因此期间无可见输出；约 23 分钟后我主动 `TaskStop` 停止，随后 `ps` 确认**无残留 vitest 进程**（0 个）。该目录下含其它窗口新增的多个 untracked 测试，疑似其中某条长时间挂起；**未定位到具体用例**，本轮不猜测。
- **`tests/agent-driven/media/offline-guard.test.ts`：本轮未跑**（上一轮已记录为与本票无关的既有失败）。
- **`npx tsc --noEmit` 退出码 2**：唯一错误在 `tests/agent-driven/product/delivery-card-handoff.test.tsx(74,64)`，不在本票文件内；本票 6 个文件无类型错误。成因未查（工作树内存在其它窗口的 dirty 改动，如 `src/app/observation/DeliveryCard.tsx`），**未修**。
- 上游行为漂移未探测：本轮结论仍基于阅读相邻 Draqiva 仓库当前字节（`openapi.json` 标注 `0.2.0`）。
- 未做独立外审，未签任何阶段 PASS；真实服务验收仅 MAIN 可签。
- 本轮**未遇 429**。

---

## 7. OPEN / 需 MAIN 裁决

1. `work_unit_id` 的来源：本轮只要求调用方传入稳定值，未绑定到 Job/attempt 身份；是否由 Host 从既有 Job 边界派生，由 MAIN 定。
2. 领取发生在健康/声档校验之后（为记录真实绑定事实）：这意味着「服务不可达」时不会留下领取记录，重试安全；代价是并发输家可能已经做过只读探测。是否接受，MAIN 裁决。
3. 非 202 一律「结果未知」是否保持（本轮保持，最保守）。
4. 是否需要为上游孤儿任务提供可见性。
5. `tests/agent-driven/media` 整目录挂起的归属（非本票）与 `delivery-card-handoff.test.tsx` 的类型错误归属（非本票）。
