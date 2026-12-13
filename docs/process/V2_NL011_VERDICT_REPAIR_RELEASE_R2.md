# MAIN ReleaseAssignment · NL-011 判据独审修复

唯一写入者为首票原 ClaudeCode 实施者的一个后续任务。实施根 C:\workSpace\videoWorkLine\Narralens-agents\main-integration，HEAD fe665c32c491d2acc526fa4f05d334e58e436841。基线为 V2_NL011_VERDICT_WORKER_RECEIPT_R1.md §3 的三个最终 SHA；开工前核对，保留 R1 实施及独审回执。若已知字节变化，先报告。独审证据 V2_NL011_VERDICT_INDEPENDENT_REVIEW_R1.md，SHA 24068fd935ff2a71ea6650e246a1ecfb00bc0eb9272d0e50cf937ae766058d67。

范围：改实施根 docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts、nl011-v2-materialize-host-verdicts.ts。允许将原合同测试移入 tests/wave2/m3/nl011-v2-renderer-identity-verdict.contract.test.ts 并改测试；其它已有测试、配置、生产 DTO/DB/renderer 不可改。文档根仅写新回执 docs/process/V2_NL011_VERDICT_REPAIR_RECEIPT_R2.md。

- F1：receipt.prepared_job_id 对本轮独立的 taskJobId，而非另行创建的 previewJobId。以本轮 task job 的 created_prepared_source 确定当前 source，再核对 preview input 与 receipt 声称的 source；保留 run/project 核对，不从待验证收据推导期望值。零行/歧义结果明确拒绝。测试用两个不同 job id，覆盖合法实例和同一旧 preview/receipt 自洽但不属于当前 task 的拒绝。
- F2/F3：新合同测试进入 vitest 默认 include；覆盖实际 driver 使用的汇总与退出码。优先把真正的汇总函数从 driver 提取到现有纯判据模块并由 driver 直接使用，测试同一函数写入 verdicts、failures 结构及 exit 结果，保留所有其它门和 PLAN 行为；静态复核 driver 调用、summary 写入和 return，避免引入真实 Host。
- F5：按明确的 canonical 名称识别 chromium、ffmpeg，分别需要存在，拒绝组合字符串和重复；若现有 fixture 必须保留 chromium-headless-shell，明确且窄化兼容规则。F4 是原生生产票依赖，不在修复范围，回执说明；F6 更正记录口径，R1 回执保持原字节。
- 自验用仓库默认配置执行本票测试和既有 verdict 测试，运行相应类型检查并记录 exit 与实际用例数。报告原始与最终逐文件 SHA、测试路径迁移与改动范围。保留 fail-closed。禁止运行真实 PLAN/H5/EXECUTE/Route B、Host、下载、媒体/GPU、提交或推送。碰到 429 停止本票。修完再冻结交未参与者复核。
