# NL-010 标题 Host 权威独立复审 R3

**2026-12-08 · R3 两个冻结红灯和真实 Workflow Run 的定点回归通过。** 分项签收简报确认的事务裁决、新版草稿隔离和既有 Run 的持久绑定。历史行完整权威和交付接线仍有缺口，未签收发布标题、任务闸门或浏览器整链。

## 冻结问题与生产路径

| 项目 | 独立核验 |
| --- | --- |
| 先 prepare 开放标题，再确认简报 | 真实回环 Agent HTTP 和 SQLite 返回 **428 `APPROVAL_REQUIRED`**。阶段门位于确认的 `BEGIN IMMEDIATE` 事务内和确认/幂等写之前。增强诊断在请求前后核对对应确认行、`operation_idempotency` 与 outbox 行数均未变化，读回仍未确认。随后由可信 UI 显式跳过，使用同一个被拒幂等键可成功确认并只增加一条确认记录。 |
| 先确认，再 prepare | 回环冻结对照仍返回 `TARGET_LOCKED`。没有标题题可以确认，合法可信选择、手填或跳过可以结算。Host 普通题开放的对照直接调用确认仍成功；工作台会暂缓确认、项目创建会拒绝未答题，沿各自既有规则。实施报告 §4 NC-3 的「普通 open 题仍挡住确认」若指 Host 接口，与实际测试断言相反。 |
| 已确认与历史数据 | 已完成确认的同键重放在新门之前返回原收据；历史已确认且题目仍 open 的记录保持，标题读取为 pending，同版后补拒绝。新版可独立准备和结算。旧历史非同源标签依然不能作为标题。 |
| 候选和手填草稿串入新版 | 同一 React 控件实例刷新到同 intake 的新版时，冻结诊断两类旧草稿均未出现；草稿、操作标识和反馈用 intake ID、version、brief SHA 归属。组件用例核新版操作不继承旧 busy、迟到旧版本错误/刷新不污染新版。父确认按钮在标题等待时暂缓，最终正确性由 Host 写事务裁决。 |

生产定位 `src/host/creative/creative-service.ts:263–334`、`src/host/agent-driven/product-sqlite-repository.ts:63–66`、`src/host/creative/title-authority.ts:360–381`、`src/app/observation/TitleCandidateEntry.tsx:70–113`、`src/app/observation/IntakeInbox.tsx:24–53,60–72`。原冻结 probe 的布尔值本身不判断所有非 200 是否真为 428，精确状态码和零写由上述增强诊断补证。

## 真实旧 Run 及读回边界

- 新 `title-run-binding.test.ts` 正常建立真实 SQLite 项目，可信选定标题后确认，经生产 `FixedWorkflowService.prepareRun` 写入真实 run、plan 和 outbox。该 Run 投影的 scope、definition gate、持久 plan 和唯一 prepared 事件使用实际重算闭包摘要，闭包中确有选定 answer ID。同版本拒绝准备/回答后，run、plan、事件、闭包、active commit 与 `film.html` 保持；其后真实 service `authorizeRun` 返回同一 scope/input digest。另例在同 intake 新版写下新版标题，读回原版新旧标题分别正确，并比较旧 Run 行、prepared 事件、闭包和文件。前者也比较持久 plan；后者未单独重读 plan。测试给 project facts 和 adoption 注入夹具，Run 保持 `ready`，未走任务领取、媒体或真实渲染。这是 Workflow Run 记录的实验证据，范围强于 R2 项目 bootstrap。定位 `tests/agent-driven/integration/title-run-binding.test.ts:34–132,139–265,267–365`。
- **`readTitleFactFromTx` 的跨版与来源改动有效，但持久来源仍不完整。** 查询按 intake/version/题版本/答版本主键，核对答案 JSON 的 intake、题答 ID/版本，以及答案列和 JSON 的 input digest。不合对应版本的 JSON 绑定降为 pending，缺失不可变行仍抛 `REVIEW_STALE`。可信 source 在 skip 之前检查，且 skip 列、动作和空参数须一致，超长历史手填不作有效标题。剩余缺口是题目列的 input digest 有检查，题目 JSON 的 input digest 未比对；答案只信 JSON 的 `source`，未检查 `answerRow.channel === "trusted_ui"` 和 `answerRow.principal_id === version.principal_id`。SQLite DDL 没有把这些列和 JSON/owner 互相比对，正常新写由同一可信 caller 构建两份事实，当前证据没有证明历史或不一致行也安全。Host 还直接把 JSON 转为 DTO，未完整验证旧行形状。这些都是区分正常回归和发布权威的实际边界。定位 `src/host/creative/title-authority.ts:199–344,515–535`、`src/host/creative/creative-service.ts:789–821`、`docs/agent-driven-v1/cp-a0/migration.sql:21–48`。
- **交付现可从原 Job 找到确切 Run，尚缺可复验的原闭包。** 内部接线可从现有 ready render Job 的任务预留与成功收据开始，核 project/snapshot 和执行的 run/plan/scope digest，并用精确 step attempt 的 Job 与授权绑定、唯一 prepared 事件、definition gate 的不可变 content decision 核对 intake/version 和 input digest。Run/plan 中存闭包摘要，prepared 事件保存 scope 和 artifact refs，没有当时全套问答版本指针。当按那个 intake 版重算当前闭包可与原摘要严格吻合时，可以取回可证明的题答版本，再验完整 DTO、owner/trusted 行来源和最终确认。若普通问题的 head 已移动、旧闭包不可重建，不能用同版 title head 或当前 brief 混充原 Run 事实，应保留现有交付默认标题。未来 Run 可随原 prepare 事务持久绑定可重读闭包快照或精确标题事实。当前 handoff 尚未消费这条链；`CreatedTaskGate` 对新任务另外检查当前 intake head，R3 `authorizeRun` 的通过不能扩为新版变化后旧 Run 还能通过当前任务闸门。定位 `src/host/creative/fixed-workflow-service.ts:321–358,422–468`、`src/host/creative/creative-closure.ts:23–104`、`src/host/agent-driven/created-task-gate.ts:62–86`、`src/host/delivery/creator-handoff.ts:317,475`。

## 范围与复跑

- 集成树 HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。11 个文件 SHA-256 与实施报告前后均相符，闭包算法文件 SHA 同报告。直接从 canonical R2 抽取冻结 probe 运行，三个错误指标为 `false`、反序版本锁为 `true`，退出 0。实施报告的 /tmp probe 散列也匹配其记录；与 canonical 内层脚本相比多一行状态日志。
- 独立执行 `pnpm exec vitest run tests/agent-driven/product/title-authority-host.test.ts tests/agent-driven/product/title-candidate-entry.test.tsx tests/agent-driven/integration/title-run-binding.test.ts tests/agent-driven/integration/title-candidate-gateway.test.ts --maxWorkers=1`，**4 文件，48/48 通过，81.55 秒**。本轮追加对同一冻结 fixture 查询三个表的行数，证实 428 无写且同键重试成功，退出 0。HTTP 测试是真 Agent 路由/鉴权和 SQLite；它未启动 `OpenFilmStudioGateway` 服务。
- 工作树的 headless Chrome 实施记录使用 18:06 构建的既有 dist，早于 21:50 的 R3 控件源码。R3 新 UI 证据来自源组件及 Happy DOM。此次独审未重建、未启浏览器、未跑真实发布或人验，仅写本报告。 [R2 冻结独审](NL010_TITLE_R2_INDEPENDENT_REVIEW.md) [R3 实施报告](TITLE_HOST_REVIEW_REPAIR_REPORT.md)
