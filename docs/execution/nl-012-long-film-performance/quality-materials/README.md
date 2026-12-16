# NL-012 六章背景候选 R2

本机独立试用副本的离线换源。此记录验证输入、署名和剪辑计划，实际输出及播放由整片验证另行记录。仅限本机非商业审片。

## 哪些地方变了

- 126 个镜头、308 个切片、39,095 帧、30 fps。保留原片时长、旁白和字幕时间。六章依次修改 9、15、12、4、10、12 镜，共 62 镜。87 处换用已登记的既有画面区间，另有 5 处只调整原裁框的位置。其余 64 镜可复用试用版缓存。
- 讲产业分工时优先使用加工、包装、航运画面，讲居民开支、老龄化时保留有直接人物和消费场景的低清片段。第六章减少与风险分析无关的蔬菜和手工作坊插入。跨国场景均为示意，不能当作当地事件实录。R2 相对首轮仅更新 shot-c06-p03-0 和它的署名，切片 263 换用 250 的港口远景，避免与上一段同源回跳。
- 以零为起点的第 88 号镜头 shot-c05-p03-1，切片 220，从带采访姓名条和硬字幕的 AX-08 换为工业加工 F0144。切片 128、130、231、239、289 的既有 480×270 裁框上移 20 像素，剔除贴下边缘的字幕残留。未进一步放大裁切，保留原作者、来源和提示。
- 用裁后高度和宽度乘 9/16 的较小值作为可用像素上界。低于 1080 的曝光由 14,293 帧降到 7,304 帧（36.56% → 18.68%），不超过 540 的由 13,036 降到 6,799。44 个输入文件中 24 个来自历史工程的处理后视频，文件尺寸无法证明原生细节。后续优先替换低清人物片，不用重复城市空镜追求分数。
- 129 个非复用切片、179 个复用切片。原 115 个首用组撤去 AX-08，现有 114 组。沿用 [独立性争议记录](../V2_TRIAL_CHANGE.json)，扣连续机位 4、旧争议 7 和 TRIAL-051 争议 1，暂按 102 组排期。未重新独审，不认定已通过百镜验收。

## 抽查和边界

查看了 44 个源文件样帧和试用版 130 个非复用切片的中间画面。对老人课堂和工作坊两路的 37 个非复用切片在约 8%、48%、90% 位置补看底部，另复核 5 处移框后的样帧。未逐帧确认全片无台标。切片 152 仍有实拍话筒标识，部分街景包含现场广告牌。换源只在既有本地窗口内进行，仍有多次复用港口、工业及街道的局限。

[汇总与差异](summary.json) 中 shot_fields、slice_fields 是两张数组表的列名。镜头按编号记录前后来源键、提示和起止帧，变化切片记录原 UID、新 UID、供体下标和裁框。下标从 0 起，结束帧不含在内。按 [来源表](../V2_IMPORT_PREFLIGHT.json) 查 credits，按 [窗口表](../V2_WINDOW_PROVENANCE.json)、[港口替代](../V2_PORT_REPLACEMENTS.json)、[试用增量](../V2_TRIAL_TAKES.json) 核对 UID、SHA-256 和时间区间，避免同一文件内不同作者素材串名。19 镜保留原提示，USDA 的 Commons 标记待复核，Leichtern 片尾与页面许可版本有差异。离线 credits.json 的 old_sha256 只指向试用输入，不得拿来声明新媒体已登记或已获发布授权。

## 本机复现

在仓库根目录使用 WSL、Python 3.11+、ffprobe 及既有私有缓存。不得用 -O 跳过核验。以下步骤不制作媒体，不写入工程。

```bash
set -eo pipefail
p=docs/execution/nl-012-long-film-performance
out=$(mktemp -d)
python3 "$p/build-v2-shot-plan.py" | python3 "$p/apply-port-replacements.py" | python3 "$p/apply-trial-takes.py" > "$out/trial.json"
python3 "$p/quality-materials/candidate.py" "$out/trial.json" "$out/candidate"
python3 "$p/prepare-v2-shots.py" --plan "$out/candidate/plan.json" --cache "$HOME/.cache/narralens-nl012-v2-shots" --dry-run
sha256sum "$out/trial.json" "$out/candidate/"{plan,credits}.json
```

已核对 44 个原料文件摘要、126 份试用镜头媒体摘要及对应输入回执。试用输入的 camera_group 篡改测试在 shot-c01-p01-0 被拒。两次运行输出的 plan、credits、summary 逐字节一致。现有 prepare-v2-shots.py 预检通过，6 章 126 记录、39,095 帧、0 问题。仓内 summary.json 为相同数据压缩列名后的审阅版。离线候选仍需主流程重建媒体、按新文件取摘要并复核。
