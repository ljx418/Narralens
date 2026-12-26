# 从一个选择开始

先写出观众必须作出的选择。画出一个让答案改变的小动作，给可验证的证据，最后再让同一物件出现。虚构处标示意，数字另取核实记录。把分母、限度和无法判断的部分留在画面里。

灯箱配方适合一组对象中有几项要复查的场景。物件按原位变成可数图标，标记项用朱红，剩余用墨绿。计数动画结束后留一个读完短句的停顿。让回形针只做一件事，比如把两个相关物件暂时夹住。若它抢走焦点，省掉角色。别把用途不同的样本比例直接排成优劣榜。

## 接入既有 OpenFilm 场景

在场景页加载本目录 contact-print.js。由场景传入 Canvas 上下文 g，保存/变换/恢复的 tr(x,y,scale,rotation,draw)，线 l(points,color,width)，点 dot(x,y,r,color)，矩形 rect(x,y,w,h,color)，多边形 poly(points,color)，缓动 E(time,start,end) 和当前配色。所有时间均取当前镜头的秒数。无额外时钟或网络。

```js
const marks = contactPrint({g,tr,l,dot,rect,poly,E,
  colors: () => ({ink,red,paper,sea})})
marks.grid(total, flagged, t, isVideo)
if (showAssistant) marks.clip(310, 325, 1.6, -0.2, t)
```

1280×720，单位图从 (75,154) 起，视频每行 15 个，照片 12 个，建议最多十行。先验整数 0 ≤ flagged ≤ total，超出范围分镜或另选尺度。计数和标注由场景自己画，切勿把整数取样误读成真实个体次序。检查最后一个图标在 (total−1)×0.019+0.42 秒后完全出现。局改后对比各镜头同秒截帧，保留无角色、原声和混音对照。旧片只按话题定位。

<a id="style"></a>
## 用对话确定个人创作风格

先从作品要传达的感受选一个方向。作者若已有清楚要求就直接试排，别让他填写表格。短段比较时固定主题和事实，先分别比较开场、观察、举证、回扣，再看连续节奏。可以把四段当作一场戏内部的动作，整片无需重复四段结构。

| 方向 | 适用内容 | 构图和动作 | 切点与声音建议 |
|---|---|---|---|
| paper 灯箱来信 | 回忆、个人观点、调查 | 暖纸底，实物压住画面一侧，红笔只标一个疑点 | 翻动时换景，纸声接轻键音 |
| rain 雨夜长镜 | 城市散步、人物情绪 | 暗青、远灯、水面反光，人物穿过画幅 | 先停留再叠化，雨声先入，落幕收静 |
| press 套色快报 | 美食、吐槽、快问快答 | 大色块斜分，网点和偏印，大字只接反应 | 动作峰值硬切，笑点前抽掉一拍 |
| survey 测绘手记 | 产品拆解、研究与因果 | 蓝底细线，实线、虚线和扫描线对齐，单位和来源可追溯 | 扫描揭示差异，落数后停留，少量点音 |

先回显一句能看到的结果。例如“保留雨夜配色，把主角画进漫画分格，雨丝换成纸粒，硬切，最后多留一秒”。这只是一次试排。给出父版和新候选的路径。修改范围不清时只问最影响结果的一点，例如“希望观众在这里笑出来，还是多停一会儿？”。

由当前 Agent 理解自然语言并运行以下示例。路径要换成当前未使用的候选目录。创作者不操作命令。账号取已有授权选集的 account，未授权的案例只学习方法。每次用新路径，不改父版。撤销重新选父文件，跨账号不继承。单片意见不自动存为栏目偏好。

```sh
A=skills/narralens/auto-edit
W=var/main-transfer/NL-029/my-candidate
python3 -B "$A/direct.py" style studio "$W/a.json" --base rain --note '先看夜雨'
python3 -B "$A/direct.py" style studio "$W/b.json" --parent "$W/a.json" --note '保留夜色，漫画分格，去雨丝，硬切，结尾多一秒' --proof --name 雨夜快印 --layout comic --texture grain --transition cut --beats 2 3 6 5
```

设置由色板（底、字、焦点、辅助四个六位色值）、材质 grain/rain/dots/grid、构图 prints/cinema/comic/draft、转场 slide/fade/cut/scan、四段相对权重、声音意图组成。可重命名并用 --palette、--sound 等单改。权重按总时长缩放，秒数要求需算回权重。保护原声与说完整句话优先，不能机械截断。声音只写意图，另按原声音链处理。

给原 OpenFilm 场景加载同目录 style-scene.js 和本机配置。构图由场景回调绘制，使用 palette、layout 决定笔触与主体位置，i 为段序，u 为段内进度，t 为全局秒。材质和切换由共用函数处理。文字对比度、角色遮挡、最短读时仍需复核。镜头依赖放在同一场景目录。不要把用户原话作为内联脚本。

```js
window.film = styleScene(ctx, candidate.settings, 16, drawScene)
```

加 --proof 会在输出文件旁写入同名 .scene 目录，内含可交 OpenFilm 的 index.html 与红伞示意源。浏览器直接打开时显示首帧。实际作品替换 style-umbrella.js。其他本机实作参见 var/main-transfer/NL-029/styles-r1/scene.js 与五个候选。新构图超出四种时由 Agent 扩写当前场景回调并先给出短段，未实现的要求明确标注。真实镜头只按构图和节奏意图选材，不能保证任意实拍一键转换画风。

## 从试剪到持续风格

当前 Agent 将对话翻译成具体决定，保留原话。用户说“少量音乐”时先缩短覆盖，分别比较同画不同声与同声不同画。反馈仅影响已指明的范围。每次输出到新路径，查看 history、parent.file 和 parent.sha256，对照父文件摘要后接续。撤销选父版，恢复选子版。未具名示意沿用 candidate。personal 和 account 均绑定账号，series 绑定栏目。三者只允许明确的 creator 加 --confirmed。禁止把模拟对话、默认值或临时作品整体提升为长期偏好。新的持久档案从明确选择重新建立。授权与角色资产另核，不靠风格取得使用权。

```sh
python3 -B "$A/direct.py" style studio "$W/w.json" --base paper --path walks/one --note '以街声开头' --origin creator --sound '现场先行'
python3 -B "$A/direct.py" style studio "$W/ch.json" --parent "$W/w.json" --scope chapter --path walks/one/1 --note '先别放音乐' --origin constraint --sound '原声'
python3 -B "$A/direct.py" style studio "$W/shot.json" --parent "$W/ch.json" --scope shot --path walks/one/1/2 --origin simulation --note '让画面自己说话' --character off --motion '撤掉第二次纸边'
```

按栏目、作品、章节、镜头顺序给 --path。--story、--light、--camera、--illustration、--chart、--motion、--type、--humor、--character、--title、--cover 是导演意图。Agent 按镜位落实到选集、画层和混音，记录采用或弃用。硬限制按字段锁定，语义冲突仍需当前 Agent 复核。

实拍配方见 style-field.js。使用 1280×720 透明画布，profile 取有 direction.title 的作品配置，补入 kicker、lines 和 motif（city 或 fire）。本地字体就绪后，每四秒一张，调用 fieldPlate(ctx,profile,序号,段内秒数)，封面另传第五参 true。用 OpenFilm alpha 导出透明 MOV，按片中局部时间叠入，色板、构图、字样与插图共用。与全底场景 style-scene.js 分开使用。先确定源区间及 30fps 切点，再由 lead_mix.mix 实测主次。短段独立编码，未改段复制，按轨逐包比较。示例工作区 style-evolution-r1 内 cut.py、design、plates.py、art、sound.py、finish.py、check.py 为本机复核依据，换题须换授权、选集、声音与时窗，不在原交付目录重跑。
