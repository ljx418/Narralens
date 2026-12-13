# NL-002 实施释放：真实包导入及现有创作接缝

用户已交回真实JSON，并明确选择“直接制作分章研究片，先规划篇幅和补齐数据”。本指令解除此前缺真实包的停止点；不代表声音/内容采用/付费/最终影片验收。MAIN Codex依据现有直接编码授权负责以下新文件唯一写入，不派Claude、不启动旧Orca任务。

源树为Narralens-agents/main-integration，HEAD fe665c32c491d2acc526fa4f05d334e58e436841。现有492文件cue候选保持字节冻结。本票只新增：

- contracts/conversation-video-brief.schema.json：与NL-001交接schema逐字节一致；不加入旧Host合同注册表。
- src/host/creative/conversation-brief-import.ts：校验/语义缺项/完整归一化/原包保全、内容寻址准备文件、兼容输入转既有intake.put请求。无工程写入/批准/新DB表。
- tools/import-conversation-brief.ts：离线保存与诊断；显式owned runtime就绪且兼容现有简报时，复用现有Host client与Agent凭据，只调用intake.put/read，不访问UI凭据或确认端点。
- tests/agent-driven/integration/conversation-brief-import.test.ts：真实包、异常、原意/来源/未知项、并发重放/保存重开/现有HTTP与SQLite重复导入，明确哪些用例未执行。

本地输入保存root及fixtures属于文档交付/测试临时根，旧六份WIP、pin/vendor和已封存证据不改。一个依赖闭包测试期间不改源。先类型/专项测试/build；不重复旧全量门或把针对性绿灯称全项目绿。

重要架构事实：现有Brief.duration_seconds固定60..180，且不能为空。真实研究包duration=null，不能伪填120/截断全部材料/把研究片冒充短片导入。完整包应成功保存在准备层，返回待章节/时长状态；现有HTTP接缝用明确90秒对照包验证，不声称长篇已生产导入。长篇/分章渲染缺口在当前同一NL计划登记，先准备章节，不偷偷开启NL-012长片引擎工作。
