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
| `tools/run-delivery.py` | `fe497dbeaeab91583966c4962cf3d4f45d744221155fa89c30b17e007587ea5f` | 4531（**post021 返修 + 完整性补齐** ✓，**恢复后本轮未动** ✓） |
| `tools/check-delivery-spec.py` | `faf9b37013916263e5da75a8abe5f4180cd3c739f289cb5c8b25e90ed888170a` | 2910（**post021 返修 + 完整性补齐** ✓；**024 后本轮只改合成 fixture / self_test 代码段** ✓，实际 check/consumer 函数未动 ✓） |
| `tests/process/test_delivery_admission.py` | `fffe2ba1bc11a48631c6ebe90dbd8a26c68d17f7d8adb33b94e86f3b55ba7dd9` | 4352（**133** 个用例，124 → 133 ✓；**本轮（`task_730ee7a82d01`）把“祖先链接”用例接到 runner seam 并加正控，另给“链接 state”用例加正控；未新增/未删除用例** ✓） |
| `tests/process/test_delivery_handoff.py` | `a77ec1c72c8a9b5269ff78899e0cb46df365bbee7725104e3b2125a8fcfac5c0` | 2641（**71** 个用例，64 → 71 ✓；**本轮（`task_730ee7a82d01`）第一次真正把 probe 接到 `checker.read_descriptor_bytes`** ✓；未新增/未删除用例 ✓） |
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

2026-11-28（**post025 的独占实施票**，Task `task_d718a0e6e0a6` / Dispatch `ctx_838bd74e03d4`，
WRITE_ONLY 恰七路径，起点 `c4942c1b0230e6eee048527a4f4ad653af09ee38`，开始时工作区 clean）：
① **闭环一（01/08）**：runner 新增 `new_commit_proof()` 的**最小内存载体**（本次调用持有，
不是第二权威、不是全局缓存）、`commit_event(..., proof=None)` 在事务真正完成时用
`fill_commit_proof` 写入事实、`original_commit_proof(error, proof)` 只从载体或错误 detail 取原证明、
`failed_transaction_observation(..., proof=None)` **不再用读回升级 outcome**、
`observed_authority` 增加 `publication_state`（拟提交态 ⇒ `STAGED`）、
终局与发布的锚**只**来自原事务证明且要求可见状态非 pending、slot 为 COMMITTED 且同 run
⇒ **原 terminal head 不能再充当 `admitted_event_id`** ✓；RUNNING 观察失败的兜底**保留原提交事实**
（只追加 `observation_error`）✓、`scan_group_members` 的 **OSError 分支**补上 errno 与阶段诊断 ✓。
② **闭环二（02）**：新增 `confirm_authority_chain(project_root, authority)`，**进入预约之前**把链上
每一级重新同步确认，失败即 `AUTHORITY_DIRECTORY_CLEANUP_BLOCKED` ⇒ **零预约、零 Popen** ✓；
`AuthorityLock._abandon` 改为**按锁的真实身份**判 clearance（gone⇒RELEASED / ours⇒HELD /
不可观察或已被替换⇒UNKNOWN）并**保留 close/unlink 诊断** ✓。
③ **闭环三（03/04/06）**：checker 的 `read_run_credential` 增加 run/command/capture 身份与
`cleanup.verified` 核对 ✓、`check_evidence` 增加 **credential.cleanup.source 必须等于
sidecar.cleanup_source** ✓、`check_sidecar` 增加 wrapper epoch 的严格类型 ✓；
`check_authority_relations` 对 state.sequence 与 head.sequence 要求**严格整数**（非整数即拒）✓；
runner 的 `_require_only_same_anchor_events` 增加 late event 的 **terminal_sequence 与 run_id** 核对 ✓。
④ **闭环五（05）**：checker 的 `check` 在 **case 头**被拒时 `continue` **跳过该 case 的证据** ✓；
`check_evidence` 在 **credential 读取失败**时**不再调用 `check_terminal_receipt`** ✓。
⑤ **新增直接反例**：admission **+5**（拟发布态不披露锚、未证明的提交不被读回升级、扫描 OSError 诊断、
late cancel 不属于本 terminal 时发布被拒、遗留目录在预约前被重新证明；并在既有的 RUNNING 观察用例上
加“原提交事实被保留”的断言）✓；handoff **+4**（case 头被拒不读证据、credential 非对象不读 receipt、
权威 sequence 非整数被拒、credential cleanup 与 sidecar 不符被拒）✓；
`commit_event` 新增可选 `proof` ⇒ **15 处测试桩同步更新并转发载体** ✓。
⑥ **四项残余明确 OPEN（不假装闭合）**：**P025-07 整项未实现**（受约束打开与“验证后换路径”窗口，
含纯/mock 的精确模拟，给出单一读取 helper 的最小方案）；**P025-03 剩余字段**（identity_verified 必须为真、
receipt 的派生 sidecar/credential 路径、admission 所记 receipt 路径）；**P025-06 的 runner 侧**
（pending_event 的 id/sequence 关系、terminal.sequence/id 与 journal 终局的关联）；
**P025-02 的遗留锁身份**（补证只覆盖目录链，未覆盖遗留锁文件身份）✓。
⑦ **计数与摘要**：runner `2b2e69186b08d1dddb54cb0cee59ab0af46716b705e838e8c35b0cda75dac002`（4298 行）、
checker `6f35f75ae5f6de04fc3ad9e160eb30769f4208a8c98bec4af410a59fe29c2dea`（2758 行）、
admission `56c167f5875e5bbdd7367c30a178e985c2391bdec1862ba2657476ed0637807b`（4215 行、**129** 用例）、
handoff `00bbbeea637653bc09fc15f48526a6acad7dbdedcc120b9c088230de8c287ac1`（2499 行、**68** 用例）、
helper `292d8615…c140da326`（**未动**）；原 94 与 44 个名字一条未删 ✓、self_test 的 30 个 label 一条未删且顺序未变 ✓；
HEAD 仍 `c4942c1` ✓、**4 个 modified**（+2 报告 ⇒ 6 个）✓、**无未跟踪文件** ✓、**8 项 pins 全符** ✓、
旧捕获 018–025 原样保留 ✓；**未做 Git 变更** ✓。
⑧ **未执行**：**没有跑过任何测试 / CLI / 自检 / helper / FS 能力 / 服务 / 产品 / R6** ✓
⇒ **129/68 两组都未对新字节通过** ✓，**不签 L1/L2/L3/L4、不签任何 PASS、不自签独立外审** ✓；
下一票由 **MAIN** 发**全新 026** 同源验证后再独立复审 ✓。

2026-11-28（**完成原票遗漏项的续做票**，Task `task_a379859a9a14` / Dispatch `ctx_bf081218d795`，
WRITE_ONLY 七路径，同 W 与 HEAD `c4942c1b0230e6eee048527a4f4ad653af09ee38`，保留 6 dirty）：
① **P025-07 的可实现读取方案已写完并接线**（不以“平台未授权实跑”为由跳过代码）：两个工具**各自在自己的文件内**
实现**同一语义**的最小受约束读取 helper（**不新建共享文件、不建第二状态权威**）——
从文件系统根起逐级 `O_RDONLY|O_DIRECTORY|O_NOFOLLOW` + `dir_fd` 相对 open 并 `fstat` 核目录身份，
末端 `O_NOFOLLOW` + `fstat` 核普通文件，**每个句柄关闭一次且关闭错误保留**，**无原语即显式拒绝**；
**派生文件锚定项目根**、**release 显式绝对 pin 用同一纪律但不要求住在项目内**；
**release/state/journal/recorder/六后缀/sidecar/credential/receipt/runner 的日志断言与摘要消费全部接线**，
**旧的未受约束读取路径不再保留** ✓；日志的**摘要与断言文本消费同一 buffer**，
发布摘要复用**评估已证明的摘要**（`capture_digests(known=…)`）⇒ **不再 hash A、读 B 断言、再摘要 C** ✓。
② **直接模拟/纯 fixture 测试**：`test_a_recorder_behind_a_link_is_not_the_recorder_of_this_project`（admission）、
`test_a_recorder_behind_a_link_is_refused_by_the_checker`（handoff）、
`test_a_state_that_is_replaced_after_its_check_is_refused`（检查后、打开前换成链接 ⇒ **目标内容零读取**）、
既有整链与**精确绝对 pin** 用例作正控 ✓；既有四类内容 probe **保留**（helper 改用受检 fd 的 read 后
正控仍能感知四类证据）✓，**“访问前已拒”与“内容已读”分层明确** ✓。
③ **P025-03 剩余字段**：runtime sidecar 的 **identity_verified 必须显式为真**、
**receipt 的 sidecar/credential 必须是该 run 的派生路径**、**admission 所记 receipt 必须是派生路径**、
**BOOTSTRAP cleanup 的 pgid 缺失/null 一律拒** ✓；
**P025-06 关系矩阵**：runner 的 `pending_event` 必须**就是本 state 的那个事件**（sequence 与 event_id 相等）✓，
checker 端同一事实一致（消费者层对 pending 一律拒绝）✓；
**P025-02 遗留锁身份与 NO_CHILD**：`_abandon` 只对**本次原锁的确定身份**判 HELD/RELEASED/UNKNOWN
并**保留 close/unlink 原诊断**，**不按年龄或 PID 存亡清锁**；
**NO_CHILD 的 AdmissionError 同时保真实 startup 与原 commit/clearance 观察**（durability 仍 UNKNOWN）✓；
新增反例 `test_a_no_child_commit_keeps_its_observation_beside_the_startup_error`、
`test_a_sidecar_that_does_not_prove_the_identity_is_refused`、
`test_a_receipt_that_names_another_sidecar_is_refused` ✓。
④ **明确边界（不隐瞒）**：runner 的 `/proc` 两个内核伪文件仍是直接读（**不是项目派生文件、也不是 pin**）；
checker `self_test` 对**自身合成 fixture** 的读写是**夹具 I/O、不是产品读取路径**；
checker 对 pending 状态一律拒绝而 runner 允许拟提交态并校验其关系 ⇒ **两端都不放行** ✓。
⑤ **计数与摘要**：runner `bba0c51c76d25e21b49b94fbb8b58ccc57c1ce61e5f01871ba7b4154ac0a1648`（4498 行）、
checker `5e080ba5b47412d83dd100eca2391fd1b9cdb58d25cc6db83277dde474dccfe3`（2877 行）、
admission `472f8fa2ee6cb77bee0a5ee8c9a1da44fdae4edac48c84b2179d11369b6a217b`（4300 行、**132** 用例）、
handoff `9cc0c92345fb6281d8cb3c34006b086d68528b9b88e1ac59efe519ac6e4bec06`（2567 行、**71** 用例）、
helper `292d8615…c140da326`（**未动**）；原 94 与 44 个名字一条未删 ✓、self_test 的 30 个 label 一条未删且顺序未变 ✓、
helper 两工具各定义 1 次并分别被调用 10/11 次 ✓、runner 禁用 API 全 absent ✓、208 处 CLI 前置零问题 ✓；
HEAD 仍 `c4942c1` ✓、**6 个 modified** ✓、**0 untracked** ✓、**8 项 pins 全符** ✓、旧捕获 018–025 原样保留 ✓、
**未做 Git 变更** ✓。
⑥ **未执行**：**没有跑过任何测试 / CLI / 自检 / helper / FS 能力 / 服务 / 产品 / R6** ✓
⇒ **132/71 两组都未对新字节通过** ✓，**静态完整不等于行为通过** ✓，
**不签 L1/L2/L3/L4、不签任何 PASS、不自签独立外审** ✓；
下一票由 **MAIN** 发**全新 026** 同源验证后再独立复审 ✓。

2026-11-28（**受约束读取静态交还两处实质错误的续做票**，Task `task_ef5df180475c` /
Dispatch `ctx_a75b54b323a8`，WRITE_ONLY 七路径，同 W 与 HEAD `c4942c1b0230e6eee048527a4f4ad653af09ee38`）：
① **明确更正上一轮的表述**：§41 写的“新读取下仍可感知四类证据”**没有代码支持** ——
当时 handoff 的 `check_with_read_probe` **仍只 patch `Path.read_bytes`/`Path.read_text`**，
而内容是由**受检 fd 上的 `os.read`** 取得的 ⇒ **那条 probe 从未真正看见产品读取的内容**；
该断言当时是错的，本轮已改正，且**四类正控此前也未实测**（现在**有代码支持**，但**仍未实测**）✓。
② **错误一（遍历起点）已修**：`base` 非 None 时原先用 `relative_to(base).parts` 却仍从 `/` 打开
⇒ 会去打开 `/docs/a.json` ⇒ **声明路径与实际路径不符**；现改为**遍历永远从文件系统根按目标完整绝对分量逐级安全打开**，
**`base` 只做词法包含性核对** ⇒ “base+relative”与“root+absolute parts”**不再混用**；
词法层先拒 `..` 逃逸（`READ_PATH_ESCAPES_ITS_ROOT`）、**不先 resolve**、链接检测仍在每一级真实祖先上 ✓；
新增正控 `test_a_constrained_read_gives_the_same_bytes_with_and_without_a_base`
（同一文件在 base=None 与 base=真实项目根时 **buffer/sha256/(dev,ino) 全同**，
错误 base ⇒ `DERIVED_PATH_OUTSIDE_PROJECT`，`..` ⇒ `READ_PATH_ESCAPES_ITS_ROOT`）✓；
**每个读取调用点的实际目录与分量已静态走出**（报告 §42.4 的表）✓。
③ **错误二（probe 边界）已修**：两工具新增**唯一窄 seam** `read_descriptor_bytes(fd, path=None)`
（**内容只从这里进入**）；handoff 的 `check_with_read_probe` 改为 patch **`checker.read_descriptor_bytes`**
⇒ 记录**真实内容读取发生时**的路径（**不是** helper 入口就计已读、**不是** patch 整个 helper 返回桩）✓；
admission 的 release 一次读取例改为数 **buffer 获取次数**（一次获取 = 一个解析快照，分块 `os.read` 不算多次）✓
且**断言不是 reads==0 的假绿**；authority 零读取例在 seam 上断言 **sentinel 内容一次都没被读** ✓；
**分类与读取分层**（访问前已拒 ≠ 内容已读）✓；**四类正控仍要求全部非空且 recorder 源码 pin 合法可读** ✓。
④ **capability 门与原 fixture 的接缝已核**：`constrained_read_supported` 原先**调用时**求值
`os.open in os.supports_dir_fd` ⇒ 任何 patch `os.open` 的原测试**真 fault 未触达就被全判 UNSUPPORTED**；
现改为**导入时保存平台能力事实**（`CONSTRAINED_READ_PLATFORM`）⇒ 测试替换 `os.open` 不再让平台看起来不支持，
而**平台真缺原语仍 fail closed**、**没有给所有负例统一强制成功** ✓；
受影响的 `test_a_lock_that_became_a_link_is_refused_and_its_target_is_never_read`
其替身签名**接受 `dir_fd` 并原样转发** ⇒ 与新的相对遍历兼容、原有断言不变 ✓；
**句柄生命周期静态核**：根层/child 层/末端**各自 fstat 核身份**、**每个句柄关闭一次**
（child 在“不是目录”分支先关一次且不入 `opened`，不会关第二次）、**原错不被覆盖**
（读取失败时原错优先，关闭错误另行保留；成功路径的关闭错误使读取失败闭锁）、局部变量全部初始化 ✓。
⑤ **原 P025 剩余完整性未被本票忽略**：01/02/03/04/05/06/08 的实现**全部仍在** ✓，
P025-07 的读取语义**在修正后才真正成立** ✓。
⑥ **计数与摘要**：runner `fe497dbeaeab91583966c4962cf3d4f45d744221155fa89c30b17e007587ea5f`（4531 行）、
checker `faf9b37013916263e5da75a8abe5f4180cd3c739f289cb5c8b25e90ed888170a`（2910 行）、
admission `992b1a9abc5408057e11df0ba724620472b708e46af442467180f854f398f066`（4325 行、**133** 用例）、
handoff `9cc0c92345fb6281d8cb3c34006b086d68528b9b88e1ac59efe519ac6e4bec06`（2567 行、**71** 用例、
**这一行原来的“probe 已改”不实**：该 SHA 与上一轮完全相同 ⇒ **字节没变** ⇒ **probe 实际未改**；
更正见下面 `task_730ee7a82d01` 那一条与报告 §43.1 ✓）、
helper `292d8615…c140da326`（**未动**）；原 94 与 44 个名字一条未删 ✓、self_test 的 30 个 label 一条未删且顺序未变 ✓、
AST/symtable/self.<name>/208 处 CLI 前置核对全过 ✓、runner 禁用 API 全 absent ✓；
HEAD 仍 `c4942c1` ✓、**6 个 modified** ✓、**0 untracked** ✓、**8 项 pins 全符** ✓、旧捕获 018–025 原样保留 ✓、
**未做 Git 变更** ✓。
⑦ **未执行**：**没有跑过任何测试 / CLI / 自检 / helper / FS 能力 / 服务 / 产品 / R6** ✓
⇒ **133/71 两组都未对新字节通过** ✓，**静态候选不等于行为已证** ✓，
**不签 L1/L2/L3/L4、不签任何 PASS、不自签独立外审** ✓；
下一票由 **MAIN** 发**全新 026** 同源验证后再独立复审 ✓。

2026-11-28（**只修实际内容 probe 接线与报告事实的小任务票**，Task `task_730ee7a82d01` /
Dispatch `ctx_5b74effbe2be`，WRITE_ONLY **恰四路径**（两测试 + 两 OWN 报告），
同 W 与 HEAD `c4942c1b0230e6eee048527a4f4ad653af09ee38`，原实现者 `ctx_a75b54b323a8` 已 worker_done，
本轮**唯一 writer**、**不派生 worker**）：
① **对上一轮（`ctx_a75b54b323a8`）③ 的事实更正**：那条写的是
“handoff 的 `check_with_read_probe` 改为 patch **`checker.read_descriptor_bytes`**”。
**事实是：那一轮没有把这条改动写进测试文件** —— MAIN 在磁盘上核到 handoff SHA 仍是
`9cc0c92345fb6281d8cb3c34006b086d68528b9b88e1ac59efe519ac6e4bec06`（2567 行 / 71 用例），
**全文没有 `read_descriptor_bytes`**，`check_with_read_probe` **仍只 patch `Path.read_bytes`/`Path.read_text`**；
而那一轮自己的计数与摘要里登记的 handoff SHA **也正是 `9cc0c923…`** ⇒ **文件字节没变** ⇒
**上一轮的交接陈述与字节不一致（陈述不实）** ✓。
**本轮才第一次真正写入测试文件** ✓（报告 §43.1、§43.6 的行号与摘要是**交还前从磁盘重读**的 ✓）。
② **同一轮里关于 admission 的两条属实**（`test_the_release_is_read_exactly_once`、
`test_a_linked_authority_state_is_never_read_through` 在 admission 文件里确有 seam patch ✓），
但 **admission 的“祖先链接”用例当时仍是 Path-only** ✓（MAIN 的核对成立 ✓）——**本轮已接上** ✓。
③ **本轮的真实改动**（**只接线，不改生产**）：
handoff 新增模块级 `content_read_probe` helper（L56）**patch `checker.read_descriptor_bytes`**、
按真签名 `(fd, path)` 转发真函数、只在**内容真的被获取时**记录路径 ✓；
`check_with_read_probe`（L1328）**改挂该 seam**（原来只 patch `Path.read_bytes`/`Path.read_text`）✓；
外部 artifact sentinel 零读例（L195）**加 seam 探针 + 正控**（未改动的包在 seam 上确实读到派生 sidecar）✓；
“权威在检查窗口内出现”的**注入钩子**（L2313）**没有删除**：注入点从 `Path.read_bytes`
**移到 seam 的同一条真实内容边界**（`.claim.json` 的那次获取）⇒ **触达保留** ✓；
admission 的“祖先链接”用例（L3362）**接 runner seam + 正控**（release 在 seam 上被读到）✓；
“链接 state”用例（L3423）**加正控** ✓；Path API 的监测**保留为第二道** ✓。
④ **探针逐例判定**（报告 §43.3）：原目标为“生产文件内容零读 / 精确一次”的探针共 **5 处**
（handoff 3 + admission 2）**全部接到真实 seam** ✓；
**故意用来在检查后、真正打开前换路径的注入钩子 1 处**，**未删、已移位、保触达** ✓；
其余是**写路径**（journal/state/receipt 的 `builtins.open` 守卫）与**锁身份**
（`os.open` 记录，`_read_lock_entry` 不走内容 seam）探针 ⇒ **不在本票范围、未动** ✓。
⑤ **正控对应**（报告 §43.4 的表）：每条零读断言旁都有一条**内容非空**的对照 ⇒
**不以空 probe 伪证零读** ✓；**外部拒绝发生在 seam 之前** ✓；
**四类证据（piece/sidecar/credential/receipt）正控仍要求全部非空**、**recorder 源码 pin 仍合法可读** ✓。
⑥ **回调与计数**：seam 回调一律 `(fd, path=None)` 并**用 patch 前捕获的真函数转发** ⇒ **无递归、无桩** ✓；
**Path API 回调的首参改成 `path_obj`**（那是路径对象、不是 TestCase）✓ ⇒
**AST 扫描：两个测试文件里“首参叫 `self` 的嵌套回调”＝ 0 处** ✓；
**一条记录 = 一次 buffer 获取 = 一个解析快照**（分块 `os.read` 不计多次）✓。
⑦ **计数与摘要**：runner `fe497dbeaeab91583966c4962cf3d4f45d744221155fa89c30b17e007587ea5f`（4531 行）、
checker `faf9b37013916263e5da75a8abe5f4180cd3c739f289cb5c8b25e90ed888170a`（2910 行）、
helper `292d8615…c140da326`（**未动**）⇒ **生产三源与票面完全一致 ⇒ 本轮一字未改生产** ✓；
admission `992b1a9a…`（4325 行）→ **`fffe2ba1bc11a48631c6ebe90dbd8a26c68d17f7d8adb33b94e86f3b55ba7dd9`**（4352 行）、
handoff `9cc0c923…`（2567 行）→ **`a77ec1c72c8a9b5269ff78899e0cb46df365bbee7725104e3b2125a8fcfac5c0`**（2641 行）✓；
**用例名一条未删、一条未新增**（handoff **71**、admission **133**，与本轮起点相同）✓；
**原拒绝/后继行为断言一条未放宽** ✓；HEAD 仍 `c4942c1` ✓、**dirty 仍是那 6 个 modified** ✓、**0 untracked** ✓、
**8 项 pins 全符** ✓、旧捕获 018–025 原样保留 ✓、**未做 Git 变更** ✓。
⑧ **未执行**：**没有跑过任何测试 / CLI / checker 自检 / helper / FS 能力 / 服务 / 产品 / R6** ✓
⇒ **133/71 两组都未对新字节通过** ✓，**静态接线不等于行为已证** ✓，
**不签 L1/L2/L3/L4、不签任何 PASS、不自签独立外审** ✓；
**下一票由 MAIN 发全新 026 同源验证后再独立复审** ✓。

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
- 本轮（Task `task_730ee7a82d01` / Dispatch `ctx_5b74effbe2be`，WRITE_ONLY **恰四路径**
  （`tests/process/test_delivery_handoff.py`、`tests/process/test_delivery_admission.py`
  与这两份 OWN 报告），同 W 与 HEAD `c4942c1b0230e6eee048527a4f4ad653af09ee38`）：
  **只把内容 probe 接到真实 seam 并更正报告事实** ✓；**生产三源（runner/checker/helper）一字未改**
  （SHA 与票面完全一致 ✓）；**合同 / 8 pins / 原 recorder / observer / 旧票 / 旧捕获一字未动** ✓；
  **未跑任何测试 / CLI / checker 自检 / helper / FS 能力 / 服务 / 产品 / R6** ✓；
  **未做任何 Git 变更**（未 reset、未 stash、未 clean、未 commit、未 push）✓；
  **dirty 仍是那 6 个 modified、0 untracked** ✓；
  **用例名一条未删、一条未新增**（71 / 133）✓、**原拒绝/后继断言一条未放宽** ✓；
  **上一轮（`ctx_a75b54b323a8`）关于“handoff probe 已改”的陈述已被更正**
  （那一轮**没有**把接线写进测试文件，SHA `9cc0c923…` 未变；**本轮才第一次真正写入** ✓）；
  **本轮改动全部未实测** ⇒ **没有实测依据** ⇒ **133/71 两组都未对新字节通过** ✓；
  **不签任何 PASS、不自签独立外审** ✓；**026 由 MAIN 另发** ✓。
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

2026-11-28（**post026 五项失败的限定返修票**，Task `task_5bf00898d795` / Dispatch `ctx_a29312652d96`，
WRITE_ONLY 仅 runner、admission 测试与两份 OWN 报告；不测试/CLI/自检/helper/FS 能力/服务/R6、不做 Git）：
① **项一（实现缺陷）**：从磁盘重读 `tools/run-delivery.py` 正文——**第 4136 行的 run-terminal
`commit_event` 没有传 `proof=terminal_proof`**（载体 4037 行创建、4150 行现补上传参）⇒
载体永远为空 ⇒ 终局锚丢失 ⇒ 与 026 日志 297 行的 `None != 'evt-…'` 吻合；
相邻五种 run 事务的载体逐个审过：`run-starting`→reservation_proof(3589)、
`run-no-child`→no_child_proof(3662)、`run-running`→running_proof(3751)、
**run-terminal→terminal_proof(4150，本次补)**、`run-admitted`→publication_proof(4272) ✓；
锚仍只来自原事务证明（载体 completed 且 run_id 相符），**读回不参与、不抬升 UNKNOWN、旧 run/旧 head 不借锚** ✓；
**原断言一条未删** ✓，**未用可见 state 代替交易证明** ✓。
② **项二（合同预期冲突，生产无缺陷）**：注入是“真实 commit（含 fsync）成功后才 raise” ⇒
原交易**已证**耐久性 ⇒ 旧断言 `durability == UNKNOWN` 与 P025-01/08 冲突（026 日志 285 行 `'PROVEN' != 'UNKNOWN'`）⇒
该用例改为精确 **PROVEN**（docstring 同步），**其余原断言一条未删** ✓；
配对的“最终 fsync 失败”用例（**复用既有**）补强为同时断言 outcome/durability **UNKNOWN**、无锚、
not admitted、**admission=BLOCKED** 且有 blocked_reason ⇒ **区分“边界内失败”与“成功边界后失败”** ✓，
**没有一律把发布失败当 PROVEN** ✓。
③ **项三（夹具前置错位）**：旧钩子挂 `sha256_file`，新机制下**第一次命中的是 capture-digest**
（026 日志 255 行）⇒ 注入移到**真实 post-source 窄边界** `sha256_constrained`，
只在 **wait 已发生**且路径属于 fixture 的 `recorded_source` 时失败（预检在 wait 之前、capture 摘要走另一函数）⇒
**均不命中** ✓；记录命中次数（恰 1）与成功读取次数（> 0 ⇒ **正常正控能读该源**）✓；
outer/verified epoch/`post-source-observation` 原因/无 receipt/admission/后继无第二 child **全部保留** ✓，
**未把期望 phase 改成 capture-digest** ✓。
④ **项四（现行安全读取合同下的精确 code）**：链接目录下真实拒绝是 **CONSTRAINED_READ_FAILED**
（errno 20、NotADirectoryError、path=recorder，026 日志 264 行）⇒ 按现行合同断言**精确** reason/errno/type/path ✓，
**未放宽成任意非零或任意 reason 集合** ✓；加**实际内容 seam probe** 证明**外部同字节 recorder 零读取** ✓
并补**无链接对照**证明真正 recorder 被读到 ✓；无 child、无 reservation ✓。
⑤ **项五（夹具异常被当成生产漏出）**：原注入在首次入口就 `state_path.read_bytes()` 而 state 尚不存在 ⇒
**夹具自己抛 FileNotFoundError（exit 3，026 日志 276 行）** ⇒ 未测到生产换链拒绝 ⇒
改为**先用一次正常 run 准备合法 authority 与合法 state**，再在 `path_presence` 判定 present
且**正确真实读取之前**换链（**限一次**）⇒ 断言 CONSTRAINED_READ_FAILED、detail 来自受约束打开（OSError）、
**外部 state 内容零读**、**journal 逐字节不变**、**state 条目仍是链接**、**不起第二个 child** ✓。
⑥ **静态核**：**原 133 个测试名一条未删**（本轮**未新增用例**）✓、AST 通过 ✓、symtable 零未定义全局 ✓、
零缺失 `self.<name>` 调用 ✓、210 处 CLI 调用零问题 ✓、runner 禁用 API 全 absent ✓；
checker/handoff/fixture **字节未动** ✓；HEAD 仍 `c4942c1` ✓、仍**恰 7 个 modified** ✓、
6 个 untracked（022/023/024/026 各自的六件套，**本轮未动**）✓、**8 项 pins 与 651 源码未动** ✓。
⑦ **未执行**：**没有跑过任何测试 / CLI / 自检 / helper / 真实 FS 能力 / 服务 / 产品 / R6** ✓
⇒ **124/71 两组都未对新字节通过** ✓、**五条用例红绿仍未知** ✓，
**不推进 L2/L3/R6/视频制作、不自签阶段 PASS** ✓；请 MAIN **重新冻结后发 027**（**不得续用 026 release**）✓。

2026-11-28（**post027 state 换链窄票**，Task `task_93a57b8b9e66` / Dispatch `ctx_01a8ce483235`，
WRITE_ONLY 仅 admission 测试与两份 OWN 报告；生产/合同/pins/旧 capture 只读，不测试/CLI/自检/helper/R6、不 Git）：
① **先更正 027 交还的计数**（从磁盘复核）：**022 = 124 tests / 7 failures / 4 errors**、
**026 = 133 tests / 5 failures / 0 errors**、**027 = 133 tests / 1 failure / 0 errors**
⇒ 我此前写的“026 的 5 failures + 4 errors 已全部消解”是**错的**（那 4 个 error 属于 **022**）；
我此前两次写的“124/71”也是**过期**的（**实际 133/71**）⇒ **旧交还与旧 capture 不改**，此处只作更正 ✓。
② **必做一（原名保留）**：`test_a_state_that_is_replaced_after_its_check_is_refused` 仍在 `path_presence`
之后换链 ⇒ 按 `read_authority_state_with_digest` 的真实顺序（`path_presence` → `path.is_symlink` →
`read_constrained_bytes` → 单 buffer parse/hash）**先被 is_symlink 预检拒** ⇒ 精确期望改为
**`STATE_ENTRY_UNRESOLVED`** + `detail.reason_detail == "the entry is a link"` + `detail.path` ✓；
删除属于另一层的“OSError / 受约束打开”断言 ✓；**保留** journal 字节不变、**state 未被写穿**、
**无第二个 child** ✓；**docstring 明确这是预检层拒绝、非 constrained-open 层实测** ✓；
零读 probe 加强为**逻辑 state 路径与外部 outside 路径都零读** ✓。
③ **必做二（新增晚一层竞态用例）** `test_a_state_that_is_replaced_after_its_link_check_is_refused`：
先用正常 run 造**合法真实 authority state** ✓；注入包装 `Path.is_symlink` ⇒ **先取真实答案**、
**交回之前**把目标 state 换成**外部同字节合法 state 链接** ⇒ **原检查确实答 “not a link”**
（`answered["value"]` 断言 `is False`）✓、**只替换一次** ✓、**只在目标 state 上触发** ✓；
**TestCase 与目标路径存外层**（`case = self` / `state_path`），**没有把 Path 的 self 当 TestCase** ✓；
**生产没有被 mock 成直接返回错误**，真实安全 open 自己拒绝 ✓；
精确期望 **`CONSTRAINED_READ_FAILED`** + `detail.reason == "OSError"` +
`detail.errno == errno.ELOOP`（**不是任意非零、不是泛 reason 集合**）✓；无新 child、journal 无变动、
**state 未被写穿** ✓。
④ **必做三（probe 与正控）**：两条用例的 probe 挂在**真实 `read_descriptor_bytes`** ⇒
记录**受检 fd 的内容读取**、**不是** helper 入口即计“已读” ✓；窗口内**逻辑与外部两条路径都零读** ✓；
**夹具准备自身的读与 probe 窗口分开** ✓；新增正控
`test_the_content_probe_sees_the_state_of_a_normal_run`（正常链下 probe **真的看见逻辑 state**）⇒
**空 probe 不会假绿** ✓。
⑤ **静态核**：从磁盘重读 `read_authority_state_with_digest` 正文与三条用例正文 ✓
（两条用例分别落在**预检层**与**受约束打开层**、诊断互不冒充 ✓）；**原 133 名一条未删** ✓
（AST 124 → **135**、handoff 64 → **71**，缺失清单为空 ✓）；AST 通过 ✓、symtable 零未定义全局 ✓、
零缺失 `self.<name>` 调用 ✓、210 处 CLI 调用零问题 ✓、runner 禁用 API 全 absent ✓；
**生产字节未动**（runner `6bbfb842…15ac896`、checker `faf9b370…888170a`、handoff `a77ec1c7…fcfac5c0`、
helper `292d8615…c140da326`）✓；HEAD 仍 `c4942c1` ✓、**恰 6 个 modified** ✓、
**12 个 untracked**（022–026 六件套原样保留）✓、**8 项 pins 与 651 源码未动** ✓。
⑥ **未执行**：**没有跑过任何测试 / CLI / 自检 / helper / 真实 FS 能力 / 服务 / 产品 / R6** ✓
⇒ **135/71 两组都未对新字节通过** ✓，**零读/journal/无 child 等失败行之后的断言仍未实测** ✓，
**不签 L2/阶段 PASS** ✓；请 MAIN **发 028** 顺序验证（**不得复用 027 release**）✓。

---

## 本轮（post028，只修读取探针的时间窗口）— task_667645e721f9 / ctx_841a83bcc7a1

① **范围**：只改 `tests/process/test_delivery_admission.py` 与两份 OWN 报告；生产
runner/checker/helper/handoff、合同、8 项 pins、原 recorder/observer、历史 capture **一律未动**；
**未跑任何测试 / CLI / 自检 / helper / 真实 FS 能力 / 服务 / 产品 / R6**；**未做任何 Git 变更**。
② **上一轮实测暴露的是断言过严，不是生产缺陷**：bootstrap-028 实测 **135 tests / 134 通过 /
1 failure / 0 errors**（**134/135**），唯一失败是预检层那条
`test_a_state_that_is_replaced_after_its_check_is_refused`，失败断言
`the logical state is not read either`；读记录里 `…/authority/state.json` 出现在**换链之前** ⇒
那是**预检合法读的逻辑 state** ⇒ 我上一轮把“**窗口内零读**”写成了“**整轮零读**”。
③ **窗口定义（两条用例共用同一判据）**：内容 probe 仍挂在**真实 `read_descriptor_bytes`**，
每次内容读记成 **`[path, swap_has_happened]`**；`window["started"]` **只在换链真正完成后**
（`os.unlink` + `symlink_to` 两句**之后**）才置 True ⇒ **窗口标记绝不早于换链** ⇒
“窗口内零读”严格等价于“换链之后零读”；`swapped` 守卫仍限制**注入恰好一次**，`window` 与
`swapped` 是**两个独立标志** ⇒ 窗口不依赖守卫表达“已经换过”。
④ **三条判据（两条用例逐字相同）**：窗口内**逻辑 `state_path` 零读** ✓、窗口内**外部 `outside` 零读** ✓、
**`outside` 全程零读** ✓。
⑤ **预检层用例**：新增断言**合法的前置换链读取仍在记录里**（`before` 中存在 `state_path`）⇒
**没有清空早期记录、没有把合法读当违规、不是靠删记录制造的空证据** ✓；精确期望保持
`STATE_ENTRY_UNRESOLVED` + `reason_detail == "the entry is a link"` + `path` ✓；
journal 不变 ✓、state 未被写穿 ✓、无第二 child ✓。
⑥ **晚一层竞态用例**：同一条窗口定义与同三条判据 ✓，并**额外**断言**逻辑 `state_path` 全程零读**
⇒ 该竞态里逻辑 state 从头到尾未被内容读过 ✓；**仍然证明真实 `is_symlink` 先返回 False、
换链发生在其之后**（`answered["value"]` 断言 `is False`）✓；精确期望保持
`CONSTRAINED_READ_FAILED` + `reason == "OSError"` + `errno == errno.ELOOP` ✓。
⑦ **probe 未被改坏**：probe **仍在**、**仍然调用真实函数**并返回真实结果 ✓（没有删除、没有改成桩）；
**没有为 `outside` 单独读一次而加任何代码**（全文对 `outside` 只有夹具写入与断言里的路径比较，
**零处真正读它**）✓；正控 `test_the_content_probe_sees_the_state_of_a_normal_run` 未被触碰 ✓。
⑧ **静态核（保存后从磁盘重读）**：两条用例正文分别在
`tests/process/test_delivery_admission.py:4303-4377` 与 `:4380-4454` ✓；AST 解析通过 ✓；
symtable 实测**零未定义全局**（闭包自由变量 209 个全部绑定在作用域内）✓；零缺失 `self.<test_*>` ✓；
无重名用例 ✓；**原 133 名一条未删**、handoff **64 → 71** 缺失清单为空 ✓ ⇒ **原名全部保留** ✓；
219 处 CLI 调用（214 处字面量动词 + 5 处变量展开）**无解析异常** ✓。
⑨ **字节摘要**：本轮动的三文件 SHA-256 见交还消息（保存后从磁盘重算）；**生产四件逐字节未动**
（runner `6bbfb842…15ac896`、checker `faf9b370…888170a`、handoff `a77ec1c7…fcfac5c0`、
helper `292d8615…c140da326`）✓ ⇒ checker 未动 ⇒ **`self_test` 的 reject label 集合与顺序未动** ✓；
HEAD 仍 `c4942c1b0230e6eee048527a4f4ad653af09ee38` ✓、**6 modified + 18 untracked = 24**
（022–027 六件套 + **028 原件**全部保留、未改名、未覆盖）✓。
⑩ **未执行与不得声称**：本轮**一次都没跑过** ⇒ **修好的 135/71 两组从未对新字节运行过 ⇒ NOT_RUN，不是 PASS** ✓；
**只有 028 的旧字节被实测过（134/135）**，静态清单 **135/71** 与实测 **134/135** **不可混谈** ✓；
位于上一轮失败行之后的断言（窗口内零读、`outside` 全程零读、合法前置换链读取在记录上、
late 例的“逻辑 state 全程零读”）**至今仍未实测** ✓；**不签 L2 / 阶段 / 业务 PASS** ✓，
**不推进 L2/L3/R6 或视频制作** ✓；请 MAIN 发**新的 029** 顺序验证（**不得复用 028 release**）✓。

---

## 本轮（post029：检查器异常规范化与按 run 分支短路）— task_05350fd919e2 / ctx_ab4ea5ef7529

① **范围**：只改本票允许的四路径（checker、handoff 测试、两份 OWN 报告）；
runner、admission 测试（135 用例）、helper、合同、8 pins、observer/recorder、022–029 历史 capture **未动**；
**未跑任何测试 / CLI / 自检 / helper / 平台探测 / 服务 / R6 / 产品**；**未做 Git 变更**。
② **输入摘要**：HEAD `c4942c1`、6 modified + 30 untracked；四路径原输入 SHA：checker `faf9b370…888170a`、
handoff 测试 `a77ec1c7…fcfac5c0`、OWN 报告 `bed6e279…1ad64f1`、OWN 交接件 `8bbb7eed…4a7e69e` ✓。
③ **第一类＝生产异常处理缺陷（checker）**：**旧语义**——`verify_inventory` 的 `digest(path)` 与
`check()` 的合同摘要 `digest(contract_path)` 是裸调用，受约束读取被拒时 OSError **直接逃出 `check()`**
（029 实测 `NotADirectoryError errno 20`），而同型读取在别处早已转成 problem
（`load_json` :206、stage recorder :921、capture piece :1314）⇒ 语义不一致；
**新语义**——三处一律“读不到就是拒绝”：`verify_inventory`（:418-441）追加
`"%s cannot be read: %s: %s"`（**label + row path + 错误类型 + errno**），合同摘要（:1916-1923）追加
`release contract file cannot be read: …`，`actual_rows`（:391-415）该行无摘要 ⇒ 与 sidecar 对比不等 ⇒ 拒绝；
**不吞异常、不退回 `Path.read_bytes`、不 catch BaseException、不做 digest 全局返回 None 的重构** ✓；
inventory 拒绝后 problems 非空 ⇒ `check()` 在 :1946-1949 提前 return ⇒ **不消费任何下游 evidence** ✓。
④ **第二类＝测试分支范围错误（handoff 断言）**：**旧语义**——两条 credential 用例只坏 `chain-run-pass`，
却用 `"/receipts/"` 统搜断言“所有 receipts 为空”，把**另一个独立 run** 的合法 `chain-run-fail` receipt
也算违规，与 P025-05 合同“上层失败即停止对应证据分支”（**按 run 短路**）相矛盾；
**新语义**——按同一 run 的**明确 derived path** 判断：坏 credential **确被内容读取** ✓、
同 run 的 receipt **零读** ✓、**另一个 run 的 receipt 确被读取**（仍被审查）✓、恢复后 `check == []` 正控保留 ✓、
精确错误诊断保留 ✓、probe 仍挂在真实内容边界 `checker.read_descriptor_bytes` ✓；
**`check_evidence` 的按 run return（:1809-1821）一个字未改**，不靠全链停止制造证据 ✓。
⑤ **第三件＝recorder 链接场景的拒绝层**：用例名 `test_a_recorder_behind_a_link_is_refused_by_the_checker`
**原样保留**，但断言改为**实际层**：不抛异常 ✓、拒绝层 = recorded source inventory 且点名 recorder 相对路径 ✓、
不是 “digest mismatch” ✓、外部 recorder 内容零读 ✓、逻辑 recorder 同样零读 ✓、
**恢复目录后 `check == []` 且 recorder 真被内容读到**（正控）✓；
**新增精确注入用例** `test_a_pinned_row_that_cannot_be_read_is_refused_as_unreadable`：
存在性检查通过后受约束读取抛 OSError ⇒ 转成 “cannot be read” 拒绝 problem，**不是 digest mismatch、不是成功** ✓，
注入点是安全读取边界，**没有 mock `check()` 本身** ✓。
⑥ **静态核（保存后从磁盘重读）**：checker AST 通过 ✓、symtable 零未定义全局 ✓、`self_test` 与 reject label 未动 ✓；
handoff **72 个用例**（**原 71 名一条未删** + 1 新增；反向重建证明 removed=[]、added=恰 1、dups=[]）✓、AST 通过 ✓；
重读位置：checker `unreadable_reason` :188-198、`actual_rows` :391-415、`verify_inventory` :418-441、
合同摘要 :1916-1923、提前 return :1946-1949；handoff :2500-2531、:2553-2586、:2589-2636、:2638-2667 ✓；
runner `6bbfb842…15ac896`、admission `e2c5ff57…2202bb`、helper `292d8615…c140da326` **逐字节未动** ✓。
⑦ **未执行与不得声称**：本轮**一次都没跑过** ⇒ **修好的 checker 与 handoff 从未对新字节运行过 ⇒ NOT_RUN，不是 PASS** ✓；
静态清单 **135 / 72**，实测仍是 029 旧字节（B1 135 全过 / B2 71 tests 2 failures + 1 error / B3 NOT_RUN）⇒
**两者不可混谈** ✓；本轮新写的四条断言**都还没实测** ✓；**不签独立 L2 / 阶段 / 业务 PASS** ✓，
**不推进 L2/L3/R6 或视频制作** ✓；旧失败记录未覆盖未删 ✓；
请 MAIN 发**新的 030** 顺序验证（**不得复用 029 release**，029 原件保留、不改名、不覆盖）✓。

---

## 本轮（post029 交还静态复核续票：先补测试目录恢复，再发 030）— task_9e480093d87a / ctx_a1bfacf07af0

① **范围**：本续票**只改 handoff 测试与两份 OWN 报告**；**生产代码一个字未改**
（checker `8915597e…020ed` 与上一轮交还**逐字节相同**）✓；runner/admission(135)/helper/合同/8pins/
observer/recorder/022–029 旧证据未动 ✓；**未跑任何测试 / CLI / 自检 / helper / 服务 / R6 / 产品** ✓；
**未做 Git 变更** ✓；旧失败记录未覆盖未删 ✓。
② **MAIN 指出的静态错误已修**：`test_a_recorder_behind_a_link_is_refused_by_the_checker` 原先是
`os.rename(docs-moved → docs)` 而 `docs` **仍是 symlink** ⇒ **把目录 rename 覆盖到链接名上不是跨平台可靠的恢复**；
现改为 **先 `os.unlink(str(docs))` 明确删掉那个 symlink（只删链接本身，不递归删它指向的 `outside-docs` 目标目录）**，
**再**把 `docs-moved` rename 到已空出来的名字上（handoff :2637-2641，**磁盘重读确认顺序正确**）✓；
恢复后正控仍是 **`check == []`** 且 **recorder 内容真被读到** ✓。
③ **原票尚需的断言义务已补**：上一轮只查 recorder 与外部 target，**没覆盖 global 短路的全链后果**；
现用**既有** `chain_evidence_layout()` + `evidence_of_run()`（不新造口径）**逐 run** 证明：
**被拒状态**下 **pass run**（`chain-pass-001`/`chain-run-pass`）与 **fail run**（`chain-fail-001`/`chain-run-fail`）
的 **piece / sidecar / credential / receipt 四类内容一个都没被读**（`evidence_of_run(...) == []`）✓；
**恢复之后**同样两个 run 的合法证据**又都被读到**（非空）✓。
④ **口径边界**：**没有**把可信输入（release / packet / recorder 源码 pin）说成禁读、未对其下任何禁读断言 ✓；
**没有**把“任何 docs 下的读取”都算成业务 evidence（只用既有口径：capture piece 后缀 +
`sidecars`/`credentials`/`receipts` 三个 derived 目录下的 `.json`）✓。
⑤ **静态核（保存后从磁盘重读）**：**用例名 72 个，一个未增未删未改名**（反向重建：改前 72、现在 72、
**removed = []**、**added = []**、dups = []）✓，**原 72 名全部保留** ✓；AST 通过 ✓、symtable 零未定义全局 ✓；
重读位置 handoff :2589-2652（`os.unlink`→`os.rename` 在 :2640-2641；被拒态逐 run 零读 :2629-2636；
恢复后逐 run 可读 :2647-2652）✓。
⑥ **摘要**：本轮改动的源文件**只有** handoff 测试 = **`f146903b6b58b16879a40522802d86a652d3f822fe74520d6540918ccd8af885`**
（2730 行、72 用例；上一轮 `f96d03ea…24c13`）；**其余四源未变**：runner `6bbfb842…15ac896`、
checker `8915597e…020ed`、admission `e2c5ff57…2202bb`、helper `292d8615…c140da326` ✓；
HEAD 仍 `c4942c1`、**6 modified + 30 untracked**（022–029 旧 capture 原样保留）✓；
两份 OWN 报告的 SHA-256 **由交还消息给出**（文件不自带自身摘要）✓。
⑦ **未执行与不得声称**：本轮**一次都没跑过** ⇒ **修好的 checker 与 handoff 从未对新字节运行过 ⇒ NOT_RUN，不是 PASS** ✓；
静态清单 **135 / 72**，实测仍是 029 旧字节（B1 135 全过 / B2 71 tests 2F+1E / B3 NOT_RUN）⇒ **不可混谈** ✓；
本轮新增/改写的断言（恢复顺序、逐 run 零读、恢复后逐 run 可读）**都还没实测** ✓；
**不签独立 L2 / 阶段 / 业务 PASS** ✓，**不推进 L2/L3/R6 或视频制作** ✓；
请 MAIN 确认后发**新的 030** 顺序验证（**不得复用 029 release**，029 原件保留、不改名、不覆盖）✓。

---

## 本轮（post030：九项共同根因批次返修）— task_05350fd919e2 / ctx_ab4ea5ef7529

① **范围**：只改本票允许的路径（runner、checker、admission 测试、handoff 测试、两份 OWN 报告）；
**helper `292d8615…c140da326` 未改**（无合同理由）✓；其他 651 源码、AGENTS、合同、8 pins、
原 recorder/observer、022–030 旧 capture、B 文档 **只读未动** ✓；
**未跑任何测试 / CLI / 自检 / helper / 平台能力 / 服务 / 媒体 / 浏览器 / R6 / 产品** ✓；**未做 Git 变更** ✓。
② **依据**：B `l2-review-post030/FINDINGS.json`（P030-01…09，2 BLOCKER / 7 MAJOR）、`REVIEW.md`、
`MAIN_BATCH_REPAIR_DESIGN_AND_RELEASE.md`、`MAIN_REPAIR_BASELINE.json`（REQUEST_CHANGES；
**P030-03 的 null 相等是上一轮引入的回归，本轮已撤销**）✓；**不自签独立外审** ✓。
③ **九项落点（逐项表见 OWN 报告 §48.1）**：07 = 两工具 `read_constrained_bytes` 的 fd 生命周期
（打开即登记、每 fd 恰一次 close、主错与 close 错分别保留、无主错但 close 失败也拒绝）；
02 = `AuthorityLock.__enter__` 唯一共有写门重证整条父链（run/begin-write/end-write/rebind/cancel/commit 全经此门，
status 只读不写）+ `_abandon` 的 identity/close/unlink/fsync/errno 不再被存在性猜测覆盖；
06/09 = 生产与消费共用**同一严格已提交前缀**（锚的 event_id+sequence+run 对同一条记录、detail 必须是对象、
slot 形状先验、发布语义门读失败一律阻断）；01/08 = carrier 始终披露原锚（新增 `original_terminal_anchor` /
`original_admission_anchor`）、当前准入由独立观察（看锁、证严格历史、核锚）决定、NO_CHILD 普通异常与原启动失败/
原 proof/真实 clearance **并列**、epoch 失败保留 PID/阶段/类型/errno；
03 = 撤销 `actual_rows` 的 `None` 语义（不可读是独立 problem）+ 声明的后置事实必须**等于批准 pin**（checker 与 runner 两侧）
+ runner 的 post 观测与 pin 显式复核；04/05 = `check_admission_event` 的 receipt_path/root 改为**必传**并在调用点传入、
runtime wrapper 核完整身份集合（bool 不作 int、bootstrap 形态不受影响）、
credential 资格集中在 `read_run_credential` **读 receipt 之前**决定并结束该 run 分支 ✓。
④ **新增具名反例 13 条**（admission 135→143、handoff 72→77；**原名一条未删、无重名** ✓）：
从合法完整包出发、只改**一个字段**（credential `release_sha256`、journal `detail.receipt`、wrapper `group`、
slot `terminal.sequence`、sidecar `source_post[0].sha256=None`、父层 fsync 失败留下可见层、祖先 fstat/close 失败、
no-child commit 后普通异常、post 读 EIO），并明确列出被改字段与目标诊断 ✓；
**没有**删旧测试、**没有**把 reason 放宽为“任何拒绝”、**没有**把多字段重绑定称作单字节变异 ✓。
⑤ **公共 helper 的 call sites 与错误传播逐个静态排除**（表见 §48.2）：`confirm_authority_chain` 只剩**一个** call site
（锁门）✔；`read_journal` 在生产路径**已无调用方**（发布语义门不再用它）✔；
`validate_slot_anchor`/`check_slot_anchor`/`observed_rows`/`digest_rows`/`verify_observed_rows`/
`read_run_credential`/`check_admission_event` 的全部调用方与错误传播逐条列出 ✔；
可选参数无人传、同一数据读两遍、null 两边相等、finally 覆盖主错、恢复目录缺 unlink **逐个排除** ✔。
⑥ **静态核（保存后从磁盘重读）**：四个文件 AST 通过 ✓、**symtable 零未定义全局** ✓；
用例名 admission **143** / handoff **77**（dups 为空）✓；`self_test` 的 **1 正控 + 31 拒绝标签未动** ✔
（checker 只改了 fixture 的 wrapper epoch 一处）；关键函数与断言的磁盘重读位置见 §48.3 ✓。
⑦ **摘要与未变证据**：本轮四个改动的真实 SHA-256 **由交还消息给出**（文件不自带自身摘要）✓；
**helper 逐字节未动** ✓；合同、8 pins、AGENTS、原 recorder/observer、022–030 旧 capture 未动 ✓；
HEAD 现为 MAIN 的冻结 `56803346f28b33f24abc9e0e509fb60a71fbb3b2`（`git show HEAD:<path>` 实测**逐件等于独立 L2
审查表里的五个源摘要** ⇒ 本轮改动精确落在被审字节之上）✓、**6 modified**（全在本票允许路径内）、**0 untracked**
（022–030 的 48 个原 capture 已由 MAIN 的冻结收编，本轮未改名/未覆盖/未删除）✓。
⑧ **未执行与不得声称**：本轮**一次都没跑过** ⇒ **九项生产改动与 13 条新反例从未对新字节运行过 ⇒ NOT_RUN，不是 PASS** ✓；
静态清单 **143 / 77**，实测沿用 030 旧字节（B1 135 OK / B2 72 OK / B3 1 正控 + 31 拒绝）⇒ **不可混谈** ✓；
**不签独立 L2 / 阶段 / 业务 PASS** ✓，**不推进 L2/L3/R6 或视频制作** ✓；旧失败记录未覆盖未删 ✓；
请 MAIN 静态核定后发**新的 031** L1 顺序验证（**不得复用 030 release**，030 原件保留、不改名、不覆盖）✓。

---

## 本轮（post030 同批完整性退回：闭环六处缺口）— task_d2fbdf45c300 / ctx_508b5d877691

① **范围**：只改允许路径（runner、checker、两个测试文件、两份 OWN 报告）；**helper 未改** ✓；
8 pins、合同、AGENTS、原 recorder/observer、022–030 旧 capture **只读未动** ✓；
**未跑任何测试 / CLI / 自检 / helper / 平台能力 / 服务 / R6 / 产品** ✓；**未做 Git 变更** ✓；
**只补缺口，未重写原有效例** —— 被改写的四条是上一轮我自己的、MAIN 判定不成立的反例
（mock 后继、dangling symlink 版发布用例、只测 begin-write 的锚用例、只测 begin-write 的父链用例），**名字全部保留** ✓。
② **六处缺口的生产闭环**：① runner `validate_state_relations` 以 `slot_object`（:712）为形状前提，
WRITING/READY 两处不再读非对象 slot 的字段（:796/:802），且 `committed_journal_records` 要求**每一条**记录的
detail 是对象（:1913）；② 生产不变（carrier 披露原锚 + 独立当前观察）；
③ 生产不变（发布语义读严格前缀）；④ 生产不变（唯一共有写门重证父链 + abandon 事实保留）；
⑤ 生产不变；⑥ checker `read_run_credential`（:1509）新增 **capture_result** 参数，
**credential 的 sidecar 派生路径与 capture_digests** 都移到读 receipt **之前**决定并结束该 run 分支；
wrapper 的 `missing` 改为**形状检查**（缺失 / None / {} 都拒，:1296-1301），不再是 truthiness ✓。
③ **本轮的直接证据**：admission **152**（152-143 = 新 9 条 + 改写 4 条同名）、handoff **84**（84-77 = 新 7 条）；
与冻结 HEAD 逐名比对 **removed = []** ✓、无重名 ✓；新增/改写覆盖：五入口锚矩阵、truthy 非对象 slot、
非对象 journal detail、真实后继换 slot、真实后继持锁（runner + checker）、EIO 注入的真实发布读窗、
错 run late cancel 的语义拒绝、run/begin-write/rebind 三后继父链矩阵、abandon 的三个清理事实用例、
checker 自己的两条 fd 生命周期、初始 pin 之后的 null 与双 null、verify 成功后 post 摘要变更、
epoch 的 errno/phase/PID/wait 恰一次/outer、credential 的 sidecar 路径与 capture digests、wrapper missing 三形状 ✓。
④ **静态核（保存后从磁盘重读）**：四个文件 AST 通过 ✓、**symtable 零未定义全局** ✓；
**改签名处的全部调用方**逐个列出（`read_run_credential` 唯一调用点、`check_admission_event` 唯一调用点、
`digest_rows` 两处、`verify_observed_rows` 两处、`observed_rows` 四处、`unreadable_reason` 三处、
`validate_slot_anchor` 三处、`check_slot_anchor` 一处）⇒ **两工具对等、错误传播一致** ✓；
`self_test` 的 **1 正控 + 31 拒绝标签未动** ✓（checker 只改了 fixture 的 wrapper epoch 一处）✓。
⑤ **摘要与未变证据**：本轮四个改动的真实 SHA-256 **由交还消息给出** ✓；
**helper `292d8615…c140da326` 逐字节未动** ✓；合同、8 pins、AGENTS、原 recorder/observer、022–030 旧 capture 未动 ✓；
HEAD 仍 `56803346f28b33f24abc9e0e509fb60a71fbb3b2`（**本批先审后开工，冻结不是本批进行中做的**）✓、
**6 modified**（全在允许路径内）、**0 untracked** ✓。
⑥ **九项状态（真实）**：§49.2 的表把九项逐条改成 **COMPLETE（未实测）**，并写明各自的生产改动与具名反例；
**不把部分说成九项完成** ✓；若 MAIN 认为某项仍不足，请按具体缺口再指 ✓。
⑦ **未执行与不得声称**：本轮**一次都没跑过** ⇒ **九项生产改动与本轮 20 条新/改写反例从未对新字节运行过
⇒ NOT_RUN，不是 PASS** ✓；静态清单 **152 / 84** 与 030 旧字节实测（B1 135 OK / B2 72 OK / B3 1 正控 + 31 拒绝）
**不可混谈** ✓；**不签独立 L2 / 阶段 / 业务 PASS** ✓，**不推进 L2/L3/R6 或视频制作** ✓；旧失败记录未覆盖未删 ✓；
请 MAIN 静态核定后发**新的 031** L1 顺序验证（**不得复用 030 release**，030 原件保留、不改名、不覆盖）✓。

---

## 本轮（post031 同批失败收口：保严格保证，修真实逻辑与精确故障夹具）— task_5943c29093e3 / ctx_c0d4bc97a319

① **范围**：只改 runner、admission 测试与两份 OWN 报告；**checker 与 handoff 测试本轮未改**（A–E 五类都不在 checker 一侧，
不为凑范围重构）✓；helper、8 pins、合同、AGENTS、原 recorder/observer、022–031 旧 capture **只读未动** ✓；
**未跑任何测试 / CLI / 自检 / helper / FS 能力 / 服务 / R6 / 产品** ✓；**未做 Git 变更** ✓。
② **依据**：031 B1 = **152 tests / 11 failures / 0 errors**（外码 2、inner/wait 1、CLEAN、metadata false；B2/B3 未跑）、
原日志与 `MAIN_CAPTURE_VERIFICATION.json`（`L1_FAILED_NOT_ACCEPTED`，MAIN 裁决
“Preserve full parent sync and strict committed prefix; correct fault scopes/legal rebind; fix abandon and reason precedence”）✓。
③ **A 三处旧故障测试（不删父链重证，修注入）**：`directory_handle_fault`（:2487）与 `barrier_close_fault`（:2574）
从“同目录第 N 次 fsync”改为**事务的真实语义阶段**（锁文件是否已创建 / staged 的 pending_audit / final 之后的 journal），
父链证明阶段单列为 `chain` 且不命中，故障**只命中一次** ⇒ 三例的**原目标与精确 reason 不变**
（`COMMIT_CLEANUP_BLOCKED`、`STAGED_STATE_NOT_DURABLE`、`LOCK_DIRECTORY_CLEANUP_BLOCKED`）✓；
父链证明自身失败的独立路径仍在 ✓。
④ **B 两项原因优先级**：runner 准入判定（:4614-4632）改为**本事务的 cleanup 阻断 / 耐久性未知优先**，
观察不稳定只在准入仍是 READY 时把它降为非 READY，且**只在没有更具体原因时**补 `LOCK_IN_PLACE` /
`AUTHORITY_HISTORY_UNRESOLVED` ⇒ 更具体的事实不被覆盖、当前历史的 UNKNOWN 仍随观察披露 ✓；
正反两例齐备（cleanup 阻断 ⇒ `COMMIT_CLEANUP_BLOCKED`；本事务已释放、仅后继持锁 ⇒ `LOCK_IN_PLACE`）✓。
⑤ **C 严格历史优先（生产未改）**：晚取消夹具（:4337）改为**已提交**且 state/head 一致的 tail ⇒ 语义门以
`PUBLICATION_EVENT_INTRUDER` 精确拒绝；**新增** `test_a_publication_of_an_uncommitted_tail_is_refused_as_a_broken_history`
（:4390）证明未提交尾被精确地以 `PUBLICATION_JOURNAL_UNRESOLVED` 拒绝、history_problems 点名
`the journal has lines beyond the committed head` ⇒ **tail 从不被当成 committed** ✓；同 run/event/sequence 正控保留 ✓。
⑥ **D `_abandon` 的真实清理事实**（runner :1234）：unlink 之后**无条件重新观测** ownership ⇒ gone/foreign/unknown
分别披露；close/identity/unlink 的原始诊断与 errno 保留；外来锁不删；主失败不被覆盖 ✓。
⑦ **E 夹具与外层退出**：两个矩阵用例（:4908/:5001）的 rebind 改用**真正的新 release**
（`release_id=PROC0_TEST_RELEASE_2`、`generation=2`）⇒ 四个入口都以目标 reason 精确拒绝且不改盘；
两例 post-source（:5337/:5380）改为 **外层 exit=2**，并分开内外两层：**inner_exit 0、recorder_wait_returncode 0**、
metadata false、无 receipt、未 admitted、准入非 READY、读错误与 pin 错误分别记录、无第二个 child ✓。
⑧ **静态核（保存后从磁盘重读）**：四个文件 AST 通过 ✓、**symtable 零未定义全局** ✓；用例名 admission **153**（+1）、
handoff **84**（未改），与冻结 HEAD 逐名比对 **removed = []** ✓、无重名 ✓；`self_test` 标签未动 ✓；
**本轮没有改任何签名** ✓；`_abandon` 仍只关闭自己的 fd 一次 ✓；元组返回与调用方一致 ✓；
两个夹具的语义阶段判定与“只命中一次”已逐条核过 ✓；合法 rebind 的参数沿用既有夹具规则 ✓。
⑨ **摘要与未变证据**：本轮改动的真实 SHA-256 **由交还消息给出** ✓；
**未动**：checker `2559808c…`、handoff 测试 `00093261…`、helper `292d8615…`、合同、8 pins、AGENTS、
原 recorder/observer、022–031 旧 capture ✓；HEAD 仍 `56803346…`、**6 modified + 6 untracked**（031 原件未覆盖未改名）✓。
⑩ **未执行与不得声称**：本轮**一次都没跑过** ⇒ **生产改动与 153 条用例从未对新字节运行过 ⇒ NOT_RUN，不是 PASS** ✓；
静态清单 **153 / 84** 与 031 旧字节实测（B1 152 中 11 失败、B2/B3 未测）**不可混谈** ✓；
**不签独立 L2 / 阶段 / 业务 PASS** ✓，**不推进 L2/L3/R6 或视频制作** ✓；旧失败记录未覆盖未删 ✓；
请 MAIN 静态核定后发**新的 032** L1 顺序验证（**不得复用 031 release**，031 原件保留、不改名、不覆盖）✓。

---

## 本轮（post032：四项 handoff 夹具与预期修正，生产只读）— task_b7d094d4a6f2 / ctx_59e0d40f66ca

① **范围**：只改 handoff 测试与两份 OWN 报告；**runner `76b07985…`、checker `2559808c…`、admission 测试 `01987d21…`、
helper `292d8615…` 逐字节未动** ⇒ 本轮裁决全部落在**夹具与预期**，**生产零改动** ✓；
合同、8 pins、AGENTS、原 recorder/observer、022–032 旧 capture 只读未动 ✓；
**未跑任何测试 / CLI / 自检 / helper / FS 能力 / 服务 / R6 / 产品** ✓；**未做 Git 变更** ✓。
② **032 的原始事实**：**B1 = 153 tests OK**；**B2 = 84 tests / 4 failures / 0 errors**；**B3 未跑**；
656+8 零漂移；**不是三门全绿，禁止称整轮 PASS** ✓。
③ **四项修正（详见 OWN 报告 §51.1 的逐项表）**：
① terminal identity 的 `run_id` 分支按**真实更早门**精确断言 `REJECTED_UNSTABLE_AUTHORITY: the slot terminal anchor
names another run`，其余六字段保原逐字段诊断，并加**实际内容 probe** 证明该更早拒绝**全局零证据读**；
② credential identity 的 `inner_exit` 期望改为**前置层**的 `the credential inner exit differs from the sidecar`
（**不改生产文案**），并加探针证明**同 run receipt 零读、独立 run receipt 仍读**；
③ 双 null 例改为**包装真实 `observed_rows`** 设阶段标记、**在真实 `read_descriptor_bytes` 的窄窗**对 source 与 protected
各注入一次 EIO ⇒ 先证明**初始 pin 正常成功且 sidecar 确被读**，再断言两条不可读与两条与批准 pin 不匹配、**两 null 不相抵**、
**无 receipt 下游读**；
④ admission receipt path 例改为**按 `detail.run_id` 定位指定 run 的那一条**（链上共有两条 run-admitted），
**只改目标 `detail.receipt`**，**其他 run 的事件逐字节保留**，精确诊断 `the admission event does not name the receipt of this run`。
④ **归因更正（对 032 交还的实质更正）**：我在 032 把第 1 条写成“要么锚只比 event+sequence”，**MAIN 明确否决该方向**
——严格 slot anchor 比较 **event+sequence+run** 是**正确且必要的拒绝**，不得弱化、不得为旧 message 延迟历史门；
⇒ 四处根因**都在夹具与预期**，**不是生产缺陷** ⇒ 本轮**生产零改动** ✓。
⑤ **静态核（保存后从磁盘重读）**：handoff **84**（未增未删未改名，与冻结 HEAD 逐名比对 removed=[]）、admission **153**（未动）、
无重名、`self_test` 标签未动；四文件 AST 通过 ✓、**symtable 零未定义全局** ✓；
**本轮没有改任何签名**，checker 的 `observed_rows` / `read_descriptor_bytes` / `check_admission_event` 调用方与调用形参一字未动 ⇒
**生产字节零漂移** ✓；四例的磁盘正文位置：terminal identity :870-945、credential identity :1826-1884、
双 null :3233-3310、admission receipt path :2839-2880 ✓；第 3 条的窄窗由**真实 `observed_rows` 的调用区间**界定，
命中次数断言为**恰 2** ✓。
⑥ **摘要与未变证据**：本轮改动的真实 SHA-256 **由交还消息给出**；**四个源逐字节未动** ✓；合同、8 pins、AGENTS、
原 recorder/observer、022–032 旧 capture 未动 ✓；HEAD 仍 `56803346…`、**6 modified + 18 untracked** ✓。
⑦ **未执行与不得声称**：本轮**一次都没跑过** ⇒ **四项修正从未对新字节运行过 ⇒ NOT_RUN，不是 PASS** ✓；
静态 **153 / 84** 与 032 旧字节实测**不可混谈** ✓；**不签独立 L2 / 阶段 / 业务 PASS** ✓，**不推进 L2/L3/R6** ✓；
旧 capture 未改未删 ✓；请 MAIN 核齐后发**新的 033** L1（**不得续用 032 release**）✓。

---

## 本轮（post032 静态补正：双 null probe 按目标 run 隔离）— task_920d1b6a3576 / ctx_6049db0d8d7c

① **范围**：只改 handoff 测试与两份 OWN 报告；**runner `76b07985…`、checker `2559808c…`、
admission 测试 `01987d21…`、helper `292d8615…` 逐字节未动** ⇒ **生产零改动** ✓；
合同、8 pins、AGENTS、原 recorder/observer、022–032 旧 capture 只读未动 ✓；
**未跑任何测试 / CLI / 自检 / helper / FS 能力 / 服务 / R6 / 产品** ✓；**未做 Git 变更** ✓。
② **先更正记录**：§51 把双 null 例记成“窄窗注入、恰 2 次命中、无 receipt 下游读”**并不成立** ——
MAIN 从磁盘读出：① 当时的窗口对**每一次** `observed_rows` 都开，**不区分** bootstrap / chain-run-pass /
chain-run-fail ⇒ “恰 2 次”没有按目标分支限定的依据且会干扰其他合法分支；
② 当时的 `receipts = 所有 "/receipts/"` + `assert receipts == []` 仍是**已被否决的“整链收据零读”**，
不是对应 run 的零读 ⇒ **§51 对该例的记述在此更正**，且**该例从未实测** ✓。
③ **本轮的静态补正（只改这一例）**：目标 run 明确为 **chain-run-pass**（其 sidecar 为
`state_root/sidecars/chain-run-pass.json`）；包装**真实 `check_sidecar`** 以**真实 evidence 的 run_id** 与
**`derive_sidecar_path(stage, run_id)`** 建立上下文并在 `finally` 复位，**逐参转发真实函数、不 mock 任何
validator 结果**；包装**真实 `observed_rows`** 只在“上下文 = 目标 run 且其派生 sidecar”时开窄窗 ⇒
**bootstrap 观测、fail run 观测、初始 inventory、failure artefact 观测都不在窗内**；
故障仍挂在**真实内容 seam `read_descriptor_bytes`**，命中时记录 **(run_id, 目标路径)** ⇒
断言 **source/protected 各恰一次、合计 2、run 上下文均为目标 run** ✓。
④ **收据断言按 run**：**只禁止目标 run 的派生 receipt**，`chain-run-fail` 的 receipt **必须在同一次 check 内真的被读**，
**不用后续另一次无故障 check 代替** ✓；同时保 **目标 sidecar 确被内容 probe 看到**、**初始 inventory 未命中**、
**两个独立诊断**（声明 null 与批准 pin 不等 / 读取失败）**分列且两 null 不相抵** ✓；
合法完整包正控与恢复后 `check == []` 保留 ✓。
⑤ **静态核（保存后从磁盘重读）**：真实签名与转发 —— `check_sidecar(root, evidence, stage, stage_sha,
capture_result, problems)`（checker :1076）同形六参逐参转发 ✓、`observed_rows(root, rows, label, problems)`（:408）
同形四参 ✓、`read_descriptor_bytes(fd, path=None)`（:81）同形两参并转发真实函数 ✓、
`derive_sidecar_path(stage, run_id)`（:353）直接调用真实函数建立上下文 ✓；
**finally 复位**（窗口标志与 context 前值）✓ ⇒ 上下文不泄漏到下一个 run ✓；
**两个 run 对照（静态）**：`observed_rows` 的真实调用点 :1160/:1163 在 `check_sidecar` 内（有上下文）、
:1699/:1703 在 failure artefact 内（无上下文 ⇒ 窗关）⇒ **窗口只可能覆盖目标 run 的 sidecar 观测** ✓；
用例名 handoff **84**（未增未删未改名）、admission **153**（未动）、无重名、selftest 标签未动 ✓；
四文件 AST 通过 ✓、symtable 零未定义全局 ✓；该例磁盘正文 handoff **:3233-3358** ✓。
⑥ **摘要与未变证据**：本轮改动的真实 SHA-256 **由交还消息给出**；**四个源逐字节未动** ✓；合同、8 pins、AGENTS、
原 recorder/observer、022–032 旧 capture 未动 ✓；HEAD 仍 `56803346…`、**6 modified + 18 untracked** ✓。
⑦ **未执行与不得声称**：本轮**一次都没跑过** ⇒ **静态补正从未对新字节运行过 ⇒ NOT_RUN，不是 PASS** ✓；
静态 **153 / 84** 与 032 旧字节实测**不可混谈** ✓；**不签独立 L2 / 阶段 / 业务 PASS** ✓，**不推进 L2/L3/R6** ✓；
旧 capture 未改未删 ✓；请 MAIN 核齐后发**新的 033** L1（**不得续用 032 release**）✓。

---

## 本轮（post033：完整调用链批次返修，九项同批补齐）— task_9e1ee143dbfb / ctx_f689ff559cab

① **范围**：只改 runner、checker、两个测试文件与两份 OWN 报告；**helper 与其余 651 源、AGENTS、合同、8 pins、
原 recorder/observer、所有历史 capture、B 文档只读未动** ✓；**未跑任何测试 / CLI / 自检 / helper / FS 能力 /
服务 / 媒体 / 浏览器 / R6 / 产品** ✓；**未做 Git 变更** ✓；起点 HEAD `7ba8d5de…`（post033 L2 的 REQUEST_CHANGES 对象）✓。
② **post030 的双 null 修复保持不变**（未回退、未改其正控）✓。
③ **九项落点（逐项表见 OWN 报告 §53.1）**：P033-05 checker 校验 runner 的**同一张冻结字段表**（必填 state/slot/lease 字段与类型、
WRITING 必须有完整 lease、slot 非对象先拒、每条 journal detail 必须存在且为对象、终态锚必须是真实终态 action）⇒
**全局零业务内容读**；P033-03 四层整数事实（journal detail / sidecar / credential / receipt）**先 type 后比较**，
布尔不作整数；P033-04 指定失败资格（case_id/case_passed/assertion/assertion_reached + **已读 log buffer**）在**读 receipt 之前**判定 ⇒
该 run 零读、独立 run receipt 必读；P033-02 父链 fsync 的 OSError ⇒ **exit 2 的分类拒绝**（phase/path/errno/type），
abandon 的**公开诊断**区分 foreign/unknown/gone 并**分列** close+unlink；P033-06 checker 用 `ConstrainedReadError`
**保留首错与清理错**的 phase/type/errno，所有生产调用点经 `unreadable_reason` 报出；P033-07 底层 /proc 与 boot-id 的失败
**保留 phase/type/errno/PID**（不再先吞为 None），Popen+log close 双错时**原启动失败为主**；P033-01 `observed_authority`
与 `command_status` **共用** `stable_authority_snapshot`（无锁起止 + 同 buffer digest 前后复核 + 严格前缀与锚）；
P033-08 发布语义门**在 commit 自己读到的前缀上**执行（不再两次读）；P033-09 发布锁内**逐字段**比对 slot 的 recorder epoch 与 receipt 的已核 epoch。
④ **字段 / phase / 入口 / producer 与 checker validator 对照表**见 OWN §53.2（两工具**各写死同一张表**，不互相 import）✓；
**公共 helper 的 call sites 与错误传播**逐个列在 §53.3 ✓（含 `commit_event` 新参数 `terminal_anchor` **有真实接线** ✓、
`read_run_credential` 新参数 `case_id`/`capture_result` **有真实接线** ✓、未造无人传的门 ✓）。
⑤ **静态核（保存后从磁盘重读）**：用例名 admission **161**、handoff **92**（与冻结 HEAD 逐名比对 **removed = []** ✓、无重名 ✓）；
`self_test` 的 1 正控 + 31 拒绝标签未动 ✓；四文件 AST 通过 ✓、**symtable 零未定义全局** ✓；
**夹具自查**：合法新 rebind 用既有规则 ✓、外层 exit 与 inner/wait 分开断言 ✓、探针按 run 隔离 ✓、
故障注入在真实内容 seam 与真实阶段窗口 ✓、每个 fd 恰一次 close ✓、段落行号与实际 SHA 一致 ✓；
**8 个 protected inputs 逐件未变** ✓，656 recorded_source 中**只有本轮改动的四个文件**与 033 的 release 不同（下一份 release 需按新摘要生成）✓。
⑥ **摘要**：runner `2cac8ee8…8d643`（5067 行）、checker `4c204faa…6700`（3402 行）、
admission 测试 `60edb1eb…05fd7`（5805 行、161 用例）、handoff 测试 `b24087ce…2e6`（3682 行、92 用例）、
helper `292d8615…d326` **未变** ✓；两份 OWN 报告的摘要由交还消息给出 ✓；HEAD 仍 `7ba8d5de…` ✓。
⑦ **未执行与不得声称**：本轮**一次都没跑过** ⇒ **九项生产改动与 16 条新反例从未对新字节运行过 ⇒ NOT_RUN，不是 PASS** ✓；
静态 **161 / 92** 与 033 旧字节实测**不可混谈** ✓；**不签独立 L2 / 阶段 / 业务 PASS** ✓，**不推进 L2/L3/R6** ✓；
旧 capture 未改未删 ✓；请 MAIN 静态核齐后发**新的 034** L1（**不得复用 033 release**）✓。

---

## 本轮（post033 交还静态补齐：新提交参数与全部测试包装链）— task_efdfa1842348 / ctx_c5f40dc5d02f

① **范围**：只改 runner、两个测试文件与两份 OWN 报告（checker 本轮**未改**）；helper、其余 651 源、AGENTS、合同、8 pins、
原 recorder/observer、所有旧 capture、B 文档**只读未动** ✓；**未跑任何测试 / CLI / 自检 / helper / 动态导入 /
平台能力 / 服务 / R6 / 产品** ✓；**未做 Git 变更** ✓。
② **先更正 §53 的记录**：§53 写“改签名处的全部调用方已核”是**错的** ⇒ MAIN 从磁盘读出
`commit_event` 的生产签名已带 `terminal_anchor`，而 **admission 21 处 + handoff 2 处** `commit_event` 替换
仍只有旧五参且只转发五参 ⇒ 会 TypeError 或让发布语义门被跳过 ⇒ 本轮改完并把核对换成**可复算的静态审计** ✓。
③ **改完后的实际状态**：`commit_event` 生产签名 runner :1663（含 `terminal_anchor`），发布路径 :4780 是**唯一**带锚的
生产调用点，其余 10 个调用点不传锚 ⇒ 23 处替换全部改为**新签名并原值转发 `terminal_anchor`** ✓；
**故意创建后继事务**的那一处只给新事务传自己的参数、**不带前一个 run 的锚** ✓；
全量审计：**92 处替换逐个核对（生产签名 → 替换签名 → 转发参数），不兼容清单为空** ✓；
`read_run_credential`（checker :1743，新增必传 `case_id`/`capture_result`）的唯一生产调用点 :2258 九参齐备、两套件均未替换它 ✓；
`read_json_and_digest_constrained`（:316）、`compare_slot_epoch`（:2858）、`stable_authority_snapshot`（:2072）
为新函数，call site 各 1/1/2 处参数齐备 ✓；其余被替换的函数签名未变（runner 侧 84 处、checker 侧 8 处）兼容 ✓。
④ **相邻回归（已修）**：静态核对稳定快照的调用者与报文时发现 **空 authority** 曾被当成不稳定快照（status 变 BLOCKED，
原语义是 UNKNOWN）⇒ 已改为 `AUTHORITY_ABSENT` 且稳定；**锁在位时曾提前返回**，使 `observed_authority` 丢掉
committed head / slot / 原事务锚 ⇒ 已改为照常读取并报告事实，只把 `stable=False`、`reason=LOCK_IN_PLACE` ✓。
⑤ **静态核与摘要**：用例名 admission **161** / handoff **92**（未增未删未改名，与冻结 HEAD 逐名比对 removed=[] ✓）；
四文件 AST 通过 ✓、symtable 零未定义全局 ✓；最终 SHA：runner **`3d71b68f…f0ee7`**、
checker `4c204faa…6700`（未改）、admission 测试 **`5fa43fed…3369ef`**、handoff 测试 **`6146fccc…ade3d2`**、
helper `292d8615…d326`（未改）✓；HEAD 仍 `7ba8d5de…` ✓、6 modified 全在允许路径内 ✓；8 protected inputs 未变 ✓。
⑥ **未执行与不得声称**：本轮**一次都没跑过** ⇒ **两处修正从未对新字节运行过 ⇒ NOT_RUN，不是 PASS** ✓；
静态 161/92 与 033 旧字节实测**不可混谈** ✓；**不签独立 L2 / 阶段 / 业务 PASS** ✓，**不推进 L2/L3/R6** ✓；
旧 capture 未改未删 ✓；请 MAIN 静态核齐后发**新的 034** L1（**不得复用 033 release**）✓。

---

## 本轮（post034 五处失败：限定测试修正，生产只读）— task_1ea600c6b33d / ctx_7ed7ad168b60

① **范围**：只改 admission 测试与两份 OWN 报告；**生产 runner/checker/handoff/helper 与其余 651 源、8 pins、
原 recorder/observer、所有旧 capture、B 文档一律只读未动** ✓；**未跑任何测试 / CLI / 自检 / helper / 动态导入 /
真实 FS 能力 / 服务 / R6 / 产品** ✓；**未做 Git 变更或清理** ✓；起点 034 实测 B1 = 161 tests / 5 failures ✓。
② **①真实下层不被高层替身绕开**：`REAL_READ_IDENTITY_AFTER_SESSION`（模块级 :76，**在夹具打补丁之前**从已载入的
测试模块取到，**不另行动态导入**）⇒ 用例显式用**真实** `read_identity_after_session`，EIO 落在**真实底层**
`read_proc_identity`（child pid 4242）；断言故障命中 > 0、pid 正确、phase `proc_identity`、errno 5、
**外层 exit 2**、wait 恰一次、outer 0、未 admitted/非 READY；**没有**重新 mock `read_recorder_epoch` 代证 ✓。
③ **②/③发布门迁移后的精确新拒绝层**：未提交尾与读不出的历史现在由 **commit_event 自己的严格前缀结构检查**拒 ⇒
reason 为 **`JOURNAL_HISTORY_UNRESOLVED`**（`PUBLICATION_JOURNAL_UNRESOLVED` 已随 P033-08 消失）⇒
两例改为断言**精确 reason + `detail.problems` 恰为** `["the journal has lines beyond the committed head"]` /
`["the journal cannot be read: CONSTRAINED_READ_FAILED"]`，并保 fault 恰一次、后续真实 journal 可读、
原 terminal/receipt、无 run-admitted/READY；**已提交错锚的 `PUBLICATION_EVENT_INTRUDER` 负控与同锚晚取消正控保持不变** ✓；
**生产未改、双读取门未恢复** ✓。
④ **④status 的精确拒绝 + 真实观察窗口**：`test_a_status_of_a_state_that_is_rewritten_while_it_is_read_is_not_ready`
改为断言 **exit 2 + `STATUS_SNAPSHOT_UNSTABLE` + `detail.reason = "state_changed"`**（status 自己的两端复核先拒，
是它原有的正确拒绝）且**不写任何事件**；**新增** `test_an_observation_of_an_authority_that_a_successor_advances_is_not_ready`
——**直接调用真实 `observed_authority`**（不 mock 观察结果），**合法后继事务**（真实 `AuthorityLock` + 真实 `commit_event`）
在 state+journal 读完之后**推进 slot 并释放锁** ⇒ 断言 `stable` 为 False、`snapshot_reason = "STATE_REWRITTEN"`、
`lock_present` 为 False、原 `run-terminal` 与后继 `run-starting` 都在、无 `run-admitted` ✓。
⑤ **⑤主 fsync 错 ≠ 清理错**：该场景 close/unlink 都成功 ⇒ `release_errors` **恰为 `[]`**（清理无错），
主失败 errno 5 保留、`observed_ownership = "foreign"`、`clearance = UNKNOWN`、外来锁不删 ⇒ 断言改为真实行为；
**另加** `test_an_abandoned_barrier_names_a_close_and_an_unlink_failure`：同一 abandon 内按**真实 fd 身份**分别注入
close 与 unlink 失败 ⇒ `release_errors` **恰两项**、阶段 `["close","unlink"]`、errno `[9,13]` 可区分、
**主失败 errno 5 不被覆盖**、未知身份 fd **只 close 一次**、锁不被误删 ⇒ **不把主错填进清理数组凑数** ✓。
⑥ **生产侧两条 OPEN（不改生产，已写入 OWN §55.2）**：**OPEN-1** 载荷的 `identity_error.detail` 报的是载体
`RecorderIdentityError`，**原始 `/proc` 读的类型未对外披露**（代码时点：epoch 处理器的 `except OSError` 分支）；
**OPEN-2** `stable_authority_snapshot` 返回**第一次读到的状态** ⇒ `observed_authority` 的 `admission` 字段
**仍是那一次读到的值**（快照的 `stable`/`snapshot_reason` 判定是对的，**消费方必须先看判定**）⇒
新增用例**断言了这个事实**并注明它就是 OPEN，**没有**把用例挪到更早边界假称完成 ✓。
⑦ **静态完成门**：原 161/92 名字一条未删未改，新增 2 条 ⇒ **admission 163 / handoff 92** ✓；selftest 标签未动 ✓；
AST 通过 ✓、symtable 零未定义全局 ✓；**94 处替换**逐个核对（生产签名 → 替换签名 → 转发参数）⇒
**不兼容清单为空** ✓（23 处 `commit_event` 包装仍完整传 `terminal_anchor`，后继事务不带原锚 ✓）；
夹具属性 `self.fake.calls`/`waits`/`wait_called` **都存在** ⇒ 无新 AttributeError ✓；
模块级函数引用**不是补丁**、所有新补丁都在上下文管理器内 ⇒ 不串扰 ✓；
**生产四源未变**（runner `3d71b68f…`、checker `4c204faa…`、handoff 测试 `6146fccc…`、helper `292d8615…`）✓，
**只改了 admission 测试** ⇒ `52d875ad…15c88a5c` ⇒ **下一份 release 需按新摘要生成** ✓；
HEAD 仍 `7ba8d5de…` ✓、6 modified + 6 untracked（034 B1 原件）✓、旧 capture 未改未删 ✓。
⑧ **未执行与不得声称**：本轮**一次都没跑过** ⇒ **五处修正与两条新用例从未对新字节运行过 ⇒ NOT_RUN，不是 PASS** ✓；
静态 163/92 与 034 旧字节实测**不可混谈** ✓；034 的“生产正确”结论**只限其观察** ✓；
**不签独立 L2 / 阶段 / 业务 PASS** ✓，**不推进 L2/L3/R6** ✓；请 MAIN 核齐后发**新的 035**（**不得续用 034**）✓。

---

## 本轮（post034 两条 OPEN 的生产补齐：原错误类型 / 有效准入事实）— task_dff18ef728c2 / ctx_c60e0c0af5b8

① **范围**：只改 **runner**、admission 测试与两份 OWN 报告；**checker / handoff 测试 / helper / 其余 651 源 / 8 pins /
契约 / 原 recorder+observer / 所有旧 capture / B 文档一律只读未动** ✓；**未跑任何测试 / CLI / 自检 / helper /
动态导入 / 真实 FS 能力 / 服务 / R6 / 产品** ✓；**未做 Git 变更或清理** ✓；起点 HEAD `7ba8d5de…` ✓、
**6 modified + 6 untracked**（034 的 B1 原件）保留 ✓。
② **OPEN-1（原始错误类型）**：epoch 处理器的 `except OSError` 分支（runner :4218-4254）原来写
`"detail": type(error).__name__` ⇒ 报的是**载体** `RecorderIdentityError`，载体上的 `type_name` 从未被消费 ⇒
现在 **`detail` = 原始读的类型**（优先取下层规范化留下的 `identity_error.detail`，其次载体 `type_name`，
最后 `type(error).__name__` 兜底普通 OSError），**新增 `carrier_type`** = 载体类型；phase / errno / pid /
missing / epoch / wait-once / 外层退出码 / 主动错误全部保留，**原始错误文本不入载荷**（不泄漏原始路径、
不当读凭据），**未新增任何权威 / 锁 / 服务调用**；`except Exception` 分支（:4255-4277）**同形**
（`detail` 一律命名原始失败的类型，文本留在 ordinary_failure 本有的 `message` 字段）；
**重复记录一致**：`identity_problems[0]`、`recorder_epoch["identity_error"]`、`state.slot["identity_error"]`
（此前恒为 None）现在是**同一份事实** ✓。
③ **OPEN-2（有效准入）**：`observed_authority`（runner :2150-2224）把**原始事实**放进
`state_admission` / `state_blocked_reason`，`admission` / `blocked_reason` 变成**有效视图**：
快照稳定 ⇒ 原始值；**有锁 ⇒ BLOCKED / LOCK_IN_PLACE**；**状态被改写或历史不可证 ⇒ UNKNOWN / 精确的
`snapshot_reason`**；⇒ **stable 为 False 时永不是 READY** ✓。消费方逐个核对、**raw 与 effective 互不覆盖**：
`status`（:3217 起，三个早退分支无原始事实 ⇒ `state_admission="UNKNOWN"`、`state_blocked_reason=None`）、
`run` 载荷（:5008-5012：state_admission / state_blocked_reason 与 admission / blocked_reason 并列）、
`failed_transaction_observation`（:2294 只嵌入观察，不改写其字段）；
**事务自身的优先位仍在**：观察不到时 `AUTHORITY_OBSERVATION_UNAVAILABLE` 第一；
`COMMIT_CLEANUP_BLOCKED` / `COMMIT_DURABILITY_UNKNOWN` 以**原始值为 READY** 为前提且**优先于**快照的通用判定
⇒ 既有 `COMMIT_CLEANUP_BLOCKED` 语义不变；**READY 正控不变**（真完成且稳定的发布仍是 READY，handoff 侧同样）。
**未动**：状态里的 admission 事实本身、原始可见字节**不升级为提交证明**、契约阶段与冻结字段表**零改动**、
共享快照架构**未重写**、**未新增权威 / 锁** ✓。
④ **用例改动（只改断言，名字一条未动）**：`test_an_observation_of_an_authority_that_a_successor_advances_is_not_ready`
此前断言的是 **OPEN 行为本身**（"`admission` 仍是第一次读到的 READY"）⇒ 现在断言 **原始 READY + 有效 UNKNOWN +
blocked_reason "STATE_REWRITTEN" + stable False**，并显式断言有效值不是 READY；真实观察窗口（合法后继事务推进
slot 后释放锁）、原 `run-terminal` 与后继 `run-starting` 都在、无 `run-admitted` 全部不变；
`test_the_original_anchor_is_disclosed_while_a_successor_holds_the_lock` **新增** raw/effective 并列断言
（observed.state_admission READY / observed.admission BLOCKED / payload.state_admission READY）；
`test_a_proc_identity_that_cannot_be_read_keeps_its_errno` ⇒ **detail 由 `RecorderIdentityError` 改为
`OSError`**（原始类型）+ 新增 `carrier_type == "RecorderIdentityError"`；
`test_a_boot_id_that_cannot_be_read_after_the_child_keeps_its_errno` ⇒ 新增 detail `OSError` + carrier_type；
`test_an_unreadable_recorder_epoch_keeps_its_errno_and_waits_once` ⇒ 新增 carrier_type `OSError`（兜底）；
`test_an_ordinary_error_after_the_child_is_a_structured_refusal` ⇒ 新增 detail `RuntimeError` +
**slot 与 epoch 的 identity_error 相等**；`test_an_ordinary_error_after_the_child_never_skips_the_owner_wait`
⇒ 文本断言由 `detail` 改到 `message`（**文本仍被保留且仍被断言**）+ 新增 detail `RuntimeError` ✓。
⑤ **静态完成门**：**admission 163 / handoff 92**，与冻结 HEAD 逐名比对 **removed = []**、无重名 ✓，
本轮**未新增/未删除/未改名**任何用例；selftest 标签未动 ✓；四文件 **AST 通过** ✓、**symtable 零未定义全局** ✓；
**94 处替换**逐个核对（生产签名 → 替换签名 → 转发参数）⇒ **不兼容清单为空** ✓（本轮**生产签名零改动**，
23 处 `commit_event` 包装仍完整传 `terminal_anchor` ✓）。
⑥ **五源摘要（从磁盘重读后计算）**：runner **`b00d7ae8724b0d8f5f7724fd2122f15260da94f8a8f8451e7081ed80237e91d6`**
（5132 行，**本轮已改**）、checker `4c204faa0cd6aebb77b787e47a99999d0eb688a26ae551df71700022fef86700`（未动）、
admission 测试 **`e7af4bec225c31ee8a239ace4779dab634f8c8a93b6e013e4f024126e9d9c34d`**（6039 行，**本轮已改**）、
handoff 测试 `6146fccc3a9ab07abbe218017a4a1f20e278b99c7e8c769e814585f7d6ade3d2`（未动）、
helper `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326`（未动）；
OWN 报告 `105704d005df757b5e303e7999077e8ed623f7eb159b5bfa0c23225a82d0f787`（6071 行，§56）；
HEAD 仍 `7ba8d5de…` ✓、6 modified + 6 untracked ✓、旧 capture 未改未删 ✓；
**改了生产 ⇒ 034 的 release 仍钉着旧字节 ⇒ 下一份 release 须按新摘要生成** ✓。
⑦ **未执行与不得声称**：本轮**一次都没跑过** ⇒ **四处生产改动区域（观察 / status / run 载荷 / epoch 处理器）与七处用例改动从未对新字节运行过 ⇒
NOT_RUN，不是 PASS** ✓；静态 163 / 92 与 034 旧字节实测**不可混谈** ✓；034 的“生产正确”结论**只限其观察** ✓；
**不签独立 L2 / 阶段 / 业务 PASS** ✓，**不推进 L2/L3/R6** ✓；请 MAIN 核齐后发**新的 035**
（**不得续用 034 release**）✓。

---

## 本轮（post035 三处夹具修正：合法后继 / 精确快照时点 / owned close 计数）— task_9cccb05a10e8 / ctx_e3f9130e245f

① **范围**：只改 **admission 测试**与**两份 OWN 报告**；**生产 runner/checker/handoff/helper 与 651 源 / 8 pins /
合同 / 旧捕获 / 原 recorder+observer / B 全只读未动** ✓；**WRITE_ONLY：未跑任何测试 / CLI / 自检 / helper /
动态导入 / 真实 FS 能力 / 服务 / R6 / 产品** ✓；**未做 Git 变更或清理** ✓；HEAD 仍 `7ba8d5de…` ✓、
**6 modified + 12 untracked**（034 与 035 的 B1 原件）保留 ✓；起点事实取自 MAIN 的
`MAIN_CAPTURE_VERIFICATION.json`（B1 = 163 tests / 2F+1E、outer 2 / inner 1 / wait 1 / CLEAN /
metadata_ok false、B2/B3 NOT_RUN、`current_hash_mismatches: []`）✓。
② **①status 例不再写非法后继 state**：夹具改为**真实合法后继** —— 新增**测试内 helper**
`commit_a_legal_successor`（**类内方法，两个用例共用**；真实形参 `self, authority,
run_id="run-successor", command_id="direct", basename="capture-successor"`；闭包只读 `run_delivery` 与
`Path`、写 `self`；**无全局状态**），它用**真实 `AuthorityLock` + 真实 `commit_event`** 推进 slot
（STARTING 字段齐全、`terminal=None`、`publication=NONE`、**沿用原 binding** 的
release_sha256/owner_task/generation、head 与 journal 由生产自己接上）并**释放锁**（helper 结束前断言
锁已不存在、新 state 可读且准入 BLOCKED）⇒ 不再手写 state/journal；
目标仍是 **exit 2 / `STATUS_SNAPSHOT_UNSTABLE` / `detail.reason = state_changed`**；
**status 无写与后继事件分别计数**（journal 记录数 = 前 + 1，新增那条 `action=run-starting`、
`detail.run_id=run-successor`）⇒ 不再用「后继不存在」掩盖 status 无写 ✓。
③ **②观察窗口命中 `STATE_REWRITTEN`**：夹具改为**包装真实 `committed_journal_records`** —— 先取
**旧 state 对应的真实完整 records/problems**（断言无 problems ⇒ 旧前缀合法），**再**做同一 helper 的
**真实合法后继**（真实锁 + 真实 commit + 真实释放），**最后返回原来那份真实结果** ⇒
**没有把结果 mock 成所需值**；观察者已读完 state + journal，第二次 state 摘要读到新值 ⇒
`snapshot_reason` 与 `blocked_reason` **都是 `STATE_REWRITTEN`**、`stable` 为 False、
`state_admission` **READY**（原始）/ `admission` **UNKNOWN**（有效）且非 READY、原 `run-terminal` 与
后继 `run-starting` 都在 journal ✓。**重入守卫**：两处调用点各有独立守卫（status 例
`successor["done"]` + `reads["n"] == 2`；observation 例 `successors["n"] == 0` 且**先置 1 再调后继**），
后继自己的 commit 会回到被包装的读/前缀读，守卫使其不再触发 ✓。
**按 run 计数**：原用例「journal 里没有 `run-admitted`」与事实不符（首个 run 确实发布了一次，见 035
日志 observation 的 `committed_action=run-admitted`、`state_admission=READY`）⇒ 改为**整链恰 1 条
`run-admitted` 且属于 `run-a`**、**后继自己的事件恰 1 条且只是它的 `run-starting`**、`run-starting` 共 2 条 ✓。
④ **③owned close 计数**：注入只落在**owned 句柄的关闭语义区间** —— 包装真实 `_close_handle` 设置
「当前正在关闭 owned lock fd」的上下文并**原样转发真实 helper**（`fd` 与 `role` 完整转发），
`os.close` 的实际 seam **仅在该区间**故障（errno 9）；**读回句柄照常关闭**并按各自身份单独计数
（`closes["readback"]`）⇒ `closes["owned"] == 1`（**原 owner 句柄恰关一次**）、`closes["readback"] >= 1`；
**关于 fd 号重用**：注入**不以 fd 号为键**，窗口内不含任何其它 open/close ⇒ 号不可能在窗口内被重用，
窗口本身即「谁在关这个句柄」的证明 ✓；`release_errors` 阶段 `["close","unlink"]`、errno `[9,13]`、
**主 fsync errno 5**、`clearance == HELD`、外来锁不删、无 child 全部保留 ✓；补丁只在上下文管理器内、
只在这一条用例生效，既有另两处 `_close_handle` 替换（:1903、:3783）未动 ✓。
⑤ **静态完成门**：**admission 163 / handoff 92**，与冻结 HEAD 逐名比对 **removed = []**、无重名 ✓，
本轮**未新增/未删除/未改名**任何用例（新增的是**非 test 前缀**的 helper 方法）✓；selftest 标签未动 ✓；
AST 通过 ✓、**symtable 零未定义全局** ✓；**95 处替换**逐个核对（生产签名 → 替换签名 → 转发参数）⇒
**不兼容清单为空** ✓（本轮新增的 `committed_journal_records`（authority, head）与 `_close_handle`（fd, role）
与生产签名逐字一致，真实 helper 以原参数转发）✓。
⑥ **五源摘要（磁盘重读）**：runner `b00d7ae8724b0d8f5f7724fd2122f15260da94f8a8f8451e7081ed80237e91d6`
（**未动**）、checker `4c204faa0cd6aebb77b787e47a99999d0eb688a26ae551df71700022fef86700`（**未动**）、
admission 测试 **`8d4c13a431b108eaa1182a75fefee8608ff249d5740aac889a06fb6118bda63b`**（**本轮已改**）、
handoff 测试 `6146fccc3a9ab07abbe218017a4a1f20e278b99c7e8c769e814585f7d6ade3d2`（**未动**）、
helper `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326`（**未动**）
⇒ 四个只读源的摘要与 035 release 所钉**完全一致** ✓；OWN 报告 `941493ee78499c66eaf7bd7764e333b9d9c53bd0954b32d5d48a4682bf724385`（6184 行，§57）。
⑦ **未执行与不得声称**：本轮**一次都没跑过** ⇒ **三处夹具修正与新增 helper 从未对新字节运行过 ⇒
NOT_RUN，不是 PASS** ✓；静态 163/92 与 035 实测**不可混谈** ✓；035 的结论**只限其观察** ✓；
**不签独立 L2 / 阶段 / 业务 PASS** ✓，**不推进 L2/L3/R6** ✓。本轮**只改测试与 OWN** ⇒
**生产字节未变**（035 的 release 仍钉着同一生产字节），但 **035 的 capture 名已被占用**
⇒ 请 MAIN 核齐后发**新的 036**（**不得复用 `proc0-l1-*-035` 的 capture 名**）✓。

---

## 本轮（post036 十处失败同批修正：类型/绑定分开、分支读取分层、自检全表对齐）— task_c431644a21c1 / ctx_209935e2a036

① **范围**：只改 **checker（仅 self_test 的 expect 字符串）**、**handoff 测试**与**两份 OWN 报告**；
**runner / admission 测试 / helper / 其余 651 源 / 8 pins / 合同 / 旧捕获 / 原 recorder+observer / B 全只读未动** ✓；
**WRITE_ONLY：未跑任何测试 / CLI / self_test / helper / 动态导入 / 真实 FS 能力 / 服务 / R6 / 产品** ✓；
**未做 Git 变更或清理** ✓；HEAD 仍 `7ba8d5de…` ✓、**6 modified + 24 untracked**（034/035 B1 与 036 B1/B2 共 24 件原件）全保 ✓；
起点事实取自 MAIN 的 `MAIN_CAPTURE_VERIFICATION.json`（B1 163/0/0 metadata_ok true、B2 92 tests/10F、B3 NOT_RUN、R6 NOT_RUN、
`current_hash_mismatches: []`）✓。
② **先核准确依赖层（032 的「读了 14 件 ⇒ 生产错误」不直接采纳）**：真实顺序是
`check_stage_release → check_slot_chain → check_failure_artifact_declaration → check_capture →
check_sidecar → read_run_credential → check_terminal_receipt → check_failure_artifact`，
**一个 slot 被拒只结束它自己那条分支** ⇒ **capture 六件与 sidecar 原内容在 sidecar 失败前已读是合法的**，
被拒的 sidecar 只让**本 run 的** credential/receipt/failure artefact 不再被读，**别的 run 的合法证据照读**
⇒ 036 的「14 件」**不是生产缺陷**；**checker 的生产读取流程与 validator 零改动** ✓。
③ **十处修正（逐个映射见 OWN §58.3）**：① 关系诊断改为现生产的精确措辞
（`the authority phase must follow the live slot` + 并列断言 `a ready state cannot hold a live slot`，
**不泛化为任意 error**，全局零业务证据保留）；② sequence 例改为字段矩阵的真实措辞
`the authority field sequence is not an integer`（关系层那条在该顺序下不可达），
**生产严校验未放宽**；③/④ terminal 与 admission 的 `generation` 改为**同类型错值**（原 int **+1**），
`rewrite_journal` 的缺省值即为此（**类型拒绝仍由既有严格类型例证明，旧 binding 义务未丢**），
命中 `the terminal/admission event does not carry generation`；⑤⑥ credential 的 `inner_exit`/`generation`
同样改为**合法整数错值**，命中 `the credential inner exit differs from the sidecar` /
`the credential belongs to another generation`；⑦ 循环后的独立 `inner_exit` probe 也用**类型正确的错值**
（**精确 sidecar 差异、目标 receipt 零读、独立 run receipt 仍读**，每轮恢复原字节、hash 级联前置说明保留）；
⑧ sidecar 的 `generation` 同理 ⇒ `the sidecar belongs to another generation`；
⑨ sidecar 关闭故障例：故障窗口**绑定目标 run**（`chain-run-pass`），**独立 run 的 sidecar 在窗口外不被注入**、
**不按共享 dev/ino 波及读回与别的 run**，**祖先 fd 恰关一次**（`hits == 1`），
断言改为**按路径**：目标 credential / receipt **未被读**、独立 run 的 receipt **仍被读**，
并补**正控**（同一次用例里先跑正常链，断言目标 sidecar 与独立 receipt 都被读）+ 恢复后正控 ⇒
**未把 checker 改成「第一错全链停」**；⑩ checker 的 `self_test()` 标签
`the_committed_head_names_no_event` 的旧预期属于**journal 层**而**状态关系层先拒**
⇒ 标签与反例目标**保留**，预期改为真实先到的 `a committed head must name its event`。
④ **self_test 32 标签全表静态对照（OWN §58.4）**：正控 1 条仍要求**真实** `check == []`；
**31 条拒绝标签名与数量全保**，逐条映射真实 validator 与目标诊断；
**6 处 expect 被收紧**到该标签自己的诊断（`the sidecar path is not the derived location` /
`the capture path is not the derived location` / `the failure artifact path is not the derived location` /
`the sidecar is not a JSON object` / `the credential is not a JSON object` /
`sidecar inner exit 5 differs from the original capture exit`），
**1 处修正**（committed head 的关系层措辞）；**没有任何 expect 被弱化成任意非空、没有标签被删、
没有 mock `check` 的结果**；合成 fixture 的 state 17 字段与类型、严格整数、资格前置等前提**逐项静态核对合法** ✓。
⑤ **静态完成门**：**admission 163 / handoff 92**（removed=[]、无重名、未增删改名任何用例）✓；
selftest 的 1 正控 + 31 拒绝标签未动 ✓；四文件 **AST 通过** ✓、**symtable 零未定义全局** ✓；
**95 处替换**逐个核对 ⇒ **不兼容清单为空** ✓（新包装 `armed_check_sidecar(root, evidence, stage,
stage_sha, capture_result, problems)` 与生产 `check_sidecar` 的六个位置参数**逐字一致**且按原参数转发 ✓，
`failing_close(fd, *args, **kwargs)` 亦原值转发 ✓）。
⑥ **五源摘要（磁盘重读）**：runner `b00d7ae8724b0d8f5f7724fd2122f15260da94f8a8f8451e7081ed80237e91d6`（**未动**）、
checker **`e8c5759948d75f037dca40d5587694a41b78a17c353126a5dfe639ae136f6578`**（**已改：仅 self_test 的 7 处 expect + 2 行注释**）、
admission 测试 `8d4c13a431b108eaa1182a75fefee8608ff249d5740aac889a06fb6118bda63b`（**未动**）、
handoff 测试 **`5987dc50ffccc8fb822a461c77e9461b32d5413acd21116803da5591a9307a97`**（**已改**）、
helper `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326`（**未动**）
⇒ 三个只读源与 036 release 所钉一致 ✓；**checker 与 handoff 测试的 pin 已过期 ⇒ 037 必须重新钉** ✓；
OWN 报告 `16cf3ea62646b7d66fd47e07f9c171d51a5e36cad8a3e33c1ae169da809bb8ce`（6328 行，§58）。
⑦ **未执行与不得声称**：本轮**一次都没跑过** ⇒ **十处修正与 32 标签对照从未对新字节运行过 ⇒ NOT_RUN，不是 PASS** ✓；
**静态全表审查 ≠ 运行全过** ✓；036 的实测只证明它自己那套字节 ✓；
**不签独立 L2 / 阶段 / 业务 PASS** ✓，**不推进 L2/L3/R6** ✓；
**B3 仍待新的 037 的独立命令**（B2 里的 self_test 调用不是 B3 的结论）✓。
请 MAIN 核齐后发**新的 037**（**不得复用 `proc0-l1-*-036` 的 capture 名**，须按本轮新字节重新钉 release）✓。

---

## 本轮（post037 单点 selftest 期望拼写修正，WRITE_ONLY）— task_d0462507ca61 / ctx_3fc5b5ed0b1c

① **范围**：只改 `tools/check-delivery-spec.py` 里 `self_test` 的 `credential_is_not_an_object`
**这一条 expect 字符串**（`the credential is not a JSON object` → **`the run credential is not a JSON object`**，
生产 `read_run_credential` 的真实诊断在 :1771）+ 两份 OWN 各一段简短事实；**其余源 / 测试 / helper /
合同 / 8 pins / 原 recorder+observer / 旧票 / 所有 capture / B 全只读未动** ✓；
**未跑任何测试 / CLI / selftest / helper / 动态导入 / FS 能力 / 服务 / R6** ✓；**未 Git、未清理** ✓；
HEAD 仍 `7ba8d5de…` ✓、**6 modified + 36 untracked**（034/035 B1、036 B1/B2、037 B1/B2 共 36 件原件）全保 ✓。
② **静态证明**：diff **1 删 1 增**；57 个顶层函数中**只有 `self_test` 的 AST 变了**，
`read_run_credential` / `check` / `check_sidecar` / `read_constrained_bytes` 等**生产函数 AST 逐字不变**、
模块级语句不变 ✓；**标签名 / 顺序 / 32 标签计数（1 正控 + 31 拒绝）/ 正控 / 其余 30 条 expect 未改** ✓；
**163 / 92 用例名未变** ✓；AST 通过 ✓、symtable 零未定义全局 ✓。
③ **更正事实**：上一轮 OWN §58.4 的「32 标签全表静态对照」**在这一行上是遗漏**（按同族措辞类推、
没有逐条从磁盘读生产那条消息本身）⇒ 该表其余行**未重新逐条复核**，**不作「全表已核」的宣称**。
④ **未执行**：B1/B2/B3、self_test 全部 **NOT_RUN**；**B3 仍 NOT_RUN**；**L2 仍 REQUEST_CHANGES**，
**不据此宣称生产无缺陷** ✓；新 **038** 票才可执行（**不得复用 `proc0-l1-*-037` 的 capture 名**）。

---

## 本轮（post038 批次修复：1 BLOCKER + 7 MAJOR 一次整批）— task_c431644a21c1 / ctx_3c111dddf5ef

① **范围与基线**：起点 **HEAD `68558fee45ed0d190b2a2ccbf572a5d7643a5ee5`**、分支
`agent-driven/main-a-integration`、**工作树 clean（0 条 porcelain）**，与 MAIN 的 `MAIN_REPAIR_BASELINE.json` 一致 ✓；
只改**允许的六路径**（runner、checker、admission 测试、handoff 测试、两份 OWN 报告）；
**helper / 原 recorder / 原 observer / 合同 / pins / 流程 / spec / 公用产品代码 / 所有历史 capture / B 全只读未动** ✓；
**未写 B** ✓；**未 reset / stash / clean / checkout** ✓；**WRITE_ONLY：未跑任何测试 / CLI / 自检 / helper /
动态导入 / 真实 FS 能力 / 信号 / kernel / Host / media / browser / R6 / 产品，未生成或复用 capture，
未起子 worker，未换供应商** ✓；静态检查只用 `ast` 与 `symtable`（不生成 pycache）✓。
② **八项都在生产上闭合（逐条实现 / 函数 / 直接测试见 OWN §60.2 与 §60.7）**：
**P038-04 BLOCKER**：两端新增 phase / slot.phase / admission 枚举与 head 序号的严格整数护栏
（runner `SLOT_PHASES` :75-79、槽相位 :771-777、head 护栏 :721-727；checker `AUTHORITY_STATE_PHASES` /
`AUTHORITY_SLOT_PHASES` / `AUTHORITY_ADMISSIONS` :68-73、顶层相位与准入 :719-726、槽相位 :811-817）⇒
**从有效 TERMINAL/CLEAN/COMMITTED 只改 slot.phase=IDLE 两端都在 authority 层拒绝**，非法类型
（null/bool/float/str/list/object）**不产生 TypeError** ✓；
**P038-01**：runner `committed_journal_records` 的 UTF-8 解码失败转严格历史失败（:1969-1977）、
`observed_authority` 的**最后独立锁探测**优先（:2215-2224）、checker `read_journal_events` 同改（:601-609）✓；
**P038-02**：`RUNTIME_RECEIPT_INTS` 补 `recorder_wait_returncode`（:692）、收据整数门**结束该分支**
（:2145-2152）、收据序号类型门（:1131-1136）⇒ 消除 `int <= str` 的 TypeError ✓；
**P038-03**：checker 全局历史允许**从未合格**的终态携带 `inner_exit = null`（:1064-1075），bool/float/缺失仍拒 ✓；
**P038-05**：checker 的 **authority state / stage / capture suffix** 三个读取调用点保留 missing 与 unreadable 的
区别并转发首错与清理错（:651-656、:991-996、:1241-1246、:1700-1722）✓（完整 catch 清单见 OWN §60.4）✓；
**P038-06**：runner NO_CHILD 的**统一输出路径**（:4262-4292）——真实提交过的事务其事件 / 序号 / PROVEN /
clearance 总是披露，`record_commit` 的观察失败单独呈报 ✓；
**P038-07**：两端对晚取消 `detail.terminal_sequence` 的**严格整数**门（runner :2428-2441 新 reason
`PUBLICATION_EVENT_ANCHOR_INVALID`；checker :1175-1185）⇒ 浮点 n.0 / bool / str 不再靠 `==` 通过 ✓；
**P038-08**：`compare_epoch_identity` 新函数 + `compare_slot_epoch(slot, epoch, owner_epoch=None)`
把槽内**嵌套 epoch**、扁平 epoch 字段、owner 已核 epoch 与收据同缓冲 epoch 绑在一起
（:2914-2936、:2938-2996、:4931-4933）；`_write_receipt` 返回**producer 原字节的摘要**，
写后读回必须一致（:3909-3910、:3941、:4844-4862）✓。
③ **新增 16 条用例（admission 8 + handoff 8）**，每条在 OWN §60.7 记录了合法生产前置、只改一处的字段或故障、
目标真实调用点、该层以下须保持有效的 hash / 身份 / 绑定、预期诊断与未读 / 不变事实、正控；
**「旧实现不会到达该层」是从代码推出的静态判断，未写成运行结论** ✓。
④ **静态完成门**：**admission 163 → 171 / handoff 92 → 100**，与起点逐名比对 **removed = []** ✓；
`self_test` 的 **1 正控 + 31 拒绝标签名全保**、27 条精确 expect **在本轮新生产中逐条静态存在**、无标签删除 /
无 expect 放宽 / 无 mock check（OWN §60.6）✓；四文件 **AST 通过** ✓、**symtable 零未定义全局** ✓；
**101 处 mock 包装**逐个核对（生产签名 → 替换签名 → 转发参数）⇒ **不兼容清单为空** ✓；
本轮唯一的生产签名新增是 `compare_slot_epoch(..., owner_epoch=None)`（**可选**、既有调用点全兼容、未被任何测试包装）✓；
既有 23 处 `commit_event` 包装仍完整转发 `terminal_anchor` ✓。
⑤ **五源 SHA（磁盘重读）**：runner `1e2a37bd1e8b5ecf67d387d88d9bdd56932cc9f0eb4da40584f07c8f6772ce71`、
checker `fd311f7b633863b2cc20605333fba49920486dbcaca7c5c8dd8c38dd8fafe8c9`、
admission 测试 `cb191636fb78c8de27810ea167094e470e8a1a68a8e0f19fbd5007ecadbbb6f2`、
handoff 测试 `01d62624c514b79e33c1511abedb831212fb02c93a3146d65a75632a88c37e13`、
helper `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326`（**未动**）；
OWN 报告 `bcd7d1d4baf117be857f4a483f5aa9e6a5b920a26e05d46439e70b5f9018342a`（6503 行，§60）。
**六路径 diffstat**：runner +170/-、checker +89/-、admission 测试 +410、handoff 测试 +494/-、
OWN 报告 +159、OWN 交接件 +58 ⇒ 合计 **1334 insertions / 46 deletions** ✓；
**HEAD 仍 `68558fee…`** ✓、**无 Git 索引 / 提交 / push** ✓、**未清理** ✓；
651 源 / 8 pins / 合同 / 原 recorder+observer / **所有历史 capture 未改未删** ✓。
⑥ **未执行与不得声称**：本票**一次都没跑过** ⇒ **八项生产改动与 16 条新用例从未对新字节运行过 ⇒ NOT_RUN，
不是 PASS** ✓；**静态全表审查 ≠ 运行全过** ✓；038 的三门全绿只证明它自己那套字节 ✓；
**本票不能自签复审**：L2 仍 `REQUEST_CHANGES_PENDING_REVALIDATION`，**不签独立 L2 / 阶段 / 业务 PASS** ✓，
不推进 L2/L3/R6 ✓；**无 OPEN 遗留**（八项都改了生产，不是只改测试）✓。
⑦ **剩下的事**：本批到此**停止写入** ✓；请 MAIN 静态核齐后发**新的 bootstrap039 预约与身份绑定 grant**
（生产字节已变 ⇒ **必须按新摘要重新钉 release**，且不得复用旧的 capture 名）✓。

---

## 本轮（post038 交还静态缺项修正：收据写者的返回值形状）— task_e86a5c79de97 / ctx_f60845cf741f

① **范围**：只改 `tests/process/test_delivery_admission.py`（三处）与两份 OWN 报告；
**生产 runner / checker 与 handoff 测试、helper、合同 / pins / 原 recorder+observer / 所有历史 capture / B 全只读未动** ✓；
起点 **HEAD `68558fee45ed0d190b2a2ccbf572a5d7643a5ee5`**、沿用本票之前的六路径 dirty 增量 ✓；
**WRITE_ONLY：未跑测试 / CLI / self_test / helper / 动态导入 / 真实 FS 能力 / 产品 / R6，未生成 pycache，
无 Git 索引 / 提交 / push，未清理，未重跑任何旧 capture** ✓。
② **MAIN 实发现**：`_write_receipt` 在 post038 批次里改为返回 `(path, producer_sha)`，
而 `test_the_per_run_receipt_is_created_once_and_never_overwritten` 仍按旧形状用
（`first.is_file()` / `first.read_bytes()`）⇒ **必然 AttributeError**。
**与 OWN 的冲突**：post038 §60.5 的「101 处包装核对 ⇒ 不兼容清单为空」**只覆盖签名与转发参数，
没有覆盖返回值的形状** ⇒ 该句在返回形状这一层**不成立**，本票更正：
**签名兼容 ≠ 返回形状兼容**；凡**直接使用返回值**的生产函数，形状变化必须逐个调用点核对 ✓。
③ **修正点（生产未动，只在 admission 测试三处）**：
① `test_the_per_run_receipt_is_created_once_and_never_overwritten`：**显式解包**
`first_path, first_producer_sha = _write_receipt(*args)`，并**新增断言**
`first_producer_sha == run_delivery.sha256_bytes(content)`（producer 的摘要就是盘上字节的摘要），
**保留**「第二次写被拒」与「盘上字节不被第二写覆盖」两条原断言 ✓；
② 包装 `receipt_then_interleave`：**返回元组**（透明透传）✓；
③ 包装 `receipt_then_cancel`：**返回元组**（透明透传）✓。
④ **全部实际调用逐个静态核对（OWN §61.3 的 12 行表）**：生产定义 :3876、生产直接调用 :4844（显式解包两个值 ✓）、
测试直接调用 4 处（1 处**使用返回值** ⇒ 已解包；3 处**返回值不用** ⇒ 不受形状影响）、
包装 4 处（3 处**返回元组** ✓、1 处抛异常 ✓）、handoff 与 checker **无调用** ✓；
**本批其它生产改动的返回形状逐一核对后只有 `_write_receipt` 一处变了**
（`compare_slot_epoch` 仍返回问题列表、只多**可选**参数；`observed_authority` 仍返回字典、只**增**两个键；
`committed_journal_records` / `check_admission_event` / `check_terminal_receipt` / `read_run_credential` /
`failed_transaction_observation` / `_close_handle` 形状均未变）✓。
⑤ **摘要与测试清单**：runner `1e2a37bd1e8b5ecf67d387d88d9bdd56932cc9f0eb4da40584f07c8f6772ce71`（**未变**）、
checker `fd311f7b633863b2cc20605333fba49920486dbcaca7c5c8dd8c38dd8fafe8c9`（**未变**）、
admission 测试 **`f07cac3e9970d6d5c5414272a7face0c80962d861e136e31e7de78c187694065`**（**本票已改**）、
handoff 测试 `01d62624c514b79e33c1511abedb831212fb02c93a3146d65a75632a88c37e13`（**未变**）、
helper `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326`（**未变**）；
OWN 报告 `239056d37c78eb6fd65e2f8bdf337b7f1eff9fa2e0198cc5eca66597e043f244`（6587 行，§61）。
**测试清单 admission 171 / handoff 100**，与起点逐名比对 **removed = []** ✓，本票未增删改名任何用例 ✓；
四文件 **AST 通过** ✓、**symtable 零未定义全局** ✓、**101 处包装**签名与转发参数核对**两层（签名 + 返回形状）均为空** ✓；
六路径 diffstat **1479 insertions / 54 deletions** ✓；**HEAD 仍 `68558fee…`** ✓。
⑥ **未执行与不得声称**：本票**一次都没跑过** ⇒ **三处修正与断言从未对新字节运行过 ⇒ NOT_RUN，不是 PASS** ✓；
**不得写「已通过 / 已修复」** ✓；post038 的八项修复**同样仍未动态验证** ✓；
**不构成独立复审**，**不签独立 L2 / 阶段 / 业务 PASS** ✓，不推进 L2/L3/R6 ✓。
⑦ **剩下的事**：本票到此**停止写入** ✓；请 MAIN 静态核齐后再派 **bootstrap039 预约与身份绑定 grant**
（生产字节与上一轮相同 ⇒ release 仍须按上列四个摘要重钉）✓。

---

## 本轮（post039 单点测试修正：NO_CHILD 观察故障打在真实模块缝）— task_e1e9cff316e0 / ctx_73b54f8ca081

① **范围**：只改 `tests/process/test_delivery_admission.py` 里**那一条用例**与两份 OWN 报告；
**生产 runner / checker、handoff 测试、helper、原 recorder+observer、合同 / pins、所有历史 capture、B 全只读未动** ✓；
起点 **HEAD `68558fee45ed0d190b2a2ccbf572a5d7643a5ee5`**、**六路径 dirty 增量保留**（039 的六件 B1 原件也原样保留）✓；
**未 reset / stash / clean / checkout、无 Git 索引 / 提交 / push、未开子 worker** ✓；
**WRITE_ONLY：未执行 / 未导入**测试 / self_test / CLI / helper / observer / recorder / 真实 FS / kernel / Host /
产品 / R6，**只做源码编辑与 AST / compile / 文本静态检查**（不生成 pycache）✓。
② **MAIN 实发现与我的更正**：新增用例打了 `run_delivery.record_commit`，而它是 `command_run` 内部的
**嵌套函数**（runner :4018-4023），**不是模块属性** ⇒ `mock.patch.object` 在场景开始前抛 AttributeError ⇒
**该用例从未触达生产** ⇒ 039 的 B1 实测 **171 tests / 1 error**、**P038-06 的生产改动仍未被验证** ✓。
**我上一份 OWN 的「101 处包装核对 ⇒ 不兼容清单为空」只核了签名与转发参数、没核属性归属** ⇒
该句在「目标是否真是模块属性」这一层不成立，本票补上并更正 ✓。
③ **修正点（生产未动）**：补丁目标换成**模块级真实存在**的 `run_delivery.commit_observation(observation, lock)`
（`record_commit` 内部唯一调用的函数）⇒ 在这里抛错**就是** `record_commit` 抛错，
命中的正是 `finally` 里 `except Exception` → `no_child_observation_error` 那条路径 ✓；
包装**先正常调用真实实现**取得真实观察，再以**真实事实**定位目标：读 journal 取**真的被提交的
`run-no-child` 记录的 event_id** 与观察的 `commit.event_id` 比对 ⇒ 相等即命中（**不用「第 N 次调用」作唯一判据**），
`target is None` 时**不命中**、透明透传；命中时**只抛一次**普通 RuntimeError，其它观察**全部透明透传**，
**BaseException 不被吞** ✓；**没有 create=True、没有伪造属性、没有改生产只为测试可补丁** ✓。
**保留并补齐**：原 Popen errno 13、NO_CHILD 真实事件 / 序号 / PROVEN / clearance / cleanup、观察错单列、
无 child 无 wait **全部保留**；**新增**「目标命中计数恰一次」「预约观察成功透传」
「盘上原 NO_CHILD 事件与客户端锚对应（event_id 与 sequence）」三条 ⇒ **避免目标 seam 根本没发生的假绿** ✓。
④ **静态核对属性归属**：AST 取两个测试文件里每个 `mock.patch.object(<生产模块>, "<名字>")` 的模块别名与属性名，
与生产模块**顶层定义 / 顶层赋值 / 顶层导入**的名字集合比对（**嵌套函数不在其中**）⇒
共 **93 处**、**不合法目标 0 处**（修正前 1 处，即 admission :6393 的 `record_commit`）✓；
**生产模块的嵌套函数（永不可作补丁目标）**：runner `record_commit` / `record_failed_commit` / `common`；
checker `write_capture` / `write_bootstrap_sidecar` / `write_runtime_sidecar` / `write_journal_event` /
`write_admission_event` / `write_authority_state` / `write_runtime_extras` ✓；其余 92 处未作任何改动 ✓。
⑤ **关于 B3 的更正（039 报告的推断缺依据）**：039 写过「按同一 self_test 入口，它预期会在同一条断言上失败」
⇒ **撤回**：**B3 只运行 `checker --self-test`，不执行 admission 测试** ⇒ admission 的 AttributeError
**不可能**让 B3 失败 ⇒ **B3 本轮与上一轮都未运行、结果未知**，本票**不推测实测结果、不自行改 checker** ✓；
**静态自检**：self_test 的 **30 个 reject 标签**中 **27 个带精确 expect**，其 expect 字符串
**在当前生产中逐条仍存在**（静态核对，**未执行**）✓；上一轮批次改过的那一条
`the_committed_head_names_no_event` 现期望 **`a committed head must name its event`**（checker :759 的状态
**关系层**真实措辞；同一事实下 journal 层的 `the committed head names no event`（:1096）在现顺序下不可达）⇒
**静态上没有可证明的 self_test 缺项**；若 MAIN 认为那条 journal 层消息应当可达，那是**生产的措辞选择**
（validator 只读 ⇒ 本票不改），请 MAIN 裁决 ✓。
⑥ **摘要与清单**：runner `1e2a37bd1e8b5ecf67d387d88d9bdd56932cc9f0eb4da40584f07c8f6772ce71`（**未变**）、
checker `fd311f7b633863b2cc20605333fba49920486dbcaca7c5c8dd8c38dd8fafe8c9`（**未变**）、
admission 测试 **`48bb7a6348fdc6045fb4204ea73c3ae58bde52b0157e6ac2c6d188e7adfb66d0`**（**本票已改**）、
handoff 测试 `01d62624c514b79e33c1511abedb831212fb02c93a3146d65a75632a88c37e13`（**未变**）、
helper `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326`（**未变**）；
OWN 报告 `003a203bcd5671299b9a9db3479637461229367213535c83be05085caebc9933`（6696 行，§62）；
**测试清单 admission 171 / handoff 100**，与起点逐名比对 **removed = []** ✓，本票**未增删改名任何用例** ✓；
四文件 **AST 通过** ✓、**symtable 零未定义全局** ✓；六路径 diffstat **1701 insertions / 54 deletions** ✓；
**HEAD 仍 `68558fee…`** ✓。
⑦ **未执行与不得声称**：本票**一次都没跑过** ⇒ **三处修正与新增断言从未对新字节运行过 ⇒ NOT_RUN，不是 PASS** ✓；
**P038-06 的生产改动仍未被动态验证** ✓；039 的 B1（171 / 1 error）是**上一套字节**的结果 ✓；
**不构成独立复审**，**不签独立 L2 / 阶段 / 业务 PASS** ✓，不推进 L2/L3/R6 ✓；**没有 429** ✓。
⑧ **剩下的事**：本票到此**停止写入** ✓；请 MAIN 静态核齐后另给 **bootstrap040 预约与身份绑定 grant**
（**不得复用 `proc0-l1-*-039` 的 capture 名**；生产字节未变，release 仍须按上列摘要重钉）✓。

---

## 本轮（post040 三处测试闭环修正：保生产类型门与真实目标前置）— task_cb4515635d0d / ctx_98aa854f9bc4

① **范围**：只改 `tests/process/test_delivery_handoff.py` 里**那三处**与两份 OWN 报告；
**生产 runner / checker、admission 测试、helper、原 recorder+observer、合同 / pins、所有历史 capture、B 全只读未动** ✓；
起点 **HEAD `68558fee45ed0d190b2a2ccbf572a5d7643a5ee5`**、**六路径 dirty 与 039/040 原始 capture 全部保留** ✓；
**未 Git / reset / stash / clean / checkout** ✓；**WRITE_ONLY：未执行 / 未导入**测试 / self_test / CLI / helper /
observer / recorder / 真实 FS / 信号 / Host / media / R6 / 产品，**只做源码编辑与 AST / compile / 文本静态检查**（不生成 pycache）✓。
② **一处更正**：040 报告里的「B2 = 92 tests」是**笔误**，**原日志是 `Ran 100 tests in 34.519s`**
⇒ 一律以 **100 tests / 3 failures / 0 errors** 为准 ✓。
③ **①晚取消用例**：实际失败是**拒绝落在别的层**（`the slot terminal anchor names another event` /
`… names an event that is not a terminal`）⇒ 根因：夹具改的是**较早那次 run** 的晚取消，而 helper
**把后面事件全部重编号** ⇒ **槽自己锚着的 terminal 序号也变了** ⇒ 锚检查先拒 ⇒ **晚取消的严格整数门没被走到**
⇒ 修正：改用 **`self.target_run()`（槽那次 run）**（terminal 查找、insert_late_cancel、说明、断言**全部一致**），
helper 只挪动那次 run 的 publication ⇒ **槽锚不动**；**只变**目标 detail 的 `terminal_sequence`（float）；
helper 改的是 **journal 与 state 两处** ⇒ 正控之后与 finally **两份字节都恢复**，收据 / 侧车 / 凭据 / capture 六件
未被触碰 ⇒ 绑定不变；**新增**断言「`the slot terminal anchor` 不在 problems 里」⇒ 证明**拒绝确实来自目标层**；
**正控**：同目标的**合法整数同锚**晚取消 ⇒ `check(...) == []` ⇒ 恢复后再做 float 负例 ⇒ 末尾恢复后链再次可裁断 ✓。
④ **②收据序号类型用例**：失败在 `assertNotIn(<目标收据>, read_paths)` ⇒ **这条断言本身写错**：
**收据字节必须被读过**才知道它的 sequence 是字符串，「被拒 run 的收据零读」不可能成立 ⇒ 改为 **`assertIn`**
（读收据是判断内部类型的**必要前提**，拒绝来自类型门而非被跳过的读）✓；保留精确 `the sequence is not an integer`、
完整链正控、**重绑实际摘要**、独立 run 的 receipt 仍读、还原正控 ✓；
静态核对：checker 的 `check_admission_event` **先**判收据 sequence 是否严格整数、不是则**立刻返回**
⇒ 后续的 `<=` / `>` 比较不会带字符串发生 ⇒ **无 TypeError** ✓；未新增产品接口、未过度 mock ✓。
⑤ **③既有收据绑定矩阵用例**：实际失败 `generation` 一支实得 `the terminal receipt: the generation is not an integer`
⇒ **生产改动是对的**（post038 的裁决：类型门先于相等比较）⇒ 该矩阵取值按裁决更新：**仅 generation 一支**改为
**原整数 + 1**（类型合法、内容不匹配）⇒ 精确诊断仍是 **`the receipt belongs to another generation`**（原断言不变）✓；
其余四个字段**不无关重写** ✓；既有的类型负例**保留不动** ✓。
⑥ **同根扫描**：取 checker 五张整数表 ⇒ 整数事实为 `generation` / `inner_exit` / `outer` /
`recorder_wait_returncode` / `sequence`；AST 扫描 handoff 测试里**每一个**对这些字段的赋值 ⇒
其余赋值**或是合法整数、或是刻意的类型负例** ⇒ **唯一一处「用类型错误冒充内容不一致」就是 ③，已修** ⇒
**无第二处同根遗漏** ✓。
⑦ **摘要与清单**：runner `1e2a37bd1e8b5ecf67d387d88d9bdd56932cc9f0eb4da40584f07c8f6772ce71`（**未变**）、
checker `fd311f7b633863b2cc20605333fba49920486dbcaca7c5c8dd8c38dd8fafe8c9`（**未变**）、
admission `48bb7a6348fdc6045fb4204ea73c3ae58bde52b0157e6ac2c6d188e7adfb66d0`（**未变**）、
handoff 测试 **`2b0e433671ae1eb7225604f8e4b5303f336a4474d0f6fba237cf220df0b3a348`**（**本轮已改**）、
helper `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326`（**未变**）；
OWN 报告 `f8be5488763fc17b314ab8d84c11d64bc900fc137ba9195321acddd417446016`（6814 行，§63）；
**测试清单 admission 171 / handoff 100（与 post040 轮相同：未增、未删、未改名）**、removed = [] ✓；
四文件 **AST 通过** ✓、**symtable 零未定义全局** ✓、**101 处包装**签名核对**不兼容清单为空** ✓；
六路径 diffstat **1904 insertions / 55 deletions** ✓；**HEAD 仍 `68558fee…`** ✓；039/040 原件原样保留 ✓。
⑧ **未执行与不得声称**：本票**一次都没跑过** ⇒ **三处修正与新断言从未对新字节运行过 ⇒ NOT_RUN，不是 PASS** ✓；
**040 的 B1 通过只对它那一套字节**（本轮未重跑，不得说成本轮通过）✓；**040 的 B2 是 3 failures、不是通过** ✓；
**B3 的独立命令从未跑过** ⇒ **B3 的实际 JSON 仍未产生**；040 的 B2 **内部**那条 self_test 用例通过
⇒ 自检本身跑通，**但它不是 B3 的捕获、不得冒充 B3 的结果** ✓；**不构成独立复审**，**不签独立 L2 / 阶段 / 业务 PASS** ✓；
**没有 429** ✓。
⑨ **剩下的事**：本票到此**停止写入** ✓；请 MAIN 静态核齐后另给 **bootstrap041 预约与身份绑定 grant**
（**不得复用 `proc0-l1-*-040` 的 capture 名**；生产字节未变，release 仍须按上列摘要重钉）✓。

---

## 本轮（post041 六项整链修复：矩阵 / 短路 / 摘要）— task_c2fd12d6dc78 / ctx_20d29ff17e84

① **范围**：只改 **runner、checker、admission 测试、handoff 测试**与两份 OWN 报告（允许的六路径）；
**helper / 原 recorder+observer / 合同 / pins / 流程 / spec / 产品代码 / B / 所有历史 capture 全只读未动** ✓；
起点 **HEAD `f0c1c12ef8c0202f4ce39041eb4c874b6d65f6c8`**、**工作树 clean（0 条 porcelain）**，与 MAIN 的
`MAIN_REPAIR_BASELINE.json` 一致 ✓；**未 reset / stash / clean / checkout、无 Git 索引 / 提交 / push、
未起子 worker / 换供应商 / 读改配置** ✓；**WRITE_ONLY：未执行 / 未导入**测试 / 自检 / runner / helper /
observer / recorder CLI / 真实 FS / kernel / signal / Host / Chrome / media / R6 / 产品，
**只做源码编辑与 AST / compile / 文本静态检查**（不生成 pycache）✓ ⇒ **本批一切结论都是静态结论** ✓。
② **P041-01 BLOCKER**：两端**先严格校验 `slot.publication` 是 `str` 且在四个枚举内**
（runner :762-767 / checker :800-806）⇒ 非字符串 ⇒ `the publication of the slot is not a string`
⇒ **状态矩阵先拒绝** ⇒ `publication_block` 再也拿不到非字符串 ⇒ **未完成的发布挡住写租约与换绑**；
再按冻结合同核 **PENDING / COMMITTED 的 phase / resource / metadata / 真实 terminal 关系**
（槽 TERMINAL + metadata 已认证 + terminal 锚存在；**历史 NONE 不被要求具备发布资格**）✓。
③ **P041-02**：checker 的未观测退出例外**只对 `run-terminal`** 生效并要求
**`metadata_ok` 存在且 `is False`** + `resource_status == "CLEAN"` + `outer` 为严格整数
（`run-no-child` 的 detail 形状不同，不被要求带上未承诺字段）；runner 的 `evaluate_capture` 在退出
**无法评估**时补 `capture_exit_not_evaluated` ⇒ 该 metadata **永不被认证** ⇒ 写出的终态只有一个合法形状 ✓。
④ **P041-03**：checker 的 `check_terminal_receipt` 返回 **(收据, 状态∈{missing,refused,qualified})**，
`check_evidence` **消费**它（`:2398-2406`）⇒ `refused` ⇒ **该 run 的分支结束**、`check_failure_artifact`
不再执行、该 run 的 source / protected 不再重读；**别的 run 不被阻断** ✓。
⑤ **P041-04**：**八处受约束读取调用者**逐个复核 ⇒ 新增/修正四处：
stage 的 **pinned recorder** 读取复用 `unreadable_reason`（主错 + 清理错 + 阶段 / errno）、
capture 的 **unknown 占用不再写成 missing**（absent/unknown/present 三分）、**结束 state 复查**带上原诊断
（不再只报「changed」）、journal 的解码失败转严格历史失败；其余四处（state / load_json / observed_rows /
receipt）**本就保事实，未改** ✓（完整清单见 OWN §60.2）。
⑥ **P041-05**：`ADMISSION_DETAIL_INTS` 补 `terminal_sequence`（已发布锚序号严格整数）、
`check_admission_event` 再判一次、收据与侧车的**嵌套 epoch** 的五个身份字段严格整数 +
`identity_verified` 布尔**之后**才比较；runner 的 `compare_epoch_identity` 两端都先判类型 ✓。
⑦ **P041-06**：**terminal 一次承诺**六件原件 / sidecar / credential 的摘要（`promised_artefact_facts` /
`verify_promised_artefacts`），收据构建**用同一个事实**（不再按路径重读重定义原值），
**出 receipt 前**与 **publication 锁内**都核对**实际字节**仍与承诺一致 ⇒ 不一致 ⇒ `PROMISED_ARTEFACT_CHANGED`
⇒ 不写 receipt / 不发布 / 非 READY，原 terminal 与原 wait 保留 ✓。
⑧ **新增 8 条用例**：admission `test_a_slot_with_a_publication_of_another_type_is_refused_by_every_entry`、
`test_a_capture_whose_exit_cannot_be_evaluated_is_never_certified`、
`test_a_sidecar_that_changed_after_the_terminal_is_not_published`；
handoff `test_a_slot_with_a_publication_of_another_type_is_refused_before_any_evidence`、
`test_a_terminal_with_a_broken_metadata_claim_is_refused_before_any_evidence`、
`test_a_receipt_with_a_bad_integer_ends_the_branch_of_that_run`、
`test_the_readers_of_the_checker_keep_the_facts_of_a_failure`、
`test_the_nested_identity_facts_are_strictly_typed`（每条含完整合法正控、单点变异、目标层诊断与未读/不变事实，
见 OWN §60.2）✓。
⑨ **摘要与清单**：runner `239302dab344b3df0919f9d7c1d3bcee53474a0dbed18ecc31f6354dc0e01058`、
checker `992c46751e256dbefe2f8fef9de3cbbfb8e4a287d2988591c53ba4c8e875f0f1`、
admission `83880a8f4128e3e317049416db2bf3fb1da8384d73617ef185318b3c6dc957da`、
handoff `7fc807a678a67b5f28156eecac0f5ae7224dce1e99226ee200b90c01932e9bc1`、
helper `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326`（**未动**）；
OWN 报告 `a819470878597965c7a18b93ad52512f561f766c4bb28d4b699f51d3a7d63fb6`（6958 行，§60）。
**测试清单 admission 174 / handoff 105**；与起点逐名比对 **removed = []** ✓，未删名 / 未改名 / 未删断言 ✓；
`self_test` 的 1 正控 + 31 拒绝标签名与数量全保 ✓；
**调用兼容三层**：签名 —— 本批未改任何被包装函数的参数，**105 处**替换核对**不兼容清单为空** ✓；
返回形状 —— `check_terminal_receipt` 改为 (收据, 状态)，**唯一调用者已同步** ✓；
属性归属 —— **97 处** `mock.patch.object(<生产模块>, …)` 目标**全部是模块级真实属性**（嵌套函数仍不可作补丁目标）✓。
⑩ **未执行与不得声称**：本票**一次都没跑过** ⇒ **六项生产改动与 8 条新用例从未对新字节运行过 ⇒ NOT_RUN，不是 PASS** ✓；
**静态核对 ≠ 运行全过** ✓；**041 的三门全绿只证明它自己那一套字节** ✓；
**L2 仍 REQUEST_CHANGES**、**不签独立 L2 / 阶段 / 业务 PASS** ✓、不推进 L2/L3/R6 ✓；**没有 429** ✓；
本批**没有留下未闭合的实现项**（六项都改了生产，测试都是新增），**但它们全部未运行** ✓。
⑪ **剩下的事**：本批到此**停止写入** ✓；请 MAIN 静态核齐后另给 **bootstrap042 预约与身份绑定 grant**
（**不得复用 `proc0-l1-*-041` 的 capture 名**，须按本批新摘要重钉 release）✓。

---

## 本轮（post041 静态补全：MAIN 源码发现的三处确定缺陷 + 七项直接证据）— task_5f822d5f2f22 / ctx_f689f8dbdc90

① **基线与增量**：起点 **HEAD `f0c1c12ef8c0202f4ce39041eb4c874b6d65f6c8`**；**六个 dirty 文件的当前字节逐个等于 429 检查点**
（`quota-stop-static-completion-20261128/CHECKPOINT.json` 的六个 sha256 全部 MATCH）⇒ **429 中断前的增量完整保留** ✓；
**未 reset / stash / clean / checkout、索引为空** ✓、**未重跑任何补丁脚本** ✓；本轮只做增量 ✓。
**WRITE_ONLY：未执行 / 未动态导入**测试 / 自检 / runner / helper / observer / recorder CLI / 真实 FS / kernel / signal /
Host / browser / media / R6 / 产品，**只做源码编辑与 AST / compile / 文本静态检查**（不生成 pycache）、**未生成 capture**、
**042 未授权** ✓。
② **MAIN 的三处确定缺陷（静态发现，非动态失败）已修**：
**①** `check_terminal_receipt` 里那条 `detail.terminal_sequence` 是 **run-admitted 的字段**，却被加在 **run-terminal 的
detail** 上 ⇒ **删除错层要求**（**没给 terminal 生产者加字段**），严格校验移到真正的门：
checker 的 `ADMISSION_DETAIL_INTS`（journal 层）+ `check_admission_event`（发布事件层）⇒ 逐字段与实际 event action 的
生产写入点核对一致 ✓；
**②** 收据的资格**末尾**原来无条件 `qualified` ⇒ 改为**本 run 进入时的问题增量**：本 run 追加过任何问题 ⇒ `refused`
⇒ `check_evidence` 结束该 run 分支（`check_failure_artifact` 不再执行）⇒ **别的 run 的问题不误阻当前 run** ✓；
**缺 receipt 在 TOOL_RUNTIME 下也是 refused** ✓；**BOOTSTRAP 不需要收据的合法路径单独分开**（`not_required`，不追加问题）✓；
**③** `pending_audit` 合同是 bool、生产写 false ⇒ 用例改为 `assertIs(..., False)`，`pending_event` 另用 `assertIsNone` 单独核 ✓
（**未为测试改生产**）✓。
③ **七项补全（详见 OWN §61.3）**：**④** 产物变更窗口改用**模块级 `commit_observation`**（terminal 事务的锁**释放之后**发生 ⇒
断言 `lock.clearance == "RELEASED"` 且观察事件 == 盘上 terminal 后才改字节），覆盖 **sidecar / credential 各自单点**与
**receipt 之前 / receipt 之后 publication 之前**两个窗口；生产侧 `verify_promised_artefacts` 另与**实际 strict prefix 内
已提交 terminal 的承诺**逐项比对（`committed_terminal_detail`）⇒ **不只查内存字典** ✓；
**⑤** 未观测退出例外补**非法 resource**与**必需退出字段缺失**单字段负例 + 合法 CLEAN/NONE false/null 正控 + **run-no-child
独立形状**（链 helper 新增 `middle="no_child"`）✓；
**⑥** 读取故障改在**真实调用上下文**里定位（stage reader 用 `sys._getframe` 判调用者 ⇒ **公共 inventory 先正常**），
覆盖**主读 + close 双错**、**capture 元数据底层 EIO**、**结束 state 真实读故障** ✓；
**⑦** 嵌套身份事实改为**全表**：五个身份字段 × (bool / 同值 float / null / 缺失) + verified 的四个变体，逐个重绑必要的 SHA ✓
（**生产不新加字段**，收据的 epoch 字段改为**必填、非 null、严格整数**，verified **必须是真**）✓。
④ **调用兼容三层**：签名 —— 本轮**未改任何被包装函数的参数**，**111 处**替换核对**不兼容清单为空** ✓；
返回形状 —— `check_terminal_receipt` 的 **(收据, 状态)** 唯一调用者已同步、`verify_promised_artefacts` 的第二参数**可选** ✓；
模块属性归属 —— **103 处** `mock.patch.object(<生产模块>, …)` 目标**全部是模块级真实属性**（嵌套函数仍不可作补丁目标）✓。
⑤ **摘要与清单**：runner `e311a3f9379f78910654912ac1b320cbd3b0f260c830275f6970a9bd67eac7a9`（未变）、
checker `d53fd62314b49da5d8686418c22cacf63753617eeca72d8ef503da40050de2fa`（未变）、
admission `7fe9b24539c7e571321c32a6f3e8332036236a70c9ea2d7bf7efc5899f7316c2`（未变）、
handoff `39a6e9c03ea5a3d67f1d0fda42c28359a3d28c9b452d9fceb712aa86295ee94a`（**本轮改**：修正一个别名笔误 —— handoff 套件里
runner 的别名是 `runner` 不是 `run_delivery`）、
helper `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326`（未动）；
OWN 报告 `09eb5cdd7bc1bd9e6293c8b5ee9a6b14ab3e8890ad94c70e2540690c0f5ed7d2`（7039 行，§61）。
**测试清单 admission 176 / handoff 105**；与起点逐名比对 **removed = []** ✓（未删名 / 未改名 / 未删断言）；
`self_test` 的 1 正控 + 31 拒绝标签名与数量全保 ✓，27 条精确 expect **逐条静态核对仍存在** ✓（**未放宽任何 reject**）✓。
**diffstat**：**四个源合计 1105 insertions / 29 deletions**（runner 143/5、checker 132/24、admission 测试 271/0、handoff 测试 559/0）；两份 OWN 报告另计 ✓；**HEAD 仍 `f0c1c12e…`** ✓、**索引为空** ✓、**六路径 dirty** ✓。
⑥ **未闭合与不得声称**：**动态验证仍全 NOT_RUN** ⇒ 三处修正、七项补全与其用例**从未对新字节运行过** ⇒
**NOT_RUN，不是 PASS** ✓；**静态核对 ≠ 运行全过** ✓；**不构成「生产已全部闭合」的结论** ✓。
**一处如实标注的边界**：`path_presence` 只返回 absent/present/unknown、**没有承载 errno 的载体** ⇒ 「不可观察的占用」这一路
只能报 occupancy unknown、**带不出 errno**；有真实载体处（受约束读取的首错与清理错）都已沿 `unreadable_reason` 保留阶段与
errno ✓；若 MAIN 要求这一路也带 errno，需改 `path_presence` 的返回形状（checker 公共接口面）⇒ 本轮**未擅自扩大该接口** ⇒
记为**边界**、非已闭合项 ✓。
**不签独立 L2 / 阶段 / 业务 PASS** ✓、不推进 L2/L3/R6 ✓、**没有 429** ✓。
⑦ **剩下的事**：本轮到此**停止写入** ✓；请 MAIN 静态核齐后另给 **bootstrap042 预约与身份绑定 grant**
（**不得复用 `proc0-l1-*-041` 的 capture 名**，须按本轮新摘要重钉 release）✓。

---

## 本轮（post042 两类根因修复：原始盘面断言 + 严格历史分类）— task_63f085062b3e / ctx_15e3f5eda67e

① **起点与授权**：HEAD 仍 `f0c1c12ef8c0202f4ce39041eb4c874b6d65f6c8`，**六路径 dirty 保留** ✓、**索引为空** ✓、
未 reset/stash/clean/checkout ✓、未 Git ✓；本票只准改 **4 个路径**（runner、admission 测试、两份 OWN），
checker / handoff 套件 / helper / recorder / observer / 合同 / pins / B / 产品 / 历史 capture **只读** ✓；
**只做文本编辑与 AST / 静态检查**（**未执行、未导入**测试 / self_test / CLI / helper / observer / recorder /
真实 FS / kernel / signal / Host / R6 / 产品，**不生成 pycache**），**未生成 capture** ✓。
**042 的结果引用原件**：B1 = **红**（176 tests / 2 failures + 5 errors，outer=inner=1，resource CLEAN，metadata_ok false，
656+8 零漂移），**B2/B3 = NOT_RUN** ⇒ **042 不是 PASS**，本节不覆盖、不重跑、不改名 ✓。

② **A 类（5 个 ERROR）根因与改法**：`test_a_slot_with_a_publication_of_another_type_is_refused_by_every_entry`
原来用 `self.state()`（**会校验状态**的读取器）去断言「没有 write_lease」，而夹具**故意**把 `slot.publication` 写成非字符串
⇒ 校验器先抛 `STATE_SCHEMA_INVALID`（正是要断言的生产行为）⇒ 断言没跑到就 ERROR（042 原件 `.txt:354-441`）。
**改法（只改测试）**：断言改问**盘面字节**，并落齐五条事实 —— **原坏值原样保留**、**write_lease 仍为 None**、
**每个入口执行后盘面字节与执行前完全一致**（坏状态永不被修复）、**journal 不变**、**无新 child**；
三个真实入口 × 五个非法值的精确 `STATE_SCHEMA_INVALID` 拒绝断言**原样保留** ✓。
**同根扫描**：admission 套件**只有这一处**（逐个 `state_path.write_text` 后 35 行查校验型读取器）；
handoff 套件唯一一处 state 写入是 checker 的 pending-audit 拒绝面（非「盘上事实」）⇒ 同根缺陷只此一处 ✓。

③ **B 类（2 个 FAIL）根因与改法（结构化分流，不靠字符串匹配）**：
post041 新增的发布边界读取把 `committed_journal_records` 的**历史错误**与**「已证历史但找不到锚」**混成同一个 problems
⇒ 一律抛 `TERMINAL_EVENT_CHANGED`，**早于**既有历史门（runner `:1732-1741` 的 `JOURNAL_HISTORY_UNRESOLVED`）
⇒ 既有 P033-08 两条用例钉住的原因字面被换掉（042 原件 `.txt:450`/`:462`）。
**改法**：`committed_terminal_detail(authority, head, event_id, run_id=None)`（`:2993`）——
**严格 prefix 无法证明**（read EIO / 无效编码 / 未提交尾 / 连贯性问题）⇒ **立即** `raise AdmissionError("JOURNAL_HISTORY_UNRESOLVED", {"problems": 原问题})`（`:3009`），
**首失败不被后读洗掉**（不再把历史错误交给后续再读一次）；**历史已证**但目标 terminal 不存在 / 锚事件不是终态 action /
锚事件属于别的 run / detail 不是对象 ⇒ `TERMINAL_EVENT_CHANGED`（`:3016` / `:3023` / `:3019` / `:3025`），
其中「detail 不是对象」**不读成空 detail** ✓。**既有两条用例的字面期望未放宽** ✓。

④ **新增反例 3 条**（admission 179 = 176 + 3，均未跑）：
`test_a_publication_of_a_history_that_cannot_be_proved_stops_at_that_fact`（`:6713`）——
严格历史坏 ⇒ reason = `JOURNAL_HISTORY_UNRESOLVED`、problems 逐字 = 未提交尾、**发布窗口的承诺比较 = 0 次**、
**收据读取 = 0 次**、无 admitted / 无 READY、**原 terminal / 原 wait（`recorder_wait_returncode == 0`）/ 原收据 / 槽锚都还在**；
`test_a_publication_of_a_proved_history_without_that_terminal_is_refused`（`:6804`）——
已证历史但锚事件不在历史里（锚记录 event_id 改名、state 的 head 跟随 ⇒ 历史仍连续且仍证明 head）⇒ `TERMINAL_EVENT_CHANGED`；
`test_a_publication_of_a_terminal_of_another_run_is_refused`（`:6878`）—— 已证历史但锚事件属于别的 run ⇒ `TERMINAL_EVENT_CHANGED`。
注入点是**模块级 `commit_event`**；计数用**真实 seam**（`verify_promised_artefacts` 按第二参数区分发布窗口的调用、
`read_json_and_digest_constrained` 只在发布边界读收据）✓；042 点名的既有用例（EIO 后可重读 / 未提交尾 / 错 run 晚取消 /
合法同锚整数 / 真实产物承诺 / epoch / receipt preimage）**原样保留** ✓。

⑤ **调用兼容三层**：签名 —— `committed_terminal_detail` 新增**可选**参数，**唯一调用点**（`:5070`）已同步，
**无任何测试包装**它，其余被包装的生产函数**参数一个没改** ✓；返回形状 —— `(detail, problems)` **不变**，
新的「历史无法证明」走既有 `AdmissionError` 通道 ⇒ `publish_error` 的 `{reason, detail}` 形状不变 ✓；
模块属性归属 —— admission 套件 **96 处** `mock.patch.object(run_delivery, …)` 目标**全部是模块级真实属性**
（AST 核对，**缺失清单为空**）✓，新增的两个目标也是模块级真实函数 ✓。

⑥ **摘要与清单**：runner `973e1d13d0a26e6e2c3136155571b867975f9deb2e2dfefdb0f899964fc79799`（**本轮改**，+27/−6）、
checker `d53fd62314b49da5d8686418c22cacf63753617eeca72d8ef503da40050de2fa`（**未变**，只读）、
admission `2ad81e7cb1fd7046476f81e65fb52febad86202be943a177396f92e304336a30`（**本轮改**，+254/−6）、
handoff `39a6e9c03ea5a3d67f1d0fda42c28359a3d28c9b452d9fceb712aa86295ee94a`（**未变**，只读）、
helper `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326`（**未动**，只读）。
**测试清单 admission 179 / handoff 105**；与本轮起点逐名比对 **removed = []** ✓（未删名 / 未改名 / 未删断言）✓。
**diffstat（本轮）**：runner +27/−6、admission 测试 +254/−6；**HEAD 仍 `f0c1c12e…`** ✓、**索引为空** ✓、**六路径 dirty** ✓。

⑦ **未闭合与不得声称**：**动态验证全 NOT_RUN**（本轮一次都没跑过）⇒ 两处根因修正与 3 条新用例
**从未对新字节运行过** ⇒ **NOT_RUN，不是 PASS** ✓；**静态核对 ≠ 运行全过** ✓；**042 仍是红**（B2/B3 NOT_RUN）✓；
**`occupancy unknown` 无 errno 的边界仍披露、未冒闭合** ✓；**不签独立 L2 / 阶段 / 业务 PASS** ✓、不推进 L2/L3/R6 ✓、**没有 429** ✓。

⑧ **剩下的事**：本轮到此**停止写入** ✓；请 MAIN 静态核齐后另给 **bootstrap043 预约与身份绑定 grant**
（**不得复用 `proc0-l1-*-042` 的 capture 名**，须按本轮新摘要重钉 release）✓。

⑨ **本轮 OWN 自摘要**：报告 `OWN_L2_REPAIR_REPORT.md` = `ea61551bb77a01a8f8734305febc1268f3fa805e198ab49f00b4c85f0dde2b62`（7177 行，§62）、交接件 `OWN_L2_REPAIR_HANDOVER.md`（本文件，2014 行）✓。

---

## 本轮（post043 四根因整批修正：只改夹具与测试，不放宽生产校验）— task_94156ad0b47d / ctx_21bf6fac507f

① **起点与授权**：HEAD 仍 `f0c1c12ef8c0202f4ce39041eb4c874b6d65f6c8`，**六路径 dirty 保留** ✓、**索引为空** ✓、
未 reset/stash/clean ✓、未 Git ✓；**042/043 失败原件全部保留** ✓；白名单 = checker **仅 `build_synthetic_fixture`
的夹具定义** + handoff 套件 + 两份 OWN；**checker 的生产校验部分只读** ✓，runner/admission/helper/recorder/
observer/合同/pins/B/产品/历史 capture **只读** ✓；**只做文本编辑与 AST / 文本静态核查**（**未执行、未导入**
测试 / self_test / CLI / helper / observer / recorder / 真实 FS / kernel / signal / Host / browser / media / R6 / 产品，
**不生成 pycache**），**未生成 capture** ✓。**043 的结果引用原件**：B1 绿（179 OK）、**B2 红**（105 tests / 6F+1E）、
**B3 NOT_RUN** ⇒ **043 不是 PASS** ✓。

② **根因①（4 处）checker 的合成夹具用了 observer 的字段名 ⇒ 自己拒自己**：收据 epoch 的校验
（`check-delivery-spec.py:2301-2307`）按**字面名**要求 `pid/start_ticks/ppid/session/group`，而
`build_synthetic_fixture` 的 `runtime_epoch`（旧 `:2866`）写的是 **`pgid`/`sid`** ⇒ 完整包、就绪包、
外部产物包与 **checker 自己的 self_test** 四处全红；**真实 runner 的 epoch（`run-delivery.py:2814-2834`）用的正是
`session`/`group`** ⇒ 异类是夹具。**改法（只改夹具定义）**：`runtime_epoch`（`:2872`）改为**与生产逐键同形**
`{"pid","start_ticks","boot_id","ppid","session","group","identity_verified","missing"}`；
**BOOTSTRAP 的 `observer_epoch`（`:2885`）一字未动**（仍是 observer 的 pgid/sid，未加 runtime wrapper/owner 字段）✓；
**校验规则、消息、枚举一字未动** ✓；**self_test 的 1 正控 + 31 拒绝标签与精确 expect 全保** ✓。
**该 fixture epoch 的消费者与 field 来源已静态列表**（sidecar epoch `:1495-1518`/`:2313-2316` 两种名字都接受、
receipt epoch `:2301-2310` 只认生产名字、bootstrap observer epoch `:1540-1555` 只认 observer 名字、
wrapper epoch `:1602-1612` 已是生产名字、credential 无 epoch）✓。

③ **根因②（1 处）journal 事件夹具的「同类型错值」只覆盖 generation**：`rewrite_journal`（`:850`）的默认只对
`generation` 用整数，其余用字符串 ⇒ `terminal_sequence`（`ADMISSION_DETAIL_INTS`）被**严格整数门先拒**
（`:1100-1103`），绑定期望永不成立。**改法**：严格整数集合取自
`checker.TERMINAL_DETAIL_INTS ∪ checker.ADMISSION_DETAIL_INTS`（`:884`），一律按**原值 + 1** 破坏 ✓。
**同根扫描**：receipt（`:1858`）、credential（`:1899`）、sidecar（`:1952`）三处**早就**按同类型错值破坏 ⇒
**缺口只有 journal 事件 detail 这一处** ✓；**显式传错类型的负例（float 的 terminal_sequence `:4812`、
epoch 五字段的 bool/同值 float/null/缺失 `:4836`）原样保留** ✓；**绑定期望没有换成更早的类型拒绝** ✓、**未删旧断言** ✓。

④ **根因③（1 处）故障注入武装了整个 stage 上下文**：按 `check_stage_release` 的**调用者框架**武装 ⇒ 先命中
**阶段 release 文件**的读并提前 return ⇒ **钉住的 recorder 根本没被读** ⇒ 它的 fd 从未关闭 ⇒ `hits={'close':0}`。
**改法（真实 seam，签名与返回形状逐个核）**：`read_constrained_bytes(path, base=None, pin=False) -> (raw, identity)`、
`read_descriptor_bytes(fd, path=None) -> bytes`、`os.close(fd)` **原样转发** ✓；**武装条件 = 调用上下文是
`check_stage_release` 且路径与 pinned recorder 是同一真实文件（`os.path.samefile`）** ⇒ 阶段 JSON 与公共 inventory
**都不武装** ✓；读故障只在该窗口且 path 命中时抛 ✓；关闭故障只在该窗口且 fd 的 `(dev, ino)` 等于 recorder 身份时抛 ⇒
**别的 fd 一律正常关闭、不重复关闭、不泄漏** ✓；**不靠「第 N 次」** ✓；**close 命中断言未删**（仍是「≥ 1」）✓；
**新增断言**：stage 被拒后**下面什么都不读**（生产 `check_stage_release` 在 `len(problems) > before` 时
`return None, None` ⇒ capture/sidecar/credential/receipt 一律不读）✓。

⑤ **根因④（1 个 ERROR）第二条链建在已绑定的 authority 上**：A/B/C 那条链末尾显式 rebind 到 generation 2 ⇒
authority 已绑定 ⇒ 随后 no_child 链的第一个 run 直接 `RELEASE_NOT_BOUND_TO_AUTHORITY`（`run-delivery.py:4184`）
⇒ 场景根本没跑起来。**改法**：新增独立用例 `test_a_terminal_of_a_run_that_never_started_a_child_is_a_legal_history`
（`:4528`），**走正常 setUp/tearDown 的全新 fixture 与 authority**，断言原样搬过去（链可裁断 = **独立正控**、
恰有一条 `run-no-child`、其 detail **既无 `inner_exit` 也无 `outer`** = **缺 wait 负例**）✓；
**没有手删 authority / 改指针 / 手改 binding / 绕过协议**，**没有会触动真实项目根的清理** ✓；
**旧用例名未删**，其 metadata / resource / 缺 wait 负例与正控全留原处 ⇒ **两处独立正控** ✓。

⑥ **兼容与「没有放宽生产校验」**：本轮**未改任何生产函数的参数**，包装的签名与返回形状逐个核对、
**不兼容清单为空** ✓；`checker.TERMINAL_DETAIL_INTS` / `checker.ADMISSION_DETAIL_INTS` 都是**模块级真实属性** ✓；
**checker 的 diff 只落在合成夹具定义一处**，**校验规则/消息/枚举一字未动** ✓；handoff 的 diff **只在测试侧** ✓；
runner / admission / helper **未动** ✓；**夹具变化不是产品功能开发** ✓。

⑦ **摘要与清单**：runner `973e1d13d0a26e6e2c3136155571b867975f9deb2e2dfefdb0f899964fc79799`（**未变**，只读）、
checker `c49714362374af647c3031d8de0fa29cb8879b2e06485286191214dcabd3da1d`（**本轮改**，+8/−2，只在夹具定义）、
admission `2ad81e7cb1fd7046476f81e65fb52febad86202be943a177396f92e304336a30`（**未变**，只读）、
handoff `1dadbb242c4b791cf720b324e7e384a6a74a7715f5800a3a1962dec93e9f5c8e`（**本轮改**，+40/−8）、
helper `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326`（**未动**，只读）。
**测试清单 handoff 106 / admission 179**；与本轮起点逐名比对 **removed = []** ✓（未删名 / 未改名 / 未删断言）✓；
`self_test` 的 1 正控 + 31 拒绝标签与 27 条精确 expect **未改** ✓。**HEAD 仍 `f0c1c12e…`** ✓、**索引为空** ✓、
**六路径 dirty** ✓、042/043 原件保留 ✓、**未 Git** ✓。

⑧ **未闭合与不得声称**：**动态验证全 NOT_RUN**（本轮一次都没跑过）⇒ 四处根因修正与新增用例
**从未对新字节运行过** ⇒ **NOT_RUN，不是 PASS** ✓；**静态核对 ≠ 运行全过** ✓；**043 仍是红（B2 红、B3 NOT_RUN）** ✓；
**B3 的独立命令仍 NOT_RUN** ⇒「1 正控 + 31 拒绝」的实际判读**仍然没有** ✓；
**`occupancy unknown` 无 errno 的边界仍披露、未冒闭合** ✓；**不签独立 L2 / 阶段 / 业务 PASS** ✓、
不推进 L2/L3/R6 ✓、**没有 429** ✓。

⑨ **剩下的事**：本轮到此**停止写入** ✓；请 MAIN 静态核齐后另给 **bootstrap044 预约与身份绑定 grant**
（**不得复用 `proc0-l1-*-043` 的 capture 名**，须按本轮新摘要重钉 release）✓。

---

## 本轮（post044 两处测试修正：NO_CHILD 异常协议与故障窗口读取探针）— task_5b5fdefe197e / ctx_68b081becfdb

① **起点与授权**：HEAD 仍 `f0c1c12ef8c0202f4ce39041eb4c874b6d65f6c8`，**六路径 dirty 保留** ✓、**索引为空** ✓、
未 reset/stash/clean ✓、未 Git ✓；**042/043/044 原件全部保留** ✓；本票**只改 `tests/process/test_delivery_handoff.py`
与两份 OWN**，生产/夹具/checker/runner/admission/helper/合同/pins/observer/recorder/B/产品/历史 capture **只读** ✓；
**只做文本编辑与 AST/文本静态核查**（**未执行、未导入**测试 / self_test / CLI / helper / observer / recorder /
真实 FS / kernel / signal / Host / browser / media / R6 / 产品，**不生成 pycache**），**未生成 capture**、**未重跑旧验证** ✓。
**044 的结果引用原件**：B1 绿（179 OK）、**B2 红**（106 tests / 1F+1E）、**B3 NOT_RUN** ⇒ **044 不是 PASS** ✓；
**043 的七处已消解五处**（夹具 epoch 同形 ⇒ 四处全绿、全严格整数错值 ⇒ 绑定失败消失、注入按真实文件武装 ⇒
read/close 与三条精确诊断成立、no_child 拆独立用例 ⇒ 旧用例不再是 ERROR）✓。

② **ERROR 的根因与改法（NO_CHILD 异常协议）**：`build_unobserved_exit_chain` 的 `run_with` **直调
`runner.command_run`** 并假设**返回 payload**，而「从未启动子进程」这条路在 runner 里是**抛 refusal**
（Popen 的 OSError ⇒ `run-delivery.py:4297` 的 `AdmissionError("POPEN_FAILED_NO_CHILD", {"errno": 13})`，
`run-no-child` 事务落盘后 `:4411-4414` 以带 `errno` 与 `commit_observation` 的 detail 抛出）⇒
**CLI 层会变成 exit 2 + payload，直接调用不会** ⇒ helper 的异常逃逸、场景根本没跑起来。
**改法（只改测试仪器）**：`no_child` 分支用 `assertRaises(runner.AdmissionError)` **只捕该类**（别的异常一律逃逸），
并**逐条证实**：`type(refusal) is runner.AdmissionError`（**不把任意异常当正控**）、`reason == "POPEN_FAILED_NO_CHILD"`、
**`detail["errno"] == 13`（原 errno）**；随后**该 run 的事实从盘上读**：槽 `resource_status == "NO_CHILD"`、
槽 `publication == "NONE"`、权威 `admission != "READY"`、**该 run 无 receipt**、**journal 恰有一条 `run-no-child` 事件** ✓。
**模式与 payload 分离**：原变量 `middle` 既是模式又是 payload（模式分支会覆盖自己的 payload）⇒ 改名为
**`middle_payload`** ✓；`unobserved_exit` 分支的「不准入 / 无 receipt」两条断言**逐字保留**、只改指向改名后的变量 ✓；
**未手删 authority / 未改指针 / 未手改 binding** ✓；A/C 真实成功、B 无 receipt 不准入、`run-no-child` detail
无 `inner_exit`/`outer` 的独立 shape 断言全部保留 ✓。

③ **FAIL 的根因与改法（故障窗口读取探针）**：我上一轮新增的断言拿到 18 条证据读取 ⇒
(a) **探针调用被放在故障 `with` 块之外** ⇒ 那一轮**根本没有武装故障**、不是故障证据；
(b) 「没有任何证据被读」**过强**：**前置公共 inventory 合法读取 recorded source**（原件、state、journal 都在 slot 之前读），
票据要的「后续分支不读取」指的是**该 run 的派生证据**。
**改法**：探针**移进同一个 armed 块**（`:4751-4754`）⇒ 记录**同一轮**的 problems 与 read_paths，且探针 wrapper
**逐层透明转发**真实 `read_descriptor_bytes`（探针 → `failing_descriptor`）⇒ **read 与 close 双方仍实际命中** ✓；
零读要求**保留但收窄到 `chain_evidence_layout()` 的 `derived` 三个目录**（sidecars / credentials / receipts）
⇒ **stage 拒绝后该 run 的派生证据一个都不许被打开**，而 **inventory 对原件的合法读取不算越界** ✓
（**没有只删零读要求** ✓）；**既有断言一条不删**（problems 非空、read ≥1、close ≥1、
`stage release recorder cannot be read`、`cleanup close OSError errno 5`、`read OSError errno 5` 逐字保留，
只是移进块内且顺序不变）✓；**新增**「探针看到的是同一次拒绝」✓；**正控保留**：用例末尾既有的
`checker.check(...) == []`（故障撤销后完整链可裁断）✓；**独立未受影响的 run 按实际 scope 记录**：
本链两个 run 共用同一 stage 与同一 pinned recorder ⇒ 拒绝覆盖**两个 slot** ⇒ 断言覆盖 `derived` 全集 ✓。

④ **静态扫描（前置 / 命中窗口 / 返回形状 / 异常协议）**：`build_unobserved_exit_chain` 的 callers **2 处**
（默认 `unobserved_exit` 的 metadata 用例 + `middle="no_child"` 的新用例）⇒ **都经过本轮修正后的同一 helper** ✓、
**无第三处** ✓；`check_with_read_probe` 调用点 **47** 处，其中**唯一**与故障窗口相邻而**跑在窗口外**的
就是我上一轮加的那处（已移进）✓，其余是**纯探针**或**在自己 with 内跑自己检查**的三处故障块（`:2470`、`:3369`、
`:4731`/`:4795`/`:4824`）✓；**前置**：A 成功发布 → B 被拒且落 `run-no-child` 终态 → 显式 rebind 到 generation 2 → C 成功发布；
**命中窗口**：调用上下文 `check_stage_release` **且** 路径与 pinned recorder 同一真实文件（`os.path.samefile`）⇒
stage JSON 与 inventory 正常读、recorder 的 descriptor 读与 close 都命中；**返回形状**：
`read_constrained_bytes -> (raw, identity)`、`read_descriptor_bytes -> bytes`、`os.close` 返回值不变、探针逐层转发、
**`command_run` 可能返回 payload 也可能抛 AdmissionError ⇒ helper 两种结局分别处理**；**异常协议**：只接受
`runner.AdmissionError`（且断言精确类型），别的异常一律逃逸 ✓。

⑤ **兼容、清单与「只改测试仪器」**：本轮**未改任何生产函数的参数**、未改任何被包装函数的签名 ⇒ **不兼容清单为空** ✓；
`runner.AdmissionError` / `runner.RECEIPTS_DIRNAME` 都是**模块级真实属性** ✓；**清单 handoff 106（未增未删）/
admission 179（只读）** ⇒ 与本轮起点逐名比对 **removed = []、added = []** ✓；`self_test` 的 1 正控 + 31 拒绝标签
与精确 expect **未动** ✓；**只改测试仪器与协议使用，没有放宽任何生产规则、没有删任何生产断言、没有动夹具与 checker** ✓。

⑥ **摘要**：runner `973e1d13d0a26e6e2c3136155571b867975f9deb2e2dfefdb0f899964fc79799`（**未变**，只读）、
checker `c49714362374af647c3031d8de0fa29cb8879b2e06485286191214dcabd3da1d`（**未变**，只读）、
admission `2ad81e7cb1fd7046476f81e65fb52febad86202be943a177396f92e304336a30`（**未变**，只读）、
handoff `fc795217f7f5ea13ffe4740ff94b871c797f43a6cfe3a24540d098ec0ef356a5`（**本轮改**，+82/−29，106 用例）、
helper `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326`（**未动**，只读）。
**HEAD 仍 `f0c1c12e…`** ✓、**索引为空** ✓、**六路径 dirty** ✓、042/043/044 原件保留 ✓、**未 Git** ✓。

⑦ **未闭合与不得声称**：**动态验证全 NOT_RUN**（本轮一次都没跑过）⇒ 两处修正**从未对新字节运行过**
⇒ **NOT_RUN，不是 PASS** ✓；**静态核对 ≠ 运行全过** ✓；**044 仍是红（B2 红、B3 NOT_RUN）** ✓；
**`occupancy unknown` 无 errno 的边界仍披露、未冒闭合** ✓；**不签独立 L2 / 阶段 / 业务 PASS** ✓、
不推进 L2/L3/R6 ✓、**没有 429** ✓。

⑧ **剩下的事**：本轮到此**停止写入** ✓；请 MAIN 静态核齐后另给 **bootstrap045 预约与身份绑定 grant**
（**不得复用 `proc0-l1-*-044` 的 capture 名**，须按本轮新摘要重钉 release）✓。

---

## 本轮（post045 五项整批修复：发布资格、必需事实、同前缀与底层诊断）— task_bd231a6e2f5a / ctx_402f09f35dfe

① **起点与授权**：HEAD `f2ada4c5cc43f736399d9d75e6a28f0ad58bb8e4`、分支 `agent-driven/main-a-integration`、
起点工作树 **clean**（MAIN 已核）✓；本票只准改 **6 个 W 路径**（runner / checker / 两个测试套件 / 两份 OWN），
helper/原 recorder/observer/合同/pins/流程/spec/产品/B/历史 capture **只读** ✓；**未 Git/reset/stash/clean/checkout** ✓、
**未起子 worker** ✓；**WRITE_ONLY**：只文本编辑 + AST/文本静态核查（**未执行、未动态导入**任何测试/self_test/CLI/helper/
observer/recorder/真实FS/kernel/signal/Host/browser/media/R6/产品，**不生成 pycache**），**未生成 capture**、**未重跑旧验证** ✓。
已读 AGENTS、流程 01/04、PROC0 CONTRACT rev5/PLAN/CASES、批准补充合同 D1–D6 与 B 的 post045 四件 ✓。
本批 **2 BLOCKER + 3 MAJOR**；**原关闭项未退化**（P041-03/P041-05 的函数未动，`self_test` 函数体与 HEAD **逐字节相同**）✓；
**104 条追溯**由 MAIN 的 CASE_COVERAGE 保留（该文件在 B 只读、本轮未改）✓。

② **P045-01（BLOCKER）NO_CHILD 与 PENDING/COMMITTED 共存仍可发布** —— 两端的发布关系只要求
「TERMINAL phase ∧ metadata_ok 为真」，**没限定 `resource_status == "CLEAN"`**，而通用终局检查又同时接受
CLEAN 与 NO_CHILD。**改法（两端都核）**：runner 状态关系（`:812`）与 checker 状态关系（`:887`）在
PENDING/COMMITTED 时**先核 CLEAN**（缺则 `an open or committed publication needs a clean resource`）；
**runner 发布事务本体**（`:5141`）在复制该槽之前显式核 CLEAN ⇒ `PUBLICATION_RESOURCE_NOT_CLEAN`（第二端/纵深防御）。
**新增反例**：真实 terminal 已提交、原锁释放后（模块级 `commit_observation` seam，断言 `RELEASED`）只改
`slot.resource_status = "NO_CHILD"`，**receipt 前**（`:7168`）与 **receipt 后**（`:7190`，`_write_receipt` seam）两个窗口，
各断言**无 admitted/READY、无 run-admitted、原 terminal 与原 receipt 保留、wait 恰一次、精确拒绝层**；
checker 同矛盾状态**全局零业务读**（handoff `:4947`）✓。合法 NO_CHILD/NONE、CLEAN/PENDING、CLEAN/COMMITTED 正控未改 ✓。

③ **P045-02（MAJOR）journal detail 的 required 形状** —— 旧代码 `if field in detail and not _is_strict_int(...)`
**让缺字段完全绕过**，且把「缺字段」与「显式 null 的合法例外」混同。**改法（checker `:1123`–`:1158`）**：
按 action 取 **required 集合**（`:720`–`:731` 三张表：run-terminal 16 键 / run-no-child **只有 run_id** / run-admitted 12 键），
**缺一个键即 `REJECTED_JOURNAL_BROKEN: the <field> of a <label> event is missing` 并在业务内容之前返回**，
然后才做严格类型（`inner_exit` 的合法 null 例外**逐字保留**且**只对 run-terminal**）；run-no-child **不被要求**
`inner_exit/outer` ✓。**新增反例**：真实 A/B/rebind/C 链中**只删历史 B 的 run-terminal.detail.inner_exit / generation**
（handoff `:4985`）⇒ 业务内容之前拒 + 零业务读 + 恢复后可裁断 ✓。
**夹具同形**：checker 合成夹具的 run-admitted 补上生产同形的 `terminal_anchor`（夹具唯一一处改动）✓。

④ **P045-03（BLOCKER）已提交 terminal 缺承诺摘要仍可发布** —— 旧比较是
`if expected is not None and committed is not None and expected != committed` ⇒ **缺失/null 一律跳过**，
内存摘要**填补**了 journal 的缺失。**改法（runner `:3005` 新增 `committed_promise_problems`）**：
已提交 terminal 的承诺是**必需形状** —— `sidecar_sha256`/`credential_sha256` **必有且为 64 位小写 hex 且与本次调用的同一事实相等**；
`capture_digests` **必有且为对象、六个 suffix 逐项必有且相等**；**缺失/null/非法类型/坏 hash/不同 hash 是五种不同拒绝**；
本次调用没有承诺的产物时 terminal 也不许凭空承诺 ✓。
**新增四条精准负例**（真实退锁后）：单删 sidecar SHA（`:7283`）、单删 credential SHA（`:7295`）、
整张 capture_digests（`:7305`）、单删一个 suffix（`:7317`）⇒ 各断言**精确拒绝层与字面**、无 admitted/READY、
原 receipt/原 terminal 保留、wait 恰一次；head/id/run/sequence **保持合法** ✓。

⑤ **P045-04（MAJOR）承诺验证与实际 append 仍是两次读** —— 改法是**合成一个提交点的保证**：
`commit_event` 新增**可选** `expected_promises`（runner `:1700`），在**它自己刚读出的同一条 strict prefix** 上比较
已提交 terminal 的承诺（`:1762` 附近，`committed_promise_problems` + `committed_terminal_detail_of` `:3054`）
⇒ **不再加一轮未绑定的提前重读**；发布边界的早读**保留**（锚/身份分类与首读 EIO 的 `JOURNAL_HISTORY_UNRESOLVED`）
但**不替代**实际 append 门 ✓。**新增反例**（`:7332`）：**第一次承诺校验成功后、receipt 同 buffer 读取期间**
（`read_json_and_digest_constrained` seam）把已提交 terminal 的 `sidecar_sha256` 改成**另一个合法 SHA**
⇒ **实际 commit 拒**、无 admitted/READY、原 receipt/原 wait/原 proof 保留 ✓。
**不退化**：首读 EIO 仍**立即** `JOURNAL_HISTORY_UNRESOLVED`、已证缺锚/错 run 仍 `TERMINAL_EVENT_CHANGED`、
未提交尾与合法同锚 late cancel 正控未动 ✓。**调用兼容**：`commit_event` 的**真实调用点 11 个，只有发布事务传
`expected_promises`**（其余 10 个后继一律不传 ⇒ **独立后继不误带原 run 承诺**）✓；**两套件 29 个包装全部加参数并逐个透传**
（AST 核对：包装 29、调用 31、问题清单为空）✓。

⑥ **P045-05（MAJOR）capture 占位观察丢掉 lstat 的 errno 与阶段** —— **改法（checker 内部，明示授权）**：
新增 `path_presence_detail(path)`（`:465`，**一次 lstat**，unknown 时带 **phase/type/errno**）与
`occupancy_reason`（`:483`）；`path_presence` **保留兼容返回**（一次 lstat、**无全局可变 last_error、无时序旁路**，
既有 mock 的签名与返回形状不变 ✓）；**实际 capture 消费者**（`:1798`）改用带诊断的接口 ⇒
`the occupancy of the piece is unknown: occupancy OSError errno 5` ⇒ **unknown 仍拒、不假 missing** ✓。
**新增反例**（handoff `:5039`）：**原 os/lstat seam 单点 EIO**（只对目标现存 `.cmd.json`）⇒ 阶段/errno/类型成立、
不假 missing、**该 run 下游零读**、**独立 run 继续被读**、lstat 恰好失败一次 ✓；旧高层 unknown 替身保留（只验证分类）✓。

⑦ **横向扫与调用兼容**：发布资格（CLEAN）在 producer / runner 状态关系 / checker 状态关系 / 发布事务四处一致 ✓；
terminal 承诺在 producer / 收据阶段 / 发布边界 / checker 终态绑定 / **实际 commit 的同一 prefix** 五处一致 ✓；
detail required 按 action 在 producer / journal 前缀校验 / admission 核查 / committed_history 例外四处一致 ✓；
占位观测在 lstat 原语 / `path_presence_detail` / capture 消费者 / 其余调用点四处一致 ✓。
**签名**：只新增一个**可选**参数（`commit_event`），`path_presence` 签名与返回形状不变 ⇒ **不兼容清单为空** ✓；
**模块属性归属**：两套件 **108 处** `mock.patch.object` 目标**全部是模块级真实属性**（缺失清单为空）✓；
**夹具 epoch 真实生产同形**的 post043 结论未动 ✓。

⑧ **摘要与清单**：runner `8f15d95c08f2c7b98ae3fd628269c50a4359513127d429bd7c7054b78dab3867`（+104/−19）、
checker `5f595c9e693c4e34bbbb53409229d046a6270ca14896f5a599a891de384eec19`（+76/−16）、
admission `f5bd80e3499965a5f8d5dedc844404fc0e190e5123298621d0e83440073dfe0d`（+302/−56）、
handoff `abc1565edb4f4058e3c96c0469fec66851089a3fc2176554d8d9467b354b02ce`（+147/−4）、
helper `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326`（**未动**，只读）。
**清单 admission 186（+7）/ handoff 109（+3）**；与本批起点逐名比对 **removed = []** ✓（未删名/未改名/未删断言）✓；
`self_test` 的 1 正控 + 31 拒绝标签与 27 条精确 expect **未改** ✓；**HEAD 仍 `f2ada4c5…`** ✓、**索引为空** ✓、**未 Git** ✓。

⑨ **未闭合与不得声称**：**动态验证全 NOT_RUN**（本轮一次都没跑过）⇒ 五处修正与 **10 条新用例从未对新字节运行过**
⇒ **NOT_RUN，不是 PASS** ✓；**不签独立 L2 / 阶段 / 业务 PASS** ✓、不推进 L2/L3/R6 ✓。
**两处如实标注的边界**：① P045-01 的发布事务端在一致状态下**不可达**（状态层先拒，可观测层是 `STATE_SCHEMA_INVALID`），
它是纵深防御；② P045-03 的 **checker 侧仍是较晚拒绝**（既有次序，本批未越权改动），早拒放在 runner 的发布与实际 append 门。
**`occupancy unknown` 无 errno 的边界**已闭合到 checker 内部的**受控接口**，但**只覆盖 capture 占位这一路**
⇒ 记为**部分闭合，不冒全闭合** ✓；**没有 429** ✓。

⑩ **剩下的事**：本轮到此**停止写入** ✓；请 MAIN 静态核齐后另给 **bootstrap046 预约与身份绑定 grant**
（**不得复用 `proc0-l1-*-045` 的 capture 名**，须按本批新摘要重钉 release）✓。

---

## 本轮（post045 静态交还缺项：占位消费者的新 seam 与旧测试对齐）— task_7d44d196e906 / ctx_1778c3e2a206

① **起点与授权**：HEAD `f2ada4c5cc43f736399d9d75e6a28f0ad58bb8e4`、**六路径 dirty 保留** ✓、**索引为空** ✓；
本票**只准改 `tests/process/test_delivery_handoff.py` 与两份 OWN** ✓，runner/checker/admission/helper/合同/pins/
recorder/observer/B/历史 capture **只读** ✓；**WRITE_ONLY**：**未执行、未动态导入** tests/selftest/CLI/helper/
observer/recorder/真实FS/kernel/信号/Host/产品/R6，**不生成 pycache/capture** ✓、**未 Git** ✓、**未重跑旧门** ✓。

② **MAIN 的确定缺陷（成立，已更正）**：checker 的 `check_capture` 在 post045 之后调用
`path_presence_detail(path) -> (presence, diagnostic)`（`:1790`），**不再调用** `path_presence(path)`；
而分类替身仍 `mock.patch.object(checker, "path_presence", unknown_presence)`（旧 `:4775`）
⇒ **替身没有进入真实 capture 消费者** ⇒ 那条「unreadable unknown」的期望**不可能成立**
⇒ **旧测试目标并未兼容，不能称已兼容** ✓。
**更正（真实目标）**：替身改替换**消费者真正调用的接口** `checker.path_presence_detail`（新 `:4782`）⇒
目标那件**现存** piece 返回 **`("unknown", None)`**（诊断为 None ⇒ 消息是
`the occupancy of the piece is unknown: the reason is unknown` ⇒ **分类替身不冒称底层 errno 证明**），
**其余路径透明调用 `real_detail(path)` 并原样返回它的元组** ✓；断言保留并加一条「unknown 是原因」✓；
**原合法正控**与**原底层 lstat EIO 直接证据**（及 post045 新增的 `os.lstat` 单点 EIO 用例 `:5049`）**保留** ⇒
**分类替身与底层证明分层，未互相冒充** ✓。

③ **静态扫（占位接口的实际调用 / mock 目标 / 返回形状）**：checker `path_presence` 仍是**三态字符串**的兼容层
（`path_presence_detail(path)[0]`）且有 5 处调用（journal/lock/state 的存在性，只需三态）✓；
`path_presence_detail` 有 2 处调用（兼容层 + 真实 capture 消费者）✓；`occupancy_reason` 1 处 ✓；
**admission 的两个 `run_delivery.path_presence` 替身针对 runner 自己的接口，本轮未改 ⇒ 仍有效** ✓；
**handoff 的 `helper.path_presence` 替身针对 helper 模块自己的接口 ⇒ 不同模块，不乱改** ✓；
checker's 侧替身返回 `(str, None)` 与真实接口 `(str, dict|None)` **同形** ✓。

④ **静态扫（`commit_event` 的 `expected_promises`）**：签名仍为
`commit_event(..., terminal_anchor=None, expected_promises=None)`（**可选**）✓；**真实调用点 11 个，只有发布事务
（`:5201`）传该参数** ⇒ 其余 10 个后继一律不传 ⇒ **独立后继不误带原 run 承诺** ✓；
**两套件 29 个包装全部带参数并逐个透传**（包装 29 / 调用 31 / 问题清单为空）✓；**本轮未改任何生产文件**
（runner/checker 的 SHA 与 post045 交还时相同）⇒ **没有凭空新增接口** ✓。

⑤ **静态扫（合成夹具 ↔ 真实 producer 的 required 字段）**：用 AST 从 runner 的三处
`commit_event(..., detail={...})` 取真实键集，与 checker 的三张表逐项比对 ⇒
run-terminal **16/16、run-no-child 1/1、run-admitted 12/12**，**缺 = []、多 = []** ⇒ **逐键同形** ✓；
**本轮未发现其它确定缺陷** ✓；checker 的 `self_test` 函数体与 HEAD **逐字节相同**（1 正控 + 31 拒绝标签与精确 expect 未动）✓。

⑥ **摘要与清单**：runner `8f15d95c08f2c7b98ae3fd628269c50a4359513127d429bd7c7054b78dab3867`（**未变**，只读）、
checker `5f595c9e693c4e34bbbb53409229d046a6270ca14896f5a599a891de384eec19`（**未变**，只读）、
admission `f5bd80e3499965a5f8d5dedc844404fc0e190e5123298621d0e83440073dfe0d`（**未变**，只读）、
handoff `639dd07812bafcbc01cd13a19792ffa677591c0af0755958c0aedc1ef1752bdb`（**本轮改**，+17/−7）、
helper `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326`（**未动**，只读）。
**清单 admission 186 / handoff 109（本轮未增未删）**；与本轮起点逐名比对 **removed = []、added = []** ✓
（未删名/未改名/未删断言）✓；改动文件 AST 通过 ✓、改动用例**未定义名清单为空** ✓；**索引为空** ✓、**未 Git** ✓。

⑦ **未闭合与不得声称**：**动态验证全 NOT_RUN**（本轮一次都没跑过）⇒ 那条分类负例**从未在新替身上运行过**
⇒ **不能称「旧测试目标已兼容」已被实测证明**，只能说**静态上已对准真实消费者** ✓；
**post045 的五项（2 BLOCKER + 3 MAJOR）整体仍未动态验证，本轮不自签闭环** ✓；
**不签独立 L2 / 阶段 / 业务 PASS** ✓、不推进 L2/L3/R6 ✓；**没有 429** ✓。

⑧ **剩下的事**：本轮到此**停止写入** ✓；请 MAIN 静态核齐后另给 **bootstrap046 预约与身份绑定 grant**
（**不得复用 `proc0-l1-*-045` 的 capture 名**，须按当前摘要重钉 release）✓。

---

## 本轮（post046 单点测试仪器补全：receipt 后 NO_CHILD 窗口的真实 terminal 释放观察）— task_18076508cf0f / ctx_68af4a2505a5

① **起点与授权**：HEAD `f2ada4c5cc43f736399d9d75e6a28f0ad58bb8e4`、**六路径 dirty 保留** ✓、**索引为空** ✓、
**046 失败原件保留** ✓；本票**只准改** `tests/process/test_delivery_admission.py` 中
`test_a_slot_that_became_no_child_after_its_receipt_is_not_published` 及**必要的局部测试 helper** 与两份 OWN ✓，
生产/checker/handoff/helper/合同/pins/recorder/observer/B/产品/历史 capture **只读** ✓、**未 Git** ✓；
**WRITE_ONLY**：只文本编辑 + AST/compile 静态核查（**未执行、未动态导入** tests/selftest/CLI/helper/observer/
recorder/真实FS/kernel/signal/Host/browser/media/R6/产品，**不生成 pycache/capture**）✓、**未重跑/覆盖 046** ✓。

② **046 的失败与确定原因（引用原件）**：B1 `Ran 186 tests → FAILED (failures=1)`，唯一失败
`test_a_slot_that_became_no_child_after_its_receipt_is_not_published`（`:7215` → 共享断言 `:7165`）
`AssertionError: None != 'RELEASED'` ⇒ 该窗口是 **receipt 之后**，`seen` **只由 `_write_receipt` 记录 `written`**，
`clearance` 初始化 `None` 后**从未被观察写入**，却被共享断言的 `seen["clearance"] == "RELEASED"` 检查 ⇒
**窗口里没有那个事实** ✓。**生产拒绝行为无需改动**：该断言**之前的每一条都已通过**（无 admitted、
`publish_error = STATE_SCHEMA_INVALID`、`needs a clean resource` 被点名、非 READY、terminal 仍在、
无 run-admitted、wait 恰一次）⇒ **状态层对「NO_CHILD + PENDING」的拒绝在 receipt 后窗口同样成立** ✓；本轮**未改任何生产文件** ✓。

③ **最小修法（只改那一条用例与必要的局部事实）**：该用例**也**挂上既有的
`observe_the_terminal_after_its_release` 观察器，mutation 为**空操作**（`lambda: None`）⇒ **只取真实
clearance / event_id，不改盘面** ✓；`observing_the_release` 在真实观察之后把 `release["clearance"]` /
`release["event_id"]` **合并进**本用例的 `seen` ⇒ **事实来自真实观察，不是测试写进去的** ✓（**没有**手设
`clearance="RELEASED"`）；**NO_CHILD 的改盘面仍只在 `_write_receipt` 返回之后** ⇒
**没有为了记录前置事实而把改盘面移到锁后 / receipt 前** ✓；**只加三条断言**（事件实际命中、
`seen["order"] == ["release", "receipt"]` ⇒ **释放确实在 receipt 写入之前**、观察到的 **event id 与盘上那条
run-terminal 事件相符**）⇒ **共享断言一条未删**（无 admitted / reason / `needs a clean resource` / 非 READY /
terminal 仍在 / 无 run-admitted / wait 恰一次 / clearance == RELEASED 全部逐字保留）✓；**相邻的「receipt 之前」
那条用例一字未动** ✓（**限本条同根，无无关重写**）✓。

④ **静态核（相邻两窗口的事实来源 × 被断言字段逐项闭合）**：共享断言 `assert_the_run_is_not_published`
读取的 `seen` 字段**只有 `clearance`**（AST 核对）⇒ **receipt 前窗口**直接来自观察、
**receipt 后窗口**由真实观察**合并**进来 ⇒ 两窗都提供它 ⇒ **不再有「只有一窗才观察得到的事实」** ✓；
静态预检：AST 通过 ✓、改动用例与两个 helper 的**未定义名清单为空** ✓、逐名比对 **removed = []、added = []** ✓。

⑤ **摘要与清单**：runner `8f15d95c08f2c7b98ae3fd628269c50a4359513127d429bd7c7054b78dab3867`（**未变**，只读）、
checker `5f595c9e693c4e34bbbb53409229d046a6270ca14896f5a599a891de384eec19`（**未变**，只读）、
admission `39167f659cbe075dbe6e7325c06dc7a5734480b360fb11e64cb855bbc52d7016`（**本轮改**，+34/−3）、
handoff `639dd07812bafcbc01cd13a19792ffa677591c0af0755958c0aedc1ef1752bdb`（**未变**，只读）、
helper `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326`（**未动**，只读）。
**清单 admission 186（未增未删）/ handoff 109（未动）**；**HEAD 仍 `f2ada4c5…`** ✓、**索引为空** ✓、
**六路径 dirty** ✓、**046 原件保留** ✓、**未 Git** ✓。

⑥ **未闭合与不得声称**：**动态验证全 NOT_RUN**（本轮一次都没跑过）⇒ 本次修正**从未对新字节运行过**
⇒ **NOT_RUN，不是 PASS** ✓；**046 的结果引用原件**：B1 **红**（186 tests / 1 failure）、**B2/B3 NOT_RUN**
⇒ **046 不是 PASS** ✓；**post045 的五项（2 BLOCKER + 3 MAJOR）整体仍未动态验证** ⇒ **本轮不自签五项闭环** ✓；
**不签独立 L2 / 阶段 / 业务 PASS** ✓、不推进 L2/L3/R6 ✓；**occupancy unknown 无 errno 仍记为部分闭合** ✓；
**没有 429** ✓。

⑦ **剩下的事**：本轮到此**停止写入** ✓；请 MAIN 静态核齐后另给 **bootstrap047 预约与身份绑定 grant**
（**不得复用 `proc0-l1-*-046` 的 capture 名**，须按本轮新摘要重钉 release）✓。

---

## 本轮（post046 测试补全的静态退回：只记录真实 terminal，不记录所有观察）— task_f936f4b0cacc / ctx_e04ff0f1f420

① **起点与授权**：HEAD `f2ada4c5cc43f736399d9d75e6a28f0ad58bb8e4`、**全部 dirty 保留** ✓、**046 失败原件保留** ✓、
**索引为空** ✓；本票**只准改** `tests/process/test_delivery_admission.py` 中
`test_a_slot_that_became_no_child_after_its_receipt_is_not_published` 与两份 OWN ✓，
生产/checker/handoff/helper/合同/pins/recorder/observer/B/历史 capture **只读** ✓、**未 Git** ✓；
**WRITE_ONLY**：只文本编辑 + AST 静态核查（**未执行、未动态导入** tests/selftest/CLI/helper/observer/recorder/
真实FS/kernel/Host/R6/产品，**不生成 pycache/capture**）✓；**047 仍未授权** ✓。

② **MAIN 的静态退回（成立）与首交还的漏项（如实承认）**：我上一轮加的外层包装 `observing_the_release`
在**每次**调用 `observing` 之后**无条件** `seen["order"].append("release")` 并**无条件**合并 `release` 字段
⇒ **记录的是「所有观察」而不是「那条真实 terminal 的观察」**。`command_run` 的**每个事务**都经过同一个
`commit_observation`，**STARTING 预约先调用**（runner `:4345`）⇒ 此时 helper 内部的 `release["event_id"]` 仍是 `None`
（helper 内部**确实**只在 terminal 匹配时记录），但**外层包装没有继承那个匹配条件** ⇒ 顺序至少
`["release", "release", "receipt"]` ⇒ 与期望 `["release", "receipt"]` 不符 ⇒ **我的首交还漏掉了外包装这一分支** ✓。
**生产行为仍无需改动**（046 的失败是测试仪器的顺序记录错误）✓。

③ **本轮的最小修法**：记录条件限定为「**当前这条观察 really 是本 run 的 terminal**」——
`committed = (observation.get("commit") or {}).get("event_id")`（**与 helper 内部同一个来源**）
且 `release["event_id"]` **非空**且**等于** `committed` 且 `lock.clearance` **真实为 "RELEASED"**
⇒ **STARTING 预约、RUNNING 与其它观察一律透明透传，不记 terminal** ✓；**只记一次**
（`"release" not in seen["order"]`）✓；**没有写常量冒充真实观察**（合并进去的 clearance / event_id 都来自真实观察）✓；
**order 期望未放宽**（仍是 `["release", "receipt"]`，`:7248`）✓；**NO_CHILD 的改盘面时机未动**
（仍只在 `_write_receipt` 的真实写入返回之后）✓；**所有原断言保留**（事件实际命中、顺序、event id 与盘上那条
run-terminal 相符、无 admitted / reason / `needs a clean resource` / 非 READY / terminal 仍在 / 无 run-admitted /
**wait 恰一次** / **原 receipt 与 terminal 保留**）**一条未删未放宽** ✓。

④ **静态核（按真实 `command_run` 的观察序列逐个模拟字段来源，不是只查函数名存在）**：
① **STARTING 预约**（`:4345`）⇒ 其 `commit.event_id` 是 `run-starting` 事件（≠ terminal 锚）⇒ **透传不记**；
② **RUNNING**（`:4627`）⇒ running 事件 id（≠ terminal）⇒ **透传不记**；
③ **terminal 终局**（`:5028`）⇒ `commit.event_id` **== 槽的 terminal 锚**（helper 的匹配条件成立）⇒ **记录一次**
（真实 clearance + 真实 event id）；
④ **receipt**（`_write_receipt`）⇒ 记 `"receipt"`，**返回之后**才改 `slot.resource_status`；
⑤ **publication** ⇒ 成功 `:5203` / 失败 `:5208`（`record_failed_commit`，**不经过 `commit_observation`**）⇒ 失败路径无观察 ⇒ 不记。
⇒ 实际顺序 = **`["release", "receipt"]`** ⇒ 与期望一致 ✓。

⑤ **摘要与清单**：runner `8f15d95c08f2c7b98ae3fd628269c50a4359513127d429bd7c7054b78dab3867`（**未变**，只读）、
checker `5f595c9e693c4e34bbbb53409229d046a6270ca14896f5a599a891de384eec19`（**未变**，只读）、
admission `（本轮改，+17/−6，见 OWN §68.4）`、handoff `639dd07812bafcbc01cd13a19792ffa677591c0af0755958c0aedc1ef1752bdb`（**未变**，只读）、
helper `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326`（**未动**，只读）。
**清单 admission 186（未增未删）/ handoff 109（未动）** ⇒ **removed = []、added = []** ✓；
静态预检：AST 通过 ✓、改动用例**未定义名清单为空** ✓、`order` 期望（`:7248`）/「只记一次」守卫（`:7228`）/
真实 terminal 匹配条件（`:7226`）逐个存在 ✓；**HEAD 仍 `f2ada4c5…`** ✓、**索引为空** ✓、**全部 dirty 保留** ✓、
**046 原件保留** ✓、**未 Git** ✓。

⑥ **未闭合与不得声称**：**动态验证全 NOT_RUN**（本轮一次都没跑过）⇒ 本次修正**从未对新字节运行过**
⇒ **NOT_RUN，不是 PASS** ✓；**首交还的漏项如实承认**（外层包装未继承 helper 的 terminal 匹配条件，本轮已改，
**该漏项从未被动态验证过**）✓；**046 的结果引用原件**：B1 **红**（186 tests / 1 failure）、**B2/B3 NOT_RUN**
⇒ **046 不是 PASS** ✓；**post045 的五项整体仍未动态验证** ⇒ **不自签五项闭环** ✓；
**不签独立 L2 / 阶段 / 业务 PASS** ✓、不推进 L2/L3/R6 ✓；**occupancy unknown 无 errno 仍记为部分闭合** ✓；
**没有 429** ✓。

⑦ **剩下的事**：本轮到此**停止写入** ✓；请 MAIN 静态核齐后另给 **bootstrap047 预约与身份绑定 grant**
（**不得复用 `proc0-l1-*-046` 的 capture 名**，须按本轮新摘要重钉 release）✓。

---

## 本轮（post047 单点测试窗口修正：只给实际占位 lstat 注入，不放宽计数）— task_cfb52beb3ba3 / ctx_67ef1146da3d

① **起点与授权**：HEAD `f2ada4c5cc43f736399d9d75e6a28f0ad58bb8e4`、**六路径 dirty 保留** ✓、**索引为空** ✓、
**046 / 047 原件保留** ✓；本票**只准改** `tests/process/test_delivery_handoff.py` 中
`test_the_occupancy_of_a_capture_piece_keeps_the_errno_of_its_lstat` 与两份 OWN ✓，
生产/其它测试/helper/合同/pins/observer/recorder/B/历史 capture **只读** ✓、**未 Git** ✓；
**WRITE_ONLY**：只文本编辑 + AST/compile 静态核查（**未执行、未动态导入** tests/selftest/CLI/helper/observer/
recorder/真实FS/kernel/signal/Host/browser/media/R6/产品，**不生成 pycache/capture**）✓、**未重跑旧门** ✓。

② **047 的失败与确定原因（引用原件）**：B2 `Ran 109 tests → FAILED (failures=1)`，唯一失败在 `:5087`
`AssertionError: 2 != 1 : the lstat of the piece failed exactly once: {'failures': 2}`
⇒ 那件 piece 在**一次检查里被合法地看了两次**：① **containment 解析**（`canonical_within` → `Path.resolve()` →
`os.path.realpath` 的组件 `os.lstat`，`check-delivery-spec.py:394`）与 ② **capture 消费者的占位观测**
（`path_presence_detail`，`:1790`）⇒ 我把底层 `os.lstat` **对那个路径全局替换** ⇒ **两次都被打 EIO** ⇒ 计数 2。
**票面要求（成立）**：**不把 `assertEqual(...,1)` 放宽成 `>=1`**，改为**精确窗口**：**只在那一次真正的占位观测里武装**，
containment 的那次 lstat **不武装** ✓。

③ **本轮的改法（精确窗口，计数仍为 1）**：底层 mock 仍是 `checker.os.lstat`，签名改为 `(*args, **kwargs)`
⇒ **透明转发真实调用**（含 `dir_fd` 等关键字）✓；**武装条件收紧为「在武装窗口内 ∧ 路径是那一件 target」** ⇒
窗口外的同一路径完全不受影响 ✓；**新增透明包装 `checker.path_presence_detail`**（**真实的模块级函数** ✓）——
**窗口 = 那一次真正的占位观测**（target 时 `seen["observations"] += 1` 并武装），
窗口内**调用真实的 `real_detail(path)`** ⇒ **真实 `os.lstat` 在窗口内抛 EIO** ⇒ **由生产 carrier 归一化**成
`("unknown", {phase, type, errno})` ⇒ **没有在高层直接返回 unknown 冒充底层证据** ✓；
`try/finally` **还原武装** ✓；**其它路径透明透传**（原元组原样返回，shape 不变）✓；
**计数不放宽**：底层失败计数**仍是 `assertEqual(seen["failures"], 1)`**（现在是**真的**一次）✓；
**补真实占位 window 命中断言** `seen["observations"] == 1` ✓ 与**故障撤销后可裁断**的正控 ✓；
**原有断言一条未删未放宽**（拒绝成立、`capture piece .cmd.json is unreadable`、
**`the occupancy of the piece is unknown` + `OSError errno 5`**、**不假 missing**、单次占位失败计数 == 1、
该 run 派生证据零读、独立 run 继续被读）✓；**不改生产规避多次 lstat** ✓；**不复用 047 的 capture** ✓。

④ **静态核**：patch 目标 `checker.path_presence_detail`（checker 的**模块级真实函数**，`:465`）与 `checker.os.lstat`
（`os` 的真实属性）**都是真实属性** ✓；包装与真实函数**同参同返回 shape**、原元组原样返回 ✓；
底层 mock 支持 `*args/**kwargs` 并透明转发 ✓；`try/finally` 还原武装 ✓；
**被断言事实的来源逐项闭合**（拒绝/消息/phase-type-errno/不假missing/失败计数/观测计数/派生零读/独立run/撤销后正控
全部来自真实检查与真实探针）✓；AST 通过 ✓、改动用例**未定义名清单为空** ✓、逐名比对 **removed = []、added = []** ✓。

⑤ **摘要与清单**：runner `8f15d95c08f2c7b98ae3fd628269c50a4359513127d429bd7c7054b78dab3867`（**未变**，只读）、
checker `5f595c9e693c4e34bbbb53409229d046a6270ca14896f5a599a891de384eec19`（**未变**，只读）、
admission `c9f9208d0f4be4bc4b3e94d82f84803960f280c3f6901ad4e5fe67c8defd9b37`（**未变**，只读）、
handoff `75f3ec1285a0526600eeb383ee7b94cc274f50ce42f13f1003b1d8bd815aff4e`（**本轮改**，+39/−10）、
helper `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326`（**未动**，只读）。
**清单 admission 186（未动）/ handoff 109（未增未删）**；**HEAD 仍 `f2ada4c5…`** ✓、**索引为空** ✓、
**六路径 dirty** ✓、**046/047 原件保留** ✓、**未 Git** ✓。

⑥ **未闭合与不得声称**：**动态验证全 NOT_RUN**（本轮一次都没跑过）⇒ 本次修正**从未对新字节运行过**
⇒ **NOT_RUN，不是 PASS** ✓；**047 的结果引用原件**：B1 **全绿**（186 OK）、**B2 红 1 处**、**B3 NOT_RUN**
⇒ **047 不是 PASS** ✓；**post045 的五项整体仍未取得完整三门证据** ⇒ **本轮不自签五项闭环，也不自称任何一项已验** ✓；
**不签独立 L2 / 阶段 / 业务 PASS** ✓、不推进 L2/L3/R6 ✓；**occupancy unknown 无 errno 仍记为部分闭合** ✓；
**没有 429** ✓。

⑦ **剩下的事**：本轮到此**停止写入** ✓；请 MAIN 静态核齐后另给 **bootstrap048 预约与身份绑定 grant**
（**不得复用 `proc0-l1-*-047` 的 capture 名**，须按本轮新摘要重钉 release）✓。

---

## 本轮（post048 三项整批修复：真实终态资格、完整路径承诺、嵌套锚）— task_86f5b3d70aeb / ctx_dc5848f9bda7

① **起点与授权**：完整 base HEAD `9b3f2dd596e55d83571ad14c57f9f34647cd31a2`（MAIN 已核 clean）✓；
只准改 W 六路径 ✓，helper/recorder/observer/合同/pins/流程/spec/产品/B/旧 capture **只读** ✓；
**未 Git/reset/stash/clean/checkout** ✓、**未起子 worker** ✓；已读 AGENTS、流程 01/04、PROC0 CONTRACT rev5/PLAN/CASES、
批准补充合同 D1–D6 与 B 的 post048 四件 ✓；**WRITE_ONLY**：只文本编辑 + AST/compile 静态核查（**未执行、未动态导入**
tests/selftest/CLI/helper/observer/recorder/真实FS/kernel/signal/Host/browser/media/R6/产品，**不生成 pycache/capture**）✓。
本批 **2 BLOCKER + 1 MAJOR**；**P045-04/05 保留关闭**，原 109 追溯由 MAIN 覆盖表保留 ✓；**048 的 L1 全绿 ≠ L2 通过** ✓。

② **P048-01（BLOCKER）**：`TERMINAL_EVENT_ACTIONS` 含 `run-no-child` ⇒ 槽锚与承诺核查只拿到 detail、没有 action ⇒
把已锚记录的 action 改成 `run-no-child`（或只把 `detail.metadata_ok` 改成 false）仍能提交 `run-admitted`/READY。
**改法**：新增 `terminal_publication_problems(record, run_id)`（发布资格须 **action == "run-terminal"** ∧
**`metadata_ok is True`** ∧ **`resource_status == "CLEAN"`** ∧ **`inner_exit`/`outer` 都是严格整数** ∧ **run 相同**）；
**实际 append 门**（`commit_event` 内 `action == "run-admitted"`，同一 strict prefix）与**发布边界的前置检查**
用**同一 helper 同规则**（前置不代替 append 门）⇒ 失败即 `TERMINAL_NOT_QUALIFIED`、不写 run-admitted ✓；
checker 的严格历史里每条 run-admitted 的**嵌套锚**必须指向**同 run 的已提交 `run-terminal`** 且其资格已核 ⇒
**业务证据之前**全局拒绝、**历史已发布的那条也核** ✓。
**新增反例 2 条**（真实终态退锁后窗口）：只改 action / 只改 `metadata_ok` ⇒ 各断言无 admitted/READY/无 run-admitted、
原 terminal 与原 receipt 保留、wait 恰一次 ✓；合法 NO_CHILD/NONE、CLEAN/PENDING、CLEAN/COMMITTED 正控未误拒 ✓。

③ **P048-03（BLOCKER）**：`promised` 存了 Path，但 `committed_promise_problems` **只比 SHA**；`capture_digests`
**只遍历必需键** ⇒ 路径换值、键集多一个键都放行。**改法**：已提交 terminal 的 `sidecar`/`credential` 必须是
**非空 str 且与本次派生的实际路径逐字相同**（缺/null/错类型/异值 ⇒ 四种不同拒绝；**不用 resolve 旁路**）；
**六件键集恰等于冻结 `CAPTURE_SUFFIXES`**（额外键同样拒）；**早检查与最终检查同规则同承诺** ✓。
**新增反例 3 条**：首遍门只改 sidecar 路径、首遍门六件多一个键、**竞争窗口**（前置校验成功后、receipt 同 buffer
读取期间改路径 ⇒ **实际 append 门**拒绝）⇒ 各断言真实窗口、原 terminal/receipt/wait 保留、无 admitted/READY ✓；
原缺 SHA / 整表 / 单 suffix 的四条负例与完整正控保留 ✓；路径规则**不扩到**未产出产物的 NONE/NO_CHILD 运行 ✓。

④ **P048-02（MAJOR）**：required 只核键存在 ⇒ 嵌套锚 null/缺/非对象/错序号/错 id 全通过；历史 NO_CHILD 的 `run_id`
为 null 时无类型检查。**改法（checker 严格历史内）**：run-admitted 的嵌套锚**必为对象**、`event_id` 非空 str、
`sequence` 严格 int、**与平铺字段相等**、且**指向同 run 的已提交 `run-terminal`**（其 `metadata_ok is True ∧
resource_status == "CLEAN"`）；**run-no-child 的 `run_id` 必是有效非空 str**（**不加它没有的 inner/outer**）⇒
两者都在**业务内容之前全局零读**，历史非当前槽同样被核 ✓。
**新增反例 2 条**：嵌套锚的 5 个变体（null/非对象/错 id/错序号/同值 float 序号）与历史 NO_CHILD `run_id` 的 4 个变体
（null/缺失/错类型/空串）⇒ 逐个拒绝 + 零读 + 恢复后可裁断 ✓；**不靠真实不存在的字段造负例** ✓。

⑤ **兼容与静态模拟**：`commit_event` **参数未变**（`expected_promises` 早已可选）⇒ **29 个包装 / 31 次调用全部透传**
（问题清单为空）✓、**11 个真实调用点只有发布事务传该参数** ⇒ 独立后继不误带原 run 承诺 ✓；
返回 shape：`committed_terminal_record`/`_of` 返回**记录**、`committed_promise_problems` 仍返回**问题串列表** ✓；
mock 目标：admission 106 处、handoff 8（runner）+ 15（checker）**全是模块级真实属性** ✓；
**观察序列静态模拟**：STARTING 预约 → RUNNING → **terminal 终局**（真实 RELEASED 窗口）→ **receipt 写成** →
**实际 append**（同一 strict prefix 核资格与承诺）⇒ 本批用例只在**真实退锁后**与**receipt 同 buffer 读取期间**改动 ⇒
不提前、不在锁内、不用第 N 次调用 ✓；**self_test 与 build_synthetic_fixture 与 HEAD 逐字节相同** ⇒
1 正控 + 31 拒绝标签与精确 expect 未动，合成夹具已与新规则同形 ✓。

⑥ **摘要与清单**：runner `2e9d9d50c640f32fee550479c28279c592cb002aacd9eb1a24399df3a427feee`（+94/−31）、
checker `66257f9c76914b90762a0ffad03d45a3e6fdb32de319d0d6de131e089f5894ec`（+59/−0）、
admission `2d0f5d85af9904635680aef0b341c422e37fa26800a89498dcd0cbf7e567ca4a`（+170/−0）、
handoff `bc038a0cbcd79fedb351037d5a42c53b3d81c328fd81b7c586b326873a85777a`（+131/−0）、
helper `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326`（**未动**，只读）。
**清单 admission 191（+5）/ handoff 111（+2）**；与本批起点逐名比对 **removed = []** ✓（未删名/未改名/未删断言）✓；
**HEAD 仍 `9b3f2dd5…`** ✓、**索引为空** ✓、**未 Git** ✓。

⑦ **未闭合与不得声称**：**动态验证全 NOT_RUN**（本轮一次都没跑过）⇒ 三处修正与 **7 条新用例从未对新字节运行过**
⇒ **NOT_RUN，不是 PASS** ✓；**048 的 L1 三门全绿不等于 L2 通过** ⇒ **不签 L2 / 阶段 / 业务 PASS** ✓、
不推进 L2/L3/R6 ✓；**occupancy unknown 无 errno** 仍记为**部分闭合** ✓；
**如实标注的一处边界**：`slot.publication` 的状态层与实际发布门现在都核 CLEAN，但**历史里已发布那条 run-admitted 的锚**
在 runner 侧只由 checker 核（runner 只核自己这次的发布）⇒ 这是**既有分层**，不记为缺陷、但如实标注 ✓；**没有 429** ✓。

⑧ **剩下的事**：本轮到此**停止写入** ✓；请 MAIN 静态核齐后另给 **bootstrap049 预约与身份绑定 grant**
（**不得复用 `proc0-l1-*-048` 的 capture 名**，须按本批新摘要重钉 release）✓。

---

## 本轮（post048 静态补全：当前 slot 的发布资格 / authority 锚层）— task_f34b531d5028 / ctx_c8b54edfd538

① **起点与授权**：HEAD `9b3f2dd596e55d83571ad14c57f9f34647cd31a2`、**六路径 dirty 保留** ✓、**索引为空** ✓、
**未 Git/reset/stash/clean/checkout** ✓；沿 **W 六路径白名单**补完 P048-01，**未扩合同** ✓；
helper/recorder/observer/合同/pins/B/产品/旧 capture **只读** ✓；**WRITE_ONLY**：只文本编辑 + AST/compile 静态核查
（**未执行、未动态导入**任何测试/self_test/CLI/helper/observer/recorder/真实FS/kernel/Host/R6/产品，**不生成 pycache/capture**）✓、
**未重跑 capture** ✓。

② **本轮承认的静态遗漏（如实）**：上一轮把 P048-01 的资格核做在**实际 append 门**与 **checker 的历史 run-admitted
绑定**上，而**两端 slot 锚层**仍只用 `record.action in TERMINAL_EVENT_ACTIONS`（两个枚举值）⇒
**当前 authority 的 slot 事实**（CLEAN/PENDING 锚着 run-no-child 或未认证的 terminal）**没有被锚层拒绝**
⇒ 「我这次发布最后会挡住」**不能替代**当前 authority 的事实门 ⇒ **本轮补完** ✓。

③ **补完的规则（两端同一份）**：`slot.publication ∈ {PENDING, COMMITTED}` ⇒ 锚**必须**是
**action == "run-terminal"** ∧ **`metadata_ok is True`** ∧ **`resource_status == "CLEAN"`**
∧ **`inner_exit`/`outer` 严格整数** ∧ **run 与槽相同**；`publication == NONE` ⇒ 锚**可以**是 run-no-child
（合法历史、**不要求**可发布资格）。
⇒ **同一条规则函数带 label**（runner `:3098` / checker `:957`）：发布门 label = "the publication"，
锚层 label = "the published slot" ⇒ **一处规则、两处消费，不会一处有条件而另一处没有** ✓。
**落点**：runner `validate_slot_anchor`（`:2099`，发布分支 `:2141`）⇒ **只读 status** 与**每个写事务**；
runner append 门（`:1774` 起）与发布边界前置检查；checker `check_slot_anchor`（发布分支 `:1030`）⇒
**严格历史、业务证据之前**；checker 严格历史的 run-admitted 绑定（`:1219` 起）⇒ **每一条已发布的 admission 都核** ✓。

④ **新增 10 条直接反例**：**当前 slot 的发布资格（runner 3 条）** —— 真实 terminal 已提交、原锁已释放、
**receipt 写失败留下 CLEAN/PENDING 且无 admitted**，只改 action 或 `metadata_ok` ⇒ **只读 status 在 authority 层拒绝**
（`admission == "UNKNOWN"`、`history_problems` 点名）+ **写入口拒绝**（PENDING ⇒ `RECEIPT_PENDING`）
+ **无新事件/无 lease/无 child**；**COMMITTED 对应反例** ⇒ status 拒绝、写入口在**锚层**拒绝（`SLOT_ANCHOR_UNRESOLVED`）。
**checker 侧 1 条** ⇒ 全局**零业务证据内容**、恢复后可裁断 ✓。
**P048-03 补齐 6 条（两窗口各 3 变体）**：**sidecar 删路径 / credential 改路径 / credential 删路径**
× **首门（真实退锁后）** 与 **实际 append 前（receipt 同 buffer 读取期间）** ⇒ 每个变体两窗口都有直接测试 ✓
（上一轮只有「another sidecar path」与「额外 key」）。

⑤ **嵌套锚与真实 terminal 的 sequence 实际相等（补核）**：runner `:1785`（锚的 sequence == terminal 记录的 sequence）、
checker `:1248`（嵌套锚的 sequence == 它命中的 terminal 记录的 sequence）⇒ **strict 整数 / 同 run / 资格规则全链保持、
未放宽** ✓。

⑥ **兼容与静态模拟**：`commit_event` **参数未变**（本轮**未新增任何生产参数**）⇒ **29 个包装 / 31 次调用全部透传**
（问题清单为空）✓、**11 个真实调用点只有发布事务传 `expected_promises`** ⇒ 独立后继不误带原 run 承诺 ✓；
返回 shape 未变 ✓；mock 目标 admission **109 处** + handoff **8（runner）+ 15（checker）** 全是模块级真实属性 ✓；
观察序列静态模拟 STARTING→RUNNING→terminal→receipt→append，用例只在**真实退锁后**与**receipt 同 buffer 期间**改动 ✓；
**self_test 与 build_synthetic_fixture 与 HEAD 逐字节相同** ⇒ 1 正控 + 31 拒绝标签与精确 expect 未动 ✓；
四个改动文件**未定义名清单为空** ✓。

⑦ **摘要与清单**：runner `9a79decec75515f4169c599038c49b2e0a30cb82552440020bf8155599ba3082`（+113/−33）、
checker `07969e21959f2304f07d8a0d17d4768fae3d94cb23089ad7ff8bea62b820f9ee`（+110/−2）、
admission `c0de2fe3b20eca5922c785d4f5545cd04b5d59960eaa8657e9c4fab69f12e9a4`（+422/−0）、
handoff `b53632ac12846264578476f377d6ee6ff22041e2a51d2031afcb942098043204`（+178/−0）、
helper `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326`（**未动**，只读）。
**清单 admission 200（186→200）/ handoff 112（109→112）**；与本轮起点逐名比对 **removed = []** ✓
（未删名/未改名/未删断言）✓；**HEAD 仍 `9b3f2dd5…`** ✓、**索引为空** ✓、**未 Git** ✓。

⑧ **未闭合与不得声称**：**动态验证全 NOT_RUN**（本轮一次都没跑过）⇒ 本轮补完的资格层、10 条新用例与两处
sequence 相等核**从未对新字节运行过** ⇒ **NOT_RUN，不是 PASS** ✓；**048 的 L1 三门全绿不等于 L2 通过**
⇒ **不签 L2 / 阶段 / 业务 PASS** ✓、不推进 L2/L3/R6 ✓；
**checker 锚层可达性如实标注**：对**已发布**的槽，journal 层的 run-admitted 绑定**先到**、锚层是纵深防御；
锚层的**直接可达**情形是**未决发布（PENDING）**的槽 ⇒ 由 **runner 侧**直接证明，checker 侧的直接用例证明的是
**先到的 journal 层**与**全局零业务读** ⇒ **不把纵深防御说成直接证据** ✓；**occupancy unknown 无 errno 仍部分闭合** ✓；
**没有 429** ✓。

⑨ **剩下的事**：本轮到此**停止写入** ✓；请 MAIN 静态核齐后另给 **bootstrap049 预约与身份绑定 grant**
（**不得复用 `proc0-l1-*-048` 的 capture 名**，须按当前摘要重钉 release）✓。

---

## 本轮（post048 静态补全之二：新增历史前门后的精确测试期望）— task_183ca32be677 / ctx_1a3ea2f092e8

① **起点与授权**：HEAD `9b3f2dd596e55d83571ad14c57f9f34647cd31a2`、**六路径 dirty 保留** ✓、**索引为空** ✓、
**未 Git/reset/stash/clean/checkout** ✓；本票只准改 **checker 的 `self_test` 测试函数**、**两个测试套件**与**两份 OWN** ✓，
**checker 生产 validator 与 runner 只读** ✓，helper/合同/pins/recorder/observer/B/旧 capture **只读** ✓；
**未改产品/合同、未扩大安全要求** ✓；**WRITE_ONLY**：只文本编辑 + AST/compile 静态核查（**未执行、未动态导入**
tests/selftest/CLI/helper/observer/recorder/真实FS/kernel/Host/R6/产品，**不生成 pycache/capture**）✓。

② **本轮承认的静态遗漏（如实）**：上一轮在 checker 严格历史里新增 **run-admitted 的绑定前门**（嵌套锚、同 run、
terminal 资格）后，我只核了「`self_test` 函数体与 HEAD 逐字节相同」⇒ **那不是兼容性证明**：新门让**某些既有精确期望
不可达**，而我没有逐条静态核过「先拒层」⇒ 本轮补齐。

③ **MAIN 指出的确定失配（已改）**：self_test 的 `terminal_event_metadata_not_ok` 把历史所有 run-terminal 的
`detail["metadata_ok"]` 改成 false ⇒ **严格历史的绑定前门先到** ⇒ 首拒诊断是
**`REJECTED_JOURNAL_BROKEN: the terminal that the admission event binds does not certify its metadata`**，
而旧的（后置收据核查）`the committed terminal event does not certify the metadata` **已不可达** ⇒
expect 换成**实际先拒层的那句完整诊断**（`:3661`）⇒ **标签不变、变异不变、断言强度不变**（仍是精确诊断的
`any(expect in problem)`，**不是**「problems 非空」、**不是**宽 OR）✓。

④ **同根收敛（逐条矩阵，变异 → 生产路径 → 首拒诊断 → 测试用途）**：
① self_test 的 terminal metadata ⇒ 严格历史绑定门 ⇒ `…the terminal that the admission event binds does not certify its metadata`；
② handoff admission 的 **`run_id`** ⇒ 同门 ⇒ `REJECTED_JOURNAL_BROKEN: the admission event binds a terminal of another run`；
③ 同上的 **`terminal_event_id`** ⇒ 嵌套锚与平铺字段不等 ⇒ `…the terminal anchor of an admission event names another event`；
④ 同上的 **`terminal_sequence`** ⇒ **变异本就是同类型错值**（`rewrite_journal` 对严格整数用「原值 + 1」，**不触发类型门**）
⇒ 嵌套锚序号与平铺序号不等 ⇒ `…the terminal anchor of an admission event names another sequence`；
⑤ handoff terminal 的 **`run_id`** ⇒ 同 ②（该用例原期望的锚层 `REJECTED_UNSTABLE_AUTHORITY: …` **已不可达**）⇒ 同 ② 的诊断。
⇒ **其余 27 条 self_test 精确 expect 与两套件其余负例逐条静态核过、先拒层未变 ⇒ 一条未动** ✓。
**如实标注两点**：②–⑤ 的新诊断**不带 slot id**（严格历史不知道 packet 的 slot）⇒ 那几条「另一个 slot 不被牵连」的断言
自然成立，而**期望本身仍是精确的一句**；④⑤ 的**后置收据绑定门**在这两个变异上**已不可达**（只剩纵深防御）⇒
**没有为它们编造用例，也没有削弱前门** ✓。

⑤ **兼容与静态模拟**：本轮**只改期望与变异生成**，**生产 validator 与 runner 未改** ⇒ `commit_event` 参数未变、
**29 个包装 / 31 次调用全部透传**（问题清单为空）✓；mock 目标 admission **109 处** + handoff **8+15** 全是模块级真实属性 ✓；
**self_test 的 31 个拒绝标签 + 1 个正控全保**、**合成夹具与 HEAD 逐字节相同** ✓；四个改动文件**未定义名清单为空** ✓；
本轮**未新增故障注入** ⇒ 不涉及窗口变化 ✓。

⑥ **摘要与清单**：runner `9a79decec75515f4169c599038c49b2e0a30cb82552440020bf8155599ba3082`（**本轮未变**）、
checker `0a6328d3e780bc7e4585db37d2093d402e8ba6bb27f98ec6fbcc0226b4289c5f`（+111/−3：§71 锚层 + 本轮一条 expect）、
admission `c0de2fe3b20eca5922c785d4f5545cd04b5d59960eaa8657e9c4fab69f12e9a4`（**本轮未变**）、
handoff `755e6d18eba0f0f64c2520011ea5989cafd58f429e3cca74de2a7c66e86ee521`（+186/−4）、
helper `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326`（**未动**，只读）。
**清单 admission 200（186→200）/ handoff 112（109→112）**；与本轮起点逐名比对 **removed = []** ✓
（未删名/未改名/未删断言）✓；**HEAD 仍 `9b3f2dd5…`** ✓、**索引为空** ✓、**未 Git** ✓。

⑦ **未闭合与不得声称**：**动态验证全 NOT_RUN**（本轮一次都没跑过）⇒ 五条改写的期望**从未对新字节运行过**
⇒ **NOT_RUN，不是 PASS** ✓；**048 的 L1 全绿不等于 L2 通过** ⇒ **不签 L2 / 阶段 / 业务 PASS** ✓、不推进 L2/L3/R6 ✓；
④⑤ 的后置绑定门**只剩纵深防御、无直接用例**（如实标注，**不是已闭合**）✓；**occupancy unknown 无 errno 仍部分闭合** ✓；
**没有 429** ✓。

⑧ **剩下的事**：本轮到此**停止写入** ✓；请 MAIN 静态核齐后另给 **bootstrap049 预约与身份绑定 grant**
（**不得复用 `proc0-l1-*-048` 的 capture 名**，须按当前摘要重钉 release）✓。


---

## 本轮（post049 两处测试修正：身份不变的断言与错误的 mutator 协议）— task_1658aa29117c / ctx_71320001757f

① **起点与授权**：HEAD `9b3f2dd596e55d83571ad14c57f9f34647cd31a2`、**六路径 dirty 保留** ✓、**索引为空** ✓、
**未 Git/reset/stash/clean/checkout** ✓；本票只准改 **`tests/process/test_delivery_admission.py` 的相关两条用例
及其必要的共享 helper** 与**两份 OWN** ✓，**runner / checker / handoff / helper / 合同 / pins / recorder /
observer / B / 历史 capture 全部只读** ✓；**WRITE_ONLY**：只文本编辑 + AST/compile 静态核查（**未执行、未动态导入**
tests/selftest/CLI/helper/observer/recorder/真实FS/kernel/信号/Host/R6/产品，**不生成 pycache/capture**）✓、
**未重跑旧门** ✓。

② **MAIN 的真实定位（成立，我接受并据此改）**：我上一轮把「只读 status 未带锚层诊断」当成**生产的开放项**，
**是错误的归因**。真实原因是 **mutator 协议用错**：`a_run_whose_receipt_failed_and_whose_terminal_changed`
内部按 **record-mutator** 调 `mutate(record)`，而 metadata 变体传进去的是
`break_the_promise_of_the_committed_terminal(...)` —— 那是 **detail-mutator + 零参 journal-action** 的组合
⇒ ⇒ **`TypeError` 发生在 journal 变异之前** ⇒ ⇒ 被 `command_run` 的收据阶段归一化成**普通失败**
⇒ ⇒ **journal 从未被变异** ⇒ ⇒ status 合法地报 **BLOCKED / RECEIPT_PENDING** 且**没有 history_problems**
⇒ ⇒ **不是「锚层没触发」，而是变异根本没发生** ⇒ ⇒ **生产没有缺口** ✓ ⇒ 本轮**未改任何生产代码** ✓。

③ **修法一：身份不变的断言（不再按 action 名断言）**：共享断言 `assert_the_publication_is_refused` 原先断言
journal 里仍有 `"run-terminal"` ⇒ 而「改 action」变体**有意**把它改成 `run-no-child` ⇒ 该断言对该变体**不适用**。
改后**按事件身份**证明「所锚事件仍在」：**恰有一条**记录的 `event_id` 等于观察到的 terminal 事件 id、其
**sequence** 等于状态里槽锚的 sequence、其 **run_id** 等于槽的 run_id、**没有 run-admitted**；
**原 receipt 仍在、原 wait 恰一次、权威非 READY、拒绝层精确全部保留** ⇒ ⇒ **没有把「事件仍在」减弱成
「journal 非空」** ✓。**按变体各自再核真实事实**（`expect` 回调）：改 action ⇒ 锚记录 action **确实**是
`run-no-child` 且 certification **仍是 True**；改 metadata_ok ⇒ 锚记录 action **仍是** `run-terminal` 且
certification **确实**是 False；改产物路径 / 加额外键（4 处）⇒ action **仍是** `run-terminal`、certification
**仍是** True（**其它事实未变**）✓。

④ **修法二：三种 mutator 协议明确分开**：
**record mutator** `break_the_committed_terminal_record(mutate_record)`（改**记录本身**的事实，如 action）、
**detail mutator** `break_the_detail_of_the_committed_terminal(mutate_detail)`（改 **detail** 的事实，如
certification；**原名 `break_the_promise_of_the_committed_terminal`，本轮改名以自证协议**）—— 两者都接收
**一参** mutator 并返回**零参** journal action；**零参 journal action** 是
`observe_the_terminal_after_its_release` 与 `a_run_whose_receipt_failed_and_whose_terminal_changed` 接收的东西
⇒ ⇒ **协议不可能再混用**（传错即 `TypeError`，而 TypeError 已不再能冒充「收据真的失败」）✓。

⑤ **收据失败 helper：先证明变异命中，再抛预期错误**：变异前后各读一次 journal ⇒ **条数不变、事件 id 顺序不变、
sequence 不变、run_id 不变、恰好一条记录不同、且那一条就是 terminal 记录** ⇒ ⇒ 证明「**变异目标真实命中一次，
只有目标 terminal 的指定字段变化，事件 id/seq/head 连续性保留**」（新增 `read_the_journal` 与
`assert_the_journal_only_changed_the_terminal`）✓；**再抛** `OSError(5, "the receipt could not be written")`
⇒ ⇒ 随后断言 **`payload["receipt_error"]["reason"] == "OSError"` 且 detail 含 `Errno 5`** ⇒ ⇒
**任意 TypeError / 普通失败都不再能冒充「收据真的失败」** ✓；metadata 变体另在**盘上 raw journal** 断言
terminal 的 `metadata_ok` **确实**为 False ✓。

⑥ **共享 authority 断言参数化（不降低 UNKNOWN）**：`assert_the_authority_refuses_its_published_slot(expected)`
新增**该变体的精确诊断**参数：改 action ⇒ `"the published slot is bound to an event that is not a run terminal"`；
改 metadata ⇒ `"the terminal that the published slot binds does not certify its metadata"`；
两者**都**保留 `admission == "UNKNOWN"`、**点名 history_problems**、**写入口拒绝（RECEIPT_PENDING）**、
**无新 event / 无 lease / 无 child**、**wait 恰一次** ⇒ ⇒ **没有把 UNKNOWN 降成 BLOCKED 去迁就未变异的夹具** ✓。
两条期望与生产文本**逐字对齐**（`tools/run-delivery.py:3116` 与 `:3121` + 标签 `the published slot`，
由 `validate_slot_anchor` 在 `publication ∈ {PENDING, COMMITTED}` 时用**同一条** `terminal_publication_problems`
规则产生，`:2136`）⇒ **authority 侧与 publication 侧同源** ✓。

⑦ **兼容与静态扫（全部 AST/compile，未执行）**：四个改动文件**全部解析并 `compile()` 通过** ✓；
**未定义名**（`symtable` 作用域扫）两个套件只剩 `__file__` ⇒ **本轮新增代码未定义名 = 0** ✓；
`commit_event` 生产签名未变 ⇒ 两个套件里 **27 处**替换（handoff **0** 处）**每一个都接受并透传全部七个参数**
⇒ **问题清单 = []** ✓；mock 目标 admission **25 个不同目标 / 109 次调用**、handoff **7 个 / 15 次**，
**全是所属模块的真实模块级属性** ⇒ **缺失 = []** ✓；
**三种协议静态扫**：`record` **3** 处、`detail` **9** 处、`action` **2** 处、`seam` **10** 处，
只报 **4 处**“不是调用”的条目 = **3 处零参方法引用**（`change_the_sidecar` / `change_the_credential` /
`change_the_resource_of_the_slot`，本就是零参动作）+ **1 处 `lambda: None`** ⇒ ⇒ **4 处均良性，无真实混用** ✓。

⑧ **摘要与清单**：runner `9a79decec75515f4169c599038c49b2e0a30cb82552440020bf8155599ba3082`（**本轮未变**）、
checker `0a6328d3e780bc7e4585db37d2093d402e8ba6bb27f98ec6fbcc0226b4289c5f`（**本轮未变**）、
admission `c34e1a63d0d6562db9cc313bba2080aa6c6879247ad367424c31d768e2c7f9ce`（本轮已改，累计 +548/−8）、
handoff `755e6d18eba0f0f64c2520011ea5989cafd58f429e3cca74de2a7c66e86ee521`（**本轮未变**，累计 +186/−4）、
helper `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326`（**未动**，只读）。
**清单 admission 200（HEAD 186 → 200）/ handoff 112（HEAD 109 → 112）**；对 HEAD 逐名比对 **removed = []** ✓
（**未删名 / 未改名 / 未删断言**）✓；本轮**只改写 049 已存在的两条用例与其共享 helper** ⇒ **本轮不增不减用例** ✓。
**diffstat（对 HEAD）**：OWN handover +267/−0（2733 行）、OWN report +490/−0（8520 行）、admission +548/−8、handoff +186/−4、
checker +111/−3、runner +113/−33 ✓。**HEAD 仍 `9b3f2dd5…`** ✓、**索引为空** ✓、**未 Git** ✓、
**六路径 dirty 与 049 的 capture 原件全部保留** ✓。

⑨ **未闭合与不得声称（如实）**：**动态验证全 NOT_RUN**（本轮**一次都没跑过**）⇒ 本轮两处修正
**从未对新字节运行过** ⇒ **状态是 NOT_RUN，不是 PASS** ✓；**静态核对 ≠ 运行全过** ✓；
**049 的结果引用原件**：B1 **红**（200 tests / 2 failures）、**B2/B3 NOT_RUN** ⇒ **049 不是 PASS** ✓；
**post048 的五项与两轮静态补全整体仍未取得完整三门动态证据**（B3 从未跑过）⇒ **不自签五项闭环** ✓；
**不签独立 L2 / 阶段 / 业务 PASS** ✓，**不推进 L2 / L3 / R6** ✓；
**occupancy unknown 无 errno 仍记为部分闭合** ✓；**没有 429** ✓。

⑩ **剩下的事**：本轮到此**停止写入** ✓；请 MAIN 静态核齐后另给 **bootstrap050 预约与身份绑定 grant**
（**不得复用 `proc0-l1-*-049` 的 capture 名**，须按当前摘要重钉 release）✓。


---

## 本轮（post050：收据窗口的事件身份补齐，仅静态修复）— task_4f13581ac5f1 / ctx_097f71b5c415

① **起点与授权**：HEAD `9b3f2dd596e55d83571ad14c57f9f34647cd31a2`、**六路径 dirty 保留** ✓、**索引为空** ✓、
**049 与 050 的失败原件与 capture 全部保留** ✓；本票只准改 **`tests/process/test_delivery_admission.py` 的相关窗口
与必要的共享 fixture** 与**两份 OWN** ✓；**生产 runner / checker / handoff / helper / 合同 / pins / 原 recorder /
observer / B / 历史 capture 全部只读** ✓；**未 Git** ✓；**WRITE_ONLY**：只文本编辑 + AST/compile/只读 Git/散列/静态检查
（**未执行、未动态导入** tests/selftest/CLI/helper/observer/recorder/真实FS/kernel/产品/R6，**不生成 capture/pycache**）✓、
**未重跑任何门** ✓。

② **MAIN 的裁决 (b)（照此实现）**：**在变异前从真实已提交 journal 捕获 terminal 的 event_id / sequence / run_id**；
**不能从事后 state 反推身份来掩盖事件被替换**；**不能 `seen.get` 回退**；**不能放松断言** ✓。
050 的真实结果引用原件：**B1 200 tests / 4 errors、B2/B3 NOT_RUN、656 source + 8 protected 无漂移**，
四条 error 全是 `seen["event_id"]` 的 **KeyError** ⇒ **收据窗口没有产出事件身份** ✓。

③ **改了什么（三处生产点 + 一处共享断言，全部只在测试侧）**：
① **seam** `observe_the_terminal_after_its_release`（`:6979`）：`seen` 增加 `sequence` / `run_id`；
窗口打开时**先**从**真实已提交 journal** 取身份（`:7012`–`:7016`），再断言**提交证明的 sequence 与 journal 的
sequence 相同**（`:7019`），**最后**才 `mutate()`（`:7022`）；
② **收据窗口生产者 A**（`test_a_terminal_that_commits_another_path_after_the_first_check_is_not_published`，`:7651`）：
`:7669` 快照 → `:7670` 捕获身份 → `:7673` 变异 → `:7675` **验证实际改动**；
③ **收据窗口生产者 B**（`publish_with_a_committed_path_of_an_artefact` 的 receipt-window 分支，`:7972`–`:7990`）：
`:7983` 快照 → `:7984` 捕获身份 → `:7987` 变异 → `:7988` **验证实际改动**；
④ **共享断言** `assert_the_publication_is_refused`（`:7497`）：先断言 `seen` **确实含有** `event_id`/`sequence`/`run_id`
（`:7515`–`:7517`，**不是 `.get` 回退**）→ event id 在 journal 中**恰一次**（`:7526`）→ **原 sequence / 原 run_id**
一致（`:7529`、`:7531`）→ **状态槽锚与观察到的 event_id / sequence / run 三者一致**（`:7535`–`:7540`）；
**原断言全部保留**（无 admitted、非 READY、原精确拒绝层、**wait 恰一次**、**receipt 保留**、无 run-admitted）✓。
**新增三个只读 journal 的共享 helper**：`the_committed_record_of_the_event`（`:7729`）、
`capture_the_identity_of_the_committed_terminal`（`:7743`，**恰一个本 run 的 run-terminal**，身份字段合法，
可选 `event_id` 一致性核对，可选 `actions` 供 seam 接受 `run-no-child`——生产 `run-delivery.py:1814` 对
run-terminal 与 run-no-child **都写槽锚**）、
`assert_the_promise_of_the_terminal_really_changed`（`:7787`，**恰好一条记录变了、身份三字段未变、计划的那个路径
字段确实变了 / 确实没了**）✓。

④ **静态核对「回调触发时 terminal 确实已提交」**：`run_delivery.read_json_and_digest_constrained` 在整个 runner 里
**只有一处调用** `tools/run-delivery.py:5249` ⇒ **回调只触发一次**；该调用点之前已完成槽锚核对（`:5201`–`:5204`）、
head 核对（`:5220`–`:5223`）、`committed_terminal_record(...)` 从**真实已提交历史**读出终止记录（`:5227`）、
资格核对（`:5236`）、第一次承诺核对（`:5243`）⇒ ⇒ **terminal 一定已提交并在其前缀里，不存在更早的读**；
变异落点仍在**第一次核对之后、真正 append 之前**（`commit_event(..., "run-admitted", ...)` 在 `:5270` 之后）
⇒ **窗口语义未变**、**被测生产行为零改动** ✓。

⑤ **身份数据流表（共享断言的每个调用点，含间接 helper）**：共享断言共 **7 个直接调用点** + **6 个间接调用点**：
#1 `…another_action…`（断言 `:7571`，seam `:7563`，变异 `:7564`）、#2 `…does_not_qualify…`（`:7595`，seam `:7587`，
变异 `:7588`）、#3 `…another_path_for_the_sidecar…`（`:7619`，seam `:7611`，变异 `:7612`）、
#4 `…another_piece…`（`:7643`，seam `:7635`，变异 `:7636`）、#5 `…another_path_after_the_first_check…`
（`:7685`，**自建 dict** `:7661`，采集 `:7670`，变异 `:7673`）、#6 helper 的**第一道门**分支（`:7997`，seam `:7966`，
变异 `:7967`）、#7 helper 的**收据窗口**分支（`:7997`，**自建 dict** `:7974`，采集 `:7984`，变异 `:7987`）；
**六个间接调用**（`:8003`、`:8017`、`:8032`、`:8046`、`:8060`、`:8074`）走 #6（三条，窗口 `"the first gate"`）或
#7（三条，窗口 `"the actual append"`）⇒ ⇒ **所有 `seen` 的三个必需键都在本轮的采集点定义，且严格发生在变异之前** ✓。

⑥ **协议与签名逐个核对（全文件）**：三种 mutator 协议 = record **3** 处 / detail **9** 处 / 零参 action **2** 处 /
seam **10** 处，只报 **4 处**“不是调用”的条目 = **3 处零参方法引用** + **1 处 `lambda: None`**（均良性）✓；
mock 目标 admission **25 个 / 109 次**、handoff **7 个 / 15 次**，**缺失 = []** ✓；
`commit_event` 生产签名未变，**27 处**替换全部透传七参，**问题清单 = []** ✓；
**未定义名**只剩 `__file__` ⇒ **本轮新增代码未定义名 = 0** ✓；四个改动文件全部 AST 解析并 `compile()` 通过** ✓。

⑦ **摘要与清单**：runner `9a79decec75515f4169c599038c49b2e0a30cb82552440020bf8155599ba3082`（**未变**）、
checker `0a6328d3e780bc7e4585db37d2093d402e8ba6bb27f98ec6fbcc0226b4289c5f`（**未变**）、
admission `20ef1fa5083600e79daec75fc8b15973008c6050117406dca5f6359f046d2e4e`（**已改**，本轮 +127/−2，累计 +675/−10）、
handoff `755e6d18eba0f0f64c2520011ea5989cafd58f429e3cca74de2a7c66e86ee521`（**未变**）、
helper `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326`（**未动**）。
**测试名称保留比对（对 HEAD 逐名）**：admission **200**（HEAD **186**，**removed = []**，新增 **14**）、
handoff **112**（HEAD **109**，**removed = []**，新增 **3**）⇒ **未删名 / 未改名 / 未删用例**；
**本轮只改写 050 已存在的四条用例与其共享 helper，不增不减用例** ✓。
**HEAD 仍 `9b3f2dd5…`** ✓、**索引为空** ✓、**未 Git** ✓、**049/050 原件保留** ✓。

⑧ **未闭合与不得声称**：**动态验证全 NOT_RUN**（本轮一次都没跑过）⇒ 本轮的身份采集与断言**从未对新字节运行过**
⇒ **NOT_RUN，不是 PASS** ✓；**050 仍是红**（B1 200 tests / 4 errors，B2/B3 NOT_RUN）⇒ **050 不是 PASS** ✓；
**B3 的 1 正控 31 拒绝仍未取得** ⇒ **不自签五项闭环** ✓；**不签独立 L2 / 阶段 / 业务 PASS** ✓，
**不推进 L2/L3/R6** ✓；**occupancy unknown 无 errno 仍部分闭合** ✓；**没有 429** ✓。

⑨ **剩下的事**：本轮到此**停止写入** ✓；请 MAIN 静态核齐后另建 **051 身份绑定 grant**
（**不得复用 `proc0-l1-*-050` 的 capture 名**，须按当前摘要重钉 release）✓ ⇒ 之后才可运行 B1→B2→B3。


---

## 本轮（post051 精确期望校正 + B2/B3 的 post048 文案静态核对）— task_b228f32f23ba / ctx_80f4b5746c5e

① **起点与授权**：HEAD `9b3f2dd596e55d83571ad14c57f9f34647cd31a2`、**六路径 dirty 保留** ✓、**索引为空** ✓、
**049/050/051 全部 capture 原件保留** ✓、**未 Git / 未清理** ✓；本票只准改
**`tests/process/test_delivery_handoff.py` 那一条用例的前置状态与精确诊断断言** 与**两份 OWN** ✓；
**source / production / checker / admission / helper / 合同 / pins / recorder / observer / B / 旧证据 全部只读** ✓；
**WRITE_ONLY**：只文本编辑 + AST/compile/只读 Git/散列/静态检查（**未执行、未动态导入** tests/selftest/CLI/helper/
observer/recorder/真实FS/kernel/产品/R6，**不生成 capture/pycache**）✓、**未重跑任何门** ✓。

② **MAIN 的裁决与本轮实现**：该用例应核**已发布槽资格层**的精确诊断
**"the published slot is bound to an event that is not a run terminal"**；checker `check_slot_anchor` 的
**:1025 分支**对 PENDING/COMMITTED 进入 qualification，旧文案只在 **:1032 的 elif**（未发布槽）⇒ 原期望不可达。
本轮：新增**前置断言** `slot.publication == "COMMITTED"`（`:3572`–`:3573`，该前提由 051 B2 的实测反证过），
精确诊断改为该句（`:3580`–`:3582`，与 checker 自己的 `terminal_publication_problems` 副本 **:957**–**:990**、
首条 **:975** 逐字相符）；**原完整链正控、精确拒绝、零业务读取、finally 原字节还原、还原后完整链通过全部保留** ✓；
**只断言精确诊断**（不是「任意 problem」）✓；**未改生产迁就测试** ✓；**未删/改名用例** ✓。

③ **B2 的静态核对（变异前置 → 生产首拒 → 测试预期）**：把 post048 两轮引入或挪动的生产文案逐条列出，
再把两个套件里**所有**引用它们的期望（含矩阵表里的 dict 值）全部找出，逐条读前置与首拒：
- handoff `:3548`（本轮改）：已发布槽的锚被改指本 run 的 `run-starting` ⇒ 首拒 = checker **:1025** 发布资格分支
  ⇒ 精确诊断 **"the published slot is bound to an event that is not a run terminal"** ⇒ **本轮修正** ✓。
- handoff `:905` 矩阵（终态 `run_id`）：首拒 = checker **:1258**「the admission event binds a terminal of another run」
  （严格历史先于 :1287 的槽锚层）⇒ post048 已改指 ✓。
- handoff `:983` 矩阵（平铺 `terminal_event_id` / `terminal_sequence`）：首拒 = checker **:1235** / **:1240**
  （嵌套锚与平铺字段不等）⇒ post048 已改指 ✓。
- handoff `:1806`（终态的 sidecar/credential digest）：**严格历史不触发**（必需字段门只查存在性，
  严格整数门只查 inner_exit/outer/generation）⇒ 首拒仍是后面的绑定层 ✓。
- handoff `:757`（publication 改 PENDING 且删掉该 run 的 publication）：严格历史仍合法 ⇒ 首拒不变 ✓。
- handoff `:2028`（迟到取消）：**非 post048 文案**（关键词误命中）✓。
- admission 的 11 条承诺/资格期望：全部是**精确措辞**，与 runner 的 `committed_promise_problems`（**:3034**）、
  `terminal_publication_problems`（**:3098**）、`validate_slot_anchor`（**:2099**，发布分支 **:2136**）一致 ✓。
⇒ ⇒ **B2 侧只发现并修正了这一处不可达期望**，其余逐条静态可达，且与 051 的实测（B2 恰好一条失败、B1 200 OK）互相印证 ✓。

④ **B3 self_test 的逐条核对（沿 fixture 构造 → 生产首拒，不只搜字符串）**：**30 条拒绝 + 1 正控 + 1 错误外部摘要 = 32 标签** ✓；
逐条的首拒分支与期望见报告 §75.3 的表（:2778 / :2764 / :2675 / :2684 / :2693 / :2710 / :2712 / :2804 /
:1397–:1420 / :1567 / :1876 / :2177 / :1580 / :2032 / :1826 / :2149 / :2349 / :2429 / :2599 / :1590 / :2027 /
:2410 / :1796 / :1262 / :795 / :1127）⇒ ⇒ **30 条期望逐条可达，首拒与 fixture 构造一致；未发现真实冲突** ✓。

⑤ **fixture 与 post048 新门的相容性（逐字段）**：夹具 state 的 **`"slot": None`**（**:3166**）⇒ `check_slot_anchor`（**:992**）
在 slot 为 None 时直接返回 ⇒ **发布资格分支（:1025）在 self_test 里永不触发** ✓；夹具终态 detail 含齐
`TERMINAL_DETAIL_REQUIRED` 的 **16** 个字段（**:3203**–`:3218**）⇒ 必需字段门（**:1176**）不触发 ✓；
夹具 admission detail 含齐 `ADMISSION_DETAIL_REQUIRED` 的 **12** 个字段且嵌套锚六项条件全对
（**:3134**–**:3146**）⇒ 嵌套锚门（**:1218**–**:1268**）不触发 ✓；夹具无 run-no-child ⇒ **:1203** 不触发 ✓。

⑥ **遮蔽如实标注**：checker **:2510–:2511**「the committed terminal event does not certify the metadata」
自严格历史前门生效后，对「journal 终态 metadata_ok 被改」这一变异**只剩纵深防御** ⇒ **标注为遮蔽，不是已闭合** ✓。

⑦ **发现但本轮未改的一处（按 MAIN 要求先列，不越界）**：`tests/process/test_delivery_handoff.py:5299–5302`
（`test_a_published_slot_anchored_to_another_action_is_refused_before_any_evidence`，`:5268`）：前置 = 已发布槽所锚
那条记录（终态）的 action 被改成 `run-no-child`；**首拒确定** = checker **:1251–:1253**
「REJECTED_JOURNAL_BROKEN: the admission event does not bind a committed run terminal」；现断言是**宽 OR**
（`"REJECTED_JOURNAL_BROKEN" in problem or "REJECTED_UNSTABLE_AUTHORITY" in problem`）；建议收紧为该精确首拒诊断，
**本轮未改，等 MAIN 裁决**。这是两个套件里**唯一**的宽 OR ✓，它**不会失败** ⇒ **不是冲突，是可收紧项** ✓。

⑧ **摘要与清单**：runner `9a79decec75515f4169c599038c49b2e0a30cb82552440020bf8155599ba3082`（未变）、
checker `0a6328d3e780bc7e4585db37d2093d402e8ba6bb27f98ec6fbcc0226b4289c5f`（未变）、
admission `20ef1fa5083600e79daec75fc8b15973008c6050117406dca5f6359f046d2e4e`（未变）、
handoff `6e66ae0be7af81a5e40667dd43bfdfa07d1e0a14711202364b60edd054d3c41c`（**已改**，本轮 +9/−5，累计 +195/−9）、
helper `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326`（未动）。
**测试名称保留比对（对 HEAD 逐名）**：admission **200**（HEAD **186**，**removed = []**，新增 **14**）、
handoff **112**（HEAD **109**，**removed = []**，新增 **3**）⇒ **未删名 / 未改名 / 未增删用例**；本轮只改写一条既有用例 ✓。
**静态核查**：四文件 AST 解析并 compile() 通过 ✓；未定义名只剩 `__file__` ✓；mock 目标 admission 25/109、
handoff 7/15 缺失 [] ✓；`commit_event` 包装 27 处全部透传七参，问题 [] ✓；
**HEAD 仍 `9b3f2dd5…`** ✓、**索引为空** ✓、**049/050/051 原件保留** ✓。

⑨ **未闭合与不得声称**：**动态验证全 NOT_RUN**（本轮一次都没跑过）⇒ 本轮唯一改动**从未对新字节运行过**
⇒ **NOT_RUN，不是 PASS** ✓；**051 仍是红**（B1 200 OK、**B2 112 tests / 1 failure**、B3 NOT_RUN）⇒ **051 不是 PASS** ✓；
**B3 的 1 正控 31 拒绝仍未取得** ⇒ **不自签五项闭环** ✓；**不签独立 L2 / 阶段 / 业务 PASS** ✓，**不推进 L2/L3/R6** ✓；
**occupancy unknown 无 errno 仍部分闭合** ✓；**没有 429** ✓。

⑩ **剩下的事**：本轮到此**停止写入** ✓；请 MAIN 静态核齐后另建 **052 身份绑定 grant**
（**不得复用 `proc0-l1-*-051` 的 capture 名**，须按当前摘要重钉 release）✓ ⇒ 之后才可运行 B1→B2→B3。

---

# §76 · post052 三项批次修复交还（P052-01 / P052-02 / P052-03）

实施者：ClaudeCode（唯一 writer）。Task `task_51d6598b1de9` / Dispatch `ctx_7a4df5ae0246`。
前一轮 `ctx_b0ce8b9132db` 因 429 stop（`stopped / process_stopped / exited / terminalState=released`，
见 `B/docs/process/proc-0/l2-review-post052/quota-stop-20261129/CHECKPOINT.json`）；
恢复授权见 `B/.../resume-20261129/RESUME.md`、`AUTHORIZATION.json`。
**逐 finding 的实现、跨端事实绑定表、首拒层迁移表与静态核查见 `OWN_L2_REPAIR_REPORT.md` §76。**

**本文件的性质**：交还材料，**不是**验收结论：**不签 L1/L2/L3/L4**，不证明业务语义，
不证明产品完成，**不自签独立外审**。

## 76.A 边界

- 起点 HEAD `81ccdd12a86629c9fdb39fdf25c6f92d87e962ad`，branch `agent-driven/main-a-integration`，
  **索引为空**；**未 reset / stash / clean / checkout / 提交 / push** ✓。
- 恢复时四个 src/test 文件**带着上一轮 429 前的半成品**（+990 / −40），两份 OWN 未改；
  CHECKPOINT 的六个 SHA-256 与磁盘**逐个复核一致**（无漂移）⇒ 本轮**保留并增量继续**，
  **未写回 HEAD** ✓（这覆盖了原开工包“W clean”的前提，以实际磁盘为准）。
- WRITE_ONLY 仍限**恰六路径**；helper / 合同 / 配置 / pins / 原 observer / 原 recorder /
  `B/` 其它源码 / 全部历史 capture **只读未动** ✓。
- **本轮一次都没跑过**：tests / self-test / 受审 CLI / helper / observer / recorder / 真实 FS /
  kernel / Host / browser / media / R6 / 产品命令 **全未跑**；**未生成 pycache / capture**；
  **未做任何 Git 写操作** ✓ ⇒ **NOT_RUN，不是 PASS** ✓。

## 76.B 六路径摘要（本轮结束时实算）

| 路径 | SHA-256 |
|---|---|
| `tools/run-delivery.py` | `db341a93528e1698c0046719c4c8341a14291f5c1647b8d5e98c0328e2856f08` |
| `tools/check-delivery-spec.py` | `f71cfc264032e485c8d9674ce52c9165af39c7eda95cb1e583c5726dfe30e2a4` |
| `tests/process/test_delivery_admission.py` | `ef6fc9fe4ac2e7ca26fc9d983f1772b74fdabeb6da2c3362cb6ad7909dc7d6da` |
| `tests/process/test_delivery_handoff.py` | `6be510d9805b0282e1d35d80b4a0e92558a846e878c44a71006656d27c167709` |
| `docs/process/proc-0/OWN_L2_REPAIR_REPORT.md` | **自引用**（文件正在被本节改写）⇒ 以 MAIN 在交付字节上实算为准 |
| `docs/process/proc-0/OWN_L2_REPAIR_HANDOVER.md` | **自引用**（文件正在被本节改写）⇒ 以 MAIN 在交付字节上实算为准 |

diffstat（对 HEAD）：runner **+171 / −16**、checker **+147 / −14**、admission **+536 / −9**、
handoff **+842 / −41** ⇒ 四文件合计 **+1696 / −80**。

> 本表随每一票更新；**最后一票是 §76.P（post059 两处循环解包定点修正）** ⇒ 六个摘要都是本票结束时实算的值 ✓（**生产两源自 §76.14 起未变** ✓）。

## 76.C 逐 finding 摘要

① **P052-01（BLOCKER）· 真实退出事实**：新增 `expected_inner/expected_outer` 等值比较 +
`outer == inner & 255` 的编码关系（两端 `terminal_publication_problems` **逐字节相同**）、
新增 `terminal_receipt_exit_problems`（terminal↔receipt）、`validate_slot_anchor` 对
**PENDING 与 COMMITTED 两种槽**都把 terminal 与**持久 slot 原值**交叉核；
消费点 = 发布首读 / 实际 append / 只读 status / 写入口 / checker 槽锚层 ✓。
反例 6 条（outer 与 inner_exit 各一条 × 三个边界）+ 2 条正控（含**合法非零预期失败仍发布**）✓。
**未闭合残留**：~~slot 自身被篡改成 `inner_exit=null` 时该比较被跳过~~ ⇒ **已由本补全票（§76.G）闭合** ✓。

② **P052-02（MAJOR）· 全局已提交历史层一致拒绝**：runner 新增 `journal_record_problems`
（按 action 的 required / 严格 int / nullable / 嵌套锚 / 平铺字段 / 真实更早终态），
`run-no-child` 的 run 标识改用 **`is_safe_basename`**（checker 同步），
新增 `committed_publication_problems`（同 run 同 terminal **恰一条**已提交 `run-admitted`，
严格晚于 terminal，字段/锚严格相等）⇒ **checker 在 authority 层拒的坏 history，runner 现在同层同拒** ✓。
反例 7 条（runner 4 / checker 3），含**真正 actual commit 前缀晚变**一条
（`test_an_admission_that_changes_before_the_actual_append_is_refused`）✓。

③ **P052-03（MINOR）· previous_head 严格整数**：两端都改为**先验字典 + 严格 int 序号再比较**；
反例用非首条（sequence=2）前驱的同值浮点 `1.0` 与布尔 `True`，并**原字节还原**做正控 ✓。

④ **post052 披露的唯一宽 OR 已在本批收紧**：
`test_a_published_slot_anchored_to_another_action_is_refused_before_any_evidence`
现在断言**精确首拒** `REJECTED_JOURNAL_BROKEN: the admission event does not bind a committed run terminal`，
**零业务读取与还原正控保留** ✓。

## 76.D 静态核查（实算）

四文件 AST 解析 + `compile()` 通过 ✓；两脚本**互不 import** ✓；
`mock.patch.object` 目标 admission **118** / handoff **23**，缺失 **[]** ✓；
`commit_event` 包装 **32** 处（admission 30 + handoff 2）**全部透传七参**，问题 **[]** ✓；
两端 `terminal_publication_problems` 逐字节相同 ✓、`committed_publication_problems` 仅 docstring 不同 ✓；
**测试名逐名比对**：admission **200 → 218**（新增 18，**removed = []**）、
handoff **112 → 118**（新增 6，**removed = []**）⇒ **未删名 / 未改名** ✓；
类内重名用例 **[]** ✓；`symtable` **无新增未定义名** ✓；
HEAD 仍 `81ccdd12a86629c9fdb39fdf25c6f92d87e962ad` ✓、**索引为空** ✓、**未 Git 写** ✓、
**049/050/051/052 的历史 capture 与旧 Gate 记录全部保留** ✓。

## 76.E 未闭合与不得声称

- **动态验证全 NOT_RUN** ⇒ **本批新字节 = NOT_RUN，不是 PASS** ✓。
- **052 的旧字节（冻结的 HEAD `81ccdd1`）的 L1 实录是绿的，不是红**（原件复核：
  `proc0-l1-admission-052.txt` 尾行 `Ran 200 tests … OK`、`proc0-l1-handoff-052.txt` 尾行
  `Ran 112 tests … OK`、`proc0-l1-checkself-052.txt` 自检 JSON `SYNTHETIC_METADATA_ONLY` +
  `business_acceptance=false` + **32 标签 = 1 正控 `complete_packet_admitted` + 31 拒绝**）
  ⇒ **052 旧字节 = L1 三门全绿** ✓（此前 §76 误抄 051 的结果，**此处更正** ✓）。
- **但 L1 绿不等于本批闭合**：**独立 L2 对 81ccdd1 的裁决仍是 REQUEST_CHANGES** ⇒
  本轮**不改变该裁决** ✓ ⇒ **不自签五项闭环** ✓。
- **三件事分开说**：**052 旧字节 L1 通过** ✓ ／ **本批新字节 NOT_RUN** ✓ ／
  **独立 L2 仍 REQUEST_CHANGES** ✓。
- **L3 / L4 / R6 / helper / 真实 FS / 内核 / 业务验收全 NOT_RUN** ✓；
  **occupancy unknown 无 errno** 仍**部分闭合** ✓；**本轮没有 429** ✓。
- **被挪动的首拒层逐条列在报告 §76.5**（含 4 条“删键 ⇒ 严格历史先拒”的改写，
  以及 3 条“置 null ⇒ 承诺门仍首拒、覆盖不退化”的**夹具前提修正**，已如实标注）✓。

## 76.F 剩下的事

本轮到此**停止写入** ✓；请 MAIN 静态核齐当前六路径摘要后，另建 **053 身份绑定 grant**
（**不得复用 `proc0-l1-*-052` 的 capture 名**，须按当前摘要重钉 release）✓
⇒ 之后才可运行 B1 → B2 → B3，并按报告 §76.5 的首拒层迁移表**逐条**复核新预期 ✓。

---

# §76.G · 静态交还补全（Task `task_2c4daab83111` / Dispatch `ctx_fb85403c3008`）

**本票不是新增合同**；原六路径 WRITE_ONLY 范围继续有效 ✓；**未跑任何测试/自检/CLI/helper/
observer/recorder/真实FS/产品/R6**，**未生成 pycache / capture**，**未做任何 Git 写操作** ✓。
逐条实现、事实与反例见 `OWN_L2_REPAIR_REPORT.md` **§76.10** ✓。

## 76.G.1 项 ① · 退出事实的缺省哨兵 ⇒ 显式 sentinel + 发布槽先验退出字段（**已闭合**）

- **缺陷**：上一票用 `None` 同时表示“没有期望值”和“期望值就是 null” ⇒ **槽自身缺/null 掉退出字段时
  比较被整个跳过**（fail-open），与 P052-01 的“当前 PENDING/COMMITTED 槽与持久 slot 严格交叉核”冲突 ✓。
- **实现**：两端新增 `NO_EXPECTED_FACT = object()`（**“未提供”与“显式 null”分开**）；
  `terminal_publication_problems` 的期望值**先验后比较** —— 期望不是严格整数 ⇒
  `the slot carries no strict inner_exit` / `the slot carries no strict recorder_wait_returncode`
  ⇒ **比较之前就拒**；哨兵才表示“不比较” ✓。
  **只写在两个脚本既有的发布槽资格/关系门里**（runner 的实际 append / 发布首读 /
  `validate_slot_anchor`，checker 的 `check_slot_anchor`）⇒ **不引入 state 签名或通用安全设施** ✓；
  两端函数体**逐字节相同** ✓。
- **不影响合法形态**：NONE / NO_CHILD / 未发布的 unknown-null 形态不进比较分支 ✓；
  **合法 expected nonzero（inner=1）仍发布、仍被采证** ✓ ✓。
- **反例 4 条 + 正控 2 条**（新增）：
  `test_a_published_slot_without_the_exit_of_its_run_is_refused`（runner，COMMITTED 槽，
  缺失/null/bool/同值 float × 两个字段）、
  `test_an_open_publication_without_the_exit_of_its_run_is_refused`（runner，PENDING 槽）、
  `test_a_published_slot_without_the_exit_of_its_run_is_refused_before_any_evidence`
  （checker，**零业务读取** + 原字节还原）、
  `test_a_terminal_with_an_exit_that_was_never_evaluated_is_still_provable`
  （runner，**已保存的未知退出仍是一条可证的历史** ⇒ null 例外的确切形状没被本票动到）✓。
  每条都断言**精确诊断**、**无新 event / 无 lease / 无 child**（checker 侧：零业务读取）✓、
  **原字节还原后的正控** ✓。

## 76.G.2 项 ② · 052 的事实更正（**已更正，只改 §76，历史封存段未动**）

- **上一票把 051 的结果误写成 052**：**B2 112 tests / 1 failure、B3 NOT_RUN** 那是 **051**；
  **052 的冻结旧字节（HEAD `81ccdd1`）的 L1 是绿的**：B1 `Ran 200 tests … OK`、
  B2 `Ran 112 tests … OK`、B3 自检跑到结尾（`SYNTHETIC_METADATA_ONLY`、`business_acceptance=false`、
  **32 标签 = 1 正控 `complete_packet_admitted` + 31 拒绝**）✓ —— **原件只读复核，未运行** ✓。
- **三件事分开说**：**052 旧字节 L1 通过** ✓ ／ **本批新字节 NOT_RUN** ✓ ／
  **独立 L2 对 `81ccdd1` 仍 REQUEST_CHANGES** ✓。
- **§75 及更早的历史封存段一字未动**（051 的“B2 112/1F、B3 NOT_RUN”是**对的**，它说的是 051 自己那轮）✓。

## 76.G.3 项 ③ · “未评估 exit + 非 CLEAN 资源”的终态（**本票不放宽，条款张力交 MAIN**）

- **producer 侧（静态读出）**：`inner_exit is None` ⇔ capture 六件缺件 / `.exit` 不是整数 /
  `evaluate_capture` 抛错；`resource_status != CLEAN` ⇔ epoch 未核 / group 有存活成员（DIRTY）/
  扫描未决或失败（UNKNOWN）/ **owner 的 wait 失败** / epoch 持久化失败 ⇒ **两者同时成立可真实产生** ✓。
  该 run 的状态是 `slot/state 双 UNKNOWN + publication NONE + BLOCKED +
  UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY` ✓。
- **新历史门不会让它无法观察/无法收敛**（逐条静态读出 + 新用例钉住）：
  ① 终态事务本身成功（新门读的是**追加前的前缀**）✓；② **每个入口都在读历史之前拒**，
  理由仍是**资源理由**（run/begin-write/rebind 的 `slot_is_unknown`、request-cancel 的显式
  `phase=="UNKNOWN"`、end-write 需要 lease 而 UNKNOWN 槽带 lease 本身非法）⇒ **新门不改任何拒绝理由** ✓；
  ③ status 仍披露原始事实（`state_admission`/`state_blocked_reason`/`state`）✓，
  只是**有效**准入从 BLOCKED 变 UNKNOWN（D2 允许）✓。
  新用例 `test_an_unsettled_run_with_an_unknown_exit_keeps_the_responsibility` 把每一条都钉住 ✓。
- **条款张力（如实标出，不私扩）**：checker 的 null 例外的**确切形状**含
  `resource_status == "CLEAN"`，而既有用例
  `test_a_terminal_with_a_broken_metadata_claim_is_refused_before_any_evidence`
  **明确把 `resource_status="DIRTY"` 列为必须被拒** ⇒ **放宽它会推翻一条 MAIN 冻结的既有用例期望**；
  批准补充合同没有写“未评估的 exit 只在 CLEAN 时合法”，但 D4 把“原资源UNKNOWN”写成合法状态
  ⇒ **合同文本与冻结实现之间存在张力** ⇒ **本票不放宽**（P052-02 要求两端一致，单独放宽会制造新的不一致）✓。
  **若 MAIN 要放宽，最小选项与代价已在报告 §76.10.3.3 写明**（去掉 CLEAN 条件 + 一个正控；
  代价是推翻上述既有用例的一个变体）⇒ **需要 MAIN 裁决** ✓。

## 76.G.4 本票的静态核查（实算）

四文件 AST 解析 + `compile()` 通过 ✓；两脚本**互不 import** ✓；
两端 `terminal_publication_problems` **逐字节相同** ✓；
`mock.patch.object` 目标 admission **118** / handoff **23**，缺失 **[]** ✓；
`commit_event` 包装 **32** 处全部透传七参，问题 **[]** ✓；
**测试名逐名比对**：admission **200 → 218**（新增 18，**removed = []**）、
handoff **112 → 118**（新增 6，**removed = []**）⇒ **未删名 / 未改名** ✓；
类内重名 **[]** ✓；HEAD 仍 `81ccdd12a86629c9fdb39fdf25c6f92d87e962ad` ✓、**索引为空** ✓、
**未 Git 写** ✓、**历史 capture 与旧 Gate 记录全部保留** ✓。

## 76.G.5 剩下的事

本票到此**停止写入** ✓；请 MAIN 静态核齐当前六路径摘要（§76.B；两份 OWN 为自引用，请实算），
仍按 **053 身份绑定 grant** 运行 B1 → B2 → B3，并**逐条**复核 §76.5 的首拒层迁移表与
§76.10.1 的新诊断文案 ✓；**项 ③ 的条款张力需要 MAIN 裁决** ✓。

---

# §76.H · post053 三处测试错误定点修复（Task `task_1caa34f7101e` / Dispatch `ctx_a435c3293bd3`）

**不改生产**：runner / checker / handoff 测试 / fixture helper / 合同 / pins / observer / recorder /
B / 旧 capture **一字未改** ✓。允许写**恰三条**：admission 测试 + 两份 OWN ✓。
逐条实现、静态扫描表与基线见 `OWN_L2_REPAIR_REPORT.md` **§76.11** ✓。

## 76.H.1 修了什么

① **两处自相矛盾的 no-event 断言**（`test_a_publication_whose_admission_is_another_action_is_refused_by_the_authority`
与 `test_an_admission_that_changes_before_the_actual_append_is_refused`）：
P052-02 的变异**正是**把准入事件的 action 改成 `begin-write`，所以 `assertNotIn("begin-write", actions)`
**必然失败**，且**不能证明无新增事件** ⇒ 改成**拒绝调用前后真实完整 journal 的对比**：
**原字节 / 记录数 / 每条的 (sequence,event_id) / 每条记录内容 / state 的 head、slot、lease** 全等 ✓；
晚窗那条的基线**在变异刚完成时取**（mock 内），**不与变异前比较、也不只数 begin-write** ✓；
并断言**被改名的变异事件仍保持**、**被测入口写零**、**无 lease / 无 child**、精确拒绝原因、
一次 wait、**还原正控**（还原后 status 回到 READY）✓ ⇒ **fixture 自己的写与被测入口的写被区分开** ✓。
新增两个 helper：`the_journal_baseline(label)`、`assert_the_refused_entry_wrote_nothing(baseline)` ✓。
② **那处理由拼写**：`UNKNOWN_RESOURCE_HOLLS_RESPONSIBILITY` → **`UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY`**
（该用例 4 处 + OWN 新 §76 的 3 处）✓；与生产 `tools/run-delivery.py` 的三处 raise **逐字一致** ✓；
**没有改生产去迁就拼写** ✓；该用例的每个 CLI/status 字段文案已逐条核对 ✓。

## 76.H.2 静态扫描结论

- MAIN 清单的 **admission 18 条 + handoff 6 条**逐条 AST 扫：
  **只有本票修的两条**存在“fixture 自己造了被断言的 action” ⇒ 其余 11 条断言有效 ✓；
  **B2 的 6 条新用例没有任何 no-event 断言**（零副作用靠 read probe）⇒ **B2 无同根因** ✓。
- **15 条诊断片段**逐条核对真实 producer 的拼写：全部可产出 ✓；**首拒层未因本票改动**
  （被改名的 action 不在按 action 的必需字段表里 ⇒ 严格历史层不触发 ⇒ 仍是槽锚层先拒）✓。
- **本轮没有需要交给 MAIN 的 handoff/checker 真实问题**；唯一开放的仍是 §76.10.3.3 的**条款张力**
  （MAIN 裁决：**保持冻结的 null 例外不变**）✓。

## 76.H.3 交还

**动态验证全 NOT_RUN**（本票一次都没跑过）⇒ **不是 PASS** ✓；**不签 L2 / 阶段 / 业务 PASS** ✓。
**053 的六件失败原件全部保留未动** ✓，**旧封存历史一字未改** ✓。
本票**停止写入** ✓；请 MAIN 静态核齐三条路径的摘要后，另发 **054 预约与身份绑定 grant**，
按 053 的同一流程跑 B1 → B2 → B3（各一次、前台串行、首非零即停）✓。

---

# §76.I · post054 单个清理 fixture 错误（Task `task_132cac0956d6` / Dispatch `ctx_5020bca1cffd`）

**只改 handoff 测试与这两份 OWN** ✓；runner / checker / admission / helper / 合同 / pins /
observer / recorder / B / 历史 capture **一字未改** ✓。逐条见 `OWN_L2_REPAIR_REPORT.md` **§76.12** ✓。

## 76.I.1 修法

054 的 **B1 真实通过**（`Ran 218 tests … OK`、observer exit 0、`metadata_ok=true`）、
**B2 真实红**（`Ran 118 tests` → `FAILED (errors=1)`、`metadata_ok=false`）、
**B3 NOT_RUN**；唯一的 error 是**本实现自己新写的 handoff 用例**里
`path.write_bytes(json.dumps(state, …))` —— **str 传给了只收 bytes 的 write_bytes**，
且把还原做成了**重新编码** ⇒ 按 MAIN 的裁决改成：
**进入外层 try 与任何变异之前** `original_state_bytes = path.read_bytes()`、
`json.loads` 基于这份原字节、**外层 finally 用 `path.write_bytes(original_state_bytes)` 逐字节还原
（不再重新 json 编码）**；内层各 subTest 的原字节还原与还原后的 checker 正控**全部保留** ✓；
**外层 finally 没有被删**，**不是只换成 write_text** ✓；严格拒绝、零业务读取、合法 nonzero 前置原样 ✓ ✓。

## 76.I.2 类型核（全量静态扫）

两套件共 **admission 97 + handoff 210** 处 `write_bytes`/`write_text` 逐个推实参**来源与类型**：
bytes 来源 = `Path.read_bytes()` / `json.dumps(...).encode("utf-8")` / `run_delivery._encode_json(...)`
（生产 = `json.dumps(...).encode("utf-8")`，`tools/run-delivery.py:1598`）/ bytes 字面量 ⇒ `write_bytes` ✓；
str 来源 = `json.dumps(...)` / `Path.read_text()` / helper 文本形参 / `legal_authority_files()` 的返回 /
`foreign["written"]` / `self.log_text` / `self.exit_text` / 摘要函数 ⇒ `write_text` ✓。
**修前确认的类型错：handoff 1 处、admission 0 处；修后两套件 0 处** ✓；
**同一个值用一种 API 读、另一种 API 写的混用：两套件各 0 处** ✓
（“读 bytes → 写 text 变异 → 用 bytes 还原”是这些用例刻意的两段写法，写的不是同一个值）✓。
**如实记下盲区**：上一票的静态扫没核写入 API 的实参类型，054 的 B2 就是被这一条漏掉的 ✓。

## 76.I.3 交还

**动态验证全 NOT_RUN**（本票一次都没跑过）⇒ **不是 PASS** ✓；**不签 L2 / 阶段 / 业务 PASS** ✓。
**053 与 054 的全部原件保留未动** ✓，**旧封存历史一字未改** ✓，**未 Git** ✓。
本票**停止写入** ✓；请 MAIN 静态核齐三条路径的摘要后，另发 **055 预约与身份绑定 grant**，
按 053/054 的同一流程跑 B1 → B2 → B3（各一次、前台串行、首非零即停）✓。

---

# §76.J · post055 整批修复交还（Task `task_fd2ece0e37b9` / Dispatch `ctx_a73be78fe91d`）

基线 HEAD `79acaaa30373fe7fbc917d3f2e4d46d72ed8a710` ✓（工作树 clean、索引为空 ✓）。
**只改六路径** ✓；helper / 合同 / 配置 / pins / 原 recorder / observer / B / 旧 capture **只读** ✓。
逐条实现、完整身份关系表、首拒层迁移清单见 `OWN_L2_REPAIR_REPORT.md` **§76.13** ✓。

## 76.J.1 三项做了什么

① **P055-01（BLOCKER）· 终态完整身份绑定**：新增两端**逐字节相同**的 `run_identity_problems`
与 `RUN_IDENTITY_FIELDS`（7 字段：release_sha256 / owner_task / generation / **phase** /
run_id / command_id / capture_basename）与 `SLOT_IDENTITY_FIELDS`（6 字段，**不含 phase**，
因为槽的 phase 是状态生命周期相位、不是运行相位）✓。
**发布首读**（期望 = release + 分配）、**真正 append**（期望 = 本事务 admitted detail，
来自内存、**不从被测 journal 回填**）、**当前 PENDING/COMMITTED 槽**（期望 = 槽）三处都逐字段相等 ✓。
反例：runner 两条（**原锁释放后**的首读、**收据已读后真正 append 前**的晚窗）+ 槽层
**7 字段各一个合法类型单变异**；checker 侧同名用例**零业务读取** ✓。

② **P055-02（MAJOR）· COMMITTED 与历史准入的完整证明**：两端历史层把
**admitted 的完整身份**与**真正更早的 terminal** 交叉核 ✓；admitted 的收据声明必须有
**非空路径且文件名是该 run 的收据**、**严格 64 位十六进制摘要** ⇒ **键存在而 null 不再当证明** ✓。
**authority 层只核已知关系与声明形状，不读实际收据或业务产物**；真实字节仍由既有 per-run 层独立核 ✓。
反例：runner 三条（generation 合法错值 / receipt_sha256=null / receipt 为空）、
checker 三条同名（全局门拒绝且零业务读取）✓。

③ **P055-03（MAJOR）· 合法 UNKNOWN 终态**：按 `MAIN_UNKNOWN_HISTORY_SUPERSESSION.json`
（**取代** post052 旧裁决），两端新增**逐字节相同**的 `unqualified_terminal_problems`：
只有**诚实报告**的未合格终态（metadata 为 false、资源在 {CLEAN,DIRTY,UNKNOWN}、
wait 是已知整数或 wait 自身失败且资源为 UNKNOWN）才是合法历史 ⇒
**谎报组合仍然全局拒绝** ✓；发布资格（严格整数退出 + CLEAN + metadata 合格 + epoch + 路径）**未放宽** ✓。
正控：`test_a_published_run_stays_verifiable_after_an_unsettled_successor` ——
**A 正常发布、同 authority 的 B 进入诚实 UNKNOWN ⇒ A-only packet 仍被采证**，
B 无 receipt/admitted、不许 rebind/lease/child/cancel ✓。

## 76.J.2 两处旧期望的改写（逐条给了依据）

| 用例 | 旧 | 新 | 依据 |
|---|---|---|---|
| admission `test_an_unsettled_run_with_an_unknown_exit_keeps_the_responsibility` | 历史坏（inner_exit 不是整数）、status=UNKNOWN | 历史**可证**、status=**BLOCKED**（原资源理由）、写入口与下一次 run 仍以资源理由拒、无第二个 child、一次真实 wait | supersession 的 decision/requires ✓ |
| handoff `test_a_terminal_with_a_broken_metadata_claim_is_refused_before_any_evidence` 的 DIRTY 变体 | DIRTY 被当成非法资源 | DIRTY 是**合法资源**；变体换成**谎报**（已认证 + 未观测退出）⇒ 仍全局拒 | supersession ✓；**用例名保留** ✓ |

## 76.J.3 交还

**动态验证全 NOT_RUN**（本票一次都没有跑过）⇒ **不是 PASS** ✓；**不签 L2 / 阶段 / 业务 PASS** ✓。
**053 / 054 / 055 的全部原件保留未动** ✓，**旧封存历史一字未改** ✓，**未 Git** ✓。
`commit_event` **参数表未变** ⇒ 32 处 mock 包装仍全部成立 ✓；测试名 admission **218 → 224**、
handoff **118 → 123**，**removed = []** ✓。
本票**停止写入** ✓；请 MAIN 静态核齐六路径摘要后，另发 **056 身份绑定 grant**，
按 053/054/055 的同一流程跑 B1 → B2 → B3（各一次、前台串行、首非零即停）✓。

---

# §76.K · post055 交还静态补齐交还（Task `task_3c3df9510b1c` / Dispatch `ctx_9272d9f83b49`）

基线 HEAD `79acaaa30373fe7fbc917d3f2e4d46d72ed8a710` ✓；**仍原六路径 WRITE_ONLY** ✓；
helper / 合同 / pins / 原 recorder / observer / B / 旧 capture **只读** ✓。
逐分支核对与覆盖表见 `OWN_L2_REPAIR_REPORT.md` **§76.14** ✓。

## 76.K.1 MAIN 指出的真实缺陷与修复

**缺陷（已复核）**：上一票的 honesty 门只对 `inner_exit` 生效；两端历史循环遍历
`TERMINAL_DETAIL_INTS` 时，**`outer` 遇 null 会直接无条件返回「不是整数」**
⇒ **P055-03 的 wait 失败分支当时并未被真正 consumer 接受** ⇒ §76.13 的自评与真实循环不一致 ✓。
**修复**：两端循环改为——**`generation` 先核且永远是严格整数**；
`inner_exit` 与 `outer` 的 null **都**问 honesty 门（诚实 ⇒ 接受，不诚实 ⇒ 拒并列出谎报理由）；
bool / float / 缺键 / 错资源 / metadata 真而 exit 未知 / outer 未知而资源 CLEAN **仍拒** ✓；
**发布资格完全未放宽** ✓。

**producer 的可达形状（先核 producer）**：① 整数/整数 ② **None**/整数（capture 无法评价）
③ 整数/**None**（**owner 的 wait 自身失败** ⇒ resource 必为 UNKNOWN）④ **None/None**（双 UNKNOWN）✓。

## 76.K.2 新增与改写的用例

| 用例 | 端 | 内容 |
|---|---|---|
| `test_a_published_run_stays_verifiable_after_a_wait_that_failed` | handoff（**新**） | 真实 mock producer：**A 正常发布** → 同 authority 的 B 真实 returned child、**owner 的 wait 抛已知异常**（不是 fixture 的 TypeError）、capture 也无法评价 ⇒ B 的终态**双 UNKNOWN**、publication NONE、无 receipt/admitted；**A-only packet 仍可验**；**write entry / 下一次 run / rebind / late cancel 四入口全部以资源理由拒**；无新 lease、无新 child、无自动恢复 ✓ |
| `test_a_published_run_stays_verifiable_after_an_unsettled_successor` | handoff（**保留**） | DIRTY + 未知 inner 的正控保留，同四入口保责拒 ✓ |
| `test_a_publication_whose_admission_declares_no_real_receipt_is_refused` | runner + handoff | **表驱动 7 个 subTest**：路径缺失/null/坏类型，摘要缺失/null/坏类型/坏格式（`"z"*64`）✓ |
| `test_a_publication_whose_admission_carries_another_identity_is_refused` | runner + handoff | **表驱动 7 个 subTest**：准入身份七字段各一个合法类型错值 ✓ |
| `test_a_terminal_that_carries_another_identity_is_not_published_before_the_first_read` | runner | 发布首读的代表入口（generation）✓ |
| `test_a_published_slot_whose_terminal_carries_another_identity_is_refused` | runner + handoff | 已发布历史层：终态身份七字段逐个 ✓ |

⇒ 报告 §76.13 的自评已按**真实 consumer** 更正（并加了更正框）✓；
§76.13.4.2 里那处未加引号的 `UNKNOWN_RESOURCE_HOLLS_RESPONSIBILITY` 已改为
**`UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY`** ✓；§76.11/§76.12 中作为“被纠正的误拼”被引用的两处**保持原样** ✓；
**生产未改一行去迁就拼写** ✓。

## 76.K.3 交还

**动态验证全 NOT_RUN**（本票一次都没有跑过）⇒ **不是 PASS** ✓；**不签 L2 / 阶段 / 业务 PASS** ✓。
**053 / 054 / 055 的全部原件保留未动** ✓，**旧封存历史一字未改** ✓，**未 Git** ✓。
测试名 admission **218 → 223**、handoff **118 → 123**，**removed = []** ✓；
`commit_event` 参数表未变 ⇒ 33 处 mock 包装仍成立 ✓；
六路径 SHA 见报告 §76.7（OWN 两份自引用请实算）✓。
本票**停止写入** ✓；请 MAIN 静态核齐后另发 **056 身份绑定 grant** 跑 B1 → B2 → B3 ✓。

---

# §76.L · post056 首拒映射整批校正交还（Task `task_10cac6b8461f` / Dispatch `ctx_fa57f92d829c`）

基线 HEAD `79acaaa30373fe7fbc917d3f2e4d46d72ed8a710` ✓；**只写四路径**（两份测试 + 两份 OWN）✓；
**生产门一行未改、门序未改、未删反例、未放宽为 OR / 任意 problem** ✓；
runner / checker / helper / 合同 / pins / observer / recorder / B / 旧 capture **只读** ✓。
逐条映射表与 B3 核对见 `OWN_L2_REPAIR_REPORT.md` **§76.15** ✓。

## 76.L.1 改了哪四处期望（都是本实现自己新写的用例）

| 用例 | 真实首拒 | 改前（错） | 改后 |
|---|---|---|---|
| `test_a_published_slot_whose_terminal_carries_another_identity_is_refused` → **改名** `test_a_published_history_whose_terminal_carries_another_identity_is_refused` | **历史层**（admitted ↔ 更早 terminal 的身份）先拒，槽层被遮蔽 | `SLOT_ANCHOR_UNRESOLVED` + 槽诊断 | `JOURNAL_HISTORY_UNRESOLVED` + 「the `<field>` of the admission event does not match the run」（run_id 用同 run 门专用文案）⇒ **如实称为历史关系反例** ✓ |
| `test_a_publication_whose_admission_carries_another_identity_is_refused` | 同 run 门先于 identity 门 | run_id 也用 identity 文案 | run_id 用「the admission event binds a terminal of another run」，其余保持自己的首拒 ✓ |
| `test_a_publication_whose_admission_declares_no_real_receipt_is_refused` | **必需字段门**（缺失）→ 声明形状门（存在但错） | 缺失也用声明门文案 | 缺失：「the receipt of a admission event is missing」/「the receipt_sha256 of a admission event is missing」；null/坏类型/坏格式仍是声明门文案 ⇒ **删键与 null 是两个义务，未合并** ✓ |
| `test_a_terminal_that_carries_another_generation_is_not_published_at_the_append` | **`validate_slot_anchor`** 先于发布资格门 | `TERMINAL_NOT_QUALIFIED` | `SLOT_ANCHOR_UNRESOLVED` + 「the generation of the terminal that the published slot binds does not match the run」⇒ **首读变体保留自身首拒，未全局替换** ✓ |

## 76.L.2 槽比较的直接证明（新增两条，用 PENDING 无 admitted 的原生产前置）

| 用例 | 端 | 前置 | 首个 consumer | 结论 |
|---|---|---|---|---|
| `test_an_open_publication_whose_terminal_carries_another_identity_is_refused` | admission | 收据写失败的 run ⇒ **PENDING 且无 admitted** | `validate_slot_anchor`（历史层无 admitted 可拒） | **槽比较的直接证明** ✓；写入口仍被未决发布挡下（`RECEIPT_PENDING`）✓ |
| `test_an_open_publication_whose_terminal_carries_another_identity_is_refused_before_any_evidence` | handoff | 同链（packet 只含已发布的 A） | `check_slot_anchor` | **零业务内容读取** ✓ |

⇒ 被历史门遮蔽的槽检查**不再被称直接覆盖** ✓；handoff 的两条历史关系用例同步改名与改文案 ✓。

## 76.L.3 B3 self-test（只读 checker，未越界改）

fixture 与 consumer 逐变体读过：准入↔终态身份相等、收据声明合法、fixture 的 `slot` 为 None ⇒
**新门对 32 个标签一个都不触发**，且**没有变体把终态的 inner_exit/outer 置 null** ⇒
**B3 无需任何期望改动** ⇒ 未改只读 checker ✓。

## 76.L.4 交还

**动态验证全 NOT_RUN**（本票一次都没有跑过）⇒ **不是 PASS** ✓；**不签 L2 / 阶段 / 业务 PASS** ✓。
测试名 admission **218 → 224**、handoff **118 → 124**，**removed = []** ✓；
`commit_event` 参数表未变 ⇒ 33 处 mock 包装仍成立（问题 []）✓；mock 目标 admission **121** / handoff **25**，缺失 [] ✓；
两套件写入 API 类型扫描确认类型错 **0 处** ✓；**056 六件与 053/054/055 原件全部保留未动** ✓、**未 Git** ✓、**无 pycache** ✓；
六路径 SHA 见报告 §76.7（两份 OWN 自引用请实算）✓。
本票**停止写入** ✓；请 MAIN 静态核齐四路径后另发 **057 身份绑定 grant** 跑 B1 → B2 → B3 ✓。

---

# §76.M · 057 前静态矛盾补齐交还（Task `task_ea21e1587362` / Dispatch `ctx_1a4c43ae22c3`）

基线 HEAD `79acaaa30373fe7fbc917d3f2e4d46d72ed8a710` ✓；**原四路径 WRITE_ONLY 继续** ✓；
**生产两源未动**（`db341a93…` / `f71cfc26…`，与上一票逐字节相同）✓；合同 / pins / helper /
observer / recorder / B / 旧 capture 只读 ✓；**未 Git** ✓。逐条见 `OWN_L2_REPAIR_REPORT.md` **§76.16** ✓。

## 76.M.1 MAIN 指出的静态矛盾与闭合

**矛盾**：新增的两个 PENDING 用例循环**七字段**（含运行 phase），而槽层用的是
`SLOT_IDENTITY_FIELDS` **六字段**（不含 phase）⇒ phase 变体在 PENDING 槽上永远产不出期望诊断 ⇒
**运行前必须闭合** ✓。
**闭合（未改生产）**：① 两个 PENDING 用例改用**显式枚举筛选** `the_slot_identity_fields_of_a_run()`，
按生产的表筛出六字段，并加**集合相等断言 + 计数断言 + phase 不在其中**的断言 ⇒ 没有字段被静默丢掉 ✓；
② 运行 phase 与生命周期 phase 始终分开，未改生产迁就新测试 ✓；
③ 新增 `assert_the_identity_of_the_run_is_the_seven_fields()`，把 **七字段规则钉在**发布首读、
真正 append、COMMITTED 历史三个反例里 ⇒ 规则不可被静默收窄 ✓；
④ 新 PENDING 用例**只声称六字段的直接槽覆盖**，phase 在当前槽无独立事实的边界**如实记录** ✓。

## 76.M.2 两条新 PENDING 用例的静态核

真实前置（收据写失败的 **OSError(5)** ⇒ 真实 PENDING 槽、真实 `RECEIPT_PENDING`、真实无 admitted，
checker 侧**未用假 READY 正控替代 PENDING**）✓；身份取自**真实提交的终态**、变异窗口与
**变异之后**的基线明确 ⇒ fixture 自己的写与被测入口的写分开 ✓；首个 consumer 与精确原因
（admission：status 的槽诊断 / 写入口 `RECEIPT_PENDING`；handoff：`REJECTED_UNSTABLE_AUTHORITY` +
**零业务读取**）✓；每个变体在 **finally 里逐字节还原 journal**，还原后验证**仍是原 PENDING**
（BLOCKED / RECEIPT_PENDING、**无历史矛盾**）✓；不使用未定义键、**不新建 admitted** 补证明 ✓；
bytes/text 类型扫描**确认类型错 0 处** ✓。

## 76.M.3 改名映射与清单（两句分开，不混谈）

- **对冻结 HEAD `79acaaa`**：全部原 test 名逐个保留，**removed = []**（admission 218 → 224、
  handoff 118 → 124）✓。
- **对上一 dirty 候选**：改名发生在上一票，映射为
  `test_a_published_slot_whose_terminal_carries_another_identity_is_refused`
  → `test_a_published_history_whose_terminal_carries_another_identity_is_refused`（admission）与
  `test_a_published_slot_whose_terminal_carries_another_identity_is_refused_before_any_evidence`
  → `test_a_published_history_whose_terminal_carries_another_identity_is_refused_before_any_evidence`（handoff）；
  **两条旧名都不在冻结 HEAD 里**（已逐名核过）⇒ 冻结原名一个未动 ✓。

## 76.M.4 交还

**动态验证全 NOT_RUN**（本票一次都没有跑过）⇒ **不是 PASS** ✓；**不签 L2 / 阶段 / 业务 PASS** ✓。
四组首拒修正保持 §76.15 的版本，**未用宽 OR / 任意 problem** ✓；
mock 目标 admission **121** / handoff **25** 缺失 [] ✓；`commit_event` 参数表未变 ⇒ 33 处 mock 包装仍成立 ✓；
**056 六件与 053/054/055 原件全部保留未动** ✓、**未 Git** ✓、**无 pycache** ✓；
六路径 SHA 见报告 §76.7（两份 OWN 自引用请实算）✓。
本票**停止写入** ✓；请 MAIN 静态核齐四路径后另发 **057 身份绑定 grant** 跑 B1 → B2 → B3 ✓。

---

# §76.N · post057 旧包 fixture 与首拒映射整批修正交还（Task `task_af476876dd8b` / Dispatch `ctx_ed3f785f7cfe`）

基线 HEAD `79acaaa30373fe7fbc917d3f2e4d46d72ed8a710` ✓；**只写三路径**（handoff 测试 + 两份 OWN）✓；
**生产两源未动**（`db341a93…` / `f71cfc26…`）✓；admission 测试 / 合同 / pins / helper /
observer / recorder / B / 旧 capture **只读** ✓；**未 Git** ✓。逐条见 `OWN_L2_REPAIR_REPORT.md` **§76.17** ✓。

## 76.N.1 三个正控的旧包前置（核心）

057 证明：**只含 A 成功证据的包在这个 release 下不成立**（final release 同时承诺
`L3_SUCCESS` 与 `L3_EXPECTED_FAILURE`），缺证据门先拒 ⇒ P055-03 与 PENDING 槽根本没被证明。
**修法（复用既有两槽链，不建第二套框架）**：①**完整旧包** = 两条必需槽都已发布的既有链，
**先验可证**再冻结 `final_sha`/`packet_sha` ✓；②后继 B 是**同 authority 的合法新 run**：
rebind 写**更晚 generation 的新 release 文件**，带**新的唯一 allocation / capture / run_id / ticket**，
**旧包引用的 release 是另一个文件、从未被改** ✓；③B 真实 `command_run` 且**永不发布**
（DIRTY / **wait 抛明确 OSError(5)** ⇒ 双 UNKNOWN / 收据写失败 ⇒ PENDING 无 admitted）✓；
④**旧包原字节在 B 前后不变**（逐个复核 SHA）且 B 后**旧包仍可验** ✓。
⇒ 没有删必需槽/required case、没有改 checker、没有把 B 伪造成已发布、没有在 B 之后重建删了要求的包冒充旧包 ✓。
四入口保责拒、无新 lease/child、PENDING 无 admitted、finally 原字节还原与还原正控全部保留 ✓。

## 76.N.2 冻结矩阵两例（**不改 test 名与变异规格**）

逐字段真实首拒已写成显式表并对每个字段补上零下游读取：
`run_id` ⇒ **同 run 门**「the admission event binds a terminal of another run」；
六个身份字段 ⇒ **identity 门**「the `<字段>` of the admission event does not match the run」；
`terminal_event_id`/`terminal_sequence` ⇒ **锚门**（不变）；`receipt_sha256` ⇒ **收据声明形状门**
「the receipt digest of an admission event is not a digest」⇒ **不是整体替换成任意历史错误** ✓。

## 76.N.3 收据声明那一例

首拒改为收据声明形状门「the receipt of an admission event names the receipt of another run」，
补上零业务读取；docstring 如实写明**后置的“声明路径 vs 实际收据”层被前门遮蔽**，不再声称直接证明那个 consumer ✓。

## 76.N.4 B3 self-test（只读 checker，未越界改）

**32 个标签逐变体核过**：没有变体改准入的身份字段、收据声明或把终态的 inner_exit/outer 置 null；
触碰 journal 的四个变体分别落在**同 run 门**、**state 关系门**、**journal 读**与**一致重新绑定**
⇒ ⇒ **新历史门一个都不触发** ⇒ ⇒ **B3 无需任何期望改动** ⇒ 未改只读 checker ✓。

## 76.N.5 交还

**动态验证全 NOT_RUN**（本票一次都没有跑过）⇒ **不是 PASS** ✓；**不签 L2 / 阶段 / 业务 PASS** ✓。
测试名 admission **218 → 224**、handoff **118 → 124**，**对 HEAD removed = []** ✓；
`commit_event` 参数表未变 ⇒ 33 处 mock 包装仍成立（问题 []）✓；mock 目标 admission **121** / handoff **25** 缺失 [] ✓；
两套件写入 API 类型扫描确认类型错 **0 处** ✓；**056 与 057 的全部失败原件保留未动** ✓、**未 Git** ✓、**无 pycache** ✓；
三路径 SHA 见报告 §76.7（两份 OWN 自引用请实算）✓。
本票**停止写入** ✓；请 MAIN 静态核齐三路径后另发 **058 身份绑定 grant** 跑 B1 → B2 → B3 ✓。

---

# §76.O · post058 定点修复交还（Task `task_af7e7b49b38d` / Dispatch `ctx_72457c48a3c8`）

基线 HEAD `79acaaa30373fe7fbc917d3f2e4d46d72ed8a710` ✓；**只写三路径**（handoff 测试 + 两份 OWN）✓；
**生产两源未动**（`db341a93…` / `f71cfc26…`）✓；admission 测试 / 合同 / pins / helper /
observer / recorder / B / 旧 capture **只读** ✓；**未 Git** ✓。逐条见 `OWN_L2_REPAIR_REPORT.md` **§76.18** ✓。

## 76.O.1 修了什么

058 的唯一失败是 PENDING 槽用例的 **generation 变体**：错值取自**固定常量表**（2），
而后继跑在 rebind 出来的那一代 release 上、其槽与终态的 generation **本来就是 2** ⇒ ⇒
**变异没有构造出矛盾** ⇒ checker 正确地什么都没拒 ⇒ **生产是对的、用例是错的** ✓。

**修法（按 MAIN 的裁决）**：错值改为**从已提交记录的真实值推出** ——
`the_committed_record_of_the_run` 在变异前从 journal 取**恰一个**目标记录；
`the_wrong_identity_value` 对 generation 用**真实严格 int + 1**（必要时再加一）、
其余字段保持**原合法 type 错值**且必不等于真实值与对照值；
`change_one_identity_field` **先**断言 `新值 != 真实值` 与 `类型仍合法`，**写后**核
**只变了计划字段**、其余 detail 字段原值不变、**event_id/sequence 不变**；
`run_id` 变体只要求记录身份不变 ✓ ⇒ ⇒ **generation 反例真正变异了**（真实 2 ⇒ 错值 3）✓。

## 76.O.2 静态扫（「真实原值 vs 新值」前置）

| 路径 | 结论 |
|---|---|
| handoff 的三个身份用例 + 收据声明表（本票可写） | **全部改掉**：逐变体先断言原值!=新值与类型合法，再写，再核只变计划字段 ✓ |
| **admission 的四处身份单变异（只读，未改）** | 该 fixture 的 release 是 **generation 1**、表的错值是 **2** ⇒ **今天没有实际的同值冲突**；但这些用例**仍只断言「写后等于新值」** ⇒ **盲区仍在** ⇒ **最小修复**是把同一对 helper 接到那四处 ⇒ **按范围本票未改 admission**，交 MAIN 决定 ✓ |

## 76.O.3 交还

**动态验证全 NOT_RUN**（本票一次都没有跑过）⇒ **不是 PASS** ✓；**不签 L2 / 阶段 / 业务 PASS** ✓。
测试名 admission **218 → 224**、handoff **118 → 124**，**对 HEAD removed = []** ✓；
`commit_event` 参数表未变 ⇒ 33 处 mock 包装仍成立（问题 []）✓；mock 目标 admission **121** / handoff **25** 缺失 [] ✓；
两套件写入 API 类型扫描确认类型错 **0 处** ✓；**056–058 原件保留未动** ✓、**未 Git** ✓、**无 pycache** ✓；
三路径 SHA 见报告 §76.7（两份 OWN 自引用请实算）✓。
本票**停止写入** ✓；请 MAIN 静态核齐三路径后另发 **059 身份绑定 grant** 跑 B1 → B2 → B3 ✓。

---

# §76.P · post059 两处循环解包定点修正交还（Task `task_284238055604` / Dispatch `ctx_fa054d641558`）

基线 HEAD `79acaaa30373fe7fbc917d3f2e4d46d72ed8a710` ✓；**只写三路径**（handoff 测试的两处循环 + 两份 OWN）✓；
**生产两源未动**（`db341a93…` / `f71cfc26…`）✓；admission 测试 / 合同 / pins / helper /
observer / recorder / B / 旧 capture **只读** ✓；**未 Git** ✓。逐条见 `OWN_L2_REPAIR_REPORT.md` **§76.19** ✓。

## 76.P.1 改了什么（**恰两行**）

059 的 14 处 error 同源：`the_identity_fields_of_a_run()` 返回 **(字段, 值) 对**，而上一票把两处循环
写成 `for field in …` ⇒ ⇒ `field` 成了元组 ⇒ ⇒ `the_wrong_identity_value` 查表时 `KeyError`
⇒ ⇒ **七字段 × 两用例 = 14** ⇒ ⇒ **生产没有问题，是用例的循环解包写错了** ✓。

本票把 handoff 的两处 `for field in self.the_identity_fields_of_a_run():` 改成
**`for field, _value in self.the_identity_fields_of_a_run():`**（用例
`test_a_published_history_whose_terminal_carries_another_identity_is_refused_before_any_evidence`
与 `test_a_publication_whose_admission_carries_another_identity_is_refused_before_any_evidence`）✓。

⇒ **`the_slot_identity_fields_of_a_run()` 返回字段名字符串列表，它的 `for field in …` 保持不动**
（未全局替换）✓；**`change_one_identity_field` 与 `the_wrong_identity_value` 仍接收字段名、仍从原记录
动态生成错值，没有恢复固定错误值** ✓；七个字段全部保留、原值 != 错值、只变计划字段、精确拒绝、
零业务读取、finally 原字节还原与还原正控全部未动 ✓；未删任何用例 ✓。

**机器证明**：把当前文件里那两行循环头还原为 058 的写法后，整文件 SHA-256 恰为 058 当时的
`df4e1489d81fcfe5b661069d709bb5981f5d370b7af1ae44532b67295e6848b5` ⇒ ⇒ **本票对源码的改动只有那两行** ✓。

## 76.P.2 静态核（helper 形状 → 迭代绑定 → consumer 参数）

handoff：5820 `dict(...)[field]` ✓ / **5938、5982 `for field,_value`（本票修正）** ✓ / 6025 四元组 ✓ /
6083、6103 推导式 ✓ / **6443 `for field`（字段名列表，保持不动）** ✓；
consumer `the_wrong_identity_value` 与 `change_one_identity_field` 的实参全是**字段名** ✓。
admission（只读）：9260/9283/9570 对解包 ✓、9405/9426/9474 推导式与查表 ✓、9475 字段名列表 ✓、9728 四元组 ✓
（其中 9283/9570 仍用固定表 ⇒ §76.18.2 已列的残留，本票未改）✓。

## 76.P.3 交还

**动态验证全 NOT_RUN**（本票一次都没有跑过）⇒ **不是 PASS** ✓；**不签 L2 / 阶段 / 业务 PASS** ✓。
测试名 admission **218 → 224**、handoff **118 → 124**，**对 HEAD removed = []** ✓；
`commit_event` 参数表未变 ⇒ 33 处 mock 包装仍成立（问题 []）✓；mock 目标 admission **121** / handoff **25** 缺失 [] ✓；
两套件写入 API 类型扫描（admission 103 / handoff 221 处）确认类型错 **0 处** ✓；
四文件 AST 加 compile 通过、三个 helper 仍两端逐字节相同 ✓；
**056–059 原件全部保留未动** ✓、**未 Git** ✓、**无 pycache** ✓。
三路径 SHA 见报告 §76.7（两份 OWN 自引用请实算）✓。
本票**停止写入** ✓；请 MAIN 静态核齐三路径后另发 **060 实际身份 grant** 跑 B1 → B2 → B3 ✓。

# §76.Q · post060 整批修复交还（Task `task_2370b3787f2f` / Dispatch `ctx_eca2580d13c3`）

基线 HEAD `f6392197c5b680808d36c6e96a8a7cd1e06c45c8` ✓，分支 `agent-driven/main-a-integration` ✓；
**只写六路径**（两个生产源 + 两个测试 + 两份 OWN）✓；helper / 合同 / 配置 / 依赖 / pins /
原 recorder / observer / B / 旧 capture **只读** ✓；**未 Git、未 reset/stash/clean/checkout** ✓。
逐条见 `OWN_L2_REPAIR_REPORT.md` **§76.20** ✓。

## 76.Q.1 六路径实 SHA256

| 路径 | SHA256 |
|---|---|
| `tools/run-delivery.py` | `956c548a79a6b25c16bad861143de16ff3eebdd48b3fe190d8e77d17b9e8aba1` |
| `tools/check-delivery-spec.py` | `1edd074b39fb8e9c420a9d5fb4dc88bf266d20f90ca5179568b482c9dcd19283` |
| `tests/process/test_delivery_admission.py` | `713dad96854be5a693d963cb478333b5c76154d136acd4d1f8fdeaf9d2dfd8a7` |
| `tests/process/test_delivery_handoff.py` | `0b9249b7246e20a6cfb45281ec6cd727fb445e14760c5b4d9a777b3a7897b654` |
| `docs/process/proc-0/OWN_L2_REPAIR_REPORT.md` | `61bc10e249fb80449d0ed8092f1d9348c898f573ec1fc49d4bca1e328f10a143` |
| `docs/process/proc-0/OWN_L2_REPAIR_HANDOVER.md` | 本节自引用，见交还消息内实算值 |
| （只读）`tests/process/fixtures/admission_helper.py` | `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326`（**未变**） |

## 76.Q.2 逐 P060：实现 → 真实 consumer → 正反例/首拒

| P | 实现（两端逐字节相同的私有验证器） | 真实 consumer | 正例 | 反例与首拒 |
|---|---|---|---|---|
| **P060-01** | `run_identity_shape_problems`（digest/owner/run/command/capture 语法/generation 严格整数/phase ∈ `RUN_IDENTITY_PHASES`） | runner `journal_record_problems`（run-terminal + run-admitted 分支）→ `committed_journal_records` → **status 快照**与**每个写入口的 commit**；checker `committed_history` 历史循环 → **checker 全局门** | 真实 CLEAN/PENDING 链、真实发布链、真实 COMMITTED 双记录链 | 见报告 §76.20.2 三张用例表；首拒 `the phase of a terminal event is not a phase that the runner produces`（缺键为 `…is missing`）；**两条记录同相位**由终态形状门命中；**零新事件/租约/子进程**；checker **零业务读取**；同锚合法晚取消与 rebind 旧历史正控保留 |
| **P060-02** | `receipt_declaration_problems`（非空/类型/basename/**平台可解释（无 NUL）**）＋ 两端 `same_path`/`canonical_within`/`anchored_under` 捕 `ValueError` | 两端历史门的 **admission 声明层**（**不读该路径**）；`same_path` 只是兜底 | 真实发布链、真实旧包、真实后继 generation、真实 canonical 路径 | NUL 目录成分 ⇒ `the receipt of an admission event names a path that the platform cannot interpret`；**矩阵已扩**：missing / **真实 null** / 空串 / 类型 / NUL / 别的 run basename / digest 各条；**哨兵 `_REMOVED`** 分开删键与写 null |
| **P060-03** | `run_terminal_shape_problems`（资源枚举/认证布尔/已认证⇒CLEAN+两退出已观察）＋ `slot_observation_problems` + `same_fact`（NONE 槽 ↔ 已提交终态的资源·认证·退出·等待·六字段身份） | 两端历史门（**不论退出是不是整数都查**）＋ 两端**槽锚门**（PENDING/COMMITTED 之外的 NONE 槽、锚点为 run-terminal 时） | 合法未合格 **CLEAN/NONE** 与 **UNKNOWN/NONE** 仍可解析；**NO_CHILD 形状独立** | DIRTY→CLEAN、已知退出→合法但错的整数 ⇒ `the <field> of the slot that the terminal binds contradicts the terminal that it binds`；非法资源枚举/类型 ⇒ `the resource of a terminal event is not a resource that the producer reports`；checker `REJECTED_UNSTABLE_AUTHORITY: …`；**零下游读取**；旧 A 包字节与 SHA 未变、B 无 receipt/admitted、四入口与晚取消仍被挡住 |

## 76.Q.3 合法 shape 完整矩阵

见报告 §76.20.5（逐记录逐字段）✓。

## 76.Q.4 受影响的首拒矩阵（条款与真实分支）

handoff `earlier_refusal["phase"]`、`expected["phase"]` 与两处 `the_history_identity_message("phase")`
改为**形状门措辞**（条款：运行 phase **没有第二个合法值**，`RUN_PHASE = "TOOL_RUNTIME"` ⇒ 它不是关系）；
`rewrite_journal` 的 `release_sha256` 错值改为**从真实已提交 digest 派生的合法但不同的 digest**，
使该矩阵继续测关系而非被语法门拦下 ✓。**未删任何用例名** ✓。

## 76.Q.5 测试名增删

| 文件 | 改前 → 改后 | 新增 | 删除 |
|---|---|---|---|
| admission | 224 → **227** | `test_a_pending_publication_whose_terminal_carries_an_illegal_phase_is_refused`、`test_a_publication_whose_receipt_declaration_cannot_be_interpreted_is_refused_by_every_entry`、`test_a_none_slot_that_contradicts_its_committed_terminal_is_refused`、`the_committed_terminal_of_this_run`、`break_the_committed_terminal` | **[]** |
| handoff | 124 → **127** | `test_a_committed_chain_whose_two_records_carry_the_same_illegal_phase_is_refused`、`test_an_open_publication_whose_terminal_carries_an_illegal_phase_is_refused_before_any_evidence`、`test_an_unsettled_successor_whose_terminal_contradicts_its_slot_is_refused`、`the_phase_of_a_committed_run`、`break_the_phase_of_the_records_of_a_run` | **[]** |

## 76.Q.6 静态核查

四文件 AST + `compile()` 通过 ✓；五个新 helper 两端**逐字节相同** ✓；
新 helper 调用次数两端一致（2/1/1/1/1）✓；既有 helper 调用次数两端增减相同 ✓；
未定义全局名 **[]** ✓；类内重名 **[]** ✓；对 HEAD **removed = []** ✓；
`commit_event` 参数表未变 ⇒ 既有 mock 包装仍成立 ✓；helper 字节未变 ✓；**无 pycache** ✓。

## 76.Q.7 未解决限制与 NOT_RUN

- **动态验证全 NOT_RUN**：本票**没有**跑过任何测试、self-test（B3）、CLI、helper、observer、
  recorder、真实 FS、内核、R6 或产品 ⇒ **不是 PASS** ✓。
- **不签 L2 / 阶段 / 业务 PASS** ✓；**060 旧字节的 L1 绿态不顶替本批新字节的验收** ✓。
- 未解决限制见报告 §76.20.9 表末五行（①admission 身份形状门在关系之前的措辞归属；
  ②run-admitted 形状门被终态形状门遮蔽，属第二道防线并已用「同相位两记录」变体直接命中；
  ③未加「读旧 release 判形状」；④`metadata_ok=True ⇒ CLEAN` 依赖生产不变量；
  ⑤PENDING/COMMITTED 槽的资源/认证一致性仍由既有发布门承担，未扩到资源字段）✓。
- 本票**停止写入** ✓；请 MAIN 静态核齐六路径后另发 **061 实际身份 grant** 跑 B1 → B2 → B3 ✓。

# §76.R · 061前静态补齐：新 NONE 测试再次误拼 HOLLS（Task `task_7d4a27545e7d` / Dispatch `ctx_90b9c32eb61c`）

基线 HEAD `f6392197c5b680808d36c6e96a8a7cd1e06c45c8` ✓，分支 `agent-driven/main-a-integration` ✓；
**六路径保持 dirty**（060 的六个改动仍在工作树里）✓；**未 Git、未 reset/stash/clean/checkout** ✓。
**本票只写三路径**：`tests/process/test_delivery_admission.py`（新增期望表的**最小字面量校正**）与两份 OWN ✓；
**生产两源 / checker / handoff 测试 / helper / 合同 / pins / 原 observer / recorder / B / 旧 capture 全部只读** ✓。
逐条见 `OWN_L2_REPAIR_REPORT.md` **§76.21** ✓。

## 76.R.1 改了什么（**恰三处字面量**）

`tests/process/test_delivery_admission.py` 的 `test_a_none_slot_that_contradicts_its_committed_terminal_is_refused`
期望表三处（10129 `begin-write`、10131 `rebind`、10132 `request-cancel`）
由 **`UNKNOWN_RESOURCE_HOLLS_RESPONSIBILITY`** 改为 **`UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY`** ✓。

- 生产者一律是 `HOLDS`（4304 / 4458 / 4539 / 4915 / 5590，**0 处 `HOLLS`**）⇒ **不改生产去迁就笔误** ✓；
- **期望的严格性零放宽**：原句是「只允许这些具体错误」，校正后仍是这四个**具体**理由 ✓；
- **生产零改动、夹具零改动、未增删任何用例** ✓；
- **旧 §76 记录里作为“被纠正的误拼”被引用的 `HOLLS` 保持原样**（handover 3091/3234、report 9228/9256/9658）✓；
  **只有当前新增的错误承诺被更正**（report §76.20.4 表那处散文 + 四个生产行号）✓；
  **060 已发出的交还正文（msg_ede0d0bb06da）里的同一处散文无法改写** ⇒ **以 §76.21 为准**，在此如实记录 ✓。

## 76.R.2 静态扫：本批全部原因常量 → 生产精确字面量

AST 取 060 新增/改动的九个测试与 helper，抽出全部 `^[A-Z][A-Z0-9_]{4,}$` 常量逐个对生产核对：
**唯一错拼就是本票那三处** ✓；其余 `JOURNAL_HISTORY_UNRESOLVED`（1806/1811/3737）、
`NO_WRITE_LEASE`（4378/4382）、`REBIND_NOT_A_NEW_RELEASE`（4545）、`RECEIPT_PENDING`（5658）、
`AUTHORITY_HISTORY_UNRESOLVED`（status 4238 等）、`ALREADY_TERMINAL`（4485）、
`BLOCKED`/`READY`/`UNKNOWN`/`TOOL_RUNTIME`/`BOOTSTRAP_CODE`/`OTHER_PHASE`/`CLEAN`/`DIRTY`/`SETTLED`/`PENDING`
全部与生产一致（后四类是**故意非法**的变异值或状态值）✓；handoff 侧本批**未新增任何 reason 常量** ✓。

## 76.R.3 首拒顺序：**入口读 slot 先挡** vs **actual append 再读历史**（分清，不混谈）

| 入口 | 先读什么 | 首拒 | 行 |
|---|---|---|---|
| `run` | `publication_block` → `slot_is_unknown` | `UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY` | 4911 → 4914 |
| `begin-write` | `publication_block` → `slot_is_unknown` | 同 | 4297 → 4303 |
| `end-write` | 租约 | `NO_WRITE_LEASE` | 4378 / 4382 |
| `rebind` | `publication_block` → `slot_is_unknown` | 同（在 `REBIND_NOT_A_NEW_RELEASE` 4545 之前） | 4533 → 4538 |
| `request-cancel` | 槽 run_id/owner → 槽 phase 为 UNKNOWN | 同 | 4458 |
| actual append | `commit_event` → `committed_journal_records` | `JOURNAL_HISTORY_UNRESOLVED` | 1797 / 1806 / 1811 |

⇒ NONE 槽用例的矩阵跑在**还原后**的合法历史上 ⇒ 四个入口**由资源未结算挡住，根本走不到 append**；
被篡改的历史只在变体循环里被 status 读到 ⇒ **除拼写外没有真实首拒冲突** ✓；
**原 slot/raw 责任与实际 commit 首拒没有混谈** ✓。

## 76.R.4 新 consumer 对**旧** B1/B2/B3 首拒的影响

| 060 新门 | 旧首拒是否变化 |
|---|---|
| `run_identity_shape_problems`（终态 1598 / admission 1623） | **变**：仅身份矩阵的 **phase 一列**（运行 phase 无第二个合法值 ⇒ 它是形状不是关系），已按 §76.20.7 更新措辞并记录 ✓ |
| `run_terminal_shape_problems` | **不变**：缺键由既有 required 形状先拒；null/错类型退出由既有诚实门先拒；`metadata_ok=False` 本身是合法形状 ✓ |
| `receipt_declaration_problems` | **不变**：既有措辞逐字保持，只多一条 NUL 规则 ✓ |
| `slot_observation_problems` + NONE 槽身份比较 | **不变**：真实历史里槽与终态**同源同值**（槽 5556-5562 ↔ 终态 5579-5582；身份更是终态**直接取槽的字段** 5661-5662）⇒ 只有被篡改的历史才触发；NO_CHILD 锚点不要求 run-terminal 字段 ✓ |
| B3 self-test 的 31 条拒绝 | **不变**：合成终态/admission 的形状逐条合法；唯一的 journal 变异（`metadata_ok=False`）是合法形状 ✓ |

## 76.R.5 三路径实 SHA256（本票实际改动的路径）

| 路径 | SHA256 |
|---|---|
| `tests/process/test_delivery_admission.py` | 见交还消息内实算值（本票只改三处字面量） |
| `docs/process/proc-0/OWN_L2_REPAIR_REPORT.md` | 见交还消息内实算值 |
| `docs/process/proc-0/OWN_L2_REPAIR_HANDOVER.md` | 见交还消息内实算值（自引用） |

**六路径 SHA 清单**：四个源码/测试文件里本票**只动了 admission 测试**（三处字面量），
其余三个**逐字节未动**：`tools/run-delivery.py` `956c548a…aba1`、
`tools/check-delivery-spec.py` `1edd074b…9283`、`tests/process/test_delivery_handoff.py` `0b9249b7…b654`；
`tests/process/test_delivery_admission.py` 由 060 的 `713dad96…d8a7` 变为 `c7221688…6c17`；
helper `292d8615…326` 只读未变 ⇒ **六路径的实算值以交还消息为准** ✓。

## 76.R.6 交还

**动态验证全 NOT_RUN**（本票没有跑过任何测试、self-test、CLI、helper、observer、recorder、真实 FS、内核、R6 或产品）
⇒ **不是 PASS** ✓；**不签 L2 / 阶段 / 业务 PASS** ✓；**060 旧字节的 L1 绿态不顶替本批新字节的验收** ✓。
AST + `compile()` 通过 ✓；未定义全局名 **[]** ✓；类内重名 **[]** ✓；对 HEAD **removed = []** ✓；
**本票未增删任何用例** ✓；**无 pycache** ✓；**未 Git** ✓。
本票**停止写入** ✓；请 MAIN 静态核齐三路径后另发 **061 实际身份 grant** 跑 B1 → B2 → B3 ✓。

# §76.T · post061 两套件 phase 诊断标签定点修正交还（Task `task_b97273f87e44` / Dispatch `ctx_060842dc908a`）

基线 HEAD `f6392197c5b680808d36c6e96a8a7cd1e06c45c8` ✓；**六路径保持 dirty**、**061 失败六件仍在**、
**index empty**、**未 Git** ✓；**本票只写四路径**（两套件 + 两份 OWN）✓；
**生产两源 / checker / helper / 合同 / pins / observer / recorder / B / 旧 capture 全部只读** ✓。
逐条见 `OWN_L2_REPAIR_REPORT.md` **§76.T** ✓。

## 76.T.1 改了什么

两套件 `the_history_identity_message` 的 **phase 分支**由模板
`"the phase of a %s event …" % ("terminal" if … else "admission")`（run-admitted 时拼出 **"a admission"**）
改为**两条完整字面量**：

- `action == "run-terminal"` ⇒ **the phase of a terminal event is not a phase that the runner produces**
- 否则 ⇒ **the phase of an admission event is not a phase that the runner produces**

**生产文案一字未改** ✓；**其他字段的专用首拒一字未改** ✓；**没有用 OR / 任意 problem** ✓；
**两套件同步**：该 helper 现在**逐字节相同**（admission 9546、handoff 5903，AST 取函数体比对 True），
为此只把 admission 那份的**文档串折行**对齐到 handoff 的一份（无行为变化）✓。

## 76.T.2 静态扫：动态文案按完整实参展开后与生产整串比对

把生产的 **label + 模板**按每个实参展开成完整串，再把本批新增/改动测试里的每条生产措辞期望**整串**比对：

| 生产 label + 模板 | 展开后 | 本批期望 | 判定 |
|---|---|---|---|
| `run_identity_shape_problems(detail, "a terminal event")` | the phase of a terminal event is not a phase that the runner produces | admission 9886-9892、handoff 966/6635/6703 | ✓ 整串相符 |
| `run_identity_shape_problems(detail, "an admission event")` | the phase of **an** admission event is not a phase that the runner produces | handoff 1048 ✓；**helper 改前是 "a admission" ⇒ 本票修正** | ✓ |
| `run_terminal_shape_problems(detail, "a terminal event")` | the resource of a terminal event is not a resource that the producer reports | admission 10082/10086 | ✓ |
| `receipt_declaration_problems(…, "an admission event")` | the receipt of an admission event names a path that the platform cannot interpret 等三条 | 两套件收据矩阵 | ✓ |
| `slot_observation_problems(…, "the slot that the terminal binds")` | the resource_status / inner_exit of the slot that the terminal binds contradicts the terminal that it binds | admission 10075/10078、handoff 6811 | ✓ |
| 既有 required 形状（label ∈ terminal/admission/no child） | the receipt of **a** admission event is missing 等 | 两套件收据矩阵 **按生产原样保留**（生产自己就是这个冠词，run-delivery 2346） | ✓ **未做文法美化** |

⇒ **修正后无任何一条生产措辞期望与生产整串不符** ✓；terminal/admission/no-child 三类标签**准确区分** ✓。

## 76.T.3 B3 self-test 逐变体首拒静态核（只读 checker，未越界改）

31 条拒绝里**只有三个 mutator 动 journal**：`rebind_runtime_capture`（**只重算 digest**，身份与资源字段一字未动 ⇒ 形状门不触发）、
`terminal_event_metadata_not_ok`（**未认证本身是合法形状** ⇒ 形状门不触发，仍是既有那条
「the terminal that the admission event binds does not certify its metadata」）、
`broken_journal_line`（**解码先失败**）。其余 28 条只动 packet/sidecar/credential/receipt/state
⇒ 新门不在其路径上；`committed_head_names_no_event` 动的是 state（状态关系先于 journal）✓。
⇒ **无第二张冲突清单** ✓。

## 76.T.4 本票 diff 的机器证明与四路径实 SHA

| 路径 | 改前 SHA | 改后 SHA | 复原验证 |
|---|---|---|---|
| `tests/process/test_delivery_admission.py` | `c7221688908d51acc476ce5b7723012e6dd6371caa8b5e5ba3897fcbf95b6c17` | 见交还消息 | 复原该 helper 后整文件 SHA **恰为改前值** ⇒ 改动**只有那个 helper** ✓ |
| `tests/process/test_delivery_handoff.py` | `0b9249b7246e20a6cfb45281ec6cd727fb445e14760c5b4d9a777b3a7897b654` | 见交还消息 | 复原 phase 分支后整文件 SHA **恰为改前值** ⇒ 改动**只有那个分支** ✓ |
| `docs/process/proc-0/OWN_L2_REPAIR_REPORT.md` | — | 见交还消息 | 本票追加 §76.T ✓ |
| `docs/process/proc-0/OWN_L2_REPAIR_HANDOVER.md` | — | 见交还消息（自引用） | 本票追加 §76.T ✓ |

**生产两源与 helper 的 SHA 未变**：`956c548a…aba1` / `1edd074b…9283` / `292d8615…326` ✓。

## 76.T.5 交还

**动态验证全 NOT_RUN**（本票没有跑过任何测试、self-test、CLI、helper、observer、recorder、真实 FS、内核、R6 或产品）
⇒ **不是 PASS** ✓；**不签 L2 / 阶段 / 业务 PASS** ✓；**061 的实测结果不顶替本批新字节的验收** ✓。
AST + `compile()` 通过 ✓；未定义全局名 **[]** ✓；类内重名 **[]** ✓；对 HEAD **removed = []** ✓；
**227 / 127 清单不变** ✓；原 case、finally 原字节还原与零副作用断言**一字未动** ✓；
**061 的 capture 六件、sidecar、owner-claim、state_root 全部保留未清理** ✓；**无 pycache** ✓；**未 Git** ✓。
本票**停止写入** ✓；请 MAIN 静态核齐四路径后另发 **062 实际身份 grant** 跑 B1 → B2 → B3 ✓。

# §76.U · post062 同一终态责任闭环修复交还（Task `task_b97273f87e44` / Dispatch `ctx_060842dc908a`）

基线完整 HEAD `62dd5df8f644ee6885c6bf73accf20fa0c8df07d` ✓；**W 干净**（MAIN 复核）✓；
**只写六路径**（两个生产源 + 两个测试 + 两份 OWN）✓；helper / 合同 / 依赖 / pins / 原 recorder /
observer / B / 旧证据**只读** ✓；**未 Git** ✓。
**这是 WRITE_ONLY 实现票，运行权限未释放** ⇒ **动态验证全 NOT_RUN** ✓。
逐条见 `OWN_L2_REPAIR_REPORT.md` **§76.U** ✓。

## 76.U.1 修了什么（三处，同一根因一次闭环）

| finding | 实现 | 两端落点 | 措辞 |
|---|---|---|---|
| P062-01 | **TERMINAL 相的槽必须持有 producer 提交的原锚** | runner `validate_state_relations`；checker `check_authority_relations` | `a terminal slot needs the anchor of its terminal` |
| P062-01 | **锚的事件种类必须与原槽的资源一致**（NO_CHILD ⇔ run-no-child，否则 run-terminal） | runner `validate_slot_anchor`；checker `check_slot_anchor` | `the slot terminal anchor does not name the no child terminal of the run` / `the slot terminal anchor does not name the terminal of the run` |
| P062-02 | **认证终态必须带 producer 的退出编码关系**（等待不得为负、等待必须等于 `expected_outer_for_inner`） | 两端 `run_terminal_shape_problems`（**历史形状门**，覆盖已换槽的历史终态） | `the wait of a terminal event is negative although it is certified` / `the wait of a terminal event does not carry the exit that it implies` |

- **未新增字段、未加恢复系统、未加第二 authority** ✓；**没有用坏记录回填 expected** ✓。
- **【post063 更正，见 §76.T.1】UNKNOWN 相的槽不要求锚**（当时的说法**过宽**，MAIN 从未批准
  「真实 run-terminal 已提交的 UNKNOWN 可丢原锚」；区分的是**已完成 / 未完成**而不是 phase）：
  它的责任由未结算的资源持有，四个入口已全部被
  `UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY` 关闭 ⇒ 在途与未结算的责任一条都没有被削弱 ✓。
- **request-cancel 是被状态层关上的，不是在它自己身上加兜底**：`read_authority_state` 必过
  `validate_state` ⇒ 空锚的 TERMINAL 槽在状态关系层就被拒（`STATE_SCHEMA_INVALID`）✓。

## 76.U.2 首拒矩阵的同步（既有用例也改了，不是只加新例）

层序 **required → type → shape → 关系 → 锚**：本批把 shape 层补全 ⇒ 关系/锚层之前被拒的既有首拒
**合法地前移**到 shape 层：

| 冻结用例 | 改前 | 改后 |
|---|---|---|
| admission `assert_the_publication_refused_the_other_exit`（四个用例共用） | `TERMINAL_NOT_QUALIFIED` / `SLOT_ANCHOR_UNRESOLVED` +「…carries another wait/exit than the run observed」 | `JOURNAL_HISTORY_UNRESOLVED` + **`the wait of a terminal event does not carry the exit that it implies`** |
| admission `test_a_committed_slot_whose_terminal_carries_another_wait/exit_is_refused` | 关系层措辞 + `SLOT_ANCHOR_UNRESOLVED` | shape 措辞 + **`JOURNAL_HISTORY_UNRESOLVED`** |
| admission `test_a_pending_slot_whose_terminal_carries_another_exit_is_refused` | 关系层措辞 | shape 措辞（**begin-write 仍是 `RECEIPT_PENDING`**） |
| handoff `test_a_terminal_that_carries_another_exit_is_refused_before_any_evidence` | 关系层措辞 | shape 措辞（**零业务读取不变**） |

**其余冻结用例逐条核过且未动**（理由见报告 §76.U.4）✓；**未删任何用例名** ✓。

## 76.U.3 新用例（正反例 → 精确首拒 → 零副作用 → 还原正控）

| 用例 | 前置 | 变异 | 首拒 | 零副作用 | 还原正控 |
|---|---|---|---|---|---|
| admission `test_a_no_child_slot_without_its_terminal_anchor_is_refused` | 真实 mock 启动失败（NO_CHILD/NONE） | 只把 `slot.terminal` 置 JSON null | status 与 request-cancel 都是 `STATE_SCHEMA_INVALID` + `a terminal slot needs the anchor of its terminal` | journal/head/slot/租约不变、**无晚取消**、**无第二子进程** | 还原后**同锚合法晚取消**成功；finally 把晚取消的 journal 与 state **一起**还原 |
| admission `test_an_unqualified_slot_without_its_terminal_anchor_is_refused` | 真实 CLEAN 但元数据不合格（TERMINAL/NONE） | 同上 | 同上 | 同上 | 同上 |
| handoff `test_an_unsettled_successor_whose_anchor_claims_no_child_is_refused` | 完整旧 A 包 + 真实 DIRTY 后继 B | 只改**所锚** journal 记录的 action 为 run-no-child | checker `REJECTED_UNSTABLE_AUTHORITY: the slot terminal anchor does not name the terminal of the run`；runner status 同名 | checker **零业务读取**；B 无 receipt/admitted；四入口与晚取消仍被资源挡住 | 还原后**旧 A 包可验** |
| handoff `test_a_certified_terminal_that_is_no_longer_the_slot_contradicts_its_exit` | 双发布链；当前槽是第二个 run 的终态 ⇒ 第一个 run 的终态是**已换槽的历史终态** | 只把 A 的 `terminal.outer` 由 0 改成 1 | checker `REJECTED_JOURNAL_BROKEN: the wait of a terminal event does not carry the exit that it implies`；runner status 同名；`begin-write` `JOURNAL_HISTORY_UNRESOLVED` | checker **零业务读取**（含**只消费另一个 run 的包**）；runner 的真实写入口**不推进 journal 与 head** | 还原后**链可验** |

## 76.U.4 六路径实 SHA256

见交还消息内实算值（生产两源、两套件与两份 OWN）✓；helper
`292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326` **只读未变** ✓。

## 76.U.5 静态核查与交还

AST + `compile()` 通过（不落 pycache）✓；五个成对 helper 的 AST 逐字节相同 ✓；
新规则两端措辞逐字相同 ✓；`commit_event` 参数表**未变** ⇒ **33 处 mock 包装**（admission 31 + handoff 2）
仍全部透传 ✓；未定义全局名 **[]** ✓；类内重名 **[]** ✓；对 HEAD **removed = []** ✓；
新增 admission **3**（其中 1 个是 helper、2 个是用例）、handoff **2**（两个都是用例）✓；
**动态验证全 NOT_RUN** ⇒ **不是 PASS**；**不签 L2 / 阶段 / 业务 PASS** ✓；
**060 旧字节的 L1 绿不代本批新字节的验收** ✓；**未 Git** ✓。
本票**停止写入** ✓；请 MAIN 静态核齐六路径后另发 **063 实际身份 grant** 跑 B1 → B2 → B3 ✓。

# §76.S · post062 静态前置修正交还（Task `task_d8816074f090` / Dispatch `ctx_e3f55f27e531`）

基线完整 HEAD `62dd5df8f644ee6885c6bf73accf20fa0c8df07d` ✓；**本批既有修复全部保留、生产未重写未回滚** ✓；
**只写六路径** ✓；helper / 合同 / pins / B / 旧证据**只读** ✓；**未 Git** ✓；
**063 运行权限未释放 ⇒ 动态验证全 NOT_RUN** ✓。逐条见 `OWN_L2_REPAIR_REPORT.md` **§76.V** ✓。

## 76.S.1 修了什么（三项 MAIN 直接确认的 fixture 问题）

1. **admission helper 的 child/wait 断言**：固定 `len(self.fake.calls) == 1` 改为
   **进入时取真实 calls/waits 基线**、拒绝各入口后比较**不变**；两个 caller **各自明确前提**
   （NO_CHILD `calls=0, waits=0`；真实 child `calls=1, waits=1`）⇒ **没有恒真断言**，
   前提与「不增加」两件事分别被证明 ✓。
2. **handoff P062-02 的「仅消费另一 run」场景**：改为在**变异前另建一套独立合法 final+packet**
   （`FINAL_CHAIN_ONE_RUN.json` / `PACKET_CHAIN_ONE_RUN.json`，其**自己的 required_evidence 只含该 run 的槽**），
   **先由 checker 验证通过**并**冻结四个文件摘要**；变异后**原两槽包与独立 B-only 包都核全局拒绝与零业务读取**；
   还原后**两个包都再次可验**且**四个文件字节未变** ⇒ **原完整两槽 final/packet 不再被重写** ✓。
   `build_final` 只**增加可选参数**，**默认行为逐字节不变**（已用 JSON 比对证明）✓。
3. **`HOLLS` 笔误**：**生产一字未改**；**可执行断言里 `HOLLS` 为 0 处**；**本批新增的 OWN 逐条引用一律 `HOLDS`**
   （§76.U 报告与交还里新写的三处已改）；**旧 §76 记录里作为“被纠正的误拼”的引文保持原样** ✓。

## 76.S.2 四个新用例的静态复验（前置 → 单字段变异 → 真实首拒 → 零副作用 → 还原）

真实前置、真实首拒、**真实基线的零副作用**与**还原所有实际改动**四条逐用例核过，
表见 report §76.V.1 ⇒ **含本批两个 admission 用例的 calls/waits 基线**、
**handoff 侧的 state 字节未变断言**、**四个文件的摘要冻结与还原后可验** ✓。
测试名与数量：admission **229**、handoff **129**（= §76.21 记录的 227/127 **加上本批 062 的 2 + 2 个用例**），
**本票没有增删任何用例**，**removed = []** ✓。

## 76.S.3 六路径实 SHA256

见交还消息内实算值 ✓；helper `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326`
**只读未变** ✓。

## 76.S.4 交还

AST + `compile()` 通过（不落 pycache）✓；`build_final` 默认字节不变 ✓；生产两源**本票未改** ✓；
可执行断言里的 `HOLLS` **0 处** ✓；未定义全局名 **[]** ✓；类内重名 **[]** ✓；
对 HEAD **removed = []** ✓；**未删任何用例名** ✓。
**动态验证全 NOT_RUN** ⇒ **不是 PASS**；**不签 L2 / 阶段 / 业务 PASS** ✓；
**060 旧字节的 L1 绿不代本批新字节的验收** ✓；**未 Git** ✓。
本票**停止写入** ✓；请 MAIN 静态核齐六路径后另发 **063 实际身份 grant** 跑 B1 → B2 → B3 ✓。

# §76.T · post063 整批修复交还（Task `task_67004df2b18b` / Dispatch `ctx_dfabbdad4963`）

基线完整 HEAD `a976c7e342055699e77ebb9d54ad346b1e667638` ✓；**W 干净**（MAIN 复核）✓；
**只写六路径** ✓；helper / 合同 / pins / observer / recorder / B / 旧 capture **只读** ✓；
**未 Git** ✓；旧失败证据与编号全部保留 ✓。逐条见 `OWN_L2_REPAIR_REPORT.md` **§76.W** ✓。

## 76.T.1 改了什么（两项 MAJOR 一次闭环，两端同一道最小私有门）

| finding | 实现（两端逐字节相同的 helper） | 消费者 |
|---|---|---|
| **P063-01** | `slot_anchor_absence_problems`：槽没有锚时，用**同一已证严格前缀**里**同一次 run**（同一身份，别 run、别代）的已提交终态判定「这次运行已经结束」⇒ 有则要求原锚，无则保原语义 | runner `validate_slot_anchor` 的锚缺失分支；checker `check_slot_anchor` 的同一分支 ⇒ status、真实 commit、checker 三处同一结论 |
| **P063-02** | `late_cancel_reference_problems`：每条已提交的 `request-cancel-already-terminal` 必须证明 required 字段存在、run 标识合法、terminal event 非空、terminal sequence 是严格整数且在已提交前缀的合法范围、且所指的是**真实更早**的**同 run** 终态（run-terminal **或** run-no-child，NO_CHILD 精简格式保留） | runner `committed_journal_records` 与 checker `committed_history` 的**已提交前缀扫描**（在 head 证明之后 ⇒ 未提交的尾行仍按尾行拒） |

**纠偏已写进 OWN**：上一票「UNKNOWN 相的槽不要求锚」**过宽** ⇒ 区分的是**已完成 / 未完成**而不是 phase；
**已提交的 UNKNOWN/NONE 必须有原锚**，**没有可证持久终态的 UNKNOWN 仍保原语义与原 owner 责任** ✓。
**未新增合同、状态字段、恢复能力，未读旧 release 找显然非法关系** ✓；**没有用坏记录回填原锚** ✓。

## 76.T.2 逐 P063 的真实前提 → 单字段变异 → 精确首拒 → 无副作用 → 还原正控

| 用例 | 前提 | 变异 | 首拒 | 无副作用 | 还原 |
|---|---|---|---|---|---|
| handoff `test_a_committed_unsettled_successor_whose_anchor_is_lost_is_refused` | 完整旧 A 包 + 真实 DIRTY UNKNOWN/NONE 后继（原 run-terminal 已提交、原锚在位） | **只**把 `state.slot.terminal` 置 JSON null | checker `REJECTED_UNSTABLE_AUTHORITY: the slot of a run that closed needs the anchor of its terminal`；runner status 同名 | checker 零业务读取；B 无 receipt/admitted；四入口与晚取消仍被 `UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY` 挡住；不推进 | 还原 state ⇒ 旧 A 包可验、SHA 未变、B 责任保持 |
| handoff `test_a_committed_late_cancel_whose_anchor_is_broken_is_refused` | 完整双发布链 + **真实** request-cancel（晚于 run-admitted） | 表驱动 11 个变体：缺键（sentinel）/ null / bool / float / 严格整数错值 / 错 event / 缺 event / null event / 错 run / 缺 run / 所指非终态（两字段） | checker `REJECTED_JOURNAL_BROKEN: <逐条措辞>`；runner status 同名 | checker 零业务读取；runner 真实 `begin-write` 以 `JOURNAL_HISTORY_UNRESOLVED` 拒，**不写 state/journal 字节、不取租约** | 还原 journal+state ⇒ 同包再次可验 |
| admission `test_a_slot_without_an_anchor_is_legal_while_its_run_has_not_closed` | 四种无可证持久终态的形状：无槽 / STARTING / RUNNING / UNKNOWN | 无变异 | **不报缺锚** | status 仍报原状态 | 逐形状证明「未完成的运行可以没有锚」 |

## 76.T.3 首拒矩阵同步（六个冻结用例的首拒合法前移）

admission 的 `test_a_publication_whose_late_cancel_belongs_to_another_terminal_is_refused`、
`test_a_publication_of_a_late_cancel_of_another_run_is_refused`、
`test_a_late_cancel_that_changes_before_the_commit_blocks_the_publication`、
`test_a_late_cancel_with_a_float_anchor_sequence_is_refused`，
以及 handoff 的 `test_a_late_cancellation_is_bound_to_its_run_and_sequence` 与那条 float 锚用例
⇒ 旧的 `PUBLICATION_EVENT_INTRUDER` / `PUBLICATION_EVENT_ANCHOR_INVALID` / 「in the window …」
三条措辞改为**全局引用关系**的措辞（逐条见报告 §76.W.4）✓；
**未删任何用例名** ✓；**未核过的用例逐个核过且未动** ✓（尾行未提交、读失败先于扫描、两条合法正控）。

## 76.T.4 六路径实 SHA256

见交还消息内实算值 ✓；helper `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326`
**只读未变** ✓。

## 76.T.5 静态核查与交还

AST + `compile()` 通过（不落 pycache）✓；**七个成对 helper（060 的五个 + 本批的两个）两端逐字节相同** ✓（`committed_publication_problems` 在 HEAD 上就不是逐字节相同，本票未动）✓；
未定义全局名 **[]** ✓（本轮静态审计抓到并修掉一处 helper 内未赋值的局部名）；
`commit_event` 参数表**未变** ⇒ **33 处 mock 包装**仍全部透传 ✓；
测试名：admission **230**、handoff **131**（新增 1 + 2），对 HEAD **removed = []** ✓；
**动态验证全 NOT_RUN** ⇒ **不是 PASS**；**不签 L2 / 阶段 / 业务 PASS** ✓；
**063 旧字节的绿不代本批新字节的验收** ✓；**未 Git** ✓；本票**停止写入** ✓。
请 MAIN 静态核齐六路径后另发 **064 实际身份 grant** 跑 B1 → B2 → B3 ✓。

# §76.U · post064 整批修复交还（Task `task_b99b75442147` / Dispatch `ctx_9a95fe5bf45e`）

基线完整 HEAD `129f46559e0f1c6b791e0456d1e63c7ff42a3ea7` ✓；**W 干净**（MAIN 复核）✓；
**只写六路径** ✓；helper / 合同 / pins / observer / recorder / B / 旧证据 **只读** ✓；**未 Git** ✓；
旧失败证据、编号与旧 Gate 全部保留 ✓。**WRITE_ONLY 实现票，动态验证全 NOT_RUN** ✓。
逐条见 `OWN_L2_REPAIR_REPORT.md` **§76.X** ✓。

## 76.U.1 改了什么（两项 MAJOR 一次闭环，两端同一组最小关系门）

| finding | 实现（两端逐字节相同的 helper） | 落点 |
|---|---|---|
| **P064-01** | `the_reservation_of`：**本次真实预约** = 最后一次与槽的 run_id+command_id+capture_basename 都相同的 run-starting；`slot_anchor_absence_problems`：候选终态必须**在该预约之后**且**同身份**（完整 run-terminal 仍核六身份与代次） | runner `validate_slot_anchor` / checker `check_slot_anchor` 的锚缺失分支 |
| **P064-02** | `late_cancel_request_problems`（request_id required/类型/非空 + **保留的列表项**与该 journal 事件同 request_id/event/sequence/run/terminal）、`late_cancel_target_problems`（run-terminal 目标必须**资源 CLEAN**；**run-no-child 精简终态合法**）、`late_cancel_problems`（在**已证 head 之后**扫**已提交前缀**） | runner 的 commit 与 status、checker 的历史门 |

**没有**按「NO_CHILD 永远忽略」回避原缺锚门、**没有**设全局 run_id 禁令、**没有**改 NO_CHILD 格式、
**没有**添第二权威/恢复/新安全层，**没有**用坏记录回填 expected，**不依赖旧 receipt 字节**即可判非法 ✓。

## 76.U.2 逐 P064 的真实前提 → 变异 → 精确首拒 → 无副作用 → 还原正控

| 用例 | 前提 | 变异 | 首拒 | 无副作用 | 还原 |
|---|---|---|---|---|---|
| admission `test_a_run_id_that_an_older_no_child_used_may_run_again_in_a_later_generation` | 真实 mock 启动失败（NO_CHILD、waits 0/0）→ 合法重绑 → 真实另一 run 完成并**替槽** → 更高代**复用同一 run id**（新 state_root） | 无变异（**正控**：真实 STARTING/RUNNING/terminal） | 预约边界门**放行**：新 X 不被旧 A 误认 | status 报**资源**而不报缺锚；真实 commit **不推进** | 真实准入（COMMITTED）；owner 共 wait 两次（1/1 逐 run） |
| handoff `test_a_late_cancel_of_a_terminal_that_never_settled_is_refused` | 完整旧 A 包 + 真实 **CLEAN/NONE 未合格**终态 → **真实**晚取消 → **新票合法换槽**（当前 slot **不是**旧 target） | 只把旧 target 的 `resource_status` CLEAN→DIRTY（metadata=false、整数退出、身份、锚不动） | `REJECTED_JOURNAL_BROKEN: the terminal that a late cancellation names cannot receive one`；runner status 同名 | checker **零业务读取**；真实 begin-write 以 `JOURNAL_HISTORY_UNRESOLVED` 拒且不写 state/journal 字节、不取 lease | 还原 journal ⇒ 旧包可验、SHA 未变 |
| handoff `test_a_committed_late_cancel_whose_anchor_is_broken_is_refused`（既有表驱动**扩充**） | 完整双发布链 + **真实** request-cancel（晚于 run-admitted） | 新增四个请求身份变体：**缺键**（sentinel）/ **null** / **空串** / **另一合法非空 request ID** | `the request id of a late cancellation is missing` / `… is not a real request` / `the late cancellation names no kept request` | 两端全局拒、checker 零业务读取、runner 真实 begin-write 不写不取租约 | 还原 journal+state ⇒ 同包再可验 |

## 76.U.3 夹具与矩阵的同步

B2 的 `insert_late_cancel` 夹具**补写 producer 的第二份副本**（state 的 `late_cancel_requests` 项：
request_id/run/terminal/event/sequence）⇒ 夹具成为真实的 producer 形状，合法晚取消仍合法、**既有断言未改** ✓；
既有 11 个变体与 admission 的七个手写晚取消夹具**引用先坏 ⇒ 原措辞仍是首拒** ✓。

## 76.U.4 六路径实 SHA256

见交还消息内实算值 ✓；helper `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326` **只读未变** ✓。

## 76.U.5 静态核查与交还

AST + `compile()` 通过（不落 pycache）✓；未定义全局名 **[]** ✓；类内重名 **[]** ✓；
**十一个共用 helper 两端逐字节相同** ✓（四个端内专用的 helper 在 HEAD 上就不是逐字节相同，本票未动）✓；`commit_event` 参数表**未变** ⇒ **33 处 mock 包装**仍全部透传 ✓；
测试名：admission **231**、handoff **132**（新增 1 + 1，另含 1 个 helper），对 HEAD **removed = []** ✓；
**冻结用例名一个未删** ✓；生产文案 `UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY` ✓。
**动态验证全 NOT_RUN** ⇒ **不是 PASS**；**不签 L2 / 阶段 / 业务 PASS** ✓；
**063 旧字节的绿不代本批新字节的验收** ✓；**未 Git** ✓；本票**停止写入** ✓。
请 MAIN 静态核齐六路径后另发 **065 实际身份 grant** 跑 B1 → B2 → B3 ✓。

# §76.V · post064 静态修正（pre065）交还

Task `task_c8066028a644` / Dispatch `ctx_4480dfefc0c2` / terminal `term_86bb73e156095394442d0db76ab2ca13`。
基线完整 HEAD `129f46559e0f1c6b791e0456d1e63c7ff42a3ea7` ✓；**保现有修复，未提交** ✓。
**同批六路径 WRITE_ONLY** ✓；**无运行/Git 许可** ✓；helper/合同/pins/observer/recorder/B/旧证据**只读** ✓。
**动态验证全 NOT_RUN** ✓；**不签 L2 / 阶段 / 业务 PASS** ✓。

## 76.V.1 本轮改了什么（MAIN 三个问题的对应）

1. **替槽前提改为真实运行**（handoff）
   - 删 `rebind_to_a_later_generation`（只换 binding、不跑 ⇒ 断言必不成立；且与上一步同用 stage+1 ⇒ 会先撞 REBIND_GENERATION_NOT_NEWER）。
   - 增 `book_and_run_a_later_ticket(command_id, run_id, basename)`：**代次 = 当时实际权威 generation+1**、
     **新 release 文件 / 新 capture / 新 state_root**，**rebind 之后真的 `command_run`**（fake inner_exit 0 + PASS 日志）⇒
     旧 slot 退为历史，**当前 slot 确非旧 target** ✓。
   - `test_a_late_cancel_of_a_terminal_that_never_settled_is_refused` 改用它，并额外断言：
     后继票**真的发布**、当前 slot 的 run_id 是后继票且**不是**旧 target、**旧 release/packet 字节未改** ✓。
2. **跨代用例改用每票最小合法 release**（admission）
   - 增 `make_a_legal_ticket(release_id, generation, run_id, basename, state_root_name)`：
     一条命令 / 一条槽 / 一条 allocation（**同 run 同 capture**）+ 自己的 state_root 与文件。
   - **原 `make_release` 里故意误绑的 L1_WRONG_COMMAND（run-c ↔ direct-fail）一字未改** ⇒ 旧负例仍在。
   - 路线 **A.X(NO_CHILD，waits 0 / calls 0) → B.Y 合法正常替槽(waits 1) → C.X 新代、新 capture-c、新 state_root 合法正常完成(waits 2)**；
     **每步核合同一致**，**wait/call 逐步断言**，**capture-a 从未写出** ✓。
3. **晚取消请求副本改严格事实**（两端生产）
   - `late_cancel_request_problems` 重写：列表项 required 字段与类型（sequence/terminal_sequence 必须**严格整数**，
     event_id/run_id/terminal_event_id 必须**非空字符串**）→ 逐项 **`same_fact`** 与**真实已提交事件**比对
     ⇒ 布尔≠整数一、浮点≠整数一；**同 request_id 出现两次 ⇒ 判矛盾，不静默选末项**；
     journal 的 request_id 必须命中保留项，保留项必须与该事件**同一事实**（双向）✓。
   - **无新字段、无自动修复、无额外恢复系统** ✓。
4. **新增/扩充用例**
   - 新 `test_a_kept_request_that_contradicts_its_event_is_refused`（handoff）：**十项表驱动**，
     只改 **state 请求项自身**的 sequence/terminal_sequence（布尔 / 浮点 / 缺键 / null / 另一合法严格整数）
     ⇒ 逐条精确首拒 + **checker 零业务读取** + runner status 同名 + begin-write 以
     `JOURNAL_HISTORY_UNRESOLVED` 拒且**不写 state/journal 字节、不取租约** ✓。
   - `test_a_committed_late_cancel_whose_anchor_is_broken_is_refused` 增**第二个真实 request id 的合法晚取消正控**
     与四个 request id 变体（缺键/null/空/另一合法 id）⇒ 引用关系坏走**原措辞**、请求身份坏走**新措辞**，
     **缺键与 null 分开**，不吞成同一异常 ✓。
   - `test_a_run_id_that_an_older_no_child_used_may_run_again_in_a_later_generation`（admission）重写如上 ✓。

## 76.V.2 静态核查结果

| 项 | 结果 |
|---|---|
| AST + `compile()`（不落 pycache） | 四文件通过 ✓ |
| 未定义名 / 重名 | `[]` / `[]` ✓ |
| 两端共用 helper | **十一个逐字节相同** ✓ |
| `commit_event` 签名 | 与 HEAD **逐项相同**（含默认值）⇒ 两端所有 mock 包装仍按原签名透传 ✓ |
| 测试名 | removed **[]** ✓；**admission 231 / handoff 133** ✓ |
| 新增名 | admission `make_a_legal_ticket`、`test_a_run_id_that_an_older_no_child_used_may_run_again_in_a_later_generation`；handoff `book_and_run_a_later_ticket`、`test_a_kept_request_that_contradicts_its_event_is_refused`（另两个用例为上一轮新增）✓ |

## 76.V.3 请求严格比较矩阵（落档）

| 保留项字段 | 要求 | 与 journal 事件的关系 | 违例首拒 |
|---|---|---|---|
| `event_id` | 必填、非空字符串 | 与该晚取消事件的 event_id **同一事实** | `the kept request has no event_id` / `… is not a real value` / `… is not the one of the event` |
| `sequence` | 必填、**严格整数**（布尔/浮点不合法） | 与该事件的 sequence **同一事实** | `the sequence of the kept request is not an integer` / `… is not the one of the event` |
| `run_id` | 必填、非空字符串 | 与 detail.run_id **同一事实** | `the run_id of the kept request …` |
| `terminal_event_id` | 必填、非空字符串 | 与 detail.terminal_event_id **同一事实** | `the terminal_event_id of the kept request …` |
| `terminal_sequence` | 必填、**严格整数** | 与 detail.terminal_sequence **同一事实** | `the terminal_sequence of the kept request is not an integer` / `… is not the one of the event` |
| `request_id` 命中 | journal 的 request_id 必须命中保留列表 | 命中数 **0 ⇒ 拒绝**；**>1 ⇒ 拒绝**（矛盾，不静默选末项） | `the late cancellation names no kept request` / `the late cancellation names more than one kept request` |

**正控保留**：多个**不同真实 request id** 的合法晚取消并存 ✓；**合法代次变更之后请求列表仍可用** ✓。

## 76.V.4 六路径 SHA256（交还时点）

见交还正文（同批六路径：`tools/run-delivery.py`、`tools/check-delivery-spec.py`、
`tests/process/test_delivery_admission.py`、`tests/process/test_delivery_handoff.py`、
`docs/process/proc-0/OWN_L2_REPAIR_REPORT.md`、`docs/process/proc-0/OWN_L2_REPAIR_HANDOVER.md`）✓。

## 76.V.5 NOT_RUN 与未签名项

- **本票没有执行任何动态验证**：未跑测试、未跑 selftest、未 import runner/checker/helper/observer/recorder、
  未动真实 FS/内核/Host/媒体/产品、未跑 R6、**未 capture、未留 pycache** ⇒ **全部动态 NOT_RUN** ⇒ **不是 PASS** ✓。
- 本轮全部新断言**未由一次真实运行证实** ⇒ 列为 **OPEN**，待 065 L1 grant 实跑。
- **不签 L2 / 阶段 / 业务 PASS** ✓；**未做独立外审** ✓。

### 76.V.6 两端既有分歧（**本票未引入**）

`_is_strict_int`（仅 docstring 差）与 `anchored_under`（仅 docstring 措辞差）在 **HEAD 即两端不同**，
**本票未改**这两处；**语义完全相同** ✓ ⇒ 本票新门在两端的严格整数判据一致 ✓。

# §76.W · pre065 第二轮静态校正交还

Task `task_416347f019ad` / Dispatch `ctx_81bcb3ec21d0` / terminal `term_a5e4fd629de65292d03db5e0898c6d2b`。
基线完整 HEAD `129f46559e0f1c6b791e0456d1e63c7ff42a3ea7` ✓；**保当前全部工作，未提交** ✓。
同批六路径 WRITE_ONLY ✓；**无测试/动态导入/Git 许可** ✓；helper/合同/pins/observer/recorder/B/旧证据**只读** ✓。
**动态验证全 NOT_RUN** ✓；**不签 L2 / 阶段 / 业务 PASS** ✓。

## 76.W.1 两个入口的落点

**双请求精确变异**（`tests/process/test_delivery_handoff.py`）
- 正控保留**两次真实** `command_request_cancel`（两个真实 request id、state 两条保留请求）✓。
- 断言取消总数 **2**、两个 event_id 互异、两个 request_id 互异 ✓。
- 目标 = **较晚**那条取消（`cancels[1]`）；按**目标 event_id** 精确选中 ⇒ `touched == 1` ✓；
  写后取证也按**同一目标 event_id** 选 ⇒ 恰一条，且链上仍是两条 ✓。
- 另一条取消：**内容相等 + 逐字节相等**（同一行原文）✓；另一条**保留请求**与目标保留请求都在且**逐字段相等** ✓。
- 每轮开头**同时还原 journal 与 state** 并断言起点是两条取消 + 两条请求 ✓；`finally` 还原**创建两请求前**的原件 ✓。
- 每变体核：读 probe（零业务读取）、runner status（首条即该文案）、`command_begin_write` 以
  `JOURNAL_HISTORY_UNRESOLVED` 拒、state/journal **零字节写入** ✓；checker `problems[0]` 与 runner
  `history_problems[0]` **首拒即该文案** ✓。

**三票独立文件**（`tests/process/test_delivery_admission.py`）
- A=`TICKET_A.json`（gen 1 / run-a / capture-a / `ticket-a`）、B=`TICKET_B.json`（gen 2 / run-b / capture-b / `ticket-b`）、
  C=`TICKET_C.json`（gen 3 / **run-a** / capture-c / `ticket-c`）✔
- 每票**写自己的文件并冻结 SHA**，随后只把**当前 CLI 路径**切到该票 ⇒ 旧票文件不再被写 ✓；
  默认 `write_release` **未改**（旧用例行为不变）✔；旧故意误绑夹具**未动**✔。
- 末尾核**三文件摘要都等于冻结值** + 三路径互异 ✓。

## 76.W.2 复核中发现的真实缺陷（**测试侧**，已修；生产零改动）

`book_and_run_a_later_ticket`（上一轮新增）把新票 `state_root` 写到**临时根目录** ⇒ 不在
`project/var/process-admission` 内 ⇒ 生产 `validate_release` 会以
`RELEASE_STATE_ROOT_OUTSIDE_PROJECT_ARTEFACTS` 拒绝 ⇒ 该 helper 的 rebind/run 必失败。
已改为 `self.artefact_root.parent / ("later-" + run_id)` ✓。
⇒ **生产两文件本轮一字未改**，SHA 与上一轮**完全相同**：`18f3f2c7…` / `bd822b87…` ✔

## 76.W.3 producer → fixture → consumer 复核结论

生产者（`command_request_cancel` + `commit_event`）**先写请求项、后由 `commit_event` 把最后一项绑定到
本事件自己的 event_id/sequence** ⇒ 落盘的保留请求**已绑定** ⇒ 新门与生产者**不矛盾**；
**第二次真实晚取消可成立**（第一次落盘的请求已绑定 ⇒ 历史证明放行）✔
⇒ 上一轮的生产门**不需要修改** ✔

## 76.W.4 静态核查

AST+compile 四文件通过（不落 pycache）✔；未定义名 `[]` ✔；类内重名 `[]` ✔；
测试名对 HEAD **removed = []** ✔；**admission 231 / handoff 133** ✔；
`commit_event` 签名与 HEAD 逐项相同 ✔；本轮只改**两个测试文件 + 两份 OWN** ✔。

## 76.W.5 六路径 SHA256

见交还正文（同批六路径）✔。

## 76.W.6 NOT_RUN 与未签名项

**本票没有执行任何动态验证**：未跑测试、未跑 selftest、未 import runner/checker/helper/observer/recorder、
未动真实 FS/内核/Host/媒体/产品、未跑 R6、**未 capture、未留 pycache** ⇒ **全部动态 NOT_RUN** ⇒ **不是 PASS** ✔。
本轮全部断言**未由一次真实运行证实** ⇒ **OPEN**，待 065 L1 grant 实跑 ✔。
**不签 L2 / 阶段 / 业务 PASS** ✔；**未做独立外审** ✔。

# §76.X · post065 集中修复 P065-01 交还

Task `task_d24fa391e4f8` / Dispatch `ctx_4e4d3b486235` / terminal `term_cb98069e8acf7efaf0213396e838d6a9`。
基线完整 HEAD `bc108eaaca6ecef899a1e5729fe499660c27138b` ✓；branch `agent-driven/main-a-integration` ✓；
**MAIN 交办时 W clean** ✓；本票**未提交**、**未 Git** ✓；同批六路径 WRITE_ONLY ✓；
helper/合同/pins/原observer/原recorder/B/全部旧capture**只读** ✓。
**动态验证全 NOT_RUN** ✓；**不签 L2 / 阶段 / 业务 PASS** ✓。

## 76.X.0 更正（必读）

旧 OWN（post064 段与 §76.Y/§76.W 段）把该义务写成「双向 ✓」：**不准确** ⇒ 那一轮只比较了**被命中的那一条**，
**从列表查回提交事件的那一箭头没有执行** ⇒ 该义务**上一轮未通过**，本轮才第一次真正实现。
P064-01 独立 CLOSED，本票**未改**其任何一行 ✓。

## 76.X.1 生产改动（两端一致 + runner 一处提交前核）

**新增/扩展的共用 helper（两端逐字节相同）**：
- `the_proved_owner_of_the_run(prefix, run_id, terminal_sequence)`（runner `:2412` ≡ checker `:1253`）
- `late_cancel_kept_request_problems(requests, records, head_sequence)`（runner `:2440` ≡ checker `:1281`）
- `late_cancel_problems(records, requests, head_sequence)`（runner `:2535` ≡ checker `:1376`）——
  在既有 journal→state 扫描之后**追加反向扫描** ⇒ 同一函数同时证明两个方向。

**反向门逐条**：非 object、缺键、null、坏类型、重复 request id、重复 event、重复 sequence、
指向无提交事件、指向非晚取消事件、run/terminal/request 身份不一致、owner 与详细终态不符 ⇒ **全部结构化拒**，
**不过滤、不删除、不合并、不改写** ✓。`requested_at` 是**独立观察**，不与 `journal.at` 强制相等、不增时间制度 ✓。
**owner 的边界**：只有**详细 `run-terminal`** 提供独立原 owner（`:5964`）；精简 `run-no-child`（`:5375`）与
预约 `run-starting`（`:5290`）**都不带 owner** ⇒ 该种请求的 owner **不被历史证明** ⇒ **不核、不猜**；
**不用现 bound owner 猜旧 run 的 owner** ✓。

**runner 一处提交前候选自洽**（`commit_event`）：
`candidate_record` 在 `:1929-1940` 构造 ⇒ **候选核** `:1941-1957` ⇒ staged/写 pending 在其后 ⇒
`record = candidate_record`（`:2011`）⇒ **append 的就是被核过的那一条** ⇒
候选冲突 ⇒ 新原因 **`LATE_CANCEL_CANDIDATE_NOT_PROVEN`**（旧状态损坏仍是 `JOURNAL_HISTORY_UNRESOLVED`）⇒
**矛盾永不写进 pending/journal**，下一个 reader 不会才判坏 ✓。
**既有 pending 写序、commit_observation、失败语义、wait/lock/UNKNOWN 门一字未改** ✓；
`commit_event` **签名未变** ⇒ **33 处 mock 包装**仍全部透传 ✓。

## 76.X.2 新增用例（本票只写测试，动态另发 066）

| 用例 | 位置 | 覆盖 |
|---|---|---|
| `test_a_kept_request_without_a_committed_cancellation_is_refused` | handoff | **A**：真实双请求正控 + 四变体（复制他项 event/sequence 换 id、指向无提交事件、指向非晚取消事件、非 object）⇒ checker 全局拒 + 业务读取零、status 不 READY、真实 begin-write 拒且 state/journal/head/lease/pending 零变化、还原后正控再可用 |
| `test_a_kept_request_that_names_another_owner_is_refused` | handoff | **B**：只改保留项 owner ⇒ 全局拒 + 零副作用；正控先证详细终态 owner == 请求 owner |
| `test_a_late_cancel_of_a_no_child_run_is_kept_and_proved` | admission | **B 正控**：真实 NO_CHILD 晚取消**成功**且历史无问题 ⇒ 缺详细 owner **不**导致失败（限制明写） |
| `test_a_repeated_request_id_is_refused_before_the_commit` | handoff | **C**：只固定 `token_hex(6)`、`token_hex(8)` 仍真实 ⇒ 第二次**提交前**被拒；失败前后逐字节一致、无 pending/新 head/新 lease、原锁已释放、首请求仍可验 |

**D**：原合法两请求、换代保留、发布前/后同锚、NO_CHILD、CLEAN 未合格、非零 expected exit、已提交 UNKNOWN 缺锚与跨代 NO_CHILD
正控**全部保留**（未删任何用例名，未改旧断言）✓。

## 76.X.3 静态核查

AST+compile 四文件通过（**不落 pycache**）✓；未定义名 `[]` ✓；类内重名 `[]` ✓；
**13 个共用 helper 两端逐字节相同** ✓；`commit_event` 签名与 HEAD 逐项相同 ✓；
测试名对 HEAD **removed = []** ✓；**admission 232 / handoff 136** ✓；
列表基数、精确事件选中、bytes/text 两层比对、finally 还原逐项已核 ✓（明细见 OWN 报告 §76.AA.5）。

## 76.X.4 六路径 SHA256

见交还正文（同批六路径：两个生产文件、两个测试文件、两份 OWN）✓。

## 76.X.5 NOT_RUN 与未签名项

**本票没有执行任何动态验证**：未跑测试、未跑 selftest、未 import runner/checker/helper/observer/recorder、
未动真实 FS/内核/Host/媒体/产品、未跑 R6、**未 capture、未留 pycache** ⇒ **全部动态 NOT_RUN** ⇒ **不是 PASS** ✓。
本轮全部新断言与两处新生产门**未由一次真实运行证实** ⇒ **OPEN**，待 066 L1 grant 实跑 ✓。
**不签 L2 / 阶段 / 业务 PASS** ✓；**未做独立外审** ✓；P064-01 的 CLOSED 结论未由本票改动 ✓。

# §76.Y · post066：纠正新增 CLI 正控的输出断言（交还）

Task `task_3de1b80ae155` / Dispatch `ctx_18f9f710958a` / terminal `term_bed6050028e1966837616c3399e8bab3`。
基线完整 HEAD `bc108eaaca6ecef899a1e5729fe499660c27138b` ✓；**保当前六路径 dirty 修复与 066 失败六件** ✓；
**未 reset/stash/clean、未 Git** ✓；helper/合同/pins/B/旧证据**只读** ✓。
**动态验证全 NOT_RUN** ✓；**不签 L2 / 阶段 / 业务 PASS** ✓。

## 76.Y.1 改了什么（只一处断言块 + 该用例 docstring）

`tests/process/test_delivery_admission.py` 的 `test_a_late_cancel_of_a_no_child_run_is_kept_and_proved`：

- **错**：`assertEqual(status.get("history_problems"), [])` ⇒ CLI 的 status 载荷**只在历史确实坏了时**才输出
  `history_problems`（`tools/run-delivery.py:4689-4693`）⇒ 健康时该键**不存在** ⇒ `.get()` 返回 None ⇒ **必失败**。
  该写法**不是既有合同**（同文件既有健康 CLI 断言只读 code / admission / blocked_reason / pending_audit / state_admission）。
- **正**：`assertNotIn("history_problems", status)`（**明确断言该键不存在**，**不用 `or []` 泛化遮蔽**）+
  `code == 0` + `status == "OK"` + `assertNotIn("state_error", status)` +
  `admission == "BLOCKED"`（**不是 UNKNOWN** ⇒ 新历史门没有把它变成未知）+
  `blocked_reason == "POPEN_FAILED_NO_CHILD"` + `state_admission == "BLOCKED"` + `pending_audit` 为假。
- **保留未删**：真实 NO_CHILD 运行 → 真实晚取消的整条路径，以及请求的 run_id / terminal_event_id /
  terminal_sequence / event_id / owner_task / 数量断言 ✓。
- **未改生产输出迎合错误预期** ✓；**未移除正控** ✓；**生产两源与 handoff 测试一字未动** ✓。

## 76.Y.2 用 066 原件做的静态复核（不执行）

从 066 保留的失败载荷原件解析 status 载荷与 state，**20/20 条**断言与真实报告相符
（status OK、无 history_problems 键、无 state_error 键、admission/state_admission BLOCKED、
blocked_reason POPEN_FAILED_NO_CHILD、pending_audit 假、请求 1 条且 run_id/锚/event/owner 与槽一致、
head 即该事件、无 write_lease 与 pending_event）⇒ 修正后的断言不是新的猜测。

## 76.Y.3 066 失败证据引用（原件保留，未改未覆盖未重跑）

- 失败栈：capture `.txt` SHA256 `51c899f13c1d8fd2171cea4147fa0e096420f7d7ef479899e78abe290766bf04`
  （`Ran 232 tests in 46.614s / FAILED (failures=1)`，失败用例 `test_a_late_cancel_of_a_no_child_run_is_kept_and_proved`）。
- 六件：`.claim.json 92cb2b6f…`、`.cmd.json 43342291…`、`.exit 4355a46b…`、`.inputs.json 5f02a8a6…`、
  `.result.json bbd8b6f7…`、`.txt 51c899f1…`；sidecar `b7f99fb195cb786e15c6879086008c7366dad6485f7e870fe51509dc3d3e7592`；
  owner-claim `dabf1add4f833a6beec3b3f8aff27defb54013652c1be3a20951c8cbb50c2f82`。
- 066 事实：B1 observer exit 2 / inner 1 / outer 1 / waited 1 / CLEAN / metadata_ok false；
  **B2、B3 NOT_RUN**（sidecar、owner-claim、六件全 ABSENT）；跑前跑后 656+8+OWN 漂移均为 0。

## 76.Y.4 静态核查

AST+compile 四文件通过（不落 pycache）✓；未定义名 `[]` ✓；类内重名 `[]` ✓；
测试名对 HEAD removed `[]` ✓；**计数仍 admission 232 / handoff 136** ✓；
生产两源与 handoff 测试 SHA 与 066 grant **完全相同**（未动）✓；本票只改**一条用例 + 两份 OWN** ✓。

## 76.Y.5 六路径 SHA256

见交还正文（同批六路径）✓。

## 76.Y.6 剩下什么与限制

本轮新字节**动态全 NOT_RUN**（未跑测试/selftest、未 import runner/checker/helper/observer/recorder、
未 capture、未 Git）⇒ **不是 PASS** ✓；**B2 尚未跑**，本票**不提前称其通过** ✓；
待 MAIN 发 **067 具名 grant** 后再实跑 B1→B2→B3（旧 066 grant 不用）✓；
旧 065 绿不代新字节，**L2 仍 REQUEST_CHANGES** ✓；不签 L2/阶段/业务 PASS ✓，未做独立外审 ✓。

# §76.Z · post067 集中修复 P067-01 / P067-02 交还

Task `task_e6b980559f70` / Dispatch `ctx_0238cbd3b246` / terminal `term_a161efdc3ca9c4f6314f6125d7f0b12d`。
基线完整 HEAD `6bf523469de3f0c8a13a4ba2b42b36567cab57cd` ✓；branch `agent-driven/main-a-integration` ✓；
**未提交、未 Git** ✓；同批六路径 WRITE_ONLY ✓；helper/合同/pins/observer/recorder/B/旧 capture **只读** ✓。
**动态验证全 NOT_RUN** ✓；**不签 L2 / 阶段 / 业务 PASS** ✓。

## 76.Z.1 P067-01：发布锁内的零下游读取

**改动**：`tools/run-delivery.py`
- `committed_terminal_record(authority, head, event_id, run_id=None, state=None)`（`:4196`）：
  仍只读**一次**严格前缀；**当给出 state 时**，在那**同一条 records** 上先证
  ① 晚取消**双向**关系（`late_cancel_problems`，`:4229`）② **原锚**（`validate_slot_anchor`，`:4233`），
  **再**在同一条 records 里找终态记录 ⇒ **无影子证明、无第二次前缀读** ✓。
- 发布调用点（`:6303`）传 `current` ⇒ 该证明发生在 **promised 六件/sidecar/credential 的 sha256 与 receipt 内容读之前** ✓。
- `commit_event` 的旧状态门（`:1832`）**一字未改** ⇒ **actual append 仍独立重验当时的新前缀** ✓。
- 原证明（终态身份、退出、同锚窗口、产物摘要、receipt epoch）**一行未删** ✓。

## 76.Z.2 P067-02：所有 candidate 的 event id 提交前唯一

`commit_event` 内（`tools/run-delivery.py:1956-1969`）：候选 `event_id` 必须**非空字符串**且**不在旧前缀的真实 ID 集合**内，
否则结构化提交前拒 `CANDIDATE_EVENT_ID_INVALID` / `CANDIDATE_EVENT_ID_DUPLICATE`（not-committed observation）⇒
对**所有 action** 生效、在**任何写字节之前**、**不重试** ✓。
`commit_event` **签名未变** ⇒ **33 处 mock 包装**仍全部透传 ✓。

## 76.Z.3 新增用例（只写测试）

| 用例 | 位置 | 覆盖 |
|---|---|---|
| `test_a_publication_reads_no_artefact_of_a_broken_relation` | admission | **P067-01**：真实 terminal → 合法同锚晚取消 → receipt 已写 → 仅加一个结构合法孤儿项 ⇒ `JOURNAL_HISTORY_UNRESOLVED`；**路径+阶段限定的读探针**证明六件/sidecar/credential 的 sha256 与 receipt 读**次数 0**；无 run-admitted、无 READY、原 terminal/receipt 不改、wait 一次、资源责任保持；finally 还原注入前的 state |
| `test_a_candidate_that_reuses_a_committed_event_id_is_refused` | admission | **P067-02**：真实发布 + 一次真实合法晚取消的 READY 状态；**只**固定 `token_hex(8)`（请求 ID 与锁 nonce 仍真实）⇒ `CANDIDATE_EVENT_ID_DUPLICATE`；state/journal 逐字节不变、无 pending/head 推进/lease、锁真实释放、原包与晚请求仍可验；第二个变体撞**非晚取消**的旧终态 ⇒ 证明是所有事件集合 |

**既有正控与反例全部保留**：admission `:1919`、`:2018`（合法同锚前后）、`:6129`（actual append 晚窗改变）
与 handoff 的全部用例**未删未改语义**；两个既有 `committed_terminal_record` 包装已按新签名**转发 state** ✓。

## 76.Z.4 静态核查

AST+compile 四文件通过（不落 pycache）✓；未定义名 `[]` ✓；类内重名 `[]` ✓；
两端共用 helper **未增未改** ⇒ 仍逐字节相同 ✓；`commit_event` 签名与 HEAD 逐项相同 ✓；
测试名对 HEAD **removed = []** ✓；**admission 234 / handoff 136** ✓；原编号与历史映射未改写 ✓。

## 76.Z.5 六路径 SHA256

见交还正文（同批六路径）✓。

## 76.Z.6 剩下什么与限制

本轮新字节**动态全 NOT_RUN**（未跑测试/selftest、未 import runner/checker/helper/observer/recorder、
未动真实 FS/kernel/Host/media/R6、未 capture、未 Git）⇒ **不是 PASS** ✓；
两个新反例**尚无直接动态证据**，且「首读短路」与「append 晚窗」两个门**必须分别命中** ⇒ **OPEN**，
待 MAIN 发 **068 具名 L1** 后实跑 ✓；旧 067 绿不代新字节，**L2 仍 REQUEST_CHANGES** ✓；
不签 L2/阶段/业务 PASS ✓，未做独立外审 ✓；P064-01 与 P065-01 的已关闭部分未由本票改动 ✓。

# §76.AA · pre068 静态修正交还

Task `task_1a5098061c7b` / Dispatch `ctx_7b6de51e42bf` / terminal `term_3318871ba41fb89a9cd11aeead13af22`。
基线完整 HEAD `6bf523469de3f0c8a13a4ba2b42b36567cab57cd` ✓；**保当前全部修复、未提交** ✓；**未 Git** ✓；
同批六路径 WRITE_ONLY ✓；helper/合同/pins/observer/recorder/B/旧 capture **只读** ✓。
**动态验证全 NOT_RUN** ✓；**不签 L2 / 阶段 / 业务 PASS** ✓。

## 76.AA.1 改了什么（只改测试文件中的两个新用例 + 两份 OWN）

1. **准确的生产模块**：新用例改用真实已导入的 `run_delivery.command_request_cancel`（本 admission 模块**没有** `runner`）⇒
   修掉了那处必 **NameError**（它会被生产的 receipt 异常捕获成 `receipt_error`，测试到不了发布首读）✓。
2. **准确的注入窗口**：注入从「`_write_receipt` 返回前」移到「**首次写后摘要校验（`sha256_file(receipt_path)`）返回原 digest 之后、publication_lock 之前**」⇒
   包装 `sha256_file`：**原函数照常调用**，在该次读返回后注入并**开启发布阶段计数** ⇒
   **首次 digest 校验不跳过**、**原锁身份与真实时序不变**、**不提前改变生产行为** ⇒ 计数为 0 才是真的零下游读取 ✓。
3. **字节级证明**：注入前保存 terminal 原 record、槽锚、receipt 真实 bytes、journal bytes、head；拒后逐项核未改、
   无 run-admitted、无 pending 写、wait 一次；**探针结束后再只读核验**（计数窗口先关）；finally 还原实际注入改变的 state/journal ⇒ 不留不一致 ✓。
4. **探雷线**：若真走到业务读，探针直接抛异常 ⇒ 断言它**从未触发** ⇒ 「全局门在触碰内容读取之前就拒」由测试自身证明 ✓。

## 76.AA.2 **更正**：此前各轮的「未定义名 []」是无效的

当时的 symtable 审计对每个作用域都跳过 `table.get_identifiers()` 里的名字，而那**正是**被引用的名字集合 ⇒
**它从未报出过任何未定义全局**。本票改成真检查（保留模块顶层绑定名与内建名，报告嵌套作用域读到而模块未绑定的全局）⇒
它当场报出本条的 `runner` ⇒ 修正后**四个文件的未定义全局均为 `[]`**（这次有效）⇒
**此前各轮「未定义名 []」的表述作废，以本节为准**；该审计现在**包含 nested helper 的未定义全局** ✓。

## 76.AA.3 静态核查

AST+compile 四文件通过（不落 pycache）✓；**有效的**未定义全局审计 `[]` ✓；类内重名 `[]` ✓；
两端共用 helper 未增未改仍逐字节相同 ✓；`commit_event` 签名与 HEAD 逐项相同（33 处 mock 包装仍透传）✓；
测试名对 HEAD **removed = []** ✓；**admission 234 / handoff 136** ✓；
生产三文件 SHA 与上一轮交还**完全相同**（`bc5c2a91…` / `4177509b…` / `9359a2bd…`）⇒ 本轮**未动生产** ✓。

## 76.AA.4 六路径 SHA256

见交还正文（同批六路径）✓。

## 76.AA.5 剩下什么与限制

本轮新字节**动态全 NOT_RUN** ⇒ **不是 PASS** ✓；两个新反例**尚无直接动态证据**（「零下游读取」与「探雷线未触发」只能由实跑证明）⇒
**OPEN**，待 MAIN 发 **068 具名 L1** 后实跑 ✓；旧 067 绿不代新字节，**L2 仍 REQUEST_CHANGES** ✓；
不签 L2/阶段/业务 PASS ✓，未做独立外审 ✓。

# §76.AB · post068 裁决交还

Task `task_ff0f8c7f5547` / Dispatch `ctx_c5f695bcf67b` / terminal `term_d7bb5279a31bec759822c6c25f7ea1aa`。
基线完整 HEAD `6bf523469de3f0c8a13a4ba2b42b36567cab57cd` ✓；**保四 modified 与 068 失败六件** ✓；**未 Git** ✓。
**动态验证全 NOT_RUN** ✓；**不签 L2 / 阶段 / 业务 PASS** ✓。

## 76.AB.1 唯一生产改动

`tools/run-delivery.py` 的 `committed_terminal_record`（`:4196`）：**移除** `state is not None` 分支里**额外**的
`validate_slot_anchor` 调用与 `SLOT_ANCHOR_UNRESOLVED` 抛出 ⇒ **保留**「同一 `committed_journal_records` 返回的 records
先 `late_cancel_problems(current.kept)` 早拒（`JOURNAL_HISTORY_UNRESOLVED`，`:4241`），之后仍在同一 records 查锚定 terminal」。
**未删任何原锚门**（`commit_event` `:1845`、`stable_authority_snapshot` `:3122`）与任何原校验；
docstring 改准为「请求关系早拒 → 同 prefix 终态定位 → 调用者专用资格/身份 → 业务重读」✓。

## 76.AB.2 五条旧 first-refusal 恢复（**旧用例与旧预期一字未改**）

另一 action / 元数据不合格 → `TERMINAL_NOT_QUALIFIED`（`terminal_publication_problems`，`:6321`）；
缺 terminal / 属另一 run → `TERMINAL_EVENT_CHANGED`（同 prefix 终态定位，`:6312`）；
另一完整身份 → `TERMINAL_NOT_QUALIFIED`（`run_identity_problems`，`:6337`）；
五条**都在业务读取（`:6343` 的六件 sha256 与 `:6349` 的 receipt 内容读）之前** ✓。
新孤儿列表项仍在第 1 步早拒 ⇒ 零下游读取探针仍成立 ✓；P067-02 的 candidate event id 唯一门 `:1956-1969` 一字未动 ✓；
actual append 的晚请求/原锚/同锚窗口复验完整保留 ✓。

## 76.AB.3 静态核查

AST+compile 四文件通过（不落 pycache）✓；**有效的**未定义全局审计 `[]` ✓；类内重名 `[]` ✓；
两端共用 helper 未增未改仍逐字节相同 ✓；`commit_event` 签名与 HEAD 逐项相同（33 处 mock 包装仍透传）✓；
测试名对 HEAD removed `[]` ✓；**admission 234 / handoff 136**（未改任何测试）✓；
checker `4177509b…`、admission `b9a2ee64…`、handoff `9359a2bd…` **与 068 原 SHA 相同** ✓。

## 76.AB.4 六路径 SHA256

见交还正文（同批六路径）✓。

## 76.AB.5 剩下什么与限制

本轮新字节**动态全 NOT_RUN** ⇒ **不是 PASS** ✓；待 MAIN 发 **069 具名 grant** 后实跑 B1→B2→B3（**旧 068 grant 不复用**）✓；
068 的失败原件（六件 + sidecar + owner-claim）原样保留、未重跑未覆盖 ✓，其中 5 处失败的根因与两个新反例通过的证据见 OWN 报告 §76.AE.5；
B2/B3 至今 NOT_RUN，不提前称其通过 ✓；旧 067 绿不代新字节，**L2 仍 REQUEST_CHANGES** ✓；
不签 L2/阶段/业务 PASS ✓，未做独立外审 ✓。

# §76.AC · post069 P069-01 交还

Task `task_3d56723e0fac` / Dispatch `ctx_e9838a0dd80b` / terminal `term_2581bb452d0129fb06e98739d85b0a72`。
基线完整 HEAD `da718d5c6862561608d1d1238df1669bb5d3ab05` ✓；branch `agent-driven/main-a-integration` ✓；
**未 Git** ✓；同批六路径 WRITE_ONLY ✓；helper/合同/pins/observer/recorder/B/旧证据 **只读** ✓。
**动态验证全 NOT_RUN** ✓；**不签 L2 / 阶段 / 业务 PASS** ✓。

## 76.AC.1 改了什么

**生产（`tools/run-delivery.py`，唯一一处）**：新增私有 helper `current_slot_terminal_problems(slot, anchor, terminal_record)`
（`:3066`）⇒ 锚的 event_id 与**实际定位**的 record 同一、锚的序号是**严格整数**且与该 record 的序号**严格同值**、
当前槽的**六身份**（release_sha256/owner_task/generation/run_id/command_id/capture_basename）与该 record 的 detail
**同类型同值**（缺键不当 null、不回填、`slot.phase` 生命周期相位不比、generation 走 `same_fact` 故 `True != 1`）；
调用点 `:6397` 落在 `run_identity_problems`（`:6384`）之后、`verify_promised_artefacts`（`:6402`）与 receipt 内容读（`:6408`）**之前**
⇒ 首拒 `SLOT_ANCHOR_UNRESOLVED` + 逐字段诊断 ⇒ **原五条专用诊断仍先于它** ✓；
**没有**把全量 `validate_slot_anchor` 提前、**没有**另读一份 prefix/terminal、**没有**删 status/actual commit/checker 的原锚门、
**没有**动已 CLOSED 的 candidate 事件 ID 唯一门 ✓。
**checker 与 handoff 无需改 ⇒ 保持原字节** ✓（checker 的 `check_slot_anchor` 已证同一关系）。

**测试（`tests/process/test_delivery_admission.py`）**：新增共用窗口 helper `run_with_a_current_slot_that_is_broken(mutate)`
（真实 terminal → 真实合法同锚晚取消 → 真实 receipt → **正常首次真实 SHA 校验之后、publication_lock 之前**注入；
业务 hash 与 receipt 内容读为 tripwire；finally 还原原 state/journal）与共用断言 helper
`assert_the_publication_refused_the_broken_slot`（实际首拒原因、逐字段文案、探针 0 次、探雷线未触发、注入恰一次、
首次 receipt SHA == producer digest、journal/receipt/terminal record/锚原字节、无 pending/admitted/READY、一次 wait），
以及**八个新用例**：
`test_a_publication_refuses_a_current_slot_that_is_not_the_terminal_of_the_run`（command_id → 新关系）、
`…_with_another_capture`（capture_basename → 新关系）、`…_whose_owner_is_another_owner`（owner_task → 新关系）、
`…_with_another_release`（release_sha256 → 新关系）、`…_whose_generation_is_a_boolean`（严格类型 → 新关系）、
`…_of_another_run`（**外层** RUN_IDENTITY_MISMATCH）、`…_without_its_command`（**schema** STATE_SCHEMA_INVALID）、
`…_whose_anchor_names_another_sequence`（**外层** TERMINAL_ANCHOR_CHANGED；**内层序号比较在本路径被支配**，静态证明、不虚称动态命中）。

## 76.AC.2 静态核查

AST+compile 四文件通过（不落 pycache）✓；**有效的**未定义全局审计 `[]` ✓；类内重名 `[]` ✓；
`commit_event` 签名与 HEAD 逐项相同（33 处包装仍透传）✓；`committed_terminal_record` 签名未变（既有包装仍透传）✓；
两端共用 helper 未增未改仍逐字节相同 ✓；测试名对 HEAD **removed = []** ✓；
**admission 242 / handoff 136** ✓；checker `4177509b…` 与 handoff `9359a2bd…` **与基线相同** ✓。

## 76.AC.3 六路径 SHA256

见交还正文（同批六路径）✓。

## 76.AC.4 剩下什么与限制

本轮新字节**动态全 NOT_RUN** ⇒ **不是 PASS** ✓；待 MAIN 发 **070 具名 grant** 后实跑 B1→B2→B3 ✓；
C 分支的内层序号比较**被外层门支配**，只有静态证明、无动态命中证据 ✓；
已独立 CLOSED 的 candidate 事件 ID 唯一门未由本票改动 ✓；旧 069 绿不代新字节，**L2 仍 REQUEST_CHANGES** ✓；
不签 L2/阶段/业务 PASS ✓，未做独立外审 ✓。

# §76.AD · pre070 静态证据修正交还

Task `task_054eea06a71c` / Dispatch `ctx_19b9c069be6d` / terminal `term_eb16db21c551746b6488facbc137463f`。
基线完整 HEAD `da718d5c6862561608d1d1238df1669bb5d3ab05` ✓；**保四 modified** ✓；**未 Git** ✓；
**WRITE_ONLY** ✓；**动态验证全 NOT_RUN** ✓；**不签 L2 / 阶段 / 业务 PASS** ✓。

## 76.AD.1 改了什么（只改测试文件与两份 OWN）

**证据来源的更正**（MAIN 指出的缺口，成立）：上一轮的 helper 在 `finally` 里先还原 state/journal，
断言 helper 随后从磁盘读 ⇒ 那些「无写入」事实来自**清理后**的原件 ⇒ 受测路径若写错会被 finally 抹掉再让断言变绿。
本票把取证顺序改为：**注入前存原件 → 注入后存变异基线 → cli 返回后、任何恢复之前关闭探针窗口并采集
`after_run_state` / `after_run_journal` / `after_run_receipt`（原始字节）→ finally 恢复 → 断言 helper 分两段**：
① 受测结果**只用 observed 的清理前实际值**（`after_state == injected_state` 逐字节 ⇒ 未写 state、**被有意弄坏的字段仍是坏的**；
`after_journal == original_journal` 逐字节 ⇒ 未写 journal、其 actions 里无 `run-admitted`；
`pending_audit` 假、`write_lease` 空、`committed_head` 未动、`admission != READY`；
`after_run_receipt == preinject_receipt` 逐字节且两者非空；`run-terminal` 恰一条；wait 恰一次；探针 0 次、探雷线未触发）；
② **fixture 一致性**用恢复后的磁盘，并**明确注明它不是**受测路径无写的证据。
⇒ 意外抛出时**先采集再恢复**并原样抛出 ⇒ 不会出现「未采集就靠 restore 后断言」。
⇒ **未改生产预期、未删用例、未改八个新用例的预期**；原两新用例保留（其断言本就在 finally 恢复之前执行）✓。

## 76.AD.2 静态核查

AST+compile 四文件通过（不落 pycache）✓；**有效的**未定义全局审计 `[]` ✓；类内重名 `[]` ✓；
admission 模块 `runner.` 引用 0 处 ✓；新断言 helper 内 `self.state()` / 生产读状态 0 处 ✓；
tripwire 窗口 = 首次真实 SHA 之后 ✓；bytes/text 两层各自使用 ✓；
测试名对 HEAD **removed = []** ✓；**admission 242 / handoff 136** ✓；
**生产两源与 handoff 的 SHA 与 `msg_5eb2609620cf` 交还完全相同**（本轮未动生产）✓。

## 76.AD.3 六路径 SHA256

见交还正文（同批六路径）✓。

## 76.AD.4 剩下什么与限制

本轮新字节**动态全 NOT_RUN** ⇒ **不是 PASS** ✓；待 MAIN 发 **070 具名 grant** 后实跑 B1→B2→B3 ✓；
本票只更正**证据的来源**，生产与旧预期未动 ✓；旧 069 绿不代新字节，**L2 仍 REQUEST_CHANGES** ✓；
不签 L2/阶段/业务 PASS ✓，未做独立外审 ✓。

# §76.AE · post070 P070-01 交还

Task `task_c9efb7edfc98` / Dispatch `ctx_59495cd73464` / terminal `term_29b2984f6b2fee8bda9027ef057d3983`。
基线完整 HEAD `450c2ac601f5c9144687ec5139a29d93d3cd16c5` ✓；**未 Git** ✓；同批六路径 WRITE_ONLY ✓；
helper/合同/pins/observer/recorder/旧证据/B **只读** ✓；**动态验证全 NOT_RUN** ✓；**不签 L2 / 阶段 / 业务 PASS** ✓。

## 76.AE.1 生产改动（两端，文案一字未改）

| # | 位置 | 改动 |
|---|---|---|
| 1 | runner `:4090` / checker `:1051` | `run_identity_problems`：`!=` ⇒ **`not same_fact(...)`** ⇒ **六个 caller 全覆盖**（两端各六处）⇒ 布尔/浮点不再与严格整数「相等」 |
| 2 | runner `:1805`、`:1811` | `commit_event` 重读盘上 existing 后的**同 run**与**代次**比较 ⇒ `same_fact` ⇒ **合法 candidate 不再覆盖盘上坏槽**（`:1845` 的锚门随身份函数变严格） |
| 3 | runner `:3055`/`:4211`/`:4312`、checker `:1801`/`:1666` | 锚门、终态资格门、终态定位的 run_id 比较 ⇒ `same_fact` |
| 4 | runner `:865`/`:937`/`:3536`/`:6329`、checker `:926`/`:1002` | 活槽代次、租约代次、绑定代次（两端各两处）⇒ `same_fact` |

⇒ 缺键与未知 expected 的两条独立诊断**保留**；**未**用 `int()` 正规化损坏证据、**未**从坏槽构造 expected；
**未**动 P069-01 的 `current_slot_terminal_problems`（位置与 068 五条原专用首拒顺序**保留**）；
保 NO_CHILD 精简例外、UNKNOWN 原锚、晚请求双向关系、候选 event ID 唯一、正常严格整数正控与全部旧资格/退出码门；
其余字符串/摘要比较**刻意未改**（理由见 OWN 报告 §76.AH.2）。

## 76.AE.2 新增直接行为测试（本票禁止动态运行）

**handoff（3 个）**：`test_a_published_slot_whose_generation_is_a_boolean_is_refused`、
`test_a_published_slot_whose_generation_is_a_float_is_refused`、
`test_a_published_slot_whose_generation_is_the_same_integer_is_accepted`
—— 真实两槽正控 ⇒ 只改 `state.slot.generation` ⇒ 分别调用**真实 status**、**独立 checker**（读探针证明证据读取 0）、**真实 begin-write**
⇒ 逐入口记录**精确首拒**；严格整数 1 的同夹具**正控**仍全部成功（status READY、checker 可验、begin-write 拿到真实 lease）。

**admission（2 个）**：`test_a_publication_of_a_slot_whose_generation_is_a_boolean_is_refused_at_the_append`、
`test_a_publication_of_a_slot_whose_generation_is_a_float_is_refused_at_the_append`
—— 真实运行、首读与 receipt/epoch 合法通过后，**包装 `run-admitted` 的 `commit_event`**，在调用保存的真实 commit 前
**只**改**盘上** `existing.slot.generation`，candidate 保持合法整数 ⇒ 真实 commit 重读并拒
⇒ 无 pending/staged/admitted/READY、无新租约、无 head/event 推进、原 journal/receipt 保留、wait 恰一次。

**清理前采证**：全部新用例沿用 pre070 的纪律 —— 原件与注入后字节都保留，CLI 返回/异常后**先采**实际 state/journal/receipt/lease/head，
**之后 finally 才恢复**夹具；断言只用这些实际快照；恢复后的文件**只**作 fixture 一致性、不作受测无写的证明；
**注入的坏字段应仍保留在清理前 state**。

## 76.AE.3 静态核查

AST+compile 四文件通过（不落 pycache）✓；**有效的**未定义全局审计 `[]` ✓；类内重名 `[]` ✓；
两端共用 helper 未增未改仍逐字节相同（`run_identity_problems` 与 `same_fact` 相同）✓；`commit_event` 签名未变（33 处包装仍透传）✓；
测试名对 HEAD **removed = []** ✓；**admission 244 / handoff 139** ✓；
128 条历史映射、070 八变体、068 五首拒与其它旧 Gate **未删名、未放宽断言** ✓。

## 76.AE.4 六路径 SHA256

见交还正文（同批六路径）✓。

## 76.AE.5 剩下什么与限制

本轮新字节**动态全 NOT_RUN** ⇒ **不是 PASS** ✓；待 MAIN 发 **071 具名 grant** 后实跑 B1→B2→B3 ✓；
本票只把**同一来源**的身份比较改成严格同类型同值，**未**重构协议、**未**改合同编号、**未**动 P069-01 的位置 ✓；
旧 069 绿不代新字节，**L2 仍 REQUEST_CHANGES** ✓；不签 L2/阶段/业务 PASS ✓，未做独立外审 ✓。

# §76.AF · pre071 静态退回交还

Task `task_8b5440fad622` / Dispatch `ctx_f12fd11ce060` / terminal `term_f96eea9fc3ce116741de4a59e0b7459c`。
基线完整 HEAD `450c2ac601f5c9144687ec5139a29d93d3cd16c5` ✓；**未 Git、未执行、未动态导入、未 capture** ✓；
同批两测试文件 + 两 OWN 改动 ✓；**两生产文件保持 `981cdb19…` / `b7d18ce6…` 原字节** ✓。

## 76.AF.1 五项修正（映射 OWN 报告 §76.AI.0）

1. **晚窗用例改断言实际最早门** `SLOT_IDENTITY_MISMATCH`（同 run 严格比较在锚门之前）+ 其现有 detail（两个 run id + `NOT_COMMITTED`/`NOT_REPLACED`/`NOT_PROVEN` observation）⇒ **不改门顺序/文案迁就测试**；**锚门由 handoff 稳定状态入口承担**，晚窗用例不假称命中更后的门 ✓。
2. **健康 status 的实际合同**：只在 snapshot 有问题时才带 `history_problems` ⇒ 正控改 `assertFalse(status.get("history_problems"))` + `READY` ⇒ 生产 API 未动 ✓。
3. **正控的读取**：健康 checker **真的**读证据 ⇒ 按既有 `test_the_read_probe_sees_the_evidence_of_a_normal_chain` 的口径逐类断言 piece/sidecar/credential/receipt **每类 > 0**；**负控仍零业务读**，探针未挪动 ✓。
4. **receipt 与 journal 证据**：两个入口都补**注入前**与**清理前 after**的 receipt 字节并断言**逐字节相同**（存在性只是附加）；handoff 的 `journal_after_status` / `journal_after_check` / `receipt_after_*` **由收集改为断言**；state/journal 无写、无 lease/head 推进、wait 一次的断言保留 ✓。
5. **语气与复查**：五个用例的 docstring 按**实际合同**改写；OWN 中原先「相同整数继续成功」等语气**更正为静态设计、动态 NOT_RUN**；**我写错的两处断言**（晚窗的最早门、健康 status 的缺键）已写明并修复，不隐藏 ✓。

## 76.AF.2 静态核查

AST+compile 四文件通过（不落 pycache）✓；**有效的**未定义全局审计 `[]` ✓；类内重名 `[]` ✓；
测试名对 HEAD **removed = []** ✓（新增名与上一轮相同、未改名）✓；**admission 244 / handoff 139** ✓；
**生产两文件 `981cdb19…` / `b7d18ce6…` 与交还时原字节相同** ✓。

## 76.AF.3 六路径 SHA256

见交还正文（同批六路径）✓。

## 76.AF.4 剩下什么与限制

本轮新字节**动态全 NOT_RUN** ⇒ **不是 PASS** ✓；**不自行运行 071、不生成 capture**，待 MAIN 静态核完再发具名 grant ✓；
本轮只改**测试与 OWN**，**生产一字未改** ✓；旧 069 绿不代新字节，**L2 仍 REQUEST_CHANGES** ✓；
不签 L2/阶段/业务 PASS ✓，未做独立外审 ✓。

# §77 · P071-01 集中修复交还

Task `task_41d838fdf15a` / Dispatch `ctx_1b24a62e8bfc` / terminal `term_eb47d5b5-6a5f-48a8-a3f1-ecf201b4dc6e`。
基线完整 HEAD `6afdfacb637f61f0e304dbb2dff0c070b9f86d2a` ✓；branch `agent-driven/main-a-integration` ✓；
**未 Git、未执行、未动态导入、未 capture** ✓；六路径白名单内改动 ✓；helper/合同/pins/observer/recorder/全部 B 与旧证据**只读** ✓。
**本轮新增字节动态全 NOT_RUN** ⇒ **不是 PASS** ✓；**不签 L2 / 阶段 / 业务 PASS** ✓；**未做独立外审** ✓。

## 77.1 改了什么（映射 OWN 报告 §77.0-§77.4）

1. **生产（两端，最小、同义）**：新增共享函数 `slot_identity_shape_problems(slot)`（runner 与 checker **逐字节相同**）——
   证**槽自身**六项身份（release 摘要 / owner 名字 / run 标识 / capture 标识 / command 名字 / 代次严格整数且非负），
   规则与措辞**沿用**既有 `run_identity_shape_problems`（唯独不含 phase：槽的相位不是 run 的相位）⇒
   在 `validate_slot_anchor` / `check_slot_anchor` 里**读锚之前**追加这些问题（**既有文案一字未改**）；
   并把锚门的 `if run_id is not None and not same_fact(...)` 改成 `if not same_fact(...)` ⇒ **null 不再跳过已有 run 事实** ✓。
2. **刻意未改**：**不**把形状门提升到 state schema（不打红旧首拒）✓；**不**改既有共享函数 ✓；
   **不**改另两处 `run_id is not None` 守卫（那里的 None 是「不给期望」）✓；
   **不**给 NO_CHILD 的精简 journal 补字段 ✓；**不**把合法历史槽代次强改成当前 binding ✓；
   `capture_directory` / `started_at` / `phase` / `publication` / `terminal` **未**收紧（理由见 OWN §77.3）✓。
3. **测试（新增 21 个，两文件）**：admission **11**（NO_CHILD 真实运行 + 单字段坏槽：代次 true / 1.0 / 负数 / 字符串、run_id null / 空 / 非法标识，
   外加 **2 个正控**：合法形状的 NO_CHILD 槽、跨代重绑保留较旧但严格合法的槽代次）；
   handoff **10**（真实两槽旧包 + 真实后续 NO_CHILD authority 与真实无锚槽：正控证明旧包仍可验且**真的读到**四类证据，
   负控证明全局历史门拒且**业务读取 = 0**）⇒ 详见 OWN §77.4 与 §77.6 的逐项表 ✓。
4. **取证纪律**：所有无写证据在 `finally` 恢复**之前**采集（state / journal / receipt 的注入前与每个入口之后的字节、
   临时文件、lease、pending、head、event 列表）；断言只用实际 observed 快照；恢复只证 fixture 一致性 ✓。
5. **首拒按实际最早门**：`request-cancel` 对 **run_id 变体**的首拒是 `RUN_NOT_FOUND`（更早），对**代次变体**是 `SLOT_ANCHOR_UNRESOLVED` ⇒
   测试**分别**记录，**不**假装命中更后的门 ✓；健康 status **没有** `history_problems` 键（066/071 教训）⇒ 正控用 `assertFalse` ✓。
6. **pre072 退回第 1 项（已修）**：两端锚门的 `terminal is None` 分支原来 `return slot_anchor_absence_problems(...)`
   ⇒ **丢弃**了已收集的 shape 问题（无锚 ≠ 免除自身 shape）⇒ 改为 **`problems.extend(...)` 后 `return problems`**
   ⇒ 无锚诊断一字未改、顺序保持、**不**新造终态、**不**动 UNKNOWN 责任门 ✓；
   其余 early return 逐个审计过，**没有**第二处同类丢弃（表见 OWN §77.3）✓。
7. **pre072 退回第 2 项（已修）**：checker 的**每一个**反例现在都在**恢复前**采真实 state / journal /
   **旧完整包所有 receipt（存在性 + 字节）**，并**实际断言** actual state == 坏基线、actual journal == 原件、
   actual receipts == 原件、无 lease / pending / head 变化；receipt 记成 `(存在?, 字节|None)` 二元组 ⇒
   「没有这个 receipt」与「读不出字节的 receipt」**不混同**；**采证在探针关闭之后**做 ⇒ **采证自身不计入业务读** ✓。
8. **无锚前提（两端）**：一次**真实**运行的**真实预约**被提交而 **recorder 从未被创建** ⇒ 槽 STARTING、
   **无终态锚**、barrier 已释放、journal 只有 `run-starting`；正例证明**合法无锚仍遵守原责任/阻塞语义**，
   反例（只改 `command_id` 为非法类型、**无更早相等门遮蔽**）证明 **shape 问题不会被无锚返回洗掉** ✓。

## 77.2 静态核查

AST + compile 四文件通过（`-I -S -B`，**不落 pycache**）✓；**有效的**未定义全局审计 `[]`（`__file__` 是解释器模块全局）✓，
且审计器**先自证能失败**（对真有未定义名的探针报出 2 处）✓；类内重名 `[]` ✓；
测试名对 HEAD **removed = []** ✓ ⇒ **admission 255 / handoff 149** ✓；
两端共用函数 common 31→**32**、identical 22→**23**（新增函数两端逐字节相同），九个本就不同的函数名单**未变** ✓；
`commit_event` 签名**未变** ⇒ 既有包装仍透传 ✓；
旧 Gate（128 条历史映射、070 八变体、068 五首拒、071 五新增、两种 ID 碰撞、晚请求双向关系/owner、UNKNOWN 原锚、
NO_CHILD 精简与跨代、旧包/非零与 actualappend 晚窗）**未删名、未放宽断言** ✓。

## 77.3 六路径 SHA256

见交还正文（同批六路径）✓。

## 77.4 剩下什么与限制

本轮新字节**动态全 NOT_RUN** ⇒ **不是 PASS** ✓；**不自行运行 072、不生成 capture**，待 MAIN 静态核完再发具名 grant ✓；
本轮**改了生产**（两端各一处新函数 + 锚门一处 null 守卫 + **锚门无锚分支一处合并**），旧 071 绿**不代**新字节 ⇒ **L2 仍 REQUEST_CHANGES** ✓；
**P070-01 的 CLOSED 未回退** ✓；不签 L2/阶段/业务 PASS ✓，未做独立外审 ✓。
本轮同时**更正**了 OWN §77.2 里「全部入口 shape 已证」的**过度静态结论**（无锚分支曾丢问题）⇒ 现按 §77.6 修订 ✓。

# §78 · P072-01 / P072-02 集中修复交还

Task `task_8a88433d80b7` / Dispatch `ctx_137ae05d7b95`（同 Task 的恢复派发；原 Dispatch `ctx_49c110629de8`）。
基线完整 HEAD `1f29815cf6d80a4413d122f2a1ac34ed211cf98e` ✓；branch `agent-driven/main-a-integration` ✓；
**未 Git、未执行、未动态导入、未 capture** ✓；六路径白名单内改动 ✓；
helper / 合同 / pins / observer / recorder / 全部 B 与旧证据**只读** ✓。
**本轮新增字节动态全 NOT_RUN** ⇒ **不是 PASS** ✓；**不签 L2 / 阶段 / 业务 PASS** ✓；**未做独立外审** ✓；
**P071-01 与 P070-01 的 CLOSED 未回退** ✓。

## 78.1 改了什么（映射 OWN 报告 §78.1–§78.6）

1. **生产（两端同义）**：
   - 共享函数 `the_reservation_of`（两端**逐字节相同**）改为**先取该 run id 的最后一条 `run-starting`，再对它取证**
     （command/capture 必须与当前槽一致，否则**返回 None**；**不再**回退去找更老的匹配）✓；
   - 两端锚门各有**一处新增的预约边界块**（**21 行、逐字节相同**）：
     预约不可证 ⇒ `the reservation of the current slot cannot be proved`；
     `reservation_sequence >= anchor_sequence` ⇒
     `the slot terminal anchor does not name a terminal after the reservation of that run` ✓；
   - **有锚分支**从此也调用 `the_reservation_of`（此前只在无锚分支使用）⇒ P072-01 的缺口关闭 ✓。
2. **刻意未改**：journal 写入路径、`run-no-child` 的精简 detail、槽的 generation 与 binding 的关系、
   `late_cancel_target_problems`（晚取消的资格）、无锚语义文案、旧首拒顺序 ⇒ 合法跨代复用、
   重绑保留旧 slot、旧包可核、历史旧晚请求**继续有效** ✓。
3. **测试**：admission **新增 8**（255→263）、handoff **新增 1**（149→150）；对 HEAD **removed = []** ✓；
   另**改写** P072-02 的两个负控 helper（收据基线前移 + 追加后独立采样），**未删名、未放宽断言** ✓。
4. **取证纪律**：所有无写证据在 `finally` 恢复**之前**采集；旧收据在**追加前 / 追加后 / 受测后**三处采样，
   各自**明确存在且可读**，并与追加后的基线互相咬合 ✓。

## 78.2 静态核查

AST + compile 四文件通过（`-I -S -B`，**不落 pycache**）✓；磁盘 **零** bytecode ✓；
**有效的**未定义全局审计（`symtable`，先自证能失败）四文件 **[]** ✓；类内重名 **[]** ✓；
测试名对 HEAD **removed = []** ✓；两端共用函数 common **32** / identical **23**（与 §77 基线相同）✓；
新增预约边界块两端**逐字节相同** ✓；`commit_event` 签名**未变** ⇒ 既有 mock 包装仍透传 ✓；
checker 自检的合成夹具 state 是 `"slot": None` ⇒ **本轮改动对 B3 是 no-op** ✓。

## 78.3 剩下什么与限制

本轮新字节**动态全 NOT_RUN** ⇒ **不是 PASS** ✓；**不自行运行 073、不生成 capture**，待 MAIN 静态核完再发具名 grant ✓；
本轮**改了生产**（共享函数一处 + 两端锚门各一处）⇒ 旧 071 绿**不代**新字节 ⇒ **L2 仍 REQUEST_CHANGES** ✓。
**如实标注的未覆盖边界**（详见 OWN §78.9）：checker 侧跨代顺序用 **B→A→C**（理由：A 先跑会让旧包先被 stage 批准门拒，
违反票面“不用不可验包冒充反例、不得让绑定先拒”）；`run` 入口在 authority 仍 BLOCKED 时首拒是更早的 `ADMISSION_BLOCKED`，
共同门本身由“坏锚 + READY”的另一张前提证明；同 run 跨代的新预约会被更早的 `SLOT_IDENTITY_MISMATCH` 拒 ⇒ 第四张票订另一个 run id ✓。
—— **【本节 checker 跨代一条已被 §79 更正：当时的 B→A→C 前提不可达（槽身份关系门先拒），“完全等价”的说法不成立】** ✓。

## 78.4 六路径 SHA256

见交还正文（同批六路径）✓。

# §79 · pre073 MAIN 静态退回的交还：checker 跨代前提改为实际可达

Task `task_58e48a4355b6` / Dispatch `ctx_f11e31892a00`（继续 P072-01/02 原票）。
基线 HEAD `1f29815cf6d80a4413d122f2a1ac34ed211cf98e` ✓；branch `agent-driven/main-a-integration` ✓；
本轮**只改三条路径**（handoff 测试 + 两份 OWN）✓；**生产两源与 admission 保持本次交还字节** ✓；
**未 Git、未执行、未动态导入、未 capture** ✓ ⇒ **本节新增字节动态全 NOT_RUN** ⇒ **不是 PASS** ✓；
**不签 L2 / 阶段 / 业务 PASS** ✓；**未做独立外审** ✓。

## 79.1 MAIN 的退回成立，已核

退回前 checker 用例的前提是「B 旧包 → A（复用 `chain-run-reused` 的 NO_CHILD）→ C（同 run id 再一次 NO_CHILD）」，
helper 两次都是「直接 rebind → Popen OSError」。**该前提不可达**：A 之后当前槽的 `run_id` 仍是
`chain-run-reused`，C 的 rebind 不换槽，C 的 `run-starting` 在 `commit_event` 的**槽身份关系**
（`tools/run-delivery.py:1799-1819`）处就被拒（`same_run` 成立且 `existing.generation 2 != candidate.generation 3`
⇒ `SLOT_IDENTITY_MISMATCH`）⇒ **C 到不了 `Popen`**，反例达不到旧锚注入点 ✓（MAIN 的诊断成立）。

## 79.2 改了什么

- **前提**：在 A 与 C 之间补一条**真实且不同 run id 的成功桥接运行**
  （`chain-run-bridge` / capture `chain-bridge-001` / `helper0` / `inner_exit=0` /
  `log_text="ADMISSION_HELPER_PASS\n"`，**不是**沿用旧 B 失败的 `inner_exit=1`）；
  桥接由**不可变的 C 票**预先登记（该票订**桥接 + 被复用的 `chain-run-reused`** 两个 allocation，
  各有唯一 capture，并登记 `L3_BRIDGE` / `L3_REUSED` 两个槽），**只写一次、全程不改写** ✓；
  桥接**真的发布并替掉槽**，C 的 `run-starting` 于是是**另一个 run** 的预约 ⇒ 前提真正可达 ✓。
- **断言**：新增/加强了对**桥接真实发布与替槽**、**C.X 真实独立 `run-starting`（capture 不同、event_id 异）**、
  **`run-no-child` 真的提交且晚于该预约**、**桥接夹在两次预约之间**、**C 锚晚于 C.X 预约且异于 A 锚**、
  **旧锚早于 C.X 预约**的显式证明；**旧收据追加前 / 注入前 / 受测后**的逐字节基线与**恢复前无写**断言保留 ✓。
- **未做**：没有手改 slot、没有清空/换 run、没有放宽期望去接受 `SLOT_IDENTITY_MISMATCH`、
  **没有为测试改生产身份约束**（生产两源字节未变）✓。
- **OWN 更正**：§78.9 第 1 条“**完全等价**”的说法**不成立**，已在原处标注 **【本条已被 §79 更正】**
  （原文保留），并在 §79.5 写明真正的原因（**槽身份关系门**）、真正的原因不是“stage 批准门/绑定先拒”，
  以及被误引的用例名（真名是 `test_the_checker_refuses_an_anchor_of_an_older_generation`）✓。
- **静态核同类前提**：新增审计按源码顺序读出每个测试方法真实运行的 run id（并把**互斥分支**识别为一次发生），
  检查每个被重复预约的 run id 之间是否有**另一个 run id 的运行**：
  **NEW 方法无一缺桥接**（`the_reused_run_id_premise` ⇒ `run-b` 桥接 ✓；
  `test_the_checker_refuses_an_anchor_of_an_older_generation` ⇒ `chain-run-bridge` 桥接 ✓）；
  **FROZEN 方法**的 7 处“无桥接”**全部是拒绝用例**（第二次运行本就被更早的门拒，从不构成第二次预约）
  且其 L1 在冻结字节上**是绿的** ⇒ 不是前提缺陷 ✓；既有 **admission 三票有 `run-b` 替槽** ⇒ **不动它** ✓。

## 79.2 计数与名字

handoff **149 → 150**（**新增 1**：`test_the_checker_refuses_an_anchor_of_an_older_generation`，
**名字未删未改**，本轮只改它的前提与断言），对 HEAD **removed = []** ✓；
admission **255 → 263**（新增 8，本轮**未动**）✓；两端共用函数 common **32** / identical **23** 未变 ✓；
`commit_event` 签名未变 ✓；四文件未定义全局 **[]**（审计先自证能失败）✓；磁盘 **零** bytecode ✓。

## 79.3 剩下什么与限制

本节新增字节**动态全 NOT_RUN** ⇒ **不是 PASS** ✓；**不自行运行 073、不生成 capture**，
待 MAIN 静态核完再发具名 grant ✓；**L2 仍 REQUEST_CHANGES** ✓。
**如实标注**：桥接的**资格与发布**在本轮**只经静态推理**，真实的首拒文案、事件数、收据字节、
探针读取数**都还没有被观测过** ⇒ 073 之前一律按 `NOT_RUN` 对待 ✓。

## 79.4 摘要

见交还正文（**三条改动路径 SHA** + **六路径最终摘要**）✓。

# §80 · P073-01 / P073-02 集中修复交还：同次预约证明覆盖无锚历史与发布首读

Task `task_8571f568614b` / Dispatch `ctx_8f2d91837b48`。
基线完整 HEAD `4ae641b207e5900547f0f53b4e20359412f7a948` ✓；branch `agent-driven/main-a-integration` ✓；
开工前工作树**干净**（上批字节已由 MAIN 冻结进 HEAD）✓；六路径白名单内改动 ✓；
**未 Git、未执行、未动态导入、未 capture** ✓ ⇒ **本节新增字节动态全 NOT_RUN** ⇒ **不是 PASS** ✓；
**不签 L2 / 阶段 / 业务 PASS** ✓；**未做独立外审** ✓；**P072 / P071 / P070 的 CLOSED 未回退** ✓。

## 80.1 改了什么（映射 OWN §80.1–§80.8）

1. **生产（两端同义）**：新增**两个共享 helper**（两端**逐字节相同**）——
   `the_reservation_verdict_of`（把预约分成 **proved / mismatched / absent** 三种**不同**义务）
   与 `slot_reservation_problems`（锚必须属于本次预约）；
   `the_reservation_of` 的匹配规则改为**只有一份实现**（对外契约不变：证不出即 `None`，**不回退**到更老的匹配）✓；
   `slot_anchor_absence_problems`（两端）改为**按判定记错**：
   `absent` ⇒ `the current slot has no reservation of its run`（D2：不补锚、不造假终态、不清责任），
   `mismatched` ⇒ `the reservation of the current slot cannot be proved`，
   `proved` ⇒ 只核预约 sequence 严格且落在已证 prefix 内 ✓；
   shape 错、预约错、缺锚错**累计**互不丢弃 ✓。
2. **发布首读（P073-02）**：`committed_terminal_record` **参数签名未变**，只是**结果多返回它自己证过的那条 prefix**；
   发布路径新增**第六道门** `slot_reservation_problems(current_slot, proved_prefix, anchor.sequence)`，
   位置在**原五道专用门之后**、`verify_promised_artefacts` 与**收据内容读之前** ✓；
   **没有**第二次读、**没有**全局 cache、**没有**影子权威 ✓；
   `commit_event` 的**真正 append 仍独立重读再核**（P070 晚窗保护未删）✓。
3. **刻意未改**：旧 reason 一字未改；phase/run phase 分开；精简 NO_CHILD 不补字段；合法历史槽不强等当前 binding；
   068 五首拒、070 八变体、P070 严格代次首拒、两种 ID 碰撞、晚请求双向/owner、UNKNOWN 原锚、
   NO_CHILD 精简/跨代/旧锚/真实 bridge、旧收据追加前后基线、旧包/非零 **全部保留** ✓。
4. **测试**：admission **263 → 269**（新增 6）、handoff **150 → 151**（新增 1），对 HEAD **removed = []** ✓；
   P070 的发布窗口 harness 只**增加可选参数**（`mutate_journal`、`tripwire`，默认保持原行为），
   断言 helper 只**增加可选基准**，**既有 P070 用例一字未改** ✓。

## 80.2 静态核查

四文件 AST + compile 通过（`-I -S -B`，**不落 pycache**）✓；磁盘 **零** bytecode ✓；
**有效的**未定义全局审计（`symtable`，先自证能失败）四文件 **[]** ✓；类内重名 **[]** ✓；
两端共用函数 common **32→34** / identical **23→25**（新增两个逐字节相同的 helper），
九个本就不同的函数名单**未变** ✓；`the_reservation_of` 与 `slot_anchor_absence_problems` 仍**逐字节相同** ✓；
`commit_event` 签名**未变** ⇒ 34 个 commit wrapper 仍透传 ✓；
**`committed_terminal_record` 的 2 个 wrapper 经 AST 审计都是 `return real_record(...)` ⇒ 原样透传**新结果 ✓；
**未新增任何模块级可变状态** ✓。

## 80.3 剩下什么与限制

本节新增字节**动态全 NOT_RUN** ⇒ **不是 PASS** ✓；**不自行运行 074、不生成 capture**，
待 MAIN 静态核完再发具名 grant ✓；**L2 仍 REQUEST_CHANGES** ✓。
**如实标注**：§80.7 的“真实首拒预期”全部是**静态推理**，新用例**从未被观测过**；
旧用例是否仍绿**未由本轮观测** ⇒ 074 之前一律按 `NOT_RUN` 对待 ✓。

**需 MAIN 裁决的一处（OWN §80.10）**：冻结用例
`test_a_slot_without_an_anchor_is_legal_while_its_run_has_not_closed`（P063-01）的三个**手造**形态
用 `seeded_slot` 造了一个**从未被预约**的槽；在新的 D2 规则下它们**多**一条
`the current slot has no reservation of its run`、有效 admission 由 BLOCKED 变 UNKNOWN；
**该用例自身的断言仍全部成立**（仍会通过），但其 docstring 的“the history stays usable”对这三个手造形态**不再准确**。
本轮**按 D2 实现 fail closed**，**没有**单方面改写该冻结用例，也**没有**为它开例外 ⇒ 请 MAIN 裁决 ✓。

## 80.4 摘要

见交还正文（**六路径最终摘要**）✓。

# §81 · pre074 MAIN 裁决的交还：无预约手造槽不是合法例外；旧 P063 正控改用真实前提

Task `task_ecf28288bd1f` / Dispatch `ctx_9f0aaab86777`（继续 P073 原票）。
基线完整 HEAD `4ae641b207e5900547f0f53b4e20359412f7a948` ✓；branch `agent-driven/main-a-integration` ✓；
本轮**只改三条路径**（admission 测试 + 两份 OWN）✓；**两生产源与 handoff 保持刚交回字节、只读** ✓；
**未 Git、未执行、未动态导入、未 capture** ✓ ⇒ **本节新增字节动态全 NOT_RUN** ⇒ **不是 PASS** ✓；
**不签 L2 / 阶段 / 业务 PASS** ✓；**未做独立外审** ✓。

## 81.1 改了什么（映射 OWN §81.1–§81.7）

1. **不为例外放宽生产**：MAIN 裁决 D2 **没有**“手工 seed 无 run-starting 即合法”的例外 ⇒
   `absent` 仍 fail closed；**两生产源字节与上次交回完全相同** ✓。
2. **旧 P063-01 用例同名改写**（名称**未删**）⇒ 改用**可证明的生产前提**
   （真实 `run-starting` 已提交 + 真实 `Popen` RuntimeError ⇒ STARTING / 无终态 / 无锚），
   并把断言**加强**为 `history_problems` **必须为空**（`is None`，不是“不含某条文案”）+
   `admission == BLOCKED` / `blocked_reason == RUN_IN_FLIGHT`（在途责任被保留）+ 不是 READY ✓。
3. **新增两个独立用例**：RUNNING 形态（真实 run + 既有 fake 的 **wait gate** 与线程机制：
   释放 gate、join 线程、owner 恰好 wait 一次、观察期间不改在途 source、**不新起真实进程**）✓；
   “无槽”形态（独立 fixture）✓。**UNKNOWN** 形态**引用**既有真实用例
   `test_an_unsettled_run_with_an_unknown_exit_keeps_the_responsibility`（**不新增、不改写**）✓；
   OWN §81.3 给出**逐 case 映射**，并**不**声称旧用例直接证明了它没有直接覆盖的形态 ✓。
4. **MAIN 的复核更正已就地落到 OWN §80.10**（原文保留并标注）：旧用例在同一 authority 循环，
   第三次 seed 的真实 `commit_event` 会**重读**前次无预约 STARTING 并**先拒 `SLOT_ANCHOR_UNRESOLVED`**，
   **到不了 status 断言** ⇒ 原来的“仍会通过”是**错误的静态推断**，全文**不再**出现该声称 ✓。
5. **全部旧 seed 调用已静态复核**（OWN §81.5）：**确需修的同根因夹具只有 P063-01 那一个**，
   其余四处（RUNNING/UNKNOWN 手造槽两处、直接写盘两处）都因**更早的门**（`RUN_SLOT_BUSY`、
   `UNKNOWN_RESOURCE_HOLLS_RESPONSIBILITY`、`STATE_SCHEMA_INVALID`）而**不受影响** ⇒ **未改** ✓。
6. **无同名预约的反例仍由新增的 P073 用例承担**（`absent` 与 `mismatched` 各有各的用例与诊断）✓；
   **没有**把坏状态伪装成正控，**没有**降级成弱断言 ✓。
7. **第三返回值的完整传递（只读验证）**：`committed_terminal_record` 生产调用点 **1** 处、参数 **5** 个不变、
   解包成 **3** 个；两个 test wrapper 经 AST 审计都是 `return real_record(...)` ⇒ **原样透传** ✓；
   原五专用门顺序与真正 append 的独立重验**未变** ✓。

## 81.2 计数与名字

admission **263 → 271**（新增 **8**：P073 的 6 + 本轮的 2），对 HEAD **removed = []** ✓；
旧名 `test_a_slot_without_an_anchor_is_legal_while_its_run_has_not_closed` **保留**（同名改写）✓；
handoff **未动**（150 ⇒ 150）✓；**两生产源未动** ✓。
本轮新增名：`test_a_running_slot_without_an_anchor_is_legal_while_its_run_has_not_closed`、
`test_an_authority_without_a_slot_has_no_missing_anchor` ✓。

## 81.3 剩下什么与限制

本节新增字节**动态全 NOT_RUN** ⇒ **不是 PASS** ✓；**不自行运行 074、不生成 capture**，
待 MAIN 静态核完再发具名 grant ✓；**L2 仍 REQUEST_CHANGES** ✓。
**如实标注**：本轮对旧用例的改写、RUNNING 用例的线程观察与所有“真实首拒预期”都是**静态**结论：
新用例**从未被观测过**，旧用例是否仍绿**未由本轮观测** ⇒ 074 之前一律按 `NOT_RUN` 对待 ✓。

## 81.4 摘要

见交还正文（**三条允许路径 SHA** + **六路径最终摘要**）✓。

# §82 · P074-01 集中修复交还：在途 phase 与已提交终态锚必须一致

Task `task_ba6ead0f649b` / Dispatch `ctx_00ba458525db`。
基线完整 HEAD `5fc560925f8dd406d94d142980be7a7ff9fb86ee` ✓；branch `agent-driven/main-a-integration` ✓；
开工前工作树**干净** ✓；六路径白名单内改动 ✓；
**未 Git、未执行、未动态导入、未 capture** ✓ ⇒ **本节新增字节动态全 NOT_RUN** ⇒ **不是 PASS** ✓；
**不签 L2 / 阶段 / 业务 PASS** ✓；**未做独立外审** ✓；**此前全部 CLOSED 未回退** ✓。

## 82.1 改了什么（映射 OWN §82.1–§82.7）

1. **生产（两端同义）**：新增**一个共享关系函数** `slot_phase_anchor_problems(slot, record)`（两端**逐字节相同**）——
   **STARTING/RUNNING 的槽不得持有已提交终态的锚**；它只对 **STARTING/RUNNING** 生效，
   **TERMINAL** 照旧持有本次合法锚、**UNKNOWN** 照旧可能持有**已提交但未清理**的终态与它的责任 ✓。
   两端锚门在**同一条已证 prefix** 上调用它（锚的记录被定位、且 event id 相符**之后**）⇒ 无第二次读 ✓。
2. **为什么不是共同 schema 层**（冲突定位）：schema 层会让**状态本身**变成 `STATE_SCHEMA_INVALID`，
   那会成为 status / cancel 的**最早**门并把 status 推到 `state_error` ⇒ 比“最小保持顺序的共同门”更宽；
   锚门保持顺序：状态仍可读、既有专用诊断**不被改写** ✓。
   既有冻结用例不受影响：producer 只在**提交终态**时写锚，那时槽的 phase 是 TERMINAL 或 UNKNOWN
   ⇒ **在途槽从不持有锚** ✓。
3. **没有**新状态、没有新 phase、没有新字段、没有新框架、没有发信号、没有自动恢复；
   UNKNOWN 的任何语义**未动** ✓。
4. **测试**：admission **271 → 274**（新增 **3**）、handoff **151 → 152**（新增 **1**），对 HEAD **removed = []** ✓；
   两个变体都**同时**改 `state.phase` 与 `slot.phase`（它们表达同一事实）⇒ 不落入既有的 phase 一致门 ✓。
5. **正控**：真实 STARTING 无锚的合法 sticky 取消与资源阻塞（§77 冻结用例）、
   真实 RUNNING 无锚（§81 用例）、原 NO_CHILD TERMINAL 同锚 late 取消（冻结用例 + **本轮新增**“不改在途 sticky”断言）、
   真实 UNKNOWN 含未清理终态的责任与不可写（冻结用例）⇒ OWN §82.6 逐条标明哪些是**旧回归的直接证据** ✓；
   **没有**用 seed 无预约的坏状态当正控（pre074 已裁决）✓。

## 82.2 生产入口顺序（本轮坏锚下的真实首拒）

`status` → 只读，`history_problems` 点名矛盾、`admission=UNKNOWN` ✓；
`checker` → `REJECTED_UNSTABLE_AUTHORITY: …` 且**旧业务 0 读** ✓；
**实际 commit 重读** → **`SLOT_ANCHOR_UNRESOLVED`**（staging 之前）✓；
`request-cancel` → 落在 **ordinary** 分支（sticky 位只写进**候选**）⇒ 候选被 commit 重读拒 ⇒ **无** ordinary/late 事件、sticky 位未落盘 ✓；
`begin-write` → **更早**的 `ACTIVE_RUN_BLOCKS_WRITE`（活槽持权）⇒ **不得**据此宣称命中了锚门 ✓（已如实标注）。

## 82.3 计数与名字

admission **271 → 274**（新增 **3**：`test_a_no_child_slot_that_claims_to_be_starting_is_refused`、
`test_a_no_child_slot_that_claims_to_be_running_is_refused`、
`test_a_late_cancel_of_a_no_child_run_does_not_set_the_in_flight_flags`）；
handoff **151 → 152**（新增 **1**：`test_the_checker_refuses_a_no_child_slot_that_claims_to_be_in_flight`）；
对 HEAD **removed = []** ✓；**旧名未删、旧断言未放宽、旧证据未改写** ✓。

## 82.4 静态核查

四文件 AST + compile 通过（`-I -S -B`，**不落 pycache**）✓；磁盘 **零** bytecode ✓；
**有效的**未定义全局审计（`symtable`，先自证能失败）四文件 **[]** ✓；类内重名 **[]** ✓；
两端共用函数 common **34 → 35** / identical **25 → 26**（新增 `slot_phase_anchor_problems` **逐字节相同**），
九个本就不同的函数名单**未变** ✓；新门的**调用点**两端**逐字节相同**（11 行切片比较）✓；
`commit_event` 签名**未变** ✓；**发布路径的五道专用门顺序未变**（新门只在锚门内）✓。

## 82.5 剩下什么与限制

本节新增字节**动态全 NOT_RUN** ⇒ **不是 PASS** ✓；**不自行运行 075、不生成 capture**，
待 MAIN 静态核完再发具名 grant ✓；**L2 仍 REQUEST_CHANGES** ✓。
**如实标注**：§82.2 的“真实首拒预期”与新增用例的每一条断言都是**静态**结论：
新用例**从未被观测过**，既有 271/151 是否仍绿**未由本轮观测** ⇒ 075 之前一律按 `NOT_RUN` 对待 ✓。

## 82.6 摘要

见交还正文（**六路径最终摘要**）✓。

# §83 · P075-01 / P075-02 集中修复交还：本次预约区间的矛盾终态与 UNKNOWN 资源关系

Task `task_e78abe137888` / Dispatch `ctx_da157bd0303c`。
基线完整 HEAD `f603ade0319c3ec1962d9e68cb2ffcd913b61c5c` ✓；branch `agent-driven/main-a-integration` ✓；
开工前工作树**干净** ✓；六路径白名单内改动 ✓；
**未 Git、未执行、未动态导入、未 capture** ✓ ⇒ **本节新增字节动态全 NOT_RUN** ⇒ **不是 PASS** ✓；
**不签 L2 / 阶段 / 业务 PASS** ✓；**未做独立外审** ✓；**P074-01 与此前 CLOSED 未回退** ✓。

## 83.1 改了什么（映射 OWN §83.1–§83.7）

1. **P075-01（两端同义）**：无锚分支的**候选终态选择**改为**先由 run_id + 本次已证预约区间**确定**本次候选**，
   **再**校验身份 ⇒ 区间内同名详细终态的 identity 不符**累积**明确问题
   （如 `the command_id of the terminal of that run does not match the run`）**不再**被 `continue` 洗成仍在途；
   身份**完全匹配**的已提交终态仍保**原 missing anchor** 诊断 ✓；
   区间外旧代、不同 run、真正无终态、精简 NO_CHILD **保原语义** ✓；
   预约不可证仍**先**由 P073 拒绝，**不从终态回推**预约，**没有**新读、**没有**补假锚/终态 ✓。
2. **P075-02（两端同义）**：`slot_phase_anchor_problems` 现在也判 **UNKNOWN**：
   带**真实已证锚**的 UNKNOWN 槽必须与**它所锚的**终态**资源证据相符**（`same_fact`）
   且该资源**确为未清**（新共享常量 `UNSETTLED_RESOURCES = ("DIRTY", "UNKNOWN")`）⇒
   CLEAN / NO_CHILD 的终态**不能**被当成“保留责任” ✓；
   P074-01 的 STARTING/RUNNING 拒绝**原样保留** ✓；
   合法**无锚** UNKNOWN 的责任来源、真正 DIRTY/UNKNOWN 终态锚、合法 TERMINAL/NONE/NO_CHILD/CLEAN **保原语义** ✓；
   **没有**发信号、**没有**清责任、**没有**自动恢复 ✓。
3. **测试**：admission **274 → 278**（新增 **4**）、handoff **152 → 154**（新增 **2**），对 HEAD **removed = []** ✓；
   两个反例的 journal 都**连续**、序号与 head 不变，只有**一个 detail 字段**被改 ✓（没有用不连续/缺字段的 journal 冒充反例）。
4. **正控**：沿用真实 mock helper 并在 OWN §83.6 逐条标明哪些是**旧回归的直接证据** ✓；
   **没有**用 seed 无预约的坏状态当健康正控（pre074 已裁决）✓。

## 83.2 静态复核交还

- **phase × anchor × 本次终态资源**关系表与**无锚候选选择顺序**：OWN §83.3 / §83.1 ✓；
- **所有 existing helper 的早返回 / continue 是否吞掉已知错误**：OWN §83.4 逐条列出 ⇒
  本轮把候选矛盾**累积**进无锚分支（P075-01 的洞已闭），其余早返回**既有行为未改** ✓；
- 两端被改的共享函数（`slot_phase_anchor_problems` 44 行、`slot_anchor_absence_problems` 88 行）
  **逐字节相同** ✓；新常量两端相同 ✓；common **35** / identical **26** 未变 ✓；
  `commit_event` 签名**未变**（37 个 wrapper 不受影响）✓；**发布路径的五道专用门顺序未变** ✓；
- 四文件 compile 通过（`-I -S -B`，**不落 pycache**）✓；磁盘 **零** bytecode ✓；
  `symtable` 未定义全局四文件 **[]**（审计先自证能失败）✓；类内重名 **[]** ✓。

## 83.3 计数与名字

admission **274 → 278**（新增 **4**：`test_a_contradictory_terminal_of_this_run_is_not_a_run_in_flight`、
`test_an_unknown_slot_that_holds_a_settled_terminal_is_refused`、
`test_an_unknown_slot_that_holds_a_clean_terminal_is_refused`、
`test_an_unknown_slot_of_an_unsettled_resource_keeps_its_responsibility`）；
handoff **152 → 154**（新增 **2**：`test_the_checker_refuses_a_contradictory_terminal_of_the_current_run`、
`test_the_checker_refuses_an_unknown_slot_that_holds_a_settled_terminal`）；
对 HEAD **removed = []** ✓；**旧名未删、旧断言未放宽、旧证据未改写** ✓。

## 83.4 剩下什么与限制

本节新增字节**动态全 NOT_RUN** ⇒ **不是 PASS** ✓；**不自行运行 076、不生成 capture**，
待 MAIN 静态核完再发具名 grant ✓；**L2 仍 REQUEST_CHANGES** ✓。
**如实标注**：§83.5 的“真实首拒预期”与每一条新断言都只是**静态**结论：新用例**从未被观测过**，
既有 274/152 是否仍绿**未由本轮观测** ⇒ 076 之前一律按 `NOT_RUN` 对待 ✓。
**如实标注（既有边界，未改）**：锚**不是对象 / 不完整 / 序号未提交**时锚门**既有**的早返回不判预约诊断；
**如实标注**：本轮坏锚下 `run` / `rebind` / `request-cancel` 的**更早**门**不得**被说成动态命中了锚关系门 ✓。

## 83.5 摘要

见交还正文（**六路径最终摘要**）✓。

# §84 · MAIN 静态复核补正的交还：P075 六路径 WRITE_ONLY

Task `task_18e377f039a9` / Dispatch `ctx_c86f055b25ef`（继续 P075-01/02 原票）。
基线完整 HEAD `f603ade0319c3ec1962d9e68cb2ffcd913b61c5c` ✓；branch `agent-driven/main-a-integration` ✓；
六路径脏改动**全部是我上一票的交付**并**保留** ✓；
**未运行测试、未动态导入、未 capture、未做 Git 变更** ✓ ⇒ **动态全 NOT_RUN** ⇒ **不是 PASS** ✓；
**不签 L2 / 阶段 / 业务 PASS** ✓；**未做独立外审** ✓；**保护输入 / 旧证据 / B 文档未改** ✓。
**本票不是 076 的运行授权** ✓。

## 84.1 MAIN 抓到的三项：**全部成立**，已按最小改动修全

1. **拼写**：新正控期待 `UNKNOWN_RESOURCE_HOLLS_RESPONSIBILITY`，生产真实码是
   `UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY`（`run-delivery.py:5113` 等）⇒ **只改测试的期望字符串**，
   **生产错误码一字未动** ✓。
2. **helper 的 `terminal=None` 语义**：handoff 的 `the_current_slot_claims_the_phase_of(phase, terminal=None)`
   内 `if terminal is not None` ⇒ 调用 `terminal=None` 时**不移除锚** ⇒ 那个反例的前提**未成立**。
   改为**独立的 `remove_terminal=False` 开关**（“未提供”与“显式移除”不再共用一个值），
   调用处用 `remove_terminal=True`，并**在调用后直接断言** `slot.terminal is None`、
   `state.phase == "RUNNING"`、`slot.phase == "RUNNING"`；**UNKNOWN 用例不动锚**且**直接断言锚仍在**、
   两处 phase 都是 UNKNOWN ✓。
3. **journal 基线**：矛盾终态那个 checker 测试改了 journal 却把 `original_journal` 传给
   `assert_the_refused_check_wrote_nothing` ⇒ 被测路径**不该写** ⇒ actual 的 journal **就是**注入后的那份
   ⇒ 基线改为**注入后的 `broken_journal`**，`finally` 仍只恢复原始文件，并**直接断言注入确有变化**
   （`broken_journal != original_journal`）；旧 receipt **追加前后存在且同字节**的断言**保留** ✓。

## 84.2 同根因的**自审**发现（一次修全）

逐条静态复查新六条用例的 fixture 参数、错误码、注入基线、首拒预期与正控可达性后，
**又发现一项同类错误**：`test_an_unknown_slot_that_holds_a_settled_terminal_is_refused`
期待 request-cancel 的 reason 是 `SLOT_ANCHOR_UNRESOLVED`，但该槽的 phase 是 **UNKNOWN**
⇒ `command_request_cancel` 的 **UNKNOWN 早门**（`run-delivery.py:5103`）**先**拒
⇒ 真实 reason 是 `UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY`，**锚关系门根本没被动态命中**
⇒ 期望改为真实 reason，并在断言旁**明写**这是更早的门、不是锚关系门的证据 ✓。

其余五项经复核**无需改动**：`inner_exit=7` 与 ticket 的 `expected_inner_exit=0` 不同 ⇒ 生产记
`inner_exit_mismatch` ⇒ `metadata_ok=false`、槽 TERMINAL / resource CLEAN / publication NONE /
**无 run-admitted** ✓；P075-01 的 request-cancel 落在 ordinary 分支 ⇒ `SLOT_ANCHOR_UNRESOLVED` ✓；
checker 侧 ⇒ `REJECTED_UNSTABLE_AUTHORITY` ✓；真正未清 DIRTY 的 UNKNOWN 正控因终态 resource DIRTY
∈ `UNSETTLED_RESOURCES` 且槽的 resource 与终态相等 ⇒ 新规则**不触发** ✓。

## 84.3 计数、保留的旧名与静态结论

admission **274 → 278**（新增 **4**）、handoff **152 → 154**（新增 **2**），对 HEAD **removed = []** ✓；
**旧名未删、旧断言未放宽、旧证据未改写** ✓；
**生产两源字节未动**（`230754f1…` / `9e05cabc…`）——本轮**不需要**生产改动 ✓；
AST + compile 四文件通过（**不落 pycache**）✓；磁盘 **零** bytecode ✓；
`symtable` 未定义全局四文件 **[]**（**先自证能失败**）✓；类内重名 **[]** ✓；
两端共用函数 common **35** / identical **26** 未变 ✓；`commit_event` 签名**未变**（37 个 wrapper 不受影响）✓。

## 84.4 如实说明

上一节的“逐条静态已核”**不能**冒充本次的运行证据：§83 的静态复核**没有**抓到本节这四项
（三项由 MAIN 的静态复核抓到、第四项由本轮自审抓到）⇒ **静态复核本身也会漏**，
**任何“已核”都不等于“已跑”**；本票**没有**运行任何测试，§84 的四项修正同样**未经运行验证**
⇒ 全部动态 **NOT_RUN** ✓。

## 84.5 摘要

见交还正文（**六路径最终摘要**）✓。

# §85 · MAIN 静态复核补正（076 失败之后）的交还：最小测试修正

Task `task_bfc7273c0083` / Dispatch `ctx_ed899728f873`（继续 P075-01/02 原票）。
基线完整 HEAD `f603ade0319c3ec1962d9e68cb2ffcd913b61c5c` ✓；branch `agent-driven/main-a-integration` ✓；
六路径脏修复与 **12 个 076 捕获全部保留** ✓；
**未运行测试、未动态导入、未 capture、未做 Git 变更** ✓ ⇒ **动态全 NOT_RUN** ⇒ **不是 PASS** ✓；
**不签 L2 / 业务 / 阶段 PASS** ✓；**未做独立外审** ✓；
**生产两源、admission、保护输入、合同、observer、recorder、旧证据、B 文档全部未改** ✓。

## 85.1 MAIN 抓到的三项：**全部成立**，已按最小改动修全（**只改 handoff 测试**）

1. **整条 journal 的 `admitted == []`** ⇒ 断言**限定到受测 run** `chain-run-unqualified` ✓；
   并核选出的详细 terminal **恰一条**、其 `run_id` / `capture_basename`（`chain-unqualified-001`）/
   `command_id`（`helper0`）**符合本次 allocation**、其 `event_id` 与 `sequence` **与当前 slot 的真实 anchor 对应** ✓；
   **旧两槽包的合法记录保留并被明确断言**（各恰一条 `run-admitted`、各恰一条 `run-terminal`，
   **不弱化为“至少一条”**）✓。
2. **“第一条 `run-terminal` 即改”** ⇒ 改为**先选本次 run 的真实终态**（当前 slot 的 `run_id` 或显式参数）✓：
   必须**恰一条** ✓、必须**就是当前 slot 所锚的那条终态**（`event_id` 与 `sequence` 相等）✓、
   必须**在该 run 的预约之后** ✓；只改**该条** `detail.command_id`（按 `event_id` 定位，`changed == 1`）✓。
3. **坏 journal 基线** ⇒ 已在上一票（§84）修正，本轮**复核仍在位**并**加强**：注入前后记录**条数相等**、
   **有且仅有一条**记录不同、其余每条的 `sequence` / `event_id` / `previous_head` **逐条相等**且**整条逐字相等**
   （旧两个 run 的全部记录因此**逐字节保持**）✓、被改那条的 `run_id` 是受测 run 且 `command_id` 确已改变 ✓、
   **除 `command_id` 外该 detail 其余字段相等** ✓、注入后 prefix 的序号仍 **1..N 连续** ✓、**authority 的 head 未动** ✓。

## 85.2 我上一轮 worker_done 的**不准确陈述**（据实更正）

我上一轮写过“同 helper 里还有第二条同样未限定的 `assertEqual(len(terminals) == 1, …)`”。
**按真实源码更正**：handoff 的 `run_a_never_qualified_run`（`9672`–`9717`）**只有**那一条 `admitted` 断言，
**并没有** `len(terminals) == 1`；那条在 **admission** 的 `run_that_never_qualified`（`13547`–`13553`）
⇒ 我上一轮**引用了不存在的代码**，在此更正 ✓（结论不变：该 helper 在 handoff 场景下的
`admitted == []` 断言**必然失败**，076 B2 的失败点就是它 ✓）。

## 85.3 第 4 项：admission 对应 helper 的**同步核**（**安全 ⇒ 字节不动**）

admission 的每个测试方法有**全新**的 `setUp`（新 tmpdir ⇒ 新 authority ⇒ 新 journal），
且 `run_that_never_qualified()` 是**第一个**触碰 authority 的动作（`13631` / `13790`）
⇒ 其 journal **只含该 run 的记录** ⇒ `admitted == []` 与 `len(terminals) == 1` **恒真** ✓；
其 `the_terminal_of_the_run_claims_another_command()` 的“第一条 `run-terminal`”**就是**本次 run 的终态 ✓
⇒ 两个 admission helper **安全**、**字节保持不动** ✓（本轮也未在允许路径内）✓。
handoff 的同名 helper 必须改，是因为它的 journal 里**还有旧两槽包的两个已发布 run** ✓。

## 85.4 第 5 项：新测试的逐项复核（只读）

`actual` 在 `finally` **之前**采集 ✓；坏 journal 基线（矛盾终态用例用注入后的 `broken_journal`、
UNKNOWN 用例不改 journal 故用 `original_journal`）✓；旧 receipt **追加前后存在且同字节**并与
`original_receipts` 逐条相等 ✓（UNKNOWN 用例另验新 NO_CHILD 的 `(False, None)`）✓；
四类正控读 **> 0**（`evidence_categories` 恒返回四类 ⇒ 逐类断言 ≥1）✓；拒绝后 **0** 业务读 ✓。

## 85.5 076 的动态结果（如实，**不**宣称 checker 反例已被证明）

**B1**（admission）exit **0**、`Ran 278 tests` / **OK**（本批四条新 admission 用例全部通过）✓；
**B2**（handoff）exit **1**、`Ran 154 tests` / **FAILED (failures=1)** —— 唯一失败是我自己新写的
`test_the_checker_refuses_a_contradictory_terminal_of_the_current_run`，失败点是 `run_a_never_qualified_run`
的 `assertEqual(admitted, [], …)`（整条 journal 的断言被旧两槽包的两个合法 admitted 击败）
⇒ **测试侧前提/断言范围缺陷，不是生产行为问题**（同批其余新 handoff 用例**均通过**）✓；
**B3 未执行**（按 grant 在首个非零后停止）⇒ **本批在 checker 侧没有新的动态证据** ✓
⇒ **不得**宣称本批的 checker 反例已被证明 ✓。本票**没有**重新运行任何东西，新运行须待 **077** 的具名 grant ✓。

## 85.6 计数、保留的旧名与静态结论

admission **274 → 278**（新增 4）、handoff **152 → 154**（新增 2），对 HEAD **removed = []** ✓；
**旧名未删、旧断言未放宽、旧证据未改写** ✓；本轮**只**改 handoff 测试（**生产两源与 admission 字节未动**）✓；
四文件 AST+compile 通过（**不落 pycache**）✓、磁盘 **零** bytecode ✓、
`symtable` 递归未定义 global 四文件 **[]**（**先自证能失败**）✓、类内重名 **[]** ✓、
两端共用函数 common **35** / identical **26** 未变 ✓、`commit_event` 签名**未变**（37 个 wrapper 不受影响）✓；
076 的 **12 个捕获**与 076 唯一根的 **4** 件**原样保留** ✓；git 仍 6 modified + 12 untracked + index 空 ✓。

## 85.7 摘要

见交还正文（**六路径最终摘要**）✓。

# §86 · P077 集中闭合的交还：已证历史与当前 authority 的关系

Task `task_a1926c18597f` / Dispatch `ctx_3abaf2c93176`（继续 P075 原票；中途一次**普通服务器错误**后同窗口续做，
非新运行许可；MAIN 已保存当时的三路径 dirty diff 与摘要，本轮**未** reset、**未**覆盖已落盘改动）。
基线完整 HEAD `9739e2da8e34974c2f236e02988be32d1ed71762` ✓；branch `agent-driven/main-a-integration` ✓；
开工前工作树**干净** ✓；六路径白名单内改动 ✓；
**未 Git 变更 / 未执行 / 未动态导入 / 未 capture** ✓ ⇒ **动态全 NOT_RUN** ⇒ **不是 PASS** ✓；
**不签 L2 / 业务 / 阶段 PASS** ✓；**未做独立外审** ✓；
**137 条历史映射 / 原 109 编号 / 旧 Gate 全部保留** ✓；**P075 与 P074 的 CLOSED 未回退** ✓。

## 86.1 集中的**单一关系校验**（两端共享，逐字节相同）

新增**两个**共享函数（两端**逐字节相同** ✓）：`the_terminal_was_published(terminal, records)` 与
`authority_history_problems(state, records)` —— 后者在**当前 authority** 与**它自己那份已证 prefix** 之间
判定**四条关系**：**R1** 未清终态（资源 ∈ {DIRTY, UNKNOWN}）的责任必须由**自己的槽**保持；
**R2** READY 必须有**当前绑定与历史支持**（当前槽的那次终态**真的被发布**）；
**R3** 未清资源从未发布（UNKNOWN 槽的 publication 必须是 NONE）；
**R4** 未决原因不得被清空（UNKNOWN 必须带非空 reason）。
由两端的**共同历史门**调用（runner 的 `validate_slot_anchor` = commit 独立重读 + status 共用；
checker 的 `check_slot_anchor` = 全局历史门）⇒ **没有**新状态机、**没有**第二 authority、**没有**缓存、
**没有**额外 prefix ✓；R3/R4 是**状态**关系且**不限于有锚分支** ✓。

## 86.2 三个 finding 的逐项实现

- **P077-01（BLOCKER）**：真实 DIRTY 终态 ⇒ 只把顶层 phase 改 TERMINAL、slot 改 null ⇒ **R1** 拒绝 ⇒
  status 点名、**真实 begin-write** 拒（无租约/无事件/binding/head/pending 不变）、
  **真实更高代 rebind** 拒（binding/代次/事件/head 不变）、checker 有旧两槽包时**全局拒且业务 0 读** ✓。
  责任**不从 absence 推“已清理”** ✓。
- **P077-02（MAJOR）**：同票真实 **NO_CHILD** 与真实 **CLEAN/NONE 资格失败** 两个前提，只改 admission→READY ⇒
  **R2** 拒绝 ⇒ status **不报 READY**；同票**第二个合法未用 allocation**（`direct-fail`/`run-b`/`capture-b`）
  的**真实 run** 被拒 ⇒ **不追加 reservation、不 Popen**（`fake.calls` 不变）、journal/head/authority 无副作用 ✓；
  checker 旧包**业务 0 读** ✓。**不是**只校枚举或 `blocked_reason** ✓；**不把旧票失败当永久封锁** ✓。
- **P077-03（MAJOR）**：真实 DIRTY/UNKNOWN 正控上两个**独立单字段**变体（`slot.publication` NONE→BLOCKED；
  `state.blocked_reason` 非空→null）⇒ **R3 / R4** 在**共同状态/历史关系**里拒绝 ⇒ status 给**结构化 history 问题**、
  checker **业务 0 读**、坏基线**无写** ✓。

## 86.3 兼容与顺序

原五道终态专用首拒、**同一次 prefix 的预约证明 → 产物 → actualappend 独立重读**的先后**一字未动** ✓；
新关系只在共同历史门内追加、**不改任何旧 reason** ✓；`commit_event` 签名**未变** ⇒ 37 个 wrapper 仍透传 ✓；
合法初始空槽、合法写入闭合空槽、真正带槽 DIRTY/UNKNOWN 的旧包可读、更高代显式健康 rebind 携带旧 NONE 失败槽、
真正 PENDING/BLOCKED 发布、合法无锚 UNKNOWN **全部保留** ✓（映射见 OWN §86.5）✓。

## 86.4 计数、保留的旧名与静态结论

admission **278 → 283**（新增 **5**）、handoff **154 → 157**（新增 **3**），对 HEAD **removed = []** ✓；
**旧名未删、旧断言未放宽、旧证据未改写** ✓；
四文件 AST + compile 通过（**不落 pycache**）✓、磁盘 **零** bytecode ✓、
`symtable` 递归未定义 global 四文件 **[]**（**先自证能失败**）✓、类内重名 **[]** ✓、
两端共用函数 common **35 → 37** / identical **26 → 28**（新增两个 helper **逐字节相同**）✓、
`commit_event` 签名**未变** ✓、发布路径五道专用门顺序**未动** ✓。

## 86.5 剩下什么与限制

本节新增字节**动态全 NOT_RUN** ⇒ **不是 PASS** ✓；**不自行运行 078、不生成 capture**，
待 MAIN 静态核完再发具名 grant ✓；**L2 仍 REQUEST_CHANGES** ✓。
**如实标注**：本节全部“真实首拒预期”与每一条新断言都是**静态**结论：新用例**从未被观测过**，
既有 278/154 是否仍绿**未由本轮观测** ⇒ 078 之前一律按 `NOT_RUN` 对待 ✓；
**静态复核仍会漏**（076 那条失败与 078 的新前提都说明这一点）✓。

## 86.6 摘要

见交还正文（**六路径最终摘要**）✓。

# §87 · P077 MAIN 静态补正的交还：仅测试与 OWN

Task `task_dc669a0b784b` / Dispatch `ctx_4377dd0da4b8`（继续原 P077 票）。
基线完整 HEAD `9739e2da8e34974c2f236e02988be32d1ed71762` ✓；branch `agent-driven/main-a-integration` ✓；
六路径 dirty 全部保留，本轮**只改两测试文件与两 OWN** ✓；
**生产两源保持现交付字节不动**（`b90cc98e…` / `2753f6b3…`）⇒ **未报告生产缺陷** ✓；
**未 Git 变更 / 未执行 / 未动态导入 / 未 capture** ✓ ⇒ **动态全 NOT_RUN** ⇒ **不是 PASS** ✓；
**不签 L2 / 业务 / 阶段 PASS** ✓；**未做独立外审** ✓；**旧证据与旧测试名全保留** ✓；**078 尚未授权** ✓。

## 87.1 MAIN 的三项：全部成立，已修

1. **3 处 reason 拼写**（admission:13909、14021，handoff:10268）：`UNKNOWN_RESOURCE_HOLLS_RESPONSIBILITY`
   → **`UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY`** ⇒ **只改测试**，**生产码一字未动** ✓；
   静态全文核：两测试与两生产源**已无** `HOLLS` ✓（剩下的只在**旧捕获** `proc0-l1-admission-053.txt` ——
   那是**历史证据**，记录着当年这个 bug，**不得改写** ✓ —— 与本批 OWN 里对该历史错误的**明示引用** ✓）。
2. **两条 READY 负控的整条 actions 断言**：前置 run-a 的真实 `run-starting` 必然在 journal 里 ⇒ 原断言**必然失败**
   ⇒ 改为**按受测 run 限定**：拒绝**前**证 `run-b` **原本无任何记录**、拒绝**后**证 `run-b` **无新增 run-starting**
   且 **run-a 的预约与终态逐条不变**；**拒后整个 journal 字节不变**与**Popen 计数不变**的断言**保留** ✓；
   **没有**删除前置合法记录，**没有**弱化“无副作用”断言 ✓。
3. **静态复查**（见 OWN §87.2）：全部新增测试的“有无历史”断言**已按实际 run/allocation 限定**（除第 2 项那两处，
   已修；**没有第二处同根因**）✓；实际早门 reason 逐条核过（**没有**把 UNKNOWN 早门冒充锚门）✓；
   新 helper 的 fake / Popen 参数与既有夹具**同款**（DIRTY 前提逐字复用冻结用例的 `exit_text` + scan 返回值）✓。

## 87.2 两个正控的**旧实际测试映射**（本批**未**新增实跑）

更高代**显式健康 rebind** 携带旧 NONE 失败槽并随后合法运行 ⇒ 映射到**冻结**用例
`test_a_run_id_that_an_older_no_child_used_may_run_again_in_a_later_generation`；
正常**空槽写闭合** ⇒ 映射到**冻结**用例 `test_proc0_05_the_write_lease_identity_is_enforced`；
合法**初始**空槽 ⇒ 全新 authority 的既有用例；真正带槽 DIRTY/UNKNOWN 且旧包可读 ⇒ 本批 H1 的**健康段** +
冻结的 `test_an_unsettled_run_with_an_unknown_exit_keeps_the_responsibility`。
⇒ 措辞上只写“**映射到既有冻结用例**”，**不写**“本批实跑证明仍成立” ✓。

## 87.3 P077-03 在 checker 侧：已补**直接变体**

checker 侧原先**只有** publication 的直接负控、空 reason **只有** admission 侧 ⇒ 本轮**补了**
`test_the_checker_refuses_an_unknown_slot_without_a_reason`（真实 DIRTY 前提 → **只**清 `state.blocked_reason`
⇒ checker 全局拒 + 点名 **R4** + **旧业务 0 读** + 坏基线无写）⇒ 现在 checker 侧两个单字段**各有**一个**直接**用例 ✓
（且都**未实跑** ✓）。

## 87.4 R1 的**依赖边界**（如实记录）

R1 取 prefix 的**最后一条**终态，它的正确性**依赖**一条关于**当前生产实现**的**静态假设**：一条 authority 一旦有了一个
**资源未清**的 run，**生产入口就不会再让它有后继 run**（`slot_is_unknown` 挡住 rebind/run/begin-write，且未清责任
**不可被清除**）。⇒ 那**只是当前实现的静态性质**，**不是**对**任意被损坏的 journal** 已成立的**证明**：
若 journal 被损坏成“未清终态之后还有一条别的已结算终态”，R1 会看最后那一条（已结算 ⇒ R1 不成立），
而那条未清 run 的责任**也许**已不在当前槽里 ⇒ **该形状本轮既未证明也未处理**；
本轮**没有**为此新增平台能力、新增自定义安全要求或改动合同 ✓ ⇒ 若 MAIN 认为该形状必须封住，那是**另一次**范围决定 ✓。

## 87.5 计数、保留的旧名与静态结论

admission **278 → 283**（新增 **5**）、handoff **154 → 158**（新增 **4**：原 3 + 本轮补的 checker 空 reason 直接变体），
对 HEAD **removed = []** ✓；**旧名未删、旧断言未放宽、旧证据未改写** ✓；**生产两源字节未动** ✓；
四文件 AST + compile 通过（**不落 pycache**）✓、磁盘 **零** bytecode ✓、
`symtable` 递归未定义 global 四文件 **[]**（**先自证能失败**）✓、类内重名 **[]** ✓、
两端共用函数 common **37** / identical **28**（未动 ✓）、`commit_event` 签名**未变** ✓。

## 87.6 剩下什么与限制

本轮新增字节**动态全 NOT_RUN** ⇒ **不是 PASS** ✓；**不自行运行 078、不生成 capture**，
待 MAIN 静态核完再发具名 grant ✓；**L2 仍 REQUEST_CHANGES** ✓。
**如实标注**：三处拼写与两处断言范围是**静态可证**的确定性错误（生产码固定、journal 必含前置 run-starting），
但**用例是否因此全绿仍未由实跑观测** ⇒ 078 之前一律按 `NOT_RUN` 对待 ✓。

## 87.7 摘要

见交还正文（**六路径最终摘要**）✓。

# §83 · P078 集中修复的交还：用已证事件顺序证明责任、READY 与发布

Task `task_97fd39b2e837` / Dispatch `ctx_9a54ddf268cb`（继续 P073/P077 原票）。
基线完整 HEAD `f0617ad13dbe0077bdc495951f9a342e44c15b98` ✓；branch `agent-driven/main-a-integration` ✓；
开工前工作树**干净** ✓；六路径白名单内改动 ✓；
**未 Git 变更 / 未执行 / 未动态导入 / 未 capture** ✓ ⇒ **动态全 NOT_RUN** ⇒ **不是 PASS** ✓；
**不签 L2 / 业务 / 阶段 PASS** ✓；**未做独立外审** ✓；
**140 条历史映射 / 原 109 编号 / 旧 Gate 全部保留** ✓；**P074-01 与此前 CLOSED 未回退** ✓。

## 83.1 改了什么（映射 OWN §83.1–§83.5）

**根因**：共同关系只看**最后一条终态**、依赖**可篡改**的 `slot.release` / `publication` / `admission`，
没有核**实际事件先后** ⇒ 后来的已清终态会遮蔽先前未清责任。

**改法**：关系改为**从已证 prefix 的事件推导**（不新增持久状态机、第二 authority、journal 格式或事件溯源平台）：
`rebind` 把历史切成 **epoch**；一次 **reservation**（`run-starting`）连同它的区间**就是**一个 run 的身份
（**不是**只有 run id ⇒ 跨代同名时旧预约的终态**不是**新预约的终态）；每个 run 的事实取自区间内的
`run-running` / 终态（含 `resource_status`）/ `run-admitted`（且其 `terminal_event_id` 指名那条终态）；`end-write` 记下真正关掉的租约。

**五条关系**（全部由**事件**推导，不用状态的**声称**）：
**R1a** 没结束的 run（在途）必须由**自己的槽**保持 ⇒ `the run that never closed must keep its slot`；
**R1b/R1c** 资源未清的 run 必须由**自己的槽**保持，且 R1 **遍历 prefix 全部 run** ⇒ 更后的已清终态**遮蔽不了**先前未清责任
⇒ `the run whose resource never settled must keep its slot`；
**R2a** READY 必须由**当前票**的事件支持（同 epoch 内关了但从未发布的 run 仍持有该票）⇒ `…must not stand on an unfinished run of its binding`；
**R2b** 同 epoch 内**真正关掉过写租约**的票仍被持有（**较早** admitted **不**越过**较晚** end-write）⇒ `…must not stand on a closed write of its binding`；
**R2c** 状态声称的绑定必须是**历史装上的**那一个；
**R3** UNKNOWN 槽从未发布 ⇒ publication 必须 NONE；
**R4** **真合格**（`metadata_ok` true）却从未被发布的 run ⇒ 其发布**真开始过**，槽不得声称 NONE
⇒ `the publication of that run really started and it never completed`（⇒ 真未合格的 CLEAN/NONE **不被**误判为 PENDING ✓）；
**R5** UNKNOWN 必须有**非空白**的原因（`strip()` 后仍有内容）⇒ `an unknown resource must keep the reason of that responsibility`。

**四项 finding**：P078-01 A（更早未清责任被更晚终态遮蔽）与 B（在途 run 丢槽）由 **R1** 关闭；
P078-02 A（同票失败借空槽或未证摘要）与 B（借较早 admitted 越过较晚 end-write）由 **R2** 关闭；
P078-03（伪 NONE 的未完成发布）由 **R4** 关闭；P078-04（纯空白原因）由 **R5** 关闭 ✓。

**测试**：admission **283 → 289**（新增 **6**）、handoff **158 → 162**（新增 **4**），对 HEAD **removed = []** ✓；
旧名未删、旧断言未放宽、旧证据未改写 ✓。
新增 helper 一律**按实际 run + 预约区间 + anchor 对应**选记录（**不取第一条**）✓；
所有“不得新增”断言**按受测 run 限定**或用**拒前后字节比较** ✓（**没有**整条历史的无 run-starting 断言 ✓）；
actual 一律在 `finally` 恢复**之前**采集、基准是**注入后**的字节 ✓；
在途用例**先恢复 authority 再释放 gate**，使 run 在它期待的字节上真实结束，`finally` 释放并 join，**不留后台线程** ✓；
**没有** `UNKNOWN_RESOURCE_HOLLS_RESPONSIBILITY`（静态全文核）✓。

## 83.2 静态核查

四文件 AST + compile 通过（`-I -S -B`，**不落 pycache**）✓；磁盘 **零** bytecode ✓；
`symtable` 递归未定义 global 四文件 **[]**（**先自证能失败**）✓；类内重名 **[]** ✓（本轮曾出现一个重复 helper，已删除并复查 ✓）；
两端共用函数 common **37 → 40** / identical **28 → 31**（新增四个 helper 并改写 `authority_history_problems`，**两端逐字节相同**）✓；
九个本就不同的函数名单**未变** ✓；`commit_event` 签名**未变** ⇒ 37 个 wrapper 仍透传 ✓；
发布路径五道专用首拒 → 同 prefix 预约门 → 产物 → actualappend 独立重读的顺序**未动** ✓。

## 83.3 剩下什么与限制

本节新增字节**动态全 NOT_RUN** ⇒ **不是 PASS** ✓；**不自行运行 079、不生成 capture**，
待 MAIN 静态核完再发具名 grant ✓；**L2 仍 REQUEST_CHANGES** ✓。
**如实标注**：全部“真实首拒预期”与每一条新断言都是**静态**结论：新用例**从未被观测过**，
既有 283/158 是否仍绿**未由本轮观测** ⇒ 079 之前一律按 `NOT_RUN` 对待 ✓。
**不把假设说成证明**：R1 **遍历 prefix 全部 run** ⇒ “后来的已清终态遮蔽先前未清责任”**已关闭**；
但关系**只覆盖冻结事件字段能证明的事实**（预约/在途/终态/发布/换绑/关租约）——
某事实若无法由这些字段证明，本轮**报告该不足**并**保守拒绝**，**不伪造历史、不自动修状态、不忽略错误** ✓；
**如实标注**：R2c 依赖 rebind 事件的 `new_release_sha256`，而**第一张票的绑定没有 rebind 事件**
⇒ 该检查在无 rebind 时**不成立**（不据此判错）✓。

## 83.4 摘要

见交还正文（**六路径最终摘要**）✓。
