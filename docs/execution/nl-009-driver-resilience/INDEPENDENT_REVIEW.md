# NL-009 冻结候选独立复核

**NOT PASS · BLOCKER 0 · MAJOR 2 · MINOR 3**

真实隔离链已核实。两个驱动共用一条 Run，路线换版后保留 v1，三次正式交付尝试使用同一快照，第 3 次完成且媒体通过独立解码。生产重试入口缺少对未结算渲染进程的硬性检查，冻结清单也未覆盖这段恢复链实际执行的关键源码。两项需补齐后复核。人工验收仍待用户裁决。

冻结摘要为 `746f4779f57322a5e29ae7a14ae35a0811db3a0ce141ac496f6043c5b2fa7b17`。

## 发现

| 等级 | 发现 | 对本候选的影响 |
|---|---|---|
| MAJOR 1 | 生产重试入口未把旧渲染进程结算作为分派前提。租约过期时，`created-task-store.ts:291` 将旧 Job 置为 `attention`、清空租约并把工作流尝试投影为 `failed`。随后 `fixed-workflow-service.ts:1959` 宣告 `retry_failed_step`，`created-task-gate.ts:28` 可基于该失败投影及合法授权接收下一尝试。此处读取的工程恢复门仅检查工程 attention 与未结 Coordinator 操作，见 `revision-store.ts:808`，并无渲染 Job 进程结算事实。`created-render-processor.ts:74` 执行入口也未检查先前失联进程。在隔离脚本里，`run-isolated-delivery.mts:583` 单独核验监督器清理回执才推进第 3 次。 | 本次现场已清空旧进程树，未观察到并行渲染。直接经生产入口恢复时，失去租约或换代与原生子树确实退出之间仍可能有空窗，工作台也会先给出重试入口。需要在正式分派边界核验旧进程已结算，并验证未结算与已结算两种分支。 |
| MAJOR 2 | 51 个冻结文件与 14 个源码、测试及 bundle 摘要全部吻合，但源码清单自述覆盖第 97 代的定点候选。第 98 代复用范围依赖的 `native-render-checkpoints.mjs`、`native-renderer.ts`、`openfilm-render-worker.mjs`、租约门与存储、`run-resource-bounded.py` 以及 `run-isolated-delivery.mts` 未纳入该摘要链。其中 native checkpoint 实现和资源监督器在本工作树有未跟踪文件，HEAD 无法补足这些字节。 | 可复核已产生的运行结果，但现有冻结无法把第 97、98 代恢复路径与唯一可复核的生产源码版本绑定。应补一份绑定两代实际启动与工作台的源码摘要清单并重新冻结。现有证据无摘要不符。 |
| MINOR 1 | 最初 UNKNOWN JSON 记录七项运行事实未知且回执退出非零，UNKNOWN PNG 与最终成功 PNG 的 SHA256 却完全相同。UNKNOWN JSON 中的截图字段仍指向最终成功文件。 | UNKNOWN JSON 与断连组件回归可用。重复 PNG 无法独立证明真实未知画面。 |
| MINOR 2 | `M5Panel.tsx:1736` 在连接未知时遮蔽运行事实，但仍可用缓存的 `context.active_run.next_actions` 显示重试提示与定位按钮。该按钮只尝试聚焦，当前没有直接写操作。 | 失联时操作提示可能基于旧 Run。状态图与行动入口应共用当前观测条件。 |
| MINOR 3 | 中文草稿称「完整预览」，工作台和审阅包标明 960×540 的完整粗剪待审样片。当前草稿缺直接 MP4 链接及 Windows 启动器、页面和成片路径。生成器的待人验分支已有相应入口。 | 正式人验页应明确区分粗剪样片、1080p 正式交付以及自动化可信采用。草稿不宜作为人验入口。 |

## 独立核对结果

- **摘要、基线与 NL-008。** 逐项复算冻结 51/51、输入 14/14（含工作台 JS/CSS）。OpenFilm 实际上游仓 HEAD 为 `e70d9d93c7bebe3d634ff2caa6f7a738cdde59d3`，工作树干净。第 97 代资源文件与原日志吻合，第 98 代资源文件是同一 instance 对应追加日志的字节前缀。HEAD `fe665c3` 自身为原生显式重开重发观察桥，更早提交已有 poster 抑制、诊断与用户服务启动。NL-009 定点增量包括 owned MCP 路线装配、Claude Skill 引导、运行事实与重试显示、已结算原因传递和活跃路线回归。相对 HEAD 的全部 dirty 内容含其他阶段，不能整体计为 NL-009。NL-008 回执、中文页和原交付摘要吻合，原工程仍为 revision 2、快照 `e635cc20cacf72e8c4ccc2fba01b5457478d014904e8f962405d00e1844b9b0a`。四项后置意见和「有意见通过」原裁决保留。NL-009 正式视频与 NL-008 正式视频输出字节相同，两者的工程、快照和交付身份分别独立。
- **真实双驱动和权限。** Codex 的 MCP started/completed 与 ClaudeCode 的 tool_use/tool_result 对上 `narralens_workflow_route_prepare`。两端请求和结果逐字段相同，原请求文件摘要为 `d7419f1376372c4690e2b6639baff6bc3c3a84895c6e3c7bb1d8fb38f154f4c8`。只读数据库核对一条 Run、一条 prepare outbox（701）与一条 `nl009-live-fixture-prepare` 幂等行。Codex 实际读取的 Skill 字节吻合源码摘要，ClaudeCode 实际激活项目入口、读取共享 Skill 后调用同一工具。owned wrapper 与 stdio 走同一带输入输出验证的四项路线工具表，publish 仅可信工作台可用。隔离工程为 `project_f39f4610d2754ed89bd320eaa6301bb8`。Run 的外写、付费、运行时变更权限均为 false，截图中共享 ComfyUI 与 Draqiva 无管理按钮。模型均明确标记装载未上报。
- **版本和媒体连续性。** outbox 702 记录 Run 于 `2026-12-07T12:06:34.000Z` 转为 running，持久路线发布记录的 v2 时间为 `12:06:38.843Z`。同一 Run `run-a9c2e842-98ae-4998-9d56-5c82b356104c` 和 scope `3874068a7e98c3bb4368f35b2640f1a2b9275ec5a9e7413ed260f8fa5982210d` 保留 v1 teal 与原始及派生分镜引用。样片 Job `job_6a8a01886a2847ca9fcdb82802d6c2e5` 的 Script 和 Storyboard 引用对上原始事件。复算样片五个部件及上游引用摘要，核对九项素材登记、151.633 秒、4,549 帧、52 条单行 VTT 和 11 镜清单。可信自动化采用的审阅输出摘要 `a0895a1beec3a5104402f4e6be5145065708907011faad5e2703e24da9c14952` 与 Coordinator 新活动快照及三次 render 的 source digest 相合。
- **真实故障与换代。** 第 97 代向专属 worker PID/PGID 2362149 发送 SIGTERM，记录中该组只有 worker 且无子进程。首次 Job 结算 `failed / RENDER_EXIT_FAILED`。原请求重放返回首次排队收据，同一 Job 读回仍是 failed，活动 Job 数未增加。第 2 次使用新 UI grant 与相同快照，资源监督器因 `WSL_MEMORY_RESERVE` 停止，清理记录 `remaining_owned=[]`。第 98 代为同一 Host instance，旧 Job `attention / RENDER_INTERRUPTED_RECONCILIATION_REQUIRED`，只读行证实无租约、无发布回执，工作流尝试行保留为 failed。第 3 次采用另一个可信工作台授权，工程、Run、scope、快照连续。0–1800 帧缓存已被保存并复用的现场观察范围见 checkpoint 回执。三项均为独立 Job 的首次租约尝试，工作台的 1/2/3 是 Run 步骤尝试号。结束后仅第 3 个 render Job 为 succeeded。
- **工作台与正式交付。** 直接核查失败和恢复截图及对应 DOM JSON，核对样片待决、失败结构化原因、重试运行、二次失败投影及第 3 次成功。清单视频 SHA256 为 `32b748e0553fc0ffe52b0c507fa450d3499961001c728cb2b319f6543ae98277`，与 ready manifest 和媒体核验相符。独立使用单线程 FFmpeg 顺序完整解码样片和正式导出音视频，两者均为 4,549 帧并正常退出。正式片为 1920×1080、30 fps、H.264/AAC，18 个 manifest QC 项均为 pass。Windows 成片路径在冻结及媒体回执可定位。工作台启动器存在，未执行。
- **聚焦回归。** 独立串行运行 `owned-workflow-route-mcp`、`created-render-failure-reason` 与 `nl009-system-run-status` 三文件，21 项通过。使用临时测试数据和本地测试替身，现网时间顺序、租约、幂等和媒体结论来自只读持久状态及原始记录。

## 边界

本轮保持生产源码、既有回复、日志和冻结文件原样。只读 SQLite 查询未调用本地账户、真实服务、Host 重启、渲染或共享依赖操作。未进行全仓测试、Windows 人工打开、视听质量裁决或真人验收。NL-009 人验结论保留空白。
