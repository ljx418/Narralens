# NL‑008 最终证据独审（独立审查上下文）

- 审查任务：`task_b43b0c572a15` / dispatch `ctx_f400a11ab444` / terminal `term_8c659ea8072a46fd5459619079d3e5a7`
- 前序代码独审：`task_fc9762a667ae` / dispatch `ctx_1c973abe7565`（报告 `INDEPENDENT_CODE_REVIEW.md`），本轮为同一独立上下文的延续复核。
- 审查方式：只读。未启动浏览器、Host、生产任务、渲染或第二个观察者；未改动任何产品或验收证据。唯一写入为本文件与 `independent-review-receipt.json`。
- 本报告**不**代人验收：`human_acceptance` 保持 `false`，人工签署留给用户。

## 1. 结论

**PASS**（限定范围：冻结代码阶段的测试与类型检查、正式导出与全解码、同帧改色、Windows 冷重开、持久绑定与采用事实的读回、验收候选页的可操作性与路径）。

- BLOCKER：**无**。
- MAJOR：**无**。首轮代码独审的 M1/M2/M3/M6 已用最终冻结字节上的实跑证据闭环；M4 由验收设计修订 + 持久 Run 事件读回闭环；M5 由冷重开后的持久影响/批准事实读回闭环。
- MINOR：8 项（含首轮遗留 6 项），全部为标签、注释、零字节产物或文档不一致，不影响本次结论。
- **PASS 不覆盖**：真实 Studio/native Ack（仍 `pending`）、人工验收（未签）、「活动中的 V1 Run 在 V2 发布后继续按 V1」（验收设计自列待测）、正式成片的旁白/字幕连续性（人验项）、素材权利仅限本地非商业复核。详见第 7 节。

## 2. 本轮独立复核做了什么

以下结论由我本人在本轮**重新导出**，不是转述实现者或协调者：

| 项 | 我实际执行的动作 | 结果 |
| --- | --- | --- |
| 冻结清单 | 从工作树 `sha256sum -c CODE_FREEZE-NL008.sha256` | 29/29 OK |
| 冻结范围 | 与首轮 28 条逐行比对哈希 | 21 个生产文件哈希**完全未变**；仅 `workflow-route-reuse.test.ts` 变更、`mcp-registry.test.ts` 新增 |
| 正式成片 | `ffprobe` 读交付 MP4 | h264 / 1920×1080 / 30‑1 / nb_frames 4549 / 151.633333 s，与 `reuse-verified-export.json` 逐字段一致 |
| 交付摘要 | `sha256sum` 三个媒体文件 | MP4 `32b748e0…`、V1 截帧 `07b45206…`、V2 截帧 `b50983de…`，与证据声明一致 |
| **同帧改色** | 用 `ffmpeg` 自行从交付 MP4 抽出第 2720 帧，按 `accent-frame-evidence.json` 的矩形 (1050,440,1250,485) 采样 | 9000/9000 样本为青绿、均值 (103,214,168)，与 `PMI-v2-青绿.png` 完全一致；`PMI-v1-琥珀.png` 为 9000/9000 琥珀、均值 (240,197,116) |
| 旧 V1 基线 | `sha256sum` 读 `../nl-007-personal-v1/acceptance/` 两份冻结件 | `05a7604f…` 与 `602774992c1c…`，与 `PROGRESS.json` / `cold-reopen-receipt.json` 声明一致 |
| 持久库 | `stat` 真实 Host 库 | `/home/administrator/.local/state/narralens-v1-personal-film-001/host.sqlite`，13,799,424 字节，mtime 18:36:57（早于冷重开 18:37:26，即冷重开读回的是静止库） |
| 工作台截图 | 逐张查看 `cold-workbench-evidence/*.png` | 屏幕显示的 v1 摘要 `6c01977d…`、执行器摘要 `4359ab2f…` 与持久回执一致；历史版本只读（保存/发布按钮禁用并有说明） |
| 验收候选页 | 逐段阅读 + 复核 `review-candidate-browser.json` | 5 张图加载、视频 151.633333 s、跳转 90.66 s（= 第 2720 帧）、1920×1080；页面状态写明「待独立复核」「独立复核进行中」 |

## 3. 冻结代码与测试门（对应首轮 M1/M2/M3/M6）

三份串行门在**最终** `CODE_FREEZE-NL008.sha256`（18:40:15，29 条）上执行，且每份日志开头与结尾都重跑了清单校验：

| 门 | exit | 内容 |
| --- | --- | --- |
| `frozen-nl008-core.txt`（18:41:44 校验，Start at 18:41:47） | 0 | 5 个文件 / **95 tests passed**：`mcp-registry.test.ts` 41、`workflow-route-reuse.test.ts` 1（10.3 s，真实 stdio + 真实 Host）、`workflow-template-store.test.ts` 2、`workflow-route-storyboard.test.ts` **19**、`workflow-template-graph.test.ts` 32 |
| `frozen-nl008-panel.txt`（18:42:57 校验） | 0 | `workflow-route-panel.test.tsx` **16 tests passed** |
| `frozen-nl008-types.txt`（18:43:34 校验） | 0 | `tsc --noEmit exit=0`，且类型检查后再次校验 29 条清单 |

- **M1 闭环**：三份门的运行时间均晚于最终清单与全部冻结文件的最后写入，证据与冻结字节之间不再有时间空档。
- **M2 闭环**：storyboard 19 个用例首次有实跑证据（首轮为零）。
- **M3 闭环**：`workflow-route-reuse.test.ts:42‑45` 新增断言——`exposedToolNames()` 必须为 24，真实 stdio `tools/list` 必须为 28，非路线名排序后必须**等于**基线 24，路线名必须恰为四个。该文件其余内容（三种图拒绝、发布在 driver 渠道被拒、陈旧保存 409、错误分镜 409 `REVIEW_STALE`、重放 prepare 一致、outbox 绑定、未授权启动 428、`countJobs()` 不变）与首轮逐行一致，属**加强**而非放宽。
- **M6 闭环**：`tsc --noEmit` 在最终冻结字节上通过，覆盖首轮缺失的面板与 `m5.css`。
- **首次补跑失败已核对**：`frozen-nl008-gates-ui-registry-test-failed.txt` 显示失败的是 `mcp-registry.test.ts:643`「workbench UI registry … names the three closed surfaces」，实际值比期望多出 `workflow.route.list/read/save/publish`。这是**旧期望未同步**，不是产品缺陷：`contracts/agent-workbench-ui-v1.registry.json` 的哈希与首轮完全相同（`bac99a1a…`），其 `operation_allowlist.workbench.v1` 本就包含这四个操作。修订后的期望为完整六项，并保留「三个封闭面」「local‑assets 四项」「agent.v1 仍含 context.read/job.read」「31 条路由」「allowlist 封闭且无重复」等全部原有断言。
- **SIGTERM 那次**（`frozen-nl008-gates-signal-143.*`，exit 143）在被终止前已通过 `mcp-registry` 41 与集成 1，与协调者「未证明断言失败」的说法一致；本轮不据此下任何结论，只以三份 exit=0 的门为准。

## 4. 首轮 M4 / M5 的闭环核对

**M4（Run 读回不含路线绑定）——按修订后的验收设计闭环。**

- `ACCEPTANCE_DESIGN.md` §4.2 已改为：plan version、输入摘要、scope digest、状态与门走普通 Run 读接口；**模板 ID、版本、定义摘要从持久化的 `workflow.run.prepared` 事件核对**，关联同一 Run、同一 scope 与输入引用，并在冷重开后复核；明确「初期不扩张既有 `WorkflowRun` 投影」。该修订与冻结合同一致，保留了原要求的实质（持久化读回 + 同 Run 关联 + 冷重开复核）。
- `verify-persisted-reuse.mts` 以**只读**方式打开真实 Host 库，断言该 Run 的 prepared 事件**恰好一条**，并断言 `event.payload.workflow_route` 深等于驱动侧抓到的 binding 加上已发布路线的 `chart_accent`/`narrative`；同时断言事件的 `run_scope_digest`、`plan_version`、`input_digest`、`input_refs` 与 Run 一致。
- `cold-persisted-reuse-binding.json`（generation 95）读回：`template_id route-e15f7c77…`、`version 2`、`definition_sha256 8e255c67…`（与 `cold-reopen-receipt.json` 中已发布 v2 一致）、`chart_accent teal`、`narrative evidence_first`、`accent_target scene-nl007-pmi / production / [1,2]`；`storyboard_ref` 亦出现在 `input_refs` 中（恰好一条）。

**M5（被批准引用的刷新后影响未独立读回）——闭环。**

同一脚本对**两个**影响做连接查询（`impact` JOIN `created_impact_fact`），并断言：

- `preparedAdoptionPlanDigest(oldPlan) === reviewed.plan_sha256`、`preparedAdoptionPlanDigest(newPlan) === refreshed.plan_sha256`（**重算**摘要，不是比对存量字符串）；
- `refreshed.native_plan_sha256 === approval.plan_sha256` 且 `refreshed.plan_sha256 === approval.plan_sha256`；
- `refreshed.state === 'consumed'`、`samePreparedReviewEffect(oldPlan, newPlan)`（刷新前后效果等价）、`newPlan.target_snapshot_id === applied.snapshot_id`、`newPlan.target_source_digest === applied.source_digest`；
- `cp_a0_approval` 中实际提交的行等于 `{impact_id: imp_caed1842…, action_digest: f6382a56…, state: 'consumed', consumed_transaction_id: adopted.applied.transaction_id}`。

即：批准真正指向的刷新后计划、其目标快照与源摘要、以及实际消费事务，均已从冷重开后的持久库读回并逐字段核对。

## 5. 媒体、持久数据与工作台

- **正式导出**：`reuse-delivery-ready-resource-retry.json` 显示 Job `job_e6f4dc82…` `succeeded`、交付 `ready` / `qc passed`、`download_ref` 与 `artifact_ref` 摘要均为 `32b748e0…`；快照 `e635cc20…` 与采用快照、Run 快照一致。QC 逐项通过（snapshot_identity、inputs_local、inputs_rights、inputs_complete、render_spec、render_config、upstream_pin、output_space、media_* 系列）。`upstream_pin` 记录了固定上游 `e70d9d93…` 与 worker 摘要相符。
- **全解码**：`reuse-verified-export.json` 记录 `nb_read_frames 4549 = nb_frames 4549 = plan_frames 4549`；我独立 `ffprobe` 复核了容器与流参数。**注意**：产品侧 `media_full_decode` 的证据产物 `d_…_full_decode` 摘要为 `e3b0c442…`（空输入的 SHA‑256），即零字节文件，只能读作「解码未输出错误」；独立确认来自上面的帧计数。
- **同帧改色**：见第 2 节，我已从交付文件自行复现。
- **Windows 冷重开**：`cold-reopen-receipt.json` 记录同一 `instance_id`、代际 93（建路线）→ 94（导出）→ 95（冷启动后），两版已发布路线逐字段读回，`delivery.sha256` 与我算出的 MP4 摘要一致，`prior_receipt_read: true`；`reuse-cold-start-windows.txt` 显示 `host.stopped` generation 94、随后三次 `NARRALENS_RUNTIME_OPERATION_UNAVAILABLE`（冷态）、再 `host.status` generation 95 `health: ready`、`cp-a0-r4+research-v1`、`workflow_route_reuse available`。两份个人 V1 冻结交付亦被保留并记录摘要。
- **工作台真实状态**：三张冷重开截图与持久回执一致（见第 2 节）；`cold-workbench-evidence/receipt.json` 记录 `route_write_performed: false`，即冷重开期间未做任何路线写入。
- **验收候选页**：`review-candidate.html` 给出成片、跳到约 01:30 的核对点、四步工作台验收与通过条件、复核记录链接、以及准确 Windows 路径（页面与 MP4 路径经核对存在；启动脚本 `C:\workspace\videoworkline\Narralens-agents\main-integration\tools\windows\Start-Personal-V1.ps1` 在工作树中确实存在）。工程编号 `a7d0cc5b46` 与 `project_77fbc3c9…` 一致。页面明示「验收材料待独立复核」「独立复核进行中」，并说明本轮范围是「固定制作流程和图解可编辑参数」，未把叙事标签当作渲染证明。

## 6. 边界声明（必须随结论一起读）

1. **首轮资源中断**：第一次正式导出被资源监督器以 `WSL_MEMORY_RESERVE` 终止（`generation93-resource-supervisor.jsonl`）；原 Job 进入 `attention`、Run 提示 `retry_failed_step`；工作台对同一范围重新授权后发出第二次正式任务（`attempt_tag: resource-retry`，Job `attempt 1` / `execution.attempt 2`）。**本报告的 PASS 覆盖的是第二次任务产出的交付**；第一次的失败留痕被保留，但「失败未污染工程状态」没有独立的负例断言，只有交付快照与摘要一致这一间接事实。
2. **V1 保留**：个人 V1 的审片页与人工回执摘要经我复算与基线一致；两份 V1 交付在冷重开回执中以摘要形式保留。V1 的**媒体文件本身不在本证据目录**，因此「改色前」截帧的来源只能靠记录的 `45ea1906…` 关联，无法由复核者重新导出。
3. **未签人工**：`human_acceptance` 在 `PROGRESS.json`、`accent-frame-evidence.json`、`cold-reopen-receipt.json`、`cold-workbench-evidence/receipt.json`、`review-candidate-browser.json` 中一律为 `false`。本报告不代替用户签署，也不宣布人工验收通过。
4. **权利范围**：交付 QC 的 `inputs_rights` 明确「11 项素材仅限本地非商业复核，商业许可**未**认证」。本报告的 PASS 不构成任何商业使用许可。
5. **叙事标签**：两条候选路线的差异是创作取舍说明；实际进入成片的受控变量只有重点色。证据页与候选页均未把叙事顺序或色块示意当作生产渲染的证明，本轮未发现此类越界声明。

## 7. 未执行的验证（NOT_RUN / 待人工）

| 项 | 状态 | 说明 |
| --- | --- | --- |
| 真实 Studio / native Ack 与实选目标镜头 | **NOT_RUN（pending）** | `sample-coordinator-applied.json` 中 `native_ack = null`，`native_sync` 由 `pending` 变 `unknown`；验收设计 §4.3 要求的 `native_sync=loaded` 未取得。协调者已声明未把「编辑器已确认选区」写成事实。 |
| 人工验收（集中人验） | **待用户签署** | 不在审查权限内。 |
| 「活动中的 V1 Run 在 V2 发布后继续按 V1」 | **待测** | 验收设计 §3 自列待测；证据目录中除设计文档与首轮报告外无任何相关记录。 |
| 正式成片的旁白/字幕连续性与音画对齐 | **待人验** | 52 条单行字幕的逐条核对是针对**粗剪**（`sample-media`）做的；正式成片只有帧数/时长/解码与截帧证据，字幕与旁白需人耳人眼确认。 |
| 冷重开后的「无新增写入」负例 | **未单独验证** | 仅有 `route_write_performed: false` 与库 mtime 早于冷重开这一间接事实。 |
| 正式再导出 | **未执行** | 本轮交付即第二次正式任务；未见「从已采用快照再次发起正式再导出」的记录。 |

## 8. 发现清单

**BLOCKER**：无。

**MAJOR**：无。

**MINOR**（8 项）：

| # | 位置 | 事实与影响 |
| --- | --- | --- |
| 1 | `cold-persisted-reuse-binding.json` 字段 `reviewed_plan_sha256` | 该字段写出的是**刷新前**影响的计划摘要 `90cfa604…`，而本次真正被批准并消费的是 `action_digest f6382a56…`。断言本身正确（脚本另行验证了 `refreshed.plan_sha256 === approval.plan_sha256`），但字段名会让人误读为「已复核的计划」。建议改名为 `pre_refresh_plan_sha256`。 |
| 2 | `cold-persisted-reuse-binding.json` `locks_checked: []` | 刷新前后两份计划的 `locks_checked` 都为空数组（脚本断言二者相等）。即本次采用计划**没有**任何锁被检查；「锁与消费」中的锁一项实际为空，需 MAIN 确认这对本采用是否可接受。 |
| 3 | 交付清单 `media_full_decode` 证据产物 | 摘要 `e3b0c442…` 为空输入的 SHA‑256，即零字节。它只能表示「解码未输出错误」，无法区分「解码已执行」与「未写出任何内容」；独立确认目前依赖 `reuse-verified-export.json` 的帧计数（我已复probe）。 |
| 4 | `LIVE_EVIDENCE.md:27` | 仍写「正式导出运行中」，与同文件第 34 行「第二次正式任务到达 succeeded」矛盾。属未更新的残留段落。 |
| 5 | `review-candidate.html` | 未披露交付 QC 记录的权利边界（仅限本地非商业复核、商业许可未认证）。验收页应让读者在签署前看到该限制。 |
| 6 | `review-candidate.html:62` | 写「独立复核进行中」；本报告落盘后该句即过期。审查不得改动验收证据，故留待重建页面时更新。 |
| 7 | `contracts/agent-workbench-ui-v1.registry.json` `availability.workbench.v1` | 只列 `native.reopen` 与 `review.part.describe`，未列 `workflow.route.list/read/save/publish`；而同一文件的 `operation_allowlist.workbench.v1` 与网关加载器实际暴露的六个操作包含它们（`mcp-registry.test.ts:643‑650` 已按加载器实况断言）。状态面与允许面不同步。 |
| 8 | `contracts/agent-driven-a.registry.json`（不在冻结清单内） | `deferred` 仍含 `workflow_template_draft/revise/validate/publish/deprecate: B blocked`，与已部署的 `workflow.route.*` 不一致。 |

首轮代码独审的其余 MINOR（`mcp-server.ts` 头部注释称 `tools/list` 不触碰 Host、`WorkflowRoutePanel.tsx:233` 的 `answer.published` 死分支、冲突后重试必然再失败、`workflow-route-contract.ts` 每次 `ajv.compile()`、`decodeDefinition` 用模块级能力集重校已存图、MCP 侧把 `AgentContractError` 压成通用错误）**在生产代码未改动的前提下依然成立**，本轮不重复计列。

## 9. 与代码阶段报告的一致性

- 首轮 `INDEPENDENT_CODE_REVIEW.md` 的结论为代码阶段 NOT PASS（证据口径），其 M1/M2/M3/M6/M4/M5 已分别由本轮第 3、4 节的证据闭环。
- 本轮未发现任何生产代码改动：最终清单 21 个生产文件哈希与首轮清单完全相同。
- 结论差异仅来自证据补齐与验收设计修订，不来自对首轮判断的修正。
