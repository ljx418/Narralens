# Narralens · 06_NEXT_GOAL

唯一现行入口为 [开发计划](project-plan.json) 的 remaining_work_packages、[Agent 分工](13_PARALLEL_CREATIVE_DELIVERY_SPEC.md) 及 [执行快照](00_CURRENT_STATE.json)。按顺序读取，旧票及历史阶段目录不用于派发。

先核对实际工作树及未提交差异，保护用户改动。保留原有写入白名单、资源限制和验证合同。正式工程只经 ProjectCoordinator 写入，复用 OpenFilm 与 NativeRenderer。待审材料给出 Windows 路径。

[开发总览](../design/narralens-creative-system/development-overview.html) · [验证要求](04_VALIDATION_AND_HANDOFF_SPEC.md) · [资源预算](15_RESOURCE_BUDGET_SPEC.md)

## 当前恢复点

[原转码响应头](../execution/nl-012-long-film-performance/V2_B1_B5_HEADERS.json) · B1、B5 原 480p 地址 HEAD 均为 200，支持范围请求，申报长度相符。传输待授权，先核对 13,520,491 字节与两份 SHA-256，再重核 149 帧。

[候选证据对照](V2_CANDIDATE_BINDING.json) · 4891af02 对照复用、工作台和封面四份回执，27 项文件摘要匹配。重试与再导出的快照不同，仍缺同片交付。模拟网关实测定位零授权、确认一次、拒绝无重发。真人实操待验。按同一工程记录路线、快照、恢复任务、封面与交付摘要。优先解决 NL-012 素材传输与 B1/B5 原转码。

[共享池差集](../execution/nl-012-long-film-performance/V2_LOCAL_DELTA.json) · 共享素材池比本片多 17 份视频，36 条登记均属其他项目，可直接新增 0 镜。[片源与目标帧](../execution/nl-012-long-film-performance/V2_SOURCE_SHORTLIST.json) · 首批建议仅探测 4 份候选，合计上限 45 MiB。传输待授权，保留 B1/B5 原转码核验与 65 镜缺口。不再重复扫描同一批文件。

[同轮工作台与交付](../execution/nl-009-driver-resilience/V2_PANEL.json) · 同一隔离任务的工作台等待审片、首次失败、重试运行、恢复完成均已实测，交付 QC 通过，重建 Host 后媒体摘要一致。按审批返回的新 impact_id 采用。独审确认四态读回，人工按钮路径尚未验证。保留原权限边界，无需再次注入同一故障。

[复用与再导出](../execution/nl-008-workflow-reuse/V2_ROUTE_REEXPORT.json) · 同工程复用两版路线、改色、重建 Host 读回旧片及同快照新任务再导出均通过隔离实测。源文件仅两处填色变化，提交整片渲染任务，未测缓存命中范围。

[工作台复测](../execution/nl-009-driver-resilience/V2_STATUS_UI_CHECK.json) 122/122。[本地视频逐帧复核](../execution/nl-012-long-film-performance/V2_LOCAL_FRAME_CHECK.json) 7,107 帧未发现完全重复。按[现场合同](../execution/nl-009-driver-resilience/LIVE_PROOF_CHECKLIST.md)保持 Host 运行，中断限定为专属渲染进程。不得额外要求终止整个 Host，保留同版工作台恢复核对与重开再导出。

[隔离恢复](../execution/nl-011-queue-recovery/V2_RENDER_INTERRUPTION.json) · 隔离渲染中断后，原键重放返回原任务，重新授权后第二次尝试通过。重建 Host 后同一制品摘要一致。[本地24份素材](../execution/nl-012-long-film-performance/V2_LOCAL_MEDIA_BINDING.json) 摘要与帧数相符。

[备份清查](../execution/nl-012-long-film-performance/V2_B1_B5_ARCHIVE_LOOKUP.json) 另查 34,326 个备份文件和 19 个压缩包内 90,571 个文件条目，B1/B5 原转码大小均未命中。 已查范围无需重复。

[第六轮判定](V2_NL011_R6_DISPOSITION.md) · [独审](V2_NL011_POSTRUN_REVIEW_R6.md) · [实测](V2_NL011_E1_RESULT_R6.json)。封面与交付界面模拟测试 41/41。两库副本迁移重开通过。租约与重复请求 5/5，60 秒诊断导出通过。R6 的 H5 限定结论不转签。优先补齐 NL-012 缺少的 65 镜及 B1/B5 来源，核对传输授权后再取材。按同一候选绑定 V2 证据。 只绑定 worker_done 最终摘要。

NL-012 的原转码按 5,973,434 和 7,547,057 字节查找。637f01c 时通过 git cat-file --batch-all-objects 核对本地对象，迁移前 pre-unify-20261215.bundle 的 pack 校验值为 c447e631b92b4d9eae2af7c4579ad067e3e28a04，临时索引经 git verify-pack 核对。范围仅含两处 Git 文件对象，不排除外部存储或压缩包内保留源文件。

[原生失败复盘](V2_NL011_RENDER_DIAGNOSIS_R3.md) · [真实执行与收尾](V2_NL011_E1_RESULT_R3.json)。旧窗口不得复用。

[逐帧选材排程](../execution/nl-012-long-film-performance/V2_FRAME_BUDGET.json)。按旁白分段有 65 个空档，同章跨段连续区间合计 35 个。按现有配额排入 65 镜后，第二、五章还需用延长或复用补 578、1,969 帧。只作选材参考，未采用。

[19 段选材用途](../execution/nl-012-long-film-performance/V2_GAP_SOURCING.json)。19 段缺独立画面，其中 6 段也无图解，优先补 c06-p01、p08，c03-p07，c04-p06，c01-p06、p07。图解不替代视频背景。

[跨章拆窗复核](../execution/nl-012-long-film-performance/V2_CROSS_CHAPTER_OPTION.json)。跨章拆窗可多覆盖 3 段，但栈桥有叠影，机械臂仅贴合工厂示例。维持 38 镜、24 段部分覆盖。

[两段逐帧复核](../execution/nl-012-long-film-performance/V2_B1_B5_FRAME_CHECK.json)。B1 与 B5 共 149 帧本地时间戳连续。本地 Git 16,212 个文件对象和迁移前备份 15,803 个文件对象均无匹配大小，下一步只查原始媒体或授权来源。B1 来源登记 29.97003 fps，B5 为 30 fps。两段留存抽帧均在申报位置最相似，但 B5 邻帧差异极小。 不再重复扫描已查的 Git 对象，找回原转码后重核，未授权不下载。

按原段落及已分配章节取交集，38 个候选对应 7,107 / 39,095 帧，24 段部分覆盖、19 段无交集。 [逐段安排](V2_ACCEPTANCE_PREVIEW.html)。c02-p06、c04-p05、c05-p02 可跨章复用。先补第六章的 7 个零覆盖段、第三章的 5 个零覆盖段及 c04-p03。

[NL-010 界面复测](../execution/nl-010-services-delivery/V2_COVER_UI_CHECK.json) 已完成。NL-010 已恢复 5 份历史报告，R4 清单 22/33 仍一致，交付附件、封面质检与预检离线复测 37/37 通过。该轮未启动 Host。此后 60 秒诊断导出与工作台交付读取通过。 [本机预验入口](V2_ACCEPTANCE_PREVIEW.html)。下一次只补同候选运行证据。

历史台账 47 镜。去除单帧后上限 44 镜，至少缺 59 镜。抽帧后暂缓 6 个短窗，按 38 个候选安排补源 65 镜，段落覆盖仍为 24/43。见 [初验准备与分配](V2_ACCEPTANCE_PREVIEW.html) 和 [12 项处置](V2_NL011_EXECUTION_DEPENDENCIES_R1.md)。

## 首批缺画面且无图解的六段

按[段落清单](../execution/nl-012-long-film-performance/V2_GAP_SOURCING.json)优先找具备来源、时间码、许可记录的独立素材。候选仅供筛选。B1/B5 两份转码按原摘要找回，近似帧不得抵扣缺口。

- c01-p06 · 工厂外景转通勤人流，承接产业与人口两条线
- c01-p07 · 同一街口昼夜变化，留出年份提问空间
- c03-p07 · 社区服务窗口与上班人流，表现公共服务压力
- c04-p06 · 普通企业现场与社区办事大厅，配合收入和服务反馈
- c06-p01 · 港区、道路、市场三类民用场景，区分冲击渠道
- c06-p08 · 回到日常劳动者，收束真实价值问题

## V2 功能初验长程 Goal

在 Narralens 主目录从最新 HEAD 与实际差异恢复，核对 vendor/openfilm 和本地原生构建。保持 NL-008 有意见通过及 NL-009、010 技术结论。MAIN 负责范围、冻结、证据和体验复核，复用一个 ClaudeCode CLI 实施席。仅可另开一席并行清点素材，独审替换实施席。按现行计划连续执行到 V2 可试用或真实阻塞。

1. NL-011 R6 授权已消耗。优先补齐 NL-012 缺少的 65 镜及 B1/B5 来源，核对传输授权后再取材。按同一候选绑定 V2 证据。同工程复用两版路线、改色、重建 Host 读回旧片及同快照新任务再导出均通过隔离实测。长片缺 65 镜。
2. NL-012 核对独立 take、时间码、权利、段落和 B1/B5 帧证据。按 38 个候选逐章补 10、9、14、11、3、18 镜。依赖满足后串行完成获准的百镜长片、峰值、故障恢复与导出验证。
3. 同一候选交付 NL-008 至 012 的 Windows 入口、复用与单参修改、冷重开再导出、服务中断恢复、大工程和交付实测，列明限制和未运行项。NL-013 只阻塞有证据的相关操作，NL-014 保留集中人验。用户实操前不登记通过。
4. 禁止绕过 ProjectCoordinator。遇 429、缺授权、缺权威输入或同因两次失败，保全回执、暂停受影响票，继续独立工作。每次停下前刷新状态、下一步和总览，运行 build-overview-map.py --check 并检查证据链接。
