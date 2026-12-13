## 2026-12-04T12:54Z 最新真实观测（同一个任务继续）

上一轮为verified wait，非阻塞。只读观察器 observe-live-native-preview.py 的600秒窗口已正常结束（session84509 exit0），**不是生产任务结束/超时**。原Host1749134与原native renderer1749728都在活着，job9b attempt2 running且lease续期；实际partial从42MB长到72,089,648字节，当前树RSS约1.46GiB，无resource_stop。下一步只读同一Job和guard，不重启/重派。原生全片还没完成/未采用/未导出。

已写 GOAL_REQUIREMENTS_AUDIT.json 明确全目标未完成项，不缩成首章；FULL_FILM_DYNAMIC_REVIEW_MAP.json 按实际最终候选源映射六章8个动态复核窗口，全部NOT_RUN，待实际正式全片后取证，不以作者源页冒充原生。当前没有额外浏览器/模型/渲染并行。最上方本段之后的gen64配置/路径仍有效。

# 当前接续：同一个六章原生预览已恢复，正常入口 generation64

2026-12-04 当前真实 runtime 见 current-native-preview-runtime.json。**原 preview job_9b04130463f5490285a7c7ed9f9d0a76 已由正常 Host 自动领取，attempt2 running**；原完整source3456901... succeeded，原repair Run e047... running，工程 revision5/snapshot2141...不变。不是新版成片已交付。

- 正常入口 `W/tools/launch-personal-v1.sh start` 已真实通过，同unit narralens-personal-5b5a4dedea6aa2eb.service、同DB，generation64 PID1749134，research能力available。源码冻结 **source-candidate-05.json**，当前运行中禁止改生产输入/并行渲染/再派source/随意重启。旧 start-research-host.py 固定source04且不适用本次恢复，不运行。
- **当前资源guard在 W/var/personal-startup/start-nmkFTsa9.txt.resources.jsonl**（正常入口持有）。2GiB/2CPU、disk15/10GiB、cache1.5GiB/256MiB每分保留；授权paging模式计实际MemAvailable+SwapFree，默认严格物理模式不改。正常入口去掉pnpm/tsx CLI包裹，但沿原LauncherSupervisor/flock/Host/NativeRenderer。观测不要打印private token/signedURL。
- 真实恢复证据 observed-preview-resume-02.json / observed-preview-dry-run-02.txt / observed-preview-apply-02.txt。原flock + 全部进程已reaped/消失 + lease更新时间属于该Host并覆盖stop + 无receipt/package/impact + 未耗尽attempt；既有精确CAS同Job requeue，不resetattempt、不重开attention、不改Run/source/revision/审批。35相关测试+tsc03+6资源测试，独审时间绑定问题修后关闭。
- 冷归档完成，idle-archive-summary.json：自身71个闲置派生目录约3.394GB原字节，逐文件tar/Hash验证后删除热副本；原声母带、14原始素材、当前prepared source stage、正式工程/DB/object/snapshot/旧影片保留。早期143包装器退出和helper失败、symlink拒绝均原样留日志；不是把失败报0。符号链接依赖cache visual-backends保持原处。不要重跑已删除路径的归档脚本。
- 原8h精确Run grant expires 2026-12-04T18:19:10Z，先核当前时钟，不回拨/续旧grant。只读运行 `python3 R/repair-run-01/observe-research-stage.py chapters`；等待真实chapter review package。随后按下方已准备的下载/QC/真实UI+Coordinator采用/full export/native reopen/fullAAC+frames验证，以及5场景局部修改再完整输出链继续。代表章已内验，不逐图问用户。
- 最终正式全片验证器的实际首章AAC2秒窗口corr0.99992已过；新增 exact-pts-calibration.json 实际首章frame1800精确PTS抽帧过。均不是全片验证已过。

下方为先前恢复准备及旧运行历史，不覆盖本段。

# 当前紧急接续：资源停止后恢复准备，禁止直接启动Host

2026-12-04：generation63 Host PID1601971已被原监督器以WSL_MEMORY_RESERVE停止，清理无残留；job9b04130463f5490285a7c7ed9f9d0a76仍expired running，未恢复。完整源3456 succeeded；工程r5不变。旧“运行中”如下为历史。

MAIN新增本地tools/reconcile-observed-preview-stop.ts，复用RevisionStore既有精确租约CAS：实际Host flock、合法资源停止日志、已reaped且全部PID消失、续租时间在该Host窗口且覆盖stop、无receipt/package/impact、active Run、未耗尽attempt才可dry-run/--apply。35相关测试/tsc03通过，独审时间绑定问题已关闭。尚未真实dry-run/apply。不得启动Host，否则原recoverBeforeGeneric会置attention。

source-candidate-05.json冻结含正常startup薄修复：直接node加载原launcher；personal research默认开启，通用Host默认未改；原guard纳入正常服务。授权paging明确计实际WSL MemAvailable+SwapFree，默认物理模式不改，RSS/CPU/磁盘/缓存数字不改。旧stop没swap遥测，不能反推旧任务应通过。

archive-idle-derivatives.py正在retry02，独占instance.lock，仅对命名旧预览scratch、历史本项目派生cache、逐Hash双副本已核NL005cache和旧自身临时目录做逐文件冷tar+Hash核验后删除热副本；保留母带、原始14素材、当前prepared source stage、正式工程/objects/DB/evidence。日志archive-idle-derivatives-02.txt；运行句柄83474，查真实进程/receipt再行动，勿重跑覆盖。结束后需要Linux15GiB启动余量。

下一步：archive完成且释放flock→tools/reconcile-observed-preview-stop.ts ROOT 本R/original-research-host-repair-chapters-cold-resources.jsonl job9b 默认dry-run，确认后同一命令--apply→普通tools/launch-personal-v1.sh start（同service/DB，PLAYWRIGHT默认cache可用）。记录source05/gen64实际readback。不得新建Run/Source或重做sample/first。后续按下方baseline完整预览/采用/正式全片/重开/局部修改再完整输出链。任务不是成片已完成，不签V1。

# 当前接续：六章原生预览运行中，整片目标保持

## 目标与写入权

- 已批准使用现有21:43六章研究片验证完整工作流，非最终发布题材。代表章内部验证后连续推进，最终集中人审；不逐图问批、不签V1。
- B=/mnt/c/workSpace/videoWorkLine/Narralens，当前R=B/docs/execution/nl-005-full-film-continuation。W=/mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration，唯一生产writer MAIN。继承巨大WIP保留，不reset/stash/clean/add-all/commit/push。原83秒/旧21分钟/冻结证据都保留。
- 使用原Coordinator、NativeRenderer、OpenFilm，单一原SQLite/Job/时间线。不启第二渲染器、不修改固定vendor。当前无Claude调用。

## 当前真实运行（先确认同一Job，不能重派/重启）

- 原runtime=/home/administrator/.local/state/narralens-v1-personal-film-001，原unit narralens-personal-5b5a4dedea6aa2eb.service，当前generation63，源码source-candidate-04.json。private connection.json含token，严禁打印。
- 工程project_1c03b5f061d647c0be7a5b1949012184；当前正式baseline Run **run-e047a2e3-0c06-4804-87f7-527eba39292d**。真实UI8h精确grant在repair-run-01/formal/actual-run-ui-authorization.json，使用前读实际expires_at。
- **当前执行根是repair-run-01，不能用root/formal旧Run派发。** exact roles/ref在该目录formal/research-input-binding.json。当前full storyboard artifact version2。
- sample preview002c succeeded，1703帧/19cue/原声/全解码过，MAIN看47秒，真实UI+Coordinator采用r4。
- first_chapter preview2fdbe succeeded，5237帧/60cue/原声/全解码过，7张native PNG与MAIN已检查原完整首章逐字节一致；真实UI+Coordinator采用r5，snapshot2141ebafc271a7a67dddc7ba230d668408c0a12648d5cde6f38dd1cee2d75091。
- prefix controller **narralens-nl005-repair-prefix-01.service已完成**，最终state CHAPTERS_SOURCE_TASK_DISPATCHED_ONCE_STOP_FOR_MAIN_OBSERVATION。它不再拥有动作，不能再启动。审计在repair-run-01/prefix-controller.txt /first-to-chapters-controller.json。
- full source Job **job_3456901fb21b4242b37f8f2fc34f88fd succeeded**。full native preview Job **job_9b04130463f5490285a7c7ed9f9d0a76 running**，39095帧/1303.1667秒/43段/448cue/32图解/11喘息段。
- guard **R/original-research-host-repair-chapters-cold-resources.jsonl**。最近RSS约1.6GiB、热cache1,034,411,084bytes；guard仍运行，不声称exit0。每次观察确认当前handle/heartbeat/原生输出文件mtime，不因超时重启。

## 已修且有实际证据的磁盘增长问题

- 原full第一次SourceOnly复制456,496,185bytes/85文件约3秒，guard一分钟增长256MiB门晚32秒在preview时终止。cache-growth-cause-exact.json证明cache增量恰为Assembler source stage，不能用停止时活跃Job类别猜writer；不是ENOMEM。原preview33f8被正常恢复worker置attention，原Run c66ed…经真实APIcancel，证据完整保留。
- 新DraftCopyPacer接copyAsset，逐1MiB先等250ms，无闲置突发额度。3限速+19原NativeDraft IO测试、tsc通过，CODE闭包加入pacer/native-draft-io。源前备份source-before-resource-pacing；窄独审COPY_PACING_REVIEW.md。
- **actual-full-copy-pacing-proof.json**：新full source实际456,647,644bytes完成，最后写入后已观察超过192秒，原guard无growth stop；观测60s内最大sample-pair增长214,084,209bytes。不是所有preview/final复制路径都已限速，不扩大声明。
- 冷归档仅3个cancelled且无adoption_fact的临时source：115文件510,380,189bytes逐成员Hash验证后移除旧热副本，正式author/snapshots/DB/旧片不动。回执cancelled-stage-cold-archive.json；tar位于B/var/nl005-cold-cache。外层143/guard未finished但原child继续完成Hash，保留archive-outer-exit-observation，不造guard0。

## 当前baseline质量与最终局部修正

- repair full已含c03p02真实2026/2040/2050四国同步切年、c03p03/04四国过滤、四公式482/604/689/769与973汇总。实际ztd14图源，geometry/hash证据content-repair-01。原Compiler32通过、browser02实际23前后/逆序截图通过，MAIN看最终2050横轴已不裁切；browser01裁切图保留。CONTENT_REPAIR_REVIEW.md。
- 新增源审发现另外4项作者P2：c02p06三层过晚且缺近远条件；c04p02条件过晚；c05p04阻断过晚；c05p06检查接口过晚。**不再取消baseline**，与USA row411..435→320..344合并进最终局部修改验证。baseline技术采用不是最终艺术/人验通过。
- **final-local-edit-candidate**已生成、生产Compiler32通过，独立源审FINAL_LOCAL_EDIT_REVIEW.md关闭4P2；只有5个full场景变化，另27场景/全部43shots/448cues/原声/source/claim/timing bindings不变，保留人口3处修复。sample/first仅USA一场景变；full5场景变。实际浏览器/编辑后native仍NOT_RUN。
- 不使用root旧local-edit-candidate（它只基于旧full，缺人口修复）。正确生成器build-final-local-edit.py，已经运行、输出目录存在；不要重复生成覆盖。receipt列所有精确帧/问句/新近远状态。
- .agents/skills/narralens-explainer/references/object-state-storytelling.md已固化短语锚点/状态可见区间/真实换年/嵌套SVG裁切经验。skill-creator quick_validate过，不冒称创意或原生验收。

## 下一步：只沿原链，保持重型串行

1. 用repair-run-01/observe-research-stage.py chapters观察Job9b，同guard还在；source Job已succeeded。live期间不改生产源码/输入，不开浏览器或并行重活。
2. full package ready后download-stage-review.py chapters（真实owner HTTP5媒体Hash），media-inspect512MiB/1core、独立空scratch /home/administrator/.cache/narralens-nl005-inspect 下跑check-stage-native-media.py chapters。MAIN实际查看native图，保留已知4作者P2将最终修正的说明；不拿源页代成片。
3. adopt-stage-review-ui.py chapters真实UI+Coordinator采用，预计r6，Run.resume。操作文件一次性已有结果须先实际对账，不重复点。
4. idle冷Host（start-research-host.py唯一新phase，例如baseline-final-cold）保持同DB、source04、预算；新generation/ready/research available核后start-full-film-export.mts一次。原snapshot.render正式1920×1080/30fps，不把960预览当成正式片。
5. observe-full-film-export.py只观测/ready后流式owner下载，文件full-film-export.mp4 Hash对账。待实际baseline delivery Run completed。
6. verify-formal-full-film.py已准备未运行：全39095帧解码、43个实际AAC音频窗口对原始24k母带相关/时移检查、32终态+11关键状态原生抽帧。复用audio_match.py；数学合成信号校验过（不是真实AAC通过），必须实际执行。使用同inspection scratch，派生PCM约63MB，自己的scratch最终删，原WAV保留。必要时先用真实首章AAC标定该检查，不能把音频归因猜成环境。
7. verify-full-film-native-reopen.py已写未运行：绑定chapters-context-after-adoption，真实upstream [data-block-id]:visible指针选择+reload，核fresh native_ack；不是普通桌面冷启动设置验证，不伪造事件。
8. baseline完整交付后，先对final-local-edit-candidate五变更源页做actual browser前后/逆序/关键状态检查。此期间不能并行渲染。
9. **local-edit-run-01目前仅复制helper与seed文件，无Run/授权/生产变更。** prepare-local-edit-run.mts必须在真实baseline full delivery+QC、原Run completed后运行；实际三角色board发新不可变版本，保持原脚本/声音/素材，再新Run精确UI授权，沿sample/first/full既有门完成局部采用与正式完整再输出。无encoded segment cache，不说只编码5场景。新Run中只有5个源场景变，其他27/声音/字幕不变。
10. 编辑后真实full导出、QC、重开与最终独立媒体复核，中文HTML+完整片+Windows路径，停在一次完整六章新版集中人审。不签V1/发布。

## 资源与剩余操作注意

- 重型串行2GiB/2CPU树预算；Windows paging许可保持，不恢复8GB Windows物理reserve。Linuxdisk start15GiB/stop10GiB、WSL start6/stop4、cache1.5GiB/growth256MiB/min不放宽。
- 当前full预计几十分钟到小时级原生渲染，有3h执行预算；旧83秒1080正式job曾约421秒，不能拿视频播放时长当编码耗时。不要因活着但慢就重开。
- 若后续disk15GiB预检不足，可在idle清理**已确认有C creator-inputs与Root/local-assets/objects同Hash副本的NL005预处理重复cache**（约438MiB），先逐项核media-declarations.host_input_copy/registration与原文件Hash，再删精确重复路径并记录。不要整删/home/.../narralens-first-chapter-r3：其中assets447MiB是当前14原始素材来源，fullfilm-source-map明确引用。
- 原失败preview工作区preview-cf4c…仍有约456MB副本/partial；如需清理，先确认对应旧guard的进程组已全清、原Run取消、没有当前工作区引用，按Hash可逆冷归档再删自己的失败scratch。不要摸当前preview或snapshots/正式author。不要在live render并行重型归档。
- normal桌面launcher显式转发research env但默认仍off。最终普通冷重开交付前需在idle最小修复已批准personal research的正常入口设置并测真实入口；不能只靠start-research-host helper env宣称普通桌面冷启通过。改生产后须新freeze/相关检查/独审，不能在当前inflight render改源码。
- voice不重生不变速。原连续母带在reusable-original-master.json，SHA dff10b…1787c；验证器引用该原路径，不能删。448cue是ASR片段内字符插值，不是forced word alignment。没有新事实检索或商业发布授权。

## 独审状态

fullfilm_visual_director：原3项人口源语义关闭；nl004_svg_independent_review：pacer根因精确差分复核、最终5局部源修改关闭。均不等于最终整片/人耳/人验通过。a_media_independent_review旧context无法载入，未启动，不能冒称额外独审。最终实际媒体复核仍待。

## 新增待用验证器与执行准备（尚未运行正式全片）

repair-run-01/verify-formal-full-film.py + audio_match.py已写：真实正式MP4全解码、43段AAC波形对原24k母带相关/单帧偏移/全片漂移检查、43关键原生帧。audio-matcher-diagnostic.json只用合成随机信号验证数学shift/gain/噪音/静音分类，不能写实际AAC已通过。正式文件不存在前不要运行该验证器。

local-edit-run-01已复制当前helpers和final-local-edit-candidate三角色seed，新增prepare-local-edit-run.mts（未运行）。它要求baseline真实full下载+QC、Run completed后，才更新三个既有Storyboard新版本、生成新Scope和Run；先freshUI授权再执行。没有新JobDB/渲染器/时间线。

本轮追加MAIN看原完整首章1/150/173.566秒native PNG，结合前轮36/60/90/120共7帧均确实检查；重复首章7图Hash复用证据因此具备实际看图基础。

全片最近观察仍job9b running，实际private .parts-1605162/part-0.mp4曾103,284,784bytes且mtime仅数秒，见repair-run-01/native-output-liveness.jsonl；这是活性而非完成/进度百分比。RSS约1.83GiB、热cache0.963GiB，无stop；避免因慢重开。
