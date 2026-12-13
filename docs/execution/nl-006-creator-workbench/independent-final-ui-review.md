# NL-006实际工作台UI独立最终证据复核

结论：本次冻结源码、相关验证、13步实际原工作台自动化与Host事实相互匹配，当前具体阻断0，可进入一次人工工作台场景体验。技术就绪不等于NL006人工接受、真实用户修改决定、已完成用户改片/新片或个人V1通过。本轮保留r7内容及已接受的NL005影片。

独审未参与生产实现。本次只读取保存源码/测试/HTTP与UI证据、实际view四张截图；未启动浏览器、测试、服务、模型、编码或SQL，只写本报告和机读sidecar。此前各源码审查、修复闭合与真实失败均保留；不把所有历史候选改写为一次成功。

## 字节与执行资格

source-freeze-12.json列9源码/测试/CSS文件在读取及写报告前逐文件核SHA均匹配。实际服务的narralens-panel.js与.css两份记录SHA又与当前dist/m5实字节一致，避免只证明“源码已改、页面仍旧”。source-qualification-12三步骤typecheck/ui-tests/build均exit0，日志122测试/3文件通过；不是全仓回归或独审重跑。

实际UI11为AUTOMATION_COMPLETE、13步、page_errors=[]、browser_closed=true。actual-ui-11-resources结束exit0、resource_stop=[]、remaining_owned=[]，采样峰值1,594,134,528 bytes；qualification12监督同样exit0/无stop/无残留。保留正常产品Host54，不把浏览器子进程清理误写成Host已停止。

## 已实证的工作台范围

- Atlas选择对应原生concept-nl004-p04-causal，完整半开范围[1657,2010)，真实Host context确认loaded。原生时间轴再选concept-nl004-p03，M5范围[631,1657)正确；原生ArrowRight报告55.267秒时播放头1658，而不是M5开第二时钟。
- 实际clipboard成功复制附当前事实的修改要求，按镜头草稿切换/恢复、同一入口刷新保留完成。自动化上下文临时获clipboard read/write用于检查字节；产品没有新增clipboard读权限。实际此次走actual_clipboard，手动fallback仍主要由组件回归证明，不冒充已真实触发浏览器拒绝分支。
- 系统侧栏打开仍可输入；读取依赖按钮仅调用workflow.read/context.read/health.read。节点详情展示已有delivery任务事实，Escape只关工作流模态，系统非模态侧栏保留。
- 受控客户端对上述观察读请求注入网络abort后，交接禁用；解除该注入后同Host读取恢复。此证据不是停掉/重启Host或真实机房断网实验。刷新页面后重新完成document/hydration/selection确认和草稿恢复，不借旧ACK。

actual_context_after_atlas的ACK为generation54、r7、snapshot d19713e843155f32bffc5f27fb935313e5c5e4e69f87b9b1a217ad20596032e2、source 45a76200ee3a8d2703652bb2385c75a5255bf39fc4c2cefa09ae61bdc7d2dd34，selection2、observedAt04:49:27.320Z。刷新后current_host_context_before_close仍同generation/r7/snapshot/source，selection6、observedAt04:49:48.274Z，native_sync=loaded。是同Host页面刷新实证；本轮没有把它称另一次冷Host重启。

被动观察记录中的负回执只有bootstrap HYDRATION_VIEW_MISMATCH seq17及空selection SELECTION_NOT_MAPPABLE seq24；随后DOCUMENT_ACCEPTED18、hydration19..23/25、SELECTION_ACCEPTED26及hydration27..29，最终Host loaded。没有把这些正常bootstrap失效冒称错误消失或把HTTP200直接当ACK。原并发超车/supersede失败另存；单飞、最新document代次与严格Host guard协作闭合。

## 内容与意图边界

操作前后均r7、上述source/snapshot不变、active_jobs=[]。保存ui_operations仅观察/素材清单/delivery读取，无执行、review.decide或change.apply；没有新的媒体任务或采用。观察确会更新选区等事实，不声称数据库逐字节不变。nl005-baseline-recheck记录90份原冻结文件检查、mismatches=[]；本独审读取该既有对账记录，没有重算90文件冒充另一轮全量验证。

截图与qa-handoff中的“自动化验证草稿”是测试输入，绝非用户真实修改意图、授权或采用批准。NL005人工接受不覆盖NL006新UI；收到用户真实要求后仍须Agent核当前工程、候选、影响与原工作台批准/Coordinator链，不能直接覆盖已接受影片。

## 截图与人工入口

已单独view workbench-edit-desktop、workflow-details、workbench-reopened、workbench-1100。原OpenFilm画面/Inspector/时间轴仍在；新textarea尺寸可用，输入完整可见；选中镜头、实际范围和播放头能辨认。工作流模态和系统侧栏职责区分；1100宽截图未见新增横向控件遮盖工作区。1100视口下保持不变/复制等更下方内容仍需滚动，不能称全部操作在首屏。原生缩略图/波形不可用与部分上游英文界面仍存在，不冒充完整原生UX改造或全中文化。

review.html提供中文步骤、Windows启动文件与项目名、真实范围和限制。四checkbox源码均无checked，JSON只导出用户勾选与notes，默认CHANGES_REQUESTED而非预置通过；不调用执行或审批API。report-qa记录2图加载、默认0勾选、390无横溢出/page_errors=[]/browser_closed；自动下载样本明确NOT-HUMAN，不是用户反馈。审阅页要求真实操作并将真实镜头要求交Agent，不能用本次测试草稿替代。

## 未验事项

准备的是一次人工工作台体验门；尚未有本轮用户核对JSON或用户真实改单图内容。未完成实际用户改片/新片生产、第二真实聊天主题、手机原生剪辑体验、完整模型装卸或复杂工作流编辑；未重签全仓测试、商业权利或个人V1。草稿仅当前浏览器同入口保存，跨Host端口/入口/浏览器需先复制；失败会提示。自动化与独审范围有限，不冒称多份独立全量审计。

## 关键证据SHA256

- source-freeze-12.json：54fd038aeae54dc849a6b7ec720c5ea90bd37cc21ba7a0efcf79cd353e3ed544
- source-qualification-12.json：c4ef3db2259f6a82667c1c92414130ed3caa75c79cf5be52f9cb564ff74901df
- ui-tests-12.txt：8f3f741bbb973cdd8b044905ba922d0c203e7dad1fe079dd5c73c38f3c0ffb14
- actual-ui-11.json：a35e1c07bfdbefa44a335b9aa463cbcfec4cb4c51f9b60ed35246f2762150f03
- actual-ui-11-resources.jsonl：1ee8caac6538d318b65337074ea180d69273a7904155678409d9b80a498867b9
- source-qualification-12-resources.jsonl：23966fde897e0747bd82126cb01e069040dd5f93b86c6ed0e277680998c7ddab
- nl005-baseline-recheck.json：adf8a1a2d8fc8c34117ebfa99623673207075e8536d49033c99aea607698150f
- review.html：a1a2f7fd8dc701639d5c4b8ffe6abfb31ccc97604f27ed2815143d4807dd7a99
- report-qa.json：4c9cd66374328c86772f46eb904975490beefd4929786a95485fb82e96852cb3
- workbench-edit-desktop.png：412bc4f415fd149855251e25b6e3052187246b6c10746efeb9121bb9def58eba
- workflow-details.png：a6461eb6d77e7f4f50556bdb6a5bbfdae5ba080fb8ad5ac5c1de6af3c5d5bb71
- workbench-reopened.png：982fbc48b56bc7d5dcfde5c2db453e2481ca206fe9709ac8403cae5f4779ce74
- workbench-1100.png：f495429583e986e054758fd0a4e786dfe6287da409bce0d617e1ff97d1f058a8
