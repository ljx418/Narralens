# D-02 回执：图解重点色扩展到第二种图解 `conditional_chain_v1`

- 任务：`task_c264bdbe9233`（Orca coordinator 派发，按已核验矩阵 D-02）
- 实施 lane：main-integration（本目录 Claude Code 实现者）
- 分支：`agent-driven/main-a-integration`
- 状态：实现完成，定点测试全绿；**未自签独立外审、未签阶段 PASS**

---

## 1. 做了什么

| 路径 | 变更 | SHA256 |
| --- | --- | --- |
| `src/host/creative/workflow-route-storyboard.ts` | 修改 | `4b2f1a87733f98b668b4b2884ca551121d8e5ce039bcaa1ae716b4c7a1a9238a` |
| `tests/agent-driven/product/workflow-route-storyboard.test.ts` | 修改（1 条旧期望按本次裁定更新） | `018d08b2d2475802220b26de89a935aa80bd6d1a8916fa2ea4812b32ef4f7699` |
| `tests/agent-driven/product/workflow-route-storyboard-chain.test.ts` | 新增（聚焦新测试，20 条） | `dd4ef10b2102f9f65997f76dcff1d7c100908a15d8abc4ba0b59f4ae4c9b7f49` |
| `tests/agent-driven/fixtures/nl004-causal-storyboard-fragment.json` | 新增（真实产物固化夹具） | `ac36951acab405cd8b6f76c621ad38d4b5250708735975ccaeeb4e1b21e1830d` |
| `tests/agent-driven/fixtures/nl004-causal-storyboard-fragment.ts` | 新增 | `e9111fffa315fa33b4465493b58ebd1ee7e7d3f4256a6a1c91a5bf4f8c28356d` |

**Git 状态说明**：本票**未做提交**（未 `git add`、未 `commit`、未 `push`）。上表两个「修改」文件在当前
分支 `agent-driven/main-a-integration` 的 HEAD 里**本来就是未跟踪状态**（`git ls-files` 查不到
`src/host/creative/workflow-route-storyboard.ts` 与 `tests/agent-driven/product/workflow-route-storyboard.test.ts`，
属前序 lane 的既有工作树状态，非本票造成）。因此「修改前」的字节以
`evidence/old-storyboard.ts`（改动前模块副本）为准，本票对这两个文件的改动只体现在工作树内容上；
上表 SHA256 即当前工作树字节。`tests/agent-driven/fixtures/` 与 `docs/execution/` 整目录同样未跟踪。
提交与合并由 MAIN/Codex 处置。

产出物（文档与证据，同目录）：

| 路径 | 内容 | SHA256 |
| --- | --- | --- |
| `docs/execution/d02-chart-accent-conditional-chain/RECEIPT.md` | 本回执 | 自引用，摘要随本表更新而变（更新前为 `11d334605040ae28de9d60af290a9cc9d6b953936e75c06aadb178434061e82f`） |
| `docs/execution/d02-chart-accent-conditional-chain/evidence/README.md` | 证据索引与来源命令 | `33f88c6d6b54c8177f3cc4edbe35efcedf56bce6265e1f06a02f07704ad64a7f` |
| `evidence/01-focused-unit-tests.log` | 定点单测 39 passed | `280b5aeefbed71b2157b80c16efd142f773b7623918c3925915de6c2a1faccd3` |
| `evidence/02-comparison-path-equivalence.json` | 48 例对照：行为差异 0 | `a0b74bf83926e00a52ba2741d291473782dec671e10ed711f01ac397719fc866` |
| `evidence/03-real-scene-accent-table.json` | 真实 board 逐层改色对照 | `9928a2d85fcec6ce190064d18d171c9db085aa708a9f2f1d3984f8a29162f396` |
| `evidence/04-sealed-route-integration-tests.log` | 真实 Host 封存路线读回 2 passed | `756ae43dd3f7edfaa85a1952af71ec7aa2592eca5fddeedddfa01c847288a431` |
| `evidence/05-typescript-check.log` | `tsc --noEmit` 空输出 | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| `evidence/06-related-route-tests.log` | 相关路线测试 22 passed | `2c2e0f1aa3bcfcad049e3ba14d9da98b85ef1f792f15cd58fd6491db1ecb2252` |
| `evidence/compare-paths.mts` | 可重跑对照脚本 | `d836023548aa584ca1941df7fb542f5e74508e016ad0e94d1c9a07a70d80b610` |
| `evidence/old-storyboard.ts` | 改动前模块副本（对照基线） | `c08a2e634295ddb5c7dc57ca333e29e93e6b80bc5f9f9c22b5352d132b16e4d8` |
| `evidence/scene-table.mts` | 可重跑逐层对照脚本 | `1a61ed8f33a4c301e1afb27b1e0ac9288a896eaeb8c5072f1322f1b16b9e3729` |

运行逻辑只改了一处闸门与一处新增拒绝：

1. **场景闸门分流**（`workflow-route-storyboard.ts:188-226`）：`recipe === "conditional_chain_v1"` 走新的
   `assertChainScene`；其余 recipe 仍走原 `assertComparisonScene`（因此 `comparison_v1` 的受理面、
   拒绝顺序、原因码一字未动）。两条分支共用同一段「recipe primitive 场景」拒绝（`datamagic_ranked`
   走自己的编译器分支，场景里没有任何 authored fill）。
2. **链式场景新增「不透明底板」拒绝**（`workflow-route-storyboard.ts:282-300`）：链式场景里被点名的
   `rect` 若宽高各覆盖画布 ≥ 50%（真实 `readability-panel` 为 178000×72000 / 192000×108000，即
   92.7%×66.7%），按 `primitive_is_opaque_backdrop` 拒绝——改它等于重绘整个场景底板，不是重点色。
   另加 `primitive_geometry_invalid`：链式场景里被点名的 `rect` 没有可用宽高时拒绝。

复用未改的部分（按票据要求）：tone/accent 闭合枚举（`amber`/`teal`）、目标 DTO 形状
（`scene_id` / `layer_id` / `primitive_indices`）、原场景生成约束（唯一场景、唯一层、索引整数/去重/
非空/越界、plain-data 深拷贝、输入永不被写）、只读副本语义。

**未做**（票据明确排除）：未改 `workflow-route-contract.ts` 的 DTO、未改任何 schema、未做 M5、
未做 StyleProfile、未改 `change.prepare` 公共 schema、未新增 renderer、未渲染 21 分钟成片。

---

## 2. 真实证据：只有一份第二种图解

第二种图解 `conditional_chain_v1` 在本工作区**只存在一份真实场景**。来源是真实 Host 运行写出的
`var/v1-personal/host-deliveries/quarantine/cancelled-1/project/draft-plan.json`
（sha256 `ab6069fc4f1118e5043634923a95d1fa4f7e557cf13d9fc60e742f451b965fed`，quarantine 中的
cancelled 交付，未发布）。它的 `storyboard` 规范摘要
`88269545c00739547f519d04ec2cac4139fa1857bc36d1a707ec2079c0872d8c`，已作为固化夹具提交进仓库
（`tests/agent-driven/fixtures/nl004-causal-storyboard-fragment.json`，provenance 带产物 sha256、
逐场景摘要、片段自身摘要）。

该真实脚本产出的四个场景（同一份 board）：

| 场景 | recipe | 层/内容 | 重点色的真实可达面 |
| --- | --- | --- | --- |
| `scene-nl004-p02` | `comparison_v1` | `art`: `datamagic_ranked` | 无 authored rect/text（recipe 分支，拒绝） |
| `scene-nl004-p03` | `comparison_v1` | `art`: `svg_group` | 无 authored rect/text（外部嵌入） |
| `scene-nl004-p04-causal` | `conditional_chain_v1` | `readability-panel`: `rect` 178000×72000 `#102e36`；`art`: `svg_group`（backend `archify`）；`question`: `text` `#f4e8d3` | **只有 `question` 一处** |
| `scene-nl004-p04-concept` | `logistics_handdrawn_v1` | `readability-panel`: `rect`；`art`: `svg_group` | 第三种图解，仍整体拒绝 |

链式场景的真实结构（`evidence/03-real-scene-accent-table.json` 与聚焦测试同源）：

- 链条的**节点**（`node-production` / `node-mission` / `node-support`）与**连接线**
  （`edge-ask-task` / `edge-ask-support`，编译后是嵌入 SVG 里的 `<path>`）**全部在 archify 的
  `svg_group` 外部嵌入里**，不是 authored primitive；
- authored 的 `rect` 是不透明底板 `readability-panel`；
- authored 的 `text` 是场景的提问标签 `question`（`多一件装备，就多一分胜算？`）。

### 语义判断（请 MAIN 复核这一条）

票据给了「同一参数对第二种实际场景没有清晰可辨的语义就先报告真实证据」的出口。实测后的结论是：

- **可辨**：重点色是「场景内作者化、可编辑的强调元素的颜色」。`comparison_v1` 的真实场景里它落在
  一个数据条及其读数上（NL-007 `production` 层的 `rect` + `50.5` 文本）；`conditional_chain_v1`
  的真实场景里它唯一能落的地方是 `question` 这一作者化标签。两者都是「作者写好的、明确可编辑的
  rect/text」，语义一致。
- **不可辨 / 明确做不到**：链式图解里「选中链条中某一个节点做重点」在本形态下**做不到**——节点在
  外部嵌入里，按票据要求「外部嵌入仍拒绝」，因此本票不提供这种能力。如果 MAIN 认为重点色在链式
  图解上必须指向节点而非场景标签，那么本形态下的正确结论是「该参数在第二种图解上无语义」，实现
  应收紧为「链式场景整体拒绝」（改动量：一个常量 + 一条拒绝），而不是保留现在的标签改色。
- 判断依据只来自真实字节：唯一的真实链式场景里 authored rect/text 只有底板与提问标签两处，
  没有第三个 authored 节点矩形。

「不透明底板」用几何阈值（宽高各 ≥ 画布 50%）而不是图层名识别，是本轮的一个判断项：真实底板是
92.7%×66.7%，任何节点级矩形都远小于此；若 MAIN 认可图层名白名单（`readability-panel`）更稳，改动
同样局限在一个函数内。

---

## 3. 定点测试与真实数据对照（实际命令、exit）

| # | 命令 | exit | 结果 |
| --- | --- | --- | --- |
| 1 | `npx vitest run --config vitest.config.ts tests/agent-driven/product/workflow-route-storyboard.test.ts tests/agent-driven/product/workflow-route-storyboard-chain.test.ts` | 0 | 39 passed（2 files） |
| 2 | `npx vitest run --config vitest.config.ts tests/agent-driven/integration/workflow-route-reuse.test.ts tests/agent-driven/integration/workflow-route-active-version.test.ts` | 0 | 2 passed（真实 Host：发布路线 → prepare → 绑定校验 → 授权 → 运行） |
| 3 | `npx tsc --noEmit` | 0 | 无输出 |
| 4 | `npx tsx docs/execution/d02-chart-accent-conditional-chain/evidence/compare-paths.mts` | 0 | 48 个对照用例，**行为差异 0**，措辞差异 2（见 §4） |
| 5 | `npx tsx docs/execution/d02-chart-accent-conditional-chain/evidence/scene-table.mts` | 0 | 真实 board 逐层对照表 |

（1、2、3、5 的原始输出见 `evidence/`；4、5 的脚本已连同改动前的模块副本一起提交进
`evidence/`，可原样重跑。逐文件对照见 `evidence/README.md`。）

**收尾复跑（从已提交的证据路径重跑，字节一致）**：`npx tsx evidence/compare-paths.mts` exit 0、
`npx tsx evidence/scene-table.mts` exit 0；两份输出与已提交的 `evidence/02-…json`、
`evidence/03-…json` **sha256 完全一致**（`a0b74bf8…`、`9928a2d8…`）。同轮复跑
`npx vitest run … workflow-route-storyboard.test.ts workflow-route-storyboard-chain.test.ts`
→ 39 passed / exit 0；`npx tsc --noEmit` → exit 0 无输出。

### 一属性改色 / 其他层与场景不漂移（真实 board）

`evidence/03-real-scene-accent-table.json` 里，对真实 board 的 `question` 层施加 `teal` 后的**全量路径
差异只有一条**：

```
$.explainer_scenes[2].layers[2].primitives[0].fill: "#f4e8d3" -> "#6cd9ad"
```

即：整块真实 board 只改了一个 `fill`，其余三个场景、其余所有层与 primitive 逐字段不动。编译后的
HTML 侧同样核对过：`question` 层之外**逐字节相同**（`withoutLayer` 对照），底板
`<rect x="70" y="180" width="1780" height="720" fill="#102e36"/>` 与整个嵌入 SVG 原样保留。

### 请求 target 的 scope / 类型 / 原值

- **scope**：目标只允许指向一个场景 + 该场景内一个层 + 该层内点名的 primitive。跨场景
  （`scene-nl004-p02` + `question` 层）先被场景闸门拒绝；层不存在报 `layer_not_found`；层内越界报
  `primitive_index_out_of_range`；点名嵌入里的 `svg_group` 报 `primitive_kind_not_supported`。
- **类型**：`scene_id`/`layer_id` 必须是非空字符串，`primitive_indices` 必须是非空、不重复的安全整数
  数组；多字段、非对象、空串、非整数一律 `target_invalid` / `primitive_index_invalid`。
- **原值**：被点名 primitive 的原 `fill`（`#f4e8d3`）在源 board 里保持不变（改的是副本），产出 board
  里变为 `#6cd9ad`；同场景其它原值（底板 `#102e36`）不变。

### 旧封存工作流读回

- 冻结路径的对照（§4）证明 comparison 行为未变，因此已发布路线用
  `canonicalDigest(applyWorkflowChartAccent(source, target, accent))` 反推产出 board 的那一步仍然成立。
- 真实 Host 集成用例（命令 2）跑通了完整链路：发布路线 → 绑定 source/bound storyboard →
  `verifyWorkflowRouteBinding` 重算摘要并比对 → 授权 → 运行 → 再次发布后旧运行仍按原路线/原 scope
  读回。**2 passed。**
- 新增聚焦用例还核了产出 board 仍通过冻结的合同校验器 `validateAgentDefinition("Storyboard", …)`
  （绑定读工件时走的就是这条校验）。

---

## 4. comparison_v1 冻结路径：未扩大

`evidence/old-storyboard.ts` 是改动前的同一模块（仅 import 路径不同），对照脚本对**两个真实
board × 24 组 target/accent**（共 48 例，覆盖受理、拒绝、索引、类型、场景/层、recipe、embed、
非 plain data）逐例比较：拒绝时比较 `code` + `reason` + `details`，受理时比较产出 board 的规范摘要。

- **行为差异 0 例**；受理用例的产出摘要前后完全相同（例如 NL-007 `production` 层 teal：
  `811923ed601243efdf3f3150cdd1a6cad81d49e066d84b137c57a8698c48a201` 前后一致）。
- **措辞差异 2 例**，都是拒绝路径上的提示语，原因码与 details 未变：
  1. 非 comparison/chain 的 recipe 被拒时：`"applies to comparison scenes only"` →
     `"applies to comparison and conditional chain scenes only"`；
  2. 含 recipe primitive 的场景被拒时：同句 → `"does not apply to a scene that compiles through a recipe branch"`。
  这是本轮在冻结路径上**唯一**的可见改动，且只影响拒绝文案；受理面、原因码、details 全未变。

---

## 5. 留给 MAIN / Codex 的项

1. **语义复核**（§2）：重点色在链式图解上落在场景提问标签，而不是链条节点（节点在外部嵌入里，按票据
   拒绝）。若 MAIN 认定应为「整体拒绝」，本实现需收紧为一个常量的改动。
2. **不透明底板判据**：现为几何阈值（宽高各 ≥ 画布 50%）。是否改为图层名白名单，请裁定。
3. **冻结路径的两处拒绝文案**已改（原因码未改）；如需逐字冻结旧文案，可回退这两句。
4. 旧用例 `workflow-route-storyboard.test.ts` 中「非 comparison 场景被拒」一条按本次裁定更新为
   「链式场景受理 + 第三种图解仍拒」，其余 18 条未改。
5. 本票**未**覆盖：`logistics_handdrawn_v1`（第三种图解，仍整体拒绝）、链式场景中 authored 节点矩形
   的真实样例（本工作区不存在）、以及任何真实渲染（未渲 21 分钟，未做视觉人验）。
