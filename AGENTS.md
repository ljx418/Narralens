## 2026-12-01 当前计划入口：创作质量增量
本轮按用户要求重排剩余计划，仅做文档；新权威为docs/execution/v1-creative-quality/PLAN.md、plan.json、docs/process/project-plan.json和06_NEXT_GOAL.md。旧技术出片NEXT与10/11旧底座批次为历史，不从A-INT重新实现。大纲/镜头草稿依次准备、合并一次人审；人工音频/字幕最小接缝可在真实录音到位前独立开发自验，但只在下一goal启动后执行。人工录音缺失不许用TTS/fixture代签真人业务通过。原17IT编号/已完成技术证据/未验WIP保留。

## 2026-12-01 最新审片反馈：内容/字幕认可，创作质量留下一阶段
用户已审看样片，反馈基本内容清晰、字幕完整；画面不够贴切，后续希望改为人工配音。画面质量、大纲、镜头设计、字幕核对和配音进入下一阶段。人工配音指人工录音/导入，不擅自改成换TTS。详见docs/execution/v1-personal-review-20261201.md及docs/process/06_NEXT_GOAL.md；封存NEXT/manifest保持捕获时原状。不得把本次反馈代签为全部交互人工验收或V1-Full，也不重复重做本轮技术粗剪。当前只记录与整理下一阶段方案，不自动启动生成或平台化开发。

## 2026-12-01 待审文件路径使用Windows格式
用户要求：向用户交付待审文档、HTML报告、成片及体验入口时，必须给出可直接复制到Windows资源管理器的绝对路径，默认使用`C:\workSpace\videoWorkLine\...`，不只给`/mnt/c/...`的WSL路径。内部执行仍可使用WSL路径；对外路径先确认文件真实存在，再转换为Windows路径。需要多个版本时标明最新待审版本、原版和修改版，避免用户误看旧文件。

## 用户规则：所有待审材料必须提供文件路径（2026-12-01）
提交任何待审材料时，必须在对话中给出对应的真实文件路径，优先提供可点击的绝对路径链接；多个材料逐项列出。适用于原型、PRD、架构图、开发计划、合同、审计与验收报告等。不得只说“已落盘”“请审查”或只给文件名而省略路径；尚未落盘须明确说明，不能冒充已有待审文件。

## 2026-11-30 最新授权：方案A，Codex直接实施个人V1
用户明确批准方案A，并准许直接使用Codex终端开发直到完成V1。这是本次429后的明确Codex接手许可，覆盖下方历史“Claude默认实施/仅文档/等待恢复”文字。
MAIN Codex可负责计划、代码、接线与自验证；领域Codex按需，未参与实现的Codex作阶段独立审查。原Claude ctx_6e769a6b50ab已经stopped/ptyKilled，保持停止，不恢复或重试429。保全六路径WIP和全部原始证据。
以PRD v1.4个人60–180秒大纲驱动旁白混合素材片、工作台审片修改、再导出与第二主题为主线。PROC0通用完善后置V2、DEFERRED_NOT_PASSED，不启动079，不使用未接受runner/checker出片；首批核实际调用、必要缺陷及下载/配音/Comfy两模板可用性，不绕过实际工程/进程风险。
同源一次一个writer；测试占用输入时不改源；headless静音。新费用/外传/模型下载、关键内容或高风险路线仍需适用授权；只在真实阻塞/必要人工决定/最终V1人验入口停。不代签人验，不进V2/V3。当前权威文件：Narralens/docs/process/03_TEAM_AND_OWNERSHIP.md、11_V1_EXECUTION_SPEC.md、06_NEXT_GOAL.md与docs/execution/v1-personal/NEXT.md。

> 2026-11-23 已批准个人V1目标。执行划分见docs/process/10_V1_EXECUTION_PLAN.md，具体多Agent职责见03_TEAM_AND_OWNERSHIP.md，长程流程以11_V1_EXECUTION_SPEC.md优先；旧多层/全矩阵前置不再默认适用。当前只交计划/spec/goal，未恢复429实现；仅在用户提交明确恢复goal后启动。

> 2026-11-23 最新范围：PRD v1.4 / docs/process/09_VERSION_SCOPE.md优先。V1为个人60–180秒创作、审片修改、再导出与重复制作；V2效率/服务完善；V3长片/风格/通用产品。旧完整V1/全部矩阵文字为历史范围，不作新V1全量前置；旧Gate不改签。仅文档，429未恢复。

## 2026-11-20 当前流程与维护授权（优先于以下历史快照）

用户批准流程规范、剩余计划、目录归档和Git同步。必读docs/process/README.md、01_DELIVERY_SPEC.md、02_REMAINING_PLAN.md、03_TEAM_AND_OWNERSHIP.md、04_VALIDATION_AND_HANDOFF_SPEC.md；当前状态以00_CURRENT_STATE.json及真实原始记录为准。大批交付、内部小闭环、交还缺项拒绝、在途测试禁止改受测输入、具名命令预约、候选检查点和独立审查必须执行。元数据检查不等于产品验收。
ClaudeCode继续负责实现，Codex设计/可执行验收样例/独立审查；未启用Codex接写核心可选路线。新429仍立即停，不自动重试/重启/切供应商或接手；额度恢复不豁免未来429。本维护轮不启动产品实现；下一goal重新核唯一writer与当前SHA后发精确票。禁止把上传WIP检查点称阶段通过或合main。

## 最新用户规则：ClaudeCode 429 必须停下（2026-11-12）

ClaudeCode 报 429 时，停止该实现任务，保留源码、未提交工作、日志和失败证据，向用户报告；未经用户对此次接手的明确授权，MAIN、领域 Codex 或其他 Agent 都不得代替它继续开发。旧 goal、旧 ReleaseAssignment 的“429 自动接手”、额度恢复、常规开发批准或“同阶段超过两次返工由 MAIN 接管”均不能代替这项明确授权。不得自动重试 Claude 请求、重启旧窗口、换供应商或更换凭据绕过。先停止继续派发，核对并记录原调用及所属子进程状态；仅观察超时不能认定进程已停，不得双写。只可进行保全现场、必要安全清理和只读诊断；不得将任务标为完成或 PASS。用户明确授权接手后，再确认原 writer 已停、保留全部工作并完成唯一写入者交接。此规则覆盖本文件下方及历史计划中冲突的 429 自动接手条款。

## 2026-11-11 最新授权：A恢复后实际开发

用户新active goal明确批准按docs/execution/A/relaunch-20261111审定包进入A实际开发，覆盖旧暂停/仅准备文字。MAIN先R0当前字节复审、受影响验证、真实共同commit及精确ReleaseAssignment，再通过Orca领域Codex管理Claude实施与自验证；无release不跨owner写。当前进度与授权记录在canonical docs/execution/A/implementation-20261111，不修改已封存relaunch包。B仍不进入；不代签人验。Claude凭据事件处置仍UNKNOWN，不能假称已轮换；当前用户goal已明确授权ClaudeCode实施，不将轮换建议设为重复开工审批。按MAIN精确release交接后可调现有CLI，不读改配置；后续用户限制优先。429必须停下且用户明确授权后方可接手、超过两次返工MAIN接管、Headless静音、保全原候选与旧Gate历史继续有效。

# Narralens 多Agent工作约定

## 2026-11-11 当前Goal：仅恢复A准备与Orca窗口管理

用户已激活A恢复准备目标，覆盖上一节“等待恢复指令”：允许组织三个领域Codex、详细设计/验收文档、主控审核和ClaudeCode启动准备；新增要求由主控管理Orca可见Claude窗口。本轮Claude只读接手检查，禁止产品代码实现、业务测试/渲染/服务启动及B阶段。交付入口docs/execution/A/relaunch-20261111/00_READ_FIRST.md；实际Dispatch以orca-dispatches.json及后续子窗口回执为准。阶段目标止于开发启动门，不把历史A实现授权自动延伸为本轮实现许可。

## 2026-11-11 最新批准：三级窗口交付流程

主Codex管理总计划/总架构/公共合同、审核领域详细设计和验收方案、协调集成与大阶段验收；BRIDGE/PRODUCT/MEDIA领域Codex分别设计、管理所属ClaudeCode与复核交付；ClaudeCode（MiniMax）主要负责编码、接线与开发子阶段自验证。详见docs/agent-driven-v1/11_AGENT_DELIVERY_PROCESS.md（从本记忆文件访问为agent-driven-v1/11_AGENT_DELIVERY_PROCESS.md）。新窗口必读该流程及TASK/HANDOFF，再复核真实HEAD/dirty/进程；不可凭旧快照重写候选或恢复暂停任务。

公共共享文件由MAIN管理，可显式独占释放给一个Claude实现，不要求MAIN亲写全部核心。独立worktree、分时单writer；详细设计/验收方案经MAIN审定后释放实现；领域先复核，MAIN再集成并组织大阶段独立验收。429停下并报告，只有用户明确授权接手后再核对原writer停止并交接；同阶段超过两次返工由MAIN接管根因与必要修复，参与实现者不自签独立审查。

本轮用户授权是流程文档调整与剩余计划/goal提示词，不是恢复开发或启动窗口；保持当前暂停，待后续恢复指令。A未完成，MAIN有未提交实现须保全。历史“仅文档/未释放”不覆盖已存在的A授权，但已授权也不取消当前暂停。

最新已批准体验基线：docs/agent-driven-v1/s0-r4/prototype.html。用户批准R4原型通过，作为V1前端体验出门门限；冻结见同目录FREEZE.json/APPROVAL.json，验收见docs/agent-driven-v1/V1_FRONTEND_EXIT_GATE.md（R4-UX-01..12）。已有工程改单镜、顶部可折叠横向工作流、可继续剪辑的非模态系统侧面板必须保持。原型人工PASS；真实产品验收NOT_RUN，IT-P02/生产release未据此释放，历史Gate不变。

## 当前授权与权威入口

体验交流最新确认：默认创作阶段Bar，点节点弹窗查任务；系统控制仍非模态。内容/脚本/素材策略/风格在Agent，制作后预览/章节/音频/封面/选镜在工作台，由Agent引导并读同一决定；普通低价值步骤自动，关键创作/异常/高风险聚合介入。样片之后，稳定前另审首章；Agent建议稳定、人类确认特定scope后省首章，不省样片/其他门。MCP可组合已登记能力、版本化模板/运行；Host继续已授权确定步骤；运行中只可经影响确认调整未执行部分。自有授权runtime按需自动启动/加载/预热，共享/未知/活动任务保护。V1无工作台流程编辑器（V2评估）。详见implementation-design/07与08；当前仍仅文档。

用户已认可截至`867b3b3`的Agent驱动路线文档，并授权并行架构/目录/任务规划。R4体验原型已冻结批准，精确生产合同尚未冻结，也没有本轮生产实现release。先读 `docs/agent-driven-v1/00_READ_FIRST.md`、`07_PARALLEL_DEVELOPMENT.md`、`08_PARALLEL_PORTS_AND_OWNERSHIP.md`、`parallel-plan.json`。

有用户后续明确授权时以最新指令为准；MAIN将其记录为ReleaseAssignment（合同/基线/范围/owner/验收）。文档认可、创建worktree、模块测试通过均不能冒充生产准入或整体验收。

## 角色与范围

- canonical `Narralens` worktree的主Agent负责集成与公共文件；`agent-driven/lane-bridge|product|media`按parallel-plan.json对应白名单工作。
- 默认拒绝白名单外修改；protectedFiles/protectedPrefixes优先于allowPrefixes。需要公共改动，在自身 `docs/parallel/lane-*/requests/` 提交具体请求，不直接改server、DDL、合同、配置、旧核心或其他分支。
- 三lane从同一合同冻结SHA起步；一个文件一次一个owner；git显式add自己的路径，不reset/stash用户工作，不自动push/合main。
- 主Agent持续接线、负责冲突/真链；worker证据只证明模块，不能自签独立外审、人验或整轮PASS。

## Codex与Claude Code执行分工（用户批准）

三个lane均采用“目录内Codex负责设计、文档、验收；同目录Claude Code CLI负责具体实现”。MAIN仍负责公共合同/核心实现、跨lane接线、统一验收和发布，现有白名单、阶段依赖与资源预约不变。两种CLI由本机不同模型供应商提供；不得推定同一额度、共享凭据或擅自切换供应商。此批准落实团队分工，不替代IT-P01/IT-P02、CP-A0或具体生产release。

每个lane的Codex先落盘任务单（完整base/contract SHA、路径范围、输入输出、验收case、命令、资源预约与停止条件），再交同目录Claude实现。Claude交代码、测试、复现与产物摘要；Codex冻结实现SHA后独立读取代码并重跑对应验收，MAIN集成后重跑真实组合链。CLI名称或供应商不同本身不是外审通过证据。

**同一lane只有一个写入者。** Codex设计/文档与Claude实现分时执行；Claude写入时Codex仅只读观察，不并发改文件、Git索引、分支或运行根。每个lane在自身`docs/parallel/lane-*/`维护`TASK.md`与`HANDOFF.md`，记录任务状态、当前writer、base/contract/HEAD、dirty文件、命令/进程、日志与接手理由。默认Codex是lane负责人，Claude仅接已释放的实现任务。

遇到 Claude **429**，必须停止该实现任务并向用户报告，保全源码、dirty 工作、日志及失败证据。未经用户明确授权此次接手，Codex/MAIN/其他 Agent 不得继续实现；不自动重试、不重启旧窗口、不更换供应商或凭据。核对原调用及所属子进程状态，观察超时不能当作已停。只允许保全、必要安全清理与只读诊断。用户授权后须确认原 writer 已停，再完成唯一写入者移交；不得 reset/stash 覆盖、不得把未完成写 PASS。旧自动接手规则已废止。

Codex接手实现后，其自测只能称内部验证，不能自签独立外审。该候选由未参与实现的MAIN/其他干净只读审查上下文复核；若MAIN也参与实现，则另取未参与的审查上下文。独立复核暂不可得时标`REVIEW_PENDING`，可继续无依赖的已授权工作，不能越过相关验收门。

## 运行与验收

- 每worktree独立var/dist/node_modules/DB/staging/profile/端口；共享固定上游只读。禁止复制或链接可写运行根制造状态串扰。
- 轻量模块测试可并行；全量、多Host、ffmpeg/GPU/Comfy与大fixture首建须主Agent全机资源预约；不得提高vitest默认并发掩盖问题。
- 自动化一律Headless、静音、不抢焦点；真实人工窗口提前告知；不访问J盘/下载模型/产生付费或外传，除非当前任务范围明确授权。
- 无假进度、无测试替身冒充生产；失败与NOT_RUN保留，未知费用/取消结果如实处理；所有工程写仍经唯一Coordinator与base/锁/审批。

## 当前允许动作

基线复核、隔离目录准备、指定原型/文档/合同协作。没有MAIN正式实现release时不自行开生产功能。后续实际开发依本轮冻结计划连续推进，普通失败自己修复，第3次返工接管共同根因；仅在人工事实/高风险契约/授权或真实外部阻塞处升级。

## 实现前汇报与大阶段人工验收（最新用户要求）

每个大阶段开始具体实现前，MAIN必须先向用户汇报：目标/范围与不承诺项、任务包与依赖、每个Agent的实际目录/角色/状态、公共改动责任、真实测试与回退、阶段人工验收步骤/通过门槛、需用户决策项。计划中的Agent不得冒充已启动或已领取任务。

采用准备轮S0和A/B/C三轮交付：A=真实短片，B=协作及完整制作，C=长片与完整V1。模块级设计/开发/内审/接线由MAIN推进，阶段末冻结同一SHA统一实证与独立复核，再由用户验收；人工结论不能由Agent代签。未取得本阶段所需准入/上一阶段人工验收前，不自动跨入依赖它的下一阶段生产实现。当前未启动实现Agent或发放生产release。

## S0工作入口

用户已批准完成并汇报S0原型与首轮合同冻结方案。旧候选见docs/agent-driven-v1/s0/并保留冻结；当前已批准体验见docs/agent-driven-v1/s0-r4/prototype.html。所有schema/TS/SQL位于文档包，尚未注册生产；R4-PROTOTYPE-HUMAN=PASS；S0-CONTRACT-REVIEW=REVIEW_PENDING，CP-A0=NOT_RELEASED。下一步完成实施文档审查与精确合同核对，开A前先汇报任务与实际分配，不能把本次文档批准当实现release。

## 2026-11-09 前端纠偏（最新约束）

历史R2要求在现有工作台增加观测区域（已由R4顶部工作流+非模态系统控制取代），其他前端保留；目标是在Agent操作时可见目标/动作/准备/待批/commit/编辑区同步状态，及早介入减少返工。上一版独立创作工作台原型不再指导前端。当前S0 R2见docs/agent-driven-v1/s0-r2/README.md；旧s0冻结包保留历史。PRODUCT新增组件放src/app/observation，MAIN最小挂载M5Panel；不加第二应用根、聊天页、时间轴或播放头。Job完成≠commit，commit≠原生编辑区已加载，无法核对native版本时显示未确认。生产实现未释放。

## S0 R3最新前端语义

用户要求顶部可折叠横向工作流Bar，及独立系统控制（服务启动/就绪、模型按需加载/预热/卸载、重试与诊断），不是Agent控制台。原剪辑区与导演控件保留。历史R3候选docs/agent-driven-v1/s0-r3/review.html，当前已批准R4见s0-r4/prototype.html；旧s0/s0-r2冻结保留历史。PRODUCT实现src/app/observation/WorkflowTopBar及src/app/system/SystemControlPanel；MAIN最小布局接线并独占系统生命周期命令，BRIDGE健康/服务发现，MEDIA受控模型runtime。当前只文档与图像，未运行模型/服务，生产实现NOT_RELEASED。

## R4实施文档阶段（当前用户指令）

当前仅做文档，不进入产品代码。权威实施设计为docs/agent-driven-v1/implementation-design/00_READ_FIRST.md与8页GAP；旧根文档已归档纠偏。R4体验已批准，CP-A0/生产release仍未释放。一般项目初始化路径拟src/host/projects/project-creation-service.ts，MAIN独占；PRODUCT只消费BootstrapPort。原M5独立注入bundle保留，不另建前端/时间轴。A05必须覆盖T12安全和T15/R4体验，正式导出必须有T20-A..H恢复与原子发布门。

## 最新授权：A轮实际开发（2026-11-09）

用户已设置active goal，明确授权实际开发并验收IT-A01..A06；此前仅文档/未释放描述为历史快照，由本节及docs/execution/A实际ReleaseAssignment覆盖。以已批准final-review、cp-a0和execution-planning为目标，不重写或调绿其历史状态。MAIN复核基线、冻结合同并发放具体范围后连续实现。A末真实短片/原生编辑/关服重开/改单镜双导出、全量/恢复/独立审查通过，报告及服务就绪后停在人工验收入口，不代签人验、不进入B。保留用户工作，静音Headless，不擅自付费/外传/J盘。

## Orca三级窗口与模型身份检查的持久补充

主控通过版本匹配的orca-cli/orchestration实际管理领域Codex及其Claude，记录Task/Dispatch/handle、父子关系、cwd/路径映射、writer与scope；输入接收不等于任务已执行，超时/静默不等于退出，不重复fresh启动。当前准备窗口在父folder，只读源码用绝对路径；实施前必须把实际工作区/cwd与release目录核对一致。

模型只用会话已显示标识，不能因CLI品牌推断供应商，无法确认写UNKNOWN；禁止读取/grep用户配置、凭据、.env、~/.claude、~/.codex或dump全量env来确认模型。PRODUCT子窗口曾违规读配置使token进入其工具输出，事件见docs/execution/A/relaunch-20261111/audit/CREDENTIAL_EVENT.md；不复述值，不掩盖，不自行轮换。既有Codex/Claude研发会话由用户明确要求启动，不代表产品新增媒体/模型provider费用或素材外传获批。
