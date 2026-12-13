# NL-004 当前入口：真实声音短样待人耳核对

Windows试听入口：C:\workSpace\videoWorkLine\Narralens\docs\execution\nl-004-followup\voice-audition-01\review.html

用户已选聊天版文案，认可三类图解方向；声音按每段实际意义分别设计。9段候选Hash核对全部匹配，正文不改。原始用户反馈、接收回执及逐段计划保留。

## 本次已完成

- 5份真实本人音色短样：同文3演绎（15.22/15.06/15.50秒）＋工业证据选段14.02秒＋军事追问选段18.10秒，累计77.90秒。
- 均原生normal=1.0，不后期变速。原始音频完整读取；实际CPU SenseVoice转写核查，机器标点/数字字形及疑似误识别可见，不自动改稿。
- 原始真峰接近0dBTP，保留原件；另制响度接近且真峰−1.5dBTP的试听副本，逐对样本数/时长一致。不是冻结生产响度目标；软提示效果与声音自然度仍待人耳。
- 现有Assembler真实私有stage、固定parser、SourceDigest源闭包诊断通过；场景或sidecar变化改变摘要，恢复字节恢复摘要。副本adoptable=false，未通过生产prepared verifier，也没写正式工程。
- 单播放器、无自动播放的中文页与意见导出；DOM逻辑5项检查通过。实际浏览器/原生渲染因fresh内存预检未达8GiB未启动。

## 怎么核对

1. 打开试听页，点击A/B/C后手动播放同一句，选自然的一版或“听不出差别”。先不看折叠的标签。
2. 听工业段数字是否清楚、军事段问题是否自然；不是要求全片统一套同一腔调。
3. 特别听PWT别名“宾大世界表”、年份与百分数，以及是否有截断/过密停顿。
4. 导出Narralens-NL004-声音核对.json返回主对话；也可直接回复选项与时间点。此反馈只核短样，不自动采用正式项目。

## 资源及剩余

声音顺序5任务均COMPLETED；结束队列为空。采样Windows最低空闲5.309GiB、GPU最低空闲5.621GiB。是整机采样，不是模型独占峰值；无共享服务重启/卸载，未启动浏览器。resource-summary.json保留完整事实。

B5下一实际修改必须同步ports/plan/assembler/verifier/processor，不能仅替换HTML沿用旧receipt。详见native-probe/IMPLEMENTATION_SEAM.md；目前仅source/parser诊断，尚非原生可编辑能力交付。C4/C5完整所选段的字幕/揭示回流、B6真实渲染、NL-004D受控采用、NL-005全片推广仍未执行。不是V1通过。

旧候选与NL-004.0封存不改写；其中PENDING为捕获历史。最新运行状态入口已同步docs/process/00_CURRENT_STATE.json，原状态存history。
