# NL‑009 第三版独立复审

待 D/CANDIDATE_FREEZE_R3.json 存在后开始。D 是相邻 Narralens 仓 docs/execution/nl-009-driver-resilience。只读核对证据和生产源码，允许在临时库与小型专属进程中重跑针对性回归。严禁接触运行中的用户 Host、向其他项目进程发信号或重制长片。不修改生产和验收文件。

先复算 R3 的 evidence、r3_source_sha256、fixture_dependency_sha256，并核对其 R2、R1 拒绝结论。已通过的双 Agent、实际中断、实际交付、活动 Run 旧绑定证据按各自范围沿用。换代后的真实 readback 只证明健康、旧库可读和原请求零新增，与短片隔离调用中的正向预约分开。

- 复现 R2 MAJOR 1：原 leader 关闭但观测到组号仍在，任何后续信号不能打向未证明归属的进程；含宽限期、身份变更、正常取消/超时受管路径。如使用 pidfd，核对保留和关闭句柄、检查与发送之间身份固定以及所有调用入口；没有证明时只能保持未结算。
- 复现 R2 MAJOR 2：生产实际 QC 工具的启动许可，核对父端死亡、绑定失败、租约在绑定之前过期、所有执行保留在已证明组。真实小文件工具成功路径也应覆盖。使用临时文件和专属进程。
- 复现 R2 MAJOR 3：已知不结算时隔离 mkdir/rename 抛错仍保留 durable Job 阻断和正确 close/重试结果；相同租约序号不同 Job 的隔离路径必须分离。核对异常路径依旧由原 Job 权威记录，而非改用文件系统为状态源。
- 查看先前重跑失败的 render-settlement-host.test.ts 的最终实际退出码和断言，与新用例读回比对。短片夹具和实际部署上的结果不可混称。复核人验生成器文字不会把二者合并。
- 检查 R2 同代恢复与 scope 正常，旧库四条记录完整保留，未知绑定不能重试，正常已结算可重试，Agent 和工作台能看到准确状态。

只写 D/INDEPENDENT_REVIEW_R3.md 和 D/independent-review-receipt-r3.json。JSON 需要 verdict（PASS 或 NOT PASS）、blocker、major、minor、human_acceptance:false、frozen_sha256、report_sha256、checks、limits。若发现影响验收的行为或证据缺口可退回。完成后回 Orca worker_done，附三个摘要和独立测试退出码。
