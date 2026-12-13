## 当前权威状态（2026-12-13；旧轮次均为历史证据）

- 阶段编号、版本范围与当前状态以 `docs/process/project-plan.json`、`docs/process/09_VERSION_SCOPE.md`、`docs/process/02_REMAINING_PLAN.md`、`docs/process/00_CURRENT_STATE.json` 和 `docs/process/06_NEXT_GOAL.md` 为准。NL-010 已技术关闭，人验集中留至 NL-014；不重开封面实现。
- NL-011：R3 独审 NOT PASS（B0/M1/m0）原样保留。R4 round 2 作者报告 strict=0 drift、frozen=0 未声明漂移，但依赖 25 项声明式 supersession；MAIN 尚未接受该冻结政策，R4 仍 NOT_READY/NOT_PASS、未冻结/未独审。已按新 MAIN 票派发独立 R5 readiness 重建：精确 SHA 基线、完整关系闭包、tool.version OPEN 对普通 H5 PASS 的阻断/例外 MAIN 裁决、Route B 五组共 20 个唯一计划命令槽及 stdout/stderr/exit（实际均 NOT_RUN）。H5 仍 NO-GO/NOT_RUN/未授权。
- NL-012：通用长片、100+ 独立镜头及性能矩阵已迁入 V2；历史候选、未执行和权利缺口不改写。六章验证片的内容、素材贴合、旁白、字幕、图解/动效和编辑质量仍属 V1。
- NL-013：R1/R2 根因复盘及 MAIN 处置已完成。R7 仅部分历史候选；新 MAIN R1 全矩阵候选正在隔离重建 S-01…S-09，未冻结/未独审。候选通过独立复核并由 MAIN 接受前，不编后继实施计划、不启动 T-A2/Host 写入。
- NL-014：当前验收 HTML 过期。须待 NL-011 R5 与 NL-013 全矩阵门稳定并通过独立复核，再按实际代码、媒体/VTT/rights/重开导出证据、Windows 路径和用户操作刷新。`human_acceptance=false`，不代签。
- 执行边界：NL-011 R5 与 NL-013 全矩阵候选是互不重叠的两条写入线；R4 及全部历史只读保留。最多两条写入线，不再增派细碎窗口。不得 reset/clean/stash，不批量暂存未知改动，不 commit/push；不启动 H5、T-A2、Host、下载、GPU/媒体任务或 Route B 实际变异/恢复。ClaudeCode 遇 429 停对应票并报告。

## 当前权威：个人 V1 有意见通过

NL‑007 已由用户确认「有意见通过，意见可以后置」。状态为 `V1_PERSONAL_WORKFLOW_READY`，适用于个人本地视频制作、审改和再导出。查看 `docs/process/00_CURRENT_STATE.json` 和 `docs/execution/nl-007-personal-v1/acceptance/HUMAN_REVIEW_RECEIPT.json`。NL‑008 起的后续排程见 `docs/process/project-plan.json`。下列实施记录供追溯。

## 历史执行规则：NL‑006 有意见通过后，派发 NL‑007

状态和回执见主文档目录 `Narralens/docs/process/00_CURRENT_STATE.json`。NL‑007 开工时，稳定接口、独占路径、明确自测且能与主线并行的首张代码票直接派给 Orca 可见 ClaudeCode。优先复用已受信空闲窗口。有独立盘点、详细设计或验收设计时同时派 Orca 可见 Codex 子窗口，验收准备与实现并行。MAIN 负责共享合同、集成和阶段验收；未参与实现者做独审。详细触发和例外见 `Narralens/docs/process/13_PARALLEL_CREATIVE_DELIVERY_SPEC.md` 顶部。新 429 停对应票，按用户对此次的明确授权恢复或交接。

> 2026-12-04 用户明确授权暂时取消固定Linux缓存盘15/10GiB余量门槛；个人入口显式observe-cache-disk-only，内存/RSS/CPU/C盘储备/缓存大小及增长上限保持。原渲染链继续，不因该预设磁盘余量再阻塞。

## 当前权威：用户已批准约21分钟六章全片升级，NL005回到主线

2026-12-04用户明确选择“用现有约21分钟六章研究内容验证全片升级，仍不视为最终发布题材”。canonical docs/execution/nl-005-full-film-continuation/APPROVAL.json / PLAN_AND_GAP.md / PROGRESS.json。83秒r7四项接受仅是质量基线，旧六章21:43是SOURCE_ONLY粗剪，不得把任一称为新版全片已完成。按缺口逐章复用声音/文稿/素材，补全片导演表、语义动效/艺术与正式research链，不无条件重制所有资产；旧“不得重做21分钟”在本次明确授权范围内被替代。NL006工作台人验可并行，不再作为全片开发停点；下一集中人验是新版六章完整片。保留83秒原工程/所有冻结证据，不造第二渲染器/时间线/Job库，不跳过既有真实授权门或伪造人验。MAIN Codex唯一集成writer；必要时未参与实现者只读独审；重型串行2GiB/2CPU树预算和paging授权保持。当前active goal已启动实施；MAIN可在source-before与IMPLEMENTATION_RELEASE记录范围内修接缝、生成候选和执行正式research链；不把源代码测试或导演草案称为全片完成。以下为历史，不自动恢复旧UI停点/旧运行任务。

## 当前权威：用户已授权NL-005实施，候选与102相关测试已通过，浏览器验证在途

本次active goal授权覆盖下方上一轮仅文档限制。canonical docs/execution/nl-005-visual-storytelling/PROGRESS.json；保留NL004 r3/原声/字幕/双导出。已新增单次受控translate薄增量、固定Lucide图源与四镜统一作者候选，生产Compiler/tsc/102相关测试通过，不是原生/正式采用/人验通过。browser-qa-01正在运行，仅按实际session38174/日志核，不重复启动。后续完成样片图源实际浏览器→Verifier/Worker→同原工程真实批准/采用/重开→完整导出/局部编辑再导出→独审→一次集中人工验收。当前83秒为本轮完整质量验证片，不擅自认作最终发布题、不重制21分钟。MAIN唯一源码writer；重型串行、原资源预算/paging授权保持。以下为历史。

## 当前权威：集中审片ACCEPTED_WITH_NOTES，质量提升并入完整片

用户核对文件与会话认可“图解帮助理解、动态自然”，五checkbox未勾选，不能推断工作台/声音/全项/V1通过。原JSON与范围见canonical docs/execution/nl-004-compat/quality-uplift/REVIEW_RECEIPT.json；完整提升方案PLAN.md。本轮仅反馈归档/计划，无生产修改。保留r3和已验双导出，后续NL-005/006提升对象与状态机制、跨镜连续、统一艺术tokens与少量成熟开源配方；不重开无限逐图返修、不重制21分钟片、不新增渲染器/时间线/Job库。当前无新的用户技术决策阻断。以下为历史。

## 当前权威：NL-004技术闭环完成，等待一次集中人工质量审阅

r2与改单图r3均真实UI批准/Coordinator提交，原生loaded与刷新重开回执已验证，双1080p/30fps/2489帧正式导出ready/QCpassed及owner HTTP下载SHA对账完成。当前canonical docs/execution/nl-004-compat/review-current.html和formal/RESUMED_EXECUTION.json。不是全仓测试/V1/未经辅助UX/人工质量通过。保留旧失败与attention；单图源改但仍全段编码，冷Host不并行Studio以保持原2GiB/2CPU预算。集中人审后按NL-005/006/007继续，不逐图问批，不重做21分钟片。以下为历史。

## 当前权威：r3采用与原生重开已验证，第二正式导出进行中

原始baseline正式1080p交付已ready/QCpassed；Storyboard2只改首图accent，实际新预览成功，真实UI批准/Coordinator r3提交/native loaded与刷新重开均已对账。第二正式导出job_8452a8619d0042b8b8cef08c67423021在同一原Host/DB路径、generation39冷态running；禁止并行重活、打开Studio或修改生产源码输入，监督formal/owned-host-resource-supervision-cold-edited-final-export.jsonl。最新检查点canonical Narralens/docs/execution/nl-004-compat/formal/RESUMED_EXECUTION.json。立即导航/TTL采用修复115相关测试及独审通过，不是全仓/V1/人验通过。完成实际第二交付/QC/hash/音画对账和最终独审后一次集中人审。不重做21分钟片、不新建渲染器/时间线/Job库；2GiB/2CPU及Windows paging授权保持。以下为历史。

## 当前权威：r2与首次正式交付已完成，冷态改单图预览在途

正式baseline交付ready/QCpassed，1080p30/2489，actualOwnerHTTP baseline-export.mp4 SHA526a02… 与同源独立片相同；真实r2采用/native ack/刷新重开已验证，不冒充人验。palette Storyboard2仅一字段accent，媒体/字幕/其他三场景/上游runtime字节不变。暖Host预览资源超2GiB保留attention并正常取消未采用Run；新Run e787…在真实UI授权后先关闭浏览器、正常停闲置Host/Studio、同DB冷起generation37才派发。当前source job0d6f…succeeded，preview job2cb4…running，严禁重启/改其源码输入/并行重活。当前权威canonical docs/execution/nl-004-compat/formal/RESUMED_EXECUTION.json；guard owned-host-resource-supervision-cold-authorized-palette.jsonl。预览结束后idle时补已审即时导航rebase（现代码只TTL过期才触发）、回归/独审，再实际r3采用/native ack、冷态第二正式导出，集中人验。2GiB/2CPU不提高；Windows paging授权保持；不SQL清attention、不重生声音、不做21分钟片。以下为历史。

## 当前权威：真实预览完成，修复延时审阅采用边界

真实preview job_a538ce0e0e6b4cb18abe3b90b94a250b已succeeded，83秒2489帧960×540审阅profile及五份owner下载Hash对账完成；不是1080p正式导出。真实UI采用首次409：打开r1空工程让selection0→1，source/revision/control不变。失败保留，未采用。后续原general grant已到期，禁止续旧grant或回拨生产时钟；正在对“历史producer证明+新的真实UI单次采用批准”窄边界做代码/提交闭包/独审验证。当前正式Host generation32尚为上一候选，无在途Job；不得把未加载修复称成功。最新证据canonical docs/execution/nl-004-compat/formal/ttl-repair及RESUMED_EXECUTION.json。继续最终检查→独审→原Host受guard加载→真实UI/Coordinator/native ack/重开/改单图/双导出→集中人验；不重渲无变化83秒，不伪造批准，不签V1。以下为历史。

## 当前权威：用户已确认，真实Host预览运行中

用户“已确认，继续”已通过服务端核实v3 confirmed=true并完成真实project.create。真实工程project_83c60a8489ae46acb86060335074860a；五素材已在原UI登记并对账，实际Script/Storyboard已发布。intake v4只是把真实素材/rights编号绑定进同一已批准内容，不要求重建工程或重复确认创建。实际Run run-9683a4f1-5d0a-4583-aca0-0529468b255f在已批准本地范围内获原UI操作授权；记录为Agent辅助操作，不冒充人工审片。第一次预览因MAIN运行环境遗漏浏览器安装路径失败，原失败保留；已核准现存缓存并修正，正常第二次执行后preview Job job_a538ce0e0e6b4cb18abe3b90b94a250b实际running。当前原Host在已有资源guard下，原DB/launcher/预算不变；监督formal/owned-host-resource-supervision-browser-fixed.jsonl。canonical当前检查点docs/execution/nl-004-compat/formal/RESUMED_EXECUTION.json。继续只读轮询真实Job/进程，不按旧started重启；完成后实际采用/native ack/重开/改单图/双导出与最终独审集中人验。尚未正式采用/人验通过。下方等待v3确认/旧blocked为历史。

## 当前权威：NL-004候选验证完成，等待真实工作台简报确认

canonical Narralens/docs/execution/nl-004-compat/CURRENT_READINESS.json与review-current.html为当前入口。新83秒2489帧及file-search04/water05各660帧原生全解码通过，六页严格正逆DOM/PNG与127相关测试/tsc/build通过；定点独审水箱P2已关闭。不是全仓/人耳/用户人验/正式采用通过。原个人Host已恢复并加载当前代码，同一DB；简报intake-3603425e-c70a-47b1-8b13-37d76899c71b当前v3、confirmed=false，真实UI可见。只在用户实际点击内容确认后继续正式创建/素材/Run/Coordinator/native ack/重开/改单图/双导出，不伪造授权，不重渲已验三片。浏览器/渲染子进程已清理，产品Host保留供确认。旧失败一处日志覆盖限制见cross-topic/evidence-limit.json；其余证据保留。Windows paging授权及唯一生产链不变。以下为历史，不恢复旧渲染/编译失败状态。

## 当前权威：NL-004新原生片技术通过，跨题与正式审改待验

当前批准后的完整排程见canonical Narralens/docs/process/02_REMAINING_PLAN.md；实际证据见docs/execution/nl-004-compat/PROGRESS.json。新Linux原生2489帧/约83秒完整解码通过、127相关测试与类型检查通过；非全仓/视觉/听感/人验通过。跨题真实源已生成但编译仍失败，须定位输入/合同，不放宽校验。正式Host采用/native ack/重开/改单图/双导出仍待。C盘超时与缺字失败保留，旧23235/48512不是运行任务；当前已完成渲染，不按旧started文件重启。下一步跨题和真实审改，独审后一次集中人审；保留唯一Compiler/Coordinator/Renderer与paging授权。以下为历史记录，不覆盖本段。

## 当前状态：C盘整段超时，短同源对照定位性能

原83秒C盘NativeRenderer已RENDER_TIMEOUT，group_settled=true、guard无资源停止/无残留；上游取消清理了partial，不得宣称部分影片保留/可审。C盘两组6秒实际返回151.5/156.4秒（旧SVG/DataMagic），独立解码待；exec外层143与guard child0差异原样保留。Linux磁盘实际已恢复约21GiB，原15/10GiB门未降低；同源同配置Linux短对照句柄23235在运行，按真实结果/进程查询，不重启旧48512。新本地有界stderr observer9测试及定点独审通过，加入后tsc待复验。当前权威Narralens/docs/execution/nl-004-compat/PROGRESS.json。三Recipe/跨题官方源已有增量；新全片/正式采用/人审仍未通过。以下为历史。

## 最新实施事实：118相关测试通过，综合原生渲染进行中

Canonical Narralens/docs/execution/nl-004-compat/PROGRESS.json为检查点。新DataMagic固定JS已接唯一Compiler/Assembler/Verifier闭包，worker篡改拒绝、TypeScript、runtime重建及生产页面随机帧通过；独审24帧P1修前失败修后通过，已关闭。当前单次NativeRenderer任务句柄48512；只按真实进程/结果查询，不依据started文件自动重启。全缓存与输出在C盘，私有Linux小型组装临时目录已清理，预算未降低。尚未签新MP4/正式采用/native ack/重开/改单图/双导出/跨题/人验。继承WIP、旧失败/审批/声音保持；下方旧31/1状态为历史。

## 当前执行入口：NL-004隔离试验已有证据，生产接线未完成

统一项目编号NL-001..014不变。当前事实与剩余排程见docs/execution/nl-004-open-source-plan/CURRENT_EXECUTION.md（canonical Narralens文档根）；统一计划docs/process/project-plan.json，下一goal见06_NEXT_GOAL.md。DataMagic/ztd真实源帧隔离试验已执行，非正式原生接入通过；新增primitive专项31通过1失败且修后未复验。下一步视频可读性/生产闭包→三Recipe→真实采用/native ack/重开/改单图/双导出→跨题独审与一次集中人审。保留唯一Compiler/Coordinator/Renderer、既有声音/WIP/失败证据与paging授权。下方“仅文档/新上游未运行”为历史，不恢复旧限制，不提前签V1。

## 最新已批准基线：开源优先方案落盘，下一段从兼容试验执行

用户明确批准上一轮开源方案并要求更新完整后续计划/goal。本轮只做文档落盘，新上游未安装/运行。当前唯一入口docs/process/02_REMAINING_PLAN.md、project-plan.json，批准记录docs/execution/nl-004-open-source-plan/APPROVAL.json，实施细节PLAN.md，next goal见06_NEXT_GOAL.md。统一NL-001..014不重编：当前NL-004开源兼容→三Recipe/同源接线→真实审改与跨题集中验收；NL-005是用户选定完整视频制作，不默认重制中美21分钟；NL-006工作台体验；NL-007双主题个人V1。当前题仅回归，既有83秒整体接受保留，不代签正式采用/V1。优先上游实际源/组件，必要才薄适配；现有唯一ExplainerScene/Coordinator/NativeRenderer及paging授权保持。以下为历史。

## 最新图解方案：开源源/组件优先，本轮只读审计与计划完成

用户要求优先成熟开源，必要时才自研。已核七仓固定SHA/许可/关键源，当前入口docs/execution/nl-004-open-source-plan/PLAN.md与review.html。DataMagic为主要配方来源、ztd为组件兼容试验、Archify/Excalidraw/Plot现有接线保留；不复制139配方、不新写同款图表引擎。新上游仅源码阅读，未安装/执行/渲染，不签生产接入。DataMagic实际用Remotion hooks/HTML/foreignObject、ztd动态用now/RAF，须先隔离验证到既有frame(t)。保留唯一ExplainerScene生产合同，VisualPlan仅作者层。Splash不照搬逐图审批。当前题只是回归，三Recipe跨题+真实采用/重开/改单图/双导出仍待；本轮不改正式生产工程。此前案例研究与整体样片接受保留，以下均为历史。

## 最新用户裁决：样片整体接受，研究题只作工作流基准

用户接受83秒整体结果，但图例质量不足。中美不是最终成片题材；不得继续逐图美化或重制21分钟片替代通用能力建设。本轮已实际观察24条缓存方法视频192静帧及6个窗口72个1fps序列帧，不冒充看完11小时/连续播放/听感。依据与新NL-004内部计划见docs/execution/nl-004-visual-grammar/PLAN.md、review.html、USER_FEEDBACK.json；仍保持唯一NL编号。优先三类通用视觉语法、可辨对象与状态变化，然后真实生成—验证—修改/采用/重开/双导出和跨题集中验收。新动效未实施，不签正式采用或V1通过。Windows paging授权仍有效。以下为此前历史。

## 最新用户授权：允许虚拟内存，恢复NL-004原生渲染

用户明确取消Windows可用物理内存余量的启动/停止限制，授权直接恢复。本项目使用canonical tools/run-resource-bounded.py --allow-windows-paging观测Windows物理内存、不据其阻断；CPU/进程RSS/WSL/磁盘与增长/清理边界保留。此授权覆盖下方8GiB资源阻塞和自动停止指令。读取当前真实render-started/result/failed与活进程后执行既有NativeRenderer，不另起渲染器或改已选声音；仍不得伪造真实UI审批或声明未完成验收。授权记录docs/execution/nl-004-vector-adapter/paging-authorization/authorization.json。

## 2026-12-03 最新实施检查点：83秒原生样片已完成，待集中人审

用户取消Windows物理RAM余量门后，MAIN已实际执行原NativeRenderer；首次成功影片经全解码后由独审发现后两镜对比度问题，已内部修正深色底板/线宽/冗余网格，再原生输出并检查。当前完整2489帧、1080p、30fps、41条单行字幕、沿用已选声音。实际MP4/QC/独审/Hash及Windows审片入口见docs/execution/nl-004-vector-adapter/release-readiness.json；旧失败和首版完整影片均保留，不重生声音或重制21分钟片。

全仓tsc已通过；相关测试、两个Vite构建、worker集成通过；全仓测试套件未在本轮签署。当前依然SOURCE_ONLY候选，不是正式Host prepared/Run/采用。只集中完整样片人审，不逐图问批；真实登记/可信UI授权/Coordinator采用/native ack/重开/改单图/双导出仍待完成。用户paging授权仍有效，任务渲染已退出且无浏览器残留。继承WIP保留。下方为历史记录，不得恢复旧阻塞或旧声音。

## 2026-12-03 最新授权：按已审架构恢复NL-004实施

用户本次明确批准继续开发，覆盖下方此前“仅文档”停点。唯一writer MAIN Codex；canonical B/docs/execution/nl-004-implementation-start/IMPLEMENTATION_RELEASE.json与IMPLEMENTATION_TICKET.md规定范围。先真实后端/保真适配/合同与Compiler/Verifier同源闭包，资源满足后原生独立短片样本。继承WIP保留。heavy最新预检宿主5.20GiB<8GiB被拒，不重试/降门/动共享服务；可独立源/CPU工作仍须fresh准入。只在完整样片集中人审或真实决策/授权/外部阻断处停；不逐图问批。当前保真SVG适配/Compiler合同已进入实现候选；65项最终图源/场景测试、修改闭包类型检查通过，完整检查/原生/人验未完成。最新实施证据见canonical docs/execution/nl-004-vector-adapter/PROGRESS.md。

## 2026-12-03 当前最高限制：仅文档重对齐，不实施

用户明确本轮仅做文档，不进入具体代码。当前入口docs/design/nl-004-realignment/00_READ_FIRST.md；PRD v1.6、03/04/05/11与8页中文GAP为当前设计基线。MAIN自行识别图解适用性；未来开发内部选型/修正后集中完整样片人审，不逐图问批。保留R4工作台，实际后端与源码状态按CURRENT_CODE_MAP；系统面板当前health只读、NL004未正式采用/原生渲染，不能签完成。当前文档不构成实施release；旧授权/“继续生成”与下方历史停点不覆盖本轮限制。此前AGENTS原字节见docs/design/nl-004-realignment/history/AGENTS.md。

## 2026-12-03 当前新增要求：集中样片审阅与概念解析Skill

用户要求提高整体图解质量和Skill实际参与，减少小阶段反复人审。MAIN自行完成解释模型、真实开源生成、内部视觉比较、保真适配与原生样片验证；只在完整样片或实质内容/授权/资源阻断处停线。NL-004B优先使用项目内.agents/skills/narralens-concept-diagrams/SKILL.md；方法库/路由及出门条件见docs/execution/nl-004-skill-lib/PLAN.md。它是作者源解析与编译，不是已完成生产后端/新渲染器。实际生成与未完项以日志为准，旧Skill和证据不改。

## 2026-12-03 新增优先级：NL-004B开源图解落地纠偏

用户指出工具研究未充分落实画面质量，反馈成立。先实际调用Plot/Archify/Excalidraw并保真适配、移植shotcraft到既有frame(t)，再推进原生短样。当前Archify源已生成且静态9项通过，未deliver/未入片；Plot已安装但生成被3GiB资源门阻断，无产物，不自动重试。不得把手写primitive接线验证称为完成开源视觉方案。参见docs/execution/nl-004-open-source-visuals/README.md。原生产WIP/声音/证据保留，以下资源与采用边界仍有效。

## 2026-12-03 当前停点：NL-004B5/C4已实施候选，资源阻断最终验证/渲染

入口docs/execution/nl-004-native-integration/review.html。用户选择聊天版、图解方向、B=平实声音（仅p03），p02/p04按语义；用户已批准本次继续。MAIN修改W中的可选Storyboard.explainer_scenes、纯frame编译、plan/assembler/verifier及publisher消费者图，代码与旧WIP全部保留。97项受影响测试子命令通过、round描边小修后31专项通过、已有typecheck0；最后统一验证在首命令前因宿主1.53GiB<3被拒，不能称最终整门全绿。

真实完整三段音轨82.9667秒/2489帧，复用三个已选前缀，只新增三尾段；末尾补160个24k采样，无调速；40单行短cue，ASR段锚+字符插值不是强制对齐。真实内容原生source-only源为9clips，未Host登记或正式采用，native-video不存在。静态图不是NativeRenderer截图，内部vector层不是GUI独立clip。

禁止在资源不足时继续模型/测试/渲染，禁止降预算、重启/卸载共享服务或反复试。自己的TTS均COMPLETED，Chromium未启动。恢复后先fresh准入，从render-selected.py和run_final_checks.py按真实状态继续，不重生声音，不重复旧gate，不直接整片重制/D采用。原NL-004.0/current-tip门会因授权生产修改而移动，不改旧门调绿；原冻结产物与19份原实现已hash归档在本轮before，历史与当前实现分开验。当前状态以00_CURRENT_STATE及本轮README为准，下方历史入口不覆盖此段。

## 2026-12-02 当前权威：NL-004A/B/C候选齐备，待集中选方向

入口 docs/execution/nl-004-candidates/review.html。三版同事实边界文案、三类确定性图解源/静态合成、三种同文声音意图/实际API请求已备；声音NOT_SUBMITTED，没有新音频。所有候选未采用，NL-004D未启动，不能签NL-004全完成或V1通过。旧21:43片和NL-004.0冻结包保留，禁止改动其受保护代码/Skill使证据失效。

下一步先集中选文案/图解/声音方向，再fresh准入短试听、音频对齐与原生B5/B6，最后另行D综合样本，不直接整片重制。三类图解HTML900帧是示意预算，非音轨时序；SVG源码可改非工作台逐元素已验。浏览器fresh预检内存不足，本轮未启动；不要降门槛。

编号保持唯一NL序列：NL-004A/B/C/D为同主阶段子线；原NL-005声音工作纳入NL-004C，NL-005现在是样本通过后的全片增量推广；NL-006/007审改与第二主题验收保留。project-plan本轮前态存于候选evidence；更早下方入口均为历史。

## 2026-12-02 最新反馈：完整影片创作质量需修订
用户要求前景图解更丰富、参考小Lin说；文案更有人味；配音节奏/语气单独调整。蒙板下视频没有新意见，已认可的本人音色保留。最新研究/目标架构/技能/核对页：docs/execution/chat-to-video-v1/creative-direction-review/review.html；仍为NL-004/005，未通过V1。新技能在.agents/skills/narralens-explainer；目前仅静态流程/数值比较SVG及点击揭示可运行，不是生产图解编译器或已接Comfy生图。
本轮仅完成研究设计，未重渲全片/新配音/生图；目标新实体未接线。后续先做代表性图解与声音独立候选再应用整片。OpenFilm已有产品接缝但现片为离线FFmpeg；OpenMontage有限提案适配，Pixelle未证实接入。浏览器资源预检4.36GiB<8被拒，禁止为页面QA降低预算。更早“首章待审/声音不可用/片已通过”等指针均以此反馈及project-plan最新current_stage为准。

## 2026-12-02 最新停点：完整六章影片已交付，等待整片人工审片
入口docs/execution/chat-to-video-v1/inputs/china-us-2040/full-film-review/review.html；完整film-review-v1.mp4 SHA256 0c313f3950caaa33c9ad64b3ad862b5d324552edca7e3b3479d05fee460ca55d，21分43秒/1080p/30fps/39095帧实际完整解码通过。六章MP4、6023字448条96号单行字幕、SRT、30张真实截图和独立只读交付复核齐备。用户已认可新声音短样并批准全片；不要重复询问或重做。当前人验是完整影片，不再是首章或短样。
2处数字ASR待听、9处说明性/占位镜头和证据边界页面明示。来源与声音保留本地，不发布。SOURCE_ONLY不等于正式工作台Run或V1通过。当前资源规范以15_RESOURCE_BUDGET_SPEC当前表为准；浏览器未运行、不因旧8GiB记录重开重型任务。已完成阶段进程已退出，共享服务未重启。后续按用户影片时间点意见局部修，不做无依据整片重渲染。

## 2026-12-02 最新授权：声音可用，继续完整六章审片
用户明确“批准继续 声音可用，继续全片”。r5短样人耳通过，最新参考narralens_full_ref_20261202_181149已单独登记授权本地完整六章片，不覆盖mvp_main/首章声档、不发布。MAIN继续NL-004/005逐章生成真实声音、贴题实拍/图表、单行96号字幕和完整粗剪。此前等待短样意见/仅首章授权均为历史，不重复求批。每次<=100字声音任务沿已测预算顺序运行，停线只取消本prompt；用真实音频对齐，禁止猜时长或把准备稿当成片。资源/文件保存与共享服务规则不变。

## 2026-12-02 最新声音短样已完成，待人耳确认
用户批准按任务预算推进NL-004/005至完整分章审片。revision-05/voice-review.html与voice-audition.wav已生成：新本人声档首章开头15.8秒，原生1.0、无后期调速。Draqiva任务cd932c62-8b01-4bcd-8eb1-ceb18f75dd6f完成，耗时约15.4秒；全机采样宿主最低空闲3.77GiB、显存最低空闲11.60GiB（非模型独占峰值）。旧8GiB预检拒绝属历史，声音新分档见15_RESOURCE_BUDGET_SPEC。无浏览器/整章生成，新声音NOT_RUN人验；先等短样声音意见再批量配音。六章稿现存，后五章未生成，full-film-current-readiness.json列GAP。禁止用旧声音状态或历史goal重试/否认本次已完成短样。

## 2026-12-02 新录音已取：生成暂受资源预算阻断
最新Draqiva recordings/20261202-181149-e80f570fee8a/reference.wav为21.08秒，两遍同一句，逐字稿齐全。新候选声档narralens_ch01_ref_20261202_181149已用API登记，未覆盖mvp_main，未生成新声音。revision-05/voice-reference-check.json和voice-audition-request.json已准备。heavy预检宿主约3.95GiB < 8GiB被拒（exit3）；禁止降门槛/启动模型或反复重试。资源恢复后先fresh预检及空队列，再仅提交短样听审，不直接整章。单行字幕仍为待新音频对齐草稿。

## 2026-12-02 最新停点：声音多项不满意，单行字幕草稿已备
用户否决r4声音与字幕区域：要求字幕始终一行；音色/停顿/读稿感/节奏多项待改。revision-05准备60条96号字单行草稿，815字保留，但时间只是r4估算，语义与新配音对齐待做；未生成新声音/影片。先看revision-05/REFERENCE_AND_SUBTITLE_PLAN.md。等用户新参考原始录音，用15–30秒短样确认自然度，再整章；不覆盖mvp_main、不重复0.85后期、不因拆字幕逐行生成声音。r4仅保留可播放历史候选，CHANGES_REQUESTED，无人验通过。资源约束不变。

## 2026-12-02 当前实际停点：首章第四版已可审片
最新入口 docs/execution/chat-to-video-v1/inputs/china-us-2040/first-chapter-review/revision-04/review.html。成片chapter01-review-r4-final.mp4：124秒/3720帧/1080p、96号字幕、7组图解与48%全屏暗蒙板、已识别标记区域裁剪、声音相对r3为0.85。完整解码、真实截图及独立只读复核完成；人耳/创作验收待用户，其他五章未批量生成。不要重渲旧结果、不要再次对r4乘0.85。少数术语自然跨行非阻塞，停止重复编码。
本轮FFmpeg审片修订而非新NativeRenderer/业务Run/snapshot通过；无Chrome/TTS/新下载。media-edit实际单核/树峰值404.6MiB/正常退出无残留，默认heavy浏览器8GiB门槛不变。先看当前报告和15_RESOURCE_BUDGET_SPEC，不误恢复下方历史goal/旧资源等待/旧返修。

## 2026-12-02 当前首章第四轮（覆盖前三轮停点）
用户接受纯色图表，要求裁水印、字幕48→96、扩大色块/全画面暗蒙板、后半章增图、声音相对r3为0.85。本轮revision-04只用现有已许可原件和RubberBand音频后期，避开Chromium/TTS；不称新原生Renderer或业务Run通过。默认heavy仍需8GiB宿主空闲；无浏览器局部FFmpeg仅可走已限定media-edit轻量档（1CPU/512MiB，宿主5GiB启动/4GiB停），禁止借此启动浏览器/模型或降低heavy门槛。逐句/镜头统一20/17时序，目标124秒。实际成片完成看r4 review-result.json，无文件不能假称已交付。MAIN唯一写，独立只读复核，不继续后五章。

## 2026-12-02 最新资源硬约束与审片停点
用户报告Chromium反复异常，要求不影响其他项目。必读docs/process/15_RESOURCE_BUDGET_SPEC.md，所有新渲染/浏览器/批量媒体验证走tools/run-resource-bounded.py；宿主可用内存至少8GiB、WSL至少6GiB才启动，树RSS限2GiB/2CPU核/单任务。超限/崩溃停，不自动重试，不杀其他项目/共享声音服务。当前真实预检因Windows约4GiB可用而拒绝，禁止重开浏览器页面QA。r3已完成105.4秒/3162帧全解码成片；页面仅静态核对，原片8秒处仍有英文标记，均披露。只清了111.8MiB可再生渲染副本，原件/源工程/成片/失败保留。最新入口first-chapter-review/revision-03/review.html，待用户审片，不继续后五章。

## 2026-12-02 当前停点：真实首章v2待用户审片
首章已实际输出 chapter01-review-v2.mp4，216.967秒/6509帧/1080p/30fps，28句本人配音、21镜；全解码/字幕逐字/11截帧/Headless审片页检查完成。最新入口 docs/execution/chat-to-video-v1/inputs/china-us-2040/first-chapter-review/review.html。不得重做已完成渲染或无故重生配音；等待用户声音/画面/文案/字幕意见后局部改，再考虑后续五章。声音仅授权本地首章，不扩展发布或后续用途。SOURCE_ONLY非业务Run通过；当前正式ResearchInputs前置依赖缺口保留，V1未完成。

## 2026-12-02 当前用户目标：一次推进至真实首章审片
用户已批准继续到实际审片，并明确允许Draqiva现有本人声档mvp_main用于Narralens本地首章审片，不上传/发布。声音服务现已健康，手册为同目录Draqiva/README.md及contracts/openapi.json；旧“声音服务尚未交接”仅历史。当前NL-004/005首章准备在docs/execution/chat-to-video-v1/inputs/china-us-2040/first-chapter-review，28句实测约215秒，先做真实声音/资料/图表的SOURCE_ONLY待采用审片稿，不自动签sample/first_chapter/人验，不提前生成其他章节。
MAIN唯一准备writer，独立上下文只读复核。旧WIP/599工程验证输入/失败日志保留；本轮不改产品核心。原生片段毫秒量化要求素材留合法尾帧handle；下载必须核Content-Length与实际全解码，不能仅看SHA或容器头。首章待审输出用既有原生Assembler/Renderer画面声音，字幕从同一原生VTT经libass快速审片，非正式snapshot提交。ResearchInputs先要求完整片素材齐备的准备依赖作为后续GAP，不用未发生的业务Run/Job/gate假签本轮内容预览。

<!-- UNIFIED-NL-20261202 -->
> **唯一开发编号已整改**：以[NL顺序编号规范](docs/process/14_PROJECT_NUMBERING_SPEC.md)和`docs/process/project-plan.json`为准。V1剩余为NL-001..007，当前NL-001；旧IT/M/Wave/PROC仅历史别名，禁止据其新派工。此前“沿用17个IT作为当前编号”已由用户本次要求覆盖；需求/合同/case及封存证据编号不改。

<!-- CHAT-TO-VIDEO-20261202 -->
> **2026-12-02 当前执行口径**：以[聊天交接到视频三节点主计划](docs/execution/chat-to-video-v1/PLAN.md)及 `docs/process/project-plan.json` 的 `chat_to_video_delivery` 为准。
> V1主线：网页聊天AI使用自包含Skill总结对话 → 用户交回结构化内容 → MAIN自动制作 → 工作台审片修改再导出。沿用17个IT编号、A-EXIT和已有工程；旧底座不重做。
> 下文为原范围/原排程参考，不再据其中旧“仅文档/429未恢复/人工录音必需/固定旧工期/全部框架前置”启动任务。历史PASS/FAIL及未完范围保留，后置不等于通过。当前返修独审、新声音与真实新入口验收仍未完成。
> 本轮只修订文档；不启动窗口、服务、模型、产品编码或付费任务。

## 2026-12-01 当前goal实现释放
用户active goal授权完成最小编排/独立字幕接缝。MAIN已冻结canonical docs/execution/v1-creative-quality/parallel-20261201/ADR-CREATIVE-001-timing-and-cues.md与IMPLEMENTATION_TICKET.md，覆盖下方本轮仅预检排程。只有本票指定Claude后续Task可在精确白名单独占写源码；MAIN写canonical内容文档。原CONTENT/ENGINE准备Dispatch未送达正文即因信任未就绪failed，不视为工作中或已交付。新429仍立即停，旧WIP/历史Gate/媒体保全，最终独审与一次内容镜头人审不代签。

## 2026-12-01 Orca可见并发分工
按docs/process/13_PARALLEL_CREATIVE_DELIVERY_SPEC.md执行，内容/镜头与编排/字幕合同、实现准备并发，同文件/受测依赖闭包唯一writer。主控仍集成，Claude具体实现/自测，Codex授权直接编码继续有效；本轮仅设计预检，不发生产写入票。实际Orca回执在v1-creative-quality/parallel-20261201，内部subagent不能冒称可见窗口。旧R6/399不恢复，新429按用户规则停。

## 2026-12-01 创作skill-lib与声音边界
当前优先用现有skills/narralens入口的离线创作模式：按需读narralens-lib中的outline-composer、narrative-method-cards、visual-and-voice-intent。六位UP每位5条已下载；全文机器稿与18个navia SenseVoice复核窗口状态见canonical docs/execution/v1-creative-quality/transcription-and-skills.html及transcription-summary.json，不能冒充逐字校订/整账号风格模型/用户认可。原视频和全文仅本地研究，不默认进Git或用作成片素材。已有完成输出续跑，不重新下载/转写全批。
未来声音由同工作空间服务提供，手册未交接。现在仅短句文本与语气/停顿/读音意图，音频资产和实测时长为空，不强制人工录音，不调用旧SAPI代签新声音。此轮研究不改既有Host/唯一timeline/MCP权限，不重开旧Gate或Claude任务。

> 2026-12-01 最新声音/风格要求：当前只做文本、短句、语气意图，未来声音服务待手册；不以人工录音作当前前置。六位UP参考（每位5条）仅为用户偏好，未有语料风格结论。以docs/execution/v1-creative-quality/VOICE_AND_STYLE_RESEARCH.md和当前plan.json为准，覆盖下方旧人工录音实施说明。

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
## 最新权威状态（2026-12-12）

- NL-010 R4 技术范围已关闭：以 `docs/execution/nl-010-services-delivery/R4_SLICE_ACCEPTANCE.json` 的 `stage_closed=true`、`remaining=[]` 和技术独审 PASS 为准；`human_acceptance=false`，集中留到 NL-014。禁止旧任务或旧窗口重开封面实现。
- NL-011 R4 readiness 独审为 NOT PASS（B0/M2/m1），H5 仍 NO-GO/NOT_RUN；R5 尚未形成，本轮作者派发被 Orca 以 `selector_not_found` 拒绝且没有重试；不能以文档准备完成代替 H5 通过。
- 用户批准将 NL-012 通用长片、100+独立镜头规模与性能矩阵迁入 V2。NL 编号和顺序不变，历史缺口与未执行事实不改写；NL-005 所选六章验证片的内容和画面质量仍属于 V1。
- NL-013 Matrix R2 为 NOT PASS（B1/M5/m1）。根因复盘、MAIN 书面处置及 R3 有界规范源重建票已落盘；矩阵候选和未参与者独审仍待完成。独审 PASS 前不得编后继实施计划、启动 T-A2 或 Host 写入。
- NL-014 当前验收页仍是过期草稿，技术复核通过前不邀请用户，也不代签人工验收。集中验收保持 NL-014。
- 当前应以 `docs/process/NL012_VERSION_SCOPE_DECISION_20261212.md`、`docs/process/02_REMAINING_PLAN.md`、`docs/process/project-plan.json` 和 `docs/process/06_NEXT_GOAL.md` 的最新记录为准。下文早期执行摘要仅作历史追溯，不覆盖本段。
