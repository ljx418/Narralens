# NL-011 代理产物工具身份 · 未参与者独立复核 R1

日期：2026-12-13（Asia/Shanghai）
复核者：ClaudeCode worker（Orca Task `task_04dc066e09e3` / Dispatch `ctx_dfc05c591557`），**未参与代理实施**
复核对象：`docs/process/V2_NL011_PROXY_WORKER_RECEIPT_R1.md`（SHA `53cad21b6078596a8aa7b26530e2ea594fb40d7a409bb08075a3e87320fb03fb`）
文档根：`C:\workSpace\videoWorkLine\Narralens`　实施根：`C:\workSpace\videoWorkLine\Narralens-agents\main-integration`
依据票：`docs/process/V2_NL011_PROXY_INDEPENDENT_REVIEW_TICKET_R1.md`、`docs/process/V2_NL011_PROXY_PROVENANCE_RELEASE_R1.md`、`docs/process/V2_NL011_PROXY_PROVENANCE_TICKET_DRAFT.md`

> **本复核只签「代理产物工具身份」这一件事。** 它**不签** NL-011 readiness，**不签** H5，**不放行**任何阶段，**不代签**判据 R2 独审或任何其它外审结论，也**不签**原生腿身份（另一 lane 并行实施，白名单分离）。
> 全部验证为**只读**：未改任何代码、未启动生产 Host、未渲染媒体、未下载、未提交推送；我的复跑**只限**票面允许的「轻量专项合同测试 + 类型检查」。

---

## 0. 结论摘要

**本票通过（PASS）。** 代理渲染器**确实**只解析一次 ffmpeg 的绝对路径、把**编码**与**取版本**都钉在这一个路径上，并在**产物发布之前**复核了同一文件的指纹与摘要；`binary_path` / `binary_sha256` 以**成对**字段与 `proxy_json` 走**同一条 UPDATE** 落盘；**无 shell**、**固定参数**、**媒体行为未退化**；旧行**逐字节不变且不回写**；R4 的旧 ready 行撤回行为原样保留；H5 侧读取端与落盘形态**字段契合**；Windows 的未实跑边界**如实标注**。

回执对**隔离 M3 套件的夹具 Host、临时媒体编码、套件通过数与耗时**的报告**逐项可证**：实现方留下的运行日志 `/tmp/nl011_m3_run.log` **仍然存在**，其**逐文件**明细与回执 §8.3 的表格**逐格一致**；仓库的 `var/` **今天没有被写过**（我复测为空）。

发现 **0 项阻断项**：3 项低严重性实现观察、3 项残余风险、1 项记录口径问题，全部列在 §5。

| 编号 | 严重性 | 一句话 | 处置 |
|---|---|---|---|
| **P-1** | 低 / 记录 | 回执 §1 对「开工前已有的在途改动」**描述不完整**：工作树差分里还有 `createWithJob` / `MaterializationCreation`，回执只点名了撤回逻辑；且**票前 SHA `6a032f49…` 在磁盘上没有任何副本**，我无法对基线做字节级复核 | 记，不阻断（§5.1） |
| **P-2** | 低 | 旧方法 `setProxy()`（只写 `proxy_json`、不写 `tool_json`）仍留在公共 API 上；生产路径不用它，且 `isComplete` / `#assertReady` / `withdrawUnattributedReady` 保证这类行**到不了 ready**（不会误绿） | 记，建议后续收口（§5.2） |
| **P-3** | 低 / 残余 | Windows **原生执行**与原生 `.exe` 的摘要/指纹**未实跑**（已由实现方如实标注）；且 NTFS 上 `stat` 的 `dev/ino` 可能恒为 0，指纹会退化为 size+mtime（真正的强度来自摘要） | 记（§5.3） |
| **P-4** | 低 / 残余 | 每个物化**多两次整文件流式摘要读取**（ffmpeg 二进制几十 MB），没有任何时延/预算断言覆盖这项新增 I/O | 记（§5.4） |
| **P-5** | 低 / 残余 | **端到端未证**：新合同测试证的是**解析器**与 **store 的写入形态**，不是「renderer → service → store → 判据读取」整链；一轮真实运行里 proxy leg 是否真的转 BOUND 仍未证 | 记（§5.5） |
| **P-6** | 记录 | 代理票的 M3 套件运行窗口（23:35:13–23:40:06）与**原生 lane** 对 `src/host/render/*` 等文件的写入**重叠**；冻结候选三文件在运行前已稳定 ✓，但整树不是单 lane 快照 | 记（§5.6） |

---

## 1. 冻结候选核对（任一变化即停 —— 实测全部一致，未停）

| 项 | 票面钉住值 | 实测 | 一致 |
|---|---|---|---|
| 实施根 HEAD | `fe665c32c491d2acc526fa4f05d334e58e436841` | 同 | ✅ |
| 实施回执 `V2_NL011_PROXY_WORKER_RECEIPT_R1.md` | `53cad21b6078596a8aa7b26530e2ea594fb40d7a409bb08075a3e87320fb03fb` | 同 | ✅ |
| `src/host/materialize/proxy-renderer.ts` | `3b4f0268aca3c2e4ae0f7fdc0c5e7a98c8b479710a800ec4e0704cda402e9037` | 同 | ✅ |
| `src/host/materialize/materialization-store.ts` | `31c8c11c1ba863d72c43c89033ae195b4ff989db5926af5a1381a47fefebc282` | 同 | ✅ |
| `tests/wave2/m3/nl011-proxy-identity.contract.test.ts` | `0a1c2ecb1184146a23272d31316d562ab8976429a4eb8225ea5a7d3f23b734b4` | 同 | ✅ |

**并行 lane 的冻结文件未被本票触碰**（我按上一票的冻结 SHA 复测）：判据模块 `98c108e7…`、driver `f59f3f4f…`、判据冻结测试 `87929300…` —— 三项**逐位一致**，代理票与判据 R2 的写入范围**确实分离**。

### 1.1 写入范围的归属（票面白名单四项）

实施根在本票时间窗（proxy-renderer 23:34:00 / store 23:27:04 / 测试 23:33:28）内被本票写入的是**白名单里的 3 个文件**（第 4 项是文档根的回执）。同一时间窗内另有 `src/host/render/*`、`src/host/agent-driven/created-preview-receipts.ts` 与 `docs/parallel/lane-media/…/prepared-preview-real-*/` 被写入 —— 那些是**并行原生 lane** 的产物（本票的授权票明写「代理两文件与判据 R2 独审的三个冻结文件没有重叠，可以并行」），**不属本票**，也**不影响**本票冻结候选的 SHA。

`materialize-service.ts` 的工作树差分（+118/−45）**不是本票写的**：该文件 mtime 为 **2026-12-13 04:42**，早于本票窗口数小时 → 属**既有的在途改动**，与回执 §2「既有传递点保持」的口径一致（本票**没有**改它）。

---

## 2. 票面逐条核对（读生产代码，不采信回执自述）

### 2.1 「生产 ProxyRenderer 确实以解析后同一路径编码、读取版本」 ✅

`resolveProxyToolIdentity()`（`proxy-renderer.ts:672-712`）的顺序是**契约本身**：

```
resolve("ffmpeg") ──► realpath ──► 绝对路径
      ├─ digest(路径)        ← 编码前的摘要
      ├─ fingerprint(路径)    ← 编码前的文件身份
      ├─ ENCODE      ← 用【这个绝对路径】
      ├─ VERSION     ← 用【同一个绝对路径】
      └─ 复核：fingerprint 与 digest 各再读一遍
```

- 解析**只做一次**（`:685`），编码回调只收到 `binaryPath`、**没有任何别的入口**去另查 PATH（`:696` `await options.encode(binaryPath)`）。
- 版本查询走**同一个** `binaryPath`（`:700` → `readProxyToolVersion(host, binaryPath)` → `host.exec(binaryPath, ["-version"], …)`）。
- **身份是单次渲染的局部值**：`let toolIdentity!` 是 `#renderWithinSlot` 内的局部量（`:274`），`ProxyRenderer` 只多了一个**无状态**接缝 `#tool`（`:107-113`），**没有任何实例字段缓存本轮身份** ⇒ 同一实例跨项目并发时不会互相作答。✓ 与票面「禁止用实例字段缓存本轮身份」一致。
- **不可接收调用方指定的工具路径**：`FFMPEG_COMMAND` 是常量 `"ffmpeg"`（`:52`），解析器**拒绝任何含 `/` 或 `\` 的命令名**（`:553-556`）⇒ 没有路径能从请求侧进来。✓

**独立观察**：测试用的替身**自己记账**（每个替身把 `$0` 追加到自己的日志），所以「哪一个文件真的跑了」是**替身自证**，不依赖被测代码的信念；用例 1 断言 `calls` 的两个 `file` **都等于** `report.binary_path`、两个 `args[0]` 分别是 `-hide_banner` 与 `-version`、两次摘要与两次指纹读的都是**同一绝对路径**，且**第二个替身一次都没被跑**（`logLines(logB)` 为空）。这条断言链是真的「同路径」证据，不是自证。

### 2.2 「产物发布前复核前后指纹和摘要」 ✅

- 复核在 `resolveProxyToolIdentity()` **内部完成**（`:702-711`），而它整体在 `#renderWithinSlot` 的 `try` 里（`:283-303`）；**`this.#artifacts.put(bytes, "mp4")` 在 `:311`，位于 try/finally 之后** ⇒ 复核**严格早于**代理字节发布。✓ 票面要求的「复核位于 `#artifacts.put` 前」成立。
- 指纹与摘要是**两件事**、**各读一遍**：`fingerprint = dev:ino:size:mtimeMs`（`:626-634`），`digest` 用 `createReadStream` + `createHash("sha256")` **流式**读（`:601-616`），不把整块二进制塞进 Host 堆。任一不成立或读不到 ⇒ `binary_sha256 = null`（`:709-711`）。
- **不发布身份 ≠ 不发布代理**：`#renderWithinSlot` 的返回里，只有 `binary_sha256 === null` 时才省略身份对（`:355-368`），**代理字节照旧发布**；用例 4/5 断言此时 `calls` 仍为 **2**（编码与取版本**都跑了**），即**渲染没有因为身份存疑而被放弃**。✓ 与回执 §5 的命名区分一致（测试名也照此写：`publishes NO IDENTITY … — the proxy itself is still published`）。
- 横幅读不出来时：`readProxyToolVersion` 返回 `"unknown"`（`:713-727`），而**路径与摘要照常发布** ⇒ 判据侧会因 `"unknown"` 判 REFUSED（`unknown version`）。✓ 回执 §5 表格这一行的口径正确。

### 2.3 「无 shell、固定参数、媒体行为未退化」 ✅

| 项 | 我的核法 | 结果 |
|---|---|---|
| **无 shell** | `execTool` 用 `execFile(file, [...args], {…})`，**无 `shell` 选项**、参数是数组（`:637-651`） | ✅ |
| **无 shell（Windows）** | `WINDOWS_EXECUTABLE_EXTENSIONS = [".COM", ".EXE"]`，**`.BAT`/`.CMD` 被刻意排除**（`:311-320`），理由写在注释里：批处理是给命令解释器的脚本，跑它就等于让 shell 参与了执行 | ✅ |
| **固定参数** | 把 HEAD 与当前版的 argv token 序列逐项 diff | ✅ **完全一致**（`IDENTICAL argv token sequence`）；`-protocol_whitelist file,pipe`、`-nostdin`、线程上限、`-frames:v`、`+faststart` 等一律未动 |
| **环境** | HEAD：`env: { PATH: process.env.PATH ?? "/usr/bin:/bin", LANG: "C" }`；当前：`#runFixed` **仍传同一份 env**（`:381-383`） | ✅ **未变**（`LANG: "C"` 的确定性保证保住；子进程仍只拿到 PATH 与 LANG 两项） |
| **资源上限** | `timeout: SEGMENT_TIMEOUT_MS`、`maxBuffer: 4MB`、`windowsHide: true`、abort `signal` | ✅ 未变 |
| **stdin** | `child.stdin?.end()` 仍在（`:653`），`-nostdin` 语义未变 | ✅ |
| **ffprobe** | diff 中**无任何 ffprobe 改动**；仍以相对名 `ffprobe` 调用，职责不变 | ✅（票面「ffprobe 不能赋予 ffmpeg 身份」成立） |
| **血缘摘要** | `lineageDigest()` 与 HEAD **逐字节相同**（只取 `profile_id` 与 `version`，新字段不进摘要） | ✅ **已冻结的血缘向量不受影响** |
| **错误分类** | `classifyProxyToolError` 仍在，`stderr` 仍被取用；`execTool` 把 stderr 挂到失败对象上（`:648-651`） | ✅ 可恢复的 503 `MEDIA_TOOL_UNAVAILABLE` 路径未变 |

### 2.4 「历史数据兼容、原子 SQLite 更新、H5 reader 字段契合、Windows 未实跑边界」 ✅

**原子更新**：落盘是**一条 UPDATE**（`materialization-store.ts:526-530`）：

```sql
UPDATE materialization SET proxy_json=?, tool_json=?, updated_at=?
 WHERE materialization_id=? AND state IN ('queued','running','validating')
```

成对校验 `readBinaryPair()`（`:76-96`）**在这条语句之前**执行 ⇒ 「代理写了、身份没写」的半行状态**不可能出现**；`changes !== 1` 直接抛错。用例 10 断言被拒后 `proxy_json` 与 `tool_json` **都还是 NULL**。✓

**成对规则**：两字段都无 ⇒ 旧形态；只有一项 ⇒ 拒（`INVALID_RENDERER_TOOL_BINARY_PAIR`）；路径必须绝对（`/…`、`\\…`、`X:\…`、`X:/…`，与判据模块 `isAbsolutePath` **同一条规则**）；摘要必须小写 64 位十六进制（与判据的 `RENDERER_HASH` 同一条）。**因此 store 接受的行，就是判据能绑定的那一行** —— 用例 11 专门断言了大写摘要被拒（否则行里会躺着一个判据读不出来的值）。✓

**旧行兼容**：
- 旧调用（只有三字段）落盘的 `tool_json` **逐字节就是原来那个三字段形态**（`:514-524`，legacy 分支不写任何 `null` 键），用例 9 断言键数为 3 且**读回不回写**。✓
- **无回填路径**：历史行被读回时身份对仍缺失 ⇒ 判据 proxy leg 保持 **OPEN**。✓（票面「既有无字段行读取不回写，其 H5 保持 OPEN」）
- **R4 撤回行为原样保留**：`withdrawUnattributedReady()`（`:462-469`）把无 `tool_json` 的 ready 行转 `attention` + `RENDERER_TOOL_IDENTITY_UNAVAILABLE`；用例 13 直接覆盖，且 **M3 套件里既有的**「withdraws a legacy ready row when renderer identity is unavailable」用例在实测日志里**通过**。✓
- **DDL 兼容**：既有库走 `PRAGMA table_info` 判列 + `ALTER TABLE … ADD COLUMN tool_json TEXT`（`:217-224`），只加列、不改既有列、不回填。✓

**H5 reader 字段契合**：判据侧（H5 driver）的读取端读的是**同一行**的 `tool_json`（driver `:1313-1326`），取 `profile_id` / `version` / **`binary_path`** / **`binary_sha256`** 四个**顶层**键；store 落盘的正是这四个键（外加 `argv_is_fixed`）。**字段名、层级与形态逐项对得上**。✓ 判据侧的读取端**本票未改**（票面「判据读取同行记录，无需重做接线」），与判据 R2 独审结论一致。

**Windows 未实跑边界**：回执 §6.2 / §9.3 明确标注「Windows 原生执行与原生 `.exe` 的摘要/指纹**未实跑**，待 MAIN 在 Windows 上补跑」；我核对用例 6 —— 它用 `platform: "win32"` **驱动解析分支**，目录里同时放 `ffmpeg.exe` 与 `ffmpeg.cmd`，断言**取 `.exe` 不取 `.cmd`**；只放 `.cmd` 的 PATH 断言**解析不到任何东西**并落到 503 `MEDIA_TOOL_UNAVAILABLE`。**标注与实现一致，没有含糊带过。** ✓

---

## 3. 回执的准确性核对（隔离 M3 Host、临时媒体编码、套件结果、临时写入、生产路径无写入）

### 3.1 M3 套件：日志仍在，且与回执逐格一致 ✅

回执 §8.3/§9.2 引用的运行日志 `/tmp/nl011_m3_run.log` **仍然存在**（9449 字节）。我**只读**核对了它：

| 回执 §8.3 的表格 | 日志实测 | 一致 |
|---|---|---|
| `Test Files 14 passed (14)` / `Tests 243 passed (243)` | 同 | ✅ |
| `Duration 292.89s` / `Start at 23:35:13` | 同 | ✅ |
| materialize-routes 13 条 / 73 382 ms | ✓ | ✅ |
| materialize-service 30 条 / 60 388 ms | ✓ | ✅ |
| proxy-renderer 21 条 / 23 357 ms | ✓ | ✅ |
| lineage-and-limits 12 / 15 615；drain-liveness 18 / 4 132；lease-and-recovery 17 / 2 398；materialization-store 19 / 2 300；nl011-proxy-identity **13** / 526；materialize-idempotency-job-binding 9 / 1 110；binding-service 22 / 448；derived-artifact-store 13 / 185；tool-provenance-reopen 1 / 812；native-plan 18 / 23；判据冻结件 37 / 7 | ✓ 逐条一致 | ✅ |
| 逐文件用例数求和 | 13+30+21+12+18+17+19+13+9+22+13+1+18+37 = **243** | ✅ |

日志中**没有任何失败块、没有未处理错误**（只有 SQLite 的 `ExperimentalWarning` 与一条 `DRAIN_STATE` 诊断输出）⇒ 回执报告的「通过 / exit 0」与日志一致。**回执关于套件结果的报告是准确的。**

### 3.2 「曾执行的隔离 M3 测试 Host 和临时媒体编码」——披露准确 ✅

回执 §9.1 主动把「跑的」与「没跑的」分开写，并纠正了上一稿含糊的措辞。逐条核对：

- **夹具 Host**：M3 套件在**进程内**起夹具 Host，根目录由 `mkdtemp(join(tmpdir(), "narralens-m33-http-"))` / `mkdtemp(join(tmpdir(), "narralens-m33-"))` 产生（`materialize-routes.test.ts:116`、`materialize-service.test.ts:76`），`migrationsRoot` / `dbPath` / `derivedRoot` **逐项挂在该临时目录下**（`materialize-routes.test.ts:127-128`），且测试里明写「`var/`，which this test must not write to」（`:130`）。✓ **与回执的描述逐字相符**。
- **临时媒体编码**：`proxy-renderer.test.ts` 用**本机已装的 ffmpeg** 对**已在盘的既有 fixture** 做抛弃式编码 —— 我实测本机 `/usr/bin/ffmpeg` 为 **6.1.1-3ubuntu5**（与回执写的 6.1.1 一致），fixture `fixtures/d1-30s/assets/generated/visual-10s.mp4`（3.3 MB）、`visual-alt-10s.mp4`（18 KB）**确实在盘**。✓
- **没有跑什么**：生产 Host、H5 轮次、PLAN、Route B、GPU **未运行**；套件里的工程/Job/重启行为都是**夹具行为**，不入队、不建生产 Job、不产出交付物。✓

### 3.3 「临时写入」与「生产路径无写入」的证据 ✅

- **我复测**：`find var -newermt "2026-12-13" -type f` ⇒ **为空** ⇒ 仓库的 `var/` 今天**没有被写过**，回执 §9.1 的这条自证**成立**。
- **临时写入落在 /tmp**：M3 的夹具根与产物根都在 `tmpdir()` 下；套件日志与本票回执也在 /tmp。✓
- **git 侧**：`git status --porcelain` 中本票**新增**的文件只有 `?? tests/wave2/m3/nl011-proxy-identity.contract.test.ts` 一个（两个源码是「改」，不是「新增」）；`materialize-service.ts` 的差分早于本票窗口数小时。✓

### 3.4 「未观察退出」的登记 ✅

回执 §9.2 记录的三条命令各有退出码与用例数，`/tmp/nl011_m3_run.log` 与「此后不再启动任何测试宽集」的声明**相符**（我复跑时该日志的 mtime 仍是 23:40，之后无人追加）。本票我**只**复跑了票面允许的「轻量专项合同测试 + 类型检查」（§4），**没有**重跑整个 M3。

---

## 4. 我独立复跑的命令结果（只读；无 Host、无媒体、无 PLAN/H5/Route B、无下载、无提交）

| # | 命令 | 退出码 | 结果 |
|---|---|---|---|
| 1 | `sha256sum`（3 个冻结候选 + 实施回执 + 3 个判据 R2 冻结件） | 0 | 4 项**逐位一致**（票面）+ 3 项判据冻结件**逐位一致**（并行 lane 未越界） |
| 2 | `git rev-parse HEAD` | 0 | `fe665c32c491d2acc526fa4f05d334e58e436841` ✓ |
| 3 | `./node_modules/.bin/vitest run --config vitest.config.ts tests/wave2/m3/nl011-proxy-identity.contract.test.ts` | **0** | `Test Files 1 passed (1)` / **`Tests 13 passed (13)`** —— 与回执 §8.1 命令 2 一致 |
| 4 | `./node_modules/.bin/tsc --noEmit` | **0** | 无输出（31.8 s）—— 与回执 §8.1 命令 1 一致 |
| 5 | `find var -newermt "2026-12-13" -type f` | 0 | **为空** ⇒ 生产根 `var/` 今天未被写（§3.3） |
| 6 | 只读读 `/tmp/nl011_m3_run.log` | 0 | 逐文件明细与回执 §8.3 **逐格一致**（§3.1） |
| 7 | `diff`（HEAD vs 当前 argv token 序列；HEAD vs 当前 `lineageDigest`） | 0 | **完全相同**（§2.3） |
| 8 | `git diff`（proxy-renderer.ts / materialization-store.ts / materialize-service.ts） | 1（有差异，符合预期） | 逐段读码：解析、复核、成对校验、原子 UPDATE、旧行兼容、R4 撤回（§2） |
| 9 | `find . -newermt … ! -newermt …`（写入窗口归属） | 0 | 本票写 3 个白名单文件；其余属**并行原生 lane**（§1.1、P-6） |
| 10 | `grep` 生产源码（store / renderer / driver / M3 夹具） | 0 | §2 全部事实出处 |

**没有运行**：真实 Host、H5 轮次、PLAN、Route B、媒体任务、GPU、整个 M3 套件（其结果**只读**引用）、下载、提交 / 推送 / `git add` / reset / stash。

---

## 5. 发现明细

### 5.1 P-1（低 / 记录）回执 §1 对「既有在途改动」的描述不完整，且票前基线无法字节级复核

- **事实**：`materialization-store.ts` 相对 HEAD 的差分里，除了工具身份那一组改动外，还有 **`createWithJob` / `MaterializationCreation`**（`:148-155`、`:261-292`）这一整块「幂等 job 绑定」功能。回执 §1 只点名了「R4 的 `withdrawUnattributedReady` 与 `resumeOrReset` 撤回逻辑」。
- **归属判断**：`createWithJob` 的**调用方**是 `materialize-service.ts:242`，而该文件的工作树差分 mtime 为 **04:42**（早于本票窗口数小时）；配套的 `tests/wave2/m3/helpers/materialize-idempotency-harness.ts` 与 `materialize-idempotency-job-binding.test.ts` mtime 为 **2026-12-11 05:52**。⇒ 它**是既有在途工作，不是本票引入的**，本票「在既有在途改动之上落笔、不回退不覆盖」的主张**成立**。
- **无法复核的部分**：票前基线 SHA `6a032f49…` **在磁盘上没有任何副本**（我在整个工作区搜索 `materialization-store.ts`，只找到当前的 `31c8c11c…` 与文档根另一棵树的 `138808dd…`），所以「票前 SHA = 6a032f49」这条只能采信回执的自述，**我无法字节级独立验证**。
- **严重性**：低。这是**披露完整性**问题（MAIN 依据它判断差分归属），不是实现缺陷。**建议**：MAIN 要求后续回执把「开工前工作树已有的差分」**逐块列出**（含 `createWithJob`），或在工作树里留一份基线副本以供复核。

### 5.2 P-2（低）`setProxy()` 仍留在公共 API

`MaterializationStore.setProxy()`（`:503-504`）只写 `proxy_json`、**不写 `tool_json`**。生产路径**不用**它（`materialize-service.ts` 走 `setProxyAndTool`），但它仍在公共 API 上，M3 里有 4 处测试直接调用它。

- **不会误绿**：这类行 `tool_json` 为 NULL ⇒ `isComplete()` 为假（`:401`）、`#assertReady()` 会把 `renderer_tool_identity` 列为缺失（`:571` 附近）、而一条已经 `ready_for_adoption` 的旧行会被 `withdrawUnattributedReady()` 撤回为 `attention`。⇒ **fail-closed 保持**。
- **建议**：票面只要求「沿用 proxy_json/tool_json 同一原子 UPDATE」与「兼容旧调用」，删除 `setProxy` 不在授权范围内（白名单只允许改这两个文件，且删除会动既有测试）。故**只记不建议本票改**；后续收口时把 `setProxy` 标为内部/废弃。

### 5.3 P-3（低 / 残余）Windows 原生路径未实跑（已披露）

实现方已如实标注（§6.2 / §9.3）。我补一条它没写的细节：Windows 上 `fs.stat` 的 `dev`/`ino` 可能恒为 0，于是 `fingerprint = dev:ino:size:mtimeMs` 会退化为 **size+mtime**；真正的强度来自**摘要**（逐字节），而摘要路径与 POSIX 相同。因此**不构成缺陷**，但「指纹」在 Windows 上的语义比注释暗示的弱一档。**待 MAIN 在 Windows 上补跑**时，顺带确认 `.exe` 的摘要与指纹。

### 5.4 P-4（低 / 残余）每个物化多两次整文件摘要读取

编码前后各一次**流式 SHA-256**（几十 MB 的 ffmpeg 二进制），加上 4 次 `stat`。这是一笔**新增的每物化 I/O**，套件没有任何时延或预算断言覆盖它（`proxy-renderer.test.ts` 只断言正确性）。在机械盘或网络盘上可能给每个物化增加数百毫秒到数秒。**不阻断本票**（票面明确要求「二进制文件用流式摘要」），但**容量/时延预算**应把这项算进去。

### 5.5 P-5（低 / 残余）端到端未证

新合同测试证的是两块：**解析器**（同路径、同横幅可区分、复核前/后、不可用路径、Windows 分支）与 **store 的写入形态**（同一条 UPDATE、旧行逐字节、半对被拒、畸形被拒、R4 撤回）。它**没有**证「renderer → materialize-service → store → 判据读取」的**整链**：M3 套件里也没有任何用例断言「一次真实渲染出来的代理，其行里带的是判据能绑定的身份对」。

⇒ **一轮真实运行里 proxy leg 是否真的转 BOUND，仍然未证**（这一条与 F4 原生腿同类，属证据缺口，不是缺陷）。判据侧读取端与落盘形态**字段契合**（§2.4）已核，但**契合 ≠ 已发生**。

### 5.6 P-6（记录）M3 运行窗口与并行 lane 的写入重叠

代理票的 M3 套件跑在 **23:35:13–23:40:06**，而原生 lane 在 **23:32:50–23:39:07** 之间写了 `src/host/render/*` 与 `src/host/agent-driven/created-preview-receipts.ts`（并在 `docs/parallel/lane-media/…/prepared-preview-real-*/` 落了真实预览的媒体证据）。**冻结候选三文件在该运行开始前已稳定**（store 23:27:04、测试 23:33:28、renderer 23:34:00，均早于 23:35:13）⇒ **被测字节是冻结候选**，这一点成立；但整树不是单 lane 快照，套件结果应按「并发环境下的绿灯」理解。**不阻断**（并行是本票授权的），仅登记。

---

## 6. 本次复核的边界（逐条保留 NOT_RUN）

| 项 | 状态 |
|---|---|
| 真实生产 Host（`NarralensHost`） | **NOT_RUN**（全部验证为只读读码、纯函数调用与类型检查） |
| H5 轮次 | **NOT_RUN / unauthorized** |
| PLAN / PLAN-FREEZE-POST | **NOT_RUN / unauthorized** |
| Route B | **NOT_RUN / unauthorized** |
| 媒体任务 / 媒体渲染 | **NOT_RUN**（M3 套件结果**只读**引用，未重跑） |
| **整个 M3 套件重跑** | **NOT_RUN**（票面明令禁止；只跑了票面允许的轻量专项合同测试与类型检查） |
| GPU | **NOT_RUN** |
| 下载 / 网络 | **NOT_RUN** |
| Windows 原生执行与原生 `.exe` 摘要/指纹 | **NOT_RUN**（本机为 Linux/WSL，无法实测；已由实现方标注） |
| 原生腿身份 / preview receipt | **NOT_RUN**（并行 lane，本票白名单之外） |
| 提交 / 推送 / `git add` / reset / stash | **NOT_RUN** |
| 429 | 未发生 |

**写入范围**：本复核**只写了文档根的一个文件** —— `docs/process/V2_NL011_PROXY_INDEPENDENT_REVIEW_R1.md`。**实施根零写入**。

---

## 7. 独审结论

**本票通过（PASS）**，仅就「代理产物工具身份」这一件事：

1. **解析一次、同一路径**：`resolveProxyToolIdentity()` 只解析一次并 realpath，**编码**与**取版本**都走这同一个绝对路径；身份是**单次渲染的局部值**，无实例字段缓存；命令名不能带路径，调用方无法指定工具。✅
2. **发布前复核**：指纹（dev:ino:size:mtime）与摘要（流式 SHA-256）各在编码前后读一遍，任一不成立即**不发布身份**；复核严格早于 `#artifacts.put`；**不发布身份 ≠ 不发布代理**（编码与取版本都照跑，代理照旧落盘）。✅
3. **无 shell、固定参数、媒体行为未退化**：`execFile` 无 shell、参数为数组；Windows 只认 `.COM`/`.EXE`、排除 `.BAT`/`.CMD`；argv token 序列与 HEAD **完全一致**；子进程 env（PATH + `LANG:"C"`）、timeout/maxBuffer/windowsHide/signal、stdin 关闭、`ffprobe` 职责、`lineageDigest` **全部未变**。✅
4. **历史数据兼容 / 原子 SQLite 更新 / H5 reader 字段契合**：成对字段或全无；单缺、畸形路径、非小写 64 位十六进制一律拒且**整条不写**；旧调用落盘**逐字节不变**、读回**不回写**；无回填路径，旧 ready 行仍被 R4 撤回为 `attention`（既有 M3 用例同时通过）；判据侧读取端与落盘形态**字段逐项对得上**。✅
5. **Windows 未实跑边界**：如实标注，未含糊带过。✅
6. **回执准确性**：隔离 M3 夹具 Host、临时媒体编码、**逐文件**用例数与耗时、临时写入与生产路径无写入的证据 —— **全部可证且与日志逐格一致**；我复测 `var/` 今天为空、13 条合同用例全绿、`tsc --noEmit` exit 0。✅
7. **不签**：NL-011 readiness、H5、任何阶段放行；**原生腿身份**仍 OPEN（另一 lane，且真实验收未做）；**一轮真实运行里 proxy leg 转 BOUND 仍未证**（§5.5）。整轮被阻断的现状**不因本票改变**：原生腿仍 OPEN（preview 收据仍无 `renderer_identity`），判据仍 fail-closed。

---

### 附：证据出处（便于 MAIN 抽查）

| 结论 | 出处 |
|---|---|
| 三个冻结候选 + 回执 SHA 逐位一致 | `sha256sum`（命令 #1） |
| 判据 R2 三个冻结件未被本票触碰 | `sha256sum`：`98c108e7…` / `f59f3f4f…` / `87929300…` |
| 解析一次 / 同路径 / 局部值 | `proxy-renderer.ts:52`（`FFMPEG_COMMAND`）、`:274`（局部量）、`:553-556`（拒绝路径）、`:672-712`（`resolveProxyToolIdentity`）、`:685/696/700` |
| 复核早于 `#artifacts.put` | `proxy-renderer.ts:283-303`（try 内完成身份）、**`:311`**（`put`） |
| 指纹与摘要各读两遍、流式摘要 | `proxy-renderer.ts:601-616`（digest）、`:626-634`（fingerprint）、`:702-711`（复核与判定） |
| 不发布身份 ≠ 不发布代理 | `proxy-renderer.ts:355-368`；用例 4/5 断言 `calls` 长度 2 |
| 无 shell / 固定参数 / env 未变 | `proxy-renderer.ts:311-320`（扩展名表）、`:637-653`（`execTool`）、`:381-383`（env）、argv token diff（命令 #7） |
| ffprobe 与 lineageDigest 未变 | diff 中无 ffprobe 行；`lineageDigest` 与 HEAD 逐字节相同（命令 #7） |
| 原子 UPDATE / 成对规则 / 旧行兼容 | `materialization-store.ts:76-96`（`readBinaryPair`）、`:217-224`（ALTER）、`:401/431/449/462-469`（完成与撤回）、`:503-530`（`setProxy` / `setProxyAndTool`） |
| H5 reader 字段契合 | driver `:1313-1326` ↔ store `:514-524` |
| 13 条合同用例 | `tests/wave2/m3/nl011-proxy-identity.contract.test.ts:146-514`；我的复跑 13/13（命令 #3） |
| M3 逐文件结果与回执一致 | `/tmp/nl011_m3_run.log`（只读，命令 #6） |
| 夹具写集在临时目录 | `tests/wave2/m3/materialize-routes.test.ts:116/127-130`、`materialize-service.test.ts:76` |
| 生产根 `var/` 未被写 | `find var -newermt "2026-12-13" -type f` 为空（命令 #5） |
| 本机 ffmpeg 与 fixture 在盘 | `/usr/bin/ffmpeg` → 6.1.1-3ubuntu5；`fixtures/d1-30s/assets/generated/visual-10s.mp4`、`visual-alt-10s.mp4` |
| 并行 lane 写入归属 | 各文件 mtime（`render/*` 23:32–23:35、`created-preview-receipts.ts` 23:34、媒体证据 23:39） |
