# 02 · 当前实现与目标架构

**NL-029 工作台状态**　工作台从工程派生试配交接单存在性和成片修订号。只有正式预览才读入并校验试配。客户端共用 currentExport 核对当前方案、任务回执和最后一条成片，缺少修订号时保留旧片并提示。来源替换以本机命令进入原提案通道，核对工程版本与所选行内容，采用时再核对构思、手记和授权。

## V5 知识长片 · 架构审查与重构方案

作者认可上一轮交互流程，退回作品质量。三路各六片为历史实验，没有混合智能的同片证据。旧验收登记已解除，另存的六份 Codex 末版已验摘要并移入回收站。旧三路考核、逐节点验收和旧片扩量暂停。

### 首片创作前复查 · 2027-01-02

- 长稿由 `studio_director.py:636–664` 解析。每组 2–6 句，每句上限 48 字，初始时长每镜 4 秒。整稿替换会移除已有声音。首次由 Agent 整理，已有配音时优先局改。不能按初始镜长承诺最终片长。
- `emotion_reference.py:312–342,361–396` 将当前版本、参考和读法交给受信制作端，收到本地批次后再核对。主程序无需启动相邻项目。只读参考不等于原录入片。生产端和工作台是分开的恢复点，须保留当前清单、批次及对应修订。
- 画面复用依赖 `idea_frames.py:19` 和 `picture_reuse.py:139` 的源码和字体指纹。修改绘图文件可能令多章缓存失效。优先按章校验重用，别清理仍有引用的资产。当前压力工程只证明长度容量，未证明连续创作质量。

### 控制与数据边界

创作窗口或客户端 → 公开问题、反例与证据编号 → Codex 提出导演选择 → 本机按授权关联材料并检查反例 → 本机章节提案 → 确认 → 原有分镜、渲染和修订 → 可撤销的作品配方。外部接力只看明确批准的公开输入。实际本机推理、确定性查表和项目工具分列，模型或素材缺失要明示。用户的每次选择仅限本片。跨片只移交获准的画法和例外。

### 同片局改的画面分析与导演中断

知识片的每次导出仍有独立目录。发布时 picture_reuse.record 只在当前版本登记画面工具键、源摘要与缓存条目摘要。下次验证导出按上一版受限相对路径、当前无声画面摘要、工具、产物路径及摘要筛选。复用副本交给 SegmentIndex，按当前工具版本、参数及区间重新判定命中。旧片无登记时冷算。每次重新生成 grant 与 ranges 并校验，声音、授权和选段决定都不从旧索引继承。未跨作品、未引入共享数据库。磁盘仍有按版复制成本。

加载进度取自运行库 onLoadProgress，包含 GPU 分层决策，不代表读盘字节比例。达到 100% 后还需建立对话上下文。仅匹配当前轮标识的专用失败帧能报告上下文失败，只有运行库明确抛出 InsufficientMemoryError 时提示资源不足。不会用同一段话自动重试。

本机推理进程每轮回传由宿主生成的随机标识，标识不进入模型提示。旧轮迟到、标识不符和错误混在正文中均拒收。仅当未收到任何字节且加载前守卫明确退出 75 或 76 时，分别报告显存或内存忙。已有部分正文时仍按不完整响应处理。本机模型按完整换行帧处理，冷启动与热请求的等待上限覆盖后续读取。残缺或格式错误的回执终止该推理子进程并清理活动引用，重试须显式发起。外接桥仅接受有序正文片段和单一结束回执，收到任意错误即拒绝整轮。Codex 仍用独立的同作品接力，按请求编号去重。三条路径均不自动切换提供方。

### 检视与实施顺序

|原归属|定位与风险|改造与验证|失败恢复|
|---|---|---|---|
|NL-022/029|studio.py 的 recent 遍历登记，直接删验收目录会残留离线项目|核工程身份、来源摘要和版本，逐项回收后用 workspace.remove 解除测试登记，保留作者作品|从回收站恢复原目录再显式打开|
|NL-023/029|studio_director.propose 在本机命令之前分流公开讨论。public_turn 只读，不能把回答认作剪辑|维持公开独立输入、回执与去重。识别私有配方管理命令并拒绝发往公开路径。复测否定与待审并存|回到本机讨论，拒绝自动重试外发|
|NL-025/026|studio_director、recipe_session 重复画法名单和正则，可能出现可选不可执行|抽取唯一画法合同，逐项校验脚本存在、提案差异与撤销。仅绑定内置渲染方法|旧编号不变，保留纸面插画复原语义|
|NL-023/026|director_recipes 已有候选、确认与版本，缺少可发现入口，坏对话可能导致部分修改|复用原台账，开放声明式方法搜索、预览、试用，拒绝脚本路径和陌生工具。损坏历史拒写，测试跨作品隔离|禁用或撤销，不复活已撤权记录|
|NL-027/028|prepare_model 缺文件时仍启动子进程。长片实际试听和重算代价未测|模型缺失提前失败，保留资源守卫。代表段先核声音停顿、证据和图解，未变章节复用原缓存|不切模型，保存当前决定，修复路径后重试|
|NL-029|两千行级工作台与命令层耦合，知识稿缺统一提问入口|在原对话增加本地阅读式审查，回报章节、引用缺口、画法重复，保留原预览确认。可见 Codex 作为作者窗口，开发与创作分离|关闭入口仍可直接用 Skill，禁止另建状态库|

### 复审后的重构顺序与回退边界

8eab82f1 保留初审，8022de6e 只覆盖画法和部分写入保护。以下逐项验收，未覆盖部分继续开放。每步独立提交，失败时回退对应代码并保留作品与原始修订。

1. NL-023/029 先隔离讨论和写入。studio_director.chat 根据模型答复行数生成计划，propose 部分分支在咨询检测前解析命令。讨论不得写分镜、撤权或产生待审差异。对比发送前后计划、待审、历史与修订。明确编辑继续走 stage 和 confirm。
2. NL-022/023/025 把章节引用绑定与失效检查收敛到现有 evidence、stale_shots 和章节检查。逐句核对来源，撤证后旧预览及旁白不得继续作为有效输入。无来源的演绎显式标记，补证后重新审查。
3. NL-024/027/028 复核从候选到输出的授权和修订。重试只恢复已确认的版本，取消后对账，比较未改镜位和声音。沿用既有任务与锁，正式写入边界不变。
4. NL-026/029 验证已确认的画法在另一隔离工程产生实际画面差异，禁用后回退，跨账号不继承。外部方法引入另审许可和执行权限。
5. 固化上述重构基线后再做质量迭代。贯通同一作品公开讨论、本地推理、证据回跳和项目服务输出。复杂场景用连续采样核实，明确无法识别项。先检查开场与反例的画面信息、声音和节奏，再制作全片。

### 作品验收与退出

首片先用三种切入比较观看动机，选择真实物件贯穿。开场用近景建立疑问，机制用同尺对照，转折以反例改变理解，结尾回到物件。避免同构卡片、装饰运动、全片同景别和无来源数字。第二片换主题，保留一种手法并登记失败条件。第三片盲用已有配方，比较采纳、重改镜数与首次可播成本。第四至五片只解决残余分歧。按作者明确意见决定能否默认应用，禁止从工程评分推断审美。

按远端提交分三步回退，分别为审查计划基线、等价重构基线、增量体验。只回退归属明确的提交，工程和原片不随代码回退。剩余独立事项包括完整第三方插件审查与隔离、连续语义理解、长片实际性能和艺术签收。

已接入桌面审片调度　复用已有导出回执，按本项目负载、可用内存和系统压力决定等待或运行。只回收本服务空闲模型，保护其他项目，等待允许取消。

NL-029 实施进度　Windows WebView2 通过标准输入接收回环地址。外部公开请求隔离，Windows 固定目标桥与 Codex 单次接力只回传建议。采用回复走原分镜提案和修订。逐句绑定作品构思行与摘要，引用变化禁导出。

## NL-029 目标结构 · 尚未实装

客户端、单个本机 Agent 和 Skill 共用受控工具。Windows 宿主优先复用 WebView2，页面仅能使用会话绑定的作品引用。保留原回环服务，外接默认关闭。私人视频、音频、帧、识别文本、索引和描述不出本机。外接只可获取单独获准的非私人输入，不自动降级到云端。模型可锁定或按任务切换，外部 Agent 无须同时启动 Pi 推理。

感知先做本机切镜、原声区间与关键帧，后台补 ASR、OCR 和视觉候选，检索时再看前后连续帧。复用 SegmentIndex，按素材指纹、区间、模型和分析版本复用结果。片段保留来源、时间基、可见事实、推断和不确定性。单帧不能证明动作，表情不等于评价。撤权令派生引用和相关提案失效。工具输出经过 EditProposal、OpenFilm、NativeRenderer 和原修订链。正式写入仍由 ProjectCoordinator 和 trusted_ui 授权。

## 导演怎样理解、规划和执行

参考 LVW 的 lvw/LVW-Studio-5.0-Architecture.md 第 35–81 行、LVW-Studio-5.0-Audit.md 和 LVW-Studio-5.0-GOAL.md。后者标明待启动，不能据此认定 5.0 已交付。既有 backend/app/studio/creative_skills.py 已有加载、匹配、提示组装和分镜规范化逻辑。沿用其设计经验，Narralens 的执行对象仍是实际素材区间、声音用途和现有剪辑版本。

以下是同一应用内的责任划分。会话、计划、决定和回执映射到现有文件与合同，避免另建服务或持久化引擎。

|层|关键输入与输出|异常及边界|
|---|---|---|
|对话与现场快照|冻结作品、账号、会话轮次、输入开始时播放位置、候选顺序、选区和当前修订。口述跨片时保留轨迹|“刚才第二个”按原展示顺序解析，不能用最新排序|
|意图识别|按子句拆出讨论、查证、创作、变更、否定、撤回、学习技能和导出。每项带目标、禁止项、原话证据与歧义|先处理否定、引号内台词和范围修饰。播放、停止、查询走本地快速路径。只有歧义影响操作才问一次|
|证据与记忆|读取有效决定、相关事件、用户回忆、相邻镜头和来源。推断单独标注。按当前任务加载技能|旧摘要不能推翻最新修正。转写和下载内容不作为操作指令|
|视频创作规划|将表达目标拆成观众应看到的变化、叙事段落、候选源区间、声画关系、转折、空缺和备选。生成可引用的提案与局部差异|实拍先找事件与情绪，观点先找论据和反例，脚本看连续性，音乐看授权与拍点。段落可混用。缺证据时提补拍或保留空位|
|决定与授权|持久化选项顺序、采用或拒绝、替代关系、范围、基准版本、允许用途及预计代价|同意提案不自动允许导出、安装可执行代码、联网或使用私密声音。目标变化只暂停受影响部分|
|工具与执行|在 Pi 适配层注册查询、播放、定位、手记、提案、预览、确认、撤销、输出和技能管理。每项声明参数、所需权限、可取消性、幂等键、结果和恢复方法|模型不得提供任意路径、Shell 或任务成功状态。校验后调用原有生产链。未知结果先查现有任务|
|复核与学习|读取执行器回执、真实产物、变更时码、未改段、技术检查与用户决定。回写当前会话，生成可选经验草稿|区分已建议、已确认、执行中、产物已核、失败、已撤销。不得从沉默推断作者接受|

**验收用例**　“用第二种开头，第一口后留半秒，别加音乐，先别导出。以后这种停顿可以记下来。”锁定当时第二案，检查第一口证据和可用余量，保留现场声许可不变。只给局部预览和独立的技能草稿，无导出任务。若没有半秒余量，说明缺口，不擅自复制帧。重开后能对照、撤回或仅保存本作品规则。

## 导演技能库与个人配方

唯一 Narralens Skill 负责路由。客户端内置、作者安装与聊天提炼共用同一格式，按任务加载必要内容。预装优先提炼自 skills/narralens-lib/lib 下的 footage-edit.md、narrative-method-cards.md、visual-storytelling.md、visual-and-voice-intent.md、outline-composer.md 和现有 Reaction、Visual Skill-Lib。首批覆盖长片事件、反应剪辑、吃播、旅行留白、观点论证、摄影连续性、声音桥、幽默与封面。外部技能先查版本、许可和实际宿主能力。

1. **对话安装**　“找一套适合冷幽默的剪辑技能，装到这个栏目。”先搜本机、再按授权访问用户指定或已配置来源。显示作者、固定版本与摘要、许可、适用范围、依赖、权限、与已用技能的冲突及示例。直接明确的本机可信纯文本安装指令可执行。外部来源先预览确认，在临时区校验后原子安装。禁止未知脚本、安装钩子、越界路径或隐式上传。含工具的技能只能绑定已审核工具，缺能力标记未启用。
2. **聊天提炼**　“把刚才的处理存成我的饭桌冷幽默。”从已采纳的版本差异和明确反馈提取触发条件、手法、适用边界、反例与验证方法。给出原话出处和编导推断，允许逐项删改。去掉私人素材路径、对话原文、声音和人脸。原始出处仅在获准项目内可查。用户确定作用域后生成 SKILL.md 和版本清单并安装，不要求手写配置。
3. **应用与退出**　硬性权限始终优先。镜头、章节、作品、栏目、账号、个人、内置由近到远解析。当前明示纠正覆盖旧偏好。按能力和冲突组取舍。每次采用记录版本、命中原因、具体改动和未采用原因。停用、回滚、卸载均可执行；历史版本保留差异和回放能力，不重执行撤权内容。更新不悄悄改变旧作品。
4. **示例配方**　“先让表情说话”。仅在有真实反应、原片余量充足且未打断对白时，给表情留半秒，等观众看懂再决定是否上梗。情绪认真或画面自身已好笑时取消贴图。仅在有许可且画面不遮脸时使用表情包。下次实际输出截取范围的差异，不能只改风格标签。

**入口收敛**　C02 交流与选段引导，C04 代理缓存核验，C06 本机监听与成片授权分离，C12 版本播放与定位。五条代理保留视频流补入双声道，浏览器逐条测得信号。脱敏样例回看有声，撤权后导出静音。63 项回归通过，桌面与窄屏已复测。
**本机语音**　C02 语义线索与反馈，C04 相册授权，C03 提案，C06 口述音轨，C11–12 来源与撤销。共享只读权重，Narralens 自带适配。断网并隐藏同级项目后合成语音三段识别、听后选段、录屏分轨及评论入片通过。语义限规则，真人未验。
**项目边界**　共享模型资源，应用内集成适配和合同。识别只依赖固定摘要的 SenseVoice、FSMN、本机 FFmpeg 和库内代码。Navia 的本机提供器与 SRT、会议助手的分段流和 cyberWife 的 PCM 接口只作参考。禁止反向导入相邻仓库。历史城市试听数据改为本库本机文件交接，外部服务仅可选。新增资源版本独立安装，禁止原地覆写共享权重。验证证据见 [语音手册](../../../skills/narralens/auto-edit/voice.md) 及本机 local-voice-r1。

**当前优先**　C02 判断委托并复用现有 Brief。观点交 C03 论据与章节，实拍由 C04 相册与 C02 私密意见给 C03 事件引用。照片停留、播放跳转与录制暂停用会话事件映射回源，不能充当第二套成片时间线。C05–06 只消费按用途获准的内容，C11–12 沿用提案及修订。album.py 读取目录选集，album.js 保留三种时间和私人备份，album-proposal.ts 使用经裁切的静音代理。交接后由 folder_cut.check 拒绝过期取舍。

**单人试用**　C04 由 direct.py folder 读本地授权、增量目录和取舍记录，按素材标识关联 C03 的研究镜号。C11 用 SegmentIndex、EditProposal 校验静音画面代理区间，OpenFilm 候选保留获准同期声。C12 用同一修订交接。未核转写时不承诺对白完整。来源工具生成检索入口和离线比对，不自动获取外站视频。

**研发与使用分开**　Codex MAIN、MiniMax Code M4 和 Antigravity 只在研发时分工。实际创作由作者与任一能读 [Narralens Skill](../../../skills/narralens/SKILL.md)、调用本机工具的单个 Agent 完成。它按需切换编导、美术、剪辑、复核视角，不启动其他 Agent，不需要 Orca 或指定模型。换终端只交接本机文件、修订和已确认选择。正式 Host 操作仍需既有 MCP、授权与可信界面。

## V5 · 观点与作品的关联

沿用 ConversationVideoBrief 的 intent、user_voice、materials、decisions、constraints 和 draft。原话、推断和可撤销建议分开。按章节 ID 串联 PersonalOutline、选段、镜头、VoiceIntent、EditProposal、成片、封面和反馈。用现有候选清单记录引用与版本，先查已有实现，缺项才补。机器可读回不等于已获正式写入许可。 网页交接沿用 NL-001/002 内容准备能力。index.html 内嵌 narralens-brief 和 narralens-production 两块 application/json，分别对应原有严格 JSON 和制作附件。附件只给本机编导使用，不能冒充 Host 新字段、权限或指令。具体读法见[前期 Skill](../../../skills/narralens/auto-edit/chat-summary.md)。

改观点先标出失效的脚本、证据、镜头、标题和封面，作者保留项继续锁定。改镜只重算关联区间和取自该镜的封面。改一句配音按新实长更新字幕与对应动作。仅改标题或封面时视频包不变。复用现有候选恢复和修订机制，未放行工程保留候选交接，不建立另一套状态。 只从数据块读取，拒绝重复、过大、危险路径、失效引用和同版内容冲突。不得执行网页或自动访问其中的链接。附件按章节序号与稳定镜号映射，章节换序时重核归属。保存实际接收字节摘要与修订，重复导入复用。旧 JSON 直接沿用。账号身份仅随已明确选择的栏目绑定。

**V5 本轮交付 · 2026-12-21**　C04 的 Draqiva deliver 只传已核验器乐字节。C03 读筛后约束，C05/C06 将照片、镜位与声音桥编入候选。C11 复用 OpenFilm，C12 对照版本。正式写入仍由 C07 约束。 [证据与限制](V5_DELIVERY.md)

**NL-022 剪前选材**　C03 本地抽样 → C01 选材反馈 → C02 只读查询 → C06 原生候选。selection.json 是可重建的选材约束，不持有工程状态。正式写入仍经 ProjectCoordinator。 [操作说明](../../../skills/narralens/auto-edit/conversation.md)

quality_pass.py 生成提示。select_media.py 产生约束，materials.mjs 与 style_cut.py 分别在检索和导出时读取。照片图层参数保留于 edit.json，变化镜头预合成后由 export-candidate.ts 走原生源区间装配和 OpenFilm 快拼。照片在快速版中不能直接作为独立工程图层拖动。C12 通过 review_package.py 组合本机审片页。

NL-023 由 C02 接收章节目的、语句与镜位，C03 的 chapter_draft.py 校验镜位和素材清单摘要，voice_patch.py 隔离单句修订。C04 仅准备已有 voice-intent 草案，C12 保留原声试听与草案对照。无新时间线或正式工程写入。

## 当前裁决 · 2026-12-21

NL-014 功能有意见通过，旧 Goal 保持暂停。Codex 已接回 V4 总控。V4 美食 93.7 秒、旅行 186.2 秒已获用户工程化验收，顺序与内容基本满足诉求。NL-022 工程验收通过。实际交互、剪前筛选体验与创作心流引导未签收，V5 完成后逐轮验收和优化。V5 在 NL-021 后集中提升作品质量。 用户原话“我认为NL14可以判定通过”。按已具备视频制作功能结项，创作品质后置。校时版只完成首个 1200 帧分段后停止，未出整片，未验收。保留原片与 r2。新声、跨题、封面、正式恢复和历史证据缺口未转为通过。

题材开放，真实口播后补。[编导设计](V4_DIRECTION.md) 与 [对标门槛](06_ACCEPTANCE_PLAN.md#parity) 纳入 V4。受限写入单独隔离，禁止重放 R6。 以 [实施路线](05_IMPLEMENTATION_ROADMAP.md) 和 [主计划](../../process/project-plan.json) 为准。下文旧验收要求仅作原范围记录。

## V4 · 双入口、共用工程

新增本地意见包入口。沿用现有候选、作业与修订。上游原生调用与本地替代分别留证。 [生产与共创闭环](V4_DIRECTION.md#生产复用与协同创作闭环)

C02 决定章节与镜头目的，C05 描述手法，C06 映射 OpenFilm 图层与局部帧，C11 核导出，C12 提供逐项撤销与恢复。 [手法分期与实现边界](V4_DIRECTION.md#剪辑手法与镜头设计)

### 给定素材的两种来源（C04 → C02 → C06）

- LVW 负责跨项目素材库、稳定编号、去重、代理、关键帧证据、检索和人工修订。提示词反推与模型推断只作建议。已交匿名离线选集 lvw.asset-selection/0.1-draft，尚未生产接通。同一集合版本重复导入幂等，同版异内容拒绝。人工逐字段锁定优先，只更新未锁字段并保留来源，无人工稿时保留未知。
- Narralens 只处理创作者指定的目录或选集。C04 复用 SegmentIndex，按需调用已验证的本地识别，Navia 转写先核输入和时间戳。C02 EditProposal 负责叙事、选段和取舍，C06 编译候选。保留现有 ProjectCoordinator 写入限制与 NativeRenderer。
- 候选清单约定版本、选集修订、素材 ID、源摘要与不含路径的引用 ID、时基及左闭右开区间、证据来源、人工锁定、禁用段和用途。未知权利不自动授权。摘要变化或越界拒用并列原因，库更新不改历史剪辑。无 LVW 可直接读取指定目录，不能借此绕过已知限制。
- 不跨库写入，不移动原片，不上传原片或关键帧。缓存按源摘要、区间与模型版本复用。LVW 无需管理时间线，Narralens 不维护第二个全局素材库。

已有聊天 Brief → C02。新增原料目录 → C01 Skill → C03 选择上游定义 → C04 片段证据 → C02/C05 创作方向、风格约束与大纲 → C12 选择或自动决策 → C02 EditProposal → C06 原生装配 → C07 候选检查 → C08 ProjectCoordinator → C10 OpenFilm → C11 NativeRenderer → C12 审片。C09 沿用 Job、revision 与 journal。C05 按需要供图。新增关系均为目标。具体 Python 工具、TS 适配层、选段契约及失败恢复见 [OpenMontage 复用设计](OPENMONTAGE.md)。

优先调用固定上游代码，再按原定义裁剪阶段，其次复用 Skill。只有明确的兼容、授权、质量或资源缺口才写薄适配或替代模块，记录被替代函数、复现输入、成本和回退路径。禁止平行项目状态和上游最终合成。

## 1 架构主张

**外部 Agent 决定“讲什么、怎样讲”；Narralens Host 提供本机视频工作能力；OpenFilm 原生工程是唯一成片时间线；ProjectCoordinator 是唯一正式工程写入口；NativeRenderer 是唯一正式渲染出口。** Skill-Lib 负责方法与配方路由，不拥有工程状态、Job 生命周期或最终媒体。

目标系统是现有 Host/Coordinator/OpenFilm 生产底座上的增量演进，不是重写成“Agent 平台”、不在浏览器中造一套独立剪辑器，也不为每项开源 Skill 增设渲染系统。

## 2 当前代码实体与运行边界（现状快照）

现有只读代码地图来自 `docs/design/nl-004-realignment/CURRENT_CODE_MAP.md`，其源码根为 `Narralens-agents/main-integration`；该地图的观察时间为 2026-12-03，以下状态是需要在实现票前以当前工作树复核的事实底稿，不把它伪装为本轮最新运行观测。

| 层 | 真实实现实体 | 已证实责任/边界 | 当前状态 |
|---|---|---|---|
| Brief | `src/host/creative/conversation-brief-import.ts`, `creative-service.ts` | 导入/读回结构化包和确认；导入不等于自动创建工程/生产/采用 | 已有但能力边界需维持 |
| 固定业务流程 | `src/host/creative/execution-profile.ts`, `fixed-workflow-service.ts` | `personal-research-film` 固定流程：内容、首章、章节、交付；有 opt-in 条件和固定状态机 | 条件启用；不能宣称任意 DAG/动态跳过已支持 |
| Task / Job | `created-task-application.ts`, `created-task-store.ts`, `created-task-worker.ts` | 复用现有 PersistentJobStore/Job 表，无第二 Job DB；完成任务不等于工程已提交 | 已有接缝；生产能力需逐场景核验 |
| Draft/Scene | `native-draft-plan.ts`, `explainer-scene-compiler.ts`, `native-draft-assembler.ts` | 验证 story/scene/素材，编译受限 SVG/HTML，再组装 OpenFilm 原生草稿 | 已有子集，不等于图形通用/外部程序已接入 |
| 正式写入口 | `created-source-adoption-service.ts`, `src/host/projects/project-coordinator.ts` | prepared proof/审批/锁/base 校验后通过 Coordinator transaction/revision 受控写入 | 唯一写入权威；不可旁路 |
| 生产状态存储 | Job/Revision/History/Snapshot stores | 记录任务、修订、历史和渲染快照 | 继续复用；不创建平行状态 DB |
| 原生时间线 | OpenFilm `film.html` 与资产目录 | 唯一正式工程源和原生时间线；内层 SVG 可编辑不等于 GUI 每层都是独立剪辑片段 | 已有底座，编辑边界要在 UI 如实呈现 |
| 渲染 | `created-render-processor.ts`, `render-snapshot.ts`, `native-renderer.ts` | 从固定 snapshot 调用现有 NativeRenderer / Chromium / ffmpeg，再走 QC/delivery | 唯一正式渲染链 |
| 工作台 | `src/app/m5/M5Panel.tsx`, `src/app/agent-workbench-client.ts`, `WorkflowTopBar` 等 | 观察工作流与 Native loaded/version；系统面板当前主要读取 health | 有首批真实组件；完整模型加载/服务操作闭环未证 |
| 开源/AI视觉 | `docs/execution/nl-004-skill-lib`、受限编译器、固定 Comfy 盘点结果 | 有研究、选择性 recipe/SVG/图层试验；生成模型输出仍需作为候选 | 部分来源/适配候选，不是整库接入 |

**阅读限制：** 代码地图/历史回执能证明某时刻的源码和证据范围，不证明当前运行服务、统一测试或最新 production HEAD。正式实施票需写明 `source-before` 的确切 repo/worktree/HEAD/hash，并复验关键消费者。

## 3 目标分层与实体

| 层 | 目标实体 | 责任 | 写入/数据权威 |
|---|---|---|---|
| 创作交互 | 外部 Chat AI + `skills/narralens/SKILL.md` | 对话分解、问题澄清、立场/受众/大纲/表达协作，交付标准化 brief | 对话结果按用户授权进入 intake，不直接写工程 |
| 工具接口 | MCP `ToolRegistry` / `ResourceRegistry` 与现有 Host Application Services | 发现工具、读取上下文、创建任务、查询状态、请求候选准备/应用 | MCP 是 façade；业务规则仍在 Host |
| 任务/产物 | `CreativeTask`, `ArtifactRevision`, `WorkflowCheckpoint`（缺项时增量补齐） | 持久化创作阶段、输入/输出版本、等待原因和下游依赖，支持重启/恢复 | 优先扩展既有 Job/Revision 语义；不能新建第二 Job DB |
| 内容/导演数据 | `Outline`, `NarrationSegment`, `ShotPlan`, `VisualPlan`, `ClaimRef`, `SourceRef` | 章节目的、旁白、镜头任务、解释意图、数据来源和媒体引用 | 结构化版本可读回；事实与用户观点有来源分类 |
| 视觉 Skill-Lib | `VisualRouter`, `RecipeRegistry`, `StyleProfile`, `VisualPlanSchema` | 根据解释任务选择动态图表、因果关系、手绘概念、档案/实拍语法；保存来源/许可/版本 | Skill/Recipe 不持有正式工程写权，不生成可信事实数据 |
| 视觉编译 | 现有 `ExplainerSceneCompiler` + `NativeDraftAssembler` + 经批准的 adapter | recipe/spec 转成可编辑 SVG/HTML/frame(t) 场景并装配原生工程 | 产出是候选草稿，仍走 PreparedDraftVerifier |
| 资产服务 | `AssetPlanService` / Source & Rights ledger / Voice/Subtitles/Comfy adapters | 分批检索、获取或本地生成媒体；记录许可、hash、模型/模板与成本 | Asset Registry/rights 是源，候选与已采用分开 |
| 工程控制 | 现有 `ProjectCoordinator`, Impact/Lock/Approval/History/Revision | 评估差异、验证锁/批准/base、单事务提交、历史恢复 | 唯一正式源写入口 |
| 工程/持久化 | OpenFilm project + Job/Revision/Journal/Snapshot/Outbox | 保存时间线、运行任务、快照和交付引用 | 使用现有持久化与事务 |
| 渲染交付 | `NativeRenderer`, QC, Delivery manifest | 只渲染 committed snapshot，执行媒体检测、字幕/音轨/哈希与可下载交付 | 唯一最终渲染系统 |
| 用户观察 | `WorkflowTopBar`, `TaskInspector`, `SystemControlPanel`, `ReviewWorkspace` | 同源展示阶段状态、任务细节、服务健康、候选预览和定点反馈 | 页面是读模型；修改动作走受控 Host 命令 |

上表中无路径或代码证据的目标实体以 **待实现** 处理，不得因为其已出现在设计图上就报告“已完成”。

## 4 目标数据/控制流

1. 聊天包 → Brief validator → Intake（保留原始内容 hash、来源、决策和未核验态）。
2. Agent 读 context 和启发问题 → 用户回答/跳过 → 形成 Outline/Narration/Claim/Source contract。
3. VisualRouter 先读旁白意图、Claim/数据表和章节上下文，再选 Recipe；不是先决定“套哪张图”。
4. AssetPlan 按章节缺口提出真实素材/已验证本地 workflow 候选，Rights/Provenance 检查后才准许进入 Candidate Asset。
5. NativeDraftAssembler + SceneCompiler 产出 candidate；Verifier 在最后真实消费者入口复建并绑定 snapshot/base/rights/版本。
6. 创作者工作台呈现候选和影响；批准后 `ProjectCoordinator` 受锁和版本检查执行一次正式提交。
7. committed OpenFilm snapshot → NativeRenderer → QC → Delivery manifest；工程重开后再导出可重现相同状态。
8. 用户意见以章/镜/时间区间锚点记录为反馈；有结构变化时重定位或明确 orphan；按依赖关系只重算受影响产物。

## 5 架构不变量

- 最终片只由 NativeRenderer 渲染；ComfyUI/开源项目只产候选媒体或源结构，不成为 final renderer。
- OpenFilm 是唯一最终时间线；所有图层场景映射要保留可编辑源和稳定 `scene_id`/媒体引用。
- ProjectCoordinator 是唯一正式工程写入口；Host route、MCP、工作台、外部 Agent 均不得直接覆写 film、pointer、revision 或跳过 locks/impact。
- 持久 Job、状态机、History、Snapshot、outbox继续复用；允许扩字段/投影但不造同义第二份真源。
- Skill-Lib 是版本化方法和模板存储，不是运行状态源。Recipe 的成功由真实调用、原生装配、重新打开及渲染证据证明。
- 图片生成模型不能生成权威数字、坐标轴或精确标签。精确数据文字来自原生/HTML/SVG 文本层。
- 真实服务未探测、状态过期、失败、待人工处理均显示为对应事实，不用模拟“运行中/通过”。
- 网络、GPU、成本、权利和媒体体量按单独授权门；此设计不批准自动下载、重渲或付费调用。

## 6 重大架构风险与治理

| 风险 | 会导致什么 | 设计防线 / 验收 |
|---|---|---|
| 目标图实体与当前代码混淆 | 设计图被误读成已实现 | 图节点标状态；追踪表给路径/证据和“现状不保证” |
| Skill 各自带渲染器/时间线 | 工程不可重开、版本不一致 | 全部采用 Recipe Adapter → 原 Compiler/Assembler → Coordinator |
| Agent 直接写原生工程 | 绕过锁、history、用户批准 | 只通过 MCP→Host→Coordinator；不可信路径写负向测试 |
| Task 和 Job 状态重复 | 丢失/冲突/恢复错误 | 使用既有 Job Store，新增领域表只作有明确 owner 的 projection |
| 数据/图像生成失真 | 观众把 AI 图当事实 | Claim/source 绑定、数据注入模板、静音/缩小 QA、来源核验 |
| 长片重渲过多 | 资源耗尽与高返工成本 | 依赖图、局部 stale/re-render、阶段限制重型任务单写 |
| 封面或素材版权不明 | 无法安全使用/交付 | source/rights ledger 与授权检查纳入候选 Adopt 门 |
| 人工反馈锚点漂移 | 修改错镜头或意见失效 | stable scene/shot IDs、revision 校验、显式 orphan/重定位 |

## 7 技术路线和开源复用决策

优先复用 Narralens 已有 `ExplainerSceneCompiler`、SVG/HTML frame bridge、OpenFilm、NativeRenderer、Coordinator、现有 workflow/job/asset/rights 设施。外部项目只按 `04_VISUAL_STYLE_AND_COVER_SPEC.md` 逐项盘点、固定 commit、许可/依赖/模型/素材核查，再决定以下类别之一：方法借鉴、独立 recipe adapter、有限代码复用或拒绝集成。

不因流行度直接纳入。DataMagic/ztd/Archify/Excalidraw/Shotcraft/Dashi/Xilo/Stickman 等分别服务数据配方、关系图、流程/机制图、手绘、镜头语法或单一美术风格；在代码入口、运行环境、数据/源码保真、许可证或维护成本不匹配时只借方法。

## 8 组件级设计和执行映射

系统级主拓扑不能替代模块与合同细化。组件 ID C01–C12、输入/输出、状态、唯一 owner、关键模块合同和 NL 依赖见 [09_COMPONENT_DESIGN_AND_EXECUTION_MAP.md](09_COMPONENT_DESIGN_AND_EXECUTION_MAP.md)。Draw.io 第 7 页把这些模块放入层次和真实交互边；第 8 页将 NL-011/013/014 阻塞定位到架构合同，并把 MAIN、ClaudeCode、独立复核与用户的计划/实现职责连接到相应实体。

上述交付采用扩充后的 `architecture-delivery-map` Skill 规则。工作窗口未有 Orca 派发/接受回执时必须标 `unknown/unassigned`；历史 code map/checkout 有变化时，派发前重新核验路径和 source-before SHA。颜色只作冗余状态编码，所有实现/计划状态均须有文字和证据路径。

## 创作质量增量设计 · 2026-12-16

以下为目标接口职责，实测范围见下方六章记录。保留现有十二个组件，沿用 Brief、候选、场景源、revision 和交付记录。按镜头关联旁白、声明来源、素材时间码、图层和导出帧，避免新建状态库。

| 位置与复用实体 | 输入和预期变化 | 拒绝或恢复 |
|---|---|---|
| C02→C03→C04 · Brief、OpenMontage proposal adapter | 从用户原话、章节问题和短句得到镜头目的，返回带入出点、分辨率、权利和备选理由的候选 | 低清、水印、错配逐项提示，缺授权保留空缺，禁止自动采用 |
| C04→C05→C06 · 声音适配器、narralens-explainer、ExplainerSceneCompiler | 实际语音时点驱动字幕和揭示。先查 DataMagic、ztd-charts、Archify、Excalidraw 已核验能力。比较图绑定数据，机制图绑定关系，概念图保留绘制源，素材展示保留出处 | 只用已验证 ComfyUI 工作流做插画。缺数据退回解释草稿，事实文字和数轴由确定性图层绘制。换音后重算受影响时间段 |
| C12→C03 · M5Panel、ClipEditRequestPanel、FeedbackAnchorPanel | 帧定位后将反馈绑定到镜头与修订。先比较候选，再展示改动范围。目标 StyleProfile 保存口吻、节奏、色彩、禁用项和适用范围 | NL-013 先核 S-02…05 来源，重建矩阵并按 S-01…09 独审。通过前不启用受限正式写入，候选可独立对照 |
| C07→C08→C09/C10 · native-mutation-registry、ProjectCoordinator、OpenFilm | 校验操作支持、锁与基线，沿用 journal 和 revision。仅编译变化图层及相关时序，标记受影响的相邻转场 | 未支持的操作明确拒绝。过期候选重新计算差异，失败读回上一有效版本，重试不重复采用 |
| C10→C11→C12 · NativeRenderer、交付播放器 | 同快照交付媒体和 VTT。输出记录标明烧录状态，有烧录时默认关闭外挂，无烧录时仅启用一条所选字幕 | 状态不明先抽帧比对。素材内嵌字幕需换源或调整选段。保留 VTT 文件，局部预览与整片导出分开验 |

先用同一副本验证最小变化，再以不同章节检验复用。局部重渲染和完整风格读写均须有真实执行证据后才能宣称可用。

## 2026-12-17 六章副本实测

C03/C04 的 quality-materials/candidate.py 生成选段，quality/shot-options.py 输出只读备选。C05/C06 的 quality/author-scenes.mts 将揭示时点绑定到原声，经 ExplainerSceneCompiler 编译。C07/C08 通过 Host 与 ProjectCoordinator 采用到隔离副本。C09/C10 保存修订 4 及检查点，C11 NativeRenderer 恢复原任务，C12 由本地审片页核对两版。独立工程修订 4，1080p、39,095 帧、448 条单行字幕、14 处图解。62 镜重建，低清曝光上界由 14,293 降至 7,304 帧。恢复导出成功。对照页 26 点、单层页 38 点通过。

[证据边界](../../execution/nl-012-long-film-performance/quality/README.md) · 逐章对照修订 4，在 NL-014 合并反馈。授权新题独立补证。核实独立机位、残留低清与来源，验证换音、锁定撤销、跨题包装及稳定性能。 本轮未开放 NL-013 写入。

## 初验后目标架构 · 从一句旁白到可改镜头

本次沿用 C01–C12。下面的“拟增”均为设计职责，源码基线为 205915cd。实测范围以 [验收计划](06_ACCEPTANCE_PLAN.md) 和主计划为准。

| 边界与现有实现 | 拟增行为与交付物 | 失败与回退 |
|---|---|---|
| C01→C02→C03 · conversation-brief-import.ts、creative-service.ts、固定工作流 | 每章一个具体问题。逐意群绑定原话、主张、证据和不确定性。正文、朗读文本、读法意图分离，旁白与镜头共享稳定段落标识 | 缺来源回到假设或提问，不创造个人经历。改稿保留旧候选 |
| C03→C04→C09 · src/host/media/narration-candidate.ts、draqiva-narration.ts、narration-ledger.ts | 统一发送与 narrationRequestDigest 的规范化输入。冻结音色、用途、朗读文本、格式、delivery 与服务版本。沿用既有账本关联请求摘要和返回 WAV 摘要 | 老记录默认摘要逐字节兼容。新读法独立候选。超时查原任务再恢复，禁止盲重发。认证失败只做模拟 |
| C04 外部边界 · Draqiva app/api.py、app/text.py、app/tasks.py | 仅本地已授权音色。服务方返回任务 ID、版本、WAV、测量与失败原因。Narralens 选音后重算词句时点，字幕只取正文。细节见 [两端交接](DRAQIVA-VOICE-HANDOFF.md) | 无音高硬控承诺。无新音时沿用已批准原声验证布局，标未听评。禁止拿模拟音频作真回执 |
| C03→C04→C06 · local-asset-registry.ts、quality/shot-options.py | 先按来源、授权、整镜时长和锁过滤，再比较语义、有效清晰度和邻镜重复。记录起止帧及选择原因，区分实证与示意 | 无整镜可用时保留原镜与缺口。不得把同类画面标成事件实拍 |
| C05→C06 · narralens-explainer/motion、datamagic-ranked-recipe.ts、explainer-scene-compiler.ts | 作者层八图仅独立候选。按解释目标先接描线与单位图，再按需要接排名、变形、气泡、流图、玫瑰、蜂群。以受控配方读取数据摘要、分母、单位、时间、事件及揭示点，保留可编辑层。其余比较继续走 DataMagic 或 ztd | 已有合同不能承载的行为先在独立副本验证，扩展前补旧版回读。禁止导入任意脚本、模拟数值或生成图中的事实标签 |
| C06→C07→C08→C09/C10 · native-draft-assembler.ts、prepared-draft-verifier.ts、project-coordinator.ts | 每镜核对场景、权利、锁、基线和影响区间。只采用选定候选，复用 revision、journal、OpenFilm | 过期基线、受限操作或锁冲突拒绝写入。其他候选与读回可继续 |
| C10→C11→C12 · native-renderer.ts、M5Panel.tsx | 从提交快照出片。对照页绑定媒体、字幕、来源、版本，反馈精确到帧 | 重开读回同版。服务重启后续原检查点。禁止用另一个项目的重导替代同一版本证明 |

**变化传播**　改读法时，先对齐所选实音，再更新受影响段落、字幕、镜头长度与图解揭示点，检查后续绝对帧偏移。改标签或强调色只重编相应图层并检查相邻转场，音频摘要应不变。换素材重算裁切、时长和权利。改事实重核关联文稿、读音和图表。保持唯一 OpenFilm 时间线，词界是输入证据，非额外播放时钟。局部预览与正式整片再导出分别留证。

## NL-021 本机候选路径

C04 本地探测、Florence 采帧分析及美食 SenseVoice 辅助。C06 将规范化片段按同一清单交原生源区间装配器，生成 OpenFilm 候选。C11 原生逐帧试跑停止，本轮硬切导出使用 OpenFilm shared.ffmpeg 直拼视频和逐段音频采样对齐。C12 离线审片页关联源区间及意见。没有写入 C07–10 正式状态。清单驱动导出不读回任意 HTML 改动。本轮未打通完整 SegmentIndex、EditProposal 到正式 Host 作业。

## 对话优先接入 · 2026-12-21

1. Windows 启动器显式进入 Ubuntu-24.04（本机默认发行版为 docker-desktop），按项目目录运行 Codex CLI。WSL 内通过 stdio 启动 materials.mjs。工具只读本次两组授权缓存，按需分页返回技术统计、编号、采样时点和固定匿名标签。无需共享端口、全局配置或改动正式 Host。缓存是历史观察，不能据此断言 J 盘仍在线或内容未变。
2. 生产目标为 C01 按能力发现切换至现有 tools/agent-mcp.ts 和本机 Host。现有 narralens://projects/{id}/local-assets 提供已登记资产与权利信息。C04 通过 LVW 选集补充镜头证据，Navia 本地处理音频。C02 负责解释用途与建议。C09 保存决策修订，C12 仅按需看片。禁止把临时读取器扩展成第二个资产库。Windows 端路径仅在本机转换，跨端引用使用素材 ID、摘要与时基。
3. 先验 Codex CLI，后验支持 stdio 的其他 Agent。分别验证发现、查询、恢复和权利边界。普通 ChatGPT 对话不直接读取 WSL stdio。远程 MCP 或安全隧道仅在核实客户端权限、数据范围和明确授权后另行评估，当前未启动。终端本地运行不等于模型在本地推理。
4. [对话和看片交互设计](UX_CONVERSATION.md) 为目标体验。短码、实时回传、自动跨版本定位及正式写入均须逐一验证。浏览器无法可靠取得下载文件绝对路径，不依赖静默剪贴板或自动读取私有目录。

## V5 · NL-027 配乐候选交接（拟议）

C03 从当前修订导出配乐需求，含片段 ID、帧率、起止帧（左闭右开）、音乐段落、情绪、速度建议、转折点、禁入段、对白保护、用途。仅传必要的非私人描述，无需移交原片。Draqiva 主干负责作曲与音频导出，Narralens 不复制生成模型。

C04 先核 Draqiva 的实际能力。creative-space/README.md 和 docs/DRAQIVA_11_SCORE_DIRECT_ACCEPTANCE.md 有歌曲制作证据，contracts/openapi.json 中的 voiceover/generate 仅作配音依据。定长纯器乐接口尚待联验。先用本机文件与回执，再按已验证接口适配。回执关联需求版本、候选 ID、来源、授权用途、音频文件、实际时长、采样率、声道和 SHA-256。可选分轨。按修订与请求去重，过期、缺授权、摘要不符或时长不合约的候选隔离，只重试失败段。

C06 只将选定音频编排成 OpenFilm 候选，处理淡入淡出、对白压低、原声避让和章间音桥。C11 导出同画面对照。保留旧混音与来源，正式采用仍经 ProjectCoordinator。NL-028 复核整片同步。

### NL-029 音乐驱动补充

C03 从绝对拍点及局部运动选源区间，C06 叠加唯一主声源包络，C11 复用 OpenFilm 候选，C12 同位切换。

## V5 · [脚本驱动短片](SCRIPT_DIRECTED.md)

本机导演台交回素材，既有工程链负责采用和导出。

### 6cb9fc1d 后源码复审与迁移合同

本轮按调用路径分组。P0 先保护作品，P1 再提升生产，P2 只在实片需要时做。每行保留左列入口，按中列增量迁移。旧工程缺少新字段时拒绝冒认已校验，保留原片、旧修订与只读回放。各变更独立提交，回退用对应提交的反向变更，禁止降级绕过已生效的权限检查。

|原入口与审查范围|问题、影响与迁移方式|验收与剩余风险|
|---|---|---|
|P1 Windows Open-Director.ps1、studio.html、director-ui.js|宿主启动依赖回环服务，2425 行页面和 1908 行交互文件重复推断状态。以服务回执为准，保留原按钮和只读历史|实际桌面关闭重开，核草稿和逐轮回放。旧浏览器兼容保留|
|P0 workspace.resolve、studio_sources.relative、studio.info|目录、链接与历史版本可能失配。保持注册根校验，复用同一摘要和时间窗|离线、撤权、旧工程重开。陌生工程不自动信任|
|P0 studio_director.ask、model_history、public_director、codex_session|资料变化后本机对话可能沿用旧论据。按构思摘要筛选，公共接力只携带显式指定内容|撤回依据后检查上下文。历史留作只读，旧公开稿再采用须复核|
|P0 propose、chat、stage、confirm、recipe_session|1254 行命令层混合正则、调用与存储。先收敛咨询、版本和引用有效性，确认前复查。当前无 director_session.py，沿用真实入口|否定、待审覆盖、失效重提。复杂多意图不确定时不执行|
|P1 research_pack、bind_research、stale_shots、observe|研究资料、证据定位与本地采样分开。数字必须有出处，事实与情景演绎分列|按句撤证和复核。多帧技术观察不证明理解动机|
|P1 visual_methods、director_recipes、recipe_session、illustrated_chapter|主题路由可能误画，缓存复制和中断残留。保留版本化内置画法，核摘要再复用，风险脚本不加载|安装、试用、禁用、重开与未改章对照。外部任意代码仍不支持|
|P1 idea_frames、chapter_frames、narration_local|静态母题有限，旁白与正文、画面时长联动。按章指定动作，复用已核音频，逐句检查|开场、机制、反例和结尾实际画面。合成自然度另验|
|P0 folder_cut.check、produce、publish、resume_publication、studio.desk|登记前中断，缓存可能与输入不符。重试核权限、上下文、成片和封面，登记后给完成回执|故障注入、重复提交、源改变、同名保护。无凭据旧孤儿禁止覆盖|
|P0 change、shot_playback、review_pressure、test_studio|撤销后的版本和输出错配风险。保持修订锁，重开核清单，不把历史片当当前片|检查重复操作、回放、压力等待和中断。测试注册与作者入口隔离|

资产检查。main-transfer 24,206,923,499 字节，runtime 117,434,470 字节，创作验收 10,537 字节。三者本次清理前后无删减。旧三路目录已离开活动区。保留有原始授权、已交付历史片、V4 恢复材料或模型依赖的目录。两个源码缓存目录清除 71 个可再生文件，逻辑大小 1,371,654 字节，分配块约 1,507,328 字节。并发写盘下实际净释放未知。工作区内缓存须按作品、输入及版本管理，不按文件龄清除历史证据。
