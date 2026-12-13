# NL-011 R4 候选交付说明 R1（包外）

对象：`docs/process/NL011_READINESS_CLOSURE_CANDIDATE_R4/`（新候选，由已冻结的 R3 复制而来）
作者：ClaudeCode worker（Orca Task `task_5eac7e41b83f` / Dispatch `ctx_fffb3f6409e3`）
日期：2026-12-13（UTC）
结论：**NOT READY / NOT PASS / candidate for MAIN review**（H5 仍 NO-GO / NOT_RUN / 未授权）

本说明在**候选包之外**，用于交付 MAIN：它记录最终封存后的精确摘要、命令与退出码，
并披露“捕获当时文件数”与“最终封存文件数”的差别。包内 `05_R4_FIX_REPORT.md` 是修复报告，
`00_EXECUTION_SUMMARY.md` 是执行摘要。

## 1. 最终封存摘要（候选包外钉住）

| 文件 | SHA-256 |
|---|---|
| `INDEX.json` | `47a4a81153d5f3edadbad1ed3327c06edc78ffbb8bbc22528f42afd8ac95bd09` |
| `SHA256SUMS.txt` | `5ff2e5643e500cc9afede780d047a61292564f4bc064cefea0ba6faf8481d946` |
| `PINNED_INPUTS.json` | `3ccf093c0a1560026a98712838f1a0a1eacf1c9eee68d31b6722d8e84715fe2f` |
| `FREEZE_STATE.json` | `8a51ff1f20daf21845c26f8ab0cce9b1e3f7faf40327de9eeb90bb67e5243afd` |
| `00_EXECUTION_SUMMARY.md` | `6f393de2c10d1854e2623898d79f77a952902ef3f34121758e97eb6f7d197f44` |
| `05_R4_FIX_REPORT.md` | `2fcabb753e7febf0f9f7be4b350a990eb07f8249d72ac68137fa0084dde0bb42` |

封存文件数：**59**（`SHA256SUMS.txt` 59 行；目录实际文件 61 个 = 59 + `INDEX.json` + `SHA256SUMS.txt`）。
构成：证据 36（9 条捕获 × 四件套）+ 工具 15 + 文档 6（`00`…`05`）+ 声明 2（`PINNED_INPUTS` / `FREEZE_STATE`）。
`PINNED_INPUTS.json` 24 条（包内 16 + 包外 8）。

## 2. 本轮捕获（9 条，全部 exit 0）

| 标签 | 命令 | exit | 起止 UTC | 输入摘要数 | 校验产物数 |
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

每条捕获的 meta 记录：真实 argv（列表与字符串）、cwd、起止 UTC、duration_ms、exit、
stdout/stderr/exit 摘要、`input_files` 的 SHA-256 与字节数、`verified_files`/`anchor_files`；
读取锚点的捕获另带 `seal_inputs` 与 `volatile_reason`（锚点在捕获后被重新生成，由 S8 重算比对验证）。

## 3. 最终封存后的复算（本包外执行，全部 exit 0）

| 命令 | 结果 |
|---|---|
| `python3 tools/verify_candidate_integrity.py --mode strict` | `PASS: strict verification succeeded (59 listed files, 0 drift)` |
| `python3 tools/verify_candidate_integrity.py --mode frozen` | `PASS: frozen verification succeeded (59 listed files, 0 drift)` |
| `python3 tools/checks/check_01_tool_version_gate.py` | `PASS: the rule's direction matches R7 §8 line 604` |
| `python3 tools/checks/check_02_bidirectional_closure.py` | `PASS: bidirectional closure satisfied (assertions=43, verifications=23, bindings=34, anchor_files=18)` |
| `python3 tools/checks/check_04_command_binding.py` | `PASS: 9 capture(s) are bound to their argv, outputs and input digests` |
| `python3 tools/regression/test_m01_tool_version_gate.py` | `PASS: R4-M01 tool.version gate: all cases passed`（14 例） |
| `python3 tools/regression/test_m02_bidirectional_closure.py` | `PASS: R4-M02 bidirectional closure: all cases passed` |
| `python3 tools/regression/test_m03_integrity_modes.py` | `PASS: R4-M03 integrity modes: all cases passed`（**50 例**，R3 为 29 例） |
| `python3 tools/regression/test_m04_command_binding.py` | `PASS: R4-M04 command binding: all cases passed` |

## 4. 文件数差别（如实披露，不是漂移）

任何一次捕获的四件套都只能在该捕获**结束之后**才落入包内，因此“捕获当时锚点所列的文件数”
必然少于最终封存的文件数：

- `R4-08`（strict）捕获时锚点含 **51** 个文件 → 其 stdout 记 `51 listed files, 0 drift`；
- `R4-09`（frozen）捕获时锚点含 **55** 个文件 → 其 stdout 记 `55 listed files, 0 drift`；
- 最终封存（含全部 36 个捕获文件）为 **59** 个 → 封存后复算为 `59 listed files, 0 drift`；
- 差额 4 与 4 正是 `R4-08`、`R4-09` 自身的四件套，不是内容漂移（漂移检查由 frozen 模式逐条复算，结果为 0）。

## 5. R3 未被改动的复核（只读）

| 校验 | 结果 |
|---|---|
| `cd ../NL011_READINESS_CLOSURE_CANDIDATE_R3 && sha256sum -c SHA256SUMS.txt` | 51/51 `OK`，0 非 OK |
| `cd ../NL011_READINESS_CLOSURE_CANDIDATE_R3_HISTORY_ARCHIVE && sha256sum -c SHA256SUMS.txt` | 94/94 `OK`，0 非 OK |
| R3 `INDEX.json` | `350d9f03affcdcc4303f614ab798f045f3ac332ddb2daa908d099ce5e41057dc`（与 MAIN 冻结收据一致） |
| R3 `SHA256SUMS.txt` | `64adcbcc736e3741f34c806c7bc71f97713aa50d64ee19431b9dbf6b074d7120`（同上） |
| R3 `tools/verify_candidate_integrity.py` | `3c7fef59eb6ff278dbec99bf061f55d02d50c84144ece3f9ac2047bc8730ddc3`（同上） |
| R3 `tools/regression/test_m03_integrity_modes.py` | `6bec90834621b023ed35a5656e27cd61316ae65f744dd31abb7d4175e4c377dc`（同上） |

R3 的候选包、MAIN 的 R3 冻结收据、R3 独审票、R3 历史归档均**未改动**。

## 6. 修复与夹具行为（要点）

- **修复点**：`tools/verify_candidate_integrity.py` 的 S7 改为不跟随链接的显式节点遍历
  （`tools/manifest_core.py:iter_package_nodes`），包内**任何**符号链接节点（文件 / 目录 / 悬空）
  一律判失败并给出可读诊断；不可读目录与非普通文件同样判失败（fail-closed）。
  锚点生成器同步不再列出符号链接节点、不读取链接目标。
- **回归**：M03 由 29 例增至 **50 例**，含未登记**目录**符号链接（载荷在包外）、未登记文件符号链接、
  悬空符号链接、已登记符号链接四类负例。
- **夹具守卫**：夹具创建失败即判失败（用例 `fixture: ... could be created`），
  机器无法造夹具时**不可能**跑出绿灯。
- **对照证人**：用**冻结的 R3 校验器**对同一夹具只读复跑 → **exit 0（PASS，即盲区本身）**；
  R4 校验器对同一夹具 → **exit 1（FAIL）**。R3 校验器的字节已钉入 `PINNED_INPUTS.json`。
- **命令号**：`R4-01`…`R4-09` 全新；`check_04` 新增“R3 命令号不得复用”规则（连同原有的 R2 号规则），
  M04 回归补一条对应负例。

## 7. 归档与历史处置

- R4 是**单一轮次**，无被取代的捕获 ⇒ **没有**历史归档目录，**没有**任何证据被覆盖或删除。
- 复制 R3 时被一并复制进 R4 目录的 `R3-31`…`R3-37` 四件套**已从 R4 副本中移除**；
  原件仍逐字节保存在 R3 候选包内（R3 未改动）。R4 的证据集 100% 为 `R4-*`，不存在命令号混用。
- R3 的包外历史归档（23 条 / 92 个原始文件 + `SUPERSEDED_BY.json` + 94 条 SHA 清单）**未被触碰**。
- R3-01…R3-07 缺失（28 个文件不存在）这一事实由 R4 **继承披露，不重建**。

## 8. 剩余限制

1. readiness 未闭合：43 条断言全部 OPEN 类，未关闭项 **28** 条未变；H5 仍 NO-GO / NOT_RUN / 未授权。
2. 只修了候选包自身的完整性校验器；仓库内其它工具是否有同类“跟随链接”盲区**未审计**。
3. **硬链接**（hard link）在文件系统层面就是普通文件，本包的遍历无法区分，未做处理。
4. M03 回归的证人用例需要 R3 候选包在同级目录存在（R3 字节已钉入 `PINNED_INPUTS.json`）。
5. 本票是参与者，**不得**自签冻结或独立复核；R4 需 MAIN 冻结并交未参与者独审。
6. 未执行：PLAN、runtime freeze、EXECUTE、H5、Host 写入、产品测试、网络、GPU、媒体渲染、提交与推送。
