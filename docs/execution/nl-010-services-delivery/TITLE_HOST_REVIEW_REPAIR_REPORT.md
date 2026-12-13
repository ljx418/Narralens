# TITLE_HOST_REVIEW_REPAIR_REPORT — NL-010 · 标题 Host 复盘修复（两个冻结红灯 + 旧 Run 绑定）

任务 `task_81896ccaff30` / 派单 `ctx_1ad7eb4cb27d` / 终端 `term_964b39f2-431b-4f1d-817a-fb609ba8b347`。
工作树：`/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`，分支 `agent-driven/main-a-integration`，
base/HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`（本轮**未做任何 git 写入**：无 commit / push / reset / stash / branch 改动；
用户与其它 lane 的 dirty 工作原样保留，`git status --porcelain` 仍为 316 项）。

lane = product（标题模块 + intake-client/标题 app 接缝 + 聚焦用例）；wave = NL-010；
ticket = `TITLE_HOST_REVIEW_HOLD.md` + `NL010_TITLE_R2_INDEPENDENT_REVIEW.md`；
contract_sha = `docs/agent-driven-v1/cp-a0/contract-vectors.json` `93dcc5b9803835a53765a1a9216999f4e5e42d34ec6162039d438b2f560c35d3`；
status = **候选实现（CODE_CANDIDATE_FOR_REVIEW）**。

**本报告不自签独立外审，也不声明任何阶段 PASS，也不代表 L2 / L3 / R6 放行。**
文中「实测」只覆盖 §3 列出的那些命令；其余任何阶段、任何 lane 的结论留给 MAIN 与 Codex。

---

## 0. 三个要求 → 落点表（行号取自磁盘当前字节）

| 要求 | 根因（冻结红灯的落点） | 本轮落点 | 证据 |
| --- | --- | --- | --- |
| 红灯 R1：`prepare` → `confirm` 冻结了仍未定的标题 | `confirmIntake` 从不读标题状态 ⇒ 确认把版本连同 open 的标题一起冻结，之后再答必然 `TARGET_LOCKED`（创作者永远答不了） | 确认**在同一写事务内**裁决标题：`creative-service.ts:302` `assertTitleSettledForConfirmation(tx, intake_id, intake_version)`（判定在 `title-authority.ts:360`）⇒ 未定的标题让确认返回 `APPROVAL_REQUIRED`（HTTP 428），**不写确认行、不冻结版本** | §3 探针（红→绿）、§4 NC-1 |
| 红灯 R2：新简报版本继承旧版本草稿 | 草稿只按「问题版本 + 候选 id」索引，而候选 id 在新版本里**重复**；`IntakeInbox` 的 React key 又只按 intake id ⇒ 旧草稿被读成新版本的候选、旧回包写进新版本 | 作用域键 `scope = intake_id@version:brief_sha256`（`TitleCandidateEntry.tsx:72`）：草稿、pending、notice、幂等键全部按 scope 归属；迟到回包只在 `scopeRef.current===scope` 时才刷新或报错（`:104-112`） | §3 探针（红→绿）、§3 组件用例 |
| 「真正验证旧 Workflow Run 绑定」 | 既有 `title-frozen-run-closure.test.ts` **只声明**「a run binds 的 closure」，却从未真正 prepare 一个 run，也从未向冻结版本注入一个历史同 ID 的题 | 新增 `tests/agent-driven/integration/title-run-binding.test.ts`：真跑 `FixedWorkflowService.prepareRun`，逐项对照 run 行 / plan 行 / definition 门 / 唯一一条 `workflow.run.prepared` 事件 / 从活行重算的 closure 摘要；冻结版本上的历史同 ID 标题写被拒后，这些**全部不变** | §3 命令 6、§4 NC-7 |

---

## 1. 做了什么

### 1.1 Host：确认简报与受保护标题**在同一写事务**里裁决

- `creative-service.ts:302`（在 `confirm_brief` 选择检查之后、**写确认行之前**）：
  `assertTitleSettledForConfirmation(tx, request.intake_id, request.intake_version)`。
  幂等重放仍在最前 ⇒ 已完成确认的重放照旧返回原决定；被拒的确认**不留收据**。
- 判定本体 `title-authority.ts:360`：读的是**同一批行**（`question_head`/`question_version`/`answer_head`/`answer_version`），
  与标题写入读的是同一批行 ⇒ 检查与写不可能互相穿插。
- 拒绝用**已冻结的公共错误码** `APPROVAL_REQUIRED`（`trusted-context.ts:71`，HTTP 428，`retryable:false`），
  **没有新增码、没有改公共合同**。

### 1.2 标题可选；已建题必须先结算

- **没有标题题** ⇒ `present:false` ⇒ 直接放行确认（「无题可确认」）。
- **有标题题但还没答** ⇒ 拒绝确认（`reason:"open"`）。
- **有标题题且已结算** ⇒ 放行。三种结算都算：
  - 可信选择（`answer_choice` + 该题自己的候选）；
  - 手填标题（`answer_text`，非空、长度合规、`choice_id` 为 null）；
  - **跳过**（`action:"skip"`，且 `text`/`choice_id` 均为 null、题目 `skip_allowed` 为真）。
- 其它形状（答非本题、答了别的摘要、来源不可信、跳过了但题不允许跳过、手填超长…）都读作**未定** ⇒ 确认被拒。

### 1.3 未确认版本仍允许改；历史已确认但不合格的数据**保留**并指向新版路径

- 冻结**按确切 `intake_version`**（沿用上一轮裁定）：已确认的旧版本标题写仍然是 `TARGET_LOCKED`；
  **新的未确认版本仍可准备并结算自己的标题**（本轮用例实测，见 §4 NC-7）。
- 「历史已确认但没有合格标题」的记录**保留不动**：不删、不改写、不补写标题；读回是 pending；
  界面上给出明确的新版路径（`TitleCandidateEntry.tsx` 的锁定文案：「内容已确认，但标题还没有定下来；这条记录保留。
  想定标题请回到 Agent 调整简报，用新版本再确认一次。」）。

### 1.4 历史读回：**先验 trusted，再判 skip**（Host 与 app 同序）

两侧都是同一个顺序，结论必然一致：

| 顺序 | Host（`title-authority.ts` `readTitleSettlementFromTx`，`:199`） | app（`title-candidate-contract.ts` `readTitleConfirmation`，`:211`） |
| --- | --- | --- |
| 1 | 题目行主体：`intake_id`/`intake_version`/题面摘要/`titleQuestionConforms` | 题目是本简报自己的（`titleQuestionConforms`） |
| 2 | 简报摘要：题目行摘要 == 版本摘要 | `question.input_digest === intake.brief_sha256` |
| 3 | 答案身份：`answer_id`/`answer.version` 与行一致 | 答案存在且 `answer.input_digest === intake.brief_sha256` |
| 4 | 答案摘要 | — |
| 5 | **来源**：答案 `source !== "trusted_ui"` ⇒ 未定（**在判 skip 之前**） | **来源**：`answer.source !== 'trusted_ui'` ⇒ pending（**在判 skip 之前**） |
| 6 | 形状：skip / answer_text / answer_choice 各自成立 | 同左 |

- 判据摘要：**来源不可信**（例如别人会话里写的 skip）**不是**「决定跳过」，只是别人的一句话 ⇒ 读作未定。

### 1.5 UI 草稿与迟到回包按 `intake_version` 独立

- `TitleCandidateEntry.tsx:72`：`const scope=\`${intake.intake_id}@${intake.version}:${intake.brief_sha256}\`;`
- 草稿：候选编辑 `edits` 键 = `scope|questionVersion|choiceId`；手填 `customs` 按 scope 存（原来是一根 `custom` 字符串）⇒
  **新版本没有旧版本的草稿**，即使候选 id 重复。
- pending / notice：都带 scope；`busy = pending===scope`，`error` 只在 `notice.scope===scope` 时显示。
- 迟到回包：`prepare`/`submit` 结束后都先问 `scopeRef.current===scope` 再刷新或报错 ⇒
  旧版本的回包**不会**刷新新版本、不会在新版本上弹错、不会把新版本的按钮置灰。
- 幂等键也按 scope：`${scope}:${slot}`。
- 父层（`IntakeInbox.tsx:14/27/69/72`）新增 `titleBusy` 记录：标题区在等 Host 时，确认按钮禁用；
  父层用的是**自己读到的那份 questions 投影**（读的时候标题还没准备），所以父层不能自己判断标题是否已定 ⇒ 由子区上报。
- 确认被拒时，`intake-client.ts:29` 把 Host 的 `code` 带回页面（`readAgentFailure`，`:35`），
  `IntakeInbox.tsx` 把 `APPROVAL_REQUIRED` 显示成「标题还没有定下来，这次没有确认创作内容；…」，
  其余失败仍是原来的「确认结果尚未核实…」。**没有**把失败显示成成功。

### 1.6 旧 Workflow Run 绑定：**真跑一次 run**（新增用例）

`tests/agent-driven/integration/title-run-binding.test.ts`（新文件）证明的是**事实**，不是声明：

1. 夹具 `createdProjectFixture({title:'choice'})`（**新增的加法选项**，默认 `'none'` ⇒ 既有调用方行为不变）：
   在确认**之前**准备标题题并用可信 UI 选第一个候选 ⇒ 被确认的简报版本自带创作者自己的标题，
   它的 closure 里就有那道题与那个答案。
2. 真跑 `FixedWorkflowService.prepareRun`（`template_id:'local-short-film'`）：run 的 `scope.input_digest`、
   `plan_version.input_digest`、definition 门的 `input_digest`、**唯一一条** `workflow.run.prepared` 事件的
   `input_digest`，都等于**从活行重算**的 closure 摘要（不是测试手里留的值）。
   用例另外断言 closure 里那道题的 `answer.answer_id` 就是创作者那个答案 ⇒ **run 绑的确实是含标题的那份 closure**。
3. 冻结版本上的**历史同 ID 标题写**（建题 + 答一版）都被拒（`TARGET_LOCKED`）之后：
   run 行、plan 行、prepared 事件、从活行重算的 closure 摘要、`film.html` 字节、`active commit` **全部不变**；
   并且 `authorizeRun`（真实生产路径）仍按这个绑定签发授权，`grant.scope.input_digest` 等于该摘要
   ⇒ **绑定是活的，不是一句声明**。
4. **后来的简报版本**带**同名**标题题并结算标题之后：旧 run 的绑定**不动**（仍是旧版本、旧摘要），
   旧版本的 closure 重算不变，新版本有自己的 closure 摘要和自己的标题事实。

本轮**没有**跑 `CreatedTaskStore.reserve`（那会造一个 job），任务闸门那条更重的路径**未跑**（见 §5）。

---

## 2. 改动文件与 SHA256（写报告时从磁盘重算）

| 文件 | 状态 | 本轮作用 |
| --- | --- | --- |
| `src/host/creative/title-authority.ts` | 修改（未跟踪，承上一轮） | 结算读回 `readTitleSettlementFromTx`、确认门 `assertTitleSettledForConfirmation`、`readTitleFactFromTx` 改为委托结算 |
| `src/host/creative/creative-service.ts` | 修改 | **本轮只加了三处**：import（`:44`）、确认事务内的调用（`:302`）、doc 注释（`:260-261`）。文件内其余 diff 属于既有 dirty 工作（标题模块上一轮 + 其它 lane 的研究面），**不是本轮的** |
| `src/contracts/title-candidate-contract.ts` | 修改（未跟踪，承上一轮） | `readTitleConfirmation`：**先验来源，再判 skip**；其余形状判据补齐 |
| `src/app/observation/TitleCandidateEntry.tsx` | 修改（未跟踪，承上一轮） | scope 化的草稿 / pending / notice / 幂等键；迟到回包按 scope 丢弃；锁定文案分「已定 / 未定」两种 |
| `src/app/observation/IntakeInbox.tsx` | 修改 | `titleBusy` + 上报回调；确认按钮在标题区等待期间禁用；未定时给出可见提示；`APPROVAL_REQUIRED` 单独文案 |
| `src/app/intake-client.ts` | 修改 | `readAgentFailure(response, fallback)` 带兜底码；`confirmIntake` 把 Host 的 `code` 带回页面 |
| `tests/agent-driven/product/title-authority-host.test.ts` | 新增（未跟踪） | Host 侧用例 26 条：确认门、跳过、可信顺序、历史保留、重放 |
| `tests/agent-driven/product/title-candidate-entry.test.tsx` | 修改（未跟踪） | 组件用例 17 条：跨版本草稿隔离、迟到回包、锁定文案 |
| `tests/agent-driven/integration/helpers/created-project-fixture.ts` | 修改 | **加法选项** `title?:'none'|'choice'`（默认 `'none'`）：在确认前准备并结算标题；返回 `titleQuestion`/`titleAnswer` |
| `tests/agent-driven/integration/title-run-binding.test.ts` | **新增** | 旧 Run 绑定的真实用例（2 条） |
| `tests/agent-driven/headless/personal-intake-entry.test.ts` | 修改 | 浏览器用例改为**按标签**定位确认按钮（见 §5 限制） |

SHA256：

```text
8f4369fc55645cf5a3fe37286d9895ae02e2bd8b7e620305e3d5c312dd6bc032  src/host/creative/title-authority.ts
19e749b6112677bff69fe0d14f8d362c6e43622a4e97d05fa4a1b369c2b2b43e  src/host/creative/creative-service.ts
a1ce5969acfb4985c1351a0030952c7fca0b1b1eec92c0c73d4515eb51c6802a  src/contracts/title-candidate-contract.ts
449f09c7adb16c15ddcddd061e7cc725a8fd81fb1a824c5c118a99d6160ed876  src/app/observation/TitleCandidateEntry.tsx
5b9cb9bb22f7af515f0a28b10bdbcd6167fc54d29d592927e10cea2915227676  src/app/observation/IntakeInbox.tsx
0cba21b558464f2357d5a1178025165a8c1029850768799dcf751d9762bfb51c  src/app/intake-client.ts
942beb984c0a8431434d4b86f4efba8a8715aff539d7dec324e5c807e092c172  tests/agent-driven/product/title-authority-host.test.ts
8362af70d948dac1bd750f25233c646086e8f287ce46e8dbe914c2be92d14d3f  tests/agent-driven/product/title-candidate-entry.test.tsx
f3f350f5a3a63170206eca230cc34f03cc17dc8ddb8ec8bf5e8858dc10ca2bce  tests/agent-driven/integration/helpers/created-project-fixture.ts
afa06f9b6bd9596a91b5ba2980b2980261d647df993b271bd39ac607c909aefd  tests/agent-driven/integration/title-run-binding.test.ts
5fe9a1783beda34da88ab06dc3fada4bd45630f71fa1fe35a8d68c0520508f8e  tests/agent-driven/headless/personal-intake-entry.test.ts
```

未跟踪但被本轮依赖的既有文件：`src/app/observation/title-candidates.ts`（app 侧的契约再导出）、`src/host/creative/product-repository.ts`（行类型）。

**禁改路径核对**：本轮**没有**改 `delivery` / `CreationApplication` / 封面 / 共享 Jobs / 公共合同 / DDL / schema；
`src/host/creative/creative-closure.ts`（闭包算法）**一字未改**
（`git diff -- src/host/creative/creative-closure.ts` 为空，SHA `d55c1a06ef542eaf1d1d1bf697231676d6f9e1819f312b4ddaf9329a3467b800`）。

---

## 3. 实际命令与 exit code

工作目录一律 `/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`。

| # | 命令 | exit | 结果 |
| --- | --- | --- | --- |
| 1 | `NODE_ENV=development node --import tsx --input-type=module < /tmp/nl010/probe.mjs`（**修复前**） | **1** | 红灯复现：`{"prepareThenConfirmLeavesUnanswerableTitle":true,"confirmThenPreparePreservesVersionLock":true,"newBriefInheritsOldCandidateDraft":true,"newBriefInheritsOldCustomDraft":true}` |
| 2 | 同上（**修复后**，最终态复跑） | **0** | `confirm-after-prepare status 428 {"code":"APPROVAL_REQUIRED","http_status":428,"retryable":false,…}` + `{"prepareThenConfirmLeavesUnanswerableTitle":false,"confirmThenPreparePreservesVersionLock":true,"newBriefInheritsOldCandidateDraft":false,"newBriefInheritsOldCustomDraft":false}` |
| 3 | `node_modules/.bin/vitest run tests/agent-driven/product/title-authority-host.test.ts` | 0 | 26 passed |
| 4 | `node_modules/.bin/vitest run tests/agent-driven/product/title-candidate-entry.test.tsx` | 0 | 17 passed |
| 5 | `node_modules/.bin/vitest run tests/agent-driven/product/{title-authority-host,title-candidate-entry,title-candidates,title-question-host,intake-creation-decision}` | 0 | 5 files / **72 passed** |
| 6 | `node_modules/.bin/vitest run tests/agent-driven/integration/{title-candidate-gateway,title-frozen-run-closure,title-run-binding,pending-intakes}` | 0 | 4 files / **8 passed**（日志 `/tmp/nl010/integration-title.log`） |
| 7 | `node_modules/.bin/vitest run tests/agent-driven/product/{creative-service,creator-workbench,fixed-workflow-service}` | 0 | 3 files / **76 passed** |
| 8 | `node_modules/.bin/vitest run tests/agent-driven/product/observation-ui.test.tsx` | 0 | 95 passed |
| 9 | `node_modules/.bin/vitest run tests/agent-driven/headless/{created-native-entry,owned-project-entry,workbench-session}` | 0 | 3 files / 3 passed |
| 10 | `node_modules/.bin/vitest run tests/agent-driven/headless/research-intake-view.test.tsx` | 0 | 2 passed |
| 11 | `node_modules/.bin/vitest run tests/agent-driven/headless/personal-intake-entry.test.ts` | 0 | 1 passed（真实 Chrome） |
| 12 | `node_modules/.bin/tsc --noEmit` | **0** | 0 行输出（无类型错误） |

探针文件：`/tmp/nl010/probe.mjs`，SHA256 `01f4ba21fb9739956d974ae3768760a1776ba5d6f887dbcf3f076242d8338cc0`
（**逐字复制**自 `NL010_TITLE_R2_INDEPENDENT_REVIEW.md` 的复现脚本，未改一行）。

### 本轮真实失败（保留，不抹）

| 失败 | 现象 | 根因 | 处理 |
| --- | --- | --- | --- |
| F1 | `title-run-binding.test.ts` 首跑 2 failed（`Cannot read properties of undefined (reading 'map')`；两个版本 closure 摘要相同） | `ProductRepository.transaction` 返回 **Promise**（`product-repository.ts:1023`），我按同步用了 ⇒ 拿到的是 Promise 本身 | 全部改为 `await` 后重跑 **2 passed** |
| F2 | `title-frozen-run-closure.test.ts` 1 failed（`expected 'confirmed' to be 'pending'`） | **我自己引入的**：夹具新增选项 `title` 默认值是 `undefined`，判断写成 `title!=='none'` ⇒ **所有**夹具调用都准备了标题 | 默认值改为 `'none'`（显式默认），复跑通过 |
| F3 | `personal-intake-entry.test.ts` 1 failed（`PERSONAL_INTAKE_UI_NOT_READY`） | 用例点的是 details 里**第一个** button；上一轮把标题区挂在确认按钮**上方** ⇒ 点到「准备标题候选」 | 改为**按标签**定位确认按钮（生产侧未动），复跑通过 |

### NOT_RUN（明确未跑）

- **整 product / 整仓测试**：未跑（只跑 §3 列出的聚焦套件）。
- `CreatedTaskStore.reserve` / 任务闸门那条更重的路径：**未跑**（会造 job；新用例改用 `authorizeRun` + 从活行重算 closure 来证明绑定是活的）。
- **`vite build`（重建 bundle）**：未跑 ⇒ 浏览器用例跑的是工作树里**既有**的构建产物。
- **渲染 / 媒体任务**：未触发（新用例只到 project bootstrap 与 `prepareRun`，run 停在 `ready`）。
- 变异回归（「改一处 → 钉它的用例必须红 → 逐字节还原」）：**本轮未做**。
- L2 / L3 / R6 / 任何阶段验收与外审：未跑，留给 MAIN 与 Codex。

---

## 4. 反向控制（每条都断言反面事实；实现回退则必红）

| # | 反向控制 | 落点 |
| --- | --- | --- |
| NC-1 | 标题**未定** ⇒ 确认被拒（`APPROVAL_REQUIRED`）、**不写确认行**、版本**未冻结**；随后「稍后再说」⇒ 确认成功 | `title-authority-host.test.ts`「does not confirm a brief version whose title question is still open」 |
| NC-2 | **历史已确认但没有合格标题**的记录**保留**：不删不改、不补写；标题读作 pending；此时再答 ⇒ `TARGET_LOCKED`（补不回来了，只能走新版路径） | 同文件「keeps a confirmation that was written while the title was open」 |
| NC-3 | **普通问题**不受影响：普通 open 题仍然挡住确认（标题门不吞掉普通题的门） | 同文件「leaves an open ordinary question out of the confirmation」 |
| NC-4 | 一个幂等键 ⇒ **一条**确认行（重放不产生第二条） | 同文件「replays one confirmation with one key and one row」 |
| NC-5 | 先确认后 prepare 仍然被拒（版本锁没被这一轮放松） | 探针 `confirmThenPreparePreservesVersionLock:true` |
| NC-6 | 两侧同序：来源不可信的 skip 在 Host 与 app 两侧都读作**未定** | `title-authority-host.test.ts` + `title-candidate-entry.test.tsx` |
| NC-7 | 旧 run 绑定在**后来的简报版本**上不动；冻结版本上的历史同 ID 标题写被拒后，run 行 / plan / prepared 事件 / closure 重算 / `film.html` 字节 / commit 全部不变，且 `authorizeRun` 仍按同一摘要签发 | `title-run-binding.test.ts` 两条 |
| NC-8 | 跨版本草稿隔离：旧版本的候选草稿与手填草稿**不出现**在新版本；旧版本的迟到回包**不刷新**新版本、不在新版本弹错、不置灰新版本的按钮 | `title-candidate-entry.test.tsx` 两条 |

---

## 5. 限制、断点与留给 MAIN 的判断

1. **复用已冻结的公共错误码**：确认被拒用 `APPROVAL_REQUIRED`（`trusted-context.ts:71`，HTTP 428，`retryable:false`），
   **没有新增码、没有改公共合同**。若 MAIN 认为「等标题」应当有专门的码，那是公共合同的改动，需要 MAIN 决定。
2. **`readTitleFactFromTx` 的语义有两处变化**（本轮，标题模块范围内）：
   (a) 跨版本绑定的读回**不再抛 `REVIEW_STALE`**，改为读作 pending；
   (b) 判序从「先判 skip」改为「**先判来源**再判 skip」。
   仓内没有任何用例依赖旧的 `REVIEW_STALE` 行为（已用 §3 命令 3/5 覆盖的用例核对），但这是**公共语义**，请 MAIN / Codex 复核。
3. **浏览器用例跑的是既有 bundle**：工作树的 `dist/assets/index-Cqu22ueW.js` 构建于 **2026-12-08 18:06**，
   **早于本轮源码改动** ⇒ 该用例证明的是「接入流的形状」（真实浏览器、真实 Host、真实 UI handler），
   **不是**本轮新 UI 代码本身；本轮新 UI 代码由组件用例（17 条）覆盖。
   **重建 bundle 是全局动作，本轮没有做**（留给 MAIN 决定何时重建）。
4. **F3 的修法在测试侧**：浏览器用例改为按标签定位确认按钮（生产侧未动）。根因是**上一轮**把标题区挂在确认按钮上方，
   而该用例点的是「第一个 button」——这是既有 dirty 工作留下的破口，本轮发现并修好；
   若 MAIN 更希望生产侧给确认按钮一个稳定钩子（例如 `data-nl-confirm`），请 MAIN 指定，本轮**没有**加。
5. **夹具是加法的**：`createdProjectFixture({title:'choice'})` 默认 `'none'`，既有调用方行为逐字不变；
   但该夹具现在会**多准备一道标题题**，凡是断言「intake 里只有 N 个问题」的用例若改用该选项需重新核对。
6. **旧 run 绑定的「活」验证**用的是 `authorizeRun` + 从活行重算 closure 摘要；
   **任务闸门（`CreatedTaskGate`）那条更重的路径未跑**（§3 NOT_RUN）。
7. **未做变异回归**（§3 NOT_RUN）；反向控制是断言层面的，不是变异层面的。
8. **并发**：本轮没有动其它 lane 的 dirty 文件（`creative-service.ts` 里研究面的 diff、其它 lane 改的
   `src/contracts/agent-driven-types.ts` 等都原样保留）；`tsc --noEmit` 当前为 0 错误（早前一轮它报过 5 个
   来自其它 lane 未跟踪文件的错误，现已不在）。

---

## 6. 明确不声明的东西

- **不**自签独立外审；**不**声明任何阶段 PASS；**不**代表 L2 / L3 / R6 放行。
- **不**声明本轮改动的代码通过了整仓回归（只跑了 §3 的聚焦套件）。
- **不**声明浏览器用例覆盖了本轮的新 UI 代码（bundle 早于本轮改动，见 §5.3）。
- **不**声明旧 run 绑定已被任务闸门整条链路验证（闸门那条未跑，见 §5.6）。
- **不**声明做了变异回归（未做，见 §3 NOT_RUN）。
- **不**做过任何 git 写入（无 commit / push / reset / stash / branch 改动），用户的 dirty 工作原样保留。

### 交给 MAIN / Codex 的下一步（按顺序）

1. 先复核 §5.2 的两处语义变化（`REVIEW_STALE` 消失、来源先于 skip）与 §5.1 的错误码选择。
2. 再复核新用例 `title-run-binding.test.ts` 是否真的钉住了「旧 run 绑定」这一条（尤其 F1/F2 两处返修）。
3. 决定何时重建 `dist`（§5.3）与是否给确认按钮加稳定钩子（§5.4）。
4. 决定要不要补跑任务闸门那条路径与变异回归（§5.6 / §3 NOT_RUN）。
5. 集成顺序（本轮**没有** commit，MAIN 按此顺序取文件即可）：
   `src/host/creative/title-authority.ts` → `src/contracts/title-candidate-contract.ts` →
   `src/host/creative/creative-service.ts` → `src/app/observation/TitleCandidateEntry.tsx` →
   `src/app/observation/IntakeInbox.tsx` → `src/app/intake-client.ts` →
   `tests/agent-driven/product/title-authority-host.test.ts` → `tests/agent-driven/product/title-candidate-entry.test.tsx` →
   `tests/agent-driven/integration/helpers/created-project-fixture.ts` →
   `tests/agent-driven/integration/title-run-binding.test.ts` →
   `tests/agent-driven/headless/personal-intake-entry.test.ts` →
   本报告 `docs/execution/nl-010-services-delivery/TITLE_HOST_REVIEW_REPAIR_REPORT.md`。
