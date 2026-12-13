# NL-004B5/C4 实施候选：最终验证与原生渲染受资源阻断

Windows入口：C:\workSpace\videoWorkLine\Narralens\docs\execution\nl-004-native-integration\review.html

已实现可选Storyboard.explainer_scenes、整数向量合同、纯frame编译、plan/assembler/verifier重建与消费者图；沿原artifact input_refs，无第二来源库、Renderer、timeline或Job库。无scene的旧行为保留。

97项/6文件受影响测试子命令通过，守卫记录exit0、峰值470896640 bytes；执行器会话曾返回143，差异保留。随后round描边修订的31项专项通过，已有typecheck exit0。最后统一同源static-validator/typecheck/tests/build/build-m5在首命令前因Windows空闲1.53GiB<轻量3GiB被拒，exit3，不能签最终整门通过。

真实三段372字，选定前缀直接复用，仅补3尾段。82.9667秒/2489帧，末尾补160个24kHz静音采样，无调速；40单行短cue，字内时序为ASR段锚字符插值，不是强制对齐。最终音频−20.90LUFS / −1.50dBTP；新尾段及拼接完整听感未审。

实际内容源由生产Assembler生成9个原生clip，源摘要、文件、固定上游和96px@1080字幕设置解析已核。但没有真实Host prepared proof或正式项目绑定，adoptable=false。生产worker测试的eligibility为既有TEST ports，不冒充MCP用户权限总验。

原生重型预检时Windows空闲5.52GiB<8GiB；之后降至1.53GiB，轻量复验也无法启动。Chromium未启动。自己的TTS全部COMPLETED；未降预算、重启/卸载共享服务或杀其他项目，资源变化原因未归因。

资源恢复后先运行run_final_checks.py，每次独立validations/attempt-*，固定源码、失败停止且不覆盖。通过后运行render-selected.py，仅一次既有NativeRenderer；未知旧started状态拒绝重启。渲染后还须真实全解码、截图、查字体/单行字幕/揭示，才能给完整样本审片。

当前静态合成不是原生截图；内部vector层是source编辑，不是GUI独立clip。D正式采用、整片推广及V1均未通过。原片、旧WIP、失败记录保留；本轮未Git提交或push，未宣称干净树。

原NL-004.0/current-tip门因授权实现修改而返回1，不改旧门调绿。131冻结文件、111候选文件、原Spec及19份原实现字节另行保全；详见historical-preservation.json和before。
