# NL-010 实施票：personal-short-film 独立封面审核包

负责人：Orca 长期 ClaudeCode 实施窗  
MAIN 合同：`NL010_COVER_REVIEW_SCOPE_RULING.md`  
准备依据：`PROJECT_COVER_PACKAGING_CAPABILITY_VERSION_PLAN.md` 路线 (b)；当前冻结候选见 `COVER_QC_STAGE_IMPLEMENTATION_REPORT.md`。  
工作树：`Narralens-agents/main-integration`；保留所有现有改动，不 reset/clean/stash/commit/push。

## 目标

打通 personal-short-film 的独立封面审核包与受控封装闭环：由 Agent/MCP 发起封面任务，工作台显示候选并提交可信人类决定；决定只选择封面，不推进章节或 delivery gate；后续明确请求经 Host 形成新不可变封装/快照，原文稿、旧 Run 摘要和历史成片不被改写。研究流程继续拒绝封面。生产 profile 不因缺少封面而阻断交付。

MAIN 裁定以 `PROJECT_COVER_PACKAGING_CAPABILITY_VERSION_PLAN.md` §1.1 为准：仅复用 `TaskPrepare.cover_binding?: CoverBinding`，版本由 binding 格式自身表达；禁止平行 `packaging` 字段，也不修改 `Instance.contract_version`。以下共享合同由 MAIN 维护，实施窗不得修改：

- `src/contracts/agent-driven-types.ts`
- `contracts/agent-driven-a.schema.json`
- `src/mcp/mcp-server.ts`
- `docs/execution/nl-010-services-delivery/NL010_COVER_REVIEW_SCOPE_RULING.md`

如实现显示合同无法覆盖某个生产边界，停在该边界并提交精确证据/差异请求，不自行扩合同。

## 实现范围

1. 以可信工作台确认产生的唯一可选 `TaskPrepare.cover_binding` 显式冻结任务级封面事实；Host 派生并校验 `narralens.project-cover-binding@1`，调用方不得提交 cover binding、路径、候选 ID、asset ID 或摘要。未知/错误 binding fail closed；不得引入平行 `packaging` 字段、能力登记表或 `Instance.contract_version` 新值。
2. 用既有 `CoverBinding.format` 实现 route (b)，不新增持久化版本登记、不改 `cp_a0_template_version`、`cp_a0_run`、`cp_a0_plan_version`、template/plan digest、SQLite 冻结 schema 或收据祖先；旧行必须逐字节保留。
3. personal-short-film 的 `ReviewPackage.kind=cover` 是 project-scoped、gate-neutral 的独立包。它只能在当前 Run 的 `sample` 经可信 UI `accept_and_adopt` 且 `adoption` 已 accepted、当前 committed snapshot/source 仍一致时，由可信工作台显式申请。发布/决定可记录并精确重放，但不能创建、接受或满足 `RunGate.cover`，不能让 `_nextRunState` 跨过任何章节/交付步骤。终态/过期 Run 不允许隐式重开。精确历史 key 重放只返回原回执。
4. 生产装配真实注册 cover decision guard。对于 personal gate-neutral 包，授权事实必须同时证明可信 UI 决定、同 Run accepted sample/adoption、当前可执行 Run、同项目/owner 与唯一候选 PNG 字节摘要及可验证权利事实；不得要求不存在的 `RunGate.cover`。缺 guard、缺确认、候选/源变化或摘要不符时事务零写。legacy gate-cover 仍按原有 gate 规则。
5. 仅用现有候选/审阅 UI 和媒体读取边界呈现；不新建页面，不开放通用 `task.prepare`。实现一个窄化、专用的封面包请求操作，输入仅为当前项目/Run 的授权上下文，不接收路径、候选 ID 或客户端绑定；预览/决定继续复用现有 cover UI 和只读、project/run/owner-scoped 读取。
6. 接通已选封面的后续 Host 任务冻结、原生工程写入、快照 supplement、随包附件下载与 QC。缺封面仍 `not_applicable`；权利、来源和 manifest 合同不放宽。
7. personal 的唯一前置是当前 Run 的 `sample` 经可信 UI `accept_and_adopt`、`adoption` gate 已 accepted，且对应 committed snapshot/source 仍与当前权威一致；不得新增 stage 或 gate。research profile 仍明确拒绝封面；legacy local-short-film 的 gate 与旧包/旧任务行为不变。没有 `cover_binding` 的旧 personal 行须按原合同回读，旧 digest 不变。

## 允许写入路径

- `src/host/agent-driven/**` 中封面任务预留、生产装配、封面读取/快照/交付消费所需的精确现有模块；确需新建时限于 `src/host/agent-driven/cover-packaging-capability.ts` 及其专属测试。
- `src/host/creative/fixed-workflow-service.ts`、`src/host/creative/product-repository.ts` 中 cover package gate-neutral 逻辑。
- `src/app/observation/**` 与 `src/app/m5/**` 中既有 cover review/preview 组件的最小接线；`contracts/agent-workbench-ui-v1.registry.json` 中仅增加封面专用操作；不要重做工作台或开放通用 `task.prepare`。
- `tools/build-native-workbench-validators.ts` 的输入哈希文件生成结果（如合同校验命令要求）及 `tests/agent-driven/**` 的直接测试。
- 证据与报告仅新增到 `docs/execution/nl-010-services-delivery/` 的新票目录；不要覆盖历史报告/失败捕获。

禁止写入任何共享冻结合同、NL-011 至 NL-014、项目状态索引、其他窗口模块或历史证据。遇到这些必要依赖先向 MAIN 报路径和原因，暂停该子边界。

## 必须给出的验收证据

- 小型临时 SQLite / Host 真实入口的 personal happy path：已有合法短片 Run → 封面候选发布 → 工作台可信选择 → 显式能力请求 → Host 冻结封面 → 受控准备/快照 → supplement/QC/下载 → 关闭后重开读回一致。
- negative matrix：缺失/错误格式 binding、外部 cover binding/path、research profile、终态旧 Run、跨项目/跨 Run/错误 owner、非 trusted UI、候选字节漂移/候选集替换、无封面、无 guard；每项验证拒绝且相应 source/revision/pointer/gate/job/idempotency/outbox 无错误写入。
- 合同回读：旧 request_json 缺少 `cover_binding` 仍可解码且 canonical digest 不变；Host 派生 binding 的精确重放逐字段一致、跨候选或变更 binding 异 digest 拒绝；固定模板/旧库表/迁移收据不变。
- focused test、`pnpm exec tsc --noEmit`、`pnpm run check:workbench-contracts` 原始命令与 exit code；不得声称独立复审或阶段 PASS。
- 写集逐路径、git 状态、逐文件重算 SHA-256、NOT_RUN、残留风险、Windows 路径报告。候选冻结后停止写入，等 MAIN 安排未参与者独立复审。

## 资源与停票

只使用小 PNG/临时库与现有本地 Host；不跑正式整片、ComfyUI/GPU、浏览器 headed 测试或高盘写测试。既有 79 秒/21 分钟交付不重跑。若出现新 ClaudeCode 429，停止本票并保留现场，未经用户对此票再次明确授权不得由 MAIN/Codex 代写。相同根因两轮修补仍失败则停止该接缝，交 MAIN 根因复盘。
