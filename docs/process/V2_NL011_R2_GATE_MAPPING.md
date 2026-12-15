# NL-011 · MAIN 分段执行对照

本页补充 [冻结清单](V2_NL011_MAIN_FREEZE_R2.json)（SHA256 c72af5bc38b0a62388905d59502fcaf9998dc236baeed302a6843e9cca075187），不改变其任何字节。只澄清 [独审](V2_NL011_ACTIVATION_INDEPENDENT_REVIEW_R2.md) C1 至 C4，不签发运行。

## 复核与授权

R7 第 14、591、615 行的 G-02 由未参与者独立裁定，范围为冻结 R7 与单树补充、R2 和本页组成的执行合同。MAIN 接收结论，独立签发 RES-01 和 A-1。窗口声明在采集 Bash 启动前生成。W-3 根、工具和其他窗内观察由 A-1 产出。独审无需为此预签运行结果。

## 分段调用与停止

MAIN 是分段调用者及停止责任人。保留 R1 历史失配。每段开始从包外复算冻结清单本身、全部 files 与 dependencies，拒绝漏项或漂移。A-1 依原顺序捕获 W-0、ENV、T，使用 R2 合同 steps 原文启动 SRC-00-pre、SRC-00。A-2 必须另签并复核同轮声明、工具锁、来源及 A-1 三联摘要后复用原 EVID，只新增后续步骤。禁止调用要求空目录的离线消费者，禁止复制旧回执或重跑已有 ID。

调用者逐条执行 R7 原始 run_step，不开 errexit。对 R2 每条命令使用以下外层控制流，id 由合同给出，run_step 的参数与命令直接来自相应 steps。执行前拒绝三个目标路径中任何已存在项或符号链接，保留 run_step 内原检查。外层 Bash 子进程非零时调度器停止，不再生成下一命令。R7 其他步骤仍执行原有专门判据，包括 ENV 未设置和路线 B 预期拒绝。

```bash
# 每个 R2 步骤在同一 shell 中，紧接合同原文 run_step 命令
rc=$?
(( rc == 0 )) || exit "$rc"
for suffix in stdout stderr exit; do
  p="$EVID/steps/$id.$suffix"
  [[ -f "$p" && ! -L "$p" ]] || exit 125
done
[[ "$(<"$EVID/steps/$id.exit")" == 0 ]] || exit 125
```

调用者还须逐条检查内容与合同一致才调度下一条。缺失、拒绝、矛盾立即停止。N-GATE 成功仍需 MAIN 单独签发 A-3。

## R7 正文覆盖范围

以 [R2 合同](V2_NL011_RUNTIME_ACTIVATION_R2/V2_NL011_RUNTIME_ACTIVATION_CONTRACT_R2.json) 的 replaced_commands 和 steps 为准。第 421 行及 X-5 只核对实际新 ID，每个一次。旧 ID 不再生成或要求回执。

|旧引用|实际核对|
|---|---|
|§4.5 F2-01、F2-02，§4.6 旧模板|以冻结 R2 SOURCE_LOCK_ROOT_CONTRACT_R2.json 和 SOURCE_LOCK_TEMPLATE_R2.json 核对真实 checkout 83、CAND 56、PREP 66 及 50 条边。旧 28 项只供历史追溯。其他 F2 项照旧。|
|N-00a 至 N-00c|SRC-00-pre 再 SRC-00，包外清单核对先行。|
|N-00d|依次取 SRC-00、SRC-01、SRC-02 本轮锁及摘要。|
|第 525 行 N-10|C/N 真实根就绪后 SRC-01 再 SRC-02，按合同运行 N-GATE。|
|第 528 行 N-13 的 N-00 前置|由成功的 SRC-00-pre、SRC-00 承接，保留 N-11、T-01 至 T-21、两条 PATH 及原判据。|

N-01 至 N-09、N-11 至 N-13、T-22 保留。不得从替身、离线结果或本表推断生产通过。
