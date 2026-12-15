# NL-011 · 第三窗口渲染器身份对照

本次只读取工具版本和文件，不做编码。代理判断使用合成记录。尚无真实物化记录、原生预览、H5 或 E-1 结果。

## 原窗口 T-11

[实根清单](V2_NL011_A2_REAL_ROOTS.json) 绑定的 environment/T-11.stdout 摘要为 696f6e8af01175808e39b69940b8c80a7aa945e26ccabd0819115df2c0616e30。调用 [代理代码](../../src/host/materialize/proxy-renderer.ts) 的 nodeProxyToolHost.resolve、digest 和 readProxyToolVersion，三项与启动窗口相同。

| 字段 | 实测 |
|---|---|
| binary_path | /usr/bin/ffmpeg |
| version | ffmpeg version 6.1.1-3ubuntu5 |
| binary_sha256 | ed16af623947494a72e284b6eb8ff225f2da22b38b5d5069c2fd4b4ba3384e41 |

## 为什么还要核实物化记录

直接调用[冻结的 judgeProxyRendererIdentity](../execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts)，保持模拟记录的产物摘要、物化 ID 和来源相同。unknown 和错误产物返回 REFUSED，缺版本或缺二进制摘要返回 OPEN。把工具摘要改为 64 个零、版本改成 ffmpeg version invalid 或路径改成 /another/ffmpeg，三项分别仍返回 BOUND。这里测试的是判断函数的能力边界，没有发现真实产物被替换。

MAIN 在冻结判断外与本轮 T-11 精确核对三项。合成正例通过，七个反例均拒绝。真实执行后须先核对 PREP 与归档下 renderer-identity.json 原始字节，再核对代理事实和上述三项。任何不符保留证据，不能据单一 BOUND 宣布 H5 通过。原生腿、当轮物化记录和实物摘要仍按[执行依赖](V2_NL011_EXECUTION_DEPENDENCIES_R1.md)核查。

## 同窗口复核

本机目录 ~/.local/state/nl011-replay-2ff3587，工作目录为项目主目录。工具探针 toolcheck.mjs 的 SHA256 为 ee235e176041b262a9da28a94a56028f476f42455d9e54be75d68bd8d3b8aefb。check-proxy.mjs 的 SHA256 为 2ac5cd95cc8df728bf80d5c0ad14a4e477ee832a341c185029aab282d2fe0f77。仅在当前窗口使用，换轮必须重新绑定证据。

```bash
node --import tsx ~/.local/state/nl011-replay-2ff3587/check-proxy.mjs --test
```

去掉 --test 只适用于 E-1 结束且原始文件和归档均已就绪后。该命令未执行。
