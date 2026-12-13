# NL-011 取消控件 B7：一条操作状态转换与 project/Run 域的生命周期

2026-12-09。本票只动取消控件与其直接测试，接着 B6 独审留下的三处交错收口。

## 1. 读入的裁定

- `CANCEL_SCOPE_REVIEW_HOLD.md`（canonical，2026-12-08 23:45）最后一节「B6 的续接边界」：
  尺量当前控件 1,170 行；单一 `accept` 只接收成功回执，运输错误、清除提示和同域候选
  变化仍可从外面改变记录；继续给某个 catch 补例外无法覆盖其他事件组合，本轮先按这处
  根因重新约束实现。三条要求：①把派发、运输入错、读回、外层事实和请求结束送入同一条
  操作状态转换，提示与按钮从同一记录派生，证据级别只能前进；②让观察生命由 project/Run
  域控制，B 成为同域首候选不能中止 A 已发出的请求，换域或卸载仍取消所属的等待，相同主体
  再次看到同一活动作业时同一未决操作沿用同一请求键；③独立旧版红灯作为设计验收：先读
  确认再写错时只发一次写，running 不擦未知提示，同域多 Job 既不丢 A 也不串 B，A→B→A 的
  真实换域仍隔离。
- `NL011_CANCEL_B6_INDEPENDENT_REVIEW.md`（canonical，2026-12-08 23:44）：原四项冻结诊断
  全部通过；仍在的交错三项——迟到的写错误重新开放已确认的取消、手动读仅证明仍在运行时
  清空未知提示、同域候选切换仍决定生命周期。

## 2. 生产改动（唯一文件：`src/app/observation/JobCancelControl.tsx`）

### 2.1 一条操作状态转换

新增模块级 `OperationEvent`（`submit` / `fact` / `unknown_result` / `read_failed` / `end`）
与 `nextNotice`，把原先 `accept` 只处理成功回执、其余回调各自改状态的做法收进一台
`advance(key, event, token)`：

- `submit`（派发）：记录转 `pending`，写入/沿用请求身份（同一未决操作沿用同一幂等键），
  提示清空——新一次尝试让上一次的「未核实」结论过期。
- `fact`（读/写/外层事实）：沿用 B6 已有的绑定基准、旧租约、同租约不回退三条拒绝规则；
  状态由 `nextStatus` 推出，提示由 `nextNotice` 推出。
- `unknown_result`（运输失败或答复未确认本操作）：只把**尚未确认**的操作推进 `unknown`
  并给出提示；状态已是 `answered` 的操作保持确认态与提示——迟到的写错误不再把已确认的
  取消退回未知，也不再重开写入口。
- `read_failed`（读没有答复）：提示为「对账读取没有拿到答复…」，操作本身的事实不变。
- `end`（请求结束）：仍为 `pending` 的操作没有属于自己的答复，转 `unknown`（安全网）。

提示不再由回调随手 `setMessage`，而是记在记录里（`JobRecord.notice`），视图从记录派生；
写按钮的可用与禁用同样从记录派生（`status === "pending"` 即该操作有在途写）。组件里
`busy` 与 `message` 两个 React 状态被删除，重复状态收拢为「每操作一条记录」。

### 2.2 观察生命归 project/Run 域

- `scope` 由 `domain::job_id::完整绑定` 改为 `domain`（project::run）。候选 Job 改变不再
  重建观察实例：在途写不被中止、`pending` 不被清掉、原答复仍进入它自己的记录。
- 换域（另一个 project 或另一个 Run）仍然重建实例、清空记录并中止该域的等待。
- 同域多 Job：每条记录保留自己的请求身份与对账入口；B 被推成候选时 A 的在途请求保留，
  两者可各自对账；相同主体再次出现时同一未决操作沿用同一请求键，不发第二次写。
- 外层投影仍只对已存在的记录说话，且在同租约只在终态时开口（旧租约/错绑定照旧拒绝）。

### 2.3 其它

- 读回主体仍是操作自身的 project/Job/完整绑定；同一轮内租约单调；写答复被拒时不作为
  读回基准——B6 已有的规则未动。
- 未新增任何按回调分散的布尔旗标；未改 Host、合同、校验器。

## 3. 定点用例（`tests/app/JobCancelControl.test.tsx`）

新增 5 条（49 条中含 B6 的 5 条冻结探针），另按新契约改写 2 条生命周期用例：

| 独审交错 / 裁定要求 | 用例 | 旧版 |
| --- | --- | --- |
| 迟到的写错误重开已确认的取消（主项 1） | `keeps a confirmed cancellation when the write that is in flight fails afterwards` | 红 |
| 手动读仅证 running 时清空未知提示（主项 2） | `keeps the unknown notice when a read only says the Job is still running` | 红 |
| 同域候选切换仍决定生命周期（主项 3） | `keeps the request of the first Job when the same Run offers another one` | 红 |
| 同上（A→B→A 仍属同域） | `keeps the operation of the first A when the workbench moves to B and back` | 红 |
| 操作事件顺序组合（先证后错、单次写、状态不逆退） | `follows the order of the events of one operation without regressing` | 红 |
| 真实换域仍隔离（A→run-b→A 各自提问、迟到答复不落地） | `isolates the operations of two Runs of the same project` | 绿（两版都应绿） |
| 改写：在途请求不因同域候选变化被丢弃 | `keeps the answer of a request that is still in flight when the active list moves on` | 红 |

「主验收」用例即第一条：先由手动读证 `cancel_requested`、原写随后以运输错误收场 →
只发过一次写（`answer.calls` 长度 1）、状态不逆退（仍是「取消已记录」）、写入口不再出现、
「未核实」提示不出现。第五条是同一条要求的组合顺序版（租约前移 → 读确认 → 迟到写失败）。

## 4. 实测（命令、退出码、产物 SHA-256）

**旧版红灯**：B6 独审所审的那份生产字节仍在 `/tmp/nl011-b6-scratch/JobCancelControl.new.tsx`
（SHA-256 `eb750a46…`，即 B6 报告与 B6 独审记录的那一份），把它放回工作树跑本轮用例：

```
node_modules/.bin/vitest run tests/app/JobCancelControl.test.tsx --maxWorkers=1
→ exit 1 · 6 failed / 43 passed (49)
```

失败的 6 条全部是本轮新增或按新契约改写的用例（见上表「旧版」列），其余 43 条在旧版上
仍全绿。说明：本轮先改了实现再取红灯，红灯是把**冻结的旧版字节**与**本轮用例**对跑取得
的，证据在 `NL011_CANCEL_B7_OLD_VERSION_RUN.txt`（含完整失败输出）。

**新版回归**：

| 运行 | 命令 | 退出码 | 结果 |
| --- | --- | --- | --- |
| 聚焦回归 | `node_modules/.bin/vitest run tests/app/JobCancelControl.test.tsx tests/app/m5-job-cancel.test.tsx --maxWorkers=1` | 0 | 52 passed（49 + 3） |
| 冻结 B3 探针 | `NODE_ENV=development node --import tsx docs/execution/nl-011-queue-recovery/NL011_CANCEL_B3_FROZEN_PROBE.mjs` | 0 | 四项均 `false` |
| 冻结 B5 探针 | `NODE_ENV=development node --import tsx docs/execution/nl-011-queue-recovery/NL011_CANCEL_B5_LEASE_ATTEMPT_PROBE.mjs` | 0 | `broken: []`，`rulesHeld: true` |
| 直接依赖 | `node_modules/.bin/vitest run tests/agent-driven/integration/gateway-cancel-b2.test.ts tests/agent-driven/integration/gateway-job-cancel.test.ts --maxWorkers=1` | 0 | 5 passed |
| 类型检查 | `node_modules/.bin/tsc --noEmit` | 0 | 无输出 |

产物 SHA-256：

| 产物 | SHA-256 |
| --- | --- |
| `src/app/observation/JobCancelControl.tsx`（新版） | `4780f5300c0887a583991c210509686a50cc10816490ec6b374551c6b4d57ea9` |
| `src/app/observation/JobCancelControl.tsx`（B6 独审所审的旧版） | `eb750a466118af36d7275da0f9c3e551f2638529ecd624b2b30a46dbae0da0b8` |
| `tests/app/JobCancelControl.test.tsx`（新版） | `b4432d83ca20cb4f1905ba43d3c33c3daeb8777b4c8f14e13afd4f612f6b9e5d` |
| `NL011_CANCEL_B7_OLD_VERSION_RUN.txt` | 见目录 |
| `NL011_CANCEL_B7_NEW_VERSION_RUN.txt` | 见目录 |
| `NL011_CANCEL_B7_B5_PROBE.txt` / `NL011_CANCEL_B7_GATEWAY_RUN.txt` | 见目录 |

## 5. 范围与未做

- 未改 Host、`SharedAdmission`、`M5Panel`、合同与校验器；未跑全量套件、未渲染、未启动
  Host/Gateway/浏览器、未做人工验收（按本票要求）。
- 未提交 Git：该控件与用例在本工作树中本就是未跟踪文件，沿用前几票做法，工作留在盘面并
  以上表 SHA 交付，由 Codex/MAIN 决定纳入方式。
- 未自签独审：本报告只提供实现与实测，独立复核仍待另席。

## 6. 遗留

- 浏览器端仍缺 `JobReceipt` 的合同校验器（`src/contracts/**` 本轮不可写，控件自带窄门）。
- 观察实例现在等于 project/Run 域：同一 Run 内多个活动的 Job 可以同时持有各自的在途写
  （各自一条记录、各自的幂等键），这是本轮按裁定引入的形状，尚无生产侧的并发证据。
- L2/FS/L3/R6 与人工验收未放行；本票只到 L1（纯 mock/无渲染）。
