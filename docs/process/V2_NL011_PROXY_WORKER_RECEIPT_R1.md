# NL-011 · 代理产物工具身份实施 · 工作者回执 R1

任务：`task_3d176cc9225c`（dispatch `ctx_118e66dbee7c`）· 2026-12-13 · ClaudeCode 唯一写入者。
授权票：`docs/process/V2_NL011_PROXY_PROVENANCE_RELEASE_R1.md`（2026-12-13）。
实施稿：`docs/process/V2_NL011_PROXY_PROVENANCE_TICKET_DRAFT.md`。
实施根：`C:\workSpace\videoWorkLine\Narralens-agents\main-integration`。
文档根：`C:\workSpace\videoWorkLine\Narralens`。

**状态：实现候选已交付，不是验收结论。** 本件不签任何阶段 PASS、不自签独立外审、
不代签人验。判据 R2 冻结独审与本票并行、写入范围分离；本票**没有**触碰
`tests/wave2/m3/nl011-v2-renderer-identity-verdict.contract.test.ts` 及其判据模块。

---

## 0. 一句话结论

代理渲染器现在**先解析一次 ffmpeg 的真实绝对路径**，把**编码**与**取版本**都钉在这一个路径上，
在产物发布前**复核同一文件的指纹与摘要**，并把 `binary_path` / `binary_sha256`
**成对**写进既有 `tool_json`（与 `proxy_json` 同一条 UPDATE）。
**版本横幅不再是身份**：同横幅的两个二进制仍然可区分。
**替换或无法再核时只"不发布身份"，代理照旧发布**，因此那一行的身份对缺失、H5 保持 OPEN。

---

## 1. 开工前的基线核对（授权票要求的"两个源 SHA"）

| 项 | 票内声明 | 开工前实测 | 结论 |
| --- | --- | --- | --- |
| 实施根 HEAD | `fe665c32c491d2acc526fa4f05d334e58e436841` | `fe665c32c491d2acc526fa4f05d334e58e436841` | ✅ 一致 |
| 分支 | — | `agent-driven/main-a-integration` | 记录在案 |
| `src/host/materialize/proxy-renderer.ts` | `a2fbcd84fe2c7456eb23102f9b888f8a7afd71e2e54e47a2fd52405dcd980a10` | `a2fbcd84fe2c7456eb23102f9b888f8a7afd71e2e54e47a2fd52405dcd980a10` | ✅ 一致 |
| `src/host/materialize/materialization-store.ts` | `6a032f49c8387760eabd69e0c32758c7d1a262211dbe80466252311f118e8a32` | `6a032f49c8387760eabd69e0c32758c7d1a262211dbe80466252311f118e8a32` | ✅ 一致 |
| `tests/wave2/m3/nl011-proxy-identity.contract.test.ts` | 须不存在 | 不存在 | ✅ 满足 |
| `docs/process/V2_NL011_PROXY_WORKER_RECEIPT_R1.md` | 新回执 | 不存在 | ✅ 满足 |

**一处必须写明的基线事实**：本工作树的 `materialization-store.ts` 在 HEAD
（`d26125a1dac6a8d7df7e23135bf8ddff80ee90529221abfc77a8ed51091e2113`）之上**已有一处未提交的
在途改动**（R4 的 `withdrawUnattributedReady` 与 `resumeOrReset` 撤回逻辑）。
票内声明的 `6a032f49…` 是**工作树**状态，**不是** HEAD 的 blob。
本票在这份在途改动**之上**落笔，**没有**回退、覆盖或重写它，
也**没有**动 `git`（无 reset / stash / add / commit / push）。
`proxy-renderer.ts` 的票内 SHA 则与 HEAD 的 blob 相同。

---

## 2. 写入范围（白名单四项）

| # | 文件 | 动作 | 票前 SHA | 票后 SHA |
| --- | --- | --- | --- | --- |
| 1 | `src/host/materialize/proxy-renderer.ts` | 改 | `a2fbcd84fe2c7456eb23102f9b888f8a7afd71e2e54e47a2fd52405dcd980a10` | `3b4f0268aca3c2e4ae0f7fdc0c5e7a98c8b479710a800ec4e0704cda402e9037` |
| 2 | `src/host/materialize/materialization-store.ts` | 改 | `6a032f49c8387760eabd69e0c32758c7d1a262211dbe80466252311f118e8a32` | `31c8c11c1ba863d72c43c89033ae195b4ff989db5926af5a1381a47fefebc282` |
| 3 | `tests/wave2/m3/nl011-proxy-identity.contract.test.ts` | 新建 | — | `0a1c2ecb1184146a23272d31316d562ab8976429a4eb8225ea5a7d3f23b734b4` |
| 4 | `docs/process/V2_NL011_PROXY_WORKER_RECEIPT_R1.md`（文档根） | 新建 | — | 见 §10（本件不能内含自身哈希） |

**白名单外一律未改**：
`materialize-service.ts`（既有传递点保持原样）、`src/contracts/**`（公共 DTO 不在本票）、
判据模块 `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts`、
判据冻结测试 `tests/wave2/m3/nl011-v2-renderer-identity-verdict.contract.test.ts`、
以及工作树里所有既有的在途改动。

---

## 3. 三处接缝：MAIN 复核确认的接缝，逐处对照

MAIN 指认的三处接缝与本票的落点：

| 接缝 | 票前 | 票后 |
| --- | --- | --- |
| **① `#runFixed`** —— 实际启动编码进程 | `execFile("ffmpeg", [...args], …)`，**相对命令名** | `execFile(<解析出的绝对路径>, [...args], …)`；参数、验证、`timeout`/`maxBuffer`/`windowsHide`/`env`/abort signal **一律不动** |
| **② `#ffmpegVersion`** —— 从 PATH 单独启动 | `run("ffmpeg", ["-version"], …)`，**另一次 PATH 查找** | `run(<同一个绝对路径>, ["-version"], …)`；**横幅解析式、超时、`maxBuffer` 不动** |
| **③ `materialize-service.ts`** —— 把完整 `rendered.tool` 交给 `setProxyAndTool` | `setProxyAndTool(id, proxy, rendered.tool)` | **一字未改**（该文件不在白名单内）。`rendered.tool` 的类型在 `proxy-renderer.ts` 内扩展，传递点自然带上新字段，**无需重做接线** |

**身份是"单次渲染局部值"**：`resolveProxyToolIdentity(...)` 的返回值是
`#renderWithinSlot` 里的一个 `let` 局部量，**没有**任何实例字段缓存本轮身份。
`ProxyRenderer` 只多了一个**无状态**的机器接缝 `#tool`（`ProxyToolHost`），
它不持有任何一次渲染的身份。同一实例跨项目并发时，A 项目的渲染不会替 B 项目作答。

---

## 4. 身份的生命周期（顺序即是契约）

```
resolve("ffmpeg") ──► realpath ──► 绝对路径
        │
        ├─ digest(路径)      ← 二进制摘要（流式，不整块读进内存）
        ├─ fingerprint(路径)  ← 文件身份（dev:ino:size:mtime）
        │
        ├─ ENCODE            ← 用【这个绝对路径】启动编码进程
        ├─ VERSION           ← 用【同一个绝对路径】读横幅
        │
        └─ 复核（在 artifacts.put 之前）
              fingerprint(路径) 与 fingerprintBefore 比
              digest(路径)      与 digestBefore 比
              两项都成立 ──► binary_sha256 = digestBefore
              任一不成立／读不到 ──► binary_sha256 = null（不发布身份）
```

- **复核位于 `#artifacts.put` 之前**：`resolveProxyToolIdentity(...)` 在
  `#renderWithinSlot` 内、`this.#artifacts.put(bytes, "mp4")` 之前整体完成，
  代理字节发布之前身份已经复核过。
- **流式摘要**：`createReadStream` + `createHash("sha256")`。ffmpeg 二进制是几十 MB，
  整块读进 Host 堆里只为了算一个哈希是没有理由的。
- **文件身份与摘要是两件事**：指纹说"还是那个文件"，摘要说"还是那些字节"。
  两者都在复核时**重新读一遍**，任一不成立就不发布身份。
- **不可接收调用方指定的工具路径**：`FFMPEG_COMMAND` 是常量 `"ffmpeg"`，
  解析器**拒绝**任何含 `/` 或 `\` 的命令名，所以没有路径能从请求侧进来。

---

## 5. 「不发布身份」与「不发布代理」的区分（MAIN 中间复核第 2 点）

MAIN 要求：替换或无法再核时**允许继续旧代理行为**，但只能保持身份对缺失、H5 保持 OPEN；
并且**测试名称与回执必须把"不发布身份"和"不发布代理"分开写**。

本票的实现与命名都按这个区分：

| 情形 | 代理（proxy bytes / `proxy_json` / `lineage`） | 身份对（`binary_path` + `binary_sha256`） | 判据读到的状态 |
| --- | --- | --- | --- |
| 二进制被替换（指纹或摘要变了） | **照旧发布**（渲染成功，代理正常落盘） | **不发布**：两个字段都不写 | proxy leg **OPEN**（"exact binary path/digest is not recorded"） |
| 二进制读不到了（文件消失、无法复核） | **照旧发布** | **不发布** | proxy leg **OPEN** |
| 版本横幅读不出来 | **照旧发布** | 路径与摘要**照常发布**，`version` 记为 `"unknown"` | proxy leg **REFUSED**（"unknown version"） |
| 工具根本不在 PATH / 不可执行 | 不发布（渲染失败） | — | 既有可恢复媒体工具错误路径（503 `MEDIA_TOOL_UNAVAILABLE`） |

**测试名称按这个区分写**（不是含糊的"publishes nothing"）：

- `publishes NO IDENTITY when the binary changed under the render — the proxy itself is still published`
- `publishes NO IDENTITY when the file cannot be confirmed afterwards — the proxy itself is still published`

两条用例都断言 `calls` 长度为 2（编码与取版本**都跑了**），
即**渲染没有因为身份存疑而被放弃**。

---

## 6. Windows 范围（MAIN 中间复核第 1 点）

MAIN 要求：Windows 的解析**只接受 `execFile` 无 shell 能运行的二进制，不要选 .BAT/.CMD**，
并说明 Windows 未实跑范围。

### 6.1 已修：`.BAT` / `.CMD` 被排除

初版实现把 `.COM/.EXE/.BAT/.CMD` 一并列为候选，**这是错的**，已改：

```ts
/**
 * The extensions Windows will actually run.
 *
 * Only real executables are listed. `.BAT` and `.CMD` are deliberately ABSENT: a batch
 * file is a script for the command interpreter, so running one means a shell ran it —
 * and this renderer runs ffmpeg through `execFile` with no shell, so that nothing a
 * caller controls can become shell syntax. Selecting a batch file would hand that
 * guarantee away for the sake of a file that only looked like an executable.
 */
const WINDOWS_EXECUTABLE_EXTENSIONS: readonly string[] = [".COM", ".EXE"];
```

理由：`.bat` / `.cmd` 是给命令解释器用的脚本，运行它就是**让 shell 参与了执行**，
而本渲染器的固定 argv 承诺正是"没有 shell、没有任何调用方可控的东西能变成 shell 语法"。
为"一个看起来像可执行文件的文件"放弃这条保证不划算。

两种拼写都试（`.EXE` 与 `.exe`），因为 Windows 文件系统大小写不敏感，
解析不应取决于文件恰好怎么命名。

### 6.2 覆盖到的与没覆盖到的

| 项 | 状态 |
| --- | --- |
| Windows **解析规则**（只认 `.COM`/`.EXE`、不认 `.BAT`/`.CMD`、原生绝对路径、大小写两种拼写） | **已覆盖** —— 用例 `on Windows it takes a native executable and NOT a batch file, and refuses a PATH that holds only one` 以 `platform: "win32"` 驱动解析器：同目录里同时放 `ffmpeg.exe` 与 `ffmpeg.cmd`，断言**取 `.exe` 不取 `.cmd`**；只放 `.cmd` 的目录断言**解析不到任何东西**（503 `MEDIA_TOOL_UNAVAILABLE`） |
| Windows **原生执行**（真 `.exe` 被 `execFile` 无 shell 启动、真 `.exe` 的摘要与指纹） | **未实跑**。本机是 Linux/WSL，用例里的"`.exe`"是一个 POSIX 脚本替身，用来走解析分支；**Windows 上 `.exe` 的原生执行路径本票没有实测** |
| POSIX 的**可执行权限位检查**（`X_OK`） | **已覆盖并实跑**（本机为 POSIX）：不可执行的同名文件不会被选中 |

**无法实测的平台在此登记**：Windows 原生执行与原生 `.exe` 摘要/指纹，**待 MAIN 在 Windows 上补跑**。
这不是缺陷，是本机不具备该平台；回执按要求把它标出来而不是含糊带过。

---

## 7. 落盘：成对字段、原子写入、旧行兼容

### 7.1 成对规则（`materialization-store.ts`）

```ts
const path   = tool.binary_path   ?? null;
const digest = tool.binary_sha256 ?? null;
if (path === null && digest === null) return undefined;          // 旧形态：两字段均缺失
if (path === null || digest === null) throw …BINARY_PAIR…;        // 单项缺失：拒绝
if (!isAbsoluteBinaryPath(path))          throw …BINARY_PATH…;   // 畸形路径：拒绝
if (!/^[a-f0-9]{64}$/.test(digest))       throw …BINARY_SHA256…; // 畸形摘要：拒绝
```

- **绝对路径判据与判据模块同一条规则**：`/` 开头、`\\` 开头、`X:\` 或 `X:/` 开头
  （`nl011-v2-materialize-host-verdicts.ts` 的 `isAbsolutePath`）。本 store 接受的行，
  就是判据能绑定的那一行。UNC 形态也接受。
- **摘要必须是小写 64 位十六进制**：与判据的 `RENDERER_HASH = /^[a-f0-9]{64}$/` 一致，
  大写摘要被拒（否则行里会躺着一个判据读不出来的值）。

### 7.2 原子性

`proxy_json` 与 `tool_json` 仍然由**同一条 UPDATE** 写入（未改语句形状）：

```sql
UPDATE materialization SET proxy_json=?, tool_json=?, updated_at=?
 WHERE materialization_id=? AND state IN ('queued','running','validating')
```

**身份对被拒时整条写入都不发生**：判据校验在 UPDATE 之前，因此
"代理写了、身份没写"这种半行状态不可能出现。用例
`refuses a pair that is only half there, and writes nothing at all` 断言
被拒后 `proxy_json` 与 `tool_json` **都还是 NULL**。

### 7.3 旧行兼容

- **旧调用**（只有三个字段）照旧接受，落盘的 `tool_json` **逐字节就是原来那个三字段形态**
  （`{profile_id, version, argv_is_fixed}`），不会多出 `null` 键。
  用例 `keeps a legacy row exactly as it was: three fields, no binary, and no write-back`
  断言键数为 3，且**读回不回写**。
- **历史记录**（既有无字段行）**不回写**：本票没有任何回填路径，
  当前 Host 的二进制不是"某个更早的代理是由谁做的"的证据。
  这些行被读回时身份对仍缺失 ⇒ 判据的 proxy leg 仍是 **OPEN**。
- **R4 的撤回行为原样保留**：无 `tool_json` 的旧 ready 行仍走
  `withdrawUnattributedReady` → `attention` + `RENDERER_TOOL_IDENTITY_UNAVAILABLE`。
  用例 `still withdraws a ready row that has no tool identity at all` 直接覆盖这条。

### 7.4 不变的口径

| 项 | 状态 |
| --- | --- |
| `lineageDigest(entries, tool)` | **未改**：它只取 `profile_id` 与 `version`，新字段不进摘要 ⇒ 已冻结的血缘向量不受影响 |
| `ffprobe` | **未改**：仍以相对名 `ffprobe` 调用，职责仍是输入/输出验证，**不能赋予 ffmpeg 身份**；参数、验证与资源上限原样 |
| 公共 DTO | **未改**：`tool_json` 不在 `wave2-types.ts` 的公开视图里 |
| `materialize-service.ts` | **未改**：既有传递点保持 |

---

## 8. 自验

### 8.1 命令、退出码、用例数

| # | 命令 | 退出码 | 结果 |
| --- | --- | ---: | --- |
| 1 | `node_modules/.bin/tsc --noEmit` | **0** | 全仓类型检查通过（含 `strict` / `exactOptionalPropertyTypes` / `noUncheckedIndexedAccess`） |
| 2 | `node_modules/.bin/vitest run --config vitest.config.ts tests/wave2/m3/nl011-proxy-identity.contract.test.ts` | **0** | **13 个用例全部通过** |
| 3 | `node_modules/.bin/vitest run --config vitest.config.ts tests/wave2/m3`（默认定向套件） | **0** | **243 / 243（14/14 文件），292.89 s**；逐文件明细见 §8.3 |

**定向测试的实际路径**（MAIN 复核第 3 点要求）：

- 实现根：`/mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration`
- 新合同测试：`/mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration/tests/wave2/m3/nl011-proxy-identity.contract.test.ts`
- 实现：`…/src/host/materialize/proxy-renderer.ts`、`…/src/host/materialize/materialization-store.ts`
- 判据冻结测试（**只读复核，未改**）：`…/tests/wave2/m3/nl011-v2-renderer-identity-verdict.contract.test.ts`
- 判据模块（**只读复核，未改**）：`…/docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts`
- 回执（本件）：`/mnt/c/workSpace/videoWorkLine/Narralens/docs/process/V2_NL011_PROXY_WORKER_RECEIPT_R1.md`

### 8.2 新合同测试的 13 个用例

| # | 用例 | 证明了什么 |
| ---: | --- | --- |
| 1 | resolves the command name once and drives the encode AND the version query through that one absolute path | 解析一次；**编码与取版本两次调用的 file 完全相同**；两次摘要与两次指纹都读的是**同一个绝对路径**，且前后值相同 |
| 2 | two binaries that print the SAME banner stay distinguishable | 同横幅下**路径不同、摘要不同**；横幅相同这一事实被显式断言 |
| 3 | records the digest of the BINARY, not a digest of its banner | 记录的是二进制摘要，**不是横幅的摘要** |
| 4 | publishes NO IDENTITY when the binary changed under the render — the proxy itself is still published | 复核读到**同一路径**但**摘要变了**（指纹也变了）⇒ 不发布身份；**代理照旧发布**（两次调用都跑了） |
| 5 | publishes NO IDENTITY when the file cannot be confirmed afterwards — the proxy itself is still published | 文件被删 ⇒ 复核读不到 ⇒ 不发布身份；**代理照旧发布** |
| 6 | on Windows it takes a native executable and NOT a batch file, and refuses a PATH that holds only one | Windows 分支**取 `.exe` 不取 `.cmd`**；只有 `.cmd` 的 PATH **解析不到东西** |
| 7 | refuses a tool that is not on the PATH, through the recoverable media-tool path | 工具不可用走**既有可恢复媒体工具错误路径**（503 `MEDIA_TOOL_UNAVAILABLE`） |
| 8 | writes the proxy and the identity by one statement, so neither can land without the other | 同一条 UPDATE 写入两者，落盘形态正确 |
| 9 | keeps a legacy row exactly as it was: three fields, no binary, and no write-back | 旧形态**逐字节不变**（3 个键）、**读回不回写** |
| 10 | refuses a pair that is only half there, and writes nothing at all | 单项缺失被拒，且**代理与身份都没写** |
| 11 | refuses a malformed half: a command name is not a path, and a digest is 64 lower-case hex | 相对命令名被拒；非 64 位小写十六进制（含大写）被拒 |
| 12 | accepts the absolute path shapes the round's criterion accepts | `/…`、`C:\…`、`D:/…` 三种绝对形态被接受 |
| 13 | still withdraws a ready row that has no tool identity at all | **R4 撤回行为未变**：无 `tool_json` 的 ready 行 → `attention` + `RENDERER_TOOL_IDENTITY_UNAVAILABLE` |

用例 1、4、5 都额外断言了**复核读的是同一个绝对路径**（`digests` / `fingerprints` 的 path 列表），
这正是 MAIN 复核第 3 点要的"同路径前后指纹、摘要"。

### 8.3 默认定向套件（`tests/wave2/m3`）

**实测：exit 0，14 个测试文件 / 243 个用例全部通过，292.89 s。**

| 测试文件 | 用例数 | 耗时 |
| --- | ---: | ---: |
| `tests/wave2/m3/nl011-v2-renderer-identity-verdict.contract.test.ts`（判据冻结件，**只读复核**） | 37 | 7 ms |
| `tests/wave2/m3/native-plan.test.ts` | 18 | 23 ms |
| `tests/wave2/m3/derived-artifact-store.test.ts` | 13 | 185 ms |
| `tests/wave2/m3/binding-service.test.ts` | 22 | 448 ms |
| `tests/wave2/m3/nl011-proxy-identity.contract.test.ts`（**本票新建**） | **13** | 526 ms |
| `tests/wave2/m3/materialization-store.test.ts` | 19 | 2 300 ms |
| `tests/wave2/m3/lease-and-recovery.test.ts` | 17 | 2 398 ms |
| `tests/wave2/m3/drain-liveness.test.ts` | 18 | 4 132 ms |
| `tests/wave2/m3/materialize-idempotency-job-binding.test.ts` | 9 | 1 110 ms |
| `tests/wave2/m3/tool-provenance-reopen.test.ts` | 1 | 812 ms |
| `tests/wave2/m3/lineage-and-limits.test.ts` | 12 | 15 615 ms |
| `tests/wave2/m3/proxy-renderer.test.ts` | 21 | 23 357 ms |
| `tests/wave2/m3/materialize-service.test.ts` | 30 | 60 388 ms |
| `tests/wave2/m3/materialize-routes.test.ts` | 13 | 73 382 ms |
| **合计** | **243（14/14 文件通过）** | **292.89 s** |

**判据冻结件 37 个用例全绿**：本票的写入**没有**破坏 R2 判据（该文件与其判据模块本票**未改**）。

---

## 9. 实测记录与 NOT_RUN

### 9.1 执行口径（按 MAIN 中间复核更正后重述）

上一稿把"M3 套件跑了 ffmpeg"写得含糊，容易被读成"跑了媒体作业"。**准确的口径是：**

| 跑的 | 没跑的 |
| --- | --- |
| **测试夹具 Host**：M3 套件在**进程内**起一个夹具 Host，监听**临时端口**（`host.listen(0)`），数据库、迁移、派生产物、提案与比较**全部落在每个用例自己的 `mkdtemp` 临时目录**下 | **生产 Host 没有跑**。本票没有启动过任何生产 Host 实例，也没有连过生产运行根 |
| **夹具用 ffmpeg**：`proxy-renderer.test.ts` 用**本机已装的 ffmpeg**（`/usr/bin/ffmpeg` 6.1.1）对**已在盘的既有 fixture**（`fixtures/d1-30s/assets/generated/visual-10s.mp4`、`visual-alt-10s.mp4`）做**临时目录里的抛弃式代理编码**，并用 ffprobe 复核产出的帧 | **没有下载**任何东西；**没有登记资产**、没有交付物、没有生产状态写入 |
| **夹具里的工程 / Job / 重启行为**：`materialize-routes.test.ts` 与 `materialize-service.test.ts` 会建工程、起 Job、并模拟"第二个 Host 接管同一个数据库"的重启行为 | 这些都是**套件自己的夹具行为**，不是生产链路的作业；**H5 轮次、PLAN、Route B 都没有跑** |

**fixture 写集的核实**（MAIN 复核第 2 点要求"核实 fixture 写集是否在临时目录"）：

- 夹具 Host 的根目录由 `mkdtemp(join(tmpdir(), "narralens-m33-http-"))` /
  `mkdtemp(join(tmpdir(), "narralens-m33-"))` 产生；
- 它的 `migrationsRoot` / `dbPath` / `derivedRoot` / `proposals` / `proposal-comparisons`
  **逐项都挂在该临时目录下**（见 `materialize-routes.test.ts` 的 `startOn`）；
- 套件代码里明确写着默认根是仓库的 `var/`，**而本套件必须不写它**，所以显式改指临时目录；
- 实测复核：`find var -newermt "2026-12-13" -type f` **为空** ⇒ 仓库的 `var/` 今天**没有被写过**；
- `git status --porcelain` 里本票新增的文件**只有**
  `tests/wave2/m3/nl011-proxy-identity.contract.test.ts` 一个。

### 9.2 实测

| 命令 | 退出码 | 用例数 | 日志 |
| --- | ---: | ---: | --- |
| `node_modules/.bin/tsc --noEmit` | **0** | — | — |
| `node_modules/.bin/vitest run --config vitest.config.ts tests/wave2/m3/nl011-proxy-identity.contract.test.ts` | **0** | **13 / 13** | — |
| `node_modules/.bin/vitest run --config vitest.config.ts tests/wave2/m3` | **0** | **243 / 243（14/14 文件）**，292.89 s | `/tmp/nl011_m3_run.log`（本机临时目录，**不入仓**） |

逐文件明细见 §8.3。**此后不再启动任何测试宽集。**

### 9.3 NOT_RUN

- **生产 Host / H5 轮次 / PLAN / Route B / GPU**：本票未运行。
- **生产媒体作业**：未运行。M3 套件里的 ffmpeg 编码是**套件夹具**在临时目录里的抛弃式编码，
  不入队、不建生产 Job、不产出交付物、不写生产状态。
- **Windows 原生执行路径**：真 `.exe` 被 `execFile` 无 shell 启动、真 `.exe` 的摘要与指纹，
  本机（Linux/WSL）**无法实测**；§6.2 已标注，待 MAIN 在 Windows 上补跑。
- **判据侧接线**：判据读取同行记录的**读取端**不在本票范围
  （"判据读取同行记录，无需重做接线"）；本票只保证**写进去的形态**是判据能绑定的形态。
- **原生身份与 preview receipt**：属后续票。
- **提交与推送**：未提交、未推送、未 `git add`、未 `reset`/`stash`；用户既有在途改动原样保留。

---

## 10. 交付路径与 SHA

| 交付物 | 路径 |
| --- | --- |
| 实现（改） | `C:\workSpace\videoWorkLine\Narralens-agents\main-integration\src\host\materialize\proxy-renderer.ts` |
| 实现（改） | `C:\workSpace\videoWorkLine\Narralens-agents\main-integration\src\host\materialize\materialization-store.ts` |
| 合同测试（新） | `C:\workSpace\videoWorkLine\Narralens-agents\main-integration\tests\wave2\m3\nl011-proxy-identity.contract.test.ts` |
| 本回执（新） | `C:\workSpace\videoWorkLine\Narralens\docs\process\V2_NL011_PROXY_WORKER_RECEIPT_R1.md` |

源码与测试的 SHA-256 见 §2。本回执自身的 SHA-256 由交付方在写毕后单独给出
（文件不能内含自身哈希）。

---

## 11. 待 MAIN / 未决

1. **独立复核**：本票是实现方自测，**不构成**独立外审。判据 R2 冻结独审与本票并行、
   写入范围分离；该复核须由**未参与本实现**的上下文做。
2. **Windows 原生路径补跑**：见 §6.2 与 §9.3（真 `.exe` 的原生执行、摘要与指纹）。
3. **判据侧读取端**：把 `tool_json` 里的 `binary_path` / `binary_sha256` 读进
   `ProxyRendererIdentityFacts` 的那一步不在本票（"判据读取同行记录，无需重做接线"）。
4. **原生身份与 preview receipt**：属后续票，本票未触及。
5. **既有在途改动的归属**：`materialization-store.ts` 上的 R4 撤回逻辑是本票开工前
   就存在的未提交改动，本票在它之上落笔并原样保留；该改动的独立复核不由本件承担。
