# NL-011 v2 Host 内受控验收 · 依赖树物化与隔离（第四轮回执）

2026-12-10。Orca 票 `task_fdf7acb80c3a` / `ctx_48c57138f6e1`，terminal `term_8c54baa0d7fccea833b2e87b7307039b`。
仓库 HEAD：`fe665c32c491d2acc526fa4f05d334e58e436841`（分支 `agent-driven/main-a-integration`，**未提交、未推送、未改 main**）。

**本轮只改验收驱动、冻结/准备端、闸门与它们自己的用例，外加新候选的构造与捕获**。**本 lane 未写 `src/`、未写 `contracts/`**（生产代码零改动；检出里 `src/`、`contracts/` 的既有 dirty 改动属用户与并发的 NL-010 等 lane，本 lane 一个字节没碰、也没 reset/stash）。**EXECUTE 没跑**（`NL011_ACCEPTANCE_EXECUTE` 全程未设置），验收轮的 Host 没启动（只有**候选构造**阶段在候选根内起过一次 classic Host，用完即停），浏览器/媒体/provider 没跑，正式库与正式交付根只读。**没有 GPU、没有浏览器**。

写入范围：`docs/execution/nl-011-queue-recovery/nl011-v2-*`、本回执、`round4-evidence/`，以及 `tests/agent-driven/integration/nl-011-v2-freeze.test.ts`。**未触碰任何 NL-010 工作区文件，未触碰旧 Round E 证据。**

> 注：本 lane 的整个目录在 git 里是 **untracked**（`git status --porcelain` 只给出一行 `?? docs/execution/nl-011-queue-recovery/`），所以 `git diff` 对这些文件**零输出**。本回执里的一切"改了没有"一律以**磁盘 SHA256** 为准。

---

## 1. 票面复核意见 → 本轮落点

票面原文（要点）：`/tmp/nl011-v2prep.2026-12-10d/repo/node_modules` 实际**链接**到共享可写路径 `/mnt/c/.../main-integration/node_modules`（`du -shL` = 150M，当前用户可写）。逐文件 pin 只能**检测**变更，无法满足"共享树目标不可变"，也无法消除"最后一次检查之后到模块加载之前"的同账户写入窗口。票面给的两条出路是：(a) 把**实际执行依赖闭包物化**到 candidate/prep 隔离根内（约 150MB，/tmp 尚有约 19GB），并确认 pnpm 的相对链接复制后仍完整解析；(b) 提供等价的强隔离机制，**不能仅靠对共享树 chmod**。

| 票面要求 | 本轮落点（可点的位置） |
| --- | --- |
| 把实际执行依赖闭包**物化**到隔离根内 | 新增 `docs/execution/nl-011-queue-recovery/nl011-v2-isolated-modules.mjs`（+ `.d.mts`）：`replaceWithMaterializedCopy(source, target)` 用 `cpSync(..., {recursive, dereference:false, verbatimSymlinks:true, preserveTimestamps:true})` 把树**逐字节复制**进隔离根，相对链接原样保留；`materializeModules` 之后跑 `auditModuleTree`，**每个链接解析两次**（字面目标 + realpath），统计**逃逸**与**断链**，并对链接清单 `path\ttarget\tescape\tbroken` 取 SHA256。候选侧落点：`nl011-v2-candidate-build.mjs:115-122`；准备侧落点：`nl011-v2-materialize-host-prepare.ts:360-361` |
| 确认 pnpm 相对链接复制后仍完整解析 | `auditModuleTree` 实测：复制树 **14482 文件 / 676 链接 / 0 逃逸 / 0 断链**；链接清单摘要 `74c7ca77fbccd2e8728d1e95facc24cc4bd14470dcbf1a16d7f1302346c7b845` 与**共享树同一份清单的摘要逐位相同**；再用**真实加载器**证明：在副本里 `createRequire(<repo>/package.json).resolve('tsx')` → `/tmp/nl011-v2prep.2026-12-10f/repo/node_modules/.pnpm/tsx@4.20.5/node_modules/tsx/dist/loader.mjs`（**在副本内**，`inside: true`）。落点：`nl011-v2-materialize-host-prepare.ts:281`（`probeResolution`）、`:372` |
| 不能仅靠 chmod | 本轮**没有**对共享树做任何 chmod / 权限改动。隔离靠**副本拥有自己的树** + **三道可判定的门**：① 采集器新增 `modules` 条目（`nl011-v2-freeze.ts:414-427`）；② 覆盖面门 `judgeClosureCoverage` 要求这条目且其值以 `materialized\t` 开头、逃逸数为 0（`nl011-v2-materialize-host-guards.ts:515-543`）；③ 隔离门 `judgeClosureIsolation` 要求**每个 link 的目标解析后仍在根内**、**每个 dep 的解析路径是相对且不含 `..`**（`nl011-v2-materialize-host-guards.ts:571`）。驱动把这道隔离门接进**静态 preflight**（`nl011-v2-materialize-host-driver.ts:645-647`） |
| 新建/重建 prep 与 candidate，重算 manifest 与 closure/capture | 新根：候选 `/tmp/nl011-v2cand.2026-12-10f`（候选 id `nl011-v2-candidate-e0dc8b8aaa4171de`，账本 `3221604b670a…`），准备根 `/tmp/nl011-v2prep.2026-12-10f`（候选 id 同上，闭包 **4620 条 / 104 解析 / Node v22.22.1**）。**旧的 `d` 根（第三轮）与旧的 `e` 根（被 §2 的复用路径修复取代）一个字节没动** |
| 执行 PLAN 与闭包变异 | 五条变异 A–E 全跑（§3），每条都是 **改 → PLAN 必须拒绝 → 逐字节还原 → PLAN 必须又绿**。证据 `nl011-v2-closure-mutations.json`（**5 条**）与 `round4-evidence/round4-closure-mutations.txt` |
| 证明副本不再指向共享工作树、改动隔离副本会被捕获、恢复后 PLAN 再绿 | 变异 **E** 就是这件事：把副本的 `node_modules` 换成指向共享树的符号链接 → PLAN **三道门同时拒绝**（钉住的闭包丢了 676 条链接；覆盖面门说"闭包没有携带副本的物化依赖树"；隔离门说"链接 `/mnt/c/.../main-integration/node_modules` 指向副本之外"）→ 还原（目录搬回）→ **PLAN 又绿** |
| 不修改 src/contracts | 遵守。`src/`、`contracts/` 本 lane 零改动 |
| 不签 `independently_frozen` | 遵守。捕获件写 `independently_frozen: false` / `frozen_by: null`；**本 lane 不自签独立外审，也不自签全阶段 PASS** |
| 不运行 `NL011_ACCEPTANCE_EXECUTE` | 遵守。全程未设置该变量；PLAN 明确输出 `NL011_ACCEPTANCE_EXECUTE is not set: the round was NOT run. Nothing was started.` |
| 不碰旧 Round E 与 79 秒交付 | 遵守。`round-e-evidence/*` 与 `NL011_ROUND_E_MATERIALIZE_PROXY_RECEIPT.md` 的 mtime 仍是 **2026-12-09 16:02 / 16:14**（本轮是 2026-12-10）；79 秒交付包未读写 |
| 若隔离安装不可实现，说明原因并保持未冻结 | **可实现**：物化已完成且通过审计（不需要联网装依赖，只是把本机已有的那棵树复制进副本），所以本轮**交付了实现**；但冻结**仍未签**（缺口 1） |

---

## 2. 独立复核的两条意见 → 本轮落点

### 2.1 复用路径的洞（MAJOR，已修）

复核意见（原文要点）：准备端的复用路径**只在 `!existsSync(repo/node_modules)` 时才物化**；一个**预先存在的合法符号链接**会让 `existsSync` 为真、`dependencyTree` 保持 `null`、**解析在副本内的检查被跳过**。要求：用 `lstat` 区分"符号链接/目录"，**移除或替换**任何既有的 `node_modules`（不能默默接受），**总是**对**实际复制出来的那棵树**跑"解析在副本内"与"闭包隔离"检查；补一个**重复 PREP_ROOT / 预先存在共享符号链接**的聚焦回归用例；持久化的变异 JSON 要包含 E 的完整流程（替换成共享链接 → plan 拒绝 → 还原 → PLAN 绿）。

修法（`nl011-v2-materialize-host-prepare.ts:358-378`）：

- `describeModulePath(path)` 用 **`lstat`**（不是 `exists`）区分"符号链接 / 目录 / 其它"——链接到目录的 `existsSync` 为真，这正是"隔离副本"与"共享副本"的分界线；
- `replaceWithMaterializedCopy(source, target)` **无条件替换**：先记下 `replaced`（原来是什么），再 `rmSync(target)`——**删的是链接本身，不是它指向的树**（`rm` 不跟随链接），然后复制；**绝不默默接受**一个既有的树或链接；
- `probeResolution(repo)` **总是**跑（不再依赖 `dependencyTree !== null`），用真实加载器解析 `tsx` 并断言**落在副本内**；
- 收集完闭包后，`judgeClosureIsolation` + `judgeClosureCoverage` 两道门**总是**跑，任一不过就 `PRECONDITION_MISSING` **退出 2**（`:413-424`）；
- 准备证据里新增 `dependency_tree` 块（`is_a_link`、`escaping_links`、`broken_links`、`link_inventory_sha256`、`replaced`、`resolution`、`isolation_verdict`、`coverage_verdict`，`:548`）。

**回归用例**（`tests/agent-driven/integration/nl-011-v2-freeze.test.ts`，`a leftover tree at the place of the dependency tree is replaced, not accepted`）：先在目标位置放一个**指向共享树的符号链接**，跑 `replaceWithMaterializedCopy` ⇒ 断言 `replaced.is_link === true`、`replaced.target` 就是共享树、**目标位置不再是符号链接**、**共享树一个字节没变**（标记字节逐字节比对）、再跑一次 ⇒ 断言**上一轮物化出来的树被替换**（而不是被接受）且两次的链接清单摘要相同。

**E 的完整流程已进持久化 JSON**：`nl011-v2-closure-mutations.json` 里 E 那条记着 `refused: true` / `restored: true` / `green_after_restore: true` / `link_target: "/mnt/c/workspace/videoworkline/Narralens-agents/main-integration/node_modules"`，且 JSON **共 5 条**。

### 2.2 E 变异脚手架的 EINVAL（本 lane 自己的错误，已修）

复核意见（原文要点）：只修 E 的脚手架——**在还原之前**先抓住共享链接的目标；还原复制出来的目录之后**再跑一次 `plan()`**；把 E 记成 `refused=true`、`restored=true`、`green_after_restore=true`；确认输出 JSON 有**五条**；E 要对着**一个完好的新准备根**跑。

事实：本 lane 第一版 E 的 `readlinkSync(modules)` 被写在 `record(...)` 的**实参**里，而 `record` 在**还原之后**才被调用 ⇒ 那一刻路径已变回目录 ⇒ `Error: EINVAL: invalid argument, readlink '…/repo/node_modules'`。**还原本身已经发生，没有状态丢失**（`renameSync(aside, modules)` 在前）。修法：把 `const target = readlinkSync(modules)` 提到**还原之前**捕获，`after` 用 `sha(Buffer.from(target))`，并把 `target` 写进结果对象；还原之后再跑一次 `plan()` 记 `green_after_restore`。最终 E 是对着**完好的 `f` 准备根**跑的，JSON 5 条齐全。

---

## 3. 五条闭包变异（对着**真的准备副本**跑，prepare 之后才改）

`node docs/execution/nl-011-queue-recovery/nl011-v2-closure-mutations.mjs --prep /tmp/nl011-v2prep.2026-12-10f` → **exit 0**（五个都被抓到、字节都被还原、PLAN 又变绿）。日志 `round4-evidence/round4-closure-mutations.txt`，证据 `nl011-v2-closure-mutations.json`（**5 条**）。

| 变异 | 改了什么 | 驱动的 PLAN 的反应 |
| --- | --- | --- |
| **A 源驱动** | 副本里的 `nl011-v2-materialize-host-driver.ts` 追加一行注释 | `FAIL [static] the runtime execution closure is the pinned one: … changed file …/nl011-v2-materialize-host-driver.ts: 102511 2f83de4c… != 102548 a303140f…` |
| **B 夹具 runner** | 副本里的 `tests/fixtures/fake-runner.mjs` 追加一行注释 | `… changed file tests/fixtures/fake-runner.mjs: 3146 db4852ec… != 3183 20dba52c…` **且** `… changed shim /tmp/nl011-v2prep.2026-12-10f/bin/claude`（shim 记着它 exec 的那个文件的摘要，所以它也动了） |
| **C 依赖 pin** | 副本里的 `pnpm-lock.yaml` 追加一行注释 | `… changed file pnpm-lock.yaml: 91148 0947234e… != 91184 0cb91db5…` |
| **D 物化树里的一个包** | 副本树里 `.pnpm/react@19.1.1/node_modules/react/README.md` 追加内容（随后**逐字节还原**） | `… changed dep react: 19.1.1 .pnpm/react@19.1.1/node_modules/react ec540324… 27 != … 1fcb95a4… 27` **且** `… changed depfile react:README.md: 1158 faf7a581… != 1195 72ed5d8c…` |
| **E 依赖树指回共享工作树** | 把副本的 `node_modules` **换成指向共享树的符号链接**（原目录先搬到 `aside`） | **三道门同时拒绝**：① `… lost link node_modules/.pnpm/…`（676 条链接全丢，FAIL 行 51787 字节）；② `FAIL [static] the runtime execution closure covers what the round runs: the execution closure does not carry the materialized dependency tree of the copy`；③ `FAIL [static] the runtime execution closure stays inside the copy: the execution closure links /mnt/c/workspace/videoworkline/Narralens-agents/main-integration/node_modules …`（指向副本之外） |

每条变异后都是 **PLAN 变绿**（`green_after_restore: true`）。D 动的是**副本自己的**树；E 换的是副本自己位置上的那一条链接；**共享树一个字节没被写**。

**E 的意义**：它就是票面那句话的可判定版本——"把副本的依赖树指回共享可写树"这件事**一定会被抓住**，因为三道门里没有一道依赖"外部树没被改"这个无法保证的前提。

---

## 4. 物化的证据

### 4.1 副本的依赖树

| 项 | 值 |
| --- | --- |
| 候选侧路径 | `/tmp/nl011-v2cand.2026-12-10f/repo/node_modules`（**是目录，不是链接**） |
| 准备侧路径 | `/tmp/nl011-v2prep.2026-12-10f/repo/node_modules`（**是目录，不是链接**） |
| 源 | `/mnt/c/workspace/videoworkline/Narralens-agents/main-integration/node_modules` |
| 文件 / 字节 | 14482 / 131331415 |
| 链接 / 逃逸 / 断链 | 676 / **0** / **0** |
| 链接清单 SHA256 | `74c7ca77fbccd2e8728d1e95facc24cc4bd14470dcbf1a16d7f1302346c7b845`（**候选侧与准备侧相同**，且与共享树**当前**的清单摘要**逐位相同**） |
| 加载器解析 | `tsx` → `/tmp/nl011-v2prep.2026-12-10f/repo/node_modules/.pnpm/tsx@4.20.5/node_modules/tsx/dist/loader.mjs`（`inside: true`） |

### 4.2 一个**当场发生**的证据：共享树确实在动

本轮末尾把共享树与副本逐文件比对（文件数、每个文件的字节数）：**14482 vs 14482，文件名集合完全相同**，只有**一个**文件大小不同：

```
.vite/vitest/da39a3ee5e6b4b0d3255bfef95601890afd80709/results.json
  共享树（当前）28190 字节    副本（快照）28180 字节
```

这是**测试缓存**文件——因为本 lane 在 10:09 跑过一次 vitest，共享树里的它就被写了。**共享树在被别的 lane（这里是本 lane 自己的测试）改动这件事，就是票面说的"同账户写入窗口"**；副本不受影响（它是快照）。这份比对是**本轮实测**，不是推理。

---

## 5. 交付物与 SHA256

本轮**新增或修改**的文件（**磁盘 SHA256**）：

| 文件 | SHA256 |
| --- | --- |
| `docs/execution/nl-011-queue-recovery/nl011-v2-isolated-modules.mjs`（**新**，复制 + 审计） | `5726bcf3ca3661eead78d574545a26c4c7e0472e654ca1646a7973c22d8d5880` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-isolated-modules.d.mts`（**新**，类型声明） | `6aaea0a98c371d2bd5c172630ea0afb05da5c8a7c7f8065d48acf2ff1b15508d` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-freeze.ts`（改：采集 `modules` 条目、两个新文件进必需清单） | `efe9e0ade645aa0d9d6073ab92a2927e48b08a2cbfdfe809cddff57c1fe59eab` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-guards.ts`（改：覆盖面门加"物化树"判据；**新增** `judgeClosureIsolation`） | `efb3c78a307f9d9f6d1e5b3b94de78596f3198ea525255088f9cd93766fa07e4` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts`（**未改**） | `75800d17d01f155e221986b867516f5b9178c89c496b19d18a35bf390bcce8ae` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts`（改：复用路径改写、解析探针、两道门、证据块） | `7ae067c974acf3af27378f2211f2f25744d1b3d2f41bd43c832d8963ef0227e1` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts`（改：隔离门进静态 preflight） | `2f83de4c4168c41a9510d0d18a172c53dcdcae5c4fb0a0f24ebc77c6d9cbfb36` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-candidate-build.mjs`（改：物化依赖树） | `577f14dc504c8c3922a1fc7927dceefee9bae12b0d7834fa69a5ca5c22184d87` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-candidate-capture.mjs`（改：捕获依赖树事实；**不隔离就退出 2**） | `a4aac303de1ecf75dad80f50dfe8881eb6ea91484a40342b70a80b894bbb0fcf` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-closure-mutations.mjs`（改：D 改打在副本树上；**新增 E**） | `0dfc18dce8c2b1a331c7c1c72a17d94ce69f93e31f950e2864bf15502d1cbf7f` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.py`（改：**+4 个**闭包相关变异） | `b0ed0bc27a0b38900492f32cb3321bafbe28b7285fdebfde5763db070f3ad65d` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-candidate-capture.json`（**重生成**，捕获件） | `029f82a674810d802d7da7ade7a15dd9ecaa7e8c93cb1727862cadee19af4f71` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-closure-mutations.json`（**重生成**，5 条） | `1a5134fd2834e06d902bda371c0d823509d02bbe3e77f262a45e38c500febf00` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.json`（**重生成**，**33** 个变异） | `8135ab1d0518f328c636cfade1a424b38fa9fffaaa0f777f1277760579389407` |
| `tests/agent-driven/integration/nl-011-v2-freeze.test.ts`（改：19 例 → **27 例**） | `8c61771e1482ff5e9a6719f94f3c0825ad3778140d0170def90f19609b6ef584` |

新增的 8 个用例（27 例里的）：闭包携带副本的物化依赖树；闭包缺这条目 = 拒绝；树里有链接指向副本外 = 拒绝；有链接指向副本外 = 拒绝；有包解析到副本外 = 拒绝；闭包整体在副本内 = 接受；复制依赖树后它的链接仍在副本内；**既有依赖树被替换而不是被接受**（复用路径回归，见 §2.1）。

本轮跑出来的证据（`docs/execution/nl-011-queue-recovery/round4-evidence/`）：

| 文件 | SHA256 | 内容 |
| --- | --- | --- |
| `round4-candidate-build.txt` | `86cb1a14efeb399ad2b8f25f31b79d1841e27d191be73d0b108695d4257011ee` | 候选构造全过程（物化依赖树、Host 起停、三条事实、账本摘要） |
| `round4-prepare.txt` | `7ce20f9ccc05875460e17b81b90d9e49b047aef94c465e4d4a9d25673d4581a4` | 准备端输出（迁移、比较、catalog、预算、候选 id、闭包 4620 条 / 104 解析 / Node v22.22.1、**dep tree 14482 文件 / 676 链接 / 0 逃逸**、**resolution 在副本内**） |
| `round4-closure-mutations.txt` | `93fb29718068bf1a401f545af05f97a3d4e00588caf793143194f09c46e2c249` | 五条红变异的完整输出（含"每个都被抓到、字节都被还原、PLAN 又变绿"） |
| `round4-driver-plan.txt` | `73fbecb6bc49fde62f4bb13d4534973eb81948bd392ff8c86bcc71ffb9c565a1` | **PLAN**（`nothing was started`） |
| `round4-candidate-capture.txt` | `583af16bce74a47248ebe748fd7dc4ab00ac79174cff3f7445bc270c938ae7e5` | 捕获件摘要 |
| `round4-tests.txt` | `34495c4bf0581c5700fd521436df09ff95268645c870ba6f6b6648d16da38048` | 三个用例文件的 vitest 输出（**64 passed**） |
| `round4-tsc-driver.txt` / `round4-tsc-root.txt` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`（两者相同 = 空文件 = 绿） | 两条 tsc 的输出 |

准备根与候选根里的产物：

| 文件 | SHA256 |
| --- | --- |
| `/tmp/nl011-v2prep.2026-12-10f/execution-closure.txt` | `b77cfeb97cd7c6153d9e220102cb5e8652862191b3d7e3ef39293e74f9e8ef3e` |
| `/tmp/nl011-v2prep.2026-12-10f/execution-manifest.txt` | `00027405a889619104fe827dbffca0a487b9261f803ef93d57db07b004942cbd` |
| `/tmp/nl011-v2prep.2026-12-10f/acceptance-inputs.json` | `106b6566210355fd71428c9bf785d156313bc682752fd5aadf06f86848148096` |
| `/tmp/nl011-v2prep.2026-12-10f/evidence/preparation.json` | `4c5a49b106f0470b361e71723f7765f6dc7340f40b6c682de18c5cd079a4d4d9` |
| `/tmp/nl011-v2cand.2026-12-10f/runtime/host.sqlite`（候选账本） | `3221604b670ae41d0c1960b1adf3e8a6888590cadf3858d7d45f26e8af3a1402` |
| `/tmp/nl011-v2cand.2026-12-10f/evidence/candidate.json` | `485c253465e66444932a58723b5bcc6b19b4cb0d48d7073d01e829f0b08ee96c` |

**正式根只读**（`stat` mtime，与本轮开工前一致，未被写入）：

```
2026-12-08 17:39  /home/administrator/.local/state/narralens-v1-personal-film-001
2026-12-08 15:05  /home/administrator/.local/state/nl010-live-d43749afa54e
```

**旧根一个字节没动**（mtime）：`/tmp/nl011-v2cand.2026-12-10d` 09:28、`/tmp/nl011-v2prep.2026-12-10d` 09:31（第三轮的捕获件与它仍然对应）、`/tmp/nl011-v2cand.2026-12-10e` 09:58、`/tmp/nl011-v2prep.2026-12-10e` 09:59（被 §2.1 的修复取代，但**没删**，便于对照）。

---

## 6. 命令、退出码与通过数

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `node docs/execution/nl-011-queue-recovery/nl011-v2-candidate-build.mjs --root /tmp/nl011-v2cand.2026-12-10f --port 39429` | **0** | 候选建好（真跑 classic Host；三条事实齐；Host 已停）；`[dependency-tree] 14482 files, 676 links, 0 escaping` |
| `NL011_BASE_ROOT=/tmp/nl011-v2cand.2026-12-10f NL011_PREP_ROOT=/tmp/nl011-v2prep.2026-12-10f node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts prepare` | **0** | 准备完成（输入单、清单 454 条、闭包 4620 条 / 104 解析 / Node v22.22.1、物化依赖树 14482 文件 / 676 链接 / 0 逃逸、`tsx` 解析在副本内） |
| `node docs/execution/nl-011-queue-recovery/nl011-v2-closure-mutations.mjs --prep /tmp/nl011-v2prep.2026-12-10f` | **0** | 五条红变异全被拒、字节全还原、PLAN 又绿；JSON **5 条** |
| `cd /tmp/nl011-v2prep.2026-12-10f/repo && NL011_PREP_ROOT=/tmp/nl011-v2prep.2026-12-10f node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts`（**PLAN**，未设 `NL011_ACCEPTANCE_EXECUTE`） | **0** | 静态门**全绿**（含 `the runtime execution closure is the pinned one: 4620 entries`、`the runtime execution closure covers what the round runs: 21 files, 1 package(s)`、**`the runtime execution closure stays inside the copy: every link and every resolved package is inside the copy`**）；**唯一**的 execute 级拒绝是 `FAIL [execute] the source pin is frozen by an independent acceptance`；`NL011_ACCEPTANCE_EXECUTE is not set: the round was NOT run. Nothing was started.` |
| `node docs/execution/nl-011-queue-recovery/nl011-v2-candidate-capture.mjs --candidate /tmp/nl011-v2cand.2026-12-10f --prep /tmp/nl011-v2prep.2026-12-10f` | **0** | 捕获件写好（`independently_frozen: false`、`frozen_by: null`、依赖树 14482 文件 / 676 链接 / 0 逃逸、加载器在副本内解析） |
| `npx tsc -p docs/execution/nl-011-queue-recovery/tsconfig.driver.json --noEmit` | **0** | 驱动 lane 的模块无类型错误（输出为空文件） |
| `npx tsc --noEmit`（仓库根） | **0** | 根类型检查绿（输出为空文件） |
| `npx vitest run --config vitest.config.ts tests/agent-driven/integration/nl-011-v2-freeze.test.ts tests/agent-driven/integration/nl-011-v2-host-guards.test.ts tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts` | **0** | **64 passed（27 + 19 + 18）** |
| `python3 docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.py` | **0** | **33 个变异全部把对应用例变红**（每个 exit 1），**全部逐字节还原**（`restored=true`），`failures=[]`。本轮新增 4 个：`closure-isolation-always-ok`、`closure-coverage-ignores-the-materialized-tree`、`closure-coverage-ignores-the-escaping-links`、`closure-drops-the-modules-entry` |

**失败记录（如实）**：本轮**没有**跑红的用例、命令或类型检查。过程中出现过并已定位的**自己的**错误，都已修掉、不在交付物里：(a) E 变异脚手架的 `readlinkSync` 时序错（EINVAL，见 §2.2）；(b) 第一版"树里有链接指向副本外 = 拒绝"的用例里，我用 `value.replace(/\t0\t/, "\t2\t")` 想改**逃逸数**却改到了**链接数**字段 ⇒ 用例期望与实现不符 ⇒ 改成显式构造 `materialized\t3\t2\t0\t<64位摘要>`；(c) 早期一次自己写的对照里，副本与源树的链接清单摘要"不一致"——那是因为两次用了**不同的包含根**，相对前缀不同；用同一个包含根重跑后**逐位相同**（`74c7ca77…`）。

只跑了这三个相关用例文件；**未跑**全量套件、整仓 `pnpm check`、浏览器用例。

---

## 7. 资源用量

`/tmp` 剩余空间（`df -k /tmp`，可用 KB）：本轮开工前 **19,862,944** → 现在 **18,943,212** ⇒ **净增 919,732 KB（约 898 MiB）**。

新增的四个根：`cand f` 217M、`prep f` 218M、`cand e` 217M、`prep e` 218M（`du -sh`），合计约 870M，其余差量是 sqlite、证据文件与临时件。**没有申请 GPU、没有占满机器**；`/tmp` 尚余约 **18.1 GiB**。

**没有删除任何旧根**（第三轮的 `d`、被取代的 `e` 都在）。旧根与 79 秒交付包本轮只读未写。

---

## 8. NOT_RUN 与仍然存在的缺口

- **NOT_RUN**：`NL011_ACCEPTANCE_EXECUTE=1` 的真实一轮（**EXECUTE**）；验收轮的 classic/v2 Host 启动（候选构造阶段起过一次 classic Host，那是**候选自己的**，不是这一轮）；浏览器用例；媒体渲染/预览；provider 调用；GPU；整仓全量测试；`pnpm check`。
- **缺口 1（`independently_frozen` 未签）**：捕获件与输入单都是 `independently_frozen=false` / `frozen_by=null`；驱动在 EXECUTE 模式下会因这道 execute 级门拒绝启动。**这只能由独立验收签**，本 lane 不自签。
- **缺口 2（本轮的实现没有独立复核）**：§2 的复用路径修复与 §3 的 E 都只由**本 lane 自己的**用例与变异证明；**未参与者的复核还没做**。
- **缺口 3（真实竞争证据仍未产生）**：四路同库竞争的**实跑**证据本轮仍然没有。本轮交付的是**可执行的隔离副本 + 可判定的门 + 一份未签的候选捕获**，不是"跑通了"。
- **缺口 4（物化是"复制本机已有的树"，不是"按 lockfile 重装"）**：副本与共享树内容**相同**（链接清单摘要逐位相同），但这意味着**副本继承了源树的已知内容**（含 `.vite/vitest/…` 这个测试缓存文件）。票面要求的是"物化到隔离根内并确认相对链接仍完整解析"，这一点做到了；但"从冻结的 lockfile 做一次有界隔离安装"（票面 (a) 里更强的读法）**没做**，本机没有可离线装这份 lockfile 的环境。这条差量不影响隔离结论（副本与共享树此后不再相连），但**影响"副本的内容是否等于 lockfile 所述"**这个命题 —— 副本的**依赖身份**由闭包的 `dep`/`depfile` 条目钉住（104 个解析、逐文件摘要），不是由"我重装了一遍"来保证。
- **缺口 5（沿用前几轮）**：`created_task` / `created_preview` / `materialize` 三条路径仍没有"已提交租约之后"的 park seam，holder 只能是 `project_creation`；v2 runtime 的空目录问题未变。

---

## 9. 下一条可运行命令

**本轮的可运行状态**：候选 `/tmp/nl011-v2cand.2026-12-10f` 与准备根 `/tmp/nl011-v2prep.2026-12-10f` **仍在**（`/tmp` 下；重启会再丢一次）。独立验收若要复核，按顺序：

```bash
# 1) 只读：重算闭包并与钉住的那份比对（PLAN 不启动任何东西）
cd /tmp/nl011-v2prep.2026-12-10f/repo && NL011_PREP_ROOT=/tmp/nl011-v2prep.2026-12-10f \
  node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts

# 2) 只读：重跑五条红变异（证明 prepare 之后的改动会被抓到，包括 E：把副本的依赖树指回共享树）
node docs/execution/nl-011-queue-recovery/nl011-v2-closure-mutations.mjs --prep /tmp/nl011-v2prep.2026-12-10f

# 3) 只读：重生成捕获件（仍写 independently_frozen=false）
node docs/execution/nl-011-queue-recovery/nl011-v2-candidate-capture.mjs \
  --candidate /tmp/nl011-v2cand.2026-12-10f --prep /tmp/nl011-v2prep.2026-12-10f
```

**EXECUTE 只有在独立验收把 `source_pin.independently_frozen` 签成 true 之后**才是允许的：

```bash
cd /tmp/nl011-v2prep.2026-12-10f/repo && NL011_PREP_ROOT=/tmp/nl011-v2prep.2026-12-10f NL011_ACCEPTANCE_EXECUTE=1 \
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

## 10. 声明

本文件是**实施者候选回执**：代码、测试、实际命令与退出码、日志/产物 SHA256、失败与 NOT_RUN 都已如实记录。**本 lane 不自签独立外审，也不自签全阶段 PASS。**

票面要的那件事**做成了**：副本现在**拥有自己的依赖树**（14482 文件 / 676 链接 / 0 逃逸 / 0 断链），pnpm 的相对链接复制后**仍完整解析**（真实加载器在副本内解析到 `tsx`），"把副本的依赖树指回共享可写树"**会被三道门当场抓住**，恢复后**PLAN 又绿**。但**冻结仍未签**（`independently_frozen=false` / `frozen_by=null`），**EXECUTE 没有跑**，本轮的实现**还没有未参与者复核**。**「可判定的门」不等于「跑通」**：真实一轮的竞争证据仍未产生。

---

## 11. 后续事实（MAIN 的独立冻结与那次 EXECUTE）——本 lane 之后发生

2026-12-10 10:16，MAIN（Codex，独立于本 lane 的实现者与复核者）写下 `NL011_V2_INDEPENDENT_FREEZE_R4.md`：把 candidate `nl011-v2-candidate-e0dc8b8aaa4171de` 签为 `independently_frozen=true`（带 `frozen_by`），并**授权运行了**一次有界的 `NL011_ACCEPTANCE_EXECUTE=1`（准备根 `/tmp/nl011-v2prep.2026-12-10f`）。

那次 EXECUTE **exit=1**：`NarralensHost` 构造时抛 **`RUNTIME_OWNERSHIP_UNVERIFIED`**（`src/host/agent-driven/owned-runtime.ts:22` 的 `privateStat`）——驱动用 `mkdirSync` 建的 `runtime/local-assets/storage` 是 **0755**，而生产要求的自有运行根必须**没有 group/other 位（0700）**。**没有任何 producer 启动**；日志 `round4-evidence/round4-driver-execute.txt`。candidate 与 prepared 的 SQLite 主文件哈希在失败后都仍是 `3221604b670a…`，测试端口上没有监听进程。

两点必须写清楚：

1. §5 的 SHA 表里那份捕获件 SHA `029f82a6…` 是**本 lane 写它的时候**的值（`independently_frozen=false`）；MAIN 冻结后，**同一路径**上的文件被 MAIN 改写为 `468b1fe6…`（`independently_frozen=true`、带 `frozen_by`）。MAIN 已把那份归档为 `round4-evidence/round4-candidate-capture-frozen.json`（SHA `468b1fe6…`，**本 lane 未改写**）；该**标准路径**此后归新候选（candidate g）用，新候选的捕获件另有一份在 `round4-evidence/round5-candidate-capture.json`。
2. 本 lane 在本回执写下时**没有**签冻结、**没有**跑 EXECUTE；那次 EXECUTE 是 MAIN 授权并运行的，它失败的原因（0755 的自有根）是**驱动造根的方式**的问题，不是冻结或隔离的问题。

修复（窄）、聚焦回归、新候选与新证据见 **`NL011_V2_HOST_DRIVER_CONTENTION_ROUND5_RECEIPT.md`**。candidate f 及其冻结记录**未被本 lane 改写**。
