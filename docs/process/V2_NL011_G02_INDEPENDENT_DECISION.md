# NL-011 · G-02 独立裁定（补裁：R7 + MAIN 单树补充 + R2 + 分段执行对照表）

- 任务：Orca Task `task_5b8fd9335bfe`（Dispatch `ctx_77ba726f6e1e`）· 独立裁定席
- **参与声明**：本席**未参与 R2 实施**。R2 实施席为 `task_4e5192fdfde9` / `ctx_6063082a5f86`；本席只做过 R1、R2 两轮**独审**（`task_f25c03fcecb8`、`task_75ad056af2ac`），与实施席无重叠，**无冲突**。
- 复用：R2 独审报告 `docs/process/V2_NL011_ACTIVATION_INDEPENDENT_REVIEW_R2.md`（Dispatch `ctx_c9cf81e0cb76`，SHA `b07b1d83facc0c545ae024c5a4027aec18275a7e91e098db642939337c23e4fa`，已被 MAIN 提交于 `ff32cee`，字节未变）。**已通过的测试不重复跑**，本裁定只做静态核对与字节复算。
- 日期：2026-12-15（Asia/Shanghai）；工作树 `/mnt/c/workSpace/videoWorkLine/Narralens`；HEAD `ff32cee`
- 限制：离线、只读、**无运行**（未开窗口、未跑 PLAN/Route B/H5、未启动 Host/GPU/下载）、**无授权签发**、**无 Git 写入**；唯一新增文件是本件。

---

## 0. 判定

> **G-02 独审：PASS（技术裁决）**
>
> 范围：**冻结组合**（R7 正文逐字节 + MAIN 单树补充逐字节 + R2 激活包 13 件 + 分段执行对照表）作为**执行合同**的可执行性裁定。
>
> **不是** MAIN 的运行授权，**不**替代 RES-01、**不**替代 A-1 具名授权、**不**签 readiness、**不**签任何阶段 PASS。R7 §14 明写"即使未来 R7 独审 PASS，也不自动授权 PLAN/freeze/EXECUTE/H5"——本裁定同一效力。

附 6 条条件（K-1…K-6），其中 **K-1 须在 A-1 窗口前由 MAIN 处置**（一条摘要覆盖缺口），**K-6 须在 A-2 前处置**（由补核的 C-1 单树环境参数引入），K-2…K-5 属以后窗口的记录义务。

**补核声明（MAIN 追加的 C-1 单树环境参数）**：本裁定在 MAIN 提出后**补核**了 `docs/process/V2_NL011_C1_VENDOR.md`（SHA `ee0f859a…`），核对结果为 —— 该修订**正确**、失败形态 **fail-closed**（未修订会 `PRECONDITION_MISSING` + exit 2，不会用错 vendor），作用域**只影响 A-2**（C-1 属 A-2 的 C 链，A-1 明确"不 build"），**不实质阻塞 A-1**；它给组合带来的唯一缺口是 K-6（对照表未指向该说明）与 K-1 的扩大（两份修订文档都不在窗口要复算的摘要集内）。**G-02 裁决不变。**

---

## 1. G-02 的范围（依 R7 冻结正文，逐字）

| 位置 | 原文要点 | 对本裁定的含义 |
|---|---|---|
| `…/NL011_H5_PREPARATION_READINESS_R7.md:14` | "A-1 的唯一入口前置是：**R7 冻结字节已由未参与者独审 PASS**；MAIN 已签发只覆盖 A-1 观察的授权；G-03/RES-01 …已由 MAIN 具名签发；Orca 已创建未使用的唯一 EVID 根…""**G-02 和 G-03/RES-01 是 A-1 的前置，不属于 A-1 的产出**" | G-02 = **未参与者对冻结字节的 PASS**，与 RES-01/授权/窗口元数据是**并列且互不替代**的前置；独审 PASS **不**产生这些前置 |
| 同文件 `:591` | "A-1 \| … \| 前置为 **G-02（R7 独审 PASS）**、G-03/RES-01（MAIN 资源预算与停止条件回执）、MAIN 对 A-1 的具名观察授权、Orca 的新 EVID/window declaration" | 同上；A-1 的四个前置**分属不同主体**，G-02 只占其一 |
| 同文件 `:615` | "G-02 独立复核 \| R5、R6 独审均 NOT PASS；R7 仍是未冻结草案 \| 未满足" | G-02 的状态位是"未满足"；本次裁定是把它推进到"满足"的唯一动作，**其余状态位不动** |

据此，本裁定的对象是**"冻结组合能否作为执行合同被正确执行"**，而**不是**"是否具备开窗条件"。后者属 RES-01/A-1/窗口元数据，未在本裁定内。

---

## 2. 前置字节核对（漂移即拒绝）

| 对象 | 期望 SHA-256 | 实测 | 判定 |
|---|---|---|---|
| `docs/process/V2_NL011_MAIN_FREEZE_R2.json` | `c72af5bc38b0a62388905d59502fcaf9998dc236baeed302a6843e9cca075187`（外部给定） | **一致** | ✓ |
| ├ `files` 13 件（`docs/process/V2_NL011_RUNTIME_ACTIVATION_R2/`） | 逐件 | **13/13 一致** | ✓ |
| └ `dependencies` 5 件（R7 正文、MAIN 单树补充、R1 冻结清单、**R1 独审件**、R7 工具锁模板） | 逐件 | **5/5 一致** | ✓ |
| `docs/process/V2_NL011_R2_GATE_MAPPING.md` | `6e0dcb5db71c73701c91dd452027d484c6287a054b1d7ee32277b89dd93b0813`（外部给定） | **一致**；已由 MAIN 提交于 `ff32cee` | ✓ |
| `docs/process/V2_NL011_ACTIVATION_INDEPENDENT_REVIEW_R2.md`（本席 R2 独审） | `b07b1d83…` | **一致**（MAIN 提交未改字节） | ✓ |
| `docs/process/V2_NL011_C1_VENDOR.md`（MAIN 的 C-1 单树环境参数说明；补核输入） | `ee0f859a24152b83db0b21a636b19e8b3e7bfe89f94037ca238e752d49fe36a9`（外部给定） | **一致** | ✓ |

R2 冻结清单的 `source = f23af6546df4047f7e3297c3204e59b0e134f011` 存在；`package` 目录存在；`scope` 自述"待未参与者复核。未授权 A-1 至 A-5，不是运行冻结"——与本裁定不冲突。

**无漂移 ⇒ 受理，不拒绝。**

---

## 3. 组合的技术核对（静态复算，不重复已通过的测试）

复用 R2 独审（`ctx_c9cf81e0cb76`）已确认的实测结果：包内 13 件字节一致；R2 合同对 R1 合同**只差 MAIN 指定的两行摘要**、81 行逐字节相同、cand/prep/50 边/source_only 逐字节相同；R2 的 83 行对真实树 **83/83** 命中；入口对真实树 83 行/50 边 exit 0；**用 MAIN 真清单**跑包预校验 13/13 MATCH/exit 0；R7 `run_step` 逐字抽取一致；三组用例 14/14、15/15、9/9 全绿；消费者对旧回执 `EVID_STEPS_NOT_EMPTY` exit 2。**本节不重跑，仅做组合层的新增静态核对。**

### 3.1 对照表对 C1…C4 的处置效果（逐条）

| R2 独审条件 | 对照表的处置 | 位置 | 效果裁定 |
|---|---|---|---|
| **C1** 保留 R1 历史失配，不要求改 R1 | "保留 R1 历史失配。" | 对照表:11 | **已处置**：不改 R1 任何字节；R1 冻结的 3 组用例仍以已知方式失败，复现须在副本上重指路径 —— 与 R2 独审一致 |
| **C2** 包校验器只覆盖 `files`，不覆盖 `dependencies` | "每段开始从包外复算冻结清单本身、**全部 files 与 dependencies**，拒绝漏项或漂移。" | 对照表:11 | **已处置**（补足在**包外**的人工/脚本复算层）：R2 独审实测 5/5 一致，但窗口内仍须再核一次；SRC-00-pre 的 MATCH ≠ 依赖已核 —— 该区分在对照表里被显式保留 |
| **C3** 机械停止传播只在离线消费者；消费者要求空目录，与"A-2 复用同一 EVID"冲突 | "MAIN 是分段调用者及**停止责任人**"；"**禁止调用要求空目录的离线消费者**"；给出外层控制流（`rc=$?` → `(( rc == 0 )) \|\| exit "$rc"` → 三联存在且非符号链接 → `exit` 文件内容 == 0）；"外层 Bash 子进程非零时调度器停止，不再生成下一命令"；"不开 errexit" | 对照表:11、13、15-24 | **已处置**：停止责任落到 MAIN/调度器，且以**可执行的外层控制流**给出，不再依赖"记得看退出码"；消费者被明确禁用 ⇒ 与 A-2 复用同一 EVID 的冲突消失 |
| **C4** R7 冻结正文里旧 28 行路径的登记与权威残留 | 逐条对照表：§4.5 F2-01/F2-02 与 §4.6 旧模板 → 以冻结 R2 合同/模板核对 83/56/66 与 50 边，旧 28 项只供历史追溯；N-00a…N-00c → SRC-00-pre 再 SRC-00；N-00d → 依次取 SRC-00/01/02 的锁与摘要；第 525 行 N-10 → SRC-01 再 SRC-02 后按合同跑 N-GATE；**第 528 行 N-13 的 N-00 前置** → 由成功的 SRC-00-pre、SRC-00 承接；第 421 行与 X-5 只核对实际新 ID、每个一次，旧 ID 不再生成或要求回执 | 对照表:30-40 | **已处置**（逐条覆盖，见 §4 的 CE-1 覆盖枚举） |

### 3.2 组合的关键技术面（结论）

- **DAG**：R7 的 20 节点 DAG + MAIN 补充 4 条 + R2 的 6 步 + 对照表的 ID 映射，四者无重复节点、无孤儿。合成顺序 `W-0 → ENV/T → SRC-00-pre → SRC-00 → W-1…W-5 → C0…C6 → SRC-01 → SRC-02 → N-GATE → PLAN-BASE` 满足 R7:236（"完成身份采集后才允许 W-1、W-2、W-3、W-5"、"不得先做 W-1/W-2 再回头采集环境"）与 MAIN 补充第 2/3/4 条；**没有把待观察项倒置为前置**（A-1 的产出 G-01/G-04/G-05-pre/G-06/G-07/G-08 仍是产出；G-05-final、T-22/N-11/N-12 仍属 A-2 链）。
- **写集**：N 分支写入只 = `$EVID/steps/<ID>.{stdout,stderr,exit}`；四个可执行件无写调用；不写仓库、不写生产根；W-1/W-2/X-4a/X-4b 按 MAIN 补充第 3 条重定向到 EVID 内各自新建空目录（适配段 `sys.exit(73)` 拒绝非空目录；被适配脚本的摘要 `5f7f7801…` 与补充里的断言逐字相同 —— R2 独审已核，本裁定沿用）。
- **捕获**：R7 的 `capture_env`/`capture_tool` 逐字节未动，unset（exit 1）与工具失败严格区分；对照表未触碰捕获层。
- **工具**：T-03→NODE_BIN、T-07→SHA256SUM_BIN、T-01/T-02→ENV_BIN/BASH_BIN 的出处链在合同与 R7:238 一致；**新版工具锁 `NL011_VENDOR_ROOT`**（`<repo>/vendor/openfilm`，pin `e70d9d93…`）经实测：submodule 状态前缀为空格（已登记且与索引一致）、索引 gitlink 与 vendor HEAD 同为 `e70d9d93…`。
- **实际生产消费者**：R2 的三联 → N-GATE 逐项消费；MAIN 冻结清单 → SRC-00-pre 消费；对照表 → 分段调用者消费（旧→新 ID 映射）。**对照表自身**的消费链见 K-1。
- **R9 漏项**：`src/host/media-admission.ts`（`499e75d1…`）与 `src/host/projects/revision-store.ts`（`7963daef…`）**都是** R2 合同的行，且**都在 checkout/cand/prep 三根**；R7 §5.2 依赖的容量默认语义两端都在闭包里。
- **Route B / 恢复**：R2 与对照表均不触碰；R7 的 B-A…B-E 备份、M-A-1…M-E-4 五组变异/拒绝 PLAN/原字节复原/复原 PLAN、PLAN-FINAL 原样保留；N-GATE 成功**仍需 MAIN 另签 A-3**（对照表:26 与 R7:591 一致）。
- **tool.version / H5**：组合未触碰也未试图闭合；`tool.version=OPEN` 阻断普通 PASS 的规则原样有效；属以后窗口产出。

### 3.3 补核：单树 C-1 唯一环境参数（`V2_NL011_C1_VENDOR.md`）

MAIN 报：A-2 的 **C-1** 在 `env -i` 后丢失 **ENV-08**（`NL011_VENDOR_PARENT`），`nl011-v2-candidate-build.mjs` 会回落到**已退役**的 vendor 父目录。本节静态核对该修订的**正确性**与**作用域**（未执行任何构建）。

| 核对项 | 证据 | 裁定 |
|---|---|---|
| 回落机制确实存在 | `docs/execution/nl-011-queue-recovery/nl011-v2-candidate-build.mjs:41` `const VENDOR_PARENT = process.env.NL011_VENDOR_PARENT ?? "/mnt/c/workspace/videoworkline/Narralens-openfilm-m1b";`；`:42` `VENDOR = join(VENDOR_PARENT, "vendor/openfilm")`；`:135-139` 把 `NARRALENS_OPENFILM_VENDOR: VENDOR_PARENT` 传给子进程 | MAIN 的描述**成立** |
| R7 的 C-1 命令确实不带该变量 | R7:500 `run_step C-1 "$CHECKOUT" "$ENV_BIN" -i PATH="$ACTION_PATH" HOME=… TZ=UTC "$NODE_BIN" "$Q/nl011-v2-candidate-build.mjs" --root "$CAND" --port "$CAND_PORT"` —— 白名单里**没有** `NL011_VENDOR_PARENT`（ENV-08 的变量） | 成立 |
| 未修订会怎样：静默用错 vendor，还是硬停 | `:86-91` 的前置检查 `[VENDOR, node_modules, fake-runner]` 缺失即打印 `PRECONDITION_MISSING` 并 `exitCode = 2`；退役目录三种拼写实测**全部不存在**（`/mnt/c/workspace/videoworkline/…`、`/mnt/c/workSpace/videoworkline/…`、`/mnt/c/workSpace/videoWorkLine/Narralens-openfilm-m1b`） | **fail-closed**：会**硬停**，不会用错 vendor 建出错误字节的候选 |
| 修订语义正确 | MAIN 的修订命令显式传 `NL011_VENDOR_PARENT="$CHECKOUT"` ⇒ `VENDOR = <仓库根>/vendor/openfilm`；该目录**存在**，且 submodule 已登记、与索引一致、HEAD 与 gitlink 同为 `e70d9d93c7bebe3d634ff2caa6f7a738cdde59d3` | 修订**正确** |
| 传给子 Host 的语义一致 | `src/host/server.ts:165` `resolve(process.env.NARRALENS_OPENFILM_VENDOR ?? projectRoot, "vendor/openfilm")` ⇒ 该变量是 **vendor 的父目录**，与 `VENDOR_PARENT=CHECKOUT` 同义（且与 server 的默认 `projectRoot` 一致） | 一致，无歧义 |
| 是否需要改冻结源码 | `nl011-v2-candidate-build.mjs` 是 R2 合同的**行**（`577f14dc…`，checkout+prep），字节不得改；回落分支保留无害，因为环境**总是**显式传入 | 不需要改，MAIN 的"禁止修改冻结源码"成立 |
| 同类回落的另一个 C 链件是否已覆盖 | 另一个含退役路径的行是 `nl011-v2-materialize-host-prepare.ts:52`（C-3）；R7:505 的 C-3 命令**已显式**传 `NL011_VENDOR_ROOT="$VENDOR_ROOT"`，MAIN 单树补充第 4 条与 R2 合同 `$NL011_VENDOR_ROOT=<repo>/vendor/openfilm` 给出取值 | 已覆盖，无需新修订 |
| **作用域：是否实质阻塞 A-1** | C-1 属 **A-2** 的 C 链（R7:591「A-2 = C0/C1/C2/C3/C4/C5/C6 与 N」；C-1 还会启动子 Host 进程）。A-1 只做窗口/环境/生产根/工具/端口的只读观察与 SRC-00-pre/SRC-00，**不 build**（R7:591「不 build」）。ENV-08 只是 A-1 的**观察**，修订不依赖 ENV-08 被设置 | **只影响 A-2，不实质阻塞 A-1** |
| 组合级副作用 | 对照表 `V2_NL011_R2_GATE_MAPPING.md` **通篇未提 C-1**（实测 `grep -c "C-1"` = 0），而其 :13 写"R7 其他步骤仍执行原有专门判据" ⇒ 逐字读者会把**未修订的** C-1 命令当成"原有判据"继续跑 | **CE-11 成立** ⇒ 条件 **K-6** |
| 摘要覆盖 | `V2_NL011_C1_VENDOR.md` 与对照表一样**不在** `V2_NL011_MAIN_FREEZE_R2.json` 的 `files`/`dependencies` 内 | **CE-6 的第二个实例** ⇒ 条件 **K-1** 相应扩大 |

**补核结论**：C-1 的环境参数修订**正确**、**fail-closed 兜底可靠**、**只影响 A-2**，对 A-1 无实质阻塞；它带来的唯一组合级问题是"两份修订文档都不在窗口要复算的摘要集内、且对照表未指向 C-1 说明"（K-1 + K-6）。

---

## 4. 具体反例（对 PASS 的逐条压力测试）

下表是本裁定**实际构造并静态求证**的反例：每条都是"若成立则组合不可执行 / 不自洽"的假设。

| # | 反例假设 | 求证方法与证据 | 裁定 |
|---|---|---|---|
| **CE-1** | 对照表漏掉了 R7 正文里某个仍在生效的旧 28 行引用 | 穷举 R7 全文对旧路径的全部引用：`40`（状态表行）、`131`（§4.6 正文）、`421`（DAG 闭合表 ID 集）、`521`/`522`/`523`/`524`（N-00a/b/c/d 行）、`525`（N-10 行及其"28 行"断言）、`528`（N-13 的"N-00/N-11 完成"前置）、`638`/`640`（历史静态自检记录）、`649`（§10 待补清单里的 28 项条目）。**6 条生效引用（131/421/521-525/528）全部被对照表逐条覆盖**（对照表:30-40）；其余为状态/历史/待补文字，被对照表:30 的总规则"旧 ID 不再生成或要求回执"覆盖 | **不成立**（残留一条提示：§10:649 仍把"N-00/N-10"列为待补事项，建议在对照表或下一版冻结里点名为已替代） |
| **CE-2** | 对照表用 R2 合同替换 §4.5 F2-01/F2-02 的权威 ⇒ 某些来源被悄悄丢掉 | 复算 R7 §4.1(14) + §4.3(11) + §4.4 的两条文件行（fake-runner.mjs、pnpm-lock.yaml）共 **27 个来源路径**，逐一对照 R2 合同：**27/27 都是合同行**；且每一行的合同摘要 **等于当前树字节**（含 6 条历史漂移行：driver `b12789db…`、prepare `fd10c6a9…`、freeze `372d103a…`、materialize-service `4b31ed0a…`、materialization-store `31c8c11c…`、proxy-renderer `3b4f0268…`）。三方根归属：§4.3 的 11 个生产源与 §4.4 的 2 个文件**都在 checkout/cand/prep 三根** ⇒ 原 F2-01/F2-02 的"三方摘要相符"要求对所有实际被复制到三根的文件**仍然成立**；其余 5 个 §4.1 脚本（closure-mutations、original-roots-guard、prep-coherence、readback、make-scope-snapshot*、SHA256SUMS）按复制范围只属 checkout/prep，合同逐条登记了根归属 | **不成立**（无来源丢失） |
| **CE-3** | 旧回执或重跑既有 ID 可能让链条带着旧的 0 继续 | 对照表:13 要求"执行前拒绝三个目标路径中任何已存在项或符号链接"；R7 `run_step` 自身对已存在 ID 返回 **73**（不写）；对照表:11 "禁止复制旧回执或重跑已有 ID"；外层控制流要求三联存在、非符号链接、且 `exit` 文件内容 **== 0** ⇒ 旧 ID 的残留 0 会先被 run_step 变成 73，再被外层变成非零停止 | **不成立** |
| **CE-4** | 合成顺序把某项待观察物倒置成前置 | 合成顺序见 §3.2；ENV/T 在 W-1…W-5 之前 ✓（R7:236）；SRC-00-pre/SRC-00 在 ENV/T 之后、A-2 之前 ✓（R2 合同 §ordering.a1_note 与 MAIN 补充第 2 条一致）；SRC-01/02 在 CAND/PREP 就绪后 ✓；G-05-final 不作 A-1 前置 ✓ | **不成立** |
| **CE-5** | 对照表把 C4 的处理做成"放宽判据"（用新表替换旧表 = 少核） | 对照表:34 保留"其他 F2 项照旧"，F2-03…F2-08 的判据未被替换；旧 28 项"只供历史追溯"，而旧路径在当前树上**必然 STOP**（模板 28 行里 6 行已变 ⇒ N-00c 的逐项相等断言必失败），故替换是必需而非宽松 | **不成立** |
| **CE-6** | **决定"旧 ID → 新 ID"映射的那份文件不在窗口要复算的摘要集合里** | `V2_NL011_MAIN_FREEZE_R2.json` 的 `files`(13) 与 `dependencies`(5) **均不含** `V2_NL011_R2_GATE_MAPPING.md`，也不含本席的 R2 独审件；对照表的摘要 `6e0dcb5d…` 只由本任务的外部通道与 git（`ff32cee`）固定，**不在清单内**。而对照表:11 要求窗口"每段开始从包外复算冻结清单本身、全部 files 与 dependencies" ⇒ 冻结后若对照表被改写，窗口的字节复算**发现不了**，而它恰恰决定哪些 ID 被执行 | **成立** ⇒ 条件 **K-1**（唯一必须处置的一条） |
| **CE-7** | 组合里有一项来源在当前树不可读 | R7 §4.2 的 7 份历史执行证据在当前树**不存在**（在迁移备份里）；其中 `h4-driver-plan-exit-capture.log` 的摘要与 R7 §4.2 表**不同**，R8 已更正并由 MAIN 登记（依赖说明:77）。F2-03（历史回执只读来源）因此仍为 OPEN | **成立，但属 A-4 的 F-2 阶段**（不是 A-1 前置，也不影响本组合的可执行性）⇒ 条件 **K-2** |
| **CE-8** | R7 冻结正文内部有"步骤目录必须为空"的自相矛盾文字，会让分段执行无法进行 | R7:405 写"`run_step` 要求 `EVID/steps` 预先存在且为空"，而同句紧接着写"它拒绝复用既有 ID"；**实际代码**（R7 的 run_step）检查的是**该 ID 的三联**而非目录为空。对照表:13 的"执行前拒绝**三个目标路径**中任何已存在项或符号链接"采用 ID 级读法 ⇒ 文字歧义已被对照表的执行规则消解（A-2 复用同一 EVID 也只有在 ID 级读法下才可能） | **部分成立（文字歧义）** ⇒ 条件 **K-3**（建议对照表显式写明 ID 级语义） |
| **CE-9** | R2 合同的命令在真实窗口缺少必要环境 | R2 合同 §variables 只列 N 分支变量；`PLAN-BASE` 的命令预设 R7 清洁 shell 里的 `plan_driver` helper 及其环境（ACTION_PATH/PLAN_PATH/SAFE_HOME/SAFE_TMP/DRIVER/PREP…）。对照表:13 "R7 其他步骤仍执行原有专门判据" ⇒ PLAN-BASE 仍在 R7 的清洁 shell 中执行 | **成立（接口说明缺口），属 A-3** ⇒ 条件 **K-5** |
| **CE-10** | 独审席与实施席冲突，结论不独立 | 本席任务为 `task_f25c03fcecb8`（R1 独审）、`task_75ad056af2ac`（R2 独审）、`task_5b8fd9335bfe`（本裁定）；R2 实施席为 `task_4e5192fdfde9` / `ctx_6063082a5f86`。**无重叠** | **不成立**（无冲突） |
| **CE-11** | 补核的 C-1 修订与对照表的"R7 其他步骤仍执行原有专门判据"冲突，执行者会跑未修订的 C-1 | 对照表全文 `grep -c "C-1"` = **0**；其 :13 的通则会把 C-1 归入"其他步骤"⇒ 未修订命令（不带 `NL011_VENDOR_PARENT`）被当作应执行的"原有判据" | **成立** ⇒ 条件 **K-6**（对照表须显式指向 `V2_NL011_C1_VENDOR.md` 并把 C-1 列入已修订命令） |
| **CE-12** | 补核的 C-1 问题实质阻塞 A-1 | C-1 属 A-2 的 C 链（R7:591）；A-1 明确"不 build"，且不启动子 Host；ENV-08 只是 A-1 的观察项，修订不依赖它 ⇒ **不阻塞 A-1**。未修订时的失败形态是 `PRECONDITION_MISSING` + exit 2（fail-closed），不产生错误字节 | **不成立**（只影响 A-2） |

---

## 5. 条件（K-1…K-5）

- **K-1（须在 A-1 窗口前处置；唯一硬条件）**：把 `docs/process/V2_NL011_R2_GATE_MAPPING.md`（SHA `6e0dcb5d…`）、**`docs/process/V2_NL011_C1_VENDOR.md`（SHA `ee0f859a…`）** 与本席的 R2 独审件（SHA `b07b1d83…`）**纳入 MAIN 的冻结清单 `dependencies`**（出 R3 冻结或清单增补），使窗口"从包外复算全部 files 与 dependencies"这一步真正覆盖**决定 ID 映射与决定 C-1 命令形态的那两份文件**。否则 CE-6 成立：这两份文件被改写不会被字节复算发现，而它们恰恰决定哪些 ID 被执行、C-1 用哪条命令。
- **K-2（记录义务，A-4 前）**：F2-03 仍 OPEN —— §4.2 的 7 份历史回执不在当前树（在迁移备份里），且 `h4-driver-plan-exit-capture.log` 的 R7 表值与 R8 更正值不同（已由 MAIN 登记）。A-4 的 F-2 对账须按 R8 更正值并注明来源为备份。
- **K-3（记录义务）**：对照表显式写明"`EVID/steps` 以 **ID 级**语义（该 ID 的三联不得已存在）为准"，消解 R7:405 的目录级歧义（CE-8）。
- **K-4（记录义务）**：`src/host/projects/revision-store.ts` 的 `provenance_class = observed-documentary-only`（字节已绑、来源未独立复核）；且 `src/host/media-admission.ts` 那一行的 role 只写"媒体资源种类常量"，未写出 R7 §5.2/§5.4 实际依赖的 `MEDIA_ADMISSION_DEFAULT_CAPACITY=1`。建议在 G-05-pre 的证据边界里写明。
- **K-5（记录义务，A-3 前）**：R2 合同的 `variables` 未列 `plan_driver` 及其清洁 shell 环境（ACTION_PATH/PLAN_PATH/SAFE_HOME/SAFE_TMP/DRIVER/PREP…）；A-3 前需明确 PLAN-BASE 的执行环境来源。
- **K-6（A-2 前处置；由 C-1 补核引入）**：对照表须**显式**指向 `docs/process/V2_NL011_C1_VENDOR.md`，并把 **C-1** 从"R7 其他步骤仍执行原有专门判据"里**移出**、列为**已修订命令**（R7:500 的原命令因丢失 ENV-08 而回落到已退役目录；修订后显式传 `NL011_VENDOR_PARENT="$CHECKOUT"`）。同时，A-2 的 C-1 前置须按该说明先核实"CHECKOUT 是唯一主树、`vendor/openfilm` 的实检 HEAD 与该树 gitlink 相符（实测 `e70d9d93…`）、`VENDOR_ROOT` 等于该目录的规范路径"，构建回执的 `vendor_root` 必须与核定的 `VENDOR_ROOT` 相同，否则停止。**此项只影响 A-2，不改变 G-02 的技术裁决。**

---

## 6. 未运行 / NOT_RUN（本裁定）

| 项 | 状态 |
|---|---|
| 已通过的 R2 三组用例（14/14、15/15、9/9）、包预校验 13/13、入口 83/83、R7 run_step 抽取、消费者拒绝旧回执 | **复用 R2 独审（`ctx_c9cf81e0cb76`）的实测结果，本轮未重跑** |
| 真实窗口 W-0 / ENV / T / W-1…W-5、A-1…A-5 | **NOT_RUN / 未授权** |
| PLAN / 路线 B / freeze / EXECUTE / X / A-6 / H5 | **NOT_RUN** |
| Host / 浏览器 / Chromium / GPU / 渲染 / 媒体 / 下载 / 网络探测 | **NOT_RUN** |
| 生产根存在性与只读快照（W-3）、真实旧库读回取证 | **NOT_RUN** |
| T-01…T-21 窗内身份采集（本轮用本机 `node`/`sha256sum` 作替身，**不得**声称等于 T-03/T-07） | **NOT_RUN** |
| RES-01、A-1 具名授权、窗口元数据与 window declaration | **NOT_RUN / 未代签** |
| 任何 Git 写入（提交/暂存/改历史） | **NOT_RUN**（本轮只新增本件，未提交） |
| **C-1 候选构建（`nl011-v2-candidate-build.mjs`）与 C-0…C-6 整链** | **NOT_RUN**（C-1 修订只做静态核对：回落代码行、R7:500 命令、`:86` 前置检查、退役目录不存在、`server.ts:165` 语义、submodule pin；**未执行任何构建、未启动子 Host**） |
| tool.version 闭合、H5 裁定、人工验收、readiness | **NOT_RUN / OPEN / 不签** |

---

## 7. 结论

**G-02 独审：PASS（技术裁决）。** 冻结组合 —— R7 正文（`ffeebed41…`）+ MAIN 单树补充（`2acbdae4…`）+ R2 激活包 13 件（清单 `c72af5bc…`）+ 分段执行对照表（`6e0dcb5d…`）—— **无漂移**、**接口一致**、**旧 28 行路径的生效引用全覆盖**（CE-1）、**来源零丢失**（CE-2，27/27）、**旧回执与重跑 ID 均被挡住**（CE-3）、**无待观察项被倒置为前置**（CE-4）、**替换不是放宽判据**（CE-5）；C1…C4 四条 R2 独审条件已由对照表逐条处置，其中 C3 的停止责任从"离线消费者"落到 MAIN/调度器的可执行外层控制流。

**唯一成立的组合级缺口是 CE-6/K-1**：决定 ID 映射的对照表（及决定 C-1 命令形态的 C-1 说明）不在窗口要复算的摘要集合内（K-1，须在 A-1 窗口前由 MAIN 以冻结清单增补处置）。补核引入的 CE-11/K-6（A-2 前：对照表须显式指向 C-1 说明并把 C-1 列为已修订命令）同样只属以后窗口处置。CE-12 判定 C-1 **不阻塞 A-1**（只影响 A-2，且失败形态 fail-closed）。其余 CE-7/CE-9 分属 A-4 与 A-3，CE-8 为记录义务，均不改变本裁决。

**本裁定的效力止于技术裁决**：它**先于** RES-01 与 A-1，**不替代**它们，也**不构成**任何运行授权。RES-01、A-1 具名授权、Orca 窗口元数据与 window declaration、窗内 T-01…T-21 采集、生产根与新空输出目录，仍是 A-1 各自独立的前置（B-1…B-5、B-9、B-10，见 R2 独审 §2.2），本裁定**不豁免、不代签**其中任何一项。

**本件不签 NL-011 readiness、不签 H5、不签任何阶段 PASS、不放行任何阶段、不代签运行授权、不把离线替身或对照表当作生产通过的证据。**
