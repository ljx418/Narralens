# 只读独审 · V2_PANEL.json（nl-009-driver-resilience）

SHA-256 0268d23766bad520e77c5df22da33c6518618cbe46d4539f7eb8065f5c4f44bd 复算相符；base 0fa55c72 即当前 HEAD。

## 哈希复算（全部相符）
列明 9 份：v2-render-interruption.test.ts d3cebf2e…、helpers/workbench-panel-observation.py 5e8ea0cf…、observe-system-panel.py 2d239b8a…、V2_PANEL.txt 25d5f383…、V2_PANEL.jsonl 149822fa…、四张 PNG ed81d783/49118785/738ea9b7/74644860 相符。
build 6 项：dist/assets/index-CxSux2ET.js(+map)、index-DSjmfzHc.css、dist/index.html、dist/m5/narralens-panel.css/js 全部相符。

## 源码差异（限定文件，按 MAIN 要求用 scoped diff）
- tests/agent-driven/integration/v2-render-interruption.test.ts：工作树未提交，+147/-8（新增面板观察钩子）；fc9d042 与 0fa55c72 两个提交均未包含该改动。
- docs/execution/nl-009-driver-resilience/V2_PANEL.json 与 tests/.../workbench-panel-observation.py 为未跟踪新文件；observe-system-panel.py 未改动。
- 因此 JSON 记录的哈希与工作树一致，但结论依赖未入库的代码与脚本。

## 四态与读回的实际边界
- waiting：Host run waiting_user / job succeeded，面板 等待你的决定。
- failure：Host run running / job failed，面板主状态仍为 进行中，只有 step-reason RENDER_EXIT_FAILED 与 首次尝试失败，待处理 表达失败。
- retry_running：Host job queued（attempt 2），面板 第 2 次尝试，尚无结果。
- recovery：Host run completed / job succeeded，attempt_2_succeeded，恢复完成。
- 交付重开：cold_readback 与 delivery 同 sha256 cd3130ad…、1560289 字节、同快照 4d8e84c8…，new_render_after_reopen=false → 读回而非重导出。
- worker 身份强：cmdline 含 openfilm-render-worker.mjs、pgid=sid=pid=1063683、start_ticks 3375358、组内仅 1 进程，SIGKILL 后进程组清空。

## 阻断问题
1. 失败态顶层状态语义：面板主状态显示 进行中，而 Host job 已 failed。同一屏不能仅凭主状态判定失败，需读 step-reason/recovery。若工作台把该文案用于用户判断，属误导性边界。
2. 重新授权重试未走工作台：四个样本 authorization_clicked 与 generation_clicked 均为 false，重试由 harness 以 trusted_ui 授权驱动，因此“工作台里重新授权再重试”这条用户路径未被验证，四态只证明面板能正确显示既有状态。
3. 重开只是读回：交付重开读回证明持久化与读路径，未证明重开后修改单参、再次渲染与再导出。
4. 同版未证：只记录 dist 产物哈希，未把 bundle 绑定到具体前端源文件或提交，无法排除 bundle 与当前源码不一致。
5. 范围限制（JSON 自述且成立）：未模拟资源等待；Host 健康仅启动时采样、过期显示未知；原生字幕读取报错（CAPABILITY_UNAVAILABLE / NATIVE_SOURCE_ABORTED）待核，不得推定字幕可编辑；测试通道批准不等于人工签收。
6. 产品缺口延续：failure_read_back.terminal_reason 为空、settlement_proof 为 null，失败码只在 Job 行与 Host stderr。
7. 耐久性：JSON、观察脚本、面板观察用测试改动均未入库，只留末轮产物与截图。

## MAIN 复核与范围 · msg_d0a9f6aa9e19

四态读回成立。Run 仍在进行，交付 Job 第一次失败，对应面板同时显示进行中和交付失败。后续优化状态层级。重新授权经隔离 trusted_ui 通道，未证明界面按钮可用。工作台等待审片与等待资源分列。重建后下载已验证，同快照再次渲染见独立路线试验，不能合并为一次连续操作。

构建 npm run build 来自 0fa55c720a5ac6cfaa83b27e37fc2f19dfa804b5，src 树 5fbcba8a2e3a92a9d3e64090519192c0bd5c25d5，vendor/openfilm e70d9d93c7bebe3d634ff2caa6f7a738cdde59d3，构建六文件及测试九文件摘要已重新校验。初版隔离配置漏接健康接口，四项未知。第二次原生导航后计划选择版本刷新，旧 impact_id 被拒。两次均未注入故障。最终运行使用本次决策返回的 impact_id，源码与回执同提交。字幕错误只说明初始快照未登记生产来源及读取中途关闭，未对字幕编辑做出结论。
