# NL-006 bootstrap代次P2定点复审

结论：前审“旧document晚回覆盖新入队失效”的P2已在本次读取源码关闭，未发现该修复残留具体阻断。可继续qualification11及后续真实Host/UI重开验证；不签这些实际验证已完成、NL006或V1通过。independent-bootstrap-final.md及其他旧审保留。

本次只读生产桥和新增测试，没有运行测试/VM、浏览器、服务、模型、编码或SQL；只写本报告。

## 关闭依据

observationDocumentSequence初始化0。每条document已分配递增sequence后，入队时立即将delivered置false，并将最新document sequence记为该值。消费document回执时，只有envelope.sequence严格等于当前最新document sequence，才能由DOCUMENT_ACCEPTED置true。旧A的接受回执不能覆盖后来已入队DB的false，因此HB仍处于bootstrap pending，合法HYDRATION_VIEW_MISMATCH可继续到DB；既有异常view在最新document接受后仍failed。

新增生产bridge VM回归正好覆盖A发送→HB→DB→HB2入队→A接受→HB mismatch→DB接受→HB2接受，断言DB之前pending、HB不锁失败、全部完成才settled。没有用旧ACK、伪造document、重试旧事件或放宽Host CAS解决问题。

qualification10的120项/tsc/build是旧候选记录，不能替代该新代次修复的qualification11。真实document/hydration顺序、fresh native ACK及新范围确认仍须后续实际证据。

## 读取SHA256

- src/host/m5/studio-host-bridge.ts：abf57b90bae1122e9372a41510156c1b781fc24c557dbc1344d2e59f34616b17
- tests/agent-driven/product/native-observation-transport.test.ts：d91a7a79ed594cba222af4968e7928a050537e57d494ba2d2c83e0de9503f5a1
