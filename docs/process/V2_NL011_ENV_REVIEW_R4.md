# NL-011 R4 修订 · 独立只读复核（原生预览失败复盘 R3）

- 复核者：**未参与此次修订**的独立复核席（Orca Task `task_b1d5aef13532`，Dispatch `ctx_208c24a732dc`）。仅只读、仅项目内。
- 受审件：`docs/process/V2_NL011_RENDER_DIAGNOSIS_R3.md`，声明 SHA-256 `3ef62e551423cdaccc030f7b97633368685b8ed032ea1b191dc4f76fe67835e9` —— **实测一致**。参考件：`docs/process/V2_NL011_E1_RESULT_R3.json`（status `NOT PASS`）。
- 复核时 HEAD `bad423fdfccadcb86747f0795f130b1586055faf`；R7 原件 `ffeebed41…` 未动；本席**未运行任何命令执行路径**（未执行 PLAN/Host/浏览器探针）、未写库、未改仓、未联网、未改 EVID/ISO。

## 结论

**PASS（条件通过）。** 新窗口的命令修订与四项写集声明**可执行**、**落在授权边界内**，且**不妨碍原身份判定**——但必须附带 C-1…C-6 六条必要条件，否则新窗口的原生结果不可被当作对第三窗口的补正或对身份判定的改写。

## 核对

### 1. 命令修订的可执行性

| 修订点 | 核对 | 结论 |
|---|---|---|
| 仅在 E-1 的 `env -i` 中、HOME 之后插入字面量 `PLAYWRIGHT_BROWSERS_PATH=/home/administrator/.cache/ms-playwright` | R7 正文与 `V2_NL011_PLAN_MAPPING.md` 不需改动即可承载该增量（增量件 + 环境变量清单两处） | **可执行** |
| 变量能到达浏览器进程 | `src/host/render/native-renderer.ts:176-202` 的 `ENVIRONMENT_ALLOWLIST` **含 `PLAYWRIGHT_BROWSERS_PATH`**（第 190 行），并由 `workerEnvironment()` 传给 worker（`:660`）⇒ 该变量确实进入渲染子进程 | **成立** |
| 不会联网安装 | `native-renderer.ts:202` 固定 `PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD="1"`；诊断要求"禁止联网安装、禁止修改用户缓存" | **成立** |
| 浏览器形态 | `vendor/openfilm/packages/openfilm/src/host.mjs:222-226` 默认 `headless: true`、`channel: null` ⇒ 用 Playwright 的**默认无头 shell**，与诊断所述一致 | **成立** |
| 隔离 HOME 无缓存 ⇒ ENOENT 机理 | `/tmp/nl011-iso-20261215-1737/home/` 实测为空；`native-render-checkpoints.mjs:87-90` 在无匹配无头目录时抛 `CHECKPOINT_HEADLESS_BROWSER_UNAVAILABLE` | **成立**（根因未被夸大：诊断亦明写"渲染器原始报错未进入任务回执，尚不能断言唯一根因"） |

### 2. 版本锁定（项目内可核）

- 项目内 `vendor/openfilm/packages/openfilm/node_modules/playwright-core/package.json` ⇒ **1.61.1**；同目录 `browsers.json` ⇒ `chromium` revision **1228**、`chromium-headless-shell` revision **1228**、**无 `revisionOverrides`**。
- 因此 `nativeRuntimeIdentity` 的 `revisions` 集合 = {1228}：同一缓存根下的 **1248** 构建被名字过滤器排除 ⇒ 诊断"仅引用匹配的 1228 版"**在机制上成立**（不是靠约定，而是靠版本号过滤）。
- 两个可执行文件的实测摘要与诊断一致：`chrome-headless-shell-linux64/chrome-headless-shell` = `670ba079b75107746ba41abad131180a31a7c7219aa1bd4061fb471f4535d541`；`chromium-1228/chrome-linux64/chrome` = `2d18db9d8608b052b6a552ee00ec1e830f93692e928b65ecc67d693bd33fe801`；二者 `--version` 均报 `149.0.7827.55`。

### 3. 四项写集

| 路径（均在隔离 PREP/runtime） | 实测 | 结论 |
|---|---|---|
| `projects-tasks` | 存在 | **存在且超出 A-5 明列清单** |
| `projects-preview-workspaces` | 存在 | 同上 |
| `projects-preview-objects` | 存在 | 同上 |
| `host.sqlite.pre-personal-v1-<uuid>.sqlite` | 存在（`…9e3808fe-2976-4a26-a902-0a098d19aad2.sqlite`） | 同上 |

四项与 `V2_NL011_E1_RESULT_R3.json` 的 `close.exceptions` **完全一致**（同一四项、同一 uuid）⇒ 诊断的"超出明列清单、X-5 保留例外、不追认"**属实**；新窗口必须在授权的写集里**先列明**这四项。

### 4. 授权边界

| 边界 | 核对 | 结论 |
|---|---|---|
| 本修订不授权执行 | 标题"修订候选，尚未授权执行"；文中"此修订不授权任何运行" | **成立** |
| 新一轮的载体 | 诊断要求"使用全新目录、声明和授权"、"旧窗口已关闭，禁止复用 EVID、重跑 E-1" | **成立**（E1_RESULT 的 `repeat: false`、`terminal_closed: true`） |
| R7 冻结件不被改写 | ENV-22 / ENV-CLOSE-22 与 X-5 的两组新增三联须由**增量件**承载；`capture_env` 的唯一变量白名单须**只增一个名字**（其余仍 `return 64`），MAIN 已在临时副本验证该改法 | **可执行，但增量件必须被钉住**（C-2） |
| 写集 | 新 E-1 的写集须含上述四项；旧窗口的例外**不追认** | **成立**（C-1） |
| 资源与停止 | 保持原 900 秒、两核、单工作负载与资源停止线 | **成立** |
| 不以代理替代原生 | 诊断明写"不能由…替代原生结论"、"用代理通过替代原生结论"被禁 | **成立** |

### 5. 是否妨碍原身份判定

| 面 | 核对 | 结论 |
|---|---|---|
| 判定机制未被改 | 修订只改**环境变量**与**写集声明**；冻结源码、R2 合同、`judgeProxyRendererIdentity`、`nativeRuntimeIdentity` 与 19 行判据均未改 | **不妨碍机制** |
| 第三窗口的原生结论仍在 | `E1_RESULT_R3.json`：status `NOT PASS`；proxy 腿 `BOUND`、native 腿 `REFUSED`（7 条理由）；预览回执 `CAPABILITY_UNAVAILABLE` / `RENDER_FAILED`；五个交付项中预览未产出回执 | **不被新窗口改写**（C-4） |
| 新旧数据的可混用 | 新窗口的 `browsers.bytes_sha256`（`native-render-checkpoints.mjs:94`）将取自**外部只读缓存**，与第三窗口"无可用浏览器"不是同一观测 | **不得互相替代**（C-3） |
| 原身份判定的输入面 | 诊断要求执行前后复算 `nativeRuntimeIdentity` 的 `browsers.bytes_sha256` 与两份可执行文件摘要，任一漂移即停 ⇒ 这是与身份判定直接挂钩的正确控制 | **成立**（C-5） |
| 仍 OPEN 的部分 | `tool.version` 仍 OPEN；原生版本、字幕与解码未证；人工初验仍待 NL-012 | **不因本修订改变**（C-6） |

## 必要条件

- **C-1**：新 E-1 的授权写集**先列明** `projects-tasks`、`projects-preview-workspaces`、`projects-preview-objects` 与那一个 `host.sqlite.pre-personal-v1-<uuid>.sqlite`；第三窗口的例外**不追认**。
- **C-2**：ENV-22 / ENV-CLOSE-22 与 X-5 的两组新增三联由**增量件**承载（R7 不改），`capture_env` 的白名单**只增 `PLAYWRIGHT_BROWSERS_PATH` 一个名字**，其余仍 `return 64`；该增量件须有摘要并被新窗口的授权钉住。
- **C-3**：新窗口从**空根**收证，**不复用**第三窗口的 EVID/三联；新窗口的原生观测是**新数据**，只能在该轮声明的环境下解读。
- **C-4**：代理腿 `BOUND` **不得**替代原生结论；`tool.version` 仍 OPEN ⇒ 任何结果不得报告为普通 PASS 或 H5 PASS。
- **C-5**：执行前后各复算一次 `nativeRuntimeIdentity` 的 `browsers.bytes_sha256` 与两份可执行文件摘要，并**记录实际被选中的 revision**（应仅 1228）；任一漂移即停。
- **C-6**：先做**独立最小浏览器探针**（启动与退出、缺缓存拒绝、异常不进入整轮）；探针与整轮之间不得以代理结果替代原生。

## 未做 / 未运行

未执行 PLAN、Host、浏览器、探针、任何脚本；未写库、未改仓、未联网、未改 EVID/ISO；未签任何运行、冻结或阶段授权；未复核 MAIN 的 F-2 对账结论。
