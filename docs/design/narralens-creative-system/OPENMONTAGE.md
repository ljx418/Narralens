# V4 · OpenMontage 接入边界与可复现证据

设计基线 37b5fd44。V4 使用主计划的 NL-015…021。V4 已完成上游映射、片段索引与选段的模块验证。NL-018 为候选粗剪，NL-020 仅只读预检通过。NL-019 已指定美食与旅行素材，待本地预检，口播后补。 跨端恢复未验。使用现有子模块 vendor/OpenMontage，固定 9327439db69021ab4b0e2776729bf3b58fdb5a87。该检出 LICENSE 为 GNU AGPL v3 文本。保留来源、许可和修改记录，分发或对外服务前核对适用义务、模型与素材许可。不要默认可整库无条件复制。

## 实测边界

在仓库根执行以下命令。2026-12-17 六条均能读取。只有 documentary-montage 返回 idea、scene_plan、assets、edit、compose 五步。其余含 compose、publish。读取成功不证明工具安装或出片。

```bash
cd vendor/OpenMontage
git rev-parse HEAD
python3 -B - <<'PY'
from lib.pipeline_loader import load_pipeline_readonly, get_stage_order
for name in ('clip-factory','podcast-repurpose','documentary-montage','cinematic','hybrid','talking-head'):
    print(name, get_stage_order(load_pipeline_readonly(name)))
PY
```

## 先复用再适配

| 入口 | 上游 pipeline_defs 下同名 YAML | 取用 | 不满足时 |
|---|---|---|---|
| 长口播拆条 | clip-factory | 取段、开头与独立性审查 | 原意不完整扩回原句 |
| 访谈或个人口播 | podcast-repurpose、talking-head | 说话轮次、分镜、补画面 | 不确定讲者保留连续原声 |
| 旅行、美食 | documentary-montage | 先读素材再定场景与顺序 | 不足列缺镜，不虚构 |
| 卡点与风格参考 | cinematic | 只借节奏、色彩与声音设计 | 无音乐权利沿用现场声 |
| 旁白混合实拍 | hybrid | 补述与实拍交替 | 无服务保留同期声 |

已有 src/host/server.ts 接入 src/adapters/openmontage 下 ControlledAgentRunner、ProposalAdapter、ProposalComparisonAdapter。复用提案比较，不把现有校验器视为素材分析器。优先调用 lib/pipeline_loader.py 和 tools/analysis 下 scene_detect.py、frame_sampler.py、audio_probe.py、audio_energy.py。先核对每个工具依赖和外联行为。transcriber.py 与现有本地转写择可用者，silence_cutter.py 仅评估切点，tools/video/video_trimmer.py 只在需要时产出可追溯的候选衍生段。禁止直接覆盖原片。

NL-015 从 YAML 按明确名单读 stage 与关联 Skill。idea/research/proposal/script 绑定本地证据与现有提案，scene_plan/assets/edit 产出候选。compose 映射 C06，publish 禁止。未知步骤停该路径。只传批准的参数与本地文件，禁用任意命令、下载、上游 checkpoint 写入、付费调用与发布。记录管线 SHA、步骤、实际工具、跳过或替代理由、依赖、失败和输出摘要。不能直接调用时用相同样本比较上游与现有工具的时码、漏切、耗时、峰值内存，留证后选替代。上游升级不自动跟随。

## 组件契约与写权

以下新增名称为目标逻辑接口，不代表已有文件或可调用 MCP。候选数据通过现有 artifact 引用传递。只有 C08 能采用正式变更。

| NL / 责任 | 目标落点 | 上游 → 输出 → 消费者 | 权威与失败语义 |
|---|---|---|---|
| 015 A | C03 src/adapters/openmontage/PipelineBridge | C01 意图及工具清单 → stage 映射与能力缺口 → C04 | 只读 vendor，版本变化拒绝沿用旧结果 |
| 016 A、B 核源 | C04 src/host/assets/SegmentIndex | 登记资产 → source_id、sha256、起止 PTS、time_base、关键帧、转写、声音、权利、置信度 → C02 | 原片只读，索引为派生物。源变化只失效关联项，坏片隔离 |
| 017 A | C02 src/host/creative/EditProposal | 片段与必留/禁用条件 → 有序选段、备选、依据、音频意图、锁 → 已有比较服务与 C06 | 候选不承载播放时钟，禁用或越界拒绝。短缺列空缺 |
| 018 A | C06 src/host/render/native-draft-plan.ts、native-draft-assembler.ts | 提案 → 源入出点、独立声画映射、字幕和图层 → C07/C08 | 统一以源 PTS 半开区间换算输出帧，变帧率按时间戳。原生不支持时登记可逆预切片，禁止静默从零取片 |
| 019 MAIN | C05/C12 现有配方与对照工作台 | 已选片段 → 同码预览、备选、缺口 → C06 | 只保存选择意图，保留锁定片和原声。回退到上个有效修订 |
| 020 MAIN | C01 skills/narralens、src/mcp 与 C09 | Skill → 已发现的工具与运行回执 → C12 | Host 独占作业。中断后先读回项目、修订和作业，一致才恢复 |
| 021 MAIN、独审 | C10/C11/C12 | 已采用快照 → NativeRenderer → 本地审片包 | 记录版本、文件摘要、权利与运行成本。缺包不签收 |

选段示例仅说明字段语义。源时间基为 1/1000 时，[12500,16800) 代表 4.3 秒。同一素材可以多次取段。source_audio 为 keep、duck 或 mute，独立声音引用可保持原声换画。旁白不得隐式覆盖 keep。字幕从最终选段重映射，严禁对已有烧录字幕再烧一层。缓存键至少覆盖源摘要、管线及工具版本、区间、选项与读法。沿用 Host 去重和锁，不自建数据库。

验收按 [05](05_IMPLEMENTATION_ROADMAP.md) 和 [06](06_ACCEPTANCE_PLAN.md)。单镜失败恢复到对应源片与候选，旧聊天入口及旧工程继续可用。
