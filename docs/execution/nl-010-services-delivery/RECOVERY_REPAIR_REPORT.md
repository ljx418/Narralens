# RECOVERY_REPAIR_REPORT — NL-010 复审修复 · 同键对账与工作台恢复

任务 `task_edf8584e99f8` / 派单 `ctx_d961a249e721` / 终端 `term_a859b6b9229462b8c23f7e93b36da7d3`。
工作树：`/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`（未做任何 git 写入：无 commit / push / reset / stash，用户 dirty 工作原样保留）。

本报告只覆盖本票范围。**不自签独立外审，也不声明任何阶段 PASS。**

## 1. 做了什么

### 1.1 只读同键对账 `workbench.v1/narration.candidate.read`（新增）

- `src/host/media/narration-ledger.ts`：抽出模块级 `guardLedger`，并新增
  `readNarrationSubmissionState({revisions, project_id, work_unit_id})` →
  `{state:'unrecorded'|'awaiting_receipt'|'accepted', request_sha256}`。
  - 先查 `sqlite_master` 确认 `operation_idempotency` 是否存在；**不存在即 `unrecorded`，不建表**（构造 `OperationIdempotencyStore` 会发 `CREATE TABLE IF NOT EXISTS`，那是一次写入，只读路径因此不构造它）。
  - intent 与 receipt 在**同一次延迟事务（`BEGIN`）内同视图读取**，因此不会出现「先看无 receipt、后看有 receipt」的撕裂；读事务不取写锁，另一连接持 `BEGIN IMMEDIATE` 时仍能回答。
  - receipt 存在而 intent 缺失 ⇒ `NARRATION_LEDGER_RECORD_INVALID`，**绝不**回答 `unrecorded`；intent 存在而 receipt 缺失 ⇒ `awaiting_receipt`；两者都在 ⇒ 校验摘要与形状后 `accepted`。
- `src/host/media/narration-candidate.ts`：新增 `readNarrationCandidateStatus`，回答固定六字段
  `format / project_id / work_unit_id / state / next_action / configuration_generation`，
  `next_action` 为 `restart_same_work_unit | read_again | resume_same_work_unit`。
  **无旁白内容、无 voice/model/purpose、无上游 task/prompt id、无私有路径**；不接触服务、无任何写入。
- `src/host/agent-driven/creation-application.ts`：新增 `narration.candidate.read` 分支，输入必须**恰好**是 `{work_unit_id}`（字符串），工程/所有者来自可信 UI delegate；先 `assertOwner` 再读。
- `contracts/agent-workbench-ui-v1.registry.json`：`workbench.v1` 白名单与 availability 增加该操作，并加 `narration_candidate_read` 说明块；counting 块未改。

### 1.2 安全原因枚举与「已知终态才给新键」

- `NarrationCandidateReason`（8 值，冻结）：`operation_not_configured` / `service_unreachable` /
  `authorization_or_binding_refused` / `recorded_task_terminal` / `candidate_publication_refused` /
  `request_refused` / `ledger_unavailable` / `outcome_unknown`。
- 原因通过 **Host 自己的 message 前缀 token** 送出：`[narration_reason=…]` 与（仅在有证据时）`[narration_successor=…]`，正文是一句 Host 自写的中文安全句，**不回传 provider 自由文本**。
  - 之所以走 message：冻结 Error DTO 是 `additionalProperties:false`，而共享 `GatewayApiClient` 会丢掉 `next_actions`；`GatewayApiClient` 属于另一窗口文件，本票未改（见 §5 OPEN-1）。
- 继任键 `mintSuccessorWorkUnit` 只在 `readNarrationSubmissionState(...).state === 'accepted'`（**已有 receipt，即结果已知**）且错误属于 `NARRATION_TASK_FAILED / NARRATION_TASK_NOT_FOUND / NARRATION_REPLAY_VOICE_CHANGED / NARRATION_REPLAY_BINDING_CHANGED` 时签发；读账本失败则不给继任键。`outcome_unknown` **永不**给继任键、也**不允许改后缀规避**。`unrecorded` 是「claim 先于 POST 且已落盘」的正面证据，才允许用原键重新开始。

### 1.3 授权重检（不可逆提交前 / 发布前）

`prepareNarrationCandidate` 新增可选 `authorize(phase)`；`#narrationCandidate` 传入重检 `trusted_ui` + `assertOwner` 的闭包：
- `submission`：挂在 ledger 的 `claimIntent` 代理上，即**不可逆上游 POST 之前**；
- `publication`：紧邻 `publishCandidate` 之前。
授权错误按原 wire code 原样抛出（不被包装成旁白拒绝），已送出的任务保留轨迹。

### 1.4 工作台恢复（`NarrationCandidateEntry`）

- 新增 `readStatus` prop（必需），新增 `data-nl-narration-reconcile / -status / -reread / -restart / -resume-recorded / -successor / -confirm-successor`。
- 互斥：`inFlightRef` 同步锁 + 令牌 + `AbortController`，重复点击只发一次请求。
- 项目切换：重置令牌/中止/清空答案与状态，**并清空草稿**；`LocalAssetRegistrationPanel` 新增 `narrationKey`，`M5Panel` 传 `uiClient.projectId`，换项目即重挂载。
- 结果不明（`PROVIDER_RESULT_UNKNOWN`、401/403、任何不在确定集合内的 code、任何非 `GatewayApiError`）⇒ 冻结该键并自动对账；
  `awaiting_receipt` ⇒ 明确「无法安全自助恢复」，只允许反复只读查询，**禁止**新键重发；`accepted` ⇒ 可用原键原文本继续 `prepare`（第二次 POST 仍由台账挡住）；`unrecorded` ⇒ 提示用原键重新开始。
- 继任键必须**显式确认**后才使用，且沿用同一句文本。

### 1.5 合并：项目分区发布路径（协调方 `msg_be5d1fcba049`，按 canonical `CANDIDATE_SCOPE_REPAIR_REPORT.md` §4.1/4.2）

`publishCandidate` 增加 `projectId` 形参，改用唯一 scope 判据模块的
`narrationCandidateDirectory(projectId)` / `narrationCandidateRelativePath(projectId, sha256)`；
父目录与项目目录**逐层** `lstat` + `realpath` 校验（不跟随 symlink）；不迁移任何既有文件；
`NARRATION_CANDIDATE_DIRECTORY` 改为从新模块导入并 re-export，避免两份常量漂移。
Gateway 测试的两处期望同步为分区路径。前端仍显示 `candidate.relative_path`（含分区层级，可定位文件名）。

## 2. 实际命令与结果

| 命令 | exit | 结果 |
| --- | --- | --- |
| `./node_modules/.bin/tsc --noEmit` | 0 | 无诊断 |
| `VITEST_MAX_WORKERS=1 ./node_modules/.bin/vitest run --maxWorkers=1 --no-file-parallelism tests/agent-driven/integration/narration-candidate-gateway.test.ts tests/agent-driven/integration/narration-candidate-scope.test.ts tests/agent-driven/media/narration-candidate-path.test.ts tests/agent-driven/media/narration-ledger.test.ts tests/agent-driven/product/narration-candidate-entry.test.tsx tests/agent-driven/bridge/mcp-registry.test.ts` | 0 | 6 files / **94 tests 全绿**（gateway 14、scope 5、path 5、ledger 13、product 16、mcp-registry 41） |

分项实测（同参数，单文件）：
- `tests/agent-driven/product/narration-candidate-entry.test.tsx` → 16/16，exit 0
- `tests/agent-driven/media/narration-ledger.test.ts` → 13/13，exit 0
- `tests/agent-driven/integration/narration-candidate-gateway.test.ts` → 14/14，exit 0（164 s）

Gateway 假服务覆盖：两类断线（health 阶段即不可达 ⇒ `unrecorded` + 同键重启；POST 后掉线 ⇒ `awaiting_receipt` + 绝不二次提交）、
无记录/等待/已受理三态、同键重启、并发（两路同时 prepare ⇒ 恰好一次 POST）、跨项目隔离、
已知终态 FAILED ⇒ Host 签发继任键且旧键仍 `accepted`、提交前撤权 ⇒ 404 且零 POST、发布前撤权 ⇒ 404 且零发布但保留已送出任务。

## 3. 反例对照（证明新用例非空转）

| 对照 | 期望 | 实测 |
| --- | --- | --- |
| 去掉 `claimIntent` 代理上的 `authorize('submission')` 与发布前的 `authorize?.('publication')` | 两条授权用例必须红 | `-t "authority"` → **2 failed**（exit 1） |
| 把 `readNarrationCandidateStatus` 的 `state` 写死为 `'unrecorded'` | 依赖真实台账状态的用例必须红 | `-t "reconciles\|reads accepted\|successor\|concurrent"` → **5 failed**（exit 1） |

两次对照后均已还原，`sha256sum -c` 对 `src/host/media/narration-candidate.ts` 的还原前基线校验 **OK**（对照只改这一个文件）。

## 4. 改动清单（磁盘 SHA256，交还前重读）

| 文件 | 状态 | SHA256 |
| --- | --- | --- |
| `src/host/media/narration-ledger.ts` | 修改 | `6598ef2a26b647141379cc86aa2590b14b9bd921d723afa96baae419dd6bbaed` |
| `src/host/media/narration-candidate.ts` | 修改 | `4afe69e263431ae9b0384f9cf8e8c91274fb5af83407a32f2c1fa7c09df09ee0` |
| `src/host/agent-driven/creation-application.ts` | 修改 | `9c3cd0a16304ff9c4138319d842fe61040ba36d104a716985eb50367200635bc` |
| `contracts/agent-workbench-ui-v1.registry.json` | 修改 | `2f88b661e7c75a946ff98f455e01ad5f44acdf4e649a75a2e229446c9e84bebe` |
| `src/app/agent-workbench-client.ts` | 修改 | `6432f19f90ed55e2b649e2e30beaab372e551c6463ec3dcc528bb247d6f2a3d7` |
| `src/app/observation/NarrationCandidateEntry.tsx` | 重写 | `f55457f27f36265132b1f48a57116142994f6cfad32cd0d2f6f8743d8404399f` |
| `src/app/observation/index.ts` | 修改 | `af00c3de04ec3b50585a4b213558a6708a1c13f53240505190871ea064a6a3c0` |
| `src/app/observation/LocalAssetRegistrationPanel.tsx` | 修改 | `ca1a3c3130fa2e0a34c5cbb054736748623ad1e6d682b192b7f00151e91e1600` |
| `src/app/m5/M5Panel.tsx` | 修改 | `db2bb1079d08f12497fd5ccf2b9f27551454d594489c84764c31247b45a5b1ba` |
| `tests/agent-driven/product/narration-candidate-entry.test.tsx` | 重写 | `07a7b83af43ec159b1a02fd95fc4aae07fdbaca60c7c15f49ff51270a91045a3` |
| `tests/agent-driven/media/narration-ledger.test.ts` | 修改 | `1a6fa3f030c61a5d68331b99408a5020cc2343bd3acb8aaebd5059acf1b842aa` |
| `tests/agent-driven/integration/narration-candidate-gateway.test.ts` | 修改 | `a8a947231ec2985b58d6dba53d1926b3493998fccc9dbd5425279584e6e6bff3` |
| `tests/agent-driven/bridge/mcp-registry.test.ts` | 修改 | `a61a29fb23564b803b8f68dd992975c803c85a6a6cb1246ec6313b6f62777181` |

未触碰：启动器、adapter URL 边界（`src/host/media/draqiva-narration.ts`）、素材权威（`narration-candidate-path.ts` / `local-asset-registry.ts` / `asset-inventory.ts`）、`GatewayApiClient`、合同 schema/DDL、其它 lane 文件。

## 5. 已知限制 / OPEN（需 MAIN / Codex 裁决）

1. **原因 token 走 message 而非 DTO 字段。** 冻结 Error DTO `additionalProperties:false`，且共享 `GatewayApiClient.readJsonBody` 丢弃 `next_actions`；本票未改该文件。若 MAIN 希望原因成为一等字段，需要一次合同决定（DTO 加字段或 Gateway 保真转发）。
2. **已知终态的 wire code 是 `CAPABILITY_UNAVAILABLE`(503)。** `narrationCandidateRefusal` 对 `NARRATION_TASK_FAILED` / `NARRATION_TASK_NOT_FOUND` 落到 default；区分由 reason token 承担。是否改为 `IDEMPOTENCY_CONFLICT`(409) 属合同决定，本票未改（生产映射零改动）。
3. **`mcp-registry.test.ts` 的 `workbench.v1` 期望在本票之前已过期**（它连先前已加的 `narration.candidate.prepare` 都没有），本票补齐了 prepare + read 两条；若 MAIN 认为该断言应由注册表生成而非手写，请另开票。
4. **授权重检挂在 ledger seam 上**，未改 `draqiva-narration.ts`（不在本票可写范围）。因此「提交前重检」发生在 claim 之前、POST 之前；若未来 adapter 内部新增绕过 ledger 的提交路径，该保证需要重新评估。
5. **未跑**：整片、真实服务、L2/FS/L3 层面的任何验证；`vitest` 只跑了上表 6 个文件。全量测试与重型/GPU 需 MAIN 资源预约。
6. 期间未收到 429；协调方通报过一次 `Connection lost mid-response`，已从磁盘原样续做，未回滚、未重写已完成部分。
