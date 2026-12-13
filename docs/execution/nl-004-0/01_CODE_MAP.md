# NL-004.0 真实代码地图

B=`C:\workSpace\videoWorkLine\Narralens`；W=`C:\workSpace\videoWorkLine\Narralens-agents\main-integration`。`B/...`专指`B/docs/execution/chat-to-video-v1/inputs/china-us-2040`。源码已继承WIP，HEAD不是全部当前文件；以evidence文件摘要为本次读盘版本。

| 实体/路径 | 实际状态 | 职责/限制 |
|---|---|---|
| B/.agents/skills/narralens-explainer/SKILL.md | 既有试用 | 流程/数值比较静态SVG及点击揭示，非生产Compiler |
| B/.agents/skills/narralens-explainer/scripts/render.py | 既有试用 | 两类pilot格式，不接受NL004 SceneSpec，也不生成OpenFilm场景 |
| W/skills/narralens/SKILL.md | 既有 | 入口、MCP与离线准备权限；不能代签用户决定 |
| W/skills/narralens-lib/lib/outline-composer.md | 既有、需扩展 | 观点/方法/证据分层；尚无NL004三版本claim_diff实现 |
| W/skills/narralens-lib/lib/personal-outline.md | 既有 | 个人观点和旁白准备 |
| W/skills/narralens-lib/lib/narrative-method-cards.md | 既有 | 六位UP抽样方法，不是完整风格模型 |
| W/skills/narralens-lib/lib/visual-and-voice-intent.md | 过时描述 | 仍写声音服务未来提供，应在C1改文档，不能当当前阻塞 |
| W/contracts/agent-driven-a.schema.json / W/src/contracts/agent-driven-types.ts | 既有、闭合合同 | ScriptParagraph只有paragraph_id/text；StoryboardShot含paragraph_id、asset_id、duration_frames、caption、concept_text；ArtifactContent仅Script/Storyboard |
| W/src/host/creative/creative-service.ts | 既有 | 创作内容/版本；新文案与Scene/Voice字段不可直接塞进闭合合同 |
| W/src/host/creative/fixed-workflow-service.ts | 既有 | 复用Run阶段与审批，不创建第二工作流数据库 |
| W/src/host/agent-driven/local-asset-registry.ts | 既有、需映射 | 本地注册kind仅video/audio；PNG/SVG不能假装已经可通过同一资产合同导入 |
| W/tools/personal-comfy.py | 既有可复用 | 本地候选submit/collect/download、逐class查询、拒绝API节点；不采用、不承诺自动取消或统一GPU调度 |
| W/tools/inspect-local-comfy-design.mjs | 只读设计脚本、路径假设有风险 | 从实施树dirname推导comfy工作流兄弟目录与本机实际根不同；不要直接执行其写报告流程 |
| Draqiva/app/api.py / contracts/openapi.json | 既有且live核对 | 8090 HTTP；generate任务/读取结果与WAV；无公开seed/cancel/idempotency/capability专用路由 |
| Draqiva/app/domain.py / app/text.py | 既有 | 真实输入枚举、软提示编译、显式pause与速度映射 |
| Draqiva/app/tasks.py / app/comfyui.py | 既有 | 任务UUID随机seed、固定节点绑定、HTTP轮询、结果归档；这是已有外部服务台账，不新增Narralens Job DB |
| Draqiva/contracts/cosyvoice3-binding.json / workflows/cosyvoice_voiceover_api.json | 既有 | 五节点图、参数与output_node7；版本cosyvoice3-narration-1 |
| Draqiva/.p0-comfy/custom_nodes/draqiva_p0_audio/__init__.py | 既有实际节点 | 引用音色+instruction零样本合成、分段静音、统一响度；不是SSML引擎 |
| /mnt/c/ComfyUI-aki-v2/ComfyUI/custom_nodes/comfyui_fl-cosyvoice3/cosyvoice/cli/model.py | 既有模型实现 | CosyVoice3Model.token2wav约424行：speed通过mel线性插值，不等于语义节奏控制 |
| B/.../full-film-preparation/produce-full-voice.py | 既有离线脚本 | <=100字语义分组；AI/PWT等spoken_text替换；调用现有pilot及真实服务 |
| B/.../full-film-preparation/align-full-voice.py | 既有离线脚本 | SenseVoice CPU、VAD3000ms；ASR片段锚点+字符插值，不是forced alignment |
| /mnt/c/workspace/navia/.navia/asr/models/funasr-sensevoice-small-q8 | 既有文件 | 现有可执行程序、q8 GGUF及VAD；本轮未加载或推理 |
| W/src/host/render/native-draft-plan.ts | 既有 | 校验Script/Storyboard、30fps、旁白必须覆盖总帧及字幕范围 |
| W/src/host/render/native-draft-assembler.ts | 既有 | 类PinnedNativeDraftAssembler；只写保护根之外的stage，输出film.html/场景/VTT/rights。conceptPage当前静态frame()，不是动态图解 |
| W/src/host/render/assembly-ports.ts | 既有 | NativeDraftAsset.kind为video/audio，NativeDraftRequest接既有Script/Storyboard；新图解必须做明确合同适配 |
| W/src/host/render/native-renderer.ts / openfilm-render-worker.mjs | 既有 | 固定OpenFilm、独立子进程、资源/取消控制；本轮不运行 |
| W/src/host/projects/project-coordinator.ts | 既有 | ProjectQueue、recovery gate、锁、journal/commit、revision/snapshot/outbox；唯一正式采用边界 |
| W/src/host/agent-driven/created-source-adoption-service.ts / created-source-change-service.ts | 既有 | 受控原生SOURCE_ONLY→采用/修改；D阶段复用，不另起提交系统 |
| W/src/host/projects/revision-store.ts | 既有 | node:sqlite、事务、事实、outbox；本轮不打开数据库或写表 |
| ExplainerSceneCompiler / VoiceTimingAdapter / ComfyImagePort | 未实现 | 在实施src/contracts中搜索无实现；不能把架构图、Skill和API transport当已接线 |
| B/.../full-film-preparation/render-full-film.py | 既有离线交付脚本 | FFmpeg分片、全屏48%暗蒙板、ASS、拼章及连续解码；非第二个新增生产Renderer，不把它升级成旁路正式采用 |

源码定位不等于运行验收；本轮只有只读HTTP、Schema探针与旧片截取/解码。未执行pnpm check、原生render、工作台采用或模型生成。
