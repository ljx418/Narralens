# NL-010 封面准备与提交独立复核

2026-12-08。结论为**局部通过，封面正式采用仍阻塞**。独立复跑的三个夹具均通过，证明一张已提供确认的候选 PNG 能进入暂存闭包、持真实登记权利通过复核，并由发布器提交。当前正式读取对同一份提交使用了不兼容的封面标识约束。生产工作台确认和 Run 阶段接线仍未落地。

## 阻塞与主要发现

1. **阻塞，正式快照无法读回正常编译的封面。** `cover-candidate-media.ts:412–420,594–598` 按工程、源资产、帧和 PNG 摘要生成候选 `cover_id`。`native-draft-plan.ts:167–181` 原样保存这项选择身份，同时为 native 资产另存从 PNG SHA 派生的 `asset_id`。`CommittedSnapshotAuthority` 的真实读取在 `committed-snapshot-authority.ts:431` 调用 `readNativeCoverFact`，后者在 `:81–90` 同时要求两 ID 相等、候选 ID 等于 PNG SHA 截断值。这两个推导不同，因此正常编译并成功提交的封面在正式读回时会触发 `REVISION_CONFLICT`。现有 authority 单测手工构造了相等的 ID，聚焦提交用例只读提交记录与文件。该结论来自源码接口对照。收口应保留候选 `cover_id`，对 `asset_id` 和路径分别应用内容摘要约束，然后用生产编译出来的候选经正常审批和提交后从新打开的 Host 走正式读取。
2. **主要，私有缓存重读没有把来源身份一起冻住。** 候选文件字节会重哈希，`verifyProjectCoverSelection` 按候选集合、候选 ID、工程和 PNG SHA 匹配，但使用冻结记录的旧 `source_asset_id` 重算选择摘要。`resolveConfirmedProjectCover` 随后使用从缓存读回的 `candidate.source_asset_id` 查实时登记，并使用它输出来源。两者之间没有等值断言，登记 `asset.sha256` 与缓存 `candidate.source_sha256` 也没有比对。缓存重读核对路径、形状和 PNG 字节，没有重建由来源派生的候选 ID。于是缓存来源元数据变化时，所选 PNG 可保持不变，权利及血缘却可能被归到不同授权来源。生产启用前应以同一冻结记录校验源 ID 和源 SHA，再核对当前源登记的身份和权利。此项为源码诊断。见 `project-cover-candidate.ts:292–360,535–555,744–778`。
3. **生产入口阻塞，工作台真实确认和任务范围还没接上。** `creation-application.ts:261` 实例化处理器时没有提供 `cover` 端口。`ProjectCoverConfirmation` 只有作用域、`answer_ref` 和时间。绑定器能证明传给它的候选内部一致，尚无生产读取证明 `answer_ref` 指向该 Run 实际确认且选择了指定集合、候选和摘要的答案。应从受信工作台确认及不可变的答案版本读出确切选项，将选项或显式缺席冻结到该 Run 的生产任务输入。覆盖工程、主体及精确 Run/plan/stage/attempt 绑定。只查工程和 Run 的最新选择会让首次准备或重试读到不同的确认。见 `project-cover-candidate.ts:91–100,447–503`。

## §5(a) 阶段与时序

`assemble_draft` 在 `created-task-gate.ts:49` 映射到 `clip.prepare`。当前端口于任务取得租约、登记运行进度、读取输入后，写入暂存树前调用。已有 prepared fact 的重试从既有 plan 复核，不再调端口。端口拒绝在该分支内会阻止本次暂存，但任务状态此前已经变化。因此应在提交准备任务之前绑定不可变输入，不能把 `execute()` 中这次读取当作 Run 阶段确认。见 `created-draft-processor.ts:130–169`。

`local-short-film@1` 确有在 chapters 之后的 cover 阶段，门允许 `snapshot.render`、`change.prepare`、`change.apply`，接受 cover 还依赖已接受的章节包。现有 `clip.prepare` 入口没有经过该阶段。现行 personal 和 research 固定 profile 均无 cover 阶段。research 发布路径按生产阶段核对 review kind，明确拒绝 cover；通常先遇到阶段与 kind 不匹配，此后仍有 research cover 的 capability 拒绝。这是产品阶段契约的真实缺口。若要求 research 经过独立的受评审 cover 阶段，需要明确版本化生产阶段契约。若产品只要求现有 Run 将封面作为可选补充，需使用该 Run 已批准且在首次准备前冻结的任务输入。既有无封面 Run 保持原流程。见 `execution-profile.ts:40–64`、`execution-guard.ts:74–98`、`fixed-workflow-service.ts:1719–1744`。

## §5(b–e) 已证范围

- 准备分支只将解析出的一个封面交给装配器。暂存 plan 记录封面块，复核器从该块重建计划，检查派生的 native 资产名、相对路径、PNG 字节和源登记权利。封面是独立源文件。没有封面块的普通计划继续走原路径。见 `created-draft-processor.ts:149–163`、`prepared-draft-verifier.ts:216–273`。
- 发布器按相同 plan 对照暂存文件、几何、消费者图和权利，并在提交前复读登记。封面本身无需登记行，权利摘要来自其原始登记资产。独审中途重新读取共享事实入口，发现它已接入 `registeredAssetIds(metadata.assets, this.#cover(draft))`，收据第 3 节所述「无封面登记即拒」在当前字节中已消除。该共享修订超出六个冻结文件，聚焦夹具仍未经过它。见 `created-source-publisher.ts:258–279,325–359,502–521`、`created-source-facts-reader.ts:134–155`。
- 此处的正式发布指提交到工程源快照。验收仍需覆盖正常工作台问答、共用 prepared reader、预览与影响计划、真实审批、独立 Host 快照读回和已有交付归档中的封面补充件。

## 证据与边界

- W 为 `Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。实施收据 `PROJECT_COVER_WIRING_NOTE.md` 的六个 SHA-256 在聚焦测试前后均匹配。额外读取未纳入收据的共享入口及权威消费代码。最后读取 `created-source-facts-reader.ts` SHA-256 为 `9d65fb15f7c86573eabea628b2ffee616d855eebb921ecd8c0f119947989bdc3`，`committed-snapshot-authority.ts` 为 `70a0cc6f493c2892c88a0368340806d5c8641958b122e3fbf9ffbdd1a5376e08`，`creation-application.ts` 为 `69485942e4fcc02799b01f8f63bd7e5a8477717539a645f58ad6d6faa99e7140`。
- 独立运行 `pnpm exec vitest run tests/agent-driven/media/project-cover-prepared-source.test.ts --maxWorkers=1`，退出 0，3/3 通过，共 58.46 秒。夹具使用小尺寸本地合成视频、音频与真实 ffmpeg 抽出的 PNG。确认对象保留了夹具 Run 与主体，`answer_ref` 是测试值。权利负例改的是 `covers.json` 中缓存的权利，再调用 resolver 检查拒绝，未在 worker 中改注册行或观察失败后的暂存状态。
- 提交用例手工组装 adoption plan，直接植入 review、confirmation、approval 行，再使用真实 publisher 和 revision commit。验证 revision 递增、重放幂等、同一 Host 的 `activeCommit`、文件尺寸和工作源树摘要。用例名称里的 reopen 没有重新启动 Host，也没有调用 `CommittedSnapshotAuthority`。从提交返回结果不能推断正常工作台已完成审批或正式快照已通过读取。
- 独审仅写本报告。未重跑整套、未开浏览器、未启动实际工作台，未用共享 GPU 或执行正式整片渲染。人工验收仍在 NL-014。
