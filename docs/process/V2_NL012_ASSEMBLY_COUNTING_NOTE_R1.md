# NL-012 装配与独立镜头计数

依据 [素材范围复核](V2_NL012_INTAKE_SCOPE_REVIEW_R1.md) 和 [零下载选窗回执](V2_NL012_ZERO_DOWNLOAD_WINDOW_RECEIPT_R1.md)。

## 装配与计数处置 2026-12-14T01:24:25+08:00

按现有 100+ 独立镜头验收口径，已登记资产内的重切可以进入装配候选。对同一上游连续镜头的重切、裁剪和重复使用，仍按一个镜头统计。零下载回执的 25 条窗口可用于改善四个缺段的画面，均不增加独立镜头数。47 个已证镜头保留，距 103 个目标还差 56。49 与 64 仍为条件值，R1 权利依据、R6 时间基准和 TrainingWome 的历史类比用途须分别核实。c04-p03 的新来源缺口保留。

选窗与重切实施仍须遵循已有的逐段用途、权利和五门检查。此处只确定计数方式，无素材写入、下载或重型运行。

## B1 与 B5 权利来源复核

- B1（DVIDS 998691）发布方条目明确标注美国公共领域，署名 Staff Sgt. Raquel Birk。沿用现有一般保障作业示意用途。逐帧时间基准 R6 仍未通过。 [DVIDS 原条目](https://www.dvidshub.net/video/998691/broll-us-kenya-maintenance-teams-conduct-vehicle-recovery-sustainment-training-during-justified-accord-2026)
- B5（DVIDS 958544）由美国陆军报道链接到对应视频。Commons 对同编号文件单独给出美国公共领域及拍摄与制作署名。DVIDS 视频直链在本次核对未打开，证据为陆军报道与 Commons 对照。 [陆军报道](https://www.army.mil/article-amp/284666/secretary_of_the_army_tours_powidz_aps_2_worksite_in_poland_on_first_visit_to_europe) · [Commons 文件页](https://commons.wikimedia.org/wiki/File:Secretary_of_the_Army_tours_Powidz_APS-2_worksite_in_Poland_on_first_visit_to_Europe_(958544).webm)
- 两条候选以本地编辑示意为范围，保留署名、条目链接与发布方关于第三方权利及不得暗示背书的原始说明。源条目权利证据可用于后续 R1 审核。实际剪辑、发布批准以及独立镜头计数仍按原流程。本次仅查条目，未下载媒体或改动冻结台账。 [DVIDS 使用说明](https://www.dvidshub.net/about/copyright)

## B5-S08 本地身份与待确认项

本地 `slot_b5s08.mp4` 重新计算的 SHA-256 为 `e83d2dc5bb7382612697a9d23091e4c8b0eea730f16fa35f8320d91504460daa`，与 C1 回执一致。ffprobe 读取视频流为 30/1 fps、70 帧。既有 C1 记录覆盖这 70 帧，并以代理目视筛查标注烧字结果。新建权利证据与该回执通过素材条目编号 958544 对应。

R6 的历史记录有冲突。台账顶层将 B1、B5 都列为受阻，单窗理由却标记 B1 only。容器帧率只能证明本地成品规格，无法核实 B5 从上游 29.97 到 30 fps 的逐帧对应。保留 B5 为未计入候选，待既有来源映射能给出独立证据或取得可核对上游文件。正式数量仍为 47/103。

另核实当前实施树 `contracts/agent-driven-a.registry.json` 仍标记为未冻结候选，并把完整后期／长片列为延后。NL-012 已获批准纳入 V2 计划。公开创作入口是否启用长片、实际验证采用哪个入口和注册版本，仍须在窗口放行前按权威合同对齐。

已核对 [原始切片脚本](../execution/nl-012-long-film-performance/evidence/c02_p05_r3_slot_render/scripts/prepare_media.sh) 与 [候选对照回执](../execution/nl-012-long-film-performance/evidence/c02_p05_r3_slot_render/COMPARISON_NOTE.md)。脚本对 B1 按 1196–1274 帧切片，对 B5 按 1099–1168 帧切片，两条均执行 `setpts=N/(30*TB)`。候选回执也明确将逐帧落位未核标在两条上，因此按 B1 与 B5 都缺 R6 证据处理，直至逐帧核验。现有 70 帧本地成品的身份可追溯至 C1 回执。
