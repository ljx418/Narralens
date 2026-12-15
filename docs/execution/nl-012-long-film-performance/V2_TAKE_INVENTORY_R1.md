# NL-012 · 已有本地素材盘点（take 独立复核）· R1

任务：`task_b0b811c9b5a2`（dispatch `ctx_19c2a7d7e6da`）· 2026-12-15 · **B 独立 lane**。

**状态：盘点件 / 事实复核，不是验收结论。** 本件不签任何阶段 PASS、不自签独立外审、
**不提高任何计数**。已证 **47 镜 / 7 780 帧**、待裁 **49 / 64**、逐章 A 口径
**10 / 16 / 9 / 5 / 21 / 1** 在本件中一个都没有动。

**本件做了什么**：只读本地既有冻结件（持久台账、T3/T4/T5 证据、Host 账本只读副本、C1 证据包、
现有媒体容器头），把 NL-012 **已经存在于本机**的 take 逐条重算并列出：独立身份、时间码、
权利、段落映射、B1/B5 帧证据，并核算 **47 → 103** 的真实缺口，区分 **已证 / 候选 / 缺源**。

**本件没做什么（边界）**：未联网、未下载、未解码/重编码/切窗/转码、未渲染、未用 GPU、未起 Host、
未起浏览器、未登记资产、未建工程/Job、未改生产代码 / 工作台 / 源库 / 79 秒包 / 21:43 基线、
未改台账 JSON / `build_ledger.py` / 任何 `SHA256SUMS` / 任何既有冻结件 / 任何状态文件、
未重跑 T3/T4/T5 任何门、未裁定 R1–R7 中任何一条。
**本件只新建两个文件**：本文件与同名机读件 `V2_TAKE_INVENTORY_R1.json`（同目录）。

---

## 0. 一句话结论

1. **47 这个下界被独立复算确认**：从 `t4_shot_ledger.json`（229 条）与 `t4_shot_gates.json`
   （229 行）1:1 配对复算，得 **47 个干净镜头 / 7 780 帧**，与台账逐位一致；
   **离 103 的无条件缺口就是 56**，不是别的数。
2. **但"47 = 47 个独立 take"这句话需要加限定**：47 条按上游区间去重后仍是 47，
   可它们只落成 **28 个最大连续上游区间**——11 组相邻条目之间**没有任何覆盖空隙**，
   分隔只靠一次 T4 切点检测。另有 **3 条单帧**、9 条不足 1 秒。
   ⇒ **47 是"镜头身份条目数"，不是"48 条独立实拍 take 的证明"**（详见 §4）。
3. **三类状态分清了**：**已证 47**（字节在盘、门过）；
   **候选**（B1 79 帧 / B5 70 帧 / TrainingWome 15 镜 1 973 帧 / Commons c02 批 6 项 /
   archive.org 批 21 项 / 25 条零下载选窗——**后者新增上游帧为 0、新增镜头为 0**）；
   **缺源**（14 部上游原片全不在本机、c04-p03 财政语义无画面、19 个 campus 烧字行、
   12 条已登记未采纳资产新增上游帧为 0）。
4. **本轮新发现 5 条（登记，未改任何既有件）**，其中两条影响"47 怎么读"和"本地字节上限怎么报"
   （§10）。

---

## 1. 口径声明（读任何数字前必读）

### 1.1 逐章列与全片数不可相加

沿用持久台账 `bounds.counting_basis` 的 A–E 五种读法，**本件全部复算并逐个吻合**：

| 读法 | 定义 | 逐章镜头数 |
| --- | --- | --- |
| **A · 干净·服务本章** | 干净镜头在它触及的每一章各计一次 | 10 / 16 / 9 / 5 / 21 / 1（入次 **62**） |
| **B · 干净·去重** | 同上但按上游区间去重 ⇒ **全片下界** | **47 个镜头 / 7 780 帧** |
| **C · 全池·服务本章** | 全部 229 镜（含脏镜）按章计 | 52 / 53 / 94 / 65 / 38 / 58 |
| **D · 全池·独占一章** | 全部 229 镜一章独占 | 33 / 31 / 52 / 23 / 15 / 17 |
| **E · 干净·独占一章** | 干净镜头且一章独占（最严） | 7 / 7 / 8 / 4 / 11 / 0（入次 **37**） |

A 的入次 62 ≠ B 的 47：**10 个干净镜头跨章共享**（1 个服务 6 章、1 个服务 c01/c02/c05、
1 个服务 c01/c05、7 个服务 c02/c05），共多出 **15 次入次**。⇒ **A 的章节列不可相加**，
逐章差额是**第四种口径**，与 §8 的 56 / 54 / 39 **不可比、不可相加**。

### 1.2 本件对"独立 take"的判定纪律

本件把三件事**严格分开**，任何一件都不许替代另一件：

| 事项 | 判据 | 本件处置 |
| --- | --- | --- |
| **镜头身份** | `(上游文件, 上游区间)` 唯一（台账 R2 / T4 §1 现行口径） | 47 条全部唯一 ⇒ 计数成立 |
| **实拍独立性** | 相邻条目之间必须有**真实切点**，而不是仅仅"编号不同" | **19 条不满足"覆盖空隙"判据**（§4）⇒ 登记为限定条件，**不改计数** |
| **可用时长** | 独立镜头还要有可用时长 | 3 条单帧、9 条不足 1 秒、20 条不足 4 秒（§4.3） |

---

## 2. 方法与可复核步骤

**全部为只读**。唯一写入 = 本件与同名 JSON。

```bash
# 1) 输入文件 SHA-256 逐条复算                                   → exit 0
sha256sum <§2.1 表中 16 个输入>
# 2) 台账清单自校（在台账目录内跑，清单里是相对路径）        → exit 0（3/3 OK）
cd docs/execution/nl-012-long-film-performance/evidence/nl012_assembly_ledger_20261210
sha256sum -c SHA256SUMS
# 3) 台账 JSON 可解析                                            → exit 0（23 个顶层键）
python3 -I -c "import json;json.load(open('nl012_assembly_ledger.json'))"
# 4) 门 ↔ 台账 1:1 配对复算（键 = 上游文件 + 上游帧区间）        → exit 0：229/229，
#    两侧差集均为 0
# 5) 干净镜头 / 干净帧 / A·E 口径逐章复算                        → exit 0：47 / 7 780 /
#    A=10/16/9/5/21/1、入次 62、E=7/7/8/4/11/0、共享 10
# 6) 段落覆盖复算（43 段；零干净镜头段清单逐条比对）              → exit 0：27 覆盖 / 16 空段，
#    与台账 `paragraphs[].clean_shots` 零失配
# 7) 上游原片在位性复测（逐路径 exists + ~/.cache 目录枚举）        → exit 0：0/14 在位
# 8) Host 账本只读（mode=ro）+ blob 落盘与字节复算                 → exit 0：100 行登记 /
#    79 个互异 blob / 全部在盘
# 9) B1/B5 切窗 SHA-256 与 ffprobe 容器头                         → exit 0：两个文件哈希与
#    C1 回执逐位一致；30/1；79 / 70 帧
# 10) C1 证据包清单复算（在包目录内）                             → exit 0：16/16 OK
cd .../evidence/c02_p05_c1_gate_20261210 && sha256sum -c SHA256SUMS
```

### 2.1 输入文件（SHA-256 可独立复核）

| 文件 | SHA-256 | 字节 |
| --- | --- | ---: |
| `evidence/t4_shot_ledger.json` | `fedfce4885623cece99d1ae8b469d532cd7d30a40acf90a0c0c5c4e2c920fc10` | 961 193 |
| `evidence/t4_shot_gates.json` | `8bf1b5306fd90b7ec0528ba2be8d0abea4968176abbf17ba9de793f12f4b20f0` | 42 104 |
| `evidence/t4_shot_inventory.json` | `c5b6d471ea257a5a692138ab1f1a6abf4c5611544671de1c42cadb0ff5c5eb58` | 383 107 |
| `evidence/t4_unadopted_assets.json` | `ce51c46b9d0a9a9bcc80b4a03047600ad6d79965c15c5635c582510b5dc395c1` | 30 927 |
| `evidence/nl012_t5_intake_receipt.json` | `fbb4ea01c0e3f0a8582b3e6ed1a4ac9618c9cc9b348edaf065b7862dad111398` | 29 255 |
| `evidence/nl012_assembly_ledger_20261210/nl012_assembly_ledger.json` | `9f1bf3dba68ab7125c2ea9ffe4601786d4fa7bf22470ed5dd1e09a604d17a401` | 1 103 429 |
| `evidence/c02_p05_r3_slot_render/media/slot_b1d.mp4` | `186576bab7245ffa0bd98dec50b07b630694737b07a58e39c3594617b549a919` | 603 785 |
| `evidence/c02_p05_r3_slot_render/media/slot_b5s08.mp4` | `e83d2dc5bb7382612697a9d23091e4c8b0eea730f16fa35f8320d91504460daa` | 1 025 893 |
| `evidence/t5_trainingwome/candidate/TrainingWome_512kb.mp4` | `1e0c372289e132da04669aedeb12eb296087dcfcf70f44ae149dc0c1f10241a0` | 37 600 804 |
| `docs/process/V2_NL012_ZERO_DOWNLOAD_WINDOW_RECEIPT_R1.md` | `8f3d4a8721ef2fdb9caa2e71d4210c2c8d8b323fdd24a01afa678aa8d298f1b4` | 59 873 |
| `docs/process/V2_NL012_ASSEMBLY_COUNTING_NOTE_R1.md` | `df60ab07821c0419d589865a06d994d85f30e57cd5c4584dca5174a7d5efe1af` | 3 788 |
| `docs/process/V2_NL012_INTAKE_SCOPE_REVIEW_R1.md` | `30537fec5322085ef2607af47cbb81d0d38ea3581c0267c338f335d6d342f333` | 2 257 |
| `NL012_PERSISTENCE_ASSEMBLY_LEDGER_RECEIPT.md` | `b2ecc218090076a3174f5f6cfac122645cbf252cabf212b141ab37f469475a79` | 33 522 |
| `NL012_T4_REPORT.md` | `c13216c657bea1fb6e44d23fd91e073415996fca480fc59b739f7e68c6a76a4e` | 22 979 |
| `NL012_T4_INDEPENDENT_REVIEW.md` | `c8eace2200ac7bca278616990f44b4cfb6f5a102c91088a82f78f58c31893b73` | 11 934 |
| `NL012_T5_INTAKE_RECEIPT_TRAININGWOME.md` | `76cc316df9a29bc8484bcef818d442eb5aacab2061fb8cfabaf21470a5e0a967` | 13 617 |

### 2.2 本机口径的复核入口

`§2.1 表` → `§3 已证清单` → `§4 独立性` → `§5 时间码` → `§6 权利` → `§7 段落` →
`§8 B1/B5` → `§9 缺口` → `§10 三类状态与新发现` → `§11 NOT_RUN`。
机读件 `V2_TAKE_INVENTORY_R1.json` 的 `takes[]` 与 §3 表逐行对应。

---

## 3. 已证 take 清单（47 条 · 逐条复算）

**共同属性**：全部 47 条的字节都在本机（经 Host 账本只读复核的已登记 `cleared` 资产）；
上游原片 14/14 不在本机 ⇒ 这 47 条**只能靠已登记资产字节复核**，无法回上游重核。

**许可图例**：`BY3` = CC BY 3.0 · `BY4` = CC BY 4.0 · `BYSA4` = CC BY-SA 4.0 · `PD` = Public domain。
**署名图例**：`BN` = Brigitte Norman · `AKC` = Alomari, Muhannad and Hogg, David C. and Cohn, Anthony G. ·
`TK` = U.S. Army video by Sgt. 1st Class Tanisha Karn · `RL` = Reagan Library ·
`QA` = Quahadi Añtó · `NK` = no_kids_for_dads。
**时长档**：`1f` = 单帧 · `<1s` · `1–4s` · `≥4s`。

| # | take | 上游文件 | source_key | 上游帧（半开） | 帧 | 秒@30 | 章 | 段 | 许可 | 署名 | 时长档 |
| ---: | --- | --- | --- | --- | ---: | ---: | --- | --- | --- | --- | --- |
| 1 | F0083 | Baxter_full.webm | robot | [0,240) | 240 | 8.000 | c01 | c01-p03 | BY4 | AKC | ≥4s |
| 2 | F0084 | Baxter_full.webm | robot | [261,501) | 240 | 8.000 | c02 | c02-p02 | BY4 | AKC | ≥4s |
| 3 | F0085 | Baxter_full.webm | robot | [522,726) | 204 | 6.800 | c02 | c02-p04 | BY4 | AKC | ≥4s |
| 4 | F0086 | Baxter_full.webm | robot | [726,762) | 36 | 1.200 | c02 | c02-p04 | BY4 | AKC | 1–4s |
| 5 | F0087 | Baxter_full.webm | robot | [783,1023) | 240 | 8.000 | c03 | c03-p05 | BY4 | AKC | ≥4s |
| 6 | F0088 | Baxter_full.webm | robot | [1044,1155) | 111 | 3.700 | c03 | c03-p05 | BY4 | AKC | 1–4s |
| 7 | F0089 | Baxter_full.webm | robot | [1176,1416) | 240 | 8.000 | c04 | c04-p04 | BY4 | AKC | ≥4s |
| 8 | F0090 | Baxter_full.webm | robot | [1437,1632) | 195 | 6.500 | c05 | c05-p04 | BY4 | AKC | ≥4s |
| 9 | F0091 | Baxter_full.webm | robot | [1632,1677) | 45 | 1.500 | c05 | c05-p04 | BY4 | AKC | 1–4s |
| 10 | F0134 | Industrial_production_in_a_chocolate_factory.webm | production | [0,850) | 850 | 28.333 | c01,c05 | c01-p01,c01-p02,c01-p03,c05-p02,c05-p03 | BY3 | BN | ≥4s |
| 11 | F0135 | Industrial_production…webm | production | [854,1148) | 294 | 9.800 | c01,c02,c05 | c01-p05,c02-p01,c05-p03,c05-p05 | BY3 | BN | ≥4s |
| 12 | F0136 | Industrial_production…webm | production | [1148,1149) | 1 | 0.033 | c02,c05 | c02-p01,c05-p05 | BY3 | BN | **1f** |
| 13 | F0137 | Industrial_production…webm | production | [1149,1200) | 51 | 1.700 | c02,c05 | c02-p01,c05-p05 | BY3 | BN | 1–4s |
| 14 | F0138 | Industrial_production…webm | production | [1200,1201) | 1 | 0.033 | c02,c05 | c02-p01,c05-p05 | BY3 | BN | **1f** |
| 15 | F0139 | Industrial_production…webm | production | [1201,1566) | 365 | 12.167 | c02,c05 | c02-p01,c02-p03,c05-p05 | BY3 | BN | ≥4s |
| 16 | F0140 | Industrial_production…webm | production | [1566,1567) | 1 | 0.033 | c02,c05 | c02-p03,c05-p05 | BY3 | BN | **1f** |
| 17 | F0141 | Industrial_production…webm | production | [1567,1757) | 190 | 6.333 | c02,c05 | c02-p03,c05-p05 | BY3 | BN | ≥4s |
| 18 | F0142 | Industrial_production…webm | production | [1778,2018) | 240 | 8.000 | c02 | c02-p07 | BY3 | BN | ≥4s |
| 19 | F0144 | Industrial_production…webm | production | [2223,2463) | 240 | 8.000 | c03 | c03-p01 | BY3 | BN | ≥4s |
| 20 | F0145 | Industrial_production…webm | production | [2484,2598) | 114 | 3.800 | c03 | c03-p06 | BY3 | BN | 1–4s |
| 21 | F0146 | Industrial_production…webm | production | [2598,2724) | 126 | 4.200 | c03 | c03-p06 | BY3 | BN | ≥4s |
| 22 | F0147 | Industrial_production…webm | production | [2745,2985) | 240 | 8.000 | c03 | c03-p06 | BY3 | BN | ≥4s |
| 23 | F0148 | Industrial_production…webm | production | [3006,3137) | 131 | 4.367 | c03 | c03-p06 | BY3 | BN | ≥4s |
| 24 | F0149 | Industrial_production…webm | production | [3137,3149) | 12 | 0.400 | c03 | c03-p06 | BY3 | BN | <1s |
| 25 | F0150 | Industrial_production…webm | production | [3170,3340) | 170 | 5.667 | c04 | c04-p01 | BY3 | BN | ≥4s |
| 26 | F0151 | Industrial_production…webm | production | [3340,3410) | 70 | 2.333 | c04 | c04-p01 | BY3 | BN | 1–4s |
| 27 | F0154 | Industrial_production…webm | production | [3953,4193) | 240 | 8.000 | c04 | c04-p02 | BY3 | BN | ≥4s |
| 28 | F0155 | PMCS_the_Patrol_Vehicle_(997759).webm | us-maintenance | [270,298) | 28 | 0.933 | c01 | c01-p04 | PD | TK | <1s |
| 29 | F0160 | PMCS_the_Patrol_Vehicle_(997759).webm | us-maintenance | [810,919) | 109 | 3.633 | c02 | c02-p05 | PD | TK | 1–4s |
| 30 | F0161 | PMCS_the_Patrol_Vehicle_(997759).webm | us-maintenance | [919,969) | 50 | 1.667 | c02 | c02-p05 | PD | TK | 1–4s |
| 31 | F0162 | PMCS_the_Patrol_Vehicle_(997759).webm | us-maintenance | [969,1050) | 81 | 2.700 | c02 | c02-p05 | PD | TK | 1–4s |
| 32 | F0163 | PMCS_the_Patrol_Vehicle_(997759).webm | us-maintenance | [1080,1222) | 142 | 4.733 | c01 | c01-p04 | PD | TK | ≥4s |
| 33 | F0164 | PMCS_the_Patrol_Vehicle_(997759).webm | us-maintenance | [1222,1227) | 5 | 0.167 | c01 | c01-p04 | PD | TK | <1s |
| 34 | F0165 | President_Reagan_and_Mikhail_Gorbachev…webm | reagan-gorbachev | [8661,8901) | 240 | 8.000 | c05 | c05-p01 | BY3 | RL | ≥4s |
| 35 | F0166 | President_Reagan_and_Mikhail_Gorbachev…webm | reagan-gorbachev | [8922,9162) | 240 | 8.000 | c05 | c05-p01 | BY3 | RL | ≥4s |
| 36 | F0167 | President_Reagan_and_Mikhail_Gorbachev…webm | reagan-gorbachev | [9183,9423) | 240 | 8.000 | c05 | c05-p03 | BY3 | RL | ≥4s |
| 37 | F0168 | President_Reagan_and_Mikhail_Gorbachev…webm | reagan-gorbachev | [9444,9684) | 240 | 8.000 | c05 | c05-p03 | BY3 | RL | ≥4s |
| 38 | F0169 | President_Reagan_and_Mikhail_Gorbachev…webm | reagan-gorbachev | [9705,9945) | 240 | 8.000 | c05 | c05-p04 | BY3 | RL | ≥4s |
| 39 | F0173 | President_Reagan_and_Mikhail_Gorbachev…webm | reagan-gorbachev | [10312,10368) | 56 | 1.867 | c05 | c05-p06 | BY3 | RL | 1–4s |
| 40 | F0174 | President_Reagan_and_Mikhail_Gorbachev…webm | reagan-gorbachev | [10368,10498) | 130 | 4.333 | c05 | c05-p06 | BY3 | RL | ≥4s |
| 41 | F0175 | President_Reagan_and_Mikhail_Gorbachev…webm | reagan-gorbachev | [10519,10628) | 109 | 3.633 | c05 | c05-p06 | BY3 | RL | 1–4s |
| 42 | F0176 | President_Reagan_and_Mikhail_Gorbachev…webm | reagan-gorbachev | [10628,10759) | 131 | 4.367 | c05 | c05-p06 | BY3 | RL | ≥4s |
| 43 | F0215 | Shipyard,_Tolkamer_0020.webm | shipyard-2 | [0,250) | 250 | 8.333 | c02,c05 | c02-p06,c05-p07 | BYSA4 | QA | ≥4s |
| 44 | F0217 | Staubli_TP80_pick_and_place.ogv | automation | [0,2) | 2 | 0.067 | c01 | c01-p03 | BY3 | NK | <1s |
| 45 | F0218 | Staubli_TP80_pick_and_place.ogv | automation | [2,16) | 14 | 0.467 | c01 | c01-p03 | BY3 | NK | <1s |
| 46 | F0219 | Staubli_TP80_pick_and_place.ogv | automation | [16,38) | 22 | 0.733 | c01 | c01-p03 | BY3 | NK | <1s |
| 47 | F0220 | Staubli_TP80_pick_and_place.ogv | automation | [38,602) | 564 | 18.800 | c01–c06（六章） | 10 个段 | BY3 | NK | ≥4s |

**汇总**：47 条 = **7 780 帧** · 6 个上游文件 · 6 个 source_key · 27 个已登记资产 ·
A 入次 62 · E 独占 37。

**帧数分布**：≥4 s **27** 条 · 1–4 s **11** 条 · 1 帧以上不足 1 s **6** 条 · 单帧 **3** 条（**不足 1 s 合计 9**）。

---

## 4. 独立 take 复核（本件最实质的一节）

### 4.1 唯一性：成立

47 条按 `(上游文件, 上游帧区间)` 去重后**仍是 47**（无重复键），门 ↔ 台账 **229/229 一对一**，
两侧差集均为 0。⇒ **计数口径上的"独立"成立**。

### 4.2 但 47 条只落成 28 个最大连续上游区间

把 47 条按上游文件排序，检查相邻条目之间**是否存在覆盖空隙**：
**11 组相邻条目首尾相接、零空隙**，涉及 **19 条**：

| 上游文件 | 连续区间 | 成员 | 合计帧 |
| --- | --- | --- | ---: |
| Baxter_full | [522,762) | F0085 + F0086 | 240 |
| Baxter_full | [1437,1677) | F0090 + F0091 | 240 |
| Industrial_production… | **[854,1757)** | **F0135+F0136+F0137+F0138+F0139+F0140+F0141** | **903** |
| Industrial_production… | [2484,2724) | F0145 + F0146 | 240 |
| Industrial_production… | [3006,3149) | F0148 + F0149 | 143 |
| Industrial_production… | [3170,3410) | F0150 + F0151 | 240 |
| PMCS_the_Patrol_Vehicle | [810,1050) | F0160 + F0161 + F0162 | 240 |
| PMCS_the_Patrol_Vehicle | [1080,1227) | F0163 + F0164 | 147 |
| Reagan_Gorbachev | [10312,10498) | F0173 + F0174 | 186 |
| Reagan_Gorbachev | [10519,10759) | F0175 + F0176 | 240 |
| Staubli_TP80 | **[0,602)** | **F0217+F0218+F0219+F0220** | **602** |

⇒ **47 = 28 个最大连续上游区间**（47 − 19 次合并）。这些边界的"独立性"**不来自覆盖空隙，
而只来自一次 T4 切点检测**（`t4_build/t4_shots_final.py`：切点判据 = rgb 直方图 cos < 0.80
且 pHash hamming ≥ 12；切点把上游连续帧切成 shot）。

**这不等于说它们是同一条 take**——相邻的 shot 边界本来就常常首尾相接。
但它意味着：**"47 个独立 take"目前只是"47 个切分段"**，其独立性由单一自动判据支撑，
没有第二份独立证据。**本件不改 47 这个数**，只把限定条件登记在案（§10 N1）。

### 4.3 可用时长筛查

| 档 | 条数 | 备注 |
| --- | ---: | --- |
| 单帧（1 帧 = 1/30 s） | **3** | F0136、F0138、F0140（全在 production 连续段内，两侧各被一次切点夹住） |
| 1 帧以上但不足 1 s | **6** | F0149(0.4 s)、F0155(0.93 s)、F0164(0.17 s)、F0217(0.07 s)、F0218(0.47 s)、F0219(0.73 s) |
| 不足 1 s 合计 | **9** | 3 + 6 |
| 1–4 s | 11 | — |
| ≥ 4 s | 27 | — |

⇒ **镜头身份数 47，可用时长 ≥1 s 的 38 条、≥4 s 的 27 条。**
这是事实分列，不是另一个"计数口径"，**不替代 47**。

### 4.4 切点判据本身的已知盲区（已在既有证据里）

`evidence/nl012_t5_intake_receipt.json` 的 `account_5_real_independent_cut_points` 明确记载：
T4 的硬切判据在 TrainingWome 源上**漏掉了一次真实叠化**（帧 7531/7532，cos 0.9860/0.9850、
hamming 4/8），只有 128 网格 MAD 突跳（8.36 / 8.10 对 ~2 基线）加逐帧目视才暴露。
⇒ **同一判据分割出了 229 个镜头**，因此至少存在"真实转场藏在某个 clean 区间内部"的可能；
误差方向未知，但**只可能使计数变小**（登记为 §10 N2）。
另有 T4 独审已登记：灰区 1 153 条只复核 18 条，冻结灰区仍有 38 条 cos < 0.80；
未抽查样本的漏切率**未测**。

---

## 5. 时间码核验

| 项 | 复核结果 |
| --- | --- |
| 上游帧区间 | 47 条逐条取自 T4 台账（**闭区间** `[a,b]`，帧数 = b−a+1）；本件一律换算成**半开** `[a,b+1)` 再展示 |
| 秒数 | 按 30 fps 网格换算（`frames/30`），见 §3 表；**不是**上游原始时间轴 |
| 记录层偏移 | 台账 `assembly_rows[].source_offset_seconds` 与上游帧区间 1:1 对应；`spans[]` 用半开、`assembly_rows[]` 也用半开、`t4_shot_ledger` 用闭区间——**三种写法并存，换算时最易踩** |
| 片内帧 | `film_frames_half_open` 逐章与 r8 基线逐帧相等（基线 39 095 帧、六章预算 5 237/6 647/7 987/5 724/6 136/7 364） |
| 时间基准风险 | 上游 14 部原片中 29.97 fps 的那条（PMCS / DVIDS 一系）在切窗时按 `setpts=N/(30*TB)` 重定时到 30 fps；**逐帧落位（R6）从未核**，因为上游字节不在本机 |

**结论**：§3 表中的"秒"是 **30 fps 网格秒**，可用于片内定位与对轴；
**不可**当作上游原片的原始时间码引用。

---

## 6. 权利核验

### 6.1 47 条已证 take 的权利（逐条，取自登记资产的 `picture_usage`）

| 许可 | take 条数 | 署名 | 上游文件 |
| --- | ---: | --- | --- |
| CC BY 3.0 | 31 | Brigitte Norman / Reagan Library / no_kids_for_dads | production(18)、reagan-gorbachev(9)、automation(4) |
| CC BY 4.0 | 9 | Alomari, Muhannad and Hogg, David C. and Cohn, Anthony G. | robot |
| Public domain | 6 | U.S. Army video by Sgt. 1st Class Tanisha Karn | us-maintenance |
| CC BY-SA 4.0 | 1 | Quahadi Añtó | shipyard-2 |

**权利链形态**：资产级 `license.status = cleared` + 作者名 + 许可标识 + 条目 permalink
（Commons 文件页）四件套齐备，**逐条 take 都能落到具体条目 URL**。
⇒ **R1（条目级许可声明形态）不卡这 47 条**——R1 卡的是 Commons **PD 且 `LicenseUrl` 字段为空**
的那批新候选（B1/B5/B2/B3/B4/B6），不是已登记资产里的这 47 条。

### 6.2 候选侧的权利形态（未进入计数）

| 候选 | 权利形态 | 字节在本机 |
| --- | --- | :---: |
| B1（DVIDS 998691） | Commons 条目级 PD（PD US Army）；**`license_url_field` 为空**；发布方条目明示美国公共领域，署名 Staff Sgt. Raquel Birk | 切窗在盘，**上游不在** |
| B5（DVIDS 958544） | Commons 条目级 PD（PD US Army）；**`license_url_field` 为空**；本轮**未打开 DVIDS 直链**，证据为陆军报道 + Commons 对照 | 切窗在盘，**上游不在** |
| Commons c02 批其余 4 项（B2/B3/B4/B6） | 同为 Commons PD 且 `license_url_field` 为空 | 否 |
| TrainingWome | archive.org **条目级 licenseurl 存在**（`creativecommons.org/licenses/publicdomain/`）；**用途限定为历史类比**，且条目无日期字段，年代标签属推断 | 是（512 kb 派生版 37 600 804 B） |
| archive.org 批 21 项 | 12 项已探测；其中 **4 项无条目级 license URL**（0606 / 0738 / 0866 / Assembly_Lines_of_Defense） | 否 |

---

## 7. 段落映射复核

**43 段**中 **27 段有干净镜头**，**16 段一个干净镜头都摸不到**（与台账逐条一致，
`paragraphs[].clean_shots` 零失配）：

| 章 | 无干净镜头的段 | 章内干净镜头（A 口径） | 章目标 | 逐章差额（A） |
| --- | --- | ---: | ---: | ---: |
| c01 | c01-p06、c01-p07 | 10 | 14 | −4 |
| c02 | — | 16 | 18 | −2 |
| c03 | c03-p02、c03-p03、c03-p04、c03-p07、c03-p08 | 9 | 21 | −12 |
| c04 | c04-p03、c04-p06 | 5 | 15 | −10 |
| c05 | — | 21 ✔ | 16 | +5 |
| c06 | c06-p01、c06-p02、c06-p03、c06-p04、c06-p05、c06-p07、c06-p08 | **1** | 19 | **−18** |

**结构性事实（沿用并复核了零下载回执 §1.2 的结论）**：段落"被服务"是**镜头级**属性。
一个段的记录窗即使全部 T3 合格，只要它所在的镜头同时压着别章的脏窗，该段仍判"零干净镜头"。
⇒ **补画面 ≠ 补段 ≠ 补镜头**（三者在本件中分开计）。

---

## 8. B1 / B5 帧证据复核

| 项 | B1 | B5 |
| --- | --- | --- |
| 上游文件 | Broll- US, Kenya maintenance…（DVIDS 998691） | Secretary of the Army tours Powidz APS-2…（DVIDS 958544） |
| 上游帧（半开） | [1196,1275)，79 帧 | [1099,1169)，70 帧 |
| 本地切窗 | `evidence/c02_p05_r3_slot_render/media/slot_b1d.mp4`，603 785 B | 同目录 `slot_b5s08.mp4`，1 025 893 B |
| SHA-256（本轮复算） | `186576ba…a919` ✅ 与 C1 回执一致 | `e83d2dc5…60daa` ✅ 与 C1 回执一致 |
| ffprobe（本轮只读容器头） | h264 · 854×480 · **30/1** · **79 帧** · 2.633 s · yuv420p | h264 · 854×480 · **30/1** · **70 帧** · 2.333 s · yuv420p |
| 替换的片内帧 | [9488,9567)，79 帧 | [9870,9940)，70 帧 |
| 替换的原记录行 | c02-p05 第 1 行（us-maintenance @16.0s）——**G1 被拒的重复行** | c02-p05 第 3 行（us-maintenance @36.0s）——**G1 被拒的重复行** |
| C1 五门 | 门报告在案；本轮复算包清单 **16/16 OK** | 同左 |
| 上游字节 | **不在本机** | **不在本机** |
| 台账计数状态 | `PENDING_RULING` | `PENDING_RULING` |

**两处必须写明的限定**：

1. **ffprobe 的 30/1 只证明本地成品规格**，不能证明上游 29.97 → 30 的逐帧落位——
   这正是 **R6** 要的东西，而上游文件已不在本机。⇒ 容器头**不能**用来给 R6 解锁。
2. **台账把同一条 `counting_blockers` 串同时挂在 B1 和 B5 上，而串内的措辞是 "B1 only"**
   （§10 N4）。既有计数说明已把 B5 留在"未计入候选"。**本件据此把 B1、B5 都按"未计入"处理**，
   正式数字仍是 **47**。

---

## 9. 缺口核算：47 → 103

### 9.1 全片（三个差额，右端口径不同）

| 差额 | 算式 | 右端构成 | 含待门？ | 含待裁定？ | 性质 |
| ---: | --- | --- | :---: | :---: | --- |
| **56** | 103 − 47 | 47 个已证干净去重镜头 | 否 | 否 | **无条件实测** |
| **54** | 103 − 49 | 47 + 2（B1 79 帧 / B5 70 帧） | 否（门已跑过） | 是 | 条件式：MAIN 接受 C1 升级（R1/R6） |
| **39** | 103 − 64 | 47 + 2 + 15（TrainingWome 1 973 帧） | 否 | 是 | 条件式：再 + R1 裁定 TrainingWome |

**⇒ 本件给出的是 56。** 54 与 39 是**条件式**，**不得**当作当前缺口；
**56 → 54 是同一口径上的状态变化，54 → 39 是口径变化**，两者不得相减当"进展"。

### 9.2 逐章（A 口径）——第四种口径，与上表不可比、不可相加

| 章 | 目标 | A 干净·服务本章 | A 干净帧 | E 独占 | 零干净段 | 逐章差额 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| c01 | 14 | 10 | 2 161 | 7 | 2 | −4 |
| c02 | 18 | 16 | 2 677 | 7 | 0 | −2 |
| c03 | 21 | 9 | 1 778 | 8 | 5 | −12 |
| c04 | 15 | 5 | 1 284 | 4 | 2 | −10 |
| c05 | 16 | **21 ✔** | 4 433 | 11 | 0 | +5 |
| c06 | 19 | **1** | 564 | **0** | 7 | **−18** |
| 合计 | 103 | 62（入次） | 12 897 | 37（入次） | 16 | **−41** |

**−41 ≠ −56，为什么**：A 口径把 10 个跨章共享的干净镜头重复入次，多出 **15 次**；
**103 − 62 = 41 个"章位"缺口**，**103 − 47 = 56 个"互异上游镜头"缺口**。两个数都对，
**不能相加、不能互相替换**。

**最紧的是 c06**（独占干净镜头 **0**、7 个段落全空、还缺 18 镜），
其次 c03（缺 12 镜，缺口全是重复帧 ⇒ 要**新镜头**不要新帧）。

### 9.3 帧口径是另一道门

当前落位覆盖 **22 176** 个互异上游帧，对 39 095 帧基线差 **16 919** 帧；
**把本地池用尽**（22 640 帧）仍差 **16 455** 帧（硬下限）。
**14 部上游原片全不在本机 ⇒ 无法从它们再切出任何新上游区间**；
12 条已登记未采纳资产实测新增上游帧 = 0。⇒ **镜头数再往上走只能来自新的上游文件。**

---

## 10. 三类状态与本轮新发现

### 10.1 已证（进入正式计数）

**47 个独立上游镜头 / 7 780 帧（占基线帧 19.9 %）**：字节在盘（已登记 `cleared` 资产）、
T3/T4 门过、按上游区间去重后仍是 47。
**未证明的部分**：无人类逐帧烧字筛查（是 agent 筛查）；上游原片缺失 ⇒ 无法回上游重核；
§4.2 的切段独立性限定；§4.3 的 3 条单帧。

### 10.2 候选（**不进入计数**，逐条附条件）

| 候选 | 数量 | 字节在本机 | 阻塞条件 |
| --- | ---: | :---: | --- |
| B1 | 1 镜 / 79 帧 | 是（切窗） | R1 声明形态 + R6 逐帧落位 |
| B5 | 1 镜 / 70 帧 | 是（切窗） | 同上（本件按"未计入"处理，§8） |
| TrainingWome | 15 镜 / 1 973 帧 | 是（512 kb 派生版） | R1 + R4（历史类比用途）；**这 15 条未过 T4 clean-span 门** |
| Commons c02 批 | 6 项 | 否 | 条目级权利形态 + 下载授权 + 切窗 + 五门 |
| archive.org 批 | 21 项（12 项已探测） | 否 | 条目级权利（4 项无 license URL）+ 下载授权 + 切窗 + 五门 |
| 零下载选窗（c01/c04 缺段） | **25 条** | 是 | **新增上游帧 0、新增镜头 0** ⇒ 只能修画面质量 |

### 10.3 缺源（本机没有对得上的素材）

| 缺源 | 数量 | 说明 |
| --- | ---: | --- |
| 上游原片 | **14 部** | 记录路径 **0/14** 在位；`~/.cache/narralens-first-chapter-r3/assets` 里 **0 个** webm/ogv ⇒ **无法再切出新上游区间** |
| c04-p03 语义 | 1 段 | 公共财政 / 老龄化 / 医疗养老照护 / 债务 / IMF 机构视角：本地只有上海街景与校园毕业影像，**没有一条能指认财政** ⇒ **真缺来源，不能按镜头总数填平** |
| campus 烧字行 | 19 窗（其中 6 窗在 c01/c04 缺段内） | 源片带中文歌词叠加，T3 G2 全部拒；处理方式待裁（裁掉 / 图卡承载 / 另选来源） |
| 已登记未采纳资产 | 12 条 | 实测 `upstream_frames_new_confirmed = 0` ⇒ **不能**当新来源 |

### 10.4 本轮新发现（**登记，不自行修改任何既有件**）

| # | 发现 | 影响 |
| --- | --- | --- |
| **N1** | 47 条干净 take 实际落成 **28 个最大连续上游区间**（11 组首尾相接、零覆盖空隙，涉及 19 条）。条目间的独立性只靠单次 T4 切点检测，没有第二份独立证据 | **不改 47/103 的算术**，但"47 = 47 个独立 take"这一表述必须加限定；本件已把 47 定义为**镜头身份条目数** |
| **N2** | T4 的硬切判据在既有证据里已被记载**漏掉一次真实叠化**（T5 TrainingWome 段，帧 7531/7532）；同一判据分割出了 229 个镜头 | 真实转场可能藏在某个 clean 区间内，误差方向**只会使计数变小**；灰区漏切率仍未测 |
| **N3** | Host 账本 **100 行登记资产 = 79 个互异 blob**（33 行与他行共 token，12 个 token 被共享）。台账引用的 **988 724 326 B 是按行求和**，**互异 blob 实际只有 766 466 732 B** | 镜头数不变；但"本地池字节上限"应报 **79 个互异 blob / 766 466 732 B**，否则高估 **222 257 594 B** |
| **N4** | 持久台账把**同一条** `counting_blockers`（内含 "B1 only"）同时挂在 B1 与 B5 上 ⇒ B5 的 R6 阻塞在台账里有歧义 | 本件按既有计数说明把 B5 留在"未计入"；台账**未改** |
| **N5** | 47 条中 **3 条单帧**、**9 条不足 1 秒**、20 条不足 4 秒 | 单帧 take 是身份记录而非可用镜头；可用时长 ≥1 s 的 38 条、≥4 s 的 27 条（事实分列，不替代 47） |

---

## 11. NOT_RUN（本件明确没做）

- 未联网、未下载、未取流、未做 HEAD/探测请求。
- 未解码、未重编码、未转码、未切窗、未渲染；**ffprobe 仅取容器元数据（帧率 / 帧数 / 尺寸），
  未解码任何一帧**。
- 未用 GPU、未起 Host、未起浏览器、未登记资产、未建工程/Job、未跑性能矩阵、未跑重型测试。
- 未改生产代码、未改正式工作台 / 源库 / 79 秒包 / 21:43 基线。
- 未改持久台账 JSON、未改 `build_ledger.py`、未改任何既有 `SHA256SUMS`、未改任何既有冻结件、
  未改 `docs/process/00_CURRENT_STATE.json` 或任何其它状态文件。
- 未重切任何既有镜头、未重跑 T3/T4/T5 的任何门、未回上游重核（上游字节不在本机）。
- 未裁定 R1 / R2 / R3 / R4 / R5 / R6 / R7 中任何一条；**未自签独立外审、未宣称任何阶段 PASS**。
- **未提高任何计数**：已证 **47 / 7 780 帧**、待裁 **49 / 64**、逐章 A 口径 **10 / 16 / 9 / 5 / 21 / 1**
  全部原样复现。
- Host 账本只以 `mode=ro` 打开，**未写入**。
- **本件唯一新建的文件**：本文件与同名机读件 `V2_TAKE_INVENTORY_R1.json`（同目录）。

---

## 12. 交付路径

| 交付物 | Windows 路径 | 相对路径 |
| --- | --- | --- |
| 本回执 | `C:\workSpace\videoWorkLine\Narralens\docs\execution\nl-012-long-film-performance\V2_TAKE_INVENTORY_R1.md` | `docs/execution/nl-012-long-film-performance/V2_TAKE_INVENTORY_R1.md` |
| 机读盘点 | `C:\workSpace\videoWorkLine\Narralens\docs\execution\nl-012-long-film-performance\V2_TAKE_INVENTORY_R1.json` | `docs/execution/nl-012-long-film-performance/V2_TAKE_INVENTORY_R1.json` |

两个文件的 SHA-256 由交付方在写毕后单独给出（自引用文件不能内含自身哈希）。
