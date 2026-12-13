# NL-011 · H5 准备就绪度只读审计 R1（不构造候选、不放行 capture/freeze/sign）

Orca 票 `task_8eed6150996b` / dispatch `ctx_853c623ee4f4` / terminal `term_db07df21-4819-489d-aa4a-155d3dd94973`（Claude）。
2026-12-10。工作树：`/mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration`（= `C:\workspace\videoworkline\Narralens-agents\main-integration`，WSL 下 `/mnt/c/workSpace` 与 `/mnt/c/workspace` 是**同一个** C: 盘目录，大小写不敏感）。

**本文件是只读审计报告。它不是候选，不是冻结，不是外审，不声明任何 PASS。**

---

## 0. 本轮做了什么 / 没做什么

**做了**（全部只读）：读计划、R10/基础回执、R10 原始证据与清单、`MAIN_COORDINATION_NOTES.md` §§61–76、h4 准备副本的账本与 summary；跑 `sha256sum -c`（两次清单）、`diff -rq`（只读比对）、`git status/diff`（只读）、`ps`（只读）、`python3 -I` 只读解析 JSON。

**没做**（明令禁止，逐条未触碰）：未跑任何测试 / typecheck / 变异收集；未 build / prepare / capture / freeze / sign；未执行 Host、浏览器、provider、媒体渲染；未改 `src/`、`contracts/`、`tools/`、`fixtures/`、`tests/`；未改任何既有报告或既有证据（含 `round10-evidence/**`、`round9-evidence/**`、h4 准备副本与账本）；未 commit / push / stage / reset / stash / clean。

**本轮唯一的写入：本文件。**

**审计时间窗：2026-12-10 23:19–23:30（本地时区 CST）。** 文中所有「当前」数值都是该时间窗内的**快照**，并已逐项标注测量时刻——因为共享树在这个窗口内仍在被别的 lane 改写（§2.5）。

---

## 1. 引用的文档与哈希（全部由本报告直接对磁盘计算）

| 路径 | SHA-256 | 字节 |
|---|---|---|
| `docs/execution/nl-011-queue-recovery/NL011_V2_HOST_DRIVER_CONTENTION_PLAN.md` | `ad4e92f9a315cca64ebb4437595322c19bafd49c10c29bc9025ff220875aff51` | 11 748 |
| `docs/execution/nl-011-queue-recovery/NL011_V2_HOST_DRIVER_CONTENTION_RECEIPT.md` | `5d6c755d11899d1625c6249e6b56cfcd5d1791109f994b97dc4dc6454c23795a` | 12 649 |
| `docs/execution/nl-011-queue-recovery/NL011_V2_HOST_DRIVER_CONTENTION_ROUND9_RECEIPT.md` | `ccbcb01252de32c4d3d119963eafc439ae5146faf41b7809cfd6c78e3f73a507` | 36 490 |
| `docs/execution/nl-011-queue-recovery/NL011_V2_HOST_DRIVER_CONTENTION_ROUND10_RECEIPT.md` | `67caa3ecf66ebb388657bdbd47e5d0428df36f03f2eda50e7c2d7939e702c942` | 23 063 |
| `docs/execution/nl-011-queue-recovery/round10-evidence/SHA256SUMS.txt` | `c480231c4aa949a37278a7e1e185621e7b3f39e040457ccbe59d4bcd65b9fccc` | 2 786 |
| `docs/execution/nl-011-queue-recovery/round10-evidence/focused-tests.txt` | `7d6de79c53ab5fbe96e8277d5f99e361cdd1c8651a41e30c28332ee4071f1ecb` | 3 569 |
| `docs/execution/nl-011-queue-recovery/round10-evidence/typecheck-driver.txt` | `8298715a00053b600bd46f3306c8b8902ef65b85ed489a2de75769ab35ad3c2d` | 202 |
| `docs/execution/nl-011-queue-recovery/round10-evidence/typecheck-root.txt` | `4645a324f5d028fa5f176e025489020e5047acddaa4b2e03c0262f48bfd3f1cb` | 141 |
| `docs/execution/nl-011-queue-recovery/round10-evidence/mutation-report.json` | `f134687598db2a9b735ebc6e250274b6a49bb1f304b401b71e355a86d8ac549d` | 107 237 |
| `docs/execution/nl-011-queue-recovery/round10-evidence/mutation-collect-diagnostic.json` | `04115792caa6af0781a3175883707e24cc6fb8d3cfa041954c46ae5cf7510c55` | 107 427 |
| `docs/execution/nl-011-queue-recovery/round10-evidence/h5-not-run.md` | `318670038113db46a9fbce19bcd81cbd8195935dae9a58d8ca13fb0648d70179` | 4 393 |
| `docs/execution/nl-011-queue-recovery/round10-evidence/lane-diff.txt` | `be57d4f4e564a0e6acee067780d139197fd353cc44d78c672d2e930379e67789` | 3 368 |
| `docs/execution/nl-011-queue-recovery/round10-evidence/lane-diff.sh` | `5e226aaea645a38f9f25601b4fd537b6f2bf0b75fa13d14d85047eca55835c3c` | 2 275 |
| `docs/execution/nl-011-queue-recovery/round10-evidence/make-manifest.sh` | `6166b7e4ad31035bf25b8264e3c9ebe65152f338db5ad7814c478a5458393df2` | 6 639 |
| `docs/execution/nl-011-queue-recovery/round10-evidence/run-logged.sh` | `f2a2590993bd2e15680de23c19448c267ab91afa028e13126d01716ed1eb0ca1` | 958 |
| `docs/execution/nl-011-queue-recovery/round10-evidence/mutation-reports/SHA256SUMS.txt` | `2ae9de29cb033d62a1f38f9974410c49beb96f8e7b25699142c00189d7adc1af` | 25 034 |
| `docs/execution/nl-011-queue-recovery/nl011-claim-observer-acceptance-design.md` | `c447d3f9e795154aaa8b563148562c6dca41fe150ec7b4112919626b6022fcc1` | 24 942 |
| `docs/execution/nl-011-queue-recovery/nl011-claim-observer-evidence-attempt3/RECEIPT.md` | `8af857ee7508c5d5766ec899c9920ee20e417487cb387cb5cd811fffcb763b93` | 21 194 |
| `docs/execution/nl-011-queue-recovery/nl011-claim-observer-evidence-attempt3/SHA256SUMS.txt` | `aa4509f086f522a57da92ad61ec661120247e3f235831cbb4030909ad4b88305` | 25 034 |
| `docs/execution/nl-011-queue-recovery/nl011-v2-candidate-capture.json`（当前仍是 **h4** 那一份） | `3358dbbe041fc72ca00d4836bcfcddcedde14f14e0d99ffd6892f38a09ce1f9c` | 8 185 |
| `docs/execution/nl-014-consolidated-acceptance/MAIN_COORDINATION_NOTES.md` | **审计开始时读到**：`1c90344fa72f23bd4da464eb24116d77e07d3ccf907951376062f9943cac213f`（760 行，§1–§76）；**23:28 被别的写者改写后**：`64f9003af08ebc89cf245dd51f697f81e4e05e840a23e36f83e4a3262f3d7dbd`（778 行，新增 §77） | 见左 |
| `docs/execution/nl-014-consolidated-acceptance/NL013_D05_D06_INTEGRATED_INDEPENDENT_REVIEW_R1.md`（23:24 出现） | `c897a23d6e2124b232d463a4cd3f9b6a85fc0a089a6a05dfb3ae37bc0559d92a` | — |
| `docs/execution/nl-014-consolidated-acceptance/NL010_V2_MISSING_RECEIPT_GUARD_INDEPENDENT_REVIEW.md`（23:26 出现） | `568b54f5f75a98bff3ff4d576cd3fed6f59917589ee2e8d9daa35b2b76469f0e` | — |
| `/tmp/nl011-v2prep.2026-12-10h4/evidence/v2-materialize/summary.json`（h4 受控轮账本） | （本报告只解析内容，未单列摘要，见 §3.3） | — |

---

## 2. 现状核对（每条标注 **直接** / **继承**）

「**直接**」＝本轮亲自读到字节并可复算；「**继承**」＝来自既有回执/协调记录，本轮只做了交叉核对，未重新执行。

### 2.1 R10（第十轮）

| 项 | 判定 | 依据 |
|---|---|---|
| 清单自洽 | **直接** | `round10-evidence/` 内 `sha256sum -c SHA256SUMS.txt` → **12/12 OK，exit 0** |
| 聚焦套件 | **直接** | `focused-tests.txt`：**11 files / 147 tests passed**，`EXIT: 0`，16:53:50–16:55:29 |
| 驱动 typecheck | **直接** | `typecheck-driver.txt`：`EXIT: 0`（16:55:33–16:55:51） |
| 根 typecheck | **直接** | `typecheck-root.txt`：`EXIT: 0`（16:55:54–16:56:42） |
| 82 条变异 | **直接** | `mutation-report.json` 解析：`results` = **82**；`exit_code` 全为 **1**（82/82）；`restored` 全 **true**（82/82）；`attribution` 全 **exact**（82/82）；`problems` 非空 **0**；顶层 `failures` = **`[]`** |
| 逐条变异产物清单 | **直接** | `mutation-reports/SHA256SUMS.txt` 共 **164** 条目，在**其自身目录内** `sha256sum -c` → **164/164 OK，exit 0**。（运行位置说明：条目是相对该目录的裸文件名，从仓库根跑会报「No such file」，属运行位置约定，不是证据缺陷。） |
| 「R10 = 窄审 PASS」 | **继承** | MAIN §62：未参与实施的 Codex 独审给出 **B0/M0/m1**，记为 narrow review PASS，**不记 NL-011 阶段 PASS**。本轮未重做该独审。 |
| R10 的收尾结论 | **直接** | R10 回执 §9 与 `h5-not-run.md`：h5 **NOT_RUN**，h5 候选身份**未被消耗**，无捕获件、无 PLAN、无冻结、无签名 |

### 2.2 R10 之后、今天的树已经变了（**直接**，本报告的核心新发现之一）

R10 回执 §7.1 记录的 8 个「本轮改动文件」的当前字节：

| 文件 | R10 回执记录 | **本轮实测（2026-12-10 23:2x）** | 结论 |
|---|---|---|---|
| `nl011-v2-materialize-host-driver.ts` | `972acd02…f97f5d` | **`fd38c2c0f1e3d0ef0bbbd971a737eb6c6a4e77356c4d1b23cc91acce66aca56f`**（166 255 B，mtime 22:07） | **已变** |
| `nl011-v2-materialize-host-verdicts.ts` | `eace21cc…f62cf11` | **`536ea1a2ebb6ad8167fb2d1537e4f71582500622320420089304d10f669229fa`**（73 354 B，22:11） | **已变** |
| `nl011-v2-freeze.ts` | `2b70f64a…c9993` | **`7a674202f1581e973b53f4b971e05acf2461b9953b1aadadc1d15a557bac60ec`**（23 395 B，18:43） | **已变**（现值 = 设计文档 §6 记录的 pre-R10 值） |
| `tsconfig.driver.json` | `9423c780…31f88a` | **`19f463a098b21ac65c4d9327b697d6a4ba2b90260c57e7538226b8db21ace556`**（773 B，18:43） | **已变**（现值 = pre-R10 值） |
| `tests/…/nl-011-v2-host-verdicts.test.ts` | `007123c6…7d36` | **`81bff5f1f9e20cfa32bf5895018b8fd6e009f952edbd475b73d1cab49c603a26`**（51 480 B，19:39） | **已变**（现值 = pre-R10 值） |
| `nl011-v2-preview-receipts.ts` | `c174661f…d35` | `c174661f16750ae7d925397b84034d8ea0011b3e1f21819eba8ad65ace123d35` | 同 |
| `nl011-v2-guards-mutations.py` | `89a6e87b…8b39` | `89a6e87b654f38bc9a01b9b2230c21a0e5289a110514fc44ae4904ab5f888b39` | 同 |
| `tests/…/nl-011-v2-preview-receipts.test.ts` | `3448c9cc…7248` | `3448c9cc29bc38876d08165edc307138f23385b4b10359ba7a78dfe532b07248` | 同 |

⇒ **R10 回执的字节绑定已经过期**。R10 的「11 files/147 tests」与「82 变异 exact」**不再绑定当前 NL-011 字节**。R10 修的那条缝**仍在**（**直接**核对：当前 driver 中 `readPreviewReceipts` 出现 2 次；当前 verdicts 导出 `judgePreviewReceipts`；当前 `freeze.ts` 的 `REQUIRED_CLOSURE_FILES`（**26** 项）与当前 `tsconfig.driver.json` 都含 `nl011-v2-preview-receipts.ts`），但**当前字节本身没有任何回执或变异证据**。

同时（**直接**）：NL-011 lane 在 R10（17:01）之后继续工作——`nl011-claim-observer-evidence-attempt2`（20:46）与 `nl011-claim-observer-evidence-attempt3`（21:58，含 `RECEIPT.md` 与 25 034 B 清单）已生成，attempt3 的回执与清单**在 MAIN 的协调记录里尚未出现**（§61–§76 未提及）；仓库中**没有** R11 回执（`grep` 全目录无 `ROUND11` / `第十一轮`）。

### 2.3 h5 的 build / prepare / capture / freeze / sign（**直接**）

| 步 | 状态 | 证据 |
|---|---|---|
| build（候选构造） | **NOT_RUN** | `/tmp` 下只有 `nl011-v2cand.2026-12-10{a,b,d,e,f,g,h,h2,h3,h4}` 与 `nl011-v2prep.…` 同批，**没有任何 `…h5`**；h5 候选根不存在 |
| prepare（准备副本） | **NOT_RUN** | `/tmp/nl011-v2prep.2026-12-10h5` 不存在 |
| capture（捕获件） | **NOT_RUN** | `nl011-v2-candidate-capture.json` 仍是 **h4** 那一份（`3358dbbe…`，与 R10 §9 记载一致），内容里 `candidate.base_root = /tmp/nl011-v2cand.2026-12-10h4`、`candidate.id = nl011-v2-candidate-077d81bf20ddfd03`、`written_at = 2026-12-10T07:04:43.109Z` |
| freeze | **NOT_RUN** | 无 h5 冻结件；`independently_frozen` 的唯一实现是 h4 那份 capture 里的 `false`，`frozen_by = null` |
| sign | **NOT_RUN** | 同上；`signature_note` = 「this capture is unsigned by construction: only an independent acceptance may freeze a candidate」 |
| 候选身份 | **未被消耗** | 候选身份由 `candidateIdentity(BASE, ledgerSha256)` 在构造时生成；本轮没有运行构造脚本 |

### 2.4 受控 Host run（**直接**读 h4 现场）

`/tmp/nl011-v2prep.2026-12-10h4/evidence/v2-materialize/summary.json`（h4 的账本，本轮只读）：

- `verdicts` 共 **16** 条；`failures` = **2** 条：`every_producer_produced_its_output`、`outputs: created_preview: no output (0/1 preview(s) produced a receipt)`；
- 其余 **14** 条为真，**含** `cross_producer_contention_observed`（即真实跨生产者争用**已发生**）；
- R10 的根因结论（`created_preview_receipt` 无 `job_id` 列、旧查询的异常被吞成空数组）**与该现场一致**，这是**直接核对**；
- **继承**：h3（第八轮）曾被 MAIN 独立冻结并**跑过一次（exit 1）**，h4 的受控 EXECUTE **已被消费过一次，永不重跑**（R9 回执第 6 行 / R10 §2.2）。**自 h4 之后没有任何新的受控 run**。

### 2.5 共享树输入（**直接**测量）

h5 会快照的路径集合（`nl011-v2-candidate-build.mjs` 的 `COPY_PATHS` 与 `nl011-v2-materialize-host-prepare.ts` 的 `COPY_PATHS`）：
`src`、`contracts`、`tools`、`fixtures`、`tests/fixtures`、`docs/agent-driven-v1/cp-a0`、`package.json`、`tsconfig.json`、`pnpm-lock.yaml`（prepare 另加 `freeze.ts` 的 `LANE_RUNTIME_FILES`）。

**当前检出相对 h4 基线（`/tmp/nl011-v2prep.2026-12-10h4/repo`）的只读差异：**

| 路径 | 差异条目数 | 说明 |
|---|---|---|
| `src` | **26** | 3 个 differ（`agent-schema.ts`、`creation-application.ts`、`start-runtime.ts`）+ 3 个仅检出有（`research-template-v2-identity.ts`、`research-template-v2-schema.ts`、`src/host/creative/research-plan-v2.ts`）+ **20 个 NL-013 在途字节**（`app/agent-workbench-client.ts`、`app/feedback-contract.ts`、`app/m5/M5Panel.tsx`、`app/observation/{ChapterLocator.tsx,FeedbackAnchorPanel.tsx,feedback-labels.ts,index.ts,observation.css}`、`contracts/agent-driven-types.ts`、`contracts/native-workbench-validator-inputs.json`、`host/agent-driven/agent-http-router.ts`、`chapter-index.ts`、`created-preview-worker.ts`、`nl013-chapter-facts.ts`、`nl013-feedback-service.ts`、`nl013-feedback-store.ts`、`host/creative/{chapter-identity.ts,fixed-workflow-service.ts,review-scope.ts}`、`mcp/registry-view.ts`） |
| `contracts` | **5** | `agent-driven-a.registry.json`、`agent-driven-a.schema.json`、`agent-workbench-ui-v1.registry.json` differ；`agent-driven-a.v2.migration.sql`、`agent-driven-a.v2.source-manifest.json` 仅检出有 |
| `tools` | **1** | `build-research-v2-source-identity.ts` 仅检出有 |
| `fixtures/d1-30s` | **0** | 逐字节相同（与 R10 结论一致） |
| `tests/fixtures` | **0** | 逐字节相同 |
| `docs/agent-driven-v1/cp-a0` | **0** | 逐字节相同 |
| `package.json` | differ | 新增 `check:research-v2-source-identity` 脚本，且 `build` 脚本串入 `tsx tools/build-research-v2-source-identity.ts --check` |

**污染规模（直接）**：`git status --porcelain --untracked-files=all` 在上述快照集合内给出 **204 条脏路径（96 `M` + 108 `??`）**，相对 HEAD `fe665c3`。

**与 R10 当时的对比**：`round10-evidence/lane-diff.txt`（16:57:46）记录的差异**只有 NL-010 那 9 条**。**现在污染面比 R10 测量时更大**——NL-013 的在途字节在 R10 之后进入了同一棵树。R10 的结论（"差异全部属于并发 NL-010 lane"）**当时为真，现在不再成立**。

**一个直接相关的新事实**：`src/host/agent-driven/created-preview-worker.ts` **已 differ**，而它正是 R10 用来推导 `created_preview_input` / `created_preview_receipt` DDL 的那个生产文件。逐行核对差异：**只多了一行 NL-013 注释与 `chapter_id:null`（值未变），DDL 未动**。⇒ R10 的 fail-closed 读法所依据的 schema 假设**当前仍成立**，但该文件**已在动**，冻结时必须重新核对。

**并发状态（直接，且本报告写作期间仍在变化）**：**共享树在本审计进行当中（23:00–23:29）持续被写**——`src/`、`contracts/`、`tests/` 与 `docs/execution/nl-014-*/` 下的文件在这些分钟里被别的 lane 改写，实测包括：

| 时刻 | 被改写的路径（节选） | 归属 |
|---|---|---|
| 23:00–23:02 | `tests/…/research-template-v2-schema.test.ts`、`src/host/agent-driven/research-template-v2-schema.ts`、`contracts/agent-driven-a.v2.source-manifest.json`、`src/host/agent-driven/research-template-v2-identity.ts` | NL-010 |
| 23:05–23:15 | `src/app/agent-workbench-client.ts`、`src/app/observation/FeedbackAnchorPanel.tsx`、`src/app/observation/observation.css`、`src/host/agent-driven/nl013-feedback-service.ts`、`nl013-feedback-store.ts`、`src/app/m5/M5Panel.tsx`、`tests/…/nl013-feedback-workflow.test.ts`、`tests/…/observation-ui.test.tsx`、`src/host/agent-driven/creation-application.ts` | NL-013 |
| 23:24–23:28 | `docs/execution/nl-014-consolidated-acceptance/NL013_D05_D06_INTEGRATED_INDEPENDENT_REVIEW_R1.md`、`NL010_V2_MISSING_RECEIPT_GUARD_INDEPENDENT_REVIEW.md`、`MAIN_COORDINATION_NOTES.md`（新增 §77） | 独审 / MAIN |
| **23:29:07 / 23:29:44** | `src/app/feedback-contract.ts`、`src/app/observation/ChapterLocator.tsx`（**与本报告的写入同一分钟内**） | NL-013 |

⇒ **在写者一直在线**。§2.5 的差异计数（`src` 26 / `contracts` 5 / `tools` 1，脏路径 204 条）是 **23:29:59 的快照**；差异**集合**在这半小时内未变，但**集合内文件的字节在变**（`creation-application.ts` 23:13、`research-template-v2-*.ts` 23:01 都被重写）。MAIN §77（23:28 新增）进一步派发了新的 NL-013 实施票 `task_65725137a1df`（UI 修复）与只读设计票 `task_2935f443d4ec`，并记录 NL-013 综合审查 R1 的集成结论为 **fail**（B1/B2 OPEN，新报 B4、B5 两个 blocker）⇒ **树还会继续动**。

（`ps` 快照：审计时刻**没有** vitest / tsc / 驱动进程在跑。这只说明「此刻没有长时间跑的测试进程」，**不等于**「没有写者」——上表证明写者在同一分钟内就在写文件。）

### 2.6 lane 自有的一致性缺口（**直接**测量，本报告第二项新发现）

| 清单 | 项数 | 来源 |
|---|---|---|
| `nl011-v2-freeze.ts` 的 `REQUIRED_CLOSURE_FILES` | **26** | 当前字节（mtime 18:43；R10 当时为 25） |
| `nl011-v2-prep-coherence.py` 的 `LANE_RUNTIME_FILES` | **19** | 当前字节 |

freeze 有而 prep-coherence **没有**的 7 项：
`nl011-v2-claim-observer.ts`、`nl011-v2-preview-receipts.ts`、`nl011-v2-project-ledger.ts`、`nl011-re-e03-start-classic.sh`、`nl011-re-e04-facts.mjs`、`nl011-re-e05-materialize.mjs`、`nl011-re-e07-stop.sh`（外加 `tests/fixtures/fake-runner.mjs`、`package.json`、`pnpm-lock.yaml`、`tsconfig.json` 双方共有）。

**后果**：prepare 用的是 freeze 的 `LANE_RUNTIME_FILES`（26 项），**会把**这 7 个文件拷进准备副本；但 `prep-coherence.py`（h5 步骤 4 的「准备副本 == 检出」逐字节闸门）**只比对 19 项** ⇒ **h5 的字节一致性证据在这 7 个文件上是空的**，其中包括 R10 唯一新增的生产件 `nl011-v2-preview-receipts.ts`。这是 lane 自有的、可窄修的缺口，且它**恰好落在 h5 的证据链上**。

### 2.7 R10 证据里的一处命令路径不一致（**直接**）

`round10-evidence/h5-not-run.md` §4 步骤 7 写的是 `node …/round10-evidence/readback.mjs <账本>`；**`round10-evidence/` 下没有 `readback.mjs`**（该脚本在 `round9-evidence/` 与 `round8-evidence/` 下存在）。⇒ 后续 h5 证据里的命令须按实际路径写，并把这条不一致更正掉（不得改写既有 R10 证据文件本身）。

---

## 3. 裁定

### 3.1 现在能不能安全准备 h5？——**不能。必须继续暂停。**

三条可复算的理由（均**直接**）：

1. **没有 MAIN 宣布的稳定字节边界，而且写者一直在线。** 快照集合当前（23:29:59 快照）有 204 条脏路径、相对 h4 基线 32 条差异，归属**至少两个并发 lane**（NL-010 未冻结的 v2 迁移字节、NL-013 在途的 UI/章节/服务字节），其中 `src/host/agent-driven/created-preview-worker.ts` 正是 R10 读法所依据的文件；**在本审计的 23:00–23:29 之间，这棵树被持续改写**（§2.5 表），且 MAIN §77（23:28）又派发了新的 NL-013 实施票。MAIN §57（`msg_e34381e7d476`）、§61、§75 三处均明确禁止在混合/未定版共享树上 build/prepare/capture/freeze/sign。
2. **候选的语义是「把那一刻的检出摘要钉死」。** 在这种树上构造 h5，等于把未复核字节**永久写进**候选身份；事后无法用「R10 已通过」去覆盖，因为 R10 的字节绑定已经过期（§2.2）。
3. **即便忽略污染，也还差一层**：当前 NL-011 字节没有自己的回执/变异证据（§2.2），且 prepare→capture 的逐字节闸门漏 7 个文件（§2.6）。在边界宣布后、候选构造前，这两件事必须先补齐，否则候选绑定的是**未绑定证据的字节**。

### 3.2 恢复条件（可判定，不看意图）

| # | 条件 | 谁来满足 |
|---|---|---|
| **C1** | MAIN **独立核对并宣布**一个稳定字节边界，且该边界**覆盖 `COPY_PATHS` 全体**（`src`、`contracts`、`tools`、`fixtures`、`tests/fixtures`、`docs/agent-driven-v1/cp-a0`、`package.json`、`tsconfig.json`、`pnpm-lock.yaml`），并给出「宣布之后该集合不再被写」的处置 | MAIN |
| **C2** | 在被宣布的边界下，NL-011 lane 就**当前**字节补跑一轮聚焦套件 + 两项 typecheck + 变异收集，产出 **R11 回执**，把字节钉住（这是 §2.2 的直接补救） | NL-011 lane（下一票 A） |
| **C3** | `prep-coherence.py` 的清单与 freeze 的 `REQUIRED_CLOSURE_FILES` **同源**（26/26），使「准备副本 == 检出」覆盖到 R10 新增件 | NL-011 lane（下一票 A） |
| **C4** | 独立冻结仍由 MAIN 做：prepare 端写 `independently_frozen: false`、capture 端也是 `false` / `frozen_by: null`；把 `true` **只**由独立验收签 | MAIN / 独立验收 |
| **C5** | h4/h5 lineage：h4 的候选根、准备副本、账本、捕获件**只读引用、不得覆盖**；h5 的候选 id 由 `candidateIdentity(BASE, ledgerSha256)` 新生成 | 执行 h5 的那一轮 |
| **C6** | h5 的 capture 若要落到 `docs/execution/nl-011-queue-recovery/nl011-v2-candidate-capture.json`，需 MAIN 明确授权**覆盖**（该路径当前存的是 h4 那份，属「既有报告类文件」）；否则必须写新路径 | MAIN |

### 3.3 与本报告无关、但不可被误读的边界

- 本报告**不是** h5 candidate，**不等于** NL-011 PASS，**不等于** NL-014 ready，**不等于** V1 终验通过。
- 本报告**不**签独立外审，**不**签冻结，**不**替 MAIN 宣布字节边界（§3.2 的 C1 明写「本 lane 不自行宣布边界」）。
- h4 的受控 EXECUTE **已被消费，永不重跑**；h5 目前**不存在**。

---

## 4. 最小无冲突下一票

### 4.1 票 A（**现在就能派**）：NL-011 lane 自有的「R11 证据重绑 + 逐字节闸门补齐 + H5 输入声明」

**为什么这是最小的**：它是**唯一**一件既能推进 H5、又不需要 MAIN 先宣布边界、又不需要写 `src/`/`contracts/`、又不与 NL-010/NL-013 任何在途票抢同一批文件的事。它产出的正是 MAIN 宣布边界时需要的那份「当前字节事实」。

**唯一可写路径（拥有权，全部在 NL-011 lane 自己的目录内）：**

| 路径 | 动作 | 边界 |
|---|---|---|
| `docs/execution/nl-011-queue-recovery/nl011-v2-prep-coherence.py` | **窄改**：把 `LANE_RUNTIME_FILES` 与 `nl011-v2-freeze.ts` 的 `REQUIRED_CLOSURE_FILES` **同源**（同一份列表、同一处定义），不再维护第二份手抄清单 | 只改这一个文件的清单来源；不改比较逻辑、不改退出码语义、不改任何生产/测试字节 |
| `docs/execution/nl-011-queue-recovery/round11-evidence/**` | **新建**：本轮证据（清单 + `.txt` 原始日志 + 逐条变异产物） | 新目录；不覆盖 `round10-evidence/**`、`round9-evidence/**` |
| `docs/execution/nl-011-queue-recovery/NL011_V2_HOST_DRIVER_CONTENTION_ROUND11_RECEIPT.md` | **新建**：R11 回执 | 新文件；不改既有任何回执 |
| `docs/execution/nl-011-queue-recovery/NL011_H5_INPUT_DECLARATION_R1.md` | **新建**：H5 输入边界声明（哪些路径必须字节稳定、稳定到什么判据、由谁宣布） | 新文件 |

**只读、禁止改：** `src/`、`contracts/`、`tools/`、`fixtures/`、`tests/**`、`docs/execution/nl-014-*/`、`docs/execution/nl-010-*/`、`round10-evidence/**`、`round9-evidence/**`、`round8-*/`、h4 的 `/tmp/nl011-v2{prep,cand}.2026-12-10h4/**`、以及本报告本身。

**前置条件：**
- MAIN 给出测试窗口（重型/全量须资源预约）；若未给出，本票先只做**只读**部分（C3 的清单同源改造 + H5 输入声明），把跑测部分留到窗口。
- 本票**不做** build / prepare / capture / freeze / sign / EXECUTE / Host / media。

**以后要跑的命令（在 MAIN 开窗后，按 R10 §5 的同款写法与 `.txt` 孪生约定执行）：**

```sh
# 1) 聚焦套件（11 个文件，名单取自 round10-evidence/focused-tests.txt 的 COMMAND 行）
npx vitest run --config vitest.config.ts \
  tests/agent-driven/integration/nl-011-v2-freeze.test.ts \
  tests/agent-driven/integration/nl-011-v2-host-guards.test.ts \
  tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts \
  tests/agent-driven/integration/nl-011-v2-idempotency-key.test.ts \
  tests/agent-driven/integration/nl-011-v2-materialize-bindings.test.ts \
  tests/agent-driven/integration/nl-011-terminal-job-lease.test.ts \
  tests/agent-driven/integration/nl-011-v2-owned-roots.test.ts \
  tests/agent-driven/integration/nl-011-v2-content-decision-chain.test.ts \
  tests/agent-driven/integration/nl-011-v2-project-ledger.test.ts \
  tests/agent-driven/integration/nl-011-v2-acceptance-composition.test.ts \
  tests/agent-driven/integration/nl-011-v2-preview-receipts.test.ts

# 2) 驱动 typecheck
npx tsc -p docs/execution/nl-011-queue-recovery/tsconfig.driver.json --noEmit

# 3) 根 typecheck
npx tsc --noEmit

# 4) 变异收集（82 条向量；若本轮向量有增删，先写期望向量再跑）
python3 -u docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.py \
  --out docs/execution/nl-011-queue-recovery/round11-evidence/mutation-report.json \
  --reports-dir docs/execution/nl-011-queue-recovery/round11-evidence/mutation-reports

# 5) 逐字节清单（两次，结果须相同）
bash docs/execution/nl-011-queue-recovery/round10-evidence/make-manifest.sh   # 复制一份到 round11-evidence/ 后再改路径
```

**硬停条件（命中任一条即停手并上报，不得自行绕过）：**

1. 任一命令退出码 **非 0**；
2. 变异出现 **survivor**（未变红）或 `attribution != exact` 或 `problems` 非空；
3. 任一被变异文件的 `sha_before != sha_after`（未逐字节还原）；
4. 跑测窗口内共享树被别的写者动过——判据：跑前跑后各存一次
   `git status --porcelain --untracked-files=all -- src contracts tools fixtures tests/fixtures docs/agent-driven-v1/cp-a0 package.json tsconfig.json pnpm-lock.yaml`，
   两次输出必须**逐字相同**，否则本轮证据作废；
5. 发现任何冻结/既有证据缺失或不可读（含 `round10-evidence/SHA256SUMS.txt` 不再 12/12）；
6. 任何一步需要写 `src/`、`contracts/`、`tools/`、`fixtures/`、`tests/`；
7. 任何一步需要构造候选或触碰 `/tmp/nl011-v2*h4*`；
8. 收到「run a controlled EXECUTE / capture / sign」的指令——本票不含这三项。

### 4.2 票 B（**条件满足后**才派）：h5 unsigned 候选构造（本报告不派、不执行）

**触发条件**：§3.2 的 C1–C3 全部满足，且 MAIN 给出 C6 的路径授权。

**拥有路径（建议）：** `/tmp/nl011-v2cand.2026-12-10h5`、`/tmp/nl011-v2prep.2026-12-10h5`、`docs/execution/nl-011-queue-recovery/round11-evidence/h5-*`（新目录）；若 MAIN 授权覆盖，`docs/execution/nl-011-queue-recovery/nl011-v2-candidate-capture.json` 才会被改写（当前是 h4 那份 `3358dbbe…`）。

**命令（来自 `h5-not-run.md` §4 原文与 R9 回执 §5，逐字保留变量）：**

```sh
# 1) 候选构造
node docs/execution/nl-011-queue-recovery/nl011-v2-candidate-build.mjs \
  --root /tmp/nl011-v2cand.2026-12-10h5 --port 39450

# 2) 准备副本
env NL011_BASE_ROOT=/tmp/nl011-v2cand.2026-12-10h5 \
    NL011_PREP_ROOT=/tmp/nl011-v2prep.2026-12-10h5 \
    NL011_KEEP_PREP=1 \
  node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts prepare

# 3) 捕获件（未签名）
node docs/execution/nl-011-queue-recovery/nl011-v2-candidate-capture.mjs \
  --candidate /tmp/nl011-v2cand.2026-12-10h5 --prep /tmp/nl011-v2prep.2026-12-10h5

# 4) 逐字节一致闸门（清单须已是 26/26，见 C3）
python3 -I docs/execution/nl-011-queue-recovery/nl011-v2-prep-coherence.py \
  /tmp/nl011-v2prep.2026-12-10h5

# 5) 驱动 PLAN（不启动任何东西）
cd /tmp/nl011-v2prep.2026-12-10h5/repo && \
  env NL011_PREP_ROOT=/tmp/nl011-v2prep.2026-12-10h5 \
  node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts

# 6) 闭包负控
node docs/execution/nl-011-queue-recovery/nl011-v2-closure-mutations.mjs --prep /tmp/nl011-v2prep.2026-12-10h5

# 7) 账本读回（只读）——注意实际路径是 round9-evidence/readback.mjs，round10-evidence/ 下没有这个文件
node docs/execution/nl-011-queue-recovery/round9-evidence/readback.mjs <账本路径>
```

**硬停条件：** prep-coherence 出现任何差异；PLAN 非 0；闭包负控非 0；任何写入越出所给根（`judgeRootContainment`）；发现窗口内树被改动；需要 `NL011_ACCEPTANCE_EXECUTE=1`（受控 EXECUTE **不属本票**，且 h4 的那一次已消费）；需要把 `independently_frozen` 写成 `true`（只有独立验收可以写）。

### 4.3 一个 unsigned 候选所需的**确切证据**（**直接**读自 h4 那份 capture 的真实结构）

`nl011-v2-candidate-capture.json` 的顶层与各段字段（h4 实例，`format = narralens.nl011-v2-candidate-capture@1`）：

| 段 | 必填字段 |
|---|---|
| 顶层 | `format`、`written_at` |
| `candidate` | `id`、`base_root`、`built_at`、`migration_id`、`comparison_id`、`comparison_base_revision` |
| 冻结状态 | `independently_frozen`（unsigned 候选**必须**是 `false`）、`frozen_by`（**必须**是 `null`）、`signature_note` |
| `isolated_db` | `candidate.{path,sha256}`、`prepared_copy.{path,sha256}`、`same_bytes`（候选账本与准备副本账本必须**逐字节相同**） |
| `catalog` | 数组，每项 `project_id`、`descriptor`、`descriptor_sha256`、`pinned_sha256`（钉住值与实测值必须相符） |
| `source_manifest` | `path`、`sha256`、`pinned_sha256`、`entries`（检出清单，条目数须记录） |
| `execution_closure` | `path`、`sha256`、`pinned_sha256`、`root`、`entries`、`packages`、`resolutions`、`node`、`resolved_packages[]`（h4 实例：4 623 条 / 103 包 / 104 解析 / node `v22.22.1`） |
| `dependency_tree` | `prepared` 与 `candidate` 各含：`path`、`source`、`materialized`、`is_a_link`、`files`、`bytes`、`links`、`escaping_links`、`broken_links`、`link_inventory_sha256`、`verified`、`replaced.{exists,is_link,is_dir,target}`、`resolution.{package,resolved,inside,error}`、`isolation_verdict.{ok,reasons}`、`coverage_verdict.{ok,reasons}`；另有顶层 `the_prepared_tree_is_a_link`、`the_candidate_tree_is_a_link`、`every_link_stays_inside`、`the_loader_resolves_inside_the_copy`、`the_loader_resolves_to` |
| `roots` | `acceptance_root`、`delivery_root`、`vendor_root`、`production_roots_untouched[]`、`delivery_root_inside_acceptance_root` |
| `runner` | `shim_path`、`shim_sha256`、`pinned_shim_sha256`、`target_path`、`target_sha256`、`prepared_target_path`、`prepared_target_sha256`（垫片必须被钉住；PATH 回答 `claude` 的必须是它） |
| `proof_prepare_read_the_candidate` | `preparation_base_root`、`sheet_base_root`、`same_base_root`、`candidate_id_in_sheet`、`candidate_id_derived_from`、`ledger_sha256_in_preparation`、`ledger_sha256_of_the_candidate`、`ledger_sha256_equal`、`facts_read_from_that_ledger[]` |
| `not_run` | 必须显式记下三件没做的事：EXECUTE（冻结未签，驱动会拒绝启动）、受控 Host/浏览器/媒体/provider、**四生产者争用本身**（「this capture is a candidate and its freeze, not a run」） |
| `old_evidence` | `statement`、`lost_base_root`、`old_evidence_untouched`（既有证据不被覆盖） |

**对 h5 的额外要求（承上）**：`source_manifest.sha256` 与 `execution_closure.sha256` 的**钉住值**必须与**实测值**相等（h4 实例分别为 `c11993a2…`、`cc3076a2…`）；`isolated_db.same_bytes` 必须为 `true`；`not_run` 三条必须齐全；且整份 capture 必须在 §3.2 的 C1 边界**之内**取样。

---

## 5. 声明边界

- 本报告**不**声明 NL-011 PASS、**不**声明 H5 PASS、**不**声明 NL-014 PASS、**不**声明任何阶段 PASS。
- 本报告**不**签独立外审、**不**签冻结、**不**签候选。
- 本报告**不是** h5 candidate：`/tmp/nl011-v2cand.2026-12-10h5` 与 `/tmp/nl011-v2prep.2026-12-10h5` 在本轮结束时**仍不存在**。
- 本报告**没有**跑任何测试 / build / prepare / capture / freeze / sign / EXECUTE / Host / media；**没有**改任何生产字节、测试字节、既有报告或既有证据；**没有** commit / push / stage / reset / stash / clean。
- 本轮对共享树与 h4 基线的比对**只读**；h4 的准备副本、账本、捕获件、证据**一个字节都没动**。
- **继承**的结论（未在本轮重做）：MAIN §62 的 R10 窄审 B0/M0/m1；h3/h4 的受控轮结论与「h4 的 EXECUTE 已消费」；MAIN §57/§61/§75 对 h5 的暂停指令；MAIN §72 对 NL-010 R12 探针线的冻结；MAIN §73 记录的 NL-013 两票 live/working；MAIN §77（23:28 新增）的 NL-010 窄实现独审 **PASS/B0/M0/m3**、NL-013 综合审查 R1 集成结论 **fail**、以及新派的两张 NL-013 票。
- 本轮**直接**测得的四项新事实：(a) R10 回执的字节绑定已过期、当前 NL-011 字节无自己的回执/变异证据（§2.2）；(b) 共享树污染面比 R10 测量时更大（NL-013 字节已进入），且 `created-preview-worker.ts` 已在动（§2.5）；(c) `prep-coherence.py` 的清单比 freeze 的闭包少 7 项（含 R10 唯一新增件），h5 的逐字节闸门在这些文件上是空的（§2.6）；(d) **在本审计进行当中（23:00–23:29）共享树持续被别的 lane 改写**，包含 `MAIN_COORDINATION_NOTES.md` 本身（§2.5）——这使「稳定字节边界」不是一句承诺，而是必须由 MAIN 显式宣布并锁住的可判定事实。
