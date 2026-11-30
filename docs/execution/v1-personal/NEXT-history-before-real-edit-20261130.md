# NEXT：Codex直接完成个人V1（当前事实）

## 最新接续事实（优先于以下历史过程条目）
- W HEAD=a7b9f29；B流程8ea3753；MAIN唯一writer。原六PROC0 WIP保全，不恢复Claude/079。
- 首片真实95.833秒/2875帧1080p+全decode/QC已完成；原project_4e27e06461904a3e852a910a4bf0c1d2 revision2/snapshot7bb2d63a/source_digest72ef163b保留。成片ff34750a…，W var/v1-personal/film-001-evidence/final-1080-001.mp4。
- **真实浏览器011 PASS_DEVELOPER_UI_ONLY**：正常root打开保留工程→原生hydration完成→CDP真实点选DOM镜头→NativeAck instance_generation14/revision2/同snapshot；原始中文WAV经真实film-sound请求哈希52f62e…一致，浏览器decode 48kHz/单声道95.833秒，未播放声音；DeliveryCard完整下载/hash校验并静音预览1920×1080成片。截图real-workbench-ui-011，非人验。
- Host14 PID1774264已由stop session92155 exit0确认，launcher69118 exit0；browser011 session5384 exit0并关闭profile。当前无自有Host/browser/renderer。
- 主要性能根因有CPU采样：PersonalCapabilities.readiness被options.instance()→grant.isCurrent反复触发同步文件hash，拖到25秒；生产启动代次现在独立instanceGeneration getter，保留正常能力/执行准入hash；真实Host13/14读取降至约20–33ms。
- 原生读链修复：Host/workspace代次分离（3个witness用workspace）；空选择前置拒绝；created不读legacy inventory；captions由真实reader返回，完成后access.recheck，所有handle释放；原WAV的film-sound去参数后直接流原bytes。避免源内缓存，controlled下frame/poster/wave/loudness/history拒绝；面板明确缩略图/波形暂不可用及选镜/Agent修改引导。ADR-personal-native-read-boundary.md记录限制，不宣称R4全功能。
- 旧K04失败根因已证：未接受R6 custodian自身hash与cache-worker-integrity.json不符，均出fd2bd2b，本轮未改。缓存producer不在个人SnapshotRender/NativeRenderer出片链；不刷pin求绿、不进PROC0。123项读取捕获120PASS/3FAIL，原失败保留，旧K04为FAILED/deferred说明，不计PASS；后两项ROOT_BUSY同根未证。
- 临时profile/log源码已从adapter/creationApp/gateway/Reader/cache-supervisor显式撤掉。CPU profile Wvar/native-read-001.cpuprofile和诊断日志保留；cache supervisor源码回到HEAD未改。
- native-read-checks-005(34tests)/006(32tests)类型/对应测试/build全0；006阻断history源内目录副作用。当前native-read-final-checks-001 session62569运行：类型→Host9/workspace1/Host变更/真实workspace替换三反例→build→Intake headless(Network.enable纠错后)。终态前不改W。
- 下一：显式提交读链修复checkpoint；Skill正常制作入口完善。原同工程storyboard v2修概念卡/来源字幕（保原素材和成片）、工作台Run授权/审片→受控采用revision3→真实再导出/重开；第二主题已备outline002和narration-request002，尚未实际配音/出片。
- WSL /仍约2GB空闲，主要其他项目fams-*占用，未删任何文件。最终组合门/独立外审/中文HTML/人验未完成，IMPLEMENTING_NOT_V1_READY。

## 授权与目录
用户已批准方案A、MAIN Codex直接实施至V1。Claude保持停止，不等额度；不进V2/V3、不恢复079/未接受PROC0工具。MAIN唯一产品writer；阶段末未参与者独立审查，自测不自签外审/人验。
B=/mnt/c/workspace/videoworkline/Narralens（权威文档）；W=/mnt/c/workspace/videoworkline/Narralens-agents/main-integration（产品）。W branch=agent-driven/main-a-integration；最近已提交21ea072，完整SHA/dirty以git为准。原6路径PROC0 WIP逐字节保全、未提交，不reset/stash/clean/add-all。

## 真实进展与边界
- a9798b8 / a58c3f6：实测旁白/下载素材/Comfy真实生成及代理；个人固定模板、持久预览与源采用装配。5f07311：真实snapshot附件角色。
- fffd8b4：原持久Job上的实际快照渲染/全decode/QC/交付、显式个人模板SQLite前向迁移（保旧DDL/数据/备份）、真实能力登记、MCP个人合同扩展。production-delivery-checks-004实际60秒1800帧诊断链PASS，非中文混合片/浏览器/人验。
- a9d5561：既有M5成片下载/完整hash核验/静音预览；复用Gateway原二进制alias读实际ready Job/manifest；个人阶段名/真实preview Job观测。workbench-delivery-checks-002四文件134项、类型、build全0；之后还修改过后端及用途提示，最终组合build待做。
- e5bbd92：真实launcher发现内部点号能力名不符合公开ID，映射为下划线；真实launcher+HTTP+stdio回归1 PASS/7 SKIPPED，非8项全过。个人本地非商用用途保commercial_use=false，不改成可商用；旧默认/unknown/restricted仍拒。personal-use-checks-001三文件18项+类型0（实际60秒组装/预览/证明/采用/导出）。capability源/用途指纹随后纳入policy，见checkpoint说明。
- 中文旁白10段2875帧/95.833秒；NASA Johnson SVS30771实拍、Comfy图和H3视频及1080p代理真实完成并保留。旧SVS2649是可视化不能冒充实拍。素材在W/var/v1-personal；4份逐字节平铺副本在creator-inputs。
- 已有中文混合粗剪与采用，但没有1080p正式成片完成，没有工作台浏览器编辑/人验PASS。declaration=IMPLEMENTING_NOT_V1_READY。

## 最新真实状态（覆盖历史LIVE记录）
- 真实project_4e27e06461904a3e852a910a4bf0c1d2，同runtime=/home/administrator/.local/state/narralens-v1-personal-film-001。
- 002真实完整粗剪已成功：2875帧/95.833秒/960×540，复制W/var/v1-personal/film-001-evidence/full-preview-960.mp4，SHA256=306996f8cc6e172359cfdc6f07c7150bd7cd609546b18b30954ea27b0f0c5f5d。已受控采用为revision2/snapshot7bb2d63af8cad63451ec6a783c138833c816536dae50bd9625c324748c4faefd。自动UI决定仅开发演练，非人验。
- 同一Run run-64e99b52-6618-4767-9fe5-62f7e0e04259已resume，脚本002随后在context.read失败，未发正式导出。禁止重做预览/采用替代接续。失败记录完整保留。
- 诊断004证明adapter误拒producer输出的静音/contain属性。当前未提交批次明确建模muted/layout_box并让未建模legacy写入拒绝；005在真实保留工程上context.read成功、problems=[]，before==after，没有源码写入或任务派发。
- 原生decimal秒投影发现130/30被floor为129产生1帧重叠，已限于距离整数帧1e-9的表示误差归一；真正subframe仍floor/ceil。001..003真实读取失败保留，004已闭环；根因是原生box字段，非fixture豁免。
- 003正式导出已成功：原revision2，1920×1080/2875帧/95.833秒，技术QC与完整decode通过。owner GET下载90562374bytes，SHA256=ff34750aaa9314a3116b0fb50e1ff538494b548fc90c44ea2f378eedbdea51e4，W/var/v1-personal/film-001-evidence/final-1080-001.mp4；证据real-delivery-success-003.json。没有浏览器修改/人听审/人验PASS。
- Host5 PID1698587已由原launcher stop确认：80167 exit0 host.stopped generation5，80531/15988/77895均终态exit0。当前没有自有Host/renderer；不要恢复过期LIVE。
- 下一工作台入口批次已接入W、尚未提交：根IntakeInbox、同scope原Run授权、M5保存内容文案；Intake只读creation_decision回传实际同owner/当前版本/未过期的原UI确认，使普通Agent能接续project.create，无新tool/Agent审批。原31路径不改，新增owner UI GET/intakes及静态CSP validator；receipt过期next_actions明确回确认。
- workbench-entry-checks-001五文件66项PASS；002类型0、4文件14项、build0。实际curl下载port004完成83,962,833 bytes/原NASA SHA相同，003旧Node ETIMEDOUT失败保留；不授license。固定source-only tools/personal-media.ts已通过2项测试，不读HostDB/UIsecret，不写author。
- 当前workbench-entry-headless-001 session97643正在执行类型/build/实际浏览器确认，源码冻结；终态前不改W。
- projection-read-checks-004已全部终态PASS：类型0、33单元通过、3秒真实预览/采用/HTTP读取1通过/3未选。003失败证明固定parser把CSS定位拆成box，现已明确映射并补反例。显式检查点W=238f586；原6PROC0WIP逐字节核对一致。
- font误判已更正：系统WenQuanYi含中文，真实4帧可读。仅自建msyh symlink/空目录已核定并撤销，无字体下载/系统字体删除。音频未人听审。
- 实际Node下载port连接超时，失败003保留；curl固定HTTPS HEAD probe004 exit0/200。后续接正常网络transport，不凭mock称下载通过。

## 紧接着的实施
1. 等当前类型/投影/3秒真实读取验证终态，修普通失败并封存显式路径检查点；六PROC0 WIP保持。
2. 用原launcher启动同runtime（local assets仍creator-inputs）。新MCP接续只读context/run，task.prepare render_snapshot delivery attempt1，use_host_render_defaults:true。原Run/授权若过期按原合同明确更新，不手改DB，不重做成功粗剪。
3. 正式1080p交付/真实decode后做普通工作台入口：Intake确认、Run授权、现有M5已采用文案；固定候选准备CLI接现有下载/配音/Comfy。详WORKBENCH_CREATOR_GAPS.md。
4. headless普通工作台原生loaded ACK、改镜/字幕/旁白、受控采用和再导出、下载核验；关服重开和第二主题真实制作。
5. 同候选组合门/build/未参与独立审查/中文HTML；停个人V1人验入口。不代签人验、不进入V2/V3。

## 停止边界与短goal
仅必要人工决策/授权、真实外部阻塞或V1人验入口停。普通代码/测试失败由MAIN闭环；保原素材/工程/成片，headless静音，不抢焦点、不擅自下载模型/付费/外传/J盘。
“按方案A读本NEXT接续，先保全WIP和核进程，修完真实出片与普通工作台入口，在同工程完成改片重导出、重开和第二主题；集中真实验证/未参与者审查/中文HTML后停在个人V1人工验收入口，不等Claude、不进V2/V3。”

历史接续已归档NEXT-history-20261130.md；其过期进程和状态不得覆盖本文件。

本轮流程落盘已在B提交8ea3753（AGENTS/03/06/11），仅显式四路径，其他原dirty保全。工作台下一批草稿在ui-batch-001，尚未接入W/未测试，不能称功能完成；second outline002是开发测试主题，未代签创作者确认。collect-real-delivery-003.mts等待003真实ready后走原owner binary download核ETag/hash，不能在Job仍running时执行。
