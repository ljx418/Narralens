# NL-011 · 实行资格窗口的依赖与接收条件

依据 [R7 授权表与窗口约束](../execution/nl-014-consolidated-acceptance/NL011_H5_PREPARATION_READINESS_R7.md) 及 [R5 R2 冻结处置](NL011_R5_R2_MAIN_FREEZE_AND_DISPOSITION_R1.md)。本页用于准备下一步复核，不签发运行授权。

| 步骤 | 执行前核查 | 收据 |
|---|---|---|
| RES-01 | MAIN 按具名窗口核 CPU、内存、临时盘、预计时长、端口和停止线；确认 GPU 是否参与。资源观察须在窗口内复测。 | G-03 具名预算；当前无正式预算回执。 |
| A-1 | 核对当前代码与合同版本适用的 G-02 独审，确认 RES-01 与具名授权；固定 EVID 根。 | G-01、G-04、G-05-pre、G-06、G-07、G-08。 |
| A-2 | A-1 通过并另获授权。 | 独立 CAND/PREP、inputs、写集和 G-05-final；source/CAND/PREP 三方摘要对账。 |
| A-3 | A-2 完成，绑定 Route B 20 个操作槽及 5 个备份的实际变量。 | baseline PLAN、变异和复原三联、恢复后计划行集合一致。 |
| A-4 | A-3 完成，独立 freeze review 和 MAIN 对账。 | 双签范围、冻结摘要、冻后 PLAN；冻结输入不得改写。 |
| A-5 | 获准的精确 PREP、端口、期限、证据根和写集。 | 单次 E-1 EXECUTE 的实际结果；执行失败保留现场。 |
| H5 裁定 | 绑定实际 renderer 身份和执行期 verdict 消费证据；逐项对照 OPEN 与授权。 | 只依据真实运行和权威结论登记。 |

当前本机只读观察为 Windows C 盘约 163 GiB 可用、WSL 根盘约 13 GiB 可用、MemAvailable 约 5.7 GiB。该时点数据不构成 RES-01，也不形成固定内存门槛。候选、证据和预计增长量须先在下一张有范围的票据中明确，不能把相同路径视为同一卷。

2026-12-14 复查：C 盘约 163 GiB、WSL 根盘（含默认 `/tmp`）约 8.7 GiB、MemAvailable 约 6.0 GiB、SwapFree 约 183 MiB。此为观察，需在具名窗口复测。候选及备份的实际目标卷须随票指明，并分别记录初始占用、预估增长量和退出后峰值；不要用 C 盘余量替代 WSL 根盘余量。

## 单树迁移后的 12 项处置 · 2026-12-15

对应 [R5 R2 的 12 个登记项](NL011_READINESS_CLOSURE_CANDIDATE_R5_R2_DELIVERY_NOTE_R1.md)和 [MAIN 激活冻结清单](V2_NL011_MAIN_FREEZE_R1.json)。保留历史登记原文。以下裁决仅限来源身份和适用范围，实际运行资格未通过。

| OPN-R5 后缀 | 当前判定及复核依据 | 下一动作 |
|---|---|---|
| R2-01 | 既有项目级关闭。复核 [MAIN 裁决](NL011_R5_R2_MAIN_FREEZE_AND_DISPOSITION_R1.md)及两种拼写下 strict、frozen、binding 六份结果，75 项无漂移 | 沿用文件身份核对，不能以路径字符串相同代替 |
| DRIFT-SRC-02 | 归属已裁定。采用 R4 工具来源修复的 materialize-service.ts，4b31ed0a，见 nl011-v2-materialize-fix-identity.ts | 激活合同和当前 HEAD 同值，保留 R7 旧值作历史对照 |
| DRIFT-SRC-03 | 归属已裁定。采用 [代理工具独审](V2_NL011_PROXY_INDEPENDENT_REVIEW_R1.md) 的 materialization-store.ts，31c8c11c，取代 R5 观察的 6a032f49 | 绑定当轮工具字段，不能把代理审查外推到原生腿 |
| 07 | 撤销旧 NS-TOOLPROV-DIR 作为现行证明。原集成 R2 目录现存 focused.exit 为 0，但来源为 bc954765 和 4484daec，均非当前版本 | 历史 64 例不得抵扣本轮，沿用当前来源及定向回归 |
| 09 | 已分流。R7 窗口和工具锁、R8/R9 有效增量、运行图和工具测试须有实际消费者。旧票、草稿、旧注册表、旧核对报告和扫描输出只作溯源 | 在 A-1 绑定窗口与工具，在 A-2 对照实际闭包和测试，未消费项不得登记验证通过 |
| 06 | 未通过。源码基线 0ed3851，激活合同 checkout 81/83 一致，两个差异均为 3e09f36 的路径变更，只属于 checkout | 按下节重建绑定 |
| 08 | 旧 R5 R2 审核仅对当时静态包有效 | 迁移后需交未参与者核对新的实际执行入口，随后 MAIN 接收 |
| 05 | A-1 未运行 | 先核 G-02 和 RES-01，按上表收集本轮 G 项 |
| 03 | A-2 未运行 | 按 F2-01 至 F2-08 核实实际三根和写集 |
| 02 | A-3 未运行 | 将 20 槽、5 个备份绑定当轮 EVID，核验授权及复原 |
| 04 | A-3/A-4 未运行 | 收集基线、冻结后两组三联及计划行集合差异 |
| 01 | A-5 未运行 | 真实代理及原生工具、产物和拒绝路径按下文验收 |

### 修复范围

原激活包和旧 15 项保持只读。新候选从模块位置定位仓库，禁止重建已归档的工作树或用软链模拟。只允许替换以下两条已核对的 checkout 来源摘要。先确认 Git 提交 3e09f36 的差异，拒绝其他意外漂移。

- tests/agent-driven/media/offline-guard.test.ts · `8bcd22fcd99c71528de544cc7cbcfb0f0b2b952540a09c624bdb110efe8065cd`
- tests/wave2/m4a/harness.ts · `d5b817cf257b299ed4be790c1c639271a70e0a0081fcd030ab631e975ce80808`

维持 83/56/66 三根集合与关系，复用 contractContentDigest 更新合同、模板、入口、门和具名激活引用。模板历史命令不得覆盖当前 steps。显式设置 NL011_VENDOR_ROOT 为主目录 vendor/openfilm，核对 e70d9d93。离线验证缺源、篡改、跨轮、错误根和替换合同全部阻止下游，正例只到替身。禁止把替身记为实际 A-2 产物。

## 集成后必须补齐的产物证据

- A-1 前以最终兼容候选重算 v2 源码 manifest 与 pin，记录历史收据的只读验证、真实旧库重开和新库回执的测试结果。轮次 driver 以多任务选择修订后的字节为准。R7 目前的静态来源表含旧值，候选重冻时按改变的输入精确更新。
- H5 代理腿须从同一物化记录读取 `tool_json` 与 `proxy_json`，同时核对当轮 Host 观测的产物摘要。原生腿须核对当轮 task 与 preview 的实际关联、预览收据所记产物摘要和真实工具列表。
- 原生样本须实际经过 Chromium 启动。沿用隔离候选的既有缓存配置，若可选测试场景，使用受控的新样本或独享的空缓存根；不清理用户共享缓存。全命中无本次 Chromium 证据则保持 OPEN，并记录未证原因。
- 真运行证据须包含实际退出码及 `summary.json` 中的 verdict、failures、两腿观察与绑定。资格候选独审和轻量用例不能代替真实窗口的执行记录。

### 真实旧库读回取证

在具名受控窗口确认实际启动配置的运行根和 `host.sqlite`，记录是否已有 v2 迁移收据、WAL 状态和当前使用者。生产库只读，不启动生产 Host；用 SQLite 一致性备份取得隔离样本，避免直接复制正在使用的数据库文件。备份与运行证据留在本机授权目录，不入 Git。用候选实现对隔离样本执行现有启动校验分支，关闭再打开后对照历史收据、版本行和已有备份数，报告是否发生额外迁移。证据只保留散列、分类结果、命令退出和授权范围所需统计，禁止写入生产路径。

### R7 历史路径对账

2026-12-14 对 R7 模板内 28 项逐一复算，24 项相同，4 项改变。变更为 `nl011-v2-materialize-host-driver.ts`（a4adf16d → f4dc8745）、`materialize-service.ts`（239912b8 → 4b31ed0a）、`materialization-store.ts`（ea4df74e → 31c8c11c）与 `proxy-renderer.ts`（a2fbcd84 → 3b4f0268）。保留 R7 原始模板；新候选还须纳入 R7 未列的预览选择模块、原生身份生产路径和 v2 迁移 manifest，不能只更新这四个现有条目就签闭包。

### A-1 开窗准备 2026-12-14T01:12:39+08:00

复用 R7 的 `bootstrap_evidence` 和原账本。Orca 新终端提供实际 terminal/window ID、启动时刻和 cwd 后，将声明写到同一个新建证据根。W-0 起始时根中仅有 `window-declaration.json`，随后按原有顺序采集 ENV/T，再用冻结的新来源入口校验 checkout。证据根使用 C 盘上不入 Git 的隔离目录，避免给 WSL 根盘增加缓冲占用。工具身份以窗口内实测为准。

候选与 driver 历史端口分别为 39423、39419。具名 A-1 只观察监听状态，正式使用前按该轮指定值复核，不预约 GPU 或启动服务。本机预查 C 盘约 162 GiB、WSL 根盘约 9 GiB，MemAvailable 约 5.9 GiB。这是准备数据，RES-01 和执行授权维持待签发，未新增固定容量门槛。

2026-12-14T01:13:54+08:00 预查：W-3 将顺序读取两个生产根的文件进行 SHA 校验。目录占用约 46 MiB 和 14 GiB，实际读取量尚未测得。运行预算须按这项 I/O 计入，证据只落文件清单。当前 Orca terminal show 有 handle/tabId/incarnationId/worktreePath，但该接口未返回启动时刻和进程 cwd。使用新终端的真实启动回执和受控原始 Bash 的 cwd 补足声明，不能用 worktreePath 或观察时刻替代。


### 2026-12-15 · MAIN 单树复测与冻结前缺陷

在 1392b6e 及未提交的 R2 临时副本上，先按 170cff89… 校验 R1 清单，21/21 匹配。仅代入上述两项预定摘要，R2 的 83 项、三根子集、50 条关系及复制范围符合预期。离线 checkout 返回 0。未生成正式 CAND/PREP。

账本测试文件 activation_ledger_integration_r2.test.mjs 的受测草稿 SHA-256 为 e8775aeb84ab318a53392fc25b73be032e1dcb0934a8c5937701ea562457929c。复现时将临时副本的 ENTRY_FILE 指向预检所在包中的同一入口，将该入口替换为仅打印标记并退出 42 的测试文件，调用一次 activation({})。SRC-00-pre 返回 1，SRC-00 仍返回 42，N-GATE 返回 3，PLAN 替身未运行，外层 Bash 返回 0。R7 的 run_step 返回子命令退出码，调用者没有据此中止，末尾 echo 又掩盖失败。已向原实施席发送 msg_03bacb058592。复验须保留预检失败三联，未调用入口、无后继三联、无 PLAN 替身、总退出非零，另验正常分支。未运行正式 PLAN。

R7 §4.2 的七份旧证据在迁移备份中均可读。六份摘要与原表一致。h4-driver-plan-exit-capture.log 为 a40ffdf34e0906ec688e34c2170eca1851d30195b4caf518c3f3cba1119f0758，符合本机 R8_READINESS_DELTA.md §4 的更正。保留原表，仅作历史来源。下一次独审应分别裁定 R2 与 G-02 的适用范围，检查 R9 提出的旧 28 项执行路径是否已被替换，以及 media-admission.ts 和 revision-store.ts 是否均在执行锁中。不得用入口测试结论代签 G-02 或 A-1。

### R2 单树观察窗执行补充

MAIN 于 2026-12-15 提交独审。只覆盖 R7 在单树的执行差异，未签发运行授权。R7 正文和工具模板、R2 目录、本文的精确字节由 V2_NL011_MAIN_FREEZE_R2.json 绑定。R7 历史状态不回写。

1. G-02 复核通过及 MAIN 单独签发预算和 A-1 后，由 Orca 受控启动器先取得外层会话真实窗口、终端、启动时刻及 cwd，创建唯一 EVID 和只读声明，再启动继承原始环境及 cwd 的采集 Bash。缺失元数据或声明校验失败即停止。按 R7 原文 W-0、ENV-01…21、T-01…21 顺序执行。保留变量未设与捕获失败区别，不把 UNSET 当作工具失败。
2. 先从包外按 MAIN 冻结件的 SHA 和全部 files、dependencies 核对字节，再用已采集的工具执行 R2 合同 steps 的 SRC-00-pre、SRC-00。REVIEWED_LIST 指向 MAIN 冻结件，PACKAGE_DIR 仅指向其 package 目录，所有工具精确路径以合同为准。每步核对本轮 run_step 返回值与新增退出文件，非零、旧回执、缺失、矛盾均立即终止。禁止空目录重开覆盖已有回执。activation_ledger_consumer.mjs 是整段离线替身测试器，不能代替真实分段执行。
3. 接续 W-1、W-2、W-3、W-5。历史快照函数直接运行会覆盖 round11-evidence。仅在 W-1/W-2/X-4a/X-4b 使用下方 Python 适配段，复用原函数和原始源根，输出重定向到 EVID 内各自新建的空目录。依次对应 define/open/post-mutation/close，后两者仍按 R7 的后续授权执行。用原 run_step ID、CHECKOUT 和已采集的绝对 ENV_BIN 调用 GIT_OPTIONAL_LOCKS=0、已采集的绝对 PYTHON_BIN、-I -B -c、下方源码、原脚本绝对路径、该步骤输出目录、阶段名。核对每次定义摘要相同，逐项比对三份清单和状态。缺文件不得因脚本返回 0 放行。

```python
import sys,runpy,hashlib
from pathlib import Path
src,out,phase=sys.argv[1:]
assert hashlib.sha256(Path(src).read_bytes()).hexdigest()=='5f7f78013608511599947ee2cde158fbc04b84863bd8c1405d23dd3cd05c5033'
root=Path(out)
if root.resolve()!=root or not root.is_dir() or root.is_symlink() or any(root.iterdir()):sys.exit(73)
main=runpy.run_path(src)['main']
main.__globals__['EVIDENCE']=root
sys.argv=[src,phase]
sys.exit(main())
```

W-3 仍由生产根守卫采集，两根须真实存在，拒绝 MISSING_ROOT。按 R7 G-01/04/05-pre/06/07/08 核对源码、工具、OpenFilm gitlink 与实检 HEAD、依赖目录、fake-runner 摘要及权限、端口。A-1 到此停止，保留 EVID。未授权时不运行 C 或 PLAN。

4. A-2 另行签发后复用同轮 EVID 及原始三联。C-3 使用主目录下 vendor/openfilm。CAND/PREP 产出并按 R7 核对后执行 SRC-01、SRC-02、N-GATE，R2 仅替代其明列的旧命令，保留其他 N 检查及 T-22。N-GATE 成功仍需 A-3 授权，后续保持 R7 的五项变异与还原、双签、单次执行及收尾条件。

MAIN 离线复测在 f23af65 上完成。R2 三组测试 9/9、15/15、14/14，前后 12 份 JSON/MJS 字节一致。独立临时目录另测正常替身返回 0，旧回执 2、同目录异名入口 2、入口替换 1，均无拒绝后的下游回执。三文件临时 Git 样本验证四次快照均未覆盖历史哨兵，重复目录返回 73，三份清单字节一致。未执行正式窗口、PLAN、Host、GPU、渲染或 H5。
