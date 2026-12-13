# 研究接缝增量独立只读复核

2026-12-04；独立 reviewer。对照 `source-before` 读取5个改动文件、新增预算模块，并追查真实 Authority / capability composition；没有改生产、启动浏览器/服务/媒体任务或运行测试。本报告是**当前增量候选不通过：1个P1、1个P2待修**，不是整个长片或研究profile验收。MAIN正在执行测试/类型检查，其未完成结果不计为本审通过。

## P1：8小时研究授权被真实 confirmation authority 的1小时上限拒绝

位置：`src/host/creative/fixed-workflow-service.ts:522,1297–1300`；`src/host/agent-driven/created-run-authority.ts:52,96,276–278`；`src/host/agent-driven/created-source-application.ts:38`。

确切路径：生产 composition 的 `new CreatedRunAuthority({prepared:facts,sessionGuard,...})` 没有设置 confirmationTtlSeconds，故 #ttl 默认3600。新 authorizeRun 从实际 research run 计算 expiresAt=issuedAt+28800，然后调用该真实 authority.registerConfirmation；后者检查 `expires_at-issued_at > this.#ttl`，必抛 `INVALID_REQUEST: The confirmation lifetime is invalid`。于是新研究授权不能落盘。普通研究review的非prepared-impact确认同样计算8小时，也会遇到该限制；不能把 helper 返回28800当真实授权成功。

最小修复要求：authority 依据**同项目已验证持久Run/template与confirmation purpose**选择对应有界上限，维持短片1h；不能把所有confirmation统一放宽8h。prepared change.approve仍受当前fresh impact/plan expiry及实际UI决策约束，不可拿8h general grant续impact。补真实 CreatedRunAuthority 与 FixedWorkflow 组合的 research authorize / 普通review及短片对照，验证28800秒成功、超上限/冒名模板/跨项目拒绝、prepared approval不超impact。

## P2：预算新依赖未进入 capability hash/配置事实

位置：`src/host/agent-driven/personal-capabilities.ts:24–26` 与新增 `creative/research-execution-budget.ts`。

common/各IMPLEMENTATIONS没有新预算模块；readiness只复查登记的source map。只修改该模块预算字节，现有capability implementation digest与readiness source-change guard均不感知。configuration_digest仍固定 `preview_timeout_ms:1800000`，但研究preview实际使用10800000。现有processor文件hash会反映本次新增import，却不持续覆盖导入模块的后续变化；因此不是“已有父文件hash自然覆盖依赖”。

最小修复：把预算模块纳入相应实现hash闭包；研究配置事实显式登记实际preview/final timeout与authorization TTL政策，保持短片对应值真实、兼容性有据。建议直接回归改动该模块能触发source-changed readiness，以及research配置与实际选值一致。该问题不表示客户端能够发任意timeout，但不应让能力事实与执行政策分离。

## 其余增量静态结论

- `research-inputs.ts:51–61` 新比较精确按stage shot集合筛选full scenes，逐场景只归一 narration_sha256 / subtitle_cues_sha256；保留binding存在形态、shot_start_frame、源/claims/layers/reveals及数组次序。因此能够拒绝缺失/新增/改源/改数值运动/错起点或重排，先前图解prefix缺口在此实现层已关闭。sample与first都走同一检查；旧无scene兼容为空数组。角色派生SHA仍须后续当前planNativeDraft用真实阶段audio/cues联检，本函数不是声学/源安全验证器。
- `created-render-processor.ts:79–86` 在既有gate.assertWorker之后按project_id/run_id读取持久run.template_id选择预算；`created-preview-worker.ts:185–192` 从已验证prepared mapping的同项目Run读取template。预算未取Brief时长、worker DTO、scene或客户端path。不存在通过unknown/missing template取得3h的分支：只有精确personal-research-film得3h，其余30min；未发现本增量的任意JS/超时DTO入口。
- optional override保持现有可信构造配置用途，未新增HTTP字段。该helper不验证override范围；当前生产CreationApplication未传任意外部override。本审不将可信构造者自己改配置泛化为客户端漏洞。
- 普通grant expiry检查、lease heartbeat/取消/来源/rights/fence没有被此diff修改。现有旧grant未延寿：authorizeRun幂等重放仍返回原记录；新的真实authorize才产生新期限。8h是有界有效期，不保证三轮3h渲染累计永远覆盖，派发/后置fence时仍须有效。
- `fixed-workflow-service.ts:1298–1299` preparedPlan+impact分支仍 `min(now+policyTTL, impact.expires_at)`；原 #assertAdoptionImpact /fresh-plan/selection/CAS及真正Coordinator未被本轮改动。没有看到拿长budget放宽impact expiry的代码。
- launcher显式 `--setenv=NARRALENS_ENABLE_RESEARCH_PROFILE=${...:-0}` 正确覆盖此次systemd env丢失点；Host仍只认字符串1。它不会改变已运行实例，仍须idle正常restart并实际读取capability后才称启用。

## 测试证据与未验证范围

已读新增 research-input-binding 直接测试：合法阶段不同audio/cue摘要；missing/extra/claim/source/layer/reveal/shot-start/binding-presence/reorder负例。已读 research-execution-budget.test.ts：helper的short/unknown/research值及显式override；这两类测试未覆盖P1真实Authority composition。没有运行任何测试，未独立签62项/tsc最终结果。

本报告不授权当前候选加载后派发媒体Job；先修P1/P2并冻结新SHA后窄复核。即使后续增量通过，172旧clips/128镜与offset/crop转换、新项目资产rights、真实样片/首章/全稿门、1080整片资源与完整解码及人验仍依 `RESEARCH_SEAM_AUDIT.md` 待实际完成。r7/83秒基线不应覆盖。

## 读取文件SHA256

以下绑定本报告候选字节；HEAD本身不能代表脏工作树。后续修复须以新hash复核。

| W 文件 | SHA256 |
|---|---|
| `src/host/creative/research-inputs.ts` | `979cc8a4b45efaccb62b97fee7bf19b146c255ce881b0e474a7dba95b4e56044` |
| `src/host/creative/research-execution-budget.ts` | `ec03aa2d9d050aaa3ca05bb529654e56a915b2da5fee9d396a69315d751b685d` |
| `src/host/creative/fixed-workflow-service.ts` | `529d8adf866afca559ac09089b89f604a71eec5c02753bf8e69a3f87eed1c100` |
| `src/host/agent-driven/created-render-processor.ts` | `5f53d8a7a5bc3f11fc1d23ee11822eb882c553c1bd2e39cc7e59b5000748b281` |
| `src/host/agent-driven/created-preview-worker.ts` | `d4417da76d28950caee09ca7e66f20e107aa377a8fbbff1fe7c519abb2a09d98` |
| `tools/launch-personal-v1.sh` | `019989bd8993459bad1a95ecc6f8697361070a6d0ad9b728772b84ac87772d53` |
| `src/host/agent-driven/created-run-authority.ts` | `ac35fe5eec1b5043a05f4f5824b9acc7343695c5424bd22363bc3765537e3fc1` |
| `src/host/agent-driven/created-source-application.ts` | `51275ef16c96ace3a4085920328b59c5920529f91e0a6bd6a5c8bc2cfce91b70` |
| `src/host/agent-driven/personal-capabilities.ts` | `7feb5ed4b6caa876fecc91100b8712c689ff881f46be97de3e3b7e76360a557e` |
| `tests/agent-driven/product/research-input-binding.test.ts` | `8679f9b2cc4d77c1acfd9cfc4859b36f379217f71b3292ce13637516afcf23d3` |
| `tests/agent-driven/product/research-execution-budget.test.ts` | `887b306a1f38ab8bb5699fe0acc9b84ed471105fd06fd4c9e4d025cd19c4f75c` |
