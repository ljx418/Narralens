# NL-006工作台候选独立源码审查

结论：发现两项具体P2，当前不能给“交接范围及当前确认状态准确”的源码通过结论。未发现执行/审批API越权或新增渲染时钟；两问题均为新的修改要求交接UI正确性，服务端原事实/批准/CAS仍独立。本次不修改生产源、不启动测试/浏览器/模型/渲染/SQL，只读取当前候选、before及相关测试，写本报告。qual04在途，不据上一轮通过预签当前全部验证或真实UI。

## P2-1：手动复制fallback跨同clip版本/选区变化保留旧定位

位置：src/app/m5/ClipEditRequestPanel.tsx:23–33。

确定性复现推理：在S1/r7/clipC/rangeR1写要求，navigator.clipboard.writeText拒绝后显示“可手动复制的修改要求”，内容附S1/r7/R1。随后同clip切换到S2/r8，或同snapshot中选区改为R2。key只含project_id+clip_id，读取effect只依赖[key]，因此不会清fallback；原textarea仍显示S1/r7/R1。与此同时新copy按钮从projection/selection生成当前S2/r8/R2。界面存在两个不同权威版本的交接文本，旧版本警告和“复制时会附带当前版本”不能使旧fallback自动更新。

异步同类问题：clipboard拒绝在range变化后才返回，identity只有key+snapshot，不含range、revision/source或native确认状态，仍可把旧range文本重新挂回当前UI。即使clipboard已开始写入而不可取消，也应抑制过期完成消息/过期fallback。

建议：草稿intent/keep保留；复制/fallback与完整定位身份（project/revision/snapshot/source/clip/range及必要确认状态）绑定，身份变化清消息和fallback，异步成功/失败也按该身份过滤。新增同clip跨snapshot及同clip跨range的拒绝fallback/延迟拒绝测试。现有creator-workbench测试只覆盖切clip草稿与单次clipboard拒绝，未覆盖此边界。

## P2-2：观察断开仍将旧native确认当成当前可交接

位置：src/app/m5/M5Panel.tsx:705–743、1909。

read失败时connection变unknown，context保持最后一次事实（含loaded及匹配ack）；新ClipEditRequestPanel的nativeConfirmed只看selection、studioSelection、pendingClip、nativeSyncState(context)及snapshot/source匹配，不看connection。复现路径：先读loaded并收到同clip原生事件→下一次观察poll失败→context旧值仍满足门→面板继续标confirmed且copy可用。它不执行变更，但错误地宣称当前原生版本与选区已确认，用户可复制已经失联的旧facts。

建议：将connection==='connected'纳入新handoff确认门，并在失联时失效fallback/复制完成消息；草稿保留。组件负例应从真实fixture loaded/context与同clip事件进入，再让下一poll reject，核awaiting和禁copy。不要制造Host ack冒充真实集成。

## 已核的非阻断边界

- range=null且存在clip ref改用完整clip范围，避免time→零长选区；旧clip id先于select写入保存，修复更新后拿current比较永不命中的条件。空refs仍可更新真实cursor，不凭cursor造clip选区；旧草稿/选择保留不等于当前原生已确认，新UI应如上严格区分。
- created原生编辑中panel clock只从实际native seconds按rational fps round得到帧，不另行递增；Arrow交给native，准备预览仍在reviewMode独占原slot/clock，不被此分支覆盖。frameFromNativeSeconds拒缺失、负数、非finite及不安全整数；适用实际毫秒报告，不是原生投影重建的floor/ceil替代。
- 每次Atlas定位用request对象身份限制重试/超时，换target/snapshot清pending，避免旧clip重试套用新请求。定位本身仍为原生选择命令，不是工程提交。
- localStorage只保存同入口浏览器草稿，并明确换入口/浏览器前先复制；不创建Host草稿表或新的生产authority。project+clip键跨snapshot恢复有明确旧版本提示；新内容仍必须交Agent核当前工程，文本不是执行授权或采用批准。
- 健康按钮复用原read闭包，串行busy、generation/seq及Abort逻辑不开放任务执行。1500ms poll及1秒过期显示tick只刷新观察；SystemControlPanel的非法expires_at或到期相等显示unknown，未新增服务/模型变更API。
- 已读creator-workbench.test.tsx与observation-ui新增fixture覆盖毫秒帧、null-range、Arrow、空refs cursor、健康只读RPC、草稿切clip和clipboard fallback。这些组件输入fixture不是实际Host/原生运行证明，真实UI与NL006完整链尚未由本审查执行。

## 读取文件SHA256

- src/app/m5/M5Panel.tsx：9070fbc27b24adf993eb6c138db739d359716e5ac53a8d5691447aedd6def386
- src/app/m5/SelectionCoordinator.ts：616c9074ebc0af807bcd1f013adf2478a2328e9cd973101a7da9b48908123dc0
- src/app/m5/ClipEditRequestPanel.tsx：ff391213afa2210bf1e01768aea6950c8b46a570980bb118c0ec24e3f58eddb3
- src/app/system/SystemControlPanel.tsx：c2f9b5899c6b172e88b30a1a575061d0f34fe023484c3304ed3d251702ae6826
- src/app/observation/NativeSyncIndicator.tsx：88a07e9420ae6f3bc9c66d5b516b24c8e7d1a2bb414977f74b9052c9e25c1066
- tests/agent-driven/product/creator-workbench.test.tsx：8d908a39cb35ab9bae13a138e81dba3d2b1525410cd4bfa6c51e09a79557a02c
- tests/agent-driven/product/observation-ui.test.tsx：2ca72bb9991c2ed93ea37a807725a5b64d8e29548783a6b268de1b4fa735aad3
