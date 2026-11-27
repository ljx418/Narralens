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
| `tools/run-delivery.py` | `0879c8cf0bcfae1a37e88abb8e8a46c2f5b6032b5f46a558584bc71061771dab` | 3110 |
| `tools/check-delivery-spec.py` | `a666b23c979e1dffef384648e89c70227ef56d046e38c985574bce2b650fef79` | 1941（本轮未改 ✓） |
| `tests/process/test_delivery_admission.py` | `78d1b88716c226d8c6927c8f43f340338eb31c4144bdb6d1e43013baddd7274a` | 2194（**76** 个用例，72 → 76 ✓） |
| `tests/process/test_delivery_handoff.py` | `1ef6030f4691cb1fd6e718754a385363f111a48df92064624035ff2e51fe72f5` | 1030（**28** 个用例，27 → 28 ✓） |
| `tests/process/fixtures/admission_helper.py` | `6f3c092d2e20da5859b2c9e3e239b74185ebdb58bdaac8d9724fb15f34a86b8a` | 239 |

本表是 **恢复票**（`B/docs/process/proc-0/l2-consolidated-repair/implementation/RESUME_20261127.md`，
基线 `bb1e53377511fc48f5bb5817b2c7d424ac7c595c`）下把 C-01..08 静态收口后的候选。
历史链条：合并修订 `l2-repair-006`（`MAIN_PROC0_CONSOLIDATED_R2_01_06_REV5`）闭 R2-01..06（报告 §17），
本轮再闭 C-01..08（报告 §18 的逐项映射表）。
相对 release 票，其余 **651 项 recorded 输入与 8 项 protected 逐路径实算一致**，五个允许路径全部变更、0 缺失。
**这一版一行都没有被执行过**（本轮无测试/CLI/helper/FS/Git 授权），红绿待 MAIN 冻结后的 **bootstrap-017**。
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

1. 核 §1 的五文件 SHA 与「655 一致 / 1 改动 / protected 8 一致」的口径（相对 bootstrap-016 冻结：
   本轮只改了 `tests/process/test_delivery_handoff.py` 一个文件，其余 **655 项逐件一致** ✓；
   **8 项 protected_inputs 零差异** ✓；**生产 checker 与已过的 runner 未改** ✓）。
2. **当前状态**：bootstrap-016 的 B1 已实跑并**绿**（76 例 OK），**B2 红**（28 例 → 2 failures、0 errors，
   见报告 §25.1）；已按 `MAIN_RULING_AFTER_BOOTSTRAP_016.md` 一次修正两项
   （receipt 负例的合法 journal fixture / `run_id` 定位键与逐字段精确诊断 + 矩阵独立性，
   细节与案例映射见报告 §25）；源码与报告已冻结，**本轮无任何执行**，
   下一步是 **MAIN 冻结全新 bootstrap-017 并跑 B1→B2→B3**，我**不签**任何阶段结论。
   若 MAIN 仍需新的 bootstrap，请出票：
   - `recorded_source` **按当前 source5 重绑**（656 项，其中 1 项为 §1 的新摘要）；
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
