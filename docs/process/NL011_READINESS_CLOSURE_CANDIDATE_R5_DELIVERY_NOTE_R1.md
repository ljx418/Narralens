# NL-011 R5 候选交付说明 R1（包外）

- 任务：`task_79ce93586ff2` / dispatch `ctx_e24a95d4de29` / terminal `term_06ad9c49716aff273c577e253f31be64`
- 候选包（新建隔离目录，未冻结、未独审）：
  `docs/process/NL011_READINESS_CLOSURE_CANDIDATE_R5_20261213/`
- 依据票：`docs/process/NL011_READINESS_CLOSURE_CANDIDATE_R5_TICKET_MAIN_R1.md`
- 规范来源：`docs/execution/nl-014-consolidated-acceptance/NL011_H5_PREPARATION_READINESS_R7.md`
  （sha256 `ffeebed41899b30979799f997b737ec67b0be653904ab1d4de40a9d1bc2a2594`，91419 B）
- 候选状态：`CANDIDATE_FOR_MAIN_REVIEW / NL-011_NOT_PASS / H5_NO-GO / H5_NOT_RUN`，`conclusion = NOT_READY`
- 本说明不构成 NL-011 PASS、H5 PASS、NL-014 ready，也不构成独立复核或 MAIN 接受。

---

## 1. 交付了什么

R5 是一次**完整的 readiness 候选重建**，不是对 R4 的修补：

| 交付物 | 路径（包内相对路径） | 说明 |
|---|---|---|
| 唯一权威台账 | `01_RELATION_REGISTRY_R5.json` | source → consumer → assertion → test → command → evidence 六段边逐条登记，双向可查 |
| 执行摘要 | `00_EXECUTION_SUMMARY.md` | 25390 B，由台账派生 |
| 闭包矩阵 | `02_CLOSURE_MATRIX.md` | 51 条断言的逐边闭合表 |
| Route B 命令矩阵 | `03_ROUTE_B_COMMAND_MATRIX.md` | 5 组 × 4 槽 = 20 个操作槽 + 5 个基线备份，全部 `PLANNED_NOT_RUN` |
| tool.version / H5 门 | `04_TOOL_VERSION_AND_H5_GATE.md` | 规则、证据边界、授权位 |
| 开放项 | `05_OPEN_ITEMS.md` | 11 条开放项 |
| 钉住输入 | `PINNED_INPUTS.json` | 92 个输入（69 来源 + 23 验证来源）+ source lock 段 |
| 冻结声明 | `FREEZE_STATE.json` | `NOT_FROZEN_BY_DESIGN`，授权位全 false |
| 包锚点 | `INDEX.json`、`SHA256SUMS.txt` | 由包内字节确定性生成，可重算比对 |
| 一次性捕获脚本 | `tools/run_r5_captures.sh` | 12 条命令的实跑捕获（argv/cwd/时间/exit/stdout/stderr/输入摘要） |
| 只读运行器 | `tools/run_readonly_check.sh` | 拒绝覆盖既有捕获（exit 73），暂存区在包外 |
| 机器校验 | `tools/checks/check_01…check_04` | 闭包 / H5 门 / source lock / 命令绑定 |
| 完整性校验 | `tools/verify_candidate_integrity.py` | strict / frozen 两种模式，无例外、无取代 |
| 回归套件 | `tools/regression/test_m01…test_m05` | 5 套、正例 + fail-closed 负例，共 109 个用例（M01 23 / M02 30 / M03 17 / M04 17 / M05 22），0 失败 |

台账规模：来源 69、验证来源 23、消费者 37、测试 34、命令 12、断言 51（43 条未闭合）、开放项 11。

## 2. 关键摘要（sha256）

| 文件 | sha256 | 字节 |
|---|---|---|
| `01_RELATION_REGISTRY_R5.json` | `fb42fea25941b7d43b9daf39c741ef1b3ad081d16a0739d050bb9cdc29a1c81d` | 410221 |
| `PINNED_INPUTS.json` | `a309fe574e49db87a7232f21f452a7c0acb0a86cae6ae204f9dfbc0e82eec029` | 79273 |
| `FREEZE_STATE.json` | `baf701179bf03fca0b532b42b6898cbbb5013c26cce358f6eff363c80279d2ab` | 1990 |
| `INDEX.json` | `5fc2f1e809505463974e72968db36a039fd5c25ae14b8881854fd5210c7cefc6` | — |
| `SHA256SUMS.txt` | `8cea4284beef68d2f82998c7cb09c71f931412c752dfb46d32324cdf5470897e` | — |
| 包路径集（74 个已列文件） | `c209b6851e861cb850ec4e4120358ea75899f00b1c6f63c359618000224c9cd9` | — |

包内共 74 个已列文件（26 个静态文件 + 48 个捕获文件）；两个锚点本身不在其列表中，由重算比对自证。

## 3. 实跑命令与退出码（12 条，全部真实捕获）

捕获顺序即台账 `execution_order`；每条都由 `tools/run_readonly_check.sh` 记录真实 argv、cwd、起止时间、exit、stdout/stderr 与输入摘要。

| # | label | argv | exit | stdout sha256 | 字节 |
|---|---|---|---|---|---|
| 1 | `R5-C01_registry_closure` | `python3 tools/checks/check_01_registry_closure.py` | 0 | `1ba12a439388c24c5f83f2757e36ae9d8ce55c7d795665aba5e015277718d849` | 6494 |
| 2 | `R5-C02_tool_version_gate` | `python3 tools/checks/check_02_tool_version_h5_gate.py` | 0 | `9098ee91e6dd5c547879dd3f0aff22896442ac28c1e79f0a28f8af832d900847` | 1622 |
| 3 | `R5-C03_source_lock` | `python3 tools/checks/check_03_source_lock.py` | 0 | `16116b4bd747fa21749103009056a398e673c9ea2a36734650b2fa9ba05bd1b7` | 908 |
| 4 | `R5-C05_m01` | `python3 tools/regression/test_m01_registry_closure.py` | 0 | `52acbcc8b971349c8e5f03de8a0aa84e3782c16ad7de1bea9ae590ce3fc9de0d` | 1464 |
| 5 | `R5-C06_m02` | `python3 tools/regression/test_m02_tool_version_gate.py` | 0 | `8c209ef4e289edf2d2ac7c673424d367960d852dbb97fb5116205ea930106453` | 1867 |
| 6 | `R5-C07_m03` | `python3 tools/regression/test_m03_source_lock.py` | 0 | `e0cd6b14e262c535559452952cacac8d32737a02af328dfa0d8c6ccff18ba8d7` | 1197 |
| 7 | `R5-C08_m04` | `python3 tools/regression/test_m04_command_binding.py` | 0 | `96a33e939fb9a58e12908dba7516d475217c257764dd75e1876d93fb5bdef069` | 961 |
| 8 | `R5-C09_m05` | `python3 tools/regression/test_m05_integrity_modes.py` | 0 | `b2cb71dec971f127cbb1da4150923f0f738b52bb471ec5d5134c874b3e9b8fe4` | 1162 |
| 9 | `R5-C10_strict` | `python3 tools/verify_candidate_integrity.py --mode strict` | 0 | `b6d6b66823b0485b682d1bbacdd13876895b86b3070cc5196c33d53d6e749f27` | 7145 |
| 10 | `R5-C11_frozen` | `python3 tools/verify_candidate_integrity.py --mode frozen` | 0 | `52c9aa39f86b9c72f30e54ef15bedf9394bed0876dc539e434620d410d13a5f1` | 7633 |
| 11 | `R5-C04_command_binding` | `python3 tools/checks/check_04_command_binding.py` | 0 | `d68f70659cf22b83284cf89f4099b562fd103e5d513b306a199ea19c65631564` | 303 |
| 12 | `R5-C12_command_binding_complete` | `python3 tools/checks/check_04_command_binding.py --require-complete --skip-label R5-C12_command_binding_complete` | 0 | `f9364920f9088d4d02387fd65d7ad79f958631beafb8cb7c37810e69df9ea6ac` | 149 |

每条捕获记录 116 个输入文件摘要（包内静态文件 + 92 个钉住输入中可在磁盘上的 91 个文件；1 个目录型观察除外，见 §6）。
完整四件套（stdout/stderr/exit/meta.json）位于 `evidence/commands/<label>.*`。

## 4. 最终校验（包外直接对最终字节重跑）

| 模式 | 命令 | exit | 结果 |
|---|---|---|---|
| strict | `python3 <pkg>/tools/verify_candidate_integrity.py --mode strict --root <pkg>` | 0 | `PASS: strict verification succeeded (74 listed files, 0 drift)` |
| frozen | `python3 <pkg>/tools/verify_candidate_integrity.py --mode frozen --root <pkg>` | 0 | `PASS: frozen verification succeeded (74 listed files, 0 drift)` |

输出落盘（包外）：
`docs/process/NL011_READINESS_CLOSURE_CANDIDATE_R5_FINAL_VERIFICATION_R1/{strict,frozen}.{stdout,stderr}`

| 输出 | sha256 | 字节 |
|---|---|---|
| `strict.stdout` | `584726be20d4f3b6a30b5a253ebf36bf8415fe75251c0006897675cbbac0f09b` | — |
| `frozen.stdout` | `49d1c9d1991747adb57b930540d70bbb7354c6ded949e8a4bb6030ea40ba9e74` | — |
| `strict.stderr` / `frozen.stderr` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` | 0（均为空） |

**两个模式都是 0 drift，且没有使用 R4 的 declared-supersession 例外**：R5 包内没有 `SUPERSEDED_CAPTURES.json`，校验器没有 `--skip-label`，漂移比较只对 `verified_files` 成立。两个自指锚点（`INDEX.json`/`SHA256SUMS.txt`）不进 `verified_files`，它们由 S8 规则**重算后逐字节比对**证明与当前磁盘一致——这不是漂移豁免，而是把锚点从“不可自证”变成“可重算自证”。

## 5. Route B：25 条全部未执行

- 5 组（M-A…M-E）× 4 槽 = **20 个唯一操作槽**，加 5 个基线备份（B-A…B-E），合计 25 条计划命令。
- 全部状态 `PLANNED_NOT_RUN`；`route_b_executed` / `route_b_mutation_executed` / `route_b_restore_executed` 三个权限位均为 false。
- 三联路径使用 `<EVID_UNBOUND>` 占位（A-1 未签发，EVID 根与 `PREP`/`DRIVER`/`FAKE_RUNNER`/`NODE_REAL` 等变量未绑定），因此**候选包内不存在任何 Route B 回执文件**。
- 命令文本与期望文本与 R7 §6.1/§6.2 逐字相等（`check_01` 按字节比对，差异即失败）。
- 校验器 S10 会拒绝任何看起来像 Route B 回执的文件；`check_01` 另有一条负例：伪造 `evidence/commands/M-A-1.stdout` 必须被拒。

## 6. tool.version / H5 门：三处语义已统一（回应 MAIN 的只读预检）

MAIN 的预检指出：`check_02` 的注释与 04 文档写“MAIN 书面裁决可改变例外”，而 `evaluate_gate` 在 `tool.version == OPEN` 时无条件 DENY——注释与实现不一致。已按**不实现任何例外**的口径统一三处：

1. `tools/checks/check_02_tool_version_h5_gate.py`：文档串改为「本求值器不实现任何例外准许路径」；`evaluate_gate` 的 OPEN 分支不再有任何可放宽的路径，并显式记录 `exception_ruling` 不是许可。
2. `01_RELATION_REGISTRY_R5.json` → `closure_rules.tool_version_rule.exception_policy = NO_EXCEPTION_IMPLEMENTED …`，`check_02` 会校验该字段，不一致即失败。
3. `04_TOOL_VERSION_AND_H5_GATE.md`：新增「例外策略」行与「本候选 + 完整但未授权的裁决 → 拒绝」一行。

新增负例（`check_02` 场景 + `test_m02` 用例）：**完整但未授权的裁决**（含 `ruling_id/scope/risk/substitute_evidence/expires`）在 OPEN 下仍然 DENY；不完整裁决仍然 DENY；台账若声称“允许例外”则校验失败。当前候选的 `main_exception_ruling = NONE`，所有授权位为 false，未自创任何裁决。

## 7. 观察到的漂移（据实登记，未修补）

以下两条实现树来源的当前字节与 R7 §4 记录值不同。本候选**按当前字节登记**，并把 R7 的记录值只作为对照保留；漂移本身作为开放项登记，未做任何修改：

| 来源 | R7 §4 记录 | 当前字节 |
|---|---|---|
| `src/host/materialize/materialize-service.ts` | `239912b8e7472cc4b0f7955ca1600961d18d97ffaa55068850c757c2b858729a` | `4b31ed0ae5a729a9bba8f6f47db77dff567ab2a5106c2c2b3962b4c04a440248` |
| `src/host/materialize/materialization-store.ts` | `ea4df74e6a0d2b5c69b1154efd01219b436b3bc302db88b462c34697c3c3b44e` | `6a032f49c8387760eabd69e0c32758c7d1a262211dbe80466252311f118e8a32` |

另：`docs/execution/nl-014-consolidated-acceptance/NL011_TOOL_PROVENANCE_INTEGRATION_R2/` 当前是**空目录**（无字节内容，登记为 `kind = DIR` 的目录观察，`status = NO_BYTE_CONTENT`，见开放项 OPN-R5-07）。

## 8. 开放项（11 条，全部未闭合）

| id | 归属 | 摘要 |
|---|---|---|
| OPN-R5-01 | MAIN + 实现 lane | tool.version 的完整实际身份与 H5 verdict consumer：持久化的 `tool_json` 只证明记录行为；当前实现树没有在执行期读取 tool.version 就绪状态并阻断普通 H5 PASS 的消费者 |
| OPN-R5-02 | MAIN（A-3） | Route B 20 槽 + 5 基线备份的执行授权与 EVID 根绑定；A-1 未签发，25 条全部 `PLANNED_NOT_RUN` |
| OPN-R5-03 | MAIN（A-2） | F2-01…F2-08 八类来源对账：CAND 与 PREP 均未生成，三方摘要无法比对 |
| OPN-R5-04 | MAIN（A-3/A-4） | PLAN-BASE / PLAN-FREEZE-POST 两组三联：谓词已登记为断言，两次 PLAN 均未运行 |
| OPN-R5-05 | MAIN（A-1） | G-01…G-08 窗口观察：只有当前 dirty 树的只读观测，不构成 H5 窗口快照 |
| OPN-R5-06 | MAIN | 整树 source-lock 一致性：dirty 树下 HEAD 不能代表内容，无冻结树可比对 |
| OPN-R5-07 | 实现 lane | tool provenance 集成目录为空 |
| OPN-R5-08 | MAIN + 未参与者 | NL-011 断言的独立复核与 MAIN 接受（作者不得自签） |
| OPN-R5-09 | MAIN | 30 个 `INPUT_ONLY_NOT_BOUND` 来源（钉住但无断言把它们绑为规范判据的生产消费者） |
| OPN-R5-DRIFT-SRC-02 | MAIN / 对应 lane | `materialize-service.ts` 来源漂移（见 §7） |
| OPN-R5-DRIFT-SRC-03 | MAIN / 对应 lane | `materialization-store.ts` 来源漂移（见 §7） |

51 条断言中 **43 条未闭合**（状态为 `OPEN` / `NOT_RUN` / `AGGREGATE_NOT_RUN` / `STATIC_ONLY` / `CANDIDATE_SELF_CHECK`）；包内没有任何断言声称 PASS，校验器 S9 会拒绝任何 PASS 类状态。

## 9. 权限位（全部为 false）

`h5_authorized`、`h5_executed`、`plan_executed`、`route_b_executed`、`route_b_mutation_executed`、
`route_b_restore_executed`、`execute_executed`、`runtime_freeze_executed`、`host_write_performed`、
`network_download_performed`、`gpu_or_render_performed`、`media_render_performed`、
`production_source_modified`、`product_test_suite_executed`、`mutation_or_replay_performed`、
`independent_review_claimed`、`readiness_pass`、`main_acceptance_claimed` —— 18 个位全部 `false`。

## 10. 第一轮捕获失败的事实与处置（如实披露）

第一次捕获轮在第 10 条（`R5-C11_frozen`）**真实失败**：exit 1，9 条问题，全部是同一个原因——
`PINNED_INPUTS.json` 里有一条 `kind = DIR` 的目录观察（`NL011_TOOL_PROVENANCE_INTEGRATION_R2`），
捕获脚本把它当作文件输入写进了 `input_files`，而 frozen 模式逐条复核输入文件时判定该路径不是文件。

处置：
1. 修正 `tools/run_r5_captures.sh`：目录型观察不进入文件输入集合（它仍由 `PINNED_INPUTS.json` 与
   frozen 模式单独校验“必须是目录”）。
2. **删除失败轮的全部捕获后重跑整轮**，候选包内只保留成功的一轮——没有使用任何取代/豁免机制。
3. 失败轮的原始证据完整保留在包外：
   `docs/process/NL011_READINESS_CLOSURE_CANDIDATE_R5_ROUND1_FAILED_EVIDENCE/`（10 条捕获 × 4 件套 = 40 个文件），
   其中 `R5-C11_frozen.stdout` 的 sha256 为 `f009c550bd70ec5feba11269849ae178cd7414fc25aba67b0b869991320f600c`。

R5 无 supersession 机制这一约束仍然成立：最终包内没有任何被声明取代的捕获。

## 11. 未触碰的东西（已逐项复核，只读）

| 对象 | 复核方式 | 结果 |
|---|---|---|
| R2 候选包 | `sha256sum -c SHA256SUMS.txt` | 74/74 OK |
| R3 候选包 | `sha256sum -c SHA256SUMS.txt` | 51/51 OK |
| R3 历史归档 | `sha256sum -c SHA256SUMS.txt` | 94/94 OK |
| R4 候选包 | 自带校验器 strict / frozen | 仍绿（98 文件；R4 自己的 25 条声明取代仍在其包内，R5 不继承） |
| R4 交付说明 R1/R2、R2 独立复核票、R2 MAIN 状态更新 | 只读 | 未修改 |
| 实现树 `Narralens-agents/main-integration` | 只读 | 未修改任何生产源；`production_source_modified = false` |
| 规范树 `Narralens` | 只写入本候选目录与本说明 | 见 §12 |

本轮**没有**运行：PLAN、H5、EXECUTE、Host、GPU、媒体渲染、网络下载、产品测试套件、
任何 Route B 变异/恢复命令；**没有**做 Route B 实际变异/恢复。

## 12. 工作区状态

- 规范树：`/mnt/c/workSpace/videoWorkLine/Narralens`，分支 `migration/m2.2-coordinator-persistence`，
  HEAD `5bfd7ac68990ea59b5ecb89daeaab958ed5a17a8`，dirty（270 项）。HEAD 不能代表内容，
  本候选钉住的是逐文件当前字节摘要。
- 实现树：`/mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration`，分支 `agent-driven/main-a-integration`，
  HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`，dirty（467 项）。同上。
- 未提交、未 push、未改 main、未 reset/stash 用户 dirty 工作。

## 13. 本轮新增的路径（全部在规范树 `docs/process/` 下）

| 路径 | 说明 |
|---|---|
| `NL011_READINESS_CLOSURE_CANDIDATE_R5_20261213/` | 候选包本体（74 个已列文件 + 2 个锚点） |
| `NL011_READINESS_CLOSURE_CANDIDATE_R5_DELIVERY_NOTE_R1.md` | 本说明 |
| `NL011_READINESS_CLOSURE_CANDIDATE_R5_FINAL_VERIFICATION_R1/` | 包外最终 strict/frozen 校验输出 |
| `NL011_READINESS_CLOSURE_CANDIDATE_R5_ROUND1_FAILED_EVIDENCE/` | 第一轮失败捕获的原始证据（40 个文件） |

## 14. 请 MAIN 裁决 / 复核的事项

1. **例外语义**：请确认「本求值器不实现任何例外，未来例外需新 MAIN 票 + 新求值器版本」这一口径；
   若要求改为实现精确绑定的例外机制，需另开票并给出精确例外的定义。
2. **两条来源漂移**（§7）由谁处置：补实现树、重述 R7 §4，还是接受当前字节。
3. **11 条开放项**的归属与关闭顺序，其中 OPN-R5-01（tool.version 消费者缺席）是当前唯一阻塞
   “普通 H5 PASS”的规范缺口——本候选不为此自设任何豁免。
4. **Route B 授权**（A-1/A-3）与 EVID 根绑定未签发前，25 条命令保持 `PLANNED_NOT_RUN`。
5. 本候选**未冻结、未独审**；独立复核与 MAIN 接受需要未参与者执行。
