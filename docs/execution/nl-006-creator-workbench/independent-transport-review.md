# NL-006原生观察单飞传输独立定点审查

结论：单飞修法对已证实的请求超车/supersede根因有直接作用，Host事实/CAS未被放宽，未发现新执行/批准入口。仍有一项P2用户恢复提示缺口，另有一个订阅窗口风险需消除或验证；当前不签真实UI问题已解决。qualification08在途，不据源码签实际ACK或NL006/V1通过。此前全部独审报告保留。

本次只读取studio-host-bridge.ts、M5Panel.tsx及native-observation-transport.test.ts，未启动VM/测试、浏览器、服务、编码、模型或SQL；只写本报告。

## 队列实现已核

- JSON入队时冻结event与sequence，不发送时再读可变对象。只一个drain，前一fetch及response.text/JSON消费完成才取下一条，顺序与真实Host envelope一致。
- 64容量包含在途；满额置failed并清待发、abort在途。30秒超时abort经catch锁failed，之后不再推进，即使Host旧异步工作可能还在运行也不会从本页发下一条超车。无自动重试或持久Job/DB。
- session stamp在发每条前检查，变化锁失败，pagehide也失败并abort；旧队列不借新session继续发送。内存stamp可能含session字符串但未打印或暴露到status。
- HTTP非ok、无效JSON/format/accepted类型/sequence/reason以及非预期负回执都会锁失败；DOCUMENT_INVALIDATED与SELECTION_NOT_MAPPABLE仅是正常失效，可继续后续真实观察。settled只表示无在途，不是ACK。
- M5 copy需transport settled、connection connected、完整nativeSyncState与snapshot/source/clip一致，且Host context.current_selection起止范围严格匹配本地selection，空current_selection不能确认。poll不改transport failed，真实ACK仍只来自Host。
- 新VM测试直接执行生产bridge字符串，覆盖单飞、事件不可变、三类顺序/session负回执锁定、两类正常失效、64含在途溢出、超时不推进、替换session和错sequence。它们是受控transport测试，不是伪造Host ACK或真实浏览器成功证据。

## P2：failed页无明确恢复提示，反而引导不可恢复的重选

位置：M5Panel nativeTransportState的state/effect及ClipEditRequestPanel generic awaiting说明。

桥失败后本页observationFailed永久true，后续选择即使实际原生变化也不会发观察。M5现在只把failed用作copy禁用条件，没有专门显示失败状态；通用等待提示仍说“可重选，或在原生时间轴选择镜头”。这会引导用户在永久失败页重复选择，不能知道应重建页面/会话。应显式区分pending/unknown/failed，failed说明观察传输已失败、没有自动重试，需重新打开或刷新受控工作台；不要假称重选可以恢复，也不要主动清failed或制造ACK。

## 状态订阅窗口风险

M5 useState初始化从window读status，随后被动useEffect才安装listener；两者间若最后一个pending→settled事件发生，初始pending可能一直保留，直到另一个事件偶然到达。建议effect安装后再同步读取一次当前window status，用同一校验函数更新；这样既不虚构settled，也不等待偶然新事件。应有覆盖mount期间状态更新的组件fixture；当前VM harness只测生产桥，未覆盖此React订阅窗口。

## 后续真实证据

修后必须重新观察document/hydration/selection的真实顺序、Host accepted/reason、对应selection_version及fresh ACK；不是HTTP200或队列settled就宣称loaded。保留actual-ui-06的超车/supersede失败和不变r7事实；不得把Host guard放宽或轮询旧ACK当作问题关闭。

## 读取SHA256

- src/host/m5/studio-host-bridge.ts：a6e3f1c67b430ae1deb8276e0102de0940015e8df1508201ca3b3afdb1cce7a0
- src/app/m5/M5Panel.tsx：83cfe76c5470f3d46247610fe953f263fe475546084b839cdebb3316415cf711
- tests/agent-driven/product/native-observation-transport.test.ts：64db1f7dc02fe54545f534050d4fd310c0b42c1f0666b779456535b5b9492577
