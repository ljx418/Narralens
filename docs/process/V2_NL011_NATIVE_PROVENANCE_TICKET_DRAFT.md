# NL-011 原生预览工具身份证据实施草案

待判据 R2 独审明确无影响本合同的问题后，由 MAIN 发布。实施根 `Narralens-agents/main-integration`，HEAD `fe665c32c491d2acc526fa4f05d334e58e436841`。单一 ClaudeCode writer。使用同一渲染进程和原生封存链，依据 [实际调用接缝](V2_NL011_RENDER_BINDING_DESIGN_R1.md)。

| 拟改路径 | 开工 SHA-256 |
|---|---|
| src/host/render/openfilm-render-worker.mjs | 3e184e644bacab6f06fbb6307a1ce6cd87e4b6f70a9d631fa79792123b94cfa7 |
| src/host/render/media-process-policy.mjs | 3d448ff79c497ee5e123f6931c554a716bc033088e05e701e1de42e48ae995bc |
| src/host/render/native-renderer.ts | aa870b92a3c4836f570487f9af4c0f63dda620d2429aeee819e68b60ccb4d141 |
| src/host/render/openfilm-render-pin.json | 6ef0672991fc3879ac592090ebc203bb6c513a894c2da4e2aa5c2c88ffd07372 |
| src/host/render/preview-prepared-source.ts | 98e61698daa0072faab03b7674bc3311fd55de18fda89365856ed77fe9de2fa4 |
| src/contracts/prepared-preview.ts | 7da67257dd016fa4aeff34ca418642467ec0a999b91d518eda0a507ebed8c6c0 |
| src/host/agent-driven/created-preview-receipts.ts | bf51dbab3b6ef6a6ae6114b79ca88d7456c51a8540b304f3868972923b5313d7 |

准新增默认 Vitest 范围内的 `tests/agent-driven/media/native-preview-tool-identity.test.ts`，验证受控启动、响应解码与预览收据传递。独立的 Worker 回执路径 `docs/process/V2_NL011_NATIVE_PROVENANCE_WORKER_RECEIPT_R1.md`。生产文件仅以上列表。若需要改超出白名单的声明文件、外部适配器或 H5 driver，先报告原因和受影响的冻结字节。

1. 在已存在的 Worker 进程策略捕获实际启动的 Chromium/headless shell、ffmpeg 和被观测到的 ffprobe，保留现有 argv、进程组及本地协议策略。裸命令使用实际传给 Node 启动函数的已解析路径，绝对路径规范化。仅记录成功启动并可验证身份的工具。安装树或 PATH 探测没有使用证据时继续为空。核实前后文件身份与 SHA，无法确认、运行时变化、同类冲突返回缺失，不阻断既有的正常预览行为。不得放宽媒体、离线与进程控制。
2. Worker 在普通和带 checkpoint 的现有最终响应点传回工具列表，NativeRenderer 在现有进程退出验证后校验并暴露可选字段。全缓存命中、无本次浏览器启动不能产生完整实际渲染工具身份。不要用 checkpoint key 替代证明，也不要新增持久化缓存状态。
3. PreviewPreparedSourceService 保留同一调用结果，绑定现有 `preview` part 的 SHA，生成可选 `renderer_identity: {artifact_sha256, tools: [{tool, binary_path, binary_sha256}]}`。用只读合同校验纳入原 canonical receipt digest。保留旧收据及测试替身的缺字段兼容，齐字段但非法或摘要错配一律拒绝；外部 ReviewMedia 响应仍使用既有显式投影，不扩展公开字段。
4. 测试至少覆盖实际工具与同目录未使用的替身、失败或重复启动、不同身份冲突、无启动的缓存形态、管道未返回身份、同一 preview 正确绑定、跨产物/非法形状拒绝、旧收据读回。通过现有 pin 校验；只更新实际改动的 Worker 与进程策略 SHA。回执列出源码 SHA、真实命令与未运行项，冻结后独审。生产 Host、真实渲染、PLAN、H5、Route B、下载和 Git 写入均超出本票。
