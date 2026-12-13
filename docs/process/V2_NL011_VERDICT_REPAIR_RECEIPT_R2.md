# V2 NL-011 判据独审修复 worker 回执 R2

日期：2026-12-13（Asia/Shanghai）
作者：ClaudeCode worker（Orca Task `task_accff2a83dd9` / Dispatch `ctx_900f725300d0`）
对象票：`docs/process/V2_NL011_VERDICT_REPAIR_RELEASE_R2.md`（MAIN ReleaseAssignment · NL-011 判据独审修复）
独审依据：`docs/process/V2_NL011_VERDICT_INDEPENDENT_REVIEW_R1.md`（SHA `24068fd935ff2a71ea6650e246a1ecfb00bc0eb9272d0e50cf937ae766058d67`）
实施根：`C:\workSpace\videoWorkLine\Narralens-agents\main-integration`
结论：**F1 / F2 / F3 / F5 已修并通过默认闸门验证；F4（原生生产）按票后置；fail-closed 保持。NL-011 readiness 仍 `NOT_READY / NOT_PASS`，H5 仍 `NO-GO / NOT_RUN / unauthorized`，本回执不签 readiness、不签 H5、不自行放行。**

---

## 0. 摘要

- **F1（高）已修**：原生腿的「收据自称 job」不再比对 preview job，而是比对**本轮 task job**；「source」不再取自被选中的 preview 输入行，而是锚定到**本轮 task 自己准备的 source**（`created_prepared_source WHERE job_id = taskJobId`）。零行与多行**都明确拒绝**。期望值**不再从待验证的收据推导**。合同测试改用**两个不同的 job id**，并新增「旧 preview/receipt 自洽但不属于当前 task」的拒绝用例。
- **F2（中）已修**：合同测试移入 `tests/wave2/m3/nl011-v2-renderer-identity-verdict.contract.test.ts`，**仓库默认 `vitest.config.ts` 直接收录**；实测默认配置下 37 条全绿。旧路径已删除，实测默认闸门对旧路径报 `No test files found`。
- **F3（中）已修**：真正的汇总函数 `aggregateRoundVerdicts()` 已从 driver 提取到既有纯判据模块并**由 driver 直接使用**；测试覆盖同一函数写入的 `verdicts` / `failures` 结构与 **exit code**。driver 侧做了静态复核（调用点、summary 写入、return），未引入真实 Host。
- **F5（低）已修**：工具名改为**按 canonical 名称精确匹配**（`chromium` / `ffmpeg`），组合名（`chromium+ffmpeg`）与重复条目**都明确拒绝**；兼容规则窄化且写明（仅 `chromium-headless-shell` → `chromium`）。
- **F4（中）按票后置**：原生身份的生产侧（`nativeRuntimeIdentity` 的无条件计算与形状扩展）不在本票范围，回执 §6 说明并给出下一票的准确工作量口径。
- **F6（记录）已更正口径**：计数改用**实测**口径（R1 回执保持原字节未改）。

---

## 1. 开工闸门（MAIN 票要求；不一致即停）

| 项 | 票面钉住值 | 开工实测 | 一致 |
|---|---|---|---|
| 实施根 HEAD | `fe665c32c491d2acc526fa4f05d334e58e436841` | 同 | ✅ |
| `nl011-v2-materialize-host-verdicts.ts`（R1 终值） | `6a925a49f9bcee1821278dc06897e35d25df3a3d1c99fdb0891020c814f14612` | 同 | ✅ |
| `nl011-v2-materialize-host-driver.ts`（R1 终值） | `3ed117d410aac67bd00fb649a892b13afac0c4a5d0fa243795d528a9a2b9a99c` | 同 | ✅ |
| `nl011-v2-renderer-identity-verdict.contract.test.ts`（R1 终值） | `f2c4377d7236372b9f8337f565b6185aa34daf83bb75dd7a784eee407353e4dc` | 同 | ✅ |
| 独审回执 `V2_NL011_VERDICT_INDEPENDENT_REVIEW_R1.md` | `24068fd935ff2a71ea6650e246a1ecfb00bc0eb9272d0e50cf937ae766058d67` | 同 | ✅ |

**开工时字节无变化**，未触发「若已知字节变化，先报告」。R1 实施与独审回执均**原字节保留**。

---

## 2. F1：原生腿的锚点修到本轮（高严重性）

### 2.1 缺陷复述（独审 §3 F1）

`receipt.prepared_job_id` 是 **created_task 的 job id**，不是 preview job id；driver 却把它与 **preview job id** 比对。两个 job 是不同命名空间（preview worker 自己 enqueue 一个 `job_<uuid>`），因此该断言**恒不可能满足**——原生腿恒为 REFUSED，且理由是误导性的「不是本轮的收据」。独审同时指出「source」一项**未锚定本轮**，只取自被选中的 preview 输入行。

### 2.2 本次修法

| 项 | 修前 | 修后 |
|---|---|---|
| 收据的 job 对谁比 | `facts.job_id`（**preview job**） | `facts.task_job_id`（**本轮 task job**） |
| 「source」的期望值来自 | 被选中 preview 的 `created_preview_input.prepared_source_id` | **本轮 task 自己的** `created_prepared_source.prepared_source_id WHERE job_id = taskJobId` |
| preview 输入行 | 只用于取 source | **另行核对**：preview 声明的 source 必须**等于**本轮 task 准备的 source |
| 期望值的来源 | 部分来自待验证对象 | **只来自本轮 task 的行与本轮的 run/project**，不从收据推导 |
| 零行 / 多行 | 未区分 | **都明确拒绝**（`prepared no source` / `prepared more than one source`） |
| run / project 核对 | 已有 | **保留** |

新增事实字段：`preview_job_id`、`task_job_id`、`round_source_id`、`round_source_row_count`、`preview_input_source_id`（替换原 `job_id` / `prepared_source_id`）。

### 2.3 driver 侧的实际读取（`readRendererIdentityFacts`，现 `driver:1269` 起）

- 本轮 source：`SELECT prepared_source_id FROM created_prepared_source WHERE job_id=?`（本轮 task job）→ 取**全部**行；行数 0 / >1 都交给判据拒绝，行数 1 时取该值。
- 本轮 run：`SELECT run_id FROM created_task_input WHERE job_id=?`（本轮 task job）。
- preview 输入行：`SELECT prepared_source_id FROM created_preview_input WHERE job_id=?`（本轮 preview job）→ `preview_input_source_id`。
- 收据：`SELECT receipt_json FROM created_preview_receipt WHERE prepared_source_id=?` → 读收据**自身**的 `prepared_job_id` / `prepared_source_id` / `run_id` / `project_id`。

### 2.4 合同测试的两类实例（独审要求）

1. **合法实例**：`receipt_job_id = TASK_JOB_ID`（task job）、`preview_job_id = PREVIEW_JOB_ID`（preview job）——两个 id **不同**，夹具不再「把同一个错误事实写进两侧」。
2. **自洽但不属于当前 task 的旧 preview/receipt**：收据自称的 job / source / run / project **四者彼此自洽**，preview 输入行也指向同一 source，但都不是本轮的 → **REFUSED**，理由同时含 `not this round's receipt` 与 `not spawned from this round's prepared source`。

> 注意：自洽 ≠ 归属。这是本条修复的核心——「不是本轮的」必须由**本轮的锚点**判定，不能由收据内部的自洽判定。

---

## 3. F2：合同测试进入仓库默认闸门（中）

- 旧位置 `docs/execution/nl-011-queue-recovery/nl011-v2-renderer-identity-verdict.contract.test.ts` **已删除**（R1 终值 `f2c4377d…` 的字节随之不再存在；文件内容在新位置被改写）。
- 新位置 `tests/wave2/m3/nl011-v2-renderer-identity-verdict.contract.test.ts`（最终 SHA `8792930072fb931c5c89e9d7d7df6fa2a224a5d83f26049d6ab3a20248b113a8`）。
- `tests/wave2/m3/` **不在**受保护前缀内（受保护的是 `tests/agent-driven/integration/`），且 `vitest.config.ts` 的 `include` 是 `tests/**/*.test.{ts,tsx}` → **默认闸门直接收录**。
- **未改** `vitest.config.ts`、`package.json` 或任何脚本：不需要改，默认 include 已经覆盖新位置。
- 实测证据见 §7 命令 #1（默认配置下 37 条全绿）与命令 #4（旧路径在默认闸门下 `No test files found`，证明测试已不在闸门外）。

---

## 4. F3：接线本身有自动化覆盖了（中）

### 4.1 提取

真正的汇总函数从 driver 提取到**既有纯判据模块** `nl011-v2-materialize-host-verdicts.ts`：

```ts
export function aggregateRoundVerdicts(input: {
  readonly round_verdicts: Readonly<Record<string, boolean>>;
  readonly round_failures: readonly string[];
  readonly driver_verdicts: Readonly<Record<string, boolean>>;
  readonly renderer_identity: RendererIdentityVerdict;
}): RoundAggregation
```

`RoundAggregation` 同时给出 `verdicts`（写进 summary 的那张表）、`failures`（写进 summary 的理由表）、`failed`（不绿的名字）与 `exit_code`（0 或 1）。**一个函数产出四件互相不能漂移的东西**，driver 直接使用它——因此「被测的就是在跑的」。

### 4.2 driver 侧静态复核（按票：避免引入真实 Host）

| 复核点 | 位置 | 结论 |
|---|---|---|
| 调用点 | `driver:2474` `const aggregated = aggregateRoundVerdicts({...})` | ✅ driver **直接使用**提取后的函数，不是自己另写一份 |
| 写进 summary 的 verdicts | `driver:2484` `const verdicts = aggregated.verdicts;` → `summary.json` 的 `verdicts` 键 | ✅ 与函数产出同一对象 |
| 写进 summary 的 failures | `driver:2485` `const failures = aggregated.failures;` → `summary.json` 的 `failures` 键 | ✅ 同上 |
| summary 里的身份证据 | `driver:2507` `renderer_identity: { facts, verdict }` | ✅ 保留（facts 与 verdict 并列，可追到是哪一个观察产生了哪一个拒绝） |
| 退出码 | `driver:2516` `const failed = aggregated.failed;` / `driver:2518` `return aggregated.exit_code;` | ✅ 退出码**由同一个函数**给出，不再由 driver 另算 |
| 其余门 | `driver_verdicts` 仍带 `every_leg_reached_a_verdict`、`the_new_jobs_exclude_the_pre_existing_rows`、`the_contention_observation_came_back_whole`；`round_verdicts` 仍是 `evaluateRound` 的原样 | ✅ **未增删任何既有门**；`evaluateRound` 本身**逐字节未改** |
| PLAN 行为 | PLAN / preflight 路径未触碰 | ✅ 不变 |
| 无 Host | 纯函数模块无运行期 I/O（只 import 一个常量数组与一个 type-only import） | ✅ 未启动 Host |

### 4.3 测试覆盖（同一函数）

| 用例 | 断言 |
|---|---|
| 全部通过 | `exit_code === 0`、`failed` 为空、`failures` 为空、verdicts 含身份项与其它项 |
| 身份 OPEN | `exit_code === 1`、`failed` 含 `the_renderer_identity_is_bound_to_this_round`、**理由串**含 `renderer-identity:` 与 `native:` |
| 身份 REFUSED | `exit_code === 1`、`failed` 含该项、理由含 `proxy:` |
| 另一个门失败 | `exit_code === 1`、`failed` 只含那个门、`failures` 保留原理由 |
| 不可翻绿 | 直接构造 `ok:false` 的 verdict → `exit_code === 1`、身份项为 false |

---

## 5. F5：工具名按 canonical 名称识别（低）

### 5.1 规则

```ts
export const RENDERER_IDENTITY_REQUIRED_TOOLS: readonly string[] = ["chromium", "ffmpeg"];
export const RENDERER_IDENTITY_TOOL_ALIASES: Readonly<Record<string, readonly string[]>> = {
  chromium: ["chromium", "chromium-headless-shell"],
  ffmpeg: ["ffmpeg"],
};
export function canonicalRendererTool(name: unknown): string | null
```

- 匹配是**精确匹配**（trim + 小写后**完全等于**某个别名），不是子串包含。
- **组合名**（如 `chromium+ffmpeg`）不等于任何别名 → `canonicalRendererTool` 返回 `null`，并且因为它同时**提及**两个 canonical 名而被单独识别为组合名 → **REFUSED**（`names a combined tool`）。
- **重复**：同一个 canonical 名出现两次 → **REFUSED**（`names ffmpeg twice`）。两个必备工具因此必须是**两个不同条目**。
- **窄化的兼容规则**（唯一一条）：渲染器真正拉起的是 Chromium 的 headless shell，故 `chromium-headless-shell` 被接受为 `chromium`。其余任何名字都不接受；不在表内的名字**不具名任何已知工具**。

### 5.2 用例

| 用例 | 断言 |
|---|---|
| canonical 名称 | `chromium`→chromium、`ffmpeg`→ffmpeg、`chromium-headless-shell`→chromium、`ffprobe`→null、`chromium+ffmpeg`→null、`FFMPEG`→ffmpeg |
| 缺 chromium | REFUSED，`names no chromium` |
| 缺 ffmpeg | REFUSED，`names no ffmpeg` |
| 同一工具两次 | REFUSED，`names ffmpeg twice` |
| 组合名 | REFUSED，`combined tool` + `names no chromium` + `names no ffmpeg` |
| 两个不同具名条目 | BOUND |

---

## 6. F4：原生生产按票后置（不在本票范围）

F4 是**原生生产侧**的工作：让 `nativeRuntimeIdentity` 在预览渲染路径上**无条件**计算，并把返回形状扩成具名的 `{tool, binary_path(绝对), binary_sha256}`。本票**不做**，理由与准确口径如下（供下一票直接使用）：

- **不在本票范围**：票明写「F4 是原生生产票依赖，不在修复范围」，且写入白名单只有 driver、verdicts 与测试文件；`src/host/render/*` 不在其中。
- **能力现状（按独审实测口径）**：`src/host/render/native-render-checkpoints.mjs:82-109` 的 `nativeRuntimeIdentity` 返回的 `tools` 是 `{ffmpeg: <sha256>, ffprobe: <sha256>}`——**只有摘要，没有绝对路径**（`fileDigest(realpathSync(p))` 把 realpath 丢掉了）；**chromium 根本不在 `tools` 里**，它在 `browsers: {bytes_sha256, metadata_sha256}`，是**整棵浏览器安装树的聚合摘要**，不是某个具名二进制的 path+digest。
- **它只在 checkpoint 路径上被计算**：唯一调用点 `src/host/render/openfilm-render-worker.mjs:365` 位于 `if(checkpointed){…}` 分支内；非 checkpoint 路径（`:361`）**根本不计算** runtime identity。
- **因此下一票要做的不是「落盘」而是「计算 + 形状」**：① 在预览渲染路径上**无条件**计算；② 把返回形状扩成**具名**的 `{tool, binary_path(绝对), binary_sha256}`，并把 chromium 从聚合树摘要改成**具名二进制**身份；③ 再把它随产物带出并写进预览收据。

> 口径更正：R1 回执 §9.2 写的「能力已在树内，缺的只是落盘通道」**低估了工作量**，本回执按上面的实况改写。R1 回执**保持原字节**（`582ece3b…` 未改）。

---

## 7. 命令结果（默认配置；纯判据与静态，无 Host）

| # | 命令 | 退出码 | 结果 |
|---|---|---|---|
| 1 | `./node_modules/.bin/vitest run --config vitest.config.ts tests/wave2/m3/nl011-v2-renderer-identity-verdict.contract.test.ts` | **0** | `Test Files 1 passed (1)` / **`Tests 37 passed (37)`** —— **仓库默认配置**（F2 已闭合） |
| 2 | `./node_modules/.bin/vitest run --config vitest.config.ts tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts` | **0** | `Test Files 1 passed (1)` / **`Tests 41 passed (41)`** —— 既有独审用例未回归（`evaluateRound` 逐字节未改） |
| 3 | `./node_modules/.bin/tsc --noEmit`（仓库闸门；`tests/**` 在 include 内，故新测试文件**被类型检查**） | **0** | 无输出 |
| 4 | `./node_modules/.bin/vitest run --config vitest.config.ts docs/execution/nl-011-queue-recovery/nl011-v2-renderer-identity-verdict.contract.test.ts` | **1** | `No test files found` —— 旧路径已不在闸门外（F2 的直接反证） |
| 5 | `./node_modules/.bin/tsc -p /tmp/nl011-verdict-diff/tsconfig.r2.json`（对本票 3 个文件定向类型检查） | **0** | 无输出 |
| 6 | `patch`（R1 原始 + R1 回执所印 diff）→ `sha256sum` | **0** | 重建出的 R1 终值 SHA **等于** R1 回执 §3 钉住值（见 §8.1） |
| 7 | `diff -u`（R1 终值基线 vs R2 终值） | 1（有差异，符合预期） | verdicts **+174 / −32**；driver **+60 / −36** |

### 7.1 命令 1 的 37 条用例构成

| 组 | 条数 | 覆盖 |
|---|---|---|
| 代理腿 | 9 | banner 不是身份（OPEN）、无身份（OPEN）、`unknown`（REFUSED）、空串（OPEN）、非字符串（OPEN）、不绑定本轮 proxy（REFUSED）、来源错误（REFUSED）、读取失败（REFUSED）、正向 BOUND |
| 原生腿 | 11 | 无身份（OPEN）、**收据的 job 是 task job 且 preview job 另算**、**自洽但不属于本轮的旧 receipt（拒绝）**、preview 未从本轮 source 生成、收据 source 不符、零行 source（拒绝）、多行 source（拒绝）、run 不符、project 不符、无 run 声明、不绑定本轮 preview、来源错误 |
| 工具命名（F5） | 6 | canonical 映射、缺 chromium、缺 ffmpeg、重复、组合名、两个不同具名条目 |
| 跨腿与极性 | 3 | 两腿不可互证、REFUSED 优先于 OPEN、两腿都 OPEN 仍阻断 |
| 汇总与退出码（F3） | 5 | 全绿 exit 0、OPEN→exit 1、REFUSED→exit 1、别的门失败→exit 1、不可翻绿 |

### 7.2 本轮未运行项（逐条保留 NOT_RUN）

| 项 | 状态 |
|---|---|
| 真实 PLAN / PLAN-FREEZE-POST | **NOT_RUN**（PLAN 路径未触碰） |
| H5 / EXECUTE / A-5 | **NOT_RUN / unauthorized** |
| Route B（20 槽 + 5 备份） | **NOT_RUN / unauthorized** |
| Host 启动（`NarralensHost`） | **NOT_RUN**（全部验证为纯函数与静态） |
| runtime freeze | **NOT_RUN** |
| 媒体渲染 / 重型渲染 | **NOT_RUN**（**未跑 `tests/wave2/m3/` 整目录**：其中 `materialize-service.test.ts` 会真渲染 proxy，属媒体渲染，票明令禁止） |
| 下载 / 网络 | **NOT_RUN** |
| GPU | **NOT_RUN** |
| 产品测试套件全量 | **NOT_RUN**（只跑了本票测试与既有 verdict 测试） |
| mutation / replay | **NOT_RUN** |
| 提交 / 推送 | **NOT_RUN** |
| 429 | 未发生 |

---

## 8. 写入范围、逐文件 SHA 与 diff

### 8.1 写入范围核对

| 允许写入 | 是否写入 |
|---|---|
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts` | 是（改） |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts` | 是（改） |
| `tests/wave2/m3/nl011-v2-renderer-identity-verdict.contract.test.ts` | 是（**移入并改写**） |
| 文档根 `docs/process/V2_NL011_VERDICT_REPAIR_RECEIPT_R2.md` | 是（新建，本文件） |

实施根本票期间被修改的文件（`find -newermt` 全量扫描，排除 `node_modules` 与 `.git`）**恰好 3 个**：

```
./tests/wave2/m3/nl011-v2-renderer-identity-verdict.contract.test.ts
./docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts
./docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts
```

**未触碰**：其它已有测试（含 `tests/agent-driven/integration/` 下的 41 条独审用例）、`vitest.config.ts`、`package.json` 与任何脚本、生产 DTO / DB / renderer、既有冻结回执、历史候选、正式状态文件。
实施根 HEAD 仍 `fe665c32…`；`git status --porcelain` **467 → 468**（+1 即移入 `tests/` 的新测试文件；旧文件位于本就未跟踪的 `docs/…/nl-011-queue-recovery/` 目录内，删除它不改变条目数）。未 reset / stash / commit / push。

### 8.2 逐文件 SHA（R1 终值 → R2 终值）

| 文件 | R1 终值 SHA | R2 终值 SHA | 变化 |
|---|---|---|---|
| `nl011-v2-materialize-host-verdicts.ts` | `6a925a49f9bcee1821278dc06897e35d25df3a3d1c99fdb0891020c814f14612` | `98c108e7455bd30619d5de3849e7672d03e9a317a1e11b933ad40b04a9a08853` | 改（+174 / −32） |
| `nl011-v2-materialize-host-driver.ts` | `3ed117d410aac67bd00fb649a892b13afac0c4a5d0fa243795d528a9a2b9a99c` | `f59f3f4f07de824df0e53d55870483ec88b18fb87e91ecea6059e0d66a0a4e56` | 改（+60 / −36） |
| 合同测试（**旧路径**，已删除） | `f2c4377d7236372b9f8337f565b6185aa34daf83bb75dd7a784eee407353e4dc` | （该路径下不再存在） | 移出 |
| 合同测试（**新路径** `tests/wave2/m3/`） | （不存在） | `8792930072fb931c5c89e9d7d7df6fa2a224a5d83f26049d6ab3a20248b113a8` | 移入并改写（336+ 行） |

### 8.3 diff 为何可信

这两个文件在 git 中仍未被跟踪，`git diff` 无基线。R2 的基线**不是**我重建的近似物，而是**R1 回执自己印的 diff 应用到 R1 原始字节**的产物：

```
R1 原始（重建，SHA 已等于 MAIN 票钉住的 536ea1a2 / a4adf16d）
  + R1 回执 §10.1/§10.2 所印 unified diff
  = R1 终值，SHA 6a925a49… / 3ed117d4…   ← 与 R1 回执 §3 钉住值逐位相同
  + 本票的改动
  = R2 终值
```

因此 §9 的 diff 是针对**确切 R1 终值字节**的 diff。R1 回执本身**保持原字节**（`582ece3b…` 未改）。

### 8.4 F6 口径更正（R1 回执保持原字节）

| R1 回执原文 | 实测 | 本回执口径 |
|---|---|---|
| §3 verdicts「+333 / −1」 | **+332 / −0** | 以实测为准：R1 的 verdicts 变更为 +332 / −0（差 1 行源于文件末尾换行标记） |
| §3 driver「+260 / −7」 | **+259 / −6** | 同上 |
| §5.3「原有 15 项与新增 1 项」 | 实际 **19 项**（`evaluateRound` 15 + driver 级 3 + 新增 1） | 表述以 19 项为准 |

**字节级一致性不受影响**：R1 候选的五个锚点 SHA 在开工与收工时均逐位一致（§1）。

---

## 9. 逐文件 diff（R1 终值基线 → R2 终值）

### 9.1 `nl011-v2-materialize-host-verdicts.ts`

```diff
--- v_r1.ts	2026-12-13 23:10:59.492669584 +0800
+++ /mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration/docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts	2026-12-13 23:07:55.593801900 +0800
@@ -1629,16 +1629,56 @@
 } as const;
 
 /**
- * The tools the native preview has to name.
+ * The tools the native preview has to name, by CANONICAL name.
  *
  * The native preview is rendered by a Chromium and by an ffmpeg, and the identity has to
- * name BOTH of them by name. A list that holds some other tool — or a list that holds one
- * tool twice — is not an identity of the renderer that produced the film, and a
- * non-empty list is not enough: the rule asks for the two tools that really made the
- * preview, matched by name, each with its own absolute path and its own digest.
+ * name BOTH of them — as two separate entries, each with its own absolute path and its
+ * own digest. A list that holds some other tool, or that holds one tool twice, is not an
+ * identity of the renderer that produced the film.
  */
 export const RENDERER_IDENTITY_REQUIRED_TOOLS: readonly string[] = ["chromium", "ffmpeg"];
 
+/**
+ * The names that mean a canonical tool — and nothing else.
+ *
+ * The match is EXACT. A tool's name has to BE one of the listed names, after trimming
+ * and lowercasing, and nothing else. A name that merely CONTAINS a canonical name is not
+ * that tool: a combined name such as "chromium+ffmpeg" names neither of them, and it is
+ * refused rather than counted for both.
+ *
+ * The one compatibility is narrow and stated here: the Chromium the renderer actually
+ * launches is the headless shell, so "chromium-headless-shell" is accepted as
+ * "chromium". No other name is accepted, and a name outside this table names no known
+ * tool at all.
+ */
+export const RENDERER_IDENTITY_TOOL_ALIASES: Readonly<Record<string, readonly string[]>> = {
+  chromium: ["chromium", "chromium-headless-shell"],
+  ffmpeg: ["ffmpeg"],
+};
+
+/** The canonical name a tool's name stands for, or null when it names no known tool. */
+export function canonicalRendererTool(name: unknown): string | null {
+  if (typeof name !== "string") return null;
+  const normalized = name.trim().toLowerCase();
+  for (const [canonical, aliases] of Object.entries(RENDERER_IDENTITY_TOOL_ALIASES)) {
+    if (aliases.includes(normalized)) return canonical;
+  }
+  return null;
+}
+
+/**
+ * Whether a name mentions MORE THAN ONE canonical tool without being any of them.
+ *
+ * This is the combined name — "chromium+ffmpeg", "ffmpeg-chromium" — that a substring
+ * rule would happily count for both requirements at once. It is refused.
+ */
+function combinedRendererTool(name: unknown): boolean {
+  if (typeof name !== "string") return false;
+  const normalized = name.trim().toLowerCase();
+  if (canonicalRendererTool(normalized) !== null) return false;
+  return RENDERER_IDENTITY_REQUIRED_TOOLS.filter((canonical) => normalized.includes(canonical)).length > 1;
+}
+
 /** How one leg's identity ended up. */
 export type RendererIdentityStatus = "BOUND" | "OPEN" | "REFUSED";
 
@@ -1681,10 +1721,19 @@
 
 /** What the round observed about the native renderer. */
 export interface NativeRendererIdentityFacts {
-  /** The preview job of the round. */
-  readonly job_id: string | null;
-  /** The prepared source the preview was spawned from. */
-  readonly prepared_source_id: string | null;
+  /** The preview job of the round — the job the preview worker enqueued for itself. */
+  readonly preview_job_id: string | null;
+  /** The task job of the round — the job that PREPARED the source. */
+  readonly task_job_id: string | null;
+  /**
+   * The prepared source of the round, as the round's OWN task prepared it: the one row
+   * of `created_prepared_source` whose `job_id` is the round's task job.
+   */
+  readonly round_source_id: string | null;
+  /** How many source rows that task prepared. Zero and more than one are both refused. */
+  readonly round_source_row_count: number;
+  /** The prepared source the SELECTED preview's own input row names. */
+  readonly preview_input_source_id: string | null;
   /** The run of the round. */
   readonly round_run_id: string | null;
   /** The project of the round. */
@@ -1701,7 +1750,13 @@
   readonly recorded_artifact_sha256: string | null;
   /** The digest of the preview artifact the round's own receipt carries. */
   readonly round_artifact_sha256: string | null;
-  /** The job the receipt names for itself — its OWN claim, not a join's. */
+  /**
+   * The job the receipt names for itself — its OWN claim, not a join's.
+   *
+   * This is the job that PREPARED THE SOURCE, which is the round's TASK job. It is not
+   * the preview job: the preview worker enqueues a job of its own, and the receipt
+   * contract has no field for that one at all.
+   */
   readonly receipt_job_id: string | null;
   /** The prepared source the receipt names for itself. */
   readonly receipt_source_id: string | null;
@@ -1795,16 +1850,23 @@
 /**
  * The native leg.
  *
- * The native preview has to be bound to the artifact it produced, to the job and the
- * source it was spawned from, to the run and the project of the round, and to the EXACT
- * identity of the tools that really produced it — the Chromium and the ffmpeg, by
- * absolute path and by digest, because a version banner is not an identity and two
- * binaries may report the same banner.
- *
- * The receipt's OWN claims are what is checked against the round. The SQL join that
- * found the row is not enough: a query can find a row and the row can still be another
- * round's receipt. The receipt names its own job, its own prepared source, its own run
- * and its own project, and those four have to be this round's.
+ * The native preview has to be bound to the artifact it produced, to the run and the
+ * project of the round, and to the EXACT identity of the tools that really produced it —
+ * the Chromium and the ffmpeg, by absolute path and by digest, because a version banner
+ * is not an identity and two binaries may report the same banner.
+ *
+ * THE ROUND'S OWN ANCHOR. The round's source is the source the round's TASK prepared —
+ * the one row of `created_prepared_source` whose `job_id` is the round's task job. Zero
+ * such rows and more than one such row are both refused: the source of a round has to
+ * be one thing, and a round that cannot name its own source cannot be judged against
+ * it. The expected values are never taken from the receipt that is being judged.
+ *
+ * THE RECEIPT'S OWN CLAIMS. The receipt names the job that PREPARED THE SOURCE, which
+ * is the round's TASK job — and NOT the preview job. The preview worker enqueues a job
+ * of its own, the receipt contract has no field for that one at all, and comparing the
+ * two would compare two different namespaces and could never match. The receipt also
+ * names its own source, its own run and its own project, and those four have to be this
+ * round's.
  *
  * The receipt of a prepared preview carries no renderer identity field today, so the
  * identity is missing and the leg is OPEN: a missing contract, named as such, and a
@@ -1813,8 +1875,22 @@
 export function judgeNativeRendererIdentity(facts: NativeRendererIdentityFacts): RendererIdentityLegVerdict {
   const blocking: string[] = [];
   const missing: string[] = [];
-  if (!isText(facts.job_id)) blocking.push("the round's preview job was not identified");
-  if (!isText(facts.prepared_source_id)) blocking.push("the prepared source of the round's preview was not identified");
+  // ---- the round's own anchor: the source its TASK prepared ----
+  if (!isText(facts.task_job_id)) blocking.push("the round's task job was not identified");
+  if (facts.round_source_row_count === 0) {
+    blocking.push("the round's task prepared no source");
+  } else if (facts.round_source_row_count > 1) {
+    blocking.push("the round's task prepared more than one source");
+  } else if (!isText(facts.round_source_id)) {
+    blocking.push("the round's prepared source was not identified");
+  }
+  if (!isText(facts.preview_job_id)) blocking.push("the round's preview job was not identified");
+  // The preview has to have been spawned from the round's OWN source.
+  if (!isText(facts.preview_input_source_id)) {
+    blocking.push("the round's preview names no prepared source");
+  } else if (isText(facts.round_source_id) && facts.preview_input_source_id !== facts.round_source_id) {
+    blocking.push("the preview was not spawned from this round's prepared source");
+  }
   if (!isText(facts.round_run_id)) blocking.push("the round's run was not identified");
   if (!isText(facts.round_project_id)) blocking.push("the round's project was not identified");
   if (facts.read_error !== null) {
@@ -1823,11 +1899,10 @@
   if (facts.identity_source !== RENDERER_IDENTITY_SOURCE.native) {
     blocking.push(`the native renderer's identity came from ${facts.identity_source ?? "no source"}, not from ${RENDERER_IDENTITY_SOURCE.native}`);
   }
-  // The receipt's own claims, against the round's. Four of them, and each one has to
-  // match: the join that found the row is not evidence that the row is this round's.
+  // ---- the receipt's own claims, against the round's ----
   const claims: readonly (readonly [string, string | null, string | null])[] = [
-    ["job", facts.receipt_job_id, facts.job_id],
-    ["source", facts.receipt_source_id, facts.prepared_source_id],
+    ["job", facts.receipt_job_id, facts.task_job_id],
+    ["source", facts.receipt_source_id, facts.round_source_id],
     ["run", facts.receipt_run_id, facts.round_run_id],
     ["project", facts.receipt_project_id, facts.round_project_id],
   ];
@@ -1838,18 +1913,20 @@
       blocking.push(`the preview receipt is not this round's receipt (its ${what} differs)`);
     }
   }
+  // ---- the tools: two DIFFERENT entries, each named exactly ----
   const tools = Array.isArray(facts.recorded_tools) ? facts.recorded_tools : [];
   if (tools.length === 0) {
     missing.push("the prepared preview's receipt carries no renderer identity");
   } else {
-    // The two tools that really made the preview, by name. A list that holds some other
-    // tool is not an identity of the renderer that produced the film.
-    for (const required of RENDERER_IDENTITY_REQUIRED_TOOLS) {
-      const named = tools.some((tool) => isText(tool?.tool) && tool.tool.toLowerCase().includes(required));
-      if (!named) blocking.push(`the native renderer's identity names no ${required}`);
-    }
+    const counts = new Map<string, number>();
     for (const tool of tools) {
       const name = isText(tool?.tool) ? tool.tool : "an unnamed tool";
+      if (combinedRendererTool(name)) {
+        blocking.push(`the native renderer's identity names a combined tool (${name})`);
+        continue;
+      }
+      const canonical = canonicalRendererTool(name);
+      if (canonical !== null) counts.set(canonical, (counts.get(canonical) ?? 0) + 1);
       if (!isText(tool?.binary_path) || !isAbsolutePath(tool.binary_path)) {
         blocking.push(`the native renderer's identity names no absolute binary for ${name}`);
       }
@@ -1857,6 +1934,14 @@
         blocking.push(`the native renderer's identity names no digest for ${name}`);
       }
     }
+    for (const required of RENDERER_IDENTITY_REQUIRED_TOOLS) {
+      const count = counts.get(required) ?? 0;
+      if (count === 0) {
+        blocking.push(`the native renderer's identity names no ${required}`);
+      } else if (count > 1) {
+        blocking.push(`the native renderer's identity names ${required} twice`);
+      }
+    }
     if (!isText(facts.round_artifact_sha256) || !RENDERER_HASH.test(facts.round_artifact_sha256)) {
       blocking.push("the round's preview carries no artifact to bind the renderer identity to");
     }
@@ -1892,3 +1977,66 @@
     : (legs.some((leg) => leg.status === "REFUSED") ? "REFUSED" : "OPEN");
   return { ok, status, reasons, legs };
 }
+
+/* ===========================================================================
+ * The round's own aggregation.
+ *
+ * The driver used to build four things in three places: the verdict map that goes
+ * into the summary, the reason list that goes with it, the names of the verdicts
+ * that are not green, and the exit code. Nothing tested them together, so a change
+ * could write a verdict into the summary and still exit zero, or exit non-zero
+ * without ever naming the reason.
+ *
+ * They are built here, in one place, and the driver uses THIS function. The thing
+ * that is tested is then the thing that runs: one call produces the map that is
+ * written, the reasons that are written with it, the failed names and the exit
+ * code — and they cannot drift apart.
+ *
+ * The polarity is unchanged and remains fail-closed: a verdict that is not green
+ * makes the round fail, and a round that fails exits non-zero. Nothing here can
+ * turn a failed verdict into a green one, and there is no path here that lets the
+ * round exit zero with a failed verdict.
+ * ========================================================================= */
+
+/** What the round ends up with. */
+export interface RoundAggregation {
+  /** Every verdict of the round, by name. */
+  readonly verdicts: Record<string, boolean>;
+  /** Every reason the round failed, by name. */
+  readonly failures: string[];
+  /** The names of the verdicts that are not green. */
+  readonly failed: string[];
+  /** The exit code of the round. Zero only when nothing failed. */
+  readonly exit_code: number;
+}
+
+/**
+ * The round's verdicts, its reasons, its failed names and its exit code — together.
+ *
+ * The renderer identity enters here as one more verdict and as its own reasons. Its
+ * polarity is OPEN_BLOCKS_PASS: `ok` is false for OPEN exactly as it is for REFUSED,
+ * so the round fails and exits non-zero either way, and the reason says which of the
+ * two it was.
+ */
+export function aggregateRoundVerdicts(input: {
+  /** The verdicts the round's own checks produced. */
+  readonly round_verdicts: Readonly<Record<string, boolean>>;
+  /** The reasons the round's own checks produced. */
+  readonly round_failures: readonly string[];
+  /** The verdicts the driver itself adds. */
+  readonly driver_verdicts: Readonly<Record<string, boolean>>;
+  /** The renderer identity of the round. */
+  readonly renderer_identity: RendererIdentityVerdict;
+}): RoundAggregation {
+  const verdicts: Record<string, boolean> = {
+    ...input.round_verdicts,
+    ...input.driver_verdicts,
+    the_renderer_identity_is_bound_to_this_round: input.renderer_identity.ok,
+  };
+  const failures: string[] = [
+    ...input.round_failures,
+    ...input.renderer_identity.reasons.map((reason) => `renderer-identity: ${reason}`),
+  ];
+  const failed = Object.entries(verdicts).filter(([, ok]) => !ok).map(([name]) => name);
+  return { verdicts, failures, failed, exit_code: failed.length === 0 ? 0 : 1 };
+}
```

### 9.2 `nl011-v2-materialize-host-driver.ts`

```diff
--- d_r1.ts	2026-12-13 23:10:59.493752244 +0800
+++ /mnt/c/workSpace/videoWorkLine/Narralens-agents/main-integration/docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts	2026-12-13 23:08:19.885184500 +0800
@@ -132,6 +132,7 @@
   evaluateRound, judgeBudget, judgeCleanup, judgeComposition, judgeContention, judgeMalformedBinding,
   judgeClaimRefusals, judgeMaterializationOutcome, judgeOutputs, judgePeak, judgePreviewReceipts,
   judgePreReleaseRefusals, judgeProducers, judgeRendererIdentity, reconcileEligibleWaiters,
+  aggregateRoundVerdicts,
   leasedMediaJobs, mediaOccupancy, newJobsSince, PRODUCERS, projectLedgerObservationProblem,
   runningEventCounts, sameProjectLedger, RENDERER_IDENTITY_SOURCE,
   type ClaimObservation, type ClaimRoundFacts, type ClaimWaiterFacts, type CompositionFacts,
@@ -1284,8 +1285,11 @@
     read_error: null,
   };
   const native: MutableFacts<NativeRendererIdentityFacts> = {
-    job_id: previewJobId ?? null,
-    prepared_source_id: null,
+    preview_job_id: previewJobId ?? null,
+    task_job_id: taskJobId ?? null,
+    round_source_id: null,
+    round_source_row_count: 0,
+    preview_input_source_id: null,
     round_run_id: null,
     round_project_id: roundProjectId,
     identity_source: null,
@@ -1327,35 +1331,55 @@
         proxy.read_error = error instanceof Error ? error.message : String(error);
       }
     }
+    // ---- the round's own anchor: the source the round's TASK prepared ----
+    //
+    // The round's source is the source the round's OWN task prepared. It is read from
+    // the round's task job and from nothing else — never from the receipt that is
+    // being judged, and never from the preview that is being judged. Zero such rows
+    // and more than one such row are both refused: the source of a round has to be one
+    // thing, and a round that cannot name its own source cannot be judged against it.
+    if (taskJobId !== undefined) {
+      try {
+        const rows = db.prepare("SELECT prepared_source_id FROM created_prepared_source WHERE job_id=?")
+          .all(taskJobId) as Record<string, unknown>[];
+        const sources = rows
+          .map((row) => row.prepared_source_id)
+          .filter((value): value is string => typeof value === "string" && value !== "");
+        native.round_source_row_count = sources.length;
+        native.round_source_id = sources.length === 1 ? sources[0] ?? null : null;
+        const task = db.prepare("SELECT run_id FROM created_task_input WHERE job_id=?")
+          .get(taskJobId) as Record<string, unknown> | undefined;
+        native.round_run_id = task === undefined ? null : String(task.run_id);
+      } catch (error) {
+        native.read_error = error instanceof Error ? error.message : String(error);
+      }
+    }
     // ---- the native: the preview's own receipt ----
     if (previewJobId === undefined) {
-      native.read_error = "the round enqueued no preview job";
+      native.read_error = native.read_error ?? "the round enqueued no preview job";
     } else {
       try {
-        // The round's OWN run, from the round's own task row. The receipt names a run,
-        // and it has to be this one.
-        if (taskJobId !== undefined) {
-          const task = db.prepare("SELECT run_id FROM created_task_input WHERE job_id=?")
-            .get(taskJobId) as Record<string, unknown> | undefined;
-          native.round_run_id = task === undefined ? null : String(task.run_id);
-        }
         const input = db.prepare("SELECT prepared_source_id FROM created_preview_input WHERE job_id=?")
           .get(previewJobId) as Record<string, unknown> | undefined;
         if (input === undefined) {
-          native.read_error = "the round's preview input row was not in the ledger";
+          native.read_error = native.read_error ?? "the round's preview input row was not in the ledger";
         } else {
-          native.prepared_source_id = String(input.prepared_source_id);
+          native.preview_input_source_id = typeof input.prepared_source_id === "string"
+            ? input.prepared_source_id
+            : null;
           const receipt = db.prepare("SELECT receipt_json FROM created_preview_receipt WHERE prepared_source_id=?")
-            .get(native.prepared_source_id) as Record<string, unknown> | undefined;
+            .get(String(input.prepared_source_id)) as Record<string, unknown> | undefined;
           if (receipt === undefined) {
-            native.read_error = "the round's preview receipt row was not in the ledger";
+            native.read_error = native.read_error ?? "the round's preview receipt row was not in the ledger";
           } else {
             native.identity_source = RENDERER_IDENTITY_SOURCE.native;
             const parsed = parseJsonObject(receipt.receipt_json);
             native.round_artifact_sha256 = previewPartDigest(parsed);
             // The receipt's OWN claims. A join that found this row is not evidence that
             // the row is this round's receipt; the receipt says which job, source, run
-            // and project it is about, and those are what is compared.
+            // and project it is about, and those are what is compared. The job it names
+            // is the job that PREPARED THE SOURCE — the round's task job — not the
+            // preview job, which is a job of its own and is not in the receipt.
             native.receipt_job_id = typeof parsed?.prepared_job_id === "string" ? parsed.prepared_job_id : null;
             native.receipt_source_id = typeof parsed?.prepared_source_id === "string" ? parsed.prepared_source_id : null;
             native.receipt_run_id = typeof parsed?.run_id === "string" ? parsed.run_id : null;
@@ -1366,7 +1390,7 @@
           }
         }
       } catch (error) {
-        native.read_error = error instanceof Error ? error.message : String(error);
+        native.read_error = native.read_error ?? (error instanceof Error ? error.message : String(error));
       }
     }
   } finally {
@@ -2441,24 +2465,24 @@
       secretFreeEvidence: secretVerdict.ok,
       productV2BoundaryStated: true,
     });
-    const verdicts = {
-      ...round.verdicts,
-      every_leg_reached_a_verdict: prerequisites.length === 0,
-      the_new_jobs_exclude_the_pre_existing_rows: newJobs.every((job) => !beforeIds.has(job.job_id)),
-      the_contention_observation_came_back_whole: snapshot.complete,
-      // The renderer identity of the round. It is a gate of the round and not a note in
-      // the evidence: a round whose artifacts cannot be traced to the renderer that
-      // produced them has not shown what it claims to show. OPEN blocks it exactly like
-      // a refusal does, and there is no exception path here.
-      the_renderer_identity_is_bound_to_this_round: rendererIdentityVerdict.ok,
-    };
-    // The reasons the round failed, in one list: the round's own reasons and the
-    // renderer identity's, so that a blocked identity is named in the evidence and not
-    // only counted as a failed boolean.
-    const failures = [
-      ...round.failures,
-      ...rendererIdentityVerdict.reasons.map((reason) => `renderer-identity: ${reason}`),
-    ];
+    // The round's verdicts, its reasons, its failed names and its exit code come from
+    // ONE function, so that what is written into the summary and what the round exits
+    // with cannot drift apart. The renderer identity is a gate of the round and not a
+    // note in the evidence: a round whose artifacts cannot be traced to the renderer
+    // that produced them has not shown what it claims to show. OPEN blocks it exactly
+    // like a refusal does, and there is no exception path here.
+    const aggregated = aggregateRoundVerdicts({
+      round_verdicts: round.verdicts,
+      round_failures: round.failures,
+      driver_verdicts: {
+        every_leg_reached_a_verdict: prerequisites.length === 0,
+        the_new_jobs_exclude_the_pre_existing_rows: newJobs.every((job) => !beforeIds.has(job.job_id)),
+        the_contention_observation_came_back_whole: snapshot.complete,
+      },
+      renderer_identity: rendererIdentityVerdict,
+    });
+    const verdicts = aggregated.verdicts;
+    const failures = aggregated.failures;
     writeFileSync(join(EVIDENCE, "summary.json"), JSON.stringify({
       verdicts, failures, prerequisites, optional, budget: after.budget,
       holder: holderObservation, waiting, outputs, secret_scan: secretScan,
@@ -2489,9 +2513,9 @@
     writeFileSync(join(EVIDENCE, "timeline.jsonl"),
       timeline.entries.map((entry) => JSON.stringify(entry)).join("\n") + "\n");
     timeline.mark("round.finished", verdicts);
-    const failed = Object.entries(verdicts).filter(([, value]) => !value).map(([name]) => name);
+    const failed = aggregated.failed;
     console.log(JSON.stringify({ verdicts, failed, failures, prerequisites }, null, 1));
-    return failed.length === 0 ? 0 : 1;
+    return aggregated.exit_code;
   } catch (error) {
     const expired = error instanceof Timeout;
     timeline.mark("round.aborted", { error: error instanceof Error ? error.message : String(error) });
```

---

## 10. 冻结锚点（交未参与者复核）

本票候选的冻结字节如下，供未参与者按完整 SHA 独立复核；**本回执不代签独立外审**：

| 对象 | SHA-256 |
|---|---|
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts` | `98c108e7455bd30619d5de3849e7672d03e9a317a1e11b933ad40b04a9a08853` |
| `docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts` | `f59f3f4f07de824df0e53d55870483ec88b18fb87e91ecea6059e0d66a0a4e56` |
| `tests/wave2/m3/nl011-v2-renderer-identity-verdict.contract.test.ts` | `8792930072fb931c5c89e9d7d7df6fa2a224a5d83f26049d6ab3a20248b113a8` |
| `docs/process/V2_NL011_VERDICT_REPAIR_RECEIPT_R2.md`（本文件） | （自摘要，见收尾命令） |
| 实施根 HEAD | `fe665c32c491d2acc526fa4f05d334e58e436841` |

---

## 11. 下一票的口径提醒（给 MAIN）

1. **先做 F4 的生产侧**：在预览渲染路径上**无条件**计算 runtime identity，形状扩成**具名** `{tool, binary_path(绝对), binary_sha256}`，chromium 从聚合树摘要改成**具名二进制**身份，再随产物写入预览收据（F1 已把收据的锚点修到本轮，所以收据一旦带上身份，判据才可能判 BOUND）。
2. **代理腿**：`tool_json` 需要 `binary_path` 与 `binary_sha256`，与 proxy 同一次原子写入；判据已按「缺精确 binary → OPEN」就绪，无需改判据。
3. **判据不要为了「让轮次变绿」而放宽**：`aggregateRoundVerdicts` 与两条腿的判据是**接收方**，合同补齐后应从 OPEN 变 BOUND。
4. **不要引入任何例外路径**：`main_exception_ruling = NONE`。

---

## 12. 本回执的自我边界

- 本票**通过**只证明：F1/F2/F3/F5 已按独审意见修好，纯判据与默认闸门验证通过，fail-closed 未削弱。
- 它**不**证明：任何一轮真实运行里 renderer 身份已被绑定；NL-011 readiness；H5；NL-013/NL-014；V1；产品全量。
- 按今天树里的合同（`tool_json` 无 binary 字段、预览收据无 `renderer_identity` 字段），**两条腿都仍非 BOUND、整轮仍被阻断**——这是**预期状态**，不是缺陷。原生身份的真实生产属 F4 下一票。
- R1 实施、R1 回执、独审回执、既有冻结回执与历史候选**一律保持原字节**；未提交、未推送；未自行放行。
