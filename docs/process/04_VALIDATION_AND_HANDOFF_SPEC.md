> 2026-12-16 执行口径以 [现行计划](project-plan.json) 和 [分工机制](13_PARALLEL_CREATIVE_DELIVERY_SPEC.md) 为准。以下旧排期、派发和待裁决描述仅供追溯。MAIN 维护内部架构与来源规范。缺证的历史时间保持 UNKNOWN，新运行采集真实事件。NL-013 仅在有可复现的 V2 依赖时阻塞对应操作。V2 初验入口保留，观看缺陷立即进入整改计划。图解、文案与精修在 NL-014 全范围集中验收前验证。

## V5 · NL-029 调试与终验边界

开发及回归默认在隔离目录使用 headless 和静音模式。浏览器显式启用 headless 与 mute-audio。音频仅做文件解码、波形、时间和本机识别检查，不向设备输出，不弹窗、不改系统音量、不抢焦点、不控制桌面键鼠、不调用系统剪贴板。各可见工位同样遵守。常规使用保留正常的原声回看。

最后几轮端到端验收前，MAIN 说明客户端操作、是否发声、焦点占用和预计时长，取得作者明确同意后才开始。开放外放或桌面控制以当次批准范围为限。未授权时继续离线整改，真实听感与客户端复核保持未验。历史通过不能替代新版本。


## 2026-12-14 · V2 迁移身份发布规则

旧库读取保留已独审的历史迁移摘要与不可变收据，继续校验数据库结构、父链和模板版本。旧摘要曾经通过完整性校验，当前运行仍须通过当前源码摘要和 manifest 校验。未知历史摘要拒绝。新迁移刻印当期真实摘要。

每次修改 v2 迁移身份覆盖的文件，定稿后运行 `tools/build-research-v2-source-identity.ts` 并以 `--check` 验证 pin、manifest 与实际闭包同时一致。历史清单和审计证据保全。验收记录覆盖旧库重开、当前新迁移与未知摘要拒绝；已有生产库的实际读回按获准窗口登记。详见 [NL-011 迁移兼容独审](V2_NL011_MIGRATION_IDENTITY_COMPAT_INDEPENDENT_REVIEW_R1.md)。

> 2026-12-02新增：重型任务先执行[共享资源预算](15_RESOURCE_BUDGET_SPEC.md)及tools/run-resource-bounded.py；宿主内存不足8GiB不启动，超限停自己树，Chromium异常不自动重试。旧无限额执行口径已覆盖。

<!-- UNIFIED-NL-20261202 -->
> **唯一开发编号已整改**：以[NL顺序编号规范](14_PROJECT_NUMBERING_SPEC.md)和`docs/process/project-plan.json`为准。V1剩余为NL-001..007，当前NL-001；旧IT/M/Wave/PROC仅历史别名，禁止据其新派工。此前“沿用17个IT作为当前编号”已由用户本次要求覆盖；需求/合同/case及封存证据编号不改。

<!-- CHAT-TO-VIDEO-20261202 -->
> **2026-12-02 当前执行口径**：以[聊天交接到视频三节点主计划](../execution/chat-to-video-v1/PLAN.md)及 `docs/process/project-plan.json` 的 `chat_to_video_delivery` 为准。
> V1主线：网页聊天AI使用自包含Skill总结对话 → 用户交回结构化内容 → MAIN自动制作 → 工作台审片修改再导出。沿用17个IT编号、A-EXIT和已有工程；旧底座不重做。
> 下文为原范围/原排程参考，不再据其中旧“仅文档/429未恢复/人工录音必需/固定旧工期/全部框架前置”启动任务。历史PASS/FAIL及未完范围保留，后置不等于通过。当前返修独审、新声音与真实新入口验收仍未完成。
> 本轮只修订文档；不启动窗口、服务、模型、产品编码或付费任务。

> 2026-11-23 已批准个人V1目标。执行划分见docs/process/10_V1_EXECUTION_PLAN.md，具体多Agent职责见03_TEAM_AND_OWNERSHIP.md，长程流程以11_V1_EXECUTION_SPEC.md优先；旧多层/全矩阵前置不再默认适用。当前只交计划/spec/goal，未恢复429实现；仅在用户提交明确恢复goal后启动。

> 2026-11-23 最新范围：PRD v1.4 / docs/process/09_VERSION_SCOPE.md优先。V1为个人60–180秒创作、审片修改、再导出与重复制作；V2效率/服务完善；V3长片/风格/通用产品。旧完整V1/全部矩阵文字为历史范围，不作新V1全量前置；旧Gate不改签。仅文档，429未恢复。

# 验证分层、交还与执行工具合同

## 层次
D0=metadata/schema；D1=真实生产分支pure/unit；D2=真实kernel；D3=真实媒体/端到端；D4=人工。层次不能替代。工具check-delivery-spec.py只检查交还元数据和字节引用，exit0表示METADATA_READY_FOR_REVIEW，不是业务PASS。exit2表示缺项或格式/摘要不符；不是产品函数测试失败。

## packet必需项
format、status、release={path,sha256}（MAIN权威case/source/contract清单；packet不可自行删减）、contract={path,sha256}、source=[{path,sha256}]、required_cases完整数组、cases数组。每行原id/production_entry/implementation=COMPLETE/test_name/level/command_capture；capture需cmd/inputs/result/exit/txt真实全套，exit与result相等、无source_changed/added、loghash一致、inputs对当前source匹配。每case.expected_exit默认0，非0还需expected_failure_artifact真实JSON含case_id、case_passed:true与绑定；不能光有exit1。

当前packet为PARTIAL，checker必须拒绝；不得删required_cases或改status抹缺项。定义ready不代表测试覆盖所有用户规格，MAIN检查可达性、独立审查和实际证据仍必需。公共产品合同/schema不变。

## P0执行包装器（待实施）
保留原run-recorded.py，新增薄工具包装，不建通用CI平台。输入精确release（命令枚举、source/pin、task/owner、case/expected exit、唯一capture、资源slot）、调用既有recorder；默认同步串行，不用shell拼接/timeout wrapper；在途状态UNKNOWN/RUNNING阻止冲突验证及写入租约更新。记录真实pid/epoch/原进程树/退出结果，取消不等于终局。

不允许自身挂起后后台继续下一套；定期只读心跳只是诊断，不是cleanup通过。若scope需要真实C/N，先独立安全审/当前pin runtime release，工具不得基于unit PASS升级。source静态锁不是OS隔离；若以后用只读源码快照，必须核真实producer消费的就是该snapshot与所有依赖，不能只对影子目录算hash。

工具自身应负验：命令外项/重复capture/陈旧pin/在途重复/伪exit/缺日志/未知取消被拒，真单次完整链可准入；保护记录器旧字节。当前尚未实现此执行包装器，不能声称已阻止任意原始Bash。

## 集成及审查
局部改动只跑对应反例与受影响依赖；完整交还固定源后同源全部门；阶段冻结再全量/真实链。任何失败记录保留，不从多次捕获挑绿；old-code红灯与行为mutant区分，fixture NameError不冒充产品语义反例。终止的测试如实标MAIN_STOPPED，不写普通failed/pass。

## 冻结候选的执行步骤完整性账本（2026-12-12 增补）

NL-011 readiness R4、R5、R6 连续复核暴露同一流程缺陷：修复者按已报告的问题补条目，却没有对 readiness 文档定义的完整执行 DAG 做双向覆盖核对。R5 补了环境绑定但漏掉路线命令；R6 补了路线命令但遗漏 DAG 明确要求的 baseline PLAN 与最终 plan-final。命令数量、语法解析和逐条回应上一轮 findings 均不能证明步骤完整。

从本增补起，任何 H5 readiness 候选冻结前都必须维护一份执行账本，并通过以下硬门：

1. 将 readiness 中每个 DAG 的可执行节点编号；包括环境观察、baseline、备份、变异、变异后 PLAN、单项复原、复原后 PLAN、全树 plan-final、冻结前后检查及关闭收尾。
2. 每个账本条目绑定唯一 DAG 节点，并列出唯一 ID、精确命令、cwd、完整环境白名单、输入与前置条件、stdout/stderr/exit 的唯一保存路径、机器可判定的预期谓词、写集及失败后的停止/复原动作。
3. 做双向集合核对：DAG 中每个可执行节点必须且只能映射一条账本命令；账本不得出现无 DAG 节点的孤儿命令。节点无命令、重复绑定、命令路径重用、缺少终态 PLAN 均视为冻结阻断项。
4. 复核候选时独立重做该双向核对，并核输入 SHAs；不能仅检查作者的映射表自称完整。若 reviewer 无法在不执行生产任务的前提下验证文档闭包，应明确 NOT PASS 和缺项。
5. 静态 shell 语法、命令计数、历史 readiness 通过及用户曾批准该工作包，均不得替代完整性账本，不授权 PLAN/freeze/EXECUTE/H5。

相同 DAG 覆盖根因再次导致复核不通过时，先更新流程与验证器/清单模板并形成 MAIN 复盘，再制作新版本候选；不得直接对失败版本连续追加局部修补。

## 活动候选与历史回执的一致性门（2026-12-13 增补）

NL-011 R7 复核期间发现，活 readiness 正文把 R10/R11 的 12 项不变量、7 项变异数字留在当前清单和补充记录中，而现行 R14/R15 证据已覆盖 13 项与 8 项；历史捕获正确保留，但未明确标为历史，导致当前覆盖口径出现漂移。

从本增补起，活动候选的状态/覆盖数字必须唯一引用最近一份绑定候选完整 SHA 的证据回执。较早轮次的检查数字只能出现在明确的“历史捕获/已被哪一轮取代”语境，不得复制进活动 checklist 后伪装为当前结果。修订活动候选后，必须重跑受影响的静态审计和变异探针，生成新一轮 stdout/stderr/exit；同步更新证据清单与唯一当前状态源，并复算所有引用 SHA。历史捕获文件只追加、不覆盖。冻结前由独立复核逐项检查：候选 SHA、回执输入 SHA、正文当前数字、project-plan/剩余计划/goal 当前状态四者一致；任一失配即不得冻结。

## 2026-12-15 · 阻塞证据与期望答复规格

每个阶段 blocker 记录要做到“读完可以行动”，禁止只写 `NOT_READY`、`语义缺口`、`等待 Agent` 或 `未完成测试`。主状态字段和总览卡需包含：

1. **Observed**：精确候选/代码/环境身份、状态与计数、观察时间、证据路径和 SHA。标明这是作者自报、MAIN观察、独审还是实际运行。
2. **Predicate**：哪个具体门要求什么、当前观察为何不满足。`FAIL`、`OPEN`、`NOT_RUN`、`UNKNOWN` 分开，不得合并。
3. **Gap**：列稳定行/节点/edge/authority/command ID、缺少字段或未运行动作；写出预期值的类型及范围。
4. **Impact**：具体被阻止的下一操作和下游阶段，以及不受影响、可以继续的任务。
5. **Owner and authority**：实现、来源维护、MAIN裁定、独立复核与用户决策分别是谁；未查明者标 `UNKNOWN` 并安排主控指派，不假定当前 Agent roster 就是 owner。
6. **Expected response/artifact**：给出可复制 schema 或逐字段表格，明确来源行/路径、SHA、证据 witness、未知值处理、范围与 rationale。只回复“批准继续”不满足含事实/语义的答复门。
7. **Unblock event and costs**：写明通过哪张回执、哪一版本、哪个实测条件后可继续；附至少一个保留未知的安全方案及相应时间/返工/功能延期成本。

### 答复形式例

```yaml
blocker_id: B-NL013
item_id: D-04
mode: source_revision | owner_semantic_decision | retain_unknown
source_owner: "具名来源维护者或 UNKNOWN"
decision_authority: "具名有权角色"
source_ref: "正式来源路径"
source_sha256: "新 SHA；未知可空"
rows:
  - stable_id: "edge/authority/partition ID"
    source_occurrence: "来源行/稳定段落 ID"
    canonical_value: "明确值或 UNKNOWN"
    rationale_and_scope: "理由及适用边界"
    witness_ref: "支持证据及正/负例"
unresolved_rows: []
unknown_behavior: "唯一 fail-closed 停止边；或明确保持 OPEN"
```

字段有直接证据缺失时，`retain_unknown` 是有效答复，但门仍保持 OPEN/FAIL。用户决策不能回溯生成历史授权时刻、外部来源事实或 runtime 测试结果。总览链接到专项答复单，不要求将长论证塞进图节点文本。
