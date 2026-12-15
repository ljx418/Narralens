# NL-011 · Chromium 身份修复与真实复验范围

[第四窗口原始结论](V2_NL011_E1_RESULT_R4.json) · [新激活清单](V2_NL011_MAIN_FREEZE_R3.json) · [原 12 项](V2_NL011_EXECUTION_DEPENDENCIES_R1.md)

运行轮次 R4 与入口版本 R3 分别计数。R4 在 700194d 执行，18/19。真实 90 帧预览的五个部分齐全，原生回执只含 ffmpeg、ffprobe。代理版本来自物化记录，已对照 T-11。旧回执不追加推定值。第四轮关闭时 141 组三联完整，无额外写入。F-1 消息摘要有抄写差异，冻结使用的是原件实算值，见结果 F1。

## 执行路径

Playwright 1228 在 Linux 启动 chrome-headless-shell。修复前 renderToolKind 对该实际绝对路径返回 null。ClaudeCode ctx_bf62a895f7d1 补充精确名称与反例。MAIN 只更新 openfilm-render-pin.json 中对应的模块摘要。保留目录规则、启动成功判定、二进制重读、预览回执与最终消费者。没有让旧回执变绿。

C11 media-process-policy.mjs → NativeRenderer → preview-prepared-source.ts → C09 持久回执 → nl011-v2-materialize-host-driver.ts → judgeNativeRendererIdentity。MAIN 在安装进程策略后使用 spawnSync 对真实 shell 执行 --version，退出 0，Google Chrome for Testing 149.0.7827.55，观察到 chromium，SHA-256 为 670ba079b75107746ba41abad131180a31a7c7219aa1bd4061fb471f4535d541。这只验证捕获路径，未证明新一轮预览使用该程序。

## 候选边界及复核

基线 f0ba31c。只准更换 [R3 来源合同](V2_NL011_RUNTIME_ACTIVATION_R3/SOURCE_LOCK_ROOT_CONTRACT_R2.json) 的 repair_scope 中三条，保留其余 80 条、50 条边和 83/56/66 三根。R3 目录沿用 R2 入口文件名，旧 R2 冻结目录不改动。脚本独审基于新摘要，拒绝直接从工作树重新信任全部文件。

| 原登记后缀 | 结论及下一步 |
|---|---|
| R2-01 | 保留原 75 项身份裁定。15 项历史冻结按原单树规则复核。 |
| DRIFT-SRC-02 | 保留 materialize-service.ts 4b31ed0a，按新三根检查。 |
| DRIFT-SRC-03 | 保留 materialization-store.ts 31c8c11c，真实版本须取同轮 tool_json。 |
| 07 | 历史 64 例不抵扣。本轮重测身份、离线保护及判据。 |
| 09 | 入口和拒绝路径已离线校验，运行期消费待下轮执行。 |
| 06 | checkout 83/83，50/50，运行副本未生成。 |
| 08 | 新清单需未参与者复核及 G-02。 |
| 05 | 新授权前不得创建运行根，A-1 须覆盖 ENV-22。 |
| 03 | 新 A-2 需核实复制后的 pin、源码、两库和闭包。 |
| 02 | 第四轮 27 步通过，新候选需按原合同逐项执行。 |
| 04 | 第四轮双审和冻结有效范围仅为原候选，下一轮重新核对。 |
| 01 | 第四轮原生身份拒绝。新一轮须实际记录浏览器与 FFmpeg，核实代理版本、产物、字幕解码及收尾，任何 OPEN 禁止普通通过。 |

## 实测

在主目录使用 node_modules/.bin/vitest run --config vitest.config.ts，附 --pool=threads --poolOptions.threads.singleThread=true。native-preview-tool-identity、offline-guard、nl011-v2-renderer-identity-verdict.contract 分别 27、8、37 项通过。R3 目录用 node 逐个执行 n_branch_gate.v4.test.mjs、activation_package_binding.test.mjs、activation_ledger_integration_r2.test.mjs，依次通过 14、14、9 个场景，正例只到 PLAN 替身。verify_activation_package.v1.mjs 对 MAIN 清单 12/12 一致。

旧 pin 与新源码组合的首次媒体测试有 30 项失败，818 项通过，70 项跳过。下次变更先同时准备模块和 pin，再启动完整媒体套件，避免混合输入。

同一候选的 preview-prepared-source.test.ts 实际生成了 90 帧、3 秒 H.264/AAC。MAIN 复算所有五项文件 SHA 与回执一致，实读 Chromium、FFmpeg、FFprobe 三个二进制摘要与回执一致。ffmpeg -xerror 对视频与音轨完整解码退出 0。VTT 三条覆盖 0 至 3 秒，按故事板计时，未证明语音对齐。仅限媒体回归，不能替代 H5 四生产者运行。

- 测试回执 SHA-256 为 a61c4b3b01d8ecb541890fcddcd3789236d6a1c3fe256974c4645765436032f5
- 预览 SHA-256 为 16413a94195f1d85801a3d5c16409488ba1017cad52fb5722155b841decdc9cb

更新 pin 后复测 tests/agent-driven/media，76 文件通过，916 例通过，2 例跳过（committed-render-phases、native-render-checkpoints 各一例）。日志及诊断样本存于本机 ~/.local/state/nl011-r3-media-1797332299077/，media-with-fix.txt 的 SHA-256 为 1d778846b0a965e7db246239e9c18339ff7dc3123d842e7f2e15780a6dc1cea8。定向与整套测试有重叠，不累加。

对上述两项用 NARRALENS_PHASE_REAL_TOOLS=1 和 NARRALENS_CROSS_FILESYSTEM_TEST_ROOT 指向 Windows 临时目录，筛选 the real tools 与 publishes Windows-staged bytes 单独复测，2/2 通过。真实编码检查与 Windows 至 Linux 缓存发布均成功。合计覆盖该套件 918 个不同用例。
