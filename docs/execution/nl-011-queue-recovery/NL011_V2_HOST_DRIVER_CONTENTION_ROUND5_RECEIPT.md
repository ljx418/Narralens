# NL-011 v2 Host 内受控验收 · 隔离根的所有权缺陷修复（第五轮回执）

2026-12-10。Orca 票 `task_fdf7acb80c3a` / `ctx_48c57138f6e1`，terminal `term_8c54baa0d7fccea833b2e87b7307039b`。
仓库 HEAD：`fe665c32c491d2acc526fa4f05d334e58e436841`（分支 `agent-driven/main-a-integration`，**未提交、未推送、未改 main**）。

**本轮只改验收驱动的"根的创建"一处、一个新建的验收端模块、冻结端的必需文件清单、闸门变异清单、它们自己的用例，以及新候选 g 的构造与捕获**。**本 lane 未写 `src/`、未写 `contracts/`**（生产代码零改动；检出里 `src/`、`contracts/` 的既有 dirty 改动属用户与并发的 NL-010 等 lane，本 lane 一个字节没碰、也没 reset/stash）。**EXECUTE 没跑**（`NL011_ACCEPTANCE_EXECUTE` 全程未设置），**候选 g 没有被执行**，浏览器/媒体/provider 没跑，正式库与正式交付根只读。**没有 GPU、没有浏览器**。

写入范围：`docs/execution/nl-011-queue-recovery/nl011-v2-owned-roots.mjs`（新）、`…/nl011-v2-owned-roots.d.mts`（新）、`…/nl011-v2-materialize-host-driver.ts`、`…/nl011-v2-freeze.ts`、`…/nl011-v2-guards-mutations.py`、`tests/agent-driven/integration/nl-011-v2-owned-roots.test.ts`（新）、`tests/agent-driven/integration/nl-011-v2-freeze.test.ts`（**仅注释**）、本回执、`round4-evidence/round5-*`。**未触碰任何 NL-010 工作区文件，未触碰旧 Round E 证据，未触碰 79 秒交付包。**

> 注：本 lane 的整个目录在 git 里是 **untracked**（`git status --porcelain` 只给出一行 `?? docs/execution/nl-011-queue-recovery/`），所以 `git diff` 对这些文件**零输出**。本回执里的一切"改了没有"一律以**磁盘 SHA256** 为准。

---

## 1. 协调员指出的缺陷 → 根因（只读定位，未改生产）

协调员原文（要点）：`NL011 isolated execute permission defect — Round4 frozen candidate execute failed immediately in isolated Host startup: RUNTIME_OWNERSHIP_UNVERIFIED from LocalAssetRegistry.runtimeRoot(storage). Driver creates runtime/local-assets/storage with mode 0755 via mkdirSync before runtimeRoot requires 0700. Do not modify the frozen candidate or execute it again.`

MAIN 冻结的候选 f 那次 EXECUTE 的失败原件（**本 lane 未改写**）：`round4-evidence/round4-driver-execute.txt`，末尾 `exit=1`。栈：

```
/tmp/nl011-v2prep.2026-12-10f/repo/src/host/agent-driven/owned-runtime.ts:22
 if(st.isSymbolicLink()||(!st.isDirectory()&&!st.isFile())||st.uid!==process.getuid?.()||(st.mode&0o077)!==0)throw new Error('RUNTIME_OWNERSHIP_UNVERIFIED');
Error: RUNTIME_OWNERSHIP_UNVERIFIED
    at privateStat (…/owned-runtime.ts:22:116)
    at runtimeRoot (…/owned-runtime.ts:33:2)
    at new LocalAssetRegistry (…/local-asset-registry.ts:188:22)
    at new CreationApplication (…/creation-application.ts:252:40)
    at Object.agentApplication (…/nl011-v2-materialize-host-driver.ts:1138:13)
    at new NarralensHost (…/src/host/server.ts:740:43)
```

**根因（三条事实，来源是生产代码本身）**：

1. `src/host/agent-driven/owned-runtime.ts:20-24` — `privateStat()` 对任何**别人也能到达**的路径抛 `RUNTIME_OWNERSHIP_UNVERIFIED`：判据是 `st.mode & 0o077 === 0`（既不能有组位、也不能有 other 位）。
2. `src/host/agent-driven/owned-runtime.ts:25-36` — `runtimeRoot()` 的创建只对**它自己新建**的目录有效（`mkdirSync(absolute,{recursive:true,mode:0o700})`，`:32`），**对已经存在的目录不修复 mode**；随后 `privateStat(absolute)`（`:33`）照判。
3. `src/host/agent-driven/local-asset-registry.ts:188-190` — 本地资产登记表在**构造期**就向 `runtimeRoot()` 索要 `storage`、`objects`、`staging` 三个根。`creation-application.ts:252` 在 `NarralensHost` 的构造期就 `new LocalAssetRegistry(...)` ⇒ **Host 的第一个构造函数**就是拒绝点，任何 producer 都还没开始。

而驱动**先于 Host** 用普通 `mkdirSync`（无 mode）建好了 `acceptance_root/local-assets/{source,storage}`：在 umask 022 下 `0o777 & ~022 = 0755`，**生产要求的正是 0700**。于是生产看见一个"存在但不属于它"的 0755 目录 ⇒ 拒绝。

**umask 的那一层**：生产自己的 `mkdirSync(mode:0o700)` 是安全的（0700 在任何常见 umask 下都仍是 0700，因为它不含组/other 写位）；被 umask 掩成 0755 的是**不带 mode 的 `mkdirSync`**。本轮修复因此必须**显式设置 mode**，不能只把 `mode: 0o700` 交给 `mkdirSync` 了事。

**范围核对（只读）**：全仓 `runtimeRoot(` 的调用点是 5 处 —— `local-asset-registry.ts:188/189/190`、`created-preview-worker.ts:50`（两个根）、`created-native-workspace.ts:299`、`created-draft-processor.ts:76`、`start-runtime.ts:15`。**只有本地资产那三个根是驱动在 Host 之前预建的**；其余的由生产自己按 0700 创建。所以这是一个**窄**缺陷，**不需要动生产**。

---

## 2. 修复（只在验收端，一处调用）

### 2.1 新模块：`nl011-v2-owned-roots.mjs`（+ `.d.mts`）

新增 `docs/execution/nl-011-queue-recovery/nl011-v2-owned-roots.mjs`，SHA256 `077dd43d2062d5a88a8a2614e22d66b0af76575889ef4fe51d533c08a711711a`；类型声明 `nl011-v2-owned-roots.d.mts`，SHA256 `6c46adbbd2702f439cc61e8669cf0be690537314fe6bd8d64ae6c365165790ef`。

它把"生产会接受的根"**做成一个实现**（不是一条写在测试里的规则）：

- `createPrivateRoot(path)`：`lstat` 先看**那个位置**是什么；**如果是符号链接，直接拒绝**（不跟随、不"修复"——别名根是另一个根，生产会以 `RUNTIME_ROOT_ALIAS_REJECTED` 拒它，理由不同）；`mkdirSync({recursive:true, mode:0o700})` 后**显式 `chmodSync(path, 0o700)`**（掩掉 umask 的那一层），再 `lstat` 复核，**不私有就抛错**，让调用方看见失败而不是带着一个不合格的根开跑；返回 `{path, mode, private, existed_before, was_private_before, was_link_before}`。
- `createRoundRoots(acceptanceRoot)`：只建 `local-assets/source` 与 `local-assets/storage` 两个根。
- `describeRootMode(path)`：只读地报告那个位置的 `{exists, is_link, is_dir, mode, private}`。

**为什么是 `.mjs`**：驱动是 `.ts`、用例也是 `.ts`，两者都要在**没有构建步骤**的前提下共用同一份实现——与 `nl011-v2-isolated-modules.mjs` 同一套路。

### 2.2 驱动：`nl011-v2-materialize-host-driver.ts`

SHA256 `072aa292458ac206fb15770e8e0ee13675c54ca62a2557fedc618b443d80ead8`。

- `:102` 新增 `import { createRoundRoots } from "./nl011-v2-owned-roots.mjs";`
- `:1111` **替换**了原先那个"Host 之前用普通 `mkdirSync` 建两个根"的循环，现在只有一句：

```ts
// The roots the round owns are PRIVATE roots.
//
// Production's `runtimeRoot()` refuses a directory that anybody but this user can
// reach, and it refuses it at the Host's first constructor: the local asset registry
// asks for its storage root, and the root this driver had created with a plain
// `mkdirSync` was 0755, so the round was refused with RUNTIME_OWNERSHIP_UNVERIFIED
// before any producer started. The roots are created through the one helper that
// makes them private and says what it made.
createRoundRoots(inputs.acceptance_root);
```

- `:488-489`（根包含性清单）与 `:1156-1157`（`sourceRoot` / `storageRoot` 选项）**未改**：路径本身没变，只是**创建方式**变了。驱动**没有**改任何根的路径、**没有**改生产、**没有**放宽生产的判据。

### 2.3 冻结端：`nl011-v2-freeze.ts`

SHA256 `ccaefa8dc1fe45ab699f457bc296b4373198794aff43bf2c75617d7a66a1350c`（本轮之前 `efe9e0ad…`）。

`:65-66` 把两个新文件加进 `REQUIRED_CLOSURE_FILES`（因此也进 `LANE_RUNTIME_FILES`）：它们会被**复制进隔离副本**并被**闭包逐字节钉住**——新模块自己也在闭包里，改它会被同样的门抓住。

---

## 3. 聚焦回归（6 例，含红孪生）

新文件 `tests/agent-driven/integration/nl-011-v2-owned-roots.test.ts`，SHA256 `f5861c00f0c031cfc9992b989b6886c1fb60131ab46580b7d75bf726949b9ba8`。

| # | 用例 | 断言的是什么 |
| --- | --- | --- |
| 1 | the roots the round creates are private | 两个根都 `private=true`、`mode===0o700`；`describeRootMode` 复核仍私有 |
| 2 | the root the round creates is private | 单根同义 |
| 3 | **production's own runtime root accepts the root the round creates** | **这道是接缝本身**：用**生产自己的** `runtimeRoot()`（`src/host/agent-driven/owned-runtime.ts`）去验驱动建的根 ⇒ `expect(...).not.toThrow()`。绿例证明的不是"本 lane 写的一条规则同意"，而是**生产会接受** |
| 4 | **production refuses a root that is not private** | **红孪生**：用**修复前的方式**（普通 `mkdirSync`）建根 ⇒ `describeRootMode().private === false` 且 `runtimeRoot()` **抛 `RUNTIME_OWNERSHIP_UNVERIFIED`**。有它，绿例才不可能是"碰巧绿" |
| 5 | a root that is already there is made private, not accepted as it is | 已存在且不私有的根被**改成私有**（`existed_before=true`、`was_private_before=false`、`private=true`），生产接受 |
| 6 | a link at the place of the root is refused, not followed | 根的位置上是**符号链接** ⇒ `createPrivateRoot` 抛 `/is a link/`；**链接没有被跟随**：它指向的树的 mode **一个字节没变**，且仍不私有 |

**测试的实际结果**：`round4-evidence/round5-tests.txt` —— 4 个测试文件 **70 passed（70）**：freeze 27 + host-guards 19 + host-verdicts 18 + **owned-roots 6**。

---

## 4. 闸门变异（34 条，含本轮新增 1 条）

`docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.py` SHA256 `3a8bd6ddb47f764e83f63d5e9f3901e8c0a7fc5500a223c0a32cdce466976eed`（本轮之前 `b0ed0bc27a0b38900492f32cb3321bafbe28b7285fdebfde5763db070f3ad65d`），**34 条**（本轮之前 33 条）。

本轮新增一条（`:189-193`）：

| 变异 | 改了什么 | 结果 |
| --- | --- | --- |
| `owned-roots-are-left-world-readable` | `nl011-v2-owned-roots.mjs` 里 `chmodSync(path, 0o700);` → `chmodSync(path, 0o755);` | **exit 1**，两条用例如期变红：`the roots the round creates are private`、`production's own runtime root accepts the root the round creates`（**实测观察到的红例与期望的红例逐条相同**）；文件**逐字节还原**（`restored: true`） |

证据 `nl011-v2-guards-mutations.json`（SHA256 `1730ddc6d123a237db7489bf7903e7bffff87b74e76ead9609d6b04ce246ac9a`），**`failures: []`**，34/34 条全部"必须变红且必须还原"都成立。

---

## 5. 新候选 g 与新准备根 g（全新身份，未冻结）

| 角色 | 路径 | 身份 / 事实 | SHA256 |
| --- | --- | --- | --- |
| 候选根 | `/tmp/nl011-v2cand.2026-12-10g` | 候选 id `nl011-v2-candidate-bbe753e86db99cfc`，构建于 `2026-12-10T02:20:52.922Z`，端口 39431，迁移 `mig_9b5cb1974c3841269670bf3c52ff2488`，比较 `comparison_7abfe838_c8a3_41af_bc8a_38d4a4ccdeca`（revision 2） | — |
| 候选证据 | `/tmp/nl011-v2cand.2026-12-10g/evidence/candidate.json` | — | `b3acb0ad5580a896ac2d9a64d641ec23d430adb96eae9c8be94f46b69e67a6eb` |
| 候选账本 | `/tmp/nl011-v2cand.2026-12-10g/runtime/host.sqlite` | 隔离账本（候选字节为真） | `64264d91360482be576e7cf8d0a4bb3f9b2c2f9ee012a5e308cf6003d6dd5e28` |
| 准备根 | `/tmp/nl011-v2prep.2026-12-10g` | 闭包 **4622 条 / 104 解析 / Node v22.22.1**；依赖树 **14482 文件 / 676 链接 / 0 逃逸**；`tsx` 解析到 `/tmp/nl011-v2prep.2026-12-10g/repo/node_modules/.pnpm/tsx@4.20.5/node_modules/tsx/dist/loader.mjs`（**在副本内**） | — |
| 闭包 | `/tmp/nl011-v2prep.2026-12-10g/execution-closure.txt` | — | `5c382a33f4ae0f7cff1b4e3bd3dc1ad17d3d3fc591126c614fb5136d2de1f649` |
| 执行清单 | `/tmp/nl011-v2prep.2026-12-10g/execution-manifest.txt` | 454 条 | `00027405a889619104fe827dbffca0a487b9261f803ef93d57db07b004942cbd` |
| 验收输入 | `/tmp/nl011-v2prep.2026-12-10g/acceptance-inputs.json` | — | `f2191879e68765988bfe1cc5432520a589fdd5e26a5bfd10931bcf6edf490db7` |
| 准备证据 | `/tmp/nl011-v2prep.2026-12-10g/evidence/preparation.json` | — | `dc4d9aeb86d4d4b113e17824466d16a15ef6ff45982c8da749ca044db99e1b72` |

**第四轮的 `f` 根一个字节没动**：`/tmp/nl011-v2cand.2026-12-10f`、`/tmp/nl011-v2prep.2026-12-10f` 保留，候选 f **没有**被重新执行。旧的 `a`–`e` 根同样保留。

---

## 6. 捕获件（`independently_frozen = false`）

| 文件 | SHA256 |
| --- | --- |
| `docs/execution/nl-011-queue-recovery/nl011-v2-candidate-capture.json`（**标准路径**，现为候选 g） | `8f9f7c9a0910c28fd6966ea708d45a15668ceabb3f2f49c2ed018c736fef6ff0` |
| `round4-evidence/round5-candidate-capture.json`（协调员指定的副本，与上者**逐字节相同**） | `8f9f7c9a0910c28fd6966ea708d45a15668ceabb3f2f49c2ed018c736fef6ff0` |
| `round4-evidence/round4-candidate-capture-frozen.json`（**MAIN 对候选 f 的归档，本 lane 未改写**） | `468b1fe6d438ef9df3a2e79a82b6c05cd4d378b67b8bf183a069c42cbb6ed094` |

> 候选 g 捕获件里的关键事实（`round4-evidence/round5-candidate-capture.txt`）：
> `candidate: nl011-v2-candidate-bbe753e86db99cfc`、**`independently_frozen: false (frozen_by: null)`**、`isolated db: 64264d91…(candidate bytes: true)`、`closure: 4622 entries, 103 packages, 104 resolutions`、`source manifest: 00027405…`、`runner target: db4852ec…`、`dependency tree: 14482 files, 676 links, 0 escaping`、`loader resolves: …/tsx@4.20.5/…/loader.mjs (inside the copy: true)`。
>
> **本 lane 不自签独立外审，也不自签全阶段 PASS。**

---

## 7. 驱动的 PLAN（候选 g 的副本里跑的，只静态）

命令：

```
cd /tmp/nl011-v2prep.2026-12-10g/repo && NL011_PREP_ROOT=/tmp/nl011-v2prep.2026-12-10g \
  node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts
```

**exit 0**；日志 `round4-evidence/round5-driver-plan.txt`（SHA256 `997d0bb146a693c8f56c6eb55edbfc6390aadfcffa516c7ac87c63717cd32238`）。

**preflight 共 19 条检查，18 条 ok、1 条 FAIL**（15 条 `[static]` 全 ok，4 条 `[execute]` 里 3 条 ok、1 条 FAIL）：

- `ok [static] the runtime execution closure is the pinned one: 4622 entries`
- `ok [static] the runtime execution closure covers what the round runs: 23 files, 1 package(s)`
- `ok [static] the runtime execution closure stays inside the copy: every link and every resolved package is inside the copy`
- `ok [execute] the classic materialization fix bytes are the round E bytes: src/host/materialize/comparison-identity.ts 87e277d1d769, src/host/materialize/materialize-service.ts 2f1090fc79f5`
- `ok [execute] the sheet observed the round E bytes: both files`
- `ok [execute] the execution manifest is the pinned one and carries the round E bytes: 454 entries`
- 其余 12 条 `[static]`（验收根是目录、共享 SQLite 在场、共享 SQLite 在验收根内、vendor 根在场、迁移根在场、验收根不是生产根、隔离账本是钉住的那份、每个写的根都在根内（11 roots）、交付根是本轮自己的、端口空闲、钉住的 runner shim 应答、目录夹具是钉住的那份）均 ok。

**唯一一条 FAIL 是设计内的**：

```
FAIL [execute] the source pin is frozen by an independent acceptance: the bytes of the source are not frozen by an independent acceptance
the round would be refused by 1 execute check(s); they are listed above.
NL011_ACCEPTANCE_EXECUTE is not set: the round was NOT run. Nothing was started.
```

这条是**执行级**的冻结闸门——按设计，PLAN 阶段它必然红，且它红了就意味着**这一轮不能被执行**。**本 lane 没有签冻结，所以它红是对的；把它改成绿就等于自签外审。**

---

## 8. 闭包变异 A–E（对着**真的 g 准备副本**跑）

命令：`node docs/execution/nl-011-queue-recovery/nl011-v2-closure-mutations.mjs --prep /tmp/nl011-v2prep.2026-12-10g` → **exit 0**。
日志 `round4-evidence/round5-closure-mutations.txt`（SHA256 `ca6420b64b63ebcc0714d8f599d288549461018acfdba168bb21df3f809c888a`）；证据 `nl011-v2-closure-mutations.json`（SHA256 `1cd9ee95ccf56e027146d5200ab4ce1c3e6eb8f17319f68c1ede9345814539b8`，**5 条**）。

| 变异 | 改了什么 | 结果 |
| --- | --- | --- |
| A 源驱动 | 副本里的 `nl011-v2-materialize-host-driver.ts` 追加注释 | `refused: true`（闭包门报 `changed file …102957 072aa292… != 102994 4b4f9582…`） |
| B 夹具 runner | 副本里的 `tests/fixtures/fake-runner.mjs` 追加注释 | `refused: true`（同时报 `changed shim`） |
| C 依赖 pin | 副本里的 `pnpm-lock.yaml` 追加注释 | `refused: true` |
| D 物化树里的一个包 | 副本树里 `.pnpm/react@19.1.1/node_modules/react/README.md` 追加内容 | `refused: true`（同时报 `changed dep` 与 `changed depfile`） |
| E 依赖树指回共享工作树 | 把副本的 `node_modules` 换成指向共享树的符号链接 | `refused: true`（三道门同时拒绝） |

**5 条全部 `restored: true` 且 `green_after_restore: true`** —— 改动隔离副本**会被捕获**，还原后**PLAN 再绿**。E 记录的 `link_target` 是 `/mnt/c/workspace/videoworkline/Narralens-agents/main-integration/node_modules`，即**副本不再指向共享工作树**这件事是被主动改坏、主动证伪、再还原、再绿地证明过的。

---

## 9. 命令 / 退出码 / 产物 SHA256 一览

| 命令 | exit | 产物 | SHA256 |
| --- | --- | --- | --- |
| 构造候选 g | 0 | `round4-evidence/round5-candidate-build.txt` | `646fa21877ca9a949fd0780334128a106248979cb897c57b6b5b8fcd2f2372f5` |
| 准备 g | 0 | `round4-evidence/round5-prepare.txt` | `f826504ddc0874f0214a878d2fbadccad920c0cbd7a7507d33fbabc52b27d0b8` |
| 闭包变异 A–E | 0 | `round4-evidence/round5-closure-mutations.txt` / `nl011-v2-closure-mutations.json` | `ca6420b6…` / `1cd9ee95…` |
| 驱动 PLAN | 0 | `round4-evidence/round5-driver-plan.txt` | `997d0bb1…` |
| 捕获候选 g | 0 | `round4-evidence/round5-candidate-capture.txt` / `round5-candidate-capture.json` | `5896485ecc96fa26d1731abbc7a633092c6b925bc0d244097c488bc1a61a2d58` / `8f9f7c9a…` |
| 闸门变异 ×34 | 0 | `nl011-v2-guards-mutations.json` | `1730ddc6d123a237db7489bf7903e7bffff87b74e76ead9609d6b04ce246ac9a` |
| 4 个 lane 测试文件 | 0（70 passed） | `round4-evidence/round5-tests.txt` | `78a210a6a20f5ae5cab6518cc10d48e2b95ba88443ae6f6c70547c537fac67ae` |
| `npx tsc -p tsconfig.driver.json --noEmit` | 0（空输出） | `round4-evidence/round5-tsc-driver.txt` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |
| `npx tsc --noEmit`（根） | 0（空输出） | `round4-evidence/round5-tsc-root.txt` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |

**源码/用例 SHA256（本轮改动的与被引用的）**：

| 文件 | SHA256 |
| --- | --- |
| `docs/execution/nl-011-queue-recovery/nl011-v2-owned-roots.mjs`（新） | `077dd43d2062d5a88a8a2614e22d66b0af76575889ef4fe51d533c08a711711a` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-owned-roots.d.mts`（新） | `6c46adbbd2702f439cc61e8669cf0be690537314fe6bd8d64ae6c365165790ef` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts` | `072aa292458ac206fb15770e8e0ee13675c54ca62a2557fedc618b443d80ead8` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-freeze.ts` | `ccaefa8dc1fe45ab699f457bc296b4373198794aff43bf2c75617d7a66a1350c` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.py` | `3a8bd6ddb47f764e83f63d5e9f3901e8c0a7fc5500a223c0a32cdce466976eed` |
| `tests/agent-driven/integration/nl-011-v2-owned-roots.test.ts`（新） | `f5861c00f0c031cfc9992b989b6886c1fb60131ab46580b7d75bf726949b9ba8` |
| `tests/agent-driven/integration/nl-011-v2-freeze.test.ts`（**仅注释**） | `08547950c3124774502492171f10081650f8d596ac88a69f784833253c2bb860` |

> `nl011-v2-freeze.test.ts` 本轮**只改了注释**：原来那条用例的注释说"GREEN: 副本的 `node_modules` 是一个链接到别的 lane 可能写的树……"，这与本 lane 的设计（副本里的树必须是**物化**的、门是**拒绝**链接树）相反；注释已改成如实描述"采集器逐字记录一个链接，而**真实的轮次会在覆盖面/隔离门拒绝这样的树**"。**用例的断言一个字没改**，其 SHA 因注释而变（`8c61771e…` → `08547950…`）。

---

## 10. 资源用量

- `/tmp` 剩余：轮次开始时 **18,943,212 KB** → 现在 **18,467,500 KB**（`df -k /tmp`），净耗 **≈ 455 MB**。
- 其中候选 g **217 MB**（`du -sh`）、准备 g **218 MB**（`du -sh`）；两者是**各自的副本**，各带一份物化依赖树（14482 文件 / 676 链接）。
- 旧的 `a`–`f` 候选/准备根**未删除**（MAIN 归档的候选 f 与其失败记录需要可复核），它们占用同量级空间；若后续需要清理，删 `a`–`e` 可再腾出约 1 GB。
- **没有申请 GPU、没有申请重型全量测试**；本轮只跑了这 4 个 lane 的聚焦测试文件与 2 次 typecheck。

---

## 11. NOT_RUN（本轮明确没做的事）

1. **`NL011_ACCEPTANCE_EXECUTE` 全程未设置** ⇒ 验收轮**没有执行**；候选 g **没有**被执行；生产 Host 在**验收轮**里没有启动（只有**候选构造**阶段在候选根内起过一次 classic Host，用完即停）。
2. **候选 g 没有被执行**（按协调员指令：等待 MAIN 独立复核后才谈新的冻结/EXECUTE）。
3. **候选 f 没有被重新执行**，其冻结证据与失败日志**未改写**。
4. **`independently_frozen` 没有签** ⇒ 捕获件写 `false`；**本 lane 不自签独立外审，也不自签全阶段 PASS**。
5. **没跑浏览器、没跑媒体、没跑 provider、没碰正式库与正式交付根**（只读）。
6. **没跑全量/广域测试**：只跑了本 lane 的 4 个聚焦测试文件（70 例）。仓库其余测试**未跑**。
7. **没做生产侧的改动与验证**：`src/host/**` 一个字节没改，因此**修复只被证明到"生产会接受驱动建的根"这一步**——真正的端到端（EXECUTE 跑完八拍）**尚未证明**。
8. **旧 Round E 证据与 79 秒交付包**未读写。

---

## 12. 剩下的缺口 / 下一步可跑的命令

**缺口（交给 MAIN 判定，本 lane 不自签）**：

- **G-1**：驱动现在把两个根建成 0700，但**没有任何一条用例证明"整轮 EXECUTE 能跑完"**——因为按流程 EXECUTE 要等独立复核后由 MAIN 决定。
- **G-2**：生产自己创建的其它 owned 根（`created-preview-worker` 的 workspace/object root、`created-native-workspace`、`created-draft-processor`、`start-runtime` 的 root）**在"目录已存在"时也不修复 mode**；本轮**没有**去动它们（不在本票范围，也不是本轮缺陷的成因），但这是同一族规则的残留面，**建议 MAIN 记一笔**。
- **G-3**：隔离门目前只保证"链接解析后仍在副本内"与"逃逸数为 0"；**"最后一次检查之后到模块加载之前"的同账户写入窗口**在**副本内部**依然是理论上的（写窗口需要对本机副本有写权限的人）。本轮**没有**加 OS 层面的封存（如只读挂载或 chattr），理由见第四轮回执 §4（不是票面要求，且会与"可还原的变异"冲突）。**这仍是一个已声明的边界，不是已证明的关闭。**

**MAIN 独立复核通过后，本 lane 认为可跑的命令（此刻**不跑**）**：

```
cd /tmp/nl011-v2prep.2026-12-10g/repo && NL011_PREP_ROOT=/tmp/nl011-v2prep.2026-12-10g \
  NL011_ACCEPTANCE_EXECUTE=1 \
  node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts
```

（该命令在第四轮对候选 f 跑过，exit=1 于 `RUNTIME_OWNERSHIP_UNVERIFIED`；本轮修的正是这一处。**在 MAIN 独立复核之前不执行。**）

---

## 13. 声明

- 本 lane 是该 lane 的**实现者**，不是验收者。本回执**不构成**独立外审结论，**不构成**全阶段 PASS，**不构成**冻结。
- 冻结件 `independently_frozen` **未签**，等 MAIN 独立复核。
- 未提交、未推送、未改 main、未 `reset`/`stash`；检出里用户与其他 lane 的 dirty 改动原样保留。
- 一切"改了没有"以**磁盘 SHA256** 为准（本目录在 git 里是 untracked，`git diff` 对它零输出）。
