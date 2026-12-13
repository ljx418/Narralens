# NL-009 R3 受管媒体启动、退出与未结算保全 — worker 回执

任务 `task_ddd888d1db82` / dispatch `ctx_66a6423c5d69` / terminal `term_d072c29e-6d2d-48c1-8ba6-072fcd627a06`
HEAD `fe665c3`（分支 `agent-driven/main-a-integration`，未提交、未 push、未改 main）
本文件是回执原件；`worker_done` 的正文即本文件。

## 1. 三项修复

### MAJOR 1 — 退出等待与显式 reconcile 的归属（按 MAIN 裁决 1/2 改写）

不再有任何"先读后按裸 PGID 发送"的路径。发送改为**逐进程 pidfd 定向**：

- 新增 `src/host/render/pidfd-signal.py`：`pidfd_open` **先**开句柄，`/proc/<pid>/stat` 第 22 字段 `start_ticks` **后**读，
  两者相符才 `pidfd_send_signal`；句柄先于身份核验打开 ⇒ 观测之后号码被复用也送不到别的进程。
  退出码 0 已送达 / 2 参数错 / 3 无此进程 / 4 非被固定身份 / 5 未送达 / 6 不支持。
- 新增 `src/host/render/pinned-signal.ts`：`signalPinnedProcess(target, signal)`，`spawnSync("python3", ["-I", script, pid, start_ticks, signal])`，
  非 linux 直接 `unsupported`。**没有** `process.kill(-pgid)`，**没有** shell。
- `native-renderer.ts`：`groupIsAnchored` / `signalAnchoredGroup` 已删除；新增 `pinnedTargets()` + `signalPinnedGroup()`。
  `pinnedTargets` 在**组枚举之前**与**之后**各核一次原 leader 的 pid/start_ticks/pgid/sid
  （MAIN 裁决 2：枚举之后再核一次，失败即返回 `[]`，不退化为"只发 leader"）；成员按 sid 过滤；
  枚举 `unknown` 时只保留 leader 本身。`awaitChildExit` 的 `send()` 受 `maySend()` 约束：
  无 pin、leader close 已观测、pid 与 pin 不符 ⇒ **一律不发送，只观测并保持未结算**。
- `created-render-settlement.ts`：observer 缝改为 `identity/group/signalPinned`，`#settleBinding` 走同一 `pinnedTargets`。
- `signalProcessGroup`（裸 PGID）仍导出，但**唯一**消费者是 `src/host/m5/isolated-studio.ts`，
  不在本里程碑媒体运行路径上；本次不扩大修复范围，在此仅作范围说明。

### MAJOR 2 — QC 复用 render-start-permit 握手

- 新增 `src/host/delivery/media-tool-exec.cjs`：`TOOL_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/`，NUL 用 `"\u0000"` 判；
  `spawn(tool, args, { shell: false, detached: false })`，工具与参数各占一个 argv 项，**无 shell 拼接**。
- `qc.ts`：`realMediaToolRunner` 改为 `node --require render-start-permit.cjs media-tool-exec.cjs <tool> ...args`，
  `detached: true`，第四个 fd 为许可管道；`on_process` 与 `start_permit_timeout_ms` 竞争；
  拒绝时 `refuseStart()` → `signalPinnedGroup(pinned, "SIGKILL")` + `awaitChildExit`，工具**永不执行**。
- `recordProcess` 仍在 `revisions.atomic` 内检查 `lease_expires_at`，`now >= expires` 抛 `REVISION_CONFLICT`
  （'The render process binding lost its lease'），不写 `created_render_settlement_process`。

### MAJOR 3 — 未结算事实优先于文件隔离

- `published-package-store.ts`：`quarantineStaging(staging, label, scope?)` —— 地址由 **job_id + lease attempt + label + staging 唯一名** 组成，
  路径校验沿用既有 `contained()`；**永不抛错**，失败返回 `null`。
- `render-snapshot.ts`：12 处隔离调用统一走 `#isolate()`（吞错），`finally` 用 `#discard()`；
  QC 已知 `group_settled=false` 时在 `qc_finished` 边界之后返回 `blocked(qcItems, "...", true)`，
  **不转普通失败、不发布、不释放 attempt**（`requiresReconciliation` 时 finally 不 `releaseAttempt`）。

## 2. 变更文件（SHA256）

生产：
- `src/host/render/pidfd-signal.py`（新） `5887b4ff35bf8d2e875027c15c082bf3e30ae72f998f8a7a9867ccd5a8f0d0e7`
- `src/host/render/pinned-signal.ts`（新） `011e2c734f97f669ae76126a01779889dc62e2c0cb0132febc4272be93a70f86`
- `src/host/delivery/media-tool-exec.cjs`（新） `df7a0b6ab17d42eff988c13aeb950ad4090ad59a647c2946e77ae6ab3217c70f`
- `src/host/render/native-renderer.ts` `aa870b92a3c4836f570487f9af4c0f63dda620d2429aeee819e68b60ccb4d141`
- `src/host/agent-driven/created-render-settlement.ts` `dca3d88ef0efcac3802eed3ee77959bcad62227886e19c0e36386566a65faa58`
- `src/host/delivery/qc.ts` `3d07f8d726ddffb25942077a154d9c7178f22ad6d6cd7fdbf2f68e0975cf889a`
- `src/host/delivery/published-package-store.ts` `9866a1570903f6f2848481f29e738e56f296c153bce5d4886ad19717608a99a4`
- `src/host/render/render-snapshot.ts` `f5565d3a767e377a2a492a2dce7e467136e84594c73a41546a034ba71a690aa4`

回归：
- `tests/agent-driven/media/native-renderer.test.ts`（重写，12 例） `a11d5c2ac3008dff36d4fa3a7014dbfc885ba73127574318c497361d1bd576cf`
- `tests/agent-driven/media/qc-start-permit.test.ts`（新，5 例） `eb77effe18554a23938c25bb2b3be0594cde1cf6a09e91c2db73b35105fbc5d8`
- `tests/agent-driven/media/render-quarantine.test.ts`（新，6 例） `1b4631ea38a84274fdf5eabeea8887d5445fbb31349d4aab7994689ffec178ed`
- `tests/agent-driven/integration/render-process-attribution.test.ts`（新，8 例） `609a0b6f53b629c0016dacf6696cc9da74fae5bfaace0232bd9cbb81d89da5b7`
- `tests/agent-driven/integration/render-settlement-attribution.test.ts`（新，3 例） `7c6bc3bf754111185d17f2f2af5bb28a1caea0f8fe65fe9f65ebd861e0983fd6`
- `tests/agent-driven/integration/helpers/process-group-helper.ts`（新） `c1db699f924db08609138175c8dca1053167bdf8324b8a665d898460e07cd91d`
- `tests/agent-driven/integration/render-settlement-host.test.ts`（夹具稳定化，第 4 项） `6c59fb00a5086e5bd19d3c07bdd486bfa52d6fe27995f2a0a32aeb5c080723f9`

## 3. 真实命令与退出码（全部串行，`--maxWorkers=1`）

| 命令 | 退出码 | 结果 |
|---|---|---|
| `npx vitest run <11 个受影响套件> --maxWorkers=1` | 0 | Test Files 11 passed / Tests 107 passed，98.55 s；日志 `/tmp/nl009-final.log` SHA256 `99c02098af4bf133a4d6678d0c94d65a67025d051b5e26e1b89a2d12ee8d810b` |
| `npx vitest run tests/agent-driven/integration/render-settlement-host.test.ts --maxWorkers=1` | 0 | 1 passed，129.53 s（第 4 项复跑） |
| `npx tsc --noEmit` | 0 | 无输出；日志 SHA256 `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` |

**变异验证（已还原）**
1. 让隔离失败可向上抛（store `catch → rethrow` + `#isolate` 去 try）⇒ `render-quarantine.test.ts` 3 例失败；还原后 6/6 绿。
2. 把 QC 未结算分支的 `true` 改 `false` ⇒ 「still blocks the job …」失败（`expected false to be true`）；还原后 6/6 绿。
3. 去掉 `pinnedTargets` 的枚举后二次 leader 核验 ⇒ `native-renderer.test.ts` 3 例失败（含两条新用例）；还原后 12/12 绿。
4. 恢复旧的"按组发送"行为 ⇒ `render-process-attribution.test.ts` 6 例中 3 例失败；还原后 8/8 绿。

## 4. 本轮发现并修掉的两处自身问题

- `native-renderer.test.ts` 的「signals every member of the pinned group」在批量运行中 5 s 超时。
  根因在用例本身：该例故意让组一直占用，因此要等**生产默认 3 s cancel grace** + 200 ms 结算窗（≈3.2 s），
  在批量 CPU 争用下失去余量。改法：给该例显式 30 s 超时，**不放宽/缩短生产 grace**。
- `npx tsc --noEmit` 首次为 **exit 2**：`qc-start-permit.test.ts` 5 处类型错（marker 用例传了端口类型
  `"ffprobe" | "ffmpeg"` 之外的工具名；两处选项缺必填 `signal`）。改法：marker 用例经一处**有注释的窄调用点别名**
  走同一个真实入口（真实 ffprobe/ffmpeg 用例仍原样走端口），并补 `signal: undefined`。复跑 exit 0。

## 5. 第 4 项：复跑独审的不匹配

`render-settlement-host.test.ts` 在本机**未复现**独审报告的 exit-130 对象不匹配；本次实跑 exit 0（1 passed，129.53 s）。
已定位并修掉的夹具根因：`helper()` 原本自带固定 600 s 寿命，而夹具搭建真实 assembled project 在负载下可超过它，
于是 `reconcile` 时该进程已自行结束，表现为 `terminated: false` 的对象不匹配而不是夹具故障。
现 `helper()` 无自身寿命（`setInterval(()=>{},60_000)`，由测试 900 s 超时约束），
并在 `reconcile` 前加了"该进程仍是记录时的那个身份"的活性前提；`finally` 只在 `start_ticks` 仍相符时 SIGKILL。

## 6. 验证层级与仍有限制

- 已实跑：L1 模块/集成（真实短进程、真实 pidfd、真实 sqlite、真实 ffprobe/ffmpeg 1 秒片段、真实 store 文件故障）。
- **NOT_RUN**：L2 全片/L3 真实主机动态验收/R6；未做全量测试，未触碰正式 Host 第 100 代、旧库与历史证据；
  未对旧库人工填证；未向任何用户进程发信号；未运行 GPU/服务/provider 重负载。
- 残留边界（必须如实计入）：leader close 之后 `awaitChildExit` **完全不发送**（只观测、保持未结算），
  由既有受管监督器清理；显式 reconcile 在 leader 已消失时同样拒绝（`RENDER_SETTLEMENT_GROUP_UNBOUND`）；
  枚举之后才出现的成员只被观测、**永不**被发送。
- 环境既有问题（非本次引入）：`tests/agent-driven/media/offline-guard.test.ts` 因未跟踪的
  `src/host/render/native-render-checkpoints.mjs`（mtime 2026-12-04）与被改动的 `openfilm-render-pin.json`
  使 `RENDER_PIN.guard_module_sha256` 多一键而失败；本轮未改该文件，原样留证。
- 未自签独立外审，未宣称全阶段 PASS；候选冻结、验收页措辞与发布前动态验证归 MAIN。
