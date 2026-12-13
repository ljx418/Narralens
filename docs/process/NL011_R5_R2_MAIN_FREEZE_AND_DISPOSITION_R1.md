# NL-011 R5 R2 MAIN 冻结与处置 R1

日期：2026-12-13（Asia/Shanghai）  
状态：MAIN 已选择并冻结本候选字节用于独立复核；NL-011 readiness 仍 NOT_READY / NOT_PASS。  
边界：本收据只冻结证据包身份并处理路径身份缺陷；不授权 PLAN、runtime freeze、EXECUTE、H5、Route B 变异/恢复、Host 写入、网络、GPU、媒体渲染或产品全套测试。

## 1. 唯一受审候选与字节锚点

- 候选：`docs/process/NL011_READINESS_CLOSURE_CANDIDATE_R5_20261213_R2/`
- `INDEX.json` SHA-256：`c5389605d273cd5bd541dd77fd6276d159411b2e3fb6aa537373b6143bf09481`
- `SHA256SUMS.txt` SHA-256：`b3a586b5cb100e7160129f10110166c1c57e36b3a0251af8cc47291daaed1071`
- Registry SHA-256：`265daba35f3142830b4ed62cef95baf6966d217a3295e32840d6a0524b09eda6`
- `PINNED_INPUTS.json` SHA-256：`ef5139706d319b3a74c53e65c9f5fff1b0001fad0db9921ac6353efcf8787ce2`
- `FREEZE_STATE.json` SHA-256：`423e882bb54979de701acfd5f603741e2b6b0bab9f7df24f8eb7e336b305f2fc`
- `INDEX.json` 声明 75 个文件；作者交付和 MAIN 重跑 strict/frozen 均为 75 项、0 drift。

修复前 `NL011_READINESS_CLOSURE_CANDIDATE_R5_20261213/` 保留为历史候选；它不是本次受审版本。此收据冻结 R2 目录的当前字节，候选内部 `FREEZE_STATE.json` 仍如实保持 `NOT_FROZEN_BY_DESIGN`，不作篡改。MAIN 冻结的对象是证据包字节与路径身份，不是 readiness 或 H5 结论。

## 2. MAIN 处置：路径身份规则

MAIN 接受 R2 的路径身份策略并关闭项目级缺陷 `OPN-R5-R2-01`：记录了 `(dev, ino)` 时必须匹配本地文件系统身份；记录身份不匹配时失败关闭，不回退到路径拼写；没有记录身份时，仅在两端路径存在且 `os.path.samefile` 为真时视为同一对象。仅路径名称相同不构成身份。R2 仍拒绝符号链接候选根及包树内符号链接节点。

依据：R2 `tools/path_identity.py`；M04/M05 负例与正例；包外 `NL011_READINESS_CLOSURE_CANDIDATE_R5_R2_FINAL_VERIFICATION_R1/` 中 recorded / alias 两种拼写下 strict、frozen、command binding 三组输出逐字节一致且 exit 0；独立复核报告见 `NL011_R5_R2_INDEPENDENT_REVIEW_R1.md`。旧 R5 候选和其原始错误不改写。

## 3. 候选结论（与阶段结论分开）

- 候选静态闭包、路径兼容性、记录完整性：独立复核结论 PASS，BLOCKER=0 / MAJOR=0 / MINOR=0；仅对候选准确性、边界和保存证据有效。
- NL-011 readiness：`NOT_READY / NOT_PASS`。候选内 12 条 OPEN 保持原样。`tool.version` 实际 renderer 身份与 H5 verdict consumer 未具备；不得把求值器拒绝规则当成真实生产消费者。
- H5：`NO-GO / NOT_RUN / unauthorized`。
- Route B：20 个操作槽 + 5 条备份均 `PLANNED_NOT_RUN`，无三联执行回执。
- MAIN 接受：仅接受 R2 字节作为本轮受审候选并接受路径身份修复；不表示 NL-011/H5 通过。
- 人工验收：`false`，集中到 NL-014。

## 4. 本候选余下 OPEN 项

保留 R2 registry 中 12 条 OPEN，含 `OPN-R5-01…09`、`OPN-R5-R2-01` 的候选时点记录、以及 `OPN-R5-DRIFT-SRC-02/03`。其中 `OPN-R5-R2-01` 已由本 MAIN 处置在项目层面关闭；候选内部 OPEN 仅是冻结时点记录，不回写候选或其 manifest。其他 open items 继续按其 owner 与授权条件处理；不因本收据清零。

## 5. 禁止推导

不得将包完整性 PASS、候选范围独审 PASS、MAIN 冻结或路径缺陷关闭推导为 NL-011 readiness、H5、NL-013、NL-014、V1 或产品全量通过。不得据此运行 H5、PLAN、Route B、Host、T-A2 或恢复已停的 NL-013 ClaudeCode 派工。
