# COVER_QC_PREPARATION

P0-12 封面标题 · P0-13 交付质检 —— 实现合同准备（只读调查 + 第一批接线设计）

任务：task_b52ed7d626b3 / dispatch ctx_aec95f89b5e4 / terminal term_2c33f3fa063b4ebbc4a6414fa80aea6a
工作树：`/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`（分支 `agent-driven/main-a-integration`）

**本票边界**：只读生产目录；只写本文件。未修改任何源码、未启动任何服务、未跑任何测试/渲染/模型/浏览器、
未做任何 git 写入、未做真实用户操作。无 429。

---

## 0. 读法声明（"两个现行 profile"）

我按 **创建管线当前真正能出片的两个 profile** 读：`personal-short-film@1`（`4359ab2f…`）与
`personal-research-film@1`（`1ea58843…`）——依据 `src/host/agent-driven/created-task-gate.ts:75`
（`render_snapshot` 只接受这两个 template 且必须是 `delivery` 步）。
**唯一带 cover stage/gate 的 `local-short-film@1`（`b70615d5…`）也一并列出**，因为封面语汇只存在于它身上。
三个 profile 在第 2 节都有证据行。

另：`contracts/agent-driven-a.registry.json` 的 `state` 为
`REVIEW_CANDIDATE_NOT_FROZEN_NOT_RELEASED`，`deferred` 明确含
`"online download/provider (B)"` 与 `"Comfy execution (B)"`——这是第 3 节"已验 vs 改名"的合同级依据。

---

## 1. 六处定位（证据行）

### 1.1 既有 legacy cover stage

| 事实 | 位置 |
| --- | --- |
| legacy 冻结版本：`stage_ids` 含 `cover`，`execution_digest = b70615d5…` | `src/contracts/agent-driven-types.ts:62`；`contracts/agent-driven-a.registry.json` → `fixedWorkflow` |
| profile 定义：stages `definition/sample/first_chapter/chapters/cover/delivery`，gates 含 `cover` | `src/host/creative/execution-profile.ts:44,47` |
| 计划图：`cover` 在 `chapters` 之后；`delivery` 依赖 `chapters`+`cover`，review=qc | `src/host/creative/digest.ts:255-256` |
| 执行守卫：`delivery` 的前置是 `cover` | `src/host/creative/execution-guard.ts:71,98` |
| 服务内的同一套映射（stage→gate、gate→review、kind→artifact、stage→capability slug） | `src/host/creative/fixed-workflow-service.ts:97,109,120,128,143,152,156-162,174-181` |
| registry 校验器里 `cover` 作为 gate kind / package kind 的枚举 | `src/contracts/native-workbench-validators.mjs:9110,9111,13057,16135,18773` |

**关键结论：没有任何 cover 生产者。** 全仓 `'cover'` 只命中类型、映射、校验器与 `hypit` 的 CSS `fit:"cover"`
（无关）；唯一使用 cover 审核包的是测试 `tests/agent-driven/product/fixed-workflow-service.test.ts:616`。
没有 worker / assembler / 能力实现会产出 cover artifact。

### 1.2 ReviewPackage cover

| 事实 | 位置 |
| --- | --- |
| `ReviewPackage.kind` 含 `"cover"`；`ReviewPart.kind` 只有 `preview/narration/subtitles/shot_summary/rights_quality` | `src/contracts/agent-driven-types.ts:83`、`:82` |
| cover 包必须带 `preview` part（"A cover package needs a preview part"） | `src/host/creative/fixed-workflow-service.ts:1662-1667` |
| `PACKAGE_GATE.cover = "cover"`（推进 cover gate）；`audio` 满足**任何 gate 都不推进**（`null`） | `src/host/creative/fixed-workflow-service.ts:138-144` |
| `PACKAGE_REVIEW_GATE` / `PACKAGE_ARTIFACT_KIND.cover = "cover"` | `src/host/creative/fixed-workflow-service.ts:147-162` |
| 发布时 host 写 `artifact_version(kind=PACKAGE_ARTIFACT_KIND[kind], content=ReviewPackage)` | `src/host/creative/fixed-workflow-service.ts:1051-1068` |
| **research 显式拒绝 cover**：`'Cover review is outside the research profile'` | `src/host/creative/fixed-workflow-service.ts:1728` |
| **personal-short-film 只允许 `sample`/`audio`**：否则 `CAPABILITY_UNAVAILABLE 'This package is outside the personal short film profile'` | `src/host/creative/fixed-workflow-service.ts:1730-1732` |
| cover gate 的前置是 `chapter_pack` 已 accepted | `src/host/creative/fixed-workflow-service.ts:1734-1745` |
| schema：kind 枚举；`first_chapter/chapter_pack` 必须五类 part 齐全；`sample` 必须有 preview 且 `source_shot_ids≥1` | `src/contracts/native-workbench-validators.mjs:16135`（schema68） |

### 1.3 author artifact（创作产物）

| 事实 | 位置 |
| --- | --- |
| `ArtifactContent = (Script \| Storyboard)` —— **`artifact.put` 在类型上就装不下 cover 或标题** | `src/contracts/agent-driven-types.ts:24-26` |
| `ArtifactDocument = Brief \| Script \| Storyboard \| ReviewPackage`；`ArtifactKind` 含 `"cover"` | `src/host/creative/product-repository.ts:74-76`、`:186` |
| 写入门：`input_digest` 必须等于**当前** creative input closure；storyboard 的 `shot.asset_id` 必须在 brief 的 `local_asset_ids` 内 | `src/host/agent-driven/creative-project-authority.ts:34-56` |
| **合同里没有标题字段**：`title` 只出现在 `ExplainerRankedRecipe.title`（`types:138`）与交付说明的派生标题里；`Brief`/`Script`/`Storyboard`/`Artifact`/`ReviewPackage`/`DeliveryManifest` 都没有 | `src/contracts/agent-driven-types.ts:5-26,83,92,138` |

### 1.4 PublishedPackageStore 与 supplement_refs

| 事实 | 位置 |
| --- | --- |
| `DeliveryManifest.supplement_refs: Ref[]` —— **Ref 只有 id/version/sha256，没有 role** | `src/contracts/agent-driven-types.ts:92` |
| supplement 只来自**已提交快照**里 `kind==='supplement'` 的条目；逐条复制并核对 sha256，不符即 `SUPPLEMENT_CHANGED` | `src/host/render/render-snapshot.ts:568-584`（`:149` 过滤） |
| 进 manifest 时 **role 被丢弃**：`{id: packageRefId(deliveryId,'sup'+index), version:1, sha256}` | `src/host/render/render-snapshot.ts:582`、`:632` |
| 快照权威的分类是**硬编码**：只有 subtitles（及 `rights.json`）判为 supplement，role 只有 `'subtitles'`/`'rights'`；其它文件是 `asset`/`native_source` | `src/host/agent-driven/committed-snapshot-authority.ts:617-618`、`:730-734` |
| `verifyPackage` 校验 receipt 里每个文件的 size/sha256，并要求 media/ffprobe/full_decode/**每个 supplement_ref** 都能在包内找到且摘要一致 | `src/host/delivery/published-package-store.ts:471-527` |
| `resolvePackageFile(packageId, refId)` / `resolveDownloadRef(ref, projectId)` 已存在（按引用取包内文件） | `src/host/delivery/published-package-store.ts:531,543` |
| **服务面只有媒体**：`openDeliveryDownload` 只服务 `manifest.media_ref`（`video/mp4`、ETag=真实 sha256、单 range）；`openDeliveryMedia` 同理 | `src/host/delivery/download.ts:142-154`、`:251-254` |
| HTTP 路由正则只匹配 `/delivery/:job/(dl_…)`，且必须 `delivery.state==='ready'` 且 `download_ref` 相符 | `src/host/agent-driven/created-delivery-http.ts:19,33-38` |
| 必经 supplement 角色只有两个：`MANDATORY_A_SUPPLEMENT_ROLES = ["subtitles","rights"]`；请求只能追加、不能删 | `src/host/preflight/preflight.ts:84,196` |
| QC 的 `supplements` 项：逐条比对摘要/字节 + 必需角色是否齐 | `src/host/delivery/qc.ts:473-491`；输入侧 `:209-234` |

### 1.5 真实 QC producer

| 事实 | 位置 |
| --- | --- |
| `runQualityControl` 是唯一真实 QC 生产者；四项总则（容器/编码/尺寸/帧率/流、全流全帧解码、长度与不可变原生文档一致、每个 supplement 是它声称的文件且承诺的都在） | `src/host/delivery/qc.ts:30-49` |
| 机器项 id：`media_container`/`media_video_codec`/`media_audio_codec`/`media_dimensions`/`media_frame_rate`/`media_streams`/`media_frames`（容差 1）/`media_duration`（±1 帧）/`media_full_decode`（`-xerror`、全流、`-protocol_whitelist file,pipe`、单线程）/`supplements` | `src/host/delivery/qc.ts`（全文 503 行） |
| **`warn` 从不被 qc.ts 产生**（`warn` 只出现在 `:46` 与 `:436` 的注释里）；`not_applicable` 也从不被产生（合同有：`types:91`；唯一消费点是下面的交付门） | `src/host/delivery/qc.ts:46,436`；`src/contracts/agent-driven-types.ts:91` |
| 唯一 warn 生产者是 preflight 的 `output_space`（`LOW_FREE_BYTES = 2GiB`） | `src/host/preflight/preflight.ts:74,269-277` |
| 处置门：任何**未登记处置**的 warn → 追加 `{id:'qc_disposition', status:'block'}` | `src/host/render/render-snapshot.ts:272-285` |
| 实际装配：`qcItems = applyDispositionGate([...preflightItems, ...qc.items], request.qc_dispositions ?? [])` | `src/host/render/render-snapshot.ts:509-512` |
| **创建管线把 `qc_dispositions` 硬编码为 `[]`** ⇒ 今天 **warn ≡ block** | `src/host/agent-driven/created-render-processor.ts:149` |
| 最终交付门要求 `manifest.qc` 非空且**每项 `pass`/`not_applicable`** | `src/host/creative/fixed-workflow-service.ts:756` |
| **没有黑帧 / 响度 / 字幕可读性分析**：qc.ts 与 preflight.ts 都没有对应项 | 全文核对 `src/host/delivery/qc.ts`、`src/host/preflight/preflight.ts` |

### 1.6 中文说明（creator handoff）

| 事实 | 位置 |
| --- | --- |
| 三条总则：只报 manifest 里有的；**只提供路由真能服务的**；公开文本不带路径与凭据 | `src/host/delivery/creator-handoff.ts:19-38` |
| **标题是派生的、从不由调用方提供**（"A caller-supplied title is the one place a claim about attachments could enter…"） | `src/host/delivery/creator-handoff.ts:37-38`、`:256-263` |
| 每个 supplement 一律 `role:null`、`obtainable:false`、`withheld_reason: NO_SERVING_ROUTE`、`download_ref:null` | `src/host/delivery/creator-handoff.ts:375-376`、`:145-147` |
| ffprobe / full_decode 证据同样 `not_obtainable`（`QC_EVIDENCE`） | `src/host/delivery/creator-handoff.ts:379-380` |
| 附件形状与 `not_obtainable` 列表 | `src/host/delivery/creator-handoff.ts:89-91,134,236-247,400,473` |
| 工作台按钮"下载交付说明" | `src/app/observation/DeliveryCard.tsx:41` |

---

## 2. 按 profile 的证据 / 现有消费点 / 审核后交付附件是否可取

| | `personal-short-film@1`（`4359ab2f…`） | `personal-research-film@1`（`1ea58843…`） | `local-short-film@1`（`b70615d5…`，legacy） |
| --- | --- | --- | --- |
| stages | `definition, sample, delivery` | `definition, sample, first_chapter, chapters, delivery` | `definition, sample, first_chapter, chapters, **cover**, delivery` |
| gates | `definition, sample, qc, adoption` | `definition, sample, first_chapter, chapter_pack, qc, adoption` | `definition, sample, first_chapter, chapter_pack, **cover**, qc, adoption` |
| 证据行 | `execution-profile.ts:51-55`；`types:66-67` | `execution-profile.ts:60-63`；`types:66-67`；`tests/agent-driven/product/research-execution-profile.test.ts:16`（断言 gates 不含 cover） | `execution-profile.ts:44,47`；`types:62`；`digest.ts:255-256`；`execution-guard.ts:98` |
| cover 审核包 | **被拒**（只允许 `sample`/`audio`，`fixed-workflow-service.ts:1730-1732`） | **被显式拒**（`:1728`） | 允许，但**无人生产**（1.1） |
| 现有消费点 | `creation-application.ts:238` 装配服务；`created-task-gate.ts:75` 最终渲染；`created-render-processor.ts:149,169,203,220`；`personal-capabilities.ts:12-16` 的四项能力 | 同上 + `research-execution-budget.ts`、`research-inputs.ts`、`assertResearchTaskRefs`（`created-task-gate.ts:73`） | 仅服务/校验层与测试；创建管线最终渲染不接受它（`created-task-gate.ts:75`） |
| 审核后交付附件 | 包内有 `subtitles`+`rights`（摘要校验通过）；**两者都不可下载**（`download.ts:142-154` 只服务 media；说明里 `NO_SERVING_ROUTE`） | 同左 | 同左；cover 即使被生产也不会随包（supplement 只来自 closure，role 只有 subtitles/rights） |

**统一结论：审核后的交付附件今天"在包里但不可取"**——`verifyPackage` 证明字节正确，说明却只能写
`obtainable:false / NO_SERVING_ROUTE`，因为没有任何服务路由（1.4、1.6）。

---

## 3. 已验能力 vs 没有真实新增能力的改名

### 3.1 已验（真实能力，有实现与收据）

- **素材下载**：`src/host/media/personal-download.ts` + `personal-curl-download.ts`——主机白名单
  （`svs.gsfc.nasa.gov`/`images-assets.nasa.gov`/`upload.wikimedia.org` 及来源页）、仅 https、
  扩展名 `mp4|webm|png|jpg`、512 MiB 上限、真实 sha256、curl 写已独占 fd、无重定向/无凭据；
  收据 `narralens.personal-download@1` 明确 `state:'candidate_requires_probe_and_registration'`、
  `license_clearance:'NOT_GRANTED_BY_DOWNLOAD'`、`human_review:'NOT_RUN'`。
  **注意**：下载允许 png/jpg，但本地素材登记只接受 `kind:'video'|'audio'`
  （`local-asset-registry.ts:26,79,278,686`）⇒ **图片今天进不了登记**。
- **Comfy**：只有两处——`start-runtime.ts:71-82` 对 `/health/comfyui`（8090）做健康探测并登记服务
  （`provider_responding|provider_unreachable`）；`media/draqiva-narration.ts:337-342` 把健康 ComfyUI
  作为**配音**后端的前置（要求 `workflow_version`/`workflow_sha256`/`model_revision`）。
  **不存在任何 Comfy 图像/视频生成路径。**
- **渲染/质检/打包**：pinned openfilm 渲染、ffprobe+ffmpeg 全流全帧解码、不可变包 + 硬链接发布、
  整包摘要校验（`personal-capabilities.ts:12-16` 的 `IMPLEMENTATIONS`；readiness = 渲染 pin + ffmpeg/ffprobe + 源摘要未变）。
- 合同层也把这两项标为**未放行**：`registry.deferred` 含 `"online download/provider (B)"`、`"Comfy execution (B)"`。

### 3.2 改名 / 无真实新增能力（不要当能力用）

- `cover` 这个词存在于 stage、gate、review kind、artifact kind、校验器——**没有生产者**（1.1）。
- `artifact.put` 装不下 cover，也装不下标题（`ArtifactContent` 封闭，1.3）。
- **没有 title 字段**；交付说明的标题是派生的且拒绝外部提供（1.3、1.6）。
- "附件在包里" ≠ "可取"：supplement 无服务路由（1.4）。
- manifest 的 `supplement_refs` 无 role ⇒ 说明不能命名附件角色（1.4、1.6）。
- QC 的 `warn` / `not_applicable` 有合同位置但**没有生产者**（1.5）。
- 能力集合封闭四项 `clip.prepare / snapshot.render / qc.inspect / delivery.package`
  （`capability-fingerprint.ts:2`），**没有 cover/title 能力**；`allowed_actions` 也是封闭联合
  （`types:66-67`），不能新增动作。

---

## 4. P0-12 第一批接线设计（可实施、复用既有状态）

### 4.1 先说不能做的（硬约束）

| # | 约束 | 依据 |
| --- | --- | --- |
| C1 | 不改三个 `execution_digest` / `stage_ids` / `gates`，不新增 stage 或 gate | `execution-profile.ts`；`types:62,66,67`；`native-workbench-validators.mjs:9110` |
| C2 | 不新增 `allowed_actions`（封闭联合） | `types:66-67` |
| C3 | 不新增 capability id | `capability-fingerprint.ts:2` |
| C4 | **不把 cover 变成必经 supplement** | `preflight.ts:84,196`（只允许请求追加；我们不追加） |
| C5 | 不动 legacy profile、不动任何已冻结 plan digest | 1.1 |
| C6 | **creative closure 不能在 live run 下移动**（否则 run 变 stale） | `created-run-facts.ts` `#closure`（live run 的 `plan.input_digest` 必须等于当前 closure）；`created-task-gate.ts:68` |
| C7 | run 输入在 `workflow.run.prepare` 时固化进 `workflow.run.prepared` 事件；`task.prepare` 的 `input_refs` 必须是不可变内容 artifact | `created-task-gate.ts:76-86` |
| C8 | 改 `IMPLEMENTATIONS`/`common` 里列的源文件会改 capability fingerprint，**但不会让旧 run 失效**（guard 用存库 scope 重算），代价是 readiness 要求重启 | `personal-capabilities.ts:12-16,44-48`；`fixed-workflow-service.ts:401`；`execution-guard.ts:432-445` |
| C9 | 标题/封面选择**不要**塞进 `Selection`（那是镜头区间选择，语义不同） | `types:96`；`created-source-publisher.ts`/`created-run-authority.ts`/`created-source-ports.ts` 的 `selection_version` 重核 |

### 4.2 A · 标题候选（第一批可完全落在既有状态上，零合同变更）

- **承载**：intake 问题。`question.put`（registry 已有，authenticated，owner=product）创建
  `kind:'choice'` 问题，`choices=[{choice_id,label}]`，≥2 个标题候选。
- **可信工作台选择**：复用 registry 已有的 trusted_ui 路由
  `question.answer.ui`（`POST /api/agent/v1/intakes/:id/questions/:question/ui-answers`，owner=product，gate=none），
  记录 `source:'trusted_ui'`、`authority:'content_only'`。**不新增路由、不新增 authChannel、不新增 gate。**
- **可编辑**：`QuestionAnswerPut.action` 支持 `answer_text`（用户直接写自己的标题）与
  `answer_choice`（选候选）；agent 侧可用 `question.put` 带 `expected_question_version` 追加新版本候选。
- **现有消费点**：`CreativeQuestionBinding`/`CreativeAnswerBinding` 已在 closure 里
  （`types:56-58`），因此选择自动进入 `creativeInputClosure` → `artifact.put` 的 `input_digest`
  → run scope 的 `input_digest`。
- **时序**：必须在 `workflow.run.prepare` **之前**完成（C6/C7）；已有 run 不受影响、无需迁移。
- **缺口（如实）**：`Question.choices` 只有文本 `label`，没有 `Ref` ⇒ 标题可以，封面图不行；
  且今天**没有任何消费点读标题**，第一批只做到"选择被记录并进入 closure"；把标题写进成片或说明是第二批
  （涉及 `creator-handoff.ts:37` 明确拒绝外部标题的既有决定，需 MAIN 裁决）。

### 4.3 B · 封面候选（第一批最小可实施路径）

- **候选来源只能是已登记素材**，不做生成（3.1/3.2）。图片登记今天被拒
  （`local-asset-registry.ts:26,79,278,686` 只接受 video/audio）⇒ 需要一次**加性**扩 `kind`
  （media/product 约定唯一写者），否则第一批封面范围只能是"从已登记视频素材里选"，而那需要新的抽帧能力，同样是新增。
- **必须进入已提交快照才能随包交付**：supplement 只来自 closure（`render-snapshot.ts:568`），
  分类是硬编码（`committed-snapshot-authority.ts:617-618,730-734`）⇒ 需要的加性改动：
  1. 装配（clip.prepare：`native-draft-assembler.ts`/`native-draft-plan.ts`/`native-draft-io.ts`）
     把选定封面写成 staged native source 中**已声明 root 内**的文件；
  2. `committed-snapshot-authority.ts` 增加一条加性分类规则（role `'cover'`），
     **不触碰** subtitles/rights 的既有判定与 `rights_ref` 语义；
  3. `render-snapshot.ts` 的复制/摘要校验（`:568-584`）与 `buildSupplementChecks`（`:145-157`，
     已带 role）**无需改**；`qc.ts` 的 `supplements` 项已按 role 统计（`:477-491`）⇒ 机器可判定已就绪。
- **不加入** `MANDATORY_A_SUPPLEMENT_ROLES`；封面缺失走 5.3 的 `not_applicable`。
- **不做**：不生成封面、不改 pinned 上游、不改包不可变性。

### 4.4 C · 旧 run 绑定保持（逐条理由）

1. 不改 digest/stage/gate（C1）⇒ plan 与 scope 形状不变。
2. `assertScope` 用**存库 scope** 重算摘要并与 binding 比对，**不与当前 capability fingerprint 比对**
   （`execution-guard.ts:432-445`）；fingerprint 只在 run 创建时写入 scope（`fixed-workflow-service.ts:401`）
   ⇒ 改源文件不会让旧 run 失效（C8）。
3. 唯一会移动的是 closure digest ⇒ 只允许在**无 live run** 时改（C6）；选择因此必须前置到 prepare 之前。
4. `selection_version` 的既有重核（`created-source-publisher.ts`、`created-run-authority.ts`、
   `created-source-ports.ts`）一行不动；标题/封面选择不进 `Selection`（C9）。

### 4.5 D · 交付可真实下载 + 与选择摘要一致

- **新增一条加性服务路由**（delivery lane）：按 `manifest.supplement_refs` 的 ref id 服务包内文件，
  复用 `published-package-store.ts:531 resolvePackageFile` + `:471 verifyPackage`
  （整包摘要校验；已在服务的那个文件用 `except_ref_id` 跳过二次哈希——media 路径就是这么做的，
  `download.ts:151`）。必须与 `created-delivery-http.ts:19-38` 同等：owner 作用域、origin 与唯一 Host 头、
  CSRF、GET only、无 query、无 bearer in URL、错误体走同一 `Error` 合同。
- **一致性证据链（无需新合同字段）**：
  答案/素材事实里的 sha256 == `manifest.supplement_refs[i].sha256` == 实际服务字节的 sha256
  == `receipt.files` 里的 sha256（`verifyPackage` 强制）。
- **role 仍然缺失**：manifest 丢 role（`render-snapshot.ts:582`）⇒ 说明不能命名"封面"，除非 MAIN 给
  `DeliveryManifest` 加可选 role 字段（**合同变更，不在第一批**）。第一批建议：说明把 supplement 标为
  `obtainable:true` 并给出 ref id + 摘要，`role` 保持 `null`；"这是封面"的机器事实由 QC 的
  `supplements` 项承担（该项的输入带 role）。
- **不做**：不给 media 路由加参数、不把 supplement 塞进 `media_ref`、不改 `resolveDownloadRef` 语义。

---

## 5. P0-13 QC 语义三分

### 5.1 机器可判定（已有，直接复用）

- `qc.ts` 十项（容器/视频编码/音频编码/尺寸/帧率/流数/帧数容差 1/时长 ±1 帧/全流全帧解码/supplements 摘要+角色）。
- `preflight.ts` 八项：`snapshot_identity`、`inputs_local`、`inputs_rights`、`inputs_complete`、
  `render_spec`、`render_config`、`upstream_pin`、`output_space`（唯一 warn 源）。
- 封面若落地（4.3），新增的机器项建议都可在既有结构内表达：文件可被 ffprobe 识别为图像、
  宽高与 `render_spec` 比例一致、字节/摘要与 closure 一致、体量上限。**不引入需要模型的判断。**

### 5.2 必须由人看

- 对象：黑帧、字幕可读性/遮挡、响度与削波、标题与封面是否好读、封面是否与内容相符。
- **今天没有任何生产者**（1.5：qc.ts 与 preflight.ts 都没有对应项）。
- 表达方式只有两条路：
  (a) 产生 `warn` 并要求登记处置（`render-snapshot.ts:272-285`）——但
      `created-render-processor.ts:149` 把 `qc_dispositions` 硬编码为 `[]` ⇒ **今天 warn ≡ block**；
  (b) 走审核包 `review.decide`（trusted_ui）——但 personal-short-film 只允许 `sample`/`audio`、
      research 显式拒 cover（1.2）。
- **第一批建议**：在受控处置路径落地之前，**不要新增任何 warn 生产者**（否则会静默把所有交付变成 block）；
  若要引入，必须同时定义：谁登记、什么通道（必须 trusted_ui）、绑定哪个 attempt/manifest。

### 5.3 素材缺失 / 权利未定的放行语义

- **权利**：`preflight.ts:164-189` 对 closure 里 `kind` 为 `asset` **或 `supplement`** 的每一条要求
  存在 rights fact 且 `status === 'cleared'`；`commercial_use=false` 时只有
  `intended_use === 'personal_noncommercial'` 放行。⇒ 封面作为 supplement 同样受约束：
  **`unknown`/`restricted` 一律 block，不放行**。
- **下载不构成权利**：`personal-download` 收据写明 `license_clearance:'NOT_GRANTED_BY_DOWNLOAD'`、
  `state:'candidate_requires_probe_and_registration'`、`human_review:'NOT_RUN'` ⇒ 登记时必须给出真实
  license 事实，否则 preflight block。
- **缺失**：封面**不是**必经 supplement（C4）⇒ 没有封面时**不得 block，也不得伪造 pass**；
  应产生一条带 `reason` 的 `not_applicable`（`qc.ts:47` 明确要求 not_applicable 必须有理由；
  `fixed-workflow-service.ts:756` 接受 `pass`/`not_applicable`）。
  **今天没有任何代码发射 `not_applicable`**（只有消费）⇒ 需要一个新的、有理由的发射点。
- **放行门**：`manifest.qc` 非空且每项 `pass`/`not_applicable`（`fixed-workflow-service.ts:756`）；
  任何未处置 warn 被 `applyDispositionGate` 变 block（`render-snapshot.ts:272-285`）。

---

## 6. 共享文件唯一写者

| 文件 | 唯一写者 | 备注 |
| --- | --- | --- |
| `contracts/agent-driven-types.ts`、`contracts/agent-driven-a.schema.json`、`contracts/agent-workbench-ui-v1.registry.json`、`src/contracts/native-workbench-validators.{mjs,d.mts}`、`src/contracts/agent-driven-validator.ts` | **MAIN**（公共合同） | 任何字段/路由新增都要 MAIN |
| `src/host/creative/execution-profile.ts`、`digest.ts`、`execution-guard.ts` | MAIN / 产品合同持有者 | 冻结 digest，不动 |
| `src/host/creative/fixed-workflow-service.ts`、`product-repository.ts` | product lane | 一次一人 |
| `src/host/agent-driven/creative-project-authority.ts`、`created-run-facts.ts`、`created-run-authority.ts`、`created-source-publisher.ts`、`created-task-gate.ts`、`personal-capabilities.ts` | product lane | 改 `IMPLEMENTATIONS` 会改 fingerprint，需重启 |
| `src/host/agent-driven/committed-snapshot-authority.ts` | product lane | 分类规则只能一人改 |
| `src/host/agent-driven/local-asset-registry.ts` | media/product 约定 | 扩 `kind` 属加性但触发不可变触发器语义 |
| `src/host/render/native-draft-assembler.ts` / `native-draft-plan.ts` / `native-draft-io.ts` | media lane | clip.prepare 实现 |
| `src/host/render/render-snapshot.ts`、`committed-render-phases.ts` | media lane | 第一批**无需改** |
| `src/host/delivery/qc.ts`、`manifest.ts`、`download.ts`、`published-package-store.ts`、`creator-handoff.ts` | delivery/media lane | |
| `src/host/agent-driven/created-delivery-http.ts` | bridge/product（新 supplement 路由的唯一写者） | |
| `src/host/preflight/preflight.ts` | delivery/media lane | 不改 `MANDATORY_A_SUPPLEMENT_ROLES` |
| `docs/11_V1_Traceability.md`、`docs/01_PRD.md` | Codex / 文档写者 | |

---

## 7. 可并行实现的封闭范围（互不重叠）

| 批 | lane | 封闭文件集 | 依赖 |
| --- | --- | --- | --- |
| **A** 标题候选问答 | product | question/answer 相关路径 + `creativeInputClosure` 消费点；**不碰** delivery/render | 无（独立） |
| **B** 登记 + 装配封面 | media | `local-asset-registry.ts` + `native-draft-assembler/plan/io` | 无 |
| **C** 快照分类 role `cover` | product | `committed-snapshot-authority.ts`（加性规则 + 聚焦测试） | B 的产物形状 |
| **D** supplement 服务 + 说明 + `not_applicable` 发射点 | delivery | `src/host/delivery/*` + `created-delivery-http.ts` | C 的 role |

串行链：B → C → D 的实链；A 独立。**任何一批都不得跨集合修改文件。**

---

## 8. 聚焦正负例

**A（标题）**
- 正：两个标题候选 + trusted_ui 选择 → closure digest 变化且被 `artifact.put` / `workflow.run.prepare` 接受；
  用户 `answer_text` 覆盖候选；重复选择幂等。
- 负：live run 存在时再改问题/答案 → 必须 stale 拒绝（不得静默通过）；
  重复 `choice_id`、过期 `question_version`、非 trusted_ui 通道写选择 → 拒绝。

**B（登记/装配）**
- 正：登记一张图片（sha256/字节/权利事实真实）→ 装配产物含该文件且位于已声明 root 内。
- 负：未登记、摘要不符、权利 `unknown` → 拒绝或 preflight block；把封面写到 root 外 → 必须被拒。

**C（快照分类）**
- 正：封面判为 `supplement` role `cover`，subtitles/rights 的判定逐字节不变。
- 负：未知文件冒充 cover、role 覆盖 subtitles、`rights_ref` 丢失 → 拒绝。

**D（服务/说明/QC）**
- 正：按 ref id 下载到与 manifest 摘要一致的字节；说明把该附件标为可取。
- 负：跨项目、非 owner、非 GET、带 query、多个 Host 头、包被篡改（`verifyPackage` 失败）、
  把 supplement 当 media 的 `download_ref` → 全部拒绝；封面缺失时 QC 必须是**带理由**的 `not_applicable`，
  不是 `pass`。

**QC 语义**
- warn 无处置 → block（现状必须保持）；warn 有受控处置 → 不追加 `qc_disposition`；
  `not_applicable` 无理由 → 拒绝。

---

## 9. 实链门（必须真跑；本票 NOT_RUN）

1. 一条真实 `personal-short-film` run：intake 问答（≥2 标题 + ≥2 封面）→ trusted_ui 选择 →
   `workflow.run.prepare` → `assemble_draft` → `render_snapshot` → 交付包内含封面 supplement →
   经新路由真实下载并与选择摘要**逐字节一致**。
2. 一条 `personal-research-film` 负例：cover 必须仍被拒（`fixed-workflow-service.ts:1728`）。
3. legacy profile 行为不变（回归）。
4. 资源：渲染 / 全量测试需 MAIN 预约；本票未跑。

---

## 10. NOT_RUN / 未验 / 开放项

**本票实际动作**：只读生产目录 + 写本文件。未改源码、未启动服务、未跑测试/渲染/模型/浏览器、
未做真实用户操作、未做 git 写入。无 429。

**未验（只读了实现，未执行）**：图片登记是否真被拒（只读了 `kind` 校验与扩展名映射）；
装配是否可能把文件写到已声明 root 之外；supplement 路由的鉴权细节（只读了 media 路由实现）；
`not_applicable` 发射点应由谁写。

**开放问题（交 MAIN / Codex 裁决）**

- Q1 标题是否成为合同字段（Brief/Artifact/Manifest），还是继续派生（`creator-handoff.ts:37` 明确拒绝外部标题）？
- Q2 封面 role 是否进 `DeliveryManifest`（合同变更），还是保持 `role:null` + 由 QC 的 `supplements` 项承担？
- Q3 是否扩 `LocalAssetInput.kind` 接受图片（影响 media lane 与 registry 的不可变触发器）？
- Q4 "人看"项是否引入 `warn` + 受控处置路径（要改 `created-render-processor.ts:149` 的硬编码），
  还是全部走审核包？
- Q5 是否允许在 `personal-short-film` 下发布 cover 审核包（现在被 `fixed-workflow-service.ts:1730-1732` 拒）？
  若允许，personal profile 没有 cover gate，需要一个"不推进任何 gate"的包种类（`audio` 已有此语义但强制要求 narration part）。

**状态**：本文件是实现合同准备，**不构成任何阶段的 PASS，也不构成独立外审**。
