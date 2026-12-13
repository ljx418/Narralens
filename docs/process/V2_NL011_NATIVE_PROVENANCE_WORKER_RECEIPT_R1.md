# V2 NL-011 原生预览工具身份 worker 回执 R1

日期：2026-12-13（Asia/Shanghai）
作者：ClaudeCode worker（Orca Task `task_b956be1a5e75` / Dispatch `ctx_df97ed45d3d8`）
对象票：`docs/process/V2_NL011_NATIVE_PROVENANCE_RELEASE_R1.md`（MAIN ReleaseAssignment）与 `docs/process/V2_NL011_NATIVE_PROVENANCE_TICKET_DRAFT.md`（七文件冻结基线、测试与回执白名单）
实施根：`C:\workSpace\videoWorkLine\Narralens-agents\main-integration`
结论：**原生路径的 renderer 身份生产与传递已落地，纯判据与定向测试通过。NL-011 readiness 仍 `NOT_READY / NOT_PASS`，H5 仍 `NO-GO / NOT_RUN / unauthorized`；本回执不签 readiness、不签 H5、不自行放行。**

---

## 0. 摘要

- **开工闸门全部一致**：实施根 HEAD `fe665c32…`、七文件基线 SHA 逐位相同（§1）。
- **身份在启动边界被捕获**：进程策略在**调用之前**读取候选（绝对路径 + 文件身份 + 真实 SHA），**只在启动真正成功时登记**；收尾时**重新真读**该文件，比对身份与摘要，任一不符即**不登记该类**。不使用安装目录、PATH 探测、版本横幅或 checkpoint 缓存键。
- **按 MAIN 中间复核的四点已全部改正**：见 §3。
- **收据侧是只读合同校验**：身份缺失 = 兼容（旧收据、测试替身继续可读）；身份齐了但非法、重复、跨产物或未被摘要覆盖 = **一律拒绝**。身份进入 canonical receipt digest，因此**加不上去也拿不走**。
- **一个必须由 MAIN 处理的受影响冻结字节**：本票改动的两个文件落在 v2 source identity 的覆盖集内，`V2_SOURCE_IDENTITY_DIGEST` 随之改变，**该常量在白名单之外**（§7 给出精确新旧值与改法）。
- **平台边界**：原生实现目前是 **POSIX**；**Windows 入口经 WSL** 才会走到它；**Windows 原生**路径不存在、也不会产出身份（§4）。
- 未启动真实 Host、未渲染、未跑 PLAN/H5/Route B、未下载、未用 GPU、未提交或推送（§9）。

---

## 1. 开工闸门（MAIN 票：开工核七文件 SHA）

| 文件 | 票面基线 SHA-256 | 开工实测 | 一致 |
|---|---|---|---|
| `src/host/render/openfilm-render-worker.mjs` | `3e184e644bacab6f06fbb6307a1ce6cd87e4b6f70a9d631fa79792123b94cfa7` | 同 | ✅ |
| `src/host/render/media-process-policy.mjs` | `3d448ff79c497ee5e123f6931c554a716bc033088e05e701e1de42e48ae995bc` | 同 | ✅ |
| `src/host/render/native-renderer.ts` | `aa870b92a3c4836f570487f9af4c0f63dda620d2429aeee819e68b60ccb4d141` | 同 | ✅ |
| `src/host/render/openfilm-render-pin.json` | `6ef0672991fc3879ac592090ebc203bb6c513a894c2da4e2aa5c2c88ffd07372` | 同 | ✅ |
| `src/host/render/preview-prepared-source.ts` | `98e61698daa0072faab03b7674bc3311fd55de18fda89365856ed77fe9de2fa4` | 同 | ✅ |
| `src/contracts/prepared-preview.ts` | `7da67257dd016fa4aeff34ca418642467ec0a999b91d518eda0a507ebed8c6c0` | 同 | ✅ |
| `src/host/agent-driven/created-preview-receipts.ts` | `bf51dbab3b6ef6a6ae6114b79ca88d7456c51a8540b304f3868972923b5313d7` | 同 | ✅ |

实施根 HEAD `fe665c32c491d2acc526fa4f05d334e58e436841` ✅。开工时实施根 dirty 条目 469（含代理路径由另一派发产生的既有改动）。

---

## 2. 实现了什么（按草案四条）

### 2.1 第 1 条 · 进程策略捕获实际启动的工具

`src/host/render/media-process-policy.mjs`：

- **调用前捕获候选**：把命令解析成绝对路径（裸命令按**该次启动自己的** PATH 与 cwd 解析），读出文件的身份（dev/ino/size/mtimeNs/ctimeNs）与**真实 SHA-256**（直接读文件字节）。
- **只在成功启动时登记**：`spawn`/`execFile` 在 `'spawn'` 事件时登记；`spawnSync` 在没有 `error` 时登记。**启动失败的不是工具。**
- **只有受观测的媒体工具被改变解析**：被识别的三类（`chromium` / `ffmpeg` / `ffprobe`）的裸命令会以解析出的绝对路径启动，**记录的路径就是启动的路径**；**其它命令一字不改地照旧启动**。
- **收尾真重读**：收尾时**重新读该文件**，身份与摘要都必须与启动前一致，任一不符 → **该类不出现**（不是错误身份，是没有身份）。
- **同类冲突不择一**：同一类若是两个不同文件（路径或摘要不同）→ **整类不出现**。同一文件重复启动 → 归为**一个**身份。
- **不推断**：安装树、PATH 探测、版本横幅都不作为身份来源；识别不到就是识别不到。
- **未放宽任何控制**：`localMediaArgs` 的 argv 策略、`detached:false` 的进程组约束、本地协议白名单逐字未动。

### 2.2 第 2 条 · Worker 传回工具列表，Renderer 校验并暴露

- `openfilm-render-worker.mjs`：在**现有的最终响应点**（普通路径与 checkpoint 路径汇合处）附带 `tools`。checkpoint 的 `identity.runtime`（`nativeRuntimeIdentity`）**仍只是缓存键**，没有被当作证明，也没有新增任何持久化缓存状态。
- `native-renderer.ts`：`NativeRenderResult` 新增**可选** `renderer_identity`；`parseNativeRenderTools()` 是纯函数，**整份列表要么全对要么全拒**；暴露发生在 `requireSuccessfulRendererExit(exited)` **之后**（既有进程退出验证之后）。**全缓存命中**时没有浏览器启动 → 列表里没有 chromium → 不是完整身份。

### 2.3 第 3 条 · 预览服务绑定到自己的产物，收据只读校验

- `preview-prepared-source.ts`：保留同一次调用结果，把渲染返回的工具身份**绑定到现有 `preview` part 的 SHA**，生成可选 `renderer_identity: {artifact_sha256, tools:[{tool, binary_path, binary_sha256}]}`；该字段进入 receipt content，因而**进入 canonical receipt digest**。
- `src/contracts/prepared-preview.ts`：**只读合同校验** `preparedPreviewRendererIdentityState()` —— `ABSENT`（缺失，兼容）/ `VALID` / `INVALID`（齐了但非法、重复、跨产物）。
- `created-preview-receipts.ts`：写路径与读路径都调用该校验；`INVALID` 一律拒绝。
- **公开投影未扩展**：`CreatedPreviewReceipts.parts()` 仍只投影 `ReviewPart`；ReviewMedia 响应结构未动。

### 2.4 第 4 条 · 测试

新增 `tests/agent-driven/media/native-preview-tool-identity.test.ts`（**仓库默认 Vitest 范围内**，`tests/agent-driven/media/` 在 media lane 白名单内），**24 条用例**，覆盖：

| 组 | 覆盖 |
|---|---|
| 工具捕获（7） | 实际工具被记录而**同目录未使用的替身**不被记录；**按该次启动自己的 PATH** 解析；**启动失败不记录**；重复启动归为一个身份；**同类不同文件 → 整类不出现**；浏览器按 Playwright 布局被识别为 chromium；**运行期间替换二进制 → 身份消失**；无启动即无身份 |
| 渲染器暴露（2） | 合法列表被接受；**不可信列表整份拒绝**（相对路径 / 坏摘要 / 空名 / 混入坏条目 / 非数组）；空列表不是身份 |
| 收据合同（6） | 缺失=兼容；与本预览同产物=可用；**跨产物=拒绝**；**同一工具重复=拒绝**；非法形状=拒绝；**身份在 canonical digest 内**（加不上去也拿不走） |
| 收据存储（5） | **旧收据（无身份）照常读回**；带可用身份读回；**身份未被摘要覆盖=拒绝**；重复工具=拒绝；跨产物=拒绝 |
| pin（1） | **pin 仍然指向磁盘上的 worker 与策略** |

---

## 3. MAIN 中间复核的四点如何落地

| MAIN 的意见 | 落地 |
|---|---|
| `observeLaunch` 在 spawn 事件之后才读取基线，且复核取 `digestByIdentity` 缓存，不能证明前后 SHA | **候选在调用之前读取**（身份 + 真实 SHA），**只在成功启动时登记**；**收尾时重新真读该文件**（无缓存），比对身份与摘要；不符即该类不出现。`digestByIdentity` 缓存已**整体删除** |
| 解析须 respect `options.env` / `options.cwd`，或明确本 worker 调用形态 | 解析使用**该次启动自己的** `options.env.PATH` 与 `options.cwd`（相对 PATH 项按该 cwd 解析）。并有用例证明：两次启动指向不同目录时，各自解析到各自的那一个 |
| 仅对受观测的媒体工具改变解析，其他命令保持原行为 | 只有被识别的三类工具会被替换成解析后的绝对路径；**其它命令原样启动**（`launchCandidate` 对未识别命令直接返回 null，命令原样透传） |
| 保留原 argv / 离线 / 进程控制 | `localMediaArgs`、`detached:false`、本地协议白名单逐字未动；`tests/agent-driven/media/media-process-policy.test.ts` 3 条与 `process-group-inheritance.test.ts` 1 条均通过 |

---

## 4. 平台边界：原生实现目前是 POSIX

**原生预览这条路径（含本票的全部改动）是 POSIX 的。** 证据（实施根现状）：

- `src/host/render/preview-prepared-source.ts:239-251` 用 `/proc/self/fd/<fd>/<name>` 做对象的发布与读取；`src/host/render/native-draft-io.ts:47,84` 同理；`src/host/render/native-render-checkpoints.mjs:108` 读 `/proc/sys/kernel/random/boot_id` 与 `/var/lib/dpkg/status`。
- 本票的捕获实现按构造就是 POSIX 的：`resolveBareCommand()` 在 `process.platform === 'win32'` 时**直接不解析**，因此在 Windows 上**不会有任何路径被替换、也不会有任何身份被记录**。

**Windows 入口经 WSL**：`tools/windows/Start-Personal-V1.ps1` 用 `wsl.exe -d Ubuntu-24.04 --cd <linuxRepo> -- bash tools/launch-personal-v1.sh start` 启动产品（`Start-Narralens.ps1` 同形）。因此**从 Windows 进来的用户走的是 WSL 里的 Linux Host 与 Linux 渲染 worker**，本票的身份**在那条路径上会产生**。

**Windows 原生**：不存在受支持的原生渲染路径（发布接缝就是 `/proc/self/fd`）；即便有，捕获也不会产出身份——**没有身份，不是错误身份**。这一条是 fail-closed 的，不靠推断。

---

## 5. 命令与结果（真实执行；纯判据与定向测试，未开宽集）

| # | 命令 | 退出码 | 结果 |
|---|---|---|---|
| 1 | `./node_modules/.bin/vitest run --config vitest.config.ts tests/agent-driven/media/native-preview-tool-identity.test.ts` | **0** | `Test Files 1 passed (1)` / **`Tests 24 passed (24)`** —— 本票新增测试，**仓库默认配置** |
| 2 | `./node_modules/.bin/vitest run --config vitest.config.ts tests/agent-driven/integration/nl-011-v2-preview-receipts.test.ts` | **0** | `Tests 13 passed (13)` —— 既有收据独审用例未回归 |
| 3 | `./node_modules/.bin/vitest run --config vitest.config.ts tests/agent-driven/media/offline-guard.test.ts` | **1** | 13 条中 **12 通过、1 失败**；失败的是**开工前就存在**的那条（见 §6.1）。**其中「pin 与磁盘一致」那条现在通过**——它逐条核对了本票更新后的 pin |
| 4 | `./node_modules/.bin/vitest run --config vitest.config.ts tests/agent-driven/media/media-process-policy.test.ts` | **0** | `Tests 3 passed (3)` |
| 5 | `./node_modules/.bin/vitest run --config vitest.config.ts tests/agent-driven/media/process-group-inheritance.test.ts` | **0** | `Tests 1 passed (1)` —— 进程组行为未变 |
| 6 | `./node_modules/.bin/vitest run --config vitest.config.ts tests/agent-driven/integration/review-media-transport.test.ts` | **0** | `Tests 5 passed (5)` —— 公开投影未扩展 |
| 7 | `./node_modules/.bin/tsc --noEmit`（仓库闸门） | **0** | 无输出 |
| 8 | `sha256sum` 逐文件核 pin（worker + 5 个 guard 模块） | 0 | worker **OK**；5 个 guard 模块 **全部 OK** |
| 9 | `npx tsx -e "computeV2SourceIdentity()"` | 0 | 给出 §7 的受影响冻结字节 |

**未开宽集**：按 MAIN 的要求，本票只跑上表这些**定向**用例；没有跑全量产品测试套件。

---

## 6. 已知状态与边界

### 6.1 一条**开工前就存在**的失败（不是本票造成的）

`tests/agent-driven/media/offline-guard.test.ts` 的「is pinned next to the upstream it stands in front of」断言期望 `guard_module_sha256` 恰好 **4** 个键，而 pin 里实际有 **5** 个（多出 `src/host/render/native-render-checkpoints.mjs`）。**开工前实测即失败**（本票开工前先跑过一次，结果相同）。本票**没有**动那个键集合——删掉它会削弱 checkpoint 路径的守卫覆盖面。该文件不在本票白名单内，因此**未改**。本票只更新了**实际改动**的两个 SHA（worker 与策略）。

### 6.2 另一派发在同一棵树上的并发改动（不是本票的）

实施根 dirty 从开工的 469 变为 475，增量包括 `src/host/materialize/materialization-store.ts`、`src/host/materialize/proxy-renderer.ts`、`tests/wave2/m3/nl011-proxy-identity.contract.test.ts` 与 `docs/parallel/lane-media/A-R1-20261111/evidence/prepared-preview-real-1797176347493/`。按 MAIN 的分工，**代理路径由另一派发负责**，本票**未触碰**这些文件。

### 6.3 树中一次真实预览运行的收据（只读观察，不是本票的验证）

`docs/parallel/lane-media/A-R1-20261111/evidence/prepared-preview-real-1797176347493/receipt.json` 里带：

```json
"renderer_identity": {
  "artifact_sha256": "16413a94195f1d85801a3d5c16409488ba1017cad52fb5722155b841decdc9cb",
  "tools": [
    { "tool": "ffmpeg",  "binary_path": "/usr/bin/ffmpeg",  "binary_sha256": "ed16af62…" },
    { "tool": "ffprobe", "binary_path": "/usr/bin/ffprobe", "binary_sha256": "272f6ebc…" }
  ]
}
```

其 `artifact_sha256` **等于**同一收据里 `preview` part 的 SHA —— 绑定成立。这是**别的路**跑出来的一次诊断渲染（`observed.json` 自述为「synthetic diagnostic3seconds, real completed worker+pinned render/decode」），**不是本票的验证**，本票也未据此宣称任何结论。但它说明：字段形状与绑定在真实链路上是对的，且**没有 chromium 的那一类就是没有**（该次渲染没有经浏览器启动）——这正是 fail-closed 的表现。

---

## 7. 受影响的冻结字节（白名单之外，需 MAIN 处理）

本票改动的两个文件落在 **v2 source identity 的覆盖集**内：

| 覆盖文件 | 是否本票改动 |
|---|---|
| `src/host/render/media-process-policy.mjs` | 是 |
| `src/contracts/prepared-preview.ts` | 是 |

该身份是一个**冻结常量**：`src/host/agent-driven/research-template-v2-identity.ts:276`

```
export const V2_SOURCE_IDENTITY_DIGEST = 'aaab316f7308064ab94d3534c185fcd90881550852033236951b10dea35be4e5';
```

| 值 | SHA-256 |
|---|---|
| 仓库中现存的冻结常量（开工值） | `aaab316f7308064ab94d3534c185fcd90881550852033236951b10dea35be4e5` |
| **本票最终字节算出的身份** | **`d9da3d01141ed318c495c97e76e3464f79406bc967a23a1e7b16b24e6a028c4f`** |

**改法**：`src/host/agent-driven/research-template-v2-identity.ts` **不在本票白名单内**，本票**未改**。MAIN 需要把第 276 行的常量换成上表的新值；该身份的自规范化（把自己的常量槽替换成占位符后再哈希）保证这是一处**一行的常量替换**。`tests/agent-driven/integration/research-template-v2-source-identity.test.ts` 在此之前会失败 4 条（identity 比对与两条漂移用例），换值后即恢复。

**这个值只在上面两个文件的字节不再变动时成立**；任何后续改动都要重算。

---

## 8. 逐文件 SHA 与 diff

### 8.1 SHA（票面基线 → 本票终值）

| 文件 | 基线 SHA-256 | 终值 SHA-256 |
|---|---|---|
| `src/host/render/media-process-policy.mjs` | `3d448ff79c497ee5e123f6931c554a716bc033088e05e701e1de42e48ae995bc` | `0f66d81d71ffd91a22c894fabd61945f942f90f046aac08b1aae971ac2524c63` |
| `src/host/render/openfilm-render-worker.mjs` | `3e184e644bacab6f06fbb6307a1ce6cd87e4b6f70a9d631fa79792123b94cfa7` | `69ac9350d390ee0714250b850fb2ce7ab4263b65cb9e6862f823a2bd130db721` |
| `src/host/render/native-renderer.ts` | `aa870b92a3c4836f570487f9af4c0f63dda620d2429aeee819e68b60ccb4d141` | `31f1dba71f0fe9d6ec1cfedb9aa17c4411aa0c010ea0372756b797ea053e2b1d` |
| `src/host/render/openfilm-render-pin.json` | `6ef0672991fc3879ac592090ebc203bb6c513a894c2da4e2aa5c2c88ffd07372` | `85fb3b4ff2fce9753b186aafaa97482adf1afb791e4211240ad8b6e7a7187953` |
| `src/host/render/preview-prepared-source.ts` | `98e61698daa0072faab03b7674bc3311fd55de18fda89365856ed77fe9de2fa4` | `040b36b9ed489037189107a65b23a77c05b2cd384d7537cca638b88dc6477c30` |
| `src/contracts/prepared-preview.ts` | `7da67257dd016fa4aeff34ca418642467ec0a999b91d518eda0a507ebed8c6c0` | `8a6be7708af53f034e9a4fc2ae253389364f16e75bb434b63b8f4f495f84f238` |
| `src/host/agent-driven/created-preview-receipts.ts` | `bf51dbab3b6ef6a6ae6114b79ca88d7456c51a8540b304f3868972923b5313d7` | `882d6d3d885971816b8cb17b03385197e953d67f6c1150d2d85e6e67e9f24c6d` |
| `tests/agent-driven/media/native-preview-tool-identity.test.ts`（新建） | （不存在） | `1238a1e3ece8ccb13d5854b95787a0080ecf6b4485c8af6d948ad0f47afc7b11` |

> 注：终值 SHA 是**本票收尾时**的值；同一棵树上有另一派发在并发改动**代理路径**的文件，那些不属于本票。

### 8.2 diff 的基线是可证的

这七个文件在实施根里**本来就是 dirty**（相对 HEAD 有既有改动），所以 `git diff` 不能直接当成本票的 diff。本票用**反向重建**还原了票面基线字节，并用票面 SHA 逐位校验：

```
media-process-policy.baseline.mjs      3d448ff7…  ✅ 与票面基线相同
openfilm-render-worker.baseline.mjs    3e184e64…  ✅
native-renderer.baseline.ts             aa870b92…  ✅
preview-prepared-source.baseline.ts    98e61698…  ✅
prepared-preview.baseline.ts            7da67257…  ✅
created-preview-receipts.baseline.ts   bf51dbab…  ✅
openfilm-render-pin.baseline.json      6ef06729…  ✅
```

因此 §9 的 diff 是针对**确切票面基线字节**的 diff，而不是相对 HEAD 的近似。

---

## 9. 逐文件 diff（票面基线 → 本票终值）

### 9.1 `src/host/render/media-process-policy.mjs`（+217 / −2）

```diff
--- media-process-policy.baseline.mjs	2026-12-13 23:49:53.335373269 +0800
+++ /mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration/src/host/render/media-process-policy.mjs	2026-12-13 23:34:06.765920800 +0800
@@ -1,6 +1,8 @@
 import childProcess from "node:child_process";
 import { syncBuiltinESMExports } from "node:module";
-import { basename } from "node:path";
+import { basename, delimiter, dirname, join, resolve } from "node:path";
+import { accessSync, closeSync, constants, openSync, readSync, realpathSync, statSync } from "node:fs";
+import { createHash } from "node:crypto";
 
 /** A worker-local policy; it never modifies the pinned upstream checkout. */
 export function localMediaArgs(command, args) {
@@ -21,6 +23,215 @@
   return result;
 }
 
+/* ===========================================================================
+ * The identity of the tools a render REALLY launched.
+ *
+ * A render is made by a browser and by an ffmpeg. Which ones — which BYTES — is a
+ * question that has to be answered at the boundary where the processes are actually
+ * started, because that is the only place where the answer is evidence rather than a
+ * guess. An install tree says what COULD be run; a version banner says what a binary
+ * SAYS about itself; a cache key says what a previous run used. Only the launch says
+ * what ran.
+ *
+ * So the policy that already stands in front of every spawn in this process also
+ * records, for the tools it recognizes:
+ *
+ *   - the ABSOLUTE path that was handed to the launcher (a bare command is resolved
+ *     through the PATH and the cwd OF THAT LAUNCH, and the RESOLVED path is what is
+ *     launched, so the recorded path is the launched one and not a guess about it);
+ *   - the file identity (device, inode, size, mtime, ctime) of that file BEFORE the
+ *     launch;
+ *   - the SHA-256 of that file's bytes BEFORE the launch — read from the file, then
+ *     the file is launched;
+ *   - and, at the end of the render, the file is READ AGAIN: its identity and its
+ *     SHA-256 are taken from the file once more, and the record only stands when both
+ *     are the same as they were before the launch.
+ *
+ * The rules that make the record usable are deliberately strict, and every one of them
+ * makes the record SMALLER rather than bigger:
+ *
+ *   - only a tool that was really launched is recorded (a launch that failed is not a
+ *     tool);
+ *   - a tool that cannot be identified is not recorded at all — no install-tree
+ *     inference, no PATH probing, no version banner;
+ *   - a file that changed between the launch and the end of the run is not recorded,
+ *     because the bytes that ran are then not the bytes that were hashed;
+ *   - two DIFFERENT executables of the same kind are not recorded either: the honest
+ *     answer is that this kind is unbound, and picking one of them would be a guess;
+ *   - repeated launches of the SAME executable are one identity, because they are one
+ *     file.
+ *
+ * Only the tools this policy names are resolved and substituted. Every other command
+ * is launched exactly as it was before, byte for byte and argument for argument.
+ *
+ * Nothing here relaxes anything. The argv policy, the process group and the local
+ * protocol rules are unchanged, and this record is evidence about a render that already
+ * happened — it never decides whether a render may happen.
+ * ========================================================================= */
+
+/** The tool kinds this policy can name. */
+export const RENDER_TOOL_KINDS = Object.freeze(["chromium", "ffmpeg", "ffprobe"]);
+
+/** Playwright lays the browser out as `chromium-<rev>` or `chromium_headless_shell-<rev>`. */
+const PLAYWRIGHT_CHROMIUM_DIRECTORY = /^chromium(_headless_shell)?-\d+$/u;
+const BROWSER_BINARIES = ["headless_shell", "chrome", "chromium"];
+
+/** One launch that was observed. */
+const observedLaunches = [];
+
+/** The identity of a file: what makes two observations of it the same file. */
+function fileIdentity(path) {
+  try {
+    const stat = statSync(path, { bigint: true });
+    if (!stat.isFile()) return null;
+    return [String(stat.dev), String(stat.ino), String(stat.size), String(stat.mtimeNs), String(stat.ctimeNs)].join(":");
+  } catch {
+    return null;
+  }
+}
+
+/** The SHA-256 of a file's bytes, read from the file. */
+function fileDigest(path) {
+  const hash = createHash("sha256");
+  const handle = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
+  try {
+    const buffer = Buffer.alloc(1024 * 1024);
+    for (;;) {
+      const read = readSync(handle, buffer, 0, buffer.length, null);
+      if (read <= 0) break;
+      hash.update(buffer.subarray(0, read));
+    }
+  } finally {
+    closeSync(handle);
+  }
+  return hash.digest("hex");
+}
+
+/** The kind of tool a path is, or null when it is not one this policy names. */
+export function renderToolKind(path) {
+  if (typeof path !== "string" || path.length === 0) return null;
+  const name = basename(path);
+  if (name === "ffmpeg") return "ffmpeg";
+  if (name === "ffprobe") return "ffprobe";
+  if (!BROWSER_BINARIES.includes(name)) return null;
+  let directory = dirname(path);
+  for (let depth = 0; depth < 6; depth += 1) {
+    if (PLAYWRIGHT_CHROMIUM_DIRECTORY.test(basename(directory))) return "chromium";
+    const parent = dirname(directory);
+    if (parent === directory) break;
+    directory = parent;
+  }
+  return null;
+}
+
+/**
+ * The PATH and the cwd that ONE launch would use.
+ *
+ * A launch may carry its own environment and its own working directory, and then the
+ * path that its command resolves to is NOT the one this process would resolve. The
+ * launch's own PATH and its own cwd are the ones that decide, and they are what this
+ * resolution uses.
+ */
+function launchEnvironment(options) {
+  const env = options !== null && typeof options === "object" && options.env !== null && typeof options.env === "object"
+    ? options.env
+    : null;
+  const path = typeof env?.PATH === "string" ? env.PATH : (process.env.PATH ?? "");
+  const cwd = typeof options?.cwd === "string" && options.cwd.length > 0 ? options.cwd : process.cwd();
+  return { path, cwd };
+}
+
+/** The absolute path of a bare command, resolved the way that launch would resolve it. */
+function resolveBareCommand(command, environment) {
+  if (process.platform === "win32") return null;
+  if (!/^[A-Za-z0-9._+-]+$/u.test(command)) return null;
+  for (const directory of environment.path.split(delimiter)) {
+    if (directory.length === 0) continue;
+    const candidate = directory.startsWith("/")
+      ? join(directory, command)
+      : resolve(environment.cwd, directory, command);
+    try {
+      accessSync(candidate, constants.X_OK);
+      if (statSync(candidate).isFile()) return candidate;
+    } catch {
+      // Not here: the launcher keeps looking, and so does this.
+    }
+  }
+  return null;
+}
+
+/**
+ * What one launch is about to run, read BEFORE it runs.
+ *
+ * The candidate is the resolved path, the file's identity and the file's digest, all
+ * taken before the launch. A launch that does not happen is never registered, and the
+ * candidate is not the record: the record is what survives the check at the end of the
+ * render, when the file is read again.
+ */
+function launchCandidate(command, options) {
+  if (typeof command !== "string" || command.length === 0) return null;
+  const environment = launchEnvironment(options);
+  const bare = !command.includes("/") && !command.includes("\\");
+  let resolved = null;
+  if (bare) resolved = resolveBareCommand(command, environment);
+  else if (command.startsWith("/")) resolved = command;
+  else resolved = resolve(environment.cwd, command);
+  if (resolved === null) return null;
+  // Only the tools this policy names are resolved and substituted. Everything else is
+  // launched exactly as it was.
+  const kind = renderToolKind(resolved);
+  if (kind === null) return null;
+  let normalized;
+  try { normalized = realpathSync(resolved); } catch { return null; }
+  const identity = fileIdentity(normalized);
+  if (identity === null) return null;
+  let digest;
+  try { digest = fileDigest(normalized); } catch { return null; }
+  return { kind, path: normalized, identity, digest, launched: bare ? resolved : command };
+}
+
+/** Forget every observation — a worker process starts empty, and a test starts empty. */
+export function resetObservedToolLaunches() {
+  observedLaunches.length = 0;
+}
+
+/**
+ * The identity of the tools that really ran.
+ *
+ * The list is what the render can PROVE: one entry per kind, with the absolute path of
+ * the file that ran and the SHA-256 of its bytes. The file is READ AGAIN here, and the
+ * record only stands when the file is still the same file with the same bytes it was
+ * before the launch. A kind that was never launched, that could not be identified,
+ * that changed while it ran, or that was launched as two different files is simply not
+ * in the list.
+ */
+export function observedToolIdentities() {
+  const byKind = new Map();
+  for (const launch of observedLaunches) {
+    const existing = byKind.get(launch.kind);
+    if (existing === undefined) { byKind.set(launch.kind, { ...launch, count: 1 }); continue; }
+    existing.count += 1;
+    // Two different executables of one kind: the kind is unbound, and no one of them
+    // may be picked.
+    if (existing.path !== launch.path || existing.digest !== launch.digest) existing.conflicted = true;
+  }
+  const identities = [];
+  for (const kind of RENDER_TOOL_KINDS) {
+    const launch = byKind.get(kind);
+    if (launch === undefined) continue;
+    if (launch.conflicted === true) continue;
+    // The file is read again, now: the digest that goes into the record comes from the
+    // file itself, and the file has to be the one that was launched.
+    const identity = fileIdentity(launch.path);
+    if (identity === null || identity !== launch.identity) continue;
+    let digest;
+    try { digest = fileDigest(launch.path); } catch { continue; }
+    if (digest !== launch.digest) continue;
+    identities.push({ tool: kind, binary_path: launch.path, binary_sha256: digest });
+  }
+  return identities;
+}
+
 export function installMediaProcessPolicy() {
   for (const method of ["spawn", "spawnSync", "execFile"]) {
     const original = childProcess[method];
@@ -39,7 +250,23 @@
         if (options === null || options === undefined && rest.length > 0) rest.shift();
         rest.unshift({ detached: false });
       }
-      return Reflect.apply(original, this, [command, localMediaArgs(command, args), ...rest]);
+      // What this launch is about to run, read before it runs.
+      const candidate = launchCandidate(command, rest[0]);
+      // The path that is really launched is the path that is recorded. A bare command
+      // of a tool this policy names is resolved through the launch's own PATH and the
+      // resolved path is what the launcher receives, so the two can never disagree.
+      const launched = candidate === null ? command : candidate.launched;
+      const child = Reflect.apply(original, this, [launched, localMediaArgs(launched, args), ...rest]);
+      // Only a launch that really happened is evidence.
+      if (candidate !== null) {
+        if (child !== null && typeof child === "object" && typeof child.once === "function") {
+          child.once("spawn", () => { observedLaunches.push(candidate); });
+        } else if (method === "spawnSync") {
+          const result = child;
+          if (result !== null && typeof result === "object" && result.error === undefined) observedLaunches.push(candidate);
+        }
+      }
+      return child;
     };
   }
   // The pinned modules use named ESM imports from node:child_process.
```

### 9.2 `src/host/render/openfilm-render-worker.mjs`（+6 / −0）

```diff
--- openfilm-render-worker.baseline.mjs	2026-12-13 23:49:53.337457543 +0800
+++ /mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration/src/host/render/openfilm-render-worker.mjs	2026-12-13 23:32:50.344597600 +0800
@@ -425,6 +425,12 @@
     stage: { w: stage.w, h: stage.h },
     scale: factor,
     elapsed_ms: Date.now() - started,
+    // The identity of the tools that REALLY produced this render. Both the ordinary
+    // path and the checkpoint path arrive here, and the list is whatever the policy
+    // observed at the launches themselves — never the install tree, never a version
+    // banner, never the checkpoint key. A render that was served entirely from the
+    // cache launched no browser, and therefore has no browser in this list.
+    tools: mediaPolicy.observedToolIdentities(),
   });
   process.exit(0);
 }
```

### 9.3 `src/host/render/native-renderer.ts`（+54 / −0）

```diff
--- native-renderer.baseline.ts	2026-12-13 23:49:53.339250302 +0800
+++ /mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration/src/host/render/native-renderer.ts	2026-12-13 23:33:08.756607500 +0800
@@ -104,11 +104,65 @@
   readonly signal: AbortSignal | undefined;
 }
 
+/**
+ * One tool that really produced a render.
+ *
+ * The path is absolute and the digest is of that file's bytes. A name alone is not an
+ * identity: two binaries can report the same version banner, so the bytes are what
+ * make this one particular file.
+ */
+export interface NativeRenderToolIdentity {
+  readonly tool: string;
+  readonly binary_path: string;
+  readonly binary_sha256: string;
+}
+
+/** The identity of the tools a render really launched. */
+export interface NativeRenderRendererIdentity {
+  readonly tools: readonly NativeRenderToolIdentity[];
+}
+
 /** What the renderer produced. */
 export interface NativeRenderResult {
   readonly out_path: string;
   readonly lines: readonly string[];
   readonly elapsed_ms: number;
+  /**
+   * The tools that really produced this render, when the worker could establish them.
+   *
+   * It is OPTIONAL, and its absence is a fact rather than a failure: a render that was
+   * served from the checkpoint cache launched no browser, and a launch whose binary
+   * could not be identified is not guessed at. Nothing is filled in from an install
+   * tree, a version banner or a cache key.
+   */
+  readonly renderer_identity?: NativeRenderRendererIdentity;
+}
+
+const TOOL_IDENTITY_HASH = /^[a-f0-9]{64}$/;
+
+/** Whether a path is absolute, in the sense the render identity requires. */
+function isAbsoluteToolPath(value: string): boolean {
+  return value.startsWith("/") || value.startsWith("\\\\") || /^[A-Za-z]:[\\/]/u.test(value);
+}
+
+/**
+ * The tool identities a worker reported, or null when what it reported is not usable.
+ *
+ * The whole list is refused when one entry is malformed: a partially readable identity
+ * is not an identity, and the honest answer is that this render's tools are unknown.
+ */
+export function parseNativeRenderTools(value: unknown): NativeRenderToolIdentity[] | null {
+  if (!Array.isArray(value)) return null;
+  const tools: NativeRenderToolIdentity[] = [];
+  for (const entry of value) {
+    if (entry === null || typeof entry !== "object") return null;
+    const tool = entry as Record<string, unknown>;
+    if (typeof tool.tool !== "string" || tool.tool.length === 0) return null;
+    if (typeof tool.binary_path !== "string" || !isAbsoluteToolPath(tool.binary_path)) return null;
+    if (typeof tool.binary_sha256 !== "string" || !TOOL_IDENTITY_HASH.test(tool.binary_sha256)) return null;
+    tools.push({ tool: tool.tool, binary_path: tool.binary_path, binary_sha256: tool.binary_sha256 });
+  }
+  return tools;
 }
 
 /**
@@ -723,10 +777,15 @@
     }
     // An ok envelope cannot turn a nonzero exit into a successful render.
     requireSuccessfulRendererExit(exited);
+    // The tool identity is read only AFTER the exit has been verified: a render whose
+    // process did not settle has no identity to give away, and a malformed report is
+    // dropped rather than believed.
+    const tools = parseNativeRenderTools(response.tools);
     return {
       out_path: resolve(request.out_path),
       lines: Array.isArray(response.lines) ? response.lines.filter((line): line is string => typeof line === "string") : [],
       elapsed_ms: typeof response.elapsed_ms === "number" ? response.elapsed_ms : 0,
+      ...(tools !== null && tools.length > 0 ? { renderer_identity: { tools } } : {}),
     };
   }
 
```

### 9.4 `src/host/render/preview-prepared-source.ts`（+18 / −1）

```diff
--- preview-prepared-source.baseline.ts	2026-12-13 23:49:53.340961311 +0800
+++ /mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration/src/host/render/preview-prepared-source.ts	2026-12-13 23:33:20.754970000 +0800
@@ -501,13 +501,18 @@
     const renderRoot=resolve(workspace.path,'render');
     await mkdir(renderRoot,{mode:0o700});
     const outPath=resolve(renderRoot,'preview.mp4');
+    // The identity of the tools the render REALLY used. It is kept beside the result
+    // of the same call, and it is bound to the preview part below — so it can only
+    // ever describe the preview this receipt is about.
+    let renderedTools:readonly {readonly tool:string;readonly binary_path:string;readonly binary_sha256:string}[]=[];
     try{
-     await this.#renderer.render({
+     const rendered=await this.#renderer.render({
       project_root:copy.projectRoot,native_entry:'film.html',frame_count:plannedFrames,
       out_path:outPath,staging_root:workspace.path,upstream_root:resolve(this.#options.upstreamRoot),
       width:this.#options.width,height:this.#options.height,fps:plannedFps.num/plannedFps.den,
       timeout_ms:this.#options.timeoutMs,signal:request.signal,
      });
+     renderedTools=rendered.renderer_identity?.tools??[];
     }catch(error){
      // A render tree that could not be shown to be gone may still write. Its staging
      // is kept for reconciliation instead of being removed under a running child.
@@ -561,6 +566,14 @@
     await publish('subtitles',VTT_TYPE,subtitleBytes,{kind:'text'});
     await publish('shot_summary',JSON_TYPE,summaryBytes,{kind:'json'});
     await publish('rights_quality',JSON_TYPE,rightsBytes,{kind:'json'});
+    // The renderer identity is bound to the preview part it produced: the digest it
+    // names is the digest of the preview part of THIS receipt, so the identity cannot
+    // travel to another artifact. A render that established no tool identity carries
+    // no identity at all — that is the compatible case, and it stays that way.
+    const previewPart=parts.find(part=>part.slot==='preview');
+    const rendererIdentity=renderedTools.length>0&&previewPart!==undefined
+     ?{artifact_sha256:previewPart.sha256,tools:renderedTools}
+     :undefined;
     const content={
      format:'narralens.prepared-preview-receipt@1' as const,project_id:completed.project_id,
      run_id:binding.run_id,plan_version:binding.execution.plan_version,step_id:binding.execution.step_id,
@@ -568,6 +581,10 @@
      prepared_source_id:binding.prepared_source_id,source_digest:fact.source_digest,
      plan_digest:planDigest,rights_digest:fact.rights_digest,producer_attempt:completed.producer_attempt,
      fps:measured.fps,frame_count:measured.frame_count,parts,
+     // The identity is part of the content, and therefore part of the canonical
+     // receipt digest: an identity cannot be added to, or taken from, a receipt
+     // without changing its digest.
+     ...(rendererIdentity!==undefined?{renderer_identity:rendererIdentity}:{}),
     };
     await currentObjects();
     if(request.signal?.aborted||this.#closed)throw unavailable('The prepared preview stopped before receipt exposure');
```

### 9.5 `src/contracts/prepared-preview.ts`（+86 / −0）

```diff
--- /tmp/nl011-native-diff/prepared-preview.baseline.ts	2026-12-13 23:49:53.342317046 +0800
+++ /mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration/src/contracts/prepared-preview.ts	2026-12-13 23:47:45.562928600 +0800
@@ -62,10 +62,102 @@
  readonly fps:{readonly num:number;readonly den:number};
  readonly frame_count:number;
  readonly parts:readonly PreparedPreviewPartV1[];
+ /**
+  * The identity of the tools that REALLY produced this preview — the Chromium and the
+  * ffmpeg that ran, by absolute path and by digest — bound to the digest of the preview
+  * part they produced.
+  *
+  * It is OPTIONAL, and its absence is meaningful rather than broken: an old receipt, a
+  * test double, and a render whose tool identity could not be established all carry no
+  * identity, and all stay readable. It is not filled in from an install directory, from
+  * a version banner, from a cache, or from anything but what the render actually ran.
+  */
+ readonly renderer_identity?:PreparedPreviewRendererIdentityV1;
  readonly receipt_digest:string;
 }
 
 /**
+ * One tool that really produced a preview.
+ *
+ * The path is absolute and normalized, and the digest is of that file's bytes. A name
+ * alone is not an identity: two binaries can report the same version banner, so the
+ * bytes are what make it this one.
+ */
+export interface PreparedPreviewToolIdentityV1 {
+ readonly tool:string;
+ readonly binary_path:string;
+ readonly binary_sha256:string;
+}
+
+/**
+ * The renderer identity of one prepared preview.
+ *
+ * `artifact_sha256` is the digest of the preview part this identity belongs to, so the
+ * identity cannot be carried over to another artifact.
+ */
+export interface PreparedPreviewRendererIdentityV1 {
+ readonly artifact_sha256:string;
+ readonly tools:readonly PreparedPreviewToolIdentityV1[];
+}
+
+/**
+ * What a receipt's renderer identity says about itself.
+ *
+ * `ABSENT` is the compatible case: the field is not there, and the receipt stays
+ * readable. `INVALID` is the refusing case: the field IS there and it is not usable —
+ * a malformed shape, or a digest that does not belong to the preview part. A receipt in
+ * that state is not a receipt anyone may act on.
+ */
+export type PreparedPreviewRendererIdentityState='ABSENT'|'VALID'|'INVALID';
+
+const RENDERER_IDENTITY_HASH=/^[a-f0-9]{64}$/;
+
+/** Whether a path names a file rather than a command on a PATH. */
+function isAbsoluteToolPath(value:string):boolean{
+ return value.startsWith('/')||value.startsWith('\\\\')||/^[A-Za-z]:[\\/]/u.test(value);
+}
+
+/**
+ * The state of a receipt's renderer identity.
+ *
+ * This is the READ-ONLY contract check. It does not compute anything and it does not
+ * reach for the network: it looks at the receipt and at the digest of its own preview
+ * part, and it says whether the identity is absent, usable, or unusable.
+ */
+export function preparedPreviewRendererIdentityState(
+ receipt:{readonly parts:readonly PreparedPreviewPartV1[];readonly renderer_identity?:unknown},
+):PreparedPreviewRendererIdentityState{
+ const identity=receipt.renderer_identity;
+ if(identity===undefined||identity===null)return 'ABSENT';
+ if(typeof identity!=='object'||Array.isArray(identity))return 'INVALID';
+ const record=identity as Record<string,unknown>;
+ if(typeof record.artifact_sha256!=='string'||!RENDERER_IDENTITY_HASH.test(record.artifact_sha256))return 'INVALID';
+ const tools=record.tools;
+ if(!Array.isArray(tools))return 'INVALID';
+ // An identity that names no tool is not an identity.
+ if(tools.length===0)return 'INVALID';
+ const named=new Set<string>();
+ for(const tool of tools){
+  if(tool===null||typeof tool!=='object')return 'INVALID';
+  const entry=tool as Record<string,unknown>;
+  if(typeof entry.tool!=='string'||entry.tool.length===0)return 'INVALID';
+  // The same tool twice is not two tools. The producer collapses repeated launches of
+  // one file into one entry, so a name that appears twice is not an identity of
+  // anything — and it must not be carried into a receipt that claims to name the
+  // tools that produced the preview.
+  if(named.has(entry.tool))return 'INVALID';
+  named.add(entry.tool);
+  if(typeof entry.binary_path!=='string'||entry.binary_path.length===0||!isAbsoluteToolPath(entry.binary_path))return 'INVALID';
+  if(typeof entry.binary_sha256!=='string'||!RENDERER_IDENTITY_HASH.test(entry.binary_sha256))return 'INVALID';
+ }
+ // The identity has to belong to THIS preview: the digest it names is the digest of the
+ // preview part of the same receipt.
+ const preview=receipt.parts.find(part=>part.slot==='preview');
+ if(preview===undefined||preview.sha256!==record.artifact_sha256)return 'INVALID';
+ return 'VALID';
+}
+
+/**
  * The controlled description of one review part.
  *
  * BRIDGE builds it from the real package and the verified receipt; PRODUCT checks it
```

### 9.6 `src/host/agent-driven/created-preview-receipts.ts`（+7 / −0）

```diff
--- /tmp/nl011-native-diff/created-preview-receipts.baseline.ts	2026-12-13 23:49:53.343867407 +0800
+++ /mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration/src/host/agent-driven/created-preview-receipts.ts	2026-12-13 23:34:16.313822200 +0800
@@ -2,6 +2,7 @@
 import type { RevisionStore } from '../projects/revision-store.js';
 import type { PreparedPreviewReceiptV1, PreparedPreviewPartKind } from '../render/assembly-ports.js';
 import type { ReviewPart } from '../../contracts/agent-driven-types.js';
+import { preparedPreviewRendererIdentityState } from '../../contracts/prepared-preview.js';
 import { canonicalDigest, canonicalJson } from '../creative/digest.js';
 import { ProductError } from '../creative/trusted-context.js';
 import { CreatedPreparedSourceStore } from './created-prepared-source-store.js';
@@ -36,6 +37,12 @@
   if(!receipt||receipt.format!=='narralens.prepared-preview-receipt@1')changed();
   const {receipt_digest,...content}=receipt;
   if(!HASH.test(receipt_digest)||canonicalDigest(content)!==receipt_digest)changed();
+  // The renderer identity is OPTIONAL, and its absence is the compatible case: an old
+  // receipt and a test double stay readable. Its presence is not: a receipt that
+  // carries an identity which is malformed, or which names a digest that is not the
+  // digest of its own preview part, is refused — on the write path and on the read
+  // path alike.
+  if(preparedPreviewRendererIdentityState(receipt)==='INVALID')changed();
   const mapping=this.#prepared.read(receipt.prepared_source_id);
   const prepared=mapping&&this.#db.prepare('SELECT fact_json,fact_digest FROM created_task_prepared WHERE job_id=?').get(mapping.job_id);
   const job=mapping&&this.#db.prepare('SELECT state,terminal_reason FROM job WHERE job_id=?').get(mapping.job_id);
```

### 9.7 `src/host/render/openfilm-render-pin.json`（+2 / −2）

```diff
--- /tmp/nl011-native-diff/openfilm-render-pin.baseline.json	2026-12-13 23:49:59.762931792 +0800
+++ /mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration/src/host/render/openfilm-render-pin.json	2026-12-13 23:35:02.049002800 +0800
@@ -6,14 +6,14 @@
   "render_module": "packages/openfilm/src/render.mjs",
   "film_doc_module": "packages/openfilm/src/film-doc.mjs",
   "worker_path": "src/host/render/openfilm-render-worker.mjs",
-  "worker_sha256": "3e184e644bacab6f06fbb6307a1ce6cd87e4b6f70a9d631fa79792123b94cfa7",
+  "worker_sha256": "69ac9350d390ee0714250b850fb2ce7ab4263b65cb9e6862f823a2bd130db721",
   "guard_wrapper_file": "openfilm-offline-wrapper.mjs",
   "guard_hooks_file": "openfilm-offline-hooks.mjs",
   "guard_module_sha256": {
     "src/host/render/openfilm-offline-wrapper.mjs": "3da8a0b3a817d80bc9fad8be3d92f022b638c6919e4c959b9a5d895b62a08d30",
     "src/host/render/openfilm-offline-hooks.mjs": "1f73d6b61741062d8b2419323174743ea42ffc93ae282a08cab6f97fe1a7f1ee",
     "src/host/render/openfilm-guard-rules.mjs": "8ff1f73170dc0fd8414fb8fc8015416ac9e8522d0d7d092b903782f657c90c0a",
-    "src/host/render/media-process-policy.mjs": "3d448ff79c497ee5e123f6931c554a716bc033088e05e701e1de42e48ae995bc",
+    "src/host/render/media-process-policy.mjs": "0f66d81d71ffd91a22c894fabd61945f942f90f046aac08b1aae971ac2524c63",
     "src/host/render/native-render-checkpoints.mjs": "7bc464aebb198c79a00f8a984b786d4687aadcca2564d0864c34b557d2308c5b"
   },
   "loaded_module_sha256": {
```

---

## 10. 未运行项（逐条保留 NOT_RUN）

| 项 | 状态 |
|---|---|
| 真实 Host 启动 | **NOT_RUN** |
| 真实渲染 / 重型渲染 | **NOT_RUN**（本票的测试只启动临时目录里的 shell 脚本，不渲染） |
| PLAN / H5 / EXECUTE / Route B / runtime freeze | **NOT_RUN / unauthorized** |
| 下载 / 网络 | **NOT_RUN** |
| GPU | **NOT_RUN** |
| 产品测试套件全量 | **NOT_RUN**（按 MAIN 要求只跑定向用例） |
| mutation / replay | **NOT_RUN** |
| Git 提交 / 推送 | **NOT_RUN** |
| 受保护 DTO / DB / renderer 的**改动** | **NOT_RUN**（本票**未改** `src/contracts/wave2-types.ts`、未改任何 DB schema、未改 `src/host/render/*` 之外的 renderer） |
| 429 | 未发生 |

---

## 11. 本票**没有**证明什么

- 它**不**证明任何一轮真实运行的 renderer 身份已被绑定 —— §6.3 那次真实渲染**不是本票的验证**。
- 它**不**证明原生腿可以判 BOUND：**chromium 身份在真实链路上是否可得，取决于那一次渲染是否经浏览器启动**；本票只保证**没有就是没有**，不补值。
- 它**不**签 NL-011 readiness、不签 H5、不签独立外审、不放行任何阶段。候选应交未参与者复核。
- 它**不**关闭 `OPN-R5-01`：判据接线与本票的生产侧落地合在一起，才谈得上原生腿有可能变 BOUND；而 §7 的冻结常量更新是 MAIN 的动作。
- 它**不**动代理路径的任何字节（那是另一派发）。
