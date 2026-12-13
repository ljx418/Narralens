# TITLE_CANDIDATE_ENTRY_REPORT — NL-010 · 标题候选与已选标题读回

任务 `task_180aca323739` / 派单 `ctx_02c505b7a91e` / 终端 `term_f2f3a71f4eca05ef39357e625f19c357`。
工作树：`/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`，分支 `agent-driven/main-a-integration`，
HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。
本轮**未做任何 git 写入**（无 commit / push / reset / stash / branch 改动）；用户与其它 lane 的 dirty 工作原样保留。

**本报告不自签独立外审，也不声明任何阶段 PASS。** 文中「实测」只覆盖下面写明的那几条命令与那几个文件；
其余任何阶段、任何 lane 的结论都留给 MAIN 与 Codex。

---

## 1. 做了什么

在**已登记的既有 question/answer 路径**上完成「标题候选 → 创作者选择 → 读回已确认标题」，
不新增状态库、Job、profile stage，不改冻结版本字段，不动 M5Panel / CreationApplication 等公共适配文件。

### 1.1 落点（行号取自磁盘当前字节，SHA 见 §2）

| 文件 | 状态 | 作用 |
| --- | --- | --- |
| `src/app/observation/title-candidates.ts` | 新增 | 受控身份 `title-candidates`、候选派生、答案读回判定（纯函数，无 host 依赖） |
| `src/app/observation/TitleCandidateEntry.tsx` | 新增 | 工作台里的标题区：准备候选、选候选、编辑候选、手写标题、稍后再说、读回显示 |
| `src/app/intake-client.ts` | 修改 | 两个工作台调用 `prepareTitleCandidates` / `answerTitleCandidate` + 失败码读取 |
| `src/app/observation/IntakeInbox.tsx` | 修改 | 挂载标题区；标题题从「回到 Agent 回答」清单里排除 |
| `src/app/observation/IntakeInbox.css` | 修改 | 标题区样式 |
| `src/app/observation/index.ts` | 修改 | 导出标题模块的公共面 |

### 1.2 身份是固定的、内容来自本工程、答案只有创作者本人算数

- **固定受控身份**：`TITLE_CANDIDATE_QUESTION_ID = "title-candidates"`
  （`title-candidates.ts:33`）。题目通过既有注册路由 `question.put`
  （`POST /api/agent/v1/intakes/:id/questions`）创建，Host 仍然拥有它存了什么。
- **候选来自本工程**：`deriveTitleCandidates`（`title-candidates.ts:99`）只取这份简报自己的
  `topic` / `concept_summary` 首句 / `tone` / `audience`，拼出至多 3 条候选；
  同一份简报永远得到同一组候选、同一顺序、同样的 `choice_id`（`title-1…3`）。
  **没有形容词、没有承诺、没有本模块自己写的营销文案**：每条候选的每一段都能在简报里指回出处。
  候选是**起点**，不是标题。
- **两种选择都支持**：创作者可以「用这一条」（未改动 → `answer_choice`）、
  改一条候选后提交（→ `answer_text`）、或完全自己写（→ `answer_text`）。
  未改动的候选记为 `answer_choice`，改过的和手写的都记为 `answer_text`——
  「选了候选」与「自己写了标题」是两件不同的事，事实层分得开。
- **绑定 owner / question version / trusted_ui answer / 确认事实**：
  - owner：`intake_id` + Host 侧 owner 校验（越权 → `NOT_FOUND`，见 §4）；
  - question version：请求带 `question_version` + `input_digest`，题目动了 → `REVISION_CONFLICT`；
  - answer version：请求带 `expected_answer_version`，并发写入 → `REVISION_CONFLICT`；
  - trusted_ui answer：只走 `question.answer.ui` 路由
    （`POST .../questions/:question/ui-answers`），答案 `source='trusted_ui'`、`authority='content_only'`；
  - 最终确认事实：**不是**本模块自己存一份标题，而是**从同一份 intake 投影读回**
    （`readTitleConfirmation`，`title-candidates.ts:163`）。这个投影是工作台本来就在读的那份。
- **没有有效答案就是待确认**：没有题目 / 题目还 open / 选了「稍后再说」/ 答案来自别的会话 /
  `answer_choice` 指的 choice_id 不在这道题的候选里 —— 一律读作 `pending`，界面显示「标题待确认」，
  绝不显示一个没人选过的标题。
- **不自动发布**：准备候选只写一道题，不写标题；标题只在创作者回答之后才成立，
  且本票**没有**碰任何发布/交付路径（`src/host/delivery/creator-handoff.ts` 一字未动）。
- **活跃旧 run 的既有绑定不变**：题目的创建与回答发生在**简报确认之前**；
  一旦简报已确认（`intake.confirmed` 为真），标题区整体只读（`TitleCandidateEntry.tsx:48`，
  `locked`），不再渲染任何按钮、不发任何请求。因此本票的写入路径**不可能**移动一个已绑定 closure 的 live run。
  新 run 侧的读法未被改动：run 仍从既有 `creativeInputClosure` 读，答案会作为 closure 的一员被绑进去
  （实测见 §4「binds the confirmed title into the closure」）。

### 1.3 一个必须说清楚的既有交互事实

`IntakeInbox.tsx:52` 的确认按钮条件是 `item.questions.some(q=>q.state==='open')`（**本票之前就有**）。
标题题是 open 状态的一道题，所以创作者必须**回答它或选「稍后再说」**才能点「确认以上创作内容」。
这是既有规则的直接后果，不是新加的门槛；「稍后再说」之后题目状态变为 `skipped`（不是 open），按钮恢复。
Host 侧的 `confirmIntake`（`creative-service.ts:245`）**并不**拒绝带 open 题目的确认——
那道门只存在于工作台按钮上。本票没有改变这一层语义，也没有去改它（属于 §5 的断点范围）。

---

## 2. 产物 SHA256（写报告时从磁盘重算）

```
2127647f150549b3ace1ce42dc500d69c4d3efe50e3b17db80b9ed4934d3aa66  src/app/observation/title-candidates.ts
ee6265ff4a6c861ca65c1267f6338ce463f35a2212f282abf274560219022089  src/app/observation/TitleCandidateEntry.tsx
428ec034ea48f09bccd00f584a4a1d56d8971ff3baac4e77397874b3ec5096d1  src/app/intake-client.ts
d8f4c905b7434dcbb44c126d83dc97f2cd5d08d09ffe56cc84e9a091ff450e00  src/app/observation/IntakeInbox.tsx
fb7a05ff0d381f66dc2dd4da87f91cb9669ebbe7e8a22ecc889a03067042eb62  src/app/observation/IntakeInbox.css
d302bf8541386b053eaa62c809e501f063dbce8337a0421fc08e7ca358d2713d  src/app/observation/index.ts
ef60eef1b1903ae8872f6c9c8b454b569deac7a8c20b79f95ee13bf46ff18f60  tests/agent-driven/product/title-candidates.test.ts
d309c7dac4bd409c7fc4897210424e5598e83997aa47f6d9435ab9b8d00cc22a  tests/agent-driven/product/title-candidate-entry.test.tsx
9fecd61b26024e12a11c57c0b10b18d0891b9b754717eda0bb2b555bb8691026  tests/agent-driven/product/title-question-host.test.ts
```

日志 SHA256：

```
c1417ded945d217583e17250dda101c5e4dd3af0cae7612e1b7d04b9a7af35d4  /tmp/nl010-title-product.log
df1cc8f367c710a4a87563b647bfba204a2664b83183fea98640d11637724097  /tmp/nl010-title-arch.log
e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855  /tmp/nl010-title-tsc.log   （空文件 = 无诊断）
a32a0035387ceb31229c96ddb8fc358ed69a631e0e0602288016b7331a1883de  /tmp/nc-a.log
ff522fe4c82af09ecbae1441f0191ecf3cb84f6ded6bcf6795efd78319df0a94  /tmp/nc-b.log
6d5c094ce619f5fd95c818e8d86199bb5b7dbf2f5aad9eedc30b02f72aad879c  /tmp/nc-c.log
```

---

## 3. 实际命令与 exit code

| # | 命令 | exit | 结果 |
| --- | --- | --- | --- |
| 1 | `pnpm vitest run tests/agent-driven/product` | **0** | Test Files 31 passed (31)；Tests **527 passed (527)**，247.80s |
| 2 | `pnpm vitest run tests/architecture` | **1** | Test Files 2 failed (2)；Tests **4 failed \| 36 passed (40)** —— 4 处失败全部来自别的 lane（见 §6） |
| 3 | `pnpm exec tsc --noEmit` | **0** | 0 条诊断（整个仓库当前无诊断） |
| 4 | `pnpm vitest run tests/agent-driven/product/title-candidates.test.ts`（NC-A 变异后） | **1** | 1 failed \| 15 passed |
| 5 | `pnpm vitest run tests/agent-driven/product/title-candidate-entry.test.tsx`（NC-B 变异后） | **1** | 1 failed \| 10 passed |
| 6 | `pnpm vitest run tests/agent-driven/product/title-candidates.test.ts`（NC-C 变异后） | **1** | 2 failed \| 14 passed |

命令 1 覆盖了本票的三个新文件：
`title-candidates.test.ts` 16 tests、`title-question-host.test.ts` 9 tests、`title-candidate-entry.test.tsx` 11 tests（合计 36）。

**NOT_RUN（明确未跑）**：

- 未跑整个仓库的完整测试套件（`pnpm test` 全量）——按 lane 约定，重型/全量测试须 MAIN 资源预约。
- 未跑任何真实渲染、GPU、FFmpeg 或整库流程；本票只用到临时内存仓库（`MemoryProductRepository`）与 happy-dom。
- 未跑端到端浏览器流程；工作台行为用组件级用例覆盖。
- 未跑 `tests/app/m5-job-cancel.test.tsx` 等与本票无关的失败用例（见 §6，它们在别的 lane 的 dirty 树上）。

---

## 4. 逐条对照目标

| 目标 | 落点（用例名） | 证据 |
| --- | --- | --- |
| 正常工作台创建/显示候选 | `prepares the candidates from the brief and re-reads the intake`；`the controlled identity is stored and projected as open` | 命令 1 |
| 两种选择 | `sends the creator's own choice of a candidate` / `sends an edited candidate as the creator's own title` / `sends a title the creator wrote` / `lets the creator decide the title later` | 命令 1 |
| 读回 | `shows the title the creator chose…`；`shows a title that nobody chose as pending`；`reads pending for a skipped title and for an answer of another session`；`records the creator's own title as a trusted workbench answer` | 命令 1 |
| 幂等 | `repeats the same statement with the same key, so it is a replay`（同键重放）；`replays the same answer instead of writing a second one`（Host 侧 `answer_id`/`version` 不变、`current_answers` 仍 1 条） | 命令 1 |
| 过期拒绝 | `refuses an answer that lost the race for the current answer`（`REVISION_CONFLICT`）；`refuses an answer to a question version that moved`（`REVISION_CONFLICT`） | 命令 1 |
| 越权拒绝 | `refuses an intake that belongs to another principal`（`NOT_FOUND`）；`keeps the workbench answer on the workbench route only`（普通会话 → `UNAUTHORIZED`，工作台会话走普通回答路由 → `ORIGIN_REJECTED`） | 命令 1 |
| 候选必须来自本工程 | `derives at least two candidates out of this brief and nothing else`；`derives the same candidates for the same brief and different ones for another` | 命令 1 |
| 候选没有有效 answer 时待确认 | `reads pending for …`；`shows a title that nobody chose as pending` | 命令 1 |
| 标题并非自动发布 | 本票未触碰任何发布路径；`prepare` 只发一次 `question.put`（用例断言 `calls` 长度与 URL） | 命令 1 |
| 活跃旧 run 固定 | app 侧 `locked=intake.confirmed` → 已确认简报**不渲染任何按钮、不发任何请求**（`keeps a confirmed brief's title fixed` 断言 0 次请求、0 个按钮）；Host 侧确认题目的答案会进入 closure 摘要（`binds the confirmed title into the closure a new run reads`：closure 摘要确实移动，重读不再移动） | 命令 1 / 命令 5 |
| 新 run 从既有 closure 读 | 未改 `creativeInputClosure` / `created-task-gate.ts` / `created-run-authority.ts`；本票只是**成为** closure 的一员 | 命令 1 |

### 4.1 三条负控（证明这些用例不是空转）

每次只改一处守卫、只跑对应的一个测试文件、然后**按字节还原**并核对 SHA：

| 负控 | 变异 | 期望红 | 实测 | 还原后 SHA |
| --- | --- | --- | --- | --- |
| NC-A | `title-candidates.ts` 去掉 `answer.source !== "trusted_ui"` 判定 | 别的会话的回答不再读作 pending | **红**：`title-candidates.test.ts > … > reads pending for a skipped title and for an answer of another session`（1 failed \| 15 passed） | `2127647f…aa66` ✔ 与基线一致 |
| NC-B | `TitleCandidateEntry.tsx` 把 `locked=intake.confirmed` 改成 `const locked=false` | 已确认简报仍会渲染可写按钮 | **红**：`title-candidate-entry.test.tsx > … > keeps a confirmed brief's title fixed`（1 failed \| 10 passed） | `ee6265ff…2089` ✔ 与基线一致 |
| NC-C | `title-candidates.ts` 塞进一条本工程没有的候选标签 | 候选不再「只来自本工程」 | **红**：`… > derives at least two candidates out of this brief and nothing else` 与 `… > derives the same candidates for the same brief and different ones for another`（2 failed \| 14 passed） | `2127647f…aa66` ✔ 与基线一致 |

变异脚本：`/tmp/nl010-title-nc.sh`；汇总日志 `/tmp/nl010-title-nc.log`（脚本内 tee 记录）。
还原后磁盘 SHA 与基线**逐字节相同**（见 §2 与上表）。

---

## 5. 断点（报给 MAIN 的具体位置；本票**未改**这些文件）

1. **Host 不保留标题题的身份。**
   `src/host/creative/creative-service.ts:328` `putQuestion` 把 `question_id` 当自由字段：
   Host 不认识 `title-candidates` 这个受控身份，不派生它的内容，不让重复准备幂等，
   也不在已有答案之后拒绝开新版本。当前「固定身份 + 幂等准备」是**工作台侧**保证的，
   Host 侧只有 `question_head` 的 CAS。⇒ 要让「固定受控身份」成为 Host 事实，需要 Host 侧登记该身份。
2. **普通会话也能回答标题题。**
   `src/host/creative/creative-service.ts:484` `answerQuestion`（普通 `authenticated` 通道）
   与 `:495` `answerQuestionFromUi`（`trusted_ui` 通道）都能回答同一道题。
   创作者本人的标题应当只能从 `question.answer.ui` 走。
   本票的读回层因此**只认 `source==='trusted_ui'`**（非 trusted_ui 的回答一律读作 pending），
   但那是**应用侧**的闸门，不是 Host 事实。
3. **Host 不冻结已确认简报的题目。**
   `src/host/creative/creative-closure.ts:23` 的 `creativeInputClosure` 列出该 intake 版本的
   **每一个** question head（未答的 `answer: null`），所以任何后续的建题/回答都会移动 closure 摘要；
   而 run 绑定的是该摘要（`src/host/agent-driven/created-task-gate.ts:69` 与
   `src/host/agent-driven/created-run-authority.ts:206` 比对不一致即 `REVIEW_STALE`）。
   本票靠 app 侧 `locked=intake.confirmed` 挡住「已确认之后再改标题」，
   ⇒ **Host 若对已确认简报拒绝建题/回答，「旧 live run 固定」就会成为 Host 事实**，而不是工作台事实。
4. **交付层没有「已确认标题」这个事实。**
   本票的确认事实是**应用侧读回**（`readTitleConfirmation`）。
   `src/host/delivery/creator-handoff.ts:52` 仍写着 “The title is derived, never supplied.”，
   补充件里 `role:null`、`obtainable:false`、`NO_SERVING_ROUTE`。本票**未改该文件**。
   ⇒ 「交付层只可接已确认事实」目前在 Host 侧还没有可接的标题事实。

---

## 6. 既有失败（不是本票造成，本票也没修）

命令 2 的 4 处失败，越界文件全部来自别的 lane：

- fitness 1（app 不得导入 host/adapters/vendor）：`src/app/agent-workbench-client.ts`（**已修改**）、
  `src/app/observation/WorkflowRoutePanel.tsx`（**未跟踪**）
- fitness 2（contracts 不得依赖 React/Node/DB/adapter）：`src/contracts/workflow-route-contract.ts`（**未跟踪**）
- M2.2 fitness 13：`src/host/agent-driven/created-preview-worker.ts`、`src/host/agent-driven/created-task-store.ts`
- M2.2 fitness 6：`src/host/agent-driven/research-template-schema.ts`

这些路径**没有一个**是本票的文件。

工作树上的其它既有断（本票未触碰、未修复）：
`tests/app/m5-job-cancel.test.tsx`、`tests/host/proposal-comparison-settlement.test.ts` 的失败，
以及 `src/host/media/cover-candidate-media.ts` 曾出现的 tsc 诊断（本轮 `tsc --noEmit` 已为 0 条）。

---

## 7. 明确不声明的东西

- 本报告**没有**通过任何独立外审，**不**代表任何阶段 PASS，**不**代表 L2/L3 放行。
- 上面所有「实测」只覆盖 §3 列出的命令与 §2 列出的文件；其余为 NOT_RUN。
- 本票**未**提交、未推送、未改分支、未动用户 dirty 工作。
