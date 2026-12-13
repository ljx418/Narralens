# NL-004B5/C4 本次实施释放

用户已批准聊天稿、三类图解方向、p03平实声音及p02/p04分语义声音短样，并批准继续。本次MAIN唯一生产writer；旧WIP、原片及封存包不覆盖。实际W为Narralens-agents/main-integration，HEAD fe665c32，分支agent-driven/main-a-integration。

范围：Storyboard增量可选explainer_scenes（闭合typed vector输入，无任意HTML/JS/路径）；既有30fps/整数摘要域不变，所有几何使用百分之一像素整数；既有assembler编译纯frame源与JSON sidecar；plan和prepared verifier重建并逐字节核源。processor沿原已校验Storyboard真实input_refs传入，无第二artifact/Job/timeline/renderer。背景保留video/audio资产规则，不夹带图像资产支持。

三个recipe为比较/条件链/手绘概念，层由受限rect/text/polyline原语表示，不能提供JS。单page原生clip与内部source层编辑要区分，不声明每个SVG子层是独立原生clip。完整所选三段声音只补未有的语义短句，不重生已选前缀；实测音频/字幕/揭示时序回流。D正式采用/整片重制仍不包含。

必须一起核：schema/types/static validators、plan/assembler、prepared verifier、processor真实input_refs通路与原回归。before保留全部即将修改字节及19份原封存受保护实现。原NL-004.0/current-tip门检查生产文件未变，因此实施后该项会如实失败；不得改旧门调绿。历史文件和原实现字节可由新archive逐份证明，不把合法新实现说成冻结没变。

出门：闭合合同拒绝注入/错ID/越界/不完整揭示；确定性编译；旧合同向量保留；实际prepared生产路径正例/篡改拒绝；新音频时序有事实绑定；资源通过才短原生渲染。资源不足时保留源码/测试进度，准确披露未跑项，不用离线拼片替代NativeRenderer。
