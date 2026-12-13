# NL-010 交付标题冻结独立复核

**已持久化的标题通过读取稳定性检查，首次交付证明待修。** 源码核对显示 Job 写 `succeeded`、保存 title receipt 和记录成功的交付 attempt 在同一事务。已有合法绑定可按不可变题答版本重读，同版无关问题变化后仍保持标题。老 79 秒包的派生标题也复验成立。

## 待修项

1. **P1 · 首次交付仍可能丢掉原题名。** `created-render-processor.ts:178–193` 在终态写入前另开事务，`delivery-title-binding.ts:338–367` 用当前问题和答案 heads 重建 Run 的 closure。如果渲染期间给同一简报加了无关问题，原题答及其归属仍然成立，但到第一次交付时闭包摘要已经变化，标题随即缺席。现有测试已证明这种无关问题可通过生产 `creative.putQuestion` 写入，只在测试里将动作排在直接写 receipt 之后。需用 Run 当时的不可变证据定位原题答，覆盖先改无关问题、后让原 Job 进入真实终态的顺序。
2. **P1 · 新交付没有负向冻结，正式读取也没有复用刚验证的 receipt。** `created-task-store.ts:54–66` 把新交付的无标题保存为字段缺省，与旧包同形。标题读异常也走该分支。读取侧 `delivery-title-binding.ts:147–174,244–283` 还把不可解析的 `title_binding` 当作缺省，再按活 heads 走 legacy proof。如果精确 closure 仍匹配，初次派生的说明可在异常恢复后改用创作者标题，格式坏掉的绑定也能退回活证明。现有摘要守卫可阻止已变更的当前标题冒充旧 Run 的标题。需显式区分新交付的冻结标题／冻结派生、旧版 receipt 与无效 binding，且读失败不能触发 legacy。另请从 `created-render-processor.ts:234–255` 的同一次 owner/package 检查交接 title 证据。`creation-application.ts:436–441,593–596` 当前在该检查之后再次直接查询 Job receipt。
3. **P2 · 正常路径及跨进程重开仍缺直接证据。** `delivery-title-frozen.test.ts:412–434` 用生产构造器生成 receipt，再直接 SQL UPDATE。第 4 例在一个活 repository 上反复调用 note，验证到 Markdown 与摘要稳定。尚未验证真实结算写入后关闭并重新打开同一数据库。冻结读核对 attempt 的 run/digest 与题答自身 owner，尚未独立核对绑定的 intake/version 等于该 Run 的 definition decision 指定的版本。建议回归错误 brief 绑定，以及可证标题、有意派生和无效绑定重开后的结果。

## 已查实

- `CreatedTaskStore.finishRendered` 在同一 atomic 区内执行 lease/proof、workflow 结算、`completeCallback(...,deliveryReceiptBody(fact))` 与 succeeded 事件。title 的读取时点见 P1。
- 聚焦独立复跑 `delivery-title-frozen.test.ts` 4/4、`title-authority-history.test.ts` 16/16。首次三文件一起运行退出 143，未返回断言结果，原因未归类。随后两次分别执行通过。
- 对真实旧 Job `job_c9a9b4d49f1d4044ae02736ee254dacf`，从原宿主库复制字节相同的临时快照并实际调用新版生产 resolver，保留原库 SHA。原 Job succeeded，包 `pkg_7bc2a90229495f10a5162a4e4b7cbd56`，媒体 SHA `e25fc123cdb965cb135028101a24856c020b7ba12c7d80ab132cd10a8956c354`。真实旧 receipt 只有 `kind, manifest, object_id, package_id`。原 Run 简报 v2 作用域的闭包摘要 `24dc222b91ff6b392c93219438f056a427da42b95718a8f67144c26d97f35251` 与 plan 一致，问题数为零。新版冻结解析和原 Job 标题解析均返回 `null`，派生正确。
- 此次只读复核生产源码，运行小套件及真实旧库副本探针。新版浏览器重开、完整渲染与全仓门未执行。
