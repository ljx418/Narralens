# NL-006两项P2定点复审

结论：初审两P2在本次读取源码内关闭；修复新增一个存储失败提示被清除的P2，待小修后再给窄资格。没有新增执行授权或状态写入绕过。不签真实UI、完整NL006或V1。初审independent-source-review.md保留。本次只读代码/测试，无测试、浏览器、服务、模型、渲染或SQL执行。

## 已关闭

ClipEditRequestPanel把handoffIdentity设为JSON.stringify([prompt,nativeConfirmed])，每render更新ref；prompt包含当前project/revision/snapshot/source/clip/range及输入，所以旧fallback、复制完成状态随这些身份变化失效。异步clipboard失败/成功均比对同一身份，不再因同clip跨range或snapshot迟到而挂出旧文本。草稿加载仍按key，不因此丢intent/keep。新增version/range/disconnect三例及延迟拒绝负例覆盖原复现路径。

M5Panel的nativeConfirmed增加connection==='connected'，观察read拒绝后即使保留旧context/ack也不能维持copy确认；原nativeSyncState完整版本/selection门仍在。该修法关闭“失联但显示当前已确认”的新handoff入口问题。本次不把源码分支推理当实际UI运行证明。

## 新P2：localStorage写入失败警告被身份effect清掉

位置：src/app/m5/ClipEditRequestPanel.tsx change()与useEffect([handoffIdentity])。

复现推理：localStorage.setItem被浏览器拒绝/满额，用户输入非空修改要求。change()先setDraft新值，catch设置“浏览器未允许保存本地草稿；当前输入仍保留在此页。”；新draft改变prompt/handoffIdentity，随后的effect无条件setMessage('')，使警告在effect落定后消失。界面仍说刷新可保留，用户可能在存储确实失败时关闭/刷新丢草稿。

建议将storage warning与复制状态分开保存，或让身份effect只清复制来源消息/fallback；身份变化不能吞掉草稿持久化错误。最小回归mock setItem抛错，输入并等待effect落定后确认警告仍在、当前输入保留；copy状态跨版本失效的既有回归保留。无需大结构变化或新存储权威。

## 证据与限制

qualification05的最终构建尚按MAIN运行结果另核，本次不启动重跑。两原问题闭合不等于所有浏览器行为或真实项目回执通过。存储/clipboard本来是降级路径，但既然承诺草稿刷新保留，失败时必须保有明确提示。

## 读取SHA256

- src/app/m5/ClipEditRequestPanel.tsx：9b877774a62b4bfb532b5fafe48167999cbe1e13b45cb0970e2840ac6c29cb33
- src/app/m5/M5Panel.tsx：41d9c4bc3a5b564d6c00d55d4763b0ae655ceee16f1fe01f2e21378ed8c7498b
- tests/agent-driven/product/creator-workbench.test.tsx：f7d2d110a008e71f038dafd4352451b9452f936edecc845ef64340151d456323
