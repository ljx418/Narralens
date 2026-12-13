# NL-011 R5 可移植性修复候选（R2）交付说明 R1（包外）

- 交付对象：MAIN
- Orca task：`task_f52603290c29`
- Orca dispatch：`ctx_ee96016ea057`
- Orca terminal：`term_20c1f0bd2717e3053f2ea07b3d5a669d`
- 候选包路径：`docs/process/NL011_READINESS_CLOSURE_CANDIDATE_R5_20261213_R2/`
- 状态：`CANDIDATE_FOR_MAIN_REVIEW / NL-011_NOT_PASS / H5_NO-GO / H5_NOT_RUN`
- 结论：`NOT_READY`
- 本说明在包外（`docs/process/` 规范树下），不属于任何候选包，不参与其锚点计算。

---

## 1. 任务与交付内容

MAIN 的只读复现结论：使用记录在案的 `--root`（`/mnt/c/workSpace/videoWorkLine/…`）重跑 frozen 为 0 drift，但
`check_04 --require-complete --skip-label R5-C12_command_binding_complete --root /mnt/c/workspace/videoworkline/…`
失败，报 12 条 cwd 比较不匹配。

本轮交付：

1. **诊断**：确认这不是内容漂移，而是**可移植性缺陷**——校验器用绝对路径字符串相等来判断
   「捕获是否在包根内完成」与「封存的是不是包自己的两个锚点」。同一目录在不同拼写下（大小写不敏感的
   `/mnt/c` 挂载）是同一个文件（`os.path.samefile` 为真），但字符串比较判否。
2. **修复**：新增 `tools/path_identity.py`，按**文件身份 `(dev, ino)`** 判断，身份优先于拼写，
   身份不匹配即失败，包外同名文件一律拒绝（fail closed）。
3. **回归**：新增路径别名/大小写别名正例与四类反例，M04/M05 回归扩充至 26 / 30 例。
4. **重新捕获**：产出**全新、明确版本化的 R2 包**，12 条静态输入绑定的捕获全部重新生成。
5. **原包保全**：已交付的 R5 包**未被就地修改**，作为修复前候选/证据原样保留。

## 2. R5（原包）保全核验

修复前后对比，R5 包字节不变：

| 项 | 值 |
| --- | --- |
| `INDEX.json` sha256 | `5fc2f1e809505463974e72968db36a039fd5c25ae14b8881854fd5210c7cefc6` |
| `SHA256SUMS.txt` sha256 | `8cea4284beef68d2f82998c7cb09c71f931412c752dfb46d32324cdf5470897e` |
| 清单条目核验 | 74 / 74 OK |
| 证据文件数 | 48（12 捕获 × 4） |
| R5 自身 frozen 自检 | `PASS: frozen verification succeeded (74 listed files, 0 drift)` |

R5 包目录：`docs/process/NL011_READINESS_CLOSURE_CANDIDATE_R5_20261213/`。

## 3. R2（新包）路径与关键摘要（sha256）

包路径：`docs/process/NL011_READINESS_CLOSURE_CANDIDATE_R5_20261213_R2/`
（77 个文件，其中 75 个列入清单，`INDEX.json` / `SHA256SUMS.txt` 自身不入清单）

| 文件 | sha256 | 字节 |
| --- | --- | --- |
| `INDEX.json` | `c5389605d273cd5bd541dd77fd6276d159411b2e3fb6aa537373b6143bf09481` | 13521 |
| `SHA256SUMS.txt` | `b3a586b5cb100e7160129f10110166c1c57e36b3a0251af8cc47291daaed1071` | 7840 |
| `01_RELATION_REGISTRY_R5.json` | `265daba35f3142830b4ed62cef95baf6966d217a3295e32840d6a0524b09eda6` | 412168 |
| `PINNED_INPUTS.json` | `ef5139706d319b3a74c53e65c9f5fff1b0001fad0db9921ac6353efcf8787ce2` | 79276 |
| `FREEZE_STATE.json` | `423e882bb54979de701acfd5f603741e2b6b0bab9f7df24f8eb7e336b305f2fc` | 1993 |
| `tools/path_identity.py`（新增） | `55c504a631c3118fc2a8ec61070b5ae06e9dfb6e4fa8e0f961233e05f02f7624` | 3861 |
| `tools/checks/check_04_command_binding.py` | `f14095c8092a96800dc2995e8cbb16b60cf3200d65bb793aa059e2e23bc4690f` | 8808 |
| `tools/verify_candidate_integrity.py` | `3fbc8f2592f148be49eeb2e7f417e880cb0a48aa73fd1344df0b6431b32499fb` | 21793 |
| `tools/run_readonly_check.sh` | `21391ee40cc2ba2f93af47702ad305f8de09d35cbbdf63323a44f66fa01acf35` | 9213 |
| `tools/regression/test_m04_command_binding.py` | `7e1c70d2e631491cd68bf5fdc3ce41768c57156ac6fe33cbd481e3424658bc5e` | 14171 |
| `tools/regression/test_m05_integrity_modes.py` | `59542e9e92f91e933b3f2d27469ec9528c5705c043669c04198d46a13dae3ca8` | 15436 |

相对 R5 的差异：**仅新增 `tools/path_identity.py` 一个文件**，其余为同路径文件内容更新
（修复逻辑、回归用例、包名 `…_20261213_R2`、注册表新增 `path_identity_rule` 与开放项 `OPN-R5-R2-01`）。

## 4. 修复规则（登记在注册表 `closure_rules.path_identity_rule`）

- 规则号：`PATH-IDENTITY`
- 身份来源：`tools/path_identity.py`
- 捕获中记录：`cwd_identity`、`seal_inputs[].identity`
- 适用：`tools/checks/check_04_command_binding.py`、`tools/verify_candidate_integrity.py`
- 判据：
  1. 捕获记录了 `(dev, ino)` → 以本地 `os.stat` 的 `(dev, ino)` 精确比对，**不匹配即失败**；
  2. 未记录身份 → 回退 `os.path.samefile`；
  3. 两条路径都不可用 → **失败（fail closed）**，绝不退化为字符串相等；
  4. 封存输入必须是包内**同名锚点本身**（`INDEX.json` / `SHA256SUMS.txt`），
     包外同名文件一律拒绝。

未采用「大小写归一化字符串比较」：归一化只对特定挂载成立，且在别名拼写根本无法解析时无效；
文件身份由文件系统裁决，精确且与拼写无关。

## 5. 实跑命令与退出码（R2 新捕获，12 条，全部真实执行）

捕获脚本：`tools/run_r5_captures.sh` → `tools/run_readonly_check.sh`（只读）
证据目录：`evidence/commands/`（48 个文件）

| # | 标签 | 命令摘要 | exit | stdout sha256 |
| --- | --- | --- | --- | --- |
| 1 | `R5-C01_registry_closure` | 注册表闭包自检 | 0 | `7deeddf3e1d547c987350a0275b882fa4ed4b6c25794fb608625c3fc843784f6` |
| 2 | `R5-C02_tool_version_gate` | tool.version 门 | 0 | `9098ee91e6dd5c547879dd3f0aff22896442ac28c1e79f0a28f8af832d900847` |
| 3 | `R5-C03_source_lock` | 来源锁定 | 0 | `5980927b5d46712531362919eb12af006b9e1e80a97394f14408beeb9fa1a173` |
| 4 | `R5-C05_m01` | M01 回归 | 0 | `4b9ffcffc05f0aadd9a9cc8bee443c4a3a48a8f51747b39a16a72ed2fbb2b22d` |
| 5 | `R5-C06_m02` | M02 回归 | 0 | `25917b3c82be8fc2aa1bd8b99cc908286ea99b525c38c7d750b1115b77d17da7` |
| 6 | `R5-C07_m03` | M03 回归 | 0 | `1b56d7a61ef332ca5f714434421349b97bdfb16610810426a7a03a13e33f6980` |
| 7 | `R5-C08_m04` | M04 回归 | 0 | `840dbb85ff81863707c08008e4405bc0c5d6988703ea0c0f12c90e446f3e7694` |
| 8 | `R5-C09_m05` | M05 回归 | 0 | `c95ba310e0a8beb4ab9af52febf18707eb4b7852c15f89552fbe44fedd59e572` |
| 9 | `R5-C10_strict` | 严格完整性校验 | 0 | `51e792770e61aa9f96ee51aeec1356270b33d5b49fd13afc8b0fcc8937601b0d` |
| 10 | `R5-C11_frozen` | 冻结完整性校验 | 0 | `672fa9b7b419a39a2f00a4efea7d6249aab02f0b8c58758ba5abfcc33a8db47c` |
| 11 | `R5-C04_command_binding` | 命令-捕获绑定 | 0 | `d68f70659cf22b83284cf89f4099b562fd103e5d513b306a199ea19c65631564` |
| 12 | `R5-C12_command_binding_complete` | 绑定完整性（`--require-complete`） | 0 | `f9364920f9088d4d02387fd65d7ad79f958631beafb8cb7c37810e69df9ea6ac` |

12/12 exit 0，无失败轮次（本轮无需归档失败轮）。
所有捕获的 `cwd_identity` 一致：`{"dev": 73, "ino": 124693414686699220}`；
封存锚点身份：`INDEX.json` `{"dev": 73, "ino": 10414574142173186}`、
`SHA256SUMS.txt` `{"dev": 73, "ino": 70931694131089918}`。

## 6. 最终校验（包外，对最终字节重跑，两种拼写各跑一遍）

输出目录：`docs/process/NL011_READINESS_CLOSURE_CANDIDATE_R5_R2_FINAL_VERIFICATION_R1/`
（12 个文件：6 组 stdout/stderr）

| 检查 | `--root` 拼写 | exit | stdout sha256 | stderr |
| --- | --- | --- | --- | --- |
| strict | 记录拼写 `/mnt/c/workSpace/videoWorkLine/…` | 0 | `84eeeb6526c1a697590c5eb794309e26b8c96c278f88cb7d6054797a07fcb05e` | 空 |
| strict | 别名拼写 `/mnt/c/workspace/videoworkline/…` | 0 | `84eeeb6526c1a697590c5eb794309e26b8c96c278f88cb7d6054797a07fcb05e` | 空 |
| frozen | 记录拼写 | 0 | `c43d26e8f413f702acfc7139dece0539c279ac86ad01f38fe2dc7fd0e5910e0d` | 空 |
| frozen | 别名拼写 | 0 | `c43d26e8f413f702acfc7139dece0539c279ac86ad01f38fe2dc7fd0e5910e0d` | 空 |
| `check_04 --require-complete --skip-label R5-C12_command_binding_complete` | 记录拼写 | 0 | `cb01bb0b7e28c87091ee050d7163871e0bddb841c11742f51b4fb59c80181954` | 空 |
| 同上 | 别名拼写 | 0 | `cb01bb0b7e28c87091ee050d7163871e0bddb841c11742f51b4fb59c80181954` | 空 |

两种拼写输出逐字节相同，证明修复后**异拼写不再产生假失败**，且内容判定未变松：

- `PASS: strict verification succeeded (75 listed files, 0 drift)`（两种拼写各一次）
- `PASS: frozen verification succeeded (75 listed files, 0 drift)`（两种拼写各一次）
- `PASS: every capture is bound to its registry command, and no capture was rewritten`（两种拼写各一次）

无 R4 声明式豁免，无 supersession 标记。

## 7. 回归覆盖

| 套件 | 例数 | 失败 |
| --- | --- | --- |
| M01 | 23 | 0 |
| M02 | 30 | 0 |
| M03 | 17 | 0 |
| M04 | 26 | 0 |
| M05 | 30 | 0 |
| 合计 | **126** | **0** |

本轮新增用例：

M04（`tools/regression/test_m04_command_binding.py`）：
- `positive/case-aliased-cwd-with-identity-is-accepted` — 大小写别名拼写 + 正确身份 → 接受
- `positive/path-aliased-root-is-accepted` — 通过符号链接访问包根 → 接受
- `positive/case-aliased-seal-anchor-is-accepted` — 锚点以别名拼写记录 → 接受
- `negative/foreign-cwd-identity-is-refused` — 身份为别处 → 拒绝
- `negative/capture-from-another-directory-is-refused` — 确实在别处执行 → 拒绝
- `negative/seal-input-outside-the-package-is-refused` — 包外同名文件 → 拒绝
- 既有的 `negative/wrong-cwd-is-refused` 补记 `/tmp` 的身份，保持反例成立

M05（`tools/regression/test_m05_integrity_modes.py`）：
- `positive/case-aliased-capture-paths-are-accepted` — frozen 下别名拼写 → 0 drift
- `negative/seal-input-outside-the-package-is-refused`
- `negative/capture-from-another-directory-is-refused`
- `negative/symlinked-root-is-refused` — 校验器按设计**拒绝**符号链接包根，
  该安全规则未被放宽；路径别名正例保留在 M04（check_04 无此策略）

## 8. Route B：25 条全部未执行

- 5 组（M-A…M-E）× 4 槽 = 20 个操作槽，状态全部 `PLANNED_NOT_RUN`
- 5 条基线备份命令（B-A…B-E），状态全部 `PLANNED_NOT_RUN`
- 每槽三路径（`<EVID_UNBOUND>/route-b/<ID>.{stdout,stderr,exit}`，A-1 未签名）在包内**不存在任何收据文件**
  （校验器 S10 拒绝任何形似 Route B 收据的文件）
- 本轮**未执行**任何 Route B 实际变更或恢复；未执行 PLAN / H5 / Host

## 9. 权限位（全部为 false）

`h5_authorized`、`h5_executed`、`plan_executed`、`route_b_executed`、
`route_b_mutation_executed`、`route_b_restore_executed`、`execute_executed`、
`runtime_freeze_executed`、`host_write_performed`、`network_download_performed`、
`gpu_or_render_performed`、`media_render_performed`、`production_source_modified`、
`product_test_suite_executed`、`mutation_or_replay_performed`、
`independent_review_claimed`、`readiness_pass`、`main_acceptance_claimed` —— 全部 `false`。

本包**未**自签独立外审，**未**宣称 readiness PASS，**未**宣称 MAIN 接受。

## 10. 开放项（12 条，全部 OPEN，无一条由本轮闭合）

| 编号 | 责任方 | 主题 |
| --- | --- | --- |
| `OPN-R5-01` | MAIN + 实现 lane | tool.version 的完整实际身份与 H5 verdict consumer |
| `OPN-R5-02` | MAIN（A-3） | Route B 20 槽与 5 条基线备份的执行授权与 EVID 根绑定 |
| `OPN-R5-03` | MAIN（A-2） | F2-01…F2-08 八类来源对账 |
| `OPN-R5-04` | MAIN（A-3/A-4） | PLAN-BASE / PLAN-FREEZE-POST 两组三联 |
| `OPN-R5-05` | MAIN（A-1） | G-01…G-08 窗口观察 |
| `OPN-R5-06` | MAIN | 整树 source-lock 一致性 |
| `OPN-R5-07` | 实现 lane | tool provenance 集成目录为空 |
| `OPN-R5-08` | MAIN + 未参与者 | NL-011 断言的独立复核与 MAIN 接受 |
| `OPN-R5-R2-01` | MAIN + 实现 lane | 可移植性缺陷：R5（修复前）包的捕获用路径字符串比较身份（本轮新增登记） |
| `OPN-R5-09` | MAIN | 未被任何断言绑定的来源（INPUT_ONLY_NOT_BOUND） |
| `OPN-R5-DRIFT-SRC-02` | MAIN / 对应 lane | 来源漂移：`src/host/materialize/materialize-service.ts` |
| `OPN-R5-DRIFT-SRC-03` | MAIN / 对应 lane | 来源漂移：`src/host/materialize/materialization-store.ts` |

`OPN-R5-R2-01` 是**缺陷登记**：缺陷已在 R2 包修复，但该登记项的关闭需要 MAIN 确认
「异拼写下视为同一候选」这一接受口径，属于 MAIN 裁决事项，不由实现侧自闭。

## 11. 未触碰的东西

- 已交付的 R5 包：未改一字节（第 2 节核验）
- R4 / R3 / R2 包与历史：只读，未改
- 规范源（`NL011_H5_PREPARATION_READINESS_R7.md`）：未改
- 实现树 / 规划树源文件：未改（生产源码 `production_source_modified = false`）
- Host、PLAN、H5：无执行、无写入
- 用户 dirty 工作：保留，未 reset / stash

## 12. 工作区状态

- 规划树：`/mnt/c/workSpace/videoWorkLine/Narralens`，分支 `migration/m2.2-coordinator-persistence`，
  HEAD `5bfd7ac68990ea59b5ecb89daeaab958ed5a17a8`（dirty 计数 277 → 本轮新增 R2 包、最终校验目录与本说明，未触碰既有 dirty 文件）
- 实现树：`/mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration`，分支
  `agent-driven/main-a-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`（dirty 467，未改动）
- 未提交、未 push、未改 main

## 13. 本轮新增路径（全部在规范树 `docs/process/` 下）

- `NL011_READINESS_CLOSURE_CANDIDATE_R5_20261213_R2/` — 修复后候选包（77 文件）
- `NL011_READINESS_CLOSURE_CANDIDATE_R5_R2_FINAL_VERIFICATION_R1/` — 6 组最终校验输出（12 文件）
- `NL011_READINESS_CLOSURE_CANDIDATE_R5_R2_DELIVERY_NOTE_R1.md` — 本说明（包外）

## 14. 请 MAIN 裁决 / 复核的事项

1. **接受口径**：异拼写下按文件身份视同一候选——请裁决是否接受该口径并据此关闭
   `OPN-R5-R2-01`。若不接受，本修复可整体回退，R5 包仍是完好的修复前候选。
2. **包选择**：R5（修复前，74 文件）与 R2（修复后，75 文件）并存；
   请指定唯一受审包。R5 未被修改，可随时复核。
3. **符号链接包根**：R2 校验器按设计拒绝符号链接包根（安全规则未放宽）；
   若 MAIN 要求接受，请书面说明，本轮按原样保持拒绝。
4. **独立复核**：本包**未**自签独立外审，`readiness_pass` 为 `false`；
   按 `OPN-R5-08`，需要未参与者复核与 MAIN 接受。
5. **Route B / H5**：25 条 Route B 命令全部未执行，H5 仍为 NO-GO；
   授权与执行请按 `OPN-R5-02` 另行下达。
