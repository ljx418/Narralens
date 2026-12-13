# NL‑012 c02‑p05 证据卡层规范（A 卡 401 帧 / D 拍 63 帧）

**结论：本票把 c02‑p05 的 A 段 401 帧与 D 段 63 帧做成两张可核的 GAO 事实卡场景（`comparison_v1`），给出逐条出处、逐帧计划与版式；两张卡已通过工作树里的真实 wire 校验、真实语义门与真实编译，并附 10 条负控证明门是活的。本票未登记、未入片、未渲染、未改冻结记录与正式工程，成片 21:43 基线不变；冻结机制图 `scene-c02-p05` 的处置**留作待裁定项，本票只给方案与后果。**

证据目录：[evidence/c02_p05_evidence_card/](evidence/c02_p05_evidence_card/)（场景 JSON、逐帧计划、拆镜提案、出处件、对比度报告、编译页、两个脚本、命令回执、SHA256SUMS）。

上游依据：[编排表](NL012_C02_P05_ARRANGEMENT_TABLE.md)（本票沿用其六段与 11 条 cue，不改）、[独立复核](NL012_C02_P05_INDEPENDENT_REVIEW.md)、冻结源记录 `../nl-005-full-film-continuation/fullfilm-source-map.json` 与 `../nl-005-full-film-continuation/art-rollout-run-01/formal/chapters-storyboard.json`。

## 1. 本票做什么 / 不做什么

| 做 | 不做 |
| --- | --- |
| 取 GAO‑25‑108679 **产品页**元数据，逐条抄录成出处件 | 不取全文 PDF（超 10 MB 上限），不核报告内部页码锚点 |
| 设计并机器核验 A 卡 / D 卡两张场景（wire + 语义 + 编译 + 负控） | 不登记资产、不入片、不渲染、不改 `fullfilm-source-map.json` 与分镜 |
| 给出逐帧计划、版式、对比度与字幕安全区 | 不替 MAIN 决定冻结机制图的处置 |
| 沿用编排表的 149 帧插入与 360 帧保留 | 不改编排表结论（149/464/360 与 613 的口径照录） |

未使用任何官方图片（MAIN 裁定：优先短报告索引与结构化事实重排）⇒ 不涉及图源/第三方署名问题。

## 2. 出处：唯一采用的 GAO 材料

来源页：`https://www.gao.gov/products/gao-25-108679`（2026‑12‑09 取件）。
转录件：[evidence/c02_p05_evidence_card/gao_product_page_facts.json](evidence/c02_p05_evidence_card/gao_product_page_facts.json)，SHA‑256 `92ec84c2e935f31f8536c8dc160401101dbd1f0e6a10491758522f57356cabb5`（该摘要就是两张场景里 `verified_data` 来源的 `sha256`）。

取件限制（照录，勿当成已核）：

1. `curl` 直取 gao.gov 返回 **HTTP 403**（站点机器人保护），**原始 HTML 字节未归档**；本件是转录件，不是 GAO 页面的字节副本。
2. 全文 PDF `/assets/gao-25-108679.pdf`（130 页）与无障碍版 `/assets/890/885501.pdf` **均超取件工具 10 MB 上限**，未取到 ⇒ **报告内部页码锚点 NOT_VERIFIED**。
3. `/assets/gao-25-108679-highlights.pdf` **404**；产品页自带 Highlights 段落，已抄录。

事实 → 卡面映射（`fact_id` 与场景 `claim_id` 同名）：

| claim_id | 出处句（产品页原文） | 用在 |
| --- | --- | --- |
| `report-id` | “GAO‑25‑108679 Published: Sep 25, 2025. Publicly Released: Sep 25, 2025.” / 报告标题 | A 卡 `card-bg`/`agency`/`report`、D 卡 `scope-credit` |
| `sample-scope` | “We reviewed the availability of 18 kinds of Army and Marine Corps ground vehicles …”；“For the 18 selected Army and Marine Corps ground vehicles … examines vehicle availability rates in FY 2024 …” | A 卡 `sample` |
| `factors` | “Factors affecting maintenance included shortages of spare parts, skilled maintenance personnel, and proprietary technical data.”；“two challenges affected all 18 ground vehicles in this review: a lack of parts and materiel and not having current technical data or drawings.” | A 卡 `factors` |
| `scope-limit` | 同 `sample-scope` 第二句（限定句） | A 卡 `sample`、D 卡 `scope-head`/`scope-detail`/`scope-credit` |

**「陆军 11 类 · 海军陆战队 7 类」的读法**（不是本页的一句原文，已在出处件里单列 `derivation_note`）：“… increased for 9 of the **11** ground vehicles in GAO's review”（Army 属主 ⇒ 11 类陆军车辆）＋“**the Marine Corps'** fleet-wide maintenance costs decreased although **its** per-vehicle maintenance costs increased for **four of seven** vehicles in GAO's review”（its ⇒ Marine Corps ⇒ 7 类海军陆战队车辆）；**11 + 7 = 18**，与 “18 kinds of Army and Marine Corps ground vehicles” 自洽。卡面因此只写 18 / 11 / 7 三个数字，**不写「6 战斗 + 5 支援」**（该细分本页无直接句）。

已核但**不上卡**（留待 MAIN 裁定是否加行）：「none of the Army vehicles we reviewed met the Army's goal of availability 90% of the time in FY 2024」；「mission capable rates declined for 16 of the 18 vehicles we reviewed」（FY2015 起）；「FY2023 两军合计 23 亿美元以上维修经费」；「翻修数 1,278 → 12」。不上卡的共同理由：旁白未展开，且并列易被读成全军结论。

## 3. A 卡图层规范（`scene-c02-p05a`，401 帧）

契约形状：`recipe: comparison_v1`、`fps 30`、设计画布 1920×1080、`coordinate_unit: centipixel`、绑定 `shot-c02-p05a`（`asset_id: null`，**场景页本身即画面**）、`duration_frames 401`（与镜长严格相等）。
事实 claim 4 条，全部 `kind: fact` 且只引 `verified_data` 源 `gao-25-108679`；**每个 claim 都被至少一个层引用**（编译器第 105 行强制，否则报 `Invalid ExplainerScene`）。

| 层 | claim_ids | 元素（px，x/y 为锚点，字体 px） | 色 | 出现帧（段内 / 成片） |
| --- | --- | --- | --- | --- |
| `card-bg` | report-id | rect 全幅 0,0 1920×1080；text “证据卡 · 所引报告索引” @112,124 (30) | `#10252d` / `#70beb7` | 0 / 9087 |
| `agency` | report-id | text “美国政府问责局（GAO）” @112,196 (52) | `#f6f0df` | 92 / 9179 |
| `report` | report-id | “GAO‑25‑108679 · 2025‑09‑25 公布并公开” @112,268 (40)；“Weapon System Sustainment: Various Challenges Affect Ground Vehicles' Availability for Missions” @112,312 (30)；底行“来源 GAO‑25‑108679 · 2025‑09‑25” @112,868 (30) | `#f6f0df` / `#a7bbc2` | 125 / 9212 |
| `sample` | sample-scope, scope-limit | “审查范围 · 所选 18 类地面车辆” @112,420 (44)；“陆军 11 类 · 海军陆战队 7 类 · 考察 FY 2024 可用率” @112,472 (32)；“报告结论限于这 18 类车辆 · 非全军结论” @112,528 (30) | `#f6f0df` / `#a7bbc2` | 207 / 9294 |
| `factors` | factors | “报告列出的三类维修影响因素” @112,596 (30)；三个要素块 rect+text @620–696（76 高）：`零件与物料` @112–632 / `技术资料与图纸` @660–1280 / `熟练维修人员` @1308–1808 | `#193a43` / `#f6f0df` | 317 / 9404 |

版式常量：左边距 112 px；右边限 1856 px（所有文本右缘 ≤ 1856）；最小字号 30 px（房屋地板 30）；**卡内最低文字基线 868 px**；字幕带上沿 900 px（`explainer-subtitle-style.ts:8`：pos y=.94 → 约 1015 px，字号 96）。

## 4. D 拍图层规范（`scene-c02-p05d`，63 帧，范围限定拍）

同样 `comparison_v1`、`asset_id: null`、不透明底板 `#10252d`。**只讲报告样本范围，不含任何武器细节、不含性能结论、不含金额**（MAIN 本票要求）。

| 层 | claim_ids | 元素 | 出现帧（段内 / 成片） |
| --- | --- | --- | --- |
| `card-bg` | scope-limit | rect 全幅 | 0 / 9807 |
| `scope-head` | scope-limit | “这份报告只覆盖所选 18 类车辆” @112,430 (44) | 0 / 9807 |
| `scope-detail` | scope-limit | “陆军 11 类 · 海军陆战队 7 类” @112,492 (32) | 6 / 9813 |
| `scope-credit` | report-id, scope-limit | “来源 GAO‑25‑108679 · 2025‑09‑25” @112,566 (30) | 12 / 9819 |

措辞说明：主行用「**这份报告**只覆盖…」而不是「本次审查只覆盖…」，避免在“中国同类装备”这句旁白同时出现时被读成对中国装备的审查。

## 5. 逐帧计划（沿用编排表的六段，两张卡占 A、D）

| 段 | 成片帧 | 帧数 | 画面 | 卡/场景 |
| --- | --- | --- | --- | --- |
| A | `[9087,9488)` | 401 | **事实卡**（A 卡） | `scene-c02-p05a` |
| B | `[9488,9567)` | 79 | 维护作业示意插入（B1‑D 源帧 1196–1274） | — |
| C | `[9567,9807)` | 240 | 章内独占实拍（冻结切片 @27.0） | — |
| D | `[9807,9870)` | 63 | **事实卡**（范围限定拍） | `scene-c02-p05d` |
| E | `[9870,9940)` | 70 | 仓储示意插入（B5‑S08 源帧 1099–1168） | — |
| F | `[9940,10060)` | 120 | 章内独占实拍（冻结切片 @36.0 尾段） | — |

逐 cue 对齐（11 条真实旁白全部落到段；卡内每个层的出现帧都落在它所服务的那句旁白区间内，A 卡为**严格落在 cue 起点**）：

| cue | 成片帧 | 文本 | 落点 | 卡内出现（成片帧） |
| --- | --- | --- | --- | --- |
| c02‑u19‑line‑01 | 9087–9179 | 这里有一个能落到实处的例子。 | A | 底板 9087 |
| c02‑u20‑line‑01 | 9179–9212 | 美国政府问责局 | A | 机构名 9179 |
| c02‑u20‑line‑02 | 9212–9294 | 在2025年公布的一份报告里， | A | 报告号+日期+标题 9212 |
| c02‑u20‑line‑03 | 9294–9404 | 检查了十八类陆军和海军陆战队 | A | 审查范围 9294 |
| c02‑u20‑line‑04 | 9404–9488 | 指出零件、技术资料 | A | 三要素 9404 |
| c02‑u20‑line‑05 | 9488–9598 | 和维修人员等问题会影响装备可用性。 | B + C | — |
| c02‑u21‑line‑01 | 9598–9671 | 这份报告谈的是所选车辆， | C | — |
| c02‑u21‑line‑02 | 9671–9767 | 不是给整个美军打分，更不能反过来 | C | — |
| c02‑u21‑line‑03 | 9767–9870 | 证明中国同类装备一定没有这些问题。 | C + **D** | D 卡 9807 / 9813 / 9819 |
| c02‑u22‑line‑01 | 9870–9952 | 但它提醒我们：仓库里有， | E + F | — |
| c02‑u22‑line‑02 | 9952–10055 | 和需要时能用，隔着一整套保障体系。 | F | — |

已知的一处**领先**（非缺陷，供审阅）：A 卡第三块「熟练维修人员」在 9404 出现，而旁白「维修人员」在 9488（段 B）才说 ⇒ 观众先看到后听到；这是刻意的“卡面先给全集”，但若 MAIN 要求严格同步，可把该块推到 9488 之前不可行（卡在 9488 结束），或改为在 B 段加一块小标。

## 6. 可读性与渲染事实（已核字节）

- 编译页里有**一层永久 `rgba(0,0,0,.48)` 幕布**，DOM 顺序在 SVG **之前** ⇒ 幕布压的是下面的视频，卡面颜色**不被压暗**（编译页字节可核，见 `compiled/*.html`）。
- 对比度按 WCAG 相对亮度公式逐条算（`contrast_report.json`）：最低 **7.35:1**（标题 `#70beb7` on `#10252d`），其余 7.95–13.93:1，**全部 ≥ 4.5:1**。
- 文本宽度是**脚本估算**（`estimate_width`），未做浏览器 `getBBox` 实测（NOT_RUN）；按估算值全部右缘 ≤ 1856 px，最紧的一行是英文报告标题（估算宽 1486 px，右缘 1598 px，余 258 px）。

## 7. 合同约束与机器核验

用的都是工作树里的真实实现，不重写规则：`src/contracts/agent-driven-validator.ts`（闭合 wire 校验）、`src/host/render/explainer-scene-compiler.ts`（`checkExplainerScenes` 语义门、`compileExplainerScene` 纯源码编译）。

真实门在本提案上生效的约束：

1. 一镜一场景，且 `scene.duration_frames === shot.duration_frames`（编译器 :86）⇒ 拆镜后两张卡的时长必须严格等于各自镜长。
2. `logistics_handdrawn_v1` / `conditional_chain_v1` 要求**全部 claim 为 analysis**（:93）⇒ 事实卡必须用 `comparison_v1`；这也是冻结机制图与事实卡**不能共处一镜**的根因之一。
3. `shot.concept_text` 必须为空（:88）。
4. 每个 claim 必须被至少一个层引用（:105）。
5. `fact` claim 必须引 `kind: verified_data` 的来源且 `source_ids` 非空（:92）。
6. rect / text 出画布即拒（:98–99）；文本含控制字符即拒。
7. reveal 规则（:113–152）：每层与每个 svg 组恰有一次初始 reveal、起始帧非递减、`start < end ≤ duration`、`highlight` 只能一次且需先有初始 reveal。

核验结果（命令与退出码见 §11）：Storyboard、两个 ExplainerScene 的 wire 校验、语义门、两次编译**全部通过**；10 条负控**全部被拒**（改 recipe、时长不等、reveal 未排序、claim 未被引用、reveal 越界、控制字符、rect 出画布、source 为空、fact 引非 verified_data、fact 无 source_ids）。

**机器门没有覆盖的（必须由人核）**：

- 编译器**不**核对 `source_id` 的 `sha256` 是否对应磁盘上任何文件（只有 `svg_group` 才会比对 `source_sha256`）；本票的绑定靠 `SHA256SUMS` + 出处件的逐条原文。
- 编译器**不**核对卡面文字与出处内容是否一致；`claim.kind` 是**作者声明**——负控里专门记录了这一点：把 `fact` 改成 `analysis` **不会**被机器门拒绝（脚本输出 `OBSERVED (非失败)`）。
- 「非全军结论」是本片对范围句的限定式直译，不是 GAO 原文（出处件 `scope-limit.note` 已注明）。
- 排版规则（右边距、字幕安全区、字号地板、对比度阈值）是**本票自加的检查**，不是编译器门。

## 8. 冻结机制图 `scene-c02-p05` 的处置（待裁定，本票未实施）

冻结场景是一镜到底 973 帧的 `logistics_handdrawn_v1`：不透明底板 `x64 y64 1792×846 fill-opacity .97` ＋永久 `.48` 幕布 ⇒ 该槽位的实拍衬底全程基本不可见；5 个节拍锚在成片 9087 / 9179 / 9388 / 9598 / 9870（其中前三个落在 A 卡区间内），文字为「仓库里有，不等于需要时能用」「GAO所选车辆」「零件与维修」「技术资料与人员」「所选样本 · 非全军结论」。

| 选项 | 内容 | 后果 |
| --- | --- | --- |
| **R1（推荐）** | 机制图退出本槽位 | 本槽位只剩两张事实卡做前景舞台；B/E 插入素材可见；冻结件仍在归档里，不删 |
| R2 | 机制图重锚到 C（240 帧）或 F（120 帧） | 需按新 cue 重写 5 个节拍与三段标签、重算 `timing_binding`；属设计 lane 工作（Codex），非本票可做 |
| R3 | 保留一镜到底、机制图不撤 | 与 MAIN「A 段改卡」的裁定冲突，且实拍全程被盖 ⇒ 不成立 |

若 MAIN 要保留机制图，走 R2；若接受“本段由事实卡 + 两段示意插入 + 两段实拍构成”，走 R1。**本票按 R1 的机械前提验证两张卡**（R2 下 A 卡仍可成立，但段划分要随重锚再定）。

## 9. 帧账与口径

| 项 | 帧数 | 计入真实独立实景镜头？ |
| --- | --- | --- |
| 事实卡（A 401 + D 63） | **464** | **否**（MAIN 裁定；图解/解释性叠加场景的帧同样不计为视频 take，见 `SHOT_CANDIDATE_T3_REPORT.md:122-124`） |
| 维护/仓储示意插入（B 79 + E 70） | **149** | 149 帧 = 2 个母镜、2 条互不相交的源区间，**不是 149 个镜头** |
| 保留实拍（C 240 + F 120） | **360** | 是（章内独占；整片投影下仍撞 c04/c06，真正独占只有 24 点——沿用独审结论） |
| 合计 | 973 | 槽位 `[9087,10060)` 无缝无叠 |

613 帧重复的消解（本槽位，冻结计划行口径）：613 ＝ 240（@9.0）＋240（@16.0）＋133（@36.0 头段）；其中 A 段撤下 401、B 段替换 79、D 段撤下 63、E 段替换 70 ⇒ **残差 0**。两种口径下残差都是 0（同起点口径 480+133=613；源区间并集口径下 @9.0+@16.0 重叠段为 450，撤除量随口径变化、残差不随之变化）。

**必须说清的后果**：A/D 两段的 464 帧由实拍变成事实卡，**本槽位的真实实拍帧从 973 降到 509**（149 + 360）。613 重复帧是“被移出计划”，**不是新增了可用实拍**；本票没有为这段补上一镜真实新画面。全片 21:43 基线与总镜头数不变，也**不重算**。

## 10. 仍缺什么 / NOT_RUN

**仍缺（不是“待办”，是本票做不到的事）**

1. **落地未做**：拆镜要改 `fullfilm-source-map.json` 的 p05 切片行与冻结分镜（正式工程改动），本票只出 `shot_split_proposal.json`（状态 `PROPOSAL_NOT_APPLIED`）。
2. **真实 id 未定**：`asset_pending_b1d / c27 / b5s08 / c36tail` 是占位符（wire 合法但非真实资产 id）；登记、制备、入片、渲染全部 NOT_RUN。
3. **PDF 页码锚点未核**：报告内部出处定位（哪一页哪一段）仍缺；产品页转录件不是字节副本。
4. **文本实测未做**：浏览器 `getBBox` 文本框、字体回退（`Microsoft YaHei`/`WenQuanYi Zen Hei`）的实际字形宽度未实测，宽度为脚本估算。
5. **上游 iframe 默认尺寸未核**：无资产的镜（asset_id 为 null）在上游 iframe 里的默认尺寸/留白行为未查（本机无 vendor 检出）。
6. **整片跨章源区间重用复核**：沿用既有独审结论，本票未重算。
7. **正式工程里的"一镜一场景"迁移**：全片 43 资产/39,138 帧的已采纳池统计未因本提案重算（本提案不新增素材）。
8. **§8 机制图处置未裁定**：R1/R2 未择一，R2 的重写节拍未做。

**NOT_RUN**：素材下载、登记、入片、成片渲染；29.97 → 30 fps 逐帧精确落格；1080p 原版分辨率描述子复核；商业使用与 publicity/privacy 判定（沿用编排票的未决项）。

## 11. 待 MAIN / Codex 裁定

1. **冻结机制图的处置**：R1（退出本槽位，推荐）还是 R2（重锚到 C/F，需设计 lane 重写节拍与 `timing_binding`）。
2. **A 段 401 帧换成事实卡是否接受**：这会把本段真实实拍从 973 降到 509；若不接受，替代方案是另找 401 帧真实画面（本票不找）。
3. **「熟练维修人员」要素块领先旁白 84 帧**是否接受（§5 末）。
4. **D 卡主行措辞**「这份报告只覆盖所选 18 类车辆」是否够（避免读成对中国装备的审查）。
5. **是否加一行「未达到 90% 可用率目标」**（已核未上卡，§2）。
6. **版式与字幕带**：左边距 112 / 右边限 1856 / 字幕安全区 900 是本票提案；`explainer-subtitle-style.ts` 的实际字幕带位置与本片字幕是否冲突未复核。
7. **正式工程改动与拆镜**：由谁执行、何时执行；拆镜后全片镜头数与统计如何重算。

## 12. 执行回执

| 命令 | 退出码 | 说明 |
| --- | --- | --- |
| `python3 scripts/build_evidence_card.py .` | 0 | 生成出处件、两张场景 JSON、逐帧计划、拆镜提案、对比度报告；自检 `problems: []`、`checks ok`；`source_sha256 92ec84c2…cabb5`；`card 464 insert 149 kept 360`；`duplicate_remaining 0` |
| `NL_REPO=…/main-integration …/node_modules/.bin/tsx scripts/check_scenes.mts .` | 0 | 真实 wire 校验 ×3、真实语义门、两次真实编译、10 条负控全被拒、1 条 OBSERVED；输出存 `check_output.txt` |

真实门结果（逐行见 `evidence/c02_p05_evidence_card/check_output.txt`）：

```
PASS validateAgentDefinition(Storyboard, board)
PASS validateAgentDefinition(ExplainerScene, scene-c02-p05a)
PASS validateAgentDefinition(ExplainerScene, scene-c02-p05d)
PASS checkExplainerScenes(board)
compiled scene-c02-p05a bytes=9571 sha256=c76337d837b952e0173e54b866829f87e36f726b8e8e3d05236f29ff092e0ca4
compiled scene-c02-p05d bytes=8218 sha256=371c5a2ec8c2d782ee98e3eaba5a34fbc43e442647d5cb6fc599222500f5798e
ALL CHECKS PASSED
```

产物 SHA‑256 见 `evidence/c02_p05_evidence_card/SHA256SUMS`（`sha256sum -c` 全过；`SHA256SUMS` 自身不列入）。

**本票不签独立外审结论，也不签全阶段 PASS**；以上仅为实现者自报的代码、测试、实际命令与退出码、产物摘要、失败与 NOT_RUN。
