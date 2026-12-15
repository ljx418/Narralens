# NL-011 第三窗口 · 原生预览失败复盘

[冻结核验](V2_NL011_A4_RECEIPT_R3.json) · [一次执行授权](V2_NL011_A5_AUTH_R3.json) · [实际归档摘要与复核](V2_NL011_E1_RESULT_R3.json) · [关闭范围](V2_NL011_X_AUTH_R3.json)

## 本次实测

- 冻结前后 19 行按合同匹配，唯一变化是独审签名状态。真实执行返回 1，19 个布尔判断中 14 个为真。五项失败关联同一个预览任务。5 个新 job 中 4 个成功。四类生产者都有归属，竞争快照为创建持有、物化与预览等待，任务生产者已先完成。不能声称四者同一时刻都在等待。
- 300 帧代理来自两段各 150 帧的测试素材。FFmpeg 路径、版本、二进制摘要与 T-11 相符，产物摘要匹配。缺绑定请求被拒，经典写入口返回 403。不能由此推出正式素材已授权。
- 90 帧预览源存在。job.provider_receipt_json 记录 CAPABILITY_UNAVAILABLE / RENDER_FAILED，五个交付项均无预览回执。执行期身份消费者接受 proxy，拒绝 native。原生版本、字幕及解码未证。H5 NOT PASS。
- 关闭前后 21 项环境一致，生产根差异为空，757 项范围及 28 项闭包快照一致。139 组三联含 T-22 对应 N-12，W-4 为汇总。Host 15 秒内关闭，端口无残留。34 次采样的进程树 RSS 峰值约 527 MiB，隔离目录峰值约 599 MiB，采样可能遗漏更短的峰值。
- A-5 只列了 projects 等路径，实际 Host 同级创建 projects-tasks、projects-preview-objects、projects-preview-workspaces 和 host.sqlite.pre-personal-v1-<uuid>.sqlite。见 creation-application.ts 的 taskRoot、workspaceRoot、objectRoot 和 personal-template-schema.ts 的 sealBackup。均在 PREP/runtime，超出明列清单。X-5 保留例外，不追认。

## 修订候选，尚未授权执行

保持隔离 HOME、原始环境、生产根和渲染器不变。OpenFilm packages/openfilm/src/host.mjs 使用 Playwright 默认无头浏览器。native-renderer.ts 仅传入允许的环境值并禁止下载。R3 的最小环境未传 PLAYWRIGHT_BROWSERS_PATH。Playwright 1.61.1 的 install --dry-run chromium --only-shell 显示 HOME 下应有 .cache/ms-playwright/chromium_headless_shell-1228。隔离 HOME 缺此目录。另以相同 HOME 显式传入本机缓存，解析位置正确。此检查没有启动浏览器。渲染器原始报错未进入任务回执，尚不能断言唯一根因。

1. 建议新窗口单独锁定本机只读缓存 /home/administrator/.cache/ms-playwright，仅引用匹配的 1228 版。二进制 chrome-headless-shell-linux64/chrome-headless-shell 的 SHA-256 为 670ba079b75107746ba41abad131180a31a7c7219aa1bd4061fb471f4535d541。执行前核对实际路径、版本、摘要、可执行性、动态库及缺缓存拒绝。禁止联网安装、修改用户缓存或使用共享 HOME。
2. 在下一版具名 E-1 环境中只增 PLAYWRIGHT_BROWSERS_PATH，更新环境采集与关闭对照，明确列出以上四个隔离写入位置。独审需覆盖修改后的命令、已安装工具及写入范围。先做独立最小浏览器探针，核实启动和退出，异常不进入整轮。
3. 旧窗口已关闭，禁止复用 EVID、重跑 E-1 或用代理通过替代原生结论。新候选经复核后按新授权从空根收证。核对五项交付、原生工具记录、同轮关联和拒绝反例。人工初验仍待 NL-012。

## 独立探针和新窗口命令差异

MAIN 在临时空 HOME 下调用现有 nativeRuntimeIdentity，缺 .cache 返回 ENOENT。单独用 Playwright 默认无头方式打开空浏览器，缺 1228 无头程序，退出 1。仅显式指定已装缓存后，前者返回浏览器树摘要 40b3217027e8a4bba6802736ddb1d29f528d56b1e78a1d55b897dd31a9214746，后者报告 149.0.7827.55 并正常关闭。完整 Chromium 1228 也必须存在，chrome-linux64/chrome 摘要 2d18db9d8608b052b6a552ee00ec1e830f93692e928b65ecc67d693bd33fe801。无头程序可执行，ldd 未报缺库。该探针不含 Host 或成片。独立源复核仍待完成。

下一轮保持 [R7 原件](../execution/nl-014-consolidated-acceptance/NL011_H5_PREPARATION_READINESS_R7.md) 和 [第三窗口路径修订](V2_NL011_PLAN_DELTA.md)，仅 E-1 在 env -i 中的 HOME 参数后插入字面参数 PLAYWRIGHT_BROWSERS_PATH=/home/administrator/.cache/ms-playwright。仅用于上述冻结版本，执行前后复算 nativeRuntimeIdentity 的 browsers.bytes_sha256 和两份可执行文件，任一漂移即停。原始 shell 不修改，ENV-01 至 21 不变，新增独立 capture_env ENV-22 PLAYWRIGHT_BROWSERS_PATH 和 capture_env ENV-CLOSE-22 PLAYWRIGHT_BROWSERS_PATH，原始值必须一致。X-5 对照增加两组三联。仅在隔离 PREP/runtime 额外列明 projects-tasks、projects-preview-workspaces、projects-preview-objects 及唯一的 host.sqlite.pre-personal-v1-<uuid>.sqlite。使用全新目录、声明和授权。旧命令不复用旧结果。保持原 900 秒、两核、单工作负载和资源停止条件。

ClaudeCode 离线脚本已校正争用快照与结束账本、物化数据映射。MAIN 复查确认 A6-02 仅能证明争用与关闭事件，预览终态仍失败。A6-04 的失败涉及缺失的预览组成项，代理本身已绑定。五份失败复核以原始归档与账本为准。
