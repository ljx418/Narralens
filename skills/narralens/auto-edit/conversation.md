# 对话编导入口 · 单个 Agent

用户谈气质、配色、插画、剪辑速度或参考片时，读[个人创作风格](quality-direction.md#style)，把原话转成这部片的可撤销候选。

任意授权目录用 [单人操作手册](operating-manual.md#solo) 的 direct.py folder。当前 Agent 整理意图和选集，可带 HTML 或直接试排。作者无需操作命令。


在本机仓库根使用当前 Agent。可将只读素材工具配置为 stdio 命令 `node skills/narralens/auto-edit/materials.mjs`，工作目录为仓库根。没有 MCP 时按操作手册走离线候选。

仅当作者选用 Codex 时，可在 Narralens 根目录打开 start-narralens-chat.cmd，或在 WSL 仓库根运行 `bash skills/narralens/auto-edit/start-codex.sh`。使用现有 Codex 登录，只为当次进程启用 narralens_materials，未改全局设置。Windows 默认指定 Ubuntu-24.04，可用 NARRALENS_DISTRO 指定已装依赖的发行版。启动器不自动开正式 Host。

## 无需填写表单

用户可以直接说「看看我有哪些素材，能不能做一期从炭火声音开始的短片？」。先按本文件协作。不要要求用户导出 JSON 或先写大纲。仅在用户需要看画面或精确定位时给出本地播放器入口。语音与时间标注工具见 [可选共创页](reaction.html) 及 [交接](reaction.md)。普通对话可直接补充「保留前一条原声，画面换成第二个候选」。

1. 先发现 material_candidates。无参或 limit=1 读取授权缓存范围、覆盖和标签分布。按 collection=food 或 travel，purpose=食物细节、制作过程、环境交代、移动过渡、空镜候选、人物观察查询。默认最多 6 个采样点，按 next 分页。只取需要的证据，同一视频的多个采样点不得说成多条原片。若未发现工具，先用已授权选集的离线候选命令或请求本机工具能力，不直接读取私人索引或绕过 Host。
2. 每次先回「有哪些材料、可尝试的故事、依据与不确定处」。用 ref 与 at_s 定位。当前为上一轮 Florence 采样标签和简单英文关键词，只有点位，没有事件起止或可靠音频内容。标签是创作线索，音轨存在不证明录到炭火或人声。禁止凭模型推断地点、人物、评价与完整时间顺序。禁止将原片、缩略图、音频、原始描述或私人转写塞入对话。
3. 给创作者主动建议。先提一项有依据的开场、一个反方向和最值得补的问题。素材充分且进入提案时扩展到 3–6 案。对方说「第二个」时回显方案名和锁定项。追问只限会改变剪法的信息，已确认项不重复询问。每轮明确本轮改动、保留项与待核项。
4. 正式操作回到上级 Skill 的权限与工具发现流程。此工具只读旧缓存，没有导出、授权、自动写入或跨会话记忆能力。未经核对完整摘要、时间区间与权利，不用缓存编号直接剪辑。能力未接通时给出有证据的提案和未执行项，不能说已经剪好。
5. Agent 在本地执行不保证模型离线。允许进入模型的只含获准的匿名粗标签、技术计数和用户主动提供的非敏感表达。严格离线场景先换本地推理。禁止开放公网端口或默认打通云端连接器。此读取器仅用于两组既有数据，后续由 LVW 选集与 Narralens 现有 MCP 接替，不创建另一套素材库。

## 意图确认时先做剪前选材 · NL-022

在提案前问清「想让谁看到什么、哪些一定要留下、哪些不能用、照片有没有指定用途」。用户已说明的不用再问。先汇报抽样范围、可用区间、疑似废片及照片数量，允许仅核例外，也可逐条指定。例「food-1 去头两秒、去尾三秒，food-2 整段不用，food-5 做全屏」。先核源总时长，再把尾部扣除值换算成绝对出点。明确保留现场声还是静音，默认连续保留底片声音。人工指定与硬锁冲突先说明，不擅改。

- 在仓库根执行 `python3 -B skills/narralens/auto-edit/screen_media.py` 和 `python3 -B skills/narralens/auto-edit/select_media.py`。仅处理本机 NL-019 两个授权索引。需本地 OpenCV、NumPy、Pillow。首次运行先完成两组扫描。视频最多七点，黑白场、清晰度与短段仅作提示，异常边界取相邻采样中点。长片内部、抖动、误拍、隐私或内容不合适需另看片，不保证逐帧覆盖。照片支持静态 JPEG、MPO 主图、PNG、WebP。重名可能是配对照。原图与音视频不上传，预览只留本地。
- 本地页 `var/main-transfer/NL-022/review.html` 支持打开原件和下载选择。导入时运行 `python3 -B skills/narralens/auto-edit/select_media.py --decisions <本机文件>`。自然语言同样生成增量映射，每项形如 `{"food-1":{"action":"trim","start":2,"end":62.331933,"sample":"本地索引对应采样摘要"}}`。在本地脚本取摘要，禁止向模型传私人索引。keep 恢复整段，exclude 跳过，reset 恢复机器建议。仅按用户指定记人工意见。留存上一版选择与回执。采样签名不替代正式全量校验。
- 用 material_candidates 查通过项，限制整段在 [start_s,end_s) 内。kind=image 单查照片，禁止将照片的容器时长当展示时长。先决定照片用途，再选手法。细节补证可画中画，场景节点可全幅硬切，竖图优先保全主体并留边。避开字幕和主要动作。同名照默认待核。无合适照片可以不用。记录编号、位置、开始与停留、底声处理。原生演示 `node_modules/.bin/tsx skills/narralens/auto-edit/photo-insert.ts photo-new food-0 food-5` 仅在现有美食代理、筛选通过且新目录不存在时运行，遵照资源守卫。旅行样片已出，其他画幅按素材单独试排。

### NL-022 · 从取舍到候选

1. 初筛后在资源守卫下串行运行 `python3 -B skills/narralens/auto-edit/quality_pass.py`，再运行 select_media.py 刷新本机页。quality.json 的近似、内部异常和音频抽检只提示复核。部分覆盖不能当作干净。没有人工覆盖时沿用 selection.json 的可选区间。保留采样版本和排除理由。
2. 先复述观众、记忆点、不可用内容及必须出现的画面。区分用户原话、机器推断、可撤销试剪。询问会改变剪法的一两个问题。纪念照可只归档。自定风格或参考片拆成镜头长度、构图、停顿、声音、转场及反例，按可用区间给出不同叙事路线。选材变化后重算大纲。
3. 通过选材页或聊天确认变更。保留项可加 required，视频可加 mute，照片可加 purpose 与 style（full、push、pip）。区间单位秒，单条只支持一个连续区间。静音只作用于指定镜头。冲突先改提案，不得静默放宽筛选。导出意见后交本机 CLI 导入，不能直接写工程。
4. 复制 studio 下对应版本的 edit.json 到新草案。slot 从 1 起对应已验版本镜位，offset、frames 与照片 at、frames 均为 30 fps 整数帧，照片时间相对镜头。保留、裁切或改序只在已有代理范围内，新增镜头需先经授权选段与代理制作。照片不可压已有字卡。设置 origin 和用途。按 15 资源守卫运行 `python3 -B skills/narralens/auto-edit/style_cut.py travel-next --edit <本地草案>`。使用本地 NVENC、FFmpeg、OpenMontage 节奏诊断和 OpenFilm 快拼，传入全新目录名。拒绝时核对原因，禁止绕过选择。
5. 同位比较基于原版秒与素材号。反馈须核对版本摘要、镜号和声音范围，按 reaction.md 记录。撤销用原 edit.json 另建目录重导，比较视频包、音频及未改段。review_package.py 为本轮固定版本清单，新增版本需同步 VERSIONS 与选材页使用映射。候选不能替代正式冷重开。

### NL-023 · 章节与语句

以 NL-022 已验候选为只读底片。先选择旁白能补充信息的地方，留白镜位保留原声。参考本机 NL-023 下的 outline.json，每章标明问题、目的和末镜序号，每句指向一处镜位，记录重音、语气、速度、呼吸和画面作用。先核实证据，禁止把拟写对白冒充现场引语。

在仓库根运行 `python3 -B skills/narralens/auto-edit/chapter_draft.py <本地大纲.json> <全新版本目录名>`。底片 manifest 摘要变更时先核对新镜位。voice_patch.patch 只操作未合成的内容副本，按 utterance_id 改句和重音，另存时更新 script_version，原版保留供撤销。音频尚未生成时不得推断字幕时码、音色或实读。听感与操作体验由创作者确认。
