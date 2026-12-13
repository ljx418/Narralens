# NL-011 · 资格来源闭包与执行模板 · worker 回执 R1

日期：2026-12-14（Asia/Shanghai）
任务：Orca Task `task_a68af19f45d2`（Dispatch `ctx_63b7bda526db`）· ClaudeCode
依据票：`docs/process/V2_NL011_READINESS_CLOSURE_RELEASE_R1.md`
输入：`docs/process/V2_NL011_READINESS_SOURCE_LOCK_CANDIDATE_R1.json`（SHA `ebd037310cb210a69d7c0a62498dcd9aab9ce3b8b329aee9c1218158d8a9fddc`）、`docs/process/V2_NL011_READINESS_REFRESH_WORKER_RECEIPT_R1.md`、R7 readiness 与 source-lock 模板、R9 冻结候选与其独立复核
实施根：`C:\workSpace\videoWorkLine\Narralens-agents\main-integration`（HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`）
文档根：`C:\workSpace\videoWorkLine\Narralens`

**状态：候选与离线验证已交付，不是验收结论。** 本件不签任何阶段 PASS、不自签独立外审、不代签人验；**H5 与 Route B 未运行**；本票**不是**运行窗口的授权。

---

## 0. 摘要

- **新增五份文件，全部在 `docs/process/V2_NL011_READINESS_CLOSURE_R1/`**：闭包清单候选、执行来源模板候选、只读验证器、验证器的离线场景测试、本回执。**产品源码、R7/R8/R9 历史材料、既有执行入口、用户工作树布局、既有阶段状态一律只读**（实施根零写入）。
- **闭包不是「57 + 6」**：清单 **82 行 / 48 条已核实的消费边**。新增的 25 行不是拍脑袋加的——每一条都挂在**一条在真实源码里核实过的消费边**上；没有边的文件**不加**。
- **执行模板不再写死行数**：模板**不含任何行、不含行数、不含摘要**，只绑定清单的**路径 + 文件 SHA + 行集/边集内容摘要**；行集由清单决定 ⇒ R9 独审 **BLOCKER-01**（锁了 33 行、执行仍按 28 行断言）在这条路径上被**结构性消除**，而不是再打一次补丁。
- **验证器 fail closed**（按 MAIN 中间核对逐条加严）：缺字段、空证据、未锁端点、规范化后重复、越界、符号链接越界——一律**拒绝**，不跳过、不当成通过。离线场景 **15/15** 符合预期；对**真实集成树**实跑 `rows=82 locked=82 edges=48` → `OK source lock verified`，**exit 0**。
- **`materialize-service.ts` 的补核结果与我上一份回执相反**：它**已被独立复核冻结**（R4 工具出处集成独审，PASS，有界）。上一份刷新回执记「只有文档出处、无独审冻结」**过严**，此处更正。
- **MAIN 的裁决已登记**：H5 的验证对象是**当轮实际工具与产物**；可使用**同一 materialization 行**的 version、绝对路径、二进制 SHA 与对应代理摘要；**公共 DTO 不是本次门槛**。⇒ 上一份刷新回执里的 **OPEN-07（tool.version 公开投影）按此裁决不再是门槛**，但**原生身份仍须单独实证**。

---

## 1. 交付物（路径与 SHA-256）

| 文件 | SHA-256 | 字节 | 性质 |
|---|---|---|---|
| `docs/process/V2_NL011_READINESS_CLOSURE_R1/CLOSURE_MANIFEST_CANDIDATE_R1.json` | `26ae65b5d3d1f94fb0b6d297d058e0460cfb0d7d09a17c31669a08ec4ac2cd4f` | 58 739 | 候选（闭包清单） |
| `docs/process/V2_NL011_READINESS_CLOSURE_R1/EXECUTION_SOURCE_TEMPLATE_CANDIDATE_R1.json` | `281d58eb1f3d9d224ccdba04929adf16ba63cb2a9ec279863e60e2a2a6a43de1` | 4 068 | 候选（执行来源模板） |
| `docs/process/V2_NL011_READINESS_CLOSURE_R1/verify_source_lock.mjs` | `debb8cd91c3fce23f66e62d013d9cb267299333ad9e54a65ff503bd0faa85fa3` | 14 002 | 可复核的小工具（只读验证器） |
| `docs/process/V2_NL011_READINESS_CLOSURE_R1/verify_source_lock.test.mjs` | `0bd6b6959715bfc9b36ee2e17606ef44be4c61c6c112205c8bced09fc5cb7bf5` | 11 094 | 可复核的小工具（离线场景测试） |
| `docs/process/V2_NL011_READINESS_CLOSURE_R1/V2_NL011_READINESS_CLOSURE_RECEIPT_R1.md`（本件） | 见交付消息（不能内含自身哈希） | — | 回执 |

**未写入任何其它位置**：实施根**零写入**（`git status --porcelain` 仍 **477** 条，HEAD 未动）；`docs/execution/`（R7/R8/R9 与历史证据）**零写入**；未改任何源码、配置、测试、pin、清单或阶段状态文件。

---

## 2. 闭包清单候选（82 行 / 48 边）

### 2.1 闭包边界规则（写在清单里，可被复核）

> 闭包包含三类文件：**(a)** 接受程序会比对的字节（R7/R9 来源行）；**(b)** 已由独立复核冻结的候选（四条 NL-011 v2 独审线 + R4 工具出处集成独审）；**(c)** 一条**已核实**的消费边的端点。边以「**消费者字节里真的出现该引用**」为准，不是自称。

### 2.2 出处分类（每行一个）

| 分类 | 行数 | 含义 |
|---|---|---|
| `reviewed-independent` | **22** | 已由独立复核冻结（该复核的结论只覆盖它自己的范围） |
| `observed-lock-row` | **29** | R7/R9 的只读观察行；本清单把它锁定，但**尚无针对当前字节的独审** |
| `observed-documentary-only` | **6** | 只有 MAIN 文档出处，无独审 |
| `locked-by-this-candidate-pending-review` | **25** | 本闭包新增：被已核实的消费边指向，**尚待独审冻结** |

**25 行新增**全部来自五组被点名的真实消费者：**原生预览入口**（`created-preview-worker.ts`、`creation-application.ts`）、**pin 消费者**（`upstream-pin.ts`、`render-profile.ts`、`m5/openfilm-studio-child.mjs`、渲染 worker 的 pin 读取）、**checkpoint 消费者**（`native-render-checkpoints.mjs`）、**工作台收据消费者**（`app/agent-workbench-client.ts`、`app/observation/index.ts`）、**容量默认消费者**（`revision-store.ts`、`media-admission.ts` 及其消费者 `persistent-job-store.ts`、`project-creation-service.ts`、`sqlite-startup-seam.ts`），外加 v2 迁移/兼容链的三个实际消费者（`agent-schema.ts`、`product-sqlite-repository.ts`、`nl013-feedback-store.ts`）与收据合同的其他消费者。

### 2.3 48 条消费边（逐条在真实源码里核实）

每条边带一个**证据串**（消费者字节里真的出现的那段引用），验证器会逐条重查。分布：

| 边组 | 边数 | 代表 |
|---|---|---|
| 判据/汇总 → driver | 3 | driver → verdicts（import）、driver → preview-selection（import）、driver → 两条账本表（`FROM materialization …` / `FROM created_preview_receipt …`） |
| 代理腿 | 3 | materialize-service → store（`setProxyAndTool`）、materialize-service → proxy-renderer、proxy-renderer → derived-artifact-store |
| 原生腿 | 6 | worker → media-process-policy、worker → pin、worker → checkpoints、native-renderer → upstream-pin、native-renderer → worker（经 pin）、preview-prepared-source → native-renderer |
| 预览入口 | 2 | created-preview-worker → preview-prepared-source、creation-application → preview-prepared-source |
| 收据合同 | 6 | created-preview-receipts / created-source-ports / project-cover-candidate(-read) / assembly-ports / agent-workbench-client → prepared-preview |
| 工作台 | 1 | observation/index → agent-workbench-client |
| v2 迁移与兼容 | 4 | agent-schema → v2-schema、product-sqlite-repository → agent-schema、nl013-feedback-store → v2-schema、identity 模块 → 两个登记成员 |
| 容量默认 | 4 | revision-store / persistent-job-store / project-creation-service / sqlite-startup-seam → media-admission |
| pin 与 guard | 6 | upstream-pin / render-profile / m5 子进程 / worker → pin JSON；local-media-probe → policy；m5 子进程 → policy |
| 渲染路径消费者 | 9 | created-render-processor、render-snapshot、ports、preflight、personal-capabilities、native-draft-assembler、prepared-draft-verifier、committed-render-phases、delivery/qc、m5/isolated-studio |
| 预览绑定 | 1 | created-preview-bindings → created-preview-receipts |

**一条边都不靠自称**：我用脚本对每条边的证据串在消费者字节里做了实际存在性检查，**48 条全部命中，0 条落空**；验证器在真实树上的实跑同样逐条重查并通过。

### 2.4 明确**不**逐个列举的部分（不假装闭包是「全完了」）

用导入扫描实测：直接 import 枢纽模块（`src/contracts/agent-driven-types.ts`、`src/host/projects/revision-store.ts` 等）的文件有 **162** 个。**它们不逐个进清单**，理由写在清单的 `closure_boundary.deliberately_not_enumerated` 里：逐个列举会把清单变成 Host 的整体导入图，而不是**接受断言**的闭包；它们的传递闭包由 **v2 身份轴**承担（机械闭合，`--check` exit 0，77 成员），而**真正落在「driver → 记录证据」路径上**的消费者由**已核实的边**点名。

⇒ 这就是「不要盲目把 57 + 6 当作完成」的回答：**57 + 6 不等于完成，也不等于 219**；闭包有**边界规则**，边界内逐条有源码证据，边界外有明确的承担机制与理由。

### 2.5 双向映射的四面（清单 `rows` + `edges` 一起给出）

| 面 | 在清单里的位置 |
|---|---|
| **生产断言**（判据、汇总、退出码） | 轴 B 的 `nl011-v2-materialize-host-verdicts.ts` + driver + 判据合同测试；`role` 写明产出什么 |
| **运行消费者**（谁真的读/写那些字节） | 48 条边，每条带证据串与 `why` |
| **验证入口**（哪些测试/闸门覆盖它） | 每行的 `verification_boundary`：`contract-test` / `static-source` / `generator-check` / `acceptance-window-required` |
| **源/CAND/PREP 后续实证** | 模板候选的 `procedure`（N-00 复制、N-10 三根对账）与 `integration`（何时、由谁、怎么接） |

---

## 3. `materialize-service.ts` 的补核（与上一份回执的更正）

| 项 | 结果 |
|---|---|
| 当前字节 | `4b31ed0ae5a729a9bba8f6f47db77dff567ab2a5106c2c2b3962b4c04a440248` |
| 差异来源 | **R4 幂等 job 绑定修复**（`docs/execution/nl-011-queue-recovery/NL011_MATERIALIZE_IDEMPOTENCY_JOB_BINDING_REPAIR_RECEIPT_R1.md` 记 `2f1090fc… → 239912b8…`），随后在 **R4 工具出处集成**（`…/NL011_TOOL_PROVENANCE_INTEGRATION_R4/`）期间再次变化到 `4b31ed0a…` |
| 独审状态 | **已由独立复核冻结**：`NL011_TOOL_PROVENANCE_INTEGRATION_R4/INDEPENDENT_REVIEW.md` —— **PASS，B0/M0/m0**，明确绑定 `source-sha256.txt` 的六个文件哈希（含本文件），范围有界 |
| 分类 | 本清单记为 `reviewed-independent`（并注明该复核的范围只覆盖那次修复） |

**更正**：上一份刷新回执 §7.1 记「有文档出处但**无独审冻结**」——**过严**。此处更正为「**已独审，但范围有界**」。

**`materialization-store.ts` 的两段覆盖互补**：R4 证据里它是 `6a032f49…`，其后被代理票改为 `31c8c11c…`，由代理独审冻结。

---

## 4. MAIN 裁决的登记与其影响

| 裁决 | 本票的处理 |
|---|---|
| H5 的验证对象是**当轮实际工具与产物** | 记入模板候选的 `what_this_does_not_prove` 与本回执 §7：判据与证据的绑定仍按「当轮实际工具与产物」判定 |
| 可使用**同一 materialization 行**的 version、绝对路径、二进制 SHA 与对应代理摘要验证 | 该行的两个字段由代理票成对写入同一 UPDATE（`materialization-store.ts`），判据从**同一行**读（driver `tool_json`/`proxy_json`）⇒ 通道已在树里；**但真实值仍需运行窗口产生**（OPEN-04/OPEN-05） |
| **公共 DTO 不是本次门槛** | 上一份刷新回执的 **OPEN-07（`tool.version` 公开投影）按此裁决不再是门槛**，从本票的 OPEN 清单中**移除**；R7 §8 的 `NOT_PASS_TOOL_VERSION_OPEN` 规则**按 MAIN 的这次裁决**不再适用于本票的门槛，但**其它门与其它的缺失仍各自阻断** |
| **原生身份另须实证** | **不变**：原生腿的 BOUND 仍取决于那次渲染**真的启动过 Chromium**（OPEN-04） |
| **同写入者不得自签独审** | 本件的作者也是上一份来源锁候选的作者 ⇒ **本件不签本闭包的独立复核**；独立复核须由未参与本闭包的上下文做（见 §8） |

---

## 5. 执行来源模板候选：怎么取代旧做法

| 旧做法（R7 §4.6 / N-00c / N-10） | 新候选 |
|---|---|
| 模板里写死 **28** 行（或 R9 的 33 行） | 模板**不含任何行、不含行数**；只绑定清单的 `path` + `sha256`（清单文件）+ `content_sha256`（行集与边集的规范摘要） |
| 清单变了要改命令、改断言、再重冻 | 清单变了 ⇒ **内容摘要变** ⇒ 模板绑定**当场断裂** ⇒ 那一轮作废（验证器报 `TEMPLATE_MANIFEST_CONTENT_MISMATCH`） |
| 行数断言漂移（R9 BLOCKER-01） | **结构性消除**：验证器从不按行数判断，只按清单内容 |
| 人工比对来源关系 | 48 条消费边由验证器逐条重查证据串，**在真实源码里** |

**接入口（将来，由 MAIN 执行；本票不执行）**：

```
N-00  cp 模板 + 清单 → <EVID>/
N-10  node verify_source_lock.mjs --manifest <EVID>/CLOSURE_MANIFEST_CANDIDATE_R1.json \
                               --template <EVID>/EXECUTION_SOURCE_TEMPLATE_CANDIDATE_R1.json \
                               --root <SOURCE_ROOT>       # 第一遍：来源根
      node … --root <CAND_ROOT>                          # 第二遍：A-2 之后
      node … --root <PREP_ROOT>                          # 第三遍：A-2 之后
N-11  外部工具身份（绝对路径/版本/二进制 SHA）—— 仍是 OPEN，等 A-1 只读观测
```

三次调用**不共享任何硬编码行集**；清单是唯一的行集来源。验证器**只读**：它读文件、算摘要、比对字符串，**不执行清单里的任何命令**，不启动 Host、不渲染、不改库。

---

## 6. 验证器：fail closed 的规则与离线证据

**规则**（缺什么就拒绝，不猜、不跳过、不当成通过）：

| 情形 | 报出的失败项 |
|---|---|
| 模板缺 `path` / `sha256` / `content_sha256` | `TEMPLATE_BINDING_FIELD_MISSING:<field>` |
| 模板绑定与清单实际值不符 | `TEMPLATE_MANIFEST_PATH_MISMATCH` / `TEMPLATE_MANIFEST_SHA_MISMATCH` / `TEMPLATE_MANIFEST_CONTENT_MISMATCH` |
| 行的必需字段缺失（`path`/`sha256`/`role`/`provenance_class`/`verification_boundary`）或 `sha256` 非 64 位小写十六进制 | `MALFORMED_ROW:<path>:<fields>` |
| 清单没有行 / 没有边 | `MANIFEST_ROWS_MISSING` / `MANIFEST_EDGES_MISSING` |
| 路径规范化后重复（`src/a.ts` 与 `./src/a.ts` 算重复） | `DUPLICATE_PATH:<path>` |
| 路径越界 / 绝对路径 / 含 `..` | `PATH_ESCAPE:<path>` |
| 符号链接的真实路径落在根外 | `PATH_ESCAPE:<path>`（**在读取字节之前**判定） |
| 行文件缺失 / 字节不符 | `MISSING_ROW` / `DIGEST_MISMATCH` |
| 边缺字段或 `evidence` 为空 | `EDGE_FIELD_MISSING:<fields>` |
| 边的任一端点**不在清单行内** | `EDGE_CONSUMER_NOT_LOCKED` / `EDGE_PRODUCER_NOT_LOCKED` |
| 边的证据串在消费者字节里不存在 | `EDGE_NOT_FOUND:<consumer>-><producer>:<evidence>` |

**离线场景测试 15 条，全部符合预期**（`node verify_source_lock.test.mjs`，exit 0）：成功分支、删项、加项（模板未重绑 ⇒ 拒绝）、加项（模板重绑 ⇒ 通过，证明行集来自清单而非行数）、错摘要、重复路径、**规范化后重复**、路径越界、**符号链接越界**、消费关系不存在、行缺摘要、模板缺绑定字段、**空证据**、**未锁端点**、空清单。

**对真实集成树的实跑**（只读）：

```
node verify_source_lock.mjs --manifest CLOSURE_MANIFEST_CANDIDATE_R1.json \
     --template EXECUTION_SOURCE_TEMPLATE_CANDIDATE_R1.json \
     --root /mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration
note manifest_content_sha256=043c6b6052b4a3bd…
note rows=82 locked=82 edges=48 root=…
OK source lock verified        →  exit 0
```

---

## 7. 仍 OPEN 的项与尚缺的 A-1 前置

**本票闭合/推进的**：OPEN-01 的**结构性部分**（模板不再写死行数；执行程序可按清单内容比对）；OPEN-07（按 MAIN 裁决，公共 DTO 不再是门槛）；`materialize-service.ts` 的出处缺口（已找到独审冻结）。

**仍然 OPEN（不得由本票关闭）**：

| ID | 项 | 现状 |
|---|---|---|
| OPEN-01 | **既有执行入口仍指向旧 28 行**：R7 §4.6 的模板路径/SHA 与 N-00c/N-10 的固定断言**未替换** | 本候选提供了替换物，但**替换需要 MAIN 授权并重冻执行入口**；本票**不得改**既有执行入口与历史 |
| OPEN-02 | `revision-store.ts`（容量默认消费者）未进**接受锁行集** | 本清单已含其字节（轴 E，`7963daef…`），但它**未被任何接受锁行集收录**；须由 MAIN 决定并入或书面声明不受接受断言影响 |
| OPEN-03 | 其余 5 个闭包消费者（原生预览入口、pin 消费者、checkpoint 消费者、工作台收据消费者）**尚无独审冻结** | 清单标为 `locked-by-this-candidate-pending-review`（25 行） |
| OPEN-04 | **原生 Chromium 必须实际启动** | 树里唯一带 `renderer_identity` 的真实收据只有 ffmpeg+ffprobe、**无 chromium** ⇒ 原生腿未证 |
| OPEN-05 | **既有库受控只读重开仍待实证** | 迁移兼容票的证据全部来自临时库；生产/既有库的只读重开未验 |
| OPEN-06 | H5 / Route B / PLAN / EXECUTE / Host **未运行**；A-1…A-5 **未签发**；G-03/RES-01 **不存在** | 不变 |
| OPEN-08 | 外部工具锁 T-01…T-22 的路径/版本/SHA 全为 null | 模板 `procedure.N-11` 已登记，仍待 A-1 |
| OPEN-09/10/11 | source/CAND/PREP 三方闭包、F-2 八类对账表、候选 DAG 语义复核 | 分别属 A-2、A-2/CAND、独立复核 |

**尚缺的 A-1 前置（10 条，只有 1 条已具备）**：RES-01 资源回执（未签发）；在完整闭包上重建的候选与其**独立复核**（OPEN）；替换旧 28 行断言的**新执行模板与断言**（本候选是替换物的候选，接入需授权）；**本闭包的独立来源审查**（未做，且**本作者不得自签**）；v2 生成器 check（✅ 已具备，exit 0）；轴 E 消费者进锁或书面声明（未做）；工具锁实测（未做）；既有库受控只读重开（未做）；原生 Chromium 实际启动的样本（未做）。

---

## 8. 边界与不签

- 本件**只是候选与离线验证**：不是冻结锁、不是授权、不是执行窗口的入口。
- **同写入者不得自签独审**：本件的作者也是上一份来源锁候选（`ebd03731…`）的作者 ⇒ **本闭包的独立复核不由本件给出**；它必须由**未参与本闭包**的上下文做。
- 本件**不签** NL-011 readiness、**不签** H5、**不放行**任何阶段、**不代签**任何独审结论、**不改** R7/R8/R9 历史与既有阶段状态、**不改**任何产品源码与既有执行入口。
- **真实 Chromium / FFmpeg 同轮产物证据**（OPEN-04）与**既有库受控只读重开**（OPEN-05）留给获准运行窗口；本件**不以文档结论代替运行**。
