# NL-011 V2 Host Driver Contention · R11 聚焦证据回执

日期：2026-12-11（Asia/Shanghai）  
协调者 / 窗口宣布者：MAIN  
证据目录：`docs/execution/nl-011-queue-recovery/round11-evidence/`

## 1. 结论范围

R11 完成 H5 输入稳定窗口的聚焦测试、两项 typecheck 与 82 项负向变异收集。聚焦测试和 typecheck 在只读稳定窗口内运行；变异器在窗口关闭后运行，因为它会暂时写入受保护源文件。最终开/关/变异后快照全部逐字节一致。

此回执不构造 unsigned candidate，不运行 build、prepare、capture、freeze、sign、EXECUTE、Host、浏览器、媒体或渲染，不声明 NL-011、H5、NL-014 或 V1 通过。

## 2. 稳定窗口与输入范围

- 开窗：`2026-12-11T00:50:34+08:00`
- 关窗：`2026-12-11T00:53:04+08:00`
- 范围定义：`round11-evidence/scope-definition.txt`，SHA-256 `01c659330e502c464b642434080f1f74d201d8deb46708d77dbe3e3f5823de08`
- 输入并集：622 条路径；闭包清单由 `nl011-v2-freeze.ts` 唯一 `REQUIRED_CLOSURE_FILES` 解析，为 26 条。
- 开窗/关窗 `git status --porcelain --untracked-files=all` 原始输出各 10,534 字节，逐字节一致。
- 开窗/关窗逐文件清单均为 623 行（含表头），路径、字节数、SHA-256 全部相同；`status-diff.txt` 与 `scope-diff.txt` 均为空。
- 依赖输入中的 `package.json`、`pnpm-lock.yaml` 和 `tsconfig.json` 在上述范围清单中按字节钉住。本票没有物化准备副本，依赖树 escaping/broken-link 审计留待候选准备票。

## 3. 稳定窗口命令

| 命令 | 退出 | 结果 |
|---|---:|---|
| NL-011 V2 聚焦 11 文件 Vitest 命令（见 `focused-tests.txt`） | 0 | 11 文件 / 147 测试通过 |
| `npx tsc -p docs/execution/nl-011-queue-recovery/tsconfig.driver.json --noEmit` | 0 | 无诊断 |
| `npx tsc --noEmit` | 0 | 无诊断 |

对应 `.log` 与 `.txt` 孪生逐字节一致。窗口时间和原始输出保存在 `window-open.*`、`focused-tests.*`、`typecheck-driver.*`、`typecheck-root.*`、`window-close.*`。

## 4. 窗口后负向变异收集

命令：

```text
python3 -u docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.py \
  --out docs/execution/nl-011-queue-recovery/round11-evidence/mutation-report.json \
  --reports-dir docs/execution/nl-011-queue-recovery/round11-evidence/mutation-reports
```

退出码 0；82 条变异全部按预期由定点测试拒绝（每项子测试 exit 1），82/82 源文件恢复成功，82/82 断言归因 exact，problem 数 0，顶层 `failures=[]`。收集器报告 164 个逐条 JSON/log 产物。

变异结束后再次采样：路径数 622、闭包数 26；status 与开窗字节一致，逐文件清单与开窗逐字节一致。`integrity-result.json` 汇总 10 项检查全部 true。

## 5. 完整性

`round11-evidence/SHA256SUMS.txt` 覆盖 197 个证据文件；在证据目录中执行 `sha256sum -c SHA256SUMS.txt`：**197/197 OK，exit 0**。清单自身 SHA-256：`590e57ab206ed796bb854b67f5a8530f08b1f017b36d7db98506f379784057e8`。

## 6. 后续缺口

- 这是 H5 的聚焦验证证据，不是 NL-011 V2 整体验收；实际候选构造与准备副本审计、capture、独立 freeze 和后续授权均未执行。
- 不触碰 h4 现场、h4 已消费的 EXECUTE、历史证据或其他 NL-010/NL-013 路径。
- 后续若要形成 H5 candidate，须另行满足相应候选路径授权和证据边界；本回执不将其视为已批准。
