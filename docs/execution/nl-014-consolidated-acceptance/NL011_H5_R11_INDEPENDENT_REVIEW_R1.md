# NL-011 H5 R11 稳定窗口独立复核 R1

日期：2026-12-11（Asia/Shanghai）  
复核范围：仅 `round11-evidence/`、R11 回执及 `MAIN_COORDINATION_NOTES.md` §79。  
限制：只读检查；未运行测试、候选构造、Host 或受控执行；未改动旧证据。

## 结论

| 事项 | 结论 |
|---|---|
| H5 R11 稳定输入窗口 | **可接受：稳定窗口验证完成** |
| 82 项 mutation 的恢复与失败标题集合 | **可接受：82/82 恢复，失败标题集合与预期相符** |
| 82 项 mutation 的语义级 exact attribution 声明 | **MAJOR：现有证据不足以支持** |
| H5 candidate / NL-011 阶段 | **NOT_RUN / 未通过** |

稳定窗口结论仅指输入范围在开窗、关窗与变异恢复后保持字节稳定，且窗口内聚焦测试与两项 typecheck 有真实 exit 记录。它不表示已构造 H5 candidate、运行 Host/EXECUTE，或完成 NL-011 验收。

## 稳定窗口证据核验

- `round11-evidence/SHA256SUMS.txt` 有 **197 个唯一条目**。独立逐条核算为 197/197 哈希相符，无缺失文件或重复路径。清单摘要为 `590e57ab206ed796bb854b67f5a8530f08b1f017b36d7db98506f379784057e8`；R11 回执 SHA-256 为 `8f67c608e9c7f422d68e834f90e6967015026e19e65fa851dec886ca72f81fb0`。
- `scope-manifest-open.tsv`、`scope-manifest-close.tsv`、`scope-manifest-post-mutation.tsv` 逐字节相同：623 行含表头，即 622 条输入路径，其中闭包 26 条。
- 开窗、关窗、变异后 `git status` 快照逐字节相同；`scope-diff.txt` 与 `status-diff.txt` 均为空。开关日志均记录 status exit 0、10,534 字节，时间与窗口声明相符。
- `focused-tests.txt`：11 个文件、147 个测试，`EXIT: 0`。`typecheck-driver.txt` 与 `typecheck-root.txt` 均记录 `EXIT: 0`。三项命令的开始/结束时间均落在 00:50:34–00:53:04 +08:00 的稳定窗口内。
- 首次完整性检查因 `.log` / `.txt` 孪生文件尚未齐备而失败，结果保留在 `integrity-check.txt`。第二次检查 `integrity-check-r2.txt` 为 `all_pass: true`、10 项均 true、exit 0；对应自检结果与当前证据文件一致。

以上证据足以支持“R11 稳定窗口验证完成”。

## Mutation 核验与 MAJOR

独立解析 `mutation-report.json` 及其子报告确认：

- **82 个唯一 mutation**；164 个 JSON / log 子报告均存在。
- 82/82 记录为 `exit_code=1`、`restored=true`，且 `sha_before == sha_after`。
- `expected_red` 与 `observed_red` 的集合逐项相同；`expected_green` 均未红；顶层 `failures=[]`，每项 `problems=[]`、`suite_errors=[]`。
- 变异后的 scope 与 status 快照恢复到开窗字节。

但 `attribution: exact` 只证明失败测试标题集合精确，不等于目标断言确实因目标规则而失败。`nl011-v2-mutation-attribution.py::compare_red_sets` 只比较两个标题集合；mutation collector 调用该比较，但没有调用同一模块中可用的 failure-class / failure-site 提取与比较函数。因此异常也可能以正确测试标题出现在 `observed_red` 中，并被报告成 `exact`。

两例实际记录：

1. `closure-coverage-ignores-the-materialized-tree`：标题 `a closure that misses the materialized dependency tree is refused` 的失败类型是 `TypeError: Cannot read properties of undefined (reading 'value')`。这证明变异令测试失败，但没有证明 coverage guard 按预期拒绝缺失 dependency tree。
2. `a-producer-may-not-be-observed-at-all`：标题 `a producer's job has to be a job of this round, taken once, ending where it should` 的失败类型是 `TypeError: Cannot read properties of undefined (reading 'ok')`，同样不是目标 guard refusal 断言。

据此，对“82/82 mutation 语义级 exact attribution”的证据声明记 **MAJOR**。它只影响 mutation attribution 结论，不推翻已独立验证的窗口字节稳定、147 个聚焦测试和两项 typecheck。不得把报告中现有 `attribution: exact` 泛化为语义级精确归因。

## 后续建议与边界

下一轮 mutation 票应为每项变异冻结预期失败类别及测试文件/断言位置；collector 逐项比较失败标题、类别与位置，并要求预期保持绿色的测试不变。TypeError、setup/precondition 错误或文件收集错误不得自动满足目标断言。修订后只对受影响的归因检查补证，并保留 R11 原始报告与当前失败日志；不要覆盖 R11 证据。

本复核不授权或证明 H5 candidate 构造、prepare、capture、freeze、sign、EXECUTE 或 NL-011 PASS。上述工作仍需 NL-010 稳定边界、相应独立冻结与单独执行授权。
