# NL-011 · 连接真实复制、源码身份和执行判据

实施基线 `fe665c32c491d2acc526fa4f05d334e58e436841` 及当前受审工作树。复用 ClaudeCode 实施窗口。冻结的入口候选与 R7/R8/R9 作为输入保留。当前工单只做代码调整及离线验证。

- 以 CAND 的 `COPY_PATHS`、PREP 的 `LANE_RUNTIME_FILES` 和依赖树复制代码为依据，验证实际运行所需文件。PREP 须复制 driver 静态导入的 `nl011-v2-preview-selection.ts`，并将其纳入执行闭包。离线用例对照实际复制定义，覆盖缺失真实消费者的失败。保留 82 项来源及其关系作为全量检查，用同一冻结合同明确每个源文件在 checkout、CAND、PREP 中预期出现在哪些根；针对源码专属的测试/记录保留出处及理由，不通过向运行目录补齐非依赖文件使测试变绿。
- prepare、driver 目前独立引用旧 `materialize-service` 摘要 `239912b8…`。保留历史记录，用同一份受审当前身份绑定 `4b31ed0ae5a729a9bba8f6f47db77dff567ab2a5106c2c2b3962b4c04a440248`，保持另一个 comparison identity 原摘要。确保 driver 实际重算并拒绝篡改、旧摘要或 sheet 自证，避免用实际观察值更新期望。若需要修改更多代码，先说明消费者及影响。
- 执行入口输出同轮三个来源校验回执。由现有 A-2 执行账本在 N 分支读取三个绑定结果，再进入 PLAN-BASE。保留源文件 SHA、记录文件根、预期 stage、三联与退出码，以及缺项、不一致、旧轮或错根时停止的验证。不得把这套校验变成产品流程的第二套状态或授权机制。入口与现有 H5 driver 的生产工具证据和 verdict 维持原合同。
- 更新改动所影响的候选清单、模板与预期证据，保留未变历史输入。以离线复制、真实入口参数和替换试验覆盖上述场景，报告改前/改后 SHA 和复现命令。禁止启动 Host、正式 PLAN、真实窗口、写库、渲染和变更授权。修复回执供 MAIN 冻结，再交未参与者复核。

可改范围为实施树的 `docs/execution/nl-011-queue-recovery/nl011-v2-{freeze,materialize-host-prepare,materialize-host-driver}.ts` 以及必要的同目录小型复用模块及定向测试。文档树新增版入口、合同、测试及回执仅写 `docs/process/V2_NL011_RUNTIME_WIRING_R1/`，其余生产代码与已审材料只读。独审对上个冻结候选仍在进行，单独写其回执，不共享写入路径。

- [上一版入口回执](V2_NL011_EXECUTION_ENTRY_R1/V2_NL011_EXECUTION_ENTRY_RECEIPT_R1.md)
- [执行窗口依赖](V2_NL011_EXECUTION_DEPENDENCIES_R1.md)
