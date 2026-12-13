# NL-011 · 渲染产物身份绑定设计

下一张实现票以现行 [判据实施票](V2_NL011_VERDICT_RELEASE_R1.md) 的实际交付为基线。以下是 MAIN 核对的接口落点，尚未批准改公共合同。

1. 代理产物沿 ProxyRenderer → setProxyAndTool → materialization read → H5 driver 提供证据。保留 R4 的原子落盘与旧行处理。新增的身份必须来自本轮实际调用的二进制，绑定 materialization ID、proxy digest、工具解析后的精确身份；旧行可以读取，缺证据的行不能满足 H5。
2. 原生预览沿 openfilm-render-worker → NativeRenderer.render → PreviewPreparedSourceService → PreparedPreviewReceipt → H5 的预览证据读取。当前 preview-prepared-source.ts:505 丢弃 render 返回值，后续候选须在这里保留来自实际 worker 的身份。openfilm-render-worker.mjs:359 的常规分支与 :365 的 checkpoint 分支分别核对。现有 checkpoint identity 是缓存键，不能直接当作每次实际渲染的运行回执。
3. 在已存在的 preview receipt 内做向后兼容扩展，身份和对应 preview 哈希进入同一 canonical receipt digest，并核对现行 project/run/source/job/attempt 绑定。身份未齐时保持缺证据。旧收据不补写，旧数据的读取/审核兼容须保留；不新增状态源。
4. 实施前由 MAIN 确认实际 Chromium 和 ffmpeg（以及该路径实际调用的其它工具）的解析及调用点，核对普通和 checkpoint 分支的覆盖。工具清单、版本横幅、路径搜索或已有安装的摘要不能单独证明执行了该工具。
5. 独立复核至少涵盖缺身份、未知身份、跨 preview/job/source 重用、产物错配、旧收据正常读取、代理证据不能代替原生证据。纯判据通过与当前输出凭证通过分别登记；真实窗口与授权沿 NL-011 原合同。

## 原生工具接缝复核

- 本地 OpenFilm 源码显示，`render.mjs` 通过 `host.launch()` 启动浏览器，默认走 Playwright 的 headless shell。现有 `nativeRuntimeIdentity()` 遍历安装树，记录下载目录与媒体工具摘要。这是 checkpoint 缓存键，不能证明本轮启动了哪个浏览器，可继续用于缓存。
- 实现优先评估已有 `installMediaProcessPolicy()`。它在导入 OpenFilm 前安装，覆盖 `spawn`、`spawnSync` 和 `execFile`，因而可在同一个受控调用边界识别实际命令。Worker 只向 Host 传回规范化的工具类别、实际二进制路径与 SHA，禁止把 argv 或环境传进收据。对 PATH 命令须把解析后的绝对路径用于进程启动，保留现有本地媒体参数和进程组约束。重复启动同一工具可以归为同一身份，出现同类不同执行体则保留未绑定，禁止任选一个。
- 原生预览携带同一渲染尝试的返回身份，并绑定同一 preview 产物摘要和 canonical receipt digest。旧收据继续可读。与首票对接时检查 `renderer_identity` 的形状和读取边界，避免默认测试只覆盖手填 fixture。Checkpoint 全命中时，本轮可能不再启动浏览器，缓存身份不可直接充当实际启动证据，应保持身份未绑定，直至证据合同覆盖缓存来源。
- 本票触及 Worker 或其受校验依赖时，必须同步复核 `openfilm-render-pin.json` 的实际 SHA；不改 OpenFilm upstream lock 或 vendor 字节。限定为身份捕获与收据传递的生产接缝，独审前查明是否有其他 pin 的消费者。
