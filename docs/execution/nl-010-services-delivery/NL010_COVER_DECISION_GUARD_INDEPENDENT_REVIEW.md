# NL-010 B 封面决定写侧与工作台独立复核

2026-12-09。**写侧定点复核通过，B 的工作台切包要求暂缓签收。** 真实 `M5Panel` 在收到旧包迟到的决定回执时会把已显示的新包换回旧包。正常 Host 仍缺守卫装配和封面包发布入口，本报告不签实际封面采用或发布。

工作树为 `Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。核对五份生产文件和四份 B/邻接测试的 SHA-256，均与实施回执一致。生产实现和 UI 先于 B 实施者介入，实施者本轮增加和调整的是测试。独审未改生产或原测试。

## P1 · 旧包的决定回执可以覆盖当前包

`M5Panel.tsx:812–831、845–885` 有候选清单及 review 读取的 generation 栅栏。`M5Panel.tsx:1487–1535` 的 `decideReview` 没有绑定同一生命周期，收到回执直接更新 `reviewDecision`、`decisionBaseline`，再读取 context 和主动重读原包。这次主动重读获得更大的 generation。既有的切包、旧读、取消与卸载用例对准候选清单请求，未挂起实际决定提交。

以原 `cover-candidate-decision-ui.test.tsx` 的 happy-dom 真控件和受控 Gateway 加入独立临时用例。包 A 选中一张图并点击「接受」，挂起 `review.decide`。真实观察轮询收到 Run B 的 context，面板成功切至 `package-cover-2`。释放有正确 A 身份的合法写响应，服务仍持续返回 B context。最终期待 `package-cover-2`，实测 `package-cover`，退出 1。旧回执既可能错误地显示上一包，也会让 UI 再指向原决定的包和操作提示。临时探针退出后已清理。

返修范围可限定在现有决定函数和当前包生命周期。记录提交时的 project、run、package、version 及当前操作身份，响应、context 重读和后续 review 重读每次落地前均核对本域。结果已在 Host 写成的决定仍可作为历史。补 A 待答复期间切 B 和切到无 pending gate 两条用例，同时保留同包合法成功、普通审阅、同 key 未知结果对账。

## 写侧、旧防御和错误边界

- `fixed-workflow-service.ts:1275–1404` 锁外 await 守卫准备，最终写事务内从当前 Run、scope、review 行和不可变包重读，再执行同步 `verify`，第一条确认写入在其后。`project-cover-decision-guard.ts` 对选中 SHA 要求从同一候选集唯一命中，正常 cover `accept` 的现有确认 `action_digest` 即该 PNG 的 SHA。单独的 `registerConfirmation` 在写入前通过既有可信 sessionGuard 重查活跃会话。缺守卫拒绝且零写。包版本、供给集或 SHA 不匹配是 409，库中决定、确认及闸门保持原状。PNG 重哈希在短准备事务已退出后执行，锁内绑定的是该次读取证据。本票未证明任意非协调外部程序改盘与业务决定原子化。
- `creation-application.ts:393–394` 的真实入口在跨项目行查找前核对所有者。守卫只对当前工程和包定位候选根。当前项目找不到所命名的候选集返回 404，消息不暴露其他项目在哪；包漂移和选错 SHA 继续报 409，已存在但破损的清单在用例里报 400。另有一项错误归类值得在装配时收紧，`prepareCoverDecisionEvidence` 的目录 `lstat(...).catch(() => null)` 也会把临时 I/O 或权限错误归为 404，现有 404 用例只证明真正缺失。它不使错误决定落库。
- 冻结和采用层的历史后置防御仍保持实测。有关测试先通过真实守卫写成合法确认，再分别替换集归属、选中摘要或磁盘字节，后置层仍拒绝。两个不同候选的选中摘要到确认可核对。普通章审用例和 workflow 回归正常。UI 当前对晚候选读取的取消和拒绝保留均由既有测试覆盖。
- 锁内可选 `adopted_authority` 的承诺重算由相邻票加入，当前五套聚焦测试的装配没有传该权威。B 的历史兼容收据包含无独立候选集 artifact version 的旧格式，当前候选列举端要求精确的候选集 artifact version。真实发布与装配需把这两个入口的合同在同一生产实例核对。普通 Host 组合尚未注册 `createCoverDecisionGuard`，发布 helper 也没有生产调用点。

## 执行记录

独立运行 `project-cover-decision-guard` 12、`cover-candidate-decision-ui` 13、`fixed-workflow-service` 35、`project-cover-adoption` 13、`project-cover-artifact-version-evidence` 5，共 **78/78、退出 0**。独立临时迟到写答复用例 **1 失败，退出 1**。未运行浏览器、渲染、GPU、真实会话到封面发布、全树类型检查或人工验收。
