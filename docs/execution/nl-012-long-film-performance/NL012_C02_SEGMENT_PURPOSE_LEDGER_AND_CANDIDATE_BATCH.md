# NL‑012 c02 逐段用途账与候选批次（T5 之后的补片准备）

**状态：候选批次，未采用。** 本件把 c02 做成**逐段用途账**（画面按 事实凭证 / 历史类比 / 通用氛围
归类），选定**一个**真正缺且贴题的高价值小段，并交出一批**可执行**的候选条目。
**未下载媒体、未取帧、未解码、未裁切、未登记、未渲染、未采用、未改任何冻结件。**
正式采用与扩批仍须后续验收（MAIN／Codex）。本件**不构成任何阶段的 PASS**，也不自签独立外审。

**TrainingWome 的位置不变：仅作历史类比**，不进入本批任何事实凭证槽位（见 §4.4）。

---

## 0. 本票做了什么 / 没做什么

做了：

1. 只读**冻结**的 T4 账（`evidence/t4_shot_ledger.json`）与 headroom 账
   （`evidence/source_headroom_budget.json`），重算 c02 七个段落的画面覆盖与旁白文本
   （→ `evidence/c02_segment_candidates/c02_paragraph_ledger.json`）。
2. 选定目标小段：**c02‑p05**（GAO 2025 地面车辆可用性），理由见 §2。
3. 用 **5 次 Commons 检索 + 1 次条目元数据 + 12 次 HTTP HEAD**（**只取元数据与响应头**）
   取得候选条目的权威元数据与**实际派生文件字节**（→ `evidence/c02_segment_candidates/`）。
4. 交出 **5 个 DoD 条目 + 1 个港口条目**的候选批次，含逐条出处、许可陈述、年代、实际字节、
   待确认用途、预期补入的已知缺帧（§3）。
5. 列出 6 条缺口与 2 条待裁定（§5）。

没做（按任务口径）：未重扫全片、未重复远程取帧、未扩旧六部、未下载任何视频、未重建大缓存、
未生成/渲染/登记、未改 21:43 基线、未改任何冻结件、未做发布级清权。

---

## 1. c02 逐段用途账

三类定义（本件与证据目录共用）：

| 类别 | 含义 | 准入条件 |
| --- | --- | --- |
| **事实凭证** | 画面本身可指认、可核对到具体机构／事件／年份 | 条目级许可 + 明确年代 + 可证的独立剪点 |
| **历史类比** | 只用于呈现「过去发生过类似的事」 | 档案片；**不得**进入现代证据槽位 |
| **通用氛围** | 只提供行业／城市的画面质感，不承载具体事实主张 | 许可清晰即可 |

逐段账（帧数为该段在成片中实际占用的画面帧；同一镜头跨段复用时各段各计一次，故列和 10,399
大于 c02 互异容量 6,034）：

| 段 | 旁白要点（节选） | 现有画面（源 / 帧） | 现有许可 | 类别 | 判定 |
| --- | --- | --- | --- | --- | --- |
| c02‑p01 | 一间工厂拿到图纸，半年做出产品；第一件能做出来 vs 第一万件还能保质量 | production 1,077 + silk‑factory 692（22 镜 / 1,769 帧） | CC BY 3.0 / CC BY 4.0 | 通用氛围 | 数量足，主题对（工厂产线）；独立场景少（全片只有 14 个来源片） |
| c02‑p02 | 材料、机床、电子元件、熟练工人是否在附近；试错快不快 | shipyard‑1 1,234 + automation 564 + robot 240（4 镜 / 2,038 帧） | CC BY‑SA 4.0 / CC BY 3.0 / CC BY 4.0 | 事实凭证（偏弱） | 四要素里只有 automation（机器人产线）能当能力凭证；机床、元件、工人无画面 |
| c02‑p03 | 「能造」不等于「领先」：制造 vs 设计 vs 关键设备 | automation 1,128 + production 556 + semiconductor 480（19 镜 / 2,164 帧） | CC BY 3.0 ×3 | 事实凭证 | 芯片段（semiconductor）是全章最贴题的事实凭证，但整段压在一部电影上 |
| c02‑p04 | 装备交付只是开始；训练、补给、维修、实际使用才刚开始 | robot 240 + us‑maintenance 422（6 镜 / 662 帧） | CC BY 4.0 / Public domain | 事实凭证（薄） | 维修画面只有一部 PD 美国陆军片，且与 p05 同源复用 |
| **c02‑p05** | **GAO 2025 报告检查 18 类地面车辆：零件、技术资料、维修人员影响可用性；「仓库里有」≠「需要时能用」** | **us‑maintenance 240（3 镜 / 240 帧 = 8.0 s）** | **Public domain（美国陆军，2026‑02‑19）** | **事实凭证** | **全章最薄：240 帧、单源、且是全章缺口的直接来源 → 本票目标段** |
| c02‑p06 | 能不能在指定地点完成任务；离本土越远，基地/补给/维护要求越高 | container 1,223 + shipping 814 + shipyard‑2 500（4 镜 / 2,537 帧） | CC BY‑SA 4.0 / CC0 / CC BY‑SA 4.0 | 通用氛围 | 港口/运输氛围足够；无「海外部署/保障」的具体事实画面 |
| c02‑p07 | 工业优势能否继续转化；生产率与老龄化 | silk‑factory 346 + production 403 + shanghai‑campus 240（16 镜 / 989 帧） | CC BY 4.0 / CC BY 3.0 / CC BY‑SA 4.0 | 通用氛围 + 历史类比（槽位空） | 校园镜头占四分之一，与「生产率／老龄化」不贴；历史类比槽位空置（TrainingWome 只能进这里） |

派生账（读 `LONG_FILM_100_SHOT_ACCEPTANCE_PREPARATION.md` §12.5，本票未重算）：

| 章 | 记录 take | 互异 span | 互异帧容量 | 章节需求 | 缺口 |
| --- | ---: | ---: | ---: | ---: | ---: |
| c02 | 29 | 26 | 6,034 | 6,647 | **613 帧（20.4 s）** |

缺口成因（T3 `evidence/shot_c02_gap_plan_t3.json` gap A / 准备文件 §12.5）：`us-maintenance`
在 r8 里被重复使用（@9.0 s、@16.0 s、@36.0 s 各重复），重复部分 240 + 240 + 133 = **613 帧**。
§12.3 反例 #3（`shot-c02-n05` ↔ `shot-c02-n16`，同一段「US MILITARY POLICE」雪地镜头）即此重复。

---

## 2. 目标小段：c02‑p05（本票选定）

**选定：c02‑p05（GAO 2025 地面车辆可用性段）。** 理由：

1. **它就是缺口的出处**：c02 的 613 帧缺口全部来自 `us-maintenance` 的重复使用，而该片在
   c02 只承担 p04（422 帧）与 p05（240 帧）；p05 自身只有 240 帧（8.0 s）。
2. **它是事实凭证槽**：本段旁白给的是可核对的事实（美国政府问责局 2025 年公开报告、检查 18 类
   陆军与海军陆战队地面车辆、指出零件／技术资料／维修人员影响可用性），画面应当给可指认的
   保障作业画面，而不是氛围。
3. **它贴题到「缺帧」而不是「数量」**：换掉重复的 `us-maintenance` 段，同时解掉 §12.3 反例 #3 的
   同章内重复。
4. **方向选择**：c02 的旁白里**没有迁移内容**（p06 讲的是「离本土越远」的后勤，不是移民），
   故「迁移」方向不适用于 c02；港口画面在 p06 已经充足（container + shipping 2,037 帧）。
   c02 真正缺的是**现代制造与装备保障**，故本票按 制造／保障 方向取候选，港口条目只作备选（§3.2）。

**不做的事**：本票**不**决定用哪一条画面去替 p05，也不裁切；只交出候选批次供下一轮取件与核验。

---

## 3. 候选批次（Tier B：未登记过的新来源片）

### 3.1 批次表（5 个 DoD 条目，全部条目级 PD、年代明确）

「派生字节」= Commons 转码件的**实际** `Content-Length`（HEAD 实跑，见 §6）；「原始字节」= 文件页
原件字节。两组都给出，便于下一轮按「与已采用池同质（取原件）」或「省流量（取转码件）」两种口径选。

| # | 条目（Commons） | 权威出处 | 许可陈述（条目级） | 年代 | 原始字节 | 240p 派生 | 480p 派生 | 时长 | 提案用途 | 预期补入 |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- | --- |
| B1 | `Broll- US, Kenya maintenance teams conduct vehicle recovery, sustainment training during Justified Accord 2026 (998691).webm` | 文件页 permalink；DVIDS 编号 998691；摄影 Staff Sgt. Raquel Birk（US Army） | `LicenseShortName=Public domain`、`License=pd`、`Copyrighted=False`、`Categories=PD US Army` | 拍摄 2026‑03‑03（上传 2026‑07‑17） | 16,400,085 | 2,216,620 | 5,973,434 | 49.916 s | p05「零件」项：**更换后轮卡钳 + 预防性维修检查**（技师实际作业） | 1 个 8 s 窗 = 240 帧 |
| B2 | `Aircraft Metal Technology Kunsan (971264).webm` | 文件页 permalink；DVIDS 编号 971264；摄影 Cpl.（US Army） | 同上（`PD US Army`） | 拍摄 2025‑07‑21 | 14,295,076 | 2,192,914 | 6,183,450 | 60.026 s | p05「技术资料／工艺」项：**维修中队讲金属工艺的重要性** | 1 窗 = 240 帧 |
| B3 | `Bradley Crewmember (19C) Vehicle Maintenance (956632).webm` | 文件页 permalink；DVIDS 编号 956632；摄影 Pfc.（US Army） | 同上（`PD US Army`） | 拍摄 2025‑03‑25（波兰） | 9,419,864 | 864,141 | 2,231,450 | 21.988 s | p05「维修人员」项：**19C 车载维修兵执行车辆维修**（竖构图 1080×1920） | 1 窗 = 240 帧（需裁切） |
| B4 | `U S Soldiers Conduct Vehicle Maintenance During Balkan Sentinel (965253).webm` | 文件页 permalink；DVIDS 编号 965253；摄影 Spc.（US Army） | 同上（`PD US Army`） | 拍摄 2025‑06‑03（保加利亚） | 26,524,879 | 1,503,639 | 4,292,189 | 41.141 s | p05「维修作业」项：**装甲旅实装维修**（竖构图 1080×1920） | 1 窗 = 240 帧（需裁切） |
| B5 | `Secretary of the Army tours Powidz APS‑2 worksite in Poland on first visit to Europe (958544).webm` | 文件页 permalink；DVIDS 编号 958544；US Army 405TH‑AFSB | 同上（`PD US Army`） | 拍摄 2025‑04‑11（波兰） | 48,175,003 | 2,920,325 | 7,547,057 | 57.133 s | p05「仓库里有 ≠ 需要时能用」：**APS‑2 前置库存作业现场** | 1 窗 = 240 帧 |
| B6（备选，港口方向） | `20201119-TFAA-LSC-0044-CLIPX2 5.webm` | 文件页 permalink；USDA Flickr ID 50699874873 | `LicenseShortName=Public domain`、`Categories=PD USDA`、`Copyrighted=False` | 拍摄 2020‑12‑09 | 33,922,454 | 1,973,058 | 7,446,156 | 60.994 s | 若 MAIN 选港口方向：p06 港口/物流氛围与运输能力画面 | 1 窗 = 240 帧 |

取件字节（按上表实测）：

| 口径 | B1–B5（DoD 五条） | 含 B6 |
| --- | ---: | ---: |
| 240p 派生件合计 | **9,697,639 B** | 11,670,697 B |
| 480p 派生件合计 | **26,227,580 B** | 33,673,736 B |
| 原件合计 | 114,815,907 B | 148,738,361 B |

缺口覆盖能力（**提案，未核验**）：c02 缺口 613 帧 = 20.4 s = **3 个 8 s 窗**（每窗 240 帧 @30 fps）。
B1–B5 时长合计 230.204 s，理论上最多 27 个 8 s 窗（6,480 帧）；若每条各出 1 个干净窗（5 窗 =
1,200 帧 = 40.0 s），已 **1.96 倍**于 613 帧缺口，并且**同时**为全局 1,709 帧（56.97 s，需 8 窗）
缺口留出余量。**剪点尚未证明**，实际可出几窗要等下一轮解码筛查（§5.3）。

### 3.2 为什么这批与 T3 的方案 A–D 不同

§12.6 的四个方案里，A 是「14 条已登记来源片的未用时间」（须重新下载并重切重登记），B 与验收门
冲突，C 需 MAIN 裁定，D 实测不补缺口。**本批不属于 A–D**：这 5+1 条是**尚未登记过的新来源片**，
带来的是**新场景**，直接补 §12.5 指出的结构弱点（「164 个 take 只来自 14 条来源片，场景层面只有
14 个」），且不依赖任何已登记片的下游重登记。可视为新增的**第五类方案（E）**，是否成立由 MAIN 裁定。

### 3.3 Tier A：本地已有记录、不需新元数据的对照项

| 来源键 | 余量（未用时长 / 全片可取 8 s 窗） | 出处与许可（已在案） | 判定 |
| --- | --- | --- | --- |
| `us-maintenance` | 18.57 s / 6 窗 | `File:PMCS the Patrol Vehicle (997759).webm`，Public domain，US Army，43,851,042 B，sha256 已在案 | **同族复用**：不增加独立镜头，与方案 B 同类冲突 → 仅列为对照，不推荐 |
| `robot`（Baxter full.webm） | 60.81 s / 14 窗 | CC BY 4.0，18,124,521 B，已在案 | T3 方案 S1：新增帧但**零新增独立镜头**（同一固定机位实验室镜头） |
| `semiconductor`（ST 芯片） | 206.95 s / 34 窗 | CC BY 3.0，128,469,149 B，已在案 | T3 方案 S2：同片，且已录段带英文标题卡 |
| `production` / `container` / `shipping` / `shipyard‑1` / `shipyard‑2` / `silk‑factory` / `shanghai` / `shanghai‑campus` / `skyline` / `automation` | 0.29–75.86 s / 1–28 窗 | 见 `evidence/source_headroom_budget.json` | 均为已登记片；余量再大也不加场景 |
| `tower` / `hongkong‑welding` / `seoul‑walk` / `tokyo‑phone` / `hanoi‑street` | — | **本机只有键名**（`present_in_render_plan_assets: false`），无标题、无许可、无字节、无 sha256 | **缺口**：无法给出出处与派生字节，本票不列为候选（§5.4） |

本机 14 条来源片**一个都不在盘上**（`source_files_present_on_this_machine = 0`），
`/home/administrator/.cache/narralens-first-chapter-r3/assets/` 只有 `OWNED` 文件 → 方案 A 本轮也
**不具备取件条件**（须先重新下载已登记片，本票禁止）。

### 3.4 逐条待确认项

每条候选进入下一轮前需 MAIN/Codex 确认：

1. **用途确认**：B1→p05「零件」；B2→p05「技术资料／工艺」；B3、B4→p05「维修人员／维修作业」；
   B5→p05「仓库里有 ≠ 需要时能用」；B6→p06 港口（备选）。**每段只用一条，避免 p05 被同族片填满。**
2. **画面性质确认（重要）**：p05 的旁白事实来自 GAO 报告，而**报告本身没有可自由复用的影像**。
   B1–B5 是**美国国防部公开影像**，只能作为「保障作业／维修／前置库存」的**示意**，字幕与剪辑
   **不得**暗示这些画面就是报告涉及的 18 类车辆、或是 GAO 的取证影像。
3. **画面年份 vs 叙述年份**：B1 拍摄 2026‑03‑03、B2 2025‑07‑21、B3 2025‑03‑25、B4 2025‑06‑03、
   B5 2025‑04‑11；旁白讲的是 2025 年报告 ⇒ B1 的 2026 年画面**不能**用作 2025 年事实的画面证据
   （只能作「保障作业的一般形态」）。若需要严格 2025 年以前，B5/B2/B3/B4 满足，B1 需剔除。
4. **构图**：B3、B4 为竖构图（1080×1920），横屏成片需裁切（会改变取景，需按 T4「换裁切/换取景」
   口径由 MAIN 判定是否算独立镜头）。

---

## 4. 用途分类的落位（含历史类比）

### 4.1 事实凭证槽
- c02‑p05（GAO 段）：本批 B1–B5（示意口径，见 §3.4 第 2 条）。
- c02‑p03（能造 vs 领先）：现有 `semiconductor` 已承担，未提新候选。
- c02‑p02（配套密度）：现有 `automation` 部分承担；本批不含「机床／电子元件／熟练工人」类条目，
  **列为缺口**（§5.5）。

### 4.2 通用氛围槽
- c02‑p01 / p06 / p07：现有画面已足，本批不动。

### 4.3 历史类比槽
- c02‑p07（工业优势能否继续转化、老龄化）：槽位空置，TrainingWome 可入此处，**仅历史类比**
  （美国战时生产培训档案，约 1939–1945，年代为推断），且须标明是美国战时生产。

### 4.4 历史 TrainingWome 的边界（复述，未改）
不得用于表示规模、交付质量、连续产能、当代工艺控制、当代劳动力状况、供应网络密度、2025 年
样本证据，或任何现代中国工厂／装备交付的证据。**本批候选没有一条落入其限制范围**：B1–B5 是
2025–2026 年的美国国防部影像（现代事实凭证），与历史类比无关。

---

## 5. 缺口与待裁定

| # | 事项 | 状态 |
| --- | --- | --- |
| 5.1 | **许可形态待裁定**：Commons 的 PD 文件**没有 `LicenseUrl`**（PD‑USGov / PD‑USDA 本就无许可 URL）。本批以 `LicenseShortName=Public domain` + `License=pd` + `Copyrighted=False` + `Categories=PD US Army` + 文件页永久链接（DVIDS 编号可回溯）作为条目级许可陈述。T5 规则「`licenseurl` 为空即跳过」会把这批条目一并拒掉 ⇒ 需 MAIN 明确：**条目级许可陈述**是否接受 Commons 的 PD 分类与文件页 permalink。 | **待 MAIN 裁定** |
| 5.2 | **事实凭证的可指认边界**：GAO 报告无可复用影像 ⇒ p05 的画面只能是「示意」；字幕/剪辑不得把 DoD 影像说成报告影像。 | 本件已按此写口径，待 MAIN 认可 |
| 5.3 | **可证独立剪点未证**：本批所有可用窗都是**提案**。未解码、未做 R_DUP／R_DUP_CROP 对池比对、未做硬切检测、未做烧字／水印筛查、未做逐帧画面审查。下一轮取件后必须逐条做（脚本与口径沿用 T4／T5，`evidence/t5_trainingwome/scripts/`）。 | **NOT_RUN（按本票口径）** |
| 5.4 | **五个键没有条目元数据**：`tower` / `hongkong‑welding` / `seoul‑walk` / `tokyo‑phone` / `hanoi‑street` 在本机只有键名，出处、许可、字节、sha256 全无 ⇒ 不能给「实际派生文件大小」⇒ 本票不列候选。 | **缺口** |
| 5.5 | **现代中国制造／机床／电子元件／熟练工人画面缺失**：Commons 检索 `factory production workers` 只得 1940–50 年代档案与无关条目（`manufacturing factory production line` 只得 2010 年白宫演讲），**无一条带干净条目级许可的现代中国产线影像**。p01／p02 的中国侧事实凭证仍薄。 | **缺口** |
| 5.6 | **场景层多样性的结构问题仍在**：即使本批全数采用，164 个 take 只会从 14 个场景增至 19 个场景；§12.5「场景层面只有 14 个」的结论只被缓解，未解决。 | 供 MAIN 参考 |
| 5.7 | **竖构图条目**（B3、B4）与「换裁切/换取景算不算独立镜头」的裁定未决（§12.6 方案 C 同款问题）。 | **待 MAIN 裁定** |

---

## 6. 命令与产物（实跑）

### 6.1 命令

```sh
cd docs/execution/nl-012-long-film-performance/evidence/c02_segment_candidates
PYTHONDONTWRITEBYTECODE=1 python3 scripts/fetch_candidate_metadata.py .
# exit 0
# 网络调用仅三类：
#   1) Commons action=query&generator=search            ×5   （元数据）
#   2) Commons action=query&prop=imageinfo|videoinfo    ×1   （元数据，6 条目）
#   3) curl -sI  → 12 次 HTTP HEAD                       ×12  （只读响应头，取 Content-Length）
# 不下载任何媒体；不取帧；不解码；不登记。
```

只读冻结件：`evidence/t4_shot_ledger.json`、`evidence/source_headroom_budget.json`、
`evidence/shot_c02_gap_plan_t3.json`、`LONG_FILM_100_SHOT_ACCEPTANCE_PREPARATION.md` §12.3/12.5/12.6。

### 6.2 产物

| 产物 | 位置 | 校验 |
| --- | --- | --- |
| 逐段用途账（机器可读） | `evidence/c02_segment_candidates/c02_paragraph_ledger.json` | 由冻结 T4 账只读重算 |
| 候选条目元数据 | `evidence/c02_segment_candidates/candidate_metadata.json` | 字段见 §3.1 |
| 5 次检索原始响应 | `evidence/c02_segment_candidates/raw/commons_search_*.json` | 含 2 次零命中（记录检索面稀疏） |
| 6 条目原始响应 | `evidence/c02_segment_candidates/raw/commons_metadata_shortlist.json` | 88,151 B |
| 重取脚本 | `evidence/c02_segment_candidates/scripts/fetch_candidate_metadata.py` | 可离线重放（`--offline`） |
| 目录校验和 | `evidence/c02_segment_candidates/SHA256SUMS` | 10 项条目，`sha256sum -c` **10/10 OK**（实跑）；`SHA256SUMS` 自身 sha256 `66ff3f7a2288ff1df1098532c56fef4ab7f3678139fc92a67a6ee0053e24eb12`；目录合计 430,070 B（11 个文件含 `SHA256SUMS`），无 `__pycache__` |

### 6.3 检索面（5 次检索的实况）

| 检索词 | 命中 | 结论 |
| --- | ---: | --- |
| `filetype:video "US Army" vehicle maintenance` | 12 | **DoD 维修/保障影像密集，且条目级 PD + 明确拍摄日期** → 本批主来源 |
| `filetype:video container port terminal` | 12 | 港口有现代 PD（USDA 2020）与 CC BY 3.0 航拍；B6 取 PD 一条 |
| `filetype:video factory production workers` | 12 | **多为 1940–50 年代档案与无关条目** → 现代中国产线为缺口 |
| `filetype:video manufacturing factory production line` | 3 | 仅白宫演讲等无关条目 |
| `filetype:video Army depot parts warehouse logistics` | **0** | 零命中：仓储/零件类条目检索面稀疏，只能靠上述宽检索命中 |

### 6.4 校验和

见 `evidence/c02_segment_candidates/SHA256SUMS`（`sha256sum -c` 自检命令写在
`evidence/c02_segment_candidates/README.md`）。

---

## 7. NOT_RUN（本票明确没做）

- 未下载任何视频媒体（只做了 HTTP HEAD 取响应头）。
- 未取帧、未解码任何候选、未重建任何缓存。
- 未做 R_DUP／R_DUP_CROP 对池比对、未做硬切检测、未做烧字／水印筛查、未做独立剪点证明。
- 未裁切、未登记资产、未写 `created_local_asset`／`background_slices`、未重写归属。
- 未渲染、未导出、未起浏览器、未做发布级清权。
- 未重扫全片、未重算全片描述子、未改 21:43 基线（39,095 帧 / 1303.166667 s）。
- 未改任何冻结件（T4 账 54 项、T5 账 9 项、勘误与续点件、独立复核件均未动）。
- 未扩大旧六部候选、未动 TrainingWome 的保全包与其 NO_GO 状态。
- 未自签独立外审，未宣称任何阶段 PASS。

## 8. 与前序件的关系

- 本件**不**推翻 [T5 独立复核](NL012_T5_TRAININGWOME_INDEPENDENT_REVIEW.md) 或
  [T5 勘误与续点](NL012_T5_TRAININGWOME_ERRATA_AND_CONTINUATION.md) 的任何结论；TrainingWome 仍
  **仅历史类比**、采用 **NO_GO**。
- 本件是 **T13**（补 c02 的 613 帧互异素材缺口）的前置准备：把 T13 从「方案 A–D 的选择」变成
  「一个已选定目标段 + 一批已核元数据的新候选」。
- 下一轮（取件与核验）建议顺序：MAIN 先裁 §5.1（许可形态）与 §3.4 第 3 条（年份）→ 再按
  §3.1 取 B5、B2（2025 年，横向）优先，B3、B4（需裁切）次之，B1（2026 年）最后 → 取件后逐条做
  §5.3 的筛查。
