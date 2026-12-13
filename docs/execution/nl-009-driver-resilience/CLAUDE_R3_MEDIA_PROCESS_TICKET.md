# NL‑009 R3 受管媒体启动、退出与未结算保全

读取 D/INDEPENDENT_REVIEW_R2.md。D 为相邻 Narralens 项目的 docs/execution/nl-009-driver-resilience。只改本 worktree 必须的源码和回归。正式 Host 第 100 代正在使用，禁止接触该实例、旧库与历史证据。保持原 Job/Run 权威、现有 NativeRenderer 与资源监督器。串行运行测试，避免全片、服务、provider 重负载。429 停票报告。请一次交三项修复与退回用例对应证据。

1. 生产退出等待和显式 reconcile 都必须保证每次针对的进程归原 Job。收到 leader close 后，不再按裸 PGID 发送。归属无法在发送时确认，默认只观测并保持未结算，由已有受管监督器清理；可使用已有经过验证的 PID 身份固定能力与 custodian，勿引第二监督系统。不要声称再读一次 /proc 能消除裸 PGID 的 TOCTOU。覆盖 TERM 后 leader 关闭但组仍占用、组号复用、观测与发送之间原进程消失，以及正常取消/超时行为。不得向用户进程发信号。
2. QC ffmpeg/ffprobe 与 native worker 应复用已有 render-start-permit 启动握手。先将合法当前租约下的进程身份与 exact Job/attempt 持久绑定，才准启动媒体；工具执行包装允许使用 node preload + 受限 exec/spawn，工具和参数继续逐项传递，禁止 shell 拼接。所有可运行者留在已验证组。recordProcess 检查 lease_expires_at 且 now>=expires 拒绝；权威同事务记录。实际短进程回归覆盖 QC 绑定前没有标记、副进程父端死亡不执行、真实过期租约拒绝、正常 ffprobe/ffmpeg 的真实原有入口无退化。
3. 未结算事实优先于文件隔离。渲染或 QC 已知 group_settled=false 后，隔离 mkdir/rename 等不可吞掉 requires_reconciliation 或转为普通失败；停止或 close 也应保留该 Job 阻断。隔离地址按 Job 和 lease attempt 唯一、路径校验走既有 store。加 mkdir 故障注入测真实 dispatch/回调边界，至少证明不能继续排同一步，并检查两个 Job 同 attempt 的目录分离。不可对旧库人工填证。
4. 复跑独审出现不匹配的 tests/agent-driven/integration/render-settlement-host.test.ts。先稳定夹具再交付；报告原始退出码与具体断言；有环境失败需原样留证并定位。测试仅运行影响面/精确回归，不重制历史全片。

回执附变更文件、真实命令和退出码、复现与验证层级、仍有限制。MAIN 管理候选冻结、验收页措辞和发布前动态验证。
