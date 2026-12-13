# NL-012 c02-p05 · R1 候选 patch（独立候选 source-map / 分镜）

- 任务：`task_b8f2bbee072c` / `ctx_a865e35a5976`（MAIN 裁定 R1）
- 第二轮（装配候选轮）：`task_4019816a231e` / `ctx_37b9b95e4803`（MAIN 裁定装配候选落法）⇒ 见 §9
- 轮次：R1 候选轮（只做轻编译与静态边界报告；浏览器/视频留到资源串行实跑）
- 状态：**候选，未落地**。不覆盖冻结件、不写正式项目、未登记素材、未下载任何素材、未新增模型。
- 证据目录：`docs/execution/nl-012-long-film-performance/evidence/c02_p05_r1_candidate/`

---

## 0. 一句话

R1 的六段结构（本槽位拆成 A 事实卡 / B 示意插入 / C 保留实拍 / D 事实卡 / E 示意插入 / F 保留实拍）已经能过**语义门与真实编译器**；
但它**过不了 wire 校验**，原因是合同上限 `Storyboard.explainer_scenes.maxItems = 32` 而冻结分镜本身已占满 32/32 ——
这是 MAIN 域内的合同决定，不是候选写得不对。为此交出三个变体：V1（35 场景）、V2（33 场景）、V3（32 场景，上限内回退）。

---

## 1. 依据的裁定与边界

MAIN 2026-12-09 裁定 R1（原文要点）：旧机制图**只在本候选槽位退出**，归档历史图与原 21:43/分镜保留，不在 C/F 强贴；
A/D 事实卡作为本候选的事实与限定表达；464 帧不计真实实景，149 帧仍仅为示意候选；
补两条原文锚点（PDF `#page=2` Highlights、`#page=20` Figure 7、产品页发布日期）；
精确核 11/7 推导与选样而非全国总体；没必要时不要加衍生数字；保留出处、只写事实不抄原图；
给基于现有原生编译器的独立候选 source-map/分镜 patch（不覆盖冻结件、不写正式项目、未登记素材）；
核 973 帧、6 段以及字幕安全区、B/E 明确示意与归属；本轮只做轻编译与静态边界报告。

本轮**没有**做的事：没有下载 B1/B5 素材、没有制备、没有渲染、没有浏览器实跑、没有改合同、没有改冻结件、没有改生产代码。

---

## 2. 两条原文锚点：一条核到，两条被取件条件挡住

全部记录在 `evidence/c02_p05_r1_candidate/gao_anchor_ledger.json`（sha256 `61afcf3f…`）。

| 锚点 | 状态 | 依据 |
|---|---|---|
| 产品页发布日期 2025-09-25 | **VERIFIED** | 产品页原文：`GAO-25-108679 Published: Sep 25, 2025. Publicly Released: Sep 25, 2025.` |
| PDF `#page=2`（Highlights） | **NOT_VERIFIED_BLOCKED** | 见下 |
| PDF `#page=20`（Figure 7） | **NOT_VERIFIED_BLOCKED** | 见下 |

被挡的原因（如实记录，六次取件尝试）：

1. `WebFetch https://www.gao.gov/assets/gao-25-108679.pdf` → 取件上限 10 MB 报错（报告 130 页，超限）；
2. `WebFetch …/gao-25-108679.pdf#page=2` → 同上（片段不改变取件上限）；
3. `WebFetch https://www.gao.gov/assets/890/885501.pdf`（无障碍版）→ 同上；
4. `curl -I`（浏览器 UA）`…/gao-25-108679.pdf` → **HTTP/2 403**；
5. `WebFetch https://r.jina.ai/https://www.gao.gov/assets/gao-25-108679.pdf` → 上游 403，文档文本不可得；
6. `WebFetch https://files.gao.gov/reports/GAO-25-108679/index.html` → **HTTP 403**。

因此：

- 卡面引用的是**产品页自带的 Highlights 段落**（与报告 Highlights 同批句子的转录），出处标注为产品页 Highlights，
  并在来源标签里写明「报告 PDF p.2 锚点未核」；
- **Figure 7 的图题、图例、数据在未取到原页前是未知的** ⇒ 本轮卡面、来源件、图层里
  **不出现图号、不出现图、不复述图题、不据图号暗示任何结论**；
- 官方图一张未用（`images_not_used`）。

### 2.1 11/7 的推导与口径（精确核）

11 与 7 **不是同一句原文**，是两段合并读出来的：

- `“Since FY 2015, GAO found the Army’s maintenance costs increased for 9 of the 11 ground vehicles in GAO’s review.”`
  → Army 属主 ⇒ **11**；
- `“…the Marine Corps’ fleet-wide maintenance costs decreased although its per-vehicle maintenance costs increased for four of seven vehicles in GAO’s review.”`
  → `its` 指 Marine Corps ⇒ **7**；
- 11 + 7 = 18 与页首 `“18 kinds of Army and Marine Corps ground vehicles”` 自洽。

选样口径（页面原句）：

- `“We reviewed the availability of 18 kinds of Army and Marine Corps ground vehicles …”`
- `“For the 18 selected Army and Marine Corps ground vehicles that provide combat and support roles, this report examines vehicle availability rates in FY 2024, …”`

⇒ 卡面只说**所选**：`所选 11 类陆军车辆 · 所选 7 类海军陆战队车辆`、`审查范围 · 所选 18 类地面车辆`、
`报告结论限于所选 18 类车辆 · 非全军结论`。**不写**全军/全国总体，**不上**衍生数字（百分比、金额、翻修数一律不上卡）；
`“6 战斗 + 5 支援”` 的细分本页无直接句 ⇒ 不上卡。

---

## 3. 候选结构（六段 / 973 帧）

槽位：`shot-c02-p05`，film 9087–10059，973 帧（32.433 s @30fps），原一镜 973 帧、4 条冻结切片（`@9.0/240`、`@16.0/240`、`@27.0/240`、`@36.0/253`）。

| 段 | film 区间 | 帧 | 画面 | 载体 | 冻结件里的位置 |
|---|---|---|---|---|---|
| A | 9087–9487 | 401 | 事实卡 | `scene-c02-p05a`（explainer 场景） | `@9.0/240` + `@16.0` 前 161 帧（**全为重复帧**） |
| B | 9488–9566 | 79 | 示意插入（维护训练） | `scene-c02-p05b-label`（overlay 标识） | `@16.0` 后 79 帧（重复帧） |
| C | 9567–9806 | 240 | 保留实拍（us-maintenance） | 无场景（纯视频） | `@27.0/240`（章内独占） |
| D | 9807–9869 | 63 | 事实卡（范围限定） | `scene-c02-p05d`（V3 里改用 concept 页） | `@36.0` 前 63 帧（重复帧） |
| E | 9870–9939 | 70 | 示意插入（仓储参访） | `scene-c02-p05e-label`（overlay 标识） | `@36.0` 中段 70 帧（重复帧） |
| F | 9940–10059 | 120 | 保留实拍（us-maintenance） | 无场景（纯视频） | `@36.0` 后 120 帧（独占） |

**帧账（两套口径都核过）**

- 重复帧消解：401 (A) + 79 (B) + 63 (D) + 70 (E) = **613** ⇒ 残差 **0**（编排票口径：同上游文件 + 同区间 + 同裁切）。
- 本槽位真实实拍：973 → **509**（149 示意插入 + 360 保留）；**464 帧（A 401 + D 63）不计真实实景**，是事实卡。
- 149 帧 = 2 个母镜、2 条互不相交源区间（B1 `[1196,1274)` @29.97、B5 `[1099,1168)` @30），**仍只是示意候选**（素材未下载/未制备/未登记）。
- 全片不变：43 → 48 镜，总帧 **39,095**（21:43 基线保持），**448 条字幕 cue 逐条未改**，其余 42 镜与其余 31 个场景逐字节未改。

**归档旧机制图**：`scene-c02-p05`（`logistics_handdrawn_v1`，不透明底板 1792×846 @ fill-opacity .97 + 永久 .48 幕布，
beats 0/92/301/511/783 → 绝对 9087/9179/9388/9598/9870）在本候选槽位**退出**，其 JSON 的 sha256 与 beats 记在
`candidate_patch_manifest.json → storyboard_patch.archived_scene`；**冻结件里的原场景一个字没动**。

---

## 4. 候选 source-map（`candidate_source_map.json`）

`fullfilm-source-map.json` 的 `paragraphs[].background_slices` **没有「无实拍镜」的表达位** ⇒ 本候选**不改冻结 schema**：
A/D 两段在切片表里留空，由分镜侧的 `asset_id = null` + 场景承载（该限制写进 `candidate_patch_manifest.json → source_map_patch.schema_note`，
属 MAIN 的 schema 决定，本轮不动）。

| source_key | 段落起点(帧) | 源偏移(s) | 帧 | 状态 |
|---|---|---|---|---|
| `pending-b1d` | 401 | 39.9065 | 79 | B1 源帧 1196–1274（29.97→30 落 79 帧）；未下载/未登记/未制备 |
| `us-maintenance` | 480 | 27.0 | 240 | 与冻结第 3 行完全一致（未改） |
| `pending-b5s08` | 783 | 36.6333 | 70 | B5 源帧 1099–1168；未下载/未登记/未制备 |
| `us-maintenance` | 853 | 40.4333 | 120 | 原 `@36.0/253` 的 133 重复帧之后的首帧起取 |

切片合计 **509 帧**；新增来源条目只有 `B1`、`B5` 两条**身份登记**（Commons 文件页、署名、许可、窗口），
`sha256`/`path`/`download_url` 一律留空（未下载）。冻结的 `asset_42674c3f…`（973 帧拼接背景）拆镜后不再被引用；
B/C/E/F 四段各需一个新制备资产 —— 本轮不做。

---

## 5. 图层规范

### 5.1 A 段事实卡（`candidate_scene_c02_p05a.json`，401 帧）

- recipe `comparison_v1`（**不能**用 `logistics_handdrawn_v1`/`conditional_chain_v1`：编译器 :93 要求那两种 recipe 全部 claim 为 analysis，
  而本卡是 fact）；`shot.concept_text === ''`（编译器 :88：场景镜不允许旧概念卡并存）。
- 4 条 claim 全部 `kind: fact`，全部引同一个 `verified_data` 源 `gao-25-108679`，
  源 sha256 = 本轮锚点台账 `gao_anchor_ledger.json` 的 sha（`61afcf3f…`），标签写明「Highlights 转录自产品页，报告 PDF p.2 锚点未核」。
- 文字改法（MAIN 裁定「精确核 11/7 推导与选样」的落点）：
  - `陆军 11 类 · 海军陆战队 7 类 · 考察 FY 2024 可用率` → **`所选 11 类陆军车辆 · 所选 7 类海军陆战队车辆 · 考察 FY 2024 可用率`**
  - `报告结论限于这 18 类车辆 · 非全军结论` → **`报告结论限于所选 18 类车辆 · 非全军结论`**
  - D 卡 `陆军 11 类 · 海军陆战队 7 类` → **`所选 11 类陆军车辆 · 所选 7 类海军陆战队车辆`**
  - D 卡 `这份报告只覆盖所选 18 类车辆`（上一轮已改，本轮保持）
- 底板 `rect 0,0,1920×1080` 全幅 `#10252d`；正文 `#f6f0df`、次级 `#a7bbc2`、强调 `#70beb7`。
- 全部文本基线 ≤ 900 px（最低一行为 868 px 的来源行）；右缘估算 ≤ 1856 px。

### 5.2 D 段范围卡（`candidate_scene_c02_p05d.json`，63 帧）

三行：`这份报告只覆盖所选 18 类车辆` / `所选 11 类陆军车辆 · 所选 7 类海军陆战队车辆` / `来源 GAO-25-108679 · 2025-09-25`；
底板同上；reveal 0/6/12。

### 5.3 B/E 示意标识场景（`candidate_scene_c02_p05b_label.json` / `…e_label.json`）

- 7 行、**左下条带** `rect x=64 y=546 w=1792 h=324`（底 870 px ≤ 900 字幕安全区），底色 `#10252d`：
  1. `示意画面｜维护训练示意（非 GAO 报告影像）`（E：`示意画面｜仓储参访示意（非 GAO 报告影像）`）— 34 px
  2. `拍摄 2026 年 3 月｜LARESORO, KE`（E：`拍摄 2025-04-11｜POWIDZ, PL`）— 26 px
  3. 署名第一行 — 26 px
  4. 署名第二行 + 永久链接 — 26 px
  5. `The appearance of U.S. Department of Defense (DoD) visual information` — 24 px
  6. `does not imply or constitute DoD endorsement.` — 24 px
  7. `来源：https://www.dvidshub.net/about/copyright` — 24 px
- claim `illustrative-status` 为 `fact`，源是本轮 `b_e_attribution.json`（sha `9eef41d9…`，`verified_data`：
  本地转录的 Commons/DVIDS 条目字段；非 GAO 材料）。
- 署名用**永久链接** `dvidshub.net/video/998691`（B）与 `…/958544`（E），不用长 slug。

**对编排票的两处纠正**（编排票的 `proposed_region` 不可用，照实记录）：

- 编排票写 `左下条带 x=64..1856, y=880..1010`：① y 到 1010 会撞上字幕带（字幕 pos y=.94、字号 96 ⇒ 字顶约 **919 px**）；
  ② 它给的第 4 行（含 `dvidshub.site` 长链）按 30 px 计宽约 3,800 px，单行放不下 ⇒ 本候选取 y=546..870（≤900），
  署名拆两行、用数字永久链接，逐行核宽（见 `contrast_report.json` 的 `right_edge_px`）。
- 不背书句措辞：编排票的 `persistent_disclaimer.lines` 写 “Department of **War** (DoW)”，
  而同票 `credit.disclaimer_item_page`/`credit_longform` 照录的 DVIDS 原句是 “Department of **Defense** (DoD)”
  ⇒ 本候选用 DoD 原句，编排票的 DoW 写法**照原样留档不追改**（措辞是 MAIN/Codex 的裁定，本轮只记录差异）。

---

## 6. 合同上限：这是本轮唯一的硬阻塞

`contracts/agent-driven-a.schema.json` 的 `Storyboard.explainer_scenes.maxItems = 32`，而**冻结分镜本身已有 32 个场景（32/32，正好占满）**。
⇒ 任何「把 c02-p05 拆成多镜、每镜一个场景」的 R1 候选，场景数必然 > 32，wire 校验必然被拒。这不是候选写多了，是上限本身挡住了拆分。

三个变体（都真跑过校验，失败原样留存）：

| 变体 | 文件 | 镜 | 场景 | wire | 语义门 | 代价 |
|---|---|---|---|---|---|---|
| V1 主候选 | `candidate_storyboard.json` | 48 | 35 | **FAIL**（仅 `explainer_scenes` maxItems） | PASS | 需 MAIN 把上限提到 35 |
| V2 无 B/E overlay | `candidate_storyboard_no_be_overlay.json` | 48 | 33 | **FAIL**（仅 maxItems） | PASS | 需提到 33；且画面上**没有任何** B/E 归属信息 |
| V3 上限内回退 | `candidate_storyboard_cap32.json` | 48 | 32 | **PASS** | PASS | D 段改用 concept 页（失去屏上 source/claim 结构与编译器几何门），且 B/E 同样无标识 |

V3 的 D 段走 `shot.concept_text`（`native-draft-plan.ts:208`：无资产镜必须有 concept 文本或绑定场景），
由 `native-draft-assembler.ts:36 conceptPage` 渲染（居中卡片，字级 49 px、行高 1.45，卡片宽 86%、高 ≤78%，
页面自带运行时溢出检查：超出即抛错）。文本见 `candidate_d_concept_text.json`。

**需要 MAIN 定的**（本票不改合同）：上限提到 35 / 33，还是接受 V3 这类回退。

---

## 7. 静态边界报告

### 7.1 本轮静态核到的（`static_boundary_report.json`）

- 候选分镜过工作树真实 wire 校验（`validateAgentDefinition('Storyboard', …)`）与真实语义门（`checkExplainerScenes`）——
  V1/V2 按预期只在 wire 的 `explainer_scenes` 上限上被拒，V3 干净通过；
- 四个新场景**真编译**成场景页（`compileExplainerScene`），字节数与 SHA-256 在案（见 §9）；
- **基线对照**：冻结分镜同样过这两道门（PASS）⇒ 候选的结果可归因到本 patch，而不是门槛本来就松；
- **12 条负控全部被拒**（recipe 换成 logistics_handdrawn_v1、时长不符、reveal 未排序、claim 未被层引用、
  reveal 越界、文本含控制字符、rect 越画布、source 为空、fact 引了非 verified_data 源、fact 无 source_ids、
  层 claim_ids 为空、B/E 场景的 fact 引了 analysis_framework 源）⇒ 门是活的；
- 帧账：六段 401+79+240+63+70+120 = 973；全片 39,095 帧与 21:43 基线不变；448 条 cue 逐条未改；
- 字幕安全区：所有卡面/标识文本基线 ≤ 900 px（字幕字顶约 919 px）；
- 右边限：所有文本估算右缘 ≤ 1856 px；对比度全部 ≥ 4.5:1（`contrast_report.json`，逐条列出字体、底色、右缘、对比度）；
- 613 重复帧残差 = 0；候选切片覆盖 509 帧；
- **冻结件未被改**：读前读后 SHA-256 一致
  （`fullfilm-source-map.json` = `1997ba7a…`，`chapters-storyboard.json` = `d1ae1ce6…`）。

### 7.2 本轮**没有**测的（NOT_RUN）

- **浏览器实测**：文本真实字形宽度（`getBBox`）、字体回退、行距与换行、concept 页的实际溢出；
- **画面可见性**：卡片与标识在实拍画面上的可读性；**B/E 整段被 .48 幕布压暗后的实际观感**；
- **B/E 实拍素材本身**：未下载、未制备、未登记（本机无该素材）；
- A/D 卡片在 1080p 成片里的实显效果、字幕与卡片同时在屏的排布；
- 29.97 → 30 fps 的逐帧落格（B 段 79 帧）；
- 跨章源区间重用的整片复核（编排票自己记的 NOT_RUN）；
- 资产登记、权利链与商业使用定性（MAIN 域）；
- 渲染、制备、发布、成片 —— 一概未做。

### 7.3 B/E 载体方案的代价（已量化、未实测）

唯一现成的**屏上**载体是 explainer overlay，但编译页固定带一层 `rgba(0,0,0,.48)` 幕布，
而 `asset_id !== null` 的镜会把该页以整幅 iframe 叠在视频上（`native-draft-assembler.ts:84-89`）⇒
**B/E 整段实拍被压暗 48%**。压暗幅度是编译页字节里的固定 CSS 值（可在 `compiled/*.html` 里核），
**实际观感未实测**。三条备选：素材烧入（下一轮，需下载/制备）、字幕轨（改字幕语义，未采用）、overlay（本轮实现）。

### 7.4 待 MAIN 裁定

1. **合同上限**：`explainer_scenes.maxItems` 提到 35（V1）/ 33（V2），还是接受 V3 回退；
2. **B/E 示意标识与归属的载体**：overlay（压暗 48%）/ 素材烧入 / 字幕轨；
3. **C/F（us-maintenance）的不背书句与既有署名**：同样不能靠 overlay 而不压暗（C/F 无场景）；
4. **A 段 401 帧由实拍改事实卡**是否接受（本槽位实拍 973 → 509）；
5. `fullfilm-source-map.json` 是否需要表达「无实拍镜」段（schema 变更）；
6. V3 里 D 段用 concept 页承载（失去屏上 source/claim 结构）是否接受。

---

## 8. 执行收据

工作树（实现侧源码）：`/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`（**dirty，本票未改任何生产代码**）
canonical 检出（合同/文档/冻结件，只读）：`/mnt/c/workspace/videoworkline/Narralens`

| 命令 | exit | 结果 |
|---|---|---|
| `python3 scripts/build_candidate_patch.py .`（证据目录内） | **0** | 生成全部候选件；自检 `problems: []` |
| `NL_REPO=<工作树> <工作树>/node_modules/.bin/tsx scripts/check_candidate.mts .` | **0** | 基线 2 PASS + 三变体（wire 按预期）+ 语义门 + 7 次真编译 + 12 条负控 ⇒ `ALL CHECKS PASSED` |

原始输出：`build_output.txt`、`check_output.txt`（本目录）。产物 SHA-256 清单见 `SHA256SUMS`（28 项，`sha256sum -c` 28/28 OK）。
`check_output.txt` 里除 PASS 行外还有一条 **OBSERVED** 行：`claim.kind fact→analysis 不被机器拒`（见 §9）。

关键产物 SHA-256（节选，完整见 `SHA256SUMS`）：

| 文件 | sha256 |
|---|---|
| `gao_anchor_ledger.json` | `61afcf3fcc8b233307c39971fe5ebd9e686256b0245f2098b80b1bab8e39ada4` |
| `b_e_attribution.json` | `9eef41d918b3c5d6644d202c1c49414001697d7c7894dbb083daf32b317e5a17` |
| `candidate_storyboard.json`（V1） | `f423d1bfc93b2d0a45350ef77f7e9c9a52d3dac2f1710b4d07c932a6ee93a269` |
| `candidate_storyboard_no_be_overlay.json`（V2） | `d63c9d1a2cf73ebb4f448f3ef5c3b597eafb719596bd9801fb680b421af43a1c` |
| `candidate_storyboard_cap32.json`（V3） | `1e5906f92d3fc6d342123d682845a05a4f008f068c4d505e15983ef75cec44f7` |
| `compiled/…__scene-c02-p05a.html` | `41ce39e53940428a0bc40744c01a95668f4394102c90a1e7692f72867905fc7e` |
| `compiled/…__scene-c02-p05b-label.html` | `f284da6f9220c0c7118af415d92a78eeb8ae7cc54513234695773de075bfaa4b` |
| `compiled/…__scene-c02-p05d.html` | `a82e1d6a7df03492f7c02d5467f92e2c799c40ba85eea902afc51a312d352be8` |
| `compiled/…__scene-c02-p05e-label.html` | `38edfdfce2c4d21f474e2b216f0fca231ecc09010810373a5c465f3e86f0dddf` |

冻结件（**只读、未改**）：

| 文件 | sha256 |
|---|---|
| `nl-005-full-film-continuation/fullfilm-source-map.json` | `1997ba7a154634e7f5fcdf050fd263bdb2c5ec0141bfc17f57ef0c121fd48d2d` |
| `nl-005-full-film-continuation/art-rollout-run-01/formal/chapters-storyboard.json` | `d1ae1ce6fee8404ad5c8d568bf2bd4decb1490666c5f11e74603e00a6d032b91` |

---

## 9. 第二轮：装配候选轮（MAIN 2026-12-09 裁定后的落法）

- 任务：`task_4019816a231e` / `ctx_37b9b95e4803`
- 状态：仍是**候选**。本轮未改生产代码、未改合同、未改冻结件、未下载/制备/登记素材、未做浏览器与视频实跑。
- 可复用验证清单：`evidence/c02_p05_r1_candidate/MINIMAL_VERIFICATION_CHECKLIST.md`；固定候选 SHA：同目录 `CANDIDATE_SHA.json`。

### 9.1 裁定 → 落点（逐条）

| MAIN 裁定 | 落点 | 证据 |
|---|---|---|
| 不升 `Storyboard.explainer_scenes.maxItems`，V3 只作本轮装配候选 | V3 = `candidate_storyboard_cap32.json`（32 场景，wire 干净通过）；V1/V2 内容未改，仍仅因上限被拒 | `check_output_round2.txt` |
| 保留 A 的结构化事实卡 | A 仍是场景 `scene-c02-p05a`，source/claim 结构不变（真编译 9,598 字节） | `candidate_scene_c02_p05a.json` |
| D concept 文本精简为「仅限 GAO 所选样本」，报告出处留在 manifest | D 卡面 `concept_text = "仅限 GAO 所选样本"`；出处写在 `candidate_patch_manifest.json → assembly_candidate_v3.d_report_provenance` 与 `gao_anchor_ledger.json` | 同左 |
| 接受 D 的结构化图层降级作为候选限制 | manifest 与 `static_boundary_report.json` 记为已知限制（D 失去屏上 source/claim 结构） | 同左 |
| B/E 与 C/F 的署名及示意标记不能省略、不能覆盖旁白单行字幕 | 四镜都挂原生概念页侧栏：屏上「示意画面｜非GAO影像」+ 一行署名；实测 7/7、4/7、6/7、4/7 行，卡片底边 ≤ 741.3 px，字幕带 938.4–1039.2 px 未被压 | `concept_fit_report.json`、`candidate_preview_input.json` |
| 先核现有原生文字/资料署名载体（非 explainer 的全屏幕布） | 载体审计落在 `native-draft-assembler.ts:36-42/89/91`（概念页）与 `:125`（rights.json 资料署名侧写）；explainer overlay 的 48% 幕布按本轮指定不采用 | `candidate_preview_input.json → carrier_evidence` |
| 不存在可用轨则明确采用阻塞 | 三条采用阻塞列在 §9.4 | `candidate_preview_input.json → blocked_on_screen` |
| PDF 锚点以产品页为权威；全文提取失败就只记索引级 | 产品页 WebFetch 成功 ⇒ **索引级**核对；`#page=2` / `#page=20` / Figure 7 仍 NOT_VERIFIED_BLOCKED（产品页无页码锚点、全页无 “Figure 7”） | `gao_anchor_ledger.json` |
| 以可复用最小验证清单及固定候选 SHA 收尾 | `MINIMAL_VERIFICATION_CHECKLIST.md`（M0–M6）+ `CANDIDATE_SHA.json` | 同左 |

### 9.2 屏上载体矩阵（行数为字节级 CSS 实测）

| 镜 | 帧 | 载体 | 屏上文本 | 实测行数 | 卡片盒 px | 压字幕带 |
|---|---|---|---|---|---|---|
| A | 401 | explainer 场景 `scene-c02-p05a` | 结构化事实卡（source/claim 结构保留） | 真编译 9,598 字节 | — | 否 |
| B | 79 | 概念页侧栏（34%×74%，left 62%、top 6%） | 示意画面｜非GAO影像 ／ Video by Staff Sgt. Raquel Birk, U.S. Army Southern European Task Force, Africa, via DVIDS | 7/7（0.45–0.60em 成立；0.65em → 8 行） | [1190, 187.7, 1751.6, 741.3] | 否 |
| C | 240 | 概念页侧栏 | 示意画面｜非GAO影像 ／ U.S. Army video by Sgt. 1st Class Tanisha Karn | 4/7（0.45–0.65em 全成立） | [1190, 294.3, 1751.6, 634.7] | 否 |
| D | 63 | 概念页整幅（无资产 ⇒ 整幅卡片） | 仅限 GAO 所选样本 | 1/9 | [0, 421.9, 1651.2, 658.1] | 否 |
| E | 70 | 概念页侧栏 | 示意画面｜非GAO影像 ／ Courtesy Video, 405th Army Field Support Brigade - Europe & Africa, via DVIDS | 6/7（0.45–0.60em 成立；0.65em → 8 行） | [1190, 223.3, 1751.6, 705.7] | 否 |
| F | 120 | 概念页侧栏 | 同 C | 4/7 | [1190, 294.3, 1751.6, 634.7] | 否 |

字幕带 938.4–1039.2 px；本槽位最宽 cue `c02-u20-line-05` 单行成立（全片最宽 `c03-u16-line-03` 1401.6 px，单行）。
被拒备选的反面证据：编排票整块 21 行 > 7 行且卡片底边 1238.6 px **压住字幕带**；「标识+署名+永久链接」11 行 > 7；加空格的标识占 2 行 ⇒ 比 chosen 多 1 行。

### 9.3 归属侧写（rights.json 拟定值；素材未登记）

B/C/E/F 四镜各给出 `source.label`（署名逐字）、`source.uri`（DVIDS 数字永久链接 / Commons 条目页）、`license.label`（Public domain (PD-USGov-Military-Army)）、`rights_ref`（DoD 不背书原句 + 拍摄日期地点 + VIRIN）。全文见 `candidate_preview_input.json`。素材未下载、未制备、未登记 ⇒ 这些只是制备时应写入的拟定值。

### 9.4 采用阻塞（三条，等 MAIN 裁定）

1. **永久链接、拍摄日期地点、DoD 不背书句无法上屏**：编排票整块 21 行 > 侧栏 7 行；B 的「标识+署名+永久链接」11 行 > 7；整块卡片底边 1238.6 px 压住字幕带 ⇒ 页面按自带溢出检查会抛错。落点＝rights.json 侧写。
2. **不背书句没有可上屏的原生轨**：概念页侧栏放不下；explainer overlay 会把整段实拍压暗 48%，而本轮指定走非 explainer 的原生载体。
3. **概念页 overlay 与视频轨的层叠次序静态不可判定**（`film.html` 里 concepts 轨排在 visuals 轨之前，`native-draft-assembler.ts:107-112`）⇒ 屏上署名是否真的可见只能在实跑轮核；若被视频压住，B/C/E/F 的屏上署名方案整体失效（只剩侧写）。

已知代价：概念页侧栏是右上角 34%×74% 的不透明卡片，**不是**下三分之一字幕条；B/E 是示意插入（79/70 帧）、C/F 是保留实拍（240/120 帧）。

### 9.5 GAO 锚点：本轮只做到索引级

产品页 WebFetch 成功 ⇒ Highlights 段落可逐字引用（18 类车辆、11 陆军 + 7 海军陆战队、九项维持挑战、翻修 1,278→12 与 725→163、FY2023 合计 >$2.3B 等）。
但产品页**不给页码锚点**（Full Report `/assets/gao-25-108679.pdf` 与 Accessible PDF `/assets/890/885501.pdf` 都没有 `#page=`），全页也没有 “Figure 7” 字样 ⇒ `#page=2` / `#page=20` / Figure 7 仍为 NOT_VERIFIED_BLOCKED；卡面与来源件**不出现任何图号、图或图题**。

### 9.6 与第一轮的关系（逐文件机器核对）

- **V1/V2 内容未改**：两者字节变化的唯一原因是 p05 场景的 `sources[0].sha256` 绑定到锚点台账 SHA，而台账本轮新增了索引级锚点 ⇒ 机器复算可复原第一轮字节（V1 把两处 sha256 换回 `61afcf3c…` 后重算 = `f423d1bf…`；V2 换回后 = `d63c9d1a…`，与第一轮**完全一致**）。编译出的场景页字节**全部未变**（`compiled/*.html` 七个文件 SHA 与第一轮相同）。
- **V3 的变化只有五处**：`shot-c02-p05b/c/d/e/f` 的 `concept_text`（B/C/E/F 新增屏上标识+署名，D 精简为「仅限 GAO 所选样本」）＋ 场景 A 的 `sources` sha256；帧数 39,095、cue 448、场景数 32、其余镜与场景逐条未变。

### 9.7 第二轮执行收据

| 命令 | exit | 结果 |
|---|---|---|
| `python3 scripts/concept_fit.py .` | **0** | chosen 5 条全在预算内且不压字幕带；4 条被拒备选的超限行数在案（日志 `concept_fit_output.txt`） |
| `python3 scripts/build_candidate_patch.py .` | **0** | 六段 973 帧 / 全片 39,095 / 448 cue / 重复残差 0；冻结件读前读后 SHA 一致（日志 `build_output_round2.txt`） |
| `python3 scripts/build_preview_input.py .` | **0** | 六镜载体齐、`problems none`；归属侧写逐镜给出（日志 `preview_input_output.txt`） |
| `NL_REPO=<工作树> <工作树>/node_modules/.bin/tsx scripts/check_candidate.mts .` | **0** | 基线 2 PASS + 三变体 + 7 次真编译 + 12 条负控 + 2 道载体一致性检查 ⇒ 29 PASS / `ALL CHECKS PASSED`（日志 `check_output_round2.txt`） |
| `python3 scripts/freeze_candidate_sha.py .` | **0** | `CANDIDATE_SHA.json` 冻结 14 个候选件的 SHA |

装配候选 SHA-256（完整清单见 `CANDIDATE_SHA.json` 与 `SHA256SUMS`）：

| 文件 | sha256 |
|---|---|
| `candidate_storyboard_cap32.json`（V3 装配候选） | `ab01bf85256ff996dd3bce6b35e4b56f06bba4a0e1c96b2fbeecfbfc5875cf9f` |
| `candidate_preview_input.json` | `8a3385cf6f4fb65bd1e00e6b3cdadd794964987524a2a2ee694471a528b7ab95` |
| `concept_texts.json` | `dee0d2407cca9c6e274332cfc9c0bacfc20ecf8a8a8c4429bb380b2b4888090f` |
| `concept_fit_report.json` | `9be2c5c068ce635016bc2811010635035c961c7ab5991597c9f87d0925c1a009` |
| `gao_anchor_ledger.json` | `eee70f7ad17b2c927f36330428437b5b41ba9e7029f92991ac13454509f2c054` |
| `candidate_patch_manifest.json` | `be87306f838c7c998cc87edc1570e6dc24bdb2ff5bf8f0bb4de53437d2f9a524` |

---

## 10. 声明

- 本轮只做轻编译与静态边界报告；**未**自签独立外审，**未**声称全阶段 PASS。
- 负控是「证明门是活的」，不是「证明实现正确」；12 条负控覆盖的是编译器与 wire 上**已写下的门**，
  没有写的门（例如 `claim.kind` 是作者声明、机器不核语义）在本轮如实标注为 OBSERVED。
- 浏览器/视频一律留到资源串行实跑轮；本报告 §7.2 是那轮的前置清单。
- 第二轮（§9）同样：未自签独立外审、未声称全阶段 PASS；三条采用阻塞（永久链接/日期地点/不背书句无法上屏、
  不背书句没有可上屏的原生轨、概念页 overlay 层叠次序静态不可判定）已如实列出；
  概念页行数是**字节级 CSS 的保守模型实测**，浏览器实测仍未跑（M6）。
