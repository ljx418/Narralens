# NL-011 R5 R2 候选独立只读复核 R1

日期：2026-12-13（Asia/Shanghai）  
复核对象：`docs/process/NL011_READINESS_CLOSURE_CANDIDATE_R5_20261213_R2/`  
复核者：未参与该候选实现  
范围：候选输入摘要与包清单、关系闭包记录、tool.version 规则、Route B 计划槽，以及 R2 路径身份修复证据。  
结论：**BLOCKER=0 / MAJOR=0 / MINOR=0；本复核范围内 PASS，候选冻结/MAIN 接受仍 OPEN。**

## 范围与限制

本复核仅读取候选与其保存证据。未运行 PLAN、H5、Route B、runtime freeze、EXECUTE、Host、网络/GPU/媒体工作或产品测试。复核过程中执行了只读文件摘要核对、清单核对和文本/JSON元数据检查；这些不是候选运行阶段或产品测试。

本报告只判断指定候选字节和其记录的有限证据，不构成 NL-011 readiness、H5、NL-014、产品或 V1 通过，也不提供任何运行授权。

## 候选身份

指定候选的关键 SHA-256：

| 文件 | SHA-256 |
|---|---|
| `INDEX.json` | `c5389605d273cd5bd541dd77fd6276d159411b2e3fb6aa537373b6143bf09481` |
| `SHA256SUMS.txt` | `b3a586b5cb100e7160129f10110166c1c57e36b3a0251af8cc47291daaed1071` |
| `01_RELATION_REGISTRY_R5.json` | `265daba35f3142830b4ed62cef95baf6966d217a3295e32840d6a0524b09eda6` |
| `PINNED_INPUTS.json` | `ef5139706d319b3a74c53e65c9f5fff1b0001fad0db9921ac6353efcf8787ce2` |
| `FREEZE_STATE.json` | `423e882bb54979de701acfd5f603741e2b6b0bab9f7df24f8eb7e336b305f2fc` |

候选 `SHA256SUMS.txt` 中 75 个条目逐项摘要核对通过。`FREEZE_STATE.json` 明确为 `NOT_FROZEN_BY_DESIGN`；尚无 MAIN 冻结或接受回执。R2 外部交付说明记载了 MAIN 对修复前候选的只读复现，不是对本 R2 候选的接受。

## 复核结果

### 关系闭包：有限 PASS；readiness 判据保持 OPEN

保存的 R5-C01 捕获报告 69 个 source、51 条 assertion（43 条 readiness assertion 加 8 条候选自检）、37 个 consumer、34 个 test、12 个命令和 48 个 evidence，并报告关系闭包检查通过。R5-C03 记录 92 个 pinned input：91 个文件摘要复核、1 个目录观察。R7 模板中的两个陈旧源摘要被明确记录为漂移，而不是伪报匹配。捕获见 `evidence/commands/R5-C01_registry_closure.stdout` 与 `R5-C03_source_lock.stdout`。

43 条 readiness assertion 保持 OPEN、AGGREGATE_NOT_RUN 或 STATIC_ONLY；该静态映射未被表述为运行通过。关系检查通过仅代表候选登记的关系和锚点检查，不证明产品测试已运行或 readiness 断言已满足。

### tool.version：规则方向 PASS；实际身份与执行期 consumer 仍 OPEN

R5-C02 捕获覆盖 `tool.version=OPEN`、未知状态和未满足闭包条件时拒绝普通 H5 PASS；规则登记 `consumer_status=ABSENT`，并明确 H5 为 NO-GO / NOT_RUN / unauthorized。静态求值器不连接 H5，也不产生 readiness verdict。证据见 `evidence/commands/R5-C02_tool_version_gate.stdout` 和 `04_TOOL_VERSION_AND_H5_GATE.md`。

### Route B：计划槽完整；全部 NOT_RUN

Registry 登记 5 组 × 4 槽，共 20 个唯一 Route B 操作槽；60 个 stdout/stderr/exit 计划路径唯一。另登记 5 条基线备份命令。所有槽保持 `PLANNED_NOT_RUN`，EVID 根仍为 `<EVID_UNBOUND>`，包内没有伪造的 Route B 三联。证据与状态见 `03_ROUTE_B_COMMAND_MATRIX.md` 及 Registry 的 `route_b` 字段。

### 路径身份修复：保存证据相符

`tools/path_identity.py` 按 `(dev, ino)` 或 `samefile` 判断同一文件；记录身份不匹配时拒绝。`tools/manifest_core.py` 显式枚举包节点而不跟随符号链接；`tools/verify_candidate_integrity.py` 拒绝符号链接、特殊文件和不可读目录，并以 frozen 模式检查已钉输入和捕获漂移。实现摘要分别为：

- `tools/path_identity.py`: `55c504a631c3118fc2a8ec61070b5ae06e9dfb6e4fa8e0f961233e05f02f7624`
- `tools/verify_candidate_integrity.py`: `3fbc8f2592f148be49eeb2e7f417e880cb0a48aa73fd1344df0b6431b32499fb`
- `tools/checks/check_04_command_binding.py`: `f14095c8092a96800dc2995e8cbb16b60cf3200d65bb793aa059e2e23bc4690f`

最终验证目录中的 recorded/alias 输出字节一致：strict stdout SHA `84eeeb6526c1a697590c5eb794309e26b8c96c278f88cb7d6054797a07fcb05e`、frozen stdout SHA `c43d26e8f413f702acfc7139dece0539c279ac86ad01f38fe2dc7fd0e5910e0d`、command-binding stdout SHA `cb01bb0b7e28c87091ee050d7163871e0bddb841c11742f51b4fb59c80181954`；每组 recorded 与 alias 文件逐字节相同。候选内 R5-C10/C11 捕获另报告 0 drift。回归源码 `test_m04_command_binding.py` 和 `test_m05_integrity_modes.py` 摘要分别为 `7e1c70d2e631491cd68bf5fdc3ce41768c57156ac6fe33cbd481e3424658bc5e` 和 `59542e9e92f91e933b3f2d27469ec9528c5705c043669c04198d46a13dae3ca8`。

## OPEN 边界

- 候选尚未 MAIN 冻结或接受；当前 `FREEZE_STATE.json` 明确如此。
- Route B 全部未执行；PLAN、H5、runtime freeze、EXECUTE、Host 和产品测试均未运行。
- `tool.version` 的精确实际 renderer 身份与执行期 H5 verdict consumer 缺失，状态仍 OPEN。
- 其余 readiness OPEN 项及所需授权仍依候选 `05_OPEN_ITEMS.md` 处理。

本复核未发现候选把这些 OPEN/NOT_RUN 项误报为 NL-011 或 H5 通过。

## MAIN 冻结锚点核对

已对照 `docs/process/NL011_R5_R2_MAIN_FREEZE_AND_DISPOSITION_R1.md` §1 的五个候选锚点与复核对象当前字节：INDEX、SHA256SUMS、Registry、PINNED_INPUTS、FREEZE_STATE 的 SHA-256 均完全一致。因此，本报告的候选范围复核结论适用于 MAIN 冻结的 R2 证据包；这次核对未发现候选字节变化。

MAIN 冻结的是证据包身份并接受路径身份修复，不是 readiness 或 H5 结论。NL-011 仍为 NOT_READY / NOT_PASS；H5 仍为 NO-GO / NOT_RUN / unauthorized。Route B 仍未运行。本节不扩展为 NL-011、H5、NL-014、产品或 V1 PASS。
