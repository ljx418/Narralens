# 本机语音与采用

点按录音或按住说话，识别后可回听、重试或弃用。点「填入编辑」校对后再发。若起说位置与 @ 不一致，选择一处或明确保留两处。连续讲述在相册记录。不要把语音理解当作允许公开录音的授权。

导演台按住说话时先冻结素材位置并暂停播放器，松开后核对草稿，失败可在当前窗口重试。长录与录屏使用相册。工作台的实拍回看自动保存手记并本机识别，失败可重试。外录无时间证据只供核对。以下手工导入用于旧版或恢复。

仅需 Narralens 和本机资源。不要启动相邻项目、从其他仓库导入 Python 模块、上传原音或转写。命令由本机 Agent 执行。远程 Agent 只可看已脱敏且获准的摘要，私密 JSON 不进上下文。

## 从一句回忆到剪辑

用 [相册](reaction.md#album) 连看，按需要讲几句，停录后在“接续与本机交接”备份一次。浏览器本地存储不自动交给终端。W 是已扫描的独立工作目录，diary 是这册的实际名称，NOTES 是备份路径。每次使用新输出名。

```bash
D=skills/narralens/auto-edit/direct.py
python3 -B "$D" voice "$W" diary "$NOTES" round1
```

1. 相册同时载入 round1 下的 transcript.json 和 feedback.json，先听原句再看对应镜头。建议需主动采用。角色、禁用、静音可更正。撤回会停用衍生取舍。外录缺锚可在播放器手动关联，跨片或跳转待核。未明确授权的回忆可帮助选材，不能直接引用。
2. 本地 Agent 根据线索回读新发现。美食区分期待和实际评价，吃播优先保护真实反应或动作声，沿用 food。旅行优先留空间和原声，观点输出从问题和证据入手，不要求相册或 A/B-roll。语音中的说法须另核事实。反差、味道、情绪只提示回听，不自动判定作者立场。无语义或矛盾只问会改变剪辑的一件事。没有自动生成工程任务或执行语音命令。
3. 导出 selection.json 后走 album plan，声画取舍保留在原目录选集。需要采用共创素材时先在手记分别勾选用途，再备份并重跑 voice。依据创作者当次明确用途由 Agent 写本地采用回执，禁止把建议当授权。重新提交变更的备份使旧录制候选失效。选择发生改变还须重交 selection.json。历史离线副本不能远程收回。
4. 录屏画面与录屏声音分别提取，录音可独立使用。剪掉私密 UI、旁人或串音后再核区间，默认只做本机预览。长录分段备份，拒权保留文字，不回退云端。

## 文件合同

三个文件均不离开本机。会话由授权、索引、类型、册名确定。转写和反馈共享 account、session、package（手记原始字节 SHA-256），录制区间为毫秒左闭右开。note 从 1 开始。原片 source.from 单位为秒。未知留空。

- narralens.transcript@1 的 records 记录 note、录制 data URI 摘要、status 和 segments。每段 id、start、end、text、confidence。无分数为 null。unverified 表示识别后待核，pending 或 error 不得当成没有意见。长录整段解码，不截首 92 秒。
- narralens.feedback@1 的 items 以 note 和 id 回指原句，source 含 media、from，缺锚为 null。cues 为规则命中的线索，action 取 anchor、detail、silent、exclude 或 review。state 为 suggested，uses 为空。听后采用才写现有 reaction@1 取舍，禁用优先。未做开放域语义推理。
- narralens.use@1 示例仅示意字段。package 为本次备份摘要。use 可选录音、录屏画面、录屏声音，不能替代改写和引用许可。receipt.json 的 recording_sha256 按实际媒体字节计算。

```json
{"format":"narralens.use@1","package":"<sha256>","purpose":"现场评论","scope":"local-preview","evidence":"<本次授权依据>","items":[{"note":1,"use":"录音","start":200,"end":4200}]}
```

```bash
python3 -B "$D" voice "$W" diary "$NOTES" approved --use "$RECEIPT"
python3 -B "$D" folder "$W/approved/candidate" scan
```

录屏画面走该候选目录的常规选段链。原相册剪辑使用评论音轨时，在原选集 soundtrack 增加 recording 字段 approved，ref 和 sha256 取该候选扫描及回执，offset 为 30 fps 帧，purpose 写明目的，segments 以秒覆盖全片，lead 用 voice 或 real，gap 按听感选。复用双轨混音器，报告 music 槽代表获准评论。音轨须覆盖所选片段。仅使用声音片段时先做对应局部候选，未实现自由多轨铺排。

## 资源边界

默认读取 ~/.local/share/videoWorkLine/models/sensevoice-q8-v1，可用 NARRALENS_SENSEVOICE_DIR 指明同版本资源目录。reaction.py 逐一核对本地推理程序、SenseVoice Q8 和 FSMN 的版本摘要。共享权重只读，升级另存版本，不原地写入。缺失时保留待核。历史试听入口只读本库忽略区 legacy-city-cue 的固定字节包。任何产品服务仅作显式可选输入，禁止消费者反向导入提供方实现。
