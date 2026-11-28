# OWN_L2_REPAIR_REPORT — PROC-0 L2 修订 001/002（真实结果收口版）

实施者：ClaudeCode（唯一 writer）。本轮 Task `task_1e803fda402b` / Dispatch `ctx_e2185e367591`
（上一轮 `ctx_ab2f1ac4c732` 已 exited、terminal released，见 §1.3）。

**本文件的性质**：交还材料，**不是**验收结论。不签 L1/L2/L3/L4，不证明业务语义，不证明产品完成，
**不自签独立外审**。所有红绿以 MAIN 的原 recorder 实录为准。

**本轮（ctx_e2185e367591）做了什么**：只读复核 + 重写本文件与 `OWN_L2_REPAIR_HANDOVER.md`
（MAIN 的 WRITE_ONLY 授权仅限这两个 OWN 报告路径）。**未改任何源码**（4 个 allowed_source_paths
保持 MAIN 已确认的修复态）、**未跑任何测试**、**未调用受审 CLI / checker 自检 / helper /
corepack / node / R6 / 产品命令**、**未做任何 Git 提交**（工作区 clean，HEAD `8f309a5`）。

---

## 0. 结论摘要（先说没通过什么）

1. **独立 L2 审查的裁决是 REQUEST_CHANGES**（候选 `9c2f6237f997c27e3f2d013fec48107a56f862ba`，
   3 BLOCKER / 4 MAJOR / 2 MINOR，L2-01..09）。**L2 未通过，本报告不改变该裁决。**
2. 最近一次真实运行是 **bootstrap-006 的 B1**，结果是**红的**：
   `Ran 31 tests` → `FAILED (failures=18, errors=7)`，只有 **6 个通过**；
   inner exit 1 / recorder wait 1 / observer exit 2 / resource CLEAN / source_changed `[]` /
   source_added `[]`；**B2、B3 NOT_RUN**（按 failure_policy 立即停）。
   （前一次 **bootstrap-005 的 B1** 同为红：`Ran 30 tests` → `FAILED (failures=19, errors=7)`，
   4 通过，根因是生产工具漏 `var`。）
3. 该次失败的**唯一根因**（由 MAIN 在 `MAIN_FAILED_CAPTURE_VERIFICATION.json` 记录，本轮只读复核
   原始日志逐字印证）：票面 `state_root` 按合同 rev4 §7 位于 `<project>/var/process-admission/...`，
   而两个**生产**工具的 `PROJECT_ARTEFACT_DIRNAME` 少了 `var` 一级，于是期望前缀算成
   `<project>/process-admission`，**每一张票在 spawn 之前就被 `RELEASE_STATE_ROOT_OUTSIDE_PROJECT_AREFACTS`
   拒绝**。fixture 侧（`admission_helper.py`）本来就写的是带 `var` 的形状，所以"夹具符合合同、
   生产根漏 `var`"。
4. 该根因**掩盖了更深层分支**：19 个 FAIL 里绝大多数是被提前拒绝后的断言错位，7 个 ERROR 是
   fixture 布置阶段就断言"权威目录已建于 var 下"而失败。因此
   **不得据此声称任何深层分支（epoch、wait、pending、slot、竞争、终局提交等）已经跑过或通过**。
5. `var` 根修复（MAIN 票 `MAIN_PROC0_L2_REPAIR_002_VAR_ROOT`）**已生效并被 bootstrap-006 实测到**
   （票不再被 `RELEASE_STATE_ROOT_OUTSIDE_PROJECT_ARTEFACTS` 拒），但 bootstrap-006 随即暴露了
   **下一层缺陷**：`GENERATION_MISMATCH` 使**全新项目的首次 run 永不可能启动**。
   repair-003 已按 MAIN 裁决修掉它以及两处同族缺陷（详见 §8）；
   **repair-003 的源码仍未被任何门运行过**：当前 source5 的最近一次实录仍是那次红的 bootstrap-006，
   **不是**当前 source5。
6. **L3 全部 NOT_RUN**；**R6 的 8 条源码仍未写**；PROC-0、R6、N1N2、V1 各自原门状态不变。

---

## 1. 真实事件时间线（只写有实录/有签名的）

### 1.1 候选与合同

| 事实 | 值 | 来源（本轮实算） |
|---|---|---|
| 独立 L2 审查的候选 | `9c2f6237f997c27e3f2d013fec48107a56f862ba` | `B/docs/process/proc-0/l2-review/FINDINGS.json` → `candidate` |
| L2 裁决 | `REQUEST_CHANGES` | 同上 → `verdict` |
| 合同 rev4 §7 现行副本 | `d2a5dea065fd78b1e4df997cd46788b04132309c842da787352aa2bf07442169` | `docs/process/proc-0/CONTRACT.md`（W）实算 |
| 候选 `9c2f623` 的合同副本 | `d07e3f62276e2202dcdb46d3fa3b358c4f81a6f11152dcea39c451801e406924` | `docs/process/proc-0/history/l2-candidate-9c2f6237/CONTRACT.md` 实算 |

即：**§7 rev4 的 9 条（闭环 L2-01..09）不在冻结候选 `9c2f623` 内**，它是随后由 MAIN 冻结、
随 `8f309a5` 落到 W 的；旧副本按合同 §7 第 1 条保留在 `history/l2-candidate-9c2f6237/`。

### 1.2 历次 bootstrap 实录（红绿如实）

| 捕获 | 原始结果 | 可支持的结论 |
|---|---|---|
| bootstrap-001 B1 | inner/outer 1/1，凭据 assertion 为 None | 首次失败与对应源码已留档 |
| bootstrap-002 B1/B2/B3 | 0/0、0/0、1/1（B3 为 `str.read_text` 的 AttributeError） | 夹具异常留档，不计业务反例 |
| bootstrap-003 B1/B2/B3 | 全 0/0（实际日志 25、24 项与 28 个具名自检分支） | L1 direct/mock 与合成元数据 |
| bootstrap-004 B3 | 0/0，日志为 `CODE_CANDIDATE_FOR_REVIEW` | 003 交还包 16 项的 L1 元数据准入 |
| **bootstrap-005 B1** | **inner 1 / recorder wait 1 / observer exit 2 / resource CLEAN / source_changed `[]` / source_added `[]`；`Ran 30 tests` → `FAILED (failures=19, errors=7)`** | **唯一一次对"修订后候选"的真实运行，且为红** |
| bootstrap-005 B2 / B3 | **NOT_RUN** | 无证据 |
| **bootstrap-006 B1** | **observer exit 2；inner 1 / recorder wait 1 / resource CLEAN / `source_changed []` / `source_added []`；`Ran 31 tests` → `FAILED (failures=18, errors=7)`，通过 6** | **对 repair-002（`var` 根修复）后 source5 的真实运行，仍为红；首个真实理由是 `GENERATION_MISMATCH`** |
| bootstrap-006 B2 / B3 | **NOT_RUN** | 无证据（按 failure_policy 立即停） |

原始六件套（`.claim/.inputs/.cmd/.txt/.exit/.result`）按 MAIN 记录的摘要原样保留在
`docs/execution/A/implementation-20261111/integration/e1-main-takeover/proc0-l1-admission-005.*`，
**未覆盖、未删除**；MAIN 的失败核销件在
`B/docs/process/proc-0/implementation/bootstrap-005/MAIN_FAILED_CAPTURE_VERIFICATION.json`。

### 1.3 bootstrap-005 的逐项结果（本轮从原始 `.txt` 只读复核）

- 运行总数 **30**（`Ran 30 tests in 20.199s`，该套件为 `tests/process/test_delivery_admission.py`，
  修复前 30 个 test 方法；修复后为 31 个）。
- **通过 4 个**：
  `test_all_sixteen_cases_have_a_direct_mapping`、
  `test_proc0_01_the_caller_cannot_inject_a_shell_or_a_raw_argv`、
  `test_proc0_07_status_never_claims_the_epoch_is_gone`、
  `test_the_runner_declares_no_signal_fork_or_reaper_api`。
  （第 1 项是结构断言，说明 **16 case 的 direct 映射清单本身成立**；第 2、4 项与 `var` 无关，
  因此在根因存在时也能通过。）
- **FAIL 19 个**：`test_proc0_01_unknown_command_and_bad_release_are_refused`、
  `test_proc0_01_a_signed_corepack_command_uses_the_fixed_outer_interpreter`、
  `test_proc0_02_source_protected_and_recorder_drift_are_refused`、
  `test_proc0_02_an_absolute_protected_pin_is_accepted_and_verified`、
  `test_proc0_03_existing_capture_and_unsafe_basenames_are_refused`、
  `test_proc0_04_a_second_client_finds_the_slot_busy`、
  `test_proc0_05_the_write_lease_identity_is_enforced`、
  `test_proc0_06_unknown_state_blocks_and_locks_are_never_removed`、
  `test_proc0_06_a_missing_wrapper_epoch_never_spawns`、
  `test_proc0_08_popen_failure_has_no_child`、
  `test_proc0_08_a_log_close_failure_after_the_child_keeps_the_wait`、
  `test_proc0_08_an_unverified_recorder_epoch_still_waits_but_blocks`、
  `test_proc0_09_cancel_only_records_a_request`、
  `test_proc0_13_each_exit_is_bound_to_its_own_run`、
  `test_proc0_13_a_slot_of_another_run_cannot_lend_its_assertion`、
  `test_proc0_13_a_slot_of_another_command_cannot_lend_its_assertion`、
  `test_proc0_16_a_capture_is_never_overwritten_and_rebind_is_exact`、
  `test_proc0_16_two_tickets_share_one_authority`、
  `test_proc0_16_a_state_change_during_the_preflight_refuses_the_late_client`、
  `test_proc0_16_a_pending_audit_is_never_cleared_by_a_later_event`。
- **ERROR 7 个**：`test_proc0_10_metadata_and_resource_state_are_separate`、
  `test_proc0_10_the_inner_and_outer_exit_domains_stay_separate`、
  `test_proc0_10_a_recorder_killed_by_a_signal_is_never_decoded`、
  `test_proc0_11_source_drift_during_the_run_is_saved`、
  `test_proc0_12_a_live_group_member_keeps_the_slot_unknown`、
  `test_proc0_12_an_undeterminable_group_is_never_signed_clean`、
  `test_proc0_16_a_pending_audit_is_never_cleared_by_a_later_event`。
- 失败面与 MAIN 的 `root_cause` 一致，原始日志里的关键断言字面为
  `AssertionError: 'RELEASE_STATE_ROOT_OUTSIDE_PROJECT_ARTEFACTS' != 'UNKNOWN_COMMAND_ID'`
  等——即**票在准入前就被拒**，而不是被逐条业务断言拒。

### 1.4 429 停止与本次恢复

- 上一轮在改写 OWN 报告途中遇到新的 429，`NEW_429_STOP/STOP_CHECKPOINT.json` 记录
  `status = STOPPED_NEW_429_UNACCEPTED`（2026-11-20T05:41:54Z），并明确
  `reports_warning: "OWN reports were being updated at429 and may have old SHAs/labels;
  retained as interrupted work, not accepted handback"`。
- 该停止点记录的 source5 = 当前 source5（`b011e79d…` 等），`protected_drift: []`，
  `known_exact_test_script_processes_at_snapshot: []`，
  `next_bootstrap: "006 NOT_ISSUED, must revalidate current source and original owner stop after
  explicit user resume"`。
- 2026-11-23 用户明确批准恢复；MAIN 重新授予 WRITE_ONLY（范围＝两个 OWN 报告路径），
  并把上一轮 terminal 标记为 exited/released。**本轮没有自行恢复任何测试运行**。

### 1.5 bootstrap-006 的真实结果（本轮只读复核，原件未动）

- 票：`B/docs/process/proc-0/implementation/bootstrap-006/RELEASE.json`，
  SHA-256 `1b1bd50e7eddcd4ccebd8328b72d39f6e46340f8e3d6e28e9bf3f59103743096`（实算一致），
  generation 6、base_head `8f309a5d4e52a05b51c576b144426c7a307852b7`、
  recorded_source 656 / protected 6、capture `proc0-l1-admission-006`、run_id `proc0-l1-006-b1`。
- B1 实跑（唯一一次；原 recorder FIRST、无 timeout、无后台、cwd = W）：
  **observer exit 2；inner exit 1；recorder wait 1；resource_status CLEAN**
  （observed_members `[]`、vanished 0、undeterminable 0）；epoch 取得、identity_error null；
  六原件齐全；`source_pre == source_post`；`protected_pre == protected_post`；
  `source_changed: []`、`source_added: []`；`metadata_ok: false`。
- 测试数字：`Ran 31 tests in 20.350s` → `FAILED (failures=18, errors=7)`，**通过 6**：
  `test_all_sixteen_cases_have_a_direct_mapping`、
  `test_proc0_01_unknown_command_and_bad_release_are_refused`、
  `test_proc0_01_the_caller_cannot_inject_a_shell_or_a_raw_argv`、
  `test_proc0_06_a_missing_wrapper_epoch_never_spawns`、
  `test_proc0_07_status_never_claims_the_epoch_is_gone`、
  `test_the_runner_declares_no_signal_fork_or_reaper_api`。
- **首个真实理由 = `GENERATION_MISMATCH`**；其余断言串为
  `'GENERATION_MISMATCH' != 'CAPTURE_ALREADY_EXISTS' / 'POPEN_FAILED_NO_CHILD' /
  'STATE_CHANGED_DURING_PREFLIGHT'`、`'ADMISSION_BLOCKED' != 'RUN_SLOT_BUSY' /
  'UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY' / 'WRITE_LEASE_HOLDS_NO_RUN'`、
  9 处 `2 != 0`、2 处 `the owner of a returned child must wait`、
  1 处 `the run must reach a persisted RUNNING state`、
  7 个 ERROR 形如 `KeyError: 'metadata_ok'`（CLI 返回的是拒绝 payload，不是 run payload）。
  栈位：`test_delivery_admission.py:497`（var 回归）、`:424`、`:517`、`:759`。
- 保全（未覆盖、未删除）：`proc0-l1-admission-006.*` 六原件（`.txt 18a37246…`、
  `.result c6120799…`、`.cmd 90a7d49a…`、`.inputs ac234c36…`、`.claim 8e1f28d8…`、`.exit 4355a46b…`）
  与 sidecar `var/process-admission/proc0-l1-20261120/bootstrap/proc0-l1-006-b1.json`
  （SHA `bf0cac3d4631dee037be580d77974a05d677104c53aef0a0cdad9da0b1601741`）；005 及之前原件同样未动。
- **B2、B3 NOT_RUN**：按 `failure_policy`「任一非零立即停剩余门」执行，未补跑、未复用 005。

---

## 2. 当前 source5 与旧字面的更正

### 2.1 当前五个文件（W HEAD `8f309a5`，实算）

| 路径 | 当前 SHA-256 | 行数 |
|---|---|---:|
| `tools/run-delivery.py` | `b011e79d330e343d1e1f2a507ec37ab52ef6aa95a3abb68158876edf4503d732` | 2079 |
| `tools/check-delivery-spec.py` | `976ced9c92ec44c3531cff25721b4ae6a325a20e8427de984f82b26d7ab8c820` | 1558 |
| `tests/process/test_delivery_admission.py` | `114436bcdad75dfd318744e83c0107188440b4ca6cf5a4ba4ed4477403ba54c9` | 975 |
| `tests/process/test_delivery_handoff.py` | `e40f779b3ab4f35ed77a9562f64cf990f938ab795de8de63456ffbcbc8b6f40b` | 593 |
| `tests/process/fixtures/admission_helper.py` | `65dd48515b3ddee4bbc901ebc74aa544e5335fb75bcd9a1c09feb66c1eeaed3e` | 153 |

这五项与 MAIN 的 `B/docs/process/proc-0/implementation/resume-20261123/BASELINE_OBSERVED.json`
`source5` **逐项一致**，该件同时记录 `protected_mismatches: []`、
`acceptance: "NOT_RUN_CURRENT_SOURCE"`、`runtime_release: false`。

### 2.2 被更正的陈旧字面

| 旧报告写法 | 实际问题 | 现在的事实 |
|---|---|---|
| 「冻结候选 SHA = `8cc375…`/`6edd56…`/`be7398…`/`42e5be…`/`65dd48…`」 | 那是 **repair-002 的起点**（bootstrap-005 实测的就是这版） | 冻结候选已是 §2.1 的五项；旧五项是**实测为红**的那一版 |
| 「其余 **651** 项 recorded 输入与保护项未改」 | 数字算错：变更集是 **4** 个文件，不是 5（`admission_helper.py` 未改） | bootstrap-005 票 `recorded_source` 共 **656** 项，本轮逐路径实算：**652 项逐字节一致**，**恰好 4 项不同**，且这 4 项正是 repair-002 改动的那 4 个工具/测试文件 |
| 「由 MAIN 在 **bootstrap-002** 重绑」 | 002 早已被 005 取代（票内 `corrected_historical_report_labels` 明写 "requested bootstrap-002 is superseded by this globally unique005. Actual old002 preserved."） | 最近一次是 **bootstrap-005**；下一张必须是**全新 006** |
| 「合同 rev4 §7 SHA … （W 与 B 两份实算一致）」 | 候选 `9c2f623` 的合同副本不是这份 | W 现行 `d2a5dea…`；候选副本 `d07e3f6…` 保留在 `history/l2-candidate-9c2f6237/` |
| 「本轮**一条测试都没跑**，所有『应为绿』都只是代码候选」 | 仍成立，但漏了「**上一轮跑过一次且是红的**」 | §1.2/§1.3：bootstrap-005 B1 红（19 FAIL/7 ERROR/4 PASS），B2/B3 NOT_RUN |
| 「三门全绿后……交还 L1 候选」 | 暗示三门可跑 | 三门**至今一次都没全绿过**；当前 source5 **一次都没被跑过** |

### 2.3 保护项与 recorded 输入的逐路径实算（本轮只读哈希）

- `bootstrap-005/RELEASE.json` 的 `recorded_source`：**656** 项 → **652 一致 / 4 不同 / 0 缺失**，
  4 项不同者 = §2.1 的前四个文件（`tools/run-delivery.py`、`tools/check-delivery-spec.py`、
  `tests/process/test_delivery_admission.py`、`tests/process/test_delivery_handoff.py`）。
- `protected_inputs`：**6** 项 → **6/6 一致**，含 `docs/process/proc-0/CONTRACT.md`
  （`d2a5dea…`）与固定 Python / MAIN observer 等绝对 pin。
- 全程**未读改** `.claude/`、`.codex/` 与任何凭据路径。

### 2.4 两处容易误读的目录（明确说明）

- `B/docs/process/proc-0/implementation/bootstrap-005/failed-source/` 保存的是**修复前**的那一版，
  其五项 SHA 与 repair-002 的 `start_source5` 完全相同（`8cc375…`/`6edd56…`/`be7398…`/`42e5be…`/
  `65dd48…`）。bootstrap-005 的失败原件与它都**保留未改**。
- `docs/process/proc-0/implementation/l2-repair-002/NEW_429_STOP/interrupted-source/` 里的五个文件
  **与当前源码逐字节相同**（实测五项 SHA 一致），它是 429 停止点对**已修版本**的快照，
  **不是**修复前版本；目录名易误解，以实测为准。

---

## 3. repair-002 实际改了什么（源码 diff 实测）

对 `bootstrap-005/failed-source/` 与当前源码逐文件 diff，变更面**只有** `var` 根与三条 direct 回归：

**生产工具（`PROJECT_ARTEFACT_DIRNAME` 由单级改为两级）**
- `tools/run-delivery.py`：`PROJECT_ARTEFACT_DIRNAME = "process-admission"` →
  `("var", "process-admission")`；`root / PROJECT_ARTEFACT_DIRNAME` → `root.joinpath(*PROJECT_ARTEFACT_DIRNAME)`
  （release 前缀核与 `project_artefact_root()` 两处）。
- `tools/check-delivery-spec.py`：同一常量改法 + `project_artefact_root()` 一处。
- 这正是合同 rev4 §7 第 1 条要求的「真实 `project_root/var/process-admission/authority`」，
  旧写法把票面 `state_root` 的合法前缀算成了 `<project>/process-admission`。

**新增三条 direct 回归（其余 46 个 test 方法一字未改，无删除）**
- `tests/process/test_delivery_admission.py`：`test_proc0_02_the_artefact_root_must_be_the_project_var_area`
  ——权威落在 `project/var/process-admission/authority/state.json`；`project/process-admission` 不得出现；
  把票面 `state_root` 指到无 `var` 的根必须以 `RELEASE_STATE_ROOT_OUTSIDE_PROJECT_ARFACTS` 拒绝、
  **且不启动任何进程**。
- `tests/process/test_delivery_handoff.py`：`test_the_chain_uses_the_project_var_area_and_no_second_authority`
  ——真实 producer→checker 链在带 `var` 的 L3 形状下被真实 checker 接受，且无第二个权威。
- `tests/process/test_delivery_handoff.py`：`test_a_stage_ticket_without_the_var_component_is_refused`
  ——把 L3 阶段票的 `state_root` 改成无 `var` 形状后，真实 checker 必须报出**指定理由**
  （"artefact root is outside"）。
- `tests/process/fixtures/admission_helper.py`：**未改**（本轮实算 SHA 与起点相同）。

**这三条回归本身在本轮 NOT_RUN。**

---

## 4. 逐 finding（L2-01..09）闭环状态

下表是**源码事实**（改法 + direct 反例名）。本轮已只读复核：表中**38 个被引用的 test 方法名
在当前两个测试文件中全部存在**（0 缺失），即下面的映射清单没有因为 repair-002 而失效。
**但这些都是代码存在性，不是执行结果**；执行结果只有 §1.2/§1.3 那一次，且是红的。

| finding | 级别 | 改法要点 | direct 反例（存在于当前源码） |
|---|---|---|---|
| L2-01 | BLOCKER | 「Popen 从未返回」与「返回后任何异常」彻底分开；child 返回后一律进同 owner 的 `finally` wait，**永不记 NO_CHILD**；`OwnedChild.wait()` 幂等、恰好 wait 一次 | `test_proc0_08_popen_failure_has_no_child`、`test_proc0_08_a_log_close_failure_after_the_child_keeps_the_wait`、`test_proc0_08_an_unverified_recorder_epoch_still_waits_but_blocks` |
| L2-02 | BLOCKER | wrapper epoch 不完整 → `WRAPPER_EPOCH_INCOMPLETE_NO_SPAWN`、**不 spawn**；recorder 身份与创建链合证；「记录身份」与「核实身份」分开记账；缺证 → 真实 wait 但 `UNKNOWN`/BLOCKED | `test_proc0_06_a_missing_wrapper_epoch_never_spawns`、`test_proc0_08_an_unverified_recorder_epoch_still_waits_but_blocks`、`test_proc0_12_an_undeterminable_group_is_never_signed_clean`、`test_an_after_return_identity_read_error_keeps_the_wait` |
| L2-03 | BLOCKER | 唯一 project authority 固定 `project_root/var/process-admission/authority/`；票面 `state_root` 只是产物根；损坏/空/字段不全 state 一律拒绝；普通写入口核 release SHA/owner/generation；`end-write` 后保持 STALE，**只有显式 rebind** 可更新 pin | `test_proc0_16_two_tickets_share_one_authority`、`test_proc0_16_a_pending_audit_is_never_cleared_by_a_later_event`、`test_proc0_05_the_write_lease_identity_is_enforced` |
| L2-04 | MAJOR | checker 先按「已批准 stage + allocation + 固定命名」推导唯一位置并核规范目标，**再读内容**；不符即停该项读取；凭据只引用同一已核 sidecar；run_id/capture basename 限 ASCII `[A-Za-z0-9_-]` | `test_an_artefact_outside_the_derived_location_is_never_read`、checker 自检 `external_sidecar_path`/`external_capture_path`/`credential_references_another_credential` |
| L2-05 | MAJOR | slot 必须非空/完整/唯一，逐字段归属一致，`slot_matches` 含 `approved_stage_release`；原件 inner ↔ sidecar inner/outer ↔ 实际 wait/cleanup ↔ 凭据连成一条链；非对象 JSON 明确拒绝；producer 须从**实际日志**核断言才签 `case_passed` | `test_proc0_13_each_exit_is_bound_to_its_own_run`、`test_proc0_13_a_slot_of_another_run_cannot_lend_its_assertion`、`test_proc0_13_a_slot_of_another_command_cannot_lend_its_assertion`、checker 自检 `stage_alias_swapped`/`wrong_evidence_level`/`capture_from_another_case`/`empty_evidence`/`sidecar_inner_differs_from_originals`/`assertion_not_reached_in_log`/`credential_cleanup_source_differs`/`sidecar_is_not_an_object`/`credential_is_not_an_object` |
| L2-06 | MAJOR | 最终校验与唯一 STARTING 预约在同一 authority 短事务内；事务内再核 generation/sequence 未变并重核 capture 六 suffix 不存在；锁不跨 wait | `test_proc0_16_a_state_change_during_the_preflight_refuses_the_late_client`、`test_proc0_03_existing_capture_and_unsafe_basenames_are_refused`、`test_proc0_04_a_second_client_finds_the_slot_busy` |
| L2-07 | MAJOR | 每个事务先核 state schema、slot/run 身份与未完成 `pending_audit`；旧 pending 不被新事件清掉；**wait 事实与持久化资格分离**；必需落盘失败 → 明确非成功、BLOCKED/UNKNOWN；终局提交后写不可覆盖的 per-run terminal receipt | `test_proc0_16_a_pending_audit_is_never_cleared_by_a_later_event`、checker 自检 `terminal_receipt_missing`/`receipt_names_an_uncommitted_event`、`test_an_unsettled_resource_never_yields_a_verified_credential` |
| L2-08 | MINOR | barrier 根必须落在项目自有 `var/process-admission/selftest/` 下的新具名根；拒绝越界/相对/链接逃逸；已有 held/release 即拒；时长须有限且为正；清理失败如实失败；**只用 pure 验证，不跑实际 helper** | `test_the_helper_barrier_validation_is_bounded` |
| L2-09 | MINOR | `recorded_source` 仍只允许仓内相对路径；`protected_inputs` 允许 MAIN 精确列出的绝对 pin（固定 Python、MAIN observer），两者实算 pre/post，不变成任意读取许可 | `test_proc0_02_an_absolute_protected_pin_is_accepted_and_verified` |

**16 case 的 direct 映射（未减少、未弱化）**：PROC0-01..16 各有直接测试，
结构断言 `test_all_sixteen_cases_have_a_direct_mapping` 仍在，且是 bootstrap-005 中**通过**的 4 个之一
——即映射清单本身成立；但**它证明的是"名字存在"，不是"分支行为正确"**。

---

## 5. 本轮实际执行的命令（全部只读）与 NOT_RUN

**实际执行**（本轮，均无副作用）：
`git log/branch/worktree/rev-parse/status/show/ls-tree`（只读）、`sha256sum`、`wc`、`grep`、`sed -n`、
`cat`、`ls`、`diff -u`，以及三个只读 Python 脚本（`python3 -I`，不 import 被审模块、不执行被审代码）：
(a) 逐路径 SHA-256 重算 bootstrap-005 票的 `recorded_source`/`protected_inputs`（§2.3）；
(b) 正则提取当前/修复前两个测试文件的 test 方法名并比对（§3、§4）；
(c) 从原始 `proc0-l1-admission-005.txt` 提取 FAIL/ERROR 名单与摘要行（§1.3）。
退出码：均 0。

**NOT_RUN（明确未做）**：
- 全部 direct 测试（`test_delivery_admission.py` / `test_delivery_handoff.py`）、
  checker `--self-test`、受审 CLI `run/rebind/end-write/status`、新 runner、helper、
  `corepack`/`node`、R6/C/N、Host/Chrome/model、信号、网络、fork/wait/prctl 实操；
- repair-002 的三条 `var` 回归；
- 任何 Git 提交/推送/分支操作（工作区保持 clean，HEAD 仍 `8f309a5`）；
- 对 `.claude/`、`.codex/`、凭据路径的任何读写。

**失败证据未被覆盖**：bootstrap-001/002/003/004/005 的原始六件套、`failed-source/`、
`NEW_429_STOP/`、`review*/` 与 `l2-review/` 原件全部原样保留。

---

## 6. 未决风险与诚实边界

1. **当前 source5 从未被任何门运行过**；bootstrap-005 的红是**旧** source5 的红。本报告不提供
   "修复后应为绿"的任何实测依据。
2. **L2 裁决仍是 REQUEST_CHANGES**：L2-01..09 的**独立复审必须绑定修复后的真实字节**再做，
   本报告不构成复审结论。
3. **L3 的真实双客户争抢、在途取消、真实 helper、真实 inner/outer 退出码、wrapper 死亡注入
   全部 NOT_RUN**。
4. bootstrap-005 的失败**掩盖了深层分支**：修好 `var` 之后，19 FAIL + 7 ERROR 里有多少是真正的
   业务缺陷，**目前无法判定**，必须由新票实跑回答。
5. authority 跨进程唯一性、terminal receipt 与 journal 的绑定仍是**合作式证明**，
   不防同用户任意改文件；工具**不宣称** OS 隔离、完整 fork 历史或通用调度安全。
6. `rebind` 要求 generation 严格更新、checker 的 `slot_matches` 比较 `approved_stage_release`——
   若 MAIN 后续票沿用同 generation 或换别名口径，需 MAIN 明确后再改（**未自行放宽**）。
7. **R6 的 8 条源码仍未写**；PROC-0、R6、N1N2、V1 各自原门状态不变。

---

## 7. 交还

见 `OWN_L2_REPAIR_HANDOVER.md`：当前 source5（repair-003 后）、bootstrap-006 的真实结果与根因、
以及**请求 MAIN 出具全新 bootstrap-007 票**（重绑 recorded 输入、保护项不变、**全新 capture
basename**、原 recorder FIRST 执行 B1/B2/B3）。收到票前**不运行任何测试**。

本报告**不签**任何验收结论，**不构成**独立外审。

## 8. repair-003 修订收口（首次绑定与预检竞态；2026-11-23）

票：`B/docs/process/proc-0/implementation/l2-repair-003/RELEASE.json`
（`MAIN_PROC0_L2_REPAIR_003_FIRST_BINDING`，WRITE_ONLY，owner = 本 Task/Dispatch）。
允许写的源码路径只有 `tools/run-delivery.py` 与 `tests/process/test_delivery_admission.py`，
另可更新本文件与 handover；**其余 654 项 recorded 输入与 6 项 protected 不改**
（本轮逐路径实算：654 一致、2 不同、protected 6/6 一致）。

裁决要点（票内原文）：仅真实不存在权威时，允许在最终同一短锁 STARTING 提交中首次采纳当前
release SHA/owner/generation；既有 state 即使 `bound=None` 也不能当作新项目隐式洗白；不普遍跳过
generation；不改 `initial_state` 默认值；保留 pending/UNKNOWN/WRITING/active slot 拒绝与原实际
wait 责任；预检 absent→出现已有权威必须拒绝。

### 8.1 bootstrap-006 暴露的三个缺陷（静态定位 + 实测佐证）

| # | 缺陷 | 证据 | 改法 |
|---|---|---|---|
| D1 | 全新项目的首次 run 永不可能启动：`initial_state()` 把 generation 固定为 0，`command_run` 在全新项目上以 `allow_initial=True` 放行（未采纳本票 SHA/owner/generation），紧接着的 generation 校验必然失败 | bootstrap-006 首个真实理由 `GENERATION_MISMATCH`；`9c2f623` 的 runner 没有该校验（repair-001 新增） | 只有**权威 state 文件真实不存在**时，才在最终同一短锁 STARTING 提交里首次采纳本票 SHA/owner/generation；既有 state 一律 `require_binding`（外来绑定/owner/generation 立即拒）；`bound=None` 的既有 state 在具体完整性检查之后拒为 `RELEASE_NOT_BOUND_TO_AUTHORITY`，**绝不静默采纳** |
| D2 | 具体的完整性拒绝被通用的 `admission == "BLOCKED"` 抢先 | bootstrap-006 实测 `'ADMISSION_BLOCKED' != 'RUN_SLOT_BUSY' / 'UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY' / 'WRITE_LEASE_HOLDS_NO_RUN'`（对应既有 L1 测试 proc0-04 / proc0-06 / proc0-05） | 通用 BLOCKED 检查移到 pending/UNKNOWN/slot/lease 四项具体拒绝之后：具体理由优先，通用检查仍在（只是不再遮蔽） |
| D3 | `commit_event` 的 slot 身份校验把**已终局**的 slot 也当成在飞，导致同一项目的第二次 run 一律 `SLOT_IDENTITY_MISMATCH` | `9c2f623` 无此校验；既有 `test_proc0_13_each_exit_is_bound_to_its_own_run` 在同一项目里连跑两次（run-a、run-b） | 只有**在飞**（STARTING/RUNNING/UNKNOWN）的 slot 不许被别的 run 接管；同一 run 的后续事务仍必须保持 run_id/generation；已终局（CLEAN→TERMINAL）的 slot 可被下一次 run 接管 |

D1 在 MAIN 的裁决内；**D2、D3 是我在裁决之外自行发现并修掉的**——理由是两者都让**既有 L1 直接测试**
必然失败，修的是实现而不是测试，且都在允许路径 `tools/run-delivery.py` 内。
若 MAIN 认为超出裁决范围，请出票否决，我按原样回退这两处。

### 8.2 改动面（实测）

`tools/run-delivery.py`：

- `read_state_sequence` → `read_state_preflight`：三态（`absent` / `present(sequence)` / `unknown`），
  **unknown 绝不被读成 absent**（不可读、不可解析、坏 sequence 一律 fail closed）。
- `command_run` 的权威事务：引入 `authority_absent` 判定；既有 state → `require_binding`（不带
  allow_initial）；预检三态必须与事务结果一致（absent→present、present→absent 或换 sequence、
  unknown 一律 `STATE_CHANGED_DURING_PREFLIGHT`）；`bound=None` 的既有 state 在完整性检查之后拒；
  STARTING 提交里首次采纳本票 SHA/owner/generation。
- `command_begin_write`：与 run 同一口径（真实不存在才首次采纳；既有 state 需既有绑定）。
- `command_rebind`：**未改**（显式新票换绑，仍要求 generation 严格更新）。
- `commit_event`：slot 身份校验只对在飞 slot 生效（见 D3）。

`tests/process/test_delivery_admission.py`：新增 4 条直接反例（§8.3），其余既有测试一字未改。

### 8.3 新增直接反例（对应 MAIN 的 required_negatives）

| required negative | 直接测试 |
|---|---|
| 全新非零 generation 首次 run + 实际 mock wait | `test_the_first_run_binds_the_approved_release_once`（generation=6；断言绑定 SHA/owner/generation、只启动一次、owner wait 一次） |
| 已绑定错 generation 零新增 spawn | `test_a_bound_authority_with_another_generation_is_refused`（state.generation=99 → `GENERATION_MISMATCH`；spawn 计数不变；generation 不被覆盖） |
| 异 release / owner / state_root 不能重置 | owner：新增 `test_another_owner_cannot_reset_the_bound_authority`（`OWNER_TASK_MISMATCH`、零新增 spawn、绑定不变）；release + 产物根：**复用**既有 `test_proc0_16_two_tickets_share_one_authority`（`RELEASE_NOT_BOUND_TO_AUTHORITY`、authority 不变）；既有 state 无绑定：新增 `test_an_existing_unbound_authority_is_never_a_fresh_project`（`RELEASE_NOT_BOUND_TO_AUTHORITY`、零 spawn、`bound_release_sha256` 仍为 None） |
| 预检原 absent 被并发创建后零第二 spawn | **复用**既有 `test_proc0_16_a_state_change_during_the_preflight_refuses_the_late_client`（预检 absent → 事务内已有 state → `STATE_CHANGED_DURING_PREFLIGHT`，`fake.calls == []`） |

按 MAIN「已有对应测试保持并复用，不复制大量镜像测试」：只新增确无对应者的，未复制镜像测试。

### 8.4 静态核验（本轮未执行任何测试/CLI/helper）

- `ast.parse` 两个改动文件：**通过**（不 import 被审模块、不执行被审代码）。
- 静态抽出各入口的拒绝顺序（AST，不运行）：
  - `command_run`：`PENDING_AUDIT_NOT_CLEARED` → `UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY` →
    `RUN_SLOT_BUSY` → `WRITE_LEASE_HOLDS_NO_RUN` → `ADMISSION_BLOCKED` →
    `STATE_CHANGED_DURING_PREFLIGHT` → （既有 state 无绑定）`RELEASE_NOT_BOUND_TO_AUTHORITY`
    → capture 占位检查 → STARTING 提交（首次采纳）。
  - `command_begin_write`：`PENDING_AUDIT_NOT_CLEARED` → `UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY` →
    `ACTIVE_RUN_BLOCKS_WRITE` → `WRITE_LEASE_ALREADY_HELD` → `RELEASE_NOT_BOUND_TO_AUTHORITY`。
  - `command_rebind`：`PENDING_AUDIT_NOT_CLEARED` → `WRITE_LEASE_OPEN_REBIND_REJECTED` →
    `UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY` → `ACTIVE_RUN_BLOCKS_REBIND` →
    `REBIND_NOT_A_NEW_RELEASE` → `REBIND_GENERATION_NOT_NEWER`。
  - `command_end_write`：**未改**。
- 三入口对「绑定」的语义一致：只有**真实不存在权威**才可首次采纳；外来绑定立即拒；null 绑定不洗白；
  显式 rebind 仍是唯一换绑入口。
- **未执行**：任何测试、checker `--self-test`、受审 CLI、helper、corepack/node、R6、产品命令、
  Git 提交（工作区只有两个 OWN 报告与两个允许源码路径被改，HEAD 仍 `8f309a5`）。

### 8.5 当前 source5（repair-003 后，实算）

| 路径 | SHA-256 | 行数 |
|---|---|---:|
| `tools/run-delivery.py` | `ff558376d8efa7917d36b569a0fe8ab51fe4178806ff1c3fb91d12dc47869366` | 2121 |
| `tools/check-delivery-spec.py` | `976ced9c92ec44c3531cff25721b4ae6a325a20e8427de984f82b26d7ab8c820` | 1558 |
| `tests/process/test_delivery_admission.py` | `e9a7f46e660a8b097cfe9c43ca57d821b51d3fcfc4ed7cdecfd71a75d41c4e0b` | 1026 |
| `tests/process/test_delivery_handoff.py` | `e40f779b3ab4f35ed77a9562f64cf990f938ab795de8de63456ffbcbc8b6f40b` | 593 |
| `tests/process/fixtures/admission_helper.py` | `65dd48515b3ddee4bbc901ebc74aa544e5335fb75bcd9a1c09feb66c1eeaed3e` | 153 |

**这份 source5 一次都没有被运行过**；红绿只能由 MAIN 的全新 bootstrap-007 实录给出。
另需诚实说明：bootstrap-006 暴露的三个缺陷是 repair-001 引入、被更早的失败遮蔽的；
修掉它们之后**是否还有更深层的缺陷，本次无法判定**——只有 007 的实录能回答。

## 9. repair-004 收口（pending_audit 的注入点与 L2-07 三处 journal 失败；2026-11-23）

票：`B/docs/process/proc-0/implementation/l2-repair-004/RELEASE.json`（WRITE_ONLY）。
允许写：`tests/process/test_delivery_admission.py` 与本文件、handover；
**其余 655 项 recorded 输入与 6 项 protected 保护不变**（本轮逐路径实算：655 一致、1 不同、protected 6/6）。
**本轮只改测试，不改实现**（`tools/run-delivery.py` 一个字节未动）。

### 9.1 bootstrap-007 的真实结果

- 票 SHA-256 `468d79060f33db57d9ee38ebc9bdbe5eadd3d4642b0343d2c7684521f6a2b0ae`、generation 7、
  base_head `8f309a5d4e52a05b51c576b144426c7a307852b7`、recorded 656 / protected 6。
- B1 实跑（唯一一次；原 recorder FIRST、无 timeout、无后台、cwd=W）：
  observer 退出码 **2**；inner exit 1；recorder wait 1；resource_status **CLEAN**
  （observed_members `[]`、vanished 0、undeterminable 0）；epoch 取得、identity_error null；
  六原件齐全；`source_pre == source_post`；`protected_pre == protected_post`；
  `source_changed: []`、`source_added: []`；`metadata_ok: false`。
- `Ran 35 tests in 3.296s` → `FAILED (failures=1)`：**34 通过 / 1 失败**。
  唯一失败 `test_proc0_16_a_pending_audit_is_never_cleared_by_a_later_event`
  （第 1006 行 `self.assertEqual(len(self.fake.calls), 1)` → `AssertionError: 0 != 1`）。
  对比 006（31 例 / 18 fail / 7 error / 6 pass）：**此前被遮蔽的 25 条全部转绿**，
  含 repair-003 新增的 4 条直接反例。
- **B2、B3 NOT_RUN**（按 failure_policy 立即停）。原件与 sidecar 原样保留。

### 9.2 那唯一一条的成因（只读定位，未改任何文件）

- 该测试用「**全局第 2 次** `atomic_write_bytes` 失败」制造故障；而按合同 rev4 §7 第 3 条，
  「最终校验 + 唯一 STARTING 预约」在**同一短锁事务内、spawn 之前**提交，
  `commit_event` 的写序是 `state(pending=true) → journal → state(pending=false)`
  （`9c2f623` 同序）。于是「第 2 次写」= STARTING 提交自己的 finalize：
  预约落不成 → run 中止 → **没有 child、没有 wait**（`fake.calls == 0`），而断言写的是 1。
- 该测试是 repair-001 新写的，**从未绿过**；`9c2f623` 那版是两条形状不同的测试
  （seeded `pending_audit` → 断言 0 spawn；failed replace → 断言旧状态保留）。
- 另注：按 L2-07 验收原文，该注入点其实**没触到 child 已存在之后的阶段**，
  「owner wait 事实被保留」原本没有覆盖。

### 9.3 本轮改动（只改测试）

- 新增夹具 helper `guard_state_writes(target_action, stage)`：注入**绑定到实际
  `pending_event.action` 与目标文件**（`state.json` 的 finalize 写 / `journal.jsonl` 的追加），
  **不再用「全局第几次写」猜边界**；真实 `commit_event` 照常运行，只在目标阶段失败一次，
  并记录实际触发的 action 供断言（`seen["failed"]`）。
- **原故障点保留为独立反例** `test_the_starting_reservation_that_cannot_be_committed_starts_no_child`：
  run-starting 的 finalize 失败 → 零 spawn、无 wait、`pending_audit` 与 `pending_event.action`
  保留、后续 run 被 `PENDING_AUDIT_NOT_CLEARED` 拒。
- **原名保留给真正的 post-spawn 责任测试**
  `test_proc0_16_a_pending_audit_is_never_cleared_by_a_later_event`：
  run-running 的 **journal 追加**失败（第一步 pending replace 之后）→ 退出码 2 / status
  `NOT_ADMITTED` / `admitted` False；child 恰好启动一次且由**原 owner wait 恰好一次**；
  无 terminal receipt；`pending_event` 的 id/action 不被后续事件清除；后续 run 被拒且无第二 Popen。
- 新增 `test_a_terminal_journal_failure_leaves_no_receipt_and_no_admission`：
  run-terminal 的 journal 追加失败 → 退出码 2 / `NOT_ADMITTED` / 无 receipt（payload 与文件两处都核）/
  pending 保留 / 后续 run 被拒。
- 新增 `test_a_cancel_journal_failure_keeps_the_in_flight_owner_responsible`：
  **在途真实 child**（不是 mock seed）场景下 request-cancel 的 journal 失败 → cancel 退出码 2、
  `pending_event.action == "request-cancel"`、**在途 owner 仍 wait 一次**、无第二 Popen、
  run 侧 `admitted` False、后续终局事件不得清除该 pending event。

### 9.4 复用的既有直接覆盖（逐名，不复制镜像测试）

`test_proc0_09_cancel_only_records_a_request`（在途取消的基本语义）、`test_proc0_16_a_capture_is_never_overwritten_and_rebind_is_exact`（PROC0-16 的 case 映射与名称）、
`test_proc0_16_a_state_change_during_the_preflight_refuses_the_late_client`（预检竞态零第二 spawn）、
`test_proc0_16_two_tickets_share_one_authority`（异 release / 产物根不能重置），
以及 repair-003 新增的四条（首次绑定、错 generation、既有未绑定权威、异 owner）。

### 9.5 诚实边界

- 本轮**未跑任何测试 / CLI / helper**（repair-004 明确禁止），只做 `ast.parse` 静态语法核对；
  因此「这四条新反例会绿」**没有实测依据**，只能说断言与源码逐条对齐过。
- 一个如实的观察：终局 journal 失败时，落盘的 staged state 里 `admission` 已是 `READY`
  （由 `pending_audit=True` 兜底，所有入口先查 pending）；CLI 侧 `admitted=False` / 退出码 2 /
  无 receipt ✓。若要求**落盘 state 也不得带 READY**，那是生产改动
  （`tools/run-delivery.py` 的 run-terminal 段），超出 repair-004 的写范围，请另出票。

### 9.6 当前 source5（repair-004 后，实算）

| 路径 | SHA-256 | 行数 |
|---|---|---:|
| `tools/run-delivery.py` | `ff558376d8efa7917d36b569a0fe8ab51fe4178806ff1c3fb91d12dc47869366` | 2121 |
| `tools/check-delivery-spec.py` | `976ced9c92ec44c3531cff25721b4ae6a325a20e8427de984f82b26d7ab8c820` | 1558 |
| `tests/process/test_delivery_admission.py` | `723a4ac5217e22ec8ab884f4ee0350858bf120b4738b15bf45afbe2838ab304f` | 1202 |
| `tests/process/test_delivery_handoff.py` | `e40f779b3ab4f35ed77a9562f64cf990f938ab795de8de63456ffbcbc8b6f40b` | 593 |
| `tests/process/fixtures/admission_helper.py` | `65dd48515b3ddee4bbc901ebc74aa544e5335fb75bcd9a1c09feb66c1eeaed3e` | 153 |

**这一版一次都没有被运行过**；红绿只能由 MAIN 的全新 bootstrap-012 实录给出。

## 10. repair-005 收口（pending 阶段不得发布 READY；status 不得回显可执行 READY）

票：`B/docs/process/proc-0/implementation/l2-repair-005/RELEASE.json`（WRITE_ONLY）。
允许写：`tools/run-delivery.py`、`tests/process/test_delivery_admission.py` 与本文件、handover；
**其余 654 项 recorded 输入与 6 项 protected 保护不变**（本轮逐路径实算：654 一致、2 不同、protected 6/6）。

### 10.1 生产改动（按最小裁决）

- **`commit_event` 的 pending 阶段必须 BLOCKED**：staged 落盘前写死 `admission="BLOCKED"`、
  `blocked_reason="AUDIT_INCOMPLETE"`；**只有 journal 追加与最终落盘都成功后**，最终那次写才发布
  原目标 admission。原 event id/action 不变；不自动清 pending、不修 journal、不引第二状态机。
- **`command_status` 的有效 admission fail closed**：`pending_audit` 为真时顶层 `admission` 报
  `BLOCKED`；原始事实保留在新增的 `state_admission` 与 `pending_audit` 两个字段里
  （status 仍只读、仍不重绑、不修 pending）。
- **没有新增「失败后再写一个事件去清除原责任」的路径**：终局提交失败只记 `terminal_persist_error`；
  `run-no-child` 的补记在既有 pending 存在时会被 `commit_event` 拒绝，原 pending 不会被清。

### 10.2 测试改动

- 四条故障用例（STARTING 未提交 / RUNNING journal 失败 / terminal journal 失败 / cancel journal 失败）
  全部新增**落盘非 READY** 与**有效 status 非 READY** 的断言（helper `assert_authority_is_not_executable`，
  同时核 `state_admission` 仍是原始事实）。
- **成功对照**：`test_the_first_run_binds_the_approved_release_once` 增加「完整提交后落盘
  `admission=READY`、status 有效 admission=READY、`pending_audit=false`」。
- **cancel 用例的措辞与实现按要求改正**：
  - child 是 **FakeRecorder 的 mock child**（在真实线程里调用生产 `command_run`），
    文档字符串不再称「真实 kernel child」；
  - wait 次数改用**计数**（`counting_popen` 包一层，断言 `waits["n"] == 1`），不再用布尔量；
  - finally 里释放 gate 后做 **exact join**（`thread.join()` 无超时；mock 的 wait 有界，
    因此不会残留线程）；
  - 线程结果必须带回自己的事实（`assertIn("resource_status", result)`），否则测试失败——
    **不把「未知」说成 CLEAN**。

### 10.3 只读列出的关联路径（receipt 写失败仍会把权威留 READY —— 未改，仅报告）

- 最小关联路径（只读定位，**本轮一行未改**）：
  1. `tools/run-delivery.py` 的 `_write_receipt`（约 1530 行起）：在终局事件**之后**才写 receipt；
  2. 终局提交段（`run-terminal`，约 1960 行起）：receipt 尚未落盘时，目标 admission（READY）已被发布；
  3. `admitted` 的计算（约 1989 行起）：receipt 缺失时 CLI 报 `admitted=False`，但落盘权威仍是 READY。
- 处理建议（**未实现**，等你出票）：把 receipt 的落盘移到终局提交**之前**，并把 receipt 的事实
  （event_id / sequence / 摘要）写进终局事件——这样「发布 READY」就以 receipt 已持久为前提，
  且保留本轮 `commit_event` 的 pending→journal→final 三步与「原目标 admission 只由最终写发布」的口径。
  更小的替代（终局拆成两个事件）会引入新的事件语义，我不建议。
- 我没有静默另起协议。

### 10.4 诚实边界

- 本轮**未跑任何测试 / CLI / helper**（repair-005 无此授权），只做 `ast.parse` 静态核对；
  「四条故障用例与成功对照都会绿」**没有实测依据**。
- status 的「有效 admission」是本轮**新引入**的对外口径（新增 `state_admission` / `pending_audit`）；
  已只读核过：`tools/check-delivery-spec.py` 不读 `admission`/`pending_*`，
  `tests/process/test_delivery_handoff.py` 不调 status，故现有覆盖不受影响；MAIN 若要别的口径请出票。

### 10.5 当前 source5（repair-005 后，实算）

| 路径 | SHA-256 | 行数 |
|---|---|---:|
| `tools/run-delivery.py` | `37fe226f0e4b6223cf3f251827078eb7b397aa9ca8e5712fc7cbe78dc23630ce` | 2132 |
| `tools/check-delivery-spec.py` | `976ced9c92ec44c3531cff25721b4ae6a325a20e8427de984f82b26d7ab8c820` | 1558 |
| `tests/process/test_delivery_admission.py` | `ccd8a46b659eee69444b1c2b2952996a510fdcec92eb4c32faa87587fa6b9dc8` | 1248 |
| `tests/process/test_delivery_handoff.py` | `e40f779b3ab4f35ed77a9562f64cf990f938ab795de8de63456ffbcbc8b6f40b` | 593 |
| `tests/process/fixtures/admission_helper.py` | `65dd48515b3ddee4bbc901ebc74aa544e5335fb75bcd9a1c09feb66c1eeaed3e` | 153 |

**这一版一次都没有被运行过**；红绿只能由 MAIN 的全新 bootstrap-012 实录给出。

## 11. repair-006 收口（终局事实先落 BLOCKED，receipt 绑定该事件后再发布准入）

票：`B/docs/process/proc-0/implementation/l2-repair-006/RELEASE.json`（WRITE_ONLY）。
允许写：`tools/run-delivery.py`、`tests/process/test_delivery_admission.py` 与本文件、handover；
**其余 654 项 recorded 输入与 6 项 protected 保护不变**（本轮逐路径实算：654 一致、2 不同、protected 6/6）。
**你的否决已遵守**：receipt 没有被移到终局提交之前——rev4 §7.5 的顺序（先实际 `run-terminal` 提交，
再写绑定其 event/sequence 的 receipt）保持不变。

### 11.1 实现的最小顺序

1. **`run-terminal` 先以 BLOCKED 持久化真实终局事实**：终局提交的目标准入先算出来
   （`READY` / `TERMINAL_WITH_INVALID_METADATA` / `UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY` /
   `EVIDENCE_ARTEFACT_NOT_PERSISTED`），但**提交时一律 BLOCKED**；资格原本通过时
   `blocked_reason="RECEIPT_PENDING"`（说明 receipt/admission 待完成），否则保留原 blocked_reason。
2. **按原顺序写不可覆盖 receipt**：receipt 仍绑定**已提交的 run-terminal** event/sequence；
   `_write_receipt` 增加「已存在则拒绝」（`RECEIPT_ALREADY_EXISTS`），落实「唯一不可覆盖的 per-run receipt」。
3. **receipt 成功后再发布原目标准入**：在**新的同一 authority 短事务**里发布，
   新增 journal 动作 `run-admitted`（现有 journal 动作，不是新状态机）。该事务**重读并验证**：
   无 pending、同 release SHA / owner / generation、同 run（slot.run_id）、slot 已终局、
   **原 terminal event/sequence 未变**、**receipt 实际摘要未变**；任一不符即拒绝，
   **不覆盖中间 cancel/rebind/其他事件**。
4. **失败保持 BLOCKED / 原 pending**：不补写自清事件、不重复 wait、不删除已提交的 terminal 或 receipt。
5. **payload 的 `terminal_event_id`/`terminal_sequence` 仍指原 run-terminal**；
   发布事件另用新字段 `admitted_event_id`/`admitted_sequence`/`publish_error`/`receipt_sha256` 暴露，
   **不偷换**为 `run-admitted`。

### 11.2 新增直接反例（对应你列的四条）

| 你的要求 | 直接测试 | 断言要点 |
|---|---|---|
| receipt 失败 → 非 0 且 state/status BLOCKED，下一 run 零第二 spawn | `test_a_receipt_failure_leaves_the_authority_blocked_and_starts_no_second_child` | 退出码 2 / `NOT_ADMITTED` / `admitted` False / 无 receipt / `receipt_error` 有值 / 落盘 `BLOCKED` + `RECEIPT_PENDING` / status 有效准入非 READY / 下一 run 退出码 2 且 spawn 计数不变 |
| receipt 已存在但发布事务失败 → 非 0 / pending 不清 | `test_a_failed_publish_keeps_the_receipt_and_the_blocked_authority` | 退出码 2 / `publish_error.reason=PUBLISH_FAILED` / receipt 文件仍在 / 落盘仍 `BLOCKED`+`RECEIPT_PENDING` / `pending_audit` 为假（不留悬空 pending）/ journal 有 `run-terminal` 且**无** `run-admitted` |
| receipt 到发布之间 authority 变化不能覆盖 | `test_a_publish_does_not_overwrite_an_event_that_came_in_between` | 退出码 2 / `publish_error.reason=TERMINAL_EVENT_CHANGED` / 落盘仍 `BLOCKED` / 中间事件的 history 标记仍在 / journal 有中间事件且**无** `run-admitted` |
| 正常控制 READY 且 receipt 仍绑定原 terminal | `test_the_admission_is_published_after_the_receipt_binds_the_terminal_event` | 退出码 0 / `admitted` True / `admission=READY` / receipt 的 event_id+sequence == payload 的 terminal_event_id+terminal_sequence / `admitted_event_id` 与 `terminal_event_id` **不同** / journal 同时有 `run-terminal` 与 `run-admitted` / 落盘 READY |

注入方式与前几轮一致：**绑定到真实 action / 目标文件**，不按「全局第几次写」猜边界；
`commit_event` 本体没有被 mock 掉（只在 `run-admitted` 这一动作上注入失败，其余动作走真实实现）。

### 11.3 checker / fixture 是否需要改：**不需要**（已只读核过）

- `tools/check-delivery-spec.py` 是**按 event_id 在 journal 里找事件**（`read_journal_events` +
  `candidate.get("event_id") == receipt.get("event_id")`），再核 `action == "run-terminal"`、
  sequence 相等、detail 的 capture_digests 相等；它**不要求该事件是最后一条**，也**不读 state 的 admission**。
- 因此新增的 `run-admitted` 事件与「state 的 admission 在发布前是 BLOCKED」都**不影响 checker 的链**，
  receipt 仍然绑定原 `run-terminal` 事件 ✓。**我没有改 checker 或 fixture**。

### 11.4 诚实边界

- 本轮**未跑任何测试 / CLI / helper / checker 自检**（repair-006 无此授权），只做 `ast.parse` 静态核对；
  新的发布事务与四条反例**都没有实测依据**。
- 「receipt 不可覆盖」的实现是**存在性检查 + 原子替换**（不是 O_EXCL 独占创建）：
  两次并发写同一 run_id 的 receipt 理论上仍有极窄的竞争窗口；同一 run_id 的第二次运行会被更早的
  capture 占位检查拒绝，所以正常路径不会触达。若你要更严的独占语义，请出票，我改成 O_EXCL。
- 未新增任何通用调度、签名或恢复框架。

### 11.5 当前 source5（repair-006 后，实算）

| 路径 | SHA-256 | 行数 |
|---|---|---:|
| `tools/run-delivery.py` | `ccaa60d121ca452d41d9c5bb2ee3a5d70572d57f0b600d73615fd1944160ea41` | 2205 |
| `tools/check-delivery-spec.py` | `976ced9c92ec44c3531cff25721b4ae6a325a20e8427de984f82b26d7ab8c820` | 1558 |
| `tests/process/test_delivery_admission.py` | `ea0f7e37d9e3fe9280d7b7b5836b12d9f3bc04a2420bc879a79c35794d2e70e9` | 1347 |
| `tests/process/test_delivery_handoff.py` | `e40f779b3ab4f35ed77a9562f64cf990f938ab795de8de63456ffbcbc8b6f40b` | 593 |
| `tests/process/fixtures/admission_helper.py` | `65dd48515b3ddee4bbc901ebc74aa544e5335fb75bcd9a1c09feb66c1eeaed3e` | 153 |

**这一版一次都没有被运行过**；红绿只能由 MAIN 的全新 bootstrap-012 实录给出。

## 12. repair-006 静态自查闭环（S006-01 / S006-02 / S006-03）

依据：`B/docs/process/proc-0/implementation/l2-repair-006/MAIN_STATIC_COMPLETION_RULING.json`
（同一张 repair-006 票，写范围不变：runner + admission 测试 + 两份 OWN 报告）。

### 12.1 S006-01：helper 不再把「阻塞」等同于「审计挂起」

- `assert_authority_is_not_executable` 改为：只断言**非 READY**（落盘 state 与 status 顶层），
  并把 status 的 `pending_audit` 与**真实 state** 对照（必须相等），
  **不再无条件断言 pending 为真**。
- 每个故障用例**各自**明确 pending 的期望：
  - STARTING finalize 失败 / RUNNING journal 失败 / terminal journal 失败 / cancel journal 失败
    → pending **为真**（审计未完成）；
  - receipt 写失败 → pending **为假**（终局事件已完整提交，只是收据没写成）；
  - 发布事务**入口**被拒 → pending **为假**（发布连事务都没开始）；
  - 发布事务**内部** journal 失败 → pending **为真**（staged 已落盘，审计挂起）。

### 12.2 S006-02：补上「提交中」故障层

- 保留入口层，并**改名标明层级**：
  `test_a_publish_refused_before_the_commit_keeps_the_receipt_and_the_blocked_authority`
  （诚实层级：发布事务根本没有开始）。**更正上一轮报告的说法**——那条确实在入口 mock 了
  `commit_event`，上一轮「未 mock commit_event 本体」的说法在它身上不准确。
- 新增提交中层：
  `test_a_publish_that_fails_inside_the_commit_keeps_the_pending_audit`——
  用既有 `guard_state_writes("run-admitted", "journal")` 在 **pending 第一步落盘之后**让 journal 追加失败，
  **真实 `commit_event` 照常运行**（只替换写与追加这两个 primitive）。
  断言：退出码 2 / `NOT_ADMITTED` / `publish_error=JOURNAL_APPEND_FAILED_PENDING_AUDIT` /
  pending 的 id 与 action（`run-admitted`）**不被清除** / 落盘与 status 非 READY / receipt 仍在 /
  owner wait **恰好一次**（计数）/ 后续 run 被 `PENDING_AUDIT_NOT_CLEARED` 拒且**零第二 spawn**。

### 12.3 S006-03：receipt 改为真正独占创建

- `_write_receipt` 现在是：`os.open(O_CREAT|O_EXCL|O_WRONLY, 0o600)` → `os.fdopen` →
  write / flush / `os.fsync` → `_fsync_dir`。
  - 已存在 → `RECEIPT_ALREADY_EXISTS`（**不覆盖、不删除**）；
  - 写入 / flush / fsync / close 失败 → `RECEIPT_WRITE_FAILED`，**部分文件保留在盘上并阻塞**
    （**不删除再重写**）。
- 新增两条 pure/mock 直接反例（**不跑真实 helper**）：
  - `test_the_per_run_receipt_is_created_once_and_never_overwritten`：第一次写成功；
    第二次同路径被拒（`RECEIPT_ALREADY_EXISTS`），**原文件字节不变**；
  - `test_a_failed_receipt_write_keeps_the_file_and_blocks_the_next_one`：fsync 失败 → 非成功
    （`RECEIPT_WRITE_FAILED`）；**文件保留在盘上**；下一次同路径被 `RECEIPT_ALREADY_EXISTS` 阻塞。
- 并发同路径的语义现在由 `O_EXCL` 的原子性保证（两个写者只有一个成功，另一个拿到
  `RECEIPT_ALREADY_EXISTS`）；上面两条就是它的正负证据（第一次成功 / 第二次被拒 / 失败文件保留并阻塞）。
- 既有的 receipt 写失败用例**未删**：注入点从 `atomic_write_bytes` 改成**实际 primitive**
  （`os.fdopen`），失败语义（`RECEIPT_WRITE_FAILED`、落盘 `BLOCKED`+`RECEIPT_PENDING`、
  下一 run 零第二 spawn）保持不变。

### 12.4 范围与诚实边界

- 只改 runner / admission 测试 / 两份 OWN 报告；其余 **654** 项 recorded 输入与 **6** 项 protected 未动
  （本轮逐路径实算：654 一致、2 不同、protected 6/6）。
- 未新增调度、通用持久层或新源路径；未跑任何测试 / CLI / helper / Git。
- 本轮同样**只有 `ast.parse` 静态核对**；这些反例与改动**都没有实测依据**。

### 12.5 当前 source5（repair-006 静态自查后，实算）

| 路径 | SHA-256 | 行数 |
|---|---|---:|
| `tools/run-delivery.py` | `2ada68816b32b9c68e6f6f342de0b02ad7384f7cbb59bc9c8f3600e56a8a2848` | 2226 |
| `tools/check-delivery-spec.py` | `976ced9c92ec44c3531cff25721b4ae6a325a20e8427de984f82b26d7ab8c820` | 1558 |
| `tests/process/test_delivery_admission.py` | `0b0d2a292e83196b59f58305790231a79870ea3b2ebde42a191671efa869b91f` | 1442 |
| `tests/process/test_delivery_handoff.py` | `e40f779b3ab4f35ed77a9562f64cf990f938ab795de8de63456ffbcbc8b6f40b` | 593 |
| `tests/process/fixtures/admission_helper.py` | `65dd48515b3ddee4bbc901ebc74aa544e5335fb75bcd9a1c09feb66c1eeaed3e` | 153 |

**这一版一次都没有被运行过**；红绿只能由 MAIN 的全新 bootstrap-012 实录给出。

## 13. repair-007 收口（cancel 用例的同步点修正：pure/mock，生产锁语义未改）

票：`B/docs/process/proc-0/implementation/l2-repair-007/RELEASE.json`（WRITE_ONLY）。
允许写：**仅** `tests/process/test_delivery_admission.py` 与两份 OWN 报告；
其余 **655** 项 recorded 输入与 **6** 项 protected 保护不变（本轮逐路径实算：655 一致、1 不同、protected 6/6）。
**生产锁语义一字未改**（`tools/run-delivery.py` 仍是 `2ada6881…`）。

### 13.1 bootstrap-008 的真实结果（本次修订的由来）

- 票 SHA `ba18a3108b31168ccdeb5d5ecfca2f0fff80a40a87f357f37e52607b446c50e7`、generation 8、
  base_head `8f309a5d4e52a05b51c576b144426c7a307852b7`、recorded 656 / protected 6。
- B1 实跑（唯一一次；原 recorder FIRST、无 timeout、无后台、cwd=W）：
  observer **2**；inner 1；recorder wait 1；resource_status **CLEAN**
  （observed_members `[]`、vanished 0、undeterminable 0）；epoch 取得、identity_error null；
  六原件齐全；`source_pre == source_post`；`protected_pre == protected_post`；
  `source_changed: []`、`source_added: []`；`metadata_ok: false`。
- `Ran 45 tests in 13.808s` → `FAILED (failures=1)`：唯一失败
  `test_a_cancel_journal_failure_keeps_the_in_flight_owner_responsible`（第 1210 行）
  `AssertionError: 'LOCK_HELD_UNRECOGNISED' != 'JOURNAL_APPEND_FAILED_PENDING_AUDIT'`。
  该行之前的断言**全过**（含 `len(fake.calls) == 1`：在途 child 确已返回、owner 确在等待）。
  **其余 44 条全绿**，含 repair-006 新增的全部反例（receipt 独占创建 / receipt 写失败保留并阻塞 /
  发布事务内部 journal 失败 / 发布入口拒绝 / receipt 失败后 BLOCKED+RECEIPT_PENDING /
  receipt 与发布之间的 authority 变化不被覆盖 / 正常控制 READY 且 receipt 仍绑定原 terminal）。
- **B2、B3 NOT_RUN**（按 failure_policy 立即停）。

### 13.2 成因（只读定位）

- 我的用例轮询 `slot.phase == "RUNNING"`；但 run-running 提交的**最终 state 落盘在 authority 短锁事务之内**
  （`with AuthorityLock(authority):` 包住 `commit_event`），而 `AuthorityLock.__exit__`
  （约 447-458 行）在该事务**之后**才 unlink 锁文件。
- 于是轮询可能在**锁仍被在途 owner 持有**时看到 RUNNING；随即发出的 request-cancel 以
  `O_CREAT|O_EXCL` 开锁 → 锁文件仍在 → **LOCK_HELD_UNRECOGNISED**。
- 这**不是生产缺陷**：短锁事务期间其他入口被拒是既有且合同一致的行为（锁从不被删；
  既有 `test_proc0_04` 断言同一 reason）。缺陷在我的用例**没等锁释放就发取消**。

### 13.3 本轮改法（按你的裁决：不是只加 lock.exists 轮询，而是确定性的同步点）

- 在该用例已有的 `counting_popen` 返回 child 的 `counted` wait 里增加独立的 **`wait_entered` Event**：
  **先累计 wait 次数 → set event → 再调原 FakeRecorder wait**。
- 依据（已静态读过生产路径）：生产调用 `owned.wait()` 发生在 `with AuthorityLock` **退出之后**，
  所以这个同步点同时证明「owner 已在等待」与「短锁已释放」。
- 主测试**有界等待**该 event（`wait(20)`），随后核：**实际 RUNNING**、**pending false**、
  **authority 的 lock 文件不存在**、`fake.calls == 1`，然后**只发一次** request-cancel。
- 保留原有全部断言：精确的 journal 失败原因 / pending 的 id 与 action 不被清 / 非 READY /
  恰一次 wait / 零第二 spawn；finally 释放原 gate 并**同 owner exact join**。
- **没有**提前 mock 清锁、**没有**重试取消、**没有**加 sleep 求绿。
- owner 若提前异常：event 不会触发 → `assertTrue(wait_entered.wait(20))` **明确失败**，
  finally 仍释放 gate 并 join 同一线程（不遗留线程），**不伪称在途**。
- 其余 44 条用例一字未动；本轮是 **pure/mock 同步修正**，不改生产语义。

### 13.4 范围与诚实边界

- 只改 admission 测试 + 两份 OWN 报告；655 recorded 输入与 6 protected 未动（实算如上）；生产文件未动。
- 未跑任何测试 / CLI / helper / Git；本轮**只有 `ast.parse` 静态核对**。
  这条用例**没有实测依据**——它正是在 bootstrap-008 实跑中失败的那一条，修法按你的裁决改，
  尚未被任何门运行过。

### 13.5 当前 source5（repair-007 后，实算）

| 路径 | SHA-256 | 行数 |
|---|---|---:|
| `tools/run-delivery.py` | `2ada68816b32b9c68e6f6f342de0b02ad7384f7cbb59bc9c8f3600e56a8a2848` | 2226 |
| `tools/check-delivery-spec.py` | `976ced9c92ec44c3531cff25721b4ae6a325a20e8427de984f82b26d7ab8c820` | 1558 |
| `tests/process/test_delivery_admission.py` | `f767d0df7d99df912a1e846eba12e223165861b648724199965910d660e8b0b7` | 1444 |
| `tests/process/test_delivery_handoff.py` | `e40f779b3ab4f35ed77a9562f64cf990f938ab795de8de63456ffbcbc8b6f40b` | 593 |
| `tests/process/fixtures/admission_helper.py` | `65dd48515b3ddee4bbc901ebc74aa544e5335fb75bcd9a1c09feb66c1eeaed3e` | 153 |

**这一版一次都没有被运行过**；红绿只能由 MAIN 的全新 bootstrap-009 实录给出。

## 14. repair-008 收口（checker 的 stage_sha 显式传参；持久化失败必须阻断准入；handoff 两条用例的构造修正）

票：`B/docs/process/proc-0/implementation/l2-repair-008/RELEASE.json`（WRITE_ONLY，合并票）。
允许写：**runner、checker、handoff 测试、admission 测试（只新增 B 的直接负例）** 与两份 OWN 报告；
其余 **652** 项 recorded 输入与 **6** 项 protected 保护不变（本轮逐路径实算：652 一致、4 不同、protected 6/6）。

### 14.1 bootstrap-009 的真实结果（本次修订的由来）

- 票 SHA `97a65edccbf874dfd17236f03ebeba422ba35e15a4b2598920c0c0d8e61c8c9f`、generation 9、656/6。
- **B1 绿**：observer **0**；inner 0；recorder wait 0；resource_status **CLEAN**
  （observed_members `[]`、vanished 0、undeterminable 0）；epoch 取得、identity_error null；
  metadata_ok true；六原件齐全；`source_pre == source_post`；`protected_pre == protected_post`；
  `source_changed: []`、`source_added: []`；日志 `Ran 45 tests in 8.181s` → **OK**。
  sidecar `proc0-l1-009-b1.json`（sha `8c41ab4d7b28cb57130e4428d30816708d80a9bf3e6d0c90a968adec0364884e`）；
  capture `proc0-l1-admission-009.*`（.txt `3f233a91…`、.result `d88f6597…`、.cmd `ef019a0a…`、
  .inputs `f7b178eb…`、.claim `5ffa5d3e…`、.exit `9a271f2a…`）。**这只记该套件的 L1 结果。**
- **B2 红**：observer 2；inner 1；recorder wait 1；resource_status CLEAN；metadata_ok false；
  六原件齐全；无漂移；`Ran 18 tests in 1.866s` → `FAILED (failures=2, errors=11)`。
  sidecar `proc0-l1-009-b2.json`（sha `fbd14c6567676a7f0208d9b78cb6e954205d8bbeac41efe94a98051ff0199689`）；
  capture `proc0-l1-handoff-009.*`（.txt `e0caa3e5…`、.result `b3f381c7…`、.cmd `b226fa40…`、
  .inputs `f7b178eb…`、.claim `4e4f162d…`、.exit `4355a46b…`）。**B3 NOT_RUN。**

### 14.2 A（checker）：stage_sha 显式传参

`write_runtime_extras` 原来引用了作用域外的 `stage_sha`（`9c2f623` 那版它是 `write_capture` 的形参，
重构时丢了）→ 10 个 error 的共同根因。现改为**显式形参**，两个调用点都传**与 `write_sidecar`
同一个值** `digest(l3_path)` ✓；**checker 的判断逻辑一行未放宽** ✓。
已静态核：checker 内 `write_capture` / `write_sidecar` / `write_runtime_extras` 的定义与**全部**调用点
（1178–1198）一致 ✓；`self_test()`（1295 行）经 `build_synthetic_fixture` 用到它 ✓
（这也是 B3 会同样失败的原因）。

### 14.3 B（runner）：持久化失败被明确记账并且**阻断准入**

- `persist_error` 初值 `{"persisted": False, "reason": "RUNNING_NOT_PERSISTED", "detail": {}}`；
  **只有真实的 run-running 提交返回**才置 `{"persisted": True}` ✓。
- `AdmissionError` → `{"persisted": False, "reason": <原 reason>, "detail": …}` ✓；
  **裸 `OSError` 也被捕获** → `{"persisted": False, "reason": "RAW_" + 类型名, "detail": {"message": …}}` ✓
  （`9c2f623` 的口径 ✓）。
- payload 同时暴露 **`identity_persist`**（含 `persisted` 键）与**兼容保留**的 `identity_persist_error` ✓。
- 持久化失败 ⇒ `resource_status` 置 **UNKNOWN** + metadata problem `recorder_epoch_not_persisted`
  + metadata 无效 ⇒ state/status **BLOCKED** ✓；该判定放在组扫描**之后**，
  所以后面的空 group 观察**盖不回 CLEAN** ✓。
- 因 metadata 无效，终局目标准入不是 READY ⇒ **不发 `run-admitted`** ✓；
  receipt 的 `resource_status` 是 UNKNOWN ⇒ **receipt 不伪称资格通过** ✓（checker 也拒收非 CLEAN 的 receipt ✓）。
- 同一个 returned child 仍在 finally 里**恰好 wait 一次** ✓（未动）。

### 14.4 C（handoff 两条用例）

- **有效控制**：现在**同时给 `L3_SUCCESS` 与 `L3_EXPECTED_FAILURE` 两个 slot** ✓
  （先前那条 FAIL 正是缺证据所致 ✓；既有的 `test_the_real_runner_output_is_accepted_by_the_real_checker`
  早已用两个 slot 且在 009 中**通过** ✓）。
- **非法 root 反例**：不再靠换票制造更早的拒绝；现在用 MAIN 批准的坏 root stage，并把它在
  `approved_stage_releases` 与每条 evidence 的 `stage_release` 里**一致**更新
  （精确 path / SHA / alias 归属）⇒ checker 真正走到 root 检查并以 `artefact root is outside` 拒绝 ✓。
- **替票负例另保留**为独立用例 `test_a_substituted_stage_release_is_refused` ✓。
- 全部路径都在临时 fixture 内，**未读任何真实敏感路径** ✓。

### 14.5 新增 B 的直接负例与成功对照（admission 测试）

- `test_a_failed_running_persist_blocks_the_admission`：structured `AdmissionError` → persisted False /
  原 reason / resource UNKNOWN / metadata 无效 / state+status BLOCKED / 无 `run-admitted` /
  receipt 不声称 CLEAN / owner 仍 wait / 后续 run 零第二 spawn ✓。
- `test_a_raw_running_persist_error_is_recorded_and_blocks_the_admission`：裸 `OSError` →
  reason `RAW_OSError`，同样的阻断 ✓。
- 成功对照：既有 `test_the_first_run_binds_the_approved_release_once` 增加 persisted True /
  resource CLEAN / admitted ✓。
- 既有 pending id 不清 / 零第二 spawn 的断言一条未动 ✓。

### 14.6 四文件静态 producer→consumer / self-test 引用核查

- 四个文件均 `ast.parse` 通过 ✓。
- **runner**：`persist_error` 的全部引用点（初值、成功、AdmissionError、OSError、组扫描后的覆盖、
  slot、payload 两个键）一致 ✓。
- **checker**：`write_capture` / `write_sidecar` / `write_runtime_extras` 的定义与全部调用点一致 ✓；
  `stage_sha` 在两个调用点与 `write_sidecar` 同值 ✓。
- **handoff**：`build_final` 的 7 个调用点与其 `(stage_path, stage_sha, payloads)` 形状一致 ✓；
  payload 元组 `(payload, slot_id, command_id, run_id, basename, artifact)` 一致 ✓。
- **admission**：新增断言用到的 payload 键（`identity_persist` / `identity_persist_error` /
  `metadata_problems` / `admitted_event_id` / `resource_status` / `admission` / `admitted`）
  全部存在于 runner 的 payload ✓。

### 14.7 范围与诚实边界

- 只改四个允许路径 + 两份 OWN 报告；652 recorded 输入与 6 protected 未动（实算如上）。
- 未跑任何测试 / CLI / helper / Git；本轮**只有 `ast.parse` 静态核对**。这些改动**都没有实测依据**；
  尤其 B 的三条语义（persisted 记账、阻断准入、不发 `run-admitted`）要由 010 的实录回答。

### 14.8 当前 source5（repair-008 后，实算）

| 路径 | SHA-256 | 行数 |
|---|---|---:|
| `tools/run-delivery.py` | `0c5cc54f345add636df36126e22ad830cea898d32cfa845c0e43d9c31c24b597` | 2238 |
| `tools/check-delivery-spec.py` | `84cfb386beca8b03b3f33be4e804ed5d941c5c3408b0255b8e81e0e3e1e2d58a` | 1558 |
| `tests/process/test_delivery_admission.py` | `926ea364ad61d14e46b9f3698f41f752dde79252c9b99f385b2f03cbf159ba28` | 1505 |
| `tests/process/test_delivery_handoff.py` | `4449286151c2e410456fb6ee7bc5d30a7754c7c3ced78ec1b96b65ae40057446` | 621 |
| `tests/process/fixtures/admission_helper.py` | `65dd48515b3ddee4bbc901ebc74aa544e5335fb75bcd9a1c09feb66c1eeaed3e` | 153 |

**这一版一次都没有被运行过**；红绿只能由 MAIN 的全新 bootstrap-010 实录给出。

## 15. repair-009 收口（checker 把 sidecar 与原件 capture 闭链；每条自检负例的静态穿透清单）

票：`B/docs/process/proc-0/implementation/l2-repair-009/RELEASE.json`（WRITE_ONLY）。
允许写：**仅** `tools/check-delivery-spec.py` 与两份 OWN 报告；
其余 **655** 项 recorded 输入与 **6** 项 protected 保护不变（本轮逐路径实算：655 一致、1 不同、protected 6/6）。
runner 与两个测试文件**一字未动**。

### 15.1 bootstrap-010 的真实结果（本次修订的由来）

- 票 SHA `df9396a6b17e05c21ec47e3b8faa80b1abaf1f9561a5015895a800262014ff02`、generation 10、656/6。
- **B1 绿**：observer **0**；inner 0；recorder wait 0；resource_status **CLEAN**；metadata_ok true；
  六原件齐全；无漂移；`Ran 47 tests in 4.828s` → **OK**。
  sidecar `proc0-l1-010-b1.json`（sha `7b3fdc2c44981b0a527a85bb28fe08a2b3947f27e712c5d3eb12c6522d984671`）；
  capture `proc0-l1-admission-010.*`（.txt `787ec7b7…`、.result `a37846db…`、.cmd `45636265…`、
  .inputs `6f113c91…`、.claim `157d3fbf…`、.exit `9a271f2a…`）。**只记该套件的 L1 结果。**
- **B2 红（只剩 1 条）**：observer 2；inner 1；recorder wait 1；resource_status CLEAN；metadata_ok false；
  六原件齐全；无漂移；`Ran 19 tests in 1.911s` → `FAILED (failures=1)`（**18 通过**）。
  唯一失败：`test_the_real_checker_self_test_completes_with_its_established_negatives`
  → `AssertionError: sidecar_inner_differs_from_originals must be rejected`。
  sidecar `proc0-l1-010-b2.json`（sha `795fdbff549fad73bebd5ad87766f5eeec4a5a5bade1b5eb7aa856f29422ce99`）；
  capture `proc0-l1-handoff-010.*`（.txt `a2cf2f06…`、.result `19e14afb…`、.cmd `89c007d5…`、
  .inputs `6f113c91…`、.claim `5f62b6ea…`、.exit `4355a46b…`）。**B3 NOT_RUN。**
- repair-008 的 checker 改动**生效**：此前 10 个 `NameError` error 全消，handoff 套件从
  11 error + 2 fail 变成 1 fail ✓。

### 15.2 checker 的改动

- `check_sidecar` 现在**显式接收已验证的 `capture_result`**（`check_evidence` 里它本就先于
  `check_sidecar` 算出，含 `inner_exit_actual`）✓。
- **所有层**：sidecar 的 `inner_exit` 必须是严格整数且**等于原件 capture 的真实 inner**；
  原件 capture 无效或缺 inner 时**报明确问题**（不被缺省值 0 洗白）✓。
- **outer** 必须遵守合同编码（`outer == inner & 255` ✓ 既有）**并与同 sidecar cleanup 的实际 wait 事实
  （`waited_returncode`）一致** ✓；cleanup 缺该事实时报**独立的问题**（不与 inner 问题混成一种形态）✓；
  outer 只由 expected exit 伪造是不被接受的（outer 只与 cleanup 的实测 wait 比对 ✓）。
- **相邻同类遗漏（同票最小修订，逐条报告）**：失败凭据（credential）的 `cleanup.source` 与 sidecar 的
  `cleanup_source` 逐字段比对时**少了 `waited_returncode`** ⇒ 凭据的 wait 事实此前没有与 sidecar 闭合；
  现已把该字段纳入同一比对（沿用既有错误措辞 "cleanup source differs from the sidecar" ✓，未新造形态）✓。
- **既有 `sidecar_inner_differs_from_originals` 负例与全部自检保持原样**，未改任何预期求绿 ✓。

### 15.3 本轮要求的静态核查（不是只补第一条）

- **符号作用域扫描**（`symtable`：所有被当作全局引用、但既非模块级定义也非内建的名字）：
  checker、runner、两个测试文件**均无未定义全局引用** ✓（`stage_sha` 那一类缺口已不复存在 ✓；
  测试文件里的 `__file__` 是解释器注入的模块全局，非缺口 ✓）。
- **调用形状扫描**（AST：每个本地调用的位置参数个数 vs 被调函数签名）：
  checker 与 runner **每一处本地调用都与签名一致** ✓；checker 三个 fixture helper
  （`write_capture` / `write_sidecar` / `write_runtime_extras`）的**全部**调用点参数齐备 ✓。
- **每条自检负例的 producer→consumer 拒绝点**：24 条负例逐条已穿透（清单见交还消息），
  缺口只有「BOOTSTRAP 层 sidecar ↔ 原件 capture」这一段 ✓，其余 23 条的拒绝点既有 ✓。
- **正控恢复**：`reject()` 每条负例后 `restore(snapshot)` 再核正控，正控必须始终可被接受 ✓；
  合成 fixture 的 sidecar inner 与 cleanup wait 事实自洽 ⇒ 新比较不影响正控 ✓。

### 15.4 范围与诚实边界

- 只改 checker + 两份 OWN 报告；655 recorded 输入与 6 protected 未动（实算如上）；runner 与测试未动。
- 未跑任何测试 / CLI / 自检 / helper / Git；本轮**只有静态核对**。新的闭链比较**没有实测依据**。

### 15.5 当前 source5（repair-009 后，实算）

| 路径 | SHA-256 | 行数 |
|---|---|---:|
| `tools/check-delivery-spec.py` | `141c0ebb1fd026509862264d77001b47806b4739bcc92e9484676bb8ad5a153a` | 1586 |
| `tools/run-delivery.py` | `0c5cc54f345add636df36126e22ad830cea898d32cfa845c0e43d9c31c24b597` | 2238 |
| `tests/process/test_delivery_admission.py` | `926ea364ad61d14e46b9f3698f41f752dde79252c9b99f385b2f03cbf159ba28` | 1505 |
| `tests/process/test_delivery_handoff.py` | `4449286151c2e410456fb6ee7bc5d30a7754c7c3ced78ec1b96b65ae40057446` | 621 |
| `tests/process/fixtures/admission_helper.py` | `65dd48515b3ddee4bbc901ebc74aa544e5335fb75bcd9a1c09feb66c1eeaed3e` | 153 |

**这一版一次都没有被运行过**；红绿只能由 MAIN 的全新 bootstrap-011 实录给出。

## 16. bootstrap-011：三门**同源全绿**（第一次）

- 票 SHA `b3af751747094af3c89a7c2bef633d195a2ad8a5911b91a5e76f03750c642f2b`、generation 11、
  base_head `8f309a5d4e52a05b51c576b144426c7a307852b7`、recorded 656 / protected 6；
  票内 pin 的两个源码 SHA 与我报的完全一致（checker `141c0ebb…`、runner `0c5cc54f…`）✓。
- 三门**依次**执行，由原 observer 调原 recorder FIRST；无 timeout、无后台、cwd = W。

| 门 | 内层命令 | 测试数 | observer | inner | recorder wait | resource | metadata_ok | 六原件 | 漂移 |
|---|---|---|---:|---:|---:|---|---|---|---|
| B1 | `tests/process/test_delivery_admission.py` | `Ran 47 tests` → **OK** | **0** | **0** | **0** | **CLEAN**（observed_members `[]`、vanished 0、undeterminable 0） | **true** | 6/6 | 无（`source_pre == source_post`、`protected_pre == protected_post`、`source_changed []`、`source_added []`） |
| B2 | `tests/process/test_delivery_handoff.py` | `Ran 19 tests` → **OK** | **0** | **0** | **0** | **CLEAN** | **true** | 6/6 | 无 |
| B3 | `tools/check-delivery-spec.py --self-test` | `negative_branches` **25**（24 条负例 + `complete_packet_admitted`），`business_acceptance: false` | **0** | **0** | **0** | **CLEAN** | **true** | 6/6 | 无 |

- 原件与 sidecar（**全部保留未动**）：
  - B1 capture `proc0-l1-admission-011.*`（.txt `38755d67…`、.result `2dfdc41e…`、.cmd `75d02ac3…`、
    .inputs `8f92f69a…`、.claim `5dcae071…`、.exit `9a271f2a…`）；
    sidecar `proc0-l1-011-b1.json`（sha `d63a78186177abd475ddd8a8322ad1fc52b06a6bd142c8b4cc4b3c15d4c4f574`）。
  - B2 capture `proc0-l1-handoff-011.*`（.txt `6b4583fc…`、.result `c517b6ca…`、.cmd `2b1b07bc…`、
    .inputs `8f92f69a…`、.claim `8d598cb3…`、.exit `9a271f2a…`）；
    sidecar `proc0-l1-011-b2.json`（sha `b1b51b2b6b5a5dba7c43ec2a7537f479163566ed5e13ba30d48d440a0e8015e5`）。
  - B3 capture `proc0-l1-checkself-011.*`（.txt `1328620d…`、.result `d1e6f391…`、.cmd `85852b75…`、
    .inputs `8f92f69a…`、.claim `d9e407af…`、.exit `9a271f2a…`）；
    sidecar `proc0-l1-011-b3.json`（sha `8397d70c032a22f0b397f8d67c0405a948d65bf1e7bec1eec7cbd86c66aea45a`）。
- **这只是 L1 三门（pure/mock）的实际结果**：**不构成** L2 独立源码复审、L3（真实 helper / 双客户争抢 /
  在途取消）、R6、产品 runtime 或任何业务验收的结论；**我不自签** L2/L3/PROC0/R6 ✓。
  PROC-0、R6、N1N2、V1 各自原门状态不变 ✓。
- 001–010 的失败原件与 sidecar 全部保留未动 ✓。

## 17. 合并修订 l2-repair-006（R2-01..06 一次整批闭环；2026-11-23）

票：`B/docs/process/proc-0/l2-consolidated-repair/implementation/RELEASE.json`
（`MAIN_PROC0_CONSOLIDATED_R2_01_06_REV5`，WRITE_ONLY）。允许写：**五个源码**
（runner、checker、admission 测试、handoff 测试、helper fixture）与两份 OWN 报告；
**其余 651 项 recorded 输入与 8 项 protected 保护不变**（本轮逐路径实算：651 一致、8 一致、
5 个允许路径变更、0 缺失）。基线 `4f7387292c96055ba3a54095b67e627e722b10e8`。
权威补充：`docs/process/proc-0/l2-consolidated-repair/APPROVED_CONSOLIDATED_CONTRACT.md`
（SHA `0d3e737d9fb25fcbdde184f71562e332870e0e7ddf7058e33aa97aeedcc7bc5f`）的 D1..D6 与 §7，
合同 rev5 `98ccfe9747d238082eca2bbca4e39733608b412a43e5ee9bed26f8ac320f7201`。
**本轮没有运行授权**：未跑任何测试 / CLI / checker 自检 / 真实 helper / FS 能力 / R6，未做 Git。

### 17.1 逐项闭环

**R2-01（PROC0-08/10，child 责任）**：`Popen` 返回后的同 owner finally 覆盖日志 close、身份读取、
RUNNING 提交与全部后处理，真实 wait 恰一次；父日志 close 的 **OSError 与其它普通 Exception 都被记录**
（原 phase/type/reason），不再被吞掉，也不再让异常越过 wait；close 事实使 metadata 无效、
admitted=false，**但资源状态仍由真实 epoch/group 决定**（不因日志错捏造 UNKNOWN，也不把未持久 epoch
洗成 CLEAN）；未返回对象且明确创建失败才是 NO_CHILD。

**R2-02（PROC0-04/05/06/16，状态矩阵与权威在场）**：state 升级为 `narralens.proc0-state@2`，
新增 `committed_head={sequence,event_id}` 与 `late_cancel_requests`；校验从"必填类型"扩展到
**交叉关系**：phase/slot/lease/head/pending 的矩阵、slot 必填字段与 publication、pending 必须 BLOCKED
且带完整 pending_event、无 pending 不得残留 pending_event、非 pending 的 state 必须与 head 一致、
READY 不得带 lease/活动 slot/未完成 publication。**空 slot 对象与缺必填项一律拒绝**。
state 在场判定改为 lstat：**悬空链接/不可读/坏祖先不是 absent**；state 缺失但 journal 或未知旧锁在场
⇒ `AUTHORITY_HISTORY_UNRESOLVED`，**不是新项目**；`run`/`begin-write`/`rebind`/`status` 同口径。

**R2-03（PROC0-03/14/15，路径与单次读取）**：runner 的标识符改为 ASCII `fullmatch`
（不再接受终止换行、Unicode、斜杠、点）；capture 每个 suffix 的占位用 lstat 判定，
**悬空 suffix 是占用者**；checker 对每个 suffix 单独做 canonical 核验（越界即拒、**零内容读取**），
六个原件**只读一次**，解析与摘要用同一份字节；派生凭据只引用同一已核对象。

**R2-04（PROC0-10/12/13/14/15/16，全链闭合）**：checker 新增 committed head 历史核验
（无 pending、无锁在场、state 格式为 @2、journal 前缀连续/唯一/previous_head 相接、head 之外多余行拒绝）
与 **run-admitted 事件**核验（恰一条、严格晚于 terminal、绑定 terminal id/sequence 与 receipt 实际摘要、
位于 head 以内、terminal 与发布之间只允许同锚 late cancel）；sidecar 的 capture_digests 必须等于
**原件实际字节摘要**（改一个 .cmd 字节即被拒）；epoch/cleanup/credential outer 与 runtime 格式逐项核验。

**R2-05（PROC0-04/05/08/09/16，提交边界与发布）**：`commit_event` 改为分段可观测提交
（staged BLOCKED+pending 带旧 head → journal 追加/flush/fsync → final 临时文件 write/flush/fsync/close →
同目录 replace → authority 目录 fsync），并返回固定观察字段
（commit.outcome/event_id/sequence/replacement/durability、cleanup、clearance）；锁改为**前置持久独占**
（O_EXCL + 身份写入 + 文件 fsync + 目录 fsync），释放时**核本事务锁身份**才 unlink，
别人的锁不可删、身份不可观察则留锁（RELEASED/HELD/UNKNOWN）。staged 已写后的任何失败**保留原锁**
（所有后续入口被同一屏障阻塞）；replace 后目录同步错 ⇒ `COMMIT_DURABILITY_UNKNOWN`（留锁）。
发布改为 `NONE → PENDING → COMMITTED` 的 slot 事实：终局事实先以 BLOCKED 落盘（资格通过时
`RECEIPT_PENDING`），receipt 绑定该 terminal event 后，在**新的同一短锁事务**里发布原目标准入
（新动作 `run-admitted`），发布事务重读并核 release/owner/generation/run、terminal 锚、
receipt 实际摘要、原 head 前缀与无 pending；**PENDING 或 BLOCKED 的发布阻止 begin-write/rebind/新 run**
（`RECEIPT_PENDING` / `PUBLICATION_BLOCKED`）；晚到取消单列 `late_cancel_requests`，
不改 terminal 锚与在途 cancel 位；发布锁只允许原 owner 在 2.0 秒内按 ≤50ms 间隔有限重取，
到期 `PUBLISH_LOCK_BUSY` 且不清别人的锁。

**R2-06（PROC0-04/09/13，helper 真实根）**：helper 的可信根取**运行 cwd 的真实根**，
并核自身真实位置在同一 project 的 `tests/process/fixtures/admission_helper.py`；
barrier root 只允许真实 project 的 `var/process-admission/selftest` 下的**一个新具名子根**；
拒绝 dot-dot、父/末端链接、异 project、selftest 根自身、非 ASCII 名与悬空 marker；
held/release 用 lstat 判定（悬空 marker 是占用者）；有限正时长与独占创建保持。

### 17.2 内部格式与观察字段

state / runtime sidecar / credential / terminal receipt 升级为 @2，journal 事件为 `narralens.proc0-event@2`
（release@3 与原 recorder 版本不变）；旧 state/runtime **不隐式迁移**，按
`UNSUPPORTED_AUTHORITY_FORMAT` / `UNSUPPORTED_RUNTIME_EVIDENCE` 拒绝并交 MAIN。
旧 L2-01..09 与原 16 case 保留，R2-01..06 的义务映射见 `CASE_OBLIGATIONS.json`（§7 的保守取舍
覆盖其中"无锁 pending 可证旧 head"的可选要求，其余六项义务不减少）。

### 17.3 直接反例与正控（逐条对应 required_negatives）

| finding | 直接用例 |
|---|---|
| R2-01 | `test_a_parent_log_close_error_keeps_the_wait_and_blocks_the_run`、`test_an_ordinary_error_at_the_log_close_still_waits_once` |
| R2-02 | `test_an_inconsistent_authority_state_is_refused_everywhere`、`test_a_dangling_state_entry_is_not_a_fresh_project`、`test_a_missing_state_with_a_journal_is_not_a_fresh_project` |
| R2-03 | `test_unsafe_capture_names_are_refused_before_any_spawn`、`test_a_dangling_capture_piece_is_an_occupant`、`test_a_capture_piece_that_leaves_the_recorder_directory_is_refused`（checker 侧） |
| R2-04 | `test_a_changed_original_piece_is_refused_by_the_real_checker`、`test_a_receipt_without_a_committed_admission_is_refused`、`test_a_pending_audit_refuses_every_piece_of_evidence` |
| R2-05 | `test_a_journal_failure_keeps_the_staged_event_and_the_barrier`、`test_a_receipt_failure_keeps_the_publication_open_and_blocks`、`test_a_late_cancel_keeps_the_terminal_anchor_and_the_publication` |
| R2-06 | `test_the_helper_barrier_validation_is_bounded`、`test_the_helper_barrier_refuses_a_link_in_its_own_path` |

正控：既有 45 条 admission 用例与 19 条 handoff 用例保留，既有 checker 自检 24 条负例保留，
只按合同改变语义处改写（合成 fixture 现在写 @2 格式、连续 journal、state 与 run-admitted 事件）。

### 17.4 静态核查（本轮唯一的验证手段）

- **符号作用域扫描**（symtable：被当作全局引用却既非模块级定义也非内建的名字）：
  四个文件**无未定义全局引用**（`__file__` 是解释器注入的模块全局，非缺口）；
  扫描过程中**确实抓到并修掉了**三处（checker 的 `terminal_event`，以及 `STATE_FILENAME`/
  `LOCK_FILENAME` 两个常量原先缺失）。
- **调用形状扫描**（AST：本地调用的位置参数个数 vs 被调函数签名）：runner 与 checker
  **每处本地调用都与签名一致**。
- **跨文件交叉核查**（格式串、状态字段、slot 字段、journal 动作、拒绝理由、用例名）：
  全部到位；该核查**抓到并修掉了**三处遗漏（checker 未读 publication/terminal/锚、
  未知 late-cancel 动作、handoff 未断言 helper 的可信根）。
- 五个文件均 `ast.parse` 通过。

### 17.5 诚实边界与剩余风险

- **本轮一行代码都没有被执行过**：没有测试、没有 CLI、没有 checker 自检、没有真实 helper、
  没有 FS 能力验证、没有 Git。因此本节只能证明"实现与断言按合同逐条对齐且静态自洽"，
  **不能**证明行为正确；红绿只能由 MAIN 冻结后的 bootstrap-008 实录给出。
- 风险清单：①分段提交与持久锁在真实文件系统上的语义（O_EXCL、目录 fsync、unlink 失败三分支）
  **未经任何实测**，MAIN 保留的 FS 能力验证门仍是决定性的一步；②`committed_head` 历史核验采用
  保守口径（任何 pending 一律拒绝全部证据），这会降低挂起事务期间的审计可用性，是合同的明确取舍；
  ③发布锁 2.0 秒窗口只允许原 owner 重取，其他入口仍立即 `LOCK_HELD_UNRECOGNISED`；
  ④checker 对 sidecar/credential/receipt 的 @2 格式是硬要求，旧 @1 运行证据一律被拒（不迁移）；
  ⑤`helper_is_in_project` 依赖 helper 的真实文件位置，若 fixture 被复制到别处则该校验会失败（预期）。
- 未跑 L3（真实 helper / 双客户 / 在途取消）、未跑 R6、未做任何业务验收；
  **不自称** L2/L3/PROC0/R6 通过。

### 17.6 当前 source5（合并修订后，实算）

| 路径 | SHA-256 | 行数 |
|---|---|---:|
| `tools/run-delivery.py` | `89f4d5d88e12824a95aca7026a7829a42da3beb7aa126a1055eafd6804131d1b` | 2805 |
| `tools/check-delivery-spec.py` | `6ac276b4e743d858dafadf11b48b60b058783ec2f5adfe6723419d15fc92efb4` | 1864 |
| `tests/process/test_delivery_admission.py` | `ee27052442db834740d7fdcf05545b14b8680a6d4f5a3ac5dd842e1febceaf30` | 1680 |
| `tests/process/test_delivery_handoff.py` | `848bb8e4e4c4f0a4c3cab58bc2adf0d135ea21ef00d708fc4e795a1e6878d1bc` | 738 |
| `tests/process/fixtures/admission_helper.py` | `32c94631d282166b4b3609f6d541fa0f5eaf07a8efae30e5a133db226eab96dc` | 220 |

## 18. 恢复票下的静态收口（C-01..08 闭环 + 逐项映射；2026-11-27）

票：`/mnt/c/workspace/videoworkline/Narralens/docs/process/proc-0/l2-consolidated-repair/implementation/RESUME_20261127.md`
（恢复 WRITE_ONLY 票；基线 `bb1e53377511fc48f5bb5817b2c7d424ac7c595c`）。
合同与义务：`APPROVED_CONSOLIDATED_CONTRACT.md`（D1..D6 + §7）、
`CASE_OBLIGATIONS.json`、`MAIN_STATIC_SCOPE_REVIEW_01.json`（C01..08）、
`RESUME_20261127_STATIC_RECHECK.json`（对当前字节的复核）。

### 18.1 观察到的基线与当前工作区（分开陈述）

| 项 | 事实 |
|---|---|
| 开工基线 | `bb1e53377511fc48f5bb5817b2c7d424ac7c595c`（`WIP(proc0): preserve unaccepted consolidated repair interrupted by fresh Claude 429`） |
| 第一轮恢复开工时 `git status --short` | **空**（上一轮被中断的合并修订由 MAIN 以保全提交收下，未丢内容） |
| **本轮（第三轮）接手时** | 接手时工作区**已有 7 个未提交改动**（五个允许源码 + 两份 OWN 报告），本轮在该状态上继续，未 reset、未重写旧工作 |
| 上一 writer | `ctx_047f5eb75dc0`，经 Orca worker-show 确认 stopped / exited / released ✓ |
| 当前工作区 | **6 个文件被改**（五个允许源码 + 两份 OWN 报告中的一份 → 见 18.5 的准确列表）；无其它改动、无未跟踪残留、无 reset/stash/清理 |
| 保护面 | `RELEASE.json` 的 **651 项 protected_recorded_source** 与 **8 项 protected_inputs** 逐件重算摘要 **零差异** ✓；`contracts/`、`src/`、依赖、配置、原 recorder、历史证据、`CONTRACT.md`、既有 release **一字未动** ✓ |
| 本轮允许写 | 五个工具/测试源码 + 两份 OWN 报告（其余 652 项 recorded 输入与 8 项 protected 保护）✓ |
| 本轮禁止 | 未跑任何测试 / 命令 runner / 真实 helper / FS 能力 / 产品渲染；**未做任何 Git 变更** ✓ |

### 18.2 R2-01..06 的逐项映射（生产检查点 → 直接用例 → 注入 primitive → hit 断言 → 预期落盘/CLI/状态/锁/owner wait）

| finding | 生产检查点（写在何处） | 直接用例 | 真实注入 primitive | 目标 hit 断言 | 预期 disk / CLI / status / lock / owner wait |
|---|---|---|---|---|---|
| R2-01 | `tools/run-delivery.py` run 路径：日志 close 的错误记录、贯穿的 owner finally、metadata 无效 | `test_a_parent_log_close_error_keeps_the_wait_and_blocks_the_run`、`test_an_ordinary_error_at_the_log_close_still_waits_once` | 内建 `open` 的 `close` 被替换为抛错（OSError 与普通 Exception 各一） | `metadata_problems` 含 `parent_log_close_failed` | disk：BLOCKED；CLI：exit2 / admitted false；status：非 READY；lock：已释放；owner wait：**恰好一次**、无 NO_CHILD |
| R2-02 | state@2 的严格交叉矩阵、`committed_head`、lstat 在场判定、`AUTHORITY_HISTORY_UNRESOLVED` | `test_an_inconsistent_authority_state_is_refused_everywhere`、`test_a_dangling_state_entry_is_not_a_fresh_project`、`test_a_missing_state_with_a_journal_is_not_a_fresh_project` | 手工写 state（空 slot）、悬空 symlink、只有 journal 的权威 | 拒绝理由 ∈ {STATE_SCHEMA_INVALID, AUTHORITY_HISTORY_UNRESOLVED}；state 字节不变 | disk：原字节保留；CLI：exit2；status：非 READY；lock：未创建；owner wait：无 spawn |
| R2-03 | `is_safe_basename` 的 fullmatch、`assert_capture_absent` 的 lstat 占用、checker 的逐 suffix canonical 与单次读取 | `test_unsafe_capture_names_are_refused_before_any_spawn`、`test_a_dangling_capture_piece_is_an_occupant`、`test_a_capture_piece_that_leaves_the_recorder_directory_is_refused` | 非法 basename；悬空 symlink suffix；越界 symlink suffix | 退出码 2 且 `CAPTURE_ALREADY_EXISTS` / `not the derived location` | disk：占位保留；CLI：exit2；status：不适用；lock：未留下；owner wait：零 spawn |
| R2-04 | checker 的 committed head 历史、`run-admitted` 链、`check_run_identity`、sidecar↔原件实际字节 | `test_a_changed_original_piece_is_refused_by_the_real_checker`、`test_a_receipt_without_a_committed_admission_is_refused`、`test_a_pending_audit_refuses_every_piece_of_evidence`、`test_a_single_changed_identity_field_of_the_terminal_is_refused`、`test_a_single_changed_identity_field_of_the_admission_is_refused` | 改写原件 `.cmd` 字节；删除 run-admitted 事件并回退 head；置 pending_audit；逐个改写一个身份字段 | problems 含 `REJECTED_PENDING_AUDIT` / `run-admitted` / `does not carry <field>` | disk：证据未被改写；CLI：checker 拒绝；status：pending 时非 READY；lock：无锁在场；owner wait：不适用 |
| R2-05 | 分段提交与观察字段、持久独占锁、发布 NONE→PENDING→COMMITTED、晚到取消、发布锁 2 秒窗口 | `test_a_journal_failure_keeps_the_staged_event_and_the_barrier`、`test_a_receipt_failure_keeps_the_publication_open_and_blocks`、`test_a_late_cancel_keeps_the_terminal_anchor_and_the_publication`、`test_a_directory_sync_failure_after_the_final_replace_keeps_the_barrier`、`test_a_lock_close_failure_after_the_publication_is_not_a_success`、`test_a_lock_release_error_keeps_the_lock_and_blocks_the_next_entry`、`test_a_late_cancel_between_the_terminal_and_the_publication_is_allowed` | 内建 open 的 journal 追加 / 写 / close、`os.replace`、`_fsync_dir_strict`、`_close_handle`、`os.unlink`、`os.fdopen` | `seen["failed"]` / `seen["staged"]` 命中目标 action；`commit_observation` 的 clearance | disk：pending 保留、锁保留；CLI：exit2 / admitted false；status：非 READY；lock：保留时后续 LOCK_HELD_UNRECOGNISED；owner wait：恰一次 |
| R2-06 | helper 的可信根=运行 cwd 真实根、自身位置校验、完整祖先链、marker 的 lstat | `test_the_helper_barrier_validation_is_bounded`、`test_the_helper_barrier_refuses_a_link_in_its_own_path` | 真实 symlink（无害外部目录）逐级（leaf / selftest / var / project root） | 抛 ValueError；外部目录无任何新文件 | disk：validator 纯、不创建；CLI：不适用；status：不适用；lock：不适用；owner wait：不适用（L1 不执行 barrier/helper） |

### 18.3 C-01..08 的逐项映射（同一组列）

| item | 生产检查点（写在何处） | 直接用例 | 真实注入 primitive | 目标 hit 断言 | 预期 disk / CLI / status / lock / owner wait |
|---|---|---|---|---|---|
| C-01 | `AuthorityLock._release_own_lock` 的 close/unlink/observe 三分支、`commit_observation`、`require_cleared_barrier`、五个命令的 `commit_observation` | `test_a_lock_close_failure_after_the_publication_is_not_a_success`、`test_a_lock_release_error_keeps_the_lock_and_blocks_the_next_entry` | `run_delivery._close_handle`（publication 角色）、`run_delivery.os.unlink` | `payload["commit_observation"]` 的 clearance 含 `HELD` | disk：BLOCKED、锁文件保留；CLI：exit2 / admitted false；status：非 READY；lock：保留；owner wait：恰一次 |
| C-02 | `commit_event` 的 staged 写后目录 fsync、写/close/replace/sync 分阶段事实 | `test_a_directory_sync_failure_after_the_final_replace_keeps_the_barrier`、`test_the_starting_reservation_that_cannot_be_committed_starts_no_child` | `run_delivery._fsync_dir_strict`、内建 open 的写与 close | `seen["failed"] == [目标 action]` | disk：pending 与 staged 保留；CLI：非零；status：非 READY；lock：保留；owner wait：零 spawn |
| C-03 | checker 的 canonical state/journal、单次观察、end 快照包住全部证据读取、分支早退、receipt 单次读取摘要 | `test_a_pending_audit_refuses_every_piece_of_evidence`、`test_a_capture_piece_that_leaves_the_recorder_directory_is_refused`、`test_a_receipt_without_a_committed_admission_is_refused` | 观察型（无注入）：置 pending / 越界 symlink / 缺发布事件 | problems 含 `REJECTED_*` | disk：证据未改；CLI：checker 拒绝；status：pending 即非 READY；lock：无锁在场；owner wait：不适用 |
| C-04 | run-terminal / run-admitted 的完整身份 detail、`check_run_identity` | `test_a_single_changed_identity_field_of_the_terminal_is_refused`、`test_a_single_changed_identity_field_of_the_admission_is_refused` | 逐个改写 journal 中一个事件的一个 detail 字段（9+7 字段） | problems 含 `does not carry <field>` | disk：journal 由测试自己复原；CLI：checker 拒绝；status：不适用；lock：不适用；owner wait：不适用 |
| C-05 | `resolve_barrier_root` 的完整祖先链 lstat + canonical 包含；`validate_barrier_markers` 的 lstat | `test_the_helper_barrier_refuses_a_link_in_its_own_path`、`test_the_helper_barrier_validation_is_bounded` | 真实 symlink（leaf / selftest / var / project root）与悬空 marker | 抛 ValueError；外部目录无新文件 | disk：不创建；CLI：不适用；status：不适用；lock：不适用；owner wait：不适用 |
| C-06 | 生产代码不变；故障注入改绑真实 primitive | 四个 guard 用例 + 三个新增故障用例 | 内建 open（写/close）、`os.replace`、`_fsync_dir_strict`、`_close_handle`、`os.unlink`、`os.fdopen`、`_write_receipt` | `seen["failed"]` / `seen["staged"]` 命中目标 action | 见 18.2 的 R2-05 行 |
| C-07 | 已删除 `_record_publication_failure` 及其两处调用；原 PENDING / 锁 / 错误原样保留 | `test_a_receipt_failure_keeps_the_publication_open_and_blocks`、`test_a_failed_publish_keeps_the_receipt_and_the_blocked_authority` | `os.fdopen`（收据写） | `receipt_error` 非空且 slot 仍为 `PENDING` | disk：PENDING 保留、无补偿事件；CLI：非零；status：非 READY；lock：按事务结果；owner wait：恰一次 |
| C-08 | 不适用（报告口径） | 不适用 | 不适用 | 本节 18.1 的基线/当前分栏与 18.5 的路径清单 | 干净只指最早的 `bb1e533` 基线；本轮接手时已有 7 个 dirty，当前仍是这 7 个；下一票为 **bootstrap-012** ✓ |

### 18.4 本轮的静态自查（唯一的验证手段）

- **符号作用域扫描**（symtable）：五个文件**无未定义全局引用**（`__file__` 为解释器注入的模块全局，非缺口）。
- **调用形状扫描**（AST）：runner 与 checker **每处本地调用的位置参数个数都与签名一致**。
- **跨文件交叉核查**（格式串 / 状态字段 / slot 字段 / journal 动作 / 拒绝理由 / 用例名）：全部到位。
- 五个文件 `ast.parse` 全部通过；保护面 651+8 逐件摘要零差异 ✓。

### 18.5 未解决问题与实际未运行

- **实际未运行**：本轮**没有跑过任何测试、没有跑过受审 CLI、没有跑过 checker 自检、没有跑过真实 helper、
  没有验证过文件系统能力、没有做过任何 Git 变更**。因此本节只能证明"实现与断言按合同逐条对齐且静态自洽"，
  **不能**证明行为正确；红绿只能由 MAIN 冻结后的 **bootstrap-012** 实录给出。
- **未解决/待 MAIN 裁决**：
  1. 分段提交与持久锁在真实文件系统上的语义（O_EXCL、目录 fsync、unlink 失败的三分支、close 失败）
     **仍未实测**；你保留的 FS 能力验证门仍是决定性的一步。
  2. committed head 的保守口径（任何 pending 一律拒绝全部证据）会降低挂起事务期间的审计可用性，
     是 §7 的明确取舍，若与你的预期不同请指出。
  3. checker 对 sidecar/credential/receipt 的 @2 格式是硬要求：011 之前的 L1 运行证据不再被新 checker 接受
     （"旧 runtime 不隐式迁移"的直接后果）。
  4. 发布锁的 2.0 秒窗口只允许原 owner 重取；其他入口仍立即 `LOCK_HELD_UNRECOGNISED`。
  5. `helper_is_in_project` 依赖 fixture 的真实文件位置；fixture 被复制到别处时该校验会失败（预期）。
  6. `_close_handle(fd, role)` 与 `AuthorityLock(authority, role)` 是本轮为可测性引入的**窄接缝**
     （不新增框架、不新增源路径）；若你认为它们越界，请指出，我按纯 primitive 注入改回。
- **没有自查通过的自签**：本报告不构成 L1/L2/产品验收，也不构成对 R2-01..06 或 C-01..08 的通过结论。

### 18.6 当前 source5（静态收口后，实算；基线 `bb1e533`）

| 路径 | SHA-256 | 行数 |
|---|---|---:|
| `tools/run-delivery.py` | `e3ef5ed2f0e0cce3ecefa3367ce3f33f55f17406a60fe92b279d6ec37657cb17` | 2961 |
| `tools/check-delivery-spec.py` | `f90ffe58fbc2318917e2a902845630e6931b5f8255849902cbfa1834e57cd671` | 1941 |
| `tests/process/test_delivery_admission.py` | `add252643538537c6a5b9507a21d65ac105979a9d0c883837e439cb22fa2da94` | 1809 |
| `tests/process/test_delivery_handoff.py` | `c3a01001e178cf5fa6864eba97933fde23f11964d9ce4d18d61276ee6b153acc` | 811 |
| `tests/process/fixtures/admission_helper.py` | `6b9f4e618f60a44d154194ca67760f801bc83bcec43ff06f6df5b6271b539c4e` | 232 |

测试规模：admission 61 个用例、handoff 26 个用例（原 47 / 19，本轮新增 14 个）。

## 19. MAIN 复核后的三项缺口闭合（2026-11-27，第二轮静态收口）

依据：`B/docs/process/proc-0/l2-consolidated-repair/implementation/MAIN_RESUME_REVIEW_20261127.md`
（基线 `bb1e53377511fc48f5bb5817b2c7d424ac7c595c`；WRITE_ONLY 范围不变）。
本轮**仍然没有跑过任何测试 / CLI / helper / FS 能力 / Git**。

### 19.1 三项缺口逐条闭合

**（1）C-03 — checker 分支的返回形状不一致（`tools/check-delivery-spec.py::committed_history`）**
- 成因：上一轮我把早退分支统一成三项时用了子串替换，已是三项的分支被再次追加成**四项**；
  而成功返回与消费端解包都是三项 ⇒ 无 state、head 长度不符、head 事件不符三个分支会抛解包异常，
  而不是给出分类拒绝。
- 闭合：**全部 15 个早退分支与成功返回统一为三项**
  （`return [], None, None` / `return prefix, state, state_digest`），
  消费端 `history, authority_state, authority_digest = committed_history(root, problems)` 形状一致；
  各分支的**分类理由原样保留**（`REJECTED_UNSTABLE_AUTHORITY` / `REJECTED_UNSUPPORTED_AUTHORITY_FORMAT` /
  `REJECTED_PENDING_AUDIT` / `REJECTED_JOURNAL_BROKEN` / `REJECTED_UNSUPPORTED_RUNTIME_EVIDENCE`）。
- 直接用例（经**实际 checker 入口** `checker.check(...)`，不造正确 fixture、不只查签名）：
  `test_a_broken_authority_is_refused_and_never_raises` 覆盖 ①无 state ②head 长度不符 ③head 事件不符，
  三者都必须返回 problems（含 `REJECTED_JOURNAL_BROKEN`）而**不是抛异常**，并复原后正控仍可准入。

**（2）C-01 — late-terminal 取消仍在锁内判定清理（`tools/run-delivery.py::command_request_cancel`）**
- 成因：late-terminal 分支的 `commit_observation` / `require_cleared_barrier` / `return` 仍嵌在
  `with AuthorityLock` 内 ⇒ clearance 尚未由 `__exit__` 结算 ⇒ 正常 late cancel 也会拿到 UNKNOWN 并失败。
- 闭合：**两条分支都在锁退出之后**结算（先构造各自的 `result`，出锁后统一
  `commit_observation` → `require_cleared_barrier` → 回填 `commit_observation` → 返回），
  终局锚与 late_cancel 独立事实原样保留。
- 直接用例：`test_a_normal_late_cancel_returns_after_its_barrier_was_cleared`
  （返回 `ALREADY_TERMINAL`、clearance `RELEASED`、锁文件已消失、锚仍在、late_cancel 一条）、
  `test_a_late_cancel_whose_barrier_cannot_be_cleared_is_not_a_success`
  （unlink 失败 ⇒ 非成功、锁保留），以及既有的 terminal→late cancel→publish 正控
  `test_a_late_cancel_between_the_terminal_and_the_publication_is_allowed`（保留）。

**（3）D5 — returned child 后的观察异常可能跳过原 wait（`tools/run-delivery.py::command_run`）**
- 成因：`running_lock` / `observation` 在 `read_recorder_epoch` **之后**才初始化，而该处只 catch OSError
  ⇒ 普通异常直达外层 finally，`record_commit` 引用未定义的名字；且 `record_commit` 位于
  `owned.wait()` **之前**，它自己的异常会跳过 wait。
- 闭合：`running_lock` / `observation` 在**任何可抛错逻辑之前**初始化；
  finally 改为**先 wait 再记录观察**（`try: outer = owned.wait() finally: record_commit(...)`），
  因此观察记录失败**不能**夺走 owner 的 wait 责任；原始异常不被吞掉（不伪 NO_CHILD / 不伪 CLEAN），
  持久化失败与元数据资格仍按合同分类。
- 直接用例：`test_an_ordinary_error_after_the_child_never_skips_the_owner_wait`
  （`read_recorder_epoch` 抛普通 `RuntimeError` ⇒ 异常**原样上抛**、child wait 计数恰 1、spawn 恰 1）、
  `test_a_failing_observation_never_skips_the_owner_wait`
  （`commit_observation` 抛错 ⇒ 异常上抛且 wait 仍已发生）。

### 19.2 静态自查的边界（更正上一版的说法）★

上一版报告写「调用形状扫描全部到位」，**这句话不成立**：该扫描只核**实参个数与签名**，
**不能证明返回值的形状**——本轮 MAIN 指出的三个四项返回正是它漏掉的。
本轮新增两条常设静态检查：

| 新检查 | 查什么 | 本轮抓到的（修前） |
|---|---|---|
| 返回形状检查（`shapes-return`） | 同一函数的每个 `return` 必须同形（不解包嵌套函数） | checker 的 `committed_history` 三个分支返回四项 ✗（缺口 1 的根因 ✓） |
| 清理路径检查（`cleanup`） | 锁块内不得记录观察或判定 clearance（clearance 由 `__exit__` 结算） | cancel 的 late-terminal 分支在锁内结算 ✗（缺口 2 的根因 ✓） |

两条检查在修后对四个文件**全部通过** ✓（返回形状：四个文件"every function returns one shape" ✓；
清理路径：runner "every observation is taken after its lock was released" ✓）。
既有三项（symtable 作用域扫描、AST 实参形状扫描、跨文件符号/字段/理由/用例名交叉核查）继续通过 ✓。

### 19.3 新增直接用例一览（本轮，均**未运行**）

| 缺口 | 用例 | 注入 primitive | hit 断言 | 预期 disk / CLI / status / lock / owner wait |
|---|---|---|---|---|
| 1 | `test_a_broken_authority_is_refused_and_never_raises`（handoff） | 直接改写 authority state（删 state / head 长度+1 / head 换 event_id） | 返回 problems 且含 `REJECTED_JOURNAL_BROKEN`，**不抛异常** | disk：复原后正控可准入；CLI：checker 拒绝；status：不适用；lock：不适用；owner wait：不适用 |
| 2 | `test_a_normal_late_cancel_returns_after_its_barrier_was_cleared`（admission） | 无（正常路径） | `result == ALREADY_TERMINAL`、clearance `RELEASED`、锁文件消失 | disk：锚与 late_cancel 保留；CLI：exit0；status：非 READY（锚已在）；lock：已清理；owner wait：恰一次 |
| 2 | `test_a_late_cancel_whose_barrier_cannot_be_cleared_is_not_a_success`（admission） | `run_delivery.os.unlink` 失败 | 非成功退出码 2 | disk：锁文件保留；CLI：exit2；status：非 READY；lock：保留；owner wait：不适用 |
| 3 | `test_an_ordinary_error_after_the_child_never_skips_the_owner_wait`（admission） | `run_delivery.read_recorder_epoch` 抛 `RuntimeError` | `RuntimeError` 原样上抛 + `fake.wait_called` 为真 + `len(fake.calls) == 1` | disk：原错误保留；CLI：非成功（未分类工具错误不伪成功）；status：非 READY；lock：按事务结果；owner wait：**恰一次** |
| 3 | `test_a_failing_observation_never_skips_the_owner_wait`（admission） | `run_delivery.commit_observation` 抛 `RuntimeError` | `RuntimeError` 原样上抛 + wait 已发生 | 同上；owner wait：**恰一次** |

### 19.4 状态与边界

- 开工 HEAD `bb1e53377511fc48f5bb5817b2c7d427e7c595c`（第一轮恢复时干净）；**本轮接手时工作区已有 7 个
  未提交改动**，本轮在其上继续；当前 dirty 仍**恰好 7 个文件**（五个允许源码 + 两份 OWN 报告），
  无其它改动、无未跟踪残留、未 reset/stash/清理 ✓。
- 保护面：**651 项 protected_recorded_source 与 8 项 protected_inputs 逐件摘要零差异** ✓；
  合同、依赖、配置、原 recorder、历史证据未动 ✓。
- **实际未运行**：本轮仍**没有跑过任何测试、没有跑过受审 CLI、没有跑过 checker 自检、没有跑过真实 helper、
  没有验证文件系统能力、没有做过任何 Git 变更**。新增用例写好但**未运行**；
  本节只证明"实现与断言按合同逐条对齐且静态自洽"，**不能**证明行为正确，也不构成任何通过结论 ✓。
- 沿用已批合同、不再请求人类裁决的事项：pending 历史保守口径、@2 格式、两秒原 owner 发布锁等待、
  以及 `_close_handle(fd, role)` / `AuthorityLock(role)` 两个窄注入接缝 ✓。
- **没有自查通过的自签**；不进入 R6/R7/R8，不复用旧捕获跑测试 ✓。

### 19.5 当前 source5（本轮收口后，实算；基线 `bb1e533`）

| 路径 | SHA-256 | 行数 |
|---|---|---:|
| `tools/run-delivery.py` | `ecf1f3c15496a0b2133ad3bf5433a4d4c2f8b3249d35b3bb43773f6c6783b7a9` | 2967 |
| `tools/check-delivery-spec.py` | `f7e364a5b8932d10726ab7aa0c8aa214fb5d2ab13cebd5a2c55f8692d9d03add` | 1941 |
| `tests/process/test_delivery_admission.py` | `d37a405886f5b0282d1da498a30168e16d85fb8ed0b8b74a5d35dfd8e09e2f9d` | 1854（65 个用例） |
| `tests/process/test_delivery_handoff.py` | `a59e5aac1642d4e1cbae70ed5ba7b447433ec29e809be9b109da04685634c663` | 848（27 个用例） |
| `tests/process/fixtures/admission_helper.py` | `6b9f4e618f60a44d154194ca67760f801bc83bcec43ff06f6df5b6271b539c4e` | 232（本轮未改 ✓） |

## 20. 第三轮静态收口（`command_request_cancel` 的控制流修正；2026-11-27）

依据：MAIN 亲自定位的剩余根因（`MAIN_RESUME_REVIEW_20261127.md` 之后的直接裁决）。
本轮**只作这一处最小控制流修正** + 补齐既有用例缺失的断言 + 修正两份报告的状态口径；
**没有重写整个函数、没有扩大框架**，其余字节保留；仍**未跑任何测试 / CLI / helper / FS 能力 / Git**。

### 20.1 根因与修正（`tools/run-delivery.py::command_request_cancel`）

- 根因：上一轮我把两条分支的结算移到锁外时，late-terminal 分支（`slot.phase in ("TERMINAL", "UNKNOWN")`）
  之后**缺 `else`** ⇒ 从 `state = dict(state)` 到普通 `CANCEL_REQUESTED` result 的那一整段**无条件执行**：
  它覆盖了终局结果、**改写了运行中 sticky 的 `cancel_requested`**、并**多写了一个 `request-cancel` 事件**
  （终局事实旁边出现第二个普通取消）。
- 修正：该整段改为**互斥的 `else` 分支**（`else:` + 缩进）——
  晚到请求与普通请求**二选一**，互不覆盖；
  `with` 外的统一结算（`commit_observation` → `require_cleared_barrier` → 回填 → 返回）**保持不变** ✓；
  终局锚与 late_cancel 独立事实不变 ✓。

### 20.2 补的断言（只补既有两条用例缺的，不新造镜像用例）

| 用例 | 缺的断言 | 补后 |
|---|---|---|
| `test_a_normal_late_cancel_returns_after_its_barrier_was_cleared` | 原 `cancel_requested` 不被晚到请求改写；终局锚不变；journal 里只有一条晚到事件 | 取消前取锚并断言 `state["slot"]["terminal"] == anchor`、`state["cancel_requested"]` 为假、journal 中 `request-cancel-already-terminal` **恰 1 条**、`request-cancel` **0 条** ✓ |
| `test_a_late_cancel_between_the_terminal_and_the_publication_is_allowed` | 同上三项 | `cancel_requested` 为假；锚仍指向 journal 里的 `run-terminal` 事件；`request-cancel-already-terminal` 恰 1 条、`request-cancel` 0 条 ✓ |

两条用例**原有的** `ALREADY_TERMINAL`、clearance `RELEASED`、锁已清理、发布 `COMMITTED`、admitted 等断言**一条未改** ✓。

### 20.3 状态口径更正（C-08）

- **干净**只指最早的 `bb1e53377511fc48f5bb5817b2c7d424ac7c595c` 基线（第一轮恢复开工时 `git status --short` 为空）。
- **本轮接手时工作区已有 7 个未提交改动**（五个允许源码 + 两份 OWN 报告）；本轮在该状态上继续，
  **未 reset、未 stash、未重写旧工作** ✓；当前 dirty 仍是**恰好这 7 个文件** ✓。

### 20.4 静态自查（唯一的验证手段）

- 符号作用域扫描、实参形状扫描、**返回形状扫描**、**清理路径扫描**、跨文件符号/字段/理由/用例名交叉核查：
  五个文件全部通过 ✓；五个文件 `ast.parse` 全部通过 ✓。
- 保护面：**651 项 protected_recorded_source 与 8 项 protected_inputs 逐件摘要零差异** ✓。
- **实际未运行**：本轮**没有跑过任何测试、没有跑过受审 CLI、没有跑过 checker 自检、没有跑过真实 helper、
  没有验证文件系统能力、没有做过任何 Git 变更**；补的断言写好但**未运行**。
  本节只证明"实现与断言按合同逐条对齐且静态自洽"，**不能**证明行为正确，**不自签任何通过** ✓。
- 沿用已批合同、不再请求人类裁决：pending 历史保守口径、@2 格式、两秒原 owner 发布锁等待、
  `_close_handle(fd, role)` / `AuthorityLock(role)` 窄接缝 ✓；真实 FS 能力验证仍另票 ✓。

### 20.5 当前 source5（第三轮收口后，实算；基线 `bb1e533`）

| 路径 | SHA-256 | 行数 |
|---|---|---:|
| `tools/run-delivery.py` | `a54fe449c4b98dd28c56bde1a88455c88a15501538cf2e3830bebf5cae8dd796` | 2970 |
| `tools/check-delivery-spec.py` | `f7e364a5b8932d10726ab7aa0c8aa214fb5d2ab13cebd5a2c55f8692d9d03add` | 1941（本轮未改 ✓） |
| `tests/process/test_delivery_admission.py` | `7c5d0b52af7c3c7ab331c268591206ee7f7f8b66723064b464deb2069709c45e` | 1879（65 个用例 ✓） |
| `tests/process/test_delivery_handoff.py` | `a59e5aac1642d4e1cbae70ed5ba7b447433ec29e809be9b109da04685634c663` | 848（27 个用例，本轮未改 ✓） |
| `tests/process/fixtures/admission_helper.py` | `6b9f4e618f60a44d154194ca67760f801bc83bcec43ff06f6df5b6271b539c4e` | 232（本轮未改 ✓） |

## 21. bootstrap-012 失败驱动的共同根因修复（2026-11-27）

票：`B/docs/process/proc-0/l2-consolidated-repair/implementation/REPAIR_AFTER_BOOTSTRAP_012.md`
（同一 Task `task_bd7271205e29` / Dispatch `ctx_6223edaa41f2` 切换为 WRITE_ONLY；
**012 的运行许可已消耗且不得再用**）。本轮**只改原五源 + 两 OWN 报告**，
012 的原件、侧车与失败日志**全部保留未动** ✓；**未跑任何测试 / CLI / helper / FS 能力 / Git** ✓。

### 21.1 bootstrap-012 的真实结果（原件保留）

- 票：`.../l2-consolidated-repair/implementation/bootstrap-012/RELEASE.json`
  外部 SHA256 `4d46cae86f523da23c8b5b59d25ccbc116bc5220a145c3b5f47cd5ea88f8d2f6`（运行前复核一致 ✓）；
  cwd = W ✓；owner = 本 Task/Dispatch ✓；656 recorded / 8 protected ✓；
  五源摘要与 `SOURCE_FREEZE.json` **逐项一致** ✓；新 capture 事前无占用 ✓、新 state root 事前不存在 ✓。
- **B1 红**：observer **2** / inner **1** / recorder wait **1**；resource **CLEAN**
  （observed_members `[]`、vanished 0、undeterminable 0）；epoch 已取得、identity_error null；
  metadata_ok **false**；六原件齐全 ✓；source_pre==source_post ✓、protected_pre==protected_post ✓（**零漂移**）；
  source_changed `[]`、source_added `[]`；日志 `Ran 65 tests in 41.963s` → **FAILED (failures=36, errors=12)**。
- **B2、B3 NOT_RUN**（按票"任一非零即停" ✓）。
- 失败理由聚合（原始日志全文在
  `docs/execution/A/implementation-20261111/integration/e1-main-takeover/proc0-l1-admission-012.txt`）：
  18 × `2 != 0`、6 × `KeyError: 'admitted'`、5 × `'REJECTED' != 'NOT_ADMITTED'`、
  3 × `KeyError: 'metadata_ok'`、2 × `KeyError: 'resource_status'`、
  2 × `RuntimeError not raised`、2 × `the owner of a returned child must wait`、
  2 × `'AUTHORITY_HISTORY_UNRESOLVED' != 'CAPTURE_ALREADY_EXISTS'`、1 × `KeyError: 'inner_exit'`、
  1 × `Lists differ: [] != ['run-terminal']`、1 × `the run must reach a persisted RUNNING state`、
  1 × `the owner waits even for an ordinary error`、1 × `the owner must have entered the wait for its child`、
  1 × `'AUTHORITY_HISTORY_UNRESOLVED' != 'STATE_FINALIZE_FAILED_PENDING_AUDIT'`、
  1 × `'AUTHORITY_HISTORY_UNRESOLVED' != 'POPEN_FAILED_NO_CHILD'`、
  1 × `'AUTHORITY_HISTORY_UNRESOLVED' != 'JOURNAL_APPEND_FAILED_PENDING_AUDIT'`。

### 21.2 共同根因与修复（`tools/run-delivery.py`）

- 根因（与 MAIN 独立判断一致）：`classify_authority` 在 state 缺失时把**任何**锁条目在场判为旧历史；
  而 `command_run` / `command_begin_write` / `command_rebind` 三个写入口都是**先取得 `AuthorityLock`
  再调用分类** ⇒ **本次事务自己刚建的锁挡住了首次合法初始化**，每次 run 都以
  `AUTHORITY_HISTORY_UNRESOLVED` 退出 2 ⇒ 级联出 18 条 `2 != 0` 与若干 KeyError（payload 变成拒绝回复）。
  **这不是 48 个独立问题，也不是环境/ENOMEM** ✓。
- 修复（按票的边界）：
  - `AuthorityLock.owns_the_lock_file()`：**读回锁文件并比对其 nonce**，只有当磁盘上的锁确实是本对象
    创建的那一个时才为真（外来/不可观察/身份不符一律为假）✓；
  - `classify_authority(authority, own_lock=None)`：**显式接收**本次事务的锁对象，仅在它**证明确为本事务
    自持锁**时排除该锁条目；**没有**布尔旁路、**没有**按 PID/时间清锁、**没有**复用外来 nonce ✓；
    journal 在场、state 不可读/损坏、链接/悬空/未知旧锁**仍然拒绝** ✓；
  - 三个写入口把**自己持有的锁对象**传入分类 ✓（run / begin-write / rebind ✓）；
  - `command_status` 是**无锁只读**入口，**不获得**该排除特权 ✓；且按已批 D2 改为
    **如实回报**：锁在场 ⇒ effective `BLOCKED` + `LOCK_IN_PLACE`（此前的早期 throw 让该分支不可达 ✓，
    已修正）；历史不可读 ⇒ effective `UNKNOWN` + `AUTHORITY_HISTORY_UNRESOLVED` ✓；
    **不宣称 READY、不写任何文件、不清锁** ✓。

### 21.3 新增/补全的直接正反例（写好，**未运行**）

| 合同要求 | 用例 | 断言要点 |
|---|---|---|
| 首次真实生产入口 run 持本次锁建立 STARTING 并到达 mock recorder | `test_the_first_run_is_not_blocked_by_the_lock_it_holds` | 理由**不是** `AUTHORITY_HISTORY_UNRESOLVED`、exit 0、到达 recorder 一次、owner wait 一次 |
| begin-write 在合法新根持自锁进入正确路径 | `test_begin_write_is_not_blocked_by_the_lock_it_holds` | 同上 + 返回 `begin-write` |
| rebind 在允许的绑定状态下持自锁进入正确路径 | `test_rebind_is_not_blocked_by_the_lock_it_holds` | 同上 + `admission == READY` |
| 外来/身份不符的锁不得因传参放行 | `test_a_foreign_lock_is_never_excluded_from_the_history_judgement`、`test_a_lock_whose_identity_does_not_match_is_still_history` | 外来锁 ⇒ `LOCK_HELD_UNRECOGNISED`、**锁文件不被删**、零 spawn；身份被换 ⇒ `AUTHORITY_HISTORY_UNRESOLVED`、零 spawn |
| state 缺失但 journal 存在仍拒绝 | 既有 `test_a_missing_state_with_a_journal_is_not_a_fresh_project`（**原断言保留**） | `AUTHORITY_HISTORY_UNRESOLVED`、零 spawn |
| 只读 status 面对锁如实报有效阻塞且无写入 | `test_the_status_reports_a_lock_in_place_and_writes_nothing` | `admission == BLOCKED`、`blocked_reason == LOCK_IN_PLACE`、**权威目录内容逐项未变** |

**原 65 项断言一条未改** ✓；本轮只**新增**上述 6 条 ✓（admission 套件 65 → **71** 个用例 ✓），
未把任何既有断言改成求绿 ✓。

### 21.4 静态自查与未运行的事实

- ast 解析（五个文件 ✓）、symtable 作用域扫描 ✓、AST 实参形状扫描 ✓、**返回形状扫描** ✓、
  **清理路径扫描** ✓、跨文件符号/字段/理由/用例名交叉核查 ✓ —— 全部通过 ✓。
- 保护面：**651 项 protected_recorded_source 与 8 项 protected_inputs 逐件摘要零差异** ✓；
  012 的 capture 六件套与侧车**逐字未动** ✓。
- **实际未运行**：本轮**没有跑过任何测试、没有跑过受审 CLI、没有跑过 checker 自检、没有跑过真实 helper、
  没有验证文件系统能力、没有做过任何 Git 变更**；新增的六条用例写好但**未运行**。
  因此本节只证明"实现与断言按合同逐条对齐且静态自洽"，**不能**证明行为正确，
  **不自签任何通过**，也不宣称 65 项已全过 ✓。

### 21.5 当前 source5（repair-008 之后，实算；基线 `bb1e533`）

| 路径 | SHA-256 | 行数 |
|---|---|---:|
| `tools/run-delivery.py` | `26e0dbdf6caba5252bbee17d77d5984675c527db4c9190cef66fa0e495648802` | `2995` |
| `tools/check-delivery-spec.py` | `f7e364a5b8932d10726ab7aa0c8aa214fb5d2ab13cebd5a2c55f8692d9d03add` | `1941` |
| `tests/process/test_delivery_admission.py` | `d08cf7276f1ca4813fcdf0ddd81ddda25564a5305847269ef14e3218ee2ae809` | `1944` |
| `tests/process/test_delivery_handoff.py` | `a59e5aac1642d4e1cbae70ed5ba7b447433ec29e809be9b109da04685634c663` | `848` |
| `tests/process/fixtures/admission_helper.py` | `6b9f4e618f60a44d154194ca67760f801bc83bcec43ff06f6df5b6271b539c4e` | `232` |

## 22. 按 MAIN 裁决（MAIN_RULING_AFTER_BOOTSTRAP_013.md）修订九项失败（2026-11-27）

票：同 Task / Dispatch 切换为 WRITE_ONLY（**本票无任何 runtime**）。只改原五源 + 两 OWN 报告；
**012 与 013 的原件、侧车与失败日志全部保留未动** ✓；**未跑任何测试 / CLI / helper / FS 能力 / Git** ✓。

### 22.1 bootstrap-013 的真实结果（原件保留）

- 票：`.../l2-consolidated-repair/implementation/bootstrap-013/RELEASE.json`
  外部 SHA256 `e02fff4f85af4d5e1eceeaeacddd03e72eb689bd591c8347c5d84c20036760e2`（运行前复核一致 ✓）；
  owner = task_73b355444240 / ctx_c230251fc39b ✓；五源摘要与 SOURCE_FREEZE.json **逐项一致** ✓；
  三个新 capture 事前无占用 ✓。
- **B1 红**：observer **2** / inner **1** / recorder wait **1**；resource **CLEAN**
  （observed_members `[]`、vanished 0、undeterminable 0）；epoch 已取得、identity_error null；
  metadata_ok **false**；六原件齐全 ✓；source_pre==source_post ✓、protected_pre==protected_post ✓（**零漂移**）；
  source_changed `[]`、source_added `[]`。
- 日志：`Ran 71 tests in 10.943s` → **FAILED (failures=9)**（62 通过；012 同轮为 36 failures + 12 errors，
  **共同根因修复后级联已消除** ✓）。**B2、B3 NOT_RUN** ✓（013 的 B2/B3 原件不存在 ✓）。

### 22.2 逐组修改（含"改了哪些旧断言及原因"）

**A 组（4 条）—— 锁在场只能报告可观察事实**
- 生产：`command_status` 的 LOCK_IN_PLACE 与"历史不可读"两个分支，
  `pending_audit` 由 `False` 改为 **`None`（显式 unknown）**，并保持 `state=None` / `state_admission="UNKNOWN"` /
  effective `BLOCKED`（或 `UNKNOWN`）✓ —— **不把"没有读取"写成 false** ✓。
- 用例：公共 helper `assert_authority_is_not_executable` **分两种情况** ✓：
  无锁且稳定 ⇒ 继续逐字段核 raw pending/admission 与已保存 state ✓；
  锁在场 ⇒ 断言 `BLOCKED` + `LOCK_IN_PLACE` + raw/state 未知 + `pending_audit is None`
  + **权威目录内容逐项未变**（没有读取/改写/清锁）✓。
  **故障用例自身对 pending state、原 pending_event、保留锁与禁止新 spawn 的直接断言一条未删** ✓。
- 新增**稳定无锁正控** `test_the_status_reports_a_stable_authority_with_its_raw_facts`
  （READY + raw pending False + raw admission READY + 无锁残留）✓ —— **pending 一致性检查没有被全局去掉** ✓。

**B 组（3 条）—— 拒绝码逐个校准 + 注入时机**
- **B1** `test_proc0_16_a_pending_audit_is_never_cleared_by_a_later_event`：
  旧断言 `PENDING_AUDIT_NOT_CLEARED` → 新断言 **`LOCK_HELD_UNRECOGNISED`**；
  原因：**pending 状态按 D1 保留原排他锁**，后续入口先撞同一把锁 ✓（"都是拒绝"不足以换字面，
  故同时补齐：原 pending 事件与状态未变、保留锁字节未变、journal 未新增提交、零新增 spawn/wait ✓）。
  另两处同样语义（terminal-journal 失败例、starting-reservation 失败例）的后续入口期望**按各自语义**改为
  `LOCK_HELD_UNRECOGNISED` ✓（锚不符的那一例**未动** ✓，不全局替换代码串 ✓）。
- **B2** `test_a_publish_does_not_overwrite_an_event_that_came_in_between`：
  旧断言 `TERMINAL_EVENT_CHANGED` → 新断言 **`PUBLICATION_EVENT_INTRUDER`**；
  原因：中间那个 `interleaved-write` **不是允许的同锚 late cancel**，生产先报"事件闯入" ✓；
  原插入事件仍在 history、历史未被覆盖、无 `run-admitted`、无可执行状态与产物保留等断言**全部保留** ✓。
- **B3** `test_a_lock_whose_identity_does_not_match_is_still_history`：
  注入**改为在 `AuthorityLock` 成功取得并持久建立之后、`classify_authority` 读该锁之前**触发 ✓
  （钩子只在锁文件**已存在**时改写 nonce —— 旧写法在取锁前的探测就改写，导致 O_EXCL 创建先失败，
  测成的是别的分支 ✓）；新增命中证明：确实发生了替换、盘上 nonce 为 `another-owner` ✓。
  取锁前的外来锁用例**独立保留** ✓（它证明取锁前的分支 ✓）。

**C 组（1 条）—— 观察异常必须在 returned child 之后**
- `test_a_failing_observation_never_skips_the_owner_wait`：原写法把 `commit_observation` 整体打桩，
  于是**第一处**观察（STARTING 预约，spawn 之前）先抛 ⇒ 根本没起 child ⇒ 自然没有 wait ✓（前提写错 ✓）。
- 现改为：**第一处预约观察照常成功**，只在**已有 mock child 之后**的后续观察抛错 ✓；
  断言目标命中恰 1（`seen["count"] >= 2`）✓、真实 mock spawn 恰 1 ✓、原 owner wait 恰 1 ✓、
  原异常照旧上抛（非准入事实不丢）✓；**wait 断言未删** ✓；先前的普通 epoch 异常例与无 child 的
  正常/失败对照**保留** ✓。

**D 组（1 条）—— MAIN 已定位的不可达 close 边界**
- 根因（MAIN 亲自定位 ✓）：`AuthorityLock.__enter__` 在 write/fsync 后 `os.close(self.fd)` 并置 None，
  `_release_own_lock` 只在 fd 非 None 时走 `_close_handle` ⇒ **发布锁的提交后 close 钩子永不可达** ✓。
- 生产：按 D1 允许的"fsync 后保留稳定句柄"路线 —— **锁建立并同步后保留真实 fd 至退出**，
  提交/目录 sync 已证之后经原 `_close_handle(fd, role)` 关闭，**再核身份、再 unlink** ✓；
  未给 fd 塞伪数值 ✓、未无条件调用钩子 ✓、未删除该用例 ✓；普通事务与 publication **共享同一套
  成功/失败清理** ✓；锁建立失败仍只清理本次资源、不动他人锁 ✓。
- 用例：断言**实际打开的 fd 与 role 命中**（role == "publication"、fd 是真实整数）✓、
  **提交事实为 PROVEN** ✓、**cleanup BLOCKED / clearance HELD** ✓、**admitted=false / exit 2** ✓、
  **保留的锁阻止下一入口**（`LOCK_HELD_UNRECOGNISED`）✓；正常释放正控保留 ✓；
  测试自建的 mock 故障资源由 fixture 的临时目录回收 ✓（**未写成生产自动恢复** ✓）。

### 22.3 每个注入的实际目标与命中证明

| 注入 | 实际目标 primitive | 命中证明 |
|---|---|---|
| journal 追加失败 | 内建 `open` 的 journal 路径（真实 commit_event 内） | `seen["failed"] == [目标 action]` |
| final write 失败 | 内建 `open` 的 state 临时文件（真实 `_write_state_file`） | 同上 + 目标 action |
| replace / 目录 fsync 失败 | `os.replace` / `_fsync_dir_strict` | 同上 |
| 锁 unlink 失败 | `os.unlink`（锁路径） | 锁文件仍在 + 下一入口 `LOCK_HELD_UNRECOGNISED` |
| 锁 close 失败 | `_close_handle(fd, role)`（**真实句柄**，role=="publication"） | 命中的 role 与 fd 均为真 + clearance HELD + commit PROVEN |
| 身份漂移 | `path_presence` 在**锁已存在**之后（取锁成功之后、分类之前） | 替换确实发生 + 盘上 nonce 变更 |
| 观察异常 | `commit_observation` 的**第二处**（child 已返回之后） | `seen["count"] >= 2` + spawn 恰 1 + wait 恰 1 |
| 父日志 close 失败 | 内建 `open` 返回句柄的 `close` | metadata 含 `parent_log_close_failed` + wait 恰 1 |

### 22.4 静态自查与未运行的事实

- ast 解析（五个文件 ✓）、symtable 作用域扫描 ✓、AST 实参形状扫描 ✓、**返回形状扫描** ✓、
  **清理路径扫描** ✓、跨文件符号/字段/理由/用例名交叉核查 ✓ —— 全部通过 ✓。
- 保护面：**651 项 protected_recorded_source 与 8 项 protected_inputs 逐件摘要零差异** ✓。
- **实际未运行**：本轮**没有跑过任何测试、没有跑过受审 CLI、没有跑过 checker 自检、没有跑过真实 helper、
  没有验证文件系统能力、没有做过任何 Git 变更**；012/013 的原件与失败日志**逐字保留** ✓。
  因此只能证明"实现与断言按合同逐条对齐且静态自洽"，**不能**证明行为正确，**不自签任何通过**，
  也不宣称 013 的 B2/B3 或 L2 通过 ✓。
- **旧断言的改动已逐条记录在 §22.2** ✓（上一版"原断言一条未改"的说法**不再沿用** ✓）。

### 22.5 当前 source5（本次修订后，实算；基线 `bb1e533`）

| 路径 | SHA-256 | 行数 |
|---|---|---:|
| `tools/run-delivery.py` | `65dea08b16e4dac26174e2d0e13aeb0f2f87525f81dd9729a00892d20bdf101b` | `3004` |
| `tools/check-delivery-spec.py` | `f7e364a5b8932d10726ab7aa0c8aa214fb5d2ab13cebd5a2c55f8692d9d03add` | `1941`（本轮未改 ✓） |
| `tests/process/test_delivery_admission.py` | `1f718f392fbf873d2b3b84576f318aa09e2a15a6a1a07baf81a5e77923ba9067` | `2018`（**72** 个用例 ✓） |
| `tests/process/test_delivery_handoff.py` | `a59e5aac1642d4e1cbae70ed5ba7b447433ec29e809be9b109da04685634c663` | `848`（本轮未改 ✓） |
| `tests/process/fixtures/admission_helper.py` | `6b9f4e618f60a44d154194ca67760f801bc83bcec43ff06f6df5b6271b539c4e` | `232`（本轮未改 ✓） |

## 23. 按 MAIN 裁决（MAIN_RULING_AFTER_BOOTSTRAP_014.md）一次收口（2026-11-27）

票：Task `task_26d2e888f472` / Dispatch `ctx_2e28858778fc`，**WRITE_ONLY**。只改原五源 + 两 OWN 报告；
**012 / 013 / 014 的原件、侧车与失败日志全部保留未动** ✓；**未跑任何测试 / CLI / checker 自检 / helper /
FS 能力 / 产品** ✓；**未做任何 Git 变更** ✓（未 reset、未 stash、未提交、未 push）。

### 23.1 014 的真实结果（原件保留，MAIN 已核）

- 票：`.../l2-consolidated-repair/implementation/bootstrap-014/RELEASE.json`
  外部 SHA256 `0788403991cffb1298a2fae3d3cfd8bbf20bd6420dc1565db0e7540eb1688dd2`（运行前复核**一致** ✓）；
  656 recorded_source 与 8 protected_inputs 运行前后**零差异** ✓；012/013 原六件摘要未变 ✓；新 14 capture 事前无占用 ✓。
- **B1 红**：observer **2** / inner **1** / recorder wait **1**；resource **CLEAN**；metadata_ok **false**；
  六原件齐全 ✓；source_changed `[]` / source_added `[]`。
- 日志：`Ran 72 tests` → **FAILED (failures=1)**（71 通过）；**B2、B3 NOT_RUN** ✓。

### 23.2 裁决 §1：唯一那条字面量（只改这一条断言）

- **改了哪一条**：`test_proc0_16_a_pending_audit_is_never_cleared_by_a_later_event` 中
  `payload["terminal_persist_error"]["reason"]`：`PENDING_AUDIT_NOT_CLEARED` → **`LOCK_HELD_UNRECOGNISED`**，
  解释文字同步改为"**保留的屏障锁在 terminal 事务进入 pending 检查之前就挡住了它**"。
- **为什么**：该例先在 run-running 追加 journal 时失败 ⇒ 按 D1 保留原排他锁 ⇒ 同一 owner 的 terminal 事务
  进入 `AuthorityLock.__enter__` 就被**同一把保留锁**挡住（抛 `LOCK_HELD_UNRECOGNISED`），
  **根本没走到** `commit_event` 里的 pending 检查 ⇒ 该 terminal 事务可观察到的理由就是**锁**，不是审计。
- **没有一起换掉的**：`identity_persist_error.reason` 仍为 **`JOURNAL_APPEND_FAILED_PENDING_AUDIT`** ✓（裁决明确要求）。
- **原副作用与待结算事实一条未删**：owner 恰 1 次 spawn、恰 1 次 wait；`pending_event` 仍是 `run-running`；
  无 receipt、无 admission；保留锁字节未变；第二入口不新增状态 / 事件 / child / journal ✓。
- **不是全局字符串替换**：全仓只动了这一条断言与它的解释文字 ✓。

### 23.3 裁决 §2：OWN_LOCK_BINDING（原合同补齐，不是新平台）

**旧缺口**：`classify_authority` 只问 `own_lock.owns_the_lock_file()`，而后者只核"**自己 path** 上读到的 nonce" ——
既没有证明该 path **属于被分类的 authority**，也没有区分"未取得对象"与"已取得对象"；
而 `_own_identity` 用 `read_text()` **会跟随末端 symlink**，此前不能声称"链接已拒绝"。

**生产改动（`tools/run-delivery.py`）**：

1. `AuthorityLock.__init__` 新增 `acquired`：只有真正 `O_EXCL` 取到、身份写入并 fsync、目录同步都成功后才置 `True`。
2. 新增 `_read_lock_entry()`：先用 `os.lstat` 判定条目是**普通文件**（链接 / 设备直接判 foreign），
   再用 `os.open(..., O_RDONLY | O_NOFOLLOW)` 读取身份 ⇒ **末端链接永不跟随，链接目标的内容永不读取**。
3. `_own_identity()` 改为基于 `_read_lock_entry()`，`gone / unknown / foreign / ours` 四态分开；
   **release 的"先 close → 再确认自身身份 → 再 unlink"顺序未动** ✓（只换了确认方式）✓；旧锁保留事实未动 ✓。
4. 新增 `proves_the_lock_of(authority)`：四个**互相独立**的事实必须同时成立 ——
   ① 传入的是本事务**成功取得**的对象（`acquired` 且 fd 仍在）；
   ② authority 与 lock path 与本次请求**精确一致**（绝对路径逐字比）；
   ③ nonce **非空且合法**（hex）；
   ④ 盘上条目是本事务创建的**同一个普通文件**（`fstat(fd)` 与 `lstat(path)` 的 dev/ino 一致；
   文件系统完全不报 inode 时退化为 nonce 单独作证，并在代码与报告里写明这一退化）。
   任一条不可观察 ⇒ **不证明** ⇒ 该锁仍算 history，**绝不清理别人的锁** ✓。
5. `classify_authority` 只在 `own_lock.proves_the_lock_of(authority)` 为真时才豁免这把锁；
   `owns_the_lock_file()` 改为委托同一证明，避免两套口径 ✓。
6. **没有引入权限系统 / 调度框架**，只复用现有 `AuthorityLock` 与既有路径函数 ✓。

**直接负例（全部用真实对象与真实文件，不造假对象）**：

| 用例 | 事实 | 期望 |
|---|---|---|
| `test_a_lock_of_another_authority_never_exempts_this_old_lock` | 另一个 authority 上**真实取得**的锁对象；把**同一个 nonce** 写进本 authority 的旧锁 | 不能豁免 ⇒ classify 仍 `unknown`；旧锁不被删 ✓ |
| `test_an_unacquired_lock_never_exempts_an_old_lock` | 从未进入的对象（`nonce=None`、`acquired=False`）+ **缺 nonce** 的旧文件 | 都不能豁免 ⇒ `unknown`；旧锁不被删 ✓ |
| `test_a_lock_that_became_a_link_is_refused_and_its_target_is_never_read` | 取锁后把锁条目换成**指向无害 fixture 的链接**（fixture 里放真实 nonce） | 拒绝；**os.open / builtins.open / io.open 三重读探针**证明链接目标从未被打开；链接留在原处 ✓ |
| `test_the_real_lock_of_this_authority_still_exempts_its_own_lock`（正控） | 本 authority 的**真实持锁对象** | 仍能证明自己 ⇒ classify 仍 `absent` ⇒ 首次运行照常初始化 ✓ |

取锁前的外来锁用例、身份漂移用例、"自己的锁不挡自己"的旧用例**全部保留** ✓。

### 23.4 裁决 §3：TEST_FAULT_FD_CLEANUP（先修测试自有资源）

- **事实**：临时目录回收**不会**关闭已打开的 fd；`mock_close` 抛错时句柄真的还开着。
- **修的是测试自有资源**：新增 fixture 方法 `fd_identity` / `register_fault_fd` / `close_fault_fd` /
  `register_fault_handle` / `close_fault_handle`；凡**本 fixture 自己制造并留下**的故障 fd / 句柄
  （发布锁 close 失败用例、父日志 close 失败用例、state close 阶段注入）一律登记 cleanup，
  cleanup 由 `addCleanup` 挂在用例上 ⇒ **正常结束与断言失败都会执行** ✓。
- cleanup 只在 **fstat 证明仍是同一个（dev, ino）资源且仍打开**时才关 ⇒ **不会关别人的 fd** ✓；
  **没有**在生产里加自动重试 close 或自动清锁 ✓；也**没有**把它写成生产自动恢复 ✓。
- **命中证明**：发布锁 close 失败用例现在用 **fstat + 锁路径 stat 的 dev/ino 比对**证明"命中的是那个真正打开的锁句柄"，
  取代了原先的"只是个 int"；用例末尾断言 cleanup 之后该 fd **已结束**（`fstat` 抛 EBADF）✓。
- **原生产断言一条未删**：commit outcome `PROVEN` / cleanup `BLOCKED` / clearance `HELD` / admitted=false / exit 2 /
  保留的锁挡住下一入口 ✓。

### 23.5 同一机制下其他断言的逐条复核（只核对，不改语义）

| 断言（`test_proc0_16_a_pending_audit_is_never_cleared_by_a_later_event`） | 014 实测 | 本轮结论 |
|---|---|---|
| exit 2 / status NOT_ADMITTED / admitted false | 成立 | 未动 ✓ |
| `seen["failed"] == ["run-running"]`（注入命中的是 run-running 那一次） | 成立 | 未动 ✓ |
| spawn 恰 1 次、owner wait 恰 1 次 | 成立 | 未动 ✓ |
| `receipt_path is None`（无终局收据） | 成立 | 未动 ✓ |
| `identity_persist_error.reason == "JOURNAL_APPEND_FAILED_PENDING_AUDIT"` | 成立 | **明确保留**（裁决 §1）✓ |
| `terminal_persist_error.reason` | `LOCK_HELD_UNRECOGNISED` | **本轮唯一改动** ✓ |
| `state["pending_audit"]` 为真、`pending_event.action == "run-running"` | 成立 | 未动 ✓ |
| `assert_authority_is_not_executable`（锁在场分支：BLOCKED / LOCK_IN_PLACE / raw 未知 / 目录未变） | 成立 | 未动 ✓ |
| 第二入口 reason `LOCK_HELD_UNRECOGNISED`、不新增状态/事件/child/wait、锁字节与 journal 未变 | 成立 | 未动 ✓ |

### 23.6 静态自查与未运行的事实

- ast 解析（五个文件 ✓）、symtable 作用域扫描（**零未定义全局引用** ✓）、AST 实参形状扫描 ✓、
  `self.<method>` 解析扫描 ✓、跨文件符号 / 方法交叉核查 ✓、runner 禁用 API 扫描
  （`os.kill` / `os.fork` / `os.waitpid` / `prctl` / `import signal` **全部不存在** ✓）—— 全过 ✓。
- 与 014 冻结相比：656 recorded_source 里**只有本轮改动的 2 个文件**变化
  （`tools/run-delivery.py`、`tests/process/test_delivery_admission.py`），其余 **654 项逐件一致** ✓；
  **8 项 protected_inputs 零差异** ✓。
- **实际未运行**：本轮**没有跑过任何测试、没有跑过受审 CLI、没有跑过 checker 自检、没有跑过真实 helper、
  没有验证文件系统能力、没有跑过产品**；**012 / 013 / 014 的原件与失败日志逐字保留** ✓。
  因此只能证明"实现与断言按合同逐条对齐且静态自洽"，**不能**证明行为正确；
  **通过与否由 MAIN 冻结的 015 全验（B1→B2→B3）决定**，我不自签任何阶段结论 ✓。
  即便三门全绿，也**只是 L1 PURE_MOCK 的结果**，L2 / L3 / R6 / 真实 FS / 产品门依旧未过 ✓。

### 23.7 案例映射（本轮改动与新增用例）

| 合同项 | 用例 | 对应阶段 |
|---|---|---|
| 014 唯一失败字面量 | `test_proc0_16_a_pending_audit_is_never_cleared_by_a_later_event` | PROC0-16 |
| OWN_LOCK_BINDING 负例①：另一个 authority 的**真实持锁**对象 | `test_a_lock_of_another_authority_never_exempts_this_old_lock` | PROC0-06 |
| OWN_LOCK_BINDING 负例②：未取得对象 + 缺 nonce 旧文件 | `test_an_unacquired_lock_never_exempts_an_old_lock` | PROC0-06 |
| OWN_LOCK_BINDING 负例③：取锁后换成链接 + 读探针 | `test_a_lock_that_became_a_link_is_refused_and_its_target_is_never_read` | PROC0-06 |
| OWN_LOCK_BINDING 正控 | `test_the_real_lock_of_this_authority_still_exempts_its_own_lock` | PROC0-05 / PROC0-06 |
| 故障 fd 清理：发布锁 close 失败 | `test_a_lock_close_failure_after_the_publication_is_not_a_success` | PROC0-10 |
| 故障 fd 清理：父日志 close 失败 | `test_a_parent_log_close_error_keeps_the_wait_and_blocks_the_run`、`test_an_ordinary_error_at_the_log_close_still_waits_once`、`test_proc0_08_a_log_close_failure_after_the_child_keeps_the_wait` | PROC0-08 / PROC0-10 |
| 生产改动：锁身份读取不再跟随链接 | `tools/run-delivery.py`（`_read_lock_entry` / `_own_identity` / `proves_the_lock_of`） | PROC0-06（被上表各用例覆盖） |

### 23.8 当前 source5（本次收口后，实算；基线 `bb1e533`）

| 路径 | SHA-256 | 行数 |
|---|---|---:|
| `tools/run-delivery.py` | `0879c8cf0bcfae1a37e88abb8e8a46c2f5b6032b5f46a558584bc71061771dab` | `3110` |
| `tools/check-delivery-spec.py` | `f7e364a5b8932d10726ab7aa0c8aa214fb5d2ab13cebd5a2c55f8692d9d03add` | `1941`（本轮未改 ✓） |
| `tests/process/test_delivery_admission.py` | `78d1b88716c226d8c6927c8f43f340338eb31c4144bdb6d1e43013baddd7274a` | `2194`（**76** 个用例，72 → 76 ✓） |
| `tests/process/test_delivery_handoff.py` | `a59e5aac1642d4e1cbae70ed5ba7b447433ec29e809be9b109da04685634c663` | `848`（本轮未改 ✓） |
| `tests/process/fixtures/admission_helper.py` | `6b9f4e618f60a44d154194ca67760f801bc83bcec43ff06f6df5b6271b539c4e` | `232`（本轮未改 ✓） |

## 24. 按 MAIN 裁决（MAIN_RULING_AFTER_BOOTSTRAP_015.md）三根因最小修复（2026-11-27）

票：Task `task_52ce8449a0b3` / Dispatch `ctx_13b5d223b500`，**WRITE_ONLY**。只改原五源 + 两 OWN 报告；
**012 / 013 / 014 / 015 的原件、侧车与失败日志全部保留未动** ✓；**未跑任何测试 / CLI / checker 自检 /
helper / FS 能力 / 产品 / R6** ✓；**未做任何 Git 变更** ✓（未 reset、未 stash、未提交、未 push）。
本轮变动集中在 **checker 的局部名、handoff 测试的类归属、helper 的命名 profile** 三处，
**已通过 015 B1 的 runner 一行未改** ✓（`tools/run-delivery.py` 摘要仍是 `0879c8cf…`）。

### 24.1 015 的真实结果（原件保留）

- B1 **绿**：observer **0** / inner **0** / recorder wait **0** / resource **CLEAN** / metadata_ok **true**；
  `Ran 76 tests in 22.293s` → **OK**。
- B2 **红**：observer **2** / inner **1** / recorder wait **1** / resource **CLEAN** / metadata_ok **false**；
  `Ran 27 tests in 6.103s` → **FAILED (failures=1, errors=22)**。
- **B3 NOT_RUN** ✓（B2 非零即停）。

### 24.2 根因①：checker 的局部名遮蔽（`tools/check-delivery-spec.py`）

- **旧事实**：`check()` 入口调用**模块级** helper `digest(release_file)`（第 1056 行），
  但同一函数**末尾**给状态摘要赋了**局部** `digest = hashlib.sha256(...)` / `digest = None`（第 1212-1216 行），
  Python 因此把**整个函数体**的 `digest` 判为局部名 ⇒ 入口那一行在真正做证据检查之前就抛
  `UnboundLocalError` ⇒ 015 的 15 条错误根本没走到真正的判定。
- **改法（最小）**：只把**末尾那个局部名**改名为 `current_state_digest`（连同它的消费处
  `if current_state_digest != authority_digest`），**模块级 `digest(path)` helper 原样保留**，
  全部校验、输入、预期与错误文案**一字未动** ✓。
- **没有全局替换 `digest`** ✓：全仓 46 处 `digest(` 调用（模块 helper）保持不变；
  局部赋值从 1 处变为 **0 处** ✓。
- **新增常设静态自查**：五个文件全量扫描"某函数内的局部名是否遮蔽了模块级 helper" ⇒
  **当前五个文件零命中** ✓（这条扫描能复现本根因，故常设）。
- **行为性证明不靠 AST**：真实 `check()` 入口的正控（`test_the_complete_packet_is_admitted_for_review`、
  `test_the_real_runner_output_is_accepted_by_the_real_checker`）与坏 release 负控
  （`test_proc0_14_a_partial_or_trimmed_packet_is_refused`、`test_a_changed_original_piece_is_refused_by_the_real_checker`、
  `test_a_tampered_capture_piece_is_refused_by_the_real_checker`）现在能走到真实分类并返回 ——
  但**本轮未运行**，只做了静态核对 ✓。

### 24.3 根因②：七个链路用例用错了 fixture 类（`tests/process/test_delivery_handoff.py`）

- **旧事实**：`HandoffCase` 直接继承 `unittest.TestCase`，它的 `build_two_run_chain` 依赖
  `run_chain` / `build_final` / `project`，而这些**只由后面的 `ChainCase`** 提供 ⇒ 7 个真实链路用例
  全部 `AttributeError`。
- **改法（最小、整体移动）**：把 `build_two_run_chain`、`authority_dir`、`rewrite_journal`
  **和依赖它们的七个真实链路用例**整体**移入现有的 `ChainCase`**，用其**已有的生产 runner→checker 链路 fixture**；
  **没有给 `HandoffCase` 挂任何假方法** ✓，**没有复制或删除任何测试** ✓，
  **没有引入第二个继承关系**（两个类仍各自直接继承 `unittest.TestCase`）✓，
  `HandoffCase` 自己的独立 metadata / helper 路径验证用例**一个未动** ✓。
- **移动前后的 AST 测试名集合**：移动前后**测试名集合完全相同**（27 个原测试逐名保留 ✓）；
  **只有类位置变了 7 个**，另**新增 1 个**（根因③的直接例）⇒ 现为 **28** 个：

| 测试名 | 移动前 | 移动后 |
|---|---|---|
| `test_a_changed_original_piece_is_refused_by_the_real_checker` | HandoffCase | **ChainCase** |
| `test_a_capture_piece_that_leaves_the_recorder_directory_is_refused` | HandoffCase | **ChainCase** |
| `test_a_receipt_without_a_committed_admission_is_refused` | HandoffCase | **ChainCase** |
| `test_a_pending_audit_refuses_every_piece_of_evidence` | HandoffCase | **ChainCase** |
| `test_a_single_changed_identity_field_of_the_terminal_is_refused` | HandoffCase | **ChainCase** |
| `test_a_single_changed_identity_field_of_the_admission_is_refused` | HandoffCase | **ChainCase** |
| `test_a_broken_authority_is_refused_and_never_raises` | HandoffCase | **ChainCase** |
| 其余 21 个 | — | 不变 |

- 移动后 `HandoffCase` 只剩 `setUp` / `write_packet` / `check_packet` 三个 fixture 方法 ✓；
  `ChainCase` 现有 `setUp` / `child_identity` / `identity_for` / `make_stage_release` / `run_chain` /
  `build_final` / **`build_two_run_chain`** / **`authority_dir`** / **`rewrite_journal`** ✓。

### 24.4 根因③：helper 的 marker 名称 profile（`tests/process/fixtures/admission_helper.py`）

- **MAIN 的裁决**：内部尚未放行的 helper，其 marker 名称统一为**非空 ASCII `[A-Za-z0-9_-]+`**，
  与本 lane 的 runner / capture 标识同一安全 profile；**严格 fullmatch**，**不 strip**、**不接受尾换行**。
- **改法**：新增 `BARRIER_NAME_PATTERN = re.compile(r"[A-Za-z0-9_-]+")`，
  `validate_barrier_markers` 的名称判定改为 `BARRIER_NAME_PATTERN.fullmatch(name) is None` 即拒绝 ——
  原来的"空 / 非 ASCII / `.` / `..` / `/` / `\`"逐条规则被这一条**严格更严**的 profile 覆盖 ✓；
  根路径校验、已有 held / release、非有限 hold 的原有覆盖**全部保留** ✓。
- **保留的负例**：`name with space` 与 `name/with/slash` 两条断言**原样保留** ✓（未删）。
- **新增直接例** `test_the_helper_marker_name_profile_is_exact`（留在 helper 所属的 `HandoffCase`）：
  正控 `A` / `z9` / `run001` / `run_001` / `run-001` / `a_b-c` / `0` ⇒ 返回 `held` / `release` 路径且**不创建任何标记** ✓；
  负控空串、单个空格、首尾空格、**tab**、**换行**、**尾换行** `name\n`、`name\t`、
  **Unicode**（`naïve`、`名称`）、**dot**（`.`、`..`）、**path escape**（`a/b`、`a\b`、`/absolute`、`../escape`）✓。
- **没有靠实际创建 marker 证明 pure 验证成功** ✓（正控只断言返回路径且文件不存在）✓；
  **没有运行真实 helper 或任何 FS 能力** ✓；**没有建设新的安全平台** ✓。

### 24.5 静态自查与未运行的事实

- ast 解析（五文件 ✓）、symtable 作用域（**零未定义全局引用** ✓）、AST 实参形状 ✓、
  `self.<method>` 解析 ✓、跨文件符号/方法交叉核查 ✓、runner 禁用 API 扫描 ✓、
  **新增"局部名遮蔽模块 helper"全量扫描（零命中）** ✓ —— 全过 ✓。
- 相对 015 冻结：656 recorded_source 里**只有 3 个文件变化**
  （`tools/check-delivery-spec.py`、`tests/process/test_delivery_handoff.py`、
  `tests/process/fixtures/admission_helper.py`），其余 **653 项逐件一致** ✓；
  **8 项 protected_inputs 零差异** ✓；**已通过的 runner 未重写** ✓。
- **实际未运行**：本轮**没有跑过任何测试、没有跑过受审 CLI、没有跑过 checker 自检、没有跑过真实 helper、
  没有验证文件系统能力、没有跑过产品**；只做了一次**纯标准库 `re` 的 profile 语义核对**
  （不加载任何产品 / 测试 / helper 代码，不构成任何行为证据）。
- 因此只能证明"实现与断言按合同逐条对齐且静态自洽"，**不能**证明行为正确，**不自签任何通过** ✓。
  **015 的 B1 只作历史同源证据**：源码已变，**不能冒充新 helper / 新 checker 的当前 B1 通过** ✓；
  MAIN 将用全新 **016** 从 B1→B2→B3 重验 ✓。

### 24.6 当前 source5（本次修复后，实算；基线 `bb1e533`）

| 路径 | SHA-256 | 行数 | 本轮 |
|---|---|---:|---|
| `tools/run-delivery.py` | `0879c8cf0bcfae1a37e88abb8e8a46c2f5b6032b5f46a558584bc71061771dab` | `3110` | **未改** ✓ |
| `tools/check-delivery-spec.py` | `a666b23c979e1dffef384648e89c70227ef56d046e38c985574bce2b650fef79` | `1941` | 改（根因①） |
| `tests/process/test_delivery_admission.py` | `78d1b88716c226d8c6927c8f43f340338eb31c4144bdb6d1e43013baddd7274a` | `2194`（76 例） | **未改** ✓ |
| `tests/process/test_delivery_handoff.py` | `4f4976f2135bb5412e085fc67c681ca8a0ed0ff9836a5c96b85edb1a43fc4837` | `867`（28 例） | 改（根因②③） |
| `tests/process/fixtures/admission_helper.py` | `6f3c092d2e20da5859b2c9e3e239b74185ebdb58bdaac8d9724fb15f34a86b8a` | `239` | 改（根因③） |

### 24.7 案例映射（本轮改动 → 用例位置）

| 根因 | 改动位置 | 直接例 / 行为例（类位置） |
|---|---|---|
| ① checker 局部名遮蔽 | `tools/check-delivery-spec.py` 的 `check()` 末尾局部名 `digest` → `current_state_digest` | 行为例：`test_the_complete_packet_is_admitted_for_review`（HandoffCase，正控）、`test_proc0_14_a_partial_or_trimmed_packet_is_refused`（HandoffCase，坏 release 负控）、`test_a_changed_original_piece_is_refused_by_the_real_checker`（**ChainCase**，坏原件负控）、`test_a_tampered_capture_piece_is_refused_by_the_real_checker`（ChainCase，坏原件负控）、`test_the_real_runner_output_is_accepted_by_the_real_checker`（ChainCase，生产链正控） |
| ② 七个链路用例的类归属 | `tests/process/test_delivery_handoff.py`：3 个 fixture 方法 + 7 个用例 → `ChainCase` | 移动的 7 个用例（见 §24.3 表）+ `ChainCase` 既有 9 个链路用例，共 16 个链路用例全部在 `ChainCase` ✓ |
| ③ helper marker 名称 profile | `tests/process/fixtures/admission_helper.py` 的 `BARRIER_NAME_PATTERN` 与 `validate_barrier_markers` | 新增 `test_the_helper_marker_name_profile_is_exact`（HandoffCase）；保留 `test_the_helper_barrier_validation_is_bounded` 的 space / slash 负例（HandoffCase）；`test_the_helper_barrier_refuses_a_link_in_its_own_path` 未动 ✓ |

## 25. 按 MAIN 裁决（MAIN_RULING_AFTER_BOOTSTRAP_016.md）两项失败的最小修正（2026-11-27）

票：Task `task_1fba13a940de` / Dispatch `ctx_2feb77b619f8`，**WRITE_ONLY**。只改原五源 + 两 OWN 报告；
**012 至 016 的原件、侧车与失败日志全部保留未动** ✓；**未跑任何测试 / CLI / checker 自检 / helper /
FS 能力 / 产品 / R6** ✓；**未做任何 Git 变更** ✓。
**生产 checker 与已过的 runner 一行未改** ✓（相对 016 冻结，656 项里**只有
`tests/process/test_delivery_handoff.py` 变化**，其余 655 项逐件一致 ✓；8 项 protected_inputs 零差异 ✓）。

### 25.1 016 的真实结果（原件保留）

- B1 **绿**：observer **0** / inner **0** / recorder wait **0** / resource **CLEAN** / metadata_ok **true**；
  `Ran 76 tests in 12.806s` → **OK**。
- B2 **红**：observer **2** / inner **1** / recorder wait **1** / resource **CLEAN** / metadata_ok **false**；
  `Ran 28 tests in 6.751s` → **FAILED (failures=2, errors=0)**。
- **B3 NOT_RUN** ✓。

### 25.2 根因①：receipt 负例的 fixture 必须保持 journal 本身合法

**旧事实**：用例用列表推导删除**所有** `run-admitted` 记录，前一 run 的中间事件随之消失、
序号 1/3 断裂，于是先触发 `REJECTED_JOURNAL_BROKEN`，根本没走到"有合法 terminal receipt 但缺当前已提交发布"。

**新 fixture（只改测试自有 fixture，不改生产）**：
1. 从真实 two-run producer 正控开始（`checker.check(...) == []` ✓）。
2. **只截去末尾那条目标 run 的 `run-admitted`**，并先断言它**确为 journal 的最后一条**且**确属目标 run** ✓；
   前一 run 的发布记录、其余事件与 `previous_head` 连接**全部保留** ✓。
3. fixture state 调整为**合法的"terminal 已提交、其发布未提交"状态**：`committed_head` / `sequence` /
   `event_id` 指回真正已提交的 terminal 事件、`slot.publication = "PENDING"`、`slot.publication_error = None`、
   `admission = "BLOCKED"`、`blocked_reason = "RECEIPT_PENDING"`（与生产自己的未发布 terminal 形状一致）✓；
   **不制造 `pending_audit` 或任何残留物去抢先挡住证据检查** ✓。
4. 进完整 checker 之前先用**生产的 `committed_history`** 核：前缀合法、**无任何 journal 损坏错误** ✓、
   目标 run 的 terminal 仍在 ✓、前一 run 的发布仍在 ✓、**只有目标 run 缺 admitted** ✓。
5. 完整 check 必须**精确**拒绝目标 slot：`"%s: no committed run-admitted event publishes this run"` ✓；
   并断言**没有** `REJECTED_JOURNAL_BROKEN` 类代证 ✓、**未被修改的另一个 slot 不被误报** ✓。
6. 还原原 journal 与原 state 后，完整正控**仍应通过** ✓。

### 25.3 根因②：`run_id` 是定位键，其余字段按生产消费条件精确诊断

`check_admission_event`（`tools/check-delivery-spec.py:383-389`）用 `detail.run_id` **定位**当前 receipt 的发布事件：
只改 `run_id` 时精确的事实就是"**没有匹配的 run-admitted 事件发布这个 run**"，而不是"读到一条字段有错的候选"。
因此十项断言**逐个绑定生产函数的真实条件**（全部带目标 slot）：

| 被改字段 | 断言的精确拒绝（生产出处） |
|---|---|
| `run_id` | `%s: no committed run-admitted event publishes this run`（定位失败，`check_admission_event` :388-389） |
| `command_id` / `capture_basename` / `release_sha256` / `owner_task` / `generation` / `phase` | `%s: the admission event does not carry <field>`（`check_run_identity` :376-380，逐字段比对） |
| `terminal_event_id` | `%s: the admission event does not bind the receipt terminal event`（:397-398） |
| `terminal_sequence` | `%s: the admission event does not bind the receipt sequence`（:399-400） |
| `receipt_sha256` | `%s: the admission event does not bind the receipt digest`（:403-404） |

**没有为凑字面去改生产的拒绝逻辑，也没有放宽任何规则** ✓；terminal 矩阵的七项按
`%s: the terminal event does not carry <field>` 绑定 ✓。

### 25.4 根因③：两个变异矩阵必须互相独立

**旧事实**：两个矩阵只在整个 `for` 结束后恢复 journal，且 `rewrite_journal` 会改**全部**同 action 事件，
后续迭代带着上一轮改坏的字段跑 ⇒ 不能证明"单事件单字段的独立拒绝"。

**新写法**：
- `rewrite_journal(authority, action, run_id, field, value)` 现在**按 action + run_id 选唯一一条目标事件**，
  **只改一个字段**，其余事件与字段**原样** ✓；命中证明由返回值给出：**目标事件**、**真正变化的字段集合**
  （必须恰为 `[field]`）、**记录条数**（必须与原始一致）✓。
- **每一轮之前从同一份原始字节恢复**（`journal.write_bytes(original)`）⇒ 任何一轮都不继承上一轮的破坏 ✓。
- 每轮三项都成立：**正常链正控**（还原后 `check == []`）→ **精确拒绝**（上表的字符串 + 目标 slot）→
  **还原正控**（再还原一次并 `check == []`）✓。
- 用 `unittest.subTest` 包住每一轮 ⇒ **所有字段在同一次 B2 中暴露结果**，不会因首字段断言失败让余项未执行 ✓。
- **未被修改的另一个 slot 不被此变异误报**（断言问题列表里不含另一个 slot id）✓。
- terminal **7** 项与 admission **10** 项的**原覆盖全部保留**，未删除、未复制、未新增业务功能或验证框架 ✓。

### 25.5 原 28 个测试名保留清单与静态自查

- **28 个原测试名逐名保留** ✓（AST 比对：移动前后集合完全相同；本轮**未改名、未删除、未新增**测试）：
  `HandoffCase` 12 个（`test_the_complete_packet_is_admitted_for_review`、
  `test_the_cli_never_runs_without_the_external_trust_root`、
  `test_a_ready_packet_exits_zero_and_never_claims_business_acceptance`、
  `test_proc0_14_a_partial_or_trimmed_packet_is_refused`、
  `test_proc0_14_an_unapproved_same_source_stage_release_is_refused`、
  `test_proc0_14_a_missing_contract_binding_is_refused`、
  `test_proc0_15_a_capture_from_another_case_is_refused`、
  `test_an_artefact_outside_the_derived_location_is_never_read`、
  `test_the_real_checker_self_test_completes_with_its_established_negatives`、
  `test_the_helper_barrier_validation_is_bounded`、
  `test_the_helper_marker_name_profile_is_exact`、
  `test_the_helper_barrier_refuses_a_link_in_its_own_path`），
  `ChainCase` 16 个（含上一轮移入的 7 个链路用例与既有的 9 个链路用例）。
- 静态自查：ast 解析（五文件 ✓）、symtable 作用域（**零未定义全局引用** ✓）、AST 实参形状 ✓、
  `self.<method>` 解析 ✓、跨文件符号/方法交叉核查 ✓、runner 禁用 API 扫描 ✓、
  **"局部名遮蔽模块 helper"全量扫描（零命中）** ✓ —— 全过 ✓。
- **实际未运行**：本轮**没有跑过任何测试、没有跑过受审 CLI、没有跑过 checker 自检、没有跑过真实 helper、
  没有验证文件系统能力、没有跑过产品**；因此只能证明"fixture 与断言按合同逐条对齐且静态自洽"，
  **不能**证明行为正确，**不自签任何通过** ✓。
  **016 的 B1 绿只是历史同源证据**：源码已变，**不能冒充当前 B1 通过** ✓；MAIN 将用全新 **017** 重验 ✓。

### 25.6 当前 source5（本次修正后，实算；基线 `bb1e533`）

| 路径 | SHA-256 | 行数 | 本轮 |
|---|---|---:|---|
| `tools/run-delivery.py` | `0879c8cf0bcfae1a37e88abb8e8a46c2f5b6032b5f46a558584bc71061771dab` | `3110` | **未改** ✓ |
| `tools/check-delivery-spec.py` | `a666b23c979e1dffef384648e89c70227ef56d046e38c985574bce2b650fef79` | `1941` | **未改** ✓（不为测试改生产） |
| `tests/process/test_delivery_admission.py` | `78d1b88716c226d8c6927c8f43f340338eb31c4144bdb6d1e43013baddd7274a` | `2194`（76 例） | **未改** ✓ |
| `tests/process/test_delivery_handoff.py` | `1ef6030f4691cb1fd6e718754a385363f111a48df92064624035ff2e51fe72f5` | `1030`（28 例） | 改（根因①②③） |
| `tests/process/fixtures/admission_helper.py` | `6f3c092d2e20da5859b2c9e3e239b74185ebdb58bdaac8d9724fb15f34a86b8a` | `239` | **未改** ✓ |

### 25.7 案例映射（本轮改动 → 用例位置）

| 根因 | 改动位置 | 用例（类位置） |
|---|---|---|
| ① receipt 负例的 fixture | `tests/process/test_delivery_handoff.py` 的 `test_a_receipt_without_a_committed_admission_is_refused` | `ChainCase`；断言链：末尾 run-admitted 属目标 → 截去它 → `committed_history` 无损坏 → 目标 terminal 仍在 / 前一 run 发布仍在 / 目标缺 admitted → 完整 check 精确报 "no committed run-admitted event publishes this run" → 无 `REJECTED_JOURNAL_BROKEN` → 另一 slot 未被误报 → 还原后正控通过 |
| ② `run_id` 定位键与逐字段精确诊断 | 同文件的 `test_a_single_changed_identity_field_of_the_admission_is_refused`（十项映射见 §25.3 表） | `ChainCase`；terminal 版 `test_a_single_changed_identity_field_of_the_terminal_is_refused`（七项）按 "does not carry <field>" 绑定 ✓ |
| ③ 矩阵独立性 | 同文件的 `rewrite_journal`（按 action + run_id 选唯一目标、只改一个字段、返回命中证明）与两个矩阵用例 | `ChainCase`；每轮 = 还原 → 正控 → 单事件单字段变异（证明字段集合恰为 `[field]`、记录数不变、action 正确）→ 精确拒绝 → 另一 slot 未被误报 → 还原正控；`subTest` 保证 7 + 10 项在同一次 B2 中全部暴露 ✓ |

## 26. 按 MAIN 裁决（MAIN_RULING_AFTER_BOOTSTRAP_016.md）同批返修（2026-11-27）

票：Task `task_1fa700f3d627` / Dispatch `ctx_eb42ae2d5da6`，**WRITE_ONLY**。
执行票是 `l2-review-post017/MAIN_REPAIR_RELEASE.md`（**不是** 016 的局部 fixture 裁决 ✓），
开工基线是 `e85b6a884222850eeb0768a485c158348acddeb1`（**不是** `bb1e533` ✓）。
只改原五源 + 两 OWN 报告；
**012 至 017 的原件、侧车与失败日志全部保留未动** ✓；**未跑任何测试 / CLI / checker 自检 / helper /
FS 能力 / 产品 / R6** ✓；**未做任何 Git 变更** ✓（未 reset、未 stash、未 commit、未 push）。
输入：独立审查 `ctx_b5cf4e489025` 的 **REQUEST_CHANGES**（3 BLOCKER、7 MAJOR、1 MINOR）与
`MAIN_RULING_AFTER_BOOTSTRAP_016.md`；已逐条读完 `l2-review-post017/REVIEW.md`、`FINDINGS.json`、
`CASE_COVERAGE.json`、`INPUTS.json` 与 bootstrap-017 的 `MAIN_CAPTURE_VERIFICATION.json`、
`FROZEN_CANDIDATE.json`。

### 26.1 逐条映射（P017-01..11 → 代码 / 用例 / 边界）

| 编号 | 改动位置 | 直接例（真实测试名） | 前置 / 触达 / 断言 | 未验证边界 |
|---|---|---|---|---|
| **P017-01** | `run-delivery.py`：`require_cleared_barrier`（HELD 与 UNKNOWN 分列）；**STARTING 预约**的 `with` 退出后立刻 `require_cleared_barrier`（**未清即零 Popen**）；**RUNNING** 事务的 cleanup 写回 `persist_error`；**terminal** 事务的 cleanup 未清则 `terminal_error` 且**不写 receipt** | `test_a_reservation_whose_barrier_is_not_cleared_starts_no_child`（HELD⇒spawn=0、锁仍在、预约保留）、`test_an_unlink_error_after_the_lock_is_gone_still_admits_the_run`（gone⇒RELEASED、exit0、附 unlink 诊断）、`test_an_unobservable_unlink_error_is_not_a_success_and_claims_no_lock`（UNKNOWN⇒`COMMIT_CLEARANCE_UNKNOWN`、**不宣称"锁还在"**）、`test_a_terminal_whose_barrier_is_not_cleared_writes_no_receipt` | 三种 unlink 事实由 `unlink_facts()` 在真实 `os.unlink` 上注入（gone 真删后报错、unobservable 换成不可读身份、terminal 只在状态为 TERMINAL 时失败） | 真实跨进程 unlink 失败与平台能力未测（L3 另票） |
| **P017-02** | `check-delivery-spec.py`：`read_run_credential`（**每个 runtime slot 都读凭据**，bootstrap slot 不需要）；`check_terminal_receipt` 新增 receipt↔**实际六件摘要**、receipt↔sidecar 实际摘要、receipt↔credential 实际摘要、terminal 事件 detail 的 `outer`/`inner_exit`/`resource_status`/`metadata_ok`；sidecar 的 `metadata_ok`、cleanup/epoch/boot/wrapper 交叉 | `test_a_run_without_its_credential_is_refused`（真实 mock producer 的链）、B3 自检 `run_credential_is_missing`、`receipt_does_not_bind_the_credential`、`sidecar_does_not_certify_the_metadata`、`terminal_event_does_not_certify_the_metadata` | 正控是**真实两 run 生产链**（B2 的 `build_two_run_chain`）；逐项单改/缺件各一条 | 真实 helper 的 credential 字段仍待 L3 |
| **P017-03** | `check-delivery-spec.py`：`committed_history` 返回 **authority_status**（`absent`/`usable`/`unresolved`）；`check()` 在 `unresolved` 时**立即返回**，不进入 case 循环 | `test_an_unresolved_authority_stops_the_reading_of_the_evidence`（pending 审计 + **Path.read_bytes/read_text 读探针**：recorder 目录与产物根**零内容读取**） | 探针覆盖真实读路径（`Path.read_bytes`/`read_text`）；正控是正常双 run 链 | 坏 slot/坏 journal 的短路由自检覆盖（见 §26.3） |
| **P017-04** | `run-delivery.py`：`validate_state_relations` 增**双向**相位/槽关系、**活槽与绑定一致**、活槽无绑定即拒、terminal 槽必须已结算、write lease 字段与类型；`committed_journal_records`（严格连续/唯一/相接）；`commit_event` 扩展 journal 前**先证 head**；`command_status` 证 head 与 journal | `test_a_contradictory_authority_state_is_refused_everywhere`（顶层 RUNNING + 槽 TERMINAL ⇒ run 与 rebind 都 `STATE_SCHEMA_INVALID`、零 spawn）、`test_a_live_slot_without_a_binding_is_refused_everywhere` | 坏状态直接写入权威文件（不经 commit）⇒ 读取即拒 | 真实 journal 断链/坏尾的跨进程事实未测 |
| **P017-05** | `check-delivery-spec.py`：`load_json_and_digest`（**同一 buffer 解析并摘要**）；`read_authority_state` 返回 (state, digest)；release/contract/凭据/sidecar/receipt 都读一次；`check()` 起止**同序**（先锁后内容）并比 head；失败凭据**不再重读原件与日志**；派生 receipt 加 canonical 检查 | `test_an_authority_state_that_changes_during_the_check_is_refused`（A→B 模拟，摘要不同即拒） | 状态读取探针替换 checker 的 `read_authority_state`，第二次读返回 B | 真实并发写入的窗口未测 |
| **P017-06** | `run-delivery.py`：`_fsync_dir_strict` **分离目录 sync 与其 close**（close 失败返回 cleanup=BLOCKED，不再冒充 durability 未知）；`commit_event` 的 final sync close 失败 ⇒ **commit 仍 PROVEN、cleanup BLOCKED、留锁**（`COMMIT_CLEANUP_BLOCKED`）；失败 commit 附**固定 observation**；`_fsync_dir`（产物目录）不再吞错；锁 close 失败后**不重复 close 同一 fd**；run payload 增 `state_admission` 与**有效准入** | 既有 `test_a_lock_close_failure_after_the_publication_is_not_a_success`（锁 fd close 边界 ✓）与新增 `test_a_terminal_whose_barrier_is_not_cleared_writes_no_receipt` | 目录 fd close 的**直接**用例仍缺（见 §26.3 未闭合项） | 真实目录 fsync 失败与断电语义未测 |
| **P017-07** | `run-delivery.py`：returned child 之后的**普通异常**（epoch 读取、RUNNING 提交）统一捕获并保 phase/type/reason；`evaluate_capture` 的失败**不再提前退出**而是变成 metadata 事实；`run-no-child` 也带**终局锚**；UNKNOWN 槽的晚请求改为拒绝而非 `ALREADY_TERMINAL`；receipt 只在**资格确认后**写 | `test_an_ordinary_error_after_the_child_is_a_structured_refusal`（`RuntimeError` ⇒ 结构化 identity_error、**wait 恰 1 次**、非准入、终局提交） | 计数用真实 wrapper（`counting_popen`）而非布尔 ✓ | 真实 wrapper 死亡注入仍待另票 |
| **P017-08** | `check-delivery-spec.py`：sidecar 格式**按已批 phase 判定**（BOOTSTRAP_CODE ⇒ `narralens.proc0-bootstrap-observation@1`；TOOL_RUNTIME ⇒ `narralens.proc0-run-sidecar@2`），**两格式不可互换**；自检合成件按层写对应格式 | `test_the_two_sidecar_formats_are_not_interchangeable`（runtime 槽写 bootstrap 格式 ⇒ 拒） | 正控是真实两 run 生产链；bootstrap 正控由 B3 合成件承担 | 真实 017 三份 bootstrap 旁证的**历史 final 引用**未跑（017 capture 不改） |
| **P017-09** | `admission_helper.py`：`resolve_barrier_root` 查**从文件系统根到叶子的整条链**（含 trusted root 自身与更高祖先）、区分**缺失/未知/既存/链接**、**既存普通目录不再复用**（`BARRIER_ROOT_ALREADY_EXISTS`）；`run_barrier` **独占创建**新根 | `test_the_helper_barrier_root_must_be_new_and_free_of_links`（正控）、`test_the_helper_refuses_an_existing_barrier_root`、`test_the_helper_refuses_a_link_at_every_level_of_the_chain`（project/var/selftest/leaf **四级各自真正到达链接判定**）、`test_the_helper_refuses_an_unobservable_barrier_chain` | 纯 validator，**不启动 helper** ✓ | 真实 helper 与文件系统能力仍待另票 |
| **P017-10** | 旧捕获**不改** ✓；计数勘误记于 §26.5 | — | — | 任何修改后的新数只在新 capture 报告里出现 ✓ |
| **P017-11** | `run-delivery.py`：`command_run` 入口要求 **phase = TOOL_RUNTIME**、**runtime_class ∈ {FINITE_TOOL_HELPER}**、**allocation.phase = release.phase**；三项都在**预约与 Popen 之前** | `test_a_bootstrap_release_never_reaches_the_reservation`、`test_a_bootstrap_runtime_class_never_reaches_the_reservation`、`test_an_allocation_of_another_phase_never_reaches_the_reservation`（均**零预约、零 spawn**）；正控是**全部 76 条原 L1 用例**改用 L3 形状的 release | fixture 由 BOOTSTRAP_CODE 改为 TOOL_RUNTIME（见 §26.3） | 真实 BOOTSTRAP 票的执行主体仍是原 recorder + 固定观察器，未变 |

### 26.2 共同根因的整批顺序

按 MAIN 的次序落地：**稳定权威读取与验证**（P017-04、P017-05 的读侧）→ **事务提交 / clearance**
（P017-01、P017-06）→ **producer 终局**（P017-07、P017-11）→ **consumer 闭链 / 短路**（P017-02、P017-03、P017-08）
→ **helper 与覆盖**（P017-09）。**没有新增第二套状态权威** ✓（校验仍在 `validate_state` 一处 ✓），
**没有堆叠重复校验器** ✓（checker 复用既有 `check_*` 函数并把凭据读一次 ✓），
**没有改合同来适配实现** ✓，**没有重写产品或新框架** ✓。

### 26.3 与合同不符的 fixture 与期望（逐条说明依据）

| 位置 | 原值 | 现值 | 依据 |
|---|---|---|---|
| `test_delivery_admission.py` 的 `make_release()` | phase `BOOTSTRAP_CODE`、runtime_class `PURE_MOCK`、allowed_phases `["BOOTSTRAP_CODE"]`、allocation phase `BOOTSTRAP_CODE` | phase `TOOL_RUNTIME`、runtime_class `FINITE_TOOL_HELPER`、allowed_phases `["TOOL_RUNTIME"]`、allocation phase `TOOL_RUNTIME` | 主合同 §6.1/§6.2：L1 由**原 recorder FIRST** 直接执行，L3 才是 runner 的执行阶段；直接测试的是 runner 本身，其夹具必须是 runner **获准执行**的 L3 形状（B2 的真实链夹具本来就是 TOOL_RUNTIME ✓） |
| `test_delivery_admission.py` 的 `seeded_slot("RUNNING"/"UNKNOWN")` 两个种子里 | 顶层无绑定 | 顶层补 `bound_release_sha256`/`bound_owner_task`/`generation` | 已批补充 D2：STARTING/RUNNING 必须有完整 slot 且**同当前 binding**；原种子与 D2 冲突 |
| `check-delivery-spec.py` 自检合成 terminal detail | `recorder_wait_returncode` | 增加 `outer`、`metadata_ok` | 生产 terminal 事件的真实字段就是 `outer`/`metadata_ok`（`run-delivery.py` 的 `run-terminal` detail ✓） |

**原 76 条 L1 与 28 条 B2 用例名一条未删** ✓（AST 比对：admission 76 → **86**（+10 新增）、
handoff 28 → **36**（+8 新增）✓；原名全部保留 ✓）。

### 26.4 静态自查（本轮只做静态自审）

- ast 解析（五文件 ✓）；symtable 全局引用扫描（**零未定义全局引用** ✓）；
  AST 实参形状扫描 ✓；`self.<method>` 解析扫描 ✓；跨文件符号/方法交叉核查 ✓；
  runner 禁用 API 扫描（`os.kill`/`os.fork`/`os.waitpid`/`prctl`/`import signal` **全部不存在** ✓）；
  **局部名遮蔽模块 helper 的全量扫描（五文件零命中）** ✓。
- 相对 017 冻结：656 recorded_source 中**只有本轮改动的 5 个文件**变化，其余 **651 项逐件一致** ✓；
  **8 项 protected_inputs 零差异** ✓；**012 至 017 的捕获与旧票未改** ✓。
- **实际未运行**：本轮**没有跑过任何测试、没有跑过受审 CLI、没有跑过 checker 自检、没有跑过真实 helper、
  没有验证文件系统能力、没有跑过产品**；因此**只能证明"实现与断言按合同逐条对齐且静态自洽"**，
  **不能**证明行为正确，**不自签任何阶段结论** ✓。**历史同源全绿的是 017**（76/28 全绿 ✓），
  而 **016 的 B2 曾失败**（22 errors + 1 failure ✓）—— 源码已变，**不能冒充当前 B1 通过** ✓；
  MAIN 将另发全新的一票与唯一捕获名 ✓。

### 26.5 P017-10 的计数勘误（只在本报告出现）

- **017 B3 原始 JSON**：`negative_branches` 共 **25** 个标签，其中 **`complete_packet_admitted` 是正控**，
  其余 **24** 个是拒绝检查（`wrong_external_sha_rejected` 也是拒绝 ✓）。
- **本轮修改后的新数**（只在新 capture 报告里出现 ✓）：`negative_branches` 共 **32** 个标签
  = **1 个正控**（`complete_packet_admitted`）+ **31 个拒绝分支**（30 条 `reject(...)` + `wrong_external_sha_rejected` ✓）。
- **旧捕获不改** ✓：017 的 B3 原文仍是 25 个标签 ✓。

### 26.6 当前 source5（本次收口后，实算；基线 `e85b6a8`）

| 路径 | SHA-256 | 行数 |
|---|---|---:|
| `tools/run-delivery.py` | `d6f9d504aa8f193a3958cd69e58a70e7876ce5c2360e07c2c5a9aa500bdd2082` | `3390` |
| `tools/check-delivery-spec.py` | `e43f738cee8a8cff2e60476f245e2ddd7916e6c4a9e39dc4b988258c5e0aa6f2` | `2168` |
| `tests/process/test_delivery_admission.py` | `23f4a98dba9353125b2a7327083f1f33a961255c0da649768a792824856903fc` | `2404`（**86** 例） |
| `tests/process/test_delivery_handoff.py` | `c7c2517fbb3fb2a864024a67962323935bb7b8a68ea94000f616fbdf02fc5d36` | `1200`（**36** 例） |
| `tests/process/fixtures/admission_helper.py` | `845ec89bfad8d41246847b39ccaa724bfe51a312a28856efdb2e6c5d2c747182` | `260` |

### 26.7 未闭合项（如实列出，不静默略过）

1. **目录 fd close 的直接用例仍缺**（P017-06 的复验要求里明确写着"不得以锁 fd-close 测试冒充目录 fd-close"）：
   生产侧已把目录 sync 与其 close 分开 ✓，但**还没有一条直接针对目录 fd close 的测试**；本轮只补了
   状态矩阵与事务边界的用例 ✗。**这是本轮已知未闭合的一条** ✓。
2. **坏 slot / 坏 journal 的短路由 I/O 探针**只在 pending 审计这一形状上直接覆盖 ✓；坏 journal 与坏 slot
   的形状由自检分支覆盖（`a_broken_journal_line_is_not_skipped` ✓），但**没有各自的读探针用例** ✗。
3. **真实 BOOTSTRAP 旁证的历史 final 引用**未做成直接用例（P017-08 的复验要求的"历史 final 引用"部分）✗；
   自检的合成 bootstrap 层承担了格式正控 ✓。
4. **成功槽凭据的"摘要互证"**：本轮已把 receipt↔credential↔sidecar↔实际六件串成一条链 ✓，
   但"两件互相伪造而彼此相等"的反例（两侧一起改）**没有单独的用例** ✗（链上的每一对都有单侧负例 ✓）。
5. **P017-07 的"未命中失败断言不发布"**：凭据的 `case_passed=false` 已进链 ✓，但"调用者只核凭据存在"的
   旧路径已无（凭据成为必读件 ✓）✓，**缺一条专门的用例** ✗。

## 27. post017 静态交还完整性补齐（MAIN_REPAIR_COMPLETENESS.md）

票：Task `task_ad3c64bf5b40` / Dispatch `ctx_c194ac8c6c19`，**WRITE_ONLY**，延续
`l2-review-post017/MAIN_REPAIR_RELEASE.md`。只改原五源 + 两 OWN 报告；
**012 至 017 的原件、侧车与失败日志全部保留未动** ✓；**未跑任何测试 / CLI / checker 自检 / helper /
FS 能力 / 产品 / R6 / Git** ✓；**未做任何 Git 变更** ✓。
本轮把报告 §26.7 **自列的五个缺口**当成本票的复验条件补齐 ✓，并**修正了本次交还的事实归属**（见 §27.6）✓。

### 27.1 目录 fd close 的精确直接用例（P017-06 复验条件）

- **改法**：`_fsync_dir_strict` 的 close 失败已经与 sync 失败分列 ✓（commit 仍 PROVEN、cleanup BLOCKED、留锁 ✓）；
  本轮补上**直接用例**：在真实 authority **目录**描述符上注入 close 报错（**不是**锁 fd ✓），
  由生产 `commit_event` 真实触达 ✓（**没有 mock 整个 commit_event** ✓）。
- **真实新测试名**：
  - `test_a_directory_handle_that_cannot_be_closed_keeps_the_commit_and_the_barrier`（RunnerCase）：
    commit=**PROVEN** ✓、cleanup=**BLOCKED** ✓、**原 barrier 保留** ✓、status 的**有效准入 BLOCKED** ✓、
    后续 **run / begin-write / rebind 都不前进** ✓、**STARTING 边界零 Popen** ✓。
  - `test_a_directory_sync_that_fails_leaves_the_durability_unknown`（RunnerCase）：
    **目录 fsync 本身失败 ⇒ durability 未知**（`outcome != PROVEN`、`durability == UNKNOWN`）的对照 ✓。
- **触达边界**：注入点是 `os.open`/`os.fsync`/`os.close` 上的**真实目录描述符**（按路径识别），
  文件句柄与其它 fd 不受影响 ✓。
- **正/负对照**：close 失败 ⇒ PROVEN+BLOCKED ✓；fsync 失败 ⇒ UNKNOWN ✓ —— 两条边界**互不冒充** ✓。
- **未运行状态**：**未运行** ✓（本票无 runtime ✓）。

### 27.2 坏 journal 与矛盾 slot 的零下游读取探针（P017-03 复验条件）

- **改法**：checker 的 `committed_history` 现在把**journal 坏行**与**状态自相矛盾**都判为
  `unresolved` ✓ ⇒ `check()` 在 case 层之前就返回 ✓（**不读任何 capture / sidecar / credential / receipt** ✓）。
- **真实新测试名**（ChainCase）：
  - `test_a_broken_journal_stops_the_reading_of_the_evidence`：**坏尾**（追加不可解析行）与
    **连续性断裂**（末条 sequence 跳号）两个变异 ✓，逐个恢复原件并**重证正常链** ✓。
  - `test_a_contradictory_authority_slot_stops_the_reading_of_the_evidence`：**同形矛盾 slot**
    （槽称 live 而权威自身已终局）✓。
- **探针**：spy 在 `Path.read_bytes` / `Path.read_text` 的**内容读取边界** ✓，**只记录不阻断** ✓
  （**不屏蔽权威读取** ✓）；断言 `recorder` 目录与产物根下的读取数**为零** ✓；
  使用的是**无害文件**（真实的链产物）✓。
- **正/负对照**：正常链可准入 ✓（每个变异后重证 ✓）；坏 journal 与矛盾 slot 各自在**读到证据之前**被拒 ✓
  —— **不以 pending 分支代证** ✓（pending 的那条用例仍是独立的一条 ✓）。
- **未运行状态**：**未运行** ✓。

### 27.3 原 BOOTSTRAP observation 的历史 final 引用正控（P017-08 复验条件）

- **改法**：checker 的 sidecar 格式**按已批 phase 判定** ✓（BOOTSTRAP_CODE ⇒
  `narralens.proc0-bootstrap-observation@1`；TOOL_RUNTIME ⇒ `narralens.proc0-run-sidecar@2` ✓），
  两格式**不可互换** ✓；本轮补上**原格式同形纯 fixture 的历史引用链** ✓。
- **真实新测试名**（ChainCase）：
  - `test_the_original_bootstrap_observation_is_still_admitted`：按**固定 observer 输出的字段形状**
    构造纯 fixture ✓（`format`、`evidence_layer`、`source`/`protected`、`source_pre/post`、
    `protected_pre/post`、`capture_digests`、`inner_exit`、`recorder_wait_returncode`、`epoch`、
    `boot_id`、`identity_error`、`resource_status`、`metadata_ok`、`cleanup_source`、`scope_limit` ✓），
    绑定**同源 stage release** ✓、**六件实际摘要** ✓、**原 sidecar 摘要** ✓ 与 case slot ✓，
    经**真实 checker** 走完历史 stage → final 引用链 ✓。
  - `test_the_run_sidecar_is_refused_in_a_bootstrap_slot`：把 run sidecar 放进 bootstrap 槽 ⇒ 拒 ✓。
    （反向的 runtime 槽拒绝 bootstrap observation 由既有的
    `test_the_two_sidecar_formats_are_not_interchangeable` 承担 ✓。）
- **边界**：**不读、不改、不转换任何旧票或捕获，不调用 observer** ✓；fixture 用**当前源码**如实构建 ✓，
  因此它证明的是「**原格式同形纯 fixture 支持**」✓；
  **「真实 017 final 运行已验」仍然 NOT_RUN** ✓（017 的捕获不重跑、不复用 ✓）。
- **未运行状态**：**未运行** ✓。

### 27.4 两件彼此相等但与真实字节不符（P017-02 复验条件）

- **改法**：checker 的闭链已经按**实际受检字节**比对 ✓（receipt↔实际六件 ✓、receipt↔credential 实际摘要 ✓、
  receipt↔sidecar 实际摘要 ✓），**不是两件互比** ✓。
- **真实新测试名**：`test_two_artefacts_that_agree_with_each_other_are_refused`（ChainCase）：
  在真实 mock producer 正控上，让 **receipt 与 terminal 事件的 `capture_digests` 互相一致**却**不等于被绑定的真实原件** ✓
  ⇒ checker 以 `the receipt digests differ from the original pieces of this run` 拒绝 ✓；
  并断言**不是**早期无关拒绝（无 `REJECTED_SLOT_BINDING_MISMATCH` ✓）；恢复后正控通过 ✓。
- **正/负对照**：一致但错误的声明 ⇒ 按实际字节被拒 ✓；真实声明 ⇒ 准入 ✓。
- **未运行状态**：**未运行** ✓。

### 27.5 未命中失败断言不得发布（P017-07 复验条件）

- **生产改法**：`_write_credential` 现在把「**必需断言未在原日志命中**」这一事实交回调用方 ✓；
  terminal 的资格判定新增 `CASE_QUALIFICATION_NOT_PROVEN` ✓ ⇒ 该 run **不设 PENDING、不写 receipt、不发布 run-admitted** ✓。
- **真实新测试名**（ChainCase）：
  - `test_a_run_whose_assertion_was_not_reached_is_never_published`：**inner 预期码命中**（1 ✓）但
    **原日志缺必需断言** ✓ ⇒ `credential.case_passed=false` ✓ ⇒ 无 `run-admitted` ✓、**无 receipt** ✓、
    **不是有效 READY** ✓，同时**原 owner 真实 wait 恰一次** ✓（计数探针 ✓）与原结果保留 ✓。
  - `test_a_run_whose_assertion_was_reached_is_published`：**只补齐断言**后的正向对照 ✓ ⇒ 正常发布 ✓。
  - **没有 mock evaluator** ✓（走真实 mock producer 与真实日志消费 ✓）。
- **未运行状态**：**未运行** ✓。

### 27.6 本次交还的事实归属修正

| 事实 | 更正 |
|---|---|
| 开工基线 | **不是** `bb1e533` ⇒ 实为 **`e85b6a8`** ✓ |
| 执行票 | **不是** 016 的局部 fixture 裁决 ⇒ 实为 **`l2-review-post017/MAIN_REPAIR_RELEASE.md`**（本票延续 `MAIN_REPAIR_COMPLETENESS.md`）✓ |
| 历史全绿 | **017 才是 76/28 全绿** ✓；**016 的 B2 曾失败**（22 errors + 1 failure ✓）——不再写「016 三门全绿」 ✓ |
| 下一票 / 捕获 | **由 MAIN 新分配** ✓；**绝不重建或复用 017** ✓ |
| 历史段 | §18–§26 **原样保留** ✓，旧结论不重写 ✓ |

### 27.7 原 11 项映射按实际完整性更新（不把缺测试写成已证闭环）

| 编号 | 生产改动 | 直接例（真实测试名） | 本轮新增 | 状态 |
|---|---|---|---|---|
| P017-01 | 每次锁退出的真实 clearance 约束下一步 | `test_a_reservation_whose_barrier_is_not_cleared_starts_no_child`、`test_an_unlink_error_after_the_lock_is_gone_still_admits_the_run`、`test_an_unobservable_unlink_error_is_not_a_success_and_claims_no_lock`、`test_a_terminal_whose_barrier_is_not_cleared_writes_no_receipt` | — | 有直接例，**未运行** ✓ |
| P017-02 | 凭据成为 runtime slot 必读件；receipt↔实际六件/凭据/sidecar 摘要闭链 | `test_a_run_without_its_credential_is_refused`、`test_two_artefacts_that_agree_with_each_other_are_refused`、B3 `run_credential_is_missing` / `receipt_does_not_bind_the_credential` | `test_two_artefacts_that_agree_with_each_other_are_refused` | 有直接例，**未运行** ✓ |
| P017-03 | 权威不可用时在 case 层之前停读 | `test_an_unresolved_authority_stops_the_reading_of_the_evidence`、`test_a_broken_journal_stops_the_reading_of_the_evidence`、`test_a_contradictory_authority_slot_stops_the_reading_of_the_evidence` | 后两条 | 有直接例，**未运行** ✓ |
| P017-04 | 状态矩阵双向校验；journal 前先证 head | `test_a_contradictory_authority_state_is_refused_everywhere`、`test_a_live_slot_without_a_binding_is_refused_everywhere`、`test_a_broken_journal_stops_the_reading_of_the_evidence` | — | 有直接例，**未运行** ✓ |
| P017-05 | 同一 buffer 解析并摘要；起止同序复核 | `test_an_authority_state_that_changes_during_the_check_is_refused` | — | 有直接例，**未运行** ✓ |
| P017-06 | 目录 sync 与其 close 分列 | `test_a_directory_handle_that_cannot_be_closed_keeps_the_commit_and_the_barrier`、`test_a_directory_sync_that_fails_leaves_the_durability_unknown`、`test_a_lock_close_failure_after_the_publication_is_not_a_success` | 前两条 | 有直接例，**未运行** ✓ |
| P017-07 | 普通异常结构化；wait 恰一次；资格确认后才发布 | `test_an_ordinary_error_after_the_child_is_a_structured_refusal`、`test_a_run_whose_assertion_was_not_reached_is_never_published`、`test_a_run_whose_assertion_was_reached_is_published` | 后两条 | 有直接例，**未运行** ✓ |
| P017-08 | sidecar 格式按 phase 判定，两格式不可互换 | `test_the_original_bootstrap_observation_is_still_admitted`、`test_the_run_sidecar_is_refused_in_a_bootstrap_slot`、`test_the_two_sidecar_formats_are_not_interchangeable` | 前两条 | 有直接例，**未运行** ✓ |
| P017-09 | helper 全链祖先、新根独占 | `test_the_helper_barrier_root_must_be_new_and_free_of_links`、`test_the_helper_refuses_an_existing_barrier_root`、`test_the_helper_refuses_a_link_at_every_level_of_the_chain`、`test_the_helper_refuses_an_unobservable_barrier_chain` | — | 有直接例，**未运行** ✓ |
| P017-10 | 旧捕获不改，计数勘误在报告 | 报告 §26.5 | — | 文档，**未运行** ✓ |
| P017-11 | run 入口只接受 TOOL_RUNTIME + FINITE_TOOL_HELPER | `test_a_bootstrap_release_never_reaches_the_reservation`、`test_a_bootstrap_runtime_class_never_reaches_the_reservation`、`test_an_allocation_of_another_phase_never_reaches_the_reservation` | — | 有直接例，**未运行** ✓ |

**用例名保留**：原 76 条 L1 与 28 条 B2 用例名**一条未删** ✓（AST 比对：本轮 76 → **88**、28 → **43** ✓，
新增 12 + 15 条均为**新增** ✓，旧名全部保留 ✓）。

### 27.8 静态自审与最终摘要

- ast 解析（五文件 ✓）；symtable 全局引用扫描（**零未定义全局引用** ✓）；AST 实参形状 ✓；
  `self.<method>` 解析 ✓；跨文件符号/方法交叉核查 ✓；runner 禁用 API 扫描 ✓；
  **局部名遮蔽模块 helper 的全量扫描（五文件零命中）** ✓。
- 相对 `e85b6a8`（017 冻结的字节）：656 recorded_source 中**只有本轮改动的文件**变化 ✓，
  其余 **逐件一致** ✓；**8 项 protected_inputs 零差异** ✓；**012 至 017 的捕获与旧票未改** ✓。
- **实际未运行**：本轮**没有跑过任何测试、没有跑过受审 CLI、没有跑过 checker 自检、没有跑过真实 helper、
  没有验证文件系统能力、没有跑过产品**；因此**只能证明"实现与断言按合同逐条对齐且静态自洽"**，
  **不能**证明行为正确，**不自签任何阶段结论** ✓。
- **进程与命令状态**：本轮**没有启动任何被审进程**（无测试、无 CLI、无 helper、无产品 ✓），
  没有后台或脱离管理的子进程 ✓；**没有 Git 动作** ✓。

## 28. 018 B1 三项失败的精确返修（WRITE_ONLY，仅 admission 测试与两份 OWN 报告）

票：Task `task_757f4abaee41` / Dispatch `ctx_2ed014316e58`，**WRITE_ONLY**。
执行基线：`l2-review-post017/MAIN_REPAIR_RELEASE.md` 延续的 **018 B1 三项失败**的返修票 ✓
（本票是原 P017 验收义务的修正，**不新增规格** ✓）。
开工 HEAD **`e85b6a884222850eeb0768a485c158348acddeb1`** ✓，分支 `agent-driven/main-a-integration` ✓，
工作区仍是那 **7 条 dirty 路径** ✓（另有 018 运行产生的六件 capture 为未跟踪产物 ✓）。
**只改了 `tests/process/test_delivery_admission.py` 与两份 OWN 报告** ✓；
**另外四源完全未动** ✓（与 018 字节完全一致 ✓）；**未做 Git** ✓；**未运行任何测试 / CLI / 自检 /
helper / FS 能力 / R6** ✓；**012 至 018 的捕获、票与原 recorder/observer/合同/pins 未改** ✓。

### 28.1 三项根因与最小 diff

| 编号 | 根因 | 最小改动 |
|---|---|---|
| ① | `directory_handle_fault` **按 fd 号登记**注入：已关闭的目录 fd 号会被 state 临时文件复用 ⇒ 故障落在**临时文件自己的 fsync** 上 ⇒ 实际报 `STATE_REPLACE_FAILED_OLD_STATE_PRESERVED` | 探针改为**按当前真实身份**判定：`os.fstat(fd)` 的 **`S_ISDIR`** ✓ 且 **dev/ino 与 authority 目录一致** ✓ 才算命中；命中判定发生在**调用当时**（close 后登记自然失效 ✓），**不再登记 fd 号** ✓，因此**不会触及任何其它文件 fd** ✓；仍由**生产 `commit_event`** 真实触达 ✓，`sync` 模式命中的仍是**第二次目录 fsync**（staged sync ✓） |
| ② | `test_an_ordinary_error_after_the_child_is_a_structured_refusal` 把 **epoch 读取失败后的资源**称为已结算 | 期望改为**准确的 UNKNOWN** ✓（身份无法证明 ⇒ 资源不可称 CLEAN ✓），并补齐区分断言：结构化身份错误的 **type** ✓、**effective admission = BLOCKED** ✓、**blocked_reason = UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY** ✓、**真实外码** `recorder_wait_returncode` ✓、slot **phase = UNKNOWN** ✓、**resource_status = UNKNOWN** ✓、**无 receipt** ✓、**无 admitted 发布** ✓ —— **没有只删状态断言** ✓ |
| ③ | `test_an_ordinary_error_after_the_child_never_skips_the_owner_wait` 仍 `assertRaises(RuntimeError)`，与 P017-07「普通异常结构化拒绝」冲突 | **保留测试名与独立触达** ✓（仍在 epoch 读取处注入 ✓），断言改为**真实返回的非准入结果**（exit 2 ✓、`admitted` 为假 ✓）、**原异常 type 与原文** ✓（`RuntimeError` / "epoch exploded" ✓）、**原 phase** ✓（UNKNOWN ✓）与**原 child 精确 wait == 1** ✓（用**计数 fixture** ✓，不用 `wait_called` 布尔 ✓）；**没有把 assertRaises 直接删掉** ✓ |

**共用 fixture**：新增 `counting_popen()` —— 计数式 mock recorder ✓（MAIN 允许共用的明确计数 fixture ✓），
两个用例各自独立触达 ✓，**新用例不作为删除旧用例的理由** ✓。

### 28.2 紧邻用例的静态对照与**尚未修的生产缺口**（只报告，本窄票不改生产）

`test_a_failing_observation_never_skips_the_owner_wait` 在 `commit_observation` 的**第二处**注入
`RuntimeError` 并 `assertRaises(RuntimeError)` ✓。静态对照结论：

- 该注入点位于**返回 child 之后的 `finally`** 内（`run-delivery.py:2895` 的 `outer = owned.wait()`
  之后，`2898` 的 `record_commit(observation, running_lock)` ✓），**不在**任何广义 `except Exception` 之内 ✓；
  CLI 顶层只捕获 `(OSError, ValueError, KeyError, TypeError)`（`run-delivery.py:3384` ✓）⇒ **RuntimeError 会以
  traceback 逃逸** ✓ ⇒ 该用例的 `assertRaises` **对这条分支目前是准确的** ✓，**本票不动它** ✓。
- 但按 P017-07「returned child 之后的**全部**普通异常有单一处理」，这条分支**尚未满足** ✓。
  静态枚举当前覆盖情况：**epoch 读取**（`2778` ✓）与 **RUNNING 提交**（`2839` ✓）已有广义处理 ✓；
  而 **观察记录**（`2898` / `3141` / `3235` ✓）、**终局提交**（`3162` ✓）、**发布事务**（`3236` ✓）、
  **sidecar/credential 写**（`3024` / `3038` ✓）、**原件评估**（`2915` ✓）仍只捕获
  `AdmissionError/OSError/ValueError` ⇒ 其它普通异常会逃逸 ✓。
  **这是尚未修的生产缺口** ✓：本窄票只允许改测试与报告，**未越权改生产、也未静默删掉任何断言** ✓，
  据实上报，由 MAIN 按实际需要处理 ✓。**不能因为该旧测试是绿的，就称已支持结构化拒绝** ✓。

### 28.3 计数勘误（按 MAIN 要求如实记录）

| 轮次 | 实际结果 |
|---|---|
| **015 B2** | **22 errors + 1 failure**（27 例 ✓） |
| **016 B2** | **2 failures、0 errors**（28 例 ✓） |
| **018 B1** | **3 failures、0 errors**（88 例 ✓）—— 本票修的就是这三条 ✓ |

018 的原件（六件 + 旁证 + owner-claim）与失败结论**全部保留未覆盖、未重跑 018** ✓；
**尚未运行的 B2/B3 一律不称通过** ✓（018 的 checker 侧工作仍未实测 ✓）。

### 28.4 静态自审

- ast 解析（五个文件 ✓）；symtable 全局引用扫描（**零未定义全局引用** ✓）；AST 实参形状 ✓；
  `self.<method>` 解析 ✓；跨文件符号/方法交叉核查 ✓；runner 禁用 API 扫描 ✓；
  **局部名遮蔽模块 helper 的全量扫描（五文件零命中）** ✓。
- **探针清理**：本票的探针只读 `os.fstat` / `os.fsync` / `os.close` ✓，不吞异常、不改返回值 ✓，
  只在命中 authority 目录的**当前**描述符时抛错 ✓，退出时由 `mock.patch` 自动还原 ✓；
  未新增任何后台线程、未新增未关闭的句柄 ✓。
- **测试计数**：admission **88** 例（与 018 相同 ✓ —— 本票只改既有断言并新增一个**非测试** helper ✓）；
  handoff **43** 例（本票未动 ✓）。

### 28.5 当前 source5（本次返修后，实算；基线 `e85b6a8`）

| 路径 | SHA-256 | 行数 | 本轮 |
|---|---|---:|---|
| `tools/run-delivery.py` | `1ec9518b1214baf6e9a0f0f8b1e6786f966ca28c23bcb675c14da7771f00a378` | `3404` | **未改** ✓（与 018 完全一致 ✓） |
| `tools/check-delivery-spec.py` | `1e72be4a49ce3afe0c45f5dd6a4571bbd5d3161fbd0d27036208cb58dd0cfd82` | `2214` | **未改** ✓（与 018 完全一致 ✓） |
| `tests/process/test_delivery_admission.py` | `0f1e2efd6a8a56535476940cde9194508b7b1a1d418947a6430881862e48fc25` | `2541` | 改（根因①②③） |
| `tests/process/test_delivery_handoff.py` | `9abb4078242862d8fbed871240fa6cb39a059edcd7b46ab923f2a8107b124cbc` | `1527` | **未改** ✓（与 018 完全一致 ✓） |
| `tests/process/fixtures/admission_helper.py` | `845ec89bfad8d41246847b39ccaa724bfe51a312a28856efdb2e6c5d2c747182` | `260` | **未改** ✓（与 018 完全一致 ✓） |

### 28.6 dirty 列表与保护项

- 相对 018 冻结：656 recorded_source 中**只有 `tests/process/test_delivery_admission.py` 变化** ✓，
  其余 **655 项逐件一致** ✓；**8 项 protected_inputs 零差异** ✓。
- 工作区：仍是那 **7 条允许 dirty 路径** ✓（两份 OWN 报告 + 四个测试/源码 ✓）+ 018 运行的六件未跟踪 capture ✓。

## 29. P017-07：returned child 之后普通异常的剩余生产闭环（2026-11-28）

票：Task `task_e8fff4ec2a13` / Dispatch `ctx_cac4e65d1267`，**WRITE_ONLY**。
开工 HEAD **`e85b6a884222850eeb0768a485c158348acddeb1`** ✓，分支 `agent-driven/main-a-integration` ✓；
工作区 = **7 条 dirty 路径** ✓ + **018 的六件 capture（未跟踪）** ✓（两类分开列 ✓）。
允许改动：`tools/run-delivery.py` ✓、`tests/process/test_delivery_admission.py` ✓、
两份 OWN 报告 ✓；**checker、helper、handoff 测试与其余保护源码、合同、8 pins、原 recorder、固定 observer、
旧票与捕获全部只读** ✓。**未做 Git** ✓；**未运行测试 / CLI / 自检 / helper / FS 能力 / 产品 / R6** ✓。
**018 的原件与失败结论未覆盖、未重跑** ✓；**上一轮的三条测试修正保留、不倒退** ✓。

### 29.1 生产闭环：一个规范化 helper + 少量阶段边界

新增**唯一**规范化错误 helper `ordinary_failure(phase, error, reason=None)`
（`tools/run-delivery.py`）：统一给出 **phase / type / reason / message** ✓；
`BaseException`（`KeyboardInterrupt`/`SystemExit`）**不被它吞掉** ✓（只捕 `Exception` ✓）。
既有结果字段优先：**persist_error / metadata_problems / sidecar_error / credential_error /
terminal_error / receipt_error / publish_error / observation_error** 承载失败 ✓，**没有新增第二套权威** ✓，
**不同阶段的原因保持不同** ✓（不是抹成同一原因 ✓）。

| 义务 | 落点 |
|---|---|
| ① 所有普通 Exception 都有结构化非准入结果 | 阶段边界：**epoch 读取** ✓、**RUNNING 提交** ✓、**观察记录**（RUNNING 与 no-child 两处 finally）✓、**原件评价** ✓、**sidecar 写** ✓、**credential 写** ✓、**terminal 事务** ✓、**receipt 写** ✓、**publish 事务** ✓，外加 CLI 兜底（`except Exception` ⇒ 结构化 REJECTED，**不是只兜一个字符串** ✓） |
| ② 原 child 真实 wait 恰一次 | wait 仍在**所有失败缝之前**的 `finally` 里 ✓；任何后续失败**不再等、不重启、不借第三方 wait、不发 signal** ✓ |
| ③ finally 内观察失败不覆盖 outer、不漏出未结构化异常 | 观察失败被捕获 ✓：`outer` **不被改写** ✓；`observation_error` 被保留 ✓；clearance 仍按锁的真实状态报告 ✓；**观察失败 ⇒ 不再发布** ✓（`admitted` 增 `observation_error is None` 条件 ✓） |
| ④ 失败不得假定资格成立；事务现场如实保留 | 评价/观察/证据写失败 ⇒ `metadata_ok=False` / 证据缺失 ⇒ **资格不再被假定** ✓；terminal 与 publish 的普通失败用 **`*_OUTCOME_UNKNOWN`** 原因，**不谎称"未提交"** ✓（真正提交过的事实在权威里保留 ✓，payload 另行披露 ✓）；**写出的 receipt 不等于已发布 admission** ✓；payload 的**有效准入反映故障** ✓（`state_admission` 与 `admission` 分开 ✓） |
| ⑤ 少量边界收敛、不留未初始化变量 | 每一处失败都写全既有字段 ✓（`running_observation`/`observation_error`/`metadata_*`/`sidecar_path`/`credential_path`/`terminal_error`/`receipt_path`/`publish_error` 均有确定值 ✓）；**不吞异常** ✓；**失败记录本身失败也不破坏 wait 责任** ✓（wait 在最前 ✓） |

### 29.2 直接测试矩阵（同一正常 mock producer 正控，逐路径注入普通 RuntimeError）

新增 **6** 条（admission **94** 例）＋ 重新定基线 **1** 条（相邻 observation 例）＋ 保留 epoch 例 ✓：

| 注入的窄边界 | 真实测试名 | 关键断言 |
|---|---|---|
| 运行期观察记录 | `test_a_failing_observation_never_skips_the_owner_wait`（**保留名字与独立触达** ✓，过时的 `assertRaises` 改为本票规定的结构化拒绝 ✓） | 观察失败真的命中第 2 处观察 ✓；`wait == 1` **精确计数** ✓（不用 `wait_called` 布尔 ✓）；结构化 phase/type/reason ✓；outer 真实保留 ✓；非准入 ✓ |
| 原件评价 | `test_an_ordinary_failure_of_the_evaluation_is_a_structured_refusal` | phase `capture-evaluation` ✓；`metadata_ok` 为假 ✓；无 receipt ✓ |
| sidecar 写 | `test_an_ordinary_failure_of_the_sidecar_is_a_structured_refusal` | phase `sidecar-write` ✓；`sidecar_path` 为空 ✓；无 receipt ✓ |
| credential 写 | `test_an_ordinary_failure_of_the_credential_is_a_structured_refusal` | phase `credential-write` ✓；`credential_path` 为空 ✓；无 receipt ✓ |
| terminal 提交 | `test_an_ordinary_failure_of_the_terminal_commit_is_a_structured_refusal` | **真实提交后**才失败 ⇒ 权威真的持有 terminal 且 `publication == PENDING` ✓、`admission == BLOCKED` ✓；**无 receipt** ✓ |
| receipt 写 | `test_an_ordinary_failure_of_the_receipt_is_a_structured_refusal` | phase `receipt-write` ✓；`receipt_path` 为空 ✓；无 admission ✓ |
| publish 提交 | `test_an_ordinary_failure_of_the_publication_is_a_structured_refusal` | **真实发布后**才失败 ⇒ 权威真的持有 `publication == COMMITTED` / `admission == READY` ✓（**已发生的真实提交事实独立披露** ✓）；payload 仍**非准入** ✓；已写出的 receipt 被如实披露 ✓ |

每行都断言：**故障真的命中该阶段** ✓（phase 精确匹配 ✓）、**结构化 phase/type/reason** ✓、
**原 child 精确 wait == 1** ✓、**outer 真实保留** ✓、**非准入** ✓、**原捕获不丢** ✓（六件仍在 ✓）、
**后续危险副作用不发生** ✓（无 admission / 无 receipt，按行而定 ✓）。
**每轮独立 fixture** ✓（各自一个测试方法 ⇒ 各自 setUp ✓，无跨行污染 ✓）；
**注入的是实际窄边界**（`evaluate_capture` / `_write_sidecar` / `_write_credential` / `_write_receipt` /
`commit_observation` / `commit_event` 的特定 action ✓），**没有 mock 整个 `command_run` 或 `main`** ✓；
terminal 与 publish 两行**先做真实提交再失败** ⇒ **不是"完全不做任何写入的桩"** ✓，
而是核**真实状态 / pending / 锁** ✓。

### 29.3 既有期望变化的合同依据

- `test_a_failing_observation_never_skips_the_owner_wait`：P017-07 要求"returned child 之后的**全部**普通异常
  都有单一处理" ✓，故旧的 `assertRaises(RuntimeError)` 与该义务冲突 ✓ → 改为结构化拒绝断言 ✓，
  **测试名、独立触达与 wait 精确计数全部保留** ✓，**没有删测试、没有只断言 code != 0** ✓。
- 与 epoch 例的区别：epoch 例证**身份不可证明 ⇒ slot UNKNOWN、资源不可称 CLEAN** ✓；
  observation 例证**观察失败 ⇒ clearance 不可观察 ⇒ 不得发布** ✓ —— 两条边界不同 ✓。
- `test_an_ordinary_error_after_the_child_is_a_structured_refusal`（上一轮）：epoch 边界 ✓，
  断言 slot `UNKNOWN` / `resource_status UNKNOWN` / 无 receipt / 无 admission ✓ ✓。

### 29.4 handoff 生产链回归

本轮**未改** `tests/process/test_delivery_handoff.py` ✓：新增的只是**兜底处理**，
正常链的每一次提交、资格与发布路径**逐字未变** ✓（成功链与既有 43 例的断言全部不受影响 ✓），
故**不需要新的链回归用例** ✓（若 MAIN 认为需要，可另票 ✓）。

### 29.5 静态自审与未执行清单

- ast 解析（五文件 ✓）；symtable 全局引用（**零未定义全局引用** ✓）；AST 实参形状 ✓；
  `self.<method>` 解析 ✓；跨文件符号/方法交叉核查 ✓；runner 禁用 API 扫描 ✓；
  **局部名遮蔽模块 helper 的全量扫描（五文件零命中）** ✓。
- **未执行清单**：**没有跑过任何测试、CLI、checker 自检、真实 helper、FS 能力、产品或 R6** ✓；
  **没有 Git 动作** ✓；**没有改 checker / helper / handoff 测试 / 合同 / pins / recorder / observer / 旧票 / 捕获** ✓。
- **计数**：admission **94** 例（88 → 94 ✓，新增 6 条 + 重新定基线 1 条 ✓）；handoff **43** 例（未动 ✓）；
  **原 76 条 L1 与 28 条 B2 用例名一条未删** ✓。
- **不签任何 PASS** ✓ —— 三门未跑，L1/L2/R6 均未进入 ✓。

### 29.6 当前 source5 与 dirty 列表

| 路径 | SHA-256 | 行数 | 本轮 |
|---|---|---:|---|
| `tools/run-delivery.py` | `804e0a194e389c580422a3c34f925dcdfb510c92ed501f7c35a917ddfdee3531` | `3505` | 改（普通异常闭环 ✓） |
| `tools/check-delivery-spec.py` | `1e72be4a49ce3afe0c45f5dd6a4571bbd5d3161fbd0d27036208cb58dd0cfd82` | `2214` | **未改** ✓ |
| `tests/process/test_delivery_admission.py` | `1eac7f079361140ddb17fc4466b6a6aaff01452c0321353ef05ab86e6f3bd5d5` | `2717` | 改（矩阵 6 + 重新定基线 1 ✓） |
| `tests/process/test_delivery_handoff.py` | `9abb4078242862d8fbed871240fa6cb39a059edcd7b46ab923f2a8107b124cbc` | `1527` | **未改** ✓ |
| `tests/process/fixtures/admission_helper.py` | `845ec89bfad8d41246847b39ccaa724bfe51a312a28856efdb2e6c5d2c747182` | `260` | **未改** ✓ |

**dirty（7 条 modified）**：`tools/run-delivery.py`、`tools/check-delivery-spec.py`、
`tests/process/test_delivery_admission.py`、`tests/process/test_delivery_handoff.py`、
`tests/process/fixtures/admission_helper.py`、两份 OWN 报告 ✓
（其中本轮实际改动的是 `tools/run-delivery.py`、`tests/process/test_delivery_admission.py` 与两份 OWN 报告 ✓）；
**另 6 个未跟踪文件** = 018 的六件 capture ✓（`proc0-l1-admission-018.*` ✓，与上面的 dirty 分开列 ✓）。
相对 018 冻结：656 recorded_source 中**只有 runner 与 admission 测试两个文件**变化 ✓，
其余 **654 项逐件一致** ✓；**8 项 protected_inputs 零漂移** ✓。

## 30. 019 四项失败的测试夹具与同步修正（2026-11-28）

票：Task `task_2a0fe91a10b8` / Dispatch `ctx_ddc7e0a6f988`，**WRITE_ONLY**。
开工 HEAD **`e85b6a884222850eeb0768a485c158348acddeb1`** ✓，分支 `agent-driven/main-a-integration` ✓。
只改 `tests/process/test_delivery_admission.py` ✓ 与两份 OWN 报告 ✓；
**生产四源与 019 摘要逐字一致** ✓（`tools/run-delivery.py` `804e0a19…`、`tools/check-delivery-spec.py`
`1e72be4a…`、`tests/process/test_delivery_handoff.py` `9abb4078…`、`tests/process/fixtures/admission_helper.py`
`845ec89b…` ✓）；**未做 Git / 清理 / 重置** ✓；**未运行测试 / CLI / helper / R6** ✓；
**019 原票与全部旧捕获保留、本票不重跑 019** ✓。

### 30.1 fd 身份：路径 stat 与 fd fstat 在**每次调用时**核对

- **原缺陷**：`directory_handle_fault` 在**构造时** `os.stat(self.authority)`；首次运行该目录尚不存在 ⇒
  `authority_stat = None` 被闭包永久保留 ⇒ `is_the_authority_directory` 恒为假 ⇒ **两条故障从未命中** ✓
  （019 的实际结果正是 `0 != 2`：run 成功 ✓）。
- **现做法**：路径 stat 与 fd fstat **在每个调用时**取 ✓（`real_stat` / `real_fstat` 是未被 patch 的原始元数据方法 ✓，
  无递归 ✓）：
  - 目录尚不存在（stat 失败）⇒ **不命中** ✓；
  - fd 已关闭（fstat 失败）⇒ **不命中** ✓；
  - fd 号被别的文件复用（kind 不是目录 或 dev/ino 不同）⇒ **不命中** ✓
  —— **unknown 从不被当成命中** ✓。
- **次数与用途**：保留次数，但**静态证明**了生产调用顺序并在代码里写明 ✓：
  一次提交的目录 fsync 顺序是 **锁获取 1 次 → staged 2 次 → final 3 次** ✓；
  `"sync"` 模式让 **第 2 次（staged-dir-sync）** 失败 ✓，
  `"close"` 模式让 **第 3 次之后的 close（final-dir-close）** 失败 ✓ —— 身份与次数**同时**核 ✓。
- **两条用例都显式断言故障命中恰一次** ✓（`hits["n"] == 1` ✓）与**正确阶段** ✓；
  原目录语义保留 ✓：close 失败仍是 **commit PROVEN / cleanup BLOCKED / barrier 保留 / 零 spawn** ✓，
  sync 失败仍是 **durability UNKNOWN** ✓；**没有预建权威** ✓、**没有把预期改成 exit 0** ✓。

### 30.2 `assert_ordinary_refusal` 按 phase 读取既有 `metadata_problems`

- 019 的原始载荷**已经**带着结构化失败（`metadata_problems: [{'problem': 'capture_not_evaluable',
  'phase': 'capture-evaluation', 'reason': 'ORDINARY_CAPTURE_EVALUATION_FAILED', 'type': 'RuntimeError',
  'message': 'boom'}]` ✓），只是共享 helper 只查了顶层几种 error 字段 ✗ ⇒ 漏检 ✓。
- 现 helper 把 `metadata_problems` 的**对象列表**纳入候选 ✓，**按 phase 精确匹配** ✓ ——
  **不是在整个 payload 字符串里搜 "boom" 或把任意错误当作命中** ✓ ✓；
  其余断言保留 ✓（`wait == 1` ✓、outer ✓、BLOCKED ✓、无 admitted ✓、原捕获保留 ✓），
  evaluation 例仍断言 `metadata_ok` 为假 ✓ 与**无 receipt** ✓；**未为迎合 helper 改生产错误结构** ✓。

### 30.3 cancel 用例的同步窗口（静态发现；**真实原因仍未回溯证明**）

- **MAIN 的静态发现成立 ✓**：原用例在包装 `real_commit(run-running)` 返回后立即 `set()`，
  而该回调**仍在 `command_run` 的 `with AuthorityLock` 内** ✓ ⇒ **主测试被唤醒不等于 runner 已退出锁** ✓
  ⇒ 我上一轮"wait_gate 存在故无竞争"的交还推断**不成立** ✓，在此更正 ✓。
- **019 没有输出拒绝载荷** ⇒ **不能证明**当时的 exit 2 就是 LOCK_BUSY ✓；
  **本报告把真实原因保持为 UNCONFIRMED** ✓，直到新捕获确认 ✓。
- **修法（确定性，非赌博）**：`FakeRecorder` 增加 `wait_entered` 事件与 `waits` 计数 ✓ ——
  事件在**原 child 的 wait 入口**置位 ✓（该入口在生产 RUNNING 锁退出之后 ✓，
  而 `wait_gate` 继续阻塞原 child 返回 ✓）⇒ 取消时**明确处于无写锁的进行中 run** ✓。
- **用例的断言**：
  - 保留原"RUNNING 已落盘"检查 ✓；
  - 新增：**等到 child 的 wait 入口** ✓（事件 ✓，无 sleep ✓、不放宽超时 ✓、不重试 cancel ✓）；
  - 新增：**活动锁已释放** ✓（权威目录里没有 lock ✓）与 **thread 未完成** ✓；
  - `assertEqual(code, 0, payload)` 与其余关键断言**附 payload 作为失败消息** ✓；
  - **后台 worker 的普通异常写入 `holder["error"]`** ✓ 并在主测试**显式断言为空** ✓；
  - **finally 一定 `gate.set()` 并 `join`** ✓ ⇒ 失败也不泄线程 ✓；
  - 取消仍必须 **exit 0 / CANCEL_REQUESTED / sticky 记录 / slot 不释放 / 其他 run 拒绝** ✓；
  - 释放 gate 后**原任务真实等一次** ✓（`waits == 1` ✓）；
  - **晚取消保持 ALREADY_TERMINAL** ✓；
  - **保留原名** ✓、**不接受把预期改为允许 exit 2** ✓；
  - **合法并发短锁重叠的 LOCK_BUSY 属独立语义** ✓，不用这条正常取消例代证 ✓。

### 30.4 静态自审

- **fd 调用生命周期** ✓：路径 stat 与 fd fstat 均在调用时取 ✓；目录缺失、fd 关闭、fd 号复用三种情况**都不命中** ✓；
  被 patch 的只有 `os.fsync` 与 `os.close` ✓，元数据方法用未 patch 的原始函数 ✓ ✓。
- **各 fault 的真实命中断言** ✓：`hits["n"] == 1` ✓ + 阶段正确 ✓。
- **同步先后** ✓：RUNNING 已落盘 → 权威锁已释放 → child 的 wait 入口 → 取消 ✓（事件驱动 ✓）。
- **thread 异常回传** ✓：`holder["error"]` ✓ + 主测试显式断言 ✓ + finally 释放并 join ✓。
- ast 解析（五文件 ✓）；symtable 全局引用（**零未定义全局引用** ✓）；AST 实参形状 ✓；
  `self.<method>` 解析 ✓；跨文件符号/方法交叉核查 ✓；runner 禁用 API 扫描 ✓；
  **局部名遮蔽模块 helper 的全量扫描（五文件零命中）** ✓。
- **计数**：admission **94** 例（本轮**未增未删** ✓）；handoff **43** 例（未动 ✓）；
  **原 76 与 28 个用例名一条未删** ✓。

### 30.5 未运行清单与漂移

- **未执行**：**没有跑过任何测试、CLI、checker 自检、真实 helper、FS 能力、产品或 R6** ✓；
  **未重跑 019** ✓；**019 与 018 的原件与失败结论全部保留** ✓。
- **漂移**：相对 019 冻结，656 recorded_source 中**只有
  `tests/process/test_delivery_admission.py` 变化** ✓，其余 **655 项逐件一致** ✓；
  **8 项 protected_inputs 零漂移** ✓；**生产四源逐字未动** ✓。
- **dirty**：7 条 modified ✓（本轮实际只动 admission 测试与两份 OWN 报告 ✓）；
  另有 **12 个未跟踪文件** = 018 的六件 + 019 的六件 capture ✓（分开列 ✓，原样保留 ✓）。

| 路径 | SHA-256 | 行数 |
|---|---|---:|
| `tools/run-delivery.py` | `804e0a194e389c580422a3c34f925dcdfb510c92ed501f7c35a917ddfdee3531` | `3505`（**未改** ✓） |
| `tools/check-delivery-spec.py` | `1e72be4a49ce3afe0c45f5dd6a4571bbd5d3161fbd0d27036208cb58dd0cfd82` | `2214`（**未改** ✓） |
| `tests/process/test_delivery_admission.py` | `4ee4f93a6972f24fe6de69fd0d08cf7e54c662d4deb1add37fd6cf31c7f4f1b0` | `2760`（改 ✓） |
| `tests/process/test_delivery_handoff.py` | `9abb4078242862d8fbed871240fa6cb39a059edcd7b46ab923f2a8107b124cbc` | `1527`（**未改** ✓） |
| `tests/process/fixtures/admission_helper.py` | `845ec89bfad8d41246847b39ccaa724bfe51a312a28856efdb2e6c5d2c747182` | `260`（**未改** ✓） |

## 31. 020 交还测试的读取探针粒度修正（2026-11-28）

票：Task `task_b2a6caa46227` / Dispatch `ctx_22189498f6a1`，**WRITE_ONLY**。
开工 HEAD **`e85b6a884222850eeb0768a485c158348acddeb1`** ✓；工作区 = 7 条 dirty ✓ + 018/019/020 的原件 ✓。
只改 `tests/process/test_delivery_handoff.py` ✓ 与两份 OWN 报告 ✓；
**其余四源与 020 摘要逐字一致** ✓（`tools/run-delivery.py` `804e0a19…`、`tools/check-delivery-spec.py`
`1e72be4a…`、`tests/process/test_delivery_admission.py` `4ee4f93a…`、
`tests/process/fixtures/admission_helper.py` `845ec89b…` ✓）；
**未运行任何测试 / CLI / 自检 / helper / 产品 / R6** ✓；**未做 Git / 清理 / 重置** ✓；
**未改保护输入、原 recorder/observer、合同、旧票与捕获** ✓；**未重跑 020** ✓。

### 31.1 020 的实测（原件保留，作为本票的事实基础）

- **B1 绿**：observer/inner/recorder 全 0 ✓、CLEAN ✓、metadata_ok **true** ✓、`Ran 94 tests` → **OK** ✓。
- **B2 红**：observer 2 / inner 1 / wait 1 ✓、CLEAN ✓、metadata_ok false ✓、
  `Ran 43 tests` → **FAILED (failures=4, errors=0)** ✓。
- **B3 未执行** ✓（无 checkself-020 capture、无 JSON ⇒ 正控/拒绝拆分**不使用预估数** ✓）。
- 四条失败栈里 `read_artefacts` **只含 `run-recorded.py`** ✓ —— 那是 release 自己的 recorder 源码 pin ✓，
  checker **本来就要读它**核 pin ✓；**拒绝本身已触发** ✓，错的只是读取断言的范围 ✓。

### 31.2 被监测集合：只把**运行证据分量**算作禁读

- **精确路径集**（构造时生成 ✓）：本链**每个 capture basename 的六个精确后缀原件** ✓
  （`.inputs.json` / `.cmd.json` / `.txt` / `.exit` / `.result.json` / `.claim.json` ✓），
  以及**每个 run 的实际 sidecar、credential、receipt 路径** ✓ —— 由 stage 的
  `capture_allocations`（basename + run_id ✓）与合同派生的 `sidecars/`、`credentials/`、`receipts/`
  位置生成 ✓，**覆盖两个 run 与全部相关 slot** ✓ ✓。
- **身份分类**（精确路径 / 既定证据后缀 / 派生子目录身份 ✓）：
  一条路径属于证据，当且仅当它是上述精确路径之一 ✓，**或者**它在派生子目录里并带既定证据后缀 ✓
  （recorder 目录里的六件后缀 ✓、三个产物目录里的 `.json` ✓）⇒ **换了文件名的真实证据仍被跟踪** ✓ ✓。
  **没有**用 `.py` 或 `run-recorded.py` 之类的字符串盲筛 ✓ ✓。
- **合法读取保持合法** ✓：release、contract、**recorder 源码 pin** ✓、权威 state 与 journal ✓
  都在证据集之外 ✓ ⇒ **原信任根校验未被削弱** ✓，也**没有靠改生产顺序去迁就错误的 spy** ✓。
- **分类时机** ✓：布局与分类都在 fixture 构造阶段 / 检查**之后**完成 ✓ ⇒
  spy 期间**不为解析 fixture 额外读取受限证据** ✓ ⇒ **没有自污染** ✓。

### 31.3 四个真实入口统一使用同一个探针

| 入口 | 用例 | 保留的断言 |
|---|---|---|
| pending 审计 | `test_an_unresolved_authority_stops_the_reading_of_the_evidence` | 原拒绝原因 `REJECTED_PENDING_AUDIT` ✓ + **零下游读取** ✓ + 还原后正链重证 ✓ |
| 坏 journal 尾 / 断链 | `test_a_broken_journal_stops_the_reading_of_the_evidence`（两个 subTest ✓） | 原拒绝原因 `REJECTED_JOURNAL_BROKEN` ✓ + **零下游读取** ✓ + 每个变异**独立还原** ✓ + 还原后正链重证 ✓ |
| 矛盾 slot | `test_a_contradictory_authority_slot_stops_the_reading_of_the_evidence` | 原拒绝原因 `the slot contradicts the authority phase` ✓ + **零下游读取** ✓ + 还原后正链重证 ✓ |

**四个变异互不污染** ✓（各自 finally 还原 ✓）✓；**旧拒绝原因与零下游读取断言全部保留** ✓ ✓；
**没有放宽成任意拒绝** ✓；**已通过的 B1 与其余 B2 用例未重写** ✓ ✓。

### 31.4 探针正控（新增一条）

`test_the_read_probe_sees_the_evidence_of_a_normal_chain` ✓：
**同一个 spy** 跑**正常 two-run 链** ✓ ⇒ checker **正常通过** ✓；
探针**确实观察到**六件原件 ✓、sidecar ✓、credential ✓、receipt ✓ 四类**实际内容读取** ✓，
并对每一类断言**非空** ✓ ⇒ 证明 spy **可感知**（不是空集合或失配路径制造的假绿 ✓ ✓）；
**合法的 recorder 源码 pin 另列为允许读取并被实际观察** ✓（并断言它**不是**运行证据 ✓）✓。

### 31.5 计数与静态自审

- **用例名**：handoff **43 → 44** ✓（新增 1 条探针正控 ✓；**原 43 个用例名一条未删** ✓）；
  admission **94** ✓（本轮未动 ✓）；**原 76 与 28 个用例名一条未删** ✓ ✓。
- **静态自审** ✓：被监测路径**有界** ✓（精确路径集 + 派生目录 + 既定后缀 ✓）；
  只 patch `Path.read_bytes` / `Path.read_text` ✓；回调签名 `(*args, **kwargs)` 与原方法一致 ✓、
  **不递归**（内部调用保存的原方法 ✓）；**集合非空**由正控逐类断言 ✓；
  ast 解析 ✓、symtable 全局引用（**零未定义全局引用** ✓）、AST 实参形状 ✓、
  `self.<method>` 解析 ✓、跨文件符号/方法交叉核查 ✓、runner 禁用 API 扫描 ✓、
  **局部名遮蔽模块 helper 的全量扫描（五文件零命中）** ✓。

### 31.6 最终摘要与漂移

| 路径 | SHA-256 | 行数 | 本轮 |
|---|---|---:|---|
| `tools/run-delivery.py` | `804e0a194e389c580422a3c34f925dcdfb510c92ed501f7c35a917ddfdee3531` | `3505` | **未改** ✓ |
| `tools/check-delivery-spec.py` | `1e72be4a49ce3afe0c45f5dd6a4571bbd5d3161fbd0d27036208cb58dd0cfd82` | `2214` | **未改** ✓ |
| `tests/process/test_delivery_admission.py` | `4ee4f93a6972f24fe6de69fd0d08cf7e54c662d4deb1add37fd6cf31c7f4f1b0` | `2760` | **未改** ✓ |
| `tests/process/test_delivery_handoff.py` | `efb83acd1bb0fd71e6a8a4c10075d9a218bc70f04c61eace747a5ca69a062c44` | `1609` | 改（探针粒度 ✓） |
| `tests/process/fixtures/admission_helper.py` | `845ec89bfad8d41246847b39ccaa724bfe51a312a28856efdb2e6c5d2c747182` | `260` | **未改** ✓ |

- **漂移**：相对 020 冻结，656 recorded_source 中**只有 `tests/process/test_delivery_handoff.py` 变化** ✓，
  其余 **655 项逐件一致** ✓；**8 项 protected_inputs 零差异** ✓。
- **dirty**：7 条 modified ✓（本轮实际只动 handoff 测试与两份 OWN 报告 ✓）；
  另有 **24 个未跟踪文件** = 018 / 019 / 020 各六件 capture ✓（分开列 ✓，原样保留 ✓）。
- **未执行清单**：**没有跑过任何测试、CLI、checker 自检、真实 helper、FS 能力、产品或 R6** ✓；
  **没有原地重跑 020** ✓；**没有跳过 B1** ✓。
- **当前静态交还不等于行为通过** ✓ —— 本票只改夹具粒度，**不宣称未执行的 B3 通过** ✓ ✓。

## 32. post021 同根因整批返修：五个闭环的设计先行（2026-11-28）

本节是本票要求的**设计先行**：先写清五个闭环各自的具体函数、输入事实、消费者、
副作用门与单点反例，再动生产代码。11 个 finding 按 MAIN 的分组落在 A–E 五个闭环里，
一个闭环对应一组同根因的缺口，**不新引入第二个权威、不新引入平台、不静默扩改已冻合同**。

**顺序如实说明**：本节写作时，A 组的三个小改（`_fsync_dir` 的 close 错误不再 `pass`、
`atomic_write_bytes` 的目录 sync 传播、terminal 资格链的 `observation_error` 分支）
与 A5 的票前置拒绝已经在同一会话中先行落地；本节是那三个已落地小改的设计文本，
也是其余全部改动的设计文本。**其余实现全部在本节之后进行**。

### 32.1 闭环 A：发布资格与真实事务结果（P021-01 / P021-02 / P021-07 / P021-08 / P021-10）

#### A1 副作用前门：资格不成立就不许进入 PENDING / receipt / run-admitted

| 项 | 内容 |
|---|---|
| **函数** | `tools/run-delivery.py::command_run` 的 terminal 资格链（`target_admission` 的 if/elif 序列，`slot["publication"]` 的赋值，以及其后 `receipt` 与 `run-admitted` 两段事务的入口条件） |
| **输入事实** | `observation_error`（RUNNING 那一次观察的普通异常）、`persist_error.persisted`、`running_observation["clearance"]`、`metadata_ok`、`credential_qualified`、`assertion_missing`、`terminal_lock.barrier_cleanup`、`recorder_epoch["identity_verified"]`、`close_error` |
| **消费者** | `commit_event(authority, state, "run-terminal", …)` 的 detail 与 `state["admission"]/["blocked_reason"]`、`slot["publication"]`、`slot["publication_error"]`；其后 `command_run` 的 receipt 写入段与 publish 段；下一入口的 `status`、checker 的 `committed_history` |
| **副作用门** | `target_admission == "READY"` 是**唯一**进入 `slot["publication"] = "PENDING"` 的门；receipt 只在 `target_admission == "READY"` 且 `terminal_error is None` 时写；`run-admitted` 只在 `receipt_path` 存在、`receipt_error is None`、`publish_error is None` 时提交 |
| **单点反例** | 只让 **RUNNING 那一次** `commit_observation` 抛普通异常（后续观察恢复正常）：真实 `outer` 与**一次** wait 保持、真实解锁保持（clearance=RELEASED）、已证提交保持；但 `slot.publication` 必须是 `NONE`、**不得**新写 receipt、journal 中**不得**出现 `run-admitted`、`state.admission` 必须是 `BLOCKED` 且 `blocked_reason` 必须是资格原因；下一 `status` 与下一 run 与盘面一致 |

关键区分（本票明确要求）：**事实**（已提交 / 已释放 / outer 是什么）与**资格**（这一次能不能发布）
分开表述。RUNNING 观察失败一次而 `clearance=RELEASED` 时，`persist_error.persisted` 仍是
`True`（事实如此），但资格不成立 ⇒ 绝不伪造“未提交”，也绝不把“已释放”写成 `HELD`。

#### A2 提交后抛错：返回值不得继续用旧快照

| 项 | 内容 |
|---|---|
| **函数** | `tools/run-delivery.py::observed_authority`（受约束的稳定只读观察）+ `command_run` 的 `terminal_error` / `publish_error` 分支 + `effective_admission` / `effective_blocked_reason` 的计算 + payload 的 `terminal_event_id` / `terminal_sequence` / `admitted_event_id` / `admitted_sequence` / `observed_authority` |
| **输入事实** | 观察得到的 `committed_head{sequence,event_id}`、`sequence`、`event_id`、`admission`、`blocked_reason`、`slot_publication`、`slot_terminal{event_id,sequence}`、`pending_audit`；`publish_lock.clearance`；原返回的 `event_id`/`sequence`（可能为 None，因为赋值未完成） |
| **消费者** | `payload["admission"]`（有效准入）、`payload["state_admission"]`（持久事实）、`payload["observed_authority"]`、两个锚字段、`payload["admitted"]`；下一入口的 `status` 与 checker |
| **副作用门** | 观察是**只读**的：不得为“让输出看起来 BLOCKED”而追加补偿状态，不得追加补偿事件，不得改写已发生的提交 |
| **单点反例** | ① terminal 的 `commit_event` **真实提交后**抛错：payload 必须披露观察到的 head 与 slot terminal 锚、真实 clearance、`admission`/`state_admission` 与客户端错误分列；盘面是带锚 PENDING ⇒ 有效准入 BLOCKED/RECEIPT_PENDING，与盘面一致。② publish 的 `commit_event` **真实提交后**抛错：盘面 COMMITTED/READY ⇒ 有效准入 READY、`admitted=true`、`admitted_event_id/sequence` 取自观察，**不得**因为客户端异常把持久 READY 写成 BLOCKED；**不得**出现补偿事件 |

#### A3 目录全过程：sync 与 close 各自传播，新建目录按层级确认

| 项 | 内容 |
|---|---|
| **函数** | `_fsync_dir`（close 错误上抛）、`_fsync_dir_strict`（返回 `{"cleanup": "COMPLETE"|"BLOCKED"}`）、`atomic_write_bytes`（`ARTEFACT_DIRECTORY_NOT_DURABLE`）、`AuthorityLock.__enter__`（屏障）、`AuthorityLock._make_authority_chain`（新建链）、`commit_event` 的 staged / journal / final 三段、`_write_sidecar` / `_write_credential` / `_write_receipt` 的目录创建与目录 sync |
| **输入事实** | 目录 `fsync` 的成功/失败、目录句柄 `close` 的成功/失败、每一层新建目录的父项 |
| **消费者** | `commit_observation` 的 `commit.*` 与 `cleanup`、`require_cleared_barrier`、terminal 资格链、产物写入路径、`payload["commit_observation"]` |
| **副作用门** | `cleanup != "COMPLETE"` ⇒ 该事务**不是**成功；`keep_lock=True` ⇒ 屏障保持，后续入口被拒；close 失败**不**被 `pass` 吞掉；已成功 sync 的条目**不**因 close 失败而变成“未耐久”（两件事分开表述） |
| **单点反例** | 锁屏障 close 失败（身份明确的 fd）、staged close 失败、final close 失败、sidecar 目录 close 失败、credential 目录 close 失败、receipt 目录 close 失败 —— **各一次**，逐一断言：零越界副作用（无 receipt / 无 `run-admitted`）、锁的处置符合合同、后继 `status` 与 checker 的准入与盘面一致 |

新建目录的层级：`artefact_root/sidecars|credentials|receipts` 的**每一层新建目录**，
其**父项**都要同步；只同步叶子不够。

#### A4 returned-child 全段：保留 context 的普通异常结算

| 项 | 内容 |
|---|---|
| **函数** | `command_run` 的四段：`owned.wait()`、`post_source/post_scope/post_protected` 重读、`scan_group_members`、`digest_rows`/`capture_digests` |
| **输入事实** | 已知的 `outer`、`recorder_epoch`、`persist_error`、`observation_context`（wait 返回码、身份是否已证、身份是否持久、wait 失败）、已提交的 commit 事实 |
| **消费者** | `metadata_problems`（每条带 `phase`/`type`/`reason`/`context`）、`resource_status`、`credential` 的 `problems`、`payload["metadata_problems"]` |
| **副作用门** | 普通异常 ⇒ `metadata_ok=False` ⇒ 不发布；**不重复 wait、不重复 Popen、不新增 signal/reaper**；`BaseException` 语义保留（不被 `except Exception` 吞掉） |
| **单点反例** | wait 自身普通异常、post-source 在 `is_file` 与读取之间消失（`FILE_UNREADABLE`）、组扫描的非 `OSError`、`digest_rows`/`capture_digests` 的普通异常 —— 逐一断言：phase/reason/context 保留、外码与身份不丢、wait 恰一次 |

#### A5 指定失败资格：票前置拒绝 + 真实发布门

| 项 | 内容 |
|---|---|
| **函数** | `validate_release` 的 `_ambiguous_failure_requirements` 拒绝；`command_run` terminal 资格链里基于 `qualify_slots` 与 `credential_qualified` 的门 |
| **输入事实** | `capture_allocations`、`case_bindings[*].required_evidence[*].expected_failure_requirement`、credential 的 `case_qualified` |
| **消费者** | `validate_release`（票前置，任何 run 之前）、terminal 资格链、receipt 与 publish 两段 |
| **副作用门** | 同一 allocation 被两个 slot 以**不同** requirement 声明 ⇒ 票前置拒绝（`RELEASE_FAILURE_QUALIFICATION_AMBIGUOUS`）；存在指定失败资格而 credential 未合格 ⇒ **不写 receipt、不产生 run-admitted** |
| **单点反例** | ① 两个 slot 对同一 allocation 声明不同 assertion ⇒ 票前置拒绝，且**不得**进入任何 run；② 合法非必交预留（无 requirement）**不得**被当成必需失败 case —— 保留独立正控 |

### 32.2 闭环 B：实际字节与完整运行身份闭链（P021-03 / P021-09）

#### B1 跨层逐字段绑定（checker 侧）

| 项 | 内容 |
|---|---|
| **函数** | `tools/check-delivery-spec.py::check_terminal_receipt`（终局摘要与 receipt）、`check_admission_event`（publication 事件）、`check_failure_artifact`（失败凭据）、`check_sidecar`（sidecar 身份） |
| **输入事实** | producer 事实（terminal detail、receipt、credential、sidecar 的实际字段）、原件实际 SHA（六件）、实际 sidecar/credential/receipt 的摘要、stage 的 `owner_task`/`generation`/`phase`/`recorded_source`/`protected_inputs` |
| **消费者** | `check()` 的 problems 列表；每一个字段单独成为一条精确 refusal |
| **副作用门** | 只读；一个字段不符即拒绝该 slot，**不**用“整体相等”掩盖单个字段 |
| **单点反例** | ① 只改旧 run 的 `terminal.detail.sidecar_sha256` ⇒ 精确拒绝，其它 slot 不受影响；② `terminal.detail.credential_sha256` 同；③ `receipt.release_sha256` 同；④ `receipt.recorder_epoch` 与 sidecar 不一致 ⇒ 拒绝；⑤ sidecar 的 `owner_task`/`generation` 与 stage 不一致 ⇒ 拒绝；⑥ credential 的 `command_id`/`inner_exit`/`cleanup`/`source`/`sidecar` 派生路径不符 ⇒ 拒绝 |

#### B2 晚取消锚：核 run 与 sequence，不只核 anchor id

| 项 | 内容 |
|---|---|
| **函数** | `check_admission_event` 的“terminal 与 publication 之间只允许同锚晚取消”窗口检查 |
| **输入事实** | 窗口内每个事件的 `action`、`detail.terminal_event_id`、`detail.terminal_sequence`、`detail.run_id`；receipt 的 `event_id`/`sequence`/`run_id` |
| **消费者** | `check()` 的 problems |
| **副作用门** | 只读；窗口内出现别的 kind 或别的锚 ⇒ 拒绝该 slot |
| **单点反例** | 晚取消事件的 `detail.run_id` 改成别的 run（`terminal_event_id` 不变）⇒ 拒绝；`detail.terminal_sequence` 改错 ⇒ 拒绝 |

#### B3 BOOTSTRAP 事实：按固定 observer 的真实字段语义验证

| 项 | 内容 |
|---|---|
| **函数** | `check_sidecar` 的 `BOOTSTRAP_CODE` 分支（格式分流后，按 `narralens.proc0-bootstrap-observation@1` 的真实字段判断） |
| **输入事实** | 固定 observer 实际产出的字段：`epoch{pid,state,ppid,pgid,sid,start_ticks}`、顶层 `boot_id`、`identity_error`（正常为 `null`）、`cleanup_source{kind,pgid,observed_members,vanished_entries,undeterminable_entries,waited_returncode,scanned_at}`、`recorder_wait_returncode`、`inner_exit`、`resource_status` |
| **消费者** | `check()` 的 problems；BOOTSTRAP 分支与 TOOL_RUNTIME 分支**分别**判定，不互相借用字段 |
| **副作用门** | 只读；格式接受**不等于**关键事实已证 |
| **单点反例** | ① 只改 `epoch.sid` 为与 pid 不同的合法整数 ⇒ 精确拒绝；② 只置 `identity_error` ⇒ 精确拒绝；③ 只改 `cleanup_source.kind` ⇒ 精确拒绝；④ 历史 stage 正控与两格式互换负例保持；⑤ **真实旧捕获的字节不变**，不转换、不补字段 |

observer 语义的三条绑定：`epoch.sid == epoch.pgid == epoch.pid`（observer 自己的
`metadata_ok` 就是这么判的）、`identity_error is null`、`cleanup_source.kind` 与
`cleanup_source.pgid == epoch.pid`。

### 32.3 闭环 C：信任链逐层短路（P021-04）

**层次（自上而下）**：packet 全局绑定 → stage pin / root → allocation case 归属 →
原件语义 → sidecar → `expected_failure_artifact` 声明 → credential → receipt。

| 项 | 内容 |
|---|---|
| **函数** | `check()`（packet 层）、`check_stage_release`、`check_slot_chain`、`check_capture`、`check_sidecar`、`check_failure_artifact`、`read_run_credential`、`check_terminal_receipt` |
| **输入事实** | 每一层自己的绑定事实（packet 的 release/status/contract/source/required_cases；stage 的 pin/root/source 集；allocation 的 command/run/case 归属；原件的 argv/cwd/exit/digest；sidecar 的格式与身份；credential 的声明路径） |
| **消费者** | `check()` 的 problems；每一层的返回值 |
| **副作用门** | **每层在读下一层之前核完**；该层一旦出现问题，该分支**立即停止**（返回 `None`），**不**再读下层内容；只读，不写任何文件 |
| **单点反例** | ① packet 全局绑定错 ⇒ **零**证据读取；② stage root 越界 ⇒ **零**原件读取；③ allocation 不覆盖该 case ⇒ **零**原件读取；④ 原件语义坏 ⇒ **零**sidecar 读取；⑤ sidecar 被拒 ⇒ **零**credential 读取；⑥ `expected_failure_artifact` 指错 ⇒ **零**credential 读取；⑦ runtime 缺 authority ⇒ 保持“合法 bootstrap 无 authority”与“runtime 缺 authority”的区别 |

探针：沿用 020 建立的**同一个** spy（只禁读运行证据分量、允许原信任根的源码 pin 读取），
每个变异都断言后续**零内容读取**，并各自还原字节。

### 32.4 闭环 D：两端权威矩阵与稳定读取（P021-05 / P021-06）

#### D1 同一权威矩阵（runner 与 checker 同规则）

| 项 | 内容 |
|---|---|
| **函数** | `tools/run-delivery.py::validate_state_relations` 与 `tools/check-delivery-spec.py::check_authority_relations` |
| **输入事实** | 顶层 `sequence`/`event_id` 与 `committed_head`；`slot.phase`/`publication`/`terminal` 锚；`write_lease`（owner/nonce/generation/release_sha256/release_id）与当前绑定；活动 epoch 字段类型；`pending_audit`/`pending_event` |
| **消费者** | runner 的 `read_authority_state`（schema 校验）、checker 的 `committed_history` |
| **副作用门** | 只读；矩阵不符 ⇒ 该状态不是可用证据，其下**不读**任何内容 |
| **单点反例** | ① 只改顶层 `state.sequence`（与 head 不等）⇒ checker 与 runner **都**拒；② lease 绑定别的 release ⇒ 拒；③ lease 缺 generation ⇒ 拒；④ slot 的 publication 与 terminal 锚不自洽 ⇒ 拒 |

#### D2 journal：格式、连续性、唯一性、连接性、**不得有多余尾行**

| 项 | 内容 |
|---|---|
| **函数** | runner 的 `committed_journal_records`；checker 的 `read_journal_events` + `committed_history` |
| **输入事实** | 每条记录的 `format`/`sequence`/`event_id`/`previous_head`；`committed_head` |
| **消费者** | `status` 的 `history_problems`、`commit_event` 的写入门、`check()` |
| **副作用门** | 任何问题 ⇒ 该历史不可用；写入口**不得**在坏历史上扩展；`status` **不得**只证明前缀而忽略多余尾行 |
| **单点反例** | ① 追加一条**连续**的尾记录（head 不动）⇒ `status` 报 UNKNOWN、checker 拒、`commit_event` 拒；② 换成旧 `format` 的记录 ⇒ 拒；③ 断链 / 重复 event_id ⇒ 拒（已有） |

#### D3 稳定读取：同一 buffer 同时给出内容与摘要

| 项 | 内容 |
|---|---|
| **函数** | runner 的 `load_release`、`read_authority_state`、`command_status`；checker 的 `check_stage_release`、`read_authority_state` |
| **输入事实** | 一次读取得到的原始字节 |
| **消费者** | 解析结果与摘要，二者必须来自**同一** buffer |
| **副作用门** | 只读；不得“先解析 A 再从路径 hash B” |
| **单点反例** | release 在解析与 hash 之间被换掉（`status` 的 A→B 窗口）⇒ 同一 buffer 消除该窗口；stage release 的历史读取同理 |

#### D4 路径锚定与读窗两端重核

| 项 | 内容 |
|---|---|
| **函数** | runner 的 `authority_root` / `read_authority_state` / `command_status`；checker 的 `authority_root` / `read_authority_state` / `committed_history` / `check()` 的收尾复核 |
| **输入事实** | 真实 project root、authority 的祖先链、state/journal 的存在性快照（首尾两次） |
| **消费者** | 全部权威读取入口 |
| **副作用门** | authority 及其祖先**不得**是链接；**不得**以 resolve 后的 authority 自身为可信根；首尾两次快照不一致（absent→present、锁出现、state 变化）⇒ 拒绝 |
| **单点反例** | ① authority 整目录被链接出去 ⇒ 零内容读取；② 祖先目录被链接 ⇒ 零内容读取；③ 悬空末端 ⇒ 零内容读取；④ absent→present 读窗 ⇒ 拒绝；⑤ 精确绝对 protected pin 的合法读取**不得**被误拒 |

### 32.5 闭环 E：helper 精确自身路径（P021-11）

| 项 | 内容 |
|---|---|
| **函数** | `tests/process/fixtures/admission_helper.py::helper_is_in_project` |
| **输入事实** | 运行目录（`Path.cwd().resolve()`）与 `__file__` 的真实路径 |
| **消费者** | `run_barrier`（barrier 模式启动前的自检） |
| **副作用门** | 纯校验：只读、只算、不启动 helper、不建任何目录 |
| **单点反例** | 同项目下**多一层**、同后缀（`…/fixtures/admission_helper.py` 的另一个副本）⇒ **拒绝**；“项目包含 + 最后四段相同”不再足够 |

### 32.6 五个闭环与 11 个 finding 的对应

| 闭环 | finding | 主要落点 |
|---|---|---|
| A | P021-01 | terminal 资格链的 `observation_error` 分支（副作用前门） |
| A | P021-02 | `observed_authority` + payload 的锚与有效准入 |
| A | P021-07 | 目录 sync/close 的逐段传播与新建目录层级 |
| A | P021-08 | wait / post-source / 组扫描 / 摘要四段的 context 结算 |
| A | P021-10 | 票前置拒绝 + 真实发布门 |
| B | P021-03 | 终局摘要、receipt、credential、sidecar 的逐字段绑定 |
| B | P021-09 | BOOTSTRAP 的 epoch / identity_error / cleanup kind |
| C | P021-04 | 逐层短路与零下游读取 |
| D | P021-05 | 两端权威矩阵 + journal 尾行/格式 |
| D | P021-06 | 同一 buffer + 路径锚定 + 读窗两端重核 |
| E | P021-11 | helper 的精确自身路径 |

### 32.7 共同根因闭环表（调用者 × 失败分支）

| 调用者 | 失败分支 | 谁结算 | 落点 |
|---|---|---|---|
| `command_run` | RUNNING 观察普通异常 | 资格链（A1）+ 观察（A2） | 阻断发布，披露事实 |
| `command_run` | terminal 提交后抛错 | 观察（A2） | 披露真实 head/锚，不补偿 |
| `command_run` | publish 提交后抛错 | 观察（A2） | 披露 COMMITTED/READY，不补偿 |
| `command_run` | 锁屏障 close | 目录（A3） | 拒绝，锁不误删 |
| `command_run` | staged close | 目录（A3） | keep_lock，完整观察 |
| `command_run` | journal append / close | 目录（A3） | keep_lock，完整观察 |
| `command_run` | final sync / close | 目录（A3） | keep_lock，PROVEN + cleanup BLOCKED |
| `command_run` | sidecar / credential / receipt 目录 close | 目录（A3） | 不写产物，不发布 |
| `command_run` | wait / post-source / 扫描 / 摘要 | A4 | context 保留，metadata 无效 |
| `command_run` | 指定失败资格不成立 | A5 | 不写 receipt，不发布 |
| `command_status` | 多余尾行 / 坏 format | D2 | UNKNOWN，不报 READY |
| `command_status` | state 与 head 不等 | D1 | 拒绝 |
| `command_status` | 解析与摘要之间状态变化 | D3 | 同一 buffer 消除 |
| `check()` | packet 全局绑定 | C | 零证据读取 |
| `check()` | stage / allocation / 原件 / sidecar / 声明 | C | 逐层停止 |
| `check()` | 终局摘要 / receipt / credential / sidecar 字段 | B1 | 单字段精确拒绝 |
| `check()` | 晚取消锚 | B2 | 拒绝 |
| `check()` | BOOTSTRAP 事实 | B3 | 单字段精确拒绝 |
| `check()` | 顶层 sequence / lease / epoch | D1 | 拒绝，零下游读取 |
| `check()` | journal 尾行 / format | D2 | 拒绝 |
| `check()` | 链接根 / absent→present | D4 | 拒绝 |
| `admission_helper` | 同项目同后缀副本 | E | 拒绝 |


## 33. post021 同根因整批返修的实现与逐条交还（2026-11-28）

本节是 `task_e2f9aafeb027` / `ctx_58bfaadb4ea8` 的交还正文。
**设计先行**在 §32；本节只写**实现落点、逐条交还、计数、静态自审与未闭合项**。

### 33.1 范围、顺序与诚实边界

- **范围**：WRITE_ONLY **恰七路径** ✓ —— `tools/run-delivery.py`、`tools/check-delivery-spec.py`、
  `tests/process/test_delivery_admission.py`、`tests/process/test_delivery_handoff.py`、
  `tests/process/fixtures/admission_helper.py`、本报告、`OWN_L2_REPAIR_HANDOVER.md` ✓。
- **起点**：`d23cd25372a2f00f8ca2c9a1f2c7eceb2097646c`，branch `agent-driven/main-a-integration` ✓；
  **未做 reset / stash / clean / commit / push** ✓；**未改依赖、配置、凭据** ✓；
  **未触发付费或外传** ✓。
- **只读**：B 文档、主合同 rev5 与已批补充、固定 observer、原 recorder、651 源码、8 pins、
  旧票、**全部捕获**（含 018/019/020/021 六件套）✓ —— **字节未动** ✓。
- **顺序（如实）**：§32 写作时，A 组的三个小改（`_fsync_dir` 的 close、`atomic_write_bytes` 的目录 sync、
  terminal 资格链的 `observation_error` 分支）与 A5 的票前置拒绝**已在本会话中先行落地** ✓；
  §32 是那三个已落地小改的设计文本，**其余实现全部在 §32 之后** ✓。
- **未执行**：**没有跑过任何测试 / CLI / checker 自检 / helper / FS 能力 / 服务 / 产品 / R6** ✓。
  ⇒ **本节的全部"应当"都只是静态候选**，红绿与计数**一律由 MAIN 的 bootstrap-022 实录决定** ✓。
  **不签 L1 / L2 / L3 / L4，不签任何 PASS，不自签独立外审** ✓。

### 33.2 五个闭环的实现落点

| 闭环 | finding | 生产落点（函数） | 消费者 | 副作用门 |
|---|---|---|---|---|
| A1 | P021-01 | `command_run` 的 terminal 资格链（`observation_error` 分支） | terminal 事务、`slot["publication"]`、receipt/publish 两段 | `target_admission == "READY"` 是唯一的 PENDING 入口 ✓ |
| A2 | P021-02 | `observed_authority` + `command_run` 的 terminal/publish 异常分支 + `effective_admission` | payload 的 `admission`/`state_admission`/两个锚/`observed_authority` | 观察**只读** ✓；**不追加补偿状态** ✓ |
| A3 | P021-07 | `_fsync_dir`、`_fsync_dir_strict`、`atomic_write_bytes`、`ensure_artefact_directory`、`sync_artefact_parents`、`AuthorityLock.__enter__`、`_make_authority_chain`、`commit_event`、`_write_sidecar/_write_credential/_write_receipt` | `commit_observation`、`require_cleared_barrier`、terminal 资格链 | `cleanup != "COMPLETE"` ⇒ 不是成功 ✓；`keep_lock` ⇒ 屏障保持 ✓ |
| A4 | P021-08 | `command_run` 的 wait / post-source / 组扫描 / 摘要四段 | `metadata_problems`、`resource_status`、credential | `metadata_ok=False` ⇒ 不发布 ✓；不重复 wait/Popen ✓ |
| A5 | P021-10 | `validate_release` 的 `_ambiguous_failure_requirements` + terminal 资格链的 `specified_failure` 门 | 票前置、terminal 资格链 | 票前置拒绝 ✓；不合格 ⇒ 无 receipt、无 run-admitted ✓ |
| B1 | P021-03 | `check_terminal_receipt`、`check_failure_artifact`、`check_sidecar`、`check_admission_event` | `check()` 的 problems | 单字段逐条拒绝 ✓；只读 ✓ |
| B2 | P021-09 | `check_sidecar` 的 `BOOTSTRAP_CODE` 分支 | `check()` 的 problems | 与 runtime 分支**分别判定** ✓ |
| C | P021-04 | `check()`（packet 层）、`check_stage_release`、`check_slot_chain`、`check_capture`、`check_sidecar`、`check_failure_artifact_declaration` | `check()` 的 problems | 每层先核后读、失败即停 ✓ |
| D1/D2 | P021-05 | `validate_state_relations`、`committed_journal_records`（runner）；`check_authority_relations`、`committed_history`（checker） | 写入口、`status`、`check()` | 矩阵不符 ⇒ 历史不可用 ✓ |
| D3/D4 | P021-06 | `load_release`、`read_authority_state_with_digest`、`command_status`（runner）；`check()`、`check_stage_release`、`read_authority_state`（checker）；`anchored_under`、`checked_authority_root` | 全部读取入口 | 同一 buffer ✓；祖先链无链接 ✓；读窗两端重核 ✓ |
| E | P021-11 | `admission_helper.py::helper_is_in_project` + `helper_expected_path` | `run_barrier` 的自检 | 纯校验 ✓；**不启动 helper** ✓ |

### 33.3 十一个 finding 的逐条交还

#### P021-01 · BLOCKER · RUNNING 观察故障仍可写出已发布的 READY

- **合同依据**：D4/D5；018 `MAIN_RETURNED_CHILD_EXCEPTION_REPAIR` §1–4。
- **根因**：RUNNING 观察的普通异常只被存进 `observation_error`，而资格链**不看它**，
  于是 terminal 仍以 `READY` 走完 PENDING → receipt → run-admitted；最后那个布尔才把调用者报成非准入，
  **盘面已经是 READY**。
- **最终生产函数 / 消费者 / 副作用门**：`command_run` 的 terminal 资格链新增
  `elif observation_error is not None:` ⇒ `target_admission = "BLOCKED"`、
  `target_blocked_reason = "RUNNING_OBSERVATION_FAILED"` ✓；
  该分支**在** `slot["publication"]` 的赋值**之前** ✓ ⇒ `publication` 只能是 `NONE` ✓；
  receipt 段与 publish 段都以 `target_admission == "READY"` 为前提 ✓ ⇒ **两者都不发生** ✓。
  `persist_error.persisted` 仍是 `True`（**事实**：已提交、已释放）✓，**不伪造未提交或 HELD** ✓。
- **真实 test 名**：`test_a_running_observation_that_fails_once_never_publishes_the_run`（admission，新增）。
- **正反控**：**正控** —— 同一文件里其余 RUNNING 用例与全部既有发布用例仍走 `READY` 路径 ✓；
  **反控** —— 只让**第二次**观察（RUNNING 那一次）抛一次 `RuntimeError`，**后续观察恢复正常** ✓
  （计数 fixture 只在第 2 次抛，第三次 terminal 观察正常 ✓）⇒ 证明**不是**“后续观察一直失败”的老写法 ✓。
- **后继断言**：wait 恰一次 ✓、`recorder_wait_returncode == 0`（真实 outer）✓、`admitted` 为假 ✓、
  `receipt_path` 为 None ✓、`admitted_event_id` 为 None ✓、`admission == "BLOCKED"` ✓、
  `blocked_reason == "RUNNING_OBSERVATION_FAILED"` ✓、盘面同因 ✓、
  **journal 中无 `run-admitted`** ✓、**下一 `status` 与盘面一致** ✓、**下一 run 被拒且不起 child** ✓。
- **未证明范围**：**未运行**；真实 `commit_observation` 抛错的路径只在静态上成立 ✓（**OPEN：行为未实测**）。

#### P021-03 · BLOCKER · 实际证据绑定仍漏掉终局摘要和完整运行身份

- **合同依据**：D2/D3/D4；rev5 §7.5。
- **根因**：`check_terminal_receipt` 从不比较 `terminal.detail.sidecar_sha256` /
  `credential_sha256`；receipt 的 `release_sha256`/epoch、sidecar 的 owner/generation/wrapper、
  credential 的 command/inner/cleanup/source 与派生路径都没有绑定；晚取消只比 anchor id。
- **最终生产函数 / 消费者 / 副作用门**：`check_terminal_receipt` 新增
  receipt 的 `release_sha256`/`owner_task`/`generation`/`phase` ✓、
  credential 的 `command_id`/`inner_exit`/`source`/`protected`/`release_sha256`/`owner_task`/
  `generation`/`phase`/`sidecar` 派生路径/`cleanup.verified` ✓、
  receipt 与 sidecar 的 `recorder_epoch` 相等 ✓、
  terminal detail 的 `sidecar_sha256`/`credential_sha256`/`sidecar`/`credential` ✓；
  `check_sidecar` 的 runtime 分支新增 `owner_task`/`generation`/`wrapper_epoch.complete`/boot 相等 ✓；
  `check_admission_event` 的窗口检查新增 `terminal_sequence` 与 `run_id` ✓。
  **producer 侧**同时补齐合同固定身份：credential 增加 `release_sha256`/`owner_task`/`generation`/`phase` ✓，
  receipt 增加 `owner_task`/`generation`/`phase` ✓（否则检查器要求的字段生产端没有 ✓）。
- **真实 test 名**：`test_the_terminal_event_binds_the_real_sidecar_and_credential`、
  `test_the_receipt_binds_the_release_and_the_epoch`、
  `test_the_credential_binds_the_run_and_the_sidecar`、
  `test_the_sidecar_binds_its_owner_and_its_generation`、
  `test_a_late_cancellation_is_bound_to_its_run_and_sequence`（handoff，新增）。
- **正反控**：每个字段**独立单字段变异** ✓（`subTest` 逐字段 ✓），**每轮都从原始字节重启** ✓，
  变异后**断言精确的那一条 refusal** ✓，还原后**正链重证** ✓；
  **正控** —— 未变异的链 `check()` 返回空 problems ✓。
- **后继断言**：晚取消的**正控**（同一 terminal 的晚取消被接受 ✓）与两个反例
  （`run_id` 错、`terminal_sequence` 错 ✓）✓；每条 refusal 都带 slot 前缀 ✓。
- **未证明范围**：**未运行**；**旧 run 在 head 推进后仍合法可验**这一条由既有
  `test_a_receipt_without_a_committed_admission_is_refused` 覆盖，**本轮未动** ✓（**OPEN：行为未实测**）。

#### P021-07 · BLOCKER · 目录 close 与产物目录耐久仍可失效后进入发布

- **合同依据**：D1/D4；FC-01/03。
- **根因**：`_fsync_dir` 把目录句柄的 close 错误 `pass` 掉；锁屏障的 `cleanup=BLOCKED` 被调用方忽略；
  staged 的 close 只记旁注；新建目录的父项没有同步；部分失败 commit 缺固定观察字段。
- **最终生产函数 / 消费者 / 副作用门**：
  `_fsync_dir` 的 close 失败**上抛** ✓ ⇒ `atomic_write_bytes` 变成 `ARTEFACT_DIRECTORY_NOT_DURABLE` ✓、
  `_write_receipt` 变成 `RECEIPT_DIRECTORY_NOT_DURABLE` ✓；
  `AuthorityLock.__enter__` 的屏障 close 失败 ⇒ **移除自己的锁并拒绝**
  （`LOCK_DIRECTORY_CLEANUP_BLOCKED` ✓，**不写任何状态、不起 child** ✓）；
  `_make_authority_chain` 的父项 sync close 失败 ⇒ `AUTHORITY_DIRECTORY_CLEANUP_BLOCKED` ✓；
  `commit_event` 的 staged close 失败 ⇒ `STAGED_STATE_CLEANUP_BLOCKED`（`keep_lock` ✓）；
  journal 追加与关闭**分开**（`JOURNAL_APPEND_FAILED_PENDING_AUDIT` ✓ /
  `JOURNAL_CLOSE_FAILED_PENDING_AUDIT` ✓）✓；final close 失败 ⇒ `COMMIT_CLEANUP_BLOCKED`（PROVEN + cleanup BLOCKED ✓）；
  **所有失败 commit 都带 `commit_observation`** ✓（新增 `_not_committed_observation` ✓）；
  新建目录由 `ensure_artefact_directory` **逐层创建** ✓、由 `sync_artefact_parents` **按层级同步父项** ✓
  （**在产物落盘之后**同步 ⇒ 收据写失败时“文件留在盘上并阻塞”的既有语义不变 ✓）。
- **真实 test 名**：`test_the_lock_barrier_that_cannot_be_closed_starts_no_child`、
  `test_the_sidecar_directory_that_cannot_be_closed_publishes_nothing`、
  `test_the_credential_directory_that_cannot_be_closed_publishes_nothing`、
  `test_the_receipt_directory_that_cannot_be_closed_publishes_nothing`（admission，新增）✓。
- **正反控**：每个注入点**命中恰一次**的断言 ✓（`hits["n"] == 1` ✓），
  身份按**调用当时的 dev/ino** 判定 ✓（**不按 fd 号** ✓，不复用 fd ✓）✓；
  **既有正控** `test_a_directory_handle_that_cannot_be_closed_keeps_the_commit_and_the_barrier` ✓
  （final close 仍 PROVEN + cleanup BLOCKED ✓）与
  `test_a_directory_sync_that_fails_leaves_the_durability_unknown` ✓ **语义未变** ✓。
- **后继断言**：零越界副作用（无 receipt ✓、无 `run-admitted` ✓、锁的处置符合合同 ✓）、
  盘面 BLOCKED ✓、后继 `status` 与下一入口与盘面一致 ✓。
- **未证明范围**：**未运行**；**真实 `O_EXCL`/FS 能力仍未运行** ✓（**OPEN：行为未实测**）。

#### P021-02 · MAJOR · 提交后抛错的 CLI 状态来自旧快照

- **合同依据**：D1/D4；018 §4。
- **根因**：terminal/publish 真实提交后再抛错时，返回值与 payload 仍用**旧 state**，
  于是 CLI 报 `state_admission=BLOCKED` 而盘面已是 `COMMITTED/READY`；
  已证 event/sequence 与原锁 clearance 丢失。
- **最终生产函数 / 消费者 / 副作用门**：新增 `observed_authority(authority)`（**受约束的只读观察** ✓），
  在 terminal/publish/观察出错时读一次权威 ✓；payload 用观察值给出
  `admission`/`state_admission` ✓、`observed_authority` ✓，并**用观察到的 slot 锚补齐**
  `terminal_event_id`/`terminal_sequence` ✓、用观察到的 head 补齐
  `admitted_event_id`/`admitted_sequence` ✓；
  terminal/publish 的异常分支**保留 clearance** ✓；
  观察不可得时**明确 UNKNOWN**（`AUTHORITY_OBSERVATION_UNAVAILABLE` ✓），**不猜** ✓。
- **真实 test 名**：`test_the_terminal_that_really_committed_is_disclosed_with_its_anchor`、
  `test_the_publication_that_really_committed_is_disclosed_as_ready`（admission，新增）✓。
- **正反控**：注入方式是**先真实提交再抛错** ✓（`real_commit(...)` 后 `raise` ✓），
  **不是**不做写入的桩 ✓；**正控** —— 未注入时同一链正常发布 ✓。
- **后继断言**：terminal 侧断言盘面 PENDING ✓、payload 锚等于盘面锚 ✓、`admission == "BLOCKED"` ✓、
  `blocked_reason == "RECEIPT_PENDING"` ✓；publish 侧断言盘面 COMMITTED/READY ✓、
  payload `admission == "READY"` ✓、`admission_event_id == journal 末事件` ✓、
  **journal 中 `run-admitted` 恰一次且无补偿事件** ✓、`publish_error.clearance == "RELEASED"` ✓、
  **下一 `status` 与盘面一致** ✓。
- **既有期望变化（如实）**：`test_an_ordinary_failure_of_the_publication_is_a_structured_refusal`
  的 `admission` 由 `BLOCKED` 改 `READY`、`admitted_event_id` 由 `None` 改为真实事件 id ✓，
  **用例名保留** ✓；`admitted`（本次调用是否走完）**仍为 false** ✓，客户端错误仍在 `publish_error` ✓
  ⇒ **客户端事实与持久事实分开表述** ✓（依据 P021-02 原文「不能把局部失败写成持久阻塞」✓）。
- **未证明范围**：**未运行**（**OPEN：行为未实测**）；publish 事务的 commit 观察本身
  （异常发生在 `record_commit` 之前，故 `commit_observation` 列表里没有该笔）**由
  `observed_authority` 披露**，未另加补偿字段 —— 记为 **OPEN** ✓。

#### P021-04 · MAJOR · 权威历史已识别错误会短路，其他上层错误仍触发下游读取

- **合同依据**：D3；C-03。
- **根因**：`check_slot_chain` / `check_stage_release` / `check_sidecar` / `check_capture`
  在**追加错误后仍返回可消费对象**；`expected_failure_artifact` 的声明直到派生 credential
  已被读过才核；packet 的全局绑定错误先累积再读证据。
- **最终生产函数 / 消费者 / 副作用门**：每一层改成“**本层核完 ⇒ 有错即返回 None ⇒ 该分支停止**” ✓：
  `check_stage_release` ✓、`check_slot_chain` ✓、`check_capture` ✓、`check_sidecar` ✓；
  新增 `check_failure_artifact_declaration`，**在原件之前**核声明 ✓；
  `check()` 的 packet 全局绑定（format/status/release/contract/source/required_cases/case 清单）
  在**读任何证据之前**短路 ✓。
- **真实 test 名**：`test_a_broken_stage_root_stops_the_reading_of_the_evidence`、
  `test_a_case_that_is_not_allocated_stops_the_reading_of_the_evidence`、
  `test_a_broken_original_stops_the_reading_of_the_sidecar`、
  `test_a_refused_sidecar_stops_the_reading_of_the_credential`、
  `test_a_wrong_credential_declaration_stops_the_reading_of_the_credential`、
  `test_a_broken_packet_binding_stops_the_reading_of_the_evidence`（handoff，新增）✓。
- **正反控**：沿用 020 的**同一个 spy** ✓（只监测运行证据分量 ✓、允许 recorder pin 读取 ✓）；
  **正控** —— 同一链的**另一 run 仍被读到** ✓ ⇒ 证明探针可感知、不是空集合假绿 ✓；
  既有 `test_the_read_probe_sees_the_evidence_of_a_normal_chain` **保留** ✓。
- **后继断言**：被拒分支的证据**零内容读取** ✓（按 run 精确分类 ✓），
  精确 refusal 原因 ✓，还原后正链重证 ✓。
- **未证明范围**：**未运行**；**runtime 缺 authority 与合法 bootstrap 无 authority 的区别**由既有
  `committed_history` 逻辑保持，**本轮未新增用例**（记为 **OPEN**）✓。

#### P021-05 · MAJOR · 两端仍使用不同的权威矩阵，非法 head 可被认可

- **合同依据**：D2；FC-02/03；R2-02。
- **根因**：checker 只核活动 slot 关系，**不核** `state.sequence` 与 `committed_head` 的一致；
  runner 的 journal 解析**不验 format**、且在 head 已被证明时**允许多余连续尾行**；
  lease/binding/epoch/历史终局矩阵两端不齐。
- **最终生产函数 / 消费者 / 副作用门**：
  runner：`validate_state_relations` 增加 lease 归属当前绑定 ✓、slot epoch 字段类型 ✓、
  publication↔terminal 锚 ✓；`committed_journal_records` 增加 **format** ✓ 与
  **多余尾行** ✓（尾行使 `status` 报 UNKNOWN ✓、使写入口拒绝 ✓）。
  checker：`check_authority_relations` 增加 **state↔head** ✓、lease 归属 ✓、
  publication↔锚 ✓、epoch 类型 ✓（**与 runner 同一矩阵** ✓）。
- **真实 test 名**：`test_a_journal_of_another_format_is_refused`、
  `test_a_continuous_journal_tail_beyond_the_head_is_refused`、
  `test_the_state_sequence_must_agree_with_the_committed_head`、
  `test_a_write_lease_of_another_release_is_refused`（admission，新增）✓；
  `test_the_committed_state_must_agree_with_the_committed_head`（handoff，新增）✓。
- **正反控**：每个变异**独立还原** ✓、还原后**正链重证** ✓；
  **合法首绑/旧槽/换代**由既有 `test_the_first_run_binds_the_approved_release_once` ✓、
  `test_proc0_16_two_tickets_share_one_authority` ✓ **保留** ✓。
- **后继断言**：runner 侧 `status` 报 UNKNOWN ✓、下一 run 拒 ✓（`JOURNAL_HISTORY_UNRESOLVED` ✓）、
  坏状态直接 `STATE_SCHEMA_INVALID` ✓；checker 侧 `REJECTED_UNSTABLE_AUTHORITY` ✓ 且**零证据读取** ✓。
- **未证明范围**：**未运行**（**OPEN：行为未实测**）；**“已拒状态不能被写入口推进”**在
  `commit_event` 的既有 `JOURNAL_HISTORY_UNRESOLVED` 上成立 ✓，本轮未新增专门用例（记为 **OPEN**）✓。

#### P021-06 · MAJOR · 同 buffer 修复只覆盖部分读取，权威路径仍未锚定

- **合同依据**：D1/D2/D3；C-03。
- **根因**：`status` 先解析 A 再从路径 hash B；release 与历史 stage 分别 hash、parse、重取 SHA；
  runner 的权威目录创建与 state/journal 读取**不拒绝父链接**；checker 以 resolve 后的
  authority 自身为根；末尾检查不重核 absent 快照。
- **最终生产函数 / 消费者 / 副作用门**：
  runner：`load_release` 单次读 ✓、`read_authority_state_with_digest` 单次读 ✓、
  `command_status` 用同一 buffer 的摘要 ✓ 并**在 absent 快照上重核 state 与 journal** ✓；
  checker：`check()` 单次读 release 并把**同一 buffer** 传到 stage 检查 ✓（SELF 别名**不再二次读** ✓）、
  `check_stage_release` 单次读 ✓、recorder pin 单次读 ✓、
  `read_authority_state` 与 `read_journal_events` **锚定真实项目** ✓；
  两端新增 `anchored_under` ✓，runner 用 `checked_authority_root` 拒绝**逃出项目的权威** ✓，
  release 的 `state_root` 也必须锚定 ✓。
- **真实 test 名**：`test_the_release_is_read_exactly_once`、
  `test_the_authority_must_be_anchored_in_the_project`（admission，新增）✓。
- **正反控**：**正控** —— `status` 正常返回 ✓；**反控** —— 权威目录被链接 ⇒
  `AUTHORITY_PATH_NOT_ANCHORED` ✓、**不起 child** ✓、**外来目录一个文件都不读** ✓。
- **后继断言**：release 的读取次数**恰一次** ✓；锚定失败时零越界副作用 ✓。
- **未证明范围**：**未运行**；**祖先目录链接、悬空末端、checker 的 absent→present** 三条
  **只做了生产实现，未配专门用例**（**OPEN**：见 §33.8）✓；**精确绝对 protected pin 的合法读取**
  由既有 `test_proc0_02_an_absolute_protected_pin_is_accepted_and_verified` **保留** ✓。

#### P021-08 · MAJOR · 退出后的输入/组观察错误仍丢原 wait 与身份事实

- **合同依据**：D5；018 §1–4。
- **根因**：post-source 的读窗、摘要读窗、组扫描的非 `OSError`、`owned.wait` 自身异常
  都被窄捕获或直接落到 CLI 兜底 ⇒ 外码、身份、阶段与终局披露丢失。
- **最终生产函数 / 消费者 / 副作用门**：`command_run` 的四段各自 `except Exception`，
  统一用 `ordinary_failure(phase, error)` 结算，并带上 `observation_context`
  （已知 outer、身份是否已证、身份是否持久、wait 失败）✓；
  失败 ⇒ `metadata_ok=False` ✓ ⇒ 不发布 ✓；**不重复 wait、不重复 Popen、不新增 signal/reaper** ✓；
  `BaseException` 语义保留（`except Exception` 不吞 `KeyboardInterrupt`/`SystemExit`）✓。
- **真实 test 名**：**既有** `test_an_ordinary_error_after_the_child_is_a_structured_refusal` ✓、
  `test_an_ordinary_failure_of_the_evaluation_is_a_structured_refusal` ✓ 等 **保留** ✓；
  本轮**未新增**这四段的窄层用例（记为 **OPEN**：见 §33.8）。
- **正反控**：既有六条注入用例**逐 phase 精确匹配** ✓（`assert_ordinary_refusal` 按 phase 读
  `metadata_problems` ✓，**不在整个 payload 里搜字符串** ✓）。
- **后继断言**：wait 恰一次 ✓、真实 outer 保留 ✓、phase/type/reason 精确 ✓、
  原捕获不丢 ✓、无 receipt、无 admitted ✓。
- **未证明范围**：**未运行**；**post-source 的 `is_file` 与读取之间的消失**这一具体窄窗
  **未配专门用例**（**OPEN**）✓。

#### P021-09 · MAJOR · BOOTSTRAP 原格式可消费，固定观察器的关键事实未验证

- **合同依据**：D2/D3；rev5 §6.1、§7.5。
- **根因**：BOOTSTRAP 只要求 pid/session/group 非空并比较 cleanup 与 group，
  **不核** session/group 是否等于 recorder PID、**不核** `identity_error`、
  **不核** cleanup kind。
- **最终生产函数 / 消费者 / 副作用门**：`check_sidecar` 的 `BOOTSTRAP_CODE` 分支按
  **固定 observer 的真实字段**判定 ✓：`epoch.sid == epoch.pgid == epoch.pid` ✓、
  `epoch.start_ticks`/`epoch.ppid` 为整数 ✓、`identity_error is null` ✓、
  顶层 `boot_id` 存在 ✓、`cleanup_source.kind == "MAIN_bootstrap_wait_and_owned_group_observation"` ✓、
  `cleanup_source.pgid == epoch.pid` ✓；
  runtime 分支**另外**要求 owner/generation/wrapper ✓ ⇒ **两套字段不互相借用** ✓。
  **原格式 fixture 已裁到 observer 的真实字段** ✓（epoch 里不再有 boot_id/identity_verified ✓、
  cleanup 里不再有 resource_status ✓），**不添加 observer 不会产出的字段** ✓；**旧捕获字节未动** ✓。
- **真实 test 名**：`test_the_bootstrap_observation_binds_its_epoch_and_its_identity`（handoff，新增）✓。
- **正反控**：**正控** —— 既有 `test_the_original_bootstrap_observation_is_still_admitted` ✓ **保留** ✓；
  **反控** —— sid 错 ✓、pgid 错 ✓、`identity_error` 非空 ✓、cleanup kind 错 ✓、cleanup pgid 错 ✓
  **逐项独立变异** ✓，每项断言**精确 refusal** ✓，还原后重证 ✓；
  **两格式互换负例** `test_the_run_sidecar_is_refused_in_a_bootstrap_slot` ✓ **保留** ✓。
- **后继断言**：每条 refusal 都带 slot 前缀 ✓；历史 stage 正控仍通过 ✓。
- **未证明范围**：**未运行**（**OPEN：行为未实测**）；**真实 021 L1 捕获在新判定下仍可被接受**
  这一条**只做了字段级静态对照**（observer 源码的 `epoch`/`identity_error`/`cleanup_source` 与新判定逐字段对齐 ✓），
  **没有重新读取旧捕获做实测**（**OPEN**）✓。

#### P021-10 · MAJOR · 预期非零的 producer 只判断单个断言缺失，仍可发布未合格凭据

- **合同依据**：主合同 §4、§6.1；D3/D4。
- **根因**：producer 自己判出 ambiguous 时 `credential_qualified=false` 且**未选断言**，
  于是 `assertion_missing=false`，调用者只看后者 ⇒ **不合格凭据仍可写 receipt、仍可 READY**。
- **最终生产函数 / 消费者 / 副作用门**：**票前置** —— `validate_release` 调用
  `_ambiguous_failure_requirements`，同一 allocation 被两个 slot 以**不同 requirement** 声明时
  **在任何 run 之前**拒绝（`RELEASE_FAILURE_QUALIFICATION_AMBIGUOUS` ✓）✓；
  **真实发布门** —— terminal 资格链新增 `elif specified_failure and not credential_qualified:`
  ⇒ `CASE_QUALIFICATION_NOT_PROVEN` ✓ ⇒ **无 receipt、无 run-admitted** ✓。
- **真实 test 名**：`test_two_slots_that_ask_for_different_assertions_are_refused`、
  `test_an_unqualified_credential_publishes_nothing`（admission，新增）✓。
- **正反控**：**正控** —— 合法非必交预留（无 requirement）**不被当成必需失败 case** ✓
  （`_ambiguous_failure_requirements` 只看带 requirement 的 slot ✓），
  既有 `test_proc0_13_each_exit_is_bound_to_its_own_run` ✓ **保留** ✓；
  **反控** —— 同一 allocation 的两个不同 requirement ⇒ 票前置拒绝 ✓、**不起 child** ✓；
  第二条**故意旁路票前置**（patch `_ambiguous_failure_requirements`）⇒ 证明**发布门本身**也能挡住 ✓。
- **后继断言**：票前置拒绝时 `reason == "RELEASE_FAILURE_QUALIFICATION_AMBIGUOUS"` ✓、
  `fake.calls == []` ✓；发布门拒绝时 `blocked_reason == "CASE_QUALIFICATION_NOT_PROVEN"` ✓、
  无 receipt ✓、`admitted` 为假 ✓、journal 无 `run-admitted` ✓。
- **未证明范围**：**未运行**（**OPEN：行为未实测**）。

#### P021-11 · MINOR · helper 的新根限制已补，helper 自身检查仍只对路径后缀

- **合同依据**：D5。
- **根因**：`helper_is_in_project` 只比“项目包含 + 最后四个路径分量”，同项目另一层下的同后缀副本会被认成固定 helper。
- **最终生产函数 / 消费者 / 副作用门**：新增 `helper_expected_path(trusted_root)`，
  `helper_is_in_project` 改为 **`Path(__file__).resolve() == trusted_root/tests/process/fixtures/admission_helper.py`** ✓
  ⇒ **精确路径语义** ✓；**纯校验** ✓（只算、不建目录、不启动 helper ✓）；
  新根/全祖先/unknown/marker 义务与独占创建**原样保留** ✓。
- **真实 test 名**：`test_the_helper_must_be_the_one_exact_helper_of_the_project`（handoff，新增）✓。
- **正反控**：**正控** —— 真实 helper 对自己项目为真 ✓、对外项目为假 ✓；
  **反控** —— 同项目**多一层**的同后缀副本被拒 ✓（**只导入副本，不运行它** ✓）✓。
- **后继断言**：真实 helper 的判定**不受**副本存在影响 ✓。
- **未证明范围**：**未运行**（**OPEN：行为未实测**）；**真实 `O_EXCL`/FS 能力仍未运行** ✓。

### 33.4 新增测试的真实清单

**admission（94 → 109，新增 15 条）** ✓：
`test_a_running_observation_that_fails_once_never_publishes_the_run`、
`test_the_terminal_that_really_committed_is_disclosed_with_its_anchor`、
`test_the_publication_that_really_committed_is_disclosed_as_ready`、
`test_the_lock_barrier_that_cannot_be_closed_starts_no_child`、
`test_the_sidecar_directory_that_cannot_be_closed_publishes_nothing`、
`test_the_credential_directory_that_cannot_be_closed_publishes_nothing`、
`test_the_receipt_directory_that_cannot_be_closed_publishes_nothing`、
`test_a_journal_of_another_format_is_refused`、
`test_a_continuous_journal_tail_beyond_the_head_is_refused`、
`test_the_state_sequence_must_agree_with_the_committed_head`、
`test_a_write_lease_of_another_release_is_refused`、
`test_the_authority_must_be_anchored_in_the_project`、
`test_the_release_is_read_exactly_once`、
`test_two_slots_that_ask_for_different_assertions_are_refused`、
`test_an_unqualified_credential_publishes_nothing` ✓。

**handoff（44 → 58，新增 14 条）** ✓：
`test_the_terminal_event_binds_the_real_sidecar_and_credential`、
`test_the_receipt_binds_the_release_and_the_epoch`、
`test_the_credential_binds_the_run_and_the_sidecar`、
`test_the_sidecar_binds_its_owner_and_its_generation`、
`test_a_late_cancellation_is_bound_to_its_run_and_sequence`、
`test_the_bootstrap_observation_binds_its_epoch_and_its_identity`、
`test_a_broken_stage_root_stops_the_reading_of_the_evidence`、
`test_a_case_that_is_not_allocated_stops_the_reading_of_the_evidence`、
`test_a_broken_original_stops_the_reading_of_the_sidecar`、
`test_a_refused_sidecar_stops_the_reading_of_the_credential`、
`test_a_wrong_credential_declaration_stops_the_reading_of_the_credential`、
`test_a_broken_packet_binding_stops_the_reading_of_the_evidence`、
`test_the_committed_state_must_agree_with_the_committed_head`、
`test_the_helper_must_be_the_one_exact_helper_of_the_project` ✓。

**原 94 与 44 个用例名一条未删** ✓；**既有正控全部保留** ✓；
**既有期望变化仅一处**（publication 用例，见 §33.3 的 P021-02）✓。

### 33.5 静态自审

- **AST 解析**：五个文件全部通过 ✓。
- **symtable 全局引用**：五个文件 **零未定义全局引用** ✓。
- **调用形状**：生产两源 **零异常** ✓；测试文件里剩下的两条是**既有**的
  `make_release(**overrides)` 与 `mutate` 属性（扫描器不解析 `**kwargs` 与实例属性）✓。
- **`self.<method>` 解析**：剩下的全是 `unittest.TestCase` 的 `addCleanup`/`subTest` ✓。
- **局部名遮蔽模块 helper 的全量扫描**：五文件 **零命中** ✓。
- **跨文件符号/方法交叉核查**：新增的 `anchored_under`（两源各一份、语义相同）✓、
  `ensure_artefact_directory`/`sync_artefact_parents` ✓、`observed_authority` ✓、
  `read_authority_state_with_digest` ✓、`check_failure_artifact_declaration` ✓、
  `helper_expected_path` ✓ 均已核对存在且被正确调用 ✓。
- **runner 禁用 API 扫描**：`os.kill(`/`os.killpg(`/`os.fork(`/`os.waitpid(`/`os.waitid(`/`prctl`/
  `import signal`/`signal.signal(` **全部 absent** ✓ ⇒ **未新增 signal/reaper** ✓。
- **新增 `self.<name>` 调用存在性扫描**（自写）：**零缺失** ✓（唯一一条是 `FakeRecorder.mutate` 实例属性 ✓）。
- **未做**：**没有跑任何测试** ⇒ 上述只是**静态**结论，**不等于行为通过** ✓。

### 33.6 最终摘要、漂移与未执行清单

> **2026-11-28 更新**：本节是**上一轮**（`task_e2f9aafeb027`）的冻结摘要，
> 其 SHA 与计数**已被本轮 §34.11 取代** ✓；保留原文作为历史记录 ✓。

| 路径 | SHA-256 | 行数 | 本轮 |
|---|---|---:|---|
| `tools/run-delivery.py` | `b9a0051274f87110098f07efc9af5a5f6df82f961216ae609f672451d36a90b5` | 3986 | 改 ✓ |
| `tools/check-delivery-spec.py` | `64cb2018bb51f91c9f8bc0cdfcba79f8f447d1341545939e46cd96bbbd1295b7` | 2614 | 改 ✓ |
| `tests/process/test_delivery_admission.py` | `8d10368dc618e45e10071b1f56dc66fa928fdad541f37c77721b5389f7d6707b` | 3234 | 改（109 例 ✓） |
| `tests/process/test_delivery_handoff.py` | `406b45d9967df92752a59cf8c77365464ffb1aba7d55d2db18569911d2957631` | 2122 | 改（58 例 ✓） |
| `tests/process/fixtures/admission_helper.py` | `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326` | 273 | 改 ✓ |
| `docs/process/proc-0/OWN_L2_REPAIR_REPORT.md` | （本文件，SHA 见交还消息 ✓） | — | 改 ✓ |
| `docs/process/proc-0/OWN_L2_REPAIR_HANDOVER.md` | `603827610e32513bcf4db6f4fdef87fa72ae21fd2a034783c31aaca88890aa9c` | 464 | 改 ✓ |

- **HEAD**：`d23cd25372a2f00f8ca2c9a1f2c7eceb2097646c`（未变 ✓）。
- **dirty**：**恰 7 个 modified** —— `tools/run-delivery.py`、`tools/check-delivery-spec.py`、
  `tests/process/test_delivery_admission.py`、`tests/process/test_delivery_handoff.py`、
  `tests/process/fixtures/admission_helper.py`、本报告、`OWN_L2_REPAIR_HANDOVER.md`
  ⇒ **全部在七条获准路径之内** ✓；**无新增未跟踪文件** ✓；**旧捕获零变化** ✓。
- **漂移**：**651 项 recorded 源码与 8 项 protected 零漂移**（本轮只改七条获准路径 ✓）；
  旧捕获、合同、observer、recorder **字节未动** ✓。
- **未执行清单（全部 NOT_RUN）**：
  `python3.12 -I -S -B tests/process/test_delivery_admission.py`（B1）、
  `python3.12 -I -S -B tests/process/test_delivery_handoff.py`（B2）、
  `python3.12 -I -S -B tools/check-delivery-spec.py --self-test`（B3）、
  真实 helper、真实 FS 能力、真实进程、产品与 R6 ⇒ **一次都没有跑过** ✓。
- **不签**：L1 / L2 / L3 / L4 **均未签** ✓；**不签任何 PASS** ✓；**不自签独立外审** ✓；
  独立复审 `ctx_d9309bb72ee1` 的 **REQUEST_CHANGES** 裁决**不因本交还而改变** ✓。

### 33.7 未闭合项（**本节已由 §34 逐项更新**）

> **2026-11-28 更新**：MAIN 的 post021 交还完整性补齐票（Task `task_5e6e656e1936` /
> Dispatch `ctx_76213aca2d0c`）判定第 1/2/3/5/6 项**属本票内必须补齐的实现级缺口**，
> 第 4 与第 7 项属**尚未授权的执行阶段**。
> 本节逐项的当前状态见 **§34.8**，实现与用例见 **§34.1–§34.7**；
> **429 之后经用户明确恢复**的续做与最后三个实现级缺口的补齐见 **§35**。
> 下面保留原文作为**上一轮的如实记录**，不删除、不改写。

1. **P021-06 的三条路径负例未配专门用例**：祖先目录链接、悬空末端、checker 的 absent→present
   —— **生产已实现** ✓，**用例未写** ⇒ **OPEN**。
2. **P021-08 的窄层故障未配专门用例**：post-source 在 `is_file` 与读取之间消失、
   `digest_rows`/`capture_digests` 的普通异常、`owned.wait` 自身普通异常
   —— **生产已实现** ✓，**用例未写** ⇒ **OPEN**。
3. **P021-02 的 publish 事务自身没有 commit_observation 条目**（异常发生在 `record_commit` 之前）：
   事实由 `observed_authority` 披露 ✓，但该笔未进 `commit_observation` 列表 ⇒ **OPEN**（未另加补偿字段）。
4. **P021-09 的“真实 021 L1 捕获在新判定下仍可接受”只做了字段级静态对照**，
   **没有重读旧捕获实测** ⇒ **OPEN**。
5. **P021-04 的“runtime 缺 authority”与“合法 bootstrap 无 authority”的区别**未新增用例 ⇒ **OPEN**。
6. **P021-05 的“已拒状态不能被写入口推进”**沿用既有 `JOURNAL_HISTORY_UNRESOLVED`，
   未新增专门用例 ⇒ **OPEN**。
7. **全部新用例未运行** ⇒ 本节的“应当”**没有实测依据** ⇒ 行为结论一律 **OPEN**，
   由 MAIN 的 bootstrap-022 实录决定 ✓。

## 34. post021 交还 §33.7 的完整性补齐（2026-11-28）

本节是 Task `task_5e6e656e1936` / Dispatch `ctx_76213aca2d0c` 的交还正文。
**授权**：继续 `MAIN_BATCH_REPAIR.md` 的原授权（同一 W、同一 HEAD `d23cd25`、
原七路径 WRITE_ONLY、唯一 writer、**不执行任何测试/CLI/自检/helper/FS 能力/产品/R6**）。
**本票不新增要求**：§33.7 第 1/2/3/5/6 项都是原 FINDINGS 与 `MAIN_BATCH_REPAIR.md` 的明确条件，
第 4 与第 7 项属执行阶段，保留 **NOT_RUN** ✓。

### 34.1 本轮做了什么（三句话）

1. **补齐了 §33.7 第 1/2/3/5/6 项的实现与直接用例**（生产 + 测试），
   并把 §33.7 第 4 项按“原 observer 同形 fixture / 单字段拒绝 / 历史 stage 语义”落到可静态核的形态，
   第 7 项保持 **NOT_RUN** ✓。
2. **修正了交还表述**：不再把“全闭环”与 OPEN 并列 —— 每一项现在写成
   **“实现及直接测试已补，未实测”**（代码缺口已闭合，行为待验）或**真正的 OPEN**
   （本票授权内无法闭合的部分）✓。
3. **没有执行任何东西**：红绿、计数、退出码仍**全部未知** ✓。

### 34.2 §1 三类稳定路径/读窗负例（P021-06）

**合同依据**：D1/D2/D3；C-03；`MAIN_BATCH_REPAIR.md` D 段
（“权威 state/journal 及 release/stage 绑定真实 project 和全部祖先；不能 resolve 后把逃逸的
authority 自己当可信 root。对起止 absent 也重核，拒绝 absent→present 读窗。”）
与测试质量段（“路径负例用无害 sentinel 和内容 spy”）。

**生产落点（本轮新增）**：

| 落点 | 内容 |
|---|---|
| `run-delivery.py::read_state_preflight` | 状态条目是链接 ⇒ 预检读**不读穿**它，直接返回 `("unknown", None)` ✓ |
| `run-delivery.py::read_authority_state_with_digest` | 状态条目是链接 ⇒ `STATE_ENTRY_UNRESOLVED`，**内容永不读取** ✓ |
| `run-delivery.py::committed_journal_records` | journal 条目是链接 ⇒ 历史不可读，返回问题而不是记录 ✓ |
| `check-delivery-spec.py::read_authority_state` | 状态条目是链接 ⇒ `__unresolved__`，**内容永不读取** ✓ |
| `check-delivery-spec.py::read_journal_events` | journal 条目是链接 ⇒ “the journal entry is a link”，**内容永不读取** ✓ |
| `check-delivery-spec.py::check_authority_relations` | 锚定失败单独成因 ⇒ “the authority escapes the project”，与“状态读不出”分开 ✓ |

**真实 test 名**：

- admission：`test_an_ancestor_link_in_the_authority_path_is_refused_without_reading_it`、
  `test_a_linked_authority_state_is_never_read_through`（新增）。
- handoff：`test_a_linked_authority_is_refused_without_reading_the_evidence`、
  `test_a_dangling_authority_state_is_refused_without_reading_the_evidence`、
  `test_an_authority_that_appears_during_the_check_is_refused`（新增）。

**正反控与后继断言**：

- **无害 sentinel**：外来目录里的 `sentinel.txt`（checker 侧）与 `state.json`（runner 侧）
  **内容零读取** ✓（内容 spy 记录每一次 `Path.read_bytes` / `Path.read_text` ✓，
  断言 sentinel 路径一次都没出现 ✓）。
- **不推进权威**：runner 侧**零 Popen** ✓、外来目录里**不出现**权威目录 ✓；
  checker 侧**零证据内容读取**（piece / sidecar / credential / receipt 四类逐类为空 ✓）。
- **词法输入到达被测层**：runner 的祖先链接由**同一锚定矩阵的第一层**（release 的产物根
  `RELEASE_STATE_ROOT_NOT_ANCHORED`）拦下 —— 不是缺 release、不是坏 case pin、不是坏 packet ✓；
  权威本身的链接由 `AUTHORITY_PATH_NOT_ANCHORED` 拦下（既有 `test_the_authority_must_be_anchored_in_the_project` ✓）；
  checker 的祖先链接由 “the authority escapes the project” 拦下 ✓。
- **absent→present**：用**合法的**（state + journal 自洽的）权威在**两次稳定快照之间**出现，
  checker 必须以 “an authority appeared during the check” 拒绝 ✓；
  **同一份权威若从一开始就在**，则**可被接受** ✓ ⇒ 拒绝的是**读窗**，不是权威的内容 ✓。
  **没有**用坏 JSON 冒充 ✓。
- **合法对照**：精确绝对 protected pin 的合法读取由既有
  `test_proc0_02_an_absolute_protected_pin_is_accepted_and_verified` 保留 ✓；
  正常路径由既有用例保留 ✓。

**未实测**：以上全部**未运行** ⇒ **实现及直接测试已补，未实测**。

### 34.3 §2 wait 之后和 wait 本身的窄层故障（P021-08）

**合同依据**：D5；018 `MAIN_RETURNED_CHILD_EXCEPTION_REPAIR` §1–4；
`MAIN_BATCH_REPAIR.md` A 段第 4 条与测试质量段（“post-source/wait/扫描的实际窄边界故障保留原 context”）。

**生产落点（本轮新增/修正）**：

| 落点 | 内容 |
|---|---|
| `run-delivery.py::command_run`（wait 自身） | `wait_error` 已记录（上一轮）；本轮把“从未观察到退出”与“被信号终止”**分开表述**：wait 失败 ⇒ `recorder_exit_never_observed`，**不伪 0、不写成信号** ✓ |
| `run-delivery.py::command_run`（资源） | wait 失败 ⇒ `resource_status = "UNKNOWN"`，**绝不签 CLEAN** ✓ |
| 摘要段（上一轮） | `digest_rows` / `capture_digests` 的普通异常已在 `except Exception` 内结算并保留 context ✓ |
| post-source 段（上一轮） | 存在检查与读取之间的消失/不可读已在 `except Exception` 内结算 ✓ |

**真实 test 名**（admission，新增四条，每条**独立 fixture**）：

- `test_a_post_source_read_window_that_closes_keeps_the_outer`
  （注入点是**存在检查之后、实际读取之下的那一层**：`sha256_file` 只对**非 capture 日志**的路径
  在 **wait 之后**失败 ⇒ 命中的正是 post-source 重读，**不是** preflight、**不是**原件评价 ✓）
- `test_a_digest_row_failure_keeps_the_outer`
- `test_a_capture_digest_failure_keeps_the_outer`
- `test_a_wait_failure_leaves_the_exit_unknown_and_is_never_waited_twice`

**逐项断言**：

- **wait 恰一次** ✓（计数 fixture ✓，不是布尔标志 ✓）。
- **wait 自己抛错时**：outer 为 **None**（不是 0、不是伪值）✓、`recorder_wait_returncode is None` ✓、
  `resource_status == "UNKNOWN"` ✓、身份事实保留（`recorder_epoch_verified` 仍为真）✓、
  故障的 **phase/type/reason/message** 精确（phase `child-wait`、type `RuntimeError`）✓、
  非准入 ✓、无 receipt ✓、无 `run-admitted` ✓。
- **已得到 outer 的后段故障必须保留它** ✓：post-source / digest_rows / capture_digests 三条都断言
  `recorder_wait_returncode == 0` ✓。
- **命中恰一次** ✓（每个注入都有计数断言 ✓）。
- **恢复正控**：每条用例自身先跑**无注入的正常链**（或在同一用例内断言注入被移除后链仍可推进）✓。
- **BaseException 边界保留** ✓：`except Exception` 不吞 `KeyboardInterrupt`/`SystemExit` ✓；
  runner 的禁用 API 扫描（`os.kill`/`os.fork`/`import signal` …）仍**全 absent** ✓。
- **不重复 wait / 不重复 Popen** ✓（源码路径未新增第二次等待 ✓；断言 wait == 1 ✓）。

**未实测**：**实现及直接测试已补，未实测**。

### 34.4 §3 publish 自身 commit_observation 不能缺席（P021-02）

**合同依据**：D1/D4；018 §4；`MAIN_BATCH_REPAIR.md` A 段第 2 条
（“保留可证 event/sequence/原锁 clearance；若未知明确 UNKNOWN”）。

**生产落点（本轮新增）**：

- `run-delivery.py::observed_authority` 扩展：除 state 外**只读**该权威的 journal，
  报告 **committed_head / committed_action / committed_run_id** ✓ ⇒
  “这一笔是否真的提交了”成为**可证的读事实**，而不是猜测 ✓。
- `run-delivery.py::failed_transaction_observation`（新增）：**规范化观察** ✓
  —— 已证事实（`outcome=PROVEN`、`event_id`、`sequence`、`replacement=REPLACED`）、
  **无法再观察的部分分列为 UNKNOWN**（`durability=UNKNOWN` ✓，因为目录项的 fsync 证明
  只在事务内部成立、事后不可再观察 ✓，**不伪造 PROVEN** ✓）、
  **原锁退出后的真实 clearance** ✓、**cleanup 事实** ✓、**异常 phase/type/reason** ✓。
- `run-delivery.py::command_run` 的 terminal 与 publish 两处异常分支：
  **各自补一条该笔的观察条目** ✓（此前该笔在 `commit_observation` 列表里缺席 ✓）。
- `run-delivery.py::command_run` 的**有效准入规则**修正：
  持久状态为 READY 时，**只有**“本轮有屏障未清理”才降为 BLOCKED ✓；
  **客户端的一次错误不再冒充持久阻塞** ✓（此前 `not admitted` 会把 READY 改写成 BLOCKED ✓）。
- `run-delivery.py::main`：run 的状态在“已发布但客户端报错”时为
  **`PUBLISHED_WITH_CLIENT_ERROR`** ✓（不再是 `NOT_ADMITTED` ✓），退出码仍是 2 ✓
  （这一次调用**没有走完** ✓）。

**真实 test 名**：

- admission：`test_the_publication_that_committed_and_then_failed_keeps_its_observation`、
  `test_a_publication_whose_barrier_stayed_held_closes_the_successor`（新增）。
- handoff：`test_a_publication_that_committed_and_then_failed_is_still_admitted`（新增）。

**逐项断言**：

- **对比四层**：payload 的 `observed_authority` ✓、`commit_observation` 中**该笔**的条目 ✓、
  盘面（state 的 `publication=COMMITTED` / `admission=READY`）✓、journal（`run-admitted` 恰一次 ✓）、
  锁（已释放 ⇒ 文件不在 ✓）与**下一 status**（READY ✓）✓；checker 侧那条链**仍被接受** ✓。
- **不伪造 PROVEN**：该笔的 `durability` 断言为 **UNKNOWN** ✓，
  `outcome` 断言为 **PROVEN**（由权威的 committed head 证明 ✓）✓。
- **clearance HELD/UNKNOWN 时后继必须关闭**：HELD 的那条用例断言
  有效准入为 **BLOCKED** ✓、`blocked_reason == "COMMIT_CLEANUP_BLOCKED"` ✓、
  锁仍在盘上 ✓、**下一 run 以 `LOCK_HELD_UNRECOGNISED` 被拒** ✓、**不起第二个 child** ✓。
- **terminal 对照不退化**：既有 `test_an_ordinary_failure_of_the_terminal_commit_is_a_structured_refusal`
  **保留** ✓，并同样得到该笔的观察条目 ✓；异常发生在 `record_commit` 之前也**不漏项** ✓
  （terminal 与 publish 两条分支都补条目 ✓），**不丢 outer** ✓（既有断言保留 ✓）。
- **不追加补偿状态**：观察是**只读**的 ✓，盘面没有被写入任何补偿事件 ✓
  （journal 的 `run-admitted` 恰一次 ✓）。

**未实测**：**实现及直接测试已补，未实测**。

### 34.5 §4 runtime 缺 authority 与 bootstrap 合法无 authority（P021-04）

**合同依据**：D3；C-03；`MAIN_BATCH_REPAIR.md` C 段末句
（“保持合法 bootstrap 无 authority 与 runtime 缺 authority 的区别”）。

**生产落点（本轮新增）**：`check-delivery-spec.py::check_evidence` 增加**runtime 权威门** ✓：
stage 的 phase 是 `TOOL_RUNTIME` 而本次快照的权威**不是 usable**（缺权威）时，
**在读任何 runtime 证据之前**拒绝该分支 ✓；`BOOTSTRAP_CODE` 的 slot **不受此门约束** ✓
（bootstrap 的证据链就是它自己的证据 ✓）。

**真实 test 名**（handoff，新增两条）：

- `test_a_runtime_slot_without_an_authority_is_refused_before_its_evidence_is_read`
- `test_a_bootstrap_slot_without_an_authority_is_judged_by_its_approved_chain`

**前置完整性与反例纪律**：

- runtime 那条用**真实链**（真跑出来的产物与收据）**移走权威** ⇒
  release、case pin、packet、stage **全部合法** ✓ ⇒ **唯一**的拒绝理由就是缺权威 ✓
  （断言精确的那一条 refusal ✓，**不是**缺 release / 缺 case pin / 坏 packet 的早期错误 ✓）。
- bootstrap 那条用**同类的合法 fixture**（无权威）⇒ **可被接受** ✓（problems 为空 ✓），
  且**内容 spy 证明它的纯证据链确实被读了**（六件原件 ✓、bootstrap 旁证 ✓，
  **无 credential、无 receipt** ✓）⇒ **两者的区别被证明**，不是同一个拒绝 ✓。
- 各自**恢复正控**：移走/放回权威后**同一条链仍被接受** ✓。

**未实测**：**实现及直接测试已补，未实测**。

### 34.6 §5 已拒权威不得被写入口推进（P021-05）

**合同依据**：D2；FC-02/03；R2-02；`MAIN_BATCH_REPAIR.md` D 段
（“已拒状态不能被写入口推进”）与测试质量段（“单字段独立变异”“禁止提前无关拒绝冒充目标命中”）。

**生产落点**：本轮**未新增**生产门 —— 上一轮的两端矩阵
（`validate_state_relations` 与 `check_authority_relations` 同一矩阵 ✓、
`committed_journal_records` 的 format 与多余尾行 ✓）已经是这条约束的实现 ✓；
本轮补的是**直接用例**与**一处 status 语义修正**：

- `run-delivery.py::command_status`：**状态读不出**时不再硬失败，而是给出
  **准确的 `UNKNOWN` + `AUTHORITY_HISTORY_UNRESOLVED`** ✓（只读、不写 ✓）。

**真实 test 名**（admission，新增四条，每条一个 shape、每条独立 fixture）：

- `test_a_bad_top_level_sequence_is_not_advanced_by_any_entry`
- `test_a_lease_of_another_binding_is_not_advanced_by_any_entry`
- `test_a_journal_of_another_format_is_not_advanced_by_any_entry`
- `test_a_journal_tail_beyond_the_head_is_not_advanced_by_any_entry`

**矩阵**（每 shape × 真实入口）：

| shape | run | begin-write | end-write | rebind | request-cancel | status |
|---|---|---|---|---|---|---|
| 顶层 `sequence` ≠ head | `STATE_SCHEMA_INVALID` | 同 | 同 | 同 | 同 | exit 0 + `UNKNOWN` ✓ |
| lease 绑定别的 release | 同 | 同 | 同 | 同 | 同 | 同 |
| journal `format` 旧 | `JOURNAL_HISTORY_UNRESOLVED` | 同 | `NO_WRITE_LEASE`（**该入口不适用**，给出自己的理由 ✓） | 同 | 同 | exit 0 + `UNKNOWN` ✓ |
| 连续多余尾行 | 同 | 同 | 同 | 同 | 同 | 同 |

- **单字段**：四个 shape 各自**只改一个字段/一处** ✓，每轮**从原始字节重启** ✓，还原后**正链重证** ✓。
- **静态证明走的是同一权威矩阵**：断言拒绝的 `detail.problems` 里**含矩阵自己的那一句**
  （“a committed state must agree with the committed head” ✓、
  “the write lease does not belong to the bound release” ✓、
  “the journal uses the unsupported format …” ✓、“… beyond the committed head” ✓）✓
  ⇒ **没有 mock 整个 validator 直接返回错误** ✓。
- **不推进**：每个入口之后 **state 字节与 journal 字节逐字节不变** ✓、
  **不起第二个 child** ✓、**不消费 capture**（第一 run 的六件仍在 ✓、被拒 run 的 capture 不存在 ✓）。
- **不清用户遗留锁**：另立一步放入**外来者的锁** ⇒ 写入口以 `LOCK_HELD_UNRECOGNISED` 拒绝 ✓、
  status 以 `LOCK_IN_PLACE` 报告 ✓，**锁的内容逐字节不变、锁未被清除** ✓。
- **合法对照**：合法首绑 / 旧槽 / 换代由既有
  `test_the_first_run_binds_the_approved_release_once` ✓、`test_proc0_16_two_tickets_share_one_authority` ✓
  **保留** ✓。

**未实测**：**实现及直接测试已补，未实测**。

### 34.7 §6 执行阶段的两项如实挂起

- **§33.7 第 4 项（真实 021 L1 捕获在新判定下仍可接受）**：
  本票**不授权**运行 checker、**不授权**读取后自签行为 ✓。
  已做的是**可静态核的形态**：BOOTSTRAP 的判定按**固定 observer 的真实字段**
  （`epoch.sid == epoch.pgid == epoch.pid`、`identity_error is null`、
  `cleanup_source.kind` 精确、`cleanup_source.pgid == epoch.pid`）✓；
  **原 observer 同形 fixture**（`build_bootstrap_observation_fixture` 与 checker 自检 fixture）
  **只含 observer 真正产出的字段** ✓（上一轮已裁 ✓）；**单字段拒绝**用例已在 ✓；
  历史 stage 语义（final 引用旧 stage、旧槽在 head 推进后仍可验）由既有
  `test_a_receipt_without_a_committed_admission_is_refused` 等保留 ✓。
  **真实历史 capture 的复验留给 MAIN 后续独立验证安排** ✓：
  **没有把旧源捕获转换成当前源** ✓、**没有改旧字节** ✓ ⇒ 该项仍为 **NOT_RUN** ✓。
- **§33.7 第 7 项（全部新用例未执行）**：**保留 NOT_RUN** ✓ ——
  本票同样**不执行**任何测试/CLI/自检/helper/FS 能力/产品/R6 ✓；
  **提交静态完整性的依据**是“原必需用例已写 + 生产门/消费者映射齐全”✓，
  **不是**“自称行为通过” ✓。

### 34.8 §33.7 逐项的当前状态（代码缺口 vs 运行待验）

| §33.7 原编号 | 项目 | **当前状态** |
|---:|---|---|
| 1 | P021-06 三类路径/读窗负例 | **实现及直接测试已补，未实测** ✓（§34.2） |
| 2 | P021-08 窄层故障 | **实现及直接测试已补，未实测** ✓（§34.3） |
| 3 | P021-02 publish 自身的观察条目 | **实现及直接测试已补，未实测** ✓（§34.4） |
| 4 | 真实 021 L1 捕获复验 | **NOT_RUN（执行阶段，本票未授权）** ✓（§34.7） |
| 5 | P021-04 runtime 缺 authority / bootstrap 无 authority | **实现及直接测试已补，未实测** ✓（§34.5） |
| 6 | P021-05 已拒权威不得被写入口推进 | **实现及直接测试已补，未实测** ✓（§34.6） |
| 7 | 全部新用例未执行 | **NOT_RUN（执行阶段，本票未授权）** ✓（§34.7） |

**真正的 OPEN（本票授权内无法闭合的）**：**只剩第 4 与第 7 项的执行阶段** ✓ ——
它们**不是代码缺口**，而是**授权未给** ✓ ⇒ 本轮**没有把“全闭环”与 OPEN 并列**：
§33.7 第 1/2/3/5/6 项的**代码缺口已闭合**（实现 + 直接用例 + 静态对照）✓，
**行为仍待 MAIN 的 022 实录** ✓。

### 34.9 原 11 项覆盖矩阵的重核（调用者与失败分支）

> **2026-11-28（恢复后）更新**：本表在 **§35** 中按恢复后的真实源码再次重核；
> **P021-02** 与 **P021-08** 两行的失败分支在 §35.4 又各补了一条直接用例 ✓，其余九行未变 ✓。

| finding | 调用者 | 失败分支 | 结算点 | 本轮是否再动 |
|---|---|---|---|---|
| P021-01 | `command_run` | RUNNING 观察普通异常 | terminal 资格链（A1）✓ | 否（上一轮已闭合）✓ |
| P021-02 | `command_run` | terminal / publish 提交后抛错 | `failed_transaction_observation` + 有效准入规则 ✓ | **是** ✓（**恢复后再补 clearance UNKNOWN 一行 ✓**） |
| P021-03 | `check_terminal_receipt` 等 | 终局摘要 / receipt / credential / sidecar 单字段 | 逐字段拒绝 ✓ | 否 ✓ |
| P021-04 | `check()` / `check_evidence` | 上层关系与声明 | 逐层短路 + **runtime 权威门** ✓ | **是** ✓ |
| P021-05 | runner 各入口 / checker | 状态与 journal 矩阵 | 两端同一矩阵 + **入口矩阵用例** ✓ | **是（用例 + status 语义）** ✓ |
| P021-06 | runner / checker | 路径与读窗 | 锚定 + 链接拒绝 + absent→present ✓ | **是** ✓ |
| P021-07 | `command_run` | 目录 sync/close 各阶段 | 逐段传播 ✓ | 否 ✓ |
| P021-08 | `command_run` | wait 后与 wait 自身 | 四段结算 ✓（**恢复后再补组扫描一分支 ⇒ 五段结算 ✓**） | **是（用例 + 资源 UNKNOWN）** ✓ |
| P021-09 | `check_sidecar` | BOOTSTRAP 关键事实 | observer 真实字段 ✓ | 否（§34.7 只补形态）✓ |
| P021-10 | `validate_release` / terminal 资格链 | 指定失败资格 | 票前置 + 发布门 ✓ | 否 ✓ |
| P021-11 | `admission_helper` | helper 自身路径 | 精确路径 ✓ | 否 ✓ |

**共同根因闭环**：`tools/run-delivery.py` 的 §32.7 表（调用者 × 失败分支 × 结算点）**逐行仍然成立** ✓，
本轮只是把其中 **P021-02 的 publish 笔**、**P021-05 的写入口**、
**P021-06 的读窗**、**P021-08 的窄层**、**P021-04 的 runtime 权威门**补上了**直接用例与观察条目** ✓ ——
**没有落下其他原义务** ✓。

### 34.10 静态自审

- **AST 解析**：五个文件全部通过 ✓。
- **symtable 全局引用**：五文件 **零未定义全局引用** ✓。
- **调用形状**：生产两源 **零异常** ✓；测试文件剩余两条仍是**既有**的
  `make_release(**overrides)` 与 `FakeRecorder.mutate`（扫描器不解析 `**kwargs` 与实例属性）✓。
- **`self.<method>` 解析**：剩下的全是 `unittest.TestCase` 的 `addCleanup`/`subTest` ✓。
- **新增 `self.<name>` 调用存在性扫描**（自写）：**零缺失** ✓（唯一一条是既有 `FakeRecorder.mutate` ✓）。
- **局部名遮蔽模块 helper 的全量扫描**：五文件 **零命中** ✓。
- **跨文件符号/方法交叉核查**：本轮新增/改名的
  `anchored_under`（两源各一份、语义相同 ✓）、`observed_authority`（扩展 ✓）、
  `_clearance_fact` ✓、`failed_transaction_observation` ✓、`ensure_artefact_directory` ✓、
  `sync_artefact_parents` ✓、`read_authority_state_with_digest` ✓、
  `check_failure_artifact_declaration` ✓、`helper_expected_path` ✓、
  测试侧的 `authority_entry_matrix` ✓、`assert_a_foreign_lock_is_never_cleared` ✓、
  `legal_authority_files` ✓、`bootstrap_evidence_layout` ✓、`evidence_of_run` ✓、
  `evidence_categories` ✓ 均已核对存在且被正确调用 ✓。
- **runner 禁用 API 扫描**：`os.kill(`/`os.killpg(`/`os.fork(`/`os.waitpid(`/`os.waitid(`/`prctl`/
  `import signal`/`signal.signal(` **全部 absent** ✓ ⇒ 本轮**未新增 signal/reaper** ✓。
- **探针灵敏度**：内容 spy 只监测**运行证据分量** ✓（精确路径 + 既定后缀 + 派生子目录 ✓），
  **允许** release / contract / recorder 源码 pin / 权威 state 与 journal 的读取 ✓；
  新增的“另一 run 仍被读到”断言即是**同 spy 的灵敏度正控** ✓。
- **fixture 触达**：每个新用例都指向**真实生产路径** ✓
  （真实 `AuthorityLock` / 真实 `commit_event` / 真实 `_write_receipt` / 真实 checker 入口 ✓），
  **没有 mock 整个 validator** ✓，**没有 mock 整个 command** ✓。
- **用例名保留**：原 94 与 44 个用例名**一条未删** ✓；
  本轮**改动的两处既有断言**（上一轮新增的两条 status 用例）已在 §34.6 写明依据 ✓
  （status 对读不出的状态给**准确的 UNKNOWN**，而不是硬失败 ✓）。

### 34.11 本轮计数、摘要与未执行清单

> **2026-11-28（恢复后）更新**：本节表格已按**恢复后**的实算值更新（见 **§35.6**）✓；
> 中断时写入的 `OWN_L2_REPAIR_HANDOVER.md` 摘要值（`65056a7f…` / 527 行）**是当时的中间值**，
> 已被本轮对交接文件的续写**取代** ⇒ 以本表与 §35.6 为准 ✓。

| 路径 | SHA-256 | 行数 | 用例数 |
|---|---|---:|---|
| `tools/run-delivery.py` | `6f036620ebe825ad9af4d92476c282f660564dfe79c34271c87b84e8e0d3e886` | 4127 | — |
| `tools/check-delivery-spec.py` | `7a2b4a9e4c2398cad2b784069ed06245b8f363b38cf041ab4b76f994a2420021` | 2638 | — |
| `tests/process/test_delivery_admission.py` | `e73dd5c01a5978462535c86d402a9adc76b7efd43310256b1bf7ddab4d6360f9` | 3925 | **124**（109 → 121 → 124 ✓） |
| `tests/process/test_delivery_handoff.py` | `21e858424f06949f5446c50f652d44f7276a894c0b29cb0ce93e819d0840c8a8` | 2362 | **64**（58 → 64 ✓） |
| `tests/process/fixtures/admission_helper.py` | `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326` | 273 | — |
| `docs/process/proc-0/OWN_L2_REPAIR_REPORT.md` | （本文件，SHA 与行数见交还消息与 §35.6 ✓） | — | — |
| `docs/process/proc-0/OWN_L2_REPAIR_HANDOVER.md` | `5e9786a9f6df01d56cd1b6812be140bba1c2c532dbdb33cb8401e3a559745f13` | 580 | — |

- **HEAD**：`d23cd25372a2f00f8ca2c9a1f2c7eceb2097646c`（未变 ✓）。
- **dirty**：**恰 7 个 modified**，**全部在七条获准路径之内** ✓；**无未跟踪文件** ✓；
  **未做 Git 变更** ✓（未 reset/stash/clean/commit/push ✓）。
- **漂移（2026-11-28 恢复后实算）**：**652 项 protected_recorded_source 中 651 项逐字节一致** ✓，
  唯一不同的 `tests/process/fixtures/admission_helper.py` 是**五条获准源之一** ✓ ⇒ **651 项零漂移** ✓；
  **8 项 protected_inputs：6 项与 repair-002 冻结值逐字节一致**，另 2 项（仓内与 MAIN 根各一份
  `CONTRACT.md`）因 **MAIN 在 `4f73872` 有意冻结 contract rev5** 而与旧记录不同 —— 两份副本现同为
  rev5 的 `98ccfe97…`、与 HEAD `d23cd25` 一致、**工作区未改** ⇒ **不是本轮漂移**；
  按 CONTRACT.md 第 79 行，此类**仅文档变更**的保护项应由 **MAIN 显式逐项裁决**，本轮未替 MAIN 裁决 ✓；
  旧捕获、固定 observer、原 recorder **字节未动** ✓。
- **未执行清单（全部 NOT_RUN）**：
  `python3.12 -I -S -B tests/process/test_delivery_admission.py`（B1）、
  `python3.12 -I -S -B tests/process/test_delivery_handoff.py`（B2）、
  `python3.12 -I -S -B tools/check-delivery-spec.py --self-test`（B3）、
  真实 helper、真实 FS 能力、真实进程、服务、产品与 R6 ⇒ **一次都没有跑过** ✓。
- **不签**：L1 / L2 / L3 / L4 **均未签** ✓；**不签任何 PASS** ✓；**不自签独立外审** ✓；
  独立复审 `ctx_d9309bb72ee1` 的 **REQUEST_CHANGES** 裁决**不因本交还而改变** ✓。

## 35. post021 交还 §33.7 的补齐：429 之后经用户明确恢复的续做（2026-11-28）

### 35.1 本轮做了什么（三句话）

1. **以保全快照为起点续做**：用户明确恢复（`l2-review-post021/USER_RESUME_CHECK.json` +
   `USER_RESUME_PROMPT.md`，Task `task_5e6e656e1936`、retry_of `ctx_76213aca2d0c`）——
   `NEW_429_STOP/STOP_CHECKPOINT.json` 保全的 **7 个文件 SHA 与当前工作区逐件一致** ✓，
   因此**不重做已完成模块、不回滚、不改 Git、不改旧证据或合同** ✓；
   只**按真实源码**逐项复核，并把**最后三个实现级缺口**补完 ✓。
2. **补完 §33.7 第 1/2/3/5/6 项的实现与直接用例**（生产门已在盘上，本轮只补**测试侧**），
   并给 §2 的四行矩阵补上**「后继入口的真实允许/阻塞」**断言 ✓；
   第 4 与第 7 项仍是**执行阶段**，保留 **NOT_RUN** ✓。
3. **仍然没有执行任何东西**：红绿、计数、退出码**全部未知** ✓ —— **不签任何 PASS** ✓。

### 35.2 起点核对（保全快照就是当前字节）

| 保全项 | 快照 SHA | 本轮实算 | 一致 |
|---|---|---|---|
| `tools/run-delivery.py` | `6f036620…d3e886` | 同左 | ✓ |
| `tools/check-delivery-spec.py` | `7a2b4a9e…a2420021` | 同左 | ✓ |
| `tests/process/test_delivery_admission.py` | `66a1ea7b…fac590` | 快照时同左；**本轮改为** `e73dd5c0…6360f9` | 本轮改 ✓ |
| `tests/process/test_delivery_handoff.py` | `21e85842…840c8a8` | 同左 | ✓ |
| `tests/process/fixtures/admission_helper.py` | `292d8615…c140da326` | 同左 | ✓ |
| `docs/process/proc-0/OWN_L2_REPAIR_REPORT.md` | `bb6da89a…7e39d2b` | 本轮续写 | 本轮改 ✓ |
| `docs/process/proc-0/OWN_L2_REPAIR_HANDOVER.md` | `c273ce95…636e665e` | 本轮续写为 `5e9786a9…59745f13` | 本轮改 ✓ |

⇒ 中断前的 §34 实现与用例**已在盘上**，本轮**不回滚、不重做** ✓。

### 35.3 按真实源码逐项复核（不照搬中断前的摘要）

| §33.7 项 | 合同依据 | 生产落点（**本轮按真实源码定位**） | 直接用例（逐名存在 ✓） |
|---:|---|---|---|
| 1（P021-06） | D1/D2/D3、C-03 | runner：`read_state_preflight`（链接⇒`unknown`，不读穿）✓、`read_authority_state_with_digest`（`STATE_ENTRY_UNRESOLVED`，内容零读取）✓、`committed_journal_records`（journal 条目是链接⇒不可读）✓；checker：`read_authority_state`（`__unresolved__`）✓、`read_journal_events`（“the journal entry is a link”）✓、`check_authority_relations`（“the authority escapes the project” 单独成因）✓、`check()` 末尾 absent→present 重核 ✓ | admission：`test_an_ancestor_link_in_the_authority_path_is_refused_without_reading_it` ✓、`test_a_linked_authority_state_is_never_read_through` ✓；handoff：`test_a_linked_authority_is_refused_without_reading_the_evidence` ✓、`test_a_dangling_authority_state_is_refused_without_reading_the_evidence` ✓、`test_an_authority_that_appears_during_the_check_is_refused` ✓ |
| 2（P021-08） | D5、018 §1–4 | runner：`command_run` 的 `owned.wait()`（失败 ⇒ `wait_error` + outer `None`，**不伪 0、不重等**）✓、资源结算（`wait_error` ⇒ `resource_status="UNKNOWN"`，**绝不签 CLEAN**）✓、post-source 段（`except Exception` 结算并保留 context）✓、摘要段（`digest_rows`/`capture_digests` 结算并保留 context）✓、**组扫描段**（`scan_group_members` 的普通异常 ⇒ phase `resource-group-scan` + `resource_status="UNKNOWN"`）✓ | admission：`test_a_post_source_read_window_that_closes_keeps_the_outer` ✓、`test_a_digest_row_failure_keeps_the_outer` ✓、`test_a_capture_digest_failure_keeps_the_outer` ✓、`test_a_wait_failure_leaves_the_exit_unknown_and_is_never_waited_twice` ✓、**`test_a_group_scan_failure_keeps_the_outer`（本轮新增）** ✓ |
| 3（P021-02） | D1/D4、018 §4 | runner：`observed_authority`（含 `committed_head`/`committed_action`/`committed_run_id`）✓、**`failed_transaction_observation`**（已证事实 PROVEN ✓、**不可再观察的部分 UNKNOWN** ✓、真实 clearance ✓、异常 phase ✓）、terminal 与 publish **两处异常分支各补一条该笔条目** ✓、**有效准入规则**（持久 READY 时只有“本轮屏障未清理”才降 BLOCKED）✓、`main` 的 `PUBLISHED_WITH_CLIENT_ERROR` ✓ | admission：`test_the_publication_that_committed_and_then_failed_keeps_its_observation` ✓、`test_a_publication_whose_barrier_stayed_held_closes_the_successor` ✓、**`test_a_publication_whose_clearance_could_not_be_observed_closes_the_successor`（本轮新增）** ✓；handoff：`test_a_publication_that_committed_and_then_failed_is_still_admitted` ✓ |
| 5（P021-04） | D3、C-03 | checker：`check_evidence` 的 **runtime 权威门**（`stage.phase=="TOOL_RUNTIME"` 且 `authority_status!="usable"` ⇒ **在读任何 runtime 证据之前**拒绝）✓；`BOOTSTRAP_CODE` 的 slot **不受此门约束** ✓ | handoff：`test_a_runtime_slot_without_an_authority_is_refused_before_its_evidence_is_read` ✓、`test_a_bootstrap_slot_without_an_authority_is_judged_by_its_approved_chain` ✓ |
| 6（P021-05） | D2、FC-02/03、R2-02 | runner：`validate_state_relations` 与 `committed_journal_records` 的**同一权威矩阵** ✓、写入口不推进 ✓；checker：`check_authority_relations` 的**同一矩阵** ✓；runner：`command_status` 读不出时给**准确 UNKNOWN + `AUTHORITY_HISTORY_UNRESOLVED`** ✓ | admission：`test_a_bad_top_level_sequence_is_not_advanced_by_any_entry` ✓、`test_a_lease_of_another_binding_is_not_advanced_by_any_entry` ✓、`test_a_journal_of_another_format_is_not_advanced_by_any_entry` ✓、`test_a_journal_tail_beyond_the_head_is_not_advanced_by_any_entry` ✓ |

⇒ **五个闭环的生产门与消费者映射齐全** ✓；§34 点名的 **18 个用例逐名存在** ✓（本轮逐个核对 ✓）。

### 35.4 本轮补上的三个实现级缺口（**只改** `tests/process/test_delivery_admission.py`）

**（a）P021-08 的组扫描分支** —— 原 finding 的失败分支里明写「**scan_group_members 的非 OSError**
与 `owned.wait` 自身普通异常」，而上一轮只补了 post-source / digest_rows / capture_digests / wait
四段，**组扫描没有直接用例** ⇒ 本轮新增 `test_a_group_scan_failure_keeps_the_outer`：
注入 `scan_group_members` 的**普通异常**（窄方法注入，**不是**把整个 command/evaluation 桩成拒绝）✓、
**命中恰一次** ✓、**owner wait 恰一次** ✓、**已得到的 outer=0 被保留** ✓、
身份事实保留（`recorder_epoch_verified` 仍为真）✓、**资源 UNKNOWN** ✓、
phase `resource-group-scan` / type `RuntimeError` / reason ✓、**非准入** ✓、**无 receipt** ✓、
**后继入口被 `UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY` 真实关闭** ✓、**不起第二个 child** ✓。

**（b）§3 的 clearance UNKNOWN 半边** —— §33.7 第 3 项要求「若 clearance HELD/UNKNOWN，
后继必须关闭」，上一轮**只有 HELD 的直接例** ⇒ 本轮新增
`test_a_publication_whose_clearance_could_not_be_observed_closes_the_successor`：
**真实 commit 完成之后**才把屏障的身份变成**不可观察**（锁条目不再是合法 JSON ⇒
`_read_lock_entry` 只能给出 `unknown`）⇒ 该笔观察条目
**`commit.outcome = PROVEN`** ✓（提交本身由权威的 committed head 证明）✓、
**`clearance = UNKNOWN`** ✓、**`cleanup = UNKNOWN`** ✓（**不伪造 PROVEN，也不伪写成 BLOCKED**）✓、
屏障**留在盘上** ✓、**有效准入降为 BLOCKED / `COMMIT_CLEANUP_BLOCKED`** ✓、
**后继被 `LOCK_HELD_UNRECOGNISED` 真实关闭** ✓、**不起第二个 child** ✓。
（生产侧无须改动：`cleanup_blocked` 收集的是「**不是 RELEASED**」的 clearance ⇒ HELD 与 UNKNOWN 同等对待 ✓。）

**（c）§2 的 BaseException 边界** —— §2 要求「**保留 BaseException 边界**」，
上一轮只有静态声明 ⇒ 本轮新增 `test_a_base_exception_in_the_narrow_layer_is_never_an_ordinary_refusal`：
窄层的 `KeyboardInterrupt` **不被 `except Exception` 吞掉**、**不变成结构化拒绝** ✓
（runner 内**无裸 `except:`**、**无 `except BaseException`** ✓，静态核实 ✓）。

**另：给 §2 的四行矩阵补上「后继入口的真实允许/阻塞」**（本票 §2 明列的逐项断言之一）✓ ——
post-source / digest_rows / capture_digests 三条的后继被 **`ADMISSION_BLOCKED`** 真实关闭 ✓
（终局事实已提交但资格不成立 ⇒ 盘面 `admission=BLOCKED` ⇒ 后继入口据此拒绝 ✓），
wait 那条的后继被 **`UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY`** 真实关闭 ✓
（资源未结算 ⇒ 终局 slot 相位是 `UNKNOWN` ⇒ 后继入口据此拒绝 ✓），
四处都断言**不起第二个 child** ✓ ⇒ **不是**“只证明本次调用被拒” ✓。

**本轮没有改生产**：`tools/run-delivery.py`、`tools/check-delivery-spec.py`、
`tests/process/test_delivery_handoff.py`、`tests/process/fixtures/admission_helper.py`
**四个文件字节未动** ✓ ⇒ §35.3 的生产门复核结论不受本轮改动影响 ✓。

### 35.5 §33.7 逐项的当前状态（代码缺口 vs 运行待验）

| §33.7 原编号 | 项目 | **当前状态** | 本轮变化 |
|---:|---|---|---|
| 1 | P021-06 三类路径/读窗负例 | **实现及直接测试已补，未实测** ✓（§34.2、§35.3） | 复核确认，未改 |
| 2 | P021-08 窄层故障 | **实现及直接测试已补，未实测** ✓（§34.3、§35.4） | **补组扫描分支 + BaseException 边界 + 四行后继断言** ✓ |
| 3 | P021-02 publish 自身的观察条目 | **实现及直接测试已补，未实测** ✓（§34.4、§35.4） | **补 clearance UNKNOWN 半边** ✓ |
| 4 | 真实 021 L1 捕获复验 | **NOT_RUN（执行阶段，本票未授权）** ✓（§34.7） | 无 |
| 5 | P021-04 runtime 缺 authority / bootstrap 无 authority | **实现及直接测试已补，未实测** ✓（§34.5、§35.3） | 复核确认，未改 |
| 6 | P021-05 已拒权威不得被写入口推进 | **实现及直接测试已补，未实测** ✓（§34.6、§35.3） | 复核确认，未改 |
| 7 | 全部新用例未执行 | **NOT_RUN（执行阶段，本票未授权）** ✓（§34.7） | 无 |

**真正的 OPEN（本票授权内无法闭合的）**：**只剩第 4 与第 7 项的执行阶段** ✓ ——
它们**不是代码缺口**，而是**授权未给** ✓ ⇒ 本轮**仍没有把“全闭环”与 OPEN 并列**：
第 1/2/3/5/6 项的**代码缺口已闭合**（实现 + 直接用例 + 静态对照）✓，
**行为仍待 MAIN 的 022 实录** ✓。

### 35.6 本轮计数、摘要、漂移与未执行清单

| 路径 | SHA-256 | 行数 | 用例数 |
|---|---|---:|---|
| `tools/run-delivery.py` | `6f036620ebe825ad9af4d92476c282f660564dfe79c34271c87b84e8e0d3e886` | 4127 | — |
| `tools/check-delivery-spec.py` | `7a2b4a9e4c2398cad2b784069ed06245b8f363b38cf041ab4b76f994a2420021` | 2638 | — |
| `tests/process/test_delivery_admission.py` | `e73dd5c01a5978462535c86d402a9adc76b7efd43310256b1bf7ddab4d6360f9` | 3925 | **124**（94 → 109 → 121 → **124** ✓） |
| `tests/process/test_delivery_handoff.py` | `21e858424f06949f5446c50f652d44f7276a894c0b29cb0ce93e819d0840c8a8` | 2362 | **64**（44 → 58 → 64 ✓，**本轮未动** ✓） |
| `tests/process/fixtures/admission_helper.py` | `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326` | 273 | — |
| `docs/process/proc-0/OWN_L2_REPAIR_REPORT.md` | （本文件；SHA 与行数见**交还消息** ✓） | — | — |
| `docs/process/proc-0/OWN_L2_REPAIR_HANDOVER.md` | `5e9786a9f6df01d56cd1b6812be140bba1c2c532dbdb33cb8401e3a559745f13` | 580 | — |

> **2026-11-28（022 复验后的修正票之后）更新**：上表的 `OWN_L2_REPAIR_HANDOVER.md` 值是**上一轮**的交接件摘要；
> 该交接件此后又被续写 ⇒ **以 §36.6 与交还消息为准** ✓。

- **HEAD**：`d23cd25372a2f00f8ca2c9a1f2c7eceb2097646c`（**未变** ✓）。
- **dirty**：**恰 7 个 modified**，**全部在七条获准路径之内** ✓；**无未跟踪文件** ✓；
  **未做 Git 变更** ✓（未 reset/stash/clean/commit/push ✓）。
- **漂移（实算）**：**652 项 protected_recorded_source 中 651 项逐字节一致** ✓，
  唯一不同的是**获准源之一** `tests/process/fixtures/admission_helper.py` ✓ ⇒ **651 项零漂移** ✓；
  **8 项 protected_inputs 中 6 项与 repair-002 冻结值逐字节一致** ✓，
  另 2 项 `CONTRACT.md`（仓内与 MAIN 根各一份）因 **MAIN 在 `4f73872` 有意冻结 contract rev5**
  而与旧记录不同 —— 两份副本现同为 rev5 的 `98ccfe97…`、与 HEAD `d23cd25` 一致、**工作区未改** ✓
  ⇒ **不是本轮漂移** ✓；按 **CONTRACT.md 第 79 行**，此类**仅文档变更**的保护项应由
  **MAIN 显式逐项裁决**，本轮**未替 MAIN 裁决** ✓（已在交接件中如实标出 ✓）。
  旧捕获、固定 observer、原 recorder **字节未动** ✓。
- **未执行清单（全部 NOT_RUN）**：
  `python3.12 -I -S -B tests/process/test_delivery_admission.py`（B1）、
  `python3.12 -I -S -B tests/process/test_delivery_handoff.py`（B2）、
  `python3.12 -I -S -B tools/check-delivery-spec.py --self-test`（B3）、
  真实 helper、真实 FS 能力、真实进程、服务、产品与 R6 ⇒ **一次都没有跑过** ✓。
- **不签**：L1 / L2 / L3 / L4 **均未签** ✓；**不签任何 PASS** ✓；**不自签独立外审** ✓；
  独立复审 `ctx_d9309bb72ee1` 的 **REQUEST_CHANGES** 裁决**不因本交还而改变** ✓。

### 35.7 本轮静态自审（手段只有静态解析，不执行任何被审代码）

- **AST 解析**：五个文件全部通过 ✓。
- **symtable 全局引用**：五文件 **零未定义全局引用** ✓。
- **`self.<name>` 调用存在性**（自写扫描，含 `self.x =` 赋值与 `unittest.TestCase` 基类）：
  三文件 **零缺失** ✓。
- **用例名保留**：**原 94 与 44 个用例名一条未删** ✓（AST 比对：94 → **124**、44 → **64**，
  缺失清单为空 ✓）；本轮**新增 3 条**（组扫描 / clearance UNKNOWN / BaseException 边界）✓。
- **runner 禁用 API 扫描**：`os.kill(`/`os.killpg(`/`os.fork(`/`os.waitpid(`/`os.waitid(`/`prctl`/
  `import signal`/`signal.signal(`/`os.exec` **全部 absent** ✓ ⇒ 本轮**未新增 signal/reaper** ✓。
- **裸 `except:` 与 `except BaseException`**：runner 内**均为零** ✓ ⇒ BaseException 边界成立 ✓。
- **fixture 触达**：本轮三条新用例都指向**真实生产路径**（真实 `AuthorityLock`、真实 `commit_event`、
  真实 `scan_group_members`、真实 `sha256_file` 层级）✓，**没有 mock 整个 validator** ✓，
  **没有 mock 整个 command** ✓；注入点是**窄方法/窄 I/O** ✓。
- **断言纪律**：拒绝理由一律**精确字符串**（`ADMISSION_BLOCKED`、`UNKNOWN_RESOURCE_HOLDS_RESPONSIBILITY`、
  `LOCK_HELD_UNRECOGNISED`、`STATE_ENTRY_UNRESOLVED`、`RELEASE_STATE_ROOT_NOT_ANCHORED` …）✓，
  **没有** `assertTrue(problems)` 之类的宽松判定 ✓。
- **探针灵敏度**：内容 spy 仍只监测**运行证据分量** ✓（精确路径 + 既定后缀 + 派生子目录）✓，
  允许 release / contract / recorder 源码 pin / 权威 state 与 journal 的读取 ✓；
  absent→present 用例的**正控**（同一份合法权威从一开始就在 ⇒ 可被接受）**保留** ✓。

### 35.8 交还

- **本轮到此停止写入** ✓；**未启动 022** ✓、**未跑任何测试/CLI/自检/helper/FS 能力/服务/产品/R6** ✓、
  **未做任何 Git 变更** ✓。
- **交还判断依据**：**原必需用例已写 + 生产门/消费者映射齐全 + 静态自审通过** ✓；
  **不是**“自称行为通过” ✓ —— **三门一次都没跑过，红绿与退出码未知** ✓。
- **未闭合项**：只有 **§33.7 第 4 与第 7 项**（执行阶段，本票未授权）✓，
  以及 **8 项 protected_inputs 中 2 项 `CONTRACT.md`** 需 **MAIN 显式逐项裁决** ✓。
- 下一票由 **MAIN** 发**全新 022** 顺序验证 ✓；本票**不恢复后台测试**、**不跳 R6** ✓。

## 36. 022 B1 新增测试的有效前置与事实断言修正（2026-11-28）

**授权**：MAIN 的 bootstrap-022 复验票（Task `task_b6240eadc081` / Dispatch `ctx_71397ec69976`）；
W 同一、HEAD 同一、**WRITE_ONLY 仅** `tests/process/test_delivery_admission.py` 与**两份 OWN 报告** ✓；
生产四源、其余文档、旧票、旧捕获、pins **只读** ✓；**不执行测试/CLI/自检/helper/产品/R6** ✓；
**不做 Git** ✓（未 reset/stash/clean/commit/push ✓）。

### 36.1 本轮做了什么（三句话）

1. **022 B1 的 11 段红逐条归因**：4 errors + 7 failures **全部**定位到**新增用例自身的前置或断言**，
   **没有一条指向生产缺陷**（唯一存疑的第 10 条按 §36.5 列为 **OPEN**）✓。
2. **只改测试侧**：修正 CLI 前置（end-write 的必需参数）、修正 run-id 配对、拆分首次运行与后继、
   按真实字段层级断言 phase/结构、给关键 code 断言附上 payload ✓；
   **生产四源字节未动** ✓。
3. **仍然没有执行任何东西**：红绿、计数、退出码**全部未知** ✓ —— **不签任何 PASS** ✓。

### 36.2 逐组：触达、输入契约、字段层级、旧错误为何打红、最终断言

#### 组一：`authority_entry_matrix` 的 CLI 前置必须合法

- **旧错误为何打红**：矩阵调 `end-write` 时**没给 argparse 必需的 `--nonce`/`--generation`** ⇒
  argparse 直接 `usage:` 后 `SystemExit: 2` ⇒ 用例 **ERROR**（不是结构化拒绝，也不触及权威矩阵）✓。
  022 日志第 302/346/390/434 行四处 `SystemExit: 2` 同源 ✓。
- **输入契约（真实生产参数类型）**：`end-write` 的 `--nonce` 是**租约 nonce**
  （生产自己写的是 `"nonce-" + secrets.token_hex(12)`），`--generation` 是 `int` ✓。
  新增 `legal_lease_nonce()` 给出**同形状的 fixture 值**（`"nonce-" + 24 个 hex 字符`），
  **不从被拒 state 取值** ✓（被拒的租约是别人的绑定，借它就是把前置伪造成功）✓；
  generation 取**本 fixture 自己 release 的 generation** ✓。
- **触达**：带合法参数后 `end-write` 进入 `command_end_write` ⇒
  `read_authority_state`（state 形状 ⇒ `STATE_SCHEMA_INVALID` ✓）
  或 `require_binding` 后**无租约** ⇒ **`NO_WRITE_LEASE`** ✓（真实拒绝层，不强求与其它入口同因）✓。
- **最终断言**：矩阵的 code 断言**附 payload** ✓；每入口核 **state/journal 逐字节不变** ✓、
  **Popen 计数不变** ✓、**捕获不消费** ✓、**不留屏障**（本轮新增 `LOCK_FILENAME` 断言）✓。
- **每个入口的真实首达层**（按生产顺序静态核对）：

  | 入口 | state 形状（sequence / lease 绑定） | journal 形状（format / 连续尾行） |
  |---|---|---|
  | `run` | `STATE_SCHEMA_INVALID`（`read_authority_state` → `validate_state`）✓ | `JOURNAL_HISTORY_UNRESOLVED`（`commit_event` → `committed_journal_records`）✓ |
  | `begin-write` | `STATE_SCHEMA_INVALID` ✓ | `JOURNAL_HISTORY_UNRESOLVED` ✓ |
  | `end-write` | `STATE_SCHEMA_INVALID` ✓ | `NO_WRITE_LEASE`（先查租约，journal 未被触及）✓ |
  | `rebind` | `STATE_SCHEMA_INVALID` ✓ | **`REBIND_NOT_A_NEW_RELEASE`**（同代 release 先被自己的规则拒绝）✓ |
  | `request-cancel` | `STATE_SCHEMA_INVALID` ✓ | `JOURNAL_HISTORY_UNRESOLVED` ✓ |

  ⇒ rebind 在 journal 两行改按**它自己的首达层**断言（**不是**把目标错误换成分配错误）✓；
  合法**换代 rebind** 的正控由既有 `test_proc0_16_a_capture_is_never_overwritten_and_rebind_is_exact`
  （generation 2 → `rebind` → code 0、`admission=READY`、历史不覆盖）**继续承担** ✓。

#### 组二：命令与 run-id 分配精确配对

- **旧错误为何打红**：三个单例用 `("direct", "run-b")`，而 fixture 里 **run-b 分配给 `direct-fail`**
  ⇒ `find_allocation` 先失败 ⇒ `CAPTURE_ALLOCATION_NOT_FOUND` ⇒
  **先撞无关早期拒绝，目标矩阵根本没被触达**（022 日志 443/455/525 行）✓。
- **修法**：全部改用 **run-c**（fixture 里真正分配给 `direct` 且**未占用**的 run，capture-c 不存在，
  **不会**先触发 capture 冲突）✓；**没有**改成放宽断言 ✓。
- **触达与最终断言**：`run-c` ⇒ 预检通过 ⇒ 权威事务 ⇒
  state 形状命中 `STATE_SCHEMA_INVALID`、journal 形状命中 `JOURNAL_HISTORY_UNRESOLVED` ✓；
  同三条里的 **status 断言在 022 已经是绿的**（状态侧判定本身正确）✓，本轮只修写入口那一半 ✓。
- **顺带修正的同类前置**：另外两处 `("direct", "run-b")`（`test_a_running_observation…` 的后继、
  `test_a_directory_close…` 的入口循环）同样换成 run-c ⇒ 它们的拒绝理由不再被分配错误掩盖 ✓。

#### 组三：首次运行与后继不新增要分开

- **旧错误为何打红**：`test_a_running_observation_that_fails_once_never_publishes_the_run`
  断言 `self.fake.calls == []`，但**第一个 run 合法启动过一个 child** ⇒ 该断言把自己的首次行为
  掩盖掉了（022 日志 467 行）✓。
- **修法**：**先记录**后继之前的调用数 `started_before`，**后继被拒后断言调用数完全不变**
  （明确仍恰 1 次）✓；**不清空** `fake.calls` ✓；并把后继的拒绝理由精确断言为
  `ADMISSION_BLOCKED`（盘面 `admission=BLOCKED` ⇒ 入口据此拒绝）✓。
- **原断言全部保留**：wait 恰一次 ✓、终局不 PENDING ✓、无 receipt/run-admitted ✓、
  status 与后继真实阻断 ✓、身份与 outer 事实 ✓。

#### 组四：不同 phase 语义按真实字段层级检查

- **publish 观察记录**：顶层 `phase` 是**事务 action** `run-admitted`，
  `failure.phase` 是**故障阶段** `publish` —— 022 日志 504 行红在把二者当同一字面 ✓。
  当时**同时核二者**，并补 `failure.type=RuntimeError`、message 含 `boom` ✓；
  **真实 commit 锚**（event_id/sequence 与 journal 的 `run-admitted` 记录一致、`outcome=PROVEN`、
  `durability=UNKNOWN`）原断言保留 ✓；**不改生产阶段名去迎合过时断言** ✓。
  **更正（023 实测后）**：上一版在此写的 `failure.reason=ORDINARY_PUBLISH_OUTCOME_UNKNOWN`
  **是错的** —— 那是 **payload** 的 `publish_error` 的显式 reason，不是**观察条目**的
  （详见 **§38.2**）✓。
- **wait 错误**：022 日志 495 行红在按**顶层 `phase`** 过滤，而生产的
  `recorder_exit_never_observed` 是**问题类别**、结构化错误在 **`detail`** 里
  （`detail.phase=child-wait`）✓ —— 这是**允许保留的表示**，本票**不扩改生产 schema** ✓。
  现在**先精确选该 problem**，再核 `detail.phase/type/reason/message` 与 `context`
  （`recorder_epoch_verified`、`identity_persist.persisted`）✓；
  **不在序列化字符串里模糊搜索** ✓；wait==1 ✓、outer 未知 null ✓、资源 UNKNOWN ✓、
  无发布 ✓、后继阻断 ✓ 全部不变 ✓。

### 36.3 静态核（不执行任何被审代码）

- **全部 196 处 `self.cli(...)` 调用的 parser 合法性**：按 `build_parser` 的真实
  `add_parser`/`add_argument(required=True)` 抽取每个子命令的**必需参数**，
  逐调用核对 ⇒ **零缺失** ✓（`end-write` 的 `--nonce`/`--generation`、
  `run` 的 `--command-id`/`--run-id`、`request-cancel` 的 `--run-id` 全部给齐 ✓）。
- **全部 (command_id, run_id) 配对**：与 fixture 的 `capture_allocations`
  （`direct/run-a`、`direct-fail/run-b`、`direct/run-c`、`direct-fail/run-d`）核对 ⇒
  **零未分配配对** ✓；`request-cancel` 的 run-id 都真实存在 ✓；
  另有三处**故意**的非法调用（`not-a-command`、`corepack-node`、`signed-shell`，
  各有自己的 release 改写前置）**保持原样** ✓。
- **正常首次路径与故障探针命中**：每条矩阵行都静态核过
  “哪个检查层最先可达” ✓（见 §36.2 的表）；探针命中点与生产 catch 块一一对应 ✓。
- **AST / symtable / `self.<name>`**：五文件 **AST 通过** ✓、**零未定义全局引用** ✓、
  **零缺失 `self.<name>` 调用** ✓；runner 禁用 API 仍**全 absent** ✓。
- **用例名**：**原 94 与 44 个名字一条未删** ✓；admission **124（未新增用例，只加断言与一个 helper）** ✓、
  handoff **64（未动）** ✓。

### 36.4 §33.7 / §34 的状态（本票之后）

| 项 | 状态 |
|---:|---|
| 1（P021-06） | **实现及直接测试已补，未实测** ✓（本轮未改） |
| 2（P021-08） | **实现及直接测试已补，未实测** ✓（本轮未改） |
| 3（P021-02） | **实现及直接测试已补，未实测** ✓（本轮把 phase 层级断言修正到真实字段） |
| 4 | **NOT_RUN（执行阶段）** ✓ |
| 5（P021-04） | **实现及直接测试已补，未实测** ✓（本轮未改） |
| 6（P021-05） | **实现及直接测试已补，未实测** ✓（本轮修了矩阵前置与逐入口首达层） |
| 7 | **NOT_RUN（执行阶段）** ✓ |

⇒ **022 的 11 段红没有被称成“生产通过”** ✓：10 段归因到新增用例自身并已修正，
1 段（组五）**保持 OPEN** ✓。

### 36.5 首次无 authority 的 status 退出码 2：**探针自身的错误已定位并修正**

> **2026-11-28（MAIN 指出直接根因后）更新**：本节原先列为“无法静态定性的 OPEN”；
> **MAIN 已从源码直接指出根因**，本轮据此定位并修正 ⇒ **不再列为生产行为不明的 OPEN**，
> 改为**“探针已修，实际行为待 023”** ✓（详见 **§37**）。

- **现象（022 实录）**：`test_the_release_is_read_exactly_once` 对**首次无 authority** 的项目调 `status`
  ⇒ **code = 2**，而该断言**只捕获退出码**，payload 被用例自己的 `redirect_stdout` 吞掉 ⇒
  **日志里没有拒绝理由** ✓。
- **静态逐层追踪（上一轮做过的）**：
  `load_release`（同 buffer 一次读 ✓）→ `validate_release`（含 `anchored_under(root, state_root)` ✓，
  缺级按“不是链接”容忍 ✓）→ `checked_authority_root`（`anchored_under` 对**不存在的级**返回 True ✓）→
  `classify_authority` ⇒ **`"absent"`** ✓ → `read_authority_state_with_digest` ⇒ **`(None, None)`** ✓ →
  `observe_epoch(None)` ✓、`publication_block(None)` ✓、末尾 absent→present 重核（均 absent ⇒ 不触发）✓
  ⇒ **纯走生产路径的静态读法，该路径应返回 0** ✓。
  ⇒ **漏掉的那一层是探针本身**：`mock.patch.object(Path, "read_bytes", counting_read_bytes)` 把
  **普通函数**放到类属性上 ⇒ `path.read_bytes()` 调用时**第一个实参是被读的 Path**，
  于是回调里的 `self` **不是 TestCase，而是那个 Path** ⇒ `self.release_path` ⇒
  **`AttributeError`** ⇒ 该异常从 `load_release` 里冒出来 ⇒ 被 `main` 的 `except Exception` 兜底 ⇒
  **返回 `EXIT_REJECTED`（2）** ✓ —— 与 022 实录的 code=2 完全吻合 ✓。
- **为什么上一轮没看出来**：只走**生产路径**的静态追踪**看不到探针回调的参数绑定**；
  `main` 的 `except Exception` **同样返回 2** ⇒ 退出码**既可能是 AdmissionError，也可能是被兜底的意外异常** ✓。
- **本票的处理（只在本允许路径）**：**不把 code 0 放宽、不删此例、不靠建一个无关坏状态取成功** ✓；
  改为**给该 code 断言附上 payload**（下一轮会直接打印拒绝理由与 `detail`）✓，
  并补上**合同正控**（缺 authority 时 `state=None`、`state_admission=UNKNOWN`、
  `admission=UNKNOWN`，且 status **不创建** state/journal/锁）✓，
  同时**保留“release 精确读一次”的断言** ✓ —— 这些**全部保留** ✓。
- **本轮（§37）**：**根因修正已落在探针上**（外层捕获 `expected_release_path`、
  回调首参改名 `path_obj`、比较 `str(path_obj)`、调用 `real_read_bytes(path_obj, ...)`）✓；
  **生产四源一字未改** ✓、**status 的容忍规则未改** ✓ ⇒ **不需要新的诊断运行** ✓。
- **状态**：**探针已修，实际行为待 023** ✓ —— **不宣称已经实测验证该归因** ✓
  （022 的原日志没有 payload，本轮也**未执行任何测试**）✓。

### 36.6 本轮计数、摘要、漂移与未执行清单

| 路径 | SHA-256 | 行数 | 用例数 |
|---|---|---:|---|
| `tools/run-delivery.py` | `6f036620ebe825ad9af4d92476c282f660564dfe79c34271c87b84e8e0d3e886` | 4127 | — |
| `tools/check-delivery-spec.py` | `7a2b4a9e4c2398cad2b784069ed06245b8f363b38cf041ab4b76f994a2420021` | 2638 | — |
| `tests/process/test_delivery_admission.py` | `1f79b956e88088efb4b12713d9a916734808c9920e6613d537cdae18d39ef9b0` | 4000 | **124**（未新增用例 ✓） |
| `tests/process/test_delivery_handoff.py` | `21e858424f06949f5446c50f652d44f7276a894c0b29cb0ce93e819d0840c8a8` | 2362 | **64**（未动 ✓） |
| `tests/process/fixtures/admission_helper.py` | `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326` | 273 | — |
| `docs/process/proc-0/OWN_L2_REPAIR_REPORT.md` | （本文件；SHA 见交还消息 ✓） | — | — |
| `docs/process/proc-0/OWN_L2_REPAIR_HANDOVER.md` | （SHA 见交还消息 ✓） | — | — |

- **HEAD**：`d23cd25372a2f00f8ca2c9a1f2c7eceb2097646c`（**未变** ✓）。
- **dirty**：**恰 7 个 modified**，全在七条获准路径内 ✓；**无未跟踪文件** ✓
  （022 的 6 件六件套由 MAIN 的 022 票产出并保留，本票未动 ✓）。
- **漂移**：**生产四源与 helper 字节未动** ✓（SHA 与 §35.6 逐件相同 ✓）；
  **8 项 pins 全符** ✓；旧捕获（018/019/020 的 24 件、021 的 18 件）**原样保留** ✓；
  合同、固定 observer、原 recorder **字节未动** ✓。
- **未执行清单（全部 NOT_RUN）**：
  `python3.12 -I -S -B tests/process/test_delivery_admission.py`（B1）、
  `python3.12 -I -S -B tests/process/test_delivery_handoff.py`（B2）、
  `python3.12 -I -S -B tools/check-delivery-spec.py --self-test`（B3）、
  真实 helper、真实 FS 能力、真实进程、服务、产品与 R6 ⇒ **一次都没有跑过** ✓。
- **不签**：L1 / L2 / L3 / L4 **均未签** ✓；**不签任何 PASS** ✓；**不自签独立外审** ✓；
  **L2 仍是 `REQUEST_CHANGES_PENDING_REVALIDATION`** ✓、**R6 仍 `NOT_RUN`** ✓。

### 36.7 交还

- **本轮到此停止写入** ✓；**未跑任何测试/CLI/自检/helper/FS 能力/服务/产品/R6** ✓；
  **未做任何 Git 变更** ✓；**未复用 022 的捕获名** ✓。
- **交还依据**：**静态核过全部 196 处 CLI 调用的 parser 必需参数与真实分配** ✓、
  **逐入口核过首达检查层** ✓、**按真实字段层级修正断言** ✓、**给关键 code 断言附上 payload** ✓；
  **不是**“自称行为通过” ✓ —— **红绿与退出码仍然未知** ✓。
- **真正的 OPEN**：**组五**（首次无 authority 的 status 退出码 2，拒绝理由待 023 的 payload 定性）✓。
- 下一票由 **MAIN** 发**全新 023** 顺序验证 ✓（不复用 022 ✓）。

## 37. 022 剩余 status 失败的静态直接根因与探针修正（2026-11-28）

**授权**：MAIN 的窄票（Task `task_f16e68d476cf` / Dispatch `ctx_97f413338bda`）——
继续原 WRITE_ONLY：**只改** `tests/process/test_delivery_admission.py` 与**必要两份 OWN 报告** ✓；
**不改四源/合同/旧捕获/票** ✓、**不做 Git** ✓、**不运行任何测试或 CLI** ✓。

### 37.1 根因（MAIN 指出，本轮在源码中逐字核实）

`tests/process/test_delivery_admission.py` 的 `test_the_release_is_read_exactly_once` 里有：

```
    def counting_read_bytes(self, *args, **kwargs):
        if str(self) == str(self.release_path):
            reads.append(str(self))
        return real_read_bytes(self, *args, **kwargs)
```

- `mock.patch.object(Path, "read_bytes", counting_read_bytes)` 把**普通函数**放进类属性 ⇒
  `path.read_bytes()` 调用时**第一个实参就是那个 Path 实例** ⇒
  回调里的 **`self` 是 Path，不是 TestCase** ✓。
- 于是 `self.release_path` ⇒ **`AttributeError`（Path 没有 release_path）** ✓，
  且它在**第一次 `read_bytes`** 就发生 ⇒ 读取计数 `reads` 也会是空的 ✓。
- 该 `AttributeError` 从 `load_release` 里冒出来 ⇒ 被 `main` 的 `except Exception` 兜底 ⇒
  **返回 `EXIT_REJECTED` = 2** ✓ ⇒ **与 022 实录的 code = 2 完全一致** ✓。
- ⇒ **生产侧没有任何缺陷**：`load_release` 的一次读取、`validate_release`、
  `checked_authority_root`、`classify_authority` ⇒ `"absent"`、
  `read_authority_state_with_digest` ⇒ `(None, None)`、`observe_epoch(None)`、
  `publication_block(None)`、末尾 absent→present 重核 —— 这条**合法首次只读调用**本应
  **报告 UNKNOWN 并返回 0** ✓。
- ⇒ **上一轮静态追踪的盲点**：只走**生产路径**，看不到**被 patch 的回调的参数绑定** ✓；
  而 `main` 的 `except Exception` **同样返回 2** ⇒ 退出码**不足以定性** ✓。

### 37.2 本轮修正（只在测试侧）

```
        real_read_bytes = Path.read_bytes
        expected_release_path = self.release_path      # 外层捕获：TestCase 的真实路径
        reads = []

        def counting_read_bytes(path_obj, *args, **kwargs):
            # 被 patch 的回调收到的是被读的路径；它不能借首参的名字取测试用例的属性：
            # 路径本身没有 release。
            if str(path_obj) == str(expected_release_path):
                reads.append(str(path_obj))
            return real_read_bytes(path_obj, *args, **kwargs)
```

- **外层捕获精确路径** ✓、**回调首参改名 `path_obj`** ✓、
  **比较 `str(path_obj)` 与外层路径** ✓、**调用原 `real_read_bytes(path_obj, ...)`** ✓。
- **保留**：读一次断言 ✓、`code == 0` 断言 ✓（**未放宽**）✓、
  首次无权威的 **UNKNOWN 合同正控** ✓、**零写入断言** ✓（不建 state/journal/锁）✓、
  **payload 诊断** ✓（code 断言仍带 payload）✓；**没有删任何要求** ✓。
- **生产四源一字未改** ✓ ⇒ **不需要改 status 的容忍规则** ✓、
  **不需要额外诊断运行** ✓。

### 37.3 同类 fixture 错误的静态排查（避免再提交同类错误）

对三个测试源（admission / handoff / helper）做了**两层静态扫描**：

1. **嵌套回调的首参遮蔽 `self`**：凡是被 patch 到类上或交给库的嵌套函数，其首参若叫 `self`，
   则该名字**不再指向 TestCase** ✓。逐个列出这些回调在体内经由该名字访问的属性，
   与“**只有 TestCase 才有的属性**”求交 ⇒ **修复后交数为 0** ✓。
2. **该名字被当作 Path 用时是否越界**：把这些回调经由首参访问的属性与 `pathlib.Path` 的成员求差 ⇒
   **三文件共 10 个此类回调，全部只用 Path 成员**（`str(self)` 之类）✓，**无越界** ✓。
   （admission 5 个、handoff 5 个：admission 3189/3371/3404/3408 一带的 read 探针与 handoff 182/186/1254/1258/2242/2249 ✓。）

- 扫描器本身**用合成样例自检过**：能同时报出“嵌套函数遮蔽 `self`”与“lambda 遮蔽 `self`”两类 ✓。
- ⇒ **本票修的这一处是唯一的同类错误** ✓；**没有顺手改写其它测试或生产** ✓。

### 37.4 计数、摘要、漂移与未执行清单

| 路径 | SHA-256 | 行数 | 用例数 |
|---|---|---:|---|
| `tools/run-delivery.py` | `6f036620ebe825ad9af4d92476c282f660564dfe79c34271c87b84e8e0d3e886` | 4127 | — |
| `tools/check-delivery-spec.py` | `7a2b4a9e4c2398cad2b784069ed06245b8f363b38cf041ab4b76f994a2420021` | 2638 | — |
| `tests/process/test_delivery_admission.py` | `1f79b956e88088efb4b12713d9a916734808c9920e6613d537cdae18d39ef9b0` | 4000 | **124**（未新增用例 ✓） |
| `tests/process/test_delivery_handoff.py` | `21e858424f06949f5446c50f652d44f7276a894c0b29cb0ce93e819d0840c8a8` | 2362 | **64**（未动 ✓） |
| `tests/process/fixtures/admission_helper.py` | `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326` | 273 | — |
| `docs/process/proc-0/OWN_L2_REPAIR_REPORT.md` | （本文件；SHA 见交还消息 ✓） | — | — |
| `docs/process/proc-0/OWN_L2_REPAIR_HANDOVER.md` | （SHA 见交还消息 ✓） | — | — |

- **HEAD**：`d23cd25372a2f00f8ca2c9a1f2c7eceb2097646c`（**未变** ✓）。
- **dirty**：**恰 7 个 modified**，全在七条获准路径内 ✓；**022 的 6 件六件套原样保留** ✓
  （本票未动 ✓）；旧捕获（018/019/020 的 24 件、021 的 18 件）**原样保留** ✓。
- **漂移**：**生产四源与 helper 字节未动** ✓（SHA 与 §36.6 逐件相同 ✓）；**8 项 pins 全符** ✓；
  合同、固定 observer、原 recorder **字节未动** ✓。
- **用例名**：**原 94 与 44 个名字一条未删** ✓（AST 比对：94 → **124**、44 → **64** ✓）。
- **静态自审**：五文件 **AST 通过** ✓、**symtable 零未定义全局** ✓、**零缺失 `self.<name>` 调用** ✓、
  **196 处 CLI 调用的必需参数与真实分配零问题** ✓、**同类遮蔽错误交数 0** ✓。
- **未执行清单（全部 NOT_RUN）**：
  `python3.12 -I -S -B tests/process/test_delivery_admission.py`（B1）、
  `python3.12 -I -S -B tests/process/test_delivery_handoff.py`（B2）、
  `python3.12 -I -S -B tools/check-delivery-spec.py --self-test`（B3）、
  真实 helper、真实 FS 能力、真实进程、服务、产品与 R6 ⇒ **一次都没有跑过** ✓。
- **不签**：L1 / L2 / L3 / L4 **均未签** ✓；**不签任何 PASS** ✓；**不自签独立外审** ✓；
  **不冒称已实测验证该归因** ✓（022 原日志无 payload、本轮未执行）✓。

### 37.5 交还

- **本轮到此停止写入** ✓；**未跑任何测试/CLI** ✓；**未做任何 Git 变更** ✓。
- **本例状态**：**探针已修，实际行为待 023** ✓ —— 不再是“生产行为无法静态定性”的 OPEN ✓。
- 下一票由 **MAIN** 发**全新 023** 顺序验证 ✓（不复用 022 ✓）。

## 38. 023 唯一失败的两个错误记录语义（2026-11-28）

**授权**：MAIN 的窄票（Task `task_5ecba0eb22f2` / Dispatch `ctx_096911fdbf3d`）——
继续原 WRITE_ONLY：**只改** `tests/process/test_delivery_admission.py` 与**必要两份 OWN 报告** ✓；
四源/合同/pins/observer/recorder/旧证据**只读** ✓、**不做 Git** ✓、
**不运行测试/CLI/自检/helper/产品/R6** ✓。

### 38.1 023 的实录（已核，本轮未重跑）

- B1：observer 外码 **2**、inner exit **1**、recorder wait **1**、`resource_status` **CLEAN**、
  `identity_error` null、epoch pid/pgid/sid 均 994963、
  cleanup kind `MAIN_bootstrap_wait_and_owned_group_observation` 且 pgid==epoch.pid、
  `source_changed`/`source_added` 空、**source_pre==source_post（656）**、
  **protected_pre==protected_post（8）** ✓；`metadata_ok=false` 的唯一原因是 inner exit 1 ≠ 期望 0 ✓。
- B1 日志：**Ran 124 tests / FAILED (failures=1)** ⇒ **123 通过 / 1 failure / 0 errors** ✓
  （022 为 113/7/4 ⇒ **11 段红已消解 10 段**）✓；end-write 的 argparse usage 噪声**已消失** ✓
  （残留 3 段 usage 来自“调用者不得注入 shell/argv/cwd”那条**有意为之且通过**的用例 ✓）。
- **B2/B3 按 failure_policy 的“非零即停”未执行** ✓；023 原件与 022 原件、018–022 旧捕获**全部原样保留** ✓。

### 38.2 唯一失败的根因：**两个错误记录被我混同**

- 023 唯一失败：`test_the_publication_that_committed_and_then_failed_keeps_its_observation`
  第 3478 行 ⇒ `AssertionError: 'ORDINARY_PUBLISH_FAILED' != 'ORDINARY_PUBLISH_OUTCOME_UNKNOWN'` ✓。
- **生产侧两条记录本就不同**（`tools/run-delivery.py`）：

  | 记录 | 构造处 | reason |
  |---|---|---|
  | **观察条目** `commit_observation` 里的 `failure` | `failed_transaction_observation` → `ordinary_failure(failure_phase, error)`（**不传显式 reason**）⇒ 落到 `ordinary_failure` 的兜底 `"ORDINARY_" + phase + "_FAILED"` | **`ORDINARY_PUBLISH_FAILED`** |
  | **payload** 的 `publish_error` | publish 分支的 `except Exception` → `ordinary_failure("publish", error, reason="ORDINARY_PUBLISH_OUTCOME_UNKNOWN")` | **`ORDINARY_PUBLISH_OUTCOME_UNKNOWN`** |

  ⇒ 前者是**事务的故障记录**（阶段名派生的默认 reason），
  后者是**调用者看到的事务结果不确定诊断**（显式 reason）✓；
  **二者不是同一件事，不得混同** ✓ ⇒ **生产原因码不改** ✓。
- **我的错**：§36 的组四把 **payload** 的显式 reason 写成了**观察条目**的 reason ⇒ 该断言必然红 ✓。

### 38.3 本轮修正（只在测试侧）

- `entry["failure"]["reason"]` ⇒ 精确 **`ORDINARY_PUBLISH_FAILED`** ✓；
- **另显式核** `payload["publish_error"]["reason"]` ⇒ 精确 **`ORDINARY_PUBLISH_OUTCOME_UNKNOWN`** ✓
  —— **不是删掉不匹配的断言，而是把两条记录各自钉在自己的字面上** ✓；
- **两处**的 `phase`（观察条目顶层 `phase="run-admitted"`、两处 `failure.phase="publish"`）、
  `type`（两处 `RuntimeError`）、`message`（两处含 `boom`）**都精确核** ✓；
- **事务 action**：`entry["phase"] == "run-admitted"` ✓、`observed["committed_action"] == "run-admitted"` ✓；
- **真实 commit 锚**：条目侧 `commit.event_id/sequence` 与 journal 的 `run-admitted` 记录一致 ✓、
  `outcome=PROVEN` ✓、`durability=UNKNOWN` ✓；**payload 侧**补
  `payload["admitted_event_id"]/["admitted_sequence"]` 与该记录一致 ✓、
  `observed["committed_run_id"] == "run-a"` ✓；
- **两处** `clearance` 都是 `RELEASED` ✓（条目侧与 payload 侧各一）✓；
- **重复的 `type` 断言已清理** ✓（保留一处，语义不变 ✓）；
- **原要求全部保留**：盘面事实（`admission=READY`、`state_admission=READY`、
  `status=PUBLISHED_WITH_CLIENT_ERROR`、`admitted` 为假、`state["slot"]["publication"]="COMMITTED"`）✓、
  **真实 clearance** ✓、**payload 已提交事实** ✓、**屏障已释放** ✓、
  **后继 status**（下一条 status code 0 且 `admission=READY`）✓ ✓。

### 38.4 该例后半段“尚未实测”的断言与其生产字段（静态逐条核对）

| 断言 | 对应生产字段 | 静态结论 |
|---|---|---|
| `code == 2` | `main`：run 未准入 ⇒ `EXIT_REJECTED`（2） | ✓ |
| `published` 恰 1 条 `run-admitted` | `commit_event(..., "run-admitted", ...)` 真提交后才抛错 | ✓ |
| `entries` 恰 1 条（顶层 `phase=="run-admitted"`） | `failed_transaction_observation` 的 `observation["phase"] = action` | ✓ |
| `commit.outcome/event_id/sequence/replacement/durability` | 权威 committed head 证明 ⇒ PROVEN/head 的 id 与 sequence/REPLACED/`durability` 事后不可再观察 ⇒ UNKNOWN | ✓ |
| `clearance=RELEASED`、`cleanup=COMPLETE` | publish 锁退出后 `_release_own_lock` ⇒ RELEASED；`_clearance_fact` ⇒ COMPLETE | ✓ |
| `entry["phase"]="run-admitted"`、`failure.phase="publish"` | action 与 failure_phase 两个不同实参 | ✓ |
| `failure.type="RuntimeError"`、`message` 含 `boom` | `ordinary_failure` 的 type/message | ✓ |
| `failure.reason="ORDINARY_PUBLISH_FAILED"` | 未传显式 reason ⇒ 阶段名兜底 | ✓（**本轮修的就是这条**） |
| `publish_error.reason="ORDINARY_PUBLISH_OUTCOME_UNKNOWN"` | publish 分支的显式 reason | ✓ |
| `publish_error.clearance="RELEASED"` | `publish_error["clearance"] = publish_lock.clearance` | ✓ |
| `admitted_event_id/admitted_sequence` | 观察证明已提交 ⇒ 取 observed head | ✓ |
| `observed.committed_action/committed_run_id` | `observed_authority` 读 journal 的同 head 记录 | ✓ |
| `payload.admission/state_admission="READY"`、`admitted` 假、`status="PUBLISHED_WITH_CLIENT_ERROR"` | 有效准入规则 + `main` 的状态分支 | ✓ |
| 屏障文件不在 | publish 锁已 unlink | ✓ |
| `state.admission="READY"`、`slot.publication="COMMITTED"` | 真实提交落盘 | ✓ |
| 下一 status code 0 且 READY | 状态可读、journal 可证、无 pending_audit | ✓ |

⇒ **同族另外两条**（`…barrier_stayed_held…` 与 `…clearance_could_not_be_observed…`）在 023 **已经实测通过** ✓，
且**都不断言 `failure.reason`** ⇒ **本例是唯一的同类字面错误** ✓。
⇒ **这是静态核对，不是行为通过**：本轮**未执行任何测试** ✓，两组（124/64）**都未对新字节通过** ✓。

### 38.5 计数、摘要、漂移与未执行清单

| 路径 | SHA-256 | 行数 | 用例数 |
|---|---|---:|---|
| `tools/run-delivery.py` | `6f036620ebe825ad9af4d92476c282f660564dfe79c34271c87b84e8e0d3e886` | 4127 | — |
| `tools/check-delivery-spec.py` | `7a2b4a9e4c2398cad2b784069ed06245b8f363b38cf041ab4b76f994a2420021` | 2638 | — |
| `tests/process/test_delivery_admission.py` | `62d30cc891f54a05f0b987caa184cb2c73c37bcb46b05f3cda9526068fb9ff5a` | 4017 | **124**（未新增用例 ✓） |
| `tests/process/test_delivery_handoff.py` | `21e858424f06949f5446c50f652d44f7276a894c0b29cb0ce93e819d0840c8a8` | 2362 | **64**（未动 ✓） |
| `tests/process/fixtures/admission_helper.py` | `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326` | 273 | — |
| `docs/process/proc-0/OWN_L2_REPAIR_REPORT.md` | （本文件；SHA 见交还消息 ✓） | — | — |
| `docs/process/proc-0/OWN_L2_REPAIR_HANDOVER.md` | （SHA 见交还消息 ✓） | — | — |

- **HEAD**：`d23cd25372a2f00f8ca2c9a1f2c7eceb2097646c`（**未变** ✓）。
- **dirty**：**恰 7 个 modified**，全在七条获准路径内 ✓；**untracked 12 件** = 022 六件 + 023 六件
  （023 的六件由 MAIN 的 023 票产出，本票**未动** ✓）。
- **漂移**：**四源与 helper 字节未动** ✓（SHA 与 §37.4 逐件相同 ✓）；**8 项 pins 全符** ✓；
  旧捕获 018(6)、019(6)、020(12)、021(18)、022(6) **原样保留** ✓；
  合同、固定 observer、原 recorder **字节未动** ✓。
- **用例名**：**原 94 与 44 个名字一条未删** ✓（AST 比对 94 → **124**、44 → **64** ✓）。
- **静态自审**：五文件 **AST 通过** ✓、**symtable 零未定义全局** ✓、**零缺失 `self.<name>` 调用** ✓、
  **196 处 CLI 调用零问题** ✓、**遮蔽型回调交数 0** ✓。
- **未执行清单（全部 NOT_RUN）**：B1、B2、B3 三门、真实 helper、真实 FS 能力、真实进程、
  服务、产品与 R6 ⇒ **本轮一次都没有跑过** ✓ ⇒ **两组（124/64）都未对新字节通过** ✓。
- **不签**：L1 / L2 / L3 / L4 **均未签** ✓；**不签任何 PASS** ✓；**不自签独立外审** ✓；
  **L2 仍 `REQUEST_CHANGES_PENDING_REVALIDATION`** ✓、**R6 仍 `NOT_RUN`** ✓。

### 38.6 交还

- **本轮到此停止写入** ✓；**未跑任何测试/CLI** ✓；**未做任何 Git 变更** ✓；**未重跑 023** ✓。
- **交还依据**：**把两条错误记录各自钉在自己的字面上** ✓ +
  **该例后半段尚未实测的断言与生产字段逐条静态核对** ✓ ⇒ **不是**“自称行为通过” ✓。
- 下一票由 **MAIN** 发**全新 024** 三门顺序验证 ✓（不复用 023 ✓）。

## 39. 024 三项交还测试/自检前置修正（2026-11-28）

**授权**：MAIN 的窄票（Task `task_012398b8c0bf` / Dispatch `ctx_d9d0c161d093`）——
WRITE_ONLY：允许 `tests/process/test_delivery_handoff.py`、
`tools/check-delivery-spec.py` 的**合成 fixture / self_test 代码段** 与**两份 OWN 报告** ✓；
**checker 的实际 check/consumer 函数、runner、admission 测试、helper 只读** ✓；
合同/pins/原 recorder/observer/票/证据不改 ✓；**不跑测试/CLI/自检/helper/R6、不做 Git/清理/重置** ✓。

### 39.1 024 的实录（已核，本轮未重跑）

- B1：**observer 外码 0、inner exit 0、wait 0、CLEAN、`metadata_ok=true`**、
  `identity_error` null、epoch pid/pgid/sid 均 1006317、
  cleanup kind 与 pgid==epoch.pid、`source_pre==source_post`（656）、
  `protected_pre==protected_post`（8）、`source_changed`/`source_added` 空 ✓；
  日志 **“Ran 124 tests in 20.129s / OK”** ⇒ **124/124 全绿** ✓。
- B2：**observer 外码 2、inner exit 1、wait 1、CLEAN、`metadata_ok=false`**（唯一原因是 inner exit 1≠期望 0）、
  epoch 1006751、**656/656 与 8/8 不漂移** ✓；日志 **“Ran 64 tests in 19.778s / FAILED (failures=3)”**
  = 61 通过 / 3 failures / 0 errors ✓。
- **B3 按 failure_policy 的“非零即停”未执行** ✓；024/023/022 的原件与 018–022 旧捕获**全部原样保留** ✓。

### 39.2 组一：坏 authority 例按最先实际不变量精确拒绝

- **旧错误为何打红**：`test_a_broken_authority_is_refused_and_never_raises` 对
  “只改 `committed_head`、不改顶层 `sequence`/`event_id`”的两种形状断言 `REJECTED_JOURNAL_BROKEN`，
  而 checker 的 `committed_history` **先跑 `check_authority_relations(state)` 再读 journal**
  ⇒ **state 自身一致性先被违反** ⇒ 先报
  **“REJECTED_UNSTABLE_AUTHORITY: the committed state does not agree with the committed head”**
  ⇒ 那句 journal 诊断对这两种形状**不可达** ✓。
- **修法（只在本允许路径）**：两种形状各自**显式映射到真实首达层**
  （`REJECTED_UNSTABLE_AUTHORITY` + “the committed state does not agree with the committed head”）✓，
  并**保留**“不抛异常 / 有拒绝 / 原状态不推进”（新增 state 字节比对 ✓）。
- **另立真正 journal 断链的独立形状**：**state 自身一致、但 journal 不到 head**
  （把 journal 的最后一条记录去掉）⇒ 命中
  **“REJECTED_JOURNAL_BROKEN: the journal does not reach the committed head”** ✓
  ⇒ **两类断链各有自己的 fixture 与自己的精确诊断** ✓，
  **没有**把 `REJECTED_JOURNAL_BROKEN` 放宽成任意拒绝 ✓，**也没有**放宽成“接受” ✓。

### 39.3 组二：已提交后客户端失败例必须完整交必需 slot

- **旧错误为何打红**：`test_a_publication_that_committed_and_then_failed_is_still_admitted`
  调 `build_final`（它声明 **L3_SUCCESS 与 L3_EXPECTED_FAILURE 两个必需 slot**），
  却**只提交成功槽** ⇒ checker 如实报
  **“REJECTED_MISSING_REQUIRED_EVIDENCE: PROC0-13 has no evidence for slot L3_EXPECTED_FAILURE”** ✓。
- **修法**：**复用完整 two-run 构建** ⇒ 第二个必需 slot 由**注入结束后**的
  **正常 mock producer run**（`helper1` / `chain-run-fail`）产出 ⇒
  **没有删除合同必需槽位、没有为本例放宽 `required_evidence`** ✓；
  **注入只作用于目标 publish 一次**（`with mock.patch.object(runner, "commit_event", …)` 包住**第一个** run）✓，
  **注入结束必须恢复正常** ⇒ 第二个 run **未被同一故障打红**（断言它 `admitted`）✓。
- **各自绑定**：两个 slot 的身份、capture、receipt 与终局事件**各属各的 run** ✓；
  **后续 head 推进后旧成功 run 仍可消费** ⇒ checker 的正控 `problems == []` 覆盖了这一点 ✓；
  原断言（真实已提交 / `admission=READY` / 客户端错误 / 后继 checker 可用）**全部保留** ✓。

### 39.4 组三：`assertion_not_reached_in_log` 的负例须到达目标断言

- **旧错误为何打红**（024 唯一失败，**生产侧**）：自检负例只改了 log 与 result.json 的 `log_sha256`，
  **sidecar 的 `capture_digests` 没随实际字节一致** ⇒ **sidecar 绑定门先触发**
  （“the sidecar is not bound to the actual bytes of the original pieces”）⇒
  期望的 “does not contain the required assertion” **不可达** ✓。
- **修法（只改合成 fixture）**：新增**一个** fixture 内重算函数 `rebind_runtime_capture(basename, run_id)`：
  按 checker 的读序把**实际六件摘要 → sidecar 及其摘要 → credential 及其摘要 → receipt 及其摘要 →
  对应 terminal/admitted 声明**逐层重绑 ✓ ⇒ **唯一语义错误就是目标断言缺失** ✓。
  - **原负例名称与精确目标保留** ✓（“does not contain the required assertion” ✓，**没有**改成摘要失败 ✓）。
  - **注释写明**：这是**为保持上层有效前置的合成构造**，**不是**其他单字段攻击的测试 ✓。
  - **只被两个负例显式调用**（`assertion_not_reached_in_log` 与 `credential_cleanup_source_differs`）✓，
    **不全局自动修复任何 mutation** ⇒ 独立的摘要不匹配负例（如
    `receipt_does_not_bind_the_credential`）**继续按自己的理由被拒** ✓。
  - **正控成立**：每个负例结束后 `restore()` 复原 ⇒ 原合成 fixture 的正控仍可被接受 ✓。
  - **不改 runtime 实际校验器** ✓（只改 `self_test` 内的合成代码段 ✓）⇒
    **真实 producer 仍不能发布不合格日志** ✓。

### 39.5 组四：同批 self_test 全部 label 的静态可达性

**执行史**：024 的 self_test 在**第 20 个 label**（`assertion_not_reached_in_log`）停住 ⇒
**前 19 个 label 已实测执行并通过** ✓，**后 10 个 label 从未执行** ⇒ 本轮逐个静态核对 ✓。

| # | label | 变异 | 最先触达的检查 | 期望诊断 | 状态 |
|---:|---|---|---|---|---|
| 1 | missing_l1_direct | packet 少 L1 行 | packet 的必需证据 | REJECTED_MISSING_REQUIRED_EVIDENCE | 024 已执行 ✓ |
| 2 | missing_l3_success | 同上 | 同上 | 同上 | ✓ |
| 3 | missing_l3_expected_failure | 同上 | 同上 | 同上 | ✓ |
| 4 | empty_evidence | evidence 数组为空 | packet 的证据形状 | "no evidence array" | ✓ |
| 5 | partial_status | packet 状态 | packet 状态 | "packet status is" | ✓ |
| 6 | replaced_release_reference | packet 引用别的 release | 外部信任根 | REJECTED_PACKET_RELEASE_REPLACED | ✓ |
| 7 | missing_contract_binding | packet 少 contract | packet 的合同 | "no contract binding" | ✓ |
| 8 | trimmed_source_inventory | packet 少 source | packet 的 source | "source inventory differs" | ✓ |
| 9 | trimmed_case_inventory | packet 少 case | packet 的 cases | "required cases differ" | ✓ |
| 10 | stage_alias_swapped | L1 行的 alias | `slot_matches`（比 alias） | SLOT_BINDING_MISMATCH | ✓ |
| 11 | unapproved_same_source_stage | L3 行的 stage 块 | `check_stage_release` | UNAPPROVED_STAGE_RELEASE | ✓ |
| 12 | wrong_evidence_level | L3 行的 level | `slot_matches` | SLOT_BINDING_MISMATCH | ✓ |
| 13 | capture_from_another_case | L1 行的 capture | `slot_matches` | SLOT_BINDING_MISMATCH | ✓ |
| 14 | external_sidecar_path | L1 行的 sidecar 路径 | 派生路径 | "not the derived location" | ✓ |
| 15 | external_capture_path | L1 行的 capture 路径 | 派生路径 | "not the derived location" | ✓ |
| 16 | credential_references_another_credential | 失败行的 failure artefact | 派生路径 | "not the derived location" | ✓ |
| 17 | sidecar_is_not_an_object | bootstrap sidecar → `[]` | `check_sidecar` | "not a JSON object" | ✓（bootstrap 槽无上层摘要绑定） |
| 18 | credential_is_not_an_object | 失败 credential → `[]` | `read_run_credential` | "not a JSON object" | ✓ |
| 19 | sidecar_inner_differs_from_originals | bootstrap sidecar 的 exit | `check_sidecar` | "sidecar" | ✓ |
| 20 | assertion_not_in_log | 失败 log 失去断言 | `check_failure_artifact`（**重绑后**） | "does not contain the required assertion" | **本轮修（重绑）** ✓ |
| 21 | terminal_receipt_missing | 删掉成功 receipt | `check_terminal_receipt`（文件缺失先判） | "terminal receipt is missing" | ✓（024 未执行，静态可达） |
| 22 | receipt_names_an_uncommitted_event | receipt 的 event_id | `check_terminal_receipt`（事件查找） | "no committed authority event" | ✓ |
| 23 | credential_cleanup_source_differs | 失败 credential 的 cleanup pgid | `check_failure_artifact`（**重绑后**） | "cleanup source differs from the sidecar" | **本轮修（重绑）** ✓ |
| 24 | sidecar_formats_are_not_interchangeable | bootstrap sidecar 的 format | `check_sidecar` | "unsupported BOOTSTRAP_CODE format" | ✓ |
| 25 | run_credential_is_missing | 删掉成功 credential | `read_run_credential` | "run credential is missing" | ✓ |
| 26 | receipt_does_not_bind_the_credential | receipt 的 credential 摘要 | `check_terminal_receipt` | "does not bind the credential" | ✓ |
| 27 | sidecar_does_not_certify_the_metadata | 成功 sidecar 的 metadata_ok | `check_sidecar` | "does not certify the metadata" | ✓ |
| 28 | terminal_event_does_not_certify_the_metadata | journal 的 terminal detail | `check_terminal_receipt` | "the committed terminal event does not certify the metadata" | ✓ |
| 29 | the_committed_head_names_no_event | state 的 head event_id（**与 state 的 event_id 一并**） | `committed_history` 的 head 检查 | "the committed head names no event" | **本轮修（state 的 event_id 一并置空）** ✓ |
| 30 | a_broken_journal_line_is_not_skipped | journal 追加坏行 | `read_journal_events` | REJECTED_JOURNAL_BROKEN | ✓ |

⇒ **30 个 label 一个未删、一个未 skip、一个未降成任意 problems** ✓；**原顺序保留** ✓（AST 比对）✓；
**只有 3 个曾不可达，已修** ✓；其余 27 个**可达**（19 个已实测、8 个静态可达）✓。

### 39.6 计数、摘要、漂移与未执行清单

| 路径 | SHA-256 | 行数 | 用例数 |
|---|---|---:|---|
| `tools/run-delivery.py` | `6f036620ebe825ad9af4d92476c282f660564dfe79c34271c87b84e8e0d3e886` | 4127 | — |
| `tools/check-delivery-spec.py` | `48a51a106dcaa9b0dd3ddba078ec6ac0398fb4caaa4f16ffca331135691e9483` | 2711 | — |
| `tests/process/test_delivery_admission.py` | `62d30cc891f54a05f0b987caa184cb2c73c37bcb46b05f3cda9526068fb9ff5a` | 4017 | **124**（未动 ✓） |
| `tests/process/test_delivery_handoff.py` | `6cecbf838a822809ccb74a7c167ff18b1331143653da1ec28665ab8f03f78852` | 2406 | **64**（未新增 ✓） |
| `tests/process/fixtures/admission_helper.py` | `292d861548c6e1ada009e98642e6b28107ad9abbcd08f204dec3a0ec140da326` | 273 | — |
| `docs/process/proc-0/OWN_L2_REPAIR_REPORT.md` | （本文件；SHA 见交还消息 ✓） | — | — |
| `docs/process/proc-0/OWN_L2_REPAIR_HANDOVER.md` | （SHA 见交还消息 ✓） | — | — |

- **HEAD**：`d23cd25372a2f00f8ca2c9a1f2c7eceb2097646c`（**未变** ✓）。
- **dirty**：**恰 7 个 modified**，全在获准路径内 ✓；untracked 24 件 = 022 六件 + 023 六件 + 024 两组六件 ✓
  （本轮**未动** ✓）。
- **漂移**：**8 项 pins 全符** ✓；旧捕获 018(6)/019(6)/020(12)/021(18)/022(6)/023(6) **原样保留** ✓；
  合同、固定 observer、原 recorder **字节未动** ✓；
  **admission 测试与 helper 字节未动** ✓（SHA 与 §38.5 相同 ✓）。
- **用例名**：**原 94 与 44 个名字一条未删** ✓（AST 比对：94 → **124**、44 → **64** ✓）；
  **self_test 的 30 个 label 一条未删、顺序不变** ✓。
- **静态自审**：五文件 **AST 通过** ✓、**symtable 零未定义全局** ✓、**零缺失 `self.<name>` 调用** ✓、
  **196 处 CLI 调用零问题** ✓、**遮蔽型回调交数 0** ✓。
- **未执行清单（全部 NOT_RUN）**：B1、B2、B3 三门、真实 helper、真实 FS 能力、真实进程、
  服务、产品与 R6 ⇒ **本轮一次都没有跑过** ✓ ⇒ **两组（124/64）都未对新字节通过** ✓。
- **不签**：L1 / L2 / L3 / L4 **均未签** ✓；**不签任何 PASS** ✓；**不自签独立外审** ✓；
  **L2 仍 `REQUEST_CHANGES_PENDING_REVALIDATION`** ✓、**R6 仍 `NOT_RUN`** ✓。

### 39.7 交还

- **本轮到此停止写入** ✓；**未跑任何测试/CLI** ✓；**未做任何 Git 变更** ✓；**未重跑 024** ✓。
- **交还依据**：三组前置与事实断言**逐项对齐真实生产字段** ✓ +
  **30 个 self_test label 的静态可达性表** ✓ ⇒ **不是**“自称行为通过” ✓。
- **合成前置未受冻结合同限制**：本轮的重绑只发生在**合成 fixture 内部**，
  **不改变合同、不改变 runtime 校验器、不放宽任何拒绝** ✓ ⇒ **无需改合同** ✓。
- 下一票由 **MAIN** 发**全新 025** 三门顺序验证 ✓（不复用 024 ✓）。







