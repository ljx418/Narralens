# NL-011 真实 v2 隔离联验 · 真实 materialize 代理轮（round D）实跑回执

- 票：`task_96c1a90abcd4` / dispatch `ctx_e2b2607300c7` / terminal `term_b0bb469b83a96abd00f73f28baa453c2`
- 轮次：2026-12-09（上一轮为 `task_25b113b6a9e8`，回执 `NL011_V2_REPLAY_ROUND_RECEIPT.md`）
- 仓库 HEAD：`fe665c32c491d2acc526fa4f05d334e58e436841`（工作树为用户 dirty 状态，dirty 计数 379 条，**本轮未改任何产品代码、未做任何 git 写操作**）
- 隔离根：`/tmp/nl011-v2run.iwXHIy`（生产路径宿主，端口 39417）／`/tmp/nl011-roundd-diag`（诊断副本，端口 39419）
- 性质：实施者实跑回执，**不自签独审、不自签阶段 PASS**

---

## 0. 一句话结论

授权的那次**真实 materialize 代理在生产代码上跑不起来**：合法请求被一个**真实的产品缺陷**挡在
`500 INTERNAL_ERROR` 上，缺陷位置精确到 `src/host/materialize/materialize-service.ts:242`
（`canonicalJson(input.comparison)` 对**非整数**抛 `CANONICAL_NON_INTEGER`），
而冻结的 `contracts/proposal-comparison.schema.json` 明确允许 `total_cost_usd` 是 `["number","null"]`；
本仓库自带的 provider 替身 `tests/fixtures/fake-runner.mjs:32` 恰好吐出 `total_cost_usd: 0.0123`，
因此**任何带真实分数成本的比较都无法 materialize**。该缺陷位于"创建 materialization 行"之前，
因此在生产路径上它**先于**绑定门生效（合法请求与两条负控同样 500）。

链路其余部分（权限面、绑定门、plan builder、ffmpeg 渲染、Job/attempt/事件、谱系、replay 标记落盘、确定性、资源曲线）
在**一份明确标注的诊断副本**中全部实跑通过：300 帧 h264 1280×720 代理、**0 条音频流**、
完整解码 300/300、PSNR 平均 **43.62 dB**、逐帧 YAVG 最大差 **0.055/255**、
Job `succeeded`（attempt 1/3）、谱系三条与 plan/源资产摘要自洽、**两次渲染产物字节完全相同**（内容寻址，不增文件）。
诊断副本只改了一个文件的**两个调用点**（且是模块注释明令禁止的"手搓变体"，因此**不能**当作产品修法），
`diff -rq` 证明整棵 `src/` 只此一文件不同；**产品树 7 个相关文件收工时仍与工作树逐字节相同**。

v2 侧按要求**只读**分析：v2 的 studio 白名单只有 4 个 operation，
`comparison.replay` 与 `materialize` 写路径是**保留 403**；A 模式注册表 31 条路由里
`materializ*` 与 `replay` 各 **0 次**——即**没有任何可复用的受控注册**，缺口见 §7。
本轮**没有启动 v2 runtime**、没有写任何 v2 行、**没有把分开的库当成同一个库**。

---

## 1. 本轮实际执行的命令（全部在隔离根内，附实际退出码）

| # | 命令 | 退出码 / 结果 |
|---|---|---|
| 1 | `sh scripts/d01-preflight.sh`（原本/共享根清单、repo var 清单、fixture 清单、db sha、df、ffmpeg/ffprobe 版本、端口、git HEAD+dirty、7 文件源同源 sha、provider 本地性） | 0（清单落盘 `evidence/round-d/*.before.txt`） |
| 2 | `sh scripts/d02-start-classic.sh`（`node --import tsx src/host/start.ts`，`NARRALENS_DB_PATH=$PREP/runtime/host.sqlite`，端口 39417） | 0，日志 `Narralens listening on http://127.0.0.1:39417` |
| 3 | `nohup scripts/d02b-sample.sh &`（2 s 采样 RSS/VSZ/线程/tree bytes） | 0（436 行样本） |
| 4 | `node scripts/d03-facts.mjs`（取 session bearer → 读 target 历史/迁移报告 → 只读账本 → 选 target 所属比较 → 重算资产 sha → 造 3 份请求体） | **首跑非 0**（`SQLITE_ERROR: no such column: commit_id`，读错列名）→ 改读真实列后 0 |
| 5 | `node scripts/d04-materialize.mjs`（P1 无凭据 / P2 错 Origin / P3 3×50 短跨 / P4 单段×100 / P5 合法 3×100） | **1**（未捕获异常 `Error: legal materialize did not return 202`；5 份 probe 文件已落盘，`materialize-run.json` 因抛错未写） |
| 6 | `node scripts/scripts-d04-probe.mjs` / `scripts-d04-insert.mjs`（离线复现：直接对真实比较调 `canonicalJson`） | 0，`canonicalJson(comparison) THREW CANONICAL_NON_INTEGER:0.0123`；插入路径其余部分正常 |
| 7 | `node scripts/scripts-d04-defect.mjs`（缺陷证据落盘） | 0（`evidence/round-d/defect-comparison-digest.json`） |
| 8 | `cp -a` 生产隔离树 → `/tmp/nl011-roundd-diag`，再 `node patch-diagnostic.mjs`（**仅诊断副本**改两个调用点 + 加一个本地 helper） | 0；`diff -rq` 证明整棵 `src/` **只有** `materialize-service.ts` 不同 |
| 9 | `sh scripts/diag-start.sh`（诊断副本宿主，端口 39419，`runtime/host.sqlite` 为副本） | 0，`Narralens listening on http://127.0.0.1:39419` |
| 10 | `node scripts/d04-materialize.mjs`（诊断副本：5 探针） | 0（P1 401 / P2 403 / P3 422 短跨 / P4 422 短跨 / P5 **202 → ready_for_adoption**） |
| 11 | `node scripts/d05-verify.mjs`（ffprobe + framemd5 全解码 + PSNR + 逐帧 YAVG） | 0（首稿两处错：`metadata=print` 写 stderr、`run1` 多传第三参；改写后 0） |
| 12 | `node scripts/psnr.mjs`（PSNR 单独跑，stderr 落文件） | 0（首版 `execFileSync` 吞掉 stderr ⇒ `summary: null`；改用 fd 后 0，**平均 43.62 dB / 最低 41.86**） |
| 13 | `node scripts/d06-reconcile.mjs`（账本前后计数差、全部 job 行、逐 job 事件、materialization 行、operation_idempotency、derived 树 sha256） | 0 |
| 14 | `node scripts/materialize-replay-marker.mjs`（**带 replay 标记**的第二次合法 materialize + 采样器在跑） | 0（202 → `ready_for_adoption`，耗时 **6785 ms**，Job `job_7e044931ac4b41f3b4a364324bcbf65f`） |
| 15 | `node scripts/d08-verify-run2.mjs`（第二次的 ffprobe/全解码/YAVG + 行/事件/谱系 + derived 树） | 0（**产物字节与第一次完全相同**：`3cde58db…`；derived 文件数仍为 **1**） |
| 16 | `sh scripts/d09-stop.sh`（SIGTERM 两个宿主 → 收尾清单 → 删两份 session token） | 0（两宿主 `stopped: yes`，`ports.after.txt` = `no-listener-on-39417-39419`） |
| 17 | 7 文件源同源 sha 复核（工作树 vs 生产隔离树） | 0（**7/7 SAME**，收工时仍逐字节相同） |

补记：`scripts/d03-facts.mjs`、`d05-verify.mjs`、`psnr.mjs` 各有一次**首跑失败**，已在表内如实标注；
这三处都是脚本自身的错，**不是产品缺陷**，修的是脚本。

---

## 2. 授权边界与「没做什么」

- 只用了票里点名的路径：`/tmp/nl011-v2run.iwXHIy`（上一轮的隔离根）、`/tmp/nl011-roundd-diag`（本轮新建的诊断副本）、
  `docs/execution/nl-011-queue-recovery/`（本 lane 回执目录）。
- **未跑**四路联合、中断、浏览器、79 秒包；**未**下载任何资产；**未**在原本/共享根里跑。
- 素材是既有隔离库里**本地零付费**的静音资产 `var/migrations/mig_97c8152eb5304476a4d8d8a11e13e645/assets/visual-10s.mp4`
  （sha256 `38cc9e8b7d251b70096f8a355b9823872cff8aedec440074c9d09a2f827db225`，3,376,451 B，`matches_ledger: true`），
  provider 侧是 `claude` shim → `tests/fixtures/fake-runner.mjs`（**零付费**，见 `provider-locality.txt`）。
- 单 worker：`GLOBAL_CONCURRENCY=2`/`PER_PROJECT_CONCURRENCY=1` 是生产常量，本轮每时刻只有 1 个 materialize job。
- **未改产品代码**（缺陷未擅自修，见 §5）；**未改公共合同**；**未动其他 lane**；**未 push**、**未动 main**、**未 reset/stash**。
- 本报告不含任何 token 副本：session bearer 只存在于两份 0600 的 `.session-token` 文件里，收工时已删除。

---

## 3. 「3–4 秒」怎么落到既有事实上（口径说明）

目标所属比较 `comparison_5acc1a25_cc8c_41eb_85e4_e2519dc8433b`（sha `6c42fa75…`，base_revision 1，
selection `shot-001 [0,300)`）有 3 套提案：

| 提案 | 段数 | 每段帧 | 每段秒 |
|---|---|---|---|
| `…_1` | 1 | 300 | 10.0 s |
| `…_2` | 2 | 150 | 5.0 s |
| `…_3` | 3 | **100** | **3.33 s** |

- **3–4 秒只能落在"每段"上**：`_3` 的每段 100 帧 = 3.33 s，正好是票里的"3–4 秒"。
- **总长 3–4 秒不可达**：selection 固定 300 帧，而绑定门（`binding-service.ts`）要求
  `span ≥ segment.duration_frames`、短跨是 422（绝不 loop/冻/慢放），所以总长只能是 300 帧 = 10 s。
  本轮如实按**每段 3.33 s**执行，并把总长 10 s 的事实写明，不把 10 s 说成 3–4 s。
- 段数还必须 ≥ 2（`native-plan-builder.ts` 拒绝单段的 D4.2 退役合成形状）⇒ `_3` 是唯一合法选择。

---

## 4. 生产路径：真实缺陷（阻断点）

### 4.1 现象（生产隔离树，未打补丁的宿主，端口 39417）

| 探针 | 请求 | HTTP | 响应体 |
|---|---|---|---|
| P1 | 无凭据 | **401** | `INVALID_SESSION` / "Session token is invalid" |
| P2 | 有 bearer，Origin 非 loopback | **403** | `ORIGIN_REJECTED` / "Only same-origin loopback requests are allowed" |
| P3 | 负控：3×50 短跨 | **500** | `INTERNAL_ERROR` / "Internal host error" |
| P4 | 负控：`_1` 单段×100 | **500** | `INTERNAL_ERROR` |
| P5 | **合法** 3×100 | **500** | `INTERNAL_ERROR` |

账本终态（`runtime/host.sqlite` 只读）：

```
job_1fcd04116a20409eae78d037b61c66e9  materialize failed attempt 0/3  terminal_reason="materialization row was not created"
job_99e07a91455942999e54cf2fe1a525d0  materialize failed attempt 0/3  terminal_reason="materialization row was not created"
job_181fe3121bac4f8cadca9f8516446748  materialize failed attempt 0/3  terminal_reason="materialization row was not created"
materialization 行数 = 0
```

即：**Job 先建、行没建成**，因为抛错发生在 `materialize.request` 里的建行那一步。

### 4.2 根因（离线复现，非猜测）

`scripts-d04-defect.mjs` 直接对**真实比较文件**调生产 `canonicalJson`：

```
Error: CANONICAL_NON_INTEGER:0.0123
    at canonicalJson (…/src/host/engine/source-digest-v1.ts:102:45)
```

- 唯一触发点：`generation_audit.total_cost_usd = 0.0123`（遍历比较全文找到的**唯一**非安全整数）。
- 抛错处：`src/host/engine/source-digest-v1.ts:101-104`
  ```ts
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new Error(`CANONICAL_NON_INTEGER:${value}`);
  ```
- 调用点（两处，**必须同改**）：`src/host/materialize/materialize-service.ts:242`
  `comparisonSha256: canonicalJson(input.comparison),`
  与 `:685` `if (pinned !== "" && canonicalJson(current) !== pinned) {`
- 合同允许分数：`contracts/proposal-comparison.schema.json` 的 `generation_audit.total_cost_usd`
  = `{"type":["number","null"],"minimum":0}` ⇒ **合同允许 0.0123，生产代码却拒绝它**。
- 本仓库自带的 provider 替身 `tests/fixtures/fake-runner.mjs:32` 就写死 `total_cost_usd: 0.0123`
  ⇒ **仓库自己的替身产出的比较就不能 materialize**。
- 为什么测试全绿：materialize 相关测试的夹具全是 `total_cost_usd: null`
  （`tests/wave2/m3/materialize-service.test.ts:224`、`binding-service.test.ts:152`）或 `0`
  （`materialize-routes.test.ts:187`、`tests/m5/comparison-replay.test.ts:57`），
  `null` 与 `0` 都是安全整数 ⇒ **没有任何一条现有用例走过分数成本这条路径**。
- 为什么路由没在更早处挡住：`src/host/server.ts:1707-1723` 是**手搓**校验体再交给
  `validateMaterializeRequest`，所以请求体里的额外键（如 `replay`）**不会**被
  `contracts/materialize-request.schema.json` 的 `additionalProperties:false` 拒掉。

### 4.3 这个缺陷**挡住**了什么（重要，别被"链路跑通了"误导）

缺陷在**建行之前**，所以在生产路径上：

- 合法请求 → 500（拿不到代理）。
- 两条**负控**（短跨）也 → 500，**不是**预期的 422。
  ⇒ 生产路径上**绑定门的 422 不可达**，"负控按设计被拒"这句话在生产代码上**本轮不成立**；
  负控的 422 是在诊断副本上取到的（§6.3）。这个差别必须如实记着。

### 4.4 修法**不归我**（等 MAIN 裁定）

`source-digest-v1.ts:89-91` 的模块注释写着：
"Canonical JSON: object keys in UTF-8 byte order, **integers only**, no whitespace.
This is the single serialization used for the digest; **no module may hand-roll a variant.**"

我在诊断副本里做的正是**被这条注释禁止的手搓变体**（局部 helper），所以它是**诊断仪器**，**不是**可提交的产品修法。
可选方向（均需 MAIN 裁定，我给倾向但不自签）：

- **(A)** 改 `canonicalJson` 允许有限小数（影响它产出的**每一个**摘要，需要摘要版本化/冻结面处理）；
- **(B)** 保持 `canonicalJson` 不动，把比较摘要的输入定义为**成本归一化后的比较**（如以分为单位的整数），
  并把"摘要算在什么上"写进合同；
- **(C)** 让适配器记整数分单位字段（**要动冻结合同**，本轮未授权）。

另外无论选哪个，**`:242` 与 `:685` 必须一起改**：只改前者会让行里钉的摘要与 `:685` 重算的摘要对不上，
materialization 会被判 drift ⇒ 变 `stale`。

---

## 5. 诊断副本：唯一改动与它的边界

改动仅在 `/tmp/nl011-roundd-diag/repo/src/host/materialize/materialize-service.ts`：

- 新增一个局部 helper `canonicalComparison()`（排序键 + `JSON.stringify` 序列化数字）；
- `:242` `canonicalJson(input.comparison)` → `canonicalComparison(input.comparison)`；
- `:685` `canonicalJson(current) !== pinned` → `canonicalComparison(current) !== pinned`。

`diff -rq /tmp/nl011-v2run.iwXHIy/repo/src /tmp/nl011-roundd-diag/repo/src` ⇒ **只有这一个文件不同**。
除该文件外，绑定门 / plan builder / 渲染器 / 派生存储 / materialization 存储 / 路由 / 权限面 **全是生产字节**。
生产隔离树的 7 个关键文件在**收工时**仍与产品工作树逐字节相同（§7 表末行）。

---

## 6. 诊断副本上的实跑证据

### 6.1 权限面（生产代码，未打补丁的路径逻辑）

| 探针 | 结果 |
|---|---|
| 无凭据 | **401** `INVALID_SESSION` |
| bearer + 非 loopback Origin | **403** `ORIGIN_REJECTED` "Only same-origin loopback requests are allowed" |

未绕过任何权限：所有请求都带 loopback Origin + 会话 bearer，宿主只绑 `127.0.0.1`（`server.ts:817`）。

### 6.2 合法 materialize（第一次）

- 提案 `_3`，3 段各 100 帧，同一资产 `asset_visual_baseline`
  （`[0,100)`、`[100,200)`、`[200,300)`），资产 sha `38cc9e8b…` 与账本一致。
- POST → **202**，`mat_7551bb11b3d24ab2aab8037a5eeeb17a`，
  Job `job_b895af3d894a485081b179e8ee8cf48b`，kind materialize，
  `state=succeeded`，**attempt 1 / max_attempts 3**，`terminal_reason=""`，`error_json=null`。
- 事件三段：`queued` → `running`（`Lease acquired by worker-194394`，
  `media:{budget:1,producer:"materialize"}`）→ `succeeded`。
- **ffprobe**：h264，1280×720，`r_frame_rate=30/1`，`avg_frame_rate=30/1`，`nb_frames=300`，
  `duration=10.000000`，`pix_fmt=yuv420p`，**音频流 0 条**（`-an` 生效，素材本身静音）。
- **短完整解码**：`-f framemd5` 计帧 = **300 / 300**（源同 300），无解码报错、无截断。
- **与源对齐**：PSNR 平均 **43.62 dB**（最低 41.86）；逐帧 YAVG 差 **均值 0.0247、最大 0.055**（0–255 量纲）
  ⇒ 代理与源**逐帧同序对齐**，没有错位、没有重复帧。
- **谱系**（3 条）：`output_sha256` 三条同为 `3cde58db…`（同一产物），
  `input_sha256` 三条同为 `38cc9e8b…`，source/output 区间分别 `[0,100)`/`[100,200)`/`[200,300)`，
  与 plan 的 `timeline == source`、`total_frames=300`、`plan_sha256=9367655b…` 自洽。
- **产物 sha 与行内 `proxy.sha256` 相等**；文件 2,776,699 B，
  落点 `var/derived/proxy/3cde58db6b8e23f5d24598385ff7bbd0af3af28f0adbb7e24bfe66e7e62ad6f7.mp4`。

### 6.3 负控（真实绑定门，生产字节）

| 负控 | Job `terminal_reason` | materialization `state` / `blocking_reasons` |
|---|---|---|
| 3×50 短跨 | `Segment segment_3_1 needs 100 frame(s) but the bound span has 50` | `stale` / `["INVALID_RANGE"]` |
| `_1` 单段×100 | `Segment segment_1_1 needs 300 frame(s) but the bound span has 100` | `stale` / `["INVALID_RANGE"]` |

⇒ 短跨**不会被 loop / 冻 / 慢放**成合法代理，门是硬的。

### 6.4 第二次合法 materialize（**带 replay 标记**）＋ 确定性

- 请求体额外带 `replay:{mode:"RECORDED_PROVIDER_OUTPUT_REPLAY", recorded_payload_sha256:"104177c1…"}`。
  `104177c1…` 是**账本里源 proposal job** `job_0b2b4e70934240ecb3181e92e55fa940` 的 `payload_digest`（真实事实，不是编的）；
  `recorded_stdout_sha256` 由 Host 自己从比较的 `generation_audit.stdout_sha256` 取（`44cd8e30…`）。
- 结果：POST **202** → `ready_for_adoption`，Job `job_7e044931ac4b41f3b4a364324bcbf65f`，
  `attempt 1/3`，事件 `queued → running → succeeded`，耗时 **6785 ms**（真实 ffmpeg 渲染）。
- 行内 `replay_json` 落盘为
  `{"recorded_stdout_sha256":"44cd8e30…","recorded_payload_sha256":"104177c1…","mode":"RECORDED_PROVIDER_OUTPUT_REPLAY"}`
  ⇒ 谱系确实记录了"这次是从录制输出重放的"。
- **确定性**：第二次渲染的产物 sha 与第一次**完全相同**（`3cde58db…`），
  derived 目录文件数**仍为 1**（内容寻址，第二次没有新增文件）。
- 第二次的 ffprobe/全解码/YAVG 与第一次同值（300 帧、0 音频流、YAVG 最大差 0.055）。

### 6.5 资源采样（2 s 间隔，跨真实渲染）

诊断宿主（渲染窗口 07:19:39–07:19:45）：

```
07:19:38  rss_kb=163112 vsz_kb=43926664 threads=12 derived_bytes=2776699
07:19:42  rss_kb=168864 vsz_kb=43932420 threads=12 derived_bytes=2776699
07:19:44  rss_kb=168872 vsz_kb=43932420 threads=12 derived_bytes=4874226   ← 渲染中（staging+成品并存）
07:19:46  rss_kb=168880 vsz_kb=43932420 threads=12 derived_bytes=2776699   ← staging 已清，回落到原值
07:19:58  rss_kb=169296 vsz_kb=43932420 threads=12 derived_bytes=2776699
```

- RSS 163,112 → 169,296 kB（**+6,184 kB ≈ +6.0 MB**），线程数恒 **12**，VSZ +5,756 kB。
- derived 峰值 4,874,226 B（= 成品 2,776,699 + staging 2,097,527），**渲染结束后回落到 2,776,699**
  ⇒ 存储自清理，**净增长 0**。
- 隔离树整体 41,590,338 B；`/` 用量 97%、可用 15.5 GB（本轮两棵树合计约 92 MB）。

**结论：无异常内存/硬盘增长。** 生产隔离宿主（从未渲染，只跑 500）采样 436 行：
RSS 118,040 → 127,316 kB，线程恒 12。

---

## 7. classic 真实事实 vs v2 保留 403（只读分析）

> 口径：以下 v2 结论**全部来自读源码与冻结合同**，本轮**没有启动 v2 runtime**、
> **没有写任何 v2 行**、**没有把两个分开的库当成同一个库**。
> 隔离树里只有一个库 `runtime/host.sqlite`（classic 账本），诊断副本是它的**副本**，
> 不是"另一个分库被算作同库"。

### 7.1 v2 的保留面（读出来的，不是跑出来的）

- `src/host/server.ts:1437`：当 v2 owned runtime 挂上（`#agentApplication` 存在）时，
  studio operation 只允许 `["workbench","inventory","materialization.read","history.read"]`，
  其余一律 **403 `ORIGIN_REJECTED` / "Use the controlled project command path"**。
- `StudioOperation`（`src/host/m5/openfilm-studio-gateway.ts:50-62`）共 12 个 operation，
  其中 **`comparison.replay`** 与 **`materialize`（写）** **不在白名单** ⇒ 保留 403。
- v2 侧 HTTP 路由器只认 `workflow.route.*`（`src/host/agent-driven/agent-http-router.ts:111-112`），
  合同里也只有 5 个 workflow.route 操作（`src/contracts/workflow-route-contract.ts:110-135`：
  list/save/read/publish/prepare）——**没有 materialize、没有 replay**。

### 7.2 可复用注册 vs 缺 GAP

**可复用（v2 合同里已存在的受控形状，只读登记，未接线）**

| 已有注册 | 形状 | 对 materialize/replay 的可复用性 |
|---|---|---|
| `narralens_job_read`（`GET /projects/:id/jobs/:job`，scope=read，gate=none） | 读作业回执 | materialize 在 classic 侧就是一个 job；**读**回执可复用此注册 |
| `narralens_change_prepare` / `narralens_change_apply`（scope=prepare/apply，gate=**run_scope**） | 受控写 + 范围闸 | materialize 写路径最接近的**受控写**形状 |
| `narralens_artifact_put`（scope=draft） | 落产物 | 代理产物若要进工作台可复用 |
| `narralens_history_read`（A 注册表里 `history.read` 对应项） | 读历史 | 失败/成功事件可复用 |

**GAP（缺口，读出来的）**

| # | GAP | 依据 |
|---|---|---|
| G1 | **A 模式注册表里没有任何 materialize/replay 路由**：31 条路由中 `materializ*` 0 次、`replay` 0 次 | `contracts/agent-driven-a.registry.json` 全文计数 |
| G2 | runtime 白名单点名的 `materialization.read` **在 A 注册表里没有对应路由**（只有 v2 内部 studio 分支） | 同上 vs `server.ts:1437` |
| G3 | `comparison.replay` **没有任何 v2 注册**：注册表 0 次、workflow.route 合同 0 次 | 同上 |
| G4 | classic 路由读 `body.replay`，但冻结的 `contracts/materialize-request.schema.json` 是 `additionalProperties:false` 且**没有 `replay` 字段** ⇒ 路由与合同不一致 | `server.ts:1700-1739` vs 合同 |
| G5 | v2 studio 的 `materialize` 分支**根本不传 replay**（`server.ts:1502-1534` 调 `materialize.request` 时没有 `replay`）⇒ 即使放开白名单，v2 也写不出 replay 谱系 | `server.ts:1502-1534` |
| G6 | **replay 谱系是只写事实**：`MaterializationV1`（公开视图）没有 replay 字段，`toView`（`materialization-store.ts:548-561`）丢掉 `replay_json`，`materializationStore.replayOf`（`:472-476`）**全仓零调用者** ⇒ 没有任何读者能看出"这次是从录制输出重放的" | 源码计数 |
| G7 | **分数成本缺陷**（§4）使 materialize 写路径在生产代码上整体不可达 | §4.2 |

⇒ 若要打通"G3/G6"，最小闭环至少要：注册一个受控的 comparison.replay（或 materialize）操作、
让公开视图能读出 replay 谱系（G6）、并先解决 G7。三件事**都不是本票授权的范围**，故只登记不改。

---

## 8. 账本对账（诊断副本）

计数差（`d06-reconcile.mjs`，before/after）：`job +3`、`job_event +9`、`materialization +3`，其余表 0 变化。
materialization 行 3 条：`stale`（3×50，INVALID_RANGE）、`stale`（`_1`×100，INVALID_RANGE）、
`ready_for_adoption`（合法 3×100）；加上第二次合法运行的第 4 条 `ready_for_adoption`（带 `replay_json`）。
`operation_idempotency` 仍是 2 行（上一轮 `comparison.replay` 的两行），本轮**未新增/未改写**。

---

## 9. 收工与包含

- 两个宿主（39417 生产路径 / 39419 诊断）**都已 SIGTERM 停止**，`ss -ltn` 复核 **39417/39419 无监听**。
- 两份 `.session-token`（0600）**已删除**。
- 原本根（`/home/administrator/.local/state/nl010-live-d43749afa54e`、
  `/home/administrator/.local/state/narralens-v1-personal-film-001`）清单 **before/after 完全一致**。
- fixture `repo/fixtures/d1-30s` 清单 **before/after 完全一致**。
- 产品 `repo/var` 清单 before/after 只多出 **1 个文件**：
  `worker-done-body-nl010-entry-multisegment.txt`（3,080 B，mtime 2026-12-09 15:09:09）——
  **是 NL-010 lane 的 worker_done 正文，不是本轮写的**；本轮**没有向产品 `var/` 写任何东西**。
- git：HEAD 仍 `fe665c32c491d2acc526fa4f05d334e58e436841`，dirty 计数 379（其他 lane 的既有状态），
  **无任何 git 写操作**。
- 源同源复核（收工时，工作树 vs 生产隔离树）：`server.ts` `b93d8c25…`、`materialize-service.ts` `14a00c21…`、
  `binding-service.ts` `4e1930dd…`、`proxy-renderer.ts` `a2fbcd84…`、`native-plan-builder.ts` `13fd9a0d…`、
  `comparison-replay-service.ts` `668e2344…`、`start.ts` `c3c21f19…` —— **7/7 SAME**。

---

## 10. 失败与 NOT_RUN（如实列）

**失败**

1. **生产路径 materialize 全部 500**（合法与负控同命）——产品缺陷 §4，本轮**未修**（无授权）。
2. `scripts/d03-facts.mjs` 首跑 `SQLITE_ERROR: no such column: commit_id`（脚本读错列名，已改）。
3. `scripts/d05-verify.mjs` 首稿两处错（`metadata=print` 落 stderr、`run1` 多传第三参），已改写。
4. `scripts/psnr.mjs` 首版吞 stderr ⇒ `summary: null`，改用 fd 落文件后正常。
5. `scripts/d04-materialize.mjs`（生产树）退出码 **1**（`legal materialize did not return 202`）——
   这本身就是 500 的旁证。

**NOT_RUN（明确没做）**

| 项 | 原因 |
|---|---|
| 修复 `CANONICAL_NON_INTEGER` | 需 MAIN 裁定修法与摘要冻结面；本票未授权改产品 |
| v2 runtime 实跑 / v2 403 实测 | 票要求 v2 侧**只读**找注册与 GAP；且 v2 403 是保留设计，不该绕过 |
| 四路联合、中断、浏览器、79 秒包 | 票明令不跑 |
| 总长 3–4 秒的代理 | 绑定门 `span ≥ segment.duration_frames` 使总长只能是 300 帧（10 s）；不制造 |
| 新资产下载、真实付费 provider | 票要求本地零付费；`provider-locality.txt` 已证 |
| 在原本/共享根上跑 | 票明令 |
| 独立外审 / 阶段 PASS 签署 | 实施者不自签 |
| `materialization.read` 公开视图暴露 replay（G6） | 需改公开合同与源码，超出本票 |

---

## 11. 产物清单（sha256）

**本 lane 目录**（`docs/execution/nl-011-queue-recovery/`，未跟踪）

| 文件 | sha256 |
|---|---|
| `NL011_ROUND_D_MATERIALIZE_PROXY_RECEIPT.md` | 本文件 |
| `nl011-rd-d01-preflight.sh` | `59c19e3c5882e2f114f281128227c2c9a84532a9296c885975c7d4ff508077e3` |
| `nl011-rd-d02-start-classic.sh` | `a74cd19c55730afdb3b195188de661874914145409130ba7ae5a4fa300645161` |
| `nl011-rd-d02b-sample.sh` | `83c711ee948daf0999d05533c4c8b8c14c71d1c500be35c451dc71aa1901d809` |
| `nl011-rd-d03-facts.mjs` | `0b081311470c19bb845775f7342cc8bc93501a55d4e8bf7455bbbdb738352829` |
| `nl011-rd-d04-materialize.mjs` | `b77318b70be177aaf7227b45ce740d0a1dd47fdb079fb35457cba175f43861f3` |
| `nl011-rd-d05-verify.mjs` | `21f7e9eecf496d0e129fe6d9a45ab2a11d3a89d35b835b23d56435fa277cf306` |
| `nl011-rd-d06-reconcile.mjs` | `bd6f2acd37a923afb7f7f4696b9ffeb78e0c19dea960d5f8c79c39ce0e9f3b63` |
| `nl011-rd-d07-stop.sh` | `d501d2bafaa1239725839bed1c606891dce5fc48843bb04fc66ae64be931234b` |
| `nl011-rd-scripts-d04-probe.mjs` | `fa84ec3d84019322430c3ec0184bf023c1347f6cba767914e01118d4d5060920` |
| `nl011-rd-scripts-d04-insert.mjs` | `786f8cd330a3ee374ff8be03f704d08cc6ee0c735c976099bd56d7af3c597f78` |
| `nl011-rd-scripts-d04-defect.mjs` | `0bff8a25a12b1309d0fa232269c9f478a01a99b27776774ae57313be05e33226` |
| `nl011-rd-diag-diag-start.sh` | `04d77afb401b7801c902222caff7b09896e1d6df5c1b4c44a1b9b33fdd82c314` |
| `nl011-rd-diag-patch-diagnostic.mjs` | `bf4b80a074691be4680ef14bf8ab2143eccc2298fe079dd658d0c4b2e48b14c3` |
| `nl011-rd-diag-sample.sh` | `4352aa47d6784fcc0798473523ef229812efce99a27818577959ca6a764554fe` |
| `nl011-rd-diag-materialize-replay-marker.mjs` | `f31b48220fd99f2a62e873466806b3791d83bd1a62c68ed32c4eba9b73e1ca6c` |
| `nl011-rd-diag-d08-verify-run2.mjs` | `98a559e8846e508ce13f330344a3b66260ca16a012d44dbf2634269f4973002c` |
| `nl011-rd-diag-d09-stop.sh` | `9310cd934be9813fc6aaa283c942deea7f245edd6bb96366af330309bbc99466` |
| `nl011-rd-diag-psnr.mjs` | `74c7c37947985130e167d0b30611286f86978aad8de5cdfb5a1762364913eeee` |
| `nl011-rd-diag-d03..d06-*.mjs`（4 份路径改写副本） | `f118a223…` / `633c4bc2…` / `2f57f66f…` / `ce9efa24…` |

**隔离根内证据**（`/tmp/nl011-v2run.iwXHIy/evidence/round-d/`，生产路径）

| 文件 | sha256 |
|---|---|
| `defect-comparison-digest.json` | `687868391647c74026ea0e40b3e8b1ecf4c75bee218f5f8de6c497992c9c550e` |
| `probe-p1-no-credential.json` | `867489424f752ffc157715c3975e9a333f9711e49a2e3f233d4b5d9b8ee6c731` |
| `probe-p2-wrong-origin.json` | `a2d7b857020206f1c12b200eafcbe6d352d785f7c1a0fa0d7681b8d10bdcf950` |
| `probe-p3-neg-short-3x50.json` | `40cc15cc556080c5492b81cd39f2c85dc9984f9ad94031f50fdbec56893f7c18` |
| `probe-p4-neg-short-p1-100.json` | `17b67933db5304b0251b588d88691e86a5ce6bf50a875e3aa2fbad126f2162f6` |
| `probe-p5-legal-p3-3x100.json` | `bf63bee91c4f3303347403de85117900a96d16446c8f0b4fa6c7b6d889954d4d` |
| `source-parity.txt` | `2ec7bfada739f6a5c459169c1135b795264e1b1e57f7cf10f026c2299c283395` |
| `provider-locality.txt` | `9774760db222d2ff9c196fe333707aec3a38fd44e5e3f1ce2c22bd04d2f6046a` |
| `original-roots.before/after.txt` | 两者同为 `96dd497c18e6f838e3a97018cbf0aa545d1d81cdf5e5715b0ace97690df5533d`（一致） |
| `fixture-d1-30s.before/after.txt` | 两者同为 `c04c1f38d12918ed27b5803975abcd8115f65afb62052b8dfafca4b6df69b230`（一致） |
| `ports.after.txt` | `5d45b68bb2fc284781caf7408304797029733449192c47cef5d71c6eb9f2918b` |

**诊断副本证据**（`/tmp/nl011-roundd-diag/evidence/diag/`）

| 文件 | sha256 |
|---|---|
| `materialize-run.json` | `215c5f58c791152f8ac5ebc744d2d4f67f985fe294b65e46ea2a91f0bc65d7f0` |
| `materialize-run-2.json` | `6fc084e61e9e43a1ef93a9c29501a3928e6031b1cabcd8963460f8e2acaf1e51` |
| `verify.json` | `9fb2b6a22fba306d7cd101127fa624c8b2e95fdc4d0bc99a2465cb4c04ea41dd` |
| `verify-run-2.json` | `4a55d6db49b60ecdc061f905fce7ea213d9d656a5a68f37bae05be23098900e9` |
| `reconcile.json` | `ae69716eb316f9aa5267542f33d40b756b07064b42f9d4235d20ca26ba747e40` |
| `psnr.json` | `93776394133f8d43be2abeb7608eb847c2dd54d93259d4bf216e9a1b61cf4480` |
| `resource-samples.txt` | `055a44649105fef034fd5353b67d62fd7bd6ab5030078ccc19b1223af6c3cbc4` |
| `facts.json` | `8be3f0d124a5c413c96cf14980c84585717a3ff6cb89b0450acab3616ddaba5a` |

**产物**

| 产物 | sha256 |
|---|---|
| 代理 `var/derived/proxy/3cde58db….mp4`（2,776,699 B，两次渲染同字节） | `3cde58db6b8e23f5d24598385ff7bbd0af3af28f0adbb7e24bfe66e7e62ad6f7` |
| 源资产 `visual-10s.mp4`（3,376,451 B） | `38cc9e8b7d251b70096f8a355b9823872cff8aedec440074c9d09a2f827db225` |
| 比较 `comparison_5acc1a25…json` | `6c42fa75ac74400007b5d8f87b127e02a9c1785fa7659d590e2c10b7954a21b1` |

---

## 12. 交回 MAIN / 协调者的待裁定项

1. **G7 修法**（阻塞生产路径）：`canonicalJson` 拒绝分数成本。倾向 **(B)**——不动 `canonicalJson`，
   把比较摘要的输入定义为成本归一化后的比较并写进合同；若选 **(A)** 则所有摘要都要版本化。
   无论选哪个，**`:242` 与 `:685` 必须同改**。
2. **G4**：冻结的 `materialize-request.schema.json` 没有 `replay` 字段，但路由读 `body.replay` ——
   要么补合同（加 `replay` 并把 `additionalProperties:false` 的口径写清），要么路由不再读。
   本轮**未动合同**。
3. **G6**：replay 谱系目前**只写不读**。要让"这是重放"可被看见，需公开视图/合同表态。
4. **G1/G2/G3**：v2 侧没有 materialize/replay 的受控注册；G2 还存在"runtime 白名单点名的能力在注册表里没有路由"的错位。
   要不要注册、注册形状（读 vs 写、gatePolicy）请 MAIN 定。
5. **G5**：v2 studio 的 materialize 分支不传 replay，若 G3 落地需同步。
6. 若 MAIN 认为本轮应改产品，请指明**由谁改**：本 lane 是单写者、且当前票只授权"跑与验"，未授权"改"。

---

## 13. 边界声明

- 本回执只陈述**本轮实跑到的**事实；诊断副本上的结论**一律标注为诊断副本**，不与生产代码的结论混写。
- 未自签独立外审，未自签任何阶段 PASS；§4.4 的修法与 §12 的裁定项**留给 MAIN**。
- 本轮唯一改动过的代码在 `/tmp/nl011-roundd-diag`（诊断副本），**产品树零改动**（§9 的 7/7 sha 同源复核）。
