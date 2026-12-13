# NL-011 v2 Host 内受控验收 · 第九轮：把验收的**构成**补上（真实材料、真实 Script/Storyboard、真实预览腿）（新候选 h4）

票 task_4649324036ad / dispatch ctx_218ae75d5985 / terminal term_13a4437c-eb9a-41cb-aac8-7e7936ce30bb。
上一轮（第八轮）的回执是 `NL011_V2_HOST_DRIVER_CONTENTION_ROUND8_RECEIPT.md`（票 task_a55be0aa0dca / ctx_80b6af0195e9）。

**本轮做了什么**：第八轮 h3 被 MAIN 独立冻结并**跑过一次**（exit 1），它**证明了四生产者争用没有发生**。
本轮**没有**把它当成生产缺陷，而是**沿真实路径把验收的「构成」补齐**，并把补齐之后的东西**写进守卫与变异**，
使「构成不全」在下一轮里**红得出来**。

① **根因**：新建的项目 A 只有 `brief` 这一个载体（`input_refs=0`）。旧的 `readProjectFacts` 索要创建路径**从来不会**生产的
Script 与 Storyboard，于是真实的 created-task 路由没有输入可命名 → **没有任务 job** → 没有 `SOURCE_ONLY` →
**Host 自己的预览 worker 没有输出可转成预览 job** ⇒ 四个生产者里只到得了一个。这是**驱动自己的构成缺陷**，不是生产缺陷。
② **最小有效构成**（全部走**真实公开/内部生产入口**）：项目 A 建好并结算 → 用 trusted-UI 的本地材料路由注册一段
3 秒诊断视频与 3 秒诊断旁白 → 用真实 intake 路由把 brief 更新成**命名这两个资产**的版本 → 在**agent 通道**上中继内容决定
（Host 自己算出的 `decision.input_digest` 就是闭包）→ 用真实 artifact 路由发布 Script（`input_refs: []`）与
Storyboard（`input_refs: [script.ref]`）→ 准备并授权 run → 用真实 v2 任务入口 POST `assemble_draft` 任务
（`input_refs: [script.ref, storyboard.ref]`、`execution.input_digest = 闭包`）。**没有**插假 job，**没有**直接写 job/state 表。
③ **被强制的节拍顺序**（本轮最硬的发现）：全局媒体队列的**头**是「从未领过媒体 job 的那个项目」的 job。项目 B 从没领过，
所以它的创建 job **排在任务 job 之前**；一旦创建 job 先拿到槽，它就**永远占着**，任务永远不结算、预览永远不入队。
因此**任务必须先握住槽**，项目 B 才被创建（这一拍就叫「持槽」）。
④ **新的守卫**：`judgeComposition`（材料齐不齐、任务输入齐不齐、`SOURCE_ONLY` 齐不齐、预览与回执齐不齐）、
`the_task_and_preview_inputs_are_complete` 这条具名判决、以及一条把「等待者不许花掉 attempt、不许持有 lease」单独钉住的用例。
⑤ **14 条新变异**（61 → **75**）与 **8 条新用例**（构成用例 7 条 + 判据用例 1 条）；**75 条全部 exit≠0、全部逐字节还原、归因全部 exact、`failures: []`**。

**证据边界**：聚焦套件 **10 个文件 133 例**全绿（exit 0）；驱动类型检查 0；根类型检查 0；变异 **75 条**全部红、全部还原、
归因 exact 75/75、`failures: []`；h4 的 build / prepare / capture / 闭包负控 / 逐字节一致 / **PLAN** 各自 exit 0。
**全新候选 h4**（`nl011-v2-candidate-077d81bf20ddfd03`）已构造、prepare、capture（`independently_frozen: false`、
`frozen_by: null`），**未被执行**：PLAN 恰好被那一条「源 pin 未被独立验收冻结」挡住，其余 preflight 全绿。
证据目录有**确定的校验清单** `round9-evidence/SHA256SUMS.txt`（**21 条**，`sha256sum -c` 全 OK，清单自身的 sha 记在 §6.3），
另有**嵌套清单** `round9-evidence/mutation-reports/SHA256SUMS.txt`（**150 条**＝75 个 JSON + 75 个控制台日志，全部 OK）。
**h3、h2、g、f 与全部更早的失败证据一个字节没动**（§6.4 逐条核对）。

**本 lane 不签独立外审、不签 NL-011 PASS、不签全阶段 PASS**：h4 的 `independently_frozen` 仍是 false，`frozen_by` 仍是 null。
h4 的**独立冻结与独立复核留给 MAIN**；本 lane 只交候选、证据与剩下没被证明的部分。

**429 情况**：本轮**没有遇到 429**，全程没有额度中断、没有写 `HANDOFF.md`、没有任何子进程被因此打断。

---

## 1. 根因：第八轮 h3 的失败是**驱动的构成**缺陷，不是生产缺陷

### 1.1 现场（第八轮，不可重跑，只读引用）

- h3 候选 `nl011-v2-candidate-d4f4308c0085ba2f` 被独立冻结并**跑过一次**，`round8-freeze/controlled-execute.log`
  的 sha256 = `bdc18b0beae60d95bf8db4aa4cd07f40e4dc04728e9735d7272ecc985b64e7f7`，该次执行 **exit 1**，
  结论是「四生产者争用**没有**发生」。
- h3 的准备副本账本 `/tmp/nl011-v2prep.2026-12-10h3/runtime/host.sqlite`
  sha256 = `4ccf450c1cc4eb6cd8299c2d00e266706d616dd5d3bc5338f177653f0706fcce`；
  h3 的候选账本 `/tmp/nl011-v2cand.2026-12-10h3/runtime/host.sqlite`
  sha256 = `20d858b2c0f4110850c3a19263bb6918adff172eba612107336cc1f8e8e0059f`（**没有被跑过、没有被改过**）。
  本轮**只读**打开过这两个库，见 §6.4。

### 1.2 根因（沿真实路径追出来的）

新建项目 A 在真实创建路径上**只持有它的 `brief` 载体**。旧的 `readProjectFacts` 索要 Script 与 Storyboard，
于是：

| 环节 | 真实要求 | 第八轮驱动给的 | 结果 |
| --- | --- | --- | --- |
| created-task 路由 | `input_refs` 必须**命名** Script + Storyboard | 空（`input_refs=0`） | 任务**没有生成 job** |
| 任务输出 | 结算成 `SOURCE_ONLY` 并写 `created_prepared_source` | 没有任务 job | **没有 `SOURCE_ONLY`** |
| Host 预览 worker | 把 `SOURCE_ONLY` 的准备源转成**预览 job** | 没有 `SOURCE_ONLY` | **没有预览 job** |
| 四生产者争用 | 四个角色各自持有 job、互相抢**容量 1** 的槽 | 只到得一个 | **争用没发生**，h3 exit 1 |

### 1.3 为什么这不是生产缺陷（本轮的判断与依据）

追的是**真实路由**而不是副本：真实 created-task 路由要 Script + Storyboard 是**契约**（`CreatedTaskGate.assertCurrent`：
`request.input_refs.length === 2` 且 kind 为 script + storyboard），真实创建路径只写 `brief` 是**事实**。
两者之间**没有缺口**——缺的是**驱动**没把 Script/Storyboard **造出来**。所以：

- 本轮**没有改任何生产代码**（§2.1 的文件表里没有 `src/`、`contracts/` 下的任何文件）；
- 若追踪证明某个具体的生产缺陷，才允许改并配一条聚焦回归；**本轮没有找到这样的缺陷**。

### 1.4 最小有效的项目 A 构成（全部走真实入口，**不插假 job、不直接写 job/state 表**）

| 步 | 走哪条真实入口 | 提供什么 |
| --- | --- | --- |
| 0 | `POST /api/agent/v1/projects`（真实 v2 创建入口） | 项目 A；**等它结算**（`active_commit` + `creation.sourceFact`） |
| 1 | `GET /api/ui/v1/projects/:id/local-source-files` → `POST …/local-assets`（**trusted UI** 通道） | 注册 `acceptance-video.mp4`（video）与 `acceptance-narration.wav`（audio）；**registry 自己**给出 `asset_id` / `rights_ref` / `registration_digest` |
| 2 | `POST /api/agent/v1/intakes`（`base_version` = **当前 head 版本**，创建后是 1） | 把 brief 更新成**命名这两个资产**的版本（`local_asset_ids` / `narration_asset_id` / `material_strategy`）；`script_ref` 仍为 null |
| 3 | `POST /api/agent/v1/content-decisions`（**agent** 通道，`source = "driver_relay"`） | 中继内容决定；**Host 自己**算出的 `decision.input_digest` 就是闭包（驱动只**核对**，不自己造） |
| 4 | `POST /api/agent/v1/projects/:id/artifacts` | 发布 Script（`input_refs: []`）与 Storyboard（`input_refs: [script.ref]`）；storyboard 的 shot paragraph 必须落在**它声明的那个 Script** 的段落里，shot 的 asset 必须落在**当前 brief** 的 `local_asset_ids` 里 |
| 5 | `POST /api/agent/v1/projects/:id/runs` | 准备并授权 run（`local-short-film`；style 引用必须是 `brief` 载体，且只有 **style** 被比对） |
| 6 | `POST /api/agent/v1/projects/:id/tasks`（真实 v2 任务入口） | `assemble_draft`，`input_refs: [script.ref, storyboard.ref]`，`execution.input_digest = 闭包`，`step_id: "sample"` |

**诊断材料是真做的，不是塞进去的**：3 秒 320×180 的 H.264 视频与 3 秒 48 kHz 旁白由 ffmpeg 合成，
用 ffprobe **实测**帧数（各 90 帧），与旁白的帧数一致（`planNativeDraft` 要求 `narration.duration_frames === totalFrames`）。
资产登记走的是**真实注册表**，所以 `asset_id` / `rights_ref` 是 Host 自己的事实，不是本 lane 编的。

### 1.5 第二个独立缺陷（第八轮同一处）：模板的执行时长策略

第八轮用 `template_id: "personal-short-film"` 准备 run，而该模板注册的**执行时长策略**要求 storyboard 帧数落在
**1800..5400**（`personal-*` 模板才有这个界），90 帧的诊断草稿**永远**过不了。本轮改用 **`local-short-film`**（LEGACY），
它**没有**这个界。这是**第二个**独立于「构成」的缺陷，两个都只出在驱动侧。

---

## 2. 本轮改动：改了什么、为什么

### 2.1 文件表（本轮**动过**的文件）

| 文件 | 改了什么 | 为什么 |
| --- | --- | --- |
| `nl011-v2-materialize-host-driver.ts` | 新增 `composeProjectA` / `registerDiagnosticMedia` / `updateIntakeWithAssets` / `relayContentDecision` / `publishDraftArtifacts` / `postDraftTask` / `waitForJobHoldingSlot` / `findPreviewJob`；新的节拍顺序（**持槽**那一拍）；模板改 `local-short-film`；`contentDecisionBody` 加 `projectId` | §1.2 的根因与 §3 的强制顺序 |
| `nl011-v2-materialize-host-verdicts.ts` | 新增 `CompositionFacts` 与 `judgeComposition`；`evaluateRound` 新增具名判决 `the_task_and_preview_inputs_are_complete` | 构成不全要**红**，不能被别的东西盖住 |
| `nl011-v2-materialize-host-guards.ts` | `AcceptanceSheet.composition.local_assets` 增 `registered: number` 与 `diagnostic_media[]`；`readSheet` **严格**校验（非空数组、字段形状、sha256 `/^[a-f0-9]{64}$/`、`duration_frames ≥ 1`、**视频与音频都必须有**） | 读表器必须 fail-closed：材料不全就别让它进 round |
| `nl011-v2-materialize-host-prepare.ts` | 新增 `writeDiagnosticMedia`（ffmpeg 合成视频+旁白）、`probeVideoFrames` / `probeAudioFrames`（ffprobe 实测帧数）；实测帧数必须**各等于 90**，否则 prepare 抛错；媒体写进 `<prep>/runtime/local-assets/source`（目录 0700）；sheet 的 `local_assets` 带上 `registered` 与 `diagnostic_media` | §1.4 的材料必须是**真做的**、**实测的** |
| `nl011-v2-isolated-host.ts` | 新增 `ACCEPTANCE_SHOT_FRAMES = {s1:31, s2:29, s3:30}`、`ACCEPTANCE_TOTAL_FRAMES = 90`、`acceptanceScriptContent()`、`acceptanceStoryboardContent(videoAssetId)`、`localAssetRegistrationBody(...)`、`artifactPutBody(...)`、`acceptanceBriefWithAssets(base, assets)` | 一份**可复算**的最小构成事实 |
| `nl011-v2-guards-mutations.py` | 锚点更新（驱动那一条）+ **14 条新变异**（61 → **75**） | 每条新判据都要有一条会红的变异 |
| `tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts` | 新增 1 条用例（两个**不同生产者**的等待者，避免跨生产者的规则混淆 attempt/lease 这条规则）；40 条 | 「等待者花了 attempt 或持有 lease ⇒ 它不是等待，是竞争」 |
| `tests/agent-driven/integration/nl-011-v2-acceptance-composition.test.ts` | **新建**，7 条 | 构成事实要对着**生产自己的类**（`validateAgentDefinition`、`assertBriefConsistency`、`styleDigest`）校验 |

### 2.2 没有改的东西（明写出来）

- **生产代码一个字节没动**：`src/`、`contracts/`、`fixtures/d1-30s`、`docs/agent-driven-v1/cp-a0` 与 **h3（第八轮）基线逐字节相同**
  （§5.1 第 12 步，四次 `diff -rq` 全部 exit 0）。本轮**没有**找到具体的生产缺陷（§1.3）。
- h3 / h2 / g / f、全部更早的证据、79 秒与 21:43 的视频产物、用户文件：本轮**未动**（§6.4 逐条核对）。
- **没有** `NL011_ACCEPTANCE_EXECUTE=1`；**没有** freeze/签名；**没有**媒体渲染 / GPU / provider 调用 / 浏览器 / UI /
  生产根的写 / 桌面交互。

---

## 3. 被强制的节拍顺序：任务必须**先握住槽**

全局媒体队列的头规则是：**头 = 从未领过媒体 job 的那个项目的 job**。项目 B 从没领过，所以它的创建 job
**排在**项目 A 的任务 job **之前**。

| 若这样排 | 会发生什么 |
| --- | --- |
| 项目 B 先创建 → 它的创建 job 先拿到槽 → 停在 `after_lease`（**占着**） | 任务永远排不上 → 永不结算 → 没有 `SOURCE_ONLY` → 预览永不入队 ⇒ 又是「争用没发生」 |
| **任务先握住槽 → 再创建项目 B** | 项目 B 的创建 job 排着（`queued`、attempt 0、无 lease）；任务结算成 `SOURCE_ONLY`；**预览 worker** 入队预览 job；然后创建生产者拿到头并 park |

所以驱动里加了一拍 `waitForJobHoldingSlot`：在**创建项目 B 之前**读一次账本，确认**任务自己的 job 已经是 `running`
且持有 lease**；不是 ⇒ 直接判「没抢到槽」。park 也**在这一拍之后**才 arm（park 只能被「唯一可能到达它的那条 job」触发，
而那条 job 在任务持槽时**领不到**）。

**由此还得到一个便宜的结论**：预览 worker **不带 `expectJobId` 地领**（它不指名要哪个 job），而任务 worker **带
`expectJobId`** 地领。所以一旦项目 B 的 job 排到队头，预览 worker 领到的会是 `NOT_YOURS`（别人的头）而不是抢走——
**四个生产者争同一个容量 1 的槽**这件事，只靠「头是谁」就能造成。

---

## 4. 新的守卫：缺一个生产者、输入不全、等待者不干净

### 4.1 `judgeComposition`（`nl011-v2-materialize-host-verdicts.ts`）

它一次判**十六件事**（下面按十四行列出，两两成对的那两行各算两件），缺一件就红：

1. 注册的本地资产里**有**一个 video；
2. **有**一个 audio（旁白）；
3. 任务输入里有 **script**；
4. 任务输入里有 **storyboard**；
5. `task_input_count === 2`；
6. run 批准的输入里有 script；
7. run 批准的输入里有 storyboard；
8. 任务 job 的 state 是 `succeeded`；
9. 任务 job 的 `terminal_reason` 是 `SOURCE_ONLY`；
10. 准备源**存在**且帧数 ≥ 1；
11. 预览 job **绑在**任务自己的准备源上；
12. 预览的父级 `terminal_reason` 是 `SOURCE_ONLY`；
13. 预览**有回执**；
14. 回执的 parts 里**有** `preview`、`narration`、`subtitles`。

它进 `evaluateRound` 的具名判决是 **`the_task_and_preview_inputs_are_complete`**（第 14 条判决，与既有的 13 条并列）。

### 4.2 读表器必须 fail-closed（`nl011-v2-materialize-host-guards.ts`）

`composition.local_assets.diagnostic_media` 现在**必须**非空、每个元素字段形状正确、`sha256` 是 64 位小写十六进制、
`duration_frames ≥ 1`，并且**视频与音频都要被点名**；否则 `FIELD_INVALID:composition.local_assets.diagnostic_media[.field]`。
（这条不是「材料齐不齐」的判据的替代品——**材料齐不齐**由 §4.1 判；读表器只管「这张表本身可不可信」。）

### 4.3 等待者不许花 attempt、不许持有 lease

判决 `waiting_producers_cost_no_attempt_and_no_lease` **本来就在**（第八轮就有）；本轮补的是**一条把它单独钉住的用例**：
把两个**不同生产者**的等待者放进同一个争用观测里（这样「跨生产者的规则」不会把「attempt/lease 的规则」盖住）：

- 有等待者 `attempt = 1` ⇒ 红：它**已经花掉了一次尝试**，它不是等待，是**在竞争**；
- 有等待者持有 lease ⇒ 红：持有 lease 的**不是等待者**；
- 两个干净的等待者（attempt 0、无 lease）⇒ 绿。

### 4.4 14 条新变异（`nl011-v2-guards-mutations.py`，61 → 75）

| 变异 | 它要证明的 |
| --- | --- |
| `composition-verdict-always-ok` | 构成判据**不是**恒真 |
| `the-missing-narration-is-not-a-missing-narration` | 缺旁白要红 |
| `the-preview-may-come-from-another-source` | 预览必须绑在**任务自己的**准备源上 |
| `the-task-may-name-one-input` | 任务必须**两个**输入 |
| `the-task-may-end-as-something-else` | 任务必须结算成 `SOURCE_ONLY` |
| `a-producer-may-own-no-job` | 每个生产者**必须**持有 job |
| `a-producer-may-not-be-observed-at-all` | 生产者**不许**观测不到 |
| `an-output-may-be-missing` | 每个生产者的输出**必须**在 |
| `an-unobserved-producer-may-have-an-output` | 没观测到的生产者不许「有输出」 |
| `a-waiter-may-spend-an-attempt` | 等待者不许花 attempt |
| `a-waiter-may-hold-a-lease` | 等待者不许持 lease |
| `the-sheet-does-not-check-the-digest-of-the-media` | 读表器要查媒体的 sha256 |
| `the-sheet-does-not-check-the-frames-of-the-media` | 读表器要查媒体的帧数 |
| `the-sheet-does-not-need-a-narration` | 读表器必须**点名**旁白 |

另外，`sheet-reader-never-refuses` 这条既有变异的 `expected_red` **扩了一条**（新的表用例也会在它下面变红），
这**不是**放宽归因，是把新用例登记进它**该**红的清单。

---

## 5. 本轮跑过的命令与退出码（全部逐条）

### 5.1 最终那一遍（干净字节）

| # | 命令 | 退出码 | 区间 | 备注 |
| --- | --- | --- | --- | --- |
| 1 | `python3 -u …/nl011-v2-guards-mutations.py --out …/round9-evidence/mutation-report.json --reports-dir …/round9-evidence/mutation-reports` | **0** | 14:55:20–15:03:14 | 归因自检 exit 0；**75 条**变异：全部 exit 1、全部逐字节还原、归因 **exact 75/75**、`failures: []` |
| 2 | `node …/nl011-v2-candidate-build.mjs --root /tmp/nl011-v2cand.2026-12-10h4 --port 39440` | **0** | 15:03:32–15:04:04 | h4 候选；14482 文件 / 676 链接 / 0 逃逸 |
| 3 | `env NL011_BASE_ROOT=… NL011_PREP_ROOT=/tmp/nl011-v2prep.2026-12-10h4 NL011_KEEP_PREP=1 node --import tsx …/nl011-v2-materialize-host-prepare.ts prepare` | **0** | 15:04:12–15:04:35 | h4 的准备副本；闭包 4623 条 / 104 包 |
| 4 | `node …/nl011-v2-candidate-capture.mjs --candidate … --prep …` | **0** | 15:04:43 | **未签名**：`independently_frozen: false`、`frozen_by: null` |
| 5 | 驱动 **PLAN**（**不执行**，`NL011_ACCEPTANCE_EXECUTE` 未设），从**准备副本**里跑 | **0** | 15:05:05–15:05:06 | 19 条检查，恰好 **1 条 execute 不过**（源 pin 未被独立验收冻结） |
| 6 | `node …/nl011-v2-closure-mutations.mjs --prep …` | **0** | 15:05:16–15:05:46 | **5 组**：mutated=yes restored=true refused=true |
| 7 | `python3 …/nl011-v2-prep-coherence.py /tmp/nl011-v2prep.2026-12-10h4` | **0** | 15:05:49–15:05:50 | **388 文件 0 差异**（准备副本 == 检出） |
| 8 | `node …/round9-evidence/readback.mjs`（**h4 候选**账本） | **0** | 15:05:58 | 只读 |
| 9 | `node …/round9-evidence/readback.mjs`（**h4 准备副本**账本） | **0** | 15:05:58 | 只读 |
| 10 | `node /tmp/nl011-r9-capture-integrity.mjs`（捕获件完整性复核） | **0** | 15:08:22 | 两份捕获件 sha 相同；`independently_frozen=false`、`frozen_by=null`；**检查器自己给退出码** |
| 11 | 驱动 **PLAN**，**再跑一次**（只为把退出码记进日志） | **0** | 15:11:34 | 日志 `h4-driver-plan-exit-capture.log`；**正文与第 5 步逐字相同**（只有 pid 不同，`diff` 已核） |
| 12 | `diff -rq <树> /tmp/nl011-v2prep.2026-12-10h3/repo/<树>`，对 `src`、`contracts`、`fixtures/d1-30s`、`docs/agent-driven-v1/cp-a0` 各一次 | **0 / 0 / 0 / 0** | 15:15:32–15:15:34 | 四棵生产树与 **h3（第八轮）基线逐字节相同** ⇒ **本轮没有改生产代码**；日志 `round9-evidence/production-trees-unchanged.log` |
| 13 | `npx vitest run --config vitest.config.ts` + **10 个聚焦文件**（**最终一遍**） | **0** | 15:17:13–15:18:26 | **133 passed（10 files）**；日志 `round9-evidence/focused-tests.log` |
| 14 | `npx tsc -p docs/execution/nl-011-queue-recovery/tsconfig.driver.json --noEmit`（**最终一遍**） | **0** | 15:18:29–15:18:43 | 日志带 COMMAND/START/END/EXIT |
| 15 | `npx tsc --noEmit`（根，**最终一遍**） | **0** | 15:18:43–15:19:08 | 同上 |
| 16 | `bash docs/execution/nl-011-queue-recovery/round9-evidence/make-manifest.sh` | **0** | 15:19 之后 | **21 条目**，`sha256sum -c` 全 OK；清单 sha `3aa92711…` |
| 17 | 同上，**再跑一次**（确定性检查） | **0** | 15:19 之后 | 同一份字节、同一 sha `3aa92711…` |

**字节顺序的说明（诚实边界）**：第 13–15 步（聚焦套件与两次类型检查）跑在 h4 **build 之后**。
但**检出字节在 build（15:03:32）与这些检查之间没有变过**：第 7 步的逐字节一致检查（15:05:49）
证明**准备副本 == 检出**，而准备副本正是 15:03:32 那次 build 拷出来的；变异跑（15:03:14 结束）也已全部还原。
所以**这些检查跑的就是候选被构造出来的那份字节**。

第 13–15 步是**最终一遍**：跑在**本轮每一个文件都写完之后**（15:17–15:19），用来证明**交付时的检出**是绿的。
（15:06–15:08 那一遍结果相同；日志已被最终一遍替换。）

**顺序纪律**：本 lane 自己的命令**串行**执行，**没有任何一次变异与一次干净的 Vitest 套件或类型检查重叠**。

### 5.2 本轮跑红的命令（保留，但不作结论）

| 命令 | 退出码 | 为什么保留 |
| --- | --- | --- |
| `npx tsc --noEmit`（根，**第一次**） | **2** | 新用例里 `validateLocalAssetDefinition` 不给类型参数 ⇒ `T` 默认 `unknown` ⇒ 6 条 `TS18046`。**修法**：显式传 `LocalAssetRegistrationRequest` 并从 `src/contracts/agent-local-assets-types.js` 导入；**复跑 exit 0** |
| 变异锚点检查 | — | 报 `MISSING: the-driver-spells-the-key-out-again`：驱动已改成多行 `projectId: projectId ?? null`。**修法**：改写该变异的 `old`/`new`；**被测代码未变** |
| 聚焦套件（**第一次**，只跑判据那一个文件） | **1** | `TypeError: Cannot read properties of undefined (reading 'complete')`：`judgeContention` 要**三个**参数，我只给了两个。**修法**：用文件自己的 `contention()` 辅助；**复跑 exit 0** |
| 变异跑（**第一次**） | **1** | `FAILURE: sheet-reader-never-refuses: failed but was not expected to: …`：**这是正确行为**——新的表用例合法地也会红。**修法**：把那条用例名补进该变异的 `expected_red`；**复跑 exit 0，75/75 exact** |
| 驱动 **PLAN**（**第一次**，从 **MAIN 检出**而不是准备副本） | **2** | `checkout` 打印成 MAIN 检出、多出一条静态检查不过（`the migrations root is there`）⇒ 静态不过 ⇒ exit 2。**修法**：从 `/tmp/nl011-v2prep.2026-12-10h4/repo` 重跑 ⇒ exit 0 |

这五条的细节在 `round9-evidence/diagnostic-failures.md`。**说明**：那五次跑红的**控制台输出没有**被存成文件，
`diagnostic-failures.md` 是**事后**写的说明（能复查的都已复查），**不是日志**。

---

## 6. SHA256

### 6.1 本轮改动的文件

```
dc5b71471691db203a8ffc5646b9de5fb57f126e8cfc1cb5cf0c076ca51b0c98  docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-driver.ts
f3d8ccd9edf86483ebe6c7f0d83c82e9a944357aa49c98677a196f6357e21cd6  docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-verdicts.ts
3abc22d521f978cc699d78fe954b4038c516b385fd39227a801d7b029df1c2ca  docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-guards.ts
4750f58735b3870cee41538333745d2869db79547069fed6ff39627966a267c0  docs/execution/nl-011-queue-recovery/nl011-v2-materialize-host-prepare.ts
21ba8f572f042041bce2284fb335b5ee3272ee65577af07db8c1c262111dc4a5  docs/execution/nl-011-queue-recovery/nl011-v2-isolated-host.ts
a4124432eaa3f26c3d246dcadb64bf05085aa351d6c873b78740fa2ca2a10536  docs/execution/nl-011-queue-recovery/nl011-v2-guards-mutations.py
f31caddafab050705b93e68a4525a11dc0e707ef641f645e7cad13ac58306406  tests/agent-driven/integration/nl-011-v2-host-verdicts.test.ts
4977d684927cd7d281b9649a43ee9a19d29af2a190543e2dc301ba48929d2258  tests/agent-driven/integration/nl-011-v2-acceptance-composition.test.ts（新建）
```

未改动但列出来（便于对账，本轮只作为变异目标）：`nl011-v2-freeze.ts`、`nl011-v2-owned-roots.mjs`、
`nl011-v2-project-ledger.ts`、`src/host/projects/revision-store.ts`。

### 6.2 候选 h4 的产物

```
3358dbbe041fc72ca00d4836bcfcddcedde14f14e0d99ffd6892f38a09ce1f9c  docs/execution/nl-011-queue-recovery/nl011-v2-candidate-capture.json (= round9-evidence/h4-candidate-capture.json)
a1e87dfea7c846554c9412ab169bf770592f0571bdab4431598020818f423a9d  /tmp/nl011-v2cand.2026-12-10h4/runtime/host.sqlite（h4 候选账本）
a1e87dfea7c846554c9412ab169bf770592f0571bdab4431598020818f423a9d  /tmp/nl011-v2prep.2026-12-10h4/runtime/host.sqlite（h4 准备副本账本；与候选**逐字节相同**）
cc3076a2b540e1c75fa3e70f5fedacd97ef1fde6018cd70422750e9328160187  /tmp/nl011-v2prep.2026-12-10h4/execution-closure.txt（4623 条 / 103 包 / 104 解析）
c11993a27c315df2f55f3825cd2d9b5437b879def8bc68c35dd9543562baa362  /tmp/nl011-v2prep.2026-12-10h4/execution-manifest.txt
db4852eca0f904ce8c52d2fee1a89ecf6f71b1c62a56095a9bc011fb01670224  runner target（tests/fixtures/fake-runner.mjs）
23cfae6d486bb5558e398f8b48069b68c773910cf7eb360e157adb9a83b39bc5  acceptance-video.mp4（4112 字节，**实测 90 帧**）
42c9992dbd4dcfbeaf52790767beb0febee1279ce37e2e46d5cb474bdd8e1a1d  acceptance-narration.wav（288078 字节，**实测 90 帧**）
```

h4 的身份：`candidate = nl011-v2-candidate-077d81bf20ddfd03`；
`migration = mig_0a7bc42f38134a1cb0c2bc539c3f96c0`（`d1-30s → of_d1-30s_4179b536`，source revision 2）；
`comparison = comparison_16f4b9dd_0bb1_4bb1_b8da_5fa0bd6c23f4`（3 个 proposal，segments 1 / 2 / 3）；
`job = job_e7a9550d0dbc41728f78406bad3690fd`（kind `proposal_comparison`，state `succeeded`）；
依赖树 **14482 文件 / 676 链接 / 0 逃逸**；`independently_frozen = false`、`frozen_by = null`。

（`execution-manifest.txt` 的摘要与 h2/h3 相同，因为本轮**没有**动 `src/`、`contracts/`、`docs/agent-driven-v1/cp-a0`、
`fixtures/d1-30s`；闭包摘要不同，因为本轮改了 lane 的运行时文件。）

### 6.3 证据目录

`docs/execution/nl-011-queue-recovery/round9-evidence/`：

- **清单**：`round9-evidence/SHA256SUMS.txt`，**sha256 = `3aa927117d99dd7196d377878b0fe3471a1b3076182fbb10bce4d307b0fe8917`**；
- **嵌套清单**：`round9-evidence/mutation-reports/SHA256SUMS.txt`，
  **sha256 = `65694a35cfa9b95d0847248ad62455c33847260f7cbe8409417070036070ceed`**（**150 条**：75 个 reporter JSON + 75 个控制台日志，`sha256sum -c` 全 OK）；
- 清单**不列自己**（文件装不下自己的摘要），它自己的摘要写在这里，因此清单仍可被钉住；
- 清单是**确定的**：不含时间戳、不含任何随运行变化的内容——**连跑两次得到同一份字节、同一 sha**（`3aa92711…`，已跑两次核对）；
- 清单在**证据目录内**用 `sha256sum -c` 逐条核对：**21 条全部 OK**（相对路径，所以必须在那个目录里跑）；
- 清单的条目**分组并标注**：**evidence（18 条）**、**diagnostic（1 条）**、**helper（2 条）**；末尾另列「本目录里没有被清单列出的文件」。

其中最关键的几条：

```
（mutation-report.json）  75 条变异的完整明细；顶层 failures: []
（mutation-run.log）      最终那一遍变异跑的日志
（h4-driver-plan.log）   PLAN（nothing was started）；19 条检查，1 条 execute 拒绝
（h4-driver-plan-exit-capture.log）  同一份 PLAN 再跑一次，带 EXIT: 0
（h4-candidate-capture.json）        h4 的捕获件，未签名
（h4-capture-integrity-recheck.log） 捕获件完整性，未签名
```

### 6.4 上一轮与更早的证据（**未动**）

| 对象 | sha256 | 核对 |
| --- | --- | --- |
| h3 的**准备副本**账本 | `4ccf450c1cc4eb6cd8299c2d00e266706d616dd5d3bc5338f177653f0706fcce` | **未变**（与 §1.1 一致） |
| h3 的**候选**账本 | `20d858b2c0f4110850c3a19263bb6918adff172eba612107336cc1f8e8e0059f` | **未变**（没被跑过、没被改过） |
| 第八轮受控执行日志 | `bdc18b0beae60d95bf8db4aa4cd07f40e4dc04728e9735d7272ecc985b64e7f7` | **未变** |
| 第八轮冻结捕获件 | `66f09f550532a1093030303af1fed2c4fa30aafaffd26b3520b84eb0c43a7d43` | **未变** |
| 第八轮未签名捕获件（两处） | `96e9c747f9aa2b58614f78ab0a61df78ac148ba586b32630d08bae4b6a3a4cf0` | **未变** |
| 第七轮 h2 捕获件 | `937324e9f3b724ee83d4378598a4b1265228096ec62eeb8f86f7912e17030e81` | **未变** |
| 第六轮 h 捕获件 | `897a7e2e46fb4035d232890fdab972d958313bd634998a78e32464cfa63c88f4` | **未变** |
| g 的冻结捕获件 | `889b1b4fa65b4319bbf855e27d6fe153506eda45ee6641f537372a05e84d0980` | **未变** |
| `round8-evidence/SHA256SUMS.txt` | 27 条 `sha256sum -c` | **全 OK** |
| `round8-freeze/SHA256SUMS.txt` | 5 条 `sha256sum -c` | **全 OK** |
| `src/`、`contracts/`、`fixtures/d1-30s`、`docs/agent-driven-v1/cp-a0` | 与 h3（第八轮）基线 | **逐字节相同**（四次 `diff -rq`，exit 0） |

**捕获工具的固定输出路径**（`docs/execution/nl-011-queue-recovery/nl011-v2-candidate-capture.json`）现在装的是 **h4** 的捕获件
（`3358dbbe…`）——**这是该工具写死的路径**，与第八轮同样的一处改写；h3 的字节完整地保存在
`round8-evidence/round8-candidate-capture.json` 与 `round8-candidate-capture-unsigned.json` 两处。

---

## 7. 失败与 NOT_RUN

**本轮没有跑红的用例、类型检查，也没有遇到 429**（无额度中断、无 `HANDOFF.md`、无被 429 打断的子进程）。
**本轮有五条命令跑红**（§5.2），每一条都跟了修法与复跑：根类型检查（exit 2）、变异锚点检查、聚焦套件（exit 1）、
变异跑（exit 1）、PLAN 跑错目录（exit 2）。复跑全部 exit 0。

**NOT_RUN**（明确没跑、也不由本 lane 跑）：

- 候选 h4 的 **EXECUTE**（MAIN 要求 h4 留着不执行；PLAN 被「源 pin 未被独立验收冻结」挡住，那一条是 MAIN 的动作）；
- h4 的**独立冻结**与**独立复核**（MAIN 的动作；本 lane **不自签**）；
- h3 / h2 / g / f 的任何重跑或改写（字节已在 §6.4 里逐个核对）；
- 媒体渲染 / GPU / provider / 浏览器 / UI / 生产根的写 / 桌面交互；
- 正式库、正式交付根；
- 整仓全量套件（并行 lane 不得跑广域扫描；本轮只跑 **10 个聚焦文件**）；
- `asset_requirement_ids` 的语义匹配（**NOT VERIFIED**，不在本接缝）；
- **真实 Host 返回的逐 clip 资产/摘要映射**（见 §8.1）。

---

## 8. 交还与声明

- 回执：本文件；运行证据在同目录 `round9-evidence/`（**清单** `round9-evidence/SHA256SUMS.txt`，
  sha `3aa927117d99dd7196d377878b0fe3471a1b3076182fbb10bce4d307b0fe8917`，21 条，`sha256sum -c` 全 OK；
  **嵌套清单** `round9-evidence/mutation-reports/SHA256SUMS.txt`，sha
  `65694a35cfa9b95d0847248ad62455c33847260f7cbe8409417070036070ceed`，150 条，全 OK）；
  变异明细在 `round9-evidence/mutation-report.json`（75 行，`failures: []`）。
- **独立复核的请求与结果路径**：请 MAIN 在 **`round9-evidence/h4-candidate-capture.json`**（= 捕获工具的固定路径那一份，
  sha `3358dbbe…`）上签独立冻结，或退回并给出具体条目；签完之后由 MAIN 决定是否开 EXECUTE 那一轮
  （EXECUTE 只在签之后允许）。**本 lane 不签独立外审、不签 NL-011 PASS、不签全阶段 PASS**：
  h4 的 `independently_frozen` 仍是 false，`frozen_by` 仍是 null。
- 本轮**未** reset / stash / push，**未**改 main，**未**动用户与其他 lane 的 dirty 工作；**生产代码一个字节没动**。
- 下一轮开始前请等 MAIN 的固定快照复核与独立复核意见；本 lane 不自行进入下一轮。

### 8.1 残余风险（逐条，都是「没被证明」而不是「被证明不成立」）

| 残余 | 性质 | 本轮做到哪一步 | 谁来动 |
| --- | --- | --- | --- |
| **预览腿要真的渲染**（Chromium + ffmpeg，90 帧 320×180） | **未证实** | 预览 leg 的**代码**路径已接上（等 `SOURCE_ONLY` → 等预览 job → 判回执的 parts），但**这一轮没有跑过**，所以「预览在 15 分钟的 round 时限内跑完」**没有被证明**（`NL011_ACCEPTANCE_DEADLINE_MS` 可以调大） | MAIN 决定是否开 EXECUTE 那一轮并给足时限 |
| **「任务已 running」到「项目 B 的 job 入队」之间的竞态** | **未证实** | 驱动在创建项目 B **之前**读了一次账本确认任务持槽；但两次读之间仍有窗口。**窗口没被证明不存在** | MAIN 决定要不要在 lane 里加更紧的读 |
| **本轮是 3 秒诊断草稿，而 brief 写的是 79 秒** | **范围** | 生产里**没有**任何东西把 `duration_seconds` 绑到 storyboard 的帧数；本轮的比帧数（90）只对**这个合成草稿**成立 | MAIN 先冻结命题再另开票 |
| **概念文字必须装得进原生卡片** | **未证实** | `concept_text` 被**故意写短**（≤ 64 字符）；装配器是否会拒，**没被证明** | MAIN 决定是否另开一票 |
| **brief 载体仍是更新前那份 79 秒 brief** | **诚实边界** | `prepareRun` **只比对 style**，所以这是合法的；但载体与被选中的 intake（第 2 版）**不是同一份**，这一点必须写出来 | MAIN 知悉即可 |
| **`prepareRun` 要求 `rights_authorized`** | **未证实** | brief 的 `rights_refs` 必须能经 `CreatedRunFacts.#rights` / `verifyRightsRef` 解出来；本轮**没有**在受控 lane 里跑过这一段 | EXECUTE 那一轮会暴露它 |
| **`capability_available`** | **未证实** | 需要有效的 capability fingerprint 与 `productionReadiness().available`；本轮**没有**验证过 | EXECUTE 那一轮会暴露它 |
| **真实 Host 返回的逐 clip 资产/摘要映射** | **未证实** | 本轮的新用例覆盖的是**生产自己的类**（`validateAgentDefinition`、`assertBriefConsistency`、`styleDigest`）；**真实 Host 的 clip 映射没有被证明通过** | MAIN 决定是否另开一票去证明它 |
| `asset_requirement_ids` 的语义（要求 → 资产） | **范围** | 明确 **NOT VERIFIED**，不在本接缝；本轮没有碰它 | MAIN 先冻结命题再另开票 |
| **共享工作树有并发写者 ⇒ 变异期间的独占性只是有限证据** | **诚实边界** | 本 lane 自己的命令是串行的；**75 条**变异的 touched file 前后 sha 相同；跑完之后 h4 的准备副本与检出**逐字节一致**（388 文件 0 差异）；但**不能**声称「那段区间里没有别的 writer」 | 需要强独占时，由 MAIN 指定一个可独占的文件/工作树 |
| h4 的 `independently_frozen` 仍是 false、`frozen_by` 仍是 null | **流程** | PLAN 里唯一被挡住的那一条 execute 检查就是它 | MAIN 在 h4 的捕获件上签冻结 |

### 8.2 后续建议（给 MAIN 的可选项，本 lane 不自行执行）

1. 先在 h4 的捕获件上签冻结，再开 EXECUTE 的那一轮；**建议同时把 `NL011_ACCEPTANCE_DEADLINE_MS` 调大**，
   因为预览腿要真渲染，而这一段**没有被证明**能在默认时限内跑完（§8.1 第 1 条）。
2. 独立复核时优先看两处承重点：**§3 的持槽顺序**（队列头规则决定的强制顺序）与 **§4.1 的 `judgeComposition`**
   （十四个判据逐条红得出来）。
3. 若认为「真实 Host 的逐 clip 资产/摘要映射」必须进接缝，请另开一票并冻结命题——本 lane 不把它说成已经通过。
4. 本轮**没有**改生产代码。若在 EXECUTE 那一轮里暴露出具体的生产缺陷（不是驱动构成问题），请另开一票，
   配一条聚焦回归，并保持**有界**的范围。
