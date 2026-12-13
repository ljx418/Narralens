# NL-011 Readiness 来源与执行闭包矩阵（草案 R1）

日期：2026-12-13（Asia/Shanghai）
状态：**只读盘点稿；未冻结、未独立复核，不构成 NL-011/H5 PASS**

## 1. 范围与身份

本稿将 R7 的判据、生产源码、直接消费者/验证源及执行模板连接起来，并纳入 R11、R13 的当前证据边界。实现来源为 `Narralens-agents/main-integration`，branch `agent-driven/main-a-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`；检查时该树有 466 个 porcelain 项。因此下列摘要是脏工作树的观察值，不是冻结来源，也不能推出 source/CAND/PREP 相等。

计划维护树为 `Narralens`，branch `migration/m2.2-coordinator-persistence`，HEAD `5bfd7ac68990ea59b5ecb89daeaab958ed5a17a8`；该树同样有既有未提交改动。两树未合并。首次只读盘点未运行测试、构建、PLAN、Host 或 H5；后续只运行了 §5.8 所列的单个 `tool.version` SQLite 重开定向测试，未运行全套测试、PLAN、Host 或 H5。

## 2. 判据与证据链

### 2.1 断言命名空间与目录完整性（Registry bootstrap；仍 OPEN）

R7 当前只有章节/阶段门、PLAN/FREEZE 谓词、执行 DAG 和执行账本；不存在一份可直接读取的、逐条规范断言目录。必须先从 R7 精确字节中原子化断言，再映射 source/consumer/test/command。不得把执行 ID 或静态映射 ID 数量冒充断言覆盖率。

| 命名空间 | 当前可确认的语义范围 | 规范来源 | 当前处理 | 状态 |
|---|---|---|---|---|
| `G-01…G-08` | 预执行证据/授权门；其中 G-03/RES-01 是 MAIN 资源回执，G-01/04/05-pre/06/07/08 由 A-1 观察产出，G-02 是独立复核前置 | R7 §1、§5、§7、§9 | 按具体产出、消费者和授权边分别建 assertion；不得把 G-03 写成 A-1 产物 | OPEN：尚未与全部 R7 断言逐条双向集合对齐 |
| `G-09…G-18` | R7 §9 仅有一个聚合 `NOT_RUN` 状态行，覆盖 CAND/PREP、PLAN、M、freeze、EXECUTE 与收尾；R5/R6/R7 均重复这一聚合行，没有十条独立 predicate | R7 §5 DAG、§5.1 U1、§5.5 F4、§6.1–6.3 mutation/账本、§7 授权、§9 状态表 | 不创建十条虚构断言；保留聚合历史状态，并将真实阶段义务映射到对应 U1/F4/M/A6 与唯一命令 ID | `AGGREGATE_STATUS_ONLY`; 实际阶段 source/consumer/test/command 映射仍 OPEN |
| `U1-1…U1-7` | 未冻结 PLAN 的七个独立输出/退出谓词 | R7 §5.1；历史编号语义另参 R4 §3.5 | R7 原文作当前 predicate；R4 只作历史编号解释，不能覆盖 R7 | 已逐项列于 §5.3；仍须绑定唯一 PLAN 命令与三联 |
| `F4-1…F4-6` | 冻结后 PLAN 的六个独立谓词 | R7 §5.5 | 以六项逐条建立 assertion；不能合并成一个“F4通过” | 已由 R7 定义；命令/证据仍未运行 |
| `A6-01…A6-05` | E-1/X 成功后的五类最终结果复核 | R7 §5、§7 | 每一类分别连接实际输出字段、数据源、消费者和复核回执 | 已由 R7 命名；除 `tool.version` 局部定向测试外均未形成本轮运行证据 |
| `M-A…M-E` 与 `*-1…*-4` | 五组 Route B 变异、预期拒绝、原字节恢复和恢复后 PLAN | R7 §6.1–6.3 | mutation ID、命令 ID、预期语义断言分列；R13 82/82 归因不是 Route B 全组通过 | OPEN：R13 仅为窄 mutation attribution 独审 |
| `G/W/C/N/P/M/F/E/X/A6` 执行 ID | 命令、窗口采集或非命令审阅回执的身份 | R7 §6.3 | 只作为执行/证据 ID，挂接到规范 assertion；RES-01、F-1/F-2、X-5、A6 等回执不得伪造成 shell 命令 | 75 个命令 ID 的静态计数不等于 assertion 覆盖率 |

**G 编号核对结果：**R7 §9 的 G-09…G-18 只作为一个聚合 `NOT_RUN` 行，描述 CAND/PREP、PLAN、M、freeze、EXECUTE、收尾均未运行；R5、R6、R7 当前文件均重复该聚合状态，没有逐项定义十个 gate。不得把它扩成十项工作量。实际阶段谓词仍须从 R7 DAG、U1/F4、Route B 及账本中抽取并完成闭包；这项核对没有关闭这些运行门。

当前唯一结构化工作目录为 [`NL011_READINESS_RELATION_REGISTRY_DRAFT_R1.json`](NL011_READINESS_RELATION_REGISTRY_DRAFT_R1.json)，SHA-256 `5c635640ed7294492fc4b4a9291dd01479ec466f98bd4ffa6d1ffff4319c41fd`。它登记目前可从 R7 明确引用的 U1、F4、A6、Route B 分组和 R15 静态检查不变量；行数只是当前已登记条目数，不代表完整断言覆盖。未完成的 source/consumer/test/command 关系明确留空且状态 OPEN。该文件是当前唯一关系台账候选，但还不是冻结 Registry：G-01…G-08 的逐项关系与完整 DAG/账本闭包尚未完成；G-09…G-18 经复核是聚合状态范围，不是十条独立断言，具体见其 `unresolved_catalog_namespaces` 与 `not_yet_bound`。本 Markdown 是审查解释和缺口分析，不另行维护一份并列机器 Registry。任何后续修改需先更新 JSON Registry，再同步其外部摘要；摘要变更不改变 R7 候选本身。

**当前结构审计边界：**R7 R15 静态检查记录 150 个 expanded mapping ID、75 个命令 ID、13 个作者声明不变量；该检查只验证文档结构、命令语法及列明的不变量。它没有建立上述命名空间与 source→consumer→test assertion→command 的全量关系，也不能证明 G-09…G-18 已被定义完整。故本矩阵不得记为 `150/150 assertions` 或 `75/75 coverage`；断言目录及其双向闭包仍为 `OPEN`。

| 判据/节点 | 必须证明的行为或事实 | 定义与直接消费者 | 验证源 | readiness 执行链 | 当前状态 |
|---|---|---|---|---|---|
| G-03 / RES-01 | 资源预算和停止线先于 W-0/A-1；MAIN 负责签发，A-1 只采集观察 | R7 §5、§7、§9；MAIN 授权记录 | RES-01 回执；窗口声明 | R7 W-0/A-1 前置；不得由 A-1 自证 | 尚无当前阶段签发 |
| G-01…G-08 / W-0…W-5 | 窗口身份、证据根、变量/工具观察、源根/端口在受控窗口内记录 | R7 §5、§6.3 的 bootstrap、snapshot 与环境采集脚本 | `make-scope-snapshot.py`、`make-scope-snapshot-window.py`、`nl011-v2-original-roots-guard.sh`；R11 稳定窗口归档 | W-0 → ENV/T → W-1…W-5；每个 ID 有独立三联 | R11 只证明历史稳定窗口；不是当前 A-1 |
| G-04/G-05 / C0…C6、N | 候选/PREP 身份、来源文件、数据库、manifest/closure、工具解析均精确绑定 | R7 §4.1…§4.7；`nl011-v2-candidate-build.mjs`、`candidate-capture.mjs`、`materialize-host-prepare.ts`、`prep-coherence.py`、`isolated-modules.mjs`、driver/guards | R7 §4 的 SHA 表；R7 source/tool lock 模板；R11/R13 receipts | C0 → C1 → C2 → C3 → C4/C5/C6 → N；模板、数量、F-2 输入、N-00c/N-10 必须引用同一 registry | R7/R8/R9 的 28/33 项分叉是已知根因；当前候选闭包未形成 |
| U1 / baseline PLAN | 未冻结 PLAN 的 exit/stdout/stderr 必须精确符合 R7 §5.1，且不执行 | `nl011-v2-materialize-host-driver.ts` 的 PLAN 路径与执行谓词 | R7 U1-1…U1-7；R7 §6.3 对应唯一命令 | N 完成后才可 PLAN；需单独 A-3 授权 | NOT_RUN |
| Route B / 五组 mutation | 每组 mutation 后 PLAN 必须红；复原原字节后 PLAN 回到基线；三联完整 | driver、closure mutation helper、source lock 与被变异输入 | R7 §6.2 M-A…M-E；R11/R12/R13 mutation receipts | 变异、PLAN、restore、restore PLAN 逐项独立编号；registry 与命令账本双向相等 | R11 发现 semantic attribution MAJOR；R13 窄修复复核通过，只覆盖 82 个去重 ID 的归因声明，不代表 Route B/H5 PASS |
| F-1/F-2 / freeze | 独审及 MAIN 八类来源/CAND/PREP 对账必须完成；冻结字段、review SHA、PLAN-FREEZE-POST 一致 | R7 §4.5、§5.5、§6.3 | 八类 F2-01…F2-08；F4 六项谓词 | 完整闭包矩阵 → candidate freeze → 未参与者 review → MAIN reconciliation → A-4 授权 | 未冻结、未复核、未运行 |
| E-1 / X / A-6 | 单次执行后关闭进程/端口/写集；X 全部通过后才审最终结果 | driver、original-roots guard、scope snapshot、MAIN close receipt | R7 §6.3 E-1、X-1…X-5、A6-01…A6-05 | 具名 A-5 后单次执行；X 收尾完成后 A-6 | 未授权、NOT_RUN；不在本稿范围 |
| 工具身份 | Node/tool 路径、版本、摘要和有效 PATH 与 driver 实际解析一致 | R7 §4.6/§4.7、N-11…N-13、tool-lock 模板 | T-01…T-22、N-11/N-12/N-13 三联 | tool registry 必须贯穿工具模板、PATH 检查、PLAN 命令和证据清单 | `tool.version` 仍 OPEN；阻断普通 H5 PASS，无豁免 |

## 3. 生产源码到消费者/测试的清单

以下 SHA 来自上述 dirty integration tree 的当前字节。旧 R7 表中 11 个生产路径的当前 SHA 与其 §4.3 观察相符；新增的 `media-admission.ts` 与真实消费者 `revision-store.ts` 是 R8/R9 暴露的依赖。测试路径是验证来源，不应冒充生产锁文件。

| ID | 生产路径及当前 SHA-256 | 关键符号/职责 | 实际消费者 | 相关测试/fixture | 闭包状态 |
|---|---|---|---|---|---|
| SRC-01 | `src/host/materialize/comparison-identity.ts` `87e277d1d7699e15fdfa6b622dac581b66c35326bf1d182057f03b3b31767775` | `comparisonIdentityText`；比较身份文本 | `materialize-service.ts` | `tests/agent-driven/integration/nl-011-v2-claim-observer.test.ts`、`nl-011-v2-host-guards.test.ts`、`nl-011-v2-host-verdicts.test.ts` | 映射到测试，仍须从 R7 assertion 逐断言回链 |
| SRC-02 | `src/host/materialize/materialize-service.ts` `4b31ed0ae5a729a9bba8f6f47db77dff567ab2a5106c2c2b3962b4c04a440248` | `MaterializeService`、lease/heartbeat、producer orchestration | Host composition、materialization workflow | `tests/wave2/m3/materialize-service.test.ts`、`lease-and-recovery.test.ts`；NL-011 claim observer/guards/verdicts | 候选 SHA 相对 R7 已不同；应按当前候选重新钉定，不沿用旧值 |
| SRC-03 | `src/host/materialize/materialization-store.ts` `6a032f49c8387760eabd69e0c32758c7d1a262211dbe80466252311f118e8a32` | `MaterializationStore`、持久化/读回/状态转换 | `MaterializeService`、Host route | `tests/wave2/m3/materialization-store.test.ts`、`lease-and-recovery.test.ts`、M4A harness；NL-011 preview receipts | 映射到测试；consumer 与 assertion 锚点待逐项登记 |
| SRC-04 | `src/host/materialize/binding-service.ts` `4e1930dd60ea786d1d7461da0a192c9d431a42bb9c27797e725a7f977f0c5338` | `BindingService`、`bindingDigest`、`rightsDigest` | Materialize workflow | `tests/wave2/m3/binding-service.test.ts`、NL-011 `nl-011-v2-materialize-bindings.test.ts` | 映射到测试；逐断言锚点待登记 |
| SRC-05 | `src/host/materialize/proxy-renderer.ts` `a2fbcd84fe2c7456eb23102f9b888f8a7afd71e2e54e47a2fd52405dcd980a10` | `ProxyRenderer`、限制/工具错误分类/lineage digest | Materialize workflow | `tests/wave2/m3/proxy-renderer.test.ts`、`lineage-and-limits.test.ts`、M4A harness | 映射到测试；tool.version 仍不闭合 |
| SRC-06 | `src/host/materialize/derived-artifact-store.ts` `be449c128b87fd4e03f539f064be6a685713d9e1283d646825b5b4df30203278` | 派生 proxy/segment 存储 | Proxy/materialize pipeline | `tests/wave2/m3/derived-artifact-store.test.ts`、`drain-liveness.test.ts` | 测试映射需回到 R7 主张确认适用性 |
| SRC-07 | `src/host/projects/migrated-asset-ledger.ts` `67cf33e938ad98c3a995ae02759d6f1fd82e1110775a6da1c3e6710916e814f9` | migrated asset ledger/bootstrap/attention | Host project/adoption flows | `tests/wave2/w2-asset-ledger.test.ts`、`w2-host-composition.test.ts`、`w2-ledger-attention.test.ts` | 已有覆盖源，逐 assertion 映射待登记 |
| SRC-08 | `src/host/projects/asset-inventory-port.ts` `25a1c17a319f067195f2d17035b10ee865961db46b4d7bd4be5bca93a2da2ea7` | `AssetInventoryPort`、asset inventory facts | Migrated ledger/Host composition | `tests/wave2/w2-asset-inventory-port.test.ts`、`w2-host-composition.test.ts` | 映射到测试，逐 assertion 映射待登记 |
| SRC-09 | `src/host/server.ts` `b93d8c25db0611aae6f64fe9ca030b98aa37c7a67e476702063b9a0af686777d` | Host route/composition and service wiring | Host runtime | `tests/wave2/w2-host-composition.test.ts`、NL-011 host tests、architecture fitness | 生产路由需按 R7 每条 assertion 指定具体 route/line |
| SRC-10 | `src/contracts/agent-driven-types.ts` `6ddb1ba251c4014822170f0b0d2981d7afb50617e38061ce6e8f81fa1528dfc5` | Agent-driven request/response/artifact contracts | Agent-driven Host/services/repositories | `tests/agent-driven/integration/research-template-v2-source-identity.test.ts`；NL-011 contract/integration suite | 类型被多模块消费；完整 consumer/import registry 未闭合 |
| SRC-11 | `src/contracts/wave2-types.ts` `969c10228729156c273c43a29762f7c127b2af9fe01c0127bc821a9e84876976` | Materialization/impact/controlled write contracts | Wave2 materialize/revision services | `tests/wave2/m3/*`、`tests/wave2/m4a/*`、NL-011 host suite | consumer/import registry 与 R7 assertions 待双向闭合 |
| SRC-12 | `src/host/media-admission.ts` `499e75d1c94aecfacddeb826a1b13f68806793436c1b39347d21658f9856cefc` | `MEDIA_ADMISSION_DEFAULT_CAPACITY`（line 90）、producer states、capacity parser、reason/lease decisions | `revision-store.ts`（常量与 admission consumer，lines 597/630/1857）；`research-template-v2-identity.ts`（profile identity） | `tests/host/media-admission.test.ts`；`shared-media-admission-host.test.ts:42-120`（真实 Gateway 项目创建：202、队列保持、唯一占用者、释放后收敛）；`nl-011-a5-shared-admission-startup.test.ts:117-153,160-198`；`nl-011-a6-materialize-admission.test.ts:136-167,173-203`；`nl-011-a7-capacity-authority.test.ts:144-165,173-195,238-281` | R8 原缺项；R9 只加观察锁且未接模板；已定位定义、消费者和关键断言段，但其余 A5/A7 及 R7 PLAN/Host assertion 仍未逐项登记，未进入唯一执行 registry |
| SRC-13 | `src/host/projects/revision-store.ts` `7963daef5316fd381f139168672bde8d370f3770b3da26db71d6f83f62b48fae` | `RevisionStore`、`claimMediaJob`（line 1760）、producer/lease/transaction state；读取 admission capacity 并用它决定 shared claim | `PersistentJobStore.claimMedia`（`src/host/persistent-job-store.ts:157-160` 转调 `claimMediaJob`）；四个真实 producer：created_task、created_preview、materialize、project_creation | `nl-011-v2-claim-observer.test.ts:357-378`（生产调用点归属分类）；`:501-554`（created_task 真实拒绝且无 attempt）；`:562-631`（created_task/created_preview 双生产者拒绝且行不变）；`nl-011-a6-materialize-admission.test.ts:136-167`（materialize 等待后同一 job 恰一次）；`shared-media-admission-host.test.ts:42-120`（Gateway 项目创建真实路径）；`nl-011-a5-shared-admission-startup.test.ts:117-153`（重启后仍排队、释放后创建收敛）。producer 源调用：`created-task-worker.ts:66`、`created-preview-worker.ts:195`、`materialize-service.ts:396`、`project-creation-service.ts:90-98,155-172` | R9 未锁的真实消费者；现已把 4 个 producer 到统一 claim 的可见调用链和主要测试断言锚点标出。完整 importer/consumer closure、R7 所有 assertion 的正反映射、测试运行与唯一 registry 仍 OPEN |
| SRC-14 | `src/host/persistent-job-store.ts` `16ff80c1aa33148faf3b6e73d2c6ddbe3711345c69b0973a3b51e66e491a86bb` | Persistent job lifecycle/lease API | Host job workflows、`RevisionStore` | `tests/agent-driven/integration/nl-011-terminal-job-lease.test.ts`、`nl-011-v2-acceptance-composition.test.ts` | 下游消费者与 assertion 需与 R7 的 producer/job 断言逐项核对 |
| SRC-15 | `src/host/projects/sqlite-startup-seam.ts` `b418a2f5a2c19958c8c48a7debd77aa486c5b94cd14ade7dfb16b64c90eb6a5a` | `RevisionStore` 直接导入的 SQLite startup/migration seam；冷启动路径的运行时依赖 | `RevisionStore` (`revision-store.ts:5`)；Host/CreationApplication 使用同一 RevisionStore | A6-02 路径启动 Host；startup 专项测试 `nl-011-a9-startup-lock-seam.test.ts`、`nl-011-a9t-startup-atomicity.test.ts`、A7 初始化并发用例 | **候选 source registry 必须锁定该运行时依赖**；A9 跨进程竞争行为只有在 R7 明确要求时才作为独立验收断言。应进入 SRC-13 传递 import/source closure，不能把“测试未列为 R7 assertion”误判成“源码可不冻结” |
| SRC-16 | `src/host/agent-driven/created-task-worker.ts` `aee1903812a28d72517e96ae2cf9bad1b5490b1829da435d837988d16e28abdf` | `CreatedTaskWorker.drain` 在 line 66 以 `producer=created_task` 请求容量 | `PersistentJobStore.claimMedia` → `RevisionStore.claimMediaJob` | `nl-011-v2-claim-observer.test.ts:357-378,501-554,562-631` | R7 §4.3 未列；若其 producer claim 被 PLAN/Host 断言依赖，必须纳入完整 registry；具体逐项 assertion 映射 OPEN |
| SRC-17 | `src/host/agent-driven/created-preview-worker.ts` `e65d51c7cbe1e66da33a4d77de9f4a1cbe3ef607be7749ab8aceb925c46d2f72` | `CreatedPreviewWorker.drain` 在 line 195 以 `producer=created_preview` 请求容量 | `PersistentJobStore.claimMedia` → `RevisionStore.claimMediaJob` | `nl-011-v2-claim-observer.test.ts:357-378,562-631` | R7 §4.3 未列；若其 producer claim 被 PLAN/Host 断言依赖，必须纳入完整 registry；具体逐项 assertion 映射 OPEN |
| SRC-18 | `src/host/projects/project-creation-service.ts` `2c2e81942adf16a34bee13f168c34aa68ce99b7ca80c0ec66a17b5fbeb8920a0` | `ProjectCreationService` 两处 `claimMedia` 调用（lines 90-98、155-172），`producer=project_creation` | `PersistentJobStore.claimMedia` → `RevisionStore.claimMediaJob` | `shared-media-admission-host.test.ts:42-120`；`nl-011-a5-shared-admission-startup.test.ts:117-153,160-198` | R7 §4.3 未列；真实 Host 项目创建 producer 未进入 R7 11 路径表；必须纳入或由完整 source→assertion map 说明不适用，当前 OPEN |
| SRC-19 | `src/host/agent-driven/research-template-v2-identity.ts` `30ff8165e0e58349c5fc26d660619a813ce04439dd9abe1edf379a137f92c006` | `verifyV2SourceIdentity` 计算并核验 V2 源身份；其闭包将 `media-admission.ts`（line 189）及 `sqlite-startup-seam.ts`（line 203）等纳入 source identity | `research-template-v2-schema.ts:12-16,232,453-511` → `agent-schema.ts:2,38-43` → `ProductSqliteRepository` (`product-sqlite-repository.ts:9,58-60`) → CreationApplication/preview/task persistence | `research-template-v2-schema.test.ts:161-164`；`research-template-v2-source-identity.test.ts:120-137,300-327,936-941`；E-1 Host composition 的相同 schema path | **候选 source registry 必须锁定 schema→identity 运行链及 identity 自身**；identity 自列路径 SHA 只证明内部 closure contract，不能取代外层 source/CAND/PREP bytes 对账。该项是运行时 source/receipt 依赖，不是“容量值 consumer”。完整 closure path set 仍待 registry 枚举与三方 hash |
| SRC-20 | `src/host/agent-driven/research-template-v2-schema.ts` `9a2b6608073c966f125863599d22d84fe4913f4da4a614d3e40b39b3d9316289` | V2 schema migration、receipt verifier，并调用 SRC-19 的 `verifyV2SourceIdentity` / SQL digest | `agent-schema.ts` → `ProductSqliteRepository` → CreationApplication / Host persistence | V2 schema receipt 与 source-identity tests；E-1 Host composition | 新增的 transitive runtime source；候选唯一 registry / F2-02 须绑定其 source/CAND/PREP SHA；测试运行未执行 |
| SRC-21 | `src/host/agent-driven/agent-schema.ts` `ed12afe8e3d9e8db82c897821ad6015070225df3205f33e531bded633a7a6821` | 调用 V2 schema verifier/migrator，持久化并复核 schema receipt | `ProductSqliteRepository` (`product-sqlite-repository.ts:9,58-60`) | `nl-011-v2-acceptance-composition.test.ts` 与 schema tests；E-1 Host composition | 新增的 transitive runtime source；候选唯一 registry / F2-02 须绑定其 source/CAND/PREP SHA；测试运行未执行 |
| SRC-22 | `src/host/agent-driven/product-sqlite-repository.ts` `d2233cae1669f42f3236cb793c7f4a2864bb9d2fc467be2bb56531cef09f9226` | 构造时对共享 `RevisionStore` connection 调用 `applyAgentSchema`；V2 identity/schema verifier 的实际生产入口 | `CreationApplication` (`creation-application.ts:332`)；`CreatedPreviewWorker` (`created-preview-worker.ts:46`)；其他 task/preview services | E-1 实际 Host composition；`nl-011-v2-acceptance-composition.test.ts`、V2 schema tests | 新增的 transitive runtime source；候选唯一 registry / F2-02 须绑定其 source/CAND/PREP SHA；不能因其不在 R7 旧 11 路径表而排除 |

### Source SHA revalidation（2026-12-13，只读）

MAIN 从本表 SRC-01…SRC-22 逐行读取记录的相对路径与 SHA-256，并对照当前实现工作树 `Narralens-agents/main-integration` 的相同文件重新计算：**22/22 路径存在且当前摘要与本表一致；0 个缺失、0 个不匹配**。实现树当前 branch 为 `agent-driven/main-a-integration`、HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`，工作树仍有 466 个 porcelain 项（131 tracked、335 untracked）。计划维护树仍为 `migration/m2.2-coordinator-persistence`、HEAD `5bfd7ac68990ea59b5ecb89daeaab958ed5a17a8`，工作树有 245 项（54 tracked、191 untracked）；两个工作树未合并。

此项只证明本表已有 22 个源码摘要仍对应上述脏实现树当前字节；**不证明**这 22 项已覆盖完整依赖图，不证明 source/CAND/PREP 一致，不证明任何测试运行通过、候选冻结或 NL-011/H5 PASS。R7 assertion 到源码/消费者/测试/命令的双向关系与唯一 registry 仍 OPEN；`tool.version` 关库重开已有 §5.8 定向测试，但尚未纳入完整闭包和冻结候选。

### 3.1 映射质量边界

上表只证明当前源码路径、当前字节摘要以及可见的直接 consumer/test 线索。目录名/测试名相符不等于具体断言覆盖了 R7 判据。下一步必须为每条 R7 PLAN/Host assertion 增加唯一 assertion ID、源码符号和行锚点、消费调用链、test 文件与测试名/断言锚点、执行命令 ID；不能证明的行标记 OPEN，不从测试数量推断覆盖充分。

### 3.2 已复核的共享媒体容量链断言锚点（只读定位，未运行）

| producer | 真实生产调用 | 直接证据断言 | 能证明的窄事实 | 当前不能推出 |
|---|---|---|---|---|
| `created_task` | `created-task-worker.ts:66` → `PersistentJobStore.claimMedia` → `RevisionStore.claimMediaJob` | `nl-011-v2-claim-observer.test.ts:501-554`：真实生产者被容量拒绝、占用数/容量、持有者前后状态、请求 job 身份及 queued/attempt=0；双生产者部分 `:562-631` | 一个真实 worker 的拒绝保持行不变；与 `created_preview` 的两种来源归属可被分别识别 | 全量队列 fairness、所有 R7 判据、实际测试已通过 |
| `created_preview` | `created-preview-worker.ts:195` → 同一 claim 链 | `nl-011-v2-claim-observer.test.ts:562-631`：producer、生产模块路径、队列 job 身份、queued/attempt=0 | 两类 agent-driven producer 都由自己的生产模块请求同一个容量 authority | 其它 producer 已覆盖或 readiness 执行模板已闭合 |
| `materialize` | `materialize-service.ts:396` → 同一 claim 链 | `nl-011-a6-materialize-admission.test.ts:136-167`：预算占用期间 queued/no lease/attempt=0、无 running event、occupancy 不变；释放后同一 job attempt=1 且恰一个 running event；并发顺序 `:173-203` | 物化 producer 的等待和恢复被显式断言 | 所有故障边界/进程重启/producer 生命周期均已通过 |
| `project_creation` | `project-creation-service.ts:90-98,155-172` → 同一 claim 链 | `shared-media-admission-host.test.ts:42-120`：真实 Gateway create 请求 202、目标 job 排队且无 lease、唯一占用者、释放后同一项目创建成功；A5 重启场景 `nl-011-a5-shared-admission-startup.test.ts:117-153` | 项目创建不是绕过共享容量的独立通道；拒绝后保持等待并收敛 | R7 的 CAND/PREP/PLAN/tool 锁完整性或 H5 PASS |

### 3.3.1 SRC-15…SRC-22 对 R7 的逐项适用性裁定（静态映射，未执行）

这里区分“R7 明确的运行时断言依赖”与“邻接代码/测试存在”。`REQUIRED` 表示下一版 readiness source registry 必须纳入对应 source→assertion 关系；它不表示相应测试已运行或通过。`OPEN` 表示当前资料不能证明纳入或排除，闭包门不得据此冻结。当前 R7 原件及 28 路径模板均不修改。

| Source | R7 assertion / 依据 | 当前裁定 | 下一版闭包所需处理 |
|---|---|---|---|
| SRC-15 `sqlite-startup-seam.ts` | `RevisionStore` 直接 import，E-1 启动的 Host 实际加载；A9 两进程测试另测 startup contention，但 R7 未明示该独立场景 | `REQUIRED` 为传递运行时 source pin；A9 行为不另立 acceptance assertion，除非 R7 明确要求 | 纳入 SRC-13 import/source closure 与 F2-02；记录 `revision-store.ts:5` import 和精确 SHA。保留 A9 测试为静态相关证据，冻结候选运行前不记 PASS |
| SRC-16 `created-task-worker.ts` | R7 §5.4 与 §7 A6-02 明确要求“四 producer contention”；§3.2 的 `created_task` 行给出生产调用及 `nl-011-v2-claim-observer.test.ts:501-554,562-631` 断言锚点 | `REQUIRED` → A6-02 `created_task` | 下一版 source registry/F2-02 纳入此生产路径及精确 SHA；将唯一 assertion、源符号/行锚点、test assertion 和 E-1 结果证据路径绑定。测试尚未在冻结候选运行 |
| SRC-17 `created-preview-worker.ts` | R7 §5.4 与 §7 A6-02 的“四 producer contention”；§3.2 `created_preview` 行及 `nl-011-v2-claim-observer.test.ts:562-631` | `REQUIRED` → A6-02 `created_preview` | 同 SRC-16；明确它与 `created_task` 是两个生产者断言，不能由同一“容量路径存在”结论合并代替。测试尚未在冻结候选运行 |
| SRC-18 `project-creation-service.ts` | R7 §5.4 与 §7 A6-02 的“四 producer contention”；§3.2 `project_creation` 行及 `shared-media-admission-host.test.ts:42-120`、A5 restart 锚点 | `REQUIRED` → A6-02 `project_creation` | 下一版 source registry/F2-02 纳入项目创建生产路径及精确 SHA，并把 Gateway 创建、排队/lease 状态、释放后收敛及重启断言分开绑定。测试尚未在冻结候选运行 |
| SRC-19…SRC-22 V2 identity/schema chain | `research-template-v2-schema.ts` 导入 SRC-19；`agent-schema.ts` 调用该 schema verifier；`ProductSqliteRepository` 在共享 `RevisionStore` connection 上调用 `applyAgentSchema`；CreationApplication 与 preview/task persistence 构造该 repository。E-1 Host composition 将经过此 schema/receipt path | `REQUIRED` 为 E-1 runtime source dependency；identity digest 与迁移 receipt 是其行为证据链的一部分，不只是旁路文档 | 唯一 registry/F2-02 纳入 SRC-19…SRC-22，列明 import/constructor 链、三方 SHA、identity closure 文件清单及 assertion。测试锚点 `research-template-v2-schema.test.ts:161-164`、`research-template-v2-source-identity.test.ts:120-137,300-327,936-941`；未在冻结候选运行 |

裁定后状态仍为 `INVENTORY_IN_PROGRESS / READINESS_NO_GO`：SRC-12…22 中已识别的 A6-02 与 Host startup/schema runtime dependencies 必须进入未来 source registry/F2-02；这些是静态来源映射，没有冻结候选测试运行证据。A6-02 环境、竞争时序和结果字段及其它 R7 assertion 的双向映射仍未全部完成。未形成唯一冻结 registry、未执行冻结候选测试、未完成独立复核，因此不得转为 R7 PASS 或授权 H5。

### 3.3.2 A6-02 shared-capacity assertion 的生产依赖闭包（静态；尚无运行证据）

R7 §7 将 A6-02 定义为“四 producer contention”，§5.4 将 capacity 默认值绑定到 `MEDIA_ADMISSION_DEFAULT_CAPACITY`。据此，未来 A6-02 的最小生产依赖链为：

`SRC-12 media-admission.ts`（容量定义/语义） → `SRC-13 revision-store.ts`（唯一 claim 裁决及事务状态） → `SRC-14 persistent-job-store.ts`（producer 使用的 claim API） → 四个 producer（`SRC-16 created_task`、`SRC-17 created_preview`、`SRC-02 materialize`、`SRC-18 project_creation`）。`SRC-09 server.ts` 是 R7 已锁 Host composition 来源，须在最终断言中证明四个 producer 均由受审 Host composition 实例驱动。这个链条是来源/consumer 关系，不等于 concurrency 测试已通过。

| Assertion ID | Producer | 生产入口与共享依赖 | 现存静态测试锚点（未运行） | 必需锁定 | 当前证据状态 |
|---|---|---|---|---|---|
| A6-02-CAP-01 | `created_task` | `SRC-16:66` → `PersistentJobStore.claimMedia` (`SRC-14`) → `RevisionStore.claimMediaJob` (`SRC-13`) → capacity authority (`SRC-12`) | `nl-011-v2-claim-observer.test.ts` SHA-256 `bae3e7bd68efe6de372eedbcebd084460a36005519a54091ebc645d6ef442653`; `it("a REAL producer's claim behind a live holder is observed, attributed and refused with CAPACITY_EXHAUSTED")` (501–554): asserts real producer attribution/path/function, occupied=capacity=1, holder identity/owner/state/attempt independently read before+after, request bound to its own queued job and refusal leaves queued/attempt=0. Cross-role refusal assertion is the following test (562–631), also covers `created_preview`; source read only, not executed. | SRC-12/13/14/16，加 R7 已有 SRC-09；source/CAND/PREP SHA 同一 registry | 精确静态锚点已登记；本轮及冻结候选测试 NOT_RUN |
| A6-02-CAP-02 | `created_preview` | `SRC-17:195` → 同一 claim API/authority | 同一测试文件及 SHA `bae3e7bd68efe6de372eedbcebd084460a36005519a54091ebc645d6ef442653`; `it("TWO DIFFERENT real producer roles really were refused behind the same live holder")` (562–631): asserts separate `created_task` and `created_preview` production callsites, same live holder, attributed `CAPACITY_EXHAUSTED`, occupied/capacity=1, distinct own-job identity (preview resolved from durable queue), independent holder reads, and both waiters remain queued/attempt=0. Source read only, not executed. | SRC-12/13/14/17，加 SRC-09 | 精确静态锚点已登记；本轮及冻结候选测试 NOT_RUN |
| A6-02-CAP-03 | `materialize` | `SRC-02:396` → 同一 claim API/authority | `nl-011-a6-materialize-admission.test.ts` SHA-256 `2e5eac8e4aae73166680fcdfac015e220942ab5ad7512f8075bb94821f728f95`; `it("does not claim a real materialization while the shared media budget is spent, and claims the same job once it is free")` (136–167): asserts queued/no lease/attempt=0/no running event while occupied and same job is claimed once after release; `it("runs one materialization at a time under the shared budget, and runs the next one when the first gives the slot back")` (173–203): asserts second job waits without attempt/event then runs once after first releases. Source read only, not executed. | SRC-12/13/14/02，加 SRC-09 | 精确静态锚点已登记；本轮及冻结候选测试 NOT_RUN |
| A6-02-CAP-04 | `project_creation` | `SRC-18:90-98,155-172` → 同一 claim API/authority | `shared-media-admission-host.test.ts` SHA-256 `a4775732561c9a407f0b6e36bf27a1aceff7a7b5f37897d607a6314a23a5e3ea`; `it("a real Host project creation waits for the shared media budget instead of taking a lease of its own")` (42–120): asserts real Gateway create returns accepted/queued without lease behind live occupier, sole occupied slot remains with holder, and same creation succeeds after release. Restart companion `nl-011-a5-shared-admission-startup.test.ts` SHA-256 `19bca67560f29ed58f7e2993c6eddeb73ec31c93eb410799debca6196650f3c5`; `it("starts a second Host on the same database while a creation waits for the shared media budget, and converges it afterwards")` (117–153): same DB reopen retains queued/no-lease/attempt=0, no running event/attention, then succeeds after release. Source read only, not executed. | SRC-12/13/14/18，加 SRC-09 | 精确静态锚点已登记；本轮及冻结候选测试 NOT_RUN |

#### A6-02 生产者数量与竞争判据（静态语义已对齐；运行仍 NOT_RUN）

R7 §7 的“A6-02 timeline/job 终态及四 producer contention”与 E-1 判定器并非要求四类 producer 都各自被拒绝：拒绝只对争用时已排队的 waiter 有意义，holder 本身不能同时是被拒绝者。dirty integration 的 E-1 用同一容量为 1 的 Host/ledger 在一轮中驱动四类 producer，并验证所有四类 job/输出；在各阶段真实 holder 与等待者角色不同。静态执行顺序为：

| 生产者/角色 | E-1 建立与判定锚点（`nl011-v2-materialize-host-driver.ts`） | 同一轮的职责 |
|---|---|---|
| `project_creation` | project A `1632–1637`；project B `1694–1700` | A 创建完成；B 先排在 task holder 后，之后在最终争用窗口取得槽位并被 park |
| `created_task` | task 入队 `1658–1664`；holder lease 等待 `1676–1683`；随后 task settlement `1709` | 先真实取得槽位并产生 SOURCE_ONLY；在最终争用阶段之前释放，不能被错误算作最终 waiter |
| `created_preview` | Host preview job 等待 `1751–1757` | 最终争用窗口中的正常 producer/waiter，源于 task 自己的 SOURCE_ONLY |
| `materialize` | `runMaterializeProducer` `1741–1745` | 最终争用窗口中的正常 producer/waiter |

与其对应的纯函数判据位于 dirty integration `nl011-v2-materialize-host-verdicts.ts`：`PRODUCERS` 列出四类（33–34）；`judgeContention` 要求完整快照、有效 live holder、至少两个不同 waiter producer，且每个 waiter 为 queued/attempt 0/no lease/no running event、不能是 holder 同一 producer（175–约207）；`judgePreReleaseRefusals` 默认要求两个不同 waiter role 的真实容量拒绝，并验证 round-owned waiter、角色归属、occupied/capacity 和 holder 前后读（779 起）；`judgeProducers` 对四类均要求有 round-owned job、每 job 恰一次 running event 并到达预期终态（940 起）；`judgeOutputs` 对四类均要求各自产物（1062 起）。driver 将 verdict 与 `claim_refusals`、holder、waiting、timeline 写入 `summary.json`/`contention.json`/`timeline.jsonl`（约 1799、2199–2230）。

因此冻结解释应写为：**四类 producer 均参与同一轮容量为 1 的端到端作业并均须有终态及产物；争用窗口需形成跨 producer live-holder/waiter 关系，至少两个不同 waiter role 的拒绝满足完整归因，放行后按被判为 eligible 的 waiter 规则收敛。**不要求四类都被拒绝。这个解释符合 E-1 的既有判定器与 R7 的四 producer 范围，不改门槛；readiness 候选仍须逐字段绑定上述函数、输出、E-1 命令三联与 A6-02 复核回执。当前仅完成静态语义映射，E-1 未运行，summary/timeline/最终四角色输出均无本轮运行事实，故 A6-02 运行状态仍为 `NOT_RUN`，不能判 PASS。

SRC-15 与 SRC-19…22 现已从实际 import/constructor 链确认属于 Host 冷启动/持久化的传递运行时来源，应进入下一候选的唯一 source registry 与 F2-02。A9 双进程启动并发测试是否为独立 R7 acceptance assertion 是另一问题：当前只把它作为 SRC-15 的测试来源，不把它擅自扩成 H5 场景。`SRC-12…22` 及本段 SRC-15/SRC-19…22 的静态闭包仍须与 SRC-01…11、测试/fixture、§4.1 helper 和 §4.4 build dependency 统一去重，生成 source→CAND→PREP registry；当前没有该完整 registry，也没有冻结候选测试运行证据，不能以本表替代完整 F2 或执行期锁。

上述是从当前脏集成树观察到的源码与 test assertion 行锚点。行号绑定到 `fe665c32…` 上另有 466 项 dirty 的工作树，不是冻结文件；没有执行这些测试，也没有证明它们覆盖全部 R7 assertion。测试结果必须从冻结候选重新执行并记录原始 stdout/stderr/exit。

### 3.3.3 A6-04 materialization / rights / proxy / media-source 静态测试映射（未运行）

R7 的 A6-04 是未来 E-1 结束后的真实结果复核，不是本地单测的替代品。以下只登记当前测试源码中能支撑的断言范围，并标明尚不能证明的输出事实；各文件摘要取自 integration worktree 当前字节，测试均未在本轮运行。

| R7/A6-04 断言面 | 精确测试锚点（路径、SHA、测试名） | 可由测试源码支持的断言范围 | 仍须 E-1 真实结果证据 |
|---|---|---|---|
| Materialization 完成状态、proxy、lineage、阻断与释放容量 | `tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts` SHA-256 `0e12f1f073f41a5aec3cc2c44b0cd1a8153811535006559e897c88e3ba2dca70`; `it("the materialization has to be ready, with its proxy, its lineage and the slot given back")` (427–450) 断言 ready_for_adoption、proxy/lineage 存在、blocking reasons 为空、lease 已释放、occupancy=0，并对 failed/stale/no-proxy/no-lineage/blocked/held-slot 负例拒绝 | 判定器接受/拒绝规则及负例有静态断言锚点；它操作 synthetic verdict input，不执行真实 Host/renderer/materialization | E-1 materialization row、job terminal、proxy/lineage 原始路径与 SHA、来源资产/rights binding、blocking reasons 和 lease/occupancy 事实；A6-04 review 三联和最终 verdict |
| Native plan 与真实绑定、资产、范围及连续 timeline 的对应关系 | `tests/agent-driven/integration/nl-011-v2-materialize-bindings.test.ts` SHA-256 `37a3031ca81406422e003ca94951b51dee56984d0ec46e28ec364ab55fda0859`; `it("the bindings the driver builds become a native plan on production's own classes")` (249–299) 调用生产 `BindingService`/`NativePlanBuilder` 并逐字段核对 segment/clip/asset digest/半开 source range/timeline 连续性及 selection 覆盖；`it("a plan whose clips do not map one to one onto the segments is caught, field by field")` (300 起) 检查变异负例；`it("an ineligible or too short asset is never bound, and the round refuses instead of inventing one")` (391–400) 检查不合格素材拒绝；`it("the red twin: what the round of candidate g built is refused by the Host's own reasons")` (402 起) 检查生产 binder/plan builder 对旧错误输入的具体拒绝 | 类级绑定、原生计划映射、素材资格和错误拒绝的源码测试覆盖；不证明 E-1 本轮的输入来源或实际 output bytes | 真实 project/source/materialization/proxy 的身份链，逐个 segment 的 input asset SHA、license/rights、源区间及输出区间；实际产物与 plan/proxy 的 SHA 绑定 |
| Rights/source/preview composition 的封套完整性 | `tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts` 同一 SHA；`it("the composition has to be COMPLETE: the material, the inputs, the source and the preview")` (505–562) 对注册音频、Script+Storyboard 输入、SOURCE_ONLY、预览绑定到本轮 source、receipt 与五类 preview parts 进行正负断言；`it("the preview's receipt is VERIFIED, and a check that did not run is not green")` (564–587) 对 receipt digest 验证与未运行拒绝 | verdict helper 要求材料、输入、source 和 preview 组成完整，receipt 必须真实验证；这些仍是合成判据输入，不证明实际 ledger/文件权利 | 每个素材的 ledger 权利状态、来源记录、Script/Storyboard/source refs、preview receipt 原件及 SHA、receipt parts 和实际验证结果；不得只提供聚合 PASS 字符串 |
| 内容候选生成到生产 binding / Host 原因 | `tests/agent-driven/integration/nl-011-v2-materialize-bindings.test.ts` 同一 SHA；`it("a pin that names a proposal the comparison does not carry refuses, and never substitutes one")` (232–237)、`it("a pinned single-segment proposal is not replaced by a multi-segment one")` (239–247)，以及上述 production classes/red-twin 用例 | pinned proposal 不被静默替换，错误单段/绑定由对应生产类拒绝；测试源码不证明 E-1 使用了同一候选或 source snapshot | E-1 的 pinned proposal/comparison/source SHA、候选输入、Production response、accepted/refused reason 与 materialization 的逐项关联 |

**结论：**当前测试源码为 A6-04 判定逻辑与部分生产类提供了精确静态锚点；没有任何一行可因此登记为 E-1 运行 PASS。完整 assertion→生产源→consumer→测试断言→唯一命令 registry 仍须把这些锚点纳入，并由实际 A6-04 结果材料逐字段复核。

### 3.3.4 A6-01 / A6-03 / A6-05 判据覆盖和证据缺口（静态；未运行）

| R7 判定面 | 精确测试锚点与 SHA | 源码测试实际检查 | 尚未证明/必须保留 OPEN |
|---|---|---|---|
| A6-01 summary/verdict completeness | `nl-011-v2-host-verdicts.test.ts` SHA-256 `0e12f1f073f41a5aec3cc2c44b0cd1a8153811535006559e897c88e3ba2dca70`; `it("the round's verdicts are all named, and a check that did not run is not green")` (660–约710) 以合成 round 输入要求全部已命名 verdict 为真且 failures 为空；缺少任何未运行项不能被算绿 | `evaluateRound` 的聚合谓词和 named-verdict fail-closed 行为 | 真实 E-1 的 `summary.json`、各独立 verdict 原件、必需 ID 集、检查状态、汇总与文件 SHA；静态测试不证明执行确实发生 |
| A6-03 resource ledger / observed peak / cleanup | 同一 `nl-011-v2-host-verdicts.test.ts` SHA；`it("the budget is one row that says one, and nothing else")` (310–320)、`it("the peak verdict refuses a peak above the limit and refuses an unobserved peak")` (322–332)、`it("the peak states that it is a SAMPLED peak, and what that limit is")` (410 起)、`it("a Host that did not close in time is not a cleanup and not a stopped round")` (452–458) | 对唯一容量行、容量>1/缺失拒绝、超限与未采样峰值拒绝，以及 15 秒内未关机拒绝 | E-1 原始资源样本和采样间隔、运行时峰值、CPU/GPU/进程收尾、Host close stdout/stderr/exit、授权预算与超限条件；合成 verdict 样本不证明本机资源运行 |
| A6-05 preview parts / subtitle / narration provenance | `nl-011-v2-preview-receipts.test.ts` SHA-256 `a6b4644485c610d6ead24de1f307d5cf4f5cb374849a8a293ded77bfec0baea7`; `it("the receipt is verified, not counted: the digest, the identity and the five slots")` (342–358)、`it("a receipt that carries fewer than the five slots is refused")` (408–420)、`it("a part whose media kind is not the one of its slot is refused")` (441–454)、`it("a narration that is not the local AUDIO the round registered is refused")` (455–465)，以及 receipt/source/job/digest 负例 (359–407) | 预览回执内容摘要、prepared-source/job 身份、五槽完整性、字幕槽存在、part media kind、旁白绑定本轮登记音频摘要；错误读取拒绝而非空结果 | 当前映射只覆盖 receipt/part 元数据与摘要。未找到这组 NL-011 integration tests 对 E-1 输出做真实完整视频 decode、VTT 时间区间/字幕文字审核或关库重开读回 `tool_json` 的断言。A6-05 仍必须以 E-1 导出媒体全解码、VTT bytes 与目标语言/时间线核对、materialization/proxy/tool identity 关库重开回执、所有输出 SHA 作结；现有静态测试绝不关闭该缺口 |

以上三个判定面的测试文件均为只读源码定位，本轮没有运行。A6-01/A6-03 的测试验证判定器，A6-05 的 receipt tests 验证预览清单；它们都不生成真实 H5 运行事实，也不授权执行。

### 3.3 容量依赖的 source-closure 未闭合项

当前只读搜索显示，容量 authority 还经过 `media-admission.ts` 的 importers、`PersistentJobStore` 和四种真实 producer。`server.ts` 已在 SRC-09，`materialize-service.ts` 已在 SRC-02；SRC-14/15/16/17/18/19 记录其余新增路径。这里仍有关键裁定未做：逐条从 R7 PLAN/Host assertions 反查这些路径的适用性，并把适用路径统一写入 source registry / F-2-02 / N-00/N-10 校验。不能因为测试存在就自动纳入全部文件，也不能因为 R7 原 11 路径未列就自动排除；逐项裁定前都保持 OPEN。

## 4. 执行注册表闭包（R7 → 下一候选必须整体重建）

| 当前互相独立维护的对象 | 历史问题/风险 | 新候选必须满足 |
|---|---|---|
| R7 §4.3 的 11 路径来源表 | 未含 media-admission 与 revision-store | 生产源唯一 registry 应由完整 assertion→symbol→consumer 图派生；测试/fixture 有独立 registry 与类型字段 |
| R7 source-lock 模板与其 SHA | 模板停留在 28 路径；模板存在不等于已进入 CAND/PREP | 从唯一 registry 生成模板、SHA 与数量；source/CAND/PREP 使用同一 registry SHA/ID 集 |
| R7 N-00c/N-10 内嵌 `len(files)==28` | 固定字面数允许观测锁改变而执行仍读旧模板 | 消除手写旧计数；执行检查器读取 registry manifest 并验证路径集合、摘要及所有三份树 |
| R7 F2-02 | 输入引用 §4.3 旧范围 | F2-02 消费同一 registry 输出；所有 source rows 恰有 source/CAND/PREP 哈希，否则 FAIL |
| R7 §6.3 DAG/命令账本 | 文档 ID、run_step ID、mutation ID可能分叉 | DAG 节点、命令、预期三联、证据路径双向对齐；孤儿/缺项/重复一律拒绝 |
| Route B 五组变异 | R11 的标题集合 exact 不能证明目标语义断言 | 每个 mutation 冻结 expected failure class + test/断言锚点；collector 对标题、类别、位置三者校验；setup/TypeError 不得算目标红 |
| tool-lock / N-11…N-13 | 路径、版本、hash 和真实解析仍 OPEN | 说明观察阶段所需证据与未来 runtime lock 的界限；`tool.version` OPEN 继续阻断普通 PASS |

#### 下一候选唯一关系 Registry 的最小合同（设计输入，尚未实现）

为避免新增“又一份并列清单”，Registry 应按 **R7 normative assertion** 建模为唯一关系源，而非单独罗列源文件或测试文件。最小字段如下；具体格式可用 JSON，但冻结候选中只允许一个权威文件与一个摘要：

| 字段 | 最小内容 | 机器约束 |
|---|---|---|
| `registry_id` / `registry_sha256` | schema 版本、R7 精确 SHA、被审 source tree 身份；摘要按去掉自身摘要字段后的规范化字节计算 | source tree 唯一；输入 R7 SHA 不符即拒绝；自摘要可复算 |
| `assertions[]` | 每条 R7 normative assertion 的唯一 ID、原文定位（章节/行或稳定锚点）、predicate、验证层级（静态/PLAN/Host/A6/外部回执）、适用状态 | 与 R7 assertion catalog 双向集合相等；未纳入项必须是明确的人工/授权类 assertion 并注明独立回执类型，不能默默省略 |
| `source_edges[]` | assertion ID、source 相对路径/SHA、source 类别（应用源码/上游 pin/构建输入/私有输出/执行 helper）、consumer 符号及路径、import/call/生成关系 | 每条 `IN_SCOPE` assertion 列完整运行时 source 闭包；动态依赖逐边解析或明确不可解析；生产源无 assertion 关联时必须有可审查的排除理由 |
| `test_edges[]` | assertion ID、测试路径/SHA、测试标题、精确断言位置、正向/拒绝行为、fixture/真实生产入口标记 | “测试文件存在”或标题相似不能满足关联；fixture 不得标为真实生产入口；未执行测试标为 `SOURCE_ONLY/NOT_RUN` |
| `command_edges[]` | assertion ID、唯一 ledger command ID、命令定义摘要、cwd/输入身份、stdout/stderr/exit 证据目标或非命令回执类型 | 每条需执行的断言指定命令/三联；人工授权、MAIN 决定和人审属于非命令回执，不伪造 shell 行；ID 不得孤儿或重复 |
| `candidate_binding` | Registry 摘要、source/CAND/PREP 根身份、source entry ID 集与三方逐路径 SHA | 三方 ID 集及路径集合完全相同；增删改、旧模板摘要或手写数量与 Registry 不符即 fail closed |
| `status` / `exclusion_reason` | `OPEN`、`STATIC_MAPPED`、`FROZEN_UNRUN`、`RUNTIME_EVIDENCED` 等状态；不适用时给出规范范围依据 | `OPEN` 不可生成普通 PASS；`STATIC_MAPPED` 不得伪装成运行通过；排除理由须能回到 assertion 和场景范围 |

唯一派生关系应为：`R7 assertion catalog + source/consumer/test/command edges → Registry → source-lock、F2-02、N-00/N-10 检查输入和最终证据索引`。派生物可有自身摘要，但不能成为另一个手改的范围权威。最小负例需分别删去 source edge、consumer、test assertion、命令、A6 assertion 和动态 import 目标；还需复用旧 28 项模板及旧 Registry SHA。每个变异都须证明冻结 checker 拒绝，复原字节后回到基线。上述只是下一候选设计合同，不表示 Registry、checker 或负例已实现/运行，也不改变 H5 `NO-GO/NOT_RUN`。

### 4.1 R7/R8/R9 source-lock 精确集合差异（只读 JSON set 对比）

对比权威 JSON 的 `files[].path` 得到：R7 28/28 唯一路径；R8 32/32 唯一路径；R9 33/33 唯一路径。集合均是只增不删，但这不代表依赖闭包完整：

| 变化 | 新增路径 | 跟执行机制的关系 |
|---|---|---|
| R7→R8（+4） | `tests/wave2/m3/lease-and-recovery.test.ts`、`tests/wave2/m3/materialization-store.test.ts`、`tests/wave2/m3/materialize-service.test.ts`、`tests/wave2/m4a/harness.ts` | 加入验证/fixture 源；R8 独立复核随后发现，真实容量定义文件仍不在来源集合 |
| R8→R9（+1） | `src/host/media-admission.ts` | R9 新增观察锁中的定义文件，但 R9 未同步替换 R7 的 source-lock 模板和 N-00c/N-10 固定 28 条执行断言 |
| R9 漏失的相邻实现 | `src/host/projects/revision-store.ts`（真正消费默认容量）、`src/host/persistent-job-store.ts`（claim 接口转调）、producer 调用模块 | 不能从“R9 集合已含定义”推出消费者或实际 claim 路径的字节受锁保护；逐条 R7 assertion 适用性仍需完成，不能机械地把所有新路径都视为必需 |

此集合对比是已冻结 R7/R8/R9 JSON 文件的路径集合只读计算；它证明了这些候选的实际集合差异，不能证明新候选 registry 已建立或执行模板已经修复。

## 5. R11/R13 当前证据边界

- R11：197 个证据清单项 hash 核对完成；稳定窗口及聚焦测试、typecheck 有记录。其 `attribution: exact` 只比较失败测试标题集合，两个示例实际为 TypeError，因此语义级归因结论存在 MAJOR。
- R13：独立复核为 B0/M0/m0，接受两处定点修复、strict union 82/82 去重 ID 的窄范围证据。未签署 NL-011/H5；本计划树内的 R13 测试源码未集成，完整清单仅在实现树校验。
- R7/R8/R9：R8 缺 media-admission 定义；R9 把它加到观察清单，但未替换 R7 的执行模板/28 项断言，且漏掉 revision-store 消费者。
- `tool.version` OPEN；CAND/PREP、完整 source/CAND/PREP 字节闭包、PLAN、freeze、EXECUTE、Host、H5 均未运行或未获授权。

### 5.1 复用既有 R7 静态结构审计（避免重复盘点）

权威参考：`docs/execution/nl-014-consolidated-acceptance/NL011_R7_STATIC_AUDIT.json`，输入 R7 SHA-256 `2acbded68014a9c8ceb5ec636ed007b5712ed27ef16b4d6d875c49c581fe4c06`，checker SHA-256 `29f1358570a61db8cb3e6a0e1d4b148de63f9465965906c99bfdadccac007b80`。**历史 R1 结构自检**记录 `149/149` mapping/registered ID、75 个唯一命令 ID、ENV 开/关各 21 项、22 个工具 ID；无孤儿、缺项或重复，并对 5 个 Bash 块及 N-00c/N-10/N-11/N-13 内嵌 Python 作语法检查。结果只为 `PASS_STATIC_STRUCTURE_ONLY`，不是独立复核或 readiness 通过。当前 R15 静态审计计数见 §5.3；不得将本段历史的 149/149 作为当前计数。

### 5.2 R9 独立复核 findings 与下一候选的必要闭合（结构性整改，不是逐项补丁）

R9 冻结回执 SHA-256 `4cd6c8f56733ae5326b217d7b0cb885d519038e99e3d555adfb724cf40a3c948` 的未参与者独立复核结论为 **NOT PASS — BLOCKER 1 / MAJOR 1 / MINOR 0**，报告见 `docs/execution/nl-014-consolidated-acceptance/NL011_H5_PREPARATION_READINESS_R9/INDEPENDENT_REVIEW_R1.md`。复核者已独立复算其 6 项输入、466 项/24,838 bytes status snapshot 与 33 条 source-lock 行；因此 findings 是冻结候选设计/闭包缺陷，不是摘要失配。

| Finding | 冻结候选的具体失效 | 下一候选需提供的可复核闭合证据 | 关闭规则 |
|---|---|---|---|
| R9 BLOCKER-01 | R9 将 `media-admission.ts` 加入观察锁，却没有替换 R7 §4.6 执行模板，也没有改掉 N-00c/N-10 固定 `len(files)==28` 的断言；未来执行仍能消费旧 28 行模板，新增观察未必进入 source/CAND/PREP 比较 | 唯一 source registry 的 SHA 与完整 path/ID 集；从该 registry 派生的新 source-lock 模板及其摘要；N-00c、N-10、F-2-02 对同一个 registry SHA/ID 集读取并逐项比较 source/CAND/PREP 的记录；定向负例证明旧模板、删项、改项、旧数量不能通过 | 不接受“新模板存在”作为关闭证据；必须证明执行代码实际读取该模板/registry，且三方同一集合、每一项摘要一致 |
| R9 MAJOR-01 | `src/host/projects/revision-store.ts` 消费 `MEDIA_ADMISSION_DEFAULT_CAPACITY` 并决定 shared claim，但不在 R9 33 条 source-lock 或 R7 §4.3 中；只锁常量定义不能固定消费者行为 | 明确的 `media-admission.ts → revision-store.ts → persistent-job-store.ts → 四 producer` import/call chain；每条受 R7 assertion 依赖的生产源及唯一测试断言锚点；未适用项的来源依据；assertion→source→consumer→test→command 正向/反向映射 | `revision-store.ts` 不可再标成“邻接”；若它是 assertion 的运行时依赖，必须纳入 registry/F-2-02，否则必须以可复核的 R7 语义证明不适用 |

复核后不再以 R10/R11 等轮次标签切割微修。上述闭合项须并入第 4 节的统一登记模型；只有完整 R7 assertion/source/consumer/test/command 集合能双向闭合、并由单一 registry 驱动模板和执行校验后，才建立新的 readiness 候选。R9 及其失败报告保持只读历史；本节为整改计划与判据，不是复核通过、测试通过、冻结或 PLAN/H5 授权。

### 5.3 R7 当前静态语义审计 R15（证据更新，不等于完整语义闭包）

R7 工作证据 `NL011_R7_WORKING_EVIDENCE_MAIN_R1.json` 当前绑定 readiness SHA-256 `ffeebed41899b30979799f997b737ec67b0be653904ab1d4de40a9d1bc2a2594`、checker SHA-256 `080a7ce704ea29feb9c32d0e1aa69f0f1b99b5573d7f869c8f30be9f4e464e79`，并引用 R15 stdout SHA-256 `9f518db5919df8247a3697e836ad77fa9bda666e5aa0502fa91d8537e7a78b59`。R15 exit 为 0。相较 §5.1 所述的原始 R7 静态审计 R1（149 ID、结构检查），R15 已把机器检查扩至 150/150 映射与注册 ID、59 行主账本、49 个主 run-step 命令、25 个 Route B 命令、75 个声明命令、ENV 开/关各 21 个采集 ID、22 个工具采集 ID，并明确检查 13 个已声明语义不变量。R15 证据还记录 8 个 mutation probes 和 3 个 W-0 bootstrap probes 均拒绝预期变异/输入；相关报告和三联路径以 `NL011_R7_WORKING_EVIDENCE_MAIN_R1.json` 为准。

R15 的通过范围仍是 `PASS_STATIC_STRUCTURE_AND_DECLARED_SEMANTIC_INVARIANTS_ONLY`，没有证明完整 DAG、每条 guard、producer/consumer 边、全部写集、授权范围、外部工具身份或运行时 source/CAND/PREP 闭包，也没有执行 PLAN、freeze、EXECUTE、Host 或 H5。针对 `F4-6` / `A6-05` 的 `tool.version` 约束，R15 回执还明确列出“不观察外部工具路径/版本/摘要”和“不执行 PLAN/H5”。因此该静态 checker 不能充当 tool.version verdict consumer；负向范围证据已记录在唯一 Registry 对应行的 `negative_scope_evidence`，不作为 source/consumer/test edge，也不改变 OPEN。13 个不变量的机器名称为：`A1_requires_prior_review_authorization_and_external_metadata`、`A1_produces_observations_instead_of_consuming_them`、`A1_does_not_produce_G03`、`A2_closes_candidate_write_set`、`A6_waits_for_all_X_receipts`、`G03_budget_receipt_precedes_A1`、`G03_has_nonfixed_resource_limits`、`X5_waits_for_environment_close`、`external_declaration_precedes_capture`、`DAG_E_X_A6_order`、`ledger_E_X_A6_order`、`W0_external_metadata_and_fail_closed_io`、`A2_scope_has_no_undefined_B0`。当前第 2 节按判据和实现关系的叙述不是这些审计不变量的逐项源码—消费者—测试断言—唯一命令闭包；R15 不得替代该闭包、冻结或独立复核。历史的 149/149 R1 计数保持为历史记录，不应作为 R15 的当前计数引用。

**回执命名对账：**R7 正文 §11 的 checklist 将 R14 描述为当时“现行”回执；随后 `NL011_R7_WORKING_EVIDENCE_MAIN_R1.json` 将同一 readiness SHA `ffeebed4…b1d4` 的当前审计报告绑定到 R15 stdout SHA `9f518db5…78b59`，其完整三联和 exit=0 均存在。故本矩阵按工作证据 JSON 与 R15 三联记录当前计数；R14 保留为历史捕获。R14/R15 均只证明列明的静态结构与已声明不变量检查，二者都不证明完整语义闭包或 readiness 通过。R7 正文不作改写，以免改变其现有候选摘要。

R15 checker 的具体词句/位置与现有定向反例范围如下（行号绑定 checker SHA `080a7ce7…e464e79`，readiness SHA 绑定上表；均为文档文本检查，不是 Host 生产行为测试）：

| 机器不变量 | R15 checker 条件（`NL011_R7_static_audit.py`） | 已有 mutation probe | 仍缺的闭包证据 |
|---|---|---|---|
| A1 先有授权与外部元数据 | `required_text` 精确短语，约 L105–107 | `remove_main_resource_prerequisite` | A-1 实际授权使用、来源、consumer、唯一证据命令双向绑定 |
| A1 产观察而非消费 | `required_text` 输出清单，约 L108–110 | 无独立反例 | 对每个观察字段追到捕获命令及后继消费节点 |
| A1 不产生 G-03 | `required_text` 明确 MAIN 先签发，约 L111–113 | `misclassify_g03_as_a1_output` | 回执生产者/消费者和授权顺序的完整 DAG 证明 |
| A2 关闭候选写集 | 仅要求出现 `G-05-final`，约 L114 | 无 | G-05-final 与全部实际写路径、遗漏写路径负例及最终收口证据 |
| A6 等待全部 X 回执 | 仅检查 E/X/A6 完成短语，约 L115 | 无 | 每个 X receipt 对应的唯一 source、校验断言、命令三联与顺序 |
| G-03 预算先于 A-1 | 短语及 G-03/W-0 顺序比较，约 L116、L130–131 | `remove_main_resource_prerequisite` 间接覆盖 prerequisite 文本；无独立顺序反例 | MAIN 签发的真实回执与时间/身份绑定；仅静态比较不足 |
| G-03 非固定内存门槛 | 检查“不设固定 16 GiB 门槛”，约 L117 | 无 | 实际资源预算/停止线执行证据；当前不执行也不声称预算成立 |
| X-5 等待环境关闭 | 精确短语，约 L118 | `remove_env_close_from_x5`、`reorder_x5_before_env_close` | ENV-CLOSE 每项采集与 X-5 汇总消费者的逐项闭包 |
| 外部声明先于捕获 | 精确短语，约 L119–121 | digest / JSON / EVID root 与重定向等 W-0 变异 | Orca 实际窗口声明和 shell 捕获顺序的外部证据；checker 只能检查文案/函数文本 |
| DAG E→X→A6 | 固定 DAG 节点位置递增，约 L138–148 | X-5 reorder 只触达其中一处子顺序 | 所有节点/边/谓词、成功必经和失败出口规范化模型及反例 |
| ledger E→X→A6 | 固定账本行位置递增，约 L150–164 | 无独立账本排序反例 | DAG 与唯一命令账本逐行双向相等，非执行节点回执语义校验 |
| W-0 元数据与 fail-closed I/O | bootstrap 函数必需片段清单，约 L167–203 | 4 个 bootstrap 相关变异 | 运行时失败捕获的外部窗口环境/文件系统/父 shell 观察；现有 probe 范围仍不是 Orca 实际运行 |
| A2 范围无未定义 B-0 | 禁止短语 `C0…C6 与 N/B-0`，约 L126–128 | 无专用反例 | 候选范围的规范化节点/术语全集，以及所有引用点的反向集合差 |

上表显示，8 个 semantic mutation probes 不是 13 个不变量的逐项反例集：一些只检查文案存在/顺序，另一些不变量没有独立 mutation。下一候选需按每个规范断言提供可打红反例，并把 checker 条件、测试断言和唯一命令绑定；否则 R15 继续只作为有限声明集的静态防回退证据。

### 5.5 13 项不变量到 R7 规范节点及账本的映射（只读交叉表）

下表把 checker 条件连回 R7 的规范条款和账本 ID。这里的“验证源”只指已有静态 checker/probe 或未来证据槽；**没有行因此获得生产行为测试 PASS**。对于授权回执、人工复核和窗口声明等非软件行为，测试不能替代相应真实回执。

| 不变量 | R7 规范锚点 | 账本 / 证据槽 | 当前可复核的验证源 | 闭包状态 |
|---|---|---|---|---|
| A1 要求此前独审授权及外部元数据 | §5 DAG 的 RES-01→W-0；§7 A-1 前置 | RES-01、W-0、W-1/W-2、ENV-01…21、T-01…21 | R15 checker required-text；R7 semantic mutation `remove_main_resource_prerequisite`；W-0 bootstrap probe | 仅文本/脚本谓词已映射。未见本轮 MAIN 资源回执、A-1 授权、实际 Orca declaration 或执行期采集，OPEN |
| A1 产观察而不是消费观察 | §7 A-1 明确产出 G-01/G-04/G-05-pre/G-06/G-07/G-08；§9 两阶段 G-05 | W-1…W-5、ENV-01…21、T-01…21；后续候选/执行不得成为 A-1 前置 | R15 required-text 仅核输出清单；无专用 mutation | 输出/消费边未建成全量关系表，无生产断言、命令三联，OPEN |
| A1 不产生 G-03 | §5 首节点 RES-01；§7 A-1 不产生 G-03；§10 第 2 项 | RES-01 在 W-0/A-1 前；A-1 观察 ID | R15 required-text；`misclassify_g03_as_a1_output` 反例 | 对该特定文字错误有 probe；MAIN 签发者、时序回执仍缺，OPEN |
| A2 关闭候选写集 | §5 C1…C6/N 后 G-05-final；§7 A-2；§4.5/F2-02 | C-1…C-6、N-00…N-13、F2-01/F2-02、source/CAND/PREP registry | R15 只检查 `G-05-final` 存在；未见覆盖所有写路径的 probe | 指定词语不等于写集完整；生产 write set 和候选三树逐项同一 registry 证明缺失，OPEN |
| A6 等待全部 X 回执 | §5 E→X-1…X-5→A6；§7 A-6 | E-1；X-1a/X-1b/X-2/X-3/X-4a/X-4b；ENV-CLOSE-01…21；X-5；A6-01…05 | R15 只核短语；未见 A6 缺失任一 X receipt 的独立 mutation | 完整回执依赖图和命令三联未产生，OPEN/NOT_RUN |
| G-03 预算先于 A-1 | §5 首节点与 W-0 的顺序；§7 A-1 前置 | RES-01，随后 W-0/A-1 观察 | R15 检查声明词句和文本先后；`remove_main_resource_prerequisite` 触发前置短语缺失 | 未用负例证明顺序比较和授权阻断完整；真实 RES-01 未签发，OPEN |
| G-03 使用非固定资源阈值 | §5/§6.3 RES-01 对 CPU、内存、临时盘、GPU、端口和停止线；不固定 16 GiB | RES-01 只读具名回执（无命令） | R15 仅检查“不设固定 16 GiB 门槛”短语；无对应 mutation | 没有证明资源回执实例字段完整、动态停止线可操作；不运行资源任务，OPEN |
| X-5 等待环境关闭 | §5 ENV-CLOSE-01…21→X-5；§6.3 X-5 前置 | 21 个 ENV-CLOSE 三联、X-5 MAIN close receipt | R15 短语；`remove_env_close_from_x5` 与 `reorder_x5_before_env_close` | 文本删项/换序有探针；真实环境复读与 X-5 消费尚无，NOT_RUN |
| 外部窗口声明先于捕获 | §5 W-0；§5.2 declaration 必需字段和先于 shell capture | W-0.stdout/stderr/exit；ENV/T 捕获槽 | W-0 bootstrap probe 的合法、错误 SHA、缺 window ID；4 个 bootstrap mutation 各测脚本 guard | 子进程/临时目录隔离 probe 有记录；没有本轮 Orca 外部 declaration 和实际 shell，OPEN |
| 执行 DAG 的 E→X→A6 顺序 | §5 完整顺序 DAG | E-1、X-*、ENV-CLOSE、X-5、A6-* | R15 固定节点位置检查；`reorder_x5_before_env_close` 只扰动一个局部边 | 全部边、谓词互斥/穷尽、失败出口和产物无回流未形式化验证，OPEN |
| 命令账本 E→X→A6 顺序 | §6.3 执行账本 | 唯一账本 ID：E-1、X-1…X-5、A6-01…05 及 ENV-CLOSE | R15 对账本行位置检查；无独立账本乱序 probe | DAG 与命令行 ID 的双向集合差、命令/回执类型检查未冻结，OPEN |
| W-0 元数据与 fail-closed I/O | §5.2 `bootstrap_evidence()` 的参数、EVID 空目录、声明 digest/JSON 和写三联规则 | W-0 三联及 W-0 子目录；ENV/T 不得先行 | R15 bootstrap required-fragment 检查；4 个 bootstrap mutation；3 个 W-0 独立 probe | 有限静态/隔离脚本证据；未在实际 Orca 窗口验证外部 shell 与文件系统，OPEN |
| A2 范围不得出现未定义 B-0 | §7 A-2 明确 C0…C6 与 N；§5.3 阶段边界 | C-0a…C-0c、C-1…C-6、N-00a…N-13 | R15 forbidden phrase 检查；无专用变异 | 只阻止一种指定旧短语，未验证全文术语全集、所有出现点及反向引用，OPEN |

**从此表可得的客观结论：**R15 的 13 个名称都能找到 R7 文本/账本落点，但其真实验证强度差异很大；有的仅是“短语必须出现/不能出现”，不能代表不变量的行为已被验证。当前没有建立“每个规范断言→生产源→消费者→测试断言→唯一执行命令”的完整逐项映射，也未执行 readiness 账本。因此本交叉表更新了判据可追溯性，仍是草案，不解锁冻结、PLAN、H5 或 NL‑014。

| 已有结构证据 | 本矩阵复用方式 | 明确未证明 / 后续仍须完成 |
|---|---|---|
| R15 static audit 的 150 ID 双向集合相等、75 命令 ID 唯一（R1 的 149 ID 为历史基线，见 §5.1） | 不再重复手工统计 R7 声明 ID 和命令总数；将当前 R15 作为 R7 文档结构基线 | ID 是否映射到真实实现定义、实际消费者、测试断言，以及唯一命令是否验证相应语义 |
| 5 个 Bash 块与四个 inline Python 片段可解析 | 不重复做无意义的语法盘点 | 行为正确性、依赖完整性、DAG 可达性、授权顺序、写集和执行输入闭包 |
| R8 semantic review 与 R9 independent review | 作为依赖遗漏的冻结反例：R8 漏锁 `media-admission.ts`；R9 仍保留 28 项旧模板/断言且漏锁真实消费者 `revision-store.ts` | 新 source registry 是否来自 assertion→symbol→consumer 图，并由模板、F-2 和校验器共同消费 |
| R9 source-lock observation 为 33 路径 | 与 R7 28、R8 32 作已核路径集合差 | 观察清单新增不等于生产执行 authority 更新；不得把 33 条 observation 当作闭包 |

因此当前下一步不是重跑 R7 结构计数，而是逐条核对 R7 assertion 与上表生产/消费者行及适用的测试断言；对 R7 assertion、SRC-01…SRC-22、测试/fixture 和 §6.3 唯一命令账本分别做双向关系核查。任何无法从 R7 原文和当前源码证明的关系继续标为 OPEN，不以静态计数或测试名称补齐。

### 5.2 R7 生产行为判据分组到源码（第一轮只读关系映射）

此表按 R7 原文中显式的行为判据作分组，不把所有 W/C/N/G 命令都误称为生产行为测试。源码位置基于上方 dirty integration worktree；未把测试执行结果当作当前测试通过证据。

#### U1-1…U1-7 判据映射（R7 明确列出；PLAN 未运行）

R7 §5.1（SHA-256 `ffeebed41899b30979799f997b737ec67b0be653904ab1d4de40a9d1bc2a2594`）明确写出 U1-1…U1-7 的全部条件。R4 §3.5（历史文件 SHA-256 `2b3981cb370f727c11581efde57d52aae98dccca5f1c78f44e0a5bc84e20ef63`）仅用于核对历史编号语义，不再作为当前条件来源。下表按 R7 原文逐项映射到当前 dirty integration driver。U1-7 是跨阶段关系：PLAN-BASE 提供基线行集合，只有冻结后的 PLAN 与该基线对照后才能裁定；不能由 PLAN-BASE 单份输出自行判绿。本映射不构成运行证据或授权。PLAN-BASE 仍需单独授权；本计划维护树未执行。

| 编号 | R4 §3.5 编号语义 / R7 §5.1 当前条件 | 对应实现/观察位置 | 需要的 PLAN-BASE 三联断言 | 当前结论 |
|---|---|---|---|---|
| U1-1 | driver 退出码恰为 `0` | dirty integration `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts`：CLI PLAN 分支 lines 3179–3200；静态失败设 exit 2（3183–3187），sound verdict 失败也设 exit 2（3193–3197） | `<EVID>/route-b/PLAN-BASE.exit` 内容为 `0`；stdout 与 stderr 文件同时存在 | 实现路径已定位；运行未授权/未运行 |
| U1-2 | stdout 不含任何 `static FAIL` | 同一 driver 的 PLAN 输出与静态检查汇总路径；R7 §5.1 | `<EVID>/route-b/PLAN-BASE.stdout` 中 static FAIL 数为 `0` | 尚无当前输出，未证明 |
| U1-3 | stdout 恰有一条 execute FAIL，且逐字等于 R7 §5.1 的 source-pin refusal 行 | driver `preflight()` 的 `judgeSourcePin()`/`push(..., "execute")`：lines 684–695；CLI PLAN 输出 `plan()`：3181，检查行以 `plan()` 的 701 起始定义格式化 | stdout 中 execute FAIL 总数为 `1`，该唯一行逐字匹配 R7 §5.1 字符串 | 静态映射；未运行 |
| U1-4 | 除 U1-3 唯一 source-pin execute FAIL 外，不得有其他 FAIL | 同一 driver 的 PLAN 检查行输出 | 对 stdout 所有 FAIL 行做完整集合比较，排除 U1-3 后集合为空 | 尚无当前输出，未证明 |
| U1-5 | stderr 恰为一行 `the round would be refused by 1 execute check(s); they are listed above.` | CLI PLAN 分支 lines 3189–3192；该文案只在 `executeFailures.length > 0` 时写入 stderr | stderr 逐字节/逐行与唯一预期行比较，且行数为 `1` | 尚无当前输出，未证明 |
| U1-6 | stdout 恰含一行 `NL011_ACCEPTANCE_EXECUTE is not set: the round was NOT run. Nothing was started.` | CLI PLAN 分支 lines 3193–3199；`env -i` 的 `plan_driver` 未设置 `NL011_ACCEPTANCE_EXECUTE`（R7 §5.2） | stdout 中该完整行出现次数为 `1`；证据中无 Host/renderer 启动记录 | 静态路径已定位；NOT_RUN 运行证据缺失 |
| U1-7 | 检查行集合与冻结后 PLAN 的预期集合相同，唯一允许的行状态差异是 source-pin | R7 §5.1、§5.5 F4-4、§6.3 的 PLAN-BASE / PLAN-FREEZE-POST 定义 | PLAN-BASE 建立基线；冻结后由 F4-4 比较行集合及除 source-pin 外的结果/文本；两组独立三联均需归档 | 跨阶段判定尚无已映射的比较消费者/测试；两组命令均未运行，保持 OPEN |

**证据和测试边界：** 三联位置为 R7 §6.3 声明的 `<EVID>/route-b/PLAN-BASE.stdout`、`.stderr`、`.exit`；`PLAN-BASE.driver-evidence` 必须绑定实际 driver、source pin、EVID 与执行身份。检索到的现有测试/历史回执不能替代这组当前候选输出，也没有找到对七个 U1 谓词逐项执行的专用断言测试；后续若要声称测试覆盖，必须给出具体测试文件、断言锚点与冻结源码 SHA。即使静态候选可满足 U1，也须先完成 R7 来源/断言闭包、候选冻结和相应独立复核，再按单独授权门处理 PLAN。**本表不是 PLAN 授权，不改变 H5 `NO-GO/NOT_RUN`。**

| R7 判据位置 | 生产行为/输出 | 可追溯生产链 | 当前映射结论 |
|---|---|---|---|
| §5.4、§5.2 `NARRALENS_MEDIA_CAPACITY`、A6-02 四 producer contention | 默认容量来自 Host 常量；并发 claim 由共享路径裁决，拒绝时队列/lease/attempt 状态须符合各场景预期 | `media-admission.ts` 定义 → `revision-store.ts` 读取并裁决 → `persistent-job-store.ts` 暴露 claim → 四 producer；Host startup 另经 `sqlite-startup-seam.ts`，schema/receipt 经 `ProductSqliteRepository` → `agent-schema.ts` → V2 schema/identity | SRC-12…22 的生产调用与运行时依赖已静态定位；下一 registry/F2-02 必须纳入它们。R7 旧 11 路径表未含这些新增依赖；完整 importer closure、所有 assertion 对应的测试覆盖及冻结候选运行仍未证明 |
| §4.3、F2-02、A6-04 | materialization、rights/binding、proxy、派生媒体及来源事实须可绑定并在结果复核 | `comparison-identity.ts` → `materialize-service.ts` / `binding-service.ts` → `materialization-store.ts` / `derived-artifact-store.ts` / `proxy-renderer.ts`；项目资产侧经 `migrated-asset-ledger.ts`、`asset-inventory-port.ts`，由 `server.ts` 组合 | R7 §4.3 明确锁定 11 个生产/合同源；§4.3 的文件身份可逐路径复算，但 A6-04 到每条具体实现和断言的逐项语义映射仍 OPEN。`wave2-types.ts`、`agent-driven-types.ts` 是接口/数据形状来源，不能替代行为消费者 |
| §5.1 U1、§5.5 F4、§6.3 唯一账本及 G-09…G-18 | PLAN 输出谓词、source pin、manifest/closure/capture 身份及执行步骤顺序 | NL-011 helper：`nl011-v2-materialize-host-driver.ts`、`nl011-v2-materialize-host-guards.ts`、`nl011-v2-materialize-host-prepare.ts`、candidate build/capture 与 R7 声明的 checker/inline command | 属 readiness/驱动合同而非 Host 生产行为；R7 当前 R15 有 150 ID/75 命令结构自检（历史 R1 为 149 ID），但命令到 predicate、工具身份、依赖和运行期写集的语义闭包仍 OPEN。不可把脚本语法或结构自检当作 PLAN PASS |
| §5.5 F4、§8、A6-05 | renderer 的 `tool.version` 可持久化/可恢复；未闭合时不授予普通 H5 PASS | **历史 R7 断言：** R7 §8 以当时 source bytes 记录 persisted materialization 不含 `tool.version`。**当前 integration bytes：** `proxy-renderer.ts:309` 返回 profile/version/argv；`materialization-store.ts:160-173` 加 `tool_json` 列并为旧库迁移；`:458-469` 将 tool identity 与 proxy 同一 SQL 更新；`:350-353,382-400,508-513` 用该字段判 complete/recovery/readiness；`:642-667` 从 SQLite 行加载到内部 `MaterializationRow`，但 `toView()` 未将 tool identity 暴露到 `MaterializationV1`。 | 这是“R7 历史状态与当前集成源码不一致”，不是普通 H5 PASS。原有三个测试分别只覆盖 renderer 返回版本、旧行迁移保持 NULL、第二 Host 重开后的 job 计数；它们不覆盖逐字段读回。新增 `tests/wave2/m3/tool-provenance-reopen.test.ts` 的局部关库重开用例已 PASS（§5.8），但仍未由冻结候选复跑，也未绑定唯一 Registry / assertion / 命令，故仅关闭该窄测试事实，不关闭完整 A6-05/readiness。新 readiness 候选仍须绑定冻结源码、测试 SHA/断言、materialization 与 proxy SHA 以及唯一命令，并由独立复核确认。 |

#### `tool.version` 的 A6-05 读回判据（MAIN 口径；局部测试已运行，完整闭包未完成）

MAIN 将 A6-05 的 `tool.version` 解释为**可审计的内部渲染来源身份**，而不是新增面向创作者的 API 字段。因此，不要求把身份暴露到 `MaterializationV1.toView()`；只读数据库回执可以作为验收证据，但必须能绑定到确切 materialization、proxy SHA 和冻结源码。此口径不豁免 R7：缺失、无法读回或不能与产物绑定仍阻断普通 H5 PASS。

关闭该 OPEN 前，候选必须针对冻结源码证明以下全部断言，并保留独立命令三联：

1. renderer 输出非空 `profile_id`/`version` 且固定 argv 声明成立（静态测试锚点 `proxy-renderer.test.ts:355-368`）。
2. `setProxyAndTool()` 在同一 SQL 更新写入 proxy 与 `tool_json`，并与本次渲染的 proxy SHA/materialization ID 一起记录。
3. 关闭数据库连接后，以新 store/connection 重开同一数据库，读取该 materialization 的 `tool_json`；断言 profile/version 与写入值逐字段完全一致，并将 SQL 读回结果、materialization ID、proxy SHA、DB SHA 绑定到 evidence receipt。**此断言现已有一个局部定向测试并通过；见 §5.8。**
4. 重开后的 recovery/ready 判定消费读回身份；legacy `tool_json IS NULL` 必须进入 attention/not-ready，不得产生普通 ready（旧行迁移和同对象恢复测试有静态锚点 `materialization-store.test.ts:83-110,180-207`、`lease-and-recovery.test.ts:194-230`，但本轮未执行这些既有用例；§5.8 新测试只证明完整身份场景的重开读回与 ready 结果）。
5. `toView()` 不公开字段只有在上述内部读取证据可由 A6-05 reviewer 复核、且最终 receipt明确该边界时才可接受；如果最终产物/消费者要求产品/API 可见版本，必须另立需求与实现票，不能在本 readiness 中暗含。

当前结论仍为 `tool.version=OPEN`：§5.8 的定向测试证明脏工作树上的 SQLite 关库—新连接重开—逐字段读回这一窄断言，但该测试尚未纳入唯一 Registry、冻结候选及完整独立审查。它不是冻结源码上的完整 readiness 证据，不构成 H5 例外批准，也不授权运行 H5。

#### `tool.version` 当前实现与测试源再核对（2026-12-13，只读）

MAIN 在实现工作树按路径重算了上列 6 个关键文件的 SHA-256：`materialization-store.ts` `6a032f49…118e8a32`、`proxy-renderer.ts` `a2fbcd84…dcd980a10`、`wave2-types.ts` `969c1022…a84876976`、`materialization-store.test.ts` `bf16b206…27a1ef`、`lease-and-recovery.test.ts` `40cec263…b19b408`、`proxy-renderer.test.ts` `e7dfbc47…e1bef7ed`，均与本矩阵此前登记值一致。只读检视确认：`setProxyAndTool()` 在一条 UPDATE 中写 `proxy_json` 与 `tool_json`；`toRow()` 读取 `tool_json`；`isComplete()`、恢复和 ready 检查会消费它。`MaterializationV1` 当前不暴露该字段，且前述 MAIN 口径明确其非 A6-05 必需 API 字段。

对原有 3 个测试文件的源码检视结论仍成立：`materialization-store.test.ts` 的旧 schema 用例只检查 `tool_json` 保持 NULL；`proxy-renderer.test.ts` 的版本断言只验证 renderer 返回值；`lease-and-recovery.test.ts` 的“second Host”用例重开后只检查 job 数量。它们本身都没有逐字段读取带版本的 materialization。

后续新增的独立用例 `tests/wave2/m3/tool-provenance-reopen.test.ts` 已补上该窄序列，并在脏工作树上通过一次定向运行；准确范围、测试/源码摘要与 stdout/stderr/exit 三联见 §5.8。该证据替代本节旧版“当前未找到测试/没有执行”的时态结论，但不替代冻结候选复跑。下一候选仍须把该用例绑定到唯一 Registry 的具体 assertion、测试标题/断言锚点、源码 SHA 和唯一命令，并从冻结候选重跑后独立复核。完成前 `tool.version` 总状态仍为 `OPEN`；不得把窄项通过扩张成完整 A6-05、readiness 或 H5 通过。

| §7 A-1…A-6 与 §5 授权边界 | 每阶段授权/写集/证据命令顺序 | R7 readiness driver、scope snapshot、root guard、candidate prepare 与证据 collector | 是未来执行控制合同，不是现有应用功能；本轮没有授权、没有运行。需由完整 DAG/授权语义独立复核证明互斥、穷尽、顺序与失败收敛 |

这次映射将“R7 明确要求锁定的生产源”“由实际消费者图发现的新增依赖”和“未来 readiness 执行脚本”分开。尚未完成的不是路径表计数，而是每条具体行为判据的实现符号、消费者、适用测试断言和唯一账本命令一一绑定；任何类别仍有空缺即不能冻结。

因此本稿的状态是 **INVENTORY_IN_PROGRESS / READINESS_NO_GO**，不能冻结为新 readiness，也不授权 PLAN、测试、构建、freeze、EXECUTE、Host 或 H5。

### 5.6 相对导入依赖候选全集扫描（探索性）

为确认 22 个种子源码是否已经构成完整的实现依赖集合，使用 `scan_nl011_transitive_imports.py` 从本稿显式列出的种子路径递归跟踪字面相对导入/再导出。观察结果保存在 [`NL011_TRANSITIVE_IMPORT_SCAN_MAIN_R1.json`](NL011_TRANSITIVE_IMPORT_SCAN_MAIN_R1.json)，其中绑定扫描时本稿 SHA、实现树 HEAD/branch、逐文件 SHA、边和未解析 specifier。扫描计数为 **22 个种子 → 205 个 TypeScript/TSX 节点、46 个非 TS 源/契约节点、1,110 条已解析相对导入边、4 个未解析 specifier**。

这不是应直接锁定的 251 文件清单：`server.ts`、repository 等宽组合根会带入大量可能与某条 NL-011 判据无关的模块；正则扫描也不能建立语义调用图。原始扫描器报告的 4 个未解析 specifier 已逐项复核：`research-template-v2-identity.ts` 的 `a.js`、`target.js`、`x.js` 位于描述 parser 行为的块注释内，是正则误报；`openfilm-native-expected.ts` 的 `expected-projection.js` 是 `import type`，使用实现树自身 TypeScript 5.9.2、`moduleResolution=Bundler`，通过 `ts.resolveModuleName` 解析到 `tools/agent-driven/product/native-inputs/expected-projection.d.ts`（SHA-256 `0f5f565a3d8b70de995aeb0dfdfb6052acad53cbf452c8d70168f555a8937f80`）。直接解析结果及 tsconfig/importer 摘要见[解析回执](NL011_TYPESCRIPT_RESOLUTION_RECEIPT_R1.json)。因此这 4 项当前已分类为 **3 条注释误报 + 1 条编译期声明映射**，不是 4 个真实未解开的运行时导入。扫描 JSON 同时保留原始 unresolved 项和人工分类；未来 runtime/build 来源仍须按其自身依赖链单独锁定。

本扫描特意将静态 JSON schema、锁文件及 MJS 依赖保留为非 TS 节点；但它仍可能漏掉计算导入、动态 `require`、包导出、配置加载、生成文件来源、SQL/原生资源和运行时插件。205/46/1,110 是**候选依赖宇宙**而非语义必要集合。扫描器的 4 项 raw unresolved 不能直接计作实际 unresolved；逐项分类结果与 TypeScript 解析调用摘要在 JSON `manual_triage` 中留存。下一步要以 R7 每个具体 assertion 为根，做双向的 assertion→符号→直接/传递消费者→测试断言→唯一命令切片，并为非适用项给出可复核的排除理由；完成前不得从该扫描派生冻结锁集合。

### 5.7 九个非字面量动态导入的运行时目标映射（只读；未运行测试）

本节复核 `NL011_RUNTIME_GRAPH_DISCOVERY_MAIN_R1.json` 的 9 个 `runtime-dynamic-nonliteral` 观察项，并对照当前 integration worktree 的源码。它们不能被导入扫描器解析成固定目标，因此以下是源代码级目标与 guard 的人工分类，不是工具生成的锁集合，也没有证明相应测试在本轮运行通过。当前 integration HEAD 为 `fe665c32c491d2acc526fa4f05d334e58e436841`；本轮观察到 466 条 dirty status，`git status --porcelain=v1` 的 SHA-256 为 `cdfcfcf0040f120cbd6eb738e3abcc82da8bda4ff29a188394b75b46ae09a2b7`。逐文件 SHA 是本轮只读计算值，不能替代 NL-011 冻结清单。生产源码仍处于 dirty worktree，进入新候选前必须重读并重新绑定精确 SHA。

| 发现位置与源 SHA-256 | 实际目标 / 分类 | 导入前约束（静态读取） | 现有测试锚点 / 直接性 | 仍未闭合 |
|---|---|---|---|---|
| `src/adapters/openfilm/openfilm-upstream.ts:275`；`17fe1138e50bc30df5c26b74e1e0ff9393140c070e1233676d2811485890a2b6` | 锁定 OpenFilm `packages/openfilm/studio/server/film.mjs`；`PINNED_EXTERNAL_RUNTIME` | `openFilmAvailability` 产生单次 capability；canonical root、expected/observed upstream SHA、`git_clean` 必须相符；`verifyPinnedFiles` 校验执行模块、package、lock 与 license 摘要，随后检查预期导出 | `tests/m2.1/openfilm-upstream-lock.test.ts:700–823`：`pins every file the loader is about to execute, plus package, lock and licence`、`refuses to load rather than loading a module whose digest does not match`、`refuses a caller-forged reusable verification verdict`。覆盖 pin/拒绝；未把成功导入的确切返回行为与 NL‑011 assertion 相连 | 未形成唯一命令及三联证据行；还须区分 pin 检查断言与真正成功导入的行为断言 |
| `src/adapters/openfilm/openfilm-upstream.ts:948`；同上 | 锁定并导入 `packages/openfilm/src/host.mjs`；其运行闭包含 timeline、film-doc、overrides、media-links 五个文件；`PINNED_EXTERNAL_RUNTIME` | 相同单次 capability 校验；导入前逐文件匹配 `OPENFILM_FOLDER_RUNTIME` 固定 SHA；服务根目录另绑定真实路径/身份 | `tests/agent-driven/integration/cache-serving-drain.test.ts:44–67` 通过 `createPinnedOpenFilmFolderServer` 创建 serving；其 `refuses a new request after the freeze...` 等用例验证服务行为，不验证导入前五文件各自的摘要拒绝。`native-cache-witness.test.ts` 同样经 serving fixture 使用该入口 | 五个依赖文件的定向负例、成功导入的独立断言、唯一测试命令尚未逐项登记；不可把服务端被调用视为五文件闭包已测 |
| `src/host/m5/openfilm-studio-supervisor.ts:257`；`6d4c4d4dc3f88ae624d0a2d705f92fe6a2b66ce722af2174c4bb7e3f35d10886` | `packages/openfilm/studio/server/server.mjs`；`PINNED_EXTERNAL_RUNTIME / M5 composition` | `ensure()` 先等待 `#runProbe()`；probe 校验 upstream availability/pin、server 与 host seam、server module closure 和 editor build 文件摘要；通过后 `#start()` 才导入 | `tests/agent-driven/integration/isolated-studio.test.ts:16–39`：`starts the actual pinned Studio in an owned child...`；`:95–104`：`does not launch a native server when close races the real upstream probe`。验证实际启动/probe 期间关闭竞争，不覆盖 closure 每个文件的摘要变异 | 尚无与 NL‑011 assertion 的适用性裁定；需判断 R7 是否依赖此 M5 composition seam，不可无理由纳入或排除 |
| `src/host/agent-driven/prepared-draft-verifier.ts:194–195`；`7161d69e458fd92cb948049745d1156a9d13239df0e81b09ff05b3a6f58d2c07` | pinned `film-doc.mjs` + `film-subtitle.mjs`；`PINNED_EXTERNAL_RUNTIME` | `verifyRenderPin` 成功后才解析；样式文件先以 no-follow descriptor 打开并核对 `STYLE_SHA`，再读入两个模块并核验导出形状 | `tests/agent-driven/integration/created-native-source-reader.test.ts:1088–1160` 的 F10 用例核对 pinned consumer 的媒体列表和拒绝无编号 clip；相关行为断言不直接证明 verifier 的两处导入目标。`native-draft-real-render.test.ts:16+` 覆盖真实 NativeRenderer 与字幕产物 | 把 verifyRenderPin 的实际源文件闭包、style digest 消费断言和相应测试名接到同一个 assertion 行；缺少唯一命令映射 |
| `src/host/m5/openfilm-native-expected.ts:611,617`；`19110e45a83b6d5b611b4260620ce873f923f1e5a5b907bc6176c4b734fbeed3` | 经批准构建生成的私有副本 `expected-projection.mjs` 与 `native-pure-library.mjs`；`BUILD_OR_FIXTURE_INPUT → verified private runtime output`，不是直接上游 runtime | 先核对批准 build manifest、构建与模块摘要，验证文件身份后只导入私有副本；导入后清理副本 | `tests/agent-driven/integration/created-native-ack.test.ts:614–685`：候选匹配加载、输入/manifest/模块变更拒绝、verified directory 外部依赖拒绝、缺少导出拒绝。其断言较直接，但测试由 staged fixture 驱动，并非生产文件动态导入；`created-native-source-reader.test.ts:2991` 的 P06 是下游 pinned revision vectors | 必须把 build inputs、manifest、输出模块 SHA 与 consumer test 分开建边；不能把运行时闭包误并为第三方锁文件，也不能把测试 fixture 的 import 误认作生产导入 |
| `src/host/render/native-draft-assembler.ts:29–30`；`04fe54067b37a06f0d0883b034350cb8636b5bd16edecc2af342334fdd22fff8` | pinned `film-doc.mjs` + `film-subtitle.mjs`；`PINNED_EXTERNAL_RUNTIME` | `verifyRenderPin` 成功后解析；样式源另由 `STYLE_SHA256=be4b1852…957687dd` 校验；检查解析器与样式导出形状 | `tests/agent-driven/media/native-draft.test.ts:152–153`：editable clips/native source/settings/VTT；`tests/agent-driven/media/native-draft-real-render.test.ts:16+`：真实注册素材与字幕渲染。它们覆盖 assembly/render consumer，不直接测试动态 import 目标 SHA、缺失或错误导出 | 需绑定精确 assertion、反例和唯一命令；当前不能以最终渲染成功推导每个 import guard 均通过 |

#### 分类结论与门禁

#### R7 A6 断言适用性裁定表（只读候选；全部未裁定）

下表把动态导入族逐一对照 R7 §7 的 A6-02、A6-04、A6-05 结果断言。`CANDIDATE` 只表示存在值得沿调用图检查的关联，不代表命中该断言；`CONDITIONAL` 表示只有冻结场景实际进入对应运行路径时才可能适用。由于当前尚未把每个 R7 assertion 的实际 producer、消费者及 E-1 输出字段连接到这些 import site，所有行仍为 `OPEN`，本表不授权将它们写入或排除出最终 source registry。

| 动态导入族 | 可能相关的 A6 面 | 当前可证明的关系 | 本轮裁定 | 完成裁定所需的直接证据 |
|---|---|---|---|---|
| `openfilm-upstream.ts:275` → pinned `film.mjs` | A6-04 媒体来源 / materialization；也可能是相关 Host composition 的前置依赖 | 源码显示导入前有 availability capability、canonical root 和 pinned-file 检查；目前没有 E-1 assertion 到此调用点的冻结调用链 | `OPEN / CANDIDATE` | 对照每条 A6-04 媒体来源字段，证明 E-1 所用 producer 是否经过该 composition；如经过，登记完整中间 consumer、目标文件 SHA、成功与拒绝断言及唯一命令；否则记录由场景/调用图支持的不适用理由 |
| `openfilm-upstream.ts:948` → pinned `host.mjs` 及五文件闭包 | A6-04 媒体服务/来源，或 A6-05 产物读取（仅当断言确实调用该 serving path） | 测试源码可见 serving consumer，但现有候选测试不逐文件证明该五文件闭包的导入 guard；没有证据表明 A6 结果判定依赖它 | `OPEN / CANDIDATE` | 从 A6 字段到真实 serving consumer 的逐边调用证据；逐文件 pin 对应的断言/负例与唯一命令。若 A6 只核媒体来源记录、不请求该 server，则写明该运行路径不适用 |
| `openfilm-studio-supervisor.ts:257` → `server.mjs` | A6-04/05 仅在 NL-011 冻结场景实际启动 Studio/Workbench 时 | 是惰性 M5 composition seam；当前资料未显示 A6 必须启动 Studio，单独的 Studio 测试不构成 A6 覆盖 | `OPEN / CONDITIONAL` | 检查 R7 冻结操作步骤和 E-1 producer/output 是否调用 `workbench-service`；若没有，基于规范操作范围正式记为 `OUT_OF_SCOPE`，并保留该结论的 assertion/场景证据；若有则闭合 probe、启动、关闭和产物断言 |
| `prepared-draft-verifier.ts:194–195` → pinned `film-doc.mjs` / `film-subtitle.mjs` | A6-05 字幕/产物完整性，或 A6-04 来源事实（须证明 verifier 被 E-1 使用） | 源码在 `verifyRenderPin` 之后导入；已有相关测试覆盖下游媒体/字幕行为，但没有证明 NL-011 E-1 会经过该 verifier，亦未直接覆盖这两处导入目标的成功与拒绝 | `OPEN / CANDIDATE` | 将 R7 A6-05 的每个输出字段反向连到实际调用者；若经过 verifier，提供 render pin、动态目标与测试/命令绑定；若 E-1 不创建/验证 native draft，则记录可复核的不适用依据 |
| `openfilm-native-expected.ts:611,617` → verified private build outputs | A6-05 产物完整性仅在该验收场景消费预期投影/纯库输出时 | 这是经批准构建后生成的私有运行输出，不是第三方上游源码锁；fixture 测试验证部分 manifest/module 变化拒绝，但不证明生产 A6 使用它 | `OPEN / CONDITIONAL` | 先证明冻结 A6 场景的 consumer 调用该 loader；若适用，分别登记 build input、manifest、输出 module digest 与 consumer assertion；若仅为其他创建/观察流程，则从 H5 source registry 排除并保留用途界定 |
| `native-draft-assembler.ts:29–30` → pinned `film-doc.mjs` / `film-subtitle.mjs` | A6-05 字幕/解码/产物，只有当 E-1 实际组装 native draft | 测试源码覆盖 assembler 与 NativeRenderer 的部分输出；尚无证据将这些测试对应到 R7 A6-05 的 E-1 操作或唯一命令 | `OPEN / CANDIDATE` | 证明 E-1 的 producer terminal/output 实际经过 assembler；精确绑定字幕、媒体/帧及工具来源断言、对应反例和唯一命令。若 A6-05 检查的只是 materialized proxy，则不能以 renderer 测试代替或强行纳入 |

本表使“有候选调用路径”与“规范断言适用”分开记录；它不减少完整 readiness 的工作量，也不改变 H5 门限。除非下一冻结候选完成上述逐行证明，否则不得将 `OPEN` 自动改为 `IN_SCOPE` 或 `OUT_OF_SCOPE`，更不得由运行图可达性推导 source-lock 集合。

- 9 个观察项对应 6 个不同源文件，其中 OpenFilm 上游 adapter 两处、Studio supervisor 一处、prepared verifier 两处、expected-projection loader 两处、native assembler 两处。该数量来自当前运行图中的 unresolved non-literal imports，不包括可解析的字面量 `import("node:fs/promises")`。
- 与 readiness 范围的交叉核对发现：历史 R7 §4.3 的显式 production-source 表列 11 个路径，未直接列出本节 6 个 importer，也未列出其动态目标。故不能仅因 TypeScript runtime graph 可达就把它们全部并入 source-lock；同样也不能以“R7 §4.3 未列”为理由排除。下一候选必须沿当前被声明的 R7 acceptance assertions（至少分别核对 A6-02 producer terminal/output、A6-04 rights/proxy/media-source、A6-05 decode/subtitle/artifact）从 assertion 起走调用路径，判断该动态导入是否在该 assertion 的实际生产消费路径上；对惰性 M5 route、fixture-only path、预期模块构建输出分别记录 `IN_SCOPE` / `CONDITIONAL` / `OUT_OF_SCOPE` 及证据。现阶段这 9 项的 assertion applicability 全部仍为 `OPEN`，尚未得到正式 source-lock 纳入或排除裁定。
- 只读调用链已定位到以下候选路径，供后续从具体 assertion 反向确认：Host → `openfilm-composition.ts` → upstream loader（`openfilm-upstream.ts:275`）；upstream serving owner → folder server（同文件 `:948`）；Host → lazy `m5Supervisor` → `workbench-service` → Studio probe/start（supervisor `:257`）；CreationApplication / `created-source-facts-reader` → `PreparedDraftVerifier`（`:194–195`）；`created-native-observation.ts` → expected-library loader（`:611/:617`）；created task workflow → `created-draft-processor` → `PinnedNativeDraftAssembler`（`:29–30`）。这些链路证明源码关系存在，但尚未证明它们分别属于 R7 的哪条 normative assertion，也没有把全部中间消费者纳入唯一 registry。
- 候选目标现分为三类：固定 SHA 的上游 runtime、批准构建后导入的私有模块、以及只有在 NL-011 断言明确涉及 M5 时才适用的 composition seam。分类不是“所有都要锁”或“所有都可排除”的授权；每条 readiness assertion 必须说明其依赖类别和纳入理由。
- 已找到的测试名只是候选映射。当前没有从这些静态定位得到“9 个导入全部由精确负例覆盖”的证据，也没有测试执行三联或唯一命令 registry。不能因此宣称依赖闭包完成。
- 新候选需将这 9 行绑定到源 SHA、目标相对路径及其精确 digest/build receipt、导入前 guard、生产消费者、测试内的具体正反断言和一条唯一命令；不适用项需给出可审查的语义排除理由。集成 worktree 发生任何字节变动后须重新采集 SHA 与状态快照。

### 5.8 `tool.version` SQLite 关库重开读回（局部新增断言；非 readiness 关闭）

2026-12-13 在集成树新增独立测试 `tests/wave2/m3/tool-provenance-reopen.test.ts`，未改动该树中已有脏改的 `materialization-store.ts` 或既有测试文件。该用例经生产 `MaterializationStore` 写入 proxy 与 renderer identity，完成 ready 行后关闭原 `RevisionStore`，使用同一数据库路径创建新 `RevisionStore` 与 `MaterializationStore`，再从新连接查询并逐字段断言 `tool_json`，同时验证 `isComplete()` 和 `resumeOrReset()` 仍返回 complete/ready。

当前局部执行回执：`docs/execution/nl-014-consolidated-acceptance/NL011_TOOL_PROVENANCE_REOPEN_R1/receipt.json`，命令为 `pnpm exec vitest run --config vitest.config.ts tests/wave2/m3/tool-provenance-reopen.test.ts`，exit=0，1 file / 1 test。测试 SHA-256 `77cea37f588fb22cc97b5657118de0e0108d89f9564aefee99d6263c9fc86821`；执行源 `materialization-store.ts` SHA-256 `6a032f49c8387760eabd69e0c32758c7d1a262211dbe80466252311f118e8a32`、`revision-store.ts` SHA-256 `7963daef5316fd381f139168672bde8d370f3770b3da26db71d6f83f62b48fae`。stdout/stderr/exit 三联均在回执目录绑定摘要。

此回执限定为 `BOUNDED_TEST_PASS_DIRTY_WORKTREE_NOT_FROZEN`：只关闭上述一条持久化读回测试断言。它没有完成该测试与每条 R7 assertion 的双向 Registry 关系，没有证明完整 Route B、source/CAND/PREP 一致、readiness 冻结或独立复核，也没有授权 PLAN、freeze、EXECUTE、Host 或 H5；NL-011/H5 总状态保持 OPEN / NO-GO / NOT_RUN。

## 6. 完成标准与后续动作

1. 完成逐条 R7 assertion 的源码/consumer/test/fixture/command 反向和正向映射，列出全部路径、符号、行锚点及适用理由；不存在未映射 assertion 或未经说明的源码引用。
2. 从该图派生一个唯一 source registry 和唯一执行模板；删改任一依赖、模板 SHA、命令 ID、数量、consumer 或 test assertion 的定向负例必须被拒绝。
3. 将 R11 semantic attribution MAJOR 与 R13 窄项复核写入新候选，不覆盖旧 R7…R13 原件。
4. 独立复核绑定新候选和全部输入 SHA；候选通过后仍需 MAIN 单独接受阶段候选。无此两项不进入 PLAN/H5。
5. 当前如不能对某项做到完整映射，维持 OPEN 并报告具体缺口；不得将草案矩阵或静态清点称为完整 readiness。

本文件本身未冻结、未被独立复核。不得将它作为阶段 PASS 或启动授权使用。
