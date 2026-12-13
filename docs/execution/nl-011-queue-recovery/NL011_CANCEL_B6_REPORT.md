# NL-011 取消控件 B6：生命周期域与同 Job 同绑定操作的分离

2026-12-08。本票只动取消控件与其直接测试。参照 canonical 的
`CANCEL_SCOPE_REVIEW_HOLD.md` 与 `NL011_CANCEL_B5_INDEPENDENT_REVIEW.md`，把 B5 独审的四项
定点诊断落成可复跑的定点用例，并按文档把「生命周期域」与「同 Job 同绑定的操作」分开，
用一台聚合的接受状态机代替此前散在三个回调里的判断。

## 1. 读入的裁定

- `CANCEL_SCOPE_REVIEW_HOLD.md`（canonical，2026-12-08 23:13）：当前生命周期由视图域
  （project/Run 实例）管理；同 Job 同完整 execution 的取消不因同一作业的 lease attempt
  改变而重新挂载、取消或开放第二次写；每次取消的 token 与幂等键只在明确开始新操作时
  生成；必须保留 `submitting → unknown/known_requested → settled` 的分支语义；来自原作用域
  的只读确认可把 unknown 提升为 known_requested；错误绑定回执不作为后续回读标准，展示实际
  未知并继续对原绑定只读对账；轮询累积先验证作用域，再按同绑定已知最高租约计数吸收。
- `NL011_CANCEL_B5_INDEPENDENT_REVIEW.md`（canonical，2026-12-08 23:12）：生产 Job 回执
  具备区分租约计数与执行绑定的事实；冻结 B5/B3 探针与 42 条聚焦用例均通过；独审另复现
  两项影响正常取消与对账的时序（主项 1、2）与两项防御性合同（主项 3、4）。

## 2. 生产改动（唯一文件：`src/app/observation/JobCancelControl.tsx`）

### 2.1 生命周期域与操作身份分离

- 观察作用域由 `domain::job_id::lease_attempt` 改为 `domain::job_id::完整绑定`。
  租约计数不再进入作用域：同 Job、同完整绑定的租约前移不再重建观察实例，因而不清空
  `pending`、不替换 token、不中止在途写传输。
- 作业身份在作业离开活跃列表时保留：离开活跃列表只表示它不再是候选，不表示问题变了。
  作用域仍含 domain，故 project/Run 切换仍是另一世界（记录清空、实例重建）。
- 记录键 `operationKey(project, job, 完整绑定)` 未变：租约计数本就不在操作身份里。

### 2.2 一台聚合的接受状态机

新增 `FactSource = "write" | "read" | "outer"` 与模块级 `factRank`/`nextStatus`，把此前
`accept`、`props.jobs` 轮询副作用、`requestCancel` 回调、`reconcile` 回调里各自为政的判断
收进一个 `accept(key, { receipt, token, source })`：

- 基准恒为该操作自己的绑定：错绑定回执永不替换基准，也永不成为读回主体。
- 同租约下已证状态不回退：终态（rank 2）不被 `cancel_requested`（rank 1）或活跃态
  （rank 0）盖过；`cancel_requested` 不被活跃态盖过。
- 旧租约不回退：`receipt.attempt < record.attempt` 一律拒绝。
- 三个来源的差别只有嗓音宽窄：外层轮询在同一租约只在终态时开口；租约前移时外层投影
  即当前事实，旧租约的终态不跟进新租约。外层投影不改写「当前主体」。
- 操作状态由被接受的事实推出（`nextStatus`）：写答复即结清；可信 read 确认取消或终态
  即结清（此后不再提供 cancel）；只说「仍在运行」的 read 保持原状态，结果仍为未知。
- 未引入任何按回调分散的布尔旗标。

### 2.3 读回与错绑定答复

- `readBackTerminalState` 的主体改为操作自身的 project/job/完整绑定，不再以刚到的答复
  为读回基准；被拒绝的答复不会让正确绑定的读被过滤掉。
- 同一轮读回内租约单调：已见到的较新租约不被随后到达的较旧租约覆盖。
- 写答复被状态机拒绝时，由操作边界接手：记录转 `unknown`，显示「取消结果尚未核实…」
  提示；读回继续从原绑定出发。该提示只在确认性事实（`cancel_requested` 或终态）到达时
  才清除——只说「仍在运行」的读不会把未核实提示冲掉。
- 幂等键仍只在明确开始新操作时生成；同一声明的重试复用同一键。

## 3. 定点用例（B5 独审四项，全部保留为独立负控）

新增 5 条用例于 `tests/app/JobCancelControl.test.tsx`（第 4 项含两个结局）：

| 独审诊断 | 新用例 |
| --- | --- |
| 1 同 Job 新租约切掉本次取消观察 | `keeps the observation of the same Job when the lease of that Job moves forward` |
| 2 可信 read 已证取消仍可再发写 | `no longer offers a cancellation once a trustworthy read confirmed it` |
| 3 错绑定答复污染读回基准 | `does not take a refused answer as the baseline of the read-back`（提示与读回主体）与 `keeps the answer of the read-back that the refused answer did not replace`（正确绑定的读仍能确认） |
| 4 合成旧回执覆盖同轮较新租约 | `does not let an older lease of the same Job overwrite the newer fact of the same round` |

## 4. 实测（命令、退出码、产物 SHA-256）

被审版本在本工作树中未被 git 跟踪，故由上下文逐字节重建，并以独审记录的生产基线
SHA-256 校验一致后才用于对照：

```
/tmp/nl011-b6-scratch/JobCancelControl.old.tsx
  sha256 63734894f3c1eede0800bcbe8d63cf0777f57f382017ca53277487db847ac4df
  与 NL011_CANCEL_B5_INDEPENDENT_REVIEW.md §「独立证据与范围」所记生产基线逐字节一致
```

| 运行 | 命令 | 退出码 | 结果 |
| --- | --- | --- | --- |
| 旧版对照 | `node_modules/.bin/vitest run tests/app/JobCancelControl.test.tsx tests/app/m5-job-cancel.test.tsx --maxWorkers=1` | 1 | 5 failed / 42 passed（47）——失败的全部是本次新增的 5 条定点用例，原有 42 条在旧版上仍全绿 |
| 新版回归 | 同上 | 0 | 47 passed（47）：`tests/app/JobCancelControl.test.tsx` 44 条 + `tests/app/m5-job-cancel.test.tsx` 3 条 |
| 类型检查 | `node_modules/.bin/tsc --noEmit` | 0 | 无输出 |

产物 SHA-256：

| 产物 | SHA-256 |
| --- | --- |
| `src/app/observation/JobCancelControl.tsx`（新版） | `eb750a466118af36d7275da0f9c3e551f2638529ecd624b2b30a46dbae0da0b8` |
| `src/app/observation/JobCancelControl.tsx`（被审旧版） | `63734894f3c1eede0800bcbe8d63cf0777f57f382017ca53277487db847ac4df` |
| `tests/app/JobCancelControl.test.tsx`（新版） | `2f5b51dd739d6f5f180c297abbcf652ac7330a106c1926c335365f742bb5f6e7` |
| `NL011_CANCEL_B6_OLD_VERSION_RUN.txt` | `f2005a810782b531ebd3ba8a91a7a9a598047c5432cbac70a0def208a265374e` |
| `NL011_CANCEL_B6_NEW_VERSION_RUN.txt` | `d931c87281cd0034fcb6033d77a087ab00b806b6c0cefaba4d30a8bce7e72a6f` |

## 5. 范围与未做

- 未改 Host、`SharedAdmission`、`M5Panel` 或任何 `src/host/**`；未改合同与校验器。
- 未跑全量套件、未跑渲染、未启动 Host/Gateway/浏览器、未做人工验收（按本票要求）。
- 未提交 Git：本工作树中该控件与用例本来就是未跟踪文件，沿用前几票做法，工作留在盘面
  并以上表 SHA 交付，由 Codex/MAIN 决定纳入方式。
- 未自签独审：本报告只提供实现与实测，独立复核仍待另席。

## 6. 遗留

- 浏览器端仍缺 `JobReceipt` 的合同校验器（`src/contracts/**` 本轮不可写，控件自带窄门）。
- L2/FS/L3/R6 与人工验收未放行；本票只到 L1（纯 mock/无渲染）。
