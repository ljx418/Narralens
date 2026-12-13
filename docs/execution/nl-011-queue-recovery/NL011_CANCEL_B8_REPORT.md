# NL-011 取消控件 B8：读通道的归属与手动优先（续修 B7 独审的跨 Job 读归属缺口）

2026-12-09。本票只动取消控件与其直接测试，续 B7 独审留下的最后一项交错。轮次名 `B8`
是本报告自拟（协调员的说法是「续修跨 Job 读归属」），若 MAIN 另有编号，以 MAIN 为准。

## 1. 读入的裁定

- `CANCEL_SCOPE_REVIEW_HOLD.md`（canonical，末节）说：B7 独审已关闭 B6 的三个时序并独立
  复跑 52 项；新验证显示同一 Run 中 A 的迟到正常回包可启动 A 的自动读并中止 B 已发出的
  手动 `job.read`；根因是请求读通道仍在域级共用，缺少实际作业归属与手动请求优先；恢复时
  冻结这一条正常回执序列；**允许按操作隔离读或在同域给手动读优先并延后其他自动读，均不
  得叠加无界读取**；保留之前同作业内、换域、超时及未知提示的负控；上次 Claude 429 停票，
  未改源码。
- `NL011_CANCEL_B7_INDEPENDENT_REVIEW.md`（canonical）：B6 三项通过；仍有一处——每个 Job
  的记录已隔离，但 `operationRef` 与 `channelRef` 仍各只有一个域全局槽，A 的回调不关心
  正在处理的读属于哪个 Job，直接 `runner.begin()`，该函数无条件中止已有读和 controller。
  独立诊断输出：`writes=[job-a,job-b]`、`reads={a:1,b:1}`、`bManualAbortedByLateAWrite=true`、
  `bStillNeedsReconciliation=true`。按 Job 隔离对账通道，或让现有单通道有明确的跨 Job
  归属和手动优先规则。
- 协调员续修派单（2026-12-09）：先把该顺序冻结成红测试；读通道按操作/Job 归属或域内
  手动读优先，不增加无界并发；保留独审 52 项、原三时序、同 Job/换域/卸载；只动控件和
  聚焦，无真实渲染。

**本票选定的解法**：裁定允许的两条里取「同域给手动读优先并延后其他自动读」——保留域内
**一条**读通道（并发不增加），但给通道一个明确的归属（它读的 Job、它是谁发起的），并让
自动读回在操作员自己的读之后才开始。另一条（按 Job 拆通道）会让同一域内的并发读随作业数
增长，与「不得叠加无界读取」的约束相冲，故未采用。

## 2. 生产改动（唯一文件：`src/app/observation/JobCancelControl.tsx`）

### 2.1 读通道有归属

- `ReadChannel` 增加 `job_id`（这条读读的是哪个 Job）、`manual`（是操作员自己发起的吗）、
  `done`（这条读结束时的信号）；`ReadOperation` 增加 `job_id` 与 `manual`；新增 `ReadOwner`。
- 单一的 `operationRef` 拆成两个槽：`manualRef`（操作员的对账）与 `automaticRef`（自动
  读回）。两者的生命不再互相吞掉。
- `runner.begin(owner)` 按来源分道：
  - **手动对账取通道**：把先前的手动操作与自动读回整个交出（release + abort），并中止
    当时的通道——最新的一次对账就是当众说话的那一次（既有语义不变）。
  - **自动读回不取通道**：它只交出上一次的自动读回；当前通道若是操作员自己的读，就
    **不中止**它。
- `runner.start()` 里新增 `waits`：当通道属于操作员且本次是自动读时，本次读既不中止那条
  通道，也不立即发起。

### 2.2 自动读回在操作员读之后才开始

- `start()` 在这种情况下先建自己的 controller 与通道对象，但把真正的 `port.read` 推迟到
  `previous.done` 之后（`beginRead`）：操作员的读结束，自动读回才开始自己的读。
- `beginRead` 醒来后仍要复核通道：若这期间通道已被别的读取走（`channelRef` 已不是等的那
  条），本次读放弃这一轮（`finish(null)`），不会与别的读并发。
- 顺序保证：`finish()` 先 resolve 读答复、再 resolve `done`，所以操作员那次读的答复先被
  采纳（`reconcile` 的 `runner.current() !== channel` 检查仍然成立），之后自动读才起头。
- 一次仍只有一条读在途（`channelRef` 单槽）：并发读的数量没有增加，等待有 wall clock
  兜底（`readBackTimeoutMs`）。

### 2.3 未动

一条操作状态转换（`advance`/`nextStatus`/`nextNotice`）、由记录派生写入口与提示、绑定与
租约单调、同租约不回退、project/Run 域的生命周期、B2–B6 的既有形状与既有负控，本票
一行未改；未新增按回调分散的布尔旗标。

## 3. 定点用例（`tests/app/JobCancelControl.test.tsx`，新增 2 条）

| 冻结的交错 | 用例 | 旧版（`4780f530…`） |
| --- | --- | --- |
| 同 Run 内 A 的迟到正常回包启动 A 的自动读，中止 B 已发出的手动读 | `does not let the late answer of one Job abort the manual read of another Job of the same Run` | 红 |
| 自动读回中止操作员对**同一个** Job 的读（同一缺陷类，同 Job 边界） | `does not let the automatic read-back interrupt the operator's read of the same Job` | 红 |

第一条按 B7 独审的时序逐字重放：外层先给 `[A running, B running]` → 发出 A 的取消且写回包
等待 → 外层改为 `[A cancel_requested, B running]` → 发出 B 的取消 → 点击 B 的「对账该作业
状态」，B 的手动 `job.read` 确实开始且 signal 未中止 → A 的原写返回正确绑定的
`cancel_requested`。断言三件事：B 的手动读没有被中止、B 的答复被采纳为 B 的事实、A 的
自动读只是被延后而没有丢失。

## 4. 实测（命令、退出码、产物 SHA-256）

**旧版红灯**（可复跑）：把 B7 独审复核过的那份生产字节放回工作树再跑本轮用例。

```
cp docs/execution/nl-011-queue-recovery/NL011_CANCEL_B8_OLD_BYTES_4780f530.tsx \
   src/app/observation/JobCancelControl.tsx
pnpm exec vitest run tests/app/JobCancelControl.test.tsx -t "does not let" --maxWorkers=1
→ exit 1 · 2 failed / 2 passed / 47 skipped
   两条新用例各: AssertionError: expected true to be false（操作员读的 signal 被中止）
```
日志：`NL011_CANCEL_B8_CROSS_JOB_RED_RUN.txt`。

旧版字节的来源与自证：那份字节在本工作树本就是未跟踪文件，磁盘上已无留存，因此用
`NL011_CANCEL_B8_RECONSTRUCT_OLD.py` 从当前文件反向重建，重建结果的 SHA-256 与 B7 独审
记录的 `4780f5300c0887a583991c210509686a50cc10816490ec6b374551c6b4d57ea9` 逐字节相同
（脚本自带比对，输出 `byte-exact`），重建输入（旧接口块、旧 runner 块）一并存盘。

**变异对照**（证明两条新用例非空转）：把新规则 `waits` 改成不再等待（模拟旧语义），
两条新用例同时变红（`2 failed`），改回后同时变绿。

**新版回归**：

| 运行 | 命令 | 退出码 | 结果 |
| --- | --- | --- | --- |
| 聚焦回归 | `pnpm exec vitest run tests/app/JobCancelControl.test.tsx tests/app/m5-job-cancel.test.tsx --maxWorkers=1` | 0 | 54 passed（51 + 3） |
| 冻结 B3 探针 | `NODE_ENV=development node --import tsx docs/execution/nl-011-queue-recovery/NL011_CANCEL_B3_FROZEN_PROBE.mjs` | 0 | 四项均 `false` |
| 冻结 B5 探针 | `NODE_ENV=development node --import tsx docs/execution/nl-011-queue-recovery/NL011_CANCEL_B5_LEASE_ATTEMPT_PROBE.mjs` | 0 | `broken: []`，`rulesHeld: true` |
| 直接依赖 | `pnpm exec vitest run tests/agent-driven/integration/gateway-cancel-b2.test.ts tests/agent-driven/integration/gateway-job-cancel.test.ts --maxWorkers=1` | 0 | 5 passed |
| 类型检查 | `pnpm exec tsc --noEmit` | 2 | 本票两个文件 0 错；全树 25 错全部落在别的 lane 正在写的未跟踪文件（`tests/agent-driven/integration/nl-011-a6-materialize-admission.test.ts`、`tests/agent-driven/product/workflow-route-chain-accent.test.ts`），与本票无关 |

产物 SHA-256：

| 产物 | SHA-256 |
| --- | --- |
| `src/app/observation/JobCancelControl.tsx`（新版） | `1bc64040a2d5c0978e3cb94a810eba782a2cfa472ddea3ac4b492cc05d99c22d` |
| `src/app/observation/JobCancelControl.tsx`（B7 独审所审的旧版） | `4780f5300c0887a583991c210509686a50cc10816490ec6b374551c6b4d57ea9` |
| `tests/app/JobCancelControl.test.tsx`（新版） | `7f9c1e61388eaa3793779d8f73561bcd5fe7775c4874d11b42912a8c263e0f6e` |
| `NL011_CANCEL_B8_CROSS_JOB_RED_RUN.txt` | `dfd8873eaa148e57d14e876591b006c53a0d76f58b7ca45402eb2fc6306a6cdd` |
| `NL011_CANCEL_B8_NEW_VERSION_RUN.txt` | `deb65cc8fc071944d3c52b21a61bedec70f14e0a7c5833d629d4e6e99b7831e6` |
| `NL011_CANCEL_B8_B3_PROBE.txt` / `NL011_CANCEL_B8_B5_PROBE.txt` | `c62dfe0b…` / `36d4265b…` |
| `NL011_CANCEL_B8_GATEWAY_RUN.txt` / `NL011_CANCEL_B8_TSC.txt` | `86863ad1…` / `1e705b38…` |

## 5. 范围与未做

- 未改 Host、`M5Panel`、`SharedAdmission`、合同与校验器；未跑全量套件、未渲染、未启动
  产品 Host/浏览器、未做人工验收（按本票要求）。
- 未提交 Git：该控件与用例在本工作树中本就是未跟踪文件，沿用前几票做法，工作留在盘面
  并以上表 SHA 交付，由 Codex/MAIN 决定纳入方式。
- 未自签独审：本报告只提供实现与实测，独立复核仍待另席。

## 6. 遗留

- 浏览器端仍缺 `JobReceipt` 的合同校验器（`src/contracts/**` 本轮不可写，控件自带窄门）。
- 读通道仍是域内一条：手动优先、自动延后。同一域内多个作业的自动读回仍是排队的（不并发），
  这是本票为守住「不叠加无界读取」而选定的边界；若将来要求同域内多作业并行读回，须由
  MAIN 另开一票裁定按作业拆通道的上限。
- 观察实例等于 project/Run 域：同一 Run 内多个活动的 Job 可以同时持有各自的在途写
  （各自一条记录、各自的幂等键），这仍是上一票引入的形状，尚无生产侧的并发证据。
- L2/FS/L3/R6 与人工验收未放行；本票只到 L1（纯 mock、无渲染）。
