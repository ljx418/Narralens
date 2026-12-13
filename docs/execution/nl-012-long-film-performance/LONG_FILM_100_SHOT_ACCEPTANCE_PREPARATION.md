# NL-012 · 长片性能验收工程准备清单（100+ 真实镜头）

状态：**准备**。本票只做只读盘点与工程准备，**没有**改生产代码、**没有**下载、**没有**启动渲染、
**没有**起 Chromium、**没有**跑整库。所有结论分【已核验】（附实际命令与原件路径）与【待做】两栏。

- canonical 仓库：`/mnt/c/workspace/videoworkline/Narralens`，分支 `migration/m2.2-coordinator-persistence`，
  HEAD `5bfd7ac68990ea59b5ecb89daeaab958ed5a17a8`（工作树本就有 MAIN 的在途改动，本票只**新增**文件）。
- 本票新增文件：本文件 + `evidence/` 下三份机读证据（见 §10）。
- 上游基准：[`BASELINE_AND_GATE_PREPARATION.md`](./BASELINE_AND_GATE_PREPARATION.md)。

> **追加（2026-12-08，后续票）**：T1 视觉独立性与实际叙事用途复核**已实测**，结论是
> **本清单 §3.3 的 108 窗口方案不满足「100+ 独立镜头」**（实测 98/108 窗口重复、去重后最多 42 个互异窗口）。
> 追加内容见 **§12**（T1 结果摘要）与 **§13**（NL-011 依赖项状态更新）；
> 完整报告见 [`SHOT_INDEPENDENCE_T1_REPORT.md`](./SHOT_INDEPENDENCE_T1_REPORT.md)。
> §1–§11 未因此追加而改动（仅 §3.5 风险 1、§8 表格、§10 索引三处按实测结果就地标注）。
> 本文件仍是**准备清单**，不是验收结论。

---

## 1. 基线复核（本次重新用 ffprobe 只读核对）

| 项 | 值 | 本次怎么核到的 |
| --- | --- | --- |
| 时长 | `1303.166667` s | `ffprobe` 读 `full-film-export.mp4` 的 `format.duration`，exit 0 |
| 视频 | 1920×1080，`30/1`，`nb_frames=39095` | 同一次 ffprobe 的 stream 段 |
| 文件 | `771780177` 字节 | 同一次 ffprobe 的 `format.size` |
| 分镜 | 43 镜 | `chapters-storyboard.json` 的 `shots` 长度 = 43 |
| 字幕 | 448 cue | `chapters-storyboard.json` 的 `subtitle_cues` = 448；`shot-summary.json` 同为 448 |
| 图解 | 32 个 | `chapters-storyboard.json` 的 `explainer_scenes` = 32 |

实际命令（只读、只读容器头，不解码）：

```bash
ffprobe -v error -show_entries format=duration,size,format_name \
  -show_entries stream=index,codec_type,width,height,r_frame_rate,nb_frames \
  -of json docs/execution/nl-005-full-film-continuation/art-rollout-run-01/formal/full-film-export.mp4
# exit 0；duration=1303.166667, size=771780177, v:0 1920x1080 30/1 nb_frames=39095
```

逐章帧数（r8 分镜，`chapters-storyboard.json`）：c01 5237 / c02 6647 / c03 7987 / c04 5724 / c05 6136 /
c06 7364，合计 39095。逐章 cue 数（`shot-summary.json`）：60 / 77 / 91 / 64 / 73 / 83，合计 448。

> 说明：r8 分镜的**章内镜数**是 7/7/8/6/7/8（43 镜）；前期文字计划的**章内段数**
> （`fullfilm-source-map.json` 的 43 个 `paragraph_id`）也是 7/7/8/6/7/8 —— 两者一一对应。
> 前期**片段（clip）**层的章内数是 24/29/35/25/27/32（每段再切成 3–4 个 8 s 片段，共 172，见 §2.5）。
> **本章覆盖表一律以 r8 分镜为准**。

**未做**：本票**没有**重算 `full-film-export.mp4` 的 SHA256（771 MB 重读，避免无谓的整片读盘）。
交付摘要沿用 r8 记录值 `479c6c78fb93da450654bd511f080fc6074289f971a3b638b81ffe68622ca021`
（`full-film-delivery-ready.json`）。

---

## 2. 六章真实资产盘点（本地、合法、可读）

本机「真实内容」分几层，状态差别很大，必须分开讲。

### 2.1 【已核验】已登记在本地 Host 账本里的 58 条资产（55 条视频 + 3 条旁白）

- Host 实例状态目录：`/home/administrator/.local/state/narralens-v1-personal-film-001/`
  （`host.sqlite` + `local-assets/objects/`）。
- r8 六章工程 `project_1c03b5f061d647c0be7a5b1949012184` 在 `created_local_asset` 表里登记了 **58** 条资产。
- **58 个内容寻址 blob 全部在本机存在**（`blob_path_present=true`），**55 条视频全部 ffprobe 读通**（exit 0）。
- 55 条视频合计 **50297 帧 = 1676.567 s @30fps**。
- 身份是双份摘要：`asset_id`（`asset_<40 位 sha1>`）+ blob 文件名（即内容 sha256，`.mp4`/`.wav`）。
  58 条里 `blob_matches_fact_sha256` 全为真，即**账本里的 sha256 与磁盘内容寻址一致**。
- 权利记录在 `chapters-review-media/rights-quality.json`：55 条视频 `license.status=cleared`、
  `commercial_use=true`，并逐条写明来源片（Wikimedia Commons 的标题/作者/许可/链接）；
  3 条 wav 旁白 `commercial_use=false`，标注为「用户授权的本地自有合成语音，不推断发布或商用许可」。
- 机读明细：`evidence/shot_asset_inventory.json`（含每条的 blob 路径、字节数、sha256、许可、来源标签、ffprobe 结果）。

实际命令（只读）：

```bash
python3 - <<'PY'
import sqlite3, json, os
STATE='/home/administrator/.local/state/narralens-v1-personal-film-001'
c=sqlite3.connect(f'file:{STATE}/host.sqlite?mode=ro', uri=True)
rows=c.execute("select asset_id,blob_token,fact_json,fact_sha256 from created_local_asset "
               "where project_id='project_1c03b5f061d647c0be7a5b1949012184' order by asset_id").fetchall()
print(len(rows), 'registered assets')
for aid, blob, fj, fsha in rows:
    f=json.loads(fj); p=os.path.join(STATE,'local-assets','objects',blob)
    print(aid, os.path.exists(p), os.path.getsize(p) if os.path.exists(p) else '-', blob.rsplit('.',1)[0]==f.get('sha256'))
PY
```

### 2.2 【已核验】未采纳 shot 候选 = 15 条登记但未进 r8 分镜的资产

`chapters-storyboard.json` 的 43 个 `asset_id` 与账本比对后：**43 条被采纳，15 条已登记但未被采纳**
（其中 12 条视频 + 3 条 wav 旁白）。这 15 条就是本机现成的「未采纳候选」：

| asset_id | 媒体 | 帧 / 时长 | 字节 | 来源标签里的片名 | 权利 |
| --- | --- | --- | --- | --- | --- |
| `asset_082e1695…9e1e` | mp4 | 1102 / 36.7 s | 11 337 727 | shanghai, shanghai-campus | cleared / 可商用 |
| `asset_0a6f3a55…c06f` | mp4 | 792 / 26.4 s | 8 184 487 | production, shanghai, shanghai-campus | cleared / 可商用 |
| `asset_1acabafb…ecf` | mp4 | 1142 / 38.1 s | 11 669 455 | shanghai, shanghai-campus | cleared / 可商用 |
| `asset_2067ecd4…c6d` | mp4 | 884 / 29.5 s | 9 076 761 | production, shanghai, shanghai-campus, silk-factory | cleared / 可商用 |
| `asset_2e83d3bc…6b2` | mp4 | 1020 / 34.0 s | 10 188 082 | production, shanghai, shanghai-campus, silk-factory | cleared / 可商用 |
| `asset_4558d848…9d2` | mp4 | 1148 / 38.3 s | 11 679 463 | shanghai, shanghai-campus | cleared / 可商用 |
| `asset_62393483…b4c` | mp4 | 1151 / 38.4 s | 11 748 719 | shanghai, shanghai-campus | cleared / 可商用 |
| `asset_82d9e8f3…5d2` | mp4 | 452 / 15.1 s | 4 629 497 | shanghai, shanghai-campus, shipping | cleared / 可商用 |
| `asset_a0270441…f30` | mp4 | 718 / 23.9 s | 7 279 982 | shanghai, shanghai-campus | cleared / 可商用 |
| `asset_dfc83ec5…fbe` | mp4 | 887 / 29.6 s | 9 119 553 | shanghai, shanghai-campus, shipping | cleared / 可商用 |
| `asset_e99917d5…4b7` | mp4 | 963 / 32.1 s | 9 746 498 | shanghai, shanghai-campus | cleared / 可商用 |
| `asset_fc3c24c1…faf` | mp4 | 900 / 30.0 s | 9 227 875 | shanghai, shanghai-campus, shipping, skyline | cleared / 可商用 |
| `asset_811fb801…35b` | wav | 5237 / 174.6 s | 8 379 244 | c01 章旁白（sha256 `4031ab5c…`） | cleared / **不可商用**（自有语音，仅本地） |
| `asset_ab8028ad…78f` | wav | 39095 / 1303.2 s | 62 552 044 | **全片旁白**（sha256 `dff10b57…`，与 `native-check.json` 的 `audio_sha256` 同值） | cleared / **不可商用** |
| `asset_e6251b2f…b8f` | wav | 1703 / 56.8 s | 2 724 844 | 一段旁白 | cleared / **不可商用** |

### 2.3 【已核验】14 条原始来源片在本机**已不可读**

`fullfilm-source-map.json` 与 `render-plan.json` 记录了 14 条原始片的标题、作者、许可、链接、字节与 sha256
（CC BY 3.0 / CC BY 4.0 / CC BY-SA 4.0 / CC0 / 美国政府公有领域），但记录里的路径
（`~/.cache/narralens-first-chapter-r3/assets/*`、`~/.cache/narralens-full-film-sources/*`）
**逐条 `exists=false`**；`~/.cache` 下已**没有任何 `.webm` / `.ogv`**。逐条结论见
`evidence/source_headroom_budget.json` 的 `recorded_path_present_on_this_machine`（14 条全为 `false`）。

> 结论：本机现在「合法可读」的真实内容是 §2.1 的**已登记派生物**，不是原始片。
> 若 MAIN 要求「原始片级」镜头独立性，必须重新下载——本票不下载，列为【待做】。

### 2.4 【已核验】下载过但最终未采用的 5 条来源

`render-plan.json` 的 `unused_source_keys` = `tower` / `hongkong-welding` / `seoul-walk` / `tokyo-phone` /
`hanoi-street`；其中 4 条在 `full-film-preparation/` 留有 `.source.json`（标题/作者/许可/链接/字节，例如
`seoul-walk.source.json` = CC BY 3.0、`hongkong-welding.source.json` = CC BY-SA 4.0）与 contact sheet
（`seoul-walk-contact.jpg` 等），`tower` 只在 key 里留下名字。**要变成可用素材必须重新下载 = 待做**。

### 2.5 【已核验】前期计划层已有 172 个真实片段（计划级候选）

`render-plan.json` 的 6 章共 **172 个 clip**（24/29/35/25/27/32），每个 clip = `source_key` +
`source_offset_seconds` + `crop` + 240 帧（8 s）+ `legacy_clip_id`（`c01-001` …）。
`fullfilm-source-map.json` 的 43 段文字（=r8 的 43 镜）合计同样 172 个 `background_slices`。
其中 **distinct offset = 164**（`us-maintenance` 的 12 个 slice 只有 4 个不同 offset，存在重复）。

14 条来源的覆盖预算（区间并集算法，机读：`evidence/source_headroom_budget.json`）：

- 来源总时长 **1532.07 s**；已被片段覆盖的**并集 742.75 s**；**尚未使用 789.32 s**。
- 若整条来源按 8 s 不重叠切，最多可得 **185** 个窗口（逐条 floor(时长/8) 求和）；只看已覆盖的并集只能得 **87** 个。
- 逐来源明细（含许可、链接、sha256、已用/未用秒数、8 s 窗口上限）在同一份 JSON 里。

### 2.6 盘点小结

| 层 | 本机是否可读 | 是否已登记权利 | 可直接当镜头身份的条数 |
| --- | --- | --- | --- |
| 已登记派生物（§2.1） | 是（58/58 blob 在，55/55 ffprobe 通） | 是 | **55**（其中 12 条是未采纳候选） |
| 原始来源片（§2.3） | **否**（14 条路径全不存在） | 记录在案 | 0（本机） |
| 前期计划片段（§2.5） | 只是计划 | 继承来源许可 | 172 个计划片段（不含字节） |
| 未使用来源（§2.4） | 否 | 记录在案 | 0（本机） |

---

## 3. 怎么得到 100+ 独立内容镜头（可复现的算法与算式）

### 3.1 镜头身份与四条硬规则

新工程的**镜头身份** = （源资产 `asset_id` + 源内容 sha256 + 入点帧 + 出点帧）。

| 规则 | 内容 | 怎么验 |
| --- | --- | --- |
| R1 帧级互斥 | 同一源资产内，任何两镜的帧区间不相交 | 台账生成时断言（本次已跑，见 §3.3） |
| R2 不靠静帧充数 | 每镜是一段**连续的运动画面**，≥240 帧（8 s）；不得把同一静帧登记成多镜 | 台账生成时断言窗口长度；**画面是否真的在动需另外抽样验**（待做） |
| R3 只用已登记权利的素材 | 每镜必须指向账本里 `license.status=cleared` 的资产 | 台账生成时按 `shot_asset_inventory.json` 过滤 |
| R4 复用要标出来 | 每镜记录 `source_asset_id`、`source_sha256`，以及该资产在 r8 里对应哪一镜 | 台账字段 `r8_shot_id` / `adopted_in_r8` |

> R1 只保证「不重复用同一段帧」，**不保证视觉独立**：不同资产可能取自同一条来源片的同一段（见 §3.5 风险 1）。

### 3.2 帧预算（全部是已核验的算式）

- 可用真实帧总量：**50297 帧**（55 条已登记视频）。
- 每镜下限 240 帧 ⇒ 理论上限 `50297 // 240 = 209` 镜；本次实际用了 108 镜。
- **保持时间轴不变**：每章的镜头帧数之和**精确等于** r8 该章帧数
  （5237 / 6647 / 7987 / 5724 / 6136 / 7364），全片仍 **39095 帧 = 1303.166667 s**。
  这样**真实旁白（全片 wav，`asset_ab8028ad…`，sha256 `dff10b57…`）与 448 条真实字幕 cue 的帧时间轴一字不改**，
  不需要新配音、不需要重打轴，也满足基线里「保持真实字幕、旁白」的要求。
- 预计时长 1601.7 s 的方案（每镜 8 s）**被否**：它会把旁白与字幕的时间轴拉长，需要重打轴；本票不选。
- 算式：`108 镜 × 362 帧均长 = 39095 帧`；窗口长度区间 240–650 帧（8.0–21.7 s）。
- 未用掉的帧：50297 − 39095 = **11202 帧**（22%）留作未使用素材，明写出来，不假装「全用上了」。

### 3.3 候选镜头台账（108 镜，机读）

`evidence/shot_window_ledger_plan.json`（`status=PLAN_NOT_EXECUTED`）：

- 108 镜 = 6 章 × 18 镜；每章帧数与 r8 该章**逐帧相等**（见上）。
- 覆盖 **55/55** 条已登记视频资产（不留未用资产）。
- 其中 **12 条未采纳资产贡献 29 镜**（即真正的新镜头身份）。
- 断言全部通过：每章 18 镜、每章帧数精确、同一资产内窗口互不相交、最小窗口 240 帧。
- 每镜记录：`shot_id` / `chapter_id` / `source_asset_id` / `source_sha256` / `in_frame` / `out_frame` /
  `duration_frames` / `adopted_in_r8` / `r8_shot_id` / `source_keys`。

### 3.4 逐章覆盖（表）

| 章 | r8 镜数 | r8 帧 | cue | 新方案镜数 | 新方案帧 | 新方案秒 | 来自未采纳资产的镜 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| c01 中国能接过美国的位置吗 | 7 | 5237 | 60 | 18 | 5237 | 174.6 | 8 |
| c02 工厂多，为什么还不能直接算赢 | 7 | 6647 | 77 | 18 | 6647 | 221.6 | 2 |
| c03 人少了，增长就一定停了吗 | 8 | 7987 | 91 | 18 | 7987 | 266.2 | 4 |
| c04 工厂更强了，日子会一起变好吗 | 6 | 5724 | 64 | 18 | 5724 | 190.8 | 2 |
| c05 美国与苏联，能当中国未来的剧本吗 | 7 | 6136 | 73 | 18 | 6136 | 204.5 | 8 |
| c06 什么会打断追赶 | 8 | 7364 | 83 | 18 | 7364 | 245.5 | 5 |
| 合计 | **43** | **39095** | **448** | **108** | **39095** | **1303.2** | **29** |

图解（explainer）：r8 的 32 个 `comparison_v1` 图解场景可原样沿用（同一 recipe 生成器、同一 `sources/claims` 冻结事实），
待做项是「图解与新镜头边界的对应关系」以及「是否有 cue 正好跨在新镜头边界上」（见 §8 待做 T5）。

### 3.5 必须先解决的真风险（不掩盖）

1. **跨资产视觉重复**：55 条资产按来源标签分组，最多的一组（`shanghai` + `shanghai-campus`）有 **12 条 / 12448 帧**，
   说明同一底层片段被裁切、拼接过多次。R1 的帧级互斥**挡不住**这种情况。
   **→ T1 已实测（后续票）：108 个候选窗口里 98 个与别的窗口画面重复，92 个连成同一团重复簇，
   去重后最多 42 个两两互异窗口、只有 10 个无重复伙伴；本 §3.3 的 108 窗口方案不满足「100+ 独立镜头」。
   实测与替代方案见 §12 与 `SHOT_INDEPENDENCE_T1_REPORT.md`。**
2. **资产是合成派生**：账本 `source.label` 明写 `crop/trim/concat`，所以「一镜=一来源」不成立，一镜可能横跨两条来源片。
   引用与归属说明要按「资产级」写，不能按「片段级」吹。
3. **原始片已不在本机**（§2.3）：若 MAIN 坚持「镜头必须直接来自原始片」，本机做不到，需先重新下载。
4. **旁白许可**：3 条旁白 `commercial_use=false`（用户自有合成语音，仅本地审片授权）。
   新工程必须继续是**本地性能验收**，不得进入发布/商用路径。
5. **注册表状态**：`contracts/agent-driven-a.registry.json` 当前 `state=REVIEW_CANDIDATE_NOT_FROZEN_NOT_RELEASED`，
   且 `deferred` 里列着 `full post-edit/long-form (C)`。长片/后期是否已被登记表允许，**需 MAIN 确认**——待做 T6。

---

## 4. 可复用的实际生产命令（都是既有生产入口，不新造）

| 用途 | 实际入口 | 既有证据 |
| --- | --- | --- |
| 资产登记（生产写入口） | `POST /api/projects/{id}/assets/import`（`src/host/server.ts` 的 `#importAsset`，走 `AssetImportService`） | `contracts/asset-import-metadata.schema.json`、`asset-import-response.schema.json` |
| 资产盘点（只读） | `GET /api/projects/{id}/assets` | `contracts/asset-inventory-response.schema.json` |
| agent.v1 生产路由（31 条） | `contracts/agent-driven-a.registry.json`：`context.read` / `task.prepare` / `job.read` / `job.cancel` / `workflow.run.{prepare,authorize,read,start,pause,resume,cancel}` / `review.read` / `review.decide` / `change.{prepare,approve,apply}` / `delivery.read` / `events.snapshot` / `editor.native.ack` … | 同文件 `routes[]` |
| 生产传输层 | `createHostApplicationPorts`（`src/mcp/host-application-ports.ts`）+ 实例 `connection.json`（Bearer；**不落盘、不外传**） | `art-rollout-run-01/formal-client.mts` 的 `driverCall()` |
| 素材派生/来源图 | `docs/execution/nl-005-full-film-continuation/prepare-source-map.py`、`prepare-background-assets.py`、`prepare-render-plan.py`、`prepare-registration-inputs.py` | 同目录 |
| 运行准备 | `art-rollout-run-01/start-research-stage.mts`、`formal-client.mts` | 同目录 |
| 正式导出 | `art-rollout-run-01/start-full-film-export.mts`（`task.prepare` `kind=render_snapshot`、`step_id=delivery`、`use_host_render_defaults=true`） | `formal/full-film-export-task-http.json` |
| 成片核验 | `art-rollout-run-01/verify-formal-full-film.py`、`verify-full-film-native-reopen.py`、`observe-full-film-export.py`、`wait-for-formal-export.py` | `formal/` 下对应 JSON |
| 资源守卫（重型运行唯一合规入口） | `python3 tools/run-resource-bounded.py --cache <dir> --log <file>.resources.jsonl --profile <heavy\|media-edit\|media-inspect\|speech-align\|review-encode> -- <cmd>` | `tools/run-resource-bounded.py`；`art-rollout-run-01/*.resources.jsonl` |

`tools/run-resource-bounded.py` 的 5 档限额（实测自文件本身）：

| profile | start_windows | stop_windows | start_wsl | stop_wsl | rss | cache | growth | cores |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heavy | 8 GiB | 4 GiB | 6 GiB | 4 GiB | 2 GiB | 1.5 GiB | 256 MiB | 2 |
| media-edit | 5 GiB | 4 GiB | 4 GiB | 3 GiB | 512 MiB | 768 MiB | 128 MiB | 1 |
| media-inspect | 3 GiB | 2 GiB | 2 GiB | 1.5 GiB | 512 MiB | 128 MiB | 64 MiB | 1 |
| speech-align | 3 GiB | 2 GiB | 2.5 GiB | 2 GiB | 512 MiB | 128 MiB | 64 MiB | 1 |
| review-encode | 2.5 GiB+512 MiB | 2.5 GiB | 3 GiB | 2 GiB | 512 MiB | 768 MiB | 128 MiB | 1 |

> 本票的只读 ffprobe 盘点属 `media-inspect` 档的量级，但**没有**套上守卫跑（未产生需要守门的重型进程）。

---

## 5. 已有生产采样点与采集命令

| 采样点 | 原件路径 | 现成字段 | 采集命令 |
| --- | --- | --- | --- |
| Coordinator 观测（墙钟 / Job 数 / 状态机） | `formal/chapters-observations.jsonl`、`formal/full-film-export-observations.jsonl` | `at`（ISO 墙钟）、`stage`、`run_state`、`source_job.state`、`active_jobs[]`、`project_revision`、`snapshot_id`、`source_digest`、`gate.state` | 轮询 `context.read` + `workflow.run.read` 时逐条落盘（`formal-client.mts` 的 `driverCall` 已经这么落） |
| 资源采样（RSS / 缓存 / 内存余量） | `art-rollout-run-01/*.resources.jsonl` | `event∈{preflight,started,sample,…}`、`rss_bytes`、`state.cache_bytes`、`state.windows_available`、`state.wsl_available`、`state.wsl_swap_free`、`limits` | `python3 tools/run-resource-bounded.py --cache <dir> --log <name>.resources.jsonl --profile <p> -- <cmd>` |
| 解码进度 | `formal/chapters-review-media/decode-progress.txt` | ffmpeg `frame=`/`fps=`/`speed=`/`progress=end` | 渲染进程自身写出（既有行为） |
| 解码 + 文本 + 音频核验 | `formal/chapters-review-media/native-check.json` | `actual_decoded_frames=39095`、`audio_sha256`、`subtitle_cues=448`、`subtitle_text_exact`、`frames[]`（12 帧 sha256）、`limits[]` | `verify-formal-full-film.py` / `verify-full-film-native-reopen.py` |
| 交付清单 | `formal/full-film-delivery-ready.json` | `delivery_id`、`state=ready`、`qc=passed`、`media_ref`/`ffprobe_ref`/`full_decode_ref` 的 sha256、`download_ref` | `delivery.read`（agent.v1） |
| 重开证明 | `formal/full-film-native-reopen-proof.json` | `fresh_ack_after_reopen=true`、`verification_mode=closed-browser-reopen`、`actual_pointer_actions=true`、`fabricated_bridge_events=false`、`human_quality_acceptance=false` | `verify-full-film-native-reopen.py` |
| Job / 事件计数 | 本机实例库 `host.sqlite` 的 `job`（113 行）、`job_event`（348 行）、`cp_a0_run`（25）、`cp_a0_native_ack`（65） | 行数 + `state` + 时间列 | `sqlite3 'file:<host.sqlite>?mode=ro' "select state,count(*) from job group by state"` |
| 缓存增长 | 资源采样行的 `state.cache_bytes` 差分 + 目录 `du -sb` | 字节 | 采样行首末相减 + `du -sb <cache>` |

**本机实例库当前计数**（2026-12-08 只读统计，属个人实例 `narralens-v1-personal-film-001`，
不是 r8 那次运行的专属计数）：`job` 113 行、`job_event` 348 行、`created_local_asset` 100 行、
`created_source_fact` 27 行、`cp_a0_run` 25 行、`cp_a0_native_ack` 65 行、`snapshot` 27 行、
`outbox` 725 行。r8 那次运行的 Job 事实另有原件（`formal/chapters-observations.jsonl` 里逐条带 `job_id`）。

---

## 6. 测试矩阵（冷启动 / 暖读 / 小改 / 导出 / 重开 / 失败恢复）

图例：**已有原件** = 之前真跑过并留下原件；**待跑** = 本票没跑。

| 场景 | 前置 | 走哪个生产入口 | 要采的指标 | 已有原件 | 本票状态 |
| --- | --- | --- | --- | --- | --- |
| 冷启动 | Host 冷启、缓存目录为空 | 启动实例 → `context.read` → `workflow.run.prepare/start` | 冷启到可服务的墙钟；首个 Job 的排队等待；RSS 峰值；cache_bytes 起值 | `formal/cold-host-before-art-*.json`（4 份）、`original-research-host-chapters-cold*` | **待跑**（需 MAIN 预约资源） |
| 暖读 | 同一实例、同一缓存 | 第二次 `context.read` / `delivery.read` / `preview` | 命中缓存前后的墙钟差；cache_bytes 增量；是否复用已结算产物 | `art-rollout-run-01/warm-reopen-and-pairs-01.txt`、`art-reopen-0*.resources.jsonl` | **待跑** |
| 首次预览 | 新 run 的 preview 步骤 | `workflow.run.start` → preview worker | 预览产出时长；预览分辨率与帧数；峰值 RSS | `formal/chapters-review-media/native-check.json`（r8 的真实读数） | **待跑** |
| 局部改动（一处） | 已有已采纳快照 | `change.prepare` → `change.approve` → `change.apply` | **受影响章范围**（应只有 1 章）；增量重渲染时长 vs 全片时长；Job 数 | `LOCAL_EDIT_TARGET.json`、`final-local-edit-candidate/`、`FINAL_LOCAL_EDIT_REVIEW.md` | **待跑**（改动目标是待定的） |
| 正式导出 | 已就绪的交付 | `task.prepare` `kind=render_snapshot` → `delivery.read` | 导出墙钟；ffmpeg 峰值 RSS；解码帧数；音轨时长；产出字节与 sha256 | `formal/full-film-export-observations.jsonl`、`formal/full-film-export.mp4`（771 780 177 B） | **待跑** |
| 重开 | 导出后**关闭浏览器再开**（不是页内刷新） | `editor.native.ack` + 同一指针重放 | 重开到首帧可读的墙钟；是否出现新鲜 ack；是否有伪造 bridge 事件 | `formal/full-film-native-reopen-proof.json`（`fresh_ack_after_reopen=true`） | **待跑** |
| 失败恢复（受控中断） | 运行期强制中断 | 依赖 NL-011 的状态合同 | 中断点到恢复的墙钟；租约是否过期；重入队次数；隔离区是否有结果 | NL-009 的 R3 实测（进程换代 → attempt 3 交付） | **阻塞**：等 NL-011 定状态合同 |

**失败恢复一行的具体依赖**（引 NL-011《队列与恢复治理·并行准备》§1 的已核验事实，避免这里重写一遍）：

- 租约 30 s，心跳 `lease/3`，轮询 250 ms；`created_task_worker` 容量默认 2、硬上限 2。
- 通用 reaper 每 1 s 一跳；`created_task_input` 的**专用恢复只在 Host 启动时跑**（运行期无周期调用），preview 才有周期 `recover()`。
- `proposal_comparison` **不续租**（runner 超时 180 s > 租约 30 s）⇒ 超过 30 s 会被 reaper 置 `attention` 并把结果进隔离区。
- 通用 reaper 的 `JOB_LEASE_LOST_EXHAUSTED` 在任何实测运行中**未观察到**。
- 「强制中断、租约恢复、取消后的重复写验证」在 NL-012 基线里明确**等 NL-011 明确状态合同**；
  本矩阵的这一行因此标为**阻塞**，不写成待办。

**性能目标**：按基线要求，**当前不预签达标**。目标值必须在同一台机器、同一 profile、同一缓存条件下
取得可比基线后再定稿（§7）。

---

## 7. 最小资源采样方案与固定测试条件

**最小采样集**（每个阶段只采这 8 项，够画出一条曲线）：

1. 阶段墙钟（起止 ISO 时间，取自观测行的 `at`）
2. Host 进程峰值 RSS（采样行 `rss_bytes` 的最大值）
3. Chromium 峰值 RSS（**需新增采集**，见待做 T7）
4. ffmpeg 峰值 RSS（**需新增采集**，见待做 T7）
5. 缓存增长（`state.cache_bytes` 首末差 + 目录字节）
6. 有效解码帧数（`native-check.json` 的 `actual_decoded_frames`）
7. 音轨时长（`audio_sha256` 对应的 wav 时长）
8. Job 数与逐章受影响范围（`job`/`job_event` 行数 + `change` 的影响范围）

**固定测试条件表**（每次跑都填，作为可比基线的前提）：

| 条件项 | 取值 | 来源 |
| --- | --- | --- |
| 机器 | 本机 WSL2（同一台，跨次不换机） | — |
| profile | 重型用 `heavy`，媒体编辑用 `media-edit`，只读核对用 `media-inspect` | `tools/run-resource-bounded.py` |
| 并发 | 1（**不与 NL-011 / NL-013 的重型验证并发**） | NL-011 准备件 + 基线「各重型实验按同机可用性串行」 |
| 缓存目录 | 每阶段独立目录（便于测 cache 增长） | `tools/run-resource-bounded.py --cache` |
| Windows 分页授权 | 每次记录 `--allow-windows-paging` 是否启用（授权状态本身是实验条件） | 该脚本的 flag |
| 输入 | 固定 108 镜台账 + 固定 6 章旁白 wav + 固定 448 cue（sha256 记入每次报告） | §3 台账 |

**开销最小化**：`media-inspect` 档足够跑只读 ffprobe 盘点（本票的 55 次 ffprobe 就是这个量级）；
渲染/导出必须走 `heavy` 档并由 MAIN 预约 2 GiB / 2 CPU 预算。

---

## 8. 已核验事实 vs 待做

### 已核验（本票实测，附原件）

| # | 事实 | 原件 |
| --- | --- | --- |
| V1 | r8 成片 1303.166667 s / 39095 帧 / 771 780 177 B，ffprobe exit 0 | 本票 ffprobe（§1） |
| V2 | r8 分镜 43 镜、448 cue、32 图解；逐章帧 5237/6647/7987/5724/6136/7364 | `chapters-storyboard.json`、`shot-summary.json` |
| V3 | r8 人工结论 `ACCEPTED_WITH_NOTES`，备注是图表不够精致；`v1_release_acceptance=false` | `formal/human-review-receipt.json` |
| V4 | 本机 Host 账本里 r8 工程登记 58 条资产，blob 58/58 在盘，55/55 ffprobe 通，共 50297 帧 | `evidence/shot_asset_inventory.json` |
| V5 | 58 条里 43 条被 r8 分镜采纳，15 条未采纳（12 视频 + 3 旁白） | 同上 |
| V6 | 14 条原始来源片路径**全部不存在**，`~/.cache` 无 `.webm/.ogv` | `evidence/source_headroom_budget.json` |
| V7 | 前期计划层 172 个真实片段、distinct offset 164；14 条来源总 1532.07 s，已覆盖并集 742.75 s，未用 789.32 s | 同上 |
| V8 | 108 镜台账成立：6×18 镜、逐章帧精确等于 r8、窗口 ≥240 帧、同资产内互不相交、55/55 资产在用、29 镜来自未采纳资产 | `evidence/shot_window_ledger_plan.json` |
| V9 | 生产入口与采样点均已定位（31 条 agent.v1 路由、资产导入路由、5 档资源守卫、观测/解码/交付/重开原件） | §4、§5 |
| V10 | 本机实例库当前 `job` 113 行 / `job_event` 348 行（个人实例总量，非 r8 专属） | 只读 sqlite 统计 |

### 待做（明确未做，含前置条件）

| # | 待做 | 前置 / 谁做 |
| --- | --- | --- |
| T1 | 视觉独立性核验（跨资产同源重复） | **已实测**（后续票）：98/108 窗口重复、最多 42 互异、10 个无重复伙伴；详见 §12 与 `SHOT_INDEPENDENCE_T1_REPORT.md`。**接受标准仍需 MAIN 裁定**（什么算「一镜」） |
| T2 | 生成新工程的 108 镜派生物并逐条走 `POST /api/projects/{id}/assets/import` 登记 | 需 MAIN 预约写入范围与资源 |
| T3 | 新工程的冻结分镜与图解场景编译（沿用 r8 recipe 与 448 cue 帧时间轴） | T2 之后 |
| T4 | 冷启动 / 暖读 / 首次预览 / 局部改动 / 正式导出 / 重开 六段实测并按 §8 采样 | MAIN 预约 `heavy` 档资源；与 NL-011/NL-013 串行 |
| T5 | 核对 cue 是否跨新镜头边界；需要时调整镜头边界（不改 cue 文本） | T3 之后 |
| T6 | 确认长片/后期在 agent.v1 注册表里的放行状态（当前 `REVIEW_CANDIDATE_NOT_FROZEN_NOT_RELEASED`，`deferred` 含 `full post-edit/long-form (C)`） | MAIN |
| T7 | Chromium / ffmpeg 峰值 RSS 的采集点（现有采样器只覆盖被守的进程树） | 待定 |
| T8 | 失败恢复场景：强制中断、租约恢复、取消后重复写验证 | **等 NL-011 状态合同**，见 §6 |
| T9 | 性能目标定稿（同机可比基线） | T4 之后；**当前不预签** |
| T10 | 若要求原始片级镜头：重新下载 14 条来源（+ 5 条未使用来源） | 与本票「不下载」冲突，需 MAIN 另行授权 |
| T11 | 按**记录层 take**（`fullfilm-source-map.json` 的 172 条 `background_slices`，去重后 164 条互异 take）重建候选镜头清单，替换本 §3.3 的 108 窗口方案 | T1 实测判定 108 窗口方案不达标；重建后每条 take 一镜、逐章帧精确对齐（c02 除外）、叙事绑定逐条落在真实段落上；需 MAIN 裁决「一镜 = 一段连续 take」 |
| T12 | 逐段筛「烧入画面」的来源歌词/标题卡（已见 2 处，见 §12.4） | 随 T11 的重切一起做；run 记录声称已修正 19 条 campus 切片，但实测仍有未净的段 |
| T13 | 补 c02 的 **613 帧（20.4 s）** 互异素材缺口（方案 A–D 见 §12.6） | 方案 A 需重新下载来源片（T10）；方案 B 违反验收门；C/D 需 MAIN 裁定 |

---

## 9. 本票**没有**做的事（NOT_RUN）

- 没有渲染、没有导出、没有起 Chromium、没有下载、没有改任何生产代码或生产数据。
- 没有注册新资产、没有建新工程、没有起新 Job。
- 没有跑整库测试、没有跑重型实验（因此本票**不构成**任何性能达标结论）。
- 没有重算 771 MB 成片的 SHA256。
- 没有自签独立外审、没有声称任何阶段 PASS。

---

## 10. 证据文件与路径索引

（canonical 仓库 `docs/execution/nl-012-long-film-performance/`；前四行为**准备票**新增，
自 `SHOT_INDEPENDENCE_T1_REPORT.md` 起为 **T1 复核票**新增；SHA256 见 T1 报告 §11）：

| 文件 | 内容 |
| --- | --- |
| `LONG_FILM_100_SHOT_ACCEPTANCE_PREPARATION.md` | 本文件 |
| `evidence/shot_asset_inventory.json` | 58 条已登记资产的逐条盘点（身份、blob、字节、sha256、许可、来源标签、ffprobe 结果与 exit） |
| `evidence/shot_window_ledger_plan.json` | 108 镜候选台账（`PLAN_NOT_EXECUTED`），含规则、计数与逐镜帧区间 |
| `evidence/source_headroom_budget.json` | 14 条来源的覆盖预算（已用/未用秒数、8 s 窗口上限、本机可读性）与 5 条未使用来源 |
| `SHOT_INDEPENDENCE_T1_REPORT.md` | T1 复核报告（同源重叠 / 跨资产视觉重复 / 实际叙事用途；含反例联系表与对验收门的回答） |
| `evidence/shot_independence_t1.json` | T1 机读结果（260 重复窗口对、98/108 命中、最大独立集 42、记录层 172 take / 164 互异 span、逐章缺口） |
| `evidence/shot_source_lineage.json` | 逐资产血缘（来源标签、r8 段落/章、slice 记录、许可）与 108 窗口的叙事绑定状态 |
| `evidence/contact_sheet_pair1_shot-c01-n01_vs_shot-c03-n01.png` | 反例 1：跨章节同一段上海街面横移 |
| `evidence/contact_sheet_pair2_shot-c04-n10_vs_shot-c05-n06.png` | 反例 2：同一段机械臂工作台（含烧入英文标题卡） |
| `evidence/contact_sheet_pair3_shot-c02-n05_vs_shot-c02-n16.png` | 反例 3：同章内同一段美军雪地镜头 |
| `evidence/contact_sheet_asset_62393483_timeline.png` | 单资产时间轴（可见资产是拼接派生物、一窗不止一镜） |
| `evidence/contact_sheet_burnin_campus_lyrics.png` | 烧入中文歌词与音符水印的实证帧 |

引用的既有原件（均在 canonical 仓库内，未改动）：

- `docs/execution/nl-005-full-film-continuation/art-rollout-run-01/formal/`：`chapters-storyboard.json`、
  `chapters-review-media/rights-quality.json`、`chapters-review-media/shot-summary.json`、
  `chapters-review-media/native-check.json`、`chapters-review-media/decode-progress.txt`、
  `chapters-observations.jsonl`、`full-film-export-observations.jsonl`、`full-film-delivery-ready.json`、
  `full-film-native-reopen-proof.json`、`human-review-receipt.json`、`full-film-export.mp4`。
- `docs/execution/nl-005-full-film-continuation/fullfilm-source-map.json`、`prepare-source-map.py`、
  `prepare-background-assets.py`、`prepare-render-plan.py`、`prepare-registration-inputs.py`。
- `docs/execution/chat-to-video-v1/inputs/china-us-2040/full-film-preparation/render-plan.json`、
  `chapters/c01..c06/narration.wav`、`*.source.json`、`*-contact.jpg`。
- `docs/execution/nl-005-full-film-continuation/art-rollout-run-01/`：`formal-client.mts`、
  `start-research-stage.mts`、`start-full-film-export.mts`、`verify-formal-full-film.py`、
  `verify-full-film-native-reopen.py`、`observe-full-film-export.py`、`wait-for-formal-export.py`、
  `*.resources.jsonl`、`warm-reopen-and-pairs-01.txt`。
- `tools/run-resource-bounded.py`；`contracts/agent-driven-a.registry.json`；
  `contracts/asset-import-metadata.schema.json`；`src/host/server.ts`；`src/mcp/host-application-ports.ts`。
- `docs/execution/nl-011-queue-recovery/QUEUE_RECOVERY_PREPARATION.md`（失败恢复的依赖边界）。

上一票的附件说明报告已按要求复制到 canonical 的 nl-010 证据目录：
`docs/execution/nl-010-services-delivery/evidence/DELIVERY_ATTACHMENT_NOTE_REPORT.md`。

---

## 11. 声明

- 本文件是**准备件**，不是验收结论；不构成任何阶段 PASS，也不自签独立外审。
- 所有"已核验"都指向本票实际跑过的命令与实际读到的原件；所有"待做"都写在 §8，不与已核验混在一起。
- 性能目标未预签：需同机可比基线后定稿。
- 本票只新增文件，未修改 canonical 仓库里任何既有文件，未提交任何 commit，未 push，未动 main，
  未 reset/stash 用户已有的在途改动。

---

## 12. 追加：T1 复核结果（后续票实测，只读）

完整报告：[`SHOT_INDEPENDENCE_T1_REPORT.md`](./SHOT_INDEPENDENCE_T1_REPORT.md)；
机读结果 `evidence/shot_independence_t1.json`；血缘 `evidence/shot_source_lineage.json`。

### 12.1 做法

只读本地已登记媒体；单 ffmpeg 进程、`-threads 1`、输入侧定位、**不做全量解码**；
160×90 采样（资产级 1 s 栅格 1706 点 + 3 s 栅格与每窗口首/中/尾 907 点，实测 70 s / 118 s 墙钟）；
描述子用 64 位 DCT pHash ＋ 4×4×8×RGB 颜色栅格；**哈希只作筛查**，头部结论逐条看联系表复核。
开跑前查过同机负载：24 核、load 8.94（其它会话的 vitest），无 ffmpeg/渲染作业，不冲突。

### 12.2 对「100+ 独立镜头」的回答（否）

| 指标 | 实测 |
| --- | --- |
| 候选窗口 | 108 |
| 与别的窗口画面重复的窗口 | **98 / 108** |
| 无任何重复伙伴的窗口 | **10 / 108** |
| 重复图连通分量 / 最大簇 | 14 个 / **92 个窗口连成同一簇** |
| 去重后两两互异窗口（贪心最大独立集） | **42**（c01 11 / c02 9 / c03 3 / c04 6 / c05 8 / c06 5） |
| 跨资产重复窗口对 | 260 |
| 资产级：共享逐像素相同帧的资产对 | 270 / 1485（其中 72 对共享 ≥50%） |

⇒ **§3.3 的 108 窗口方案不满足验收门**：既不能证明 100+ 独立镜头，
也**违反「不得把同一个长画面硬切成数镜」**（一窗内含数段记录 take，窗口 ≠ 镜头）。

### 12.3 反例（看图复核）

| # | 重复对 | 结论 |
| --- | --- | --- |
| 1 | `shot-c01-n01` ↔ `shot-c03-n01` | 同一段上海街面横移，逐帧对上，**跨章节**重复 |
| 2 | `shot-c04-n10` ↔ `shot-c05-n06` | 同一段机械臂工作台；来源标签还分属不同键组 |
| 3 | `shot-c02-n05` ↔ `shot-c02-n16` | 同一段「US MILITARY POLICE」雪地镜头，**同章内**重复 |

### 12.4 抽样时看见的既有缺陷

- `asset_62393483…` 19.2 s：**烧入画面**的中文歌词与音符水印（campus 段）——
  run 记录声称 19 条 campus 切片已修正，但**这段仍带歌词**（证据 `evidence/contact_sheet_burnin_campus_lyrics.png`）。
- `asset_5f6f8420…` / `asset_abc33478…` 约 16.5 s：烧入的英文标题卡／图解文字。

### 12.5 真正可用的存量（记录层 take）

43 条已采纳资产 = 段落 `background_slices` 依次拼接（帧数逐条对齐）。
按此得 **172 个记录 take**，去重后 **164 个互异来源 span**：

| 章 | 记录 take | 互异 span | 互异 take 帧容量 | 章节帧需求 | 缺口 |
| --- | --- | --- | --- | --- | --- |
| c01 | 24 | 24 | 5237 | 5237 | 0 |
| c02 | 29 | 26 | 6034 | 6647 | **613 帧（20.4 s）** |
| c03 | 35 | 35 | 7987 | 7987 | 0 |
| c04 | 25 | 25 | 5724 | 5724 | 0 |
| c05 | 27 | 27 | 6136 | 6136 | 0 |
| c06 | 32 | 32 | 7364 | 7364 | 0 |
| 合计 | 172 | **164** | 38482 | 39095 | **613 帧** |

- **164 ≥ 100**，每条 take 是一段连续画面、逐条带段落与 cue 区间 ⇒ 叙事绑定是**记录级**的。
- 方法校验：记录边界与 1 s 采样的相似度断崖逐条对齐（12 条资产抽查）；**只用哈希数 take 会数多**
  （记录 3 个 take 被读成 5–6 个）⇒ take 结构以记录层为准。
- 缺口成因：`us-maintenance`（美军雪地）在 r8 里被重复使用（@9.0 s ×4、@16.0 s ×2、@27.0 s ×2、@36.0 s ×4 种裁长）。
- 12 条未采纳资产**补不上**缺口：与已采纳池对不上的 1 s 帧总共仅 147 帧，且只在 7–8 s 连续段里
  ⇒ 它们是同源 span 的裁切变体/修正版，不是新来源场景。
- 诚实边界：164 个 take 只来自 **14 条来源片**——镜头层面互异成立，**场景层面只有 14 个**。

### 12.6 缺口与替补出处

| 方案 | 出处 | 代价 |
| --- | --- | --- |
| A | 14 条来源片的未用时间（记录在案 789.32 s） | 需重新下载来源片（本机已无）+ 重切 + 重登记 + 重写归属；**唯一能拿到新场景的路** |
| B | 复用 `us-maintenance` @9.0/16.0/36.0 之一 | 0 成本，但与验收门直接冲突 |
| C | 已有 span 换裁切/换取景当新镜 | 低；是否算「独立镜头」需 MAIN 裁定 |
| D | 12 条未采纳派生资产的修正版 campus 段 | 低；实测不补缺口 |

### 12.7 T1 票自身的 NOT_RUN

未下载、未切、未登记、未渲染、未导出、未起 Chromium、未全量解码、未做发布级清权、
未逐条复核那 10 个「无重复伙伴」窗口的编辑适配与烧字、未做任何性能测量、未自签独立外审。

---

## 13. 追加：NL-011 依赖项状态更新（2026-12-08 读原件）

| 依赖项 | 状态 | 原件 |
| --- | --- | --- |
| 通用提案作业**续租**（proposal 租约续租与迟到隔离） | **已实现**（A 票收据；A3 证明 36.23 s 运行观测到 3 次续租、provider 只投递一次，无续租对照组在 31 583 ms 被 reaper 收回） | `docs/execution/nl-011-queue-recovery/A_LEASE_RENEWAL_RECEIPT.md`、`A3_LONG_LEASE_AND_ADMISSION_SEAMS_RECEIPT.md` |
| A2 提案结果与终态**原子结算** | **scoped 独立复核通过**（裁定：「A2 范围内通过，可按限定范围继续」；真实 provider 与 >30 s 运行仍是阶段验证项） | `docs/execution/nl-011-queue-recovery/NL011_A2_INDEPENDENT_REVIEW.md` |
| A3 长租约 + 领取旁路盘点 | **已派**（实施收据已落在 canonical；结论为「既有心跳续租、同一投递计数」） | `A3_LONG_LEASE_AND_ADMISSION_SEAMS_RECEIPT.md` |
| **真实 provider** | **仍待**：本机存在可用真实 provider（`/home/administrator/.npm-global/bin/claude`，2.1.300），但**一次也没有调用**；A3 的运行证据全部来自仓库自带夹具（本地子进程、无外网、无账号、无付费）。真实 provider 长跑需 MAIN 单列资源与授权 | `A3_LONG_LEASE_AND_ADMISSION_SEAMS_RECEIPT.md` §1.4 |

对本票的影响：§6 测试矩阵里的「失败恢复」行（强制中断、租约恢复、取消后重复写验证）**仍然阻塞**在
NL-011 的状态合同上；A2 的 scoped 复核通过 ≠ 真实 provider 上的长跑已验证。
