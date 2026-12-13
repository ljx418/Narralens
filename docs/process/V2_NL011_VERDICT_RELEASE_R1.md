# MAIN ReleaseAssignment · NL-011 H5 判据首段实现

所有者：此 Run 唯一 ClaudeCode writer，复用已交付核对票的终端。实施根 C:\workSpace\videoWorkLine\Narralens-agents\main-integration，HEAD fe665c32c491d2acc526fa4f05d334e58e436841。开工核 HEAD、读取适用 AGENTS、保留原有 dirty/untracked 工作。固定原始两文件 SHA：driver a4adf16ddf4c2eb4796927a6a543dcff3699e956302e3e0f1a0afbee567fd63a，verdicts 536ea1a2ebb6ad8167fb2d1537e4f71582500622320420089304d10f669229fa。不一致停并回报。

架构裁决：按实际产物区分代理与原生 renderer，两者不可互证。代理 materialize 证据绑定对应 proxy；实际 H5 原生 preview 证据绑定对应预览产物、job/source 与产生它的真实 Chromium/ffmpeg（及实际使用工具）的精确身份。R4 保留并只作为代理落盘证据。不签例外，OPEN_BLOCKS_PASS。下一候选输入按 MAIN R4 disposition，R5/R7 历史原件保持。

本票实现真实执行期 fail-closed 消费边界。只许写实施根 docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts、nl011-v2-materialize-host-verdicts.ts，以及同目录新建 nl011-v2-renderer-identity-verdict.contract.test.ts；文档根允许新写 docs/process/V2_NL011_VERDICT_WORKER_RECEIPT_R1.md。用实际 driver 端结果汇总调用纯判据，确保缺代理身份、缺原生身份、unknown 和与本轮产物绑定不符显式失败且阻止整体成功。任何尚无真实来源的字段必须留 OPEN/缺失，不从版本横幅、缓存、计划文件或调用者给的通过布尔值补值。测试可用 fixture 验证输入形状和判据极性，证据不得标成执行期闭合。核对实际退出路径与 summary verdicts，保持其它门和 PLAN 行为。给 MAIN 下一票列原生与代理的最小源码合同及写入范围。本票不动受保护 DTO、DB 或 renderer。

仅运行纯判据或静态相关验证，先确认不启动 Host。不得运行真实 PLAN、H5、Route B、Host、下载、重型渲染或 GPU，不提交推送、不改既有冻结回执、不自行放行。发生 429 停止。交付原始与最终 SHA、逐文件 diff、命令结果、消费者接线证据、未运行项。当前票通过也只证明执行期拒绝接线，NL-011 readiness 与 H5 仍不签。
