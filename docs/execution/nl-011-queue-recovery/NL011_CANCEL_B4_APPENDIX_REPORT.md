# NL-011 B4 追加轮 · 取消控件三条遗留的返修报告

**2026-12-08 · 实施者：Claude（agent-driven/main-a-integration 工作树）。输入是 canonical
`docs/execution/nl-011-queue-recovery/NL011_CANCEL_B4_INDEPENDENT_REVIEW.md`（B = MAIN canonical
检出，`/mnt/c/workspace/videoworkline/Narralens`）与协调员 2026-12-08 的续点邮件。本报告只覆盖
该控件与其直接测试。**

---

## 0. 摘要

| 项 | 结果 |
| --- | --- |
| B4 独审记的三条 MAJOR（轮询抢通道 / 终态回退 / 按钮同名） | 三条都修，判定判据见 §4 |
| B4 独审记的第四条（lease attempt 定权，**未跑诊断**） | 机制性分歧已收；**定权仍 OPEN**，见 §7 |
| 原 B3 冻结四项（StrictMode / 超时中止 / 迟到非终态 / 两作业丢对账） | 修前修后都绿，未回退（§4.1） |
| 原有聚焦用例 | 33/33 → 36/36（新增 3 条定点用例） |
| canonical 追加 heredoc（独审原文） | 修前 exit 1（三条 true），修后**仍 exit 1**，但失败点已变 —— 判据本身不可满足，见 §3 |
| 未跑 | 全量套件、真实浏览器、Gateway、网络、渲染 |

## 1. 起点：磁盘状态

| 文件 | 收到时 SHA-256 |
| --- | --- |
| `src/app/observation/JobCancelControl.tsx` | `995e8173f1982c5d5f04ddc7f8baaa86857e8c99d22afc24ee5dd15b96cd8f2a` |
| `tests/app/JobCancelControl.test.tsx` | `b750b7c7759ae5054ef281f690f9ae9b4421fd926ebbceef5c11401974ea36bd` |

这两个 SHA 与 canonical 独审报告里「审前后 SHA 均为 …」的记录**逐字相符**，HEAD 为 `fe665c3`。
B3 旧 worker 已结束：`NL011_CANCEL_B4_MUTATIONS.txt` 末行是
`restored 995e8173… matches baseline: True`，`git stash list` 为空，工作树里除本 lane 自有的
未跟踪文件外没有残留改动。我按这一基线**重跑了冻结探针**：

* `NL011_CANCEL_B3_FROZEN_PROBE.mjs` → `{"strictModeFirstCancelAlreadyAborted":false,
  "manualTimedOutButSignalStillLive":false,"terminalDowngradedAndManualActionMissing":false,
  "activeProjectionPicksBAndDiscardsA":false}`，**exit 0**。四条在收到的盘上就是绿的。
* canonical 追加 heredoc（逐字抄成 `NL011_CANCEL_B4_APPENDIX_PROBE.mjs`，只改了动态 import 的
  相对路径，与 B3 探针同样的文件形态适配）→ `{"oldAutomaticLoopAbortsManualDuringDelay":true,
  "outerTerminalRegressesWhenProjectionUnavailable":true,
  "twoDifferentReconciliationsHaveIdenticalAccessibleNames":true}`，**exit 1**。

第二条与独审报告里「已复现输出」逐字相同：根因与冻结报告**相符**，不需要另找解释。

## 2. 三条遗留的修法

### 2.1 旧自动轮询在两轮之间抢回通道（MAJOR 1）

独审要求：「让新手动对账使旧自动**整轮操作**退出，包括等待下一轮的阶段」。

原来的 runner 只有「通道」没有「操作」：一次读回的多轮共用一条通道，而手动对账只能抢走**当前
那一轮**的通道；旧自动轮询睡完延迟后会再 `start` 一次，`start` 又 `abort` 掉当时的通道 —— 手动
读于是被旧自动读中止。

改法：引入 **read operation**（`ReadOperation`）。一次读回是一个操作，手动对账也是一个操作。

* `runner.begin()` 开一个新操作：旧操作**整个**被交出 —— 它的延迟等待立刻结束（操作自己的
  controller 被 abort）、在飞的那次读的 transport 被 abort 且 promise 立刻结算、旧操作的
  生命周期监听被摘掉。
* `runner.start(operation, …)` 只为**当前操作**开读。属于已被交出的操作的读被**拒绝**：它既不
  抢通道，也不 abort 现在握着通道的那次读（返回已 abort 的通道与 `Promise.resolve(null)`）。
* `readBackTerminalState` 改为以操作的 signal 等待；操作被交出时整轮循环 `break`，而不是只
  结束当前这一轮。

于是：手动对账 → 旧自动操作交出 → 延迟立刻结束 → 不再有第二轮 → 手动读不被任何人 abort。
反向（旧自动在手动之前开始）仍是「后来者胜」，与原行为一致。

### 2.2 外层投影暂不可得时终态回退（MAJOR 2）

原来从 `props.jobs` 观察到的 `completed_after_cancel` 只参与**当次渲染**（`adopted`），从不进入
记录；投影一空，就退回旧的 `cancel_requested`。

改法：新增一个 effect，把外层观察里**同一个 Job 同一 attempt** 的已结算状态按该 Job 自己的身份
采纳进它的记录，并写进 proven 映射。采纳后：投影暂不可得时显示的仍是那个终态；该对账项也随之
关闭（终态已知就不再需要人工对账）。

### 2.3 同一 Run 多个待对账 Job 的按钮同名（MAJOR 3）

两个对账项的按钮可访问名称都是「对账该作业状态」，操作者无法分辨哪个对账哪个作业。

改法：按钮名称带上作业 id（`对账该作业状态（作业 job-a）`）。**只在有多个对账项时带**，
单项时保持原名 —— 原因见 §3.3：冻结的 B3 探针第 4 条要求「外层切到 B 之后仍存在一个名称**恰好**
是「对账该作业状态」的按钮」，任何无条件的改名都会把那条冻结判据打红。多个对账项时按钮文本本身
就带作业 id，可见文本与可访问名称一致，DOM 属性不再是人读不到的东西。

### 2.4 附带：记录身份与键不再可能各说各话

`accept` 原先把回执的 `project_id / job_id / attempt` 抄进记录，而记录的键是**这个控件据以行动
的那个**身份。回执的 attempt 与键的 attempt 不同时（队列快照与回执之间发生领取），键与值就可能
分歧。改法：记录保留它据以行动的身份（键的 project/job/attempt），回执原样存着（回执带的是
Host 答的那个 attempt）。这把「键与值分歧」这个机械性不一致关掉了；**没有**替两个 attempt
字段定权（见 §7）。

## 3. 冻结追加探针的判据问题

### 3.1 事实

canonical 独审报告末尾那段 heredoc（我逐字抄成 `NL011_CANCEL_B4_APPENDIX_PROBE.mjs`）在修后
**仍然 exit 1**，但失败点变了：

```
Error: the next automatic round has not started
```

（heredoc 第 43 行 `await waitFor(()=>{if(reads<3)throw Error('the next automatic round has not
started');});`）

### 3.2 为什么任何正确实现都过不了它

三条判据里有两条是「**缺陷在场**」的断言，不是「缺陷不在场」：

* **第 1 条**先 `waitFor(reads<3 → throw)`：它要求**第三次读必须发生**（旧自动的第二轮），然后
  再看手动信号有没有被 abort。正确实现里旧自动轮询必须整轮退出 —— 第三次读**不能**发生 —— 所以
  `waitFor` 必然抛错。它把「缺陷在场」写成了前置条件。
* **第 3 条**是 `results.twoDifferentReconciliationsHaveIdenticalAccessibleNames = true;`
  —— 一条**无条件赋真**。它前面 `waitFor` 断言存在两个名称**恰好**是「对账该作业状态」的按钮，
  而第三条判据问的恰恰是这两个名称**该不该相同**。名字改成可区分之后，`getAllByRole` 找不到按钮，
  `waitFor` 抛 `expected two submitted jobs`；不改名字，第三条恒为 true。**没有任何实现能让这个
  进程退出 0。**
* 只有**第 2 条**（投影空时终态不回退）是可满足的判据，修后为 false。

补充事实：第 3 段原本接着第 2 段的同一个渲染实例往下走，而修好第 2 条之后，job-a 的对账项已因
「终态已知」关闭 —— 「留下两个对账项」这个前提本身不再成立。所以即使判据改写，第 3 段也需要
另起实例（我的修正版就是这么做的）。

### 3.3 因此我交的是一份「同夹具、判据改写」的探针

`NL011_CANCEL_B4_APPENDED_PROBE_CORRECTED.mjs`：夹具、端口、时序与 canonical heredoc 逐字相同，
**只有断言**改成「缺陷不在场」：

| 检查 | 判据 |
| --- | --- |
| `oldAutomaticLoopAbortsManualDuringDelay` | 手动读开始后等过整个轮次间隔：第三次读不得发生，且手动信号不得被 abort |
| `outerTerminalRegressesWhenProjectionUnavailable` | 投影置空后，已结算状态仍在、旧状态不得回来 |
| `twoDifferentReconciliationsHaveIdenticalAccessibleNames` | 另起实例分别提交 A/B，两个按钮的可访问名称必须不同 |

修后：`{"oldAutomaticLoopAbortsManualDuringDelay":false,
"outerTerminalRegressesWhenProjectionUnavailable":false,
"twoDifferentReconciliationsHaveIdenticalAccessibleNames":false}`，**exit 0**。

canonical heredoc 本身我**没有改**（它是独审证据）。它的修前输出留在
`NL011_CANCEL_B4_APPENDIX_PROBE_BASELINE.txt`，修后输出留在 `…_PROBE_AFTER.txt`。

### 3.4 冻结 B3 探针没有回退

canonical 的 B3 探针第 4 条要求：外层切到 B 之后，名称**恰好**是「对账该作业状态」的按钮**仍然
存在**（`!readButton()` 为假）—— 也就是「A 的对账入口没有丢」。若把名称无条件改成带作业 id，
`readButton()` 变 null，这条判据会变 true，B3 探针从绿变红。因此 §2.3 的命名规则是**多项时带
id、单项时保持原名**。修后 B3 探针仍 exit 0（四项全 false）。

## 4. 证据

### 4.1 冻结 B3 探针（修前/修后都绿）

| | 输出 | exit |
| --- | --- | --- |
| 修前 | 四项全 false | 0 |
| 修后 | 四项全 false | 0 |

### 4.2 聚焦用例：36/36

```
npx vitest run tests/app/JobCancelControl.test.tsx tests/app/m5-job-cancel.test.tsx --maxWorkers=1
Test Files  2 passed (2)
      Tests  36 passed (36)
```

原有 33 条一条未改、全部还在（A→B→A、同键复用、错误保留、卸载中止、即时状态展示都在其中）。
新增 3 条定点用例：

1. `gives the whole automatic round up when a manual reconciliation takes the channel`
2. `keeps the settled state the outer observation carried when its list is unavailable`
3. `tells the reconciliations of two Jobs of the same Run apart`

### 4.3 负控（变异证据）

`NL011_CANCEL_B4_APPENDIX_MUTATIONS.py` 每次只动生产文件的一处概念，跑完立刻从磁盘原有字节恢复，
末行核对 SHA 与基线相符（`restored 1f3d0f87… matches baseline: True`）。

| 变异 | 聚焦用例 | 修正判据探针 |
| --- | --- | --- |
| N1 旧自动轮询可以抢回通道 | 第 1 条红 | 第 1 条 true，exit 1 |
| N2 外层终态不留在该 Job 的记录里 | 第 2 条红 | 第 2 条 true，exit 1 |
| N3 两个对账项同名 | 第 3 条红 | 第 3 条 true，exit 1 |
| N0 三条同时（= 本轮修前的行为） | 三条全红（3 failed / 30 passed） | 三条全 true，exit 1 |

N0 的修正判据探针输出与 canonical heredoc 的修前输出**逐字相同**，两条探针对同一缺陷给同一结论。

### 4.4 类型

`npx tsc --noEmit` 无输出（exit 0）。

## 5. 代码范围

| 文件 | 改动 | SHA-256（交还时） |
| --- | --- | --- |
| `src/app/observation/JobCancelControl.tsx` | 生产（唯一） | `1f3d0f87e7adaeaafccc36d51973be99b4e6c78075d9c8f45d9094c4223e9e09` |
| `tests/app/JobCancelControl.test.tsx` | 直接测试（新增 3 条，其余未改） | `b284a4097b38afffa58efb6de3299c1a73407399fc1d8e19eac37ff42e283bc7` |
| `docs/execution/nl-011-queue-recovery/NL011_CANCEL_B4_APPENDIX_*` | 证据与探针 | 见目录 |

未动：`src/app/m5/M5Panel.tsx`、`src/host/agent-driven/**`、`contracts/**`、`src/contracts/**`。

## 6. 未跑与边界（据实记录）

* **NOT_RUN**：全量 `vitest`、`vite build`、`pnpm check`、真实浏览器、Gateway、任何网络与渲染。
  按票面要求只跑本控件与其直接测试。
* **NOT_RUN**：`src/host/agent-driven/project-context-service.ts` 与 `M5Panel.tsx` 的行为未改也未
  测；B4 独审提到的 `Context.active_jobs` 语义属于 Host 权威，本轮未触碰。
* 我收到的 `tests/host/media-admission.test.ts` 是别的 lane 的未跟踪文件；第一次 `tsc` 时它报了两
  行错，随后重跑已无输出（该文件在并发变化）。我没有改它。

## 7. OPEN：lease attempt 的定权（独审第 4 条）

独审把这一条记为「源码边界尚未运行诊断」，并写明「执行绑定里的 workflow attempt 与租约领取次数
分属不同字段，不能用一个简单数值相等规则替两者定权」。本轮做了三件事：

1. **机械性分歧已收**（§2.4）：记录的键与值不再可能各说各话 —— 记录留在它据以行动的 attempt 上，
   回执原样带着 Host 答的 attempt。
2. **跑了一个定点诊断**（`NL011_CANCEL_B4_APPENDIX_ATTEMPT_DIAGNOSTIC.mjs`）：快照是 attempt 1、
   `job.read` 回答 attempt 2（领取已发生）、外层投影带来 attempt 2 的 `completed_after_cancel`。

   ```json
   {
    "answerAfterTheLeaseMoved": "Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达",
    "settledStateShownWhileProjected": "Host 对取消请求的答复：取消后结果仍已到达，按原对账语义保留",
    "answerWhenTheProjectionIsUnavailable": "Host 对取消请求的答复：取消已记录，尚未结算；结果仍可能到达",
    "reconciliationOfferedWhileTheFactsAreUnknown": false,
    "reconciliationOfferedWhenTheProjectionIsBack": true
   }
   ```

   即：外层带着**另一个 lease attempt** 的终态时，它在投影还在时被显示，投影一空又退回
   `cancel_requested`（因为 §2.2 的采纳按 attempt 精确匹配，记录在 attempt 1 上）。
3. **没有替 MAIN 定权**：要么按 job_id 采纳（可能把 attempt 1 的 `attention` 与 attempt 2 的
   `succeeded` 混为一谈），要么另立一套「同一 Job 的哪一次租约才算本次取消的对象」的规则 —— 这两件
   都不是本控件能自证的。**OPEN，交 MAIN 裁定。** 操作者仍可手动对账（诊断最后一行：投影回来后
   对账入口仍在）。

## 8. 交还时的一句话

三条 MAJOR 都已修并有独立可复跑的负控；原四项与 33 条原有用例未回退；canonical 追加 heredoc
因判据写成「缺陷在场」而无法退出 0，此事实连同逐字复现数据一并交上；lease attempt 的定权仍 OPEN。
