# OWN_L2_REPAIR_HANDOVER — PROC-0 L2 修订 001/002 交还（真实结果 + 请求 bootstrap-006）

本文件是**交还材料**，不是验收结论：**不签 L1/L2/L3/L4**，不证明业务语义，不证明产品完成，
**不自签独立外审**。
实施者：ClaudeCode。Task `task_1e803fda402b` / Dispatch `ctx_e2185e367591`
（上一轮 `ctx_ab2f1ac4c732` 已 exited、terminal released）。
逐 finding 改法、direct 反例、bootstrap-005 逐项结果见 `OWN_L2_REPAIR_REPORT.md`。

**本轮（ctx_e2185e367591）**：WRITE_ONLY 仅限这两个 OWN 报告路径。未改源码、未跑测试、
未跑受审 CLI/helper/self-test、未做任何 Git 提交（工作区 clean，HEAD `8f309a5`）。

## 1. 冻结候选（W HEAD `8f309a5`，五文件 SHA-256 实算）

| 路径 | SHA-256 | 行数 |
|---|---|---:|
| `tools/run-delivery.py` | `0c5cc54f345add636df36126e22ad830cea898d32cfa845c0e43d9c31c24b597` | 2238 |
| `tools/check-delivery-spec.py` | `141c0ebb1fd026509862264d77001b47806b4739bcc92e9484676bb8ad5a153a` | 1586 |
| `tests/process/test_delivery_admission.py` | `926ea364ad61d14e46b9f3698f41f752dde79252c9b99f385b2f03cbf159ba28` | 1505 |
| `tests/process/test_delivery_handoff.py` | `4449286151c2e410456fb6ee7bc5d30a7754c7c3ced78ec1b96b65ae40057446` | 621 |
| `tests/process/fixtures/admission_helper.py` | `65dd48515b3ddee4bbc901ebc74aa544e5335fb75bcd9a1c09feb66c1eeaed3e` | 153 |

与 MAIN 的 `B/docs/process/proc-0/implementation/resume-20261123/BASELINE_OBSERVED.json`
`source5` **不再一致**：该快照记的是 repair-002 后的那一版（`b011e79d…` 等），
本表是 **repair-003 后**的新冻结候选（票：`B/.../l2-repair-003/RELEASE.json`，
`MAIN_PROC0_L2_REPAIR_003_FIRST_BINDING`，WRITE_ONLY）。
相对 bootstrap-006 票，本轮只改了两个允许路径
（`tools/run-delivery.py`、`tests/process/test_delivery_admission.py`），
其余 **654 项 recorded 输入与 6 项 protected 逐路径实算一致**。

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

1. 核 §1 的五文件 SHA 与「655 一致 / 1 改动 / protected 6 一致」的口径。
2. **当前状态**：bootstrap-011 三门已同源全绿（见报告 §16），源码与报告已冻结；
   下一步是 **MAIN 的下一道独立复核门**（L2 独立源码复审 / L3 另票），我**不签**任何阶段结论。
   若 MAIN 认为还需新的 bootstrap（例如为复核另立 capture），请出票：
   - `recorded_source` **按当前 source5 重绑**（656 项，其中 1 项为 §1 的新摘要）；
   - `protected_inputs` **保持不变**（6 项，含 `docs/process/proc-0/CONTRACT.md`
     `d2a5dea065fd78b1e4df997cd46788b04132309c842da787352aa2bf07442169`、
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
