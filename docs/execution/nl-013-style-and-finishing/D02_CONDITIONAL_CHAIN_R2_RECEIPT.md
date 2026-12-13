# D-02 回执：图解重点色扩展到第二种图解 `conditional_chain_v1`

- 任务：`task_85b4651a6546`（Orca coordinator 派发；前一票 `task_c264bdbe9233` 的实现被 MAIN
  裁定为「仅局部实现证据，不能签第二类图解的精修验收」）
- 实施 lane：main-integration（本目录 Claude Code 实现者）
- 分支：`agent-driven/main-a-integration`
- 状态：本轮实现完成，定点检查全绿；**未自签独立外审、未签阶段 PASS、未提交**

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
