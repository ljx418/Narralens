# NL-011 H5 准备与放行条件 R6（MAIN 候选）

日期：2026-12-12（Asia/Shanghai）  
状态：**R6_CANDIDATE / NOT_INDEPENDENTLY_REVIEWED / H5_NO-GO / H5_NOT_RUN**  
作者：MAIN（针对 R5 的唯一 BLOCKER 重建环境隔离；本轮未运行 PLAN、freeze、EXECUTE、Host、测试、构建、媒体、GPU、provider 或渲染）  
适用范围：NL-011 readiness 定义；不签发任何执行授权，不构成人工验收或 V1 通过。

## 1. 结论与禁止推断

R4 的独立复核结论为 **NOT PASS：BLOCKER=0 / MAJOR=2 / MINOR=1**。R4 原件不修改。本报告重建门槛和操作身份，当前所有运行时前置均未在本轮复测；其状态不能从 R4 的历史观测推断为当前 PASS。

**当前判定：NO-GO。** R6 是 readiness 候选，不是授权。R5 独立复核的 BLOCKER-01 指出 PLAN 的 PATH/Node 环境与两个 `NARRALENS_*` 设置没有完整绑定；R6 以 `env -i` 白名单、绝对 Node 路径及明确配置处理该问题。新候选及其命令仍待独审，不能推定该修复已通过。以下任一项未满足时不得开始 A-1：精确输入字节无法绑定、环境继承值未记录、资源与路径门未复核、路线 B 原字节无法恢复、证据写集/进程结束门未定义。即使未来 R6 独审 PASS，也不能单凭该 PASS 运行 H5。

`tool.version` 在持久化 materialization 中仍为 **OPEN**。如果未来 MAIN 单独签发 A-5 并执行 H5，最终 verdict 仍不得是普通 `PASS`：版本 OPEN 时的确定 verdict 为 `NOT_PASS_TOOL_VERSION_OPEN`。只有 MAIN 后续另有具名、限范围的书面裁决才能调整 verdict；当前没有这种裁决，本 R6 不批准豁免。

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
| 状态快照时刻 | 2026-12-12 20:29:06 +08:00；逐文件 SHA 采集在同一只读检查窗口内，非原子快照 |
| R4 readiness | `docs/execution/nl-014-consolidated-acceptance/NL011_H5_PREPARATION_READINESS_R4.md` SHA-256 `2b3981cb370f727c11581efde57d52aae98dccca5f1c78f44e0a5bc84e20ef63` |
| R4 独立复核 | `docs/execution/nl-014-consolidated-acceptance/NL011_H5_PREPARATION_READINESS_R4_INDEPENDENT_REVIEW.md` SHA-256 `bc721cc2407bd120a3c911f2636a979e8fe93a89fc7267b7f436266f88707e57` |
| R3 readiness 历史件 | `docs/execution/nl-014-consolidated-acceptance/NL011_H5_PREPARATION_READINESS_R3.md` SHA-256 `ecbc84c6712d48cdc40bc52dfa8c4d4054ab62cdd5dd2787b5abfe81f1b41ab9` |
| unsigned PLAN criterion | `docs/execution/nl-014-consolidated-acceptance/NL011_H5_UNSIGNED_PLAN_CRITERION_MAIN_R1.md` SHA-256 `f5c868fbad7db4db69cf2fdd5204a23df29d3fc2fa4a13ca8b7c73f762a7763c` |
| MAIN coordination notes | 同目录 `MAIN_COORDINATION_NOTES.md` SHA-256 `53912dc0ef93c1c8118bd0376b510c2bd9ad3b749d39aef72cb7c63726d2ba2e`；它是未跟踪活文件，不能单独作为权威门或授权 |
| R5 冻结候选 | `NL011_H5_PREPARATION_READINESS_R5.md` SHA-256 `b0d65d4495675dc5ea76e3a18cd4b57888ee072f5c0f60cc184be7646a32249a`；R5 独立复核 SHA-256 `70bcf7967639efd94c89da2d40ebc6c11429f9b98a158d29f23973f7483847a3`，NOT PASS B1/M0/m0 |
| R6 本候选 | 完成后由独立 freeze receipt 记录 SHA；独立复核必须绑定 receipt 中的完整摘要。此处不写自引用摘要 |

以上 dirty snapshot 是输入来源身份的一部分；不是对整棵工作树的冻结。future H5 必须从明确 source snapshot 构造隔离 CAND，并把每个下表依赖逐项复算到 CAND/PREP。只要任一字节与其明确来源不一致，当前轮作废，不得用“分支相同”替代摘要比较。

## 3. R4 findings 与 R5 独审发现 → R6 处置

| Finding | 处置 | R6 定位 |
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

### 4.5 依赖关系与执行时复核

以上来源均为 §2 同一集成 worktree/HEAD，但 dirty 状态使 HEAD 不能代表表中字节。每个未来文件至少记录：来源根绝对路径、来源分支/HEAD、dirty status snapshot SHA、相对路径、完整 SHA；CAND 和 PREP 同一相对路径分别重算。README 必须先 `realpath -e`，证明最终路径在该树自己的 `node_modules/` 内，再对解析后实际文件取 SHA；不能只哈希 pnpm 链接文本。

下列目录/运行事实本轮未核实，保持 **OPEN**：vendor 根身份与内容清单、CAND/PREP 是否存在及其 SQLite bytes、候选 build 产物、候选端口/driver 端口、CPU/GPU 预约、`acceptance-inputs.json`、`execution-manifest.txt`、`execution-closure.txt`、候选/准备 database 同字节关系。R4 §9.4 的历史文件表不替代这些 future evidence。

## 5. 顺序 DAG、判据与授权边界

```text
W: 窗口前快照/变量/生产根/端口观测 (A-1)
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
 → A6: 后置验收与 verdict
 → X: 关窗收尾/写集及 root/进程/端口复核
```

边界：build 之前只检查 vendor、checkout node_modules、fake-runner 和端口；build 产物（repo/database/migrations/candidate manifest）只能在 C1 后检查。授权按阶段单独书面签发：A-1 仅窗口观测；A-2 仅 C/N；A-3 仅 P/M/plan-final；A-4 仅 freeze 及冻结后 PLAN；A-5 仅一次 E1。每份授权必须列精确命令 ID、写路径、端口、时间窗、停止条件、失败处理及排除项。下游输出不作上游前置条件。R4 记录 A-1…A-5 为 0/5、G-01…G-08 未满足、G-09…G-18 未执行；本轮没有签发授权。任何状态变化都必须有新证据，不能沿用 12-11 的“当前状态”。

### 5.1 未冻结 PLAN 谓词 U1

future baseline PLAN 必须满足以下全部条件：退出码 0；stdout 无 static FAIL；stdout 恰一条 execute FAIL，且逐字为 `    FAIL [execute] the source pin is frozen by an independent acceptance: the bytes of the source are not frozen by an independent acceptance`；无其他 FAIL；stderr 恰一行 `the round would be refused by 1 execute check(s); they are listed above.`；stdout 恰一行 `NL011_ACCEPTANCE_EXECUTE is not set: the round was NOT run. Nothing was started.`；检查行集合与冻后 PLAN 的预期集合一致（仅 source-pin 的状态不同）。若有任何实际文本差异，记为 NOT PASS，不放宽谓词。

### 5.2 环境变量与执行环境

R5 独审指出命令文字不等于执行身份。A-1 必须先逐项观察并保存下列非秘密变量的值或 `UNSET`：`NL011_ACCEPTANCE_EXECUTE`、`NL011_ACCEPTANCE_DEADLINE_MS`、`NL011_EVIDENCE_DIR`、`NL011_PREP_ROOT`、`NL011_V2_PORT`、`NL011_VENDOR_ROOT`、`NL011_BASE_ROOT`、`NL011_VENDOR_PARENT`、`NL011_CANDIDATE_ROOT`、`NL011_KEEP_PREP`、`PATH`、`NODE_OPTIONS`、`NODE_PATH`、`HOME`、`TMPDIR`、`LANG`、`LC_ALL`、`TZ`、`NARRALENS_DELIVERY_ROOT`、`NARRALENS_ENABLE_RESEARCH_PROFILE`。每个变量通过固定 `capture_env <NAME>` 分别保存到 `<EVID>/environment/<NAME>.stdout`、`.stderr`、`.exit`；exit 1 表示未设置，不能把空输出与 unset 混为一谈。`NL011_ACCEPTANCE_EXECUTE=1` 时立即中止，不运行 PLAN。不得把任何未列出的环境变量值写入证据，以免收集凭据。

```bash
capture_env() {
  local name="$1" rc
  case "$name" in
    NL011_ACCEPTANCE_EXECUTE|NL011_ACCEPTANCE_DEADLINE_MS|NL011_EVIDENCE_DIR|NL011_PREP_ROOT|NL011_V2_PORT|NL011_VENDOR_ROOT|NL011_BASE_ROOT|NL011_VENDOR_PARENT|NL011_CANDIDATE_ROOT|NL011_KEEP_PREP|PATH|NODE_OPTIONS|NODE_PATH|HOME|TMPDIR|LANG|LC_ALL|TZ|NARRALENS_DELIVERY_ROOT|NARRALENS_ENABLE_RESEARCH_PROFILE) ;;
    *) return 64 ;;
  esac
  printenv "$name" >"$EVID/environment/${name}.stdout" 2>"$EVID/environment/${name}.stderr"
  rc=$?
  printf '%s\n' "$rc" >"$EVID/environment/${name}.exit"
  return 0
}
```

该函数只接受表内变量名；调用时即使某值未设置也要保留其 exit=1 三联。不要对 shell 做 `set -e`，否则 unset 变量会跳过 exit 回执。

记录 `command -v env`、`command -v bash`、`command -v node` 的绝对路径、各自版本和完整 SHA-256；该采集三联与工具身份表写到 `<EVID>/environment/tool-identity.*`。`ENV_BIN`、`BASH_BIN`、`NODE_BIN` 必须逐字节绑定到该表；所有命令通过这三个绝对路径或受控 PATH 调用。记录受控 `ACTION_PATH`、`PLAN_PATH`、`HOME`、`TMPDIR`、`LC_ALL=C.UTF-8`、`TZ=UTC` 的精确值和实际目录/可执行文件 SHA。二者 PATH 只能包含经授权并冻结摘要的可执行目录。将 `NODE_OPTIONS`、`NODE_PATH` 及其它未列入白名单的变量从所有受控子进程中移除。构建/prepare/capture 阶段也只用精确白名单显式传入各自所需 `NL011_*` 参数，不继承调用者环境。

路线 B 开始前，以冻结的白名单从外层 shell 启动一个无 profile 的受控 shell；这个外层传入表中不包含 `NODE_OPTIONS`、`NODE_PATH`、`NARRALENS_DELIVERY_ROOT` 或其它未批准变量：

```bash
"$ENV_BIN" -i PATH="$ACTION_PATH" HOME="$SAFE_HOME" TMPDIR="$SAFE_TMP" LC_ALL=C.UTF-8 TZ=UTC \
  PREP="$PREP" CHECKOUT="$CHECKOUT" EVID="$EVID" ORIGINALS="$ORIGINALS" DRIVER="$DRIVER" \
  READ_ME="$READ_ME" READ_ME_REAL="$READ_ME_REAL" FAKE_RUNNER="$FAKE_RUNNER" ISO="$ISO" \
  DRV_PORT="$DRV_PORT" ENV_BIN="$ENV_BIN" BASH_BIN="$BASH_BIN" NODE_BIN="$NODE_BIN" ACTION_PATH="$ACTION_PATH" \
  BASH_BIN="$BASH_BIN" PLAN_PATH="$PLAN_PATH" SAFE_HOME="$SAFE_HOME" SAFE_TMP="$SAFE_TMP" PLAN_DEADLINE="$PLAN_DEADLINE" \
  "$BASH_BIN" --noprofile --norc
```

这个干净 shell 中定义唯一 PLAN helper。`NARRALENS_DELIVERY_ROOT` 在 clean environment 中保持 **UNSET**（因此 driver 应报告无遗留配置）；`NARRALENS_ENABLE_RESEARCH_PROFILE=0` 显式固定。`NL011_ACCEPTANCE_EXECUTE` 不传入；`PREP`、port、批准的 deadline 与该命令唯一 evidence 子目录逐次显式传入。`env -i` 使 `NODE_OPTIONS`、`NODE_PATH` 以及任何其它未批准值不可能穿透：

```bash
plan_driver() {
  local id="$1"
  mkdir -p "$EVID/route-b/${id}.driver-evidence" || return 125
  "$ENV_BIN" -i PATH="$PLAN_PATH" HOME="$SAFE_HOME" TMPDIR="$SAFE_TMP" LC_ALL=C.UTF-8 TZ=UTC \
    NL011_PREP_ROOT="$PREP" NL011_V2_PORT="$DRV_PORT" \
    NL011_ACCEPTANCE_DEADLINE_MS="$PLAN_DEADLINE" \
    NL011_EVIDENCE_DIR="$EVID/route-b/${id}.driver-evidence" \
    NARRALENS_ENABLE_RESEARCH_PROFILE=0 "$NODE_BIN" --import tsx "$DRIVER"
}
```

各 future 阶段仍需按 A-1…A-5 分别复核并绑定自己的环境白名单；路线 B clean env 不能替代窗口来源快照。R4 记录的默认 deadline 900000ms 和 evidence 路径仅为历史值；本轮没有采集新的运行状态，也未签发授权。

## 6. 路线 B：五变异命令与证据三联（全部未执行）

路线 B 为唯一采用路线，因为当前 mutation helper 的 `plan()` 丢弃子进程 stderr/退出信息；其 JSON 中 `green_after_restore = !green.refused` 不能证明 U1 全谓词。每个命令的 stdout、stderr、exit 写到该 ID 唯一文件：`<EVID>/route-b/<ID>.stdout`、`<EVID>/route-b/<ID>.stderr`、`<EVID>/route-b/<ID>.exit`。exit 文件只含十进制退出码和一个 LF。不得合并日志或只保存 helper 的总摘要。

未来受控 shell 使用以下捕获函数（本报告不执行）：

```bash
run_step() {
  local id="$1"; shift
  (
    cd "$PREP/repo" || exit 125
    "$@"
  ) >"$EVID/route-b/${id}.stdout" 2>"$EVID/route-b/${id}.stderr"
  local rc=$?
  printf '%s\n' "$rc" >"$EVID/route-b/${id}.exit"
  return "$rc"
}
```

`PREP`、`CHECKOUT`、`EVID`、`ORIGINALS`、`DRIVER`、`READ_ME`、`READ_ME_REAL`、`FAKE_RUNNER`、`ISO`、`DRV_PORT`、`ENV_BIN`、`BASH_BIN`、`NODE_BIN`、`ACTION_PATH`、`PLAN_PATH`、`SAFE_HOME`、`SAFE_TMP`、`PLAN_DEADLINE` 必须由 A-1 绑定并进入上方 clean shell；`EVID/route-b` 必须是本轮新建空目录。调用者不得启用 `set -e` 让非零 PLAN 在三联写入前被 shell 中止；每一步按 exit 文件与下表判据停/续。`run_step` 每次 invocation 是一条顶层命令，ID 唯一。

### 6.1 变异前只读基线/原字节备份

下面五条在任何变异之前逐条执行。每条也各自保留 stdout/stderr/exit。备份根 `<ORIGINALS>` 必须是新空目录且处于证据授权路径内；`cp` 失败或源摘要与 §4/本轮 CAND/PREP SHA 不一致即停。

| ID | 唯一命令（cwd=`<PREP>/repo`） | 期望 |
|---|---|---|
| B-A | `run_step B-A "$BASH_BIN" --noprofile --norc -c 'install -D "$DRIVER" "$ORIGINALS/driver.ts" && sha256sum "$DRIVER" "$ORIGINALS/driver.ts"'` | exit 0，两摘要完全相同 |
| B-B | `run_step B-B "$BASH_BIN" --noprofile --norc -c 'install -D "$FAKE_RUNNER" "$ORIGINALS/fake-runner.mjs" && sha256sum "$FAKE_RUNNER" "$ORIGINALS/fake-runner.mjs"'` | exit 0，两摘要完全相同 |
| B-C | `run_step B-C "$BASH_BIN" --noprofile --norc -c 'install -D "$PREP/repo/pnpm-lock.yaml" "$ORIGINALS/pnpm-lock.yaml" && sha256sum "$PREP/repo/pnpm-lock.yaml" "$ORIGINALS/pnpm-lock.yaml"'` | exit 0，两摘要完全相同 |
| B-D | `run_step B-D "$BASH_BIN" --noprofile --norc -c 'test "$(realpath -e "$READ_ME")" = "$READ_ME_REAL" && install -D "$READ_ME_REAL" "$ORIGINALS/react-README.md" && sha256sum "$READ_ME_REAL" "$ORIGINALS/react-README.md"'` | exit 0；`READ_ME_REAL` 必须经 realpath 重新验证且在 PREP/node_modules 内 |
| B-E | `run_step B-E "$BASH_BIN" --noprofile --norc -c 'test -d "$PREP/repo/node_modules" && test ! -L "$PREP/repo/node_modules" && "$NODE_BIN" --input-type=module -e '\''const{auditModuleTree}=await import(process.env.ISO+"/nl011-v2-isolated-modules.mjs");console.log(auditModuleTree(process.argv[1],process.argv[1]+"/node_modules").digest)'\'' "$PREP/repo" && stat -c "%d:%i:%F" "$PREP/repo/node_modules"'` | exit 0；目录必须是实体目录，保存 link inventory digest 与 dev:inode；健康判据不调用 readlink |

### 6.2 逐项 mutation / PLAN / restore / PLAN

PLAN 命令统一调用 §5.2 定义的 `plan_driver <ID>`。它用 `env -i` 构造环境白名单并使用已 pin 的绝对 `NODE_BIN`；每一行仍是具唯一 ID 的独立顶层命令，cwd 固定 `<PREP>/repo`，证据分别写入对应 ID 的 stdout/stderr/exit 和 driver evidence 子目录。不得把这些命令执行成一个批处理循环。

| ID | 唯一命令 | expected / evidence |
|---|---|---|
| M-A-1 | `run_step M-A-1 "$BASH_BIN" --noprofile --norc -c 'printf "\\n// NL011 mutation A\\n" >> "$DRIVER" && sha256sum "$DRIVER"'` | exit 0；摘要与 B-A 源摘要不同；stdout/stderr/exit 三联 |
| M-A-2 | `run_step M-A-2 plan_driver M-A-2` | exit 2；PLAN stdout 至少一行 static FAIL；stderr/摘要与该失败单独核对 |
| M-A-3 | `run_step M-A-3 "$BASH_BIN" --noprofile --norc -c 'install -D "$ORIGINALS/driver.ts" "$DRIVER" && sha256sum "$ORIGINALS/driver.ts" "$DRIVER"'` | exit 0；两 SHA 与 B-A 一致 |
| M-A-4 | `run_step M-A-4 plan_driver M-A-4` | exit 0 且 U1-1…U1-7 全部成立 |
| M-B-1 | `run_step M-B-1 "$BASH_BIN" --noprofile --norc -c 'printf "\\n// NL011 mutation B\\n" >> "$FAKE_RUNNER" && sha256sum "$FAKE_RUNNER"'` | exit 0；摘要与 B-B 不同 |
| M-B-2 | `run_step M-B-2 plan_driver M-B-2` | exit 2；至少一条 static FAIL，证据独立 |
| M-B-3 | `run_step M-B-3 "$BASH_BIN" --noprofile --norc -c 'install -D "$ORIGINALS/fake-runner.mjs" "$FAKE_RUNNER" && sha256sum "$ORIGINALS/fake-runner.mjs" "$FAKE_RUNNER"'` | exit 0；两 SHA 与 B-B 一致 |
| M-B-4 | `run_step M-B-4 plan_driver M-B-4` | exit 0 且 U1-1…U1-7 全部成立 |
| M-C-1 | `run_step M-C-1 "$BASH_BIN" --noprofile --norc -c 'printf "\\n# NL011 mutation C\\n" >> "$PREP/repo/pnpm-lock.yaml" && sha256sum "$PREP/repo/pnpm-lock.yaml"'` | exit 0；摘要与 B-C 不同 |
| M-C-2 | `run_step M-C-2 plan_driver M-C-2` | exit 2；至少一条 static FAIL，证据独立 |
| M-C-3 | `run_step M-C-3 "$BASH_BIN" --noprofile --norc -c 'install -D "$ORIGINALS/pnpm-lock.yaml" "$PREP/repo/pnpm-lock.yaml" && sha256sum "$ORIGINALS/pnpm-lock.yaml" "$PREP/repo/pnpm-lock.yaml"'` | exit 0；两 SHA 与 B-C 一致 |
| M-C-4 | `run_step M-C-4 plan_driver M-C-4` | exit 0 且 U1-1…U1-7 全部成立 |
| M-D-1 | `run_step M-D-1 "$BASH_BIN" --noprofile --norc -c 'printf "\\n<!-- NL011 mutation D -->\\n" >> "$READ_ME_REAL" && sha256sum "$READ_ME_REAL"'` | exit 0；先确认 readme realpath 在 PREP 自身 node_modules 内；摘要与 B-D 不同 |
| M-D-2 | `run_step M-D-2 plan_driver M-D-2` | exit 2；至少一条 static FAIL，证据独立 |
| M-D-3 | `run_step M-D-3 "$BASH_BIN" --noprofile --norc -c 'install -D "$ORIGINALS/react-README.md" "$READ_ME_REAL" && sha256sum "$ORIGINALS/react-README.md" "$READ_ME_REAL"'` | exit 0；两 SHA 与 B-D 一致 |
| M-D-4 | `run_step M-D-4 plan_driver M-D-4` | exit 0 且 U1-1…U1-7 全部成立 |
| M-E-1 | `run_step M-E-1 "$BASH_BIN" --noprofile --norc -c 'test ! -e "$PREP/node_modules.materialized" && test -d "$PREP/repo/node_modules" && test ! -L "$PREP/repo/node_modules" && mv "$PREP/repo/node_modules" "$PREP/node_modules.materialized" && ln -s "$CHECKOUT/node_modules" "$PREP/repo/node_modules" && test -L "$PREP/repo/node_modules" && realpath -e "$PREP/repo/node_modules"'` | exit 0；新链接解析到 checkout 共享依赖树；shared tree 只读，不修改 |
| M-E-2 | `run_step M-E-2 plan_driver M-E-2` | exit 2；至少一条 static FAIL；不能把 node import 失败当作本测试成立，需在 stderr/stdout 证明 driver 启动并被静态 closure 拒绝 |
| M-E-3 | `run_step M-E-3 "$BASH_BIN" --noprofile --norc -c 'test -L "$PREP/repo/node_modules" && rm -- "$PREP/repo/node_modules" && mv "$PREP/node_modules.materialized" "$PREP/repo/node_modules" && test -d "$PREP/repo/node_modules" && test ! -L "$PREP/repo/node_modules" && stat -c "%d:%i:%F" "$PREP/repo/node_modules" && "$NODE_BIN" --input-type=module -e '\''const{auditModuleTree}=await import(process.env.ISO+"/nl011-v2-isolated-modules.mjs");console.log(auditModuleTree(process.argv[1],process.argv[1]+"/node_modules").digest)'\'' "$PREP/repo"'` | exit 0；恢复为实体目录，inventory digest 和 dev:inode 均与 B-E 一致；不以 readlink 在健康目录上成功作为判据 |
| M-E-4 | `run_step M-E-4 plan_driver M-E-4` | exit 0 且 U1-1…U1-7 全部成立 |

顺序严格为 B-A…B-E → 对 A 做 M-A-1…4 → B → C → D → E → 整树 `plan-final`。每个 PLAN 由 `plan_driver` 重新创建最小环境；`NL011_ACCEPTANCE_EXECUTE`、`NODE_OPTIONS`、`NODE_PATH`、`NARRALENS_DELIVERY_ROOT` 均不进入子进程，`NARRALENS_ENABLE_RESEARCH_PROFILE=0` 显式绑定。每次复原要比较原字节 SHA；复原后 PLAN 的 U1 全谓词通过后才可进入下一项。任一复原失败、证据三联缺失、共享目录被写或需要人工猜测命令均立即停止并作废这一轮。不要运行当前 helper 替代这些独立三联。

## 7. future H5 的授权/操作细目

| Phase | 唯一允许内容 | 前置 / 产出关系 |
|---|---|---|
| A-1 | 窗口快照、路径声明、原始环境变量、生产根快照、端口观测 | G-01…G-08 先全部满足；产出 scope-open、root-before 和窗口声明；不 build |
| A-2 | C0/C1/C2/C3/C4/C5/C6 与 N/B-0 | build 后才检 CAND 产物；产出 candidate、独立 PREP、inputs、manifest、closure、capture、双 DB readback 与数据/依赖 SHA 对账 |
| A-3 | baseline PLAN、路线 B 20 条变异相关顶层动作及 plan-final | 只在 A-2 完成后；变异均在独立 PREP；原始字节复原，计划行集合回到 baseline；全部证据写三联 |
| A-4 | 独立 freeze review、MAIN 对账、freeze sheet 的限定字段、冻后 PLAN | A-3 通过后；冻结后输入和 digest 不得再改；冻后 PLAN 不能代替 A-5 |
| A-5 | 单次 E-1 EXECUTE | 精确 PREP/port/deadline/evidence-root/写集/失败停止规则写入独立 MAIN 授权；不重跑、不自动重试 |
| A-6 | 对 E-1 结果判定 | 是后置验收门，不是授权；包括完整 summary/verdicts、资源结束、rights/data、四 producer contention、素材 proxy/decode、`tool.version` |
| X | 关进程、scope close、root/端口二次观察、write-set 归档清单 | 成功/失败都执行；不可确认的进程/句柄视为未关闭，不判 PASS |

H4 controlled EXECUTE 为历史 EXIT=1，不能证明四生产者 contention/job terminal；未来必须在 E-1 真正采集。A-6 中任何 OPEN 使 verdict 不可能是普通 PASS。本 R6 不预签 A-1…A-5。

## 8. `tool.version` verdict 规则

- 字段结构确认：renderer 返回的 `tool` 与 `proxy` 平级；persisted materialization 不含 `tool.version`，所以 source 和可恢复性均 OPEN。不得改写成 `proxy.tool.version`，也不得从本机 `ffmpeg -version` 推断已持久化版本。
- `tool.version=OPEN` 阻断无保留的 `H5 PASS`。
- 本阶段没有 MAIN 限定接受裁决；未来若有裁决，必须单独保存决策人、范围、理由、已知风险、期限/失效条件，并将最终 verdict 明确标为受限结果。不得称“版本已核验”或“普通 PASS”。

## 9. 单一当前状态表

| ID | 当前证据/状态 | readiness 判定 |
|---|---|---|
| R4 review | NOT PASS，B0/M2/m1；SHA 见 §2 | 历史失败，不能启动 H5 |
| R5 candidate | 历史冻结候选；独立复核 NOT PASS，B1/M0/m0 | 关闭为 NOT PASS；保留原件 |
| R6 candidate | 本文件，等待摘要冻结/未参与者独审 | NOT FROZEN / NOT REVIEWED |
| G-01 起点快照 | R4 旧快照过期；本轮只读源快照不是 H5 窗口快照 | 未满足 |
| G-02 独立复核 | R5 独审 NOT PASS（B1/M0/m0）；R6 未复核 | 未满足 |
| G-03 资源/端口 | 本轮未预约/未检测 | 未满足 |
| G-04 字节基线 | §4 是 dirty live-tree 的观测值；候选/PREP 还未创建 | 未满足 |
| G-05 helper 版本/写闭包 | R4 所引用工具有摘要，实际 H5 写集/版本/用户批准尚未新冻结 | 未满足 |
| G-06 vendor root | 本轮未检查 | 未满足 |
| G-07 checkout node_modules/fake-runner | 当前只读确认 node_modules 为实体目录，fake-runner 有 SHA；仍需 A-1 时重验并绑定权限/来源 | 未满足 |
| G-08 ports | 本轮未检测 | 未满足 |
| G-09…G-18 | CAND/PREP、PLAN、M、freeze、EXECUTE、收尾均未运行 | NOT_RUN |
| A-1…A-5 | 本轮未签发 | 0/5 新授权 |
| `tool.version` | persisted value/source OPEN | 阻断普通 PASS |
| H5 | 未执行 | NO-GO / NOT_RUN |
| 人工验收 | 用户要求留在 NL-014 | NOT_RUN，不代签 |

R4 报告中的 G-01…G-08 “未满足”、G-09…G-18 “未执行”是 **2026-12-11 历史状态**；此表将本轮未观察状态明确写为未满足/未复核或 NOT_RUN，不继承旧 PASS。当前的 H5 NO-GO 不受这些文件未来 SHA 改变影响。

## 10. 当前待补事项与下一门

1. R6 环境闭包与路线 B 命令需由未参与者复核；候选字节及完整 SHA 尚未冻结，本文件不构成授权。
2. R6 独审通过后，MAIN 仍需另发 A-1 前置确认记录；逐一采集 G-01…G-08 的新证据和精确写集，并确认新增证据目录权限与空目录条件。
3. 只有 A-1…A-5 各自满足顺序、输入、责任人与文件授权，才可考虑 PLAN/freeze/EXECUTE/H5。任何授权缺失、OPEN 源、数据漂移或资源不足都保持 NO-GO。
4. `tool.version` 未闭合将阻断普通 PASS；如无 MAIN 限定接受裁决，最终结果不能报告为 PASS。
5. NL-010 人工验收继续留到 NL-014；本 R6 不修改 NL-014 HTML，也不发出人工审查邀请。

## 11. 本候选自检

- [x] R4 原件未改；来源 SHA 和 findings 映射写明。
- [x] §4 所列观察值均为完整 64 位 SHA；相应来源根、HEAD、工作树状态快照和 dirty 性质已说明。
- [x] tool.version OPEN 阻断普通 PASS，未批准豁免。
- [x] 路线 B 五种变异分别有具体 mutation、PLAN、restore、restore PLAN 命令和唯一证据三联路径；原字节备份独立列出。
- [x] 健康 node_modules 判定使用实体目录、非链接、inode 与 inventory digest；没有要求正常目录上的 readlink 成功。
- [x] 所有路线 B 命令只为未来建议步骤；本轮未执行。
- [x] 25 条路线 B 命令字符串与 4 个 Bash 代码块均通过静态 `bash -n` 语法检查；未执行命令正文。
- [x] H5、Host、PLAN、freeze、EXECUTE、测试、build、媒体、provider、GPU、render 未运行。
- [ ] R6 候选 SHA 需由独立 freeze receipt 记录；随后独立复核必须绑定 receipt 中的完整 SHA。

