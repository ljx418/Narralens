# 历史接续快照：以下状态已被NEXT.md当前事实取代

## 最新：真实片失败已保全，修复中
真实原工程project_4e27e06461904a3e852a910a4bf0c1d2的2875帧1080p预览约608秒后实际failed，原Job=job_ad832cf98e8c43e9864284bf7fe6a3c0；旧代码只存CAPABILITY_UNAVAILABLE并丢失NativeRenderer细因，不得断言已证明timeout。失败JSON和全部原始进展已另存failed-002及preview-failure-002。SOURCE_ONLY已组装工程/素材保留，尚未采用/正式出片。
旧脚本只在preview实际终态后精确终止owned PID1635034（session69407 exit143）；Host通过原launcher stop确认停止（92765 exit0、93744 exit0，generation3）。不得按下方旧LIVE段重复kill或认为仍在出片。
当前W未提交批次：personal-preview-profile按源比例生成≤960×540完整粗剪代理，原author/final1920×1080不改；PreparedPreviewService保留安全renderer_code；失败preview同步原step failed，旧终态failure启动时幂等补偿，使现有task.prepare attempt+1可达。start/close等待恢复初始化，不遗留timer。验证preview-retry-checks-001 session90481正在进行，先等确切终态，别并发改受测源。
下一次继续原工程/原素材，读真实Run/step与MCP返回，使用合法下一attempt，不重置DB、篡改Job状态或新建替代工程。脚本需先停止只轮询run的盲等：检查workflow实际preview失败；可根据当前Run的checkpoint和现有幂等回执接续，不盲重放部分导入。ordinary创作者入口实际GAP见WORKBENCH_CREATOR_GAPS.md，必须实现根工作台Intake确认/原M5 Run授权与准备入口，不把开发脚本自持UI凭据当用户产品。

## 运行状态修订
原出片脚本session74718已失败终态，原因是脚本给video填写了仅audio允许的recording_origin（Host登记拒400，无素材登记/工程采用）；失败原样保存real-film-development-001-failed-001.json。已修脚本，采用同intake/project幂等重放并核对原Job，继续原工程project_4e27e06461904a3e852a910a4bf0c1d2，不新建替代。新执行session69407正在进行，owned Host1632600/launcher93744仍在；W源码保持冻结。

## 当前运行占用：真实中文片首次制作
W已提交 e5bbd92（完整SHA看git）；原6路径PROC0逐字节匹配且未提交。新个人用途3文件18项+tsc均0，含保留commercial_use=false的真实60秒生产组装/预览/Verifier/采用/导出/完整decode；旧商业默认及restricted反例不放宽。capability公共源摘要与用途配置随后纳入personal-use-policy.ts。最终组合构建/回归仍待做。
owned Host PID1632600、runtime=/home/administrator/.local/state/narralens-v1-personal-film-001、generation3、origin127.0.0.1:55158，launcher session93744仍在；启动实际health ready。real-film-development-001.mts执行session74718，进展写real-film-development-001-progress.json。必须先复核对应进程与进展，禁止盲重跑同idempotency写或新建替代工程。运行期间源码冻结；出错先查实际HTTP/MCP返回及既有Job，不清工程/DB。
真实96秒中文片还不能宣称完成；当前是开发演练，UI自动确认不计人验。后续仍需工作台浏览器审改/再导出、干净重开、第二主题、普通Driver准备入口、最终回归/未参与者审查/中文HTML，到人验入口为止。普通缺陷持续闭环，不等Claude。

## 最新检查点：工作台导出入口
W HEAD a9d55616c4018bb30fc89ba66c6ff092d78a3072；产品代码已提交，工作树只余原6路径PROC0。workbench-delivery-checks-002四文件134项、tsc、build均0；001失败原样保留。真实ready Job验证的最终成片dl_接既有Gateway泛型二进制reader，不伪造预览receipt。工作台小型成片区支持点击加载、完整hash/ETag核验、静音预览和MP4下载；个人阶段标签、真实preview排队/渲染只读观测已接线。浏览器交互仍待验证。
real-film-development-001.mts准备真实stdio MCP+生产HTTP的隔离开发演练，不直接写DB，不把自动UI确认当人验。输入平铺副本在W/var/v1-personal/creator-inputs（4份，逐字节hash已验证，原件保留）。专用runtime=/home/administrator/.local/state/narralens-v1-personal-film-001；当前运行状态须复核真实session，不能凭日志静默就判停。首次launcher unavailable且owned child已确认非live，未派出片job；重试中。保持源码冻结直到media运行及所属子进程终态，不因缓慢重启。

## 接续最新事实（旧段落为历史记录）
产品检查点 fffd8b4（完整SHA以git为准），原6路径PROC0 WIP仍保留且未提交。MAIN Codex唯一writer，Claude不参与。本轮生产最终导出/显式个人模板SQLite迁移/真实能力登记/MCP版本扩展已提交。
production-delivery-checks-004：typecheck 0；实际生产Host 60秒1800帧诊断链1测试PASS（245秒）：自动预览→真实审片权威→采用→已提交snapshot最终渲染→完整解码/QC→受控HTTP下载→Run completed。素材为本地色块/正弦，非中文/混合素材/浏览器或人验，不称V1完成。
production-bridge-build-checks-001：类型/MCP registry与stdio/静态合同编译/生产build均0。前001/002/003以及production-contract-checks-001失败全部保留，不挑绿覆盖。
当前未提交：既有M5工作台成片区、受控Gateway读取真实最终delivery、真实预览Job状态观测、个人阶段命名；先等待当前tsc/test终态，验证占用输入时不编辑源码。下一步真实95.833秒中文混合素材整片、工作台改镜/再导出、重开、第二主题、完整回归/未参与者审查/中文HTML，停在人验入口。普通修复连续推进，无需等Claude。

## 最新接续：最终导出真实链（本轮进行中）
W HEAD仍5f07311239750b554a4a866fa9c131be0bf3415d；后续实际导出/schema/能力/下载源改动为未提交WIP，另保留原6路径PROC0，不reset/清除。Goal active，MAIN唯一writer。
已接实际render_snapshot→SnapshotRenderService→固定上游→ffprobe/全decode→原Job同事务manifest/QC/checkpoint/outbox；实际delivery.read与owner-scoped范围下载。配置缺省render_spec:null在Host按登记配置展开，不跳配置摘要核验。
真实60秒诊断生产链捕获001失败于SQLite旧template CHECK；已补显式个人模板前向迁移，保留冻结DDL、旧template/Run/receipt，独立backup与回滚/重开检查11项PASS。捕获002走完实际预览/采用/最终编码/解码/下载，但最后Run.state为running而非completed，原样保留。根因采用事务没推进personal adoption gate；已在原source commit同事务按真实consumed approval/accepted review记录技术采用，legacy gate历史不改写，81项快速回归PASS。
当前production-delivery-checks-003正在跑，先按其确切进程/commands.json等到终态，不并发改源/不因静默重启。当前tsc已0。最终通过仍仅60秒320×180本地诊断色块/正弦，不是中文混合素材或人验。
之后补真实workflow阶段可见与工作台交付入口（delivery.read早已在UI allowlist）；把dl_受控成片按原owner Job验证后接既有generic UI媒体read/同一Gateway二进制alias，不能伪造PreparedPreviewReceipt去包装最终MP4。扩充client静态Delivery校验、个人阶段标签与小型成片区，保留原编辑区。然后95.833秒真实素材/Comfy/中文旁白整片、工作台改单镜/重导出、重开、第二主题、最终审查与中文HTML。
进一步仍需核对Driver入口：当前Skill仅MCP、下载/旁白/Comfy的项目固定准备函数尚未成为完整易用入口；不能把测试脚本的本地调用当“任意用户想法已自动全链”。在最终验收前提供明确、可验证的个人准备入口并保持原审批/唯一Coordinator，不绕过UI权威。

最新产品HEAD：5f07311239750b554a4a866fa9c131be0bf3415d。个人模板/持久预览a58c3f6随后补字幕/许可附件读取事实；当前W仅余原6路径PROC0 WIP。新代码显式路径已本地提交，未push/合main，不称V1完成。
附件改动类型检查0；export-supplement-checks-001两文件14项PASS，包括真实采用后的snapshot附件/来源与原快照反例。旧build PASS对应a58c3f6；此后为后端读取投影+测试改动，未把旧构建说成最新全量门。最终构建/全量/独立审查尚待个人V1组合链完成。
接续执行FINAL_RENDER_NEXT.md，不等待Claude、不恢复079、不重复要求人工批准普通实现。

## 当前接续入口：个人固定模板与持久预览（2026-11-30后续增量）
MAIN Codex仍为唯一writer，Goal active，不等Claude。个人模板/持久预览检查点a58c3f6a428baba106eccf79fc69c01aecfd379f，真实HEAD/dirty以Git为准；下文上一批进展保留历史。
新 personal-short-film@1 不改旧local-short-film，内容定义→完整粗剪→交付；保留实际审片采用与技术QC，禁止自动批准旧首章/章节/封面门。详见ADR-personal-fixed-workflow.md。
已实现：预览purpose独立proof、同库不可变五产品receipt、实际当前Run/package媒体绑定、原Job上的持久预览worker及Host装配。真实诊断渲染→审片→采用原路径通过；新worker自动取原队列、真实渲染、发布、重建后读回通过。诊断仅90帧，不冒充60–180秒生产整片、浏览器、人工或正式交付。
当前验证捕获：profile-checks-001为6文件153项+类型检查PASS；preview-worker-checks-001为类型/8文件161项定向/构建PASS，原日志/摘要已落盘；仅对应a58c3f6检查点，不覆盖此后的导出接线。
当前导出接线：已发现rights.json原本就在真实assembler输出中；SnapshotRead未赋rights补充角色，字幕也缺派生文档来源事实。正在核对原producer metadata并补同一快照读投影，绝不清除第三方资产未知许可、不关闭预检。
下一步：保留6路径PROC0 WIP→接现有SnapshotRenderService到原持久Job与delivery.read，并按实际执行器注册能力→实际2875帧混合素材→浏览器审改再导出/重开/第二主题→最终独立复核/中文HTML→人工入口。没有新人工决策/外部阻塞不等待审批；不进V2/V3。

# NEXT：Codex直接实施个人V1（2026-11-30）
用户已批准方案A、Codex实施至V1。Goal保持active，不等Claude，不继续079，不使用原6路径未接受PROC0工具，不进V2/V3，不代签人验。

## 现场
B=/mnt/c/workspace/videoworkline/Narralens（权威文档）
W=/mnt/c/workspace/videoworkline/Narralens-agents/main-integration，branch=agent-driven/main-a-integration。
真实HEAD以git为准。MAIN Codex唯一writer。6路径原PROC0 WIP再次逐字节匹配429保全；不reset/stash/clean/add-all，不提交它们。当前进展见progress.json、当前角色见B/docs/process/03_TEAM_AND_OWNERSHIP.md。

## 已实际完成的增量
- B/W AGENTS、团队与流程规范已允许MAIN直接实现、自验证；领域Codex按需，阶段末未参与者独立审查；Claude保持停止。
- personal-outline-plan：大纲/确认摘要/逐段实测音频→原Script/Storyboard，不持久第二timeline。
- personal-narration/local-narration/SAPI：真实10段中文旁白2875帧/95.833秒，无播放、无云付费，未人听审。
- personal-visual：保原件、流式摘要、精确帧数1080p30代理、真实解码验证；短视频拒绝循环。
- personal-download：显式来源、限定provider、流式接收和候选收据；下载不授予许可，不替代既有资产注册。尚未实际调用该新函数下载，真实NASA下载来自此前命令，勿混淆。
- Comfy图和H3视频真实完成。视频20c0fd74-d654-4589-a6bb-734931e5f262，124帧24fps，sha44bac19e...；2秒帧已Agent检查，未入片/未人验。NASA SVS30771实拍4K已下载，credit NASA Johnson；旧2649是数据集可视化不能冒充实拍。三份1080p30代理已产生，文件/摘要在progress.json。
- 第一次启动整合Comfy触发无关ReActor自动下载，owned PID10656已停；保留incident、原日志、原脚本。旧start-owned-comfy.ps1已加throw禁用。只用start-owned-comfy-core.ps1（--disable-all-custom-nodes），其owned PID40400真实完成视频后空队列停止。不可再启动旧整合脚本，不擅自下载模型。
- CreatedDraftTaskProcessor在原Job结算事务内登记PreparedSource；结算失败则回滚mapping/checkpoint，不是工程commit或批准。
- CreatedNativeObservation接入真实NativeSourceReader+已批准Expected build+NativeObservationService；native-open登记workspace ref且同scope复用，Context与工作台读真正NativeAck。created-workbench合同可选native_ack；loaded必须同project/revision/snapshot/digest且有ack。没有观测仍unknown。
- CreatedSourceApplication装配既有facts/impact/adoption/recovery、prepared-review authority和change.prepare/apply，只有配置真实本地资产的Host启用。使用真实NativeObservation选择版本；构造依赖环只延迟转派到真实权限实例，无默认批准。专属恢复在通用恢复前；旧controlledRecoveryFamily保留未决created事务。
- 真实自有Host已通过正式HTTP创建开发用零帧工程，非95秒成片：
  runtime=/home/administrator/.local/state/narralens-v1-personal-001
  project_4dbd8dfdc69a4bfbb02c193f6758968a；first-project-001.json。
  其中UI操作是明确标记的隔离自动化开发测试，不是人类内容批准。Host1481051已由launcher确认停止，DB/项目/snapshot保留。

## 验证范围
- 旧native-draft+outline21；新media/outline/download11；Comfy协议7。
- 原draft processor7+新mapping2=9；旧真实发布/恢复选跑2 PASS、32 SKIPPED，不是34全绿。
- 原生入口/工作台HTTP3文件12 PASS，没有真实浏览器loaded正向证据。
- 新source application真实生产HTTP拒绝缺失source/impact，配download共4 PASS；不是成功采用E2E。
- 最新typecheck与生产build均exit0，原命令/日志product-integration-*-001；其他raw logs见native-composition-regression-001、mapping-adoption-regression-001。
- 原测试生成的诊断工件已收纳到B当前目录draft-processor-actual-001，未混入成片。
- 当前增量全量门/独立审查/完整出片/人验均未完成。原失败、历史Gate、6路径WIP全部保留。

## 接下来连续实施
1. 接真实producer能力清单。CreatedRunFacts目前没有登记4个capability，FixedWorkflowService诚实拒绝开run；不能硬填available或假manifest。
2. 生产审查包/媒体：复用PreparedPreviewService、PreparedReviewMediaReaderImpl、FixedWorkflowService.publishReviewPackage、PreparedSourceStore.bindPackage，将真实候选/impact/媒体回执原子关联。当前review media仍无binding producer。
3. 持久snapshot render/QC/delivery执行者：复用SnapshotRenderService或CommittedRenderPhases物理实现，补原Job lease/fence、原库ready/outbox；不新建第二Job或DB。所有正式导出绑已提交snapshot。
4. 注册真实素材→制作候选→工作台审查→受控采用→60–180秒原生工程/真实MP4；改单镜/旁白再导出、保存重开、第二主题。
5. 原生document/hydration/selection用真正headless浏览器实证；HTTP通过不能当loaded已证。若遇cache witness/serving实际依赖，就在真实调用点修，不补整套无关R7。
6. 阶段末全量/真实媒体/构建、未参与者集中独立审查、中文HTML与服务入口，停V1_READY_FOR_HUMAN_REVIEW；用户通过才V1_PERSONAL_WORKFLOW_READY。

关键源码W/src/host/agent-driven/{creation-application,created-source-application,created-native-observation,created-draft-processor}.ts，creative/personal-outline-plan.ts、media/*、tools/personal-comfy.py。后续具体接线约束见source-adoption-integration.md。测试/构建读源码期间先等结束再改输入。仅真实外部阻塞、必要人工决定/新费用外传授权或最终人验才停。

本批产品检查点：a9798b86fea5af2982fef33bddaa3e9b7147f979。29个显式产品/流程路径已提交，6路径PROC0原WIP仍留工作树。未push、未合main、未声明V1通过。
