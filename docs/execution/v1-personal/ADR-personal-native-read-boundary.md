# 个人V1原生读取边界修订（实施中，待真实浏览器复验）

## 事实与决策
个人V1的主门槛是大纲驱动60–180秒旁白混合素材片、同工程可修改、真实审片/重导出/重开与第二主题。保全但未接受的PROC0/N1N2 R6缓存运行时后置，不作为本次出片前置。

K04真实绘制失败的实际原因：custodian自身摘要与cache-worker-integrity.json不匹配（期望d7eee942…、实际40947936…）。两文件同出fd2bd2b未接受保全提交，本轮未改。诊断cache002保留原始CUSTODIAN_FAILED消息。不刷新摘要冒充接受、不重新进入079。首片正式渲染链CreatedRenderProcessor→SnapshotRenderService→NativeRenderer不依赖该缓存producer。旧K04门保留FAILED，不能改写其历史或计入通过数。完整123项读取捕获为120PASS/3FAIL，后两项ROOT_BUSY关联仍未实证。

## 生命周期与性能
CPU采样native-read-001.cpuprofile显示readiness同步读取能力源文件，经productionCapabilities→instance()→grant.isCurrent→每次原生会话检查反复发生。源文件摘要检查仍保留在能力发现/执行准入；生产实例另提供Host-only instanceGeneration getter，仅回答启动代次，原native/ui/session的存活、owner、TTL、base和workspace核验不变。不做资产hash缓存、不延长20秒inspect期限。

Host instance_generation与workspace prepare generation分开；缓存witness只使用私有workspace lease generation。空/时间/range选择提前拒绝，合法clip仍取真实producer事实。

## 读取与用户可见限制
- captions GET返回既有独立reader的真实captions.value，不裸转发会产生probe副作用的上游GET；仍检查原cookie/proof/owner/scope与异步完成时TTL，并全量尝试释放句柄。
- 生产旁白为实际48kHz PCM WAV，原生player对同session素材加film-sound=1时直接返回原WAV；不请求上游soundOf生成AAC缓存。保留v、Range与原路径/原session验证。其他格式及legacy语义不扩展。
- 暂不提供源内frame/poster/wave/loudness生成。Gateway在原鉴权后返回CAPABILITY_UNAVAILABLE，不能让装饰性读请求生成Reader无法证明的缓存。
- 工作台明确提示原生缩略图和波形暂不可用，审片使用完整粗剪/成片播放器；原生工程仍保留独立片段、字幕/旁白来源。该限制不是R4全功能或通用缓存验收通过。

## 必须真实复验
原保留工程NativeLoaded同snapshot、原WAV浏览器decode、完整视频静音播放与下载、同工程修改采用并再导出、关闭重开、第二主题完整重复；最终独立审查和人验仍未完成。若上述链不能成立，继续实现，不以本ADR替代证据。
