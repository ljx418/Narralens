# NL-014 主协调补充记录

日期：2026-12-10  
性质：只读核对后的协调决定；不构成阶段验收或用户签署。

## 1. AD-E 目标规格的来源

早期对账指出 intake 的 AD-E 标签过于概括，未携带逐行原体验规格原文。主集成工作区当前仍有 `docs/01_PRD.md` 的 AD-E01..AD-E21 完整目标描述（PRD v1.2，第 12 节），因此“没有逐行原文”不能概括为项目文档内不存在原文。

对后续统一矩阵的处理：

- 将 `docs/01_PRD.md` 作为可定位的目标规格来源，按 AD-E ID 逐条关联；intake 中的泛化 scope 仍保留为该行的版本/范围信息。
- 目标规格与实现证据分开记录。引用 PRD 不提高证据状态；缺少实现或用户验证时，仍标记为 partial、pending 或未验证。
- PRD 顶部保留了规格版本与提案/批准边界，交付矩阵不得抹去该状态。若 intake 指向的历史版本与 v1.2 不一致，须列出版本差异，不可静默用新版本覆盖。

证据定位：`docs/01_PRD.md` 第 12 节；AD-E01..AD-E21 位于约第 145–165 行。

## 2. NL-014 集中人验的开门顺序

按用户此前指示，NL-009、NL-010 等阶段的人验集中在 NL-014，不逐阶段打断开发。NL-014 的最终人验入口应在 NL-010..NL-013 的已声明交付范围完成工程复核后开放；若某项仍未完成，不应据此无限期拖延整包，而应在入口页清楚标为未完成/待验，并给出影响与可操作的验收步骤。不得把 `PREPARATION_ONLY`、工程测试通过或早期证据对账称为人验通过。

## 3. 入口和 P1 别名

- intake 未给 6 条原 P1 稳定 ID 时，`P1-01..P1-06` 可作为本矩阵内部稳定别名；必须继续展示原 scope，并注明它们不是原始编号。
- Windows 入口链目前经核对位于 `Narralens-agents/main-integration` 工作树。NL-014 人验材料应提供 Windows 用户可直接打开的绝对路径，并核实相关文件在最终交付工作树实际存在；不要只给 canonical 仓库内失效的相对路径。

## 4. 长片证据

NL-012 对 10–15 分钟/完整研究片的镜头覆盖证据不足项继续单独记为 GAP。现已找到真实 21:43 全长 render（详见 §12），因此最终人验包应以该片为主要审阅对象；全长媒体文件和 Host 回执不能自动关闭 149 行样本限制、clean-shot 覆盖、take 冻结、缺帧和稳定性判据。窗口去重、take 清单冻结、缺帧结论必须由实际产物/测试支撑；不得用候选理论上界替代镜头覆盖证据。

## 5. NL-013 锚点字段命名

NL-013 D-05/D-06 Host 切片的独立窄复核已接受第三轮措辞修正（B0/M0/m0）。当前 `ResolvedAnchor.relocated` 只比较展示包络起止帧，而精确覆盖范围由 `segments` 给出；代码搜索未发现路由或工作台消费该字段，当前只出现在 Host 类型、测试和回执中。

因此在其进入任何公开接口前，MAIN 已冻结字段名为 `envelope_relocated`，避免消费者把包络变化误解为锚点目标精确帧的变化。字段重命名已完成；Worker 回执记录仅改字段名、相应用例/断言及注释，31/31 定点测试与隔离类型检查通过。第四轮独立窄复核已通过（B0/M0/m0），报告见同目录 `NL013_D05_D06_FOURTH_ROUND_REVIEW.md`。这仍不代表 NL-013 全项通过。

## 6. NL-010 封面候选资源错误结算

独立复核接受了候选集版本冲突的类型化事务修复（26/26 窄测试、32/32 跨 Run 谱系测试）。此前“`coverCandidateRefusalCode` 未接入 producer、ENOTDIR 与 ENOSPC 都终态失败”的判断已被当前集成树中的生产接线和补充窄复审取代：`ProjectCoverError` 保留 cause，`CreatedCoverCandidateProcessor.failed()` 分类后仅对 ENOSPC/ENOMEM 走持久重试；ENOTDIR、无 errno 等走终态失败。独立复核已针对最新工作树完成，结论 B0/M0，`project-cover-candidate-retry-policy.test.ts` 与 `project-cover-candidate-binding.test.ts` 共 10/10 通过。复核记录 `NL010_COVER_CANDIDATE_PRODUCER_RE_REVIEW.md` 已落盘。该结论仅关闭封面 producer errno 结算窄项，不代表 NL-010 全项通过。现行代码和初次复核记录见 `NL010_COVER_CANDIDATE_RETRY_FOLLOWUP_REVIEW.md`；第 9 节保留对应哈希证据。

## 7. NL-010 R3 写锁等待后的授权失效

R4 已关闭这一项唯一阻断：事务持锁后的授权复查、POST 前无 await 复查、可归属 claim 撤回与真实第二进程 SQLite 锁等待均有证据。独立复核为 B0/M0/m1，复跑 7/7 定点测试通过；唯一 MINOR 是 Gateway 会话失效与跨进程锁等待尚未合并成单条集成用例，不阻止本票关闭。独审报告见 `NL010_R4_AUTHORIZATION_WINDOW_INDEPENDENT_REVIEW.md`。该结论只覆盖 R4，不代表 NL-010 全项通过。

## 8. 79 秒历史交付保全

canonical 仓库中的历史浏览器取回视频 `docs/execution/nl-010-services-delivery/live-chain/delivery-media/browser-delivery.mp4` 当前仍在盘，大小 **3,020,879 bytes**，SHA-256 `e25fc123cdb965cb135028101a24856c020b7ba12c7d80ab132cd10a8956c354`，与已封存的对账值一致。本轮未复制、重渲染或改动媒体。

Windows 入口与预检记录位于 canonical 仓库 `docs/execution/nl-014-consolidated-acceptance/WINDOWS_ENTRY_PREFLIGHT_20261210.md`，SHA-256 `e21de947eb8ce7151525e80362e514c826749f3b2d2bee56b4d33a6b43ebafe3`。该记录证明当前机器上的文件路径与字节可读；干净启动、真实工作台操作及集中人验仍 NOT_RUN。

## 9. NL-010 封面 producer errno 结算补充复审

第三轮修复报告 `docs/execution/nl-010-services-delivery/PROJECT_COVER_CANDIDATE_RETRY_POLICY_REPAIR_REPORT.md` 的文件 SHA-256 为 `5b85f67f71ef2e7ded016dc62022469c0f14b4be9c0a7b44e1f8d09e7b7c1586`；生产者、重试策略测试、既有绑定测试哈希分别为 `af15cb17d1a461791eadd4bc974f8104f2c17863a1727342f0aead145275ac85`、`65c76f6c59e68e166ab538b81a10bb4ad5ecb9487ee15f7123b20ac7683966a0`、`f79a26d537ef305e68952187fef47d2e0dd182663a773589520a82ae600ab80f`，均与本机实算一致。

MAIN 独立重跑 `project-cover-candidate-retry-policy.test.ts` 为 6/6 PASS，重跑真实候选根 ENOTDIR 的 `project-cover-candidate-binding.test.ts` 为 4/4 PASS；初次复审记录 `NL010_COVER_CANDIDATE_RETRY_FOLLOWUP_REVIEW.md` 的 SHA-256 为 `9c916627c5c3a3a5a6bc0842e1d141fc8b07731ffda0cd13c8797972fc3bc943`。随后另一独立复核者又针对当前生产接线运行上述两文件共 10/10，通过并给出 B0/M0；独立复核证据已落盘到 `NL010_COVER_CANDIDATE_PRODUCER_RE_REVIEW.md`。重试 errno 保守限于 ENOSPC/ENOMEM；注入测试不等于真实满盘环境。正式 Host 仍未启用封面生产、同工程跨 Run 的候选集复用端到端仍 NOT_RUN；NL-010 全项仍待独立汇总复核，不能据此声明阶段 PASS。


## 10. Windows 人验入口的运行语义

当前可双击入口为 `C:\workspace\videoworkline\Narralens-agents\main-integration\Narralens-Personal-V1.cmd`，会调用同工作树的 `tools\windows\Start-Personal-V1.ps1`，再由其启动 `tools\launch-personal-v1.sh`。文件级路径与摘要预检已记录在 canonical 树的 `docs/execution/nl-014-consolidated-acceptance/WINDOWS_ENTRY_PREFLIGHT_20261210.md`；本轮没有实际启动该入口。

`docs/START_HERE.md` 明确标注此入口当前是 **M5 隔离体验**：每次创建临时数据库与示例迁移副本，关闭 Chrome 体验窗口后清理服务及临时工程；本次采用、历史及恢复不会持久化为下一次启动的工作。故集中人验可以检查启动、服务状态、工作台操作与导出路径，但不能把“重启后仍保留项目/版本”作为已实现事实，也不应在这个临时环境内输入需跨会话保留的真实项目内容。干净启动、界面实际操作和人工裁决仍为 **NOT_RUN**。

## 11. NL-011 v2 物化依赖树第四轮状态（2026-12-10）

第四轮修复将准备副本与新候选的 `node_modules` 从共享工作树符号链接改为实际复制，并在副本中保留 pnpm 相对链接；逐链接检查字面目标和 realpath 均须位于隔离根内，出界或断链均拒绝。准备脚本现对已有链接或目录均先替换成物化树，并每次检查 loader 解析位置；复用已有共享链接的回归用例已加入。

新 prep/candidate 根 `f` 已重建。`nl011-v2-candidate-capture.json` 记录 candidate `nl011-v2-candidate-e0dc8b8aaa4171de`、独立 SQLite 摘要一致、依赖树 14,482 个文件/131,331,415 bytes/676 条链接、出界与断链均为 0、loader 解析在副本内。五项闭包变异 JSON 中每项都记录 `refused=true`、`restored=true`、`green_after_restore=true`，包括副本 `node_modules` 被替换为共享工作树链接的 E 负控。最终守卫变异命令 exit=0。fresh candidate f 的独立复审 B0/M0/m1 已落盘；MAIN 随后对精确候选签署冻结，冻结后 PLAN exit=0，冻结摘要与报告哈希见 `docs/execution/nl-011-queue-recovery/NL011_V2_INDEPENDENT_FREEZE_R4.md`。

冻结后的第一次 EXECUTE 在 Host 构造阶段以 `RUNTIME_OWNERSHIP_UNVERIFIED` exit=1，未进入生产者竞争；原因是验收驱动用默认 0755 创建 `runtime/local-assets/storage`，而生产 `runtimeRoot` 正确要求私有 0700 目录。失败日志 `docs/execution/nl-011-queue-recovery/round4-evidence/round4-driver-execute.txt` 保留。candidate/prepared SQLite 主文件摘要仍为原来的 `3221604b…a1402`；进程退出、验收端口无监听。该冻结 candidate 不重试。修复请求已发给 Claude：对验收驱动增加可复现的权限初始化与聚焦回归，重建新 prep/candidate、保持新 capture 未签，再交 MAIN 独立复审；旧 candidate d、f 与 Round E 均保留不覆盖。全过程未触及正式生产根、浏览器、GPU/provider 或 79 秒媒体。

## 12. NL-012 全长可审样本定位（2026-12-10）

本轮只读发现此前状态摘要遗漏了工作区中已有的全长交付：对象 `obj_0af293941e174d1e99fe5faf66787433`，交付包 `pkg_d9ac80b663e8411df82d790a534bcd52`，项目 `project_1c03b5f061d647c0be7a5b1949012184`，snapshot `39020957209a66ac63d25f75344a487cf28f1b3bdb7cd264028e4f2b64ade62f`，source digest `e8cf6cfc19ddab944162ea953e1a3176e1d3f131c83782b00b4ea0d752d34579`，revision 9，发布于 `2026-12-06T10:05:49.153Z`。文件位于 `var/v1-personal/host-deliveries/objects/obj_0af293941e174d1e99fe5faf66787433/media.mp4`，3,020,879 这一摘要只属于 79 秒历史样本；该全长片大小 771,837,269 bytes，MAIN 已复算 SHA-256 `fa31c606171afba68e37b57b0e4d032b57d1e4ba921752f278fdb8dc588ac64c`，与发布回执 media_ref 一致。

对账回执记录该片 1920×1080、30fps、H.264/AAC、39,095 帧、1,303.166667 秒，容器、帧数、时长和全文件解码 QC 均 PASS；MAIN 的 `ffprobe` 也读到对应帧数与时长。本轮未重渲染，也未做主观画面质量签署。交付元数据明确 `editable_project_complete=false`（影片入口文件随交付，权威可编辑源仍是 snapshot），46 个素材/补充项仅获本地非商业审阅许可，商业发布许可未认证。这个视频可以用于 NL-014 全片内容与观看体验人验；它并不证明 NL-012 镜头筛选完整度，也不替代对字幕、旁白、章节、图解、画面贴合度和整片节奏的人工审阅。

## 13. NL-014 人验入口草稿更新

`HUMAN_REVIEW_ENTRY_DRAFT.html` 已将 NL-011 状态从旧候选描述更新为 candidate f 的 R4 独立复审、MAIN 冻结、冻结后 PLAN exit=0，以及 EXECUTE 在私有目录权限检查时 exit=1、竞争未开始的真实结果；增加 R4 复审、冻结记录和失败日志入口。页面仍标记 `PREPARATION ONLY`，不发起最终人验邀请。静态链接核对 17/17 存在（含本地 MP4 路由映射），页面 SHA-256 `9ca75e16e2386384b75f37eeeb3bdf2f8f01aee67d33bf46823274c4886d7c15`。未启动浏览器或占用用户焦点。

## 14. NL-011 v2 隔离根修复与 candidate g（2026-12-10）

第五轮修复限定在验收驱动：原 candidate f 因普通 `mkdirSync` 创建的 `runtime/local-assets/storage` 为 0755，被生产 `runtimeRoot()` 按 0700 私有目录规则拒绝；candidate f 的 EXECUTE exit=1 原件仍保留，失败发生于 Host 构造期，生产者竞争未开始。f 不重试。候选 f 冻结 capture 已归档到 `docs/execution/nl-011-queue-recovery/round4-evidence/round4-candidate-capture-frozen.json`，SHA-256 `468b1fe6d438ef9df3a2e97a82b6c05cd4d378b67b8bf183a069c42cbb6ed094`；其字节与原冻结 capture 相同。

驱动现通过 `nl011-v2-owned-roots.mjs` 创建私有根并显式 chmod/复核，且拒绝根路径本身的符号链接；生产 `src/` 与 `contracts/` 未由本轮修改。新的 candidate g 为 `nl011-v2-candidate-bbe753e86db99cfc`，隔离账本 candidate/prep 两份 SHA 均为 `64264d91360482be576e7cf8d0a4bb3f9b2c2f9ee012a5e308cf6003d6dd5e28`。g 的未冻结 capture 在 `round4-evidence/round5-candidate-capture.json`，SHA-256 `8f9f7c9a0910c28fd6966ea708d45a15668ceabb3f2f49c2ed018c736fef6ff0`；capture 明确 `independently_frozen=false`、`frozen_by=null`。执行闭包 4,622 entries，依赖树 14,482 files / 676 links / 0 escaping，Node v22.22.1；candidate 和 prepared SQLite 摘要一致。

验证结果：闭包变异 A–E 全部拒绝、还原并回绿；guard mutation 34/34 精确打红且恢复；聚焦 4 文件测试 70/70；隔离 tsc exit=0；MAIN 另独立运行 `pnpm exec tsc --noEmit` exit=0。candidate g 的静态 PLAN exit=0，18/19 项通过，唯一失败是尚未由独立复核者冻结 source pin 的执行级拒绝；日志明确 `NL011_ACCEPTANCE_EXECUTE is not set`、没有启动任何工作。该候选当时尚未执行，因此没有四生产者竞争结果，不能关闭 NL-011。Claude 回执 `NL011_V2_HOST_DRIVER_CONTENTION_ROUND5_RECEIPT.md` SHA-256 `033e5cb1c5cfb28e742cb336a95f309137f19d0f517c0a1ffbf9acb35456b8a6`。candidate g 后续已完成独立窄审、MAIN 冻结及一次受控 EXECUTE；实际结果见 §16。

## 15. NL-013 第四轮复核报告的回执哈希漂移

第四轮复核报告原引用的实施回执 SHA `69436af6…` 后，MAIN 补入 NL-013 第三/第四轮复核结论及 NL-011 §11，故当前回执 SHA 变为 `c6ee7997631c6935c30c73e5e86f90c0fa18f10fc0644a1cf6cf7e599af30e0f`；canonical 与 main-integration 副本相同且 `cmp` exit=0。独立复核者复核了此次漂移：变更也包含 NL-013 状态说明，因此不能称为“仅非 NL-013 内容”；但第四轮复核所依据的模块、定点测试及 fixture SHA 仍分别为 `35c393…`、`70feed…`、`303e0f…`，字段名、比较算法、`segments` 和摘要行为未变，原 B0/M0/m0 窄复核仍适用。hash-drift 附录写入 `NL013_D05_D06_FOURTH_ROUND_REVIEW.md`，当前报告 SHA-256 `c3364405df38e53f058a8aca21ad29c3403f01a5781492ad94f464fbbe7e1999`。此结论不扩展为 NL-013 全项 PASS。

## 16. NL-011 candidate g 受控 EXECUTE 结果与下一轮诊断（2026-12-10）

Candidate g 已由未参与实现的复核者完成窄审（B0/M0/m1），报告 `NL011_V2_CANDIDATE_G_CLOSURE_REVIEW.md` SHA-256 `94e57b7144fcb15439f7d34ef29db172328aba1b7fa21c5f869b7b16e2742a9c`；MAIN 以该报告和输入哈希冻结 g，冻结 capture SHA-256 `889b1b4fa65b4319bbf855e27d6fe153506eda45ee6641f537372a05e84d0980`，冻结后 PLAN exit=0。MAIN 随后对 g 只执行一次受控 `NL011_ACCEPTANCE_EXECUTE=1`。EXECUTE exit=1，原始日志 `round4-evidence/round5-driver-execute.txt` SHA-256 `6c0c57f1811898d518ded6a503ad1ed192af4e7fdf7c4a4fe181f896610fa74d` 保留；g 不得重试。

该次运行已启动 Host 并接受创建 intake；创建阶段 settled 后，内容决策请求以 HTTP 400 `INVALID_REQUEST` 被拒绝。MAIN 按冻结合同检查后定位到驱动构造的 `nl011-v2-host-content-${intakeId}-${Date.now()}` 幂等键超长：Meta schema 上限 64 字符，而该组成在实际 intake ID 下为 79 字符。只读检查执行后 prep DB 又确认 materialize job 进入 `failed`，实际 `terminal_reason` 为单 segment flattened composite 不满足 Native plan（至少两个 segments）的约束，materialization 为 `stale`、无 proxy/lineage，`blocking_json=["INTERNAL_ERROR"]`；其 `lease_owner=worker-253968` 与到期时间仍留在终态行。并发竞争未形成有效验收结论，不能关闭 NL-011。执行后 prep 数据库 SHA-256 为 `3cd784c0f99600f1da2fed815f583e10820d7ab10f4b62b137c4f4838c18d855`，原 candidate 数据库仍为 `64264d91360482be576e7cf8d0a4bb3f9b2c2f9ee012a5e308cf6003d6dd5e28`。冻结文件、两份数据库及失败日志均保留。

已向 Claude 派发后续修复：新增超长幂等键回归、修复驱动键构造，并查明 lease 未收敛的原因；仅在全新身份 candidate h 上执行聚焦测试、变异、类型检查和未冻结 PLAN，提交证据供 MAIN 与独立复核。候选 g 的 lease/数据库不作手工清理或重放。当前 Orca 指定 check 返回 `No messages`；按事件驱动约定等待 worker 回执，不轮询空转。NL-011 仍未 PASS。

## 17. NL-014 草稿对齐 candidate g 最新事实（2026-12-10）

将 `HUMAN_REVIEW_ENTRY_DRAFT.html` 中过时的 candidate f 失败说明替换为 candidate g 受控 EXECUTE 的真实 400/幂等键超长结果，并将 candidate h 标注为修复中。更新后的页面继续显示“尚未到最终人验入口”；链接到 candidate g 独审、R5 冻结记录、冻结 capture 和失败日志。HTML 静态链接核对 17/17 存在，未打开浏览器；页面 SHA-256 `cbf70c50fd2ea1a587dff933a470598c8c118ddcabb7e0d9f35476d750d7269a`。该草稿不构成阶段验收或人验邀请。


## 18. Candidate g prep DB 的终态 lease 只读对账（2026-12-10）

对 candidate g 执行后 prep DB `/tmp/nl011-v2prep.2026-12-10g/runtime/host.sqlite` 以 read-only connection 查询 job 与 materialization：job `job_e1ef9a585762409b9225c7c915197e45` 为 `kind=materialize,state=failed,attempt=1`，`lease_owner=worker-253968`，`lease_expires_at=1796870211782`；terminal reason 为 `A native plan needs one clip per segment and at least two segments; a single clip is a flattened composite`。对应 materialization `mat_be6a04c8e2f941ae8edbb139b5916752` 为 stale，`proxy_json`、`lineage_json` 均 null，blocking reason 为 `INTERNAL_ERROR`。此状态与生产代码相符：`MaterializeService` 在 catch 中先 transition 到 failed/attention，而 finally 的 `releaseLease()` 仅更新 `state=running` 的行；RevisionStore 的 `setJobState()` 不清 lease 字段，因此终态行保留 owner/expiry。该查询只读，未修改 g 或 prep DB；prep DB SHA-256 为 `3cd784c0f99600f1da2fed815f583e10820d7ab10f4b62b137c4f4838c18d855`。这确认需在下一新 candidate 上修复终态 lease 清理，并验证取消、过期/重领、失败和成功分支不发生错误重排。

## 19. NL-011 独立复核与变化中快照（2026-12-10）

独立窄复核返回 B0/M1/m2。复核快照发现 malformed-binding 负控可被无关失败误判通过，且正控没有逐 clip 字段映射断言；详细哈希及收口条件见 `../nl-011-queue-recovery/MAIN_INDEPENDENT_REVIEW_20261210.md`。复核期间 driver 发生多次变化，因此审查结论只适用于报告所列快照。

MAIN 随后只读检查发现当前工作树的 verdict 已新增 `UNSUPPORTED_EDIT` 与一对一拒绝文本判定，host-verdict 测试新增无关失败负例。此变化尚无独立复审，不关闭 MAJOR；错误文本中的段数仍需与实际 proposal 段数核对。正控目前仍仅断言 plan clip 数、总帧数和 hash 长度，逐 clip 字段/顺序断言未见。requirement→asset 语义匹配仍是明确的未覆盖范围，不作为当前生产缺陷或通过项。

Orca 当前可见的 NL-011 Claude 工单仍为 working，最近回执报告候选捕获 exit 1、缺少 round5 capture 文件；MAIN 尚未取得该失败的完整诊断或新的可冻结候选。Candidate g 的失败捕获继续保留；当前无可确认的 h candidate 捕获，NL-011 不得宣称 PASS。MAIN 尝试用 Orca body-file 派发独审意见，但 Orca 因 `/tmp` 路径在其执行侧不可读返回 ENOENT，未产生消息 ID；按 CLI 失败处理规则未重试，也未改用 terminal send。独立复核报告留档后等待实现工单通过 Orca 回执闭环。

## 20. Candidate h / round6 捕获状态与并行变异风险（2026-12-10）

后续只读核对发现新 prep root `/tmp/nl011-v2prep.2026-12-10h` 和候选 `nl011-v2-candidate-f725b459b129f9b4`。capture 与 unsigned capture 的 SHA-256 均为 `897a7e2e46fb4035d232890fdab972d958313bd634998a78e32464cfa63c88f4`；元数据明确 `independently_frozen=false`。当前只有未冻结 PLAN/CAPTURE，不是执行证据，`NL011_ACCEPTANCE_EXECUTE` 未设置，尚不能冻结或执行。

round6 窄测试日志报告 8 个文件 / 96 项通过，日志 SHA-256 `f01df5a33bb29f688da1be6c5529e07d4b2a00261d0f0a20a95866548e8e9b9b`。MAIN 曾因观察时变异进程仍运行而怀疑该测试套件与 mutation harness 重叠；随后收到的回执列出明确顺序：窄测试为命令 #1、两个类型检查为 #2/#3、41 项 mutation 为 #4。测试日志 mtime 为 11:25:58，mutation 日志最终 mtime 为 11:30:16；“测试文件已存在时 mutation 进程仍活跃”本身不足以证明它们重叠，故撤回前述重叠判断。mutation 当前已结束；JSON 有 41 条，全部 `exit_code=1`、`restored=true`，没有缺失的预期变红用例。为获得 MAIN 自己的稳定快照验证，仍将串行重跑同一 8 个窄测试与两个类型检查。

`typecheck-driver.log`、`typecheck-root.log` 当前为空，回执表声称两个命令 exit=0；MAIN 将在当前 mutation 已结束后重新执行并记录实际退出码。candidate h 仍须经过 MAIN 固定证据快照与未参与者独立复审。正向 plan clip 目前仍缺逐项 segment/asset/hash/源与时间线帧范围/顺序比对；负控消息只要求匹配任意数字，没有把数字和实际 proposal 段数绑定。故 h 不能冻结或 EXECUTE，NL-011 保持开放。

## 21. round6 复审意见与 round7 修正票（2026-12-10）

MAIN 固定复读当前代码后确认两个剩余缺口：`judgeMalformedBinding` 对一对一错误文本只匹配任意 `\d+`，没有与实际 proposal 段数相等的关系；生产 Binder + NativePlanBuilder 正控没有逐 clip 校验 `segment_id`、`asset_id`、`asset_sha256`、源帧范围、时间线范围和顺序。requirement→asset 语义匹配仍明确列为本 seam 的未验收范围。

已通过 Orca 成功续派为独立 follow-up task `task_639e8c4f288c` / `ctx_3375eb58d0c3`，沿用 run `run_9f86002cd169`，Claude terminal `term_2d09da56f4114c5491473902b6822bd5`（delivery=reopened, state=ready）。任务 brief：`docs/execution/nl-011-queue-recovery/MAIN_FOLLOWUP_ROUND7_BRIEF.md`。要求加入精确段数判定与错配负例、逐 clip 正控和变异；测试/类型检查与变异串行执行；以全新 h2 根重建未签名 capture、只做 PLAN，不执行、不冻结；交回 MAIN 与未参与者复核。

Round6 的 worker 收尾回执 `NL011_V2_HOST_DRIVER_CONTENTION_ROUND6_RECEIPT.md` 已收到，但不等同于 NL-011 PASS。round6 h (`nl011-v2-candidate-f725b459b129f9b4`) 仍未独立冻结、未执行；g 和旧失败证据保持原样。MAIN 将在 round7 稳定快照返回后验证测试与哈希并进行独立复审。

## 22. NL-014 草稿披露更新（round6/7 与 NL-012 C1 复核边界）

根据当前 `NL011_V2_CANDIDATE_CLOSURE_RE_REVIEW.md` / round6 回执及 `NL012_C1_INDEPENDENT_REVIEW.md`，更新 `HUMAN_REVIEW_ENTRY_DRAFT.html`：

- NL-011 区分 candidate g 的已执行失败、round6 candidate h 的未冻结 PLAN/CAPTURE，以及 round7 正在准备的全新 h2；明确 h2 目前没有独立复审、冻结或 EXECUTE 结论。
- 将 round6 独立复审 B0/M1/m2 的两个收口条件逐项披露：负控必须将预期 proposal 段数精确绑定到实际段数；正控必须逐 clip 核对 segment、asset、digest、源/时间线帧范围和顺序。requirement→asset 语义仍未验证。
- NL-012 明示 C1 独审的 MAJOR：限额器外那次运行不作为门禁/素材池/镜头数证据，仅受管 run 3 可计证；两窗仍为 PENDING_RULING，Agent burn-in 不等于人工筛查。
- 最终人验前事项按 h2→独审→MAIN 冻结→冻结后 PLAN→一次受控竞争的顺序更新；candidate g 不重跑。页面仍是准备草稿，没有打开浏览器或邀请用户验收。

验收材料 HTML SHA-256：`f71b61617e7bb6354247181ec5db8e4a0565a17c60cb0b064c139d5f55b951c9`。Python 3 标准库 HTML parser 检查报告 `doctype=true`、21 个链接、21/21 相对链接存在；另新增 round6 独立复核、round6 worker 回执、round7 修复 brief，以及 canonical NL-012 长片回执的证据入口。Windows file URI 与媒体不因此被宣称已在浏览器运行验证。

## 23. 本轮媒体保全复算

在 `Narralens-agents/main-integration` 当前工作树重新复算既有媒体：79 秒历史交付 `../../Narralens/docs/execution/nl-010-services-delivery/live-chain/delivery-media/browser-delivery.mp4` SHA-256 仍为 `e25fc123cdb965cb135028101a24856c020b7ba12c7d80ab132cd10a8956c354`；21:43 长片对象 SHA-256 仍为 `fa31c606171afba68e37b57b0e4d032b57d1e4ba921752f278fdb8dc588ac64c`。仅计算摘要与文件存在性，没有复制、修改或重渲染媒体。当前入口草稿、NL-012 C1 独审、NL-011 round6 独审/回执和 round7 brief 均在工作树存在。


## 24. 集中审阅的功能债与质量债披露

在人验草稿新增“集中审阅时需看见的功能债与质量债”表，按当前可复核证据列出 NL-010 封面生产/跨 Run 复用、NL-011 段落素材绑定与候选执行、NL-012 全片 clean-shot 覆盖/C1 受管边界、NL-013 Host 窄切片与尚未实现的用户管理面、NL-014 临时 Windows 体验与持久性，以及内容质量/交付许可限制。表中明确全片技术 QC 不等于内容质量通过、交付包不可编辑完整/素材非商业许可。新增 canonical NL-012 装配回执链接。未将任何缺口宣称关闭，也未将质量债当作 NL-014 的自动阻断；由集中人验逐项裁决是否后置。新页面相对链接仍为 21/21 存在。

## 25. Windows M5 体验入口纠错（本节 supersedes §10 的入口描述）

逐字核对 `docs/START_HERE.md`、`Narralens.cmd`、`tools/windows/Start-Narralens.ps1`、`tools/launch-experience.sh`、`tools/m5-human-experience.ts`、`tests/m5/headless/environment.ts` 与 `docs/evidence/WAVE3/M5/human-acceptance-runbook.md` 后，确认 NL-014 的 **M5 临时可见体验入口**是仓库根目录 `Narralens.cmd`：它经 `Start-Narralens.ps1` 进入 `launch-experience.sh`，再运行 `experience:m5`。`tools/m5-human-experience.ts` 在 Chrome app 退出后于 `finally` 收尾环境与隔离 profile；`HeadlessEnvironment.close()` 关闭 Host 并删除临时根。可见启动会抢焦点，runbook 要求负责人在场并选择启动；本轮未启动。

此前 §10 把 `Narralens-Personal-V1.cmd` 描述为同一临时 M5 入口，属于入口混淆。canonical `WINDOWS_ENTRY_PREFLIGHT_20261210.md` 的 Get-FileHash 实际覆盖的是 Personal-V1 CMD/PowerShell/launcher，**不能证明 `Narralens.cmd` 的 Windows 侧路径/摘要或运行成功**。工作树中的根入口当前存在，SHA-256 `df071eea8d3c5a349797301abecc13a8d5fe1791a0e089db78472ecf1553cbc4`；Personal-V1 CMD SHA-256 为 `fec727e17409f2a27e0113f682ddd28d8a2c0013f400e6a46ee714ad9fc3ea9f`。草稿已改为指向正确入口，明确此前 Windows 预检不适用，并链接 M5 人工体验 runbook。HTML SHA-256 `c2323ff21916e8b73529b7814dc43d7a0d85dfedd7c0331c54715750239eb3fe`；Python 3 HTMLParser 报告 doctype 正确、22 个链接、22/22 相对链接存在。Windows 侧真实交互仍 NOT_RUN。

## 26. 人验入口集中裁决清单

在人验草稿增加“NL-014 集中裁决清单（当前不要求答复）”，涵盖版本差异 P0-05/P0-10/NFR-06、AD-E04/12/13、AD-E17 原文与旧绑定冲突、AD-E19/21 自报证据、AD-E16 全片覆盖/人工审阅，以及 AD-E01/09 的 M5 临时入口与持久性边界。每项呈现证据基线和最终可选裁决；明确仅在 NL-014 证据固定后集中处理，不要求用户现在中途答复，也不把范围裁决混成工程 PASS。HTML 当前 SHA-256 `ce9ecd5fcc31c18936a12dfa9202ce2aca20603934f7bafdef11ecfd0fd31c8e`；HTMLParser 检查 doctype 正确、22 个链接且相对链接全部存在。

## 27. NL-011 h2 capture/PLAN 实际已产出，草稿状态修正

NL-014 独立只读审查发现入口草稿仍写“当前没有 h2 结果”，与实际 round7 原始证据不符。MAIN 已复读：

- `round7-evidence/candidate-capture.txt`：candidate `nl011-v2-candidate-92a7454f0bd937c3`，capture `independently_frozen=false`；
- `round7-evidence/driver-plan.txt`：PLAN 有一条拒绝，拒因 source pin 未经独立验收冻结；日志明确 `NL011_ACCEPTANCE_EXECUTE is not set`、nothing was started；
- `round7-evidence/narrow-lane-tests.log`：8 个测试文件、101/101 通过；
- `round7-evidence/h2-candidate-readback.txt`：候选 DB 有成功的 proposal comparison，materialization 行为 0。该测试 fixture 不等于实际四生产者竞争。

已修订人验页 banner、NL-011 表格及证据入口，明确 h2 已有 capture/PLAN 和测试结果、未冻结/未执行，仍待独立复核与 MAIN 冻结。candidate g、round6 h 保持不变。不把 h2 的 PLAN 计为通过门，也不宣称 NL-011 PASS。相关证据 SHA-256：capture `5763f4e2521a7cf7797428c2819382930378d63dc352da7cc7d0b2fc055836dd`；PLAN `192dab159b050826af72c4ad139dcedd1af869a84e75f9fee488268d663cad5d`；测试日志 `96d9e623928db02ea25a2b9e7dd717e445bcb8d4407d680ebf070463e5be8690`。HTMLParser 检查 doctype 正确、25 个链接、25/25 相对链接存在。入口独立复核仍在进行；h2 source/driver 正式 round7 receipt、worker_done 与未参与实现者固定快照复核尚未收到/签署。

## 28. 人验入口独立审查与测试计数澄清

未参与实现的人验入口审查者 `nl014_entry_independent_audit` 对当时固定页面 `HUMAN_REVIEW_ENTRY_DRAFT.html`（SHA-256 `c453ae71ff28744c6f745a9c8f6322a562abc36d638daed3383d8872981ccb34`）及本记录（SHA-256 `36ed6b44efb41c75f82195cc743326f838773470bfa847527d5d669e44a31fac`）完成窄范围只读审查：B0/M0/m1。审查覆盖阶段边界披露、M5 入口与临时环境说明、页面引用及摘要；确认没有把准备草稿或工程结果称作人工验收通过。

唯一 MINOR 是“96 个聚焦测试”未明确属于哪一轮，可能与 h2 的 101 个测试混淆。已在页面修正为：round6 h 的 96 个聚焦测试、round7 h2 的 101 个定点测试以及任一候选 PLAN，均不能替代受控竞争成功。更新后 HTML SHA-256 为 `730a3c618635c3606a879cb6d9819b821fcccfb882823a5de82948b50951ecab`；Python 标准库 HTMLParser 检查 `doctype=True`、26 个 href/src、所有相对引用存在（0 missing）。上述独立审查只覆盖人验入口材料，不代表 NL-011 功能 PASS、NL-014 最终人验完成或 Windows 浏览器实机已验证。round7 h2 仍须固定快照独立复核、MAIN 冻结、冻结后 PLAN 与一次受控竞争。

## 29. NL-011 round7 h2 独立复核 HOLD 与 round8 修复

未参与 h2 实现的独立复核通过 Orca 回执 `msg_533e5fa42167` 给出 **HOLD（B0/M2/m1）**。本节是 MAIN 对回执的协调记录，不是审查者署名报告。复核确认 h2 的 101/101 窄测试、capture 与未冻结 PLAN 证据真实存在；h2 未冻结且未执行。

发现的阻断项：

1. **M1 — 缺失观察会被误判为“未变化”。** `readProjectLedgerFacts` 将缺失 `project_state` 映射为 `null`，计数查询异常映射为 `-1`；`sameProject` 允许两侧缺失值相等，从而可能在无法读取事实时错误证明项目未变化。错误读取路径也必须 fail closed。
2. **M2 — mutation runner 的打红归因不可靠。** `nl011-v2-guards-mutations.py` 通过测试名是否出现在 Vitest 输出中判定失败；通过的测试名同样会出现在输出。`any-count-passes-as-the-binding-refusal` 仍断言单一 binding 数量，因此 wrong-binding-count 变异应保持绿，不能标为预期 red。修复需解析结构化失败用例并精确比较 expected/observed。
3. **m1 — 串行运行隔离证据不足。** 当前叙述表明测试串行，但没有每个用例的起止时间或独占写锁证明不存在并发写入。补证应记录执行区间及测试前后摘要；无法证明时须明确标为限制。

尚未验证的覆盖边界：真实 Host runtime 对每个 clip 的 asset/digest 映射；`asset_requirement_ids` 与素材语义的匹配。依赖闭包不能证明 vendor/migrated asset 或 Node binary 的实际字节完整性。不得把这些未验证项描述为已覆盖。

MAIN 已将 NL-014 人验入口草稿更新为上述状态。round8 修复任务派发在准确的 Orca 主集成工作树：worker task `task_a55be0aa0dca`，dispatch context `ctx_80b6af0195e9`，terminal `term_fd500e9aaa0aec0d714ea8a6c05ce68a`。范围为修复 M1/M2、补测试/变异并生成新的 h3；测试串行、保存真实 capture 与 PLAN 证据；不冻结、不执行；保留 h2、旧 evidence 与所有失败捕获。修复后的 h3 必须重新由未参与实现者独立审查，再由 MAIN 决定是否冻结。

本节不为 h2 追加 PASS 声明，也不更改用户已批准的集中人验时点。

## 30. NL-011 round8 h3 证据复核与候选冻结前状态（2026-12-10）

Round8 worker 已完成。MAIN 核对 `round8-evidence/SHA256SUMS.txt`，27 项证据均通过；manifest SHA-256 `c3a6f1925b5d9a165e15248174725061148631205df4e27bf78b5e33b496a258`。聚焦测试为 9 文件/123 项，61 项变异结果全部精确归因、拒绝并还原；驱动和根 TypeScript 检查 exit 0。h3 候选 `nl011-v2-candidate-d4f4308c0085ba2f` 的 capture SHA-256 `96e9c747f9aa2b58614f78ab0a61df78ac148ba586b32630d08bae4b6a3a4cf0`；候选与 prep SQLite 摘要一致，读回 SHA-256 `20d858b2c0f4110850c3a19263bb6918adff172eba612107336cc1f8e8e0059f`。原失败读回日志保留；修复 helper 后候选与 prep 分开只读回读均 exit 0。

h3 capture 仍为 `independently_frozen=false`、`frozen_by=null`。PLAN 18/19，唯一拒绝是 source pin 尚未由独立复审冻结，日志明确 `NL011_ACCEPTANCE_EXECUTE` 未设置且没有启动任何工作。Round8 的未参与证据复核确认“PLAN is green again”只需按变异恢复状态澄清；MAIN 已留独立说明 `docs/execution/nl-011-queue-recovery/MAIN_INDEPENDENT_EVIDENCE_REVIEW.md`，原捕获日志未改。

随后未参与实现者完成候选源码/闭包窄审，回执结论为 BLOCKER=0 / MAJOR=0 / MINOR=2，证据足以让 MAIN 考虑**冻结该候选 source pin**，但不授权执行，也不代表 NL-011 PASS。已请求复审者将结论落盘为 `NL011_H3_SOURCE_PIN_INDEPENDENT_REVIEW.md`；待文件与哈希核对后，MAIN 再决定是否冻结。两个限制继续公开：真实 Host 的逐 clip asset/digest 映射及 `asset_requirement_ids` 语义仍未被真实 Host 验证；共享工作树变异独占性证据有界。受控四 producer 竞争尚未运行，故 NL-011 未通过。

## 31. NL-011 h3 冻结后单次执行失败与 round9 委派（2026-12-10）

复核报告落盘且摘要匹配后，MAIN 冻结的仅是 h3 source pin。冻结记录 `docs/execution/nl-011-queue-recovery/round8-freeze/NL011_H3_MAIN_FREEZE.md`；冻结 capture SHA `66f09f550532a1093030303af1fed2c4fa30aafaffd26b3520b84eb0c43a7d43`，冻结 acceptance inputs SHA `89c95c6a631f283d39418643dadb4f89b6f4ec60d2f8a10fda39eccfbaf62784`；冻结后 PLAN 19/19、exit=0，日志 SHA `da1f12ad778027dbf6010fa0cd9a8d5020b46ed2a23a0fea68e0907edb8ba1c1`。

MAIN 对 h3 仅执行一次有界隔离验收，driver exit=1，原日志 `round8-freeze/controlled-execute.log` SHA `bdc18b0beae60d95bf8db4aa4cd07f40e4dc04728e9735d7272ecc985b64e7f7`。真实四路竞争没有建立：`created_task` 缺少脚本/分镜事实，`input_refs=0`、项目仅有 brief；因此没有 task-owned job，Host preview 也没有由 SOURCE_ONLY 触发并入队。materialize 路径有成功结果，但不能据此算竞争通过。进程正常关闭，39419 端口无监听。h3 prep DB 执行后 SHA `4ccf450c1cc4eb6cd8299c2d00e266706d616dd5d3bc5338f177653f0706fcce`；候选 DB 未运行、仍为原 SHA `20d858b2c0f4110850c3a19263bb6918adff172eba612107336cc1f8e8e0059f`。执行后只读 ledger readback 已保存。h3 不重跑，NL-011 仍未通过。

按这一具体前置条件缺口，已通过既有 Run 派发 ClaudeCode Round 9 task `task_4649324036ad` / dispatch `ctx_218ae75d5985`，Orca terminal `term_13a4437c-eb9a-41cb-aac8-7e7936ce30bb`。Brief `docs/execution/nl-011-queue-recovery/ROUND9_IMPLEMENTATION_BRIEF.md` 限定真实路由组装最小 script/storyboard 输入、真实 task/preview 作业及完整四路角色归属；要求新 h4、聚焦测试/变异/typecheck/unsigned PLAN，不冻结、不执行。原 h3 和所有失败证据保留；收到 worker 回执后 MAIN 先做独立审查，再决定 h4 冻结与单次受控执行。该任务不因失败状态而自签 PASS。

## 32. NL-010 封面生产与跨 Run 复用只读差距审计（2026-12-10）

未参与实现的只读审计者核对了 NL-010 两项未闭合差距；未改代码、未运行测试或 Host、未触碰 79 秒/21:43 视频。审计结果只针对该两项，不代表 NL-010 总体状态：**正式 Host 封面候选生产仍关闭，跨 Run 候选复用仍未实现/未验证**。

1. **Host 封面生产不可达。** `start-runtime.ts` 启动 `CreationApplication` 时未提供 cover write/read roots 或 issuing/production switches，因此默认 `write_root=null`；`personal-research-film` 的固定工作流还明确拒绝 cover stage。`project-cover-candidate-producer.ts` 与受控发布路径虽已存在，但不能据此说默认产品入口可生产封面。读取快照 SHA-256：`start-runtime.ts` `4f3cf97bc13dd5b10ba4a69e51e0388f587ac80143bdfbc6471827938a9d1c09`；`creation-application.ts` `93773d954c3669d95f8b6e95ac386d376a55ee94de82bd3c8ca30422702dc16a`；`project-cover-runtime.ts` `bef8515fdd01c40dd110f05bffcb9eb0fe4ec810c3fda9bd66dcecb111ec50b0`；`fixed-workflow-service.ts`（审计时工作树快照，非提交冻结）含模板拒绝分支。
2. **跨 Run 候选复用合同尚未成立。** 当前 candidate-set 发布层只对同 key、同 body、同 `input_digest` 回放；不同 `input_digest` 返回 typed `REVISION_CONFLICT`。现有测试覆盖 SQLite 发布层拒绝，不是两个真实 Run 的 producer→read/reuse E2E。证据快照 SHA-256：`project-cover-package-publication.ts` `a322670290c2f5947554744ab4225be3fcfc971f25fb6c4e2afa3a4c7a2ee916`；`project-cover-candidate-set-version.test.ts` `72bd40414764a2366e9b57c4f8e949703b0c107845710034dfc67434814d54d6`。

后续若进入实现，分别建 Host 默认关闭且私有 roots 显式启用的接线票、以及先裁定“input_digest 表示候选字节身份还是生产谱系”再实现复用的合同票。不能把另一 Run 的 review decision/approval 继承给当前 Run；复用候选字节必须保留各 Run 独立 lineage、review package 与 decision。当前不阻塞 NL-011 Round 9，但会作为 NL-010 总结与 NL-014 集中裁决中的明确功能债保留。

同步修订人验入口草稿：当前 NL-011 banner 反映 h3 受控失败及 Round 9 状态；NL-010 表格补充 profile 不可达、不同 input_digest 冲突的真实行为。页面仍是草稿，未打开 Windows 浏览器或邀请人验。定点 HTMLParser 核验：doctype=True、32 个相对链接/媒体引用，missing=0；HTML SHA-256 `95d3d3b045e9f90a6936556d65714fd323911ff7e5e746042e90b8f18d4582e3`。本协调记录为工作树文档，不构成冻结证据。

详细只读审计已另存至 `docs/execution/nl-014-consolidated-acceptance/NL010_COVER_REMAINING_GAPS_READ_ONLY_AUDIT.md`，SHA-256 `d5ad4164afbadd21f02f079a8f2e3cd5e0f54a573b56dcfcebafe69c678ef738`。其中列明两项代码边界、推荐后续合同和定点验收，且明确工作树快照并非提交冻结。以上文件未 stage/commit。

## 33. NL-013 反馈闭环只读差距审计（2026-12-10）

未参与实现者完成 NL-013 只读审计，未改代码、未跑测试/Host/UI/renderer、未触碰视频。结论：D-05/D-06 `chapter-index.ts` 纯 helper 经第四轮窄复核 31/31，但生产 `src/` 无 caller；公共反馈合同/HTTP/MCP、owner 守卫与持久化、工作台创建/读取/解决、工程重开后的锚点解析均未实现；`created-preview-worker.ts` 仍生产 `chapter_id=null`。故 NL-013 功能闭环仍有主要开发缺口，不能用 31/31 宣称阶段完成。详细代码入口、工作树摘要、NL013-D05/D06 实施票和真实 Host 验收场景见 `NL013_FEEDBACK_FLOW_REMAINING_GAPS_READ_ONLY_AUDIT.md`，SHA-256 `d8801eb4bb61b5456b3fc545664a5d180cd1f273bdd318022b3279ccd3c4f909`。

集中人验草稿已修正 NL-013 表格并链接审计报告。HTMLParser 检查 doctype=True、34 个相对链接/媒体引用、missing=0；新 SHA-256 `7533258a79f842dff0a6fcf7a84ab55b30f1265afa00eafa3bc8ea5b3c973f51`。本轮材料均留在未提交工作树，不视为最终 NL-014 文档冻结。

## 34. NL-013 D-05/D-06 MAIN 合同基线起草（待独立合同复核）

基于 NL013 receipt 的明确边界与只读差距审计，MAIN 起草反馈闭环合同 `docs/execution/nl-013-style-and-finishing/NL013_D05_D06_MAIN_CONTRACT_BASELINE.md`，SHA-256 `c6b39d39a271fd2eef59873262892915f38b4d7b96475fd297ecd0834279f575`。它规定四个 additive read/create/resolve routes；Host 只以 committed snapshot 建章节/锚点；评论事实与 resolve fact append-only、同一 SQLite 的独立 `nl013_feedback_*` schema namespace、现有 MCP 仅有 read 权限；UI explicit resolve；反馈不授予修改/采用权；重开重解析、权限/冲突与真实 Host/UI 验收矩阵。独立合同审查已派发，仅审核现有 contract/schema/migration/权限接缝，未改文件。合同状态仍是 `未冻结/未实施`；审阅通过后再给 ClaudeCode 定点实现，Round 9 未回执前不在共享文件上并行写码。

## 35. NL-013 D-05/D-06 合同独审修订与冻结

第一轮未参与合同复核者对上述合同报告 BLOCKER=0 / MAJOR=3：FeedbackRead 与 FeedbackItem wire shape 冲突；chapter-index refusal DTO/reason 未冻结；feedback.create 的 current-snapshot 校验与 SQLite 写入没有共同线性化点。另指出 schema receipt ancestry 需要精确定义。MAIN 已按意见修订合同，不改 Host/路由/UI 实现：统一 `FeedbackItem` / `FeedbackReadItem` 和 mutation/read response envelope；固定 ChapterIndex ready/refused 联合 DTO 与 helper 闭集；要求 create 的 `BEGIN IMMEDIATE` 事务重读 current pointer/revision，竞态旧请求零写拒绝；固定 base / personal / research receipt 祖先形态。随后对照 helper 源码，拒绝原因精确修订为 `source_missing | duplicate_id | ambiguous_membership | frame_conflict | version_incompatible | invalid_facts`。

另补 D-05 producer scope 合同：Host-only 持久化 `ReviewScope` 明确区分 chapter/project scope；章节 `chapter_id` 来自同一 committed chapter declaration 的 `chapter_key`，项目级 null 只能由 Host producer fact 证明；缺 scope 或章节多义在写 package/gate 前拒绝。反馈竞态和 D-05 package/gate 的端到端验收也已列入合同。

第二轮独立复核确认上述问题和 D-05 scope 均闭合，但发现 `FeedbackReadItem.current_projection.anchor_resolution` 直接引用 Host 内部 `AnchorResolution`，未冻结 public field mapping、stale reason wire schema，且 `anchor_id` 可能泄露。MAIN 增加 `AnchorResolutionWire` resolved/stale 判别联合：内部 id 映射为 `feedback_id`、stale reason 固定为 helper 闭集、不返回自由文本 `detail`，并要求 JSON Schema 字段闭合。第三轮只读复核已请求。

第三轮独立复核确认合同 BLOCKER=0 / MAJOR=0 / MINOR=0，所有前置问题均闭合。合同内容复核时 SHA-256：`c20093092d2fdaa1742c08d0c3e5056c18c54ceb1d0c0247e4a9ce72c1d12ed1`。随后只更新首行审查状态；独立复核者确认当前冻结文件 SHA-256 `b1aa95bd25f6be107351caf430e1ad25f34ac541861bbfb81403d86b111409ca` 与该状态行变更一致。实施边界与门槛已落入 `NL013_D05_D06_IMPLEMENTATION_BRIEF.md`（SHA-256 `6fa6d3a4ec12008f8def04cdfe74cc64f7e6234eff9df3f769bc51616d90f6e9`）。合同状态为 `CONTRACT FROZEN / 未实施`；实施票待 NL-011 Round 9 收口，以避免共享 Host route/registry 接缝冲突。此工作不改变 NL-014 集中人验状态。

## 36. NL-010 跨 Run 封面复用身份语义提案（待独立技术复核）

此前只读审计确认候选 set 内容地址身份已包含 project/source/frame/PNG/rights 等 facts；候选集 artifact row 还保存首发 producer `input_digest`，当前发布层因此拒绝同 body、不同 Run lineage 的复用。MAIN 起草 `docs/execution/nl-010-services-delivery/NL010_CROSS_RUN_COVER_REUSE_CONTRACT_DRAFT.md`，SHA-256 `0ee034f746e2417141b70b59582759e83adf7b4238942ae5744efc88a0d97e8b`。提案把 exact content object 与 run-local producer/review/decision 分开：第一行保留 origin lineage、后续 Run 只能引用并验证相同 immutable body；每个 Run 仍有自己 task/output/package/decision/adoption；任何 approval 不继承；生产者须先验证源字节、候选字节、rights 与 Host private path 才可复用。提案建议先核对已有 task output 是否足以记录后续 Run 的 use lineage，若不足只在同一 SQLite 做最小 additive record。

这仍是未冻结提案，未改代码、未跑重型任务；已委派原 NL-010 未参与审计者只读核对 identity、授权、并发和 reopen 语义。封面 Host root/profile 接线仍是独立功能票；NL-010 未总体通过。NL-011 Round 9 仍无新回执，本提案不触碰其文件。

## 37. NL-010 封面 Host/profile 可达性实现票提案（待独立复核）

重新对照现行版本合同后，封面 Host 可达缺口比“缺一个 root”更深：`personal-research-film` v1 的固定 plan、run scope 与 `ResearchFixedWorkflowVersion` 明确没有 cover stage/gate；固定工作流服务也拒绝 cover package。旧 local-short-film profile 虽含 cover，但不是已批准的个人研究视频路径。若要让新 V1 用户真实使用封面，又保留已创建 v1 Runs 的冻结行为，MAIN 倾向增加研究 profile v2：新增 cover stage/gate，保留 v1 的 exact digest/步骤与已有 Run，不重解释/迁移旧 Run。现有候选 worker、发布、决策、选择、freeze 和 renderer 读取链可复用；默认 Host 仍缺安全私有 roots/switches 接线。

实现提案 `docs/execution/nl-010-services-delivery/NL010_COVER_PRODUCTION_HOST_WIRING_BRIEF.md` SHA-256 `e97fcdb746f856a58a677b5c9523769722bbf95d449bc41ddc5017c2a73e19a3`：要求 version-aware profile identity、v2 cover gate 在章节包接受后/交付前、Host-private root、真实 task→PNG候选→Run独立 review/approval→freeze→render/reopen，同时明确不重渲既有视频。该提案与跨 Run 内容复用分开；当前不改生产代码，已请求未参与 NL-013 实现的 Codex 只读评估版本兼容、stage/gate 和 Host 接线风险。结论未回，NL-010 尚有功能 GAP。

## 38. NL-010 跨 Run 复用合同第二轮独立复核

跨 Run 候选复用合同第一轮对象 SHA `fea17e29990e75dcdc927f0d72590b052ae78e9c514b2f6d5c71bc604d5c36d1` 的复核为 B0/M1=1/m1=1。MAIN 修正了不可实现的“手动选择历史 current Run”验收顺序，并将持久 Job receipt 链作为 Run→set→package 谱系的主要证据，不再强制 `step_attempt.output_refs`。第二轮针对精确修订 SHA `5805359357c606bfa9aefb5b7d0d3f5c57a1fa7838e728af86befc54cfaef965` 复核结论 B0/M0。详细记录 `NL010_CROSS_RUN_COVER_REUSE_SECOND_REVIEW.md`。合同层用语已闭合；发布并发、跨 Run 复用及批准隔离仍未实现/验证，不代表 NL-010 通过。

## 39. NL-010 Cover Host/profile 实施票审查修订

对 Host-wiring brief 初稿的只读独立审查发现 B1/M4/m2：SQLite immutable receipt 没有 v2 migration；模板版本需贯穿全部 dispatch/guard/projection/reopen 路径；accepted cover 后的 `clip.prepare` assembly 被现有 guard 拒绝；no-cover 决策未定义；cover/delivery gate 两端不完整；v2 schema/validator 和 roots 生命周期范围描述不足。MAIN 已在 brief 新增设计闭合附录，确定 additive immutable receipt migration、按完整 `(template_id, template_version, execution_digest)` dispatch、v2 accepted-cover 专用 assembly 语义、v2 封面必选、章节生产与交付两端双门禁、稳定 private roots 生命周期及对应 focused acceptance。修订文档 SHA-256 `affce5d24850f25c4c861a10ed27becd36847ca3b50ed906417e7c5ed90eed31`，已请求未参与该审查的独立上下文复核。尚未冻结或实施；79 秒/21:43 媒体未重渲。

## 40. NL-010 Cover Host/profile 第二轮复核与合同再修订

第二轮只读独立复核针对 §39 的修订 SHA `affce5d24850f25c4c861a10ed27becd36847ca3b50ed9064177c5ed90eed31` 结论 B0/M3/m0：原 focused acceptance 第 5 项仍保留 no-cover 放行可能；v2 receipt 仅写“需定义”，未冻结 namespace/identity/链式校验和 v1-only/partial state；cover assembly 没有精确 step/action/purpose tuple。完整 findings 记录于 `NL010_COVER_HOST_WIRING_REVIEW_R2.md`。

MAIN 已修订 brief：统一 v2 无 binding 必阻止交付；指定 `research_template_v2_schema_receipt` 与 `personal-research-film@2` 身份、receipt 字段/校验、历史 ancestor receipt 链和 upgrade/rollback/fail-closed state matrix；冻结 producer `(step_id=cover, action=change.prepare, purpose=candidate_production, no binding)` 与 assembly `(step_id=cover, action=clip.prepare, purpose=accepted_binding_assembly, Host binding)` 的区分及 Run/gate guard 条件。当前 brief SHA-256 `c543bf5b81911fc6429f447da4198d3ea995aa483d6a40630bc508119cee0aee`，已请求独立上下文对这三项关闭情况做第三轮只读核对。合同未冻结、未实施；不得把文案修订当成 schema migration 或生产功能证据。

## 41. NL-010 Cover Host/profile 第三轮复核与 v2 version-check 修订

针对 §40 修订 brief SHA `c543bf5b81911fc6429f447da4198d3ea995aa483d6a40630bc508119cee0aee` 的第三轮只读复核为 B0/M1/m0。唯一 MAJOR 指出 `cp_a0_template_version.version` 仍有全局 `CHECK(version=1)`，所以 §B-01 追加 v2 row 不可能写入；研究 DDL 还须精确允许 research profile 版本 1/2，同时保持 local-short-film 与 personal-short-film 仅版本 1，并冻结 v2 digest/capability/definition/head 行为。复核记录为 `NL010_COVER_HOST_WIRING_REVIEW_R3.md`。

MAIN 已在 brief 的 v2 target DDL contract 中补充 conditional version check、exact v1/v2 digest predicate、`parent_version=1`、`clip.prepare@1` capability、精确 v2 workflow definition，以及不在 schema migration 中改写 template head、仅由首个 v2 Run transaction CAS 推进 research head 的规则。新 SHA `0d8a251d4e6fb05dbc61bd72fb2a7e06e838cc0a3c019cdfd76e90d7deae4962`，正在做关闭性只读复核。提案仍未冻结/实施。

## 42. NL-010 Cover Host/profile 第四轮复核与 row/head 语义修订

第四轮只读复核针对 §41 的精确 brief SHA `0d8a251d4e6fb05dbc61bd72fb2a7e06e838cc0a3c019cdfd76e90d7deae4962`，结果 **BLOCKER=0 / MAJOR=1 / MINOR=1**。MAJOR 指出 schema migration 追加 v2 immutable row 与首个 v2 Run `verify/insert` 相互矛盾，且链验证没有逐字段核对 row 内容；MINOR 指出 `draft_version`、`published_version` 最终状态与批准权威未冻结。独立复核回执记录于 `NL010_COVER_HOST_WIRING_REVIEW_R4.md`。

MAIN 对照当前实现后修订 brief：迁移原子写入且仅写入一个 v2 row 与 receipt；启动和首个 v2 Run 只验证、绝不补写或修复；校验准确 cardinality 与全部字段，缺失/重复/篡改均零写 fail closed。源码 `ProductSqliteRepository.compareAndSet`（`src/host/agent-driven/product-sqlite-repository.ts`）仅允许修改 head 的 `draft_version` 并要求其余列不变；`template_head` 当前也不参与 Run 执行 profile 选择。因此合同明确 head 保持逐字段原值，v2 授权来自 shipped immutable profile registry 与 Run 完整 tuple，而非 head。更新后的 Host/profile brief 与集中人验页均为待独立确认状态，未冻结、未实施；未跑测试/Host/renderer，也未触碰 79 秒和 21:43 媒体。已向未参与该修订的 contract reviewer 请求第五轮 closure review。

## 43. NL-010 Cover Host/profile R5 闭合与合同冻结

第五轮未参与修订的独立 contract review 针对 Host/profile brief 的精确 SHA `0badd8dbcab0b770532b93e8ce4896c8c67bec831d4f63eafc15cedb08988195` 给出 **B=0/M=0/m=0**。review report `NL010_COVER_HOST_WIRING_REVIEW_R5.md` SHA-256 `c6482494c7b5b305519b1665579ba401325d5075a9511646d7cf63ee4ea3d514`，确认 row/receipt cardinality + 全字段校验、异常零写 fail-closed、template-head 不变且 immutable registry 为执行权威；no-cover、receipt ancestry、producer/assembly tuple 条款一致。MAIN 据此冻结合同，记录于 `docs/execution/nl-010-services-delivery/NL010_COVER_HOST_WIRING_MAIN_FREEZE.md`。提案文档保持为 review 时的精确字节，不回写其历史状态行。

仅冻结合同，未开始 Host/profile v2 代码实施，未运行对应测试/服务/renderer，也未触碰既有视频。开始实现前仍须先固定 exact plan/schema/receipt-derived digests；实施工作区必须避开 NL-011 Round 9 共享写冲突。集中人验草稿已同步为 R5 合同闭合但功能未实现状态，仍未向用户开放或发起验收。

同一人验草稿新增 R5 报告、MAIN freeze 与 NL-011 Round 9 MAIN review matrix 链接；HTMLParser 静态引用核对 `doctype=True`、47 个 href/src、`missing=0`，当前 SHA-256 `c30966ecfad71811429a0cb9ed66f707a919b3021212ab59198e1cb7411cc846`。该检查仅确认文档结构/相对引用，不是浏览器启动或应用验收。

## 44. NL-011 Round 9 MAIN 独审矩阵准备（h4 未到）

依据 Round 9 ClaudeCode brief 与 h3 原始失败事实，MAIN 新增只读复核清单 `NL011_ROUND9_MAIN_REVIEW_MATRIX.md`，SHA-256 `8a9155c7ebdb3bc7dd526c3d2671f3fc1733a285cdd0c755a1ae9e1e8bab28ef`。矩阵将后续审查拆为：新鲜 candidate/prep 身份与来源 hash、四个真实 producer 的 durable 归属、capacity-one 的 live lease + 跨 producer waiters、waiter attempt/lease 证据、SOURCE_ONLY 到 Host preview 的真实消费链、精确拒绝/零写 negative controls、串行变异归因与 restoration、临时 Host/端口/worker 清理。文档明确 h3 不重跑、h4 不冻结不执行，PLAN 不等于竞争成功。

这是准备文件，不是对正在进行的 Round 9 实现或 h4 的审查结论。没有读取/控制 ClaudeCode terminal，没有检查工作进程的存活，也没有运行测试/Host/renderer。等 Orca 回执到达后，以该矩阵逐项核对交付事实，再请求未参与实现者复审。

## 45. NL-011 Round 9 矩阵关闭假绿条件（h4 未到）

对 §44 的矩阵做独立设计审查后发现 B0/M1/m1：队列中的 `queued/attempt=0/no lease` 快照不能证明 worker 实际到达共享预算门；“expected output”也没有把四种生产者逐一连到持久化结果。MAIN 修订矩阵后，未参与修订者针对最终精确 SHA `549e300e4797584c7f934e632542bf2753936153dd4964bf964739910ff9cbee` 给出 **B0/M0/m0**。报告 `NL011_ROUND9_MAIN_REVIEW_MATRIX_REVIEW.md` SHA-256 `1e92161e37685206440c406aa51d177143404944f86c62ad76832e24d20c4d95`；确认真实生产 claim 路径可用只读 bounded observer 证明 capacity gate 等待，四种 role 输出 join 与现有 production authority 对齐。

修订后的竞争证据要求至少两种不同生产者在 holder 的 live lease 期间，真实执行 claim 路径并获得实际 `CAPACITY_EXHAUSTED (occupied=1, capacity=1)`；测试观察记录调用角色、producer-owned durable job/request、调用时间及 holder lease 身份，随后按同一 job 验证释放后被领取并完成。单纯排队快照、延迟派发、`NOT_YOURS/HEAD_MOVED/LOCK_BUSY` 或模拟 claim 均不算竞争。独立 reviewer 已对前一精确版确认此门槛可由真实生产路径与有界只读 observer 验证；当前最终 hash 的确认仍待返回。若未来实际生产者调度结构不能满足该证据，应返回 bounded 实现合同修订，不能放宽为快照推断。

矩阵另列四类输出的显式持久化关联：项目创建 job/committed command 到 project-origin、提交事务与 initial snapshot；task job 到 `succeeded/SOURCE_ONLY` fact 与 prepared-source package binding；preview job 到 `succeeded/PREVIEW_READY` 与 immutable preview receipt/task ancestry；materialize job 到 `ready_for_adoption` 的 plan/proxy/lineage、完整性摘要与自身结果 receipt。集中人验草稿已链接该复核报告；HTMLParser 静态检查 `doctype=True`、44 个相对引用、`missing=0`，HTML SHA-256 `d137303aa12f9fc36961701805d288657bca3790a9e1a7123ec9df59fe9c262b`。以上仍为未来对 h4 的验收条件，不是实现回执、h4 结果、NL-011 PASS 或执行授权。h3 不重跑，未运行测试/Host/renderer。

## 46. NL-010 Cover Host/profile v2 实施派发

在派发前重算 brief §11 的五个基线源码 SHA-256，均与冻结实施输入一致；R5 独审报告及 MAIN freeze 文件均存在。为让实现者看到精确 dirty baseline，任务在 Orca 可识别的现有 `main-integration` 工作区派发，不另建从提交版缺少这些源码改动的子 worktree。NL-011 在其独立工作区推进，本票只修改 NL-010 cover/profile/schema/guard/launcher 实现和直接测试。

- Task：`task_9d117ecc06f5`，标题“NL-010｜封面生产 Host/profile v2 实施”。
- Dispatch：`ctx_be8d4e79780c`，Claude agent，启动回执 `state=ready`；Orca terminal `term_f50a9e08-bbe5-4f21-9df9-95ec57209f91`。
- Windows 工作区：`C:\workspace\videoworkline\Narralens-agents\main-integration`。
- Self-contained task spec：`NL010_COVER_HOST_WIRING_IMPLEMENTATION_TASK.md`。首次派发版本 SHA-256 `017cad334b1dc0e595868be75535d85895c67e07046ea9ed5522918c311d6fbc`；经 MAIN 门槛修订后的当前版本 SHA-256 `719f0c5eeb60afb29d2273f46948024b81589421f14bc233c13fb6adf6291c28`。

任务冻结 v1 原样兼容、v2 additive immutable migration/receipt、exact Run tuple dispatch、cover 必选 gate、candidate-production 与 accepted-binding assembly 分离、正常启动器私有 roots、双层 delivery guard，以及仅跑聚焦测试/typecheck；禁止提交、清理共享树或重渲 79 秒/21:43 媒体。该条是派发记录，不是实现结果；需等待 Orca 回执后做 MAIN 逐项复核与未参与者独审。

派发后 MAIN 对照冻结文件发现合同前置未满足：§B-01.6 要求 exact v2 plan、target schema DDL 和 receipt/migration hash inputs 先定稿、复算并冻结，再开始生产代码；freeze record 也明确把 derived-digest freeze 列为 implementation start condition。实施工单虽要求精确摘要，但尚未附最终输入/常量。MAIN 已于 `msg_8c94208ba3a8` 向 `ctx_be8d4e79780c` 发出 urgent 补充指令：暂停所有生产源码/测试修改，仅产出 plan/schema/receipt/migration 的确切 canonical preimage、候选哈希及独立 Python 复算报告；MAIN 独立核对并冻结后再发实施继续指令。随后在任务文件增补 durable amendment，将当前阶段改为 derivation-only，并限定只可写 `NL010_COVER_V2_DERIVED_INPUTS_PROPOSAL.md`。若 worker 已改生产文件，保留现状并如实报告，不回退。故当前票从“实施进行中”调整为“摘要派生门前暂停实施”，不能计入代码完成或验证。

## 47. NL-010 v2 derived-input MAIN 候选复算（未冻结）

为避免只等 worker 报告，MAIN 独立生成候选 plan 与 DDL 摘要。候选 plan 保留 v1 research plan 的全部能力/限制，新增 cover stage，delivery 依赖 chapters 与 cover，template_version=2。受限 canonical JSON 的 Python SHA-256 与仓库 `canonicalDigest` 输出一致：`43770358375e06b378909f1fe5668aaf5fb345f3619c5f6d063e0ebc607f7edc`。Python 对 v1 target schema 的 hash `9f3da154226c6ec43d9bd568ad5e3717795aa78da6ba4d9c4d07c7ccbaef85a5` 与现有 `researchSchemaSql()` 输出逐字 hash 一致，证明 v2 变换复算采用了同一源 SQL 和 hash 范围。按候选 v2 table DDL 转换得 target schema hash `2fb3a15b2f19dad23d3d461a36b18c3c7090e5d510912740fcc6d121b8307e47`；按候选 receipt DDL 得 hash `3bfc457697865db1e3cc2c5b94a56e2e9c69f47e5dc925a5d19eebd3a62d1608`。

上述三个 v2 值都是 **候选而非冻结**：完整 v2 DDL/receipt/migration byte inputs 尚未落成不可变源文件并接受独立审查；`migration_sha256` 尚未定义。候选 plan 的 runtime composition literal 也须与公开 schema/registry 一并核对。尝试仅用 Python SQLite 执行 migration 计算 schema fingerprint 时，因 `agent-driven-a.migration.sql` 依赖 RevisionStore 的 `snapshot` 等基础表而失败；因此 `from_fingerprint`、`to_fingerprint`、每库 `parent_receipt_sha256` 还没有可采信结果。未对这些未完成项做推断，也未启动生产代码修改。

未参与 derivation 的 Codex reviewer `nl010_r4_independent_review` 已受托做只读合同审查，重点检查 plan/DDL scope、receipt CHECK/GLOB 语义与 migration hash 身份；结论未返回。等待 worker derivation report 及该独审后再冻结，不运行 Host/renderer 或媒体任务。

## 48. NL-010 derivation 独审结果与迁移裁决待定；NL-011 h4 复核中（2026-12-10）

NL-010 派生提案 `NL010_COVER_V2_DERIVED_INPUTS_PROPOSAL.md`（SHA `41b800e323cffe049ccc17ea0422e0c7819428203df3cc20efa3da2fb223bfcc`）收到独立只读复核：**B=1 / M=4 / m=1**。B1 是全新库 v1 research template 行惰性写入晚于 v2 启动迁移，而 v2 的 `parent_version=1` 要求该行先存在；提案自测确认缺行时 `foreign_key_check` 有违规。MAIN 已向用户提交方案 A 决策：缺失时只补齐精确 v1 历史基线、再添加唯一 v2 行/回执；已有 v1 行逐字段验证。该方案会修订冻结合同并重做独立审查，答复前不派发实施。

复核同时指出：回执 DDL 摘要与早先 MAIN 候选不一致（提案 `8fb795…581cd`、旧 MAIN 候选 `3bfc45…d1608`，须按原始字节选定唯一版本）；`migration_sha256` 应绑定真正的 v2 版本化迁移源，不能复用不随 v2 迁移逻辑变化的 base SQL；SQLite 回执约束需要针对 NUL 文本绕过和 rowid 表 TEXT PRIMARY KEY 可空补充负例/约束；gate 列表未纳入 plan digest，需独立冻结并验证。R4 只读复核未改文件、未运行测试；plan digest `437703…f7edc`、target DDL SHA `2fb3…07e47` 与记录一致。NL-010 当前仍为派生阶段，非实现、非 PASS。

NL-011 Round 9 h4 当前 capture SHA `3358dbbe041fc72ca00d4836bcfcddcedde14f14e0d99ffd6892f38a09ce1f9c`，**unsigned/unfrozen/unexecuted**。独立 PLAN 19 项中 18 项静态/既有证据通过，唯一执行准入拒绝为 source pin 未经 independent acceptance 冻结；capture integrity exit 0 只证明 capture 完整且仍未签。capture 本身明确 contention、Host、renderer/provider 均未运行。production tree 对 h3 baseline 的四个目录 diff exit 0；75 条 mutation 失败数为 0；当前不能据此宣称队列竞争通过。候选只能在独立审查确认外部 source identity 和矩阵分阶段门槛后，再由 MAIN 考虑签发一次受控执行许可。NL-011 Round 9 独立复核已派发，等待结果。

用户已批准 NL-010 方案 A：缺失时补齐精确 v1 历史基线、再追加唯一 v2 行/回执；已有 v1 行需逐字段验证，并修订合同及重做独审。派发 ClaudeCode 派生修订任务时 Orca 返回 `ENOENT`（Windows 映射路径无法读取新 brief）；按 Orca CLI 指引未以新 ID/新方式重试，brief 文件保持不变。该 lane 目前未实施，需在后续 Orca event 中用有权威确认的路径派发或 MAIN 先完成合同文档修订。
## 49. NL-011 h4 一次性受控执行结果与验收驱动器修复派发（2026-12-10）

修正 §48 中 h4 状态：h4 source pin 已经 MAIN 独立核验并冻结，且已在其隔离 prep 上执行一次；不得再执行 h4。一次执行 exit=1，但失败仅落在 `every_producer_produced_its_output` 的 `created_preview` 判断。Host 已创建并成功完成预览工作，持久 composition 含 `preview`、`narration`、`subtitles`、`shot_summary`、`rights_quality` 五项；完整失败输出保留在 `round9-evidence/h4-frozen-inputs/controlled-execute.log`（SHA-256 `cb8a09b4de2665504889efe124057bb665a57bfce1e1ba2fd2c9cf81a348d8b5`）。资源观察未见本轮异常压力，不重跑媒体/GPU/浏览器任务。

根因已定位为证据驱动器 SQL 使用了不存在的列：`created_preview_receipt` 主键关联为 `prepared_source_id`，任务关系实际保存在 `created_preview_input(job_id, prepared_source_id)`。`readOutputs` 查询 `created_preview_receipt.job_id` 后由宽泛 catch 把 SQL 错误转为空数组，产生假阴性。隔离 runtime SQLite 已只读确认该真实 schema、一条 preview input、一条 receipt 行及五个 slot 的 media SHA-256；源码中的 `created-preview-receipts.ts` 明确要求 `receipt_digest === canonicalDigest(content without receipt_digest)`。因此目前分类为验收驱动器缺陷，不能把 exit=1 归为产品产物失败，也不能据此宣称 NL-011 通过。

已向原 NL-011 Claude worker 发出独立 follow-up（Dispatch `ctx_8054c26d44cd` / Task `task_1253064d6421`，terminal `term_5175ff6578f1e4bd843a25e9004fc7d9`）。任务限定：保留 h4；按 schema join 修正 verdict 并 fail closed；校验 receipt 行/JSON/canonical digest、job/prepared-source 谱系及五个必需 part；增加旧查询变异红测；只执行聚焦测试；构建全新 h5 candidate 与 unsigned capture/PLAN，不冻结、不执行。等待 Orca 回执；若 Claude 429，只停本票。

同日已用新的 Claude worker 并行恢复 NL-010 已批准方案 A 的实施通道（Dispatch `ctx_2308bd04a500` / Task `task_c53a52839dcc`，terminal `term_27a481b7-f2fa-4cb4-912a-2029844ec209`）。任务仅覆盖 NL-010 cover v2 schema/receipt/migration/validator 与聚焦测试，明确全新库原子补齐精确 v1 历史基线后插入唯一 v2 行，已有 v1 行逐字段验证，并处理 R4 的四项 MAJOR/MINOR；禁止媒体重渲、全量重测和越权声明。此前 `ctx_be8d4e79780c` 的派发 `ENOENT` 保持记录，不重试。

此条仅为 MAIN 执行/调度事实；两个 worker 均未回报完成，h5 未执行，NL-010 未实施完成，stage PASS 与人验入口状态均未改变。
## 50. NL-012 长片当前状态与闭合路线只读审计派发（2026-12-10）

为与 NL-010/011 实施并行且避免争用 GPU、磁盘和素材网络，已派发 NL-012 只读证据审计给 Claude（Dispatch `ctx_f254ab30b609` / Task `task_cc1c7c606728`，terminal `term_ca00f811-7f6d-4fc3-ae32-8923f5cc8eaa`）。审核要求逐定义分开核对 47/103、164 窗口及 c02 的 613/668/1311/1774 帧数字，查明 21:43 成片、100+ 镜性能门、C1/C2、素材来源缺口与已批准范围，并输出最短真实闭合序列和资源成本。该 worker 仅可新建 NL-014 下单独报告；明确禁止代码修改、下载、网络、浏览器、解码、渲染/GPU、重测和 PASS 声明。

截至派发回执，Orca 实时状态：NL-010 cover v2 方案 A 实施 `ctx_2308bd04a500` live；NL-011 h4 验收查询修复/h5 unsigned candidate `ctx_8054c26d44cd` live；NL-012 只读审计 `ctx_f254ab30b609` 已启动。较早 NL-010 `ctx_be8d4e79780c` 的 worker-show 显示执行界面停在 `done` 提示但 Orca live status stale/unverifiable、资源仍 owned；不重复发送、不据此清理或把它计作已结票。三条当前 lane 写入边界不同，无重型本地任务并发授权。
## 51. 多 lane 共享工作树类型错误与 NL-012 审计脚本空值处理（2026-12-10）

NL-010/011/012 三个 worker 的有界 `worker-read` 显示均仍在执行。NL-010 正在新增 v2 schema/migration，NL-011 正在调整其 verdict 测试；共享工作树的 NL-011 类型检查读取到了 NL-010 新文件的 TypeScript 错误。当前已知 NL-010 自有错误在 `src/host/agent-driven/research-template-v2-schema.ts`：缺少 `migratePersonalSchema` 导入及 `SQLOutputValue[]` 不安全 cast 等 4 项诊断。MAIN 已分别发送边界指令：NL-010 修自己新增文件并仅复跑本 lane 聚焦检查；NL-011 不编辑 NL-010 文件，将其作为并发外部诊断记录，只检验 NL-011 自己的变更。对应 Orca messages 为 `msg_6f82c5c75748` 与 `msg_079ee3f52dea`。未启动全量检查，也未将任一 lane 记绿。

NL-012 只读审计的有界输出暴露一个探索性聚合 `TypeError`（int + None）；后续输出包含冻结 take 行字段，但暂不能据此确认受影响指标已复算。MAIN 已要求显式空值处理并按证据口径分别记录；不重跑生产处理、不改源证据、不做下载/解码/渲染/GPU。对应 message `msg_45f5c5eb4e64`。

以上是并行协作中的共享工作树耦合，不是已修复结论。须等三个 worker 回执后，逐票检查改动边界、聚焦测试、来源摘要与状态；若同根因补丁重复失败两次则冻结相关 lane 复盘。
## 52. NL-012 c02 账本口径独立抽查（2026-12-10）

NL-012 worker ack 确认其一次性聚合命令用错字段 `frame_count`（该 schema 无此字段）且未写文件、未运行生产脚本；正确字段 `duration_frames` 在 172 行均有值。MAIN 独立读取冻结源 `Narralens/docs/execution/nl-005-full-film-continuation/fullfilm-source-map.json`，SHA-256 `1997ba7a154634e7f5fcdf050fd263bdb2c5ec0141bfc17f57ef0c121fd48d2d`，核实总帧 `39095` 与六章 `5237/6647/7987/5724/6136/7364`。独立读取 `Narralens/docs/execution/nl-012-long-film-performance/evidence/t4_interval_accounting.json`，SHA-256 `a95c7d3d9f4975414ce3249a12120aa14a9fe5951fef54de2dc8725190091085`，确认 c02 的 T4 164-window 子集：24 windows、demand 5541、distinct upstream frames 4873、repeat 668、fill-vs-budget 1774，且预算 6647。冻结 `NL012_T4_INDEPENDENT_REVIEW.md` 明确同口径的全章覆盖 5336、差 1311；另将 613 定义为记录层同起点重复最长行差额，不能与 T4 子集 668 或完整区间并集差 1311 混用。

因此这次脚本错误只影响该临时聚合，不使已冻结指标失效；上述数值的定义在独立审查与账本中有对应依据。它们仍描述不同筛查/估计口径，不能据此宣称 100+ 个可用镜头、逐镜语义合格或 NL-012 通过。没有下载、解码、GPU、渲染或资源占用。

## 53. NL-012 报告收口与 NL-013 可并行子票评估（2026-12-10）

NL-012 worker 已完成独立只读审计，报告 `NL012_CURRENT_STATE_AND_COMPLETION_ROUTE.md` 已落盘；Orca `worker_done` 为 `msg_428f6e7052de`。报告复核无条件实测下界为 47/103 镜头与 7,780 帧，C1 已执行但仍有 MAJOR 与待裁定项，C2/C4 未执行；报告不签 NL-012 PASS。此前 §52“报告尚未落盘”的描述由本节更正。

NL-013 只读排程审计确认 D-06 UI 组件存在一条可隔离子票：新增 `ChapterLocator`、`FeedbackAnchorPanel`、局部样式与独立组件测试；禁止触碰 observation 既有导出/挂载、API client、registry/schema、Host/store/router 及 NL-010/011 文件。计划出处 `NL013_FEEDBACK_FLOW_REMAINING_GAPS_READ_ONLY_AUDIT.md` §3.2。它只属于 mock 驱动的组件验收准备，不能替代 feedback API、持久化、创建/解决及真实 Host 快照重开。

当前主工作树在 NL-010/011 多 lane 修改中且 dirty，故尚不满足安全派发条件；只有在可核验的隔离工作区同时包含冻结合同 SHA `b1aa95bd…1409ca` 与当前 `chapter-index.ts` 基线时，才可并行派发该 UI 子票。无此隔离时，等待 NL-011 收口后再安排，避免共享文件竞争。该评估来自已完成的 Codex 只读排程复核，本节仅记录计划，不代表 NL-013 实施或通过。

## 54. NL-013 UI 子票隔离核验（2026-12-10）

MAIN 复核了 NL-013 UI 子票的当前文件身份：`chapter-index.ts` SHA-256 为 `35c3933035dd5529977df15a3a75355ecb69ac74dfd25812816ff3802c0ae516`；冻结合同 `NL013_D05_D06_MAIN_CONTRACT_BASELINE.md` SHA-256 为 `b1aa95bd25f6be107351caf430e1ad25f34ac541861bbfb81403d86b111409ca`。二者在 main-integration 当前共享树均为未跟踪文件（`chapter-index.ts` 状态 `??`，合同基线位于未跟踪的执行文档目录）。因此仅从当前 HEAD `fe665c32c491d2acc526fa4f05d334e58e436841` 新建普通 git worktree，不会自动携带这两个权威字节；不能将这种子 worktree误报为满足 brief 的精确当前树前置。

经独立排程审计，组件本身可隔离实现，但当前不派发代码票：需要先有一个可验证的 child workspace，并明确将上面两个精确文件纳入其只读合同/参考材料，同时确认其 React/Vitest 基线与现有 HEAD 匹配；或者等 NL-011 Round 9 收口后在共享树按文件边界施工。当前共享树包含多项活跃 dirty 修改，未通过 `git diff`/复制整个仓库制造隐式快照；未触碰 NL-013 生产组件，也未增加新的 Orca worker。

## 55. NL-011 Round 10 变异收集回读（2026-12-10）

MAIN 直接读取 `/tmp/nl011-r10-mut/collect.json`（SHA-256 `04115792caa6af0781a3175883707e24cc6fb8d3cfa041954c46ae5cf7510c55`）并独立汇总：82 条变异结果；75 条 `attribution=exact`；7 条 `problems` 非空；顶层 `failures=[]` 不能掩盖这 7 条归因不匹配。所有 82 条均 exit=1、`restored=true`、`sha_before == sha_after`，无 `suite_errors`，说明变异字节恢复；但该轮整体**不是**干净 exact-attribution PASS，必须保留为诊断捕获。

7 条具体不匹配为：`the-preview-receipt-is-asked-for-a-job-id`、`a-failed-read-is-an-empty-answer`、`the-digest-of-the-receipt-is-not-recomputed`、`the-narration-may-be-anything`、`the-five-slots-are-not-required`、`the-driver-does-not-read-the-receipt-through-the-module`、`the-driver-does-not-record-a-failed-read`。每一项的 `expected_red` 当前均为空而真实测试观察到相关断言失败；这可能是本轮新加验收用例未映射进冻结变异向量，但实施者仍须逐项证明因果，不能只复制观察集合以求变绿。

MAIN 已通知 NL-011 worker：保留本次 capture 为诊断；停止针对已退出 collector 的冗余等待环；逐项检查 7 个精确向量，确认是预期测试覆盖并更新对应 frozen expected set 后，才对最终字节重跑完整收集并生成 h5 unsigned candidate/PLAN。当前不冻结、不执行、不签 NL-011 PASS。

## 56. NL-010 v2 实施复核与迁移身份返修（2026-12-10）

未参与实现的 Codex 对 NL-010 v2 Option A 实施做了独立窄审，结论 **B1 / M1 / m1**，仅覆盖 schema 迁移切片，不是 NL-010 总体结论。B1：receipt 中的 `migration_sha256` 只哈希 `contracts/agent-driven-a.v2.migration.sql`，但实际迁移控制流、Option A 行校验/物化、事务/回滚、回执写入和提交位于 `research-template-v2-schema.ts`，控制流变化不会改变 receipt 身份；当前不可冻结。M1：D-4 备份对收紧仍待 MAIN 裁定。m1：聚焦测试摘要有报告，但没有原始命令输出归档。

MAIN 裁定接受 D-4 成对约束：`backup_path=''` 时要求 `backup_sha256=''`；非空路径要求小写 64 位摘要。空路径下没有可供摘要验证的文件，接受 dangling nonempty digest 会留下不可核验的状态；该约束只适用于新增 v2 receipt namespace，不改变既有 v1 行/回执。

已 follow-up Claude 实施者 `ctx_2308bd04a500`，返修 dispatch `ctx_42f3f7dd86f9` / task `task_b11b21b199c6`：定义确定、非自引用的版本化迁移源身份，覆盖精确 v2 SQL 与迁移控制实现，并用测试证明任一方变化都会令身份漂移；更新合同记载 D-4 裁定；归档聚焦测试/typecheck 原始输出。v2 profile 继续默认关闭，不在本票启用，不作媒体任务或提交。NL-010 v2 migration 当前是实现完成待复核返修，不能冻结，也不能称总体 PASS。

独立复核报告本轮未改代码、未运行测试；其已核 hashes 与实现者报告一致。MAIN 当前保留旧 82-mutant NL-011 轮为诊断，同时要求逐项解释 7 个向量差异；这两个 lane 的剩余工作边界不同。

## 57. NL-011 R10 长变异收集与 NL-010 混合工作树隔离（2026-12-10）

MAIN 重查确认 NL-011 82-mutant collector 仍是同一活进程，结果目录报告数从 86 增至 92（每个 mutation 有报告与日志），尚未生成最终 `run.json`；禁止重复启动。为了让 Claude 读取已发送的事件驱动要求，仅中断独立的 540 秒 sleep 子进程，collector 与 worker 未被停止；worker 随即恢复并已开始准备 R10 证据清单。

worker 最新转录同时确认 main-integration 共享树正在被 NL-010 改动，故 h5 若此时从当前树封存会把未复核的 v2 schema/identity 字节纳入 NL-011 candidate closure。MAIN 已向 NL-011 发出消息 `msg_e34381e7d476`：暂停 h5 build/prepare/capture/freeze/sign；继续仅限 NL-011 自有的变异归因、聚焦测试和证据准备；待 NL-010 报告完成、MAIN 独立核定稳定字节边界后再决定 h5 输入。该消息已送达邮箱，尚不等于 worker 已读。

同一时点 NL-010 的 `tsc --noEmit` 仍在运行（进程 910139，约 35 秒时），NL-010 worker live。两条 lane 暂无完成回执；R10 仍不是 PASS，NL-010 迁移身份修复仍待测试、原始输出归档及未参与者复审。

## 58. NL-010 聚焦失败保留与 R10/RevisionStore 执行隔离（2026-12-10）

只读检查发现 NL-011 collector 的 mutation `a-terminal-job-keeps-its-lease` 会临时修改 `src/host/projects/revision-store.ts`；NL-010 v2 聚焦测试会导入 `RevisionStore`。MAIN 已要求 NL-010 暂缓后续测试，等 collector 完成并确认字节恢复；若此前测试落在 mutation 窗口则只作诊断。消息 `msg_0c7a5e8f80dd`。

NL-010 identity 源覆盖边界另有待核：当前清单覆盖四个 implementation 文件与版本化 SQL，但 v2 schema 迁移调用 v1 schema helper、RevisionStore、sealed-backup、schema matcher 和 canonical JSON 依赖。MAIN 已要求证明这些行为由独立不可变事实/收据绑定，或把相关依赖纳入 identity 并增加变异测试；未解决前不接受 freeze。消息 `msg_e9b6a6dbea37`。

新生成 identity `d65c158a…f88dd55` 的记录显示 regeneration exit=0；全树 `tsc --noEmit` 修复后 exit=0。聚焦日志 `docs/execution/nl-010-services-delivery/nl010-cover-v2-evidence/mutation-1-receipt-carries-sql-hash.log` 的真实 Vitest exit=1，6 failed / 12 passed，六项均报 `RESEARCH_V2_RECEIPT_FAILURE:v2_migration`。该失败原样保留，不能宣称通过；MAIN 已要求先在 NL-011 collector restore 之后读取具体失败 check/value，再做一次非并发的聚焦复验。对应消息 `msg_3d22554fd990`。

NL-011 R10 collector 同一进程仍活，报告文件数 144（72 个 mutation 的 report/log），完整 82 项尚未完成；h5 候选已按 §57 暂停，当前不执行共享树快照/捕获。

## 59. NL-011 R10 变异归因及 11 文件聚焦测试完成（2026-12-10）

更正 §58 的临时进度：NL-011 R10 collector 已结束；`/tmp/nl011-r10-mut/run.json` 有 82 项、0 `problems`、0 未恢复、0 非 exit=1、0 非 exact。82 项均 exit=1，源码逐字节恢复；其中此前 7 个 expected-red 差异现分别映射到相应测试断言，不是简单复制 observed 集合。原诊断 capture 仍保留。结果文件与 164 个 report/log 已复制到 `docs/execution/nl-011-queue-recovery/round10-evidence/`。

NL-011 聚焦测试原始日志 `round10-evidence/focused-tests.log`：11 files / 147 tests，全部通过，真实 `EXIT: 0`，结束时间 2026-12-10 16:55:29 +08:00。driver typecheck 日志 exit=0；其他 round10 closure/candidate 工件仍在准备。h5 candidate 因 NL-010 混合树风险继续暂停，不把 R10 标为 stage PASS。

NL-010 identity 当前经历了两次 digest（先前 5 文件候选、后经 MAIN 要求扩到依赖闭包后的 14 文件候选），均未冻结。扩展到包含 RevisionStore 后，worker 的 closure 构建器报告总局部运行时导入闭包 74 文件；其最初拟用的 m2.1 source-digest golden vectors 只固定哈希算法输入/输出，不是 RevisionStore 源码 pin。MAIN 已给出更窄方案评估：只在 `trustedV1Chain` 的 scratch 数据库用途改用 Node `DatabaseSync`，显式执行相同 schema/migration，再对照冻结指纹和资源关闭测试；消息 `msg_09bb98c370a8`。NL-010 需在 NL-011 聚焦套件结束后再运行自己的测试。NL-010 的 6/18 失败日志保留，不计 PASS。

## 60. NL-011 R10 测试完成与被忽略日志的证据修正要求（2026-12-10）

MAIN 直接读取 `round10-evidence/focused-tests.log`，确认 11 files / 147 tests pass，真实 `EXIT: 0`，结束于 16:55:29；driver typecheck 日志也为 exit=0。R10 当前只是变异收集 + 聚焦套件的阶段性证据，仍不等同 h5 candidate、受控 execution 或 NL-011 PASS。

MAIN 的 `git status --untracked-files=all` 检查发现 `.gitignore:13` 对 `*.log` 生效，原始 Vitest/typecheck 日志不出现在待跟踪文件中。已向 NL-011 发出 `msg_2fc0877493c5`：将每个需交付的 raw log 制作为字节一致的 `.txt` 路径并纳入 manifest/integrity check；不强制 stage 或 commit 共享 index。该项已由 R10 回执和复核完成：12 项 `SHA256SUMS.txt` 检查全部 OK，清单 SHA-256 为 `c480231c4aa949a37278a7e1e185621e7b3f39e040457ccbe59d4bcd65b9fccc`。

## 61. NL-011 R10 回执与边界核验（2026-12-10）

Orca 回执 `msg_e0e8a873e5ce` 收到 NL-011 R10 `worker_done`。MAIN 直接读取 `.txt` 原始日志，确认聚焦套件 11 files / 147 tests、`EXIT: 0`，根类型检查 `EXIT: 0`；直接解析 `mutation-report.json` 得到 82 results、`failures: []`，逐条记录均为 exit 1、restored true、problems 空。该票只改 NL-011 驱动、判据、测试与证据文件；worker 报告生产 `src/` / `contracts/` 未改，仍待独立复审和逐文件差异核验。

h5 候选、PLAN、冻结和签名均为 `NOT_RUN`，故本轮不是 NL-011 阶段 PASS。独立只读复审已派给未参与实现的 Codex 子审查上下文；结论尚未返回。NL-010 迁移身份边界仍由活动 worker 处理中，NL-011 h5 继续暂停。

## 62. NL-011 R10 独立窄复审结论（2026-12-10）

未参与实施的 Codex 子审查报告 R10 声明范围 `B0/M0`：确认 SQL join 符合生产两表 DDL，read error 变为显式诊断；回执身份、三层摘要、准备源/job 状态、恰好五槽与来源校验由测试覆盖；旧查询负控真实触发 `no such column`。其独立重核外层 12/12、嵌套 mutation 164/164 清单，82/82 变异 `exit=1`、逐字节恢复、归因 exact，147/147 tests 与两项类型检查 exit 0；文件身份见审查回执 SHA。

唯一 MINOR 边界：报告中“read fail-closed”只证明本轮修复的输出 SQL 查询；准备源 files 与部分 JSON 解码既有的 malformed-data fallback 仍可能返回空集合，不能把本轮结论泛化到全部解码路径。此项未阻断 R10 的窄结论；h5 仍 `NOT_RUN`，真实 Host clip→五槽绑定、candidate closure 与受控执行均未验证。因此将 R10 记为 **narrow review PASS / B0 M0 m1**，不记 NL-011 阶段 PASS。

## 63. NL-010 D-5 源身份覆盖宽度裁定（2026-12-10）

MAIN 裁定接受完整本地实现依赖闭包、零排除，并精确覆盖版本化 SQL；依赖字节改变时必须重算 identity pin，否则 build gate 保持失败。此裁定仅关闭迁移源身份 B-1 的覆盖原则和运维成本，不授权 v2 profile/registry 启用；v1 生产模块仍要求逐字节不变。NL-010 worker 收到 `msg_552eed2fd82d`，可继续最终 `--check`、聚焦测试、闭包/变异证据归档；独立复核前不得宣称 NL-010 PASS 或冻结迁移。

## 64. NL-010 闭包计数的独立 AST 复核（2026-12-10）

MAIN 对当前 source manifest 做了独立 TypeScript AST 导入扫描：从三个人工声明入口可达 **73 个**本地实现模块；这 73 个都在 manifest 中，未发现漏项，另有一个 manifest 额外项 `src/contracts/agent-driven-types.ts`。追因是 `localRuntimeImports()` 使用正则扫描 `title-candidate-contract.ts` 时，从注释中的文字 “import the Host” 开始跨越到后面的 `from './agent-driven-types.js'`；该目标 import 实际为 `import type`，不构成运行时模块边。

因此“74 个已验证运行时闭包”的精确计数尚未成立。完整闭包覆盖原则与重新生成 pin 的运维成本仍接受；但应由 AST/真实发射图重算准确闭包，并覆盖注释不产生依赖边、type-only import 不产生运行时边的回归用例。若选择保留 74 个保守超集，应准确命名为保守源码导入集，不能声称与运行时闭包逐项相等。identity digest 与 manifest 应随最终选定集合重新计算；完成前不冻结、不宣布 PASS。

更新：worker 已改为显式 manifest 语义 `runtime-import-closure-plus-named-superset`，将 `src/contracts/agent-driven-types.ts` 作为唯一具名保留项；覆盖集仍为 74 个实现文件，闭包 73 个。MAIN 在该修订后重跑独立 TypeScript AST 遍历：73/73 实际导入均在清单中，清单无无法解释的多余项（`covered = AST runtime closure ∪ retained member` 精确成立）。该独立核对只证明当前清单/AST 集合关系，worker 的真实退出码日志、聚焦测试、identity 检查及 v1 变更基线仍待最终交付核验。

## 65. NL-010 B-1 最终证据归档一致性待修（2026-12-10）

指定协调终端检查无新消息；MAIN 单次检查 `ctx_42f3f7dd86f9` 仍报告 live/working。当前证据目录日志已更新到 17:25–17:27：identity `d2a53b8b…a2ef96`、75 个 covered files，聚焦测试实际为 **23/23**，均有真实退出码 0。独立读取发现 `README.md` 仍引用较早的 `937e73…`、21 tests 与旧时间，且 `SHA256SUMS.txt` 暂缺。MAIN 已发高优先级只证据修订消息 `msg_5a6dafb5f648`：禁止再改生产代码或重跑测试，要求对齐 README/task-b-files、生成并核验 checksum，再发 worker_done。故当前测试结果有原始日志，但证据包尚不能称完整或冻结。

另有旧 NL-010 `Cover Host v2 implementation` dispatch `ctx_be8d4e79780c`，terminal active、worker transcript 显示 derived-inputs 提案阶段已完成，仍标 in_progress 且 liveness unverifiable/stale；与 B-1 票处于不同 workspace。MAIN 尚未将其成果纳入本次稳定边界，需检查其最后提交/交付意图并与当前 identity 票去重后再复用，不可因 terminal active 就判定其正在有效实施。

## 66. NL-010 v2 派生常量裁定落地与合同修订（2026-12-10）

本节对应 §65 所述旧 dispatch `ctx_be8d4e79780c` / task `task_9d117ecc06f5` 的**派生阶段成果纳入**与随后的**合同修订**。该任务**不关闭**：MAIN 的 `msg_cc83310947e0` 已明确它是完整的 NL-010 Cover Host/profile v2 实施票，不是独立文档票；本节之后该任务继续承担实施，实施闸门在 A-01 复核与源身份复核同时通过前保持关闭。

**派生阶段**（只读推导，无生产改动）：`docs/execution/nl-010-services-delivery/NL010_COVER_V2_DERIVED_INPUTS_PROPOSAL.md`，SHA-256 `41b800e323cffe049ccc17ea0422e0c7819428203df3cc20efa3da2fb223bfcc`（**该次独立复核当时**的版本）；**当前实际值**为 `d78977c352af94ddebbeaa56660859de06b99a86cde0ae24ebe8b098de4e330c`（70207 字节，已在其后追加 §14 裁定落地记录、§14.8 A-01 独审修订记录、§14.9 A-01 第二轮独审 R8 修订记录、§14.10 A-01 第三轮独审 R9 修订记录、§14.11 A-01 第四轮独审 R10 修订记录与 §14.12 A-01 第五轮独审 R11 修订记录）。已用「仓库 TypeScript + 不 import 仓库的独立 Python」双路复算全部常量，并定位阻断级问题 O-1（v2 行 `parent_version=1` 的外键时序冲突：`(personal-research-film,1)` 行只由 `FixedWorkflowService.#ensureTemplate` 在首次研究 Run 准备时懒写，晚于启动迁移；实测缺该行时 `PRAGMA foreign_key_check` = 1 条违规，而既有 v1 迁移对非空 fk 检查 fail closed ⇒ 从未准备过研究 Run 的全新 Host 会永久拒绝启动）。

**MAIN 裁定**（`msg_51417076feac` 及更正 `msg_2e0c7cf53ceb`）：O-1＝方案 A（用户明确批准；此处为**用户批准的历史摘要**，**已缩写、非原话**：「批准方案A…缺失时补记精确的 v1 历史基线；修订冻结合同并重做独审。」；**完整原问与用户答复原话**见本节 §70）；D-2＝重建方式 (b)；D-3＝固定顺序数组元组；D-4＝成对备份约束并**标注为 MAIN 修订/澄清**（非 brief 既有逐字条款）。**D-1 由 A 改为 B**：MAIN 更正指出 D-1=A 与冻结 brief 既有条款冲突（该条款是 **brief §B-01 第 2 项**「`migration_sha256` hashes the exact versioned migration SQL/source identity」，即哈希实际版本化的 v2 迁移源，而非 base 迁移 SQL 哈希），故保留专属 `contracts/agent-driven-a.v2.migration.sql` 并绑定其精确字节，先前 D-1=A 指令撤回。MAIN 更正消息中把该条款称作「M-03」系编号误引并已被撤回（本 brief 的 M-03 是 cover 阶段强制条款），一律按 §B-01 第 2 项引用。版本化源字节 SHA-256 `f4c91f839f5200aed9deb9c128bdc174e0e57ed0e50d4f9ddc7cacd1f50ce12d`（6705 字节），两路独立重算一致（`sha256sum` 磁盘实测 + 已发货模块自报 `researchTemplateV2SourceSqlSha256()` 只读执行）；base 迁移哈希 `5572530b…a1fa4` 不得用作 v2 的 `migration_sha256`。此更正与 §63（D-5：身份覆盖完整本地实现依赖闭包、零排除，并精确覆盖版本化 SQL）一致：回执的 `migration_sha256` 是**源身份**，版本化 SQL 字节作为被覆盖文件绑定其中。

**合同修订落点**（本轮只改文档）：实施合同 `NL010_COVER_PRODUCTION_HOST_WIRING_BRIEF.md` 新增纯追加的 `## Amendment A-01`（A-01.1..A-01.8），修订后 SHA-256 `a6c2dae470ebf553cc2993a9c7b287d0f33bff314710756d85b74e3d014e06bf`（38857 字节；**该 SHA 是 §66 当时的值**，A-01 独审修订后的当前值为 `a17b550ee00b29542ad3ae8636f862f9b055752b9c83c2e3cfff950c36118f9a`（76842 字节，见 §67/§68/§69/§70））；**前 19690 字节与 R5 复核时的 `0badd8db…` 逐字节相同**（已核），故 R5 覆盖的字节未被改动，但 A-01 本身**不在 R5 覆盖范围内**，须按用户要求重做独审（brief 开头状态行未改写）。MAIN 冻结记录 `NL010_COVER_HOST_WIRING_MAIN_FREEZE.md` 追加裁定节；派生提案追加 §14 并就地标注 §5.1、§9.2 的取代关系。

**本轮新测事实**：(1) 派生阶段 §5.1 的回执 DDL 文本（`8fb795d3…`，1315 字节）**已被已发货文本取代**——已发货文本多出 `NOT NULL`(id) 与每个摘要列 `typeof(...)= 'text'`、`length(cast(... AS BLOB))=64` 守卫，SHA-256 `f221996927fc49e051381f7ad4cf6115c55eec4d93884d99231c6ef062bd272a`（1823 字节，只读复算）；(2) D-3 数组读法由已发货模块的 `PARENT_TUPLE_COLUMNS`（七列顺序一致）与本提案独立重算双向确认，内存备份对实例值 `5d294b57a3d865cae10fafa9095949c30f5073aedd38da5a2b52f8006748524e`；对象读法确有歧义（键按码元序 `f87b3573…`、按声明序 `9fc2e6ac…`，两个不同摘要）；(3) 父回执摘要因 `backup_path`/`backup_sha256` 是实例事实，**一般不是常量**，须按库内已存 v1 回执行逐库计算；(4) 离线模拟复算再次确认 base 指纹 `f9cc9ddd…`、v1 两段历史指纹**不可**离线复算（44a43c12…/9a350f5e…，SQLite rename 引号化），而 v2 `to_fingerprint b620b4cf…` 在方式 (b) 下可离线复算。

**未决与边界**：迁移源身份的**定义**已冻结，**摘要值与覆盖文件集**未冻结（§64/§65 明示未冻结，磁盘观察值 `248c6d35fae14c9e25c5591aff2bdac8630a7f541c0edb6380818f9aef7754d7`/75 文件仅作观察）；版本化 v2 SQL 字节与 v2 回执 DDL 哈希随该文件变动，冻结前须重算。另发现**实施基线已漂移**：MAIN 五个基线文件中的 `src/host/agent-driven/start-runtime.ts`（`4f3cf97b…` → `8dde2bb5…`）与 `src/host/agent-driven/creation-application.ts`（`93773d95…` → `eecd410a…`）在 16:07 被**另一写者**改动（+62 / +507 行），非本轮所为（brief 引用的 SHA 属「dirty shared tree」证据且字节保持不变）；复核该漂移字节后确认 `start-runtime.ts` 仍无任何 cover 候选根/生产开关、`creation-application.ts` 仍组合 `CreatedCoverCandidateProcessor` 并解析 cover roots/switches，即 brief 描述的结构性缺口未变，但实施必须对齐**当前**字节而非 brief 引用的 SHA。本轮**未**改生产源码、测试、迁移字节、生成物与源身份清单，未运行测试/Host/服务/UI/renderer/媒体处理，未触碰既有 79 秒交付包与 21:43 研究影片；实施 lane 的 `NL010_COVER_V2_FROZEN_CONTRACT_PROPOSAL.md` 当时正被另一写者改写，本轮**未**改动。本节**不**构成 NL-010 实施完成、NL-010 全项通过、NL-014 人工验收完成或 V1 终验通过。

---

## 67. NL-010 A-01 首轮独审 HOLD 后的合同文档修订（2026-12-10）

本节对应 §66 所述同一任务（`task_9d117ecc06f5` / dispatch `ctx_be8d4e79780c`）。A-01 的**首轮独立复核**给出 **HOLD**，附七项**合同文档**问题；MAIN 派本轮**只修合同文档、不做源码实施**，修完停在独审门等 MAIN 派复审。任务**保持打开**（未发 worker_done）。

**本轮性质**：只改文档。**未改**生产源码、测试、迁移字节、生成物与源身份清单；**未运行**测试 / Host / 服务 / UI / renderer / 媒体处理；**未触碰**既有 79 秒交付包与 21:43 研究影片；**未提交**。实施闸门保持关闭。

### 七项问题的落点

| # | 独审问题 | 落点 |
|---|---|---|
| 1 | O-1 只允许在缺失时补齐精确 v1 **template/history 行**；**不得**额外合成 v1 回执 | brief A-01.1（新增范围条款：v1 回执只读，缺失即零写入拒绝）；实施 lane 提案 §1 写入集合白名单、§2 步骤 5/11、§7（`v1_baseline_*` 指 v1 行而非 v1 回执）、§9.2、§10.1、§11 第 9 问；派生提案 §14.1 |
| 2 | 回滚承诺只回滚**本次 v2 原子事务**；前序迁移是已提交事实，不能承诺库回到整个迁移前 | brief A-01.1（改写「leaves the pre-migration database byte-identical」）；实施 lane 提案 §2 步骤 11/13、§2 收尾句、§10.5；派生提案 §14.1 |
| 3 | ancestor 摘要依赖库内备份/实例事实 ⇒ **逐库派生**，不是可冻结的名义常量 | brief A-01.6（`ancestor_sha256` 行：公式冻结、值逐库重算）；派生提案 §7.1、§8、§14.6 |
| 4 | 所有最终 SQL / DDL / source identity 的 pin 标明仍 **PENDING**，不得把观测值写成已冻结 | brief A-01.6（状态说明 + 四行 PENDING + 新增源身份 pin 行）、A-01.7 第 2 项；实施 lane 提案 §3、§5（含新增回执 DDL 行）、§5 状态说明、§11；派生提案 §14.6；MAIN 冻结记录的逐项裁定表与未决项 |
| 5 | D-1 的来源改引 **brief §B-01 第 2 项** | 实施 lane 提案 §8 的 D-1 行（原文误写「M-3」，已改为 §B-01 第 2 项并注明本 brief 的 M-03 是 cover 阶段强制条款）；brief A-01.2 的治理引用不变 |
| 6 | §66 的派生提案 SHA 改为**当前实际值** | §66 本节首段（同时保留「该次独立复核当时的版本」的说明，不改写历史证据） |
| 7 | 区分 **clean target DDL hash** 与 **shipped scratch replay hash**，准确说明离线可复算范围 | brief A-01.6（两条属性改写）；实施 lane 提案新增 §5.5；派生提案 §6.3 |

### 本轮改动的文档与 SHA-256

| 文档 | SHA-256 | 字节 |
|---|---|---|
| `docs/execution/nl-010-services-delivery/NL010_COVER_PRODUCTION_HOST_WIRING_BRIEF.md` | `0b2bceec407f0ffb42528b49fa5bd4339be4f0521867c9581f0b49d098aa5177` | 61016 |
| `docs/execution/nl-010-services-delivery/NL010_COVER_V2_FROZEN_CONTRACT_PROPOSAL.md` | `143635483f0451faf5a9bbc39ed542fa4c96d8a78e9f60d31643f11f5ff0ef11` | 54237 |
| `docs/execution/nl-010-services-delivery/NL010_COVER_V2_DERIVED_INPUTS_PROPOSAL.md` | `65356a5cea71ddf3f6dce20702e15d2a04ed0f5e440609c05cb5fcdfc17037d5` | 61393 |
| `docs/execution/nl-010-services-delivery/NL010_COVER_HOST_WIRING_MAIN_FREEZE.md` | `20f1eea88ef9bf52f19f417110c334ab01cb34ef5f3ee5d0d05b1e635a10f0f1` | 20701 |

四个 SHA-256 均在各自**最后一次编辑之后**从磁盘重算；跨文档引用值由脚本按**文件实际字节**的正则匹配替换并打印命中计数（非 1 即中止写入），未出现「字面量抄错却照样落盘」的情况。

**时点说明**：本表已随 R9 修订轮刷新为**当前字节**的快照；各轮当时的值保留在 R8 / R9 复审报告与本节历史叙述里，两者不可混用。

**R5 前缀不受影响**：brief 的前 19690 字节仍与 `0badd8dbcab0b770532b93e8ce4896c8c67bec831d4f63eafc15cedb08988195` 逐字节相同（写入脚本内置断言，命中失败即中止），brief 开头状态行未改写；A-01 章节内部的就地修订在 brief A-01.9 中逐条列明。

### R8 落盘与 brief A-01.3 措辞更正（MAIN `msg_96a99d318020`）

A-01 的**第二轮独立复审 R8** 已落盘：`docs/execution/nl-014-consolidated-acceptance/NL010_COVER_A01_CONTRACT_INDEPENDENT_REVIEW_R8.md`，SHA-256 `a9f5c7ef3ee12cf016f9ce97589f07ef06140c4393528cc11abcc09de8c3d071`（11587 字节，落盘后复读字节稳定），结论 **HOLD · B=0 / M=3 / m=3**。R8 记录的六份文档 SHA 是它**审阅时点**的值（历史证据，未改写）；上表已更新为**R8 修订轮完成后的当前字节**，两者不可混用。

**已执行（本轮唯一文档改动）**：brief A-01.3 ——

- 第 145 行保留 MAIN 原话**逐字引述**，并**紧接**加注：该引述中 `to_fingerprint` 哈希的冻结状态已按 A-01.6/A-01.7 与当前裁定**降为 PENDING**，被冻结的只有**重建方式 (b)**，该值是观测值，须在 target DDL 字节冻结后重算并独审；
- 第 149 行的「offline-derivable from the frozen target DDL alone」改为「**当前已发货 target DDL 文本的离线推导观测值；非冻结 pin**，待 target DDL 字节冻结后重算并独立复核」。

**当时的未执行清单（R8 其余条目）**：M1（原 §B-01 item 5(a)/(c) 整链原子与回滚承诺的**明确取代**、前序阶段检查点与失败后库状态、「任何写入前／零写入」的绑定边界）、M2 的其余重复节（brief A-01.6/A-01.7、MAIN 冻结记录第 63–64 行、派生提案 §14.3 与 §14.6 的自相矛盾、实施提案 §8/§9）、M3（指纹与 DDL 文本哈希的**两种前像**与离线重放边界）、m1（名义父回执示例的完整前像条件）、m2（旧源身份摘要被标作当前观测）、m3（实施提案 §9 沿用 A-01 之前的前提）；以及 R8 指出的**源码差距**（`src/host/agent-driven/research-template-v2-schema.ts:610–618` 的继续条件与 `:710–722` 的 v1 回执插入分支，与收窄后的 O-1「不得合成 v1 回执」相抵触——**属实施票范围，未改**）。

**这六项已于 §68 所述的 R8 修订轮中全部执行**（MAIN `msg_cbeb875c0c64`）；**源码差距仍未执行**，它属实施票范围，已作为**实施验收的前置条件**记入 brief A-01.1。

### 边界

本节只是合同文档修订，**不**构成实施完成、NL-010 全项通过、NL-014 人工验收完成或 V1 终验通过；本轮**未**独立复核任何一项，也**不**代签独审结论。复审由 MAIN 另行派发；A-01 与源身份复核两者都通过前，实施闸门保持关闭。

---

## 68. NL-010 A-01 第二轮独审 R8 HOLD 后的合同文档修订（2026-12-10）

本节对应 §67 所述同一任务（`task_9d117ecc06f5` / dispatch `ctx_be8d4e79780c`）。A-01 的**第二轮独立复核 R8** 给出 **HOLD · B=0 / M=3 / m=3**；MAIN 派本轮（`msg_cbeb875c0c64`）**一次性修完 M1/M2/M3 与三个 minor**，修完停在独审门等 MAIN 派复审。任务**保持打开**（**未发 worker_done**）。

**本轮性质**：只改文档。**未改**生产源码、测试、迁移字节、生成物与源身份清单；**未运行**测试 / Host / 服务 / UI / renderer / 媒体处理；**未触碰**既有 79 秒交付包与 21:43 研究影片；**未提交**、未 push、未动 `main`。实施闸门保持关闭。

### R8 六项问题的落点

| # | 独审问题 | 落点 |
|---|---|---|
| M1 | §B-01 第 5 条 (a)/(c) 的整链原子与回滚承诺未被明确取代；检查点与失败后库状态未逐项定义；「任何写入前／零写入」未区分首建与已有链缺回执 | brief A-01.10（新增：取代声明、逐阶段检查点与失败后库状态表、两种「零写入」情形）、A-01 前言的修订范围、A-01.1（记入源码差距作为实施验收前置条件）；实施 lane 提案 §2.1（新增）、§2 预检前提、§10 第 15/16 条；派生提案 §14.1 |
| M2 | D-2 指纹与 D-4 回执 DDL 的旧「冻结」措辞仍误导实施 | brief A-01.2/A-01.3/A-01.5/A-01.6/A-01.7；实施 lane 提案 §3、§5、§5.5、§8（D-2/D-3/D-4 行）、§9 第 6 条；派生提案 §14.3、§14.6；MAIN 冻结记录裁定表与未决项第 3 条 |
| M3 | 文本哈希、库指纹与离线重放的技术定义有误（前像被混用、离线可复算范围被写窄） | brief A-01.3、A-01.6；实施 lane 提案 §5.5、§2 步骤 8；派生提案 §6.3、§6.4 |
| m1 | 名义父回执示例少一个条件（`ancestor_sha256` 本身依赖 personal 回执的实例备份对） | brief A-01.4、A-01.6；实施 lane 提案 §8 的 D-3 行；派生提案 §7、§14.4 |
| m2 | 旧源身份摘要被标作当前观测 | brief A-01.6；实施 lane 提案 §3、§5 的源身份行；派生提案 §14.6 |
| m3 | 偏离清单沿用 A-01 之前的前提（称 brief 未规定 v2 用哪个源） | 实施 lane 提案 §9 第 1 条：标为原始 §B-01 的历史状态，并引 A-01.2 为现行裁定 |

### 本轮改动的文档与 SHA-256（各自最后一次编辑后从磁盘重算）

| 文档 | SHA-256 | 字节 |
|---|---|---|
| `docs/execution/nl-010-services-delivery/NL010_COVER_PRODUCTION_HOST_WIRING_BRIEF.md` | `0b2bceec407f0ffb42528b49fa5bd4339be4f0521867c9581f0b49d098aa5177` | 61016 |
| `docs/execution/nl-010-services-delivery/NL010_COVER_V2_FROZEN_CONTRACT_PROPOSAL.md` | `143635483f0451faf5a9bbc39ed542fa4c96d8a78e9f60d31643f11f5ff0ef11` | 54237 |
| `docs/execution/nl-010-services-delivery/NL010_COVER_V2_DERIVED_INPUTS_PROPOSAL.md` | `65356a5cea71ddf3f6dce20702e15d2a04ed0f5e440609c05cb5fcdfc17037d5` | 61393 |
| `docs/execution/nl-010-services-delivery/NL010_COVER_HOST_WIRING_MAIN_FREEZE.md` | `20f1eea88ef9bf52f19f417110c334ab01cb34ef5f3ee5d0d05b1e635a10f0f1` | 20701 |

（`MAIN_COORDINATION_NOTES.md` 自身的 SHA 见 A-01 修订报告 §3；协调记录不能在自身正文里引用自己的当前 SHA。）

**时点说明**：本表已随 R9 修订轮刷新为**当前字节**的快照；各轮当时的值保留在 R8 / R9 复审报告与本节历史叙述里，两者不可混用。

### 本轮之后仍**未执行**的一项：源码差距

R8 指出的 `src/host/agent-driven/research-template-v2-schema.ts:610-618`（v1 回执缺失时的继续条件）与 `:710-722`（补写 v1 回执的 INSERT 分支）与收窄后的 O-1「不得合成 v1 回执」相抵触。它属**实施票**范围：本轮**未改生产代码**，已作为**实施验收的前置条件**记入 brief A-01.1，并在此登记为未执行项。

### 边界

本节只是合同文档修订，**不**构成实施完成、NL-010 全项通过、NL-014 人工验收完成或 V1 终验通过；本轮**未**独立复核任何一项，也**不**代签独审结论。复审由 MAIN 另行派发；A-01 与源身份复核两者都通过前，实施闸门保持关闭。

---

## 69. NL-010 A-01 第三轮独审 R9 HOLD 后的合同文档修订（2026-12-10）

本节对应 §68 所述同一任务（`task_9d117ecc06f5` / dispatch `ctx_be8d4e79780c`；本轮派发 `task_5e730b403b41` / dispatch `ctx_d859574ee2cf`）。A-01 的**第三轮独立复核 R9** 给出 **HOLD · B=0 / M=2 / m=3**；MAIN 派本轮**一次性修完 M1/M2 与三个 minor**，修完停在独审门等 MAIN 派复审。

**本轮性质**：只改文档。**未改**生产源码、测试、迁移字节、生成物与源身份清单；**未运行**测试 / Host / 服务 / UI / renderer / 媒体处理；**未触碰**既有 79 秒交付包与 21:43 研究影片；**未提交**、未 push、未动 `main`。实施闸门保持关闭。

**触发**：R9 独立复审报告已落盘：`docs/execution/nl-014-consolidated-acceptance/NL010_COVER_A01_CONTRACT_INDEPENDENT_REVIEW_R9.md`，SHA-256 `37564f2f0813affcb25d44721d071a291292da80ecb9d1d87afb94564e14943b`（11504 字节），结论 **HOLD · B=0 / M=2 / m=3**；该报告的字节核验表是它**审阅时点**的快照，与本节的当前字节表不可混用。

### R9 五项问题的落点

| # | 独审问题 | 落点 |
|---|---|---|
| M1 | 实施 lane 提案 §11 的冻结请求仍点名**已被替换的源身份摘要**与**固定覆盖数**；§8/§9 只说「DDL 与哈希保持同一份字节」 | 实施 lane 提案 §11 第 1–3 项（改为「从最终字节重算 → 独审 → 再冻结相应值」；历史摘要与固定覆盖数量只作**带时点的证据**，并写明**数量本身不是冻结候选**）、§8 的 D-4 行、§9 第 6 条（「哈希必须由**实际采用的精确 DDL 字节**计算」） |
| M2 | 派生提案 §9.3 仍要求把方式 (a) 的值「写死为常量」；§14.6 用「只能引用」与离线重放结论冲突；base 指纹被写成「由 base DDL 即可得出」；修订报告的「真实矛盾为 0」需按现行正文更正 | brief A-01.6（base 指纹行 + 离线范围两条：完整 SQLite 存储规则、有序 schema 行集合、**独立的 base receipt DDL** `agent-schema.ts:12`/`:65`/`:68`，或隔离 scratch 重建 `trustedV1Chain()` `research-template-v2-schema.ts:285-288`）；实施 lane 提案 §5.5；派生提案 §6.3、§9.3、§14.6；实施者报告 §4.1 的措辞更正 |
| m1 | 派生提案 §9.4 仍单以「内存备份对实例」总结名义父回执值 | 派生提案 §9.4（引用 §7 的**完整七列前像**，点明 `ancestor_sha256 = a09b96a6…` 依赖 personal 回执的实例备份对） |
| m2 | 修订落点引错条款编号或行号 | 实施 lane 提案 §2.1（「(6)」→「**第 6 项**」）；实施者报告 §6（brief 行号写回时从磁盘重算，旧行号标为**历史编号**） |
| m3 | 实施 lane 提案 §11 把收窄后的 O-1 写成既成事实；两处「未经独立复核」与已有的独审记录不符 | 实施 lane 提案 §11 第 9 项（改为**待验收的合同要求**并链接实施者报告 §6.2）与结尾句；brief A-01.7 第 3 项；派生提案 §14.6 末段——统一写「**R8 修订后的字节待复核**」（该轮当时的标注；R10 轮已改为「**R10 修订后的字节待复核**」，见 §70） |

### 本轮改动的文档与 SHA-256（各自最后一次编辑后从磁盘重算）

| 文档 | SHA-256 | 字节 |
|---|---|---|
| `docs/execution/nl-010-services-delivery/NL010_COVER_PRODUCTION_HOST_WIRING_BRIEF.md` | `0b2bceec407f0ffb42528b49fa5bd4339be4f0521867c9581f0b49d098aa5177` | 61016 |
| `docs/execution/nl-010-services-delivery/NL010_COVER_V2_FROZEN_CONTRACT_PROPOSAL.md` | `143635483f0451faf5a9bbc39ed542fa4c96d8a78e9f60d31643f11f5ff0ef11` | 54237 |
| `docs/execution/nl-010-services-delivery/NL010_COVER_V2_DERIVED_INPUTS_PROPOSAL.md` | `65356a5cea71ddf3f6dce20702e15d2a04ed0f5e440609c05cb5fcdfc17037d5` | 61393 |
| `docs/execution/nl-010-services-delivery/NL010_COVER_HOST_WIRING_MAIN_FREEZE.md` | `20f1eea88ef9bf52f19f417110c334ab01cb34ef5f3ee5d0d05b1e635a10f0f1` | 20701 |

（`MAIN_COORDINATION_NOTES.md` 自身的 SHA 见 A-01 修订报告 §3；协调记录不能在自身正文里引用自己的当前 SHA。）

### 仍**未执行**的一项：源码差距

R9 复核的 `src/host/agent-driven/research-template-v2-schema.ts:610-618`（v1 回执缺失时的继续条件）与 `:710-722`（补写 v1 回执的 INSERT 分支）与收窄后的 O-1「不得合成 v1 回执」相抵触。它属**实施票**范围：本轮**未改生产代码**，已作为**实施验收的前置条件**记入 brief A-01.1，并由实施 lane 提案 §11 第 9 项以「**待验收的合同要求**」的形式引用（并链接实施者报告 §6.2）。

### 边界

本节只是合同文档修订，**不**构成实施完成、NL-010 全项通过、NL-014 人工验收完成或 V1 终验通过；本轮**未**独立复核任何一项，也**不**代签独审结论。复审由 MAIN 另行派发；A-01 与源身份复核两者都通过前，实施闸门保持关闭。

## 70. NL-010 A-01 第四轮独审 R10 HOLD 后的合同文档修订（2026-12-10）

本节对应 §69 所述同一 NL-010 任务（task `task_9d117ecc06f5` / dispatch `ctx_be8d4e79780c`；本轮派发 `task_270982e0c22c` / dispatch `ctx_0ea419005e26`）。A-01 的**第四轮独立复核 R10** 给出 **HOLD · B=1 / M=1 / m=3**；其唯一阻断项 **B1** 由**复审方自己的补充复审（addendum）**关闭，**合并结论为 HOLD · B=0 / M=1 / m=3**。MAIN 派本轮修完 M1 与三个 minor，并把原问答上下文与 addendum 路径纳入协调/修订记录（B1 按 addendum 结论收口，**不擅改 O-1 的批准范围**）。修完停在独审门等 MAIN 派复审。

**本轮性质**：只改文档。**未改**生产源码、测试、迁移字节、生成物与源身份清单；**未运行**测试 / Host / 服务 / UI / renderer / 媒体处理；**未触碰**既有 79 秒交付包与 21:43 研究影片；**未提交**、未 push、未动 `main`。实施闸门保持关闭。

**触发**：R10 独立复审报告已落盘：`docs/execution/nl-014-consolidated-acceptance/NL010_COVER_A01_CONTRACT_INDEPENDENT_REVIEW_R10.md`，SHA-256 `60dc92a65bbe40ec26c917d3311b7efda5fcab0ebf8e70df3d88d50dd9e23add`（14236 字节）；复审方的补充复审已落盘：`docs/execution/nl-014-consolidated-acceptance/NL010_COVER_A01_CONTRACT_INDEPENDENT_REVIEW_R10_ADDENDUM.md`，SHA-256 `bd42af4da4309bca0cae095e5248c8c8c4c8f9d59f0bc7226dfe04200b62bb5d`（4982 字节，**写作时点的字节观测值**）。R10 报告与其 addendum **均未被本轮改写**；R10 报告的字节核验表是它**审阅时点**的快照，与本节的当前字节表不可混用。

### B1 的收口：原始问答与范围区别（**记录，未改范围**）

- **完整原问**（MAIN 向用户提出）：「全新库缺少懒创建的 v1 行，而 v2 外键要求 parent_version=1，启动迁移会 FK 失败。是否批准缺失时补齐精确的 v1 历史基线？」
- **用户答复原话**：「批准方案A（推荐）：缺失时补记精确v1行/回执，再添加唯一v2行/回执；修订冻结合同并重做独审。」
- **MAIN 早前的转述**（Orca `msg_db161a131fe0`，R10 B1 引用的那一版）：「批准方案A：缺失时补记精确v1行/回执，再添加唯一v2行/回执；修订冻结合同并重做独审」——同一批准，只少了选项标签。
- **范围区别**：原问中的**行**是 `cp_a0_template_version` 的 `(template_id='personal-research-film', version=1)`；**v1 schema receipt**（`research_template_schema_receipt` 的 `personal-research-film@1`）是**另一个对象**——正常首建时由已发货 research-v1 迁移写入并校验后才提交（`src/host/agent-driven/research-template-schema.ts:88-97`）。缺 template 行与 v1 receipt 已存在可以同时成立；已建立的 v1 链缺 schema receipt 属**异常状态**，不在原问的选项范围内。
- **结论（addendum）**：批准覆盖的是正常 v1 回执链上**缺失的 v1 template/history 行**，**不授权**在破损链上合成或修复缺失的 v1 **schema receipt**。因此现行合同「v2 校验并保留既有 v1 回执，缺预期回执时只读拒绝」与该批准一致；§48 第 330、336 行与 §66 的转述只概述「精确 v1 历史基线」，**不能**当作可独立确认回执授权的证据——完整问答以本节与 addendum 为准。
- **本轮的动作**：仅把上述上下文写入 brief A-01.1 / A-01.13、派生提案 §14.1 / §14.11、实施 lane 提案 §11 第 10 项、MAIN 冻结记录 O-1 裁定行与追加裁定（四）、以及本节；**现行收窄范围一字未改**，未扩大也未收窄任何已批准范围。

### R10 五项问题的落点

| # | 独审问题 | 落点 |
|---|---|---|
| M1 | 失败后的库状态只覆盖**提交前**失败：阶段矩阵列名写成「该阶段**任何**失败后的库状态」；实施 lane 提案保留「任何一步失败 ⇒ ROLLBACK」；无条件承诺「可重试成功」 | brief A-01.10（阶段表改为**三类失败**：① 预检拒绝 ⇒ 对适用 live DB 零写入、② 提交前故障 ⇒ 只撤销该阶段事务、③ 提交后故障 ⇒ 保持已提交状态、拒绝服务、后续重开**只读复核**、**不自动修复、不重写回执**；并写明**重试只对已证明可恢复的故障承诺**，附源码行号依据）；实施 lane 提案 §2 收尾句、§2.1（阶段表 + 三类失败 + 重试限定）、§10 第 5、16 条 |
| m1 | 醒目的待复核标签仍写「R8 修订后的字节待复核」，而被复核的是 **R9 修订后**的字节 | brief A-01.7 第 3 项；实施 lane 提案 §11 结尾句；派生提案 §14.6 末段；MAIN 冻结记录未决项 #3；本节——统一为「**R10 修订后的字节待复核**」 |
| m2 | 派生提案 §9.5 仍称 D-4 需 MAIN 确认，附近没有历史标识 | 派生提案 §9.5（旧请求标为**已被取代**，指向 §14.5 / brief A-01.5 / MAIN 冻结记录裁定表的 D-4 行：成对约束**已批准**，仅最终 DDL 字节与哈希 **PENDING**） |
| m3 | 实施者报告把 R9 的**五项**说成「六项」，且 §7.3 用「本节」指代该报告的**另一节** §6.2 | 实施者报告 §7.2（「R9 的**五项**问题」）与 §7.3（「**本报告** §6.2 的链接目标」）；实施 lane 提案 §11 第 9 项的引用也改为同时点名 §6.2 与 §7.3 |

### R11 修订后的当前字节（**历史快照**：R11 修订完成后各自最后一次编辑后从磁盘重算；**当前最新值见 §71 表与实施者报告 §3**）

| 文档 | SHA-256 | 字节 |
|---|---|---|
| `docs/execution/nl-010-services-delivery/NL010_COVER_PRODUCTION_HOST_WIRING_BRIEF.md` | `a17b550ee00b29542ad3ae8636f862f9b055752b9c83c2e3cfff950c36118f9a` | 76842 |
| `docs/execution/nl-010-services-delivery/NL010_COVER_V2_FROZEN_CONTRACT_PROPOSAL.md` | `a344ceb9e6a6601812f4b7ace945c450f19ac5bb5dc52b46ed9b69399469e3f1` | 64398 |
| `docs/execution/nl-010-services-delivery/NL010_COVER_V2_DERIVED_INPUTS_PROPOSAL.md` | `b8f2cfb74f3887ccd96009b6e0461fd61b10dde96db341d85b393fd18a809aac` | 69827 |
| `docs/execution/nl-010-services-delivery/NL010_COVER_HOST_WIRING_MAIN_FREEZE.md` | `c032b164e047b55c12db813a84383c7ef2baa99b70cdca632750431992c280b1` | 30431 |

（`MAIN_COORDINATION_NOTES.md` 自身的 SHA 见 A-01 修订报告 §3；协调记录不能在自身正文里引用自己的当前 SHA。）

### 仍**未执行**的一项：源码差距

R10 复核的 `src/host/agent-driven/research-template-v2-schema.ts:610-618`（v1 回执缺失时的继续条件）与 `:710-722`（补写 v1 回执的 INSERT 分支）与收窄后的 O-1「不得合成 v1 回执」相抵触。它属**实施票**范围：本轮**未改生产代码**，已作为**实施验收的前置条件**记入 brief A-01.1，并由实施 lane 提案 §11 第 9 项以「**待验收的合同要求**」的形式引用（并链接实施者报告 §6.2 与 §7.3）。addendum 亦要求：实施验收仍须验证各入口在缺预期历史回执时拒绝写入，且正常首建时保留由 shipped v1 迁移建立的回执。

### 边界

本节只是合同文档修订，**不**构成实施完成、NL-010 全项通过、NL-014 人工验收完成或 V1 终验通过；本轮**未**独立复核任何一项，也**不**代签独审结论。复审由 MAIN 另行派发；A-01 与源身份复核两者都通过前，实施闸门保持关闭。

## 71. NL-010 A-01 第五轮独审 R11 PASS 后的合同文档修订（2026-12-10）

本节对应 §70 所述同一 NL-010 任务（task `task_9d117ecc06f5` / dispatch `ctx_be8d4e79780c`；本轮派发 `task_7a446e48d656` / dispatch `ctx_1dec2e57fc8f`）。A-01 的**第五轮独立复核 R11**（`docs/execution/nl-014-consolidated-acceptance/NL010_COVER_A01_CONTRACT_INDEPENDENT_REVIEW_R11.md`，SHA-256 `bcef83f02c469d43338c75413a389c1ede19d8ab1a5379fa2b196939c91aa032`，12728 字节，**写作时点的字节观测值**）对 R10 轮交付的字节给出 **PASS · B=0 / M=0 / m=3**。该结论**属复审方自己**；本节只作事实记录，**不构成**对本轮修订的验收，也不构成任何阶段级 PASS。R11 的三项有界小问题已按清单修订；**v1 回执的实现差距**与**源身份闸门**仍开放。**第六轮独立复核 R12（2026-12-10）给出 PASS · B=0 / M=0 / m=2**（该结论属复审方），其两项有界小问题已按清单修订（本轮修订记录见实施者报告 §10（R13 轮记录））；**复审待安排**：**R13 修订后的字节待复核**——A-01 已被独立复核过六轮，尚未被复核的是 **R13 修订后的当前字节**。

**本轮性质**：只改文档。**未改**生产源码、测试、迁移字节、生成物与源身份清单；**未运行**测试 / Host / 服务 / UI / renderer / 媒体处理；**未触碰**既有 79 秒交付包与 21:43 研究影片；**未提交**、未 push、未动 `main`。

### R11 三项有界小问题的落点

| # | 独审问题 | 落点 |
|---|---|---|
| m1 | 实施者报告 §8.3 的证据清单计数过期 | 实施者报告 §8.3（exit 1 / 26 条 / 22 条一致 / 4 条不一致；**历史清单字节保留**；当前值以 §3 的哈希表为准；补记归档索引核对 exit 0、35/35 OK，并披露先前截断计数） |
| m2 | 预检与 `finally` 外键恢复的归属；矩阵里应区分「合同要求」与「实现差距」 | 实施 lane 提案 §2 第 ① 条与 §2.1；brief A-01.10 阶段矩阵 |
| m3 | brief 把缩写转述标成「User approval, verbatim」 | brief A-01.1（改为**历史摘要**并指向同节下方的溯源备注；该备注与 O-1 的现行范围未改） |

### 本轮改动的文档与 SHA-256（各自最后一次编辑后从磁盘重算）

| 文档 | SHA-256 | 字节 |
|---|---|---|
| `docs/execution/nl-010-services-delivery/NL010_COVER_PRODUCTION_HOST_WIRING_BRIEF.md` | `a17b550ee00b29542ad3ae8636f862f9b055752b9c83c2e3cfff950c36118f9a` | 76842 |
| `docs/execution/nl-010-services-delivery/NL010_COVER_V2_FROZEN_CONTRACT_PROPOSAL.md` | `a344ceb9e6a6601812f4b7ace945c450f19ac5bb5dc52b46ed9b69399469e3f1` | 64398 |
| `docs/execution/nl-010-services-delivery/NL010_COVER_V2_DERIVED_INPUTS_PROPOSAL.md` | `d78977c352af94ddebbeaa56660859de06b99a86cde0ae24ebe8b098de4e330c` | 70207 |
| `docs/execution/nl-010-services-delivery/NL010_COVER_HOST_WIRING_MAIN_FREEZE.md` | `2eaa473a12e61e421bdd996e68574a53f49103f2bbb68da547cc7dc44b1f3113` | 31002 |

（`MAIN_COORDINATION_NOTES.md` 自身的 SHA 见 A-01 修订报告 §3；协调记录不能在自身正文里引用自己的当前 SHA。）
**时点说明**：本表是**当前字节**的快照（每次修订后从磁盘重算）；各轮当时的值保留在 §70 表与历轮复审报告里，两者不可混用。

### 边界

本节只是合同文档修订，**不**构成实施完成、NL-010 全项通过、NL-014 人工验收完成或 V1 终验通过；本轮**未**独立复核任何一项，也**不**代签独审结论；**不宣称 PASS**。复审由 MAIN 另行派发；A-01 与源身份复核两者都通过前，实施闸门保持关闭。

## 72. NL-010 源身份 R12 探针静态独审 HOLD 与冻结（2026-12-10）

独立 Codex 静态复核任务 `task_3713c20c8cd2` / dispatch `ctx_50abe4da0897` 的终态消息 `msg_fe83f0ff83e5` 对 R12 候选给出 **HOLD，探针准入关闭**。复核者未保存独立报告文件；本节仅保存其终态裁定和发现摘要，原始细节以该 Orca 消息为准，不把它改写成实现者自签报告。复核者报告：R12 收据列出的 18 个当前文件哈希、9 个历史 R11 哈希及 11 个设计引用均与磁盘相符；只做源读取、哈希和既存 census JSON 算术，未运行 probe、loader、census 脚本、test、build、Host、媒体或网络。

### 发现摘要与处理决定

| 级别 / 原发现 | 静态复核指出的问题 | 当前决定 |
|---|---|---|
| **BLOCKER B1-1/B1-2** 监督、结算、清理 | oracle 在 snapshot/preflight 前启动且 oracle-child 未被复制入新 root；preflight 问题仍可进入 case loop；oracle/case 超时或子进程组未结算时不能保证不启动后续任务、保留夹具并完成管道/进程组核对；清理对被替换的祖先/叶节点缺乏身份校验；预算、实际资源证据和日志独占预留也不完整。 | 不准入运行；停止逐点补丁，先按一个可证明的完整生命周期边界重画方案。 |
| **BLOCKER B1-3** containment | guard 仅覆盖部分 API、可被路径式 socket/未识别参数绕过，且位于 tsx preload 后；loader worker、native helper 和 oracle 子进程没有同等级边界；spawn 先发生后审计，PATH 仍继承。 | 当前环境无可验证的 OS 级沙箱/网络/树级资源限制，维持硬 NO-GO，不把 API 拦截称为隔离。 |
| **BLOCKER B2-1/B2-3** observer、preflight | observer-free controls 仍要求 observer token；hook 的有效 format/URL 与用例期待混淆；preflight 未验证精确优先级和全部期望字节，失败可能仍启动子进程。 | 需重新定义控制协议和 fail-before-spawn 矩阵；当前 runner 不可用于执行证据。 |
| **BLOCKER B2-2 / MAJOR M3** oracle 与判决完整性 | G01/D13 存在过宽非空判断/缺断言；oracle exit、signal、stderr 与完整有序证据未充分约束；期望缺失、unknown 或 observation-only 可进入错误的汇总路径；报告计数不等于实际结算/裁决。 | 不接受任何当前报告为 source-identity PASS；先把完整 typed evidence 与明确 UNKNOWN/NOT_DECIDABLE 变成封闭协议。 |
| **MAJOR M1/M2** 设计闭包 | D11 的 loaded 解释有 pinned tsx 代码支撑，但设计中 `.mjs`→`.mts` 候选表、实际赢家、format/package scope 描述矛盾；运行时依赖图遍历、条件导出、loader/preload 实际消费已验证字节仍是设计要求而非实现。 | D11 可保留为待验证假设；闭包实现不得由本轮静态设计声称完成。 |
| **MAJOR M3-1/2/3；MINOR m1** 语料和覆盖 | 站点身份/属性/请求类型、X01 入口摘要、oracle reader 唯一性、候选列表全量与顺序、控制成功与主判决拆分等仍不封闭；m1 对 saved census 的来源标签不精确。 | 与上述根因一并冻结，禁止继续以 R13/R14 小修轮次滚动制造“接近通过”印象。 |

R12 修订和本次独审已经构成连续多轮、范围持续扩张的同一探针准入返工。**MAIN 冻结 R12 探针线**：现有 R11/R12 证据原样保留；不再派发 R13 探针补丁，不运行 fixture，不提供 admission token。若未来 NL-010 的明确验收范围仍要求这条探针，须先单独提出一个范围受限的新方案，写清可执行边界/资源约束、可证明的 oracle/结果协议和最多一轮的验收条件，再独立复审；否则将此项作为明确的未完成风险留在集中人验包中，不让它拖住 NL-011 至 NL-014 的其它独立工作。

**本节未**修改 R12 设计、probe、产品代码或测试；未授权下载/执行；未产生阶段 PASS。NL-010 R4 SQLite 写锁后会话授权修复的 8 个生产/测试文件当前哈希与 R4 报告完全一致、相关路径 `git diff` 为空；已有 R4 独立复核的 B0/M0/m1 与 7/7 定点复跑仍覆盖该修复。该结论不能扩展为“Gateway HTTP + 第二进程 SQLite 锁等待 + 会话失效”的单条集成测试已存在；它仍是 R4 复审记录的 MINOR 后续项。

## 73. NL-010 / NL-013 并行返修窗口续派记录（2026-12-10）

本节记录 Orca 编排状态，不代表实现、测试或阶段验收通过。MAIN 对 NL-010 完成票重新运行其相邻的 source-identity 测试，发现 29 项中 1 项失败；另两个 NL-013 窗口仍报告 `liveness=live`、`activity=working`、`terminalState=active`。MAIN 不重复派发活动票，待 Orca 事件唤醒后读取证据。

| 范围 | Orca task / dispatch / terminal | 当前状态与边界 |
|---|---|---|
| NL-010 v1 schema receipt 窄修复 | `task_37ee29c18f64` / `ctx_ed41dd826bc9` / `term_6df22e78-4aab-4a48-941a-34f225eab00e` | 回执称 focused migration test 10/10、source-identity gate exit 0、`tsc --noEmit` exit 0；MAIN 复跑 `tests/agent-driven/integration/research-template-v2-source-identity.test.ts` 得到 28/29，唯一失败是 closure 实测 75、断言仍为 73。该票因此不能整体收口。 |
| NL-010 source-identity closure 计数接缝 | `task_ff73429ce7c7` / `ctx_d29e6755222f` / `term_39f2c50e-b904-4f9e-9ff9-b9574037521c` | 调查 closure=75 与 generator 宣称 covered=77 的精确成员和计数关系；修复仅限恢复冻结 exact-set 合同，不得放宽断言或改迁移语义。要求重跑完整 29 项测试及 source-identity gate，保存 raw 输出和回执。当前 worker 已启动。 |
| NL-013 服务与持久层返修 | `task_954f41c0843d` / `ctx_8a1a6a2585f9` / `term_436ba12c-0b0e-4d93-82c2-15b4ba1c5be4` | 限于 exact replay、不同 payload 冲突、分页游标、写入/重放时会话新鲜度、扩展回执祖先指纹绑定和 COMMIT 前校验；MAIN 最后检查仍为 live/working。不得扩展到 UI、合同、章节事实、registry/schema/MCP 版本或其他 lane。 |
| NL-013 M5 工作台接线返修 | `task_452ad195420c` / `ctx_4c37776c80ac` / `term_3ec1e400-b5fc-49ae-a826-ca1d492e981b` | 限于 M5 组件挂载、当前预览选择及半开帧区间、项目/Run 切换、过期/解决/重开/加载更多交互、封闭 DTO 与嵌套身份一致性；MAIN 最后检查仍为 live/working。不得更改后端服务、registry/schema/MCP 或 NL-010 source。 |

### MAIN 集成与裁决边界

- NL-010 用户批准仅覆盖缺失时补齐精确 v1 template/history 行；不授权合成缺失 v1 schema receipt。R12 source-identity probe 的 HOLD/冻结见 §72，禁止运行。
- NL-010 migration 票的 10/10 与身份门 exit 0 是窄证据；source-identity 独立测试 28/29 是 MAIN 新复跑结果，仍需 closure follow-up 后重验，不能把两者合并描述为全绿。
- NL-013 三票分别有独立写入边界；完成后 MAIN 核对实际 diff、raw test exit 和回执，再安排未参与者独立复核。自述不能代替独审或 Host/MCP 端到端证据。
- NL-013 D-05/D-06 人审 authority 时序仍待用户裁决：先提交为可恢复工作版本再生成 package/gate，或修订冻结合同以支持以不可变候选 ID/hash 锚定提交前审阅。未收到回复前，不擅改冻结合同。
- 79 秒已交付成片与证据保持不变；本轮不触发全片重渲染，也不宣称 NL-010、NL-013、NL-014 或 V1 PASS。

## 74. NL-010 窄修复独立复验与 NL-013 集成独审派发（2026-12-10）

### NL-010 · 两项相邻聚焦证据已在当前树独立复跑

MAIN 直接核对 NL-010 v2 migration 源码：缺失 `research_template_schema_receipt` 在查询后以 `RESEARCH_V1_BASELINE_ABSENT` 立即拒绝，位置先于 `sealBackup(...)`、`PRAGMA foreign_keys=OFF` 和 `BEGIN IMMEDIATE`；v1 回执 INSERT 分支已移除，已批准的 v1 template/history 行补齐与字段验证仍保留。实际复跑：

| 命令 | 结果 |
|---|---|
| `pnpm exec vitest run --config vitest.config.ts tests/agent-driven/integration/research-template-v2-schema.test.ts` | **10/10，EXIT 0** |
| `pnpm exec vitest run --config vitest.config.ts tests/agent-driven/integration/research-template-v2-source-identity.test.ts` | **29/29，EXIT 0**；闭包 75、精确集合断言通过 |
| `pnpm check:research-v2-source-identity` | **EXIT 0**；身份 `aaab316f7308064ab94d3534c185fcd90881550852033236951b10dea35be4e5`，77 covered entries |

闭包计数 follow-up `task_ff73429ce7c7` 仅修改源身份测试里的冻结闭包数量与解释注释；清单、identity pin、SQL、retained superset、exclusion 和 closure 成员均未动。77 项构成是 75 个 runtime closure + 1 个 named retained implementation + 1 个独立计入 manifest 的 SQL。其余 NL-010 全阶段、R12 探针、Host 路径和独立代码审查仍未由上述窄证据证明。

### NL-013 · 实现票完成，集成独审待回

- 工作台票 `task_452ad195420c` / `ctx_4c37776c80ac`：回执称定点 UI 103 passed、切片 `tsc` exit 0；闭合 DTO、M5 挂载、章节/镜头反馈、半开区间、翻页与草稿入口由现有 API 构造。其明确限制包括没有真实 Host/MCP/SQLite 链路，created 投影空 snapshot 及 Host 游标问题未解决，作者/owner 的 resolve 授权尚未验证。
- 服务/存储票 `task_954f41c0843d` / `ctx_8a1a6a2585f9`：回执称工作流测试 11 例、隔离与全树 typecheck 均 exit 0；包含重放顺序、排他游标、会话再校验、收据祖先 fingerprint 与 COMMIT 前验证。其明确限制包括个人/研究/研究 v2 三种祖先链没有实测，只测 base-only；HTTP 路由、真实网关撤销与 `created_by` 授权语义未验证。
- 未参与 Codex 综合审查已派发：`task_bf906df362c8` / dispatch `ctx_0594666e0a68` / terminal `term_8b6f4284-83d2-40c0-8522-f29e3590a819`，报告目标 `docs/execution/nl-014-consolidated-acceptance/NL013_D05_D06_INTEGRATED_INDEPENDENT_REVIEW_R1.md`。要求逐项复核 prior B1/B2/B3、MAJOR 1–8 与跨层行为；只允许读代码、合同、回执及两个窄测试，禁止写生产/测试代码或跑全量/build/Host/media。MAIN 未把两张实现票的自述等同阶段通过。

### 仍未闭合的 NL-013 门槛

1. ReviewPackage/RunGate 的章节 authority 时序，仍待用户在“先成为可恢复工作版本后审阅”与“冻结候选 ID/hash 支持提交前审阅”之间裁决。
2. `nl013-chapter-facts.ts` 的完整脚本与首章快照 storyboard 绑定及章节分段事实仍未修。
3. adapter 的 refusal/reason 与空 snapshot 语义仍需独立核验。
4. registry/schema/Host/MCP 对新合同版本的白名单接线仍未证明。
5. 真实 Host/HTTP/MCP/SQLite 写入、重开读回、重放与路由端到端证据仍缺。
6. NL-013 独立集成审查未返回；本文不声明 NL-013 PASS、NL-014 ready 或 V1 PASS。

## 75. NL-011 H5 只读准备审计与 NL-013 独立综合复审派发（2026-12-10）

MAIN 已并行派发两项不同用途的工作，均未授权写生产代码或执行重型本机任务：

| 范围 | task / dispatch / terminal | 约束与输出 |
|---|---|---|
| NL-013 D-05/D-06 未参与者综合独立复审 | `task_bf906df362c8` / `ctx_0594666e0a68` / `term_8b6f4284-83d2-40c0-8522-f29e3590a819`（Codex） | 对照冻结合同、前轮独审与两份修复回执，逐项复核 prior B1/B2/B3、MAJOR 1–8、跨层身份/会话/分页/快照/章节事实/注册版本/Host-MCP-SQLite证据。只读生产/测试；最多跑两项已指名的窄套件；唯一写入为 `NL013_D05_D06_INTEGRATED_INDEPENDENT_REVIEW_R1.md`。 |
| NL-011 H5 readiness 只读准备 | `task_8eed6150996b` / `ctx_853c623ee4f4` / `term_db07df21-4819-489d-aa4a-155d3dd94973`（Claude） | 核对 R10 回执、计划、原始证据及当前共享树稳定条件；给出是否可安全准备 unsigned H5、前置条件、最小下一票与证据清单。禁止测试、build、capture、freeze、sign、Host/media 或修改源/旧证据；唯一输出为 `NL011_H5_PREP_READINESS_R1.md`。 |

当前仍不允许 NL-011 在混合/未定版共享工作树上 capture/freeze/sign；此只读审计不等于 H5 candidate，也不等于 NL-011 PASS。当前总体验收入口仍待 NL-014 完成后集中生成；不增加逐阶段人工验收门。

## 76. NL-010 实现窄复核派发（2026-12-10）

未参与 NL-010 A-01 实施的 Codex 独立复核已派发：`task_b5e31e22301b` / dispatch `ctx_6e80d224a225` / terminal `term_0719904b-38a4-4d4f-8374-651ea3d81192`。审查只读核对 O-1 原始裁决、R13 合同、缺失 v1 receipt fail-before-write、已批准 v1 template/history 行边界、零写回归和闭包/manifest 身份；仅允许两项已跑过的窄测试与 source-identity check 门用于复现 concerns。唯一可写目标为 `NL010_V2_MISSING_RECEIPT_GUARD_INDEPENDENT_REVIEW.md`；禁止改源/测试、跑全量/build/Host/R12 probe/render/media。该复核尚未返回，不把当前 MAIN 定点复跑等同独立结论。

## 77. NL-010 窄实现独审及 NL-013 两项缺口的下一步（2026-12-10）

### NL-010 · 实现窄独审通过，阶段结论保持开放

未参与实现的 Codex 报告 `NL010_V2_MISSING_RECEIPT_GUARD_INDEPENDENT_REVIEW.md` 给出窄范围 **PASS / B0 / M0 / m3**。它核对了 O-1 原始问答、候选字节、回执、直接迁移顺序、零写回归、Option A 行基线及 77-entry identity manifest。三项 MINOR：测试逻辑快照/目录文件名检查不足以证明底层 DB/sidecar/transient files 的字节绝对不变；worker 回执把 Host v1 入口的早期错误归因描述不精确；两份回执对闭包子断言首次被触及的回合记载不精确。审查明确不证明 Host 启动、NL-010 全阶段、R12 probe、全量生产套件/build、NL-014 或 V1。

### NL-013 · B4 与 B3 部分可并行的 UI 修复

Claude UI 返修票已派发：`task_65725137a1df` / dispatch `ctx_bbca4e4de128` / terminal `term_832f4567-9532-4003-ae43-7883fe01fc65`。范围是合法整镜/整场 target 的可选 frame offset wire 解码及范围校验（审查 B4），以及目录组件对未归属但合法的段/镜头/场景目标的可达性（B3 余项）；写集只限浏览器 DTO/组件/聚焦 UI 测试和新回执，不碰 Host/service/schema/registry/MCP。

### NL-013 · 既有 v1 feedback schema 升级设计调查

Claude 只读设计票已派发：`task_2935f443d4ec` / dispatch `ctx_a9088997386a` / terminal `term_32c8997b-3c2c-49a7-a097-de16ea636d9b`。目标是查清 v1 创建的 feedback extension receipt 如何在 Host 先升级 research template 到 v2 后仍可验证；只可产出设计报告，不改代码、合同或数据库，不跑测试。此结果用于 MAIN 决定是否可以无歧义地开实施票。

### 当前阶段边界

NL-013 综合审查 R1 的集成结论为 fail；B1/B2 OPEN、B3 PARTIAL，MAJOR 1/6 OPEN、2/3/4/5/7 PARTIAL、8 NOT EVIDENCED，并新报 B4（整镜/整场浏览器解码拒绝）与 B5（v1→v2 extension receipt 升级启动失败）两个 blocker。B4 已进入 UI 修复，B5 先设计调查。ReviewPackage/RunGate authority 和两章 producer source partition 仍未解决；一个既往用户裁决请求未获回复，不擅自选择。NL-013、NL-014、V1 均未通过。

## 78. NL-010 R3、NL-011 H5 准备与 NL-013 B4/B5/M6 接续（2026-12-11）

本节是 MAIN 的当前接续记录，不构成 NL-010、NL-011、NL-013、NL-014 或 V1 阶段通过，也不宣布 H5 窗口已开。

### NL-010

R3 独审所指「真实 SQLite 写锁等待期间会话授权失效，仍可能发出提交 POST」已由 R4 修复并独立窄复核：事务拿到 `BEGIN IMMEDIATE` 写锁后、意图插入前再验授权；POST 前无 `await` 再验一次；真实第二进程持锁用例覆盖到期拒绝及有效授权阳性对照。协调记录 §7 记载 R4 独立复核 B0/M0/m1，7/7 定点复跑通过。它仍不证明 Gateway HTTP 与第二进程 SQLite 等待在一条集成用例内相连，且不代表 NL-010 全项通过。

### NL-011 H5 准备

Claude 已完成只读准备改动，唯一代码路径为 `docs/execution/nl-011-queue-recovery/nl011-v2-prep-coherence.py`，新增声明为 `NL011_H5_INPUT_DECLARATION_R1.md`。前者从 `nl011-v2-freeze.ts` 的单一 `REQUIRED_CLOSURE_FILES` 定义解析 26 个唯一路径，解析不明即退出 2；比较循环与 0/1/2 语义保持。MAIN 的只读复核通过 `python3 -B` 独立读取同一源并断言 26 项唯一（exit 0）。

输入声明是稳定范围/判据/权限的提案，不是 MAIN 的开窗宣告。H5 稳定范围包括整个 `src/`；NL-013 M6 修复任务仍在写该范围，故目前不得开 NL-011 稳定窗口，不得跑其聚焦测试矩阵、typecheck/变异、prepare、capture、freeze、sign 或 EXECUTE。等 M6 票结清并逐项核对稳定范围之后，MAIN 再决定是否开窗；这不是要求用户阶段人验。

### NL-013 B4 / B5 / M6

- **B4 窄缺口已关闭**：浏览器 DTO 对 shot/scene offset 两端分别可选，读回不推导缺席端点，显式区间仍受校验。MAIN 独立复跑 `pnpm exec vitest run --config vitest.config.ts tests/agent-driven/product/observation-ui.test.tsx tests/agent-driven/product/feedback-contract.test.ts tests/agent-driven/integration/nl013-feedback-single-offset.test.ts`：3 files / 129 tests / exit 0。真实 SQLite-backed service 回归涵盖 shot start-only、shot end-only、scene start-only；scene end-only 由共享 Host 默认解析实现与浏览器 DTO 路径覆盖。未做真实 Host/HTTP/MCP 启动验收。
- 未参与 R1 复审者 Codex 的 R2 独立复审为 **B0/M1/m2**，确认 B4 在该窄范围关闭；报告 `NL013_B3_B4_REPAIR_INDEPENDENT_REVIEW_R2.md`，SHA-256 `3a032f426f4d041eb74d5fdf89b0c2bef5a28f31c10a51662ea3eb9dec044382`。R1 的 MAJOR 7 身份/投影语义问题及两个 UI minor 仍开放；B3 的真实项目/Run 流程缺口仍开放。
- **B5 v1→v2 immutable receipt 窄修复已独立确认**：Codex R1 为 B0/M1/m1，确认旧 receipt 可在 research v2 升级与 reopen 后验证且原八列不变；迁移回执不重写。报告 `NL013_B5_M6_REPAIR_INDEPENDENT_REVIEW_R1.md`，SHA-256 `2f5a580702275320a9a3adadff9c912d1c708334369a9a815b55cc5ddb664463`。
- **M6 仍开放**：精确版本 allowlist、历史 registry 字节与加法路由核对成立，但 Codex 用生产 `createHostApplicationPorts` 和 stub fetch 发现 unsupported version 在本地 `Instance` enum 校验早于 handshake，被错误映射为 `INTERNAL_ERROR`。Claude follow-up `task_e322115ea40f` / dispatch `ctx_507f0737a4c0` 正在修复并增加 production-adapter MCP 回归；要求正确 `CAPABILITY_UNAVAILABLE` 且拒绝发生在非 instance 路由 dispatch 之前。MAJOR 8 的真实 Host HTTP/MCP 接受证据仍未取得。

### 当前执行边界

79 秒历史交付和既有冻结证据保留。B4/B5 窄结论不可外推为 NL-013 或 NL-014 PASS。当前活跃代码票是 M6 的上述 follow-up；H5 及其输入范围在该票结束前保持关闭。下一步先审查 M6 回执与生产适配器回归，再评估 NL-013 的其他未解 blocker 和 H5 稳定窗口条件；不重复运行无关重型任务，不在本节打开人工验收包。

## 79. NL-013 M6/M7 窄复核与 NL-011 H5 R11 稳定窗口（2026-12-11）

本节记录交接后完成的窄证据，不替代 NL-013 综合审查，不声明 NL-010、NL-011、NL-013、NL-014 或 V1 PASS。

### NL-013 · M6 与 MAJOR 7

- M6 R2 production handshake 修复和未参与 Codex R2 独立复核回执已由 Orca 收到。复核范围结论 B0/M0/m1；剩余 minor 是回归断言没有逐字段核验 `retryable`/`http_status`，以及无效 JSON 字符串 fixture 的代表性不足。Host 正式路由验收 MAJOR 8 仍未证明。
- M7 `task_574138d684fd` / `ctx_9e65a9ac4cd9` 已成功：`readSegment` 拒绝 `end_frame_exclusive <= start_frame`；feedback.create 结果必须 unresolved；feedback.resolve 结果必须 resolved。B4 的 optional shot/scene offsets 保持不变。实现回执 `NL013_MAJOR7_CLIENT_CONTRACT_DEFECTS_REPAIR_RECEIPT.md` SHA `b71d31e2326480a5455fecc969f5d1313c92ae9bb112b581d73b3c25db7d997a`。
- MAIN 独立检查源代码、测试与回执，复跑 `feedback-contract.test.ts` + `agent-workbench-client-feedback.test.ts`，31/31 pass。窄复核报告 `NL013_MAJOR7_CLIENT_CONTRACT_INDEPENDENT_REVIEW.md` SHA `82fe48f53232fd1bc103a1f5269d05542c97fd1eec239db822fcdaa57dadeec9`；票内 B0/M0/m0。该结论不外推到 Host/MCP/SQLite 或 MAJOR 8。
- NL-013 综合审查 R1 的 B1/B2/B3、MAJOR 1–6 与 MAJOR 8 等待处理。B2 设计指出两章正式样本 profile 尚未被本工作树内的文件证据识别；31 项 UI/client 测试不能替代。D-05/D-06 authority 时序决策仍未有明确冻结记录，MAIN 未擅自改合同。

### NL-011 · H5 R11 验证

- Orca Run 清单与 agent inventory 未见其他运行中的 Narralens worker；MAIN 宣布一次只读稳定输入窗口并序列运行，不与渲染/GPU任务并发。
- H5 R11 稳定窗口：2026-12-11 00:50:34–00:53:04 +08:00。范围按 H5 输入声明为 622 个路径，包含 26 个 `REQUIRED_CLOSURE_FILES`；开关原始 `git status` 10,534 字节相同，逐文件 manifest 623 行相同。窗口内 11 项聚焦测试 147/147 pass；driver/root 两个 `tsc --noEmit` 均 exit 0。
- 82 项 guard mutation 安排在稳定窗口关闭后执行，82/82 目标测试按预期变红（每项子测试 exit 1），82/82 restore=true，归因 exact，0 个问题，顶层 failures=[]。变异后路径、status 与开窗清单完全一致。
- R11 回执 `docs/execution/nl-011-queue-recovery/NL011_V2_HOST_DRIVER_CONTENTION_ROUND11_RECEIPT.md` SHA `8f67c608e9c7f422d68e834f90e6967015026e19e65fa851dec886ca72f81fb0`。证据清单 `round11-evidence/SHA256SUMS.txt` SHA `590e57ab206ed796bb854b67f5a8530f08b1f017b36d7db98506f379784057e8`；197/197 files verified。
- R11 仅完成 H5 C1/C2 的本轮稳定输入验证（C3 同源闭包此前已核对）；**没有**构造 candidate、prepare/capture/freeze/sign/EXECUTE，也没有声明 H5/NL-011 PASS。h4 现场与已消费 EXECUTE 未动。

### 接续动作

1. 将 NL-013 剩余 blocker 转成互不重叠的实施票；Claude 实施，MAIN 在回执后复跑接缝并独审。优先处理两章 producer source facts 和真实 Host 路由验收缺口。
2. 对 D-05/D-06 的 profile 与 authority timing 先查 NL-007 实际 artefact、baseline 和 frozen contract；若确需改变既冻结的审批权威或数据版本策略，再向用户提出单一具体决策。
3. H5 candidate 构造保持未启动；后续若需要，另按候选路径授权与独立 freeze 门槛处理。

## 80. NL-007 样本类型的证据核对（2026-12-11）

为解决 §79 提到的 NL-013 B2 profile 疑问，MAIN 只读核对了 canonical 文档根 `/mnt/c/workspace/videoworkline/Narralens` 中 NL-007 的冻结人工回执、输入大纲和运行包。回执 `docs/execution/nl-007-personal-v1/acceptance/HUMAN_REVIEW_RECEIPT.json` 明确记载验收范围为“个人本地双主题制作、审改、重开与再导出工作流”；该项交付使用 `personal-short-film` profile。输入 `docs/execution/nl-007-personal-v1/inputs/outline.json` 有六个 `sections`，最终审片回执绑定两份交付快照；但六个 outline section 不等于 producer 声明的 chapter partition，且正式 sample/pmi review package 的 `chapter_id` 均为 null。

因此，“NL-007 是个人 profile”已由人工回执和运行事实确认；但现有证据**没有**证明冻结 B2 §6.1 所称“NL-007 两章正式 snapshot”实际包含两个 producer-declared chapter。不得把六个 section 按位置并成两章，也不得直接套用 research profile 的 `first_chapter_paragraph_ids`。B2 实施前须从被引用的真实 committed snapshot / Host run facts 确认两章 partition；若根本不存在两章，则应在冻结合同层明确以同一真实 personal snapshot 的显式两章 fixture 作为验收输入，或者修订该验收样本名称与合同，并完成独立复审。此记录仅澄清证据，不修改产品合同或宣称 B2 已关闭。

## 81. NL-013 剩余开放项并行推进（2026-12-11）

按“实施与复核分离、资源重任务串行”原则，MAIN 在同一 Run 内启动以下互不冲突任务。所有 start receipt 均为 `ready`；当前均为只读审计或窄代码票，未启动 Host/browser/media/render/GPU：

| 事项 | Task / Dispatch | Agent | 唯一输出 / 写集 |
|---|---|---|---|
| B2 · NL-007 双章 producer partition 证据 | `task_0b91a35157a2` / `ctx_cd1f7fe4358e` | Claude | 只读复核；唯一报告 `NL013_B2_PROFILE_EVIDENCE_INDEPENDENT_REVIEW_R1.md` |
| MAJOR 8 · Host 验收最小链路 | `task_be6f7f4525b3` / `ctx_5dcdcc129274` | Codex | 只读复核；唯一报告 `NL013_MAJOR8_HOST_ACCEPTANCE_READINESS_INDEPENDENT_REVIEW_R1.md` |
| MAJOR 1 · refusal/stale projection | `task_a7b21e97bddc` / `ctx_1c956b54fe92` | Claude | feedback service/facts provider 与窄测试；唯一实现回执 `NL013_M1_REFUSAL_PROJECTION_REPAIR_RECEIPT.md` |
| MAJOR 2 · 工作台 exact idempotent replay | `task_6823fb544ac7` / `ctx_53218aa7b557` | Claude | FeedbackAnchorPanel 与独立窄测试；唯一实现回执 `NL013_M2_UI_IDEMPOTENT_REPLAY_REPAIR_RECEIPT.md` |

另有历史 NL-011 mutation evidence 独审 `task_0c906d17b678` / `ctx_2e5cd93b20a6` 仍为 `dispatched`，`worker-show` 显示 `liveness=unverifiable`、`identity_changed`；MAIN 不将其当作已退出，也未发送重复票或重派。其未归因证据问题不能阻止 B2/M1/M2/MAJOR8 readiness 的独立工作。待 Orca 回执唤醒后，逐票核对结果、变更哈希与对应的窄证据；不把单票结论外推成 NL-013/NL-014/V1 PASS。

## 82. NL-013 B2 样本权威纠正（2026-12-11）

NL-013 MAJOR 8 readiness 与独立 B2 证据审查均确认：冻结 §6.1 把真实样本误标为“NL-007 两章”；NL-007 是 personal-short-film 双主题项目，不含 chapter partition。另有 NL-005/NL-006 六章研究片，正式来源明确列出 c01–c06、43 段，但旧 RunScope 仅声明首章，不能直接充当完整生产分区权威。

MAIN 选择不缩小用例：将活动验收样本改为从 NL-005/NL-006 六章研究片正式素材建立的隔离 owner acceptance project，目标仍为真实 Host 中定位 c02 paragraph/shot 并创建反馈；NL-007 仅保留为个人工作流历史回归控制。该替换要求完整六章 membership 由生产者明确声明、与同一待提交计划/脚本/分镜内容摘要及 committed snapshot 绑定；不得按 outline 顺序推章、不得由 `first_chapter_paragraph_ids` 外推其余章节、不得把测试 helper 当生产事实。

此为对错误样本引用的版本化合同纠正，不代表章节功能、真实 Host 路径或阶段验收通过。完整决策及隔离 root / provenance / supersession 约束见 `NL013_B2_SAMPLE_AUTHORITY_DECISION_R2.md`，SHA-256 `afbd523362b305d44a90cb81cbc6a95daf6804a1a02264a762b476b28722267e`。未参与者合同复审 R2 为 B0/M0/m0；精确来源 pin、完整 43 个 ID 与可执行隔离门均与当前字节一致。该复审只关闭样本合同决策自身，不证明生产 partition 或真实 Host 行为。原基线字节保持冻结，后续通过 additive supersession 更新矩阵并保留旧 hash。

## 83. NL-013 MAJOR 1 / MAJOR 2 修复回执与 MAIN 接缝复验（2026-12-11）

两个互不冲突的 Claude 票已完成：

- MAJOR 1 refusal/stale projection：`NL013_M1_REFUSAL_PROJECTION_REPAIR_RECEIPT.md`，实现限定在 `nl013-feedback-service.ts` 与 `nl013-chapter-facts.ts`；新增生产服务/事实准备接缝回归，覆盖闭集拒绝原因、无真实 commit 不造空/零身份、header 与 facts 身份绑定、指针移动后重取及 source failure/refusal 与 Host error 区分。工单记录 31/31 聚焦测试、tsc exit 0、4 项前修复变异变红。实际 Host/HTTP/MCP 未跑。
- MAJOR 2 UI exact replay：`NL013_M2_UI_IDEMPOTENT_REPLAY_REPAIR_RECEIPT.md`，工作台保留 immutable pending request，网络结果不明时按原 request/key/body/source digest/snapshot/revision 重放；intent 改变或 Host 明确答复才开始新操作；null 与空串有不同幂等身份。工单记录新回归 5/5、既有 UI 107/107、tsc exit 0、2 项旧规则变异变红。服务端 MAJOR 2 和真实 Host 仍未关闭。

MAIN 逐文件核对两份回执的 source/test SHA 与当前字节一致，并仅重跑接缝范围：`npx vitest run --config vitest.config.ts tests/agent-driven/integration/nl013-feedback-refusal-projection.test.ts tests/agent-driven/integration/nl013-feedback-workflow.test.ts tests/agent-driven/integration/nl013-feedback-single-offset.test.ts tests/agent-driven/product/feedback-idempotent-replay.test.tsx tests/agent-driven/product/observation-ui.test.tsx`，5 files / 143 tests / exit 0；随后 `npx tsc --noEmit -p tsconfig.json` exit 0。未运行完整 suite/build/Host/browser/MCP/media/render，不触碰 NL-007/六章源工程与其数据库。独立实现复审第一轮为 B0/M1/m2，发现 M2 5xx pending 清理为 MAJOR，另有 M1 错误分类范围和二次指针移动两个 minor；详细依据与票据见 §84。故两个初始实现票均未由 MAIN 独立关闭。NL-013 MAJOR 8、B1–B3、MAJOR 3–7、NL-014 与 V1 均保持开放。

## 84. NL-013 MAJOR 1/2 独立复审与二次返修票（2026-12-11）

未参与实现者只读复审 MAJOR 1/2 后结论为 **BLOCKER=0 / MAJOR=1 / MINOR=2**：

- **M2 MAJOR**：`FeedbackAnchorPanel` 把所有 `GatewayApiError` 当作确定终态并丢弃 pending command；GatewayApiClient 把所有非 2xx 响应包装为该类，而 503/5xx 可能发生在写入已经提交之后。随后新 key 重试可重复创建意见/解决事件。原测试没有覆盖 503/5xx post-commit 回应。
- **M1 minor**：生产 facts provider 仍按过宽错误码把未知 `NOT_FOUND`/`REVISION_CONFLICT`/`CAPABILITY_UNAVAILABLE` 与多数 closure 错误映射成 source refusal，可能隐藏 Host/lease 故障；且仅一次重试后第二次指针移动可能使旧 index 被当 current。
- release 代码在生产 provider 的 acquisition failure/read failure/success 分支有清理逻辑，但现有 tests 的 provider.release 是 no-op，真实 Host 生命周期仍未证明。

MAIN 已通过 Orca 原票 follow-up 启动两个互不冲突 Claude 修复：M2 `task_345d83aec1fd` / `ctx_0a904fdf7c20`，仅工作台组件、其独立测试与 receipt；M1 `task_5df8383c3c0f` / `ctx_6fc839013656`，仅 facts/service、窄测试与 receipt。M2 要求 post-commit 503 create 与 5xx resolve 同 key 重放；M1 要求只映射确证的精确源错误、对未知/lease lifecycle 错误 fail closed，并在有限重试后仍指针不一致时释放 facts 后报 `REVISION_CONFLICT`。两票均未执行 Host/browser/render/full-suite，等待 Orca 回执。NL-013 MAJOR 1/2 保持 OPEN，禁止按首轮绿色测试宣称关闭。

## 85. NL-013 MAJOR 2 第二轮 UI 修复与 MAIN 独立接缝复核（2026-12-11）

M2 follow-up `task_345d83aec1fd` / `ctx_0a904fdf7c20` 已回报 `succeeded`。实现仅将合同明确保证写入前拒绝的 `INVALID_REQUEST`、`UNAUTHORIZED`、`NOT_FOUND`、`REVISION_CONFLICT` 视为可清除 pending 的终态；所有 5xx 与其余未知结果保留不可变原 request，重试沿用同一 key/body/source identity。新增测试模拟 fact 与幂等 receipt 已提交后返回 500/502/503/504，并覆盖 create、resolve、事务前拒绝与 `IDEMPOTENCY_CONFLICT`。

MAIN 独立读取当前组件与测试，并实际重跑 `npx vitest run --config vitest.config.ts tests/agent-driven/product/feedback-idempotent-replay.test.tsx`：1 file / 17 tests / exit 0。组件、测试、receipt SHA 与回执一致：`5f9d028056d6b04d50e36405a96c4f5f7faa1d26e11cd042b92efbfb58cdcb4f`、`0f4851df0fff8eb40baee36e2d9bc947f98dd6bc21a4f4ef36d93e0e31aa5544`、`1f10ff8ce9ea1b2a58025b07889dfac5cb942c3ba632c5532fec860cf2400d56`。该窄结果只支持 UI exact-replay 接缝；服务 MAJOR 2、真实 Host MAJOR 8、NL-013/NL-014/V1 仍未关闭。M1 仍在返修服务/facts 文件，MAIN 暂不基于其临时共享状态跑集成复验。未提交或推送。

## 86. NL-013 MAJOR 1 第二轮返修与 MAIN 独立接缝复核（2026-12-11）

M1 follow-up `task_5df8383c3c0f` / `ctx_6fc839013656` 已回报 `succeeded`。返修将源拒绝归因收窄到生产权威中有确切依据的 code/message 对；其余同码未知信息、Host 路径/资源错误和 lease lifecycle 错误原对象向上抛出。有限重取后再次核对 active pointer；仍不一致则释放本次 facts lease 并报 `REVISION_CONFLICT`，不返回旧 index。

MAIN 核对回执中的三份文件 hash 与当前字节一致，并独立运行 `npx vitest run --config vitest.config.ts tests/agent-driven/integration/nl013-feedback-refusal-projection.test.ts`：1 file / 18 tests / exit 0；另独立运行 `npx tsc --noEmit -p tsconfig.json`：exit 0。SHA-256：service `f590b1fc542147e30efc7432bdc162953e5e113219b8fb488db56a7233b011b1`，facts `cfaf37d8df71973c245b8ddabc5160a55c56c4906ee858425deceda0e2e8fee0`，test `63bfdf00d89b2b9b493b077caa239683bc1a570e565be010d9c31d92340e054a`，receipt `3e64e5675f12056b6a52f60ba0da8d44809dbc74b0d706c137b70c080e74a31e`。结论仅支持 M1 对应的窄服务/facts 接缝及其 R1 两项 minor 修复；真实 Host lease/route/MCP/browser 仍属 MAJOR 8，未证全链路。其他 R1 findings、NL-013、NL-014、V1 均未通过。未提交或推送。

## 87. NL-013 MAJOR 1/2 接缝组合复验与 B2 R1 计划审查（2026-12-11）

M1/M2 当前接缝组合由 MAIN 独立重跑：`npx vitest run --config vitest.config.ts tests/agent-driven/integration/nl013-feedback-refusal-projection.test.ts tests/agent-driven/integration/nl013-feedback-workflow.test.ts tests/agent-driven/integration/nl013-feedback-single-offset.test.ts tests/agent-driven/product/feedback-idempotent-replay.test.tsx tests/agent-driven/product/observation-ui.test.tsx`，5 files / 161 tests / exit 0；`npx tsc --noEmit -p tsconfig.json` exit 0。此证据支持 M1 refusal/stale projection 与 M2 workbench exact replay 的窄合同接缝，不支持真实 Host/HTTP/MCP/重启/浏览器或 NL-013 阶段通过。

B2 只读实施计划 R1 `NL013_B2_PRODUCER_PARTITION_IMPLEMENTATION_PLAN_R1.md`（SHA `aaa504ae341b23042fe794b6f64c86c6f69ae875db9a30a68f2259cbab513058`）由 Claude `task_d056942a3348` / `ctx_fa84b86a6b3a` 完成。MAIN 核实三个原始脚本/分镜/人工范围 SHA 与 R2 决策一致；计划完整列出 c01–c06 的 43 个显式 paragraph IDs、完整生产调用链、兼容矩阵、隔离票界和 Host 写入前门。其全文明确为 PLAN ONLY，未执行测试或 Host 操作，且承认 445 路径 dirty shared WIP 及 M1 文件 untracked 风险。

计划 §6.4 将合同版本留给 MAIN。MAIN 决定新增精确协商值 `cp-a0-r4+research-partition-v1` 作为 `cp-a0-r4+research-v1` 的 additive extension，保留旧版本和不含 partition 的旧行为，新增版本必须在 RunPrepare 前完成 Host 能力协商。理由与实现约束见 `NL013_B2_CONTRACT_VERSION_DECISION_R1.md`（SHA `0be8421afa9f556bf80a49acaea4a412ab56f504d301dc2a96d3b52d8c1172eb`）。已要求原作者只读修订计划为 R2，补齐 Instance/schema、facade allowlist、Host instance producer、所有 research-v1 消费者及协商兼容测试；未开始代码实施。待 R2 回来后再冻结票界，B2 仍 OPEN。

## 88. NL-013 MAJOR 4 返修与 B2 协商计划 R2 在途

为避免与 B2 的事实读适配器重叠，MAIN 将 MAJOR 4 分配给 Claude `task_323d08bc758a` / `ctx_6534b549625b` / `term_af917220-24ab-48d3-bcb4-179f2284f3e0`，范围限定服务与聚焦 integration test。票据 `NL013_M4_SESSION_AUTHOR_REPLAY_REPAIR_TICKET_R1.md` SHA `774420c0cf0de6ca3350068127595da453a60feae15d0999ecc7a4d1b3e769cc` 要求：SQLite 写锁等待后、receipt 可见前重新校验 session；create 两个 receipt 命中分支和 resolve receipt 分支都覆盖；replay 同时绑定 digest 与 principal；resolve 校验 `created_by`；对照覆盖合法作者、无效会话、异主 exact replay 和零写入。不得触碰 B2 reader、Host/browser/MCP/render 或历史样本。当前等待回执。

B2 计划作者已收到 R2 修订指令（follow-up task `task_528b0218b721` / dispatch `ctx_ad59f71b7777`），要求将 MAIN 的 `research-partition-v1` 决策落实为精确文件和测试边界；此项只读文档，不与 M4 代码写集重叠。现有 unassigned-target UI 代码/测试已在本工作树中，且包含「无章节仍可选段/镜头/场景并提交反馈」的案例；它属于 B3 的窄 UI 子范围，已有 5-file/161-test MAIN 复验覆盖，但不代表 B3 的完整创建工程/真实 M5 流程已关闭。

## 89. NL-013 MAJOR 4 修复回执与 MAIN 独立复验（2026-12-11）

Claude `task_323d08bc758a` / `ctx_6534b549625b` 已完成 M4。服务在三处 receipt 读取事务中都于 BEGIN IMMEDIATE 获锁后、读 receipt 前重新校验 session；receipt replay 绑定 principal 与 request digest；resolve 另核验 feedback `created_by`。实现回执 `NL013_M4_SESSION_AUTHOR_REPLAY_REPAIR_RECEIPT_R1.md` SHA `b42572dded3ebde3ae6dc7afbb2bfc73566a22d6372a78e601306d4cc36a789c`，service `becb082d90b8c6f3670c4c64c6b1d5edfb1807c1ef52e2f5d242f8b84900c215`，测试 `42af267c81b79447878a44ad8106b76445c5c633aca8a3bbeddff75ebd467810`。

MAIN 独立复跑 5 个直接相关 suite：5 files / 66 tests / exit 0；`npx tsc --noEmit -p tsconfig.json` exit 0。报告中的五项针对性 mutation 均精确打红。限制：这只证明真实 service/storage/SQLite 的窄接缝；未跑 Host/HTTP/MCP/browser 或全量套件。create race 的可控暂停位于 facts provider 的 await，而不是 preparation 结束后的异步 seam；测试证明 session 在等待 SQLite 写锁期间失效后的事务分支，但 production 两 owner 路径仍需 Host 验收覆盖。M4 不能据此关闭 MAJOR 8、NL-013 或阶段门。

## 90. NL-013 B2 合同冻结守卫完成；T-A1 与 R3 并行（2026-12-11）

MAIN 裁决 C-1/C-2 采用精确 contract-version allowlist 与 `ResearchInputs` 唯一可加 `chapter_partition` 的 field-level 守卫；C-3 规定源码稳定后 source manifest v4→v5、保留 v4 并独立复核。裁决 `NL013_B2_R2_MAIN_CONFLICT_RULING_R1.md` SHA `fca98c307bcc2e7f7c91488a204cad42004bc4cc53d751b0934c1b8fdf6ae5fc`。

T0 Claude `task_7a4c364a9705` / `ctx_2a5c16760ecb` 只改 `tests/agent-driven/integration/contract-freeze.test.ts`（SHA `e515b3e46f0729c741e440ebbb3452d072db3c0dc00c863e8c55a1d5d8e5bf91`）。回执原文已复制到本目录 `NL013_B2_CONTRACT_FREEZE_GUARD_RECEIPT_R1.txt`，SHA `90d881cc652845c43e64c98da3521cbf8fc83ae7fba836f575637b85dd77aa59`，与工作区外原件逐字节相同。当前仓库状态的 guard 测试有 2 条预期失败：B2 production schema 尚未落地；worker 在临时沙箱中的 post-B2 schema 上得到 16/16 pass，并对四个合同变异逐一拒绝。守卫票本身不声称阶段通过。未参与者对实际守卫源码/报告的二次复核已派发。

独立 review 发现 R2 仍称 C-1/C-2/C-3 待裁决，且 L0.5 错称 pinned script 能证明章节 membership。原计划作者已交 R3（`NL013_B2_PRODUCER_PARTITION_IMPLEMENTATION_PLAN_R3.md`，SHA `9abb2f121d25ccf63686b08ea4d0559a792321022b112bb2facfe7c4a9535beb`）：明确 R2 决策 §20 是六章/43 IDs 唯一 membership 权威，pinned script 仅核覆盖/顺序；R1/R2 保留。独立复核仍需确认 R3 全文无遗留矛盾。T-A1 `task_f2f02b1cd484` / `ctx_67b7aa91f07a` 正在只写 schema/type 两个文件。T0 独审发现 partition 与 chapter item 的 object type 守卫可被删除而不一定打红，已派 T0 follow-up `task_22b3eecf693d` / `ctx_1cf6f3169311` 仅修测试并做隔离变异。T0 R1 报告的 repo schema 红态已被后续 schema 写入过时化，不据此作当前结论。NL-011 H5 仍须等源码写集收束后才能打开稳定字节窗口。

## 91. R3 独立复核后续修正（2026-12-11）

未参与者对 R3 的两项上轮 MAJOR 修复确认成立：decision R2 §20 是完整六章/43 IDs 的 membership 唯一权威；pinned script 只验覆盖、顺序和分镜绑定；C1/C2/C3 的裁决和 T0→T-A1→T-A2…→T-A3 主顺序在正文中均有体现。另发现两项新 MAJOR：R3 §9.6 与 §0.3/§4/§9.5 对 T-A1 能否继续的结论相反；T0 对 partition 根对象及 chapter item 的 `type: object` 只在字段存在时检查，删除字段仍可能通过。

MAIN 已派原计划作者更新 R4（`task_b965f9950378` / `ctx_fc589309fde5`），写清实际状态和门禁；R3 保留，不接受为无保留基线。MAIN 已派 T0 guard follow-up（`task_22b3eecf693d` / `ctx_1cf6f3169311`），强制两处 object 类型并在隔离 schema 上证明删除任一类型均被拒绝。T-A1（`task_f2f02b1cd484` / `ctx_67b7aa91f07a`）已在复核发现前开始，当前共享 schema/type 有变更；不回滚 WIP，但 T-A1 的合同验收及下游依赖票需等守卫修复、独立复核及 MAIN 在当前字节上复跑通过后再放行。当前类型/schema SHA 分别为 `6ddb1ba251c4014822170f0b0d2981d7afb50617e38061ce6e8f81fa1528dfc5` 与 `2d59d8147469e189aa5a915ae4047d8a46a92b2eed3607376bd678245fbf1361`；此处为在途快照，不是已封存实现。

## 92. T0 R2 独审结论与 schema 关键字闭集补强（2026-12-11）

未参与者复核确认 T0 R2 已补齐 partition 根对象与 chapter item 的 `type: object` 断言，且 C1/C2 的原守卫未放宽；其核对了源码与回执，但未亲自重跑变异测试。复核还指出 schema 精确性缺口：`expectChapterPartitionSchema` 未对 `format`、`chapters`、chapter item、`paragraph_ids`、paragraph ID item 的全部关键字做闭集断言，新增 `maxItems` 等约束可能改变合同接受集合而通过。

MAIN 确认该缺口成立，因为冲突裁决 C-2 要求 partition schema 与冻结 B2 定义一致。新增窄票 `NL013_B2_CONTRACT_FREEZE_GUARD_TICKET_R3.md`，仅允许改合同守卫测试及回执；要求各 schema 节点精确关键字集合，并在独立沙箱中分别验证 `chapters.maxItems` 与 `paragraph_ids.maxItems` 变异会失败。票已通过原 T0 Claude 窗口 follow-up 续派：`task_54c4bcc4f811` / `ctx_3921d6019908` / `term_28337f10cf0c4ffe4e3b6badbf774fad`。该任务不得碰生产 schema/type，不得对 T-A1 正在修改的共享 schema 运行测试。R2 只具备较强但非独立执行的报告证据；T0 尚未接受，最终仍需独立复核与 MAIN 当前字节验证。

## 93. NL-011 H5 当前准备度只读复核（2026-12-11）

MAIN 重跑 `python3 -I docs/execution/nl-011-queue-recovery/nl011-v2-prep-coherence.py /tmp/nl011-v2prep.2026-12-10h4 /mnt/c/workspace/videoworkline/Narralens-agents/main-integration`，exit 1。工具直接比较 405 个文件、其中 freeze 定义的 26 项 required closure files，报告 28 项检出与 H4 副本差异及 7 项 closure 不一致/缺失（含 `nl011-v2-materialize-host-driver.ts`、`nl011-v2-materialize-host-verdicts.ts`、`nl011-v2-freeze.ts`、`tsconfig.driver.json`、`package.json` 字节差异；旧副本缺 `nl011-v2-claim-observer.ts` 与 `nl011-v2-preview-receipts.ts`）。H4 副本不能代表当前检出，H5 稳定窗口仍未打开。结果已补入 `NL011_H5_CURRENT_READINESS_DELTA_2026-12-11.md`；没有覆盖 H4，也没有运行 Host、provider、媒体或渲染。

## 94. NL-013 T0 R3 闭集补强回执与当前共享树漂移（2026-12-11）

T0 R3 补强回执已落盘：测试文件 SHA `84bc1964c8e9ba3ea8d11cf67399f68b8a062fb1901f0a43e379c165086a4820`，R3 receipt SHA `1fea5446e933447ef955b1053663b8896e83cc9c4adaf5de7a59a99281eb1723`。回执报告在独立 `/tmp` 沙箱 post-B2 schema 上：未变异 16/16；修前 `chapters.maxItems` 与 `paragraph_ids.maxItems` 两变异各 16/16 通过；修后各变异各命中对应层的 exact-keyword 断言并失败。该报告与测试源码相符，但不等于 MAIN 在共享当前 schema 上复跑，也不等于 T0 已接受。

MAIN 当前只读复算发现 T-A1 两个共享文件与上一轮在途快照变化：schema 从记录的 `2d59d814…` 变为 `368123d67c92f1db5ac231128227c9fcdc7eaad91502e5c6f712e749f05dc83c`；types 从 `6ddb1ba2…` 变为 `698346bba6e7c72fc037d5e127a1750ccb534b7dc303e236bd03fdc8ae5c5d35`。当前 schema 未见 `cp-a0-r4+research-partition-v1`、`ResearchChapterPartition` 或 `ResearchInputs.chapter_partition`；当前 types 亦未见相应 union/type/property。MAIN 不推断漂移来源、不覆盖或回滚共享 WIP。漂移通知已送 T-A1 原作者 `ctx_67b7aa91f07a`，并保存为 `NL013_B2_TA1_CURRENT_TREE_DRIFT_NOTICE_R1.md`；要求收口前按票面核实和出具完整收据。

R4 计划当前状态增量已续派给原作者 `task_bfc23474f472` / `ctx_31b938716399`，票据 `NL013_B2_PLAN_R4_STATUS_DELTA_TICKET_R1.md` 要求同步 T0 R3 及当前 T-A1 哈希/字段状态，必要时新建 R5，不覆盖历史 R4。当前字节依然未接受；T-A2 及后继票不得放行，直到 T0 current-byte gate 与 T-A1 scope/receipt 都完成。

## 95. T0 守卫同根因重复漏项复盘与补丁冻结（2026-12-11）

未参与者复核 T0 R3 确认六层本体 schema exact-keyword assertions、object type、C1/C2 原守卫未放宽；但发现 `ResearchInputs.properties.chapter_partition` 的 `$ref` 包装对象只检查引用值、未要求关键词恰为 `$ref`，因此 sibling `maxProperties` / `not` 仍可能改变 schema 语义而通过。

MAIN 认定这是与前两轮同一根因：R1 漏强制 type，R2 虽补 type 但漏各层 keyword closure，R3 虽补六层 closure 但漏了 `$ref` wrapper。根因是逐个已知字段补断言，没有在写补丁前枚举整个许可 schema 子树。新增复盘 `NL013_B2_T0_GUARD_REPAIR_RETROSPECTIVE_R1.md`，冻结任何进一步的增量代码修补，先建立完整 node/keyword matrix，再一次性开综合票。已续派原 T0 窗口只读盘点（`task_ea8a0a4243dc` / `ctx_e1a9441b3e56`），明确禁止编辑代码/测试；也已通知 R4 计划修订作者记录该冻结状态。T0 保持 NOT_ACCEPTED，T-A2 及后继票不放行。

## 96. NL-011 R11 独立复核与 NL-013 T-A1 回执复核（2026-12-11）

### NL-011 H5 R11

独立只读复核文件 `NL011_H5_R11_INDEPENDENT_REVIEW_R1.md` SHA-256 `6c4de0bba176449669022742dabb3ae6a64eb0207ae3aabeda891f2afe2eac39`。复核确认：round11 证据清单 197/197 哈希有效；开窗/关窗/变异后 622 路径清单、status 快照逐字节一致；11 文件 / 147 测试通过，driver/root 两项 typecheck exit 0。故“R11 稳定输入窗口验证完成”成立。

同一复核发现 mutation 报告把 `compare_red_sets` 的失败标题集合比对标为 `attribution: exact`，但没有核验失败类别/断言位置。至少两个预期红项实际以 `TypeError` 失败，不能证明目标 guard refusal。**MAJOR 仅限 82 项 mutation 的语义级归因声明**；82/82 标题集合与恢复结果可保留，R11 原始证据不覆盖。该问题不推翻稳定窗口、147 测试及两项 typecheck，也不使 H5 candidate 或 NL-011 通过。复核文件建议后续 mutation 票绑定测试标题、失败类别与断言位置；旧证据完整性仍有效。

### NL-013 B2 T-A1

T-A1 当前验证回执 `NL013_B2_TA1_CONTRACT_SURFACE_RECEIPT_R1.md` SHA-256 `9460190f5fed84fc35246ece65884cc633369a06ce5e1f999a438bf6d8383d0a`。MAIN 复算当前 schema SHA `2d59d8147469e189aa5a915ae4047d8a46a92b2eed3607376bd678245fbf1361`、types SHA `6ddb1ba251c4014822170f0b0d2981d7afb50617e38061ce6e8f81fa1528dfc5` 与回执收尾值一致；回执记录本次合同守卫 16/16、聚焦 validator 5 文件 / 38 测试、tsc exit 0、AJV 18 例 0 unexpected，且明确区分了历史观察与本次复跑。

未参与者回执窄复核结论 **B0/M0/m1**：缺少当前哈希绑定证据的 MAJOR 已由新增回执关闭；唯一 MINOR 是 AJV 临时探针没有保留完整可独立重放脚本，仓库暂无带 `chapter_partition` 的正式正负 validator 用例，回执已将该覆盖归入后续 T-B/T-H。此结论仅支持关闭 T-A1 窄合同面，不外推 B2 或阶段通过。独立复核报告正在补写；MAIN 尚未接受 R5 或宣布 T0/B2 完成。

### 当前执行边界

T0 JSON Schema 节点矩阵仍由原 Claude 窗口只读整理中；当前只授权矩阵文档，禁止补丁及共享 schema 测试。T-A2 和后续 B2 生产票仍受 T0 完整矩阵、综合守卫修复、独立复核与 MAIN 当前字节验证约束。H5 candidate/prep 目录仍不存在；需要等候选输入范围内所有写入停止后重新宣布边界。79 秒历史交付及旧 evidence 目录保持不变。

## 97. NL-013 T0 矩阵冻结、MAIN 裁决与综合票派发（2026-12-11）

T0 原只读窗口交付矩阵 `NL013_B2_T0_GUARD_SCHEMA_NODE_MATRIX_R1.md`，SHA `fe45d9a833a00eb05899526bb1f8a06828019381d1c572494a982b0950cdf989`。未参与 Codex 的独立矩阵复核报告为 `NL013_B2_T0_GUARD_SCHEMA_NODE_MATRIX_INDEPENDENT_REVIEW_R1.md`，SHA `7859e98e79a1f17a578850742e0b62483c983d6420e6bb83307a590914bdc0ef`，B0/M1/m1；MAJOR 是六个变更定义的总数与 D2 五个具体定义范围不一致。MAIN 裁决 R1 已将 `ResearchInputs` 单独纳入 N1，另外五个定义按 D-a；完整决定见 `NL013_B2_T0_GUARD_MAIN_ADJUDICATION_R1.md`（SHA `b45dfeb8cdaa32192d8c9c7243977a43d204e2014ad002c94cf9bc2f14eeabcb`）。

已将隔离候选 B 逐字节复制到 durable fixture `fixtures/nl013-b2/agent-driven-a-post-b2.schema.json`，大小 188,676 bytes、SHA `2861165489877c3729ef790d02f11479e42bd4da4bcfa0e0bfc615a8a431236e`；MAIN 只读 JSON parse 比较确认当前生产 schema 与该 fixture 结构完全相等。综合票 `NL013_B2_T0_GUARD_COMPREHENSIVE_REPAIR_TICKET_R1.md` SHA `0755680736a8c72bb2f8e9f9063c5b181509d651f30af98eacfb2e2717a9b8e6` 已派给 Orca dispatch `ctx_28529c69b4b3` / task `task_8d4de38cd5e5` / terminal `term_5190f4ba9b93195dc73c7a4d87565f19`。其 ticket 完整冻结 D-a…D-g，验收要求 O1–O8 逐条红、C1–C33 持续红、恢复后 baseline 16/16 绿，并要求反向差异还原旧守卫 SHA。此时 T0 仍 NOT_ACCEPTED；未运行守卫/变异或改生产 schema。

NL-011 H5 R11 稳定输入窗口结论和 mutation `attribution: exact` 的 MAJOR 保持独立；79 秒历史成片和原始证据未动。

## 98. NL-011 R11 mutation 归因缺口细化与并行修复派发（2026-12-11）

针对 R11 独审 MAJOR，MAIN 对归档 JSON 做了只读细化：82 个 mutation、154 条预期失败记录中，140 条是 `AssertionError`，2 条为 `TypeError`，12 条为 `Error`/PRECONDITION_MISSING；异常记录分布于 4 个 mutation。该结果只是对历史 JSON 的离线解析，不是新增测试证据，不覆盖 R11 原目录。

修复票 `NL011_R11_SEMANTIC_ATTRIBUTION_REPAIR_TICKET_R1.md` SHA `378d18e65e30697d0c294c2a91814e3634aee5168a9cdfc1a55ddb188d4d7c50` 已派给独立 Claude 窗口 `task_16b118ba9b2a` / `ctx_f50974427ba1` / `term_14b54dfe-2822-4e5e-8651-077388a1bf36`。要求优先离线重归因 82 个已存档报告，只对四个受影响 mutation 做局部复验；不重跑 82 项全矩阵、全量套件或媒体任务。NL-011 的稳定窗口结论维持，R11 mutation 语义归因 MAJOR 仍开放。79 秒历史交付证据未动。

## 99. NL-013 B2 T0 当前字节复验与 MAIN 窄项接受（2026-12-11）

R5 综合计划要求 T0 在当前 schema/type 字节稳定后，由 MAIN 对仓库当前字节复跑守卫；只有该步骤通过，T0 才能从 `REPAIR_PENDING / NOT_ACCEPTED` 关闭为窄项可接受。R13 守卫实现独审报告 `NL013_B2_T0_GUARD_INDEPENDENT_REVIEW_R1.md` 结论为 B0/M0/m1；它复核的是 T0 守卫实现与隔离变异，不替代 MAIN 当前字节复验。

MAIN 在 2026-12-11 04:39 +08:00 读取当前摘要并运行：

```text
npx vitest run --config vitest.config.ts tests/agent-driven/integration/contract-freeze.test.ts
Test Files 1 passed (1)
Tests 16 passed (16)
exit=0
```

运行前后摘要完全相同：

| 文件 | SHA-256（运行前与运行后） |
|---|---|
| `tests/agent-driven/integration/contract-freeze.test.ts` | `12aa678c569740a0339b6ec8293d30bdc3c6fdfb1166d67b95c8f26ea4b9da05` |
| `contracts/agent-driven-a.schema.json` | `2d59d8147469e189aa5a915ae4047d8a46a92b2eed3607376bd678245fbf1361` |
| `src/contracts/agent-driven-types.ts` | `6ddb1ba251c4014822170f0b0d2981d7afb50617e38061ce6e8f81fa1528dfc5` |
| `fixtures/nl013-b2/agent-driven-a-post-b2.schema.json` | `2861165489877c3729ef790d02f11479e42bd4da4bcfa0e0bfc615a8a431236e` |

这些摘要与综合守卫回执所绑定的当前字节一致；生产 schema 和 durable fixture 的递归规范比较相等（对象键排序、`required` 按集合、其余数组保序）。结合独立复核和前述 O1–O8、C1–C33、K1–K3 隔离变异证据，MAIN **接受 T0 综合守卫窄项**。接受范围仅是：当前冻结候选上的合同冻结守卫已具备票面约束且当前守卫 16/16 通过；不表示生产 schema 的所有运行时语义已端到端验证，不接受 B2，不声明 NL-013/NL-014/V1 PASS。

后续 T-A2 及其他 B2 实施仍须遵守 R5 的依赖图和当前状态快照；R5 本身标注 `MAIN ACCEPTANCE PENDING` 且其 T0 状态是历史快照，实施前须以新增状态增量计划明确 T0 接受及当前 T-A1 字节边界，并经未参与者独立复核。当前未启动 B2 生产实现、Host、浏览器、provider、媒体、GPU 或渲染任务。

## 100. NL-013 B2 R6.3 独审拒绝、冻结与 NL-014 状态刷新（2026-12-11）

R6.3 作者于本轮交付四份文档（作者回执 SHA `5394f8a7d92139df757c7b416fc6236e094707fc1c1e64b1d23dca5abfbafc14`）。未参与 R6.2/R6.3 写作的 Codex 在独立 Orca worker `task_403dcb00d8b1` / `ctx_752ebc60275c` 完成复审，报告 SHA `9f8b537385da4d10cab22e41f18678e8ea783c153d14cede0392936fbf4b7877`，结论 **BLOCKER 0 / MAJOR 3 / MINOR 2**。worker 已由 `worker-show` 读到 `state=succeeded, stage=settled`；terminal retained，不将其误报为运行中。

MAIN 裁定记录 `NL013_B2_R6_3_MAIN_DISPOSITION_AND_RETROSPECTIVE_R1.md`，SHA `df84e68bf62f9d691dcb57db670a7c2ee414184987e799a1be495b130f581b14`：R6.3 不接受并冻结，不续派 R6.4 局部补丁。三个 MAJOR 是 §0.3 之外重复/冲突的当前状态、门号通过但动作顺序相反/存在自循环歧义、R6.2 独审与 MAIN 反查历史事实归属错误。R6.1 复盘、R6.2 独审曾分别记录前两类问题的局部修正；R6.3 仍复发，说明行命中数和预先列出的章节清单不能替代状态唯一性、事件 DAG 顺序与历史来源归属这些语义不变量。MAIN 要求任何未来重启先另拟结构性方案并经独立复核，不把此裁定当作 T-A2 授权。

NL-014 草稿已更新为 R6.3 独审已完成、MAJOR 3、MAIN 不接受/冻结，H5 `NOT_RUN`；该状态刷新不把草稿变成人验邀请。新增封包回读 `NL014_PACKET_EVIDENCE_READBACK_R1.md`；本轮 Windows PowerShell 只读摘要、MP4/VTT/rights 元数据及 HTML 本地链接校验见该回执。HTML 的 68 个本地链接全部存在。没有启动浏览器/Host/播放器，没有运行 H5、全片解码、render、测试或 build。79 秒与既有全片证据保持不变。

**当前门限：** NL-010 R3 会话锁等待问题已由 R4 修复并窄独审；NL-011 H5 R2 因 B1/M3/m4 被 MAIN 不接受、H5 仍 `NOT_RUN`；NL-013 B2 R6.3 被拒绝冻结、T-A2 未授权；NL-014 仍是集中人验准备草稿。任何一个窄项结果都不等于 V1 或集中人验完成。

## 101. NL-011 R13 回执独立复核与 MAIN 窄项接纳（2026-12-11）

R13 的两项定点 mutation 修复、按 mutation ID 去重回算与证据清单已交付。MAIN 运行 `sha256sum -c docs/execution/nl-011-queue-recovery/round13-evidence/SHA256SUMS.txt`，13/13 项通过。未参与实现的独立复核 `NL011_R13_MUTATION_REPAIR_INDEPENDENT_REVIEW_R1.md` SHA `4ad32d381e8efa164119b4ec1f4c1db1c15bc5dcaa16abaa7aa2800ef1138f37`，结论 BLOCKER=0 / MAJOR=0 / MINOR=0；复核只读并未重新运行 mutation。R13 回执 SHA 为 `784792095ade60ceb71d88b9ebba779d117ca472aeefc6f17041a6387cf75388`。

MAIN 接纳范围限于 R13 回执所述两项 mutation 失败可归因到精确具名断言、变异恢复成立、R11 归档 197/197、strict mutation ID 并集 82/82。R11 历史文件未改写；严格算法为 R11 strict exact 76 + R12 四项不同 ID = 80 + R13 两项不同 ID = 82。该结果不补足 H5 R2 独审 B1/M3/m4 缺口，不授权 PLAN/freeze/EXECUTE，不声明 NL-011/H5/NL-014/V1 PASS。此前 H5 `NOT_RUN` 状态保持。

人验草稿新增 R13 两个证据入口，并将 NL-011 行的状态说明拆开 mutation 归因窄项与 H5 总体准备度。页面静态检查 58 个本地链接全部存在；当前 HTML 29,326 字节，SHA `e9811ed111db934863528bf44df85c8146f18af570c90e1bf1dc3890df0d0da5`。R1 回读中之前的 68 链接与 `cdb0…` 摘要是旧页面版本历史，不再代表当前页面；最新值已写入 `NL014_PACKET_EVIDENCE_READBACK_R1.md` 的补记。本轮未运行浏览器、Host、重型媒体任务或全量测试。

## 102. NL-011 H5 R3 与 NL-013 B2 R7 并行文档重建派发（2026-12-11）

为避免复发式局部补丁，MAIN 新增两份有界规格：`NL011_H5_PREPARATION_R3_TICKET_R1.md` 与 `NL013_B2_R7_STRUCTURAL_PLAN_TICKET_R1.md`。前者只要求重建单一新准备报告，涵盖 R2 独审 B1/M1–M3；后者只要求从单一状态登记、无环动作 DAG 和一手来源归属重建 NL-013 计划。两者均禁止生产代码、H5/Host/媒体/渲染和全量门禁，并要求保留全部历史证据、不自签。

首次两次 worker-start 误将 `worktree=current` 解析到 `C:\workSpace\videoWorkLine` 上层目录；MAIN 已将其各自 dispatch `ctx_32772be68f1b` 与 `ctx_25b0abe52372` 停止（`processAction=closed_agent_terminal`），并确认该目录下两个目标产物均不存在。之后以显式 `path:C:\workspace\videoworkline\Narralens-agents\main-integration` 正确派发 ClaudeCode：NL-013 R7 `task_7f8e38ab067b` / `ctx_18685c1b9392` / `term_c851fd87-0aff-425d-919c-2b3165898559`；NL-011 H5 R3 `task_084e2d3f8055` / `ctx_e7b708648d07` / `term_5cbd615f-4681-402b-91a3-b6b860704fc2`。最近检查两者均为 `state=ready, liveness=live, activity=working`，且 workspace 均精确为 main-integration。未进行浏览器、Host、媒体或全量测试；等待 Orca 完成唤醒后由未参与者复核。

## 103. NL-011 R3 / NL-013 R7 候选冻结与独审摘要竞态（2026-12-11）

MAIN 发现首次 Codex 复核是在 Claude 作者仍处于 `working` 时启动。虽然候选文件已可读，评审进程期间作者仍完成了最后写入，导致独审记录的 candidate digest 不等于作者最终回执/当前磁盘 digest；因此首次独审只作为问题线索，不作为当前候选的有效复核结论，也不据此记严重度计数或 MAIN 接受。

| lane | 作者完成回执 / 当前文件 SHA-256 | 首次 Codex 评审绑定 SHA-256 | 处置 |
|---|---|---|---|
| NL-011 H5 R3 | `ecbc84c6712d48cdc40bc52dfa8c4d4054ab62cdd5dd2787b5abfe81f1b41ab9` | `23211aaf502968be77e30bcab4231043796c6d5ab31dfa0ae4ba83540a01f447` | 旧评审不作定论；对最终字节重新逐项复核 |
| NL-013 B2 R7 | `6b62323ccb25666d97c40af0cd0a91aad0e796f9c796e98a081cbebd1a6603b7` | `6a669ea1dbdcb9447be9f9c84446e77e82aa680c15d7d0d851a675e9aab7a561` | 旧评审不作定论；对最终字节重新逐项复核 |

MAIN 已将协同门序调整为：作者显式 `done` 并报告完整 SHA → MAIN 独立复算 SHA 且确认作者终端已结束 → Codex 评审票绑定该 SHA → 评审开始和结束分别复算候选 SHA；任一时点不一致则该审查标记 `STALE_CANDIDATE`，不得签字。不得只凭文件出现、mtime、部分输出或作者仍在编辑时看到的摘要启动复核。

最终字节重审已复用两个已完成的 Codex 终端，消息分别为 R3 `msg_cbdfd9e40667`、R7 `msg_6e43a57633e2`；它们在重读完整最终文档前不得给出复核结论。R3 作者窗口报告唯一新文件 SHA 与当前文件一致；R7 作者报告完整 SHA 与当前文件一致。H5 仍 `NOT_RUN`；NL-013 T-A2 未授权；本节不接受任一阶段、不替代 H5 或正式 Host 证据。

## 104. NL-011 R3 / NL-013 R7 最终字节独审拒绝与下一轮修订门（2026-12-11）

MAIN 在作者窗口结束后复算当前文件摘要，并读取两份候选的最终独审终端输出。两份独审的开/闭 SHA 均与候选一致，故本次严重度为有效的最终字节复核；§103 所列首次过早复核仍为 `STALE_CANDIDATE`，不混入本次计数。

| lane | 当前候选 SHA-256 | 最终独审终端 | 结论 | MAIN 处置 |
|---|---|---|---|---|
| NL-011 H5 R3 | `ecbc84c6712d48cdc40bc52dfa8c4d4054ab62cdd5dd2787b5abfe81f1b41ab9` | `term_3a2a2036-3029-414e-bfa8-cc191f2b0831` | BLOCKER 3 / MAJOR 4 / MINOR 1；开/闭摘要一致；40 个 §8 文件 pin 匹配 | 不接受 R3；H5 仍 `NOT_RUN`；不授权 PLAN、freeze、EXECUTE 或 H5 |
| NL-013 B2 R7 | `6b62323ccb25666d97c40af0cd0a91aad0e796f9c796e98a081cbebd1a6603b7` | `term_4d1133b4-39e0-441f-8ec3-d21abd15dafe` | BLOCKER 2 / MAJOR 8 / MINOR 1；开/闭摘要一致 | 不接受 R7；T-A2 仍未授权；不声明 NL-013/NL-014/V1 PASS |

R3 三项 BLOCKER 为候选构造前置条件引用了只能由构造产出的文件、unsigned/frozen PLAN 断言相互矛盾、授权要求先有 PLAN 执行证据；四项 MAJOR 覆盖 mutation 负控、F2/E1 身份和证据绑定、窗口/失败清理和写边界证明、rights 与实际素材/proxy 字节对应。R7 两项 BLOCKER 为票序/验收依赖构成循环、规范 DAG 可在缺少正式 Host 写授权与回执时闭合；八项 MAJOR 覆盖状态单一权威、票序与历史门、成功/失败路径唯一性、路由判定与 producer preflight、历史台账事件归属、168 引用的语义落点、v4 保留与 T-A3 重 pin 门、投影拒绝变异的 oracle 独立性。MINOR 原样保留在独审终端输出，修订者须一并处置。

下一轮采用新文件而非原文局部补丁：NL-011 R4 在 R3 之后新建完整 readiness 候选，只修复上述所有最终字节发现，并继续保持 H5 `NOT_RUN` 与 NO-GO；NL-013 R8 在 R7 之后新建完整结构化计划候选，修复全部 BLOCKER/MAJOR/MINOR，同时继续不授权 T-A2。作者只做文档，不运行测试、build、Host、provider、browser、媒体、GPU、render，不接触生产实现和历史证据。复核必须等作者显式完成并报告完整 SHA，MAIN 复算后由未参与者在该摘要上独立审查；开/闭摘要不一致则标记 `STALE_CANDIDATE`。79 秒交付和已有全片证据不变；任何本节状态均不构成人验完成或 V1 通过。

## 105. NL-014 人验入口维持草稿，等待 R4/R8 最终裁决（2026-12-11）

MAIN 对 `HUMAN_REVIEW_ENTRY_DRAFT.html` 做只读核对，发现页面 banner 和阶段表仍引用 NL-011 H5 R2 与 NL-013 B2 R6.3 的旧裁决。`NL014_ACCEPTANCE_PACKET_GAP_AUDIT_R2_CODEX.md` 明确结论为「当前 HTML 不宜作为正式人验邀请」；`NL014_ACCEPTANCE_PACKET_GAP_AUDIT_R2_MAIN_REVIEW.md` 接受范围仅是准备审计，不构成最终入口或人验。页面虽然保留 21:43 全片、79 秒历史样本、Windows 路径及 rights 边界，仍需要随最新 MAIN 裁决刷新 NL-011/NL-013 状态、关联的新复核和文件摘要、更新本地链接核验，并继续显示 H5 `NOT_RUN` 与 T-A2 未授权。MAIN 暂不重写页面，以避免在 R4/R8 最终结果未定时再次过期；作者候选只写新文档，不与 HTML 写集冲突。入口刷新须待 R4/R8 作者完成、最终摘要复算、未参与者独立复核及 MAIN 处置之后。不得将当前 HTML 发送为人验邀请，不得声称 NL-014/V1 通过。该只读核对未启动浏览器、Host、播放器、媒体解码、测试、build 或渲染，79 秒与 21:43 媒体证据保持原样。
