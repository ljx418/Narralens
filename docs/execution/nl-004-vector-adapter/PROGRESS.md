# NL-004 实施进度快照

2026-12-03。MAIN Codex 已开始实施，非全阶段验收结论。继承 WIP 保留。

## 已验证

- 新增受限 SVG 保真适配器，支持真实 Plot 输出的嵌套 SVG、曲线、分组、变换、裁剪、marker、pattern、gradient 与受限 CSS；校验来源与输出摘要，拒绝外部执行内容。
- 扩展现有 ExplainerLayer primitive 合同，不新增 Renderer、时间线或 Job 库；既有 Compiler 接入受限 SVG，并支持分组揭示与确定性 frame(t)。
- 真实 Plot 0.6.19 源作为测试 fixture；32 项新测试加 31 项既有场景测试，63/63 通过。见 check-05/unit.txt。
- 两个生产模块及两个测试文件的依赖闭包类型检查 exit 0，见 check-06/typecheck-changed.txt；这不是全仓 typecheck。
- 静态 validator 重新生成 exit 0；尚需生成一致性 check。
- 独立早期代码审查发现 ID 命名冲突及嵌套 highlight 问题，已修并加入直接回归；最终独立复审仍待完成。

## 未通过与边界

- 全仓及全 src 类型检查在既定 Node 堆限制下失败；不归因为宿主 ENOMEM，不宣称全量 check/build 通过。之后只完成精确修改闭包检查。
- 测试通过后有类型层修正；下一次受影响套件验证须覆盖最终代码。
- 实际 Excalidraw 正式导出、解释性动效成片、音轨摘要与时序失效联检、真实 Host prepared/采用/原生渲染/重开/改单图双导出尚未完成。
- 最近重任务准入预检宿主约 5.20 GiB，低于 8 GiB 启动门，未启动 Chromium。此为当时观测，不是持续资源结论；实际执行前重新准入。
- 未改旧 21:43 影片，未新增人工验收结论，未提交或清除继承工作树。

## 下一步

先完成剩余真实图源、合同兼容及 Verifier 集成验证，再冻结同音轨完整样片。只有资源满足时启动原生渲染。完整样片集中人审后沿真实确认机制验证采用、重开、改单图和双导出；不逐图询批。

## 本轮增量验证

- check-07 保留失败：聚合测试进程树 RSS 539832320 字节触发 512MiB 守卫，退出前未取得断言结论，无残留；未归因为宿主 ENOMEM。
- 基于进程模型诊断改用单线程池、分开重集成文件，保持测试及超时：check-08 prepared worker/Verifier 6/6；check-09 两组单测与合同门 71/71（其中冻结 wire vectors 1335 条逐项执行）。未提高资源门槛。
- 新合同快照存于实施树 docs/execution/nl-004-vector-adapter/contracts.schema.json；旧 scene 合同和CP-A0副本保持不变，精确断言本轮只增加 SvgGroup 与 Layer/Reveal 的可选扩展。
- 独审原两项已修；另有 P2：use 引用置于 draw 目标内不会逐线揭示，退化淡入，尚未关闭。见 independent-review.md。不能称最终独审全绿。
- Excalidraw 0.18.1 官方包完整性已核；只安装 SVG export 依赖，未安装整个UI依赖树或运行生命周期脚本。官方 exportToSvg 候选正在准备；尚不声明已导出/入片。

## 真实官方 Excalidraw 导出

- upstream/official-export-03.txt 与资源日志：官方 exportToSvg exit 0，11个源元素；峰值 RSS 87158784 字节，无残留。私有依赖缓存约56MiB，未修改项目生产依赖为完整Excalidraw UI。
- 原始 logistics.excalidraw、logistics-official.svg 及来源/输出摘要落盘。导出器通过官方 index 的导出映射使用同一官方 chunk 函数，不是自建 rough 绘图器；只导几何，中文文字另行确定性叠入，不声称近似 Canvas 字宽准确。
- logistics-presentation.svg 添加稳定组名与中文文字，原路径几何保留；静态PNG已由 MAIN 查看。它只证明图源/静态可读性，四卡概览还不是非PPT完整镜头质量通过，不作为本轮人审请求。
- 官方输出包含空metadata与mask，适配器已补静态支持并新增原始导出 fixture；check-11 验证最终代码中，不将旧轮结果混作最终全绿。
- 当前 use/draw 已改成显式拒绝不支持组合、保留show；check-10该修正64项通过，但期间新增官方图源适配，最终口径以check-11为准。

## 最终图源代码检查点

check-11：图源/场景65/65、精确修改闭包typecheck exit 0、静态validator --check exit 0。后者是生成一致性，不代表合同未变。源摘要见source-checkpoint.json。

独审已核对最终metadata/mask增量与use/draw限制，无剩余只读范围阻断发现；未独立运行测试/浏览器，空mask fixture不证明非空mask视觉合成。最新报告已复制。

下一主要工作：把真实Plot/Archify/Excalidraw源组合进已选2489帧音轨，补音轨摘要与揭示时序失效联检，完成完整样片镜头设计及既有原生链验证。当前静态四卡图仅作者候选，不能代替用户要求的丰富、非PPT运动表现。最终prepared重证6/6通过，见check-11/prepared.txt与result.json；所有本轮任务已结束并无残留。

## 音轨绑定与实际四镜编译

- timing/check-01：新增音轨SHA/镜头绝对起点/字幕cue摘要绑定，86项测试和修改闭包types通过，prepared6/6通过。旁白SVG必须绑定；换同长度音轨仍失效。原静音图与历史primitive兼容，不冒充强制语音对齐。
- 复用声音、原稿和四个真实衬底。41条重新分句cue逐字保留文稿，修掉两个数字断词及过长短句；Windows雅黑96px静态字宽最大1569.19px，小于1632px，原生字体/单行仍待视频证实。
- 两个实际Plot图源分开表示份额与小时产出，概念Skill真实生成Archify问询顺序，Excalidraw正式导出近/远任务保障示意；不是地图或战力刻度。四镜整体2489帧，Compiler验证通过。
- 静态contact图已实际查看：四种构图差异成立、无明显文字互压，不能替代音画节奏和浏览器像素证据。前景连续视频与暗蒙板仍须原生片验证。
- Assembler首次因新task cache为0755被私有路径门拒，目标尚未创建；只将本任务cache修为0700后成功生成9clip SOURCE_ONLY，原日志保留；未弱化门、未改正式工程。

## 具体动效port与验证

- 固定shotcraft commit/卡片/Apache2许可保存于sample-sources/shotcraft；unit_reveal真实移植150/13弹簧与8帧三批错峰，不是只加recipe名字，不运行Remotion。实际应用于Plot32/15彩色单位；并保留100格分母。
- motion/check-02 97/97测试与修改闭包types通过；独审定义容器问题和父子单位双重控制歧义已闭环，最终只读范围无阻断，原生视觉未签。
- 主工作台与M5两套Vite生产构建exit 0，使用原配置、输出到任务cache；主包大于500kB的既有chunk警告如实保留。全仓tsc/check仍未通过，不混为全仓全绿。
- 最终实际unit动效prepared/Verifier 7/7通过；新版9clip组装成功，source_digest=29a101072527433020ea491fd7964dc9aa82a027d09e695307cf2f8bd068a29f，源位于独占private cache attempt-02，实际源Hash、帧数、媒体与96px字幕样式均校验。正式项目/Run/可信采用/native ack/重开和双导出尚未完成。

## 当前原生渲染准入停点

源码、97项相关单测/合同门、7项worker/Verifier集成、修改闭包types、静态validator一致性、两套现有Vite构建均已取得实际通过证据，见release-readiness.json；不代表全仓check或整阶段通过。

heavy最新真实准入：Windows空闲7532277760字节（约7.01GiB）、WSL约10.71GiB；Windows低于8GiB启动门，重任务exit 3，native-render-started.json不存在。Chromium未启动，未尝试降低预算或自动重试。sample-sources/render-native.mts已准备，实际执行必须经同一heavy守卫；其工作缓存、临时目录均限制在本任务私有树，使用本机既有浏览器，不下载新浏览器。

资源恢复后：先检查此处没有已启动/未明结局，再fresh守卫运行现有NativeRenderer，完整解码并检查实际关键帧/声音/字幕后再安排完整样片集中审片。真实短片项目/Run与UI授权、Coordinator采用、native ack、重开及改单图双导出仍需沿既有流程证明，SOURCE_ONLY产物不能直接冒充可采用的prepared fact。此次没有需要用户重新选择的小图或声音方案。

## 正式工程请求包与真实确认接缝

- 新短片bootstrap-intake.json已使用生产IntakePut合同校验，规划83秒，空媒体仅代表建项目意图，不伪称已登记。formal-project/required-media.json列五个媒体的精确SHA/bytes/frames。
- prepare.mts提供后续实际registry回执映射；显式要求实际新工程ID，逐条核对同项目与全部媒体身份，再生成候选发布输入。独审指出原版仅从receipts反推项目会接纳整套旧项目回执，已修；没有借fixture/Caller/SQL/HTTP造批准。
- 实际个人runtime只读观察：instance记录PID100015已不存在，不能把stale listening文件当活进程；未使用输出token，未启动或停止服务。真实intake确认、素材权利登记和Run grant仍由现有可信UI执行。
- 最新heavy preflight-only复核仍拒绝，Windows约6.29GiB<8GiB；没有启动渲染。重任务继续保持停，不能反复碰运气。资源恢复后的步骤与真实确认边界见formal-project/README.md。当前没有新的小图/声音方案需要人类选择，也没有可冒充验收片的新MP4。

## 自动推进阻塞审计

连续三个goal回合遇到同一heavy宿主余量门。第三次只读核验Windows约6.36GiB<8GiB，WSL余量达标。16个候选工程文件重新核SHA/bytes全部一致，2489帧源保全；本任务原生渲染进程数0，启动标记/新MP4均不存在。相关实现、测试、两套构建、独审、实际源组装和正式工程请求包准备已完成；剩余native视觉与真实UI采用链无法靠追加静态检查替代。

本轮按阻塞审计结束自动推进，避免无效循环。不缩小原goal，不宣称样片/采用/重开/双导出完成。资源窗口恢复并收到恢复指令后，先读BLOCKED_AUDIT.json/release-readiness.json，重新准入，再从同一候选源进入NativeRenderer；不得重新生成已选声音、另造渲染器或绕过可信确认。

## 用户明确覆盖物理内存门并实际恢复

用户授权使用虚拟内存直接恢复。已增加显式--allow-windows-paging，本项目Windows物理RAM仅观测，其他预算/清理保持；旧BLOCKED_AUDIT为历史，不再作为停止理由。

首次真实NativeRenderer已启动而非预检：峰值约636MiB，没有resource_stop。上游film.ready暴露两个实际媒体源毫秒量化越界；原响应、失败和cleanup[]完整保存在sample-sources/attempts/attempt-01。后续不得以更多小数冒充修复，固定parser仍会量化到毫秒。

已给353/479帧两个候选视频各补一个未进入输出采样范围的尾帧，原文件保留，属于重新编码的派生新SHA；旁白和2489帧时间线不变，实际ffprobe-count验证354/480帧。plan新增早期tail-handle门，并用真实pinned readFilmFile/clipSpan证明exact帧源越界、加一帧后可用；相关38测试和types闭包通过。新源码9clip已重建，source_digest=a09901e344ec7d4e7b26dd508b397f880463abdb3c3495eb59f60612c6702b8f。

同时修正guard子reaper：及时回收已收养任务孤儿，排除Popen直接child，避免退出子进程僵尸把PGID留到finally导致误报未收敛。真实进程组对照：旧版probe exit1（退出孤儿仍占组），新版本exit0并记录reaped_adopted，均cleanup[]。NativeRenderer的失败/进程收敛判定没有放宽。独审未发现具体阻断，实际渲染与派生视频视觉仍待验证。

第二次原生渲染使用新的任务目录、修正源、明确首轮reconciliation与新started marker，正在执行；不覆盖首轮失败。最终是否成功只能读attempt-02结果，不能把source重建/单测当作成片。

## 原生样片实际完成与内部视觉修订

用户取消Windows物理RAM余量门后，MAIN已实际执行原NativeRenderer；首次成功影片经全解码后由独审发现后两镜对比度问题，已内部修正深色底板/线宽/冗余网格，再原生输出并检查。当前完整2489帧、1080p、30fps、41条单行字幕、沿用已选声音。实际MP4/QC/独审/Hash及Windows审片入口见docs/execution/nl-004-vector-adapter/release-readiness.json；旧失败和首版完整影片均保留，不重生声音或重制21分钟片。

全仓tsc已通过；相关测试、两个Vite构建、worker集成通过；全仓测试套件未在本轮签署。当前依然SOURCE_ONLY候选，不是正式Host prepared/Run/采用。只集中完整样片人审，不逐图问批；真实登记/可信UI授权/Coordinator采用/native ack/重开/改单图/双导出仍待完成。用户paging授权仍有效，任务渲染已退出且无浏览器残留。继承WIP保留。下方为历史记录，不得恢复旧阻塞或旧声音。


最终影片SHA256：0c3a6b62759a2c2919bdca22d2d7a8a18991c5500932ed8941a38980f16b92e7。source_digest：162514511a6b19f845edd27dbf371fe37009ee14dd2bfaeb8d696b031493b3f7。音轨mean=-24.3dB，peak=-4.5dB，完整解码PASS。
