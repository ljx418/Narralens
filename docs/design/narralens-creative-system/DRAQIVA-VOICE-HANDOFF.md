# 给 Draqiva 与 Narralens 两端 Codex 的配音交接

试配不携带额外拟音授权。导演端新增的原创纸页声仅在指定镜头确认后预混，保留未混语音。逐次核验源文件和授权记录，只在单次验证内复用相同摘要的解码。静音、截断、时长错误拒绝登记。

授权记录先于音频缓存落盘。仅在授权仍有效时重建缺失缓存。有缓存却没有授权记录时拒绝重放。撤权须保留 revoked 标记，删除全部记录和缓存会丢失撤权证据。

本片已验证编审号与原工程镜头 ID 不同。合成前由本机制作端调用 narration_import.prepare_script_handoff 冻结映射。镜头身份留在本机，声端只按编审号交接。试配导入仍严格检查真实镜头 ID、定稿、范围、摘要及授权。

2026-12-30 续 · 已获作者本人对本片私人本机完整试配及本人参考声的明确授权。仅在离线合成端按用途处理，不训练、不发布。分离参考录音、试配结果和成片权限。同名素材或预置模型许可不得替代授权。预览读取本作品固定交接单 narration-receipt.json，引用 speech-import 下文件。禁止网页传路径和授权。撤权后停止确认、重新导出、恢复和客户端继续取片，不删除已导出的独立文件。私有原声与参考转写不入库。

此前状态 · d46ca3650d 只核本机三窗。CosyVoice-300M-Instruct 预置中文女的模型说明与音色使用范围分开登记。Draqiva 的 experiments/nl029-voice-d46ca3650d/revision/REVIEW.md 记录两轮调整。F2 起音疑增字，F3 尾句两路识别均异常。保留 B1p、B2、B3 原样，不拼入正片，不据转写判断听感。下文为早期调研。

2026-12-17 · 设计与静态核查。未安装或运行候选工具，未提交合成、上传音频或完成听评。现已接单。回执 msg_9d7f124b1763 报告 CPU 7 组、API 5 项通过，本地服务未监听，未生成试听。后续 msg_fb224631d2f7 确认模拟 HTTP 16 正例及 28 预期拒绝符合预期，但空白授权用途仍获 202、归档替换后 200 且摘要不符。接入侧精确匹配非空用途并校验实际字节 SHA-256，异常隔离。

**先打通本地短句试读。** Narralens 负责确定哪句话要怎么读、管理版本和选片。Draqiva 负责用已授权音色合成并提供可核验的音频。首轮沿用现有 CosyVoice3 和本地 ComfyUI，不加模型。请 Draqiva 侧先验证下列请求在实际工作流里的表现，回传各项差异和局限。Narralens 侧可并行做模拟响应测试。

## 现有接口与一条试读

服务根目录为 `C:\workspace\videoworkline\Draqiva`，相对 Narralens 为 `../Draqiva`。先读两侧 AGENTS.md。服务证据见 `app/api.py`、`app/domain.py`、`app/text.py::prepare`、`app/tasks.py::submit`、`contracts/voiceover_request.schema.json`。本任务只涉及旁白，勿改唱声生产路线。

1. 核对已启动服务。Narralens 的 `src/host/agent-driven/narration-startup-configuration.ts` 读取 `NARRALENS_NARRATION_` 前缀下的 `BASE_URL`、`VOICE_ID`、`AUTHORIZATION_PURPOSE`、`MODEL_REVISION`，并检查 `NARRALENS_LOCAL_ASSETS_ROOT`。用字面回环 HTTP 地址，如 `http://127.0.0.1:8090`。确认 ComfyUI 也在本地，服务会将参考音频交给它。不要代启停共享服务。
2. GET `/health`、`/health/comfyui`、`/api/v1/voices/{voice_id}`。核对模型修订、工作流版本及摘要、参考文本及摘要、`authorization_status=authorized` 和去首尾空白后与用途完全一致的 `authorization_scope`。未通过就停在模拟测试。
3. 由现有适配器提交 POST `/api/v1/voiceover/generate`，示例中的音色 ID 是占位符，需换成已授权配置。

```json
{
  "voice_id": "AUTHORIZED_VOICE_ID",
  "script": {"format":"light_markup","content":"你听见了吗？[pause=350ms]最后那一下，来自门外。"},
  "delivery": {"style":"documentary","emotion":"calm","speed":"normal","pause_policy":"strict","extra_instruction":"问句尾音轻抬，最后两个字压低收住。"},
  "output": {"format":"wav"}
}
```

4. HTTP 202 后保存 task_id、prompt_id。轮询 GET `/api/v1/tasks/{task_id}`，FAILED 保留原因，COMPLETED 后取同址的 `/result` 和 `/audio`。核对两项 ID、下载路径、WAV 类型、字节数、SHA-256、PCM 参数及实测时长。提交结果不明时查原账本，禁止盲重发。合成成功时 `human_voice_quality_accepted` 仍为 false。

| 目的 | 服务实际处理 | 编导用法 |
|---|---|---|
| 风格与情绪 | style ≤160，预置 professional_narration、documentary。emotion ≤60，预置 engaging、calm、warm、serious、excited。其余字符串作提示 | 每次请求共用一组，情绪转折处分段，先听是否保持同一人声 |
| 节奏 | speed 的 slow、normal、fast 映射 0.9、1.0、1.1。pause_policy 的 natural、strict、minimal 映射行间隔 0.15、0、0.05 秒 | 固定停顿先试 strict。行间隔不能消除模型自身换气，按成品波形对齐字幕 |
| 停顿 | script.content 长度 1–6000。plain_text 不接收停顿控制，light_markup 支持 1–10000 ms 的 [pause=350ms]，按换行及标记拆段 | 传送前检查非法标记、空稿及模型控制符。外来方括号标签会被转全角，可能读出，先移除 |
| 音调与重音 | extra_instruction ≤500，服务逐行加入普通话、风格、情绪和补充提示。无 pitch、F0、半音、逐字重音或 seed 请求字段，额外字段被拒 | 写“重读门外，尾音下落”等听觉目标。实测音高与听感另记，不能承诺精确升降调 |

## Narralens 需要补的链路

- `src/host/media/draqiva-narration.ts` 的合成入口已有 script_format 和 delivery，但 `narration-candidate.ts` 调用只传正文与绑定等信息。`narrationRequestDigest` 也固定按 plain_text 和默认 delivery 重建。仅改发送端会让恢复逻辑误判冲突。
- 建议每段冻结正文、朗读文本、格式、完整 delivery、音色绑定、片段 ID 和试读版本。字幕保留正文。候选入口、不可变记录、发送及摘要重建共享同一规范化序列化，旧记录缺省值保持字节兼容。已批准的新读法单独分配稳定工作单元，同版重试复用原单元。保留 ledger 的授权复查和冲突拒绝。
- 在 `tests/agent-driven/media/` 的 draqiva-narration、narration-adapter-ledger、narration-authorization-window 以及 `integration/narration-candidate-gateway.test.ts` 补测默认摘要不变、改情绪摘要改变、重启恢复不重复 POST、停顿越界、用途不符、错配音频拒收。仅选定版本经 ProjectCoordinator 入正式工程，复用 OpenFilm 和 NativeRenderer。回退时恢复旧默认读法及原候选，不覆盖历史。

## 试读验收与回交

用同一授权音色、参考摘要、模型和工作流。先用示例正文，基线取 documentary、calm、normal、strict、350 ms、空补充提示。每组只变一项，分别换成 serious、slow、700 ms、示例中的音调提示。服务从随机 task_id 派生 seed，不能假定同种子。若方向不稳定，每组再取两次独立样本，报告离散程度。依 Draqiva 共享 GPU 锁串行执行。

- **技术检查** 逐句核对漏读、错字、标记朗读、爆音和截尾。记录总时长、去停顿语速、问句后实际静音和末词有声段基频走势。慢速应比基线慢，长停顿应更长。音高按同一句同字比较，保留普通话声调，测不准标未知。
- **听评** 隐藏版本、匹配试听响度，分别听单句与拼接上下文。请听者标出感知情绪、重音、问句走向、音色漂移和偏好。再用“原来，最早亮灯的那栋楼，今天没有人。”复验。听不出差异则记录该控制未证实，回退基线。用户确认前保持待听评。
- **回交** 给出本地 Windows 试听路径、请求及参考摘要、版本、任务与提示 ID、服务侧 workflow_version.json 中的 seed、WAV 摘要、实测表、听评原话与选用原因。失败项附原因和可恢复点。不要附原始参考音频或凭据。

## 五个公开仓库的取舍

按 GitHub HEAD 提交号记录。链接指向核查文件。许可仅说明相应源码，模型、样音、服务额度和声音授权需分开核对。

| 候选与源码 | 许可及依赖 | 可借鉴部分与边界 |
|---|---|---|
| [aligh98/tts-director](https://github.com/aligh98/tts-director/tree/d97af42bc26fcf22302eb785dc5577a47699bb52/scripts) | MIT，Python 3.9+，tag_lint.py 用标准库及同仓 reading.py。ab.py 需要 ElevenLabs 密钥并能调用远端转写 | 首选参考口语改写、读音词表、标签预算、稿件摘要和 A/B 方法。重写中文检查，禁用远端脚本，不透传 ElevenLabs 标签 |
| [beatra-ai/ai-voiceover-generator-skill](https://github.com/beatra-ai/ai-voiceover-generator-skill/tree/27c430d0285632eeef9870d43689901930b45916/skills/voiceover-narration-studio) | MIT-0，Python 3.10+、Skill 宿主、Beatra 账号和内置 MCP 客户端 | 借用长稿拆分、选声复用及交付清单。服务操作依赖云端，当前不接入 |
| [elevenlabs/cli](https://github.com/elevenlabs/cli/tree/837b345064689186383af6eb0d15397183cd7fb7) | MIT，Rust 工程，Cargo.toml 含 clap、reqwest，可装发行版。服务调用需 API 密钥或联合身份 | 参考鉴权和命令行输出。无本地 CosyVoice3 推理能力，不用其参数替代本地接口 |
| [beatra-ai/ai-voice-cloning-skill](https://github.com/beatra-ai/ai-voice-cloning-skill/tree/644e7d408bb6ca6123acbbd2a5c9d1f624f46ffd/skills/voice-cloning-studio) | MIT-0，Python 3.10+、Skill 宿主、Beatra 账号。mcp_client.py 上传后调用 beatra.voices.clone | 只参考授权、样音质检、命名和短句确认。沿用已有 voice_id，不上传或克隆 |
| [dairymatrix-collab/voiceover-skill](https://github.com/dairymatrix-collab/voiceover-skill/tree/e6b919ca0a6d71a8b0794ff1b66dff51d8d8f745) | 同名候选按本地 Python 项目识别。顶层未见 LICENSE，不复制源码。requirements-skill.txt 含 numpy、soundfile，可选 Kokoro 或 Qwen3-TTS VoiceDesign 另需环境与权重 | 借鉴 resource_guard.py、audio_quality.py 的资源检查及 WAV 独立验证，复用本项目已有探测器 |

**建议预算** 一名熟悉现有工程的开发者，假设音色和本地服务已就绪。Draqiva 请求与停顿回归 0.5 人日，Narralens 参数贯通和账本兼容 1–2 人日，中文检查、试读证据和回归 1–1.5 人日，共 2.5–4 人日。另计排队与用户听评。精确音高控制需要独立验证模型或处理链，首轮不估为已支持功能。

## 公开脚本短窗的离线检查

当现场服务未运行，可让 Draqiva 主干仅交本机试配 WAV 和实际识别 JSON，使用本仓的无声检查。不得自动扩大授权或默认替换作品。每次改过音频都需基于新文件重识别，不能沿用旧稿的命中率。校验时传入实际公开稿及预先选定的首末句号（从 1 起，含两端）。

```sh
python3 skills/narralens/auto-edit/narration_review.py selected/B1p.wav selected/B1p.json public-script.json 1 4
```

回执绑定 sha256、lines 内每句 id、text、start 和 end，时间单位为秒。只读核对原文、序号、时长与估计边界，输出 review-only。核对模型来源、授权范围、转写疑点与听感仍需单独完成。禁止仅凭匹配比例替换工程。30 fps 公开稿使用该检查，长录音继续沿用正式交接。

## 知识长片共创准备

Windows 原录音台入口为 `C:\workSpace\videoWorkLine\Draqiva\recorder\Open-Recorder.cmd`，操作及恢复见同目录 HANDOFF.md。录音者自愿同意后再开始，先用随机编号，首选平静、温暖、好奇、轻快、郑重和沉思六种同句表达，按各用途独立确认。不在作品中存放录音者身份。

知识作品的「配音参考」只允许通过系统文件选择器选 handoff.json。每次重读清单与原始 WAV，核对同一说话人、首选、撤回、同意、参考范围、版本、强度、哈希和可解码性。只返回类别及数量。不会授予合成或采用权。已撤回的声音禁止再生成。合成后的定稿音轨仍须单独完成 narration_import 校验。离线副本无法自动获知原清单的后续撤权，使用前回到录音台实时清单复核。

本轮只用合成信号测试。禁止将参考读取、样例信号、模拟模型或预置计时音色记为真人情绪迁移通过。

### NL-029 · 合成参考对照
Draqiva 本机 experiments/nl029-formants-r1 的 SHA256SUMS 已复核 8 项。CosyVoice2 使用合成信号，不含真人。相同输入 A 复跑一致，A 4.56 秒，B 4.72 秒，指令加参考 3.64 秒。后者也用了参考，不能作为纯文字对照。更快的参考未使输出更快。模型读取参考有证据，情绪跟随和听感仍未确认。记录加载 24.282 秒，四次推理合计 86.72 秒。撤权后新旧四项均阻止。录音台和本机核验面板统一按六张卡片的名称显示，情绪标签不指定成片段落。

Draqiva 复核回执 msg_38d25ff319cf。300M-Instruct 免 WAV 仍带预置声线条件，缺独立用途凭据。CV2/3 instruct2 需参考或缓存。A、B 同速输出内低能量间隔分别为 0.15 秒与 0.39、0.31 秒（10 ms RMS 低于 −40 dBFS 至少 100 ms）。指令条件也变更参考 token，无法隔离情绪因果。纯文字无声线条件对照未运行，不扩大许可。

### 9a1b02ee · 本机录音台原录短段

作品共 1–6 镜，每镜选一个不同的首选情绪。选取原录台实时 handoff.json。默认受信目录 Draqiva/recordings/emotions 由录音台首次建档创建，隔离测试可经本机进程 NARRALENS_EMOTION_ROOT 指定另一私有目录。页面不传路径，只指定类别和作品修订。逐句核对首选、同意、直接采用、精确文本、强度与版本、文件和摘要。参考权限不能代替直接采用。录音试录任务共用同一句话，只适合比较演绎，不适合直接配不同台词。原录试配需要与实际文稿一致的独立条目。

预览会留存本机 WAV 和按版本隔离的授权记录、PCM。录音变更后必须重新选择。原 take_ 编号的录音台原录不能只靠离线回执使用。每次复核重读受信来源，缺失、清单变化或撤回时拒绝先前记录，含历史恢复和新媒体请求。不远程删除已导出文件，不回收已发给播放器的字节。不授权发布、商业或训练。既有独立试配回执继续适用原核验，不将其当作实时参考合成回执。追加、替换导致的新版本将保留本机旧记录和分版 PCM，未实现自动清理。

### NL-029 · 参考声派生试配

制作端按计划顺序交接每句 PCM16 WAV 与 draqiva.reference@1。scope 只接受 local-preview。用 speech-import 中按内容寻址的 dqs- 文件记录匿名说话人、录音标识、情绪、清单修订及原字节摘要、目标镜号、台词和指令 UTF-8 摘要、模型和运行标识、成品摘要及全句范围。不同运行可重复使用相同参考。核对原录的 reference 授权、首选与录音摘要，拒绝原样返回参考 PCM。不会将原录 WAV 拷入该派生包。受信本机制作端负责模型运行的真实性，摘要仅供一致性检查，不能证明情绪或抵抗本机伪造。

制作端调用 emotion_reference.stage_synthesis(root, plan, outputs, grant=本机批次标识)，outputs 顺序为 (wav_bytes, receipt)。成功后由制作端将返回的既有 narralens.import@1 原子交接为作品内 narration-receipt.json。界面沿用「预览已授权试配」。不通过网页指定路径、加载模型或改变正式工程。按录音清单整版保守失效，任何修订都可能要求重交接。失效时已暂存文件不视为采用。

### 123a87f9 · 真实模型局改

Draqiva 回执 msg_202f7022f859，experiments/preview-real-abc-01。以合成信号参考，CosyVoice2-0.5B 使用 CPU、同种子、同清单修订，输出 24 kHz 单声道 PCM16。成功批加载 14.719 秒，A 平静 4.56 秒、推理 20.891 秒，B 平静 8.28 秒、推理 28.828 秒，C 轻快参考 6.76 秒、推理 24.969 秒。首次因模型标识含点号被拒，改为 CosyVoice2-0_5B 后重跑。非真人、仅内部试配。SenseVoice Q8 对 B 的「去了哪儿」识别成「去人哪儿」，C 识别一致，A 数字归一后一致。不能据此推断情绪、声音相似性和真实听感。未外放。未产生外部推理请求。

同一受信本机制作端可只交接原计划中的连续子序列，仍须按原镜号匹配，交接单不由浏览器签发。stage_synthesis 使用局部 plan 和相应 outputs。旧整稿中的其余授权须继续有效，原录音清单换版时须重新交接全部受影响镜头。当前为文件交接，尚无在客户端启动模型的按钮。

### 连续镜头批次交接

制作端可在 Narralens 运行环境用 emotion_reference.py 的本机命令交接真实批次，参数见业务手册。仅接收已登记作品和当前修订，持有同一写锁，使用已有 stage_synthesis 验证再原子替换试配单。范围由批次的镜头标识和顺序确定。重复提交同一单不重写。交接与采用分离，冲突或待决定提案先处理。旧版明确指定整稿或镜号的命令保留。

隔离工程复用 Draqiva 合成测试 A、B、C，未调用家庭音频。受信工具交接 A/B 后在桌面宽度用按钮预览，C 在 390 宽用同一按钮匹配到第二镜。原第一镜保留，第二镜从约 8.6 秒到 7.1 秒，撤销、重开、恢复通过。验证乱序、过期版本、相同批次重发，未改分镜。展示的平静和轻快来自参考授权记录，不能替代听感判断。制作端仍需提供经核验的实际合成结果。

### 逐镜试配前的导演安排

受信制作工具在本机调用 emotion_reference.prepare_jobs。输入登记作品与修订、匿名录制者、连续范围、模型和本批编号。在写锁内复查稿件、来源、清单、情绪和参考权限，输出供 Draqiva render_preview 逐句使用的参数。内存交接，未创建第二套任务库。授权和成片用途独立。当前只读参数，不从客户端直接启动合成，也不把制作过程作为新一轮聊天内容。

复用合成信号实验 A/B/C，在单独进程让 Draqiva 的 _freeze 校验两份实参。第二镜「先停一下，再问。」包含句号，UTF-8 摘要相同。无此读法的原回执被拒。撤回并重新安排后，新批次按同一录制者检查。第二镜改轻快后原平静回执被拒，轻快回执预览后采用。通过的是读法传递、情绪选择与局改恢复，未用新读法再推理，未证明情绪迁移或同一真人音色一致。

### 长稿分批准备

同一版的镜头已经安排情绪和读法时，prepare_jobs 可分别准备第 1–6 镜和第 7–11 镜。每批在原锁内核验实际参考，保留全片镜号和同一批号。首份试配交接仍要求全稿连续、来源有效、同一说话人、对应读法与情绪。分批准备不产生新的授权。脱敏工程先取第2镜再取第1镜，排序后参数与整批一致，Draqiva 复核标点摘要。漏交第二镜、读法不匹配和情绪错配均被拒。A/B 和 C 试配仍来自已有合成测试信号。未使用真人音色，未以新读法推理。

### 实时与副本

从原生文件框选择历史副本可以查情绪，不能据此确认当前录音台仍授权。实时根默认指向 Draqiva/recordings/emotions。预检结果不传出录音者编号、逐字稿、路径或摘要。选定的参考逐字稿含模型控制符时不传给制作端。只具备直接采用权限的条目不计入合成参考。首次录入由本人自愿完成，未授权的用途保持关闭。

按镜撤回仅更新当前版本读法。制作端重新准备所选范围，缺安排拒绝，不从已撤回的读法推断授权。已入片音轨沿用原有声音撤权规则。
