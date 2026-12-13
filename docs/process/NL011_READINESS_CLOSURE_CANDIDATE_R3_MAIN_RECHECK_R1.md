# NL-011 R3 候选 MAIN 独立复核记录 R1

日期：2026-12-13（Asia/Shanghai）  
复核者：MAIN（非候选作者）  
对象：`docs/process/NL011_READINESS_CLOSURE_CANDIDATE_R3/`  
冻结收据：[NL011 R3 MAIN freeze R1](NL011_READINESS_CLOSURE_CANDIDATE_R3_FREEZE_MAIN_R1.json)

## 结论边界

R3 定点修复候选现已由 MAIN 固定，待另一位未参与者独立复核。MAIN 的复跑证明候选封包、四组修复回归与捕获绑定在复核时通过；这**不**证明 readiness 已闭合。R3 自身结论仍为 `NOT_READY / NL-011 NOT_PASS`，H5 仍 `NO-GO / NOT_RUN / 未授权`。

## 候选身份

| 项 | 值 |
|---|---|
| Branch / HEAD | `migration/m2.2-coordinator-persistence` / `5bfd7ac68990ea59b5ecb89daeaab958ed5a17a8` |
| INDEX | SHA-256 `350d9f03affcdcc4303f614ab798f045f3ac332ddb2daa908d099ce5e41057dc`；51 listed files |
| SHA256SUMS | SHA-256 `64adcbcc736e3741f34c806c7bc71f97713aa50d64ee19431b9dbf6b074d7120` |
| PINNED_INPUTS | SHA-256 `d5eee83fb3a95994521cfd7edf392b4bc8e8f0982ae49bba218e71e1d0fdc22c` |
| FREEZE_STATE | SHA-256 `7957ae0164badcf2b451d017ed05465b8010b932ba3a404d8bdf23c761fe9325`；作者声明 `CANDIDATE_FOR_MAIN_REVIEW`，readiness/H5/review flags 均 false |
| INDEX 条目数 / 目录实际文件 | 51 / 53（后两项为 INDEX 与 SHA256SUMS 自身） |

## MAIN 实际重跑结果

以下命令由 MAIN 在该固定候选目录实际运行，均 exit 0：

| 命令 | 结果 |
|---|---|
| `python3 tools/verify_candidate_integrity.py --mode strict` | `PASS: strict verification succeeded (51 listed files, 0 drift)` |
| `python3 tools/verify_candidate_integrity.py --mode frozen` | `PASS: frozen verification succeeded (51 listed files, 0 drift)` |
| `python3 tools/checks/check_04_command_binding.py` | `PASS: 7 capture(s) are bound to their argv, outputs and input digests` |
| `python3 tools/regression/test_m01_tool_version_gate.py` | PASS |
| `python3 tools/regression/test_m02_bidirectional_closure.py` | PASS |
| `python3 tools/regression/test_m03_integrity_modes.py` | PASS |
| `python3 tools/regression/test_m04_command_binding.py` | PASS |
| `(cd docs/process/NL011_READINESS_CLOSURE_CANDIDATE_R3_HISTORY_ARCHIVE && sha256sum -c SHA256SUMS.txt)` | PASS；清单 94 项与归档文件逐项匹配，包含 92 个捕获四件套文件 |

最终候选捕获 ID 为 `R3-31`…`R3-37`，每项 exit=0。旧 `R3-08`…`R3-30` 共 23 项已归档；`R3-01`…`R3-07` 的 28 个文件缺失事实被披露，未重建。MAIN 复算 `04_OPEN_ITEMS_R3.md` 为 OPN-01…OPN-28 共 28 项；回归注册表有 43 条 assertion，其中 OPEN=41、AGGREGATE_NOT_RUN=1、STATIC_ONLY=1，关闭数为 0。

## 30→28 计数矛盾处置

第一版交付的 `00_EXECUTION_SUMMARY.md` §0 报 30 项，而同一摘要 §5 与唯一清单 OPN-01…OPN-28 合计 28 项。MAIN 拒绝冻结该版本，并由 ClaudeCode 仅修正 §0 计数、增加 M01 的两条防复发回归；受摘要影响的命令用唯一新 ID `R3-31`…`R3-37` 重捕，旧捕获移入包外归档并附 SHA 清单及取代映射。最终候选摘要 §0 与 §5 均写 28，MAIN 复跑新增回归通过。没有覆盖或重建失败历史。

## 待独立复核与剩余工作

独立复核须复核 R2 findings 的定点修复、计数防复发、完整性 checker 的负例/实际候选正控、双向关系锚点、命令输入/输出绑定、归档与声明范围。候选仍有 28 项 OPEN/NOT_RUN 类未关闭项；43 条 assertion 均未关闭。即使独立复核确认 R3 票内修复 PASS，也只表示**候选交付质量**达到该票范围，不能关闭 readiness assertion、启动 PLAN/H5 或宣告 NL-011 阶段通过。

未参与者独审为 PENDING；任何 PLAN、runtime freeze、EXECUTE、H5、Host 写入、网络、GPU、媒体渲染及高资源运行均未执行或授权。
