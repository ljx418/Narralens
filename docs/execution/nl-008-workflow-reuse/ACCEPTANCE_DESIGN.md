# NL‑008 工作流复用验收设计

本票完成静态核对。下列 MCP、持久化、工作台、媒体、冷启动及人验均为 **NOT_RUN／待测**。执行人是 MAIN，冻结候选后的独立复核由未参与实现者完成。范围以 [SCOPE.md](SCOPE.md) 为准。

## 1. 输入和冻结基线

| 对象 | 执行时使用及保全 |
| --- | --- |
| A · 六章研究源 | 读 `../chat-to-video-v1/inputs/china-us-2040/original-brief.json`、`case-manifest.json` 和 `import-receipt.json`。原包预期 SHA‑256 为 `8c224d8d9c51a6556e926ab642ed05bd8a2a65a6be917521e3afccb139ad3f7b`。在已授权本地聊天上抽取路线与引用，留简报摘要和出处索引。A 只做结构化选案，运行前后核对研究工程和 Job 无本轮写入或长片重渲。旧离线导入回执记载 `host_called=false`，仅支持源包溯源。 |
| B · 另一真实聊天 | 读 `../nl-007-personal-v1/inputs/original-brief.json` 和 `source-receipt.json`，原件 SHA‑256 `398d3d108e56e5deb673ef117db425bc41778ba7cad87b61db59443423aae205`。如沿用 `production-brief.json`，记录其 SHA‑256 `a032c5b0afa8c834950d2d8dbf32ea06ac1ae74d1769e747cc69cb8cbe2c20a1` 及范围内的 120 秒制作目标。用真实内容创建全新 project ID。若相同 intake 回放只指向原 NL‑007 工程，使用当前合同支持的独立 intake／创建意图并记录来源关系。独立工程入口待测。 |
| 既有交付 | 以 [NL‑007 人验回执](../nl-007-personal-v1/acceptance/HUMAN_REVIEW_RECEIPT.json) 中 r2、r3 的正式 Job、快照、MP4 SHA 和冻结审片页为依据。总体裁决为 `ACCEPTED_WITH_NOTES`，逐项操作未分别签署。以 [NL‑007 独审](../nl-007-personal-v1/acceptance/INDEPENDENT_NL007_FINAL.md) 及其冷后回读、历史正式回执核对研究 r8/r9 快照及交付 SHA。已有项目、历史下载、批准和失败证据原样保留。 |

开测前记实施根 `/mnt/c/workspace/videoworkline/Narralens-agents/main-integration` 的实际 HEAD、受测文件及构建摘要、已部署 UI 与 renderer pin、固定 storage/DB／媒资／交付根的身份、Host instance ID 和 generation。此次静态读到 HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`，工作树带在途改动。等 MAIN 冻结并公告本次闭包再取运行身份。登记受控本地测试时间、同实例原有在途 Run 的 checkpoint 及实际资源 guard。已有并行任务时用只读观察或等安全空档，冷启前确认任务、队列、进程树空闲。

## 2. 实际入口与第一组验收

从**真实 stdio MCP**开始。MAIN 将下面的命令作为本地 MCP 客户端的启动配置，从实施根执行，`NL008_RUNTIME_ROOT` 使用当次已登记的 owned runtime 实际根。

```bash
node --import tsx/esm tools/agent-mcp.ts --root "$NL008_RUNTIME_ROOT"
```

1. `initialize` 后请求 `tools/list`，保存实际工具名和 JSON Schema。随后 `tools/call` 调用 `narralens_capabilities`，记实际 instance/generation、合同版本、能力版本与可用性。仅见 `tools/list` 代表 façade 声明，Host 请求成功由真实调用及关联回执证明。跨 generation 重连 stdio。认证材料、一次性链接及私有原文留在原受控位置，证据仅存脱敏版本。
2. 从已知归属的工程调用 `narralens_context_read`、`narralens_workflow_read` 和 `narralens_workflow_run_read`。使用返回的实际 project/run ID。工作台打开同项目，从顶部阶段条展开节点，记录 Host/页面的项目、节点顺序、阶段状态、同一 Run、已展示的模板版本及摘要。收集脱敏网络响应与带上下文截图，刷新再核。若页面只展示阶段而缺发布版本或 Run 绑定事实，登记 UI 接线待测或缺陷。页面录屏和 MCP 输出各自保留。
3. 对 NL‑008 的选案、草稿、校验、发布及精确版本读回，从当次已部署合同和 `tools/list` 取得名称及参数。先以真实 MCP 从 A 提交结构化选案并读回 Host；查询计划、Job 和工程状态以证明没有渲染／采用。若任何必需操作缺失、只有纯函数测试或 Host 返回不可用，保存清单、实例能力和失败响应，停止该依赖链，标记 `BLOCKED`。可独立执行只读历史回归。

静态接线已有 `tools/agent-mcp.ts` → `src/mcp/mcp-server.ts`／`registry-view.ts` → `host-application-ports.ts` → `/api/agent/v1` → `src/host/agent-driven/application-dispatcher.ts` → `FixedWorkflowService`／Host storage。原短片基线为 `personal-short-film@1`，执行摘要 `4359ab2f62a1fec87610dc02c9b13feb8177333f7638ad3e232339e80930311f`。现有 schema、路由及映射见 `contracts/agent-driven-a.{schema,registry}.json`。工作台用 `AgentWorkbenchClient` 读 `workflow.read` 等事实，`WorkflowTopBar` 展示节点，`PersonalRunControl` 和 `CreativeReviewPanel` 走可信工作台，`M5Panel` 通过现有 Studio bridge / gateway 连接原生编辑器。当前静态版本的 `execution-profile.ts` 和工作台入口仍依赖固定 profile 标识，registry 把模板修改及发布工具标为 deferred。设计文档 08 中的模板工具是拟议名，版本化持久记录、精确读回、批准 UI 接线与实际调用名均待部署确认。 [现有工作流 MCP 规格](../../agent-driven-v1/implementation-design/08_WORKFLOW_MCP_CONTRACT.md)

## 3. 选案、发布与版本保全

1. 用户在 Agent 中看 A 的两份结构化方案「先讲关键证据」与「先解释概念」。两案固定同一来源摘要、题材及受控能力。每案列首个解释段落的先后内容、引用、预期画面差异和取舍。保存实际用户选择及对话来源，Host 读回所选路线及决定。此决定只覆盖创作方向。
2. 通过真实 MCP 校验并发布所选路线 V1，读回规范化节点、参数、条目 ID、版本、状态、执行摘要、基线 profile 与保留的门。以 V1 为父版本只改变一个受控偏好，校验并发布 V2。用 Host 读回父子关系和语义差异，并明确版本摘要是否与执行摘要分开及各自绑定内容。发布前后核对没有新 grant、执行 attempt、Job 或工程提交。重复同一已支持的幂等请求，读回同一版本；语义不同的重复提交按实际冲突合同验证。记录请求、响应、关联 ID 和 Host 回读。
3. 在 V2 发布前为 V1 留真实绑定对照。优先用已经符合授权范围的 V1 Run。若无法安排有活动任务的同版 Run，使用独立的未开跑 V1 Run 检查身份持久化，并将「活动中的 V1 Run 在 V2 发布后继续按 V1」列为**待测**。V2 发布后同时回读精确 V1/V2 和原 Run，核模板 ID、版本、执行摘要、计划版本、scope/input digest、检查点和版本当前指针。受测的 V1 固定版本读回应成功。对陈旧写入基线或标识／摘要不匹配的绑定应拒绝。旧版是否允许主动创建新 Run 由冻结合同确定。
4. 冷启动后从新 MCP 会话再次精确读回 V1/V2、原 Run、B 的 V2 Run 与计数，和冷前逐字段比对。记录同一持久根和实例身份、增加的 generation、原工程未改及实际 UI 回读。可使用 MAIN 批准的只读持久化查询核对存储层记录；出具实际 API、跨进程和 UI 三类证据即可，保持原数据库写入边界。

### 受控偏好怎样证明已消费

`src/host/creative/personal-outline-plan.ts` 的 `compilePersonalDraft` 按 `outline.sections` 顺序生成 script 与 `storyboard.shots`，按 `section_id` 关联合成文本摘要、实测旁白帧数与镜头。它是**现有顺序消费者**。静态未见已发布模板的偏好进入这个消费者。MAIN 冻结时须记录新字段准确的 schema 路径、允许值、默认行为、规划转换文件／函数，以及在批准大纲和生成语音前把绑定值映射成实际段落或镜头顺序的接缝。若冻结方案使用更小的受控外观参数，须同样指明参数的实际消费者，例如正式 Storyboard 场景字段至原生场景编译所消费的字段，记录为何调整范围，保留两种创作路线的比较及实拍验证要求。

用 **B 同一原始简报与生产简报摘要**及等价来源、资产、工具版本和生成条件取 V1/V2 对照。分别记录两个 Run 的实际 input digest 和各自覆盖的派生输入。预先选定 B 的首个解释段落及可辨的两个标记，例如具体证据与概念说明的镜头／旁白锚点，记录两版的预期顺序。若叙事顺序只在段内改变，指出真实消费字段及实际镜头排列。若改变旁白顺序，重建对应语音编排和 cue，按新文本及实测帧数重新对账。顺序对照应显示标记出现的先后，外观对照应显示目标对象属性的改变。核每版持久绑定的偏好值／版本摘要 → 实际 planner 输入和输出字段 → 正式发布的 Script/Storyboard 版本和 SHA → `draft-plan.json`、原生入口／场景 HTML、prepared proof 和各自时间窗 → 同源真实预览帧序列及正式成片时间戳。记录 section/paragraph/shot/native clip IDs、帧区间 `[start,end)`、字幕文字与证据图。验收可从现有生产链取得最小授权对照片段；B 的 V2 仍须整片正式交付。即使有两版计划和场景文件，缺真实画面对照时标记画面差异待测。A 与 B 题材差异、UI 标签变化、预期值、手改下游文件均无法证明偏好消费。

## 4. B 跨项目生产、采用和再导出

1. MAIN 通过实际 MCP `narralens_intake_put/read` 导入、用户在收件箱确认、MAIN 读回有效决定并用 `narralens_project_create` 创建。保存原包 → 生产摘要 → intake 版本 → 确认及创建 Job → 新 project/r1。只复用已获授权本地媒资及可证实的权利。登记实际源、派生、音频及字幕并发布本项目 Script/Storyboard（现有 `narralens_artifact_put`）。校验旧片无变更，B 的语义产物与 B 的来源及项目身份匹配。
2. MAIN 以实际 `narralens_workflow_run_prepare` 或冻结的等价真实复用入口传入明确 V2 及 B 的 inputs，通过普通 Run 读接口核对 plan version、输入摘要、scope digest、状态和门。模板 ID、版本和定义摘要从持久化的 `workflow.run.prepared` 事件核对，关联同一 Run、同一 scope 和输入引用，并在冷重开后复核。初期不扩张既有 `WorkflowRun` 投影。带用户在工作台打开同 Run 授权。保留可信 UI 的真实点击及 Host 授权回读（渠道、Run、scope、允许行为、有效期）。确认付费、外写、runtime mutation 为 false。内容决定、发布、既有项目授权与本 Run 的执行授权分别对账。
3. MAIN 以 `narralens_workflow_run_start` 与 `narralens_task_prepare` 在现有注册闭包中推进，按当前 gate 和读回的 `run_id,plan_version,step_id,attempt,input_digest,run_scope_digest,authorization_id` 填实际 execution binding。验证 definition、sample、delivery 的阶段事实及 definition/sample/qc/adoption 的原门；对照 `narralens_job_read`、`narralens_workflow_run_read` 与工作台状态。真实候选挂接独立的 ReviewPackage，核画面、旁白、字幕、镜头摘要与权利 QC、当前 revision 和影响摘要。用户播放候选并通过工作台「确认并采用」或部署中相应可信入口；MAIN 以 `narralens_review_read` 查同包决定和已限定的 Approval，再经 `narralens_change_apply` 与原 ProjectCoordinator 提交。保存 `project/run/package/version/impact/approval`、base、锁与消费、单次 revision 增量、新 snapshot/source digest，读取 `native_sync=loaded` 的真实 Studio Ack 并实选目标镜头。候选期间采用前的工程 revision、snapshot/source 与原基准对账。
4. 从已提交快照以现有 `task.prepare` 的 `render_snapshot` 按正式默认（合同提供时用 `use_host_render_defaults`）走 NativeRenderer → QC → Delivery，核 Job 成功、`narralens_delivery_read` 的 ready/QC passed、owner 下载。完成 Windows 冷重开及选镜后，从同一 B 已采用快照发起正式再导出。保存真实再导出请求及响应、实际新 Job/attempt 和 owner 下载回执，依现有幂等规则使用新的有意用户操作。若现有入口只能复用既有 Job，记录实际行为及再导出缺口。每次核项目、快照、source 和实际文件摘要。允许编码结果出现相同 SHA，另一次交付由 Job/attempt 与正式发布回执证明。

B 成片应围绕中美经济周期、美林时钟和「中国是否弱复苏」组织成完整叙事，有提问、解释、数据证据和有限结论。若沿用 B 基准证据，抽核生产 50.5／新订单 49.4 与 50 分界、中国 2026 年 10 月 CPI 同比 0.7%，美国同月总体同比缺报且没有用环比代填。单位、时期和限定随引用出现，避免把两国直接硬套同一象限。根据 B 的原包、已核事实和实际获批脚本留逐项证据，其中有区分 A 六章宏观预测内容的对照片段。只复用路线／规则的采纳由 B 新的脚本、镜头、快照、原生生成和交付证明。 [B 审片稿与来源索引](../nl-007-personal-v1/SCRIPT_DRAFT.md)

## 5. 逐项负例与停止条件

负例固定使用本轮隔离对象、真实配置和脱敏请求。从调用前后读回 Run/Job/attempt/发布版本／author revision，以及当次关联事件证明**无新增派发或工程提交**。对照合法的三节点样本 `definition: []/[]`、`sample: [definition]/[clip.prepare,snapshot.render]`、`delivery: [sample]/[qc.inspect,delivery.package]`，斜线前后分别为 after 和 capabilities。按当前 MCP schema 将测试向量装入实际字段。分开记录 façade 校验、Host 校验或可信 UI 的来源。仅有客户端拒绝时，Host 防护保持待测，使用合同允许的真实测试入口补测。

| 编号 | 单独输入／操作 | 通过条件 |
| --- | --- | --- |
| N1 | 合法图中加入一个未注册能力 | 拒绝，能定位能力字段。 |
| N2 | sample 指向不存在节点 | 拒绝，记录缺失依赖。 |
| N3 | definition、sample 构成两节点环 | 拒绝，可辨成环。 |
| N4 | 重复节点、自引用、重复数组项、畸形字段／超限、任意路径或脚本字段分别提交 | 按冻结闭集与形态拒绝；保存实际失败原因。 |
| N5 | 合法无环图移除必要审阅依赖／越权调用 delivery | 发布或执行入口拒绝绕门，合法 profile 的原门保留。覆盖纯图验证之外的 MAIN 闭包。 |
| N6 | 用旧 expected version 修改当前草稿；用 V1 版本配 V2 摘要准备 Run | 分别拒绝，原发布版本、原 Run 绑定和 Job 计数无变化。精确回读 V1 仍可用。 |
| N7 | 未授权的 B Run 启动／直接 task；提交别的 Run、过期或不匹配的授权 | 各入口失败或进入明确待授权状态，零任务派发，保存 Host 的授权原因。 |
| N8 | 通过 MCP 发现／调用授权、批准采用等受信专用能力；再以过期、错工程、错 base 或错候选的采用请求试提交 | 可信写入口未向普通 MCP 授权；采用按绑定拒绝或提示重新审阅。正确采用重放保持单次 commit。 |
| N9 | 无效参数值或尝试改已绑定 Run 的偏好 | 未发布非法值或派发非法执行；已有 Run 的绑定不变。 |

遇未知提交结果，按 correlation/idempotency key 及持久 Run/Job/attempt/交付对账，确认未提交或具备合同行为后才安全重放同一意图。暂时失败只推进独立可验项。发生版本冲突／许可过期时，保存原失败，读当前版本及影响，经既有界面重新取得适用决定。出现工作台与 Host 分歧、画面偏好未消费、下载摘要不等或初次冷读失效，冻结对应证据，暂停下游签署，修复后复验原失败向量和最小受影响闭包。重型浏览器、渲染、编码与全解码串行，按已批资源条件及真实 guard 执行，保留 Windows paging、Linux 缓存观察例外与其余限制。资源异常先读原 Job／进程树和 guard，沿原取消、回收和对账路径收敛。新 ClaudeCode 429 冻结对应票及日志，确认 writer 状态并等用户对此次明确授权，验收人员不接写。 [资源规范](../../process/15_RESOURCE_BUDGET_SPEC.md)

## 6. 媒体和 Windows 重开

- 每次正式下载留 owner HTTP 状态、实际字节、SHA‑256、与 manifest/QC 的同项目同快照引用。以当次批准的 Host 正式规格核 `ffprobe -count_frames`、帧率、分辨率、轨道数、编码、时长，帧数与计划吻合。短片以实际测时 60–180 秒判断。现有正式默认和 NL‑007 先例为 1920×1080/30fps、H.264 与 AAC 双声道。用 `tools/run-resource-bounded.py` 包装全片音视频解码，`ffmpeg -v error -xerror -err_detect explode -i INPUT -map 0:v:0 -map 0:a:0 -f null -`，留退出码、错误输出及成功解码计数。实际资源参数按 MAIN 当次批准传入，可从经验证命令复用配置。 [既有完整命令与检查口径](../nl-007-personal-v1/acceptance/README.md)
- 抽帧含首尾、目标解释段落的进入／两个锚点／退出、边界两侧和无关段落对照，记实际时间码及原因。验证镜头无黑段、缺字、遮挡、断裂，重点核图例、字幕行及语音字幕对齐、音画时长、削波／异常静音。用户完整试听、观看及判断表意自然。对再导出同样复核解码、时长、预期顺序和音画内容，按实际比较证据表述范围。
- Windows 实施入口 `C:\workspace\videoworkline\Narralens-agents\main-integration\Narralens-Personal-V1.cmd` → `tools/windows/Start-Personal-V1.ps1` → Ubuntu-24.04 的 `tools/launch-personal-v1.sh start/open`。由 MAIN 在空闲时用同一 owned root 的现有 stop/status 入口正常停机并收证，用户双击当前实施入口，进入同一本地工作台。保留 Windows 入口、实际打开、ready 与同根新 generation 的脱敏证明。技术烟测 `-CheckOnly` 自身会 start 且在打开浏览器前退出，如执行应单独记录。历史 [NL‑007 启动脚本](../nl-007-personal-v1/acceptance/Start-NL007-Workbench.cmd) 留作冻结证据。
- 采用后先验证同标签刷新，再关闭浏览器从正常入口重开，再验证真实 Host 停启。每次从列表打开 B，新选中同一目标 clip，记录 project/revision/snapshot/source、帧区间及新原生 load/selection Ack；同时回读两个模板版本、V1 历史 Run、V2 现行 Run 及 r8/r9、NL‑007 r2/r3 下载与 SHA。真实 SDK/UI 回执须证明加载，截图单独证明可见性。记 Windows 审片文件和交付索引实际可双击路径。

## 7. 留证与人工待签

执行时证据落入本阶段新且独立的 `acceptance/<attempt>/`，每次重跑新建 attempt 并关联上次失败。下列是执行期文件名，当前设计没有生成运行回执。

| 文件 | 最少记录 |
| --- | --- |
| `00-baseline.json`、`01-mcp.jsonl` | 源包与历史基线 SHA、部署摘要、运行身份、实际工具 schema 及关联调用回执。 |
| `02-route-version.json`、`03-workbench/` | A 两个计划、真实内容决定、版本发布及 Host 持久读回、前后无派发对账、实际页面及网络响应。 |
| `04-negative.jsonl`、`05-preference-trace.json` | 每负例的输入、拒绝来源、前后计数；每版偏好至画面、Shot、原生片段和正式交付的关联证据。 |
| `06-run-adoption.json`、`07-media/` | B 项目、受信决定、授权及门、原 Coordinator 采用与 native Ack、两次下载和 QC/解码、实际帧与声音检查。 |
| `08-cold-reopen.json`、`09-evidence-index.json` | Windows 入口及重开层次、冷前后版本/运行/历史快照对账、资源日志、各证据路径和 SHA、预期与实测及未决项。 |
| `10-independent-review.md`、`11-human-receipt.json` | 未参与者的只读复核，用户原始裁决、范围、时间、验收用版本和文件 SHA、意见及未逐项核验的内容。 |

集中人验顺序为在 Agent 看 A 两案并选定，查看 V1/V2 的受控差异，从 Windows 打开 B，核工作台记录和实际选镜，播放 B 完整短片及偏好对照窗口，确认听感、字幕、事实表达和修改符合意图，并从冷重开工程查看再导出的正式文件。记录用户实际操作、意见与裁决。技术通过、正式采用和作品质量分别引用各自证据。用户若只给总体裁决，逐项未签维持原状态。检查表最终使用 `PASS`、`FAIL`、`BLOCKED`、`NOT_RUN` 和人验 `PENDING`，任何缺证项目保留具体缺口。

交回 MAIN 的未决项包括实际模板 MCP 方法与版本/历史 API、独立 B intake 路径、受控偏好的字段和消费者闭包、活动 V1 Run 前后兼容实证、当前 Windows 冷启与人工双击、短片和再导出双份媒体证据及集中人验。以上均待冻结部署后按步骤验证。
