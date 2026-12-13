# 普通创作者入口：实际读代码后的待闭环项

当前source冻结：真实中文片MCP演练正在运行，先等进程/Job终态，不改产品输入。以下是下一个实现批次，不是已完成功能。

## 真实发现
1. OwnedProjectBrowser只列已存工程，尚无待确认Intake入口。实际首次工作流需要trusted UI确认大纲/intake后才能project.create，普通Agent不能读取operator secret来自批。开发脚本可以演练UI，但不能当真实创作者入口已完成。
2. M5Panel有ReviewPackage决定按钮，没有Run authorize按钮；Agent不能调用workflow.run.authorize工具。需要把当前固定Run授权接到工作台，不能给MCP开放自授权。
3. 审片后Agent可从真实review.decision.recorded事件payload.approval_id读取同一批准引用再change.apply；现有UI只记录决定、不直接apply，符合驱动Agent负责推进。不要误报缺失批准读取能力，也不要伪造用户批准。
4. 现有素材登记UI是逐项来源声明。固定下载/配音/Comfy准备函数还需项目允许的单一准备入口、Skill-Lib使用步骤；当前dev脚本不应成为普通Agent读取UI凭据的后门。
5. 现有概念page为整屏不透明卡。asset-backed shot.concept_text会遮住下面素材，首片脚本已避免给每镜附整屏卡：大部分镜头只放真实画面，AI素材标识进字幕，单独少量原生概念卡。不要只凭存在asset clip就称实拍可见；必须截图核对。

## 建议最小实现批次
- 根工作台添加小型“待确认创作”折叠区，继续沿用OwnedProjectBrowser，不重做工作台/聊天/时间线。
- 一个owner-scoped只读GET /api/ui/v1/intakes：原trusted_ui auth+csrf先行，最多16条，借CreativeService.readIntake及当前Intake合同；原31路径不变，新增adjunct计数如实更新。普通Agent仍通过已有intake工具问答。
- 小型IntakeInbox只展示真实主题/大纲/素材策略/风格/未答问题；点击确认调用原intake.confirm合同。问题未解决引导回Agent；不在前端另做智能编排。
- 在原M5内只为当前personal Run加“允许开始完整粗剪/继续当前计划”控制：原workflow.run.authorize合同、绑定真实run/scope与复用幂等key；授权后Agent读取run授权再start。不得用native cookie冒充UI。
- AgentWorkbenchClient与已有静态CSP验证器补相应当前DTO。未知输出/跨项目/超时不得显示成功，不能扩大schema字段白名单绕合同。
- 预览Job成功且实际package已绑定时，观测条仍应指向真实预览Job，待审片原因准确；不把SOURCE_ONLY源任务当最终媒体任务。
- 真实headless浏览器：从正常入口到内容确认、项目、素材、Run授权、完整预览、UI决定、实际采用、native loaded ACK、可编辑镜头、成片下载；截图不包含ticket/token，headless静音、无HAR/敏感trace，清理自己的浏览器。

## 仍须实际验收
当前96秒生产演练→工作台改一镜及再次导出→关服重开读取旧delivery/真实工程→第二主题；普通准备入口→最终相关/全量构建与集中未参与者审查→中文HTML→V1_READY_FOR_HUMAN_REVIEW。以上没有一项可用开发脚本里的自动UI决定代签人验。

## 后续只读检视补充（实施前同批处理）
- created-workbench 格式在首次采用后仍可存在，不代表“尚未开始/尚未采用”。M5当前data-phase固定not_started、预览区固定“尚未采用”会在正帧数已保存工程上误导。用实际frame_count与native_ack描述“已有保存内容/原生加载待确认”，候选审片槽只说明其候选性质；不能用正帧数或revision+1推断属于某次批准。
- created工程的legacy replay/materialize/impact/undo按钮普遍disabled，不宜给个人创作者显示一排失效技术控件。保持原生编辑区，按实际投影/能力显示可用的审片、素材与交付功能；旧migrated路径继续保留既有功能，不另建剪辑器。
- V1的Agent驱动换镜优先复用现有Script/Storyboard版本、固定Run、候选预览和受控source adoption，真实保留原生clips；在完成本链前不扩通用Inspector写入平台。旧Run输入不可变时，按真实合同在同工程准备新Run并取得对应UI决定，不绕原批准/锁/base，也不拿扁平MP4替代编辑工程。
