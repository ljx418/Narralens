# NL-011 第六窗口技术结果

MAIN 在 8fb3649 的隔离副本执行一次 E-1。实际退出 0，19 项为真，失败列表为空。以下只涉及冻结的诊断样本。原窗口已关闭，所有授权已消耗。不得重跑原 ID。

[真实结果、路径和摘要](V2_NL011_E1_RESULT_R6.json) · [授权](V2_NL011_A5_AUTH_R6.json) · [关闭范围](V2_NL011_X_AUTH_R6.json)

## 对照原 12 项

|原编号后缀|本轮证据与结论|
|---|---|
|R2-01|保留原 [75 项身份裁决](NL011_R5_R2_MAIN_FREEZE_AND_DISPOSITION_R1.md)，[R3 独审](V2_NL011_ACTIVATION_INDEPENDENT_REVIEW_R3.md)复算 15 件映射。|
|DRIFT-SRC-02|materialize-service.ts 以 4b31ed0a 开头的摘要进入本轮闭包，运行产生代理。|
|DRIFT-SRC-03|materialization-store.ts 以 31c8c11c 开头的摘要进入闭包。只读重开 host.sqlite，按 mat_9c706124941b4ffd80c3633350965649 取同一行 tool_json、proxy_json、lineage_json。版本 ffmpeg version 6.1.1-3ubuntu5 与 T-11 的路径、摘要及版本相符。|
|07|[修复实测](V2_NL011_CHROMIUM_REPAIR.md)包含 72 项定向回归和 37 个离线场景，隔离运行另计。|
|09|[执行入口](../execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts) 第 2326 行调用 judgeRendererIdentity，结果进入第 2538 行的判定输入。第四轮缺少浏览器被拒，第六轮两路 BOUND。第六轮错误绑定拒绝检查为真。|
|06|[实根独审](V2_NL011_A2_REAL_REVIEW_R6.md)核对 83/56/66，三根来源无漂移。|
|08|[增量独审](V2_NL011_ACTIVATION_INDEPENDENT_REVIEW_R3.md)通过，[增补](V2_NL011_MAIN_FREEZE_R3_ADDENDUM.json)覆盖 K-1。|
|05|[A-1](V2_NL011_A1_RECEIPT_R6.json)按实读 159 项、22 项环境及 21 项工具核对。第五轮 12/12 被旧数量 13 误拒，改按冻结清单实读，原失败保留。|
|03|[A-2](V2_NL011_A2_REAL_ROOTS_R6.json)固定 11 件与 252 项证据，F-2 八项对账含迁移备份。|
|02|[Route B](V2_NL011_A3_RECEIPT_R6.json)共 27 步。五次变更均退出 2，静态拒绝数为 1、1、1、1、3。复原后均回到 19 行基线。共享目录 17,737 项前后快照一致，只证明两个时点无净变化。|
|04|[双审与冻结](V2_NL011_A4_RECEIPT_R6.json)只变更独审字段，冻结后 PLAN 19 项按预期通过。|
|01|[E-1 及 A6](V2_NL011_E1_RESULT_R6.json)记录两路工具、产物、证据摘要和 141 组三联。收尾环境、原根和未解释写入差异均为零。|

## 如何复核

从结果 JSON 的 evid 路径进入 E-1.driver-evidence，逐项核对 summary、timeline、renderer-identity、resource-ledger 和 reviews 下的 A6-01 至 A6-05。原始文件保留在本机 WSL，仓库只同步回执。原生实际读取 Chromium 1228、FFmpeg、FFprobe 的文件摘要，与预览回执一致。五件产物逐一验长、验摘要。按 30 fps 解码 90 帧、旁白 144000 个采样、3 条字幕与故事板时间相符。两项生成素材和迁移副本对账，代理解码 300 帧。四类生产者在容量 1 下出现等待，采样峰值 1，采样间隙不作保证。进程树采样峰值约 1007 MiB，隔离目录约 600 MiB。未测 GPU 峰值。

上述结果不覆盖生产素材权利、中文口播对齐、服务中断后的重开恢复、百镜长片峰值或人工试用。文件变更恢复与服务中断须分开验收。

## MAIN 限定裁决 · 2026-12-15

Codex MAIN 依 R7 §8 登记 **H5 限定接受（R6 隔离诊断）**。不签普通 PASS，不等同 NL-011 整体放行。[后置独审修订](V2_NL011_POSTRUN_REVIEW_R6.md) 的最终回执为 ctx_d775a8470135 / msg_ae9b70da5f6c，SHA-256 为 87ddde9143e40c022ceecb6ed161c3c98f20f285c5db4ab8ec5ff0b2740b67b9。独审核销 11 项，01 保留限用。冻结后 F-3a、b、c 及 PLAN-FREEZE-POST 均退出 0。保留 F4 原始预判及独审分歧。

限定依据为[两路取证约定](V2_NL011_EXECUTION_DEPENDENCIES_R1.md)及执行判据。代理的 tool_json 是物化行与 proxy_json 平级的字段，真实保存版本。原生预览只按当次工具路径与散列识别。不能把代理版本用于断言原生工具版本，也不能推断所有历史行都可恢复。仅接受本次两路产物和隔离调用的对应关系。裁决绑定 8fb3649 和 E1_RESULT_R6.json 的 SHA-256 316a1a5e92d9714726dcdb72a059a12b869cbaff3ed137a12af8601e4da94824。切换候选、身份合同、工具或输入即失效，不向下一个构建转签。PROC0 仍后置。

## 服务恢复与旧库

8fb3649 下运行以下单线程回归，8 文件 146 项全部通过，共 265.24 秒。覆盖租约、取消、重启、调度和恢复权限，不能代替服务进程意外退出后的重导出。

```bash
node_modules/.bin/vitest run --config vitest.config.ts --pool=threads --poolOptions.threads.singleThread=true tests/agent-driven/integration/{created-task-runtime-recovery,controlled-recovery-scheduler,render-capability-recovery,created-source-recovery,job-recovery-authority,controlled-recovery-families,created-publication-recovery-files}.test.ts tests/wave2/m3/lease-and-recovery.test.ts
```

MAIN 只读窗口 nl011-readback-pwvksmwd。两根来自 W-3。fuser 无使用者，WAL 均 0 字节，各有两份历史备份，无 v2 收据。以 SQLite mode=ro&immutable=1 及 backup API 分别取隔离副本，quick_check 均 ok，原根数据库及边车摘要前后一致。原库 SHA-256 为 c949af83ae8b3b34d291706e0bb168f264a6b0f9d92134d613d4e9d1e0818777（NL010）和 effdbc93bd48002a0c6763e514179ea2142121d6a259cab444b55333f8704ff1（个人）。

个人副本首次执行 enableResearchTemplateV2Schema 退出 1，另一副本暂缓。node --import tsx tools/build-research-v2-source-identity.ts --check 同样拒绝。源码闭包逐文件比对仅 src/host/render/media-process-policy.mjs 漂移，efdadc8 的 Chromium 识别改动未同步迁移身份。修复应保留历史发布摘要，验证现行清单，在副本上首次迁移后重开，核对父链、收据与备份数。不得修改生产库。
## 路线与交付复测 · 2026-12-15

基于 74c543b 的主目录进行针对性复测。注册表已经加入章节索引和反馈读取，旧路线测试仍要求 24 个基础工具。NL-010 两个封面操作也未进入旧测试的工作台列表。首轮路线组 9/10，次轮路线与注册表组 45/46。交叉核对合同后只更新三份测试的预期，保留基础清单精确匹配、四个路线名称、未声明时不暴露及可信 UI 权限检查。基准数由 mcp-registry 独立断言为 26。未修改 MCP 或 Gateway 的产品权限。

| 实测 | 最后一次结果 |
|---|---|
| route-active-version、delivery-title-binding、delivery-title-frozen | 9/9，发布新版不改变已运行路线，标题保留原交付事实 |
| workflow-route-reuse、owned-workflow-route-mcp | 5/5，含真实 MCP 列出入口、复用及改色、授权边界 |
| mcp-registry | 41/41，含工作台封面申请与补充发布入口 |
| delivery-handoff-ui | 1/1，260.12 秒。320×180，30 fps，60 秒本地合成画面和测试音。受控预览、采用、OpenFilm 快照渲染，读取交付说明并检查拒绝路径。进程树采样峰值 1197.4 MiB，专属缓存 45.8 MiB。退出 0，测试自动清理诊断文件。 |

复验时在仓库根运行，先将 TMPDIR 设为专属空临时目录。最后一条须单独串行。这里列的是各文件最终结果，未将分次运行声明成同一冻结包。

```bash
node_modules/.bin/vitest run --config vitest.config.ts --pool=threads --poolOptions.threads.singleThread=true tests/agent-driven/integration/{workflow-route-active-version,workflow-route-reuse,delivery-title-binding,delivery-title-frozen}.test.ts tests/agent-driven/bridge/{owned-workflow-route-mcp,mcp-registry}.test.ts
python3 tools/run-resource-bounded.py --cache "$TMPDIR" --log "$TMPDIR.guard.log" --allow-windows-paging --observe-cache-disk-only --profile heavy -- node node_modules/vitest/vitest.mjs run --config vitest.config.ts --pool=threads --poolOptions.threads.singleThread=true tests/agent-driven/integration/delivery-handoff-ui.test.ts
```

此诊断未进行真实中断后重导出、中文成片审阅或 Windows 交互，不作为创作者签收。
