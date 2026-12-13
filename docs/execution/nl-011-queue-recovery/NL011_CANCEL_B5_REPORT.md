# NL-011 B5 轮 · 取消控件的「操作身份 vs 租约 attempt」裁定落地报告

**2026-12-08 · 实施者：Claude（agent-driven/main-a-integration 工作树）。输入是协调员
2026-12-08 的裁定（用户行动与幂等按观察时的 project/Job 与原 Workflow ExecutionBinding；
租约次数是同一 Job 的取租计数，不等于 workflow attempt）与本 lane 上一轮报告
`NL011_CANCEL_B4_APPENDIX_REPORT.md` §7 留下的 OPEN。本报告只覆盖该控件与其直接测试。**

---

## 0. 摘要

| 项 | 结果 |
| --- | --- |
| 裁定落地（操作身份 = project/Job/完整执行绑定；租约计数只前进） | 已落地；四条规则各有定点用例，每个变异都有具名红用例（§2、§4） |
| §7 冻结诊断（queued→claimed 后 terminal、投影消失不回退） | 修前 exit 1（13 条判据破）→ 修后 exit 0（§3） |
| 负控：旧回执 / 不同绑定（读回、取消答复、外层投影三条路）/ 同 Job 新租约不继承旧终态 | 六条定点用例 + 7 个变异（§4） |
| 既有 33 条原有用例 | 一条未改、全部还在（§5.2） |
| 聚焦用例总数 | 39 + 3 = 42（本控件文件 33 → 39，新增 6 条定点用例） |
| 上一轮修的三条 MAJOR（轮询抢通道 / 终态回退 / 按钮同名） | 未回退，B3 冻结探针仍 exit 0（§5.3） |
| 生产文件改动 | 只改 `src/app/observation/JobCancelControl.tsx` 一个文件 |
| 未跑 | 全量套件、真实浏览器、Gateway、网络、真实渲染 |

**本轮的一个实测更正（如实记录）**：第一版负控只有「读回路径上的不同绑定」，此时把 `accept`
里的绑定核对单独去掉（变异 M1）**什么也测不出来**——用例全绿、探针 exit 0，因为同一套绑定
分离还有另外三道门在挡。补了「取消答复自带别的绑定」「外层投影是别的绑定」两条用例之后，
M1 与新增的 M1b 才各自变红（§4）。这属于「负控没覆盖到真门」，不是生产行为有问题。

## 1. 起点：磁盘状态

| 文件 | 收到时 SHA-256 | 交还时 SHA-256 |
| --- | --- | --- |
| `src/app/observation/JobCancelControl.tsx` | `1f3d0f87e7adaeaafccc36d51973be99b4e6c78075d9c8f45d9094c4223e9e09` | `63734894f3c1eede0800bcbe8d63cf0777f57f382017ca53277487db847ac4df` |
| `tests/app/JobCancelControl.test.tsx` | `b284a4097b38afffa58efb6de3299c1a73407399fc1d8e19eac37ff42e283bc7` | `f22f94269627d70ca47692776aecdcad91d2762488ef90861a37597f8c0706f5` |

生产文件的收到时 SHA 与上一轮报告 §5 记录的交还 SHA **逐字相符**：本轮是在上一轮的字节上
继续，没有别的 writer 在中间改过它（两个文件在 git 里都是未跟踪的新文件，HEAD 上没有它们）。

**修前基线可复现**：把收到时的字节原样放回磁盘，跑本轮的冻结探针
（`NL011_CANCEL_B5_LEASE_ATTEMPT_PROBE.mjs`）→ **exit 1**，13 条判据被破坏，逐字输出留在
`NL011_CANCEL_B5_LEASE_ATTEMPT_PROBE_BEFORE.txt`（文件头里记着修前字节的 SHA）。修后同一
探针 → **exit 0**，输出留在 `…_PROBE_AFTER.txt`。

## 2. 裁定怎么落地的

裁定给了三件事：身份是什么、什么可以更新它、什么不能串进去。逐条对应到代码：

### 2.1 身份：project + Job + 完整 Workflow ExecutionBinding

记录的键从 `jobKey(job_id, attempt)`（`job_id#attempt`）改成
`operationKey(project_id, job_id, execution)`（`src/app/observation/JobCancelControl.tsx:286`），
绑定按 7 个字段整体比较（`bindingKey`/`sameBinding`，`:258`、`:272`）：
`run_id / plan_version / step_id / execution.attempt / input_digest / run_scope_digest /
authorization_id`。**租约计数不在键里** —— 这是裁定里「租约次数不等于 workflow attempt」
的直接落地：Host 取了一次新租约，同一个 Job 的取消仍然是同一次操作、同一个请求标识
（`meta.idempotency_key` 随记录一起复用，`:871` 附近）。

Host 侧的事实我在读代码时核过（只读，未改）：`created-task-store.ts` 里
`execution_attempt`（workflow attempt）与 `lease_attempt`（租约计数）是两列；
回执顶层 `attempt` 取自 `job.attempt`（租约计数），回执 `execution` 取自预约的绑定
（`task.accepted.execution`，跨租约不变）；`job.cancel` 逐字段核对 7 个绑定字段，
不符即 `REVISION_CONFLICT`。所以「同绑定 + 租约计数单调前进」在生产里恒成立。

### 2.2 可以更新它的：同 project/job + 同完整绑定 + 租约 attempt 单调前进

`accept`（`:628`）按顺序做四道拒绝，然后才写记录：

1. 不是本次观察的答复 → 拒；
2. 绑定不同 → 拒（`:638`）：另一个预约的事实不是这次操作的事实；
3. 租约 attempt 比记录里的小 → 拒（`:640`）：旧租约不替当前租约说话；
4. 当前租约上已证过的终态 → 不许退成非终态（`:642`–`:647`）。

通过之后记录按最新可信 attempt 更新（`attempt: receipt.attempt`，`:656`），
**操作的身份与键不变**。

### 2.3 不许串进去的：旧 attempt、不同绑定、仅外层新 Job

- **旧 attempt**：`accept` 第 3 道（`:640`）。
- **不同绑定**：一共四道门，各守一条路（§4 的变异表逐条对应）：
  - 记录的**键**含绑定（`:286`）——外层投影里的别的绑定根本算不出本记录的键；
  - `accept` 的核对（`:638`）——取消答复自带的别的绑定不是这次操作的答复；
  - 读回通道（`:484`）——读到的别的绑定的事实不进入这次操作；
  - 手动对账（`:973`）——同一条路对手动对账同样成立。
  - 另有一处：外层已结算状态的采纳（`adoptSettledObservation`，`:507`）也按绑定匹配。
- **仅外层新 Job**：记录的键含 job_id，外层另一个 Job 落不到本记录上；外层投影里
  属于别的绑定/别的作业的回执，`operationKey` 直接算不出本记录的键（`:687`）。

### 2.4 新租约不继承旧终态

外层投影的采纳（`:682` 起的 effect）按租约分三种情形：

- 外层的租约 **更旧** → 不采纳（它不替当前租约说话，`:691`）；
- 外层的租约 **相同** → 只有已结算状态才顶上来，且记录自己已是终态时保持不动（`:692`–`:697`）；
- 外层的租约 **更新** → 采纳，**记录上那条属于旧租约的终态不跟过去**（`:698`–`:705`）。

第三条就是负控「新租约不继承旧终态」的落点。

### 2.5 顺带收紧的两处

- `adoptSettledObservation`（`:499`）原先按 attempt 相等匹配外层终态，现按绑定匹配 +
  租约不旧于对象（`:507`、`:508`）；它是导出函数，只被本控件与本控件的测试使用。
- 对账按钮名（`:1016`、`:1019`）：多项对账时带作业 id；**同一个作业 id 出现两次**时
  （只可能执行绑定不同）再带上 workflow attempt，避免两个同名按钮。

## 3. §7 冻结诊断

`NL011_CANCEL_B5_LEASE_ATTEMPT_PROBE.mjs`（同夹具、同时序，只加判据），六个场景、第一场有
两个观察点，共 7 行：

| 场景 | 修前观察 | 修后观察 |
| --- | --- | --- |
| 租约前进（queued→claimed） | 答复仍是旧租约的「取消已记录」 | 答复是「执行中」，记录跟着最新租约 |
| 新租约结算后投影消失 | 退回「取消已记录」（**回退**） | 仍是「取消后结果仍已到达」 |
| 旧租约的回执 | 变成「已取消」（**旧 attempt 串入**） | 仍是「取消已记录」 |
| 另一个执行绑定的回执（读回路径） | 变成「已取消」，对账入口随之关闭（**不同绑定串入**） | 仍是「取消已记录」，对账入口仍在 |
| 同 Job 新租约 | 仍是旧租约的「已取消」（**继承旧终态**） | 是「执行中」，对账入口重新出现 |
| 取消答复自带另一个绑定 | 变成「已取消」（**别的预约的答复被当成本次答复**） | 不显示任何答复，只留事实行与对账入口 |
| 外层投影是另一个绑定 | 变成「已取消」（**别的预约的终态串进来**） | 仍是「取消已记录」 |

修前 **exit 1**（13 条判据破），修后 **exit 0**（`broken: []`）。逐字输出见
`…_PROBE_BEFORE.txt` / `…_PROBE_AFTER.txt`。

## 4. 负控

六条负控既是定点用例（`tests/app/JobCancelControl.test.tsx`），也是变异目标
（`NL011_CANCEL_B5_MUTATIONS.py`）：每个变异只动生产文件的一处概念，跑完立刻从磁盘原有
字节恢复，末行核对 SHA。下表的「红」是**实跑结果**，不是断言：

| 变异（拿掉的概念） | 变红的定点用例 | 用例结果 | 探针 |
| --- | --- | --- | --- |
| M1 `accept` 不再要求答复确认执行绑定（`:638`） | `refuses a cancel answer that carries another execution binding of the same Job` | 1 failed / 38 passed | exit 1（3 条判据破） |
| M1b 操作身份里不再带执行绑定（`:286`） | `refuses an outer observation of another execution binding of the same Job` | 1 failed / 38 passed | exit 1（2 条判据破） |
| M1c 控件完全不再区分执行绑定（键 + `:638` + `:484` + `:973` + `:507`） | 三条「不同绑定」用例一起红 | 3 failed / 36 passed | exit 1（7 条判据破） |
| M2 `accept` 不再要求租约单调前进（`:640`） | `refuses a receipt of an older lease of the same Job` | 1 failed / 38 passed | exit 1（1 条判据破） |
| M3 外层投影的终态对任何租约都保持（`:692`–`:697` → 旧规则） | `does not let a new lease of the same Job inherit the terminal state of the old one` | 1 failed / 38 passed | exit 1（2 条判据破） |
| M4 外层投影只对同一租约 attempt 说话（`:691` 之后加一条） | §7 那条 + 「新租约不继承旧终态」那条 | 2 failed / 37 passed | exit 1（4 条判据破） |
| M0 四条规则全拿掉（八个概念） | 本轮六条定点用例全红 | 6 failed / 33 passed | exit 1（12 条判据破） |

**两个必须说清楚的点**：

1. **M1 第一版是绿的**（用例 37 passed、探针 exit 0）。原因是绑定分离有四道门，只拿掉
   `accept` 那道，另外三道仍然挡得住，所以当时的负控没覆盖到真门。补了「取消答复自带别的
   绑定」与「外层投影是别的绑定」两条用例之后，M1 才变红、M1b 也才成立。这条已按实情写进
   §0 与 §5，不当成「本来就没问题」。
2. **M0 不等于修前的字节**。M0 保留新的身份键（project/Job/绑定），只把守卫拿掉；修前的字节
   用的是 `job_id#attempt`。两者都破 12–13 条判据，差别只有 `s7_answerWhenTheLeaseSettled`：
   修前字节破它（键里含租约次数，新租约的终态落不到旧记录上），M0 不破它（身份键不含租约
   次数，同绑定的新租约终态仍会被采纳——这正是裁定要的行为）。**修前的字节由 §3 的
   BEFORE 运行单独复现**，不由 M0 代表。

## 5. 证据

### 5.1 探针

| | 命令 | exit |
| --- | --- | --- |
| 修前（字节 `1f3d0f87…` 放回磁盘） | `NODE_ENV=development node --import tsx docs/execution/nl-011-queue-recovery/NL011_CANCEL_B5_LEASE_ATTEMPT_PROBE.mjs` | 1（13 条判据破） |
| 修后 | 同上 | 0（`broken: []`） |

修前那次运行后立即把原字节写回，脚本核对恢复后的 SHA 与基线相符（`matches baseline: True`）。

### 5.2 聚焦用例：42/42

```
npx vitest run tests/app/JobCancelControl.test.tsx tests/app/m5-job-cancel.test.tsx --maxWorkers=1
 Test Files  2 passed (2)
      Tests  42 passed (42)
EXIT=0
```

逐字输出：`NL011_CANCEL_B5_FOCUSED_TESTS.txt`。原有 33 条一条未改（A→B→A、同键复用、错误
保留、卸载中止、即时状态展示都在其中），本控件文件新增 6 条定点用例（§7 一条 + 负控五条）。

### 5.3 上一轮的冻结探针没有回退

`NL011_CANCEL_B3_FROZEN_PROBE.mjs` → 四项全 false，**exit 0**（上一轮修的三条 MAJOR 仍在）。
输出：`NL011_CANCEL_B5_B3_PROBE.txt`。

### 5.4 类型

`npx tsc --noEmit` → **exit 2**，4 处错误，**全部在 `tests/agent-driven/media/creator-handoff-attachments.test.ts`**
（另一 lane 未跟踪的新文件，`Cannot find name 'readerOf'` ×4）。我的两个文件
（`src/app/observation/JobCancelControl.tsx`、`tests/app/JobCancelControl.test.tsx`）
**0 处错误**——tsc 报的是整个 program 的全部错误，这一轮只有那 4 条。逐字输出：
`NL011_CANCEL_B5_TSC.txt`。

### 5.5 证据文件的 SHA-256

| 文件 | SHA-256 |
| --- | --- |
| `NL011_CANCEL_B5_LEASE_ATTEMPT_PROBE.mjs` | `a8ec17ada399518f4b78fd2d4d037cbad7e28c4b5120293029da85362702ae52` |
| `NL011_CANCEL_B5_LEASE_ATTEMPT_PROBE_BEFORE.txt` | `ade91f2099d4cb173fc526676aef9a4604bade670d9422a128042995a90b6dd1` |
| `NL011_CANCEL_B5_LEASE_ATTEMPT_PROBE_AFTER.txt` | `b790cd85633d0a8ce787ff833f1d744ac10acb31a8438ba26b7cb6ada3aa5b8b` |
| `NL011_CANCEL_B5_MUTATIONS.py` | `9f26bd30f14e0df4d74381b2f2238f7528571fb8994d75e2fc3a83397dd4ac4a` |
| `NL011_CANCEL_B5_MUTATIONS.txt` | `bd133e83c00a7c481da159c44737fe5a5fb4a39243c755254cf4656f78884446` |
| `NL011_CANCEL_B5_FOCUSED_TESTS.txt` | `1cf4e39332c6e6374ed6e6291fc13c270bb28aa04ed45a109e911ff214801fe9` |
| `NL011_CANCEL_B5_B3_PROBE.txt` | `8a2262536ce961de8d0c25267b1340bb6be6c6d168118c05cbdbb034e7e25273` |
| `NL011_CANCEL_B5_TSC.txt` | `69ddbe8f27c6ae8c188b8c31c7a490ffdae5331a23f7810fcdec29e4fed4047c` |

（本报告自身在交还时的 SHA 由收件方按磁盘复核；上表只列证据文件。）

## 6. 代码范围

| 文件 | 改动 | SHA-256（交还时） |
| --- | --- | --- |
| `src/app/observation/JobCancelControl.tsx` | 生产（唯一） | `63734894f3c1eede0800bcbe8d63cf0777f57f382017ca53277487db847ac4df` |
| `tests/app/JobCancelControl.test.tsx` | 直接测试（新增 6 条定点用例，其余一条未改） | `f22f94269627d70ca47692776aecdcad91d2762488ef90861a37597f8c0706f5` |
| `docs/execution/nl-011-queue-recovery/NL011_CANCEL_B5_*` | 证据、冻结探针、变异脚本、本报告 | 见 §5.5 |

未动：`src/app/m5/M5Panel.tsx`、`src/host/agent-driven/**`、`contracts/**`、`src/contracts/**`、
`src/app/observation/SystemControlPanel.tsx`、`PersonalRunControl.tsx`。
生产文件在本轮**没有再改过一行**——本轮后半程只加了测试与探针判据；生产字节自收到以来
一直是 `63734894…`（§1）。

## 7. 未跑与边界（据实记录）

* **NOT_RUN**：全量 `vitest`、`vite build`、`pnpm check`、真实浏览器、Gateway、任何网络与
  真实渲染。按票面要求只跑本控件与其直接测试。
* **NOT_RUN**：`tests/agent-driven/integration/gateway-job-cancel.test.ts` 与
  `gateway-cancel-b2.test.ts`（它们只 import `readJobReceipt`，本轮未改该函数，但未实跑）。
* **RED（不是我的）**：`npx tsc --noEmit` exit 2，4 处错误全在另一 lane 的未跟踪文件
  `tests/agent-driven/media/creator-handoff-attachments.test.ts`（§5.4）。我的文件 0 错。
* 本轮未触碰 Host 与合同：`src/host/agent-driven/**`、`contracts/**`、`src/contracts/**`
  均无改动，Host 的 `job.cancel` / `job.read` 语义只做了只读核对（§2.1）。
* **一个已知的边界（如实记录，未当成缺陷修）**：若外层投影先看到了更新的租约，而这次
  取消自己的答复（更旧的租约）随后才到，那份答复会被「旧租约不替当前租约说话」这条规则
  拒掉；记录保持更新租约的事实（生产里外层投影会带着该租约的 `cancel_requested`，
  所以操作者仍能看到「取消已记录」），操作者也可以再点一次取消 —— 幂等键相同，
  Host 视作同一次请求。这是从裁定「租约 attempt 单调前进」直接推出的取舍，
  不是本轮新造的行为。
* **一个行为上的取舍（如实记录）**：取消答复若自带**另一个**执行绑定，本轮的做法是
  **不显示任何答复**（那条答复不是这次操作的答复），事实行仍显示操作者问的那个 Job，
  取消按钮与对账入口都还在（请求标识复用，可重问、可读回）。若评审认为这里应当给出一句
  「答复未确认本次操作」的显式提示，那是文案层的改动，不影响本轮任何判据。

## 8. 交还时的一句话

裁定的四条规则（身份含完整执行绑定、租约计数只前进、旧 attempt / 不同绑定 / 新 Job
不串入、新租约不继承旧终态）都已落地；六条定点用例与七个变异逐条对上，每个变异都有具名
红用例（第一版 M1 是绿的这件事也照实写了）；§7 冻结诊断修前 exit 1（13 条判据破）、修后
exit 0；既有 33 条与上一轮修的三条 MAJOR 未回退；生产字节自收到以来未再变。
