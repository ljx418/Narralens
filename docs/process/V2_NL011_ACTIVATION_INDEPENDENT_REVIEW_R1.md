# NL-011 · MAIN 激活候选 · 独立复核 R1（未参与者）

- 任务：Orca Task `task_f25c03fcecb8`（Dispatch `ctx_2b6c724b581b`）· 独立复核者（非本票参与者）
- 日期：2026-12-15（Asia/Shanghai）
- 受审对象：`docs/process/V2_NL011_MAIN_FREEZE_R1.json`
  - Windows 路径：`C:\workSpace\videoWorkLine\Narralens\docs\process\V2_NL011_MAIN_FREEZE_R1.json`
  - 声明 SHA-256：`170cff89d41d2ea4079023b4a48ff4405ffee8b3dcae8aa6a9a75a2da9fe6b26`
  - **实测 SHA-256：一致**（工作树与已入库的 `4894b7d` 版本两处均相同）
- 复核基线：`git rev-parse HEAD` = `4894b7d085782aad2b32337b04c83b9a4dd9ad33`（清单自称的 `source` 为其父提交 `0ed38512c8e1119d5f6b05cc3b694e6ffcc2db94`，核对一致）
- 受审对象自述范围：`MAIN activation candidate only. NOT A-2, readiness or runtime authorization.`

**本次复核未修改任何候选、未做任何 Git 写入、未启动 Host/GPU、未跑正式窗口/PLAN/渲染、未写库。唯一新增文件是本件。**

---

## 0. 结论摘要

| 判定 | 内容 |
|---|---|
| 清单本身（结构与字节） | **通过**。21 项 = 冻结 15 + 激活 6；路径与摘要 **21/21 与真实字节一致**；15 项与 `V2_NL011_RUNTIME_WIRING_FREEZE_R1.sha256` 的集合与摘要**逐项相等**；`original_manifest_sha256` 指向的正是那份 15 件冻结文件 |
| 激活合同的内部一致性 | **通过**。`steps` 6 条与 `commands[]` 逐字相同、顺序与 `ordering.sequence` 一致、唯一 guard = `PLAN-BASE ← N-GATE exit 0`；83 行 × `expected_roots` 与三根集合**零矛盾**；83/56/66 与 `root_sizes` 一致；`delta` 的 `was` 值与父闭包候选逐条相符 |
| 门与拒绝路径（逻辑） | **通过**。N-GATE 9/9；篡改一根 → exit 1 且下游**连 exit 文件都没有**；换合同 → exit 3 同样拒绝下游 |
| **在当前树上是否可执行** | **不通过**。`SRC-00`（checkout 根）在 `4894b7d` 上**实测 exit 1**：`checkout` 83 项里有 **2 项摘要失配**（`offline-guard.test.ts`、`tests/wave2/m4a/harness.ts`），起因是提交 `3e09f36` 的路径合并改写。合同自身的 guard 随之把 PLAN-BASE 拒掉 ⇒ **该激活包在它自称的 source 提交上不可执行**（见 F-1） |
| 建议 | **不得按现状签发"可执行激活"**。要么以"已知阻塞"标注后冻结字节，要么先按 §7 的级联修复、重跑离线复测、再做一次独立复核 |

一句话：**字节冻结层面没有发现伪造或漂移；问题不在被冻结的 21 件本身，而在于被冻结的合同所绑定的源摘要在迁移提交后已经失配 2 行**，导致合同在真实根上第一道门就停。

---

## 1. 复核环境与命令

工作树：`/mnt/c/workSpace/videoWorkLine/Narralens`（Windows：`C:\workSpace\videoWorkLine\Narralens`）
Node：`/usr/bin/node` v22.22.1；`sha256sum`、`git` 可用。

```sh
# C1 清单自身摘要
sha256sum docs/process/V2_NL011_MAIN_FREEZE_R1.json
# → 170cff89d41d2ea4079023b4a48ff4405ffee8b3dcae8aa6a9a75a2da9fe6b26   （与任务给定值一致）
git show 4894b7d:docs/process/V2_NL011_MAIN_FREEZE_R1.json | sha256sum
# → 同上（已入库版本与工作树一致）

# C2 21 项逐项摘要核对（只读）
python3 - <<'EOF'   # 对 sha256{} 的每一项重算 sha256 并比对
EOF
# → 21 entries, mismatches: 0

# C3 15+6 结构分解（冻结文件 ↔ 清单）
python3 - <<'EOF'   # 读 V2_NL011_RUNTIME_WIRING_FREEZE_R1.sha256，按 Narralens/ 与
                    # Narralens-agents/main-integration/ 前缀重映射到仓库根，与清单比对
EOF
# → freeze-file items: 15 / manifest non-activation: 15 / manifest activation: 6
#   15 set equal to manifest non-activation set: True
#   digests equal: True

# C4 冻结文件原样自检（工作区根）
cd /mnt/c/workSpace/videoWorkLine && sha256sum -c Narralens/docs/process/V2_NL011_RUNTIME_WIRING_FREEZE_R1.sha256
# → 10 OK / 5 FAILED（Narralens-agents/main-integration/… 不存在），exit 1   ← 见 F-2

# C5 门用例（单树复跑）
cd docs/process/V2_NL011_RUNTIME_ACTIVATION_R1 && node n_branch_gate.v3.test.mjs
# → 9/9 scenarios behaved as expected, exit 0

# C6 账本集成（原样）
node activation_ledger_integration.test.mjs
# → 1/5，exit 1（根指向已移除的 main-integration）

# C7 账本集成（把 SOURCE_ROOT 改指仓库根后在 /tmp 副本上复跑）
sed -i 's#/mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration#/mnt/c/workSpace/videoWorkLine/Narralens#g' /tmp/nlrev2/*.mjs
# → 4/5：仅"正支（门通过、下游替身被调用）"失败，退出码 '1' !== '0'

# C8 逐行核对三根预期集 × 树内真实字节（83/56/66）
python3 - <<'EOF'   # 对 roots[stage] 的每一行重算 sha256 与合同 rows 比对
EOF
# → checkout 83 mismatched: 2 ；cand 56 mismatched: 0 ；prep 66 mismatched: 0

# C9 直接跑入口（checkout 根 = 仓库根）
NL011_EVIDENCE_DIR=/tmp/m1 node docs/process/V2_NL011_RUNTIME_WIRING_R1/source_check_entry.v2.mjs \
  --stage checkout --root /mnt/c/workSpace/videoWorkLine/Narralens
# → exit 1，FAIL DIGEST_MISMATCH:tests/agent-driven/media/offline-guard.test.ts:8bcd22fc…!=c4abe6ae…,
#            tests/wave2/m4a/harness.ts:d5b817cf…!=1c97271b…      binding.verifier_exit=1

# C10 把两行失配恢复成冻结摘要（/tmp 替身，不动仓库）后复跑整条链
#   → 5/5 scenarios behaved as expected（正支门通过、下游替身被调用）

# C11 冻结 15 件内的其余离线用例（/tmp 副本、根改指）
node source_check_entry.v2.test.mjs   → 6/8
node verify_source_lock.v2.test.mjs   → 11/12
node n_branch_gate.test.mjs           → 11/11
node entry_ledger_integration.test.mjs→ 1/3
# → 全部失败点同源于 C9 的两行摘要

# C12 实现树用例（冻结第 15 件）
node --import tsx docs/execution/nl-011-queue-recovery/nl011-v2-runtime-wiring.test.mjs
# → 5/5, exit 0

# C13 合同内部一致性
python3 - <<'EOF'   # steps↔commands 逐字比对、guard、rows×expected_roots 矛盾、named_components 摘要
EOF
# → steps 6/6 一致；guard 仅 PLAN-BASE←N-GATE(0)；rows 83 矛盾 0；named_components 8/8 摘要一致
```

---

## 2. 15 + 6 逐项核对

### 2.1 冻结 15 件（源自 `docs/process/V2_NL011_RUNTIME_WIRING_FREEZE_R1.sha256`，摘要 `748c36ee04bb818e50b95ee75279bf2dd83ff40257ab3049ba104062e36082de`）

| # | 项（仓库根相对路径） | 清单摘要 vs 实测 | 性质 | 本次离线结论 |
|---|---|---|---|---|
| 1 | `docs/process/V2_NL011_RUNTIME_WIRING_R1/SOURCE_LOCK_ROOT_CONTRACT_R1.json` | ✓ `506b036f…` | 每根预期集合同（83/56/66、83 行、50 边） | 与激活目录同名件**逐字节相同**；行摘要 81/83 命中（见 F-1） |
| 2 | `docs/process/V2_NL011_RUNTIME_WIRING_R1/SOURCE_LOCK_TEMPLATE_R1.json` | ✓ `f7c7ba59…` | 绑定合同（路径+SHA+content 摘要） | 与激活合同 `named_components.template` 一致；其 `procedure` 命令仍是旧形（见 F-4） |
| 3 | `docs/process/V2_NL011_RUNTIME_WIRING_R1/V2_NL011_RUNTIME_WIRING_RECEIPT_R1.md` | ✓ `8104f60f…` | 上一票回执 | 文档件，未发现与字节冲突的表述 |
| 4 | `docs/process/V2_NL011_RUNTIME_WIRING_R1/entry_ledger_integration.test.mjs` | ✓ `2f21be90…` | v1 账本集成用例 | 单树下 1/3（正支因 F-1 失败） |
| 5 | `docs/process/V2_NL011_RUNTIME_WIRING_R1/n_branch_gate.mjs` | ✓ `f7e06d02…` | v1 门 | 11/11（夹具级） |
| 6 | `docs/process/V2_NL011_RUNTIME_WIRING_R1/n_branch_gate.test.mjs` | ✓ `f1d14ed3…` | v1 门用例 | 11/11 |
| 7 | `docs/process/V2_NL011_RUNTIME_WIRING_R1/source_check_entry.v2.mjs` | ✓ `bd98b2dd…` | 正式入口 | 自检邻近三件（合同/模板/验证器）✓；**自身字节未被任何执行断言绑定**（见 F-3） |
| 8 | `docs/process/V2_NL011_RUNTIME_WIRING_R1/source_check_entry.v2.test.mjs` | ✓ `f7965b5b…` | 入口用例 | 6/8（两处失败同源于 F-1） |
| 9 | `docs/process/V2_NL011_RUNTIME_WIRING_R1/verify_source_lock.v2.mjs` | ✓ `e1739496…` | 每根验证器（fail closed） | 11/12（唯一失败为 checkout 实树） |
| 10 | `docs/process/V2_NL011_RUNTIME_WIRING_R1/verify_source_lock.v2.test.mjs` | ✓ `ce6d8f11…` | 验证器用例 | 同上 |
| 11 | `docs/execution/nl-011-queue-recovery/nl011-v2-freeze.ts` | ✓ `372d103a…` | 复制名单 / 闭包权威 | `REQUIRED_CLOSURE_FILES` = 28，与合同 `copy_scope.prep.lane_runtime_files` **逐条相等** |
| 12 | `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-fix-identity.ts` | ✓ `c61bfca5…` | 共享身份权威 | 合同 `delta.added_rows` 的新增行，摘要与树一致 |
| 13 | `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts` | ✓ `b12789db…` | driver | 静态导入闭包成立（B1 用例 ✓） |
| 14 | `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts` | ✓ `fd10c6a9…` | prepare（复制名单） | `COPY_PATHS` = 6 目录 + `LANE_RUNTIME_FILES` |
| 15 | `docs/execution/nl-011-queue-recovery/nl011-v2-runtime-wiring.test.mjs` | ✓ `a01c6dcd…` | 实现树定向用例 | **5/5 通过**（B1/B2/B2b/B3） |

### 2.2 激活 6 件（`docs/process/V2_NL011_RUNTIME_ACTIVATION_R1/`）

| # | 项 | 清单摘要 vs 实测 | 本次离线结论 |
|---|---|---|---|
| 16 | `activation_ledger_integration.test.mjs` | ✓ `ffbd6759…` | 原样 1/5；根改指 4/5；两行失配恢复后 **5/5** |
| 17 | `n_branch_gate.v3.mjs` | ✓ `ab6d0996…` | 固定加载同目录合同、拒 `--contract`（exit 2）、字节不符 exit 3；**9/9** |
| 18 | `n_branch_gate.v3.test.mjs` | ✓ `49bbc84b…` | 9/9 |
| 19 | `SOURCE_LOCK_ROOT_CONTRACT_R1.json` | ✓ `506b036f…` | 与第 1 项**逐字节相同**（合同自述的约束成立） |
| 20 | `V2_NL011_RUNTIME_ACTIVATION_CONTRACT_R1.json` | ✓ `03ec9b14…` | 内部一致性全过（§3） |
| 21 | `V2_NL011_RUNTIME_ACTIVATION_RECEIPT_R1.md` | ✓ `85549dc9…` | 文档件；其 §3 的"5/5"在**旧树**成立，在当前树不成立（见 F-1） |

> 说明：清单未收录 `V2_NL011_RUNTIME_WIRING_INDEPENDENT_REVIEW_R1.md`（激活合同 `supersedes.frozen_candidate_review` 引用了它，实测摘要 `5be2901b…` **一致**）。把它补进冻结集属可选加固，不是缺陷。

---

## 3. 激活合同与 steps 核对

| 核对项 | 结果 |
|---|---|
| `steps` 6 条与 `commands[]` 逐字相同 | ✓ 6/6 |
| 顺序与 `ordering.sequence` 一致 | ✓ SRC-00-pre → SRC-00 → SRC-01 → SRC-02 → N-GATE → PLAN-BASE |
| 唯一 guard | ✓ `PLAN-BASE.guard = {step:"N-GATE", exit_code:0}`，其余 5 条 `guard:null` |
| `named_components`（entry / gate / contract / template / verifier + 4 件实现） | ✓ 8/8 摘要与真实字节一致 |
| `expected_sets` 83/56/66 ↔ 合同 `root_sizes` ↔ `roots` 实际长度 | ✓ 三处一致 |
| 83 行的 `expected_roots` ↔ 三根集合成员关系 | ✓ **0 矛盾**，无"在根里却未声明"或"声明了却不在根里"的行 |
| `delta`（父件 `26ae65b5…` 82 行/48 边 → 83 行/50 边；三处 `changed_rows`） | ✓ 父件实测摘要 `26ae65b5…` 一致；三处 `was` 值与父件行摘要**逐条相符**；`added_rows` = `materialize-fix-identity.ts` ✓ |
| `copy_scope.prep.lane_runtime_files` ↔ 实现 `REQUIRED_CLOSURE_FILES` | ✓ 28 = 28，逐条相等 |
| `replaced_commands` / `retained_commands` 与 R7 的 N 门映射 | 与 R7 文档一致（N-00a…N-00d → SRC-00；N-10 → SRC-01/02；新增 N-GATE；N-11/N-12/N-13 保留） |

结论：合同**作为数据**自洽，未发现"授权载体指向旧四件"那一类 MAJOR-1 复发（`supersedes` 块明确写明被取代件及其 `3cf00ef1…` 摘要）。

---

## 4. SRC / N-GATE 正反与下游拒绝（实测）

### 4.1 正支

| 场景 | 结果 |
|---|---|
| 入口 `checkout` 根 = 仓库根 | **exit 1**（两行摘要失配）→ 见 F-1 |
| 入口 `cand` 根 = 合同 56 项铺出的子树 | exit 0，`verifier_exit=0`，绑定行带本轮 EVID |
| 入口 `prep` 根 = 合同 66 项铺出的子树 | exit 0，`verifier_exit=0` |
| N-GATE 完整轮（夹具） | exit 0，输出含 `downstream: "PLAN-BASE may run only when this gate exits 0"` |
| 整条链（替身根） | **5/5**（在把两行失配恢复成冻结摘要的 `/tmp` 替身根上）：SRC-00/01/02 三收据 exit 0 → N-GATE exit 0 → PLAN-BASE 替身被调用，`PLAN-BASE.exit=0` |

### 4.2 反支与拒绝路径

| 场景 | 期望 | 实测 |
|---|---|---|
| 缺收据 / 三联不完整 / 收据未通过 / stderr 非空 | STOP | ✓（门用例） |
| 收据字节与冻结权威不符 | STOP | ✓ |
| 旧轮三联拷进新根（EVID 不同） | `STALE_ROUND` | ✓ |
| 错根 / 错舞台 / 内外退出码不一致 / 预期集不符 | STOP | ✓ |
| 门旁**换合同** | 不回答，exit 3 | ✓（账本集成第 4 场景：exit 3 + 阶段 shell 收到 guard 说明 + `PLAN-BASE.exit` **不存在**） |
| **篡改一根**（候选树字节被改） | 门非零、下游不跑 | ✓（exit 1 + shell 输出 `the guard N-GATE did not exit 0: PLAN-BASE is not run` + `PLAN-BASE.exit` **不存在**） |
| 给门传 `--contract` | 用法错误 exit 2 | ✓ |
| 入口旁的验证器/合同被换 | 加载前即拒绝 | ✓ |
| 缺项 / 空边集 / 旧 28 行形状 | 拒绝，不静默通过 | ✓ |

**下游拒绝判定：成立。** 合同的 guard 是数据而非自觉：`steps[].guard` 写明 N-GATE 非零即 PLAN-BASE 不跑，负支实测 PLAN-BASE 连 exit 文件都不生成，且拒绝说明进入阶段 shell 输出。

---

## 5. A-2 PREP 与迁移差异

| 项 | 核对结果 |
|---|---|
| 三根集合与真实复制范围 | ✓ CAND 56 = `COPY_PATHS` 导出的子集；PREP 66 = CAND 56 + 10 个 lane 受审行 |
| PREP 的字节闭包变化 | ✓ 合同已含 `nl011-v2-preview-selection.ts` 与 `nl011-v2-materialize-fix-identity.ts`（driver 静态导入前者），满足上一票"PREP 须复制并纳入闭包"的要求 |
| 合同 `copy_scope.prep.lane_runtime_files`(28) ↔ 实现 `REQUIRED_CLOSURE_FILES`(28) | ✓ 逐条相等；driver 的 5 个 lane 静态导入（`owned-roots.mjs`/`isolated-host.ts`/`project-ledger.ts`/`claim-observer.ts`/`preview-receipts.ts`）都在复制名单内（B1 用例 ✓） |
| 迁移后三根行摘要命中 | ✓ CAND **56/56**、PREP **66/66**；checkout **81/83**（失配 2 行，均属 `source_only`，不在 CAND/PREP） |
| A-2 产物是否已重冻 | **未重冻**：A-2 的真实 CAND/PREP 根尚未生成（`00_CURRENT_STATE.json` 记"尚未生成实际运行根"）。合同 `ordering.sequence` 已写明"A-2 的候选/准备产物**需要重冻**"，激活回执 §4 也列为 NOT_RUN ⇒ 声明与实际一致，但重冻动作**仍待 MAIN 派发** |
| 迁移路径重映射的影响 | 冻结测试与实现**硬编码**旧根 `/mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration`（5 个 `.mjs`）⇒ 单树布局下"真实树"场景无法复现（`STAGE_ROOT_MISSING`）；这是**复现性**问题，不是字节漂移 |

---

## 6. 发现

### F-1（阻塞级 / MAJOR）：checkout 预期集在当前树上失配 2/83，SRC-00 第一道门即停

- 现象：`source_check_entry.v2.mjs --stage checkout --root <仓库根>` → **exit 1**，`verifier_exit=1`，
  `DIGEST_MISMATCH:tests/agent-driven/media/offline-guard.test.ts:8bcd22fc…!=c4abe6ae…, tests/wave2/m4a/harness.ts:d5b817cf…!=1c97271b…`
- 归因：合同里的两行摘要**逐字节等于提交 `e9f9cd8` 的文件内容**（实测 `git show e9f9cd8:<file> | sha256sum` = 期望值）。提交 `3e09f36`（"Consolidate runtime, launcher and test paths…"）改写了这两个文件里的上游路径常量：
  - `tests/agent-driven/media/offline-guard.test.ts`：`const REAL_UPSTREAM = "/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b/vendor/openfilm"` → `` `${process.cwd()}/vendor/openfilm` ``
  - `tests/wave2/m4a/harness.ts`：`export const REAL_UPSTREAM_PARENT = "/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b"` → `process.cwd()`
- 传导：`SRC-00` exit 1 ⇒ 收据非零 ⇒ `N-GATE` 判 `RECEIPT_NOT_PASSED` ⇒ 按合同 guard **PLAN-BASE 被拒**。实测账本集成正支失败（根改指后 4/5；把两行恢复成冻结摘要的替身根上 **5/5**）⇒ **唯一阻塞点就是这两行**，其余链路完好。
- 影响面：两行都在合同的 `source_only` 里（源码专属测试/记录），**不在 CAND/PREP 的 56/66 内** ⇒ 只影响 SRC-00，不影响运行根的内容闭包。
- 性质判断：这是**迁移后的源摘要过期**，不是伪造；两份文件的改动本身是路径合并的既定动作。清单自称 `source=0ed3851`，而 `0ed3851` 树上的这两行已是新摘要 ⇒ **清单在其自称的 source 上就不可执行**。
- 修复代价：见 §7 的摘要级联。

### F-2（次要 / MINOR）：冻结清单文件自身的 5 条路径仍指向已移除的根

- `sha256sum -c Narralens/docs/process/V2_NL011_RUNTIME_WIRING_FREEZE_R1.sha256`（工作区根）→ **10 OK / 5 FAILED**，exit 1（`Narralens-agents/main-integration/…` 不存在）。
- 字节本身**未漂移**：这 5 项在仓库根的字节与冻结值一致（MAIN 清单 21/21 匹配）。属于**路径重映射**未落到冻结文件里；回执 §3 的复现命令照抄会在单树布局下失败。

### F-3（次要 / MINOR）：入口自身字节没有任何**执行**断言绑定

- `SRC-00-pre` 只执行 `sha256sum -- "$ENTRY_FILE"`（exit 0 即算通过），其输出**未被任何步骤或门比对**；合同也没有写死入口的期望摘要。
- `n_branch_gate.v3.mjs` 的 `FROZEN_AUTHORITY.entry.sha256`（`bd98b2dd…`）是**死代码**：全仓检索 `FROZEN_AUTHORITY.entry` / `entry.sha256` **零引用**；收据绑定行里也没有 `entry_sha256` 字段（只有 contract/template/verifier 三个）。
- 后果：若入口文件被改写，`SRC-00-pre` 仍会"通过"，而门无从发现（入口只自检**邻近**的合同/模板/验证器，不自检自身）。属 fail-open 的一处缺口。

### F-4（次要 / MINOR）：模板（冻结 15 件内）的 `procedure` 命令仍是旧形，与激活合同的 `steps[]` 双源不一致

- 模板里的 `SRC-00/01/02` 命令**不带** `NL011_EVIDENCE_DIR=$EVID`（激活合同的 `steps[]` 带）；模板条目还标了 `"executes": false`。
- 若消费者按模板执行，入口拿不到 EVID ⇒ 门以 `EVID_NOT_DECLARED` 停止（**fail-closed**，不会静默放行），但两个载体给出的命令不同，属文档/合同双源。

### F-5（提示 / INFO）：PREP 预期集只绑定 28 个 lane 复制件中的 10 个

- 合同 `copy_scope.prep.lane_runtime_files` 声明 28 个 `LANE_RUNTIME_FILES`，其中只有 10 个是合同的"行"，其余 18 个（含 driver 静态导入的 5 个模块）**被复制但不绑定摘要**——它们的字节只由"名字在闭包里"保证，不由摘要保证。这是合同的既定分层（行 = 受审项），非缺陷，但 MAIN 若要求运行根"逐字节可证"，需要补一层 lane 摘要表。

### F-6（提示 / INFO）：清单的 `source` 已不是 HEAD

- 清单 `source=0ed3851…`（生成时 HEAD），现 HEAD 为 `4894b7d…`（该提交把清单本身入库，并只改文档）。`4894b7d` 未触碰 83 行中的任何一行 ⇒ 对 F-1 无影响，但清单的 `source` 字段在引用时**不是当前 HEAD**，引用方需知。

---

## 7. 修复路径（若 MAIN 决定让该包可执行）

F-1 的修复不是"改两个摘要"这么简单，它触发一条**摘要级联**（实测依赖链）：

1. `SOURCE_LOCK_ROOT_CONTRACT_R1.json`：重导 `offline-guard.test.ts`、`tests/wave2/m4a/harness.ts` 两行摘要（其余 81 行不动）⇒ 合同**文件字节**变 ⇒ 其 `content_sha256` 亦变。
2. `SOURCE_LOCK_TEMPLATE_R1.json`：`manifest.sha256` + `manifest.content_sha256` 必随之改（否则模板与合同脱钩）。
3. `source_check_entry.v2.mjs`：`FROZEN_INPUTS["SOURCE_LOCK_ROOT_CONTRACT_R1.json"]` 必改（入口会因摘要不符拒绝加载）。
4. `n_branch_gate.v3.mjs`：`FROZEN_AUTHORITY.contract.sha256` 必改（否则门 exit 3 不回答）。
5. `V2_NL011_RUNTIME_ACTIVATION_CONTRACT_R1.json`：`named_components` 的 entry/template/verifier/gate 四个摘要必改。
6. `docs/process/V2_NL011_MAIN_FREEZE_R1.json`：21 项摘要与 `source` 必重出。
7. 两处旧根硬编码（5 个 `.mjs` 的 `SOURCE_ROOT`、冻结文件里 5 条 `Narralens-agents/main-integration/` 路径）需按"单树"重映射，或改为由环境变量传入并写进合同 `variables`。
8. 复跑：N-GATE 用例、账本集成正反例、入口/验证器用例、实现树用例，并把 `NL011_VENDOR_ROOT`（R7 的 C-3 步用到，指向主目录 `vendor/openfilm`）显式化。
9. 之后再做一次**未参与者**独立复核。

（本次未执行上述任何修改：候选只读。）

---

## 8. 未运行 / NOT_RUN

| 项 | 状态 |
|---|---|
| 真实窗口 A-1 / A-2 / C-3 / N 分支 / PLAN-BASE / H5 / Route B | **NOT_RUN**（无授权；离线只铺替身根） |
| Host 启动、GPU、渲染、媒体、下载、写库 | **NOT_RUN** |
| 任何 Git 写入（提交/暂存/改历史） | **NOT_RUN**（本次只新增本文件，未提交） |
| A-2 产出的**真实** CAND / PREP 根与"重冻" | **NOT_RUN**（尚未生成；合同已声明需重冻） |
| `vendor/openfilm` 子模块实际解析、`NL011_VENDOR_ROOT` 的真实取值 | **NOT_RUN**（未检视 vendor 目录） |
| T-01…T-22 外部工具锁采集（NODE_BIN / SHA256SUM_BIN / env 绝对路径） | **NOT_RUN**（本次用本机 `node`/`sha256sum` 作离线替身；**不得**据此声称等于 T-03/T-07 采集值） |
| 原生 Chromium 启动样本；迁移备份 zip（`Narralens-migration-backups/governance-2026-12-15T15-12-45.zip`）核验 | **NOT_RUN** |
| 真实 EVID 根下的三联收据（本次全部在 `/tmp` 替身 EVID 下产生） | **NOT_RUN** |
| 既有窗口的账本状态、A-1…A-5 阶段状态、R7/R8/R9 历史改写 | **NOT_RUN / 未触碰**（只读核对） |

---

## 9. 结论

1. **清单本体可信**：SHA-256 与任务给定值一致；21 项 = 冻结 15 + 激活 6，路径与摘要 21/21 与真实字节一致；15 项与 `V2_NL011_RUNTIME_WIRING_FREEZE_R1.sha256` 的集合/摘要逐项相等；`original_manifest_sha256` 指向正确；未发现摘要伪造、路径张冠李戴或被点名组件缺失。
2. **激活合同作为数据自洽**：6 条 steps 与 commands 逐字一致、顺序正确、guard 唯一且方向正确（PLAN-BASE 仅在 N-GATE exit 0 后运行）；83 行与三根集合零矛盾；83/56/66 三处一致；delta 与父闭包候选逐条相符；PREP 复制闭包与实现侧 28/28 相等。
3. **门与拒绝路径成立**：N-GATE 9/9；换合同 exit 3、篡改根 exit 1，两条负支都让 PLAN-BASE **连 exit 文件都不生成**，且拒绝说明进入阶段 shell 输出。
4. **但该包在当前树上不可执行**（F-1）：`SRC-00` 实测 exit 1，两行 checkout 摘要因迁移提交 `3e09f36` 失配；这与 `00_CURRENT_STATE.json` / `06_NEXT_GOAL.md` 已记的"81/83、SRC-00 没有回执"**一致**（本次为独立复核确认，非引用）。把这两行恢复成冻结摘要后整链 **5/5** ⇒ 修复面清晰、其余部分无须返工。
5. **建议**：MAIN 在 §7 的级联修复与复测完成前，**不签发"可执行激活"**；如需先行冻结字节，应在清单上显式标注 F-1 为已知阻塞，并把它纳入下一次独立复核的必查项。

---

## 附录 A：证据清单（本次产生的离线产物，均在仓库外）

| 证据 | 位置 | 说明 |
|---|---|---|
| 21 项摘要核对脚本输出 | 本次终端记录 | 21/21 一致 |
| 15+6 结构分解 | 本次终端记录 | 集合与摘要相等 |
| checkout/cand/prep 行摘要命中 | 本次终端记录 | 81/83、56/56、66/66 |
| 入口 checkout 实跑 | `/tmp/m1/`（stdout/stderr） | exit 1 + DIGEST_MISMATCH |
| 替身根（两行恢复）整链复跑 | `/tmp/fakecheckout/repo`、`/tmp/nlrev2/` | 5/5 |
| 根改指的账本集成 | `/tmp/nlrev/` | 4/5（正支失败） |
| 根改指的冻结用例 | `/tmp/wir/` | 6/8、11/12、11/11、1/3 |
| 冻结文件原样自检 | 工作区根 | 10 OK / 5 FAILED |

## 附录 B：本件与受审对象的字节

| 文件 | SHA-256 |
|---|---|
| `docs/process/V2_NL011_MAIN_FREEZE_R1.json`（受审） | `170cff89d41d2ea4079023b4a48ff4405ffee8b3dcae8aa6a9a75a2da9fe6b26` |
| `docs/process/V2_NL011_RUNTIME_WIRING_FREEZE_R1.sha256`（清单 `original_manifest_sha256` 指向） | `748c36ee04bb818e50b95ee75279bf2dd83ff40257ab3049ba104062e36082de` |

**本件不签 NL-011 readiness、不签 H5、不放行任何阶段、不构成运行授权。**
