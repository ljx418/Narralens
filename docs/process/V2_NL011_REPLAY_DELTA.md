# NL-011 · 从空隔离目录验证执行顺序

[第二窗口](V2_NL011_SECOND_STOP.md)失败后，保留 [上次增量](V2_NL011_WINDOW_DELTA.md) 的约束和原始记录。以下为离线结果，未启动第三窗口，未签运行授权。另见[后续驱动路径与警告冲突](V2_NL011_PLAN_DELTA.md)。

## 两种测试各自证明的范围

1. 用第二窗口 C/N 记录及真实只读入口对 83、56、66 项重新检查，临时证据通过 N-GATE。摘要按原顺序、换行连接及 UTF-8 计算。错误集合摘要在 SRC-01、非零退出在 N-13、资源越限在 N-11 停止，无后续步骤。回放记录峰值，不补写第二窗口的缺失数据。回归摘要 /tmp/nl-v2-1545/replay/regression-20261215-172931/regression-summary.json，SHA256 57922ea6ec0e5d33d5613a8b6097b549f7d3a36fe87f56bd9b38d6913d05e3dd。
2. MAIN 的 main-order.py 替换外部命令、前置检查和监控，从空目录逐步放入模拟产物，按新路径重算候选编号及清单摘要。原先在文件生成前读取、读取前判断均被测试捕获。修订后 C-1 和 C-3 各自在命令结束后加载再判断，模拟走到 N-GATE。此测试仅验证控制流。真实身份、端口、各路径和资源需新窗口重测。

## 新窗口约束

目录 /tmp/nl-v2-1545。原 R2 主冻结、包、工具和 run_step 命令保持原值。只接受新 R3 三份授权与回执的精确 SHA 组合。独审通过后由 MAIN 逐次签发。A-2 唯一入口 runr3.py，沿用原窗口和父进程校验、受限子进程、精确清单路径、T-22 与资源保护。新启用监控峰值落盘。N-GATE 成功后仍停止，freeze-r3.py 只记录供独审的实根。X 另签。不得启动 PLAN 或借用旧证据。

```text
18f64ba081494e8c95b1decb3ecba636824c668275419786b05b05bce3bda4ce  a1r3.py
226c482a2066925d713903e66526c673c37f3a0523dfacff28206f877def4f5d  authr3.py
274c4adbb07dfe59e3f63e805ebdf1d4e1818b008c00bb86bb0aa589b4515b46  verifyr3.py
77164f305e7a4003ff8c70cca23aa83c4b9930a30a70d5dfd3dee17afa0a3640  issue-r3.py
880249f7d20bde27896df71bcf91f862ba852ce539e9d3c9a595d18591dbe0d5  go-r3.sh
9fa4cb7729faf6dc64b36e4976d788c7a024415308dea423bbc555e13dd76f58  a2replay.py
b9ab9e1896764e2acb29c53b604cbe5f46eac73b2cbda1c4bc328b0b698893b4  runr3.py
ade7dc3772826b5123df0eb610e9deeaa32de7006ef30bd4f0eadf8de122c844  closer3.py
b1a131620a5aba8360f0ee23600fe7f3b530b7bbe9812c39337bc3007be18d17  freeze-r3.py
d85bb97bacd8d8a13c7a777304d7a8b3342fc44677a7f33dd6e215842eb90e8d  main-order.py
1d52df0b57066613a3fdbf16d67a694dc46627dbe21165025d6195acfb9f9bbc  warnprobe.py
29722b507323e6ae28e76c60e555c20be4f5ae9aa3dcff2ee1784fc13592cb7a  probe.mjs
```

副本与回归摘要保存在 ~/.local/state/nl011-replay-2ff3587。MAIN 另以临时根 replay/main-173000 复核，N-GATE stdout SHA256 为 b30799cbe5c8cf0894808c67ae333ef35223dec30306ff480c04200806c91a2b。runr3 在启动和运行期间按实际可用内存加空闲交换空间核对预算，C-1 结束后再次检查端口。内部历史计算包含已用交换量，仅作附加检查，不用其数值报告实际可用量。
