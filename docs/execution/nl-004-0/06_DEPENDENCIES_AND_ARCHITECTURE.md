# 三线依赖与目标架构修订

## 当前真实边界

旧长片：Codex/准备脚本→Draqiva真实声音→SenseVoice锚点→PIL/SVG图层→既有FFmpeg审片脚本→离线影片。
产品底座：MCP→CreativeService/固定Run→既有Job/素材/原生stage→NativeRenderer/OpenFilm；正式采用经ProjectCoordinator。此旧片尚无正式原生项目绑定。

## 共同契约

旧Script/Storyboard/Asset合同闭合；新NL004段落字段/SceneSpec/VoiceDirection作为候选格式先设计兼容映射。保留现有c01-p02等ID；新的audit:claim只是审计别名，不作为生产claim_id。paragraph/shot/native clip不是一一对应。所有reveal用相对整数帧；fps_ref须能解析到当前30fps，不以浮点秒累积。

```mermaid
flowchart LR
 N[文案revision与claim/source] --> V[VoiceDirection候选与能力快照]
 V --> A[真实音频hash与实测时长]
 A --> T[SenseVoice锚点/字幕映射]
 N --> S[解释意图/VisualPlan]
 D[数据source revision] --> S
 S --> L[SceneSpec/图层源]
 T --> L
 L --> P[现有原生stage/Assembler]
 A --> P
 P --> R[现有NativeRenderer/OpenFilm预览]
 R --> H[人工质量评审]
 H --> C[现有Coordinator受控采用]
 C --> E[重开编辑与再次导出]
```

图为依赖与验收路径；不代表相关新接口已实现。预览不自动采用，采用成功才写revision/snapshot。D阶段还须验证真正的再导出，不能用离线审片替代。

## 最小新增职责

- A：扩展现有文案Skill；候选Narration/Claim/Source侧录与意义diff，不建新内容数据库。
- B：新增薄ExplainerSceneCompiler适配器，把经校验SceneSpec变成OpenFilm page/frame(t)及可编辑源。复用DraftWorkspace/Assembler，不新增render API或Remotion。
- C：优先从既有Voice脚本提取可复用测时/对齐与能力映射，而非先造通用VoiceTiming服务。ComfyImagePort名称也只是对既有transport的拟议封装，不预先搭服务壳。
- D：沿现有prepared-source/approval/impact/locks/Coordinator采用；不增加project_transaction第二状态机。

## 失效传播

| 改动 | 必须失效 | 应复用 |
|---|---|---|
| 只改文案表达且含义不变 | 对应声音、对齐、字幕与语义相关图解需重验 | 仍适用素材与已核数据 |
| meaning_change=true | 上述依赖 + 内容批准 | 不静默继承旧批准 |
| 只改VoiceDirection | 对应音频；波形改变仍重新ASR核对 | narration revision、无关图片/数据 |
| 音频时长改变 | 字幕/reveal/镜头边界与消费者；遇锁提示冲突 | 无关章节及不依赖时长的矢量源 |
| 只改图解样式 | 对应scene/预览/输出 | 旁白、ASR、字幕与未改Comfy图片 |
| 数据/source变更 | 对应图表/SceneSpec/相关批准 | 无关场景 |

hash包含文案/VoiceDirection/音频/对齐/数据/SceneSpec以及workflow/model版本。相同duration不意味着能复用旧语音锚点；单纯style变化不应触发整片图像再生成。候选状态不允许自行声称approved/adopted；真实回执决定采用。
