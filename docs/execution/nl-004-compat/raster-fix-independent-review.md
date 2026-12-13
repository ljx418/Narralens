# SVG绘制一致性修复：定点独立复核

审查上下文 /root/nl004_svg_independent_review，只读、不执行重型任务或写源码。
原失败中body SHA相同，但圆角边缘少数像素不同；无随机数、新时钟或动画CSS证据。仅凭该证据不宣称证明Chromium内部缓存机制。删装饰sigil未解决该问题的记录保留。
有界诊断：逐帧更新完成后保存root.style.display、设none、同步读getBoundingClientRect、恢复display，六对帧严格相同。正式Compiler据此最小修复，业务状态和零差阈值不变。
当前实际Compiler六页（两主题×三类）每页六时点正序、重复、倒序严格DOM/PNG相等，无pageerror/远程请求，浏览器关闭；重编译/类型检查与资源清理均0。证据cross-topic/browser-cross-topic-result-04.json、raster-fix-qualification-result.json。
本特定六页回归可关闭。不证明任意全帧、内部缓存机制或性能无退化；强制SVG布局的真实成本须以新原生attempt实测，旧两片解码不能替代新代码输出。
