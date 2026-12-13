# NL‑010 独立工程复审 R2

**工程裁定：需要修正后复审。** B1 的配置传递和启动指纹已修正。B2 的只读查账已接通，已发行继任键在断线后的恢复仍有死路。项目所有权已在提交和发布前复核，实际 Gateway UI 会话的到期和代次失效仍可发生在不可逆操作之前却只在操作完成后处理。这两处阻塞工程签收。已实测换声档 ID 后同句无法领取新尝试键。项目间素材隔离和 Host 到 Draqiva 的字面 loopback 限制已修正。

复审的是 `Narralens-agents/main-integration` 的工作区字节，HEAD 为 `fe665c32c491d2acc526fa4f05d334e58e436841`。前后两次 `sha256sum -c` 均 24/24 通过，清单 SHA-256 为 `222ed7369fb0133e20f470c58581b0fbcb0e0cf6dab2e3f5af62c90e7c047f82`。另只读核对清单外的 Gateway、底层 launcher、Draqiva 路由与 Task 服务。初审原样留存。 [R2 源码清单](REVIEWED_SOURCE_R2.sha256) · [初审](NL010_INDEPENDENT_REVIEW.md)

## 初审九项裁定

| 初审问题 | R2 裁定 | 依据和实际影响 |
| --- | --- | --- |
| B1 启动配置丢失 | **修正，旧实例有一次迁移行为** | 启动器读取 Linux 操作员声明、生成 NUL 分隔的环境参数，经原 transient unit 传入。部分声明或配置旁白时的空素材根被拒。每个 ready 分支都会用已认证 status 的实例 ID/代次比对私有指纹，mismatch/unverified 显示安全停止再启动的指引。新实例未声明时旁白关闭，普通素材根仍默认可用。老版本已运行实例没有指纹，即使本次也未声明仍要求一次显式重开，原进程可继续用。Windows 包装器的调用和固定诊断可静态确认，另票真实验证仅覆盖 Linux 启停和不同声明复用拒绝。见 `launch-personal-v1.sh:78–161`、`narration-startup-probe.ts:108–140`、`start-runtime.ts:15–28,45–54`、`Start-Personal-V1.ps1:29–56`。 |
| B2 传输中断与真正收据缺失 | **部分，阻塞** | 现有 Gateway 能按受信项目查账。仍可恢复的继任键在 UI 中不可重新提交原键或继续原任务，会锁住项目后续生成。详见下节。 |
| MAJOR 1 同句换声档和终态重做 | **部分，功能问题** | 已归因 FAILED 可签发确定性继任键并保留原记录。相同 voice ID 的参考样本变更及已通过当前模型前置校验的模型/工作流变化可到达 replay 绑定拒绝。真正换 voice ID 会在此之前改掉请求摘要，因冲突直接返回且没有新键，独立小测已确认。此路不影响首次生成或未换声档的 happy path。见 `draqiva-narration.ts:158–179,281–282,335–374`、`narration-ledger.ts:179–191`、`narration-candidate.ts:218–246`。 |
| MAJOR 2 已配置故障误显示未开启 | **主要修正，仍有错误语义和健康覆盖缺口** | 当前配音路由的预检按真实配置请求，关闭、服务不可用、声档授权或绑定故障、终态、发布失败分开展示。固定端口健康观测仍只表示其各自采样端点，与当前旁白配置无绑定。普通受控发布 I/O 失败能落入通用 `outcome_unknown`，因为 mkdir/open/write/link 的原生错误未统一转成发布错误。待恢复的任务也会因上游暂时失败看到「没有产生候选」，应表达当前未取到候选。错误语义本身不阻断正常首次生成。见 `start-runtime.ts:55–89`、`creation-application.ts:120–136,568–574`、`narration-candidate.ts:148–181,325–375`。 |
| MAJOR 3 工程、代次和在途撤权 | **部分，授权缺口阻塞** | M5 使用项目 key 挂载子项，草稿和迟到响应已隔离。前端同步占用提交槽，覆盖双击与等待摘要窗口。项目所有权重检已进入实际 claim 前和发布前，Gateway UI 会话的到期/失效仍不在这两次重检中。详见下节。 |
| MAJOR 4 生成物项目隔离 | **修正，源码与专项目证据** | 发布使用保留目录下的工程分区。列表入预算前、候选凭据和最终登记/读源都核对同一作用域规则，旧平铺候选对所有工程隐藏，普通本地材料继续从共享目录读。M5 仍需操作者主动登记并声明权利。已有双项目、双主体与旧路径专项 fixture，真实 UI 登记由独立实链票补证。见 `narration-candidate-path.ts:50–84`、`narration-candidate.ts:325–375`、`local-asset-registry.ts:385–400,468,650–705`、`asset-inventory.ts:192–205,301–317`。 |
| MAJOR 5 仅本机请求 | **Host 跳已修正** | 启动解析与 adapter 都收字面 `127.0.0.1` / `[::1]`，去掉了 `localhost` 解析路径，fetch 拒绝重定向。Draqiva 到 ComfyUI 由 Draqiva 独立配置，需保留实链两跳地址的证据。见 `narration-startup-configuration.ts:69,116–122`、`draqiva-narration.ts:35,102–112,202–209`。 |
| MINOR 1 尝试轨迹、预算和清理 | **缺失，延续非阻塞问题** | pending 仍经过通用 catch 落为 `failed.json`，Host 才转换为 200 pending。预算始于取得 task 后，睡眠和最后一次 GET 各用自身超时，结果下载另计。未发布临时文件的清理区仍在 write/sync/close 之后，写失败会留私有临时文件。见 `draqiva-narration.ts:301–319,418–470,505–515`、`narration-candidate.ts:349–370,454–470`。 |
| MINOR 2 取用和交付说明 | **缺失，延续非阻塞问题** | 刷新仍只读第一页；当前工程在 256 项枚举上限内没有候选定位或预选，自己的候选或共享素材都可能占满配额。正常小目录可手动选取。交付文案仍指向「向本机 Host 请求下载」，实际按钮为「打开成片 / 下载」。见 `M5Panel.tsx:1322–1347,1870–1877`、`NarrationCandidateEntry.tsx:561–581`、`asset-inventory.ts:192`、`creator-handoff.ts:469`、`DeliveryCard.tsx:40–41`。 |

## 阻塞及对应复验

**B2 · 台账已可读，工作台还有可恢复但无法操作的状态。** `narration.candidate.read` 只接收工作键，真实委托绑定工程和主体，再读取同库的 `unrecorded / awaiting_receipt / accepted`。检查没有上游请求和写操作。主键在「请求未到 Host」与「202 已落账」的常规断线场景可以分别用原键重开/续读。真正丢 202 时，当前 Draqiva 只按 task ID 查询，随机任务标识并未绑定 Host 的工作键。明确提示无法自助恢复是正确的，持续保留 claim，禁止同键再 POST。

确认终态后领取的继任键为 `narration-` 加 48 位摘要，输入原文本重算的则是 `narration-` 加 64 位摘要。继任键遇到断线，查账即使已经给出 `accepted` 或 `unrecorded`，两个按钮都要求文本派生键等于继任键，无法执行。若在 `awaiting_receipt` 时刷新，浏览器只保存未对账键数组，按钮按原句主键匹配，并把新键生成禁用，页面也没有独立选旧键查账的入口。同一个待恢复工程连其他文本都可能被挡住。关闭或切走在途页面还可能在浏览器记下不确定状态前就丢弃回调。旁白关闭时路由拒绝读取已存在的台账。应在发出调用前持久保存原键与对应尝试关系，让已记录的任意键可独立发起只读查账，并只在已证明可继续时以那一个键恢复。覆盖继任键发送前丢连接、202 已落账后丢连接、刷新重开、真正缺失 202，逐案核对 POST 次数。见 `NarrationCandidateEntry.tsx:66–106,239–265,319–459,462–529`、`narration-ledger.ts:266–315`、`creation-application.ts:507–516,581–591`、`Draqiva/app/api.py:92–110` 和 `app/tasks.py:45–78`。

另须区分工作台的续键引导和 Host 保证。现有不重复保证以**项目和字面工作键**为界。Host 接受满足格式的新键，把它当新提交，对项目中旧键是否缺收据没有全局判定，也未验证新键的签发证明。工作台本地存储实现的是操作引导。若将「只有确定终态才能以同句换键」作为服务端保证，需要服务端校验继任关系和原请求；当前能证明的是同键防重。类似地，已有 receipt 只证明任务可归因，绑定变化可以在原远端任务仍进行时放行新尝试，任务 GET 的 404 仅证明当前服务查不到。应使「已失败」「绑定已变」「远端记录不可查」各自与实情吻合。

**MAJOR 3 · 在途网关会话与项目所有权是两个独立授权条件。** Gateway 的 `recheckUi` 包含 UI proof 存续、过期和委托 `isCurrent`（父 principal 活性、实例代次），但只包围整个 invoke。Host 在 claim 与发布前的回调只用 `principal.channel` 和 `assertOwner`。因此同一 principal 继续拥有工程时，在前置服务检查期间证据失效仍可发出 POST，下载过程中失效仍可进入发布，随后 Gateway 才拒绝响应。现有两个撤权 fixture 修改的是工程归属数据库，覆盖的是另一条边界。应把本次有效会话复核传到同一调用的 claim 与发布授权点，且在最终文件落地前复核。如果任务已提交，保留收据并允许重新授权以后只读对账。用真实 Gateway fixture 按会话到期、父委托失效分别覆盖 claim 前和最终 link 前，无需真实合成。见 `controlled-studio-access.ts:299–303,331–345`、`creation-application.ts:426–437,548–567`、`narration-candidate.ts:425–435,475–484`、`tests/agent-driven/integration/narration-candidate-gateway.test.ts:584–627`。

**消息合同。** `GatewayApiClient` 保留 Host 的 `message`，已知终态的 503 因而能和未配置的 503 在这版 UI 中区分，已知失败和明确未配置的 token 传递本身不阻塞。尚有广义响应误判：UI 仅凭 `CAPABILITY_UNAVAILABLE`、`NOT_FOUND` 等 code 就认定结果明确，Gateway 关闭后的 recheck 也可用 503 `CAPABILITY_UNAVAILABLE`；项目撤权在发布前可返回无 token 的 404，此时先前提交可能已在账上。应把经过调度且缺少可信具体原因的响应导向只读查账，按阶段表达「已提交」「未发布」「结果不明」。客户端当前只按 token 正则拾取继任键，未验证原因与继任键是否配对。见 `GatewayApiClient.ts:61–71`、`NarrationCandidateEntry.tsx:116–162,165–192,365–380`、`controlled-studio-access.ts:299–303`。

## 架构归因与证据边界

- R1 四项既有失败保持原归因，不在本轮重跑。NL‑008 的 App → Host 类型依赖（`WorkflowRoutePanel.tsx` 的字节命中冻结，客户端相关导入继续存在）、Contract → Host（`workflow-route-contract.ts` 字节命中冻结）。NL‑009 的直接 Job 状态写（`created-preview-worker.ts`、`created-task-store.ts`）和迁移备份只读句柄（`research-template-schema.ts`）三文件字节仍命中初审归因的冻结证据。R2 旁白继续使用已有 `RevisionStore`，新增只读查账未开启新 SQLite handle 或写 Job。要求全绿的主线门仍为红。 [初审架构对账](NL010_INDEPENDENT_REVIEW.md)
- 独立小测只验证换声档反例。用生产 candidate、SQLite ledger 和 adapter，临时数据库与进程内 fake fetch，先记录一次明确 FAILED，再换 voice ID 对同句同键调用。观察 `NARRATION_SUBMISSION_KEY_CONFLICT`、`successor=null`、POST 计数仍为 1，进程退出 0，临时目录已清理。其余反例来自候选及调用链源码。各实施票的 fixture 与单独真实 launcher 记录属于其各自证据。 [恢复实施](RECOVERY_REPAIR_REPORT.md) · [项目隔离实施](CANDIDATE_SCOPE_REPAIR_REPORT.md) · [启动修复](RUNTIME_REPAIR_REPORT.md) · [真实 launcher 复验](RUNTIME_FINGERPRINT_RECHECK_REPORT.md)
- 本轮唯一交付为本报告。复审未启动真实 Host、浏览器、Draqiva、ComfyUI、真实声音或渲染，未运行全量测试。真实 Host → 配音 → 浏览器主动登记、同工程正式导出/重开、交付说明、Range 与 MP4 哈希仍由 MAIN 汇入实际证据。人验归 NL‑014。 [实链验收计划](LIVE_CHAIN_ACCEPTANCE_PLAN.md)
