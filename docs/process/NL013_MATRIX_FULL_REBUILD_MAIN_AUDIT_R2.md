# NL-013 全矩阵候选 MAIN 交付审计 R2

日期：2026-12-13（Asia/Shanghai）  
状态：`NOT_PASS / MAIN_AUDIT_COMPLETE / NO_INDEPENDENT_REVIEW / NO_SUCCESSOR_PLAN`

本记录审计 ClaudeCode 用户授权续接后交付的候选。它不覆盖候选原件、不重新解释来源语义，也不构成 NL-013、V1、NL-014 或人工验收通过。

## 候选身份与摘要

- 候选：`docs/execution/nl-014-consolidated-acceptance/NL013_MATRIX_FULL_REBUILD_CANDIDATE_R1_20261213_R2/`
- `manifest.json` SHA-256：`fbf37c5e1ed4423b7b972e1b41f5e5ae09f1fac7f1ea831de4e28260d23af150`
- `SHA256SUMS.txt` SHA-256：`94a8e40cf57ffce337474365042c1919f29dbffd8aa71952af4298083792657f`
- `matrix-source.json` SHA-256：`c136e4cc048439505b4a5373ee4d9148d5170f8bdf6185cddce6226e044ac633`
- `validation/gate-report.json` SHA-256：`f3d912b2f049fe58fe6283f221aff6f2cb8268f3e6dab9dc44ea9637af10ee3f`，报告绑定的规范源 SHA 与当前候选 matrix-source 一致。
- 基线 HEAD：`5bfd7ac68990ea59b5ecb89daeaab958ed5a17a8`，与本 MAIN 工作树 HEAD 一致；27 项输入基线均声明匹配。
- 候选自报门：S-01 PASS，S-02 FAIL，S-03 FAIL，S-04 OPEN，S-05 FAIL，S-06…S-09 PASS；整体 NOT_PASS。
- 候选报告 84 项 SHA256SUMS 条目逐项匹配；`verify_package.py` 自报 0 failures，但它的清点口径未发现目录实况差异（见下）。

## MAIN 发现

1. **目录闭包缺口。** 候选冻结清单有 84 项，另加清单本身应为 85 个文件；冻结目录实有 92 个文件，包含 8 个未列入 SHA256SUMS 的 `validation/__pycache__/*.pyc`。这些字节在交付检查时已存在。故 SHA 清单并未覆盖目录内每个文件；S-09 虽在候选报告中标 PASS，MAIN 不接受该 PASS。原目录保持不变，不补写清单、不清除 pyc，不冒称冻结闭包有效。
2. **冻结时间矛盾。** `FREEZE_STATE.json` 声称 `2026-12-13T12:00:00Z` 冻结；MAIN 复核时 UTC 时钟为 `2026-12-13 10:38:40Z`，即标记时间晚于当前时间。收据生成/冻结时间不能作为可信时间证据。候选的文件字节及原时间字段均保留。
3. **内容矩阵阻断如实保留。** S-02 的 Host 来源可达性摘要与显式边不一致，历史终点未分类；S-03 的 STOP_RECORD producer 身份未解析且 Host guards 未编译；S-04 缺 authority stop edges 与可核验时间；S-05 决策表仍有重叠、未分类输入和多失败出口。候选没有填造上游语义，这部分是正确的 fail-closed 处理。
4. **不启动独立复核。** 候选 `FREEZE_STATE.json` 明确 `independent_review_requestable=false`，并引用 R3 重建票要求全部门 PASS、输入 SHA 完整绑定。候选现有 S-02…S-05 非 PASS 且 S-09 闭包不成立；本轮独审请求条件不满足。不得将“已冻结为 NOT_PASS”误报为可审 PASS 候选。

## 后续门与限制

- 当前候选是隔离交付件，但**不接受其自报完整冻结**；所有原件只读保留。
- 上游 source owner / 有权决策者须补足或正式裁定 S-02…S-05 的语义缺口，并产生新 SHA。不能由候选作者根据名称、图示或 MAIN 派生解释猜测补边、guard、authority 时间或失败优先级。
- 下一轮候选需从精确输入 SHA 生成；输出树必须先禁生成 `.pyc` 或将其排除在候选目录之外，再做完整文件闭包、时间来源、S-01…S-09 门核验。仅在所有前置与独审授权门达成后才请求独立复核。
- 不编制 NL-013 后继实施计划；不启动 T-A2、Host、H5、Route B 变异/恢复、网络/GPU/媒体任务。NL-011 readiness 仍 NOT_PASS；NL-014 验收包仍过期，`human_acceptance=false`。

复核命令仅读取候选及 Git 元数据，未写生产源、数据库或媒体；未 reset/clean/stash、提交或推送。
