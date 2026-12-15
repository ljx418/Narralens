# Narralens · 06_NEXT_GOAL

唯一现行入口为 [开发计划](project-plan.json) 的 remaining_work_packages、[Agent 分工](13_PARALLEL_CREATIVE_DELIVERY_SPEC.md) 及 [执行快照](00_CURRENT_STATE.json)。按顺序读取，旧票及历史阶段目录不用于派发。

先核对实际工作树及未提交差异，保护用户改动。保留原有写入白名单、资源限制和验证合同。正式工程只经 ProjectCoordinator 写入，复用 OpenFilm 与 NativeRenderer。待审材料给出 Windows 路径。

[开发总览](../design/narralens-creative-system/development-overview.html) · [验证要求](04_VALIDATION_AND_HANDOFF_SPEC.md) · [资源预算](15_RESOURCE_BUDGET_SPEC.md)

## 当前恢复点

[代理工具身份对照](V2_NL011_TOOL_CROSSCHECK.md)。MAIN 已用替身复核 27 步外层命令，驱动还原按槽位匹配备份。MAIN 从驱动提取 19 行及阶段，离线验证单基线、双重拒绝和 9 项反例。[路线 B 对照表](V2_NL011_PLAN_MAPPING.md)与实根独审中。

[第三窗口独审](V2_NL011_REPLAY_REVIEW.md) · [A-1 回执](V2_NL011_A1_RECEIPT_R3.json) · [A-2 实根](V2_NL011_A2_REAL_ROOTS.json)。终端 term_0c9265de-baa0-4188-9448-01eb7d45bdbd 必须保留。29 次监控采样，RSS 峰值 358,539,264 字节，隔离目录峰值 611,117,006 字节。未触发停止。尚未签发 A-3。独审后重新核对端口、原 shell、资源与空槽。每个 ID 先对账再放行下一步。M-E-1 前及 M-E-3 后单独比对共享树，首轮 17,737 项只读试采不作正式快照。

[回放与空根模拟](V2_NL011_REPLAY_DELTA.md) · [证据目录增量](V2_NL011_PLAN_DELTA.md)

[第二轮失败与流程修订](V2_NL011_SECOND_STOP.md)。第三窗口 A-2 已到 N-GATE，29 组三联、11 份输入与 249 项证据待独审。路线 B 离线 101 项通过，外层替身验证 27 步，含 5 次预期拒绝和还原。真实 PLAN 未运行。 MAIN 只读复核 T-01 至 T-22、双端口、原 Bash 及 27 个空槽，临时目录单步备份与资源监控通过。保留原始 shell。独审分别裁定实根与命令对照表，MAIN 复核后决定 A-3。先以 PLAN-BASE 验证真实警告分流和 19 行检查，再逐步核对备份、拒绝和恢复。

路线 B 预检仅用临时样本执行 R7 §6 原始备份、修改、还原命令，未执行 PLAN。A 至 D 使用 install -D，恢复字节但不恢复原权限。F2-01、04 至 06 比较摘要和路径，在真实回执中另记权限变化，禁止将结果描述为元数据完全一致。E 还原实体目录，设备号、inode、链接清单一致，模拟共享目录未变。脚本 ~/.local/state/nl011-replay-2ff3587/backup-probe.py，SHA256 90c2cc5948747cdb02217afce7d822cecdbc208da5bccde3f7f177e0e95addb6。

[逐帧选材排程](../execution/nl-012-long-film-performance/V2_FRAME_BUDGET.json)。按旁白分段有 65 个空档，同章跨段连续区间合计 35 个。按现有配额排入 65 镜后，第二、五章还需用延长或复用补 578、1,969 帧。只作选材参考，未采用。

[19 段选材用途](../execution/nl-012-long-film-performance/V2_GAP_SOURCING.json)。19 段缺独立画面，其中 6 段也无图解，优先补 c06-p01、p08，c03-p07，c04-p06，c01-p06、p07。图解不替代视频背景。

[跨章拆窗复核](../execution/nl-012-long-film-performance/V2_CROSS_CHAPTER_OPTION.json)。跨章拆窗可多覆盖 3 段，但栈桥有叠影，机械臂仅贴合工厂示例。维持 38 镜、24 段部分覆盖。

[两段逐帧复核](../execution/nl-012-long-film-performance/V2_B1_B5_FRAME_CHECK.json)。B1 与 B5 共 149 帧本地时间戳连续。B1 来源登记 29.97003 fps，B5 为 30 fps。两段留存抽帧均在申报位置最相似，但 B5 邻帧差异极小。 先找回原转码并重核，未授权不下载。

按原段落及已分配章节取交集，38 个候选对应 7,107 / 39,095 帧，24 段部分覆盖、19 段无交集。 [逐段安排](V2_ACCEPTANCE_PREVIEW.html)。c02-p06、c04-p05、c05-p02 可跨章复用。先补第六章的 7 个零覆盖段、第三章的 5 个零覆盖段及 c04-p03。

W-0 离线临时目录试验完成，合成标识只作探针。21 项环境、21 项工具符合预期，错误摘要、错误 cwd、非空目录均返回 125。Orca worker-show --full 的 dispatchedAt 是派发时刻，不能替代原始窗口启动时间。首轮已记录，下一轮保留原始终端至关闭观察。

[R2 MAIN 冻结](V2_NL011_MAIN_FREEZE_R2.json) · [R2 独审](V2_NL011_ACTIVATION_INDEPENDENT_REVIEW_R2.md) · [分段对照](V2_NL011_R2_GATE_MAPPING.md) · [G-02](V2_NL011_G02_INDEPENDENT_DECISION.md) · [A-1](V2_NL011_A1_RECEIPT.json) · [历史 A-2](V2_NL011_A2_MAPPING.md)。[首轮停止](V2_NL011_A2_STOP.md) · [新窗修订候选](V2_NL011_WINDOW_DELTA.md)。旧授权已失效。

NL-010 已恢复 5 份历史报告，R4 清单 22/33 仍一致，交付附件、封面质检与预检离线复测 37/37 通过。未重新运行 Host 或导出。 [本机预验入口](V2_ACCEPTANCE_PREVIEW.html)。下一次只补同候选运行证据。

NL-011 R1 独审未通过。21 项冻结字节相符，SRC-00 因两项摘要失配返回 1，N-GATE 正确阻止下游。[独审证据](V2_NL011_ACTIVATION_INDEPENDENT_REVIEW_R1.md)。第三窗口 A-2 已到 N-GATE，29 组三联、11 份输入与 249 项证据待独审。路线 B 离线 101 项通过，外层替身验证 27 步，含 5 次预期拒绝和还原。真实 PLAN 未运行。 MAIN 只读复核 T-01 至 T-22、双端口、原 Bash 及 27 个空槽，临时目录单步备份与资源监控通过。保留原始 shell。独审分别裁定实根与命令对照表，MAIN 复核后决定 A-3。先以 PLAN-BASE 验证真实警告分流和 19 行检查，再逐步核对备份、拒绝和恢复。NL-012 MAIN 已抽检 15 段，#097、#110 入点叠影。现稿缺历史类比过渡，不补入第二章。仍缺 65 镜。按现有配额排入 65 镜后，第二、五章还需用延长或复用补 578、1,969 帧。NL-012 按 65 镜补源排程核对权利和缺源，未确认传输范围前不下载。

历史台账 47 镜。去除单帧后上限 44 镜，至少缺 59 镜。抽帧后暂缓 6 个短窗，按 38 个候选安排补源 65 镜，段落覆盖仍为 24/43。见 [初验准备与分配](V2_ACCEPTANCE_PREVIEW.html) 和 [12 项处置](V2_NL011_EXECUTION_DEPENDENCIES_R1.md)。

## V2 功能初验长程 Goal

在 Narralens 主目录从最新 HEAD 与实际差异恢复，核对 vendor/openfilm 和本地原生构建。保持 NL-008 有意见通过及 NL-009、010 技术结论。MAIN 负责范围、冻结、证据和体验复核，复用一个 ClaudeCode CLI 实施席。仅可另开一席并行清点素材，独审替换实施席。按现行计划连续执行到 V2 可试用或真实阻塞。

1. NL-011 核对激活包 15 项与迁移差异，按最新 PREP 重冻 A-2，交未参与者复核。逐项处理 12 个 OPEN，证明真实渲染器 tool.version 和 H5 结果在执行时被正确接受或拒绝。前置与授权满足后依序执行 PLAN、冻结、EXECUTE、H5，单列 Route B 恢复证据。
2. NL-012 核对独立 take、时间码、权利、段落和 B1/B5 帧证据。从 47 镜历史下界复算距 103 镜的真实缺口。依赖满足后串行完成获准的百镜长片、峰值、故障恢复与导出验证。
3. 同一候选交付 NL-008 至 012 的 Windows 入口、复用与单参修改、冷重开再导出、服务中断恢复、大工程和交付实测，列明限制和未运行项。NL-013 只阻塞有证据的相关操作，NL-014 保留集中人验。用户实操前不登记通过。
4. 禁止绕过 ProjectCoordinator。遇 429、缺授权、缺权威输入或同因两次失败，保全回执、暂停受影响票，继续独立工作。每次停下前刷新状态、下一步和总览，运行 build-overview-map.py --check 并检查证据链接。
