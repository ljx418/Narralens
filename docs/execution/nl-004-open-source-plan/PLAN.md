# 已批准方案的当前入口

用户批准继续落盘并调整后续开发计划。当前执行事实和依赖顺序以 [CURRENT_EXECUTION.md](CURRENT_EXECUTION.md) 为准，完整统一项目计划以 [02_REMAINING_PLAN.md](../../process/02_REMAINING_PLAN.md) 为准。

新83秒原生片已完成技术解码，127相关测试通过；跨题编译及正式采用/审改链未通过，不能签NL-004或V1完成。以下保留方案形成时的只读研究记录；其中“尚未安装/运行”只描述当时，不覆盖当前证据。

# NL-004 图解方案重整：开源能力优先，最小原生适配

## 本轮结论与范围

采纳“先选合适开源配方/组件，再补接缝”的方向。Visual Storytelling Engine作为Narralens现有创作能力的名称，不另建服务、视频渲染器、时间线、Job库或项目状态。本轮完成只读代码审计、SHA/许可证固定、复用分析、合同映射、实施票和质量门；没有安装上游包、运行上游脚本、生成新样片或改正式生产工程。

统一项目编号仍为NL-004；下述实施票是NL-004B内部工作，不重新从B.0编号推翻已经完成的保真适配、音轨绑定、真实图源和83秒原生样片。当前样片整体已接受，但图解质量仍待提高；中美研究仅作回归夹具，不被确认为最终选题，也不重制21分钟片。

**选择：DataMagic为主要视觉配方来源，ztd-charts为首要组件兼容试验，已接Archify/Excalidraw/Plot继续使用。** Vizzu仅在确有连续图形变换需要时试验；Splash/explainer-video/scrollytelling-kit先只借鉴作者方法。七仓均已固定审核SHA，完整值与源码Hash见upstream-lock.json、detail-sources.json。

当前GO仅指继续作者方法复用和下一步隔离兼容验证；生产接入为CONDITIONAL：没有运行测试，不能宣称“成熟稳定可直接”。星数、演示数量与README不代替本项目适配证据。

## 实际上游发现

|项目与固定SHA前缀|实际文件证据与能力|首期复用方式|限制/成本|
|---|---|---|---|
|DataMagic `3a66365b`|实际139个中文配方文档、8个story blueprint；cards/package.json与ContrastContributionStory.tsx使用Remotion4.0.531、React19.3；props/schema/语义时间与共享数学代码齐备|选择少数配方及其真实组件/数据映射/样式/节奏，优先保留原布局；移除Remotion时钟接入现有frame(t)，保留同源许可与差异|不能直接启动其CLI/renderer；模板含HTML、foreignObject、EntityIcon和外部图片入口，当前受限SVG不接收；按样本核准，不通过就不纳入生产|
|ztd-charts `01dc108a`|包0.13.1；React>=18 peer；server/index.ts有真实renderSpecToSVG，animate:false；core/useMotion.ts用now/RAF，core/motion.ts有显式step(t)|先直接评估官方静态SVG输出，经现有适配器；再验证可控帧桥能否复用MotionEngine和原组件|SVG不代表动画可直接seek；目前语言文本主要英/韩，中文字体/数字/换行需实测；大数据可切canvas，首批选择小数据SVG路径|
|Archify `3dccf816`|最新仓库LICENSE为Apache-2.0；本机已使用2.17.0-dev.1包及LICENSE为MIT，实际图源已入83秒片|首期维持本机已验证版本，用真实workflow/layout；提高视频构图，复用当前源适配|不自动升级新SHA，不把新版许可证回写旧产物；文档图自动排版不等于视频美术|
|Vizzu `d81a7e9a`|Apache-2.0；JS/C++、WASM/Canvas；官方animation_control_keyframes说明pause/seek/reverse/keyframes|保留为同一数据对象连续变换的可选实验|不是纯SVG；需本地WASM/字体/ready、精确seek和对象编辑性证明，首期不引入新Canvas后端|
|Splash `e8b73018`|17份Skill；storyboard→beats→实际render→feedback/reopen；chart-video有状态/时间合同与编排方法|借鉴视觉brief、关键状态、可编辑源/交付物分离与局部反馈；保持本项目集中人审|不部署其状态/发布/Cloudflare；不照搬逐beat审批、固定18–22秒和其他作者偏好|
|explainer-video `9a5facd5`|MIT；实际Skill与示例涉及Remotion、Motion Canvas、Three.js、ManimGX/CE、Blender与语音检查|学习内容到表达框架的选择、声画语义核查|不安装额外渲染栈或替换Draqiva；示例性能不是本机测量|
|scrollytelling-kit `edd84c3b`|MIT；story.json、D3^7.9、Scrollama^3.2模板|复用叙事步骤/数据证据到视觉状态的组织|不接浏览器滚动作为视频时钟，不复制第二份story时间线|

原始文件与树仅以小型文本缓存保存在Windows本地：`C:\Users\Administrator\AppData\Local\Narralens\cache\open-source-audit`。未执行其中的SKILL安装命令或任意代码。上游根许可不覆盖所有字体、图片、演示数据与依赖；采用清单只审核实际引入闭包，保留NOTICE/版权。

## 已有能力逐项复用与代码地图

正式实现树：`C:\workSpace\videoWorkLine\Narralens-agents\main-integration`。设计与证据权威：`C:\workSpace\videoWorkLine\Narralens\docs`。

|实体|真实状态|本次处理|
|---|---|---|
|.agents/skills/narralens-explainer/SKILL.md（canonical repo）|早期原型Skill，自己的render.py仅静态SVG/点击预览；正文曾用ExplainerScene称另一套作者字段|整合为唯一作者入口/路由；标旧schema为legacy authoring，不再扩一套生产合同|
|.agents/skills/narralens-concept-diagrams|已有解释结构检查、真实Archify源、案例方法卡；不是新生产后端|保留概念解析子能力，图形生成先选已审上游配方|
|src/contracts/agent-driven-types.ts / contracts/agent-driven-a.schema.json|已有Storyboard.explainer_scenes/ExplainerScene；当前3个recipe enum、4个reveal action、3个backend enum|只在实际新后端/动作确实需要时最小扩展同一合同、生成validator；不创建平行ExplainerSceneSpec业务类型|
|src/host/render/explainer-source-adapter.ts|已实现静态SVG/CSS受限解析；path/transform/group等保真；没有foreignObject/image/canvas/任意脚本入口|优先用ztd纯SVG走此接缝；不为“能跑第三方”开放任意HTML/网络脚本|
|src/host/render/explainer-scene-compiler.ts|已有frame(t)与show/draw/highlight/unit_reveal；已实际原生渲染|继续唯一帧驱动，适配上游显式时钟，不再自己发明一套图表运动引擎|
|src/host/render/native-draft-plan.ts / native-draft-assembler.ts|真实素材事实、音轨/cue/镜头起点绑定、原生source组装|保留；候选源/Bundle/数据完整进入摘要，不绕开检查|
|src/host/agent-driven/prepared-draft-verifier.ts / created-source-publisher.ts|同源prepared核验、来源/消费者、发布接缝|与任何新recipe输入一起重建；不给新图源另设信任权威|
|src/host/projects/project-coordinator.ts +既有revision/lock/journal/history|已存在正式写入控制；本次内容候选采用链仍未证明|继续正式采用/重开/修图的唯一路径|
|src/host/render/native-renderer.ts + pinned OpenFilm|已实际完成83秒2489帧原生视频；没有本轮全仓测试通过声明|最终视频仍只走此链；不调用Remotion/其他独立视频renderer|
|既有LocalAssetRegistry / 本地Comfy工作流清单|素材来源能力和工作流研究已有；本轮没有新Comfy调用；实据清单见docs/execution/nl-004-0/05_COMFYUI_WORKFLOW_INVENTORY.md|概念插画候选按已验证workflow/节点/模型调用，必须有真实回执与实际I/O；不把“列在清单”当成功调用|

## 首期只选三个语义Recipe

|逻辑Recipe（作者路由名）|默认实际来源|数据与演出边界|可验证的编辑任务|
|---|---|---|---|
|causal_chain|现有概念Skill→真实Archify→已接SVG；DataMagic cause_and_flow蓝图辅助编排|有证据才称因果；否则标条件/顺序/假设。账本拆解、Sankey流量不自动证明因果|改一条关系/条件/标签，再核语义与边方向|
|comparison_chart|DataMagic RankedReveal首选候选；有真实可加贡献数据时再选ContrastContributionStory；ztd Bar官方SSR作为对照/独立组件路径；原Plot保留|比较使用同口径真实冻结数据；排名仅覆盖实际展示对象，不伪装完整国家榜；贡献类另须真实可加数据，不强套账本|改强调色/标签/数值/揭示锚点；检查总计、尺度、分母与终态|
|concept_illustration|真实Excalidraw源+已有适配；必要时一个已验证Comfy工作流的物件候选；DataMagic构图方法可复用|隐喻明确标识，精确文字/数字/轴由代码绘制；不以生成图代替历史或数据证据|替换一个对象/比喻或关系，其他源与声音保持不变|

上述logical Recipe名不是新增生产enum：causal_chain可映射已有conditional_chain_v1、comparison_chart可映射comparison_v1；概念类须按实际语义选择当前recipe，只有表达不满足才最小扩展，不能将任意插画硬塞为logistics_handdrawn_v1。

八种图解表达是路由分类（机制/比较/结构/历史/流向/网络/情景/隐喻），不是本期8个实现Ticket；每类的静态/揭示/强调也不是强制24套模板。首期三种Recipe每种至少两组内容/参数，证明迁移能力。

## 一份作者VisualPlan，唯一生产ExplainerScene

VisualPlan是Skill候选说明与可编辑作者源，不存第二Job/DB、不发新的正式scene_id；使用当前shot/scene身份。上游JSON Spec保留为editable_source，桥接到唯一生产ExplainerScene。**不能把上游Spec、作者Plan和生产Spec混作可直接互换的合同。**

|用户所需字段|归属与映射|
|---|---|
|explain_intent|作者Plan：观众问题/误解/预期理解，检查“本镜是否比字幕多解释一步”|
|claim_refs/source_refs|生产claims/sources，真实结构化证据与分析框架分开|
|dataset_ref|被冻结的真实数据文件及Hash、字段映射、单位/年份/分母；不能只写网络URL而运行时再取|
|primary_style/supporting_styles|作者样式token及辅助说明；不变成第二份UI/主题数据库|
|layers/reveal_steps/duration_frames|已有生产字段；新操作须实际实现、validator与Verifier同步，不能拿未知action偷渡|
|editable_source|原dataset/chart-spec/annotations/模板版本与具体文件Hash；进入既有产物/源依赖闭包|
|provenance|upstream repo+commit+路径+源码摘要+本地改动+license/NOTICE+实际命令；旧sidecar复用|
|quality_status|分别记录事实、布局、时序、渲染、独审、人审状态与证据；候选自评不能代签人审/正式采用|

Recipe Registry只是一份小型作者配方目录，保存已选配方及能力/限制/源版本，不拷贝139个源码，也不作为第二scene状态库。现有生产source_ref和source_digest仍为正式事实依据。

## 对接方案与两项先行试验

**DataMagic**：实际读取选中组件、共享导入、schema、sample/alternate props和预览，不手工仿照截图重写图。首选RankedReveal的真实源组件/条目校验/揭示布局；ContrastContributionStory仅在确有可加数据时复用贡献数学；把useCurrentFrame/useVideoConfig时钟变为既有帧输入的最小改动。HTML/foreignObject/EntityIcon处理先列明确差异；本地SVG物件可以复用已有资产，若要求新的可信模板bundle路径，须先证明Compiler+Verifier能重建且没有任意脚本入口。禁止导入Remotion包、假冒其hooks或调用其renderer。同一数据、不同表达的对照先用已有冻结比较数据，不为了配方另编事实。实际移植能否保真尚未运行验证。

**ztd-charts**：先调用官方renderSpecToSVG（animate:false）和真实inline数据，核中文、样式、定义ID/clip和已有SVG适配器。之后试验复用上游MotionEngine的step(t)与组件几何；useMotion的now/RAF、IntersectionObserver/浏览器CSS入场不能成为视频时钟。随机seek、重复/倒序到同一帧必须相同；不把静态SVG成功写成动态图接入成功。若需要大量改内部hook，先保留静态组件+现有揭示，不继续自写同款图表库。

两个试验共先限2–4个有效工程小时做第一判断（不是强制超时杀任务）；输出实际一条短比较片和源码差异。若主要布局/几何需重写，视为不合格接缝，调整选中配方或已有后端；不陷入连续数轮“看起来像上游”的手工临摹。通过后再估生产化成本，上一份14–24小时是未加入这些候选前的暂估，不是本次接入承诺。

## 实施Ticket与出门条件（仍属NL-004B）

|工作票|顺序/依赖|具体改动与交付|出门证据|
|---|---|---|---|
|开源兼容试验|本轮只读审计之后|隔离候选目录，固定两候选实际源；DataMagic最小显式frame移植/ztd官方SVG+MotionEngine桥试验；禁止根依赖批量安装|真实输入→真实上游源→画面；版本/许可/差异；中文、0/中/末/倒序帧与布局；记录成功和拒绝项|
|作者入口与最小目录|试验可交错，生产接入依赖结论|整合两个现有Skill的角色；三条Recipe路由；VisualPlan作者schema与字段映射；未支持表达有明示候选回退|同一段旁白至少能解释选择原因；两组不同输入可复用同一配方；不另建生产Spec|
|接线同一生产闭包|兼容试验通过|最小backend/源/动作扩展；Compiler/adapter/plan/Verifier/validator及相关测试同源变更|冻结实际源fixture、数据/标签篡改会失效、旧场景兼容、随机帧确定、实际音轨绑定；不得跳过硬门改成“部分通过”|
|三Recipe综合样片与真实修图|生产接线之后|复用现有素材、已选声音；约83秒基线或内容允许的60–90秒独立测试带，含数据比较/关系机制/概念辅助；随后真实采用、重开、修一图、双导出|原生连续播放、完整解码、实际截图、源级参数/标签/锚点可改；无关音轨/镜头不误改；独审后一次集中人审|
|跨题迁移|综合链可跑，方法先冻结|当前题回归+两个无关主题的短段；六条原UP留出仅验证方法适用|不用原题专用坐标凑成功；不为适应留出修改规则；同类失败修能力，不逐图返工|

顺序不要求用户逐项点批。当前研究没有需用户裁决的阻断；生产接入的缺口是待实际验证，不用再作抽象选型讨论。碰到真实可信授权、服务异常或资源硬停止才报告具体事实。

## 质量门、验收步骤与证据清单

1. 事实：真实冻结数据驱动，示例/合成数据只验技术且显式标注，不计事实验收通过；检查数值、单位、分母、年份、范围、总计与来源。缺少可加贡献时不强套waterfall；不把资金/流量/关系变成无证因果。
2. 可读：一个主要问题与重点，其他保持中性；中文在实际1080p/缩小观看尺寸可读，保持已批准单行字幕与视频衬底/暗化，不强制复制上游白底、密集脚注、固定标题长度或英文排版。必要单位/年份在片内；完整来源放详情，避免冗长图注。
3. 时序：实际声音为时钟，动作有解释用途，终态有阅读停留；无声演示的硬编码2s/9.2s不能直接沿用到中文旁白。实际连续播放与音画检视独立于截图检查。
4. 编辑：保存dataset/chart-spec/annotations/选中模板的原源、修改差异、编译源与manifest；不能用最终PNG假装语义可改。源可编辑与GUI逐元素可编辑分别证明，不提前承诺后者。
5. 实际操作：真实候选→原生预览→集中审片→已有可信确认→Coordinator采用/native ack→重开→只改一个颜色/数字或图示→再次导出，逐步读取真实结果。当前内容若不足以安全改数字，改标签/颜色并另外用有依据数据验证数字路径。
6. 性能/集成：串行短样本，复用现有NativeRenderer；记录峰值RSS/耗时/磁盘/清理，不默认全图库进生产；用户paging授权保持，WSL/磁盘与进程边界保持。不加载新模型/重启共享服务来“测试接入”。
7. 证据：upstream-lock与实际文件Hash、源码地图、配方映射、前后参数、frame确定性、中文像素、完整解码、真实确认/采用/重开/双导出、内部与独立评审、集中人审。研究/源码阅读/静态输出/原生渲染/采用状态分开。

本轮证据只支持只读盘点与方案；不支持新Recipe运行PASS、新组件已安装、Comfy本轮E2E通过或NL-004完成。
