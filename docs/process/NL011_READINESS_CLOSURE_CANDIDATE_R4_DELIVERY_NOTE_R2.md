# NL-011 R4 候选交付说明 R2（包外）

对象：`docs/process/NL011_READINESS_CLOSURE_CANDIDATE_R4/`（既有 R4 候选的**加法式**第二轮修复）
作者：ClaudeCode worker（Orca Task `task_4040a73ffc6c` / Dispatch `ctx_b911750abccf`）
第一轮作者：ClaudeCode worker（Orca Task `task_5eac7e41b83f` / Dispatch `ctx_fffb3f6409e3`）
日期：2026-12-13（UTC）
结论：**NOT READY / NOT PASS / candidate for MAIN review**（H5 仍 NO-GO / NOT_RUN / 未授权；本候选尚未冻结、尚未被未参与者独审）

本说明在**候选包之外**，用于交付 MAIN。它记录第二轮定点修复的机制、精确摘要、
命令与退出码，并**明示**最终冻结模式报告的 25 处“已声明取代”漂移。
`R1` 说明（`NL011_READINESS_CLOSURE_CANDIDATE_R4_DELIVERY_NOTE_R1.md`）**原样保留未改**，
本 `R2` 说明取代它的“最终摘要”一节；`R1` 中的历史捕获表仍然成立。

包内 `00_EXECUTION_SUMMARY.md` 是执行摘要，`05_R4_FIX_REPORT.md` 是修复报告（新增 §7），
`SUPERSEDED_CAPTURES.json` 是取代声明。

---

## 1. MAIN 指出的失败是什么

协调者在第一轮封存之后就地更正了 `00_EXECUTION_SUMMARY.md`
（2026-12-13 15:48:28，SHA-256 `6dc2a464…`，12213 字节）。该摘要是第一轮三条捕获
（`R4-04_regression_m01`、`R4-08_integrity_strict`、`R4-09_integrity_frozen`）的
**已校验输入**，因此这三条捕获记录的是更正**之前**的字节
（`6f393de2…`，12259 字节）。锚点在 15:48:43 随更正一起重生成过，
于是 `verify_candidate_integrity.py --mode frozen` 的捕获漂移检查报出**恰好 3 条**问题。

这不是“捕获被改写”，而是**捕获变陈旧**：证据本身没有被动过，是它所证明的东西变了。

## 2. 本轮采取的机制：加法式取代（不重写旧捕获）

三条路可选：

| 方案 | 后果 | 取舍 |
|---|---|---|
| 改写旧捕获 | 证据被回填，`meta.json` 与 `.stdout` 的时间戳/摘要不再自洽 | **否决**：改写捕获等于伪造证据 |
| 删除旧捕获后重捕 | 历史消失，无法追溯“第一轮当时证明了什么” | **否决**：违反“不得删除旧捕获/历史” |
| **保留旧字节 + 声明取代 + 新号重捕** | 需要新增声明与校验规则 | **采用** |

采用的机制（规则实现集中在 `tools/supersession.py`，冻结校验器与命令绑定校验器共用）：

* `SUPERSEDED_CAPTURES.json` 逐条声明：被取代的捕获标签、取代它的新标签、原因，
  以及每个受影响文件的 `sha256_before` / `bytes_before` / `sha256_after` / `bytes_after` /
  `preimage_path`；
* “之前”的字节**逐字节保存在包内** `evidence/superseded/`（12 个前像文件），
  声明里的 `sha256_before` 必须等于**旧捕获自己记录的摘要**，也必须等于**前像文件的摘要**；
* 新捕获以新命令号重跑**同一条命令**（`--skip-label` 不属于命令身份的一部分），
  并在 `meta.json` 的 `supersedes` 字段声明它取代谁；
* 校验规则 R-S1…R-S7（声明格式/包名、被取代者与取代者存在、命令同一、前后摘要自洽、
  前像存在且持有旧字节、取代者证明当前字节、双向一致）。任一条不满足，该漂移**不被解释**，
  冻结模式照样失败。

**旧捕获一个字节都没有改**：第一轮九条捕获的四件套在本次修复后仍与 `R1` 记录的摘要完全一致。

## 3. 取代映射（6 条）

| 被取代 | 取代者 | 变更文件数 |
|---|---|---|
| `R4-01_integrity_modes` | `R4-10_integrity_modes` | 2 |
| `R4-04_regression_m01` | `R4-11_regression_m01` | 1 |
| `R4-06_regression_m04` | `R4-12_regression_m04` | 2 |
| `R4-07_command_binding` | `R4-13_command_binding` | 1 |
| `R4-08_integrity_strict` | `R4-14_integrity_strict` | 11 |
| `R4-09_integrity_frozen` | `R4-15_integrity_frozen` | 11 |

合计 **6 条被取代捕获 / 28 处声明变更 / 1 个附加前像**（协调者的中间版本）。
声明文件：`SUPERSEDED_CAPTURES.json`，SHA-256 `6f9cdf2ec60c11600fd34cf6429027f2300648f61e83371d6695a9f148d4f5ef`。

### 前像（包内保留的“之前”字节，12 个）

| 文件 | SHA-256 | 字节 |
|---|---|---|
| `evidence/superseded/00_EXECUTION_SUMMARY.md` | `6f393de2c10d1854e2623898d79f77a952902ef3f34121758e97eb6f7d197f44` | 12259 |
| `evidence/superseded/00_EXECUTION_SUMMARY.coordinator-correction.md` | `6dc2a4647fcd08de2eea52b020a590391112f194fb7d2bf027ac56103a946dd3` | 12213 |
| `evidence/superseded/05_R4_FIX_REPORT.md` | `2fcabb753e7febf0f9f7be4b350a990eb07f8249d72ac68137fa0084dde0bb42` | 14357 |
| `evidence/superseded/PINNED_INPUTS.json` | `3ccf093c0a1560026a98712838f1a0a1eacf1c9eee68d31b6722d8e84715fe2f` | 7211 |
| `evidence/superseded/FREEZE_STATE.json` | `8a51ff1f20daf21845c26f8ab0cce9b1e3f7faf40327de9eeb90bb67e5243afd` | 1646 |
| `evidence/superseded/tools/verify_candidate_integrity.py` | `e7e87c5c574652699e27c5f0d423f136e999b6c679474946bda564e3c3ee5d9d` | 15516 |
| `evidence/superseded/tools/checks/check_04_command_binding.py` | `7fafe5ee3d741cb2bb6ea7a88441d8167ccf0e1be66f6899138416f8e6d9a300` | 10546 |
| `evidence/superseded/tools/run_readonly_check.sh` | `f61a5db7f171dde23f9459a34663e7a506e0fbea4620fcbc05a47efddc917a39` | 6704 |
| `evidence/superseded/tools/run_r4_captures.sh` | `828e939088885e515a31db2774653c01fec5cadfd16147ee3c272220ebb5faa6` | 8113 |
| `evidence/superseded/tools/make_pinned_inputs.py` | `3280dffdf90a9b613f692a0963f773db6a116a3d0afb98bbe3cf9535c8c593a2` | 9332 |
| `evidence/superseded/tools/regression/test_m03_integrity_modes.py` | `b18a920f74c59cba14094afde579f7633f3a1493af27c77a961641b700966d32` | 25139 |
| `evidence/superseded/tools/regression/test_m04_command_binding.py` | `5639bc45da2a58a3fc21e37908eed19b5b8d2ae9175f696b7de571f2329f673c` | 11469 |

## 4. 最终封存摘要（候选包外钉住）

| 文件 | SHA-256 | 字节 |
|---|---|---|
| `INDEX.json` | `03b632dd0dd23b499ee4dd7a5e0fa317422c8bae8e3baf909b8247ff067198c3` | — |
| `SHA256SUMS.txt` | `0e223cd5d03acf70a9c115ca51a447d8d8d007d3dd0e726609947f75cc2a35b9` | — |
| `PINNED_INPUTS.json` | `fcbc2d8f04ce23c465198075bfd923e95b092c60f785621e19419ae24ff33b3b` | 7671 |
| `FREEZE_STATE.json` | `e8771a2456ad7980f1314008322c4fe98ade114954586966eb22a7d4f9035e92` | 2080 |
| `SUPERSEDED_CAPTURES.json` | `6f9cdf2ec60c11600fd34cf6429027f2300648f61e83371d6695a9f148d4f5ef` | 15421 |
| `00_EXECUTION_SUMMARY.md` | `d8e966216ada919117e00a9b95dcb8786276cefa7635808eee4ceb1b3aba0024` | 20466 |
| `05_R4_FIX_REPORT.md` | `e1ab11ee721f32a7a37a89aa092e7c60746a834e5757efdf7aa5c57996b4be83` | 22774 |
| `tools/supersession.py`（新增） | `1b4a3400cb45dcaf9dc5217152989e52a6d646d10df3eb9f521db2e5d84116cd` | 12639 |
| `tools/make_superseded_captures.py`（新增） | `27193b2f23dfbce2801aea4336ecf6dcb0a29143dcd0c4240d412c600805c985` | 11456 |
| `tools/verify_candidate_integrity.py` | `bd1eac9e4a9b67ea4495043a5366221b1ee5f01cbde3df1e70e0a3d184ff5c12` | 19132 |
| `tools/checks/check_04_command_binding.py` | `b3523a30ab930a01d970bba5ad3af520d0f0cfa9d0b7959ef1cd385a34f5c499` | 12557 |
| `tools/run_readonly_check.sh` | `4fd2d79df283d250266163e4859845c0b6fba4fed88563494eef19d9ac383a44` | 7629 |
| `tools/run_r4_captures.sh` | `a58350e2f5d6834cea8f69d2d0dcc399cf21ede0a1b347f0f8c9da99c27ec22e` | 13139 |
| `tools/make_pinned_inputs.py` | `e1a8a710a931e362130a7ecf6b0ebb6cbd23f49cf193ad0966c881799836c3c3` | 10126 |
| `tools/regression/test_m03_integrity_modes.py` | `d0f631f884604c0622b89ff3c9430aebdb86c1415a504643a4c393d9a6fd1f01` | 37399 |
| `tools/regression/test_m04_command_binding.py` | `a7fd8960922817e8655065a5ab400c9a0fb39b712c0b2a55e76420504a682204` | 18849 |

封存文件数：**98**（`SHA256SUMS.txt` 98 行；目录实际文件 100 个 = 98 + `INDEX.json` + `SHA256SUMS.txt`，
两者自排除）。构成：证据 60（15 条捕获 × 四件套）+ 工具 17 + 文档 6（`00`…`05`）+
声明 3（`PINNED_INPUTS` / `FREEZE_STATE` / `SUPERSEDED_CAPTURES`）+ 前像 12。
`PINNED_INPUTS.json` **26** 条（包内 18 + 包外 8），新增 `tools/supersession.py` 与
`tools/make_superseded_captures.py` 两条包内输入。

## 5. 捕获总表（15 条，全部 exit 0；旧捕获一个字节未改）

第一轮九条（2026-12-13 07:43:33Z 起，摘要与 `R1` 完全一致，**未被重写**）：

| 标签 | 命令 | exit | 起止 UTC | 输入数 | 校验产物数 |
|---|---|---|---|---|---|
| `R4-01_integrity_modes` | `python3 tools/regression/test_m03_integrity_modes.py` | 0 | 07:43:33 → 07:43:35 | 5 | 2 |
| `R4-02_tool_version_gate` | `python3 tools/checks/check_01_tool_version_gate.py` | 0 | 07:43:35 → 07:43:35 | 2 | 1 |
| `R4-03_bidirectional_closure` | `python3 tools/checks/check_02_bidirectional_closure.py` | 0 | 07:43:35 → 07:43:35 | 25 | 1 |
| `R4-04_regression_m01` | `python3 tools/regression/test_m01_tool_version_gate.py` | 0 | 07:43:36 → 07:43:36 | 6 | 3 |
| `R4-05_regression_m02` | `python3 tools/regression/test_m02_bidirectional_closure.py` | 0 | 07:43:36 → 07:43:38 | 4 | 2 |
| `R4-06_regression_m04` | `python3 tools/regression/test_m04_command_binding.py` | 0 | 07:43:38 → 07:43:38 | 3 | 16 |
| `R4-07_command_binding` | `python3 tools/checks/check_04_command_binding.py --skip-label R4-07_command_binding` | 0 | 07:43:38 → 07:43:39 | 25 | 18 |
| `R4-08_integrity_strict` | `python3 tools/verify_candidate_integrity.py --mode strict` | 0 | 07:43:39 → 07:43:40 | 4 | 51 |
| `R4-09_integrity_frozen` | `python3 tools/verify_candidate_integrity.py --mode frozen` | 0 | 07:43:40 → 07:43:41 | 4 | 55 |

第二轮六条（2026-12-13 08:06:33Z 起，本轮新增）：

| 标签 | 命令 | exit | 起止 UTC | 输入数 | 校验产物数 | 取代 |
|---|---|---|---|---|---|---|
| `R4-10_integrity_modes` | `python3 tools/regression/test_m03_integrity_modes.py` | 0 | 08:06:33 → 08:06:37 | 7 | 3 | `R4-01_integrity_modes` |
| `R4-11_regression_m01` | `python3 tools/regression/test_m01_tool_version_gate.py` | 0 | 08:06:37 → 08:06:38 | 6 | 3 | `R4-04_regression_m01` |
| `R4-12_regression_m04` | `python3 tools/regression/test_m04_command_binding.py` | 0 | 08:06:38 → 08:06:39 | 4 | 35 | `R4-06_regression_m04` |
| `R4-13_command_binding` | `python3 tools/checks/check_04_command_binding.py --skip-label R4-13_command_binding` | 0 | 08:06:39 → 08:06:41 | 38 | 36 | `R4-07_command_binding` |
| `R4-14_integrity_strict` | `python3 tools/verify_candidate_integrity.py --mode strict` | 0 | 08:06:41 → 08:06:42 | 4 | 90 | `R4-08_integrity_strict` |
| `R4-15_integrity_frozen` | `python3 tools/verify_candidate_integrity.py --mode frozen --skip-label R4-15_integrity_frozen` | 0 | 08:06:43 → 08:06:45 | 6 | 94 | `R4-09_integrity_frozen` |

命令号不复用：第一轮用 `R4-01`…`R4-09`，第二轮用 `R4-10`…`R4-15`，
R3 的 `R3-01`…`R3-37` 与 R2 的 `C01`…`C17` 全部未触碰；
`check_04` 会拒绝复用历史命令号的捕获（回归里有专门用例）。

**关于 `--skip-label`**：`R4-13` 与 `R4-15` 运行时，其自身（或其取代者）尚未落盘，
故用 `--skip-label` 排除“尚未存在的捕获”；`--skip-label` 不属于命令身份，
不影响“取代者必须跑同一条命令”的判定。**最终对外的冻结运行不带任何 `--skip-label`**
（见 §6），取代图的完整性因此被完整强制。

## 6. 最终校验（对最终字节直接重跑，命令与退出码）

| 命令 | exit | 关键输出 |
|---|---|---|
| `python3 tools/verify_candidate_integrity.py --mode strict` | **0** | `PASS: strict verification succeeded (98 listed files, 0 drift)` |
| `python3 tools/verify_candidate_integrity.py --mode frozen` | **0** | `PASS: frozen verification succeeded (98 listed files, 0 drift outside the 25 declared supersession(s))` |
| `python3 tools/checks/check_01_tool_version_gate.py` | 0 | `PASS: the rule's direction matches R7 §8 line 604` |
| `python3 tools/checks/check_02_bidirectional_closure.py` | 0 | `PASS: bidirectional closure satisfied (assertions=43, verifications=23, bindings=34, anchor_files=18)` |
| `python3 tools/checks/check_04_command_binding.py` | 0 | `PASS: 15 capture(s) are bound to their argv, outputs and input digests` |
| `python3 tools/regression/test_m01_tool_version_gate.py` | 0 | `PASS: R4-M01 tool.version gate: all cases passed` |
| `python3 tools/regression/test_m02_bidirectional_closure.py` | 0 | `PASS: R4-M02 bidirectional closure: all cases passed` |
| `python3 tools/regression/test_m03_integrity_modes.py` | 0 | `PASS: R4-M03 integrity modes: all cases passed` |
| `python3 tools/regression/test_m04_command_binding.py` | 0 | `PASS: R4-M04 command binding: all cases passed` |

**必须读懂的一行**：冻结模式不是“0 drift”，而是“**0 drift outside the 25 declared
supersession(s)**”。25 处漂移**全部**是声明过的取代漂移，逐条打印为
`SUPERSEDED_DRIFT\t<标签>\t<路径>\t<before> -> <after>`：

* `R4-01_integrity_modes`：1 处（`tools/verify_candidate_integrity.py`）
* `R4-04_regression_m01`：1 处（`00_EXECUTION_SUMMARY.md`）
* `R4-06_regression_m04`：1 处（`tools/checks/check_04_command_binding.py`）
* `R4-07_command_binding`：0 处（其输入未变）
* `R4-08_integrity_strict`：11 处
* `R4-09_integrity_frozen`：11 处

除这 25 处之外，**没有任何一处未被解释的漂移**；严格模式对同一批文件报 **0 drift**。
未声明的漂移仍然是失败的：M03/M04 回归里各有用例证明“未声明的输入漂移”被拒绝。

## 7. 回归加固

* M03（完整性模式）：50 → **61** 例，新增 11 例，覆盖取代声明的接受、缺声明、
  前后摘要不符、缺前像、前像字节不符、取代者缺失、取代者未证明当前字节、
  命令不同、取代未被声明、声明未点名被取代者。
* M04（命令绑定）：15 → **21** 例，新增 6 例，覆盖已声明漂移被接受、缺声明、
  前摘要不符、缺前像、命令不同、取代未被声明。
* 校验规则 R-S1…R-S7 只在 `tools/supersession.py` 实现一次，冻结校验器与命令绑定校验器共用。

## 8. 未触碰的东西（已逐项复核）

* **R3 候选未改**：`sha256sum -c SHA256SUMS.txt` → **51/51 OK**，零失败。
* **R3 历史归档未改**：`sha256sum -c SHA256SUMS.txt` → **94/94 OK**，零失败。
* **第一轮九条捕获未改**：四件套摘要与 `R1` 记录逐字节一致。
* **协调者的更正版本被保留**：`evidence/superseded/00_EXECUTION_SUMMARY.coordinator-correction.md`
  （`6dc2a464…`，12213 字节）原样留在包内；更正后的来源行（`00_EXECUTION_SUMMARY.md` 第 6–7 行）
  原文保留，未被删除。
* **MAIN 文档/计划、生产代码未改**；未启动复核。
* **未联网、未取媒体、未用 GPU、未跑产品测试套件**。
* 结论与授权位一条未改：`NOT_READY` / `NOT_PASS` / `H5 NO-GO / NOT_RUN / 未授权`，
  `h5_authorized`、`readiness_pass`、`independent_review_claimed`、`plan_executed`、
  `h5_executed`、`runtime_freeze_executed`、`host_write_performed`、
  `network_download_performed`、`gpu_or_render_performed`、`production_source_modified`、
  `product_test_suite_executed`、`mutation_or_replay_performed` 全为 `false`；
  `independent_review_status` = `NOT_REVIEWED_YET — 本候选尚未冻结、尚未被未参与者独审`。

## 9. 本轮做了什么 / 没做什么

**做了**：在包内新增取代声明与共用规则实现；保留并前置保存所有“之前”的字节；
用新命令号重跑受影响的六条检查；重生成锚点/钉住输入/冻结声明；对最终字节重跑
M01/M02/M03/M04 与三个只读检查；在摘要与修复报告中如实记录。

**没做**：没有改写或删除任何旧捕获；没有修改 R3、R3 历史归档、`R1` 说明、
MAIN 文档与计划、生产代码；没有启动独立复核；没有给出任何 PASS 结论；
没有把 `SUPERSEDED_CAPTURES.json` 里的“已声明取代”说成“零漂移”。

## 10. 本轮的已知限制（交给 MAIN 判断）

1. **取代是本包自定义的机制**，由本包自己的校验器执行。它不替代 MAIN 的独立复核：
   若 MAIN 认为“取代声明”的语义或边界需要换一种实现（例如由 MAIN 侧独立计算
   “捕获当时文件集”），本包的声明文件与规则实现需要按 MAIN 的裁定调整。
2. **25 处取代漂移在冻结模式里是“已解释”而不是“零”**。MAIN 若要求冻结模式只接受
   “零漂移”，则本候选需要按 MAIN 的方式重做；本轮如实披露，不自行把漂移抹平。
3. `R4-13` / `R4-15` 自身运行时带 `--skip-label`（排除尚未存在的取代者），
   但**最终对外冻结运行不带任何跳过项**，取代图完整性已被完整强制（§6）。
4. 声明中的 28 处变更落在 **11 个不同文件**上，这 11 个文件**全部**有前像
   （11 + 协调者中间版本 1 = `evidence/superseded/` 共 12 个文件）；
   除这 11 个文件外没有文件发生过漂移，因此也没有别的前像。
