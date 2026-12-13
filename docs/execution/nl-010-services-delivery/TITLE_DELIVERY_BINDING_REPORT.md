# TITLE_DELIVERY_BINDING_REPORT — NL-010 · 交付标题接缝（历史标题的证明）

任务 `task_86190ccc0a1b` / 派单 `ctx_483713d6a6d6` / 终端 `term_c6f0f99e01f4f3cd8b85ba11416d5f9f`，
lane：PRODUCT。工作树 `/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`，
分支 `agent-driven/main-a-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。

本轮**未做任何 git 写入**（无 commit / push / reset / stash / branch 改动）；用户与其它 lane 的 dirty 工作原样保留。
**本报告不自签独立外审，也不声明任何阶段 PASS。** 文中「实测」只覆盖 §4 列出的那几条命令与 §2 列出的那些文件；
其余任何阶段、任何 lane 的结论都留给 MAIN 与 Codex。

---

## 1. 这一票要解决的事

交付说明（handoff note）的标题以前只有一个来源：由交付物自己派生（`成片交付说明 · <项目> · 1920×1080 · 30 fps`）。
创作者在简报里**自己写的标题**（受控题目 `title-candidates`，可选、可手填、可跳过）与交付说明之间没有接缝。

本票只做一件事：**当且仅当一条持久化事实链证明「创作者为**这一个 Run** 说过哪个标题」时，交付说明才用那个标题；
否则沿用派生标题。** 并且明确禁止**历史包借用最新标题/head**。

---

## 2. 落点（行号取自磁盘当前字节，SHA256 见 §3.1）

| 文件 | 状态 | 作用 |
| --- | --- | --- |
| `src/host/delivery/delivery-title-binding.ts` | **新增** | 证明链本体：Job → 交付 step attempt → Run → plan → grant(active) → trusted_confirmation → 定义门 → content decision → **重算 closure** → 精确版本的标题行 |
| `src/host/creative/title-authority.ts` | 修改（同一未跟踪文件） | `readTitleFactAtVersions`（第 607 行）：按调用方给的**精确版本**读历史标题行，不查任何 head |
| `src/host/delivery/creator-handoff.ts` | 修改（同一未跟踪文件） | **只改 handoff 的标题区**：新增 `title_source`、标题绑定类型与解析器接口、note 的一行「标题来源」 |
| `src/host/agent-driven/creation-application.ts` | 修改 | 接线：`delivery.handoff.read` 把真实解析器交给 note 读取（第 576–579 行） |
| `tests/agent-driven/integration/delivery-title-binding.test.ts` | **新增** | 2 条真实用例（旧/新两个 Run、已选/手填/跳过、别的主体、通道/来源不符、closure 移动） |
| `tests/agent-driven/product/title-authority-history.test.ts` | **新增** | 16 条行级用例（题目 JSON digest、行 digest、题答全身份与版本一致性、owner/channel/source 的正负验证） |

### 2.1 证明链：三段，缺一不可

`src/host/delivery/delivery-title-binding.ts`：

1. **Job 是某个被授权 Run 的成功交付尝试**（第 84–95、170–190 行）
   `cp_a0_step_attempt` 里 `step_id='delivery' & state='succeeded' & job_id=<该 Job>`；
   同一个 Job 被两个不同 Run 认领即**拒绝**（不挑一个）；重试取最后一次尝试。
   Run 行与 plan 行的 `run_scope_digest` 必须一致；
   **attempt 的 `input_digest` 必须等于 plan 的 `input_digest`**（第 96–98 行）——
   否则这次尝试不是这个 Run 的交付，什么也证明不了。
2. **Run 是被可信确认过的**（第 100–119 行）
   grant 必须 `state='active'` 且属于同一 scope；
   `cp_a0_trusted_confirmation` 必须 `channel='trusted_ui'`、`purpose='run.authorize'`、
   `authenticated_actor` 等于 grant 的 `principal_id`、`action_digest` 等于 run scope、
   `input_digest` 等于 plan 的 `input_digest`。
3. **Run 绑定的 closure 仍是它当时那个 closure**（第 121–134 行）
   定义门 `accepted` 且 `decision_id` 指向 `accept_content` 的 content decision，
   其 `input_digest` 等于 plan 的 `input_digest`；然后**用生产函数 `creativeInputClosure` 重算**
   那个简报版本的 closure，其摘要必须仍等于 `plan.input_digest`。
   **closure 一动（题目被重答、题目被增删），重算摘要不再相等 ⇒ 无证明。**

最后才按 closure 给出的**精确 question_version / answer_version** 读标题行（第 136–150 行）。

### 2.2 历史行本身的严格读

`src/host/creative/title-authority.ts` 的 `titleSettlementFromRows`（第 200 行起）：

- **题目的 JSON digest**：文档内的 `input_digest` 与 `question_row.input_digest` 都必须等于该简报版本的
  `input_digest`，否则 `not_this_brief`（第 244–256 行）。
- **题答全身份与版本一致**：题目的 `intake_id / intake_version / question_id / version`，
  答案的 `intake_id / intake_version / question_id / question_version / answer_id / version`
  以及两行的 `input_digest`（第 276–287 行）。
- **答案行的 owner / channel / source**：行的 `principal_id` 必须等于该简报版本的 `principal_id`，
  行的 `channel` 必须是 `trusted_ui`，**文档内的 `source` 也必须是 `trusted_ui`**；
  三个条件任一不成立即 `not_trusted`（第 293–299 行）。
- 合同形状不被描述的行读作 `invalid_shape`；`skipped` 标志与动作矛盾即拒绝。

### 2.3 handoff 标题区（`creator-handoff.ts`）

- `CreatorHandoff.title_source`：`"creator"`（有证明）/ `"derived"`（无证明）（第 190、546–547 行）。
- `creatorTitleOf`（第 382 行）：**只有 `status==='ready'` 且有绑定时才用创作者的标题**；
  blocked/failed/pending 的交付没有标题可说，仍用派生标题。
- `renderCreatorHandoffNote`（第 632 行）：标题行之后写一行
  `标题来源：创作者自述。` 或 `标题来源：由交付信息派生。`
- `readCreatorHandoffNote`（第 777 行）：解析器是**可选**的；解析失败或没有绑定 ⇒ 派生标题。

### 2.4 明确没有做的事

- **没有**改旧交付包、渲染、**公共 HTTP 路由**（`/api/agent/v1/...` 一字未动）、Job 语义、附件 authority。
- **没有**给「新增 8 个创意标题」那票扩任何字段（那票另派）。
- 附件下载仍然只由附件票负责（`delivery-attachment.ts` 及其测试文件本轮未被我改动）。
- **没有**读任何 head：所有版本都来自 closure 给出的精确版本号。

---

## 3. 磁盘事实

### 3.1 文件摘要（SHA256）

```
5dc768f73e1741fe4c70845014fdf976a7f16941aabbb8978fea649afdb5983b  src/host/delivery/delivery-title-binding.ts
5e988b1c261ad5e0633d3f03c9f807bee5209a66b4a3df879992861a0a7114f0  src/host/delivery/creator-handoff.ts
3b35f9e6f3755e805bd3b17911c4a1cbbb9649e9120034f232559dfaeb747f61  src/host/agent-driven/creation-application.ts
f77fff2aaa700dfa65a9e53aa2ebf01bcfb0e7044676b70cdc2f8e60fd384320  src/host/creative/title-authority.ts
1ca3ccc2678281846edad90d93b38409d3e3f24a5ed2b28634e78d0b95a60792  tests/agent-driven/integration/delivery-title-binding.test.ts
cdb8d73c53632670416d8d4142ae6717cfe77d9e06263d04f0e75a135de5c8bd  tests/agent-driven/product/title-authority-history.test.ts
5da3fe20e5dd8fccdef25d8ca00a7c30000a48dcb5f75a94909b3bbd3e8e99e9  var/live-title-binding-check.ts（live 探针）
2d80876a2b9431e3217b3ef93895eb91b1bc1a5a7872e2d4148412e899ee1a69  var/live-title-binding-check/logs/vitest-all-10.log
e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855  var/live-title-binding-check/logs/tsc.log（空输出）
16fc41ff26bc3f4472d685686e9c2a039461d8420b8c9f10d4425376e5f14190  var/live-title-binding-check/logs/live-probe.log
```

`src/host/agent-driven/creation-application.ts` 是**共享文件**：本轮它在 23:00:31 被附件票改过
（我的接缝在第 57–58、180、227、576–579 行，改动后仍在原位，见 §7 的复核）。
因此它的摘要是一个**会移动的数**，复核时请以磁盘当前字节为准。
`src/host/creative/title-authority.ts` 的 mtime 是 22:28（本轮对它只增了 `readTitleFactAtVersions` 一处）。
`src/host/creative/title-authority.ts` 与 `src/host/delivery/creator-handoff.ts` 在本分支都是**未跟踪的新文件**
（`git status --short --untracked-files=all` 显示 `??`），本轮只改了其中的标题相关部分。

### 3.2 79 秒现存对象（工件侧）

`var/v1-personal/host-deliveries/published/pkg_7bc2a90229495f10a5162a4e4b7cbd56`（本轮**未重渲、未改写**）：

```
receipt      sha256=7b39de5cef22c5e28734cd406f8c7d12f786c3dd7a5dd6afeb49dd31b186d505 bytes=8912
project      project_d0d9e3eae3eb4169b24b0b0c382d3b3f
snapshot     394607832b1c672b5bc7a1341f39315fcb44f1b76d7877c3a153c00b3dd8ad1b
published_at 2026-12-08T07:58:40.621Z
  media.mp4          bytes=3020879 sha256=e25fc123cdb965cb135028101a24856c020b7ba12c7d80ab132cd10a8956c354
  ffprobe.json       bytes=611     sha256=2ca24960008acd4a6e9d259414eb7829e893ca7a26be649a0a6eb792edf1c4fc
  full_decode.log    bytes=0       sha256=e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855
  supplement_0.vtt   bytes=1980    sha256=a9ddea84bacec43081eeb6385e9c8a79be22ce53e30e08c852394811702609af
  supplement_1.json  bytes=788     sha256=40ee7578cf6e93a572b4be296536929fd1d40e7f4abc87437ed7a982ff97b1ec
  native_film.html   bytes=837     sha256=3896f4860189e3f923675cc5231c37ec92b8a5b2159c9424636ac18c29c6283c
  native_source.json bytes=3006    sha256=1b6adb6a2f1cf092d43714c5252a5c31ea665482556641e10b74d2c7adaaed6f
  ffprobe duration=79.000000
```

每个文件的摘要都与 receipt 里写的一致（脚本逐个比对，无不一致项）。

### 3.3 live store 副本

live personal store `/home/administrator/.local/state/narralens-v1-personal-film-001/host.sqlite`：
`sha256=effdbc93bd48002a0c6763e514179ea2142121d6a259cab444b55333f8704ff1 bytes=14258176`。
本轮**先复制再打开**（`var/live-title-binding-check/store/host.sqlite`，副本摘要与原库**逐字节相同**），
live 库因此**没有被本轮任何命令写过**。live 库的 WAL 为 0 字节，主库文件即全量。

---

## 4. 实测（命令、exit、结果）

### 4.1 聚焦测试

```
$ pnpm exec vitest run tests/agent-driven/product/title-authority-host.test.ts \
    tests/agent-driven/product/title-authority-history.test.ts \
    tests/agent-driven/product/title-candidates.test.ts \
    tests/agent-driven/product/title-question-host.test.ts \
    tests/agent-driven/integration/title-run-binding.test.ts \
    tests/agent-driven/integration/title-frozen-run-closure.test.ts \
    tests/agent-driven/integration/title-candidate-gateway.test.ts \
    tests/agent-driven/integration/delivery-title-binding.test.ts \
    tests/agent-driven/media/creator-handoff.test.ts \
    tests/agent-driven/media/creator-handoff-attachments.test.ts
EXIT=0
 Test Files  10 passed (10)
      Tests  133 passed (133)
 Start at  23:07:42
 Duration  73.32s
```

日志：`var/live-title-binding-check/logs/vitest-all-10.log`
（`sha256=2d80876a2b9431e3217b3ef93895eb91b1bc1a5a7872e2d4148412e899ee1a69`）。

### 4.2 观测到的一次失败（不是我的文件，且已被并发改动解释）

早一轮（**23:00:02** 开始）把这 10 个文件放在同一条命令里跑时，结果是
`Test Files 1 failed | 9 passed (10)`、`Tests 13 failed | 120 passed (133)`，
13 条失败全部落在 `tests/agent-driven/media/creator-handoff-attachments.test.ts`
（附件票的文件），失败点是 `DeliveryAttachmentService` 的构造选项 `readDelivery`
（当时的报错是 `expected false to be true`，落在该文件第 192 行的 `judge(...)` 调用上）。
同期 `src/host/delivery/delivery-attachment.ts` 的 mtime 是 **23:00:05**、
`tests/agent-driven/media/creator-handoff-attachments.test.ts` 是 **23:02:16**——
即**另一写者正在同一个工作树里改这两个文件，我的测试进程撞上了改动窗口**。

我没有碰这两个文件；等它们的改动落定后重跑（§4.1）→ 10 个文件 133 条全绿。

**如实披露**：那一轮失败run 的日志文件**已被我自己的探针脚本删掉**——
探针启动时会 `rm -rf var/live-title-binding-check`（它把 store 副本写进该目录），
而我当时把日志也放在了同一目录。文件 mtime、失败条数与报错点已抄录在本节，
**当时的原始日志不可复得**；现在留在磁盘上的等价证据是 §4.1 的绿跑日志。
（探针已改成把 store 副本写进 `var/live-title-binding-check/store/`、日志写进 `.../logs/`，
不再互相删除。）

### 4.3 类型检查

```
$ pnpm exec tsc --noEmit
EXIT=0
```

输出为空（空文件的 sha256 即 `e3b0c442…`，日志 `var/live-title-binding-check/logs/tsc.log`）。
**但这是 23:08 的快照**：在 23:00 前后，同一条命令是 `EXIT=2`，7 条错误**全部在附件票的测试文件**
`tests/agent-driven/media/delivery-attachment.test.ts` 里
（`'root' does not exist in type 'Fixture'`、`Cannot find name 'CreatedRenderProcessor'`、
`'published_at' does not exist in type ...`），
**没有一条指向本票的五个文件**；该文件在 23:08:22 仍在被改动。
复核时请注意：本票文件类型检查干净，但整仓 `tsc` 的结果会随附件票的改动而变。

### 4.4 79 秒对象的 API / 工件对照（live probe，无重渲）

探针脚本 `var/live-title-binding-check.ts`（`sha256=5da3fe20e5dd8fccdef25d8ca00a7c30000a48dcb5f75a94909b3bbd3e8e99e9`），
用**生产函数** `resolveDeliveryTitleBinding` / `readCreatorHandoffNote` / `buildCreatorHandoff` /
`creativeInputClosure`，对**真实 store 的副本**跑：

```
$ pnpm exec tsx var/live-title-binding-check.ts
EXIT=0
```

日志：`var/live-title-binding-check/logs/live-probe.log`
（`sha256=16fc41ff26bc3f4472d685686e9c2a039461d8420b8c9f10d4425376e5f14190`）。

结果（原文摘要）：

- **冻结包**：生产解析器返回 `null`；
  逐链诊断为 `delivery attempts of this job: 0 → no succeeded delivery attempt names this job: no proof`。
  原因如 §2.1：**那个 Job 的账本不在本机上**（live store 里该项目
  `project_d0d9e3eae3eb4169b24b0b0c382d3b3f` 既无 `cp_a0_run` 也无 `cp_a0_step_attempt` 行）。
- **因此旧包沿用默认标题**，note 的标题区实测为：

  ```
  # 成片交付说明 · project_d0d9e3eae3eb4169b24b0b0c382d3b3f · 1920×1080 · 30 fps

  标题来源：由交付信息派生。
  ```

  `title_source: derived`。这正是票面要求的「旧包无证则沿用默认标题」，
  也证明**没有**拿任何「最新 title/head」去补这个历史包。
- **live store 里真实存在的 18 条成功交付尝试**：生产解析器对抽查的三条都返回 `null`，
  逐链诊断显示证明链**一直走通到 closure 重算**：
  ```
  run_id=… attempt=2 plan_version=1
  plan.input_digest=ec50793451898d909e0e67c833a8aa7d57f9c23ca321055fe408325e130bd0aa
  confirmation channel=trusted_ui purpose=run.authorize actor=local-owner
  decision intake=intake-e3bf51af-9d42-4d75-b115-fb30d93bcae4 version=2
  recomputed closure digest=ec50793451898d909e0e67c833a8aa7d57f9c23ca321055fe408325e130bd0aa
  -> the closure carries no 'title-candidates' question: no title to prove
  ```
  即：真实行上，grant / 可信确认 / 定义门 / content decision / **closure 重算摘要相等** 全部成立，
  停在了**真实数据里根本没有 `title-candidates` 题目**这一事实（该功能晚于这批 live 数据）。

### 4.5 新增用例覆盖了什么

`tests/agent-driven/integration/delivery-title-binding.test.ts`（真实 sqlite store + 真实 Run/Job）：

- **旧 Run / 新 Run 两个真实交付**：旧 Run 的交付拿到**它自己那个 Run 证明的标题**（`creator_choice`），
  新简报版本手填标题后另起 Run（新交付拿到 `creator_text`）；
  **旧交付在新版本写下另一个标题之后仍然读自己的标题**（不借用最新标题）。
- **已选 / 手填 / 跳过**：跳过 ⇒ 无绑定 ⇒ 派生标题。
- **不同主体**：答案行 `principal_id` 是别人 ⇒ 无绑定。
- **不一致的历史事实**：答案行 `channel='driver_relay'` ⇒ 无绑定；
  行写着 `trusted_ui` 而**文档内 `source='driver_relay'`** ⇒ 无绑定。
- **closure 移动**：绑定先是可证的，创作者再答一次（答案版本 2）后 ⇒ 绑定变 `null`
  （旧 Run 的 closure 不再等于重算摘要）。
- note 走真实 `readCreatorHandoffNote`，并断言解析器只被问了这个 Job。

`tests/agent-driven/product/title-authority-history.test.ts`（行级，memory double）：16 条，
含题目 JSON digest、题目行 digest、题目/答案文档的形状、题答全身份与版本一致、
owner / channel / source 的**正负**验证。

---

## 5. 未跑 / NOT_RUN（如实列出）

| 项 | 原因 |
| --- | --- |
| `tests/agent-driven/integration/delivery-handoff-ui.test.ts`（真实 Gateway UI RPC 的 handoff 读取） | 该用例调用 **ffmpeg** 渲染 60 秒片。按 `AGENTS.md` 第 160 行「全量、多 Host、ffmpeg/GPU/Comfy 需主 Agent 全机资源预约」，**未跑**。因此**路由层接线（`delivery.handoff.read` → 解析器）没有端到端跑过**，只有服务层的真实用例覆盖（§4.1）。 |
| 整目录 `tests/agent-driven/product`、整仓库 `pnpm test` 全量 | 同上，需 MAIN 资源预约，**未跑**。 |
| L2 / FS / L3 / R6 层面验收、GPU、Comfy | 属其它阶段与资源范围，本票**未触及、未放行**。 |
| 真实 79 秒包的**重渲** | 票面明令「不重渲」；本轮只读工件。 |
| 独立外审 / 阶段 PASS 签署 | 按 lane 约定**不做**，留给 Codex（设计、文档、验收）与 MAIN（统一验收）。 |

---

## 6. 交给 Codex / MAIN 的三点

1. **待裁定**：closure 一旦移动，旧交付就**失去**自己的标题、退回派生标题。
   这是票面「禁止借最新 title/head」的直接推论，也是我选择的语义；
   若产品上希望旧包**永久保留**当时的标题，就需要把题目/答案版本**存进**交付或 Run
   （那属于扩字段，超出本票「不得扩字段」的限制）。
2. **待裁定**：`cp_a0_step_attempt` 里同名 Job 被两个 Run 认领时，我**拒绝**而不是挑一个。
   若生产中确有这种数据（例如跨项目复用 Job 号），需要 MAIN 给一条判据。
3. **请复核**：§4.2 那次 13 条失败与 §4.3 的 7 条 tsc 错误都落在**附件票正在改的两个文件**上；
   本票与其无因果关系，但**并发写同一工作树**这件事本身需要协调。

---

## 7. 交还物

- 代码：`src/host/delivery/delivery-title-binding.ts`（新增）、
  `src/host/creative/title-authority.ts` 的 `readTitleFactAtVersions`、
  `src/host/delivery/creator-handoff.ts` 的标题区、`src/host/agent-driven/creation-application.ts` 的接线。
- 测试：`tests/agent-driven/integration/delivery-title-binding.test.ts`（2 条）、
  `tests/agent-driven/product/title-authority-history.test.ts`（16 条）。
- 证据：`var/live-title-binding-check.ts`（探针）、`var/live-title-binding-check/logs/`（3 份日志）、`var/live-title-binding-check/store/host.sqlite`（live store 的只读副本）。
- 产物 SHA256：见 §3.1、§3.2、§3.3、§4.4。
- 失败与未跑：见 §4.2、§4.3、§5。
