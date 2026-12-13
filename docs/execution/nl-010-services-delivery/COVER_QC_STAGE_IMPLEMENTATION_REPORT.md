# NL-010 阶段实施报告 —— 封面随包交付（快照分类）与交付 QC 的封面项

**状态：候选实现已冻结，等待 MAIN 裁决。本文件不是阶段 PASS，也不构成独立外审。**
作者：长期实施窗（Claude Code），实现 lane。日期：2026-12-11。
授权来源：MAIN 的四条编排指令 `msg_17f139cbd5fb`（交付/QC 缺口范围裁定）、
`msg_67348eb056f2`（只补封面 QC、单块最小改动）、`msg_368178328e19`（封面必须进入
supplement 集合的正向裁定）、`msg_f3c67e59c14e`（修 tsc 夹具类型错误后写报告并冻结写集）。

工作树：`/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`
分支：`agent-driven/main-a-integration`（脏工作树；本轮未 reset / clean / stash /
commit / push，也未暂存任何文件）。

---

## 1. 本轮做了什么（一句话）

把**已提交快照里的封面文件**从 `kind:'asset'` 改判为 `kind:'supplement'` + `role:'cover'`
（两个入口路径都改），使封面真正进入包的补充文件集合、manifest 的补充引用与下载路径；
并在交付 QC 里增加**一条带理由的 `cover` 项**：有封面且字节与清权时一致 ⇒ `pass`，
有封面但字节漂移 ⇒ `block`，无封面 ⇒ `not_applicable`（封面是可选的，缺封面不是缺陷）。

没有绕过个人 profile 的封面审核/决策闸门，也没有放宽 rights preflight。

---

## 2. 确切写集（5 个文件，SHA-256 从磁盘重算，2026-12-11 15:23）

| # | 路径 | 类别 | git 状态 | SHA-256 |
|---|------|------|-----------|---------|
| 1 | `src/host/agent-driven/committed-snapshot-authority.ts` | 生产 | M（已跟踪，本轮前已脏） | `43e8b83c30f4de25cfcc3a1261a54ab5adb131401cb2603eae7882805d98ced0` |
| 2 | `src/host/delivery/qc.ts` | 生产 | M（已跟踪，本轮前已脏） | `4bfe3e90c7adc4b686427473a99f477842e7f6e3ad4ea85fdf63163f456a5a13` |
| 3 | `tests/agent-driven/media/qc-cover-item.test.ts` | 测试 | ??（**未跟踪**，新增） | `a0420cc4c013b8d6d06a0286c7856f60256a773053498389299aec4fb9c80efc` |
| 4 | `tests/agent-driven/media/project-cover-snapshot-authority.test.ts` | 测试 | ??（**未跟踪**，本轮前已存在） | `abd0b2f4123a99bf1e67f6bc375a8e017162654c7874a1d7fd6cf4ceb79eebb5` |
| 5 | `tests/agent-driven/product/fixed-workflow-service.test.ts` | 测试 | M（已跟踪） | `7be5c59d1d18e65921d51e3b5d9d0864c3ee6ee584eef82c2171cdeb99d6a1ba` |

写集之外**没有**任何文件被本轮修改；没有新增/修改 contracts、registry、Host 授权、
NL-011～NL-014 的任何文件。**两个测试文件是未跟踪的新文件**：`git diff` 对它们恒为空，
评审必须按磁盘内容读，不能按 `git diff` 判读。

**脏工作树归属提示**：两个生产文件在本轮之前**已经**是脏的（`committed-snapshot-authority.ts`
来自本票此前的封面工作，`qc.ts` 来自 media-tool-permission 工作），因此 `git diff` 里
混有本轮之外的改动；本轮在这两个文件里的改动面就是第 3 节逐行列出的那几行。
本轮**没有**触碰任何他人 lane 的脏改动。

---

## 3. 生产改动（逐条，附当前磁盘行号）

### 3.1 `src/host/agent-driven/committed-snapshot-authority.ts`

**入口 A（保留路径，约 685–693 行）**

```ts
const isCover=lineage.cover!==null&&lineage.cover.relative_path===file.path;
const kind=isCover?'supplement':subtitles.has(file.path)?'supplement':asset||role==='font'||role===undefined?'asset':'native_source';
entries.push({relative_path:file.path,absolute_path:path,sha256:file.sha256,bytes:file.size,kind,rights_ref:asset?.asset_id??null,role:isCover?'cover':kind==='supplement'?'subtitles':null});
```

**入口 B（legacy `#read` 路径，约 810–817 行）**

```ts
const isCover=lineage!==null&&lineage.cover!==null&&lineage.cover.relative_path===file.path;
const kind=isCover?'supplement':ownDocument||subtitles.has(file.path)?'supplement':asset||role==='font'||role===undefined?'asset':'native_source';
entries.push({...,rights_ref:ownDocument?'source_document_'+binding.snapshot_id:asset?.asset_id??null,
 role:isCover?'cover':kind==='supplement'?(file.path==='rights.json'?'rights':'subtitles'):null});
```

这条规则是**加法式**的，只判定这一个文件：

- 字幕、rights 文档、媒体、字体的判定**逐字节未变**（分支顺序与表达式原样保留）；
- **任何 entry 的 `rights_ref` 语义未变**——封面的 `rights_ref` 仍指向它自己那条
  `asset_id`（即它继承自已登记资产的授权链），`ownDocument` 的 rights 仍指向
  `source_document_<snapshot_id>`；
- 封面**没有**被加进 `MANDATORY_A_SUPPLEMENT_ROLES` 之类的必到集合；
- `DeliveryManifest` 的 `supplement_refs` 结构**未改**（合同未扩，`role` 仍为 `null`，
  与 MAIN §4.5 一致）。

### 3.2 `src/host/delivery/qc.ts`（约 495–516 行，新增一条 `cover` 项）

```ts
const coverSupplement = input.supplements.find((supplement) => supplement.role === "cover");
const coverMatches = coverSupplement !== undefined
  && coverSupplement.actual_sha256 !== null
  && coverSupplement.actual_sha256 === coverSupplement.sha256
  && coverSupplement.actual_bytes === coverSupplement.bytes;
items.push({
  id: "cover",
  status: coverSupplement === undefined ? "not_applicable" : coverMatches ? "pass" : "block",
  reason: coverSupplement === undefined
    ? "this delivery carries no cover: the cover is optional, so its absence is not a defect"
    : coverMatches
      ? `the cover travels with the package as ${coverSupplement.id} (${coverSupplement.sha256})`
      : `the cover does not match the bytes it was cleared as: ${coverSupplement.id}`,
  evidence_ref: null,
});
```

- 封面**按 role 识别**，不按文件名识别：不在包里的文件，无论叫什么都不是封面；
- 缺封面是**带理由**的 `not_applicable`（不是 `pass`、不是无理由的 `not_applicable`）；
- 既有十项机器检查 id 与状态**未动**，`cover` 是**新增**的第 11 项；
- `warn` 无处置 ⇒ `block` 的既有语义未动（`applyDispositionGate` 未改）；
- rights preflight 未放宽。

### 3.3 为什么这是缺口（改动前的磁盘事实）

改前封面进快照时 `kind` 是 `'asset'`。而包与下载路径只取
`entries.filter(kind==='supplement')`（`src/host/render/render-snapshot.ts:149`
`buildSupplementChecks` 同源规则），因此封面**不在** `manifest.supplement_refs`、
**不在**随包下载的文件里——这正是 R4 剩余项「标题/封面候选及随包下载」中
「封面随包下载」那一半的实证缺口。封面本身**早已 rights-clean**（它在
`binding.fact.assets` 里，因此 `closure.rights` 本来就带它一条清权事实），
缺的只是分类。

---

## 4. 测试与退出码（原始命令与原始退出码）

完整清单见同目录 `evidence/cover-qc-stage-2026-12-11/RUNS.txt`。

| 运行 | 命令（工作树根） | 退出码 | 结果 |
|------|------------------|--------|------|
| 类型检查 | `pnpm exec tsc --noEmit` | **0** | 输出为空（0 行） |
| 聚焦绿测 | `pnpm exec vitest run --maxWorkers=1 --no-file-parallelism tests/agent-driven/media/qc-cover-item.test.ts tests/agent-driven/media/project-cover-snapshot-authority.test.ts` | **0** | 2 files / 7 tests passed |
| 个人 profile 封面拒绝用例 | `pnpm exec vitest run --maxWorkers=1 --no-file-parallelism tests/agent-driven/product/fixed-workflow-service.test.ts -t "refuses the cover in the personal profile"` | **0** | 1 passed / 35 skipped |
| 红证据 A（qc.ts 还原为改前字节） | 同聚焦绿测的第一个文件 | **1** | 4/4 failed（`cover` 项不存在） |
| 红证据 B（快照权威还原为改前字节） | 同聚焦绿测的第二个文件 | **1** | 1 failed：`expected 'asset' to be 'supplement'`（:275） |
| 既有基线（改动前，已跑未重复） | 10 个 cover 测试文件 | **0** | 103/103 passed |

红证据的还原方式：把生产文件**反向编辑回改动前的字节**，复核 SHA 复原后才重跑，
重跑后再次逐字节还原（红证据期间 MAIN 曾观测到中间态，特此说明：观测到的
「两处分类都令 isCover 时 kind='asset'」与「qc.ts 编辑工具失败一次」即本节的
临时还原态，已复原并复核 SHA）。

### 4.1 测试覆盖了哪些正负例

`tests/agent-driven/media/qc-cover-item.test.ts`（新增，4 例）：

1. 无封面 ⇒ 恰好一条 `cover` 项、`not_applicable`、理由含 “no cover” 与 “optional”、
   `blocked===false`、全部项状态 ∈ {`pass`,`not_applicable`}；
2. 封面随包 ⇒ `cover` 项 `pass`，理由含补充件 id 与 sha256；
3. 封面字节漂移 ⇒ `cover` 项 `block` **且** 既有 `supplements` 项 `block`，
   `blocked===true`；
4. 十项机器检查 id 与状态逐项未变，id 列表恰为 `[...十项, "cover"]`。

`tests/agent-driven/media/project-cover-snapshot-authority.test.ts`（真实链路，3 例）：

- 真实提交快照后读回封面：entry `kind==='supplement'`；全表只有一条 `role==='cover'`；
  其余补充件仍为 `subtitles`/`rights`；`film.html` 仍是 `native_source`；
  封面 `rights_ref` 仍是它自己的 `asset_id` 且 `facts.rights` 里有它的一条事实；
- 用真实生产函数 `buildSupplementChecks` 生成的补充件检查里存在 role `cover` 的那一条，
  其 `sha256`/`bytes`/`actual_sha256`/`actual_bytes` 与清权值逐字节一致；
- 把这批真实检查喂给真实 `runQualityControl` ⇒ `cover` 项为 `pass`；
  去掉那一条后再喂 ⇒ `cover` 项为 `not_applicable`（即「只有缺封面才是 not_applicable」）。

`tests/agent-driven/product/fixed-workflow-service.test.ts`（新增 1 例）：个人 profile
下 `recordAttempt(...,'cover')` 被 `CAPABILITY_UNAVAILABLE` 拒；`publish(kind:'cover')`
被拒。**注意**：后者的实际错误码是 `RUN_PLAN_STALE`（该包名指的个人 profile 不可能有的
attempt），断言写成 `expect.stringMatching(/RUN_PLAN_STALE|CAPABILITY_UNAVAILABLE/)`，
**没有把错误码钉死**——见第 6 节 Q5：钉死哪个码取决于 MAIN 对「个人 profile 是否允许
发布 cover 审核包」的裁决。

### 4.2 类型错误的修法（MAIN `msg_f3c67e59c14e`）

`tsc` 唯一报错在测试夹具：`facts.rights[].status` 被推断为 `string`，而
`SnapshotRightsFact.status` 是 `"cleared"|"restricted"|"unknown"`
（`src/host/render/ports.ts:62-67`）。修法**只在测试文件内**：新增
`narrowRightsFact()`，遇到本构建不认识的 status 就 `throw`，通过守卫之后才做窄化转换。
生产逻辑未动。修后 `pnpm exec tsc --noEmit` 退出码 0。

---

## 5. NOT_RUN / 未验（逐条）

| 项 | 原因 |
|----|------|
| §9 实链门 1：一条真实 `personal-short-film` run（intake 问答 → trusted_ui 选择 → `workflow.run.prepare` → `assemble_draft` → `render_snapshot` → 包内含封面 supplement → 真实路由下载且逐字节一致） | 本票无真实 Host/GPU 预约；MAIN 明确「本票 NOT_RUN」 |
| §9 实链门 2：`personal-research-film` 负例真实跑 | 同上；代码面已核（`fixed-workflow-service.ts:1840` 明确拒 cover） |
| §9 实链门 3：legacy profile 行为不变的**实跑** | 改动前基线已跑 10 个 cover 文件 103/103（EXIT=0）；改动后**未**重跑整组 cover 文件，只跑了两个聚焦文件 |
| 重型 render / GPU / provider / 真实 Host / 浏览器联验 | MAIN 明令本轮不跑；也不重复已证明的 79 秒制作与附件浏览器联验 |
| Comfy 模板与其它素材的真实增量核证 | 不在本轮写集；R4 剩余项第三项仍在 |
| 独立外审 | 未做，且**不得由本窗自签** |

**已知且与本轮无关的既有失败**（未修，非本轮引入）：
`tests/agent-driven/product/fixed-workflow-service.test.ts` 整文件运行 ⇒
`Tests 1 failed | 35 passed (36)`，失败用例「refuses a first chapter before the sample
gate is accepted」期望 `RUN_GATE_BLOCKED`、实际 `RUN_PLAN_STALE`。归因是
`src/host/creative/fixed-workflow-service.ts` 的**他人脏改动**（NL-013 D-05 review-scope
绑定，+196/-25 行），不在本票写集内，未触碰。本轮在该文件只新增了一个用例，
单跑该用例 EXIT=0。

---

## 6. 剩余缺口：Q5 —— 封面候选进不了个人 profile 的已提交快照（**未闭合，需 MAIN 裁决**）

**事实（均从磁盘读出，非推断）**：

1. `src/host/creative/fixed-workflow-service.ts:1415-1418`：封面决策接缝
   `if (packageDocument.kind === "cover") { if (guard === undefined) throw new ProductError("APPROVAL_REQUIRED", "No cover decision authority is registered"); ... }`
   —— **fail-closed**：没有注册决策权威就拒绝，且不写任何东西。
2. `grep -rn "reviewDecisionGuard" src/` ⇒ 只在 `fixed-workflow-service.ts` 内出现
   （316/332/345/1322 行），生产侧**没有任何地方注册它**；
   `src/host/agent-driven/creation-application.ts:352-359` 构造生产 `FixedWorkflowService`
   时**未传** `reviewDecisionGuard`。
3. `src/host/creative/fixed-workflow-service.ts:1838-1839`：
   `personal-short-film` 只接受 `sample`/`audio` 包（否则 `CAPABILITY_UNAVAILABLE`）；
   `:1840`：`personal-research-film` 明确拒 cover（`CAPABILITY_UNAVAILABLE`）。
4. `src/host/creative/execution-profile.ts:44,52`：cover stage 只在 legacy
   `local-short-film` 的 stage 列表里；`personal-short-film` 的 stages 是
   `definition/sample/delivery`，**没有 cover stage**。
5. `src/host/agent-driven/creation-application.ts:930-939`：`#frozenCoverBinding` 依赖
   `freezeAdoptedProjectCover(...)`（:935），没有已受理的封面决策时返回 `null`（:938）
   ⇒ 不产生 `cover_binding`（:939）。
6. 既有测试 `tests/agent-driven/media/project-cover-decision-guard.test.ts`
   「writes no cover decision when no guard is registered, and writes nothing」
   在基线中即通过（该文件 12 tests，EXIT=0）——即 **APPROVAL_REQUIRED 是当前真实行为**。

**结论（按 MAIN 的口径如实陈述）**：本轮实现并证明的是「**已经进入已提交快照的封面**
会被正确分类、会随包走、会在 QC 里被判定」。**没有**证明、也不能声称的是
「个人 profile 里一个封面候选能被采用并进入已提交快照」：该路径在生产上被
`APPROVAL_REQUIRED` 挡住。因此 **NL-010 封面能力与阶段收口不能报 PASS**。

**MAIN 需要裁决的最小选项（三选一，本窗未替你选）**：

- **选项 A（最小、与现状一致）**：承认「个人 profile 无封面」为产品事实，
  把封面能力限定在 legacy/登记来源链；本轮实现按此收口，R4 剩余项中
  「封面随包下载」按「已提交快照的封面随包下载」结项，个人 profile 的封面采用
  另开票。
- **选项 B（放开闸门）**：授权注册一个封面决策权威（Host 侧 review-decision guard），
  并允许 `personal-short-film` 发布 cover 审核包——按合同 §10 Q5，这需要一个
  「不推进任何 gate」的包种类（`audio` 已有此语义但强制要求 narration part）。
  这会改 `fixed-workflow-service.ts`（他人 lane 正在动的文件）与合同，超出本轮写集。
- **选项 C（只读绑定）**：保持不放开，但在 `personal-short-film` 下允许「只读封面
  候选入包展示、不做采用决策」。需要新的包种类语义，同样超写集。

**另外两处未闭合的合同矛盾（本轮不猜，按 MAIN 要求标为未闭合）**：

- **合同 §4.5 与实现的形状**：合同要求 manifest 的 role 保持 `null`，而 QC 的封面项
  **按 `role==='cover'` 识别补充件**。本轮没有扩 manifest 合同（无 `supplement_refs`
  结构变更），因此 QC 的识别依据来自**快照 entry 的 role**（`buildSupplementChecks`
  读的是 `entry.role`），而不是 manifest 的 role —— 二者不冲突，但 QC 依据的是
  「快照给它的角色」，这一点需 MAIN 确认是否即 §4.5 的意图。
- **错误码未钉死**：第 4.1 节所述 `publish(kind:'cover')` 的错误码随 MAIN 对 Q5 的
  裁决而变，测试因此未写死码值。

---

## 7. R4 剩余项对照

| R4 剩余项 | 本轮进展 |
|-----------|---------|
| 标题/封面候选及随包下载 | **标题绑定**：不在本轮写集（此前 `TITLE_DELIVERY_BINDING_REPORT.md` 等票已完成，本轮未复核、未改动）。**封面随包下载**：已实现并有红/绿证据；但「封面候选的采用」受 Q5 阻塞（见第 6 节）⇒ **本项不能结项** |
| 完整质检规则及机器与人工处置边界 | 本轮补上封面这一条机器项（pass/block/not_applicable 带理由），并核过 `warn` 无处置⇒`block` 语义未变；**「人看」项与受控处置路径（合同 Q4）未实现**，仍开放 |
| 按交付范围逐项核证其他素材与Comfy模板的真实增量 | 本轮**未做**，NOT_RUN |

⇒ **NL-010 阶段不能报 PASS**（`R4_SLICE_ACCEPTANCE.json` 的 `stage_closed` 仍为 false，
`human_acceptance` 仍为 false，本轮未改该文件）。

---

## 8. 阶段出门判断

- **不**声明 NL-010 PASS，**不**声明阶段收口，**不**自签独立外审；
- 写集已冻结为第 2 节 5 个文件，SHA 已从磁盘重算；
- 剩余需 MAIN 裁决的最小问题集中在第 6 节（Q5 三个选项 + 两处合同措辞）；
- 本窗在此**暂停写入**，等 MAIN 的显式指令再继续下一阶段。

---

## 9. 证据清单

`evidence/cover-qc-stage-2026-12-11/`（本目录，逐文件 SHA-256 见 `SHA256SUMS`）：

- `RUNS.txt` —— 全部实跑命令与退出码（含红证据的还原方式）
- `green-focused-pair.log` —— 聚焦绿测 2 文件 7 用例
- `green-personal-profile-cover-case.log` —— 个人 profile 封面拒绝用例
- `red-qc-without-cover-item.log` —— 红证据 A：qc.ts 改前字节下 4/4 失败
- `red-snapshot-authority-before-classification.log` —— 红证据 B：`expected 'asset' to be 'supplement'`
