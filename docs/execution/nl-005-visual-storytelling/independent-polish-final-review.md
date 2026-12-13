# NL-005 polish v2实际双交付独立终审

当前结论：r6/r7真实UI批准、Coordinator采用、原生加载/刷新重开及两次正式1080p交付闭环已完成；r7还经另一冷启动Host generation49加载及刷新确认。A/B复制重叠P2在修后实际预览与最终1080p受测帧关闭。当前具体阻断0，可提交一次集中整片人工审片。此为独审完成并准备人审，不是用户质量接受、三维全4、全仓测试或V1通过。

独审只读取保存源码、HTTP/提交/Host ack/媒体与图像证据；未运行浏览器、测试、渲染、模型或SQL。只写本新报告，旧independent-final-review.md保持原字节。源码/实际源页/真实预览及P2修复逐段独审详见independent-polish-source-review.md。

## 已完成的正式链

项目始终为project_83c60a8489ae46acb86060335074860a。两次实际review.decide均记录trusted_ui accept_and_adopt、本地owner及对应批准impact；actual-apply实际使用批准impact/approval，HTTP200、replayed=false。是Agent辅助技术采用，不是用户艺术认可或无人辅助UX。

r6 transaction txn_63771259fbc34041916ca4bb42d315de：snapshot570fb2f3eab287945f07c39320d01391e62b712450ae950405fd26bbe9ad7105，sourcec9b583e52669bcd8b4b04e0ea1c1febfccb9c6c71d7c8224613f8fd0df2a219e。native-first/reload-context-03均loaded、generation46、selection2/4，observedAt分别17:26:52.504Z与17:27:04.172Z，均绑定同snapshot/source。

r6正式Job job_535e6b49daf04599b4532cf1b33bf9b4已ready/QCpassed，manifest绑定同r6/source，1920×1080、30fps、2489帧、82.967秒及完整解码检查通过，所有QC项通过。actual owner HTTP下载38,027,935 bytes，SHA256 ecc231ef313f01534b80c168bdc4691d6acc2019edadc270d2c85e3d0da59e3f，与manifest相符。rights QC仍只认证本地非商业审片，不认证商业用途。

r7 transaction txn_fd6a26c869664306b91376fb0622c629：snapshotd19713e843155f32bffc5f27fb935313e5c5e4e69f87b9b1a217ad20596032e2，source45a76200ee3a8d2703652bb2385c75a5255bf39fc4c2cefa09ae61bdc7d2dd34。native-first/reload-context-03均loaded、generation48、selection2/4，observedAt分别17:55:49.124Z与17:56:00.407Z。不是仅沿用旧r6的ack；回执证明当时加载，不表示后续冷Host始终有浏览器ack。

## 局部修复与质量边界

两套实际18文件闭包恰scenes/004.html与三必要metadata变化；前三镜、媒体、原声、VTT、固定runtime不变。旧r6过渡68.7秒A船与复制B船重叠有明确P2；修后B标签先建立、B船自独立B行49..94部署，路线94..119再建立，124后补给。新旧68.7/69.3实际预览及local49/70/93/94/119按解码n精确抽样显示新过渡无双描边、无路线穿船、无标签字幕覆盖，P2关闭限于本实际修后预览及受测边界。没有用73/81同终态充当修复证据。

v2相对迭代01的实际改善有依据：开场先见机器人实景再进入比较口径；构图由全板转向制造左面板/右条件callout、下方路线舞台；同船跨镜承接与A/B任务条件、补给移动承载含义；统计口径与非定量生产条件示意保持分离。机器人和实际船素材是实体示意，不能当国别产量或军事能力的事实证明。前期审图为离散源/960×540原生预览；本次另单独view第二正式片11张1080p抽帧与第一正式片68.7/69.3两张对照图。没有连续视听或人耳检查。

按PLAN行为锚点，解释关键状态支持暂评4：口径切换、非定量机制边界及条件A/B过程清楚。艺术一致在受测状态上支持暂评4：对象/色/线/字级跨镜一致，左右分区与下方路线舞台开始随论证用途变化，针对旧版单一全板根因有实际改善；不是原创表达5分或整片风格最终认可。生动暂不赋整片分数：部署→保障链→补给的有意义过程和无残影边界有实证，但仅离散图不能充分评运动连贯、阅读节奏与观看疲劳。不为出门填齐全4，不把静音播放ended或更多参数代替这些判断。集中整片人审仍是最终人工门。

## 第二正式交付、冷重开及最终画面

第二正式Job job_c396d74b814442868b0c3502fdae8b8c已真实ready/QCpassed，manifest精确绑定r7/snapshotd19713…32e2/source45a762…dd34；1920×1080、30/1fps、2489帧、82.967秒与完整解码通过。owner HTTP下载38,058,752 bytes，SHA256 b66dae3c851857fad2ff0ad5dfc124ebfefa143ddff7e2a384e135ad7d67012f，匹配manifest。

native-first/reload-context-cold.json为generation49，仍同r7/snapshot/source，两次loaded、selection2/4，observedAt18:10:20.852Z与18:10:29.718Z。与generation48同代GUI刷新证据分开，支持冷Host后的持久工程加载。该浏览器验证资源日志exit0、resource_stop=[]、remaining_owned=[]；不追溯抹去历史首次pending和未知workspaceClosure写入根因。

polished-final-media-qa/result.json记录两正式影片的AAC包流SHA256均为167f828c40e67f68fb792e76018a6ac39b5d3ccb50781e0d9c939d5b07a5db9b，原声/VTT保持；22份PNG逐文件hash核匹配。本次第二片11张（9.5/14/33/47/49/65/68.7/69.3/70.1/73/81）全部单独view，并单独读第一片68.7/69.3作实际最终输出对照。数字、单位、年份及单行字幕完整，未见新增裁字、遮挡或示意变事实的重大问题。第一片68.7双轮廓清楚可见，第二片对应时刻B在独立下行，无重叠；69.3中途、70.1落位也无穿线。结合此前5个按解码n精确提取的修后预览边界，P2在受测实际输出范围关闭，不以终态同图代证。

两正式影片抽样9.5/14/33/47/49/65/81 PNG相同，68.7/69.3/70.1/73不同。前三个不同时间点与修复运动状态相符；不强行归因73秒差异，也不声称所有非修改帧一致。未见该73秒样本新可见缺陷；源闭包的18×2对照仍只第四页及三metadata变化。此比较只覆盖11时点，不是全帧或连续视听检查。媒体检查guard exit0、resource_stop=[]、remaining_owned=[]，没有由本独审重编码或重复整片解码。

补核两份实际下载MP4文件本身：bytes与SHA256均逐文件重新读取匹配上述交付记录。context-after-final-delivery.json仍r7、active_jobs=[]、active_run completed，run-after-final-delivery.json也为completed；该结束状态不代替原生加载和媒体QC证据。

## 人审与声明边界

单图源局部修改仍全段编码，不宣称分段缓存。历史首次重开pending及workspaceClosure异常的具体根因仍未知；不能因后续成功写成零故障。这个83秒片是质量验证材料，不是最终发布题材。商业用途未认证，权利QC仅本地非商业审片；未验手机实机、普通无人辅助工作台UX、人耳、完整连续观看、全仓、完整后续阶段或个人V1。独审回执中的READY_FOR_HUMAN_GATE只表示技术与受测画面没有当前具体blocking，并允许集中人审作最终判断，不表示人审已接受或质量分全部达标。

## 本次证据SHA256

- polished-formal/actual-review-ui-decision.json：2fa875c8ac58e3e23f6e16542ee7c823216cbc8a67437fb92e2c8a5a11a5d6ff
- polished-formal/actual-apply.json：344ec50e8b8f72ae5761737b86d7023bb209bd6c2b38df5e56b5679fda2da46b
- polished-formal/native-reopen-evidence.json：9ec3808068fa11c492402c517ba5b6c142b492a85e492e116a8212b606a76c81
- polished-formal/delivery-success.json：90b305bc038ab8fb253b5da9df34762d253c965ba45b22771138ac94c8ad636c
- polished-formal/final-export-download.json：0996b165957c64328b7690aac1768d47d8f96b1bb931fd82a91bc10850b863ef
- polished-edit-formal/actual-review-ui-decision.json：947b95a8f8977094835f7ad6e6630a5a1e53f39e591060c503cb501fc8337b57
- polished-edit-formal/actual-apply.json：fc7e0a13dfac2c1046f16dc89ceb9dbd07b334367ed4ff7653b314791709c169
- polished-edit-formal/native-reopen-evidence.json：c3b72a378d08cb6506e2b7224f4164e55448e533fb754f87967b9fc79534edee
- polished-edit-formal/actual-local-edit-source-diff.json：d24af61c9695228767a7910f5bad50229307462f77ca8c4d16d2f38e227f4817
- polished-edit-formal/condition-boundary-frames/result.json：f915314e24c9501a83d521aa50ae9893b542e9806d86006e15073c28f8ca3ba1
- polished-edit-formal/delivery-success.json：519d82e020861aefb3a0c586ccc44400e8e04fee01e26bb77c48332be5eed6f3
- polished-edit-formal/final-export-download.json：87c5bbc9111579f423d50e82a5bfc6d937b933b3e1daa1f37bf7270764cac959
- polished-edit-formal/native-first-context-cold.json：5d5eb09e667ee969af03cbef0a21eb327584ed7f90eab2af86f8eacd7cec9d7b
- polished-edit-formal/native-reload-context-cold.json：a4d1173935e6b89580d481c6795753fc831be10badbe82e8b26da3355fe6d1a5
- polished-edit-formal/native-cold-reopen-resources.jsonl：bd7b6f1c4f2ec32e6d609e35d39ff8cff7d9e7843d6973c6ea8953e7708cb3b0
- polished-final-media-qa/result.json：a66bf635921b557b84b9a9105257386721011a6d8f28d1c1f86655d2b430ee5c
- polished-final-media-resources.jsonl：16d27d257aa64f6d858a78b7df7f31429a1b5c3e6fea0a440869ff91e0e90eaf
- polished-edit-formal/context-after-final-delivery.json：a4d1173935e6b89580d481c6795753fc831be10badbe82e8b26da3355fe6d1a5
- polished-edit-formal/run-after-final-delivery.json：69e2b181d98245eac14071ad214059a143288af1f7ab6c6b076aa9f4053daef2
- polished-edit-formal/native-cold-reopen-evidence.json：e5d5f818c078ca702458b8694709d4781fa54305f28a0a910ed8f8588aeff554
