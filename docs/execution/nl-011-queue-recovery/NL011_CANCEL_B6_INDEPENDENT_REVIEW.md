# NL-011 B6 取消控件独立复核

2026-12-08。**B5 的四个原始诊断均通过定点复跑。取消操作仍有一个会重新开放写入口的普通时序，B6 暂不完整签收。** 同一 Job 的租约次数增加时，请求能够继续。手动读取若先于在途取消的运输错误完成，已知的取消状态仍会被迟到的错误降回未知。

## 原四项复核

| B5 独审路径 | B6 独立结论 |
| --- | --- |
| 同 Job、同完整绑定，从租约 0 升至 1 的在途取消 | 单 Job 列表时通过。观察范围移除了顶层 lease attempt，原 signal 保持活跃，原答复可进入记录，等待期间不会再次写。 |
| 写已报运输错误，随后同绑定 `job.read` 证实 `cancel_requested` | 这个先后顺序通过。读回把未知提升为已确认，即使外层仍是上次的 `running`，取消按钮也关闭。 |
| 同 Job 的答复带其他执行绑定 | 通过。它不会替换任何事实或自动读取的原 project/Job/完整绑定，提示未知。正确的自动读仍可确认。只读到运行中时，自动路径保留未知提示。 |
| 同一自动读先得到新的租约运行态，再得到旧租约终态 | 通过。自动读先核实际主体，再比较本轮已经看见的最高 attempt，旧终态不覆盖。已有的同租约终态不被较弱事实降级。 |

记录键仍包含工程、Job 及七字段执行绑定。外层投影只通过已有同键记录参与比较，旧 lease attempt 被拒绝。同域其他 Job 的已有对账入口保留，A→B→A、StrictMode、中止与超时、手动接管自动读的既有用例均绿。上述结论来自控件与 M5 夹具，Host 回执在 B5 的源码复核已经确认顶层 lease count 与工作流绑定分离，本轮未复跑 Gateway。见 `JobCancelControl.tsx:293–300,522–569,624–693,742–820,953–975,1015–1051`。 [B5 独审](NL011_CANCEL_B5_INDEPENDENT_REVIEW.md)

## 仍在的交错

1. **主要，迟到的写错误重新开放已确认的取消。** 外层仍提供 A 为 `running`。点击取消，让返回请求留在途。点击已有对账入口，`job.read` 返回同 Job、同绑定、同租约的 `cancel_requested`，界面显示「取消已记录」且按钮关闭。此后才让原写以运输错误拒绝。控件仍显示「取消已记录」，却又提示「取消结果尚未核实」并重新开放取消。点击确实发出第二次调用，复用原 key。原因是 `requestCancel` 的 `catch` 未读已证状态，直接把记录从 `answered` 写回 `unknown`。同一回调的拒绝答复分支也有相同赋值，本次动态取证使用运输错误。现有新增的确认测试顺序相反，因此为绿。应让失败只能把尚未确认的操作推进到未知，已确认事实的接受规则同时保护操作状态。见 `JobCancelControl.tsx:953–960,1021–1025,1052–1067,1079–1110`。
2. **提示缺口，手动读仅证明仍在运行时会清空未知提示。** 写运输失败后，手动读同绑定 `running`。状态仍允许同键重试，但手动路径无条件清空「取消结果尚未核实」，并以「Host 对取消请求的答复：执行中」展示该只读事实。自动路径在这类回执下保留提示。应让两种读同样只在接受到确认性事实时清除未知提示。见 `JobCancelControl.tsx:293–300,1045–1050,1099–1110`。
3. **同域候选切换仍决定生命周期。** 受控投影先为 `[A running, B running]`，A 的取消保持待返回，随后同一 project/Run 的投影变为 `[A cancel_requested, B running]`。选择器将 B 选为当前候选，`scope` 更换并中止 A 的 signal；随后到达的 A 终态不被采纳。A 的手动对账入口仍在。该场景延续既有按当前候选换 token 的行为。它未满足复盘所定义的纯 project/Run 生命周期，也不能把单 Job 换 lease 的绿灯算成同域其他候选切换后自动收敛。见 `JobCancelControl.tsx:91–104,624–693,969–975,1015–1016`。 [复盘裁定](CANCEL_SCOPE_REVIEW_HOLD.md)

三个定点诊断均执行真实控件和受控 port，无网络。首项只组合两条生产可提供的正常事实，即原写因网络未得到答复、独立读已从 Host 确认取消，未依赖恶意或矛盾的 Job 状态。该问题是二次 RPC 与确认展示，未观察真实 Host 重复推进 Job 状态。

## 独立证据与范围

- 工作树 `Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。新控件 SHA-256 `eb750a466118af36d7275da0f9c3e551f2638529ecd624b2b30a46dbae0da0b8`，直接测试 `2f5b51dd739d6f5f180c297abbcf652ac7330a106c1926c335365f742bb5f6e7`。复跑前后均匹配。两份 B6 旧/新日志和 `/tmp/nl011-b6-scratch/JobCancelControl.old.tsx` 的 SHA 均匹配实施报告。旧版 5 失败来自实施者封存的对照运行。本轮保持生产字节，只在当前版本复跑。
- 独立执行 `pnpm exec vitest run tests/app/JobCancelControl.test.tsx tests/app/m5-job-cancel.test.tsx --maxWorkers=1`，47/47，35.96 秒，退出 0。`NODE_ENV=development node --import tsx` 分别运行 `NL011_CANCEL_B5_LEASE_ATTEMPT_PROBE.mjs` 和 `NL011_CANCEL_B3_FROZEN_PROBE.mjs`，B5 `broken: []`，B3 四项均为 `false`，两者退出 0。
- 额外定点诊断输出 `lateWriteErrorReopensConfirmedCancel=true`、`extraWriteUsesSameKey=true`、`runningManualReadHidesUnknown=true`、`nextCandidateAbortsRequestInSameDomain=true`、`olderJobKeepsManualEntry=true`。本轮仅写报告，未修改生产、未重新跑全量或类型检查，未启动 Host/Gateway、浏览器或渲染。人工验收仍在 NL-014。
