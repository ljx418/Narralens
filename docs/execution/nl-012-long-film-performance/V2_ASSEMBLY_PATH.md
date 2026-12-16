# NL-012 · 六章长片候选装配

ClaudeCode 在 f6a24e51 定位入口，MAIN 复查了派生文件、帧偏移和脚本边界。仅供候选准备。

## 已有输入

- [六章基线](../chat-to-video-v1/inputs/china-us-2040/full-film-preparation/render-plan.json) 共 14 项资产，六章各 24、29、35、25、27、32 个 clip。[旧映射](../nl-005-full-film-continuation/fullfilm-source-map.json) 为 43 段、172 个背景切片、448 条字幕、30 fps 共 39,095 帧。切片数不代表独立机位数。
- [上一版排期](V2_CACHED_TAKES.json) 的 83 窗使用 80 个编号。保留 F0134 三次和 F0139 两次的实际位置。两组相近机位暂扣 9 镜，按首次出现归章为 8、14、13、9、13、14 镜，离 103 镜各差 6、4、8、6、3、5 镜。仍需全长核对切点。
- [来源页](V2_SOURCE_PAGES.json) 与 [实际取窗](V2_BOUND_WINDOWS.json) 分开核对。旧缓存目录缺失不影响个人工程对象库中的 41 个本地窗。三份重新取得的上游文件用于对照，不覆盖已核对的派生文件。

## 上一版操作及依赖

1. 从仓库根运行 `python3 docs/execution/nl-012-long-film-performance/check-v2-sources.py`，比对输出与取窗记录。脚本只读，要求本机 WSL 素材缓存和对象库。偏移按实际文件计算，路径先展开用户目录。F 系列取 local_file_frames，B1、B5 在原 WebM 分别从第 1196、1099 帧开始。UW-044 使用重封装版从 5.005 秒起。秒制窗应用扩窗后的区间，裁切转为 [X,Y,W,H]，含工作坊三窗。保留慢动作源正常播放速度，不借此推断实际生产节拍。
2. 补齐 25,689 帧连续衬底，其中 4,698 帧无图解。复用和图解不增加独立数。填补后逐段检查无重叠、无空档及语义匹配。现有候选未达此门。
3. 复用 [prepare-source-map.py](../nl-005-full-film-continuation/prepare-source-map.py) 的分段规则。保留章节、音频、对齐和字幕，按章节起点换算全片帧号，给每个候选 slice 绑定 source_key、source_path、source_sha256、source_offset_seconds、duration_frames、crop、legacy_clip_id、legacy_scene_id、paragraph_start_frame。依次验证各段长度、音频摘要和 448 条 cue。隔离候选输出，旧脚本默认写入基线，不可直接覆盖。
4. [prepare-background-assets.py](../nl-005-full-film-continuation/prepare-background-assets.py) 只负责背景派生，核对裁切、缩放、30 fps 与段尾额外一帧。按源登记署名及改动，经 ExplainerSceneCompiler 和 NativeDraftAssembler 生成可编辑候选，仅 ProjectCoordinator 正式写入。沿用 NativeRenderer 验证重开、局改、导出、资源峰值与恢复。禁止将历史 render-full-film.py 当作 V2 最终渲染入口。

本轮只校验输入，未执行装配、采用、重型渲染或人工验收。

## 99 窗候选与复现

[扩展取窗](V2_EXTENDED_WINDOWS.json) 从相同来源另查 41 个时段，入选 16 个。为合并四个极短空档，在各自段内平移五个旧窗与一个新增窗 EX-26 共六个窗口，各 1 至 12 帧，原始偏移不变。99 窗共 96 个编号，按原相近机位暂扣 9 镜。各章暂计 10、18、21、9、13、16 镜。第二、三章达到排期目标，仍需逐镜核实独立性。

从仓库根执行以下只读命令，省略 --bindings 可复测上一版。

```bash
p=docs/execution/nl-012-long-film-performance
python3 "$p/plan-v2-backgrounds.py" --bindings "$p/V2_EXTENDED_WINDOWS.json" > /tmp/narralens-background-candidate.json
```

[复核摘要](V2_BACKGROUND_CHECK.json) 记录 43 段、39,095 帧。原位绑定 14,846 帧，另 24,249 帧通过 183 个同章复用切片试排。无空档、重叠或相邻同编号，最短 28 帧。58 对相邻切片来自同文件，需检查画面跳接。复用仅为占位，尤其要复查无图解的 4,698 帧。按段检查旁白语义、署名和裁切后再走上文第 3、4 步。Wikimedia 连续两次限流，暂停同路径重试。当前未采用、未渲染。

## 更新至 115 窗候选

[最新取窗](V2_ADDITIONAL_WINDOWS.json) 继承上述版本。以已有带来源的缓存为准，检查另外 66 个时段，入选 16 个。ClaudeCode 建议的旧对象未加入，原片时间码不能直接套在剪辑文件上。例如 7c85f1c5 只有 316 帧，历史台账已记录天际线属于相同意图簇。不得重复计入。参考 [旧候选表](evidence/shot_candidate_list_t2.json)。

复现上文命令时改传 V2_ADDITIONAL_WINDOWS.json。[新版排期](V2_ADDITIONAL_CHECK.json) 共 112 个编号，沿用此前相近机位暂扣 9 镜，预估 103。原位 16,063 帧，试排复用 23,032 帧。独立性、旁白匹配和权利范围待复核。[读源实测](V2_MEDIA_PROBE.json) 298 个切片均能解码首中尾，其中有 73 次抽样摘要重复，不能用摘要数代替机位计数。六章 31,276,000 个采样和 448 条字幕与基线相符。未执行正式工程、全片渲染或故障注入。

## 118 窗修订候选

独审 ctx_8c5c6381feac（msg_8f91ad886567）对 b52696d7 仅确认离线排期可复现，未认可 103 镜或正式运行。旧权利表 79 窗，版本页覆盖 83 窗，后续使用相同来源的增量未逐窗关联。此次以 [完整映射](V2_WINDOW_PROVENANCE.json) 覆盖 118 个取窗和 182 个复用切片，按编号、摘要、起帧定位。117 个编号与文件组合中 F0139 使用两次，F0134 三个文件同上游。机位分组单独计算，115 个编号合并为 103 组。每组按第一次出场归章。

在上文命令传入 [修订取窗](V2_RECONCILED_WINDOWS.json)。[排期](V2_RECONCILED_CHECK.json) 中 16,193 帧原位、22,902 帧复用。[重取首中尾](V2_RECONCILED_PROBE.json) 全部成功，原位三帧组合两两比较 6,903 组，无完全相同项。三组相近构图合并后由 BX-01、04、05 补入设备操作、公共服务和办公反馈示意。均不得当作旁白所述国家、事件的实地记录。未验证最终成片。仍需独立复核。

## 原生镜头性能候选

独审 msg_af266358a45c 仅认可 f200cfa2 的离线装配。后续 [核对表](V2_SHOT_PLAN_CHECK.json) 列出 39 个增量窗对应文件、同组 45 对首中尾差值、镜头边界和逐镜来源页索引。来源索引从零开始，指向 V2_WINDOW_PROVENANCE.json 的 pages。第 7、14、18 页分别影响 13、3、21 镜，合计去重 33 镜。待审提示不构成授权。不得沿用旧脚本中的商业授权默认值或旧工作树路径。

从主目录 WSL 运行，需有本机六章基线、源缓存和对象库。初次可在最后一行追加 `--chapter c01`，随后去掉该参数复用首章并合并六章 PCM。先确认新日志路径没有被占用。

```bash
p=docs/execution/nl-012-long-film-performance
cache="$HOME/.cache/narralens-nl012-v2-shots"
mkdir -p "$cache"
python3 "$p/build-v2-shot-plan.py" > "$cache/plan.json"
node_modules/.bin/tsx "$p/check-v2-shot-plan.mts" "$cache/plan.json"
python3 tools/run-resource-bounded.py --cache "$cache" --log "$cache/guard-$(date +%s).jsonl" --profile media-edit --allow-windows-paging --observe-cache-disk-only -- python3 "$p/prepare-v2-shots.py" --plan "$cache/plan.json" --cache "$cache"
```

每个机位组首次出现时切入，23 个过渡镜头不计入 103 组。分镜保留原 43 段和 448 条字幕。仅五场图解完整保留原镜时长，另 27 场跨新切点，未纳入性能候选。旧版素材及图解不变。22,902 帧复用中 3,033 帧有图解，19,869 帧无图解。该版本不评判画面优化。

ClaudeCode 回执 msg_98a46270a18b 与 msg_96cda2447fc6 分别对应隔离预处理和入口核查。下一步先核对各源权利、署名、改动和旁白用途。经 local-assets.import 登记后用真实 ID 替换 pending 占位，核对 126 视频与一条等长旁白。planNativeDraft 要求字幕覆盖各段正文，图解绑定音轨及字幕摘要。只有 ProjectCoordinator 能写正式工程。不得重用 NL-011 R6。长片性能、导出和恢复尚未实测。

以下为换源前历史测算，勿套用到修订 4。按来源页排除后重新去重。若仅排除 [Cork 航拍](https://commons.wikimedia.org/wiki/File:Aerial_views_of_a_container_terminal_at_the_Port_of_Cork,_Cork,_Ireland.webm)，剩 94 组，离 103 差 9 组。若三页全部排除，剩 88 组，差 15 组。以上为备选测算，不能将涉及的 33 镜全数扣作独立机位。两条 USDA 原始页的检查见 V2_SOURCE_PAGES.json。Cork 页面仍提示外站许可待核，先找原始许可或可替代素材。

## 替换 Cork 后的当前输入

[九组换源与逐镜摘要](V2_PORT_REPLACEMENTS.json) 使用六个原视频。依据各页所列作者和许可保留源链接，记录裁切、静音与缩放。莱茵河段保留 Raimond Spekking 署名，源片尾为 CC BY-SA 3.0，文件页许可区为 4.0，交付前需核对版本。未采用授权不明确的 Cork。两条 USDA 原始标记见 V2_SOURCE_PAGES.json，仍保留 Commons 待审提示。

在上节生成计划的步骤使用以下命令，后续验证与预处理不变。仅使用空缓存或已匹配新摘要的缓存，旧输入输出须先分开保留。

```bash
set -o pipefail
python3 "$p/build-v2-shot-plan.py" | python3 "$p/apply-port-replacements.py" > "$cache/plan.json"
```

首中尾及切点检查仅支持选窗。港口货轮、堆场、码头机械和航道画面均为示意。第 3 章人口约束段用航运画面作过渡，语义关联较弱。换源前核对表见提交 0cde86dd，现行核对表已按换源表刷新。正式登记需依据逐镜来源键关联原页。未发起采用或发布。

## 登记准备复核

独审 msg_a0e088e333d3 复现换源后的计划摘要，允许准备隔离登记。MAIN 复核四段 Opening 的切点和首中尾，见现行核对表 opening。新增旧源摘要拒绝检查，改名反例被拦截，正常输入仍逐字节一致。原独审按原位统计 USDA 六窗，计入复用后涉及 16 个镜头。

[登记前核对](V2_IMPORT_PREFLIGHT.json) 保留来源署名及旁白历史授权边界。运行 `node_modules/.bin/tsx docs/execution/nl-012-long-film-performance/check-import-preflight.mts` 可复核 126 份候选文字通过 RegistrationRequest 格式校验，最长 785 字符，超长反例均拒绝。真实登记由 Host 的 AssetInventory.importAsset 经 UI 会话执行，候选标识有效期 15 分钟，每页最多 64 项。不得拿离线标识提交，不得将检查结果写作授权。

### 三阶段离线入库准备

[本次核对结果](V2_RESEARCH_INTAKE_CHECK.json) 使用换源后的计划。已准备本机派生缓存时运行以下命令，输出含本机路径，仅留本地。

```bash
set -eo pipefail
p=docs/execution/nl-012-long-film-performance
out=$(mktemp -d)
python3 "$p/build-v2-shot-plan.py" | python3 "$p/apply-port-replacements.py" > "$out/plan.json"
python3 "$p/prepare-research-prefixes.py"
python3 "$p/prepare-local-import.py" --self-test
python3 "$p/prepare-local-import.py" > "$out/inventory.json"
node_modules/.bin/tsx "$p/prepare-research-stages.mts" "$out/plan.json" > "$out/stages.json"
node_modules/.bin/tsx "$p/check-import-preflight.mts" "$out/inventory.json" "$out/stages.json" > "$out/declarations.json"
```

126 段视频与三份旁白共 129 项。ResearchBrief 可容纳 128 镜加三份音频，ShortFilmBrief 仍限 64。样片和首章复用全片前缀，图解按各自音轨及字幕摘要校验。仅供个人本地审片准备。真实登记时用 UI 颁发的候选标识，依据摘要关联返回的真实资产，替换分镜占位符，逐阶段核对后再装配。离线声明不证明权利、登记成功或独立机位数量。

### 登记与装配边界（29da91c2）

本轮单独批准的合同差异仅为研究片本地素材上限 64 → 131。对照旧快照前先断言实际为 131。三阶段复算时，来源字段改用无查询串的文件页，署名逐项保留 oldid 精确链接。声明摘要按原序删除每条 path，保留其他字段，以 UTF-8、键排序、紧凑 JSON、中文不转义计算 SHA-256。

登记和装配是两次不同检查。登记会保留 unknown 和 restricted，原生装配要求每项已确认适用，即使个人模板也只豁免商用条件。107 份 unknown、22 份 restricted 中包括三个本人旁白。先核实逐源用途，再决定登记，不能批量改为 cleared。首批 64、次批 64、末批 1，按实取候选和清单游标，恢复时先查已登记结果。

### 三页登记与恢复核对

[本地审片来源与镜头索引](V2_LOCAL_REVIEW_SOURCES.json) 将 126 镜归并到 26 个版本页。两条 USDA 原站有公有领域标记，Commons 待核，涉及 16 镜。莱茵河条目有两个版本说明，涉及 4 镜。交集 1 镜，共 19 镜。原有三份本人音轨与 NL-005 同片登记回执逐字节对应，许可仅为本人本地审片。原报告的 129 项状态均为候选初值，不能据此断言缺 129 份授权。没有向新库写入任何声明。

接上节命令。前两条只读取文件，第三条输出待核清单。给定真实清单时追加 `--inventory "$out/inventory-all.json" --project-id "$project"`。先按 Host 游标取齐同项目所有页，合并 items 并保留末页的空 cursor_next。候选过期先重取，已核对的条目不重新登记。输出 review_queue 只提示尚缺项，执行状态针对装配。不得把历史 project_id 用作新工程身份。

```bash
python3 "$p/check-local-review.py" "$out/declarations.json" | cmp - "$p/V2_LOCAL_REVIEW_SOURCES.json"
python3 "$p/prepare-registration-batch.py" --self-test
python3 "$p/prepare-registration-batch.py" --declarations "$out/declarations.json" > "$out/batch.json"
```

MAIN 以现有 WAV 和历史请求重放，三份均匹配；同标签改状态均拒绝。脚本自测 11/11，候选 64、64、1，无文件缺失或名称碰撞。local-assets-host.test.ts 旧外层 143 未用于判定，单线程重跑 24/24，Vitest 与外层退出均为 0。测试只覆盖诊断工程，未执行本片真实登记。

## 隔离工程实测

[登记与运行证据](V2_ISOLATED_INTAKE.json) 记录本机非商业审片，保留原冻结表与来源提示。工作台先登记 1 项，再送含该项的 110 项，跳过已存记录，新增 109 项。核对两条 USDA 原页及莱茵河作者声明后，再登记 19 项。最终清单按 64、64、1 读回。署名、版本提示、授权范围均随工程保留。未批准发布。

复查时只读同一工程。通过 Host 的 asset-inventory 取完整清单，按前节命令核对。登记工具 register-reviewed-ui.py 的 --static-check 仅核对候选，实际提交前再次读取 Host。出现未确认的提交记录时先核对原请求，禁止重发。独立审查的 a4a917ff 仅覆盖登记前准备。

```bash
python3 "$p/prepare-stage-inputs.py" --stages "$out/stages.json" --reconciled "$out/reconciled.json" > "$out/bound.json"
```

用 MATCHED 的 declaration_key 连接真实 asset_id 与暂存材料摘要。用 voice-阶段名匹配音轨，拒绝错音轨及漏项。offline_reference_preview 仅预览摘要。实际 artifact.put 返回的六个引用才用于 workflow.run.prepare。三阶段按 sample、first_chapter、chapters 顺序在同一工程运行。逐项比对审片包五份下载、全帧解码、音轨摘要、单行 VTT，再经工作台与 Coordinator 内部技术采用。不能替代人工初验。

## 六章修订 4 与初验

六章修订 4 已导出 1080p，39095 帧，448 条单行字幕，Host 质检通过。冷重开后下载摘要一致。初验可开始。103 个首用组扣除 4 组连续机位后至多 99 组，另保留 7 组争议，按 92 组排期。19 镜保留来源提示。长片新任务再导出及人工签收未完成。研究片按 NL-010 不适用封面。 [交付与资源](V2_ISOLATED_INTAKE.json) · [独审边界](V2_TRIAL_REVIEW.json)

前两次触限均已结算，撤回编码试改。127 个文件 498956254 字节的同输入摘要基准，摘要一致，独立进程峰值 570768 → 117324 KiB。第三次通过内存门，完整视频检测耗时 141.774 秒超旧限 120 秒。按时长延展至最多 900 秒，保留全量检查，第四次通过。进程树 RSS 为采样值，缓存只计 projects-tasks，磁盘余量为全卷，计时按首末 Job 观察。

先按初验页核对成片与原生工程。保留修订 4，不重发已完成任务。后续另建受控修改与再导出操作。

[重开实测与隔离回归](V2_REV4_COLD_OPEN.json) · 47aebd6e 重开实测首句字幕约 38 秒，再入约 24 秒。缓存回归已通过。读取 182 项、进程控制 127 项、Python 76 项，含真实绘制和过期拒绝。从本地已登记来源补查独立机位，按 100 组缺 8，按 103 组缺 11。保留修订 4，长片修改与再导出仅在获准副本上验证。

[缓存修复与验证](V2_CACHE_SETTLEMENT.json) · 0a337909 修复生产代码，85c74c5e 仅调整两个测试的等待时间。

## 修订 4 独立机位复查

[复查记录](V2_TAKE_AUDIT.json) · 103 个首用组扣除 4 组连续机位后至多 99 组，另保留 7 组争议，按 92 组排期。19 镜保留来源提示。从本地已登记来源补查独立机位，按 100 组缺 8，按 103 组缺 11。家用审片目录的镜头核对.html 保留原 30 个定位，新增 20 个按钮覆盖 19 个不同争议段，索引 72 跨两行。只读快照复查时将 snapshot 设为快照哈希目录。

```bash
p=docs/execution/nl-012-long-film-performance
python3 "$p/build-v2-shot-plan.py" | python3 "$p/apply-port-replacements.py" | python3 "$p/check-rev4-takes.py" "$snapshot"
```

## 独立试用副本

[本轮证据](V2_TRIAL_CHANGE.json) · [人工入口](../../process/V2_ACCEPTANCE_PREVIEW.html)。原片和副本项目 ID 不同，均为修订 4。副本内的分镜 v1 → v2 仅修改第三章底色。12 段素材替换在两版分镜之前完成。

长片开始前，在 Host 相同环境下核对 OpenFilm 所需的完整 Chromium 及 headless shell。只测截图会遗漏断点身份依赖。失败时先修正匹配版本，再检查原任务、快照、授权及 retry_failed_step。不要清除断点或重放已成功的操作。

```bash
node --input-type=module -e "import {nativeRuntimeIdentity} from './src/host/render/native-render-checkpoints.mjs'; nativeRuntimeIdentity('vendor/openfilm')"
node -e "require('./vendor/openfilm/packages/openfilm/node_modules/playwright-core').chromium.launch().then(async b=>{try{await(await b.newPage()).screenshot()}finally{await b.close()}})"
```
