# NL-010 正式交付标题独立复核

**真实旧交付的派生标题成立，已发布标题的稳定性待修。** 复核 W 工作树中的生产函数、真实 79 秒包、同一项目原 Job 的数据库和两组聚焦测试。此次未重新渲染或操作浏览器。

## 真实旧包

- `pkg_7bc2a90229495f10a5162a4e4b7cbd56` 对应项目 `project_d0d9e3eae3eb4169b24b0b0c382d3b3f`，交付 `job_c9a9b4d49f1d4044ae02736ee254dacf`，快照 `394607832b1c672b5bc7a1341f39315fcb44f1b76d7877c3a153c00b3dd8ad1b`。包回执与已有 Owner HTTP 证据可定位同一 79 秒媒体，SHA256 为 `e25fc123cdb965cb135028101a24856c020b7ba12c7d80ab132cd10a8956c354`。
- 真实原库为 `/home/administrator/.local/state/nl010-live-d43749afa54e/runtime/host.sqlite`，查验时 WAL 为 0 字节。只读核对原库，随后将主库按字节拷贝到独立临时目录，用生产 `ProductSqliteRepository`、`creativeInputClosure` 与 `resolveDeliveryTitleBinding` 读取副本。副本初始 SHA256 与原库一致，原库 SHA256 在复核前后不变。
- Job 与唯一成功的 delivery attempt、已授权 Run 和精确 plan 匹配。该 attempt 的 active grant、`trusted_ui` 的 `run.authorize`、accepted definition 及 content decision 均与原范围和输入一致。按该 Run 的简报 v2 得到 closure SHA256 `24dc222b91ff6b392c93219438f056a427da42b95718a8f67144c26d97f35251`，与 plan 一致。该版本问题集合为空，真实原 Job 的生产解析器返回 `null`。派生标题的依据是当时没有 title-candidates。
- W 实施回执 §4.4 的 `var/live-title-binding-check.ts` 使用另一运行库以及 `job_live_79s` 和模拟 reader。该探针的缺行不能解释真实交付。旧包覆盖依据采用上面的原 Job 与既有 Owner HTTP 证据。

## 待修 P1

**同一简报版本的后续操作能使已交付说明丢失创作者标题。** `delivery-title-binding.ts:121–150` 限定本 Job 的 Run、plan 和 intake version，再用 `creative-closure.ts:36–71` 读取该版本当下的 question head／answer head。题答历史行读取本身按精确版本，版本号却由可变化的闭包提供。重答同题或变动无关问题后，重新计算的闭包与原先 plan 不符，解析器返回 `null`，重复读取同一个已 ready 交付的说明会退回派生标题。聚焦集成测试 `delivery-title-binding.test.ts:579–588` 已明确断言该回退。新的简报版本不会夺走旧 Run 的标题，这一部分由同文件 `493–511` 覆盖。

若交付说明要求保持首次发布的标题，关闭条件是通过成功交付的不可变证据固定当时的题答版本及归属，以后的读取依该证据继续确认旧标题。测试应覆盖同 intake version 重答题目和修改无关问题后，再读同一旧 job 仍得到原题。无当时标题事实的旧包继续使用派生标题。

## 复跑范围

`delivery-title-binding.test.ts` 2 项及 `title-authority-history.test.ts` 16 项全部通过。路由源码先确定 request 中的 Job 并以本次会话读取 ready delivery，再将同项目、同 Job 送入解析器。生产解析器在正确原库快照上的结果已核实。本轮未实跑新版 Gateway／工作台对这条真实 79 秒 Job 的 handoff 返回，既有 Owner HTTP 证据用于绑定原包身份。
