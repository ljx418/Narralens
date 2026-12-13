# Codex NL-004 开工交接

本轮先执行 NL-004.0 只读盘点和黄金样本冻结，不立即修改正式工程。

定位真实代码：
- narralens-explainer 与现有文案 Skill；
- Draqiva FastAPI 路由、ComfyUI 调用、CosyVoice3 节点图和真实参数；
- SenseVoice、字幕和时间锚点；
- ExplainerSceneCompiler（确认存在与否）；
- NativeDraftAssembler、NativeRenderer、Coordinator、impact/locks/journal/recovery；
- 21:43 研究片离线脚本、素材、配音、字幕和复现命令。

输出：代码地图、复用清单、90 秒样本 hash、provider capability matrix、ComfyUI workflow inventory、依赖图、资源基线、测试方案和 GO/NO-GO。

禁止：
- 第二套 renderer/timeline/Job DB；
- Remotion 作为生产最终渲染；
- 假设 TTS 支持未经验证的 emotion/speed/SSML；
- ComfyUI 生成事实数字和图表标签；
- 绕过 Coordinator 写 OpenFilm；
- 一次性重制整部影片；
- 将 video-talkcraft PolyForm Noncommercial 代码未经授权纳入商业生产。

实现纪律：一个 ticket 一个可验证改动；先 Skill/Schema/离线预览，后正式采用；先确定性 SVG/HTML，后 ComfyUI；候选不自动写正式工程；产物记录来源/许可/模型/workflow/version/seed/hash；每阶段产出 evidence manifest。
