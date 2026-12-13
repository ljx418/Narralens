# NL‑010 独立工程复核

**工程结论：需要修正后复审。** 现有 Host 对同项目、同工作键只允许一次上游提交，中文交付说明保留既有项目授权与 MP4 路径。个人启动入口的配置传递和工作台的同键恢复仍有 2 项 BLOCKER。另有 5 项 MAJOR、2 项 MINOR。四项架构失败均能定位至 NL‑010 之前的基线，单独列账。

在 `main-integration` 审查，HEAD 为 `fe665c32c491d2acc526fa4f05d334e58e436841`。用 canonical [REVIEWED_SOURCE.sha256](REVIEWED_SOURCE.sha256) 对待审工作区前后各核一次，14/14 相同，清单 SHA-256 为 `cdbb099d8ea0c47f05394345624b9a90ad33925a8cae8f1bbfdbb19df2c03dc4`。以下源码行号均指该工作区。清单外的 launcher、Gateway、素材目录权威与交付 reader 为调用链依赖，架构归因另有基线对照。本票唯一交付写入为此报告。

## BLOCKER

### B1 · 个人启动器没有把操作者配置带进 Host

私有 runtime 读取 `NARRALENS_NARRATION_*`，没有旁白变量时正确关闭，部分声明在开启 runtime 前拒绝（`src/host/agent-driven/start-runtime.ts:15–20,37–45,110–114`，`narration-startup-configuration.ts:91–119`）。但 Windows 入口调用 `tools/windows/Start-Personal-V1.ps1:32` → `tools/launch-personal-v1.sh:100–112`，后者使用 systemd 用户服务，只显式设置 PATH、交付/素材根和其他既有变量。调用者在 Linux shell 为本次启动声明的四个必需项和两个可选项没有进入 transient unit 的配置。内层 launcher 继承自己的环境，因此只有直接通过内层启动或另行配置 systemd 用户管理器环境时才可能生效。普通入口还会复用已运行的 runtime。已有配置换声或新增配置后再次点启动，不能据此推断新配置生效。另有 `NARRALENS_LOCAL_ASSETS_ROOT=''` 被解析器视为已声明，但在装配条件中为假，导致部分配置悄然变成关闭（配置解析器第 96 行与启动器第 40 行）。

修正：给现有个人启动入口明确的操作者配置来源，按存在性在已有隔离单元传递变量，保留原诊断遮蔽和无配置关闭行为，拒绝空素材根。检查已运行实例与期望配置的安全指纹，明确提示经既有安全停止和重开流程加载，不自动重启。验收使用同一操作入口验证未配置、空根/部分配置、完整配置、复用旧实例和显式重开，各自检查配置状态与落地结果。归因：NL‑010 新配置停在私有 runtime 边界。

### B2 · 浏览器把传输结果不明和上游待对账锁成同一个无解状态

正常 pending 回读有效。Host 在 POST 前用持久 claim 卡住同键重复提交，已持有 202 收据时重读原 task；没有收据时返回 `PROVIDER_RESULT_UNKNOWN` 并禁止第二次 POST（`narration-ledger.ts:149–204`，`draqiva-narration.ts:338–411`）。但浏览器断线也会把键持久冻结，屏蔽生成和继续按钮（`NarrationCandidateEntry.tsx:72–103,114–123,231–237,262–275,298–308`）。例如 Host 已保存 202、浏览器在收到 pending 前断线，或从 pending 继续读取期间丢包，刷新后即使 Host 已能安全返回同一任务或 WAV，工作台也没有只读入口。若连接从未把请求送到 Host，同样无法通过界面确认台账没有记录。若第二次并发请求恰遇第一次持有 intent 但尚无 202 收据，也会看到 428，第一次稍后成功仍不能解除浏览器冻结。

真正丢失上游 202 时，Host 知道提交摘要和绑定，可能不知道 task/prompt ID。上游 `Draqiva/app/api.py:92–110` 的查询以 task ID 为前提，`app/tasks.py:45–78` 随机生成任务标识，未接收 Host 的工作键。运维可检查明确授权的服务端本地任务记录，但按正文和时间比对无法保证唯一归因，缺少记录也不足以证明未受理。现有实现没有安全补录/解封入口。工作台「等待并由 Host 侧对账」缺少可执行路径，手册中「确认没有之后换键」也缺少可验证的确认条件。

修正：增加只读同键状态/恢复，明确区分无记录、已持有该键待对账、已有上游 ID 可同键查询、已完成和失败。传输失败后优先使用只读路径，不重放上游 POST。真无 ID 的记录保留，提供可操作的查证凭据和受控的唯一匹配流程，无法证明时明确显示不可恢复。用假服务覆盖提交前断线、已持有 202 后断线、收件后丢 202、并发第二请求抢在 202 前、Host 同库重启及重开浏览器，逐案核对只读请求和上游 POST 次数。归因：NL‑010 工作台新入口及其对账合同。

## MAJOR

1. **同一句话切换声档、模型、工作流或重做失败没有可操作入口。** 浏览器工作键只由规范化文本决定（`NarrationCandidateEntry.tsx:44–69,245–270`）。换 voice ID 改变上游请求摘要，换参考样本、模型或工作流由 adapter 拒绝将旧 task 当新结果（`draqiva-narration.ts:153–176,330–365`），两者都可能得到 409。若已知任务终态失败，同键仍读取失败的旧任务。Host 接受新的工作键，工作台只能改字幕正文才产生新键。应由 Host 提供可安全公开的配置代次/绑定摘要，或在已知终态和显式确认时发行新尝试键，原句保持不变，并保留旧键与历史结果。真正不可归因的旧尝试继续受 B2 约束。归因：NL‑010。
2. **已配置但不可达仍被告知未开启，现有健康读数不能佐证本次配置。** `narration-candidate.ts:88–115` 将服务连接失败、健康失败、未授权、运行失败、最终发布失败等默认压成 `CAPABILITY_UNAVAILABLE`，`NarrationCandidateEntry.tsx:125–135,291` 统一解释为「Host 没有配置」。`start-runtime.ts:47–89` 的观察是此前已有、可选且固定端口的共享服务采样，和实际旁白 origin、声档、授权用途无绑定。应按本次配置报告关闭、未检查、可用、不可达、授权或绑定不符、候选写入失败等安全状态，错误只出具枚举和操作提示。验收覆盖自定义 loopback 端口、故障后恢复同键及仍开启的状态。归因：NL‑010 错误映射和 UI 文案；原健康采样继承自基线。
3. **项目或代次切换仅滤去迟到的画面，未完整隔离草稿与在途处置。** `NarrationCandidateEntry.tsx:164–189` 在 effect 里中止旧浏览器请求并清结果，却没有清空或按项目隔离 `text/derived`；M5 在同一面板传新项目时也没有给该子项项目 key（`M5Panel.tsx:1854–1875`），旧项目原文可在新项目里重新点击。后端由真实委托固定项目，返回还有前端项目/工作键校验，旧响应不会自动改入新项目。另一方面 Gateway 在调用前后 recheck，浏览器 AbortSignal 未传到 prepare（`controlled-studio-access.ts:331–345`，`openfilm-studio-gateway.ts:528–553`，`creation-application.ts:507–519`），所以 post-dispatch 的过期或撤权可能在 Host 已提交或已发布后返回 401/409。客户端当前将它们及 Gateway 的 `INVALID_RESPONSE` 一律显示为「没有生成候选」（`GatewayApiClient.ts:61–70`，`NarrationCandidateEntry.tsx:114–135`）。应按当前项目绑定草稿、证明与出站操作，快速双击或摘要计算并发时只允许一个前端提交意图；明确标识请求是否已调度，已调度但失去会话通过 B2 查账。复核在不可逆 POST 和发布前的权限检查，已发送的任务保留收据并如实提示其可继续执行。用实际 M5 和 Gateway 增测切换至 B、切回 A、后置过期和畸形错误响应。归因：NL‑010 接线使用了既有 Gateway 边界。
4. **生成物写入共享素材源目录，候选权限不随生成项目。** `narration-candidate.ts:142–178,223–225,260–266` 的私有轨迹按项目和工作键隔离，但成品用共享根下 `narralens-narration-candidates/narration-<sha>.wav`，无项目归属。既有 `asset-inventory.ts:170–210` 先验证列表请求项目，再从同一根目录枚举所有文件并给该项目签自己的候选 ID。因此 B 的合法会话可枚举在 A 生成的文件并走 B 的既有导入；在不同属主共享 Host 的前提下这也越过生成项目的信任边界。候选摘要一致及无自动登记的性质仍成立。应在既有受控素材入口给生成候选加项目归属，列表和导入使用同一权威验证，保留原本面向本机操作员共享的普通素材；有意跨项目复用时要求明确选择。测试双项目、双主体、同主体换项目、手动确认登记、摘要和时长对账，以及旧 Run/提交/源快照均无自动变动。归因：NL‑010 将新生成私有数据写入既有共享入口。
5. **loopback 校验限于 URL 名称，未证明套接字连回本机。** 启动和 adapter 允许 `localhost`，adapter 使用默认 `fetch`；未在连接时限制名称解析结果（`narration-startup-configuration.ts:57,98–104`，`draqiva-narration.ts:97–105,197–203`）。固定路径、禁止重定向和字面 `127.0.0.1/[::1]` 提供有效边界；主机名若解析异常，URL 白名单本身不能兑现「仅向 loopback 发送旁白文本」。另外 Host 到 Draqiva 的边界不能证明独立配置的 Draqiva → ComfyUI 跳点位置。应只收字面 loopback，或把解析与连接固定到已验证的 loopback 地址，验证非 loopback 拒绝且未发送正文。实际链路留两跳地址与独占服务配置事实。归因：NL‑010 provider 与启动合同。

## MINOR

1. **尝试轨迹把正常 pending 写成失败，轮询预算也不是请求端到端预算。** `draqiva-narration.ts:43–46,294–319,375–377,413–445,502–509` 三段前置 GET、POST、结果读取/下载各自计时，轮询 deadline 在取得 task ID 后开始，且未限制最后一次读或 sleep。pending 通过错误抛出，通用 catch 创建 `failed.json`，Host 再转成 200 pending。每次续读都追加请求与可能的 WAV，写入临时文件失败还可能绕过候选临时文件清理（`narration-candidate.ts:154–175,240–255`）。把待完成、重读、提交不明和实际失败分为清晰不可覆盖的事件；明示轮询预算含义或以同一端到端 deadline 截取各次等待。保留既有轨迹并为新尝试单独记录，始终清理未发布临时文件。归因：NL‑010。
2. **取用说明需能从实际界面定位。** 旁白显示内容摘要文件名，刷新只重读列表首页，目录扫描有 256 项上限（`NarrationCandidateEntry.tsx:340–360`，`M5Panel.tsx:1322–1339`，`asset-inventory.ts:190–211`）；目录拥挤时仅凭相对路径可能无法在选择器找到新候选。交付说明写「向本机 Host 请求下载」（`creator-handoff.ts:461–469`），界面已有「打开成片 / 下载」。沿既有受控列表提供按本次候选定位并预选的入口，用户仍主动确认来源/许可；交付说明引用实际按钮名称即可。归因：NL‑010 入口和文案。

## 四项架构门对账

| 复现的检查 | 具体位置、前置基线与归因 |
| --- | --- |
| M2.1 #1 App → Host | `src/app/agent-workbench-client.ts:18` 和 `src/app/observation/WorkflowRoutePanel.tsx:3–6` 的 workflow-template-store 类型导入。仅在内存回退客户端 NL‑010 的两个新增区块（说明/旁白接口和方法），字节 SHA-256 恢复为 `d8b92258421eb0b3a5d41ca2e77693cdd04f604b4e0df025256f141c63b95542`，精确等于 NL‑008 冻结条目；导入仍在。面板现字节精确命中 NL‑008 冻结 `e4645116b373127a47ee3c06067b6f84c38afd9fca0eb626248515729999f1a4`。两处均属 NL‑008。 |
| M2.1 #2 Contract → Host | `src/contracts/workflow-route-contract.ts:6–7` 引用 Host workflow route 的绑定及版本类型；现字节精确命中 NL‑008 冻结 `fcf5537d3f66bab6532c4f7c466a84b41e516828302897b3c93cf451b7e2524a`。 |
| M2.2 #13 Job 状态写 | `src/host/agent-driven/created-preview-worker.ts:65`、`created-task-store.ts:258,299` 直接将中断 Job 转为 attention；现两文件 SHA 分别精确命中 NL‑009 R3 `d4417da76d28950caee09ca7e66f20e107aa377a8fbbff1fe7c519abb2a09d98` 与 `a70da35fe94bd89943bccbb71abd425195b18ebd499de0684f228ddb411186fd`，同款 SQL 甚至已见当前 HEAD。 |
| M2.2 #6 第二个 SQLite handle | `src/host/agent-driven/research-template-schema.ts:76` 打开校验迁移备份的只读句柄，扫描未区分备份和有效工程库。现字节 `d0f0dc574ca7a00230d8baa6a1b2ef3959f34f401a8387b71bd85101fcaf9ed2` 与 NL‑009 R2 前基线及 R3 冻结同时相同。 |

这四项保持失败。它们不构成 NL‑010 功能增量引入的架构回归，也不单独阻塞本票对增量的归因判断；任何要求该套件全绿的主线合并/发布门仍应保持红色。前两项将公共 DTO 移到合同层；Job 状态写收回唯一存储权威且回归中断恢复；备份只读校验经既有数据库权威显式区分，再收紧扫描。NL‑010 的 narration ledger 使用 `RevisionStore.compose/atomic` 和现有 `OperationIdempotencyStore`，旁白调用没有开新 SQLite 连接或写 Job 状态。 [NL‑008 冻结](../nl-008-workflow-reuse/CODE_FREEZE-NL008.sha256) · [NL‑009 R2 前基线](../nl-009-driver-resilience/source-baseline-before-r2.json) · [NL‑009 R3 冻结](../nl-009-driver-resilience/CANDIDATE_FREEZE_R3.json)

## 已独立核对的证据与仍待补证

- **生成与防重。** 临时 Host → Gateway → HTTP fixture 实测拒绝非属主/已撤权主体和未配置，正常 ready，pending 用同键读回，模拟上游收件断线返回 428 且同键 POST 仍为一次。SQLite claim、receipt 的原子与复用路径已读。此前独立连接/关库重开试验见实施报告与 `narration-ledger.test.ts:93–120,182–204`、`narration-adapter-ledger.test.ts:188–222`。本票未执行真实 Host 同库重启或合成服务恢复。 [账本验证](NARRATION_LEDGER_REPORT.md) · [Host 验证](NARRATION_CANDIDATE_REPORT.md)
- **WAV 与登记。** 先验证上游 task/result 归属、WAV 大小与 SHA，然后严格读取 PCM 帧/采样率推导时长并比对服务（`draqiva-narration.ts:415–497`、`narration-provider.ts:145–183`）；候选再核字节，按内容摘要发布，重放不改写同一文件。UI 显示合成、时长和人工音质未确认。Gateway fixture 复验候选同 SHA、可枚举、旧 activeCommit 不变、登记清单仍空；候选用例停在枚举，未通过正常 UI 真正登记这份 WAV。既有登记会重新验哈希、观测媒体并记录操作者声明（`local-asset-registry.ts:385–473`）。待补实际生产 Host 获得 WAV、独立 ffprobe、登记回读以及前后 Run/时间轴与工程版本对账。
- **交付说明。** `creation-application.ts:479–489` 只收 Job ID，复用 owner、项目/快照绑定、不可变包及前后收据一致性检查（`created-render-processor.ts:194–221`）。Gateway 会话过期前后都复核。说明以 Package 投影生成中文 Markdown，只有 MP4 有既有取用路径，补充文件和质检证据未假称能下载，说明不写下载凭据（`creator-handoff.ts:348–380,432–496,538–581`）。Ready 卡通过 Blob 保存说明，MP4 原读取仍校验 SHA/ETag/type（`DeliveryCard.tsx:10–35`）。本票 35 项 handoff 单测通过。实施者此前在真实 Host/Gateway 代码及隔离 fixture 覆盖 note、失效拒绝和 MP4 Range；真实浏览器下载、第二项目/主体矩阵和本阶段实际成片链路仍待证。应对同一已发布 Job 核说明、授权失败、Range 及原 MP4 哈希，毋需为读说明重渲。 [说明包主线回执](PACKAGE_MAIN_REVIEW.md)
- **启动与真实媒体。** 私有 entry 的默认关闭及配置校验在本票 8 项通过，启动测试止于 runtime 锁之前。另一窗口的真实 Draqiva/CosyVoice3 smoke 此次独审未观察到完结回执，也未启动或干预其服务。即便服务 smoke 成功，也需单独证明真实 Host → 真实声服务 → 浏览器候选与登记，以及真实项目正式导出/重开/说明包。NL‑009 旧成片可作既有交付读回回归，不能证明新旁白确实进入成片。 [启动器回执](NARRATION_STARTUP_REPORT.md) · [真实服务烟测票](SERVICE_REAL_SMOKE_TICKET.md) · [阶段范围](SCOPE.md)

本票仅跑一个单 worker 串行集合。共 6 文件、99 项，95 通过、4 项上述架构失败，退出 1。包含候选 Gateway 5、旁白启动 8、说明单测 35、旁白入口 11、两套 fitness 36 通过及 4 失败。Gateway 测试使用隔离临时 fixture。命令如下。

```sh
VITEST_MAX_WORKERS=1 ./node_modules/.bin/vitest run --maxWorkers=1 --no-file-parallelism \
  tests/architecture/m2.1-fitness.test.ts tests/architecture/m2.2-fitness.test.ts \
  tests/agent-driven/integration/narration-candidate-gateway.test.ts \
  tests/agent-driven/product/narration-candidate-entry.test.tsx \
  tests/agent-driven/media/creator-handoff.test.ts \
  tests/agent-driven/integration/narration-startup-entry.test.ts
```

签署范围为独立工程代码复核。真实服务验收、人工验收和 NL‑010 阶段裁决均待各自证据。
