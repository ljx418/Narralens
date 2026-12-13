# 下一实施批：最终导出接线（个人V1内，不是新项目）

唯一writer MAIN Codex；Claude保持停止；不等待逐模块人工审批。不得宣称本文件是已执行证据。

## 当前可复用实体
CreatedTaskStore/CreatedTaskWorker 已有持久预约、租约、取消、同库checkpoint；SnapshotRenderService 已有固定上游渲染、快照隔离复制、真实ffprobe/完整decode、字幕/许可附属物、内容寻址package发布；PublishedPackageStore/DeliveryDownload 已有摘要与range读取。继续接线，不另造渲染后端、第二Job、第二timeline或第二审批。

## 最短闭环
1. 最终渲染处理器加入原CreatedTaskApplication的kind分发。assemble_draft保留原验证器/PreparedSource行为；render_snapshot绑定已提交snapshot和固定RenderSpec。
2. 开始与最终提交均检查原Run/grant/step/lease/取消；不重复领取渲染服务的第二租约。最终manifest、原Job成功、技术QC事实、checkpoint与outbox在原DB一次事务提交。技术QC不是人工审片；不把用户待决定项或warn静默PASS。
3. 持久状态只用原Job。manifest/包ID可以写入同一Job的provider_receipt_json。delivery.read验证真实package receipt和manifest，未知生产者不可伪造ready。实际下载复用DeliveryDownload并先确认项目owner/Job/下载引用，真实range与摘要。
4. 到原预约路由真正开放render_snapshot之后，再按实际实现文件与固定配置摘要注册四项能力。CreatedRunFacts继续拒绝缺项、未知或损坏注册；不能先硬编码available去跑生产Run。
5. 使用已准备的95.833秒中文旁白、真实下载素材、Comfy图/视频组成原生工程；完整粗剪在原工作台审片，改单镜/可编辑概念说明后再次导出，保存重开，再做第二主题。开发测试的自动UI动作只记自动化，不签用户内容批准/人工验收。

## 必须直接解决的接线风险
- CreatedTaskStore.withRunningTask在回调后重验活租约，不能在其回调内先completeCallback清租约，否则会回滚；最终结算需要同库原子组合，不能拆成“先checkpoint、再Job”的两次提交。
- 旧draft.recover/reapExpired针对SOURCE_ONLY安全本地准备；新增render_snapshot后不能无区别重排一个仍可能拥有浏览器/ffmpeg的任务。已确认关闭的进程才可重排，未知归reconciling/attention并保留产物；清洁重开必须真实验证。
- SnapshotRenderService预检固定要求subtitles与rights。真实assembler已有rights.json；当前正在修快照读角色及派生文档来源映射。只有原producer闭包中已验证的自身字幕/许可清单可以有自身文档来源，第三方资产/字体/未知sidecar仍独立fail closed。
- 新personal模板只有完整粗剪与交付两次制作阶段，不能退回旧首章/章节/封面重复审批，也不能用自动批准旧门替代。

## 验证与停止门
新增实际生产路径测试、最小失败反例、真实媒体完整解码；整批实现稳定后一次全量/构建和未参与者独立审查。生成中文HTML与最小操作步骤，实际入口可用后止于V1_READY_FOR_HUMAN_REVIEW；V1_PERSONAL_WORKFLOW_READY由真实用户验收决定。原旧Gate/PROC0/V2/V3不改签。

## 2026-11-30本轮实际进展（继续，不是人工停止门）
- 已加入真实render_snapshot处理器、原Job结算、技术QC/工作流投影、delivery.read、受控Host range下载及实际执行器登记。当前产品源为未提交增量，HEAD仍5f07311。
- 真实60秒诊断捕获002已经走到最终下载，最后Run completed断言失败；原因personal adoption gate没有在实际source commit内推进。已补按consumed approval/accepted review记录技术采用，legacy门历史不改。
- 捕获003在实际预览/采用后被TaskPrepare条件schema拒绝默认null配置。现改成明确use_host_render_defaults:true（必须配合render_spec:null）；原来不带标记的null继续拒绝。Host验证后才展开固定、完整、带config_digest的RenderSpec并写入原TaskStore，不能跳预检。
- API用cp-a0-r4+personal-v1显式表示个人增量（实际personal实例），旧base值仍合法。原冻结migration.sql不变；当前API schema/TS/静态校验器同步，快检必须编译全部Host定义，不能只编译UI子集。
- 原始失败目录001/002/003及production-contract-checks-001均保留。快速反例先运行；没有通过前不再重复耗时完整渲染。
