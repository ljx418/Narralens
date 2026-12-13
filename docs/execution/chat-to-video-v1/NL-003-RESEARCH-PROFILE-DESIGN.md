# NL-003：分章研究片接入同一生产链

2026-12-02更新。状态：工程候选内部验证完成，本片真实媒体与人验仍未完成，最终结果以 `nl003-research-execution/README.md` 与命令回执为准。前版设计原样存于 `history/before-research-execution-20261202/`。本文件不签本片声音、23分钟渲染或人工验收。

## 内容与执行分别约束

- `ResearchBrief` 与 `ShortFilmBrief` 是公开合同两分支。研究入口保存完整 `conversation_content` 与摘要；目标时长允许空，实际音频帧数不能空造。原包里的“用户已确认”字段只是材料，不产生本地执行批准。
- 研究准备与研究执行分开。只有 Host `enableResearchProfile` 显式开启、生产能力实际就绪，Instance 才报告 `cp-a0-r4+research-v1` 和可用 `research_workflow`。未开启时为 `research-intake-v1`，可存内容但拒绝研究生产。
- `start-runtime.ts` 通过 `NARRALENS_ENABLE_RESEARCH_PROFILE=1` 显式选用；不是把默认安装替换或已自动发布给用户。

## 具体实现实体与交互

| 层 | 实体 | 责任与约束 |
|---|---|---|
| 入口/合同 | `contracts/agent-driven-a.schema.json`、`agent-driven-types.ts`、静态生成校验器 | 固定模板、内容类型、ResearchInputs严格相关；MCP仍用原registry路由，不新造执行入口 |
| MCP协商 | `mcp-server.ts`、`registry-view.ts`、`tool-schemas.ts` | 研究Run写前查新版本/能力；两分支均有路径绑定字段并拒绝未知输入，旧Host不收到研究执行请求 |
| 固定计划 | `execution-profile.ts` | `personal-research-film@1`，definition → sample → first_chapter → chapters → delivery；独立执行摘要；无动态patch、费用、外部写或runtime权限 |
| 首章与授权门 | `execution-guard.ts`、`fixed-workflow-service.ts` | 后续章节必须已有样片及首章接受；交付还需chapter_pack；包kind绑定step；关闭开关后新授权/决定/发布拒绝 |
| 引用绑定 | 新 `research-inputs.ts`，原不可变artifact store | 每阶段绑定Script、Storyboard、audio asset；首章严格为整稿有序前缀，样片为首章前缀；段落/镜头/字幕一致；完整片不能冒充首章 |
| 任务准入 | `created-task-application.ts`、`created-task-gate.ts` | 内外两个gate从同一Host取开关；在任何任务预留前检查阶段、实际refs、当前scope/base/锁。不可只给processor传开关 |
| 生产 | `created-draft-processor.ts`、原生assembler/verifier | 用各阶段实际音频资产组装；准备不改author；所有结果仍为原生可编辑clip，不改为外部MP4拼接 |
| 预览/采用 | `created-preview-worker.ts`、`created-source-facts-reader.ts`、原Review/Coordinator | 实际预览→可信决定→采用+1；关闭功能后遗留queued研究预览也不消费，新采用拒绝；既有prepared事务依原恢复协议收敛 |
| 持久化 | 新 `research-template-schema.ts` + 原 `agent-schema.ts` | 原库/个人模板链上独立前向迁移，扩template CHECK；备份、行/触发器/FK/祖先校验、失败回滚。原迁移与回执不改写 |
| 导出 | 原 committed snapshot renderer、Job/lease、delivery | 只导已提交snapshot；真实预览不等于采用，Job成功不冒充用户确认 |
| 工作台 | 原 `IntakeInbox`、`PersonalRunControl` | 显示未知目标时长与实际可用能力、样片和首章门；沿用剪辑主体和顶部流程，不另建应用或时间轴 |

## 时长与字幕

个人短片 `compilePersonalDraft` 和个人TaskGate仍为1800..5400帧；研究编译与TaskGate总帧为1..108000（30fps，最多1小时）。这是边界，不是该规模性能承诺。旧`local-short-film`不在个人TaskGate这一时长分支，不能据本轮声称所有历史模板都有相同时长闭环。

单镜上限仍18000帧。独立字幕是全片绝对区间，终点扩到108000，否则23分钟整稿的第11分钟后字幕不可能表达。原生层继续核对安全整数、顺序、不重叠、段落范围和实际总帧；实际完整旁白帧数必须恰好等于影片，不能裁切/变速来贴预算。镜头caption与独立cue只选一种来源。

当前23分钟仅预算/纯计划检查；真实测时仍由未来声音服务交付。181秒合成诊断也不证明23分钟1080p吞吐、真实中文配音或业务画面质量。

## 验证与出门条件

1. 迁移：文件库原链→个人→研究，保留旧行/回执，校验备份；失败回滚可重试，篡改拒绝、重开可用；不执行回执里携带的SQL。
2. 合同/MCP：旧个人分支保持；新研究输入严格绑定；直接MCP对intake-only/缺能力/不可用Host零工作流写。
3. 门禁：首章pending/changes_requested/rejected/stale均挡后续；真实任务提交不能用整稿refs冒充首章；拒绝零预留/零revision。
4. 功能关闭：实际SQLite持久队列不新入队或取lease，不触及renderer；新授权和采用拒绝。此单测不冒称杀进程恢复或真实媒体验收。
5. 真实工程：合成1秒样片、2秒首章、181秒整稿，经HTTP/SQLite、实际原生组装/预览/采用/snapshot导出、完整解码；所有UI确认均测试凭据，不计人验。
6. 受影响旧路径回归、类型、build、冻结输入比对和未参与实现者只读复核。失败日志保留；静态复核发现不了的接线遗漏必须由真实链揭示，不能将“无开放重大问题”作为整链通过。

## 仍未完成

本片真实声音/镜头/动画、小样与完整首章人审、同研究工程修改再导出和重开、第二内容包复做。没有以新profile宣布NL-004..007完成，不进入V2/V3。声音服务手册未交接，不调用旧SAPI替代。
