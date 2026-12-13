# NL-006原生观察传输源码最终定点复核

结论：前次传输独审的failed恢复提示P2及状态订阅窗口风险均已在本次源码关闭。未发现仍需修改的具体传输/确认门源码阻断，可继续qualification09及真实Host/UI验证。不是实际ACK已恢复、qualification09全通过或NL006/V1验收。旧独审报告不覆盖。

本次只读两处修复、ClipEditRequestPanel与已有VM证据，没有运行浏览器、VM/测试、服务、编码、模型或SQL；只写本报告。

## 关闭依据

M5 effect现先安装narralens:observation-transport listener，再以同一apply函数读window当前status。初始化到订阅之间的最后状态变化会被安装后的同步补读覆盖；此后由事件驱动。非法值仍unknown，不虚构settled，也没有轮询清failed。

M5在nativeTransportState==='failed'时传专门nativeProblem：“原生状态上报失败，未重新发送旧事件；请从项目入口重新打开工程后再交接修改要求。” ClipEditRequestPanel使用nativeProblem替换generic重选提示，不再同时建议在失败页重选可恢复。copy仍须settled/connected/Host完整ACK/current_selection范围等全部原门，失败页没有自动重试、ACK生成或强行启用入口。

单飞bridge主体保持前审所核冻结envelope、最多64含在途、完整消费响应后推进、30秒abort后锁失败、session stamp与pagehide作废、合法负回执分类等。bridge-regression.json记录同三事件旧VM3并发、新VM1并发，明确不是浏览器或Host ACK证明；支持针对原竞争路径的修复，不能替代真实document/hydration/selection Host结果。

## 验证范围

读取时source-qualification-09.json仅保存typecheck0，UI/构建尚在途，不签其结束。08旧fixture因缺浏览器接口与旧并发期望失败应继续保留，不当作生产失败或改写历史全绿。实际运行需见完整事件顺序、accepted/reason、fresh ACK与对应selection/current范围；仅HTTP200、队列settled或正确Atlas/cursor都不够。

## 读取SHA256

- src/host/m5/studio-host-bridge.ts：a6e3f1c67b430ae1deb8276e0102de0940015e8df1508201ca3b3afdb1cce7a0
- src/app/m5/M5Panel.tsx：3c36d6930a95a5c1a405c5ffaa644afeb1f78c1bd31bdf3b68bf4d771253f05c
- src/app/m5/ClipEditRequestPanel.tsx：590efda1c53094112b051067b7b2d47bcb79c604f90bed7a6cb04a07e24b5e1d
- tests/agent-driven/product/native-observation-transport.test.ts：64db1f7dc02fe54545f534050d4fd310c0b42c1f0666b779456535b5b9492577
