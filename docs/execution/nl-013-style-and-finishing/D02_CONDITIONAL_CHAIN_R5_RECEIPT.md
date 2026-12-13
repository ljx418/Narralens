# D-02 回执：图解重点色扩展到第二种图解 `conditional_chain_v1`

- 任务：`task_85b4651a6546`（Orca coordinator 派发；前一票 `task_c264bdbe9233` 的实现被 MAIN
  裁定为「仅局部实现证据，不能签第二类图解的精修验收」）
- 实施 lane：main-integration（本目录 Claude Code 实现者）
- 分支：`agent-driven/main-a-integration`
- 状态：本轮实现完成，定点检查全绿；**未自签独立外审、未签阶段 PASS、未提交**
- 第三轮（`task_e340e53a99ec`，裁定"选项 1：作者或既有 `ExplainerSourceAdapter` 提供显式可定位的因果
  标签"）见 **§7**（本文件下半部分；第三轮独立成节，上半部分仍是第二轮原样）

---

## 0. 本轮裁定与本轮做的事

MAIN 的裁定（逐条对应）：

| 裁定 | 本轮落点 |
| --- | --- |
| 仅改提问标签只能算局部实现证据 | 提问标签**不再是**可重点色的目标：`question` 层现在被 `layer_not_accent_semantic` 拒绝（§3） |
| 保留外链 SVG 禁止通用改写 | 归档场景的 `archify` `svg_group` 字节**一字未改**；未新增任何对嵌入 SVG 的改写（§2、§4） |
| 复用仓内既有因果图源与 ExplainerSceneSpec/Compiler，做一份真实因果场景候选 | 新夹具 `nl004-causal-chain-native-scene.ts` 从**归档产物自己的 Archify 字节**（用仓内 `saxes` 解析）派生一份原生作者化场景，复用既有 `ExplainerScene` 合同与 `compileExplainerScene`，**未新增 renderer、未改 schema**（§2） |
| 让一个实际参与论证的节点或关系标签成为明确、原生可编辑的作者化图元 | 候选里「装备数量」（场景提问 `多一件装备，就多一分胜算？` 所问的那个节点的标签）是独立的作者化 `text` 图元，位于语义层 `argument-label`（§2、§3） |
| 目标由显式语义层/白名单决定 | 模块级白名单 `{argument-label, argument-relation}` **且**场景自己的 reveal 计划必须 `highlight` 该层，两条都满足才算目标（§3） |
| 尺寸与不透明背景只做拒绝保护 | 几何阈值只在**已经是语义目标**的层上做拒绝，不再用于找目标（§3、§4） |
| 其他同类图元、连线、时间轴及历史封存源保持原样 | 整块 board 的路径差异**只有一条**（目标 `fill`）；连线、时间轴、其余三个场景与归档 board 的摘要逐项相等（§4） |
| 先证同场景除目标填色外不漂移 | `07-round2-candidate-table.json` 的 `accent_changed_paths` 只 1 条；编译后 HTML 在目标组之外**逐字节相同** |
| 保持 comparison_v1 原有可观察行为，包括回归文案 | 48 例对照：行为差异 **0**、措辞差异 **0**（本轮把上一轮改过的两句文案**改回**原文）（§5） |
| 只跑聚焦检查，不重渲或跑全库 | 只跑了 4 个定点测试文件 + `tsc --noEmit` + 3 个证据脚本；未重渲、未跑全库（§4） |
| 若必须抛弃 Archify 原语或加渲染器，保留本轮 scoped，报告可复用源缺口和替代 | **没有**抛弃 Archify 原语、**没有**加渲染器；生产侧的可复用源缺口与三条替代方案见 §6 |

---

## 1. 改动清单

| 路径 | 变更 | SHA256 |
| --- | --- | --- |
| `src/host/creative/workflow-route-storyboard.ts` | 修改（语义层选择规则 + 恢复 comparison 原文案） | `4ba08bd58dce985d241ba9ff7e65d3dc996739535121a19a43a60f501d02eb5e` |
| `tests/agent-driven/fixtures/nl004-causal-chain-native-scene.ts` | 新增（原生因果场景候选，由归档 Archify 字节派生） | `32f92cf2b83080a81b88ac73913abb0009c2f65425a056d73a98e12ee1c514f5` |
| `tests/agent-driven/product/workflow-route-storyboard-chain.test.ts` | 重写（27 条：候选正向 + 语义选择 + 拒绝矩阵 + 冻结路径） | `9a9f0103c425eacb49725e6739d309655b644144e3870918e84839e28720bd0e` |
| `tests/agent-driven/product/workflow-route-storyboard.test.ts` | 修改 1 条旧期望（链式场景由「受理」改为「无语义层即拒」） | `7ef228134fba6d137403340356111bf0001afb3f9c259b236cad3dd7e21b5884` |
| `docs/execution/d02-chart-accent-conditional-chain/RECEIPT.md` | 本回执 | 自引用 |
| `docs/execution/d02-chart-accent-conditional-chain/evidence/README.md` | 证据索引（本轮更新） | `3a03aa12973053fc8fb8882f61b13df13348cf610356817c8759b8137eb4eed9` |
| `evidence/01-focused-unit-tests.log` | 定点单测 46 passed | `8102d7b1c1a9cdf3dae407ba6f604560123aebf576947c531b5e808a25450ab7` |
| `evidence/02-comparison-path-equivalence.json` | 48 例对照：行为差异 0、措辞差异 0 | `91e693903525b60a82bbe052b265b4d0b0a2f29e1bb7c9de19c53ceb7d3191a7` |
| `evidence/03-real-scene-accent-table.json` | 归档 board 逐层对照（链式场景三层全被语义规则拒绝） | `a010bffad9286b99baa74f6843149549e0688608cd1a7a3bf1154699ac590568` |
| `evidence/04-sealed-route-integration-tests.log` | 真实 Host 封存路线读回 2 passed | `f8a569be78315d4c60b3d8ba2c8daf7251a0fa95cd488c14bb9b4f50236b5f03` |
| `evidence/05-typescript-check.log` | `tsc --noEmit` 空输出 | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| `evidence/06-related-route-tests.log` | 相关路线测试 22 passed | `a5c0d11324089cc9fdbcfc2f9b4d4c1206e62c86c04d8ca9fca8a7e4ad34aec3` |
| `evidence/07-round2-candidate-table.json` | **本轮新增**：候选逐层表 + 单路径差异 + 拒绝矩阵 | `8fef576bc9d645fef1e1fda52d8a33e16a0cb4f49535f71ffa1b84fa0ae192c0` |
| `evidence/compare-paths.mts` | 可重跑对照脚本 | `d836023548aa584ca1941df7fb542f5e74508e016ad0e94d1c9a07a70d80b610` |
| `evidence/scene-table.mts` | 可重跑逐层对照脚本 | `1a61ed8f33a4c301e1afb27b1e0ac9288a896eaeb8c5072f1322f1b16b9e3729` |
| `evidence/candidate-table.mts` | **本轮新增**：候选对照脚本 | `af1e547931d2f502ed265f86f34f0ca73a5a735e058db63389defb6825ee06bd` |
| `evidence/old-storyboard.ts` | 改动前模块副本（对照基线，未动） | `c08a2e634295ddb5c7dc57ca333e29e93e6b80bc5f9f9c22b5352d132b16e4d8` |

**Git 状态**：本票**未做提交**（未 `git add`、未 `commit`、未 `push`）。上表前 4 个代码/测试路径在当前分支
`agent-driven/main-a-integration` 的 HEAD 里**本来就是未跟踪状态**（`git status --porcelain` 显示 `??`，
属前序 lane 的既有工作树状态，非本票造成），`docs/execution/d02-chart-accent-conditional-chain/` 整目录同样
未跟踪。提交与合并由 MAIN/Codex 处置。

---

## 2. 真实来源、复用与缺口

### 2.1 唯一的真实因果图源

第二种图解 `conditional_chain_v1` 在本工作区**只有一份真实场景**：`scene-nl004-p04-causal`（NL-004 隔离
交付）。它把链条的节点与连线全放在一个 `archify` 的 `svg_group` 外部嵌入里：

- authored 的 `rect` 是不透明底板 `readability-panel`（178000×72000，`#102e36`）；
- authored 的 `text` 是场景提问标签 `question`（`多一件装备，就多一分胜算？`，`#f4e8d3`）；
- 节点（`node-production` / `node-mission` / `node-support`）与连线（`edge-ask-task` /
  `edge-ask-support`）在嵌入里，编译后是嵌入 SVG 自己的 `<path>`。

归档来源：`var/v1-personal/host-deliveries/quarantine/cancelled-1/project/draft-plan.json`
（sha256 `ab6069fc4f1118e5043634923a95d1fa4f7e557cf13d9fc60e742f451b965fed`，quarantine 中的
cancelled 交付，未发布），已固化为夹具 `tests/agent-driven/fixtures/nl004-causal-storyboard-fragment.json`
（storyboard 规范摘要 `88269545c00739547f519d04ec2cac4139fa1857bc36d1a707ec2079c0872d8c`）。

### 2.2 本轮怎么复用它

新夹具 `nl004-causal-chain-native-scene.ts` **不新画一张图**，而是把归档场景自己的那段 Archify SVG
字节读回来解析（仓内 `saxes`，即 `explainer-source-adapter` 用的同一个解析器），再按嵌入 SVG 的真实
放置语义（`viewBox` + frame，无 `preserveAspectRatio` ⇒ `xMidYMid meet` ⇒ 均匀缩放
`min(w/vw, h/vh)` 并居中）换算成合同的 centipixel 坐标，产出：

| 层 | 内容 | 来源 |
| --- | --- | --- |
| `scene-backdrop` | `rect` 底板 | 归档场景的 `readability-panel`（原字节） |
| `chain-question` | `text` 场景提问 | 归档场景的 `question`（原字节） |
| `node-production` | `rect` 节点牌 + `text` 次级行 | 嵌入 SVG 的 `node-production` 组 |
| `argument-label` | `text` **装备数量** | 嵌入 SVG 的 `node-production` 组里的标签 |
| `node-mission` / `node-support` | `rect` + `text` + `text` | 嵌入 SVG 的对应组 |
| `relation-ask-task` / `relation-ask-support` | `polyline` 连线 + `rect` 标签牌 + `text` 标签 | 嵌入 SVG 的 `edge-*` 组 |

- 候选场景里**没有任何 `svg_group`**（`07-round2-candidate-table.json` 的 `layers` 逐层可查），
  编译产物里除画布自身外**没有第二个 `<svg>`**；连接线是场景自己的 `<polyline>`。
- 候选场景仍走既有 `compileExplainerScene`，仍通过既有 `validateAgentDefinition("ExplainerScene"/"Storyboard")`。
- 时间轴是真实场景的原时间轴，逐帧核对如下（源 8 步 → 候选 9 步）：
  - 源里只针对嵌入自身的那步 `show art 0-1` 在候选里**没有对应物**（候选没有嵌入）；
  - 其余每一步（`show`/`draw` + 帧区间）都保留，只是重新指向承载该 authored 元素的层；源里
    `show node-production 107-132` 一步在候选里指向两层（节点牌层 + 论证标签层）；
  - 候选**多一步**声明：哪个层承载论证（`highlight argument-label 132→232`，紧接在论证标签的出现之后）。
- **一处保真损失，明写不藏**：合同的 `fill` 是闭合的不透明 hex，源里节点牌的
  `rgba(6, 78, 59, 0.4)` 只能作者化为 `#064e3b`（丢掉 alpha）。这是合同决定的，不是本轮的选择。

### 2.3 可复用源缺口（请 MAIN 裁定）

**缺口**：生产侧的链式场景仍然只产出 `archify` 的 `svg_group` 嵌入，**没有任何生产链式场景拥有作者化的
节点/关系标签**。因此本轮的重点色在生产里**今天仍然没有可达目标**：归档场景的三个层全部被
`layer_not_accent_semantic` 拒绝（`03-real-scene-accent-table.json`）。本轮交付的是一条**候选链**加上
一条**语义选择规则**，不是生产链式场景的改造。

三条替代（按改动量从小到大）：

1. **上游/适配层出标签清单**：让 Archify 侧（或 `explainer-source-adapter`）在嵌入之外额外声明
   `node-*`/`edge-*` 的标签语义，宿主据此把它们**再发布**为 authored 图元。改动落在适配层与合同，
   生产链式场景立刻可被重点色指向；风险是要新增一个合同字段。
2. **原生链式场景构造器**：把本轮的候选构造器提升为生产的一部分（从同一份因果图源产出 authored
   节点/连线/标签），链式场景从此不再只有嵌入。改动最大，但也不再有 alpha 丢失与嵌入不可编辑的问题。
3. **保持重点色只作用于 `comparison_v1`**：把本轮的语义规则收回，等上面两条之一落地再放开。改动最小
   （一个常量），但第二种图解就没有重点色。

---

## 3. 语义层选择规则（本轮的实现）

`src/host/creative/workflow-route-storyboard.ts`：

- 模块级白名单 `CHAIN_ACCENT_SEMANTIC_LAYERS = {"argument-label", "argument-relation"}`——**角色**的名字，
  不是几何、不是尺寸、不是图层名猜测；
- 场景必须**自己**在 reveal 计划里 `highlight` 那个层（`declaredEmphasisLayers` 读 `reveal_steps`，
  排除带 `group_id` 的组内步骤，因为嵌入里的组不是本场景的 authored 层）；
- 两条都满足才是目标；否则 `layer_not_accent_semantic` / `layer_not_declared_emphasis`；
- 尺寸与不透明底板**只在**目标已是语义层之后做拒绝（`primitive_is_opaque_backdrop`、
  `primitive_geometry_invalid`），它们从不参与选择；
- 链式场景若带 recipe primitive，仍然按 `scene_recipe_not_supported` 拒绝；
- 归档场景的 `question`（提问标签）现在被拒——这是本轮对上一轮实现的**撤回**。

---

## 4. 定点检查（实际命令、exit、结果）

| # | 命令 | exit | 结果 |
| --- | --- | --- | --- |
| 1 | `npx vitest run --config vitest.config.ts tests/agent-driven/product/workflow-route-storyboard.test.ts tests/agent-driven/product/workflow-route-storyboard-chain.test.ts` | 0 | **46 passed**（2 files：冻结路径 19 + 链式 27） |
| 2 | `npx vitest run --config vitest.config.ts tests/agent-driven/integration/workflow-route-reuse.test.ts tests/agent-driven/integration/workflow-route-active-version.test.ts` | 0 | 2 passed（真实 Host：发布路线 → prepare → 绑定校验 → 授权 → 运行 → 再发布后旧运行读回） |
| 3 | `npx vitest run --config vitest.config.ts tests/agent-driven/bridge/owned-workflow-route-mcp.test.ts tests/agent-driven/product/workflow-template-store.test.ts tests/agent-driven/product/workflow-route-panel.test.tsx` | 0 | 22 passed |
| 4 | `npx tsc --noEmit` | 0 | 无输出 |
| 5 | `npx tsx docs/execution/d02-chart-accent-conditional-chain/evidence/compare-paths.mts` | 0 | 48 例对照：**行为差异 0、措辞差异 0** |
| 6 | `npx tsx docs/execution/d02-chart-accent-conditional-chain/evidence/scene-table.mts` | 0 | 归档 board 逐层对照表 |
| 7 | `npx tsx docs/execution/d02-chart-accent-conditional-chain/evidence/candidate-table.mts` | 0 | 候选逐层表 + 单路径差异 + 拒绝矩阵 |

原始输出见 `evidence/`（1–3、4 为 vitest 日志，5–7 为可重跑脚本的 JSON 输出，脚本与基线副本
`old-storyboard.ts` 一并留在 `evidence/`，可原样重跑并比对 sha256）。

**一次并发事实（如实记录）**：`npx tsc --noEmit` 在 22:28 左右的一次运行里报了 2 个错误，两条都在本票
**未触碰**的 `src/host/creative/title-authority.ts`（另一个写者当时正在改这个文件，其 mtime 22:28:22 与
该次失败吻合）；该写者收尾后重跑即 exit 0、空输出——`evidence/05-typescript-check.log` 就是这次干净运行
（空文件，sha256 即空内容的摘要）。本票的四个代码/测试文件在**任何一次**运行里都没有类型错误。

**证据脚本的类型检查**：`tsconfig.json` 的 `include` 只含 `src/**` 与 `tests/**`，`docs/**` 下的三个证据
脚本不在其中，故 `npx tsc --noEmit` 不覆盖它们；本轮对三个脚本单独跑了同等的严格编译（同样的
compilerOptions + `--types node`），exit 0。

### 一属性改色 / 其他层与场景不漂移（候选）

`07-round2-candidate-table.json`：

```
accent_changed_paths = ["$.explainer_scenes[2].layers[3].primitives[0].fill: \"#ffffff\" -> \"#6cd9ad\""]
accent_changed_path_count = 1
other_scenes_equal = true     shots_equal = true     cues_equal = true
compiled_outside_target_equal = true
```

即：整块候选 board 只改了一个 `fill`；其余层、两条连线、时间轴、另外三个真实场景与全部 shot/cue
逐字段不动；编译后的 HTML 在目标组之外**逐字节相同**（`<g data-layer="argument-label">` 组内只有
`fill` 由 `#ffffff` 变为 `#6cd9ad`）。

### 拒绝矩阵（`07-round2-candidate-table.json` 的 `candidate_refusals` / `archived_chain_refusals`）

| 目标 | 结果 |
| --- | --- |
| 候选 `argument-label` | accepted |
| 候选 `scene-backdrop` / `chain-question` / `node-production` / `node-mission` / `node-support` / `relation-ask-task` / `relation-ask-support` | `layer_not_accent_semantic` |
| 归档场景 `question` / `readability-panel` / `art` | `layer_not_accent_semantic`（本轮撤回上一轮的提问标签受理） |
| 第三种图解 `logistics_handdrawn_v1` | `scene_recipe_not_supported` |
| 链式场景带 recipe primitive | `scene_recipe_not_supported` |
| 语义层里放不透明底板尺寸的 rect | `primitive_is_opaque_backdrop` |
| 语义层里放无几何的 rect | `primitive_geometry_invalid` |
| 语义层里放 `polyline` / `svg_group` | `primitive_kind_not_supported` |

### 本轮**没有**做 / **没有**声称

- 没有重渲、没有 21 分钟成片、没有视觉人验；
- 没有跑全库、没有跑 GPU/重型测试（只跑 4 个定点测试文件）；
- 没有改 `workflow-route-contract.ts` 的 DTO、没有改任何 schema、没有新增 renderer、没有做 M5、
  没有改 StyleProfile、没有改 `change.prepare` 公共 schema；
- 没有对归档的 Archify SVG 做任何通用改写；
- 没有提交、没有 push、没有动 `main`；
- **未自签独立外审、未签阶段 PASS**——本回执只是实现候选的证据。

---

## 5. comparison_v1 冻结路径：行为与文案都未变

`evidence/old-storyboard.ts` 是改动前的同一模块（仅 import 路径不同），对照脚本对**两个真实
board × 24 组 target/accent**（共 48 例，覆盖受理、拒绝、索引、类型、场景/层、recipe、embed、
非 plain data）逐例比较：拒绝时比较 `code` + `reason` + `details` + **`message`**，受理时比较产出
board 的规范摘要。

- **行为差异 0 例**，**措辞差异 0 例**（本轮把上一轮改过的两句拒绝文案改回原文，故由 2 变 0）；
- 受理用例的产出摘要前后完全相同（例如 NL-007 `production` 层 teal
  `811923ed601243efdf3f3150cdd1a6cad81d49e066d84b137c57a8698c48a201` 前后一致）。

冻结路径上唯一的可见改动因此为**零**。链式路径的改动是**新分支**，不改变 `comparison_v1` 的任何受理面、
拒绝顺序、原因码或文案。

---

## 6. 留给 MAIN / Codex 的项

1. **可复用源缺口**（§2.3）：生产链式场景仍只有 Archify 嵌入，重点色今天没有生产目标。三条替代
   （上游出标签清单 / 原生链式场景构造器 / 收回重点色到 `comparison_v1`）请裁定走哪条；本轮按裁定
   保持 scoped，未擅自改生产链式场景。
2. **语义层命名**：白名单目前是模块常量 `{"argument-label","argument-relation"}`。是否需要变成合同
   字段（由场景声明自己的论证层），请裁定；本轮选了模块常量，因为它不扩公共合同。
3. **alpha 损失**（§2.2）：源里的 `rgba(..., 0.4)` 在闭合 hex 合同下只能写成不透明色。若要保真，需要
   合同侧支持 alpha，那是另一票的改动范围。
4. **本轮撤回**（§0）：上一轮的「提问标签可重点色」实现已按裁定撤回；`workflow-route-storyboard.test.ts`
   相应 1 条旧期望已更新为「无语义层即拒」。
5. **独立复核**：本候选未经未参与者独立复核，未签阶段 PASS；请 Codex/MAIN 安排独立复核（候选代码、
   夹具、测试与证据脚本路径见 §1 与 `evidence/README.md`）。

---

# 第三轮（D-02 round 3）：作者化的可定位因果标签

- 任务：`task_e340e53a99ec`（dispatch `ctx_e2611698df0c`，terminal `term_3490fc6e125f00252181e635f37921ce`）
- 裁定：采用**选项 1**——因果标签由作者或既有 `ExplainerSourceAdapter` 显式提供且**可定位**；
  保留 Archify 底图与所有几何 alpha；不通用改写任意 SVG；目标是显式角色；颜色可独立改；不出现重复标签。
- 状态：实现完成，定点检查全绿；**未自签独立外审、未签阶段 PASS、未提交**

## 7.0 一句话结论

现有合同已经够用，**未新增任何公共 schema 字段**：Archify 源本来就自己声明了它的节点标签
（组上的 `data-node-label` 与文本元素上的同名标记），既有 `ExplainerSourceAdapter` 把它**定位**出来，
作者把它写成既有合同里普通的 `text` 图元放进显式语义层 `argument-label`，编译时只让源自己那一份
同名文本不重复绘制——底图原字节、所有几何、所有 alpha 一律不动，重点色只改这一个图元的 `fill`。

## 7.1 真实生产入口（定位结果）

| 环节 | 生产路径 |
| --- | --- |
| 重点色读回 | `src/host/creative/workflow-route-storyboard.ts` → `applyWorkflowChartAccent` |
| 场景校验 | `src/host/render/explainer-scene-compiler.ts` → `checkExplainerScenes`（`planNativeDraft` 在 `src/host/render/native-draft-plan.ts:198` 调的就是它） |
| 场景编译 | 同文件 → `compileExplainerScene(scene, plan.width, plan.height)`（`src/host/render/native-draft-assembler.ts` 写 `scenes/00N.html` 用的就是它） |
| 嵌入源适配 | `src/host/render/explainer-source-adapter.ts` → `adaptExplainerSource` |
| 归档真实场景 | `scene-nl004-p04-causal`（NL-004 隔离交付），来源产物 sha256 `ab6069fc…965fed` |

**可复用的既有能力（无需通用改写任意 SVG）**：

1. **既有 source reveal target**：源里的 `node-production` / `node-mission` / `node-support` 已经是
   `reveal_group_ids` 里的 reveal 目标，且这三个组在源字节里带 `data-node-label` 标记，文本元素上也有
   同一标记 ⇒ 适配器能**唯一定位**「这个组自己声明的那一个标签」。
2. **既有 authored layer**：合同的 `text` 图元 + 显式语义层 `argument-label` 已经是作者化标签的既有形状；
   重点色本来就读这一层。
3. 因此**没有**新增合同字段：角色仍是白名单层 id（`argument-label` / `argument-relation`），标签仍是
   既有 `text` 图元，"源里那份不重复画" 是**编译期渲染决定**，不改源字节、不改 `output_sha256`。

## 7.2 改动清单（第三轮）

| 路径 | 变更 | SHA256 |
| --- | --- | --- |
| `src/host/render/explainer-source-adapter.ts` | 修改（读源自声明的标签 `labels`；新增 `omitAuthoredTexts` 选项，编译时只略去源自己那一份同名文本） | `a43fbf22d3b60b43942dec71155cc0964030ccb97a734cd020bd22a430d37996` |
| `src/host/creative/explainer-semantic-roles.ts` | 新增（共享语义角色词表：`argument-label` / `argument-relation` 与场景自声明的强调层交集） | `f40ca82c210d9eae80ff46f744cb67e7f6cd1b71ab88d2bddfc861bc2d79c163` |
| `src/host/render/explainer-causal-label.ts` | 新增（`authorCausalLabelLayer` 作者化一个源声明的标签；`causalLabelWindows` 从场景自己的 reveal 计划取显示/强调窗口） | `5b0b620bb70c87d97f7da1595209c9ac70a3cdc839adbcbf2997f8495a05d33c` |
| `src/host/render/explainer-scene-compiler.ts` | 修改（链式场景的语义角色层 → 传给适配器的省略请求，贯穿校验/reveal 检查/编译三处） | `e9541662c2b4db700caf04b4c132d936e7fe3895e8c8e0286cf43defc1b42240` |
| `src/host/creative/workflow-route-storyboard.ts` | 修改（白名单改引用共享词表，**行为不变**） | `ff055592eceaa1ba66f87a55df1a7c1cfca836c049b78ee6db47900866ef9cda` |
| `tests/agent-driven/fixtures/nl004-causal-chain-authored-label-scene.ts` | 新增（候选：归档 board + 一个作者化标签层与两步 reveal，附 provenance） | `72983fd7957e6597a8b4f2b2f6165d77608c362bbdb10944d7bf19b76989e1f8` |
| `tests/agent-driven/product/explainer-authored-causal-label.test.ts` | 新增（14 条定点检查） | `2e4eda9d0cd394c69e7c195f37a83763dd1dbc412d4b6a599916a514b38c9e11` |
| `docs/execution/d02-chart-accent-conditional-chain/evidence/08-comparison-path-equivalence-round3.json` | 新增（冻结路径 48 例复跑：行为差异 0、措辞差异 0） | `91e693903525b60a82bbe052b265b4d0b0a2f29e1bb7c9de19c53ceb7d3191a7` |
| `docs/execution/d02-chart-accent-conditional-chain/evidence/09-old-samples-unchanged.json` | 新增（6 个归档场景编译前后逐字节比较：**differences 0**） | `585770d2a67b7e875c92cbb369f1213953a6456200abc1645d4a7e1b71f8bd01` |
| `docs/execution/d02-chart-accent-conditional-chain/evidence/10-authored-label-candidate.json` | 新增（候选逐项表 + 局部参数读回 + 拒绝矩阵） | `135b556f026014418dfb279a147f28343021653369e7f04eb4a89622f2f1c807` |
| `docs/execution/d02-chart-accent-conditional-chain/evidence/11-round3-focused-tests.log` | 新增（7 个定点测试文件：**172 passed**，exit 0） | `f3d5b4a574170514f920bf1a52db375d24fee249879456e9eef21aa3732d2d8c` |
| `docs/execution/d02-chart-accent-conditional-chain/evidence/12-typescript-check-round3.log` | 新增（scoped 严格类型检查，exit 0，无诊断） | `c5ffc9bc08f002b887e0d5585c08e7407930000155983356aeba8e40f6c2e342` |
| `docs/execution/d02-chart-accent-conditional-chain/evidence/13-project-typescript-check-round3.log` | 新增（全仓 `npx tsc --noEmit` 原始输出：3 个错误全在别的 lane 正在写的文件里） | `9db9844aae961f1b327dc9fcbe9a2c3db09654d5c70e2d54f2a6e20e13111f3c` |
| `docs/execution/d02-chart-accent-conditional-chain/evidence/before/explainer-source-adapter.ts` | 新增（改动前的适配器副本，**证据专用**，生产不 import） | `7d95c5165c026ac4ef2b7d5b0fc7aa5fb753dbf6a46f86386361e758b91734ea` |
| `docs/execution/d02-chart-accent-conditional-chain/evidence/before/explainer-scene-compiler.ts` | 新增（改动前的编译器副本，**证据专用**，唯一差别是第三轮那一个渲染门被置为不生效） | `615c986b8dd172b8bd1de5310b82d0296bd38818cea03862dcdde10f8caec0f0` |

Git 状态：本轮**未提交、未 push、未改 main**；`docs/execution/d02-chart-accent-conditional-chain/` 与两个新
`src/` 文件在本分支上仍未跟踪，提交与合并由 MAIN/Codex 处置。

## 7.3 候选：真正生成一次，然后走现行编译与局部参数读回

候选 = 归档真实场景 `scene-nl004-p04-causal` + 一个作者化标签层（`argument-label`，标签「装备数量」，
取自场景提问「多一件装备，就多一分胜算？」所问的那个节点）+ 两步 reveal
（显示 107–132、强调 132–232，均取自场景自己的 reveal 计划）。

**生成路径（生产能力，不是夹具构造器当生产接线）**：

- 候选场景经 `checkExplainerScenes`（`planNativeDraft` 内部那一处调用）**通过**；
- 经 `validateAgentDefinition("ExplainerScene")` / `("Storyboard")` **通过**；
- 编译用 `compileExplainerScene(scene, 1920, 1080)`（assembler 用的那一处）**跑过**；
- 局部参数读回用 `applyWorkflowChartAccent`（生产重点色读回）**跑过**。

读回结果（`10-authored-label-candidate.json`）：

```
changed_paths = ["$.explainer_scenes[2].layers[3].primitives[0].fill"]
#ffffff -> #6cd9ad      编译后 HTML 只有 1 行不同
```

即：颜色**可独立改**，只改这一个图元；底图、连线、时间轴、其余场景与全部 shot/cue 不动。

## 7.4 底图、alpha 与"不重复标签"的事实

| 事实 | 结果 |
| --- | --- |
| 候选里的嵌入 SVG 字节 | 与归档**逐字节相同**（`svg` / `output_sha256` / `source_sha256` / `reveal_group_ids` 全部相等） |
| 几何 alpha | 归档页与候选页都含 `rgba(6,78,59,0.4)`，两页 `rgba` 集合相等（`rgba(0,0,0,.48)`、`rgba(6,78,59,0.4)`） |
| 标签可见次数 | 「装备数量」归档 1 次、候选 1 次；源自己那份在候选里**不再绘制** |
| 其余标签 | 「任务条件」「保障能力」「先看造出多少」「还要问」「接着问」各 1 次，未受影响 |
| 重复文本的歧义 | 源里同一段文本出现两次时**拒绝**（`INVALID_EXPLAINER_SVG_SOURCE`）而不是猜；不请求省略时同一源照常适配 |

## 7.5 旧样本与 comparison 冻结

- **旧样本不隐式改**：`09-old-samples-unchanged.json` 用改动前的适配器与编译器（`evidence/before/`，
  证据专用）重跑 6 个归档场景（NL-004 ×4、NL-007 ×2），逐字节比较编译产物与每个嵌入源的规范化输出：
  **6 个场景全部相同，differences 0**。第三轮只加了一个渲染门，门只对"链式场景 + 场景自声明强调的语义
  角色层"生效，归档场景都不满足。
- **comparison 冻结**：`08-comparison-path-equivalence-round3.json` 复跑冻结路径对照（两个真实 board ×
  24 组 target/accent = 48 例）：**行为差异 0、措辞差异 0**。

## 7.6 定点检查（实际命令、exit、结果）

| # | 命令 | exit | 结果 |
| --- | --- | --- | --- |
| 1 | `npx vitest run --config vitest.config.ts tests/agent-driven/media/explainer-source-adapter.test.ts tests/agent-driven/product/explainer-authored-causal-label.test.ts tests/agent-driven/product/workflow-route-storyboard-chain.test.ts tests/agent-driven/media/explainer-scene.test.ts tests/agent-driven/media/explainer-object-motion.test.ts tests/agent-driven/product/workflow-route-storyboard.test.ts tests/agent-driven/media/datamagic-ranked.test.ts` | 0 | **172 passed（7 files）** |
| 2 | `npx tsc --noEmit`（scoped 严格版，file list 见 `12-typescript-check-round3.log`） | 0 | 无诊断 |
| 3 | `npx tsx docs/execution/d02-chart-accent-conditional-chain/evidence/before-after.mts` | 0 | 6 场景 **differences 0** |
| 4 | `npx tsx docs/execution/d02-chart-accent-conditional-chain/evidence/authored-label-table.mts` | 0 | 候选逐项表 + 读回 + 拒绝矩阵 |
| 5 | `npx tsx docs/execution/d02-chart-accent-conditional-chain/evidence/compare-paths.mts` | 0 | 48 例：行为差异 0、措辞差异 0 |

**并发事实（如实记录）**：本轮全仓 `npx tsc --noEmit` 报过错，全部在本票**未触碰**的别的 lane 正在写的
文件里：早一轮是 `tests/agent-driven/media/creator-handoff-attachments.test.ts`（1 个错误，mtime 23:01:45
与该次失败吻合），最后一轮是 `tests/agent-driven/media/delivery-attachment.test.ts`（3 个错误，
mtime 23:06:33 —— 该文件在这次 tsc 跑的过程中又被改过）。原始输出见
`evidence/13-project-typescript-check-round3.log`。因此本票的类型检查以 **scoped 严格编译**（`--strict
--noUncheckedIndexedAccess --exactOptionalPropertyTypes`，覆盖本轮全部源码、夹具、测试与证据脚本）出具，
exit 0、无诊断；本轮的任何一次运行里，本票文件都没有类型错误。

## 7.7 已知保真差异（明写不藏）

1. **字体**：作者化标签用页面字体；源自己绘制的那些标签仍走源里的字体栈，CJK 标签经同一回退解析。
2. **只有被标记的节点标签可定位**：底图的关系标签（如 `edge-ask-task`）在源里**没有** `data-node-label`
   标记 ⇒ 今天 `argument-relation` 角色仍**没有**生产可达目标；关系文本要可定位，需要源侧再标记一次
   （属上游/适配层改动，未在本轮擅自扩大）。
3. 省略是**编译期**的：不改源字节、不改 `output_sha256`；任何直接消费 `svg` 原字节的下游看到的仍是
   带原始文本的原图。

## 7.8 本轮**没有**做 / **没有**声称

- **NOT_RUN**：`planNativeDraft` 与 `native-draft-assembler` 本体**未跑**——它们要 NL-004 的真实媒体资产，
  该资产**不在本机**；本轮走的是这两处内部**同一批**生产函数（`checkExplainerScenes` /
  `compileExplainerScene`），并如实声明这一点，不声称整条装配链已跑过。
- 没有重渲、没有成片、没有视觉人验；没有跑全库、没有 GPU/重型测试；
- 没有改任何 schema、没有新增 renderer、没有改 `workflow-route-contract.ts` 的 DTO、没有动 M5/
  StyleProfile/`change.prepare` 公共面；
- 没有改归档 Archify 字节、没有隐式改旧样本、没有动 comparison 冻结路径；
- 没有提交、没有 push、没有改 `main`；
- **未自签独立外审、未签阶段 PASS**——本节只是实现候选的证据。

## 7.9 留给 MAIN / Codex 的项

1. **装配链的实跑**：请在有 NL-004 媒体资产的机器上跑一次 `planNativeDraft` → assembler，用本候选的
   `argument-label` 场景比对落盘的 `scenes/00N.html` 与本轮编译产物（本轮 NOT_RUN）。
2. **关系标签的可定位性**（§7.7-2）：是否让源侧为关系文本也标 `data-node-label`，从而让
   `argument-relation` 角色有生产目标——请裁定；本轮未擅自扩大源侧契约。
3. **`data-node-label` 是否入合同**：本轮把它当**源侧的既有事实**读（不是新合同字段）；若 MAIN 认为
   源侧标记应成为合同的一部分，请裁定，那需要一票最小合同改动。
4. **独立复核**：本候选未经未参与者独立复核、未签阶段 PASS；请安排独立复核（代码、夹具、测试与证据
   脚本路径见 §7.2 与 `evidence/README.md`）。

---

# 第五轮（D-02 round 5）：作者入口接到真实 Storyboard 发布

- 任务：`task_2b8df4caa4b7`（dispatch `ctx_a46e1719105d`，terminal `term_4be5f030-5cb2-4fcd-abdd-b64f004f8a8a`）
- 依据：canonical 根的独审 `docs/execution/nl-013-style-and-finishing/NL013_D02_R3_INDEPENDENT_REVIEW.md`
  的两条 P1（P1-1 缺少实际作者入口；P1-2 编译器以文本值决定省略范围）
- 状态：实现完成，定点检查全绿；**未自签独立外审、未签阶段 PASS、未提交**

## 8.0 一句话结论

**P1-1**：作者不再自己写标签——他在**场景自己的 reveal 计划**里点名要论证的那个源节点
（对该节点所属嵌入的一次组级 highlight），**Host 在真实的 Storyboard 发布路径
（`CreativeService.putArtifact`）里完成这次选择**：读出来源自己声明的标签、几何、字号与颜色，
写成既有合同里普通的 `text` 图元、放进既有显式语义角色层 `argument-label`，落盘与返回的都是完成后的
storyboard。作者不写几何、不写文案、不写颜色；驱动方只改那一个图元的 `fill`。
**P1-2**：省略不再由文本值决定——它绑定到「一个嵌入的一个显式定位的节点」，文本值不传播给任何其他嵌入；
本轮把第四轮的改动**实测复现**并补齐了独审点名的两条保真回归。

## 8.1 独审两条 P1 的落点

| P1 | 独审要求的闭合条件 | 本轮的落点 | 证据 |
| --- | --- | --- | --- |
| P1-1 缺少实际作者入口 | 「在既有作者路径接入显式选中的源节点，保留生成的 Storyboard 与选中标签，调用正常生产入口证明其可被重点色改动」 | 作者的选择 = 场景自己计划里的一次**组级 highlight**（`{action:"highlight", layer_id:"art", group_id:"node-production"}`）⇒ 生产发布路径自己完成作者化 | `tests/agent-driven/product/workflow-route-chain-accent.test.ts`（真实 `artifact.put` → 落盘/返回内容带 Host 作者化的标签 → 驱动方自制的重点色变体 → 真实 `workflow.route.prepare` 200/ready；错的 storyboard → 409 `REVIEW_STALE`） |
| P1-2 编译器以文本值决定省略范围 | 「用嵌入来源与显式节点定位共同绑定省略，核对唯一被标记的源文本。补同文跨嵌入与普通同文文本的保真回归」 | 第四轮已把省略绑定到「一个嵌入里被源标记的那一个元素 + 该场景 claim 的 `source_ids`」；本轮**实测复现** before/now 并把回归钉死 | `21-round5-reproduction.json`；`tests/agent-driven/media/explainer-authored-label-binding.test.ts`（7 条） |

### 为什么「接真实发布」而不是「再写一个夹具」

`artifact.put` 的分发链就是生产链：`application-dispatcher.ts:35` → `service.putArtifact` →
`CreativeService.putArtifact`（`src/host/creative/creative-service.ts:1054`）。**发布路径本身就是作者化
发生的地方**，所以本轮没有另造入口，而是把作者化接在发布这一处：

- 作者发布的 board 里，链式场景自己的计划带上一次组级 highlight = 一次**对源节点的显式选择**；
- `authorChainNodeLabels`（新文件 `src/host/render/explainer-chain-authoring.ts`）在发布时读出这次选择，
  读出来源自己声明的那一个标签（`adaptExplainerSource` → `labels`，按 `source_ref` + `group_id` 定位），
  写成 `argument-label` 层的普通 `text` 图元，并给场景的计划补上这个标签的显示与强调两步；
- 落盘的内容、返回的内容、摘要（`canonicalDigest`）全都是完成后的 board。

**关键约束：文本值不传播。** 作者化按 `source_ref` + `group_id` 定位，`authorChartAccentLabel` 要求
**恰好一个**嵌入承载那个 `source_ref`（否则 `CHAIN_LABEL_SOURCE_NOT_UNIQUE`），标签文本取自那一个嵌入的
被标记元素；任何其他嵌入的任何文本都不被读、不被改、不被略去。

## 8.2 改动清单（第五轮）

| 路径 | 变更 | SHA256 |
| --- | --- | --- |
| `src/host/render/explainer-chain-authoring.ts` | **新增**（把「作者在场景计划里选中的源节点」补成显式语义角色层里的作者化标签；只加不拒，未选中/选中多个/定位不到的场景原样留下） | `b1fe61c7660f6ec68b5df585397bca34bdc7b278adc93266bbd4fc4e3245ad69` |
| `src/host/render/explainer-causal-label.ts` | 修改（标签的显示步插在「显示它那个组」之后、强调步插在同帧的第一步**之前** ⇒ 作者自己的组级 highlight 仍是最后一个 highlight，编译页面因此聚焦那个节点、只暗化它的同伴，不暗化整张图） | `535006be29ac8754ee9fbb37dbc5c70462dbda5e1706fa6f0fda7487bb91e02f` |
| `src/host/creative/creative-service.ts` | 修改（`putArtifact`：storyboard 发布时经 `authorChainNodeLabels` 完成作者化，落盘与返回完成后的 board；其余内容类型不变。**该文件本轮之前已被 NL-010 标题 lane 改动，本轮只加了一处 import + 一处取值**） | `bc03ec6a5b5fdd0e15f79dfe9726d17954248fd09fcde1df8023645259f154a6` |
| `tests/agent-driven/product/explainer-chain-authoring.test.ts` | 新增（13 条：选择怎么读、标签从源读、窗口、底图字节与 alpha 不动、只画一次、其余场景不动、5 种跳过理由、幂等） | `4e4acffef0205213bcd4f1de7047a88d6c5e0ac175e10a8749a8e0b783a6f22f` |
| `tests/agent-driven/product/workflow-route-chain-accent.test.ts` | 修改（重写为**生产接线**证明：真实发布作者的原始 board ⇒ Host 完成作者化 ⇒ 真实发布驱动方的重点色变体 ⇒ 真实 `workflow.route.prepare`） | `c7c2d4136ca753ec4e9732a763f55099e5ebaedd96a1bf8c8dc184ed376d203c` |
| `docs/execution/d02-chart-accent-conditional-chain/evidence/authored-label-table-round5.mts` | 新增（经生产完成入口出的逐项表 + 局部参数读回 + 拒绝矩阵） | `f441cdb9b0a46279a5108a9dbeabac23077631b1210b425745c9b9903ecc5707` |
| `docs/execution/d02-chart-accent-conditional-chain/evidence/native-draft-round5.mts` | 新增（真实资产走**生产完成入口**后的 `planNativeDraft`） | `a288e19d0edb7c31e964871141dee48b9726fcd0fe3a04a911ec47aaaa2061be` |
| `docs/execution/d02-chart-accent-conditional-chain/evidence/reproduce-round4.mts` | 修改（输出文件名改为可传入参数，默认值不变） | `24734062a1f0710f866b599396bd011dcff9160ec27a0f887c45bb2fd567882d` |
| `docs/execution/d02-chart-accent-conditional-chain/evidence/native-draft-round4.mts` | 修改（同上，输出文件名可传入参数） | `52002e16394284c8e3b93393dab1441733113d27e7917b7151c804d01bdfbda2` |
| `docs/execution/d02-chart-accent-conditional-chain/evidence/21-round5-reproduction.json` | 新增（P1-2 复现：3 场景 before/now 对照） | `b0a7487ad7ad25f9c39b563b4bff8162d9949eee9d325d6b397fb8cb0668dab4` |
| `docs/execution/d02-chart-accent-conditional-chain/evidence/22-old-samples-unchanged-round5.json` | 新增（6 个归档场景逐字节比较：**differences 0**） | `585770d2a67b7e875c92cbb369f1213953a6456200abc1645d4a7e1b71f8bd01` |
| `docs/execution/d02-chart-accent-conditional-chain/evidence/23-comparison-path-equivalence-round5.json` | 新增（冻结路径 48 例：行为差异 0、措辞差异 0） | `91e693903525b60a82bbe052b265b4d0b0a2f29e1bb7c9de19c53ceb7d3191a7` |
| `docs/execution/d02-chart-accent-conditional-chain/evidence/24-authored-label-table-round5.json` | 新增（候选逐项表 + 局部参数读回 + 拒绝矩阵） | `f0986a3ee2b31476f067c182662a059e64f5501c2904c978694ddfa913e9bf1b` |
| `docs/execution/d02-chart-accent-conditional-chain/evidence/25-round5-focused-tests.log` | 新增（10 个定点测试文件：**195 passed**，exit 0） | `3788c443a1fbdd373ce6645d8c5b0fa01edd9e0402ece72fd544aefa718d3866` |
| `docs/execution/d02-chart-accent-conditional-chain/evidence/26-typescript-check-round5.log` | 新增（scoped 严格类型检查：part A exit 0 无诊断；part B 一条诊断在**第三轮的历史快照**里，说明在日志里） | `970dd23dcf60f28687500a3b2c828f4149339f5f67c9aa41652771603f5fee0d` |
| `docs/execution/d02-chart-accent-conditional-chain/evidence/27-native-draft-round5.json` | 新增（真实资产 + 生产完成入口 → `planNativeDraft` 通过；assembler NOT_RUN） | `50e3eb73a6b841db5f4d4be2516b1d747d51c33af17b145a193af4fece3bfb68` |
| `docs/execution/d02-chart-accent-conditional-chain/evidence/28-project-typescript-check-round5.log` | 新增（全仓 `npx tsc --noEmit` 原始输出：唯一一条诊断在本票**未触碰**的、别的 lane 正在写的文件里） | `ee36ef52dab7710d16b8da116f6fbbbdf511745e0043615338c639f72d15b963` |
| `docs/execution/d02-chart-accent-conditional-chain/evidence/29-storyboard-publishing-tests-round5.log` | 新增（8 个「发布 storyboard」测试文件：**60 passed / 1 failed**，失败在合同冻结文件，见 §8.6） | `3b1c2a3f8078bdd7cc20da15cf204a6c6c4e94613e6825a96c0f225b0d740a69` |

Git 状态：本轮**未提交、未 push、未改 main**；本轮新增的 `src/`、`tests/`、`evidence/` 文件在本分支上
仍未跟踪，提交与合并由 MAIN/Codex 处置。

## 8.3 生产接线：真实发布路径上的事实

`tests/agent-driven/product/workflow-route-chain-accent.test.ts` 走的是真实 Host，不是夹具：

| 步骤 | 真实入口 | 事实 |
| --- | --- | --- |
| 作者发布 board | `artifact.put` → `CreativeService.putArtifact` | 发布前 board 只有 3 层、没有 `argument-label` |
| Host 完成作者化 | `authorChainNodeLabels`（发布路径内） | 返回与落盘的 board 都有第 4 层 `argument-label`；其唯一图元 = `{kind:"text", x:33084, y:42845, font_size:4748, text:"装备数量", fill:"#ffffff", anchor:"middle"}`，`claim_ids:["claim"]` |
| 底图不动 | 同一个落盘内容 | 嵌入的 `svg` / `source_sha256` / `output_sha256` 与归档**逐字节相同** |
| 驱动方出版重点色变体 | 第二个 `artifact.put` | 变体只改那一个图元的 `fill`（`#6cd9ad`），驱动方**不写几何、不写文案** |
| 真实路由运行 | `workflow.route.prepare`（路由先 save 再 publish） | 绑定 = 「源 board + 变体 board + accent_target」⇒ **200 / `state:"ready"`**，`workflow.run.prepared` 事件载荷与绑定一致 |
| 错的 board | 同一个 prepare | 换成源 board 自己 ⇒ **409 `REVIEW_STALE`**（Host 重新推导后与绑定不符） |

最后一条是关键：Host 在 prepare 时**重新推导**那一份重点色 board 并与发布的字节比对，所以一条只在夹具里
成立的候选过不了这一关。本轮**没有**用 fixture/evidence helper 冒充生产接线。

## 8.4 P1-2 的复现与保真回归

`21-round5-reproduction.json`（before = 第三轮之前的编译器/适配器，now = 生产代码）：

| 场景 | before | now |
| --- | --- | --- |
| 同文跨嵌入（两个嵌入各带一个同名被标记标签） | 两个嵌入的那份**都被删**（`node-one:0`、`node-two:0`，页面只剩场景自己作者化的那一份） | 另一个嵌入的那份**活着**（`node-two:1`，被标记文本 1 处），被作者化的那个嵌入里只有被标记的那一个元素被略去 |
| 普通同文（一个嵌入里那句是普通文本，不是源声明的标签） | 普通文本**被删**（`node-one:0`） | 普通文本**活着**（`node-one:1`，被标记文本 0 处） |
| 被标记标签 + 同文普通文本并存 | 整份源**被拒**（`INVALID_EXPLAINER_SVG_SOURCE`） | 编译通过：只略去被标记的那一个元素，普通文本留着 |

回归钉在 `tests/agent-driven/media/explainer-authored-label-binding.test.ts`（7 条）：同文跨嵌入、
普通同文、被标记与普通并存三种情形各有断言，另有「源的字节与装饰不变」的断言。

## 8.5 旧样本与 comparison 冻结

- **旧样本不隐式改**：`22-old-samples-unchanged-round5.json` 用改动前的适配器与编译器（`evidence/before/`，
  证据专用）重跑 6 个归档场景（NL-004 ×4、NL-007 ×2），逐字节比较编译产物与每个嵌入源的规范化输出：
  **differences 0**。该文件与第四轮同名证据**逐字节相同**（SHA256 相同）。
- **comparison 冻结**：`23-comparison-path-equivalence-round5.json` 复跑冻结路径对照（两个真实 board ×
  24 组 target/accent = 48 例）：**行为差异 0、措辞差异 0**；与第四轮同名证据**逐字节相同**。
- **alpha 与底图**：`24-authored-label-table-round5.json` —— 归档页与产出页的 `rgba` 集合相等
  （`rgba(0,0,0,.48)`、`rgba(6,78,59,0.4)`），嵌入 `output_sha256` 相同，「装备数量」在产出页里出现
  **1 次**（源自己那一份被标记副本不再绘制），其余五个标签各 1 次。
- **重点色只改一个图元**：同一份证据里 `changed_paths = ["$.explainer_scenes[2].layers[3].primitives[0].fill"]`；
  `readability-panel` / `question` / `art` 三层仍被拒（`layer_not_accent_semantic`）。

## 8.6 定点检查（实际命令、exit、结果）

| # | 命令 | exit | 结果 |
| --- | --- | --- | --- |
| 1 | `npx vitest run --config vitest.config.ts tests/agent-driven/media/explainer-source-adapter.test.ts tests/agent-driven/media/explainer-authored-label-binding.test.ts tests/agent-driven/product/explainer-authored-causal-label.test.ts tests/agent-driven/product/explainer-chain-authoring.test.ts tests/agent-driven/product/workflow-route-storyboard-chain.test.ts tests/agent-driven/media/explainer-scene.test.ts tests/agent-driven/media/explainer-object-motion.test.ts tests/agent-driven/product/workflow-route-storyboard.test.ts tests/agent-driven/media/datamagic-ranked.test.ts tests/agent-driven/product/workflow-route-chain-accent.test.ts` | 0 | **195 passed（10 files）** |
| 2 | `npx vitest run --config vitest.config.ts tests/agent-driven/integration/contract-freeze.test.ts tests/agent-driven/integration/creative-cues.test.ts tests/agent-driven/integration/workflow-route-active-version.test.ts tests/agent-driven/integration/workflow-route-reuse.test.ts tests/agent-driven/product/fixed-workflow-service.test.ts tests/agent-driven/integration/delivery-title-binding.test.ts tests/agent-driven/integration/delivery-title-frozen.test.ts tests/agent-driven/integration/title-run-binding.test.ts` | 1 | **60 passed / 1 failed（8 files）**。唯一失败是 `contract-freeze.test.ts` 的「runtime wire schema 与当前批准候选逐字节相同」：`contracts/agent-driven-a.schema.json`（**另一个 lane 的合同改动**，最后修改 2026-12-09 00:04）比冻结副本多两个 `$defs`：`CoverBinding`（封面 lane）、`ExplainerRankedRecipe`（排名配方 lane）。**D-02 对该文件的贡献为 0**（`argument-label` / `data-node-label` 在该 schema 里出现 **0** 次），本票也**没有**碰 `src/contracts/agent-driven-types.ts`。这是公共合同的冻结裁定，属 MAIN。 |
| 3 | scoped 严格类型检查（part A，见 `26-typescript-check-round5.log`） | 0 | 无诊断 |
| 4 | scoped 严格类型检查（part B：第三轮历史快照脚本） | 2 | 一条诊断在 `evidence/before/explainer-scene-compiler.ts`（第三轮快照调用了第四轮已替换掉的 `omitAuthoredTexts` 选项）。该快照是证据专用、生产不 import；它的**运行结果**是 `differences 0`。第四轮快照 `before-round4/`（当前复现对照的那一份）干净且在 part A 内。 |
| 5 | `npx tsc --noEmit`（全仓） | 2 | 一条诊断在 `tests/agent-driven/integration/nl-011-a6-materialize-admission.test.ts`——**本票未触碰**、另一个 lane 在 2026-12-09 08:30:37 新建的未跟踪文件 |
| 6 | `npx tsx docs/execution/d02-chart-accent-conditional-chain/evidence/reproduce-round4.mts 21-round5-reproduction.json` | 0 | P1-2 复现三场景（§8.4） |
| 7 | `npx tsx docs/execution/d02-chart-accent-conditional-chain/evidence/before-after.mts` | 0 | 6 场景 **differences 0** |
| 8 | `npx tsx docs/execution/d02-chart-accent-conditional-chain/evidence/compare-paths.mts` | 0 | 48 例：行为差异 0、措辞差异 0 |
| 9 | `npx tsx docs/execution/d02-chart-accent-conditional-chain/evidence/authored-label-table-round5.mts` | 0 | 候选逐项表 + 读回 + 拒绝矩阵（§8.5） |
| 10 | `npx tsx docs/execution/d02-chart-accent-conditional-chain/evidence/native-draft-round5.mts` | 0 | 真实资产 + 生产完成入口 → `planNativeDraft` **planned**；assembler **not_run**（见 §8.7） |

**并发事实（如实记录）**：全仓 `npx tsc --noEmit` 的那一条诊断落在本票**未触碰**的、别的 lane 在本次工作窗口
内新建的未跟踪文件里（`nl-011-a6-materialize-admission.test.ts`，mtime 2026-12-09 08:30:37）。因此本票的
类型检查以 **scoped 严格编译**出具（part A exit 0、无诊断）。

## 8.7 已知保真差异与 NOT_RUN（明写不藏）

1. **字体**：作者化标签用页面字体；源自己绘制的那些标签仍走源里的字体栈，CJK 标签经同一回退解析。
2. **只有被标记的节点标签可定位**：底图的关系标签（如 `edge-ask-task`）在源里**没有** `data-node-label`
   标记 ⇒ `argument-relation` 角色仍**没有**生产可达目标；关系文本要可定位，需要源侧再标记一次
   （属上游/适配层改动，本轮未擅自扩大）。
3. **省略是编译期的**：不改源字节、不改 `output_sha256`；任何直接消费 `svg` 原字节的下游看到的仍是
   带原始文本的原图。
4. **作者化只在链式场景生效**：`conditional_chain_v1` 之外（`comparison_v1` 冻结路径）**完全不走**这条
   完成路径——`authorChainNodeLabels` 对非链式场景直接跳过，comparison 的行为与措辞**零变化**（§8.5）。
5. **标签强调窗口的边界（如实写出，不藏）**：作者化标签的强调窗口取自「那个组自己的显示步」（显示结束 → 下一个
   步结束），**不是**取自作者自己那次组级 highlight 的窗口。真实归档场景里两者都落在 132–232，因此编译页面
   的最后一个活跃 highlight 仍是**作者自己那次组级 highlight**（页面因此聚焦那个节点、只暗化同层的同伴，
   不暗化整张图；`24-authored-label-table-round5.json` 的 `last_highlight_of_the_plan` 与定点测试都钉住了这一点）。
   但若某次作者化把节点的 highlight 写在**该组显示步结束之前**且结束更早，则标签的强调窗口会拖到作者那次
   之后，页面在那段窗口里会按「层级 highlight」把整张底图压暗 0.58。真实场景与本轮候选都不落在这个情形里，
   本轮**没有**擅自改这个窗口语义（改它会移动第三轮已冻结的候选字节），留给 Codex/MAIN 裁定。
6. **完成是只加不拒的**：一个 scene 选不中节点、选中多个节点、那个节点没有声明标签、那个组不被唯一嵌入
   承载——四种情形都**原样留下**该 scene（理由分别记为 `no_node_selected` / `several_nodes_selected` /
   `CHAIN_LABEL_NOT_LOCATABLE` / `source_node_not_unique`），发布**不会**因此失败；此时重点色按它自己的
   门去拒，并给出它自己的原因。**NOT_RUN**：装配链本体（`PinnedNativeDraftAssembler.prepare`）**未跑**——
   本工作树里没有钉住的上游 `vendor/openfilm`，它**在写任何东西之前**就拒绝：`The fixed native format is
   unavailable`（`27-native-draft-round5.json`）。本轮走的是它内部**同一批**生产函数
   （`planNativeDraft` / `checkExplainerScenes` / `compileExplainerScene`），并如实声明这一点。
7. **没有渲染、没有成片、没有人验**：没有跑 Chromium、没有跑整片、没有重渲、没有视觉人验；
   没有跑全库、没有 GPU/重型测试；没有改任何 schema、没有新增 renderer、没有改
   `workflow-route-contract.ts` 的 DTO、没有动 M5 / StyleProfile / `change.prepare` 公共面；
   没有改归档 Archify 字节、没有隐式改旧样本、没有动 comparison 冻结路径；
   没有提交、没有 push、没有改 `main`；**未自签独立外审、未签阶段 PASS**。

## 8.8 留给 MAIN / Codex 的项

1. **装配链的实跑**（与第四轮同一项，仍未闭合）：请在有 NL-004 媒体资产**且有钉住上游 `vendor/openfilm`**
   的机器上跑一次 `planNativeDraft` → assembler，用本轮产出的 board（作者选中了节点、Host 完成了作者化）
   比对落盘的 `scenes/00N.html` 与本轮编译产物（本轮 NOT_RUN，理由如 §8.7-5）。
2. **重点色色值有两份**（既有事实，本轮未扩大）：Host 的 `WORKFLOW_CHART_ACCENT_FILLS`
   （`src/host/creative/workflow-route-storyboard.ts:41`）与 App 的 `src/app/m5/m5.css:236-237` 各写一份
   同样的 hex（`amber #f4c778` / `teal #6cd9ad`）。本轮的驱动方变体就是照 App 那份写的。请 MAIN 裁定
   要不要让驱动方从一个**公共路由**读色值——那是公共合同面，本轮**未擅自扩大**。
3. **`contracts/agent-driven-a.schema.json` 的冻结**（§8.6-2）：该文件已含别的 lane 的
   `CoverBinding` 与 `ExplainerRankedRecipe`，与冻结副本不再逐字节相同，`contract-freeze.test.ts` 因此红。
   属公共合同的冻结裁定，**不在本票**。
4. **标签强调窗口的语义**（§8.7-5）：标签的强调窗口现在取自「那个组自己的显示步」，不是取自作者自己那次
   组级 highlight 的窗口。真实归档场景两者重合（132–232），页面聚焦正常；作者若把 highlight 写在更早且更短
   的窗口里，页面会在标签窗口内把整张底图压暗 0.58。请裁定：标签的强调窗口是否应当**直接取作者那次选择
   的窗口**。本轮未擅自改（会移动第三轮已冻结的候选字节）。
5. **独立复核**：本候选未经未参与者独立复核、未签阶段 PASS；请安排独立复核（代码、夹具、测试与证据
   脚本路径见 §8.2 与 `evidence/README.md`）。
