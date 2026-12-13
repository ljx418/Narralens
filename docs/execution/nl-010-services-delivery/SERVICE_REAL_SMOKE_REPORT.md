# NL-010 · 真实合成服务最小烟测

- ticket: `task_4321e7646ac0` / dispatch `ctx_247ae8983515` / terminal `term_c9724fc8443bf10fabbfc1a67776932d`
- run: `run_9f86002cd169`（followUpOf `ctx_3a2d4fc96c48`）
- worktree: `/mnt/c/workspace/videoworkline/Narralens-agents/main-integration`
- HEAD: `fe665c32c491d2acc526fa4f05d334e58e436841`（**本票未改动任何生产源码**，工作树里既有的 dirty 改动来自其他窗口，原样保留；未 reset / stash / push，未动 main）
- 结论：**provider smoke 成功**（真实 Draqiva → ComfyUI CosyVoice3 产出 1 条 3.52 s 中文短句）。**只验 provider smoke**；Host 端到端 **NOT_RUN**（原因见 §7）。

## 1. 隔离方案（项目已有 Windows 离线运行方式）

| 项 | 取值 |
|---|---|
| ComfyUI 启动器 | `C:\workspace\videoworkline\Draqiva\.p0-comfy\start_isolated.py`（**未修改**，原样执行） |
| ComfyUI 解释器 | `C:\ComfyUI-aki-v2\python\python.exe -X utf8 -u -B` |
| ComfyUI 端口 | `127.0.0.1:8196`（非生产端口，探测为空） |
| ComfyUI 工作目录 | overlay 自带 `.p0-comfy/{input,output,temp,user}`（gitignore 命中 `.gitignore:7`） |
| ComfyUI 数据库 | `--database-url sqlite:///:memory:` |
| 自定义节点 | `--disable-all-custom-nodes --whitelist-custom-nodes comfyui_fl-cosyvoice3 feimao_tools rgthree-comfy draqiva_p0_audio` |
| 离线 | `--offline` + `HF_HUB_OFFLINE=TRANSFORMERS_OFFLINE=MODELSCOPE_OFFLINE=1` |
| 不开窗口 | `--disable-auto-launch`；进程以 `Start-Process -WindowStyle Hidden` 拉起 |
| Draqiva 启动 | `Draqiva\.venv-win\Scripts\python.exe -X utf8 -B -m uvicorn app.api:app --host 127.0.0.1 --port 8097`（**非** `Start-Draqiva.cmd` 的 8090） |
| Draqiva 隔离 | `DRAQIVA_STORAGE=<ticket tmp>\storage`、`DRAQIVA_RECORDINGS=<ticket tmp>\recordings`、`DRAQIVA_COMFY_URL=http://127.0.0.1:8196` |
| 本票临时根 | `C:\Users\Administrator\AppData\Local\Temp\nl010-smoke-4321e7646ac0`（仓库之外，证据保留） |

选 `start_isolated.py` 而不是 `deployment/comfy_runtime.py --audit` 的原因：两者都是项目已有的离线运行方式，但 `start_isolated.py` 额外用白名单**只导入 4 个节点包**，不会把共享安装里其余 30+ 个 custom node 包 import 一遍（更省内存/磁盘，也更不容易碰到共享安装里的副作用）。两者端口同为 8196。

## 2. 冲突探测（探测冲突即停）

启动前两次只读探测（`Get-NetTCPConnection -State Listen`）：

```
LocalAddress LocalPort OwningProcess
127.0.0.1         8188         15152
```

- **共享 ComfyUI 正在监听 `127.0.0.1:8188`（PID 15152）**，命令行 `"C:\ComfyUI-aki-v2\python\python.exe" C:\ComfyUI-aki-v2\ComfyUI\main.py --auto-launch --preview-method auto --use-sage-attention --cuda-malloc`。**全程未启动、未停止、未修改、未向其提交任何 prompt**；结束时仍在监听、仍是同一 PID。
- 本票要用的 `8196` 与 `8097` **均无监听** ⇒ 无冲突，继续。
- 未触碰任何数据库（ComfyUI 用内存库；Draqiva 账本落在本票私有 storage）。

## 3. 资源记录

| 时刻 | GPU 已用 | 说明 |
|---|---|---|
| 启动前 | 6024 MiB / 24564 MiB | 共享 ComfyUI 占用 |
| 生成后 | 11170 MiB | 本票实例加载 CosyVoice3 后 |
| 清理后 | 6134 MiB | 本票实例已退出 |

- 物理内存紧张：启动前 `FreePhysicalMemory ≈ 2.1 GB / 32 GB`，但 `FreeVirtualMemory ≈ 39.6 GB`（有页面文件余量），运行期间未 OOM。
- 并发：**全程只提交 1 条生成**，无并发任务；ComfyUI 队列只有本票 1 个 prompt。

## 4. 合成普通话短参考（Windows SAPI，非个人声档）

- 生成方式：`System.Speech.Synthesis.SpeechSynthesizer`，`SelectVoice('Microsoft Huihui Desktop')`（已安装语音：`Microsoft Huihui Desktop|zh-CN`、`Microsoft Zira Desktop|en-US`），`SetOutputToWaveFile` **只写文件、不发声**，随后 `SetOutputToNull()`。
- 参考文本（本次新建、朗读的就是这一句）：`今天下午的天气很好，适合出门散步。`
- 产物：`recordings/nl010-sapi-reference.wav`

ffprobe 实测：

```
codec_name=pcm_s16le  sample_fmt=s16  sample_rate=22050  channels=1  bits_per_sample=16
duration=4.672789  size=206116
sha256=8dd56894c48c38a21efec7a5d62738809dd7b720960263819511da8ef7706a67
```

未使用、未复制、未提交任何用户录音或既有私有声档；未使用任何网络 provider。

### 测试 profile 注册（`POST /api/v1/voices` → **201**）

```json
{"voice_id":"nl010_sapi_test","display_name":"NL-010 SAPI synthetic test reference","language":"zh-CN",
 "reference_text":"今天下午的天气很好，适合出门散步。","authorization_status":"authorized",
 "authorization_scope":"NL-010本地合成烟测","reference_audio":"nl010-sapi-reference.wav"}
```

响应回执（节选）：`authorization_scope:"NL-010本地合成烟测"`、`reference_sha256:"8dd56894…"`（与磁盘 ffprobe/sha256 一致）、`reference_metadata:{duration_seconds:4.672789…,sample_rate:22050,channels:1,bits_per_sample:16}`。

## 5. 服务启动、退出与健康绑定

| 事件 | 证据 |
|---|---|
| ComfyUI 启动 | `logs/comfy.err.log`：`Starting server` / `To see the GUI go to: http://127.0.0.1:8196`；`Import times for custom nodes:` 中出现 `comfyui_fl-cosyvoice3`、`draqiva_p0_audio`、`feimao_tools`、`rgthree-comfy`，**无 IMPORT FAILED** |
| 节点可用性 | `GET /object_info/{FL_CosyVoice3_ModelLoader,DraqivaP0Narration,DraqivaP0SaveWav,feimao_tools_Audio_Clip,PreviewAudio}` 全部 **200** |
| 无网络下载 | `logs/comfy.out.log`：`[FL CosyVoice3] Model already exists: C:\ComfyUI-aki-v2\ComfyUI\models\cosyvoice\Fun-CosyVoice3-0.5B`（磁盘权重 9.1 GB 已存在） |
| Draqiva 启动 | `logs/draqiva.err.log`：`Started server process [47608]` / `Uvicorn running on http://127.0.0.1:8097` |
| 健康绑定 | `GET /health` → `{"status":"ok","service":"draqiva"}`；`GET /health/comfyui` → `{"status":"ok","version":"0.46.0","workflow_version":"cosyvoice3-narration-1","workflow_sha256":"f2b72ce61a5b1449bc3caac3749c27397a39961feb9a19e9a56bd960cf730c37","model_revision":"29e01c4e8d000f4bcd70751be16fa94bf3d85a18"}`（与 `contracts/cosyvoice3-binding.json` 一致，且绑定的是 **8196 本票实例**） |
| 退出 | 本票两个 PID 由本票 `Stop-Process -Id 47608,12556 -Force` 结束（**强制结束，未演练优雅停机**）；结束后 `8097`/`8196` 均无监听，`8188` 仍为 PID 15152 |

## 6. 一次 POST 与随后的查询

**POST**（唯一一次）`POST /api/v1/voiceover/generate` → **HTTP 202**

```json
{"voice_id":"nl010_sapi_test",
 "script":{"content":"这是一段用于本地合成烟测的短句。","format":"plain_text"},
 "delivery":{"style":"professional_narration","emotion":"engaging","speed":"normal","pause_policy":"natural","extra_instruction":""},
 "output":{"format":"wav"}}
```

回执：`task_id=b1852808-50a7-4d4c-9f67-e0496807dd8b`、`prompt_id=3c4b7444-6278-497b-9387-b1f58420a576`、`status=SUBMITTED`、`created_at=2026-12-08T06:13:01.722907+00:00`。

**随后查询** `GET /api/v1/tasks/b1852808-…`（轮询）状态迁移：`SUBMITTED → RUNNING → COMPLETED`，`updated_at=2026-12-08T06:13:22.237071+00:00`（约 **20.5 s** 端到端）。

`GET /api/v1/tasks/{id}/result`：

```json
{"duration_seconds":3.52,"sample_rate":24000,"channels":1,"bits_per_sample":16,"format":"wav",
 "sha256":"2698012a79f6a00640bf44834800331a5c857a0700ebb336c8ce9e5917caa5cc","bytes":169004,
 "task_id":"b1852808-…","prompt_id":"3c4b7444-…","download_url":"/api/v1/tasks/b1852808-…/audio"}
```

`GET /api/v1/tasks/{id}/audio` → **200**，`Content-Type: audio/wav`，`169004` 字节。

### ffprobe 产物实测与文件摘要

```
out/final.wav
codec_name=pcm_s16le  sample_fmt=s16  sample_rate=24000  channels=1  bits_per_sample=16
duration=3.520000  size=169004
sha256=2698012a79f6a00640bf44834800331a5c857a0700ebb336c8ce9e5917caa5cc   ← 与 /result 记录逐字节一致
```

同一份字节也落在隔离 storage：`storage/output/b1852808-…/final.wav`（sha256 相同）。`workflow_version.json`：`seed=1745345931`、`reference_sha256=8dd56894…`、`model_revision=29e01c4e…`。

### 结果确实来自 CosyVoice3，而不是 SAPI 参考音频

1. 采样率与时长都不同：产物 **24000 Hz / 3.52 s / 169004 B**，SAPI 参考 **22050 Hz / 4.67 s / 206116 B**；sha256 不同。
2. ComfyUI 日志（`logs/comfy.err.log`）逐行记录了真实执行：
   - `got prompt` → `Loading weights: 100%|██████████| 290/290`
   - `[INFO] synthesis text 这是一段用于本地合成烟测的短句。`（**待念文本是我提交的那一句**）
   - prompt 中含参考文本 `今天下午的天气很好，适合出门散步。`（zero-shot 用的正是本次 SAPI 参考）
   - `[INFO] yield speech len 3.52, rtf 0.9818845851854845`
   - `[INFO] Prompt executed in 19.94 seconds`
3. ComfyUI 输出节点产物 `.p0-comfy/output/audio/draqiva/b1852808-…_00001.wav`（169004 B）与 Draqiva 落盘一致（已按 §8 清理）。

## 7. NOT_RUN / 未覆盖

- **Host 端到端 NOT_RUN**：本票只验 provider smoke。理由是硬约束「最多一条短中文生成」——Host 侧 `workbench.v1/narration.candidate.prepare` 需要一个新的 `work_unit_id`，而那会产生**第二次生成 POST**，因此本轮不做。既有 `tests/agent-driven/integration/narration-candidate-gateway.test.ts` 仍是对假 provider 的实测，与本票的真实服务无交叉。
- **未重复生成**：整轮只有 1 次 `POST /voiceover/generate`，无重试、无第二次。
- **优雅停机 NOT_RUN**：两个进程均为 `-Force` 结束。
- **未覆盖**：多语音/多语种、长文本分段、`[pause=…ms]` light_markup、并发、失败路径（`NARRATION_TASK_NOT_SETTLED` 等）、GPU 显存不足、8196 被占用时的行为。

## 8. 清理与残留

| 对象 | 处理 |
|---|---|
| 本票进程 | `47608`（Draqiva 8097）、`12556`（ComfyUI 8196）已停止；结束后 `Get-Process python` **只剩共享的 15152** |
| 本票在 overlay 留下的产物 | 已删除且仅删除本票自己创建的：`input/draqiva/8dd56894….wav`（及其空目录）、`output/audio/draqiva/b1852808-…_00001.wav`（及其空目录）、`temp/temp/ComfyUI_temp_adlyd_00001.flac` |
| 清理后残留复查 | `find .p0-comfy -newermt "2026-12-08 13:30" -type f` → **无任何文件**；`output/audio/` 下 12-02 的既有 `draqiva-p0-api_00001.wav`、`draqiva-p0-ui_00001.wav` **原样保留** |
| 共享服务 | `127.0.0.1:8188` / PID 15152 全程未启动、未停止、未修改、未提交 prompt；结束时仍在监听 |
| Draqiva 仓库 | 本票只写入 gitignore 命中的 scratch 路径；`git status` 中既有的 dirty 项（`AGENTS.md`、`docs/DRAQIVA_12_*` 等）来自其他窗口，本票未触碰 |
| 证据保留 | `C:\Users\Administrator\AppData\Local\Temp\nl010-smoke-4321e7646ac0`（logs/、out/final.wav、recordings/、storage/、请求体与脚本）**保留未删**，供 MAIN 复核 |

## 9. 留给 MAIN 的 OPEN

1. **冷启动耗时逼近 Host 默认等待预算**：本条从 `SUBMITTED` 到 `COMPLETED` 约 20.5 s（其中 ComfyUI `Prompt executed in 19.94 s`，含首次权重加载），而 `NARRALENS_NARRATION_WAIT_MS` 默认 20 000 ms、适配器单次读超时 20 s。真实服务上首条很可能只回 `pending` 并需要用同一 `work_unit_id` 再调一次——这是**预期路径**，但意味着"一次调用就 ready"在真实 provider 上不是常态。是否放宽默认等待预算请 MAIN 定。
2. **合成文本偏短的质量警告**：CosyVoice3 日志 `synthesis text … too short than prompt text …, this may lead to bad performance`。本票为遵守"最多一条短中文生成"刻意用了短句；若后续要评估音质，需要另排一次带更长文本的票。
3. **8196 是启动器写死的审核端口**：`start_isolated.py` 与 `comfy_runtime.py --audit` 都固定 8196，任何并发审核都会撞端口；本票已在启动前探测并确认空闲。是否需要可配置端口由 MAIN 决定。
4. **overlay scratch 目录是共享的**：`.p0-comfy/{input,output,temp,user}` 与 12-02 的既有产物同目录（均被 gitignore）。本票按"只删自己创建的"清理，但并发审核之间仍可能互相看到对方的中间文件。
5. **本报告与 `worker_done` 由实现者发出，不构成独立外审或全阶段 PASS。**
