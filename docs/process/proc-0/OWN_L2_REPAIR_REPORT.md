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

**这一版一次都没有被运行过**；红绿只能由 MAIN 的全新 bootstrap-008 实录给出。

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

**这一版一次都没有被运行过**；红绿只能由 MAIN 的全新 bootstrap-008 实录给出。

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

**这一版一次都没有被运行过**；红绿只能由 MAIN 的全新 bootstrap-008 实录给出。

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

**这一版一次都没有被运行过**；红绿只能由 MAIN 的全新 bootstrap-008 实录给出。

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
