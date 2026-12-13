# NL-010 复审修复 · 启动配置与本机边界（实施报告）

- ticket: `task_3a95c26090c2` / dispatch `ctx_bffc9370f56f` / terminal `term_65eccfe7-38bf-4c2f-81ac-129163680037`
- worktree: `/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`（branch `agent-driven/main-a-integration`）
- HEAD: `fe665c32c491d2acc526fa4f05d334e58e436841`（改动留在工作树，未 push、未动 main、未 stash）
- 范围：独审 **B1**、**MAJOR 5**。本报告由实现者发出，**不构成独立外审或全阶段 PASS**。

## 1. 做了什么

| 文件 | 动作 | 行数 | sha256 |
|---|---|---|---|
| `src/host/agent-driven/narration-startup-configuration.ts` | 改 | 211 | `97bb5e24309c8926696aed08afe043fe8e60c7e70d3012afc443635a64792429` |
| `src/host/agent-driven/start-runtime.ts` | 改 | 123 | `4f3cf97bc13dd5b10ba4a69e51e0388f587ac80143bdfbc6471827938a9d1c09` |
| `src/host/media/draqiva-narration.ts` | 改 | 517 | `27d892063f7047107fb8b9e3a939457e1ae5675dbc8481cf8eafa4edb1e786f2` |
| `tools/narration-startup-probe.ts` | 新增 | 162 | `2f90f86c27f7ca9acf352f4a470b268a6b4b4f1109864ee7cf1cc1eadeee001e` |
| `tools/launch-personal-v1.sh` | 改 | 162 | `494cc57e4d4065b924fcabc3a86cfb2818b98264978c39006bcc383976335fca` |
| `tools/windows/Start-Personal-V1.ps1` | 改 | 56 | `7972304fef5d50dbe1bc3cbaf9795730cfa2bbb30c894f7c55cb0fd2e917fa1d` |
| `tests/agent-driven/integration/narration-startup-entry.test.ts` | 改 | 401 | `1434342539355960e7680b705c2ba026f83d3e57324558d66ef53b174d2182ab` |
| `tests/agent-driven/media/draqiva-narration.test.ts` | 改 | 540 | `60a2b30a4ba1c0ded07629f511f9ecf84ad9dba4ea0e88bdc9ddababf2739aa9` |

未触碰：旁白 UI（`src/app/**`）、素材权威（`asset-inventory.ts`、`local-asset-registry.ts`、`narration-candidate-path.ts`）、Gateway 委托（`creation-application.ts` 旁白分支、`agent-http-router.ts`）。这些文件在工作树里带有其他窗口的未提交改动，本轮一律未读写其内容。

### B1 · 个人启动器把操作者配置带进 Host

1. **配置来源。** 新增惯用本机配置来源
   `${XDG_CONFIG_HOME:-$HOME/.config}/narralens/personal-v1.env`
   （可用 `NARRALENS_PERSONAL_CONFIGURATION_FILE` 显式指到别处）。同时，本次启动在 Linux shell 里已经声明的同名变量**照旧有效并覆盖文件**（文件是持久声明，环境是本次显式声明）。
2. **来源不靠 exec shell 文本拼接。** 文件由 `tools/narration-startup-probe.ts` **当数据解析**：每行必须是 `NAME=VALUE`（允许 `export NAME=VALUE`、允许一对首尾双引号、不做转义/展开/替换），未知变量名、重复名、非赋值行、控制字符一律拒绝并只报行号。全文没有 `source`/`eval`/反引号/字符串拼接成命令；`$(id)`、反引号、`$HOME` 原样成为字面值（有测试断言）。文件必须是本操作者的私有普通文件（拒绝符号链接、非本人属主、组/其他可写、>64 KiB）。
3. **显式传入已有隔离单元。** 探针输出 **NUL 分隔的 argv 元素**（`--setenv=NAME=VALUE`），launcher 用 `mapfile -d ''` 收进数组再交给既有 `systemd-run --user` 的 transient unit。**按存在性传递**：六个旁白变量只传实际声明的那些；`NARRALENS_LOCAL_ASSETS_ROOT` 只有在操作者未声明时才用原默认值。值从不进入日志、stderr 或任何输出行。
4. **原默认关闭与诊断遮蔽保留。** 一个旁白变量都没声明时，`readNarrationStartupConfiguration` 仍返回 `undefined`，入口不多传选项、不新增 health，行为与改动前一致；拒绝文案仍只含变量名与形状词（`missing=…` / `invalid=<NAME>(<shape>)`）。
5. **空素材根拒绝。** 解析器现在把「已声明但为空/全空白」判为 `invalid=NARRALENS_LOCAL_ASSETS_ROOT(empty)`（控制字符判 `unusable_shape`），`start-runtime.ts` 改用**已校验的 `narration.sourceRoot`** 装配 `localAssets`，不再对原始字符串做真值判断 ⇒ 不再出现「声明了却被悄悄装配成关闭」。
6. **旧实例安全指纹。** 运行中的 runtime 在 `beginRuntime` 之后、打开监听之前，向 runtime root 写私有
   `narration-startup-fingerprint.json`：`{format,instance_id,generation,declared,fingerprint}`，`fingerprint` 是规范化配置的 **SHA-256 摘要**（含 baseUrl/voiceId/用途/模型版本/等待/轮询/素材根），**不是值载体**，任何声明值都不发布。
   launcher 现在区分三种结局：
   - **本次自己拉起 unit**（`provisioned=1`）⇒ 不需要比对；
   - **已有实例且指纹一致** ⇒ 复用（原有行为）；
   - **指纹不同（`mismatch`）或无法证明（`unverified`：无指纹文件、instance_id/generation 对不上）** ⇒ 打印指引后 **exit 1，绝不自动 stop、不自动重启**，只指向既有安全停止/重开方式。

### MAJOR 5 · loopback 只收字面地址

- `narration-startup-configuration.ts` 与 `draqiva-narration.ts` 的白名单都从 `{127.0.0.1, localhost, [::1]}` 收紧为 **`{127.0.0.1, [::1]}`**。
- `localhost` / `LOCALHOST` / `localhost.` / `[::ffff:127.0.0.1]` 现在在**启动闸**和**adapter 调用期**都被拒绝。
- adapter 侧新增实测：`fetcher` 探针断言 **零请求、零正文、零 attempt 目录** ⇒ 旁白文本没有离开 Host。既有「固定路径 + `redirect:'error'`」不变。
- 因此「仅向 loopback 发送旁白文本」由字面地址直接兑现，不再依赖本 Host 不控制的名称解析。

## 2. 操作说明（改后）

**启用旁白**（两种等价的惯用来源，环境优先于文件）：

```sh
# A. 惯用本机配置文件：~/.config/narralens/personal-v1.env（0600，本人属主）
NARRALENS_NARRATION_BASE_URL=http://127.0.0.1:8090
NARRALENS_NARRATION_VOICE_ID=<voice_id>
NARRALENS_NARRATION_AUTHORIZATION_PURPOSE=<purpose>
NARRALENS_NARRATION_MODEL_REVISION=<revision>
# 可选：NARRALENS_NARRATION_WAIT_MS / NARRALENS_NARRATION_POLL_MS
# 可选：NARRALENS_LOCAL_ASSETS_ROOT=<绝对路径>（声明了就必须非空）

# B. 本次启动在 shell 里显式声明同名变量（覆盖文件）
```

**启动**：仍是 `bash tools/launch-personal-v1.sh start`（Windows 入口 `Narralens-Personal-V1.cmd` → `tools/windows/Start-Personal-V1.ps1` 不变）。未声明任何旁白变量 ⇒ 与改动前完全一致。

**配置被拒绝时**：launcher 在拉起任何 unit 之前就退出 `2`，stderr 一行 `NARRALENS_PERSONAL_NARRATION_CONFIGURATION_REFUSED:INVALID_NARRATION_CONFIGURATION:<detail>`（只有变量名与形状词）；runtime root 不被创建，unit 不被创建。

**已有实例与新配置不一致时**：launcher 退出 `1`，并打印既有安全停止/重开方式（`stop` → `start`）。**不会自动停止，也不会自动重启**。`unverified` 表示运行中的实例拿不出可核对的指纹（例如它早于本次改动启动），同样按「先停再开」处理。

**Windows 入口**：`Start-Personal-V1.ps1` 现在把 launcher 的**固定安全行**（拒绝行与上述指引行，按白名单前缀过滤）随异常抛出，不再只给一句「inspect var/personal-startup」。任何声明值都不会被打印。

## 3. 实测

命令 1（本次拥有的四个套件）：

```sh
VITEST_MAX_WORKERS=1 ./node_modules/.bin/vitest run --maxWorkers=1 --no-file-parallelism \
  tests/agent-driven/integration/narration-startup-entry.test.ts \
  tests/agent-driven/media/draqiva-narration.test.ts \
  tests/agent-driven/media/narration-adapter-ledger.test.ts \
  tests/agent-driven/media/narration-ledger.test.ts
```

结果：**exit 0**，`Test Files 4 passed (4)`，`Tests 50 passed (50)`，90.31 s。

命令 2：`npx tsc --noEmit` → **exit 0**。
命令 3：`bash -n tools/launch-personal-v1.sh` → 通过。

### 启动配置与启动器（`narration-startup-entry.test.ts`，17 项）

- 解析器：未声明 ⇒ `undefined`；部分声明点名缺失项；`localhost`/`LOCALHOST`/`localhost.`/`[::ffff:127.0.0.1]` 等 12 种写法全部拒绝且不回显；`127.0.0.1` 与 `[::1]` 接受；**空/全空白素材根 → `invalid=NARRALENS_LOCAL_ASSETS_ROOT(empty)`**，控制字符 → `unusable_shape`；声明根被 trim 后返回。
- **安全指纹**：`{declared:false,fingerprint:null}`；同一声明同摘要；换 voice / 模型 / 用途 / 端口 / wait / poll / 素材根各自得到不同摘要；摘要中不含任何声明值。
- **配置文件按数据解析**：`export` 前缀、一对双引号、注释与空行；`$(id);\`id\`;$HOME` 保持字面；未知名/重复名/非赋值行/控制字符各自按行号拒绝；可声明名单冻结为六个旁白变量 + 素材根。
- **真实子进程入口**（4 次 spawn，全部在 runtime 打开之前被拒，无监听、无数据库、无 instance 文件，目录 `[]`）：部分声明、非 loopback、**`localhost`**、**空素材根**；完整声明通过闸后在本次 spawn 不持有的 runtime 锁处失败，stderr 不含任何私有值。
- **探针 `plan`**：文件 + 本次启动环境（环境覆盖文件）；操作者声明的素材根不被默认值覆盖；一个都没声明时只输出默认素材根；每个声明变量一个 NUL 分隔 argv 元素。
- **探针拒绝**：空素材根、`localhost`、不可用声档、部分声明 → **exit 2**、stdout 空、stderr 不含任何声明值；`0644` 文件可用、`0666` 文件被 `not_a_private_regular_file` 拒绝且不回显值。
- **探针 `compare`**：无指纹文件 → `unverified`；无旁白实例 vs 无旁白声明 → `match`；同一实例 vs 新声明旁白 → `mismatch`；generation 不同 → `unverified`；同一声明换素材根 → `mismatch`。
- **真实 launcher**（`bash tools/launch-personal-v1.sh start`，3 次）：三种坏声明都 **exit 2**，stdout 空，stderr 含 `The narration configuration was refused; nothing was started.`，且 **runtime root 未被创建**（`readdir` 得 `ENOENT`）。测试使用临时持有目录，退出后无 `holding-*` 残留。

### adapter（`draqiva-narration.test.ts`，17 项）

新增「非字面 loopback 一律拒绝且不发送任何东西」：`fetcher` 探针记录到的请求数为 `[]`，`attempt-0` 目录不存在。既有 16 项（含 `http://127.0.0.1` 真实 fixture 的完整提交/回放/对账）全部继续通过。

## 4. NOT_RUN / 未覆盖

- **NOT_RUN**：真实 Draqiva / CosyVoice3 / ComfyUI 服务；任何 GPU、渲染或真实媒体路径。
- **NOT_RUN**：用真实 launcher 起一个完整 runtime、真实 transient unit、真实 `systemd-run`（本次只走拒绝路径与探针，未启动或干预任何既有服务；既有服务保持不动）。
- **NOT_RUN**：`unverified`/`mismatch` 在**真实运行中实例**上的端到端（需要先有一个真实 listening 的 runtime）。判定逻辑用 fixture 写的私有指纹文件 + 真实 `status` 载荷形状覆盖。
- **NOT_RUN**：Windows 入口 `Start-Personal-V1.ps1` 的实际执行（无 PowerShell 运行环境）；仅做静态改写与白名单过滤设计。
- **NOT_RUN**：真实 Host 同库重启后的指纹一致性。
- **未覆盖**：配置文件里出现的相对素材根路径在 unit 与 launcher 两侧的一致性（两侧拿到的是同一个声明字符串，摘要按声明串计算；实际落地由既有 `resolve()` 决定）。

## 5. 观察到的、**不属于本票**的失败（未修、未触碰）

`tests/agent-driven/integration/narration-candidate-gateway.test.ts` 在本轮期间被**另一窗口**持续修改（一次运行内用例数从 5 变到 14），实测 **3 项失败**：

- `publishes a receipt-confirmed candidate …`：`local-source-files.read` 返回 `items` 为 `[]`（候选枚举，属 MAJOR 4 素材归属票的落点 `narration-candidate-path.ts`）。
- `gives a known terminal task a Host-minted successor …`：期望 500 得到 503（属 B2 / MAJOR 1 恢复票）。
- `re-checks the authority before the irreversible submission …`：期望 `unrecorded` 得到 `undefined`（属 B2 恢复票）。

这三项均不经过本轮改动的任何文件（`narration-candidate.ts`、`creation-application.ts` 旁白分支、`asset-inventory.ts` 均为其他窗口所有），且与本轮改动的两个 seam（loopback 字面量、启动配置/指纹）无关；本轮未读写这些文件，也未试图让它们变绿。

## 6. 留给 MAIN 的 OPEN

1. `unverified` 的处置是「先停再开」。早于本次改动启动的实例没有指纹文件，因此第一次点启动会被要求重开一次；这是有意的安全方向（不自动停止），若 MAIN 认为需要更温和的降级（例如对未声明旁白的情况放宽），需明确给出规则。
2. 本轮把 `NARRALENS_LOCAL_ASSETS_ROOT` 的默认值判断从 launcher 的 `export` 改为探针的「未声明才默认」，行为等价；`NARRALENS_DELIVERY_ROOT` 保持原样（始终默认值），未纳入配置来源。
3. 配置文件与本次启动环境同名冲突时采用「环境覆盖文件」；若 MAIN 要求冲突即拒绝，需要另行指示。
4. 报告与 `worker_done` 由实现者发出，**不构成独立外审或全阶段 PASS**；MAJOR 5 提到的「Draqiva → ComfyUI 第二跳位置」仍需实际链路的两跳地址与独占服务配置事实，本轮未涉及。
