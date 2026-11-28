# OWN_L2_REPAIR_HANDOVER — PROC-0 L2 修订 001/002 交还（真实结果 + 请求 bootstrap-006）

本文件是**交还材料**，不是验收结论：**不签 L1/L2/L3/L4**，不证明业务语义，不证明产品完成，
**不自签独立外审**。
实施者：ClaudeCode。Task `task_1e803fda402b` / Dispatch `ctx_e2185e367591`
（上一轮 `ctx_ab2f1ac4c732` 已 exited、terminal released）。
逐 finding 改法、direct 反例、bootstrap-005 逐项结果见 `OWN_L2_REPAIR_REPORT.md`。

**本轮（ctx_e2185e367591）**：WRITE_ONLY 仅限这两个 OWN 报告路径。未改源码、未跑测试、
未跑受审 CLI/helper/self-test、未做任何 Git 提交（工作区 clean，HEAD `8f309a5`）。

## 1. 冻结候选（合并修订后，五文件 SHA-256 实算）

| 路径 | SHA-256 | 行数 |
|---|---|---:|
| `tools/run-delivery.py` | `6f036620ebe825ad9af4d92476c282f660564dfe79c34271c87b84e8e0d3e886` | 4127（**post021 返修 + 完整性补齐** ✓，**恢复后本轮未动** ✓） |
| `tools/check-delivery-spec.py` | `48a51a106dcaa9b0dd3ddba078ec6ac0398fb4caaa4f16ffca331135691e9483` | 2711（**post021 返修 + 完整性补齐** ✓；**024 后本轮只改合成 fixture / self_test 代码段** ✓，实际 check/consumer 函数未动 ✓） |
| `tests/process/test_delivery_admission.py` | `62d30cc891f54a05f0b987caa184cb2c73c37bcb46b05f3cda9526068fb9ff5a` | 4017（**124** 个用例，94 → 109 → 121 → 124 ✓；**022 复验后修正票只改断言与一个 helper，未新增用例** ✓；**根因票只改一个探针回调** ✓；**023 后修正票只改一个用例的断言字面，未新增用例** ✓） |
| `tests/process/test_delivery_handoff.py` | `6cecbf838a822809ccb74a7c167ff18b1331143653da1ec28665ab8f03f78852` | 2406（**64** 个用例，44 → 58 → 64 ✓；**024 后本轮改两条用例的前置与断言，未新增用例** ✓） |
| `tests/process/fixtures/admission_helper.py` | `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326` | 273（**post021 返修改** ✓，本轮未动 ✓） |

**post021 同根因完整返修票（2026-11-28，Task `task_e2f9aafeb027` / Dispatch `ctx_58bfaadb4ea8`）**：
起点 `d23cd25372a2f00f8ca2c9a1f2c7eceb2097646c`，branch `agent-driven/main-a-integration`，
WRITE_ONLY **恰七路径**（本表五源 + 两份 OWN 报告 ✓，**未动 Git、未动依赖/配置/凭据** ✓）。
独立复审 `ctx_d9309bb72ee1` 判 **REQUEST_CHANGES（3 BLOCKER / 7 MAJOR / 1 MINOR）**；
该票**批准在原 PROC-0 合同范围内整批修复**，明确**不是通过测试数量即可关闭**，**不进入视频产品/R6** ✓。
① **设计先行**（报告 **§32**）：五个闭环 A–E 各自的**具体函数 / 输入事实 / 消费者 / 副作用门 / 单点反例**
先写清，再实现 ✓；**未新引入第二权威、未新引入平台** ✓；**未静默扩改已冻合同** ✓
（BOOTSTRAP 只按固定 observer 的**真实字段**判定 ✓，runtime 只按 runner 的**真实字段**判定 ✓，
两套字段**不互相借用** ✓）。**顺序如实说明**：§32 写作时，A 组的三个小改
（`_fsync_dir` 的 close 不再 `pass` ✓、`atomic_write_bytes` 的目录 sync 传播 ✓、
terminal 资格链的 `observation_error` 分支 ✓）与 A5 的票前置拒绝 ✓ **已在同一会话中先行落地**，
§32 是那三个已落地小改的设计文本，也是其余全部改动的设计文本 ✓，**其余实现都在 §32 之后** ✓。
② **闭环 A（P021-01/02/07/08/10）**：**副作用前门** ✓ —— RUNNING 观察只失败**一次**且 clearance=RELEASED 时，
在 terminal 资格判断前就记不合格（`RUNNING_OBSERVATION_FAILED` ✓），**不进 PENDING、不写 receipt、不产生
run-admitted** ✓，且**区分事实与资格**（已提交/已释放照实说，不伪造未提交或 HELD ✓）；
**提交后抛错** ✓ —— 新增受约束只读观察 `observed_authority` ✓，payload 披露**可证 event/sequence/锚/clearance** ✓，
**客户端失败与持久允许/阻塞分开表述** ✓（publication 真提交后抛错 ⇒ 盘面 READY、payload `admission=READY` ✓、
`admitted_event_id/sequence` 由观察补齐 ✓、**不追加补偿状态** ✓）；**目录全过程** ✓ —— 锁屏障、staged、
journal 追加/关闭、final、sidecar/credential/receipt 目录的 sync 与 close **逐段传播** ✓，
新建目录按层级同步父项 ✓（`ensure_artefact_directory` + `sync_artefact_parents` ✓），
**每个失败 commit 都带完整固定观察** ✓（新增 `_not_committed_observation` ✓）；
**returned-child 全段** ✓ —— wait 自身、post-source 重读、组扫描、摘要四段都在**保留原 context** 内结算 ✓；
**指定失败资格** ✓ —— 票前置拒绝 `RELEASE_FAILURE_QUALIFICATION_AMBIGUOUS` ✓ **且**真实发布门要求 credential 真合格 ✓。
③ **闭环 B（P021-03/09）**：终局摘要的两个摘要 ✓、receipt 的 release/epoch/owner/generation/phase ✓、
credential 的 command/inner/cleanup/source/sidecar 派生路径 ✓、sidecar 的 owner/generation/wrapper ✓
逐字段跨层绑定 ✓（**单字段独立变异** ✓）；晚取消核 **run 与 sequence** ✓（不只 anchor id ✓）；
BOOTSTRAP 按固定 observer 的真实字段判定 ✓（`epoch.sid == epoch.pgid == epoch.pid` ✓、
`identity_error is null` ✓、`cleanup.kind` 精确绑定 ✓、`cleanup.pgid == epoch.pid` ✓），
**原格式 fixture 已裁到 observer 真实字段** ✓（**不添加 observer 不会产出的字段** ✓），**旧捕获字节未动** ✓。
④ **闭环 C（P021-04）**：packet 全局绑定、stage pin/root、allocation case 归属、原件语义、sidecar、
`expected_failure_artifact` 声明 **逐层先核后读** ✓；任一层失败**立即停止该分支** ✓；
新增**每层单变异 + 后续零内容读取**断言 ✓，并保留**同 spy 正控** ✓（同一链的另一 run 仍被读到 ✓，
证明探针可感知 ✓）。
⑤ **闭环 D（P021-05/06）**：两端同一权威矩阵 ✓（顶层 sequence↔head ✓、lease 归属当前绑定 ✓、
slot 的 publication↔terminal 锚 ✓、epoch 字段类型 ✓）；journal 的 **format** ✓ 与
**多余连续尾行** ✓ 两端都拒；release/state/stage **同一 buffer 出内容与摘要** ✓；
authority 与产物根**锚定真实项目及其全部祖先** ✓（`anchored_under` ✓），
**不以 resolve 后的自身为可信根** ✓；absent→present 读窗**两端重核** ✓（runner 与 checker 各一处 ✓）。
⑥ **闭环 E（P021-11）**：helper 绑定到 **cwd 项目下合同指定的唯一精确真实路径** ✓
（`helper_expected_path` ✓），同项目**多一层同后缀**的文件**被拒** ✓（纯校验器对照，**不启动 helper** ✓）。
⑦ **计数**：admission **94 → 109**（新增 15 条 ✓），handoff **44 → 58**（新增 14 条 ✓）；
**原 94 与 44 个用例名一条未删** ✓；**正控全部保留** ✓。
⑧ **既有期望变化一处（如实记录）**：`test_an_ordinary_failure_of_the_publication_is_a_structured_refusal`
的 `admission` 由 `BLOCKED` 改为 `READY`、`admitted_event_id` 由 `None` 改为**真实已提交的事件 id** ✓，
**用例名保留** ✓。**合同依据**：独立复审 P021-02 明确「CLI 却以此前 terminal 对象报告 state_admission=BLOCKED，
而盘面已是 COMMITTED/READY」是缺陷，「成功且已解锁的出版事实可供后继使用，不能把局部失败写成持久阻塞」✓；
`admitted`（本次调用是否走完）**仍为 false** ✓，客户端错误仍在 `publish_error` ✓ ⇒ **客户端事实与持久事实分开表述** ✓。
⑨ **未执行清单**：**没有跑过任何测试 / CLI / checker 自检 / helper / FS 能力 / 服务 / 产品 / R6** ✓；
**没有做任何 Git 变更** ✓（未 reset/stash/clean/commit/push ✓）；HEAD 仍 `d23cd25` ✓；
**没有触碰 651 源码、8 pins、固定 observer、原 recorder、合同、旧票与所有捕获** ✓（只读 ✓）。
⑩ **本轮静态交还不等于行为通过** ✓ —— 三门（**B1 / B2 / B3**）**一次都没有跑过** ✓，
**不签 L1/L2/L3/L4、不签任何 PASS、不自签独立外审** ✓；下一步是 **MAIN 另发 bootstrap-022** 跑 B1→B2→B3 ✓。


本表是 **恢复票**（`B/docs/process/proc-0/l2-consolidated-repair/implementation/RESUME_20261127.md`，
基线 `bb1e53377511fc48f5bb5817b2c7d424ac7c595c`）下把 C-01..08 静态收口后的候选。
历史链条：合并修订 `l2-repair-006`（`MAIN_PROC0_CONSOLIDATED_R2_01_06_REV5`）闭 R2-01..06（报告 §17），
本轮再闭 C-01..08（报告 §18 的逐项映射表）。
相对 release 票，其余 **651 项 recorded 输入与 8 项 protected 逐路径实算一致**，五个允许路径全部变更、0 缺失。
**这一版一行都没有被执行过**（本轮无测试/CLI/helper/FS/Git 授权），红绿待 MAIN 另发全新的一票。
2026-11-28：按 **020 交还测试的读取探针粒度修正**票（Task `task_b2a6caa46227` / Dispatch `ctx_22189498f6a1`，WRITE_ONLY）**只改夹具**（`tests/process/test_delivery_handoff.py` ✓ + 两份 OWN 报告 ✓），**其余四源与 020 摘要逐字一致** ✓：
① **被监测集合只含运行证据分量** ✓：精确路径集 = **每个 capture basename 的六个精确后缀原件** ✓ + **每个 run 的实际 sidecar / credential / receipt** ✓（由 stage 的 allocations 与合同派生位置生成 ✓，覆盖两个 run 与全部 slot ✓）；身份分类用**精确路径 / 既定证据后缀 / 派生子目录身份** ✓ ⇒ **换了文件名的真实证据仍被跟踪** ✓，**没有用 `.py` 或 `run-recorded.py` 盲筛** ✓；release、contract、**recorder 源码 pin**、权威 state 与 journal **保持可读** ✓（原信任根校验未被削弱 ✓）；分类在构造阶段/检查之后完成 ✓ ⇒ **无自污染** ✓。
② **四个真实入口统一用同一个探针** ✓（pending 审计 ✓、坏 journal 尾 ✓、断链 ✓、矛盾 slot ✓）：**旧拒绝原因与零下游读取断言全部保留** ✓，每个变异**独立还原** ✓，还原后**重证正链** ✓，**没有放宽成任意拒绝** ✓，**已通过的 B1 与其余 B2 用例未重写** ✓。
③ **新增探针正控** `test_the_read_probe_sees_the_evidence_of_a_normal_chain` ✓：同一个 spy 跑**正常 two-run 链** ✓ ⇒ checker **正常通过** ✓；探针**确实看到**六件原件 ✓、sidecar ✓、credential ✓、receipt ✓ 四类实际内容读取 ✓，逐类断言**非空** ✓ ⇒ **证明 spy 可感知**（不是空集合造出的假绿 ✓）；**recorder 源码 pin 另列为允许读取并被实际观察** ✓。
④ **计数**：handoff **43 → 44** ✓（新增 1 条正控 ✓，**原 43 个用例名一条未删** ✓）；admission **94** 未动 ✓；**原 76 与 28 个用例名一条未删** ✓。
本轮**未跑任何测试 / CLI / 自检 / helper / FS 能力 / 产品 / R6** ✓；**未原地重跑 020** ✓；**未跳过 B1** ✓；**未做 Git** ✓；HEAD 仍 `e85b6a8` ✓；相对 020 冻结**只有 handoff 测试**变化 ✓，其余 655 项逐件一致 ✓，**8 项 protected 零漂移** ✓；**018 / 019 / 020 各六件 capture 原样保留** ✓（24 个未跟踪文件分开列 ✓）；**当前静态交还不等于行为通过** ✓ —— **不宣称未执行的 B3 通过** ✓；021 由 MAIN 另发 ✓。
2026-11-28：按 **019 四项失败的测试夹具与同步修正**票（Task `task_2a0fe91a10b8` / Dispatch `ctx_ddc7e0a6f988`，WRITE_ONLY）**只改夹具**（`tests/process/test_delivery_admission.py` ✓ + 两份 OWN 报告 ✓），**生产四源与 019 摘要逐字一致** ✓：
① **fd 身份改为调用时取真实目录** ✓：路径 stat 与 fd fstat **在每次调用时**核对（未被 patch 的原始元数据方法 ✓）⇒ 目录尚未创建、fd 已关闭、fd 号被复用**都不命中**（unknown 不当命中 ✓）；保留次数但**静态写明生产顺序** ✓（锁获取 1 → staged 2 → final 3 ✓）：`sync` 打在 **staged-dir-sync** ✓、`close` 打在 **final-dir-close** ✓，两条用例都**显式断言命中恰一次** ✓ 与阶段正确 ✓，并保留原语义（close 失败 ⇒ **PROVEN + cleanup BLOCKED** ✓；sync 失败 ⇒ **durability UNKNOWN** ✓）；**没有预建权威、没有把预期改成 exit 0** ✓。
② **`assert_ordinary_refusal` 按 phase 读取既有 `metadata_problems`** ✓：019 载荷本来就带着结构化失败 ✓，helper 只是没查那个列表 ✓；现按 phase 精确匹配 ✓（**不在整个 payload 里搜字符串** ✓），其余断言（wait==1 ✓、outer ✓、BLOCKED ✓、无 admitted ✓、原捕获保留 ✓）不变 ✓，evaluation 例仍断言 `metadata_ok` 为假 ✓ 与**无 receipt** ✓；**未改生产错误结构** ✓。
③ **cancel 用例的同步窗口**（MAIN 的静态发现成立 ✓）：原信号在 `with AuthorityLock` **内**置位 ⇒ **主测试被唤醒时 runner 仍持锁** ⇒ 我上一轮"无竞争"的推断**不成立** ✓，在此更正 ✓；019 没有拒绝载荷 ⇒ **真实原因保持 UNCONFIRMED** ✓，等新捕获确认 ✓。修法为确定性事件：`FakeRecorder` 增加 **原 child 的 wait 入口**事件 ✓（在 RUNNING 锁退出之后 ✓、child 返回之前 ✓），取消时**明确处于无写锁的进行中 run** ✓；用例新增**锁已释放** ✓ 与 **thread 未完成** ✓ 的断言 ✓、关键断言**附 payload** ✓、后台 worker 异常写入 `holder` 并**显式断言** ✓、finally **一定放行并 join** ✓；取消仍须 exit 0 ✓、CANCEL_REQUESTED ✓、sticky ✓、slot 不释放 ✓、其他 run 拒绝 ✓，释放 gate 后**原任务真实等一次** ✓，晚取消仍 **ALREADY_TERMINAL** ✓；**保留原名、不接受允许 exit 2** ✓。
本轮**未跑任何测试 / CLI / helper / R6** ✓；**未重跑 019** ✓；**018 与 019 的原件全部保留** ✓；HEAD 仍 `e85b6a8` ✓；相对 019 冻结只有 **admission 测试**变化 ✓，其余 655 项逐件一致 ✓，**8 项 protected 零漂移** ✓；**不签任何 PASS** ✓ —— 020 由 MAIN 另发 ✓。
2026-11-28：按 **P017-07 returned-child 普通异常的剩余生产闭环**票（Task `task_e8fff4ec2a13` / Dispatch `ctx_cac4e65d1267`，WRITE_ONLY，MAIN 直接批准）**一次收口**：
① 生产新增**唯一**规范化 helper `ordinary_failure(phase, error, reason=None)`（phase/type/reason/message ✓，`BaseException` 不被吞掉 ✓），并在**少量阶段边界**收敛到既有结果字段：epoch 读取、RUNNING 提交、**两处 finally 的观察记录**、原件评价、sidecar / credential / receipt 写、terminal 与 publish 事务，外加 CLI 兜底（结构化 REJECTED，**不是只兜一个字符串** ✓）；**没有新增第二套权威** ✓，不同阶段的原因**保持不同** ✓。
② **原 child 真实 wait 恰一次**：wait 仍在所有失败缝之前的 finally 里 ✓，任何后续失败**不再等、不重启、不发 signal** ✓。
③ finally 内观察失败**不覆盖已获得的 outer** ✓、不漏出未结构化异常 ✓、观察错误被保留 ✓、**后续发布被拒** ✓。
④ 失败**不再假定资格成立** ✓；terminal / publish 的普通失败用 `*_OUTCOME_UNKNOWN` 原因，**不谎称未提交** ✓，真正提交过的事实在权威里保留并**独立披露** ✓；**写出的 receipt 不等于已发布 admission** ✓；payload 的**有效准入反映故障** ✓（`state_admission` 与 `admission` 分开 ✓）。
⑤ 直接测试矩阵：同一正常 mock producer 正控，逐路径注入普通 RuntimeError —— **running observation**（相邻用例 `test_a_failing_observation_never_skips_the_owner_wait` **保留名字与独立触达**，过时的 `assertRaises` 改为结构化拒绝 ✓，**精确 wait 计数** ✓）、**evaluate_capture**、**sidecar**、**credential**、**terminal commit**、**receipt**、**publish**；terminal 与 publish 两行**先做真实提交再失败** ⇒ **不是完全不做写入的桩** ✓，而是核**真实状态 / pending / 锁** ✓；每行断言**故障真的命中**、**结构化 phase/type/reason**、**wait == 1**、**outer 真实保留**、**非准入**、**原捕获不丢**、**后续危险副作用不发生** ✓。
本轮**未跑任何测试 / CLI / 自检 / helper / FS 能力 / 产品 / R6** ✓；**未做 Git** ✓；**checker、helper、handoff 测试与其余保护源码只读** ✓；HEAD 仍 `e85b6a8` ✓；相对 018 冻结只有 **runner 与 admission 测试**变化 ✓，其余 654 项逐件一致 ✓，**8 项 protected 零漂移** ✓；**018 的六件未跟踪 capture 原样保留** ✓；**上一轮的三条测试修正未覆盖、未倒退** ✓。
**不签任何 PASS** ✓ —— 三门未跑，L1 / L2 / R6 均未进入 ✓。
2026-11-28：按 **018 B1 三项失败的精确返修票**（Task `task_757f4abaee41` / Dispatch `ctx_2ed014316e58`，WRITE_ONLY）**一次修正**三处，**只改 `tests/process/test_delivery_admission.py` 与这两份 OWN 报告** ✓（另外四源与 018 字节完全一致 ✓）：
① **目录 fd 身份**：探针不再按 fd 号登记，改为在**调用当时**用 `os.fstat` 核 `S_ISDIR` 且 dev/ino 与 authority 目录一致才算命中 ⇒ 已关闭并被 state 临时文件复用的编号**不再误命中** ✓，也不会触及任何其它文件 fd ✓；仍由生产 `commit_event` 真实触达 ✓，`sync` 模式命中的仍是第二次目录 fsync（staged sync ✓）。
② **普通 epoch 异常的状态预期**：身份无法证明 ⇒ 资源**不可称已结算** ⇒ 期望改为**准确的 UNKNOWN** ✓，并补齐区分断言（结构化身份错误的 type、effective admission BLOCKED、blocked_reason、真实外码、slot phase、resource_status、无 receipt、无 admitted 发布 ✓），**没有只删状态断言** ✓。
③ **保留旧用例的原责任、修正过时抛出预期**：`test_an_ordinary_error_after_the_child_never_skips_the_owner_wait` **保留测试名与独立触达** ✓，断言改为**真实返回的非准入结果**（exit 2）、**原异常 type 与原文**、**原 phase** 与**原 child 精确 wait == 1**（用**计数 fixture** ✓，不用 `wait_called` 布尔 ✓）；**没有直接删掉 assertRaises** ✓。
**静态对照（紧邻的 `test_a_failing_observation_never_skips_the_owner_wait`）**：该注入点在返回 child 之后的 `finally` 内（`run-delivery.py:2898` ✓），**不在**任何广义 handler 内 ✓，CLI 顶层只捕获 `(OSError, ValueError, KeyError, TypeError)`（`:3384` ✓）⇒ **RuntimeError 仍会逃逸** ✓ ⇒ 该用例的 `assertRaises` **对这条分支目前准确** ✓，本票**不动它** ✓；但按 P017-07「全部普通异常」，**观察记录 / 终局提交 / 发布事务 / sidecar-credential 写 / 原件评估**这几处仍是 `AdmissionError/OSError/ValueError` 窄捕获 ⇒ **这是尚未修的生产缺口** ✓，本窄票**只报告不改生产、也不删任何断言** ✓。
**计数勘误**：**015 B2 = 22 errors + 1 failure** ✓；**016 B2 = 2 failures、0 errors** ✓；**018 B1 = 3 failures、0 errors**（88 例 ✓）——本票修的就是这三条 ✓；018 的原件与失败结论**保留未覆盖、未重跑 018** ✓，**未运行的 B2/B3 一律不称通过** ✓。
本轮**未跑任何测试 / CLI / 自检 / helper / FS 能力 / R6** ✓；**未做 Git** ✓；HEAD 仍 `e85b6a8` ✓；相对 018 冻结**只有 admission 测试一个文件**变化 ✓，其余 655 项逐件一致 ✓，**8 项 protected 零漂移** ✓。
2026-11-28：按 `l2-review-post017/MAIN_REPAIR_COMPLETENESS.md`（延续 `l2-review-post017/MAIN_REPAIR_RELEASE.md`）**同批补齐报告 §26.7 自列的五个缺口**：
① **目录 fd close 的精确直接用例**：在真实 authority **目录**描述符上注入 close 报错（**不是**锁 fd ✓），由生产 `commit_event` 触达 ✓，断言 commit=PROVEN / cleanup BLOCKED / 原 barrier 保留 / status 有效准入 BLOCKED / 后续 run、begin-write、rebind **都不前进** / STARTING 边界**零 Popen** ✓；另保留**目录 fsync 本身失败 → durability 未知**的对照 ✓。
② **坏 journal 与矛盾 slot 的零下游读取探针**：沿真实 mock two-run 正控分别只改**坏尾 / 连续性**与**同形矛盾 slot**，调用**真实 checker 入口** ✓，spy 到内容读取边界 ✓，断言**任何 capture/sidecar/credential/receipt 内容读取之前**就拒绝 ✓；probe 自身**不屏蔽权威读取** ✓（只记录不阻断 ✓）；逐变异**恢复原件并重证正常链** ✓；**不以 pending 分支代证** ✓。
③ **原 BOOTSTRAP observation 的历史 final 引用正控**：按固定 observer 输出的 `narralens.proc0-bootstrap-observation@1` **字段形状**构造**纯 fixture**（六件实际摘要、原 sidecar 摘要、case slot、同源 stage 与 final 引用链 ✓），用**真实 checker** 完成 ✓；**不读不改不转换任何旧票/捕获、不调用 observer** ✓；明确区分「原格式同形纯 fixture 支持」与「**真实 017 final 运行已验**」——后者仍 **NOT_RUN** ✓；两格式互换**各自拒绝** ✓。
④ **两件彼此相等但与真实字节不符**：在真实 mock producer 正控上让 receipt↔terminal、receipt↔credential 的摘要**互相一致**却**不符合被绑定的真实原件** ✓，checker 以**实际受检字节**拒绝 ✓（逐字段诊断区分早期无关拒绝 ✓），恢复后正控通过 ✓。
⑤ **未命中失败断言不得发布**：真实 mock producer 入口、预期失败形状、**inner 预期码命中但原日志缺必需断言** ⇒ `credential.case_passed=false` ✓；生产据此**不产生 run-admitted** ✓、**不发布 receipt** ✓、**不释放成有效 READY** ✓，同时保留**原 owner 真实 wait 恰一次** ✓ 与原结果 ✓；并给出**只补齐断言后的正向对照** ✓（**不 mock evaluator** ✓）。
另在生产侧补上这一条义务：**必需断言未命中 ⇒ 该 run 永不发布**（`CASE_QUALIFICATION_NOT_PROVEN` ✓）。
**事实归属已更正**：实际基线是 `e85b6a8`（不是 `bb1e533` ✓），执行票是 `l2-review-post017/MAIN_REPAIR_RELEASE.md`（不是 016 的局部 fixture 裁决 ✓），**017 才是历史 76/28 全绿** ✓、**016 的 B2 曾失败** ✓（不再写「016 三门全绿」 ✓），**下一票/捕获由 MAIN 新分配** ✓（绝不重建或复用 017 ✓）。
本轮**未跑任何测试/CLI/自检/helper/FS/产品/R6/Git** ✓；012 至 017 的捕获与旧票**逐字保留** ✓。
2026-11-27：按 `MAIN_RULING_AFTER_BOOTSTRAP_016.md`（独立审查 `ctx_b5cf4e489025` 的 REQUEST_CHANGES：3 BLOCKER、7 MAJOR、1 MINOR）**同批整修**，五个源码都动了、**两 OWN 报告**同步更新：
① **P017-01**：每次锁退出后的**真实 clearance 立刻约束下一步** —— STARTING 预约未清即**零 Popen**、RUNNING 的 cleanup 写回 persisted、terminal 未清**不写 receipt**；三种 unlink 事实各有直接用例（held / gone / unobservable，UNKNOWN 与 HELD 分列且**不宣称"锁还在"**）。
② **P017-11**：生产 run 入口只接受 **TOOL_RUNTIME + FINITE_TOOL_HELPER**，且 **allocation.phase 必须等于 release.phase**；BOOTSTRAP / FINAL 与 PURE_MOCK 一律**零预约零 spawn**。
③ **P017-04**：状态矩阵**双向**校验（顶层 RUNNING + 槽 TERMINAL 即拒）、活槽必须同绑定、活槽无绑定即拒、terminal 槽必须已结算、write lease 字段类型；journal 前先证 head；status 也证 head。
④ **P017-02 / P017-03 / P017-05 / P017-08**：checker 读**同一 buffer** 解析并摘要、起止同序复核；**权威不可用时在 case 层之前就停读**（I/O 探针证明零内容读取）；每个 runtime slot 的**凭据**成为必读件，receipt↔实际六件/凭据/sidecar 摘要闭链；sidecar 格式**按已批 phase 判定**，两种格式**不可互换**。
⑤ **P017-06**：目录 sync 与其 close **分列**（close 失败 ⇒ commit 仍 PROVEN、cleanup BLOCKED、留锁），失败 commit 带固定 observation，产物目录 sync 不再吞错，锁 close 失败后**不重复 close 同一 fd**。
⑥ **P017-07**：returned child 之后的普通异常统一捕获并保 phase/type/reason 与**实际 wait 恰一次**；坏原件不再提前退出而是变成 metadata 事实；`run-no-child` 也带终局锚；UNKNOWN 槽的晚请求改为拒绝。
⑦ **P017-09**：helper 的可信根**全部祖先**逐级查（缺失/未知/既存/链接分清）、既存普通目录不再复用、新根**独占创建**；四级链接负例各自真正到达链接判定。
⑧ **P017-10**：旧捕获不改，**计数勘误只在本报告**：017 的 B3 原 JSON **25** 个标签 = **1 正控 + 24 拒绝**；本轮修改后的新数 **32** = **1 正控 + 31 拒绝**，只在新 capture 报告里出现。
**与合同不符的 fixture 已逐条更正并说明依据**（报告 §26.3）：L1 夹具改为 L3 形状（主合同 §6.1/§6.2：L1 由原 recorder FIRST 执行）、两个 seeded 活槽补绑定（D2）、自检合成 terminal detail 补 `outer`/`metadata_ok`。
**原 76 条 L1 与 28 条 B2 用例名一条未删**（AST 比对：76 → **86**、28 → **36** ✓）。
**未闭合项如实列在报告 §26.7**（目录 fd close 的直接用例、坏 slot/坏 journal 的读探针、历史 final 引用、"两件互相伪造"用例、未命中断言不发布的专例）✓。
本轮**未跑任何测试/CLI/自检/helper/FS/产品/Git** ✓；012 至 017 的捕获与旧票**逐字保留** ✓；**历史同源全绿的是 017**，**016 的 B2 曾失败** ✓，源码已变不冒充当前通过 ✓；**下一票与唯一捕获名由 MAIN 另发** ✓（017 已用 ✓，绝不重建或复用 017 ✓）。
2026-11-27：bootstrap-016 的 B1 已实跑并**绿**（**76 例全过 / OK**；observer 0 / inner 0 / recorder 0 /
CLEAN / metadata true / 零漂移），**B2 红但只剩 2 条 failure、0 error**（28 例；observer 2 / inner 1 /
recorder 1 / CLEAN / metadata false），**B3 NOT_RUN**。两条都是"**拒绝确实发生，但 fixture / 诊断预期没有
精确绑定**"：① receipt 负例的 fixture 用列表推导删掉**全部** `run-admitted` ⇒ 前一 run 的中间事件消失、
序号 1/3 断裂 ⇒ 先撞 `REJECTED_JOURNAL_BROKEN`，根本没证明"有合法 terminal receipt 但缺当前已提交发布"；
② `check_admission_event` 用 `detail.run_id` **定位**发布事件，所以单改 `run_id` 的精确事实是
"没有匹配的 run-admitted 事件发布这个 run"，而断言期待的却是错误串里含字段名。
已按 `MAIN_RULING_AFTER_BOOTSTRAP_016.md` 一次修正：① fixture 改为**只截去末尾那条目标 run 的
`run-admitted`**（先断言它确为末尾且属目标 run），state 调整为**合法的未发布 terminal 形状**
（head/sequence/event_id 指回已提交 terminal、`publication=PENDING`、`admission=BLOCKED`、
`blocked_reason=RECEIPT_PENDING`，**不制造 pending_audit 或残留**），进完整 checker 前先用**生产的
`committed_history`** 证明前缀合法、无 journal 损坏、目标 terminal 仍在、前一 run 发布仍在、只有目标 run 缺 admitted，
完整 check 必须**精确**报 `no committed run-admitted event publishes this run`（带目标 slot）、**无
`REJECTED_JOURNAL_BROKEN` 代证**、**另一 slot 不被误报**，还原后正控仍通过；② 十项断言**逐个绑定生产真实条件**
（`run_id` → 定位缺失；其余六项 → `does not carry <field>`；`terminal_event_id` / `terminal_sequence` /
`receipt_sha256` → 三条 `does not bind ...`），**未改生产拒绝逻辑**；③ 两个矩阵改为**每轮从同一份原始字节恢复**、
**只改唯一目标事件的一个字段**（按 action + run_id 选目标，命中证明=变化字段集合恰为 `[field]`、记录数不变），
每轮 = 还原 → 正控 → 精确拒绝 → 另一 slot 未被误报 → 还原正控，并用 `unittest.subTest` 让 **7 + 10** 项在同一次
B2 中全部暴露。**生产 checker 与已过 runner 一行未改**（相对 016 冻结只有 handoff 测试变化 ✓）；
**原 28 个测试名逐名保留** ✓（清单见报告 §25.5）；本轮**未跑任何测试/CLI/自检/helper/FS/产品/Git** ✓；
012 至 016 的原件与失败日志**逐字保留** ✓；**016 的 B1 绿只作历史同源证据** ✓；红绿待 MAIN 冻结的全新 **bootstrap-017**。
2026-11-27：bootstrap-015 的 B1 已实跑并**绿**（**76 例全过 / OK**；observer 0 / inner 0 / recorder 0 /
CLEAN / metadata true / 零漂移），**B2 红**（27 例 → 22 errors + 1 failure；observer 2 / inner 1 /
recorder 1 / CLEAN / metadata false），**B3 NOT_RUN**。B2 的 23 条只有**三个根因**，全部是早前轮次遗留：
① checker 的 `check()` **末尾局部名 `digest`** 遮蔽了**模块级** helper `digest(path)`（15 条
`UnboundLocalError`，入口就炸，根本没走到判定）；② handoff 测试的 **7 个真实链路用例**用错了 fixture 类
（`HandoffCase` 直接继承 `unittest.TestCase`，却调用只在 `ChainCase` 里的 `run_chain`/`build_final`/`project`
⇒ 7 条 `AttributeError`）；③ helper 的 `validate_barrier_markers` **不拒绝含空格的 marker 名**，而新增断言要求拒绝。
已按 `MAIN_RULING_AFTER_BOOTSTRAP_015.md` 一次收口：① 只把那个局部名改成 `current_state_digest`
（**模块 helper 与全部 46 处 `digest(` 调用一字未改**），并新增**常设"局部名遮蔽模块 helper"静态扫描**（五文件零命中）；
② 把 `build_two_run_chain`/`authority_dir`/`rewrite_journal` **与那 7 个用例整体移入现有 `ChainCase`**，
用其已有的生产 runner→checker 链路 fixture（**未给 `HandoffCase` 挂假方法、未复制/删除测试、未引入第二个继承**），
**27 个原测试名逐名保留**（AST 前后集合一致），另**新增 1 个** helper 名称 profile 直接例 ⇒ 28；
③ helper 统一用 `BARRIER_NAME_PATTERN = re.compile(r"[A-Za-z0-9_-]+")` **严格 fullmatch**
（不 strip、不接受尾换行），**保留 space/slash 负例**并补合法名正控与空/空格/tab/换行/Unicode/dot/path escape 负控。
**已通过 015 B1 的 runner 一行未改** ✓；细节与案例映射见报告 §24；本轮**未跑任何测试/CLI/自检/helper/FS/产品/Git** ✓；
012/013/014/015 的原件与失败日志**逐字保留** ✓；**015 的 B1 只作历史同源证据**，源码已变不冒充当前通过 ✓；
红绿待 MAIN 冻结的全新 **bootstrap-016**（B1→B2→B3 全验）。
2026-11-27：bootstrap-014 的 B1 已实跑并**红**（72 例 → **1 failure**，71 过；observer 2 / inner 1 /
recorder wait 1 / resource CLEAN / metadata false / 656+8 前后零差异；**B2/B3 NOT_RUN**）。唯一失败是
`test_proc0_16_a_pending_audit_is_never_cleared_by_a_later_event` 里的 `terminal_persist_error` 字面量 ——
**与 013 同一处断言**（013 的 line 1238，实际值完全相同），即上一轮四组修订**漏掉了 body 里更靠前的这一条**
（改的是四个 entry 级 `payload["reason"]`）。已按 `MAIN_RULING_AFTER_BOOTSTRAP_014.md` 一次收口三项：
① 只校准这一条断言为 `LOCK_HELD_UNRECOGNISED`（`identity_persist_error` 仍是
`JOURNAL_APPEND_FAILED_PENDING_AUDIT`），原副作用与待结算事实一条未删；② 闭合 **OWN_LOCK_BINDING**
（`classify_authority` 改为只认 `proves_the_lock_of` 的**四事实**证明：成功取得的对象 / authority 与 path 精确一致 /
nonce 非空合法 / 盘上是同一普通文件且**不跟随末端链接**读取；并新增四条直接正反例）；
③ 闭合 **TEST_FAULT_FD_CLEANUP**（fixture 用 fstat 身份登记并清理**自己**留下的故障 fd/句柄，
`addCleanup` 保证正常与断言失败都执行；生产侧未加自动重试 close 或自动清锁）。
细节与案例映射见报告 §23；本轮**未跑任何测试/CLI/helper/FS/产品/Git** ✓；
012/013/014 的原件与失败日志**逐字保留** ✓；红绿待 MAIN 冻结的全新 **bootstrap-015**。
2026-11-27：bootstrap-013 的 B1 已实跑并**红**（71 例 → **9 failures**，62 过；observer 2 / inner 1 /
recorder 1 / CLEAN / 零漂移；B2/B3 未跑）——012 的 48 条级联已消除 ✓。
九项已按 `MAIN_RULING_AFTER_BOOTSTRAP_013.md` 一次修订：A 组（锁在场只报可观察事实，`pending_audit`
为显式 unknown、helper 分锁内/无锁两分支、新增稳定无锁正控）；B 组（逐个校准拒绝码：pending 留锁后
`LOCK_HELD_UNRECOGNISED`、闯入事件 `PUBLICATION_EVENT_INTRUDER`、身份漂移注入移到取锁成功之后）；
C 组（观察异常只在 child 返回之后抛）；D 组（锁的真实 fd 保留到退出，提交后经 `_close_handle(fd, role)`
关闭再核身份再 unlink，修掉"提交后 close 钩子不可达"）。**改了哪些旧断言及原因逐条记在报告 §22.2** ✓；
012/013 的原件与失败日志逐字保留 ✓；未跑任何测试/CLI/helper/FS/Git ✓。
2026-11-27：bootstrap-012 的 B1 已实跑并**红**（65 例 → 36 failures + 12 errors；observer 2 / inner 1 /
recorder 1 / CLEAN / 零漂移；B2、B3 NOT_RUN），共同根因是 `classify_authority` 把**本事务自持的锁**
误判为旧历史。已按 `REPAIR_AFTER_BOOTSTRAP_012.md` 修复：自持锁经 **nonce 核实**后才排除、三个写入口
传入自己的锁对象、旧锁/未知身份/journal 残留**仍拒绝**、`command_status`（无锁只读）改为如实回报
effective BLOCKED/UNKNOWN（此前的早期 throw 让 LOCK_IN_PLACE 分支不可达），并新增六条直接正反例（**未运行**）；
012 的 capture 六件套、侧车与失败日志**逐字保留** ✓。细节见报告 §21。
干净只指最早的 `bb1e533` 基线（第一轮恢复开工时 `git status --short` 为空）；**本轮接手时工作区已有 7 个未提交改动**，本轮在该状态上继续、未 reset 或重写旧工作；当前工作区被改的仍是这五个源码与两份 OWN 报告，共 **7 个文件**。
2026-11-27 第二轮静态收口（MAIN_RESUME_REVIEW_20261127.md 的三项缺口：checker 返回形状、late-terminal 取消的
清理判定、returned child 后的观察异常）已闭合，细节与新增用例见报告 §19；新增的返回形状检查与清理路径检查
成为常设静态自查（上一版「调用形状扫描全部到位」的说法已更正：它只核实参，不证明返回值形状）。
2026-11-27 第三轮静态收口：MAIN 亲自定位的 `command_request_cancel` 缺 `else`（晚到请求与普通请求无条件串行）
已作最小控制流修正，并补齐两条既有用例缺失的断言，细节见报告 §20；两份报告的"干净"口径已更正为
**干净只指最早的 bb1e533 基线，本轮接手时工作区已有 7 个 dirty** ✓。

**旧字面的更正**：上一版交还表里的 `8cc375…`/`6edd56…`/`be7398…`/`42e5be…`/`65dd48…`
是 **repair-002 的起点**（bootstrap-005 实测的就是这一版，结果为红），不是当前候选；
那五个值对应的主机与 fixture 文件已被 repair-002 改动四项。
「其余 **651** 项未改」是旧算式（把 5 误当成变更集）：bootstrap-005 票 `recorded_source` 共 **656** 项，
本轮逐路径实算为 **652 项逐字节一致 / 4 项不同**，4 项不同者恰是 §1 的前四个文件；
`protected_inputs` **6/6 一致**。**`admission_helper.py` 自始未改**。

2026-11-28：按 **post021 交还 §33.7 的完整性补齐票**（Task `task_5e6e656e1936` /
Dispatch `ctx_76213aca2d0c`，WRITE_ONLY 恰七路径，继续 `MAIN_BATCH_REPAIR.md` 原授权，
同一 W 与同一 HEAD `d23cd25`）：
① **本票不新增要求** ✓：§33.7 第 1/2/3/5/6 项按原 FINDINGS 与 `MAIN_BATCH_REPAIR.md` 的明确条件补齐 ✓，
第 4 与第 7 项属**尚未授权的执行阶段**，**保留 NOT_RUN** ✓（**没有违反 WRITE_ONLY 去跑任何东西** ✓）。
② **交还表述已修正** ✓：§33.7 **不再把“全闭环”与 OPEN 并列** ——
每项现在写成 **“实现及直接测试已补，未实测”**（代码缺口已闭合，行为待验）或**真正的 OPEN** ✓
（逐项状态见 OWN 报告 **§34.8** ✓）。
③ **§1 三类稳定路径/读窗负例（P021-06）** ✓：祖先目录链接 ✓、悬空/链接末端 ✓、
checker 的 absent→present ✓ 三类**直接用例**已补 ✓；
生产侧同时补上**链接条目永不被读穿**（runner 的预检 ✓、state ✓、journal ✓；
checker 的 state ✓、journal ✓）与**锚定失败单独成因** ✓；
用例用**无害外部 sentinel + 内容 spy** 证明**目标内容零读取** ✓、**权威零推进** ✓，
absent→present 用**合法的**权威在两次稳定快照之间出现 ✓（**不用坏 JSON 冒充** ✓），
并保留**合法绝对 protected pin** 与**正常路径**对照 ✓。
④ **§2 wait 之后与 wait 自身的窄层故障（P021-08）** ✓：post-source 存在检查与读取之间消失 ✓、
`digest_rows` ✓、`capture_digests` ✓、`owned.wait` 自身 ✓ 四条**独立 fixture** 的直接用例已补 ✓；
**wait 恰一次** ✓、wait 自身失败时 outer 为 **None（不伪 0、不重等）** ✓、
资源 **UNKNOWN** ✓、身份与原 run context 保留 ✓、故障 phase/type/reason 精确 ✓、
已得到 outer 的后段故障**保留它** ✓、**BaseException 边界保留** ✓、**未新增 signal/reaper** ✓。
⑤ **§3 publish 自身的 commit_observation 不能缺席（P021-02）** ✓：新增**规范化观察**
（已证 event/sequence/commit 事实 ✓、原锁退出后的**真实 clearance** ✓、异常 phase ✓、
**无法再观察的部分分列 UNKNOWN** ✓、**不伪造 PROVEN** ✓），
terminal 与 publish 两处异常分支**各自补一条该笔条目** ✓；
**有效准入规则修正**（持久 READY 时只有“本轮有屏障未清理”才降为 BLOCKED ✓，
**客户端的一次错误不再冒充持久阻塞** ✓），run 的状态在该情形为 `PUBLISHED_WITH_CLIENT_ERROR` ✓；
直接用例对比 **payload.observed_authority ✓、commit_observation 该笔 ✓、盘面/journal/锁 ✓ 与下一 status/checker/run** ✓；
**clearance HELD 时后继必须关闭** ✓（有效准入 BLOCKED ✓、锁仍在 ✓、下一 run 被拒 ✓）。
⑥ **§4 runtime 缺 authority 与 bootstrap 合法无 authority（P021-04）** ✓：
生产新增 **runtime 权威门**（runtime slot 缺权威时**在读任何 runtime 证据之前**拒绝 ✓，
bootstrap slot **不受此门约束** ✓）；两条直接用例用**同一 checker 入口 + 内容 spy** ✓，
runtime 那条的 release/case pin/packet/stage **全部合法** ✓ ⇒ **唯一**理由就是缺权威 ✓，
bootstrap 那条**可被接受**且**纯证据链确实被读** ✓ ⇒ **两者区别被证明** ✓。
⑦ **§5 已拒权威不得被写入口推进（P021-05）** ✓：四个 shape（顶层 sequence ≠ head ✓、
lease 绑定别的 release ✓、journal 旧 format ✓、连续多余尾行 ✓）**单字段**逐一造坏，
经真实 **run / begin-write / end-write / rebind / request-cancel / status** 六个入口验证 ✓；
每个入口**不推进 state/journal** ✓、**不起第二个 child** ✓、**不消费 capture** ✓、
**不清用户遗留锁** ✓；不适用的入口给出**自己的理由** ✓（end-write 无 lease ⇒ `NO_WRITE_LEASE` ✓）；
status 给**准确的 UNKNOWN / BLOCKED** ✓（读不出的状态不再硬失败 ✓）；
**静态证明**拒绝来自**同一权威矩阵**（断言 `detail.problems` 里的矩阵原句 ✓，**不 mock 整个 validator** ✓）；
合法首绑/旧槽/换代对照**保留** ✓。
⑧ **§6 执行阶段两项如实挂起** ✓：真实 021 L1 捕获的复验 **NOT_RUN** ✓
（只补原 observer 同形 fixture / 单字段拒绝 / 历史 stage 语义 ✓，
**没有把旧源捕获转换成当前源、没有改旧字节** ✓）；全部新用例 **NOT_RUN** ✓。
⑨ **计数**：admission **109 → 121** ✓（新增 12 条 ✓），handoff **58 → 64** ✓（新增 6 条 ✓）；
**原 94 与 44 个用例名一条未删** ✓；**正控全部保留** ✓。
⑩ **本轮改动的既有断言一处（如实记录）**：上一轮新增的两条 status 用例，
其 status 预期由 `exit 2 + STATE_SCHEMA_INVALID` 改为 **`exit 0 + admission UNKNOWN +
AUTHORITY_HISTORY_UNRESOLVED` + state_error.reason** ✓。
**合同依据**：MAIN 本票 §5 明确“状态读取型 status 给准确 BLOCKED/UNKNOWN” ✓；
写入口的拒绝**仍是** `STATE_SCHEMA_INVALID` ✓（断言已补 ✓）。
⑪ **未执行清单**：**没有跑过任何测试 / CLI / checker 自检 / helper / FS 能力 / 服务 / 产品 / R6** ✓；
**没有做任何 Git 变更** ✓；HEAD 仍 `d23cd25` ✓；**恰 7 个 modified** 且全在获准路径内 ✓、
**无未跟踪文件** ✓；656 项 recorded_source 中 **651 项逐件一致** ✓、仅 5 个获准源变化 ✓、
**8 项 protected 零漂移** ✓；旧捕获/合同/observer/recorder **字节未动** ✓。
⑫ **本轮静态交还不等于行为通过** ✓ —— 三门一次都没跑过 ✓，**不签 L1/L2/L3/L4、不签任何 PASS、
不自签独立外审** ✓，**不改变**原复审 `ctx_d9309bb72ee1` 的 **REQUEST_CHANGES** 裁决 ✓。

2026-11-28（**用户明确恢复后**，同一张票续做）：恢复凭据为
`l2-review-post021/USER_RESUME_CHECK.json` + `USER_RESUME_PROMPT.md`（Task `task_5e6e656e1936`、
retry_of `ctx_76213aca2d0c`）；**同一 W、同一 HEAD `d23cd25`**、7 路径 WRITE_ONLY 不变 ✓。
① **保全快照就是起点，未回滚、未重做** ✓：`NEW_429_STOP/STOP_CHECKPOINT.json` 保全的 **7 个文件 SHA**
与当前工作区**逐件一致** ✓（本轮实算复核 ✓）⇒ 中断前的 §34 实现与用例**已在盘上** ✓。
② **按真实源码逐项复核**（不照搬中断前的摘要）✓：§1/§2/§3/§5/§6 的**生产落点逐个定位到真实函数** ✓
（`read_state_preflight` ✓、`read_authority_state_with_digest` ✓、`committed_journal_records` ✓、
`anchored_under` ✓、checker 的 `read_journal_events` / `read_authority_state` / `check_authority_relations` ✓、
`observed_authority` ✓、`failed_transaction_observation` ✓、`check_evidence` 的 **runtime 权威门** ✓、
`command_status` 的 **UNKNOWN** ✓、`command_run` 的 **wait 与资源结算** ✓、
`commit_observation` 与**有效准入规则** ✓）；**§34 点名的 18 个用例逐名存在** ✓（逐个 grep 核对 ✓）。
③ **补上本票内最后三个实现级缺口**（本轮**只改** `tests/process/test_delivery_admission.py` 一个文件）：
**（a）P021-08 的组扫描分支**（原 finding 的失败分支之一：上一轮只补了 post-source / digest_rows /
capture_digests / wait 四段，**组扫描仍无直接用例**）⇒ 新增
`test_a_group_scan_failure_keeps_the_outer`：注入 `scan_group_members` 的**普通异常** ✓、
**命中恰一次** ✓、**owner wait 恰一次** ✓、**已得到的 outer=0 被保留** ✓、资源 **UNKNOWN** ✓、
phase `resource-group-scan` / type `RuntimeError` ✓、**非准入** ✓、**无 receipt** ✓、
**后继入口被 `UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY` 真实关闭** ✓；
**（b）§3 的 clearance UNKNOWN 半边**（上一轮只有 HELD 的直接例）⇒ 新增
`test_a_publication_whose_clearance_could_not_be_observed_closes_the_successor`：
真实 commit 之后让屏障身份**不可观察** ⇒ 该笔 **commit=PROVEN** ✓、**clearance=UNKNOWN** ✓、
**cleanup=UNKNOWN（不伪造 PROVEN，也不伪写成 BLOCKED）** ✓、屏障**留在盘上** ✓、
**后继被 `LOCK_HELD_UNRECOGNISED` 真实关闭** ✓、**不起第二个 child** ✓；
**（c）§2 的 BaseException 边界** ⇒ 新增
`test_a_base_exception_in_the_narrow_layer_is_never_an_ordinary_refusal`：
`KeyboardInterrupt` **不被 `except Exception` 吞掉**、**不变成结构化拒绝** ✓。
④ **给 §2 的四行矩阵补上「后继入口的真实允许/阻塞」** ✓：post-source / digest_rows /
capture_digests 三条的后继被 **`ADMISSION_BLOCKED`** 关闭 ✓（真实拒绝理由，不是拼出来的）✓、
wait 那条的后继被 **`UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY`** 关闭 ✓，
四处都断言**不起第二个 child** ✓。
⑤ **计数**：admission **121 → 124** ✓（本轮新增 3 条）；handoff **64（本轮未动）** ✓；
helper **273（本轮未动）** ✓；**原 94 与 44 个用例名一条未删** ✓
（AST 比对：admission 94 → 124、handoff 44 → 64，缺失清单为空 ✓）。
⑥ **静态自审**：五文件 **AST 解析通过** ✓；**symtable 全局引用零未定义** ✓；
**`self.<name>` 调用零缺失** ✓；runner 的禁用 API（`os.kill` / `os.fork` / `os.waitpid` /
`import signal` / `prctl` …）**全 absent** ✓ ⇒ 本轮**未新增 signal/reaper** ✓。
⑦ **更正上一段 ⑪ 的「8 项 protected 零漂移」** ✓：按 **repair-002 冻结的 pin 逐件实算是 6/8** ——
两项 `CONTRACT.md`（仓内与 MAIN 根各一份）因 **MAIN 在 `4f73872` 有意冻结 contract rev5**
而与旧记录 `d2a5dea0…` 不同；两份副本**现同为 rev5 的 `98ccfe97…`**、与 HEAD `d23cd25` 一致、
**工作区未改** ✓ ⇒ **不是本轮漂移** ✓。按 CONTRACT.md 第 79 行，这类**仅文档变更**的保护项
应由 **MAIN 显式逐项裁决**，本轮**未替 MAIN 裁决** ✓。
**651 项保护源码**逐件实算：**652 项中 651 项逐字节一致** ✓，唯一不同的
`tests/process/fixtures/admission_helper.py` 是**获准源之一** ✓ ⇒ **651 项零漂移成立** ✓。
⑧ **未执行清单（全部 NOT_RUN）**：`python3.12 -I -S -B tests/process/test_delivery_admission.py`（B1）、
`python3.12 -I -S -B tests/process/test_delivery_handoff.py`（B2）、
`python3.12 -I -S -B tools/check-delivery-spec.py --self-test`（B3）、
真实 helper、真实 FS 能力、真实进程、服务、产品与 R6 ⇒ **一次都没有跑过** ✓；
**没有做任何 Git 变更** ✓（未 reset/stash/clean/commit/push ✓）；HEAD 仍 `d23cd25` ✓；
**恰 7 个 modified** 且全在获准路径内 ✓、**无未跟踪文件** ✓；
旧捕获、合同、固定 observer、原 recorder **字节未动** ✓。
⑨ **本轮静态交还仍不等于行为通过** ✓ —— 三门一次都没跑过 ✓，**不签 L1/L2/L3/L4、不签任何 PASS、
不自签独立外审** ✓，**不改变**原复审 `ctx_d9309bb72ee1` 的 **REQUEST_CHANGES** 裁决 ✓。

2026-11-28（**022 B1 复验后的修正票**，Task `task_b6240eadc081` / Dispatch `ctx_71397ec69976`，
WRITE_ONLY 仅 `tests/process/test_delivery_admission.py` 与两份 OWN 报告）：
① **022 的 11 段红逐条归因**：4 errors + 7 failures **全部**定位到**新增用例自身的前置或断言**，
**没有一条指向生产缺陷**；唯一存疑的一条按 ⑸ **保持 OPEN** ✓。
② **CLI 前置修正**：`authority_entry_matrix` 的 `end-write` 原来**没给 argparse 必需的
`--nonce`/`--generation`** ⇒ argparse `usage:` 后 `SystemExit: 2` ⇒ 四条 ERROR（不触及权威矩阵）✓；
现在给出**同生产形状的 fixture nonce**（`"nonce-" + 24 hex`，**不借被拒 state 的租约**）与
**本 release 的 generation** ⇒ 进入权威校验，缺租约时如实答 **`NO_WRITE_LEASE`** ✓。
③ **逐入口首达层按真实顺序断言**：state 两行五入口全 `STATE_SCHEMA_INVALID` ✓；
journal 两行 `run`/`begin-write`/`request-cancel` 为 `JOURNAL_HISTORY_UNRESOLVED` ✓、
`end-write` 为 `NO_WRITE_LEASE` ✓、`rebind` 为**它自己的** `REBIND_NOT_A_NEW_RELEASE` ✓
（合法**换代 rebind** 的正控仍由既有 `test_proc0_16_a_capture_is_never_overwritten_and_rebind_is_exact`
承担 ✓）；矩阵每入口另加**不留屏障**断言 ✓、code 断言**附 payload** ✓。
④ **run-id 配对修正**：五处 `("direct","run-b")` 全部换成 **run-c**（真正分配给 `direct` 且未占用）✓
—— 原配对会先撞 `CAPTURE_ALLOCATION_NOT_FOUND` 这条**无关早期拒绝** ✓；
三条单例的**目标错误**（`STATE_SCHEMA_INVALID` / `JOURNAL_HISTORY_UNRESOLVED`）**没有被换掉** ✓。
⑤ **首次与后继分开**：RUNNING 观察那条不再清空 `fake.calls` ⇒ 改为**先记录后继前的调用数、
后继被拒后断言完全不增加（仍恰 1 次）**，并精确断言后继理由 `ADMISSION_BLOCKED` ✓；
wait 失败那条改为**先按 problem 类别 `recorder_exit_never_observed` 精确选中**，
再核 `detail.phase=child-wait`/`type`/`reason`/`message` 与 `context` ✓（**不改生产 schema** ✓）；
publish 观察那条**同时核**顶层 `phase=run-admitted`（事务 action）与 `failure.phase=publish`（故障阶段）✓
（**不改生产阶段名去迎合过时断言** ✓）。
⑥ **静态核**：**全部 196 处 `self.cli(...)`** 按 `build_parser` 真实 `required=True` 抽取逐调用核对 ⇒
**零缺失必需参数、零未分配 (command_id, run_id)** ✓；AST/symtable/`self.<name>` 全过 ✓；
**原 94 与 44 个用例名一条未删** ✓；admission **124（未新增用例）** ✓、handoff **64（未动）** ✓。
⑦ **生产四源与 helper 字节未动** ✓（SHA 与上一轮逐件相同 ✓）；8 pins 全符 ✓；
旧捕获（018/019/020 的 24 件、021 的 18 件）原样保留 ✓；022 的 6 件六件套由 MAIN 的 022 票产出、
本票未动 ✓；**未做任何 Git 变更** ✓；HEAD 仍 `d23cd25` ✓、仍**恰 7 个 modified** ✓。
⑧ **未执行清单**：**没有跑过任何测试 / CLI / checker 自检 / helper / FS 能力 / 服务 / 产品 / R6** ✓
—— 红绿与退出码**仍然未知** ✓，**不签 L1/L2/L3/L4、不签任何 PASS、不自签独立外审** ✓。
⑨ **真正的 OPEN（组五）**：首次无 authority 的 `status` 在 022 里 **code=2**，而该断言**只捕获退出码**、
payload 被用例自己的 `redirect_stdout` 吞掉 ⇒ **日志无拒绝理由** ✓；本轮**静态逐层追踪**
（`load_release`→`validate_release`→`checked_authority_root`→`classify_authority`→
`read_authority_state_with_digest`→`observe_epoch`）后，**该路径静态读下来应返回 0**，
而能拒绝的三层又被**同一 fixture 同一 release 的 `run` 路径**逐字调用且通过 ⇒ **矛盾**，
**无法从当前源码定性** ✓；另注 `main` 的 `except Exception` **同样返回 2** ⇒ code=2 未必是 AdmissionError ✓。
处理：**不把 code 0 放宽、不删此例、不靠建坏状态取成功** ✓；只**给该 code 断言附 payload**
（023 会直接打印理由）并补**合同正控**（`state=None`、`state_admission=UNKNOWN`、`admission=UNKNOWN`、
status **不创建** state/journal/锁）✓，**保留“release 精确读一次”** ✓；**未改生产、未改预期** ✓。

2026-11-28（**MAIN 指出直接根因后的窄票**，Task `task_f16e68d476cf` / Dispatch `ctx_97f413338bda`，
WRITE_ONLY 仅 `tests/process/test_delivery_admission.py` 与必要两份 OWN 报告）：
① **根因（源码逐字核实）**：`mock.patch.object(Path, "read_bytes", counting_read_bytes)` 把**普通函数**
放进类属性 ⇒ `path.read_bytes()` 的**首参就是那个 Path** ⇒ 回调里的 `self` **不是 TestCase** ⇒
`self.release_path` ⇒ **`AttributeError`** ⇒ 从 `load_release` 冒出来 ⇒ 被 `main` 的
`except Exception` 兜底 ⇒ **返回 `EXIT_REJECTED`（2）** ⇒ **与 022 实录 code=2 吻合** ✓；
**生产侧无缺陷**（一次读取 / 锚定门容忍缺级 / `classify`⇒`absent` / 状态读⇒`(None,None)` /
`observe_epoch(None)` / 末尾 absent→present 不触发 ⇒ 该合法首次只读调用本应**报 UNKNOWN 并返回 0**）✓；
上一轮的盲点是**只走生产路径、没看被 patch 回调的参数绑定**，且 `main` 的 `except Exception`
**同样返回 2** ⇒ 退出码不足以定性 ✓。
② **修正（只在探针）**：**外层捕获 `expected_release_path`** ✓、回调首参改名 **`path_obj`** ✓、
比较 `str(path_obj)` 与外层路径 ✓、调用 `real_read_bytes(path_obj, ...)` ✓；
**保留**读一次 ✓、`code == 0`（未放宽）✓、首次无权威 **UNKNOWN 合同正控** ✓、**零写入断言** ✓、
**payload 诊断** ✓；**没有删任何要求** ✓；**生产四源一字未改** ⇒ **不必改 status 容忍规则、
不必额外诊断运行** ✓。
③ **同类 fixture 错误的静态排查**：对 admission / handoff / helper 三个测试源做两层扫描 ——
(1) 嵌套回调（及 lambda）首参遮蔽 `self` 时，经该名字访问的属性与“**只有 TestCase 才有的属性**”求交
⇒ **修复后交数 0** ✓；(2) 该名字当 Path 用时，其成员是否越出 `pathlib.Path` ⇒
**三文件共 10 个此类回调全部只用 Path 成员** ✓；扫描器**用合成样例自检过**（能同时报出嵌套函数与
lambda 两种遮蔽）✓ ⇒ **本处是唯一的同类错误** ✓；**未顺手改写其它测试或生产** ✓。
④ **计数与摘要**：admission `1f79b956e88088efb4b12713d9a916734808c9920e6613d537cdae18d39ef9b0`（4000 行、
**124** 个用例，**未新增**）、run-delivery `6f036620…d3e886`、check-delivery-spec `7a2b4a9e…a2420021`、
handoff `21e85842…840c8a8`、helper `292d8615…c140da326`（**四源与 helper 字节未动** ✓）；
**原 94 与 44 个用例名一条未删** ✓；HEAD 仍 `d23cd25` ✓、仍**恰 7 个 modified** ✓、
**022 的 6 件六件套与 018/019/020/021 旧捕获原样保留** ✓、**8 项 pins 全符** ✓。
⑤ **未执行**：**没有跑过任何测试 / CLI / 自检 / helper / FS 能力 / 服务 / 产品 / R6** ✓ ——
红绿与退出码**仍未知** ✓，**不冒称已实测验证该归因** ✓（022 原日志无 payload、本轮未执行）✓，
**不签 L1/L2/L3/L4、不签任何 PASS、不自签独立外审** ✓。
⑥ **本例状态**：**探针已修，实际行为待 023** ✓ —— 不再是“生产行为无法静态定性”的 OPEN ✓；
**未做任何 Git 变更** ✓；下一票由 **MAIN** 发**全新 023** 顺序验证 ✓。

2026-11-28（**023 唯一失败的窄票**，Task `task_5ecba0eb22f2` / Dispatch `ctx_096911fdbf3d`，
WRITE_ONLY 仅 `tests/process/test_delivery_admission.py` 与必要两 OWN 报告）：
① **023 实录（已核，本轮未重跑）**：B1 observer 外码 2、inner exit 1、wait 1、**CLEAN**、
identity_error null、epoch pid/pgid/sid 均 994963、cleanup kind 与 pgid==epoch.pid ✓、
source_changed/source_added 空、**source_pre==source_post（656）**、**protected_pre==protected_post（8）** ✓；
B1 **Ran 124 tests / FAILED (failures=1)** = **123 通过 / 1 failure / 0 errors**
（022 为 113/7/4 ⇒ **11 段红消解 10 段**）✓；end-write 的 argparse usage 噪声已消失 ✓
（残留 3 段 usage 来自“调用者不得注入 shell/argv/cwd”那条有意为之且通过的用例 ✓）；
**B2/B3 按“非零即停”未执行** ✓；023 与 022 原件、018–022 旧捕获全部原样保留 ✓。
② **唯一失败的根因（我写错，不是生产）**：**观察条目**的 `failure` 由
`failed_transaction_observation` → `ordinary_failure(failure_phase, error)`（**不传显式 reason**）生成
⇒ 落到兜底 **`ORDINARY_PUBLISH_FAILED`**；而 **payload 的 `publish_error`** 由 publish 分支的
显式 reason 生成 ⇒ **`ORDINARY_PUBLISH_OUTCOME_UNKNOWN`** ⇒ 前者是**事务故障记录**、
后者是**调用者看到的结果不确定诊断**，**不得混同** ✓；**生产原因码不改** ✓；
我 §36 组四把 payload 的 reason 写到了观察条目上 ⇒ 该断言必然红 ✓。
③ **修正（只在测试侧）**：条目侧 `failure.reason` 精确 **`ORDINARY_PUBLISH_FAILED`** ✓；
**另显式核** payload 侧 `publish_error.reason` 精确 **`ORDINARY_PUBLISH_OUTCOME_UNKNOWN`** ✓
（**不是删断言，而是把两条记录各自钉在自己的字面上** ✓）；
**两处**的 phase/type/message 全精确核 ✓；**事务 action**
（条目顶层 `phase=run-admitted` 与 `observed.committed_action`）✓；
**真实 commit 锚**：条目侧 event_id/sequence/`outcome=PROVEN`/`durability=UNKNOWN` ✓，
payload 侧补 `admitted_event_id`/`admitted_sequence` 与 journal 记录一致 ✓、
`observed.committed_run_id="run-a"` ✓；**两处** clearance 均 `RELEASED` ✓；
重复的 type 断言清理 ✓；**盘面、clearance、payload 已提交事实、后继 status 等原要求全部保留** ✓。
④ **该例后半段尚未实测的断言与生产字段已逐条静态核对** ✓（报告 §38.4 的对照表）✓
—— **这是静态核对、不是行为通过** ✓；同族另两条（barrier_stayed_held / clearance_could_not_be_observed）
在 023 **已实测通过**且**都不断言 `failure.reason`** ⇒ **本例是唯一的同类字面错误** ✓。
⑤ **计数与摘要**：admission `62d30cc891f54a05f0b987caa184cb2c73c37bcb46b05f3cda9526068fb9ff5a`
（4017 行、**124** 个用例，**未新增**）、run-delivery `6f036620…d3e886`、check-delivery-spec `7a2b4a9e…a2420021`、
handoff `21e85842…840c8a8`、helper `292d8615…c140da326`（**四源与 helper 字节未动** ✓）；
**原 94 与 44 个用例名一条未删** ✓；HEAD 仍 `d23cd25` ✓、仍**恰 7 个 modified** ✓、
untracked 12 件 = 022 六件 + 023 六件（**本票未动** ✓）、**8 项 pins 全符** ✓、旧捕获全在 ✓。
⑥ **未执行**：**没有跑过任何测试 / CLI / 自检 / helper / FS 能力 / 服务 / 产品 / R6** ✓
⇒ **两组（124/64）都未对新字节通过** ✓，**不签 L1/L2/L3/L4、不签任何 PASS、不自签独立外审** ✓；
**未做任何 Git 变更** ✓；下一票由 **MAIN** 发**全新 024** 三门顺序验证 ✓（不复用 023 ✓）。

2026-11-28（**024 三项交还的窄票**，Task `task_012398b8c0bf` / Dispatch `ctx_d9d0c161d093`，
WRITE_ONLY：handoff 测试、checker 的**合成 fixture / self_test 代码段**、两 OWN 报告）：
① **024 实录（已核，未重跑）**：**B1 全绿** —— observer 外码 0、inner exit 0、wait 0、**CLEAN**、
**metadata_ok=true**、epoch pid/pgid/sid 均 1006317、cleanup kind 与 pgid==epoch.pid、
**source_pre==source_post（656）**、**protected_pre==protected_post（8）**、
日志 **“Ran 124 tests in 20.129s / OK”**（**124/124**）✓；
**B2 红** —— observer 外码 2、inner exit 1、wait 1、CLEAN、metadata_ok=false（唯一原因是 inner exit 1≠0）、
epoch 1006751、**656/656 与 8/8 不漂移**、日志 **“Ran 64 tests in 19.778s / FAILED (failures=3)”**
（61 通过 / 3 failures / 0 errors）✓；**B3 按“非零即停”未执行** ✓；024/023/022 原件与 018–022 旧捕获全在 ✓。
② **组一（坏 authority）**：`committed_history` **先跑 `check_authority_relations` 再读 journal** ⇒
只改 `committed_head` 而不改顶层 `sequence`/`event_id` 的两种形状**先违反 state 一致性** ⇒
期望的 `REJECTED_JOURNAL_BROKEN` 对它们**不可达** ✓；改为**各自显式映射真实首达层**
（`REJECTED_UNSTABLE_AUTHORITY` + “the committed state does not agree with the committed head”）✓，
并**另立真正 journal 断链的独立形状**（state 自身一致、journal 去掉最后一条 ⇒
**“REJECTED_JOURNAL_BROKEN: the journal does not reach the committed head”**）✓ ⇒
**两类断链各有各的 fixture 与精确诊断** ✓，**没有**放宽成任意拒绝 ✓。
③ **组二（已提交后客户端失败）**：`build_final` 声明**两个必需 slot** 而原例只交了成功槽 ⇒
checker 如实报 `REJECTED_MISSING_REQUIRED_EVIDENCE` ✓；改为**复用完整 two-run 构建**，
第二个 slot 由**注入结束后**的**正常 mock producer run** 产出 ✓ ⇒ **未删合同必需槽位、未放宽
`required_evidence`** ✓；注入**只作用于目标 publish 一次** ✓、**结束后恢复正常**（第二个 run 未被打红）✓；
两 slot 的身份/capture/receipt/终局事件**各属各的 run** ✓，**head 推进后旧成功 run 仍可消费**
（checker 正控 `problems == []` 覆盖）✓，原断言全保留 ✓。
④ **组三（`assertion_not_reached_in_log`）**：负例只改 log 与 result 的 `log_sha256`，
**sidecar 的 `capture_digests` 未随实际字节一致** ⇒ **sidecar 绑定门先触发** ⇒ 目标诊断不可达
（**生产侧**，也是 024 唯一失败）✓；修法是**合成 fixture 内一个** `rebind_runtime_capture(basename, run_id)`，
按 checker 读序把**实际六件摘要 → sidecar 及其摘要 → credential 及其摘要 → receipt 及其摘要 →
对应 terminal/admitted 声明**逐层重绑 ✓ ⇒ **唯一语义错误就是目标断言缺失** ✓；
**原负例名称与精确目标保留**（不是摘要失败）✓、注释写明这是**保持上层有效前置的合成构造**、
**只被两个负例显式调用**（不全局自动修复任何 mutation ⇒ 独立的摘要不匹配负例仍按自己的理由被拒）✓、
**正控成立** ✓、**不改 runtime 校验器** ✓ ⇒ **真实 producer 仍不能发布不合格日志** ✓。
⑤ **组四（30 个 label 的静态可达性）**：024 的 self_test 停在**第 20 个** ⇒ **前 19 个已实测通过**、
**后 10 个从未执行** ⇒ 本轮逐个静态核对（报告 §39.5 的表）✓ ⇒ **10 个里有 3 个曾不可达**：
`assertion_not_reached_in_log`（重绑）、`credential_cleanup_source_differs`（重绑，否则 receipt 的
credential 摘要先炸）、`the_committed_head_names_no_event`（**state 的 event_id 一并置空**，
否则 state 自相矛盾先被拒）⇒ 三者已修 ✓；其余 7 个**静态可达** ✓；
**30 个 label 一条未删、顺序未变、未 skip、未降成任意 problems** ✓（AST 比对 ✓）。
⑥ **计数与摘要**：checker `48a51a106dcaa9b0dd3ddba078ec6ac0398fb4caaa4f16ffca331135691e9483`（2711 行）、
handoff 测试 `6cecbf838a822809ccb74a7c167ff18b1331143653da1ec28665ab8f03f78852`（2406 行、**64** 用例，
**未新增**）、admission `62d30cc8…9ff5a`（**124**、未动）、run-delivery `6f036620…d3e886`、
helper `292d8615…c140da326`（**四源与 helper 中未动的三个字节未动** ✓）；
**原 94 与 44 个用例名一条未删** ✓；HEAD 仍 `d23cd25` ✓、仍**恰 7 个 modified** ✓、
untracked 24 件 = 022/023/024 各组六件（本票未动 ✓）、**8 项 pins 全符** ✓、旧捕获全在 ✓。
⑦ **未执行**：**没有跑过任何测试 / CLI / 自检 / helper / FS 能力 / 服务 / 产品 / R6** ✓
⇒ **两组都未对新字节通过** ✓，**不签 L1/L2/L3/L4、不签任何 PASS、不自签独立外审** ✓；
**未做任何 Git 变更** ✓；下一票由 **MAIN** 发**全新 025** 三门顺序验证 ✓（不复用 024 ✓）。

## 2. 最近一次真实运行（红）与根因

- **bootstrap-007 B1（最新一次真实运行，红）**：`Ran 35 tests in 3.296s` →
  `FAILED (failures=1)`，**34 通过 / 1 失败**。
  observer exit 2 / inner exit 1 / recorder wait 1 / resource CLEAN / `source_changed: []` /
  `source_added: []`。唯一失败 `test_proc0_16_a_pending_audit_is_never_cleared_by_a_later_event`
  （第 1006 行 `len(self.fake.calls)` 断言 1、实际 0）。**B2、B3 NOT_RUN**。
  原件与 sidecar 全部保留未改（`proc0-l1-admission-007.*`；sidecar
  `var/process-admission/proc0-l1-20261120/bootstrap/proc0-l1-007-b1.json`，
  SHA `2b6afd035de88c060dd6a95a1c29d002ed739fde62b5c4c47403dcf159dd28b6`）。
- **bootstrap-006 B1（红）**：`Ran 31 tests in 20.350s` →
  `FAILED (failures=18, errors=7)`，**通过 6 个**
  （`test_all_sixteen_cases_have_a_direct_mapping`、
  `test_proc0_01_unknown_command_and_bad_release_are_refused`、
  `test_proc0_01_the_caller_cannot_inject_a_shell_or_a_raw_argv`、
  `test_proc0_06_a_missing_wrapper_epoch_never_spawns`、
  `test_proc0_07_status_never_claims_the_epoch_is_gone`、
  `test_the_runner_declares_no_signal_fork_or_reaper_api`）。
  observer exit 2 / inner exit 1 / recorder wait 1 / resource CLEAN / `source_changed: []` /
  `source_added: []`。**B2、B3 NOT_RUN**（按 failure_policy 立即停）。
  原件与 sidecar 全部保留未改（`proc0-l1-admission-006.*`；
  sidecar `var/process-admission/proc0-l1-20261120/bootstrap/proc0-l1-006-b1.json`，
  SHA `bf0cac3d4631dee037be580d77974a05d677104c53aef0a0cdad9da0b1601741`）。
- **bootstrap-005 B1（前一次，红）**：`Ran 30 tests in 20.199s` → `FAILED (failures=19, errors=7)`，
  **通过 4 个**。inner exit 1 / recorder wait 1 / observer exit 2 / resource CLEAN /
  `source_changed: []` / `source_added: []`。**B2、B3 NOT_RUN。**
- **根因（005）**（MAIN `MAIN_FAILED_CAPTURE_VERIFICATION.json` 与原始 `.txt` 一致）：票面 `state_root`
  按合同 rev4 §7 在 `<project>/var/process-admission/...`，而两个**生产**工具的
  `PROJECT_ARTEFACT_DIRNAME` 少了 `var`，期望前缀算成 `<project>/process-admission`，
  于是**每张票在 spawn 前就被 `RELEASE_STATE_ROOT_OUTSIDE_PROJECT_ARTEFACTS` 拒绝**；
  fixture 侧本来就是带 `var` 的形状。该根因**掩盖了深层分支**，
  **不得据此声称 epoch/wait/pending/slot/竞争/终局提交等分支已跑过或已通过**。
- **根因（006）**：var 根修好后暴露**下一层缺陷**——首个真实理由是 **`GENERATION_MISMATCH`**：
  `initial_state()` 把 generation 写死 0，而全新项目上 `command_run` 以 `allow_initial=True`
  放行（未采纳本票 SHA/owner/generation），紧接着的 generation 校验必然失败，
  **任何全新项目的首次 run 都起不来**；另有通用 `admission == "BLOCKED"` 遮蔽了
  RUN_SLOT_BUSY / UNKNOWN_RESOURCE / WRITE_LEASE_HOLDS_NO_RUN 三条具体拒绝，
  以及 `commit_event` 的 slot 身份校验把已终局 slot 当在飞（第二次 run 必被
  `SLOT_IDENTITY_MISMATCH` 拒）。三处均已按 MAIN 的 repair-003 裁决修掉（细节见
  `OWN_L2_REPAIR_REPORT.md` §8）。
- **repair-002 的修复已在当前 HEAD `8f309a5`**：两个生产工具改为
  `PROJECT_ARTEFACT_DIRNAME = ("var", "process-admission")`（配 `Path.joinpath(*...)`），
  并新增 3 条 direct 回归
  （`test_proc0_02_the_artefact_root_must_be_the_project_var_area`、
  `test_the_chain_uses_the_project_var_area_and_no_second_authority`、
  `test_a_stage_ticket_without_the_var_component_is_refused`）；其余 46 个 test 方法未改。
- **repair-003 的修复在工作区（未提交）**：首次绑定只允许在权威真实不存在时于同一短锁 STARTING
  提交中采纳本票 SHA/owner/generation；预检三态（absent/present/unknown）与事务结果必须一致；
  既有 state（含 `bound=None`）一律不洗白；通用 BLOCKED 检查不再遮蔽具体拒绝；
  `commit_event` 的 slot 身份校验只对在飞 slot 生效；新增 4 条直接反例。
  **repair-003 已被 bootstrap-007 实测**：34/35 绿，唯一失败是既有测试的注入点问题（见下）。
- **repair-004 的修复在工作区（未提交，只改测试）**：注入改为绑定真实 `pending_event.action` 与目标文件
  （state.json 的 finalize / journal.jsonl 的追加），真实 `commit_event` 照常运行；
  原故障点保留为独立反例（STARTING 未提交 → 零 spawn / 无 wait / pending 保留），
  原名留给真正的 post-spawn 责任测试，并补齐 L2-07 的 RUNNING / terminal / cancel 三处 journal 失败。
- **repair-005 的修复在工作区（未提交）**：`commit_event` 的 pending 阶段落盘一律
  `BLOCKED / AUDIT_INCOMPLETE`，只有 journal 与最终落盘都成功后，最终那次写才发布原目标 admission；
  `status` 的有效 admission 在 pending 时 fail closed（原始事实留在 `state_admission` /
  `pending_audit`）；四条故障用例增加落盘/有效 status 非 READY 断言，成功对照证明完整提交后 READY；
  cancel 用例的 child 更正为 **FakeRecorder 的 mock child**（真实线程调用生产 command_run），
  wait 改用计数，线程用 exact join，线程未知不称 CLEAN。
- **repair-006 的修复在工作区（未提交）**：`run-terminal` 先以 **BLOCKED**（资格通过时
  `blocked_reason=RECEIPT_PENDING`）持久化真实终局事实 → 按 rev4 §7.5 的原顺序写**不可覆盖**的
  receipt（仍绑定已提交的 run-terminal event/sequence）→ receipt 成功后**在新的同一 authority 短事务**
  里以 `run-admitted` 动作发布原目标准入；该事务重读并核 release/owner/generation/run、
  原 terminal event/sequence、receipt 实际摘要、无 pending/在途变化，**不覆盖中间事件**；
  失败保持 BLOCKED、不补写自清、不重复 wait、不删除已提交的 terminal/receipt。
  payload 的 `terminal_event_id`/`terminal_sequence` **仍指原 run-terminal**（发布事件另用
  `admitted_event_id`/`admitted_sequence`/`publish_error` 暴露）。新增四条直接反例。
  **checker/fixture 不需要改**（checker 按 event_id 在 journal 里找事件，不要求它是最后一条，也不读 admission）。
- **repair-006 静态自查闭环（S006-01/02/03）**：公共 helper 不再无条件断言 pending 为真
  （只断言非 READY 并让 status 与真实 state 的 pending 对照），各故障用例各自明确 pending 应为真或为假；
  补上「发布事务**内部** journal 失败」层（真实 commit_event 照常运行，只替换写与追加 primitive），
  入口拒绝层保留并改名标明层级；`_write_receipt` 改为真正独占创建
  （`O_CREAT|O_EXCL` + write/flush/fsync，失败部分文件保留并阻塞，绝不删除再重写），
  并补两条 pure/mock 反例（首次成功/再次被拒且字节不变；fsync 失败非成功、文件保留并阻塞）。
  既有 receipt 失败用例未删，只把注入点改到实际 primitive。
- **repair-007 的修复在工作区（未提交，只改 admission 测试）**：bootstrap-008 的 B1 是 **44/45 绿**，
  唯一失败是**我的测试时序缺陷**——cancel 用例轮询到 `slot.phase == "RUNNING"` 就发 request-cancel，
  但 run-running 提交的最终 state 落盘**在 authority 短锁事务之内**，`AuthorityLock.__exit__` 之后才
  unlink 锁文件 ⇒ 取消撞上 `LOCK_HELD_UNRECOGNISED`（既有且合同一致的行为，不是生产缺陷）。
  改法：在 `counting_popen` 的 `counted` wait 里加独立 `wait_entered` Event（先计数 → set event →
  再调原 wait）；主测试有界等待该 event，再核实际 RUNNING、pending false、**锁文件不存在**、
  fake.calls == 1，然后**只发一次** request-cancel。生产锁语义**一字未改**。
- **repair-008 的修复在工作区（未提交，合并票）**：① checker 的 `write_runtime_extras` 补上显式
  `stage_sha` 形参（两个调用点传与 `write_sidecar` 同值 `digest(l3_path)`），消除 10 个 error 的共同根因，
  **checker 判断逻辑一行未放宽**；② runner 明确记账 `identity_persist.persisted`
  （只有真实 run-running 提交返回才 true；AdmissionError 与裸 OSError 均 false 并保留原 reason / `RAW_` 类型名，
  `identity_persist_error` 兼容保留），持久化失败 ⇒ resource UNKNOWN + metadata 无效 + state/status BLOCKED
  （判定放在组扫描之后，空 group 观察盖不回 CLEAN）⇒ **不发 `run-admitted`**、receipt 不伪称资格通过；
  ③ handoff 两条用例：有效控制补齐 SUCCESS+EXPECTED_FAILURE 两个 slot，非法 root 改为**一致引用**坏 root stage
  使检查真正触达 root 理由，替票负例另立一条；④ admission 新增 B 的 structured/raw 两条直接负例与成功对照断言。
- **repair-009 的修复在工作区（未提交，只改 checker）**：bootstrap-010 的 B1 **绿**（47 例 OK），
  B2 只剩 **1 条**（19 例 / 1 fail / 18 过）——checker 自检负例 `sidecar_inner_differs_from_originals`
  （repair-001 新加、从未绿过）暴露了 checker **缺一条判定**：BOOTSTRAP 层 sidecar 没有与原件 capture
  闭合。现把已验证的 `capture_result` 显式传进 `check_sidecar`：**所有层** sidecar 的严格整数 inner 必须
  等于原件真实 inner（原件无效/缺 inner 报明确问题，不被缺省值洗白）；outer 必须遵守编码
  （`outer == inner & 255`）**并与同 sidecar cleanup 的实测 wait 事实 `waited_returncode` 一致**
  （缺该事实报独立问题，不与 inner 问题混形；outer 不得仅由 expected exit 伪造）。
  相邻同类遗漏同票最小修订：凭据 `cleanup.source` 与 sidecar `cleanup_source` 的逐字段比对补上
  `waited_returncode`（凭据的 wait 事实此前未与 sidecar 闭合）。
  另做了符号作用域扫描（symtable）与调用形状扫描（AST）：四个文件**无未定义全局引用**，
  checker/runner **每处本地调用都与签名一致**；既有负例与全部自检**未改预期**。
- **当前 source5 已被 bootstrap-011 跑过且三门全绿**：B1 `Ran 47 tests` → OK、B2 `Ran 19 tests` → OK、
  B3 自检 `negative_branches` 25 且 `business_acceptance` false；**三门 observer/inner/recorder 全 0、
  resource 全 CLEAN、六原件齐全、零输入漂移**（原件与 sidecar 路径与摘要见报告 §16）。
  **这只是 L1（pure/mock）的实际结果**，不构成 L2/L3/R6/产品或业务验收结论，我不自签。
  不是本表这一版（repair-004 改了测试文件，repair-005/006 又改了实现与测试）。

## 3. 三条 bootstrap 门（本轮未运行，等新票）

| 门 | 内层命令（cwd = `/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`） | 期望 inner exit | 覆盖 |
|---|---|---:|---|
| B1 | `/usr/bin/python3.12 -I -S -B tests/process/test_delivery_admission.py` | 0 | runner 生命周期、epoch、authority、竞争、pending、slot 授权 |
| B2 | `/usr/bin/python3.12 -I -S -B tests/process/test_delivery_handoff.py` | 0 | checker metadata、零读取纪律、真实 producer→checker 链、helper barrier |
| B3 | `/usr/bin/python3.12 -I -S -B tools/check-delivery-spec.py --self-test` | 0 | checker 自身 25+ 负例分支与正例恢复 |

三门**至今一次都没有全绿过**；上表只是"应跑什么"的清单，不是结果。

## 4. 运行时口径（MAIN 出票时需要知道）

- **唯一 project authority**：`<project_root>/var/process-admission/authority/`
  （`state.json` / `lock` / `journal.jsonl`）。票面 `state_root` 只是**该票的产物根**。
  —— 正是 bootstrap-005 失败的那一处口径，现已由 repair-002 修正。
- **产物固定命名**（checker 按此推导并**先核后读**）：
  - bootstrap 旁证：`<state_root>/bootstrap/<run_id>.json`
  - runtime sidecar：`<state_root>/sidecars/<run_id>.json`
  - 失败凭据：`<state_root>/credentials/<run_id>.json`
  - 终局收据：`<state_root>/receipts/<run_id>.json`
  - 原 capture 六件套：原 recorder 目录下的 `<basename>` + 六 suffix（不挪动、不补造）
- **终局收据**绑定 authority journal 的 terminal `event_id`/`sequence` 与原件摘要、产物 SHA；
  checker 从外部阶段票推导收据与 journal 位置并核该事件确实存在。
- **失败凭据**必须由实际日志证明指定断言确已触发才签 `case_passed`；
  其 `cleanup.source` 必须与**同一 sidecar** 的实测观察逐项相符。
- **`protected_inputs`** 可含 MAIN 精确列出的绝对 pin（固定 Python、MAIN observer）；
  `recorded_source` 仍只允许仓内相对路径。

## 5. 需要 MAIN 做的事

1. 核 §1 的五文件 SHA 与「651 一致 / 5 改动 / protected 8 一致」的口径（相对 bootstrap-017 冻结：
   本轮五个源码全部改动，其余 **651 项 recorded_source 逐件一致** ✓；
   **8 项 protected_inputs 零差异** ✓；012 至 017 的捕获与旧票未改 ✓）。
2. **当前状态**：bootstrap-016 的 B1 已实跑并**绿**（76 例 OK）、**B2 红**（2 failures、0 errors）、
   **B3 NOT_RUN**；已按 `MAIN_RULING_AFTER_BOOTSTRAP_016.md` **同批整修十一条**（逐条映射、未闭合项与
   计数勘误见报告 §26）；源码与报告已冻结，**本轮无任何执行**，
   下一步是 **MAIN 冻结全新 bootstrap-017 并跑 B1→B2→B3**，我**不签**任何阶段结论。
   若 MAIN 仍需新的 bootstrap，请出票：
   - `recorded_source` **按当前 source5 重绑**（656 项，其中 5 项为 §1 的新摘要）；
   - `protected_inputs` **保持不变**（**8 项**，含 `docs/process/proc-0/CONTRACT.md`
     `98ccfe9747d238082eca2bbca4e39733608b412a43e5ee9bed26f8ac320f7201`、
     固定 Python、MAIN observer 等绝对 pin）；
   - 给 B1/B2/B3 的**原 recorder FIRST** 精确票（observer、cwd、argv、期望 inner exit）。
3. 收到票后我才运行这三条命令；运行期输入不变；失败保原 capture；
   **不套 timeout、不后台脱管**；任一非零即停 B2/B3 并把原件与真实数字交回。
4. 三门全绿后，按逐 case + 真实原件/旁证引用交还 L1 候选，等待**独立**源码复审绑定修订后的真实字节；
   **不自签外审**。
5. 修复后若仍红，请以新票给出新根因；我**不会**自行扩大改动面，也不会自行跑测试。
6. repair-004 只改了测试，**未改实现**；报告 §9.5 记了一条如实观察（终局 journal 失败时落盘
   staged state 的 admission 已是 READY，靠 pending_audit 兜底），如需改生产请另出票。

## 6. 诚实的边界

- **当前 source5 一条测试都没跑过**；所有"应为绿"都只是代码候选，红绿以 MAIN 的实录为准。
- 本轮（Task `task_e2f9aafeb027` / Dispatch `ctx_58bfaadb4ea8`，WRITE_ONLY 恰七路径，
  **post021 同根因完整返修**）：11 个 finding 全部**按 §32 的五个闭环实现并配了直接单点用例** ✓，
  但**全部未运行** ⇒ **没有实测依据**；**红绿、计数、退出码一律由 MAIN 的 bootstrap-022 实录决定** ✓；
  本交还**不改变**独立复审 `ctx_d9309bb72ee1` 的 **REQUEST_CHANGES** 裁决 ✓，**不复审、不自签** ✓。
- 本轮（Task `task_5e6e656e1936` / Dispatch `ctx_76213aca2d0c`，WRITE_ONLY 恰七路径，
  **post021 交还 §33.7 的完整性补齐**）：§33.7 第 1/2/3/5/6 项的**实现与直接用例已补齐** ✓，
  第 4 与第 7 项按授权**保留 NOT_RUN** ✓；交还表述已改为
  **“实现及直接测试已补，未实测”** 与**真正的 OPEN** 两分 ✓（报告 §34.8 ✓）；
  **全部未运行** ⇒ **没有实测依据** ✓；**不签任何 PASS、不自签外审** ✓。
- 本轮（Task `task_b2a6caa46227` / Dispatch `ctx_22189498f6a1`，WRITE_ONLY，**020 读取探针粒度修正**）：
  只改了 `tests/process/test_delivery_handoff.py` **一个文件** + 两份 OWN 报告；**其余四源与 020 摘要逐字一致** ✓；
  **未跑任何测试 / CLI / 自检 / helper / R6** ✓；**未原地重跑 020** ✓；**未做 Git** ✓；HEAD 仍 `e85b6a8` ✓；
  相对 020 冻结只有那**一个文件**变化 ✓，其余 655 项逐件一致 ✓，**8 项 protected 零漂移** ✓；
  **24 个未跟踪 capture**（018/019/020 各六件）分开列、原样保留 ✓；
  **本轮改动全部未实测** ✓ —— 通过与否由 MAIN 新发的 **021** 全同源验证决定 ✓；**不签 PASS** ✓。
- 本轮（Task `task_2a0fe91a10b8` / Dispatch `ctx_ddc7e0a6f988`，WRITE_ONLY，**019 四项失败的夹具与同步修正**）：
  只改了 `tests/process/test_delivery_admission.py` **一个文件** + 两份 OWN 报告；**生产四源与 019 摘要逐字一致** ✓；
  **未跑任何测试 / CLI / helper / R6** ✓；**未重跑 019** ✓；**未做 Git** ✓；HEAD 仍 `e85b6a8` ✓；
  相对 019 冻结只有那**一个文件**变化 ✓，其余 655 项逐件一致 ✓，**8 项 protected 零漂移** ✓；
  **12 个未跟踪 capture**（018 六件 + 019 六件）分开列、原样保留 ✓；
  **cancel 用例真实原因仍 UNCONFIRMED** ✓（静态发现见报告 §30.3 ✓）；
  **本轮改动全部未实测** ✓ —— 通过与否由 MAIN 新发的 **020** 全验决定 ✓；**不签 PASS** ✓。
- 本轮（Task `task_e8fff4ec2a13` / Dispatch `ctx_cac4e65d1267`，WRITE_ONLY，**P017-07 普通异常生产闭环**）：
  改了 `tools/run-delivery.py` **与** `tests/process/test_delivery_admission.py` **两个源码** + 两份 OWN 报告；
  **checker / helper / handoff 测试与其余保护源码、合同、pins、recorder、observer、旧票与捕获只读** ✓；
  **未跑任何测试 / CLI / 自检 / helper / FS 能力 / 产品 / R6** ✓；**未做 Git** ✓；HEAD 仍 `e85b6a8` ✓；
  相对 018 冻结只有那两个文件变化 ✓，其余 654 项逐件一致 ✓，**8 项 protected 零漂移** ✓；
  **018 的六件未跟踪 capture 分开列、原样保留** ✓；
  **本轮改动全部未实测** ✓ —— 通过与否由 MAIN 新发的 **019** 全验决定 ✓；**不签 PASS** ✓。
- 本轮（Task `task_757f4abaee41` / Dispatch `ctx_2ed014316e58`，WRITE_ONLY，**018 B1 三项失败的精确返修**）：
  只改了 `tests/process/test_delivery_admission.py` **一个文件** + 两份 OWN 报告；**另外四源与 018 字节完全一致** ✓；
  **未跑任何测试 / CLI / 自检 / helper / FS 能力 / R6** ✓；**未做 Git** ✓；HEAD 仍 `e85b6a8` ✓；
  相对 018 冻结只有那**一个文件**变化 ✓，其余 655 项逐件一致 ✓，**8 项 protected 零漂移** ✓；
  **静态对照结论如实上报**：紧邻的 observation 用例的 `assertRaises` **对当前分支仍准确** ✓，
  但 **观察记录 / 终局提交 / 发布事务 / sidecar-credential 写 / 原件评估** 仍是窄捕获 ⇒ **P017-07 的「全部普通异常」尚未闭合** ✓（本窄票**只报告、未改生产、未删断言** ✓）；
  **不声称任何行为通过** ✓ —— 本轮三处改动**全部未实测** ✓，通过与否由 MAIN 新发的 019 全验决定 ✓。
- 本轮（Task `task_ad3c64bf5b40` / Dispatch `ctx_c194ac8c6c19`，WRITE_ONLY，延续 `l2-review-post017/MAIN_REPAIR_RELEASE.md`）：按 `MAIN_REPAIR_COMPLETENESS.md` **同批补齐报告 §26.7 自列的五个缺口**
  （目录 fd close 的直接用例 + fsync 失败对照、坏 journal 与矛盾 slot 的零下游读取探针、原 BOOTSTRAP observation 的
  历史 final 引用纯 fixture、两件彼此相等但与真实字节不符的反例、未命中失败断言不得发布），并补上生产侧
  「**必需断言未命中 ⇒ 该 run 永不发布**」这条义务 ✓；**事实归属已更正**（基线 `e85b6a8`、执行票 `l2-review-post017/MAIN_REPAIR_RELEASE.md`、**017 才是历史全绿**、016 的 B2 曾失败、下一票由 MAIN 另发）✓；
  **原 76 条 L1 与 28 条 B2 用例名一条未删** ✓（AST：76 → **88**、28 → **43** ✓）；
  **未跑任何测试 / CLI / checker 自检 / helper / FS 能力 / 产品 / R6** ✓；**未做任何 Git 变更** ✓；
  HEAD 仍 `e85b6a8` ✓，工作区是那 **7 个** dirty 文件 ✓；相对 `e85b6a8` 只有**允许的 7 条路径** dirty ✓，
  **651 项保护源码 + 8 项 protected 零漂移** ✓；012 至 017 的捕获与旧票**逐字保留** ✓；
  **本轮没有任何被审进程被启动** ✓；**不自签任何阶段结论** ✓，通过与否由 MAIN 另发的新票全验决定 ✓。
- 本轮（Task `task_1fa700f3d627` / Dispatch `ctx_eb42ae2d5da6`，WRITE_ONLY）：改了**全部五个源码** + 两份 OWN 报告；**原 76 条 L1 与 28 条 B2 用例名一条未删**（AST 比对：76 → **86**、28 → **36** ✓）；
  **未跑任何测试 / CLI / checker 自检 / helper / FS 能力 / 产品 / R6**；
  **未做任何 Git 变更**（未 reset、未 stash、未 commit、未 push）；HEAD 仍 `e85b6a8`（**不是** `bb1e533` ✓），
  工作区是那 **7 个** dirty 文件 ✓；
  相对 `e85b6a8`（017 冻结的字节）：656 项里**只有这 5 个源码**变化，其余 **651 项逐件一致** ✓，**8 项 protected 零差异** ✓；
  **未闭合项如实列在报告 §26.7** ✓（不静默略过）；
  **历史同源全绿的是 017**（76/28 全绿 ✓），而 **016 的 B2 曾失败** ✓ ——
  源码已变不冒充当前通过 ✓；**下一票与唯一捕获名由 MAIN 另发** ✓（017 已用 ✓，绝不重建或复用 017 ✓）。
- 本轮（Task `task_1fba13a940de` / Dispatch `ctx_2feb77b619f8`，WRITE_ONLY）：只改了
  `tests/process/test_delivery_handoff.py` **一个文件** + 两份 OWN 报告；
  **生产 checker 与已过的 runner 一行未改** ✓；**原 28 个测试名逐名保留** ✓；
  **未跑任何测试 / CLI / checker 自检 / helper / FS 能力 / 产品 / R6**；
  **未做任何 Git 变更**（未 reset、未 stash、未 commit、未 push）；HEAD 仍 `bb1e533`，
  工作区仍是那 **7 个** dirty 文件 ✓。
  本轮改的三处 fixture / 断言（合法 journal 的 receipt 负例、逐字段精确诊断、矩阵独立性）
  **全部未运行** ⇒ **没有实测依据**；**016 的 B1 绿只作历史同源证据**，源码已变不可冒充当前通过 ✓；
  **通过与否由 MAIN 的 bootstrap-017 全验决定** ✓。
- 本轮（Task `task_52ce8449a0b3` / Dispatch `ctx_13b5d223b500`，WRITE_ONLY）：只改了原五源中的 **3 个文件**
  （checker、handoff 测试、helper）+ 两份 OWN 报告；**已通过 015 B1 的 runner 与 admission 测试未改** ✓；
  **未跑任何测试 / CLI / checker 自检 / helper / FS 能力 / 产品 / R6**；
  **未做任何 Git 变更**（未 reset、未 stash、未 commit、未 push）；HEAD 仍 `bb1e533`，
  工作区仍是那 **7 个** dirty 文件 ✓。
  本轮的三处改动（局部名重命名、七个用例的类移动、helper 名称 profile）**全部未运行** ⇒ **没有实测依据**；
  只做了一次**纯标准库 `re` 的 profile 语义核对**（不加载任何产品 / 测试 / helper 代码）。
  **015 的 B1 只作历史同源证据**：源码已变，**不能冒充当前 B1 通过** ✓；**通过与否由 MAIN 的 bootstrap-016 全验决定** ✓。
- 本轮（Task `task_26d2e888f472` / Dispatch `ctx_2e28858778fc`，WRITE_ONLY）：只改了原五源中的 **2 个文件**
  （`tools/run-delivery.py`、`tests/process/test_delivery_admission.py`）+ 两份 OWN 报告；
  **未跑任何测试 / CLI / checker 自检 / helper / FS 能力 / 产品**；**未做任何 Git 变更**
  （未 reset、未 stash、未 commit、未 push）；HEAD 仍 `bb1e533`，工作区仍是那 **7 个** dirty 文件 ✓。
  本轮新增的四条 OWN_LOCK_BINDING 直接正反例与故障 fd 清理用例**全部未运行** ⇒ **没有实测依据**，
  只能说"实现与断言按合同逐条对齐且静态自洽"；**通过与否由 MAIN 的 bootstrap-015 全验决定** ✓。
- **L2 裁决仍是 REQUEST_CHANGES**（L2-01..09），本交还不改变该裁决，**不复审、不自签**。
- **L3 的真实双客户争抢、在途取消、真实 helper、真实 inner/outer 退出码、wrapper 死亡注入**
  全部 NOT_RUN，仍需 MAIN 另票。
- **R6 的 8 条源码仍未写**；PROC-0、R6、N1N2、V1 各自原门状态不变。
- 工具仍只是**合作式流程门**：不宣称 OS 隔离，不宣称完整 fork 历史，不防同用户任意改文件。
- 本轮**没有做任何 Git 提交**；工作区被改的只有 repair-003 与 repair-004 允许的四个路径
  （`tools/run-delivery.py`、`tests/process/test_delivery_admission.py` 与这两个 OWN 报告），
  HEAD 仍 `8f309a5`。
- repair-004 **只做了静态核验**（`ast.parse`）：**没有跑任何测试、没有跑受审 CLI / checker 自检 /
  helper**，因此「四条新反例会绿」**没有实测依据**；只能说断言与源码逐条对齐过。
- repair-005 同样**只做了静态核验**：pending 阶段不发布 READY、status fail closed 这两条**没有实测证据**。
- repair-006 也**只做了静态核验**：新的发布事务、静态自查补的反例与 receipt 独占创建
  **都没有实测证据**；并发同路径的 receipt 语义现在由 `O_EXCL` 原子性保证（失败部分文件保留并阻塞）。
- repair-005 的报告里有一处**只读列出的未改关联路径**：receipt 写失败仍会让落盘权威停在 READY
  （`_write_receipt` → 终局提交 → `admitted` 计算三处，详见报告 §10.3）；处理建议已给出但**未实现**，
  等你出票，我没有静默另起协议。
- repair-003 **只做了静态核验**（`ast.parse` + AST 抽出的拒绝顺序表）：**没有跑任何测试、
  没有跑受审 CLI / checker 自检 / helper**，因此**不能**说这三处缺陷已经修好，
  只能说「实现已改、语法与拒绝顺序已静态核对」。
- bootstrap-006 暴露的三个缺陷是 repair-001 引入、被更早失败遮蔽的；
  修掉它们之后**是否还有更深层缺陷，本次无法判定**——只有 007 的实录能回答。
