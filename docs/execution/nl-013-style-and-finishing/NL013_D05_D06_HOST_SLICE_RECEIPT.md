# NL-013 回执：D-05 / D-06 章节定位与反馈锚点的 Host 独立切片

- 任务：`task_c804c9e658be`（Orca coordinator 派发）；本回执落位与返修任务：`task_9cb52d20efee`
- 实施 lane：main-integration（工作树 `Narralens-agents/main-integration`，分支 `agent-driven/main-a-integration`，HEAD `fe665c3`）
- 参照：canonical `docs/execution/nl-013-style-and-finishing/NL013_GAP_AND_REUSE_MATRIX.md` §D-05/§D-06、
  `FUNCTIONAL_ACCEPTANCE_PREPARATION.md`；NL-014 `AD-E16.5`（风格版本可追踪）、`AD-E16.6`（评论锚点可追踪）
- 状态：**Host 投影/解析切片完成；四轮独立窄审查——第一轮的 MAJOR/MINOR 已修并通过第二轮复核（BLOCKER=0 MAJOR=0 MINOR=1），
  第二轮那条有界 MINOR 已按其意见处理；第三轮（收窄）复核接受该处理，只余一条措辞精确性问题，也已按其意见仅改注释处理；
  第四轮按 MAIN 裁定做**字段改名**（`relocated` ⇒ `envelope_relocated`，只改名字，不改比较算法/segments/摘要行为）；
  定点检查全绿；第三轮措辞修正与第四轮字段改名均已独立窄复核接受（均 BLOCKER=0 MAJOR=0 MINOR=0）；**未签 NL-013 全项 PASS**、未提交、未 push**

---

## 0. 一句话

章节在这里是**一组被声明的段落 id**，不是章号、不是数组位置、不是摘要文本；反馈锚点只记**稳定 id**，
解析时按当前修订的脚本/分镜/快照事实重新落位，落位不到就明确 `stale`，绝不改指。

### 0.1 文件位置（WSL 路径 / Windows 路径 / 仓库相对路径）

本回执在两个检出里各有一份、**内容逐字节相同**（同一份文件复制到两处，SHA256 相同）：

| 用途 | WSL 路径 | Windows 路径 | 仓库相对路径 | 分支 / HEAD |
| --- | --- | --- | --- | --- |
| **本票工作树**（三个实现文件所在，代码核验必须走这里） | `/mnt/c/workspace/videoworkline/Narralens-agents/main-integration` | `C:\workspace\videoworkline\Narralens-agents\main-integration` | — | `agent-driven/main-a-integration` / `fe665c3` |
| **canonical 根**（MAIN 检出，只有合同与文档，没有 agent-driven 源码） | `/mnt/c/workspace/videoworkline/Narralens` | `C:\workspace\videoworkline\Narralens` | — | `migration/m2.2-coordinator-persistence` / `5bfd7ac` |
| 本回执文件（两处同字节） | 上两行的 `docs/execution/nl-013-style-and-finishing/NL013_D05_D06_HOST_SLICE_RECEIPT.md` | 同左（Windows 侧同样在 `docs\execution\nl-013-style-and-finishing\` 下） | `docs/execution/nl-013-style-and-finishing/NL013_D05_D06_HOST_SLICE_RECEIPT.md` | 两处均为未跟踪（`??`），**未提交** |

三个实现文件**只存在于本票工作树**（canonical 根没有 `src/host/agent-driven/` 目录），仓库相对路径与绝对路径：

| 仓库相对路径（工作树根起算） | WSL 绝对路径 | Windows 绝对路径 |
| --- | --- | --- |
| `src/host/agent-driven/chapter-index.ts` | `/mnt/c/workspace/videoworkline/Narralens-agents/main-integration/src/host/agent-driven/chapter-index.ts` | `C:\workspace\videoworkline\Narralens-agents\main-integration\src\host\agent-driven\chapter-index.ts` |
| `tests/agent-driven/integration/chapter-index.test.ts` | `/mnt/c/workspace/videoworkline/Narralens-agents/main-integration/tests/agent-driven/integration/chapter-index.test.ts` | `C:\workspace\videoworkline\Narralens-agents\main-integration\tests\agent-driven\integration\chapter-index.test.ts` |
| `tests/agent-driven/fixtures/nl013-chapter-board.ts` | `/mnt/c/workspace/videoworkline/Narralens-agents/main-integration/tests/agent-driven/fixtures/nl013-chapter-board.ts` | `C:\workspace\videoworkline\Narralens-agents\main-integration\tests\agent-driven\fixtures\nl013-chapter-board.ts` |

工作树的 `docs/execution/` 原本**没有** `nl-013-style-and-finishing/` 目录（只有 `A`、`creative-cues-v1`、
`d02-chart-accent-conditional-chain`、`nl-004-native-integration`、`nl-004-vector-adapter`、`nl-009-driver-resilience`、
`nl-010-services-delivery`、`nl-011-queue-recovery`、`nl-014-consolidated-acceptance`），本票为放本回执**新建**了该目录。

本回执文件自身的 SHA256 不写在自己里面（自指悖论），在交回消息（`orca-ide orchestration send`）里报告。

---

## 1. 真实 producer 到底有没有可靠的章节边界（实测，不是推断）

| 事实 | 位置 | 结论 |
| --- | --- | --- |
| 片子里唯一稳定的内容身份是**段落 id**；个人/研究档里 `paragraph_id` 就是大纲的 `section_id`（一一对应） | `src/host/creative/personal-outline-plan.ts`（`request.script.paragraphs.push({paragraph_id: section.section_id, …})`）、`personalOutlineDigest` 已拒重复 section id | 可用 |
| **没有任何 producer 产出章节 id**：`ReviewPackage.chapter_id` / `RunGate.chapter_id` 在所有生产路径都是 null，唯一生产发布者写死 `chapter_id:null` | `src/host/agent-driven/created-preview-worker.ts:246`；`src/host/creative/fixed-workflow-service.ts:1074,1168`（只透传调用方给的） | **章节实体不存在**；章节 id 不能凭空造 |
| 唯一被**声明**的章节边界是研究档运行域的 `ResearchInputs.first_chapter_paragraph_ids`（有序段落 id 集合，已对脚本/分镜校验） | `src/contracts/agent-driven-types.ts:76`、`src/host/creative/research-inputs.ts:29` | **只有这一处是真边界**，且它只声明一章 |
| 个人档**没有**章节声明；它的段落即大纲小节 | `src/host/creative/execution-profile.ts`（PERSONAL_PLAN 阶段 definition/sample/delivery，无章节门） | 章节单位＝段落（由调用方按大纲小节声明） |
| 镜头帧区间是分镜顺序**推导**出来的既有事实：分镜顺序累加 `duration_frames` | `src/host/render/native-draft-plan.ts`（`shotStart` 累加、`binding.shot_start_frame===shotStart` 校验）、`preparedSourceConsumerGraph` 同规则 | 帧区间可由分镜推导，并由**已提交快照权威**按保留字节重算（`src/host/agent-driven/committed-snapshot-authority.ts:428`） |
| 场景与镜头是 1:1 绑定，且唯一性由编译器校验 | `src/host/render/explainer-scene-compiler.ts:83`（`unique(scenes.map(s=>s.scene_id)) && unique(scenes.map(s=>s.shot_id))`） | 场景↔镜头可判、可拒 |

**结论**：D-05 缺的确实是一个「章节实体」，但**缺的不是帧区间也不是镜头身份**——那两样已经有了。本票没有
新造章节 id，而是把「章节＝被声明的有序段落 id 集合」这一条做成可解析、可判 stale 的投影；章节 id 由
producer 声明时用 producer 的 id，没有时用**内容地址**（对有序段落 id 集合取摘要），位置只记 `ordinal`、永不作身份。

---

## 2. 改动清单（本票只写了这三个文件，全是新增）

| 仓库相对路径 | 变更 | SHA256（第四轮字段改名后的最终字节） |
| --- | --- | --- |
| `src/host/agent-driven/chapter-index.ts` | **新增**：Host 私有模块。章节投影 `buildChapterIndex` + 锚点解析 `resolveAnchor`（含 `segments` 精确分段）+ 选段切锚 `anchorTargetsFromSelection` + 建锚 `feedbackAnchorFact` | `35c3933035dd5529977df15a3a75355ecb69ac74dfd25812816ff3802c0ae516` |
| `tests/agent-driven/integration/chapter-index.test.ts` | **新增**：31 条定点用例（真实 NL-007 分镜形状 + 交错分段 + 包络不动而分段变 + 负向矩阵） | `70feed59c0270ca350a34a9d0b37e92767983dcaa3dbc1f5cd910756fa71f133` |
| `tests/agent-driven/fixtures/nl013-chapter-board.ts` | **新增**：真实 NL-007 脚本（6 段）+ 分镜（11 镜 / 5 场景）的聚焦夹具，带 provenance 与逐字节核对 | `303e0f9d79879e5ae26cfeb579ac5936a20ad92123085bb6bed72c3c920f114a`（本轮未改） |

三个文件在工作树里的 `git status` 均为 `??`（未跟踪）——**本票没有 commit、没有 push**，它们目前只存在于工作树的
未跟踪文件里；本回执在两个检出里同样是未跟踪（`??`）。

**没有动**：任何公共合同（`src/contracts/**`、`contracts/*.json`）、任何表/迁移、任何路由、任何共享 composition、
任何 UI 导出、`src/app/**` 一行未改；没有改任何既有文件；没有动原 79 秒与 21 分钟工件；没有 commit / reset / stash / push。

### 2.1 模块形状（要点）

- **索引**：`ChapterIndex{project_id, snapshot_id, source_digest, revision, fps, frame_count, chapters[], paragraphs[], shots[], unassigned_paragraph_ids[], consumer_graph}`。
  帧区间一律半开 `[start_frame, end_frame_exclusive)`；相邻章节首尾相接不重叠。
- **章节身份**：`chapter_key`＝producer 自己的 `chapter_id`（若有），否则 `chapter-<canonicalDigest(有序段落 id)>[:32]`。
  **重排章节** ⇒ key 不变、`ordinal` 变 ⇒ 锚点仍可解析；**段落换章** ⇒ key 变 ⇒ 旧章锚点 `not_found`（诚实，不改指）。
- **解析结果**：`ResolvedAnchor{chapter_key, chapter_ordinal, paragraph_ids, shot_ids, scene_ids, clip_ids, start_frame, end_frame_exclusive, segments[], envelope_relocated, same_source_digest}`。
  `envelope_relocated`（第四轮由 `relocated` 改名，见 §3.4）**只表示展示包络的移动**（比较包络的两个端点）；目标的确切帧是 `segments`；包络不动而分段漂移的情形**不由该字段反映**（见 §3.2）。
  `same_source_digest` **只表示源摘要是否相同**（比较锚点与索引的 `source_digest`）；它**不能**断定同一修订或不同修订——不同修订可能共用同一摘要。
  `start_frame`/`end_frame_exclusive` 是**展示包络**；`segments[]` 是**精确分段**（每段带自己的半开区间与自己的 shot_ids），
  段与段之间属于别的段落的镜头不在任何一段里。
- **stale 原因枚举**：`project_mismatch` / `source_missing` / `duplicate_id` / `ambiguous_membership` / `frame_conflict` /
  `version_incompatible` / `not_found` / `invalid_target` / `target_out_of_range` / `chapter_partition_missing`。
- **锚点子区间**：锚在镜头内的子区间按**镜头自身首帧**计数，所以镜头前移时子区间跟着走；镜头变短到子区间装不下 ⇒ `target_out_of_range`。
- **复用**：帧区间与 clip id 走**真实 producer** `preparedSourceConsumerGraph`；章节声明走研究档真实运行域事实
  （`chapterDeclarationsFromResearchFirstChapter`）与个人/研究档真实结构（`chapterDeclarationsFromSections`）；
  选段复用 `Selection` 的 `shot_ids` + 半开帧区间，与每个镜头的区间求**交集**（不是裁剪猜测）。

---

## 3. 三轮独立审查 + 第四轮字段改名：发现与处理

### 3.1 第一轮：BLOCKER=0 / MAJOR=1 / MINOR=2

审查结论由协调员转述（`orca-ide` 消息 `msg_e6dfa51e969a`）：**BLOCKER=0，MAJOR=1，MINOR=2**。三项全部在同一隔离三文件切片内修完。

| 级别 | 发现 | 处理 | 落点 |
| --- | --- | --- | --- |
| **MAJOR** | 章节与段落目标只报**一个包络**；当分镜里镜头的区间不连续时（别的段落的镜头夹在中间），这个包络盖住了**不属于它**的镜头——照包络复核会看到锚点从未指过的镜头 | `ResolvedAnchor` 增加 `segments`：**精确的连续游程**，每段带自己的 `start_frame`/`end_frame_exclusive`/`shot_ids`。镜头/场景目标恰好一段；段落/章目标按**自身镜头的连续游程**切段。`start_frame`/`end_frame_exclusive` 保留为展示包络，但复核必须跟 `segments` | `chapter-index.ts`：`AnchorSegment`、`segmentsOfShots()`、`finish()` 与三处目标分支 |
| **MINOR** | 锚点目标的 `format` 没有逐字校验 | `resolveAnchor` 逐字比 `ANCHOR_TARGET_FORMAT`，不符 ⇒ stale `invalid_target`（不再是「读成别的版本」）；`feedbackAnchorFact` 走同一条路径，因此也拒 | `chapter-index.ts`：`resolveAnchor()` 的 target 校验 |
| **MINOR** | 选段里重复出现的 `shot_id` 处理不确定 | **第一处出现生效**，其余进 `deduplicated_shot_ids`（不静默丢弃）；跳过列表同样按去重后的顺序产出 | `chapter-index.ts`：`anchorTargetsFromSelection()` |

**新增用例 6 条**（测试数 24 → 30）：

- 交错段落：板子为 `s-a-1`(p-a) / `s-b-1`(p-b) / `s-a-2`(p-a)，p-a 的镜头被 p-b 的镜头夹在中间。
  段落锚点解析出**两段** `[0,100)` 与 `[150,350)`，**任何一段都不含 `s-b-1`**、也都不覆盖 p-b 的帧；
  同时断言展示包络 `[0,350)` **确实**盖住了 p-b 的帧（这正是必须用分段的理由）。
- 交错章节：只含 p-a 的章同样解析出两段，且 `chapter.contiguous === false`。
- 连续章节：章含 p-a+p-b 时**仍是一段**（`contiguous === true`），分段不是无差别地切开。
- 镜头锚点：恰好一段。
- 重复 `shot_id`：目标每镜一条、`deduplicated_shot_ids` 如实报出重复；未知的重复镜头只被跳过一次。
- 错误 `format`：解析侧 stale `invalid_target`，建锚侧 refused `invalid_target`。

**第一轮返修后的状态**：该轮返修已通过**第二轮独立复核**（见 §3.2）；本轮（第二轮）MINOR 的处理**尚未**经独立复核。

### 3.2 第二轮独立复核：BLOCKER=0 / MAJOR=0 / MINOR=1

复核结论由协调员转述（`orca-ide` 消息，任务 `task_b7385837c5c4`）：**BLOCKER=0，MAJOR=0，MINOR=1**。

| 级别 | 发现 | 处理 | 落点 |
| --- | --- | --- | --- |
| **MINOR** | `relocated`（**当时的历史字段名**；第四轮已由 MAIN 裁定改名为 `envelope_relocated`，见 §3.4）只比较**包络的两个端点**（观察到的 `observed_start_frame`/`observed_end_frame_exclusive` 与当前值），因此这个字段**不能**被读成「目标的确切帧没变」 | 语义在两处显式化：接口注释（`ResolvedAnchor` 的该字段）与解析器注释（`resolveAnchor` 的规则第 5 条 + 计算点旁注）。明确写出：该字段**只表示展示包络的移动**；目标的确切帧是 `segments`；**包络不动而分段漂移**（首末帧未动、中间的镜头换了）这一情形**不被该字段捕获**——那由 `segments` 与 `same_source_digest`（**只比较源摘要是否相同**）承担 | `chapter-index.ts`：该字段的接口注释、`resolveAnchor` 的文档与 `finish()` 里的计算点 |
| — | 复核同时给出替代方案：把字段改名为 `envelope_relocated` | 当轮**未改名**：字段语义已按复核要求显式化，而 `ResolvedAnchor` 的形状若要公开需由 MAIN 冻结（见 §5.3），改名属合同所有者的决定。**MAIN 已于第四轮裁定改名，本轮实施只做改名**（见 §3.4） | 见 §3.4、§5.3 第 7 条 |

**新增用例 1 条**（测试数 30 → 31）：同一包络、分段已变。

- 观察态：段落 `p-a` 的镜头 `s-a-1`(100 帧) 与 `s-a-2`(200 帧) 被 `s-b-1`(50 帧) 隔开 ⇒ 包络 `[0,350)`，分段 `[0,100)`+`[150,350)`。
- 当前态：镜头换成 `s-a-1-later`(150 帧) 与 `s-a-2-later`(150 帧)，中间仍是 50 帧的别的段落 ⇒ **包络仍是 `[0,350)`**，分段变成 `[0,150)`+`[200,350)`；`source_digest` 也换了。
- 断言：`envelope_relocated === false`（包络没动；第四轮改名前写作 `relocated`）、`same_source_digest === false`（**源摘要不再相同**——注意这不是「另一个修订」的证明，不同修订可以共用同一摘要）、`segments` 精确给出新的两段。
- 这条用例把「包络不动 ⇒ 该字段为 false」**以及**「该字段并不代表目标的确切帧没变」写成了可执行的事实，而不是只写在注释里。

### 3.3 第三轮（收窄）复核：只余一条措辞精确性问题

复核结论由协调员转述（`orca-ide` 消息，任务 `task_c739aefa2df2`）：**接受** 该字段的语义显式化与那条新用例，只余**一条措辞精确性**问题。

| 发现 | 处理 |
| --- | --- |
| `same_source_digest` 只比较 `source_digest` 是否相等，**不能**断定「同一修订」或「另一个修订」——**不同修订可以共用同一摘要**。而接口注释与回执里此前写的是「是否在它现在解析到的那个修订上做的」／「读的是另一个修订」 | 接口注释改为逐字表述：**「是否源摘要相同」**（只比较锚点与索引的 `source_digest`），并写明它**不能**断定同一修订或不同修订；修订号是另一条事实（`revision`），目标的确切帧是 `segments`。同样的措辞修正同步到解析器注释（`resolveAnchor` 规则第 5 条、`finish()` 计算点旁注）、测试里那条用例的注释、以及本回执中出现该说法的地方 |

**行为未变**：本轮只改注释，**没有**改任何判断、断言或数据流；`same_source_digest` 的计算仍是 `anchor.source_digest === index.source_digest`。
按任务要求「注释改动无需重跑测试」，本轮仍跑了定点用例与隔离类型检查以确认注释没有破坏文件（见 §4，退出码不变）。

### 3.4 第四轮：按 MAIN 裁定把字段改名为 `envelope_relocated`

MAIN 基于代码搜索冻结并裁定：该字段尚未公开、**尚无生产消费者**，因此把 `ResolvedAnchor.relocated` 改名为
`envelope_relocated`，以准确表达它**只比较展示包络的两个端点**（任务 `task_b86eff80a2ce`）。

**改名前的消费者排查（`rg` / `grep`，在工作树内实测）**：

- 字段 `relocated`（`ResolvedAnchor` 的成员）只出现在两个文件里：`src/host/agent-driven/chapter-index.ts`
  与 `tests/agent-driven/integration/chapter-index.test.ts`；另加本回执与 MAIN 的 `MAIN_COORDINATION_NOTES.md` 两处文档引用。
- `src/**`、`tests/**`、`contracts/**` 内**没有任何**其它地方引用 `ResolvedAnchor` 或 `chapter-index`
  ⇒ 没有路由、没有工作台、没有 app 切片消费该字段，**改名不会波及任何生产消费者**。
- 同名但无关的命中：`src/host/agent-driven/retained-source-tree.ts` 与 `created-source-publisher.ts` 的
  `relocatedTo(...)` 是保留树根迁移 API，与本字段**毫无关系**，**未改动**。

**改了什么（只改名字）**：

| 落点 | 改动 |
| --- | --- |
| `chapter-index.ts` | 接口声明 `readonly relocated: boolean` ⇒ `readonly envelope_relocated: boolean`；局部量 `relocated` ⇒ `envelopeRelocated`，返回对象里写 `envelope_relocated: envelopeRelocated` |
| `chapter-index.ts` 注释 | `resolveAnchor` 规则第 5 条与 `finish()` 计算点旁注里的字段名同步改名（措辞与语义未动） |
| `chapter-index.test.ts` | 3 处断言 `resolved.relocated` / `resolution.relocated` ⇒ `envelope_relocated`；1 处用例名 `"not relocated"` ⇒ `"not envelope-relocated"` |
| 本回执 | §2.1 字段清单、§3.2/§3.3 的历史名称标注、本节、§4 命令与 SHA、§5.3 第 7 条、§6 状态 |

**没有改（逐条核对）**：

- **比较算法一字未动**：仍是 `start !== anchor.observed_start_frame || end !== anchor.observed_end_frame_exclusive`，
  比较的仍是**包络的两个端点**；本地量改名不改变任何运算。
- **`segments` 一字未动**：分段构造（极大连续游程）、`AnchorSegment` 的形状、每段的 `shot_ids` 全部原样。
- **`source_digest` 行为一字未动**：`same_source_digest` 仍是 `anchor.source_digest === index.source_digest`，
  字段名与其口径注释（第三轮的措辞）都未变。
- 没有新增/删除用例（仍 31 条），没有改任何断言的期望值（只改了被断言的属性名），
  没有动公共合同、路由、表、共享 composition、UI，没有扩展实现。

**第四轮独立窄复核结论**：BLOCKER=0 / MAJOR=0 / MINOR=0。复核确认生产类型/返回值统一使用 `envelope_relocated`，局部变量为 `envelopeRelocated`；旧字段成员访问已清除（无关的 `relocatedTo(...)` 不属于本字段）；比较算法、`segments` 和摘要比较行为未变。复核者复跑定点 Vitest 31/31 与隔离 tsc，均 EXIT=0；回执 SHA 与复核表一致，canonical 与工作树两份回执 `cmp` EXIT=0。独立复核结论见 NL-014 `NL013_D05_D06_THIRD_ROUND_REVIEW.md`（第三轮措辞结论）与 `NL013_D05_D06_FOURTH_ROUND_REVIEW.md`（第四轮改名结论）。

---

## 4. 定点检查（实际命令与退出码）

命令都在本票工作树 `/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`（Windows 侧同路径 `C:\workspace\videoworkline\Narralens-agents\main-integration`）下执行，退出码取自被测命令本身（未接管道尾部）。

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `npx vitest run --config vitest.config.ts tests/agent-driven/integration/chapter-index.test.ts` | **0** | 31/31 通过（**第四轮改名后的最终字节**；第三轮同命令亦 EXIT=0 / 31/31） |
| `npx vitest run --config vitest.config.ts tests/agent-driven/integration/chapter-index.test.ts tests/agent-driven/integration/created-consumer-graph.test.ts` | **0** | 36/36 通过（2 个文件，第二轮复跑记录；第三、四轮只改注释与字段名，未重跑此组合） |
| `npx tsc --noEmit --target ES2022 --module ESNext --moduleResolution Bundler --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --resolveJsonModule --esModuleInterop --skipLibCheck --jsx react-jsx --lib ES2022,DOM,DOM.Iterable --types node,vitest/globals src/host/agent-driven/chapter-index.ts tests/agent-driven/integration/chapter-index.test.ts tests/agent-driven/fixtures/nl013-chapter-board.ts`（本切片单独类型检查，选项与仓库 `tsconfig.json` 一致） | **0** | 无错（**第四轮改名后的最终字节**） |
| `npx tsc --noEmit`（全树） | **2** | **19 处错误，全部不在本票文件**，全部位于并行 lane 的**未跟踪**文件：`tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts`(16)、`nl-011-v2-host-guards.test.ts`(2)、`project-cover-candidate-binding.test.ts`(1)。按 `grep chapter-index` 计：**0**。这三份文件 `git status` 为 `??`、mtime 早于本票，属既有红点，本票未触碰、未改、未移动 |

> **共享 tsc 的归因（按协调员 `msg_60b4ab03d57c`）**：整仓 `tsc` 的红点归到并行 NL-011 的在途驱动测试改动
> （manifest_path / delivery_root / 第三参数），**本票不追修、不反复跑整仓 tsc**；MAIN 在写入合流时安排一次整体检查。
> 本票因此只以「本切片单独类型检查（EXIT=0）」与「定点测试文件的真实退出码」作为可归因证据。

覆盖的用例（正向 + 负向）：

- 真实板投影：6 章 / 11 镜 / 5 场景 / 4549 帧；相邻章节首尾相接。
- **推导出的帧位置＝producer 自己发布的绝对位置**：5 个场景各自带的 `timing_binding.shot_start_frame`（530/1498/2276/2760/3193）与按镜长累加得到的 start 逐条相等。
- clip 事实来自**真实 producer** `preparedSourceConsumerGraph`（不是手写替身）；`shot-<id>` / `concept-<id>` 归属正确。
- 章节重排 ⇒ key 不变、ordinal 变；章节被撤 ⇒ 该段落变 `unassigned`（不并入别章）。
- **锚点随镜头移动重定位**：前一个镜头 +300 帧 ⇒ 锚点从 2286 落到 2586，`envelope_relocated=true`。
- 场景锚点解析到承载它的镜头；选段切锚得到逐镜精确子区间；选段越界被拒。
- 交错段落/交错章节 ⇒ 精确分段，见 §3。
- 包络不动而分段漂移 ⇒ `envelope_relocated=false`、`same_source_digest=false`、`segments` 给出新的两段，见 §3.2。
- 负向：错工程 ⇒ `project_mismatch`；镜头被删 ⇒ `not_found`；镜头被切成两个新 id ⇒ 旧锚点 `not_found`（**不落到其中一半**）；
  镜头/段落 id 重复 ⇒ 索引整体 `duplicate_id`；clip 图与分镜不一致 ⇒ `frame_conflict`；引用不存在的段落 / 缺脚本 / 缺分镜 ⇒ `source_missing`；
  事实版本不符 ⇒ `version_incompatible`；一个段落被两章认领 ⇒ `ambiguous_membership`；子区间装不下 ⇒ `target_out_of_range`；
  目标 `format` 不符 ⇒ `invalid_target`；该修订未声明章节 ⇒ `chapter_partition_missing`；索引被拒时任何锚点都按**拒因** stale（不降级成 not_found）。

---

## 5. 剩余接线（留给 MAIN / 后续票，本票未做）

1. **事实生产者（最小合同）**：需要一份按 `project_id + snapshot_id` 读出 `ChapterFactsInput` 的读取面。最小输入：
   `{format:'narralens.chapter-facts@1', project_id, snapshot_id, source_digest, revision, fps, script.paragraphs[].paragraph_id,
   storyboard.shots[] / storyboard.explainer_scenes[].{scene_id,shot_id,paragraph_id}, consumers[]（= preparedSourceConsumerGraph 的 clips）,
   chapters[]（= 被声明的段落 id 集合）}`。脚本与分镜可直接取 artifact store 的 `artifact_version` 行或已准备源保留树里的
   `draft-plan.json`；`consumers` 由 `preparedSourceConsumerGraph(metadata, draft)` 产；`chapters` 由研究档运行域的
   `first_chapter_paragraph_ids` 或个人/研究档的大纲小节产。
2. **工作台侧缺口（真实存在）**：新建工程的投影把每个 clip 的 `source_shot_id` 写死 `null`
   （`src/host/agent-driven/created-workbench-service.ts:60`），所以工作台今天**无法**把 clip 连回镜头；本票的
   `clip_ids`→`shot_id` 关系在 Host 侧成立，要到工作台需要 MAIN 改这一行或补一条等价的 shot↔clip 事实面。
3. **公共合同与存储（MAIN 合同批）**：反馈实体与锚点事实表（append-only）、`review.read`/`review.decide` 的落点、
   `ReviewPackage.chapter_id` / `RunGate.chapter_id` 的真实填充，都需要改 `src/contracts/**` 与冻结 schema ⇒ 归 MAIN；
   本票只把「锚点事实」与「锚点目标」的形状写在 Host 私有模块里，作为最小合同候选，未进公共合同。
   **`ResolvedAnchor.segments[]` 若要跨进程公开，需要 MAIN 在公共合同里冻结它的形状**（本票只是 Host 私有字段）。
4. **反馈存储 / 工作台创建与解决 / 快照重开 / 最终人验**：按原门槛保留在本票之外（NL-013 gate 与 NL-014 `AD-E16.6`）。
5. **未做的 app 切片**：`ChapterLocator.tsx` / `FeedbackAnchorPanel.tsx` 属 app lane，本票（Host 切片）未写。
6. **第三轮措辞修正的独立复核**：已完成，BLOCKER=0 / MAJOR=0 / MINOR=0。独立复核确认 `same_source_digest` 仅代表摘要相等，不能推断修订相同/不同；算法、断言、回执双副本哈希均一致。详细结论见 NL-014 `NL013_D05_D06_THIRD_ROUND_REVIEW.md`。
7. **`relocated` → `envelope_relocated` 改名：已由 MAIN 裁定并在本轮实施**（不再是待裁定项）。第二轮复核给出两个选项——
   显式化语义，或把字段改名；本票先按前者处理并把它记成待裁定项，**MAIN 后续基于代码搜索裁定采用后者**
   （该字段尚未公开、无生产消费者），本轮只做改名，比较算法/`segments`/`source_digest` 行为一字未动（见 §3.4）。
   改名已通过独立窄复核（BLOCKER=0 / MAJOR=0 / MINOR=0），复核者复跑 31/31 定点测试与隔离 tsc，均 EXIT=0。
8. **协调文档同步**：MAIN 已将 `MAIN_COORDINATION_NOTES.md` 同步为字段名 `envelope_relocated`，并记录独立复核仍不代表 NL-013 全项 PASS。

---

## 6. 本轮明确没做的事（NOT_RUN / 边界）

- 未启动 Host、未起浏览器、未渲染、未出图、未合成媒体、未跑全量回归、未发起任何商用/付费调用；
  只跑了上表两个定点测试文件与类型检查。
- 未跑 `pnpm check` 全门（全树 tsc 已被并行 lane 的未跟踪文件打红，见 §4）。
- 未修改任何既有生产文件、测试或合同；第四轮只改了**本票自己新增**的那两个文件（模块与它的定点测试）里的字段名；
  未 commit / push / reset / stash；未动原 79 秒与 21 分钟工件。
- **未签 NL-013 全项 PASS**：D-05/D-06 Host 切片及其第三/第四轮窄修正已有独立复核；反馈存储、工作台创建与解决、快照重开、最终人验仍未完成。
- **这不是 NL-013 全项 PASS**：本票只是 D-05/D-06 的 Host 投影/解析切片；反馈存储、工作台创建与解决、快照重开、最终人验
  都还在原门槛上（见 §5.4、§5.5）。第一轮返修已过第二轮独立复核（BLOCKER=0 MAJOR=0 MINOR=1），
  第二轮那条 MINOR 的处理已过第三轮（收窄）复核并被接受；第三轮措辞修正和第四轮字段改名也均已独立窄复核接受（见 §3.3、§3.4、§5.6、§5.7）。
- 未起子代理或辅助 worker（按任务要求本票单人完成）。
- **本票文件与本回执都未提交**：三个实现文件在本工作树里是未跟踪状态，本回执在两个检出里也都是未跟踪状态；
  任何「已提交 / 已入库 / 已外审通过」的说法都不成立。
