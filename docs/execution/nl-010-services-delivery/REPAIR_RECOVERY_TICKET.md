# NL-010 复审修复 · 同键对账与工作台恢复

按 NL010_INDEPENDENT_REVIEW.md 修 B2、MAJOR 1/2/3。你持有 NarrationCandidateEntry、客户端、CreationApplication 旁白分支、候选服务/ledger 限定接口、workbench adjunct 注册、对应聚焦测试。不要改启动器、adapter URL 边界、素材权威（后续单票）。

新增只读 workbench.v1/narration.candidate.read，输入仅 work_unit_id，使用可信项目/所有者上下文；只读现有台账，返回 unrecorded / awaiting_receipt / accepted（无旁白内容、私有绑定、上游 ID），绝无上游 POST 和任何写入。一致性要求 intent 和 receipt 同视图读取，等待窗口无 receipt 才 awaiting_receipt。unrecorded 时才能提示原键重新开始；accepted 时可继续用原键和原文本调用 prepare，服务仍由台账防第二次 POST。awaiting_receipt 允许反复查只读状态，持久不明时明确无法安全自助恢复，无证据不能通过新键重发。这里不做人工补写 task id。对 Gateway 迟到或失权响应按不确定处理，重复点击互斥，项目切换清空/隔离草稿；后端在不可逆提交及发布前重检当前授权，已送出任务保留轨迹。区分 operation 未配置、服务不可达、授权或绑定故障、产物发布故障的安全原因枚举，不回传 provider 自由文本。

同一句已明确终态失败/绑定变更需有可用动作。优先由 Host 提供安全配置代次或由已知终态后明确确认新尝试；真正未知结果不允许改后缀规避。若最小方案需要触及其他窗口所有文件，先报冲突。以实际 Gateway 假服务覆盖两类断线、无记录/等待/已受理、同键重启、并发与跨项目；聚焦 UI 测试写明操作。无需跑整片或真实服务；遇429停票。报告 RECOVERY_REPAIR_REPORT.md。
