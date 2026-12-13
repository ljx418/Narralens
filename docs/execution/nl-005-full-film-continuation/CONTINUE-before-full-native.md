# 当前接续点：完整首章真实原生预览在跑（不是人验停点）

- active goal 保持：最终是新版约21分钟六章完整片集中审片、正式采用/完整导出/重开/局部修改再输出，中文HTML与Windows路径，不签V1。
- B=canonical Narralens；W=Narralens-agents/main-integration唯一生产writer。保留继承WIP，勿reset/stash/add-all/commit/push。
- 43clean背景与三种语音长度共46素材已通过原工作台逐项登记，Hash/bytes/frames全部核；原片连续PCM母带SHA dff10b5782c27619f0c9a221c1543c7b0eb053c77cb4c7161b0456480841787c精确复用，无新TTS/变速。
- 43paragraph/180句/39095帧/448单行cues。实际生产合同max32图解，依既有导演表11喘息段只实拍+字幕；余32个可编辑ExplainerScene全部生产Compiler+实际浏览器正逆seek验证。原43场景未编译作者稿与失败日志保留；没有放宽schema。
- DataMagic首章、ztd首章与新增实际ztd6张人口/抚养比/敏感性SVG；其余明确Lucide源路径+项目作者物件编排，不冒称上游场景引擎执行。所有CSV数据/path几何保留。许可去重全文在scene-c01-p04及候选LICENSES，首章旧ztd复合源也保留全文。
- 独立AUTHOR_SCENE_REVIEW_v2关闭标签重叠P2；UI_RESEARCH_AUTH_ENTRY_REVIEW关闭实际UI客户端仅短片白名单错配。90 UI相关测试、tsc、M5 build通过。旧timeout、旧bundle不匹配、初次intake style摘要错误、过长relay ID和外层shell143/guard child0差异均保留，不改绿。
- source-candidate-03.json是实际已加载源码；真实served panel03与dist逐字节一致。实际8h Run grant已通过原UI产生，formal/actual-run-ui-authorization.json，精确绑定scope。不要再点授权或重建Run。
- 原Host/DB相同，当前generation58，原owned unit narralens-personal-5b5a4dedea6aa2eb；当前guard original-research-host-first-chapter-cold-resources.jsonl。不能在在途job时重启/改生产输入。
- 新正式研究工程 project_1c03b5f061d647c0be7a5b1949012184；Run run-c66ed814-27ae-455a-be72-c56eedaf210c；formal/prepared-research-run.json和research-input-binding.json含精确三角色ref。旧83秒工程保留，没有覆盖。
- sample真实Source Job job_24813dc57128466281d22b20b91facb1及preview job_52c621d8b1c345eb98e440b655ec2b0f已succeeded。五份owner HTTP媒体下载Hash匹配；1703帧960x540全部解码、19单行字幕文本和原声WAV SHA匹配。MAIN实际看native20/47/55秒，未声称听审。
- sample实际UI批准 + Coordinator apply，当前研究工程revision2，snapshot f114a90099f997766825f4382a31db28bcd6c53646c37d7c8f537f77c30b5e15，Run.resume回running。不是人类质量签署。
- 正在完整first_chapter：Source Job job_31f99a208b2d4b05b26b701fb3832175已succeeded；preview Job job_50aa7bbd61d54a6aac87d470b4255bf1最后实际context显示running。精确5237帧/174.5667秒。先用 observe-research-stage.py first_chapter 观察同一Job/Run，别重复派发。start-first-chapter.txt/first_chapter-observations.jsonl记录。
- 完成首章后：observe脚本保存review-package；download-stage-review.py first_chapter通过实际owner HTTP下载；check-stage-native-media.py first_chapter必须在独立空inspection cache /home/administrator/.cache/narralens-nl005-inspect 与media-inspect512MiB/1核下跑（不要把457MB只读全片资产输入目录当128MB检查scratch，旧CACHE_SIZE_LIMIT预检保留）。检查native图像后 adopt-stage-review-ui.py first_chapter真实UI批准/Coordinator应用/Run.resume。
- 然后新scope角色 chapters，一次派发现有start-research-stage.mts chapters。NativeRenderer/项目DB/时间线仍唯一。每次重活串行，关闭拥有的UI浏览器；必要cold Host只在全DB无queued/running/cancel_requested时，用start-research-host.py新的phase；它沿同DB/guard/explicit research env，不得复用旧结果文件。
- 局部修改验证项 LOCAL_EDIT_TARGET.json：实际native样片的USA row reveal411帧晚于数字cue结束约1.3s。最终须改为cue内字符插值约320帧、end344（固定24帧揭示），不是精确词级对齐；这是有意义的局部图解时序修改，不重生配音。要保持sample/first/full前缀语义一致，相关三个immutable board都需正确更新，保留baseline影片与旧Ref。其他字幕/语音/素材不改。不要在原在途Run中篡改既有Refs/文件来伪造。
- 当前仅sample技术闭环，首章运行；还没有六章新版正式MP4/整片采用/正式导出/重开修改再输出/最终独审/HTML人验；不能将32源页或短样本代替这些。
- normal桌面launcher虽已显式转发research env但默认仍off；最终冷重开交付前沿真实入口保持本次批准research设置并测试，不能只靠helper环境冒称普通冷启动通过。无需现在打断在途首章改这个。
- 该轮实际进展充分，非重复原地等待；不要重开研究或重跑已过重套件，直接继续真实首章→六章链路。人验只停在完整六章新版集中审阅。

## 本轮新增：局部编辑候选已实际编译

- local-edit-candidate/candidate-receipt.json与三个角色board已生成并通过原Compiler；仅USA start/end 411..435→320..344。其余字段恢复后严格deepEqual，未发布、不修改原在途Run。build-local-timing-edit.mts 是一次性生成器，输出目录已存在，别无谓重跑。独立窄复核已派给nl004_svg_independent_review。
- first_chapter仍是同一真实preview Job job_50aa7bbd61d54a6aac87d470b4255bf1、attempt1；09:54:26Z heartbeat有效。原只读DB时间观察render-timing-observation-01.json：sample完整preview+packaging约196秒；首章仍running，不用时间外推冒充完成。
- 先读取原Job和guard；完成后直接按上述download/check/adopt，推进chapters。无需恢复或重建已完成sample/工程/Run/资产/授权。

## 最新：六章真实预览已启动

首章5237帧/60单行字幕/声音Hash/全解码通过，实际看36/60/90/120秒原生帧。真实UI+Coordinator采用revision3，browser已关闭。闲置原Host沿同DB正常冷重启generation59，research ready。chapters source job_1f9de3427cb64b63a0002e58e9eab856 succeeded；preview job_33f8a1319dbd4b6fa20b121b2327838d running，39095帧。当前guard original-research-host-chapters-cold-resources.jsonl。直接观察同Job，不重复派发或重启；完成后download/check/adopt chapters，再正式全片导出。

## 最新权威：首次整片被cache增长保护终止，候选已修，待新Run执行

原chapters Job33f8被guard在8522.6因CACHE_GROWTH_LIMIT终止，cleanup remaining_owned=[]；cache-growth-cause-exact.json证明456,496,185字节=Assembler source stage85文件，写完32秒后触发滚动门，不是ENOMEM。原Host同DB正常恢复generation60，原worker将preview attention，原Run经API正常cancel；旧Job/事件/Refs/日志都保留。

已加DraftCopyPacer每1MiB等待250ms，无闲置突发额度；copyAsset真实接线，cap闭包；3限速+19 NativeDraft IO测试及tsc通过，独立审查纠正其初始activeJob即writer推断，确认覆盖精确差分根因。source-candidate-04已加载gen60；helper已允许仅此guard已清理/租约过期时正常恢复，不SQL写。真实限速完整stage还未验证。

独审发现c03-p02/p03/p04三处内容问题，一并修入content-repair-01；实际ztd14张图源，四国dependency100行、公式482/604/689/769/973汇总，2026/2040/2050在0/750/989同步切年。原声音/素材/cues/shots不变，sample与first board原字节不变。生产Compiler32场景通过；browser01正逆通过但MAIN实际看到横轴裁切，已扩age视口360与height310，修后browser02待跑。只读导演独审源语义已关闭三项，未签最终图像或成片。

repair-run-01/formal/prepared-research-run.json：run-e047a2e3-0c06-4804-87f7-527eba39292d，同project，full storyboard artifact版本2；ready未授权。该子目录是当前后续helpers的执行根，包含其独立formal receipts，meta前缀repair01避免原任务幂等键冲突。不要使用root旧Run helpers派发新任务！原Run不能resume。

正在archive-cancelled-stage-cache.py，只针对cancelled-cache-eligibility.json中三个已取消且无任何created_adoption_fact的临时source。先限速4MiB/s冷tar到B/var/nl005-cold-cache，逐成员Hash校验后才移除原临时副本；DB/正式author/snapshots/旧片/证据均不变。当前session79753，log archive-cancelled-stage-04.txt /resources-04.jsonl。前三次仅前置失败（cache目录未建、表名错误、已取消但曾采用不应归档），未删源码；已改为先读真实schema/库存清单筛选而非猜测。不可重复派发，观察session/receipt。

先完成冷归档/修后browser02，之后repair-run-01/authorize-research-run-ui.py真实授权，再start-research-stage.mts sample/first_chapter/chapters逐真实闭环。新Run重新走已有门，不能冒称复用旧Run的人审。最终full export helper已写，未运行。局部USA时序改仍需新full baseline后验证；旧local-edit-candidate基于旧full board，届时必须从repair Run最终board重新生成以保留人口三处修正。

## 最新：修后Run已实际授权并启动sample预览

冷归档已完成：cancelled-stage-cold-archive.json列115文件510,380,189字节，逐tar成员Hash验证，再移除三个已取消且无adoption_fact的临时source；正式author/snapshots/旧片/日志/DB不变。archive外层exec143/guard未写finished记录，但精确child继续完成，有完整Hash回执；保留archive-outer-exit-observation.json，不能写guard0。不要重复归档。原热cache降约498MB。

content-repair-browser-02实际23截图正逆seek通过、safe flags0；MAIN已查看最终2050四国图，横轴标签不再裁切。上一browser01裁切图仍保留，不冒称修前全好。

repair-run-01 actual UI授权已完成，scope精确匹配8h，浏览器关闭。原Host冷起generation61（runtime-ready-sample-cold.json），sourcefreeze04不变；当前guard root/original-research-host-repair-sample-cold-resources.jsonl。repair-run-01/start-sample.txt已派发一次，source succeeded，实际preview job_002c8255dd694839aeb8ba1041526e3f running。先观察此Job，完成后repair-run-01/download-stage-review.py sample、check-stage-native-media.py sample、adopt-stage-review-ui.py sample，继续first_chapter/chapters；不要用root旧formal目录。

repair-run-01/observe-full-film-export.py已写，只观测原delivery Job并流式owner HTTP下载Hash校验，不能在未full采用前启动。局部edit候选需以该repair正式full board为基线新生成；旧root local-edit-candidate未含人口修正。最终目标仍六章新版全片人验，而非本轮小样片停点。

## 最新：修后小样片已采用，完整首章在跑；有唯一持久接续控制器

repair-run-01样片Job002c已succeeded，五媒体HTTP Hash匹配，1703全帧/19单行cues/原声Hash通过；MAIN实际看47秒图。真实UI+Coordinator采用r4、Run running、browser关闭。

原Host闲置冷起generation62，guard original-research-host-repair-first-chapter-cold-resources.jsonl。first_chapter source job_90fd832664424014b16a54dc732e3657 succeeded；preview job_2fdbe6dbc4044d41bd6cd5827a7f9b3e running。

为了避免短shell中断/忙轮询，已经启动唯一systemd operational controller narralens-nl005-repair-prefix-01.service。看repair-run-01/first-to-chapters-controller.json 与prefix-controller.txt，不得手工并发下载/采用/派发！其过程：观察同first Job，完成后下载/原native检查；7张PNG必须与MAIN已看原完整首章逐字节相等，否则停止交MAIN看图；全部一致才真实UI+Coordinator采用；原Host正常冷起repair-chapters-cold，真实ready后只派发一次chapters并结束控制器。不是第二工作流/Job库，仅已有脚本的有界运行接续；遇未知停止，不循环重派。每个重helper仍原资源guard，控制器unit另2G/2CPU上限。

MAIN接着观察控制器，若已派发chapters，观察repair-run-01/observe-research-stage.py chapters和新guard original-research-host-repair-chapters-cold-resources.jsonl。六章内容变化需MAIN实际看native图，控制器不会采用full。

已准备repair-run-01/verify-full-film-native-reopen.py（尚未运行）：从真实chapters-context-after-adoption绑定revision/snapshot/source，经实际upstream [data-block-id]:visible 指针选择及reload，核fresh native_ack；不伪造事件、不把它当普通桌面冷启动配置验证。Full final export/observer helpers也已写未运行。
