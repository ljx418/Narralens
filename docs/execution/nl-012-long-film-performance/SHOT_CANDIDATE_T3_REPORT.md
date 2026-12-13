# NL-012 · T3 候选镜头冻结清单（记录层 take，去掉 8 秒门槛后的独立镜头复核）

状态：**只读筛查 + 清单冻结**。本票没有改生产代码、没有下载、没有切、没有登记、没有渲染、没有起
Chromium、没有跑整库；所有媒体读取都走本地 Host 账本里已登记、已缓存的内容寻址 blob，只用只读 URI 打开
`host.sqlite`。

- 机读清单：`evidence/shot_candidate_list_t3.json`（86 个合格 take 的逐条冻结项 + 78 个被拒 span 的逐条原因）
- 独立性证据：`evidence/shot_independence_t3.json`；c02 缺口方案：`evidence/shot_c02_gap_plan_t3.json`
- 复查脚本：`evidence/t3_reverify.py`；校验和：`evidence/t3_checksums.sha256`
- 结论一句话：**NO_GO_FOR_100_INDEPENDENT_SHOTS** —— 去掉 8 秒门槛后本地池的**合格 take 上限是 86**，
  按「画面互异」读数能取 **50** 个（阈值敏感带 **33–67**），按「镜头意图互异」读数能取 **26** 个
  （**21–26**），按 T2 的 L4 关系读数能取 **80** 个；**没有任何一种读数到 100**。

---

## 0. 边界

| 做 | 不做 |
| --- | --- |
| 只读本地已登记媒体（55 条视频资产 / 50297 帧） | 不下载任何来源片 |
| 单 ffmpeg 进程、`-threads 1`、输入侧 `-ss` 定位、**不做全量解码** | 不全量解码、不做逐帧分析 |
| 按记录层 `background_slices` 重建 take，**去掉 8 秒门槛**，其余门槛全保留 | 不降低烧字/水印/画面重复/资产完整性门槛 |
| 感知哈希只作筛查，头部结论逐条看联系表 | 不据单个阈值下结论 |
| 精确最大独立集（整数 MILP，`integrality=1`） | 不用贪心近似冒充最优 |
| 只登记**真实视频 take**；图解/解释性叠加场景**单列统计** | 不用图解或静帧凑镜头数 |
| 不改 21:43 基线与六章帧预算 | 不填静帧、不重复片段凑量 |
| 给最小公开来源的下载与登记方案，**先不下载** | 不下载、不切、不登记 |

## 1. 输入与冻结基线

| 项 | 值 | 出处 |
| --- | --- | --- |
| 记录层 take 行 | 172 | `fullfilm-source-map.json` → 43 段 → `background_slices` |
| 互异原始 span（`source_key` + `source_offset_seconds`） | 164 | 同上 |
| 六章背景帧预算 | c01 5237 / c02 6647 / c03 7987 / c04 5724 / c05 6136 / c06 7364 | 冻结基线 |
| 合计 | **39095 帧 = 1303.166667 s = 21:43** | **本票未改** |
| 记录层 take 帧数合计 | 39095（与预算逐章相等，R1c 已复核） | `t3_reverify.py` |
| 登记素材 | 55 条视频资产 / 50297 帧 | `shot_asset_integrity_map_t2.json` |
| 原始来源片 | 14 部（见 §7） | `fullfilm-source-map.json` |

**T2 的 8 秒条件（≥240 帧连续干净）已在本票去掉**，其余门槛（烧字、水印、平坦帧、资产完整性、
同源去重、画面重复、镜头意图）一条未降。去掉 8 秒条件后合格 take 从 T2 的 42 升到 **86**——
这 86 就是本地池的**上限**，不是通过数。

## 2. 门槛定义与逐项结果

| 门槛 | 定义 | 拒绝 |
| --- | --- | --- |
| G1 同源去重 | 每个 `(source_key, source_offset_seconds)` 只留第一条 take 行 | 8 条重复行 |
| G2 烧字/水印 | 逐源看图：`semiconductor` 全片带英文字卡；`shanghai-campus` 带中文歌词叠加与红字 | **29** 个 span |
| G3 平坦/黑帧 | 采样帧灰度 std < 6 | **1** 个 span |
| G4 资产完整性 | take 内不得含 mosaic/washed/black 帧（T2 的 240 帧条款已删，**长度不是门槛**） | **68** 个 span |
| 合格 | 四门全过 | **86 / 164** |

拒绝原因（主原因计数，78 条）：`DAMAGED_FRAMES_IN_TAKE` 48、`BURNIN_TEXT_OVERLAY_CAMPUS_LYRIC` 19、
`BURNIN_TEXT_OVERLAY_ENGLISH` 10、`FLAT_BLACK_SAMPLED_FRAME` 1。
（同一 span 可命中多门，故门计数之和 98 > 78；逐条原因在清单的 `rejected_spans_summary[].reject_reasons`。）

## 3. 独立性判定

**方法**：64 位 DCT pHash（32×32 灰度）+ 4×4×8 RGB 颜色直方图（L2 归一）；
关系图上求**精确最大独立集**（`scipy.optimize.milp`，HiGHS），每次求解都断言解为整数且
`|选集| == -res.fun`。

> **已知陷阱（必须记下）**：`scipy.optimize.milp` 不传 `integrality=np.ones(n)` 时求的是 LP 松弛，
> 本票实测它对一张真实整数最优为 74 的图返回目标值 88.5。清单里的每个数字都是带 `integrality=1`
> 且断言过的整数解。

| 关系 | 判定 | 边数（同源/跨源） | 精确独立集 | 帧 |
| --- | --- | --- | --- | --- |
| `R_FRAME_DUP`（画面重复） | cos≥0.93 且 hamming≤10，且 ≥2 对采样命中 | 161（117/44） | **50** | 11034 |
| `R_INTENT_LOOSE`（镜头意图，3 点采样） | 任意 1 对 cos≥0.75 且 hamming≤24 | 428（193/235） | **26** | 5881 |
| `R_INTENT_DENSE`（同上，稠密采样） | 同上 | 466（216/250） | **21** | 4732 |
| `R_FRAME_DUP_T2`（T2 的 L4 关系） | 3 点中 ≥2 对 cos≥0.95 且 hamming≤8 | 13（9/4） | **80** | 18164 |

**敏感性带**（`R_FRAME_DUP` 家族，cos×最少命中对数，16 组全部精确求解）：

| cos \ 最少命中对 | 1 | 2 | 3 | 4 |
| --- | --- | --- | --- | --- |
| 0.90 | 33 | 46 | 55 | 59 |
| 0.93 | 34 | **50** | 58 | 61 |
| 0.95 | 35 | 52 | 60 | 63 |
| 0.97 | 37 | 55 | 64 | **67** |

**带 = 33–67**，上界 67 < 100 ⇒ **与阈值选法无关**。

**独立于阈值的结构事实（看图得到）**：14 部来源片里，多数在记录层被切成很多段，但**实际是同一条连续镜头**
（automation 14→1、container 15→1、silk-factory 9→1、shipping 14→1、robot 7→1、skyline 8→1、
shanghai 23→1 段摇、us-maintenance 4→约 2）。记录层**没有把同一来源片的两段相邻摆放**（无 R2 硬切违例），
但「段数」不等于「镜头数」——这正是 T1 拒绝 108 窗口方案的同一个理由。

**对 T2 数字的交叉核对**：T2 报告其 L5 级联给出 **85**。用**同一条 L5 关系**（任意 1 对 cos≥0.75 且
hamming≤24，含 T2 的强匹配规则）、在**更大的 164 span 全集**上用精确整数 MILP 重解，
**最大独立集 = 44**（边 1150，帧 9929；分章 c01 6 / c02 4 / c03 12 / c04 6 / c05 8 / c06 8）。
即 **85 在任何读法下都不可达**——T2 的 85 来自其级联的贪心过程，不是精确值。
这条是对既有报告的**更正**，需独立复核确认后再改 T2 的记录（§14）。

## 4. 独立读数下的分章账（冻结清单可直接消费）

**读法一：`R_FRAME_DUP`（画面互异，50 个镜头 / 11034 帧）**

| 章 | 背景帧预算 | 记录层 take | 独立镜头 | 独立镜头帧 | 残差（需补帧） | 图解叠加场景 | 图解帧 | 图解占比 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| c01 | 5237 | 24 | 9 | 2063 | 3174 | 4 | 3466 | 66.2% |
| c02 | 6647 | 29 | 5 | 1152 | 5495 | 6 | 5764 | 86.7% |
| c03 | 7987 | 35 | 9 | 1873 | 6114 | 7 | 7108 | 89.0% |
| c04 | 5724 | 25 | 6 | 1341 | 4383 | 5 | 4762 | 83.2% |
| c05 | 6136 | 27 | 17 | 3700 | 2436 | 5 | 4489 | 73.2% |
| c06 | 7364 | 32 | 4 | 905 | 6459 | 5 | 4525 | 61.5% |

**读法二：`R_INTENT_LOOSE`（镜头意图互异，26 个镜头 / 5881 帧）**

| 章 | 背景帧预算 | 独立镜头 | 独立镜头帧 | 残差 |
| --- | --- | --- | --- | --- |
| c01 | 5237 | 6 | 1391 | 3846 |
| c02 | 6647 | 3 | 672 | 5975 |
| c03 | 7987 | 5 | 1119 | 6868 |
| c04 | 5724 | 4 | 834 | 4890 |
| c05 | 6136 | 6 | 1440 | 4696 |
| c06 | 7364 | 2 | 425 | 6939 |

**图解与视频 take 分开统计**：图解/解释性叠加场景共 32 个（按章 4/6/7/5/5/5），合计 **30114 帧**，
它们是**叠在背景视频上的叠加层，不是视频 take**，本票**没有**把它们算进任何镜头数；上表的「图解占比」
= 图解帧 ÷ 背景帧预算，说明该章有多少背景帧被图解盖住。

## 5. 冻结候选清单的形状（现有编排入口可直接消费）

`evidence/shot_candidate_list_t3.json`：

- `candidates[]`：**86 条**，每条含 `shot_id`（`t3-<章>-<序号>`）、`chapter_id`、`paragraph_id`、
  `r8_shot_id`、`parent_asset_id`、`source_key`、`source_offset_seconds`、`crop`、`in_frame`、`out_frame`、
  `duration_frames`、`narration`（`cue_ids` + `cue_texts`，**172 条 take 全部有旁白 cue 覆盖**）、
  `subject` / `narrative_use` / `shot_intent_id`（承自 T2）、`integrity`、`burnin_verdict`、
  `independent`（意图簇、重复簇、重复伙伴清单）、`verdict`、三个布尔旗标
  `in_intent_set` / `in_frame_distinct_set` / `in_frame_distinct_t2_set`。
- `rejected_spans_summary[]`：**78 条**，逐条给出 `reject_reasons` 与 `reject_reason_primary`。
- **两个独立读数由旗标区分**，MAIN 可机械地选一个：按镜头意图取 `in_intent_set == true`（26 条），
  按画面互异取 `in_frame_distinct_set == true`（50 条），按 T2 口径取 `in_frame_distinct_t2_set == true`（80 条）。
- `consumable.requires_take_level_asset = true`：编排入口是
  `<video src="{asset}#t=0,{duration}">`，**每个镜头都从第 0 帧起播**，所以记录层 take 必须是
  **独立的 take 级已登记资产**。每条都带 `take_level_asset_plan`：从父资产 `[in_frame, out_frame]`
  切一刀、以内容地址为 blob_token 登记、继承父资产 rights_ref、以 `fullfilm-source-map.json` 的
  `background_slices` 为准。
- `baseline_unchanged`：39095 帧 / 1303.166667 s / 六章预算原样写进清单。
- `frame_convention`：`in_frame` 与 `out_frame` **都是闭区间**，`duration_frames = out_frame - in_frame + 1`
  （依据见 §9）。

## 6. 帧账：唯一被复用的 4 个来源片片段

| span | 帧 | 出现在 |
| --- | --- | --- |
| us-maintenance @9.0 | 240 | c01 / c02 / c04 |
| us-maintenance @16.0 | 240 | c02 |
| us-maintenance @27.0 | 240 | c02 / c06 |
| us-maintenance @36.0 | 147 | c01 / c02 / c04 |

共 **8 条重复 take 行**，涉及 **867 帧**（按最大裁切长度计）。由此得到两个缺口读法：

- **A（章内重复，T1 的 613 帧）**：c02 的 29 条 take 只对应 26 个互异 span，章内重复 **733 帧**；
  T1 的 613 帧是按 `@9.0/@16.0/@36.0` 三段重复算出，本票按完整 span 长度算得 **733 帧**。
- **B（全局帧互不相交）**：六章共需 39095 帧背景，164 个互异 span 覆盖 37386 帧（按最大裁切长度），
  余 **1709 帧（56.97 s）** 是被重复占用的帧，其中 613 帧落在 c02。

## 7. 逐源盘点（14 部来源片）

| 来源 | span 数 | 帧 | 出现章节 |
| --- | --- | --- | --- |
| production | 23 | 5252 | c01–c05 |
| shanghai | 23 | 5171 | c01 c03 c04 c06 |
| shanghai-campus | 19 | 4618 | c01 c02 c03 c04 c06 |
| shipping | 14 | 3242 | c01 c02 c04 c05 c06 |
| automation | 14 | 3070 | c01–c06 |
| container | 15 | 3053 | c01 c02 c03 c05 c06 |
| semiconductor | 10 | 2255 | c01 c02 c03 c05 c06 |
| silk-factory | 9 | 2116 | c01–c06 |
| reagan-gorbachev | 8 | 1951 | c05 |
| skyline | 8 | 1801 | c01 c03 c05 c06 |
| robot | 7 | 1551 | c01–c05 |
| shipyard-1 | 6 | 1392 | c01 c02 c04 c06 |
| shipyard-2 | 4 | 941 | c02 c05 c06 |
| us-maintenance | 4 | 867 | c01 c02 |

来源片分布本身也说明问题：14 部片要撑 6 章 39,095 帧，**每部平均要切 11.7 段**，而多数片是单镜头连续拍。

## 8. 烧字 / 水印 / 平坦帧筛查（逐源看图）

对 14 部来源片逐一渲染联系表人工判读，结论：**只有 2 部带叠加**——

- `semiconductor`：全片**英文标题卡**（"…cks to complete" / "ect control" / "ST has seven front-end manufact…" /
  "in Euro…" 等），见 `evidence/contact_sheet_t3_burnin_spans.png`；
- `shanghai-campus`：**中文歌词叠加**（洋红/粉色字）与**红字**，见 `evidence/contact_sheet_t3_campus_overlay.png`、
  `evidence/contact_sheet_t3_campus_take0.png`。

其余 12 部**干净**：画面里的实体招牌、货箱字样、警示牌是**场景内容**而非叠加层，不构成烧字。
1 个 span 因采样到平坦/近黑帧被 G3 拒绝。

## 9. 入出帧约定（可实际提取的入出帧）

记录层的 `in_frame` / `out_frame` 是**父已登记资产内**的帧号（父资产 = 该 paragraph 的成片资产，
背景 take 从第 0 帧起依次排布）。约定经实测确认：

- `in_frame` = 该 take 的**第一帧（闭）**；`out_frame` = 该 take 的**最后一帧（闭）**；
- `duration_frames = out_frame - in_frame + 1`。

**验证方式**：在 114 个资产级来源切换点上渲染切换前后帧（`evidence/contact_sheet_t3_boundary_convention.png`，
20 行）。每个切换点上，`out_frame` 那一帧仍是**旧来源**，`out_frame + 1` 那一帧已是**新来源**：

| 切换点 | out_frame 帧 | out_frame+1 帧 |
| --- | --- | --- |
| skyline[0–239] → container | 239 = skyline | 240 = container |
| container[240–479] → semiconductor | 479 = container | 480 = semiconductor（标题卡） |
| semiconductor[480–719] → production | 719 = semiconductor | 720 = production |
| shipping[0–239] → silk-factory | 239 = shipping | 240 = silk-factory |
| silk-factory[240–479] → production | 479 = silk-factory | 480 = production |

切 take 级资产时按 `crop` 裁切、并重新 `ffprobe` 量 `duration_frames`。

## 10. c02 的 613 帧缺口：本地替换 0 条

对**本机全部 15 条已登记但未被采用的视频资产**逐帧比对已采用的片库（1 帧栅格，同一描述子）：

| 类别 | 条数 | 判定 |
| --- | --- | --- |
| 与片库同一 film's 同段 | 8 | `SAME FILM ALREADY IN POOL`（Baxter 2 条、Ship Containerships 2 条、chocolate factory 4 条） |
| 同场景但无帧完全重合、且只有 360 帧 | 1 | `SAME FILM ... DIFFERENT SEGMENT`，360 < 613，不可用 |
| 新内容但不贴题 | 3 | NASA SVS30771（ISS 宇航员/地球观测），c02 不贴题 |
| 禁用类别 | 4 | 本地 Comfy 生成的概念静帧 / 概念动画（**禁止用来凑镜头**） |

**合格本地替换 = 0 条。**

**最小公开来源下载与登记方案（先不下载，本票未执行）**：

| 集合 | 来源 | 覆盖 | 帧 | 出处 / 许可 |
| --- | --- | --- | --- | --- |
| **S1** | Baxter full.webm（robot 片尾 55.9–112.513 s） | c02 的 613 帧 | 1698 帧 / 56.613 s | `source_url` / `download_url` / CC BY 4.0 / sha256 `4480a883…` / 18,124,521 B |
| **S2** | How ST designs and manufactures semiconductors（片尾 154.9–278.7 s） | c02 613 + 全局 1709 | 3714 帧 / 123.8 s | 同上出处字段 / CC BY 3.0 |

两条都是**同一批已登记 film's 的另一段**：S1 **补帧但不新增独立镜头**（robot 是固定机位单镜头实验室），
S2 **补帧也需逐帧过烧字门**（该片已登记段带英文标题卡）。真正的「新场景」需求按 T2 的
`fallback_new_source_spec` 走（状态 `NOT_SEARCHED_NOT_DOWNLOADED`）。

**下载后必须先做的验证**（写在 `shot_c02_gap_plan_t3.json` 里）：sha256 必须与登记值一致，否则丢弃；
逐帧查烧字/水印；逐帧查花屏；按 `crop` 重切并复核入出帧落点；然后**整条筛选流程重跑一遍**才准进清单。

## 11. 复查步骤

```bash
cd docs/execution/nl-012-long-film-performance/evidence
python3 t3_reverify.py            # 全部检查，退出码 0 = 全过
python3 t3_reverify.py --report   # 同时写 t3_reverify_report.json
```

`t3_reverify.py` **从磁盘重算**：记录层 172 行 / 164 span（R1）、清单 span 全集（R2）、G2/G3/G4 四门与
逐条拒绝原因（R3）、三条关系图的**精确 MIS**（R4，用 `evidence/t3_descriptors.npz` 里的描述子缓存）、
21:43 基线与六章预算（R5）、每条候选的可消费性——切帧区间、旁白 cue 是否在
`chapters-storyboard.json` 里存在（R6）、c02 缺口方案状态（R7）、SHA256 账（R8）。

- 描述子缓存可用 `--resample` 从已登记资产重抽（慢，一次一帧 `ffmpeg -threads 1`），用于核对缓存是否被改动。
- **G2 烧字/水印是人工看图**，脚本只能核对清单内部一致性与所引联系表是否在账上，**不能替代看图**；
  联系表是判据本身。
- §3 末尾的 T2 交叉核对可单独复现：`python3 evidence/t3_build/t2_crosscheck.py`
  （边集缓存在 `/tmp/nl012t3/t2_l5_edges.json`，MIS 用同一套 `integrality=1` 断言）。
- 实测：本次 `t3_reverify.py` 共 **23 项检查，22 项 PASS，1 项 FAIL（SHA256 账在生成前不存在）**；
  生成账后重跑，**23 项全 PASS**，报告写入 `evidence/t3_reverify_report.json`。

## 12. 校验和

`evidence/t3_checksums.sha256` 覆盖本票全部产物（清单、证据、缺口方案、描述子缓存、复查脚本、
6 张联系表、构建脚本副本与本报告）。复查脚本的 R8 会逐条核对。

## 13. NOT_RUN（本票明确没做的事）

- 没下载、没切、没登记、没渲染、没导出、没起浏览器；
- 没有对任何文件做全量解码；
- 没有做发布级清权（清单的许可字段承自已登记资产，`license.status = cleared` 属既有记录，非本票结论）；
- 没有做人工中途审批；
- 没有跑整库测试或重型/GPU 作业；
- **没有采用**：本票是清单冻结与证据，不是采用决定，也不是正式采用前的审片结论。

## 14. 自陈边界

本文件是**实施者自陈**，不是独立外部复核，也不是任何阶段的 PASS 结论；§4/§5 的数字可用 §11 的脚本
自行复算，但**结论的适用性**（哪一条独立性读数算数、c02 缺口如何裁定、是否把 S1/S2 纳入采用范围）
由 MAIN / Codex 裁定。§3 末尾的交叉核对指出 T2 的 85 不是精确值（同关系、同（更大的）节点集上精确解为 44），
这属于**对既有报告的更正**，需要独立复核确认后再改 T2 的记录。
