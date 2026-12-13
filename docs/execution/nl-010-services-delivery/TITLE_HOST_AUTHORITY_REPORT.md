# TITLE_HOST_AUTHORITY_REPORT — NL-010 · 标题 Host 权威与客户端接缝

任务 `task_137eae60cbe0` / 派单 `ctx_ba70ab1d6442` / 终端 `term_a5b87b5a9ba4c6ed5f899902f8783f08`。
工作树：`/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`，分支 `agent-driven/main-a-integration`，
HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。
本轮**未做任何 git 写入**（无 commit / push / reset / stash / branch 改动）；用户与其它 lane 的 dirty 工作原样保留。

**本报告不自签独立外审，也不声明任何阶段 PASS。** 文中「实测」只覆盖 §3 列出的那几条命令与 §2 列出的那些文件；
其余任何阶段、任何 lane 的结论都留给 MAIN 与 Codex。

---

## 1. 做了什么

把「标题」从**工作台侧的一条约定**变成**Host 侧的事实**：受控身份由 Host 认识、内容由 Host 从
**持久化的简报**派生、同版本幂等、简报确认后冻结、普通会话写不了也答不了、标题只从 `trusted_ui`
按**当前版本**严格读回。客户端只多了一处接缝：标题太长的自检。

**没有**新增公共路由（MAIN 拥有公共合同），**没有**改普通问题协议，**没有**改 closure 摘要算法，
**没有**动 `creator-handoff.ts` / `CreationApplication`（附件同事在写），**没有**动旧 live run。

### 1.1 落点（行号取自磁盘当前字节，SHA 见 §2）

| 文件 | 状态 | 作用 |
| --- | --- | --- |
| `src/contracts/title-candidate-contract.ts` | 新增 | **双方共用的纯合同**：固定身份、候选派生、标题长度上界、投影读回判定（app 与 Host 必须同源） |
| `src/host/creative/title-authority.ts` | 新增 | **Host 权威**：内容派生与比对、冻结检查、答案形状、受控标题事实读回 |
| `src/host/creative/creative-service.ts` | 修改 | `putQuestion` 的标题分支、`#answer` 的标题门、`#assertAnswerShape` 的标题分支、新增 `readTitleFact` |
| `src/app/observation/title-candidates.ts` | 重写为转发层 | 只从 `contracts/title-candidate-contract.ts` 再导出（app 不得依赖 host） |
| `src/app/intake-client.ts` | 修改 | 标题客户端自检：空标题 / 超长标题在发送前拒绝（与 Host 同一上界） |
| `src/app/observation/TitleCandidateEntry.tsx` | 修改 | 失败文案：`TARGET_LOCKED` / `TITLE_TEXT_EMPTY` / `TITLE_TEXT_TOO_LONG` |
| `tests/agent-driven/product/title-authority-host.test.ts` | 新增 | Host 权威的 14 条真实用例（含冻结、并发谓词、老数据读回） |
| `tests/agent-driven/product/title-question-host.test.ts` | 修改 | 改为用工作台会话准备；「题目没有第二版本」+「不存在的题目版本被拒」 |
| `tests/agent-driven/product/title-candidate-entry.test.tsx` | 修改 | 客户端接缝 2 条（已确认冻结文案、超长标题不发请求） |

`src/contracts/title-candidate-contract.ts` 放在 `contracts/` 而不是 `app/` 的原因：app **不得** import host
（fitness 规则），而 Host 与 app 必须用**同一个**纯函数派生候选；合同层是唯一能同时被两边依赖、又不越界的地方。

### 1.2 同一个纯函数，双方同源

- `deriveTitleCandidates(brief)`（`title-candidate-contract.ts:117`）只取这份简报自己的
  `topic` / `concept_summary` 首句 / `tone` / `audience`，至多 3 条，`choice_id` 固定为 `title-1…3`。
  同一份简报 ⇒ 同一组候选、同一顺序、同样的 id。
- Host 在 `putQuestion` 里读的是**持久化**的那份简报（`version.content_json`，`creative-service.ts:406`），
  用同一个 `deriveTitleQuestionContent` 派生，然后**比对请求带来的内容**：
  不一致 ⇒ `INVALID_REQUEST`（`title-authority.ts:73`）。客户端因此**不能**把自己的话写进受控标题题，
  而请求里带一份正确内容是被接受的（客户端仍然带着，因为路由 schema 要求这些字段）。

### 1.3 冻结：同一写入权威 + 可证明的原子谓词

- 冻结检查在 `title-authority.ts:106` `assertTitleWritable(tx, intakeId)`：读的是**确认写下的那批行**
  （`intake_confirmation`），不是某个派生的布尔量。
- 它在**写入事务内部**被调用（`creative-service.ts:405` 建题路径、`creative-service.ts:681` 回答路径），
  而该事务在生产里是 `BEGIN IMMEDIATE`（`src/host/projects/revision-store.ts:438` 的 `atomic()`，第 439 行执行 `BEGIN IMMEDIATE`），
  在测试的内存仓库里是同步事务体（`tests/agent-driven/product/support/memory-repository.ts:197`）。
  ⇒ **检查与写入是同一步**，确认与标题写之间没有可以插进来的缝隙：
  标题写要么整体落在确认之前，要么被 `TARGET_LOCKED` 拒绝。
- §4.1 的 NC-B 把这条检查挪到**另一个事务**里，竞态用例立刻变红（答案时间戳晚于确认时间戳），
  而「确认后拒绝写入」的用例**仍然绿**——这正好把「有检查」和「检查与写同一步」两件事区分开。

### 1.4 受控标题事实的读接口（交付给 MAIN / 附件同事）

`src/host/creative/title-authority.ts:191` `readTitleFactFromTx(tx, intakeId, intakeVersion): TitleFact`
——给**已经握着事务**的调用方（handoff 就是这种）：

```ts
interface TitleFact {
  intake_id: string; intake_version: number; question_id: 'title-candidates';
  question_version: number | null; answer_version: number | null;
  state: 'confirmed' | 'pending' | 'skipped';
  title: string | null;                 // 只在 confirmed 时非空
  source: 'creator_choice' | 'creator_text' | null;
}
```

`src/host/creative/creative-service.ts:600` `service.readTitleFact({intake_id}, caller): Promise<TitleFact>`
——给**还没有事务**的调用方：它自带上下文校验（`#requireTrustedUi` + `assertIntakeOwner` + 当前简报版本）。

读回是**严格**的：

- 绑定**当前**简报版本、**当前**题目版本、**当前**答案版本；
  head 指向不存在的不可变行 ⇒ `REVIEW_STALE`（不猜、不静默）。
- 只有 `source === 'trusted_ui'` 的答案才是标题；别的会话写的答案读作 `pending`。
- `answer_choice` 必须命中这道题**存下来的**候选（老数据按它当年存的候选判定，不按今天重新派生的候选）；
- `answer_text` 必须非空（长度上界 60，与 Host 存之前那一道门同一把尺）；
- `skip` 读作 `skipped`，不是标题。

### 1.5 拒绝矩阵（Host 侧）

| 动作 | 普通会话（authenticated/driver_relay） | 工作台会话（trusted_ui） |
| --- | --- | --- |
| 写标题题 `question.put` | `ORIGIN_REJECTED`（`creative-service.ts:401`） | 允许（内容必须与派生一致） |
| 答标题题 `question.answer` | `ORIGIN_REJECTED`（`creative-service.ts:675`） | 不适用（工作台走 `question.answer.ui`） |
| 答标题题 `question.answer.ui` | `UNAUTHORIZED`（`#requireTrustedUi`） | 允许（简报未确认时） |
| 简报已确认后再写/再答标题 | `TARGET_LOCKED` | `TARGET_LOCKED` |
| 读标题事实 | `UNAUTHORIZED` | 允许；别人的 intake ⇒ `NOT_FOUND` |

### 1.6 普通问题协议没有被全局改变

- `putQuestion` 里新增的只是**一个分支**（`isTitleQuestionId(request.question_id)`）和一个默认变量 `content`；
  普通分支的 `content` 初值就是请求自己的四个字段，落库字段与改动前逐字相同
  （`creative-service.ts:479-500`，`kind/skip_allowed/prompt/choices` 由 `request.*` 换成 `content.*`，
  而 `content` 在普通分支上等于 `request.*`）。
- 普通会话**仍然**可以建题、答题（`question.answer`），工作台会话**仍然**被 `answerQuestion` 以 `ORIGIN_REJECTED` 拒绝
  （这条是改动前就有的）。
- `creativeInputClosure`（`src/host/creative/creative-closure.ts:23`）**一字未动**：closure 摘要算法没有改，
  标题题只是**成为** closure 的一个成员（新 run 会把它绑进去，旧 run 绑的是它当初读到的摘要，本票没动旧 run 的任何行）。

---

## 2. 产物 SHA256（写报告时从磁盘重算）

```
4aecddef817ad941e3f1cf68cb3af682299821cf67febe53e67d3f18e20167bb  src/contracts/title-candidate-contract.ts
b184f38370c625df4bafee1a1453ae490a41944430dccb310508e662e48af702  src/app/observation/title-candidates.ts
93a9aa8cbac43ea336246590647bbcb22b3f1a11fcc0789b35cbc961aee68de1  src/host/creative/title-authority.ts
63a6447b59a4801332499a08a29d92eed003f0dc13878f6291ef5dc710276995  src/host/creative/creative-service.ts
debd2808494e15a2d4d0748c4b5e664f5313069712e26a767d4f4e76a5625856  src/app/intake-client.ts
3c41c9ceb347e9c4a9287f6da8648ac43bb60a18a883305d4b33023d0560a1ff  src/app/observation/TitleCandidateEntry.tsx
45588957d054c13f87ad7cff47f26c15663f42356706cb3f3d7fa933dfa9071e  tests/agent-driven/product/title-authority-host.test.ts
f606dd4ad5881b239a8aaabed3787da524640d221a895ff734846e9a49843697  tests/agent-driven/product/title-question-host.test.ts
2d0499bca92b11694fac76e1d0a63d518b91aad051854c972a63ffba9fa68850  tests/agent-driven/product/title-candidate-entry.test.tsx
ef60eef1b1903ae8872f6c9c8b454b569deac7a8c20b79f95ee13bf46ff18f60  tests/agent-driven/product/title-candidates.test.ts
```

日志 SHA256：

```
4e50d187b6800ede13f67587e68801bfd1296c5deedebbe61cf20a92695acb20  /tmp/title-tests.out    （4 个标题文件，53 passed）
a9d74b419110acc78afe0d0da71f2d25c3dc0390a7a0aaa22e2cb543620a9279  /tmp/title-tests2.out   （+ creative-service，73 passed）
294966565232efab478851c77f47c09c4c77e5bc2aa211126af6963e5af21b56  /tmp/nc1.out           （去掉冻结检查 → 红）
4045de1a1fba0258013f4f0f623cd16d8598d509ca0d0d37c2b5bdee73816261  /tmp/nc2.out           （冻结检查挪出写事务 → 红）
5b060339cd1d1bab8d8883c31023698a1ef05018834fc9b4b1ed1949a539cccb  /tmp/nc3.out           （去掉工作台来源门 → 红）
5f33192b64435f273b75e3854dada9e6f26cc5e0ce354859f5c53eacf5e8256a  /tmp/nc4.out           （去掉派生一致性门 → 红）
e71a4d0e8117e044982640056a2be822fec177ed2ff09e09a5641253f322d792  /tmp/tsc.out           （3 条诊断，均在本票之外，见 §5）
```

---

## 3. 实际命令与 exit code

| # | 命令 | exit | 结果 |
| --- | --- | --- | --- |
| 1 | `pnpm exec vitest run tests/agent-driven/product/title-authority-host.test.ts tests/agent-driven/product/title-question-host.test.ts tests/agent-driven/product/title-candidates.test.ts tests/agent-driven/product/title-candidate-entry.test.tsx` | **0** | Test Files 4 passed (4)；Tests **53 passed (53)**，29.70s |
| 2 | `pnpm exec vitest run`（同上 4 个文件）+ `tests/agent-driven/product/creative-service.test.ts` | **0** | Test Files 5 passed (5)；Tests **73 passed (73)**，38.42s（新增 20 条普通问题协议用例全绿） |
| 3 | `pnpm exec tsc --noEmit` | **2** | **3 条诊断**，全部在本票之外（见 §5）；本票的 10 个文件**零诊断** |
| 4 | NC-A：`title-authority.ts` 去掉冻结判定后跑 NC-1/NC-2 两个 Host 文件 | **1** | **红**：`fixes the title once the brief is confirmed`（1 failed \| 23 passed） |
| 5 | NC-B：把冻结检查挪到写事务**之外**后跑同两个文件 | **1** | **红**：`never lets a title answer land after a confirmation`（1 failed \| 23 passed），断言 `expected 1794000004000 to be less than 1794000003000` |
| 6 | NC-C：去掉「工作台才可写标题题」这道门后跑 `title-authority-host.test.ts` | **1** | **红**：`refuses an ordinary session that writes the title question`（1 failed \| 13 passed） |
| 7 | NC-D：去掉「请求内容必须与派生一致」这道门后跑 `title-authority-host.test.ts` | **1** | **红**：`refuses a request that brings its own candidates`（1 failed \| 13 passed） |
| 8 | 还原后重跑命令 2 | **0** | 73 passed (73)（与 §2 的 SHA 逐字节一致） |

**NOT_RUN（明确未跑）**：

- 未跑整目录 `tests/agent-driven/product`、未跑全量 `pnpm test` —— 按 lane 约定，重型/全量测试须 MAIN 资源预约。
- 未跑 `tests/architecture`（fitness 套件）—— 本票新增的 `src/contracts/title-candidate-contract.ts` 只 import
  `./agent-driven-types.js`（纯类型），**不** import react / node:* / host / adapters / vendor，
  按规则它应是合规的，但**我没有实测**，留给 MAIN/Codex。
- 未跑任何真实渲染、GPU、FFmpeg、浏览器端到端流程；本票只用到临时内存仓库与 happy-dom。
- 未跑与本票无关的既有失败用例（见 §5）。

---

## 4. 逐条对照目标

| 目标 | 落点（用例名） | 证据 |
| --- | --- | --- |
| 只做标题 Host 权威与客户端接缝 | 本轮新增/修改文件共 10 个，见 §1.1；未新增公共路由 | §1.1 |
| 保留固定身份 | `title-candidates` 由 Host 认识（`isTitleQuestionId`），普通会话写它 ⇒ `ORIGIN_REJECTED` | 命令 2 / 命令 6 |
| Host 用**同一纯函数**按 intake 持久化事实派生候选 | `derives the candidates from the persisted brief`（存储行 == `deriveTitleCandidates(BRIEF)`）；`refuses a request that brings its own candidates`（⇒ `INVALID_REQUEST`） | 命令 2 / 命令 7 |
| 同版本幂等 | `prepares the same question again on the same brief version`（同版本再来一次 ⇒ 同一个 question_id/version，仓库里只有 `question_version = [1]` 一行）；`gives the title question no second version` | 命令 2 |
| 拒绝普通 Agent 写入受保护标题题**和**回答 | `refuses an ordinary session that writes the title question`；`refuses an ordinary session that answers the title question`（两条都是 `ORIGIN_REJECTED`） | 命令 2 / 命令 6 |
| 从 trusted_ui 读、严格验证当前版本、已选/手填/跳过按合同 | `reads the creator's own title out of the workbench`（选候选 → `creator_choice`；手填 → `creator_text`；答案版本 1→2）；`reads a skipped title as skipped and not as a title`（`skip` → `skipped`）；`reads the title only from a trusted workbench session`（普通会话 `UNAUTHORIZED`、他人 intake `NOT_FOUND`） | 命令 2 |
| 确认后不再改标题（同一写入权威） | `fixes the title once the brief is confirmed`（再答一次、再准备一次 ⇒ 都 `TARGET_LOCKED`；已确认的标题**没变**） | 命令 2 / 命令 4 |
| 覆盖确认与标题写并发的原子谓词 | `never lets a title answer land after a confirmation`（真并发：答案要么被 `TARGET_LOCKED` 拒绝，要么其 `recorded_at` **严格早于**确认的 `issued_at`） | 命令 2 / 命令 5 |
| 不全局改普通问题协议 | `leaves the ordinary question protocol alone after the confirmation`（确认之后普通会话仍可建题、答题，答案 `source = driver_relay`）；`creative-service.test.ts` 20 条全绿 | 命令 2 |
| 不改 closure 摘要算法、不动旧 live run | `src/host/creative/creative-closure.ts` 未出现在本轮改动里（§2 的 SHA 列表没有它）；`title-question-host.test.ts` 的 `binds the confirmed title into the closure a new run reads` 仍绿（closure 会因新答案移动，重读不再移动） | §1.6 / 命令 2 |
| 冻结前后负控 | NC-A / NC-B（见 §4.1） | 命令 4 / 命令 5 |
| 老数据读回 | `reads the data that was written before the Host owned the title`（工作台旧写法写进仓库的标题题，读回并按**当年存的候选**判定）；`does not read an answer of another session as a title`（旧写法里来自 `driver_relay` 的答案读作 `pending`）；另有「从未准备过标题题的 intake 读作 `pending`」 | 命令 2 |
| 客户端接缝 | `says that a confirmed brief fixed the title`（`TARGET_LOCKED` 文案）；`refuses a title that is too long before it sends anything`（61 字标题 ⇒ 客户端自检拦住，**0 次请求**） | 命令 1 / 命令 2 |
| 交付给 MAIN 的受控标题读接口与上下文校验 | §1.4（`readTitleFact` + `readTitleFactFromTx`） | — |
| 先不改 creator-handoff.ts / CreationApplication | 这两个文件**本轮未改**（见 §6 的核验） | §6 |

### 4.1 四条负控（证明这些用例不是空转）

每次只改一处守卫、只跑对应的测试文件、然后**按字节还原**并核对 SHA：

| 负控 | 变异 | 期望红 | 实测 | 还原后 SHA |
| --- | --- | --- | --- | --- |
| NC-A | `title-authority.ts`：`if (confirmations.length > 0)` → `if (confirmations.length > 0 && false)`（冻结检查失效） | 已确认简报仍能改标题 | **红**：`fixes the title once the brief is confirmed`（1 failed \| 23 passed） | `93a9aa8c…de1` ✔ 与基线一致 |
| NC-B | `creative-service.ts`：把 `assertTitleWritable` 从写事务里挪到**另一个事务**（模拟「检查与写不是同一步」） | 标题写可以落在确认之后 | **红**：`never lets a title answer land after a confirmation`（`expected 1794000004000 to be less than 1794000003000`）；冻结用例**仍绿** | `63a6447b…995` ✔ 与基线一致 |
| NC-C | `creative-service.ts`：去掉 `if (!isTrustedUi(caller))` 这道门 | 普通会话能写受控标题题 | **红**：`refuses an ordinary session that writes the title question`（1 failed \| 13 passed） | `63a6447b…995` ✔ 与基线一致 |
| NC-D | `creative-service.ts`：去掉 `assertTitleQuestionContent(request, derived)` | 客户端能把自己的内容写进受控标题题 | **红**：`refuses a request that brings its own candidates`（1 failed \| 13 passed） | `63a6447b…995` ✔ 与基线一致 |

四条还原后的磁盘 SHA 与 §2 的基线**逐字节相同**（`sha256sum` 复核，见 §2）。

---

## 5. 既有失败与本票无关的诊断（本票未修）

`pnpm exec tsc --noEmit` 的 3 条诊断，全部落在**别的 lane 的未跟踪文件**里，本票的文件**零诊断**：

- `tests/agent-driven/media/project-cover-candidate.test.ts(205,63)`、`(281,92)`（media lane，未跟踪）
- `tests/app/JobCancelControl.test.tsx(34,3)`（app lane，未跟踪）

工作树上的其它既有 dirty（本票**未触碰**）：
`src/host/creative/creative-service.ts` 里另有 `researchEnabled` / `intake_profile` 相关改动
（research lane 的 dirty 工作，与标题无关，**不是**本轮写的，本轮没有碰那几行）；
`src/host/creative/` 下 `execution-guard.ts`、`execution-profile.ts`、`fixed-workflow-service.ts`、
`personal-outline-plan.ts`、`product-repository.ts`，以及 `src/app/observation/` 下若干文件。

---

## 6. 断点与留给 MAIN 的判断（本票**未**改这些地方）

1. **`creator-handoff.ts` 仍写着「The title is derived, never supplied.」**
   —— `src/host/delivery/creator-handoff.ts:52`（附件同事正在写这个文件，本票按派单**没有**动它；
   它在工作树上是未跟踪的新文件，`src/host/agent-driven/creation-application.ts` 也有别的 lane 的改动，
   **都不是本票写的**）。
   ⇒ 交付层要接「已确认标题」，请用 §1.4 的 `readTitleFactFromTx`（你已经有事务）或
   `service.readTitleFact`（自带 trusted_ui + owner 校验）。**注意**：那个模块目前**不接受**调用方提供标题，
   这一点由附件同事决定，本票没有替他改。
2. **Host 侧没有 `readTitleFact` 的公共路由。**
   本票按派单**没有新增路由**（公共合同归 MAIN）。若交付层需要走 HTTP 取标题，需要 MAIN 登记一条路由；
   在那之前，只有已经在事务里的调用方能读到这个事实。
3. **冻结的作用域是「整个 intake」，不是「某个简报版本」。**
   `assertTitleWritable` 读的是该 intake 的**任何**一条 `intake_confirmation` 行，
   与投影里 `intake.confirmed` 的语义一致（投影同样是「有任一确认行即为已确认」）。
   ⇒ 一旦确认过，**之后新建的简报版本也不能再改标题**。这是保守选择：与既有投影语义一致，
   且不会出现「已绑定的 closure 还在、标题却能改」的情况。若 MAIN 认为应按版本作用域，请明示，我按裁定改。
4. **标题题没有「第二个版本」，因此标题分支不检查 `expected_question_version`。**
   同一简报版本再次准备 ⇒ 直接返回已存的那道题（幂等），而不是 `REVISION_CONFLICT`。
   普通问题的版本语义**没有**被改。
5. **读回只认当前简报版本。**
   简报移动到新版本后，旧版本的标题题不是新版本的标题（读作 `pending`）。
   新版本需要重新准备标题题。
6. **closure 摘要会因为标题题本身（哪怕未答）的存在而移动。**
   `creativeInputClosure` 列出该 intake 版本的每一个 question head（未答的 `answer: null`），
   所以**准备**标题题就会移动 closure 摘要——普通题目本来就是这样，本票没有改这个算法，
   也没有改任何旧 run 的绑定。⇒ 标题题要在 run 绑定 closure **之前**准备好；
   而冻结（确认之后既不能再准备、也不能再回答标题）保证**确认之后 closure 不会再因标题而移动**，
   所以确认之后创建的 run，其绑定是稳的。

---

## 7. 明确不声明的东西

- 本报告**没有**通过任何独立外审，**不**代表任何阶段 PASS，**不**代表 L2/L3 放行。
- 上面所有「实测」只覆盖 §3 列出的命令与 §2 列出的文件；其余为 NOT_RUN。
- 本票**未**提交、未推送、未改分支、未动用户 dirty 工作、未动 `creator-handoff.ts` 与 `CreationApplication`。
