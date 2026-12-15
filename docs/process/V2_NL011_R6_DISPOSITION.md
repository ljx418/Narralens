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
| delivery-handoff-ui | 1/1，260.12 秒。320×180，30 fps，60 秒本地合成画面和测试音。受控预览、采用、OpenFilm 快照渲染，读取交付说明并检查拒绝路径。进程树采样峰值 1200.2 MiB，专属缓存 45.8 MiB。退出 0，测试自动清理诊断文件。 |

复验时在仓库根运行，先将 TMPDIR 设为专属空临时目录。最后一条须单独串行。前六份文件另合并复测 55 项全部通过，用时 67.31 秒。交付实测单独运行。

```bash
node_modules/.bin/vitest run --config vitest.config.ts --pool=threads --poolOptions.threads.singleThread=true tests/agent-driven/integration/{workflow-route-active-version,workflow-route-reuse,delivery-title-binding,delivery-title-frozen}.test.ts tests/agent-driven/bridge/{owned-workflow-route-mcp,mcp-registry}.test.ts
python3 tools/run-resource-bounded.py --cache "$TMPDIR" --log "$TMPDIR.guard.log" --allow-windows-paging --observe-cache-disk-only --profile heavy -- node node_modules/vitest/vitest.mjs run --config vitest.config.ts --pool=threads --poolOptions.threads.singleThread=true tests/agent-driven/integration/delivery-handoff-ui.test.ts
```

此诊断未进行真实中断后重导出、中文成片审阅或 Windows 交互，不作为创作者签收。

## 修复后只读复验

MAIN 在 nl011-readback-0a8jgdb9 重新取得两份全新副本。77 文件源码核验通过。当前迁移摘要为 `ee6cd04f4d2c06874a8e6937e81b60364a06abdb066b23a262fdea4f231b8dd9`，原 3e337a93 清单与 Git 中前版逐字节相同。使用 RevisionStore 打开副本，以 compose 调用 enableResearchTemplateV2Schema，关闭后再次打开并执行相同调用。两库迁移与重开均成功，退出 0。下表为同一副本两次读取相等的行 JSON 摘要。旧 v1 收据保持原值。v2 收据中的 migration_sha256 等于当前迁移摘要，外键检查均为空，模板父链均为 v1 无父、v2 指向 v1。首次各产生一份副本备份，第二次无新增。未启动生产 Host。

|来源|v1 收据 SHA-256|v2 收据 SHA-256|
|---|---|---|
|nl010|8dfcc4b96ecc152f2ffa6e3b2ca43c9f7cfb999b82dd6bcc7d1122c29f815a86|64b8afc0a3bf2fe4d93193782a077bd329f6f42330dd75ba87928c84eac25967|
|personal|49ac3bc7d62edd779a5926e043f5e86e535880d55332245b5ca74863836671e6|7f3e50c45033cf6812633ef7e0f54673b840b168a476266dd3659ac9e2f27fe0|

## 服务重启验证的失效记录

初次脚本把 --phase 本身当成参数值，派生者重复进入父流程。MAIN 终止测试组 923756 与同一故障的排查组 925070，清理 20 个空临时目录。收紧参数解析后发现子进程只在退出时交付就绪结果，父进程又要先等就绪才终止它。MAIN 终止等待组 927143。以上没有可用的恢复结论。

重新明确验证顺序。只允许父进程派生。子进程写完一行可解析的就绪信息后保持运行。父进程核对获得租约后终止自己的测试子进程，独立检查 signal 与退出码。新进程重开同一隔离库，在租约仍有效时拒绝接管。租约过期后经 PersistentJobStore 回收再领取，检查尝试次数、旧归属、重复操作及冲突拒绝。若没有相应实测，保留未证，不以手填状态替代。

修订后 [验证脚本](../execution/nl-011-queue-recovery/v2-service-restart-proof.ts) 执行退出 0。[五项实测](../execution/nl-011-queue-recovery/V2_SERVICE_RESTART_PROOF.json) 记录初次领取 attempt 1，SIGKILL 成功且退出码为空，重开读到同一到期时间，提前领取被拒。30 秒租约过期，经产品回收器回到 queued，原 owner 清除，第二次领取 attempt 2。两类重复请求各只留一行，改写请求与来源分别拒绝。采用部分只检查隔离库的来源事实写入，未跑完整工程采用事务。重启进程负责读回和提前领取反例，随后由测试父进程执行过期回收和再领取。未模拟整机掉电，也未在运行中的真实 Host 上中断渲染。

防止同类返工，后续先单测非法参数拒绝与子进程就绪事件，再合跑真实中断。对渲染策略等迁移闭包文件，合并前直接执行已有身份 --check。工具入口按现行注册表逐项比较，避免在不同测试内重复写死总数。

## 增量冻结 · MAIN

基线 3da9171，实施 ctx_9b81e9a6b569，回执 msg_3c3379886151，实施报告两份迁移定向测试 46/46。回执正文中摘要有一字符误抄，绑定以 MAIN 实读的 --check、两库 migration_sha256 和下列七文件为准。与 R6 的结果分开登记。

```
a78f82014f0d3783f05ed18618598177444a1cb558d99bda4bc1a6813019d147  src/host/agent-driven/research-template-v2-identity.ts
a812415d13feddd9383d0f06c67be13b49a0796ea35107d9beb30b939bae4300  contracts/agent-driven-a.v2.source-manifest.json
d1de058c3ec585f8446717108f4a0678e19d160f7286c517b2ccf65ebb8882db  contracts/agent-driven-a.v2.source-manifest.3e337a93.json
43356bbce04ea35417814d6dbb39a8e991d7e69ed222c5594345eba72eff5d75  tests/agent-driven/integration/research-template-v2-schema.test.ts
8af6e679d491f05f7232bffa0690a029c25053eb4221eded4aecfa58c7a4ffdf  tests/agent-driven/integration/research-template-v2-source-identity.test.ts
4adf699c3ccd589c03b037865c803283e1ff41bf0c322322699e0a3b8fec4063  docs/execution/nl-011-queue-recovery/v2-service-restart-proof.ts
833b69bbb466172f79f458cce4218c3c6245e07975abfecc8855e6f8278202f6  docs/execution/nl-011-queue-recovery/V2_SERVICE_RESTART_PROOF.json
```

## 进入同版恢复前的边界

沿用 [实际中断步骤](../execution/nl-009-driver-resilience/LIVE_PROOF_CHECKLIST.md)。Host 和其他项目继续运行，只允许在隔离项目选定一个任务。旧 interrupt-owned-render.py 指向已撤销的 main-integration 与个人影片库，不能原样运行。下一次从隔离 Host 的启动回执取得本轮数据库、staging、PID 与启动时间，关联项目、run、attempt、job 和快照，无法唯一绑定则不发信号。中断后按原幂等键重放，保留原失败，确认退出与可重试后再从工作台恢复。最后核对媒体、字幕、快照和重复采用。不得重开 R6 或直接操作生产工程。

## 独审交接

未参与本增量实施的 ctx_38aefce447a9 经 msg_abf0fafdf497 回执核对 7/7，限定接受迁移身份与五项存储层检查。MAIN 已将原七件提交为 cc24e77，保留原报告范围。独审未定位临时库，未代替 MAIN 执行读回。MAIN 随后实查两份库仍存在于 WSL 的 /home/administrator/.local/state/nl011-readback-0a8jgdb9 下，按子目录 nl010、personal 分别对 host.sqlite 复算得到 c0f625ff7925ffeb543ff495bcbdb9b7e3eb1f83f902161350fd112415ecf863、1fa02418e78c5e1eec54ed36011f2c8ce5e4c6ce06338b8f4bc617b968b21e17。副本只保留本地。未授权发布任何数据库或原始音视频。

## 隔离恢复试验准备 · 2026-12-15

此次试验使用独立临时工程，与已消耗的 R6 分开。首次调用身份不匹配。MAIN 在随后两轮预览时分别取消了资源监控任务，日志均为 SIGNAL_SIGTERM，清场后 remaining_owned 为空，采样峰值分别为 1,245,679,616 和 1,220,874,240 字节。未到交付故障注入点，不能计作恢复成功。外层命令退出码不能代替内层测例结果。

返工原因是先运行再核对真实调用路径。先以 NL-009 的 run-isolated-delivery.mts 和当前 delivery-handoff-ui.test.ts 静态交叉核对。只允许向重新确认归属和启动时间的单个隔离 worker 发信号。普通 failed 需确认退出，attention 必须等实际对账，未决不得重试。原键重放指向旧 Job，可信重新授权后需用新键提交同一输入的第二次尝试，核实新 Job。通过 UI 下载核实响应状态和媒体摘要，区分重开后再次读取与再次渲染。

## 隔离渲染中断实测 · 0f72ffa

实施席 ctx_430cdd646753 交接时仍未实跑。MAIN 的 TypeScript 单文件检查发现 9 个诊断，涉及请求类型、错误读取 JobRow 快照、回调未返回应用和重开后引用错误。MAIN 修正并复查为零，显式开启隔离测试。生产代码保持 a8c5821。

[实测记录与命令](../execution/nl-011-queue-recovery/V2_RENDER_INTERRUPTION.json) · 60 秒诊断工程，320×180，三镜。单个专属 worker 退出后，原任务以 RENDER_EXIT_FAILED 失败。原键重放仍为该任务。可信 UI 重新授权后创建另一个任务，工作流尝试为 2，新任务租约尝试为 1。交付通过 QC。重建 Host 后旧任务仍失败、新任务成功，两次下载同为 1,560,289 字节，SHA-256 与交付记录相同。用时 263.50 秒，采样 RSS 峰值约 1.17 GiB，监控清场后无残留。

只覆盖直接失败分支。服务进程强制中断、未决对账、重开后新渲染、百镜长片、人验均不据此通过。后续使用独立临时工程，不复用已关闭的测试根或 R6 授权。优先串联 workflow-route-reuse.test.ts 的单参改色与 delivery-handoff-ui.test.ts 的交付，沿用唯一生产路径。

独审 ctx_5d727e1803b8（msg_8e6af2b4275b）核对了上述三件冻结文件，复算日志 facts、资源峰值与 38 镜绑定。MAIN 限定接受重试和同进程重建 Host 后的读回。JobReceipt 未暴露失败原因，归因以 Host 日志和任务行交叉验证。独审指出原始日志易失，MAIN 已在同一证据的 raw 下保留完整输出、资源记录及摘要，标注 during_retry 的只读来源。原测试制品已清理，不能供人工回放；测试文件 SHA 为运行后复算。独审未覆盖这次归档补充。

## 服务恢复口径复核 · 2026-12-15

以 [NL-009 现场核对表](../execution/nl-009-driver-resilience/LIVE_PROOF_CHECKLIST.md) 为准。Host 和共享服务保持运行，故障注入范围为该隔离工程的专属渲染 worker。此前计划把强制终止整个 Host 列为额外条件，现已纠正。保留同版等待、失败、重试、恢复工作台观察及交付核对。整机中断和强制结束 Host 未测，不承诺支持。

[界面复验](../execution/nl-009-driver-resilience/V2_STATUS_UI_CHECK.json) 在 e17bc85 核对历史冻结清单 130 项，46 项有变化或缺失，包括工作台和渲染处理。三份历史界面回执摘要匹配，记录第一次失败、第二次运行中、第三次完成。现行组件两份测试共 122 项通过，覆盖断线后不继续显示成功。与本次渲染第二次成功的证据分列，不能拼成同一次浏览器实测。

[NL-008 验收设计](../execution/nl-008-workflow-reuse/ACCEPTANCE_DESIGN.md) 要求以新操作产生新任务并取得可信交付回执。render-snapshot.ts 的 renderStageKeys 按项目、快照、配置和使用意图确定制品身份。同一快照同配置可以有相同文件摘要，判断是否重新渲染还要核对 Job、尝试、进程和交付证据。单参变更后另查非目标内容与历史版本。
