# NL‑010 · 标题 Host 权威独立工程复核

**裁定：需要修正后复审。** 新标题题的工作台凭据、Host 派生和事务内冻结已接通。旧的同 ID 题目仍可绕过候选来源约束，旧版确认也会锁住一个界面标为未确认的新版简报。当前标题读取接口不能作为历史交付的 Run 绑定权威。

复核工作区为 `Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。W 根下 `docs/execution/nl-010-services-delivery/TITLE_HOST_AUTHORITY_REPORT.md` §2 的十条源码和测试哈希前后全部相符。仅写本报告，未改任何生产源码、冻结合同、既有 Run 或交付数据。 [标题任务范围](TITLE_CANDIDATE_IMPLEMENTATION_TICKET.md)

## 阻塞 · 旧同 ID 候选仍可成为已确认标题

当前 Host 在 `putQuestion` 中从持久 Brief 重算新请求的 prompt/choices，再查看既有 `title-candidates` head。找到旧 head 时，它原样返回旧 `question_json`，没有验证旧题与权威派生一致，也没有写入来源可区分原可信/普通题。基线实现曾允许普通会话通过通用 `question.put` 指定该 ID。UI 读到已存在题目还会直接渲染其 choices，省略 prepare。可信 UI 选中旧候选时，答题分支只按旧题是否含该选项认领；读取又把保存的旧 label 当作已确认标题。可信点击确实发生，但 Host 并未证明所展示的候选来自这一份 Brief。旧数据回归甚至显式断言该行为。见 `creative-service.ts:397–459,645–697`、`title-authority.ts:143–162,206–227,266–277`、`TitleCandidateEntry.tsx:47–49,100–118`、`title-authority-host.test.ts:520–540`。

独立真实 HTTP/SQLite 探针预置一条历史允许形状的同 ID 题。可信工作台提交完全正确的新派生内容得到 200，但响应仍是旧的外来候选；可信 UI 对旧候选答复后，`readTitleFact` 返回 `confirmed` 和旧文字。同 ID 旧题还可将标题变成不可跳过：新 prepare 无法换掉旧题，UI 隐藏跳过；虽仍可手填有效标题，原本可跳过的标题不再是可选步骤。如果旧题已未答地进入已确认简报，标题写入冻结与既有创建要求所有问题结算会把该路径卡住。见 `intake-client.ts:22–25`、`project-creation-store.ts:332–352`。

当前未确认版本中，可复用与权威派生一致的旧数据，或在既有题目版本权威下以新不可变记录替换无法证明来源的当前指针。要保持旧行、已固定闭包和 Run 的原始证据。已发布交付无法证明旧来源时不给该旧文字标题权威。旧选项、合法旧手填与普通题的兼容应分别验证；不得把数据迁移本身当成创作者重新选定。

## MAJOR

1. **冻结检查与界面当前版本不一致。** `assertTitleWritable` 冻结该 intake 的任何后续版本，但 `#projectIntake` 只根据**当前版本**的确认行设置 `confirmed`。独立探针确认 v1 后正常保存新 brief v2，Host 返回 `confirmed:false`，新标题请求却是 `TARGET_LOCKED`。报告中“两者语义一致”的说法与冻结字节不符。按本任务的版本绑定，应以同一版本冻结已确认标题，旧版本的已确认事实仍由旧闭包持有；如产品确实要求整个 intake 永久冻结，则必须让 UI 和版本工作流表达同一状态。见 `title-authority.ts:106–115`、`creative-service.ts:151–199,1136–1158`。
2. **受控题的幂等读路径在可信校验之前。** 实际 `/api/agent/v1/intakes/:id/questions` 保留通用 `authenticated` 注册。真实 router 在读取 body 前后均验凭据；`ScopedAgentAuth` 允许经过 Cookie、CSRF 检查的 `trusted_ui` 进入该路由。新鲜可信题请求成功，新鲜 bearer 请求在业务分支拒绝。但题目幂等键按 principal，历史/已有回执在保护分支之前返回。探针中同 owner bearer 精确重放成功的可信 UI 请求得 200。此路径不新增题或答案，不能据此宣称普通会话无法通过该操作取得保护回执。普通 answer 的同一幂等提前返回也应按相同原则处理。保持普通 question.put 的注册可用，只对固定 ID 在查回执前校验来源，并验证旧回执与受控候选身份。见 `agent-driven-a.registry.json:299–345`、`agent-http-router.ts:102–107,128–163`、`scoped-auth.ts:66–80`、`application-dispatcher.ts:21–34`、`creative-service.ts:339–353,397–408,569–585,625–635,671–682`。
3. **读回还缺少历史行和角色的完整一致性。** `readTitleFactFromTx` 有 question/answer head 的存在性和部分外键判定，但没有核对完整 Question/Answer DTO、两行与 Brief 的 `input_digest`、answer head 指向的精确版本/ID，以及持久列的 `principal_id/channel` 与正文 source 相符。它在来源判定之前返回 `skip`，所以历史普通 skip 也会被呈现成已跳过。在历史 text 分支仅查非空，没有应用报告所称 60 上限。阅读投影同样在来源前判 skip。新写入有对应 shape/长度和来源检查，因此这些问题首先影响兼容旧库以及复用为交付权威。见 `title-authority.ts:191–277`、`creative-service.ts:697–745`、`title-candidate-contract.ts:195–214`。已有 `creativeInputClosure` 的对账字段可复用，受控标题还应核对创作者与可信来源列。

## Run 绑定的交付读取建议

交付说明继续由真实 ready render Job 和项目身份进入。将附件职权限定的 reader 外接到一个**内部**标题读取器，以该 Job 的持久预留 execution、Run 和确切 plan_version 为起点。校验 Job/交付快照与项目，核对 execution scope/digest 等于 Run 及 plan 原记录。Run 准备时把创作决定 ID 写入 definition gate；该不可变决定提供 intake ID/version 与 closure digest。仅在可证明的整份 closure 与这些 digest 一致时，按其中的确切 question/answer 原始版本读标题，并核对 owner、可信来源、标题来源与最终确认事实。见 `created-render-processor.ts:194–210`、`fixed-workflow-service.ts:321–358,391–469`、`product-repository.ts:92–102`、`creative-closure.ts:23–94`。

`readTitleFact({ intake_id })` 会先取当前 brief head；即使调用 `readTitleFactFromTx(tx, intakeId, oldIntakeVersion)`，它仍取该版本此刻的 question/answer heads。历史版本中的普通问题在确认后依然可变，故某 intake 版号不能单独证明 Run 的旧 closure。现有 plan 和 content decision 持有摘要，摘要本身无法反推出当时的版本指针。历史 closure 若不能重建并验同，保留交付默认标题；不回退到当前头或任意最早/最新 answer。后续 Run 可在准备事务内复用已有不可变 Run 证据保存可重读的闭包或精确标题事实，保持既有摘要算法及旧行，不新增提供当前标题的公共旁路。现阶段 `creator-handoff.ts` 仍使用自身默认标题，尚未把这些读取接成发布标题。

## 已验证范围

- 独立单 worker 运行 `title-authority-host.test.ts`（14）、`title-question-host.test.ts`（10）与 `creative-service.test.ts`（20），**44/44 通过**，退出 0，约 15 秒。普通题建题、回答及旧兼容语义通过，含确认后普通题对照。既有标题并发和闭包断言覆盖正常路径。
- 单独启用真实 `AgentHttpRouter`、`ScopedAgentAuth`、`ApplicationDispatcher`、`CreativeService`、`ProductSqliteRepository` 与隔离内存 SQLite。短探针通过真实回环 HTTP 核对可信 PUT 200、错误 proof 403、普通新 PUT `ORIGIN_REJECTED`、普通精确重放 200，复现旧候选与新版冻结行为。没有启动完整产品运行时或浏览器。
- 未运行全仓、TypeScript 全量门、渲染、真实浏览器或交付发布级联验。标题独审不涵盖其他同文件票据，人工验收归 NL‑014。
