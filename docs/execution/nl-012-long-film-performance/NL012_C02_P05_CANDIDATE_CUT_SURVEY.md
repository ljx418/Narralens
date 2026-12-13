# NL-012 c02-p05 候选剪辑勘察（B1 / B5 / B3，一次本地复用）

**状态：候选勘察（survey）。本文件不采用、不登记、不重渲任何素材。**

- 取件范围：只取 B1、B5、B3 三条 **480p 公开派生件**，各一次本地下载（合计 15,751,941 B）。**未取原版、未扩批。**
- B4（原发布页注明有授权曲库音乐）本轮跳过；B6（港口）不在缺口。
- 派件：`task_a24c221983c7` / `ctx_de10456eed4c`（2026-12-09）；协调方 `term_d0609fcf-56a7-4c1a-8aa3-e353fb2b0544`。
- 证据目录：`evidence/c02_p05_cut_survey/`（**34 文件 / 3.7 MB**，`sha256sum -c SHA256SUMS` 34/34 OK）。

---

## 0. 口径声明（先读这一段）

本文件出现四套口径，逐处标注，不混用：

| 口径 | 含义 | 出处 |
| --- | --- | --- |
| **A 章节内互异** | c02 章节内互异帧 6,034 / 需求 6,647 ⇒ 缺 **613 帧（20.4 s）** | 冻结 T4 账重算（上一票） |
| **B 段内独占** | c02-p05 独占 360 / 计划 973 ⇒ 缺 **613 帧（20.4 s）** | 同上 |
| **C 场景级** | p05 今天只有 1 条来源片（`us-maintenance`）的 4 个区段 | `fullfilm-source-map.json` |
| **D 原镜头级（本票实测）** | 逐**原镜头**数帧：身份 = 上游文件 + 连续区间；同一原镜头只计一次 | 本票实测（§3、§4） |

要点三条：

1. **613 是记录层的目标估计，不是本票实测。** 口径 A 与口径 B 是两条互相独立的推导，同得 613。
2. 上一轮沟通中出现的 **633 是笔误，已撤回**（协调方裁定，`msg_422d1a1b67bd`）。本票**不以任何预设值当成功**，§8 只用实测的原镜头数与帧数说话。
3. 本票的产出单位是**候选窗口**：每个窗口自带帧区间、源时长、落格帧数、可读性事实、灰区事实与字节摘要。

---

## 1. 缺口是怎么来的（记录层事实，供对照）

`c02-p05` 的计划 973 帧 = `us-maintenance` 一条来源片的 4 个区段（@9.0 s 240 帧、@16.0 s 240 帧、@27.0 s 240 帧、@36.0 s 253 帧，源片 sha256 `a903db9e…9ee46`）。其中 @9.0 / @16.0 / @36.0 的前段在 c02 内部被 `c02-p04` 复用 ⇒ 重复 240+240+133 = **613 帧**，同时使 p05 的段内独占只剩 240+120 = **360 帧**。

p05 的旁白原文（冻结账 `c02_paragraph_ledger.json`）：

> 这里有一个能落到**实处**的例子。美国政府问责局在 2025 年公布的一份报告里，检查了十八类陆军和海军陆战队地面车辆，指出**零件、技术资料和维修人员**等问题会影响装备可用性。……但它提醒我们：**仓库里有，和需要时能用，隔着一整套保障体系。**

⇒ 本票的贴题判据就是这三个子命题（零件 / 技术资料 / 维修人员）+ 仓储与维护场景。

---

## 2. 取件：网络与占盘

| 键 | DVIDS | Commons 条目 | 480p 派生件字节 | sha256 | 帧 | 源帧率 | 栅格 | 时长 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| B1 | 998691 | `File:Broll- US, Kenya maintenance teams conduct vehicle recovery, sustainment training during Justified Accord 2026 (998691).webm` | 5,973,434 | `dfae2380172c90f7dd7074f8e76e599d1bf4abf90c4e57bbee0e770f1aba765b` | 1,496 | 30000/1001 | 854×480 | 49.916 s |
| B5 | 958544 | `File:Secretary of the Army tours Powidz APS-2 worksite in Poland on first visit to Europe (958544).webm` | 7,547,057 | `0982b5d1175e91487923c0c5ced9c251736ed4c8de0c4f221a341b5f59fefc7d` | 1,714 | 30/1 | 854×480 | 57.133 s |
| B3 | 956632 | `File:Bradley Crewmember (19C) Vehicle Maintenance (956632).webm` | 2,231,450 | `ab61bb3b0318942723fb0ca6de487bfc5a174dcf3b43e691d205e5777cc8eaa6` | 659 | 30000/1001 | 270×480 | 21.988 s |

- 三条派生件的实测字节与 Commons 记录的 `Content-Length` **逐条一致**（5,973,434 / 7,547,057 / 2,231,450）。
- 每条派生件 = **vp9 视频 1 条 + opus 音频 1 条**，无字幕流。**音频全部弃用**（理由见 §7.4）。
- 网络合计：媒体 15,751,941 B ＋ 元数据/原页 HTML **443,196 B**（Commons JSON 59,648 B、DVIDS 三条条目页 3×≈76 KB、一份版权页 42,292 B、一份 Commons wikitext 2,397 B，另有 3 次 DVIDS `/video/<VIRIN>` 的 404 页共 110,202 B 未入库）＝ **约 16.2 MB**；其中入库的原页快照 **333,094 B**。
- 本地工作目录 `/tmp/nl012c02` 共 **78,855,683 B（≈76 MB）**：媒体 15.0 MiB ＋ 32×32 描述符原始帧 11.3 MiB ＋ 探针图 20.8 MiB ＋ 窗口静帧 ≈26 MiB ＋ 元数据/原页 0.4 MiB。**repo 内只落 JSON / 预览缩略图 / 原页 HTML（3.7 MB / 34 文件），不落媒体。**
- **未复建 T5 大缓存、未重扫整片、未登记、未采用、未重渲。**

---

## 3. 逐原镜头实数（口径 D）

切点用两套规则分别算，结果都记录：

- **口径 A′（T4 冻结硬切规则）**：rgb-hist 余弦 < 0.80 **且** pHash 汉明 ≥ 12（与已采纳池 43 条资产所用的规则逐字一致，函数同出于 `evidence/t5_trainingwome/scripts/t5_describe.py`）。
- **口径 B′（场景分 ≥ 0.20，256 宽）**：更细的编辑切点。

### 3.1 B1（1,496 帧 @29.97）

T4 硬切口径下的原镜头（`shots_B1.json`，id `S00`–`S03`）：

| 原镜头 | 帧区间 | 帧数 | 源时长 | 内容 | 判定 |
| --- | --- | --- | --- | --- | --- |
| S00 | 0–1008 | 1009 | 33.667 s | 车下作业（两个机位；场景分在 22.061 s 处切一刀） | 候选（备选） |
| S01 | 1009–1195 | 187 | 6.240 s | 医护 + 救护车（场景分 33.673–39.913 s） | **排除**（贴题外） |
| S02 | 1196–1494 | 299 | 9.977 s | 日间 · 发动机舱 · 两人检修（场景分 39.913–49.889 s） | **主候选** |
| S03 | 1495 | 1 | 0.033 s | 片尾空白 | 排除 |

S00 内部（场景分口径）的两个子窗：

| 子窗 | 帧区间 | 帧数 | 源时长 | 内容 |
| --- | --- | --- | --- | --- |
| B1-A | 0–661 | 662 | 22.089 s | 车下作业 · 第一机位（两名士兵伏在车底） |
| B1-B | 662–1008 | 347 | 11.578 s | 车下作业 · 第二机位 |

**口径差异（重要）**：T4 硬切规则把 0–33.634 s 判成**一段**（1009 帧），场景分在 22.061 s 处切一刀 ⇒ 表面上是 2 段，实质是**同一活动的两个机位**。按 T4 的原镜头身份口径（上游文件 + 连续区间）计，它是 **1 个原镜头**；取其中任一机位或子窗都不重复计数。这正是"同一原镜头只计一次"的情形。

### 3.2 B5（1,714 帧 @30）

T4 硬切口径下的原镜头（`shots_B5.json`，id `S00`–`S14`；本片两口径基本一致）：

| 原镜头 | 帧区间 | 帧数 | 区间 (s) | 内容 | 判定 |
| --- | --- | --- | --- | --- | --- |
| S00 | 0–117 | 118 | 0.000–3.939 | 开头 / 室外列队走动 | 排除（贴题弱、过短） |
| S01 | 118–258 | 141 | 3.939–8.639 | 仓库主通道（宽景） | 候选（次） |
| S02 | 259–410 | 152 | 8.633–13.667 | **装备间**：红色动力机组 + 大风管 + 人员 | **主候选** |
| S03 | 411–539 | 129 | 13.700–17.967 | 库门/室外 | 排除（贴题弱） |
| S04 | 540–645 | 106 | 18.000–21.500 | 室外列队 | 排除（贴题弱） |
| S05 | 646–752 | 107 | 21.533–25.067 | 明亮走廊 | 排除（贴题弱） |
| S06 | 753–924 | 172 | 25.100–30.800 | **士兵讲解红色泵组 + 墙上技术图** | **主候选** |
| S07 | 925–1098 | 174 | 30.833–36.600 | 货架通道 + 箱（人物占比高） | 候选（次） |
| S08 | 1099–1188 | 90 | 36.633–39.600 | 仓储货架 + 纸箱（前景） | 候选（次） |
| S09 | 1189–1370 | 182 | 39.633–45.667 | 室内列队/讲解（人物主导） | 排除（贴题弱） |
| S10 | 1371–1478 | 108 | 45.700–49.267 | 室外走动（尾段含平面帧） | 排除 |
| S11 | 1479–1492 | 14 | 49.300–49.733 | 过渡 | 排除 |
| S12 | 1493–1672 | 180 | 49.767–55.733 | **烧录 Army Materiel Command 台标卡** | **排除** |
| S13 | 1673 | 1 | 55.767 | 单帧 | 排除 |
| S14 | 1674–1713 | 40 | 55.800–57.100 | **烧录社交媒体推广卡** | **排除** |

场景分口径在 S00 内部另有 0.339 s 的一个小切点、S11 内部有 0.306 s 与 0.167 s 两个过渡切点，其余与 T4 口径一致。

### 3.3 B3（659 帧 @29.97）—— 全部排除

T4 硬切口径下的原镜头（`shots_B3.json`，id `S00`–`S13`；场景分在 S05/S06 之间多切一刀 0.034 s，其余一致）：

| 原镜头 | 帧区间 | 帧数 | 内容 |
| --- | --- | --- | --- |
| S00 | 0–41 | 42 | 竖构图 + 烧录字幕 |
| S01 | 42–70 | 29 | 同上 |
| S02 | 71–116 | 46 | 同上 |
| S03 | 117–160 | 44 | 同上 |
| S04 | 161–191 | 31 | 同上 |
| S05 | 192–220 | 29 | 同上 |
| S06 | 221–251 | 31 | 同上 |
| S07 | 252–372 | **121** | 同上（**全片最长段**） |
| S08 | 373–435 | 63 | 同上 |
| S09 | 436–478 | 43 | 同上 |
| S10 | 479–519 | 41 | 同上 |
| S11 | 520–553 | 34 | 同上 |
| S12 | 554–599 | 46 | 同上 |
| S13 | 600–658 | 59 | 同上（尾部 U.S. ARMY 台标卡） |

排除理由（三条都成立，任一条即足以排除）：

1. **每个镜头都烧录了英文字幕**（黄色衬线字幕，例如 `Bradley Crew Member (19C) Is One Of The Newest Military Occupational Specialties (MOS) in The U.S. Army`）。字幕是叙述词而非技术标注，留在画面里会被误读为成片自己的说明文字；去字幕超出"轻抽帧"范围。
2. **竖构图 270×480**：裁成 16:9 只能从 270×480 里横切 270×152，栅格过小且必然切掉人物；没有"独立画面且安全裁切"可取。
3. **最长原镜头 4.037 s**（121 帧），供不上任何一条 8 s 量级的自然段。

---

## 4. 候选窗口逐条判定

可读性取窗口内**480p 全分辨率**的灰度统计：`gray_mean_p50`（亮度）、`gray_std_p50`（对比度）、`edge_energy_p50`（相邻像素梯度均值，读作"可读性"代理）。逐帧统计与 sha256 由 `scripts/extract_windows.py` 一次解码流式算出（不落中间媒体文件）。

| 键（= `window_evidence.json` 的 key） | 帧区间 | 帧数 | 源时长 | @30 栅格帧 | 贴题（零件/资料/人员） | luma_p50 | std_p50 | edge_p50 | 灰区 R_DUP / CROP / LOOSE（max cos） | 判定 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| B1-D | 1196–1494 | 299 | 9.977 s | 299 | 人员✔ 作业✔ 零件✘ 资料✘ | 80.3 | 79.8 | 7.63 | 0 / 0 / 23（0.7966） | **主候选** |
| B1-A | 0–661 | 662 | 22.089 s | 663 | 人员✔ 作业✔ | 62.0 | 44.3 | 8.35 | 0 / 0 / 66（0.7988） | 备选（暗、过长） |
| B1-B | 662–1008 | 347 | 11.578 s | 347 | 人员✔ 作业✔ | 69.2 | 49.9 | 9.61 | 0 / 0 / 44（0.7763） | 备选（同 S00 的另一机位） |
| B1-C | 1009–1195 | 187 | 6.240 s | 187 | ✘ 医护 | 91.6 | 51.4 | 8.80 | 0 / 0 / 107（0.7996） | 排除（贴题外） |
| B5-S02 | 259–410 | 152 | 5.067 s | 152 | 人员✔ 零件✔ 设施✔ | 91.2 | 57.8 | 14.00 | 0 / 0 / 0（0.7931） | **主候选** |
| B5-S06 | 753–924 | 172 | 5.733 s | 172 | 人员✔ **资料✔**（墙上技术图） | 111.5 | 55.9 | 13.49 | 0 / 0 / 0（0.7356） | **主候选** |
| B5-S07 | 925–1098 | 174 | 5.800 s | 174 | 零件△ 货架✔（人物主导） | 99.7 | 47.3 | 11.11 | 0 / 0 / 134（0.8271） | 候选（次） |
| B5-S08 | 1099–1188 | 90 | 3.000 s | 90 | 零件✔ 货架✔ | 113.2 | 51.7 | 10.54 | 0 / 0 / 0（0.7362） | 候选（次） |
| B5-S01 | 118–258 | 141 | 4.700 s | 141 | 设施✔（宽景） | 122.2 | 53.4 | 9.31 | 0 / 0 / 0（0.7424） | 候选（次） |
| B5-S12 | 1493–1672 | 180 | 6.000 s | 180 | ✘ 台标卡 | 40.8 | 42.7 | 3.81 | 0 / 0 / 96（0.9517） | 排除 |
| B5-S14 | 1674–1713 | 40 | 1.333 s | 40 | ✘ 推广卡 | 104.6 | 58.9 | 1.70 | **2 / 2** / 7（1.0000） | 排除 |
| B3-S07 | 252–372 | 121 | 4.037 s | 121 | ✘ 字幕+竖构图 | 112.1 | 61.0 | 23.89 | 0 / **1** / 12（0.9806） | 排除 |

窗口字节摘要（sha256 of 拼接的 rgb24 帧流，见 `window_evidence.json`）：

| 键 | 窗口字节 sha256（前 16） | 键 | 窗口字节 sha256（前 16） |
| --- | --- | --- | --- |
| B1-D | `7f9d45aae8a2a30e` | B5-S06 | `99e952aaec759ba4` |
| B1-A | `6466cd0ed16a1fa4` | B5-S07 | `ba9af663e44b0607` |
| B1-B | `fbee6f45cdd57fb3` | B5-S08 | `1f11580852bd9927` |
| B1-C | `9ed3ccb2395b24c4` | B5-S01 | `aca30b8be1876b59` |
| B5-S02 | `7c719e48f065ffa0` | B5-S12 / B5-S14 | `4b3f10d2132263bc` / `84332a33703a1122` |
| | | B3-S07 | `fd365fd31ef99ea9` |

**关于"只改横竖裁切只计一次"**：B1、B5 的候选本来就是 16:9 横向，**不产生裁切型重复**；唯一的竖构图源 B3 整条排除。所以本批的计数单位就是原镜头本身，不存在"同一镜头换个裁切算两次"的水分。

---

## 5. 重复灰区（与已采纳池逐帧比对）

比对对象：已采纳池 `/tmp/nl012t4/exact_frames.npz`（**43 条资产 / 39,138 帧**），描述符与 T4/T5 冻结函数逐字一致（`dct_hash` / `cell_hist` / `ham64`）。规则：

- `R_DUP`：余弦 ≥ 0.93 **且** 汉明 ≤ 10
- `R_DUP_CROP`：余弦 ≥ 0.85 **且** 汉明 ≤ 14
- `R_LOOSE`：余弦 ≥ 0.75 **且** 汉明 ≤ 24（漏检风险区，只报数不作判据）

结果：

| 集合 | 帧数 | R_DUP 命中帧 | R_DUP_CROP 命中帧 | R_LOOSE 命中帧 | 全局 max cos |
| --- | --- | --- | --- | --- | --- |
| B1 | 1,496 | 1（帧 1495） | 1（同帧） | 241 | 0.99999 |
| B5 | 1,714 | 26（帧 1455–1478, 1712–1713） | 27（+帧 1454） | 415 | 0.99999 |
| B3 | 659 | 0 | 1（帧 326） | 71 | 0.9806 |
| B1↔B5 交叉 | — | 1 | 1 | 10 | 0.99999 |
| B1↔B3 交叉 | — | 0 | 0 | 82 | 0.9806 |
| B5↔B3 交叉 | — | 0 | 0 | 11 | 0.9832 |

**命中归因（关键）**：所有 `R_DUP` 命中都落在**平面帧**上，不是内容重复。

- B5 的 26 个命中帧（1455–1478、1712–1713）实测 `gray_std = 0.00`（纯色/黑场，处在推广卡尾）；被撞的池帧 `asset_5f6f84…#834` 实测 `std = 0.0`（同为纯色帧）。⇒ **32×32 描述符在纯色画面上的退化碰撞**，与素材内容无关。
- B1 的唯一命中帧 1495 同样 `std = 0.00`（片尾帧）。
- B3 的唯一 CROP 命中帧 326（`std = 10.17`）是烧录字幕帧，撞的仍是池里那张纯色帧（余弦 0.9802 / 汉明 14），属弱碰撞。
- 候选内容窗口本身：`B1-D`、`B1-A`、`B1-B`、`B5-S01`、`B5-S02`、`B5-S06`、`B5-S07`、`B5-S08` 的 R_DUP 与 R_DUP_CROP 命中数**全部为 0**，max cos ≤ 0.8271。

**结论**：本批候选与已采纳池**没有内容级重复**；灰区报告里的数字几乎全部来自平面帧退化碰撞。若下游要更严的判据，应先剔除 `std < 6` 的平面帧再比（本轮**未**这样做，属 §9 NOT_RUN）。

---

## 6. 可读性、帧率与落格

- **栅格**：派生件是 480p（B1/B5 854×480，B3 270×480）。成片是 1080p 量级 ⇒ 480p **只能作示意，不能作事实凭证**（画面分辨率不足以承担"指认"功能）。
- **帧率**：B5 源 30/1 fps ⇒ 与成片 30 fps 栅格**逐帧对齐**；B1、B3 源 30000/1001（29.97）⇒ 与成片栅格差 0.1%。例：B1 全片 1,496 帧 @29.97 = 49.916 s，落 30 fps 栅格需 1,497.5 帧（+1/+2 帧或变速）；本表给的是**源帧数**与**@30 栅格帧数**两列，落格方式（复制/丢帧/变速）本轮未定（NOT_RUN）。
- **可读性**：候选窗口的 `edge_energy_p50` 在 7.6–14.0（B5 的两条主候选 13.5 / 14.0 最高，画面细节最足）；B1 三个窗口 7.6–9.6，偏低但在可读范围（人工看片确认人物与作业动作清晰，见 `previews/`）。
- **音轨**：三条派生件各含 1 条 opus 音频，**本轮全部弃用**（理由见 §7.4）。本票只用画面。

---

## 7. 许可、条款、发布者、日期与出处

### 7.1 条目级许可（Commons，逐字段）

| 字段 | B1 | B5 | B3 |
| --- | --- | --- | --- |
| `LicenseShortName` | Public domain | Public domain | Public domain |
| `License` | `pd` | `pd` | `pd` |
| `UsageTerms` | Public domain | Public domain | Public domain |
| `Copyrighted` | False | False | False |
| `LicenseUrl` | **空** | **空** | **空** |
| `AttributionRequired` | false | false | false |
| `Restrictions` | 空 | 空 | 空 |
| 分类证据 | `PD US Army`、`Files created by the United States Army with known IDs`、`Videos by the Defense Visual Information Distribution Service` | 同左 | 同左 |

**`LicenseUrl` 为空是 PD 条目的正常形态**（PD 本就无许可 URL）。条目级许可证据 = `LicenseShortName` + `License` + `Copyrighted=False` + `Categories` 里的 `PD US Army` ＋ 条目页永久链接 ＋ DVIDS 编号。上一票已就"T5 规则见 `LicenseUrl` 为空即跳过"提请 MAIN 裁定；**本票沿用同一形态，并在 §8 明确标注为"待裁定前提"，不自行判为通过**。

### 7.2 原发布页（DVIDS）适用条款与永久链接

| 键 | 永久链接 | Video ID | VIRIN | 文件名 | Date Taken | Date Posted | 地点 | 发布状态 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| B1 | `https://www.dvidshub.net/video/998691` | 998691 | 260304-A-PI656-1045 | DOD_111562702 | 03.03.2026 | 03.17.2026 | LARESORO, KE | PUBLIC DOMAIN |
| B5 | `https://www.dvidshub.net/video/958544` | 958544 | 250411-A-A4479-7513 | DOD_110921290 | 04.11.2025 | 04.11.2025 | POWIDZ, PL | PUBLIC DOMAIN |
| B3 | `https://www.dvidshub.net/video/956632` | 956632 | 250325-A-YI872-7445 | DOD_110886225 | 03.25.2025 | 03.26.2025 | FOWARD OPERATING STATION TRZEBIEN, PL | PUBLIC DOMAIN |

三条条目页均带发布标记：

> PUBLIC DOMAIN — This work, <title>, …, identified by DVIDS, must comply with the restrictions shown on https://www.dvidshub.net/about/copyright .

（版权页正文见 `raw/dvids_copyright_page.html`；版本行 `2026-12-08T15:26:39`。）

### 7.3 署名与不背书标识（必须随片显示）

DVIDS 为每条条目给出的 Longform 署名（原文照录）：

- B1：`The appearance of U.S. Department of Defense (DoD) visual information does not imply or constitute DoD endorsement. Video by Staff Sgt. Raquel Birk, U.S. Army Southern European Task Force, Africa, via DVIDS (https://www.dvidshub.site/video/998691/broll-us-kenya-maintenance-teams-conduct-vehicle-recovery-sustainment-training-during-justified-accord-2026).`
- B5：`… Courtesy Video, 405th Army Field Support Brigade - Europe & Africa, via DVIDS (https://www.dvidshub.site/video/958544/secretary-army-tours-powidz-aps-2-worksite-poland-first-visit-europe).`
- B3：`… Video by Pfc. Jaidyn Moore, 5th Mobile Public Affairs Detachment, via DVIDS (https://www.dvidshub.site/video/956632/bradley-crewmember-19c-vehicle-maintenance).`

版权页的**强制要求**（原文照录）：

> DoW VI may not be used in a manner that could imply endorsement of an individual, for-profit business, nonprofit organization, any other non-federal entity … **All users of DoW VI must display this non-DoW endorsement disclaimer** except that commercial items are not required to use the full disclaimer when it is impracticable: "The appearance of U.S. Department of War (DoW) visual information does not imply or constitute DoW endorsement."

⇒ **措辞差异（须照实标注，不自行统一）**：条目页署名用 "U.S. Department of Defense (DoD) … DoD endorsement"，版权页（2026-09-15 更新过链接、2026-12-08 版本）用 "U.S. Department of War (DoW) … DoW endorsement"。**建议成片同时显示条目页的整段 Longform 署名（其中已含不背书句）**，并由 MAIN 裁定是否再叠加版权页版本。

另外两条与本票直接相关的条款：

> VI postings by the DoW do not waive any publicity or privacy rights of any individuals portrayed.

> some VI available on this publicly accessible website may be subject to copyright or other intellectual property rights owned by non-DoW parties … Any use of this DoW VI other than as expressly authorized in this notice may subject the user to legal liability …

### 7.4 第三方音频 / IP 的区分

- B4（原发布页注明有授权曲库音乐）**本轮跳过**，未取件、未评估。
- B1 / B5 / B3 的音轨**整体弃用**：本票只用画面 ⇒ 成片不承载任何第三方音乐或音频主张。
- B3 画面内含清晰可读的英文字幕与 U.S. ARMY 台标卡；B5 尾段含烧录台标卡；B1 制服上有单位臂章与 KDF/US 标识。版权页另有一句：

> Commercial users are also requested to obscure all distinctive U.S. military markings (e.g., tail or hull number, unit insignia, Service name) …

  ⇒ 本片用途若被认定为 commercial/推广性使用，须另行评估遮挡要求。**该定性属 MAIN 裁定范围**，本票只记录事实。

### 7.5 准确场景日期与"日期差异"

| 键 | DVIDS `Date Taken` | 条目页描述文字里的日期 | 差异 | 与 p05 旁白"2025 年 GAO 报告"的关系 |
| --- | --- | --- | --- | --- |
| B1 | 2026-03-03 | "… Laresoro, Kenya, **March 4, 2026**" | **差 1 天**（VIRIN 前段 260304 亦指向 03-04） | **晚于** 2025 年报告 ⇒ 不得当作报告所谈 2025 年状况的证据 |
| B5 | 2025-04-11 | "… Poland **April 11, 2025**" | 一致 | 同年，但内容是**要员视察**，不是"零件/资料/人员短缺"的事实记录 |
| B3 | 2025-03-25 | "… Trzebien, Poland, **March 26, 2025**" | **差 1 天**（Date Posted 03.26.2025） | 同年，但整条已排除（§3.3） |

⇒ **本批没有任何一条能承载"2025 年美国陆军地面车辆可用性"这一事实主张**。三条都是训练/访问/视察影像，只能作**明确标注的剪辑示意**。

---

## 8. 对 613 帧缺口能补多少（实数结论）

按口径 D 实测：

| 集合 | 独立原镜头数 | 帧数（源） | 合计时长 |
| --- | --- | --- | --- |
| 全部候选（B1 两个原镜头的三个窗口 + B5 五个原镜头） | **7 个原镜头**（B1-A 与 B1-B 是同一原镜头 S00 的两个机位，按 T4 身份口径合为 1） | 2,037 | 67.9 s |
| 其中**推荐优先采用**（B1-D + B5 五条） | **6 个原镜头** | 1,028 | 34.3 s |
| B1 车下段（备选，若只取第二机位 6–8 s 子窗） | 仍只算 **1 个原镜头** | +180…240 | +6…8 s |

对照缺口：

- 口径 A（章节内互异）与口径 B（p05 独占）**同缺 613 帧 = 20.4 s**（记录层目标估计）。
- **数量上够**：推荐集 1,028 帧 ≥ 613 帧。
- **但连续性不够**：613 帧是 **20.4 s 连续互异素材**。本批最长的合格原镜头是 **B1-D 的 9.977 s**；其余候选是 3.0 / 4.7 / 5.1 / 5.7 / 5.8 s。⇒ **本批没有任何单一原镜头能提供 20.4 s 连续互异画面**；凑满 20.4 s 最少需 **3 段拼接**（B1-D 9.977 s ＋ B5-S06 5.733 s ＋ B5-S07 5.800 s ＝ 21.51 s），成片会出现 **≥2 次硬切**；若要求三个子命题各配 ≥5 s 的对应画面，则需 4–6 段。
- **子命题覆盖不齐**：维修人员 ✔（B1-D、B1 车下段、B5-S02、B5-S06）；技术资料 △ **仅 B5-S06 一条 5.733 s**（墙上技术图 + 讲解）；零件存量 △ 仅 B5-S08（3.0 s 货架+箱）与 B5-S07（货架，人物主导）。⇒ 三个子命题**没有一个能拿到 ≥8 s 的对应画面**。
- **画面品质上限**：480p 派生件 ⇒ 只能作示意；p05 属"事实凭证"槽位，**本批素材不应进事实凭证槽位**。

⇒ **本票不主张填补了 613 帧缺口。** 它交付的是 6–7 条可用作"明确标注的剪辑示意"的候选原镜头（推荐集 1,028 帧 / 34.3 s），以及三条被排除素材的实测理由。若成片确实需要 20.4 s 连续互异画面，仍须另找**单条 ≥20 s 的合格原镜头**，本批 B5 全部候选（最长 5.8 s）证明"新闻包"类来源在结构上就供不上 8 s 以上的自然段。

---

## 9. NOT_RUN 与待裁定

**未做（本票范围外）**

1. 原件级（1080p/2160p/1920×1080）描述符比对：按令**不取原版**，故灰区只在 480p 派生件上算 ⇒ 余弦有系统性偏高风险。
2. 剔除平面帧（`std < 6`）后的重算：本轮报告保留原始命中并另行归因，未替换口径。
3. 落格/变速到 30 fps 栅格的具体帧映射与取舍。
4. 成片级剪辑、标注文字、字幕、渲染、登记、采用。
5. GAO 报告 2025 年的**具体发布日**核实（旁白只说"2025 年"）。
6. DVIDS 条款的逐条法律评估；"本片是否构成 commercial use"定性。
7. B4（授权曲库音乐）与 B6（港口）——按令跳过 / 不在缺口。
8. 独立镜头门与采用验收（须**非参与者**复核；本票不得自签）。

**待 MAIN 裁定**

1. **条目级许可形态**：Commons `LicenseUrl` 为空但 `LicenseShortName=Public domain` + `License=pd` + `Copyrighted=False` + `PD US Army` 分类 + DVIDS "PUBLIC DOMAIN" 标记 —— 是否接受为许可证据（上一票已提请，本票沿用同一形态）。
2. **不背书标识的最终措辞**：条目页的 "DoD" 版与版权页的 "DoW" 版，是否两者都显示。
3. **本片定性**：非商业（历史/新闻用途，署名即可）还是落入 "commercial use" 定义（该定义把"教育机构"也算进去）⇒ 决定是否需遮挡部队标识、是否需完整免责句。
4. **是否允许把 480p 派生件用于 1080p 成片**（若不允许，本批候选只能作缩略/示意，或需另取更高分辨率派生件并重新走本票流程）。
5. **B5 的人物**：条目含可识别的现役高阶军官与平民，画面使用需按"公开性/隐私权不豁免"条款标注为示意并避免任何背书式语境。

---

## 10. 证据与自检

目录 `evidence/c02_p05_cut_survey/`：

| 路径 | 内容 |
| --- | --- |
| `window_evidence.json` | 12 个窗口的帧区间、源时长、@30 栅格帧、**窗口字节 sha256**、灰区计数、灰度/可读性统计、静帧与预览的 sha256 |
| `per_shot_greyzone.json` | 三条片全部原镜头的逐段灰区汇总（含最佳命中资产 → 来源键映射） |
| `poolcmp_B1/B5/B3.json` | **逐帧**与 39,138 帧已采纳池的比对原始结果（每帧的 R_DUP/CROP/LOOSE 计数与最佳命中） |
| `greyzone_summary.json` | 全量汇总（按文件 + 交叉） |
| `shots_B1/B5/B3.json` | T4 冻结硬切规则下的原镜头切点与帧区间 |
| `licence_and_provenance.json` | Commons 全字段 ＋ DVIDS 条目页字段 ＋ 派生件 URL/字节/sha256 |
| `raw/` | Commons 原始响应 2 份、DVIDS 三条条目页 HTML、DVIDS 版权页 HTML、一份 Commons wikitext（用于取出 DVIDS 源页链接） |
| `previews/` | 每个窗口 1 张 320 px 宽预览缩略图（**仅供可读性判断**，非采用源） |
| `scripts/` | `desc_candidates.py`（描述符 + 原镜头切分 + 灰区）、`per_shot_table.py`（逐段汇总）、`extract_windows.py`（窗口字节摘要 + 静帧 + 统计）、`build_evidence.py`（装配本目录） |
| `SHA256SUMS` | 全部文件的 sha256 |

自检：

```sh
cd docs/execution/nl-012-long-film-performance/evidence/c02_p05_cut_survey
sha256sum -c SHA256SUMS
```

媒体不入库；三条派生件的 URL、`Content-Length` 与 sha256 见 `licence_and_provenance.json` 与 `window_evidence.json`，可据此重取复核。

### 10.1 本票实际执行的命令与退出码

| 命令 | 次数 | 退出码 / 结果 |
| --- | --- | --- |
| `curl` 取 3 条 480p 派生件 | 3 | exit 0；字节 5,973,434 / 7,547,057 / 2,231,450，与 `Content-Length` 逐条一致 |
| `ffprobe` 读 3 条派生件的流/栅格/帧率 | 3 | exit 0（§2 表、§6 帧率） |
| `ffmpeg` 场景分扫描（256 宽，阈值 0.10 / 0.20） | 6 | exit 0；切点见 §3 |
| `ffmpeg` 探针接触印像与整幅关键帧（仅本机目视） | 多次 | exit 0；**未入库** |
| `python3 scripts/desc_candidates.py` | 1 | exit 0（28.5 s，产出 `poolcmp_*.json` / `shots_*.json` / `greyzone_summary.json`） |
| `python3 scripts/per_shot_table.py` | 1 | exit 0（产出 `per_shot_greyzone.json`） |
| `python3 scripts/extract_windows.py` | 2 | 第 1 次 **exit 1**（`numpy.AxisError`：灰度数组维数用错，`axis=2` → 改为 `axis=0/1`）→ 第 2 次 **exit 0**（48.8 s，产出窗口摘要/统计/静帧） |
| `curl` DVIDS `/video/<VIRIN>` | 3 | HTTP **404**（页体 36,734 B×3，未入库）→ 改用 `/video/<数字 id>` 并 `-L`：**HTTP 200**，3×≈76 KB |
| `curl` DVIDS `/about/copyright` | 1 | HTTP 200，42,292 B（入库） |
| `curl` Commons 条目 wikitext（B1） | 1 | exit 0（用于取 DVIDS 源页链接） |
| `python3 scripts/build_evidence.py` | 3 | exit 0（装配证据目录） |
| `sha256sum -c SHA256SUMS` | 1 | exit 0，**34/34 OK** |

失败与代价照实记录：一次 `AxisError` 属脚本缺陷（已修，未产生半成品证据）；三次 404 白取 110,202 B；`/tmp/nl012c02` 峰值占用约 76 MB（未触 T5 大缓存、未重扫整片）。

**本票状态：候选勘察已交出。未登记、未采用、未重渲；未自签独立外审；未主张缺口闭合。**
