# NL-011 v2 Host 内受控验收 · 候选冻结与运行闭包（第三轮回执）

2026-12-10。Orca 票 `task_59082a1d0aea` / `ctx_ee4aeaf94de1`，terminal `term_33d3239018aeb799023a59899740db8e`。
仓库 HEAD：`fe665c32c491d2acc526fa4f05d334e58e436841`（分支 `agent-driven/main-a-integration`，**未提交、未推送、未改 main**）。

**本轮只改验收驱动、冻结/准备端、闸门与它们自己的用例，外加新候选的构造与捕获**。**本 lane 未写 `src/`、未写 `contracts/`**（生产代码零改动；检出里 `src/`、`contracts/` 的既有 dirty 改动属用户与并发的 NL-010 等 lane，本 lane 一个字节没碰、也没 reset/stash）。`EXECUTE` 没跑，验收轮的 Host 没启动（只有**候选构造**阶段在候选根内起过一次 classic Host，用完即停），浏览器/媒体/provider 没跑，正式库与正式交付根只读。**没有 GPU、没有浏览器**。

写入范围：`docs/execution/nl-011-queue-recovery/nl011-v2-*`、本回执、`round3-evidence/`，以及 `tests/agent-driven/integration/nl-011-v2-freeze.test.ts`（新）与 `tests/agent-driven/integration/nl-011-v2-host-guards.test.ts`（改）。**未触碰任何 NL-010 工作区文件。**

---

## 1. 复核意见 → 本轮落点

票面原文：`Independent review found BLOCKER=0 MAJOR=2 MINOR=2; do NOT mark independently_frozen and do NOT run EXECUTE.`

| 复核意见 | 本轮落点（可点的位置） |
| --- | --- |
| **MAJOR 1** —— 源清单必须覆盖**实际运行闭包**，而不只是 `src/contracts/选中的夹具`；必须含每一个被用到的 nl011-v2 driver/prepare/guards/verdicts/isolated-host 模块、复制的脚本、`tests/fixtures/fake-runner.mjs` 的**实际可执行目标**、runner shim、lockfile、**精确的依赖运行闭包与 Node 版本**；冻结必须能发现 **prepare 之后**的改动。`node_modules` 若仍是符号链接/共享外部树，就**钉住它实际的不可变包闭包并守住目标不可变**；否则从冻结的 lockfile 物化一个有界隔离安装 | 新增 `docs/execution/nl-011-queue-recovery/nl011-v2-freeze.ts`：**只读**的运行闭包采集器（`collectClosure`）。闭包 = `runtime`（Node 版本 + 可执行路径）、`file`（复制树里每个文件的大小 + SHA256）、`link`（决定"加载哪一份"的每个链接，含 `node_modules` 本身）、`dep`（解析到的包：版本 + 解析路径 + 整棵树摘要 + 文件数）、`depfile`（包内**每一个文件**的大小 + SHA256）、`shim`（shim 本身 + **它 exec 的那个文件**的摘要）。准备端把闭包写成 `<prep>/execution-closure.txt`，输入单钉它的 SHA256；驱动在 **PLAN/EXECUTE 都重算**闭包并逐条比对（`judgeExecutionClosure`），再核**覆盖面**（`judgeClosureCoverage`：19 个必需文件按名、必需包、Node 版本）。`node_modules` 走的是"共享树"这一支：共享树被**逐文件钉死**（3838 条 `depfile`），链接本身被钉住，树一旦移动或任何一个文件变一个字节，闭包就变，驱动就拒绝。见 §2 |
| **MAJOR 2** —— 新的选项 A **不能**被写成"恢复了被删的 /tmp 字节"；必须**新建一个有新身份的候选**，不覆盖旧的 Round E 证据，不签字，并含新的隔离库 SHA、catalog SHA、执行清单、交付/生产根、runner 目标钉、源清单，以及"PREPARE 读的是候选自己的字节"的证明；回执要把旧源标为**丢失**、新源标为**仅候选**、`independently_frozen=false`；不得 EXECUTE | 新增 `nl011-v2-candidate-build.mjs`（**真跑** classic Host 造出三条事实：`migration` 行 `reported`、源工程在迁移基线 revision 2 上**已结算**的比较、`host_media_budget` 一行）与 `nl011-v2-candidate-capture.mjs`（捕获件，见 §3）。候选身份 `nl011-v2-candidate-ca153c8d7090857c` **由基根 + 账本摘要导出**，与旧的已丢失根无关。捕获件写 `independently_frozen: false` / `frozen_by: null`。旧 Round E 证据**未被写**（`round-e-evidence/*` 与 `NL011_ROUND_E_MATERIALIZE_PROXY_RECEIPT.md` 的 mtime 仍是 2026-12-09，本轮一个字节没动）。旧源 `/tmp/nl011-v2run.iwXHIy` 在本回执里**标为丢失**，候选**不是**它的恢复 |
| **MINOR × 2** | **票面只给了计数，没有给出两条 MINOR 的内容**（brief 里没有它们的正文，本 lane 也没有复核报告文件）。本轮**未处理**，如实记为未处理；需要独立复核把两条正文贴回来再排 |
| 票面硬约束：`do NOT mark independently_frozen`、`do NOT run EXECUTE`、`No production code changes`、范围只限 NL011 driver/freeze/prepare 用例与候选构造、不得 GPU/浏览器 | 全部遵守：`independently_frozen=false`（准备端写死，lane 不自签）；**EXECUTE 没跑**（PLAN 停在唯一那道 execute 级门上）；`src/`、`contracts/` 零改动；没有 GPU、没有浏览器 |

---

## 2. MAJOR 1：运行闭包（源清单覆盖什么，怎么发现 prepare 之后的改动）

### 2.1 闭包里到底有什么（实测，来自 `<prep>/execution-closure.txt`）

| 种类 | 条数 | 是什么 |
| --- | --- | --- |
| `runtime` | 1 | Node：`v22.22.1` + `/usr/bin/node`（版本是判据，路径是事实） |
| `file` | 499 | 复制树里每个文件的大小 + SHA256（`src`、`contracts`、`fixtures`、`tests/fixtures`、`docs/agent-driven-v1/cp-a0`、`package.json`、`pnpm-lock.yaml`、`tsconfig.json`、lane 的 15 个脚本与 6 个 `.ts` 模块等） |
| `link` | 176 | 决定"加载哪一份"的每个链接：`<repo>/node_modules` 本身、`node_modules/<pkg>`、`node_modules/@scope/<pkg>`，以及 pnpm 的 `.pnpm/...` 兄弟链接 |
| `dep` | 103 | 解析到的包：**版本 + 解析路径 + 整棵包的树摘要 + 文件数**（103 个名字 / 104 个解析，见 §2.3） |
| `depfile` | 3838 | 包内**每一个文件**的大小 + SHA256 |
| `shim` | 1 | runner shim：`bin/claude` 的摘要 + **它 exec 的那个文件**（`tests/fixtures/fake-runner.mjs`）的摘要 |

必需的 19 个文件**按名**写在 `REQUIRED_CLOSURE_FILES`（`nl011-v2-freeze.ts:55`）：driver / prepare / guards / verdicts / isolated-host / freeze 六个 `.ts` 模块、candidate-build / candidate-capture 两个 `.mjs`、`tsconfig.driver.json`、四个 `nl011-re-e0*` 复制脚本、两个 `nl011-v2run-start-*.sh`、`tests/fixtures/fake-runner.mjs`、`package.json`、`pnpm-lock.yaml`、`tsconfig.json`。准备端把这同一份清单当作**要复制进隔离副本的文件**（`LANE_RUNTIME_FILES`），所以"副本缺文件"与"闭包没提这个文件"是同一个事实、说了两遍。

`node_modules` 这一支的选择：票面给了两支，(a) 钉住共享外部树的**实际不可变包闭包**并守住目标不可变，(b) 从冻结的 lockfile 物化一个有界隔离安装。**本机取的是 (a)**：离线、有界地物化一份完整安装在这台机器上不可行（依赖树 104 个解析、含 `@esbuild/linux-x64` 的平台二进制），而 (a) 的**守卫强度由 §2.2 的四条红变异 + §2.3 的多解析合并**给出。共享树本身**从未被写**（变异 D 只动副本里的**链接**）。

### 2.2 四条红变异（对着**真的准备副本**跑，prepare 之后才改）

`docs/execution/nl-011-queue-recovery/nl011-v2-closure-mutations.mjs --prep /tmp/nl011-v2prep.2026-12-10d` → **exit 0**（四个都被抓到、字节都被还原、PLAN 又变绿）。日志：`round3-evidence/round3-closure-mutations.txt`，证据：`nl011-v2-closure-mutations.json`。

| 变异 | 改了什么 | 驱动的 PLAN 的反应 |
| --- | --- | --- |
| A 驱动 | 副本里的 `nl011-v2-materialize-host-driver.ts` 追加一行注释 | `FAIL [static] the runtime execution closure is the pinned one: the execution closure changed file docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts: 101897 ba458d2a… != 101934 af3ca0f4…` |
| B 夹具 runner | 副本里的 `tests/fixtures/fake-runner.mjs` 追加一行注释 | `… changed file tests/fixtures/fake-runner.mjs: 3146 db4852ec… != 3183 20dba52c…` **且** `… changed shim /tmp/nl011-v2prep.2026-12-10d/bin/claude`（shim 记着它 exec 的那个文件的摘要，所以它也动了） |
| C 依赖 pin | 副本里的 `pnpm-lock.yaml` 追加一行注释 | `… changed file pnpm-lock.yaml: 91148 0947234e… != 91184 0cb91db5…` |
| D 依赖树 | 副本里的 `node_modules` **链接**被换到另一棵树（那棵树里每个包仍能解析，但 `react` 是一份**私有副本**、其中一个文件被改过） | `… changed dep @esbuild/linux-x64: …`、`… changed link node_modules`、**`… changed depfile react:README.md`**（27 条 `depfile` 全部动过）、`… lost link node_modules/react` |

每条变异都：**改 → 跑 PLAN（必须拒绝，且理由要指名道姓）→ 逐字节还原（按摘要验）→ 再跑 PLAN（必须又绿）**。最后那条"又绿"是关键的：它把"冻结抓到了"与"副本坏了"分开。D 的私有树放在 `<prep>/elsewhere-modules`，只含**副本自己的链接**；共享树一个字节没动。

### 2.3 采集器的一处真缺口（本轮修掉）

写 D 的时候发现：采集器**每个解析发一条 `dep`/`depfile` 条目**，而判据用 `Map` 按 `(kind, key)` 建索引 —— **同名同 key 的第二条会把第一条顶掉**。于是一个包被解析到两个地方时（pnpm 的 peer 变体，本树里 `content-type` 就是 `1.0.5` 与 `2.1.0` 两份），**后一条可以掩盖前一条**：改前一份的字节，闭包可能一点不动。

- 修法（`nl011-v2-freeze.ts:315-347`）：**每个包名一条 `dep` 条目，值里带上它的全部解析**（`version\tresolved\ttreeSha\tfiles`，多份用 ` | ` 分隔）；`depfile` 同理，一个文件名的值是它在**每个解析**里的值。任何一个解析里动了任何一个字节，条目就动。
- **红对照**（临时脚本，已删）：同一棵树，改**第一份解析**的 `index.js` —— 修前的采集器 `sees the change: false`（**隐藏**），修后 `sees the change: true`。这条对照证明用例不是"永远绿"。
- **常驻用例**：`tests/agent-driven/integration/nl-011-v2-freeze.test.ts` 的 `a package that is resolved from two places is pinned by both of them`（断言依赖条目含**两段**、且改第一份解析后 `judgeExecutionClosure` 拒绝）。
- **负控**：`nl011-v2-guards-mutations.py` 新增 `closure-drops-the-resolutions-of-a-package` 与 `closure-drops-the-resolution-of-a-file` 两个变异（把合并改回"每个解析一条"）→ 两个都把该用例变红、文件逐字节还原。

### 2.4 单元用例（冻结侧）

`tests/agent-driven/integration/nl-011-v2-freeze.test.ts`（**19 例，全绿**）：采集器**只读**（前后字节相同）、闭包**两次采集逐字节相同**、闭包带驱动/夹具 runner/包/Node、**改了驱动/夹具 runner/依赖/丢了文件/多了文件都被指名道姓地抓到**、空的 pin 是拒绝、覆盖面缺文件/缺包/缺 Node/Node 版本不对都拒绝、shim 的目标**从 shim 里读出来**、shim 没有目标 = `MISSING`、`node_modules` 链接本身是闭包的一部分、候选身份稳定、采集器从不写。**每个否定用例都写明它期待的理由**；理由不符就是用例失败。

---

## 3. MAJOR 2：新候选（不是"恢复被删的字节"）

### 3.1 旧源：丢失，且本轮不假装它回来了

- 旧基根 `/tmp/nl011-v2run.iwXHIy` 随机器重启消失（上一轮已核实 `ls -d` 无输出）。
- 旧的 Round E 证据**没有被本轮写**：`round-e-evidence/*` 与 `NL011_ROUND_E_MATERIALIZE_PROXY_RECEIPT.md` 的 mtime 全是 **2026-12-09**（本轮是 2026-12-10）。
- 新基根 `/tmp/nl011-v2cand.2026-12-10d` 是**新候选**，**不是**旧根的恢复：它的身份 `nl011-v2-candidate-ca153c8d7090857c` = `sha256(基根 + 账本摘要)` 的前 16 位，由**基根与账本**导出；旧的已丢失根不在这个式子里。

### 3.2 候选是怎么造出来的（真跑，不是占位）

`nl011-v2-candidate-build.mjs` → **exit 0**（日志 `round3-evidence/round3-candidate-build.txt`）：把本检出复制进 `<root>/repo`（`src`、`contracts`、`tools`、`fixtures`、`tests/fixtures`、`docs/agent-driven-v1/cp-a0`、`package.json`、`tsconfig.json`、`pnpm-lock.yaml`），`node_modules` **只读链接**到共享树；写 `<root>/bin/claude` 为 `exec node "<repo>/tests/fixtures/fake-runner.mjs" "$@"`（**本地确定性替身，不是凭据、不是网络**）；用**自己的** `NARRALENS_DB_PATH` 起 classic Host（127.0.0.1:39425），跑完**停掉**（SIGTERM，exit 0）。三条事实都是**真产生的**：

- `POST /api/migration/v1/projects/d1-30s/migrate-copy` → HTTP 200，`mig_931124c8cc0346168b47675a7e88f471`（`d1-30s` → `of_d1-30s_4179b536`），state `reported`，`source_revision = 2`；
- `POST /api/projects/d1-30s/proposals`（`base_revision = 2`，`shot-001 [0,300)`，3 个方案）→ HTTP 202，作业 `job_3be618bd914b4f2c997db13e8ec24a93` **结算为 succeeded**，比较 `comparison_f42ddb11_bf70_4d46_b12c_2d002c7e6ad7` 落在该作业的 `provider_receipt_json` 里；
- `host_media_budget` 一行，容量 1。

候选自己的账本：`978ed2af5cbfa66ebe25193e61c6722109872967e77ec896fcaf08e09345b61a`。

### 3.3 捕获件（复核者要签的那张纸；**它不签字**）

`nl011-v2-candidate-capture.mjs` → **exit 0**，写 `nl011-v2-candidate-capture.json`：

| 项 | 值 |
| --- | --- |
| `independently_frozen` | **false** |
| `frozen_by` | **null** |
| 候选 | `nl011-v2-candidate-ca153c8d7090857c`，基根 `/tmp/nl011-v2cand.2026-12-10d` |
| 隔离库 | 候选 `978ed2af…` == 准备副本 `978ed2af…`，`same_bytes: true` |
| catalog | `d1-30s` → 描述符 `9e9c4ecff456c72c08cd2154e6a4994004bed7f0ff735ad947ec573fbb76213c`（钉住的 SHA 与实读 SHA 相同） |
| 源清单 | `/tmp/nl011-v2prep.2026-12-10d/execution-manifest.txt`，454 条，SHA `00027405a889619104fe827dbffca0a487b9261f803ef93d57db07b004942cbd`（钉住 == 实读） |
| 运行闭包 | `ff649aa302e6fb5e645b3ca4300466b4b3e9e0fe25eab56c21a4c5a1bc177235`，4618 条 / 103 包 / 104 解析 / Node `v22.22.1\t/usr/bin/node`（钉住 == 实读） |
| 根 | 接受根 `/tmp/nl011-v2prep.2026-12-10d/runtime`；交付根 `<接受根>/deliveries`（**在**接受根内 = true）；vendor 根只读；两个生产根**未被写** |
| runner 钉 | shim `/tmp/nl011-v2prep.2026-12-10d/bin/claude` = `f248cc96…`；目标 `tests/fixtures/fake-runner.mjs` = `db4852ec…`（候选侧与准备副本侧**同一份**） |
| **PREPARE 读的是候选自己的字节** | `same_base_root: true`；准备证据里的 `ledger_sha256` == 候选账本 SHA（相等）；`candidate_id_in_sheet` 与由"基根 + 账本摘要"导出的 id 一致；读到的事实逐条列出（migration / source project / target project / source_revision 2 / source comparison id / budget 1 行容量 1） |

---

## 4. 交付物与 SHA256

本轮**新增或修改**的文件：

| 文件 | SHA256 |
| --- | --- |
| `docs/execution/nl-011-queue-recovery/nl011-v2-freeze.ts`（**新**，运行闭包采集器） | `0378b89baab21ee9af899af71cd805338a00e9121bd80df7bd0a02ee8311a9ac` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-guards.ts`（改：`source_pin` 增字段、闭包覆盖与 Node 版本门） | `87f976281658db9110ea7bf1335bf3ae00f77768b82bb9ae44df891b5fd3fca5` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts`（改：闭包重算与比对进入 preflight） | `ba458d2a91cfbf53c99da7158b0c9432b9b1b6630a534ef26844452677cd40ee` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts`（改：写闭包清单、钉它、候选身份） | `e2ada857767c1412bb171bafbf23627f30b242846b5ea93983fe303052b5a2f6` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-candidate-build.mjs`（**新**） | `eb66d74f50fe2eccf56d3e10980f22107e267610e5ebafe79e9084db5d2f92c9` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-candidate-capture.mjs`（**新**） | `8c6f4fd35aa688da9d16cfa79221653b82d27bf66ea84f86bedd8869a1297a64` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-candidate-capture.json`（**新**，捕获件） | `3843a8b62640a9bba4bc4298c69d4f93f6a04ccb85a7cb6934b0eb33129d4bbf` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-closure-mutations.mjs`（**新**，四条红变异） | `2b493eb7e65a7c32ce8a66c36a6101e86d85063ba225e782eaf993a4a6471076` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-closure-mutations.json`（**新**，证据） | `bc472cfa74569c2c5979109cdc3bfd6e2b184a6d3c3bbe3be9a39bd79c5decba` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.py`（改：+6 个闭包相关变异） | `263d2560dc2f56558e2b7215dff548d9eaf507f35893842b035dbc5352a098bc` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.json`（证据，**29** 个变异） | `0e0e56480b74396d3f8cdec513afdfb2e65199d44df638afd77df67c3733e631` |
| `docs/execution/nl-011-queue-recovery/tsconfig.driver.json`（改：把 freeze.ts 纳入） | `0ae8d789e61f5e1d24e73aee4001bd7b514364d9182c848c89940df56ceb2b90` |
| `tests/agent-driven/integration/nl-011-v2-freeze.test.ts`（**新**，19 例） | `80f073f8395f7cb25373c2829a31985a566e8f4940bd2d998a3543450e67a659` |
| `tests/agent-driven/integration/nl-011-v2-host-guards.test.ts`（改：fixture 增 `source_pin` 字段） | `b2b6ac93191aaa8dfe877943e45f51042bce1eccfd6cddc394299f262527f674` |

**未改动**（SHA 与上一轮回执一致，便于对照）：`nl011-v2-materialize-host-verdicts.ts` = `75800d17d01f155e221986b867516f5b9178c89c496b19d18a35bf390bcce8ae`；`nl011-v2-isolated-host.ts` = `01656639b7c8d3b085a4faf14b625375ad9b5fb5af83b5e3d9fb1ef4681aa2bd`；`nl011-v2-source-options.json` = `381ec090ec319e898b666ed3c4a42ad6e7cd23a90ac51248c4fcdb282d44e535`；`nl-011-v2-host-verdicts.test.ts` = `e24abd8e5120e2a84ce7a07576af9bd538fc03150a6d2832c4c0f35344d991fa`。

本轮跑出来的证据（`docs/execution/nl-011-queue-recovery/round3-evidence/`）：

| 文件 | SHA256 | 内容 |
| --- | --- | --- |
| `round3-candidate-build.txt` | `57f8240b3b181698e369db1de6323a257cb3b525d52b7d731a7950a6506abc29` | 候选构造全过程（Host 起停、三条事实、账本摘要） |
| `round3-prepare.txt` | `4337e835c484b2866d12fd204f47150ad009af65761059ce661e3e46454fc79e` | 准备端输出（迁移、比较、catalog、预算、候选 id、闭包 4618 条 / 104 解析 / Node v22.22.1） |
| `round3-closure-mutations.txt` | `6fde1e47dfc418cf4d1f2c683c2ba15dab7bb34d21d905fa7354368b8dad4255` | 四条红变异的完整输出（含"每个都被抓到、字节都被还原、PLAN 又变绿"） |
| `round3-candidate-capture.txt` | `4b634254bc39f31e586264398bab6fa71c03564135d5a5e73bb648d7e7cc9922` | 捕获件摘要 |
| `round3-driver-plan.txt` | `2908892e52bfff416fe1b21e2982c35211c067be0959efcec9aba5fdcf18500b` | **PLAN**（`nothing was started`） |
| `round3-tests.txt` | `00c4a662cea4ea67e9e7e3aa2a7224ebde3142e944730ed35fea8359656f7f70` | 三个用例文件的 vitest 输出（56 passed） |
| `round3-tsc-driver.txt` / `round3-tsc-root.txt` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`（两者相同 = 空文件 = 绿） | 两条 tsc 的输出 |

准备根里的产物：

| 文件 | SHA256 |
| --- | --- |
| `/tmp/nl011-v2prep.2026-12-10d/execution-closure.txt` | `ff649aa302e6fb5e645b3ca4300466b4b3e9e0fe25eab56c21a4c5a1bc177235` |
| `/tmp/nl011-v2prep.2026-12-10d/execution-manifest.txt` | `00027405a889619104fe827dbffca0a487b9261f803ef93d57db07b004942cbd` |
| `/tmp/nl011-v2prep.2026-12-10d/acceptance-inputs.json` | `3d7955d03bc820210c9a07de04dd5cff7c6213815997a95efaf41fd3370c45af` |
| `/tmp/nl011-v2prep.2026-12-10d/evidence/preparation.json` | `b0195ecabe36f78b4a762e8a6ee5a2666e1cc236414aa33f820d8131c6ae6b53` |
| `/tmp/nl011-v2cand.2026-12-10d/runtime/host.sqlite`（候选账本） | `978ed2af5cbfa66ebe25193e61c6722109872967e77ec896fcaf08e09345b61a` |
| `/tmp/nl011-v2cand.2026-12-10d/evidence/candidate.json` | `5ea19e342da63fc9171f1012d29762fb49ce57a097f6159dff9d2a3bf5aa6844` |

**正式根只读**（`stat` mtime，与本轮开工前一致，未被写入）：

```
2026-12-08 17:39:35 +0800  /home/administrator/.local/state/narralens-v1-personal-film-001
2026-12-08 15:05:38 +0800  /home/administrator/.local/state/nl010-live-d43749afa54e
```

---

## 5. 命令、退出码与通过数

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `npx tsc -p docs/execution/nl-011-queue-recovery/tsconfig.driver.json --noEmit` | **0** | 驱动 lane 的模块无类型错误 |
| `npx tsc --noEmit`（仓库根） | **0** | 本轮末尾复跑为绿（上一轮那次红在 NL-010 的并发文件，见上一轮回执，本 lane 未触碰） |
| `npx vitest run --config vitest.config.ts tests/agent-driven/integration/nl-011-v2-freeze.test.ts tests/agent-driven/integration/nl-011-v2-host-guards.test.ts tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts` | **0** | **56 passed（19 + 19 + 18）** |
| `python3 docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.py` | **0** | **29 个变异全部把对应用例变红**（每个 exit 1），**全部逐字节还原**（`restored=true`），`failures=[]`。新增 6 个：`execution-closure-always-ok`、`execution-closure-ignores-a-lost-entry`、`closure-coverage-always-ok`、`closure-coverage-ignores-the-node-version`、`closure-drops-the-resolutions-of-a-package`、`closure-drops-the-resolution-of-a-file` |
| `node docs/execution/nl-011-queue-recovery/nl011-v2-candidate-build.mjs --root /tmp/nl011-v2cand.2026-12-10d --port 39425` | **0** | 候选建好（真跑 classic Host；三条事实齐；Host 已停） |
| `NL011_BASE_ROOT=/tmp/nl011-v2cand.2026-12-10d NL011_PREP_ROOT=/tmp/nl011-v2prep.2026-12-10d node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts prepare` | **0** | 准备完成（输入单、清单、闭包、隔离副本） |
| `node docs/execution/nl-011-queue-recovery/nl011-v2-closure-mutations.mjs --prep /tmp/nl011-v2prep.2026-12-10d` | **0** | 四条红变异全被拒、字节全还原、PLAN 又绿 |
| `node docs/execution/nl-011-queue-recovery/nl011-v2-candidate-capture.mjs --candidate /tmp/nl011-v2cand.2026-12-10d --prep /tmp/nl011-v2prep.2026-12-10d` | **0** | 捕获件写好（`independently_frozen=false`） |
| `cd /tmp/nl011-v2prep.2026-12-10d/repo && NL011_PREP_ROOT=/tmp/nl011-v2prep.2026-12-10d node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts`（**PLAN**，未设 `NL011_ACCEPTANCE_EXECUTE`） | **0** | 静态门**全绿**（含 `the runtime execution closure is the pinned one: 4618 entries`、`the runtime execution closure covers what the round runs: 19 files, 1 package(s)`）；**唯一**的 execute 级拒绝是 `FAIL [execute] the source pin is frozen by an independent acceptance` ⇒ `the round would be refused by 1 execute check(s)`；`NL011_ACCEPTANCE_EXECUTE is not set: the round was NOT run. Nothing was started.` |

**失败记录（如实）**：本轮**没有**跑红的用例、命令或类型检查。过程中出现过并已定位的两处**自己的**错误，都不在交付物里：(a) 变异 D 起初用 `rmSync` 换符号链接、且私有树为空 ⇒ 驱动的模块加载直接坏掉，PLAN 因"副本坏了"而红 —— 这不是冻结抓到的，**不作为证据**，改成"私有树能解析每个包 + 一份私有副本"后才成为 §2.2 的 D；(b) 采集器把同名包的两个解析写成两条同 key 条目、被判据的 `Map` 顶掉 ⇒ **这是一处真缺口**，已修（§2.3）并补了红对照与常驻用例。

只跑了这三个相关用例文件；**未跑**全量套件、整仓 `pnpm check`、浏览器用例。

---

## 6. NOT_RUN 与仍然存在的缺口

- **NOT_RUN**：`NL011_ACCEPTANCE_EXECUTE=1` 的真实一轮（**EXECUTE**）；验收轮的 classic/v2 Host 启动（候选构造阶段起过一次 classic Host，那是**候选自己的**，不是这一轮）；浏览器用例；媒体渲染/预览；provider 调用；GPU；整仓全量测试。
- **缺口 1（`independently_frozen` 未签）**：捕获件与输入单都是 `independently_frozen=false` / `frozen_by=null`；驱动在 EXECUTE 模式下会因这道 execute 级门拒绝启动。**这只能由独立验收签**，本 lane 不自签。
- **缺口 2（MINOR × 2 未处理）**：票面只给了计数，没给正文（见 §1）。
- **缺口 3（真实竞争证据仍未产生）**：四路同库竞争的**实跑**证据本轮仍然没有。本轮交付的是**可执行的隔离副本 + 可判定的门 + 一份未签的候选捕获**，不是"跑通了"。
- **缺口 4（共享依赖树仍是共享的）**：票面给的两支里本轮取的是"钉住共享树的不可变包闭包"。它现在**能**发现共享树里的任何改动（3838 条逐文件摘要 + 104 个解析的树摘要 + 链接记录），但它**不能**阻止别的 lane 在两个采集之间改共享树 —— 它只能**发现**。真要做到票面说的"物化一份有界隔离安装"，需要能离线装这份 lockfile 的环境，本机没有。
- **缺口 5（沿用上一轮）**：`created_task` / `created_preview` / `materialize` 三条路径仍没有"已提交租约之后"的 park seam，holder 只能是 `project_creation`；v2 runtime 的空目录问题未变。

---

## 7. 下一条可运行命令

**本轮的可运行状态**：候选 `/tmp/nl011-v2cand.2026-12-10d` 与准备根 `/tmp/nl011-v2prep.2026-12-10d` **仍在**（`/tmp` 下；重启会再丢一次）。独立验收若要复核，按顺序：

```bash
# 1) 只读：重算闭包并与钉住的那份比对（PLAN 不启动任何东西）
cd /tmp/nl011-v2prep.2026-12-10d/repo && NL011_PREP_ROOT=/tmp/nl011-v2prep.2026-12-10d \
  node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts

# 2) 只读：重跑四条红变异（证明 prepare 之后的改动会被抓到）
node docs/execution/nl-011-queue-recovery/nl011-v2-closure-mutations.mjs --prep /tmp/nl011-v2prep.2026-12-10d

# 3) 只读：重生成捕获件（仍写 independently_frozen=false）
node docs/execution/nl-011-queue-recovery/nl011-v2-candidate-capture.mjs \
  --candidate /tmp/nl011-v2cand.2026-12-10d --prep /tmp/nl011-v2prep.2026-12-10d
```

**EXECUTE 只有在独立验收把 `source_pin.independently_frozen` 签成 true 之后**才是允许的：

```bash
cd /tmp/nl011-v2prep.2026-12-10d/repo && NL011_PREP_ROOT=/tmp/nl011-v2prep.2026-12-10d NL011_ACCEPTANCE_EXECUTE=1 \
  node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts
```

复核本轮的门与判据：

```bash
npx vitest run --config vitest.config.ts \
  tests/agent-driven/integration/nl-011-v2-freeze.test.ts \
  tests/agent-driven/integration/nl-011-v2-host-guards.test.ts \
  tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts
python3 docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.py
```

若 `/tmp` 已清空，按 `nl011-v2-candidate-build.mjs` 的用法重建候选，再 `prepare`；**重建出来的是新候选、新身份**，旧候选的字节不必也不该被声称还在。

---

## 8. 声明

本文件是**实施者候选回执**：代码、测试、实际命令与退出码、日志/产物 SHA256、失败与 NOT_RUN 都已如实记录。**本 lane 不自签独立外审，也不自签全阶段 PASS。**

旧源 `/tmp/nl011-v2run.iwXHIy` **丢失**；本轮的基根是**新候选**（`nl011-v2-candidate-ca153c8d7090857c`），**不是**旧字节的恢复，旧的 Round E 证据未被写。`independently_frozen` 仍为 **false**、签名人仍为 **null**，**EXECUTE 没有跑**。本轮的任何模块都**没有**被未参与者复核过；MAJOR 1 与 MAJOR 2 已有可点的落点与红证据，但**「可判定的门」不等于「跑通」**：真实一轮尚未产生竞争证据，MINOR 两条因票面未给正文而未处理。
