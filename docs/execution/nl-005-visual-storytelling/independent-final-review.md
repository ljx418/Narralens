# NL-005实际完整质量验证片独立终审

结论：已完成本轮约83秒候选的真实技术闭环：原有工程中r4真实UI批准及Coordinator采用、原生加载/刷新重开、首次正式1080p导出；再做单图局部改色、r5真实批准及采用、恢复后的原生加载/刷新重开、第二次正式1080p导出及owner HTTP下载。本次未发现阻断提交集中人工审片的新技术或定点视觉问题。技术完成不等于创作质量目标全部达成：解释暂评4，生动暂评3，艺术一致暂评3，不以平均分抵消不足；PLAN要求三维均4的目标尚未由本独审证据证明。

本审查者未参与源码实现，只读取既有源码/原始HTTP与Job结果、保存测试、差异清单及实际媒体截图；没有启动浏览器、编码、模型、测试或SQL。仅写本报告。逐张独立view的是第二次正式影片的8张1080p抽帧，不是连续播放或聆听全片；16份最终PNG均逐文件核hash。source-freeze列出的八源码/测试/validator文件在本次报告前再次全部匹配。源码资格、156项相关回归及真实Worker/Verifier篡改拒绝的范围见independent-source-review.md，不扩张成全仓测试。

## 实际采用、加载与交付闭包

项目始终为project_83c60a8489ae46acb86060335074860a。两次actual-review-ui-decision.json均为真实trusted_ui accept_and_adopt并登记新approval，actual-apply使用对应批准impact，HTTP200返回replayed=false及实际Coordinator transaction。操作明确是Agent辅助、在已批准本地目标下的技术采用，不是未经辅助用户体验或用户人工创作认可。

|版本|实际snapshot/source|原生回执|正式交付|
|---|---|---|---|
|r4|snapshot43763d5f…ad6b / source0547109b…29fa|generation41，selection2/4，16:02:31.528Z与16:02:39.370Z新observedAt，均loaded|job_10903158c2764d98928bc64e57a5ae9c，ready/QCpassed|
|r5|snapshotf5e77a9d…c7ad / sourcec08d7b28…6bc5|generation43，selection2/4，16:34:41.161Z与16:34:53.434Z新observedAt，均loaded|job_20837164a19245c29a4fab195b3d872e，ready/QCpassed|

两个delivery manifest均绑定各自实际snapshot/source，1920×1080、30/1fps、2489帧、82.967秒、h264/aac及完整解码QC通过，未发现失败QC项。两份owner HTTP下载记录与manifest相符：

- r4：30,905,918 bytes，SHA256 1e8fcad205f6570c2485ae996e4ab7ee226d9f1701e6040efa6b5746ee815ff7。
- r5：30,888,923 bytes，SHA256 258f582422415b69f1c8c32677f1750d230890b7cac182f8d1ab40999da6eb38。

r5第一次native-first-context.json确为pending、native_ack=null，native-reopen.txt保留原断言失败；后续-03首次及reload两份实际context才支持成功。不能把后续成功写成首次无故障。native.captions_read_failed及workspaceClosure.verify检查失败是既有异常线索，不足以证明immutable源损坏、某cache writer或完整根因；无此根因归属结论。成功回执绑定当时generation，不代表后来冷Host仍保有活动浏览器ack。

## 局部编辑与最终媒体检查

唯一作者编辑为cargo-far轮廓#f0c87b→#f6f0df及必要SVG hash更新。actual-local-edit-source-diff.json记录两套各18文件实hash，恰scenes/004.html、draft-plan.json、prepared-native.json、scenes/explainer-sources.json四文件变化，无增删。其他三场景、全部视频、原声、VTT、film、settings、rights和固定DataMagic runtime均不变。base fence与新输出digest已区分，不把created_prepared_source.source_digest当新输出内容hash。

final-media-qa/result.json中两次实际交付AAC包流SHA256均为167f828c40e67f68fb792e76018a6ac39b5d3ccb50781e0d9c939d5b07a5db9b，原声及VTT保持。9.5/14/33/47/49/65秒PNG逐hash相同，73/81秒不同，符合第四镜局部改色。只证明受测8时点及AAC包流身份，不能推断全帧相同、声画同步或听感通过。单图源改仍重新编码整个83秒，没有分段缓存承诺。final-media-resource.jsonl记录exit0、resource_stop=[]、remaining_owned=[]；不通过重复编码或第二次整片解码制造冗余证据。

逐张查看第二正式片8帧：32/15、17.7/83.5、4.7倍、年份及单位完整；47秒机制示意保留非宏观差距定量拆分边界，49秒两尺收束未漏出旧ratio文字；65秒装备→任务条件、73/81秒基地到同船的补给方向与维修含义清楚。cargo-far白色轮廓可辨，不遮船或标签。各抽样字幕均完整单行，与面板有间隔；未见新增错字、裁切、遮挡或图像暗示明显超过示意声明。

## 按PLAN行为锚点的审慎质量评估

|维度|暂评|具体依据与仍存不足|
|---|---|---|
|解释|4/5，限受测关键状态|两种口径显式换尺；同工时/设备/技术/行业到产出示意，再回到两把尺子；同船近远条件、补给与维修形成可辨关系。未把宏观差异假称实验因果。第三镜仍是条件问题分解，不能称完整战力或库存仿真；未独立重新核事实来源或全程理解效果。|
|生动|3/5，节奏待人审|对象运动开始承载运输与产出含义，优于仅文字卡揭示；但仍主要是入场与单次直线平移，没有演示积累/消耗或条件改变后的连续状态差异。没有连续观看，不能据源码确定性或两张位置不同的图签“动作自然、节奏已达4”。|
|艺术一致|3/5|深青/米白/金/青绿、线型与同船对象保持一致，图表字级比前版整齐；但多数仍是同尺寸大底板、线性图标排列，实景主要充当衬底。现有证据显示清楚且统一，仍有模板感；未充分展示构图随论证变化、贴题实体向机制的精炼过渡。不是要求更多装饰或再造Renderer。|

这不是给整片的人审分数。三维未由独审达到全4应诚实呈现在集中审片入口，不签“NL-005艺术质量已全部通过”；同时没有发现必须在集中审片前再次编码的明确重大缺陷。集中审片应重点回答：示意边界能否读懂、过程运动是否帮助推理、整片重复底板是否显得单调、手机上的小限定字能否读清。

## 未验边界

本片复用已选83秒旁白作完整质量验证，不是最终发布题材或重制21分钟片。商业使用权未认证，delivery rights QC只限本地非商业审片。没有独立人耳、完整连续视听、手机实机或普通未经辅助工作台UX验收；r5偶发首次重开限制仍在。MAIN后续静音自动播放到ended若成功，只能作为播放可达性证据，不能补成人耳/艺术质量验收。没有全仓测试、完整NL-006/007、个人V1或最终人工采用签字。

## 关键证据SHA256

- source-freeze.json：27d97bfcba9cac26e039e59369fadf593c1893d0213c06253602be0a90d514b8
- formal/actual-review-ui-decision.json：9ac0be8e9cb28ba3b1193b640d7fe19d12abf3d57a862a3c21532e0ee51dee09
- formal/actual-apply.json：a23f9fbe1c9f20d221849a200b42b2bedf0e6d24a1b0c417577304620e805aa5
- formal/native-reopen-evidence.json：633112f8b73dbb7311723bcf02d1eb0b28b48b306c23e3b44e311b93f50639aa
- formal/delivery-success.json：3894abdee036b5300115c37320cb97380ab99b1d6bad0f464bc880ff39eb0677
- formal/final-export-download.json：99d6cef90e071d86d0a993a40dd7f431aab5daab39e9bc5f0d68775d3122520e
- edited-formal/actual-review-ui-decision.json：d19c0598f78d9d8c13644dde803c640f048a4e34d1011fb36d816f3d0db49155
- edited-formal/actual-apply.json：a726370e053f3f6087c53e6034e3cc3c091b146cedbff06a714d05412c9a3176
- edited-formal/native-first-context.json：550e47adea6818910706d843e4b90b143c52b0a4ced9d58efff819e985a363ac
- edited-formal/native-reopen-evidence.json：5dd20406e2fe4336867996d3d6d18da34945f980bc1a25e11c831cb4b5969371
- edited-formal/actual-local-edit-source-diff.json：440dcb8fdf2526ec6d6241096f3ebbfff62852835f341e084809741ce133b95b
- edited-formal/delivery-success.json：9a3add4b6c2f974d3c29ccee34cb18f18ef34c3a05fb92bad0deb846e2a91ba8
- edited-formal/final-export-download.json：1af65f990335f26dcfd1b31ce8193f71960965cc090528549c3cff378f74c6fc
- final-media-qa/result.json：fac162a40dcbd3dd7635621e8f5e4b6ac60f46532064c121ef2f84de7c98d77c
- final-media-resource.jsonl：aed3f2a35a02f90fffc25809b1bb0de75354d64502cf42f037fb1b938d70f9fc
