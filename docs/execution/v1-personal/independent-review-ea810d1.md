# 个人V1独立只读审查

审查者：未参与实现的 personal_v1_readonly_review；绑定 ea810d15b3b08b3cfd78d99ba7e6fa6efd7e7b0e。未改文件/运行测试/服务/读取运行凭据。结论 REVIEW_PENDING，非人验。

## MAJOR
1. tools/agent-mcp.ts 未装配既有 local-assets adjunct resource，普通 Skill 无法读资产。复用 stdio-main 的资源与同一代次凭据回调。
2. personal-outline-plan 未给 intended_use，正常 plan 拒绝商业许可false的个人素材；现测试绕过入口。固定个人非商业用途，不改许可，正常CLI正向与unknown/restricted负向。
3. preview worker 长渲染沿用 impact facts.selection_version，普通选镜使粗剪失败。预览校验应保source/rights/base/lease，最终impact另取当前选区，采用仍严格检查。

## MINOR
4. drain 未接管 recoverBeforeGeneric 的异步拒绝。
5. preview fatal 后 readiness 仍只判断对象存在，可能继续报可用。

## 独立确认的真实证据与未证
首片95.833秒1080p、18技术检查及全decode、真实工作台选镜Ack、WAV decode/下载静音预览已见。原UI许可读回不铸造审批。未证：同工程再导出/重开、第二主题、最终组合和人听审。
原生缩略图/波形、旧未接受cache pin门可明确后置，不恢复PROC0/V2。

## 实际改片发现（审查后发生）
real-edit-005 真实完整粗剪成功，real-edit-ui-004实际播放与审片确认；real-edit-006 change.apply返回500，context503。不得记通过。
独立只读DB核验：txn_5bd742152d2f47ab92c5d170004f4834 prepared；adoption fact及authorization存在；publication identity/journal均0；project revision2 attention0；author完整digest72ef…与base一致，原片保留。首个500内部异常未记录，不能归因ENOMEM。
确认次生缺陷：#authorHoldsBase调用resolver，被同txn pending恢复gate自身拒绝，故未能abort。需用队列内先前已核固定root/geometry再证明base，不关闭公共gate、不手改DB。现有CreatedSourceRecovery专用启动恢复可证明base后收敛原pending。

## MAIN处置状态
已接入MCP资源/个人plan用途/预览选区分离/fatal就绪/Promise拒绝处理以及base证明修补，待对应命令全部终态与真实接续验证；当前不宣称闭环。normal-entry-review-fixes-001类型失败（测试optional undefined），002修正类型与正常CLI测试通过，选区变更真实3秒预览1PASS；003正在运行。所有原失败保留。
