# NL-005 polish v2源候选独立审查（polish02补核）

当前结论：polish02冻结源与相关验证未发现新的源码技术阻断；原实际预览68.7秒A/B复制重叠P2已经由polished-edit-formal修后真实同时间及精确解码帧对照关闭（范围见末节）。本次没有发现阻断继续真实r7链路的新具体问题；仍不据离散抽帧签全程节奏或艺术4分。真实r6技术采用已发生，不等于本独审艺术验收。前次浏览器exit1保留为历史失败，本次修后结果另核，不覆盖历史。旧independent-final-review.md未写入。

本次只读取源码、作者方案、候选及已有验证脚本/结果；未启动浏览器、测试、服务或编码，未修改生产源。以下为静态定点推理，不是实际序列观感。

## 舞台包装

DataMagic编译器从编译期canonical spec建立闭包，避免依赖上游启动时已经删除的__narralensRecipeInput。spec沿用转义<的序列化，不引入执行作者字符串的入口。frame包装保留原film对象、ready Promise、尺寸及duration；先调用原frame并返回其result，没有吞掉原始异常。当前帧使用同样finite→round(t*30)→clamp公式；舞台opacity按该帧独立计算，没有新clock或累积状态。

固定runtime的ready仍执行原Zn采样并检查文字范围，检查条件没有跳过opacity=0，所以intro隐藏文字没有绕过其安全区验证。ready最后Zn0与包装初始化frame0的舞台状态一致。应继续按既有调用合同先等待ready再seek；本次不扩张为ready前任意seek也保持最终位置的保证。

first<120立即显示，否则start=first-116，24帧匀速展开。现候选first261，约4.83秒开始舞台、约5.63秒完成，距首行约3.07秒用于读口径；这符合留读尺度的意图，但当前question段也随舞台隐藏，最初实景上只浮标题，并非完整“观众问题”。已知开场声音/字幕围绕“先别急着给中美排座次、看看中国工业的分量”，标题并非脱离该段内容；是否提前显示question应据实际原生序列判断，不因技术正确直接认定叙事改善。

首行恰120进入intro。MAIN已明确正式边界采用<120立即，早期口头<=120不再作为当前要求。当前check-browser-candidate.py已明确用<120公式检查119/120/121及非finite seek；此处按当前行为审查，不单列为缺陷。最终浏览器结果必须对应本次闭包修复字节。

## 作者语义

p03统计stage120帧入场，后续生产条件单独stage，明确“生产条件示意·非定量归因”；条件与运动未改宏观17.7/83.5及4.7倍事实数值。应在真实过渡序列确认旧轴、数值、ratio被完全遮盖，不能仅凭结束截图判语义隔离。

causal镜用制造对象到同一任务船单次移动，条件callout仍为问题分解，没有制造量→胜率定量声明。concept镜使用同形船，并明确“同一装备的两种任务示意·非实际里程、速度或战力”，A/B任务区别比单纯复制对象更清楚。仍需实际序列证明上一镜位置接续、近船归位、另一任务船揭示不被读成新增舰船或船只实际分裂。

所有移动仍落现有translate与唯一frame(t)，未发现新时间线、Renderer或JS输入合同。更多移动不自动构成生动4分；图层变化需帮助观众跟随对象和条件，避免长时间入场压缩阅读。

## polish02完成后补核

source-freeze-polish.json列出的6生产文件及candidate Storyboard实hash全部匹配。修后qualification中的tsc/tests/build/compile/browser均exit0，保存日志156测试/10文件通过，含实际prepared Worker/Verifier既有闭包；资源日志child0、resource_stop=[]、remaining_owned=[]，峰值1,258,029,056 bytes。browser-polish-02清单33PNG逐文件hash匹配，五场景/布局样例的严格正逆重复PNG均PASS、page_errors=[]；119/120/121与非finite seek边界、旋转缩放200/100位移和逆序恢复记录均PASS。

本次单独读取16个指定源页时点：p02 0/144/157/169/280，causal107/127/147/240，concept0/15/30/49/70/93/180。p02前144帧仅浮标题，157帧舞台与问题渐入，169帧年份/单位/分母完整可读，首行261帧开始，留约3.07秒完整口径阅读；280帧32已清楚。未见入场遮挡标题或读数。源页灰底代表透明背景显示，不把它当实际影片背景。

causal107/127/147中船由制造一侧向任务位置连续移位，240帧右侧条件callout出现；没有新增数量或胜率数据。concept0的船与causal147保持同形同位置，15/30归到近海条件A；49开始条件B，70途中、93远端就位，180两个条件及各自补给路线明确。标题已说明“同一装备的两种任务示意”，因此没有发现必须当成“新增第二艘”的语义阻断；但70帧仍能看到复制移动的两船，实际连续观看时是否像分身、是否理解为条件对照仍须原生预览判断。

这些抽样显示构图由整板转向左右分区、下半路线舞台，对旧版模板感根因有针对性，也使运动承担对象承接；不据无实景/无声的离散源页把生动或艺术一致直接升为4。尤其标题在实景上的对比度、实际船视频与示意船的身份关系、转场节奏与旁白词落点，必须读真实预览证据。当前真实预览尚在途，不签其成功、新采用、正式双导出或用户通过。

新增绑定SHA256：

- source-freeze-polish.json：ff70238e05ba99b35fda78330c1efa8cc65912f08baf059e021d37fe6e5e3473
- polish02-source-qualification.json：28c25deddf2234bab08064a52188092d79af9ea99a2904a4a4f4f314866c71d0
- browser-polish-02/result.json：a5c1bacac264d7999a4fe368ffd469380c2d9d1e39c15b0cab90023e55c07aca
- candidate Storyboard：4133b49f7340b41b2f58259010071a6b4764f2bc391f6bde32e3a0ba0f0f80f3

## 真实原生粗剪补核（polished-formal）

已读取review-package.json、五part下载回执、preview-frames/result.json；记录preview SHA256为0adc2bc060ab73be9dcbe5d79f5ea30099d0097d211a99b96b4c897686213ad4。原声88bbf13d…8f9c、VTT c0acb18d…5d96与前版相同。27实际960×540抽帧均逐文件hash匹配，本次27张全部单独view。它们仍是离散帧，不是连续视听、听感或最终1080p检查。

1.5/4.8秒实景机器人与标题清楚，5.3秒图板/尺度渐入，5.9秒口径完整；工业主题确由实体引入再落到比较，优于全程大板。实景是机器人演示环境而非“中国工业份额”的现场证据，不能把该素材当国别/产量事实证明。21.8/24.9秒目前是无标题的实景及字幕，不能写成第二镜也已实现“标题先悬浮”；没有观察到因此产生事实矛盾，但节奏仍须全片观看。

33秒宏观数值、43.7/47秒“生产条件示意·非定量归因”及设备→产出、49秒两尺收束分别成立，未见旧统计数值漏出混入机制。56.2至60.1秒左侧制造/金色船移动、右侧实际船露出，63.2/65秒条件callout在同一示意船右侧展开；没有装备数量直接等于胜率的数据声明。各受测字幕单行完整，没发现新裁字或字幕遮挡。

**P2：68.7秒A/B复制过渡呈现双船重叠/残影。** 67/67.5/68秒同船归位A清楚；68.7秒B船从仍可见A船位置剥离，形成明显双描边，此时B标签尚较暗，69.3才分开，70.1才进入稳定A/B对照。准确证据frame-68p7.png SHA256 866ff45fc09a9b69c8e75ffe91f16d632d73ac1090d85f34c0a4c06f73e30410。终态标题和A/B标签能限制数量误读，不据此认定数据造假；但源页49精确重合没有显露的过渡毛刺在实际原生片存在，不能签无分身感或已达艺术4。可考虑让B对象从自己的路线/起点入场，或先清楚揭示条件B再出现对象，避免从可见A轮廓上剥离；不要求新引擎。73/77/81秒保障链、补给、维修及任务收束均清楚。

本次actual-apply.json已实际返回r6，snapshot570fb2f3…7105/sourcec9b583e5…219e，replayed=false。只记录真实技术采用，不用源审或UI批准充当艺术结论；本轮未补审后续native ack和正式导出。旧r5及旧独审报告不覆盖。

新增绑定：

- polished-formal/preview-frames/result.json：7de375f5e7fc91bca5ced8524512f74bb1213fcb04a988e6ce739409556d3e51
- polished-formal/review-media/download-receipts.json：7dba6dd603af5cc94ed36ee4204af6772176a78f7dee35874ac10170b8bd4aa6
- polished-formal/actual-apply.json：344ec50e8b8f72ae5761737b86d7023bb209bd6c2b38df5e56b5679fda2da46b

## 第四镜局部修复源补核（polished-edit-candidate）

当前作者修法未引入生产代码增量：far父组改show34..49，仅负责B条件建立；far-ship在独立B行从780,635到1510,635，translate49..94、向量73000/0；子far-route再draw94..119，cargo124后开始。不存在父子motion同时驱动同对象，也没有把cubic-out描线误当线性追船。

候选前三scene、shots及subtitle_cues与polish02原候选逐结构相同。本次读取6张源页49/70/93/94/106/119：B船出现时已在独立B行，移动中无路线，结束再描线，路线终点在船左侧，未发现标签覆盖、A/B重叠、空心船穿线或新越界。部署→保障链→补给的先后含义明确，未发现阻断发布候选、继续真实r7验证的新具体源问题。browser-qa结果14时点严格正逆重复PASS、page_errors=[]、browser_closed=true；14PNG逐文件hash匹配。

此为源页资格，68.7秒实际原生P2尚未关闭：必须再看同时间68.7/69.3的新旧真实原生对照，核实际字幕/背景下无重叠残影及无新突现遮挡；不能用119、73或81终态同图代替。也不据此签艺术4、r7采用或正式交付。旧r6在途输入与旧报告不修改。

- polished-edit-candidate/storyboard.json：233c37333c893b0720999ada9f6bbb3f2121b439d20df302164e0796bb3db3cf
- polished-edit-candidate/browser-qa/result.json：ce29a0453469c183fb9ad7e89b22b5c33d5f9b0da222dc10c8d431634b0e96ed
- polished-edit-candidate/FREEZE.json：2c8ec0b97c46dc35cbba039f91caf9f9dcb8a20222e0d42672096f78259657a6

## 修后真实原生预览：P2关闭

polished-edit-formal实际review preview SHA256为ef8b68c48cde67410b95ce04a4eba4215e4495ef1b8310e2026b09eb3d52f3ac；原声/VTT hash保持。本次对其27抽帧清单逐文件核hash，但只新增view局部修复有关7帧：新68.7/69.3秒，以及按解码n精确提取local49/global2059、70/2080、93/2103、94/2104、119/2129。并再次单独读取旧精确49/70，结合此前已独立查看的旧68.7/69.3实际帧作对照。

新68.7秒B标签已清楚，B船位于独立下行，与A船无重叠双描边；新69.3秒继续在独立B行移动，无分身残影。精确49/70显示部署起点与中途无路线穿船，93已部署终点，94才开始路线，119路线完成并与船保持间隔。没有新标签/字幕覆盖；A/B终态仍是同一装备的两种任务条件示意。**原68.7秒复制重叠P2可在本修后实际预览与受测边界范围关闭。** 不以73/81终态相同来代替此修复证明；五个精确解码样本也不是连续视听或所有过渡帧无瑕证明。

actual-local-edit-source-diff.json中两套各18文件清单恰第四页与三metadata变化，其余三scene、media、原声、VTT与runtime同，base fence域明确。此局部修复没有新增生产引擎/遮罩能力。可继续已授权真实r7采用、原生重开及第二正式导出；这些结果和最终完整报告仍须实际证据，不由本段预签。

- 新68.7 PNG：b515b7fc07c59cba2499bb315bb484ebfc22ade5ec5b3603b64e05173dc1313d
- 新69.3 PNG：a170172084f80e864bd16350fb492c3626033049e92a25c10aae4ee8f96ae9f4
- polished-edit-formal/preview-frames/result.json：85d8007046efc0e97de0074d24761bdcda6dabea28c3325150f9c6aa0db6db28
- polished-edit-formal/condition-boundary-frames/result.json：f915314e24c9501a83d521aa50ae9893b542e9806d86006e15073c28f8ca3ba1
- polished-edit-formal/actual-local-edit-source-diff.json：d24af61c9695228767a7910f5bad50229307462f77ca8c4d16d2f38e227f4817

## 初审读取SHA256（历史字节；当前冻结以上节为准）

- DataMagic编译器：e461d45cf9828ac6044ea991240b92636bc530dab03bbcf30dc8a7f8078ee34b
- 通用Compiler：333f3c83dc24f7dbd039a0afe8a7890d240f132127262e763a14a34d98af18ed
- 候选Storyboard：4133b49f7340b41b2f58259010071a6b4764f2bc391f6bde32e3a0ba0f0f80f3
- 作者方案：579796a8214fcda2129f3ad839c48c19b972c2ad2db2256427d8e120711ba6f6
- 旧迭代独审：a01453598840ba821aa02e54975104872533aa53fa6e1462dd4584ebee342ad0
