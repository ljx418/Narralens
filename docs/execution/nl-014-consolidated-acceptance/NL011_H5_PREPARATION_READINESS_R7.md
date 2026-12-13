# NL-011 H5 准备与放行条件 R7（MAIN 候选）

日期：2026-12-12（Asia/Shanghai）  
状态：**R7_WORKING_DRAFT / NOT_FROZEN / NOT_INDEPENDENTLY_REVIEWED / H5_NO-GO / H5_NOT_RUN**  
作者：MAIN（针对 R5 的唯一 BLOCKER 重建环境隔离；本轮未运行 PLAN、freeze、EXECUTE、Host、测试、构建、媒体、GPU、provider 或渲染）  
适用范围：NL-011 readiness 定义；不签发任何执行授权，不构成人工验收或 V1 通过。

## 1. 结论与禁止推断

R4 的独立复核结论为 **NOT PASS：BLOCKER=0 / MAJOR=2 / MINOR=1**。R4 原件不修改。本报告重建门槛和操作身份，当前所有运行时前置均未在本轮复测；其状态不能从 R4 的历史观测推断为当前 PASS。

**当前判定：NO-GO。** R7 是 readiness 候选，不是授权。R5 独立复核的 BLOCKER-01 指出 PLAN 的 PATH/Node 环境与两个 `NARRALENS_*` 设置没有完整绑定；R7 以 `env -i` 白名单、绝对 Node 路径及明确配置处理该问题。新候选及其命令仍待独审，不能推定该修复已通过。

A-1 的唯一入口前置是：R7 冻结字节已由未参与者独审 PASS；MAIN 已签发只覆盖 A-1 观察的授权；G-03/RES-01 资源预算与停止条件回执已由 MAIN 具名签发；Orca 已创建未使用的唯一 EVID 根并在 shell 开始前提供 terminal/window 元数据及只读 window declaration 文件。RES-01 记录本轮资源预算、明确 CPU 并发/时间、内存与临时磁盘停止线、GPU 预约时长或明确“不使用 GPU”、候选/driver 端口范围、预算依据/采集时间、责任人和停止条件。它只允许 A-1 只读检查，不代表启动服务或授权重型任务；任何后续资源占用仍需单独具名授权。A-1 只采集其定义的窗口、环境、路径、生产根、工具和端口观察，产出 G-01、G-04、G-05-pre、G-06、G-07、G-08；它不要求这些观察在 A-1 前已经存在。G-02 和 G-03/RES-01 是 A-1 的前置，不属于 A-1 的产出。G-05-final（candidate/PREP 写集与实际 source/依赖闭包）由 A-2 的 C/N 证据闭合，不能作为 A-1 前置。资源/路径或证据写集观察失败时，A-1 结束为 NOT PASS，不能进入 A-2。路线 B 原字节备份/复原条件在 A-3 前核验，不是 A-1 前置。即使未来 R7 独审 PASS，也不自动授权 PLAN/freeze/EXECUTE/H5。

`tool.version` 在持久化 materialization 中仍为 **OPEN**。如果未来 MAIN 单独签发 A-5 并执行 H5，最终 verdict 仍不得是普通 `PASS`：版本 OPEN 时的确定 verdict 为 `NOT_PASS_TOOL_VERSION_OPEN`。只有 MAIN 后续另有具名、限范围的书面裁决才能调整 verdict；当前没有这种裁决，本 R7 不批准豁免。

## 2. 证据身份与当前快照

本节区分三种证据：

1. **历史证据**：R4 及其复核在 2026-12-11 的记录，只能证明当时记录的事实。
2. **本轮只读观察**：在集成工作树逐个计算的当前字节 SHA。工作树很脏、采集不具原子性；这些值是观察值，不能单独证明未来候选/准备副本相同。
3. **未来执行证据**：必须在单次 H5 窗口内重新采集，记录 stdout/stderr/exit、路径、时间和完整 SHA，并绑定 candidate/prep/database/sheet/manifest/closure。没有发生即为 NOT_RUN。

| 项目 | 本轮只读观察 |
|---|---|
| 工作树 | `C:\workspace\videoworkline\Narralens-agents\main-integration` |
| repo id / Orca 工作区 | `2e732423-9bcc-494c-a0ed-e27a9488f313` / `Narralens｜开发与集成` |
| branch / HEAD | `agent-driven/main-a-integration` / `fe665c32c491d2acc526fa4f05d334e58e436841` |
| porcelain 全量条目 | 2159；状态快照 SHA-256 `975d4df16f7c70eec9b373cb04cd2683b47cb6b5359d02fbd0f675fc9ceceb55` |
| 状态快照时刻 | 2026-12-12 20:29:06 +08:00；逐文件 SHA 采集在同一只读检查窗口内，非原子快照。2026-12-12 22:12 +08:00 再次只读复算 §4.1/§4.3/§4.4 共 28 个文件，全部匹配；未刷新整树 status snapshot，故仍为非原子观察 |
| R4 readiness | `docs/execution/nl-014-consolidated-acceptance/NL011_H5_PREPARATION_READINESS_R4.md` SHA-256 `2b3981cb370f727c11581efde57d52aae98dccca5f1c78f44e0a5bc84e20ef63` |
| R4 独立复核 | `docs/execution/nl-014-consolidated-acceptance/NL011_H5_PREPARATION_READINESS_R4_INDEPENDENT_REVIEW.md` SHA-256 `bc721cc2407bd120a3c911f2636a979e8fe93a89fc7267b7f436266f88707e57` |
| R3 readiness 历史件 | `docs/execution/nl-014-consolidated-acceptance/NL011_H5_PREPARATION_READINESS_R3.md` SHA-256 `ecbc84c6712d48cdc40bc52dfa8c4d4054ab62cdd5dd2787b5abfe81f1b41ab9` |
| unsigned PLAN criterion | `docs/execution/nl-014-consolidated-acceptance/NL011_H5_UNSIGNED_PLAN_CRITERION_MAIN_R1.md` SHA-256 `f5c868fbad7db4db69cf2fdd5204a23df29d3fc2fa4a13ca8b7c73f762a7763c` |
| MAIN coordination notes | 同目录 `MAIN_COORDINATION_NOTES.md` SHA-256 `53912dc0ef93c1c8118bd0376b510c2bd9ad3b749d39aef72cb7c63726d2ba2e`；它是未跟踪活文件，不能单独作为权威门或授权 |
| R5 冻结候选 | `NL011_H5_PREPARATION_READINESS_R5.md` SHA-256 `b0d65d4495675dc5ea76e3a18cd4b57888ee072f5c0f60cc184be7646a32249a`；R5 独立复核 SHA-256 `70bcf7967639efd94c89da2d40ebc6c11429f9b98a158d29f23973f7483847a3`，NOT PASS B1/M0/m0 |
| R7 本候选 | 完成后由独立 freeze receipt 记录 SHA；独立复核必须绑定 receipt 中的完整摘要。此处不写自引用摘要 |
| R7 source-lock 模板 | `NL011_R7_SOURCE_LOCK_TEMPLATE.json` SHA-256 `86166ec49527d46797ad6ce58afabb5efd8fa0f06c62f2a61179f1bd06112a6a`；28 个路径/SHA 的观察模板，不是执行期证据 |
| R7 tool-lock 模板 | `NL011_R7_TOOL_LOCK_TEMPLATE.json` SHA-256 `127885170a97dd08292e2bcb76cde02cee9cb14f4d45da14483a7813ff1d84f6`；T-01…T-22 工具清单，路径/版本/SHA 均未观察 |

以上 dirty snapshot 是输入来源身份的一部分；不是对整棵工作树的冻结。future H5 必须从明确 source snapshot 构造隔离 CAND，并把每个下表依赖逐项复算到 CAND/PREP。只要任一字节与其明确来源不一致，当前轮作废，不得用“分支相同”替代摘要比较。

## 3. R4 findings 与 R5 独审发现 → R7 处置

| Finding | 处置 | R7 定位 |
|---|---|---|
| MAJOR-01：fake-runner、pnpm-lock、resolved React README、wave2-types 等完整 SHA/来源关系不完整，存在摘要前缀和空值 | 下表补完整 SHA、工作树、HEAD、路径及观察性质；未来候选和 PREP 必须复算，活工作树观测不能伪装成冻结收据 | §2、§4、§7 |
| MAJOR-02：`tool.version` OPEN 与 H5 PASS 判据有冲突 | 明确 OPEN 阻断普通 PASS；没有 MAIN 豁免；OPEN 时只能判 `NOT_PASS_TOOL_VERSION_OPEN` | §1、§8 |
| MINOR-01：路线 B 缺五项变异各自唯一命令和证据三联 | 五项变异分开列出；每个执行步骤有唯一 ID 和 `.stdout/.stderr/.exit` 文件；变异原字节单独备份与复原 | §6 |
| R5 独立复核 BLOCKER-01：PLAN 继承 `PATH`/`NODE_OPTIONS`/`NODE_PATH`，且 driver 读取的 delivery root/research profile 未绑定 | 路线 B 在受控空环境 shell 中执行；driver PLAN 使用 `env -i`、绝对 Node 路径、固定 PATH/HOME/TMPDIR/locale/timezone；delivery root 明确保持 unset、research profile 显式为 0 | §5.2、§6 |

## 4. 完整 SHA 输入来源表（本轮只读观察）

下表每个 SHA 均是表中**精确工作树路径**在 §2 观察窗口读取的字节。执行前必须重新计算；任一观察窗口内改变、源路径缺失或无法证明其内容进入 CAND/PREP，均为 OPEN/NO-GO。历史证据文件的 SHA 用于历史来源校验，不表示其成功证明 H5。

### 4.1 NL-011 工具与历史依赖

| 相对路径 | SHA-256 |
|---|---|
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts` | `a4adf16ddf4c2eb4796927a6a543dcff3699e956302e3e0f1a0afbee567fd63a` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-guards.ts` | `3abc22d521f978cc699d78fe954b4038c516b385fd39227a801d7b029df1c2ca` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts` | `57630fcc78256d37c12820c51b00b7f76f4360601d63bf20f8dcba23b45c6921` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-freeze.ts` | `7a674202f1581e973b53f4b971e05acf2461b9953b1aadadc1d15a557bac60ec` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-candidate-build.mjs` | `577f14dc504c8c3922a1fc7927dceefee9bae12b0d7834fa69a5ca5c22184d87` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-candidate-capture.mjs` | `a4aac303de1ecf75dad80f50dfe8881eb6ea91484a40342b70a80b894bbb0fcf` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-closure-mutations.mjs` | `0dfc18dce8c2b1a331c7c1c72a17d94ce69f93e31f950e2864bf15502d1cbf7f` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-isolated-modules.mjs` | `5726bcf3ca3661eead78d574545a26c4c7e0472e654ca1646a7973c22d8d5880` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-original-roots-guard.sh` | `0d14c6d2b829bbab3bbe21d2b1b467b2c09e3f65b6237ee6e399a74edbff48cd` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-prep-coherence.py` | `d301ff9bd4a165a2959c9fd5aaa572483f5578ea8fd26726b6385d03e86664ce` |
| `docs/execution/nl-011-queue-recovery/round9-evidence/readback.mjs` | `35879de75b9fe9c7100bb225ebda2c22c9814e484557e309ad8007021dbbed61` |
| `docs/execution/nl-011-queue-recovery/round11-evidence/make-scope-snapshot.py` | `5f7f78013608511599947ee2cde158fbc04b84863bd8c1405d23dd3cd05c5033` |
| `docs/execution/nl-011-queue-recovery/round11-evidence/make-scope-snapshot-window.py` | `971540cd5c520793d03aecf3bbd60f70be46110578d1fc7fb05f1a531310a7c6` |
| `docs/execution/nl-011-queue-recovery/round11-evidence/SHA256SUMS.txt` | `590e57ab206ed796bb854b67f5a8530f08b1f017b36d7db98506f379784057e8` |

### 4.2 Historical execution evidence (source identity only)

| 相对路径 | SHA-256 |
|---|---|
| `docs/execution/nl-011-queue-recovery/round9-evidence/h4-driver-plan-exit-capture.log` | `a40ffdf34e0906ec6889efe124057bb665a57bfce1e1ba2fd2c9cf81a348d8b5` |
| `docs/execution/nl-011-queue-recovery/round9-evidence/h4-frozen-inputs/post-freeze-plan.log` | `1ed0881431e4f6381911b6abce660eef288e5b89993d022eb92a4994a2bca2f8` |
| `docs/execution/nl-011-queue-recovery/round9-evidence/h4-frozen-inputs/controlled-execute.log` | `cb8a09b4de2665504889efe124057bb665a57bfce1e1ba2fd2c9cf81a348d8b5` |
| `docs/execution/nl-011-queue-recovery/round9-evidence/h4-frozen-inputs/MAIN_FREEZE_AND_EXECUTE_AUTHORIZATION.md` | `d0e6ff3ed4f61bc3ed1954e4468f5670106db2c2feddbbba0ddf02f6ed7fba6f` |
| `docs/execution/nl-011-queue-recovery/round9-evidence/h4-frozen-inputs/acceptance-inputs-unsigned.json` | `903a60ac357a43cfb75c4e945041d740005730f81ec4696846ce26106b164ab4` |
| `docs/execution/nl-011-queue-recovery/round9-evidence/h4-frozen-inputs/acceptance-inputs-frozen.json` | `62669a1d6a37c8539e44927d923a972a5015f3874859031d591071df611c91eb` |
| `docs/execution/nl-011-queue-recovery/round11-evidence/window-open.log` | `8a453d63a6a0b46cf135533a573fac19587c74ea5a551cbd10a739401c31a9be` |

### 4.3 Production source facts required by the acceptance assertions

| 相对路径 | SHA-256 |
|---|---|
| `src/host/materialize/comparison-identity.ts` | `87e277d1d7699e15fdfa6b622dac581b66c35326bf1d182057f03b3b31767775` |
| `src/host/materialize/materialize-service.ts` | `239912b8e7472cc4b0f7955ca1600961d18d97ffaa55068850c757c2b858729a` |
| `src/host/materialize/materialization-store.ts` | `ea4df74e6a0d2b5c69b1154efd01219b436b3bc302db88b462c34697c3c3b44e` |
| `src/host/materialize/binding-service.ts` | `4e1930dd60ea786d1d7461da0a192c9d431a42bb9c27797e725a7f977f0c5338` |
| `src/host/materialize/proxy-renderer.ts` | `a2fbcd84fe2c7456eb23102f9b888f8a7afd71e2e54e47a2fd52405dcd980a10` |
| `src/host/materialize/derived-artifact-store.ts` | `be449c128b87fd4e03f539f064be6a685713d9e1283d646825b5b4df30203278` |
| `src/host/projects/migrated-asset-ledger.ts` | `67cf33e938ad98c3a995ae02759d6f1fd82e1110775a6da1c3e6710916e814f9` |
| `src/host/projects/asset-inventory-port.ts` | `25a1c17a319f067195f2d17035b10ee865961db46b4d7bd4be5bca93a2da2ea7` |
| `src/host/server.ts` | `b93d8c25db0611aae6f64fe9ca030b98aa37c7a67e476702063b9a0af686777d` |
| `src/contracts/agent-driven-types.ts` | `6ddb1ba251c4014822170f0b0d2981d7afb50617e38061ce6e8f81fa1528dfc5` |
| `src/contracts/wave2-types.ts` | `969c10228729156c273c43a29762f7c127b2af9fe01c0127bc821a9e84876976` |

### 4.4 Build/dependency identity

| 相对路径 / 解析关系 | SHA-256 / 当前观察 |
|---|---|
| `tests/fixtures/fake-runner.mjs` | `db4852eca0f904ce8c52d2fee1a89ecf6f71b1c62a56095a9bc011fb01670224` |
| `pnpm-lock.yaml` | `0947234e178cae4187627294426f212b7158fec62a7d7b97f931f686bd71894c` |
| 输入路径 `node_modules/react/README.md` 的 `realpath` | `/mnt/c/workspace/videoworkline/Narralens-agents/main-integration/node_modules/.pnpm/react@19.1.1/node_modules/react/README.md`; SHA-256 `faf7a5814bedadb9ecabcb8cf727a3477696bb0d3a5b57d5433110aa6094b85e` |
| checkout `node_modules` | 本轮只读观察为实体目录、非符号链接；device:inode `73:844424934862207`。此 inode 是观察值，CAND/PREP 必须重新核对 |

### 4.5 F-2 八类来源对账清单（冻结前逐项填写）

F-2 的“八项”仅指以下八类闭包，不得只写“与 §4 对账”作为结论。每类记录 source / CAND / PREP 的精确路径、SHA、比较结果、差异归因和证据三联引用；任何路径未出现或 SHA 缺失均为 OPEN。

| F2 项 | 对账对象 | 权威输入范围 | 逐项结果要求 |
|---|---|---|---|
| F2-01 | readiness / prepare / candidate / mutation / guard 工具 | §4.1 中 NL-011 helper 源码与 SHA256SUMS | 每个文件在 source、CAND、PREP 三方摘要相符 |
| F2-02 | Host 生产断言涉及源码 | §4.3 全部路径 | 每个文件在 source、CAND、PREP 三方摘要相符 |
| F2-03 | 历史回执只读来源 | §4.2 全部文件 | 原始 SHA 相符，文件只读且未被候选步骤覆写 |
| F2-04 | fake runner | §4.4 `tests/fixtures/fake-runner.mjs` | source、CAND、PREP 字节一致，绑定 B-B |
| F2-05 | 包管理锁文件 | §4.4 `pnpm-lock.yaml` | source、CAND、PREP 字节一致，绑定 B-C |
| F2-06 | resolved React README | §4.4 realpath 和 README SHA | realpath 位于各自 node_modules 内；resolved bytes 对应 B-D |
| F2-07 | checkout / PREP node_modules | §4.4 目录实体、device:inode 与 inventory | PREP 是实体目录且 inventory 与 B-E 一致；不得改写共享 checkout |
| F2-08 | candidate / PREP 运行输入与数据库 | acceptance-inputs、manifest、closure、capture、candidate ledger 和两份 host.sqlite | 路径 containment、字段绑定、完整 SHA 与读回一致；所有值有实证 |

### 4.6 source-lock 与 tool-lock 模板（只读模板，不是冻结锁）

`NL011_R7_SOURCE_LOCK_TEMPLATE.json` 含 §4.1/§4.3/§4.4 的 28 个已观察路径及 SHA。N-00 仅把该模板复制到新证据目录并校验模板自身 SHA；它不证明模板来源树当前仍相同。未来 A-1 必须从 MAIN 明确授权的模板绝对路径读取该文件，重新比较来源根/HEAD/dirty snapshot，并由新建的执行期 `source-lock.json` 记录观察时刻、模板 SHA、唯一相对路径集合及本轮重新计算值。模板目前位于 MAIN 工作树；尚未证明它已进入 integration/CAND/PREP，不能从 PREP 路径假设该文件存在。

`NL011_R7_TOOL_LOCK_TEMPLATE.json` 仅是静态调用盘点。工具路径、版本输出及 SHA 全为 null，不能称为已锁定。静态源码检查发现：prepare 按 PATH 调用 `ffmpeg`/`ffprobe`；fake-runner shebang 使用 `/bin/sh` 并按 PATH 调用 `node`；driver 的 `sanitizedPath()` 会在固定系统目录追加搜索路径，因此 `PLAN_PATH` 不能单独约束 driver 对 `node` 的解析。未来 N-11 必须复刻其有效搜索顺序并证明解析到冻结 `NODE_REAL`，否则 STOP；这仍不能替代运行期 capture_tool 的绝对路径、版本与二进制 SHA 证据。

### 4.7 依赖关系与执行时复核

以上来源均为 §2 同一集成 worktree/HEAD，但 dirty 状态使 HEAD 不能代表表中字节。每个未来文件至少记录：来源根绝对路径、来源分支/HEAD、dirty status snapshot SHA、相对路径、完整 SHA；CAND 和 PREP 同一相对路径分别重算。README 必须先 `realpath -e`，证明最终路径在该树自己的 `node_modules/` 内，再对解析后实际文件取 SHA；不能只哈希 pnpm 链接文本。

下列目录/运行事实本轮未核实，保持 **OPEN**：vendor 根身份与内容清单、CAND/PREP 是否存在及其 SQLite bytes、候选 build 产物、候选端口/driver 端口、CPU/GPU 预约、`acceptance-inputs.json`、`execution-manifest.txt`、`execution-closure.txt`、候选/准备 database 同字节关系、运行期外部工具锁。R4 §9.4 的历史文件表不替代这些 future evidence。

## 5. 顺序 DAG、判据与授权边界

```text
G-03/RES-01: MAIN 预先签发本轮只读观察的资源预算与停止条件回执
 → W0: Orca 在 shell 首条命令前提供唯一 EVID 根及 window declaration；bootstrap 校验并记录元数据，创建三条空证据子目录
 → ENV-01…21/T-01…21 原始环境与工具采集
 → W1/W2/W3/W5 窗口、生产根与端口快照 (A-1；G-01/G-04/G-05-pre/G-06/G-07/G-08 在此产出)
 → C0: build 前置复检
 → C1: isolated candidate build (A-2)
 → C2: build 产物存在性与完整 ledger SHA 门
 → C3: prepare 独立 PREP + 三个危险环境变量显式清理
 → C4/C5/C6: capture、database readback、manifest/closure/candidate identity
 → N: source 与依赖 SHA 全量对账
 → P: 未冻结 PLAN，按 U1
 → M: 路线 B 五个单项变异/计划/原字节恢复/计划；之后整树 plan-final
 → F: 独立 freeze review、MAIN 逐项对账、冻结两个字段、冻后 PLAN
 → E: 单次 EXECUTE (A-5)
 → X-1…X-4: 关进程、scope close、root/端口与写集最终收尾
 → ENV-CLOSE-01…21: 原始窗口环境关闭快照
 → X-5: 在全部 ENV-CLOSE 三联完成后核对唯一账本 ID、路径、exit 与写集
 → A6: 在 X 成功后复核最终结果并写 verdict；X 失败则保留 NOT PASS
```

边界：build 之前只检查 vendor、checkout node_modules、fake-runner 和端口；build 产物（repo/database/migrations/candidate manifest）只能在 C1 后检查。授权按阶段单独书面签发：A-1 仅窗口与只读前置观察；A-2 仅 C/N（candidate/PREP 创建及来源/依赖闭包）；A-3 仅 P/M/plan-final；A-4 仅 freeze 及冻结后 PLAN；A-5 仅一次 E1。每份授权必须列精确命令 ID、写路径、端口、时间窗、停止条件、失败处理及排除项。下游输出不作上游前置条件。R4 记录 A-1…A-5 为 0/5、G-01…G-08 未满足、G-09…G-18 未执行；本轮没有签发授权。任何状态变化都必须有新证据，不能沿用 12-11 的“当前状态”。

### 5.1 未冻结 PLAN 谓词 U1

future baseline PLAN 必须满足以下全部条件：退出码 0；stdout 无 static FAIL；stdout 恰一条 execute FAIL，且逐字为 `    FAIL [execute] the source pin is frozen by an independent acceptance: the bytes of the source are not frozen by an independent acceptance`；无其他 FAIL；stderr 恰一行 `the round would be refused by 1 execute check(s); they are listed above.`；stdout 恰一行 `NL011_ACCEPTANCE_EXECUTE is not set: the round was NOT run. Nothing was started.`；检查行集合与冻后 PLAN 的预期集合一致（仅 source-pin 的状态不同）。若有任何实际文本差异，记为 NOT PASS，不放宽谓词。

### 5.5 冻结后 PLAN 谓词 F4（定义门槛，不运行）

PLAN-FREEZE-POST 只有同时满足以下六项才通过：

1. driver exit 为 0，stdout/stderr 完整归档，且无 static FAIL。
2. source pin 中 `independently_frozen` 为布尔 `true`，`frozen_by` 等于 F-1 review 文件 SHA；冻结 sheet SHA 与 F-3c 记录一致。
3. manifest、closure、capture 与 candidate identity 的路径和 SHA 与 F-2 对账及冻结 sheet 一致，未发生未归因变更。
4. 检查行 ID 集与 PLAN-BASE 完全相同；除 source-pin 冻结状态外，结果和文本逐字一致。
5. stdout 明确报告 `NL011_ACCEPTANCE_EXECUTE is not set: the round was NOT run. Nothing was started.`，且无 Host/renderer 启动证据。
6. `tool.version` 仍按 OPEN 记录；该谓词不改变 H5 NO-GO 或 `NOT_PASS_TOOL_VERSION_OPEN`。

任一项缺失即 PLAN-FREEZE-POST NOT PASS。F4 不得再简称为未定义的“全谓词”。

### 5.2 环境变量与执行环境

R5 独审指出命令文字不等于执行身份。A-1 观察并保存下列非秘密变量的值或 `UNSET`：`NL011_ACCEPTANCE_EXECUTE`、`NL011_ACCEPTANCE_DEADLINE_MS`、`NL011_EVIDENCE_DIR`、`NL011_PREP_ROOT`、`NL011_V2_PORT`、`NL011_VENDOR_ROOT`、`NL011_BASE_ROOT`、`NL011_VENDOR_PARENT`、`NL011_CANDIDATE_ROOT`、`NL011_KEEP_PREP`、`PATH`、`NODE_OPTIONS`、`NODE_PATH`、`HOME`、`TMPDIR`、`LANG`、`LC_ALL`、`TZ`、`NARRALENS_DELIVERY_ROOT`、`NARRALENS_ENABLE_RESEARCH_PROFILE`、`NARRALENS_MEDIA_CAPACITY`。但这些是 A-1 产物，不是 A-1 入口条件。每个变量通过唯一命令 `capture_env <ID> <NAME>` 分别保存到 `<EVID>/environment/<ID>.stdout`、`.stderr`、`.exit`；exit 1 表示未设置，不能把空输出与 unset 混为一谈。`NL011_ACCEPTANCE_EXECUTE=1` 时立即中止，不运行 PLAN。不得把任何未列出的环境变量值写入证据，以免收集凭据。

Orca 必须在启动原始 shell、且任何捕获命令执行前，创建唯一 EVID 根并写入只读 `window-declaration.json`。该文件必须为 EVID 根下的普通文件，内容至少含 EVID、terminal/window ID、Orca 记录的启动时间、原始 cwd、R7 readiness SHA、捕获器定义所在 R7 SHA、declaration 创建时间；Orca 在启动 shell 前提供 declaration 文件绝对路径、SHA-256、`sha256sum`、Python 和 `realpath` 的绝对路径。W-0 必须确认 EVID 与 declaration 均为规范绝对路径、declaration 无符号链接且位于 EVID 根、文件 SHA 与 Orca 提供值相同、JSON 必需字段与启动参数一致、EVID 除 declaration 外为空。工具路径与摘要在后续 T-04/T-06/T-07 捕获中复核；任何不一致都使本轮 NO-GO。缺少字段或文件/参数摘要不匹配即 NO-GO。W-0 将 declaration 路径、SHA、完整内容及 shell 当前 cwd/PID 一并写入证据三联，再创建三个证据子目录；之后才允许执行 ENV/T 捕获。不能把 W-0 之后才生成的 W-1 scope 定义当作先前窗口 declaration。

```bash
capture_env() {
  local id="$1" name="$2" rc io_rc=0 group_rc base
  case "$name" in
    NL011_ACCEPTANCE_EXECUTE|NL011_ACCEPTANCE_DEADLINE_MS|NL011_EVIDENCE_DIR|NL011_PREP_ROOT|NL011_V2_PORT|NL011_VENDOR_ROOT|NL011_BASE_ROOT|NL011_VENDOR_PARENT|NL011_CANDIDATE_ROOT|NL011_KEEP_PREP|PATH|NODE_OPTIONS|NODE_PATH|HOME|TMPDIR|LANG|LC_ALL|TZ|NARRALENS_DELIVERY_ROOT|NARRALENS_ENABLE_RESEARCH_PROFILE|NARRALENS_MEDIA_CAPACITY) ;;
    *) return 64 ;;
  esac
  [[ "$EVID" == /* ]] || return 125
  [[ -d "$EVID/environment" ]] || return 125
  base="$EVID/environment/$id"
  [[ ! -e "$base.stdout" && ! -L "$base.stdout" && ! -e "$base.stderr" && ! -L "$base.stderr" && ! -e "$base.exit" && ! -L "$base.exit" ]] || return 73
  {
    if [[ -v "$name" ]]; then printf '%s' "${!name}" || io_rc=1; rc=0; else rc=1; fi
    :
  } >"$base.stdout" 2>"$base.stderr"
  group_rc=$?
  (( group_rc == 0 && io_rc == 0 )) || return 125
  printf '%s\n' "$rc" >"$base.exit" || return 125
  return "$rc"
}

capture_tool() {
  local id="$1" bin="$2" rc=0 io_rc=0 group_rc path_rc=0 version_rc=0 sha_rc=0 base; shift 2
  case "$id:$bin" in
    T-01:"$ENV_BIN"|T-02:"$BASH_BIN"|T-03:"$NODE_BIN"|T-04:"$PYTHON_BIN"|T-05:"$SS_BIN"|T-06:"$REALPATH_BIN"|T-07:"$SHA256SUM_BIN"|T-08:/bin/sh|T-09:"$GIT_BIN"|T-10:"$CUT_BIN"|T-11:"$FFMPEG_BIN"|T-12:"$FFPROBE_BIN"|T-13:"$MKDIR_BIN"|T-14:"$TEST_BIN"|T-15:"$INSTALL_BIN"|T-16:"$CP_BIN"|T-17:"$MV_BIN"|T-18:"$LN_BIN"|T-19:"$RM_BIN"|T-20:"$STAT_BIN"|T-21:"$PGREP_BIN"|T-22:"$EFFECTIVE_NODE_BIN") ;;
    *) return 64 ;;
  esac
  [[ "$EVID" == /* && "$bin" == /* ]] || return 64
  [[ -d "$EVID/environment" ]] || return 125
  base="$EVID/environment/$id"
  [[ ! -e "$base.stdout" && ! -L "$base.stdout" && ! -e "$base.stderr" && ! -L "$base.stderr" && ! -e "$base.exit" && ! -L "$base.exit" ]] || return 73
  {
    printf 'path=%s\n' "$bin" || io_rc=1
    "$REALPATH_BIN" -e -- "$bin"; path_rc=$?
    if (($#)); then "$bin" "$@"; version_rc=$?; else printf 'version=NOT_SUPPORTED; identity=path+sha256\n' || io_rc=1; fi
    "$SHA256SUM_BIN" -- "$bin"; sha_rc=$?
    printf 'path_exit=%s\nversion_exit=%s\nsha256_exit=%s\n' "$path_rc" "$version_rc" "$sha_rc" || io_rc=1
    if (( path_rc != 0 || version_rc != 0 || sha_rc != 0 )); then rc=1; fi
    :
  } >"$base.stdout" 2>"$base.stderr"
  group_rc=$?
  (( group_rc == 0 && io_rc == 0 )) || return 125
  printf '%s\n' "$rc" >"$base.exit" || return 125
  return "$rc"
}
```

执行环境有唯一顺序。R7 独审 PASS 且 MAIN 另行签发 A-1 只读观察授权后，Orca 必须在启动原始 shell、任何捕获命令之前，提供本轮唯一绝对 `<EVID>` 根和 window declaration。原始 Bash 首先执行 `bootstrap_evidence`，将 Orca 提供的 terminal/window ID、Orca 启动时间、原始 cwd、R7 SHA、捕获定义 SHA 与 shell cwd/PID 写入 W-0 三联，并创建 `environment/`、`steps/`、`route-b/` 三个全新空目录；它不访问源码、生产根或 Host。W-0 的 mkdir 路径必须与后续 T-13 记录的 realpath 一致，否则整轮 STOP。W-0 成功后先逐条执行 ENV-01…ENV-21，再逐条执行 T-01…T-21；完成身份采集后才允许 W-1、W-2、W-3、W-5。W-4 是这 42 条身份采集的逻辑汇总节点，不是另一条命令；T-22 不属于 W-4，须在 N-11 确定 driver 实际 Node 后由 N-12 单独采集。不得先做 W-1/W-2 再回头采集环境。每个 `capture_env ID NAME` 是单独顶层命令，只读白名单变量，写入 `<EVID>/environment/ID.stdout/.stderr/.exit`；unset 值的捕获命令 exit=1 是预期数据。不得对原始 shell 使用 `set -e`。

Orca EVID 根元数据及 W-0 三联解决证据目录创建的 bootstrap 循环；若窗口无法提供唯一 EVID 根/terminal metadata，或任一目录已存在，NO-GO。`capture_env`/`capture_tool` 不创建目录、不覆盖既有 ID 三联。每个工具捕获分别记录 realpath、版本（如支持）、二进制 SHA 与各子命令 exit；任一 realpath/version/hash 命令失败时整条工具记录 exit 非零，不允许后续成功的 sha 命令覆盖此前失败码。真实路径解析器、摘要工具的绝对路径需在 W-0/terminal metadata 中绑定，T-06/T-07 再记录其身份；这属于观察，不宣称独立信任根。记录 `ACTION_PATH`、`PLAN_PATH`、`HOME`、`TMPDIR`、`LC_ALL=C.UTF-8`、`TZ=UTC` 精确值，以及 PATH 中每个可执行目录和每个会被调用的外部程序的绝对路径、版本/身份与 SHA。driver 的 `sanitizedPath()` 会追加固定系统目录，`PLAN_PATH` 不约束 driver 对 Node 的解析；N-11 必须复刻实际顺序，N-12/T-22 绑定解析结果。两组受控 PATH 只能包含经授权并冻结摘要的绝对目录。将 `NODE_OPTIONS`、`NODE_PATH` 及其它未列入白名单的变量从所有受控子进程中移除。构建/prepare/capture 阶段也只用精确白名单显式传入各自所需 `NL011_*` 参数，不继承调用者环境。工具锁模板虽已列出，但真实绝对路径、版本/身份和 SHA 尚未采集；R7 不能冻结。

```bash
bootstrap_evidence() {
  local rc=0 group_rc mkdir_bin sha_line observed_sha declaration_real declaration_check evid_clean=0
  local dotglob_was nullglob_was declaration_line
  local ORCA_REALPATH_PATH="${ORCA_REALPATH_PATH:-}" ORCA_DECLARATION_PATH="${ORCA_DECLARATION_PATH:-}" ORCA_SHA256SUM_PATH="${ORCA_SHA256SUM_PATH:-}" ORCA_PYTHON_PATH="${ORCA_PYTHON_PATH:-}" ORCA_DECLARATION_SHA256="${ORCA_DECLARATION_SHA256:-}" ORCA_TERMINAL_ID="${ORCA_TERMINAL_ID:-}" ORCA_WINDOW_ID="${ORCA_WINDOW_ID:-}" ORCA_WINDOW_STARTED_AT="${ORCA_WINDOW_STARTED_AT:-}" ORCA_WINDOW_CWD="${ORCA_WINDOW_CWD:-}" ORCA_R7_SHA256="${ORCA_R7_SHA256:-}" ORCA_CAPTURE_DEFINITION_SHA256="${ORCA_CAPTURE_DEFINITION_SHA256:-}"
  local -a evid_entries=()
  [[ -n "${EVID:-}" ]] || return 125
  [[ "$EVID" == /* && -d "$EVID" && ! -L "$EVID" ]] || return 125
  [[ ! -e "$EVID/W-0.stdout" && ! -L "$EVID/W-0.stdout" && ! -e "$EVID/W-0.stderr" && ! -L "$EVID/W-0.stderr" && ! -e "$EVID/W-0.exit" && ! -L "$EVID/W-0.exit" ]] || return 73
  dotglob_was=0; shopt -q dotglob || dotglob_was=1
  nullglob_was=0; shopt -q nullglob || nullglob_was=1
  shopt -s dotglob nullglob
  evid_entries=("$EVID"/*)
  (( dotglob_was == 0 )) || shopt -u dotglob
  (( nullglob_was == 0 )) || shopt -u nullglob
  if (( ${#evid_entries[@]} == 1 )) && [[ "${evid_entries[0]:-}" == "$EVID/window-declaration.json" ]]; then evid_clean=1; fi
  (
    if (( evid_clean != 1 )); then
      printf 'W-0 reject: EVID root must contain only the prewritten window declaration before W-0 starts\n' >&2; rc=125
    elif [[ "$ORCA_REALPATH_PATH" != /* || ! -x "$ORCA_REALPATH_PATH" || "$("$ORCA_REALPATH_PATH" -e -- "$EVID")" != "$EVID" ]]; then
      printf 'W-0 reject: EVID is not a canonical absolute directory or realpath identity is unavailable\n' >&2; rc=125
    elif [[ "$ORCA_DECLARATION_PATH" != "$EVID/window-declaration.json" || "$ORCA_DECLARATION_PATH" != /* || ! -f "$ORCA_DECLARATION_PATH" || -L "$ORCA_DECLARATION_PATH" ]]; then
      printf 'W-0 reject: declaration must be the non-symlink EVID/window-declaration.json regular file\n' >&2; rc=125
    elif [[ "$ORCA_SHA256SUM_PATH" != /* || ! -x "$ORCA_SHA256SUM_PATH" || -L "$ORCA_SHA256SUM_PATH" || "$ORCA_PYTHON_PATH" != /* || ! -x "$ORCA_PYTHON_PATH" ]]; then
      printf 'W-0 reject: declared sha256sum/Python executable paths are invalid\n' >&2; rc=125
    elif [[ ! "$ORCA_DECLARATION_SHA256" =~ ^[0-9a-f]{64}$ || -z "${ORCA_TERMINAL_ID:-}" || "$ORCA_TERMINAL_ID" == UNSET || -z "${ORCA_WINDOW_ID:-}" || "$ORCA_WINDOW_ID" == UNSET || -z "${ORCA_WINDOW_STARTED_AT:-}" || -z "${ORCA_WINDOW_CWD:-}" || -z "${ORCA_R7_SHA256:-}" || -z "${ORCA_CAPTURE_DEFINITION_SHA256:-}" ]]; then
      printf 'W-0 reject: required Orca metadata is absent or malformed\n' >&2; rc=125
    elif [[ "$PWD" != "$ORCA_WINDOW_CWD" ]]; then
      printf 'W-0 reject: raw shell cwd differs from Orca declaration\n' >&2; rc=125
    else
      declaration_real="$("$ORCA_REALPATH_PATH" -e -- "$ORCA_DECLARATION_PATH")" || { printf 'W-0 reject: declaration realpath failed\n' >&2; rc=125; }
      if (( rc == 0 )) && [[ "$declaration_real" != "$EVID/window-declaration.json" || "${declaration_real%/*}" != "$EVID" ]]; then printf 'W-0 reject: declaration resolved outside canonical EVID path\n' >&2; rc=125; fi
      if (( rc == 0 )); then
        sha_line="$("$ORCA_SHA256SUM_PATH" -- "$ORCA_DECLARATION_PATH")" || { printf 'W-0 reject: declaration SHA calculation failed\n' >&2; rc=125; }
        observed_sha="${sha_line%% *}"
        if [[ "$observed_sha" != "$ORCA_DECLARATION_SHA256" ]]; then printf 'W-0 reject: declaration SHA differs from Orca metadata\n' >&2; rc=125; fi
      fi
      if (( rc == 0 )); then
        declaration_check="$("$ORCA_PYTHON_PATH" -I -B -c 'import json,sys; d=json.load(open(sys.argv[1],encoding="utf-8")); expected={"evid":sys.argv[2],"terminal_id":sys.argv[3],"window_id":sys.argv[4],"window_started_at":sys.argv[5],"window_cwd":sys.argv[6],"r7_sha256":sys.argv[7],"capture_definition_sha256":sys.argv[8]}; assert all(isinstance(d.get(k),str) and d[k]==v for k,v in expected.items()); assert isinstance(d.get("declaration_created_at"),str) and d["declaration_created_at"]; print("DECLARATION_MATCH")' "$ORCA_DECLARATION_PATH" "$EVID" "$ORCA_TERMINAL_ID" "$ORCA_WINDOW_ID" "$ORCA_WINDOW_STARTED_AT" "$ORCA_WINDOW_CWD" "$ORCA_R7_SHA256" "$ORCA_CAPTURE_DEFINITION_SHA256")" || { printf 'W-0 reject: declaration JSON fields do not match Orca metadata\n' >&2; rc=125; }
        if [[ "$declaration_check" != "DECLARATION_MATCH" ]]; then printf 'W-0 reject: declaration JSON assertion did not pass\n' >&2; rc=125; fi
      fi
    fi
    if (( rc == 0 )); then
      mkdir_bin="$(type -P mkdir)"
      if [[ -z "$mkdir_bin" || "$mkdir_bin" != /* ]]; then rc=127
      elif [[ -e "$EVID/environment" || -L "$EVID/environment" || -e "$EVID/steps" || -L "$EVID/steps" || -e "$EVID/route-b" || -L "$EVID/route-b" ]]; then rc=73
      else "$mkdir_bin" -- "$EVID/environment" "$EVID/steps" "$EVID/route-b" || rc=$?
      fi
    fi
    printf 'evid=%s\ndeclaration_path=%s\ndeclared_sha256=%s\nobserved_sha256=%s\nsha256sum_path=%s\npython_path=%s\nrealpath_path=%s\nterminal_id=%s\nwindow_id=%s\nwindow_started_at=%s\nwindow_cwd=%s\nraw_shell_cwd=%s\nshell_pid=%s\nr7_sha256=%s\ncapture_definition_sha256=%s\nmkdir_path=%s\n' "$EVID" "${ORCA_DECLARATION_PATH:-UNSET}" "${ORCA_DECLARATION_SHA256:-UNSET}" "${observed_sha:-UNSET}" "${ORCA_SHA256SUM_PATH:-UNSET}" "${ORCA_PYTHON_PATH:-UNSET}" "${ORCA_REALPATH_PATH:-UNSET}" "${ORCA_TERMINAL_ID:-UNSET}" "${ORCA_WINDOW_ID:-UNSET}" "${ORCA_WINDOW_STARTED_AT:-UNSET}" "${ORCA_WINDOW_CWD:-UNSET}" "$PWD" "$$" "${ORCA_R7_SHA256:-UNSET}" "${ORCA_CAPTURE_DEFINITION_SHA256:-UNSET}" "${mkdir_bin:-UNSET}" || rc=125
    if [[ -f "$ORCA_DECLARATION_PATH" && ! -L "$ORCA_DECLARATION_PATH" ]]; then while IFS= read -r declaration_line || [[ -n "$declaration_line" ]]; do printf '%s\n' "$declaration_line" || rc=125; done <"$ORCA_DECLARATION_PATH"; fi
    (( rc == 0 )) || printf 'W-0 rejected with code %s\n' "$rc" >&2
    printf 'bootstrap_exit=%s\n' "$rc" || exit 125
    exit "$rc"
  ) >"$EVID/W-0.stdout" 2>"$EVID/W-0.stderr"
  group_rc=$?
  rc=$group_rc
  printf '%s\n' "$rc" >"$EVID/W-0.exit" || return 125
  return "$rc"
}
```

路线 B 开始前，以冻结的白名单从外层 shell 启动一个无 profile 的受控 shell；这个外层传入表中不包含 `NODE_OPTIONS`、`NODE_PATH`、`NARRALENS_DELIVERY_ROOT` 或其它未批准变量：

```bash
"$ENV_BIN" -i PATH="$ACTION_PATH" HOME="$SAFE_HOME" TMPDIR="$SAFE_TMP" LC_ALL=C.UTF-8 TZ=UTC \
  PREP="$PREP" CHECKOUT="$CHECKOUT" EVID="$EVID" ORIGINALS="$ORIGINALS" DRIVER="$DRIVER" \
  READ_ME="$READ_ME" READ_ME_REAL="$READ_ME_REAL" FAKE_RUNNER="$FAKE_RUNNER" ISO="$ISO" \
  DRV_PORT="$DRV_PORT" CAND="$CAND" CAND_PORT="$CAND_PORT" VENDOR_ROOT="$VENDOR_ROOT" \
  ENV_BIN="$ENV_BIN" BASH_BIN="$BASH_BIN" NODE_BIN="$NODE_BIN" PYTHON_BIN="$PYTHON_BIN" SS_BIN="$SS_BIN" \
  REALPATH_BIN="$REALPATH_BIN" SHA256SUM_BIN="$SHA256SUM_BIN" NODE_REAL="$NODE_REAL" SOURCE_ROOT="$SOURCE_ROOT" \
  GIT_BIN="$GIT_BIN" CUT_BIN="$CUT_BIN" FFMPEG_BIN="$FFMPEG_BIN" FFPROBE_BIN="$FFPROBE_BIN" \
  MKDIR_BIN="$MKDIR_BIN" TEST_BIN="$TEST_BIN" INSTALL_BIN="$INSTALL_BIN" CP_BIN="$CP_BIN" \
  MV_BIN="$MV_BIN" LN_BIN="$LN_BIN" RM_BIN="$RM_BIN" STAT_BIN="$STAT_BIN" PGREP_BIN="$PGREP_BIN" \
  ACTION_PATH="$ACTION_PATH" PLAN_PATH="$PLAN_PATH" SAFE_HOME="$SAFE_HOME" SAFE_TMP="$SAFE_TMP" \
  PLAN_DEADLINE="$PLAN_DEADLINE" Q="$Q" REVIEW_SHA="$REVIEW_SHA" HOST_MARKER="$HOST_MARKER" \
  "$BASH_BIN" --noprofile --norc
```

这个干净 shell 中定义唯一 PLAN helper。`NARRALENS_DELIVERY_ROOT` 在 clean environment 中保持 **UNSET**（因此 driver 应报告无遗留配置）；`NARRALENS_ENABLE_RESEARCH_PROFILE=0` 显式固定；`NARRALENS_MEDIA_CAPACITY` 在 plan 子进程保持 UNSET，按 `src/host/media-admission.ts` 的 `MEDIA_ADMISSION_DEFAULT_CAPACITY=1` 解释，不将其环境值带入 PLAN。`NL011_ACCEPTANCE_EXECUTE` 不传入；`PREP`、port、批准的 deadline 与该命令唯一 evidence 子目录逐次显式传入。`env -i` 使 `NODE_OPTIONS`、`NODE_PATH` 以及任何其它未批准值不可能穿透：

```bash
plan_driver() {
  local id="$1"
  [[ "$id" =~ ^(PLAN-BASE|PLAN-FINAL|PLAN-FREEZE-PRE|PLAN-FREEZE-POST|M-[A-E]-[24])$ && -d "$EVID/route-b" && ! -e "$EVID/route-b/${id}.driver-evidence" ]] || return 125
  "$MKDIR_BIN" -p "$EVID/route-b/${id}.driver-evidence" || return 125
  "$ENV_BIN" -i PATH="$PLAN_PATH" HOME="$SAFE_HOME" TMPDIR="$SAFE_TMP" LC_ALL=C.UTF-8 TZ=UTC \
    NL011_PREP_ROOT="$PREP" NL011_V2_PORT="$DRV_PORT" \
    NL011_ACCEPTANCE_DEADLINE_MS="$PLAN_DEADLINE" \
    NL011_EVIDENCE_DIR="$EVID/route-b/${id}.driver-evidence" \
    NARRALENS_ENABLE_RESEARCH_PROFILE=0 "$NODE_BIN" --import tsx "$DRIVER"
}
```

各 future 阶段仍需按 A-1…A-5 分别复核并绑定自己的环境白名单；路线 B clean env 不能替代窗口来源快照。R4 记录的默认 deadline 900000ms 和 evidence 路径仅为历史值；本轮没有采集新的运行状态，也未签发授权。

## 6. 路线 B：五变异命令与证据三联（全部未执行）

路线 B 为唯一采用路线，因为当前 mutation helper 的 `plan()` 丢弃子进程 stderr/退出信息；其 JSON 中 `green_after_restore = !green.refused` 不能证明 U1 全谓词。每个命令的 stdout、stderr、exit 写到该 ID 唯一文件：`<EVID>/steps/<ID>.stdout`、`<EVID>/steps/<ID>.stderr`、`<EVID>/steps/<ID>.exit`。exit 文件只含十进制退出码和一个 LF。不得合并日志或只保存 helper 的总摘要。

未来受控 shell 使用以下捕获函数（本报告不执行）：

```bash
run_step() {
  local id="$1" cwd="$2" rc base; shift 2
  [[ "$id" =~ ^[A-Za-z0-9.-]+$ && "$EVID" == /* && "$cwd" == /* && -d "$cwd" && -d "$EVID/steps" ]] || return 125
  base="$EVID/steps/$id"
  [[ ! -e "$base.stdout" && ! -L "$base.stdout" && ! -e "$base.stderr" && ! -L "$base.stderr" && ! -e "$base.exit" && ! -L "$base.exit" ]] || return 73
  : >"$base.stdout" || return 125
  : >"$base.stderr" || return 125
  (
    cd "$cwd" || exit 125
    "$@"
  ) >>"$base.stdout" 2>>"$base.stderr"
  rc=$?
  printf '%s\n' "$rc" >"$base.exit" || return 125
  return "$rc"
}
```

`PREP`、`CHECKOUT`、`EVID`、`ORIGINALS`、`DRIVER`、`READ_ME`、`READ_ME_REAL`、`FAKE_RUNNER`、`ISO`、`DRV_PORT`、`ENV_BIN`、`BASH_BIN`、`NODE_BIN`、`ACTION_PATH`、`PLAN_PATH`、`SAFE_HOME`、`SAFE_TMP`、`PLAN_DEADLINE` 必须由 A-1 绑定并进入上方 clean shell；`EVID/steps` 与 `EVID/route-b` 必须是本轮新建空目录；原始 shell 环境与工具观察发生在进入 clean shell 前。调用者不得启用 `set -e` 让非零 PLAN 在三联写入前被 shell 中止；每一步按 exit 文件与下表判据停/续。`run_step` 每次 invocation 是一条顶层命令，ID 唯一。

### 6.1 变异前只读基线/原字节备份

下面五条在任何变异之前逐条执行。每条也各自保留 stdout/stderr/exit。备份根 `<ORIGINALS>` 必须是新空目录且处于证据授权路径内；`cp` 失败或源摘要与 §4/本轮 CAND/PREP SHA 不一致即停。

| ID | 唯一命令（调用时第二参数固定为 cwd=`<PREP>/repo`） | 期望 |
|---|---|---|
| B-A | `run_step B-A "$PREP/repo" "$BASH_BIN" --noprofile --norc -c 'install -D "$DRIVER" "$ORIGINALS/driver.ts" && sha256sum "$DRIVER" "$ORIGINALS/driver.ts"'` | exit 0，两摘要完全相同 |
| B-B | `run_step B-B "$PREP/repo" "$BASH_BIN" --noprofile --norc -c 'install -D "$FAKE_RUNNER" "$ORIGINALS/fake-runner.mjs" && sha256sum "$FAKE_RUNNER" "$ORIGINALS/fake-runner.mjs"'` | exit 0，两摘要完全相同 |
| B-C | `run_step B-C "$PREP/repo" "$BASH_BIN" --noprofile --norc -c 'install -D "$PREP/repo/pnpm-lock.yaml" "$ORIGINALS/pnpm-lock.yaml" && sha256sum "$PREP/repo/pnpm-lock.yaml" "$ORIGINALS/pnpm-lock.yaml"'` | exit 0，两摘要完全相同 |
| B-D | `run_step B-D "$PREP/repo" "$BASH_BIN" --noprofile --norc -c 'test "$(realpath -e "$READ_ME")" = "$READ_ME_REAL" && install -D "$READ_ME_REAL" "$ORIGINALS/react-README.md" && sha256sum "$READ_ME_REAL" "$ORIGINALS/react-README.md"'` | exit 0；`READ_ME_REAL` 必须经 realpath 重新验证且在 PREP/node_modules 内 |
| B-E | `run_step B-E "$PREP/repo" "$BASH_BIN" --noprofile --norc -c 'test -d "$PREP/repo/node_modules" && test ! -L "$PREP/repo/node_modules" && "$NODE_BIN" --input-type=module -e '\''const{auditModuleTree}=await import(process.env.ISO+"/nl011-v2-isolated-modules.mjs");console.log(auditModuleTree(process.argv[1],process.argv[1]+"/node_modules").digest)'\'' "$PREP/repo" && stat -c "%d:%i:%F" "$PREP/repo/node_modules"'` | exit 0；目录必须是实体目录，保存 link inventory digest 与 dev:inode；健康判据不调用 readlink |

### 6.2 逐项 mutation / PLAN / restore / PLAN

PLAN 命令统一调用 §5.2 定义的 `plan_driver <ID>`。它用 `env -i` 构造环境白名单并使用已 pin 的绝对 `NODE_BIN`；每一行仍是具唯一 ID 的独立顶层命令，cwd 由 run_step 的第二参数显式指定；路线 B 固定 `<PREP>/repo`，证据分别写入对应 ID 的 stdout/stderr/exit 和 driver evidence 子目录。不得把这些命令执行成一个批处理循环。

| ID | 唯一命令 | expected / evidence |
|---|---|---|
| M-A-1 | `run_step M-A-1 "$PREP/repo" "$BASH_BIN" --noprofile --norc -c 'printf "\\n// NL011 mutation A\\n" >> "$DRIVER" && sha256sum "$DRIVER"'` | exit 0；摘要与 B-A 源摘要不同；stdout/stderr/exit 三联 |
| M-A-2 | `run_step M-A-2 "$PREP/repo" plan_driver M-A-2` | exit 2；PLAN stdout 至少一行 static FAIL；stderr/摘要与该失败单独核对 |
| M-A-3 | `run_step M-A-3 "$PREP/repo" "$BASH_BIN" --noprofile --norc -c 'install -D "$ORIGINALS/driver.ts" "$DRIVER" && sha256sum "$ORIGINALS/driver.ts" "$DRIVER"'` | exit 0；两 SHA 与 B-A 一致 |
| M-A-4 | `run_step M-A-4 "$PREP/repo" plan_driver M-A-4` | exit 0 且 U1-1…U1-7 全部成立 |
| M-B-1 | `run_step M-B-1 "$PREP/repo" "$BASH_BIN" --noprofile --norc -c 'printf "\\n// NL011 mutation B\\n" >> "$FAKE_RUNNER" && sha256sum "$FAKE_RUNNER"'` | exit 0；摘要与 B-B 不同 |
| M-B-2 | `run_step M-B-2 "$PREP/repo" plan_driver M-B-2` | exit 2；至少一条 static FAIL，证据独立 |
| M-B-3 | `run_step M-B-3 "$PREP/repo" "$BASH_BIN" --noprofile --norc -c 'install -D "$ORIGINALS/fake-runner.mjs" "$FAKE_RUNNER" && sha256sum "$ORIGINALS/fake-runner.mjs" "$FAKE_RUNNER"'` | exit 0；两 SHA 与 B-B 一致 |
| M-B-4 | `run_step M-B-4 "$PREP/repo" plan_driver M-B-4` | exit 0 且 U1-1…U1-7 全部成立 |
| M-C-1 | `run_step M-C-1 "$PREP/repo" "$BASH_BIN" --noprofile --norc -c 'printf "\\n# NL011 mutation C\\n" >> "$PREP/repo/pnpm-lock.yaml" && sha256sum "$PREP/repo/pnpm-lock.yaml"'` | exit 0；摘要与 B-C 不同 |
| M-C-2 | `run_step M-C-2 "$PREP/repo" plan_driver M-C-2` | exit 2；至少一条 static FAIL，证据独立 |
| M-C-3 | `run_step M-C-3 "$PREP/repo" "$BASH_BIN" --noprofile --norc -c 'install -D "$ORIGINALS/pnpm-lock.yaml" "$PREP/repo/pnpm-lock.yaml" && sha256sum "$ORIGINALS/pnpm-lock.yaml" "$PREP/repo/pnpm-lock.yaml"'` | exit 0；两 SHA 与 B-C 一致 |
| M-C-4 | `run_step M-C-4 "$PREP/repo" plan_driver M-C-4` | exit 0 且 U1-1…U1-7 全部成立 |
| M-D-1 | `run_step M-D-1 "$PREP/repo" "$BASH_BIN" --noprofile --norc -c 'printf "\\n<!-- NL011 mutation D -->\\n" >> "$READ_ME_REAL" && sha256sum "$READ_ME_REAL"'` | exit 0；先确认 readme realpath 在 PREP 自身 node_modules 内；摘要与 B-D 不同 |
| M-D-2 | `run_step M-D-2 "$PREP/repo" plan_driver M-D-2` | exit 2；至少一条 static FAIL，证据独立 |
| M-D-3 | `run_step M-D-3 "$PREP/repo" "$BASH_BIN" --noprofile --norc -c 'install -D "$ORIGINALS/react-README.md" "$READ_ME_REAL" && sha256sum "$ORIGINALS/react-README.md" "$READ_ME_REAL"'` | exit 0；两 SHA 与 B-D 一致 |
| M-D-4 | `run_step M-D-4 "$PREP/repo" plan_driver M-D-4` | exit 0 且 U1-1…U1-7 全部成立 |
| M-E-1 | `run_step M-E-1 "$PREP/repo" "$BASH_BIN" --noprofile --norc -c 'test ! -e "$PREP/node_modules.materialized" && test -d "$PREP/repo/node_modules" && test ! -L "$PREP/repo/node_modules" && mv "$PREP/repo/node_modules" "$PREP/node_modules.materialized" && ln -s "$CHECKOUT/node_modules" "$PREP/repo/node_modules" && test -L "$PREP/repo/node_modules" && realpath -e "$PREP/repo/node_modules"'` | exit 0；新链接解析到 checkout 共享依赖树；shared tree 只读，不修改 |
| M-E-2 | `run_step M-E-2 "$PREP/repo" plan_driver M-E-2` | exit 2；至少一条 static FAIL；不能把 node import 失败当作本测试成立，需在 stderr/stdout 证明 driver 启动并被静态 closure 拒绝 |
| M-E-3 | `run_step M-E-3 "$PREP/repo" "$BASH_BIN" --noprofile --norc -c 'test -L "$PREP/repo/node_modules" && rm -- "$PREP/repo/node_modules" && mv "$PREP/node_modules.materialized" "$PREP/repo/node_modules" && test -d "$PREP/repo/node_modules" && test ! -L "$PREP/repo/node_modules" && stat -c "%d:%i:%F" "$PREP/repo/node_modules" && "$NODE_BIN" --input-type=module -e '\''const{auditModuleTree}=await import(process.env.ISO+"/nl011-v2-isolated-modules.mjs");console.log(auditModuleTree(process.argv[1],process.argv[1]+"/node_modules").digest)'\'' "$PREP/repo"'` | exit 0；恢复为实体目录，inventory digest 和 dev:inode 均与 B-E 一致；不以 readlink 在健康目录上成功作为判据 |
| M-E-4 | `run_step M-E-4 "$PREP/repo" plan_driver M-E-4` | exit 0 且 U1-1…U1-7 全部成立 |

顺序严格为 B-A…B-E → 对 A 做 M-A-1…4 → B → C → D → E → 整树 `plan-final`。每个 PLAN 由 `plan_driver` 重新创建最小环境；`NL011_ACCEPTANCE_EXECUTE`、`NODE_OPTIONS`、`NODE_PATH`、`NARRALENS_DELIVERY_ROOT` 均不进入子进程，`NARRALENS_ENABLE_RESEARCH_PROFILE=0` 显式绑定。每次复原要比较原字节 SHA；复原后 PLAN 的 U1 全谓词通过后才可进入下一项。任一复原失败、证据三联缺失、共享目录被写或需要人工猜测命令均立即停止并作废这一轮。不要运行当前 helper 替代这些独立三联。

### 6.3 R7 执行账本草案（未完成、未冻结、未复核；全部建议步骤均未执行）

下表是尚待闭合的 ID 注册表草案，不可视为完整账本或 readiness PASS。§3 DAG 的阶段节点映射到下列唯一映射表中的一个或多个明细 ID；§6.1/§6.2 变异节点也映射到命令 ID。每条执行命令只属于一个 DAG 子节点；聚合门控节点可消费多个子节点的证据，不得把同一执行 ID 复制为两个命令。只允许按单条 `run_step <ID> ...` 调用，不允许批处理循环。普通 `run_step` 记录写入 `<EVID>/steps/<ID>.stdout/.stderr/.exit`；ENV/T 身份观察写入 `<EVID>/environment/<ID>.stdout/.stderr/.exit`。`run_step` 要求 `EVID/steps` 预先存在且为空；它拒绝复用既有 ID，若 stdout/stderr/exit 任一文件无法建立或 exit 文件写入失败即 STOP，不以命令本身的 exit 覆盖证据写入失败。cwd 由行中声明固定；ENV/T 在原始窗口 shell 执行，不进入隔离 shell。占位变量须在 A-1 逐项绑定并进入窗口清单；目前不具备这些值，不得执行。

#### §5 DAG 节点到唯一账本 ID 的闭合表（候选映射，待双向复核）

| §5 DAG 节点 | 账本 ID 集合 | 节点性质 |
|---|---|---|
| G-03 resource budget / stop conditions | RES-01 | MAIN 具名、带 SHA 的只读观察预算回执；必须先于 W-0；不授权启动服务或重型任务 |
| W 窗口身份采集 | W-0、W-4、ENV-01…ENV-21、T-01…T-21 | W-0 是唯一 bootstrap 命令；W-4 是汇总门控回执，不另执行；每个 ENV/T ID 是独立原始 shell 采集命令 |
| W 声明、开窗、生产根快照、端口观察 | W-1、W-2、W-3、W-5 | 独立 `run_step` 命令 |
| C0 build 前置 | C-0a…C-0c | 三个独立前置检查命令 |
| C1 isolated candidate build | C-1 | 单一 build 命令 |
| C2 build 产物/ledger SHA | C-2a…C-2d | 四个独立产物检查命令 |
| C3 prepare | C-3 | 单一 prepare 命令 |
| C4 candidate capture | C-4 | 单一 capture 命令 |
| C5 database readback | C-5a、C-5b | candidate 与 PREP 分别读回 |
| C6 identity / manifest / closure | C-6a…C-6c | 三个独立摘要/身份核对命令 |
| N 来源与工具闭包 | N-00a…N-00d、N-01…N-13、T-22 | N-12 是执行账本 ID，其唯一命令为 `capture_tool T-22`；T-22 是被采集工具记录，不是第二条 run_step |
| P unsigned baseline PLAN | PLAN-BASE | 独立 PLAN 命令 |
| M 原字节备份 | B-A…B-E | §6.1 五条独立 run_step 命令 |
| M 单项变异、拒绝 PLAN、原字节复原、复原 PLAN | M-A-1…M-E-4 | 五组、每组四条独立命令 |
| M 最终整树 PLAN | PLAN-FINAL | 独立 PLAN 命令 |
| F freeze 前 PLAN | PLAN-FREEZE-PRE | 独立 PLAN 命令 |
| F 独立复核与 MAIN 八类对账 | F-1、F-2 | 两份独立、有摘要的审阅回执，不是 shell 命令 |
| F unsigned sheet 备份、冻结标记、冻结摘要 | F-3a…F-3c | 三条独立 run_step 命令；另需 A-4 授权 |
| F freeze 后 PLAN | PLAN-FREEZE-POST | 独立 PLAN 命令；另需 A-4 授权 |
| E single execute | E-1 | 单次执行命令；另需具名 A-5 授权，本轮禁止 |
| X listener/process/cleanup/root/scope checks | X-1a、X-1b、X-2、X-3、X-4a、X-4b | 六条独立 run_step 命令 |
| X 关闭环境复读 | ENV-CLOSE-01…ENV-CLOSE-21 | 每项独立原始 shell capture_env 命令 |
| X 最终账本与写集闭合 | X-5 | MAIN 只读收尾回执；不执行新验证命令 |
| A6 最终结果判定 | A6-01…A6-05 | X 成功之后的五份独立结果复核回执，不是 shell 命令 |

双向复核须展开所有范围（例如 M-A-1…M-E-4 和 ENV-CLOSE-01…21）逐一比较：映射表的 ID 集必须与后续命令/回执注册表严格相等、每个执行 ID 唯一出现、每个 §5 可执行节点至少映射一个命令、非执行汇总节点必须声明回执而不得伪装命令。以上映射目前是作者声明，不等于已证明闭合；需由静态核对和独立复核者从冻结字节重新计算。

| DAG 节点 | 唯一账本 ID | 精确命令或唯一命令定义 | cwd / 前置 | 通过判据 |
|---|---|---|---|---|
| G-03 resource budget / stop conditions | RES-01 | MAIN 签发的只读预算回执；不运行命令、不预留实际资源 | A-1 前；包含预算依据与采集时间、责任人及停止条件 | 带 SHA；CPU 并发/时长、内存/临时盘停止线、GPU 预约时长或明确“不使用 GPU”、候选/driver 端口范围均明确；不设固定 16 GiB 门槛；否则 STOP |
| W evidence bootstrap | W-0 | `bootstrap_evidence`（§5.2 中的唯一函数定义；只建本轮 EVID 下的三个空证据子目录） | 原始 Orca 窗口 shell；Orca 已在首条 shell 命令前提供唯一 EVID 根、规范 `window-declaration.json`、声明 SHA、Python/realpath/sha256sum 绝对路径 | exit 0；W-0 三联完整并记录声明路径/SHA/内容及 shell cwd/PID，声明字段与窗口参数匹配，三个子目录均新建为空；mkdir 绝对路径与 T-13 一致；否则 STOP |
| W 窗口声明 | W-1 | `run_step W-1 "$CHECKOUT" "$PYTHON_BIN" -I -B "$Q/round11-evidence/make-scope-snapshot.py" define` | `<CHECKOUT>`；工具 SHA 已绑定 | exit 0；scope 定义文件与摘要存在；不得声称当前窗口已开 |
| W scope-open | W-2 | `run_step W-2 "$CHECKOUT" "$PYTHON_BIN" -I -B "$Q/round11-evidence/make-scope-snapshot.py" open` | `<CHECKOUT>`；W-1 exit 0 | exit 0；window-open 与 scope manifest 生成 |
| W production roots before | W-3 | `run_step W-3 "$CHECKOUT" "$BASH_BIN" "$Q/nl011-v2-original-roots-guard.sh" snapshot "$EVID"` | `<CHECKOUT>`；证据目录新空 | exit 0；两个生产根完整 before 清单 |
| W variable/tool identity capture | W-4 | 逻辑汇总节点，由 ENV-01…ENV-21 与 T-01…T-21 子步骤构成；本行不是额外命令。T-22 属于 N-12 后置工具身份采集 | W-0 exit 0 后，在原始窗口 shell cwd 逐项采集；外部 window declaration 已先于 shell 捕获建立 | ENV/T-01…T-21 均有唯一 ID 与独立三联；T-22 在 N-11 后另行记录；否则 STOP |
#### A-1 环境原值命令（不可合并）

每个变量都在原始窗口 shell 中执行一次下列独立命令。ID、变量名和证据路径由下面冻结表完全枚举。`capture_env` 是 §5.2 定义的函数；它自身按 ID 输出独立 stdout/stderr/exit 三联，不通过 clean-shell 的 `run_step`。

| ID | 唯一命令 |
|---|---|
| ENV-01 | `capture_env ENV-01 NL011_ACCEPTANCE_EXECUTE`（原始窗口 shell；证据 ID `ENV-01`） |
| ENV-02 | `capture_env ENV-02 NL011_ACCEPTANCE_DEADLINE_MS`（原始窗口 shell；证据 ID `ENV-02`） |
| ENV-03 | `capture_env ENV-03 NL011_EVIDENCE_DIR`（原始窗口 shell；证据 ID `ENV-03`） |
| ENV-04 | `capture_env ENV-04 NL011_PREP_ROOT`（原始窗口 shell；证据 ID `ENV-04`） |
| ENV-05 | `capture_env ENV-05 NL011_V2_PORT`（原始窗口 shell；证据 ID `ENV-05`） |
| ENV-06 | `capture_env ENV-06 NL011_VENDOR_ROOT`（原始窗口 shell；证据 ID `ENV-06`） |
| ENV-07 | `capture_env ENV-07 NL011_BASE_ROOT`（原始窗口 shell；证据 ID `ENV-07`） |
| ENV-08 | `capture_env ENV-08 NL011_VENDOR_PARENT`（原始窗口 shell；证据 ID `ENV-08`） |
| ENV-09 | `capture_env ENV-09 NL011_CANDIDATE_ROOT`（原始窗口 shell；证据 ID `ENV-09`） |
| ENV-10 | `capture_env ENV-10 NL011_KEEP_PREP`（原始窗口 shell；证据 ID `ENV-10`） |
| ENV-11 | `capture_env ENV-11 PATH`（原始窗口 shell；证据 ID `ENV-11`） |
| ENV-12 | `capture_env ENV-12 NODE_OPTIONS`（原始窗口 shell；证据 ID `ENV-12`） |
| ENV-13 | `capture_env ENV-13 NODE_PATH`（原始窗口 shell；证据 ID `ENV-13`） |
| ENV-14 | `capture_env ENV-14 HOME`（原始窗口 shell；证据 ID `ENV-14`） |
| ENV-15 | `capture_env ENV-15 TMPDIR`（原始窗口 shell；证据 ID `ENV-15`） |
| ENV-16 | `capture_env ENV-16 LANG`（原始窗口 shell；证据 ID `ENV-16`） |
| ENV-17 | `capture_env ENV-17 LC_ALL`（原始窗口 shell；证据 ID `ENV-17`） |
| ENV-18 | `capture_env ENV-18 TZ`（原始窗口 shell；证据 ID `ENV-18`） |
| ENV-19 | `capture_env ENV-19 NARRALENS_DELIVERY_ROOT`（原始窗口 shell；证据 ID `ENV-19`） |
| ENV-20 | `capture_env ENV-20 NARRALENS_ENABLE_RESEARCH_PROFILE`（原始窗口 shell；证据 ID `ENV-20`） |
| ENV-21 | `capture_env ENV-21 NARRALENS_MEDIA_CAPACITY`（原始窗口 shell；证据 ID `ENV-21`） |

| T-01 | `capture_tool T-01 "$ENV_BIN" --version` |
| T-02 | `capture_tool T-02 "$BASH_BIN" --version` |
| T-03 | `capture_tool T-03 "$NODE_BIN" --version` |
| T-04 | `capture_tool T-04 "$PYTHON_BIN" --version` |
| T-05 | `capture_tool T-05 "$SS_BIN" -V` |
| T-06 | `capture_tool T-06 "$REALPATH_BIN" --version` |
| T-07 | `capture_tool T-07 "$SHA256SUM_BIN" --version` |
| T-08 | `capture_tool T-08 /bin/sh`（无版本参数；只记录解析路径与 SHA） |
| T-09 | `capture_tool T-09 "$GIT_BIN" --version` |
| T-10 | `capture_tool T-10 "$CUT_BIN" --version` |
| T-11 | `capture_tool T-11 "$FFMPEG_BIN" -version` |
| T-12 | `capture_tool T-12 "$FFPROBE_BIN" -version` |
| T-13 | `capture_tool T-13 "$MKDIR_BIN" --version` |
| T-14 | `capture_tool T-14 "$TEST_BIN"`（无版本参数；捕获器只记录 realpath、标记与 SHA，不执行 test） |
| T-15 | `capture_tool T-15 "$INSTALL_BIN" --version` |
| T-16 | `capture_tool T-16 "$CP_BIN" --version` |
| T-17 | `capture_tool T-17 "$MV_BIN" --version` |
| T-18 | `capture_tool T-18 "$LN_BIN" --version` |
| T-19 | `capture_tool T-19 "$RM_BIN" --version` |
| T-20 | `capture_tool T-20 "$STAT_BIN" --version` |
| T-21 | `capture_tool T-21 "$PGREP_BIN" --version` |

| W ports | W-5 | `run_step W-5 "$CHECKOUT" "$SS_BIN" -ltn` | `<CHECKOUT>`；工具身份固定 | exit 0；检查输出中候选/driver 端口均未监听 |
| C precondition vendor | C-0a | `run_step C-0a "$CHECKOUT" test -d "$VENDOR_ROOT"` | `<CHECKOUT>`；A-2 单独授权之后 | exit 0，否则 STOP |
| C precondition node_modules | C-0b | `run_step C-0b "$CHECKOUT" test -d "$CHECKOUT/node_modules"` | `<CHECKOUT>`；C-0a exit 0 | exit 0，否则 STOP |
| C precondition fake-runner | C-0c | `run_step C-0c "$CHECKOUT" test -f "$CHECKOUT/tests/fixtures/fake-runner.mjs"` | `<CHECKOUT>`；C-0b exit 0 | exit 0，否则 STOP |
| C candidate build | C-1 | `run_step C-1 "$CHECKOUT" "$ENV_BIN" -i PATH="$ACTION_PATH" HOME="$SAFE_HOME" TMPDIR="$SAFE_TMP" LC_ALL=C.UTF-8 TZ=UTC "$NODE_BIN" "$Q/nl011-v2-candidate-build.mjs" --root "$CAND" --port "$CAND_PORT"` | `<CHECKOUT>`；C-0全过，CAND 新空，CAND 写入已授权 | exit 0；candidate JSON 存在且完整字段可读；记录子 Host PID/端口终止证据 |
| C output repo | C-2a | `run_step C-2a "$CHECKOUT" test -d "$CAND/repo"` | `<CHECKOUT>`；C-1 exit 0 | exit 0 |
| C output database | C-2b | `run_step C-2b "$CHECKOUT" test -f "$CAND/runtime/host.sqlite"` | `<CHECKOUT>`；C-2a exit 0 | exit 0 |
| C output migrations | C-2c | `run_step C-2c "$CHECKOUT" test -d "$CAND/repo/var/migrations"` | `<CHECKOUT>`；C-2b exit 0 | exit 0 |
| C candidate ledger SHA shape | C-2d | `run_step C-2d "$CHECKOUT" "$PYTHON_BIN" -I -B -c 'import json,re,sys; x=json.load(open(sys.argv[1],encoding="utf-8")); h=x["ledger"]["sha256"]; assert re.fullmatch(r"[0-9a-f]{64}",h)' "$CAND/evidence/candidate.json"` | `<CHECKOUT>`；C-2c exit 0 | exit 0；ledger SHA 是 64 位小写十六进制 |
| C prepare | C-3 | `run_step C-3 "$CHECKOUT" "$ENV_BIN" -i PATH="$ACTION_PATH" HOME="$SAFE_HOME" TMPDIR="$SAFE_TMP" LC_ALL=C.UTF-8 TZ=UTC NL011_BASE_ROOT="$CAND" NL011_PREP_ROOT="$PREP" NL011_VENDOR_ROOT="$VENDOR_ROOT" NL011_KEEP_PREP=1 NARRALENS_ENABLE_RESEARCH_PROFILE=0 "$NODE_BIN" --import tsx "$Q/nl011-v2-materialize-host-prepare.ts" prepare` | `<CHECKOUT>`；C-2全过，PREP新空 | exit 0；capture/sheet/manifest/closure/preparation/roots证据存在，输入/输出sha都归档 |
| C isolated candidate capture | C-4 | `run_step C-4 "$ISO" "$ENV_BIN" -i PATH="$ACTION_PATH" HOME="$SAFE_HOME" TMPDIR="$SAFE_TMP" LC_ALL=C.UTF-8 TZ=UTC "$NODE_BIN" "$Q/nl011-v2-candidate-capture.mjs" --candidate "$CAND" --prep "$PREP"` | cwd=`<ISO>`；C-3 exit 0 | exit 0；candidate/prep DB identity 与 dependency containment predicates均真实可读 |
| C candidate database readback | C-5a | `run_step C-5a "$PREP/repo" "$NODE_BIN" "$Q/round9-evidence/readback.mjs" "$CAND/runtime/host.sqlite"` | `<PREP>/repo`；C-3 exit 0 | exit 0；与 C-5b 输出逐字节一致 |
| C prepared database readback | C-5b | `run_step C-5b "$PREP/repo" "$NODE_BIN" "$Q/round9-evidence/readback.mjs" "$PREP/runtime/host.sqlite"` | `<PREP>/repo`；C-3 exit 0 | exit 0；与 C-5a 输出逐字节一致 |
| C candidate identity | C-6a | `run_step C-6a "$CHECKOUT" "$PYTHON_BIN" -I -B -c 'import hashlib,json,sys; c=json.load(open(sys.argv[1],encoding="utf-8")); s=json.load(open(sys.argv[2],encoding="utf-8")); root=s["source_pin"]["base_root"]; ledger=c["ledger"]["sha256"]; expected="nl011-v2-candidate-"+hashlib.sha256((root+"\n"+ledger).encode()).hexdigest()[:16]; assert s["source_pin"]["candidate_id"]==expected' "$CAND/evidence/candidate.json" "$PREP/acceptance-inputs.json"` | `<CHECKOUT>`；C-4/C-5 exit 0 | recomputed candidate id exactly equals source_pin |
| C manifest SHA | C-6b | `run_step C-6b "$CHECKOUT" "$PYTHON_BIN" -I -B -c 'import hashlib,json,sys; s=json.load(open(sys.argv[1],encoding="utf-8")); p=s["manifest_path"]; h=hashlib.sha256(open(p,"rb").read()).hexdigest(); assert h==s["manifest_sha256"]' "$PREP/acceptance-inputs.json"` | `<CHECKOUT>`；C-3 exit 0 | SHA equals source pin manifest digest |
| C closure SHA | C-6c | `run_step C-6c "$CHECKOUT" "$PYTHON_BIN" -I -B -c 'import hashlib,json,sys; s=json.load(open(sys.argv[1],encoding="utf-8")); p=s["source_pin"]["closure_manifest_path"]; h=hashlib.sha256(open(p,"rb").read()).hexdigest(); assert h==s["source_pin"]["closure_manifest_sha256"]' "$PREP/acceptance-inputs.json"` | `<CHECKOUT>`；C-3 exit 0 | SHA equals source pin closure digest; required-file closure independently checked in F-2 |
| N driver SHA | N-01 | `run_step N-01 "$PREP/repo" sha256sum docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts` | `<PREP>/repo`；C-3成功 | SHA 等于当前冻结来源值 |
| N fake-runner SHA | N-02 | `run_step N-02 "$PREP/repo" sha256sum tests/fixtures/fake-runner.mjs` | `<PREP>/repo`；C-3成功 | SHA 等于来源树的精确字节 SHA |
| N lock SHA | N-03 | `run_step N-03 "$PREP/repo" sha256sum pnpm-lock.yaml` | `<PREP>/repo`；C-3成功 | SHA 等于来源树的精确字节 SHA |
| N README realpath | N-04 | `run_step N-04 "$PREP/repo" realpath -e node_modules/react/README.md` | `<PREP>/repo`；C-3成功 | exit 0；解析路径位于 PREP 自己的 node_modules 内 |
| N README SHA | N-05 | `run_step N-05 "$PREP/repo" "$BASH_BIN" --noprofile --norc -c 'p=$(realpath -e node_modules/react/README.md) && test "$p" = "$READ_ME_REAL" && sha256sum "$p"'` | `<PREP>/repo`；N-04成功；`READ_ME_REAL` 已绑定 | SHA 等于冻结的依赖实际文件 SHA；路径核验在 run_step cwd 内执行 |
| N module inventory | N-06 | `run_step N-06 "$PREP/repo" "$NODE_BIN" --input-type=module -e 'import{pathToFileURL}from"node:url";const{auditModuleTree}=await import(pathToFileURL(process.argv[1]));console.log(auditModuleTree(process.argv[2],process.argv[2]+"/node_modules").digest)' "$ISO/nl011-v2-isolated-modules.mjs" "$PREP/repo"` | `<PREP>/repo`；ISO helper SHA冻结 | 与 preparation/candidate inventory 值逐一对账 |
| N modules directory | N-07 | `run_step N-07 "$PREP/repo" test -d node_modules` | `<PREP>/repo`；C-3成功 | exit 0 |
| N modules not symlink | N-08 | `run_step N-08 "$PREP/repo" test ! -L node_modules` | `<PREP>/repo`；C-3成功 | exit 0 |
| N database three-way SHA | N-09 | `run_step N-09 "$PREP/repo" sha256sum "$CAND/runtime/host.sqlite" "$PREP/runtime/host.sqlite"` | `<PREP>/repo`；C-3成功 | 两者等于 candidate.json 的完整 ledger SHA |
| N source-lock template copy | N-00a | `run_step N-00a "$CHECKOUT" "$CP_BIN" -- "$SOURCE_LOCK_TEMPLATE" "$EVID/source-lock-template.json"` | `<CHECKOUT>`；A-1 确认模板精确绝对路径并单独授权证据目录写入；目标不存在 | 三联齐全；模板复制成功 |
| N source-lock template hash | N-00b | `run_step N-00b "$CHECKOUT" "$SHA256SUM_BIN" -- "$EVID/source-lock-template.json"` | `<CHECKOUT>`；N-00a exit 0 | exit 0；摘要必须为 `86166ec49527d46797ad6ce58afabb5efd8fa0f06c62f2a61179f1bd06112a6a`，否则 STOP |
| N execution source-lock creation | N-00c | `run_step N-00c "$CHECKOUT" "$PYTHON_BIN" -I -B -c 'import hashlib,json,os,sys; p=sys.argv[1]; raw=open(p,"rb").read(); expected="86166ec49527d46797ad6ce58afabb5efd8fa0f06c62f2a61179f1bd06112a6a"; assert hashlib.sha256(raw).hexdigest()==expected; t=json.loads(raw); root=sys.argv[2]; files=[]; [(files.append({"path":x["path"],"sha256":hashlib.sha256(open(os.path.join(root,x["path"]),"rb").read()).hexdigest()})) for x in t["files"]]; assert len(files)==28 and len({x["path"] for x in files})==28; assert files==[{"path":x["path"],"sha256":x["sha256"]} for x in t["files"]]; d={"format":"narralens.nl011-r7-execution-source-lock@1","template_sha256":expected,"source_root":root,"files":files}; open(sys.argv[3],"w",encoding="utf-8").write(json.dumps(d,ensure_ascii=False,indent=2)+"\n")' "$EVID/source-lock-template.json" "$SOURCE_ROOT" "$EVID/source-lock.json"` | `<CHECKOUT>`；N-00b exit 0；source root、模板路径及输出新文件路径显式绑定 | exit 0；验证模板自身 SHA；重新计算的 source SHA 必须与 28 条冻结观察值逐项完全相等；任一变化/缺失即 STOP；source-lock 输出摘要由 N-00d 单独采集 |
| N execution source-lock hash | N-00d | `run_step N-00d "$CHECKOUT" "$SHA256SUM_BIN" -- "$EVID/source-lock.json"` | `<CHECKOUT>`；N-00c exit 0 | exit 0；完整摘要唯一绑定给后续 N-10；不手抄或复用模板摘要 |
| N source tree byte closure | N-10 | `run_step N-10 "$CHECKOUT" "$PYTHON_BIN" -I -B -c 'import hashlib,json,sys; p=sys.argv[1]; expected=sys.argv[2]; raw=open(p,"rb").read(); assert hashlib.sha256(raw).hexdigest()==expected; d=json.loads(raw); fs=d["files"]; paths=[x["path"] for x in fs]; assert len(paths)==28 and len(set(paths))==28; roots=sys.argv[3:]; bad=[]; [(bad.append((r,x["path"])) if hashlib.sha256(open(r+"/"+x["path"],"rb").read()).hexdigest()!=x["sha256"] else None) for x in fs for r in roots]; assert not bad,bad; print("source-lock files verified",len(fs))' "$EVID/source-lock.json" "$SOURCE_LOCK_SHA256" "$SOURCE_ROOT" "$CAND/repo" "$PREP/repo"` | `<CHECKOUT>`；N-00a…N-00d完成；`SOURCE_LOCK_SHA256` 必须逐字取自 N-00d 的 stdout | exit 0；锁文件自身 SHA 与 N-00d 记录一致、路径恰为 28 个且唯一，每个文件在 source/CAND/PREP 字节一致；历史材料 §4.2 另由 F2-03 校验 |
| N effective Node resolution | N-11 | `run_step N-11 "$CHECKOUT" "$PYTHON_BIN" -I -B -c 'import json,os,sys; d=json.load(open(sys.argv[1],encoding="utf-8")); shim=d["composition"]["runner_shim"]["path"]; dirs=[os.path.dirname(shim),"/usr/local/sbin","/usr/local/bin","/usr/sbin","/usr/bin","/sbin","/bin"]; found=next((os.path.join(x,"node") for x in dirs if os.path.exists(os.path.join(x,"node")) and (os.stat(os.path.join(x,"node")).st_mode & 0o111)),None); assert found is not None; real=os.path.realpath(found); print("shim_dir="+os.path.dirname(shim)); print("resolved_node="+found); print("resolved_real="+real); assert real==sys.argv[2],(real,sys.argv[2])' "$PREP/acceptance-inputs.json" "$NODE_REAL"` | `<CHECKOUT>`；C-3完成；NODE_REAL 来自 T-03 的绝对解析路径；tool-lock 的 SANITIZED_PATH_TAIL 顺序已固定，执行期各目录和 PATH 可执行文件映射仍须采集 | exit 0；按源码 `resolveRunnerShim`/`resolveOnPath` 相同顺序找到的可执行 `node` realpath 等于 NODE_REAL；将 `resolved_node` 与 `resolved_real` 写入 N-11 stdout；否则 STOP |
| N effective Node tool capture | N-12 | `capture_tool T-22 "$EFFECTIVE_NODE_BIN" --version` | N-11 exit 0；`EFFECTIVE_NODE_BIN` 必须逐字取 N-11 stdout 的 `resolved_real`；environment/T-22 三联尚无值 | realpath 必须等于 T-03 的 NODE_REAL；版本与 SHA 绑定同一解析结果；否则 STOP |
| N PATH/tool resolution closure | N-13 | `run_step N-13 "$CHECKOUT" "$PYTHON_BIN" -I -B -c 'import json,os,sys; ap,pp=sys.argv[1:3]; args=sys.argv[3:]; assert len(args)%3==0; triples=list(zip(args[0::3],args[1::3],args[2::3])); paths={"ACTION":ap,"PLAN":pp}; assert all(label in paths for label,_,_ in triples); entries={k:v.split(os.pathsep) for k,v in paths.items()}; assert all(xs and all(os.path.isabs(x) and os.path.isdir(x) for x in xs) and len({os.path.realpath(x) for x in xs})==len(xs) for xs in entries.values()); expected={"env","bash","node","python3","ss","realpath","sha256sum","git","cut","ffmpeg","ffprobe","mkdir","test","install","cp","mv","ln","rm","stat","pgrep"}; actual=[name for label,name,_ in triples if label=="ACTION"]; assert len(actual)==len(expected) and set(actual)==expected; assert len({(label,name) for label,name,_ in triples})==len(triples); resolved=[(label,name,next((os.path.join(d,name) for d in entries[label] if os.path.isfile(os.path.join(d,name)) and os.access(os.path.join(d,name),os.X_OK)),None),want) for label,name,want in triples]; assert all(got and os.path.realpath(got)==os.path.realpath(want) for _,_,got,want in resolved); out={label:{"raw_entries":entries[label],"real_entries":[os.path.realpath(x) for x in entries[label]],"resolved":{name:{"path":got,"realpath":os.path.realpath(got)} for lab,name,got,want in resolved if lab==label}} for label in paths}; print(json.dumps(out,sort_keys=True))' "$ACTION_PATH" "$PLAN_PATH" ACTION env "$ENV_BIN" ACTION bash "$BASH_BIN" ACTION node "$NODE_BIN" ACTION python3 "$PYTHON_BIN" ACTION ss "$SS_BIN" ACTION realpath "$REALPATH_BIN" ACTION sha256sum "$SHA256SUM_BIN" ACTION git "$GIT_BIN" ACTION cut "$CUT_BIN" ACTION ffmpeg "$FFMPEG_BIN" ACTION ffprobe "$FFPROBE_BIN" ACTION mkdir "$MKDIR_BIN" ACTION test "$TEST_BIN" ACTION install "$INSTALL_BIN" ACTION cp "$CP_BIN" ACTION mv "$MV_BIN" ACTION ln "$LN_BIN" ACTION rm "$RM_BIN" ACTION stat "$STAT_BIN" ACTION pgrep "$PGREP_BIN"` | `<CHECKOUT>`；N-00/N-11完成，T-01…T-21 身份记录已采集，ACTION_PATH/PLAN_PATH 已在 ENV-11 和 clean-shell 定义中冻结 | exit 0；ACTION/PLAN 目录均存在、绝对且规范化后无重复；ACTION 必须恰好包含 20 个 PATH 解析工具，逐项解析 realpath 与 T-01…T-07、T-09…T-21 工具锁一致；PLAN 不声称解析 Node，因为 plan/driver 使用绝对 `NODE_BIN`，driver 运行时有效 PATH 的 Node 由 N-11/N-12 检查；任一失败即 STOP |

| P unsigned baseline PLAN | PLAN-BASE | `run_step PLAN-BASE "$PREP/repo" plan_driver PLAN-BASE` | `<PREP>/repo`；N节点全过；clean env 已由 §5.2 绑定 | exit 0 且 U1-1…U1-7全部满足；作为后续比对基线 |
| M backups | B-A…B-E | 按 §6.1 每条命令逐一调用 | `<PREP>/repo`；PLAN-BASE通过；ORIGINALS新空 | 原字节 SHA 与源和备份完全一致 |
| M mutation / fail-plan / restore / restore-plan | M-A-1…M-E-4 | 按 §6.2 每条命令逐一调用；每步保存独立三联 | `<PREP>/repo`；相应 B-* 备份成功；按字母序串行 | mutation sha改变；变异 plan 确认 static fail；restore sha回原值；restore-plan 满足 U1 |
| M final whole-tree PLAN | PLAN-FINAL | `run_step PLAN-FINAL "$PREP/repo" plan_driver PLAN-FINAL` | `<PREP>/repo`；M-A…M-E全部恢复后；freeze尚未开始 | exit 0；U1全部满足；plan检查行集合与 PLAN-BASE 逐项相同 |
| F freeze preflight PLAN | PLAN-FREEZE-PRE | `run_step PLAN-FREEZE-PRE "$PREP/repo" plan_driver PLAN-FREEZE-PRE` | `<PREP>/repo`；PLAN-FINAL通过；冻结字段仍未改 | exit 0；U1全部满足；与 PLAN-BASE 检查行集合相同 |
| F independent review and MAIN reconciliation | F-1/F-2 | F-1 交未参与者审待冻结候选、sheet、manifest、closure、capture；F-2 按下列八类对账表逐项记录。各形成独立、具 SHA 的 review 和 reconciliation 文件，不执行 Host 命令 | 待冻结候选和全部输入字节已封存后；回执固定为 `$EVID/reviews/R7-independent-review.md` 与 `$EVID/reviews/R7-main-reconciliation.json`，并各有 SHA-256 | 独审 PASS 且8项均有期望/实值/引证/结论；否则 STOP |
| F unsigned sheet backup | F-3a | `run_step F-3a "$CHECKOUT" cp -- "$PREP/acceptance-inputs.json" "$EVID/acceptance-inputs-unsigned.json"` | `<CHECKOUT>`；F-1 PASS、F-2 PASS、另获 A-4 授权 | exit 0；备份字节与输入文件相同 |
| F add frozen marker | F-3b | `run_step F-3b "$CHECKOUT" "$PYTHON_BIN" -I -B -c 'import json,os,sys; p=sys.argv[1]; review=sys.argv[2]; d=json.load(open(p,encoding="utf-8")); d["source_pin"]["independently_frozen"]=True; d["source_pin"]["frozen_by"]=review; tmp=p+".freeze-tmp"; open(tmp,"w",encoding="utf-8").write(json.dumps(d,ensure_ascii=False,indent=2)+"\n"); os.replace(tmp,p)' "$PREP/acceptance-inputs.json" "$REVIEW_SHA"` | `<CHECKOUT>`；F-3a通过；inline Python 命令正文的 SHA 列入 source lock | exit 0；只改变独立冻结标记与 review SHA 两字段；原备份保留；异常时用 F-3a 备份复原 |

| F frozen sheet snapshot | F-3c | `run_step F-3c "$CHECKOUT" sha256sum "$EVID/acceptance-inputs-unsigned.json" "$PREP/acceptance-inputs.json"` | `<CHECKOUT>`；F-3b exit 0 | 两个SHA落盘，差异字段限于独立冻结标记和review SHA |
| F post-freeze PLAN | PLAN-FREEZE-POST | `run_step PLAN-FREEZE-POST "$PREP/repo" plan_driver PLAN-FREEZE-POST` | `<PREP>/repo`；F-3完成、另获A-4授权 | exit 0；F4-1…F4-6 全满足；PLAN 仍输出 `NOT_RUN` 且无 Host/renderer 子进程启动 |
| E single execute | E-1 | `run_step E-1 "$CHECKOUT" "$ENV_BIN" -i PATH="$PLAN_PATH" HOME="$SAFE_HOME" TMPDIR="$SAFE_TMP" LC_ALL=C.UTF-8 TZ=UTC NL011_PREP_ROOT="$PREP" NL011_V2_PORT="$DRV_PORT" NL011_ACCEPTANCE_DEADLINE_MS="$PLAN_DEADLINE" NL011_EVIDENCE_DIR="$EVID/E-1.driver-evidence" NL011_ACCEPTANCE_EXECUTE=1 NARRALENS_ENABLE_RESEARCH_PROFILE=0 "$NODE_BIN" --import tsx "$DRIVER"` | `<CHECKOUT>`；仅另有具名 A-5 一次性授权后；本轮未获授权 | exit按driver合同；只运行一次、无重试，产物完整否则 NOT PASS |
| X process/ports close: listeners | X-1a | `run_step X-1a "$CHECKOUT" "$SS_BIN" -ltn` | `<CHECKOUT>`；成功或失败均收尾 | exit 0；无本轮候选/driver 端口监听 |
| X process/ports close: processes | X-1b | `run_step X-1b "$CHECKOUT" "$BASH_BIN" --noprofile --norc -c 'pgrep -af -- "$HOST_MARKER"; rc=$?; if [ "$rc" -eq 1 ]; then exit 0; elif [ "$rc" -eq 0 ]; then exit 1; else exit 2; fi'` | `<CHECKOUT>`；`HOST_MARKER` 是本轮窗口声明中的精确、唯一进程标识；`pgrep` 绝对路径与 SHA 必须在工具锁中 | exit 0 代表无匹配进程；exit 1 代表仍有残留并为 STOP；其他 exit 为观察失败 |
| X preparation cleanup | X-2 | `run_step X-2 "$CHECKOUT" "$ENV_BIN" -i PATH="$ACTION_PATH" HOME="$SAFE_HOME" TMPDIR="$SAFE_TMP" LC_ALL=C.UTF-8 TZ=UTC NL011_PREP_ROOT="$PREP" NL011_KEEP_PREP=1 "$NODE_BIN" --import tsx "$Q/nl011-v2-materialize-host-prepare.ts" cleanup` | `<CHECKOUT>`；另有窗口关闭授权 | exit 0；cleanup原根未变；PREP保留且归档清单完整 |
| X production roots compare | X-3 | `run_step X-3 "$CHECKOUT" "$BASH_BIN" "$Q/nl011-v2-original-roots-guard.sh" compare "$EVID"` | `<CHECKOUT>`；X-2完成 | exit 0，diff为空 |
| X scope post-mutation | X-4a | `run_step X-4a "$CHECKOUT" "$PYTHON_BIN" -I -B "$Q/round11-evidence/make-scope-snapshot.py" post-mutation` | `<CHECKOUT>`；X-3完成 | exit 0；post-mutation manifest生成 |
| X scope close | X-4b | `run_step X-4b "$CHECKOUT" "$PYTHON_BIN" -I -B "$Q/round11-evidence/make-scope-snapshot.py" close` | `<CHECKOUT>`；close已授权，X-4a完成 | exit 0；open/post/close manifest按合同相同或每一差异逐项归因 |
| X environment final capture | ENV-CLOSE-01…ENV-CLOSE-21 | 逐项执行下列冻结表命令；每项一个 ID、一组三联 | `<CHECKOUT>`；窗口关闭前 | 所有声明变量状态与窗口初始捕获对照；不得读写白名单外变量 |

#### X 关闭前环境原值复读命令（每行独立）

| ID | 唯一命令 |
|---|---|
| ENV-CLOSE-01 | `capture_env ENV-CLOSE-01 NL011_ACCEPTANCE_EXECUTE`（原始窗口 shell；独立关闭快照） |
| ENV-CLOSE-02 | `capture_env ENV-CLOSE-02 NL011_ACCEPTANCE_DEADLINE_MS`（原始窗口 shell；独立关闭快照） |
| ENV-CLOSE-03 | `capture_env ENV-CLOSE-03 NL011_EVIDENCE_DIR`（原始窗口 shell；独立关闭快照） |
| ENV-CLOSE-04 | `capture_env ENV-CLOSE-04 NL011_PREP_ROOT`（原始窗口 shell；独立关闭快照） |
| ENV-CLOSE-05 | `capture_env ENV-CLOSE-05 NL011_V2_PORT`（原始窗口 shell；独立关闭快照） |
| ENV-CLOSE-06 | `capture_env ENV-CLOSE-06 NL011_VENDOR_ROOT`（原始窗口 shell；独立关闭快照） |
| ENV-CLOSE-07 | `capture_env ENV-CLOSE-07 NL011_BASE_ROOT`（原始窗口 shell；独立关闭快照） |
| ENV-CLOSE-08 | `capture_env ENV-CLOSE-08 NL011_VENDOR_PARENT`（原始窗口 shell；独立关闭快照） |
| ENV-CLOSE-09 | `capture_env ENV-CLOSE-09 NL011_CANDIDATE_ROOT`（原始窗口 shell；独立关闭快照） |
| ENV-CLOSE-10 | `capture_env ENV-CLOSE-10 NL011_KEEP_PREP`（原始窗口 shell；独立关闭快照） |
| ENV-CLOSE-11 | `capture_env ENV-CLOSE-11 PATH`（原始窗口 shell；独立关闭快照） |
| ENV-CLOSE-12 | `capture_env ENV-CLOSE-12 NODE_OPTIONS`（原始窗口 shell；独立关闭快照） |
| ENV-CLOSE-13 | `capture_env ENV-CLOSE-13 NODE_PATH`（原始窗口 shell；独立关闭快照） |
| ENV-CLOSE-14 | `capture_env ENV-CLOSE-14 HOME`（原始窗口 shell；独立关闭快照） |
| ENV-CLOSE-15 | `capture_env ENV-CLOSE-15 TMPDIR`（原始窗口 shell；独立关闭快照） |
| ENV-CLOSE-16 | `capture_env ENV-CLOSE-16 LANG`（原始窗口 shell；独立关闭快照） |
| ENV-CLOSE-17 | `capture_env ENV-CLOSE-17 LC_ALL`（原始窗口 shell；独立关闭快照） |
| ENV-CLOSE-18 | `capture_env ENV-CLOSE-18 TZ`（原始窗口 shell；独立关闭快照） |
| ENV-CLOSE-19 | `capture_env ENV-CLOSE-19 NARRALENS_DELIVERY_ROOT`（原始窗口 shell；独立关闭快照） |
| ENV-CLOSE-20 | `capture_env ENV-CLOSE-20 NARRALENS_ENABLE_RESEARCH_PROFILE`（原始窗口 shell；独立关闭快照） |
| ENV-CLOSE-21 | `capture_env ENV-CLOSE-21 NARRALENS_MEDIA_CAPACITY`（原始窗口 shell；独立关闭快照） |

| X final scope/write receipt | X-5 | 由 MAIN 对全部唯一账本 ID 集合做只读核对；结果写独立 close receipt，逐项列命令三联路径、exit、写集和未解释差异；不调用未固定的 validator | `<CHECKOUT>`；X-1…X-4及 ENV-CLOSE-01…21 全部完成，validator字节先冻结 | exit 0；所需三联/manifest闭合；该结果只证明收尾元数据完整，不代替H5 verdict |
| A-6 result predicates and final verdict | A6-01…A6-05 | A-6 是 X 完成后的结果审查，不启动子进程；固定拆分为：A6-01 summary/verdict 与所有必需检查；A6-02 timeline/job 终态及四 producer contention；A6-03 resource-ledger 与 CPU/GPU/进程资源收尾；A6-04 materialization/rights/proxy 与每个媒体来源；A6-05 decode/字幕/产物完整性及 `tool.version` | E-1 完整结束且 X-1…X-5 都完成后；结果记录分别写 `$EVID/reviews/A6-01-summary.md`、`A6-02-concurrency.md`、`A6-03-resources.md`、`A6-04-rights-media.md`、`A6-05-decode-artifacts.md`，逐份记录 SHA | 每份逐字段列出原始路径/SHA/预期/实测/结论；X 未成功或字段缺失、任一 OPEN 即 NOT PASS，不给普通 PASS |

#### 5.3 R7 路线 B 端点命令

R6 独审的 MAJOR-01 直接缺口现由 `PLAN-BASE` 与 `PLAN-FINAL` 两条独立三联命令补入。另增 `PLAN-FREEZE-PRE` 与 `PLAN-FREEZE-POST`，分别使用同一 `plan_driver` 的最小环境，但判据分别为 U1 与 F4。每个 PLAN 有唯一 ID 和独立 driver evidence 目录；四条计划命令不共享日志、不通过循环生成。所有命令仍是未执行建议文本。

#### 5.4 Media capacity 环境来源

`NARRALENS_MEDIA_CAPACITY` 原始值须由 ENV 表单独捕获。受控 PLAN 子进程通过 `env -i` 不带该变量，因此语义为 Host 代码默认 `MEDIA_ADMISSION_DEFAULT_CAPACITY=1`，而非继承当前 shell 值。对应 source observation：integration worktree `src/host/media-admission.ts` SHA-256 `499e75d1c94aecfacddeb826a1b13f68806793436c1b39347d21658f9856cefc`。该观察来自 dirty worktree；进入正式窗口前必须在 candidate/prep 重新核验并绑定源码实际字节，不能把该观察当冻结 pin。

## 7. future H5 的授权/操作细目

| Phase | 唯一允许内容 | 前置 / 产出关系 |
|---|---|---|
| A-1 | 窗口快照、路径声明、原始环境变量、生产根快照、工具/资源/端口只读观察 | 前置为 G-02（R7 独审 PASS）、G-03/RES-01（MAIN 资源预算与停止条件回执）、MAIN 对 A-1 的具名观察授权、Orca 的新 EVID/window declaration；本阶段产出 G-01、G-04、G-05-pre、G-06、G-07、G-08；不 build |
| A-2 | C0/C1/C2/C3/C4/C5/C6 与 N | A-1 对应观察均 PASS 且另获 A-2 授权；产出 candidate、独立 PREP、inputs、manifest、closure、capture、双 DB readback、G-05-final 与数据/依赖 SHA 对账 |
| A-3 | baseline PLAN、路线 B 20 条变异相关顶层动作及 plan-final | 只在 A-2 完成后；变异均在独立 PREP；原始字节复原，计划行集合回到 baseline；全部证据写三联 |
| A-4 | 独立 freeze review、MAIN 对账、freeze sheet 的限定字段、冻后 PLAN | A-3 通过后；冻结后输入和 digest 不得再改；冻后 PLAN 不能代替 A-5 |
| A-5 | 单次 E-1 EXECUTE | 精确 PREP/port/deadline/evidence-root/写集/失败停止规则写入独立 MAIN 授权；不重跑、不自动重试 |
| X | 关进程、scope close、root/端口二次观察、write-set 归档清单 | 成功/失败都执行；不可确认的进程/句柄视为未关闭，不判 PASS |
| A-6 | 对 E-1 结果判定 | 仅在 X-1…X-5 完成后执行，是最终后置验收门，不是授权；包括完整 summary/verdicts、已结束资源、rights/data、四 producer contention、素材 proxy/decode、`tool.version`；X 未通过时最终 verdict 为 NOT PASS |

H4 controlled EXECUTE 为历史 EXIT=1，不能证明四生产者 contention/job terminal；未来必须在 E-1 真正采集。A-6 中任何 OPEN 使 verdict 不可能是普通 PASS。本 R7 不预签 A-1…A-5。

## 8. `tool.version` verdict 规则

- 字段结构确认：renderer 返回的 `tool` 与 `proxy` 平级；persisted materialization 不含 `tool.version`，所以 source 和可恢复性均 OPEN。不得改写成 `proxy.tool.version`，也不得从本机 `ffmpeg -version` 推断已持久化版本。
- `tool.version=OPEN` 阻断无保留的 `H5 PASS`。
- 本阶段没有 MAIN 限定接受裁决；未来若有裁决，必须单独保存决策人、范围、理由、已知风险、期限/失效条件，并将最终 verdict 明确标为受限结果。不得称“版本已核验”或“普通 PASS”。

## 9. 单一当前状态表

| ID | 当前证据/状态 | readiness 判定 |
|---|---|---|
| R4 review | NOT PASS，B0/M2/m1；SHA 见 §2 | 历史失败，不能启动 H5 |
| R5 candidate | 历史冻结候选；独立复核 NOT PASS，B1/M0/m0 | 关闭为 NOT PASS；保留原件 |
| R7 working draft | 本文件；执行账本尚待完成和 MAIN 自核 | NOT FROZEN / NOT READY FOR REVIEW |
| G-01 起点快照 | R4 旧快照过期；本轮只读源快照不是 H5 窗口快照；由具名 A-1 在未来窗口产生 | 未满足 |
| G-02 独立复核 | R5、R6 独审均 NOT PASS；R7 仍是未冻结草案 | 未满足 |
| G-03 资源预算/预约 | R4 只证明历史未满足；本轮尚无 MAIN 具名 RES-01，需记录 CPU 并发/时长、内存/临时盘停止线、GPU 预约时长或明确不使用、端口范围、预算依据和责任人；不设固定 16 GiB 门槛 | 未满足；RES-01 为 A-1 前置 |
| G-04 字节基线 | §4 是 dirty live-tree 的观测值；具名 A-1 需刷新 source baseline，candidate/PREP 字节闭包由 A-2 产生 | 未满足 |
| G-05 helper 版本/写闭包 | A-1 产生工具路径/版本/SHA 与有效 PATH 的 preflight（G-05-pre）；A-2 才能绑定实际 CAND/PREP 写集、source-lock 和来源闭包（G-05-final）。两阶段不得合并或互作前置 | 未满足 |
| G-06 vendor root | 本轮未检查；由 A-1 只读核验 | 未满足 |
| G-07 checkout node_modules/fake-runner | 当前只读确认 node_modules 为实体目录、fake-runner 有 SHA；仍需 A-1 时重验并绑定权限/来源 | 未满足 |
| G-08 ports | 本轮未检测；由 A-1 按 RES-01 已声明的端口范围只读核验当前占用与实际路径 | 未满足 |
| G-09…G-18 | CAND/PREP、PLAN、M、freeze、EXECUTE、收尾均未运行 | NOT_RUN |
| A-1…A-5 | 本轮未签发 | 0/5 新授权 |
| `tool.version` | persisted value/source OPEN | 阻断普通 PASS |
| H5 | 未执行 | NO-GO / NOT_RUN |
| 人工验收 | 用户要求留在 NL-014 | NOT_RUN，不代签 |

R4 报告中的 G-01…G-08 “未满足”、G-09…G-18 “未执行”是 **2026-12-11 历史状态**；此表将本轮未观察状态明确写为未满足/未复核或 NOT_RUN，不继承旧 PASS。当前的 H5 NO-GO 不受这些文件未来 SHA 改变影响。

## 10. 当前待补事项与下一门

1. 本 R7 仍是工作草案。账本的环境关闭和 A-6 证据为门控回执，不是 shell 命令；进入冻结前须完成逐节点唯一 ID/三联路径/判据的双向集合核对，并由 MAIN 确认无孤儿 ID。
2. R7 独审通过后，MAIN 仍需另发 A-1 前置确认记录；G-03/RES-01 必须由 MAIN 在 W-0 与 A-1 前先行签发，A-1 不产生 G-03。A-1 只产生 G-01、G-04、G-05-pre、G-06、G-07、G-08 的新观察，不要求这些观察结果提前满足。A-2 才能形成 G-05-final 的 candidate/PREP 实际写集与字节闭包。每阶段确认 EVID 新根、精确写集、权限和空目录条件。
3. 只有 A-1…A-5 各自满足顺序、输入、责任人与文件授权，才可考虑 PLAN/freeze/EXECUTE/H5。任何授权缺失、OPEN 源、数据漂移或资源不足都保持 NO-GO。
4. `tool.version` 未闭合将阻断普通 PASS；如无 MAIN 限定接受裁决，最终结果不能报告为 PASS。
5. NL-010 人工验收继续留到 NL-014；本 R7 不修改 NL-014 HTML，也不发出人工审查邀请。

前轮只读静态核对（2026-12-12 22:33 +08:00）：§6.3 注册表抽取到 56 行 ID，未发现重复行 ID；抽取到 48 个 `run_step` 调用，未发现重复调用 ID；ENV 开/关快照分别 21/21 项，工具登记 22 项。N-00c、N-10、N-11 三条内嵌 Python 命令只做 `compile()` 语法检查，均通过。该核对未证明所有 DAG/路线 B/ENV/T ID 双向覆盖，也未执行任何账本命令；因此第 1 项闭包仍为 OPEN。N-13 后补候选尚未复核或验证，不属于该静态结果。

MAIN 后续静态结构核对（2026-12-12 23:20 +08:00）：`NL011_R7_static_audit.py` 对本文件重新运行，报告保存在同目录 `NL011_R7_STATIC_AUDIT.json`，原始输出、错误流和退出码分别为同名 `.stdout`、`.stderr`、`.exit`。报告绑定 R7 输入 SHA `b9f808d569b564c8d7438e28a26c35217b3f184869a1e4f237d452fdaaabdb47` 与 checker SHA `29f1358570a61db8cb3e6a0e1d4b148de63f9465965906c99bfdadccac007b80`；149 个映射/注册 ID 完全相等，无孤儿、缺项或重复；75 条声明命令 ID 唯一（49 run_step、1 bootstrap、25 route-B）；5 个 Bash 代码块语法通过，N-00c/N-10/N-11/N-13 Python 片段可编译。**这仅是 MAIN 的文档结构/语法自检，不是 DAG 语义复核或独立审查**；边、守卫、授权时序、产物依赖和停止条件仍需逐边审查，外部工具/来源字节仍未采集。本报告不改变 `NOT_FROZEN / NOT_REVIEWED / H5_NO-GO / NOT_RUN`。

## 11. 本候选自检

- [x] R4 原件未改；来源 SHA 和 findings 映射写明。
- [x] §4 所列观察值均为完整 64 位 SHA；相应来源根、HEAD、工作树状态快照和 dirty 性质已说明。
- [x] tool.version OPEN 阻断普通 PASS，未批准豁免。
- [ ] 外部工具锁模板 T-01…T-22 已建立（模板 SHA `127885170a97dd08292e2bcb76cde02cee9cb14f4d45da14483a7813ff1d84f6`），但绝对路径、版本/身份、SHA 和 PATH 目录观察均未采集；driver 的有效 Node 映射及 prepare 的 ffmpeg/ffprobe PATH 解析未验证。
- [ ] ENV/T 与 W-1…W-5 的顺序和 cwd 账本尚未完成独立双向核对。
- [ ] source-lock 模板 28 路径已建立（SHA `86166ec49527d46797ad6ce58afabb5efd8fa0f06c62f2a61179f1bd06112a6a`）；执行期 N-00/N-10 尚未运行，CAND/PREP 也未生成，故 source/CAND/PREP 闭包未验证。
- [ ] F-2 八类来源对账表已列明，但仍是空表，无实际复核证据。
- [ ] F4 与 A6 已明确定义为候选规格，但未执行、未独立复核。
- [x] 路线 B 五种变异分别有具体 mutation、PLAN、restore、restore PLAN 命令和唯一证据三联路径；原字节备份独立列出。
- [x] 健康 node_modules 判定使用实体目录、非链接、inode 与 inventory digest；没有要求正常目录上的 readlink 成功。
- [x] 所有路线 B 命令只为未来建议步骤；本轮未执行。
- [ ] R7 文档新增 DAG/命令双向账本草案；本轮做了有限静态计数和三条内嵌 Python 语法检查，但尚未完成 DAG、路线 B、环境及工具 ID 的双向完整性核对，不得冻结或送独审；R6 的历史静态语法检查不作为 R7 证据。
- [x] MAIN 声明范围审计的现行结果见 2026-12-13 R14 工作回执：150 个映射/注册 ID 对齐、75 条命令唯一、5 个 Bash 块和4段 Python 片段语法通过、13 项声明不变量通过；8项定向变异拒绝及 W-0 合法/异常启动探针通过。R10/R11 的12项/7项结果仅是历史轮次，不代表当前覆盖。现行 stdout/stderr/exit 与 SHA 见 `NL011_R7_WORKING_EVIDENCE_MAIN_R1.json`。这只覆盖声明检查，不证明完整DAG语义、真实工具运行时闭包或独立复核，因此不构成冻结/H5条件通过。
- [x] H5、Host、PLAN、freeze、EXECUTE、测试、build、媒体、provider、GPU、render 未运行。
- [ ] R7 完整性门通过后才可冻结字节并生成独立 freeze receipt；随后独立复核必须绑定完整 SHA。

## 11. MAIN 补充核对记录（2026-12-13）

本节为 MAIN 在原 R7 草案上的追加记录；不改变 R7 的 `NOT_FROZEN / NOT_INDEPENDENTLY_REVIEWED / H5_NO-GO / H5_NOT_RUN` 状态。

- G-03/RES-01 已明确为 MAIN 具名资源预算、资源预约状态、停止条件和责任人回执；覆盖 CPU 并发/时长、内存/临时盘停止线、GPU 预约时长或明确不用 GPU、候选/driver 端口范围与预算依据。没有固定 16 GiB 门槛。RES-01 不授权服务启动或重型任务；实际资源未预约时不声称已预约。
- W-0 要求 Orca 在启动 shell 前生成唯一 EVID 根和只读 `window-declaration.json`；声明的文件路径、SHA、terminal/window id、时间、cwd、R7/capture 定义 SHA 由 shell 做逐项核对。EVID 在 W-0 重定向之前先验证仅含声明文件；否则记录拒绝并保留完整三联。sha256sum、Python、realpath 绝对路径纳入 W-0 记录，后续 T-04/T-06/T-07 再复核工具身份。
- X-5 的唯一前置现明确包含 X-1…X-4 与 ENV-CLOSE-01…21 的全部结果；A-6 仍等待 X-5。
- 历史记录更正：上方 R10/R11 当时为 12 项声明不变量与 7 项 mutation probes；该轮次记录保留，不作为现行覆盖。现行 R14 为 13 项声明不变量、8 项 mutation probes（含 G-03 归属语义变异）以及 W-0 三条隔离启动探针。结果仅限列明检查和 W-0；不证明完整 DAG/授权/所有 producer-consumer 关系，也不替代独立复核、工具身份采集或 H5。
- 历史捕获记录：R10 audit、mutation R4、W-0 R5 分别绑定其捕获时的正文字节；其 stdout/stderr/exit 与后续轮次均原样保留。R9 audit / mutation R3 / W-0 R4 绑定此前正文 SHA。既有失败捕获未覆盖或删除。
- 本补充未签发 A-1…A-5 授权，未运行 PLAN、freeze、EXECUTE、Host、媒体、GPU、provider 或性能任务。完整 DAG 语义复核和未参与者独立复核仍未完成。

### 11.1 MAIN 语义矛盾修复与最终局部核验（2026-12-13）

- 完整文档走查发现 §10 第 2 项曾错误地把 G-03/RES-01 列为 A-1 产物，与 §5 DAG、§7 授权表和 §9 状态表相冲突。现明确为：MAIN 必须在 W-0/A-1 前签发 RES-01；A-1 不产生 G-03，只产生 G-01、G-04、G-05-pre、G-06、G-07、G-08 的新观察。
- 静态语义检查器新增 `A1_does_not_produce_G03`，并拒绝把 G-03 重新归为 A-1 输出的变异。最终捕获记录及准确字节绑定见 `NL011_R7_WORKING_EVIDENCE_MAIN_R1.json`；全部历史失败回合保留。
- 本次只证明声明范围检查器、8 项定向变异拒绝探针和 W-0 三条隔离启动探针。完整 DAG/全部授权/写集/producer-consumer 的独立语义审查、真实工具锁、source/CAND/PREP 闭包、候选冻结与独立复核仍 OPEN；H5 仍 NO-GO/NOT_RUN，且未授权任何后续运行阶段。

