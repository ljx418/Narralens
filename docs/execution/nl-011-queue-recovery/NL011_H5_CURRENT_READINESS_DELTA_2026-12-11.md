# NL-011 H5 · 当前准备度增量核对（只读）

时间：2026-12-11。用途：在 NL-013 活跃修复期间，更新 H5 的准备状态，不打开稳定字节窗口、不构造或捕获候选。

## 直接核验

- `python3 -I docs/execution/nl-011-queue-recovery/nl011-v2-prep-coherence.py /tmp/nl011-v2prep.2026-12-10h4 /mnt/c/workspace/videoworkline/Narralens-agents/main-integration` 返回 **exit 1**。
- 脚本从当前 `nl011-v2-freeze.ts` 读取 26 个闭包文件，并比较闭包及整个 `src/` 树，共 405 个文件。
- 结果为 **28 个 `src/` 字节差异**，包括 NL-013 观察工作台与合同文件；另有 7 个闭包问题：4 个闭包文件与旧准备副本字节不同、2 个闭包文件在旧副本缺失、`package.json` 字节不同。
- `/tmp/nl011-v2prep.2026-12-10h5` 当前不存在。

## 解释与处理

这不是产品回归或 H5 验收失败，而是直接证明 H4 准备副本不能代表当前候选字节；不得把 H4 的捕获、结果或旧摘要改称 H5 证据。H5 必须等待所有落在其输入闭包及完整 `src/` 树内的写入停止，再按现有输入声明开新稳定窗口、重取开窗/关窗清单，并在窗口内完成 H5 自己的准备与证据闭包。

本次没有改动生产源、测试、旧证据或 H4 目录；没有启动 Host、浏览器、provider、媒体任务或渲染；没有 build、测试、capture、freeze、sign、commit、push、stage、reset、stash 或 clean。此核对不构成 NL-011/H5 PASS，也不宣布 H5 已就绪。

## 2026-12-11 当前工作树复核

为避免沿用上一快照，本轮再次运行同一只读比较：

```text
python3 -I docs/execution/nl-011-queue-recovery/nl011-v2-prep-coherence.py /tmp/nl011-v2prep.2026-12-10h4 /mnt/c/workspace/videoworkline/Narralens-agents/main-integration
exit=1
```

本次直接输出：freeze 声明 26 个 required closure files；共比较 405 个文件；仍有 28 项差异；7 项 closure 问题仍存在：`nl011-v2-materialize-host-driver.ts`、`nl011-v2-materialize-host-verdicts.ts`、`nl011-v2-freeze.ts`、`tsconfig.driver.json`、`package.json` 与旧副本字节不同，`nl011-v2-claim-observer.ts`、`nl011-v2-preview-receipts.ts` 在旧副本缺失。另列出的 source 差异包含 NL-013 工作台与合同文件。

因此 H4 副本依旧不能代表当前检出；H5 仍未打开，不能使用这次比较结果替代窗口内开窗/关窗双份逐文件清单。此次只读重核没有改生产、测试、H4 副本或 H4 证据，也未运行 Host、媒体或渲染。
