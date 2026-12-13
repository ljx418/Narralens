# NL-010 封面已采纳草稿权威独立复核

2026-12-09。复核 `NL010_COVER_ADOPTION_AUTHORITY_REPORT.md` 候选。**正向采用记录、预约同锁复验和 P5 已有独立证据。暂缓签收完整已采纳草稿权威，发布持锁复验和确切快照输入仍未闭合。** 9 个完整源码/夹具 SHA-256 和实施回执列出的日志、只读探针 SHA-256 均匹配。 [裁决草案](NL010_COVER_ADOPTION_AUTHORITY_DECISION_DRAFT.md) [R2 独审](NL010_COVER_RESERVATION_R2_INDEPENDENT_REVIEW.md)

## 已证明的接缝

- 私有读取联查 active commit、真实 `CreatedSourceAdoptionStore.sourceFact`、采用事务、其 adoption fact 及 impact plan，验证 project/snapshot/source、已提交事务和计划摘要。producer Run、scope、input 与封面请求等值并允许不同生产步骤。正例经真实 SOURCE_ONLY 装配、`CreatedSourcePublisher.publish`、`commitPreparedCreatedSource`，未手写 adopted 行。bootstrap 几何可读、缺 adopted 的负例零写，跨 Run 的真实第二次采用在预约端被拒。预约先走 §3 准确候选版本/正文摘要/具名 PNG，从同一任务事务重读采用并复算接受包的 `output_digest`。见 `project-cover-adoption-authority.ts:127–217、350–445`、`project-cover-reservation.ts:274–323`。
- P5 前置入口现在先授权并拒绝外带 `cover_binding`，这一步早于查回执。去掉该字段，同 owner、同 key 和执行原样回放同一个持久 Job。停发和目录不可读时仍零预读、零新增。旧普通无封面流程的操作命名空间独立。新建锁外读文件，锁内二次查 key、核事实、原子写 Job/attempt/事件/outbox/回执。真实夹具的任务门由 owner/Run SQL 组成，bindStep 进入真实工作流事务，普通 live `change.prepare@cover` 和真实受信 UI session 撤销仍属接线。见 `created-task-store.ts:254–284、320–344`、`created-task-cover-reservation.ts:123–165`。

## 尚未闭合

1. **发布仍可提交已经过时的真实采用。** `publishCoverReviewPackageInScope` 用锁外传入的 baseline 计算承诺，同事务写候选版本与评审包，但没有在落盘的事务内重读当前 adopted lineage，也没有核候选确实来自持久 producer Job/attempt。现有绿夹具已实测这条差异。真实第二次采用完成以后，它又用旧 baseline 发布了一个新 pending 包并多一个 outbox 事件，之后才在接受端拒绝。这个绿灯证明接受端会挡，不能证明过时包从未发布。发布端还接受两套独立的 Run/input/step/attempt 参数，固定工作流只核其中传给它的一套。应在写入候选版本之前，同锁核 active commit 与锁外 provenance、生产 Job/attempt 和对应候选正文。候选 artifact 写入前需复算规范正文 SHA，并核已有行的 kind；目前首次插入直接保存传参 digest，§3 的 `authority.ref` 只能到后续读/预约再拒。见 `project-cover-package-publication.ts:150–203、221–281`、`project-cover-adoption-authority.test.ts:583–611`。
2. **预约可接受 `snapshot_id=null`。** 裁决要求专用新建点名确切 snapshot，现判断只在非空且不同才拒。当前 active commit 被查到，不能补足请求的确切身份。还应补同 Run 二次采用的测试：现行所谓评审后换采用使用的是 `secondRun` 真实提交，独立摘要检查同时变了 Run。用后来的真实同 Run commit、保持相同素材及权利、请求点名当前新 snapshot，才能单独证实旧包承诺的拒绝。按完整采用元组复核时还可补 `source.revision / transaction.base_revision+1 / active.revision` 等值及 review 行 scope 与当前 Run 等值。后两项为源码边界。见 `project-cover-adoption-authority.ts:135–204、439–446`、`project-cover-reservation.ts:343–376`。
3. **文件权威与接线有限。** 抽帧从获准的登记 blob 读取，按采用 geometry 核资产、字节及权利，并在锁外完成。当前 frame producer 未取得裁决拟用的 `CommittedSnapshotAuthority.acquireNativeFacts`，也没有把该可信快照文件证明传到发布；锁外 IO 和候选读回可与下一次 commit 交错，发布前缺落盘复核正是实际影响。私有接受 guard 只在传入可选 `adopted_authority` 时重算包承诺，尚无生产调用；它在接受时核包引用与磁盘候选摘要，精确候选 artifact 版本这一层需要在发布端和接受端重验。新增 publisher、producer、专用 reserve 与 live worker 仍无生产调用。见 `project-cover-frame-production.ts:75–85、218–341`、`project-cover-decision-guard.ts:317–365、374–408`。

## 多素材对项目的实际影响

当前判据数的是已采纳 geometry 中的 `video/*` **资产**，不数镜头或场景。0 项与超过 1 项都明确拒绝，从未退回任取一项。实施探针所列可读的 18 个历史交付均多于一个，本轮核了原日志哈希，未重扫这 18 个库事实。另在原 79 秒 Host 的 SQLite 以 `mode=ro` 对精确 package receipt 独立对账，找到唯一对应成功 render Job。它点名的 snapshot 与 active commit 同一，确有真实 adopted source，事务及 producer Run 与该 Job 相符。权威 geometry 只有一个 `audio/wav`、零个 `video/*`，故当前规则对这条真链会报 `no picture segment`。这纠正了实施报告的“本机缺该采用事实”以及仅凭 staged rights 推断的证据边界。未对旧交付发起封面生产。见 `project-cover-frame-production.ts:246–250`。

## 验证范围

独立复跑 `project-cover-adoption-authority.test.ts`（8/8）和 `project-cover-reservation.test.ts`（23/23），共 31/31。真实采用夹具使用小媒体注册和抽帧，不是影片渲染。原 79 秒库只读，未输出凭据。未编辑生产代码，未运行影片渲染、浏览器、生产封面工作台或 NL-010 整体阶段。全仓类型检查沿用实施回执，本轮未复跑。
