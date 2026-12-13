# R3_CLOSURE_REPORT — NL-010 · R3 关闭恢复与在途授权阻断

任务 `task_5e21bfe60272` / 派单 `ctx_b3743957ebc2` / 终端 `term_083faa921791bd8fe0a09b48714c23f3`。
工作树：`/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。
本轮**未做任何 git 写入**（无 commit / push / reset / stash），用户 dirty 工作原样保留。

依据 `NL010_INDEPENDENT_REVIEW_R2.md` 处理 B2、MAJOR 3，并随同修可复现的同句换 voice_id 与错误误报。

**本报告不自签独立外审，也不声明任何阶段 PASS。**

---

## 1. 做了什么

### 1.1 B2：未确认键按项目持久化，刷新/中断/切回后可查可续

`src/app/observation/NarrationCandidateEntry.tsx`（重写）：

- 新增 `NarrationAttemptRecord = { work_unit_id, text_sha256, awaiting }`，存储键
  `narralens.narration-attempts@1`，**按 projectId 分区**，上限 32 条。
  **只保存键与请求摘要：不保存正文、不保存凭据、不保存任何其它工程数据**（用例断言 raw 中不含 `TEXT`、不含另一工程 id）。
- **发请求前**写 `awaiting:true`（`sendPrepare` 在 `props.prepare(...)` 之前同步落盘）；
  **收到结构化回复后**更新：成功答案或带安全 reason 的 Host 拒绝 ⇒ `awaiting:false`；
  `outcome_unknown` / `ledger_unavailable` / 任何无 reason token 的 Gateway 回答 ⇒ 保持 `awaiting:true`。
  卸载、撤权、断线都不会清除记录（unmount 只 abort，不删记录）。
- **任何已记录键都能独立发起只读核对**：`data-nl-narration-reconcile-key=<key>` 按钮只需要键，
  不需要文本框、不需要 64-hex 内容键 ⇒ **Host 继任键与首次键一样可查**（R2 B2 的核心缺口）。
- **输入原文同键续取**：`data-nl-narration-continue-key=<key>` 要求文本框规范化后的摘要等于记录里的
  `text_sha256`，通过后才用**记录里的键**（可能是继任键）提交同一句。
- **冻结范围按「键或句」而非按工程**：`frozenRecord(key, digest)` 只在
  `awaiting && (work_unit_id===key || text_sha256===digest)` 时冻结。
  ⇒ 同一句在 `awaiting_receipt` 期间：无第二次 POST、无新键、无补录回执；
  **另一句是另一份请求，不被连坐**（R2 明确抱怨「整工程被挡住」）。
- `isUnknownNarrationOutcome` 改为**按 reason token 判定**，不再有 `DEFINITE_HOST_CODES` 白名单：
  只有「客户端发送前自拒」或「Host 自己带安全 reason token 且该 reason 不是 `outcome_unknown`/`ledger_unavailable`」才算已答复；
  401/403、409 会话失效、404 工程撤权、502 不可读、无 token 的 503 **一律视为结果不明并只读对账**
  （R2 消息合同：撤权可能返回无 token 的 404，而提交可能已在册）。
- **reason↔successor 配对校验**：`narrationRefusalDetail` 只有在同一条消息里同时带
  `SUCCESSOR_REASONS = {recorded_task_terminal, authorization_or_binding_refused}` 时才采纳继任键；
  单独出现的继任 token、或与 `recorded_request_conflict` / `recorded_task_unqueryable` / `outcome_unknown`
  同行的继任 token **一律不采纳**，且不等于当前键。
- 文案：全部改为「当前未取得候选」，并按阶段区分「已提交 / 未发布 / 结果不明」。

### 1.2 MAJOR 3：外部 POST 边界与最终 link 前同时重查会话与工程权威

- `src/host/m5/controlled-studio-access.ts`：`NativeStudioUiInvokeInput` 增加
  **进程内回调** `readonly assertSessionCurrent?: () => void`（非 DTO 字段、不上 wire、
  不新增授权体系、不扩大 Gateway surface）；`invokeUi` 传入 `() => { this.recheckUi(session); }`。
- `src/host/agent-driven/creation-application.ts`：`#narrationCandidate` 把 `input.assertSessionCurrent`
  接进 `authorize` 闭包，与 `assertOwner` 并列；`StudioAccessError` 在两处 catch 中原样重抛（不包装成旁白拒绝）。
- `src/host/media/narration-candidate.ts`：`authorize(phase)` 由 `'submission'|'link'` 扩为
  `'submission'|'publication'|'link'`：
  - `submission` 仍挂在 ledger `claimIntent` 代理上（**不可逆 POST 之前**）；
  - `publication` 在 `publishCandidate` **创建任何目录之前**（被拒的调用方不在素材根留下任何痕迹）；
  - `link` 紧邻最终 `link()`（staging 与 link 之间的窗口）。
  三个点的授权错误都不会被 `publicationFailure` 误分类。

### 1.3 MAJOR 1（同句换 voice_id）与错误误报

- `src/host/media/draqiva-narration.ts`：抽出 `serializeRequest`（键序不变）并导出
  `narrationRequestDigest({voice_id, text})`。
- `refuse()` 的 KEY_CONFLICT 分支：用**不可变 intent 自己的 voice_id** 重建旧请求并比对摘要；
  相等 ⇒ 这是「同句换绑定」，reason 升级为 `authorization_or_binding_refused` 并签发继任键；
  不等 ⇒ 保持 `recorded_request_conflict`，**不签发任何键**。恢复归属认证未放松。
- `NARRATION_TASK_NOT_FOUND` 从 `SUCCESSOR_MINTABLE` 移除，新 reason `recorded_task_unqueryable`：
  404 只证明服务此刻答不上来，**不是终态、不给继任键**。
- `NARRATION_SUBMISSION_KEY_CONFLICT` 的默认 reason 为 `recorded_request_conflict`。
- 发布 I/O：新增 `publicationFailure()`，把 mkdir/lstat/realpath/open/write/sync/link/readFile 的
  每一个原生错误包成 `NARRATION_CANDIDATE_PUBLICATION_REFUSED`（固定安全文案，**不回显 errno**），
  ⇒ 不再被归类为 `outcome_unknown`。`prepare()` 中 `authorize` 抛出的错误不经过该包装。
- 旁白关闭时仍可读账：`#narrationCandidateStatus` 不再因未配置而抛错；
  `configuration_generation` 可为 `null`（客户端 `agent-workbench-client.ts` 同步接受 `null`）；
  注册表 `narration.candidate.read` 的 availability 改为 `PERSONAL_V1_ALWAYS_AVAILABLE_FOR_AN_OWNED_PROJECT`
  （该 map 无任何代码消费者，仅文档）。

---

## 2. 实际命令与结果

| 命令 | exit | 结果 |
| --- | --- | --- |
| `./node_modules/.bin/tsc --noEmit` | 0 | 无诊断 |
| `vitest run --maxWorkers=1 --no-file-parallelism tests/agent-driven/integration/narration-candidate-gateway.test.ts tests/agent-driven/product/narration-candidate-entry.test.tsx` | 0 | 2 files / **41 tests 全绿**（gateway 21、product 20） |
| `vitest run --maxWorkers=1 --no-file-parallelism tests/agent-driven/media/narration-ledger.test.ts tests/agent-driven/integration/narration-candidate-scope.test.ts tests/agent-driven/media/narration-candidate-path.test.ts tests/agent-driven/bridge/mcp-registry.test.ts` | 0 | 4 files / **64 tests 全绿**（ledger 13、scope 5、path 5、mcp-registry 41） |

合计 **105 tests 全绿**，均在最终字节上重跑（负控还原后复跑）。

新用例覆盖（gateway，真实 Gateway + 真实 delegate + loopback 假服务）：
- 会话在途失效：提交前（`posts` 保持 0、账本 `unrecorded`）与 link 前（`posts`=1、回执保留、素材根**空**），并带**有效会话对照**（200 ready）。
- 同句换 voice（重建摘要 ⇒ 升级 reason + 继任键）vs 普通异文冲突（`recorded_request_conflict`、无继任键），两者 `posts` 均为 0。
- 发布 I/O 失败 ⇒ `candidate_publication_refused`（503），非 `outcome_unknown`，不回显 `ENOTDIR`/`EEXIST`，回执仍 `accepted`。
- `TASK_NOT_FOUND` ⇒ `recorded_task_unqueryable`，无继任键，账本仍 `accepted`。
- 旁白关闭仍可读既有记录，`configuration_generation === null`。
- **首次键与继任键各自的三种状态**（未到 Host / 无 202 / 收到 202 后客户端响应丢失），逐步断言 POST 计数
  （0 → 1 → 2 → 3 → 3 → 4 → 4），并在 `awaiting_receipt` 下验证同句再次提交仍被拒且 POST 不增加。

---

## 3. 反例对照（证明新用例非空转）

| # | 对照改动 | 期望 | 实测 |
| --- | --- | --- | --- |
| NC-1 | `narrationRefusalDetail` 不再校验 reason↔successor 配对 | 配对用例红 | product **2 failed**（exit 1） |
| NC-2 | 把「发请求前记录」挪到 `prepare` 之后 | 预记录/断线保留用例红 | product **6 failed**（exit 1） |
| NC-3 | 从 `authorize` 闭包去掉 `sessionCheck?.()` | 两条会话在途用例红 | gateway `-t session` **2 failed**（exit 1） |
| NC-4 | 关闭 KEY_CONFLICT 的「重建旧请求」证明 | 换 voice 用例红 | gateway `-t "changed voice"` **1 failed**（exit 1） |
| NC-5 | 让发布 I/O 的原生错误原样逃逸 | 发布归类用例红 | gateway `-t "publication I/O"` **1 failed**（exit 1） |

每次对照后均已还原，`sha256sum -c` 对三个被改文件（UI / narration-candidate / creation-application）**全部 OK**，
随后在还原后的字节上重跑 41 tests 全绿。

---

## 4. 改动清单（磁盘 SHA256）

| 文件 | 状态 | SHA256 |
| --- | --- | --- |
| `src/host/media/narration-ledger.ts` | 修改 | `ddb63dad59cce6e35bc5af40f3ec9c6800daed05916085e188e26246ebf3adb1` |
| `src/host/media/draqiva-narration.ts` | 修改 | `fb2970f28be2add8bd11acb85340956803c879b94190e7a99c633f01e139f04b` |
| `src/host/media/narration-candidate.ts` | 修改 | `c3b9480f47d69f9e187b006a5828f8a62a5d6721192d1acd0cdfe4713fb946b3` |
| `src/host/agent-driven/creation-application.ts` | 修改 | `a6666553c90ff6da239c7f9ca2888cebbf430437590d63529f01e76a0a68863f` |
| `src/host/m5/controlled-studio-access.ts` | 修改 | `a54a551a86705c6380a466a5c7e613c7489f0153b291c748469bac41acd5c1f4` |
| `src/app/agent-workbench-client.ts` | 修改 | `1e315aaa9f004eaf658db6d329637727e874c5e884e7d0e9ffb77223e1ceb131` |
| `src/app/observation/NarrationCandidateEntry.tsx` | 重写 | `72f487fae365f18fabcc33d5a5fa4f3396ace201aabf915fd3d05732c6d42636` |
| `src/app/observation/index.ts` | 修改 | `a526ee480e2a3a1b18aa2faea40cdb4a3fa731ece75189ce6db9d2a950d922ab` |
| `contracts/agent-workbench-ui-v1.registry.json` | 修改 | `9a4a62831bacf52a776a7daf688ca8dde239ae995bf38f755b45a7f690718d7f` |
| `tests/agent-driven/product/narration-candidate-entry.test.tsx` | 修改 | `414b73e34ea6390aaf175cb7afd55f7dcb728ec53a91aa67d283d9abdbc6decc` |
| `tests/agent-driven/integration/narration-candidate-gateway.test.ts` | 修改 | `2b6a15444387061da364d738432bd31390f90096e3026533bdcd525c5aa8af55` |

未触碰：`preview-prepared-source` 及其测试（另一窗口独占）、`GatewayApiClient`、素材权威
（`narration-candidate-path.ts` / `local-asset-registry.ts` / `asset-inventory.ts`）、合同 schema/DDL、启动器、其它 lane 文件。

---

## 5. 解释性决定（需 MAIN / Codex 确认）

1. **`awaiting_receipt` 的冻结范围是「该键 + 该句」，不是整个工程。**
   票面「若 awaiting_receipt 一律无新 POST、新键或伪补录」按 R2 的抱怨（整工程被挡住）理解为
   「这一句不能换键重发、不能补录」，另一句是另一份请求，不被连坐。
   旧用例「别的句子也被挡住」已相应改为正例并断言 POST 计数。
2. **新增 `publication` 授权点**（在创建任何目录之前）。票面只要求「最终 link 前」；
   只做 link 前检查会让被拒调用方在素材根留下空的保留目录（首轮实测即如此），
   故补了前置检查，link 前检查保留。
3. **无 reason token 的 Gateway 回答一律视为结果不明。** 包括 404/503。
   代价是某些确定的路由级拒绝也会多一次只读对账；收益是不会把「撤权后到达的 404」误当成「什么都没发生」。

## 6. 精确未覆盖项 / OPEN

1. **`link` 授权点的独立窗口未被 fixture 覆盖**：假服务只能在 `/audio` 请求时改变 Host 状态，
   该时点在 `publication` 检查之前。因此「staging 与 link 之间失效」只由代码保证，**没有专门用例**。
   若需要，需在 `publishCandidate` 内部加测试 seam（本票未加，避免在生产路径插入测试钩子）。
2. **会话失效的 wire 形状不是冻结 Error DTO**：`#accessFailure` 返回 `{code,message}`，
   用例只断言 `code === 'NATIVE_SESSION_STALE'`（409）。未验证其是否满足 agent.v1 Error schema。
3. **原因 token 仍借 message 前缀**（`GatewayApiClient.readJsonBody` 丢弃 `next_actions`），本票未改该文件。
4. **已知终态的 wire code 仍是 `CAPABILITY_UNAVAILABLE`(503)**，区分由 reason token 承担；是否改 409 属合同决定。
5. **存储上限 32 条**，超出后最旧记录被丢弃；未做溢出告警。
6. **未跑**：整片、真实服务、任何 L2/FS/L3 层面验证；`vitest` 只跑了上表 6 个文件。
   全量与重型/GPU 需 MAIN 资源预约。本票只跑临时 fixture，未做 GPU/渲染。
7. 期间未收到 429。
