# PLAN_MAPPING · NL-011 Route B 的命令对照表（未签发）

**状态：草案，未签发。** 本表由实施席（ClaudeCode A）拟写，**不构成任何授权**，不签发 A-3、A-4、A-5 或 H5。授权由 MAIN 另行具名签发。

对照表机制与 C-6b / X-2 相同：**R7 正文逐字节不动，冻结驱动不动**；每条替换都在本表里逐字列出，由执行侧（`a3entry.py`）按表应用。本表满足独审 `V2_NL011_REPLAY_REVIEW.md` §3.4 的 **D-1…D-5**。

---

## 1. 逐条替换（D-1）

### 1.1 `plan_driver` 的证据目录（R7 §5.2，`plan_driver` 体内）

| # | R7 原文 | 替换为 | 依据 |
|---|---|---|---|
| M-1 | `NL011_EVIDENCE_DIR="$EVID/route-b/${id}.driver-evidence"` | `NL011_EVIDENCE_DIR="$PREP/evidence/v2-materialize"` | 冻结驱动 `:205-206` 的默认证据根、`:534-535` 把证据根交给 `judgeRootContainment`：**证据根必须在 PREP 内**，否则驱动自拒（R7 原文会被驱动自己的守卫拒绝） |

配套的执行前检查（执行侧每次返回后再查一次）：

- `$PREP/evidence` 到 `$PREP/evidence/v2-materialize` 的**父目录逐级**：必须是真实目录、**不是符号链接**、位于独占 PREP 内；
- 目标 `$PREP/evidence/v2-materialize`：**必须不存在**，且**不是悬空符号链接**；
- **PLAN 不创建目标**（驱动的 `mkdirSync(EVIDENCE)` 属 EXECUTE 分支）；每次 PLAN 返回后**再次确认目标仍不存在**；
- `EVID/steps` 的原始三联位置不变；`EVID/route-b` 的备份位置不变（`$ORIGINALS`）。

### 1.2 Node 诊断分流（R7 §5.2，`plan_driver` 体内）

| # | R7 原文 | 替换为 | 依据 |
|---|---|---|---|
| M-2 | `"$NODE_BIN" --import tsx "$DRIVER"` | `"$NODE_BIN" --redirect-warnings="$EVID/route-b/${id}.driver-evidence/node.warnings" --import tsx "$DRIVER"` | Node v22.22.1 导入 `node:sqlite` 写两行警告，污染 U1（U1 要求 stderr 恰一行）。参数位置在 `"$NODE_BIN"` 之后、`--import tsx` 之前 |

### 1.3 E-1 的证据目录（**只列出，不实施**）

| # | R7 原文 | 应为 | 状态 |
|---|---|---|---|
| M-3 | `NL011_EVIDENCE_DIR="$EVID/E-1.driver-evidence"` | 同 1.1 的方向：证据根须在 PREP 内 | **不实施**：E-1 属 A-5，须另签（见 §3） |

### 1.4 M-\*-2 槽的外层控制流（exit 2 是**预期**结果）

R7 §6.2 的 M-\*-2 槽的判据是 **exit 2 + 至少一条 static FAIL**：变异让计划**理应**被静态预检拒绝。外层控制流（R2 对照表的 bash 块）本来要求 `rc == 0`，会把这条**预期的**失败当成账本失败，并且**挡住下一个 -3 还原槽**。因此对 M-\*-2 槽，外层控制流的**两处**判据同时改为 2：

| # | R2 对照表原文 | M-\*-2 槽用 |
|---|---|---|
| M-4 | `(( rc == 0 )) \|\| exit "$rc"` | `(( rc == 2 )) \|\| exit "$rc"` |
| M-5 | `[[ "$(<"$EVID/steps/$id.exit")" == 0 ]] \|\| exit 125` | `[[ "$(<"$EVID/steps/$id.exit")" == 2 ]] \|\| exit 125` |

**只改末行是不够的**：首行会先退出。三联仍按原样保留，exit 文件记 2。

槽的判据用**冻结驱动的真实格式**（不自行推断）：

- 驱动 `:777` 把检查行渲染为 `    ${ok ? "ok  " : "FAIL"} [${stage}] ${name}: ${detail}`，静态预检失败即
  `    FAIL [static] the runtime execution closure is the pinned one: …`；
- 静态预检写 stderr：`the static preflight has N failure(s): the plan is not sound.`；
- 退出码 2。

因此"至少一条 static FAIL"在本表里读作 **stdout 中存在 `    FAIL [static] ` 开头的行**，且 stderr 逐字为上面那一句。**M-\*-4 与 PLAN-BASE/PLAN-FINAL 仍按 U1 判**；M-\*-2 与 M-\*-4 都走 §2 的警告核验。

**驱动可以同时产生多条 closure static 失败**（`:686-712`：pinned / coverage / isolation；E-2 尤其如此，`freeze.ts:430` 的闭包差异会同时命中 pinned 与 isolation）。因此 stderr 的 `N` **不是常量**：它必须与 stdout 里**实际唯一**的 static 检查名集合等长。判据：

| 条件 | 落实 |
|---|---|
| 失败集合的**唯一**名 | 取 stdout 中 `    FAIL [static] <name>: ` 的名字，去重后按出现顺序 |
| 只允许三项 | 名字必须在 {`the runtime execution closure is the pinned one`, `the runtime execution closure covers what the round runs`, `the runtime execution closure stays inside the copy`} 内；出现**别的** static 失败即拒 |
| 必须含 pinned | 集合里没有 pinned 即拒（变异动的是依赖树，闭包必须失配） |
| stderr 的 N | `the static preflight has N failure(s): the plan is not sound.` 的 N 必须等于唯一名集合的大小；错数即拒 |
| 字节不归一化 | stdout/stderr 与诊断文件一律 `read_bytes().decode()` 读取：CRLF **不被**折成 LF，因此 CRLF 的 stderr 与诊断文件都被拒 |

---

## 2. 条件 D-2 / D-3：分流与核验

| 条件 | 执行侧的落实 |
|---|---|
| **D-2** 只对 PLAN 生效 | `--redirect-warnings` 只出现在 `plan_driver` 内；`plan_driver` 的 ID 白名单保持 R7 原文 `^(PLAN-BASE\|PLAN-FINAL\|PLAN-FREEZE-PRE\|PLAN-FREEZE-POST\|M-[A-E]-[24])$`；**EXECUTE（E-1）不得带该参数**（本入口不实施 E-1） |
| **D-2** 目录只接收一个常规文件 | `$EVID/route-b/<id>.driver-evidence/` 内**只允许** `node.warnings` 这一个常规文件；出现别的条目即拒（`DRIVER_EVIDENCE_DIR_CONTENTS`） |
| **D-2** 原字节归档 | 分流文件即原始字节，落在该目录内，随 EVID 归档 |
| **D-2** 缺失/追加/写入失败即停 | 文件缺失 → `DIAGNOSTICS_FILE_MISSING`；目录多出条目 → 拒；步骤非零 → 拒 |
| **D-3** 逐字比对 | 诊断文件必须**恰为两行**：`"(node:<正十进制PID>) ExperimentalWarning: SQLite is an experimental feature and might change at any time\n"` 与 `"(Use \`node --trace-warnings ...\` to show where the warning was created)\n"`；行数、文本、PID、末尾 LF 任一不符即拒 |
| **D-3** stderr 不足以判别 | 分流后**应用 stderr 不做过滤**，仍按原步骤判断；额外警告只在**文件内容**检查里才被判拒 |

---

## 3. E-1 的单独授权前置（D-4）

E-1 **不在本入口内**，也不在本表的实施范围内。D-4 要求把它写进**E-1 自己的授权**：

1. E-1 的**实际写集**：证据根（须在 PREP 内）、驱动在 EXECUTE 分支创建的目录、交付根、快照根等——按冻结驱动 `:1676` 之后的实际创建清单逐项列出；
2. **执行后**按**原相对结构**逐文件核摘要，归档到独占 `EVID/E-1.driver-evidence`；
3. E-1 只跑一次、**无重试**；失败即 NOT PASS；
4. **不得**对 E-1 加 `--redirect-warnings`（D-2）。

**本表不构成该授权，也不代签。**

---

## 4. D-5：须在 R7 `plan_driver` 的真实清洁环境下复测

`warnprobe.py` 用的是合成环境（`PATH=/usr/bin` 等），**不是** R7 `plan_driver` 的清洁环境（`ACTION_PATH`/`PLAN_PATH`/`SAFE_HOME`/`SAFE_TMP`/`PREP`/`DRV_PORT`/`PLAN_DEADLINE`/…）。因此：

- 本包的离线自测只验证**机制**（参数位置、文件内容比对、U1 判定），**不构成 D-5 的复测**；
- **D-5 未覆盖**：分流参数必须在真实清洁环境下、由真实驱动、跑一次真实 PLAN 才算复测通过。那一次属于 MAIN 签发的 A-3 窗口，**不在本轮**。

---

## 5. 本包（`a3entry.py`）逐条命令与 MAIN 后续签发结构

### 5.1 允许的 ID（除此一律拒绝）

`PLAN-BASE` → `B-A`…`B-E`（5 备份）→ `M-A-1`…`M-E-4`（20 槽，按字母序）→ `PLAN-FINAL`。
`PLAN-FREEZE-PRE/POST`（A-4）、`E-1`（A-5）、`F-*`、`X-*` 一律拒绝。

### 5.2 逐步命令（MAIN 每次单次调用；**禁止批循环串联实际命令**）

```sh
# 每个 ID 一次一次调用；顺序即下表顺序；前一步的 exit 必须为 0
python3 /tmp/nl-v2-1545/route3/a3entry.py --id PLAN-BASE  --a1-auth … --a1-auth-sha … \
    --real-roots … --real-roots-sha … --a3-auth … --a3-auth-sha …
python3 /tmp/nl-v2-1545/route3/a3entry.py --id B-A        …      # 之后 B-B B-C B-D B-E
python3 /tmp/nl-v2-1545/route3/a3entry.py --id M-A-1      …      # 之后 M-A-2 M-A-3 M-A-4 … M-E-4
python3 /tmp/nl-v2-1545/route3/a3entry.py --id PLAN-FINAL …      # 最后一步
```

每个 ID 的实际命令**逐字取自 R7**（`a3entry.py` 内 `R7_COMMANDS` / `ROUTE_B_COMMANDS`，无字符串清洗），PLAN 类 ID 通过本表替换后的 `plan_driver` 执行。三联写入 `EVID/steps/<ID>.{stdout,stderr,exit}`，**原样保留、不覆盖**。

### 5.3 MAIN 后续要签的结构（每次一个 ID）

```json
{
  "stage": "A-3",
  "owner": "Codex MAIN",
  "signed_at": "…",
  "scope": "一次只执行一个 ID：<ID>",
  "id": "<ID>",
  "a1_auth_sha256": "<sha of V2_NL011_A1_AUTH_R3.json>",
  "a2_real_roots_sha256": "<sha of V2_NL011_A2_REAL_ROOTS.json>",
  "evid": "<EVID>", "iso": "<ISO>", "prep": "<PREP>",
  "excluded": ["PLAN-FREEZE-PRE", "PLAN-FREEZE-POST", "E-1", "F-*", "X-*", "A-4", "A-5", "H5"],
  "stop": "任一步失败即停，回收自有进程，交 MAIN；成功同样停止并保留原 shell"
}
```

入口据此拒绝：授权里的 `id` 与所执行的 ID 不符、绑定的 A-1/实根摘要不符、根不符、工具锁漂移、源路径漂移、三联已存在、前置缺失或非零（**M-\*-2 的 exit 2 是预期结果，不挡还原槽**）、顺序不对、目标是软链或硬链（**硬链规则只对常规文件，目录的 nlink 本就是 2**）、父 shell 不是本窗口的 shell。

### 5.4 M-E 的特别规则

`M-E-1` 只允许把 `<PREP>/repo/node_modules` 换成指向**只读共享树**（`<CHECKOUT>/node_modules`）的符号链接（运行前必须是实体目录，运行后必须**恰为**指向共享树的链接）；`M-E-3` **运行前必须恰为链接**，且该链接**必须指向共享树**（逐字 realpath 比对），运行后必须还原成**实体目录**。

隔离 PREP 依赖目录的身份和链接清单由**两个槽自己的输出**核对：**B-E 的 stdout 与 M-E-3 的 stdout 必须逐字互为反序**——B-E 打印「链接清单 digest」在前、「`dev:inode:directory`」在后，M-E-3 打印同样的两行、顺序相反。入口比对这两组行（逐字、逐行）并核对 stat 行确为 `dev:inode:directory`。

### 5.5 备份槽与变异/还原槽的特别规则

`B-A` 要求 `$ORIGINALS` 为空或不存在；**从 B-B 起，前序已备份的文件必须在场**，且其摘要须与各自来源的当前摘要相同（`B-B` 需要 `driver.ts`，`B-C` 再加 `fake-runner.mjs`，`B-D` 再加 `pnpm-lock.yaml`，`B-E` 再加 `react-README.md`）。备份的**文件名**由 R7 的命令写定（`driver.ts` 等），而**来源**保留自己的真名（真实 PREP 里是 `nl011-v2-materialize-host-driver.ts`）——变异/还原槽的对照**按槽 ID** 绑定，不按 basename 猜。

| 槽 | 判据 |
|---|---|
| `M-A…D-1` | 备份必须在场，且**变异后的摘要必须不同于备份的摘要**（字节真的变了） |
| `M-A…D-3` | 备份**必须存在**，且**还原后的摘要必须与备份相同**（字节真的回来了）；另记 `install -D` 造成的 0755 与初值的权限差异——**F-2 只对账摘要与大小，故不受影响** |

### 5.6 前驱的退出码必须与**那个 ID** 匹配

`verify_order` 不只看前驱存在：前驱的 exit 必须等于**该 ID 自己的预期**——`M-*-2` 的预期是 **2**（它是预期的失败），其余是 **0**。所以 `M-*-2` 之后的还原槽**不会**被 exit 2 挡住，而前驱若是 `M-*-2` 却记了 0（或其余槽记了非 0）一律拒绝。

### 5.7 守卫的范围

入口用 `Popen(..., start_new_session=True)` 启动那**一条**命令；**只有超时**才 `killpg(p.pid)`，而 `p.pid` 是子进程自己的进程组（`start_new_session` 使其成为新会话首进程）。入口**绝不**对自己或对父 shell 的进程组发信号。

---

## 6. 未覆盖处（本包不覆盖）

| 项 | 状态 |
|---|---|
| **D-5** 真实清洁环境下的分流复测 | 未覆盖（须真实 PLAN，属 MAIN 签发的窗口） |
| 真实 U1 / 真实驱动的 stdout | 未覆盖：本包只用**模拟** stdout/stderr 验证 U1 判定；模拟不是证据 |
| A-3 的**实际**执行 | 未做：本轮不启动真实 PLAN、不做实际变异 |
| `V2_NL011_A2_REAL_ROOTS.json` | **已存在**（R3 的 A-2 窗口已到 N-GATE；MAIN 于 2026-12-15 17:39 写出）：11 条 pins、249 条证据摘要，scope 明写"非 A-4 冻结签字，未授权 A-3 或后续运行"。入口按其结构核对（owner/observed_at/scope/evid/iso/candidate/terminal/pins/evidence），并逐条复核 pins 与 evidence 的摘要 |
| A-3 授权 | 未签发（本表与入口都不签） |
| E-1 的一切 | 不在本表范围（D-4） |
| 路由 B 的整链（27 个 ID） | 本包一次只做一个 ID；整链由 MAIN 逐次调用 |
| 离线自测覆盖的 | 27 步完整顺序（真实入口代码 + 临时世界；字节槽跑 R7 原命令，PLAN 类用冻结驱动格式的替身）、U1 与预期失败（含**多条 closure static 失败**与错数/无关项/CRLF 反例）、诊断分流、14 类拒绝、变异与还原的摘要对照、还原权限（0755 vs 初值，摘要不变，**F-2 只对账摘要与大小，故不受影响**）、M-E 的链接指向与 B-E/M-E-3 输出反序、临时共享树样例 |
| 离线自测**不**覆盖的 | 真实驱动、真实 PLAN、真实 U1、真实 D-5 复测、真实 EVID/ISO 上的一切 |

---

**本表未签发。** 任何使用都需要 MAIN 的具名授权；本表不构成 A-3/A-4/A-5/H5 的任何阶段 PASS。


## MAIN 补充判据（独审候选）

B-E 和 M-E-3 只检查 PREP 中移走再移回的实体目录，不能证明 CHECKOUT 下共享树无写入。入口内关于 shared tree 的注释不作为证据。MAIN 在 M-E-1 之前和 M-E-3 之后分别用同一份 shared.py 只读遍历 CHECKOUT/node_modules，比较条目数和 SHA-256。摘要含相对路径、设备与 inode、模式、大小、修改时间、文件内容摘要及链接原目标，不跟随链接。变化或采集失败即停。快照相等只证明两个时点无可见净变化，无法排除期间写入再还原。命令写集仅限隔离根与对应证据位置，禁止向共享树写入。

MAIN 另用 rows.py 从驱动提取 19 项名称、顺序和阶段，比较基准、各次拒绝及恢复。outer2.py 只在临时样例中以替身替代 PLAN 类动作的 Node 可执行文件，保留原 shell 控制流，M-E-2 模拟同时出现两条闭包拒绝。以上均不构成真实 PLAN 通过。
