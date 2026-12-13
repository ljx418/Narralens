# ComfyUI Workflow Inventory

本轮27个只读GET，均返回成功；3套主workflow的逐class节点均存在，配置模型名在运行时loader可选项中。没有提交prompt、加载模型、出图或卸载模型。之前全量/object_info超时不等于节点缺失；本轮复用已有逐class查询方法。

| Workflow | 实际输入 | 实际输出 | 当前结论 |
|---|---|---|---|
| Draqiva cosyvoice_voiceover_api | node4 reference WAV；node5 reference_text/script/speed/line_gap/seed；node3 Fun-CosyVoice3-0.5B | node7单WAV/audio/draqiva；node6试听引用 | 已有历史配音成功，当前节点存在；本轮无生成 |
| comfy-reference-assets Qwen Image2.1 | LoadImage101真实参考；TextEncodeQwenImage21 node5提示词/负向；Unet2、CLIP3、VAE4；KSampler8 seed | SaveImage10的PNG引用 | 权重名/节点存在；模板为参考图流程，select_reference_image.png是假输入占位，不能直接宣称可运行 |
| comfy-reference-assets MiniMax H3 Image | LoadImage101等参考；UNET2、CLIP3、VAE4；Conditioning/Noise/LCM/Scheduler等 | SaveImage10的PNG引用（以保存图节点原图为准） | 权重名/节点存在；重模型与共享GPU，尚未做兼容/资源/真实结果测试 |

精确node ID、I/O字段、参数、workflow SHA在evidence/comfy-workflows.json；23个实际模块文件hash在node-module-fingerprints.json，ComfyUI为0.46.0、Python3.12.10、PyTorch2.9.0+cu130。节点没有统一版本字段，以模块字节和core版本作为此次快照，不能据此保证部署完全可复现。

Qwen配置：qwen-image-2.1-Q6_K.gguf、qwen3vl_8b_bf16.safetensors、qwen_image_2.1_vae_bf16.safetensors。
H3配置：minimax_h3_image_pruned_int8_convrot.safetensors、qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors、minimax_h3_image_vae_fp16.safetensors。H3 UNET文件约20.98GB，不代表它的实际显存峰值。大权重本轮只stat元数据，没有重新全量hash或加载。

UnetLoaderGGUF本机实际python_module为custom_nodes.ComfyUI-Workflow-Encrypt-master，不应按惯例假定是另一个GGUF插件；已记录实际模块hash，B4使用前固定真实实现。

另外6套已有H3视频、Wan I2V、RIFE/超分/SeedVR2工作流只登记路径/摘要/节点类，未做runtime验证，见additional-video-workflows-deferred.json。不扩展成当前golden的前置任务。

优先一个模板：先做SVG/HTML + 可编辑手绘；如确有插画理解任务，再选Qwen参考流程做短/低分辨率候选实测。没有合适参考输入或资源预算时，不伪造空参考、不换远程收费节点。H3仅后备，当前不批准重型运行。

Comfy只生成无事实文字的概念插画，数字、中文图表标签、箭头与来源叠在确定性层；记录AI生成标识。队列为空不等于GPU空闲，本次GPU利用率61%。取消/超时只针对自有prompt，禁止全局interrupt或清理其他项目。
