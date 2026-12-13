# NL‑009 第二版独立复审

**NOT PASS · BLOCKER 0 · MAJOR 3 · MINOR 1**

R2 将旧渲染结算检查接入生产预约事务。真实第 100 代 Host 已健康启动，保留了旧库记录，并对原请求重放返回同一个 Job，新增零行。退出路径仍可能向未能证明归属的进程组发信号，QC 工具能在持久绑定前运行，隔离目录出错还能掩盖未结算事实。三项均阻止签发通过。人工验收仍待用户裁决。

冻结摘要为 `ee91c5713bdbc7c9aa39dd9a772a291e9a52986b655dd4f7af30faaf230419a7`。

## 发现

| 等级 | 发现 | 影响与复验门槛 |
| --- | --- | --- |
| MAJOR 1 | **原 leader 已关闭后，生产退出等待仍会升级发信号。** `native-renderer.ts:160` 按裸 PGID 发信号。`awaitChildExit` 在取消或超时后先发 SIGTERM，宽限期结束时仅凭该组号存在即可发 SIGKILL，即使已收到原子进程的 close（278–308 行）。用退出等待的观测接缝模拟原 leader 在 SIGTERM 后关闭、原组号仍可见，得到 `SIGTERM/leader open → SIGKILL/leader closed`。未实际向复用进程发送信号。显式 reconcile 的实现也先取 leader、再枚举整个 `/proc`、最后按裸 PGID 发信号（`created-render-settlement.ts:422–446`），早先的快照未固定发信号当刻的身份。 | 两条信号路径都需保证目标仍属于该 Job。复验应覆盖 leader 在宽限期内退出、原组仍有成员、组号已经复用，以及身份观测与发送间丢失原目标。归属无法证明时保持未结算。 |
| MAJOR 2 | **进程启动和证明覆盖仍有缺口。** 生产 `#qcRunner` 将绑定回调传给 `realMediaToolRunner`，后者先直接 spawn ffprobe/ffmpeg，再调用绑定（`qc.ts:74–106`），没有 native worker 的许可协议。使用真实 runner 和自有短进程，刻意拒绝绑定，亲见绑定回调返回前该进程已写临时标记。父端若在此窗口死亡，QC 工具已经能运行，而结算只证明已有的全部绑定（`created-render-settlement.ts:306–330, 482–493`）。前一已绑定 worker 的结束证明无法涵盖这个未绑定的 QC 工具。此外 `recordProcess` 检查 running、owner、attempt 和 intent generation，未读 `lease_expires_at`（270–289 行）。临时库把匹配行的租约设为已经过期，真实 helper 的绑定仍成功写入。 | 生产所有阶段都需要在当前租约下先持久绑定，再许可工具运行。应以真正的 QC 启动路径覆盖父端死亡、绑定失败和租约过期，确认结算证明涵盖完整的授权启动记录。 |
| MAJOR 3 | **文件隔离失败能把未结算变成普通失败。** 渲染服务在识别 `group_settled=false` 后先等待隔离目录操作，随后才返回 `requires_reconciliation`（`render-snapshot.ts:399–414, 464–493, 657–675`）。`quarantineStaging` 的 mkdir 可抛出，且位于处理 rename 失败的 catch 之前（`published-package-store.ts:578–588`）。这会使 `CreatedRenderProcessor.execute` 未走到 `parkUnsettled`，而开放租约上的普通失败回调可写 failed。`assertClear` 只扫描带指定原因的 attention 行。`unsettled-<lease attempt>` 等目的目录还跨 Job 使用同一名称，同序号时后续产物可能无法进入其预定隔离目录。 | 保留未结算事实不应依赖文件整理成功。用本地故障注入验证隔离 mkdir 失败后仍有持久阻断，正常关停也不能把未结算工作重新排队，并对不同 Job 的隔离目录逐一核对归属。 |
| MINOR 1 | 待发布页生成器将「未结算拒绝，结算后仅排一次」表述为修复后受管 Host 已核验。`finalize-human-review.py:73–75` 的一句话合并了两类证据。当前 `review.html` 暂缓开放，明确区分 960×540 粗剪和 1920×1080 正式导出，并给出隔离工程与 Run。 | 开放前应明确标出第 100 代真实 Host 证明历史重放与旧库读回，首次拒绝与结算后新增属于独立夹具。历史第 3 次交付应保留「操作侧核实后重新授权」的表述。 |

## 独立核对记录

- **冻结和两代历史。** R2 证据 123/123、生产/测试/构建输入 118/118、夹具依赖 10/10 均匹配。R1 文件 51/51 匹配，首轮退回回执的冻结摘要也匹配。第 97、98 代原 launcher 日志的完整原始行（含换行）分别唯一命中 `273ea15af50a72fe018dc3508dc57b41b2aaa7f8dcbc1cfb2f38cb5c928107cd` 和 `e6f6dfcf81690d0bfa006a4c18698fe29e07d1f4910d81c3ff448775c7ae8956`。第 97 代候选采集覆盖 14 项。R1 交付之后的 97 项盘点与前者有 3 项交集且一致。历史 listening 行只绑定 instance、generation、PID、origin 与健康状态，历史追加盘点无法证明当时实际加载的每个源码字节。118 项 R2 图谱与 R2 生产复核回执逐项一致，第 99、100 代启动文本与各自读回摘要匹配，并分别找到同代原始 listening 行。上游 checkout HEAD `e70d9d93c7bebe3d634ff2caa6f7a738cdde59d3`，工作树干净。
- **历史现场。** 直接解析 Codex MCP 回执与 ClaudeCode tool-use/tool-result，两个请求及结果一致。只读库复核该工程仅一个 Run、一条准备 outbox（701，路线 v1）及一条同键记录。冻结 v2 发布和活动 Run 读回显示既有 Run 保留 v1 和原引用。第 97 代专属 worker 收到 SIGTERM；同代第 2 次由 WSL 内存储备监控停止，资源原始日志摘要与清理回执吻合，旧自有进程余量为空。第 98 代现场通过操作侧核实才重试。正式媒体文件摘要 `32b748e0553fc0ffe52b0c507fa450d3499961001c728cb2b319f6543ae98277` 与已冻结独立核验相同，后者记录 4,549 帧完整解码、1080p H.264/AAC 和 QC。此次复算媒体字节摘要，沿用已有完整解码结果。
- **请求与库。** 以同一库的只读事务取三份原请求的持久记录，按生产规则重新计算去除 meta、绑定原 principal 的摘要，三项均与 `created_task_input`、`operation_idempotency` 匹配。三条原记录对应 `job_690278db0b1b4e3ca3d8ab3f4d482de6`（failed）、`job_d047d12e5377485e907cc000f47394d6`（attention）、`job_694b06d5bf6342df9a4e4d62c5973fbe`（succeeded），均在 `project_f39f4610d2754ed89bd320eaa6301bb8`、`run-a9c2e842-98ae-4998-9d56-5c82b356104c` 和快照 `0808f4cd1f6dcf5109fa6d0b645bace1b48f54ff8b4a4eb97b620bb0cd880525`，三条均无活动租约。第 100 代归档读回保留全部 6 条项目 Job、原请求幂等行及 revision 2，重放零新增。只读核实旧库仍有跨四工程的四条无 intent、无绑定 attention；本次没有写这些工程。
- **生产预约、授权和结算。** `creation-application.ts` 将同一原库结算权威接入 Run 查询、预约门与渲染执行器。exact replay 先查 owner、原请求摘要和持久 Job 后返回。新预约在同一事务内先做 scoped 阻断、核验快照与当前 Run/grant、预约连续尝试，再写 Job、尝试、outbox、幂等并由 final gate 复核。已过期 Job 进入 attention，尝试标记 failed，无自动重排。自然退出、仍活跃、错代证明、普通已结算失败、旧记录 scoped 拒绝及同代 exact proof 都有独立轻量回归。两个未结算记录只解除一个时仍不恢复执行器可用性。旧记录不会全库锁住 Host。测试证明无关 scope 通过门检，未在真实旧库另开无关工程制作或执行跨工程前后快照比较。额外用观测替身复核不可读、PID 复用和 PGID 仍被占用时的显式结算拒绝，未强制制造真实 PID 复用。native preload 绑定失败或父端死亡时拒绝 worker 本体启动，QC 例外见 MAJOR 2。
- **测试层次与工作台。** 历史退回已覆盖实际故障、媒体与实际重放。R2 定点组装测试的冻结报告显示独立数据库夹具经真实 dispatcher 拒绝时零新增、精确证明后新增一条、重放同一 Job。此次独立重跑该用例，夹具走到了结算断言并报一处对象不匹配，随后中断该批次，退出 130，完整差分未取得。随后仅运行轻量六文件，134/134 通过，退出 0。Agent 传出封闭的中文结算原因及 `reconcile_render_process`，无 PID、文件路径等内部细节。断连时撤掉 Run 授权和 retry focus，以真实 UNKNOWN JSON 记录当时无法判断。UNKNOWN PNG 与后来的成功 PNG 字节一致，未作正证且未纳入 R2 冻结。当前待发布页生成器须通过独审门，本轮未执行。

## 验证边界

未重启用户 Host，未向用户进程发送信号，未操作真实审批、历史证据、源码或项目状态。首次回归批次误纳带真实短预览的隔离组装用例，已在其结算断言失败后中断，未走到正式重试预约或正式渲染。其他独立检查使用只读数据库、小型自有进程、观测替身或源码审阅。未执行全仓测试、完整正式渲染、Windows 工作台人工流程或视听质量裁决。
