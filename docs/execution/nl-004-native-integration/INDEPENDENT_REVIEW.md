# 独立只读复核

上下文nl004_native_seam_review，MAIN为实现writer。审查者未改文件、未重跑共享测试或启动模型/浏览器。

首轮发现并已修：publisher漏scene覆盖层消费者；末帧揭示可能全程opacity0；文字仅核锚点会静默裁切；highlight未使用end_frame。两处消费者条件对齐，离散进度改frame+1，高亮end-exclusive，ready等待字体后getBBox越界拒绝，描边核半宽并固定round；对应反例已补。

修后未发现剩余注入、摘要绑定或scene-overlay membership阻塞。Storyboard沿真实input_refs，页面/sidecar/布局与文件集合重建，不存在第二来源权威或额外渲染器/时间线/Job库。

仍需留门：宽度85%不独自保证单行；实际字体/短cue及动态揭示必须浏览器确认。getBBox替身只证明拒绝逻辑，不代替实际字体。内部source层不是GUI独立clip。真实内容源未获正式prepared或采用权威。

97项结果由MAIN提供，审查未重跑；工具会话143/守卫child0差异披露。最终资源预检拒绝，不能签总体PASS、原生render或D出门。
