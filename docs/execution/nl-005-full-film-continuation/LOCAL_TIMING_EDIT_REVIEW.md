# 美国行揭示时序局部修改独立窄复核

2026-12-04。只读审查local-edit-candidate/candidate-receipt.json、三角色Storyboard、build-local-timing-edit.mts及已有实际47秒原生截图；没有运行浏览器/Compiler/编码、写生产/工程/DB或修改在途任务输入。

**结论：局部作者候选无新增阻断，可以作为后续已计划的真实局部修改/再输出验证项；尚未关闭“修后实际音画同步”验证门。** 本审不要求逐图人审，不把字符插值当精确词级对齐。当前首章在途Job必须继续使用原冻结输入。

## 问题与改动正确性

原scene-c01-p02的数字cue“百分之三十二，美国约百分之十五。”在该shot局部279..372帧。美国行旧411..435：开始比cue结束晚39帧=1.3秒。已单独view实际 `formal/sample-review-media/native-frames/frame-47.png`：字幕已进入“也就是说，全球制造业创造的增加值”，图仍只显示中国32、第二行待揭晓，确有句意推进而数值未揭示的可读性问题。

新候选将美国行改为320..344，保持24帧时长，开始/结束均在现有数字cue内，结束距cue末仍28帧；中国行289..313不变，两行起点相隔31帧，未触发已知DataMagic至少24帧错峰边界。不是为提前显示而改数值/年份/分母/字幕或语音。

脚本以同cue中“美国”的字符位置线性插值、减真实shot_start_frame得到320，并assert原411/435及预期320。语音段内字符插值是近似提示，不证明实际“美国”两字恰在320帧说出；新原生片应抽查数值句前后/揭示中点并在最终整片人审听看，不应把此静态结论写成声学强制对齐通过。

## 独立差异核对

轻量JSON比较分别读取formal/sample、first_chapter、chapters的原board与对应local-edit board：仅恢复美国reveal的start_frame=411、end_frame=435后，三份edited均与原对象deepEqual。由此核实shots、总帧、所有cue文本/区间、素材ID、其他scene/源/数据/geometry、其他reveal、narration_sha256、shot_start_frame、subtitle_cues_sha256全部不变。三角色一致改动，未通过忽略binding或改声轨破坏研究prefix语义。

candidate receipt的baseline/edited_storyboard_sha256由canonicalDigest(JSON对象)生成，不是格式化JSON原文件SHA；下表另绑实际文件字节，两个摘要域不混称。三份实际生成page的字节hash与receipt compiled_page_sha256相等，且三者相同；这证明候选产物一致，不代替本审自行运行Compiler或实际Worker+Verifier。

脚本只读formal role文件，mkdir新local-edit-candidate、wx写候选board/page/runtime/receipt；没有artifact发布、Run/Job调度、HTTP/SQL、审批或Coordinator调用。未知已有候选目录会拒绝而非覆盖。没有写回formal或当前首章Job输入，receipt也明确NOT_PUBLISHED_OR_ADOPTED、人验NOT_RUN。

## 后续范围

保持当前baseline首章/全稿Run输入和证据不动；后续在合法局部修改时以新不可变版本/Run/真实UI与Coordinator链验证，再原NativeRenderer真实输出。应以美国数字cue及揭示边界新实际帧、声轨/VTT hash、其余源范围diff验证效果；不能仅凭终态15已出现或新旧总帧相同宣称时序问题关闭。未验证连续播放、人耳、正式发布/采用/双输出或全片人验。

## 字节绑定

| R 文件 | SHA256 |
|---|---|
| `build-local-timing-edit.mts` | `ad3a96a6ac463946c27543d269d7e78a163234b4d48a2c900ef6fda9274539df` |
| `local-edit-candidate/candidate-receipt.json` | `1762132cca07c08c335296cc05561126d712d4928e17bc6df1dde0b81d12d32e` |
| `formal/sample-storyboard.json` | `d441b47d1e5b8c72666753eb7fa668b05d491617cde9c28b50ef835f74635aa6` |
| `formal/first_chapter-storyboard.json` | `61214776909f3a3790c8946e3373cbb616190c140d2be17e74f03c39276dd741` |
| `formal/chapters-storyboard.json` | `60921625da985666808bcc640bb6d47f7e39b5d1f605aec7ce4e80dad6f31798` |
| `local-edit-candidate/sample-storyboard.json` | `33f286e26f4a773d31c2dd43cf434d46b0015d6bf2592a9adcd5cfbfea30a78b` |
| `local-edit-candidate/first_chapter-storyboard.json` | `8e455381a36f3552685da57aa0001161ba77b5942d5ca5ed72c5f32bd5a2cd13` |
| `local-edit-candidate/chapters-storyboard.json` | `d7c0d3405c3f0157527be2443456a9e63f2034fd8bdfaca61b3b1ff52047a878` |
| `formal/sample-review-media/native-frames/frame-47.png` | `1b3f4ab3552e0258e2b036d96d2b175e0500c38d53e088252dfc64883888e6c8` |
