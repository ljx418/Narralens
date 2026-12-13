# 个人V1合同增量及真实状态（2026-11-30）

本文件是当前增量说明，不覆盖CP-A0、Wave1/2等历史冻结。最新源码/证据以NEXT.md和progress.json为入口。旧31条Agent路由形态仍保留，不能因此宣称整个原冻结schema字节未变。

## 已实现的增量
| 项 | 当前实现与边界 |
|---|---|
| 固定模板 | 新personal-short-film@1：definition→sample→delivery；sample是完整60–180秒粗剪。原local-short-film@1六阶段保留，不自动批准旧门 |
| Run绑定 | 新模板、执行摘要、stage tuple、scope相互对应；Actor最后提交也验证匹配，不以“任一已知摘要”放行 |
| 版本 | 个人实例使用cp-a0-r4+personal-v1，旧实例cp-a0-r4仍合法；MCP只接受明确登记的这两个版本，未知版本拒绝，不做prefix兼容 |
| 固定导出配置 | TaskPrepare可明确use_host_render_defaults:true且render_spec:null；其他缺省null仍拒绝，显式spec与标记同时出现拒绝。Host先验证整请求，再消耗已知标记并生成完整RenderSpec/config_digest，原TaskStore仍只接完整配置 |
| render_snapshot | 当前执行器仅个人模板delivery阶段，绑定已提交snapshot；初始与发布/结算边界检lease/取消/Run，渲染不增加project revision |
| 技术采用门 | 只在实际source commit事务中按已消耗approval、已接受review、实际transaction/snapshot推进个人adoption gate；不制造人工决定，不改变legacy门历史 |
| 最终结算 | 原Job.provider_receipt_json保存local.snapshot-delivery@1与实际manifest/包ID；同事务结算Job、技术QC、checkpoint与业务outbox。没有第二交付状态表 |
| QC | 真实probe和完整decode；warn/block不冒充pass。技术QC不代签内容、发音或人工体验 |
| 快照附件 | 已验证原producer闭包内rights.json和字幕作为附件读取；许可清单与原metadata资产逐字段匹配。自身派生文档来源不替第三方素材/字体/未知sidecar清许可 |
| 新Host二进制端点 | GET /api/ui/v1/projects/:id/delivery/:job/:dl_ref；原owner/session验证、原ready Job及真实package/manifest验证，实际range/etag；无URL bearer、无磁盘路径、无重定向 |

## SQLite前向迁移
原contracts/agent-driven-a.migration.sql及其原摘要不改写。只在启用个人素材链时，先验证旧schema与receipt，再备份、以显式列复制/比对重建cp_a0_template_version，使旧/新模板各自只能搭配正确digest；保留旧template/head/Run及base receipt。新独立不可变receipt记录前后指纹、目标DDL摘要和备份摘要。事务失败回滚、恢复foreign_keys；已迁移重开验证目标完整DDL，不以数据库自签receipt代替事实。
备份用短生命周期只读连接验证，不是第二业务数据库或新的运行状态权威。

## 证据上限
production-delivery-checks-004：实际生产Host、单库真实执行器，60秒/1800帧诊断工程→预览→实际审片/采用权威→固定上游最终导出→完整decode→HTTP范围读取→Run completed，exit 0。该测试的素材为320×180色块与正弦，不能证明中文旁白、真实下载/Comfy混合成片、原生浏览器交互或人验。
此前001/002/003失败捕获全部保留，不能选绿覆盖。快速严格schema/约束/工作流反例161项通过；MCP/构建本轮另有独立命令捕获，读取其实际exit。

## 明确仍未完成
- 工作台阶段名、真实预览Job观测和成片入口已接线并定向测试通过；真实浏览器交互尚待验收。
- 既有Gateway泛型媒体reader已接最终dl_；原owner的ready Job/真实manifest授权、保留同一摘要核验FD并逐读取校验元数据，不使用PreparedPreviewReceipt。Gateway仍2 alias；新增Host adjunct GET后共6。
- 个人入口还需把下载、实测配音、已装Comfy模板准备和实际项目制作串起来；现有纯函数/脚本与材料收据不能冒充普通Agent的一键可用入口。普通Driver不可读取operatorSecret或自签UI审批；开发验收中的自动化UI动作一律标非人工。
- 95.833秒中文混合素材、修改再导出、干净重开、第二主题、最终全量/未参与者独立审查/中文HTML及人验仍未完成。M5/M6、Gate V1-P0/V1-Full等旧大门不因此关闭。


## 2026-11-30 普通创作者入口的最小补齐（当前实现候选，非整体验收）
- 原Intake DTO只读新增可选creation_decision，内容完全重建自实际同owner、同intake版本和brief摘要、trusted_ui/project.create、当前未过期的原确认行。没有新approval状态/Agent审批tool；project.create继续原base/归属/时效校验。新版本、到期或异owner不返回；next_actions在过期时回confirm_brief。旧confirmed布尔仍保留历史确认含义。
- GET /api/ui/v1/intakes为新增owner UI read，先校验原会话/Origin/CSRF proof，最多16当前简报+has_more；只读，不启动任务/签决定。已创建工程的简报从待建列表排除。原31Agent route与24工具不增加。
- UI静态CSP validator增Intake/Decision/RunAuthorization原schema定义。PersonalRunControl消费原workflow.run.authorize闭合UI调用，不开放MCP审批；IntakeInbox调用原intake.confirm后Agent用readIntake.creation_decision继续原创建。
- metadata中的reviewed_adjunct_host_http当前7只指4个local-asset HTTP操作+review-media GET+final-delivery GET+pending-intakes GET，不代表整个Host路由总数；另有既有导航/会话路径。Gateway仍2aliases。旧5字面断言在最后组合测试发现已落后于实际生产扩展，现对真实范围同步，31主合同未删减。
- personal-media CLI为固定source-only下载/旁白/代理/plan/digest准备，不读DB/UIsecret，不写author、不签批准。默认WSL下载使用固定curl HTTPS/无重定向/有界写独占FD；不继承curlrc、不记录proxy/header/凭据；真实NASA004下载摘要与原素材相同。003 Node传输失败保留。
- 实际验证：workbench-entry-checks-001 5文件66项通过；002类型/14媒体与CLI用例/build通过；headless003真实根页面确认→普通driver读同回执→建工程→刷新列表通过。headless001/002原失败保留；不是音画成片/人验PASS。

## 原生工作台读链修订（实施中，未声明页面PASS）
- NativeExpectedBinding.instance_generation始终是Host启动代次；workspace cache witness始终使用私有租约的workspace generation。两个计数独立，不能用相等判断活性，仍分别核Host getter/binding.isCurrent及workspace lease.assertCurrent。
- 空选择/时间/范围/非clip-layer refs不可能对应producer shot，须在整份媒体闭包获取前返回null；支持的clip仍获取并核对真实producer，不从浏览器自证。
- created工程不调用legacy M5 inventory；继续原local-assets UI/资源。
- GET `/api/projects/:native_id/captions`拟由同owner同原生session的Host闭包委托，返回既有独立reader计算出的captions.value。须保持原鉴权、scope、TTL、来源依赖、最后会话复核和全句柄释放；禁止裸转发上游GET（隐含probe cache写入）、禁止ASR/translate/provider。无委托/缺proof/不支持方法或query均拒绝。不是新增MCP工具，也未打开原生写入口。
- 以上须经针对性反例、真实保留工程NativeLoaded和最终组合门确认，不能仅凭静态审查称V1可用。

## 审片采用许可的正常MCP读回（已实现，真实同工程演练待执行）
ReviewPackage新增可选只读adoption_approval:Approval；原review.read返回。同原project/run/package/input/plan/impact且同owner的真实trusted_ui change.approve确认与Approval记录唯一匹配才回传，active过期不回传、不续期。没有原UI确认、仅accepted状态、外国actor、缺失/不唯一匹配都不产生许可；读取不mint新授权。普通Agent从MCP读回这份原许可再调用原change.apply，无需UI operator secret/读取DB/猜ID。MCP仍24工具，原31路由不扩；Schema/TS/CSP静态validator同批更新。76项workflow/registry测试及类型/build通过，实际浏览器审片接续仍待本轮同工程修改验证。
