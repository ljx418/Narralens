# Narralens · 跨终端自动剪辑操作规约（NL-020）

从 [主 Skill](../SKILL.md) 进入。适用任何能使用同一 MCP 入口的终端（Codex、Claude、MINI 等）。
本规约把「原料目录 + 一句目标」映射到**已发现的** Host 能力，固定五步：预检 → 执行 → 恢复 → 局改 → 交付。
本规约只描述操作与判定，不替代 Host 校验：Host 会重查你发的一切，过期基线一律被拒。

### 创作者从这里开始

提供素材目录、目标和可用范围。例如“用旅行目录剪 90 秒横片，保留现场声，只在本机试剪”。注明哪些文件可用、能否使用人声和是否已有烧录字幕。路径和口头目标供预检使用，实际授权以登记证据为准。

当前只读预检可用。执行与局改在 B-NL018 处停止。需要人工确认时回到工作台对应的原料确认、素材权利、运行授权及变更审批步骤。缺少入口时报告缺口，不由终端代答。正式路径须同时满足可信 UI 业务确认、经授权的合同时码与电平表达及校验、Host 租约和目录权限。单项确认不能解锁，当前只允许候选。

## 0. 不可协商的边界

- 只用既有 MCP 入口（`src/mcp/stdio-main.ts` / `skills/narralens/bin/narralens-mcp.mjs`）与既有 Host 能力。
  不新建 MCP 服务、不新建数据库、不自建作业表。
- 不触网、不下载、不外发、不付费、不调用生成式服务；不写上游 checkpoint；不发布。
- 不覆盖原片，不改既有交付；产物只写授权范围内的写入根。
- `intake.confirm`、`change.approve`、`question.answer.ui`、`workflow.run.authorize`、`review.decide`、
  `editor.native.ack` 没有 MCP 工具：它们是 trusted_ui 或 native_bridge 路由。**不得代答**，
  也不得用 `confirmed=true`、`actor=human` 之类的字段假装人工确认。
- 未知能力、缺项、权限缺口、权利缺口：一律返回可恢复缺口并 fail closed。禁止静默替代。

## 1. 预检（只读，可在本机离线完成）

先发现，再谈执行。能力发现与预检脚本是只读的，不连接 Host、不写任何工程：

```bash
# 能力发现 + 预检取证（只写 --out 指定的证据目录）
npx tsx skills/narralens/auto-edit/bin/auto-edit-evidence.ts --repo-root . --out var/main-transfer/NL-020/evidence
```

预检要同时满足五项，缺一项就停在预检：

1. **能力**：需要的工具/路由必须出现在发现清单里。未知 id → `CAPABILITY_UNKNOWN`；
   trusted_ui / native_bridge 路由 → `CAPABILITY_NOT_CALLABLE`。
2. **目录**：原料目录可读、在授权范围（`allowed_roots`）内；被排除的目录名不遍历；符号链接不跟随；
   清点超限即拒绝，不在未清点完的情况下放行。
3. **权利**：素材必须能追溯到授权。索引权利 `recorded` 且带可核对证据，或外部授权绑定该源摘要、
   scope 为 `edit-selection`、证据路径非空且证据摘要为 64 位十六进制。
   `UNKNOWN` 且无授权 → 隔离；全部被隔离 → `RIGHTS_UNKNOWN_NOT_AUTHORIZED`，fail closed。
   源文件摘要与索引不一致 → 索引与授权同时失效，必须重建索引并重新取得授权。
   标注 FIXTURE 的非真实素材必须有显式授权，否则隔离。
4. **工具**：缺本地工具（python3 / ffprobe 等）只能降级为离线候选建议与缺口清单，不得替代或外发。
5. **写入范围**：写入根必须是绝对路径、在授权范围内、不落在原料目录内、不落在 `src/host`、`src/mcp`、
   `contracts`、`vendor`、`docs/process`、`.git` 内。

预检输出的 `next_actions` 就是五步计划：每一步写明要用的工具、是否被阻塞、阻塞原因。
**本包不创建正式作业、不写正式工程**：正式写入与冷重开受 B-NL018 阻塞（trusted_ui 业务确认与
合同/校验器表达力），因此执行与局改两步在预检里就标为 blocked，三项条件具备且通过复核后才能执行。

## 2. 执行

1. 用 `narralens_capabilities`、`narralens_health_read` 读回真实能力与健康；工具清单以 `tools/list` 为准。
2. 有工程先 `narralens_context_read`、`narralens_workflow_read`；按需 `narralens_workflow_route_list`。
3. 已有 run / job 用 `narralens_workflow_run_read`、`narralens_job_read` 读回，核对项目、修订与源摘要。
4. 只对已发现且获准的路线 `narralens_workflow_run_prepare`；核对计划、费用与副作用。
5. 启动需要 `workflow.run.authorize`（trusted_ui）。没有人工确认就停在这一步，回报缺哪一项。

上游管线按任务类型选择（与 NL-015 一致）：长口播拆条 `clip-factory`；访谈 `podcast-repurpose`、
`talking-head`；旅行美食 `documentary-montage`；卡点风格参考 `cinematic`；旁白混合实拍 `hybrid`。
路线不可用就明确记录降级，不假称已调用。`publish` 与 `compose` 一律禁用。

## 3. 恢复

中断后**先读回，再决定**：

1. `narralens_context_read` 读项目与修订；`narralens_workflow_run_read`、`narralens_job_read` 读作业。
2. 与交接记录逐项核对：项目 ID、修订、run ID、job ID、每个源的摘要。
   任何一项不一致 → `RESUME_STATE_MISMATCH`，以读回的事实为准重新准备受影响片段，
   **不得在不一致状态下 resume，也不得新建作业顶替**。
3. 全部一致才 `narralens_workflow_run_resume` 同一运行。
4. 同一请求再次到达时，按请求指纹识别既有作业：只恢复，不重复创建。
   `PROVIDER_RESULT_UNKNOWN` 时**不要重发**，更不要换幂等键重发；用原幂等键读回事实再决定。

## 4. 局改

1. `narralens_review_read` 读候选，逐镜核对原声、字幕、首尾、切点、旋转、黑帧与音画漂移。
2. 只改指定镜头，保留其余镜头、锁定片与相邻转场；改句后只重排受影响段。
3. `narralens_change_prepare` 准备变更；`change.approve` 属 trusted_ui，没有人工批准就只返回变更建议。
4. 换镜只换该镜的源与区间，其余镜头与锁不变；缺镜列空缺，不虚构、不用派生夹具冒充。

## 5. 交付

1. `narralens_delivery_read` 对照真实输出，重新打开并回放。
2. 交付：Windows 审片路径、可编辑工程、字幕、选段表、来源、排除项、未运行项、耗时与成本（无回执填 UNKNOWN）。
3. 本地预览不代表批准发布。

## 给另一个终端的交接

必须给出：项目 ID、修订、已选管线及版本、源清单摘要、候选 ID、run/job ID、最后成功步骤、下一个动作、
禁止项与实际路径。未创建的字段写「未创建」。不传令牌。接手者先重读 Host；摘要或版本不同则重新准备
受影响片段。若缺核心能力，指出缺哪一段、已完成什么、最小恢复条件与可独立继续项。

## 已知缺口（本包未运行项）

- 端到端接续与换镜：未运行（正式工程写入与冷重开受 B-NL018 阻塞）。
- 正式工程写入、正式作业创建：未运行，且本包不得代答 trusted_ui。
- 真实原料：未提供；本包全部取证素材是标注 TEST_FIXTURE 的合成小文件。
- Host 存活：能力发现不连接 Host，一律 `not_probed`。

### NL-019 本地候选接续（独立于正式 Host）

仅适用于创作者已授权本机试剪、已经交付规范化片段和替换镜头的候选包。操作员在 Narralens 根目录执行。禁止发送媒体、原文转写或截图到远端。原片、首版和正式工程均只读。以下示例使用本轮交接包，使用 Python 3.11+ 和 ffprobe。WSL 工作目录须与清单的路径大小写一致，可用 cd /mnt/c/workspace/videoworkline/Narralens。要求交接目录含本地 export.ts 和 render 脚本。缺包或目录已存在先报告，禁止清除旧版重试。

```bash
V=var/main-transfer/NL-019
python3 scripts/nl019-retake.py "$V/food-edit/manifest.json" "$V/spare/room.json" 3 "$V/food-alt-new"
bash "$V/render" food-alt-new food-v2-new
ffprobe -v error -show_entries stream=codec_type,nb_frames,duration "$V/food-v2-new/export.mp4"
```

同长替换第 3 镜，核对 252–353 帧（含首尾），首版与换镜版各 2829 帧。保留其余 18 个片段的字节摘要、顺序和输出帧。用解码对比记录未修改画面偏差，重新编码不保证 MP4 字节相同。若中断且替换清单已存在，先核对清单，选择全新输出目录仅重导。此流程不写正式工程，不创建作业，不能代替 trusted_ui 批准和正式冷重开。原生预览含单行剪辑旁注，不要再加载同内容字幕轨。

### NL-021 · 同一终端类型的新会话复跑

在上述本地候选范围内，从 food-grid/manifest.json 和对应 food-grid-film/export.mp4 恢复。只使用本机已复核的 revise.py 的 revise 函数，参数依次为父目录、新目录、从 1 开始的镜号、操作。演练“第 4 镜换到更早的室内视角，保持原声”，使用 room。演练“第 7 镜缓推至 107%”，使用 motion。操作仅适用于这版冻结的 19 镜，输出目录必须全新。先查输入、版本、原声锁、候选用途和 SHA-256，任何错配停止。

```bash
V=var/main-transfer/NL-019
(cd "$V" && python3 -B -c "from revise import revise; revise('food-grid','food-cpu',4,'room')")
bash "$V/render" food-cpu food-cpu-film
```

在第 4 镜前后核对成片 336 至 437 帧（含两端），期望全片 2811 帧，AAC 包摘要与父版相同。核对其他 18 条记录完全相同。撤销时选回父目录并恢复原候选，不覆盖任何修订。输出路径填入本地审片记录，不回传媒体和私人语音。该演练不等于用户作出了修改决定。

### V5 三题材候选恢复（NL-029）

从仓库根设置 `A=skills/narralens/auto-edit; V=var/main-transfer/NL-029`。保持本机授权与 J 盘路径。只在本地核对 selection、历史 manifest、edit 和代理摘要。不要将文件内容发给模型。先检查存量、禁用、必留、来源漂移。对话改镜时确认版本与镜号，未指定风格用可撤销默认值。时间按源区间左闭右开，成片每秒 30 帧。仅对环境声试用 bridge=J/L，跨切点复用相邻镜 0.2 秒，疑似对白时去掉并重听。正式工程仍隔离。

- 生成新版用 `bash "$V/guard" food-new python3 -B "$A/v5_cut.py" food-new`。旅行改用 travel-new。guard 是本机资源守卫包装，参见 15 规范。不得复用输出目录。
- 独立恢复用 food-v5/edit.json 深副本。按 slot 交换完整镜，保持音桥随镜并复核新边界。单句试稿从 var/main-transfer/NL-023/food-table-r1/voice-intent.json 深复制，用 voice_patch.patch(draft, utterance_id, spoken_text, emphasis) 并另存新版本。无授权新声时只改试稿，勿声称已入声。执行 `bash "$V/guard" food-repro python3 -B "$A/v5_cut.py" food-repro --edit "$V/food-repro-edit.json"`。原 manifest 与新版按 slot 比 sha256，ffprobe 核输出时间与包，变动范围外应相同。撤销时用旧 edit 重导到另一新目录。回执只列镜号、统计和未验项。
- 知识图解用 `python3 -B "$A/selection_story.py" var/main-transfer/NL-022/selection.json "$V/knowledge-new"`。核对新数据与文案再按 motion/README.md 调用 OpenFilm render。图解直出和实拍快速装配均为候选，不能证明正式重开。

### NL-029 首轮共创独立复现
仓库根设置 A=skills/narralens/auto-edit，F=var/main-transfer/NL-029/flow-r1。只在本机使用，不打印索引。读取 $F/food/edit.json 的副本，将 slot 9 的 mute 设为 true，其他不变，在 $F/independent-edit.json 独占写入。用 bash "$F/guard" independent python3 -B "$A/flow_cut.py" "$F" independent --edit "$F/independent-edit.json"。输出目录不得已存在。对照 food 与 independent 的 openfilm/export.mp4 视频包摘要一致，核对第九源镜内部避开首尾 0.2 秒的解码 RMS 与相邻镜。用原 edit 另名恢复，旧源不动。记录时间、改动范围、未测项。阶段演练不代表用户要求静音。

### NL-029 · 音乐驱动的本机候选

在仓库根设置 A=skills/narralens/auto-edit，E=var/main-transfer/NL-029/pet-r1，G=var/main-transfer/NL-029/pet-goal.md（本机用途凭据）。先查已有交付，不覆盖文件。U 为本机获准歌曲，H 取交接摘要，不从临时输入自行授权。独立复现只改输出目录，不修改手册和其他文件。仅传脱敏汇总，禁止将原始文件、帧、索引、音频或转写给模型。

复现落点变更时，保持同一音乐，指定第 9 镜重新匹配另一条原料的局部峰（同一目标重拍）。在 Bash 中运行

    bash "$E/guard" swap python3 -B "$A/music_edit.py" "$E" swap "$G" --edit "$E/full/edit.json" --replace 9
    bash "$E/guard" undo python3 -B "$A/music_edit.py" "$E" undo "$G" --edit "$E/full/edit.json"
    for k in swap undo; do bash "$E/guard" "song-$k" python3 -B "$A/music_audio.py" "$E/$k" "$U" "$H" || break; done

按 edit.json 的 output_frame 和 frames 逐镜比较 full、swap、undo 下 music.mp4 的 ffprobe 包 data_hash（-show_packets -show_data_hash sha256）。只第九镜可变化，撤销后全部一致，三版音频包一致。任一失败保留输出，用新目录接续，核对应授权、索引、源范围、镜位。不可清空不确定标记。未确认环境声时只用画面代理，不推断对白。

<a id="music-first"></a>
### 换原料或歌曲

仅适用于有明确本机剪辑授权的独立输入目录和音乐。先由 MAIN 按 13 同步。设 ROOT 为授权目录，G 为可核用途文件，U 为歌曲，H 为交接摘要，E 为全新本机忽略目录，A 同上。不要把变量指向私人文件以外的远程链接。默认 720×1280、30 fps，中置保留原幅，横画面上下模糊填充。确认命令行版本和 Python 依赖同本轮。运行前选择完整乐句起点 P（本轮 13，从零计，须至少有四个完整四小节乐句）。实际段落不足时缩短提案，不循环补时。

    set -e
    export OPENBLAS_NUM_THREADS=1
    test "$(sha256sum "$U" | cut -d' ' -f1)" = "$H"
    mkdir "$E"
    run_heavy() {
      local label="$1"
      shift
      python3 tools/run-resource-bounded.py --profile heavy --allow-windows-paging --observe-cache-disk-only --cache var/main-transfer/NL-019/cache --log "$E/$label.resources" -- "$@" >"$E/$label.log" 2>&1
    }
    run_heavy beats python3 vendor/OpenMontage/.agents/skills/music-to-video/scripts/analyze-beatgrid.py "$U" -o "$E/audiomap.json"
    run_heavy index node_modules/.bin/tsx "$A/beat-index.ts" "$E" scan "$ROOT"
    run_heavy scan python3 -B "$A/music_scan.py" "$E"
    run_heavy proxy node_modules/.bin/tsx "$A/beat-index.ts" "$E" proxy "$E/picture"

在本机看 scan.json 的 selection（start、end 秒，左闭右开），保留原筛选与人工更改副本。确认输入路径在授权根下、摘要与许可匹配。不得用未经核实的转写删除对白。本分支仅剪无声画面，若要求保留现场声，回到原生有声流程，不自动沿用。确认歌曲首尾、密度、节拍漂移和照片取舍。只在本机处理素材和凭据。

    for k in action hold full; do
      run_heavy "$k" python3 -B "$A/music_edit.py" "$E" "$k" "$G" --kind "$k" --phrase "$P"
      run_heavy "audio-$k" python3 -B "$A/music_audio.py" "$E/$k" "$U" "$H"
    done
    run_heavy quality python3 -B "$A/music_qc.py" "$E" "$U"

相同内容换歌仍需重新对齐时钟，不能只替换最终音频。更换落点时 --replace N 命令也传相同的 --phrase。导出以 music.mp4 为准，openfilm/export.mp4 是无声画面中间件。music_review.py 仅用于本机有完整换镜、大阪和美食对照的交付包。运行 python3 -B "$A/music_review.py" "$E" 重建页面。使用授权声音进行同画面对照，记录目标和实际分窗响度差，听感与自动校验分开。未交付对应题材授权时不借用其他歌曲。
