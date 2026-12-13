# NL-005 内部修复：保留同一原生渲染器的已完成分段

状态：已在既有 NativeRenderer / 原 worker 内完成分段缓存候选，20 项相关测试通过；runtime identity 已实际验证，独立复核的跨磁盘封存 P1 已修。真实短原生中断/恢复对照待执行。尚未加载生产 Host、未执行第三次全片尝试、未取得新全片。

## 事实与根因

- generation63 与64均因全局WSL_MEMORY_RESERVE被监督器停止，未超过本任务2GiB RSS。第二次峰值1,746,219,008字节；停止时本任务1,437,528,064字节，WSL MemAvailable2,880,495,616 + SwapFree627,621,888 <4GiB。不能归类ENOMEM，不能因本任务低RSS声称共享资源足够。
- 第二次完整原生预览在编码约53分钟后停止，遗留204,210,224字节文件。只读容器头实证仅ftyp/free/未封闭mdat，没有moov；不是完整可用MP4，不能直接拼接发布或冒充成片。
- 当前唯一preview Job9b仍expired running/attempt2，Host与renderer已消失，guard cleanup=[]。暂不启动Host、不盲用最后一次attempt重做全片。
- 底层限制是“一个很长的单段编码直到结束才形成可验证产物”。仅重复冷启动/调余量计量不能减少每次中断损失。

## 已验证可复用的固定上游能力

- pinned `packages/openfilm/src/render.mjs` 已支持时间range，并转成f0/f1整数帧；既有`workers=1`仍只开一个浏览器。
- 同模块已有`silent`视频输出，使用原FilmPage逐帧采样、原encode/色彩/编码器及问题收集；不修改vendor。
- pinned `packages/openfilm/src/shared.mjs` 已导出`open`、`filmSound`、`mix`、`ffmpeg`。可复用原混音一次，而非每段AAC后拼接，避免AAC padding导致语音间隙。
- 原 NativeRenderer 及 `openfilm-render-worker.mjs` 仍是唯一生产入口；outer Worker/原Job/Coordinator/时间线不替换。

## 最小实施边界

1. 在既有 NativeRenderer/原worker 内部增加**顺序**完整视频分段缓存。建议60秒/1800帧，最后不足一段严格到原frame_count；不并行多个浏览器、不增加CPU/RSS上限。
2. 用原上游`render` range + silent生成完整video-only段；每段完成后测帧数/尺寸/fps/codec，校验实际文件与Hash，再原子封存。同任务中断时只可能丢当前未完成段。
3. 完成段缓存必须独立于每次preview workspace自动清理，放明确Host私有配置域；不要凭传入out_path任意选择父目录。只允许无symlink、正确owner/mode、完整输入闭包绑定的缓存域。
4. 缓存身份至少绑定全部可渲染源闭包Hash、原上游/worker/helper/字体或既有guard pin、frame_count、宽高fps、格式/采样/快门等实际参数。**第一期只按完整输入身份复用，不做跨版本局部脏区猜测。**源/参数/上游改变即miss；不把不同Run或不完整mdat冒充成功段。
5. 封存用独立UUID临时文件+no-clobber发布/Hash验证；不覆盖已有不同字节。manifest只记录不可变缓存事实，不含Job状态、工作流决定或授权，不形成第二Job库。
6. 所有段验证完成后，复用既有FFmpeg concat视频流；复用原upstream filmSound/mix做整段音频一次，再原色彩tag/mux形成全片。总frame_count/PTS/音频时长必须与原请求一致。返回原NativeRenderResult语义；上层preview receipt/正式交付/Coordinator门不变。
7. 整体timeout仍3h，不按段重置；取消与lease/资源失败不伪成功。完整缓存与失败临时文件区分；完整输出成功后清理该组缓存的规则需明确，防止新缓存无界增长。保留旧失败证据，不能拿缓存完成等同正式发布。
8. 内部worker字段或helper改变必须同步worker参数校验、guard pin/闭包及相关测试。加载前核现有Run capability/producer descriptor兼容性；若新闭包改变已冻结scope，走真实新Run/UI精确授权而非放宽旧scope或直接SQL。旧Job/Run通过既有恢复/cancel留真记录，不清空attempt。

## 必须先验证，再下一次全片

- 单元：整数帧无缺口/重叠、末段、完整源/参数变更miss、symlink/owner拒绝、损坏/缺段拒绝、发布冲突、取消只留已完成段、总deadline不续期、有界缓存清理。
- 真实短原生对照：原上游单段与新顺序分段；逐帧可识别帧号/边界、字幕跨段、单母带连续音频。中断后重新启动必须实际复用已完成段，只重做当前段；源变更必须实际重做，不只断言mock。
- 类型/相关回归/独立复核；实际NativeRenderer admission依然原heavy预算，不能用禁止浏览器的轻档绕门。
- 实际新六章：原完整scope、原声素材文稿保持；完整输出后原preview/full-decode/实际UI+Coordinator/正式导出/native重开/最终局部修改全片流程。不能将短对照成功签成整片成功。

## 关联流程修复已完成源层，尚未运行

`local-edit-run-01/adopt-stage-review-ui.py` 已依独审结论调整：sample/first仍实际完整预览与原UI accept_and_adopt决定，但不消费approval/不调用apply；只核保持完整baseline revision/snapshot/source。最终chapters才实际Coordinator提交。生产源码未改，Python AST通过，实际待执行。这样最终undo回完整baseline，避免回到首章。

本修复仍属于NL-005同一个整片目标，不新建编号/渲染器/时间线/数据库，不提前签人验或V1。资源未满足时可做轻量代码/单元工作，但不降低预算、改全机swap、启动共享模型或动其他项目。
