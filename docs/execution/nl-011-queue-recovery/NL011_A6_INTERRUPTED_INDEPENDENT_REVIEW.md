# NL-011 A6 中断交付独立复核

2026-12-09。**盘上候选关闭了 A5 在排队创建上的启动阻塞，也修复了该生产者的具名领取和退避空耗。共享媒体集成仍阻塞。** 当前物化入口已回到旧领取路径，能在容量为 1 时取得第二个真实租约。同库容量 1/2 混配仍未统一。实现者遇到 429 后停止，本轮只审已在盘字节。

## 启动与创建领取

| 独立复跑真实 Host/Gateway 定点 | 结果及边界 |
| --- | --- |
| 预算被占时关闭首 Host，同库启动第二个 Host，释放占用 | 通过。A5 原实测在 `listen(0)` 抛 `CAPABILITY_UNAVAILABLE`。当前第二 Host 实际监听，真实 202 创建保持 `queued`、`attempt=0`、零 `running` 事件、工程无 attention；释放后同 Job 成功且 attempt 为 1。占用端是带真实租约的 fixture render 行，没有渲染。 |
| 多个真实创建，入队首项与项目轮转队首不同 | 通过。旧预算占用时全部 attempt 为 0，释放并同库重开后，每个创建均成功且只有一次 attempt 和一个 `running` 事件。用例针对创建 producer，未计量真实跨 producer 的轮转。 |
| 创建首轮遇 retryable 依赖，退避后再次执行 | 通过。`after_lease` 故障令第一次真实 lease 归还，退避中保持 attempt 1 和一个 `running` 事件。窗口结束正常成功，总 attempt 与 `running` 事件各为 2。退避时间是本进程内存状态，未验证另一 Host 并存时的全库退避。 |

`ProjectCreationService.execute` 对指定 reservation 用 `expectJobId` 领取，全局头在事务内变化时无写退出。常规 `drain` 先预读头，再查当前运行和退避，最后才具名领取。启动专用恢复只放过有明确 `waiting` 结果且仍为 `reserved`、journal `received`、Job `queued` 且无 lease 的创建。已进入 `staging`、journal 已推进、或尚持 lease 的恢复不由该绕行自动通过，仍可阻断启动。同库重开用例只证了未开工的预算等待。见 `project-creation-service.ts:71–143,154–172,200–206`。 [A5 独审](NL011_A5_INTEGRATION_INDEPENDENT_REVIEW.md)

通用恢复需要跳过上面的真实排队创建，当前 `claimsProjectCreation` 以 `snapshot_publish` 与请求 `operation` 标记判定，未查实际 bootstrap command、Job 与 transaction 关联。正常测试中的 reservation 三者原子建立，通用恢复正确未标注意。孤立或已不匹配的旧 journal 若仍保留这一标记，现有分类也会跳过它，该边界仅经源码核对。见 `project-coordinator.ts:344–363`、`controlled-recovery-scheduler.ts:26–42`、`project-creation-store.ts:120–129`。

## 仍阻塞的共享准入

1. **物化绕过共享准入。** `materialize-service.ts` 盘面与当前 HEAD blob 相同，SHA-256 `100d547c5b5281a961c37e78105a2bf48a1b398561facf90c1b58c20a76b20bb`，与 A5 已审共享候选的 `6d1f4cc9828ac0e7eb1c8a4487cbdfe3dbadbf22ceae9395226f7a036d4cebd1` 不同。`#runOwned` 仍调 `jobs.acquireLease(jobId, ...)`，`#drainOnce` 仍从本地 `runnable()` 扫描并运行，没有 `claimMedia` 或 `expectJobId`。它按自己的指定 Job 取租，但不经过共享容量、全局队首或轮转的检查。使用临时文件 SQLite、真实 Job/Materialization Store 及真实 `MaterializeService.run` 独立复证：同库容量 1，已有真实 render 租约，具名 `claimMedia` 返回 `CAPACITY_EXHAUSTED`；实际物化服务仍进入 `after_lease`，attempt 已为 1，持久占用为 2。诊断故障钩在解析绑定和任何渲染之前结束。见 `materialize-service.ts:362–387,786–795`。
2. **混配容量 1/2 没有统一生效。** `revision-store.ts` 仍等于 A5 冻结 SHA `9809947c028c5eb42de13822b2a84fdd9d47a4b78fac68c99eeeeaccfdb4a639`。有效预算取实例配置、请求及历史成功事件最小值，低预算调用被拒不写事件。A5 的两个真实连接中，容量 2 取第一槽，容量 1 拒绝后，容量 2 仍能继续取第二槽。当前字节没有改变其依据。这轮没有将相同诊断重复计为新证据。见 `revision-store.ts:1448–1454,1484–1486,1525–1544`。

## 独立取证范围

- 集成树 `Narralens-agents/main-integration`。复核 `project-creation-service.ts` SHA-256 `2c2e81942adf16a34bee13f168c34aa68ce99b7ca80c0ec66a17b5fbeb8920a0`，`project-coordinator.ts` 为 `0436f052c19fb861d1ac223d96d4dfee6affe9daa6ef7196368baa823c0dfbf5`，`controlled-recovery-scheduler.ts` 为 `272776146152e518d17793baadb8dccd58d5bad2b4f55ca70b9c39b1ea18c476`，三例文件为 `19bca67560f29ed58f7e2993c6eddeb73ec31c93eb410799debca6196650f3c5`。未拿到完整 A6 实施冻结清单。
- 独立运行 `pnpm exec vitest run tests/agent-driven/integration/nl-011-a5-shared-admission-startup.test.ts --maxWorkers=1 --no-file-parallelism --testTimeout=90000`，3/3，21.87 秒，退出 0。另执行停止于 lease 的物化旁路诊断，使用临时数据库并在退出后清理。只写本报告，无生产文件改动。
- 临时 Host/Gateway 仅用于上述三个用例，未开浏览器或实际媒体渲染。M2.2 第 13 条、跨库资源约束与 NL-014 人工验收仍各属此前的未结范围，本轮无放行证据。
