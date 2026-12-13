# NL-010 · Draqiva 旁白适配与本机测试

MAIN 裁定选 Draqiva/CosyVoice3 作为新增声音服务。此次实施只做适配层。独占新增 src/host/media/narration-provider.ts、src/host/media/draqiva-narration.ts 与 tests/agent-driven/media/draqiva-narration.test.ts 及本目录报告。兼顾复用，若现有合同足够可少建文件。先以相邻 Draqiva 的路由实现和原有 produce-voice.py 为准，核实健康、授权、提交、轮询、结果和 WAV 下载合同。只支持经证实的参数。Host 生产接线与公共合同仍由 MAIN 负责。

测试使用真实 HTTP 协议的 loopback 临时 fixture 与合成 WAV。声档必须是显式配置、服务确认授权且适用于此用途；验证响应归属、状态、字节大小和 WAV 内容，收据含请求与产物摘要，人工声音认可保持 false。配置缺失、不可达、取消、未授权、服务失败、下载不符时不能产生成功收据或回退 SAPI。用现行持久化 Job/attempt 边界规划幂等：上游若无幂等键，记录提交结果不确定的受控错误，禁止在 POST 结果不明时自动重发，禁止用进程内 Map 声称已做到持久重放。把需 MAIN 决定的持久化接缝写进报告。

本轮禁止启动或停止共享 Draqiva/ComfyUI、生产 Host，禁止真实生成、使用本人声档、模型下载及长片渲染。交付源码、精准回归和报告，列明测试与退出码、读到的服务实现、Host 接线建议及未验证项。仅 MAIN 可签真实服务验收。遇 429 停本票。
