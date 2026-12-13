# NL-010 封面预约与已采纳草稿权威裁决草案

2026-12-09。提交 MAIN 定稿。适用范围为 legacy 专用封面流程，承接 §5 项 2/3 的独审结果。验收以**封面评审所绑定的同一笔已采纳草稿**为准。草稿仍使用同一素材，或新请求已更新到当前项目头，都不足以沿用旧封面评审。[§2 定点修独审](NL010_COVER_RESERVATION_R2_INDEPENDENT_REVIEW.md)

## 生产、发布、预约

1. **候选生产先取得真正已采纳草稿。** 从同一 RevisionStore 读取当前 commit、`CreatedSourceAdoptionStore.sourceFact(project,snapshot)` 和 `adoptionFact(transaction)`，按 `CommittedSnapshotAuthority` 的已提交 producer/impact 规则校验。比较 project、transaction、revision、snapshot、source digest、plan 及 producer execution 的 Run/scope/input。后者允许是该 Run 下已完成的样片或章节生产步骤。它与封面步骤及 attempt 的身份各自保留。再用 `acquireNativeFacts(project, transaction, owner)` 验真实封存资产，限定所选素材与字节、权利、帧范围，编译候选。文件验证和编译在写锁外。释放句柄前复验 lease，随后对相同权威事实做同锁 SQL 核对。`ProjectCreationStore.sourceFact` 可补读素材几何，单独不能证明采用。见 `created-source-adoption-store.ts:201、262–280`、`committed-snapshot-authority.ts:341–351、384–408、633–643、725–743`。
2. **不可变发布绑定那笔 commit。** 候选原有正文、候选集摘要、精确 artifact ID/version 及 PNG 哈希继续使用 §3 的判据。封面 producer 的不可变任务输入固定上述已采纳基线，并在发布事务中核该输入、真实候选 Job/当前 producer attempt、该基线与候选版本。最小落点是 Host 私有封面 publisher 计算 `ReviewPackage.output_digest`，覆盖有版本标识的规范正文 `{project_id, run_id, plan_version, run_scope_digest, input_digest, package_id, package_version, candidate_ref, adopted_commit}`。其中 `adopted_commit` 含 transaction/revision/snapshot/source digest，及已采纳 producer execution 与其 immutable plan/facts digest。这个摘要由封面 publisher 生成，预览部件仍只指向原候选版本。候选版本按需写入与 `FixedWorkflowService.publishReviewPackageInScope` 的包、gate 指针、producer 结算共用一笔事务。包发布及接受都能对同一输入复算绑定，封面接受显式要求候选集中唯一的 PNG 摘要。普通 review DTO 和其他包的 output 语义沿用。见 `fixed-workflow-service.ts:981–1061、1325–1338、1684–1715`。
3. **预约分开历史回放与新建。** 共用私有请求验证，先拒外带 `cover_binding`，再按 scope 和原始摘要回放已存 Job。精确重放跳过候选、开关、当前 commit 与新派发 grant。首次未命中才预读候选，进入 `BEGIN IMMEDIATE` 再查同 key。新建在同一连接核当前 gate/decision/confirmation、review 的 Run scope/input、包与候选版本、预读摘要。按步骤 1 用 SQL 读取已采纳 source/adoption/impact 和项目当前 commit，要求专用请求点名准确 snapshot 且与其相符，再用这笔基线复算并匹配已接受包的 `output_digest`。仅在全部成立后写绑定、Job、attempt、事件、outbox 和回执。锁内禁止文件 IO。已存在的旧包如果没有这份采用证明，不作为新预约的权威。已有冻结 Job 仍走原读回。

## 最小失败矩阵

| 场景 | 预期 |
| --- | --- |
| bootstrap 或普通提交有有效素材几何，但没有真实 adopted source/commit | 拒绝该基线进入候选发布。即使夹具已有旧包，专用新建仍拒绝，无 Job、attempt、事件或回执。沿用 W19 语义。 |
| 同项目与同 owner，当前已采纳 commit 来自另一个 Run，素材和权利一致 | 发布及专用新建均拒绝跨 Run lineage，零写。建议 MAIN 将此项登记为 `REVIEW_STALE`。 |
| 同 Run 先接受基线 A 的封面，随后真实采用基线 B，保持同素材 ID、字节和权利，请求使用当前 B | B 的 active commit 及权利检查应通过，包绑定摘要必须不匹配。专用新建零写。用一个非素材计划字段变化形成第二次真实提交。建议登记为 `REVIEW_STALE`。 |
| 同 owner、相同历史 key、同原始请求，额外带一个合法 `cover_binding` | P5 `INVALID_REQUEST`，不查询回执、零新增。去掉该字段，原 key 仍返回原 Job。 |
| 合法 A 的已存 Job，之后基线换为 B、停发且候选目录不可读 | 同原请求精确回放，返回原 Job 和绑定，零预读、零新增。关停新建、无接受 gate、错包/候选版本/字节及普通无封面分支保留旧断言。 |

正例沿 `preparedDraftFixture` 的既有 legacy Run、注册素材和项目 gate，复用 `nativeSourceFixture` 的实际 `CreatedSourcePublisher.publish` → `commitPreparedCreatedSource` 封存段，按该 Run 推进现有 chapter_pack review。可用两张固定小 PNG 测发布与写锁核对。保留旧夹具的手写 `created_source_fact` 作为首个负例。其它 Run 和后续 commit 用真实临时库采用路径，测试不直接写 `created_adopted_source_fact` 充作成功证据。见 `tests/agent-driven/integration/helpers/created-draft-fixture.ts:88–115`、`tests/agent-driven/integration/helpers/native-source-fixture.ts:110–163、222–238`。

## 接线阶段

- **§2/3 权威面**先落实发布锚点与核验、P5、失败矩阵。当前历史夹具只证明已有 SQLite 语义。
- **R1 普通 live guard**接专用预约和 worker。预约阶段在同锁构造并证明下一连续 attempt，落盘和 worker 核真实绑定 Job。两端均使用 `{kind:'action',action:'change.prepare',stage_id:'cover'}` 与当前真实 grant/Run/前置。候选生产的 predecessor 与封装的已接受 cover 条件各按阶段核。预览生产结束的 attempt 必须合法终结后，封装才能领取下一次 attempt。
- **可信会话与真正生产**另验。UI 新建或确认在媒体 await 后、写入前重核真实 session，worker 承接持久授权与 Job。真实候选编译、正式发布、工作台读图与选择属于后续接线验证。普通 `task.prepare` 和媒体渲染无需为本裁决启动。

本稿未改生产源码、未运行渲染或签署阶段验收。
