# Research UI授权入口窄复核

2026-12-04，独立只读；对照source-before的一行client diff与新增组件测试，未改生产/工程/数据库，未运行浏览器、测试或媒体任务。

**结论：本次窄改静态无阻断项；可在tsc/build及相关测试终态通过后进入正常受守卫Host加载和真实UI点击验证。** 不签真实授权已写入、正式研究素材/采用/渲染成功或人验。

## 改动与权限边界

`src/app/agent-workbench-client.ts:701` 仅将既有personal-short-film白名单改为personal-short-film或personal-research-film。`PersonalRunControl.tsx:12` 原先就为这两个profile显示按钮，故这是UI显示与client允许集合的接线修复，没有增加新模板/合同/HTTP入口。diff确认其余production client字节未改。

同项目判断、isMeta检查仍在transport前；local-short-film/其他模板仍拒绝。调用仍为原agent.v1/workflow.run.authorize，只传meta、当前projectId、runId、scope_digest、choice=authorize，没有TTL、任意action、external/paid权限字段。Host既有真实trusted UI、持久Run/scope、confirmation/grant guard仍是授权权威，允许研究profile送请求不代表client可造授权。

返回仍经RunAuthorization合同验证，并检查scope.project_id、scope.run_id、scope_digest匹配、state active、expires_at未过期；没有因研究入口放宽这些检查。旧短片调用路径保持。

## 测试与既有失败

已读新增 `research-run-control.test.tsx`：分别渲染真实PersonalRunControl研究/短片按钮，实际点击经过真实AgentWorkbenchClient，断言一次正确transport操作与project/run/scope/choice、成功状态；外项目/legacy直接调用client时断言零transport。该测试使用模拟transport返回匹配grant，因此是组件到客户端接线回归，不是Host/SQLite/trusted UI的真实授权证明，也未覆盖8h有效期策略（那属于前轮Authority回归）。

已读实际旧 `authorize-run-ui.txt`：等待workflow.run.authorize HTTP response超时；`formal/run-after-authorization-ui-timeout.json` authorization=null，与旧client在transport前拒research吻合。本审没有由timeout独自推定所有网络情况，定位依据是该实际状态加明确白名单代码。旧失败应保留，修后必须真实按钮请求/Host receipt对账，不能把测试显示“授权已记录”当真实grant。

MAIN报告90相关UI测试通过、tsc/build在途；本审不自行运行，不把未完成结果签绿。无需新增权限机制或绕服务端鉴权；保持已有真实UI确认路线即可。

## 字节绑定

| 文件 | SHA256 |
|---|---|
| `W/src/app/agent-workbench-client.ts` | `58fbaa83a4c5feb79883081f33f1a4590525127333d7db3a71f1fdc327cad73b` |
| `W/src/app/observation/PersonalRunControl.tsx` | `1f62a56ad96eb36d6eda9ac2d0d7cb27260ab0096cb09afdda3c1d45590d037a` |
| `W/tests/agent-driven/product/research-run-control.test.tsx` | `04892b841fcc5c381d53240004796a99ee543efe65987cb867fe141a4077fea3` |
| `R/source-before/src/app/agent-workbench-client.ts` | `a8b17b66a4f5e39bb48a2e048af8f9e2a39d5b2d0fd1cab3897a7033fa0a6f75` |
| `R/authorize-run-ui.txt` | `f1bbfcac2bfef8c6dec589b3fda27d3a14a698c78084d09f80bc6a28be4db6fa` |
| `R/formal/run-after-authorization-ui-timeout.json` | `0d36deb6ece690e0ba93a697f62f27e2943976c817160952c130563016fee35a` |
