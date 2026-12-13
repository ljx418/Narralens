# NL-010 · 启动指纹复验（实施报告）

- ticket: `task_ae860d650c1d` / dispatch `ctx_91baa00e7712` / terminal `term_82e51d77f9c21b178ff6e05ee9755b40`
- worktree: `/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`（branch `agent-driven/main-a-integration`）
- HEAD: `fe665c32c491d2acc526fa4f05d334e58e436841`（改动留在工作树，未 push、未动 main、未 stash/reset）
- 承接上一票：`RUNTIME_REPAIR_REPORT.md`（`task_3a95c26090c2`）。本报告只覆盖本票要求的四项。
- 本报告由实现者发出，**不构成独立外审或全阶段 PASS**。

## 1. MAIN 发现的问题与本轮改法

MAIN 指出：`tools/launch-personal-v1.sh` 在 `systemd-run` 因并发启动未成功时走 `is-active` 退路，却仍标 `provisioned=1` 跳过指纹核对 —— 于是**并发回退复用的实例、以及任何本次未亲自拉起的 ready 实例**都可能带着另一份声明被静默复用。

| 要求 | 落点 | 现状 |
|---|---|---|
| 所有实际 ready 的 runtime 都核对本次声明的指纹（含并发 `systemd-run` 回退） | `tools/launch-personal-v1.sh` | **已移除 `provisioned` 变量**。ready 循环之后无条件执行探针 `compare`；`systemd-run` 失败分支只剩「unit 真不活跃 ⇒ 硬失败 exit 1」，成功与否不再影响是否核对 |
| runtime 在开监听前写指纹 | `src/host/agent-driven/start-runtime.ts` | `writePrivateJson(root,'narration-startup-fingerprint.json',…)` 位于 `await beginRuntime(root)` 之后、`await host.listen(` 之前 |
| 补一个能打红旧实现的用例 | `tests/agent-driven/integration/narration-startup-entry.test.ts` | 新增两项（见 §3），其中一项实测在旧决策下变红 |
| 未匹配时不自停 | 同上 | `mismatch` / `unverified` 一律 exit 1 + 既有 stop/reopen 指引，**不 stop、不 restart**（真实运行实例上已实测，见 §4） |

本轮**只**改了 `tools/launch-personal-v1.sh`（164 行）与 `tests/agent-driven/integration/narration-startup-entry.test.ts`（544 行）；`start-runtime.ts` 的「先写指纹后开监听」是上一票已落地的字节，本轮未改。未触碰旁白 UI、素材权威、Gateway 委托。

## 2. 字节与哈希（跑后复核，磁盘实测）

| 文件 | 行数 | sha256 |
|---|---|---|
| `tools/launch-personal-v1.sh` | 164 | `db3693ef0238216a441e0b9bf7b90c896118e468f4838ab089f1394a2fb176a9` |
| `tests/agent-driven/integration/narration-startup-entry.test.ts` | 544 | `52e52f7cca8390529740efa3f79740d9843dfb71d5cb5431d17f4656e391bff4` |
| `src/host/agent-driven/start-runtime.ts`（未改） | 123 | `4f3cf97bc13dd5b10ba4a69e51e0388f587ac80143bdfbc6471827938a9d1c09` |
| `tools/narration-startup-probe.ts`（未改） | 162 | `2f90f86c27f7ca9acf352f4a470b268a6b4b4f1109864ee7cf1cc1eadeee001e` |

`grep -n provisioned tools/launch-personal-v1.sh` 现在只剩两处**注释**（第 124、140 行），没有任何赋值或条件。

## 3. 用例与「打红旧实现」的实测

新增两项（该文件现 19 项）：

1. `checks the fingerprint of every ready runtime, including a concurrent systemd-run fallback`
   —— 在临时目录里搭一棵 stub 树（伪造 `systemctl` / `systemd-run` / `node`，并把**真实 launcher 字节**复制进去），跑 7 个场景：
   `systemdRunSucceeds:false` × {mismatch, unverified, match}、`systemdRunSucceeds:true` × {mismatch, match}、`unitAlreadyActive:true` × {mismatch, match}。
   断言：`match` ⇒ exit 0 且输出 status JSON；其余 ⇒ exit 1、stdout 为空、stderr 含 `Nothing was stopped and nothing was restarted.`、**`stop.log` 不存在**；并且每个 ready 场景的 `probe.log` 都含 `compare`（证明确实核对了，而不是跳过）。
2. `writes the runtime fingerprint before the listener is opened`
   —— 断言 `writePrivateJson(root,'narration-startup-fingerprint.json'` 在源码中出现在 `await host.listen(` 之前，且前面带 `await`。

### 打红旧实现（实测原件）

把旧决策临时放回 launcher（`provisioned=0` / `provisioned=1` / `if ((!provisioned)) && [[ "$verdict" != "match" ]]`），跑：

```sh
VITEST_MAX_WORKERS=1 ./node_modules/.bin/vitest run --maxWorkers=1 --no-file-parallelism \
  tests/agent-driven/integration/narration-startup-entry.test.ts \
  -t "checks the fingerprint of every ready runtime"
```

结果 **exit 非 0**：

```
 × checks the fingerprint of every ready runtime, including a concurrent systemd-run fallback 117ms
   → case 0: expected +0 to be 1 // Object.is equality
AssertionError: case 0: expected +0 to be 1 // Object.is equality
 ❯ tests/agent-driven/integration/narration-startup-entry.test.ts:519:43
 Test Files  1 failed (1)
      Tests  1 failed | 18 skipped (19)
```

`case 0` 即 **`{systemdRunSucceeds:false, verdict:'mismatch'}`** —— 并发 `systemd-run` 回退、实例带着另一份声明：旧实现 **exit 0（静默复用）**，新实现 exit 1 并给指引。随后把 launcher 还原为修复字节，`sha256` 与上表一致、`bash -n` 通过，重跑该文件 `19 passed`。

> 如实说明：该断言在场景循环里，**首个失败即中止**，所以这一趟只观察到 case 0 变红；其余六个场景未在同一趟里单独观察到红色。

### 绿态（还原后实测）

```sh
npx tsc --noEmit                                        # exit 0，无输出
VITEST_MAX_WORKERS=1 ./node_modules/.bin/vitest run --maxWorkers=1 --no-file-parallelism \
  tests/agent-driven/integration/narration-startup-entry.test.ts \
  tests/agent-driven/media/draqiva-narration.test.ts \
  tests/agent-driven/media/narration-adapter-ledger.test.ts \
  tests/agent-driven/media/narration-ledger.test.ts
# Test Files 4 passed (4) / Tests 52 passed (52) / 98.87 s
```

（上一票同一条命令是 50 passed；本轮 +2 即 52。）

## 4. 真实用户 systemd 上的一次隔离启停（MAIN 已授权窗口）

- 窗口来源：实现者用 `orca-ide orchestration ask` 申请（`msg_19f7808ef5c3`），MAIN 在 `msg_e9b1fba1be5f` 释放「一次短时轻量启动窗口」，并要求：不许起浏览器、不许重新构建、不许配音或渲染、不触碰其他进程、出现新增压力/端口冲突/超时就停并如实报告、不循环重试。
- 隔离手段：临时根 `mktemp -d /home/administrator/.local/state/nl010-fp-4ep22Qmv`；
  `NARRALENS_PERSONAL_RUNTIME_ROOT=$BASE/runtime`（唯一，unit 名由其 sha256 派生 ⇒ `narralens-personal-95a13271d317cd84.service`，启动前 `narralens-personal-*` 单元数为 **0**）；
  专用配置 `NARRALENS_PERSONAL_CONFIGURATION_FILE=$BASE/primary.env`（0600，本人属主，非符号链接）。
- 声明内容（仅用于产生非空指纹）：base URL `http://127.0.0.1:18099`（**该端口无监听**，且本次不创建任何旁白任务 ⇒ adapter 一次也不会调用）、probe 用的 voice id / authorization purpose / model revision、`NARRALENS_LOCAL_ASSETS_ROOT=$BASE/assets`（临时空目录，不碰共享素材）。

### 4.1 启动（`bash tools/launch-personal-v1.sh start`）

**exit 0**，stdout 为 status 载荷：`instance_id=instance_db8dd0eeb7686d94348b8a1961d8cf3d`、`generation=1`、`health:"ready"`、`origin:"http://127.0.0.1:54603"`（port 0 临时端口）、`pid 3687546`、`contract_version:"cp-a0-r4+research-v1"`。

指纹文件已发布（`$BASE/runtime/narration-startup-fingerprint.json`，0600，225 字节）：

```json
{"format":"narralens.narration-startup-fingerprint@1","instance_id":"instance_db8dd0eeb7686d94348b8a1961d8cf3d","generation":1,"declared":true,"fingerprint":"2d9552b1cca92b3d3e185c594408972e9796ea465ff8dbfcabbd0e9cfe5bc4d5"}
```

只发布 `declared` 与摘要，**不发布任何声明值**。同一声明直接调探针 `compare` ⇒ `match`。

### 4.2 换一份声明再启动（证明不自停）

把配置换成 `$BASE/secondary.env`（base URL 换端口 ⇒ 指纹不同），再跑 `start`：

**exit 1**，stdout 为空，stderr 恰为：

```
A running instance carries a different narration configuration.
Nothing was stopped and nothing was restarted.
Load the declared configuration with the existing safe stop and reopen:
  bash tools/launch-personal-v1.sh stop
  bash tools/launch-personal-v1.sh start
```

实例未被触碰：`MainPID=3687466` 不变、`NRestarts=0`、`ActiveEnterTimestamp=Tue 2026-12-08 14:47:19 CST` 不变、`SubState=running`，`status` 仍返回同一 `instance_id` 且 `health:"ready"`。

### 4.3 按既有安全入口停止

`bash tools/launch-personal-v1.sh stop` ⇒ **exit 0**，`{"event":"host.stopped","instance_id":"instance_db8dd0eeb7686d94348b8a1961d8cf3d","generation":1}`。
随后：监听端口 54603 消失、宿主 pid 消失、`status` 返回 `NARRALENS_RUNTIME_OPERATION_UNAVAILABLE`；单元先 `inactive/dead`（`MainPID=0`），约 11 秒后被 `--collect` 回收，从 `list-units --all` 中消失。

### 4.4 「已有用户服务、已登记工程、共享 Comfy/Draqiva 保持原样」的核对

- `systemctl --user list-units --all` 启动前/停止后 **逐行 diff IDENTICAL**。
- 既有个人 runtime root `/home/administrator/.local/state/narralens-v1-personal-film-001`：`ls -l --time-style=full-iso` 全部条目 + `instance.json` 的 sha256（`454e14e298400e218f0cfcf5559716adfca5e3ab051715139c47631f8b2495fd`）**前后 IDENTICAL**；该目录**没有**被写入 `narration-startup-fingerprint.json`（它仍未被触碰）。
- 共享服务只被**只读 GET** 观察：`start-runtime.ts:57–88` 只对 `127.0.0.1:8090` 的 `/health`、`/health/comfyui` 与 `127.0.0.1:8188` 的 `/system_stats` 发 GET（`redirect:'error'`、1200 ms 超时），结果只写进**本次临时 root 自己的** registry，共享服务无写入路径。停止后实测：`draqiva /health → 503`、`comfy /system_stats → 200`（**未在启动前取基线**，故此处只能给出「代码路径只读 + 单元/root diff 一致」，不是前后响应对比）。
- 未起浏览器、未重新构建、未执行配音或渲染、未创建任何旁白/媒体任务。
- 清理：临时根 `$BASE` 已 `rm -rf`；本次单元已回收；`narralens-personal-*` 单元数回到 0；工作区父目录下本轮临时证据文件已删除。`var/personal-startup/` 里保留了本次的 `start-kcGjx9hW.txt` 与 `start-kcGjx9hW.txt.resources.jsonl`（其它窗口/前几轮的文件未动）。

### 4.5 秘密值不进日志（本次运行实测）

`var/personal-startup/start-kcGjx9hW.txt` 及其 `.resources.jsonl` 中，voice id / authorization purpose / model revision / 两个端口号命中数均为 **0**；`var/personal-startup/` 下**没有任何文件**包含 base URL 字符串。
（如实说明：子串 `18099` 在 **8 个其它、更早的** `.resources.jsonl` 里出现，`18098` 在 3 个里出现；这些不是本次运行的日志，本轮未进一步核实其来源。）

## 5. 实际覆盖

- **已覆盖（真实实例）**：本次拉起的 ready runtime 被核对（exit 0 走的就是 `compare`）；已运行实例 + 不同声明 ⇒ exit 1 + 指引 + 实例零扰动；指纹在监听打开前已发布；`stop` 后单元与监听全部消失。
- **已覆盖（stub 树，7 场景）**：并发 `systemd-run` 回退（成功/失败）、unit 已活跃（并发启动的另一种形状）、`match` / `mismatch` / `unverified` 三种判决、以及「任何非 match 都不产生 `stop.log`」。
- **已覆盖（静态）**：指纹写入点早于 `host.listen`。

## 6. 保留缺口 / NOT_RUN

1. **并发 `systemd-run` 回退未在真实 systemd 上复现**：只由 stub 树覆盖。真实复现需要两次针对同一 root 的并发启动，本次轻量窗口内未做（也不属于「轻量」）。
2. **打红旧实现只观察到 case 0**：场景循环首个失败即中止，其余六个场景未在同一趟单独观察红色。
3. **`unverified` 未对真实运行实例端到端**：需要「早于本次改动启动、无指纹文件」的真实实例。既有个人 root 恰好没有指纹文件，但它当时未运行，且按票要求不得触碰。
4. **Windows 入口未执行**：`tools/windows/Start-Personal-V1.ps1` 无 PowerShell 环境，仅静态改写。
5. **真实 Host 同库重启后的指纹一致性**：NOT_RUN。
6. **真实 Draqiva / CosyVoice3 / ComfyUI 媒体路径、GPU、配音、渲染**：NOT_RUN（本票禁止）。
7. **共享服务响应未取启动前基线**（见 §4.4）。
8. 本票未修、也未触碰工作树里其它窗口的失败（例如 `narration-candidate-gateway.test.ts`）。

## 7. 留给 MAIN 的 OPEN

1. `unverified` 仍按「先 stop 再 start」处理（与上一票一致）；若要对「未声明旁白」放宽，需要明确规则。
2. 若要把并发 `systemd-run` 回退做成真实端到端，需要一次允许**故意并发双启动**的窗口；本轮按 stub 覆盖交付。
3. 本报告与 `worker_done` 由实现者发出，**不构成独立外审或全阶段 PASS**。
