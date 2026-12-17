# Narralens · 原料自动剪辑操作手册

从 [主 Skill](../../narralens/SKILL.md) 进入。适用 Codex 或能使用同一 MCP 的终端。V4 设计版，NL-020 尚未实测。以下是操作流程，不能把设计字段当作真实工具参数。

## 一句话委托

> 原料在 D:\旅行\海边，剪 90 秒横片。保留海浪和最后一句，跳过 private 文件夹，不加旁白，只交本地候选。

最少需要可访问的原料和目标。沿用已给的授权。缺用途或人物授权只隔离相关项，禁用目录不遍历。默认保持主要画幅、原声优先、无外发、无新增付费、只做候选。未知时长按内容先给短版建议。音乐只用已授权来源。

## 执行与恢复

1. 读主 Skill 的连接与写入规则。先发现 narralens_capabilities、narralens_health_read 和实际工具 schema。已有工程调用 narralens_context_read、narralens_workflow_read 和 narralens_workflow_route_list。查已有 run/job，核对项目、源摘要与修订。无工程按主 Skill 的授权条件创建候选，不能绕过 Host。
2. 在授权范围清点视频、音频、照片与字幕。记录路径映射、时长、旋转、原声、可变帧率、重复、坏片和排除原因。优先使用已登记资产。仅在发现支持的素材分析路线后运行切镜、采帧和转写。能力缺失时交离线镜头建议、未运行原因与所需路线，不把原料包伪装成聊天 Brief，不自行启动上游 compose。
3. 真人长口播选 clip-factory，保留否定、前提和结论。多人用 podcast-repurpose，单人可用 talking-head。旅行和美食选 documentary-montage，按地点或制作过程组织，保留现场、入口和反应。节奏参考 cinematic，混合旁白用 hybrid。若路线不可用，明确记录降级，不假称已调用。
4. 先做一版主选和一份备选清单。每镜记录源 ID、摘要、入出点与时间基、选用原因、替代、原声、旁白、音乐、字幕和锁。检查必留、禁用、权利、重复和总时长。仅在目标不明确且影响不可逆选择时询问。缺镜保留缺口。
5. 仅对已发现且获准的路线按 schema 调用 narralens_workflow_run_prepare，核对计划、费用和副作用后才用 narralens_workflow_run_start。遵守现有确认要求。用 narralens_workflow_run_read 和 narralens_job_read 恢复状态。中断先读回，只有同一可恢复运行才 resume，禁止盲目重复 start。
6. 用 narralens_review_read 查候选。逐镜核对原声和字幕，检查首尾、切点、旋转、黑帧、音画漂移、背景音乐与可读性。修改按主 Skill 的 prepare/apply 权限执行，确认锁、旧修订和相邻转场。无写权只返回变更建议。
7. 用 narralens_delivery_read 对照真实输出，重新打开并回放。交付 Windows 审片路径、可编辑工程、字幕、选段表、来源、排除项、未运行项、耗时及 Token（无回执填 UNKNOWN）。本地预览不代表批准发布。

## 给另一个终端的交接

提供项目 ID、修订、已选管线及版本、源清单摘要、候选 ID、run/job ID、最后成功步骤、下一个动作、禁止项和实际路径。未创建的字段写「未创建」。不传令牌。接手者先重读 Host，摘要或版本不同则重新准备受影响片段。若缺核心能力，指出缺哪一段、已完成什么、最小恢复条件和可独立继续项。
